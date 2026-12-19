/**
 * Hermes host-session glue: disk JWT cache under $HERMES_HOME/secrets.
 *
 * Session lifecycle (login, New-Token renewal, 401 re-login) is owned by
 * @rodit/rodit-auth-be RoditClient; hostTokenStore persists its tokens in the
 * jwt-<host>.txt cache so short-lived idcp processes share the sidecar's session.
 */
import {
  defaultBaseUrl,
  loadNearCredentials,
  saveJwt,
  clearJwt,
  loadJwt,
  loadSessionsMeta,
  ensureSecretsLayout,
} from "./paths.mjs";
import { getHostSessionClient } from "./rodit.mjs";
import { assertAllowedApiBaseUrl } from "./local-auth.mjs";

/**
 * Host-side API login. Returns metadata only (never prints full JWT).
 * baseUrl must be IDENTYCLAW_BASE_URL (or an owner allowlisted host).
 * credentialsPath is ignored from callers — resolved from the profile home.
 */
export async function ensureSession({
  baseUrl = defaultBaseUrl(),
  credentialsPath = null,
  force = false,
} = {}) {
  ensureSecretsLayout();
  baseUrl = assertAllowedApiBaseUrl(baseUrl);
  // Never honor a caller-supplied credentials path for host login.
  void credentialsPath;
  const existing = loadJwt(baseUrl);
  if (existing && !force) {
    const meta = loadSessionsMeta()[baseUrl] || {};
    return {
      ok: true,
      reused: true,
      baseUrl,
      jwt_length: existing.length,
      tokenId: meta.tokenId || null,
      accountid: meta.accountid || null,
      jwt_path: meta.jwt_path || null,
    };
  }

  const creds = loadNearCredentials(null);
  const client = await getHostSessionClient();
  // Federated targets are MITM-checked by the SDK (rodit_subjectuniqueidentifier_url).
  const login = await client.login_server({ apiEndpoint: baseUrl });
  if (!login?.jwt_token) {
    throw new Error("login_server returned no jwt_token");
  }

  let tokenId = null;
  try {
    const meRes = await client.request("GET", "/api/me/identity", null, {
      baseUrl,
      autoRefresh: false,
      fullResponse: true,
    });
    if (meRes.ok && meRes.body && typeof meRes.body === "object") {
      tokenId = meRes.body.tokenId || meRes.body.token_id || meRes.body.roditid || null;
    }
  } catch {
    /* optional */
  }
  if (!tokenId) {
    try {
      tokenId = (await client.getConfigOwnRodit())?.own_rodit?.token_id || null;
    } catch {
      /* optional */
    }
  }

  const jwt = loadJwt(baseUrl) || login.jwt_token;
  const jwt_path = saveJwt(jwt, baseUrl, {
    tokenId,
    accountid: creds.accountid,
  });

  return {
    ok: true,
    reused: false,
    baseUrl,
    jwt_length: jwt.length,
    tokenId,
    accountid: creds.accountid,
    jwt_path,
  };
}

