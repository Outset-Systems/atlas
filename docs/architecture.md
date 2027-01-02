# Architecture

This page is for contributors. It describes the code as it is, file by file,
so you can find where a change belongs. User-facing setup is in
[install.md](install.md); every setting is in
[configuration.md](configuration.md).

The Atlas is a Flask 3 app served by gunicorn, plus a front end of plain
JavaScript modules with no build step. It keeps its state in files under
`/data` (or, optionally, a SQL database). Marker health comes from Uptime Kuma,
a UniFi controller or Atlas's own checks, and tripwires from a webhook or a
decoy feed; Prometheus and Loki fill the cards' vitals and charts. All of them
are read only when they are configured.

The tree below names the main files. [Where each area lives](#where-each-area-lives)
groups every module by what it does.

```
Web/                  the app (this is what the image runs)
  app.py              the app factory, create_app()
  settings.py         environment variables, read in one place
  envnames.py         reads a setting with its default, and a secret from NAME or NAME_FILE
  api/status.py       /api/status and /api/manifest
  api/v2/             the HTTP API, one blueprint at /api/v2/
  views.py            the map page, the world map's tiles, map images, staged reports
  reports.py          serves the staged security report
  auth_routes.py      the sign-in page and the first-admin bootstrap
  atlas_auth.py       the auth gate for all four modes
  hub_auth/           signed hub identity (HMAC tokens), standalone defaults
  accounts.py         local accounts, TOTP, throttle, audit (SQLite)
  ldap_backend.py     LDAPS sign-in
  oidc_backend.py     OpenID Connect single sign-on
  security.py         the write gate (same-origin proof + admin check)
  redaction.py        per-viewer filtering of the dataset
  labdata.py          the read path (cached, validated, hot-reloaded)
  dataset/            the write path (typed ops, strict validation, revisions)
  overlays.py         positions.json and rack.json merged over the dataset
  layoutgrid.py       where an imported host lands on the map (no database imports)
  schema.py           the field catalogue: what the dataset is
  validation.py       the catalogue applied to a dataset
  store/              SQLAlchemy models for the db backend
  migrations/         Alembic migrations for the db backend
  signals.py          the signals hub: builds the enabled sources and merges their feeds
  engines/            one module per live-health source (the adapters), plus what they share
  upstreams/          the outside services sites rely on: what is charted, the asking, the verdict
  watch.py            Atlas's own checks, each on its own schedule
  alerts.py           alert rules: what to say and when
  alert_send.py       sends an alert, through one kind of destination in senders/
  tripwires.py        the tripwires webhook and the trips it records
  renewals.py         what is paid for and the day it renews
  threats/            machines' packages, the vulnerabilities matched to them, acceptances
  threats_feeds.py    OSV and the KEV catalogue: the only calls THREATS makes out
  premises.py         where things stand: site, building, floor, room, desk
  integrations.py     Sources/Realm settings saved from the Settings screen
  auth_config.py      Directory settings saved from the Settings screen
  crypto_at_rest.py   the master key and Fernet encryption
  theme.py, themes/   the words and emblems that describe one lab
  templates/          index.html (the map) and the parts it includes (_*.html), login.html
  static/             CSS, fonts, icons, map art, JavaScript modules
  cli.py              the command line: imports, exports, accounts, relay tokens, MCP over stdio
  importers/          one module per system an Atlas reads, plus nmap, CSV and lease parsers
  connections.py      the registry of those systems
  provenance.py       who charted a host, and whether a person has checked it
  api_tokens.py       API tokens: the gate, the kinds, the network binding, the limit
  token_log.py        what each token read (token-reads.jsonl)
  mcp_tools.py        the tools an AI agent may call (the endpoint is api/v2/mcp.py)
  openapi.py          builds the OpenAPI document for what a token can read
  chart_catalogue.py  the chart windows, and the catalogue the chart packs make
  sla_report.py       the uptime report: the sums, the CSV and the page that prints
  chart_packs.py      reads the chart packs (chartpacks/ and the data directory's) and refuses a bad one
relay/                optional push agent that runs on another machine
demo-lab/             the invented demo lab
```

## Where each area lives

Every Python module under `Web/`, grouped by what it does. The sections after
this one explain how the main ones work together.

| Area | Modules |
|---|---|
| Serving the page | `app.py` (the factory), `context.py` (the objects routes share), `settings.py` and `envnames.py` (settings), `views.py` (the page, `/world-tiles`, map images, reports), `reports.py` and `demoreports.py` (the staged reports, and the demo lab's invented ones), `theme.py`, `errors.py` (the one shape of a JSON error), `trusted_proxy.py`, `metrics.py`, `gunicorn.conf.py` |
| Sign-in and who sees what | `atlas_auth.py` (the gate), `auth_routes.py` (the sign-in page and the single sign-on round trip), `accounts.py`, `ldap_backend.py`, `oidc_backend.py`, `hub_auth/`, `auth_config.py`, `security.py` (the write gate), `redaction.py` (per-viewer filtering), `crypto_at_rest.py` |
| The map's data | `schema.py` and `validation.py` (the field catalogue and its rules), `labdata.py` (read), `dataset/` (write), `store/` and `migrations/` (the db backend), `overlays.py`, `layoutgrid.py`, `provenance.py`, `jsonio.py` (atomic JSON writes), `jsonstore.py` (one small JSON file under its own lock), `filelock.py`, `jsonl_log.py` (a capped JSON-lines log: the alert delivery log and the token read log) |
| Places in the world | `premises.py` (the tree of sites, buildings, floors, rooms and desks), `addresslookup.py` (a site's address to coordinates, when a lookup service is set), `worldsurvey.py` (a map picture drawn from OpenStreetMap buildings), `worldtiles.py` (the street map's 3D tiles, cut round every placed site), `worldbuildings.py` (Overture's building outlines put in those tiles in the street map's place), `outbound.py` (the one no-redirect, size-capped fetch those three make), `mapart.py` (uploaded map pictures and styles), `starters.py` (starting maps an empty Atlas can begin from) |
| Wiring and names | `topology.py` (the wiring as a graph: paths to the head, the connections sheet), `topology_layout.py` (where an admin put each card on the WIRING canvas), `names.py` (every DNS name the map uses and what it is meant to be), `renames.py` (when a service is renamed, moves the collections, repair windows and alert rules that name it; off unless the map turns it on), `certs.py` (days left on a certificate) |
| Live health | `signals.py` and `engines/` (the sources and the merged feed), `watch.py` (Atlas's own checks), `shadow.py` (those checks counted beside Kuma's monitors), `diagnose.py` (one host asked as a chain, "where does it break?"), `upstreams/` (the outside services sites rely on), `annalist.py` (the background poll), `events.py` (the event history), `dependencies.py`, `heartbeats.py` and `maintenance.py` (scheduled jobs and repair windows) |
| What the page reads | `overview.py` (OVERVIEW's facts), `roster_query.py` (filter, sort and page for the hosts table), `favourite_opens.py` (how often each favourite is opened), `chart_catalogue.py` and `demofigures.py` (charts, and the demo lab's invented ones), `embeddable.py` (may this service be shown in a pane?), `whois.py` |
| Alerts, tripwires, renewals | `alerts.py` (state and reading rules, the digest, what a message may say), `prom_vitals.py` (shared Prometheus instance vetting and batched instant queries for CPU, memory and disk), `alert_send.py` (the allow-list, the send, the delivery log), `senders/` (one module per kind of destination: ntfy, Gotify, webhook, Discord, Slack, email), `tripwires.py`, `renewals.py` |
| Bringing things in | `connections.py` and `importers/` (systems an Atlas reads, for review), `discovery.py` (scans, leases and the survey inbox), `suggest.py` (a suggested type for a found device), `ingest.py` (the relay's token gate and limits), `relayed.py` (the last snapshot a relay pushed for review), `integrations.py` (source settings saved from the page) |
| Scripts and AI agents | `api_tokens.py`, `token_log.py`, `cloud_view.py` (the reduced view a cloud token reads), `mcp_tools.py`, `mcp_stdio.py` (`cli.py mcp`, a pipe to the endpoint), `openapi.py`, `cli.py` |
| The app manifest and calendar | `outset_manifest.py` (builds and checks `/api/manifest`), `outset_calendar.py` (lays out one day of scheduled blocks for the CALENDAR) |

The front end is grouped the same way under [The front end](#the-front-end).

## The request path

```mermaid
flowchart LR
    B[Browser] -->|https| P[Reverse proxy<br/>TLS, X-Forwarded-*]
    P -->|http :5006| G[gunicorn<br/>2 workers x 4 threads]
    G --> PF[TrustedProxyFix<br/>X-Forwarded-Proto,<br/>named proxies only]
    PF --> M[metrics hooks<br/>/metrics, bearer token]
    M --> GATE{atlas_auth gate<br/>by ATLAS_AUTH_MODE}
    GATE -->|exempt: /api/status,<br/>/api/v2/health, /static/,<br/>/api/v2/ingest/| R
    GATE -->|session, hub token,<br/>or standalone| R[Blueprints<br/>views, auth_routes,<br/>api.status, api.v2]
    GATE -->|no identity| L[401 / redirect to<br/>/auth/login]
    R --> W[security.py<br/>write gate]
    R --> CTX[AtlasContext<br/>reader, store,<br/>overlays, signals]
    W --> CTX
    CTX --> D[(/data files<br/>or SQL db)]
    CTX --> S[signals hub]
    S --> X[Prometheus, Loki,<br/>Kuma, decoys, relay]
    R --> AR[after_request<br/>security headers + CSP]
    AR --> B
```

1. **gunicorn** runs `app:app` with two workers and four threads each
   (the Dockerfile's `public` stage sets this). `gunicorn.conf.py` starts the background
   poller in each worker and tells prometheus_client when a worker exits.
2. **TrustedProxyFix** (`trusted_proxy.py`) applies werkzeug's ProxyFix
   for `X-Forwarded-Proto` only, and only when the socket peer is one of the
   proxies named in `ATLAS_TRUSTED_PROXIES`, so `request.host_url` knows the
   browser is on https. From any other peer every `X-Forwarded-*` and
   `Forwarded` header is dropped before the app sees it. It deliberately does
   not rewrite the client address; that is `atlas_auth.client_ip()`, which
   believes `X-Forwarded-For` only from the same named proxies.
3. **metrics.py** wraps every request to count it, and serves `/metrics` to
   a bearer token (404 without one).
4. **The gate**, `atlas_auth.require_atlas_auth`, runs before every request.
   A short list of exact paths and prefixes is exempt (health, status,
   manifest, static files, the relay ingest prefix which checks its own
   token). Everything else needs an identity for the configured mode, see
   [Auth modes and the gate](#auth-modes-and-the-gate).
5. **Blueprints** answer. Every write route also passes `security.py`.
6. **after_request** in `app.py` adds `X-Content-Type-Options`,
   `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control` for HTML, and
   the Content Security Policy.

## The app factory

`app.py` builds the app in `create_app()` and exposes `app = create_app()`
for gunicorn. Configuration is read from `settings.py`, which collects nearly
every environment variable in one module. Values are constants resolved at
import, except a few functions that read live because a test or the Settings
screen changes them at runtime (`auth_mode()`, `mfa_required()`,
`beat_token()`, `embed_hosts()` and friends).

`create_app()` does, in order:

1. Builds the **reader** (`labdata.build`) and **store**
   (`dataset.build_store`) for the configured backend, the two **overlays**,
   and the **signals hub**, and hangs them on
   `app.extensions["atlas"]` as an `AtlasContext` (`context.py`). Routes reach
   them with `context.atlas()`, never module globals, which is what lets the
   test suite build several apps with different settings in one process.
2. Configures sessions if the mode has them (`accounts`, `hybrid`): the
   signing key (env, file, or generated once into `/data/secrets/`), cookie
   name `atlas_session`, `SameSite=Lax`, `HttpOnly`, `Secure` unless
   `ATLAS_INSECURE_COOKIES=1`.
3. Registers metrics, then the gate, then the sign-in blueprint (sessions
   only) and runs the first-admin bootstrap, then `views`, `api.status` and
   the v2 API.
4. Installs the template context (theme, brand, version) and the security
   headers.
5. Logs a security warning if it is running in `standalone` mode without
   `ATLAS_ALLOW_INSECURE=1`.

Logging uses a logger tree, `atlas.<layer>.<module>` (`atlas.web`,
`atlas.api`, `atlas.auth`, `atlas.data`, `atlas.io`, `atlas.live`), so
`ATLAS_LOG_LEVELS` can turn up one layer. The release suite holds
the convention.

## The v2 API

`api/v2/__init__.py` defines one blueprint at `/api/v2/` and imports a module
per surface, each attaching routes to it:

| Module | Routes |
|---|---|
| `health.py` | `/health` (anonymous; same payload as `/api/status`) |
| `reads.py` | `/lab-data` (the dataset as this viewer may see it), `/maps` |
| `writes.py` | `/positions`, `/rack` (layout overlays) |
| `feeds.py` | `/signals`, `/rites`, `/events` |
| `roster.py` | `/places/roster` (one row per host this viewer may see, from the redacted map and the redacted live feed) |
| `checks.py` | `/checks/<key>` (one check's last answer, cut like the feed), `/admin/checks/run` (ask one check now; admin) and `/admin/diagnose` (ask one host's chain; admin). The logic is plain functions in `Web/watch.py` and `Web/diagnose.py` |
| `admin_shadow.py` | `/admin/shadow` (how often Atlas's own checks agreed with Kuma's monitors; `Web/shadow.py`) |
| `overview.py` | `/overview` (OVERVIEW's facts from the redacted map and live feed; they are built in `Web/overview.py`, which `atlas_overview` reads too) |
| `favourites.py` | `/favourites/open` (the page reports that a favourite was opened, so OVERVIEW can list the most used first) |
| `names.py` | `/names` (every DNS name the viewer's map uses; `Web/names.py`) |
| `topology_layout.py`, `topology_sheet.py` | `/topology/layout` (where an admin put each card on the WIRING canvas) and `/topology/connections.csv` (the connections sheet) |
| `probes.py` | `/embeddable` (may this URL be framed?), `/whois` |
| `beat.py` | `/rites/<key>/beat` (a job reports that it ran) |
| `admin.py` | `/admin/*`, the editor: ops, revisions and revert, maintenance. Also the admins-only gate and what the other admin modules share |
| `admin_discovery.py` | `/admin/discovery*`, `/admin/import/csv`: scans, leases, the survey inbox and the CSV import |
| `admin_mapart.py` | `/admin/map-art*`: map images and the map built from OpenStreetMap |
| `admin_starters.py` | `/admin/starters*`: the starting maps, and beginning an empty Atlas from one |
| `admin_alerts.py` | `/admin/alerts*`: rules, the digest, destinations, a test send and the delivery log |
| `admin_renewals.py` | `/admin/renewals*`: the renewals list, its CSV import and export |
| `admin_threats.py` | `/admin/threats*`: what each machine is exposed to, acceptances; `/ingest/packages`: the collectors' reports |
| `admin_directory.py` | `/admin/auth*`: who may sign in and who is an admin |
| `admin_sources.py` | `/admin/integrations*`, `/admin/deployment`: the live sources, a test of each, the read-only Deployment view |
| `admin_connections.py` | `/admin/tokens*`, `/admin/connections*`: API tokens and what each one read, and the systems an Atlas reads (test, review, import) |
| `mcp.py`, `reference.py` | `/mcp` (the MCP endpoint) and `/openapi.json` (the API reference) |
| `accounts_v2.py` | `/auth/*`: sign-in, MFA, password (sessions only) |
| `accounts_admin.py` | `/auth/users*`, `/auth/audit`: user management and the sign-in audit (admins only, sessions only) |
| `sites.py` | `/sites/*` (db backend only) |
| `ingest_v2.py` | `/ingest/{signals,inventory,observed,hyperv}` (`ATLAS_INGEST_ENABLED=1`; all but `hyperv` need the db backend) |
| `tripwires.py` | `/ingest/tripwires` (the tripwires webhook, either backend, `ATLAS_TRIPWIRES_WEBHOOK=1`), `/tripwires` and `/tripwires/setup` (admin) |
| `vitals.py`, `charts.py` | card vitals and charts from Prometheus and Loki |
| `manifest.py` | `/manifest`, `/calendar` |
| `trust.py` | `/trust` (an admin-only proxy-trust view generated at build; answers 503 until a `Web/trust.json` is built into the image) |
| `auth.py`, `schemas.py` | not routes: the authorisation adapter and the pydantic bodies |

Two rules hold across the API:

- **The URL map is the same in every mode.** A surface that only exists in
  some configurations (sites, ingest, accounts) answers 404 per request
  rather than being left unregistered. The release suite
  asserts over the URL map.
- **v2 adds no gate of its own.** Authentication is the app-wide gate;
  authorisation goes through `api/v2/auth.py`, an adapter over
  `security.py`, `redaction.py` and `atlas_auth.py`. `EXEMPT_PATHS` is the
  single list of anonymous v2 paths and is a tuple of literals on purpose,
  so adding one shows up in review.

`/api/status` and `/api/manifest` are the only API paths outside `/api/v2/`.
The other routes outside it are pages and files: `/` (the map), `/world-tiles`,
`/map-art/<name>` and `/report/<name>` in `views.py`, `/auth/login`,
`/auth/oidc/start` and `/auth/oidc/callback` in `auth_routes.py`, and
`/metrics`. [api.md](api.md#every-other-route) lists every route.

## The data layer

### The dataset

The map is one document: `meta`, `zones`, `nodes`, `routes`, and further
collections for services, racks, prefixes, scheduled jobs (`rites`),
certificates and so on. `schema.py` is the field catalogue that defines it.
The same catalogue drives `validation.py` and the editor forms in the
browser (`static/js/editor/form.js`), so adding a field is one change.

**Read path, `labdata.py`.** `FileLabData` reads `ATLAS_DATA`, caches it,
re-reads when the file's mtime changes, and validates in **warning** mode: a
hand-edited file renders as much as it can, logs each problem, reports the
count in `X-Atlas-Data-Problems`, and marks `/api/status` unhealthy. With no
file it serves the fallback (`ATLAS_FALLBACK`): an empty, valid dataset or the
one bundled in the image. `DbLabData` answers the same
`get() -> (data, mtime, problems)` contract from the database.

**Write path, `dataset/`.** Every edit is a list of typed operations
(`upsert`, `insert`, `delete`, `move`, `review`), never a whole document. The
store applies them to a copy, validates the result in **strict** mode and
refuses the write whole if it would add problems. It checks the client's
version to refuse a write made against a stale copy (`ConflictError`), takes
a file lock (`filelock.py`), writes atomically (`jsonio.write_json_atomic`),
snapshots the previous document into `revisions/`, and appends the change to a
journal. `revisions()` and `revert()` are the change log and undo, and the
last 50 snapshots are kept. The ops
engine mutates a plain dict, so file and db backends cannot disagree about
what an edit means.

**Overlays, `overlays.py`.** `positions.json` (marker positions) and
`rack.json` (rack slots) are per-deployment layout, kept outside the dataset
and merged over it at serve time. The overlay wins; when the editor writes a
host's position it clears the overlay entry so the edit is not undone. Overlay
writes make no revision, so the change log cannot undo them.

**Redaction, `redaction.py`.** Any node or service link with
`require_group` is visible only to viewers in that group. The dataset is
filtered per viewer before it is served, and responses vary on the viewer.

### The db backend

Experimental: no deployment runs on it yet, and the file backend is the one
in daily use.

`ATLAS_DATA_BACKEND=db` stores the same dataset in SQLAlchemy models
(`store/models.py`: sites, zones, nodes and the rest), so one instance can
hold several sites and accept pushes from relay agents. Schema changes are
Alembic migrations in `migrations/versions/`. `cli.py import-json` and
`export` move a dataset between the two backends (`import-json --keep-stamps`
keeps each host's record of who charted and checked it), and a round-trip test
guards that export renders exactly like the file it came from.

### Other files under `/data`

`events.py` (event history), `heartbeats.py` (scheduled-job beats and the
drop directory), `maintenance.py` (planned windows), `discovery.py` and
`importers/` (scans and imports, recorded as observations for drift),
`mapart.py` (uploaded map images), `accounts.py` (`accounts.db`),
`upstreams/store.py` and `upstreams/probes.py` (`upstreams.json`,
`upstream-checks.json`),
`integrations.py` and `auth_config.py` (settings saved from the UI), and
`crypto_at_rest.py` (the master key under `secrets/`).

Some things an admin sets are kept in files of their own and are not map
data, so a write to them makes no revision and they are in no export:
`alerts.py` (rules and destinations), `renewals.py`, `topology_layout.py`
(card positions on the WIRING canvas), `favourite_opens.py`, `tripwires.py`
(when each sender was last heard), `api_tokens.py` (token hashes) and
`relayed.py` (the last snapshot a relay pushed). The small ones share
`jsonstore.py`: read, change and write one JSON file under its own lock.

## Auth modes and the gate

`ATLAS_AUTH_MODE` is read live through `settings.auth_mode()`.

| Mode | What the gate accepts |
|---|---|
| `standalone` | Everything. There is no identity: the viewer sees everything, and a change is recorded as `standalone`. Writes are refused unless `ATLAS_ALLOW_INSECURE=1`. |
| `hub` | A valid signed token in the `ATLAS_HUB_AUTH_HEADER` header (`hub_auth/auth.py`, HMAC-SHA256 with `ATLAS_HUB_SECRET`, short expiry). `ATLAS_HUB_SECRET` (or `ATLAS_HUB_SECRET_FILE`) is required: without it the app refuses to start. Plain `X-Remote-*` headers are never believed. No sign-in page. |
| `accounts` | A Flask session for an account that still exists, is active, carries the account's current session epoch (bumped on password change), is inside the idle and absolute lifetimes, and is not halfway through MFA. Otherwise 401 for the API and a redirect to `/auth/login` for pages. |
| `hybrid` | A verified hub token if present, else an `accounts` session. Unsigned `X-Remote-*` headers are never accepted. Like `hub`, it refuses to start without `ATLAS_HUB_SECRET`; use `accounts` for sign-in only. |

Sign-in (`api/v2/accounts_v2.py`) tries the backends in
`ATLAS_AUTH_BACKENDS` order: `accounts.py` checks a werkzeug password hash
(scrypt, werkzeug's default; older `pbkdf2:` hashes still verify), and
`ldap_backend.py` binds to the directory as the user over LDAPS and mirrors
the identity into `accounts.db`. With `oidc` in the list, the sign-in page
also offers single sign-on: `auth_routes.py` starts the round trip
(`/auth/oidc/start`, `/auth/oidc/callback`) and `oidc_backend.py` runs the
authorization code flow with PKCE and checks the ID token. A throttle limits
failures per user and per client IP. TOTP secrets are encrypted with the
master key; the MFA policy is `ATLAS_MFA_REQUIRED`.

**Admin** means: in `accounts`, the account's admin flag (or membership of
`ATLAS_LDAP_ADMIN_GROUPS` for directory users, or of `ATLAS_OIDC_ADMIN_GROUPS`
for single sign-on users); with a hub identity, membership of
`ATLAS_ADMIN_GROUP`.

**API tokens** (`api_tokens.py`) are a separate door for scripts and AI
agents. A token reads a short list of paths and the MCP endpoint, never
writes, and sees what a viewer with no groups sees; a cloud token reads the
smaller view built in `cloud_view.py`. `token_log.py` records each read.
[api.md](api.md) is the contract.

**Writes** pass `security.py`, which needs both a same-origin proof (the
custom header `X-Atlas-Write`, which a cross-origin page cannot send without a
CORS preflight the app never answers, plus a `Sec-Fetch-Site` that is not
cross-site) and the admin check. A read-only instance (`ATLAS_READONLY`)
refuses every write regardless. Machine routes (the beat, ingest) carry their
own token checks instead.

## Signals and sources

`engines/` has one small adapter per source, a module each, and `signals.py`
imports them back under their old names: `PrometheusAdapter`,
`KumaAdapter` (Kuma's `/metrics`), `UniFiAdapter` (what is connected now, for
charted hosts no monitor watches), `ChecksAdapter` (built-in checks),
`DeceptionAdapter` (the decoy feed), `RelayAdapter` (the latest push stored by
ingest), `UpstreamAdapter` (what the upstream poller stored), `KomodoAdapter` (the
stack behind a charted service, in a `stacks` block that nothing reading health
looks at) and `StaticFileAdapter`. `ChecksAdapter` asks only the service URLs
charted on the map that name no Kuma monitor, and keeps its last round in
`checks.json` beside the dataset so two workers do not both ask.
Each request has a hard timeout (three seconds; six for UniFi) and an adapter **never raises**: any failure is
"no signal", so a dead source removes its markers and nothing else.
Kuma, the decoy feed and Prometheus make that request through one call,
`engines/runtime.py`'s `get`; the checks' round and the shadow counts take
their store's lock without waiting and write it through `filelock.writing_now`.
`SignalsHub` merges the enabled adapters into one feed cached for 30 seconds,
served at `/api/v2/signals`.

The sources are asked side by side, by one reader at a time, with no lock held
while they answer. Whoever reads meanwhile gets the feed before, if it is less
than two minutes past its time. A source that has not answered in 15 seconds is
silent in that feed, and is not asked again until it has finished. What it said
late stands in for it in the next feed, if that one comes late too.

Each source declares itself once, in `engines/registry.py`: its name, the
word NODES shows under "Watched by", the setting it needs, what it can give a
state for (a host, a service, a stone) and how it is built.
`integrations.SOURCES`, `integrations.SOURCE_NEEDS` and `signals._BUILDERS`
are read from that registry, so a new source is one module and one entry.

Which adapters exist is decided by `integrations.py`: the Settings screen's
saved values first, the environment second. The hub watches the settings
file's mtime and rebuilds its adapters when it changes, which is how a save in
one gunicorn worker reaches the other without a restart.

**Tripwires.** `tripwires.py` is the other half of the decoy story: honeypots
and canary tokens charted in `stones[]`, and trips arriving from any tool
through `POST /api/v2/ingest/tripwires` (OpenCanary, Canarytokens or a generic
`{tripwire_id, at, kind}`). The webhook shares the ingest prefix's gate
exemption but not its db requirement: a trip is matched to a stone, rebuilt
from an allow-list of short, cleaned fields (nothing the sender wrote is kept
verbatim), and appended to the event history as a `kind: tripwire` event,
coalesced while a storm lasts. `tripwires.json` beside it keeps when each
sender was last heard, the digests of bodies accepted in the last day (a
repeat is refused, as is a body too old to tell from one) and the scripts that
promised a heartbeat (one that goes silent is lost). `GET /api/v2/tripwires` merges those events with the
decoy feed's live `stones` into one admin-only read model, where a trip
nobody has acknowledged stays lit at any age and a stone no sender that could
speak for it is in contact with reads `unheard`, never quiet (the decoy feed
while it answers; a webhook sender once heard: none sends a heartbeat to age
it by); `redaction.py` and
`feeds.py` strip stones, trip events and the decoy source from every other
viewer.

`annalist.py` polls the feed in the background (every `ATLAS_ANNALS_POLL`
seconds) so the event history and missed-job checks advance even when nobody
has the map open. `events.py` records only state transitions, and
`dependencies.py` works out which hosts are unreachable because something in
front of them is down.

**Upstreams.** The outside services the sites rely on live in `upstreams/`. `catalog.py`
reads what the map charts and who relies on it, `statuspage.py` and
`m365_graph.py` read the vendors' answers, `probes.py` makes Atlas's own check
targets, `poller.py` does the asking, `store.py` keeps the schedule,
`verdict.py` says whose fault it is and `overlay.py` builds what the feed
carries. `api/v2/upstreams.py` serves it on two routes.

A thread in each gunicorn worker asks, while the `upstream` source is on; the
workers share two stores and a lock, so a vendor is asked once. `upstreams.json`
holds each feed's last answer and when it is next due, what each upstream's
vendor last said, and when each upstream entered its state. The vendor's last
word outlives its answer, so a feed that goes quiet after "down" is not taken
for a recovery. `upstream-checks.json` holds the checks, apart from
`checks.json`, so upstream checks run without the `checks` source and never
count as hosts or services.

The source (`engines/upstream.py`) hands the hub raw readings and judges
nothing. The verdict is decided in one place, when `api/v2/feeds.py` composes
the feed: after every source has spoken, so the relay's light is known, and
before `dependencies.py`, so a down upstream can explain a down host that
names it. Because it is decided there, a static feed's readings (the demo's)
are judged the same way. The annals, the alerts, OVERVIEW and the API all read
that one block. A viewer who does not see everything gets it without the
check's address, counting only their own hosts, and a cloud token gets none.

**Checks.** `watch.py` is the `checks` source: it asks only what the map
charts (a service's URL, or a check set on a host or a service), each on its
own interval, and never discovers anything. With the map's "Check beside
Kuma" on, `shadow.py` counts how often those checks agree with Kuma's
monitors without letting them reach the feed. `diagnose.py` answers "where
does it break?" for one host: it asks each thing on the host's path from
the head of the network down, and stops at the first step that fails.
`engines/authority.py` holds the rule for which source speaks for a thing
when more than one could.

**Alerts.** After each build of the feed the same poll calls `alerts.tick`,
which fetches any needed Prometheus instant readings (`prom_vitals.fetch_instant`)
before acquiring the alert state lock, then reads new events, judges reading
rules against built-in check answers (`watch.load`), hourly rollups
(`watch_history`) and the fetched Prometheus readings, and sends what a rule
asks for. `alerts.py` decides what to say and when; `alert_send.py` decides
whether
an address may be sent to (the `ATLAS_ALERT_HOSTS` allow-list, one pinned name
lookup) and writes the delivery log. Each kind of destination is one module in
`senders/` that declares its form fields and builds its message. A touched
tripwire, a certificate coming near lapsing and a renewal coming due send
through the same path.

## The front end

There is no bundler and no framework. `templates/index.html` loads one ES
module, `static/js/atlas.js`, which imports the rest. Server values reach the
page as a JSON data block (`<script type="application/json"
id="atlas-config">`), which `config.js` parses. The page's markup is in parts,
`templates/_*.html`, one a section, which `index.html` includes in the page's
order; a scene's part is named for its key (`_scene_path.html` is `data-scene="path"`).

```mermaid
flowchart TD
    IDX[index.html<br/>atlas-config JSON] --> ATLAS[atlas.js<br/>entry, boot order]
    ATLAS --> CFG[config.js<br/>CFG knobs, shared context A, helpers]
    ATLAS --> TABLE[table.js<br/>backdrop image]
    ATLAS --> CAM[camera.js]
    CAM --> CAMM[camera-model.js<br/>pure maths]
    ATLAS --> WORLD[world.js<br/>markers, labels, the Depths]
    WORLD --> PARTS[places.js, roads.js,<br/>constellation.js]
    WORLD --> PROJ[project.js]
    ATLAS --> WM[worldmap.js + premises.js<br/>sites, buildings, floors]
    ATLAS --> SHELL[rail.js + rails.js<br/>the rail, the status band]
    ATLAS --> VIEWS[views.js<br/>overview.js, nodes.js, topology.js]
    ATLAS --> UI[ui.js<br/>scene band, views menu, Settings, toasts]
    UI --> UIX[ui-index.js<br/>the Index drawer]
    ATLAS --> PAL[palette.js<br/>search]
    ATLAS --> CARD[card.js<br/>host card]
    ATLAS --> SIG[signals.js<br/>live health polling]
    ATLAS --> ACC[account.js<br/>Settings: account, users,<br/>directory, sources]
    ATLAS --> SCENES[scene modules]
    SCENES --> SCENE[scene.js<br/>makeScene shell]
    SCENES --> LEDGER[ledger.js + ipam.js]
    SCENES --> RACK[reliquary.js + armory3d.js<br/>+ rack-model.js]
    SCENES --> CAL[calendar.js + calendar-model.js]
    SCENES --> OTHER[path, seals, annals, renewals, stones,<br/>accounts-scene, trust, tribute]
    ATLAS --> GLASS[glass.js<br/>service in a pane]
    ATLAS --> ED[editor/index.js]
    ED --> EDP[panel.js, form.js,<br/>store.js, wizard.js]
    CFG -. shared by every module .-> SCENES
```

- **`config.js` is the shared context.** It exports `CFG` (every tuning knob
  plus the server's values: auth state, theme, version) and `A`, an object
  modules attach their public functions to (`A.buildWorld`, `A.openCard`,
  `A.refreshData` …). Modules call each other through `A`, not through
  imports, so load order is the only coupling and a missing module degrades to
  a no-op (`A.buildX?.()`). `tools/check-boot.mjs` checks that every function
  the boot sequence calls is defined somewhere.
- **Scenes** are full-screen views over the map (hardware, topology,
  addresses, the calendar, certificates, tripwires, the event history,
  renewals, accounts, the trust map, resources). `scene.js` provides
  `makeScene({ id, closeId, build, onClose })` so each module supplies only
  what it draws.
- **The rail** (`rail.js`, `rail-model.js`, `rail.css`) is the list of scenes
  stood on end at the side of the window: an icon per scene, its name on hover
  or with the rail unfolded. From a laptop up it is drawn in every theme; a
  phone keeps a band of tabs across the top. The map's own tools (the Atlas
  button, zoom, the network layer and the layer groups) are a second column.
- **The rails shell** (`rails.js`, `rails-model.js`, `static/themes/rails.css`)
  is the default look, chosen by the theme's `shell` key. It adds the status
  band across the top (the map's name, the clock, live status and counts) and
  a loading screen that ticks off each step, and puts the rail on the right
  and the map's tools on the left. Two buttons in the index's head fold the
  band into the index and swap the two side columns; the browser remembers
  both. `rails.js` does nothing in the `classic` shell.
- **Search** (`palette.js`, `palette-model.js`) is one command palette for
  hosts, places, services and scenes, opened with `/` or the search button beside
  the menu button.
- **Views** are chosen from the Atlas button (`views.js`, `views-model.js`):
  the map, overview, nodes and wiring. Nodes (`nodes.js` and its `nodes-*`
  parts) and wiring (the view `topology`: `topology.js` and its `topology-*`
  parts, where cables are drawn) stand in the map's place. On a wide screen
  overview (`overview.js`, `overview-model.js`) is drawn as panels over the
  live map; on a phone it is a page of its own. The TOPOLOGY scene on the rail
  is the tier diagram `path.js`, a different thing from the wiring view.
- **The world map** (`worldmap.js`, `worldmap-model.js`, `worldmap-ground.js`)
  is the top level of a map: every site where it is in the world, unless the
  map is set to stand on a picture. `worldmap-ground.js` loads the vendored
  MapLibre only when it is needed, draws streets from the tile file the
  server serves at `/world-tiles` when there is one, and moves the camera
  between its stops. `worldmap-style.js` holds what the map is drawn in, the
  globe's inks too, and `worldmap-buildings.js` finds and lights a site's own
  buildings; `worldmap-ink.js` gives it its colours by day and by night, and
  puts them on again when the pick changes. `worldmap-site.js` says what a site's blocks, the real building
  found for one and its core are, `worldmap-tree.js` says where a site's buildings and things
  stand on the tilted streets, `worldmap-ring.js` shapes the ring they
  stand in, and `worldmap-hearts.js` says what a thing pressed there hangs
  and where. `premises.js`, `premises-tree.js` (the tree as read, and the bar's fixed marks) and `premises-model.js` are the walk from a site to
  a building, a floor and a room. With no WebGL the flat level in
  `worldmap.js` stands alone. `worldmap.js` is the walk (the stops, the ways
  down and out, the paint), `worldmap-core.js` makes what stands at a site
  ready to draw, and `worldmap-edit.js` holds what is changed on the map from
  there: a building's box, the building picked for a site, hosts put at an
  empty one.
- **The map editor** (`map-editor.js` for the panel, `map-box.js` to draw a
  zoom map or a location, `map-resize.js`, `map-look.js`) changes how the map
  looks; `editor/` changes what is on it.
- **Pure models** (`camera-model.js`, `region-model.js`, `world-model.js`,
  `card-model.js`, `calendar-model.js`, `ipam.js`, `path-model.js`,
  `topology-model.js`, `connections-model.js`, `editor/form-model.js`,
  `project.js`, `rack-model.js` and the other `*-model.js` files) have no
  DOM access and are unit tested with node. Logic that decides something
  goes in a model; the module beside it draws.
- **The editor** (`editor/`) is inert unless the server rendered the page as
  editable. Every form submit is one atomic ops write, then the map redraws
  from the server's answer. `wizard.js` is guided setup, six steps drawn in the scenes' full-size frame; its first step, where an empty Atlas picks a map already drawn or a blank one, is `wizard-start.js`; the panel the steps draw in, with the source being set up in its right-hand column, is `wizard-panel.js`; what it knows with no DOM (the catalogue of sources, the one Review list, the order of the starting maps) is `wizard-model.js`.
- **Vendored libraries** live in `static/js/vendor/` (Chart.js, three.js and
  OrbitControls, MapLibre GL JS with PMTiles, and a calendar component), with
  their licences. Nothing is loaded from a CDN.
- All fetches use **relative** paths (`api/v2/...`), so the app does not need
  to know where it is mounted.

Where the rest of the page lives, by area. A `*-model.js` file beside a
module holds its rules with no DOM.

| Area | Modules |
|---|---|
| Boot and shared | `atlas.js`, `config.js`, `visit.js` (a look-only demo starts clean on every visit), `scheme.js` (light or dark), `words.js` (lore or standard words), `keys-model.js`, `login.js` (the sign-in page) |
| The map | `table.js` (the picture and map styles), `camera.js`, `world.js`, `places.js`, `roads.js`, `constellation.js`, `label-model.js`, `regions.js` (zoom maps) with `regions-art.js` (which regions each picture brings, and the pictures) and `plan-sheet.js` (the sheet a floor with no picture stands on, by day and by night), `signals.js` (live health), `decoys.js` (tripwires as a map layer), `card.js`, `glass.js` |
| Places in the world | `worldmap.js` with `worldmap-core.js` (what stands at a site, ready to draw) and `worldmap-edit.js` (what is changed on the map from there), `worldmap-ground.js` (the camera) with `worldmap-style.js` (what the map is drawn in) and `worldmap-buildings.js` (the buildings on it), `premises.js`, `location-set.js` (the box that asks where a thing stands), `locations-model.js`, `scene-places.js` (a scene shown by location) |
| The shell | `rail.js`, `rails.js`, `ui.js` (the scene band, the views menu, the Settings scene, toasts) with `ui-index.js` (the Index drawer), `palette.js`, `views.js`, `scene.js`, `fold.js` |
| OVERVIEW and NODES | `overview.js`; `nodes.js` with `nodes-table.js`, `nodes-cells.js`, `nodes-rail.js` (the sections down the table's side), `nodes-menu.js`, `nodes-forms.js`, `nodes-check.js`, `nodes-services.js`, `nodes-state.js`, `nodes-text.js`; the models `roster-model.js`, `menu-model.js`, `window-model.js`, `watch-model.js`, `favourite-model.js` |
| Upstreams | `overview-upstreams.js` with `overview-upstreams-model.js` (the OVERVIEW section and the detail panel), `upstream-tags.js` (the tag under a site's name) |
| WIRING | `topology.js` with `topology-canvas.js`, `topology-panel.js`, `topology-draw.js`, `topology-export.js`, `topology-diagnose.js`, `topology-locate.js`, `topology-state.js`, `topology-geometry.js`, `topology-model.js`, `topology-questions.js` |
| Alerts | `alert-rules.js` (a rule, made in NODES), `alert-setup.js` (Settings › Alerts), `alert-forms.js`, `alert-store.js`, `alerts-model.js` |
| Scenes | `reliquary.js`, `armory3d.js`, `rack-model.js` and `hardware-catalog.js` (HARDWARE), `tribute.js` (RESOURCES), `path.js` (TOPOLOGY), `ledger.js`, `ipam.js` and `names-model.js` (ADDRESSES), `calendar.js`, `seals.js` (certificates), `stones.js` and `tripwire-model.js` (TRIPWIRES), `annals.js` (the event history), `renewals.js`, `accounts-scene.js`, `trust.js` |
| Charts | `chronicle.js` (the two rows of charts above and below the map), `charts.js` (draws one), `whois.js` |
| Settings | `account.js` (your account, users, the directory, sources), `connections.js` and `connection-review.js` (API tokens, and the systems an Atlas reads), `alert-setup.js` |
| The editor | `editor/index.js`, `panel.js`, `form.js`, `form-extras.js`, `store.js`, `survey.js` (found devices waiting to be charted), `changes.js` (the change log and undo), `wizard.js` (guided setup) with `wizard-panel.js` and `wizard-start.js`, `desk-kit.js` |

## The Content Security Policy

Every response carries:

```
default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
base-uri 'none'; form-action 'self'; object-src 'none'; frame-src <computed>
```

There is **no inline script** and no `'unsafe-inline'` for scripts. Page data
travels in `type="application/json"` blocks, which browsers do not execute,
and all code is in files under `static/`. The sign-in page's script was moved
out of the template into `static/js/login.js` for this reason. If you add
behaviour, add it to a module; an inline `<script>` or `onclick=` attribute
will simply not run.

`style-src` allows inline styles because the JavaScript sets element styles
directly. `frame-src` is computed: `'self'`, the origins in
`ATLAS_EMBED_HOSTS`, and (with `ATLAS_EMBED_SERVICES=1`) the origins your
dataset links to, so the viewing glass can frame them. Because that list
describes your network, viewers who are not signed in get `frame-src 'self'`.
The value is memoised on the dataset's mtime.

Only HTML pages carry the dataset's origins; scripts, stylesheets and JSON
get `'self'` and `ATLAS_EMBED_HOSTS`, since a response's CSP governs only its
own document and only a page has frames. The dataset's part is capped at
24,000 characters (some 700 origins), keeping the origins the most links
point at, so a very large map never makes a header a browser or a proxy
refuses. `/api/v2/embeddable` answers "open it in a tab" for a service left
out, and the glass also takes a `frame-src` violation report as a refusal.

## The theme layer

Everything that names a particular lab (the app's name, the map image, the
wording of a few labels, per-host logos, which zones start folded) lives in
`Web/themes/<name>.json`, chosen by `ATLAS_THEME`. `theme.py` loads the
chosen theme merged over `plain.json`, so a theme lists only the keys it
changes and a key added to `plain.json` can never leave another theme with a
gap. Templates read `theme.T`; the browser gets `theme.client()` as
`CFG.THEME`. The public build ships `plain`, whose `shell` is `rails` with the
`rails.css` sheet, `classic`, which keeps the earlier layout, and `rails`,
an older name for what `plain` now is (see
[configuration](configuration.md#theme)).

## Checks

The release suite is not part of this tree (see
[CONTRIBUTING.md](CONTRIBUTING.md)). What runs here:

```sh
python -m compileall -q Web relay docs
node tools/check-boot.mjs Web/static/js    # the boot calls and every A.x( resolve
node tools/check-links.mjs Web/static/js   # every named import is an export
python tools/check-packages.py             # no known flaw in the locked packages
```
