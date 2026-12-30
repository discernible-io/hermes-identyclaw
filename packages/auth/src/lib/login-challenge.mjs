/**
 * Direct A2A / peer login can mint its own timestamp + nonce.
 * The receiving host checks freshness and single-use; it does not require
 * that GET /api/login/timestamp issued those values.
 */

const TIMESTAMP_FALLBACK_CODES = new Set([
  "TIMESTAMP_EXPIRED",
  "LOGIN_CHALLENGE_TIMESTAMP_INVALID",
  "INVALID_LOGIN_TIMESTAMP",
]);

export function loginResultCode(result) {
  if (!result || typeof result !== "object") return "";
  return String(
    result.errorCode || result.failureReason || result.code || ""
  ).trim();
}

/**
 * Retry with the peer challenge only when the host rejected the
 * self-issued clock. Signature / nonce / allowlist failures stay as-is.
 */
export function shouldFallbackToPeerLoginChallenge(result) {
  if (!result || result.jwt_token) return false;
  const code = loginResultCode(result);
  if (TIMESTAMP_FALLBACK_CODES.has(code)) return true;
  const msg = String(result.error || result.message || result.failureMessage || "");
  return /clock skew|timestamp invalid|too far in the future|older than the allowed max age/i.test(
    msg
  );
}

export function selfIssuedLoginOptions(apiEndpoint, challenge) {
  const timestamp = Number(challenge?.timestamp);
  const nonce = typeof challenge?.nonce === "string" ? challenge.nonce.trim() : "";
  if (!Number.isInteger(timestamp) || timestamp <= 0) {
    throw new Error("self-issued login timestamp must be Unix seconds");
  }
  if (!nonce) {
    throw new Error("self-issued login nonce required");
  }
  return { apiEndpoint, timestamp, nonce };
}
