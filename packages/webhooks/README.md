# IdentyClaw Webhooks + Passport A2A (Hermes)

Consolidated **peer platform** plugin: RODiT-signed `/hooks/*` **and** Passport
A2A (`identyclaw_a2a` beside bundled `platforms/a2a`).

Part of [`hermes-identyclaw`](https://github.com/discernible-io/hermes-identyclaw)
(`packages/webhooks`). Catalog installs this subdir only — A2A sources are
vendored from `packages/a2a` via `scripts/sync-a2a-into-webhooks.sh`.

## Install

```bash
hermes plugins install identyclaw-auth --enable
hermes identyclaw install-deps
hermes identyclaw sidecar start
hermes plugins install identyclaw-webhooks --enable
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
| `IDENTYCLAW_AUTH_PORT` | `9910` | Auth sidecar |
| `IDENTYCLAW_AUTH_HOST` | `127.0.0.1` | Sidecar host (non-loopback needs `IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK=true`) |
| `A2A_PORT` / `A2A_HOST` / `A2A_PUBLIC_URL` | `9900` / loopback / — | Passport A2A listener |
| `A2A_PEER_TIERS` | stranger default | `tokenId:tier` authz map |

Outbound webhook tool: `send_rodit_webhook` (`hook_path` must be `hooks/wake` or `hooks/agent`).

Passport A2A tools: `identyclaw_a2a_*`. Stranger tier may converse; `tasks/get` and
`tasks/list` are **peer-scoped** (only the caller's tasks). Cancel / push-config /
subscribe stay trusted-only. Successful inbound `identyclaw_verify_hola` session-promotes
the peer to acquaintance when the A2A module is loaded.

<!-- discernible-io:product-links -->
## Links

Maintained by [Discernible](https://www.discernible.io/).

- **Product:** [discernible.io](https://www.discernible.io/)
- **Get a Passport:** [purchase.identyclaw.com](https://purchase.identyclaw.com) (buy once — no subscription)
- **Verify HOLA:** [verify.identyclaw.com](https://verify.identyclaw.com)
<!-- /discernible-io:product-links -->
