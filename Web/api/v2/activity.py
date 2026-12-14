import calendar
import logging
import threading
import time

import chart_catalogue
import threats

log = logging.getLogger("atlas.api.v2")

PRESSURE_S = 300
LAST_USED_S = 900
FAILED_S = 60
BUDGET_S = 10
LAST_USED_DAYS = 30
PRESENT_DAYS = 7

LOCAL_ORIGINS = ("crowdsec", "cscli")

_cache = {}
_lock = threading.Lock()


def _iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def _sources():
    from . import charts
    return {"loki": charts._base_for("loki"), "prom": charts._base_for("prom")}


def _asker():
    from . import charts
    return charts._instant_query, charts._range_query


def _by(result, *labels):
    out = {}
    for row in result or []:
        m = row.get("metric") or {}
        key = tuple(str(m.get(lb, "")) for lb in labels)
        key = key[0] if len(labels) == 1 else key
        try:
            out[key] = out.get(key, 0.0) + float((row.get("value") or [0, 0])[1])
        except (TypeError, ValueError):
            continue
    return out


def _within_budget(fn):
    from . import charts
    charts._deadline.at = time.monotonic() + BUDGET_S
    try:
        return fn()
    finally:
        charts._deadline.at = None


def _cached(key, ttl, read):
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            return hit[1]
    try:
        value = read()
        keep = ttl
    except Exception as e:
        log.warning("activity: %s could not be read: %s", key, e)
        value = {"error": f"{key} could not be read just now", "hosts": {}, "places": {}}
        keep = FAILED_S
    with _lock:
        _cache[key] = (now + keep, value)
    return value


def forget_cache():
    with _lock:
        _cache.clear()


def read_pressure(now=None, sources=None, ask=None):
    now = now or time.time()
    sources = sources if sources is not None else _sources()
    ask = ask or _asker()[0]
    hosts = {}
    if sources.get("loki"):
        base = sources["loki"]
        present = _by(ask("loki", base, f"sum by (host) (count_over_time({chart_catalogue.SSH_STREAM}"
                                        f"[{PRESENT_DAYS}d]))", now), "host")
        refused = _by(ask("loki", base, f"sum by (host) (count_over_time({chart_catalogue.SSH_REFUSED}"
                                        "[24h]))", now), "host")
        accepted = _by(ask("loki", base, f"sum by (host) (count_over_time({chart_catalogue.SSH_ACCEPTED}"
                                         "[24h]))", now), "host")
        for h in present:
            if h:
                hosts.setdefault(h, {})["ssh"] = {"refused": int(refused.get(h, 0)),
                                                   "accepted": int(accepted.get(h, 0))}
    if sources.get("prom"):
        base = sources["prom"]
        cs = _by(ask("prom", base, "sum by (host, origin) (cs_active_decisions)", now), "host", "origin")
        for (h, origin), n in cs.items():
            if h:
                row = hosts.setdefault(h, {}).setdefault("crowdsec", {"decisions": 0})
                if origin in LOCAL_ORIGINS:
                    row["decisions"] += int(n)
        for h, n in _by(ask("prom", base, "max by (host) (apt_upgrades_pending)", now), "host").items():
            if h:
                hosts.setdefault(h, {})["apt"] = int(n)
    return {"read_at": _iso(now), "sources": {k: bool(v) for k, v in sources.items()}, "hosts": hosts}


def pressure():
    return _cached("pressure", PRESSURE_S, lambda: _within_budget(read_pressure))


def joined(reading, index, heard=None):
    places = {}
    for label, figures in (reading.get("hosts") or {}).items():
        node = threats.match_node(label, index or {})
        if node:
            places[node] = figures
    silent = []
    if heard is not None:
        heard_slugs = {threats.slugify(h) for h in heard} | {threats.slugify(str(h).split(".")[0]) for h in heard}
        heard_nodes = {threats.match_node(h, index or {}) for h in heard} - {None}
        for label, figures in sorted((reading.get("hosts") or {}).items()):
            if not figures.get("apt"):
                continue
            node = threats.match_node(label, index or {})
            if threats.slugify(label) in heard_slugs or (node and node in heard_nodes):
                continue
            silent.append({"host": label, "node": node, "apt": figures["apt"]})
    return {**reading, "places": places, "apt_silent": silent}


_USER = r'| regexp "Accepted \\S+ for (?P<user>\\S+) from"'


def read_last_used(now=None, sources=None, ask_range=None, ask=None):
    now = now or time.time()
    sources = sources if sources is not None else _sources()
    if not sources.get("loki"):
        return {"read_at": _iso(now), "days": LAST_USED_DAYS, "sources": {"loki": False}, "hosts": {}}
    ask_range = ask_range or _asker()[1]
    ask = ask or _asker()[0]
    query = f"sum by (host, user) (count_over_time({chart_catalogue.SSH_ACCEPTED} {_USER} [1h]))"
    start = now - LAST_USED_DAYS * 86400
    hosts = {}
    for row in ask_range("loki", sources["loki"], query, start, now, 3600) or []:
        m = row.get("metric") or {}
        host, user = str(m.get("host", "")), str(m.get("user", ""))
        if not host or not user:
            continue
        stamps = [float(t) for t, v in (row.get("values") or []) if _positive(v)]
        if stamps:
            seen = hosts.setdefault(host, {})
            seen[user] = _iso(max(max(stamps), _epoch(seen.get(user))))
    present = _by(ask("loki", sources["loki"], f"sum by (host) (count_over_time({chart_catalogue.SSH_STREAM}"
                                               f"[{LAST_USED_DAYS}d]))", now), "host")
    for h in present:
        if h:
            hosts.setdefault(h, {})
    return {"read_at": _iso(now), "days": LAST_USED_DAYS, "sources": {"loki": True}, "hosts": hosts}


def _positive(v):
    try:
        return float(v) > 0
    except (TypeError, ValueError):
        return False


def _epoch(iso):
    if not iso:
        return 0.0
    try:
        return float(calendar.timegm(time.strptime(iso, "%Y-%m-%dT%H:%M:%SZ")))
    except (TypeError, ValueError):
        return 0.0


def last_used():
    return _cached("last_used", LAST_USED_S, lambda: _within_budget(read_last_used))


def _kept(key, read, needs):
    if not any(_sources().get(n) for n in needs):
        return read()
    with _lock:
        hit = _cache.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    try:
        from flask import current_app
        app = current_app._get_current_object()
    except RuntimeError:
        app = None

    def fill():
        if app is None:
            read()
            return
        with app.app_context():
            read()
    threading.Thread(target=fill, name=f"activity-{key}", daemon=True).start()
    return None


def last_used_kept():
    return _kept("last_used", last_used, ("loki",))


def pressure_kept():
    return _kept("pressure", pressure, ("loki", "prom"))


def places_last_used(reading, index):
    out = {}
    for label, users in (reading.get("hosts") or {}).items():
        node = threats.match_node(label, index or {})
        if node:
            out.setdefault(node, {}).update(users)
    return out
