import sqlite3
import time

import settings

_TABLE = "CREATE TABLE IF NOT EXISTS ended_sessions (id TEXT PRIMARY KEY, until REAL NOT NULL)"


def _connect():
    import accounts
    accounts.init_db()
    return accounts._connect()


def id_of(session):
    if session.get("_sid"):
        return str(session["_sid"])
    if session.get("user") and session.get("_start"):
        return f"{session['user']}|{session['_start']!r}"
    return ""


def end(session):
    sid = id_of(session)
    if not sid:
        return
    now = time.time()
    with _connect() as conn:
        conn.execute(_TABLE)
        conn.execute("DELETE FROM ended_sessions WHERE until < ?", (now,))
        conn.execute("INSERT OR IGNORE INTO ended_sessions (id, until) VALUES (?, ?)",
                     (sid, max(float(session.get("_start") or now) + settings.SESSION_ABS_S, now + 3600) + 60))
        conn.commit()


def ended(session):
    sid = id_of(session)
    if not sid:
        return False
    with _connect() as conn:
        try:
            return conn.execute("SELECT 1 FROM ended_sessions WHERE id = ?", (sid,)).fetchone() is not None
        except sqlite3.OperationalError as e:
            if "no such table" in str(e):
                return False
            raise
