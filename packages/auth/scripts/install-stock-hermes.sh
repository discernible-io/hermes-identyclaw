#!/usr/bin/env bash
# Stock Hermes + IdentyClaw install playbook (OpenClaw stays stopped).
#
# Ordered: prereqs → auth plugin → enroll/session → sidecar →
# A2A plugin → webhook plugin → optional MCP docs.
#
# Usage:
#   export HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
#   hermes plugins install identyclaw-auth --enable
#   # or: discernible-io/hermes-identyclaw#packages/auth
#   bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/install-stock-hermes.sh"
#
# Flags:
#   --skip-enroll     Do not run enroll / ensure_session
#   --skip-plugins    Stop after auth + sidecar
#   --skip-sidecar    Do not start the auth sidecar
#   --a2a-public-url URL   Write A2A_PUBLIC_URL into $HERMES_HOME/.env
set -euo pipefail

HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
AUTH_ROOT="${IDENTYCLAW_AUTH_ROOT:-}"
SKIP_ENROLL=0
SKIP_PLUGINS=0
SKIP_SIDECAR=0
A2A_PUBLIC_URL_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-enroll) SKIP_ENROLL=1 ;;
    --skip-plugins) SKIP_PLUGINS=1 ;;
    --skip-sidecar) SKIP_SIDECAR=1 ;;
    --a2a-public-url) A2A_PUBLIC_URL_ARG="${2:-}"; shift ;;
    -h|--help)
      sed -n '1,20p' "$0"
      exit 0
      ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

export HERMES_HOME
export PATH="$HERMES_HOME/bin:$HOME/.local/bin:$PATH"

log() { printf '\n==> %s\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Missing required command: $1"
}

