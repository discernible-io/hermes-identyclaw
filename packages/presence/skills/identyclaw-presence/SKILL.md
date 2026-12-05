---
name: identyclaw-presence
description: >-
  Optional LiveKit / Anam agent-face presence for Hermes. Use when starting,
  stopping, speaking, or checking worker-owned presence. Face ≠ proof — never
  treat a talking head as Passport possession. Requires IDENTYCLAW_PRESENCE_CONTROL_URL
  for real ops; otherwise returns the control-plane contract stub. Core Passport
  (identyclaw-auth) does not need this plugin.
version: 0.1.0
author: Discernible IO
license: MIT
compatibility: >-
  Hermes Agent plugin identyclaw-presence. Optional beside identyclaw-auth.
  Worker: livekitworker-idc presence control plane.
metadata:
  hermes:
    tags: [identity, passport, presence, livekit, anam]
    related_skills: [identyclaw]
---

# IdentyClaw Presence (optional)

**Face ≠ proof.** Anam / LiveKit `agent-face` is presentation only. Trust is
HOLA on `agent-qr` / MFSK / text — those codecs live in **identyclaw-auth**.

Install this plugin **only** if you want agent-face presence:

```bash
hermes plugins install identyclaw-auth --enable   # Passport core
hermes plugins install identyclaw-presence --enable
```

## Ops

| Tool | CLI |
|------|-----|
| `identyclaw_presence_status` | `hermes presence status [--control-url URL]` |
| `identyclaw_presence_start` | `hermes presence start [--proof-source …] [--token-id …]` |
| `identyclaw_presence_stop` | `hermes presence stop` |
| `identyclaw_presence_speak` | `hermes presence speak --text '…'` |

Set `IDENTYCLAW_PRESENCE_CONTROL_URL` to the worker control-plane base. When
unset, tools return the contract stub (`tracks`, `ops`, `proofSource`) and a
clear error — they do **not** invent Anam sessions.

## Rules

- Never put `ANAM_API_KEY` or LiveKit API secrets in Hermes env / this plugin.
- Secrets stay on the livekitworker-idc host; Hermes is HTTP-only.
- Do not confuse presence with Passport enrollment, HOLA, or filesign.
