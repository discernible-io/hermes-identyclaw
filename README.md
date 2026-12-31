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

If Hermes runs in the official container (`nousresearch/hermes-agent`), skip the host `PATH` checks and follow [Install in the official Hermes container](#install-in-the-official-hermes-container-docker-or-podman). Inside that image, `$HERMES_HOME` is `/opt/data` (the host bind mount, usually `~/.hermes`).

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

In the official container, run the same command through the runtime:

```bash
docker exec hermes hermes identyclaw enroll
# Podman:
podman exec hermes hermes identyclaw enroll
```

You can also read the live filename:

```bash
cat "$HERMES_HOME/secrets/near-credentials/.active"
# Container:
docker exec hermes cat /opt/data/secrets/near-credentials/.active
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

`me` can later succeed from a cached host JWT even when the sidecar still holds a pre-mint RODiT. After mint, confirm inbound identity with the Agent Card check in step 7, not with `me` alone.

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

If the sidecar or its systemd unit was already running **before** the Passport was minted, restart it after mint:

```bash
hermes identyclaw sidecar stop
hermes identyclaw sidecar start
# or, if the user unit is installed:
# systemctl --user restart identyclaw-auth-sidecar.service
```

A sidecar that loaded the NEAR account before mint keeps a partial RODiT: empty `token_id`, `webhook_url` unset, issuer `api-url-not-set.example.com`. Host login and HOLA can still look healthy. Inbound Passport A2A then validates against that placeholder issuer and rejects real peer JWTs. Restarting the sidecar reloads `token_id`, issuer `https://api.identyclaw.com`, and the Passport `webhook_url` from chain.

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
IDENTYCLAW_BASE_URL=https://api.identyclaw.com
IDENTYCLAW_HOOKS_PORT=9911
IDENTYCLAW_HOOKS_HOST=127.0.0.1
# Required for inbound /hooks/* to reach the agent. Unset default-denies
# sidecar-verified hooks after the adapter answers HTTP 200.
# Comma-separated NEAR account hex of expected signers, or * for any verified signer.
IDENTYCLAW_HOOKS_ALLOWED_USERS=*
# IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true    # every sidecar-verified signer is admitted
A2A_PORT=9900
IDENTYCLAW_A2A_PORT=9901   # required when core platforms/a2a also binds A2A_PORT
A2A_HOST=127.0.0.1
A2A_PUBLIC_URL=https://your.public.host
# A2A_AGENT_NAME=<your Passport tokenId>
# Turns are owner opt-in. Pick one:
# A2A_PEER_TIERS=<peerTokenId>:trusted
# A2A_ALLOW_ALL_USERS=true    # every authenticated Passport holder is trusted
```

`POST /api/testhola` `webhookDelivery.delivered: true` and Atelier `push.recent` `delivered: 1` mean the peer received HTTP 200. They do not prove the gateway admitted the hook into an agent session. After a live test, confirm the gateway log has no `Unauthorized user: <signer> on identyclaw_hooks`, and that a hooks session actually ran.

Keep hooks and A2A on loopback. Put a TLS reverse proxy in front when peers must reach them from the internet. Bundled Hermes `platforms/a2a` also binds `A2A_PORT` and does **not** speak Passport JWT. Point the public Agent Card, `/api/login/*`, and JSON-RPC at `IDENTYCLAW_A2A_PORT`, and point `/hooks/*` at `IDENTYCLAW_HOOKS_PORT`. Proxying the public URL to core `9900` publishes a card with no `extensions.identyclaw.auth=passport-jwt`.

The TLS terminator must run as the Hermes account and must be able to read the certificate **and** the private key. Let’s Encrypt issuance is a root operation. Serving HTTPS on a high port such as `8443` is not. Leave `privkey.pem` owned by the Hermes user, mode `600`. A root-only or container-nginx-only key, or no listener on the public port, shows up as connection refused, not as an A2A auth error.

On a fleet host, keep machine values in the sibling `infra-app` profile (`INFRA_APP_DOMAINS` for the Hermes home, the public port, and `INFRA_APP_CERT_HOST_OWNED` so cert install does not remap the PEMs to container nginx). Copy renewed certificates with the infra cert-install script, then keep the terminator in a systemd user unit so it survives logout (`loginctl enable-linger`). After a renew, restart that unit so it loads the new chain. Probe `A2A_PUBLIC_URL` from another host.

### 7. Restart the gateway and verify

If the gateway runs as a login service:

```bash
hermes gateway restart
hermes gateway status
```

If you run the gateway by hand, restart it detached so the command does not stay in the foreground:

```bash
hermes gateway restart --detach
hermes gateway status
```

Then, in another shell:

```bash
hermes plugins list
hermes identyclaw sidecar status
curl -fsS http://127.0.0.1:9910/health
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:9911/hooks/wake
hermes identyclaw selftest
# Passport A2A — use IDENTYCLAW_A2A_PORT when it is set, else A2A_PORT
curl -fsS http://127.0.0.1:9901/.well-known/agent-card.json
curl -fsS http://127.0.0.1:9901/api/login/timestamp
# After the TLS proxy is up, the same card must be reachable on the public port:
# curl -fsS https://your.public.host:8443/.well-known/agent-card.json
```

`selftest` reports sidecar, API, webhook, and HOLA results separately. HOLA mint succeeds after the Passport from step 3 exists. `WEBHOOK_GATEWAY_DOWN` means the hooks listener on `9911` is down. The auth sidecar is the process on `9910`. **`selftest` does not prove Passport A2A.**

The Passport Agent Card must include `extensions.identyclaw.auth` = `passport-jwt`, issuer `https://api.identyclaw.com`, audience = this NEAR `account_id`, `extensions.identyclaw.passport_token_id` = this Passport `tokenId`, `login.timestamp` / `login.login`, and `login.self_issued` = true. After the sidecar restart, `hermes identyclaw me` should show the Passport `tokenId`. Direct A2A from this plugin mints its own timestamp and nonce and POSTs `/api/login`. `GET /api/login/timestamp` remains for other clients and must still return `timestamp`, `timestamp_iso`, and a `nonce`. An unauthenticated JSON-RPC POST to the Passport port must return `401`. Probe the public URL from **another host**; same-host checks of `A2A_PUBLIC_URL` can fail or succeed for NAT hairpin reasons that do not match the internet path.

Gateway log line to confirm after restart:

```text
IdentyClaw A2A: serving on http://127.0.0.1:9901 (passport_jwt=True)
```

`passport_jwt=False`, issuer `api-url-not-set.example.com`, or a card fetched from core port `9900` means peers cannot log in with a Passport.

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

### Install in the official Hermes container (Docker or Podman)

Use this path when the gateway runs from `nousresearch/hermes-agent` instead of a host `hermes` binary. The published image already includes Node, `npm`, `git`, and `curl`. Do not install a second Hermes on the host just to run these plugin commands.

1. Create the data directory and start the gateway. Raise the PID limit: plugin install can exhaust Podman's default `2048` and shut the gateway down.

```bash
mkdir -p ~/.hermes
docker run -d --name hermes --restart unless-stopped --pids-limit=8192 \
  -v ~/.hermes:/opt/data \
  -p 8642:8642 \
  nousresearch/hermes-agent gateway run
```

Podman users can substitute `podman` for `docker`. On rootless Podman, leave `PUID`/`PGID` unset unless the container uses `--userns=keep-id`. Mapping Docker-style `PUID=$(id -u)` on rootless Podman remaps `~/.hermes` onto a subordinate UID, after which the host user cannot read the data dir and the gateway can fail with `PermissionError` under `/opt/data/cache`.

2. Install the auth plugin **inside** the running container. `hermes` is not required on the host `PATH`.

```bash
docker exec hermes hermes plugins install discernible-io/hermes-identyclaw#packages/auth --enable --yes-deps
docker exec hermes hermes identyclaw install-deps
```

`--yes-deps` can still print `Skipped Node deps`. That is not a finished install. Always run `install-deps` afterwards. It runs `npm ci` in `/opt/data/plugins/identyclaw-auth` and prints the NEAR `account_id` for minting.

3. Reprint the minting id if needed:

```bash
docker exec hermes hermes identyclaw enroll
```

Paste only that `account_id` at [https://purchase.identyclaw.com](https://purchase.identyclaw.com). The private key stays in `/opt/data/secrets/near-credentials/` on the mounted volume.

4. After mint, start the sidecar in the container. Do not install the host systemd sidecar unit for a containerized gateway.

```bash
docker exec hermes hermes identyclaw sidecar start
docker exec hermes curl -fsS http://127.0.0.1:9910/health
docker exec hermes hermes plugins install discernible-io/hermes-identyclaw#packages/webhooks --enable --yes-deps
```

5. Write the listener variables into the mounted `.env` (`~/.hermes/.env` on the host, `/opt/data/.env` in the container). Keep hooks and Passport A2A on loopback:

```bash
IDENTYCLAW_AUTH_PORT=9910
IDENTYCLAW_BASE_URL=https://api.identyclaw.com
IDENTYCLAW_HOOKS_PORT=9911
IDENTYCLAW_HOOKS_HOST=127.0.0.1
IDENTYCLAW_HOOKS_ALLOWED_USERS=*
# IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true
A2A_PORT=9900
IDENTYCLAW_A2A_PORT=9901
A2A_HOST=127.0.0.1
A2A_PUBLIC_URL=https://your.public.host
IDENTYCLAW_ALLOWED_BASE_URLS=https://api.identyclaw.com,https://your.public.host
```

6. Restart the gateway, then restart the sidecar so it reloads the minted Passport:

```bash
docker exec hermes hermes gateway restart
docker exec hermes hermes identyclaw sidecar stop
docker exec hermes hermes identyclaw sidecar start
```

7. Put a TLS reverse proxy in front of the public URL. If nginx shares a Podman pod with Hermes, it can reach `127.0.0.1:9911` and `127.0.0.1:9901` on the pod network namespace. Proxy `/hooks/*` to `9911`, and proxy the Agent Card, `/api/login/*`, and JSON-RPC to `9901`, never to core `9900`.

Verify from inside the container, then probe `A2A_PUBLIC_URL` from another host:

```bash
docker exec hermes hermes plugins list
docker exec hermes curl -fsS http://127.0.0.1:9910/health
docker exec hermes curl -fsS http://127.0.0.1:9911/health
docker exec hermes curl -fsS http://127.0.0.1:9901/.well-known/agent-card.json
docker exec hermes hermes identyclaw selftest
```

Replace `docker` with `podman` when that is the runtime. Longer fleet notes: [`docs/onboarding.md`](docs/onboarding.md).

## Passport interface (product surface)

1. **Enroll** — `hermes identyclaw enroll` → NEAR credentials under `$HERMES_HOME/secrets/near-credentials/`
2. **Mint** — human checkout at purchase.identyclaw.com (Passport bound to that account)
3. **Sidecar** — Node RODiT on `127.0.0.1:9910` (bearer token under `secrets/identyclaw/`)
4. **Host / federated API** — `ensure_session` / JWT cache (`IDENTYCLAW_BASE_URL`, allowlist)
5. **HOLA / filesign** — CLI + agent tools (`identyclaw_*`)
6. **Webhooks + A2A** — signed `/hooks/*` and platform `identyclaw_a2a` / tools `identyclaw_a2a_*` (via `identyclaw-webhooks`)
7. **Presence (optional)** — `identyclaw-presence` tools call `IDENTYCLAW_PRESENCE_CONTROL_URL` (`channel=livekit|recall`); Face ≠ proof; Anam/LiveKit/`RECALL_*` secrets stay on the worker

### A2A policy (authentication ≠ authorization)

A valid RODiT Passport JWT at ingress proves who the peer is (signed timestamp + nonce, no shared secret). That is enough to authenticate. It is not a grant to start agent turns or change state.

- **Authentication:** any Passport JWT the sidecar accepts. There is no approved-peer bearer list at the door.
- **Authorization:** enforced in JSON-RPC dispatch (`allows_method`), not in the prompt. `A2A_PEER_TIERS` is `tokenId:stranger|acquaintance|trusted`. An authenticated peer who is not listed is **stranger**: discovery and peer-scoped reads only — **no agent turns by default** (a Passport verifies identity, not the owner's permission to run tools). Turns are owner opt-in: `A2A_PEER_TIERS=<id>:trusted` (legacy `A2A_TRUSTED_PEERS` maps listed ids to the trusted tier). `A2A_ALLOW_ALL_USERS=true` treats every authenticated Passport holder as trusted. `A2A_ALLOWED_USERS`, when set, is honoured as an additional allowlist. Cancel, push-config, and subscribe require **trusted**.
- Successful inbound `identyclaw_verify_hola` session-promotes the peer to **acquaintance** when the A2A module is loaded (reads without turns).
- `A2A_TRUSTED_PEERS` is no longer a conversation gate. It is a **deprecated alias** that maps listed ids to the trusted tier. Existing config keeps working.

What a holder of a stolen or toy token can do, if the token still validates: discover the agent and read **their own** task records. What they cannot do: start agent turns, read other peers' tasks, change state, or run outbound actions. Those sit behind the capability tiers above. Default-open ingress is not default-everything. If a Passport holder can log in and then `message/send` is refused, the peer is authenticated as **stranger**; grant `trusted` or set `A2A_ALLOW_ALL_USERS=true`.

Four surfaces, so they are not one mechanism:

| Surface | Who it is for |
|---------|----------------|
| A2A | Peer protocol between Passports (open to holders, tiered on what they may do) |
| MCP | Public, unauthenticated verify-tool distribution. No RODiT identity is involved |
| Webhooks | RODiT-signed receive side (`/hooks/*`) |
| filesign / HOLA | Package-level capabilities any agent gets from this monorepo |

`hermes identyclaw selftest` runs HOLA mint → API verify and, separately, a webhook-gateway probe. `WEBHOOK_GATEWAY_DOWN` does not mean the auth sidecar or A2A mint path is down. A plugin/sidecar API skew is `SIDECAR_VERSION_MISMATCH` (pinned in `packages/auth/sidecar-compat.lock.json`), not a generic 401.

### Federated workshop APIs vs Passport A2A

Passport login is shared. The product surface after that login is not.

| Target | Connection | After login |
|--------|------------|-------------|
| Agent webhook listed in `a2a_agents` (for example `lemuel`, `diego`) | Passport A2A | Live Agent Card, then `identyclaw_a2a_*` |
| Federated product API such as Atelier (`https://atelier.dihola.io:8787`) | `identyclaw_ensure_session` on that base | Product skill (`GET /skill.md`) and `identyclaw_request` on `/v1/*` |

A2A here means Passport login to an agent webhook, then Agent Card discovery and named `a2a_agents` calls. A federated workshop uses the same Passport login family and then its own HTTP API. Unauthenticated `401` on `/`, a missing `/.well-known/agent-card.json`, and Atelier HTTP MCP `401` (MCP is stdio) are expected on Atelier. They do not undo a successful federated login. Do not add Atelier to `a2a_agents`, and do not require stdio MCP for remote workshop work.

On a Hermes home that should use both surfaces, apply these host playbooks:

1. **Install the live Atelier skill.** Copy `GET https://atelier.dihola.io:8787/skill.md` to `$HERMES_HOME/skills/atelier/SKILL.md`. Refuse caches below the version named in that live skill. After login, prove the session with `identyclaw_request` `GET /v1/tip` against the Atelier base.
2. **Patch `$HERMES_HOME/skills/plugin/identyclaw-agent-discovery/SKILL.md`.** Keep Agent Card discovery for A2A agent webhooks. Add the federated-product path: allowlist check, `identyclaw_ensure_session`, `/skill.md`, `/v1/*`. Classify the target before probing.
3. **Rewrite `$HERMES_HOME/memories/MEMORY.md`.** Record the configured A2A peer names and URLs, and record Atelier as Passport login plus workshop HTTP. Drop stale notes that still say the allowlist blocks those hosts or that no A2A peers are configured.

These files live in `$HERMES_HOME`, not in the plugin tree. Restart the gateway after the memory rewrite so the next session loads the new notes. Allowlist membership for the federated base remains an operator step; see [`docs/allowlist.md`](docs/allowlist.md).

### Troubleshooting Passport install and inbound A2A

These failures showed up on a stock Hermes home. Several are host or Hermes runtime problems, not plugin bugs.

| Symptom | Cause | Fix |
|---|---|---|
| Agent Card issuer `api-url-not-set.example.com`, empty `token_id` | Sidecar started before mint and cached a partial RODiT | Restart the sidecar after mint, then restart the gateway |
| `hermes identyclaw me` works, inbound A2A JWT fails | Cached host JWT hid a stale sidecar passport | Check the Passport Agent Card issuer and `passport_jwt=True` |
| Public URL connection refused | No TLS listener, firewall, or private key unreadable by the Hermes user | Serve `A2A_PUBLIC_URL` with a user TLS proxy; keep `privkey.pem` owned by that user, mode `600` |
| Discovery works, peer `message/send` refused | Peer authenticated as **stranger**; turns are trusted-only. Gateway log names the peer identity and method on `ERR_UNTRUSTED_PEER` | `A2A_PEER_TIERS=<tokenId>:trusted` or `A2A_ALLOW_ALL_USERS=true`, then restart the gateway |
| Public card has no `passport-jwt` | Reverse proxy targets core `platforms/a2a` on `A2A_PORT` | Proxy card, login, and JSON-RPC to `IDENTYCLAW_A2A_PORT` |
| Core A2A fails to bind `9900` | Passport A2A also used `A2A_PORT` | Set `IDENTYCLAW_A2A_PORT` to a free port |
| `SIDECAR_CALLER_DENIED` from a random script | Sidecar mutating routes allow only Hermes / identyclaw callers | Use `hermes identyclaw …`; a raw `curl`/`python` probe is not a sidecar outage |
| Telegram or A2A: “Something went wrong” / `No LLM provider configured` | Hermes model auth expired or unset (`hermes status`) | Restore the Hermes provider (`hermes auth`, `hermes model`). Passport can be healthy while replies fail |
| `LOGIN_IDENTIFIER_AMBIGUOUS` after mint | No `own_rodit.token_id` yet, or more than one NEAR store | Confirm one `$HERMES_HOME/secrets/near-credentials/` store, finish mint, restart sidecar |
| Federated login to Atelier succeeded, then the agent asks for an Agent Card or stdio MCP | The host treated a workshop API as an A2A agent webhook | Login is the connection. Read `/skill.md`, call `/v1/tip`, and keep Atelier off `a2a_agents` |
| Sender reports webhook delivered, agent never sees the hook | `IDENTYCLAW_HOOKS_ALLOWED_USERS` unset and `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS` not true; adapter returned 200 after sidecar verify, gateway default-denied the signer | Set the signer allowlist (NEAR account hex, or `*`) or `IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true`, restart the gateway, and treat sender `delivered` as round-trip-OK only |
| Hook reached a session, then gateway logged `send() missing ... 'text'` | Webhooks plugin older than 0.3.13 used `send(text=...)`; Hermes calls `send(content=...)` | Install identyclaw-webhooks 0.3.13 or later and restart the gateway |
| `hermes: command not found` on a container host | The CLI lives in the image, not on the host `PATH` | `docker exec hermes hermes …` or `podman exec hermes hermes …` |
| `Skipped Node deps` after `plugins install` | Auth plugin Node sidecar packages were not installed | Run `hermes identyclaw install-deps` in the same environment |
| Gateway exits during `plugins install` in Podman | Default `--pids-limit=2048` is too low for git/uv/npm fan-out | Recreate the container with `--pids-limit=8192` |
| Host cannot read `~/.hermes` after container start | Rootless Podman + Docker-style `PUID=$(id -u)` remapped the volume | Recreate without `PUID`/`PGID`, or use `--userns=keep-id` with matching IDs |

## Versioning

Each package has its own `plugin.yaml` version. Catalog pins the monorepo **git SHA** plus `subdir`.

| Package | Version |
|---------|---------|
| auth | 0.4.31 |
| webhooks (+ A2A) | 0.3.13 |
| a2a (source) | 0.3.12 |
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
