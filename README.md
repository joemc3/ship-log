# Ship's Log

**A self-hostable, git-backed hub for everything about your boat — trip logs,
maintenance, inventory, costs, manuals, and vendors — in one fast, mobile-friendly
web app. Fork it, point it at your boat, and go.**

Boat ownership scatters information everywhere: the paper logbook, the running
repair list, the safety-gear expiry dates you can never remember, the receipts,
the engine manual in a drawer. Ship's Log pulls it all into a single, searchable,
editable hub that **you own** — your data lives as plain Markdown files in a git
repo (no database, no third-party cloud), so it's portable, versioned, and yours
forever.

It's designed to run for a **single boat**: the app is generic, and everything
boat-specific — the name, the specs, the trips, the welcome page your guests see —
comes from your data.

## Try it in under a minute

```bash
npm install
npm run build:ui
npm start                # → http://localhost:8080
```

With no data repo configured, the app boots in **demo mode** over a fully-populated
sample boat, *Valkyrie* (a 1985 Catalina 25) — six trips, eight maintenance items,
a stocked inventory, a cost ledger, vendors, and manuals — so you can click through
the whole UI, including the owner's Costs page, with no setup or login.

> Tip: a screenshot of the demo near the top of this README makes a great first
> impression — drop one in once you've taken the tour.

## Why you'd want it

- **A real logbook + maintenance tracker, not a spreadsheet.** Log a trip with
  waypoints, weather, crew, and findings; a finding ("jib halyard frayed") links
  straight to the maintenance item it creates, which links to the vendor who fixed
  it and the cost it incurred. Inventory items with inspection/service/expiry dates
  automatically surface as overdue/due work — your fire extinguisher tells *you*
  when it's time.
- **Your data is just files in git.** One Markdown-plus-frontmatter file per record.
  Human-readable, diff-able, conflict-resistant, and backed up the moment you push.
  No database to run or migrate.
- **Bring your crew aboard — without showing them the bills.** Three roles: a public
  **Welcome** page for guests (boat rules, what to bring, safety brief), **crew** who
  see everything *except* costs, and **owners** who see everything and manage users.
  Cost data is stripped **server-side** for non-owners — it never reaches the
  browser, not just hidden in the UI.
- **Partial entries are first-class.** Jot a trip as a single line of free text now;
  flesh it out (or let Cowork flesh it out) later. Blank fields stay blank.
- **Photos included.** Upload from your phone; the server compresses and stores them
  right in the data repo, referenced from the record.
- **AI on your terms — never inside the app.** The app itself runs no AI. Instead,
  [Claude Cowork](#working-with-claude-cowork) clones your data repo, reads a
  half-written trip and its photos, researches the fix against the web *and your
  boat's own manuals*, writes the narrative, opens the linked maintenance item, and
  pushes it back. The app picks the change up on its next sync.
- **Self-hosted and private.** Ships as a published Docker image
  (`ghcr.io/joemc3/ship-log`) that runs behind a tunnel with **no exposed ports**; the app gates itself with signed-cookie sessions.

## The eight pages

**Welcome** (public) · **Trip logs** · **Maintenance** · **Inventory** · **Costs**
(owner-only) · **Manuals** · **Vendors** · **Search** (across everything). A
role-aware sidebar hides what you can't see, and a maintenance badge counts what
needs attention.

## How it works

Ship's Log is **two separate git repositories**, and that split is the whole idea:

- **The app repo** (this one) is *code only* — generic, public, no boat data. You
  **clone** it to run it and `git pull` for updates. *(Forking is optional — only if
  you want your own copy to modify.)*
- **Your data repo** is a *separate, private* repo holding your boat's data
  (`boat.yaml`, trips, maintenance, photos), which you create from the included
  [`data-template/`](data-template/) — one per boat.

Everything syncs through the **private data repo**; the public app repo is never in
the sync loop, so your data never becomes public:

```
   app repo (public, CODE only)        your data repo (PRIVATE, your boat's DATA)
        │  clone / pull                        ▲   ▲
        ▼  (install + update only)       clone │   │ push
   ┌────────────────┐                          │   │
   │ the running app │── clone · pull · push ───┘   │
   │   (Docker)      │                              │
   └────────────────┘                              │
   ┌────────────────┐                              │
   │  Claude Cowork  │── clone · edit · push ───────┘
   └────────────────┘
```

- **Git is the source of truth.** Each record is a Markdown file (YAML frontmatter +
  a narrative body). The running app is the single server-side writer — it commits
  every in-app change to the **data** repo, pushes, and pulls on a timer; conflicts
  are surfaced safely and it never force-pushes.
- **Cowork works on your private data repo — never the app repo.** It clones your
  data repo, finishes a half-written trip (researching the web *and your own
  manuals*), and pushes; the app converges on its next pull. **No AI runs inside the
  app itself.**
- **Built end-to-end in TypeScript** — a Vite + React single-page app, a thin Node
  (Express) server, and a headless data layer — to keep self-hosting approachable.

## Roles & access

| Role      | Sign-in            | Sees                                              | Can change                                              |
|-----------|--------------------|---------------------------------------------------|---------------------------------------------------------|
| **guest** | none               | the public Welcome page only                      | nothing                                                 |
| **crew**  | yes                | everything **except costs** (stripped server-side)| add/edit trip logs; mark maintenance complete; add photos |
| **owner** | yes (admin)        | everything, including costs                        | full create/edit/delete across all collections; user management |

Costs are owner-only and redacted at the API boundary — across reads, search,
derived views, **and** write responses. A test suite guards that no monetary value
ever reaches a crew or guest response.

## Conditions page (weather + tides)

The all-access **Conditions** page shows marine weather and tide predictions for
the location you set in your data repo's `conditions.md` (your boat's current or
last-known position). Every viewer role — owner, crew, and guest — can read it;
it carries no cost or owner-sensitive data.

