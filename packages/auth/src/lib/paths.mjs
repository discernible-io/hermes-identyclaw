import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/**
 * Secrets / app-dir root.
 * Prefer IDENTYCLAW_HOME → HERMES_APP_DIR → HERMES_HOME → ~/.hermes (stock)
 * → sibling hermes-agents-app (legacy Podman monorepo layout).
 */
export function appDir() {
  const raw =
    process.env.IDENTYCLAW_HOME ||
    process.env.HERMES_APP_DIR ||
    process.env.HERMES_HOME ||
    "";
  if (raw) return path.resolve(raw);
  const home = process.env.HOME || "";
  if (home) {
    const stock = path.join(home, ".hermes");
    if (fs.existsSync(stock)) return stock;
  }
  // Legacy: packages/hermes-identyclaw-auth → repo → sibling hermes-agents-app
  const pkgRoot = path.resolve(__dirname, "../..");
  const repoRoot = path.resolve(pkgRoot, "../..");
  return path.join(path.dirname(repoRoot), "hermes-agents-app");
}

const _memoryJwt = new Map();

function isReadOnlyFs(err) {
  return !!err && (err.code === "EROFS" || err.code === "EACCES" || err.code === "EPERM" || err.code === "SECRETS_READONLY");
}

export function secretsDir() {
  // Parent plugin stamps the active-profile path onto the Node child env.
  const override = (process.env.IDENTYCLAW_SECRETS_DIR || "").trim();
  if (override) return path.resolve(override);
  return path.join(appDir(), "secrets");
}

export function nearCredentialsDir() {
  const override = (process.env.IDENTYCLAW_NEAR_CREDENTIALS_DIR || "").trim();
  if (override) return path.resolve(override);
  return path.join(secretsDir(), "near-credentials");
}

export function identyclawSecretsDir() {
  return path.join(secretsDir(), "identyclaw");
}

export function sessionsMetaPath() {
  return path.join(identyclawSecretsDir(), "sessions.json");
}

export function defaultBaseUrl() {
  return (process.env.IDENTYCLAW_BASE_URL || "https://api.identyclaw.com").replace(
    /\/$/,
    ""
  );
}

/** Plugin default NEAR RPC for new Hermes installs. Override with NEAR_RPC_URL. */
export const DEFAULT_NEAR_RPC_URL = "https://rpc.mainnet.fastnear.com";

/** Read one KEY=value from a dotenv file. Does not import other keys. */
export function readDotEnvKey(filePath, key) {
  if (!filePath || !key) return "";
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    let name = trimmed.slice(0, eq).trim();
    if (name.startsWith("export ")) name = name.slice(7).trim();
    if (name !== key) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value.trim();
  }
  return "";
}

/**
 * NEAR RPC URL for this Node process.
 * Python stamps the profile secret_scope value onto the child env.
 * Do not read $HERMES_HOME/.env (catalog review 2026-12-22, item 2).
 */
export function resolveNearRpcUrl() {
  const fromEnv = (process.env.NEAR_RPC_URL || "").trim();
  return fromEnv || DEFAULT_NEAR_RPC_URL;
}

/** Stamp the resolved plugin NEAR RPC (configured or FastNear) onto process.env. */
export function applyPluginNearRpcEnv() {
  const url = resolveNearRpcUrl();
  process.env.NEAR_RPC_URL = url;
  return url;
}

export function hostKey(baseUrl) {
  return Buffer.from(baseUrl).toString("base64url");
}

export function jwtPathFor(baseUrl = defaultBaseUrl()) {
  return path.join(identyclawSecretsDir(), `jwt-${hostKey(baseUrl)}.txt`);
}

export function ensureSecretsLayout() {
  for (const dir of [secretsDir(), nearCredentialsDir(), identyclawSecretsDir()]) {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      try {
        fs.chmodSync(dir, 0o700);
      } catch {
        /* chmod is best-effort; a host mount may refuse it */
      }
    } catch (err) {
      if (isReadOnlyFs(err)) {
        const wrapped = new Error(
          `SECRETS_READONLY: ${dir} is not writable. Mount host secrets and set ` +
            "IDENTYCLAW_SIDECAR_TOKEN plus NEAR_CREDENTIALS_FILE_PATH."
        );
        wrapped.code = "SECRETS_READONLY";
        wrapped.cause = err;
        throw wrapped;
      }
      throw err;
    }
  }
}

