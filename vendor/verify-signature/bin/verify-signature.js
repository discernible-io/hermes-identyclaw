#!/usr/bin/env node
"use strict";

const { buildSignatureReport, verifyFile } = require("../lib/report");
const {
  buildSignatureReportViaRpc,
  verifyFileViaRpc
} = require("../lib/verify-rpc");

function usage() {
  process.stderr.write(`Usage:
  verify-signature verify (--path FILE | --hash HEX) --sig PKG.json
    [--api-pubkey B64URL] [--expected-addressee X] [--rpc]
    [--base-url URL] [--skip-hmac-api] [--skip-tip-check]

  verify-signature report (...same flags...)

Verify paths:
  default   Local crypto (hash + agentSig + apiChallenge). Optional public
            GET /api/filesign/api-pubkey and POST /api/filesign/check-hmac.
            No IdentyClaw Passport / JWT required.
  --rpc     Same local verify, then bind roditId → current owner_id public key
            via NEAR RPC; optional get-block(blockHash)

RPC env (required with --rpc):
  NEAR_RPC_URL          e.g. https://rpc.mainnet.fastnear.com
  NEAR_CONTRACT_ID      e.g. genaaaa-identyclaw-com.near
  NEAR_RPC_TIMEOUT      optional milliseconds

API env (optional helpers):
  IDENTYCLAW_BASE_URL   default https://api.identyclaw.com
`);
}

function parseArgs(argv) {
  const args = [...argv];
  const command = args.shift();
  const options = {
    useRpc: false,
    skipHmacApi: false,
    skipTipCheck: false,
    path: null,
    hash: null,
    sig: null,
    apiPublicKey: null,
    expectedAddressee: null,
    baseUrl: process.env.IDENTYCLAW_BASE_URL,
    nearRpcUrl: process.env.NEAR_RPC_URL,
    nearContractId: process.env.NEAR_CONTRACT_ID
  };

  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === "--rpc") {
      options.useRpc = true;
    } else if (flag === "--skip-hmac-api") {
      options.skipHmacApi = true;
    } else if (flag === "--skip-tip-check") {
      options.skipTipCheck = true;
    } else if (flag === "--path") {
      options.path = args[++i];
    } else if (flag === "--hash") {
      options.hash = args[++i];
    } else if (flag === "--sig") {
      options.sig = args[++i];
    } else if (flag === "--api-pubkey") {
      options.apiPublicKey = args[++i];
    } else if (flag === "--expected-addressee") {
      options.expectedAddressee = args[++i];
    } else if (flag === "--base-url") {
      options.baseUrl = args[++i];
    } else if (flag === "--near-rpc-url") {
      options.nearRpcUrl = args[++i];
    } else if (flag === "--near-contract-id") {
      options.nearContractId = args[++i];
    } else if (flag === "--help" || flag === "-h") {
      usage();
      process.exit(0);
    } else {
      process.stderr.write(`Unknown argument: ${flag}\n`);
      usage();
      process.exit(1);
    }
  }

  return { command, options };
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (!command || !["verify", "report"].includes(command)) {
    usage();
    process.exit(1);
  }
  if (!options.sig) {
    process.stderr.write("--sig PKG.json is required\n");
    usage();
    process.exit(1);
  }
  if (!options.path && !options.hash) {
    process.stderr.write("provide --path FILE and/or --hash HEX\n");
    usage();
    process.exit(1);
  }

  const verifyOptions = {
    path: options.path,
    hash: options.hash,
    sig: options.sig,
    apiPublicKey: options.apiPublicKey,
    expectedAddressee: options.expectedAddressee,
    baseUrl: options.baseUrl,
    skipHmacApi: options.skipHmacApi,
    nearRpcUrl: options.nearRpcUrl,
    nearContractId: options.nearContractId,
    skipTipCheck: options.skipTipCheck
  };

  let result;
  if (command === "verify") {
    result = options.useRpc
      ? await verifyFileViaRpc(verifyOptions)
      : await verifyFile(verifyOptions);
  } else {
    result = options.useRpc
      ? await buildSignatureReportViaRpc(verifyOptions)
      : await buildSignatureReport(verifyOptions);
  }

  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exit(result.verified ? 0 : 1);
}

main().catch((err) => {
  process.stderr.write(
    JSON.stringify({ verified: false, error: err.message }) + "\n"
  );
  process.exit(1);
});
