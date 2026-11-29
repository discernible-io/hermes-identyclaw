"use strict";

/**
 * Offline-first verify for identyclaw.filesign.v1 detached packages.
 * Ported (verify half only) from hermes-identyclaw-auth file-sign.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const nacl = require("tweetnacl");
const { canonicalize, parseCanonicalJson } = require("./jcs");

const FILESIGN_PROFILE = "identyclaw.filesign.v1";
const HASH_ALG = "sha256";
const MODES = Object.freeze(["raw", "jcs", "prehash"]);
const DEFAULT_BASE = "https://api.identyclaw.com";
const HEX64 = /^[0-9a-f]{64}$/;

function defaultBaseUrl() {
  return process.env.IDENTYCLAW_BASE_URL || DEFAULT_BASE;
}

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

/**
 * Build the unsigned envelope object (undefined fields omitted).
 * Exported for tests / fixture builders (CLI does not sign).
 */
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

/**
 * Sign envelope with tweetnacl 64-byte secret key (test / fixture helper).
 */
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

function verifyApiChallenge({ apiChallenge, blockHash, timestamp, apiPublicKey }) {
  if (!apiChallenge || !blockHash || !timestamp || !apiPublicKey) {
    return { checked: false, valid: null };
  }
  let pk;
  if (apiPublicKey instanceof Uint8Array) {
    pk = apiPublicKey;
  } else if (typeof apiPublicKey === "string") {
    const s = apiPublicKey.trim();
    if (s.startsWith("ed25519:")) {
      throw new Error("apiPublicKey must be base64url or 32-byte Uint8Array for v1");
    }
    pk = fromBase64Url(s);
  } else {
    throw new Error("apiPublicKey required as base64url string or Uint8Array");
  }
  if (pk.length !== 32) {
    throw new Error("apiPublicKey must decode to 32 bytes");
  }
  const msg = new TextEncoder().encode(apiChallengeMessage(blockHash, timestamp));
  const sig = fromBase64Url(apiChallenge);
  const valid = nacl.sign.detached.verify(msg, sig, pk);
  return { checked: true, valid };
}

function formatHumanReport(report, envelope) {
  const lines = [
    `File-sign verification: ${report.verified ? "PASS" : "FAIL"}`,
    `Profile: ${report.profile || envelope?.profile || "—"}`,
    `Who (roditId/keyRef): ${report.who || "—"}`,
    `Addressee: ${envelope?.addressee || "—"}`,
    `Tip (blockHash): ${report.tip || "—"}`,
    `Actual timestamp: ${report.actualTimestamp || "—"}`,
    `Challenge path: ${report.challengePath || "—"}`,
    `Hash (${report.mode || envelope?.mode || "?"}): ${report.hash || "—"}`
  ];
  if (report.passportKeyBound != null) {
    lines.push(`Passport key bound (RPC): ${report.passportKeyBound}`);
  }
  if (report.tipExists != null) {
    lines.push(`Tip exists on chain (RPC): ${report.tipExists}`);
  }
  if (report.reasons?.length) {
    lines.push("Notes:");
    for (const r of report.reasons) lines.push(`  - ${r}`);
  }
  return lines.join("\n");
}

/**
 * Local verify of a detached package (+ optional content hash / path).
 */
