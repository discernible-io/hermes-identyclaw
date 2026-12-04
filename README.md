# hermes-identyclaw

Passport identity for [Hermes](https://github.com/NousResearch/hermes-agent): one monorepo, multiple catalog entries via `subdir`.

| Package | Catalog name | Role |
|---------|--------------|------|
| [`packages/auth`](packages/auth) | `identyclaw-auth` | NEAR implicit enroll, host/federated API JWT, HOLA, filesign, localhost RODiT sidecar |
| [`packages/webhooks`](packages/webhooks) | `identyclaw-webhooks` | RODiT-signed `/hooks/*` (requires auth sidecar) |
| [`packages/a2a`](packages/a2a) | `identyclaw-a2a` | Passport A2A **beside** core `platforms/a2a` (authn-open / authz-tiered) |
| [`packages/common`](packages/common) | — | Shared `sidecar_client` (vendored into platform packages; not a catalog entry) |

The RODiT controller key **is** the NEAR implicit-account key — one credential for Passport protocols and chain identity.

## Install (Hermes catalog)

```bash
hermes plugins install identyclaw-auth --enable
hermes identyclaw install-deps
hermes identyclaw sidecar start   # IDENTYCLAW_SIDECAR_AUTOSTART defaults off
hermes plugins install identyclaw-webhooks --enable
# optional Passport peer stack:
hermes plugins install identyclaw-a2a --enable
```

From a clone (dev):

```bash
hermes plugins install /path/to/hermes-identyclaw/packages/auth --enable
```

## Passport interface (product surface)

1. **Enroll** — `hermes identyclaw enroll` → NEAR credentials under `$HERMES_HOME/secrets/near-credentials/`
2. **Mint** — human checkout at purchase.identyclaw.com (Passport bound to that account)
3. **Sidecar** — Node RODiT on `127.0.0.1:9910` (bearer token under `secrets/identyclaw/`)
4. **Host / federated API** — `ensure_session` / JWT cache (`IDENTYCLAW_BASE_URL`, allowlist)
5. **HOLA / filesign** — CLI + agent tools (`identyclaw_*`)
6. **Webhooks** — signed `/hooks/wake` + `/hooks/agent`
7. **A2A** — platform `identyclaw_a2a`, tools `identyclaw_a2a_*` (no core override)

### A2A policy (authn ≠ authz)

- **Authentication:** a valid Passport JWT at ingress proves who the peer is — enough to talk.
- **Authorization:** `A2A_PEER_TIERS` (`tokenId:stranger|acquaintance|trusted`). Default for unknown Passports is **stranger** (conversation / discovery / read-only). Elevated methods (cancel, push-config, subscribe) require **trusted**.
- `A2A_TRUSTED_PEERS` is a **deprecated alias** mapping listed ids → `trusted`.

## Versioning

Each package has its own `plugin.yaml` version. Catalog pins the monorepo **git SHA** plus `subdir`.

## Backlog

Open work (including Passport for OpenClaw / Muse / other agents): [`TODO.md`](TODO.md).

## Deprecated standalone repos

These repositories are **archived** — use this monorepo (or the catalog names above):

| Old repo | Replacement |
|----------|-------------|
| [`hermes-identyclaw-auth`](https://github.com/discernible-io/hermes-identyclaw-auth) | `packages/auth` / `identyclaw-auth` |
| [`hermes-identyclaw-webhook`](https://github.com/discernible-io/hermes-identyclaw-webhook) | `packages/webhooks` / `identyclaw-webhooks` |
| [`hermes-identyclaw-a2a`](https://github.com/discernible-io/hermes-identyclaw-a2a) | `packages/a2a` / `identyclaw-a2a` |

Do not pin new installs at the standalone URLs. Historical SHA pins remain readable only.

## License

Apache-2.0 (see per-package `LICENSE`). `@rodit/*` Node dependencies retain their upstream licenses.
