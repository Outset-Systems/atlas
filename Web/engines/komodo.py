import re
import time

from engines.base import _Adapter, _TIMEOUT, log
from engines.places import service_key
from engines.unifi import _saved_at

STATES = frozenset(("deploying", "running", "paused", "stopped", "created", "restarting",
                    "dead", "removing", "unhealthy", "down", "unknown"))
WAITING = "waiting"
UNDEPLOYED = "undeployed"

FRESH = 180.0

ALL = {"limit": 0}


class KomodoAdapter(_Adapter):

    name = "komodo"

    def __init__(self, url, creds, verify=True):
        self.url = url.rstrip("/")
        self.creds = list(creds)
        self.verify = verify
        self._data = None
        self._heard = None
        self._heard_at = 0.0

    def asks_with(self):
        return (self.url, tuple(self.creds), self.verify, _saved_at())

    def use_map(self, data):
        self._data = data

    def _fetch(self):
        nodes = _places(self._data)
        if not any(n["links"] for n in nodes):
            return {"stacks": {}}
        now = time.monotonic()
        if self._heard is None or now - self._heard_at >= FRESH:
            self._heard = None
            self._heard = self._ask()
            self._heard_at = now
        return {"stacks": stacks_of(nodes, *self._heard)}

    def _ask(self):
        from importers import komodo
        read = komodo._read(self.url, self.creds, self.verify, timeout=_TIMEOUT)
        servers, stacks = read("ListServers"), read("ListStacks", ALL)
        for answer in (servers, stacks):
            if not isinstance(answer, (list, type(None))):
                raise ValueError("Komodo's answer is not a list")
        try:
            running = read("ListAllStackServices", ALL)
        except Exception as e:
            status = getattr(getattr(e, "response", None), "status_code", None) or 0
            if not (getattr(e, "credential", False) or 400 <= status < 500):
                raise
            log.debug("komodo: no container names (%s)", type(e).__name__)
            running = None
        return _rows(servers), units(stacks, running)


def _rows(answer):
    return [r for r in answer if isinstance(r, dict)] if isinstance(answer, list) else []


def _dict(value):
    return value if isinstance(value, dict) else {}


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _bare(value):
    return re.sub(r"[\W_]+", "", _text(value).casefold())


def _places(data):
    nodes = data.get("nodes") if isinstance(data, dict) else None
    return [{**n, "links": n["links"] if isinstance(n.get("links"), list) else []}
            for n in _rows(nodes) if isinstance(n.get("id"), str)]


def units(stacks, running):
    held = {}
    for row in _rows(running):
        box = _dict(row.get("container"))
        held[(_text(row.get("stack_id")), _text(row.get("service")))] = (
            _text(box.get("name")), _text(box.get("image")))
    out = {}
    for stack in _rows(stacks):
        info = _dict(stack.get("info"))
        server = _text(info.get("server_id"))
        if not server:
            continue
        state = info.get("state")
        state = state if isinstance(state, str) and state in STATES else "unknown"
        for service in _rows(info.get("services")):
            name = _text(service.get("service"))
            container, runs = held.get((_text(stack.get("id")), name), ("", ""))
            said = {"state": state}
            if service.get("update_available") is True:
                said["image"] = WAITING
            elif _text(service.get("image")).startswith("sha256:") and runs and "@sha256:" not in runs:
                said["image"] = UNDEPLOYED
            out.setdefault(server, []).append({"service": name, "container": container, "said": said})
    return out


def _only(found):
    machines = [n for n in found if n.get("kind") in ("vm", "physical")]
    pick = found if len(found) == 1 else machines
    return pick[0]["id"] if len(pick) == 1 else None


def place_of(server, nodes):
    from importers import review
    name = _bare(server.get("name"))
    named = [n for n in nodes if name and name in (_bare(n["id"]), _bare(n.get("name")))]
    if named:
        return _only(named)
    try:
        ip = review.address(_dict(server.get("info")).get("address"))
    except ValueError:
        return None
    return _only([n for n in nodes if ip != "—" and _text(n.get("ip")) == ip])


def _unit_of(link, here):
    container = _text(link.get("container"))
    if container:
        found = [u for u in here if u["container"] == container]
    else:
        label = _bare(link.get("label"))
        found = [u for u in here if label and label in (_bare(u["container"]), _bare(u["service"]))]
    return found[0] if len(found) == 1 else None


def stacks_of(nodes, servers, by_server):
    here = {}
    for server in servers:
        pid = place_of(server, nodes)
        if pid:
            here.setdefault(pid, []).extend(by_server.get(_text(server.get("id")), []))
    out = {}
    for node in nodes:
        for link in node["links"] if here.get(node["id"]) else []:
            unit = _unit_of(link, here[node["id"]]) if isinstance(link, dict) else None
            if unit:
                out.setdefault(service_key(node["id"], link), dict(unit["said"]))
    return out


def _komodo_adapter(url):
    import connections
    _, creds, insecure = connections.saved("komodo")
    if not connections.ready("komodo", creds):
        log.warning("komodo source requested but the Komodo connection has no API key and "
                    "secret — skipping")
        return None
    return KomodoAdapter(url, creds, verify=not insecure)
