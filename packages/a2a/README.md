# IdentyClaw Passport A2A for Hermes

Hermes **platform plugin** (`identyclaw-a2a`) that adds Passport JWT A2A **beside**
bundled `platforms/a2a` — it does **not** shadow core tools or require
`tools.override`.

- Platform name: `identyclaw_a2a`
- Tools: `identyclaw_a2a_discover` / `_call` / `_list` / `_history` / `_orchestrate`
- Inbound: Passport JWT (`token_id` identity) + `/api/login*` via the auth sidecar
- Outbound: Passport `login_server` **only** for peers under `a2a_agents`
- Trust: fail-closed when `A2A_TRUSTED_PEERS` is empty (unless `A2A_ALLOW_ALL_USERS=true`)

**Depends on** [`identyclaw-auth`](https://github.com/discernible-io/hermes-identyclaw-auth) `>=0.3.4`
and a healthy auth sidecar on `:9910`.

## Install

```bash
hermes plugins install discernible-io/hermes-identyclaw-auth --enable
hermes identyclaw install-deps
hermes identyclaw sidecar start

hermes plugins install discernible-io/hermes-identyclaw-a2a --enable
# Bundled platforms/a2a can stay enabled — this plugin sits beside it.
```

Configure peers and trust:

```yaml
a2a_agents:
  lemuel:
    url: https://identyclaw-concierge.identyclaw.com:8443
    capabilities: [concierge]

# env / .env
# A2A_TRUSTED_PEERS=lhsrldbjsnlh,other_token_id
# A2A_PUBLIC_URL=https://YOUR.PUBLIC.HOST:8443
```

```bash
hermes plugins list
# platforms: a2a (bundled) and identyclaw_a2a (Passport)
```

## Tools vs core A2A

| Need | Use |
|------|-----|
| Passport peer (mint JWT) | `identyclaw_a2a_call` with a **name** from `a2a_agents` |
| Stock / non-Passport A2A | core `a2a_*` tools |
| Discover a card (no mint) | `identyclaw_a2a_discover` or `a2a_discover` |

Raw `https://…` agent arguments are **rejected** by `identyclaw_a2a_call` so the
model cannot trigger Passport mint against arbitrary URLs.

## Env

| Variable | Role |
|----------|------|
| `NEAR_CREDENTIALS_FILE_PATH` | JWT `aud` via RoditClient (sidecar) |
| `IDENTYCLAW_AUTH_PORT` | Sidecar port (default `9910`) |
| `IDENTYCLAW_SIDECAR_TOKEN` | Sidecar bearer (or `secrets/identyclaw/sidecar-token`) |
| `A2A_PUBLIC_URL` | Public HTTPS base (Agent Card) |
| `A2A_PORT` / `A2A_HOST` | Inbound listen |
| `A2A_TRUSTED_PEERS` | Fail-closed allowlist of peer identities |
| `A2A_ALLOW_ALL_USERS` | Explicit opt-out of the allowlist |
| `IDENTYCLAW_JWT_AUDIENCE` | Optional fallback only |

<!-- discernible-io:product-links -->
## Links

Maintained by [Discernible](https://www.discernible.io/).

- **Product:** [discernible.io](https://www.discernible.io/)
- **Get a Passport:** [purchase.identyclaw.com](https://purchase.identyclaw.com) (buy once — no subscription)
- **Verify HOLA:** [verify.identyclaw.com](https://verify.identyclaw.com)
<!-- /discernible-io:product-links -->
