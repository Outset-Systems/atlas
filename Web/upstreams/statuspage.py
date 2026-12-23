from upstreams.reading import ID_MAX, clean_text, worst

_INDICATOR = {"none": "healthy", "minor": "degraded", "major": "down",
              "critical": "down", "maintenance": "maintenance"}
_COMPONENT = {"operational": "healthy", "degraded_performance": "degraded",
              "partial_outage": "degraded", "major_outage": "down",
              "under_maintenance": "maintenance"}
_OVER = ("resolved", "postmortem")
_UNREADABLE = {"state": None, "trouble": "the answer could not be read"}


def _list(value):
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _state_of(table, value):
    return table.get(value) if isinstance(value, str) else None


def _key(name):
    return name.casefold() if isinstance(name, str) else ""


def _names(row):
    return {_key(c.get("name")) for c in _list(row.get("components"))}


def _touches(row, wanted):
    return not wanted or bool(_names(row) & wanted)


def _told(row, started):
    out = {}
    for key, value in (("incident", row.get("id")), ("started", started), ("updated", row.get("updated_at"))):
        text = clean_text(value, ID_MAX)
        if text:
            out[key] = text
    text = clean_text(row.get("name"))
    if text:
        out["text"] = text
    return out


def _incident(summary, wanted):
    rows = [i for i in _list(summary.get("incidents"))
            if i.get("status") not in _OVER and _touches(i, wanted)]
    if not rows:
        return {}
    row = max(rows, key=lambda i: str(i.get("created_at") or ""))
    return _told(row, row.get("started_at"))


def _under_way(summary, wanted):
    return [m for m in _list(summary.get("scheduled_maintenances"))
            if m.get("status") == "in_progress" and _touches(m, wanted)]


def _maintenance(summary, wanted):
    def began(row):
        return row.get("started_at") or row.get("scheduled_for")
    rows = _under_way(summary, wanted)
    row = max(rows, key=lambda m: str(began(m) or ""), default=None)
    return _told(row, began(row)) if row else {}


def parse(summary, components=()):
    if not isinstance(summary, dict):
        return dict(_UNREADABLE)
    charted = [c for c in (components or ()) if isinstance(c, str) and c.strip()]
    wanted = {_key(c) for c in charted}
    out = {}
    if charted:
        if not isinstance(summary.get("components"), list):
            return dict(_UNREADABLE)
        page = {}
        for row in _list(summary["components"]):
            page.setdefault(_key(row.get("name")), []).append(_state_of(_COMPONENT, row.get("status")))
        found = {name: worst(page[_key(name)]) for name in charted if _key(name) in page}
        out["components"] = found
        out["missing"] = [n for n in charted if n not in found]
        state = worst(found.values())
    else:
        status = summary.get("status")
        if not isinstance(status, dict):
            return dict(_UNREADABLE)
        state = _state_of(_INDICATOR, status.get("indicator"))
    if wanted and state is not None and _under_way(summary, wanted):
        state = worst([state, "maintenance"])
    out["state"] = state
    out.update((_maintenance if state == "maintenance" else _incident)(summary, wanted))
    return out
