import logging
import os
import sqlite3
import threading
import time
from contextlib import contextmanager

import settings

log = logging.getLogger("atlas.live.watch_history")

DEFAULT_DAYS = 90
MIN_DAYS = 1
MAX_DAYS = 3650
PRUNE_EVERY_S = 3600

_SCHEMA = """
CREATE TABLE IF NOT EXISTS check_hours (
    ckey      TEXT    NOT NULL,
    hour      INTEGER NOT NULL,
    asks      INTEGER NOT NULL DEFAULT 0,
    healthy   INTEGER NOT NULL DEFAULT 0,
    degraded  INTEGER NOT NULL DEFAULT 0,
    down      INTEGER NOT NULL DEFAULT 0,
    unasked   INTEGER NOT NULL DEFAULT 0,
    ms_count  INTEGER NOT NULL DEFAULT 0,
    ms_sum    INTEGER NOT NULL DEFAULT 0,
    ms_min    INTEGER,
    ms_max    INTEGER,
    PRIMARY KEY (ckey, hour)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ix_check_hours_hour ON check_hours (hour);
"""

_UPSERT = """
INSERT INTO check_hours (
    ckey, hour, asks, healthy, degraded, down, unasked, ms_count, ms_sum, ms_min, ms_max
) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (ckey, hour) DO UPDATE SET
    asks     = asks + 1,
    healthy  = healthy + excluded.healthy,
    degraded = degraded + excluded.degraded,
    down     = down + excluded.down,
    unasked  = unasked + excluded.unasked,
    ms_count = ms_count + excluded.ms_count,
    ms_sum   = ms_sum + excluded.ms_sum,
    ms_min   = CASE
                   WHEN excluded.ms_min IS NULL THEN ms_min
                   WHEN ms_min IS NULL OR excluded.ms_min < ms_min THEN excluded.ms_min
                   ELSE ms_min
               END,
    ms_max   = CASE
                   WHEN excluded.ms_max IS NULL THEN ms_max
                   WHEN ms_max IS NULL OR excluded.ms_max > ms_max THEN excluded.ms_max
                   ELSE ms_max
               END
"""

_READY = set()
_READY_LOCK = threading.Lock()
_last_prune = {}
_write_failed_logged = False


def _reset_for_tests():
    global _write_failed_logged
    with _READY_LOCK:
        _READY.clear()
    _last_prune.clear()
    _write_failed_logged = False


def path_of(path=None):
    if path:
        return path
    return settings.checks_history_path()


def keep_days():
    days = settings.env_int("ATLAS_CHECKS_HISTORY_DAYS", DEFAULT_DAYS, MIN_DAYS)
    return min(days, MAX_DAYS)


def hour_floor(ts):
    t = int(ts)
    return t - (t % 3600)


def connect(path=None):
    where = path_of(path)
    existed = os.path.exists(where) and os.path.getsize(where) > 0
    conn = sqlite3.connect(where, timeout=10)
    conn.row_factory = sqlite3.Row
    with _READY_LOCK:
        if where not in _READY or not os.path.exists(where) or not os.path.getsize(where):
            conn.executescript(_SCHEMA)
            conn.commit()
            _READY.add(where)
    if not existed:
        try:
            os.chmod(where, 0o600)
        except OSError:
            pass
    return conn


@contextmanager
def _db(path=None):
    conn = connect(path)
    try:
        yield conn
    finally:
        conn.close()


def record(samples, now=None, path=None):
    global _write_failed_logged
    if not samples:
        return True
    ts = time.time() if now is None else float(now)
    bucket = hour_floor(ts)
    where = path_of(path)

    rows = []
    for ckey, state, ms in samples:
        if not isinstance(ckey, str) or not ckey:
            continue
        h = 1 if state == "healthy" else 0
        deg = 1 if state == "degraded" else 0
        dn = 1 if state == "down" else 0
        un = 0 if (h or deg or dn) else 1
        has_ms = isinstance(ms, (int, float)) and not isinstance(ms, bool) and ms >= 0
        ms_i = int(round(ms)) if has_ms else None
        rows.append((ckey, bucket, h, deg, dn, un, 1 if has_ms else 0, ms_i or 0, ms_i, ms_i))
    if not rows:
        return True

    try:
        with _db(where) as conn:
            conn.executemany(_UPSERT, rows)
            last = _last_prune.get(where)
            if last is None or abs(ts - last) >= PRUNE_EVERY_S:
                cutoff = bucket - keep_days() * 86400
                conn.execute("DELETE FROM check_hours WHERE hour < ?", (cutoff,))
                _last_prune[where] = ts
            conn.commit()
        _write_failed_logged = False
        return True
    except (sqlite3.Error, OSError) as e:
        if not _write_failed_logged:
            _write_failed_logged = True
            log.warning("watch_history: could not record check history at %s (%s)",
                        where, type(e).__name__)
        return False


def _row_dict(row):
    mc = int(row["ms_count"] or 0)
    return {
        "at": int(row["hour"]),
        "asks": int(row["asks"] or 0),
        "asked": int((row["healthy"] or 0) + (row["degraded"] or 0) + (row["down"] or 0)),
        "healthy": int(row["healthy"] or 0),
        "degraded": int(row["degraded"] or 0),
        "down": int(row["down"] or 0),
        "unasked": int(row["unasked"] or 0),
        "ms_min": row["ms_min"],
        "ms_mean": round(row["ms_sum"] / mc, 1) if mc > 0 else None,
        "ms_max": row["ms_max"],
    }


