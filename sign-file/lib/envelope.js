"use strict";

/**
 * Envelope + local Ed25519 helpers for identyclaw.filesign.v1.
 * Kept parallel to @rodit/verify-signature so both halves can share later.
 */

const nacl = require("tweetnacl");
const { canonicalize } = require("./jcs");

const FILESIGN_PROFILE = "identyclaw.filesign.v1";
const HASH_ALG = "sha256";
const MODES = Object.freeze(["raw", "jcs", "prehash"]);
const HEX64 = /^[0-9a-f]{64}$/;

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(text) {
  const s = String(text || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return new Uint8Array(Buffer.from(s + pad, "base64"));
}

function normalizeMode(mode) {
  const m = (mode || "raw").toString().trim().toLowerCase();
  if (!MODES.includes(m)) {
    throw new Error(`Unknown mode ${JSON.stringify(mode)}; expected raw|jcs|prehash`);
  }
  return m;
}

function validateSha256Hex(hex) {
  const h = String(hex || "")
    .trim()
    .toLowerCase();
  if (!HEX64.test(h)) {
    throw new Error("hash must be 64 lowercase hex characters (SHA-256)");
  }
  return h;
}

function buildEnvelope({
  roditId,
  keyRef,
  addressee,
  timestamp,
  blockHash,
  noncetsHex,
  apiChallenge,
  hash,
  mode,
  filename,
  mediaType,
  soleControl,
  profile = FILESIGN_PROFILE,
  hashAlg = HASH_ALG
} = {}) {
  if (!roditId) throw new Error("roditId required");
  if (!addressee || !String(addressee).trim()) {
    throw new Error("addressee required (agent-chosen; not part of API challenge)");
  }
  if (!timestamp) throw new Error("timestamp required");
  if (!noncetsHex) throw new Error("noncetsHex required");

  const envelope = {
    profile,
    roditId: String(roditId).toLowerCase(),
    keyRef: keyRef || `rodit:${String(roditId).toLowerCase()}`,
    addressee: String(addressee).trim(),
    timestamp: String(timestamp),
    noncetsHex: String(noncetsHex).toUpperCase(),
    hashAlg,
    hash: validateSha256Hex(hash),
    mode: normalizeMode(mode)
  };
  if (blockHash) envelope.blockHash = String(blockHash);
  if (apiChallenge) envelope.apiChallenge = String(apiChallenge);
  if (filename) envelope.filename = String(filename);
  if (mediaType) envelope.mediaType = String(mediaType);
  if (soleControl === true) envelope.soleControl = true;
  return envelope;
}

function envelopeSigningBytes(envelope) {
  if (!envelope || typeof envelope !== "object") {
    throw new Error("envelope required");
  }
  if (envelope.profile !== FILESIGN_PROFILE) {
    throw new Error(`Unknown profile ${JSON.stringify(envelope.profile)}`);
  }
  return new TextEncoder().encode(canonicalize(envelope));
}

function signEnvelope(envelope, secretKey) {
  if (!(secretKey instanceof Uint8Array) || secretKey.length !== 64) {
    throw new Error("secretKey must be a 64-byte Ed25519 secret key (tweetnacl)");
  }
  const bytes = envelopeSigningBytes(envelope);
  const sig = nacl.sign.detached(bytes, secretKey);
  const publicKey = secretKey.slice(32);
  return {
    envelope,
    agentSig: toBase64Url(sig),
    publicKey: toBase64Url(publicKey)
  };
}

function apiChallengeMessage(blockHash, timestamp) {
  return `${blockHash}\n${timestamp}`;
}

module.exports = {
  FILESIGN_PROFILE,
  HASH_ALG,
  MODES,
  toBase64Url,
  fromBase64Url,
  normalizeMode,
  validateSha256Hex,
  buildEnvelope,
  envelopeSigningBytes,
  signEnvelope,
  apiChallengeMessage
};
