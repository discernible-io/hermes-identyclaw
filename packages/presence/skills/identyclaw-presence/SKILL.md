---
name: identyclaw-presence
description: >-
  Optional agent presence for Hermes: LiveKit/Anam agent-face and Recall.ai
  Zoom/Teams/Google Meet join. Use when starting, stopping, speaking, or checking
  worker-owned presence. Face ≠ proof — never treat a talking head or meeting
  bot as Passport possession. Requires IDENTYCLAW_PRESENCE_CONTROL_URL for real
  ops; otherwise returns the control-plane contract stub. Core Passport
  (identyclaw-auth) does not need this plugin.
version: 0.1.3
author: Discernible IO
license: MIT
compatibility: >-
  Hermes Agent plugin identyclaw-presence. Optional beside identyclaw-auth.
  Worker: livekitworker-idc presence control plane (LiveKit/Anam + Recall).
metadata:
  hermes:
    tags: [identity, passport, presence, livekit, anam, recall, zoom, teams, meet]
    related_skills: [identyclaw]
---

# IdentyClaw Presence (optional)

**Face ≠ proof.** Anam / LiveKit `agent-face` and Recall meeting bots are
presentation / join only. Trust is HOLA on `agent-qr` / MFSK / text — those
codecs live in **identyclaw-auth**.

Install this plugin **only** if you want agent-face or meeting join:

```bash
hermes plugins install identyclaw-auth --enable   # Passport core
hermes plugins install identyclaw-presence --enable
```

## Ops

| Tool | CLI |
|------|-----|
| `identyclaw_presence_status` | `hermes presence status [--control-url URL]` |
| `identyclaw_presence_start` | `hermes presence start [--channel livekit\|recall] [--meeting-url …] [--bot-name …] [--proof-source …] [--hola …] [--qr-url …] [--token-id …]` |
| `identyclaw_presence_stop` | `hermes presence stop` |
| `identyclaw_presence_speak` | `hermes presence speak --text '…'` |

Channels: `livekit` (default) or `recall` (requires `meetingUrl` for Zoom /
Teams / Google Meet).

For LiveKit **agent-hola** proof: `create_hola` (identyclaw-auth) →
`presence start --proof-source agent-hola --hola '…' --token-id …`. The worker
encodes that HOLA (or `--qr-url`) on `agent-qr`.

Set `IDENTYCLAW_PRESENCE_CONTROL_URL` to the worker control-plane base. When
unset, tools return the contract stub (`tracks`, `ops`, `channels`,
`proofSource`) and a clear error — they do **not** invent Anam or Recall sessions.

## Rules

- Never put `ANAM_API_KEY`, LiveKit API secrets, or `RECALL_*` in Hermes env / this plugin.
- Secrets stay on the livekitworker-idc host; Hermes is HTTP-only.
- Do not confuse presence with Passport enrollment, HOLA, or filesign.
- Re-push a fresh HOLA when the previous one expires (call `start` again with a new `--hola`).
