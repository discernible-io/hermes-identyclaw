/**
 * Plugin ↔ sidecar API pin. Both sides read sidecar-compat.lock.json.
 * Callers that still POST /login_server get SIDECAR_VERSION_MISMATCH
 * instead of a generic 401.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCK_PATH = path.resolve(__dirname, "../../sidecar-compat.lock.json");

const FALLBACK = {
  api: "v1",
  service: "hermes-identyclaw-auth",
  login_server: "/v1/login_server",
  auth_plugin: "0.4.10",
};

export function sidecarCompat() {
  try {
    const raw = JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
    return {
      api: String(raw.api || FALLBACK.api),
      service: String(raw.service || FALLBACK.service),
      login_server: String(raw.login_server || FALLBACK.login_server),
      auth_plugin: String(raw.auth_plugin || FALLBACK.auth_plugin),
    };
  } catch {
    return { ...FALLBACK };
  }
}

export function healthPayload() {
  const compat = sidecarCompat();
  return {
    ok: true,
    service: compat.service,
    api: compat.api,
    login_server: compat.login_server,
    auth_plugin: compat.auth_plugin,
    liveness: "socket",
  };
}

export function versionMismatchBody(calledPath) {
  const compat = sidecarCompat();
  return {
    ok: false,
    code: "SIDECAR_VERSION_MISMATCH",
    error:
      `sidecar API is ${compat.api}; POST ${compat.login_server} ` +
      `(this process does not serve ${calledPath})`,
    expected_path: compat.login_server,
    called_path: calledPath,
    api: compat.api,
  };
}
