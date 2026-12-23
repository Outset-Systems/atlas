import logging
import time

import settings
from filelock import LockTimeout
from jsonstore import JsonStore

log = logging.getLogger("atlas.live.workers")

WRITE_EVERY = 15


def _annalist():
    import annalist
    return annalist.interval()


def _watch():
    import integrations
    import watch
    return watch.poll_every() if "checks" in integrations.enabled_sources() else 0


def _threats():
    import threats
    return threats.interval() if threats.enabled() else 0


def _accounts_seen():
    import accounts_seen as seen
    on = (seen.interval() and seen.enabled()) or (seen.directory_interval() and seen.directory_enabled())
    return seen.LOOK_EVERY if on else 0


def _looks():
    import scheduled_looks
    return scheduled_looks.WAKE_EVERY_S if (scheduled_looks.allowed() and scheduled_looks.enabled_connectors()) else 0


def _upstreams():
    import integrations
    from upstreams import poller
    return poller.POLL if "upstream" in integrations.enabled_sources() else 0


WORKERS = {"annalist": _annalist, "watch": _watch, "threats": _threats,
           "accounts_seen": _accounts_seen, "looks": _looks, "upstreams": _upstreams}


def stale_after(every):
    return max(3 * every, every + 300)


def path():
    return settings.WORKERS_PATH


def _shape(raw):
    def when(value):
        return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None
    out = {}
    for name in WORKERS:
        row = raw.get(name) if isinstance(raw, dict) else None
        row = row if isinstance(row, dict) else {}
        out[name] = {"started": when(row.get("started")), "finished": when(row.get("finished"))}
    return out


_STORE = JsonStore(path, _shape)
_wrote = {}


def _stamp(name, what, now, every=0):
    now = time.time() if now is None else now
    if name not in WORKERS or (every and 0 <= now - _wrote.get((name, what), float("-inf")) < every):
        return
    try:
        with _STORE.locked():
            kept = _STORE.load()
            kept[name][what] = now
            _STORE.save({k: {a: b for a, b in row.items() if b is not None}
                         for k, row in kept.items() if any(v is not None for v in row.values())})
        _wrote[(name, what)] = now
    except (OSError, LockTimeout, ValueError) as e:
        log.debug("workers: could not keep when %s %s (%s)", name, what, type(e).__name__)
    except Exception as e:
        log.warning("workers: could not keep when %s %s: %s", name, what, type(e).__name__)


def started(name, now=None):
    _stamp(name, "started", now)


def finished(name, now=None):
    _stamp(name, "finished", now, WRITE_EVERY)


def _kept():
    try:
        return _STORE.load()
    except Exception as e:
        log.debug("workers: the file could not be read (%s)", type(e).__name__)
        return _shape(None)


def _every(name):
    try:
        return int(WORKERS[name]() or 0)
    except Exception:
        return 0


def last_finished():
    return {name: row["finished"] for name, row in _kept().items()
            if row["finished"] is not None and _every(name)}


def report(now):
    kept, out = _kept(), {}
    for name in WORKERS:
        every = _every(name)
        row = kept[name]
        last = max((v for v in row.values() if v is not None), default=None)
        on = every > 0
        out[name] = {
            "age": max(0, int(now - row["finished"])) if on and row["finished"] is not None else None,
            "stale": bool(on and last is not None and now - last > stale_after(every)),
        }
    return out
