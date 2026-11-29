#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { hashFile, signFile, defaultBaseUrl } = require("../lib/sign");

function usage() {
  process.stderr.write(`Usage:
  sign-file hash --path FILE [--mode raw|jcs]
  sign-file sign (--path FILE [--mode raw|jcs] | --hash HEX) --addressee ID
    --near-private-key KEY --rodit-id ID --jwt JWT
    [--out FILE] [--base-url URL] [--allow-legacy]
    [--filename NAME] [--media-type TYPE]

Environment alternatives:
  NEAR_PRIVATE_KEY / IDENTYCLAW_NEAR_PRIVATE_KEY
  RODIT_ID / IDENTYCLAW_RODIT_ID
  IDENTYCLAW_JWT
  IDENTYCLAW_BASE_URL
  IDENTYCLAW_FILESIGN_ALLOW_LEGACY=1

For agent hosts (Hermes/OpenClaw), prefer their CLI — they supply JWT via
Passport login (@rodit/rodit-auth-be). This binary is for library/CI use.
`);
}

function parseArgs(argv) {
  const args = [...argv];
  const command = args.shift();
  const options = {
    path: null,
    hash: null,
    mode: null,
    addressee: null,
    nearPrivateKey:
      process.env.NEAR_PRIVATE_KEY ||
      process.env.IDENTYCLAW_NEAR_PRIVATE_KEY ||
      null,
    roditId: process.env.RODIT_ID || process.env.IDENTYCLAW_RODIT_ID || null,
    jwt: process.env.IDENTYCLAW_JWT || null,
    baseUrl: process.env.IDENTYCLAW_BASE_URL || defaultBaseUrl(),
    out: null,
    allowLegacy: null,
    filename: null,
    mediaType: null
  };

  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === "--path") options.path = args[++i];
    else if (flag === "--hash") options.hash = args[++i];
    else if (flag === "--mode") options.mode = args[++i];
    else if (flag === "--addressee") options.addressee = args[++i];
    else if (flag === "--near-private-key") options.nearPrivateKey = args[++i];
    else if (flag === "--rodit-id") options.roditId = args[++i];
    else if (flag === "--jwt") options.jwt = args[++i];
    else if (flag === "--base-url") options.baseUrl = args[++i];
    else if (flag === "--out") options.out = args[++i];
    else if (flag === "--filename") options.filename = args[++i];
    else if (flag === "--media-type") options.mediaType = args[++i];
    else if (flag === "--allow-legacy") options.allowLegacy = true;
    else if (flag === "--help" || flag === "-h") {
      usage();
      process.exit(0);
    } else {
      process.stderr.write(`Unknown argument: ${flag}\n`);
      usage();
      process.exit(2);
    }
  }
  return { command, options };
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (!command || command === "help") {
    usage();
    process.exit(command ? 0 : 2);
  }

  if (command === "hash") {
    if (!options.path) {
      process.stderr.write("--path required\n");
      process.exit(2);
    }
    const result = await hashFile(options.path, { mode: options.mode || "raw" });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  if (command === "sign") {
    const result = await signFile({
      path: options.path,
      hash: options.hash,
      mode: options.mode,
      addressee: options.addressee,
      nearPrivateKey: options.nearPrivateKey,
      roditId: options.roditId,
      jwt: options.jwt,
      baseUrl: options.baseUrl,
      filename: options.filename,
      mediaType: options.mediaType,
      allowLegacy: options.allowLegacy
    });
    const text = `${JSON.stringify(result, null, 2)}\n`;
    if (options.out) {
      fs.writeFileSync(path.resolve(options.out), text, "utf8");
    }
    process.stdout.write(text);
    return;
  }

  process.stderr.write(`Unknown command: ${command}\n`);
  usage();
  process.exit(2);
}

main().catch((err) => {
  process.stderr.write(`${err.message || String(err)}\n`);
  process.exit(1);
});
