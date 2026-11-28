# File-sign plugin status

**v1 is complete** (2026-11-28). `identyclaw.filesign.v1` ships in `src/lib/file-sign.mjs` + JCS, tools/CLI/sidecar, docs, and unit tests. `verify_file` fetches `GET /api/filesign/api-pubkey` and falls back to `POST /api/filesign/check-hmac`. MCP filesign action tools were **deliberately dropped** (HTTP + docs only).

Canonical platform backlog (holanonce watermark ops, key@time, LTV): [idclawserver TODO.md](https://github.com/discernible-io/idclawserver) court-ready section. Auditor CLI without a Passport: [`@rodit/verify-signature`](https://github.com/discernible-io/rodit-sdk/tree/main/verify-signature).

## Shipped (do not re-open)

- Local hash / sign / verify (`identyclaw_hash_file`, `identyclaw_sign_file`, `identyclaw_verify_file` + CLI + sidecar)
- Holanonce consume (`blockHash`, `noncetsHex`, optional `apiChallenge`); fail-closed without tip unless allow-legacy
- Offline `apiChallenge` + thin HMAC/api-pubkey wire in `verifyFile`
- Detached JCS package; no private key on API; HOLA wire/checksums untouched
- Unit tests for JCS, round-trip, tamper, apiChallenge, sidecar `hash_file`

## Later (optional — not blocking “plugin done”)

| Item | Notes |
|------|--------|
| Optional NEAR `get-block(blockHash)` + skew on verify | Tip binding; auditors can use `@rodit/verify-signature --rpc` today |
| Staging integration vs live watermark + thin HMAC API | Needs ops secret on host |
| Sidecar `/v1/sign_file` + `/v1/verify_file` tests | Need mocked holanonce / credentials |
| Domain-separated signing key enrollment | Custody nicety; v1 reuses Passport/NEAR host-login key |
| Consume key@time / LTV | **Platform** — not this repo |

## Locked model (reference)

Agent signs locally over JCS envelope `identyclaw.filesign.v1`. Holanonce: `HMAC → noncetsHex`; optional `apiChallenge = Ed25519(API_sk, UTF-8 blockHash + LF + timestamp)`. No X.509 / AdES / QES. Full server-side one-call file verify = **non-goal**.
