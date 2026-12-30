/**
 * Lazy wrappers around @rodit/rodit-auth-be — same contract OpenClaw plugins use.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { ensureRoditCredentialEnv, hostTokenStore } from "./paths.mjs";
import {
  selfIssuedLoginOptions,
  shouldFallbackToPeerLoginChallenge,
} from "./login-challenge.mjs";

const require = createRequire(import.meta.url);

let _RoditClient = null;
let _serverClientPromise = null;
let _clientClientPromise = null;
let _authModulePromise = null;

function loadRoditAuthBe() {
  if (!_RoditClient) {
    const mod = require("@rodit/rodit-auth-be");
    _RoditClient = mod.RoditClient;
  }
  return { RoditClient: _RoditClient, ...require("@rodit/rodit-auth-be") };
}

export function applyLoginMode(mode = "promiscuous") {
  process.env.SECURITY_OPTIONS_LOGIN_MODE = mode;
}

export async function getServerClient(credentialsPath = null) {
  ensureRoditCredentialEnv(credentialsPath);
  applyLoginMode(process.env.SECURITY_OPTIONS_LOGIN_MODE || "promiscuous");
  if (!_serverClientPromise) {
    const { RoditClient } = loadRoditAuthBe();
    _serverClientPromise = RoditClient.create({ role: "server" });
  }
  return _serverClientPromise;
}

export async function getClientClient(credentialsPath = null) {
  ensureRoditCredentialEnv(credentialsPath);
  if (!_clientClientPromise) {
    const { RoditClient } = loadRoditAuthBe();
    _clientClientPromise = RoditClient.create({ role: "client" });
  }
  return _clientClientPromise;
}

/**
 * Client for host API sessions: RoditClient owns login, New-Token renewal and
 * 401 re-login; tokens persist in the jwt-<host>.txt cache via hostTokenStore.
 */
export async function getHostSessionClient(credentialsPath = null) {
  const client = await getClientClient(credentialsPath);
  if (client.tokenStore !== hostTokenStore) {
    client.setTokenStore(hostTokenStore);
  }
  return client;
}

export async function getAuthServices(credentialsPath = null) {
  ensureRoditCredentialEnv(credentialsPath);
  if (!_authModulePromise) {
    const pkgRoot = dirname(require.resolve("@rodit/rodit-auth-be"));
    _authModulePromise = Promise.resolve(
      require(join(pkgRoot, "lib/auth/authentication.js"))
    );
  }
  return _authModulePromise;
}

export function loadValidateJwt() {
  const { validate_jwt_token_be } = loadRoditAuthBe();
  return validate_jwt_token_be;
}

/**
 * Login challenge with mandatory nonce (rodit-auth-be 11.0.0+).
 * Returns { timestamp, timestamp_iso, nonce }. Generation is local
 * (clock + CSPRNG); inbound POST /api/login accepts a caller-issued pair
 * as long as the timestamp is fresh and the nonce is unused.
 */
export async function createLoginTimestampChallenge() {
  const { createLoginTimestampChallenge: create } = loadRoditAuthBe();
  return create();
}

/**
 * Plugin-originated login: mint timestamp + nonce locally and POST /api/login.
 * Skip GET /api/login/timestamp. If the peer rejects the clock, retry once
 * with the peer challenge so NTP skew does not break federation.
 */
export async function loginWithSelfIssuedChallenge(loginFn, apiEndpoint) {
  const challenge = await createLoginTimestampChallenge();
  const opts = selfIssuedLoginOptions(apiEndpoint, challenge);
  let result = await loginFn(opts);
  if (shouldFallbackToPeerLoginChallenge(result)) {
    result = await loginFn({ apiEndpoint });
  }
  return result;
}

/**
 * Node's http.IncomingMessage lowercases header names; Python's
 * BaseHTTPRequestHandler (and some proxies) preserve wire casing
 * (``X-Rodit-Public-Key``). ``@rodit/rodit-auth-be`` ``headerValue`` only
 * checks the lowercase key, so a title-case map looks like a missing signer
 * and every inbound webhook 401s with MISSING_SIGNER_KEY.
 */
