import logging
import math
import threading
import time

from flask import jsonify

from context import atlas
import prom_vitals
from prom_vitals import (_CPU_Q, _DISK_Q, _FS_FILTER, _INST_OK, _RAM_Q,
                         _prom_escape)
from redaction import cleared, no_store, viewer_groups

from . import bp

log = logging.getLogger("atlas.api.v2")

_WINDOW_S = 7 * 24 * 3600
_STEP_S = 3600
_CACHE_TTL_S = 120
_TIMEOUT = 6

_NET_FILTER = (
    'device!~"lo|veth.*|docker.*|br-.*|virbr.*|cni.*|flannel.*|cali.*|'
    'tailscale.*|wg.*|tun.*|tap.*"'
)
_NET_IN_Q = 'sum(rate(node_network_receive_bytes_total{{instance="{inst}",{net}}}[15m]))'
_NET_OUT_Q = 'sum(rate(node_network_transmit_bytes_total{{instance="{inst}",{net}}}[15m]))'

_cache_lock = threading.Lock()
_cache: dict = {}


def _prom_url() -> str:
    return prom_vitals.prom_url()


def _range_query(base, query, start, end, step):
    import requests
    r = requests.get(base + "/api/v1/query_range",
                     params={"query": query, "start": start,
                             "end": end, "step": step},
                     timeout=_TIMEOUT)
    r.raise_for_status()
    return r.json().get("data", {}).get("result", [])


def _series(result):
    if not result:
        return []
    out = []
    for ts, val in result[0].get("values", []):
        try:
            f = float(val)
            if not math.isfinite(f):
                continue
            out.append([int(float(ts)), round(f, 1)])
        except (TypeError, ValueError):
            continue
    return out


@bp.route("/vitals/<node_id>")
def vitals(node_id):
    import demofigures
    demo = demofigures.enabled()
    base = _prom_url()
    if not base and not demo:
        return jsonify({"error": "vitals are not configured "
                                 "(ATLAS_PROM_URL unset)"}), 404

    ctx = atlas()
    try:
        data, _, _ = ctx.dataset()
    except (OSError, ValueError) as e:
        log.error("vitals: lab data unreadable: %s", e)
        return jsonify({"error": f"lab data unreadable: {e}"}), 500

    node = next((n for n in data.get("nodes", [])
                 if n.get("id") == node_id), None)
    if node is None or not cleared(node, viewer_groups()):
        return jsonify({"error": "no such host"}), 404

    now = time.time()
    if demo:
        week = demofigures.vitals(node_id, int(now))
        if not week:
            return jsonify({"error": "the demo has no vitals for this host"}), 404
        return no_store(jsonify({"window": "7d", "step": _STEP_S, **week, "demo": True,
                                 "now": {"cpu": week["cpu"][-1][1] if week["cpu"] else None,
                                         "ram": week["ram"][-1][1] if week["ram"] else None}}))
    with _cache_lock:
        hit = _cache.get(node_id)
        if hit and hit[0] > now:
            return no_store(jsonify(hit[1]))
    inst, why = prom_vitals.instance_for(node)
    if inst is None:
        msg = ("this host has no address to ask about"
               if why == "no_address" else "this host's address is not askable")
        return jsonify({"error": msg}), 404

    q_inst = _prom_escape(inst)
    start, end = int(now) - _WINDOW_S, int(now)
    try:
        cpu = _series(_range_query(base, _CPU_Q.format(inst=q_inst),
                                   start, end, _STEP_S))
        ram = _series(_range_query(base, _RAM_Q.format(inst=q_inst),
                                   start, end, _STEP_S))
    except Exception as e:
        log.warning("vitals: prometheus not answering for %s: %s", node_id, e)
        return jsonify({"error": "the scribe is not answering"}), 502

    disk, net_in, net_out = [], [], []
    if cpu or ram:
        try:
            disk = _series(_range_query(base, _DISK_Q.format(inst=q_inst, fs=_FS_FILTER),
                                        start, end, _STEP_S))
            net_in = _series(_range_query(base, _NET_IN_Q.format(inst=q_inst, net=_NET_FILTER),
                                          start, end, _STEP_S))
            net_out = _series(_range_query(base, _NET_OUT_Q.format(inst=q_inst, net=_NET_FILTER),
                                           start, end, _STEP_S))
        except Exception as e:
            log.debug("vitals: optional disk/net query failed for %s: %s", node_id, e)

    payload = {
        "window": "7d", "step": _STEP_S,
        "cpu": cpu, "ram": ram, "disk": disk, "net_in": net_in, "net_out": net_out,
        "now": {"cpu": cpu[-1][1] if cpu else None,
                "ram": ram[-1][1] if ram else None,
                "disk": disk[-1][1] if disk else None,
                "net_in": net_in[-1][1] if net_in else None,
                "net_out": net_out[-1][1] if net_out else None},
    }
    with _cache_lock:
        _cache[node_id] = (now + _CACHE_TTL_S, payload)
    return no_store(jsonify(payload))
