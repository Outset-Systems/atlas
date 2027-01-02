# Security policy

## Supported versions

The Atlas is in development (0.2). Only the latest release gets security
fixes.

| Version | Supported |
|---|---|
| the latest 0.2 release | yes |
| anything older | no |

Fixes ship as a new patch release and a new image tag on
`ghcr.io/outset-systems/atlas`.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

Report it privately through GitHub: open the repository's **Security** tab
and choose **Report a vulnerability** (GitHub's private vulnerability
reporting). Only the maintainers can see the report. If you cannot use
GitHub, write to security@outset.systems.

Please include:

- the version or commit you tested, and how it was deployed (auth mode,
  behind a proxy or not);
- what an attacker needs (network position, an account, an admin account);
- steps to reproduce, and what you expected instead.

What to expect: an acknowledgement within a week, a first assessment within
two weeks, and a fix or a plan within 90 days. We will agree a disclosure date
with you and credit you in the release notes unless you prefer not to be
named.

## Scope

In scope:

- the web app in `Web/` and its HTTP API;
- the published container image and `compose.public.yaml` as shipped;
- the relay agent in `relay/`;
- the GitHub Actions workflows in `.github/`.

Out of scope:

- `standalone` mode serving the map without a sign-in. That is what the mode
  does; the app warns about it at start, and the shipped compose file uses
  `accounts` mode.
- An admin doing admin things (editing the map, managing users, pointing an
  integration at a URL). Admins are trusted.
- Problems that need the hub secret, the master key or shell access to the
  host or container.
- Vulnerabilities in Prometheus, Loki, Uptime Kuma, a decoy service, a
  directory server or your reverse proxy, unless the Atlas makes them worse.
- Denial of service by sending a lot of traffic.

## Threat model

The Atlas holds a map of your network: host names, internal addresses,
service URLs, racks, certificates and schedules. That map is useful to an
attacker, so the main question is who can see it. In **standalone** mode
anyone who can reach the port can see and (with `ATLAS_ALLOW_INSECURE=1`)
change everything; it is meant for loopback or a trusted network only. In
**accounts** mode only signed-in users see the map; sign-in is throttled per
user and per client address, sessions expire, TOTP can be required,
directory sign-in uses LDAPS only, and single sign-on uses OpenID Connect
with PKCE. The sign-in page reveals neither the map's
name nor, through its Content Security Policy, the services the map links
to. In **hub** mode the Atlas trusts a reverse proxy that signs each request
with a shared secret; whoever the hub lets through can see the map, and
anyone who can reach the port directly and knows the secret could claim any
identity. **Hybrid** accepts either. In every mode, hosts and links marked
`require_group` are hidden from viewers outside that group, only admins can
write, and every write must come from the Atlas's own page (a custom header
plus `Sec-Fetch-Site`), which blocks cross-site request forgery. Secrets
saved in the app (TOTP secrets, integration keys) are encrypted with a master
key kept in `/data/secrets/`, so a backup of `/data` is as sensitive as the
running instance.

Three things reach past the people who sign in. An **API token** lets a
script or an AI agent read the map: it is off until an admin turns it on, is
read-only, sees less than a signed-in viewer, can be bound to the local
network, and every read is logged ([api.md](api.md)). **Alerts** send a
short message to an address an admin typed, only to hosts the operator
listed in `ATLAS_ALERT_HOSTS`, and say only what a viewer with no groups may
see. The **tripwires webhook** and the relay ingest sit outside the sign-in
gate, so their own key or token is the whole boundary. Tripwires, renewals
and where a site is on Earth (its coordinates and its street address) are
shown to admins only.

## Hardening log

### 2027-01-02

- **No monitoring source is followed to another address.** Prometheus, Loki and
  Kuma are asked where their setting says, by the live feed, the charts, the
  vitals and the Sources page's Test, and a redirect is refused. One that
  redirects now reads as lost contact, and Test names where it pointed: set
  `ATLAS_KUMA_URL`, `ATLAS_PROM_URL` or `ATLAS_LOKI_URL` to the final address.
- **Asking whether a service may be framed follows two redirects at most**, and
  none to a metadata or link-local address, or to loopback unless the service is
  there itself. Another address on the local network is allowed.
- **The relay sends its token to the address in its settings and nowhere
  else.** It followed a redirect with the token in hand. It also reads no more
  than 64 KB of an answer. Update the relay's copy of `atlas_relay.py`.
- **The machines' doors tell an address that keeps guessing to wait.** After 30
  bad or missing credentials in a minute, a relay push, a packages report or a
  tripwire webhook from that address is answered 429 before a token store is
  read, as the MCP endpoint already did. Each door counts for itself. Behind a
  reverse proxy, set `ATLAS_TRUSTED_PROXIES`, or every sender is one address and
  somebody else's guesses make a good relay wait. The log names the address. A
  tripwire sent with the webhook's own key or signature always gets in; one sent
  with a site token waits like the rest.
