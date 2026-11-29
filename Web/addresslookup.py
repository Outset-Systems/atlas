import json
import logging
import math
import time
import urllib.parse
import urllib.request

import dataset as ds
import settings
import validation
import worldsurvey

log = logging.getLogger("atlas.data.addresslookup")

TIMEOUT_S = 6
MAX_BYTES = 256 * 1024
MAX_PER_SAVE = 5
SPACING_S = 1.0

_OPENER = urllib.request.build_opener(worldsurvey._NoRedirect)


def service():
    url = settings.ADDRESS_LOOKUP
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return ""
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        return ""
    return url


def lookup(address):
    url = service()
    q = " ".join(str(address or "").split())
    if not url or not (2 <= len(q) <= 200):
        return None
    full = url + ("&" if urllib.parse.urlsplit(url).query else "?") + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": 1})
    req = urllib.request.Request(full, headers={
        "User-Agent": worldsurvey.USER_AGENT, "Accept": "application/json"})
    try:
        with _OPENER.open(req, timeout=TIMEOUT_S) as resp:
            blob = resp.read(MAX_BYTES + 1)
        if len(blob) > MAX_BYTES:
            raise ValueError("the answer was too large")
        rows = json.loads(blob.decode("utf-8"))
        if not isinstance(rows, list) or not rows:
            return None
        lat, lon = float(rows[0]["lat"]), float(rows[0]["lon"])
    except Exception as e:
        log.warning("address lookup: no usable answer: %s: %s", e.__class__.__name__,
                    str(e).replace(q, "(the address)")[:200])
        return None
    if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return round(lat, 6), round(lon, 6)


def _blank(value):
    return value is None or value == ""


def _wanting(site):
    return (isinstance(site, dict) and site.get("level") == "site"
            and isinstance(site.get("address"), str) and site["address"].strip()
            and _blank(site.get("lat")) and _blank(site.get("lon")))


def _sites(data):
    rows = data.get("premises") if isinstance(data, dict) else None
    return {p["id"]: p for p in rows if isinstance(p, dict) and isinstance(p.get("id"), str)} \
        if isinstance(rows, list) else {}


def fill(before, stamp, ops, expect):
    if not service() or not isinstance(ops, list) or not any(
            isinstance(op, dict) and op.get("section") == "premises"
            and op.get("op") in ("insert", "upsert") for op in ops):
        return [], []
    if expect and expect != stamp:
        return [], []
    try:
        after, _ = ds.apply_ops(before, ops)
        problems = validation.validate(after, strict=True)
        if problems and ds._introduced(before, after, problems)[0]:
            return [], []
    except Exception:
        return [], []
    was = {(p.get("address") or "").strip() for p in _sites(before).values() if _wanting(p)}
    want = [p for p in _sites(after).values() if _wanting(p) and p["address"].strip() not in was]
    extra, looked = [], []
    for i, site in enumerate(want[:MAX_PER_SAVE]):
        if i:
            time.sleep(SPACING_S)
        got = lookup(site["address"])
        note = {"id": site["id"], "name": site.get("name") or site["id"], "found": bool(got)}
        if got:
            note["lat"], note["lon"] = got
            extra.append({"op": "upsert", "section": "premises", "id": site["id"],
                          "body": {"lat": got[0], "lon": got[1]}})
        looked.append(note)
    for site in want[MAX_PER_SAVE:]:
        looked.append({"id": site["id"], "name": site.get("name") or site["id"], "found": False,
                       "skipped": True})
    return extra, looked
