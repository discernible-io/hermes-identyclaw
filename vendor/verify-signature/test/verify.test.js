"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const nacl = require("tweetnacl");
const {
  FILESIGN_PROFILE,
  buildEnvelope,
  signEnvelope,
  verifyPackage,
  verifyApiChallenge,
  apiChallengeMessage,
  normalizeMode,
  validateSha256Hex,
  canonicalize,
  parseCanonicalJson
} = require("../lib/report");

function tmpFile(name, contents, encoding = "utf8") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-signature-"));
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
      hash,
      mode: "raw",
      soleControl: true
    });
    assert.equal(envelope.profile, FILESIGN_PROFILE);

    const signed = signEnvelope(envelope, kp.secretKey);
    const file = tmpFile("payload.bin", "payload");

    const ok = verifyPackage({
      package: signed,
      path: file
    });
    assert.equal(ok.verified, true);
    assert.equal(ok.who, "abcdefghijkl");
    assert.equal(ok.tip, envelope.blockHash);
    assert.match(ok.human, /PASS/);

    fs.writeFileSync(file, "payload!");
    const badFile = verifyPackage({ package: signed, path: file });
    assert.equal(badFile.verified, false);

    const tampered = {
      ...signed,
      envelope: { ...signed.envelope, roditId: "zzzzzzzzzzzz" }
    };
    const badEnv = verifyPackage({
      package: tampered,
      hash
    });
    assert.equal(badEnv.verified, false);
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
      mode: "prehash"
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
    const msg = new TextEncoder().encode(
      apiChallengeMessage(blockHash, timestamp)
    );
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
      apiPublicKey
    });
    assert.equal(ch.checked, true);
    assert.equal(ch.valid, true);

    const agentKp = nacl.sign.keyPair();
    const hash = crypto.createHash("sha256").update("x").digest("hex");
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "MUNDO",
      timestamp,
      blockHash,
      noncetsHex: "C".repeat(32),
      apiChallenge,
      hash,
      mode: "raw"
    });
    const signed = signEnvelope(envelope, agentKp.secretKey);
    const report = verifyPackage({
      package: signed,
      hash,
      apiPublicKey
    });
    assert.equal(report.verified, true);
    assert.equal(report.challengePath, "apiChallenge");
  });
});

describe("CLI smoke", () => {
  it("exits 0 on valid package via bin", async () => {
    const { spawnSync } = require("child_process");
    const kp = nacl.sign.keyPair();
    const payload = "cli-smoke";
    const hash = crypto.createHash("sha256").update(payload).digest("hex");
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "MUNDO",
      timestamp: "2026-11-28T12:00:00.000Z",
      blockHash: "Tip",
      noncetsHex: "D".repeat(32),
      hash,
      mode: "raw"
    });
    const signed = signEnvelope(envelope, kp.secretKey);
    const file = tmpFile("cli.bin", payload);
    const sigPath = tmpFile("cli.sig.json", JSON.stringify(signed));
    const bin = path.join(__dirname, "../bin/verify-signature.js");
    const result = spawnSync(
      process.execPath,
      [
        bin,
        "verify",
        "--path",
        file,
        "--sig",
        sigPath,
        "--skip-hmac-api"
      ],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.verified, true);
  });
});
