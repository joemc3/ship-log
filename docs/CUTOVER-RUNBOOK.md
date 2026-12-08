# Cutover runbook: from build-on-the-box to the published image

Written 2026-12-01 for the two boxes that run Ship's Log today:

| Box | Host | Public URL | Today |
|---|---|---|---|
| Demo | `2524.cloud` | https://ship-log.2524.cloud | `~/ship-log` checkout, `docker compose -f docker-compose.demo.yml up -d --build`, project `shiplog-demo`, container `shiplog-demo`, no volumes |
| Live (the crew's log) | `2524.info` | https://valkyrie.2524.info | `~/ship-log` checkout, base `docker-compose.yml` + an untracked `docker-compose.override.yml` + `.env`, project `ship-log`, container `ship-log-shiplog-1`, volumes `ship-log_shiplog-users` and `ship-log_shiplog-data` |

After the cutover each box is a directory with three things in it:
`compose.yml` (downloaded from `deploy/` at a commit), `.env`, and
`secrets/`. No checkout, no build. The image comes from
`ghcr.io/joemc3/ship-log`, built by `.github/workflows/image.yml`.

**Do the steps in order, one at a time. Each ends with what you should see.
If you see something else, stop: the rollback for that box is at the end of
its part.** Do the registry part first, then the demo, then the live box at a
time the crew is not using it.

Nothing in this runbook deletes a volume. Never type `docker compose down -v`
on either box.

---

## Part 0: the registry, once, after the merge

The first image is published when the pull request is merged to `main`.

Sources, read 2026-12-01:

- Working with the Container registry:
  https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry
  ("When you first publish a package, the default visibility is private";
  "You can also access public container images anonymously").
- Configuring a package's access control and visibility:
  https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility
  (the visibility steps below; "Once you make a package public, you cannot
  make it private again").
- Connecting a repository to a package:
  https://docs.github.com/en/packages/learn-github-packages/connecting-a-repository-to-a-package
  (the `org.opencontainers.image.source` label links the image to the repo;
  the Dockerfile sets it).
- Publishing and installing a package with GitHub Actions:
  https://docs.github.com/en/packages/managing-github-packages-using-github-actions-workflows/publishing-and-installing-a-package-with-github-actions
  (the workflow pushes with `GITHUB_TOKEN` and `packages: write`; no stored
  secret).

That page also says a package created by `GITHUB_TOKEN` "inherits the
visibility and permissions model of the repository". The first two pages say
a new package starts private. Plan on private, and check in step 0.2.

**0.1 Check the first run.** On GitHub, open the repo's **Actions** tab, then
the **image** workflow run for the merge commit.
*You should see:* a green run, and in its log a push to
`ghcr.io/joemc3/ship-log` with the tags `main` and `sha-<7 chars>`. Note the
`sha-` tag: the boxes pin it below.

**0.2 Find the package and its visibility.** Open
https://github.com/joemc3?tab=packages and click **ship-log**.
*You should see:* the package page, linked to `joemc3/ship-log`, with the tags
from 0.1, and a visibility marker (**Private** or **Public**).

**0.3 Make it public (decided 2026-12-01; see Decisions at the end).** On the
package page: **Package settings** (gear icon) → at the bottom, **Danger
Zone** → **Change visibility** → choose **Public** → type `ship-log` to
confirm → **I understand the consequences, change package visibility**.
This cannot be undone. The image holds the app code (public already) and the
fictional demo dataset only; no boat data and no secret is built into it.
*You should see:* the package marked **Public**.

**0.4 Prove an anonymous pull.** On any machine, signed out of ghcr.io:
```bash
docker logout ghcr.io
docker pull ghcr.io/joemc3/ship-log:main
```
*You should see:* `Status: Downloaded newer image for ghcr.io/joemc3/ship-log:main`.
This is the first proof that a box can pull without a login.

Because the package is public, neither box needs a registry login or a
token: no `docker login` appears anywhere below. If 0.4 fails with
`unauthorized` or `denied`, the package is still private: go back to 0.3.

---

## Part 1: the demo box (2524.cloud)

The demo has no volumes and no secrets, so it goes first.

> **Done 2026-12-01, 14:28 to 14:31 CST**, every step matching. The site was
> down from about 14:29:00 to 14:29:15. The demo now runs
> `ghcr.io/joemc3/ship-log:main` from `~/shiplog-demo`; the old checkout
> `~/ship-log` (at `ad505d8`) and the image `ship-log:latest` were kept for the
> rollback until a quiet week had passed. Both are gone now: the image by
> 2026-12-08, and the checkout was removed on 2026-12-08. The rollback below
> is now a previous image tag, not the old stack.

**1.1 Look at it as it is now.**
```bash
ssh joemc3@2524.cloud
docker ps --filter name=shiplog-demo --format '{{.Names}}  {{.Image}}  {{.Status}}'
docker compose version --short
```
*You should see:* `shiplog-demo  ship-log:latest  Up ...`, and a compose
version of 2.20 or newer: the `docker compose` plugin, not the old
`docker-compose` 1.x script. (Both boxes reported `5.7.1` on 2026-12-01, which
is fine.)

**1.2 Make the box directory and fetch the two files at the merge commit.**
Use the full or short commit from step 0.1 in place of `<commit>`.
```bash
mkdir -p ~/shiplog-demo && cd ~/shiplog-demo
curl -fsSL -o compose.yml  https://raw.githubusercontent.com/joemc3/ship-log/<commit>/deploy/compose.yml
curl -fsSL -o .env         https://raw.githubusercontent.com/joemc3/ship-log/<commit>/deploy/.env.example
ls -a
```
*You should see:* `.  ..  .env  compose.yml`.

**1.3 Set the demo values in `.env`.** Edit these lines and leave the rest:
```
COMPOSE_PROJECT_NAME=shiplog-demo
SHIPLOG_CONTAINER_NAME=shiplog-demo
SHIPLOG_TAG=main
DATA_REPO_URL=
DATA_DIR=
SESSION_SECRET_FILE=
OWNER_USERNAME=
OWNER_PASSWORD_FILE=
DATA_SSH_KEY_PATH=
```
(`main` lets the demo follow `main`; pin a `sha-` tag instead if you prefer.)
*You should see:* `grep -E '^(DATA_REPO_URL|DATA_DIR)=' .env` prints both with
nothing after the `=`.

**1.4 Check what compose will run.**
```bash
docker compose config | grep -E '^name:|container_name|image:|external|published|DATA_DIR|DATA_REPO_URL'
```
*You should see:* `name: shiplog-demo`, `container_name: shiplog-demo`,
`image: ghcr.io/joemc3/ship-log:main` and `x-shiplog-image:
ghcr.io/joemc3/ship-log:main` (the second is the file's own image setting,
not a second container), `external: true`, `DATA_DIR: ""`,
`DATA_REPO_URL: ""`, and no `published:` line.

**1.5 Pull the image.**
```bash
docker compose pull
```
*You should see:* the layers download and a `Pulled` line: compose 5 prints
`Image ghcr.io/joemc3/ship-log:main Pulled`, compose 2 prints `shiplog Pulled`.
This is the registry pull on a box; no `docker login` is needed because the
package is public.

**1.6 Stop the old demo.** (The site is down from here to 1.7, about a
minute.)
```bash
cd ~/ship-log && docker compose -f docker-compose.demo.yml down
```
*You should see:* `Container shiplog-demo Removed`.

**1.7 Start the new one.**
```bash
cd ~/shiplog-demo && docker compose up -d
sleep 60; docker ps --filter name=shiplog-demo --format '{{.Names}}  {{.Image}}  {{.Status}}'
```
*You should see:* `shiplog-demo  ghcr.io/joemc3/ship-log:main  Up ... (healthy)`.
Pangolin's target for the demo is already `shiplog-demo` by name, so it needs
no change.

**1.8 Check it from outside.**
```bash
curl -s https://ship-log.2524.cloud/api/me
curl -s -o /dev/null -w '%{http_code}\n' https://ship-log.2524.cloud/
```
*You should see:* JSON with `"demo":true`, then `200`. Open the site in a
browser and click through Trips and Maintenance.

**1.9 Leave the old checkout alone for now.** Do not `git pull` in
`~/ship-log`: the old compose files are gone from `main`, and the rollback
below needs them. Remove `~/ship-log` after a week or so of the new demo
running. (Done on the demo box 2026-12-08.)

**Rollback (demo).** The old checkout and its image are gone (removed
2026-12-08, after a quiet week), so there is no going back to the
build-on-the-box stack. To go back to an earlier build, set `SHIPLOG_TAG` in
`~/shiplog-demo/.env` to that build's `sha-` tag and run the "Updating a box"
line (under "After the cutover"):
```bash
cd ~/shiplog-demo && docker compose pull --policy always && docker compose up -d
docker inspect shiplog-demo --format '{{.Config.Image}} {{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```
*You should see:* `ghcr.io/joemc3/ship-log:sha-<that tag> pangolin shiplog-demo_default`
(in any order), and the demo site answering.

---

## Part 2: the live box (2524.info)

Do this when the crew is not using the log. The site is down from 2.7 to 2.8,
a minute or two.

> **Done 2026-12-01, 14:37 to 14:45 CST**, pinned to `sha-dc9a024`, secrets
> inline. Down from 14:38:48 to about 14:38:57. Three differences from the
> text, all corrected here: the checksum file's mode in 2.3, the
> `SESSION_SECRET_FILE` mention in 2.6, and the volume warnings in 2.8. The
> old checkout `~/ship-log` (with its override) and the image
> `ship-log:latest` were kept for the rollback until a quiet week had passed,
> and were removed on 2026-12-08; the rollback below is now a previous image
> tag. The backups are in `~/shiplog-backups/` on the box.

What the untracked `docker-compose.override.yml` did, and where it goes: it
reset the base file's `ports: 8080:8080` to nothing, and joined the external
`pangolin` network next to the default one. The new file publishes no port
unless `COMPOSE_PROFILES=publish` is set, and joins `default` plus the
external network named by `EDGE_NETWORK` (`pangolin`). `TRUST_PROXY=1` lived
in the box's `.env`, not the override, and the new file passes it through. So
the override, and `redeploy.local.sh` (which ran `docker network connect`),
are not needed. (This description is from the valkyrie-log session's report
of 2026-11-13; step 2.1 shows the real file.)

**2.1 Look at it as it is now, without printing any secret.**
```bash
ssh joemc3@2524.info
cd ~/ship-log
git log --oneline -1
cat docker-compose.override.yml
cut -d= -f1 .env | grep -v '^#' | grep -v '^$'
ls secrets/ 2>/dev/null
docker inspect ship-log-shiplog-1 --format '{{range .Mounts}}{{.Type}} {{.Name}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
docker exec ship-log-shiplog-1 printenv DATA_SSH_KEY_PATH
docker compose version --short
```
*You should see:* the override as described above; the `.env` key names
(seen on 2026-12-01: `OWNER_USERNAME`, `SESSION_SECRET`, `DATA_REPO_URL`,
`DATA_DIR`, `COOKIE_SECURE`, `DATA_SSH_KEY_PATH`, `ASSISTANT_URL`,
`ASSISTANT_LABEL`, `ASSISTANT_API_KEY`, `ASSISTANT_SESSION_ID`, `TRUST_PROXY`;
no `PULL_INTERVAL`, so the default 300 s applies); `secrets/` holding four
files the running container does not use (it gets its secrets inline from
`.env`; they stay where they are for the rollback);
two volume mounts, `ship-log_shiplog-users -> /app/var` and
`ship-log_shiplog-data -> /app/data`; a deploy-key path (or nothing); compose
2.20 or newer. **Write down the deploy-key path.** If it is under `/app/var`
or `/app/data`, the key is in a volume and carries over by itself. (On
2026-12-01 it was `/app/var/.deploy_key`, in the users volume. A plain
`ls -l /app/var` does not show it; use `ls -la`. Because it is in the users
volume, the step 2.3 backup contains it: see 2.3.) If it is
anywhere else, or empty while `DATA_REPO_URL` is an SSH URL, stop here and
work out where the key is before going on: the new box mounts only the two
volumes and `secrets/`.

**2.2 Check the data clone has nothing unpushed.**
```bash
docker exec ship-log-shiplog-1 git -C /app/data status -sb | head -1
```
*You should see:* `## main...origin/main` with no `[ahead N]`. If it is
ahead, wait for the next sync (5 minutes) and check again.

**2.3 Back up the users volume, which nothing can regenerate. Do this before
anything changes.** It holds every crew account and password hash, and the
Purser's chat log. The data volume is a clone of `valkyrie-log`, but back it
up too; it is small.
The `--user` flag makes the tarballs yours, not root's, so `chmod` works and
the password hashes are not left world-readable.
```bash
mkdir -p ~/shiplog-backups && chmod 700 ~/shiplog-backups
docker run --rm --user "$(id -u):$(id -g)" -v ship-log_shiplog-users:/v:ro -v ~/shiplog-backups:/out alpine \
  tar czf /out/shiplog-users-$(date +%F).tgz -C /v .
docker run --rm --user "$(id -u):$(id -g)" -v ship-log_shiplog-data:/v:ro -v ~/shiplog-backups:/out alpine \
  tar czf /out/shiplog-data-$(date +%F).tgz -C /v .
docker exec ship-log-shiplog-1 sha256sum /app/var/users.json | tee ~/shiplog-backups/users.sha256
chmod 600 ~/shiplog-backups/*
tar tzf ~/shiplog-backups/shiplog-users-$(date +%F).tgz
tar xzOf ~/shiplog-backups/shiplog-users-$(date +%F).tgz ./users.json | sha256sum
ls -la ~/shiplog-backups
```
*You should see:* a checksum line; the listing includes `./users.json` (on
this box also `./assistant-chatlog.json` and `./.deploy_key`); the same
checksum again from inside the tarball, which proves it readable; and all
three files owned by you with mode `-rw-------`. (The checksum is written
before the `chmod`, so it is covered by it; on 2026-12-01 the old order left
`users.sha256` at 664.) (If a `tar` line says
"Permission denied", your uid is not 1000: drop `--user ...` from both lines
and run `sudo chown -R "$(id -u):$(id -g)" ~/shiplog-backups` before the
`chmod`.)

**The users backup holds secrets:** the password hashes and, on this box, the
data repo's deploy private key (`.deploy_key`). It stays on the box, mode
600, and that is the copy the rollback uses. A copy off the box is Joe's to
make, to a place he chooses; an agent running this runbook does not copy it
anywhere. (Decided 2026-12-01; see Decisions, item 4.)

The two volumes carry no compose labels (they predate them). Both the old and
the new file find them by name, so nothing needs doing. `docker compose
config` prints nothing about them, but `docker compose up` in 2.8 warns
twice that the volume "already exists but was not created by Docker Compose";
that is expected and harmless (the 2.8 checksum shows it is the same
volume).

**2.4 Make the box directory and fetch the two files at the merge commit.**
```bash
mkdir -p ~/shiplog/secrets && chmod 700 ~/shiplog/secrets && cd ~/shiplog
curl -fsSL -o compose.yml   https://raw.githubusercontent.com/joemc3/ship-log/<commit>/deploy/compose.yml
curl -fsSL -o env.example   https://raw.githubusercontent.com/joemc3/ship-log/<commit>/deploy/.env.example
ls -a
```
*You should see:* `.  ..  compose.yml  env.example  secrets`.

**2.5 Build the new `.env` from the old one.** The old `.env` already holds
the secrets and the Purser settings. They stay inline in `.env`, unchanged
(decided 2026-12-01): copy the file as it is and add the box settings. Do not
move `SESSION_SECRET` or the Purser key into `secrets/`, and do not set the
`*_FILE` forms for them. The live box pins one build (decided 2026-12-01):
`SHIPLOG_TAG` is the `sha-` tag of the merge build from step 0.1, never
`main` or `latest`.
```bash
cp ~/ship-log/.env .env && chmod 600 .env
cat >> .env <<'EOF'

# --- box settings (deploy/compose.yml), added at the cutover ---
COMPOSE_PROJECT_NAME=ship-log
SHIPLOG_CONTAINER_NAME=ship-log-shiplog-1
SHIPLOG_IMAGE=ghcr.io/joemc3/ship-log
SHIPLOG_TAG=sha-<7 chars from step 0.1>    # pinned; never main or latest
SHIPLOG_PULL_POLICY=missing
EDGE_NETWORK=pangolin
EDGE_EXTERNAL=true
COMPOSE_PROFILES=
DATA_DIR=/app/data
EOF
grep -c '^TRUST_PROXY=1$' .env
```
*You should see:* `1` from the last line. If it prints `0`, add
`TRUST_PROXY=1`. If step 2.1 showed `DATA_DIR` already in the old `.env`,
delete the duplicate line you just added. If step 2.1 showed the deploy key
outside the volumes, copy it to `secrets/data_deploy_key`, run
`chmod 600 secrets/data_deploy_key`, and set
`DATA_SSH_KEY_PATH=/run/secrets/data_deploy_key` in `.env`. (The file must be
readable by uid 1000, the image's `node` user; check with `id -u`, which should
print 1000 for `joemc3`.)

**2.6 Check what compose will run, and pull.**
```bash
docker compose config | grep -E '^name:|container_name|image:|external|published|TRUST_PROXY|COOKIE_SECURE|DATA_DIR|ship-log_shiplog'
docker compose config | sed -n '/environment:/,/extra_hosts:/p' | grep -v ': null$' | grep -v ': ""$' | cut -d: -f1 | grep -E 'SESSION_SECRET|ASSISTANT_API_KEY|DATA_SSH_KEY_PATH'
docker compose pull
```
(The second line prints only the names of keys that have a value, never the
values themselves; a key that is unset or blank is left out.)
*You should see:* `name: ship-log`, `container_name: ship-log-shiplog-1`,
`image: ghcr.io/joemc3/ship-log:sha-...`, `external: true`,
`TRUST_PROXY: "1"`, `COOKIE_SECURE: "true"`, `DATA_DIR: /app/data`, the two
volume names `ship-log_shiplog-users` and `ship-log_shiplog-data` (the same
volumes as today), no `published:` line; then the key names `SESSION_SECRET`,
`DATA_SSH_KEY_PATH`, and `ASSISTANT_API_KEY` if
the Purser is on (a missing `SESSION_SECRET` here means the container would
not boot: stop and fix `.env`); then a `Pulled` line, as in 1.5.

**2.7 Stop the old stack, keeping its volumes.** (The site goes down here.)
```bash
cd ~/ship-log && docker compose down
docker volume ls | grep ship-log_
```
*You should see:* `Container ship-log-shiplog-1 Removed`, then both volumes
still listed.

**2.8 Start the new one.**
```bash
cd ~/shiplog && docker compose up -d
sleep 60
docker ps --filter name=ship-log-shiplog-1 --format '{{.Names}}  {{.Image}}  {{.Status}}'
docker compose logs --tail 20 shiplog
```
*You should see:* the two volume warnings from 2.3 (expected), then
`ship-log-shiplog-1  ghcr.io/joemc3/ship-log:sha-...  Up ...
(healthy)`, and in the log `Sync scheduler running (pull every 300s).` and
`Ship's Log server listening on :8080` with no `READ-ONLY`. You should **not**
see `Bootstrapped owner` or `No owner configured`: either means the app found
an empty users store, so it is not on the old volume. If you see one, roll
back now. Then the positive check:
```bash
docker exec ship-log-shiplog-1 sha256sum /app/var/users.json
cat ~/shiplog-backups/users.sha256
```
*You should see:* the same checksum twice (the users store is the one backed
up in 2.3).

**2.9 Check it from outside, and that nothing is published.**
```bash
curl -s https://valkyrie.2524.info/api/conditions | head -c 200; echo
docker port ship-log-shiplog-1
docker exec ship-log-shiplog-1 printenv TRUST_PROXY
```
*You should see:* conditions JSON with `"source":"api"`, nothing from
`docker port`, then `1`. In a browser, sign in to
https://valkyrie.2524.info as the owner, then have one crew member sign in.
If the Purser is on, ask it one question.

**2.10 Check sync once.** Wait five minutes, then:
```bash
docker compose logs --since 10m shiplog | grep -i -E 'sync|pull|push|error' | tail -5
```
*You should see:* no error lines.

**2.11 Leave the old checkout alone for a week**, then remove `~/ship-log`
(it holds the old `.env` with secrets; delete it, do not leave it lying
around). Keep `~/shiplog-backups`. (Done 2026-12-08, with the image
`ship-log:latest`. Anything else on the box that pointed into `~/ship-log`
has to be moved first; on the live box the on-box data clone `~/valkyrie-log`
pushed with `~/ship-log/deploy_key`, and now uses
`~/.ssh/valkyrie-log_deploy_key`.)

**Rollback (live).** The old checkout and its image are gone (removed
2026-12-08, after a quiet week), so there is no going back to the
build-on-the-box stack. To go back to an earlier build, set `SHIPLOG_TAG` in
`~/shiplog/.env` to that build's `sha-` tag. Only if the users store was damaged
(2.8 showed an empty store or a different checksum), first stop the app and
restore it:
```bash
cd ~/shiplog && docker compose down
docker run --rm -v ship-log_shiplog-users:/v -v ~/shiplog-backups:/in alpine \
  sh -c 'rm -rf /v/* && tar xzf /in/shiplog-users-<date>.tgz -C /v && chown -R 1000:1000 /v'
```
Then start it on that tag and check it is on the tunnel network:
```bash
cd ~/shiplog && docker compose pull --policy always && docker compose up -d
docker inspect ship-log-shiplog-1 --format '{{.Config.Image}} {{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```
*You should see:* `ghcr.io/joemc3/ship-log:sha-<that tag> pangolin ship-log_default`
(in any order), and https://valkyrie.2524.info answering.

---

## After the cutover

**Updating a box.** Change `SHIPLOG_TAG` in `.env` to the new `sha-` (or
release) tag, then:
```bash
docker compose pull --policy always && docker compose up -d
```
A box that follows `main` runs the same line without editing `.env`. Keep
`--policy always`: a plain `docker compose pull` skips a tag already on the
box, so `main` would never move. To go back, put the previous tag back and run
the same line.

**One real reboot.** The reboot test for this change ran in an isolated
Docker engine on a Mac. It showed the container returns by itself after a
clean engine restart and after a power cut, and that the old pinned shape
does not. It did not show a real VPS boot: systemd's ordering, the Pangolin
stack coming up, and that kernel. At a quiet time, `sudo reboot` the demo box
and check https://ship-log.2524.cloud answers within a few minutes without
anyone starting anything.

## Decisions (Joe, 2026-12-01)

Decided by Joe on 2026-12-01 ("Public image vis. inline secrets and pin
build."). The steps above already follow them.

1. **Package visibility: public.** The repo is public and the image carries no
   secret or boat data, so no box needs a registry login or token (step 0.3).
   Public cannot be undone.
2. **The live box's secrets: stay inline in `.env`** at the cutover, exactly as
   today (step 2.5). Nothing about the secrets changes, so nobody is signed
   out. Moving them into `secrets/` files would be a separate change later.
3. **The live box's image tag: pinned to one build**, the `sha-` tag of the
   merge build (step 2.5). It moves only when someone changes `SHIPLOG_TAG` on
   purpose ("Updating a box" above). The demo may follow `main`.

4. **The live users backup stays on the box** (decided by the hub,
   2026-12-01). It contains the password hashes and the deploy private key
   (step 2.3), so no agent copies it anywhere. Whether an off-box copy is ever
   made, and where, is still Joe's question.
