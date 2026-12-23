import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

from upstreams import catalog, reading, store, verdict

FEED_KEYS = ("state", "incident", "text", "updated", "components", "missing", "trouble",
             "last", "last_at")
_VENDOR_TIMED = ("theirs", "planned")
_SPEAKERS = ("upstream", "static", "demo")


_BAD_TIME = (ValueError, OverflowError, OSError)


def _iso(epoch):
    try:
        return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except _BAD_TIME:
        return None


def _parsed(text):
    if not isinstance(text, str) or not text:
        return None
    try:
        when = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        return when.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except _BAD_TIME:
        return None


def _asks(entry):
    shape = catalog.probe_of(entry)
    if shape is None:
        return None
    kind, url, host, _port = shape
    return (urlsplit(url).hostname if kind == "http" else host) or None


def _feed_half(half):
    if half is None:
        return None
    return {"state": half.get("state"), "incident": half.get("incident"),
            "text": half.get("text"), "updated": _parsed(half.get("updated")),
            "components": dict(half.get("components") or {}),
            "missing": list(half.get("missing") or []), "trouble": half.get("trouble"),
            "last": half.get("last"),
            "last_at": _iso(half["last_at"]) if "last_at" in half else None}


def _probe_half(half, entry):
    if half is None:
        return None
    return {"state": half.get("state"), "ms": half.get("ms"), "why": half.get("why") or "",
            "asks": _asks(entry)}


def _counts(relied):
    relied = relied if isinstance(relied, dict) else {}
    return {"sites": list(relied.get("sites") or []),
            "by_site": {site: len(hosts) for site, hosts in (relied.get("by_site") or {}).items()},
            "places": len(relied.get("places") or [])}


def _text(value, fallback):
    return value.strip() if isinstance(value, str) and value.strip() else fallback


def apply_to(data, feed, now=None, path=None):
    entries = catalog.charted(data) if isinstance(data, dict) else []
    if not entries:
        feed["upstreams"] = {}
        return feed
    now = time.time() if now is None else now
    given = reading.coerce_all(feed.get("upstreams"))
    readings = {e["id"]: given[e["id"]] for e in entries if e["id"] in given}
    relay = (feed.get("sources") or {}).get("relay")
    relay = relay if relay in ("ok", "silent") else None
    all_fail = verdict.all_checks_fail(list(readings.values()))
    relies = catalog.relies(data)
    said = None
    out = {}
    for entry in entries:
        uid = entry["id"]
        got = readings.get(uid)
        judged = verdict.judge(got, relay, all_fail)
        state = judged["state"]
        halves = got or {}
        since = None
        if state not in (None, "unknown"):
            if judged["verdict"] in _VENDOR_TIMED:
                since = _parsed((halves.get("feed") or {}).get("started"))
            if since is None:
                if said is None:
                    said = store.load(path)["said"]
                since = _iso(store.since(said, uid, state, now)) or _iso(now)
        out[uid] = {
            "name": _text(entry.get("name"), uid), "kind": _text(entry.get("kind"), ""),
            "state": state, "since": since,
            "verdict": judged["verdict"], "said_by": judged["said_by"],
            "watched": judged["watched"], "feed_silent": judged["feed_silent"],
            "feed": _feed_half(halves.get("feed")),
            "probe": _probe_half(halves.get("probe"), entry),
            "relay": relay,
            "watching": catalog.components_of(entry),
            "relied_on_by": _counts(relies.get(uid)),
        }
    feed["upstreams"] = out
    return feed


def unwatched(data, feed, asking):
    sources = feed.get("sources") or {}
    if any(sources.get(name) == "silent" for name in _SPEAKERS):
        return []
    blocks = feed["upstreams"]
    return [e["id"] for e in catalog.charted(data)
            if not blocks[e["id"]]["watched"] and not (asking and e.get("poll") is True)]


def remember(feed, now=None, path=None):
    blocks = feed.get("upstreams") if isinstance(feed, dict) else None
    blocks = blocks if isinstance(blocks, dict) else {}
    dropped = feed.get("unwatched_upstreams") if blocks else None
    dropped = dropped if isinstance(dropped, list) else []
    states = {uid: block["state"] for uid, block in blocks.items()
              if isinstance(block, dict) and isinstance(block.get("state"), str)
              and block["state"] != "unknown"}
    if not states and not store.load(path)["said"]:
        return
    store.remember(states, time.time() if now is None else now, path=path,
                   keep=[uid for uid in blocks if uid not in states and uid not in dropped])


def for_viewer(blocks, data, groups, view=None):
    if not isinstance(blocks, dict) or not blocks or not isinstance(data, dict):
        return {}
    from redaction import redact, sees_everything
    if sees_everything(groups):
        return blocks
    view = redact(data, groups)[0] if view is None else view
    entries = catalog.by_id(view)
    relies = catalog.relies(view)
    out = {}
    for uid, block in blocks.items():
        if uid not in entries or not isinstance(block, dict):
            continue
        feed, probe = block.get("feed"), block.get("probe")
        out[uid] = {
            "name": _text(entries[uid].get("name"), uid),
            **{k: block.get(k) for k in ("kind", "state", "since", "verdict", "said_by",
                                         "watched", "feed_silent", "relay", "watching")},
            "feed": ({k: feed.get(k) for k in FEED_KEYS if k != "trouble"}
                     if isinstance(feed, dict) else None),
            "probe": ({k: probe.get(k) for k in ("state", "ms", "why")}
                      if isinstance(probe, dict) else None),
            "relied_on_by": _counts(relies[uid]),
        }
    return out
