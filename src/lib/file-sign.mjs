/**
 * Deterministic file hashing + detached digital signing (identyclaw.filesign.v1).
 *
 * Agent signs locally. API never brokers private keys or produces agentSig.
 * Holanonce watermark from GET /api/holanonce16ts (optional blockHash + apiChallenge).
 * Do not reuse HOLA checksums or HOLA wire format.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import {
  defaultBaseUrl,
  loadJwt,
  loadNearCredentials,
  loadHolaClient,
  loadSessionsMeta,
} from "./paths.mjs";
import { ensureSession } from "./session.mjs";
import { canonicalize, parseCanonicalJson } from "./jcs.mjs";

const require = createRequire(import.meta.url);
const nacl = require("tweetnacl");

export const FILESIGN_PROFILE = "identyclaw.filesign.v1";
export const HASH_ALG = "sha256";
export const MODES = Object.freeze(["raw", "jcs", "prehash"]);

const HEX64 = /^[0-9a-f]{64}$/;

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(text) {
  const s = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return new Uint8Array(Buffer.from(s + pad, "base64"));
}

function allowLegacyWatermark() {
  const v = (process.env.IDENTYCLAW_FILESIGN_ALLOW_LEGACY || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/**
 * @param {string} mode
 */
export function normalizeMode(mode) {
  const m = (mode || "raw").toString().trim().toLowerCase();
  if (!MODES.includes(m)) {
    throw new Error(`Unknown mode ${JSON.stringify(mode)}; expected raw|jcs|prehash`);
  }
  return m;
}

/**
 * @param {string} hex
 */
export function validateSha256Hex(hex) {
  const h = String(hex || "").trim().toLowerCase();
  if (!HEX64.test(h)) {
    throw new Error("hash must be 64 lowercase hex characters (SHA-256)");
  }
  return h;
}

/**
 * Stream-hash a file (SHA-256). Never uploads bytes.
 * @param {string} filePath
 * @param {{ mode?: string }} [opts]
 */
