"use strict";

const {
  DEFAULT_BASE,
  defaultBaseUrl,
  verifyFile,
  verifyPackage,
  formatHumanReport,
  FILESIGN_PROFILE,
  buildEnvelope,
  signEnvelope,
  verifyApiChallenge,
  apiChallengeMessage,
  normalizeMode,
  validateSha256Hex,
  fetchApiPubkey,
  checkHmacIssuance,
  canonicalize,
  parseCanonicalJson
} = require("./verify");

/**
 * Build a verification report (local crypto + optional public HMAC/api-pubkey).
 * For NEAR Passport binding use buildSignatureReportViaRpc / --rpc.
 */
async function buildSignatureReport(options = {}) {
  const report = await verifyFile(options);
  return report;
}

module.exports = {
  DEFAULT_BASE,
  defaultBaseUrl,
  FILESIGN_PROFILE,
  verifyFile,
  verifyPackage,
  buildSignatureReport,
  formatHumanReport,
  buildEnvelope,
  signEnvelope,
  verifyApiChallenge,
  apiChallengeMessage,
  normalizeMode,
  validateSha256Hex,
  fetchApiPubkey,
  checkHmacIssuance,
  canonicalize,
  parseCanonicalJson
};
