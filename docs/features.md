# What Atlas does

The full list, moved out of the README so the README fits on one screen.
Every picture is in [the README](../README.md); every setting is in
[configuration.md](configuration.md).

## Set up in minutes

- **Guided setup.** A new Atlas opens on six steps: name it and choose its
  ground, tick what you run, connect each source, review what they found,
  add an alert sender, and finish on the map with its editor open. Proxmox,
  Portainer, Komodo, NetBox, UniFi and Uptime Kuma are connected in place
  with a read-only key and a real Test; Prometheus, Loki, a decoy feed and
  the built-in checks are switched on beside them. What needs `.env` (the
  relay for Hyper-V, tripwires, single sign-on) says so, and what is not
  built yet (VMware, Aruba, Intune, a VPS, a wiki) is shown dimmed. The
  output of an nmap sweep you ran yourself, your router's DHCP leases (ISC,
  dnsmasq, Kea, Windows Server) or a CSV device list can be pasted instead.
  A machine two sources know is one row, and you review every row before
  anything is written.
- **Connections.** Under Settings, Connections, Atlas reads Proxmox VE,
  Hyper-V (through the relay), NetBox, Portainer, Komodo, UniFi and
  explicitly listed SNMP devices (read-only SNMPv3 or v2c for identity,
  physical ports and LLDP neighbours), each with a read-only credential.
  Review lists what each system knows beside what the map already has, and
  you tick what to add
  ([how a review reads](configuration.md#reviewing-what-a-system-knows)).
  Optional [scheduled looks](configuration.md#scheduled-looks) (off by
  default) read inventory connections on an interval without touching the map,
  surfacing new devices, charted origin hosts no longer reported, and moved
  guests or differing UniFi/SNMP cables in THE SURVEY, on the live admin
  badge, and as counts in the daily digest.
  Uptime Kuma, Prometheus and Loki are set under Settings, Sources.
- **Suggestions, not guesses.** A device from a sweep or a lease file arrives
  with a suggested type from its maker or its name, marked for you to check.
- **Edit in the browser.** There is a form for every field and an undo for
  the last 50 changes; every change is validated and recorded. The map editor
  changes how the map looks: its ground, a network's colour, a host's marker,
  and a box you draw on the map to make a room or a rack its own zoom map. Its
  Build map stands a site on the 3D map from a zip code or an address and
  fetches the streets and buildings round it for the 3D map to draw, and its
  PREMISES section builds the tree of sites, buildings, floors and rooms in
  place, one press away from HOSTS and the box tools while you move things;
  a host you drag can be put in a premise right there (dropped on a floor's
  plan, that floor is offered first). An empty Atlas can also begin from a starting map. **Saved maps:** the map
  editor keeps the whole map under a name (up to 24), and opening one is a
  single recorded change you can undo. On the `db` backend, NetBox
  and nmap importers also run from the command line.

## See the whole lab

- **One map of everything.** Hosts grouped into network zones, the links
  between them, and the services each one runs. Pan, zoom and open any host
  for its card. Rooms and racks open as their own maps as you zoom in (with
  links straight to one, `#region=<id>`).
- **Sites, buildings and floors.** By default the map stands on a world map,
  with every site where it is in the world; it can stand on a picture
  instead. Press a site to go down to its buildings, then a floor, then a
  room. With a map tile file of your own area the streets are drawn and a
  site's real building is lit; Atlas serves that file itself and asks no
  outside map service. The globe draws country borders and state lines, and
  the 3D map stops at a country or a state, from the bar's country and
  state crumbs, going no further out than it takes to show every site. A press
  on the bare map, Escape or the wheel pulled back goes one level out. A button
  switches a site between its angle and straight down, onto its hosts, and
  keeps the angle you like as the default; ROUTES draws the lines between
  the hosts there, each in its network's colour. Between sites every link is
  one line, coloured by what it is (a site link, a data centre link, a way
  out) and dashed red when it is down. Point at a site to open its links into
  the networks they carry, or press a network in the key at the foot of the
  map to follow it everywhere; at a site its links leave from the building
  they leave by, and on the 2D map ROUTES brings the links out. On every view
  a mark is green when it is up, red when it is down, amber when degraded or
  in maintenance, and grey when nothing watches it. A site or a building is
  amber when something in it is down, and red only when every watched host in
  it is; on a floor plan a host's ring is its network's colour. On the 2D map a country's or a
  state's own picture opens with a press on its land, from the Index's PLACES
  headings, or by zooming in again at the zoom ceiling; inside one, the map's own crumbs go back up. A site's country
  and state are worked out from its coordinates, and can be set by hand in
  the map editor's site form.
- **Everything one press away.** A rail of scenes stands at the right, the
  map's tools and layers at the left, and a status band across the top shows
  the map's name, the clock, live status and counts of sites, buildings,
  hosts, uplinks, degraded hosts and answering sources. The band can fold
  into the index, and the rails can swap sides. A phone gets a band of tabs,
  and each scene folds to a list and a sheet. The search (or `/`) finds any
  host, place, service or scene.
- **Filters on the map.** Among the map's tools: TRIPWIRES draws your
  tripwires where they stand, ROUTES the lines between hosts, TERRAIN the
  ground under the map, PRINTERS where the printers are, and WI-FI each
  access point with a circle round its building for its reach. PRINTERS and
  WI-FI are only there when some host on the map is a printer or an
  access point (its `device`).
- **Overview.** What wants attention, drawn over the live map: hosts by
  state, what is down and what depends on it, what went down in the last 30
  days, unacknowledged events, and your favourite services.
- **Wiring.** Every device as a card with its live state, every cable with
  the port at each end, its VLANs written as `U1 T10,20`, and PoE. An admin
  drags cards, draws, changes and removes cables, and adds stubs for what is
  not charted yet; the UniFi import offers the cables it can see. Switch to
  the infrastructure view, find a host, address or port, and export the
  drawing as SVG or PNG, the connections as CSV, or a site report for the
  printer.
- **Topology.** The network from the internet inwards, in tiers: every route
  by kind (WAN, edge, VLAN, mesh, telemetry), with a guest hanging under its
  host. Trace any hop.
- **Nodes.** Every host and service in one table, with its state, network,
  kind, addresses, who watches it and when a person last reviewed it. Filter
  by state, network or kind, save filters, group hosts into collections, and
  open one menu per row to check it now, ask *where does it break?* (each step
  from the gateway down), set a maintenance window or an alert.
- **Hardware, addresses and the rest.** Rack elevations in 2D and 3D, from
  a wall cabinet to a full-height rack, what each host shares out to its
  guests, an IP
  address view built on real CIDR maths with every DNS name the map uses,
  certificate expiry, a calendar of scheduled jobs that notices when one did
  not run, and an event history.
- **Renewals.** Subscriptions, licences, domains and support contracts: what
  each costs and the day it renews, soonest first, by hand or from a CSV.
  Admins only, and kept apart from the map.
- **Threats.** Which machines have a package with a known vulnerability and a
  fix waiting, which of those are on CISA's Known Exploited Vulnerabilities
  list, and for how long: four figures, a bar a day by severity, and each
  machine's missing patches. Machines report daily with a small collector
  (Debian, Ubuntu, Windows); Atlas asks OSV by package name and version only.
  A known-exploited match blinks its host on the map, and the security report
  has a KNOWN FLAWS section from the same list. With Loki and Prometheus set
  up, each machine also shows who is pushing at it (SSH refused, CrowdSec
  decisions, upgrades apt sees waiting), beside the flaws and never counted in
  them. Admins only, off until `ATLAS_THREATS=1`. The public demo shows it
  from an invented list.

## Know what is happening

- **Live health.** With no monitoring at all, Atlas checks the hosts and
  services you charted itself (HTTP, TCP, DNS, ICMP, a keyword or a JSON value,
  and when a certificate runs out), each on its own interval, keeping hourly
  rollups (`checks-history.db`) to draw a 30-day uptime bar and answer-time
  line on host cards and service panes: it asks only what is on the map, so it
  still never scans. The **uptime report** (NODES, "Uptime report") sets every
  built-in check you may see against a target over 24 hours, 7, 30 or 90 days:
  what met it, what missed, failed answers and an estimate of time down. It
  prints (and so saves as a PDF) and downloads as CSV. A verdict waits for the
  same history an uptime alert rule does (12 answers across a quarter of the
  window), maintenance windows are not taken out, and a service watched only
  by another monitor is not in it, because Atlas keeps no history for it. Prometheus and Loki fill the cards' vitals (CPU, memory,
  disk and network) and charts. Charts come in packs, one per kind of stack
  (Traefik, CrowdSec, nginx, Caddy, switch ports, Windows hosts and more), and
  you can write a pack of your own as a file: see [Chart packs](chart-packs.md).
  A UniFi controller can say what is connected
  right now, and Uptime Kuma can still drive the markers if you run it. Komodo
  can say what state a service's stack is in and that an image update is
  waiting under the tag it runs. A
  source that goes down only removes its markers; the map keeps working.
- **Upstreams.** Chart the outside services your sites rely on: an internet
  line, Microsoft 365, GitHub, a cloud. OVERVIEW lists the ones in trouble
  and says whose fault it is: the vendor reports it, the vendor planned it,
  only Atlas's own check says so, or nothing outside answers Atlas, which
  points at your side. It draws on up to three signals: the vendor's status
  feed (a Statuspage page, GitHub, Cloudflare or Microsoft 365 service
  health), one check Atlas asks itself, and whether the map's one relay is
  answering; when the relay is silent, upstreams read as not judged. A detail
  panel shows the three side by side, and a tag under a site's name on the map
  says which service is in trouble; on a crowded globe or 2D world picture a
  tag gives way before any site's name does. It is not a scanner: Atlas asks
  only the status page and the one address you charted for each, and Microsoft's
  sign-in and Graph hosts for Microsoft 365. It has two switches, both off to
  begin with: the **Upstreams** source in Settings, and `poll` on each upstream.
  The check runs where Atlas runs, not at a site, and your side is blamed only
  when at least two upstreams have a check and every one of those checks fails
  together. A vendor whose feed goes quiet after it reported trouble is not
  called up again until it says so. A premise lists what it relies on, and
  the hosts inside inherit it. Only a host's own list lets a down upstream
  explain that host's outage: the host still counts as down and still sends its
  own alert, naming what it is behind. A vendor's maintenance never silences a
  host. An alert rule names one upstream, and until the vendor confirms the
  trouble its message is titled "Atlas can't reach" and the name
  ([set it up](configuration.md#upstreams-the-outside-services-a-site-relies-on)).
- **Alerts.** Per host, service, scheduled job, upstream, network or collection, to
  Discord, Slack, email, ntfy, Gotify or a webhook, with an optional daily digest.
  A host or service with a built-in check can also alert when response time
  stays over a millisecond limit or when rolling uptime (24h, 7d, 30d or 90d)
  falls below a percentage; renaming a service leaves its check history under
  the old key, so an uptime rule on it waits until the new key has enough
  history again. When Prometheus (`ATLAS_PROM_URL`) is configured, a host with
  an address or `prom_instance` can also alert when CPU, memory or its fullest
  local filesystem stays above a percentage limit (a share mounted from another
  machine is not counted, so one full NAS is not a message from every host
  that mounts it). Prometheus reading rules ask
  Prometheus directly and cannot see Alertmanager's own rules: if Alertmanager
  already pages on CPU, memory or disk, keep those rules in one place so you do
  not get two messages for the same host. A touched tripwire, a certificate
  coming near lapsing and a renewal coming due can send too. Off until an
  operator turns them on.
- **Know what a person checked.** Every host records when it was charted,
  where it came from and whether a person has reviewed it. An import is a
  guess until someone checks it.
- **Tripwires.** Chart your honeypots (OpenCanary, a fake share) and canary
  tokens (a document, a URL, a cloud key), and Atlas lights the one that is
  touched, through one signed webhook. Admins only: where bait sits stays
  secret. Atlas never plants bait itself
  ([turn it on](install.md#turn-on-tripwires)).

## Make it yours

- **Your own map art, and its own words.** Bring any picture as a map style
  and place your markers on it. Atlas speaks in lore (rites, realms, annals)
  or, with one setting, in standard words.
- **Light or dark.** Under Display in the menu, in Settings, or with `T`:
  dark until you choose, and remembered in the browser. The map follows it
  too, the street map and the globe with the rest: a picture with a light and a dark version shows the one asked for, and
  a picture with one stays as it was drawn.

## Safe and small to run

- **Real sign-in.** Local accounts with TOTP, LDAPS directory sign-in,
  single sign-on with OpenID Connect (Entra ID, Keycloak, Authentik, Authelia
  and others, with groups mapped to admins), or a reverse proxy that signs
  each request. Hosts can be hidden from viewers outside a group.
- **Small.** One container, one volume, no database server, no telemetry.
  Plain JavaScript, no build step. It calls only the services you point it at,
  and public whois servers when a viewer asks (`ATLAS_WHOIS=0` turns that
  off).
