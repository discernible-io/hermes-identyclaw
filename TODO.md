# TODO: Deterministic File Hashing & Digital Signing

Track outstanding work to make this plugin compliant with **Specification: Deterministic File Hashing and Digital Signing for Agents v1.0**, refined by the identity / custody / format / watermark / verification layers below.

**Current state (2026-11-28):** Plugin **v1 shipped** — `identyclaw.filesign.v1` in `src/lib/file-sign.mjs` + JCS (`src/lib/jcs.mjs`) + tools/CLI/sidecar/docs/tests. Holanonce client preserves optional `blockHash` / `apiChallenge` per `api-docs/target-swagger.json`.

**Still open (mostly platform / API):**

| Owner | Item |
|-------|------|
| API | Thin `POST /api/filesign/check-hmac` + `GET /api/filesign/api-pubkey` (full one-call verify is a **non-goal**) | **Done** |
| API | HOLA verify dual-run when client supplies `blockHash` | **Done** (`dual` / `require`) |
| Plugin | Wire `check-hmac` / fetch `api-pubkey` in `verifyFile` | **Done** |
| MCP | Filesign action tools (`check_hmac` / full verify) | **Dropped** — HTTP + docs resource only |
| API | Key@time resolution for `keyRef` / Passport (consume mint / `rodit_transfer`) |
| API | LTV / append-only evidence store |
| Plugin (later) | Domain-separated signing key enrollment + tests |
| Plugin (later) | Optional NEAR `get-block(blockHash)` + skew on verify |
| Plugin (later) | Staging integration test vs live watermark + thin HMAC API |

Reuse Passport/NEAR key loading — do **not** reuse HOLA checksums or the HOLA wire format for file attestation.

---

**Signing model (normative for this plugin):**

- The **agent signs locally** where the key lives. The API **never** brokers private material or produces the file content signature.
- Before signing, procure challenge material from shared `GET /api/holanonce16ts` (no addressee): **`timestamp`** + **`noncetsHex`** (required, HOLA-compatible), plus **optional** **`blockHash`** and **`apiChallenge`** (no `blockHeight`).
- **Hybrid (locked):** keep **HMAC → `noncetsHex`** for HOLA compatibility; add **optional Ed25519 `apiChallenge`** on file-sign envelopes for **verify-without-API** (NEAR + API pubkey). Not recipient-bound; **addressee is agent-side.**
- **HMAC mint (platform):** `noncetsHex = hex32(HMAC-SHA256(K_api, blockHash ‖ actual_timestamp)[0:16])`. Plugin never sees `K_api`.
- **`apiChallenge` (platform, optional):** `Ed25519_Sign(API_Passport_sk, UTF-8(blockHash + LF + timestamp))` base64url — verify with API Passport pubkey; no `K_api`. (Wire per target swagger.)
- Agent signs a **canonical JCS envelope** over `contentHash` + holanonce fields + `roditId`/`keyRef` + addressee + profile — **not** the content hash alone.
- Detached package; original file unmodified.
- Refuse sign when holanonce omits `blockHash` unless `--allow-legacy` / `IDENTYCLAW_FILESIGN_ALLOW_LEGACY`.

**Normative defaults (locked):**

- Content mode: `raw` when the agent hashes a file (`jcs` \| `prehash` explicit)
- Hash: SHA-256 (`hashAlg` recorded)
- Envelope: **JCS-JSON** under profile `identyclaw.filesign.v1` (CBOR/COSE deferred)
- Canonicalization: **reject non-canonical JSON content under `jcs`**; never normalize-then-sign quietly
- Signature: detached Ed25519 (`agentSig` + `publicKey` base64url)

**Reference flow:**

```
ensure_session → GET /api/holanonce16ts
       → timestamp, blockHash, noncetsHex [, apiChallenge]
       ↓
contentHash = agent SHA-256(file)  OR  user-supplied hash (mode: prehash)
       ↓
build envelope {
  profile, roditId/keyRef, addressee (agent-chosen),
  timestamp, blockHash, noncetsHex, apiChallenge?,
  hashAlg, hash, mode, …
}  — JCS canonical
       ↓
agentSig = Ed25519_Sign(agent_sk, canonical(envelope)) → detached package
       ↓
verify: local contentHash + agentSig
        + apiChallenge via API pubkey (GET /api/filesign/api-pubkey)
        + else HMAC via POST /api/filesign/check-hmac
        + optional NEAR get-block(blockHash) / skew (TBD) + key@time (platform)
       ↓
human-readable verification report
```

---

## How the six evidence layers affect *this* plugin

| Layer | Plugin status | Summary |
|-------|---------------|---------|
| **1. Identity (“who”)** | **Partial — done locally** | Embeds `roditId` + `keyRef=rodit:<tokenId>` + watermark. Key@time timeline APIs remain **platform**. |
| **2. Key custody (“only they”)** | **Done for v1** | In-agent sign; same Passport/NEAR key as host-login; `soleControl` when local creds; no private key on API wire. Distinct signing-key enrollment **deferred**. |
| **3. Signing format (“what”)** | **Done** | Full JCS envelope; reject non-canonical `jcs` content; agent signs envelope. |
| **4. Timestamp & provenance (“when”)** | **Consume API** | Carries `blockHash` + `timestamp` + `noncetsHex` + optional `apiChallenge`. No mintcontract writes. |
| **5. Evidence & audit (“court”)** | **Package ready; LTV platform** | Detached package republishable; LTV store out of repo. |
| **6. Verification surface** | **Done for v1** | Local + offline `apiChallenge` + human report; thin HMAC via `check-hmac`. Full API one-call / MCP filesign tools **dropped**. |

