# File-sign plugin status

**v1 complete** (2026-11-28). Signing now lives in in-repo npm package
`@rodit/sign-file` (`sign-file/`, migratable to rodit-sdk). Verification uses
vendored `@rodit/verify-signature` (not yet on npm) + published `@rodit/verify-hola`.
Host login crypto uses `@rodit/rodit-auth-be` `login_server`; `session.mjs` is
Hermes JWT disk-cache glue only.

Canonical platform backlog (holanonce watermark ops, key@time, LTV): [idclawserver TODO.md](https://github.com/discernible-io/idclawserver) court-ready section.

## Shipped (do not re-open)

- Local hash / sign / verify (`identyclaw_hash_file`, `identyclaw_sign_file`, `identyclaw_verify_file` + CLI + sidecar)
- Holanonce consume (`blockHash`, `noncetsHex`, optional `apiChallenge`); fail-closed without tip unless allow-legacy
- Offline `apiChallenge` + thin HMAC/api-pubkey wire in verify
- Detached JCS package; no private key on API; HOLA wire/checksums untouched
- Unit tests for JCS, round-trip, tamper, apiChallenge, sidecar `hash_file`
- `@rodit/sign-file` package (file: dep) + `@rodit/verify-signature` / `@rodit/verify-hola` wiring
- `rodit-auth-be` **^10.0.4**; optional `verify_file --rpc`

## Later (optional — not blocking “plugin done”)

| Item | Notes |
|------|--------|
| Publish `@rodit/verify-signature` to npm; drop vendor copy | Currently `file:./vendor/verify-signature` |
| Move `sign-file/` into rodit-sdk monorepo | Directory already npm-shaped (AGPL-3.0-only) |
| Staging integration vs live watermark + thin HMAC API | Needs ops secret on host |
| Sidecar `/v1/sign_file` + `/v1/verify_file` tests | Need mocked holanonce / credentials |
| Domain-separated signing key enrollment | Custody nicety; v1 reuses Passport/NEAR host-login key |
| Consume key@time / LTV | **Platform** — not this repo |
| License policy for AGPL `@rodit/*` inside Apache-2.0 plugin | Document / dual-license decision |

## Locked model (reference)

Agent signs locally over JCS envelope `identyclaw.filesign.v1`. Holanonce: `HMAC → noncetsHex`; optional `apiChallenge = Ed25519(API_sk, UTF-8 blockHash + LF + timestamp)`. No X.509 / AdES / QES. Full server-side one-call file verify = **non-goal**.