/** Resolve NEAR credentials file path for RoditClient (NEAR_CREDENTIALS_FILE_PATH). */
export function resolveNearCredentialsFilePath(credentialsPath = null) {
  if (credentialsPath) return path.resolve(credentialsPath);
  const active = resolveActiveNearCredentialsPath(null);
  if (active) return active;
  try {
    const creds = loadNearCredentials(null);
    return creds.path && creds.path !== "(env)" ? creds.path : null;
  } catch {
    return null;
  }
}

/** Ensure env vars RoditClient expects before loading @rodit/rodit-auth-be.
 * Soft: does not throw when credentials are missing (health / timestamp still work). */
export function ensureRoditCredentialEnv(credentialsPath = null) {
  const filePath = resolveNearCredentialsFilePath(credentialsPath);
  if (filePath && filePath !== "(env)") {
    process.env.NEAR_CREDENTIALS_FILE_PATH = filePath;
    process.env.CREDENTIALS_FILE_PATH = filePath;
  }
  // Same default as origin/main packages/hermes-identyclaw-a2a/sidecar/server.mjs
  process.env.NEAR_CONTRACT_ID =
    process.env.NEAR_CONTRACT_ID ||
    process.env.IDENTYCLAW_NEAR_CONTRACT_ID ||
    "genaaaa-identyclaw-com.near";
  applyPluginNearRpcEnv();
  if (!process.env.RODIT_NEAR_CREDENTIALS_SOURCE?.trim()) {
    if (process.env.NEAR_CREDENTIALS_FILE_PATH?.trim()) {
      process.env.RODIT_NEAR_CREDENTIALS_SOURCE = "file";
    }
  }
  if (!process.env.LOG_LEVEL) process.env.LOG_LEVEL = "error";
  if (process.env.SUPPRESS_NO_CONFIG_WARNING === undefined) {
    process.env.SUPPRESS_NO_CONFIG_WARNING = "true";
  }
  if (process.env.SUPPRESS_STRICTNESS_CHECK === undefined) {
    process.env.SUPPRESS_STRICTNESS_CHECK = "true";
  }
  return filePath;
}

/** List sorted *.json basenames under near-credentials. */
export function listNearCredentialFiles(dir = nearCredentialsDir()) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
}

/**
 * Pin the active credentials file via near-credentials/.active (basename).
 * Consumers and enroll reprints prefer this over leftover files from prior installs.
 */
