# atlas-relay

Pushes a site's live data to a **hosted** Atlas. Runs on the customer LAN, reads what only
that LAN can reach (Uptime-Kuma, Prometheus, NetBox, Hyper-V, an nmap sweep), and sends it outbound
over HTTPS to `/api/v2/ingest/*` with a per-site token.

**Nothing listens.** No inbound firewall hole, no VPN, no port forward, and no credential for
the customer's network ever leaves it — the relay holds the Kuma/NetBox keys locally and
ships only the resulting data. If the relay stops, the server ages it out after five minutes
and the map falls back to static rather than showing stale health as live.

You do not need this for a self-hosted Atlas that can already reach its own sources — set
`ATLAS_SIGNALS_SOURCES` on the server instead. The relay is for the hosted case.

## Requirements

Python 3.11+ (3.10 works with `tomli`, or use a `.json` config). No third-party packages for
the relay itself; the Kuma/Prometheus/NetBox collectors use `requests`, which the Atlas
`Web/requirements.txt` already pins. `nmap` on PATH only if `[scan]` is enabled.

The relay imports the Atlas adapters from the repo's `Web/` tree rather than reimplementing
them — one Kuma parser, one nmap parser, one place for bugs to be fixed. Run it from a
checkout, or point `ATLAS_WEB_DIR` (or `server.web_dir`) at that directory.

## Setup

The server takes relay pushes with `ATLAS_INGEST_ENABLED=1` (`docs/configuration.md`). The
default `file` backend takes the Hyper-V snapshot alone, with a relay token made under
Settings, Connections ("A relay on another network"). Signals, inventory and scans need the
`db` backend, which shows the relay's signals once `relay` is in `ATLAS_SIGNALS_SOURCES`.

On the server, mint a token for the site — it is shown once and only its hash is stored:

```bash
python Web/cli.py token-issue --site branch --label "branch-office relay"
```

On the relay host, copy `relay.example.toml` to `relay.toml`, fill it in, and keep the token
in its own `chmod 600` file rather than inline. Then:

```bash
python relay/atlas_relay.py --config relay.toml --once --dry-run   # collect, print, send nothing
python relay/atlas_relay.py --config relay.toml --once             # one real pass
python relay/atlas_relay.py --config relay.toml                    # run forever
```

`--once` exits non-zero if any task failed, so it works as a cron job or systemd timer;
without it the relay loops on each task's own interval (signals 30s, inventory 6h, scan 24h,
hyperv 6h by default) and backs off exponentially on failure, to 15 minutes.

`atlas-relay.service` is an example unit: unprivileged user, no capabilities, hardened
sandbox. Install it by hand — nothing here deploys itself.

## What each task sends

| task | reads | pushes to | notes |
|---|---|---|---|
| `[signals]` | Kuma, Prometheus, a static file | `/ingest/signals` | the live layer; make it frequent |
| `[inventory]` | NetBox | `/ingest/inventory` | server owns the mapping; never deletes, retires |
| `[scan]` | `nmap -sn` | `/ingest/observed` | reports devices matching no node — the drift signal |
| `[hyperv]` | Hyper-V hosts, over WinRM | `/ingest/hyperv` | kept for review; an admin ticks what lands on the map |

`[scan]` defaults to a ping sweep (`-sn`), never a port scan; set `nmap_args` yourself if you
want more, and know that raw-socket modes need `CAP_NET_RAW`. `promote = true` turns
discovered strangers into real map nodes automatically — leave it off until you trust the
sweep, since a guest VLAN will otherwise fill the map with phones.

## Hyper-V

`[hyperv]` reads each listed host with one fixed, read-only PowerShell script (`Get-VMHost`,
`Get-VM`, `Get-VMNetworkAdapter`) over WinRM, and pushes the result. It needs one extra
package on the relay: `pip install pypsrp` (`"pypsrp[kerberos]"` for Kerberos, which also needs
the system Kerberos libraries). Standalone hosts only for now; failover clusters and SCVMM are
not built.

On each Hyper-V host, once, in an elevated PowerShell, from a copy of
`relay/hyperv-jea/Install-AtlasHyperVReader.ps1` on that host:

```powershell
Enable-PSRemoting -Force
New-LocalUser atlas-read -Password (Read-Host -AsSecureString)   # or a domain account
.\Install-AtlasHyperVReader.ps1 -User atlas-read
```

