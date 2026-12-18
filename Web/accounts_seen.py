import datetime as dt
import logging
import os
import sqlite3
import threading
import time
from contextlib import contextmanager

import integrations
import settings
from filelock import LockTimeout, exclusive
from importers import directory, windows, winrm
from importers.hyperv_client import Unanswered
from importers.wire import Refused
from jsonio import iso_utc

log = logging.getLogger("atlas.live.accounts_seen")

LOOK_EVERY = 600
RETRY_AFTER = 3600

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS hosts (
    host TEXT PRIMARY KEY,              -- the name Atlas asked for: what the certificate proved
    said TEXT NOT NULL DEFAULT '',      -- the name the host gave itself
    read_at TEXT,                       -- the last good read
    tried_at TEXT,                      -- the last try, good or not
    why TEXT NOT NULL DEFAULT ''        -- why the last try failed; '' after a good one
);
CREATE TABLE IF NOT EXISTS users (
    host TEXT NOT NULL,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    password_required INTEGER NOT NULL,
    password_expires INTEGER NOT NULL,
    last_logon_days INTEGER NOT NULL,   -- -1 = never, as of last_seen
    password_age_days INTEGER NOT NULL, -- -1 = never set, as of last_seen
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    gone_at TEXT,                       -- set when a good read no longer has it
    PRIMARY KEY (host, name)
);
CREATE TABLE IF NOT EXISTS groups_read (
    host TEXT NOT NULL,
    grp TEXT NOT NULL,
    read INTEGER NOT NULL,              -- 0: the host could not list it this time
    at TEXT NOT NULL,
    PRIMARY KEY (host, grp)
);
CREATE TABLE IF NOT EXISTS members (
    host TEXT NOT NULL,
    grp TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    gone_at TEXT,
    PRIMARY KEY (host, grp, name)
);
-- The directory (importers/directory.py), beside the hosts and shaped like
-- them, so a reader can lay both over the roster the same way.
CREATE TABLE IF NOT EXISTS directories (
    host TEXT PRIMARY KEY,              -- the directory as its address names it
    domain TEXT NOT NULL DEFAULT '',    -- the domain it said it holds
    said TEXT NOT NULL DEFAULT '',      -- the domain controller that answered
    read_at TEXT,
    tried_at TEXT,
    why TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS dir_users (
    host TEXT NOT NULL,
    name TEXT NOT NULL,                 -- sAMAccountName
    enabled INTEGER NOT NULL,
    password_required INTEGER NOT NULL,
    password_expires INTEGER NOT NULL,
    last_logon_days INTEGER NOT NULL,   -- -1 = never, from lastLogonTimestamp
    password_age_days INTEGER NOT NULL, -- -1 = never set
    flags TEXT NOT NULL DEFAULT '',     -- directory.FLAGS keys, comma-separated
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    gone_at TEXT,
    PRIMARY KEY (host, name)
);
CREATE TABLE IF NOT EXISTS dir_groups_read (
    host TEXT NOT NULL,
    grp TEXT NOT NULL,
    read INTEGER NOT NULL,              -- 0: more members than Atlas reads
    at TEXT NOT NULL,
    PRIMARY KEY (host, grp)
);
CREATE TABLE IF NOT EXISTS dir_members (
    host TEXT NOT NULL,
    grp TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',      -- user, group, computer, foreign
    source TEXT NOT NULL DEFAULT '',    -- direct, nested, primary group
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    gone_at TEXT,
    PRIMARY KEY (host, grp, name)
);
"""


def enabled():
    return settings.env_flag("ATLAS_WINDOWS_READ", strict=True)


def interval():
    return settings.env_int("ATLAS_WINDOWS_READ_EVERY", 86400, 3600, zero_off=True)


def directory_enabled():
    return settings.env_flag("ATLAS_DIRECTORY_READ", strict=True)


def directory_interval():
    return settings.env_int("ATLAS_DIRECTORY_READ_EVERY", 86400, 3600, zero_off=True)


def path():
    return settings.accounts_seen_path()


_READY = set()
_READY_LOCK = threading.Lock()


def connect():
    p = path()
    conn = sqlite3.connect(p, timeout=10)
    conn.row_factory = sqlite3.Row
    with _READY_LOCK:
        if p not in _READY or not os.path.exists(p) or not os.path.getsize(p):
            conn.executescript(_SCHEMA)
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
    conn.execute("INSERT INTO meta(key, value) VALUES(?, ?) "
                 "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))


def _epoch(stamp):
    try:
        return dt.datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=dt.timezone.utc).timestamp()
    except (TypeError, ValueError):
        return None


def _since(stamp, now):
    e = _epoch(stamp)
    return None if e is None else now - e


def record(conn, host, got, now):
    stamp = iso_utc(now)
    conn.execute("INSERT INTO hosts(host, said, read_at, tried_at, why) VALUES(?, ?, ?, ?, '') "
                 "ON CONFLICT(host) DO UPDATE SET said=excluded.said, read_at=excluded.read_at, "
                 "tried_at=excluded.tried_at, why=''", (host, got["hostname"], stamp, stamp))
    seen = set()
    for u in got["users"]:
        seen.add(u["name"])
        conn.execute(
            "INSERT INTO users(host, name, enabled, password_required, password_expires, "
            "last_logon_days, password_age_days, first_seen, last_seen, gone_at) "
            "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, NULL) "
            "ON CONFLICT(host, name) DO UPDATE SET enabled=excluded.enabled, "
            "password_required=excluded.password_required, "
            "password_expires=excluded.password_expires, "
            "last_logon_days=excluded.last_logon_days, "
            "password_age_days=excluded.password_age_days, last_seen=excluded.last_seen, "
            "gone_at=NULL",
            (host, u["name"], int(u["enabled"]), int(u["password_required"]),
             int(u["password_expires"]), u["last_logon_days"], u["password_age_days"],
             stamp, stamp))
    _gone(conn, "users", "host=?", (host,), seen, stamp)
    _record_groups(conn, host, got["groups"], stamp, "groups_read", "members")


def record_directory(conn, host, got, now):
    stamp = iso_utc(now)
    conn.execute("INSERT INTO directories(host, domain, said, read_at, tried_at, why) "
                 "VALUES(?, ?, ?, ?, ?, '') "
                 "ON CONFLICT(host) DO UPDATE SET domain=excluded.domain, said=excluded.said, "
                 "read_at=excluded.read_at, tried_at=excluded.tried_at, why=''",
                 (host, got["domain"], got["hostname"], stamp, stamp))
    seen = set()
    for u in got["users"]:
        seen.add(u["name"])
        conn.execute(
            "INSERT INTO dir_users(host, name, enabled, password_required, password_expires, "
            "last_logon_days, password_age_days, flags, first_seen, last_seen, gone_at) "
            "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL) "
            "ON CONFLICT(host, name) DO UPDATE SET enabled=excluded.enabled, "
            "password_required=excluded.password_required, "
            "password_expires=excluded.password_expires, "
            "last_logon_days=excluded.last_logon_days, "
            "password_age_days=excluded.password_age_days, flags=excluded.flags, "
            "last_seen=excluded.last_seen, gone_at=NULL",
            (host, u["name"], int(u["enabled"]), int(u["password_required"]),
             int(u["password_expires"]), u["last_logon_days"], u["password_age_days"],
             ",".join(u["flags"]), stamp, stamp))
    _gone(conn, "dir_users", "host=?", (host,), seen, stamp)
    _record_groups(conn, host, got["groups"], stamp, "dir_groups_read", "dir_members")


def _record_groups(conn, host, groups, stamp, groups_table, members_table):
    for g in groups:
        read = g["members"] is not None
        conn.execute(f"INSERT INTO {groups_table}(host, grp, read, at) VALUES(?, ?, ?, ?) "
                     "ON CONFLICT(host, grp) DO UPDATE SET read=excluded.read, at=excluded.at",
                     (host, g["group"], int(read), stamp))
        if not read:
            continue
        names = set()
        for m in g["members"]:
            names.add(m["name"])
            conn.execute(
                f"INSERT INTO {members_table}(host, grp, name, kind, source, first_seen, "
                "last_seen, gone_at) VALUES(?, ?, ?, ?, ?, ?, ?, NULL) "
                "ON CONFLICT(host, grp, name) DO UPDATE SET kind=excluded.kind, "
                "source=excluded.source, last_seen=excluded.last_seen, gone_at=NULL",
                (host, g["group"], m["name"], m["kind"], m["source"], stamp, stamp))
        _gone(conn, members_table, "host=? AND grp=?", (host, g["group"]), names, stamp)


def _gone(conn, table, where, args, seen, stamp):
    rows = conn.execute(f"SELECT name FROM {table} WHERE {where} AND gone_at IS NULL", args)
    for row in rows.fetchall():
        if row["name"] not in seen:
            conn.execute(f"UPDATE {table} SET gone_at=? WHERE {where} AND name=?",
                         (stamp, *args, row["name"]))


def _failed(conn, host, why, now, table="hosts"):
    stamp = iso_utc(now)
    conn.execute(f"INSERT INTO {table}(host, tried_at, why) VALUES(?, ?, ?) "
                 "ON CONFLICT(host) DO UPDATE SET tried_at=excluded.tried_at, why=excluded.why",
                 (host, stamp, why[:300]))


def seen(host=None):
    with _db() as conn:
        hosts = [dict(r) for r in conn.execute(
            "SELECT * FROM hosts" + (" WHERE host=?" if host else "") + " ORDER BY host",
            (host,) if host else ())]
        for h in hosts:
            h["users"] = [dict(r) for r in conn.execute(
                "SELECT * FROM users WHERE host=? ORDER BY name", (h["host"],))]
            h["groups"] = []
            for g in conn.execute("SELECT * FROM groups_read WHERE host=? ORDER BY grp",
                                  (h["host"],)).fetchall():
                members = [dict(r) for r in conn.execute(
                    "SELECT * FROM members WHERE host=? AND grp=? ORDER BY name",
                    (h["host"], g["grp"]))]
                h["groups"].append({"group": g["grp"], "read": bool(g["read"]), "at": g["at"],
                                    "members": members})
    return hosts


def directory_seen():
    with _db() as conn:
        out = [dict(r) for r in conn.execute("SELECT * FROM directories ORDER BY host")]
        for d in out:
            d["users"] = []
            for r in conn.execute("SELECT * FROM dir_users WHERE host=? ORDER BY name",
                                  (d["host"],)):
                u = dict(r)
                u["flags"] = [f for f in u["flags"].split(",") if f]
                d["users"].append(u)
            d["groups"] = []
            for g in conn.execute("SELECT * FROM dir_groups_read WHERE host=? ORDER BY grp",
                                  (d["host"],)).fetchall():
                members = [dict(r) for r in conn.execute(
                    "SELECT * FROM dir_members WHERE host=? AND grp=? ORDER BY name",
                    (d["host"], g["grp"]))]
                d["groups"].append({"group": g["grp"], "read": bool(g["read"]), "at": g["at"],
                                    "members": members})
    return out


def _settings(system=None):
    values = [integrations.get(f[0]) for f in (system or windows.SYSTEM)["fields"]]
    return tuple(values) if all(values) else None


def _due(conn, host, now, every, table="hosts"):
    row = conn.execute(f"SELECT read_at, tried_at, why FROM {table} WHERE host=?",
                       (host,)).fetchone()
    if row is None:
        return True
    tried, read = _since(row["tried_at"], now), _since(row["read_at"], now)
    if tried is not None and tried < RETRY_AFTER:
        return False
    return read is None or read >= every


def run_once(now=None, runner=winrm.run):
    return _run(_WINDOWS, now or time.time(),
                lambda url, creds: windows.read(url, creds, runner=runner))


def run_directory_once(now=None, connect=None):
    now = now or time.time()
    kw = {"connect": connect} if connect else {}
    return _run(_DIRECTORY, now, lambda url, creds: directory.read(url, creds, now=now, **kw))


_WINDOWS = {"on": lambda: enabled(), "every": lambda: interval(), "system": windows.SYSTEM,
            "asked": windows.asked, "table": "hosts", "meta": "", "label": "accounts seen",
            "what": "no Windows host is set up", "refused": winrm.SignInRefused,
            "record": lambda *a: record(*a), "count": "accounts",
            "saved_as": "the Windows connection"}
_DIRECTORY = {"on": lambda: directory_enabled(), "every": lambda: directory_interval(),
              "system": directory.SYSTEM, "asked": directory.asked, "table": "directories",
              "meta": "directory_", "label": "directory seen",
              "what": "no directory is set up", "refused": directory.SignInRefused,
              "record": lambda *a: record_directory(*a), "count": "person accounts",
              "saved_as": "the directory connection"}


def _run(k, now, read):
    if not k["on"]():
        return {"ran": False, "why": "off"}
    saved = _settings(k["system"])
    if saved is None:
        return {"ran": False, "why": k["what"]}
    url, username, password = saved
    try:
        host = k["asked"](url)
    except ValueError:
        return {"ran": False, "why": "the address is not one"}
    stamp = str(integrations.stamp())
    label, table, meta = k["label"], k["table"], k["meta"]
    try:
        with exclusive(path() + ".work", timeout=0.5):
            with _db() as conn:
                refused = _since(_meta(conn, meta + "refused_at"), now)
                if _meta(conn, meta + "refused_with") == stamp and refused is not None \
                        and refused < k["every"]():
                    return {"ran": False, "why": "the account was refused; waiting for its "
                                                 "settings to be saved again"}
                if not _due(conn, host, now, k["every"](), table):
                    return {"ran": False, "why": "not due"}
                try:
                    got = read(url, (username, password))
                except k["refused"] as e:
                    _set_meta(conn, meta + "refused_with", stamp)
                    _set_meta(conn, meta + "refused_at", iso_utc(now))
                    _failed(conn, host, str(e), now, table)
                    conn.commit()
                    log.warning("%s: %s refused the account; not asking again until %s is saved",
                                label, host, k["saved_as"])
                    return {"ran": True, "ok": False, "why": "refused"}
                except (Unanswered, Refused, ValueError) as e:
                    _failed(conn, host, str(e), now, table)
                    conn.commit()
                    log.warning("%s: %s: %s", label, host, e)
                    return {"ran": True, "ok": False, "why": str(e)}
                except Exception as e:
                    _failed(conn, host, f"it did not answer ({type(e).__name__})", now, table)
                    conn.commit()
                    log.warning("%s: %s did not answer (%s)", label, host, type(e).__name__)
                    return {"ran": True, "ok": False, "why": type(e).__name__}
                k["record"](conn, host, got, now)
                _set_meta(conn, meta + "refused_with", "")
                _set_meta(conn, meta + "refused_at", "")
                conn.commit()
                log.info("%s: %s read, %d %s", label, host, len(got["users"]), k["count"])
                return {"ran": True, "ok": True, "users": len(got["users"])}
    except LockTimeout:
        return {"ran": False, "why": "another worker is at it"}
    except Exception as e:
        log.warning("%s: the worker failed: %s", label, type(e).__name__)
        return {"ran": False, "why": "failed"}


def _turn():
    did = [run_once(), run_directory_once()]
    if not any(d.get("why") in ("another worker is at it", "failed") for d in did):
        import workers
        workers.finished("accounts_seen")
    return did


_thread = None
_started = False
_lock = threading.Lock()


def start(app, stop=None):
    global _thread, _started
    if not ((interval() and enabled()) or (directory_interval() and directory_enabled())):
        return None
    with _lock:
        if _started:
            return None
        stop = stop or threading.Event()

        def loop():
            first = True
            while not stop.wait(60 if first else LOOK_EVERY):
                first = False
                _turn()

        t = threading.Thread(target=loop, name="atlas-accounts-seen", daemon=True)
        t.start()
        _started, _thread = True, t
        import workers
        workers.started("accounts_seen")
    reads = [f"Windows hosts every {interval()}s" for _ in [0] if enabled() and interval()]
    reads += [f"the directory every {directory_interval()}s" for _ in [0]
              if directory_enabled() and directory_interval()]
    log.info("accounts seen: reading %s", " and ".join(reads))
    return t
