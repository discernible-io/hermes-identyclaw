# Catalog disclosures (reviewer copy)

## identyclaw-auth (`packages/auth`)

- Node ≥22.19 via `hermes identyclaw install-deps` (`npm ci` in the plugin directory)
- May create NEAR credentials under `$HERMES_HOME/secrets/near-credentials/` and cache JWTs / sidecar token under `$HERMES_HOME/secrets/identyclaw/`
- HTTPS to `https://api.identyclaw.com` + NEAR RPC; private keys never leave the host
- Optional `on_session_start` may spawn Node sidecar on `127.0.0.1:9910` only when `IDENTYCLAW_SIDECAR_AUTOSTART=true` (**default off**)
- Non-health sidecar routes require a per-install bearer token (`secrets/identyclaw/sidecar-token`, 0600). Read-only secret mounts must supply `IDENTYCLAW_SIDECAR_TOKEN` (`SECRETS_READONLY` otherwise)
- Sidecar health is socket `/health`, not a pidfile. API pin is `sidecar-compat.lock.json` (`SIDECAR_VERSION_MISMATCH` on skew). `hermes identyclaw selftest` separates sidecar, HOLA, and webhook-gateway failures
- Passport mint is human checkout at purchase.identyclaw.com
- No telemetry

## identyclaw-presence (`packages/presence`)

- Optional beside `identyclaw-auth`; core Passport does **not** require it
- Tools `identyclaw_presence_{status,start,stop,speak}` + CLI `hermes presence …`
- Channels: `livekit` (Anam agent-face) and `recall` (Zoom / Teams / Google Meet via Recall.ai)
- Only optional env: `IDENTYCLAW_PRESENCE_CONTROL_URL` (worker control plane). Unset → contract stub
- No Anam / LiveKit / Recall SDKs; never reads `ANAM_*`, LiveKit, or `RECALL_*` secrets — those stay on livekitworker-idc
- Face ≠ proof; QR/MFSK codecs remain in auth
- No telemetry

## identyclaw-webhooks (`packages/webhooks`)

- Depends on `identyclaw-auth` ≥0.4.0 + healthy sidecar
- Local `/hooks/wake` + `/hooks/agent` (default `127.0.0.1:9911`); outbound `send_rodit_webhook` to https public hosts only
- Inbound `user_id` is the verified signer; optional `IDENTYCLAW_HOOKS_ALLOWED_USERS`
- Treat inbound `/hooks/agent` bodies as untrusted peer content
- No telemetry

## identyclaw-a2a (`packages/a2a`) — fast-follow catalog entry

- Depends on `identyclaw-auth` ≥0.4.0 + healthy sidecar
- Platform `identyclaw_a2a` beside bundled `platforms/a2a` (tools `identyclaw_a2a_*`, no `tools.override`)
- Authn-open: valid Passport JWT admits conversation; authz via `A2A_PEER_TIERS`
- Passport mint only for peers under `a2a_agents` (raw URLs refused)
- Inbound A2A untrusted; no telemetry
