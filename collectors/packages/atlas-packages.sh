#!/bin/sh
# atlas-packages — send this machine's installed packages to Atlas, for THREATS.
#
#   atlas-packages <atlas-url> <token-file> [ca-file]
#
# Debian and Ubuntu (dpkg). Run once a day, from cron: as root,
#
#   17 5 * * * root /usr/local/bin/atlas-packages https://atlas.example/ /etc/atlas-packages/token
#
# or, with no sudo, from a user's own crontab (the package list is readable by
# every user):
#
#   17 5 * * * $HOME/.local/bin/atlas-packages https://atlas.example/ $HOME/.config/atlas-packages/token $HOME/.config/atlas-packages/ca.pem
#
# [ca-file] is the certificate of the authority that signed Atlas's own, for a
# machine that does not trust it. It is public, and used only if the file is
# there, so the same line works before and after it is put in place.
#
# It only reads: the package database, /etc/os-release and `uname -r`. It sends one JSON
# report (schema 1) to <atlas-url>/api/v2/ingest/packages:
#
#   {"schema": 1, "hostname": "...", "os": {"id", "version_id", "name"},
#    "kernel": "<uname -r>",
#    "packages": [[name, version, source package, source version], ...]}
#
# The running kernel picks which kernel to ask about when old ones are kept.
#
# Atlas asks OSV about the source packages and versions, never this machine's
# name. The token is a "packages" token (Settings, Connections): it can send
# this report and read nothing, and only for the first machine that sends with
# it. Keep its file readable by its reader alone.
set -eu

ATLAS=${1:-}
TOKEN_FILE=${2:-}
CA_FILE=${3:-}
if [ -z "$ATLAS" ] || [ -z "$TOKEN_FILE" ]; then
  echo "usage: atlas-packages <atlas-url> <token-file> [ca-file]" >&2
  exit 2
fi
# anything but https, not only http://: curl takes an address with no scheme for http
case "$ATLAS" in
  [Hh][Tt][Tt][Pp][Ss]://*) ;;
  *) echo "atlas-packages: warning: $ATLAS is not an https address, so the token crosses the network in the clear" >&2 ;;
esac
if [ ! -r "$TOKEN_FILE" ]; then
  echo "atlas-packages: cannot read the token file $TOKEN_FILE" >&2
  exit 2
fi
# a token others can read is a token others can send with: say so, and carry on
if [ -n "$(find "$TOKEN_FILE" -perm /077 2>/dev/null)" ]; then
  echo "atlas-packages: $TOKEN_FILE can be read by others; chmod 600 it" >&2
fi
CA_OPT=""
if [ -n "$CA_FILE" ] && [ -r "$CA_FILE" ]; then
  CA_OPT="--cacert"
fi
command -v dpkg-query >/dev/null 2>&1 || { echo "atlas-packages: no dpkg-query (Debian and Ubuntu only)" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "atlas-packages: curl is needed" >&2; exit 2; }

umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT INT TERM

# JSON text: backslash and double quote escaped, control characters dropped
json() { printf '%s' "$1" | tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }

OS_ID=""; OS_VERSION_ID=""; OS_NAME=""
if [ -r /etc/os-release ]; then
  # read three keys, without sourcing the file
  val() { sed -n "s/^$1=//p" /etc/os-release | head -n 1 | sed 's/^"\(.*\)"$/\1/; s/^'"'"'\(.*\)'"'"'$/\1/'; }
  OS_ID=$(val ID); OS_VERSION_ID=$(val VERSION_ID); OS_NAME=$(val PRETTY_NAME)
fi
HOST=$(hostname)

# installed packages, with the source package each was built from (OSV's
# Debian and Ubuntu advisories name source packages). dpkg older than 1.20
# has no source:* fields: fall back to the binary name, which matches less.
FMT='${db:Status-Abbrev}\t${Package}\t${Version}\t${source:Package}\t${source:Version}\n'
if ! dpkg-query -W -f="$FMT" >"$WORK/pk" 2>/dev/null; then
  dpkg-query -W -f='${db:Status-Abbrev}\t${Package}\t${Version}\t\t\n' >"$WORK/pk"
fi

# only installed ones ("ii"); anything with a character no package uses is left out
awk -F '\t' '
  BEGIN { ok = "^[A-Za-z0-9][A-Za-z0-9.+_~:-]*$"; n = 0 }
  $1 ~ /^ii/ && $2 ~ ok && $3 ~ ok && ($4 == "" || $4 ~ ok) && ($5 == "" || $5 ~ ok) {
    printf "%s[\"%s\",\"%s\",\"%s\",\"%s\"]", (n++ ? "," : ""), $2, $3, $4, $5
  }' "$WORK/pk" >"$WORK/list"

{
  printf '{"schema":1,"hostname":"%s","os":{"id":"%s","version_id":"%s","name":"%s"},"kernel":"%s","packages":[' \
    "$(json "$HOST")" "$(json "$OS_ID")" "$(json "$OS_VERSION_ID")" "$(json "$OS_NAME")" "$(json "$(uname -r)")"
  cat "$WORK/list"
  printf ']}\n'
} >"$WORK/report.json"

# the token goes in a header file, so it is never on a command line
printf 'Authorization: Bearer %s\n' "$(tr -d ' \r\n' <"$TOKEN_FILE")" >"$WORK/auth"

curl -fsS --max-time 120 --retry 3 --retry-delay 30 \
  ${CA_OPT:+--cacert "$CA_FILE"} \
  -H @"$WORK/auth" -H 'Content-Type: application/json' \
  --data-binary @"$WORK/report.json" \
  "${ATLAS%/}/api/v2/ingest/packages" >/dev/null
