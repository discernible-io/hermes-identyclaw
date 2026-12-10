# File-sign plugin status

**v1 complete** (2026-11-28). Signing / verification use published npm packages
`@rodit/sign-file` + `@rodit/verify-signature` (+ `@rodit/verify-hola` /
`@rodit/hola-client`). Host login crypto uses `@rodit/rodit-auth-be`
`login_server`; `session.mjs` is Hermes JWT disk-cache glue only.

Canonical platform backlog (holanonce watermark ops, key@time, LTV): [idclawserver TODO.md](https://github.com/discernible-io/idclawserver) court-ready section.

## Shipped (do not re-open)

- Local hash / sign / verify (`identyclaw_hash_file`, `identyclaw_sign_file`, `identyclaw_verify_file` + CLI + sidecar)
- Timestamp / witness (`identyclaw_fetch_timestamp`, `identyclaw_witness_hash`; sign_file `--claim` / `--use-sign-hash`)
- Holanonce consume (`blockHash`, `noncetsHex`, optional `apiChallenge`); fail-closed without tip unless allow-legacy
- Offline `apiChallenge` + thin HMAC/api-pubkey wire in verify
- Detached JCS package; no private key on API; HOLA wire/checksums untouched
- Unit tests for JCS, round-trip, tamper, apiChallenge, sidecar `hash_file`
- npm `@rodit/sign-file` ^0.1.0 + `@rodit/verify-signature` ^0.2.0 + `@rodit/verify-hola` ^0.1.7 + `@rodit/hola-client` ^0.1.3
- `rodit-auth-be` **^10.1.0**; optional `verify_file --rpc` (no local `vendor/` copies)
- Upstream npm catch-up (2026-12-10): `@rodit/verify-hola` **0.1.9** + `@rodit/verify-signature` **0.3.1**; `verify-hola` no longer nests `rodit-auth-be` 10.0.3 (dedupes to ^10.0.5)

## Later (optional — not blocking “plugin done”)

| Item | Notes |
|------|--------|
| Bump `@rodit/hola-qr` to 0.1.2 | On GitHub `rodit-sdk` main (1522e8f, tightens `normalizeHolaInput` to first-party verify origin) but **not yet on npm** (latest 0.1.1). Pin stays 0.1.1; bump when published |
| Export `./lib/verify-rpc` from `@rodit/verify-signature` | Plugin loads via filesystem beside main today |
| Staging integration vs live watermark + thin HMAC API | Needs ops secret on host |
| Sidecar `/v1/sign_file` + `/v1/verify_file` tests | Need mocked holanonce / credentials |
| Domain-separated signing key enrollment | Custody nicety; v1 reuses Passport/NEAR host-login key |
| Consume key@time / LTV | **Platform** — not this repo |
| License policy for AGPL `@rodit/*` inside Apache-2.0 plugin | Document / dual-license decision |

## Locked model (reference)

Agent signs locally over JCS envelope `identyclaw.filesign.v1`. Holanonce: `HMAC → noncetsHex`; optional `apiChallenge = Ed25519(API_sk, UTF-8 blockHash + LF + timestamp)`. No X.509 / AdES / QES. Full server-side one-call file verify = **non-goal**.
