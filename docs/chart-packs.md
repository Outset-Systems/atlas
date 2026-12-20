# Chart packs

Every chart Atlas can draw from Prometheus or Loki is an entry in a **chart
pack**: a JSON file you can read before anything is asked of your sources.
A pack is for one kind of stack. Atlas ships some, and you can write your own.

Atlas is never a free-form query proxy. A pack is read from disk when Atlas
starts and at no other time. No page and no API route takes a query or
returns one. A browser, an admin and an API token choose a chart's key and a
window from a list.

## The packs Atlas ships

| Id | For | Needs | On by default |
|---|---|---|---|
| `containers` | Docker hosts scraped by cAdvisor | Prometheus | yes |
| `hosts` | Linux hosts scraped by node-exporter | Prometheus | yes |
| `patch` | Hosts that publish pending upgrades through node-exporter's textfile collector | Prometheus | yes |
| `crowdsec` | A CrowdSec engine scraped by Prometheus | Prometheus | yes |
| `traefik` | Traefik's access log in Loki under `job="traefik"` | Loki | yes |
| `ssh` | sshd's lines from the hosts' auth logs in Loki under `job="auth"` | Loki | yes |
| `llm` | Apps that log one line per language-model call (`ATLAS_LLM_CONTAINERS`, `ATLAS_LLM_LOG_TAG`) | Loki | yes |
| `nginx` | nginx scraped by nginx-prometheus-exporter (stub_status) | Prometheus | no |
| `caddy` | Caddy with its own metrics switched on | Prometheus | no |
| `snmp` | Switches and routers scraped by snmp_exporter's `if_mib` module: traffic, errors, link speed and down ports, by port | Prometheus | no |
| `windows` | Windows machines scraped by windows_exporter | Prometheus | no |

The seven that are on by default are the charts Atlas had before packs, with
the same keys, so a map that names `chart: edge.status` draws what it drew.

The four that are off by default have not been run against a live exporter
by Atlas's authors. Their queries parse on a real Prometheus. The nginx,
Caddy and Windows metric names were read from each exporter's own
documentation; the switch pack's names are IF-MIB's own and could not be
confirmed against snmp_exporter's documentation.
If a chart stays empty, compare the metric names in the pack file with what
your exporter serves.

## Choosing packs

Set `ATLAS_CHART_PACKS` to the ids you want, comma separated, or to `all`:

```
ATLAS_CHART_PACKS=hosts,containers,caddy,snmp
```

Unset, the seven default packs are on. **Naming packs replaces the default
seven**: `ATLAS_CHART_PACKS=snmp` leaves only the switch charts, so name the
default ones you still want as well. A pack that is off lists none of its
charts. A chart whose source is not set (`ATLAS_PROM_URL`, `ATLAS_LOKI_URL`)
is listed as not available.

An admin sees every pack, whether it is on, what it needs and its charts in
**Settings › Data sources**, and at `GET /api/v2/admin/chart-packs`.

## Putting a chart on the map

A chart is drawn where the map names it: a watching with `chart: <key>`, for
example `chart: snmp.traffic`. The keys are in Settings › Data sources and
in `GET /api/v2/charts`.

## Writing a pack of your own

Put a `.json` file in the `chartpacks` folder of the data directory (beside
the map) and restart Atlas. A file there is on. Whoever can write that folder
can already set `ATLAS_PROM_URL`; it is the same trust.

```json
{
  "id": "garage",
  "version": 1,
  "title": "Garage door controller",
  "for": "The ESP32 on the garage door, scraped by Prometheus.",
  "fragments": {
    "door": "job=\"garage\""
  },
  "charts": [
    {
      "key": "garage.opens",
      "title": "Door openings",
      "kind": "bars",
      "unit": "count",
      "source": "prom",
      "window": "7d",
      "admin": false,
      "queries": [
        ["sum(increase(door_open_total{<<door>>}[$__step]))", "opened"]
      ]
    }
  ]
}
```

The rules, each enforced when the file is read:

- **`id`** is lower-case letters, digits and underscores. It may not be the id
  of a pack Atlas ships, or the first word of a key Atlas ships (`edge`,
  `hosts` and so on).
- **Every chart's `key`** starts with your pack's id and a dot. So a pack of
  yours can never replace a shipped chart or change who may see it.
- **`kind`** is `series`, `bars`, `stat` or `table`. **`unit`** is `pct`,
  `bytes`, `bps` or `count`. **`source`** is `prom` or `loki`.
- **`window`** (and the optional **`max_window`**) is one of `1h`, `6h`,
  `24h`, `7d`, `21d`, `30d`, `1y`. **`limit`** (optional) is how many series
  or rows are kept, 1 to 50.
- **`queries`** is one to six pairs: the query, and its legend. A legend may
  name a label as `{{label}}`.
- **Window tokens** in a query: `$__ri` (the rate interval), `$__step` (one
  bucket) and `$__range` (the whole window). A `table` adds up the whole
  window, so its query must use `$__range`. Grafana's `$__rate_interval`,
  `$__interval` and `$__auto` are refused.
- **Fragments**: text you use in several queries goes in `fragments` and is
  written `<<name>>`. It is put in once, as plain text. A fragment cannot
  name another fragment.
- **`admin`**: a chart in your own pack is shown to admins only unless you
  write `"admin": false`. Keep it admin-only when it shows who is knocking
  (client addresses, guessed paths, sign-ins); how busy something is can be a
  reader's.
- Limits: a pack file up to 256 KB, 40 charts a pack, 2000 characters a
  query, 20 packs of your own.

A pack that breaks a rule is left out, with the rest still loaded. Settings ›
Data sources names the file and says why in one sentence, and so does the
log at start.

Atlas names a series by the map where it can: an `instance` label of
`10.0.20.5:9100` is shown as the host the map calls it, and words of hosts a
viewer may not see are cut from an answer before it is sent.
