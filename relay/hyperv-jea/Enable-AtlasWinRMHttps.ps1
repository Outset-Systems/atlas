#Requires -Version 5.1
<#
.SYNOPSIS
  Opens WinRM over HTTPS (port 5986) on this host for Atlas alone, with a
  certificate already on it, so Atlas can check it is talking to this host.

.DESCRIPTION
  Atlas reads a Windows host through the JEA endpoint that
  Install-AtlasHyperVReader.ps1 registers. Over HTTP (5985) the reader cannot
  tell this host from one pretending to be it; over HTTPS it checks the
  certificate against the CA it trusts.

  This script:
    1. finds a certificate in the computer's store (LocalMachine\My) that is
       valid now, has its private key, is for server authentication, and
       names -Name among its DNS names. It requests nothing: if none fits, it
       stops and says so. Use -Thumbprint to pick one.
    2. adds an HTTPS listener on every address with that certificate. An HTTPS
       listener already there is left alone and the script stops.
    3. adds one inbound firewall rule, "Atlas WinRM HTTPS", TCP 5986, open only
       to the addresses in -AllowFrom.
  The HTTP listener (5985) is not touched.

  -Remove takes the HTTPS listener and the rule away again. Nothing else
  changes in either direction.

.PARAMETER Name
  The name Atlas will use for this host, e.g. hv1.corp.example. The
  certificate must carry it as a DNS name.

.PARAMETER AllowFrom
  The address(es) Atlas reads from: the server itself, or the relay. Nothing
  else may reach 5986.

.PARAMETER Thumbprint
  Use this certificate instead of looking for one.

.PARAMETER Remove
  Remove the HTTPS listener and the firewall rule.

.EXAMPLE
  .\Enable-AtlasWinRMHttps.ps1 -Name hv1.corp.example -AllowFrom 192.0.2.21

.EXAMPLE
  .\Enable-AtlasWinRMHttps.ps1 -Remove
#>
[CmdletBinding(DefaultParameterSetName = 'Enable')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Enable')]
    [ValidatePattern('^[A-Za-z0-9.-]{1,253}$')]
    [string]$Name,

    [Parameter(Mandatory = $true, ParameterSetName = 'Enable')]
    [ValidateScript({ $_ -as [System.Net.IPAddress] })]
    [string[]]$AllowFrom,

    [Parameter(ParameterSetName = 'Enable')]
    [ValidatePattern('^[A-Fa-f0-9]{40}$')]
    [string]$Thumbprint,

    [Parameter(Mandatory = $true, ParameterSetName = 'Remove')]
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$Rule = 'Atlas WinRM HTTPS'
$ServerAuth = '1.3.6.1.5.5.7.3.1'

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'run this in an elevated PowerShell (Run as administrator)'
}

function Get-HttpsListener {
    @(Get-ChildItem WSMan:\localhost\Listener | Where-Object {
        @($_.Keys) -contains 'Transport=HTTPS'
    })
}

if ($Remove) {
    $answer = Read-Host "This removes WinRM over HTTPS on THIS machine, $env:COMPUTERNAME. Go on? (y/n)"
    if ($answer -notmatch '^(y|yes)$') { Write-Host 'stopped: nothing changed'; return }
    foreach ($l in Get-HttpsListener) {
        Remove-Item -Recurse -Force $l.PSPath
        Write-Host 'removed the HTTPS listener'
    }
    if (Get-NetFirewallRule -DisplayName $Rule -ErrorAction SilentlyContinue) {
        Remove-NetFirewallRule -DisplayName $Rule
        Write-Host "removed the firewall rule '$Rule'"
    }
    return
}

function Test-NamesHost($Cert, [string]$Want) {
    $san = $Cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' }
    if (-not $san) { return $false }
    $names = @($san.Format($false) -split ',\s*' | Where-Object { $_ -like 'DNS Name=*' } |
        ForEach-Object { $_.Substring(9).Trim() })
    return ($names -contains $Want)
}

$now = Get-Date
if ($Thumbprint) {
    $cert = Get-Item "Cert:\LocalMachine\My\$Thumbprint" -ErrorAction SilentlyContinue
    if (-not $cert) { throw "there is no certificate $Thumbprint in LocalMachine\My" }
    if (-not (Test-NamesHost $cert $Name)) { throw "certificate $Thumbprint does not name $Name" }
} else {
    $cert = Get-ChildItem Cert:\LocalMachine\My | Where-Object {
        $_.HasPrivateKey -and $_.NotBefore -le $now -and $_.NotAfter -gt $now.AddDays(7) -and
        (@($_.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId }) -contains $ServerAuth) -and
        (Test-NamesHost $_ $Name)
    } | Sort-Object NotAfter -Descending | Select-Object -First 1
    if (-not $cert) {
        throw "no certificate here names $Name for server authentication with its private key. Get one from your CA (the WebServer template), then run this again"
    }
}
Write-Host ("certificate: {0}, thumbprint {1}, expires {2:yyyy-MM-dd}, issued by {3}" -f
    $cert.Subject, $cert.Thumbprint, $cert.NotAfter, $cert.Issuer)

# @() again here: a function's empty array comes back as $null, and strict
# mode refuses $null.Count
$existing = @(Get-HttpsListener)
if ($existing.Count -gt 0) {
    Write-Host 'an HTTPS listener is already here; nothing changed. -Remove takes it away first.'
    return
}

$answer = Read-Host "This opens WinRM over HTTPS (5986) on THIS machine, $env:COMPUTERNAME, to $($AllowFrom -join ', ') only. Go on? (y/n)"
if ($answer -notmatch '^(y|yes)$') { Write-Host 'stopped: nothing changed'; return }

New-Item -Path WSMan:\localhost\Listener -Transport HTTPS -Address * `
    -CertificateThumbPrint $cert.Thumbprint -HostName $Name -Force | Out-Null
Write-Host "added the HTTPS listener for $Name"

if (Get-NetFirewallRule -DisplayName $Rule -ErrorAction SilentlyContinue) {
    Remove-NetFirewallRule -DisplayName $Rule
}
New-NetFirewallRule -DisplayName $Rule -Direction Inbound -Protocol TCP -LocalPort 5986 `
    -RemoteAddress $AllowFrom -Action Allow -Profile Any | Out-Null
Write-Host "added the firewall rule '$Rule': TCP 5986 from $($AllowFrom -join ', ') only"
