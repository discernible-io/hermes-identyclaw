/**
 * Hermes glue for file-sign: Passport session → @rodit/sign-file /
 * @rodit/verify-signature.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  defaultBaseUrl,
  loadJwt,
  loadNearCredentials,
  loadSessionsMeta,
} from "./paths.mjs";
import { ensureSession } from "./session.mjs";

const require = createRequire(import.meta.url);
const signPkg = require("@rodit/sign-file");
const verifyPkg = require("@rodit/verify-signature");

/** Published package exports only "."; load RPC helper via filesystem beside main. */
function loadVerifyRpc() {
  const reportPath = require.resolve("@rodit/verify-signature");
  return require(join(dirname(reportPath), "verify-rpc.js"));
}

export const FILESIGN_PROFILE = signPkg.FILESIGN_PROFILE;
export const HASH_ALG = signPkg.HASH_ALG;
export const MODES = signPkg.MODES;

export const canonicalize = signPkg.canonicalize;
export const parseCanonicalJson = signPkg.parseCanonicalJson;
export const normalizeMode = signPkg.normalizeMode;
export const validateSha256Hex = signPkg.validateSha256Hex;
export const buildEnvelope = signPkg.buildEnvelope;
export const envelopeSigningBytes = signPkg.envelopeSigningBytes;
export const signEnvelope = signPkg.signEnvelope;
export const apiChallengeMessage = signPkg.apiChallengeMessage;
export const hashFile = signPkg.hashFile;

export const verifyPackage = verifyPkg.verifyPackage;
export const verifyApiChallenge = verifyPkg.verifyApiChallenge;
export const formatHumanReport = verifyPkg.formatHumanReport;
export const fetchApiPubkey = verifyPkg.fetchApiPubkey;
export const checkHmacIssuance = verifyPkg.checkHmacIssuance;

function resolveRoditId({ baseUrl }) {
  const meta = loadSessionsMeta()[baseUrl] || {};
  return meta.tokenId || null;
}

async function ensureJwtAndRoditId({ baseUrl, credentialsPath }) {
  let jwt = loadJwt(baseUrl);
  let roditId = resolveRoditId({ baseUrl });
  if (!jwt || !roditId) {
    const s = await ensureSession({ baseUrl, force: true, credentialsPath });
    jwt = loadJwt(baseUrl);
    roditId = s.tokenId || resolveRoditId({ baseUrl });
  }
  if (!jwt) {
    throw new Error("No host JWT — ensure_session failed");
  }
  if (!roditId) {
    throw new Error(
      "tokenId unknown — ensure Passport is minted and ensure_session succeeds"
    );
  }
  return { jwt, roditId };
}

/** Fetch holanonce after ensuring a Hermes-cached host JWT. */
export async function fetchHolanonce({
  baseUrl = defaultBaseUrl(),
  credentialsPath = null,
} = {}) {
  const { jwt } = await ensureJwtAndRoditId({ baseUrl, credentialsPath });
  return signPkg.fetchHolanonce({ baseUrl, jwt });
}

/**
 * High-level sign with Hermes credentials + session cache.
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
  const { jwt, roditId } = await ensureJwtAndRoditId({
    baseUrl,
    credentialsPath,
  });
  const creds = loadNearCredentials(credentialsPath);
  return signPkg.signFile({
    path: filePath,
    hash: userHash,
    mode,
    addressee,
    nearPrivateKey: creds.nearPrivateKey,
    roditId,
    jwt,
    baseUrl,
    filename,
    mediaType,
    soleControl,
    allowLegacy,
  });
}

/**
 * Verify via @rodit/verify-signature (optional NEAR --rpc binding).
 */
export async function verifyFile({
  path: filePath = null,
  hash: userHash = null,
  sig,
  apiPublicKey = null,
  expectedAddressee = null,
  baseUrl = defaultBaseUrl(),
  skipHmacApi = false,
  useRpc = false,
  skipTipCheck = false,
  nearRpcUrl = null,
  nearContractId = null,
} = {}) {
  const opts = {
    path: filePath,
    hash: userHash,
    sig,
    apiPublicKey,
    expectedAddressee,
    baseUrl,
    skipHmacApi,
  };

  if (useRpc) {
    const { verifyFileViaRpc } = loadVerifyRpc();
    return verifyFileViaRpc({
      ...opts,
      skipTipCheck,
      nearRpcUrl: nearRpcUrl || process.env.NEAR_RPC_URL,
      nearContractId:
        nearContractId ||
        process.env.NEAR_CONTRACT_ID ||
        process.env.IDENTYCLAW_NEAR_CONTRACT_ID,
    });
  }

  return verifyPkg.verifyFile(opts);
}
