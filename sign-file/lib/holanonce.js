"use strict";

const { getNonce } = require("@rodit/hola-client");

const DEFAULT_BASE = "https://api.identyclaw.com";

function defaultBaseUrl() {
  return (process.env.IDENTYCLAW_BASE_URL || DEFAULT_BASE).replace(/\/$/, "");
}

/**
 * Fetch holanonce watermark fields for file-sign (no addressee).
 * Caller supplies a host JWT — this package does not manage login sessions.
 *
 * @returns {Promise<{ timestamp: string, noncetsHex: string, blockHash?: string, apiChallenge?: string, algorithm?: string, requestId?: string, length?: unknown }>}
 */
async function fetchHolanonce({ baseUrl = defaultBaseUrl(), jwt } = {}) {
  if (!jwt || typeof jwt !== "string") {
    throw new Error("jwt required for holanonce (host Passport session)");
  }
  const data = await getNonce({
    baseUrl: String(baseUrl || defaultBaseUrl()).replace(/\/$/, ""),
    jwt
  });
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
    length: data.length
  };
}

module.exports = {
  DEFAULT_BASE,
  defaultBaseUrl,
  fetchHolanonce
};
