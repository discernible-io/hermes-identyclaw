"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { parseCanonicalJson } = require("./jcs");
const { HASH_ALG, normalizeMode } = require("./envelope");

/**
 * Stream-hash a file (SHA-256). Never uploads bytes.
 * @param {string} filePath
 * @param {{ mode?: string }} [opts]
 */
async function hashFile(filePath, opts = {}) {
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
    parseCanonicalJson(text);
    const hash = crypto.createHash("sha256").update(text, "utf8").digest("hex");
    return {
      ok: true,
      path: resolved,
      mode,
      hashAlg: HASH_ALG,
      hash,
      bytes: Buffer.byteLength(text, "utf8")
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
    bytes
  };
}

module.exports = { hashFile };
