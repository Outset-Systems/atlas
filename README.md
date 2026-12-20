# Atlas

**A living map of your homelab.** Hosts, services, networks, racks, cables,
certificates and scheduled jobs on one illustrated map, coloured with live
health from the monitoring you already run, or from Atlas's own checks.

**[Try the live demo](https://atlas.outset.systems/demo/)** ·
[Install](docs/install.md) ·
[Everything it does](docs/features.md) ·
[Configuration](docs/configuration.md) ·
[API](docs/api.md) ·
[AI agents](docs/mcp.md) ·
[outset.systems/atlas](https://outset.systems/atlas/)

[![Release](https://img.shields.io/github/v/tag/Outset-Systems/atlas?include_prereleases&label=release)](https://github.com/Outset-Systems/atlas/tags)
[![Checks](https://img.shields.io/github/actions/workflow/status/Outset-Systems/atlas/tests.yml?branch=main&label=checks)](https://github.com/Outset-Systems/atlas/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Stars](https://img.shields.io/github/stars/Outset-Systems/atlas?style=social)](https://github.com/Outset-Systems/atlas/stargazers)

![A tour of the demo lab: the map, a host's card, the wiring, the topology, the node list, a rack, the calendar and the guided setup](docs/img/tour.gif)

| | | |
|---|---|---|
| ![A host's card on the map](docs/img/card.png) **A host's card, on the map** | ![Wiring](docs/img/wiring.png) **Wiring: cards, cables, ports and VLANs** | ![Topology](docs/img/topology.png) **Topology, from the internet in** |
| ![Nodes](docs/img/nodes.png) **Nodes: every host, its state and its checks** | ![Guided setup](docs/img/setup.png) **Guided setup in six steps, read-only connections** | ![Hardware](docs/img/racks.png) **Hardware: racks in 2D and 3D** |
| ![Addresses](docs/img/addresses.png) **Addresses on real CIDR maths** | ![Calendar](docs/img/calendar.png) **A calendar that notices a missed job** | ![Tripwires](docs/img/tripwires.png) **Tripwires that light up when touched** |

Every name and address in these pictures is invented: they are Fernhill, an
invented company on eleven sites and three continents, the demo lab that ships
with Atlas.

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
`.env`. `compose.public.yaml` pulls the published image (`ATLAS_TAG` chooses a
tag); use `compose.dev.yaml` (`docker compose -f compose.dev.yaml up -d --build`)
to build from a checkout instead. A new Atlas is uncharted and offers the
guided setup. To look around the demo lab first, add `ATLAS_FALLBACK=bundled`
to `.env` and run the last command again. TLS behind Caddy or nginx, backups
and upgrades are in [docs/install.md](docs/install.md).

## Why a map

- **A dashboard shows tiles.** Atlas shows where each thing is, what it runs
  and what it depends on, so "the gateway is down, and nine hosts behind it"
  reads as one problem, not ten.
- **A drawn diagram goes stale.** Atlas's markers change with what is
  answering, and it says so when a source stops answering.
- **A scanner draws whatever it finds.** Atlas never scans your network. You
  chart it once, by hand or from what your systems already know, and it stays
  the way you meant it.

## Connects to

Every connection is read-only, and you review each row before it reaches
the map. Set them up in the guided setup, or under Settings: Sources for
Uptime Kuma, Prometheus and Loki, Connections for the rest.

| System | What Atlas reads | How |
|---|---|---|
| UniFi Network | Devices, clients, networks, and the ports and cables between them | API key or local account with the View Only role |
| Proxmox VE | Nodes, virtual machines and containers | API token with the PVEAuditor role |
| Hyper-V | Hosts and virtual machines | The [relay](relay/README.md#hyper-v) on your network reads WinRM and hands Atlas a snapshot; the Windows account never leaves it |
| NetBox | Devices, virtual machines and VLANs | API token with writes turned off |
| Portainer | Docker environments and stacks | Access token from a read-only user |
| Komodo | Servers and stacks | API key for a read-only user |
| SNMP | Identity, physical ports and LLDP links on explicitly listed switches, routers, NAS and UPS devices | Read-only SNMPv3 user (SHA-256 / AES-128) or opt-in SNMPv2c community; never scans |
| Prometheus and Loki | Vitals and charts on each card | URL ([turn on charts](docs/install.md#turn-on-charts)) |
| Uptime Kuma | Which monitor watches which host | API key, which opens `/metrics` only |
| Files you bring | An nmap sweep you ran, DHCP leases (ISC, dnsmasq, Kea, Windows Server), a CSV | Guided setup or the map editor |

With no monitoring at all, **Atlas checks what you charted itself**: HTTP,
TCP, DNS, ICMP, a keyword, a JSON value and certificate expiry, each on its own
interval, asking only what is on the map.

**Sign-in:** local accounts with TOTP, LDAPS, OpenID Connect single sign-on
(Entra ID, Keycloak, Authentik, Authelia and others, with groups mapped to
admins: [set it up](docs/install.md#sign-in-with-single-sign-on)), or a
reverse proxy that signs each request. Hosts can be hidden from people
outside a group.

## For scripts and AI agents

A documented read-only API and an MCP server let a script or an AI agent ask
the map what is here, what depends on it, whether it is healthy and whether a
person has checked it, before it acts. Agent access is off until an admin
turns it on; tokens are read-only, expire, and see no accounts, tripwires or
hidden hosts. Atlas never calls a model itself. See
[the API guide](docs/api.md) and [Atlas for AI agents](docs/mcp.md).

## New in 0.2

The rails and status band, full-size scenes, a guided setup in six steps,
Proxmox, Hyper-V through the relay, OpenID Connect single sign-on and the
built-in checks.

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
