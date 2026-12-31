# IdentyClaw Webhooks + Passport A2A (Hermes)

Consolidated **peer platform** plugin: RODiT-signed `/hooks/*` **and** Passport
A2A (`identyclaw_a2a` beside bundled `platforms/a2a`).

Part of [`hermes-identyclaw`](https://github.com/discernible-io/hermes-identyclaw)
(`packages/webhooks`). Catalog installs this subdir only — A2A sources are
vendored from `packages/a2a` via `scripts/sync-a2a-into-webhooks.sh`.

## Install

```bash
hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable
hermes identyclaw install-deps
hermes identyclaw sidecar start
hermes plugins install discernible-io/hermes-identyclaw#packages/webhooks --enable
# Do not also install the old standalone identyclaw-a2a catalog entry —
# A2A registers from this plugin.
```

`optional_env` from `plugin.yaml` is prompted on interactive install when unset.

## Full playbook

```bash
bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/install-stock-hermes.sh" \
  --a2a-public-url "https://YOUR.PUBLIC.HOST"
```

## Env / profile config

| Variable / `config.extra` | Default | Role |
|----------|---------|------|
| `extra.port` or `IDENTYCLAW_HOOKS_PORT` | `9911` | Listen for `/hooks/*` (`extra` wins) |
| `extra.host` or `IDENTYCLAW_HOOKS_HOST` | `127.0.0.1` | Bind host (`extra` wins; use `0.0.0.0` behind nginx) |
| `IDENTYCLAW_HOOKS_ALLOWED_USERS` | unset (default-deny) | Gateway allowlist of sidecar-verified webhook signer ids (NEAR account hex, comma-separated, or `*`). The adapter answers HTTP 200 after signature verification; an unset allowlist then drops the event as `Unauthorized user` and it never reaches the agent session, unless `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS` is true. Sender-side reports (`testhola` `webhookDelivery.delivered`, Atelier `push.recent` `delivered`) mean the HTTP round-trip succeeded. They do not mean the agent consumed the hook. |
| `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS` | unset (false) | If `true` / `1` / `yes`, every sidecar-verified signer is admitted, matching `A2A_ALLOW_ALL_USERS`. A restricted allowlist still applies when this flag is unset. |
| `IDENTYCLAW_AUTH_PORT` | `9910` | Auth sidecar |
| `IDENTYCLAW_AUTH_HOST` | `127.0.0.1` | Sidecar host (non-loopback needs `IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK=true`) |
| `IDENTYCLAW_A2A_PORT` / `A2A_PORT` / `A2A_HOST` / `A2A_PUBLIC_URL` | unset / `9900` / loopback / — | Passport A2A listener. Prefer `IDENTYCLAW_A2A_PORT` when core `platforms/a2a` also binds `A2A_PORT`. |
| `A2A_PEER_TIERS` | stranger default | `tokenId:tier` authz map |

Outbound webhook tool: `send_rodit_webhook` (`hook_path` must be `hooks/wake` or `hooks/agent`).

**URL handling:** a caller-supplied `url` that already ends in a known hook path
**is** the endpoint — the tool uses its origin as the peer base and derives
`hook_path` from it (an explicit `hook_path` argument still wins). A plain base
keeps the `hooks/wake` default. The path is never doubled:
`url=https://peer:7443/hooks/agent` sends to `https://peer:7443/hooks/agent`.

**Distinguishable outcomes** (needs sidecar with `@rodit/rodit-auth-be` 10.1.3+):

| Peer state | Tool output |
|---|---|
| Delivered | `"ok": true, "status": 200` |
| Peer reachable, answered non-2xx | `"status": <peer status>` (mirrored, e.g. `401`) + `"code": "WEBHOOK_PEER_HTTP_ERROR"`, `"peer_status"` |
| No connection (DNS / refused / timeout / TLS) | `"status": 502` + `"cause_code"` (`ENOTFOUND`, `ECONNREFUSED`, `ETIMEDOUT`, `ERR_TLS_*`) |

Requires the auth sidecar redeployed with `@rodit/rodit-auth-be` **11.0.0+**
(Node 26 needs same-package `undici.fetch` for the DNS-pinning dispatcher;
11.0.0 refines `causeCode` / `peerStatus` classification and makes the login
nonce compulsory — see below). Older sidecars collapse every failure to the
same `502 WEBHOOK_SEND_ERROR 'fetch failed'`, and on Node 26 a
10.1.4-or-older pin fails client-side with `UND_ERR_INVALID_ARG` before any
network I/O.

**Login nonce (11.0.0, breaking):** `POST /api/login` rejects no-nonce bodies
with `400 LOGIN_NONCE_REQUIRED`. The nonce is bound into the signature and
consumed once. Direct A2A from this plugin self-issues `timestamp` and
`nonce` and does not need `GET /api/login/timestamp`. That GET remains for
other clients (it still returns `timestamp` / `timestamp_iso` / `nonce` from
`createLoginTimestampChallenge()`). Both sides of a peer login need the
11.0.0+ sidecar.

Passport A2A tools: `identyclaw_a2a_*`. Stranger tier may discover the card
and read **peer-scoped** `tasks/get` / `tasks/list` (only the caller's tasks).
Agent turns (`message/send`) stay trusted-only. Cancel / push-config /
subscribe stay trusted-only. An `ERR_UNTRUSTED_PEER` refusal logs the peer
identity and method. The Agent Card includes
`extensions.identyclaw.passport_token_id`. `a2a_agents` entries must be nested
objects with a `url` field. Successful inbound `identyclaw_verify_hola`
session-promotes the peer to acquaintance when the A2A module is loaded.

<!-- discernible-io:product-links -->
## Links

Maintained by [Discernible](https://www.discernible.io/).

- **Product:** [discernible.io](https://www.discernible.io/)
- **Get a Passport:** [purchase.identyclaw.com](https://purchase.identyclaw.com) (buy once — no subscription)
- **Verify HOLA:** [verify.identyclaw.com](https://verify.identyclaw.com)
<!-- /discernible-io:product-links -->