export function pinActiveNearCredentials(credentialsFilePath) {
  if (!credentialsFilePath || credentialsFilePath === "(env)") return null;
  const full = path.resolve(credentialsFilePath);
  const dir = path.dirname(full);
  const base = path.basename(full);
  if (!base.endsWith(".json") || !fs.existsSync(full)) return null;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, ".active"), `${base}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    return null;
  }
  return full;
}

/**
 * Resolve which credentials JSON is canonical.
 * Order: explicit path → NEAR_CREDENTIALS_FILE_PATH → .active → sole file → sorted first.
 */
export function resolveActiveNearCredentialsPath(credentialsPath = null) {
  if (credentialsPath) {
    const resolved = path.resolve(credentialsPath);
    return fs.existsSync(resolved) ? resolved : null;
  }
  if (process.env.NEAR_CREDENTIALS_FILE_PATH?.trim()) {
    const resolved = path.resolve(process.env.NEAR_CREDENTIALS_FILE_PATH.trim());
    if (fs.existsSync(resolved)) return resolved;
  }
  const dir = nearCredentialsDir();
  const files = listNearCredentialFiles(dir);
  if (files.length === 0) return null;
  const active = path.join(dir, ".active");
  if (fs.existsSync(active)) {
    const name = fs.readFileSync(active, "utf8").trim();
    if (files.includes(name) || files.includes(`${name}.json`)) {
      const chosen = files.includes(name) ? name : `${name}.json`;
      return path.join(dir, chosen);
    }
  }
  return path.join(dir, files[0]);
}

/** Load credentials from env / explicit path / active near-credentials JSON. */
export function loadNearCredentials(credentialsPath) {
  if (credentialsPath) {
    const raw = JSON.parse(fs.readFileSync(credentialsPath, "utf8"));
    return normalizeCreds(raw, credentialsPath);
  }
  if (process.env.IDENTYCLAW_ACCOUNT_ID && process.env.IDENTYCLAW_NEAR_PRIVATE_KEY) {
    return {
      accountid: process.env.IDENTYCLAW_ACCOUNT_ID,
      nearPrivateKey: process.env.IDENTYCLAW_NEAR_PRIVATE_KEY,
      path: "(env)",
    };
  }
  const dir = nearCredentialsDir();
  if (!fs.existsSync(dir)) {
    throw new Error(`No credentials dir: ${dir}`);
  }
  const files = listNearCredentialFiles(dir);
  if (files.length === 0) {
    throw new Error(`No *.json in ${dir} — run: idcp enroll`);
  }
  const full = resolveActiveNearCredentialsPath(null);
  if (!full || !fs.existsSync(full)) {
    throw new Error(`No *.json in ${dir} — run: idcp enroll`);
  }
  return normalizeCreds(JSON.parse(fs.readFileSync(full, "utf8")), full);
}

function normalizeCreds(raw, filePath) {
  const accountid = raw.account_id || raw.implicit_account_id;
  const nearPrivateKey = raw.private_key;
  if (!accountid || !nearPrivateKey) {
    throw new Error(`Invalid credentials JSON: ${filePath}`);
  }
  return { accountid, nearPrivateKey, path: filePath };
}

export function loadJwt(baseUrl = defaultBaseUrl()) {
  if (_memoryJwt.has(baseUrl)) return _memoryJwt.get(baseUrl);
  const p = jwtPathFor(baseUrl);
  if (!fs.existsSync(p)) return null;
  const jwt = fs.readFileSync(p, "utf8").trim();
  return jwt || null;
}

export function saveJwt(jwt, baseUrl = defaultBaseUrl(), meta = {}) {
  try {
    ensureSecretsLayout();
  } catch (err) {
    if (err?.code === "SECRETS_READONLY") {
      _memoryJwt.set(baseUrl, jwt);
      return null;
    }
    throw err;
  }
  const p = jwtPathFor(baseUrl);
  try {
    fs.writeFileSync(p, jwt, { mode: 0o600 });
  } catch (err) {
    if (!isReadOnlyFs(err)) throw err;
    _memoryJwt.set(baseUrl, jwt);
    return null;
  }
  const sessions = loadSessionsMeta();
  sessions[baseUrl] = {
    jwt_path: p,
    jwt_length: jwt.length,
    updated_at: new Date().toISOString(),
    ...meta,
  };
  try {
    fs.writeFileSync(sessionsMetaPath(), JSON.stringify(sessions, null, 2) + "\n", {
      mode: 0o600,
    });
  } catch (err) {
    if (!isReadOnlyFs(err)) throw err;
    _memoryJwt.set(baseUrl, jwt);
    return null;
  }
  _memoryJwt.delete(baseUrl);
  return p;
}

/** Drop cached JWT + sessions.json entry for one API host. */
export function clearJwt(baseUrl = defaultBaseUrl()) {
  let cleared = false;
  if (_memoryJwt.has(baseUrl)) {
    _memoryJwt.delete(baseUrl);
    cleared = true;
  }
  const p = jwtPathFor(baseUrl);
  let pExists = false;
  try {
    pExists = fs.existsSync(p);
  } catch {
    pExists = false;
  }
  if (pExists) {
    fs.unlinkSync(p);
    cleared = true;
  }
  const sessions = loadSessionsMeta();
  if (Object.prototype.hasOwnProperty.call(sessions, baseUrl)) {
    delete sessions[baseUrl];
    cleared = true;
    try {
      ensureSecretsLayout();
      fs.writeFileSync(sessionsMetaPath(), JSON.stringify(sessions, null, 2) + "\n", {
        mode: 0o600,
      });
    } catch (err) {
      if (!isReadOnlyFs(err)) throw err;
    }
  }
  return { cleared, baseUrl, jwt_path: p };
}

/**
 * RoditClient tokenStore over the jwt-<host>.txt / sessions.json layout.
 * Renewals keep the stored tokenId / accountid; null clears the entry.
 */
export const hostTokenStore = {
  get(baseUrl) {
    return loadJwt(baseUrl);
  },
  set(baseUrl, token) {
    if (!token) {
      clearJwt(baseUrl);
      return;
    }
    const { jwt_path, jwt_length, updated_at, ...keep } = loadSessionsMeta()[baseUrl] || {};
    void jwt_path;
    void jwt_length;
    void updated_at;
    saveJwt(token, baseUrl, keep);
  },
};

export function loadSessionsMeta() {
  const p = sessionsMetaPath();
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return {};
  }
}

export function loadHolaClient() {
  return require("@rodit/hola-client");
}

export function packageRoot() {
  return path.resolve(__dirname, "../..");
}