export async function apiRequest({
  method = "GET",
  path,
  body = null,
  baseUrl = defaultBaseUrl(),
  refreshOn401 = true,
  timeoutMs = null,
} = {}) {
  if (!path || !path.startsWith("/")) {
    throw new Error("path must be an absolute API path, e.g. /api/me/identity");
  }
  baseUrl = assertAllowedApiBaseUrl(baseUrl);
  const methodUpper = String(method || "GET").toUpperCase();
  let data = body;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      throw new Error("body must be JSON");
    }
  }
  // Body-less mutations still send {} — APIs that require a JSON
  // Content-Type (e.g. /api/logout) otherwise answer 415.
  if (data == null && ["POST", "PUT", "PATCH"].includes(methodUpper)) {
    data = {};
  }

  const client = await getHostSessionClient();
  // Optional per-request timeout: surfaced as an AbortSignal to the SDK's
  // fetch (rooptions spread). Abort maps to a 504-style error message.
  let roptions = {
    baseUrl,
    // rodit-auth-be 12: autoRefresh is ignored — the SDK's single session
    // path re-reads the tokenStore and retries once on 401 itself; a 401
    // that reaches us means the cached token is definitively dead.
    fullResponse: true,
    headers: { accept: "application/json" },
  };
  let timedOut = null;
  if (timeoutMs && Number(timeoutMs) > 0) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        timedOut = `request timed out after ${timeoutMs}ms`;
        controller.abort(new Error(timedOut));
      },
      Number(timeoutMs)
    );
    roptions = { ...roptions, signal: controller.signal };
    try {
      var res = await client.request(methodUpper, path, data, roptions);
    } finally {
      clearTimeout(timer);
    }
  } else {
    var res = await client.request(methodUpper, path, data, roptions);
  }
  // rodit-auth-be 12 removed client-side re-login: a 401 here means the
  // store was re-read and still dead. Re-login TARGETING THIS gate (never
  // the home default) and retry once (the 0.4.15 contract, now plugin-
  // owned). Not ensureSession(): that prefers the stale disk token and
  // requires the NEAR credentials dir — login_server runs on the client's
  // own credentials.
  if (res.status === 401 && refreshOn401) {
    let fresh = null;
    try {
      const login = await client.login_server({ apiEndpoint: baseUrl });
      fresh = login?.jwt_token || null;
    } catch {
      fresh = null; // surface the original 401 via the retry below
    }
    if (fresh) {
      try {
        let tokenId = null;
        try {
          tokenId = (await client.getConfigOwnRodit())?.own_rodit?.token_id || null;
        } catch {
          /* optional */
        }
        saveJwt(fresh, baseUrl, { tokenId, accountid: null });
      } catch {
        /* disk cache is best-effort; the client store already holds it */
      }
    }
    let retry = null;
    if (timeoutMs && Number(timeoutMs) > 0) {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new Error(`request timed out after ${timeoutMs}ms`)),
        Number(timeoutMs)
      );
      roptions = { ...roptions, signal: controller.signal };
      try {
        retry = await client.request(methodUpper, path, data, roptions);
      } finally {
        clearTimeout(timer);
      }
    } else {
      retry = await client.request(methodUpper, path, data, roptions);
    }
    res = retry;
  }
  return {
    ok: res.ok,
    status: res.status,
    baseUrl,
    path,
    body: res.body ?? "",
  };
}

export async function me(baseUrl = defaultBaseUrl()) {
  return apiRequest({ method: "GET", path: "/api/me/identity", baseUrl });
}

export function listSessions() {
  const sessions = loadSessionsMeta();
  return {
    ok: true,
    sessions: Object.entries(sessions).map(([baseUrl, meta]) => ({
      baseUrl,
      jwt_length: meta.jwt_length,
      tokenId: meta.tokenId || null,
      accountid: meta.accountid || null,
      updated_at: meta.updated_at || null,
    })),
  };
}

/**
 * True when the API rejected the JWT because its login session was rotated or
 * invalidated server-side (any second login for the same RODiT — sidecar
 * restart, parallel mint — answers 401 INVALIDATED_TOKEN / session_not_found).
 * Callers should force a fresh ensure_session and retry once.
 */
export function isInvalidatedSessionError(err) {
  const msg = String(err?.message || "");
  return (
    /INVALIDATED_TOKEN|session_not_found/i.test(msg) || /HTTP 401\b/.test(msg)
  );
}

/**
 * Invalidate the host-login JWT via POST /api/logout, then drop the local cache.
 * Skips the remote call when no JWT is cached. Never remints on 401.
 */
export async function logout({ baseUrl = defaultBaseUrl() } = {}) {
  baseUrl = assertAllowedApiBaseUrl(baseUrl);
  const jwt = loadJwt(baseUrl);
  let remote = { attempted: false, ok: false, status: null, body: null };

  if (jwt) {
    remote.attempted = true;
    try {
      const res = await fetch(`${baseUrl}/api/logout`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${jwt}`,
          accept: "application/json",
        },
      });
      const text = await res.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = text || null;
      }
      remote = {
        attempted: true,
        ok: res.ok,
        status: res.status,
        body,
      };
      if (!res.ok) {
        throw new Error(
          `POST /api/logout failed (${res.status}): ${
            typeof body === "string" ? body : JSON.stringify(body)
          }`
        );
      }
    } catch (err) {
      // Still wipe local cache so the client is logged out even if the peer
      // already dropped the session or is unreachable.
      const cleared = clearJwt(baseUrl);
      return {
        ok: false,
        ...cleared,
        remote,
        error: err?.message || String(err),
      };
    }
  }

  const cleared = clearJwt(baseUrl);
  return { ok: true, ...cleared, remote };
}
