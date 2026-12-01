# Ship's Log — self-hosting walkthrough

Step-by-step for running Ship's Log for your own boat, written to assume **nothing**.
The app is built and tested; this is the operator work only you can do — your repo,
your credential, your server.

> **Already running a box?** The two existing boxes (valkyrie.2524.info and
> ship-log.2524.cloud) move to the pulled-image setup with
> [`CUTOVER-RUNBOOK.md`](CUTOVER-RUNBOOK.md). The registry first-run steps are there
> too. The rest of this page is for a new box.

> **Just want to look first?** You need none of this to try it. On any machine:
> `npm install && npm run build:ui && npm start`, then open <http://localhost:8080>
> — it runs in **demo mode** over a sample boat, no setup, no login.

---

## How the pieces fit (read this first)

Ship's Log is **two separate git repositories**. Keeping them straight is the thing
that makes everything else click:

| | What it is | Public? | Who writes to it |
|---|---|---|---|
| **The app repo** (`ship-log`) | the application **code** — generic, no boat data | public is fine | you, only to change the app's code |
| **Your data repo** (e.g. `valkyrie-log`) | **your boat's data** — `boat.yaml`, trips, maintenance, photos | **private** | the running app **and** Claude Cowork, over git |

**Everything syncs through your private data repo. The public app repo is never in
the sync loop — your boat data never goes there.**

```
   app repo (public, CODE only)        your data repo (PRIVATE, your boat's DATA)
        │  built by GitHub Actions             ▲   ▲
        ▼  → ghcr.io image               clone │   │ push
   ┌────────────────┐                          │   │
   │ the running app │── clone · pull · push ───┘   │
   │  (your server)  │                              │
   └────────────────┘                              │
   ┌────────────────┐                              │
   │  Claude Cowork  │── clone · edit · push ───────┘
   │ (your laptop)   │
   └────────────────┘
```

So the setup is always: **(1)** get the app running, pointed at **(2)** a private
data repo you create. Cowork later clones that same private data repo to help you
finish entries. That's the whole model.

> **Do I fork the app repo?** No need. To *run* it you only **pull the published
> image** and download one compose file. You still clone the app repo once in Part 1,
> but only to copy `data-template/`. Fork only if you want your own copy of the
> *code* to modify. The repo everyone **must create** is the **data** repo.

## What you'll need

- A machine to run the app on (your laptop to start, or a server/VPS). It needs
  **Docker with Compose v2** (recommended) or **Node 20+**. The box needs to reach
  `ghcr.io` to pull the image. It does not build anything and needs no copy of the
  app's code.
- A **GitHub account** for the private data repo (`gh` CLI or the web UI).
- For a real (non-localhost) deployment: a **domain/subdomain** and a way to serve it
  over **HTTPS** — any reverse proxy (Caddy, nginx, Traefik, Cloudflare Tunnel), or
  a **Pangolin** tunnel. HTTPS is required because the login cookie is
  `Secure`.

---

# Part 1 — Create your private data repo (everyone does this)

This is the step that holds your data and that both the app and Cowork sync through.
You're creating a **brand-new, private** GitHub repo and seeding it from the
`data-template/` folder that lives inside the app repo.

```bash
# 0. get the app repo (so you have data-template/ to copy from)
git clone https://github.com/joemc3/ship-log.git
#    -> this folder (e.g. ~/ship-log) is "the app repo" below.

# 1. create a NEW, EMPTY, PRIVATE repo on GitHub for your boat's data:
gh repo create valkyrie-log --private        # use your own name; --private matters
#    (or make it in the GitHub web UI: New repository -> Private -> Create)

# 2. clone that empty data repo somewhere SEPARATE from the app repo:
cd ~                                          # NOT inside ~/ship-log
git clone https://github.com/joemc3/valkyrie-log.git
cd valkyrie-log

# 3. copy the TEMPLATE out of the app repo into it (trailing "/." copies contents):
cp -R ~/ship-log/data-template/. .
#    you now have: boat.yaml, empty trips/ maintenance/ ... AND the Cowork docs
#    (AGENTS.md, SCHEMA.md, .claude/skills/complete-trip/) that came with the template.

# 4. make it yours — edit boat.yaml (name, make, model, year, hailingPort, specs,
#    and the welcome block guests see: rules / whatToExpect / whatToBring / safety):
$EDITOR boat.yaml

# 5. push it up to GitHub:
git add -A
git commit -m "Seed Valkyrie data from data-template"
git push
```

