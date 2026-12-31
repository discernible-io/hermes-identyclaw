# Catalog disclosures (reviewer copy)

## identyclaw-auth (`packages/auth`) — v0.4.32

- Node ≥22.19 via `hermes identyclaw install-deps` (`npm ci` in the plugin directory)
- May create NEAR credentials under the active profile `secrets/near-credentials/` and cache JWTs / sidecar token under `secrets/identyclaw/`
- Identity folders resolve from the active profile secrets directory. Optional `IDENTYCLAW_SECRETS_DIR` comes from secret_scope only and is stamped onto the Node child. Setup scripts use the same folder and do not rewrite Hermes `.env` / `config.yaml`; the NEAR path is recorded in `plugin-state.json`
- Credentials (sidecar token, NEAR credentials-file) resolve via the active profile secret scope. An unscoped read under multiplexing fails closed to `not configured`, never ambient `os.environ`
- `NEAR_RPC_URL` is read with secret_scope only and is not loaded from `$HERMES_HOME/.env`. Unset uses FastNear. The Node child receives the resolved value on an explicit non-secret allowlist env; identity vars are set only from the active profile
- HTTPS to `https://api.identyclaw.com` + NEAR RPC; private keys never leave the host
- Optional `on_session_start` may spawn Node sidecar on `127.0.0.1:9910` only when `IDENTYCLAW_SIDECAR_AUTOSTART=true` (**default off**)
- Non-health sidecar routes require a per-install bearer token (`secrets/identyclaw/sidecar-token`, 0600). Read via `secret_scope` then token file. Read-only secret mounts must supply `IDENTYCLAW_SIDECAR_TOKEN` (`SECRETS_READONLY` otherwise)
- Sidecar HTTP client refuses redirects; non-loopback `IDENTYCLAW_AUTH_HOST` needs `IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK=true`
- Agent verify tools allowlist `base` (`IDENTYCLAW_BASE_URL` / `IDENTYCLAW_ALLOWED_BASE_URLS`). `BASE_URL_NOT_ALLOWED` tells the caller to add the base in `$HERMES_HOME/.env` and restart the auth sidecar (`hermes identyclaw sidecar stop` then `hermes identyclaw sidecar start`)
- Login challenges carry a single-use nonce (`rodit-auth-be` 13.0.0 — `POST /api/login` rejects no-nonce bodies `400 LOGIN_NONCE_REQUIRED`)
- Sidecar health is socket `/health`, not a pidfile. API pin is `sidecar-compat.lock.json` (`SIDECAR_VERSION_MISMATCH` on skew). `hermes identyclaw selftest` separates sidecar, HOLA, and webhook-gateway failures
- Successful `identyclaw_verify_hola` session-promotes the peer to acquaintance when Passport A2A is loaded
- Passport mint is human checkout at purchase.identyclaw.com
- No telemetry

## identyclaw-presence (`packages/presence`) — v0.1.7

- Optional beside `identyclaw-auth`; core Passport does **not** require it
- Tools `identyclaw_presence_{status,start,stop,speak}` + CLI `hermes presence …`
- Channels: `livekit` (Anam agent-face) and `recall` (Zoom / Teams / Google Meet via Recall.ai)
- LiveKit `proofSource=agent-hola` accepts `hola` / `qrUrl` from Passport `create_hola` (worker encodes `agent-qr`)
- Optional env: `IDENTYCLAW_PRESENCE_CONTROL_URL` (worker control plane; unset → contract stub) and `IDENTYCLAW_PRESENCE_CONTROL_TOKEN` (shared bearer with worker `PRESENCE_CONTROL_TOKEN` — not a Recall/Anam/LiveKit secret)
- Control URL and token resolve via the profile secret scope (or CLI `--control-url`). Setup prompts the URL separately from the token, and the token is a password field. Under multiplexing an unscoped read fails closed (`not configured`)
- The HTTP client refuses redirects — a 302 can never forward the bearer
- A model-supplied meeting join requires user approval via `pre_tool_call` showing the meeting address
- No Anam / LiveKit / Recall SDKs; never reads `ANAM_*`, LiveKit, or `RECALL_*` secrets — those stay on livekitworker-idc
- Face ≠ proof; QR/MFSK codecs remain in auth
- No telemetry

## identyclaw-webhooks (`packages/webhooks`) — v0.3.14 (hooks + Passport A2A)

- Depends on `identyclaw-auth` ≥0.4.29 + healthy sidecar
- Registers **two** platforms: `identyclaw_hooks` and `identyclaw_a2a` (beside bundled `platforms/a2a`; tools `identyclaw_a2a_*`, no `tools.override`)
- Local `/hooks/wake` + `/hooks/agent` (default `127.0.0.1:9911`); outbound `send_rodit_webhook` to https public hosts only (`hook_path` enum wake|agent)
- Bind prefers profile `config.extra` host/port over env
- Sidecar address and token are captured once at adapter create/connect while the profile is active (`secret_scope` then token file; redirects refused; non-loopback `IDENTYCLAW_AUTH_HOST` needs opt-in)
- Inbound `user_id` is the verified signer. `IDENTYCLAW_HOOKS_ALLOWED_USERS` is the gateway allowlist for those signer ids (NEAR account hex, or `*`). `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true` admits every sidecar-verified signer, matching `A2A_ALLOW_ALL_USERS`. Unset allowlist and unset allow-all default-deny inbound hooks after the adapter answers HTTP 200. Sender `delivered` reports are round-trip-OK only
- Hook-session replies use the Hermes `send(content=)` contract
- Treat inbound `/hooks/agent` bodies as untrusted peer content
- **A2A:** authn-open ingress for any validating Passport JWT; authz via `A2A_PEER_TIERS` (`stranger` | `acquaintance` | `trusted`; `A2A_TRUSTED_PEERS` deprecated → trusted)
- Stranger-tier inbound requests never start agent turns. Strangers get discovery plus peer-scoped `tasks/get` / `tasks/list` only. Agent turns (`message/send`) are trusted-only, owner opt-in. A Passport verifies identity, not the owner's permission to run tools
- `A2A_ALLOWED_USERS` is honoured as an additional allowlist. Cancel / push-config / subscribe stay trusted-only
- `ERR_UNTRUSTED_PEER` refusals log the peer identity and method. The Agent Card publishes `extensions.identyclaw.passport_token_id` from sidecar `own_passport`
- A2A task handlers receive the caller identity so peers can find their own tasks
- Default A2A bind is loopback (`IDENTYCLAW_A2A_PORT`, else `A2A_PORT`, default `9900`) unless `A2A_HOST` opts in. Prefer `IDENTYCLAW_A2A_PORT` when core `platforms/a2a` also binds `A2A_PORT`
- Passport mint is human checkout — this plugin does not openly issue Passports. Mint only for peers under `a2a_agents` (raw URLs refused; each entry must be a nested object with a `url` field)
- Trusted peers' turns run under Hermes tool/approval policy. Inbound A2A is untrusted peer content
- Outbound `identyclaw_a2a_call` retries once on read timeout (same A2A `messageId`) and on HTTP 401 (clear JWT cache → remint → same `messageId`)
- No telemetry
