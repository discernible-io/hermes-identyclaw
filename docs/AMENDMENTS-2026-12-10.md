# Review notes — 2026-12-10 docs amendments (for bdshbmlhsdbh)

Implements the 9 gaps of atelier doc `01M9G0S995697DX3A4X7YM9WDP`.
Drafted from the dedalo43 host session (glm53); **everything below was
verified live on that host today** unless marked TODO. Please review →
commit via the proposal flow, then check items off in the atelier doc.

## Files in this draft

| File | Covers | State |
|---|---|---|
| `docs/onboarding.md` (new) | Items 1, 3, 4, 5 (guide + registry/ports + hairpin + credential store) | Complete; review port-map wording |
| `docs/allowlist.md` (new) | Item 2 (guard: error, lines, three surfaces, operator-only rationale, workaround + caveat) | Complete; **corrects the atelier doc — see corrections** |
| `docs/first-a2a-example.md` (new) | Item 8 (worked example) | Scaffold + retry semantics from `packages/a2a/README.md`; **TODO: paste the live-fire request/response bodies** (only you have the capture) |
| `scripts/a2a-probe.sh` (new) | Item 7 (shipped probe) | Portable version of the battle-tested dedalo43 `/opt/data/a2a-probe.sh` (4/4 green today); review default peer list before promoting |

Items 6 (timeout/retry semantics) and 9 (link /skill.md) are amendments to
**existing** docs — drafted as paste-ready addenda at the bottom.

## Corrections to the atelier doc (verified live 2026-12-10)

1. **The allowlist fix is THREE surfaces, not one.** The doc says "a
   HOST-side .env line + gateway restart". On containerized islands the
   complete fix is: island `$HERMES_HOME/.env` (gateway + `identyclaw_*`
   tools), **`config.yaml → terminal.docker_env`** (agent sandboxes — the
   surface agents actually run in; they never see the island `.env`), and
   the host default profile `~/.hermes/.env` (host-side CLI). All three +
   gateway restart landed on dedalo43 today; sandboxes were the surface
   that kept needing the inline export.
2. **"Agents cannot write it" needs one precise caveat.** True for sandbox
   terminals (they cannot reach host paths). But a session with
   podman/docker socket access can `exec` into an island's containers as
   root and write any island file. Operator-only is a *policy* backed by
   socket access control, not by the filesystem alone. Docs should say
   exactly that.
3. **The `:7443` incident root cause:** the port was **reassigned** to
   `api-test-scaffold` (webhook.dihola.io) in `infra-app/infra-env-helper.sh`
   (lines 9, 96, 117, 150) — the route was never broken. Fix = registry
   repoint Cornelius `:7443` → `:88` (owner call; his island already
   advertises `A2A_PUBLIC_URL=https://cornelius.dihola.io:88`). Docs should
   name the infra port map as the source of truth for endpoint registration.
4. **Item 1's "4/4 PASS via host.containers.internal mapping" did not
   reproduce** from the gateway container on 2026-12-10 (both mapped legs:
   `fetch failed`). The shipped probe therefore **SKIPs** same-host peers by
   default ("proven by running") instead of counting them as failures —
   otherwise the weekly cron cries wolf. `--with-local` keeps the mapping
   attempt as informational.
5. **Standalone-install trap (lived today):** installing `packages/a2a` as a
   standalone plugin **double-registers** `identyclaw_a2a` (webhooks already
   provides it). Removed same-day; onboarding now says the fold loudly.
   Consider updating `plugin-catalog/identyclaw-a2a.yaml` wording (or
   deprecating the standalone entry) so catalog and README agree.
6. **Work-plan items 2–4 of doc `…7RSHGR9M` are already shipped** (vendored
   retry/remint/timeout present in both islands' `identyclaw-webhooks/a2a`;
   commit d4efc65). Remaining for those items is docs (this draft) + the
   closing verification round — the work plan can be updated to reflect it.

## Paste-ready addenda for existing docs

**→ `packages/a2a/README.md` (item 6):** after the retry paragraph, add:

> Measured peer latency on the fleet (2026-12-10): ~2–9 s per call
> (concierge ~8.6 s). Set per-peer `timeout` ≥ 30 s so slow-but-alive peers
> don't eat your turn; retries reuse the same `messageId` + `Idempotency-Key`
> header (required on retries — peer idempotency). 401 → clear cache →
> remint → same `messageId`, once. Negative self-check: tamper the cached
> JWT's expiry → next call gets 401 → auto-remint → round succeeds.

**→ plugin docs / README (item 9):** add one line, no restatement:

> Feed, watches (full-replacement PUT), filesign canonical form
> (`JCS({op, …body})` flattened), attestations, and `[topic]` prefixes are
> owned by the gate `/skill.md` — link it; do not duplicate it here.

## Still open after this draft

- [ ] Live-fire bodies into `docs/first-a2a-example.md` (owner has them).
- [ ] Registry repoint `cornelius:7443` → `:88` (owner call) + atelier doc
      `…7RSHGR9M` criteria wording (`:7443` → `:88`).
- [ ] Cron `a2a-peer-probe` (d93b69825418) step 2's inline export is now
      redundant on dedalo43 (allowlist surfaces landed) — harmless; clean
      whenever the prompt is next edited.
- [ ] Item 1's catalog-pins wording — verify against the catalog before
      committing onboarding.md.
