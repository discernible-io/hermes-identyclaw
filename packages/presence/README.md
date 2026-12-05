# IdentyClaw Presence (Hermes plugin)

Optional **LiveKit / Anam agent-face** tools for Hermes. Thin HTTP client to the
worker control plane — **Face ≠ proof**. QR / MFSK codecs stay in
[`identyclaw-auth`](../auth).

Part of [`hermes-identyclaw`](https://github.com/discernible-io/hermes-identyclaw)
(`packages/presence`).

**Core Passport does not require this package.** Install only when you want
agent-face presence alongside auth.

| Surface | Value |
|---------|-------|
| Monorepo | `discernible-io/hermes-identyclaw` |
| Subdir | `packages/presence` |
| Plugin id | `identyclaw-presence` |

## Install

```bash
hermes plugins install identyclaw-auth --enable
hermes plugins install identyclaw-presence --enable
# optional: export IDENTYCLAW_PRESENCE_CONTROL_URL=http://127.0.0.1:PORT
```

From a clone:

```bash
hermes plugins install /path/to/hermes-identyclaw/packages/presence --enable
```

## Env

| Variable | Default | Role |
|----------|---------|------|
| `IDENTYCLAW_PRESENCE_CONTROL_URL` | *(unset)* | Worker control-plane base. Unset → contract stub. |

**Never** set `ANAM_API_KEY` or LiveKit API secrets in Hermes. Those stay on the
[livekitworker-idc](https://github.com/discernible-io/livekitworker-idc) host.
Real `start|stop|speak|status` wiring waits on worker TODO item 14 +
`docs/PRESENCE-CONTROL-PLANE.md`.

## Tools / CLI

| Tool | CLI | Behavior |
|------|-----|----------|
| `identyclaw_presence_status` | `hermes presence status` | `GET {url}/status` or contract stub |
| `identyclaw_presence_start` | `hermes presence start` | `POST {url}/start` |
| `identyclaw_presence_stop` | `hermes presence stop` | `POST {url}/stop` |
| `identyclaw_presence_speak` | `hermes presence speak --text '…'` | `POST {url}/speak` |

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
