import hashlib
import os
import threading
import time
from urllib.parse import urlsplit, urlunsplit

import settings
from upstreams import catalog

FILE = "upstream-checks.json"

_memory = {}
_memory_lock = threading.Lock()


def path_of(path=None):
    return path or os.path.join(settings.DATA_DIR, FILE)


def _bare(url):
    parts = urlsplit(url)
    return urlunsplit((parts.scheme.lower(), parts.netloc, parts.path, "", ""))


def checkkey(uid, kind, url, host, port):
    asked = "\n".join((kind, url, host, str(port)))
    return f"u:{uid}:{hashlib.sha256(asked.encode('utf-8')).hexdigest()[:12]}"


def targets(data):
    import watch
    out = []
    for entry in catalog.polled(data):
        shape = catalog.probe_of(entry)
        if shape is None:
            continue
        kind, url, host, port = shape
        uid = entry["id"]
        if kind == "http":
            url = _bare(url)
            spec = watch.spec_of({})
            t = watch._make(checkkey(uid, kind, url, "", 0), uid, "upstream", "", "http", spec, url, "")
        else:
            spec = watch.spec_of({"check_host": host, "check_port": port})
            t = watch._make(checkkey(uid, kind, "", host, port), uid, "upstream", "", "tcp", spec, "", host)
        if t is not None:
            out.append(t)
    return out


def _num(value):
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    return float(value) if ok else None


def _at(store):
    return _num(store.get("at")) if isinstance(store, dict) else None


def keep(path, store):
    import watch
    if not isinstance(store, dict):
        return
    where = path_of(path)
    mine, theirs = _at(store), _at(watch.load(where))
    with _memory_lock:
        if mine is not None and (theirs is None or theirs < mine):
            _memory[where] = store
        else:
            _memory.pop(where, None)


def _newest(where):
    import watch
    on_disk = watch.load(where)
    with _memory_lock:
        held = _memory.get(where)
    if held is None:
        return on_disk
    mine, theirs = _at(held), _at(on_disk)
    return on_disk if theirs is not None and (mine is None or theirs > mine) else held


def _gone_quiet(entry, t, pace, now):
    import watch
    if not watch.gone_silent(entry, t, pace):
        return False
    asked, last = entry["asked"], _num(entry.get("heard"))
    return (asked - (entry["silent"] if last is None else last) > 2 * t.every * pace
            and now - asked <= watch.stale_after(t, pace))


def heard(data, now=None, path=None):
    import watch
    now = time.time() if now is None else now
    ts = targets(data)
    if not ts:
        return {}
    store = _newest(path_of(path))
    cap = watch.per_minute()
    pace = max(1.0, sum(60.0 / t.every for t in ts) / cap) if cap else 1.0
    out = {}
    for t in ts:
        said = watch.answer_for(store, t, now)
        entry = (store.get("checks") or {}).get(t.ckey) or {}
        out[t.key] = {"state": said["state"], "ms": said["ms"], "heard": _num(entry.get("heard")),
                      "why": said["error"] or ""}
        if _gone_quiet(entry, t, pace, now):
            out[t.key].update({"state": "down", "ms": None, "why": watch.NO_ANSWER})
    return out
