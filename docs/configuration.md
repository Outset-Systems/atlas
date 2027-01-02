# Configuration reference

The Atlas is configured with environment variables. This page lists every
variable the app in `Web/` reads, grouped by feature. `docs/env-coverage.py`
checks this page against the code, so a variable added to the app without a
row here fails CI.

How to read the tables:

- **Default** is what the app uses when the variable is unset. "(unset)" means
  the feature is off until you set it.
- **Secret** variables can also be given as a file: set `NAME_FILE` to a path
  (for example a Docker secret under `/run/secrets/`) instead of `NAME`. When
  both are set, `NAME` wins. Only variables that list a `_FILE` variant accept
  one.
- **Settings screen** says whether an admin can change the value at runtime
  from the Settings panel in the app. A value saved there is stored in `/data`
  and **overrides** the environment until it is cleared. The Deployment section
  of the same panel lists every variable, the layer its value came from
  (settings file, environment or default) and the value, with secrets shown
  only as set or unset.
- Boolean variables are on when set to `1` unless the row says otherwise.

Most values are read once when the app starts, so changing an environment
variable needs a new container (`docker compose -f compose.public.yaml up -d`
after editing `.env`). Values changed on the Settings screen apply without a
restart.

## Core

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_BRAND` | `The Atlas` | The name shown on pages a visitor sees before signing in (the sign-in page). The map's own name comes from the theme, so the sign-in page does not reveal it. | no | no |
| `ATLAS_THEME` | `plain` | Which theme file in `Web/themes/` supplies the words and emblems that describe your lab. `plain` names nothing and draws the status band and side rails; `classic` keeps the earlier layout, with no status band. An unknown name falls back to `plain` and logs a warning. See [Theme](#theme). | no | no |
| `ATLAS_LOG_LEVEL` | `INFO` | Log level for the whole app (`DEBUG`, `INFO`, `WARNING`, `ERROR`), in any case. A level that does not exist is `INFO`, and the app says so at startup. | no | no |
| `ATLAS_LOG_LEVELS` | (unset) | Per-layer log levels, comma separated, for example `atlas.data=DEBUG,atlas.auth=WARNING`. Layers: `atlas.web`, `atlas.api`, `atlas.auth`, `atlas.data`, `atlas.io`, `atlas.live`, `atlas.settings`, and any module under them. Bad entries are ignored and logged. | no | no |
| `ATLAS_DEBUG` | (unset) | `1` turns on Flask debug mode for the development server (`python app.py`). Never set this in a container. | no | no |
| `ATLAS_GZIP` | `1` | Set to `0` to disable gzip, for example when a proxy handles compression. Atlas compresses static JS, CSS, SVG and JSON and HTML or JSON responses over 1 KiB for clients that accept gzip. Sign-in, token, cookie-setting, streamed and range responses stay uncompressed. | no | no |
| `ATLAS_HOST` | `0.0.0.0` | Bind address for the development server only. The container runs gunicorn, which binds `0.0.0.0:5006` regardless. | no | no |
| `ATLAS_PORT` | `5006` | Port for the development server only. In the container, change the published port in compose instead. | no | no |
| `ATLAS_READONLY` | depends on mode | `1` (or `true`, `yes`, `on`) refuses every write; `0` (or `false`, `no`, `off`) allows writes. A value that is neither is treated as read-only, and the app says so at startup. When unset or empty, `standalone` mode is read-only (it has no sign-in, so anyone who can reach the port would be an admin) unless `ATLAS_ALLOW_INSECURE=1`; `accounts`, `hybrid` and `hub` modes are writable and check admin rights per request. | no | no |
| `ATLAS_AGENT_LOG_DAYS` | `90` | How long a line of the token read log (`token-reads.jsonl` in the data directory) is kept. Every request an API token makes adds one: when, which token, from which address, the path or MCP tool, and the size and hash of the answer. At least `1`; anything else falls back to 90. | no | no |
| `ATLAS_AGENT_API` | (unset) | Whether API tokens and the MCP endpoint are served at all. Unset: off until an admin turns it on in Settings, Connections. `0`: off, and that screen cannot turn it on. `1`: on, until an admin turns it off there. While it is off the MCP endpoint answers 404, every token is refused, and none can be created. Tokens are kept, not revoked. | no | yes (Connections), unless `0` |
| `ATLAS_ALLOW_INSECURE` | (unset) | `1` acknowledges that `standalone` mode serves the whole map with no sign-in. It silences the startup security warning and makes standalone writable. Use only on loopback or a trusted network. Only the exact `1` turns it on: any other value (`true` included) leaves it off, and the app says so at startup. | no | no |

## Data and storage

Everything the app writes lives under the directory that holds the dataset,
`/data` by default. Mount a volume there. Most paths below default to a file
beside `ATLAS_DATA` and rarely need changing.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_DATA` | `/data/lab-data.json` | The dataset file (file backend). Its directory is the data directory every other default below is relative to, including the accounts store and the key files. | no | no |
| `ATLAS_DATA_BACKEND` | depends on data dir | Where the map is kept (`file` = one JSON file; `db` = SQLite or SQLAlchemy database). Explicit `file` or `db` always wins; any other value is refused at start. When unset or empty: (1) if `ATLAS_DATA` exists, `file`; (2) if no JSON map exists and the instance is read-only, `file`, unless a SQLite map is already there, which is served; (3) otherwise, `db`. If rule 1 picks `file` while a seeded SQLite database is also present beside it, Atlas logs one warning and shows it in Settings → Deployment. | no | no |
| `ATLAS_DB_URL` | `sqlite:///<data dir>/atlas.db` | SQLAlchemy URL for the `db` backend and for `cli.py`'s dataset, backup and importer commands (resolves to `sqlite:////data/atlas.db` when `ATLAS_DATA` is default). SQLite runs with `DELETE` journal mode (no WAL), `busy_timeout = 5000`, `0600` permissions and automatic locked Alembic migrations on start. A URL that carries a password is shown masked on the Settings screen. | treat as secret if it holds a password (no `_FILE` variant) | no |
| `ATLAS_MULTI_SITE` | (unset) | `1` turns on multi-site and DB-row relay features on the `db` backend: `/api/v2/sites*`, row-writing relay ingest (`/api/v2/ingest/signals`, `/inventory`, `/observed` with `SiteToken` auth), site-token auth on the tripwires webhook, and storing discovery sightings in `observed_nodes` (where `forget` is refused; ignore instead). Off by default so a single-site SQLite install opens no extra routes. Meaningful only on `db`; on `file` it changes nothing and Settings → Deployment says so. | no | no |
| `ATLAS_SITE` | `default` | Which site the `db` backend serves, and which site the `relay` signals source reads. Single-site installs leave it at `default`. | no | no |
| `ATLAS_FALLBACK` | `empty` | What an instance with no dataset shows. `empty`: an empty map that invites you to start charting. `bundled`: the dataset baked into the image (the public image bundles an invented demo lab, plus a demo status feed that colours it while no source is configured and the instance is unseeded). The first save writes your own copy to `ATLAS_DATA` and silences the demo feed. | no | no |
| `ATLAS_STARTERS` | (unset) | A folder of starting maps, read and never written: whole maps an **empty** Atlas can begin from, offered in guided setup. One folder per map, holding `starter.json` (`id`, `name`, `line`, `size`, `ground`), `lab-data*.json`, a `maps/` folder of its pictures, and optionally `world-tiles*.pmtiles`. The demo lab the public image bundles is always offered. A map that has anything charted is never offered one. | no | no |
| `ATLAS_STARTER` | (unset) | With `ATLAS_FALLBACK=bundled`, the id of the starting map an instance with no dataset shows instead of the image's own. Nothing is written. An id that names no starting map shows the empty map and logs an error, never another map. | no | no |
| `ATLAS_POSITIONS` | `<data dir>/positions.json` | Hand-placed marker positions, stored over the dataset. | no | no |
| `ATLAS_RACK` | `<data dir>/rack.json` | Rack layout overlay. | no | no |
| `ATLAS_TOPOLOGY_LAYOUT` | `<data dir>/topology-layout.json` | Where an admin put each card on the TOPOLOGY canvas, kept beside the dataset like marker positions. Not map data: no revision, no undo. Re-arrange empties it. | no | no |
| `ATLAS_REVISIONS` | `<data dir>/revisions` | Directory of dataset snapshots written on every change (the change log). | no | no |
| `ATLAS_OBSERVED` | `<data dir>/observed.json` | What discovery and scans observed, used for drift reports. | no | no |
| `ATLAS_EVENTS` | `<data dir>/events.json` | The event history (faults, recoveries, acknowledgements). | no | no |
| `ATLAS_REPORTS` | `<data dir>/reports` | Directory of generated reports the app serves. `/report/security` reads `security-report.md` there (admins only) and adds a section per security scene (TRIPWIRES, KNOWN FLAWS, ACCOUNTS) when it is opened. | no | no |
| `ATLAS_MAINTENANCE` | `<data dir>/maintenance.json` | Planned maintenance windows. | no | no |
| `ATLAS_RENEWALS_FILE` | `<data dir>/renewals.json` | RENEWALS: what is paid for (subscriptions, licences, domains, contracts), what it costs and the day it renews. Written from the RENEWALS scene by an admin, by hand or from a CSV. Not map data: never in an export, a revision or a token's read. Back it up with the data folder. | no | no |
| `ATLAS_THREATS_FILE` | `<data dir>/threats.db` | THREATS: each reporting machine's package list, the findings matched against it, the advisories and KEV catalogue read for them, and the acceptances an admin recorded. SQLite. Not map data: never in an export, a revision or a token's read. | no | no |
| `ATLAS_ACCOUNTS_SEEN_FILE` | `<data dir>/accounts-seen.db` | What Atlas last read of a Windows host's local accounts and admin-group members (Settings → Connections, Windows hosts), and of the directory's privileged groups and risky account flags (Directory), with when each was first and last seen and when it went. SQLite. Not the sign-in store (`ATLAS_ACCOUNTS_DB`), and not map data: never in an export, a revision or a token's read. | no | no |
| `ATLAS_MAPS` | `<data dir>/maps` | Uploaded map images. Images bundled in the image win over uploads with the same name. A `<image>.style.json` beside an image can name that map style and give it zoom regions, see below. | no | no |
| `ATLAS_WORLD_TILES` | (unset) | Path to one PMTiles file, cut round your sites, that the world map draws streets and buildings from. The world map is the ground a map stands on unless it is set to a picture (map editor, Map style). Atlas serves the file itself, so no outside map service is asked, and only to viewers who are given the sites' coordinates (admins, or everyone on an Atlas with no sign-in). Unset, the map editor's Build map and Fetch streets fetch a file round your placed sites into the data folder (`world-tiles.pmtiles`, single-site file or SQLite store); with neither, the world map stands on plain ground with only your own buildings. Set, Atlas never writes over it. | no | no |
| `ATLAS_ADDRESS_LOOKUP` | (unset) | URL of a Nominatim-style search service, for example your own Nominatim's `/search`. When set, an admin who saves a site with an address and no coordinates has them filled in. **The address is sent to that service**, so choose one whose terms you accept (the public OpenStreetMap Nominatim allows one request a second and asks for attribution). Unset, nothing is sent on save and coordinates are typed by hand. Typed coordinates are never overwritten; clear both to look a site up again. The map editor's **Build map** (under the 3D map) and a site's **Find** ask this service when it is set, and the public OpenStreetMap Nominatim when it is not, only when an admin presses them. | no | no |
| `ATLAS_ACCOUNTS_DB` | `<data dir>/accounts.db` | The SQLite accounts store (`accounts` and `hybrid` modes): users, password hashes, encrypted TOTP secrets, the sign-in audit log. | no | no |
| `ATLAS_AUTH_CONFIG` | `<data dir>/auth-config.json` | Where Directory settings saved on the Settings screen are stored. | no | no |
| `ATLAS_INTEGRATIONS` | `<data dir>/integrations.json` | Where Sources and Realm settings saved on the Settings screen are stored. Secrets in it are encrypted with the master key. | no | no |
| `ATLAS_SCROLL_ROOT` | (unset) | A path prefix trimmed off document paths (the `scroll` field on a host) when they are displayed. The full path is still copied. | no | yes (Realm) |

### Moving a map between JSON and SQLite

Set `ATLAS_DATA_BACKEND=db` in your deployment to move an existing JSON install onto SQLite:
a move is never inferred while `lab-data.json` is present.

**Moving from JSON (`file`) to SQLite (`db`):**
1. Back up `/data` first.
2. Import your JSON map into SQLite while keeping every host's review stamps:
   ```sh
   docker compose -f compose.public.yaml exec atlas \
     python cli.py import-json --keep-stamps /data/lab-data.json
   ```
   `lab-data.json` is left untouched on disk. Change history (`revisions/`), saved maps
   (`saved-map-*.json`), layout overlays (`positions.json`, `rack.json`,
   `topology-layout.json`) and single-site survey sightings (`observed.json`) stay in
   `/data` and are read identically by both stores.
