# The Atlas API

Atlas never scans your network. What it holds is what a person charted and
approved, which makes it a good first question for a script or an AI agent:
ask the map what is here before acting on it.

This page covers what an API token can read. The machine-readable version is
[`openapi.json`](openapi.json) (OpenAPI 3.1), and a running Atlas serves the
same document at `/api/v2/openapi.json`. That document holds the token's
paths and nothing else. The routes the page itself uses are listed further
down, from [Alerts](#alerts-admins-only-never-a-token) to
[Every other route](#every-other-route), so an operator knows they exist;
they are not a contract.

## Turn it on, then get a token

Agent access is off on a new Atlas: every token is refused and the MCP endpoint
answers 404. An admin turns it on, and can turn it off again at any time, which
stops every token at once and keeps them.

1. Sign in as an admin.
2. Open Settings, then Connections.
3. Press **Turn on** beside "Agent access is off".
4. Choose what the token is for. **A local model or a script** makes a full
   token, which is what this page describes. **A cloud AI tool** makes a cloud
   token, which reads a reduced view through the MCP endpoint only and is
   refused on every path below with a 403:
   [Atlas for AI agents](mcp.md#what-a-cloud-token-reads) describes it.
5. Name the token, choose how long it lasts (30, 90 or 365 days, or never; 7 or
   30 days for a cloud token) and create it.

`ATLAS_AGENT_API=0` in the deployment keeps agent access off, and the Settings
screen cannot turn it on. `ATLAS_AGENT_API=1` starts it on. See
[the configuration reference](configuration.md).

The token is shown once. Atlas keeps only a hash of it, so a lost token is
revoked and replaced, not recovered. Revoking takes effect at once.

Tokens need accounts: a standalone Atlas with no sign-in has no admin to issue
one.

## What a token can and cannot do

- **It reads.** There is no write scope. Changes to the map are made by a
  person in a session.
- **It sees no more than a signed-in viewer with no groups, and a little
  less.** Hosts marked for a group are removed, along with every route,
  address, job and event that names them. Account rosters and tripwires are
  never sent to a token. Three more things a person reads and a token does not:
  - **Credentials in a URL.** A charted URL reaches a token without
    `user:pass@` and without its query string, whatever its scheme. A secret in
    a URL's path, or in a note that merely contains a URL, is not caught, so do
    not chart those.
  - **A job's own words.** What a scheduled job wrote about its run (its
    `note`) and the address it reported from are left out of `/api/v2/rites`.
  - **Who acknowledged an event.** An event says that it was acknowledged and
    when, not by whom or in what words. This holds for every viewer who is not
    an admin.
- **It opens ten doors**, listed below: nine read paths and the MCP
  endpoint. Every other path ignores the token
  and answers as it would to a stranger.
- **It is limited to 120 requests a minute.** Past that the answer is 429 with
  `Retry-After: 60`. The limit is one budget for the token, however many
  workers serve it. An address that keeps presenting no token or a bad one to
  the MCP endpoint is told to wait a minute as well.
- **It can be bound to where it is used from.** A new token works only from the
  local network (loopback and the private address ranges) unless you untick
  that when you create it; `"networks": null` in the request asks for any
  address, and a list such as `["192.168.7.0/24"]` names networks. From
  anywhere else the token is refused with 403 and stays valid. This stops a
  leaked copy being used from outside. It does not limit what a tool on your
  network does with what it reads, and it trusts the address Atlas sees: behind
  a reverse proxy, name the proxy in `ATLAS_TRUSTED_PROXIES` or every caller
  looks local. Settings, Connections shows the address Atlas sees you at.
- **Everything it reads is written down.** Each request a token makes adds a
  line to `token-reads.jsonl` in the data directory: when, which token, the
  address, the path or the MCP tool with its arguments, the answer's status,
  size and SHA-256, and how many charted hosts the answer named. A refusal of
  a valid token is logged with its reason. The answers themselves are not
  kept. An admin reads the lines for a token in Settings, Connections ("What it
  read") or at `GET /api/v2/admin/tokens/reads`. Lines are kept for
  `ATLAS_AGENT_LOG_DAYS` (90). Revoking a token does not erase what it read.

What a tool reads leaves with it. A cloud AI tool sends what it reads to its
model's vendor, so a token handed to one takes this map off your network:
names, IP and MAC addresses, service URLs and the notes you wrote. Use a local
model where you can. Atlas cannot tell where a client sends what it reads.

## Try it

```sh
export ATLAS=https://atlas.example.net
export TOKEN=atl_...

curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/lab-data"
```

If a proxy puts its own sign-in in front of Atlas, point the script at Atlas
directly. That proxy's login cannot be answered with a token.

Atlas checks who is asking in every mode that has sign-in: `accounts`, and
`hub` or `hybrid` (both refuse to start without `ATLAS_HUB_SECRET`).

## The paths

| Path | What it answers |
|---|---|
| `GET /api/v2/lab-data` | The whole map: hosts, zones, routes, addresses, racks, certificates, scheduled jobs |
| `GET /api/v2/signals` | Live health of hosts and services, and whether each source answered |
| `GET /api/v2/upstreams` | The outside services the sites rely on: the state of each and whose fault a problem is |
| `GET /api/v2/rites` | Every scheduled job and whether it ran |
| `GET /api/v2/events` | The history of state changes, newest first |
| `GET /api/v2/places/roster` | Every host, one row each: live state, network, addresses, review, repairs, nearest certificate, collections |
| `GET /api/v2/overview` | The realm at a glance: hosts by state, what is down and what depends on it, unacknowledged events, what went down in the last 30 days, repairs this week, lapsing certificates, review, changes, sources, favourites, upstreams |
| `GET /api/v2/maps` | The pictures the map can be drawn on |
| `GET /api/v2/openapi.json` | The reference for this list |
| `POST /api/v2/mcp` | The MCP endpoint, for AI tools |

### The map: `/api/v2/lab-data`

One JSON document. The sections you will use most:

- `nodes`: the hosts. Each has an `id`, a `name`, a `zone`, usually an `ip`
  and a `role`, and `links`, which are the services on it.
- `zones`: the network segments hosts sit in.
- `routes`: which host connects to which, as `from` and `to`. A route between
  two sites may say which networks it `carries`, as a list of zone ids; the maps
  then draw a line for each in the zone's colour.
- `cables`: the physical wiring, port to port. Each end is a host (`a`, `b`)
  or a stub (`a_stub`, `b_stub`), with its port (`a_port`, `b_port`), and the
  cable's `kind`, `vlan`, `tagged`, `poe_w`, `speed` and `state`. `stubs` are
  the gear the cables reach that is not a host (`id`, `name`, `kind`). A cable
  with a host you may not see at either end is not sent, and while anything is
  hidden from you a cable's `note` is not sent either.
- `prefixes`, `interfaces`, `racks`, `certs`, `rites`: addresses, ports, the
  rack, certificates and scheduled jobs.
- `names` (what each name is meant to be) is never sent to a token.

No field is promised present. Atlas serves a hand-edited dataset as it is and
keeps keys it does not know, so read defensively.

Each host may carry `provenance`, stamped by Atlas whenever the host changes:

```json
"provenance": {
  "charted_at": "2026-11-09T21:14:03Z", "source": "unifi",
  "changed_at": "2026-11-09T21:14:03Z",
  "reviewed": false
}
```

`reviewed` is false for a host an import wrote and nobody has checked, and
true once a person saves it by hand or marks it as checked in the Desk
(`reviewed_at` says when). `changed_since_review: true` is added when a host has
changed since it was reviewed, most often because an import added to it: the
review stands, and what changed is unconfirmed until the next one. Who charted,
changed and reviewed a host is kept too, and shown to admins only: a token
is told when and whether, not who. A host with no `provenance` was charted before Atlas kept it:
treat who and when as unknown. Nothing a client sends under this key is kept.

The reply carries an `ETag`. Send it back as `If-None-Match` and an unchanged
map answers 304 with no body:

```sh
curl -s -o map.json -D - -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/lab-data" | grep -i etag
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $TOKEN" \
     -H 'If-None-Match: "<the etag>"' "$ATLAS/api/v2/lab-data"
```

### Live health: `/api/v2/signals`

```sh
curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/signals"
```

`nodes` and `services` map an id to a `state`: `healthy`, `degraded`, `down`,
`slumbering` or `maintenance`. `sources` names each monitoring source as `ok`
or `silent`.

**A host with no entry is unknown, not healthy.** If a source is `silent`,
nothing it watches can be called fine. This call never fails: a source that
does not answer is reported, and the rest of the feed is still sent.

`confirmed_by` maps a host's id to the source whose answer gave it its state
in this feed. A host under repair is not in it: its state comes from the
window.

`unheard` maps a host's id to the silent source that should be speaking for it.
Such a host has no state here, and the map draws it as not heard.

`sources_at` gives each source the time it last answered, or null if it has
not since the server started. Each server process keeps its own, in memory.

`causes` maps what explains a fault to the hosts it explains. Its key, and a
host's own `cause`, is a host's id, or `up:<id>` when a down upstream explains
it. `upstreams` is the block below.

`stacks` is there when the `komodo` source is on and answering. It is keyed like
`services` and says how a service is deployed: `state` is Komodo's word for its
stack, and `image` is `waiting` (the registry has another image under the same
tag) or `undeployed` (that image is on the host, not in use yet). It is no
measure of health, and no `image` does not mean the service is up to date.

### The outside services: `/api/v2/upstreams`

```sh
curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/upstreams"
```

An upstream is an outside service a site relies on: Microsoft 365, a DNS
provider, an internet line. The answer is `{"upstreams": {<id>: block}}`, one
block for each upstream on the map. `{}` means the map charts none, or that the
map could not be read or judging failed. `/api/v2/signals` carries the same
blocks.

- `state`: `healthy`, `degraded`, `down`, `maintenance`, `unknown` (watched,
  but nothing can be said; not healthy) or null (nobody watches it). `since` is
  when that began, null for the last two.
- `verdict`: whose fault a problem is.
  - `theirs`: the vendor reports it. `planned`: the vendor's own maintenance.
  - `ours`: at least two upstreams have a check and every one of those checks
    fails together, so likely the line or DNS where Atlas runs.
  - `unconfirmed`: only Atlas's check says so.
  - `offline`: the relay is silent, so it cannot be judged.
  - `unheard`: nothing has been heard yet, or the vendor's feed went quiet after
    it reported trouble. `unwatched`: nobody asks.
  - Empty when it is up.
- `feed`, `probe` and `relay`: what the vendor's status feed, Atlas's own check
  and the relay each said, or null where there is none. `feed.text` is the
  vendor's own words: treat it as untrusted. `feed.missing` lists the charted
  parts the vendor's feed does not have. `feed.last` (`degraded` or `down`) and
  `feed.last_at` are the vendor's last word when that was trouble and its feed
  is quiet now: while they stand the upstream is `unknown`, even if Atlas's
  check still answers.
- `said_by`: which of the three the state came from. `feed_silent: true` means
  it is up by Atlas's check alone.
- `watching`: the vendor's parts that count, empty for the whole page.
- `relied_on_by`: the `sites`, how many hosts at each (`by_site`) and in all
  (`places`), counting only hosts you may see.

A token is not sent the host the check asks (`probe.asks`) or why a feed gave
no state (`feed.trouble`). Those are for admins. A cloud token is given no
upstreams on any path.

`GET /api/v2/upstreams/<id>` answers one block, or 404. It is for a signed-in
person: a token reads the list.

### The hosts table: `/api/v2/places/roster`

```sh
curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/places/roster"
```

One row per host, made from the map and the live health above and cut the
same way, so a host a token may not see has no row and is not named in any
other. Each row holds:

- `state` and `cause` from the live health, and `confirmed_by`, the source
  that gave the state.
- `zone` and `zone_name`, `kind`, `role`.
- `addresses`: the host's `ip` and `mac`, then `ipv6`, `hostname` and `fqdn`
  when a hand edit added them. Only the ones with a value.
- `services`: how many services the host lists.
- `charted_source`, `reviewed`, `reviewed_at`, `changed_since_review` and
  `unchecked`, from its `provenance`. Who reviewed it is for admins.
- `maintenance`: `now` when a repair window is open on it, and `next`, when
  the next one opens.
- `cert`: the certificate tied to this host that lapses first, with `days`
  left (negative once lapsed). Only a certificate whose `place` names the
  host counts; one that names it only in `host` is not guessed at.
- `collections`: the collections it is in, and `depends_on`.
- `premise`: the premise it stands in (its own `premise`, its rack's, its
  host's, or the one premise its older `location` text names), or null;
  `premise_path`, that premise's ids from the site down; `device`, what it is
  as a device (`laptop`, `printer` …) or null.
- `shows`: the level it is listed at, `site` or `floor` (its own `shows`, else
  its first collection's, else by its device: a laptop or a printer is a
  floor's); `headline`, true when it is one of the few things its site shows
  first.

Beside the rows: `zones`, `collections` (named lists of hosts; a collection
is not an access group), `premises` (every premise: `id`, `name`, `level`,
`parent`) and `stamp`, the map's version. A collection carries its own
`shows` when it sets one for its hosts.

With no query the answer is every row. Any of these parameters asks the
server to filter, sort and page instead, and the answer then also carries
`total` (how many rows matched), `offset` and `limit`:

- `text`: words to look for in a row.
- `state`, `zone`, `kind`, `collection`: keep rows with that value.
- `premise=<id>` keeps the hosts in that premise or under it,
  `device=<word>` one kind of device, and `shows=site` or `shows=floor` one
  level.
- `unchecked=1`: only hosts waiting to be checked. `stale_days=<n>`: only
  hosts with no review in that many days.
- `sort`: `name` (the default), `state`, `zone`, `kind`, `addresses`,
  `services`, `confirmed_by`, `reviewed`, `maintenance`, `cert` or
  `collections`. `dir`: `asc` (the default) or `desc`.
- `limit`: 1 to 2000 rows. `offset`: where the page starts, 0 by default.

A parameter the server cannot use answers 400 with one sentence.

The map's `premises` section is where things physically stand: `site`,
`building`, `floor`, `room`, `desk`, each with a `parent` of a broader level.
A premise named after a host a reader may not see is not sent to them, and a
site's `lat`, `lon`, `country`, `state` and `address` are sent to admins only.
A map file that still has a `sets` section is read as collections and saved
back as `collections`; the query parameter `set` is read as `collection`.

### The realm at a glance: `/api/v2/overview`

```sh
curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/overview"
```

The facts OVERVIEW shows, made from the map and the live health above and cut
the same way, so a host a token may not see is in no part of it. It stores
nothing and asks no source anything new.

- `states`: how many of your hosts are `healthy`, `degraded`, `down`,
  `slumbering` or under `maintenance`, how many have no state (`unknown`, not
  healthy) and the `total`.
- `down`: each host that is down or degraded on its own account, down first.
  A host whose fault another host you can see explains is that host's
  fallout and is left out. A host down behind a down upstream is still listed,
  with `up:<id>` as its `cause`. `downstream` lists every host that needs it,
  directly or through another, from `parent` and `depends_on` only.
  `declared: false` means nothing is declared to depend on it, which is not the
  same as nothing being affected.
- `unacked`: how many events nobody has acknowledged, of any gravity, and the
  newest eight.
- `critical`: what went down on its own account in the last 30 days (`days`),
  newest first: `count`, and up to 200 `items`, each with `at`, `kind`,
  `target`, `name`, `to`, the `place` it is on, and how it stands now
  (`status`: `cleared`, with `cleared_at` and the state it went to in
  `after`, or `down`, or `unknown` when it is no longer watched). A fault
  that another host's fault explains is not listed. `since` is set only when
  the kept history starts inside the 30 days, so the list cannot speak for
  the time before it. `latest` is the newest nine such events however old,
  in the same shape, for a list that is not cut to the 30 days.
- `maintenance`: repair windows open now (`now: true`) or opening within seven
  days, with this occurrence's `starts` and `ends` and the hosts in each. A
  window that names only hosts you may not see is left out, and so is one
  whose reason names one.
- `certs`: certificates with 30 days or fewer left, lapsed ones included
  (`days` is negative), soonest first, with the host each is tied to.
- `review`: `unchecked` (written or changed by an import and not checked
  since), `stale` (no review, or none in 90 days) and up to eight of the stale
  ones, never-reviewed first. When, never who.
- `changes`: for a token, `count_7d`, how many of its hosts changed in seven
  days. It names nobody. An admin in the browser gets the change log instead.
- `sources`: `all_ok` and how many are `silent`. Which one is silent, when
  each last answered and where its own console opens (`url`, `open_in`) are
  for admins: a token gets an empty `items`.
- `favourites`: the services marked as a favourite on the map
  (`links[].favourite`), as `internal` and `external` lists of `{label, url,
  open_in, place, opens}`, the most opened first and otherwise in the map's
  order. `opens` counts how often the page opened it, for everyone on this
  Atlas together. Only services the reader may see, and an address charted on
  two hosts is listed once.

- `upstreams`: the outside services your sites rely on, absent when the map
  charts none. `relay` is `ok`, `silent` or null, `charted` is how many
  upstreams the map charts, and `rows` holds one block per upstream (see
  `/api/v2/upstreams` above) in the map's order, each with its `id` and its
  `sites` as `{id, name, places}`, `places` being how many of the site's hosts
  rely on it. No rows means they could not be judged, not that they are up.

`generated_at` says when it was made. `admin` is always false for a token, and
the map's drift from its sources, which an admin also sees here, is not sent.

### Scheduled jobs: `/api/v2/rites`

Each job as charted, plus a `verdict`: `kept`, `late`, `missed`, `failed`,
`awaited` (watched, never reported) or `unwatched` (nothing is expected of
it). `age_s` is the seconds since it last reported. `last` holds when the job
last reported, how it ended and how long it took; `runs` is the recent history
of the same. A token is not sent the text the job wrote or where it posted from.

### History: `/api/v2/events`

```sh
curl -s -H "Authorization: Bearer $TOKEN" "$ATLAS/api/v2/events?limit=20&unacked=1"
```

- `limit`: how many, default 100. The history keeps 2,000.
- `unacked=1`: only events nobody has acknowledged.

Each event says what changed (`kind`, `target`, `name`), from which state to
which, and when it was first observed. `kind` is `node` (a host), `service`,
`rite` (a job) or `upstream`. A `cause` means another fault explains this one:
a host's id, or `up:<id>` for a down upstream. A host behind an upstream keeps
its own gravity, so a `grave` event may carry a `cause`. `outlived: true` marks
a host still down after the host that explained it is back: its own outage
starts there, so `from` and `to` are both `down`, and it names no host as its
cause. `ack.at` is when someone acknowledged it; who, and what they wrote,
are for admins, and so is where an alert about it was sent.

### AI tools: `/api/v2/mcp`

The endpoint speaks the Model Context Protocol over HTTP, both the 2026-07-28
revision and the earlier `initialize` handshake. It offers nine read-only
tools. [Atlas for AI agents](mcp.md) has the setup, the tools and how an agent
should read the answers.

## Alerts: admins only, never a token

The alerts' own routes (used by NODES and Settings › Alerts) are listed here so an operator knows they exist.
They belong to the page, not to this contract, and every one of them refuses a
token (403): they sit behind the admin check, and an API token reads as a
viewer with no groups. Writes need the page's write header (`X-Atlas-Write`),
a same-origin request, and a writable Atlas (`ATLAS_READONLY` refuses them).
While alerts are off (`ATLAS_ALERTS` unset, or `ATLAS_ALERT_HOSTS` empty) the
read still answers, and the save and the test send answer 403 with how to
turn them on. See [Alerts](configuration.md#alerts) for the settings.

| Route | What it does |
|---|---|
| `GET /api/v2/admin/alerts` | `{doc, stamp, status, states, kinds}`. `doc` holds `rules`, `digest`, `tripwires`, `renewals` and `destinations`. A destination's `secret` is the secret's name only, with `secret_bound` saying whether it is bound to the destination's address; the value is never returned. `status` says whether alerts are on, which hosts are allowed, whether `ATLAS_PUBLIC_URL` is set, the poll's interval, whether it runs in the worker that answered, when any worker last ran the alerts, and the ids of rules suspended because their target is no longer visible to a viewer with no groups. `states` are the states a rule may name. `kinds` are the kinds of destination that can send, in the order offered, each `{kind, label, fields}` as declared in `Web/senders/`; Settings › Alerts draws its destination form from them. |
| `POST /api/v2/admin/alerts` | `{doc, expect}`: replace the whole document. `expect` is the `stamp` you read, and is required (400 without it); a document changed since answers 409. Problems answer 422 with `problems`. A secret is bound to the destination's address when it is named; a changed address drops the binding (the answer's `notes` say so) until the secret is named again: a new name, or `"bind": true` on that destination. |
| `POST /api/v2/admin/alerts/destinations/<id>/test` | Sends "Atlas test from <the map's title>" through the same path as an alert, at most 10 a minute per admin (shared with the other connection tests). Answers `{outcome, status, why}` only: `delivered`, `refused` with the HTTP status, `unreachable` or `blocked`, never anything the receiver said. |
| `GET /api/v2/admin/alerts/deliveries?limit=` | The delivery log, newest first, default 100, at most 1000: `at`, `rule` (its id; `test`, `digest`, `tripwire`, `renewal`, `certificate` or `fold` for those sends), `destination` (its name), `events`, `outcome`, `status`, `why`, and `folded` on an "and N more" message. |

A rule is `{id, name, note, enabled, target: {kind: place|collection|network|service|rite|upstream, id},
to: [states], for_minutes: 0-1440, destination}`. The digest is `{enabled,
hour: 0-23 (the server's local time), destination, cert_days, review_days,
drift, uncharted}`; `uncharted` must be false for now. The optional `tripwires`
is `{enabled, destination}`: where a touched tripwire is sent. `renewals` is the same
shape, for a renewal come inside its notice window. `certificates` is
`{enabled, destination, days: 1-365}`, for charted certificates inside their notice
window. A save that leaves any of them out keeps what is stored. A destination is `{id,
name, kind: ntfy|gotify|webhook|discord|slack|email, url, secret}` (plus `from_addr`, `to_addr`, and optional `username` on `email` destinations); its URL may carry no user name,
password or query string, and its host and port must be in
`ATLAS_ALERT_HOSTS`.

## Renewals: admins only, never a token

RENEWALS keeps what is paid for: subscriptions, licences, domains, support
contracts, warranties. Each record has a cost per unit and billing cycle, a
quantity, a currency, a renewal date and a notice window. They live in their
own file (`ATLAS_RENEWALS_FILE`), never in the map, and every path here answers
an admin only. A write carries `X-Atlas-Write: 1` and `expect`, the `stamp` the
list was read with; a save someone else got in first answers 409.

| Path | What it does |
|---|---|
| `GET /api/v2/admin/renewals` | `{renewals, summary, stamp, categories, cycles, statuses}`. Each renewal carries `days_left` (negative once past), `attention` (still costing, dated, and inside its own `notice_days`) and `price_change_pct` against the cost before. Soonest first. `summary` counts `tracked`, `costing`, `attention`, `lapsed`, `auto_renews_unreviewed` and `price_hikes`, and gives per currency the yearly and monthly spend, what falls due within 30, 60 and 90 days, and what is paid once or on a term with no known length (`committed`). Amounts in two currencies are never added. |
| `POST /api/v2/admin/renewals` | `{renewal, expect}`. No `id` adds; an `id` changes that record. Fields: `name`, `vendor`, `category`, `cost`, `currency` (three letters), `quantity`, `cycle` (`monthly`, `annual`, `multi_year`, `one_time`), `term_years`, `renews` (`YYYY-MM-DD`), `auto_renews`, `notice_days`, `status` (`active`, `watch`, `cancelled`, `expired`), `url`, `notes`. A changed cost keeps the old one as history. 422 lists what is wrong by field. |
| `POST /api/v2/admin/renewals/<id>/delete` | `{expect}`. Removes one. |
| `POST /api/v2/admin/renewals/import` | `{csv, expect}`: the text of a CSV, at most 512 KB. Headers are matched loosely (a name column is enough). A row is found again by its `external_id`, or by its name and vendor, so the same file twice changes nothing; an import never changes a record's `status`, `notes`, `notice_days` or `url`, and never touches a record made by hand. One row that cannot be read refuses the file. Answers `imported: {added, changed, unchanged, notes}`. |
| `GET /api/v2/admin/renewals/export` | The list as CSV, a download that the import reads back. |

## Threats: admins only, and a packages token that only sends

THREATS keeps each machine's reported packages, the vulnerabilities matched
against them and the acceptances an admin recorded, in its own file
(`ATLAS_THREATS_FILE`), never in the map. Every `admin` path here answers an
admin only; writes carry `X-Atlas-Write: 1`.

| Path | What it does |
|---|---|
| `GET /api/v2/admin/threats?window=21d` | `{enabled, window, today, summary, hosts, history, feeds}`. `window` is `7d`, `21d` or `30d`. Each host carries `state` (`exposed`, `accepted`, `pending`, `unsupported`, `clear`), `node` (the charted host it matched by name, or null), `worst`, `kev`, `days_open`, `stale` (no report in 2 days, twice the collectors' daily round: listed with what it last said, its `state` is `stale` and `was` keeps the one before, `kev` is false and `last_kev` says if it had one, and it counts in none of the figures, the chart's days after it went quiet, or the marks), `unfixed` (advisories with no fix yet, not listed), `patches` (one a package: `installed`, the newest `fixed` among its advisories, `count`, the worst `severity`, `kev`, the first ids and the known-exploited ones) and its open `findings`, the worst 60 and every accepted one, each with `vuln_id`, `package`, `installed`, `fixed`, `severity`, `cvss`, `kev`, `kev_added`, `kev_name` and `accepted`. `summary` counts `hosts`, `exposed`, `kev`, `critical`, `high`, `medium`, `low`, `accepted`, `stale` (with `stale_exposed` and `stale_kev`, what those last had), `pending` and the oldest open finding, and `places` (`{expected, reporting, stale, silent}`): the map's machines expected to report, how many do, how many went quiet, and the names of those never heard from, with `unplaced` the reporters that match no charted host. A charted host is expected when it is `physical` or `vm`, a computer by its device type (blank, `server`, `storage`, `desktop`, `laptop` or `kiosk`), not `planned` and not `unmanaged`. With THREATS off and nothing kept no store is made. `history.days` is one entry a day of exposed machines by their worst severity, with the KEV part of each; `history.marks` are the days a matched CVE joined the KEV catalogue. |
| `GET /api/v2/admin/threats/marks` | `{nodes, kev, exposed}`: the hosts with an open, unaccepted KEV match on a machine heard from (what blinks on the map). Empty while THREATS is off, even over a kept store. |
| `GET /api/v2/threats`, `GET /api/v2/threats/marks` | The same two answers for every visitor, from an invented store, on a look-only demo only (`ATLAS_DEMO_FIGURES=1` with the bundled demo shown); `demo: true` rides on the first. 404 anywhere else. |
| `POST /api/v2/admin/threats/acceptances` | `{host_id, vuln_id, reason, expires_at}`. `reason` is required; `expires_at` (`YYYY-MM-DD`, after today) is optional. 201. 404 for a finding that is not open; 409 if it is already accepted. |
| `DELETE /api/v2/admin/threats/acceptances/<id>` | Withdraws an acceptance: the finding counts again. |
| `DELETE /api/v2/admin/threats/hosts/<id>` | Forgets a machine and its findings. If it reports again it starts afresh. |
| `DELETE /api/v2/admin/threats` | Forget everything: every machine, finding and acceptance, and the cached OSV and KEV records, then the file compacted. The body must be exactly `{"forget": "everything"}` (400 otherwise). Works with THREATS off, and makes no file where there is none. Answers `{ok, forgot: {hosts, findings, acceptances}}`. The packages tokens, and the machine each is tied to, stay in the token store; backups and snapshots of the file still hold what it held. |
| `GET /api/v2/admin/activity/pressure` | Who is pushing at each machine, beside THREATS and never counted in it: `{read_at, sources: {loki, prom}, hosts, places, apt_silent}`. `hosts` is by the sources' `host` label, `places` the same joined to the map by exact name. A machine carries only what was read for it: `ssh: {refused, accepted}` (the last 24 h, only when its auth log is in Loki), `crowdsec: {decisions}` (decisions its own engine made, not the community blocklist), `apt` (upgrades waiting). `apt_silent` lists machines with upgrades waiting that THREATS has not heard from in 2 days; empty with THREATS off. Kept five minutes; a source that is unset or fails answers nothing, with `error` when it failed. Admin-only. |
| `GET /api/v2/admin/activity/sign-ins` | When each account last signed in over SSH: `{read_at, days, hosts, places}`, `places` being `{place id: {account: time}}` to the hour, over the `days` Loki keeps (30). A charted host listed with no account in it is read and nobody signed in; one not listed is not read. No address is read. Kept fifteen minutes. Admin-only, like the roster. |
| `POST /api/v2/ingest/packages` | A collector's daily report, with a **packages** token (`Authorization: Bearer`). Schema 1: `{schema, hostname, os: {id, version_id, name}, kernel, packages: [[name, version, source, source version], ...]}` from Debian or Ubuntu, or `{..., os: {id: "windows"}, updates: [{kb, title, severity, cves}]}` from Windows. At most 4 MB and 12 reports a minute a token. A token belongs to the first machine (`hostname`) it reports for: a report for any other machine with it is refused, 403, and changes nothing. 404 unless `ATLAS_THREATS=1`; 403 on a read-only Atlas. The collectors are in `collectors/packages`. |

A packages token reads nothing: on any read route it answers 403.

## One check: the page's, never a token

Atlas's own checks answer through `/api/v2/signals`; the first two routes here ask about one of them, the third asks one host's chain. They belong to the page, and none is a token's door: a token is not looked at on them, so the request is refused as one with no session.

| Route | What it does |
|---|---|
| `GET /api/v2/checks/<key>` | The last answer of the check the map gives `key` (a host id, or a service key: `<place id>/<label>`, or the monitor its link names), for any signed-in viewer: `key`, `thing` (place or service), `authority` (`place`, `service`, or `shadow`/`shadow-place` beside a monitor, admins only), `type`, `asks` (the URL, address and port, or name, in words), `url`, `host`, `port`, `expect`, `every`, `retries`, `timeout`, `state` (what the live feed serves now), `stale`, `said` (the last answer), `fails`, `since`, `asked_at`, `heard_at`, `ms`, `error` (fixed words, never what the service sent), `status`, `tls` (the certificate seen; its `names` only for a viewer who sees everything) and `on` (the checks source is on). An unknown key, a thing with no check and a thing the viewer may not see all answer the same 404 `{"error": "no such check"}`. |
| `GET /api/v2/checks/history/<key>` | Hourly uptime and response-time rollups (`checks-history.db`) for one non-shadow built-in check (`?days=1\|7\|30\|90`, default `30`): `key`, `thing`, `days`, `uptime` (`24h`, `7d`, `30d`, `90d` as healthy-or-degraded over answered, `null` when nothing was answered) and sparse `hours` (`at`, `asks`, `asked`, `healthy`, `degraded`, `down`, `unasked`, `ms_min`, `ms_mean`, `ms_max`). Same clearance and 404 refusal as `/checks/<key>`; not open to API tokens. The look-only demo answers from invented figures (`demo: true`). |
| `GET /api/v2/reports/uptime` | The uptime report: every non-shadow built-in check the caller may see, over `?days=1\|7\|30\|90` (default `30`), against `?target=` (a percentage, default `99.9`). `rows` (worst first) carry `kind`, `name`, `host`, `key`, `uptime_pct`, `met` (`true`, `false`, or `null` until the check has 12 answers across a quarter of the window's hours), `answered`, `down`, `no_answer`, `est_minutes_down`, `mean_ms`, `max_ms`, `covered_pct`, `since`; `summary` counts them; `history_kept` is `false` when no check history is stored. `?format=csv` answers the same rows as a CSV file. Cut exactly as `checks/history` is. Not open to API tokens. The page that prints is `/report/sla`. |
| `POST /api/v2/admin/checks/run` | `{"key": ...}` and nothing else (400 otherwise): ask that check now and store the answer where a round would, so one failed ask is one failure of its retries. Admins only, with the write rules of every admin POST. Answers the GET's shape plus `asked: true`; `asked: false, stored: true` with the stored answer when another worker holds the store; 429 with `Retry-After` when the check was asked less than 20 seconds ago or `ATLAS_CHECKS_PER_MINUTE` checks were asked in the last minute; 409 with `why` when a Kuma monitor watches it (`kuma`, and the `monitor`) and "Check beside Kuma" is off, when it is unmanaged, or when the checks source is off; 404 as above. |
| `POST /api/v2/admin/diagnose` | Where does it break? `{"id": "<place id>"}` and nothing else (400 otherwise: the body names a host, never an address). Asks one host's chain from the machine Atlas runs on, in order, and stops at the first step that fails: each thing on its path from the head of the network down to it, nearest the head first (`hop`); its charted DNS name, when its own check or one of its services names one (`dns`); the host itself, by its own check asked as `checks/run` asks it (and stored the same way), else a tcp connection to its address on a port the map charts for it (`place`); and, only when `ATLAS_DIAGNOSE_OUTSIDE` names an outside address, that address (`internet`). Each step asked costs one check of the `ATLAS_CHECKS_PER_MINUTE` budget; only the host's own check is stored. Admins only, with the write rules of every admin POST. Answers `{id, name, asked: true, steps, broke_at, path}`: each step is `{step, thing, name, asks, state, why, ms, error}`, `state` is `up`, `down` or `skipped`, `why` says why a step was skipped (`stub`, `no-address`, `no-port` (no check of its own, and no service Atlas asks at its address to lend a port), `off` (its check is `off`), `hidden` (its `thing` and `name` are null), `planned`, `unmanaged`, `kuma` (a Kuma monitor watches it and "Check beside Kuma" is off), `not-asked` (its address may not be asked, or it gave no answer at all), `busy` (another worker asked its check a moment ago), `stopped` (an earlier step failed), `late` (the steps before it took the chain past 45 seconds)), `error` says in fixed words why a step was down; `broke_at` is the index of the step that failed, or null; `path` is `{things, links}`, head first, null in place of anything that names a host the viewer may not see, and empty for a host nothing reaches. 429 with `Retry-After` and `why`: `soon` when the host, or its own check, was asked less than 20 seconds ago, `spent` when the minute's budget cannot cover every step (nothing is asked). The steps are weighed and counted against the budget together, before the first is asked. A hop asked less than 20 seconds ago is not asked again: its last answer stands. 409 with `why`: `unmanaged`, `planned`, or `off` (the checks source is off). 404 `{"error": "no such host"}` for an id that is no host the viewer may see. |

## WIRING's layout: the page's, never a token

Where an admin put each card on the WIRING canvas (the view the code calls `topology`), kept in its own file (`ATLAS_TOPOLOGY_LAYOUT`) beside the marker positions. It is not map data: a write makes no revision and has no undo. Neither route is a token's door.

| Route | What it does |
|---|---|
| `GET /api/v2/topology/layout` | `{v: 1, cards: {<id>: {x, y}}, stamp}` for any signed-in viewer: the cards of the hosts and stubs on that viewer's own map only, so a host hidden from them, and a stub whose every cable reaches one, is left out. `x` and `y` are the card's top-left corner in the canvas's units (a card is 176 by 64). `stamp` is a short hash of the file. A thing with no card here is laid out by the canvas itself. |
| `POST /api/v2/topology/layout` | `{cards, expect, replace}`. `cards` maps an id to `{x, y}` (finite numbers within 1,000,000, kept to a tenth) or to `null` (forget that card, so it is laid out again); `replace: true` makes `cards` the whole layout, so `{"cards": {}, "replace": true}` throws it away. `expect` is the `stamp` you read: a layout changed since answers 409 `{error, stamp}` with the stamp on file now, and nothing is saved. An id that is no host or stub on the map is not kept. Answers `{ok, saved, total, stamp}`. A body of another shape is a 400 with one sentence. Admins only, with the write rules of every admin POST (`X-Atlas-Write`, same origin, `ATLAS_READONLY` refuses it). |

## WIRING's connections sheet: the page's, never a token

The WIRING view's Connections CSV button. Any signed-in viewer may ask, and gets the rows of their own map: it is built from the dataset as `/api/v2/lab-data` gives that viewer, so a host hidden from them is in no column, not as a row, not as what a row is connected to, and not inside another row's path (its cables went with it, and the row that hung from it is left blank). It is not a token's door: a token is not looked at here, so a request with only a token is refused as one with no session. A tool reads the same thing from `/api/v2/lab-data`.

| Route | What it does |
|---|---|
| `GET /api/v2/topology/connections.csv` | One row per host, and per stub that has a cable, sorted by name. The columns are Device, Connected to, Port, Far port, VLAN, PoE (W) and Path to the head: the cable the device hangs from on its way up to the head of the network, its own port and the port at the other end, the cable's VLANs as the canvas writes them (`U10`, `U1 T10,20`), its watts, and the names from the device up to the head joined with ` › `. A device that hangs by no cable (a head, or one joined only by a route or as a guest to its hypervisor) has those columns blank: never a guess. A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is written with a `'` before it, so a spreadsheet does not run it. UTF-8 with a byte-order mark, CRLF lines, `Content-Disposition: attachment; filename="<map>-connections-<YYYY-MM-DD>.csv"` (the server's own day), `Cache-Control: no-store`. |

## THE NAMES: the page's, never a token

Every name the map uses, and what it is meant to be. The map's
`names` section says it, by name or by domain: `{"name": "*.example.com",
"exposure": "internal"}` covers the domain and every name under it, an exact
name wins over a rule, and `exposure` is `public`, `internal`, `vpn`, or blank
on a rule ("not decided yet"). A token is sent neither the section nor the list.

| Route | What it does |
|---|---|
| `GET /api/v2/names` | For any signed-in viewer, built from their own map: `{generated_at, names, counts}`. One row per name a service's URL, a check or a certificate uses: `name`, `intent` (`public`, `internal`, `vpn`, `unset`, or `outside` when no entry covers it), `rule` (the entry that decided), `wildcard`, `in_use` (a URL or a check uses it, not only a certificate), `found` (`url`, `check`, `cert`), `uses` (`{place, place_name, service, via}`: `service` is null for a host's own check, `via` says `url` and/or `check`) and `cert` (the nearest certificate that vouches for it: `{name, expires, days}`, or null). `counts` has one number per intent and the `total`. An address and a single-label host are not names. Never stored. |

## Every other route

The rest of what a running Atlas answers, by group, so nothing is a surprise
in a proxy's log. These belong to the page: they change with it, no token
opens them, and `openapi.json` does not describe them. "Viewer" means anyone
the sign-in gate lets in. "Admin" routes also need a writable Atlas, the
page's write header (`X-Atlas-Write`) and a same-origin request for every
`POST` and `DELETE`.

Under `/api/v2` (every path in this table has that prefix):

| Routes | Who | What they do |
|---|---|---|
| `GET /health` | anyone | Liveness, for a monitor or a container health check: the version, whether the map reads cleanly, counts of hosts, networks and services, and whether the background poll runs. `sources` says how many live sources have not answered for ten minutes or more (`silent`), how many of those refused Atlas's key or password (`refused`), and `since` when. `workers` gives each background worker (`annalist`, `watch`, `threats`, `accounts_seen`, `looks`, `upstreams`) the seconds since it last finished a turn (`age`, null if it has not, or is switched off) and whether that is too long (`stale`). `looks` gives an anonymous count of hung scheduled looks (`hung`) and the earliest `since` timestamp. `healthy` is about Atlas alone and stays true, with a source silent or a worker stale. No names or addresses. |
| `GET /manifest` | anyone | The app manifest. Its schedule is sent to a verified caller only. |
| `GET /mcp`, `DELETE /mcp` | any caller | 405 with `Allow: POST`: the MCP endpoint has no stream to open and no session to end. |
| `GET /calendar?day=` | viewer | One day of the Atlas's own scheduled jobs, laid out as a calendar day. `fleet` is always false and `hub` always null: Atlas no longer asks a hub for other apps' jobs. No screen of Atlas's calls this; it is here for scripts. |
| `GET /charts`, `GET /charts/<key>?range=`, `GET /vitals/<place id>` | viewer | The chart catalogue, one chart's series, and a card's CPU, memory, disk and network vitals, from Prometheus and Loki. The charts of who is at the edge (client addresses, probed paths, SSH refused and accepted, bans, detections and alerts) are an admin's: anyone else has them listed `available: false` and is answered 403. |
| `GET /embeddable?url=`, `GET /whois?q=` | viewer | Whether a service may be shown in a pane, and a whois answer (off with `ATLAS_WHOIS=0`). |
| `POST /favourites/open` | viewer, from the page | Counts one opening of a favourite, so OVERVIEW can list the most used first. |
| `POST /positions`, `POST /rack` | admin | Save marker positions and the rack layout. |
| `GET /tripwires`, `GET /tripwires/setup` | admin, or anyone on a read-only Atlas with no sign-in | The charted tripwires with their trips, and the lines to paste into each sender. |
| `POST /ingest/packages` | a packages token | A machine's daily package list for THREATS (`ATLAS_THREATS=1`; see above). |
| `POST /ingest/tripwires` | its own key | The tripwires webhook ([configuration](configuration.md#tripwires)). |
| `POST /ingest/signals`, `/ingest/inventory`, `/ingest/observed`, `/ingest/hyperv` | a relay's token | What the relay agent pushes (`ATLAS_INGEST_ENABLED=1`). The `file` backend takes `/ingest/hyperv` alone, with a relay token from Settings; the rest need the `db` backend and its site token. |
| `POST /rites/<key>/beat` | the beat token | A scheduled job reports that it ran. |
| `GET /sites`, `GET /sites/<slug>/lab-data`, `/sites/<slug>/nodes`, `/sites/<slug>/observed` | viewer | The sites of the `db` backend; 404 on the file backend. |
| `GET /trust` | admin | The proxy-trust view, when one was built into the image. A demo set up with `ATLAS_DEMO_TRUST` shows its invented one to every visitor. |
| `POST /auth/login`, `/auth/login/mfa`, `/auth/logout`, `/auth/logout/all` (ends every session of the account); `GET /auth/me`; `POST /auth/mfa/setup`, `/auth/mfa/confirm`, `/auth/mfa/disable`, `/auth/password`, `/auth/me/emblem` | the person signing in | Sign-in, the second factor, and your own account. Only in `accounts` and `hybrid` modes. |
| `POST /auth/passkey/options`, `/auth/passkey/verify`; `POST /auth/passkey/register/options`, `/auth/passkey/register/verify`, `/auth/passkey/remove`; `GET /auth/passkey/list` | the person signing in | Passkeys (WebAuthn) for local accounts: sign in with one, and add, list or remove your own. Only where `ATLAS_PUBLIC_URL` is an `https://` address (configuration.md, Passkeys). |
| `GET` and `POST /auth/users`; `POST /auth/users/<name>/admin`, `/active`, `/groups`, `/reset-mfa`, `/password` (a local account's new password; the admin sends their own `current` password, and a `code` when they have an authenticator); `DELETE /auth/users/<name>` (or `POST /auth/users/<name>/delete`, the same act, for a caller whose proxy drops a DELETE's body); `GET /auth/audit` | admin | User management and the sign-in audit. `GET /auth/audit?limit=&kind=` returns the newest rows, 200 unless `limit` says otherwise and 500 at most; `kind` is `all` (the default), `failed` (only `login_fail` and `login_locked`) or `changes` (every other event), chosen before the limit is counted, and any other value is a 400. Every call that changes another account (create, `/admin`, `/active`, `/groups`, `/reset-mfa`, `/password`, delete) carries the acting admin's own `current` password in its JSON body, and a `code` when that admin has an authenticator; a single sign-on admin must have signed in within the last five minutes. |
| `GET /admin/context`, `/admin/dataset`, `/admin/dependents`, `/admin/revisions`; `POST /admin/ops`, `/admin/revisions/<id>/revert` | admin | The editor: read the map whole, write a list of typed changes, the change log and undo. |
| `GET /admin/saved-maps`; `POST /admin/saved-maps`, `/admin/saved-maps/<id>/open`; `DELETE /admin/saved-maps/<id>` | admin | Saved maps: the whole map kept under a name (`{"name": ...}`; the same name again replaces it, 24 are kept). Opening one puts it in the live map's place as one revision, so `revert` brings back the map that was up; `expect` (the stamp) refuses it if the map has moved on. The pictures and the hosts' spots on a picture are not part of a saved map. |
| `GET` and `POST /admin/maintenance`; `POST /admin/events/<id>/ack` | admin | Repair windows, and acknowledging an event. |
| `GET /admin/discovery`; `POST /admin/discovery/scan`, `/leases`, `/connection`, `/decide`, `/as-nodes`; `POST /admin/import/csv` | admin | Found devices waiting to be charted (scans, lease files, a connected system's list), the CSV import, and the honest drift summary from scheduled looks (`summary`, `survey_new`, `missing`, `moved`). |
| `GET` and `POST /admin/map-art`; `POST /admin/map-art/survey`, `/admin/map-art/<name>/layout`; `DELETE /admin/map-art/<name>` | admin | Map pictures: list, upload, draw one from OpenStreetMap (`{"query", "country"?}`; `country` is two letters, the country a bare zip code is looked for in first), save a style's layout, remove. |
| `POST /admin/locate` | admin | Where an address or a zip code is: `{"query", "country"?}` → `{"lat", "lon", "found", "matches"}`: the best place, and `matches`, up to three places best first (`[{"lat", "lon", "found"}]`) for the editor's "Which one" list. A query that is two numbers, `lat, lon`, is that place, asked of no one. Asked on the press of the map editor's Build map or Find of the service `ATLAS_ADDRESS_LOOKUP` names, else OpenStreetMap's Nominatim. Only the lookup: the site is saved through `/admin/ops`. 422 with one sentence when nothing is found. |
| `POST /admin/world-tiles` | admin | Fetch the streets round every placed site (the stored coordinates; the body is not read) into this Atlas's own tile file, from the Protomaps daily build of OpenStreetMap; tiles already held are kept and not fetched again. The buildings in its close-up tiles (zoom 13 to 15) are then swapped for the Overture Maps Foundation's outlines, read by byte ranges from Overture's public buildings file (the newest release), whenever tiles were fetched or a newer release is out; if Overture does not answer, the streets are kept without them. → `{"sites", "left_out", "tiles", "fetched", "bytes", "build", "v", "buildings", "houses", "houses_say"}`: `buildings` the Overture release in the file ('' for none), `houses` the outlines put in this time (null when none were), `houses_say` the sentence when they failed ('' otherwise). 409 when `ATLAS_WORLD_TILES` names the operator's own file or the data store is not files; 422 with one sentence when no site is placed or the source did not answer. |
| `GET /admin/starters`; `GET /admin/starters/<id>/thumb`; `POST /admin/starters/<id>` | admin | The starting maps (each says what it holds and whether it has a picture, `thumb`), the picture guided setup shows on a map's card (the `thumb.webp` in its folder, else the picture a map on a picture is drawn on, else 404), and beginning an empty Atlas from one. |
| `GET` and `POST /admin/auth`; `POST /admin/auth/test` | admin | Directory sign-in settings and a test of them. Saving settings requires the same proof as creating a token. |
| `GET` and `POST /admin/integrations`; `POST /admin/integrations/test`; `GET /admin/deployment` | admin | The live sources, a test of each, and the read-only list of every setting. |
| `POST /admin/tokens`; `POST /admin/tokens/access` with `{"on": true}` | admin | Create a token or enable agent access. In `accounts` and `hybrid`, sign in to Atlas itself and send the acting admin's own `current` password in the JSON body. Single sign-on admins must have signed in at their provider within five minutes instead (by its `auth_time`). Include a fresh `code` if the admin has an authenticator. In `hub` and `standalone` no extra proof is needed. |
| `GET /admin/tokens`; `GET /admin/tokens/reads`; `DELETE /admin/tokens/<id>`; `POST /admin/tokens/access` with `{"on": false}` | admin | List tokens, see what each read, revoke a token or turn agent access off. No password or code is required. |
| `GET /admin/connections`; `POST /admin/connections/test`, `/review`, `/import` | admin | The systems an Atlas reads (including explicit target-list connectors such as SNMP): configuration, lock state, per-connector scheduled-look interval and last-look status metadata (never raw candidates), test one (refusing changed URLs or added targets when secrets are left blank), review what it knows, add what was ticked. |
| `GET /admin/shadow` | admin | How often Atlas's own checks agreed with Kuma's monitors. |

At the root of the site, with no prefix:

| Routes | Who | What they do |
|---|---|---|
| `GET /api/status`, `GET /api/manifest` | anyone | The same answers as `/api/v2/health` and `/api/v2/manifest`. |
| `GET /` | viewer | The map page. |
| `GET /world-tiles` | admin, or anyone on an Atlas with no sign-in | The world map's tile file (`ATLAS_WORLD_TILES`, else the one the map editor fetched), read in byte ranges; 404 when there is none. |
| `GET /map-art/<name>` | viewer | A map picture. |
| `GET /report/<name>` | admin | A staged report as a page. A viewer who is not an admin gets a 403 page. `security` has a section per security scene (TRIPWIRES, KNOWN FLAWS, ACCOUNTS), each read from its scene when the page is opened and each saying when nothing has been checked or read; the SSH, CrowdSec, apt and sign-in readings never hold the page up: a section uses the last one Atlas holds, or says it was not read just now, and says nothing of them on an Atlas with no Loki or Prometheus. |
| `GET /auth/login`, `/auth/oidc/start`, `/auth/oidc/callback` | anyone | The sign-in page and the single sign-on round trip. |
| `GET /metrics` | the metrics token | Prometheus metrics; 404 when `ATLAS_METRICS_TOKEN` is unset. |

The sections above this one cover the alerts, renewals, checks, wiring and
names routes in more detail.

## Errors

| Status | Meaning |
|---|---|
| 401 | No token, or one that is not valid or has expired |
| 403 | A token tried something other than a read, agent access is off, a cloud token asked for a path other than the MCP endpoint, or the token is bound to networks the request did not come from |
| 404 | On `/api/v2/mcp`: agent access is off |
| 429 | Too many requests on this token, or too many without a valid token from this address; wait a minute |
| 500 | The dataset on disk could not be read |

A 401, 403, 404 or 429 from the token gate carries `{"error": ..., "reason": ...}`.

## What is stable

Atlas is 0.x, so anything can change between minor versions. Within that:

- The paths on this page, their parameters, the fields named in
  `openapi.json` and the MCP tool names do not change without a line in the
  release notes.
- `info.version` in `openapi.json` is the contract's own version and moves
  only when the contract does.
- Every other path under `/api/v2` belongs to the page. It changes with the
  page, with no notice, and a token cannot reach it anyway.
