import math

FEED_STATES = ("healthy", "degraded", "down", "maintenance")
PROBE_STATES = ("healthy", "degraded", "down")
TEXT_MAX = 300
ID_MAX = 64
_COMPONENTS_MAX = 200
_ORDER = ("down", "degraded", "maintenance", "healthy")


def encodable(text):
    return text.encode("utf-8", "replace").decode("utf-8")


def clean_text(value, limit=TEXT_MAX):
    if not isinstance(value, str):
        return ""
    kept = "".join(c for c in encodable(value) if ord(c) >= 32 and ord(c) != 127)
    return kept.strip()[:limit].strip()


def worst(states):
    seen = {s for s in states if isinstance(s, str)}
    for state in _ORDER:
        if state in seen:
            return state
    return None


def _state(value, allowed):
    return value if isinstance(value, str) and value in allowed else None


def _seconds(value):
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    return float(value) if ok and math.isfinite(value) else None


def _feed(raw):
    out = {"state": _state(raw.get("state"), FEED_STATES)}
    heard = _seconds(raw.get("heard"))
    if heard is not None:
        out["heard"] = heard
    for key in ("started", "updated", "incident"):
        text = clean_text(raw.get(key), ID_MAX)
        if text:
            out[key] = text
    for key in ("text", "trouble"):
        text = clean_text(raw.get(key))
        if text:
            out[key] = text
    comps = raw.get("components")
    if isinstance(comps, dict):
        kept = {}
        for name, state in list(comps.items())[:_COMPONENTS_MAX]:
            name = clean_text(name)
            if name:
                kept[name] = _state(state, FEED_STATES)
        out["components"] = kept
    last = _state(raw.get("last"), ("degraded", "down"))
    if out["state"] is None and last:
        out["last"] = last
        at = _seconds(raw.get("last_at"))
        if at is not None:
            out["last_at"] = at
    missing = raw.get("missing")
    if isinstance(missing, list):
        out["missing"] = [n for n in (clean_text(m) for m in missing[:_COMPONENTS_MAX]) if n]
    return out


def _probe(raw):
    out = {"state": _state(raw.get("state"), PROBE_STATES)}
    ms = raw.get("ms")
    if isinstance(ms, int) and not isinstance(ms, bool) and ms >= 0:
        out["ms"] = ms
    heard = _seconds(raw.get("heard"))
    if heard is not None:
        out["heard"] = heard
    why = clean_text(raw.get("why"))
    if why:
        out["why"] = why
    return out


def coerce(raw):
    out = {}
    if not isinstance(raw, dict):
        return out
    if isinstance(raw.get("feed"), dict):
        out["feed"] = _feed(raw["feed"])
    if isinstance(raw.get("probe"), dict):
        out["probe"] = _probe(raw["probe"])
    return out


def coerce_all(raw):
    if not isinstance(raw, dict):
        return {}
    return {clean_text(k, ID_MAX): coerce(v) for k, v in raw.items()
            if isinstance(v, dict) and clean_text(k, ID_MAX)}
