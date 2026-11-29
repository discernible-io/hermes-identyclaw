"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const nacl = require("tweetnacl");
const {
  canonicalize,
  parseCanonicalJson,
  hashFile,
  buildEnvelope,
  signEnvelope,
  normalizeMode,
  validateSha256Hex,
  FILESIGN_PROFILE
} = require("../lib/sign");

function tmpFile(name, contents, encoding = "utf8") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sign-file-"));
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
});

describe("hashFile", () => {
  it("hashes empty file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sign-file-"));
    const p = path.join(dir, "empty.bin");
    fs.writeFileSync(p, Buffer.alloc(0));
    const r = await hashFile(p, { mode: "raw" });
    assert.equal(
      r.hash,
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });

  it("rejects unknown mode", async () => {
    const p = tmpFile("x.bin", "x");
    await assert.rejects(() => hashFile(p, { mode: "nope" }), /Unknown mode/);
  });
});

describe("signEnvelope", () => {
  it("round-trips with a random key", () => {
    const kp = nacl.sign.keyPair();
    const envelope = buildEnvelope({
      roditId: "abcdefghijkl",
      addressee: "MUNDO",
      timestamp: "2026-01-01T00:00:00.000Z",
      noncetsHex: "AA".repeat(16),
      blockHash: "bb".repeat(32),
      hash: "ab".repeat(32),
      mode: "raw"
    });
    const signed = signEnvelope(envelope, kp.secretKey);
    assert.equal(signed.envelope.profile, FILESIGN_PROFILE);
    assert.match(signed.agentSig, /^[A-Za-z0-9_-]+$/);
    assert.equal(normalizeMode("RAW"), "raw");
    assert.equal(validateSha256Hex("ab".repeat(32)), "ab".repeat(32));
  });
});