Your private data repo now exists on GitHub, with the Cowork tooling already inside
it. You'll fill in trips/maintenance/etc. **through the web app** once it's running,
or via Cowork (Part 5). Note its clone URL — you'll give it to the app as
`DATA_REPO_URL`:
- **SSH:** `git@github.com:joemc3/valkyrie-log.git` (pair with a deploy key, Part 2A)
- **HTTPS:** `https://github.com/joemc3/valkyrie-log.git` (pair with a token, Part 2B)

# Part 2 — Give the app a credential for that repo (everyone does this)

The running app needs read **and write** access to your one private data repo (to
clone, pull, and push). Pick **one** mode.

**A) SSH deploy key (recommended):**
```bash
mkdir -p ~/ship-log-box/secrets && cd ~/ship-log-box     # the box directory (Part 3 uses it)
ssh-keygen -t ed25519 -f secrets/data_deploy_key -N ''   # private key + secrets/data_deploy_key.pub
chmod 600 secrets/data_deploy_key
```
On GitHub: **valkyrie-log → Settings → Deploy keys → Add deploy key** → paste
`secrets/data_deploy_key.pub` → **check "Allow write access"** → Add. Use the **SSH**
`DATA_REPO_URL`. You should see the key listed under Deploy keys with "Read/write".
(Making the key on your laptop? Copy `secrets/data_deploy_key` to the same path on
the box later.)

**B) Fine-grained PAT (simplest with plain Docker):** create a token scoped to *only*
`valkyrie-log` with **Contents: read and write**. Use the **HTTPS** `DATA_REPO_URL`
and save it as a file: `printf '%s' 'github_pat_xxx' > secrets/data_repo_token`
(Part 3 points `DATA_REPO_TOKEN_FILE` at it).

---

# Part 3 — Run the app (choose ONE)

All options need the same inputs from Parts 1–2: `DATA_REPO_URL`, a credential, a
`SESSION_SECRET` (signs login cookies), and `OWNER_USERNAME`/`OWNER_PASSWORD` (your
first account). On first boot the app clones your data repo, bootstraps the owner,
and starts syncing.

## Options A and B — Docker, from the published image (one way, two front doors)

Both options run the same box: one compose file, one `.env`, one `secrets/` folder,
and the image `ghcr.io/joemc3/ship-log`. GitHub Actions builds the image; nothing is
built on your box. The only difference is how traffic reaches it:

- **A — behind your own reverse proxy** (Caddy, nginx, Traefik on the same host).
- **B — behind a Pangolin tunnel**, with no host ports published (the reference
  deployment).

**1. Make the box directory and download the two files.** Pick the git ref to
download them from: a release tag such as `v1.2.3`, or `main`. Use the same
release for `SHIPLOG_TAG` below.
```bash
REF=main                                                  # or v1.2.3
mkdir -p ~/ship-log-box/secrets && cd ~/ship-log-box     # same folder as Part 2A
curl -fsSLO https://raw.githubusercontent.com/joemc3/ship-log/$REF/deploy/compose.yml
curl -fsSL https://raw.githubusercontent.com/joemc3/ship-log/$REF/deploy/.env.example -o .env
```
You should see `compose.yml` and `.env` when you run `ls -a`. Don't edit
`compose.yml`; everything that differs between boxes lives in `.env`.

**2. Fill in `.env`.** Open it in your editor. Each setting is explained in the file.
The ones you must set:

