import re
from urllib.parse import urlencode

from upstreams.reading import ID_MAX, clean_text, worst

OVERVIEWS_URL = "https://graph.microsoft.com/v1.0/admin/serviceAnnouncement/healthOverviews"
ISSUES_URL = ("https://graph.microsoft.com/v1.0/admin/serviceAnnouncement/issues"
              "?$select=id,title,service,status,isResolved,startDateTime,lastModifiedDateTime")

_STATUS = {}
for _state, _words in (
        ("healthy", ("serviceOperational", "serviceRestored", "postIncidentReviewPublished",
                     "falsePositive", "resolved", "resolvedExternal", "mitigated",
                     "mitigatedExternal")),
        ("down", ("serviceInterruption",)),
        ("degraded", ("serviceDegradation", "investigating", "restoringService",
                      "verifyingService", "extendedRecovery", "investigationSuspended",
                      "confirmed", "reported"))):
    for _w in _words:
        _STATUS[_w.casefold()] = _state

_GUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I | re.ASCII)
_DNS = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)+", re.I | re.ASCII)
_UNREADABLE = {"state": None, "trouble": "the answer could not be read"}


def valid_tenant(value):
    return (isinstance(value, str) and len(value) <= 253
            and bool(_GUID.fullmatch(value) or _DNS.fullmatch(value)))


def token_request(tenant, client_id, secret):
    if not valid_tenant(tenant):
        raise ValueError("tenant is not a GUID or a DNS name")
    body = urlencode({"grant_type": "client_credentials", "client_id": client_id,
                      "client_secret": secret,
                      "scope": "https://graph.microsoft.com/.default"}).encode("ascii")
    return (f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", body,
            {"Content-Type": "application/x-www-form-urlencoded"})


def _key(name):
    return name.casefold() if isinstance(name, str) else ""


def _rows(answer):
    rows = answer.get("value") if isinstance(answer, dict) else None
    if not isinstance(rows, list):
        return None
    return [r for r in rows if isinstance(r, dict) and isinstance(r.get("service"), str)]


def _state_of(row):
    status = row.get("status")
    return _STATUS.get(status.casefold()) if isinstance(status, str) else None


def _watched(rows, components):
    wanted = {_key(c) for c in components if isinstance(c, str) and c.strip()}
    return [r for r in rows if not wanted or _key(r["service"]) in wanted], wanted


def unhealthy(overviews, components=()):
    rows = _rows(overviews)
    if rows is None:
        return False
    watched, _ = _watched(rows, components or ())
    return any(_state_of(r) in ("degraded", "down") for r in watched)


def _issue(issues, wanted):
    rows = _rows(issues) or []
    rows = [r for r in rows
            if r.get("isResolved") is not True and (not wanted or _key(r["service"]) in wanted)]
    if not rows:
        return {}
    row = max(rows, key=lambda r: str(r.get("startDateTime") or ""))
    out = {}
    for key, source in (("incident", "id"), ("started", "startDateTime"),
                        ("updated", "lastModifiedDateTime")):
        text = clean_text(row.get(source), ID_MAX)
        if text:
            out[key] = text
    text = clean_text(row.get("title"))
    if text:
        out["text"] = text
    return out


def parse(overviews, issues=None, components=()):
    rows = _rows(overviews)
    if rows is None:
        return dict(_UNREADABLE)
    charted = [c for c in (components or ()) if isinstance(c, str) and c.strip()]
    watched, wanted = _watched(rows, charted)
    out = {"state": worst(_state_of(r) for r in watched)}
    if charted:
        found = {}
        for name in charted:
            rows = [_state_of(r) for r in watched if _key(r["service"]) == _key(name)]
            if rows:
                found[name] = worst(rows)
        out["components"] = found
        out["missing"] = [n for n in charted if n not in found]
    out.update(_issue(issues, wanted))
    return out