function verifyPackage({
  package: pkg,
  path: filePath,
  hash: suppliedHash,
  apiPublicKey = null,
  expectedAddressee = null
} = {}) {
  const report = {
    ok: false,
    verified: false,
    profile: null,
    who: null,
    tip: null,
    actualTimestamp: null,
    challengePath: null,
    hash: null,
    mode: null,
    reasons: []
  };

  try {
    if (!pkg || typeof pkg !== "object") {
      throw new Error("package required");
    }
    const envelope = pkg.envelope;
    const agentSig = pkg.agentSig;
    if (!envelope || !agentSig) {
      throw new Error("package must include envelope and agentSig");
    }
    if (envelope.profile !== FILESIGN_PROFILE) {
      throw new Error(`Unknown profile ${JSON.stringify(envelope.profile)}`);
    }
    normalizeMode(envelope.mode);
    validateSha256Hex(envelope.hash);

    report.profile = envelope.profile;
    report.who = envelope.roditId || envelope.keyRef;
    report.tip = envelope.blockHash || null;
    report.actualTimestamp = envelope.timestamp;
    report.hash = envelope.hash;
    report.mode = envelope.mode;

    if (expectedAddressee != null && String(expectedAddressee).trim()) {
      if (String(envelope.addressee).trim() !== String(expectedAddressee).trim()) {
        throw new Error(
          `addressee mismatch: envelope ${JSON.stringify(envelope.addressee)} vs expected ${JSON.stringify(expectedAddressee)}`
        );
      }
    }

    let contentHash = suppliedHash ? validateSha256Hex(suppliedHash) : null;
    if (filePath) {
      if (envelope.mode === "prehash" && !suppliedHash) {
        const buf = fs.readFileSync(path.resolve(filePath));
        contentHash = crypto.createHash("sha256").update(buf).digest("hex");
      } else if (envelope.mode !== "prehash") {
        const resolved = path.resolve(filePath);
        if (envelope.mode === "jcs") {
          const text = fs.readFileSync(resolved, "utf8");
          parseCanonicalJson(text);
          contentHash = crypto.createHash("sha256").update(text, "utf8").digest("hex");
        } else {
          const buf = fs.readFileSync(resolved);
          contentHash = crypto.createHash("sha256").update(buf).digest("hex");
        }
      }
    }
    if (contentHash && contentHash !== envelope.hash) {
      throw new Error("content hash mismatch");
    }
    if (!contentHash && !filePath && !suppliedHash) {
      report.reasons.push("content hash not checked (no path or hash supplied)");
    }

    const pub = pkg.publicKey ? fromBase64Url(pkg.publicKey) : null;
    if (!pub || pub.length !== 32) {
      throw new Error("package.publicKey (base64url, 32 bytes) required for local verify");
    }
    const bytes = envelopeSigningBytes(envelope);
    const sig = fromBase64Url(agentSig);
    if (!nacl.sign.detached.verify(bytes, sig, pub)) {
      throw new Error("agentSig verification failed");
    }

    if (envelope.apiChallenge && envelope.blockHash && apiPublicKey) {
      const ch = verifyApiChallenge({
        apiChallenge: envelope.apiChallenge,
        blockHash: envelope.blockHash,
        timestamp: envelope.timestamp,
        apiPublicKey
      });
      if (!ch.valid) {
        throw new Error("apiChallenge verification failed");
      }
      report.challengePath = "apiChallenge";
    } else if (envelope.apiChallenge && envelope.blockHash && !apiPublicKey) {
      report.challengePath = "apiChallenge-present-unchecked";
      report.reasons.push(
        "apiChallenge present but apiPublicKey not supplied — challenge not verified offline"
      );
    } else if (envelope.blockHash && envelope.noncetsHex) {
      report.challengePath = "hmac-requires-api";
      report.reasons.push(
        "no apiChallenge (or no apiPublicKey); HMAC re-derive via POST /api/filesign/check-hmac when baseUrl is set"
      );
    } else {
      report.challengePath = "legacy-or-missing-watermark";
      report.reasons.push("blockHash/apiChallenge absent — watermark weak/legacy");
    }

    report.ok = true;
    report.verified = true;
    report.human = formatHumanReport(report, envelope);
    return report;
  } catch (err) {
    report.ok = false;
    report.verified = false;
    report.reasons.push(err.message || String(err));
    report.human = formatHumanReport(report, pkg?.envelope || null);
    return report;
  }
}

async function fetchApiPubkey(baseUrl = defaultBaseUrl()) {
  const root = String(baseUrl || defaultBaseUrl()).replace(/\/$/, "");
  const res = await fetch(`${root}/api/filesign/api-pubkey`);
  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  return data?.publicKey || null;
}