3. Set `ATLAS_DATA_BACKEND=db` in `.env` and recreate the container (`up -d`). Confirm
   Settings → Deployment reports `SQLite`.

**Moving back from SQLite (`db`) to JSON (`file`):**
1. Export the map out of SQLite:
   ```sh
   docker compose -f compose.public.yaml exec atlas \
     python cli.py export -o /data/lab-data.json
   ```
   If `ATLAS_DATA_BACKEND` is unset on a new SQLite install, `cli.py export` refuses to
   overwrite `ATLAS_DATA` unless you set `ATLAS_DATA_BACKEND=db` first, export to another
   path, or pass `--force`, because the next start would serve that JSON file instead of
   the database.
2. Set `ATLAS_DATA_BACKEND=file` in `.env` and recreate the container (`up -d`).

**Backing up SQLite while Atlas runs:**
- `atlas.db` uses `DELETE` journal mode (no WAL sidecar files) and `0600` permissions, and
  lives at the top of `/data` beside `accounts.db` and the other stores.
- While stopped, a normal archive of `/data` captures the whole database cleanly.
- While running, take a hot snapshot with SQLite's online backup API:
  ```sh
  docker compose -f compose.public.yaml exec atlas \
    python cli.py backup /data/atlas-backup-$(date +%Y%m%d).db
  ```
  It refuses to overwrite an existing destination and writes the copy with mode `0600`.

### Keys the app generates

Two keys are created on first start if you do not supply them. Both live in
`<data dir>/secrets/` and must be backed up with the rest of `/data`.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_ENCRYPTION_KEY` | generated into `<data dir>/secrets/master.key` | The Fernet master key that encrypts TOTP secrets and the secrets saved on the Settings screen. **If you lose it, every enrolled TOTP secret and every saved integration secret becomes unreadable**: users must re-enroll MFA and you must re-enter the keys. If `ATLAS_ENCRYPTION_KEY_FILE` is set but the file is missing or empty, the app refuses to start rather than generate a different key. | yes, `ATLAS_ENCRYPTION_KEY_FILE` | no |
| `ATLAS_SECRET_KEY` | generated into `<data dir>/secrets/session.key` | Signs session cookies (`accounts` and `hybrid` modes). Changing it signs everyone out. | yes, `ATLAS_SECRET_KEY_FILE` | no |

## Authentication

`ATLAS_AUTH_MODE` picks one of four modes. The image and `compose.public.yaml`
default to `accounts`, so a new install always asks for sign-in; `standalone` is
the default only when you run the code directly from a checkout (development).

| Mode | Who can see the map | Sign-in |
|---|---|---|
| `standalone` | Anyone who can reach the port. Read-only unless `ATLAS_ALLOW_INSECURE=1`. | None. Use on loopback or a trusted network only. |
| `accounts` (image default) | Signed-in users. | The Atlas's own accounts (local passwords, optionally LDAPS and OpenID Connect single sign-on), with optional TOTP. |
| `hub` | Whoever an upstream single-sign-on gateway (the "hub") forwards. | Done by the hub, which sends a signed identity header. The Atlas has no sign-in page in this mode. |
| `hybrid` | Hub users, plus anyone who signs in with an Atlas account. | Hub identity when the signed header is present, the Atlas sign-in page when it is not. |

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_AUTH_MODE` | `accounts` in the image, `standalone` from a checkout | `standalone`, `accounts`, `hub` or `hybrid`. Any other value makes every gated request fail with a 500 (fail closed). | no | no |
| `ATLAS_ADMIN_GROUP` | `atlas-admins` | The group that makes a viewer an Atlas admin when the identity comes from the hub. Also the default for `ATLAS_LDAP_ADMIN_GROUPS` and `ATLAS_OIDC_ADMIN_GROUPS`. | no | no |
| `ATLAS_LINK_DEFAULT_GROUP` | (empty) | The group that sees a service link, and its favourite, when the link names no group of its own. Empty: every reader sees it. Hosts are unaffected and admins see everything. Give a link `*` as its group to show it to everyone. Read at start. | no | no |
| `ATLAS_TRUSTED_PROXIES` | (unset) | Comma-separated IPs or CIDRs of the reverse proxies whose `X-Forwarded-Proto` and `X-Forwarded-For` headers the app believes, for example `172.18.0.2` or `172.18.0.0/16`. `X-Forwarded-Proto` tells the app the browser is on https; `X-Forwarded-For` feeds the sign-in throttle, token network checks and the audit log. Unset trusts no proxy: forwarded headers are dropped and the socket peer is used. A bare number (a hop count) is refused and logged. See [install.md](install.md#put-it-behind-a-reverse-proxy). | no | no |
| `ATLAS_INSECURE_COOKIES` | (unset) | `1` (or `true`, `yes`) drops the `Secure` flag from the session cookie, for testing over plain http. Without it, most browsers discard the cookie on plain http to anything but `localhost`, and sign-in returns you to the sign-in page. Do not use behind TLS. | no | no |

### Standalone identity

In `standalone` mode there is no sign-in and no identity. Every viewer sees everything, and a change is recorded as made by `standalone`. The two names below are read by the hub gate's own fallback, which no standalone request reaches, so **setting them changes nothing**. They are listed because the code still names them.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_STANDALONE_USER` | `local` | Nothing. A standalone change is recorded as `standalone`. | no | no |
| `ATLAS_STANDALONE_GROUPS` | (empty) | Nothing. A standalone viewer has no groups and sees everything. | no | no |

### Accounts mode (and the sign-in half of hybrid)

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_BOOTSTRAP_ADMIN_USER` | `admin` when a bootstrap password is set | First run only: while there is no active admin, create this local admin at start (or promote the account if it already exists). Inert once any admin exists, so it is safe to leave set. With no admin and no bootstrap password in `accounts` mode, the log says how to create one. | no | no |
| `ATLAS_BOOTSTRAP_ADMIN_PASSWORD` | (unset) | The bootstrap admin's password, at least 12 characters. A shorter password is refused: the app logs an error and starts without an admin. Prefer the `_FILE` form. | yes, `ATLAS_BOOTSTRAP_ADMIN_PASSWORD_FILE` | no |
| `ATLAS_MFA_REQUIRED` | (empty) | Who must enroll TOTP before they can use the map: empty (nobody; anyone may enroll; also `0`, `false`, `no`, `off`), `all` (also `1`, `true`, `yes`, `on`), `admins`, or a sign-in source (`local`, `ldap` or `oidc`). Any other word requires it of everyone and is logged. Read live. | no | no |
| `ATLAS_LOGIN_MAX_USER` | `5` | Failed sign-ins allowed per user name within the window. | no | no |
| `ATLAS_LOGIN_MAX_IP` | `20` | Failed sign-ins allowed per client IP within the window. | no | no |
| `ATLAS_LOGIN_WINDOW_MIN` | `15` | The throttle window, in minutes. | no | no |
| `ATLAS_SESSION_IDLE_MIN` | `60` | A session ends after this many idle minutes. Idle means nobody has touched the page: an open tab that only refreshes itself does not count as use, so a wall display signs out. | no | no |
| `ATLAS_SESSION_ABS_HOURS` | `12` | A session ends this many hours after sign-in, active or not. | no | no |
| `ATLAS_AUTH_BACKENDS` | `local` | Sign-in backends: `local`, `ldap` and `oidc`, comma-separated, for example `local,oidc`. Passwords are tried against `local` and `ldap` in the order given. `ldap` is live only when `ATLAS_LDAP_URL` and `ATLAS_LDAP_BASE_DN` are also set; `oidc` adds a single sign-on button and is live only when `ATLAS_OIDC_ISSUER` and `ATLAS_OIDC_CLIENT_ID` are set. With `oidc` alone the password form is hidden. The settings screen saves an `oidc`-only list only while you are signed in through single sign-on as an admin. | no | yes (Directory) |

You can also manage accounts from the command line inside the container:
`python cli.py user-add <name> --admin`, `user-list`, `user-passwd`,
`user-mod` (promote, deactivate, reset MFA) and `user-del`.

### Passkeys (local accounts)

A local account can sign in with a passkey (WebAuthn): the sign-in page shows
"Sign in with a passkey", and Settings › Accounts › Account lists, adds and
removes them, beside the password and the authenticator app; each change asks for the
account's password. The device checks the person (fingerprint, face or device PIN)
every time, so a passkey sign-in counts as two factors: it skips the TOTP
code and satisfies `ATLAS_MFA_REQUIRED`. An account that must enroll a second
factor may add a passkey instead of TOTP. Once an account whose policy
requires a second factor has a passkey and no TOTP, its password alone no
longer signs it in.

- Passkeys need `ATLAS_PUBLIC_URL` set to the `https://` address people
  actually use, for example `https://atlas.example.com/` or
  `https://atlas.example.com/atlas/` (a sub-path is fine: a passkey belongs
  to the host name). They are off when it is unset, is `http://` (accepted
  for `localhost` only), or names an IP address; a browser that reaches the
  Atlas by any other name is not offered one. Changing the host name later
  strands every passkey made under the old one.
- Local accounts only. LDAP and single sign-on accounts keep signing in
  through their directory, which is checked at every sign-in; Atlas cannot
  ask the directory about an account without its password, so a passkey
  would outlive a disabled directory account.
- Adding or removing a passkey asks for the password (and a current code
  when TOTP is on) every time. An account holds at most 10. Removing one
  ends the account's other sessions. A new password (the account page, or
  `user-passwd`) removes every passkey; add yours again after. An admin's
  "Reset MFA" (or `user-mod --reset-mfa`) removes them too.
- Passkey sign-ins share the password form's throttle and audit log.
- The way back for an account locked out of its passkey (device lost, or
  the host name changed): an admin's "Reset MFA" or
  `python cli.py user-mod <name> --reset-mfa` removes its passkeys, and the
  password signs in again (where `ATLAS_MFA_REQUIRED` applies, it leads to
  enrolling a second factor first). Setting `ATLAS_PASSKEYS=0` lets the
  password through the same way for every account, without removing them.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_PASSKEYS` | (on) | `0` (or any no word) turns passkeys off even where `ATLAS_PUBLIC_URL` allows them. A word that is neither yes nor no also turns them off, and is logged. Read live. | no | no |

### LDAP (directory sign-in)

The Atlas binds to the directory as the user signing in. There is no service
account and no stored bind password. Only `ldaps://` is accepted; plain
`ldap://` is refused.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_LDAP_URL` | (unset) | Directory URL, for example `ldaps://dc.home.example:636`. | no | yes (Directory) |
| `ATLAS_LDAP_BASE_DN` | (unset) | Base DN, for example `DC=home,DC=example`. Group membership is honoured only from under this DN unless `ATLAS_LDAP_GROUP_SCOPE=any`. | no | yes (Directory) |
| `ATLAS_LDAP_UPN_DOMAIN` | derived from the base DN | The domain appended to a bare user name to form the UPN (`DC=home,DC=example` gives `home.example`). | no | yes (Directory) |
| `ATLAS_LDAP_CA_FILE` | (unset) | A CA bundle for a private CA. Certificates are always verified; this only chooses which roots. | no | yes (Directory) |
| `ATLAS_LDAP_ACCESS_GROUPS` | (unset) | Comma-separated groups; when set, a user must be in one of them to sign in. When unset, anyone who can bind may sign in. Use `;` as the separator when entries are full DNs. | no | yes (Directory) |
| `ATLAS_LDAP_ADMIN_GROUPS` | value of `ATLAS_ADMIN_GROUP` | Groups (bare CN or full DN) whose members are Atlas admins. | no | yes (Directory) |
| `ATLAS_LDAP_GROUP_SCOPE` | `base` | `base` honours `memberOf` only from under the base DN. `any` honours it from anywhere in the forest, which lets anyone who can create a group with the right name elsewhere become admin. | no | no |
| `ATLAS_LDAP_TIMEOUT` | `5` | Directory connect and bind timeout, in seconds. | no | yes (Directory) |

### OpenID Connect (single sign-on)

Add `oidc` to `ATLAS_AUTH_BACKENDS` and the sign-in page gets a "Sign in with
..." button. It works with any OpenID Connect provider (Keycloak, Authentik,
Authelia, Entra ID, Okta, Google, Zitadel, Kanidm and so on). The Atlas uses
the authorization code flow with PKCE (S256), checks `state` and `nonce`, and
validates the ID token's signature (asymmetric algorithms only, keys from the
provider's JWKS), issuer, audience, `azp` and expiry. The provider is found by
discovery at `<issuer>/.well-known/openid-configuration`. These settings come
from the deployment only, so the client secret is never written to the data
directory.

Register the Atlas at the provider as a web application with the redirect URI
`https://<your atlas>/auth/oidc/callback` (from `ATLAS_PUBLIC_URL`, or set
`ATLAS_OIDC_REDIRECT_URI`), grant type authorization code, and the scopes
`openid profile email`. Have the provider put group names in the ID token
(or the userinfo response) under the claim named by `ATLAS_OIDC_GROUPS_CLAIM`.