export async function hashFile(filePath, opts = {}) {
  const mode = normalizeMode(opts.mode || "raw");
  if (mode === "prehash") {
    throw new Error("mode prehash requires --hash; do not hash a path as prehash");
  }
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Not a file: ${resolved}`);
  }

  if (mode === "jcs") {
    const text = fs.readFileSync(resolved, "utf8");
    parseCanonicalJson(text); // reject non-canonical
    const hash = crypto.createHash("sha256").update(text, "utf8").digest("hex");
    return {
      ok: true,
      path: resolved,
      mode,
      hashAlg: HASH_ALG,
      hash,
      bytes: Buffer.byteLength(text, "utf8"),
    };
  }

  const hash = await new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const stream = fs.createReadStream(resolved);
    stream.on("error", reject);
    stream.on("data", (chunk) => h.update(chunk));
    stream.on("end", () => resolve(h.digest("hex")));
  });
  const bytes = fs.statSync(resolved).size;
  return {
    ok: true,
    path: resolved,
    mode,
    hashAlg: HASH_ALG,
    hash,
    bytes,
  };
}

/**
 * Fetch holanonce watermark fields for file-sign (no addressee).
 * @returns {Promise<{ timestamp: string, noncetsHex: string, blockHash?: string, apiChallenge?: string, algorithm?: string, requestId?: string }>}
 */
export async function fetchHolanonce({
  baseUrl = defaultBaseUrl(),
  credentialsPath = null,
} = {}) {
  let jwt = loadJwt(baseUrl);
  if (!jwt) {
    await ensureSession({ baseUrl, force: true, credentialsPath });
    jwt = loadJwt(baseUrl);
  }
  if (!jwt) {
    throw new Error("No host JWT — ensure_session failed");
  }

  const { getNonce } = loadHolaClient();
  const data = await getNonce({ baseUrl, jwt });
  if (!data?.noncetsHex || !data?.timestamp) {
    throw new Error("Holanonce response missing noncetsHex or timestamp");
  }
  return {
    timestamp: data.timestamp,
    noncetsHex: String(data.noncetsHex).toUpperCase(),
    blockHash: data.blockHash || undefined,
    apiChallenge: data.apiChallenge || undefined,
    algorithm: data.algorithm,
    requestId: data.requestId,
    length: data.length,
  };
}

function resolveRoditId({ baseUrl, credentialsPath }) {
  const meta = loadSessionsMeta()[baseUrl] || {};
  return meta.tokenId || null;
}

/**
 * Build the unsigned envelope object (undefined fields omitted).
 */
export function buildEnvelope({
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
  hashAlg = HASH_ALG,
}) {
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
    mode: normalizeMode(mode),
  };
  if (blockHash) envelope.blockHash = String(blockHash);
  if (apiChallenge) envelope.apiChallenge = String(apiChallenge);
  if (filename) envelope.filename = String(filename);
  if (mediaType) envelope.mediaType = String(mediaType);
  if (soleControl === true) envelope.soleControl = true;
  return envelope;
}

/**
 * Canonical bytes covered by agentSig.
 * @param {object} envelope
 */
export function envelopeSigningBytes(envelope) {
  if (!envelope || typeof envelope !== "object") {
    throw new Error("envelope required");
  }
  if (envelope.profile !== FILESIGN_PROFILE) {
    throw new Error(`Unknown profile ${JSON.stringify(envelope.profile)}`);
  }
  return new TextEncoder().encode(canonicalize(envelope));
}

/**
 * Sign envelope with tweetnacl 64-byte secret key.
 */
export function signEnvelope(envelope, secretKey) {
  if (!(secretKey instanceof Uint8Array) || secretKey.length !== 64) {
    throw new Error("secretKey must be a 64-byte Ed25519 secret key (tweetnacl)");
  }
  const bytes = envelopeSigningBytes(envelope);
  const sig = nacl.sign.detached(bytes, secretKey);
  const publicKey = secretKey.slice(32);
  return {
    envelope,
    agentSig: toBase64Url(sig),
    publicKey: toBase64Url(publicKey),
  };
}

/**
 * UTF-8 message for apiChallenge per target swagger: blockHash + LF + timestamp.
 */
export function apiChallengeMessage(blockHash, timestamp) {
  return `${blockHash}\n${timestamp}`;
}

/**
 * Verify optional apiChallenge with API Passport Ed25519 public key (32 raw bytes or base64url).
 */
export function verifyApiChallenge({ apiChallenge, blockHash, timestamp, apiPublicKey }) {
  if (!apiChallenge || !blockHash || !timestamp || !apiPublicKey) {
    return { checked: false, valid: null };
  }
  let pk;
  if (apiPublicKey instanceof Uint8Array) {
    pk = apiPublicKey;
  } else if (typeof apiPublicKey === "string") {
    const s = apiPublicKey.trim();
    if (s.startsWith("ed25519:")) {
      // NEAR-style: not expected for API passport here; treat as base58 would need bs58 —
      // callers should pass raw/base64url for v1.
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

/**
 * Local verify of a detached package (+ optional content hash / path).
 */
export function verifyPackage({
  package: pkg,
  path: filePath,
  hash: suppliedHash,
  apiPublicKey = null,
  expectedAddressee = null,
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
    reasons: [],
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

    // Content hash check when path or hash supplied
    let contentHash = suppliedHash ? validateSha256Hex(suppliedHash) : null;
    if (filePath) {
      const mode = envelope.mode === "prehash" ? "raw" : envelope.mode;
      // For prehash packages, verifying a path still hashes raw/jcs as recorded —
      // if mode is prehash, path hash uses raw unless caller only supplies --hash.
      if (envelope.mode === "prehash" && !suppliedHash) {
        // Hash path as raw for comparison against claimed content hash
        const buf = fs.readFileSync(path.resolve(filePath));
        contentHash = crypto.createHash("sha256").update(buf).digest("hex");
      } else if (envelope.mode !== "prehash") {
        // sync path for verify simplicity when jcs; stream for raw via sync for small/large —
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

    // Challenge path
    if (envelope.apiChallenge && envelope.blockHash && apiPublicKey) {
      const ch = verifyApiChallenge({
        apiChallenge: envelope.apiChallenge,
        blockHash: envelope.blockHash,
        timestamp: envelope.timestamp,
        apiPublicKey,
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

export function formatHumanReport(report, envelope) {
  const lines = [
    `File-sign verification: ${report.verified ? "PASS" : "FAIL"}`,
    `Profile: ${report.profile || envelope?.profile || "—"}`,
    `Who (roditId/keyRef): ${report.who || "—"}`,
    `Addressee: ${envelope?.addressee || "—"}`,
    `Tip (blockHash): ${report.tip || "—"}`,
    `Actual timestamp: ${report.actualTimestamp || "—"}`,
    `Challenge path: ${report.challengePath || "—"}`,
    `Hash (${report.mode || envelope?.mode || "?"}): ${report.hash || "—"}`,
  ];
  if (report.reasons?.length) {
    lines.push("Notes:");
    for (const r of report.reasons) lines.push(`  - ${r}`);
  }
  return lines.join("\n");
}

/**
 * High-level: hash or accept user hash → holanonce → local sign → detached package.
 */
export async function signFile({
  path: filePath = null,
  hash: userHash = null,
  mode = null,
  addressee,
  baseUrl = defaultBaseUrl(),
  credentialsPath = null,
  filename = null,
  mediaType = null,
  soleControl = true,
  allowLegacy = null,
} = {}) {
  if (!addressee || !String(addressee).trim()) {
    throw new Error("--addressee required (agent-chosen)");
  }
  if (!filePath && !userHash) {
    throw new Error("provide --path and/or --hash");
  }
  if (filePath && userHash) {
    throw new Error("provide either --path or --hash, not both");
  }

  let contentMode;
  let hash;
  let resolvedPath = null;
  if (userHash) {
    contentMode = normalizeMode(mode || "prehash");
    if (contentMode !== "prehash") {
      throw new Error("user-supplied hash requires mode prehash");
    }
    hash = validateSha256Hex(userHash);
  } else {
    contentMode = normalizeMode(mode || "raw");
    if (contentMode === "prehash") {
      throw new Error("mode prehash requires --hash");
    }
    const hashed = await hashFile(filePath, { mode: contentMode });
    hash = hashed.hash;
    resolvedPath = hashed.path;
  }

  // Session + roditId
  let roditId = resolveRoditId({ baseUrl, credentialsPath });
  if (!roditId) {
    const s = await ensureSession({ baseUrl, force: true, credentialsPath });
    roditId = s.tokenId;
  }
  if (!roditId) {
    throw new Error("tokenId unknown — ensure Passport is minted and ensure_session succeeds");
  }

  let watermark;
  try {
    watermark = await fetchHolanonce({ baseUrl, credentialsPath });
  } catch (err) {
    throw new Error(
      `Holanonce fetch failed (refuse sign): ${err.message || String(err)}`
    );
  }

  const legacyOk =
    allowLegacy === null ? allowLegacyWatermark() : !!allowLegacy;
  if (!watermark.blockHash && !legacyOk) {
    throw new Error(
      "Holanonce missing blockHash (watermark mint not enabled on API). " +
        "Refuse sign unless IDENTYCLAW_FILESIGN_ALLOW_LEGACY=1 or --allow-legacy"
    );
  }

  const envelope = buildEnvelope({
    roditId,
    addressee,
    timestamp: watermark.timestamp,
    blockHash: watermark.blockHash,
    noncetsHex: watermark.noncetsHex,
    apiChallenge: watermark.apiChallenge,
    hash,
    mode: contentMode,
    filename: filename || (resolvedPath ? path.basename(resolvedPath) : undefined),
    mediaType,
    soleControl: soleControl === true,
  });

  const creds = loadNearCredentials(credentialsPath);
  const { nearPrivateKeyToSigningSecretKey } = loadHolaClient();
  const secretKey = nearPrivateKeyToSigningSecretKey(creds.nearPrivateKey);
  const signed = signEnvelope(envelope, secretKey);

  return {
    ok: true,
    package: {
      envelope: signed.envelope,
      agentSig: signed.agentSig,
      publicKey: signed.publicKey,
    },
    watermark: {
      algorithm: watermark.algorithm,
      requestId: watermark.requestId,
      hasBlockHash: !!watermark.blockHash,
      hasApiChallenge: !!watermark.apiChallenge,
    },
  };
}

/**
 * Fetch API Passport pubkey for offline apiChallenge (public).
 * @param {string} [baseUrl]
 * @returns {Promise<string|null>} base64url public key
 */
export async function fetchApiPubkey(baseUrl = defaultBaseUrl()) {
  const root = String(baseUrl || defaultBaseUrl()).replace(/\/$/, "");
  const res = await fetch(`${root}/api/filesign/api-pubkey`);
  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  return data?.publicKey || null;
}

/**
 * Thin HMAC issuance check (public). Does not verify agentSig.
 * @returns {Promise<{ ok: boolean, checked: boolean, reason?: string|null, unavailable?: boolean }>}
 */
export async function checkHmacIssuance({
  baseUrl = defaultBaseUrl(),
  blockHash,
  timestamp,
  noncetsHex,
} = {}) {
  const root = String(baseUrl || defaultBaseUrl()).replace(/\/$/, "");
  const res = await fetch(`${root}/api/filesign/check-hmac`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ blockHash, timestamp, noncetsHex }),
  });
  if (res.status === 503) {
    return { ok: false, checked: false, unavailable: true, reason: "hmac_unavailable" };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      checked: false,
      reason: data?.error?.code || `http_${res.status}`,
    };
  }
  return {
    ok: Boolean(data.ok),
    checked: Boolean(data.checked),
    reason: data.reason || null,
    algorithm: data.algorithm,
  };
}

/**
 * Verify from CLI/tool inputs (path and/or hash + package object or JSON path).
 * When apiPublicKey is omitted and envelope has apiChallenge, fetches GET /api/filesign/api-pubkey.
 * When offline apiChallenge cannot be checked, calls POST /api/filesign/check-hmac if baseUrl reachable.
 */
export async function verifyFile({
  path: filePath = null,
  hash: userHash = null,
  sig,
  apiPublicKey = null,
  expectedAddressee = null,
  baseUrl = defaultBaseUrl(),
  skipHmacApi = false,
} = {}) {
  let pkg = sig;
  if (typeof sig === "string") {
    const text = fs.existsSync(sig)
      ? fs.readFileSync(path.resolve(sig), "utf8")
      : sig;
    pkg = JSON.parse(text);
    if (pkg.package) pkg = pkg.package;
  }

  let resolvedPubkey = apiPublicKey;
  const envelope = pkg?.envelope;
  if (
    !resolvedPubkey &&
    envelope?.apiChallenge &&
    envelope?.blockHash
  ) {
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
    expectedAddressee,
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
        noncetsHex: envelope.noncetsHex,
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
        report.reasons.push(
          `HMAC check did not complete: ${hmac.reason || "unknown"}`
        );
      }
      if (report.verified) {
        report.human = formatHumanReport(report, envelope);
      }
    } catch (err) {
      report.reasons.push(
        `HMAC API call failed: ${err.message || String(err)}`
      );
      report.human = formatHumanReport(report, envelope);
    }
  } else if (
    report.challengePath === "apiChallenge" &&
    resolvedPubkey &&
    !apiPublicKey
  ) {
    report.reasons.push("apiPublicKey fetched from GET /api/filesign/api-pubkey");
    report.human = formatHumanReport(report, envelope);
  }

  return report;
}