async function checkHmacIssuance({
  baseUrl = defaultBaseUrl(),
  blockHash,
  timestamp,
  noncetsHex
} = {}) {
  const root = String(baseUrl || defaultBaseUrl()).replace(/\/$/, "");
  const res = await fetch(`${root}/api/filesign/check-hmac`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ blockHash, timestamp, noncetsHex })
  });
  if (res.status === 503) {
    return { ok: false, checked: false, unavailable: true, reason: "hmac_unavailable" };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      checked: false,
      reason: data?.error?.code || `http_${res.status}`
    };
  }
  return {
    ok: Boolean(data.ok),
    checked: Boolean(data.checked),
    reason: data.reason || null,
    algorithm: data.algorithm
  };
}

/**
 * Verify from CLI/library inputs (path and/or hash + package object or JSON path).
 * No JWT required. Fetches public api-pubkey / check-hmac when needed.
 */
async function verifyFile({
  path: filePath = null,
  hash: userHash = null,
  sig,
  apiPublicKey = null,
  expectedAddressee = null,
  baseUrl = defaultBaseUrl(),
  skipHmacApi = false
} = {}) {
  let pkg = sig;
  if (typeof sig === "string") {
    const text = fs.existsSync(sig) ? fs.readFileSync(path.resolve(sig), "utf8") : sig;
    pkg = JSON.parse(text);
    if (pkg.package) pkg = pkg.package;
  }

  let resolvedPubkey = apiPublicKey;
  const envelope = pkg?.envelope;
  if (!resolvedPubkey && envelope?.apiChallenge && envelope?.blockHash) {
    try {
      resolvedPubkey = await fetchApiPubkey(baseUrl);
    } catch {
      resolvedPubkey = null;
    }
  }

  const report = verifyPackage({
    package: pkg,
    path: filePath,
    hash: userHash,
    apiPublicKey: resolvedPubkey,
    expectedAddressee
  });

  const needsHmac =
    !skipHmacApi &&
    report.ok &&
    (report.challengePath === "hmac-requires-api" ||
      report.challengePath === "apiChallenge-present-unchecked") &&
    envelope?.blockHash &&
    envelope?.noncetsHex &&
    envelope?.timestamp;

  if (needsHmac) {
    try {
      const hmac = await checkHmacIssuance({
        baseUrl,
        blockHash: envelope.blockHash,
        timestamp: envelope.timestamp,
        noncetsHex: envelope.noncetsHex
      });
      if (hmac.unavailable) {
        report.reasons.push(
          "HMAC check unavailable on API (watermark secret unset); prefer packages with apiChallenge"
        );
      } else if (hmac.checked && hmac.ok) {
        report.challengePath = "hmac-api";
        report.reasons = (report.reasons || []).filter(
          (r) =>
            !String(r).includes("HMAC re-derive") &&
            !String(r).includes("apiPublicKey not supplied")
        );
        report.reasons.push("HMAC issuance verified via POST /api/filesign/check-hmac");
      } else if (hmac.checked && !hmac.ok) {
        report.ok = false;
        report.verified = false;
        report.challengePath = "hmac-api-mismatch";
        report.reasons.push("HMAC issuance check failed (noncetsHex mismatch)");
        report.human = formatHumanReport(report, envelope);
      } else {
        report.reasons.push(`HMAC check did not complete: ${hmac.reason || "unknown"}`);
      }
      if (report.verified) {
        report.human = formatHumanReport(report, envelope);
      }
    } catch (err) {
      report.reasons.push(`HMAC API call failed: ${err.message || String(err)}`);
      report.human = formatHumanReport(report, envelope);
    }
  } else if (report.challengePath === "apiChallenge" && resolvedPubkey && !apiPublicKey) {
    report.reasons.push("apiPublicKey fetched from GET /api/filesign/api-pubkey");
    report.human = formatHumanReport(report, envelope);
  }

  return report;
}

module.exports = {
  FILESIGN_PROFILE,
  HASH_ALG,
  MODES,
  DEFAULT_BASE,
  defaultBaseUrl,
  canonicalize,
  parseCanonicalJson,
  normalizeMode,
  validateSha256Hex,
  buildEnvelope,
  envelopeSigningBytes,
  signEnvelope,
  apiChallengeMessage,
  verifyApiChallenge,
  formatHumanReport,
  verifyPackage,
  fetchApiPubkey,
  checkHmacIssuance,
  verifyFile,
  toBase64Url,
  fromBase64Url
};
