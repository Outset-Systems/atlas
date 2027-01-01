import logging
import math
import re
import threading
import time

from flask import jsonify, request

import api_tokens
from chart_catalogue import CATALOGUE, WINDOWS, _LOKI_MAX_WINDOW
from context import atlas
from redaction import clearance_key, hidden_node_ids, hidden_words, no_store, redact_for_groups, sees_everything, viewer_groups

from . import bp
from .vitals import _prom_url

log = logging.getLogger("atlas.api.v2")

_CACHE_TTL_S = 60
_PROM_TIMEOUT = 8
_LOKI_TIMEOUT = 25

_LEGEND_RE = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")
_INSTANCE_RE = re.compile(r"^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$")

_cache_lock = threading.Lock()
_cache: dict = {}


def _loki_url() -> str:
    import integrations
    return integrations.get("ATLAS_LOKI_URL").rstrip("/")


def _base_for(source: str) -> str:
    return _prom_url() if source == "prom" else _loki_url()


def _kept_from_viewer(spec):
    import security
    return bool(spec.get("admin")) and not security.is_admin()


def _index_entry(key, spec, demo=None):
    uid, panel = spec["grafana"] or (None, None)
    if demo is not None:
        available = key in demo
    else:
        available = bool(_base_for(spec["source"])) and not _kept_from_viewer(spec)
    return {
        "key": key, "title": spec["title"], "kind": spec["kind"],
        "unit": spec["unit"], "source": spec["source"], "window": spec["window"],
        "grafana": {"uid": uid, "panel": panel},
        "max_window": _cap_for(spec),
        "available": available,
        "pack": spec.get("pack"),
    }


_BUDGET_S = 25
_CONNECT_S = 3
_deadline = threading.local()


class BudgetExhausted(Exception):
    pass


def _check_budget(deadline, key):
    _deadline.at = deadline
    if time.monotonic() >= deadline - 1:
        raise BudgetExhausted(f"{key}: out of time after {_BUDGET_S}s across its queries")


def _timeout(default):
    at = getattr(_deadline, "at", None)
    if at is None:
        return (_CONNECT_S, default)
    return (_CONNECT_S, max(1, min(default, at - time.monotonic())))


def _range_query(source, base, query, start, end, step):
    import requests
    if source == "prom":
        url, timeout = base + "/api/v1/query_range", _PROM_TIMEOUT
    else:
        url, timeout = base + "/loki/api/v1/query_range", _LOKI_TIMEOUT
    r = requests.get(url, params={"query": query, "start": start, "end": end,
                                  "step": step}, timeout=_timeout(timeout))
    r.raise_for_status()
    return r.json().get("data", {}).get("result", [])


def _instant_query(source, base, query, at):
    import requests
    if source == "prom":
        url, timeout = base + "/api/v1/query", _PROM_TIMEOUT
    else:
        url, timeout = base + "/loki/api/v1/query", _LOKI_TIMEOUT
    r = requests.get(url, params={"query": query, "time": at}, timeout=_timeout(timeout))
    r.raise_for_status()
    return r.json().get("data", {}).get("result", [])


def _substitute(query, window_s, step_s):
    ri = max(300, step_s)
    return (query.replace("$__range", f"{window_s}s")
                 .replace("$__step", f"{step_s}s")
                 .replace("$__ri", f"{ri}s"))


