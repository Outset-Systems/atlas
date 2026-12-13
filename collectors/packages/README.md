# Package collectors (THREATS)

Two small scripts that tell Atlas what is installed on a machine, once a day,
so THREATS can say which machines have a known vulnerability with a fix
waiting, and which of those are in CISA's Known Exploited Vulnerabilities
catalogue.

| Script | Machines | Reads | Sends |
|---|---|---|---|
| `atlas-packages.sh` | Debian, Ubuntu | `dpkg-query`, `/etc/os-release`, `uname -r` | every installed package with its source package and version, and the running kernel |
| `atlas-packages.ps1` | Windows | Windows Update (last scan) | each missing software update with its KB, MSRC severity and CVEs |

Both only read. Neither installs or changes anything.

## Set up

1. On Atlas, set `ATLAS_THREATS=1` and restart. That opens
   `POST /api/v2/ingest/packages` and starts the worker that reads OSV and the
   KEV catalogue.
2. In Settings, Connections, make a token of the kind **A machine's package
   list**. It can send a report and read nothing. One token can serve many
   machines, or make one each so you can revoke one.
3. Put the token in a file only root (or SYSTEM and Administrators) can read.
4. Schedule the script daily. Connections shows the cron line and the
   `Register-ScheduledTask` command with your address filled in.

## What leaves your network

The collectors send to your Atlas only. Atlas then asks
[OSV](https://osv.dev) about Linux packages by **ecosystem, source package
name and version** (`Ubuntu:24.04:LTS`, `openssl`, `3.0.13-0ubuntu3.4`) and
never sends a machine's name or address. It reads the KEV catalogue from
cisa.gov. Windows reports are matched from what Windows Update already said,
with no outside call.

## Matching

A machine's name is matched to a place on the map by its whole name, then by
its first label (`web-03.office.example` → `web-03`). A machine with no place
still shows in THREATS, marked "not on the map".