Items marked platform-only stay as **API dependency / out-of-repo** checkboxes so the plugin does not pretend to implement chain or LTV storage.

---

## 0. Design decisions (locked)

### Locked (2026-11-28) — hybrid challenge

| Decision | Choice |
| --- | --- |
| HOLA compatibility | `noncetsHex` stays **32 uppercase hex / 16 bytes** |
| HMAC | `hex32(HMAC-SHA256(K_api, blockHash ‖ actual_timestamp)[0:16])` |
| New holanonce fields | **Optional only:** `blockHash`, `apiChallenge` — **not** `blockHeight` |
| Tip | `blockHash` (NEAR base58) used in HMAC/`apiChallenge`; carry in file-sign envelope; no search-from-timestamp |
| Optional file-sign | **`apiChallenge`** = Ed25519 over UTF-8 `blockHash + LF + timestamp` by API Passport — verify-without-API |
| Actual time | JSON `timestamp` at request; embed verbatim; ≠ block header time |
| mintcontract | **No** extra writes |
| Addressee | Agent-side only |
| Endpoint | Shared `GET /api/holanonce16ts` |
| Secrets | `K_api` for HMAC only; API Passport sk for optional `apiChallenge`; plugin sees neither private key |
| Profile | `identyclaw.filesign.v1` |
| Container | JCS-JSON (`src/lib/jcs.mjs`); CBOR/COSE deferred |
| Keys (v1) | Same NEAR/Passport key as host-login/HOLA; `keyRef` = `rodit:<tokenId>` |
| Missing watermark | Fail closed unless `--allow-legacy` / `IDENTYCLAW_FILESIGN_ALLOW_LEGACY` |
| **Standards posture** | **No X.509 / AdES pivot.** Passport-native profile; not CAdES/XAdES/PAdES/JAdES. Map to eIDAS Art. 26 / ESIGN *properties* in claims matrix; no QES claim. LTV may borrow B-LT/B-LTA structure **minus CA** later. |

### Envelope & profile — done

- [x] Profile id `identyclaw.filesign.v1`; unknown → reject
- [x] Fields: `profile`, `roditId`/`keyRef`, `addressee`, `timestamp`, `blockHash?`, `noncetsHex`, `apiChallenge?`, `hashAlg`, `hash`, `mode`, optional `filename`/`mediaType`/`soleControl`
- [x] AgentSig covers full canonical envelope
- [x] JCS primary; `jcs` content mode rejects non-canonical input
- [x] User hash: lowercase hex SHA-256 + `mode: prehash`

### Keys & identity — v1 done; richer “who” open

- [x] v1: reuse Passport/NEAR key; `keyRef = rodit:<tokenId>`; optional `soleControl`
- [ ] Distinct domain-separated signing key enrollment (preferred by custody layer; deferred)
- [ ] Consume key@time / timeline API when platform exposes it

### API contracts

- [x] Holanonce shape in target swagger + plugin client preserves fields
- [x] `apiChallenge` wire = UTF-8 `blockHash + LF + timestamp`
- [x] Stream-hash locally; never upload file bytes for sign; fail closed on profile/mode
- [x] HOLA verify dual-run when client supplies `blockHash` (API)
- [x] Thin HMAC + api-pubkey HTTP helpers (API); full one-call file verify **dropped**
- [x] MCP filesign action tools **dropped** (docs resource only)

---

## 1. Remote API endpoints (platform)

Plugin calls via host-login JWT.

**API must not:** receive private keys, compute the agent’s file signature, or require file upload for sign.

### 1.1 Holanonce hybrid challenge

- [x] `GET /api/holanonce16ts` evolved (Bearer JWT; no addressee) — `api-docs/target-swagger.json`; plugin consumes via `fetchHolanonce` / `getNonce`
- [x] File-sign uses same holanonce; no parallel nonce API
- [x] Dual-run HOLA verify when client supplies `blockHash` (`HOLA_NONCE_HMAC_VERIFY_MODE`)

### 1.2 Offline / thin-API verification (relying party)

- [x] Plugin offline path: content hash + agentSig + optional `apiChallenge` with `--api-pubkey` / fetched pubkey
- [x] Machine + human report (plugin-local)
- [x] Thin `POST /api/filesign/check-hmac` + `GET /api/filesign/api-pubkey` (plugin wires both)
- [x] Full server-side one-call file-sign verify — **dropped / non-goal** (client does hash, agentSig, who, tip)
- [x] MCP action tools for filesign — **dropped** (use HTTP + `doc:reference:filesign-verification`)

### 1.3 Key timeline / identity (platform; plugin consumes)

