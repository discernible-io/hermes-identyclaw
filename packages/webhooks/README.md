# IdentyClaw signed webhooks for Hermes

Hermes **platform plugin** (`identyclaw-webhooks`) that serves RODiT-signed
`/hooks/wake` and `/hooks/agent` (Ed25519 verify via the auth sidecar).

Part of [`hermes-identyclaw`](https://github.com/discernible-io/hermes-identyclaw) (`packages/webhooks`).

**Depends on** `identyclaw-auth` (`requires_plugins` ≥0.4.0) and a healthy auth sidecar on `:9910`:

```bash
hermes plugins install identyclaw-auth --enable
hermes identyclaw install-deps && hermes identyclaw sidecar start
curl -fsS http://127.0.0.1:9910/health
hermes plugins install identyclaw-webhooks --enable
```

Leaves Hermes HMAC `/webhooks/{route}` unchanged.

| Surface | Value |
|---------|-------|
| Monorepo | `discernible-io/hermes-identyclaw` |
| Subdir | `packages/webhooks` |
| Plugin id | `identyclaw-webhooks` |

## Install (default Hermes UX)

```bash
export HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
curl -fsS http://127.0.0.1:9910/health

hermes plugins install identyclaw-webhooks
# Enable 'identyclaw-webhooks' now? → y
```

Confirm with `hermes plugins list --plain --no-bundled`. Restart the gateway if it is already running.

### Scripted / non-interactive

```bash
hermes plugins install identyclaw-webhooks --enable
# or: discernible-io/hermes-identyclaw#packages/webhooks
# or: --no-enable  then  hermes plugins enable identyclaw-webhooks
```

`optional_env` from `plugin.yaml` (`IDENTYCLAW_HOOKS_PORT`, `IDENTYCLAW_AUTH_PORT`,
`IDENTYCLAW_HOOKS_HOST`) is prompted on interactive install when unset.

## Full playbook

```bash
bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/install-stock-hermes.sh" \
  --a2a-public-url "https://YOUR.PUBLIC.HOST"
```

## Env

| Variable | Default | Role |
|----------|---------|------|
| `IDENTYCLAW_HOOKS_PORT` | `9911` | Listen for `/hooks/*` |
| `IDENTYCLAW_HOOKS_HOST` | `127.0.0.1` | Bind host (`0.0.0.0` behind nginx) |
| `IDENTYCLAW_AUTH_PORT` | `9910` | Auth sidecar |

Outbound tool: `send_rodit_webhook`.

<!-- discernible-io:product-links -->
## Links

Maintained by [Discernible](https://www.discernible.io/).

- **Product:** [discernible.io](https://www.discernible.io/)
- **Get a Passport:** [purchase.identyclaw.com](https://purchase.identyclaw.com) (buy once — no subscription)
- **Verify HOLA:** [verify.identyclaw.com](https://verify.identyclaw.com)
<!-- /discernible-io:product-links -->
