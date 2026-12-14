import json

from .hyperv_client import Unanswered, _list, _text

ACCOUNTS_COMMAND = "Get-AtlasLocalAccounts"

GROUPS = ("Administrators", "Hyper-V Administrators", "Remote Desktop Users",
          "Remote Management Users", "Backup Operators")

ACCOUNTS_READS = ("Get-Date", "Get-LocalUser", "Get-LocalGroupMember")

MAX_USERS = 500
MAX_MEMBERS = 500

ACCOUNTS_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$now = Microsoft.PowerShell.Utility\Get-Date
$users = @(Microsoft.PowerShell.LocalAccounts\Get-LocalUser | ForEach-Object {
    [ordered]@{
        name              = [string]$_.Name
        enabled           = [bool]$_.Enabled
        password_required = [bool]$_.PasswordRequired
        password_expires  = [bool]($null -ne $_.PasswordExpires)
        last_logon_days   = $(if ($_.LastLogon) { [int]($now - $_.LastLogon).TotalDays } else { -1 })
        password_age_days = $(if ($_.PasswordLastSet) { [int]($now - $_.PasswordLastSet).TotalDays } else { -1 })
    }
})
$groups = @(foreach ($g in @('Administrators', 'Hyper-V Administrators', 'Remote Desktop Users', 'Remote Management Users', 'Backup Operators')) {
    $members = $null
    try {
        $members = @(Microsoft.PowerShell.LocalAccounts\Get-LocalGroupMember -Group $g | ForEach-Object {
            [ordered]@{
                name   = [string]$_.Name
                kind   = [string]$_.ObjectClass
                source = [string]$_.PrincipalSource
            }
        })
    } catch {
        $members = $null
    }
    [ordered]@{ group = $g; members = $members }
})
[ordered]@{
    schema   = 1
    hostname = [System.Net.Dns]::GetHostName().ToLowerInvariant()
    users    = $users
    groups   = $groups
} | Microsoft.PowerShell.Utility\ConvertTo-Json -Depth 5 -Compress
"""


def _days(value):
    if isinstance(value, bool) or not isinstance(value, int):
        return -1
    return max(-1, min(value, 100000))


def _json(text, what):
    try:
        raw = json.loads(text)
    except (TypeError, ValueError):
        raise Unanswered(f"it answered, but not with the {what} Atlas asked for") from None
    if not isinstance(raw, dict) or raw.get("schema") not in (1, "1"):
        raise Unanswered(f"it answered, but not with the {what} Atlas asked for")
    return raw


def parse_accounts(text, asked):
    raw = _json(text, "accounts")
    users = []
    for u in _list(raw.get("users"))[:MAX_USERS]:
        if not isinstance(u, dict) or not _text(u.get("name")):
            continue
        users.append({"name": _text(u.get("name"), 104),
                      "enabled": u.get("enabled") is True,
                      "password_required": u.get("password_required") is not False,
                      "password_expires": u.get("password_expires") is True,
                      "last_logon_days": _days(u.get("last_logon_days")),
                      "password_age_days": _days(u.get("password_age_days"))})
    groups = []
    for g in _list(raw.get("groups")):
        if not isinstance(g, dict) or _text(g.get("group")) not in GROUPS:
            continue
        members = None
        if g.get("members") is not None:
            members = [{"name": _text(m.get("name"), 256), "kind": _text(m.get("kind"), 20),
                        "source": _text(m.get("source"), 40)}
                       for m in _list(g.get("members"))[:MAX_MEMBERS]
                       if isinstance(m, dict) and _text(m.get("name"))]
        groups.append({"group": _text(g.get("group")), "members": members})
    return {"hostname": _text(raw.get("hostname")).lower() or _text(asked).lower(),
            "users": users, "groups": groups}
