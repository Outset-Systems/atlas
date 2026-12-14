#Requires -Version 5.1
<#
.SYNOPSIS
  Lets Atlas read this Hyper-V host's inventory and its local accounts, and do
  nothing else.

.DESCRIPTION
  Registers a JEA (Just Enough Administration) endpoint, AtlasHyperV by default.
  Whoever is named with -User can open it and run two commands, neither of
  which takes a parameter, each answering with JSON:

    Get-AtlasHyperVInventory  the host, its virtual machines and their network
                              adapters
    Get-AtlasLocalAccounts    the local accounts (enabled, password rules, days
                              since last sign-in) and the members of the groups
                              that grant more than a sign-in

  Nothing else is visible in the session: no other command, no script, no
  provider. Nothing in them changes anything.

  Missing updates are not read here: Windows Update refuses a search from a
  remote sign-in (0x80070005, tested 2026-12-13), and the virtual account is
  not given more groups to get round it.

  The command runs as a temporary virtual account that is a member of
  "Hyper-V Administrators" and of no other group. The relay's own account needs
  no group on this host, so its password opens that one read and nothing more.
  Without this endpoint the account itself must be in Hyper-V Administrators,
  which can copy, change and start any virtual machine here: on a host that runs
  A domain controller, that is the whole domain.

  By default -User is taken out of "Hyper-V Administrators" and "Remote
  Management Users" on this host, since the endpoint is all it needs. Every
  removal is printed. -KeepGroups leaves the groups alone.

  Registering the endpoint restarts the WinRM service: open remote sessions to
  this host are dropped.

  Not on a domain controller: there a virtual account's groups are domain
  groups, so the installer refuses one.

  The body of Get-AtlasHyperVInventory is SCRIPT in
  Web/importers/hyperv_client.py, and Get-AtlasLocalAccounts is ACCOUNTS_SCRIPT
  in Web/importers/windows_client.py, word for word. Tests hold each pair
  equal.

.PARAMETER User
  The account the relay signs in as: a local name (atlas-read), COMPUTER\name or
  DOMAIN\name. A bare name is taken as a local account on this computer.

.PARAMETER Name
  The endpoint's name, which the relay's [hyperv] endpoint must match.

.PARAMETER OutDir
  Write the role capability (.psrc) and session configuration (.pssc) files
  into this folder, check them, and stop. Nothing is registered and nothing
  needs elevation.

.PARAMETER Remove
  Unregister the endpoint and delete its module. Group memberships and the
  transcripts are left as they are.

.PARAMETER KeepGroups
  Do not take -User out of Hyper-V Administrators or Remote Management Users.

.EXAMPLE
  .\Install-AtlasHyperVReader.ps1 -User atlas-read

.EXAMPLE
  .\Install-AtlasHyperVReader.ps1 -User atlas-read -OutDir .\check

.EXAMPLE
  .\Install-AtlasHyperVReader.ps1 -Remove