export function normalizeHttpHeaders(headers) {
  if (!headers || typeof headers !== "object") return {};
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key == null) continue;
    out[String(key).toLowerCase()] = value;
  }
  return out;
}

export function extractWebhookSignerKey(headers, stateManager) {
  const { extractWebhookSignerKey: extract } = loadRoditAuthBe();
  const normalized = normalizeHttpHeaders(headers);
  const resolution = extract(normalized);
  if (resolution?.key?.trim()) {
    return resolution;
  }
  // OpenClaw parity: fall back to a peer key learned from a prior login.
  const peerKey =
    typeof stateManager?.getPeerBase64urlJwkPublicKey === "function"
      ? stateManager.getPeerBase64urlJwkPublicKey()?.trim()
      : "";
  if (peerKey) {
    return {
      key: peerKey,
      source: "state_manager_peer",
      implicitAccount: resolution?.implicitAccount || "",
    };
  }
  return resolution;
}

export function extractWebhookSessionId(opts) {
  const { extractWebhookSessionId: extract } = loadRoditAuthBe();
  const headers = normalizeHttpHeaders(opts?.headers);
  return extract({ ...opts, headers });
}

/** Inject the client-role RoditClient (tests only). */
export function setClientClientForTests(client) {
  _clientClientPromise = Promise.resolve(client);
}

/** Reset cached clients (tests only). */
export function resetRoditClientsForTests() {
  _serverClientPromise = null;
  _clientClientPromise = null;
  _authModulePromise = null;
}

/**
 * Build the audience rodit stub OpenClaw uses for inbound JWT validation.
 * aud = this agent's passport owner_id; issuer = subjectuniqueidentifier_url.
 */
export function buildAudienceRodit({ audience, issuer }) {
  return {
    token_id: "a2a-inbound",
    owner_id: audience,
    metadata: {
      subjectuniqueidentifier_url: issuer,
    },
  };
}

/**
 * Own passport via RoditClient.getConfigOwnRodit() — same path as OpenClaw
 * `src/auth/rodit-own-config.ts`. Audience for inbound P2P JWTs is
 * `own_rodit.owner_id` (NEAR account hex), never a hardcoded env string.
 */
export async function getRoditOwnConfig(credentialsPath = null) {
  ensureRoditCredentialEnv(credentialsPath);
  if (!process.env.NEAR_CREDENTIALS_FILE_PATH?.trim() && !process.env.IDENTYCLAW_ACCOUNT_ID) {
    throw new Error(
      "RODiT credentials not configured: set NEAR_CREDENTIALS_FILE_PATH (secrets/near-credentials/*.json)"
    );
  }
  const client = await getClientClient(credentialsPath);
  const config = await client.getConfigOwnRodit();
  if (!config?.own_rodit || !config.own_rodit_bytes_private_key) {
    throw new Error("RODiT own passport configuration is not initialized");
  }
  return config;
}

/** Public passport fields for Agent Card / Python security context. */
export async function resolveOwnPassport(credentialsPath = null) {
  const config = await getRoditOwnConfig(credentialsPath);
  const own = config.own_rodit;
  const metadata = own.metadata || {};
  return {
    ok: true,
    token_id: String(own.token_id || "").trim() || null,
    owner_id: String(own.owner_id || "").trim() || null,
    issuer: String(metadata.subjectuniqueidentifier_url || "")
      .trim()
      .replace(/\/+$/, "") || null,
    webhook_url: String(metadata.webhook_url || "").trim() || null,
  };
}

/**
 * Resolve inbound JWT aud/iss. Prefer RoditClient passport (authoritative);
 * explicit args / IDENTYCLAW_JWT_* only when passport probe fails (tests / boot).
 */
export async function resolveInboundAudience({ audience, issuer, credentialsPath = null } = {}) {
  let aud = "";
  let iss = "";
  try {
    const passport = await resolveOwnPassport(credentialsPath);
    aud = (passport.owner_id || "").trim();
    iss = (passport.issuer || "").trim().replace(/\/+$/, "");
  } catch {
    /* fall through to args / env */
  }
  if (!aud) aud = (audience || process.env.IDENTYCLAW_JWT_AUDIENCE || "").trim();
  if (!iss) {
    iss = (
      issuer ||
      process.env.IDENTYCLAW_JWT_ISSUER ||
      process.env.A2A_PUBLIC_URL ||
      ""
    )
      .trim()
      .replace(/\/+$/, "");
  }
  return { audience: aud, issuer: iss };
}

