# IdentyClaw Presence (Hermes plugin)

Optional **agent presence** for Hermes: **LiveKit / Anam** agent-face **and**
**Recall.ai** meeting join (Zoom / Teams / Google Meet). Thin HTTP client to the
worker control plane — **Face ≠ proof**. QR / MFSK codecs stay in
[`identyclaw-auth`](../auth).

Part of [`hermes-identyclaw-passport`](https://github.com/discernible-io/hermes-identyclaw-passport)
(`packages/presence`).

**Core Passport does not require this package.** Install only when you want
agent-face or meeting join alongside auth.

| Surface | Value |
|---------|-------|
| Monorepo | `discernible-io/hermes-identyclaw-passport` |
| Subdir | `packages/presence` |
| Plugin id | `identyclaw-presence` |
| Version | `0.1.3` |

## Install

```bash
hermes plugins install identyclaw-auth --enable
hermes plugins install identyclaw-presence --enable
# optional: export IDENTYCLAW_PRESENCE_CONTROL_URL=http://127.0.0.1:PORT
```

From a clone:

```bash
hermes plugins install /path/to/hermes-identyclaw-passport/packages/presence --enable
```

## Env

| Variable | Default | Role |
|----------|---------|------|
| `IDENTYCLAW_PRESENCE_CONTROL_URL` | *(unset)* | Worker control-plane base (e.g. `http://dedalo46:8787`). Unset → contract stub. |
| `IDENTYCLAW_PRESENCE_CONTROL_TOKEN` | *(unset)* | Optional bearer matching worker `PRESENCE_CONTROL_TOKEN`. |

**Never** set `ANAM_API_KEY`, LiveKit API secrets, or `RECALL_*` in Hermes. Those
stay on the [livekitworker-idc](https://github.com/discernible-io/livekitworker-idc)
host. See worker `docs/PRESENCE-CONTROL-PLANE.md`.

## Channels

| `channel` | Meaning |
|-----------|---------|
| `livekit` *(default)* | Join LiveKit room / publish Anam tracks (`proofSource`, `tokenId`, `room`) |
| `recall` | Join Zoom / Teams / Google Meet via Recall.ai (`meetingUrl` required; optional `botName`) |

## Tools / CLI

| Tool | CLI | Behavior |
|------|-----|----------|
| `identyclaw_presence_status` | `hermes presence status` | `GET {url}/status` or contract stub |
| `identyclaw_presence_start` | `hermes presence start [--channel …] [--meeting-url …]` | `POST {url}/start` |
| `identyclaw_presence_stop` | `hermes presence stop` | `POST {url}/stop` |
| `identyclaw_presence_speak` | `hermes presence speak --text '…'` | `POST {url}/speak` |

Examples:

```bash
# LiveKit agent-qr from Passport HOLA (Face ≠ proof — HOLA is the trust line)
hermes presence start --channel livekit --proof-source agent-hola \
  --hola 'HOLA/…' --token-id YOUR_TOKEN_ID

# Recall meeting join
hermes presence start --channel recall --meeting-url 'https://meet.google.com/abc-defg-hij'
```

## Tests

```bash
python -m unittest packages/presence/test_client.py
```

<!-- discernible-io:product-links -->
## Links

Maintained by [Discernible](https://www.discernible.io/).

- **Product:** [discernible.io](https://www.discernible.io/)
- **Get a Passport:** [purchase.identyclaw.com](https://purchase.identyclaw.com) (buy once — no subscription)
- **Verify HOLA:** [verify.identyclaw.com](https://verify.identyclaw.com)
<!-- /discernible-io:product-links -->
