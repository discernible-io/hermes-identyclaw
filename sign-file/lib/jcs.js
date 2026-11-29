"use strict";

/**
 * Minimal RFC 8785 (JCS) canonicalization for controlled JSON values.
 * Used for file-sign envelopes and optional `jcs` content mode.
 */

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function canonicalize(value) {
  if (value === undefined) {
    throw new Error("JCS cannot encode undefined");
  }
  if (value === null || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("JCS cannot encode non-finite numbers");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "bigint") {
    throw new Error("JCS cannot encode bigint");
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`)
      .join(",")}}`;
  }
  throw new Error(`JCS cannot encode type ${typeof value}`);
}

/**
 * Parse JSON text and require it already be JCS-canonical (fail closed).
 * @param {string} text
 * @returns {unknown}
 */
function parseCanonicalJson(text) {
  if (typeof text !== "string") {
    throw new Error("JSON text must be a string");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON: ${err.message || String(err)}`);
  }
  const canonical = canonicalize(parsed);
  if (canonical !== text) {
    throw new Error(
      "Non-canonical JSON rejected (profile requires pre-canonical input; no silent normalize-then-sign)"
    );
  }
  return parsed;
}

module.exports = {
  canonicalize,
  parseCanonicalJson
};