/**
 * Peer Passport token_id from login JWT ``sub`` (`…;sub={peerTokenId}`).
 * Matches `@rodit/rodit-auth-be` `extractLoginPeerRoditIdFromSub`.
 *
 * Do **not** use JWT ``rodit_id`` for identity — that claim is the *receiving*
 * server's passport (audience), so every peer would authenticate as ourselves.
 */
export function extractLoginPeerRoditIdFromSub(sub) {
  if (!sub || typeof sub !== "string") return "";
  const parts = sub.split(";sub=");
  if (parts.length < 2) return "";
  return String(parts[parts.length - 1] || "").trim();
}

export async function validateInboundJwt(token, { audience, issuer, logLevel } = {}) {
  if (!token) return { valid: false, reason: "missing_token" };
  const { audience: aud, issuer: iss } = await resolveInboundAudience({
    audience,
    issuer,
  });
  if (!aud) {
    return { valid: false, reason: "missing_audience" };
  }
  if (logLevel) process.env.LOG_LEVEL = logLevel;
  ensureRoditCredentialEnv();
  const validate = loadValidateJwt();
  try {
    const result = await validate(token, buildAudienceRodit({ audience: aud, issuer: iss }), {
      enforceSessionRegistration: false,
    });
    if (result?.valid && result.payload) {
      const payload = result.payload;
      const peer = result.peer_rodit || {};
      // Caller identity is in sub / explicit token_id — never payload.rodit_id
      // (server passport) or peer_rodit.token_id from the audience stub.
      const tokenId =
        extractLoginPeerRoditIdFromSub(payload.sub) ||
        (payload.token_id ? String(payload.token_id).trim() : "") ||
        null;
      return {
        valid: true,
        payload,
        peer_rodit: peer,
        token_id: tokenId,
        identity: tokenId ? String(tokenId) : null,
      };
    }
  } catch {
    /* mismatch */
  }
  return { valid: false, reason: "invalid_token" };
}

/**
 * P2P outbound login — OpenClaw `rodit-peer-login.ts` Phase 9A pattern:
 * call exported `login_server(config, opts)` with subjectuniqueidentifier_url
 * overridden to the peer gateway base so federated issuer checks align.
 * Direct A2A mints timestamp + nonce locally; the peer GET is fallback only.
 */
export async function loginServerToPeer({ apiEndpoint, credentialsPath = null } = {}) {
  ensureRoditCredentialEnv(credentialsPath);
  const base = (apiEndpoint || "").trim().replace(/\/+$/, "");
  if (!base) {
    throw new Error("apiEndpoint required for peer login_server");
  }
  const ownConfig = await getRoditOwnConfig(credentialsPath);
  const { login_server } = loadRoditAuthBe();
  const config = {
    ...ownConfig,
    own_rodit: {
      ...ownConfig.own_rodit,
      metadata: {
        ...ownConfig.own_rodit.metadata,
        subjectuniqueidentifier_url: base,
      },
    },
  };
  const result = await loginWithSelfIssuedChallenge(
    (opts) => login_server(config, opts),
    base
  );
  if (!result?.jwt_token || result.error) {
    throw new Error(result?.error || "login_server returned no jwt_token");
  }
  return {
    ok: true,
    jwt_token: result.jwt_token,
    jwt_length: result.jwt_token.length,
    token_id: result.token_id || result.roditid || null,
  };
}

/** Express-like res wrapper for rodit-auth-be login_client. */
export function wrapExpressLikeResponse(res, sendJson) {
  let statusCode = 200;
  const wrapped = res;
  wrapped.status = (code) => {
    statusCode = code;
    res.statusCode = code;
    return {
      json: (payload) => {
        if (!res.headersSent) sendJson(res, statusCode, payload);
      },
    };
  };
  wrapped.json = (payload) => {
    if (!res.headersSent) sendJson(res, statusCode, payload);
  };
  return wrapped;
}
