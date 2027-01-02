import ipaddress

from engines.base import _Adapter, _TIMEOUT
import engines.runtime as runtime


class PrometheusAdapter(_Adapter):

    name = "prometheus"

    _PROM_QUERIES = {
        "watchfires_up": "count(up == 1)",
        "watchfires_total": "count(up)",
    }
    _PATCH_QUERIES = {
        "patches_pending": "apt_upgrades_pending",
        "patches_security": "apt_upgrades_security_pending",
        "reboot_required": "node_reboot_required",
        "patch_surveyed": "patch_checked_timestamp_seconds",
    }

    def __init__(self, url):
        self.url = url.rstrip("/")
        self.ip_map = {}

    def use_map(self, data):
        self.ip_map = ip_map(data)

    def place_of(self, instance):
        return self.ip_map.get(instance) or self.ip_map.get(_host_of(instance))

    def _query(self, q):
        r = runtime.get(self.url + "/api/v1/query", params={"query": q}, timeout=_TIMEOUT)
        return r.json().get("data", {}).get("result", [])

    def _fetch(self):
        metrics = {}
        for label, q in self._PROM_QUERIES.items():
            result = self._query(q)
            if result:
                metrics[label] = float(result[0]["value"][1])
        nodes = {}
        for key, q in self._PATCH_QUERIES.items():
            for r in self._query(q):
                nid = self.place_of(r.get("metric", {}).get("instance") or "")
                if nid:
                    nodes.setdefault(nid, {})[key] = float(r["value"][1])
        out = {"metrics": metrics}
        if nodes:
            out["nodes"] = nodes
        return out


def _host_of(instance):
    host = instance
    if instance.startswith("["):
        host = instance[1:].split("]")[0]
    elif instance.count(":") == 1:
        host = instance.split(":")[0]
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return host


def ip_map(data):
    by_address, by_name = {}, {}
    for n in data.get("nodes", []) or []:
        if not (isinstance(n, dict) and n.get("id")):
            continue
        ip, name = n.get("ip"), n.get("prom_instance")
        host = ip.split("/")[0].strip() if isinstance(ip, str) else ""
        if host and host != "—":
            by_address[_host_of(host)] = n["id"]
        if isinstance(name, str) and name.strip():
            by_name[name.strip()] = n["id"]
    return {**by_address, **by_name}


def _prometheus_adapter(url):
    return PrometheusAdapter(url)