def read_hours(ckey, start_hour, end_hour, path=None):
    where = path_of(path)
    if not os.path.exists(where) or not os.path.getsize(where):
        return []
    try:
        with _db(where) as conn:
            cur = conn.execute(
                "SELECT hour, asks, healthy, degraded, down, unasked, ms_count, ms_sum, ms_min, ms_max "
                "FROM check_hours WHERE ckey = ? AND hour >= ? AND hour <= ? ORDER BY hour ASC",
                (ckey, int(start_hour), int(end_hour)),
            )
            return [_row_dict(r) for r in cur.fetchall()]
    except (sqlite3.Error, OSError) as e:
        log.debug("watch_history: could not read %s (%s)", where, type(e).__name__)
        return []


WINDOWS = (("24h", 1), ("7d", 7), ("30d", 30), ("90d", 90))
ALLOWED_DAYS = (1, 7, 30, 90)


def _uptime_pct(rows, since_hour):
    up = answered = 0
    for r in rows:
        if r["at"] < since_hour:
            continue
        ans = r["healthy"] + r["degraded"] + r["down"]
        if ans > 0:
            answered += ans
            up += r["healthy"] + r["degraded"]
    return round(100.0 * up / answered, 2) if answered > 0 else None


def summarize(ckey, days=30, now=None, path=None):
    ts = time.time() if now is None else float(now)
    end_h = hour_floor(ts)
    start_90 = end_h - (90 * 24 - 1) * 3600
    rows = read_hours(ckey, start_90, end_h, path=path)
    uptime = {
        label: _uptime_pct(rows, end_h - (span * 24 - 1) * 3600)
        for label, span in WINDOWS
    }
    win_start = end_h - (int(days) * 24 - 1) * 3600
    hours = [r for r in rows if r["at"] >= win_start]
    return {"uptime": uptime, "hours": hours}


def uptime_summary(ckeys_by_days, now=None, path=None):
    where = path_of(path)
    if not os.path.exists(where) or not os.path.getsize(where):
        return None
    ts = time.time() if now is None else float(now)
    end_h = hour_floor(ts)
    out = {}
    queries = []
    for days, raw_keys in (ckeys_by_days or {}).items():
        if days not in ALLOWED_DAYS:
            continue
        keys = sorted({k for k in raw_keys if isinstance(k, str) and k})
        if not keys:
            continue
        for k in keys:
            out[(days, k)] = {"uptime": None, "answered": 0, "hours": 0}
        queries.append((days, keys))
    if not queries:
        return out
    try:
        with _db(where) as conn:
            for days, keys in queries:
                start_h = end_h - (int(days) * 24 - 1) * 3600
                marks = ",".join("?" for _ in keys)
                cur = conn.execute(
                    f"SELECT ckey, "
                    f"SUM(healthy) + SUM(degraded) AS up, "
                    f"SUM(healthy) + SUM(degraded) + SUM(down) AS answered, "
                    f"SUM(CASE WHEN healthy + degraded + down > 0 THEN 1 ELSE 0 END) AS hours "
                    f"FROM check_hours "
                    f"WHERE ckey IN ({marks}) AND hour >= ? AND hour <= ? "
                    f"GROUP BY ckey",
                    (*keys, start_h, end_h),
                )
                for row in cur.fetchall():
                    ans = int(row["answered"] or 0)
                    up = int(row["up"] or 0)
                    hrs = int(row["hours"] or 0)
                    pct = round(100.0 * up / ans, 2) if ans > 0 else None
                    out[(days, row["ckey"])] = {"uptime": pct, "answered": ans, "hours": hrs}
        return out
    except (sqlite3.Error, OSError) as e:
        log.debug("watch_history: could not summarize %s (%s)", where, type(e).__name__)
        return None


def window_totals(ckeys, days, now=None, path=None):
    where = path_of(path)
    if not os.path.exists(where) or not os.path.getsize(where):
        return None
    if days not in ALLOWED_DAYS:
        return {}
    keys = sorted({k for k in ckeys if isinstance(k, str) and k})
    if not keys:
        return {}
    ts = time.time() if now is None else float(now)
    end_h = hour_floor(ts)
    start_h = end_h - (int(days) * 24 - 1) * 3600
    out = {}
    try:
        with _db(where) as conn:
            for i in range(0, len(keys), 400):
                part = keys[i:i + 400]
                marks = ",".join("?" for _ in part)
                cur = conn.execute(
                    "SELECT ckey, SUM(healthy) AS healthy, SUM(degraded) AS degraded, "
                    "SUM(down) AS down, SUM(unasked) AS unasked, SUM(ms_count) AS ms_count, "
                    "SUM(ms_sum) AS ms_sum, MAX(ms_max) AS ms_max, "
                    "SUM(CASE WHEN healthy + degraded + down > 0 THEN 1 ELSE 0 END) AS hours, "
                    "MIN(CASE WHEN healthy + degraded + down > 0 THEN hour END) AS first "
                    f"FROM check_hours WHERE ckey IN ({marks}) AND hour >= ? AND hour <= ? "
                    "GROUP BY ckey",
                    (*part, start_h, end_h))
                for row in cur.fetchall():
                    out[row["ckey"]] = {k: (int(row[k]) if row[k] is not None else None)
                                        for k in ("healthy", "degraded", "down", "unasked",
                                                  "ms_count", "ms_sum", "ms_max", "hours", "first")}
        return out
    except (sqlite3.Error, OSError) as e:
        log.debug("watch_history: could not total %s (%s)", where, type(e).__name__)
        return None
