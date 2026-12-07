# hermes-identyclaw TODO

**Last reviewed:** 2026-12-07  
**Scope:** Passport plugins for Hermes (this monorepo) and the **cross-runtime** plan so other agents (OpenClaw, Muse, …) use the same IdentyClaw Passport contracts.

Hermes package detail (filesign): [`packages/auth/TODO.md`](packages/auth/TODO.md).

---

## Nous catalog review response (2026-12-07)

Upstream: [hermes-agent#164051](https://github.com/NousResearch/hermes-agent/pull/164051) (auth+webhooks+presence) · [hermes-agent#164052](https://github.com/NousResearch/hermes-agent/pull/164052) (A2A). Both `CHANGES_REQUESTED` (teknium1). Reviewed pins were older (`049ae1ec` / `06b38bc1`); `main` is ahead but hygiene gaps remain.

### Policy we keep

- **Authn-open / authz-tiered stays.** Valid Passport JWT admits conversation; elevated methods stay tier-gated. Do **not** flip to fail-closed stranger ingress (that contradicts the Passport peer contract).
- Harden instead: peer-scope stranger `tasks/get`/`list`, refuse redirects / non-loopback sidecar unless opted in, tighten disclosures (bind default, toolset/approvals on stranger turns).
- Optional later: explicit opt-in flag if Nous still requires a Hermes-shaped shipping default — not the first cut.

### Packaging

- Accept consolidation: **one platform catalog entry** that registers webhooks + A2A (auth stays separate). Close #164052 after re-pin on #164051.
- Prefer keeping `packages/a2a` source for tests, registering both platforms from the webhooks plugin package (or merge tree if sparse-checkout forces it).

### Fix order (implement → bump versions → re-pin #164051 → close #164052)

| # | Status | Work | Package |
|---|--------|------|---------|
| **R1** | Done | Stop rewriting Hermes `.env` / `config.yaml` in setup scripts; print `hermes config set` / `hermes plugins enable` (or call those CLIs). Keep NEAR path in `plugin-state.json`. | auth scripts |
| **R2** | Done | Finish multi-profile NEAR hygiene: no process `os.environ["NEAR_CREDENTIALS_FILE_PATH"]` from `ensure_enrolled` (only `_child_env` / explicit CLI enroll). | auth |
| **R3** | Done | Allowlist `base` on `verify_hola` / `verify_file` (CLI + tools) via `assertAllowedApiBaseUrl`, or drop `base` from agent schemas. | auth |
| **R4** | Done | Read `IDENTYCLAW_SIDECAR_TOKEN` (+ host/port) through `agent.secret_scope.get_secret`, then token-file fallback. Fix once in `packages/common/sidecar_client.py` + `sync-common.sh`. | common → webhooks/a2a + auth bridge |
| **R5** | Done | Sidecar HTTP: refuse redirects; refuse non-loopback `IDENTYCLAW_AUTH_HOST` unless operator opts in. | common |
| **R6** | Done | Webhooks: prefer `config.extra` host/port over env; limit `hook_path` to `hooks/wake` \| `hooks/agent`. | webhooks |
| **R7** | Done | A2A: peer-scope stranger `tasks/get`/`list`; wire `promote_peer` from HOLA verify when A2A module loaded. | a2a |
| **R8** | Done | Consolidation: register A2A from the webhooks platform package; single catalog entry; update disclosures + README install path. | webhooks/a2a |
| **R9** | Open | Recommended: drop `npm install` fallback (lockfile-only `npm ci`); fix any remaining autostart-default docs drift. | auth |
| **R10** | In progress | Re-pin #164051 (auth + consolidated platform + presence); comment delta SHAs; close #164052. | catalog |

### Out of scope for this pass

- Cross-runtime OpenClaw/Muse work (below).
- Changing Passport mint / purchase flow.
- Auto-fail-closed conversation gate.

---

## Shipped on Hermes (this host)

| Item | Notes |
|------|--------|
| Monorepo `packages/{auth,presence,webhooks,a2a,common}` | Catalog subdir pins; standalone repos archived/deprecated |
| Auth **0.4.7** — presence surface removed (QR/MFSK stay) | Install `identyclaw-auth` alone → no `presence_*` tools |
| Presence **0.1.1** — `identyclaw-presence` | Thin HTTP client; channels `livekit` + `recall`; `optional_env` = `IDENTYCLAW_PRESENCE_CONTROL_URL` only |
| Auth **0.4.1** — `fetch_timestamp` / `witness_hash` / sign-hash claims | API holanonce + `POST /api/filesign/sign-hash` |
| A2A authn-open / authz-tiered | Default stranger; `A2A_PEER_TIERS`; `A2A_TRUSTED_PEERS` → trusted alias |
| dedalo43 agents upgraded | `hermes` (Mateo) + `hermes-cornelius` on monorepo plugins + sidecars |

---


## Ops notes (this host)

| Item | Status |
|------|--------|
| Sidecar token quoting | `.env` `IDENTYCLAW_SIDECAR_TOKEN="…"` must not be copied **with quotes** into `secrets/identyclaw/sidecar-token`. Loaders now strip quotes (auth ≥ this commit). |
| Same-host hairpin | Containers need `cornelius.dihola.io` / `mateovidal.dihola.io` → host gateway for TLS-valid peer login; public DNS to the WAN IP fails from inside the pod. `/etc/hosts` edits are ephemeral across recreate. |
| Same-host webhooks | Hairpin makes the peer URL resolve private → RODiT `WEBHOOK_URL_BLOCKED` (SSRF guard). Use a non-hairpin path or external peer for webhook E2E. |
| Presence package split | **Done (Hermes side).** Tools live in `packages/presence` (`identyclaw-presence`). Auth no longer registers presence. |
| Presence tools → worker | **Partial.** Hermes client + contract stub shipped (`channels`: livekit + recall); real control-plane HTTP waits on livekitworker-idc [`TODO.md` item 14](../livekitworker-idc/TODO.md#agent-owned-livekit-presence) + [`docs/PRESENCE-CONTROL-PLANE.md`](../livekitworker-idc/docs/PRESENCE-CONTROL-PLANE.md). Secrets (`ANAM_*` / LiveKit / `RECALL_*`) stay on the worker host — never in Hermes auth or presence. |

## Open — Passport for other agents (cross-runtime)

**Goal:** Passport as a shared identity layer; frameworks get thin adapters. Do not reimplement RODiT per runtime. MCP stays optional docs/verify — not the signing path.

### Invariant (every agent must speak)

1. Enroll NEAR implicit key → mint at purchase.identyclaw.com  
2. Prove possession → home/federated login → host JWT  
3. HOLA + filesign (holanonce / sign-hash / witness)  
4. Peer ingress — signed webhooks + A2A **authn-open / authz-tiered**  
5. Keys on host; API never sees private keys or file bytes  

### Architecture

| Layer | What |
|-------|------|
| Kernel | RODiT login, JWT validate, HOLA, filesign, peer tier policy (`@rodit/*` + shared Node) |
| Sidecar / SDK | Localhost HTTP or library wrapping the kernel |
| Framework adapter | Tools, CLI, config, A2A hooks (Hermes / OpenClaw / Muse / …) |
| Deploy template | Podman, secrets, TLS (`hermes-agents`, `openclaw-agents`, …) |

| # | Status | Work |
|---|--------|------|
| **1** | Open | **Freeze Passport interface** — document + contract-test OpenAPI (login, holanonce, sign-hash) as the shared surface (Hermes README list is the draft) |
| **2** | Open | **Extract shared kernel** from Hermes `packages/auth` sidecar + OpenClaw auth modules (deferred §6d); one version both pin — stop duplicating RODiT clients |
| **3** | Open | **OpenClaw parity** — align A2A with Hermes authn-open / authz-tiered; filesign/witness tools; pin kernel |
| **4** | Open | **Interop demo** — Hermes ↔ OpenClaw (HOLA + A2A stranger→trusted) with same Passport `tokenId` |
| **5** | Open | **Muse path** — Passport on OpenClaw/Hermes **host** (sidecar + tools); Muse Code as brain only. Optional local MCP/HTTP for verify/login if Muse session needs it; no keys in Muse VM. Do not wait on Meta to embed RODiT |
| **6** | Open | **Other agents** (ACP, Claude Code, custom) — footprint ladder: sidecar+CLI → skill → native plugin → MCP docs/verify only |
| **7** | Open | **Install playbooks** per runtime (same upgrade prompt pattern as Hermes monorepo cutover) |

### What not to do

- Reimplement RODiT per framework  
- Make MCP the identity plane  
- Require a pre-populated peer allowlist for conversation (authn-open); allowlists only for outbound named peers and trusted elevated methods  

### Suggested order

1 → 2 → 3 → 4, then 5/6/7 as needed.
