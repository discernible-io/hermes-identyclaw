# IdentyClaw Passport A2A (Hermes)

Path A platform plugin: **`identyclaw_a2a`** sits **beside** bundled `platforms/a2a` (no shadowing, no `tools.override`).

Part of the [`hermes-identyclaw`](https://github.com/discernible-io/hermes-identyclaw) monorepo (`packages/a2a`).

## Policy: authn-open / authz-tiered

Authentication is not authorization. A valid RODiT Passport JWT at ingress proves who the peer is — that is enough to **talk**. What they may do is tiered:

| Tier | Who | May | May not |
|------|-----|-----|---------|
| `stranger` (default) | Any Passport JWT that validates | Conversation, discovery, read-only task gets | Cancel / push-config / subscribe |
| `acquaintance` | `A2A_PEER_TIERS` or session promotion after HOLA | Broader read surface | Trusted-only methods |
| `trusted` | Explicit `A2A_PEER_TIERS` / deprecated `A2A_TRUSTED_PEERS` | Full protocol surface | — (Hermes tool tiers still apply) |

```bash
# tokenId:tier,...
export A2A_PEER_TIERS="abc123:trusted,def456:acquaintance"
# deprecated alias → trusted
export A2A_TRUSTED_PEERS="abc123"
```

Outbound unchanged: discovery via api.identyclaw.com; `identyclaw_a2a_call` mints only for peers configured under `a2a_agents`. If Passport `login_server` fails, the tool returns a mint error instead of calling the peer with an empty `Authorization` header (which used to look like peer `401` / `-32050`). A plugin/sidecar pin miss is `SIDECAR_VERSION_MISMATCH` (`POST /v1/login_server`). A dead webhook gateway is not this error — run `hermes identyclaw selftest`.

Tier checks run in JSON-RPC dispatch (`allows_method`). A stranger JWT cannot reach cancel, push-config, or subscribe even if the agent prompt is ignored.

**Co-located peers (same pod / host):** public `:8443` URLs often fail hairpin NAT from inside the container network. Point `a2a_agents` at `http://127.0.0.1:<A2A_PORT>` for those peers; keep the public HTTPS URL on the Agent Card for remote callers.

## Requires

1. `identyclaw-auth` enabled + `hermes identyclaw sidecar start`
2. This package enabled as a Hermes platform plugin

```bash
hermes plugins install identyclaw-a2a --enable
python -m unittest packages/a2a/test_peer_tiers.py   # from monorepo root
```
