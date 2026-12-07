import json
import math
import re
import time

MODES = ("standalone",)

_CONTROL = re.compile(r"[\x00-\x1f\x7f]+")

HOST_BUDGET = 120

MAX_HOSTS = 64
MAX_VMS = 4000
MAX_NICS = 16
MAX_IPS = 16

READS = ("Get-VMHost", "Get-VM", "Get-VMNetworkAdapter")

JEA_ENDPOINT = "AtlasHyperV"
JEA_COMMAND = "Get-AtlasHyperVInventory"

SCRIPT = r"""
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
"""


class Unanswered(Exception):
    pass


def _text(value, limit=255):
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return ""
    return _CONTROL.sub(" ", str(value)).strip()[:limit]


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("a count that is not a finite number")
    return max(0, int(value))


def _list(value):
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _nic(raw):
    if not isinstance(raw, dict):
        return None
    ips = [_text(ip, 64) for ip in _list(raw.get("ips"))][:MAX_IPS]
    return {"mac": _text(raw.get("mac"), 17), "switch": _text(raw.get("switch"), 120),
            "ips": [ip for ip in ips if ip]}


def _vm(raw, host):
    if not isinstance(raw, dict) or not _text(raw.get("id"), 64):
        return None
    nics = [n for n in (_nic(x) for x in _list(raw.get("nics"))[:MAX_NICS]) if n]
    return {"id": _text(raw.get("id"), 64).lower(), "name": _text(raw.get("name")),
            "host": host, "state": _text(raw.get("state"), 40),
            "vcpu": _number(raw.get("vcpu")), "memory": _number(raw.get("memory")),
            "clustered": raw.get("clustered") is True,
            "replication": _text(raw.get("replication"), 40), "nics": nics}


def _host_name(short, fqdn):
    if not short:
        return ""
    if "." not in fqdn or "." in short:
        return short
    if fqdn.lower().startswith(short.lower() + "."):
        return fqdn
    return f"{short}.{fqdn}"


def parse_answer(text, asked, address=""):
    try:
        raw = json.loads(text)
    except (TypeError, ValueError):
        raise Unanswered("it answered, but not with the inventory Atlas asked for") from None
    if not isinstance(raw, dict):
        raise Unanswered("it answered, but not with the inventory Atlas asked for")
    name = _host_name(_text(raw.get("name")), _text(raw.get("fqdn"))) or _text(asked)
    host = {"name": name.lower(), "label": _text(raw.get("name")) or name,
            "asked": _text(asked), "address": _text(address, 64),
            "cores": _number(raw.get("cores")), "memory": _number(raw.get("memory"))}
    vms = [v for v in (_vm(x, host["name"]) for x in _list(raw.get("vms"))) if v]
    return host, vms


def fetch_snapshot(run, hosts, *, clock=time.monotonic, budget=HOST_BUDGET):
    snapshot = {"mode": "standalone", "hosts": [], "vms": [], "silent": []}
    seen = set()
    deadline = clock() + budget * max(1, len(hosts))
    for asked, address in hosts:
        if clock() > deadline:
            snapshot["silent"].append({"host": _text(asked), "why": "there was no time left to ask it"})
            continue
        try:
            host, vms = parse_answer(run(asked), asked, address)
        except Unanswered as e:
            snapshot["silent"].append({"host": _text(asked), "why": _text(str(e), 200)})
            continue
        except Exception as e:
            snapshot["silent"].append({"host": _text(asked),
                                       "why": f"it did not answer ({type(e).__name__})"})
            continue
        if host["name"] in seen:
            continue
        seen.add(host["name"])
        snapshot["hosts"].append(host)
        snapshot["vms"].extend(vms)
    return snapshot


def checked(payload):
    if payload.get("mode") not in MODES:
        raise ValueError(f"'mode' must be one of: {', '.join(MODES)}")
    out = {"mode": payload["mode"], "hosts": [], "vms": [], "silent": []}
    for key, limit in (("hosts", MAX_HOSTS), ("vms", MAX_VMS), ("silent", MAX_HOSTS)):
        value = payload.get(key, [])
        if not isinstance(value, list) or any(not isinstance(x, dict) for x in value):
            raise ValueError(f"{key!r} must be a list of objects")
        if len(value) > limit:
            raise ValueError(f"{key!r} holds more than {limit} entries")
    for raw in payload.get("hosts", []):
        name = _text(raw.get("name")).lower()
        if not name:
            raise ValueError("every host needs a 'name'")
        out["hosts"].append({"name": name, "label": _text(raw.get("label")) or name,
                             "asked": _text(raw.get("asked")), "address": _text(raw.get("address"), 64),
                             "cores": _number(raw.get("cores")), "memory": _number(raw.get("memory"))})
    for raw in payload.get("vms", []):
        vm = _vm(raw, _text(raw.get("host")).lower())
        if vm is None:
            raise ValueError("every vm needs an 'id'")
        out["vms"].append(vm)
    for raw in payload.get("silent", []):
        out["silent"].append({"host": _text(raw.get("host")), "why": _text(raw.get("why"), 200)})
    if not out["hosts"]:
        raise ValueError("empty snapshot: no host answered")
    return out