| Setting | Value |
|---|---|
| `COMPOSE_PROJECT_NAME` | a short name, e.g. `ship-log`. It names the volumes (`<name>_shiplog-users`, `<name>_shiplog-data`). |
| `SHIPLOG_CONTAINER_NAME` | the container's name, e.g. `ship-log-shiplog-1`. The tunnel targets this. |
| `SHIPLOG_TAG` | the build to run: a release (`1.2.3`), `sha-<7>`, or `main`. Pin one on a box your crew relies on. |
| `DATA_REPO_URL` / `DATA_DIR` | your data repo's clone URL and `/app/data`. |
| `OWNER_USERNAME` | your first account's name. |
| `COOKIE_SECURE` | `true` (you serve over HTTPS). |
| `TRUST_PROXY` | `1` (one tunnel or reverse proxy in front). |
| `EDGE_NETWORK` / `EDGE_EXTERNAL` | Option B: your tunnel's network (`pangolin`) and `true`. Option A (no tunnel): any name, e.g. `shiplog-edge`, and **`false`**, so compose creates it. Left at `pangolin`/`true` with no such network, `up` fails with "network pangolin declared as external, but could not be found". |
| `COMPOSE_PROFILES` | Option A: `publish` (and `PUBLISH_ADDR`/`PUBLISH_PORT`). Option B: blank. |

> **`TRUST_PROXY`:** anything in front of the app — Caddy, nginx, Cloudflare, a
> Pangolin tunnel — forwards the visitor's address in `X-Forwarded-For`. `1` makes
> the app believe exactly that one hop. Leave it blank and every visitor looks like
> the proxy: the login rate limiter (10 tries per 15 min) becomes one shared bucket,
> so one person's wrong passwords lock *everyone* out. Leave it blank on a box with
> nothing in front, or a client can forge the header and dodge the limit.

**3. Make the secrets.** Each is a file in `secrets/`; the container sees it at
`/run/secrets/<name>`. The `.env` already points at these names.
```bash
openssl rand -hex 32          > secrets/session_secret    # signs login cookies; keep it stable
printf '%s' 'a-strong-password' > secrets/owner_password   # first owner's password
# secrets/data_deploy_key is the private key from Part 2A (SSH mode).
# PAT mode instead: secrets/data_repo_token, and set DATA_REPO_TOKEN_FILE=/run/secrets/data_repo_token
chmod 600 secrets/*
sudo chown 1000 secrets/*     # the image runs as uid 1000 ("node"); it must be able to read them
ls -ln secrets                # check
```
You should see each file owned by `1000` with mode `-rw-------`. An SSH key that is
not mode 600 is refused by ssh. (If you can't `chown`, `chmod 644` the files other
than the SSH key; keep the key at 600 and owned by 1000.)

**4. Pull and start it.**
```bash
docker compose pull --policy always && docker compose up -d
docker compose logs -f shiplog
```
You should see `Bootstrapped owner` and `Sync scheduler running`, and
`docker compose ps` should show the container `healthy` after a minute.

### A — behind your own reverse proxy

In `.env` set `COMPOSE_PROFILES=publish`. Then `docker compose up -d` again. This
starts a small forwarder that publishes `PUBLISH_ADDR:PUBLISH_PORT` (default
`127.0.0.1:8080`) to the app. Keep `127.0.0.1` when the proxy runs on the same host;
`0.0.0.0` opens it to the network. You should see `curl -s http://127.0.0.1:8080/api/me`
return JSON.

Put HTTPS in front. Point your proxy's hostname at that address. Caddy is two lines:
```
boat.yourdomain.com {
    reverse_proxy localhost:8080
}
```
(nginx/Traefik/Cloudflare Tunnel work the same — terminate TLS, proxy to the port.)
Point the hostname's DNS at your server. Keep `COOKIE_SECURE=true` and `TRUST_PROXY=1`.
You should see the login page at `https://boat.yourdomain.com`.

> If you genuinely must run plain HTTP (a LAN-only box with no TLS), set
> `COOKIE_SECURE=false` and `TRUST_PROXY=` (blank) — but don't expose that to the
> internet.

