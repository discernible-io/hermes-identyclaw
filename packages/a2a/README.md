# IdentyClaw Passport A2A (Hermes) — source package

Path A platform: **`identyclaw_a2a`** sits **beside** bundled `platforms/a2a` (no shadowing, no `tools.override`).

**Catalog install:** use **`identyclaw-webhooks`** (A2A is vendored under
`packages/webhooks/a2a` via `scripts/sync-a2a-into-webhooks.sh`). This
`packages/a2a` tree is the editable source + unit-test root.

## Policy: authn-open / authz-tiered

Authentication is not authorization. A valid RODiT Passport JWT at ingress proves who the peer is — that is enough to **talk**. What they may do is tiered:

| Tier | Who | May | May not |
|------|-----|-----|---------|
| `stranger` (default) | Any Passport JWT that validates | Discovery; **peer-scoped** `tasks/get`/`list` | Agent turns (`message/send`); cancel / push-config / subscribe; other peers' tasks |
| `acquaintance` | `A2A_PEER_TIERS` or session promotion after HOLA verify | Broader read surface (unscoped task reads) | Trusted-only methods |
| `trusted` | Explicit `A2A_PEER_TIERS` / deprecated `A2A_TRUSTED_PEERS` | Full protocol surface | — (Hermes tool tiers still apply) |

```bash
# tokenId:tier,...
export A2A_PEER_TIERS="abc123:trusted,def456:acquaintance"
# deprecated alias → trusted
export A2A_TRUSTED_PEERS="abc123"
```

Outbound: discovery via api.identyclaw.com; `identyclaw_a2a_call` mints only for peers configured under `a2a_agents`. If Passport `login_server` fails, the tool returns a mint error instead of calling the peer with an empty `Authorization` header (which used to look like peer `401` / `-32050`). A plugin/sidecar pin miss is `SIDECAR_VERSION_MISMATCH` (`POST /v1/login_server`). A dead webhook gateway is not this error — run `hermes identyclaw selftest`.

**Retries (outbound):** `_send_task` does **one** safe retry — (1) on read/connect **timeout**, same A2A `messageId` (peer idempotency); (2) on HTTP **401**, clear JWT cache → remint → same `messageId`. There is no async poll path here: the call still blocks up to the peer `timeout` (core default **120s**). Cap hangs in config:

```yaml
a2a_agents:
  peer:
    url: https://peer.example
    timeout: 45   # seconds; prefer a bound that fits your turn budget
```

Tier checks run in JSON-RPC dispatch (`allows_method`). A stranger JWT cannot start an agent turn (`message/send`) or reach cancel, push-config, or subscribe even if the agent prompt is ignored. Each `ERR_UNTRUSTED_PEER` refusal writes a gateway warning that names the peer identity and the method.

The Passport Agent Card publishes `extensions.identyclaw.passport_token_id` from the sidecar `own_passport` response, so a plugin update keeps the card bound to this host's Passport. Set `A2A_AGENT_NAME` if the card should advertise a human name instead of the hostname-derived default.

**Configured peer URL:** `a2a_agents.url` is the operator-vouched A2A endpoint. Each `a2a_agents` value must be a nested object with a `url` field; a flat `peer: https://…` string is rejected with an explicit error. Passport mint (`login_server` through the auth sidecar / `@rodit/rodit-auth-be`) uses that URL, and it must be listed in `IDENTYCLAW_ALLOWED_BASE_URLS` (see [`docs/allowlist.md`](../../docs/allowlist.md)). After editing that allowlist in `$HERMES_HOME/.env`, restart the auth sidecar (`hermes identyclaw sidecar stop` then `hermes identyclaw sidecar start`). Direct A2A from this plugin self-issues the login `timestamp` and `nonce` and POSTs `/api/login` on that origin. `GET /api/login/timestamp` stays on the peer for other clients, and as a clock-skew fallback. Outbound `identyclaw_a2a_call` fetches the Agent Card from that URL and posts JSON-RPC on the same origin. A same-origin card path is kept. A card that advertises a different origin does not move the call or the mint.

## Requires

1. `identyclaw-auth` enabled + `hermes identyclaw sidecar start`
2. `identyclaw-webhooks` enabled (registers Passport A2A)

```bash
hermes plugins install identyclaw-webhooks --enable
python -m unittest packages/a2a/test_peer_tiers.py packages/a2a/test_outbound_retry.py packages/a2a/test_adapter_binding.py packages/a2a/test_a2a_agents_config.py   # from monorepo root; run files separately if plugin stubs collide
# after editing a2a sources:
bash scripts/sync-common.sh && bash scripts/sync-a2a-into-webhooks.sh
```
