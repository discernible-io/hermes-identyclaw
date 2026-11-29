"use strict";

/**
 * Optional NEAR RPC binding for file-sign packages:
 *   - roditId → current owner_id public key must equal package.publicKey
 *   - optional get-block(blockHash) to confirm tip exists
 */

const { verifyFile, formatHumanReport, fromBase64Url } = require("./verify");

function ensureNearEnv({ nearRpcUrl, nearContractId } = {}) {
  if (nearRpcUrl) process.env.NEAR_RPC_URL = nearRpcUrl;
  if (nearContractId) process.env.NEAR_CONTRACT_ID = nearContractId;

  const rpc = process.env.NEAR_RPC_URL;
  const contract = process.env.NEAR_CONTRACT_ID;
  if (!rpc) {
    throw new Error(
      "NEAR_RPC_URL is required for --rpc verification (e.g. https://rpc.mainnet.fastnear.com)"
    );
  }
  if (!contract) {
    throw new Error(
      "NEAR_CONTRACT_ID is required for --rpc verification (e.g. genaaaa-identyclaw-com.near)"
    );
  }
  return { rpc, contract };
}

function isRoditTokenExpired(token) {
  const notAfter = token?.metadata?.not_after;
  if (!notAfter || String(notAfter).startsWith("1970-01-01")) {
    return false;
  }
  const notAfterMs = Date.parse(String(notAfter));
  if (Number.isNaN(notAfterMs)) {
    return false;
  }
  return Date.now() > notAfterMs;
}

function publicKeysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function checkTipExists(blockHash) {
  const { blockchainService } = require("@rodit/rodit-auth-be");
  const response = await blockchainService.fetchNearRpc(
    {
      jsonrpc: "2.0",
      id: "verify-signature-tip",
      method: "block",
      params: { block_id: blockHash }
    },
    { operation: "verify_signature_tip", sourceId: "verify-signature.verify-rpc" }
  );
  const hash = response?.result?.header?.hash;
  return Boolean(hash);
}

/**
 * Local crypto verify, then bind Passport key + optional tip via NEAR RPC.
 */
async function verifyFileViaRpc(options = {}) {
  const {
    nearRpcUrl,
    nearContractId,
    skipTipCheck = false,
    ...verifyOptions
  } = options;

  ensureNearEnv({ nearRpcUrl, nearContractId });

  const report = await verifyFile(verifyOptions);
  report.verifyPath = "local+near-rpc";
  report.nearRpcUrl = process.env.NEAR_RPC_URL;
  report.nearContractId = process.env.NEAR_CONTRACT_ID;
  report.checks = {
    localVerified: Boolean(report.verified),
    tokenExists: false,
    tokenActive: false,
    passportKeyBound: false,
    tipExists: null
  };

  if (!report.verified) {
    report.human = formatHumanReport(report, null);
    return report;
  }

  let pkg = verifyOptions.sig;
  if (typeof pkg === "string") {
    const fs = require("fs");
    const path = require("path");
    const text = fs.existsSync(pkg)
      ? fs.readFileSync(path.resolve(pkg), "utf8")
      : pkg;
    pkg = JSON.parse(text);
    if (pkg.package) pkg = pkg.package;
  }

  const envelope = pkg?.envelope;
  const roditId = String(envelope?.roditId || "")
    .trim()
    .toLowerCase();
  if (!/^[a-z]{12}$/.test(roditId)) {
    report.ok = false;
    report.verified = false;
    report.reasons.push("roditId missing or invalid for RPC binding");
    report.human = formatHumanReport(report, envelope);
    return report;
  }

  const { blockchainService } = require("@rodit/rodit-auth-be");
  try {
    const token = await blockchainService.nearorg_rpc_tokenfromroditid(roditId);
    if (!token || !token.token_id) {
      report.ok = false;
      report.verified = false;
      report.reasons.push("passport token missing on chain");
      report.human = formatHumanReport(report, envelope);
      return report;
    }
    report.checks.tokenExists = true;
    report.checks.tokenActive = !isRoditTokenExpired(token);
    report.profilePassport = {
      tokenId: roditId,
      ownerAccountId: token.owner_id || null,
      active: report.checks.tokenActive
    };
    if (!report.checks.tokenActive) {
      report.ok = false;
      report.verified = false;
      report.reasons.push("passport token expired (not_after)");
      report.human = formatHumanReport(report, envelope);
      return report;
    }

    const chainPk = await blockchainService.nearorg_rpc_fetchpublickeybytes(
      token.owner_id
    );
    const packagePk = fromBase64Url(pkg.publicKey);
    const bound =
      chainPk &&
      packagePk &&
      chainPk.length === 32 &&
      packagePk.length === 32 &&
      publicKeysEqual(chainPk, packagePk);
    report.checks.passportKeyBound = Boolean(bound);
    report.passportKeyBound = Boolean(bound);
    if (!bound) {
      report.ok = false;
      report.verified = false;
      report.reasons.push(
        "package.publicKey does not match current Passport owner_id key (current key only)"
      );
      report.human = formatHumanReport(report, envelope);
      return report;
    }
    report.reasons.push("Passport key bound via NEAR RPC (current owner_id)");

    if (!skipTipCheck && envelope?.blockHash) {
      try {
        const exists = await checkTipExists(envelope.blockHash);
        report.checks.tipExists = exists;
        report.tipExists = exists;
        if (!exists) {
          report.ok = false;
          report.verified = false;
          report.reasons.push("blockHash not found via NEAR RPC get-block");
        } else {
          report.reasons.push("blockHash exists on NEAR (get-block)");
        }
      } catch (err) {
        report.checks.tipExists = false;
        report.tipExists = false;
        report.ok = false;
        report.verified = false;
        report.reasons.push(
          `tip check failed: ${err.message || String(err)}`
        );
      }
    } else if (!envelope?.blockHash) {
      report.reasons.push("no blockHash in envelope — tip check skipped");
    }
  } catch (err) {
    report.ok = false;
    report.verified = false;
    report.reasons.push(`RPC binding failed: ${err.message || String(err)}`);
  }

  report.human = formatHumanReport(report, envelope);
  return report;
}

async function buildSignatureReportViaRpc(options = {}) {
  return verifyFileViaRpc(options);
}

module.exports = {
  ensureNearEnv,
  verifyFileViaRpc,
  buildSignatureReportViaRpc,
  checkTipExists
};