- [ ] Resolve `keyRef` / Passport → public key **as of** a given timestamp (mint + `rodit_transfer` / indexer — no new mintcontract write for “when”)
- [ ] On-chain key registration & non-reversible retirement — optional later; out of this repo

### 1.4 Audit / LTV store (platform; out of plugin)

- [ ] Append-only / hash-chained evidence store (eIDAS-LTV-like minus CA)
- [ ] Publishable-after-the-fact transcripts

### 1.5 Client integration (this plugin) — done

- [x] `fetchHolanonce` → `{ timestamp, blockHash, noncetsHex, apiChallenge? }`
- [x] `sign_file` / `verify_file` / fail-closed (unless allow-legacy)

---

## 2. Core crypto library — done

`src/lib/file-sign.mjs` + `src/lib/jcs.mjs`. HOLA `sign.js` / `checksum.js` untouched.

- [x] Stream SHA-256; modes `raw` \| `jcs` \| `prehash`
- [x] Envelope build + JCS + local Ed25519; detached package
- [x] Local verify + offline `apiChallenge`; human report
- [x] Custody: never send private key; load NEAR key from credentials only
- [x] Wire thin HMAC / api-pubkey path (`verifyFile` + baseUrl)
- [ ] Optional NEAR get-block(`blockHash`) + skew on verify

---

## 3. Plugin surface — done

Registration: `schemas.py` → `tools.py` → `cli.py` → `plugin.yaml` → `bin/idcp.mjs` → `__init__.py`.

- [x] Tools: `identyclaw_hash_file`, `identyclaw_sign_file`, `identyclaw_verify_file`
- [x] CLI: `hash_file` / `sign_file` / `verify_file` (+ `--allow-legacy`, `--api-pubkey`, `--out`)
- [x] Sidecar: `POST /v1/hash_file`, `/v1/sign_file`, `/v1/verify_file`

---

## 4. Compliance checklist

- [x] Spec §4 signing order + live-presence watermark in envelope
- [x] In-agent sign only; API never signs files
- [x] Every package: `profile`, `mode`, `hashAlg`, `keyRef`/`roditId`, addressee, `timestamp`, `blockHash?`, `noncetsHex` [, `apiChallenge`]
- [x] Default content mode `raw`; unknown profile/mode → fail
- [x] Detached; file bytes never rewritten by signing
- [x] No silent canonicalization / mode fallback
- [x] User-supplied hash path explicit (`prehash`)
- [x] Spec §5 verify path for v1: local crypto + apiChallenge and/or thin HMAC (key@time deferred)

---

## 5. Tests

- [x] Fixtures: binary / empty / CRLF vs LF; jcs reject/accept; unknown mode
- [x] Round-trip sign/verify with mocked watermark + local key
- [x] Tamper file / roditId / unknown profile → reject
- [x] Offline `apiChallenge` + mocked API pubkey
- [x] Verify human report fields
- [x] Sidecar `/v1/hash_file`
- [ ] Domain-separated key test (when split adopted)
- [ ] Integration vs staging watermark + thin HMAC / api-pubkey when live
- [ ] Sidecar `/v1/sign_file` + `/v1/verify_file` (need mocked holanonce / credentials)

---

## 6. Docs & skill — done

- [x] README: hybrid HMAC + optional `apiChallenge`; local sign; allow-legacy note
- [x] Skill: never invent challenges; trust split; addressee ≠ challenge; custody; re-hash after transfer
- [x] Human-readable verify report for auditors

---

## 7. Remaining implementation order

1. ~~API thin `check-hmac` + `api-pubkey`; plugin wire; HOLA dual-run~~ **done**  
2. **Ops:** real `HOLA_NONCE_WATERMARK_SECRET` on staging/prod  
3. **API / plugin:** key@time via existing mint / `rodit_transfer` (plugin consumes)  
4. **Plugin:** optional NEAR `get-block` + skew; staging integration tests  
5. **Later:** domain-separated signing key; LTV store (external) — not MCP filesign tools

---

## Reference modules (extension points)

| Area | Path |
|------|------|
| Tool registration | `plugin.yaml`, `__init__.py`, `tools.py`, `schemas.py`, `cli.py` |
| Node bridge / idcp | `node_bridge.py`, `bin/idcp.mjs` |
| Session / API calls | `src/lib/session.mjs`, `src/lib/hola.mjs` |
| File-sign (hash / envelope / verify) | `src/lib/file-sign.mjs`, `src/lib/jcs.mjs` |
| File-sign tests | `test/file-sign.test.mjs` |
| Target API contract | `api-docs/target-swagger.json` (`GET /api/holanonce16ts`) |
| HOLA nonce (preserve watermark fields) | `vendor/hola-client/lib/nonce-api.js`, `create-hola.js` |
| Sidecar HTTP | `src/server.mjs`, `bin/sidecar.mjs` |
| NEAR key load | `vendor/hola-client/lib/near-key.js` |
| HOLA-only sign | `vendor/hola-client/lib/sign.js` — **do not extend for files** |
| Skill / README | `skills/identyclaw/SKILL.md`, `README.md` |
