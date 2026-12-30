#!/usr/bin/env bash
# Install/enable a systemd --user unit for the IdentyClaw auth sidecar.
#
# Does NOT rewrite Hermes $HERMES_HOME/.env or config.yaml (catalog review).
# Credentials are passed via the unit Environment= lines and recorded in
# secrets/identyclaw/plugin-state.json when possible.
set -euo pipefail

HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
SECRETS_DIR="${IDENTYCLAW_SECRETS_DIR:-$HERMES_HOME/secrets}"
AUTH_ROOT="${IDENTYCLAW_AUTH_ROOT:-}"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT_NAME="identyclaw-auth-sidecar.service"
PORT="${IDENTYCLAW_AUTH_PORT:-9910}"

if [[ -z "$AUTH_ROOT" ]]; then
  for c in \
    "$HERMES_HOME/plugins/identyclaw-auth" \
    "$HERMES_HOME/hermes-identyclaw-auth" \
    "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  do
    if [[ -f "$c/bin/sidecar.mjs" ]]; then
      AUTH_ROOT="$c"
      break
    fi
  done
fi

if [[ -z "${AUTH_ROOT:-}" || ! -d "$AUTH_ROOT" ]]; then
  echo "Auth plugin not found (tried \$HERMES_HOME/plugins/identyclaw-auth)." >&2
  exit 1
fi

# Pick NEAR credentials: env → .active → single file under secrets/near-credentials
CRED="${NEAR_CREDENTIALS_FILE_PATH:-}"
ACTIVE_MARK="$SECRETS_DIR/near-credentials/.active"
if [[ -z "$CRED" && -f "$ACTIVE_MARK" ]]; then
  base="$(tr -d '[:space:]' <"$ACTIVE_MARK")"
  [[ -n "$base" && -f "$SECRETS_DIR/near-credentials/$base" ]] \
    && CRED="$SECRETS_DIR/near-credentials/$base"
fi
if [[ -z "$CRED" ]]; then
  mapfile -t creds < <(compgen -G "$SECRETS_DIR/near-credentials/*.json" || true)
  if [[ ${#creds[@]} -eq 1 ]]; then
    CRED="${creds[0]}"
  elif [[ ${#creds[@]} -gt 1 ]]; then
    echo "Multiple NEAR credential files; set NEAR_CREDENTIALS_FILE_PATH" >&2
    printf '  %s\n' "${creds[@]}" >&2
    exit 1
  else
    echo "No NEAR credentials under $SECRETS_DIR/near-credentials/ — run: hermes identyclaw install-deps" >&2
    exit 1
  fi
fi

mkdir -p "$UNIT_DIR" "$SECRETS_DIR/identyclaw"
chmod 700 "$SECRETS_DIR/identyclaw" 2>/dev/null || true

# Record credentials in plugin state (not Hermes .env).
STATE_FILE="$SECRETS_DIR/identyclaw/plugin-state.json"
python3 - "$STATE_FILE" "$CRED" <<'PY' || true
import json, pathlib, sys, datetime
path = pathlib.Path(sys.argv[1])
cred = sys.argv[2]
state = {}
if path.is_file():
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            state = raw
    except Exception:
        state = {}
state["NEAR_CREDENTIALS_FILE_PATH"] = cred
state["updated_at"] = datetime.datetime.utcnow().isoformat() + "Z"
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
try:
    path.chmod(0o600)
except OSError:
    pass
print(f"Recorded credentials in {path}")
PY

echo "Not writing Hermes .env — set via hermes/profile secrets if needed:"
echo "  hermes config set NEAR_CREDENTIALS_FILE_PATH $CRED   # if supported"
echo "  # or export NEAR_CREDENTIALS_FILE_PATH=$CRED for this shell / unit only"
echo "  # IDENTYCLAW_AUTH_PORT=$PORT is set on the systemd unit below"

NODE_BIN="$(command -v node)"
# Do not EnvironmentFile Hermes .env (catalog review) — only pass what the sidecar needs.
# Bearer: secrets/identyclaw/sidecar-token under HERMES_HOME (sidecar reads the file),
# or set Environment=IDENTYCLAW_SIDECAR_TOKEN=… from a plugin-owned env file if required.

cat >"$UNIT_DIR/$UNIT_NAME" <<EOF
[Unit]
Description=IdentyClaw Passport auth sidecar (localhost RODiT for Hermes A2A/webhooks)
Documentation=https://github.com/discernible-io/hermes-identyclaw/tree/main/packages/auth
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$AUTH_ROOT
Environment=HERMES_HOME=$HERMES_HOME
Environment=IDENTYCLAW_SECRETS_DIR=$SECRETS_DIR
Environment=IDENTYCLAW_AUTH_PORT=$PORT
Environment=NEAR_CREDENTIALS_FILE_PATH=$CRED
ExecStart=$NODE_BIN $AUTH_ROOT/bin/sidecar.mjs --port $PORT
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF

# A manual `hermes identyclaw sidecar start` can already hold :9910. Starting
# the unit on top of that crash-loops and used to unlink the live Unix socket.
if command -v hermes >/dev/null 2>&1; then
  hermes identyclaw sidecar stop >/dev/null 2>&1 || true
fi
systemctl --user daemon-reload
systemctl --user enable --now "$UNIT_NAME"

echo "Waiting for sidecar health on 127.0.0.1:$PORT ..."
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    echo "Sidecar healthy."
    curl -fsS "http://127.0.0.1:${PORT}/health" || true
    echo
    exit 0
  fi
  sleep 0.5
done

echo "Sidecar did not become healthy — check: systemctl --user status $UNIT_NAME" >&2
systemctl --user status "$UNIT_NAME" --no-pager || true
exit 1