- **Two names for the sign-in mode that disagree stop Atlas from starting.**
  `docker-compose.yml` ignored `ATLAS_AUTH_MODE` and read only the older name. It
  hands over both now, and `standalone` beside an older name that asks for
  sign-in is refused rather than opened to everyone.
- **A relay push sent in chunks is read to 1 MB and no further.**
- **The public manifest is made without reading the map.**
- **A key Kuma or the decoy feed refused is not offered every 30 seconds.** It
  is tried again when the sources are saved, or once an hour, as UniFi's and
  Komodo's already were. A relay has no settings to save, and asks each time.

### 2026-12-22

- **A site's street address is for admins.** Its coordinates, country and state
  already were; the address reached every signed-in viewer and token. A map
  picture drawn from an address is no longer named after it, because every
  viewer is given a picture's name. One drawn before today keeps its name:
  draw it again and delete the old one.
- **"Confirm it is you" asks a single sign-on account for a real sign-in.** Any
  return from the provider in the last five minutes used to do, and a provider
  with a live session gives one without asking anybody. The provider's
  `auth_time` decides now.

### 2026-12-21

- **Signing out ends the session.** The cookie was the whole session, so a copy
  of it went on working for up to 12 hours after its owner had signed out. The
  server now keeps a list of the sessions that were signed out, and asks it on
  every request. "Sign out everywhere" still ends every session of the account.
- **A single sign-on session can no longer renew itself.** Changing one's own
  password or second factor used to start the session's clock again.
- **A forced enrolment is over once it is done.** A copy of its cookie could
  add a second factor of its own for the rest of its 15 minutes.
- **Views added since the redaction take the same cut.** The uptime report, the
  live feed, a chart's series and the schedule could name a host its reader may
  not see. While anything is hidden from a reader, a chart draws only the
  series that are named after a host or a service of theirs.
- **The map styles' files are no longer served.** They name hosts and where
  they stand, and went out beside the pictures with no sign-in.

### 2026-12-17

- **The idle sign-out works on an open tab.** The map asks for its live states
  every 30 seconds, and each request counted as use, so a page left open stayed
  signed in until the absolute limit. The page now marks what it asks by itself
  once nobody has touched it for a minute, and the server does not renew the
  session for it. The mark can only shorten a session.
- **The directory settings ask for the admin's own password.** They decide which
  directory groups are admins, and were saved on the session cookie alone.
  Saving them is now in the sign-in history, with the settings that changed.
- **Making an API token and turning agent access on ask for it too.** Both are in
  the sign-in history. Turning access off and revoking a token still take no
  password: they only take access away.
- **A passkey survives a change of `ATLAS_SECRET_KEY`.** The id a passkey files an
  account under was made from that key, so rotating it broke every passkey. Each
  account now keeps its own id; existing passkeys keep theirs, pinned at start.
  Start this release once with the old key before changing it. Changing a
  password still removes the account's passkeys.
- **A crafted SSH user name cannot pass for a sign-in.** ACCOUNTS and the SSH
  charts read only lines whose message is sshd's own from its first character.
- **A signed-out page says so and stops asking.** Its map no longer shows hosts
  as fine when nothing is being read.

### 2026-12-03

- The world map's tile file (`/world-tiles`) is served only to a viewer who is
  given the sites' coordinates (an admin, or anyone on an Atlas with no
  sign-in). The file is cut round the sites and its header says where, which
  the map already kept from other viewers. It is also sent `private`, so a
  shared cache in front of the Atlas does not keep one viewer's copy.
- A premise withheld from a viewer (its name names a place they may not see)
  now takes what stood under it along, and no place or rack still names it.
- Single sign-on: the discovery document, the key set and the userinfo answer
  are read at the address asked and a redirect is refused, as the token
  request already refused it. An `email_verified` of `"false"` sent as text is
  refused like the boolean.
- The decoy feed is read at the address set and a redirect is not followed,
  by the live source and by the Sources page's Test alike. Its read key rides
  in a header that would have gone along to wherever the redirect pointed. A
  feed that redirects now reads as lost contact, and Test names where it
  pointed: set `ATLAS_DECOYS_URL` to the final address.
- Hyper-V: a host's or a VM's name is kept as one printable line, so it cannot
  write a line of its own into the relay's log, and a count that is not a
  finite number is refused with a 422 instead of failing the request.

### 2026-11-26

- `hub` and `hybrid` modes refuse to start without `ATLAS_HUB_SECRET` (or with
  an `ATLAS_HUB_SECRET_FILE` that is missing or empty). Hub mode no longer
  falls back to believing a plain `X-Remote-User` / `X-Remote-Groups` header,
  which anyone able to reach the port could set to become an admin.
- `X-Forwarded-Proto` is believed only from the proxies named in
  `ATLAS_TRUSTED_PROXIES`. From any other peer every forwarded header is
  dropped, so a client cannot make the app think it is on https.
