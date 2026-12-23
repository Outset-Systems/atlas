import json
import logging
import math
import os
import threading

import settings
from upstreams import catalog

log = logging.getLogger("atlas.live.upstreams")

FILE = "upstreams.json"
VERSION = 1
EVERY = 180
BACKOFF_MAX = 1800
SERVE_FOR = 900
M365 = "m365-graph"

_memory = {}
_memory_lock = threading.Lock()


def path_of(path=None):
    return path or os.path.join(settings.DATA_DIR, FILE)


def _num(value):
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    return float(value) if ok and math.isfinite(value) else None


def empty():
    return {"v": VERSION, "at": None, "feeds": {}, "said": {}, "last": {}}


def _shape(raw):
    if not isinstance(raw, dict) or raw.get("v") != VERSION:
        return empty()
    feeds = raw.get("feeds") if isinstance(raw.get("feeds"), dict) else {}
    said = raw.get("said") if isinstance(raw.get("said"), dict) else {}
    out = empty()
    out["at"] = _num(raw.get("at"))
    out["feeds"] = {k: dict(v) for k, v in feeds.items() if isinstance(k, str) and isinstance(v, dict)}
    for uid, row in said.items():
        if isinstance(uid, str) and isinstance(row, dict) and isinstance(row.get("state"), str) \
                and _num(row.get("since")) is not None:
            out["said"][uid] = {"state": row["state"], "since": _num(row["since"])}
    last = raw.get("last") if isinstance(raw.get("last"), dict) else {}
    for uid, row in last.items():
        if isinstance(uid, str) and isinstance(row, dict) and isinstance(row.get("state"), str) \
                and _num(row.get("at")) is not None:
            out["last"][uid] = {"state": row["state"], "at": _num(row["at"])}
    return out


def load(path=None):
    where = path_of(path)
    with _memory_lock:
        held = _memory.get(where)
    if held is not None:
        return _shape(json.loads(json.dumps(held)))
    return _from_file(where)


def _newest(where):
    with _memory_lock:
        held = _memory.get(where)
    on_disk = _from_file(where)
    if held is None:
        return on_disk
    held = _shape(json.loads(json.dumps(held)))
    mine, theirs = held["at"], on_disk["at"]
    return on_disk if theirs is not None and (mine is None or theirs > mine) else held


def _from_file(where):
    try:
        with open(where, encoding="utf-8") as fh:
            return _shape(json.load(fh))
    except (OSError, ValueError):
        return empty()


def hold(path, kept):
    with _memory_lock:
        _memory[path_of(path)] = kept


def release(path):
    with _memory_lock:
        _memory.pop(path_of(path), None)


def feed_key(entry):
    if isinstance(entry, dict) and entry.get("feed") == M365:
        return M365
    page = catalog.page_of(entry)
    return "page:" + page.lower() if page else ""


def due(rec, now):
    nxt = _num(rec.get("next")) if isinstance(rec, dict) else None
    return nxt is None or now >= nxt or nxt - now > BACKOFF_MAX


def due_now(rec):
    return {k: v for k, v in rec.items() if k not in ("next", "fails", "trouble")}


def _fails(rec):
    fails = rec.get("fails") if isinstance(rec, dict) else None
    return fails if isinstance(fails, int) and not isinstance(fails, bool) and fails > 0 else 0


def heard(rec, answer, now):
    out = {k: v for k, v in (rec or {}).items() if k != "trouble"}
    out.update({"answer": answer, "heard": now, "asked": now, "fails": 0, "next": now + EVERY})
    return out


def failed(rec, trouble, now):
    fails = _fails(rec) + 1
    out = dict(rec or {})
    out.update({"fails": fails, "trouble": trouble, "asked": now,
                "next": now + min(EVERY * 2 ** min(fails, 16), BACKOFF_MAX)})
    return out


def fresh(rec, now):
    if not isinstance(rec, dict) or "answer" not in rec:
        return False
    at = _num(rec.get("heard"))
    return at is not None and 0 <= now - at <= SERVE_FOR


def since(said, uid, state, now):
    row = said.get(uid) if isinstance(said, dict) else None
    if isinstance(row, dict) and row.get("state") == state and _num(row.get("since")) is not None:
        return _num(row["since"])
    return now


def _said(kept, states, now, keep):
    old = kept.get("said") or {}
    out = {uid: old[uid] for uid in keep if uid in old}
    out.update({uid: {"state": state, "since": since(old, uid, state, now)}
                for uid, state in (states or {}).items()
                if isinstance(uid, str) and isinstance(state, str)})
    return out


def remember(states, now, path=None, keep=()):
    import filelock
    where = path_of(path)
    try:
        with filelock.writing_now(where) as save:
            kept = _newest(where)
            said = _said(kept, states, now, keep)
            if said == kept["said"]:
                return
            kept["said"] = said
            try:
                save(kept)
                release(where)
            except (OSError, ValueError) as e:
                log.debug("upstreams: what was said could not be stored (%s)", type(e).__name__)
                hold(where, kept)
    except filelock.LockTimeout:
        return
    except OSError as e:
        log.debug("upstreams: no shared store here (%s)", type(e).__name__)
        kept = load(where)
        kept["said"] = _said(kept, states, now, keep)
        hold(where, kept)
