# Installing the Atlas

> **Status: tested on a clean machine.** On 2026-10-18 these steps ran word
> for word on a clean Ubuntu 24.04 system with nothing cached: Docker Engine
> 29.9 and Compose 5.6 installed from Docker's apt repository, then the
> quickstart, sign-in, the demo lab and the uninstall, all as written (about a
> minute end to end on a fast connection). Earlier the same day they also ran
> on an existing Docker host, including the short-password case. Not yet
> tried: a full virtual machine with Docker running as a system service, and
> Docker Desktop on macOS or Windows. The SSH tunnel, tripwires, single sign-on, Hyper-V and charts
> sections came after that run, and so did the move to Compose 2.24 or newer, which has
> been run on an existing Docker host but not yet on a clean one. If a step does not work as written, please open an
> issue.

The Atlas runs as one container with one volume. The repository ships two
public compose files, both starting Atlas in **accounts** mode (real sign-in),
bound to `127.0.0.1` only, with its data in a named Docker volume:

- `compose.public.yaml` pulls the published image from
  `ghcr.io/outset-systems/atlas`.
- `compose.dev.yaml` builds the `public` stage from a local checkout as
  `atlas:local`.

## Requirements

- Docker Engine with Compose 2.24 or newer (`docker compose version` shows
  it). Docker Desktop should work too, though it is untested; see the status
  note above.
- `git`, to clone the repository (or fetch `compose.public.yaml` on its own).
- A few hundred MB of RAM, and about 1 GB of free disk if building locally
  with `compose.dev.yaml`. The image is based on `python:3.12-slim` and runs
  on `amd64` and `arm64`.
