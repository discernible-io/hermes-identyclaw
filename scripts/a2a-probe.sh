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

# Peers hosted on THIS machine — SKIPped by default (hairpin). Detection is
# DNS-based when HOST_PUBLIC_IP is set (peer resolves to this host's public
# IP — durable across infra port reassignments); else falls back to the
# dedalo43 regex. map_peer: same-host public URL → local endpoint that
# terminates TLS on this host.
same_host_default_re='https://(mateovidal\.dihola\.io|cornelius\.dihola\.io):'
is_same_host() {
  if [ -n "${HOST_PUBLIC_IP:-}" ]; then
    local h="${1#https://}"; h="${h%%/*}"; h="${h%%:*}"
    local ip; ip="$(getent hosts "$h" 2>/dev/null | awk '{print $1; exit}')"
    [ -n "$ip" ] && [ "$ip" = "$HOST_PUBLIC_IP" ]
  else
    printf '%s' "$1" | grep -qE "$same_host_default_re"
  fi
}
map_peer() {
  case "$1" in
    https://mateovidal.dihola.io:8443) echo "${LOCAL_MATEO:-https://host.containers.internal:8443}" ;;
    https://cornelius.dihola.io:88|https://cornelius.dihola.io:7443) echo "${LOCAL_CORNELIUS:-https://host.containers.internal:9088}" ;;
    *) echo "${LOCAL_SELF:-}" ;;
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
  if [ $with_local -eq 0 ] && is_same_host "$p"; then
    echo "SKIP  $p — same-host peer (hairpin); proven by running"
    skipped=$((skipped+1)); continue
  fi
  if [ $with_local -eq 1 ] && is_same_host "$p"; then
    target="$(map_peer "$p")"
    if [ -z "$target" ]; then
      echo "SKIP  $p — same-host peer, no local endpoint (retired/unmapped)"
      skipped=$((skipped+1)); continue
    fi
  else
    target="$p"
  fi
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
