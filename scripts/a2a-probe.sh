#!/usr/bin/env bash
# a2a-probe.sh — A2A federated-login probe across IdentyClaw peers.
# Ships with hermes-identyclaw (docs task 01M9G0S995697DX3A4X7YM9WDP §7).
#
# Usage:
#   ./scripts/a2a-probe.sh [peer-url ...]        default = fleet defaults below
#   ./scripts/a2a-probe.sh --with-local          also attempt same-host peers
#                                                (mapped to local endpoints;
#                                                informational)
#
# Creds: uses the host's idcp CLI (wrapper or `hermes identyclaw`). Set
# IDCP_BIN to override. The idcp allowlist guard applies — the operator
# fleet list below is exported so a stale island config cannot break the
# probe; the list stays operator-owned (see docs/allowlist.md).
#
# Same-host peers: public URLs usually hairpin-fail from containers, and
# self-tests of your own webhook_url lie both ways. Default runs SKIP them
# ("proven by running"); --with-local attempts the local endpoints.
#
# Output: one PASS/FAIL/SKIP line per peer; exit code = number of FAILs
# (cron-friendly; skips never count).
set -u

IDCP_BIN="${IDCP_BIN:-$(command -v idcp || true)}"
[ -z "$IDCP_BIN" ] && IDCP_BIN="${IDCP_BIN_OVERRIDE:-}"
if [ -z "$IDCP_BIN" ]; then
  echo "FATAL: idcp not found — set IDCP_BIN=/path/to/idcp (or install identyclaw-auth)" >&2
  exit 2
fi

# Operator-approved fleet list (edit per fleet; mirrors the island .env line)
export IDENTYCLAW_ALLOWED_BASE_URLS="${IDENTYCLAW_ALLOWED_BASE_URLS:-https://api.identyclaw.com,https://atelier.dihola.io:8787,https://hermes.dihola.io:8443,https://cornelius.dihola.io:88,https://mateovidal.dihola.io:8443,https://identyclaw-concierge.identyclaw.com:7443,https://identyclaw-concierge.identyclaw.com:8443,https://host.containers.internal:8443,https://host.containers.internal:9088}"

# Peers hosted on THIS machine (regex) — skipped by default (hairpin)
SAME_HOST_RE='https://(mateovidal\.dihola\.io|cornelius\.dihola\.io):'
# same-host public URL → local endpoint that terminates TLS on this host
map_peer() {
  case "$1" in
    https://mateovidal.dihola.io:8443) echo "${LOCAL_MATEO:-https://host.containers.internal:8443}" ;;
    https://cornelius.dihola.io:88|https://cornelius.dihola.io:7443) echo "${LOCAL_CORNELIUS:-https://host.containers.internal:9088}" ;;
    *) echo "$1" ;;
  esac
}

with_local=0; args=()
for a in "$@"; do
  [ "$a" = "--with-local" ] && with_local=1 && continue
  args+=("$a")
done
if [ ${#args[@]} -eq 0 ]; then
  # default fleet: home registry + remote peers (same-host excluded)
  args=("https://api.identyclaw.com" "https://hermes.dihola.io:8443" \
        "https://atelier.dihola.io:8787" "https://identyclaw-concierge.identyclaw.com:8443")
  [ $with_local -eq 1 ] && args+=("https://mateovidal.dihola.io:8443" "https://cornelius.dihola.io:88")
fi

echo "# a2a-probe $(date -u '+%Y-%m-%d %H:%M:%SZ') — ${#args[@]} peer(s)"
fails=0; skipped=0
for p in "${args[@]}"; do
  if [ $with_local -eq 0 ] && printf '%s' "$p" | grep -qE "$SAME_HOST_RE"; then
    echo "SKIP  $p — same-host peer (hairpin); proven by running"
    skipped=$((skipped+1)); continue
  fi
  target="$(map_peer "$p")"
  out="$(timeout 60 "$IDCP_BIN" ensure_session --force --base "$target" 2>&1)"
  if printf '%s' "$out" | grep -q '"ok": true'; then
    echo "PASS  $p (via $target) — jwt minted"
  else
    fails=$((fails+1))
    echo "FAIL  $p (via $target) — $(printf '%s' "$out" | tr -d '\n' | head -c 200)"
  fi
done
echo "# done: $(( ${#args[@]} - fails - skipped ))/${#args[@]} passed, $skipped skipped"
exit "$fails"