def _float(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if (math.isnan(x) or math.isinf(x)) else x


def _name_for(legend, labels, ip_names):
    def label(m):
        v = labels.get(m.group(1), "")
        if m.group(1) == "instance":
            im = _INSTANCE_RE.match(v)
            if im and im.group(1) in ip_names:
                return ip_names[im.group(1)]
        return v
    if legend:
        return _LEGEND_RE.sub(label, legend).strip() or legend
    return ", ".join(f"{k}={v}" for k, v in sorted(labels.items())) or "value"


_HOST_LABELS = frozenset({"instance", "host", "hostname", "node", "nodename"})
_SPARE = 8


def _of(legend, labels):
    keys = _LEGEND_RE.findall(legend) if legend else list(labels)
    if not keys:
        return None
    return ({k: str(labels.get(k) or "") for k in keys},
            [str(labels[k]) for k in sorted(_HOST_LABELS & set(labels)) if k not in keys])


def _series_from(result, legend, ip_names):
    out = []
    for item in result:
        pts = []
        for ts, val in item.get("values", []):
            try:
                pts.append([int(float(ts)), _float(val)])
            except (TypeError, ValueError):
                continue
        labels = item.get("metric", {})
        out.append({"name": _name_for(legend, labels, ip_names),
                    "points": pts, "_of": _of(legend, labels)})
    return out


def _trim(series, limit):
    def area(s):
        vals = [p[1] for p in s["points"] if p[1] is not None]
        return sum(vals) if vals else None
    kept = [(area(s), s) for s in series]
    kept = [(m, s) for m, s in kept if m is not None and m != 0]
    kept.sort(key=lambda ms: ms[0], reverse=True)
    return [s for _, s in kept[:limit]]


def _ip_names():
    try:
        data, _, _ = atlas().dataset()
    except Exception:
        return {}
    out = {}
    for n in data.get("nodes", []):
        ip = str(n.get("ip") or "").split("/")[0].strip()
        if ip and n.get("name"):
            out[ip] = n["name"]
    return out


def _plain_key(text):
    return re.sub(r"[\W_]+", "-", str(text or "").casefold()).strip("-")


_names_cache: dict = {}


def _names_kept(data, key):
    with _cache_lock:
        known = _names_cache.get(key) if key[0] else None
    if known is None:
        known = _their_names(data)
        with _cache_lock:
            if len(_names_cache) >= 32:
                _names_cache.clear()
            _names_cache[key] = known
    return known


def _their_names(data):
    said = []
    for node in redact_for_groups(data)[0].get("nodes") or []:
        if not isinstance(node, dict):
            continue
        said += [node.get("id"), node.get("name"), str(node.get("ip") or "").split("/")[0],
                 node.get("prom_instance"), _portless(node.get("prom_instance"))]
        for link in node.get("links") if isinstance(node.get("links"), list) else []:
            if isinstance(link, dict):
                said += [link.get("label"), link.get("container"), link.get("kuma")]
    return {_plain_key(w) for w in said if isinstance(w, str)} - {""}


def _is_theirs(value, theirs):
    return any(_plain_key(v) in theirs for v in (value, _portless(value), value.split("@")[0]) if v)


def _portless(text):
    return re.sub(r":\d+$", "", text) if isinstance(text, str) else None


def _for_viewer(payload):
    most = payload.get("_limit")
    parts = {part: [{k: v for k, v in row.items() if k != "_of"} for row in rows[:most]]
             for part, rows in _cut(payload).items()}
    return {**{k: v for k, v in payload.items() if k != "_limit"}, **parts}


def _cut(payload):
    parts = {part: payload[part] for part in ("series", "rows") if part in payload}
    groups = viewer_groups()
    if sees_everything(groups):
        return parts
    try:
        data, stamp, _ = atlas().dataset()
    except Exception:
        return {"series": [], "rows": []}
    words = hidden_words(data, groups)
    if words is None:
        return parts
    gone = hidden_node_ids(data, groups)
    hidden_at = {_plain_key(v) for n in data.get("nodes") or []
                 if isinstance(n, dict) and isinstance(n.get("id"), str) and n["id"] in gone
                 for v in (n.get("prom_instance"), _portless(n.get("prom_instance")))} - {""}
    theirs = _names_kept(data, (stamp, clearance_key(groups, bool(api_tokens.current()))))

    def keep(row):
        if words.search(" ".join([str(row.get("name") or ""),
                                  *map(str, (row.get("labels") or {}).values())])):
            return False
        said = row.get("_of")
        if said is None:
            return True
        named_by, scraped_from = said
        hosts = [v for k, v in named_by.items() if k in _HOST_LABELS]
        if hosts:
            return all(_is_theirs(v, theirs) for v in hosts)
        return any(_is_theirs(v, theirs) for v in named_by.values()) and not any(
            words.search(v) or _is_theirs(v, hidden_at) for v in scraped_from)
    return {part: [row for row in rows if keep(row)] for part, rows in parts.items()}


def _window_arg(spec):
    raw = (request.args.get("range") or "").strip().lower()
    if raw.startswith("now-"):
        raw = raw[4:]
    if not raw:
        return spec["window"], None
    if raw not in WINDOWS:
        return None, f"unknown range {raw!r} — one of {', '.join(WINDOWS)}"
    cap = _cap_for(spec)
    if cap and WINDOWS[raw][0] > WINDOWS[cap][0]:
        return cap, None
    return raw, None


def _cap_for(spec):
    own = spec.get("max_window")
    if spec["source"] == "loki":
        if not own or WINDOWS[own][0] > WINDOWS[_LOKI_MAX_WINDOW][0]:
            return _LOKI_MAX_WINDOW
    return own


@bp.route("/charts")
def charts_index():
    import demofigures
    demo = demofigures.chart_keys() if demofigures.enabled() else None
    return no_store(jsonify({"charts": [_index_entry(k, s, demo) for k, s in CATALOGUE.items()]}))


def _head(key, spec, window, step_s, start, end):
    return {"key": key, "kind": spec["kind"], "unit": spec["unit"],
            "title": spec["title"], "window": window, "step": step_s,
            "start": start, "end": end}


def _table_rows(key, spec, base, deadline, window_s, step_s, end, ip_names):
    rows = []
    for query, legend in spec["queries"]:
        q = _substitute(query, window_s, step_s)
        _check_budget(deadline, key)
        for item in _instant_query(spec["source"], base, q, end):
            val = _float((item.get("value") or [None, None])[1])
            if val is None:
                continue
            labels = item.get("metric", {})
            rows.append({"name": _name_for(legend, labels, ip_names),
                         "labels": labels, "value": val, "_of": _of(legend, labels)})
    rows.sort(key=lambda r: r["value"], reverse=True)
    return rows[:spec.get("limit", 10) * _SPARE]


def _series_for(key, spec, base, deadline, window_s, step_s, start, end, ip_names):
    series = []
    for query, legend in spec["queries"]:
        q = _substitute(query, window_s, step_s)
        _check_budget(deadline, key)
        series.extend(_series_from(
            _range_query(spec["source"], base, q, start, end, step_s),
            legend, ip_names))
    if "limit" in spec:
        series = _trim(series, spec["limit"] * _SPARE)
    return series


def _demo_chart(key, spec):
    import demofigures
    window, err = _window_arg(spec)
    if err:
        return jsonify({"error": err}), 400
    window_s, step_s = WINDOWS[window]
    end = int(time.time())
    part = demofigures.chart(key, end - window_s, end, step_s)
    if part is None:
        return jsonify({"error": "the demo has no figures for this watching"}), 404
    if spec["kind"] == "table" and "rows" in part:
        part["rows"] = part["rows"][:spec.get("limit", 10)]
    return no_store(jsonify(_for_viewer({**_head(key, spec, window, step_s, end - window_s, end),
                                         "demo": True, **part})))


@bp.route("/charts/<key>")
def chart(key):
    spec = CATALOGUE.get(key)
    if spec is None:
        return jsonify({"error": "no such watching"}), 404
    import demofigures
    if demofigures.enabled():
        return _demo_chart(key, spec)
    if _kept_from_viewer(spec):
        import security
        return security.admins_only()
    base = _base_for(spec["source"])
    if not base:
        var = "ATLAS_PROM_URL" if spec["source"] == "prom" else "ATLAS_LOKI_URL"
        return jsonify({"error": f"this watching is not configured ({var} unset)"}), 404

    window, err = _window_arg(spec)
    if err:
        return jsonify({"error": err}), 400
    window_s, step_s = WINDOWS[window]

    now = time.time()
    with _cache_lock:
        hit = _cache.get((key, window))
        if hit and hit[0] > now:
            return no_store(jsonify(_for_viewer(hit[1])))

    end = int(now)
    start = end - window_s
    ip_names = _ip_names()
    payload = _head(key, spec, window, step_s, start, end)
    deadline = time.monotonic() + _BUDGET_S
    t0 = time.monotonic()
    outcome = "ok"
    try:
        if spec["kind"] == "table":
            payload["_limit"] = spec.get("limit", 10)
            payload["rows"] = _table_rows(key, spec, base, deadline, window_s, step_s,
                                          end, ip_names)
        else:
            payload["_limit"] = spec.get("limit")
            payload["series"] = _series_for(key, spec, base, deadline, window_s, step_s,
                                            start, end, ip_names)
    except BudgetExhausted as e:
        outcome = "budget"
        log.warning("charts: %s", e)
        return jsonify({"error": "the scribe is taking too long"}), 504
    except Exception as e:
        outcome = "error"
        log.warning("charts: %s not answering for %s: %s", spec["source"], key, e)
        return jsonify({"error": "the scribe is not answering"}), 502
    finally:
        _deadline.at = None
        try:
            import metrics
            metrics.record_chart(spec["source"], outcome, time.monotonic() - t0)
        except Exception:
            pass

    with _cache_lock:
        _cache[(key, window)] = (now + _CACHE_TTL_S, payload)
    return no_store(jsonify(_for_viewer(payload)))