How an identity becomes an Atlas account:

- The account is bound to the provider's issuer and subject (`iss` + `sub`),
  not to its user name. The name is taken from `ATLAS_OIDC_USERNAME_CLAIM` at
  the first sign-in and kept. A later sign-in by the same person keeps the
  name even if the provider renames them; a different person arriving with a
  name that is already taken is refused. A single sign-on identity never takes
  over a local or LDAP account of the same name.
- Groups are refreshed at every sign-in. Members of `ATLAS_OIDC_ADMIN_GROUPS`
  are admins; remove someone from the group and they lose admin at their next
  sign-in. Admin cannot be granted by hand on these accounts. Group names are
  compared without case, and a leading `/` (Keycloak group paths) is ignored.
- Sessions follow the same rules as every other account
  (`ATLAS_SESSION_IDLE_MIN`, `ATLAS_SESSION_ABS_HOURS`), blocking an account
  in the Atlas keeps it out, and every sign-in is in the audit log.
- Two-factor: `ATLAS_MFA_REQUIRED` applies to these accounts too (`oidc`
  names them). An account that enrolled Atlas TOTP is always asked for it. If
  your provider already enforces a second factor, set
  `ATLAS_OIDC_TRUST_IDP_MFA=1` so a sign-in the provider marks as multi-factor
  (`amr` contains `mfa`, or `acr` is one of `ATLAS_OIDC_MFA_ACR`) is not made
  to enroll Atlas TOTP as well.
- Changing your own second factor normally asks for your password. These
  accounts have none, so the Atlas instead asks for a real sign-in at the
  provider in the last five minutes. It goes by the provider's own word for
  when that was, the `auth_time` claim of the ID token: a provider that signs
  you back in without asking confirms nothing. Atlas asks for the claim, and a
  provider that leaves it out has to be set to send it (in Entra ID,
  `auth_time` is an optional claim you add to the app registration). Until it
  does, these accounts can sign in and use the Atlas, but cannot change a second
  factor or make a token. The same proof is asked of an admin before a token is
  made.
- Signing out ends the Atlas session only, not the session at the provider.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_OIDC_ISSUER` | (unset) | The provider's issuer URL, exactly as its discovery document gives it, for example `https://auth.home.example/realms/home`. Must be `https://` (`http://` is accepted for `localhost` only). | no | no |
| `ATLAS_OIDC_CLIENT_ID` | (unset) | The client ID the provider gave the Atlas. | no | no |
| `ATLAS_OIDC_CLIENT_SECRET` | (unset) | The client secret, sent with HTTP Basic (or in the form body when the provider only accepts that). Leave unset for a public client; PKCE is used either way. | yes, `ATLAS_OIDC_CLIENT_SECRET_FILE` | no |
| `ATLAS_OIDC_REDIRECT_URI` | `ATLAS_PUBLIC_URL` + `/auth/oidc/callback` | The redirect URI registered at the provider. Without either, it is built from the request, which is only right when the proxy forwards the host and scheme. | no | no |
| `ATLAS_OIDC_SCOPES` | `openid profile email` | Scopes to ask for. `openid` is always added. Some providers need an extra scope (for example `groups`) before they send group claims. | no | no |
| `ATLAS_OIDC_USERNAME_CLAIM` | `preferred_username` | The claim used as the Atlas user name at first sign-in. A dotted path reaches into nested claims. When it is `email`, an address the provider marks unverified is refused. The value must be a valid Atlas user name (lowercase letters, digits, `.` `_` `@` `-`). | no | no |
| `ATLAS_OIDC_GROUPS_CLAIM` | `groups` | The claim that lists the user's groups or roles, for example `roles` or `realm_access.roles`. Read from the ID token, or from userinfo when the ID token lacks it. | no | no |
| `ATLAS_OIDC_ADMIN_GROUPS` | value of `ATLAS_ADMIN_GROUP` | Comma-separated groups whose members are Atlas admins. | no | no |
| `ATLAS_OIDC_ACCESS_GROUPS` | (unset) | Comma-separated groups; when set, a user must be in one of them to sign in. When unset, anyone the provider signs in for this client gets in, so restrict the client at the provider or set this. | no | no |
| `ATLAS_OIDC_LABEL` | `single sign-on` | The provider's name on the button ("Sign in with ..."). | no | no |
| `ATLAS_OIDC_TRUST_IDP_MFA` | (unset) | `1` lets a multi-factor sign-in at the provider satisfy `ATLAS_MFA_REQUIRED` without Atlas TOTP. | no | no |
| `ATLAS_OIDC_MFA_ACR` | (unset) | Comma-separated `acr` values that count as multi-factor when `ATLAS_OIDC_TRUST_IDP_MFA=1`, for providers that do not send `amr`. | no | no |
| `ATLAS_OIDC_CA_FILE` | (unset) | A CA bundle for a provider behind a private CA. Certificates are always verified. | no | no |
| `ATLAS_OIDC_TIMEOUT` | `5` | Timeout for calls to the provider, in seconds. | no | no |

Provider notes:

- **Entra ID**: by default the `groups` claim carries group object IDs, not
  names, so put the IDs in `ATLAS_OIDC_ADMIN_GROUPS` (or configure the app's
  token to emit group names). A user in more than about 200 groups
  gets no `groups` claim at all (group overage); the Atlas then treats them as
  in no groups and logs a warning. Assign groups to the application and emit
  only those. Use `ATLAS_OIDC_USERNAME_CLAIM=preferred_username` (the UPN).