**Two modes** — configure once in `conditions.md` at the root of your data repo:

- **`source: api`** (default) — the app fetches live weather from
  [Open-Meteo](https://open-meteo.com/) and tide predictions from
  [NOAA CO-OPS](https://tidesandcurrents.noaa.gov/) at render time. Zero agent
  setup required. **NOAA tides are US coastal stations only.**
- **`source: agent`** — a Cowork/Hermes agent running on a cron fills
  `weather.periods` and `tides.predictions` directly in `conditions.md`, then
  commits and pushes; the app serves what the agent last wrote. **Works
  worldwide** — use this for non-US locations where NOAA has no stations. The
  `update-conditions` skill (shipped inside your data repo) automates the
  workflow.

Set `CONDITIONS_FETCH=false` to disable server-side outbound fetches entirely
(useful in air-gapped deployments; agent mode still works).

See `SCHEMA.md` in your data repo for the full `conditions.md` field shape.

## Motor hours (engine service tracking)

The **Engine card** on the Maintenance page tracks lifetime engine hours and
reminds you when recurring services are due. Add an optional `engine` block to
`boat.yaml` in your data repo:

```yaml
engine:
  hoursStart: 342        # meter reading when you started logging
  services:
    - id: oil
      label: "Engine oil & filter"
      everyHours: 100
      lastDoneHours: 320
      lastDoneDate: 2026-03-15
```

**Lifetime hours** = `hoursStart` + the sum of every trip's `engineHrs`. Each
service comes due/overdue by hours *or* by calendar interval, whichever arrives
first; overdue services count toward the maintenance attention badge.

- `GET /api/engine` — lifetime engine hours + per-service due/overdue status (all authed roles).
- `POST /api/engine/services/:id/log` — crew + owner; re-arms a recurring engine service.

No cost or monetary data lives in the `engine` block.

## Working with Claude Cowork

Your data repo is **self-documenting for AI**: forked from `data-template/`, it
carries — *inside the data repo itself* — an `AGENTS.md` (conventions + the
research-and-write workflow), a `SCHEMA.md` (every field, id rule, cross-link, and
the owner-only cost tags), and a ready-to-run `complete-trip` skill. So the moment
Cowork clones your boat's repo, it knows how to finish a half-written entry
correctly — researching against your own `manuals/`, keeping cross-links intact, and
never leaking a dollar figure into a crew-facing narrative. Cowork works purely over
git; it never touches the running app.

## Self-hosting

Ship's Log ships as a Docker image. GitHub Actions
(`.github/workflows/image.yml`) builds it and publishes it to
`ghcr.io/joemc3/ship-log` on every push to `main` and every `v*` tag; nothing is
built on the box. **Two things are required no matter how you host it:** a private
data repo (from `data-template/`) and a deploy credential for it. Then pick a shape:

- **Docker behind your own reverse proxy** (the common case) — set
  `COMPOSE_PROFILES=publish` in the box's `.env` and the app is served on
  `127.0.0.1:8080` (change it with `PUBLISH_ADDR` / `PUBLISH_PORT`); put Caddy /
  nginx / Traefik / Cloudflare in front for HTTPS, and set `TRUST_PROXY=1`.
- **Docker behind a [Pangolin](https://github.com/fosrl/pangolin) tunnel** with no
  exposed ports — leave `COMPOSE_PROFILES` blank and point the tunnel at the
  container by name (the reference deployment).
- **Without Docker** — `npm ci && npm run build:ui && npm start` behind any HTTPS
  proxy.

A box runs from one tracked file, [`deploy/compose.yml`](deploy/compose.yml), plus a
`.env` (documented by [`deploy/.env.example`](deploy/.env.example)) and a `secrets/`
directory. There is no git checkout of the app on the box.

The full, copy-paste, beginner-friendly walkthrough — create the data repo, mint
the credential, set secrets, run it, wire up HTTPS, update it, and use Cowork — is
in **[`docs/DEPLOY-CHECKLIST.md`](docs/DEPLOY-CHECKLIST.md)**.

```bash
# in a box directory holding compose.yml, .env and secrets/
docker compose pull --policy always && docker compose up -d
```

No registry access? Build the image yourself and use it as the `local` tag:
`docker build -t ghcr.io/joemc3/ship-log:local .`, then set `SHIPLOG_TAG=local`
and `SHIPLOG_PULL_POLICY=never` in `.env`.

CI (`.github/workflows/ci.yml`) runs `npm run check` (typecheck, tests, SPA build)
on every pull request and on `main`.

**Box settings (compose-level).** These live in the box's `.env` and are read by
`deploy/compose.yml`, not by the app. See `deploy/.env.example`.

| Variable | Purpose |
|---|---|
| `COMPOSE_PROJECT_NAME` | names the volumes (`<name>_shiplog-users`, `<name>_shiplog-data`). Keep a box's existing name and its volumes carry over. |
| `SHIPLOG_CONTAINER_NAME` | the container name the tunnel targets, by name, never by IP. |
| `SHIPLOG_IMAGE` / `SHIPLOG_TAG` | the image (default `ghcr.io/joemc3/ship-log`) and which build to run: `main`, `sha-<7>`, `1.2.3`, `latest`. |
| `SHIPLOG_PULL_POLICY` | `missing` (default) or `never` for a locally built image. |
| `EDGE_NETWORK` / `EDGE_EXTERNAL` | the tunnel's Docker network (default `pangolin`, external). |
| `COMPOSE_PROFILES` / `PUBLISH_ADDR` / `PUBLISH_PORT` | `publish` turns on a host-port forwarder for a reverse proxy on the host. Blank on a tunnel box. |
| `*_FILE` forms | `SESSION_SECRET_FILE`, `OWNER_PASSWORD_FILE`, `DATA_REPO_TOKEN_FILE`, `ASSISTANT_API_KEY_FILE`: paths under `/run/secrets/` (the box's `secrets/` dir). Preferred over the inline forms. |

Key app environment variables (full reference in the deploy checklist):

| Variable | Purpose |
|---|---|
| `DATA_REPO_URL` | your private data repo; cloned on first boot. Blank (with `DATA_DIR` blank too) ⇒ demo mode. |
| `DATA_SSH_KEY_PATH` *or* `DATA_REPO_TOKEN` | the deploy credential (SSH key or fine-grained PAT) for that repo. |
| `SESSION_SECRET` | signs session cookies (required outside demo). |
| `OWNER_USERNAME` / `OWNER_PASSWORD` | seed the first owner on first boot. |
| `USERS_PATH` | the hashed-credential store — kept on its own volume, never in the data repo. |
| `PULL_INTERVAL` | sync cadence in seconds (default 300). |
| `COOKIE_SECURE` | `true` behind TLS (also enables HSTS/CSP hardening); `false` for local http. |
| `TRUST_PROXY` | which `X-Forwarded-For` hop is the real client. Unset/`false` (default) trusts none. Behind a single reverse proxy or tunnel set `1`, or the login rate limiter sees every visitor as one address and one person's failed attempts lock everyone out. Accepts a hop count, `true`, or an Express address string. |
| `CONDITIONS_FETCH` | `true` (default) to allow the server to fetch live weather (Open-Meteo) and tides (NOAA). Set `false` to disable server-side outbound fetches (e.g. in an air-gapped deployment). |

The users store (`users.json`) is deployment state, not data — keep it on its own
volume and **back it up**; it's the one thing the data repo can't regenerate.

## Optional: connect an AI Purser

Ship's Log can optionally connect to a self-hosted, OpenAI-compatible AI agent
that acts as the boat's "Purser" — an in-app chat that knows who is talking to it
and can answer questions about the boat, the voyage, or anything else you teach it.
This is entirely optional and owner-authorized.

**Off by default.** With `ASSISTANT_URL` unset the feature is entirely absent — no
nav item, no route, and `/api/me` returns `assistant.enabled: false`. The app is
fully functional without it. To run with no Purser at all, simply leave
`ASSISTANT_URL` unset (the default).

**Demo mode shows a preview instead.** The assistant is always off in demo mode
(`config.assistant` requires a non-demo deployment), so rather than hide the
feature entirely, `/assistant` renders a **scripted preview**: a sample
conversation in the real chat furniture, plus a composer that replies with one
honest canned line. It never calls the API. This is presentation only — connecting
a real agent still requires `ASSISTANT_URL` on a non-demo deployment.

**No placeholder secret needed.** `deploy/compose.yml` mounts the box's `secrets/`
directory; the Purser key is only read when `ASSISTANT_API_KEY_FILE` names a file
in it, so leave it blank when the Purser is off.

**Prerequisites.** You need a self-hosted agent that exposes an OpenAI-compatible
HTTP endpoint (`POST /v1/chat/completions` with streaming). The agent can run on
the same host, another container, or a nearby machine. Any OpenAI-compatible
server works; [Nous Research Hermes](https://huggingface.co/NousResearch) agents
with the Hermes-style API server are one example.

**Who configures what.** Ship's Log and the agent are two programs with two
separate configs:

| | Ship's Log (`.env`) | The agent (e.g. Hermes's own config) |
|---|---|---|
| Owns | Where the agent is, and the key to its door | Which LLM and provider, the provider's API key, tools, skills, its clone of the data repo, conversation memory |
| Changes when | You move the agent or rotate its key | You switch models (DeepSeek → Claude, …) or teach it something |

`ASSISTANT_API_KEY` is the **agent's** key — the password its API server
demands — **not** your LLM provider's key (Anthropic, OpenAI, OpenRouter, …).
That key lives only in the agent. Switching models is an agent-side change; the
Ship's Log `.env` stays the same.

**Point `ASSISTANT_URL` at the agent, never at an LLM provider directly.** The
app sends only the current message plus who is speaking; it does not send the
earlier turns, the dataset, or any tools. Memory (keyed by the session id), the
data-repo tools that write trips and maintenance items, and the commit/push all
live in the agent. Aimed at a bare model API such as `https://api.anthropic.com`,
the Purser still answers, but it forgets every previous message and cannot
publish anything.

**Configuration.** With a Hermes agent on the Docker host, this is all `.env`
needs (8642 is Hermes's API-server port; use yours):

```
ASSISTANT_URL=http://host.docker.internal:8642
ASSISTANT_API_KEY=<the API key from your agent's API-server config>
```

The full set, all read by `src/server/config.ts`. A variable set to an empty
value counts as unset, so a blank line in `.env` falls back to the default:

| Variable | Purpose |
|---|---|
| `ASSISTANT_URL` | **Required.** Base URL of the agent. Setting this enables the feature. |
| `ASSISTANT_API_KEY` | Bearer token the agent's API server requires. Or supply `ASSISTANT_API_KEY_FILE` (a file under `secrets/`; preferred). |
| `ASSISTANT_LABEL` | Optional. UI label for the nav item and page (default: `Ask the Purser`). |
| `ASSISTANT_SESSION_ID` | Optional. Shared conversation id for the communal thread (default: `shiplog`). |
| `ASSISTANT_MODEL` | **Leave unset with Hermes**, which ignores it and runs whatever model its own config names (it only echoes the string back). Only for a generic OpenAI-compatible server that picks the model by name (default: `default`). |

**Container→host networking.** When the agent runs on the Docker host (the common
case), the app container reaches it via `host.docker.internal`. The compose file
already wires `extra_hosts: host.docker.internal:host-gateway` for you, which is
why `ASSISTANT_URL` above uses that hostname.

**Security.** Keep the agent port reachable by the container but **not publicly
exposed** — block it at the host firewall. The Pangolin tunnel only fronts Ship's
Log itself, not the agent. Set `ASSISTANT_API_KEY` if the agent supports it.
**Identity is server-derived**: the app injects the verified session username into
every request; a crew member cannot impersonate the owner, and guests never reach
the feature (it is owner + crew only).

**Per-crew memory (Hermes agents).** The app sends an `X-Hermes-Session-Key`
header equal to the logged-in username. A Hermes agent uses this to maintain a
separate long-term memory model per person, so crew members get responses shaped
to their own history with the boat. Non-Hermes agents ignore the header — the
chat still works fine.

**Cost note.** The assistant chat is intentionally not cost-redacted. The agent
receives free-text messages and returns free-text responses; it does not receive
dataset JSON. If a crew member asks it a cost question it may answer based on
whatever the agent was trained on — the owner accepted this by enabling the
feature. The normal app pages remain server-side redacted for crew and guests.

**Visual inspection (Phase 2).** The chat composer lets you attach a photo alongside
your message — for example, a shot of a possibly-frayed line or a corroded fitting.
The server compresses the image (reusing the same pipeline as the photo log:
longest edge ≤ 2048 px, JPEG) and forwards it to the agent as an `image_url` content
part so the agent can *see* it and reason about what it shows. The agent can then
act through its data-repo tools as usual — for example, opening a maintenance item.
Chat photos are used only as vision input for that turn and are **not persisted** as
files by the app (the agent may persist to the data repo if it logs maintenance).

> **Vision model required.** The configured agent model must support image input.
> A text-only model will silently ignore the attached photo. Verify your model's
> vision capability before relying on photo-based queries.

## Development

```bash
npm test            # full Vitest suite (server/data in node, UI in jsdom)
npm run typecheck   # tsc for both the server and the UI
npm run dev         # API on :8080 (watch mode)
npm run dev:ui      # Vite dev server on :5173, proxying /api + /photos + /files → :8080
```

For UI work, run `npm run dev` and `npm run dev:ui` together — the SPA develops
against the real server in demo mode. `npm run build:ui` produces the production
bundle the server serves itself.

Run `npm run check` (type check, tests, SPA build) before you call a change done,
and `npm run tidy` to remove any local containers, networks and volumes this
project started. Conventions (the layout rules and the cost-redaction invariant) live in
[`CLAUDE.md`](CLAUDE.md); the design and rationale are in
[`docs/superpowers/specs/`](docs/superpowers/specs/).

### Layout

```
src/data/    headless data layer — parse/serialize records, schemas, cross-links,
             derived views (overdue/due), search. The only thing the server imports.
src/server/  the REST API — auth, server-side redaction, the single serialized
             writer, the git/sync engine, photo + static-file serving.
src/ui/      the SPA (Vite + React + TS) — a pure API client; the design system in
             styles/app.css is ported from the original prototype (docs/prototype/).
demo/        the populated "Valkyrie" sample dataset (used by tests + demo mode).
data-template/  the empty seed you copy to start your own private data repo —
             ships AGENTS.md, SCHEMA.md, and the complete-trip Cowork skill.
docs/        design spec, deploy checklist, and the prototype design source.
```

## Status & license

The app is feature-complete and covered by a green test suite (data layer, REST
API + auth + redaction, the SPA, the git sync engine, and the Cowork tooling). What
remains is operator work for *your* deployment — see the deploy checklist.

Released under the ISC license. Built with [Claude Code](https://claude.com/claude-code).
