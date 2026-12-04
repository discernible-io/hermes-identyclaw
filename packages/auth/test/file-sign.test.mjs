import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import {
  FILESIGN_PROFILE,
  hashFile,
  buildEnvelope,
  signEnvelope,
  verifyPackage,
  verifyApiChallenge,
  apiChallengeMessage,
  normalizeMode,
  validateSha256Hex,
} from "../src/lib/file-sign.mjs";
import { canonicalize, parseCanonicalJson } from "../src/lib/jcs.mjs";

const require = createRequire(import.meta.url);
const nacl = require("tweetnacl");

function tmpFile(name, contents, encoding = "utf8") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filesign-"));
  const p = path.join(dir, name);
  fs.writeFileSync(p, contents, encoding);
  return p;
}

describe("jcs", () => {
  it("sorts object keys", () => {
    assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
  });

  it("rejects non-canonical JSON text", () => {
    assert.throws(() => parseCanonicalJson('{ "a": 1 }'), /Non-canonical/);
  });

  it("accepts canonical JSON text", () => {
    assert.deepEqual(parseCanonicalJson('{"a":1}'), { a: 1 });
  });
});

describe("hashFile", () => {
  it("hashes binary/raw distinctly for CRLF vs LF", async () => {
    const lf = tmpFile("lf.txt", "hello\n");
    const crlf = tmpFile("crlf.txt", "hello\r\n");
    const a = await hashFile(lf, { mode: "raw" });
    const b = await hashFile(crlf, { mode: "raw" });
    assert.equal(a.hashAlg, "sha256");
    assert.notEqual(a.hash, b.hash);
  });

  it("hashes empty file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filesign-"));
    const p = path.join(dir, "empty.bin");
    fs.writeFileSync(p, Buffer.alloc(0));
    const r = await hashFile(p, { mode: "raw" });
    assert.equal(
      r.hash,
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });

  it("rejects non-canonical JSON under jcs mode", async () => {
    const p = tmpFile("bad.json", '{ "a": 1 }\n');
    await assert.rejects(() => hashFile(p, { mode: "jcs" }), /Non-canonical/);
  });

  it("hashes canonical JSON under jcs mode", async () => {
    const p = tmpFile("ok.json", '{"a":1}');
    const r = await hashFile(p, { mode: "jcs" });
    assert.equal(r.mode, "jcs");
    assert.match(r.hash, /^[0-9a-f]{64}$/);
  });

  it("rejects unknown mode", async () => {
    const p = tmpFile("x.bin", "x");
    await assert.rejects(() => hashFile(p, { mode: "nope" }), /Unknown mode/);
  });
});

describe("validateSha256Hex / normalizeMode", () => {
  it("requires lowercase hex64", () => {
    assert.throws(() => validateSha256Hex("AA"), /64 lowercase/);
    const h = "a".repeat(64);
    assert.equal(validateSha256Hex(h.toUpperCase()), h);
  });

  it("defaults mode to raw", () => {
    assert.equal(normalizeMode(undefined), "raw");
  });
});

describe("round-trip sign/verify with mock watermark", () => {
  it("signs full envelope and verifies; tamper rejects", () => {
    const kp = nacl.sign.keyPair();
    const hash = crypto.createHash("sha256").update("payload").digest("hex");
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "COUNTERPARTY",
      timestamp: "2026-11-28T12:00:00.000Z",
      blockHash: "FakeNearBlockHashTip111111111111111111111",
      noncetsHex: "A".repeat(32),
      apiChallenge: undefined,
      hash,
      mode: "raw",
      soleControl: true,
    });
    assert.equal(envelope.profile, FILESIGN_PROFILE);

    const signed = signEnvelope(envelope, kp.secretKey);
    const file = tmpFile("payload.bin", "payload");

    const ok = verifyPackage({
      package: signed,
      path: file,
    });
    assert.equal(ok.verified, true);
    assert.equal(ok.who, "abcdefghijkl");
    assert.equal(ok.tip, envelope.blockHash);
    assert.match(ok.human, /PASS/);

    // Tamper file
    fs.writeFileSync(file, "payload!");
    const badFile = verifyPackage({ package: signed, path: file });
    assert.equal(badFile.verified, false);

    // Tamper roditId in envelope (re-sign not done → sig fails)
    const tampered = {
      ...signed,
      envelope: { ...signed.envelope, roditId: "zzzzzzzzzzzz" },
    };
    const badEnv = verifyPackage({
      package: tampered,
      hash,
    });
    assert.equal(badEnv.verified, false);

    // Unknown profile
    const badProfile = {
      ...signed,
      envelope: { ...signed.envelope, profile: "other.v1" },
    };
    // Must rebuild — profile change also breaks JCS bytes vs sig
    const badProf = verifyPackage({ package: badProfile, hash });
    assert.equal(badProf.verified, false);
  });

  it("user prehash path validates digest", () => {
    const kp = nacl.sign.keyPair();
    const hash = "b".repeat(64);
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "MUNDO",
      timestamp: "2026-11-28T12:00:00.000Z",
      blockHash: "TipHash",
      noncetsHex: "B".repeat(32),
      hash,
      mode: "prehash",
    });
    const signed = signEnvelope(envelope, kp.secretKey);
    const ok = verifyPackage({ package: signed, hash });
    assert.equal(ok.verified, true);
    assert.equal(ok.mode, "prehash");
  });
});

describe("apiChallenge offline verify", () => {
  it("verifies apiChallenge over blockHash + LF + timestamp", () => {
    const apiKp = nacl.sign.keyPair();
    const blockHash = "NearTipBlockHashExample";
    const timestamp = "2026-11-28T12:00:00.000Z";
    const msg = new TextEncoder().encode(apiChallengeMessage(blockHash, timestamp));
    assert.equal(Buffer.from(msg).toString("utf8"), `${blockHash}\n${timestamp}`);
    const sig = nacl.sign.detached(msg, apiKp.secretKey);
    const apiChallenge = Buffer.from(sig)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const apiPublicKey = Buffer.from(apiKp.publicKey)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

    const ch = verifyApiChallenge({
      apiChallenge,
      blockHash,
      timestamp,
      apiPublicKey,
    });
    assert.equal(ch.checked, true);
    assert.equal(ch.valid, true);

    const agentKp = nacl.sign.keyPair();
    const hash = crypto.createHash("sha256").update("x").digest("hex");
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "PEER",
      timestamp,
      blockHash,
      noncetsHex: "C".repeat(32),
      apiChallenge,
      hash,
      mode: "raw",
    });
    const signed = signEnvelope(envelope, agentKp.secretKey);
    const report = verifyPackage({
      package: signed,
      hash,
      apiPublicKey,
    });
    assert.equal(report.verified, true);
    assert.equal(report.challengePath, "apiChallenge");
  });
});
