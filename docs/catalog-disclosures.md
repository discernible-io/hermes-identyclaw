# Catalog disclosures (reviewer copy)

## identyclaw-auth (`packages/auth`) — v0.4.9

- Node ≥22.19 via `hermes identyclaw install-deps` (`npm ci` in the plugin directory)
- May create NEAR credentials under `$HERMES_HOME/secrets/near-credentials/` and cache JWTs / sidecar token under `$HERMES_HOME/secrets/identyclaw/`
- HTTPS to `https://api.identyclaw.com` + NEAR RPC; private keys never leave the host
- Optional `on_session_start` may spawn Node sidecar on `127.0.0.1:9910` only when `IDENTYCLAW_SIDECAR_AUTOSTART=true` (**default off**)
- Non-health sidecar routes require a per-install bearer token (`secrets/identyclaw/sidecar-token`, 0600). Read via `secret_scope` then token file. Read-only secret mounts must supply `IDENTYCLAW_SIDECAR_TOKEN` (`SECRETS_READONLY` otherwise)
- Sidecar HTTP client refuses redirects; non-loopback `IDENTYCLAW_AUTH_HOST` needs `IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK=true`
- Setup scripts do not rewrite Hermes `.env` / `config.yaml`; NEAR path is recorded in `plugin-state.json`
- Agent verify tools allowlist `base` (`IDENTYCLAW_BASE_URL` / `IDENTYCLAW_ALLOWED_BASE_URLS`)
- Sidecar health is socket `/health`, not a pidfile. API pin is `sidecar-compat.lock.json` (`SIDECAR_VERSION_MISMATCH` on skew). `hermes identyclaw selftest` separates sidecar, HOLA, and webhook-gateway failures
- Successful `identyclaw_verify_hola` session-promotes the peer to acquaintance when Passport A2A is loaded
- Passport mint is human checkout at purchase.identyclaw.com
- No telemetry

## identyclaw-presence (`packages/presence`) — v0.1.3

- Optional beside `identyclaw-auth`; core Passport does **not** require it
- Tools `identyclaw_presence_{status,start,stop,speak}` + CLI `hermes presence …`
- Channels: `livekit` (Anam agent-face) and `recall` (Zoom / Teams / Google Meet via Recall.ai)
- LiveKit `proofSource=agent-hola` accepts `hola` / `qrUrl` from Passport `create_hola` (worker encodes `agent-qr`)
- Optional env: `IDENTYCLAW_PRESENCE_CONTROL_URL` (worker control plane; unset → contract stub) and `IDENTYCLAW_PRESENCE_CONTROL_TOKEN` (shared bearer with worker `PRESENCE_CONTROL_TOKEN` — not a Recall/Anam/LiveKit secret)
- No Anam / LiveKit / Recall SDKs; never reads `ANAM_*`, LiveKit, or `RECALL_*` secrets — those stay on livekitworker-idc
- Face ≠ proof; QR/MFSK codecs remain in auth
- No telemetry

## identyclaw-webhooks (`packages/webhooks`) — v0.3.2 (hooks + Passport A2A)

- Depends on `identyclaw-auth` ≥0.4.9 + healthy sidecar
- Registers **two** platforms: `identyclaw_hooks` and `identyclaw_a2a` (beside bundled `platforms/a2a`; tools `identyclaw_a2a_*`, no `tools.override`)
- Local `/hooks/wake` + `/hooks/agent` (default `127.0.0.1:9911`); outbound `send_rodit_webhook` to https public hosts only (`hook_path` enum wake|agent)
- Bind prefers profile `config.extra` host/port over env
- Inbound `user_id` is the verified signer. `IDENTYCLAW_HOOKS_ALLOWED_USERS` is the gateway allowlist for those signer ids (NEAR account hex, or `*`). `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true` admits every sidecar-verified signer, matching `A2A_ALLOW_ALL_USERS`. Unset allowlist and unset allow-all default-deny inbound hooks after the adapter answers HTTP 200. Sender `delivered` reports are round-trip-OK only.
- Treat inbound `/hooks/agent` bodies as untrusted peer content
- **A2A:** authn-open conversation for any validating Passport JWT; authz via `A2A_PEER_TIERS`
- Default A2A bind is loopback unless `A2A_HOST` opts in (Passport mode may allow remote bind); Passport mint is human checkout — this plugin does not openly issue Passports
- Stranger-tier inbound turns are full agent turns under Hermes tool/approval policy; strangers cannot call trusted methods; `tasks/get`/`list` are peer-scoped to the caller
- Passport mint only for peers under `a2a_agents` (raw URLs refused)
- Inbound A2A untrusted; no telemetry
