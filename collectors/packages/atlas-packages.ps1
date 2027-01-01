<#
.SYNOPSIS
  Send the security updates this Windows machine is missing to Atlas, for THREATS.

.DESCRIPTION
  Asks Windows Update (the Windows Update Agent, offline from its last scan
  unless -Online is given) which software updates are not installed, and sends
  them with the CVEs and Microsoft severity each one carries, as one JSON
  report (schema 1) to <Atlas>/api/v2/ingest/packages:

    {"schema": 1, "hostname": "...", "os": {"id": "windows", "name": "..."},
     "updates": [{"kb": "5031356", "title": "...", "severity": "Critical", "cves": ["CVE-..."]}, ...]}

  It only reads; it installs nothing. Atlas does not ask OSV about Windows:
  the updates are the findings. The token is a "packages" token (Settings,
  Connections): it can send this report and read nothing. Keep its file
  readable by SYSTEM and Administrators alone.

  Run once a day as SYSTEM:

    Register-ScheduledTask -TaskName 'Atlas packages' -User 'SYSTEM' -RunLevel Highest `
      -Trigger (New-ScheduledTaskTrigger -Daily -At 5:17am) `
      -Action (New-ScheduledTaskAction -Execute 'powershell.exe' `
        -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\ProgramData\AtlasPackages\atlas-packages.ps1 -Atlas https://atlas.example/ -TokenFile C:\ProgramData\AtlasPackages\token.txt')

.PARAMETER Atlas
  The Atlas address, e.g. https://atlas.example/
.PARAMETER TokenFile
  A file holding the packages token on one line.
.PARAMETER Online
  Ask Microsoft's servers (or WSUS) now instead of using the last scan. Slower.
.PARAMETER DryRun
  Print the report instead of sending it. Needs neither -Atlas nor -TokenFile.
#>
param(
  [string]$Atlas,
  [string]$TokenFile,
  [switch]$Online,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

if (-not $DryRun) {
  if (-not $Atlas -or -not $TokenFile) { throw 'usage: atlas-packages.ps1 -Atlas <url> -TokenFile <file> [-Online] [-DryRun]' }
  if ($Atlas -notmatch '^https://') { Write-Warning "$Atlas is not an https address, so the token crosses the network in the clear" }
  $token = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
  if (-not $token) { throw "the token file $TokenFile is empty" }
}

$session = New-Object -ComObject 'Microsoft.Update.Session'
$searcher = $session.CreateUpdateSearcher()
$searcher.Online = [bool]$Online
# software updates that apply here and are not installed; drivers are left out
$result = $searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'")

$updates = @()
foreach ($u in $result.Updates) {
  $kb = @($u.KBArticleIDs) | Select-Object -First 1
  $cves = @()
  try { $cves = @($u.CveIDs | ForEach-Object { [string]$_ }) } catch { $cves = @() }
  $updates += [ordered]@{
    kb       = [string]$kb
    title    = [string]$u.Title
    severity = [string]$u.MsrcSeverity
    cves     = $cves
  }
}

$os = Get-CimInstance -ClassName Win32_OperatingSystem
$report = [ordered]@{
  schema   = 1
  # the DNS host name: COMPUTERNAME is the NetBIOS name, cut to 15 characters
  hostname = [System.Net.Dns]::GetHostName().ToLowerInvariant()
  os       = [ordered]@{ id = 'windows'; version_id = [string]$os.Version; name = [string]$os.Caption }
  updates  = $updates
}
$json = $report | ConvertTo-Json -Depth 5 -Compress
if ($DryRun) { $json; return }

$uri = $Atlas.TrimEnd('/') + '/api/v2/ingest/packages'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-RestMethod -Method Post -Uri $uri -ContentType 'application/json' `
  -Headers @{ Authorization = "Bearer $token" } `
  -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 120 | Out-Null
