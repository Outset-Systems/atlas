import logging
import os
import re
import sqlite3
import threading
import time
from contextlib import contextmanager

import settings
from jsonio import epoch_of, iso_utc

log = logging.getLogger("atlas.live.threats")

MAX_REASON = 2000

RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}

_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY,
    hostname TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL,
    os_name TEXT,
    ecosystem TEXT,
    reported_at TEXT NOT NULL,
    packages INTEGER NOT NULL DEFAULT 0,
    inventory TEXT,
    queried_at TEXT,
    osv_ids TEXT,
    matched_at TEXT,
    unfixed INTEGER NOT NULL DEFAULT 0,
    unread TEXT,
    routine INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS findings (
    id INTEGER PRIMARY KEY,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    vuln_id TEXT NOT NULL,
    package TEXT NOT NULL,
    installed TEXT,
    fixed TEXT,
    severity TEXT,
    cvss REAL,
    title TEXT,
    advisory TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    closed_at TEXT,
    UNIQUE (host_id, vuln_id, package)
);
CREATE TABLE IF NOT EXISTS vulns (
    id TEXT PRIMARY KEY,
    modified TEXT,
    body TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kev (
    cve TEXT PRIMARY KEY,
    date_added TEXT,
    name TEXT,
    due TEXT
);
CREATE TABLE IF NOT EXISTS acceptances (
    id INTEGER PRIMARY KEY,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    vuln_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    actor TEXT,
    UNIQUE (host_id, vuln_id)
);
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
);
"""


class Refused(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def enabled():
    return settings.env_flag("ATLAS_THREATS", strict=True)


def path():
    return settings.threats_path()


_READY = set()
_READY_LOCK = threading.Lock()


def connect():
    p = path()
    conn = sqlite3.connect(p, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    with _READY_LOCK:
        if p not in _READY or not os.path.exists(p) or not os.path.getsize(p):
            conn.executescript(_SCHEMA)
            cols = {r[1] for r in conn.execute("PRAGMA table_info(hosts)")}
            if "unread" not in cols:
                conn.execute("ALTER TABLE hosts ADD COLUMN unread TEXT")
            if "token_id" not in cols:
                conn.execute("ALTER TABLE hosts ADD COLUMN token_id TEXT")
            conn.commit()
            _READY.add(p)
    return conn


@contextmanager
def _db():
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def _meta(conn, key, default=None):
    row = conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def _set_meta(conn, key, value):
    conn.execute("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                 (key, value))


def _older_than(stamp, hours, now):
    e = epoch_of(stamp)
    return e is None or now - e > hours * 3600


def _day(stamp):
    return str(stamp or "")[:10]


def _today(now):
    return iso_utc(now)[:10]


def _apply(conn, host_id, items, stamp, missing=()):
    rows = {(r["vuln_id"], r["package"]): r for r in
            conn.execute("SELECT * FROM findings WHERE host_id=?", (host_id,))}
    for key, f in items.items():
        was = rows.get(key)
        if was is None:
            conn.execute("INSERT INTO findings(host_id, vuln_id, package, installed, fixed, severity, cvss, title, "
                         "advisory, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                         (host_id, key[0], key[1], f["installed"], f["fixed"], f["severity"], f["cvss"],
                          f["title"], f["advisory"], stamp, stamp))
        else:
            reopen = was["closed_at"] is not None
            conn.execute("UPDATE findings SET installed=?, fixed=?, severity=?, cvss=?, title=?, advisory=?, "
                         "last_seen=?, closed_at=NULL, first_seen=? WHERE id=?",
                         (f["installed"], f["fixed"], f["severity"], f["cvss"], f["title"], f["advisory"],
                          stamp, stamp if reopen else was["first_seen"], was["id"]))
    for key, was in rows.items():
        if key not in items and was["closed_at"] is None and was["advisory"] not in missing:
            conn.execute("UPDATE findings SET closed_at=? WHERE id=?", (stamp, was["id"]))


def accept(host_id, vuln_id, reason, expires_at, actor, now=None):
    now = now or time.time()
    reason = str(reason or "").strip()
    if not reason:
        raise Refused("a reason is required: an acceptance is a record of a decision", 422)
    if len(reason) > MAX_REASON:
        raise Refused(f"keep the reason under {MAX_REASON} characters", 422)
    if expires_at in ("", None):
        expires_at = None
    elif not (isinstance(expires_at, str) and _DAY.match(expires_at)):
        raise Refused("until is a day, YYYY-MM-DD, or nothing for good", 422)
    elif expires_at <= _today(now):
        raise Refused("until must be a day after today", 422)
    with _db() as conn:
        if not conn.execute("SELECT 1 FROM findings WHERE host_id=? AND vuln_id=? AND closed_at IS NULL",
                            (host_id, str(vuln_id or ""))).fetchone():
            raise Refused("that machine has no such open finding", 404)
        conn.execute("DELETE FROM acceptances WHERE host_id=? AND vuln_id=? AND expires_at IS NOT NULL "
                     "AND expires_at <= ?", (host_id, vuln_id, _today(now)))
        try:
            aid = conn.execute("INSERT INTO acceptances(host_id, vuln_id, reason, created_at, expires_at, actor) "
                               "VALUES(?,?,?,?,?,?)",
                               (host_id, vuln_id, reason, iso_utc(now), expires_at, actor)).lastrowid
        except sqlite3.IntegrityError:
            raise Refused("that finding is already accepted on that machine", 409) from None
        conn.commit()
    log.info("threats: %s accepted %s on host %s until %s", actor, vuln_id, host_id, expires_at or "for good")
    return {"id": aid}


def unaccept(acc_id, actor):
    with _db() as conn:
        n = conn.execute("DELETE FROM acceptances WHERE id=?", (acc_id,)).rowcount
        conn.commit()
    if not n:
        raise Refused("no such acceptance", 404)
    log.info("threats: %s withdrew acceptance %s", actor, acc_id)


_TABLES = ("acceptances", "findings", "hosts", "vulns", "kev", "meta")


def forget_all(actor):
    if not os.path.exists(path()):
        return {"hosts": 0, "findings": 0, "acceptances": 0}
    with _db() as conn:
        said = {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
                for t in ("hosts", "findings", "acceptances")}
        for t in _TABLES:
            conn.execute(f"DELETE FROM {t}")
        conn.commit()
        conn.execute("VACUUM")
    log.warning("threats: %s forgot everything (%d machines, %d findings, %d acceptances)",
                actor, said["hosts"], said["findings"], said["acceptances"])
    return said


def forget(host_id, actor):
    with _db() as conn:
        n = conn.execute("DELETE FROM hosts WHERE id=?", (host_id,)).rowcount
        conn.commit()
    if not n:
        raise Refused("no such machine", 404)
    log.info("threats: %s forgot host %s", actor, host_id)