The installer registers a JEA endpoint, `AtlasHyperV`, then set `endpoint = "AtlasHyperV"`
under `[hyperv]`. In it the account can run two commands, neither taking a parameter:
`Get-AtlasHyperVInventory` (the relay's read, word for word) and `Get-AtlasLocalAccounts`
(local accounts and the members of the groups that grant more than a sign-in). Nothing calls
the second yet: it is the first step of reading ACCOUNTS from Windows hosts without a task on
each one. Missing updates are not read here, because Windows Update refuses a search from a
remote sign-in (`0x80070005`); THREATS on a Windows server still comes from the packages
collector's scheduled task. Nothing else is
visible: no other command, no script, no drive. The installer names the computer and asks
before it changes anything, and refuses a domain controller. The
command runs as a temporary virtual account that is in `Hyper-V Administrators` and no other
group, so the account itself needs no group on the host, and the installer takes it out of
`Hyper-V Administrators` and `Remote Management Users` if it is there (`-KeepGroups` leaves
them). Each session is transcribed under `C:\ProgramData\AtlasHyperV\Transcripts`, readable by
administrators only. Registering restarts WinRM. `-OutDir <folder>` writes the two files and
checks them without registering anything; `-Remove` takes the endpoint away.

To let the reader check it is talking to the host, open WinRM over HTTPS too, with a
certificate already on the host that names it (the script requests none):

```powershell
.\Enable-AtlasWinRMHttps.ps1 -Name hv1.corp.example -AllowFrom <reader's address>
```

It adds an HTTPS listener and one firewall rule for TCP 5986 from those addresses only, and
leaves the HTTP listener alone; `-Remove` takes both away.

Without `endpoint` the relay opens a full PowerShell session and sends the same read as a
script, which needs the account in `Hyper-V Administrators` and `Remote Management Users`.
That group can copy, change and start any virtual machine on the host: on a host that runs a
domain controller, its password is the domain's. The relay warns on every run without it.

How the relay signs in:

| hosts are | `auth` | `transport` | also needed |
|---|---|---|---|
| domain-joined | `kerberos` | `http` or `https` | the relay can get a ticket (`kinit`, or a keytab) |
| workgroup, or named by IP | `ntlm` | `https` | an HTTPS listener on the host, and its certificate in `ca_file` |
| a lab you do not mind an impostor answering in | `ntlm` | `http` | `allow_unverified_ntlm = true` |

`basic` and `credssp` are refused: both hand the password to the host. A guest's address comes
from the guest itself, through the Data Exchange integration service (`hv_kvp_daemon` on
Linux); a guest without it lands with no address.

Try it without sending anything, then look at what it would send:

```bash
python relay/atlas_relay.py --config relay.toml --once --dry-run --verbose --dump ./out
cat out/hyperv.json
```

A dry run sends nothing, but the relay still reads `[server]` first: it needs a `url` and a
token, or it stops with `missing server.url` or `no token`. With no Atlas to push to, a
placeholder does:

```toml
[server]
url = "https://atlas.invalid"
token = "dry-run"
```

If the Atlas does not take relay pushes (`ATLAS_INGEST_ENABLED` unset), carry that file to it instead:
`python Web/cli.py hyperv-load out/hyperv.json` from a checkout, then Settings → Connections →
Hyper-V → Review. In the Docker image `Web/` is `/app`, so there the command has no `Web/`:

```bash
docker cp out/hyperv.json atlas:/tmp/hyperv.json
docker exec atlas python cli.py hyperv-load /tmp/hyperv.json
```

## Troubleshooting

- **`hyperv: <host>: it refused the account`** — the user name or password is wrong (or,
  without `endpoint`, the account is not in Remote Management Users on that host).
- **`hyperv: <host>: the AtlasHyperV endpoint refused this account`** — the endpoint is there
  but was registered for another account: run the installer again with this one as `-User`.
- **`hyperv: <host>: the AtlasHyperV endpoint did not open`** — it is not registered on that
  host (`Get-PSSessionConfiguration` there lists what is), or `endpoint` names another.
- **`hyperv: <host>: the AtlasHyperV endpoint has no Get-AtlasHyperVInventory`** — the role
  capability is missing from `Program Files\WindowsPowerShell\Modules\AtlasHyperVReader`: run
  the installer again.
- **`hyperv: <host>: nothing answered on port 5986`** — no HTTPS listener (`winrm enumerate
  winrm/config/listener` on the host), or the firewall. Port 5985 is the HTTP listener.
- **`hyperv: <host>: Hyper-V refused the read`** — without `endpoint`, the account signed in
  but is not in Hyper-V Administrators. With it, the Hyper-V role is off on that host.

- **`server rejected the token`** — the relay stops retrying fast on 401/403 because a
  credential problem will not fix itself. Check `python Web/cli.py token-list` on the server;
  a revoked token stays revoked.
- **`every source was silent`** — the relay pushed nothing because every collector failed.
  That is deliberate: silence beats sending an empty feed that would blank the map.
- **`cannot find the Atlas Web/ directory`** — set `ATLAS_WEB_DIR` or `server.web_dir`.
- **Nothing on the map** — confirm the server has `relay` in `ATLAS_SIGNALS_SOURCES` and that
  `ATLAS_SITE` matches the token's site.