#>
[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Install')]
    [Parameter(Mandatory = $true, ParameterSetName = 'Check')]
    [string]$User,

    [ValidatePattern('^[A-Za-z0-9_.-]{1,64}$')]
    [string]$Name = 'AtlasHyperV',

    [Parameter(Mandatory = $true, ParameterSetName = 'Check')]
    [string]$OutDir,

    [Parameter(Mandatory = $true, ParameterSetName = 'Remove')]
    [switch]$Remove,

    [Parameter(ParameterSetName = 'Install')]
    [switch]$KeepGroups
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$Role = 'AtlasHyperVReader'
$Command = 'Get-AtlasHyperVInventory'
$Groups = @('Hyper-V Administrators', 'Remote Management Users')
$ModuleDir = Join-Path $env:ProgramFiles "WindowsPowerShell\Modules\$Role"
$TranscriptDir = Join-Path $env:ProgramData 'AtlasHyperV\Transcripts'

# BEGIN SCRIPT: hyperv_client.SCRIPT, word for word
$Body = @'
$ErrorActionPreference = 'Stop'
$h = Hyper-V\Get-VMHost
$vms = @(Hyper-V\Get-VM | ForEach-Object {
    $vm = $_
    $nics = @(Hyper-V\Get-VMNetworkAdapter -VM $vm | ForEach-Object {
        [ordered]@{
            mac    = [string]$_.MacAddress
            switch = [string]$_.SwitchName
            ips    = @($_.IPAddresses | ForEach-Object { [string]$_ })
        }
    })
    [ordered]@{
        id          = [string]$vm.VMId
        name        = [string]$vm.Name
        state       = [string]$vm.State
        vcpu        = [int]$vm.ProcessorCount
        memory      = [long]$vm.MemoryStartup
        clustered   = [bool]$vm.IsClustered
        replication = [string]$vm.ReplicationMode
        nics        = $nics
    }
})
[ordered]@{
    name   = [string]$h.ComputerName
    fqdn   = [string]$h.FullyQualifiedDomainName
    cores  = [int]$h.LogicalProcessorCount
    memory = [long]$h.MemoryCapacity
    vms    = $vms
} | Microsoft.PowerShell.Utility\ConvertTo-Json -Depth 6 -Compress
'@
# END SCRIPT

$AccountsCommand = 'Get-AtlasLocalAccounts'
# BEGIN ACCOUNTS: windows_client.ACCOUNTS_SCRIPT, word for word
$AccountsBody = @'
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
'@
# END ACCOUNTS

function Resolve-Principal([string]$Who) {
    if ($Who -notmatch '[\\@]') {
        return "$env:COMPUTERNAME\$Who"
    }
    return $Who
}

function Write-RoleCapability([string]$Path) {
    # Two functions, no parameters, nothing else visible. ModulesToImport
    # loads what the functions call, for their own use; it makes none of those
    # cmdlets visible.
    New-PSRoleCapabilityFile -Path $Path `
        -Description 'Atlas: read the Hyper-V inventory and local accounts, nothing else' `
        -ModulesToImport 'Hyper-V', 'Microsoft.PowerShell.LocalAccounts' `
        -VisibleFunctions $Command, $AccountsCommand `
        -FunctionDefinitions @(
            @{ Name = $Command; ScriptBlock = [scriptblock]::Create($Body) },
            @{ Name = $AccountsCommand; ScriptBlock = [scriptblock]::Create($AccountsBody) })
}

function Write-SessionConfiguration([string]$Path, [string]$Principal) {
    # RestrictedRemoteServer: NoLanguage, and only the default handful of
    # commands beside the role's. RunAsVirtualAccountGroups: without it the
    # virtual account would be a local Administrator.
    New-PSSessionConfigurationFile -Path $Path `
        -SessionType RestrictedRemoteServer `
        -RunAsVirtualAccount `
        -RunAsVirtualAccountGroups 'Hyper-V Administrators' `
        -TranscriptDirectory $TranscriptDir `
        -RoleDefinitions @{ $Principal = @{ RoleCapabilities = $Role } }
    if (-not (Test-PSSessionConfigurationFile -Path $Path)) {
        throw "the session configuration file $Path did not pass Test-PSSessionConfigurationFile"
    }
}

function Assert-Elevated {
    $me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'run this in an elevated PowerShell (Run as administrator)'
    }
}

function Protect-Folder([string]$Path) {
    # Administrators and SYSTEM only: the transcripts hold the inventory.
    New-Item -ItemType Directory -Force -Path $Path | Out-Null
    & icacls.exe $Path /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "could not set the permissions on $Path" }
}

function Remove-FromGroups([string]$Principal) {
    foreach ($group in $Groups) {
        $member = $null
        try {
            $member = Get-LocalGroupMember -Group $group -ErrorAction Stop |
                Where-Object { $_.Name -eq $Principal }
        } catch {
            Write-Warning "could not list $group ($($_.Exception.Message)); check it by hand"
            continue
        }
        if ($member) {
            Remove-LocalGroupMember -Group $group -Member $Principal
            Write-Host "removed $Principal from $group"
        } else {
            Write-Host "$Principal is not in $group"
        }
    }
}

if ($PSCmdlet.ParameterSetName -eq 'Check') {
    $principal = Resolve-Principal $User
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    Write-RoleCapability (Join-Path $OutDir "$Role.psrc")
    Write-SessionConfiguration (Join-Path $OutDir "$Name.pssc") $principal
    Write-Host "wrote $Role.psrc and $Name.pssc to $OutDir for $principal; nothing registered"
    return
}

Assert-Elevated

if ($PSCmdlet.ParameterSetName -eq 'Remove') {
    if (Get-PSSessionConfiguration -Name $Name -ErrorAction SilentlyContinue) {
        Unregister-PSSessionConfiguration -Name $Name -Force
        Write-Host "unregistered the $Name endpoint (WinRM restarted)"
    } else {
        Write-Host "no $Name endpoint is registered"
    }
    if (Test-Path $ModuleDir) {
        Remove-Item -Recurse -Force $ModuleDir
        Write-Host "deleted $ModuleDir"
    }
    return
}

if ((Get-CimInstance -ClassName Win32_OperatingSystem).ProductType -eq 2) {
    throw 'this is a domain controller: a virtual account here holds domain groups. Atlas reads a directory over LDAPS instead'
}
$answer = Read-Host "This registers the $Name endpoint on THIS machine, $env:COMPUTERNAME, and restarts WinRM. Go on? (y/n)"
if ($answer -notmatch '^(y|yes)$') { Write-Host 'stopped: nothing changed'; return }
if (-not (Get-Module -ListAvailable -Name 'Hyper-V')) {
    throw 'the Hyper-V PowerShell module is not on this computer: is this a Hyper-V host?'
}
$principal = Resolve-Principal $User
if ($principal -like "$env:COMPUTERNAME\*") {
    $local = $principal.Substring($env:COMPUTERNAME.Length + 1)
    if (-not (Get-LocalUser -Name $local -ErrorAction SilentlyContinue)) {
        throw "there is no local account named $local on this computer"
    }
}

# The role capability lives in a module's RoleCapabilities folder, where JEA
# finds it by name. Program Files: only administrators can change it.
New-Item -ItemType Directory -Force -Path (Join-Path $ModuleDir 'RoleCapabilities') | Out-Null
Set-Content -Path (Join-Path $ModuleDir "$Role.psm1") -Value '# the role capability is in RoleCapabilities' -Encoding ASCII
New-ModuleManifest -Path (Join-Path $ModuleDir "$Role.psd1") -RootModule "$Role.psm1" `
    -Description 'Atlas relay: the role capability for the AtlasHyperV endpoint'
Write-RoleCapability (Join-Path $ModuleDir "RoleCapabilities\$Role.psrc")

Protect-Folder $TranscriptDir
$pssc = Join-Path $env:TEMP "$Name.pssc"
Write-SessionConfiguration $pssc $principal

if (Get-PSSessionConfiguration -Name $Name -ErrorAction SilentlyContinue) {
    Unregister-PSSessionConfiguration -Name $Name -Force -NoServiceRestart
}
Register-PSSessionConfiguration -Name $Name -Path $pssc -Force | Out-Null
Remove-Item -Force $pssc
Write-Host "registered the $Name endpoint for $principal (WinRM restarted)"

if ($KeepGroups) {
    Write-Host "left $principal's groups alone (-KeepGroups)"
} else {
    Remove-FromGroups $principal
}

Write-Host ''
Write-Host 'In the relay''s relay.toml, under [hyperv]:'
Write-Host "    endpoint = `"$Name`""
