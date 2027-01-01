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
   list**, **one for each machine**. It can send a report and read nothing,
   and it belongs to the first machine that reports with it: a report from
   any other machine with the same token is refused (403), so a token copied
   off one machine cannot speak for the rest. The token list says which
   machine each token sends for. To replace a machine's token, make a new
   one, put it in place, then revoke the old one.
3. Put the token in a file only its reader can open. Connections shows the
   lines for three installs, with your address filled in and the token left
   out of them (it is typed at a prompt, never written into a cron file or a
   shell's history):
   - **Linux, with sudo**: `/usr/local/bin`, `/etc/atlas-packages/token`, a
     root line in `/etc/cron.d`.
   - **Linux, no sudo**: `~/.local/bin`, `~/.config/atlas-packages/token`, the
     user's own crontab. The package list is readable by every user.
   - **Windows**: `C:\ProgramData\AtlasPackages`, closed to all but SYSTEM and
     Administrators, and a daily task that runs as SYSTEM.
4. A machine that does not trust the certificate authority behind your Atlas
   names that authority's certificate as the Linux script's third argument
   (`atlas-packages <url> <token-file> [ca-file]`). It is public, and used
   only when the file is there.
5. Give both an `https` address. Over plain http the token crosses the
   network in the clear: they say so each time, and send all the same.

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
