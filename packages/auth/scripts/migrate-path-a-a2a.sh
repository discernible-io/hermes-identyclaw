#!/usr/bin/env bash
# Migrate a Hermes host from the pre-0.2.0 IdentyClaw A2A *overlay*
# (shadowed a2a_* via tools.override, disabled platforms/a2a) to Path A
# (identyclaw_a2a + identyclaw_a2a_* beside bundled platforms/a2a).
#
# Usage:
#   export HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
#   bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/migrate-path-a-a2a.sh"
#
# Flags:
#   --plugins-already-installed   Skip reinstall/enable of identyclaw-a2a
#   --keep-core-a2a-disabled      Do not re-enable platforms/a2a
#   --dry-run                     Print actions only
set -euo pipefail

HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
SKIP_PLUGIN_INSTALL=0
KEEP_CORE_DISABLED=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --plugins-already-installed) SKIP_PLUGIN_INSTALL=1 ;;
    --keep-core-a2a-disabled) KEEP_CORE_DISABLED=1 ;;
    --dry-run) DRY_RUN=1 ;;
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
run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf 'DRY: %s\n' "$*"
  else
    # shellcheck disable=SC2086
    eval "$@"
  fi
}

command -v hermes >/dev/null 2>&1 || {
  echo "ERROR: hermes not on PATH" >&2
  exit 1
}

log "Path A migration for HERMES_HOME=$HERMES_HOME"

if [[ "$SKIP_PLUGIN_INSTALL" -eq 0 ]]; then
  log "Ensure identyclaw-auth + sidecar, then Path A A2A plugin"
  run "hermes plugins enable identyclaw-auth 2>/dev/null || hermes plugins install identyclaw-auth --enable 2>/dev/null || hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable"
  run "hermes identyclaw sidecar ensure 2>/dev/null || hermes identyclaw sidecar start 2>/dev/null || true"
  if [[ -d "$HERMES_HOME/plugins/identyclaw-a2a" ]]; then
    run "hermes plugins install identyclaw-a2a --enable --force 2>/dev/null || hermes plugins install discernible-io/hermes-identyclaw#packages/a2a --enable --force"
  else
    run "hermes plugins install identyclaw-a2a --enable 2>/dev/null || hermes plugins install discernible-io/hermes-identyclaw#packages/a2a --enable"
  fi
  run "hermes plugins enable identyclaw-a2a 2>/dev/null || true"
fi

# Re-enable bundled A2A unless the operator wants Passport-only inbound.
if [[ "$KEEP_CORE_DISABLED" -eq 0 ]]; then
  log "Re-enable bundled platforms/a2a (Path A sits beside it)"
  run "hermes plugins enable platforms/a2a 2>/dev/null || true"
else
  log "Leaving platforms/a2a disabled (--keep-core-a2a-disabled)"
fi

# Strip stale overlay consent from config.yaml (line-level; no PyYAML required).
CFG="$HERMES_HOME/config.yaml"
if [[ -f "$CFG" ]]; then
  log "Strip stale allow_tool_override / tools.override near identyclaw-a2a"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "DRY: edit $CFG (remove allow_tool_override / tools.override under identyclaw-a2a)"
  else
    python3 - "$CFG" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
out = []
changed = False
for i, line in enumerate(lines):
    window = "".join(lines[max(0, i - 12) : i + 1])
    if "identyclaw-a2a" in window and (
        "allow_tool_override:" in line or "tools.override" in line
    ):
        changed = True
        continue
    # Drop platforms/a2a from plugins.disabled if present as a sole list item.
    if line.strip() in ("- platforms/a2a", "- platforms/a2a:"):
        # Only drop when a nearby disabled: key exists.
        near = "".join(lines[max(0, i - 20) : i + 1])
        if "disabled:" in near:
            changed = True
            continue
    out.append(line)
if changed:
    path.write_text("".join(out), encoding="utf-8")
    print(f"Updated {path}")
else:
    print(f"No overlay knobs to strip in {path}")
PY
  fi
fi

log "Enable identyclaw_a2a toolset on common platforms"
for plat in cli tui gateway a2a identyclaw_a2a; do
  run "hermes tools enable identyclaw_a2a --platform '$plat' 2>/dev/null || true"
done

log "Manual roster / env checklist (edit if needed)"
cat <<EOF

1) In $HERMES_HOME/config.yaml under a2a_agents:
   - Keep peer url + capabilities
   - REMOVE any auth: { type: bearer, token: ... } on Passport peers
     (static bearer skips login_server / RODiT mint)

2) In $HERMES_HOME/.env:
   A2A_TRUSTED_PEERS=<passport_token_id>,...
   A2A_PUBLIC_URL=https://your.public.host
   A2A_HOST=0.0.0.0          # if serving remotely
   # Do NOT rely on A2A_BEARER_TOKEN for RODiT peers

3) Call Passport peers with identyclaw_a2a_call / identyclaw_a2a_discover
   (configured peer *names* only — raw URLs refused for mint).
   Leave core a2a_* for non-Passport / API-key peers.

4) Confirm peer Agent Card has extensions.identyclaw.auth: passport-jwt
   (plain security: bearer alone is also advertised by Passport cards).

5) Restart gateway if it was already running:
   hermes gateway restart

Verify:
  curl -fsS http://127.0.0.1:9910/health
  curl -fsS http://127.0.0.1:9910/v1/own_passport
  hermes plugins list
  hermes identyclaw me
EOF

log "Path A migration steps complete."