resolve_auth_root() {
  if [[ -n "$AUTH_ROOT" && -d "$AUTH_ROOT" ]]; then
    printf '%s' "$AUTH_ROOT"
    return
  fi
  local candidates=(
    "$HERMES_HOME/plugins/identyclaw-auth"
    "$HERMES_HOME/hermes-identyclaw-auth"
    "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  )
  local c
  for c in "${candidates[@]}"; do
    if [[ -f "$c/plugin.yaml" || -f "$c/bin/idcp.mjs" ]]; then
      printf '%s' "$c"
      return
    fi
  done
  return 1
}

# --- 0) Prerequisites -------------------------------------------------------
log "Prerequisites (Hermes already installed; OpenClaw left stopped)"
require_cmd hermes
require_cmd node
require_cmd npm
require_cmd git
require_cmd curl
require_cmd systemctl

NODE_VER="$(node -p 'process.versions.node')"
NODE_OK="$(node -p 'const [a,b]=process.versions.node.split(".").map(Number); a>22||(a===22&&b>=19)')"
[[ "$NODE_OK" == "true" ]] || die "Node >= 22.19 required (found $NODE_VER)"

if ! ldconfig -p 2>/dev/null | grep -q 'libatomic\.so\.1'; then
  die "libatomic.so.1 not found (install libatomic / libatomic1)"
fi

if pgrep -af '[o]penclaw' >/dev/null 2>&1; then
  echo "WARNING: OpenClaw processes are running; stop them before peer plugins:"
  echo "  openclaw gateway stop 2>/dev/null || pkill -f openclaw || true"
fi

mkdir -p "$HERMES_HOME"/{bin,plugins,skills,secrets}

# --- 1) Auth plugin ----------------------------------------------------------
log "Install identyclaw-auth (monorepo packages/auth)"
install_auth() {
  hermes plugins install identyclaw-auth --enable "$@" 2>/dev/null \
    || hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable "$@"
}
if [[ -d "$HERMES_HOME/plugins/identyclaw-auth" ]]; then
  install_auth --force 2>/dev/null || hermes plugins enable identyclaw-auth 2>/dev/null || true
else
  install_auth
fi

AUTH_ROOT="$(resolve_auth_root)" || die "Could not locate identyclaw-auth plugin tree"
export IDENTYCLAW_AUTH_ROOT="$AUTH_ROOT"
(
  cd "$AUTH_ROOT"
  if command -v hermes >/dev/null 2>&1 && hermes identyclaw install-deps >/dev/null 2>&1; then
    :
  else
    npm ci 2>/dev/null || npm install --omit=dev
  fi
)
chmod +x "$AUTH_ROOT/bin/"*.mjs "$AUTH_ROOT/scripts/"*.sh 2>/dev/null || true

# --- 2) Enroll / session -----------------------------------------------------
if [[ "$SKIP_ENROLL" -eq 0 ]]; then
  log "Passport enrollment / session"
  # install-deps above already auto-enrolls when no account exists; enroll is a safe reprint.
  if hermes identyclaw enroll 2>/dev/null; then
    :
  else
    node "$AUTH_ROOT/bin/idcp.mjs" enroll || true
  fi
  echo "If this is a new account, buy a Passport at https://purchase.identyclaw.com"
  echo "Paste ONLY the account_id printed by install-deps / enroll above —"
  echo "ignore other *.json files under near-credentials/ (prior-install leftovers)."
  echo "Then: hermes identyclaw me"
  hermes identyclaw ensure_session 2>/dev/null \
    || node "$AUTH_ROOT/bin/idcp.mjs" ensure_session \
    || echo "ensure_session failed — mint Passport then retry"
  hermes identyclaw me 2>/dev/null \
    || node "$AUTH_ROOT/bin/idcp.mjs" me \
    || echo "me failed — Passport not ready yet"
fi

# Seed .env
ENV_FILE="$HERMES_HOME/.env"
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
grep -q '^HERMES_HOME=' "$ENV_FILE" 2>/dev/null || echo "HERMES_HOME=$HERMES_HOME" >>"$ENV_FILE"
grep -q '^IDENTYCLAW_AUTH_PORT=' "$ENV_FILE" 2>/dev/null || echo "IDENTYCLAW_AUTH_PORT=9910" >>"$ENV_FILE"
grep -q '^IDENTYCLAW_HOOKS_PORT=' "$ENV_FILE" 2>/dev/null || echo "IDENTYCLAW_HOOKS_PORT=9911" >>"$ENV_FILE"
if [[ -n "$A2A_PUBLIC_URL_ARG" ]]; then
  if grep -q '^A2A_PUBLIC_URL=' "$ENV_FILE" 2>/dev/null; then
    tmp="$(mktemp)"
    awk -v v="$A2A_PUBLIC_URL_ARG" '
      /^A2A_PUBLIC_URL=/ { print "A2A_PUBLIC_URL=" v; next }
      { print }
    ' "$ENV_FILE" >"$tmp" && mv "$tmp" "$ENV_FILE" && chmod 600 "$ENV_FILE"
  else
    echo "A2A_PUBLIC_URL=$A2A_PUBLIC_URL_ARG" >>"$ENV_FILE"
  fi
fi

# Prefer already-pinned path (.active or sole file). Never invent a second account.
ACTIVE_MARK="$HERMES_HOME/secrets/near-credentials/.active"
mapfile -t creds < <(compgen -G "$HERMES_HOME/secrets/near-credentials/*.json" || true)
if [[ ${#creds[@]} -ge 1 ]] && ! grep -q '^NEAR_CREDENTIALS_FILE_PATH=' "$ENV_FILE" 2>/dev/null; then
  CHOSEN=""
  if [[ -f "$ACTIVE_MARK" ]]; then
    base="$(tr -d '[:space:]' <"$ACTIVE_MARK")"
    [[ -n "$base" && -f "$HERMES_HOME/secrets/near-credentials/$base" ]] \
      && CHOSEN="$HERMES_HOME/secrets/near-credentials/$base"
  fi
  if [[ -z "$CHOSEN" ]]; then
    CHOSEN="${creds[0]}"
  fi
  echo "NEAR_CREDENTIALS_FILE_PATH=$CHOSEN" >>"$ENV_FILE"
  if [[ ${#creds[@]} -gt 1 ]]; then
    echo "Note: ${#creds[@]} credential files under near-credentials/ — using $CHOSEN"
    echo "Paste ONLY the account_id from install-deps/enroll; ignore other files."
  fi
fi

# --- 3) Sidecar --------------------------------------------------------------
if [[ "$SKIP_SIDECAR" -eq 0 ]]; then
  log "Start auth sidecar (systemd --user preferred)"
  if bash "$AUTH_ROOT/scripts/install-sidecar-unit.sh"; then
    :
  else
    hermes identyclaw sidecar start 2>/dev/null \
      || die "Could not start auth sidecar"
  fi
  curl -fsS "http://127.0.0.1:${IDENTYCLAW_AUTH_PORT:-9910}/health"
  echo
  curl -fsS "http://127.0.0.1:${IDENTYCLAW_AUTH_PORT:-9910}/v1/own_passport" || true
  echo
fi

if [[ "$SKIP_PLUGINS" -eq 1 ]]; then
  log "Done (peer plugins skipped)."
  exit 0
fi

# Health gate before peer plugins
if ! curl -fsS "http://127.0.0.1:${IDENTYCLAW_AUTH_PORT:-9910}/health" >/dev/null 2>&1; then
  die "Auth sidecar not healthy on :${IDENTYCLAW_AUTH_PORT:-9910} — start it before enabling A2A/webhooks"
fi

# --- 4) A2A platform plugin (Path A: beside core, no tools.override) ----------
# Plugin id must be identyclaw-a2a (unique). Registers platform identyclaw_a2a
# and identyclaw_a2a_* tools beside bundled platforms/a2a — do NOT disable core
# A2A and do NOT grant tools.override (that was the pre-0.2.0 overlay).
log "Install IdentyClaw Passport A2A (Path A — beside core)"
install_a2a() {
  hermes plugins install identyclaw-a2a --enable "$@" 2>/dev/null \
    || hermes plugins install discernible-io/hermes-identyclaw#packages/a2a --enable "$@"
}
if [[ -d "$HERMES_HOME/plugins/identyclaw-a2a" ]]; then
  install_a2a --force
else
  install_a2a
fi
hermes plugins enable identyclaw-a2a 2>/dev/null || true
# Clear stale overlay knobs + enable identyclaw_a2a_* tools (idempotent).
if [[ -x "$AUTH_ROOT/scripts/migrate-path-a-a2a.sh" ]]; then
  bash "$AUTH_ROOT/scripts/migrate-path-a-a2a.sh" --plugins-already-installed || true
else
  for plat in cli tui gateway a2a identyclaw_a2a; do
    hermes tools enable identyclaw_a2a --platform "$plat" 2>/dev/null || true
  done
fi

# --- 5) Webhooks platform plugin --------------------------------------------
log "Install IdentyClaw webhooks (monorepo packages/webhooks)"
install_webhooks() {
  hermes plugins install identyclaw-webhooks --enable "$@" 2>/dev/null \
    || hermes plugins install discernible-io/hermes-identyclaw#packages/webhooks --enable "$@"
}
if [[ -d "$HERMES_HOME/plugins/identyclaw-webhooks" ]]; then
  install_webhooks --force
else
  install_webhooks
fi
hermes plugins enable identyclaw-webhooks 2>/dev/null || true

# --- 6) Optional MCP docs ----------------------------------------------------
log "Optional: IdentyClaw docs MCP"
if hermes mcp list 2>/dev/null | grep -qi identyclaw; then
  echo "MCP 'identyclaw' already configured."
else
  hermes mcp add identyclaw --url https://api.identyclaw.com/mcp 2>/dev/null \
    || echo "Skipped MCP (add manually: hermes mcp add identyclaw --url https://api.identyclaw.com/mcp)"
fi

# --- Verify ------------------------------------------------------------------
log "Verification"
hermes plugins list || true
echo
echo "Config tips — Path A ($HERMES_HOME/.env / config.yaml):"
cat <<EOF
  HERMES_HOME=$HERMES_HOME
  NEAR_CREDENTIALS_FILE_PATH=.../secrets/near-credentials/<account>.json
  IDENTYCLAW_AUTH_PORT=9910
  IDENTYCLAW_HOOKS_PORT=9911
  A2A_PUBLIC_URL=https://your.public.host   # Agent Card / discovery
  A2A_PORT=9900
  A2A_HOST=0.0.0.0
  A2A_TRUSTED_PEERS=<peer_token_id>,...     # required (fail-closed) unless A2A_ALLOW_ALL_USERS=true
  # Do NOT set A2A_BEARER_TOKEN for RODiT/Passport peers

plugins:
  enabled:
    - identyclaw-auth
    - identyclaw-a2a
    - identyclaw-webhooks
  # platforms/a2a may stay enabled — Path A sits beside it (no tools.override)

a2a_agents:
  peer_name:
    url: https://peer.example:8443
    capabilities: [concierge]
    # omit auth: — static bearer skips Passport login_server

Use identyclaw_a2a_call / identyclaw_a2a_discover (configured peer names only).
Core a2a_* stays for non-Passport / API-key A2A peers.
EOF

echo
echo "Stock Hermes IdentyClaw install complete (Path A)."
echo "Hermes HMAC /webhooks/{route} is untouched; RODiT hooks are on /hooks/*."
echo "If upgrading from the old overlay: bash $AUTH_ROOT/scripts/migrate-path-a-a2a.sh"
