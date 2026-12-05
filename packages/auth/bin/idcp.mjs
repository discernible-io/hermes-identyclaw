#!/usr/bin/env node
/**
 * idcp — IdentyClaw Passport helpers for Hermes (host login path).
 *
 * Secrets live under $HERMES_HOME/secrets/ (default ~/.hermes/secrets/).
 * Legacy Podman layout may use hermes-agents-app/secrets/ when HERMES_HOME is unset.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  appDir,
  nearCredentialsDir,
  ensureSecretsLayout,
  defaultBaseUrl,
  loadHolaClient,
  listNearCredentialFiles,
  pinActiveNearCredentials,
  resolveActiveNearCredentialsPath,
} from "../src/lib/paths.mjs";
import {
  ensureSession,
  logout,
  listSessions,
  apiRequest,
  me,
} from "../src/lib/session.mjs";
import { createHolaLine, verifyHolaLine } from "../src/lib/hola.mjs";
import {
  hashFile,
  signFile,
  verifyFile,
  fetchTimestamp,
  witnessFile,
} from "../src/lib/file-sign.mjs";
import {
  encodeQrPayload,
  decodeQrPayload,
  encodeMfskPcm,
  decodeMfskPcm,
  presenceStatus,
} from "../src/lib/channel.mjs";

const PURCHASE_URL = "https://purchase.identyclaw.com";
const PASTE_HINT =
  "Paste ONLY the account_id printed by install-deps / enroll at the purchase page — " +
  "ignore other *.json files under near-credentials/ (leftovers from prior installs).";

function print(obj) {
  console.log(JSON.stringify(obj, null, 2));
}

function usage() {
  console.log(`idcp — IdentyClaw helpers for Hermes

App dir: ${appDir()}
Near credentials: ${nearCredentialsDir()}

Commands:
  enroll                          Create secrets dirs; run gennearaccount if available
  ensure_session [--force] [--base URL]
  logout [--base URL]
  list_sessions
  me [--base URL]
  request METHOD /api/path [--body JSON] [--base URL]
  create_hola [--recipient ID] [--base URL]
  verify_hola --hola '...' [--expected MUNDO] [--base URL] [--report] [--include-profile]
  hash_file --path FILE [--mode raw|jcs]
  fetch_timestamp [--hash HEX] [--base URL]
            (holanonce16ts, or sign-hash when --hash is set — API quorum time only)
  sign_file (--path FILE [--mode raw|jcs] | --hash HEX) --addressee ID
            [--claim TYPE] [--claim-statement TEXT] [--use-sign-hash]
            [--out FILE] [--base URL] [--allow-legacy]
            (default authorship via holanonce; witness → POST /api/filesign/sign-hash)
  witness_hash (--path FILE [--mode raw|jcs] | --hash HEX) --addressee ID
            [--claim-statement TEXT] [--out FILE] [--base URL]
            (claim.type=witness + sign-hash mint, then local Ed25519)
  verify_file (--path FILE | --hash HEX) --sig PKG.json [--api-pubkey B64URL]
              [--expected ADDRESSEE] [--base URL] [--rpc] [--skip-hmac-api] [--skip-tip-check]
              (@rodit/verify-signature; optional NEAR --rpc key/tip binding)
  encode_qr --text '…' [--verify-origin URL] [--expect ID] [--destinatary PIN] [--width N]
  decode_qr --text '…' [--verify-origin URL]
  encode_mfsk --text '…' [--sample-rate N] [--out proof.wav]
  decode_mfsk (--pcm-base64 B64 | --wav proof.wav) [--sample-rate N] [--sof-offset N]
  presence_status [--control-url URL]
              (QR/MFSK codecs via @rodit/hola-qr + @rodit/hola-mfsk; face ≠ proof)
              (WAV CLI also: npx hola-mfsk encode 'HOLA/…' proof.wav)
`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--force") args.force = true;
    else if (a === "--allow-legacy") args.allowLegacy = true;
    else if (a === "--use-sign-hash") args.useSignHash = true;
    else if (a === "--rpc") args.rpc = true;
    else if (a === "--skip-hmac-api") args.skipHmacApi = true;
    else if (a === "--skip-tip-check") args.skipTipCheck = true;
    else if (a === "--report") args.report = true;
    else if (a === "--include-profile") args.includeProfile = true;
    else if (a === "--base" && argv[i + 1]) args.base = argv[++i];
    else if (a === "--body" && argv[i + 1]) args.body = argv[++i];
    else if (a === "--recipient" && argv[i + 1]) args.recipient = argv[++i];
    else if (a === "--hola" && argv[i + 1]) args.hola = argv[++i];
    else if (a === "--expected" && argv[i + 1]) args.expected = argv[++i];
    else if (a === "--credentials" && argv[i + 1]) args.credentials = argv[++i];
    else if (a === "--path" && argv[i + 1]) args.path = argv[++i];
    else if (a === "--mode" && argv[i + 1]) args.mode = argv[++i];
    else if (a === "--hash" && argv[i + 1]) args.hash = argv[++i];
    else if (a === "--addressee" && argv[i + 1]) args.addressee = argv[++i];
    else if (a === "--claim" && argv[i + 1]) args.claim = argv[++i];
    else if (a === "--claim-statement" && argv[i + 1]) args.claimStatement = argv[++i];
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (a === "--sig" && argv[i + 1]) args.sig = argv[++i];
    else if (a === "--api-pubkey" && argv[i + 1]) args.apiPubkey = argv[++i];
    else if (a === "--text" && argv[i + 1]) args.text = argv[++i];
    else if (a === "--verify-origin" && argv[i + 1]) args.verifyOrigin = argv[++i];
    else if (a === "--destinatary" && argv[i + 1]) args.destinatary = argv[++i];
    else if (a === "--token-id" && argv[i + 1]) args.tokenId = argv[++i];
    else if (a === "--width" && argv[i + 1]) args.width = argv[++i];
    else if (a === "--height" && argv[i + 1]) args.height = argv[++i];
    else if (a === "--sample-rate" && argv[i + 1]) args.sampleRate = argv[++i];
    else if (a === "--pcm-base64" && argv[i + 1]) args.pcmBase64 = argv[++i];
    else if (a === "--wav" && argv[i + 1]) args.wav = argv[++i];
    else if (a === "--sof-offset" && argv[i + 1]) args.sofOffset = argv[++i];
    else if (a === "--control-url" && argv[i + 1]) args.controlUrl = argv[++i];
    else if (a === "--help" || a === "-h") args.help = true;
    else args._.push(a);
  }
  return args;
}

function readAccountId(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return raw.account_id || raw.implicit_account_id || null;
  } catch {
    return null;
  }
}

function enrollResult({ already, method, credentialsPath, files, extra = {} }) {
  const account_id = credentialsPath ? readAccountId(credentialsPath) : null;
  const multi = files.length > 1;
  return {
    ok: true,
    already: !!already,
    method: method || undefined,
    near_credentials_dir: nearCredentialsDir(),
    files,
    credentials: credentialsPath || undefined,
    account_id,
    purchase: PURCHASE_URL,
    warning: multi
      ? `Multiple credential files present (${files.length}). Using the printed account_id / credentials path only.`
      : undefined,
    next_human: `${PASTE_HINT} Then: hermes identyclaw me`,
    ...extra,
  };
}

async function cmdEnroll() {
  ensureSecretsLayout();
  const dir = nearCredentialsDir();
  const existing = listNearCredentialFiles(dir);

  if (existing.length > 0) {
    const credentialsPath = resolveActiveNearCredentialsPath(null);
    if (credentialsPath) {
      pinActiveNearCredentials(credentialsPath);
      if (!process.env.NEAR_CREDENTIALS_FILE_PATH?.trim()) {
        process.env.NEAR_CREDENTIALS_FILE_PATH = credentialsPath;
      }
    }
    print(
      enrollResult({
        already: true,
        credentialsPath,
        files: existing,
      })
    );
    return;
  }

  const candidates = [
    process.env.GENNEARACCOUNT_BIN,
    "gennearaccount",
    path.join(process.env.HOME || "", "gennearaccount/src/gennearaccount"),
  ].filter(Boolean);

  let ran = null;
  for (const bin of candidates) {
    const gen = spawnSync(bin, ["gennearaccount", dir], { encoding: "utf8" });
    if (gen.error && gen.error.code === "ENOENT") continue;
    ran = { bin, gen };
    break;
  }

  if (!ran) {
    try {
      const { writeNearCredentialsFile } = loadHolaClient();
      const written = writeNearCredentialsFile(dir, { force: false });
      const credentialsPath = written.filePath;
      pinActiveNearCredentials(credentialsPath);
      process.env.NEAR_CREDENTIALS_FILE_PATH = credentialsPath;
      print(
        enrollResult({
          already: false,
          method: "hola-client",
          credentialsPath,
          files: [path.basename(credentialsPath)],
        })
      );
      return;
    } catch (err) {
      print({
        ok: false,
        error: "gennearaccount not found and hola-client fallback failed",
        detail: err.message || String(err),
        near_credentials_dir: dir,
        install:
          "Build ~/gennearaccount (make -C src) or install the .deb, then: idcp enroll",
        purchase: PURCHASE_URL,
      });
      process.exit(1);
    }
  }

  if (ran.gen.status !== 0) {
    print({
      ok: false,
      error: `${ran.bin} failed`,
      stderr: ran.gen.stderr,
      stdout: ran.gen.stdout,
    });
    process.exit(1);
  }

  const files = listNearCredentialFiles(dir);
  // gennearaccount may leave extras; pin exactly one active file.
  const credentialsPath =
    resolveActiveNearCredentialsPath(null) ||
    (files[0] ? path.join(dir, files[0]) : null);
  if (credentialsPath) {
    pinActiveNearCredentials(credentialsPath);
    process.env.NEAR_CREDENTIALS_FILE_PATH = credentialsPath;
  }
  print(
    enrollResult({
      already: false,
      method: ran.bin,
      credentialsPath,
      files,
    })
  );
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help || args._.length === 0) {
    usage();
    process.exit(args.help ? 0 : 1);
  }

  const cmd = args._[0];
  const baseUrl = args.base || defaultBaseUrl();

  try {
    switch (cmd) {
      case "enroll":
        await cmdEnroll();
        break;
      case "ensure_session":
        print(
          await ensureSession({
            baseUrl,
            force: !!args.force,
            credentialsPath: args.credentials || null,
          })
        );
        break;
      case "logout":
        print(await logout({ baseUrl }));
        break;
      case "list_sessions":
        print(listSessions());
        break;
      case "me":
        print(await me(baseUrl));
        break;
      case "request": {
        const method = args._[1];
        const apiPath = args._[2];
        if (!method || !apiPath) {
          throw new Error("usage: idcp request METHOD /api/path [--body JSON]");
        }
        let body = null;
        if (args.body) body = JSON.parse(args.body);
        print(await apiRequest({ method, path: apiPath, body, baseUrl }));
        break;
      }
      case "create_hola":
        print(
          await createHolaLine({
            recipient: args.recipient || "MUNDO",
            baseUrl,
            credentialsPath: args.credentials || null,
          })
        );
        break;
      case "verify_hola":
        if (!args.hola) throw new Error("--hola required");
        print(
          await verifyHolaLine({
            hola: args.hola,
            expectedRecipient: args.expected || "MUNDO",
            baseUrl,
            includeProfile: !!args.includeProfile,
            report: !!args.report,
          })
        );
        break;
      case "hash_file": {
        if (!args.path) throw new Error("--path required");
        print(await hashFile(args.path, { mode: args.mode || "raw" }));
        break;
      }
      case "fetch_timestamp": {
        print(
          await fetchTimestamp({
            hash: args.hash || null,
            baseUrl,
            credentialsPath: args.credentials || null,
          })
        );
        break;
      }
      case "sign_file": {
        if (!args.addressee) throw new Error("--addressee required");
        const claimType = args.claim || null;
        const result = await signFile({
          path: args.path || null,
          hash: args.hash || null,
          mode: args.mode || null,
          addressee: args.addressee,
          baseUrl,
          credentialsPath: args.credentials || null,
          allowLegacy: args.allowLegacy ? true : null,
          useSignHash: !!args.useSignHash,
          claimType,
          claimStatement: args.claimStatement || null,
        });
        if (args.out) {
          fs.writeFileSync(
            args.out,
            JSON.stringify(result.package, null, 2) + "\n",
            { encoding: "utf8", mode: 0o600 }
          );
          print({ ok: true, out: args.out, watermark: result.watermark });
        } else {
          print(result);
        }
        break;
      }
      case "witness_hash": {
        if (!args.addressee) throw new Error("--addressee required");
        if (!args.path && !args.hash) {
          throw new Error("provide --path or --hash");
        }
        const result = await witnessFile({
          path: args.path || null,
          hash: args.hash || null,
          mode: args.mode || null,
          addressee: args.addressee,
          baseUrl,
          credentialsPath: args.credentials || null,
          allowLegacy: args.allowLegacy ? true : null,
          claimStatement: args.claimStatement || null,
        });
        if (args.out) {
          fs.writeFileSync(
            args.out,
            JSON.stringify(result.package, null, 2) + "\n",
            { encoding: "utf8", mode: 0o600 }
          );
          print({
            ok: true,
            out: args.out,
            claimType: "witness",
            watermark: result.watermark,
          });
        } else {
          print(result);
        }
        break;
      }
      case "verify_file": {
        if (!args.sig) throw new Error("--sig required (package JSON path or inline JSON)");
        if (!args.path && !args.hash) {
          throw new Error("provide --path and/or --hash");
        }
        const report = await verifyFile({
          path: args.path || null,
          hash: args.hash || null,
          sig: args.sig,
          apiPublicKey: args.apiPubkey || null,
          expectedAddressee: args.expected || null,
          baseUrl: args.base || defaultBaseUrl(),
          skipHmacApi: !!args.skipHmacApi,
          useRpc: !!args.rpc,
          skipTipCheck: !!args.skipTipCheck,
        });
        print(report);
        if (report.human) console.error(report.human);
        if (!report.verified) process.exit(1);
        break;
      }
      case "encode_qr":
        print(
          await encodeQrPayload({
            text: args.text || args.hola || "",
            verifyOrigin: args.verifyOrigin || "",
            expect: args.expected || args.tokenId || "",
            destinatary: args.destinatary || "",
            width: args.width || undefined,
            height: args.height || undefined,
          })
        );
        break;
      case "decode_qr":
        if (!args.text) throw new Error("--text required");
        print(
          decodeQrPayload({
            text: args.text,
            verifyOrigin: args.verifyOrigin || "",
          })
        );
        break;
      case "encode_mfsk":
        print(
          encodeMfskPcm({
            text: args.text || args.hola || "",
            sampleRate: args.sampleRate || undefined,
            out: args.out || args.wav || undefined,
          })
        );
        break;
      case "decode_mfsk":
        if (!args.pcmBase64 && !args.pcm && !args.wav && !args.path) {
          throw new Error("--pcm-base64 or --wav required");
        }
        print(
          decodeMfskPcm({
            pcmBase64: args.pcmBase64 || args.pcm,
            wav: args.wav || undefined,
            path: args.path || undefined,
            sampleRate: args.sampleRate || undefined,
            sofOffset: args.sofOffset,
          })
        );
        break;
      case "presence_status":
        print(
          presenceStatus({
            controlUrl: args.controlUrl || undefined,
          })
        );
        break;
      default:
        usage();
        process.exit(1);
    }
  } catch (err) {
    print({ ok: false, error: err.message || String(err) });
    process.exit(1);
  }
}

const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith("/idcp.mjs") || process.argv[1].endsWith("/idcp"));
if (isDirect) {
  runCli();
}
