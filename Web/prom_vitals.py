import logging
import math
import re
import time

import engines.runtime as runtime

log = logging.getLogger("atlas.live.prom_vitals")

MEASURES = ("cpu", "ram", "disk")
CPU_RATE_WINDOW = "5m"
CHUNK_SIZE = 50
FETCH_TIMEOUT = (3.0, 3.0)
FETCH_BUDGET_S = 8.0

_CPU_Q_TPL = ('100 * (1 - avg(rate(node_cpu_seconds_total'
              '{{mode="idle",instance="{inst}"}}[%s])))')
_CPU_Q = _CPU_Q_TPL % "15m"
_RAM_Q = ('100 * (1 - node_memory_MemAvailable_bytes{{instance="{inst}"}}'
          ' / node_memory_MemTotal_bytes{{instance="{inst}"}})')
_NET_FS = "nfs4?|cifs|smb3?|smbfs|9p|ceph|glusterfs|lustre|afs|"
_FS_FILTER = (
    'fstype!~"' + _NET_FS + 'tmpfs|ramfs|devtmpfs|overlay|squashfs|nsfs|proc|sysfs|cgroup2?|'
    'autofs|fuse\\\\..*|rpc_pipefs|tracefs|debugfs|pstore|mqueue|hugetlbfs",'
    'mountpoint!~"/boot.*|/snap/.*|/var/lib/docker/.*|/run.*"'
)
_ALERT_FS_FILTER = _FS_FILTER
_DISK_Q = ('max(100 * (1 - node_filesystem_avail_bytes{{instance="{inst}",{fs}}}'
           ' / node_filesystem_size_bytes{{instance="{inst}",{fs}}}))')

_INST_OK = re.compile(r"^[0-9A-Za-z._\-:\[\]]+\Z")


def _prom_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def prom_url() -> str:
    import integrations
    return integrations.get("ATLAS_PROM_URL").rstrip("/")


def instance_for(node):
    if not isinstance(node, dict):
        return None, "no_address"
    raw_inst = node.get("prom_instance")
    if raw_inst is not None and not isinstance(raw_inst, str):
        return None, "not_askable"
    inst = raw_inst.strip() if isinstance(raw_inst, str) else ""
    if not inst:
        ip = str(node.get("ip") or "").split("/")[0].strip().strip("[]")
        if not ip or ip == "—":
            return None, "no_address"
        inst = f"[{ip}]:9100" if ip.count(":") > 1 else f"{ip}:9100"
    if not _INST_OK.match(inst):
        return None, "not_askable"
    return inst, None


def instant_query(measure: str, instances) -> str:
    if measure not in MEASURES:
        raise ValueError(f"unknown Prometheus measure: {measure!r}")
    clean = sorted({i for i in instances if isinstance(i, str) and i})
    if not clean:
        raise ValueError("instant_query requires at least one instance")
    for inst in clean:
        if not _INST_OK.match(inst):
            raise ValueError(f"instance is not askable: {inst!r}")
    pat = "|".join(_prom_escape(re.escape(inst)) for inst in clean)
    if measure == "cpu":
        return (f'100 * (1 - avg by (instance) (rate(node_cpu_seconds_total'
                f'{{mode="idle",instance=~"{pat}"}}[{CPU_RATE_WINDOW}])))')
    if measure == "ram":
        return (f'max by (instance) (100 * (1 - node_memory_MemAvailable_bytes{{instance=~"{pat}"}}'
                f' / node_memory_MemTotal_bytes{{instance=~"{pat}"}}))')
    return (f'max by (instance) (100 * (1 - node_filesystem_avail_bytes{{instance=~"{pat}",{_ALERT_FS_FILTER}}}'
            f' / node_filesystem_size_bytes{{instance=~"{pat}",{_ALERT_FS_FILTER}}}))')


def _instant_get(base: str, query: str, timeout=FETCH_TIMEOUT):
    r = runtime.get(base + "/api/v1/query", params={"query": query}, timeout=timeout)
    payload = r.json()
    if not isinstance(payload, dict) or payload.get("status") != "success":
        raise ValueError("Prometheus answered without status=success")
    result = (payload.get("data") or {}).get("result")
    if not isinstance(result, list):
        raise ValueError("Prometheus answered without a result list")
    return result


def _is_transport_error(exc) -> bool:
    kinds = {c.__name__ for c in type(exc).__mro__}
    return bool(kinds & {"Timeout", "TimeoutError", "ConnectionError"})


def fetch_instant(by_measure, base=None, now_fn=None, mono_fn=None, budget=FETCH_BUDGET_S):
    if not isinstance(by_measure, dict):
        return {}, None
    wanted = []
    for measure in MEASURES:
        raw = by_measure.get(measure)
        if not raw:
            continue
        insts = sorted({i for i in raw if isinstance(i, str) and _INST_OK.match(i)})
        if insts:
            wanted.append((measure, insts))
    if not wanted:
        return {}, None

    try:
        resolved = (prom_url() if base is None else str(base or "").rstrip("/"))
    except Exception as e:
        log.warning("prom_vitals: could not read ATLAS_PROM_URL: %s", type(e).__name__)
        return {m: None for m, _ in wanted}, "error"
    if not resolved:
        return {}, None

    now_fn = now_fn or time.time
    mono_fn = mono_fn or time.monotonic
    started = mono_fn()
    results = {m: None for m, _ in wanted}
    trouble = None
    aborted = False

    for measure, insts in wanted:
        if aborted:
            break
        values = {}
        any_ok = False
        for i in range(0, len(insts), CHUNK_SIZE):
            if mono_fn() - started >= budget:
                trouble = trouble or "unreachable"
                aborted = True
                break
            chunk = insts[i:i + CHUNK_SIZE]
            chunk_set = set(chunk)
            try:
                query = instant_query(measure, chunk)
                rows = _instant_get(resolved, query, timeout=FETCH_TIMEOUT)
            except Exception as e:
                if _is_transport_error(e):
                    trouble = "unreachable"
                    aborted = True
                    break
                trouble = trouble or "error"
                continue
            any_ok = True
            for row in rows if isinstance(rows, list) else ():
                if not isinstance(row, dict):
                    continue
                metric = row.get("metric")
                inst = metric.get("instance") if isinstance(metric, dict) else None
                pair = row.get("value")
                if not (isinstance(inst, str) and inst in chunk_set
                        and isinstance(pair, (list, tuple)) and len(pair) == 2):
                    continue
                try:
                    ts = float(pair[0])
                    val = float(pair[1])
                except (TypeError, ValueError):
                    continue
                if not (math.isfinite(ts) and math.isfinite(val)):
                    continue
                values[inst] = round(val, 1)
        if any_ok:
            results[measure] = {"values": values, "heard": float(now_fn())}

    return results, trouble