### B — behind a Pangolin tunnel, no exposed ports

Leave `COMPOSE_PROFILES` blank: **no host ports are published at all**; the only
ingress is your Pangolin/Gerbil tunnel.

**Prereq:** the box already runs Docker and the Pangolin stack, and the stack's
Docker network exists. `compose.yml` joins it as an **external** network named by
`EDGE_NETWORK` in `.env` (default `pangolin`).
```bash
docker network ls                       # find the one your Pangolin/Traefik stack uses
```
You should see that network listed. If it isn't named `pangolin`, set `EDGE_NETWORK`
to its name in `.env`. (No tunnel? Set `EDGE_EXTERNAL=false` and compose creates the
network.)

Then create the Pangolin resource pointing at the container **by name** — same as
your other tunneled services:

| Pangolin setting | Value | Source |
|---|---|---|
| Public hostname | e.g. `boat.yourdomain.com` | you choose; point its DNS at Pangolin |
| Target host | the `SHIPLOG_CONTAINER_NAME` from `.env`, e.g. `ship-log-shiplog-1` | `docker ps` shows it. The service alias `shiplog` also resolves. Never use an IP: a pinned address can be taken after a reboot and the app then stays down. |
| Target port | `8080` | the app's internal HTTP port |
| Target scheme | `http` (not https) | the app does plain HTTP; Pangolin/Traefik terminates TLS |
| SSO / auth | **off** | the app gates itself |

You should see the login page at your public hostname.

> **About the ports.** The app only ever listens on **8080, plain HTTP, inside the
> Docker network** — it never uses port 80 and never does TLS itself. Your front end
> owns public `:443`/`:80` + the certificate and forwards to `8080`.

### Just the demo?

Set `DATA_REPO_URL=` and `DATA_DIR=` (both blank). The app serves the bundled sample
boat, read-only, with no login, no sync and no secrets. `SESSION_SECRET_FILE` and the
other secret lines can be blank. Use `COMPOSE_PROJECT_NAME=shiplog-demo` and
`SHIPLOG_CONTAINER_NAME=shiplog-demo`.

### No registry access?

Build the image yourself from a clone of the app repo, then tell the box to use it:
```bash
docker build -t ghcr.io/joemc3/ship-log:local .      # in the app repo
# in the box's .env:  SHIPLOG_TAG=local   SHIPLOG_PULL_POLICY=never
```

## Option C — Without Docker (advanced)

Skip this unless you have a reason; Options A and B are the supported way.

```bash
cd ~/ship-log
npm ci
npm run build:ui                              # builds the SPA into dist/ui
DATA_REPO_URL=git@github.com:joemc3/valkyrie-log.git \
DATA_SSH_KEY_PATH=/home/you/.ssh/deploy_key \
SESSION_SECRET=... OWNER_USERNAME=joe OWNER_PASSWORD=... \
COOKIE_SECURE=true PORT=8080 \
  npm start
```
Run it under a process manager (systemd, pm2) and put an HTTPS reverse proxy in front
of `:8080`, as in Option A. `git` must be installed (the app shells out
to it).

---

# Part 4 — First login & backup (everyone)

**Log in.** Open your HTTPS URL, sign in with `OWNER_USERNAME` + the password you set.
Then: **Account** → change the bootstrap password; **Admin** → add your crew/owner
users (crew see everything except costs).

**Back up the users store.** `users.json` (accounts + hashed passwords) lives in the
`<COMPOSE_PROJECT_NAME>_shiplog-users` Docker volume (or `./var/` without Docker). It's *deployment state* —
never in git, and the one thing your data repo can't regenerate. Snapshot it:
```bash
docker run --rm -v ship-log_shiplog-users:/v -v "$PWD":/out alpine \
  cp /v/users.json /out/users.backup.json     # volume = <COMPOSE_PROJECT_NAME>_shiplog-users
```
You should see `users.backup.json` in the current folder.

# Updating