- **Keycloak**: add a "Group Membership" mapper to the client (turn off "Full
  group path" or keep it; a leading `/` is ignored), or use realm roles with
  `ATLAS_OIDC_GROUPS_CLAIM=realm_access.roles`.
- **Authentik / Authelia**: the default `groups` claim works once the scope
  that carries it is granted.

### Hub mode (and the hub half of hybrid)

The hub is a reverse proxy that signs each request with a short-lived
HMAC-SHA256 token carrying the user, email and groups. The format is
`base64url(json) + "." + base64url(hmac)` with `u`, `e`, `g`, `iat` and `exp`
claims; `Web/hub_auth/auth.py` has the reference `mint_token`.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_HUB_SECRET` | (unset) | The shared secret the hub signs identity tokens with. **Required** in `hub` and `hybrid` modes: without it (or with an `ATLAS_HUB_SECRET_FILE` that is missing or empty) the app refuses to start. Plaintext `X-Remote-User` / `X-Remote-Groups` headers are never believed. | yes, `ATLAS_HUB_SECRET_FILE` | no |
| `ATLAS_HUB_AUTH_HEADER` | `X-Hub-Auth` | The request header that carries the signed token. | no | no |
| `HUB_URL` | (unset) | Where the hub lives, used for the "sign out at the hub" link. A request's `X-Hub-URL` header takes precedence. | no | yes (Realm) |
| `ATLAS_HUB_URL` | (unset) | No longer read. It was the hub's base URL for the calendar feed: with it set, `/api/v2/calendar` asked the hub for the combined day of every app it fronts. Atlas stopped asking on 2026-12-31: the route answers with the Atlas's own schedule and a value set here does nothing. Separate from `HUB_URL`. | no | no |

## Integrations

Live health comes from optional sources. Each one is off until its URL is set
and its name is listed in `ATLAS_SIGNALS_SOURCES`. A source that is down or
misconfigured only removes its markers; the map still draws.

The `unifi` source reports what is connected to a UniFi Network controller
right now, for hosts on the map that no Kuma monitor watches. A host the
controller does not list is unknown, not down: only a UniFi device the
controller itself shows as offline is marked down. It uses the UniFi
connection's saved address and credential (`ATLAS_UNIFI_URL` and its API key
or local user, under Connections).

The `komodo` source reads how a service is deployed, from Komodo Core. Open a
service and its card says what state Komodo gives its stack, and whether an
image update is waiting. It is never health: a stack Komodo calls down, or a
Komodo that does not answer, changes no dot, no history and no alert. It only
asks Komodo's read API, every three minutes at most, with the Komodo
connection's saved address, key and secret (`ATLAS_KOMODO_*`, under
Connections). Use a key of a user who only has read access.

- **What "Image update waiting" means.** Komodo found another image under the
  *same tag*. It does not look for a newer version number, so a service
  pinned to `app:1.2` is never told about `1.3`. With nothing reported the
  card says nothing, which is not "up to date": a registry that refused
  Komodo's question looks the same.
- **Which service it means.** Komodo's server is matched to the host with its
  name, else to the one at its address. On that host a service is matched by
  the container name it has on the map (**Container** in the editor), and
  only that one; a service with no container name is matched when exactly one
  container or compose service is called what the service is called. A service
  that matches nothing says nothing.

The `checks` source is Atlas's own monitoring, for whatever nothing else
watches. It asks only what the map charts: each service URL (not a link that
names a Kuma monitor), and any check set on a service or a host in the map
editor: `http` (judged by its status), `tcp` (a port answers), `dns` (a name
resolves), `keyword` (the page holds some text), `json` (a JSON answer holds
a value) or `icmp` (an echo replies). Each check has its own interval, retries
and timeout (60 s, 1 and 3 s unless set), and a failing answer changes the
state only after its retries. It needs no URL or key of its own. It verifies
no certificates and follows no redirects, so a self-signed service or a sign-in
page counts as up, and it sends no credentials; an https check keeps the
certificate's end date so SEALS can show it beside the charted one. A
link-local or cloud metadata address is never asked.

An `icmp` check uses an unprivileged datagram ICMP socket (`SOCK_DGRAM` with
`IPPROTO_ICMP` / `IPPROTO_ICMPV6`) — no raw socket, no `ping` binary and no
extra Linux capability. The container's `net.ipv4.ping_group_range` sysctl
must cover the process's group (Docker's default `0 2147483647` already does).
When the kernel or platform does not allow that socket, the check is logged
once and stays unknown ("no answer: the check could not be asked, or did not
finish in time"), never down.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_SIGNALS_SOURCES` | (empty) | Comma-separated list of live sources to poll: `prometheus`, `kuma`, `unifi`, `checks` (built-in checks of the charted service URLs), `deception` (the decoy feed), `relay` (pushes stored by the ingest API, `db` backend), `upstream` ([the outside services sites rely on](#upstreams-the-outside-services-a-site-relies-on); needs no URL), `komodo` (the stack behind a service and a waiting image update; uses the Komodo connection), `static` (a JSON file). Empty means a static map, except on the bundled demo (`ATLAS_FALLBACK=bundled`, not yet seeded), which reads the image's demo feed and reports it as the `demo` source. | no | yes (Sources) |
| `ATLAS_SIGNALS_FILE` | `/data/signals.json` | The JSON file the `static` source reads. | no | no |
| `ATLAS_PROM_URL` | (unset) | Prometheus base URL, for example `http://prometheus:9090`. Feeds the card vitals, the patch line on a card and the built-in charts. Marker colours come from Kuma, not from here. What Prometheus must collect, and with which labels: [Turn on charts](install.md#turn-on-charts). | no | yes (Sources) |
| `ATLAS_LOKI_URL` | (unset) | Loki base URL, for example `http://loki:3100`. Feeds the log-derived charts. | no | yes (Sources) |
| `ATLAS_KUMA_URL` | (unset) | Uptime Kuma base URL, for example `http://uptime-kuma:3001`. The app reads Kuma's `/metrics`. | no | yes (Sources) |
| `ATLAS_KUMA_API_KEY` | (unset) | A Kuma API key (sent as the HTTP Basic password, as Kuma expects). | yes, `ATLAS_KUMA_API_KEY_FILE` | yes (Sources, stored encrypted) |
| `ATLAS_DECOYS_URL` | (unset) | Base URL of a decoy (honeypot) service whose JSON feed of tripped decoys the `deception` source reads from `<url>` + `ATLAS_DECOYS_PATH`. One of the [tripwire](#tripwires) sources. | no | yes (Sources) |
| `ATLAS_DECOYS_PATH` | `/api/tripwires` | The path on `ATLAS_DECOYS_URL` that serves the decoy feed. Must be an absolute path (`/...`) with no host, query or spaces; anything else falls back to the default. | no | yes (Sources) |
| `ATLAS_DECOYS_KEY` | (unset) | The read key sent to the decoy service. | yes, `ATLAS_DECOYS_KEY_FILE` | yes (Sources, stored encrypted) |
| `ATLAS_DECOYS_KEY_HEADER` | `X-Api-Key` | The header the decoy read key is sent in. | no | no |
| `ATLAS_LLM_CONTAINERS` | `.+` | A Loki regex over container names, for the charts that count language-model calls in your logs. The default matches every container. | no | no |
| `ATLAS_LLM_LOG_TAG` | `llm` | The prefix of the `<tag> ok` / `<tag> FALLBACK` log lines those charts count. | no | no |
| `ATLAS_CHART_PACKS` | (unset) | Which of the chart packs Atlas ships are on: their ids, comma separated (`hosts,containers,snmp`), or `all`. Naming packs replaces the default set. Unset, it is the seven the catalogue was before packs (`containers`, `llm`, `patch`, `crowdsec`, `hosts`, `traefik`, `ssh`). An id nothing ships is logged and passed over. Packs of your own go in `<data dir>/chartpacks/` and are always on. Read at start. See [Chart packs](chart-packs.md). | no | no |
| `ATLAS_CHECKS_POLL` | `5` | Seconds between the background rounds of the `checks` source, which ask only the checks that are due. `0` turns the background rounds off; reading the live feed then asks a round when none has run for 30 seconds. Values under 2 fall back to 5. | no | no |
| `ATLAS_CHECKS_PER_MINUTE` | `600` | The most checks the `checks` source asks in a minute across the whole map. Past it, every check's interval is stretched evenly and the log says so. Values under 10 fall back to 600. | no | no |
| `ATLAS_CHECKS_HISTORY_FILE` | `<data dir>/checks-history.db` | Hourly uptime and response-time rollups for the built-in checks (`watch_history.py`). One SQLite file at the top of the data directory (no WAL, used whatever `ATLAS_DATA_BACKEND` is; never part of the map, an export or a revision). Shadow checks are never recorded. | no | no |
| `ATLAS_CHECKS_HISTORY_DAYS` | `90` | How many days of hourly check rollups are kept in `checks-history.db` before being pruned (`1` to `3650`). | no | no |
| `ATLAS_DIAGNOSE_OUTSIDE` | (unset) | The one address outside the map that "Where does it break?" (`POST /api/v2/admin/diagnose`) may ask, as `host:port` (`[2001:db8::1]:443` for an IPv6 address), for its last step: a tcp connection that says whether the internet answers. Unset, the step is absent and Atlas reaches nothing outside the map on its own. A value that is not `host:port`, or names an address no check may ask (link-local, cloud metadata), leaves the step off and the log says so. | no | no |
| `ATLAS_ANNALS_POLL` | `60` | Seconds between background polls that keep the event history and the scheduled-job checks current while nobody has the map open. `0` disables; values under 15 fall back to 60. | no | no |
| `NETBOX_TOKEN` | (unset) | NetBox API token, for `python cli.py import-netbox` only. The web app never reads it. | yes, `NETBOX_TOKEN_FILE` | no |
| `ATLAS_PROXMOX_URL` | (unset) | Proxmox VE base URL, for Settings → Connections. Can also be saved there. | no | yes (Connections) |
| `ATLAS_PROXMOX_TOKEN` | (unset) | Proxmox API token, `user@pam!name=secret`, with the PVEAuditor role. Encrypted when saved in the app. Or `ATLAS_PROXMOX_TOKEN_FILE`. | yes | yes (Connections) |
| `ATLAS_PROXMOX_INSECURE` | (unset) | `1` skips the certificate check, for Proxmox's default self-signed certificate. | no | yes (Connections) |
| `ATLAS_PORTAINER_URL` | (unset) | Portainer base URL, for Settings → Connections. | no | yes (Connections) |
| `ATLAS_PORTAINER_KEY` | (unset) | Portainer access token. It has its owner's rights, so make it from a read-only user. Or `ATLAS_PORTAINER_KEY_FILE`. | yes | yes (Connections) |
| `ATLAS_PORTAINER_INSECURE` | (unset) | `1` skips the certificate check. | no | yes (Connections) |
| `ATLAS_KOMODO_URL` | (unset) | Komodo Core base URL, for Settings → Connections. | no | yes (Connections) |
| `ATLAS_KOMODO_KEY` | (unset) | Komodo API key, from a user with read access only. Or `ATLAS_KOMODO_KEY_FILE`. | yes | yes (Connections) |
| `ATLAS_KOMODO_SECRET` | (unset) | The secret that goes with `ATLAS_KOMODO_KEY`. Or `ATLAS_KOMODO_SECRET_FILE`. | yes | yes (Connections) |
| `ATLAS_KOMODO_INSECURE` | (unset) | `1` skips the certificate check. | no | yes (Connections) |
| `ATLAS_KOMODO_CA_FILE` | (unset) | The CA certificate Komodo's certificate is checked against, for one signed by a private CA. Unset, the system's trust. A file that is named but missing is refused. Not used while `ATLAS_KOMODO_INSECURE` is `1`. | no | no |
| `ATLAS_NETBOX_URL` | (unset) | NetBox base URL, for Settings → Connections. | no | yes (Connections) |
| `ATLAS_NETBOX_API_TOKEN` | (unset) | NetBox API token with Write enabled off, for the connection test and review. Separate from `NETBOX_TOKEN`, which is the CLI import's. Or `ATLAS_NETBOX_API_TOKEN_FILE`. | yes | yes (Connections) |
| `ATLAS_NETBOX_INSECURE` | (unset) | `1` skips the certificate check. | no | yes (Connections) |
| `ATLAS_UNIFI_URL` | (unset) | UniFi Network controller URL, for Settings → Connections: a console on 443, UniFi OS Server on 11443, the older Network Application on 8443. | no | yes (Connections) |
| `ATLAS_UNIFI_SITE` | `default` | The site's short name, from the controller's own address (`/manage/site/<name>`), not its display name. | no | yes (Connections) |
| `ATLAS_UNIFI_API_KEY` | (unset) | A UniFi OS API key made by a View Only admin. Sent as `X-API-KEY`. Or `ATLAS_UNIFI_API_KEY_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_UNIFI_USERNAME` | (unset) | Instead of a key: a local controller account with the View Only role and no MFA. Works on every controller. Write-only like the password. Or `ATLAS_UNIFI_USERNAME_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_UNIFI_PASSWORD` | (unset) | That account's password. Or `ATLAS_UNIFI_PASSWORD_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_UNIFI_INSECURE` | (unset) | `1` skips the certificate check, for the controller's default self-signed certificate. | no | yes (Connections) |
| `ATLAS_KUMA_INSECURE` | (unset) | `1` skips the certificate check when asking Kuma, for both the live markers and the Connections review. | no | yes (Connections) |
| `ATLAS_WINDOWS_URL` | (unset) | A Windows host's WinRM HTTPS listener, `https://<the name on its certificate>:5986`, for Settings → Connections, Windows hosts. HTTPS only: `relay/hyperv-jea/Enable-AtlasWinRMHttps.ps1` turns it on. | no | yes (Connections) |
| `ATLAS_WINDOWS_USERNAME` | (unset) | The local account `relay/hyperv-jea/Install-AtlasHyperVReader.ps1` was given, as `HOST\name`: in no group, it can run the endpoint's reads and nothing else. Write-only. Or `ATLAS_WINDOWS_USERNAME_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_WINDOWS_PASSWORD` | (unset) | That account's password. Or `ATLAS_WINDOWS_PASSWORD_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_WINDOWS_CA_FILE` | (unset) | The CA certificate the host's certificate is checked against. Unset, `ATLAS_LDAP_CA_FILE`, then the system's trust. There is no setting to skip the check: Atlas signs in with NTLM, which cannot tell the host from an impostor. | no | no |
| `ATLAS_WINDOWS_READ` | (unset) | `1` reads the Windows host's local accounts and the members of its admin groups on a schedule, into `ATLAS_ACCOUNTS_SEEN_FILE`. Unset, the connection's test still reads it once when pressed. | no | no |
| `ATLAS_WINDOWS_READ_EVERY` | `86400` | Seconds between reads (at least 3600; `0` stops them). After a failure it tries again an hour later; after the host refuses the account, not until the connection is saved again (or a day, for settings from the environment), so the schedule cannot lock the account out with a wrong password. | no | no |
| `ATLAS_DIRECTORY_URL` | (unset) | The directory to read for Settings → Connections, Directory (Active Directory): `ldaps://<a name on the DC's certificate>:636`. LDAPS only; plain `ldap://` is refused. Separate from directory sign-in (`ATLAS_LDAP_URL`): a lab that signs in with passkeys is read the same way. | no | yes (Connections) |
| `ATLAS_DIRECTORY_USERNAME` | (unset) | A domain account for Atlas alone, as `name@domain` or `DOMAIN\name`, in no group beyond Domain Users: an ordinary user can read the groups and flags Atlas asks for. Write-only. Or `ATLAS_DIRECTORY_USERNAME_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_DIRECTORY_PASSWORD` | (unset) | That account's password. Or `ATLAS_DIRECTORY_PASSWORD_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_DIRECTORY_CA_FILE` | (unset) | The CA certificate the DC's certificate is checked against. Unset, `ATLAS_LDAP_CA_FILE`, then the system's trust. There is no setting to skip the check. | no | no |
| `ATLAS_DIRECTORY_READ` | (unset) | `1` reads the directory on a schedule into `ATLAS_ACCOUNTS_SEEN_FILE`: the members of the privileged groups (Domain, Enterprise and Schema Admins, Administrators, the Account, Server, Backup and Print Operators, DnsAdmins, Group Policy Creator Owners, and the groups `ATLAS_LDAP_ADMIN_GROUPS` names), nested and primary-group members included, and each person account's risky flags (reversible encryption, no Kerberos pre-authentication, delegation, a service principal name, `adminCount` left behind, enabled but not signed in for 90 days). No descriptions or other attributes. Unset, the connection's test still reads it once when pressed. | no | no |
| `ATLAS_DIRECTORY_READ_EVERY` | `86400` | Seconds between reads of the directory (at least 3600; `0` stops them). After a failure it tries again an hour later; after the directory refuses the account, not until the connection is saved again (or a day, for settings from the environment), so the schedule cannot lock the account out with a wrong password. | no | no |
| `ATLAS_SCHEDULED_LOOKS` | (unset) | Deployment lock for scheduled connector looks. Set `0` (or `false`/`no`/`off`) to disable every scheduled look regardless of saved intervals. Default allows scheduled looks when an interval is set; demo mode never looks regardless. | no | no |
| `ATLAS_PROXMOX_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for Proxmox VE in minutes (`0`/blank = off; `15`–`10080` when on). Never modifies the map. | no | yes (Connections) |
| `ATLAS_PORTAINER_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for Portainer in minutes (`0`/blank = off; `15`–`10080` when on). Never modifies the map. | no | yes (Connections) |
| `ATLAS_KOMODO_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for Komodo in minutes (`0`/blank = off; `15`–`10080` when on). Never modifies the map. | no | yes (Connections) |
| `ATLAS_NETBOX_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for NetBox in minutes (`0`/blank = off; `15`–`10080` when on). Never modifies the map. | no | yes (Connections) |
| `ATLAS_UNIFI_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for UniFi Network in minutes (`0`/blank = off; `15`–`10080` when on). Shares the hourly credential-refusal hold with UniFi's live poll. Never modifies the map. | no | yes (Connections) |
| `ATLAS_KUMA_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for Uptime Kuma in minutes (`0`/blank = off; `15`–`10080` when on). Never modifies the map. | no | yes (Connections) |
| `ATLAS_SNMP` | (unset) | Deployment lock for the SNMP connection. Set `0` (or `false`/`no`/`off`) to lock SNMP off for Test, Review, import and scheduled looks regardless of saved settings. Default allows SNMP when devices are listed; demo mode never sends SNMP packets regardless. | no | no |
| `ATLAS_SNMP_TARGETS` | (unset) | Explicit comma- or newline-separated list of devices to ask over SNMP (`host` or `host:port`, default port `161`, at most 32). Subnets, ranges, wildcards, broadcast (`255.255.255.255`), link-local and cloud metadata addresses are refused. Adding a new host or port requires typing the SNMP secrets again. | no | yes (Connections) |
| `ATLAS_SNMP_VERSION` | `v3` | SNMP protocol version: `v3` (recommended, USM) or `v2c` (clear-text community string). | no | yes (Connections) |
| `ATLAS_SNMP_USER` | (unset) | Read-only SNMPv3 security name (user name). Stored as plain text so an admin can see it. | no | yes (Connections) |
| `ATLAS_SNMP_AUTH_PROTO` | `sha256` | SNMPv3 authentication hash: `sha256` (recommended) or `sha1`. | no | yes (Connections) |
| `ATLAS_SNMP_AUTH_PASS` | (unset) | SNMPv3 authentication passphrase. Write-only. Or `ATLAS_SNMP_AUTH_PASS_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_SNMP_PRIV_PROTO` | `aes128` | SNMPv3 privacy cipher: `aes128` (recommended) or `none` (`authNoPriv`, readings cross the network in clear). | no | yes (Connections) |
| `ATLAS_SNMP_PRIV_PASS` | (unset) | SNMPv3 privacy passphrase (required when `ATLAS_SNMP_PRIV_PROTO=aes128`). Write-only. Or `ATLAS_SNMP_PRIV_PASS_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_SNMP_COMMUNITY` | (unset) | Read-only SNMPv2c community string (sent in clear text on the wire; used only when `ATLAS_SNMP_VERSION=v2c`). Write-only. Or `ATLAS_SNMP_COMMUNITY_FILE`. | yes | yes (Connections, stored encrypted) |
| `ATLAS_SNMP_LOOK_MINUTES` | (unset) | Scheduled read-only look interval for SNMP in minutes (`0`/blank = off; `15`–`10080` when on). Uses per-device credential holds and a 45-second round budget with rotation. Never modifies the map. | no | yes (Connections) |

A stored credential goes only to the address it was saved with. To point a system at a new
address, in Settings → Connections or Sources, type its credential again: a blank secret box
means "keep the stored one", so a test or a save that changes the URL and leaves it blank is
refused. This keeps a saved secret write-only, even from an admin.

### Upstreams: the outside services a site relies on

An upstream is a service outside the map that sites rely on. Chart them in the
map editor's UPSTREAMS section: a name, a status feed (`statuspage`, `github`,
`cloudflare` or `m365-graph`), the vendor's names for the parts that count, and
a check of your own (`https://`, `http://` or `tcp://host:port`). A premise's
**Relies on** and a host's **Relies on (upstreams)** name them.

Two switches turn the asking on: the `upstream` source (**Upstreams** in
Settings, Sources, or `ATLAS_SIGNALS_SOURCES`) and each upstream's `poll`.
With either off, Atlas asks nothing about it. A background thread does the
asking. A status feed is asked at most every 3 minutes, and less often after a
failure; a check is asked every minute, with a 3 second timeout and one retry.
An answer from a status feed is served for 15 minutes, then the feed reads as
not answering. If the vendor's last word was trouble, the upstream then reads
as not heard, even while the check still answers, until the feed speaks again.
A check that gets no answer at all three times in a row, for more than two
intervals, counts as failing. Your own side is named only when at least two
upstreams have a check and every one of those checks fails together.

These are all the addresses asked:

- `www.githubstatus.com` for a `github` feed.
- `www.cloudflarestatus.com` for a `cloudflare` feed.
- `login.microsoftonline.com` and `graph.microsoft.com` for `m365-graph`.
- The status page an admin charted for a `statuspage` feed, and the address
  each check names.

No redirect is followed. A check or a charted status page at a link-local or
cloud metadata address is refused. A check sends no credentials, and the query
string of its address is not sent. It runs where Atlas runs, not at the site.

What was last heard is kept in `upstreams.json` and `upstream-checks.json` in
the data directory. Neither holds a secret or a token: for Microsoft 365 the
first keeps a mark of the client ID and secret it asked with, made with Atlas's
encryption key, to notice when one changes.

**Microsoft 365** is read from Microsoft Graph's service health. Register an
app in Entra ID, give it the application permission
`ServiceHealth.Read.All`, grant admin consent, and enter the three values in
Settings, Connections. The secret is stored encrypted and never shown again,
and changing the tenant means typing it again. Without all three, an
`m365-graph` upstream's feed reads as not answering. National clouds are not
supported.

There is no Test button: turn the upstream on, and its detail on OVERVIEW says
what Microsoft answered. "Microsoft refused the sign-in" is a wrong or expired
secret, or a wrong client ID; "Microsoft refused the request" is the permission
or its admin consent. A corrected value is tried within about 15 seconds.
Consent granted at Microsoft's side changes nothing here, so it is found when
the feed is next asked, within 30 minutes.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_M365_TENANT` | (unset) | The Entra tenant: its ID (a GUID) or a domain name. | no | yes (Connections) |
| `ATLAS_M365_CLIENT_ID` | (unset) | The app registration's application (client) ID. | no | yes (Connections) |
| `ATLAS_M365_CLIENT_SECRET` | (unset) | The app's client secret. Or `ATLAS_M365_CLIENT_SECRET_FILE`. | yes, `ATLAS_M365_CLIENT_SECRET_FILE` | yes (Connections, stored encrypted) |

### Reviewing what a system knows

Each system in Settings → Connections has a **Review** button. It reads what the system
knows with the saved settings, so save first, and lists it beside what the map already has.
Nothing reaches the map until you tick it and press **Add to the map**. It runs when
you press it and never in the background, so the map does not change under you.

What you add arrives unreviewed. Each host is stamped with the system it came from, and
stays marked as unchecked, to people and to API tokens alike, until someone checks it.

To check a host, open it in the Desk and save it, or press ✓ on its row in the list of
hosts. The list says how many hosts nobody has checked. **Show only these** narrows it
to them, and **Mark the ones shown as checked** does every row on screen after a second
press to confirm, so search first to check a group at a time. A map charted before Atlas
kept this record starts with every host unchecked, and this is how to clear it.

The command-line importers stamp what they write the same way: a host added by
`cli.py import-nmap --promote`, `import-csv`, `import-netbox` or `import-json` starts
unchecked. When you restore a backup or move a map between backends, add `--keep-stamps`
to `import-json` so each host keeps the record the file holds.

UniFi is read through the controller's unofficial API, the one its own app uses. Ubiquiti
does not document it for outside use and can change it in any release, so this connection
can stop returning data until Atlas catches up. Nothing it does changes your devices.

| System | Hosts | Other |
|---|---|---|
| Proxmox VE | nodes, virtual machines, containers | a guest's host is set as its `parent` |
| Hyper-V | hosts, virtual machines | a virtual machine's host is set as its `parent`; read by the relay, see below |
| Portainer | environments | stacks, as services on their environment |
| Komodo | servers | stacks, as services on their server |
| NetBox | devices, virtual machines | VLANs, as realms, with the subnet of their first prefix |
| UniFi Network | the gateway, switches, access points and power strips; every client connected now | networks, as realms; each device's ports, with what is on the other end; a power strip's outlets; links between them; cables, port to port, between hosts already on the map |
| SNMP | explicitly listed switches, routers, NAS and UPS devices | physical ports (names, aliases, speeds, admin/oper state, peer text) and LLDP links and cables to other listed devices or hosts already on the map (matched by chassis MAC or management IPv4 only) |

- **Already on the map** means the same record was imported before, or the address matches,
  or the name matches. Those rows cannot be ticked. A tick only adds: an import never
  changes or removes what is already charted. The one exception is a cable the same
  connection wrote, below.
- **Cables** (UniFi) are offered for each wire the controller states: a device's
  uplink, an LLDP neighbour, a wired client's switch port. Only between two hosts the map
  already has, so they come at the review after the hosts land. Each says only what the
  controller states (ports, speed, PoE draw, untagged VLAN; fibre for an SFP port, wireless
  for a wireless uplink) and is `confirmed`, `source: "unifi"`. A cable a person drew is never
  changed: where UniFi reads it otherwise it is listed under **Cables the map has otherwise**,
  in words ("the map says port 8 on CORE SWITCH, UniFi says port 12"), for you to fix by hand
  or ignore. A cable UniFi wrote and now reads differently is offered as an update of that
  cable. A client gets no cable when it shares its port with another client (something
  uncharted sits between them) or is a hypervisor's guest.
- **Same name, different address** is listed with a warning. Tick it to add a second host.
- **What a system adds** lists what it knows about a host or a port the map already has: a
  MAC address, the networks an access point broadcasts, what is plugged into a port. Tick a
  row to add it. It fills blanks only. What a person typed is never replaced, and the hardware
  line is offered only on a host that system imported.
- **A host is known by its MAC** once it has one, so a machine that changes address is still
  the same host at the next review.
- **A gateway** is charted at one of its LAN addresses and matched by any of them. Its WAN
  address is never read onto the map.
- **A hypervisor's guests** show on its switch port. Each is listed as a virtual machine with
  the host as its `parent`, and only the host gets a link to the switch.
- **A stack needs a host**, so ticking one ticks its host, unless the host is already charted.
  Its link opens the stack in Portainer or Komodo, because neither says where a stack answers.
- **Ignore** hides a row from later reviews. Ignored rows stay listed at the foot of the review,
  where you can bring them back. The list is the same one The Survey uses.
- **Hyper-V is read by the relay**, not by Atlas: WinRM is not something to open
  to a hosted Atlas, and the Windows account should not leave your network. The relay's
  `[hyperv]` task (`relay/README.md`) pushes a snapshot to `/api/v2/ingest/hyperv`, Atlas keeps
  the last one, and Review lists it with how old it is. So this connection has no URL and no
  credential to save, and its button says Check, not Test. Standalone hosts only: failover
  clusters and SCVMM are not built. A virtual machine is known by its Hyper-V id, so a rename
  does not make a second host; a replica is left out. The push needs `ATLAS_INGEST_ENABLED=1`
  and, on the `file` backend, a relay token (Settings, Connections, "A relay on another
  network"). Without either, `python cli.py hyperv-load hyperv.json` keeps a snapshot file
  the relay wrote.
- **A guest's address** is best effort. Proxmox lists no addresses for guests, so a running
  container is asked directly, and a virtual machine needs the QEMU guest agent and a role
  that may read it. A guest that does not say lands with no address.
- A host whose address falls in no realm's subnet lands in the realm you choose, or in
  Uncharted, which is created if the map has not got it.

### Scheduled looks

Every inventory connection (**Proxmox VE**, **Portainer**, **Komodo**, **NetBox**,
**UniFi Network**, **Uptime Kuma**, and **SNMP**) can optionally take a read-only look on a
schedule (`ATLAS_<SYSTEM>_LOOK_MINUTES`, blank/`0` = off by default, or `15` to `10080`
minutes when on). Windows hosts and Active Directory are excluded because `accounts_seen.py`
already reads them daily, and Hyper-V is pushed by the relay.

**What a scheduled look does:**
- Runs in a background worker (`looks`), one connector at a time under a single-process file
  lock, bounded to 60 seconds per look.
- Reads the system with its saved read-only credential (for UniFi, also filing observed
  clients into THE SURVEY) and stores the latest snapshot in `scheduled-looks.json`
  (`0600`, admin-only, never part of an export or revision).
- Shares the hourly credential-refusal hold in `source-refused.json` with live sources
  (a refused UniFi credential is tried at most once an hour across both its live poll and
  its scheduled look, or sooner if its settings are saved again).
- Tracks any look that outlives its 60-second budget so that connector is not started again
  while the thread is still alive, records `running_since` in `scheduled-looks.json`, and
  surfaces an anonymous hung count in `/api/v2/health`.
- Feeds the live unresolved count on the admin badge, the three subsections of **THE SURVEY**
  (*New devices*, *No longer reported* for charted non-planned `origin` hosts absent from a
  connector's latest successful non-empty look, and *Moved* for hypervisor guest moves and
  differing UniFi cables), and the counts-only daily digest line when `digest.uncharted` is
  ticked.

**What a scheduled look never does:**
- Never modifies the map (`lab-data.json` or the database dataset).
- Never auto-charts a device, never accepts a review row, and never deletes a charted host.
- Never sends a stored credential to a changed URL.
- Never runs when `ATLAS_SCHEDULED_LOOKS=0` is set in the deployment, and never runs in
  demo mode regardless of what intervals are configured.

### Reading a device over SNMP

The SNMP connection reads switches, routers, NAS boxes and UPS devices that have no
controller API. It speaks read-only SNMPv3 (USM with SHA-256 or SHA-1 authentication and
AES-128 privacy, or `authNoPriv` when the device lacks encryption) and optional SNMPv2c over
UDP. Use SNMPv3 with SHA-256 and AES-128 wherever the device supports it: SNMPv2c sends its
community string in clear text on the wire, and `authNoPriv` sends readings in clear text.

**What it reads:**
- Device identity (`SNMPv2-MIB`: `sysName`, `sysDescr`, `sysObjectID`, `sysUpTime`)
  and chassis MAC (`BRIDGE-MIB` / `LLDP-MIB` / lowest physical port MAC).
- Physical ports only (`IF-MIB`: `ifName`/`ifDescr`, `ifAlias`, `ifHighSpeed`/`ifSpeed`,
  `ifAdminStatus`, `ifOperStatus`, `ifPhysAddress`, filtered to Ethernet and optical
  physical types; loopbacks, VLAN SVIs, tunnels and LAG aggregates are left out).
- LLDP neighbours (`LLDP-MIB`: local port, remote chassis MAC, management IPv4, remote
  port and `sysName`). A neighbour wires a link or cable only when its chassis MAC or
  management IPv4 matches another listed SNMP device or a host already on the map; a
  matching `sysName` alone stays text in the port's `peer` field, and an uncharted
  neighbour is never offered as a place.

**What it leaves out:**
- Forwarding tables (FDB/MAC tables), ARP tables, routing tables, interface traffic/error
  counters, CPU/temperature/sensor MIBs, and CDP. For live counters and metrics, pair
  Prometheus with `snmp_exporter`.

**What it never does:**
- Never scans a subnet, range or wildcard, never broadcasts, and never asks a link-local or
  cloud metadata address (`ATLAS_SNMP_TARGETS` takes at most 32 explicit addresses).
- Never sends SNMP `SET` or mutates a device; the wire codec constructs only read PDUs.
- Never auto-charts a device, never modifies the map during a scheduled look, and never
  sends packets in demo mode or when `ATLAS_SNMP=0` is set in the deployment.
- Bounds every device to 15 seconds and 6,000 varbinds, and every scheduled round to 45
  seconds with rotation so skipped devices are asked first on the next look. A reading
  stopped by a safety limit is kept as partial and never flags a port or cable as moved or
  gone. In THE SURVEY, a charted SNMP host appears under *No longer reported* ("did not
  answer") only when its target is still in `ATLAS_SNMP_TARGETS`, was asked in the latest
  look and timed out; held, refused, skipped, partial or removed targets are left out.

**Before your first real reading (operator checklist):**
1. Create a dedicated read-only SNMPv3 user on each switch, router, NAS or UPS (SHA-256
   authentication and AES-128 privacy where supported), restricted to your Atlas host's
   management IP and a read-only view covering `SNMPv2-MIB`, `IF-MIB` and `LLDP-MIB`.
2. Verify LLDP transmit and receive are enabled on the ports you want cables drafted for.
3. Confirm UDP port 161 (or your chosen port) is reachable from the Atlas container to the
   listed management addresses.
4. List one or two devices first in Settings → Connections → SNMP, press **Test**, then
   press **Review** and confirm the ports and LLDP peers look right before ticking rows or
   turning on a scheduled look.

An import is one entry in the change log, with the note `imported from <system>`, and can be
undone there or with the **Undo** beside the result. The Undo refuses if the map has changed
since, because undoing restores the whole map as it was. The system is read again at import, so
what lands is what it says at that moment, and an import of more than 500 changes is refused.

Two more places read a connection, both with the settings saved here and nothing typed again:

- **Guided setup** connects UniFi in its third step, with the same fields and Test as here, and
  its Review adds the networks, the gear, the machines on a cable and their ports in one import.
  Wi-Fi clients are counted and left out; add the ones you want from the review above.
- **The Survey** shows a "Read UniFi Network" button. It files everything connected now beside
  your scans and lease files, with the MAC and name a ping sweep cannot see. Nothing is charted
  until you choose it there. A device that is switched off is not seen.

## Embedding (the viewing glass)

The map can open a service's web page in a pane over the map instead of a new
tab. The browser enforces this through the `frame-src` part of the Content
Security Policy, which the app builds from these settings.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_EMBED_HOSTS` | (empty) | Extra origins the map may frame, space separated, for example `https://grafana.home.example`. | no | yes (Realm) |
| `ATLAS_EMBED_SERVICES` | `1` | `1` also allows framing the origins your dataset already links to, up to about 24,000 characters of them (some 700; the most linked-to first). A service past that opens in a new tab. `0` limits framing to `ATLAS_EMBED_HOSTS`, and every service button opens a new tab. | no | yes (Realm) |
| `ATLAS_EMBED_PROBE` | `1` | `1` asks a service whether it allows framing before offering the pane. `0` skips the check and falls back to a tab when the pane stays blank. | no | yes (Realm) |
| `ATLAS_DEFAULT_STYLE` | (unset) | A map style, by filename, that a browser wears until its viewer picks another. A public demo uses it. If the file is gone the map falls back to its own art. | no | no |
| `ATLAS_DEMO_TRUST` | (unset) | Path to an **invented** trust map to show every visitor, for a public demo. The trust map is admin-only because a real one says where to aim a forged header, so never point this at one. | no | no |
| `ATLAS_DEMO_LINK` | (unset) | On a look-only demo, where its "get Atlas" link goes. `https://` only. | no | no |
| `ATLAS_DEMO_MAPS` | (unset) | On a look-only demo, links to other demos that show other starting maps: `Name=https://…` separated by `;`, six at most. One demo shows one map, so you say where the others are. `https://` only; an entry that is not is left out. | no | no |
| `ATLAS_DEMO_FIGURES` | (unset) | `1` draws the bundled demo lab's **invented** charts in the Sky and the Depths and a CPU and RAM week on its cards, and never asks Prometheus or Loki. It also shows THREATS to every visitor from an **invented** store for the demo lab's machines (`GET /api/v2/threats`; nothing to accept or forget, no feed is read, `ATLAS_THREATS` stays unset), and the demo's security report ends its list with KNOWN FLAWS from that store. Only while the image's bundled dataset is shown (`ATLAS_FALLBACK=bundled`, no dataset of its own on disk) and no starting map is named. | no | no |
| `ATLAS_WHOIS` | `1` | `1` lets a viewer ask public whois servers from the Chronicle, 20 questions a minute per client on each worker. `0` removes the pane and refuses the route. Set it to `0` on an Atlas strangers can reach. | no | yes (Realm) |

The policy that lists dataset origins is only sent to signed-in viewers in
`accounts` and `hybrid` modes; the sign-in page gets `frame-src 'self'`.

## Ingest and heartbeats

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_INGEST_ENABLED` | (unset) | `1` turns on the relay ingest API (`/api/v2/ingest/{signals,inventory,observed,hyperv}`), which accepts what the relay agent pushes. On the `db` backend that is signals, inventory, observations and Hyper-V snapshots, with a per-site token (`python cli.py token-issue`). On the `file` backend it is the Hyper-V snapshot alone, which is kept for review and never written to the map, with a relay token from Settings, Connections; the other three answer 404. The tripwires webhook beside it has its own switch, `ATLAS_TRIPWIRES_WEBHOOK`. | no | no |
| `ATLAS_BEAT_TOKEN` | (unset) | Shared token that lets a scheduled job report "I ran" with `POST /api/v2/rites/<key>/beat` (`Authorization: Bearer <token>` or an `X-Atlas-Beat` header). Unset turns the endpoint off (503). In every mode with sign-in (`accounts`, `hybrid`, `hub`) the gate answers before the token is checked, so use the beats directory there. | yes, `ATLAS_BEAT_TOKEN_FILE` | yes (Realm, stored encrypted) |
| `ATLAS_BEATS` | `<data dir>/heartbeats.json` | Where received heartbeats are stored. | no | no |
| `ATLAS_BEATS_DIR` | `<data dir>/beats` | Drop directory: a job that cannot reach the app reports by creating a file named after its key here (`touch /data/beats/<key>`). The app picks the file up and deletes it. | no | no |

## The security scenes: what each is called where

The scenes keep their names on screen; a theme may give TRIPWIRES a word of
its own (`stones`, its scene name in the theme file), and the code, settings
and files use older names still. Each row is one feature under every name it goes by.

| On screen | Also called | Turned on by | Kept in | Sent by |
|---|---|---|---|---|
| TRIPWIRES | a theme's own word for it, `stones` (the map's section, `stones.js`), decoys (the decoy feed) | `ATLAS_TRIPWIRES_WEBHOOK` + `ATLAS_TRIPWIRES_SECRET`; or the decoy feed, `ATLAS_DECOYS_URL` + `ATLAS_DECOYS_KEY` (Settings, Sources) | trips in the event history (`ATLAS_EVENTS`), senders in `ATLAS_TRIPWIRES_STATE`, the stones in the map | OpenCanary, Canarytokens, a script, or a decoy service's feed |
| THREATS | packages (the token kind and the collectors), KEV, known flaws (the report) | `ATLAS_THREATS=1` | `ATLAS_THREATS_FILE` (`threats.db`) | `collectors/packages/atlas-packages.sh` and `.ps1`, each with a packages token |
| ACCOUNTS | `accounts` on each host (its roster) | nothing to turn on: charted by hand on a host's form | the map (`nodes[].accounts`) | a person |
| SIGN-IN (Settings) | `accounts` (the tab's id, the auth mode, `ATLAS_ACCOUNTS_DB`) | `ATLAS_AUTH_MODE` | `ATLAS_ACCOUNTS_DB` | not part of the security scenes: who signs in to this Atlas |

## Threats

THREATS (an admin's scene) shows which machines have a package with a known
vulnerability and a fix waiting, which of those are in CISA's Known Exploited
Vulnerabilities catalogue (KEV), and for how long. Machines report their own
packages once a day with the collectors in `collectors/packages` (a shell
script for Debian and Ubuntu, a PowerShell one for Windows), each with a
**packages** token from Settings, Connections, or from the THREATS card in
guided setup's last step, which shows each machine's setup lines beside it:
it can send a report and read nothing.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_THREATS` | (unset) | `1` turns THREATS on: `POST /api/v2/ingest/packages` takes reports, and a worker asks [OSV](https://osv.dev) about Linux packages and reads the KEV catalogue from cisa.gov (each at most once every 20 hours). Unset, the ingest path answers 404, nothing is fetched, and the scene says how to turn it on. | no | no |
| `ATLAS_THREATS_POLL` | `600` | Seconds between the worker's looks for work. It only calls out when a report is waiting to be matched or a feed is older than 20 hours. | no | no |
| `ATLAS_THREATS_FILE` | `<data dir>/threats.db` | Where it is kept (see Data and storage). | no | no |

What leaves the network: OSV is asked by **ecosystem, source package name and
version** only (for example `Ubuntu:24.04:LTS`, `openssl`, `3.0.13-0ubuntu3.4`),
in batches, then each advisory that matched is read by its id: all of them
for most packages, but at most 60 for one package at one version, every one on
the KEV list first and then the most lately changed. The rest are counted on
the package's patch (an old kernel matches over 12,000, each a large record).
When several versions of a source are installed (old kernels kept for a
rollback), the running kernel's is asked about, else the newest. A machine's
name or address is never sent. Windows reports are matched from what Windows
Update said (each missing update's KB, MSRC severity and CVEs), with no outside
call. Debian and Ubuntu are matched; another Linux reports but is shown as not
matched.

A finding closes when a later report no longer has the package at an affected
version. An admin can accept one with a reason and an optional end date: it
stays listed, marked accepted, and leaves the counts and the map's blink until
that day. A machine with an open KEV match blinks on the map, for admins only.

### Who is pushing: SSH, CrowdSec and apt beside THREATS

THREATS says what is weak on a machine. With a Loki and a Prometheus set up
in Settings, Sources (the same ones the Sky and the Depths draw from), it also
says who is pushing at it, on a line in that machine's detail: SSH refused and
signed in over the last day, the decisions its own CrowdSec engine made, and
the upgrades apt says are waiting. These are never counted in with the flaws.
A machine with a known-exploited flaw and 10 or more refused SSH attempts in a
day, or with a CrowdSec engine of its own, is listed first and marked PRESSED.
apt's count is also a cross-check: a machine where apt sees upgrades waiting
and THREATS has heard nothing for 2 days is named in the head and the report,
which is how a stopped collector shows.

ACCOUNTS uses the same logs to say when each charted account last signed in
over SSH, or that it has not in the 30 days Loki keeps.

What it reads, and what it expects there:

| Reading | Source | Expects |
|---|---|---|
| SSH refused and signed in | Loki | `{job="auth"}` lines from each host's auth log, labelled `host` with the machine's name |
| CrowdSec decisions | Prometheus | `cs_active_decisions` labelled `host` and `origin`; only `crowdsec` and `cscli` decisions count, not the community blocklist |
| Upgrades waiting | Prometheus | `apt_upgrades_pending` labelled `host` |

A machine is matched to a host by its exact name, as THREATS matches
reports. Nothing is shown for a machine whose log or series is missing, and
an Atlas with neither source shows none of it: "0 refused" is only said of a
machine whose auth log is read. Both reads are admin-only.

### Turning THREATS off, and removing it

The scene's own *Turning this off* fold says the same, with the lines below.

- **Stops:** unset `ATLAS_THREATS` and restart. The ingest door answers 404,
  nothing is asked of OSV or the KEV catalogue, and the map stops blinking.
- **Stays:** what was kept stays in `threats.db`, and the scene still shows
  it as kept, until an admin presses **Forget everything** twice at the foot
  of the scene (`DELETE /api/v2/admin/threats`), which works with THREATS off.
  Each machine's packages token stays until it is revoked in Settings,
  Connections. Backups and snapshots of the file still hold what it held.
- **Left on each machine:** the collector, its token file and its daily
  schedule. Until they are removed each machine keeps sending, and is refused.

| Installed as | Removed with |
|---|---|
| Linux, with sudo | `sudo rm -f /etc/cron.d/atlas-packages /usr/local/bin/atlas-packages` then `sudo rm -rf /etc/atlas-packages` |
| Linux, no sudo | `crontab -l 2>/dev/null \| grep -v atlas-packages \| crontab -` then `rm -f ~/.local/bin/atlas-packages` and `rm -rf ~/.config/atlas-packages` |
| Windows | `Unregister-ScheduledTask -TaskName 'Atlas packages' -Confirm:$false` then `Remove-Item -Recurse -Force 'C:\ProgramData\AtlasPackages'` |

## Tripwires

[The install guide](install.md#turn-on-tripwires) has the steps to turn this on.
The rest of this section is the reference.

Tripwires are honeypots and canary tokens charted in the dataset's `stones`
section. Trips reach the map from the decoy feed above, or from any tool
through a webhook, `POST /api/v2/ingest/tripwires`, which understands
OpenCanary's `WebhookHandler`, Canarytokens' webhook, and a generic
`{"tripwire_id", "at", "kind"}` (`at` is the time of the touch, ISO 8601;
`kind` is a word of your own, and `ping` is contact, not a trip). Each trip becomes an event in the event
history (`ATLAS_EVENTS`), on either data backend. Tripwires and their trips are
shown to admins only. The webhook sits under the ingest prefix, so it bypasses
the sign-in gate and its credential is the whole boundary:

- `X-Atlas-Signature: sha256=<hex HMAC-SHA256 of the raw body>` keyed with
  `ATLAS_TRIPWIRES_SECRET`, for scripts that can sign;
- `Authorization: Bearer <key>` (OpenCanary), or `?key=<key>` on the URL
  (Canarytokens, which cannot send headers), where `<key>` is the webhook key
  printed by `python cli.py tripwires-key`. It is derived from the secret, so
  the secret itself never travels and changing the secret changes the key.
  A URL key can appear in proxy access logs; prefer the header where the
  sender supports one.
- on the `db` backend, a site token minted with
  `python cli.py token-issue --site <site> --scopes tripwires` also works as
  the bearer or `key`.

Bodies over 64 KB get 413, more than 60 requests a minute per credential 429.
Copy-paste configuration for each sender (the OpenCanary logger handler, the
Canarytokens webhook URL, the generic shape) is under SET UP in the Tripwires
scene, read from the admin-only `GET /api/v2/tripwires/setup`; secrets are never
in it.

### A message sent twice

A message that was captured on its way could be sent again: a second alarm
that never happened, or an old ping that makes a dead sensor look alive. After
the credential is checked, the webhook applies three rules, whichever
credential was used:

- **The same body again is refused.** The Atlas remembers a digest of each
  body it accepted (at most 4096, each for a day past the body's own time).
  The answer is `200` with `"duplicate": true`, so a sender that retries after
  a lost answer stops; nothing is recorded and "last heard" does not move.
- **A body whose own time is more than 24 hours old is refused** with `409`,
  because by then its digest may be forgotten and it cannot be told from a
  replay. OpenCanary (`utc_time`), Canarytokens (`time`) and the generic `at`
  all carry a time. A sender whose clock is a day wrong is refused the same
  way, so check its clock when the count below grows.
- **A refusal is counted, never silent.** `GET /api/v2/tripwires` gives
  `repeats`, `stale`, `untimed` and `last_refused` for each sender under
  `sources.webhook.by`, and their totals under `sources.webhook.refused`; the
  security report has a line for them. `last_refused` is the last message
  turned away (too old, or with no time), not a repeat; for a week after one
  the TRIPWIRES scene says so, because it may have been a real alarm from a
  sender whose clock is wrong.

A script can do better and sign the time as well as the body. Send the time
as Unix seconds in `X-Atlas-Timestamp`, and compute the signature over the
timestamp, a full stop, and the raw body. The Atlas refuses a timestamp more
than 5 minutes from its own clock, and a signature made without the timestamp
does not verify once the header is there:

```sh
URL=https://atlas.example/api/v2/ingest/tripwires
BODY='{"tripwire_id":"finance-doc","kind":"opened"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$ATLAS_TRIPWIRES_SECRET" | sed 's/^.* //')
curl -fsS -X POST "$URL" -H 'Content-Type: application/json' \
  -H "X-Atlas-Timestamp: $TS" -H "X-Atlas-Signature: sha256=$SIG" -d "$BODY"
```

What stays open:

- A generic body with no `at` and no signed timestamp is accepted as it
  always was, any number of times, because a script that posts the same body
  on every touch is raising real alarms. Such a message can be replayed.
  `ATLAS_TRIPWIRES_REQUIRE_TIME=1` refuses them (`422`) once your scripts send
  a time.
- The bearer key and the `?key=` URL travel inside the request. Whoever can
  read one request has the key and can write any message, so these rules stop
  a repeat of an old message and not a forged new one. Keep those senders on
  HTTPS; only the signature keeps the secret off the wire.
- Two Canarytokens alerts for one token in the same second, identical in
  every field, count as one.
- The memory holds 4096 digests. A storm of more than that many dated bodies
  in a day pushes the oldest out, and those can be replayed until their own
  time is 24 hours old.

### A heartbeat from a script

OpenCanary and Canarytokens speak only when touched, so the Atlas cannot tell
a quiet one from a dead one and says when each was last heard. A script can
promise more: a heartbeat that names the script and how often it will send
one, in seconds (60 to 604800).

```json
{"heartbeat": "shed-pi", "interval": 300}
```

A heartbeat is contact, never a trip. It must carry a time, either the signed
timestamp above or an `at` of its own, or it is refused (`422`) whatever
`ATLAS_TRIPWIRES_REQUIRE_TIME` says. Saved as `/usr/local/bin/atlas-heartbeat`,
this runs from cron every five minutes
(`*/5 * * * * ATLAS_TRIPWIRES_SECRET=... /usr/local/bin/atlas-heartbeat`):

```sh
#!/bin/sh
URL=https://atlas.example/api/v2/ingest/tripwires
BODY='{"heartbeat":"shed-pi","interval":300}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$ATLAS_TRIPWIRES_SECRET" | sed 's/^.* //')
curl -fsS -X POST "$URL" -H 'Content-Type: application/json' \
  -H "X-Atlas-Timestamp: $TS" -H "X-Atlas-Signature: sha256=$SIG" -d "$BODY"
```

- A script that has been silent for three intervals (and at least the
  interval plus five minutes) is **lost**. `sources.webhook.senders` lists
  each one with `last_beat`, `interval` and `lost`, and `sources.webhook.lost`
  names the lost ones.
- From the first heartbeat on, scripts count as in contact only while one
  that promised is still beating. A trip or a ping does not mend a broken
  promise, because nothing in one says which script sent it. So if one script
  sends a heartbeat, have every script send one.
- A tripwire reads `unheard` when no sender that could speak for it is in
  contact: honeypots are spoken for by OpenCanary or a script, tokens by
  Canarytokens or a script. When no sender at all is left in contact the
  scene says CONTACT LOST for the webhook.
- To retire a script, send its heartbeat once more with `"interval": 0`. It is
  forgotten; otherwise it stays lost, which is the point.
- At most 32 scripts are remembered, each name at most 64 characters. A 33rd
  is heard but not remembered, and its answer says `"promised": false`.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_TRIPWIRES_WEBHOOK` | (unset) | `1` turns the webhook on. It stays off (404) until a credential could be valid: a secret, or the `db` backend for site tokens. | no | no |
| `ATLAS_TRIPWIRES_SECRET` | (unset) | The webhook secret, at least 16 characters (`python cli.py tripwires-key --new-secret` prints a random one). Signs `X-Atlas-Signature` and derives the webhook key. | yes, `ATLAS_TRIPWIRES_SECRET_FILE` | no |
| `ATLAS_TRIPWIRES_STATE` | `<events dir>/tripwires.json` | When each sender (OpenCanary, Canarytokens, generic) was last heard and last tripped, what was refused, the scripts that promised a heartbeat, and the digests of bodies accepted in the last day. | no | no |
| `ATLAS_TRIPWIRES_REQUIRE_TIME` | (unset) | `1` refuses a webhook body that carries no time of its own and no signed timestamp ([a message sent twice](#a-message-sent-twice)). Leave it unset until every script sends one. | no | no |

### Turning tripwires off, and removing them

- **Stops:** unset `ATLAS_TRIPWIRES_WEBHOOK` (and the secret) and restart,
  and take the decoy feed out of Settings, Sources. Nothing is heard and no
  trip reaches the map.
- **Stays:** trips already heard stay in the event history; the tripwires
  stay on the map until they are removed in the map editor; when each sender
  was last heard stays in `ATLAS_TRIPWIRES_STATE`.
- **Left elsewhere:** the honeypots and canary tokens themselves, and the
  webhook address set in each (OpenCanary's logger handler, each Canarytoken's
  alert URL). Retire them where they were made.

### Accounts has no switch

ACCOUNTS has nothing to turn off: nothing runs and nothing calls out. Each
roster is part of its host's entry in the map and is removed on that host's form.

## Alerts

Alerts send a short message to ntfy, Gotify, a JSON webhook or Discord when a host, a
collection, a network or an upstream changes state and stays in it for as long as a rule says,
plus an optional daily digest. Each kind of destination is declared once in
`Web/senders/`; every kind goes through the same checks in `Web/alert_send.py`.
An admin makes a rule in NODES, from the bell
beside a host or beside a collection or a network, and sets up where word goes
(the destinations, the daily digest, and the log of sends) in Settings › Alerts.
A rule on an [upstream](#upstreams-the-outside-services-a-site-relies-on) is made in Settings › Alerts, and names one upstream.
They are **off** until the operator sets both `ATLAS_ALERTS=1`
and a non-empty `ATLAS_ALERT_HOSTS`. While either is missing nothing is sent,
and the admin routes that save or test answer 403 with that reason.

A Discord destination is a channel's incoming webhook. Its address stops at the
webhook's id, `https://discord.com/api/webhooks/<id>` (or on `discordapp.com`,
`canary.discord.com` or `ptb.discord.com`), and the token after the id is its
secret: put the token in `ATLAS_ALERT_SECRET_<NAME>` and name `<NAME>` in the
form. Atlas adds it to the path only when it sends, so it is never in the alerts
file, on the page or in the log. List `discord.com:443` in `ATLAS_ALERT_HOSTS`
first. Mentions are off (an `@everyone` or a role in a message pings nobody), so
is the link preview, and a message is cut to Discord's 2000 characters. Discord's
`?thread_id=` is not taken: an address may carry no query.

A Slack destination is an incoming webhook. Its address stops at
`https://hooks.slack.com/services`, and the three path parts after `/services`
(`T…/B…/token`) are its secret: put them in `ATLAS_ALERT_SECRET_<NAME>` and
name `<NAME>` in the form. Atlas adds them to the path only when it sends, so
they are never in the alerts file, on the page or in the log. List
`hooks.slack.com:443` in `ATLAS_ALERT_HOSTS` first. `&`, `<` and `>` are
escaped so `<!channel>`, `<!here>` and `<@…>` ping nobody, and link previews
are switched off.

An email destination sends over SMTP with verified TLS only: `smtps://host:465`
(implicit TLS) or `smtp+starttls://host:587` (STARTTLS that must succeed; plain
SMTP is never allowed). List the relay's `host:port` in `ATLAS_ALERT_HOSTS`
first; Atlas resolves it once, vets and pins the address, and verifies the
certificate against the host name. Each destination names one plain sender
(`from_addr`) and one plain recipient (`to_addr`), with no display name, comma
or line break. When the relay requires login, set `username` and name the
password's secret (`ATLAS_ALERT_SECRET_<NAME>` or its `_FILE`, bound to the
relay's origin); authentication is only ever sent after TLS is up, and both may
be left blank for an unauthenticated TLS relay. SMTP deliveries have a 15 s
wall-clock budget (3 s connect) and never record server reply text in the log.

Alerts ride the background poll (`ATLAS_ANNALS_POLL`), after each build of the
live feed. They add no thread and make no request except the sends. So they
fire only while that poll runs: not with `ATLAS_ANNALS_POLL=0`, and not under
the development server. `GET /api/v2/health` says whether the poll runs
(`annalist.running`, `annalist.last_tick`, for the worker that answered), and
whether it still finishes (`workers.annalist.stale`, for either worker). How
long a state must last is measured in polls, so a rule's minutes are only as
fine as the poll interval (60 seconds by default).

What a message may say is what a viewer with no access groups may see. A rule
on a host, service, scheduled job, collection or network that viewer cannot see
is refused when it is saved.
A host they cannot see is never named, listed or counted in a message, and a
rule's own name and note are never sent. A message about a host behind
another host that is down names that root once and lists what went with it,
instead of one message per host. A host inside a maintenance window sends
nothing. Acknowledging an event in the ANNALS stops it sending again. At most 6
messages a minute go to one destination and 30 an hour in all; anything over
that is sent as one "and N more changes, see Atlas" message at the next poll.

The daily digest (at an hour the admin picks, in the server's local time; RENEWALS counts
its days from the server's local date too, so set `TZ` on the container to your own zone)
lists certificates near lapsing, hosts nobody has reviewed in a number of
days, and, if chosen, the monitors the map has not charted. Devices a survey
saw but the map has not charted are not in it yet: no feed the poll builds
carries them.

The digest also says how many renewals are inside their notice window, as a
count and no name: what is paid for is an admin's to read in RENEWALS.

A touched [tripwire](#tripwires) can send too: Settings › Alerts › Tripwires,
off until an admin picks a destination. It sends at once, one message for the
trips a poll finds. Tripwires are for admins only and a destination is not an
admin, so the message says that a tripwire was touched and when, and never
which one, where it sits or what touched it. Acknowledge it in the ANNALS.

A renewal coming due can send too: Settings › Alerts › Renewals, off until
an admin picks a destination. When a renewal comes inside its notice window
(or past its date, still costing money) since the last poll, one message gives
how many, never which, from whom or what it costs. What is already due when it
is switched on is learned and not sent.

Certificates coming near lapsing follow the same rule: Settings › Alerts ›
Certificates, off until an admin picks a destination and notice window (1 to
365 days, default 30). The tick reads only the charted certificates and opens
no connection; when one enters the notice window or lapses since the last poll,
one message gives how many, never which host. Rules on scheduled jobs (`rite`)
live in Settings › Alerts › Scheduled jobs and fire on missed, late or failed
job transitions with the same wait, rate caps and hidden-host rules as hosts.
is switched on is not sent; the digest's count covers that.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_ALERTS` | (unset) | `1` lets alerts send. Off, NODES and Settings › Alerts say how to turn them on and save nothing. | no | no |
| `ATLAS_ALERT_HOSTS` | (unset) | The hosts a destination may name, as `host:port`, comma separated, for example `ntfy.example.internal:443,gotify.example.internal:8080`. An admin can only send to a host listed here. Loopback, link-local, multicast and unspecified addresses, the cloud metadata addresses (`fd00:ec2::254`, `100.100.100.200`, `192.0.0.192`), Atlas's own address and the addresses this machine's name resolves to are refused even when listed. The name is resolved once per send, given up after 3 seconds, and the connection goes to that address. Empty, nothing is sent. | no | no |
| `ATLAS_ALERT_SECRET_<NAME>` | (unset) | A destination's key, named in Settings › Alerts by `<NAME>` alone (`NTFY_LAB` reads `ATLAS_ALERT_SECRET_NTFY_LAB`). Sent as `Authorization: Bearer` to ntfy and a webhook, as `X-Gotify-Key` to Gotify, and as the end of a Discord webhook's path (the token). Atlas never stores it, shows it or logs it, and sends it only to the address it was named for: change the address and the admin names the secret again. The prefix the app reads is `ATLAS_ALERT_SECRET_`. | yes, `ATLAS_ALERT_SECRET_<NAME>_FILE` | no |
| `ATLAS_PUBLIC_URL` | (unset) | The address people reach this Atlas by, for example `https://atlas.example.internal/`. A message links to `<address>?place=<id>`. Atlas cannot know its own address behind a proxy, so unset, messages carry no link. Passkeys are bound to its host name and are offered only when it is an `https://` address (see Passkeys). | no | no |
| `ATLAS_ALERTS_FILE` | `<data dir>/alerts.json` | The rules, the digest and the destinations (secrets by name only). Written from NODES (rules) and Settings › Alerts (the rest). Never exported and never shown to a token. | no | no |
| `ATLAS_ALERTS_STATE` | `<data dir>/alerts-state.json` | The poll's own record for alerts: the last event handled, rules waiting out their minutes, the rate limit and the last digest day. Written under a lock so two workers send once. | no | no |
| `ATLAS_ALERT_LOG` | `<data dir>/alert-deliveries.jsonl` | One line per send: when, the rule's id, the destination's name, the events, and how it went (delivered, refused with the HTTP status, unreachable, blocked). Never a message's words or a secret. Mode 0600, kept 90 days, read by admins at `GET /api/v2/admin/alerts/deliveries`. | no | no |

## Metrics

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_METRICS_TOKEN` | (unset) | Turns on `GET /metrics` (Prometheus format: request counts and latency by route, chart fetches, source health, when each background worker last finished a turn, build info) for scrapers that send `Authorization: Bearer <token>`. Unset, `/metrics` answers 404. | yes, `ATLAS_METRICS_TOKEN_FILE` | no |
| `PROMETHEUS_MULTIPROC_DIR` | `/tmp/atlas-metrics` (set in the image) | Directory for prometheus_client's multi-process mode, so `/metrics` sums both gunicorn workers. Leave the image's value alone. | no | no |

## Theme

`ATLAS_THEME` (listed under [Core](#core)) picks a JSON file in
`Web/themes/<name>.json`; names are lowercase letters, digits and dashes. A
theme only needs the keys it changes; everything else falls back to
`plain.json`. To use your own theme with the container, mount the file
read-only at `/app/themes/<name>.json` and set `ATLAS_THEME=<name>`.

Two keys change the page rather than its words. `shell` is `rails` (the
default, set in `plain.json`) or `classic`. From a laptop up, the rails shell
puts the rail of scenes on the right, under a status band, and the map tools
(the Atlas button, zoom and the map's layers) on the left. The band runs
across the top: the map's name (or the
site you have zoomed into), the clock, live status, and counts of sites,
buildings, hosts, uplinks, degraded hosts and answering sources. The
search and the index button sit at its right-hand end. While the index is
open it takes the rail's place. Two buttons beside Settings in the index's
head change the layout, and the browser remembers both. One folds the band
into the index, leaving the index button capping the rail (hover it for the
search). The other swaps the side bars, so the scenes stand on the left and
the map tools on the right. The map stops at its edges: the charts above and
the network below are in Overview. A phone keeps its band of tabs and shows
no status band. The shell also replaces the title card with a loading screen
that ticks off each step. It shows the map's own title once the map is
charted, and the Outset Systems mark only while the setup wizard runs; the
sign-in page shows the same mark. `classic` has no status band and no
loading steps: the rail of scenes stands at the left edge (a band of tabs on
a phone), and it keeps the title card and panning into the sky and the
depths. `ATLAS_THEME=rails` is an older name for the default and still works. `stylesheet` names a
sheet in `Web/static/themes/` loaded after every other sheet; `plain.json`
names `rails.css` and `classic.json` names none. An unknown shell or a
sheet that is not there is ignored with a warning.

## App manifest links

These two only decorate the app's machine-readable manifest
(`/api/manifest`), which a dashboard or hub can read to draw a card for the
Atlas.

| Variable | Default | What it does | Secret | Settings screen |
|---|---|---|---|---|
| `ATLAS_LAB_URL` | (unset) | The URL of this instance, shown as the card's link. | no | no |
| `ATLAS_PRODUCTION_URL` | (unset) | A second URL for the card, such as a public demo. | no | no |

## The relay agent (outside `Web/`)

The optional push agent in `relay/` runs on another machine and reads two
variables of its own. The web app does not read them.

| Variable | Default | What it does | Secret |
|---|---|---|---|
| `ATLAS_RELAY_TOKEN` | (unset) | The per-site ingest token, if it is not in the relay's TOML config. | yes |
| `ATLAS_WEB_DIR` | (unset) | Where to find a checkout of `Web/` when the relay imports shared code from it. | no |

## API tokens and MCP

Settings → Connections issues tokens for scripts, local models and coding harnesses
(admins only). A token is shown once and stored as a hash. It is read-only, it sees what
a signed-in viewer with no groups sees, and it reaches only `lab-data`, `maps`, `signals`,
`rites`, `events`, `places/roster`, `overview`, `upstreams` and `openapi.json` under `/api/v2`, plus the MCP endpoint. [The API
guide](api.md) has each path with an example, and [`openapi.json`](openapi.json) is the
reference.

```
POST /api/v2/mcp        Authorization: Bearer <token>
```

The endpoint speaks MCP over HTTP, both the 2026-07-28 revision and the earlier
`initialize` handshake, and offers nine read-only tools. [Atlas for AI agents](mcp.md) lists
them and how an agent should read the answers. Settings shows the setup for each client.
A cloud tool sends what it reads to its model's vendor, so a token handed to one takes
this map off your network.

A client that can only start a command gets the same endpoint over stdio:
`docker exec -i atlas python cli.py mcp --token-file /data/agent.token`. Without
`--token-file` the command reads the API token from `ATLAS_TOKEN`, which nothing else uses.

If a proxy puts its own sign-in in front of the Atlas, point the tool at the Atlas directly:
that proxy's login cannot be answered with a token.

## Map styles with their own zoom

A region is a rectangle on one picture, so regions follow the art. The regions in your dataset
belong to the map's own default image. When a viewer picks another style (under **ATLAS**, **MAP
EDITOR**, BACKGROUND), the map shows that style's regions instead, or none. The map's own image
uses only those regions in its style file that say where on earth they are (`geo`, below), with
every region inside them, beside the dataset's; a dataset region with the same id wins.

A style brings its regions in a file beside the image, written by you and never uploaded. For
`island.webp`, that is `island.style.json`:

```json
{
  "label": "The Island",
  "regions": [
    {"id": "harbour", "name": "The Harbour", "map": "harbour.webp",
     "x": 40, "y": 55, "w": 20, "h": 15, "auto": true},
    {"id": "docks", "name": "The Docks", "map": "docks.webp", "parent": "harbour",
     "x": 10, "y": 30, "w": 50, "h": 40, "auto": true}
  ]
}
```

`x`, `y`, `w` and `h` are percent of the parent map, the same units the map editor uses. `label` is
the name in the style list, and the map takes that name while the style is chosen. `auto` opens the region when you zoom into it.
`"hidden": true` starts a region hidden: it has no frame and does not open until a viewer shows it
under **ATLAS**, **MAP EDITOR**, ZOOM MAPS, which keeps their choice in their own browser. A region
in your dataset takes the same key. An image a region names
is left out of the style list, because you reach it by zooming in. A file that cannot be read costs
the style its zoom, never the map.

A style can also arrange the map to suit its picture. `places` moves markers, by host id, and
`zones` moves the network names, by network id, in percent of the map. A region takes `places` too,
in percent of the region's own picture, for where a host sits once you zoom in:

```json
{
  "label": "The Island",
  "places": {"router": {"x": 42, "y": 61}, "nas": {"x": 30, "y": 48}},
  "zones": {"servers": {"x": 36, "y": 40}}
}
```

This changes the picture only, never your data. A host the file does not name stays where it is.

You do not have to write the spots by hand. Choose the style, turn on **Drag hosts on the map**
under HOSTS in the map editor's panel (**ATLAS**, **MAP EDITOR**), and drag the hosts and the network names; open a region to place
them on its own picture. **Save to map** writes the spots into the style's `.style.json` and leaves
the rest of the file as it was. An admin can save; a read-only Atlas cannot (the button is drawn
off there, and says so), so a shared or demo map keeps the layout it was given. A style built into the image cannot be saved this way: copy its
picture into `ATLAS_MAPS` under another name.

A style can bring its own words too. `words` maps a word the Atlas uses to the one this picture
uses, in the case it finds it: `{"realm": "kingdom", "realms": "kingdoms", "tripwires": "trip lines"}`.
Plain words only, up to 40 of them, and they change the Atlas's own labels, never a name in your
data. A viewer who turns on **Use standard words** in the map editor's panel (in Settings, on a phone) gets standard words on
every map instead. `"tripwire": "eye"` swaps the symbol that marks a tripwire for an eye.

A style can give a host a sigil. `logos` maps a host id to an icon the Atlas ships in
`static/icons/` (`{"my-server": "moon"}`): on this picture that host's marker takes the
icon's shape, in the host's own colour, and its card shows the icon. An emblem a theme lists in
`scenery_logos` belongs to the theme's own map and stands down on every other style.

`"bright": true` tells the Atlas the picture is a light one. Names then sit on a dark plate, and the
picture dims while the network layer is up or a host is split into its services.

`"geo": {"west": -180, "east": 180, "north": 84, "south": -58}` says the picture is a map of the
world and where on earth its edges are, in degrees: west and east from -180 to 180, south and
north from -90 to 90, west less than east and south less than north. The picture must be drawn
plate carree (equal steps of longitude and latitude) between those edges. A picture with `geo`
gets its sites marked on the 2D map where they are, from each site's latitude and longitude,
instead of where a host is dragged. Anything less than four such numbers is no `geo` at all.

`"night": "my-map-dark.webp"` names the picture to show instead under a dark scheme. It is a file
name, not a path: the night picture sits beside the style file and its day picture, in the same
folder, and must be the same size in pixels as the day picture; one of another size is not shown
and the day picture stays. The night picture is not offered as a backdrop of its own.

A region in the style file takes `geo` and `night` too, for its own picture: a country's or a
state's picture reached by zooming in. Inside a region with `geo`, the 2D map marks the sites that
fall on its picture, and a press on one goes to the site on the 3D map, as on the world picture.
Inside a region with `night`, a dark scheme shows its night picture, which sits beside the style
file like the style's own. A bad `geo` or `night` costs the region that key, never the region, and
a region with neither (a floor plan) is shown as before. Its `x`, `y`, `w` and `h` below are
where its `geo` falls on a world picture whose own `geo` is the one above:

```json
{"id": "c-us", "name": "United States", "map": "world-us.webp", "night": "world-us-dark.webp",
 "geo": {"west": -125, "east": -66, "north": 49.5, "south": 24},
 "x": 15.3, "y": 24.3, "w": 16.4, "h": 18, "auto": true}
```

A region with `geo` opens by zooming in only if it has `"auto": true`. A country's id is
`c-<country code>` and a state's is `s-<country code>-<state code>`, in lower case
(`c-us`, `s-us-ok`); that is what lets a country or state heading in the Index's PLACES
list open it. On the 2D map that heading, or a second zoom-in at the zoom ceiling, is the
way in (the bar has no country or state crumbs there); inside one, the map's own crumbs go
back up.