- A browser. Sign-in uses a `Secure` cookie, so over plain http only
  `http://localhost` works (in Chrome and Firefox). Anything else needs TLS in
  front, see [Put it behind a reverse proxy](#put-it-behind-a-reverse-proxy).

The app needs no outbound internet access to run. A few optional features
reach out, and only when you use them: the real-world map survey asks
OpenStreetMap services for map data, an address lookup asks the service you
name in `ATLAS_ADDRESS_LOOKUP`, the map editor's Build map and Find ask that
same service (or, with none named, OpenStreetMap's Nominatim) where a zip code
or an address is, and whois asks public whois servers. The world
map's streets come from one tile file Atlas serves itself, so a viewer's
browser asks no outside map service: either a file you give it
(`ATLAS_WORLD_TILES`), or one the map editor fetches when an admin presses
Build map or Fetch streets. That fetch reads the tiles round each placed site
from the Protomaps daily build of OpenStreetMap (`build.protomaps.com`,
`build-metadata.protomaps.dev`), which tells that host roughly where your
sites are. With neither, the world map stands on plain ground.

## Start it

```sh
git clone https://github.com/outset-systems/atlas.git && cd atlas
printf 'ATLAS_ADMIN_PASSWORD=%s\n' "$(openssl rand -base64 24)" > .env
docker compose -f compose.public.yaml up -d
```

The second line writes a random first-admin password into `.env`, which
Compose reads automatically. Use any password of **12 characters or more**.
A shorter one is refused: the app still starts, but without an admin, and
`docker compose -f compose.public.yaml logs atlas` says why. Fix the line
and run the `up -d` command again: the admin is created on that start,
because none exists yet. Or create the admin by hand as shown under
[First sign-in](#first-sign-in). No `openssl`, or on PowerShell? Write the
line by hand: `ATLAS_ADMIN_PASSWORD=...`. Avoid `$`, `#` and spaces in a
hand-written value, or put the value in single quotes.

Prefer to see every setting? Copy `.env.example` to `.env` instead and fill
in `ATLAS_ADMIN_PASSWORD`; the file explains each line. Port 5006 already in
use on this machine? Set `ATLAS_PUBLISH=127.0.0.1:5007` (any free port) in
`.env` and use that port in the commands below.

The first `up` pulls the published image (`ghcr.io/outset-systems/atlas`). To
build from your checkout instead, use `compose.dev.yaml` (`docker compose -f
compose.dev.yaml up -d --build`), which takes a few minutes on the first build.
Check it is running:

```sh
docker compose -f compose.public.yaml ps        # STATUS says "healthy" within a minute
curl -s http://localhost:5006/api/v2/health
```

### Variables the compose file reads

Set these in `.env` (or your shell) before `up`. They are compose settings.
Everything else in [configuration.md](configuration.md) can go in `.env` too,
because the file reaches the app whole. `up -d` applies a change; `restart`
does not.

| Variable | Default | Meaning |
|---|---|---|
| `ATLAS_TAG` | `0.2.0-dev.137` | Image tag `compose.public.yaml` pulls from `ghcr.io/outset-systems/atlas`. |
| `ATLAS_ADMIN_USER` | `admin` | User name of the first admin. |
| `ATLAS_ADMIN_PASSWORD` | (empty) | That admin's password, 12+ characters. Used only while no admin exists. |
| `ATLAS_PUBLISH` | `127.0.0.1:5006` | Host address and port to publish. `5006` alone listens on every interface. |
| `ATLAS_MFA_REQUIRED` | (empty) | `admins` or `all` makes those users enroll TOTP at sign-in. |
| `ATLAS_FALLBACK` | `empty` | `bundled` opens on the invented demo lab instead of a blank map. |
| `ATLAS_BRAND` | `The Atlas` | The name on the sign-in page. |
| `ATLAS_THEME` | `plain` | The theme. `classic` keeps the earlier layout. |
| `ATLAS_AUTH_MODE` | `accounts` | How people sign in. Leave it unless you front the Atlas with a signing proxy. |
| `ATLAS_TRUSTED_PROXIES` | (empty) | Address(es) of your reverse proxy, see below. |
| `ATLAS_INSECURE_COOKIES` | (empty) | `1` for testing over plain http from another machine. |

## First sign-in

**Docker on a server, not your desktop?** Sign-in needs `localhost` or TLS, so
reach the loopback port over SSH, then use the same address below:

```sh
ssh -L 5006:127.0.0.1:5006 you@your-server
```

For a quick test across a trusted LAN instead, set both `ATLAS_PUBLISH=5006`
and `ATLAS_INSECURE_COOKIES=1` in `.env`, then `up -d`. The first alone gives a
sign-in page that loops. For anything lasting, use a
[reverse proxy](#put-it-behind-a-reverse-proxy).

1. Open <http://localhost:5006>. You get the sign-in page.
2. Sign in as `admin` (or your `ATLAS_ADMIN_USER`) with the password from
   `.env`.
3. Open the menu (☰, top right) and press **Settings** (the gear in its
   head). Your account section has a "Change password" form; the Users
   section adds more people.
4. The map starts empty and offers a guided first setup: name your lab, choose
   how to start (your UniFi controller, a scan file, your router's leases, a
   CSV device list, or by hand), confirm the networks, then the devices. After that, every change to
   the map is recorded and the last 50 can be undone. Moved markers and
   rearranged racks are saved apart, with no undo.
5. To add a host later: **ATLAS → RECORDS**
   (or press `E`), then **+ new host**. Id, name, kind, realm, position and
   role are required; the rest can wait.

**Turn on TOTP for admins.** Add `ATLAS_MFA_REQUIRED=admins` (or `all`) to
`.env` and run `docker compose -f compose.public.yaml up -d` again. At
their next sign-in, each affected user is walked through enrolling an
authenticator app. Anyone with a local account can also turn it on without
that: **Settings → Account → Authenticator app → Turn on**.

The bootstrap variables do nothing once an admin exists, so leaving them in
`.env` does not create a back door. You can still delete the password line
once you have signed in.

**No password set?** The app starts without an admin and nobody can sign in.
Create one from the command line instead (it prompts for the password):

```sh
docker compose -f compose.public.yaml exec atlas python cli.py user-add admin --admin
```

The same tool lists, changes and removes accounts: `user-list`,
`user-passwd`, `user-mod --reset-mfa`, `user-del`.

**Want to look around first?** Set `ATLAS_FALLBACK=bundled` in `.env` and run
`up -d` again. The map opens on an invented demo lab (`home.example`,
`172.28.x.x`), with live-looking health from a demo status feed in the image
(used only while no other source is configured). The first change you save
turns that demo into your own copy and silences the demo feed, so
switch back to `empty` before you start charting your own lab. To start over
instead, delete the volume (see [Uninstall](#uninstall)). That deletes the admin
too, so keep `ATLAS_ADMIN_PASSWORD` in `.env` for the next `up`.

## Turn on tripwires

Tripwires light a marker when a honeypot or canary token is touched. Trips reach
the Atlas through a webhook, which is off until it has a secret:

```sh
printf 'ATLAS_TRIPWIRES_WEBHOOK=1\nATLAS_TRIPWIRES_SECRET=%s\n' "$(openssl rand -hex 24)" >> .env
docker compose -f compose.public.yaml up -d
docker compose -f compose.public.yaml exec atlas python cli.py tripwires-key
```

The last line prints the webhook key that senders use. Now open the Tripwires
scene, where **SET UP** gives the block to paste for OpenCanary, the URL for
Canarytokens, and a `curl` line for any script.

- **A sender must be able to reach the Atlas.** The blocks use the address your
  browser used, so open the Atlas through your
  [reverse proxy](#put-it-behind-a-reverse-proxy) first. `localhost` only works
  on this machine, and SET UP warns you when that is what it shows.
- **Test it.** Run the `curl` line once. Until something arrives, the scene says
  it is waiting for a first signal. Afterwards a quiet scene means nothing has
  been touched. The test shows up as an unmatched trip, which you can
  acknowledge.

## Sign in with single sign-on

Atlas signs people in through any OpenID Connect provider: Entra ID,
Keycloak, Authentik, Authelia, Okta, Google and others. At the provider,
register Atlas as a web application with the redirect URI
`https://<your atlas>/auth/oidc/callback` and the scopes
`openid profile email`, and have it put group names in a `groups` claim.
Then add to `.env`:

```sh
ATLAS_PUBLIC_URL=https://atlas.home.example
ATLAS_AUTH_BACKENDS=local,oidc
ATLAS_OIDC_ISSUER=https://auth.home.example/realms/home
ATLAS_OIDC_CLIENT_ID=atlas
ATLAS_OIDC_CLIENT_SECRET=<from the provider>
ATLAS_OIDC_LABEL=Keycloak
ATLAS_OIDC_ADMIN_GROUPS=atlas-admins
ATLAS_OIDC_ACCESS_GROUPS=atlas-admins,atlas-viewers
```

and run `docker compose -f compose.public.yaml up -d` again. The sign-in page
gets a "Sign in with Keycloak" button beside the password form.

- **Keep `local` until single sign-on works.** With `oidc` alone the password
  form is hidden, so prove you can sign in as an admin through the provider
  first.
- **Set `ATLAS_OIDC_ACCESS_GROUPS`,** or anyone the provider signs in for this
  client gets in as a viewer.
- **Entra ID sends group object IDs,** not names: put the IDs in
  `ATLAS_OIDC_ADMIN_GROUPS`. Keycloak needs a Group Membership mapper on the
  client. Every setting and the notes for each provider are in
  [configuration.md](configuration.md#openid-connect-single-sign-on).

## Read Hyper-V through the relay

Atlas does not talk to Hyper-V itself: WinRM is not something to open to it,
and the Windows account should stay on your network. A small relay on a
machine that can reach your hosts reads them with one fixed, read-only
PowerShell script and hands Atlas a snapshot. Standalone hosts only for now;
failover clusters and SCVMM are not built.

1. **On each Hyper-V host**, once, in an elevated PowerShell, enable remoting,
   make an account, and run `relay/hyperv-jea/Install-AtlasHyperVReader.ps1`
   for it ([the commands](../relay/README.md#hyper-v)). That registers a JEA
   endpoint where the account can run the one read and nothing else, so it
   needs no group on the host. Its password still lives on the relay only.
2. **On the relay machine**, copy `relay/relay.example.toml` to `relay.toml`,
   fill in the `[hyperv]` section, `pip install pypsrp`, and try it without
   sending anything:

   ```sh
   python relay/atlas_relay.py --config relay.toml --once --dry-run --verbose --dump ./out
   ```

3. **Bring the snapshot to Atlas.** Copy `out/hyperv.json` to the Atlas and load it:

   ```sh
   docker compose -f compose.public.yaml cp out/hyperv.json atlas:/tmp/hyperv.json
   docker compose -f compose.public.yaml exec atlas python cli.py hyperv-load /tmp/hyperv.json
   ```

   Or let the relay push it itself every six hours: set `ATLAS_INGEST_ENABLED=1`,
   make a relay token under Settings, Connections ("A relay on another network"),
   and put it in the relay's token file ([relay setup](../relay/README.md#setup)).
   With `ATLAS_MULTI_SITE=1` on the `db` backend the token comes from `python cli.py token-issue`.
4. **Review it** under Settings, Connections, Hyper-V, Review: each host and
   virtual machine is listed beside what the map already has, with how old
   the snapshot is, and nothing is added until you tick it.

## Turn on charts

The Atlas draws numbers but does not collect them. CPU and memory on a host's
card, its patch line and most built-in charts come from a Prometheus you run.
The log charts come from Loki. Neither ships in the Atlas image, and the map
works without them.

> **Status: not yet run on a clean machine.** The metric names, labels and
> screen names were checked against the Atlas's code, and the image versions
> exist in their registries. The setup steps have not been run
> from start to finish. If one does not work as written, please open an issue.

### What runs where

| Piece | Runs on | Gives the Atlas |
|---|---|---|
| [node-exporter](https://github.com/prometheus/node_exporter) | each machine you want numbers for | CPU, memory and network per machine |
| [cAdvisor](https://github.com/google/cadvisor) | each machine with containers to chart | CPU and memory per container |
| Patch script | each Debian or Ubuntu machine | the patch line and the upgrades chart |
| [Prometheus](https://prometheus.io/) | one machine | stores the numbers and answers the Atlas |
| [Loki](https://grafana.com/oss/loki/) (optional) | one machine | the log charts; setting it up is not covered here |

**These services have no sign-in.** Anyone who can reach their ports can read
what they serve, and cAdvisor runs privileged. The examples listen on one
private address that you choose, not on every interface. That still lets the
rest of that network in, so also limit ports 9100 and 8080 to the Prometheus
machine and 9090 to the Atlas's machine. Where the caller is a container on
the same machine, allow its Docker network's subnet as well. Ports that Docker
publishes bypass ufw's ordinary rules: filter those in Docker's
[`DOCKER-USER` chain](https://docs.docker.com/engine/network/firewall-iptables/),
which sees the container's port, so match a changed host port with
`-m conntrack --ctorigdstport`. Never forward these ports from the internet.

### 1. On each machine: the exporters

In a new directory, create `.env` holding that machine's private IPv4 address,
the same one the map has for it:

```sh
METRICS_ADDR=192.168.1.11
```

Beside it, create `compose.yaml`. Leave out `cadvisor` where Docker runs
nothing you want charted.

```yaml
services:
  node-exporter:
    image: prom/node-exporter:v1.13.1
    restart: unless-stopped
    network_mode: host
    pid: host
    command:
      - "--path.rootfs=/host"
      - "--web.listen-address=${METRICS_ADDR:?set it in .env}:9100"
      - "--collector.textfile.directory=/host/var/lib/node-exporter-textfile"
    volumes:
      - "/:/host:ro,rslave"

  cadvisor:
    image: ghcr.io/google/cadvisor:v0.60.6
    restart: unless-stopped
    privileged: true
    devices:
      - /dev/kmsg
    ports:
      - "${METRICS_ADDR:?set it in .env}:8080:8080"
    volumes:
      - /:/rootfs:ro
      - /var/run:/var/run:ro
      - /sys:/sys:ro
      - /var/lib/docker/:/var/lib/docker:ro
      - /dev/disk/:/dev/disk:ro
```

Start it with `docker compose up -d`. If port 8080 is taken, change the first
`8080` and use that port in step 3.

cAdvisor can answer and still see no containers. Check that this prints some:

```sh
curl -s http://192.168.1.11:8080/metrics | grep 'name="' | grep -v 'name=""' | head -3
```

If it prints none, look in `docker compose logs cadvisor` for "Registration of
the docker container factory failed". Where Docker's storage driver is
`overlayfs`, cAdvisor also needs containerd's socket. It looks at
`/run/containerd/containerd.sock`. If `sudo find /run -name 'containerd*.sock'`
shows another path, add it to the `cadvisor` service and start it again:

```yaml
    command: ["--containerd=<the path it printed>"]
```

### 2. On Debian and Ubuntu: the patch script

node-exporter does not count upgrades by itself. This script writes the counts
where its textfile collector reads them, and `cron.daily` runs it once a day:

```sh
sudo tee /etc/cron.daily/patch-metrics > /dev/null <<'EOF'
#!/bin/sh
set -eu
dir=/var/lib/node-exporter-textfile
install -d -m 755 "$dir"

# A failed simulation stops here, so it is never recorded as "0 pending".
plan=$(LC_ALL=C apt-get --simulate --with-new-pkgs upgrade)
reboot=0
if [ -e /var/run/reboot-required ]; then reboot=1; fi

tmp="$dir/patches.$$"
printf '%s\n' "$plan" | awk -v reboot="$reboot" -v now="$(date +%s)" '
  /^Inst [^ ]+ \[/ { total++; if (tolower($0) ~ /\(.*-security/) security++ }
  END {
    print "apt_upgrades_pending", total + 0
    print "apt_upgrades_security_pending", security + 0
    print "node_reboot_required", reboot
    print "patch_checked_timestamp_seconds", now
  }' > "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$dir/patches.prom"
EOF
sudo chmod 755 /etc/cron.daily/patch-metrics
sudo /etc/cron.daily/patch-metrics
```

- It counts installed packages that have an upgrade. A package pulled in new,
  such as the next kernel's, is counted through the package that requires it.
- It needs cron installed, which some minimal systems leave out.
- It counts from apt's cached package lists, so it is only as fresh as the
  last `apt-get update`.
- The card marks the patch line stale when its last check is more than 8 days
  old, so a machine whose cron stops running shows it after 8 days.
- `node_reboot_required` follows `/var/run/reboot-required`. On a system where
  nothing writes that file, it always reads 0.
- On other operating systems skip this step. Their cards show no patch line.

### 3. On one machine: Prometheus

In a separate directory, create `prometheus.yml`, with your own addresses and
names:

```yaml
global:
  scrape_interval: 30s

scrape_configs:
  - job_name: node
    static_configs:
      - targets: ["192.168.1.10:9100"]
        labels: { host: nas }
      - targets: ["192.168.1.11:9100"]
        labels: { host: docker-box }

  - job_name: cadvisor
    static_configs:
      - targets: ["192.168.1.11:8080"]
        labels: { host: docker-box }
```

Create `.env` there with `METRICS_ADDR` set to this machine's private address,
and this `compose.yaml`:

```yaml
services:
  prometheus:
    image: prom/prometheus:v3.16.0
    restart: unless-stopped
    command:
      - "--config.file=/etc/prometheus/prometheus.yml"
      - "--storage.tsdb.path=/prometheus"
      - "--storage.tsdb.retention.time=35d"
      - "--storage.tsdb.retention.size=10GB"
    ports:
      - "${METRICS_ADDR:?set it in .env}:9090:9090"
    volumes:
      - ./prometheus.yml:/etc/prometheus/prometheus.yml:ro
      - prometheus-data:/prometheus

volumes:
  prometheus-data:
```

Start it with `docker compose up -d`, then open
`http://<that address>:9090/targets` from a machine the firewall allows. Every
target should be UP. The longest chart window short of a year is 30 days, so
this keeps 35. Past 10 GB, older data is dropped sooner.

Three label rules decide whether the numbers find their place:

- **Scrape node-exporter at the host's charted address, port 9100 — or set
  Prometheus instance (`prom_instance`) on the host.** A card asks for
  `instance="<prom_instance>"` when set, else `instance="<address>:9100"` (an
  IPv6 address in brackets, as Prometheus writes it). A
  different name, another port or a relabelled `instance` without
  `prom_instance` leaves its CPU and memory empty.
- **Give every target a `host` label.** The upgrades chart names its lines by it.
- **Keep cAdvisor's `name` label.** The container charts group by it. They add
  together containers with the same name on different machines.

### 4. Point the Atlas at it

1. Open **Settings**, then **DATA SOURCES**.
2. Set **Prometheus URL** to `http://<that address>:9090`. Do not use
   `localhost`: inside the Atlas's container that is the container itself.
3. Add `prometheus` to **Live sources**, keeping what is already there. The
   patch line needs this.
4. Press **Test Prometheus**, then **Save**.

### 5. Switch on the cards and add the charts

The patch line needs nothing more. CPU and memory show only on hosts that ask
for them, and a built-in chart only after the map has a record that names it.
Press `E` to open the records, then:

1. Under **HOSTS**, edit each host you want vitals for, tick
   **Show live vitals** and save.
2. Choose **WATCHINGS** for a chart in the sky, or **SCRYINGS** for one in the
   depths. With standard words on, the sidebar keeps these names but their
   headings read CHARTS and REPORTS.
3. Add a record with a title, put a key from the tables below in
   **Native chart**, and save.

Nothing appears, and no error either, if the key is mistyped or its source's
address has not been saved.

### What the Atlas reads

If you trim what Prometheus stores, keep these. A dropped metric leaves an
empty chart, not an error.

For the cards:

| On the card | Metrics | Labels |
|---|---|---|
| CPU | `node_cpu_seconds_total` | `instance="<prom_instance>"` or `instance="<address>:9100"`, `mode` |
| Memory | `node_memory_MemAvailable_bytes`, `node_memory_MemTotal_bytes` | `instance="<prom_instance>"` or `instance="<address>:9100"` |
| Patch line | `apt_upgrades_pending`, `apt_upgrades_security_pending`, `node_reboot_required`, `patch_checked_timestamp_seconds` | `instance` whose part before the colon is exactly the host's address |

For the charts this guide sets up:

| Key | Metrics | Labels |
|---|---|---|
| `containers.cpu` | `container_cpu_usage_seconds_total` | `name` |
| `containers.mem` | `container_memory_rss` | `name` |
| `hosts.net` | `node_network_receive_bytes_total`, `node_network_transmit_bytes_total` | `instance`, `device` |
| `patch.pending` | `apt_upgrades_pending` | `host` |

These need software this guide does not set up:

| Key | Needs |
|---|---|
| `edge.bans`, `edge.scenarios`, `edge.active_bans` | CrowdSec's `cs_active_decisions` |
| `edge.detections` | CrowdSec's `cs_bucket_overflowed_total` |
| `edge.alerts` | CrowdSec's `cs_alerts`, with a `host` label |
| `edge.bouncer` | CrowdSec's `cs_lapi_bouncer_requests_total` |
| `edge.parsed` | CrowdSec's `cs_parser_hits_total` |
| `edge.status`, `edge.routers`, `edge.top_clients`, `edge.top_probes` | Traefik's access log in Loki as `job="traefik"`, in common log format |
| `edge.ssh_denied`, `edge.ssh_granted` | auth logs in Loki as `job="auth"`, with a `host` label |
| `llm.calls`, `llm.apps` | `<tag> ok` and `<tag> FALLBACK` log lines in Loki, with a `container` label ([settings](configuration.md): `ATLAS_LLM_LOG_TAG`, `ATLAS_LLM_CONTAINERS`) |

### Let an AI agent do it

An agent with a shell on your machines can do steps 1 to 3. It will be working
as root in places, so read each command before you allow it. Give it this
section along with the prompt:

```text
Set up metrics for my Atlas by following steps 1-3 of "Turn on charts" in the
Atlas's docs/install.md, which I have given you.

Machines (name, private address, runs Docker yes/no):
<list them>
Prometheus machine: <name>
Atlas machine: <name>

Rules:
- First look without changing anything, then show me your plan and wait.
- If node-exporter, cAdvisor, Prometheus or a script writing these metrics
  already exists, do not replace or reconfigure it until I agree.
- Scrape each machine by the address listed above, give each target a `host`
  label, and leave `instance` and cAdvisor's `name` label alone.
- Listen only on private addresses. Propose firewall rules; do not apply them
  until I agree.
- Do not read or print passwords, keys, other .env files or other containers'
  environments (so no full `docker inspect` or `docker compose config`).
- Finish by reporting each target's state and any metric in "What the Atlas
  reads" (cards, and the charts this guide sets up) that returns no data.
```

Then do steps 4 and 5 yourself, in the Atlas.

## Put it behind a reverse proxy

To reach the Atlas from other machines, terminate TLS in a reverse proxy and
leave the container on loopback. The proxy must pass the original host and
set `X-Forwarded-Proto` (the app uses it to know the browser is on https) and
`X-Forwarded-For`.

Serve the Atlas at the root of its own host name (for example
`atlas.home.example`). Running it under a sub-path has not been tested.

### Caddy

Caddy gets a certificate automatically for a public name, and sets the
forwarding headers for you. For a name only your LAN can resolve, add
`tls internal` inside the block and trust Caddy's root certificate:

```caddyfile
atlas.home.example {
    reverse_proxy 127.0.0.1:5006
}
```

### nginx

```nginx
server {
    listen 443 ssl;
    server_name atlas.home.example;

    ssl_certificate     /etc/ssl/certs/atlas.home.example.pem;
    ssl_certificate_key /etc/ssl/private/atlas.home.example.key;

    # map image uploads are capped at 24 MB by the app
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:5006;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # the real-world survey can take up to two minutes
        proxy_read_timeout 130s;
    }
}
```

### Trusted proxy setting

The Atlas believes `X-Forwarded-Proto` and `X-Forwarded-For` only from the
proxies you name. Without this setting it cannot tell the browser is on https,
and the sign-in throttle and the audit log see every request as coming from the
proxy. Tell the Atlas which address the proxy connects from:

```sh
# in .env
ATLAS_TRUSTED_PROXIES=172.18.0.1
```

Use the address **the container sees** the proxy connect from, which is not
always the proxy's own address:

- Proxy on the same host, connecting to `127.0.0.1:5006`: Docker forwards the
  connection, and the container usually sees the gateway address of the
  compose network. Find it with
  `docker network inspect atlas_default --format '{{(index .IPAM.Config 0).Gateway}}'`.
- Proxy in a container on the same Docker network: that container's address.
- To check, look at the first field of a request line in
  `docker compose -f compose.public.yaml logs atlas`: that is the address the
  app sees.

You can list several addresses or CIDRs, comma separated. A hop count (a bare
number) is refused. Leave it blank when nothing is in front of the app; a
header from an address not on the list is ignored, so a wrong value fails
safe (every client looks like the proxy, and the app sees plain http) rather
than open. The app logs a warning the first time it ignores an
`X-Forwarded-Proto` header.

## Backups

All state is in the `atlas_atlas-data` volume, mounted at `/data`. Back up the
whole volume. The files that matter:

| Path in `/data` | What it is |
|---|---|
| `atlas.db` | The map database (default for new installs; single-file SQLite, no WAL, `0600`). |
| `lab-data.json` | The map file, when running on the `file` store. |
| `positions.json`, `rack.json` | Hand-placed marker positions and rack layout. |
| `revisions/` | Snapshots of the dataset after every change. |
| `saved-map-<id>.json` | The maps saved by name in the map editor, one file each, beside the dataset. Back them up with it. |
| `events.json`, `heartbeats.json`, `maintenance.json`, `observed.json`, `relayed.json`, `scheduled-looks.json` | Event history, job heartbeats, maintenance windows, discovery results, the last Hyper-V snapshot a relay sent, and the latest read-only scheduled connector looks (`0600`, admin-only, rebuilt on the next look). |
| `tripwires.json`, `api-tokens.json`, `token-reads.jsonl`, `beats/` | When each tripwire sender was last heard, API tokens and what each one read, job drop files. |
| `alerts.json`, `alerts-state.json`, `alert-deliveries.jsonl` | Alert rules and destinations (secrets by name only), the alerts' own bookkeeping, and the log of sends. |
| `renewals.json` | What is paid for and when it renews. |
| `topology-layout.json`, `favourite-opens.json` | Where cards were put on the wiring canvas, and how often each favourite was opened. |
| `checks.json`, `shadow.json`, `checks-history.db` | The last answers of the Atlas's own checks, their comparison with Kuma, and hourly check uptime/latency rollups (one SQLite file, no WAL; rebuilt as checks run). |
| `maps/`, `reports/` | Uploaded map images and generated reports. |
| `accounts.db` | Users, password hashes, encrypted TOTP secrets, sign-in audit. |
| `auth-config.json`, `integrations.json` | Settings saved from the Settings screen (secrets encrypted). |
| `secrets/master.key` | **The encryption key.** |
| `secrets/session.key` | The session signing key. |

**Keep `secrets/master.key` with every backup of `accounts.db`.** It encrypts
the TOTP secrets in `accounts.db` and the secrets in `integrations.json`. A
backup restored without the key it was written with still lets people sign in
with their passwords, but every TOTP enrollment and every saved integration
key is lost: users must re-enroll MFA, and you must re-enter the keys. If you
supply the key yourself with `ATLAS_ENCRYPTION_KEY_FILE`, back up that file
too. Losing `session.key` only signs everyone out.

The backup holds password hashes and keys, so store it somewhere private.

A simple backup, with the app stopped so the SQLite files are consistent:

```sh
docker compose -f compose.public.yaml stop
docker run --rm -v atlas_atlas-data:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/atlas-backup-$(date +%Y%m%d).tar.gz -C /data .
docker compose -f compose.public.yaml start
```

To take an online snapshot of `atlas.db` without stopping the container:

```sh
docker compose -f compose.public.yaml exec atlas \
  python cli.py backup /data/atlas-backup-$(date +%Y%m%d).db
```

To restore into an empty volume:

```sh
docker compose -f compose.public.yaml down
docker run --rm -v atlas_atlas-data:/data -v "$PWD":/backup alpine \
  sh -c 'cd /data && tar xzf /backup/atlas-backup-YYYYMMDD.tar.gz && chown -R 1000:1000 /data'
docker compose -f compose.public.yaml up -d
```

The app runs as user id 1000, hence the `chown`.

## Upgrading

1. Back up (above).
2. Read the release notes for the version you are moving to.
3. Check `docker compose version` says 2.24 or newer. If you edited
   `compose.public.yaml`, move those settings to `.env` first: `git pull`
   stops at a file you changed.
4. Pull and recreate (set the new `ATLAS_TAG` in `.env` if pinning by tag):

   ```sh
   git pull
   docker compose -f compose.public.yaml pull
   docker compose -f compose.public.yaml up -d
   ```

   If you build from a checkout with `compose.dev.yaml`, rebuild instead:

   ```sh
   git pull
   docker compose -f compose.dev.yaml up -d --build
   ```

The file store needs no migration step. On SQLite (`db`), schema migrations run
automatically under a lock when the container starts (if a rollback lands an older image
against a newer database schema, startup refuses cleanly and names the revision).

Before rolling back past this release on a new SQLite install, set `ATLAS_DATA_BACKEND=db`
in `.env`: earlier releases treat an unset backend as `file` and would open an empty map
beside your untouched `atlas.db`. To roll back across a schema change, restore the backup
you took in step 1.

If you already ran an earlier release with `ATLAS_DATA_BACKEND=db`: the sites routes,
the relay's row-writing routes, site tokens on the tripwires webhook and sightings kept
in the database now need `ATLAS_MULTI_SITE=1` as well. Set it before you upgrade to keep
them as they were. Without it THE SURVEY reads `observed.json`, so sightings already in
the database are not shown until it is set.

## Uninstall

```sh
docker compose -f compose.public.yaml down        # stop and remove the container, keep the data
docker compose -f compose.public.yaml down -v     # also delete the data volume (cannot be undone)
docker image rm ghcr.io/outset-systems/atlas:0.2.0-dev.116  # or atlas:local if built with compose.dev.yaml
docker builder prune                              # optional: remove the build cache
```

Then delete the cloned directory, including `.env`.

## Running without the compose file

The image needs only a volume at `/data` and the environment variables you
choose. It asks for sign-in by default (`ATLAS_AUTH_MODE=accounts`), so give
the first admin a password, or nobody can sign in. The same setup with
`docker run`, reading that password from a file you create first:

```sh
printf '%s' "$(openssl rand -base64 24)" > admin_password.txt
docker build --target public -t atlas:local .
docker volume create atlas-data
docker run -d --name atlas --restart unless-stopped \
  -p 127.0.0.1:5006:5006 -v atlas-data:/data \
  -e ATLAS_AUTH_MODE=accounts \
  -e ATLAS_BOOTSTRAP_ADMIN_USER=admin \
  -e ATLAS_BOOTSTRAP_ADMIN_PASSWORD_FILE=/run/secrets/admin_password \
  -v "$PWD/admin_password.txt":/run/secrets/admin_password:ro \
  atlas:local
```