The box never builds; it pulls a published image.
```bash
cd ~/ship-log-box
# pinned tag: edit SHIPLOG_TAG in .env to the new release (e.g. 1.3.0), then
docker compose pull --policy always && docker compose up -d
# following a tag such as main: just run the same line. `--policy always` matters:
# a plain `docker compose pull` skips a tag that is already on the box.
```
You should see the container recreated and `healthy`, and the version you expect in
the app. **Back up the users store first** (above) for anything bigger than a patch.

**Rollback** is the previous tag: set `SHIPLOG_TAG` back to it and run
`docker compose up -d`. Volumes are untouched either way. If a release changes
`deploy/compose.yml`, download that release's copy again (step 1 of Part 3) and
check `.env.example` for new settings.

# Part 5 — Use Claude Cowork on your data repo

This closes the loop with Part 1 — Cowork works on a **local clone of your private
data repo**, never on the app.

```bash
git clone git@github.com:joemc3/valkyrie-log.git   # the SAME private repo from Part 1
cd valkyrie-log                                     # AGENTS.md/SCHEMA.md/the skill are already here
```
1. Install/enable Claude Cowork and open it in this `valkyrie-log` clone.
2. Drop in a half-written trip + photos (see `data-template/examples/half-written-trip/`
   for the shape) and run the **complete-trip** skill: it reads the trip + photos,
   researches against the web and your own `manuals/`, writes the narrative, opens the
   linked maintenance item, and **pushes** to GitHub.
3. The running app pulls that commit within `PULL_INTERVAL` (default 5 min) and the
   new entry appears in the web app. Done.

---

## Quick reference

| Thing | Value |
|---|---|
| Docker image | `ghcr.io/joemc3/ship-log:<tag>` (`main`, `sha-<7>`, `1.2.3`, `latest`) |
| Compose file | `deploy/compose.yml` (downloaded to the box; one file for every box) |
| Compose service / network alias | `shiplog` |
| Container name | `SHIPLOG_CONTAINER_NAME` in `.env` |
| App port (internal HTTP) | `8080` — nothing is published unless `COMPOSE_PROFILES=publish` |
| Pangolin target (Option B) | `http://<SHIPLOG_CONTAINER_NAME>:8080` — by name, never by IP |
| External network (Option B) | `EDGE_NETWORK` (default `pangolin`; must already exist, or `EDGE_EXTERNAL=false`) |
| Data volume | `<COMPOSE_PROJECT_NAME>_shiplog-data` → `/app/data` (the data-repo clone) |
| Users volume (back up) | `<COMPOSE_PROJECT_NAME>_shiplog-users` → `/app/var` (`users.json`) |
| Secrets | files in `./secrets` → `/run/secrets` (readable by uid 1000; SSH key mode 600) |
| Required settings | `DATA_REPO_URL`, a credential (`DATA_SSH_KEY_PATH` or `DATA_REPO_TOKEN_FILE`), `SESSION_SECRET_FILE`, `OWNER_USERNAME`, `OWNER_PASSWORD_FILE` |

## By-design notes

- **Demo mode** (no `DATA_REPO_URL`/`DATA_DIR`) serves the fictional Valkyrie data
  *including* sample costs (the demo viewer is owner-equivalent). Don't point a public
  demo at a real, cost-bearing dataset.
- Cost data is owner-only and redacted **server-side** — it never reaches a crew/guest
  browser. The **app** enforces this, which is why Pangolin (Option B) runs with SSO
  **off**: the app is its own gate.
- Only CI builds the image (GitHub Actions, on `main` and `v*` tags). A box needs
  `ghcr.io` access to pull it, not Docker Hub or a build toolchain. Without registry
  access, build locally and use `SHIPLOG_TAG=local` with `SHIPLOG_PULL_POLICY=never`.

## Known non-blocking follow-ups (optional polish)

- A small in-app banner for the rare git **sync conflict** (the `GET /api/sync` API is
  built; the UI banner is deferred).
- Attaching a photo is two requests (upload, then save the record); a failure between
  them could leave an orphaned image file.
- Changing a user's role doesn't end their current session until it expires or they
  log in again.