- The architecture notes said passwords are stored as PBKDF2 hashes. Werkzeug
  3 uses scrypt; older PBKDF2 hashes still verify.

### 2026-11-11

A review of what an API token and the MCP endpoint hand to a script or an AI
agent. The token mechanics held (random secrets stored as hashes, a
constant-time compare, expiry and revocation on every request, read-only).
What changed:

- Agent access is off until an admin turns it on in Settings, Connections.
  While it is off the MCP endpoint answers 404 and every token is refused
  before it is looked up. `ATLAS_AGENT_API=0` holds it off, and the Settings
  screen cannot undo that. Turning it off takes effect on the next request.
- `/api/v2/rites` no longer sends a token what a scheduled job wrote about its
  run, or the address the job posted from. The MCP tool never did.
- An event's acknowledgement tells anyone who is not an admin when it was
  acknowledged, not by whom or in what words.
- Events about a scheduled job that is hidden from a viewer are hidden too.
- A charted URL reaches a token without `user:pass@` and without its query
  string, whatever its scheme. A secret in a URL's path or in a note is not
  caught.
- A token no longer shares a cache key with a signed-in viewer who has no
  groups, since the two now read different bodies.
- In `hub` mode with no `ATLAS_HUB_SECRET` Atlas believes a plain header, so
  its port must stay closed to everything but the Hub. Tokens are refused in
  that mode, so that nobody opens the port for one.

Added the same day, from the same review:

- A token is made for a local model or for a cloud AI tool, and the kind is
  fixed when it is made. A cloud token reads only places a person has checked
  with nothing changed since, and only a short list of their fields: no IP or
  MAC address, URL, hardware, note, monitor name, rack, port, prefix or
  certificate. It opens the MCP endpoint only and lasts 30 days at most. A kind
  the code does not recognise gets this reduced view. A network is named only
  when a readable place sits in it, and a scheduled job is left out when its
  name names a withheld place.
- An import that adds to a place a person had already reviewed marks it
  `changed_since_review`. Text an import wrote can no longer sit unseen under
  a `reviewed: true`, and a cloud token stops reading the place until someone
  has looked again.

Known and not yet changed: a full token still reads the whole map, including
IP and MAC addresses, notes and names an import wrote. A cloud token still
sends the names of checked places and how they connect. There is no record of
what a token read. Atlas cannot tell where a client sends what it reads, so
use a local model, and give a token only to a tool you would show your network
diagram to.

### 2026-11-01

A defensive review of the app, the image and the publishing tooling. Fixed in
this pass:

- `cryptography` is now required at `>=46.0.7` (the old upper bound kept the
  image on a release with open advisories). The app uses Fernet only.
- Hub signed-identity tokens are refused when they claim a lifetime over 300
  seconds, and a signed token with a malformed `exp`/`iat` is refused rather
  than raising.
- Changing or disabling a second factor (`/api/v2/auth/mfa/setup`,
  `/mfa/disable`) now requires the current password and, when a factor is
  already enabled, a fresh code from it. The code is consumed. Re-enrolling
  over a live factor without that proof is refused.
- The code typed to confirm an enrollment can no longer be replayed at the
  login that follows; backup codes are burnt in the same statement that
  checks them, so two workers cannot both accept one.
- Directory sign-in never records the reserved admin group as an ordinary
  clearance group; the admin flag is the only admin path.
- The Content Security Policy adds `base-uri 'none'`, `form-action 'self'`
  and `object-src 'none'`.
- LDAP group scoping matches the base DN on a component boundary.
- The public build gate allow-lists every binary that may ship, fails on a
  theme file other than the public one, and fails when an exclusion entry
  no longer matches anything.

Added the same day, for an Atlas that strangers can reach:

- `GET /api/v2/whois` allows 20 questions a minute per client on each worker,
  and `ATLAS_WHOIS=0` turns it off.
- Every request body is capped just above the largest map image.
- A read-only `standalone` instance has no admin, since nobody signs in there,
  so it refuses `/api/v2/admin/*` and the trust map. Its tripwire reads stay
  open because that mode already shows every visitor the whole map.
- `/admin/import/csv` and `/admin/discovery/as-nodes` go through the write
  gate like every other write.

A second review the same day closed these:

- `next` on the sign-in page refuses control characters and backslashes anywhere
  in the value, because a browser removes tabs and newlines before it reads a URL.
- A right password no longer resets the failure count while a code is still owed.
- Sign-in spends the same time on an unknown name as on a known one.
- In hub mode, a named `ATLAS_HUB_SECRET_FILE` that is missing or empty refuses
  every request instead of falling back to unsigned headers, and `/api/manifest`
  shows its schedule only to a verified caller.
- The `frame-src` header holds only the origins of places this viewer may see,
  and only for a caller who has proved who they are.
- Rites, chart legends, event causes, repair summaries and MCP events no longer
  name a place hidden from the viewer.

Known and accepted:

- There is no request rate limit apart from sign-in, ingest and whois; put the
  app behind a reverse proxy that provides one.
