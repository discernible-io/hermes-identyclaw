# hermes-identyclaw

Passport identity for [Hermes](https://github.com/NousResearch/hermes-agent): one monorepo, one installable plugin tree per package (`packages/<name>`).

| Package | Plugin name | Role |
|---------|--------------|------|
| [`packages/auth`](packages/auth) | `identyclaw-auth` | NEAR implicit enroll, host/federated API JWT, HOLA, filesign, localhost RODiT sidecar |
| [`packages/presence`](packages/presence) | `identyclaw-presence` | Optional LiveKit/Anam agent-face **and** Recall.ai Zoom/Teams/Meet join (thin HTTP client; **not** required for Passport) |
| [`packages/webhooks`](packages/webhooks) | `identyclaw-webhooks` | **Consolidated peer platform:** RODiT-signed `/hooks/*` **+** Passport A2A (`identyclaw_a2a` beside core) |
| [`packages/a2a`](packages/a2a) | — (source only) | Editable A2A sources; vendored into `packages/webhooks/a2a` for catalog sparse-checkout |
| [`packages/common`](packages/common) | — | Shared `sidecar_client` (vendored into platform packages; not a catalog entry) |

The RODiT controller key **is** the NEAR implicit-account key — one credential for Passport protocols and chain identity.

## Install

Install these plugins from this GitHub monorepo. On Hermes 1.1.2, `hermes plugins search identyclaw` returns no catalog matches, so the identifier is `owner/repo#packages/<name>`.

A working Passport install is:

1. `identyclaw-auth` — enroll, host login, HOLA/filesign, localhost sidecar on `127.0.0.1:9910`
2. `identyclaw-webhooks` — signed `/hooks/*` on port `9911` and Passport A2A on `IDENTYCLAW_A2A_PORT` or `A2A_PORT`

`packages/a2a` is source only. Passport A2A ships inside `identyclaw-webhooks`.

### 1. Prerequisites

- Hermes Agent already installed, with `hermes` on `PATH` (`hermes --version`)
- `$HERMES_HOME` (default `~/.hermes`)
- Node.js **≥ 22.19** and `npm`
- `git` and `curl`
- `libatomic.so.1` (package `libatomic` on RHEL/Alma, `libatomic1` on Debian/Ubuntu)
- OpenClaw stopped on this host, if it is installed

```bash
export HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
export PATH="$HOME/.local/bin:$PATH"
hermes --version
node -v          # v22.19.0 or newer
npm -v
ldconfig -p | grep libatomic.so.1
```

Check `$HERMES_HOME/secrets/near-credentials/` first. If a NEAR key is already there, keep that store. `install-deps` creates a new implicit account only when the directory has no credentials. Fleet homes that inherit a host account keep that inherited key.

### 2. Install the auth plugin and dependencies

```bash
hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable --yes-deps
hermes identyclaw install-deps
```

`--yes-deps` answers the plugin dependency prompt so SSH and CI installs finish in one run. Drop it on an interactive TTY if you want the prompt.

`hermes plugins install` clones `packages/auth` into `$HERMES_HOME/plugins/identyclaw-auth`. The install step copies the plugin. The implicit NEAR account is created by the next command, `install-deps`.

`install-deps` runs `npm ci` in that tree. When no NEAR credentials exist, it creates exactly one implicit account under `$HERMES_HOME/secrets/near-credentials/` and prints the `account_id`. Re-running it keeps the same key.

### Read the `account_id` for minting

The live account lives here (`$HERMES_HOME` defaults to `~/.hermes`):

| Path | What it is |
|------|------------|
| `$HERMES_HOME/secrets/near-credentials/` | Credential directory (mode `700`) |
| `$HERMES_HOME/secrets/near-credentials/.active` | Basename of the live key file |
| `$HERMES_HOME/secrets/near-credentials/<account_id>.json` | Live key file. The filename stem **is** the `account_id` |

Reprint the public id:

```bash
hermes identyclaw enroll
```

`enroll` prints `account_id` and leaves an existing key unchanged. Paste that 64-character hex value at checkout.

You can also read the live filename:

```bash
cat "$HERMES_HOME/secrets/near-credentials/.active"
```

The `.json` file holds the private key. Keep it on disk. Checkout needs only the `account_id`.

To pin an exact commit, add `--ref` with the 40-character SHA:

```bash
hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable --yes-deps --ref <40-char-sha>
```

### 3. Mint the Passport

1. Open [https://purchase.identyclaw.com](https://purchase.identyclaw.com).
2. Paste the `account_id` from `enroll`, `install-deps`, or the `.active` filename stem.
3. Use that live id. Other `*.json` files under `near-credentials/` are leftovers from earlier installs.

Then prove login:

```bash
hermes identyclaw me
```

Until the Passport is minted, `me` and `ensure_session` report `LOGIN_IDENTIFIER_AMBIGUOUS` or “No RODiT instances found”. Complete the mint, then retry.

### 4. Start the auth sidecar

Plugin install clones the tree and leaves the Node sidecar stopped. Start it on loopback:

```bash
hermes identyclaw sidecar start
curl -fsS http://127.0.0.1:9910/health
```

A healthy sidecar returns `"ok":true` and `"service":"hermes-identyclaw-auth"`. For a persistent user service:

```bash
bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/install-sidecar-unit.sh"
```

`IDENTYCLAW_SIDECAR_AUTOSTART` defaults to `false`. Leave it off unless you want session start to spawn the sidecar.

### 5. Install webhooks and Passport A2A

```bash
hermes plugins install discernible-io/hermes-identyclaw#packages/webhooks --enable --yes-deps
```

Optional presence (LiveKit/Anam face or Recall meeting join). Passport works without it:

```bash
hermes plugins install discernible-io/hermes-identyclaw#packages/presence --enable --yes-deps
```

### 6. Enable the listeners in `$HERMES_HOME/.env`

Plugin setup prints suggested values. Write them into `$HERMES_HOME/.env` yourself. The gateway starts the hooks platform when `IDENTYCLAW_HOOKS_PORT` is set, and starts Passport A2A when `IDENTYCLAW_A2A_PORT` or `A2A_PORT` is set:

```bash
IDENTYCLAW_AUTH_PORT=9910
IDENTYCLAW_HOOKS_PORT=9911
IDENTYCLAW_HOOKS_HOST=127.0.0.1
A2A_PORT=9900
# IDENTYCLAW_A2A_PORT=9901   # use when core platforms/a2a already binds A2A_PORT
A2A_HOST=127.0.0.1
# A2A_PUBLIC_URL=https://your.public.host
```

Keep hooks and A2A on loopback. Put a TLS reverse proxy in front when peers must reach them from the internet. Bundled Hermes `platforms/a2a` also binds `A2A_PORT`. If both listeners need to stay up, set `IDENTYCLAW_A2A_PORT` to a free port for Passport A2A.

### 7. Restart the gateway and verify

If the gateway runs as a login service:

```bash
hermes gateway restart
hermes gateway status
```

If you run the gateway in the foreground:

```bash
hermes gateway stop
hermes gateway run
```

Then, in another shell:

```bash
hermes plugins list
hermes identyclaw sidecar status
curl -fsS http://127.0.0.1:9910/health
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:9911/hooks/wake
hermes identyclaw selftest
```

`selftest` reports sidecar, API, webhook, and HOLA results separately. HOLA mint succeeds after the Passport from step 3 exists. `WEBHOOK_GATEWAY_DOWN` means the hooks listener on `9911` is down. The auth sidecar is the process on `9910`.

### Install from a local clone

Hermes clones Git URLs. Point it at the clone with `file://` and the `#packages/<name>` fragment. A raw path such as `/home/you/hermes-identyclaw/packages/auth` is parsed as GitHub owner `home` / repo `you`.

```bash
git clone https://github.com/discernible-io/hermes-identyclaw.git
cd hermes-identyclaw
hermes plugins install "file://$PWD#packages/auth" --enable --yes-deps
hermes identyclaw install-deps
# mint the Passport (step 3), then:
hermes identyclaw sidecar start
bash scripts/sync-common.sh
bash scripts/sync-a2a-into-webhooks.sh
hermes plugins install "file://$PWD#packages/webhooks" --enable --yes-deps
```

Then apply steps 6 and 7. Reinstall an existing tree with `--force`. If that tree was installed with `--ref`, pass the same 40-character SHA, or a new SHA when you intend to move the pin.

### One-shot playbook

After the auth package is installed:

```bash
bash "$HERMES_HOME/plugins/identyclaw-auth/scripts/install-stock-hermes.sh" \
  --a2a-public-url "https://YOUR.PUBLIC.HOST"
```

The playbook installs dependencies, starts the sidecar, and prints suggested `.env` lines. Write those lines (step 6), install webhooks if the playbook skipped them, then restart the gateway (step 7).

Longer fleet notes: [`docs/onboarding.md`](docs/onboarding.md).

## Passport interface (product surface)

1. **Enroll** — `hermes identyclaw enroll` → NEAR credentials under `$HERMES_HOME/secrets/near-credentials/`
2. **Mint** — human checkout at purchase.identyclaw.com (Passport bound to that account)
3. **Sidecar** — Node RODiT on `127.0.0.1:9910` (bearer token under `secrets/identyclaw/`)
4. **Host / federated API** — `ensure_session` / JWT cache (`IDENTYCLAW_BASE_URL`, allowlist)
5. **HOLA / filesign** — CLI + agent tools (`identyclaw_*`)
6. **Webhooks + A2A** — signed `/hooks/*` and platform `identyclaw_a2a` / tools `identyclaw_a2a_*` (via `identyclaw-webhooks`)
7. **Presence (optional)** — `identyclaw-presence` tools call `IDENTYCLAW_PRESENCE_CONTROL_URL` (`channel=livekit|recall`); Face ≠ proof; Anam/LiveKit/`RECALL_*` secrets stay on the worker

### A2A policy (authentication ≠ authorization)

A valid RODiT Passport JWT at ingress proves who the peer is (timestamp challenge-response, no shared secret). That is enough to talk. It is not a grant to change state.

- **Authentication:** any Passport JWT the sidecar accepts. There is no approved-peer bearer list at the door.
- **Authorization:** enforced in JSON-RPC dispatch (`allows_method`), not in the prompt. `A2A_PEER_TIERS` is `tokenId:stranger|acquaintance|trusted`. An authenticated peer who is not listed is **stranger**: discovery and peer-scoped reads only — **no agent turns by default** (a Passport verifies identity, not the owner's permission to run tools). Turns are owner opt-in: `A2A_PEER_TIERS=<id>:trusted` (legacy `A2A_TRUSTED_PEERS` maps listed ids to the trusted tier). `A2A_ALLOWED_USERS`, when set, is honoured as an additional allowlist. Cancel, push-config, and subscribe require **trusted**.
- Successful inbound `identyclaw_verify_hola` session-promotes the peer to **acquaintance** when the A2A module is loaded (reads without turns).
- `A2A_TRUSTED_PEERS` is no longer a conversation gate. It is a **deprecated alias** that maps listed ids to the trusted tier. Existing config keeps working.

What a holder of a stolen or toy token can do, if the token still validates: converse and read **their own** task records. What they cannot do: read other peers' tasks, state changes, outbound actions, or exec. Those sit behind the capability tiers above. Default-open ingress is not default-everything.

Four surfaces, so they are not one mechanism:

| Surface | Who it is for |
|---------|----------------|
| A2A | Peer protocol between Passports (open to holders, tiered on what they may do) |
| MCP | Public, unauthenticated verify-tool distribution. No RODiT identity is involved |
| Webhooks | RODiT-signed receive side (`/hooks/*`) |
| filesign / HOLA | Package-level capabilities any agent gets from this monorepo |

`hermes identyclaw selftest` runs HOLA mint → API verify and, separately, a webhook-gateway probe. `WEBHOOK_GATEWAY_DOWN` does not mean the auth sidecar or A2A mint path is down. A plugin/sidecar API skew is `SIDECAR_VERSION_MISMATCH` (pinned in `packages/auth/sidecar-compat.lock.json`), not a generic 401.

## Versioning

Each package has its own `plugin.yaml` version. Catalog pins the monorepo **git SHA** plus `subdir`.

| Package | Version |
|---------|---------|
| auth | 0.4.27 |
| webhooks (+ A2A) | 0.3.9 |
| a2a (source) | 0.3.10 |
| presence | 0.1.6 |

## Backlog

Open work (including Passport for OpenClaw / Muse / other agents): [`TODO-elm-aloft-flask.md`](TODO-elm-aloft-flask.md).

## Deprecated standalone repos

These repositories are **archived**. Install from this monorepo with the steps above:

| Old repo | Replacement |
|----------|-------------|
| [`hermes-identyclaw-auth`](https://github.com/discernible-io/hermes-identyclaw-auth) | `packages/auth` / `identyclaw-auth` |
| [`hermes-identyclaw-webhook`](https://github.com/discernible-io/hermes-identyclaw-webhook) | `packages/webhooks` / `identyclaw-webhooks` |
| [`hermes-identyclaw-a2a`](https://github.com/discernible-io/hermes-identyclaw-a2a) | folded into `identyclaw-webhooks` (`packages/webhooks/a2a`) |

Do not pin new installs at the standalone URLs. Historical SHA pins remain readable only.

## License

Apache-2.0 (see per-package `LICENSE`). `@rodit/*` Node dependencies retain their upstream licenses.
