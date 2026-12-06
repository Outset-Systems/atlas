<p align="center">
  <img src="Web/static/favicon.svg" width="48" height="48" alt="">
</p>

<h1 align="center">Atlas</h1>

<p align="center">
  <b>A living map of your homelab.</b><br>
  Every site, rack, host and service on one illustrated map, coloured with
  live health. Read it from the systems you already run, and sign in with
  your own identity provider.
</p>

<p align="center">
  <a href="https://atlas.outset.systems/demo/"><b>Walk the demo lab</b></a> ·
  <a href="docs/install.md">Install</a> ·
  <a href="docs/features.md">Everything it does</a> ·
  <a href="docs/configuration.md">Configuration</a> ·
  <a href="docs/api.md">API</a> ·
  <a href="docs/mcp.md">AI agents</a>
</p>

<p align="center">
  <a href="https://github.com/Outset-Systems/atlas/tags"><img src="https://img.shields.io/github/v/tag/Outset-Systems/atlas?include_prereleases&label=release" alt="Release"></a>
  <a href="https://github.com/Outset-Systems/atlas/actions/workflows/tests.yml"><img src="https://img.shields.io/github/actions/workflow/status/Outset-Systems/atlas/tests.yml?branch=main&label=checks" alt="Checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

![The Fernhill Workshop demo lab: three sites on a street map, the status band across the top, the map's tools on the left rail and the scenes on the right](docs/img/map.png)

| | | |
|---|---|---|
| ![Hardware](docs/img/racks.png) **Hardware:** every rack, unit by unit, and what is not in one | ![Resources](docs/img/resources.png) **Resources:** each host's memory and processors, split among its guests | ![Topology](docs/img/topology.png) **Topology:** from the internet in, grouped by place |
| ![Addresses](docs/img/addresses.png) **Addresses:** each network as a grid, on real CIDR maths | ![Calendar](docs/img/calendar.png) **Calendar:** every scheduled job, and the one that did not run | ![Certificates](docs/img/certificates.png) **Certificates:** what runs out, soonest first |

<details>
<summary>A tour of the demo lab, on a laptop and on a phone</summary>

![A tour: the map, Hardware, Resources, Topology, Addresses, Calendar, Certificates and Tripwires](docs/img/tour.gif)

<img src="docs/img/phone.png" width="300" alt="Atlas on a phone: Hardware from the band of tabs, with the loose machines listed under the rack">

![Tripwires: the honeypots and canary tokens, and the one that was touched](docs/img/tripwires.png)

</details>

Every name and address in these pictures is invented: they are the Fernhill
Workshop, the demo lab that ships with Atlas. `node tools/screenshots.mjs`
takes them again from the demo lab.

> **Status: v0.2, in development.** It works and is in daily use. Expect rough
> edges and breaking changes between 0.x versions. Bug reports are very
> welcome.

## Quickstart

You need Docker with Compose v2.

```sh
git clone https://github.com/outset-systems/atlas.git && cd atlas
printf 'ATLAS_ADMIN_PASSWORD=%s\n' "$(openssl rand -base64 24)" > .env
docker compose -f compose.public.yaml up -d
```

Open <http://localhost:5006> and sign in as `admin` with the password in
`.env`. A new Atlas is uncharted and offers the guided setup. To look around
the demo lab first, add `ATLAS_FALLBACK=bundled` to `.env` and run the last
command again. TLS behind Caddy or nginx, backups and upgrades are in
[docs/install.md](docs/install.md).

## Why a map

- **A dashboard shows tiles.** Atlas shows where each thing is, what it runs
  and what it depends on, so "the gateway is down, and nine places behind it"
  reads as one problem, not ten.
- **A drawn diagram goes stale.** Atlas's markers change with what is
  answering, and it says so when a source stops answering.
- **A scanner draws whatever it finds.** Atlas never scans your network. You
  chart it once, by hand or from what your systems already know, and it stays
  the way you meant it.

## Connects to

Every connection is read-only, and you review each row before it reaches
the map. Set them up under Settings, Connections.

| System | What Atlas reads | How |
|---|---|---|
| UniFi Network | Devices, clients, networks, and the ports and cables between them | API key or local account with the View Only role |
| Proxmox VE | Nodes, virtual machines and containers | API token with the PVEAuditor role |
| Hyper-V | Hosts and virtual machines | The [relay](relay/README.md#hyper-v) on your network reads WinRM and hands Atlas a snapshot; the Windows account never leaves it |
| NetBox | Devices, virtual machines and VLANs | API token with writes turned off |
| Portainer | Docker environments and stacks | Access token from a read-only user |
| Komodo | Servers and stacks | API key for a read-only user |
| Prometheus and Loki | Vitals and charts on each card | URL ([turn on charts](docs/install.md#turn-on-charts)) |
| Uptime Kuma | Which monitor watches which place | API key, which opens `/metrics` only |
| Files you bring | An nmap sweep you ran, DHCP leases (ISC, dnsmasq, Kea, Windows Server), a CSV | Guided setup or the map editor |

With no monitoring at all, **Atlas checks what you charted itself**: HTTP,
TCP, DNS, a keyword, a JSON value and certificate expiry, each on its own
interval, asking only what is on the map.

**Sign-in:** local accounts with TOTP, LDAPS, OpenID Connect single sign-on
(Entra ID, Keycloak, Authentik, Authelia and others, with groups mapped to
admins: [set it up](docs/install.md#sign-in-with-single-sign-on)), or a
reverse proxy that signs each request. Places can be hidden from people
outside a group.

## For scripts and AI agents

A documented read-only API and an MCP server let a script or an AI agent ask
the map what is here, what depends on it, whether it is healthy and whether a
person has checked it, before it acts. Agent access is off until an admin
turns it on; tokens are read-only, expire, and see no accounts, tripwires or
hidden places. Atlas never calls a model itself. See
[the API guide](docs/api.md) and [Atlas for AI agents](docs/mcp.md).

## Roadmap

- **Shipped in 0.2:** the rails and status band, full-size scenes, Proxmox,
  Hyper-V through the relay, OpenID Connect, built-in checks.
- **Next:** VMware vSphere, then a read-only Microsoft Graph device import in
  the guided setup.

## Documentation

- [Installing](docs/install.md), [single sign-on](docs/install.md#sign-in-with-single-sign-on),
  [Hyper-V](docs/install.md#read-hyper-v-through-the-relay) and
  [charts](docs/install.md#turn-on-charts)
- [Everything Atlas does](docs/features.md)
- [Configuration reference](docs/configuration.md)
- [API guide](docs/api.md) and its [OpenAPI reference](docs/openapi.json)
- [Atlas for AI agents (MCP)](docs/mcp.md)
- [Architecture](docs/architecture.md), [contributing](docs/CONTRIBUTING.md)
  and the [code of conduct](docs/CODE_OF_CONDUCT.md)

## Security

The map describes your network, so treat access to it like access to your
network diagrams. Run it in `accounts` mode (the default in
`compose.public.yaml`) behind TLS, and give an API token only to a tool you
would show your network diagram to. Please report vulnerabilities privately
as described in [docs/SECURITY.md](docs/SECURITY.md), not in a public issue.

## License

MIT. See [LICENSE](LICENSE). Made by [Outset Systems](https://outset.systems/atlas/).
