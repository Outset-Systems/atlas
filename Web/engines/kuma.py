import re

from engines.base import (
    DEGRADED, DOWN, HEALTHY, MAINTENANCE, _Adapter, _TIMEOUT, _read_secret, _worse,
    monitor_map,
)
import engines.runtime as runtime
from engines.unifi import _saved_at


class KumaAdapter(_Adapter):

    name = "kuma"

    def __init__(self, url, api_key, monitor_map=None, verify=True):
        self.url = url.rstrip("/")
        self.api_key = api_key
        self.monitor_map = monitor_map or {}
        self.verify = verify

    def asks_with(self):
        return (self.url, self.api_key, self.verify, _saved_at())

    def use_map(self, data):
        self.monitor_map = monitor_map(data)

    def speaks_for(self):
        return {nid for nid in self.monitor_map.values() if nid}

    def _fetch(self):
        resp = runtime.get(
            self.url + "/metrics",
            auth=("", self.api_key) if self.api_key else None,
            timeout=_TIMEOUT,
            verify=self.verify,
        )
        return _parse_kuma_metrics(resp.text, self.monitor_map)


_KUMA_STATE = {0: DOWN, 1: HEALTHY, 2: DEGRADED, 3: MAINTENANCE}


_LABEL = re.compile(r'(\w+)="((?:[^"\\]|\\.)*)"')


def _plain(value):
    return re.sub(r"\\(.)", lambda m: "\n" if m[1] == "n" else m[1], value)


def labels(head):
    return {k: _plain(v) for k, v in _LABEL.findall(head)}


def _parse_kuma_metrics(text, monitor_map):
    nodes, services = {}, {}
    for line in text.splitlines():
        if not line.startswith("monitor_status{"):
            continue
        try:
            head, _, value = line.rpartition(" ")
            written, value = dict(_LABEL.findall(head))["monitor_name"], int(float(value))
        except (KeyError, ValueError, OverflowError):
            continue
        state = {"state": _KUMA_STATE.get(value, DOWN)}
        name = _plain(written)
        target = monitor_map.get(name) or monitor_map.get(written)
        if target is not None:
            prior = (nodes.get(target) or {}).get("state")
            nodes[target] = {"state": _worse(prior, state["state"])}
        elif monitor_map:
            services[name] = state
        else:
            nodes[name] = state
    out = {"nodes": nodes}
    if services:
        out["services"] = services
    return out


def _kuma_adapter(url):
    import integrations
    return KumaAdapter(url, _read_secret("ATLAS_KUMA_API_KEY"),
                       verify=not integrations.flag("ATLAS_KUMA_INSECURE", False))
