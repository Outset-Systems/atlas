import datetime as dt
import json
import logging
import os
import re
import sqlite3
import threading
import time
from contextlib import contextmanager

import reporting
import settings
import threats_feeds as feeds
from filelock import LockTimeout, exclusive
from jsonio import iso_utc

log = logging.getLogger("atlas.live.threats")

SCHEMA_VERSION = 1
MAX_BYTES = 4 * 1024 * 1024
MAX_PACKAGES = 20000
MAX_UPDATES = 2000
MAX_REASON = 2000
RATE_LIMIT = 12
STALE_DAYS = 2
REQUERY_HOURS = 20
KEV_HOURS = 20
DETAIL_BUDGET = 400
PACKAGE_DETAILS = 60
_CVE_IN = re.compile(r"CVE-\d{4}-\d{4,}")
WINDOWS = (7, 21, 30)
DEFAULT_WINDOW = 21

RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}
_MSRC = {"critical": "critical", "important": "high", "moderate": "medium", "low": "low"}

_HOST = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})$")
_PKG = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.+_~:-]{0,127}$")
_VER = re.compile(r"^[A-Za-z0-9.+~:_-]{1,128}$")
_KB = re.compile(r"^(?:KB)?(\d{6,8})$", re.I)
_CVE = re.compile(r"^CVE-\d{4}-\d{4,}$")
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


def _epoch(stamp):
    try:
        return dt.datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc).timestamp()
    except (TypeError, ValueError):
        return None


def _older_than(stamp, hours, now):
    e = _epoch(stamp)
    return e is None or now - e > hours * 3600


def _day(stamp):
    return str(stamp or "")[:10]


def _today(now):
    return iso_utc(now)[:10]


def _text(v, limit):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:limit]


def read_report(body):
    if not isinstance(body, dict):
        raise Refused("expected a JSON object", 422)
    if body.get("schema") not in (1, "1"):
        raise Refused("expected schema 1 (collectors/packages)", 422)
    hostname = str(body.get("hostname") or "").strip().lower()
    if not _HOST.match(hostname):
        raise Refused("hostname is missing or not a hostname", 422)
    os_ = body.get("os") if isinstance(body.get("os"), dict) else {}
    os_id = _text(os_.get("id"), 32).lower()
    report = {"hostname": hostname, "os_name": _text(os_.get("name") or os_id, 120)}
    if os_id == "windows":
        updates = body.get("updates")
        if not isinstance(updates, list) or len(updates) > MAX_UPDATES:
            raise Refused(f"updates must be a list of at most {MAX_UPDATES}", 422)
        clean = []
        for u in updates:
            if not isinstance(u, dict):
                raise Refused("each update must be an object", 422)
            kb = _KB.match(str(u.get("kb") or "").strip())
            cves = [c for c in (str(x).strip().upper() for x in (u.get("cves") or [])
                                if isinstance(u.get("cves"), list)) if _CVE.match(c)]
            clean.append({"kb": kb.group(1) if kb else "", "title": _text(u.get("title"), 200),
                          "severity": _MSRC.get(_text(u.get("severity"), 20).lower()), "cves": cves[:200]})
        report.update(platform="windows", ecosystem=None, updates=clean, packages=0)
        return report
    packages = body.get("packages")
    if not isinstance(packages, list) or len(packages) > MAX_PACKAGES:
        raise Refused(f"packages must be a list of at most {MAX_PACKAGES}", 422)
    inventory = {}
    for p in packages:
        if not isinstance(p, list) or len(p) < 2:
            raise Refused("each package is [name, version, source, source version]", 422)
        name, version = str(p[0]), str(p[1])
        source = str(p[2]) if len(p) > 2 and p[2] else name
        source_version = str(p[3]) if len(p) > 3 and p[3] else version
        if not (_PKG.match(name) and _VER.match(version) and _PKG.match(source) and _VER.match(source_version)):
            raise Refused("a package name or version has characters no package uses", 422)
        inventory.setdefault(source, set()).add(source_version)
    kernel = _text(body.get("kernel"), 128)
    report.update(platform="linux",
                  ecosystem=feeds.ecosystem(os_id, os_.get("version_id"), os_.get("version")),
                  inventory=sorted((s, one_version(vs, kernel)) for s, vs in inventory.items()),
                  packages=len(packages))
    return report


def one_version(versions, kernel=""):
    import functools
    vs = sorted(versions, key=functools.cmp_to_key(deb_compare))
    if len(vs) > 1 and kernel:
        abi = re.match(r"^(\d+\.\d+\.\d+-\d+)", kernel)
        running = [v for v in vs if abi and v.startswith(abi.group(1) + ".")]
        if running:
            return running[-1]
    return vs[-1]


def receive(body, now=None, report=None, token_id=None):
    now = now or time.time()
    r = report or read_report(body)
    stamp = iso_utc(now)
    with _db() as conn:
        row = conn.execute("SELECT id, token_id FROM hosts WHERE hostname=?", (r["hostname"],)).fetchone()
        inv = json.dumps(r.get("inventory") or []) if r["platform"] == "linux" else None
        if row:
            host_id = row["id"]
            if token_id and row["token_id"] and row["token_id"] != token_id:
                log.warning("threats: %s now reports with token %s (was %s)", r["hostname"], token_id, row["token_id"])
            conn.execute("UPDATE hosts SET platform=?, os_name=?, ecosystem=?, reported_at=?, packages=?, "
                         "inventory=?, matched_at=CASE WHEN ?='linux' THEN NULL ELSE matched_at END, "
                         "token_id=COALESCE(?, token_id) WHERE id=?",
                         (r["platform"], r["os_name"], r["ecosystem"], stamp, r["packages"], inv, r["platform"],
                          token_id, host_id))
        else:
            host_id = conn.execute(
                "INSERT INTO hosts(hostname, platform, os_name, ecosystem, reported_at, packages, inventory, token_id) "
                "VALUES(?,?,?,?,?,?,?,?)",
                (r["hostname"], r["platform"], r["os_name"], r["ecosystem"], stamp, r["packages"], inv,
                 token_id)).lastrowid
        if r["platform"] == "windows":
            items, routine = windows_findings(r["updates"])
            _apply(conn, host_id, items, stamp)
            conn.execute("UPDATE hosts SET matched_at=?, routine=?, unfixed=0 WHERE id=?", (stamp, routine, host_id))
        conn.commit()
    out = {"ok": True, "host": r["hostname"], "platform": r["platform"]}
    if r["platform"] == "linux":
        out["matched"] = "soon" if r["ecosystem"] else "not matched: OSV has no advisories for this system"
    return out


def windows_findings(updates):
    items, routine = {}, 0
    for u in updates:
        if not u["cves"]:
            routine += 1
            continue
        kb = f"KB{u['kb']}" if u["kb"] else ""
        title = u["title"] or kb or "an update"
        for cve in u["cves"]:
            _keep(items, (cve, title), {"installed": None, "fixed": kb, "severity": u["severity"], "cvss": None,
                                        "title": title, "advisory": kb})
    return items, routine


def _keep(items, key, fields):
    was = items.get(key)
    if was is None or RANK.get(fields["severity"], 0) > RANK.get(was["severity"], 0):
        items[key] = fields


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


_FRACTION = re.compile(r"\.(\d+)")


def same_modified(a, b):
    def instant(stamp):
        text = _FRACTION.sub(lambda m: "." + m.group(1)[:6], str(stamp or "").strip(), count=1)
        try:
            return dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return text
    return instant(a) == instant(b)


def _cached(conn, ids):
    if not ids:
        return {}
    out = {}
    ids = list(ids)
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        for r in conn.execute(f"SELECT id, modified, body FROM vulns WHERE id IN ({','.join('?' * len(part))})", part):
            out[r["id"]] = (r["modified"], r["body"])
    return out


def linux_findings(ecosystem, inventory, osv_ids, vulns):
    items, unfixed = {}, set()
    for source, version in inventory:
        for vid, _ in osv_ids.get(f"{source}|{version}", []):
            rec = vulns.get(vid)
            if not rec:
                continue
            fixed = (rec.get("fixes") or {}).get(f"{ecosystem}|{source}")
            if not fixed:
                unfixed.add(vid)
                continue
            for cve in rec.get("cves") or [rec["id"]]:
                _keep(items, (cve, source), {"installed": version, "fixed": fixed, "severity": rec.get("severity"),
                                             "cvss": rec.get("cvss"), "title": rec.get("summary") or "",
                                             "advisory": rec["id"]})
    return items, len(unfixed)


def refresh_kev(conn, now, get=None):
    if not _older_than(_meta(conn, "kev_at"), KEV_HOURS, now):
        return False
    rows = feeds.kev_catalog(**({"get": get} if get else {}))
    conn.execute("DELETE FROM kev")
    conn.executemany("INSERT OR REPLACE INTO kev(cve, date_added, name, due) VALUES(?,?,?,?)",
                     [(r["cve"], r["date_added"], r["name"], r["due"]) for r in rows])
    _set_meta(conn, "kev_at", iso_utc(now))
    conn.commit()
    return True


def read_first(pairs, kev, cap=None):
    cap = PACKAGE_DETAILS if cap is None else cap
    if len(pairs) <= cap:
        return list(pairs), 0
    on_kev = [p for p in pairs if (m := _CVE_IN.search(p[0])) and m.group(0) in kev]
    rest = sorted((p for p in pairs if p not in on_kev), key=lambda p: p[1], reverse=True)
    keep = on_kev + rest[:max(0, cap - len(on_kev))]
    return keep, len(pairs) - len(keep)


def _query_linux(conn, hosts, stamp, post, errors):
    unanswered = {h["id"] for h in hosts}
    kev = {r["cve"] for r in conn.execute("SELECT cve FROM kev")}

    def ask(group):
        queries = [(h["ecosystem"], s, v) for h in group for s, v in json.loads(h["inventory"] or "[]")]
        short = set()
        answer = feeds.osv_ids(queries, **({"post": post} if post else {}), short=short)
        for h in group:
            ids, unread = {}, {}
            for s, v in json.loads(h["inventory"] or "[]"):
                q = (h["ecosystem"], s, v)
                pairs, more = read_first(answer.get(q, []), kev)
                if pairs:
                    ids[f"{s}|{v}"] = pairs
                if more or q in short:
                    unread[s] = {"count": more, "more": q in short}
            conn.execute("UPDATE hosts SET osv_ids=?, unread=?, queried_at=?, matched_at=NULL WHERE id=?",
                         (json.dumps(ids), json.dumps(unread) if unread else None, stamp, h["id"]))
            unanswered.remove(h["id"])
        conn.commit()

    try:
        ask(hosts)
    except feeds.FeedError as e:
        errors.append(str(e))
        previous = None
        for h in hosts:
            try:
                ask([h])
                previous = None
            except feeds.FeedError as single:
                failure = (str(single), type(single.__cause__), str(single.__cause__))
                if failure == previous:
                    break
                previous = failure
    return unanswered


def match_linux(conn, now, post=None, get=None, budget=None, errors=None):
    budget = DETAIL_BUDGET if budget is None else budget
    errors = [] if errors is None else errors
    stamp = iso_utc(now)
    hosts = conn.execute("SELECT * FROM hosts WHERE platform='linux' AND ecosystem IS NOT NULL").fetchall()
    ask = [h for h in hosts if h["queried_at"] is None or (h["reported_at"] or "") > (h["queried_at"] or "")
           or _older_than(h["queried_at"], REQUERY_HOURS, now)]
    unanswered = _query_linux(conn, ask, stamp, post, errors) if ask else set()
    previous = json.loads(_meta(conn, "osv_failed", "{}"))
    failed = {vid: when for vid, when in previous.items() if not _older_than(when, REQUERY_HOURS, now)}
    matched = 0
    left = budget
    for h in conn.execute("SELECT * FROM hosts WHERE platform='linux' AND ecosystem IS NOT NULL "
                          "AND osv_ids IS NOT NULL AND matched_at IS NULL").fetchall():
        if h["id"] in unanswered:
            continue
        osv = json.loads(h["osv_ids"] or "{}")
        want = {vid: mod for pairs in osv.values() for vid, mod in pairs}
        have = _cached(conn, want)
        stale = [vid for vid, mod in want.items()
                 if vid not in failed and (vid not in have or (mod and not same_modified(have[vid][0], mod)))]
        if previous:
            stale.sort(key=lambda vid: vid in previous)
        take = stale[:max(left, 0)]
        for vid in take:
            left -= 1
            try:
                rec = feeds.osv_vuln(vid, **({"get": get} if get else {}))
            except feeds.FeedError:
                failed[vid] = stamp
                continue
            conn.execute("INSERT OR REPLACE INTO vulns(id, modified, body, fetched_at) VALUES(?,?,?,?)",
                         (vid, rec["modified"] or want[vid], json.dumps(rec), stamp))
        conn.commit()
        if len(take) < len(stale):
            continue
        have = _cached(conn, want)
        vulns = {vid: json.loads(body) for vid, (_, body) in have.items()}
        items, unfixed = linux_findings(h["ecosystem"], [tuple(x) for x in json.loads(h["inventory"] or "[]")],
                                        osv, vulns)
        missing = want.keys() - vulns.keys()
        unread = json.loads(h["unread"] or "{}")
        if missing:
            unread["_missing"] = len(missing)
            for key, pairs in osv.items():
                count = len(missing.intersection(vid for vid, _ in pairs))
                if count:
                    u = unread.setdefault(key.split("|")[0], {"count": 0, "more": False})
                    u["count"] += count
        _apply(conn, h["id"], items, stamp, missing)
        conn.execute("UPDATE hosts SET matched_at=?, unfixed=?, unread=? WHERE id=?",
                     (stamp, unfixed, json.dumps(unread) if unread else None, h["id"]))
        conn.commit()
        matched += 1
    if failed != previous:
        _set_meta(conn, "osv_failed", json.dumps(failed))
    if failed:
        errors.append("An OSV advisory could not be read.")
    if not unanswered or matched:
        _set_meta(conn, "osv_at", stamp)
    conn.commit()
    return matched


def run_once(now=None, post=None, get=None):
    now = now or time.time()
    if not enabled():
        return {"ran": False, "why": "off"}
    try:
        with exclusive(path() + ".work", timeout=0.5):
            with _db() as conn:
                if not conn.execute("SELECT 1 FROM hosts LIMIT 1").fetchone():
                    return {"ran": False, "why": "no machine has reported"}
                done = {"ran": True, "kev": False, "matched": 0}
                errors = []
                try:
                    done["kev"] = refresh_kev(conn, now, get=get)
                except feeds.FeedError as e:
                    errors.append(str(e))
                done["matched"] = match_linux(conn, now, post=post, get=get, errors=errors)
                _set_meta(conn, "feed_error", " ".join(errors))
                _set_meta(conn, "worked_at", iso_utc(now))
                conn.commit()
                return done
    except LockTimeout:
        return {"ran": False, "why": "another worker is at it"}
    except Exception as e:
        log.warning("threats worker failed: %s: %s", type(e).__name__, e)
        return {"ran": False, "why": "failed"}


_thread = None
_started = False
_lock = threading.Lock()


def interval():
    return settings.env_int("ATLAS_THREATS_POLL", 600, 60, zero_off=True)


NOT_DONE = ("another worker is at it", "failed")


def _turn():
    did = run_once()
    if did.get("why") not in NOT_DONE:
        import workers
        workers.finished("threats")
    return did


def start(app, stop=None):
    global _thread, _started
    every = interval()
    if not every or not enabled():
        return None
    with _lock:
        if _started:
            return None
        stop = stop or threading.Event()

        def loop():
            first = True
            while not stop.wait(30 if first else every):
                first = False
                _turn()

        t = threading.Thread(target=loop, name="atlas-threats", daemon=True)
        t.start()
        _started, _thread = True, t
        import workers
        workers.started("threats")
    log.info("threats: matching every %ss", every)
    return t


def slugify(name):
    return re.sub(r"[^a-z0-9]+", "-", str(name or "").lower()).strip("-") or "unnamed"


def node_index(data):
    index = {}
    for n in (data or {}).get("nodes") or []:
        if not isinstance(n, dict) or not n.get("id"):
            continue
        for word in {slugify(n["id"]), slugify(n.get("name") or n["id"])}:
            index[word] = n["id"] if index.get(word, n["id"]) == n["id"] else None
    return index


def match_node(hostname, index):
    for word in (slugify(hostname), slugify(str(hostname).split(".")[0])):
        if index.get(word):
            return index[word]
    return None


def _active(acc, day):
    return _day(acc["created_at"]) <= day and (not acc["expires_at"] or acc["expires_at"] > day)


def _worst(findings):
    best = None
    for f in findings:
        if best is None or RANK.get(f["severity"], 0) > RANK.get(best, 0):
            best = f["severity"] or "unrated"
    return best


FINDINGS_SHOWN = 60


def _deb_part(a, b):
    def order(c):
        if c == "~":
            return -1
        if c.isalpha():
            return ord(c)
        return ord(c) + 256
    for i in range(max(len(a), len(b))):
        x = order(a[i]) if i < len(a) else 0
        y = order(b[i]) if i < len(b) else 0
        if x != y:
            return -1 if x < y else 1
    return 0


def _deb_upstream(a, b):
    import re as _re
    pa, pb = _re.findall(r"\D*|\d+", a), _re.findall(r"\D*|\d+", b)
    while pa or pb:
        x, y = (pa.pop(0) if pa else ""), (pb.pop(0) if pb else "")
        if x.isdigit() or y.isdigit():
            nx, ny = int(x or 0), int(y or 0)
            if nx != ny:
                return -1 if nx < ny else 1
        else:
            c = _deb_part(x, y)
            if c:
                return c
    return 0


def deb_compare(a, b):
    def split(v):
        v = str(v or "")
        epoch, _, rest = v.partition(":") if ":" in v else ("0", "", v)
        up, _, rev = rest.rpartition("-") if "-" in rest else (rest, "", "0")
        return int(epoch) if epoch.isdigit() else 0, up, rev
    ea, ua, ra = split(a)
    eb, ub, rb = split(b)
    if ea != eb:
        return -1 if ea < eb else 1
    return _deb_upstream(ua, ub) or _deb_upstream(ra, rb)


def patches_of(findings, unread=None):
    unread = unread or {}
    import functools
    out = {}
    for f in findings:
        p = out.setdefault(f["package"], {"package": f["package"], "installed": f["installed"], "fixed": f["fixed"],
                                          "count": 0, "severity": "unrated", "cvss": None, "kev": 0,
                                          "days_open": 0, "ids": [], "exploited": []})
        p["count"] += 1
        if f["fixed"] and (not p["fixed"] or deb_compare(f["fixed"], p["fixed"]) > 0):
            p["fixed"] = f["fixed"]
        if RANK.get(f["severity"], 0) > RANK.get(p["severity"], 0):
            p["severity"] = f["severity"]
        if f["cvss"] is not None and (p["cvss"] is None or f["cvss"] > p["cvss"]):
            p["cvss"] = f["cvss"]
        p["kev"] += int(bool(f["kev"]))
        p["days_open"] = max(p["days_open"], f["days_open"])
        if len(p["ids"]) < 5:
            p["ids"].append(f["vuln_id"])
        if f["kev"] and len(p["exploited"]) < 3:
            p["exploited"].append({"id": f["vuln_id"], "name": f["kev_name"] or "", "added": f["kev_added"] or ""})
    for p in out.values():
        u = unread.get(p["package"]) or {}
        p["unread"] = int(u.get("count") or 0)
        p["more"] = bool(u.get("more"))
    rank = functools.cmp_to_key(lambda x, y: (y["kev"] > 0) - (x["kev"] > 0)
                                or RANK.get(y["severity"], 0) - RANK.get(x["severity"], 0)
                                or (y["count"] - x["count"]))
    return sorted(out.values(), key=rank)


def _bucket(sev):
    return sev if sev in RANK else "low"


def overview(window=DEFAULT_WINDOW, index=None, now=None, places=None):
    now = now or time.time()
    if window not in WINDOWS:
        raise Refused(f"window is one of {', '.join(f'{w}d' for w in WINDOWS)}", 422)
    if not enabled() and not os.path.exists(path()):
        return shape([], [], [], {}, {"kev_at": None, "kev_count": 0, "osv_at": None, "error": "",
                                      "worked_at": None}, window, index=index, now=now, on=False,
                     places=places)
    with _db() as conn:
        hosts = [dict(r) for r in conn.execute("SELECT * FROM hosts ORDER BY hostname")]
        findings = [dict(r) for r in conn.execute("SELECT * FROM findings")]
        accs = [dict(r) for r in conn.execute("SELECT * FROM acceptances")]
        kev = {r["cve"]: dict(r) for r in conn.execute("SELECT * FROM kev")}
        feeds_ = {"kev_at": _meta(conn, "kev_at"), "kev_count": len(kev), "osv_at": _meta(conn, "osv_at"),
                  "error": _meta(conn, "feed_error") or "", "worked_at": _meta(conn, "worked_at")}
    return shape(hosts, findings, accs, kev, feeds_, window, index=index, now=now, on=enabled(),
                 places=places)


def heard(now=None):
    if not enabled():
        return None
    if not os.path.exists(path()):
        return []
    now = now or time.time()
    with _db() as conn:
        rows = conn.execute("SELECT hostname, reported_at FROM hosts").fetchall()
    return [r["hostname"] for r in rows if not _older_than(r["reported_at"], STALE_DAYS * 24, now)]


def shape(hosts, findings, accs, kev, feeds_, window=DEFAULT_WINDOW, index=None, now=None, on=True,
          places=None):
    now = now or time.time()
    today = _today(now)
    acc_of = {(a["host_id"], a["vuln_id"]): a for a in accs}
    by_host = {}
    for f in findings:
        by_host.setdefault(f["host_id"], []).append(f)

    def finding_out(f):
        a = acc_of.get((f["host_id"], f["vuln_id"]))
        k = kev.get(f["vuln_id"])
        return {"id": f["id"], "vuln_id": f["vuln_id"], "package": f["package"], "installed": f["installed"],
                "fixed": f["fixed"], "severity": f["severity"] or "unrated", "cvss": f["cvss"],
                "title": f["title"] or "", "advisory": f["advisory"] or "", "first_seen": f["first_seen"],
                "kev": bool(k), "kev_added": k["date_added"] if k else None, "kev_name": k["name"] if k else None,
                "accepted": ({"id": a["id"], "reason": a["reason"], "expires_at": a["expires_at"],
                              "created_at": a["created_at"], "by": a["actor"] or ""}
                             if a and _active(a, today) else None),
                "days_open": max(0, int((now - (_epoch(f["first_seen"]) or now)) // 86400))}

    out_hosts = []
    summary = {"hosts": len(hosts), "exposed": 0, "kev": 0, "critical": 0, "high": 0, "medium": 0, "low": 0,
               "accepted": 0, "stale": 0, "stale_exposed": 0, "stale_kev": 0, "pending": 0,
               "oldest_days": None, "oldest_host": None}
    for h in hosts:
        open_ = [finding_out(f) for f in by_host.get(h["id"], []) if f["closed_at"] is None]
        open_.sort(key=lambda f: (not f["kev"], -RANK.get(f["severity"], 0), -(f["cvss"] or 0), f["vuln_id"]))
        live = [f for f in open_ if not f["accepted"]]
        worst = _worst(live)
        unread = json.loads(h.get("unread") or "{}")
        missing = unread.pop("_missing", 0) if h["platform"] == "linux" else 0
        stale = _older_than(h["reported_at"], STALE_DAYS * 24, now)
        if h["platform"] == "linux" and not h["ecosystem"]:
            state = "unsupported"
        elif h["matched_at"] is None and not open_:
            state = "pending"
        elif live:
            state = "exposed"
        elif open_:
            state = "accepted"
        elif missing:
            state = "partial"
        else:
            state = "clear"
        was = state
        if stale:
            state = "stale"
        days_open = max((f["days_open"] for f in live), default=None)
        node = match_node(h["hostname"], index or {})
        out_hosts.append({
            "id": h["id"], "hostname": h["hostname"], "node": node, "platform": h["platform"],
            "os": h["os_name"] or "", "ecosystem": h["ecosystem"], "reported_at": h["reported_at"],
            "matched_at": h["matched_at"], "packages": h["packages"], "unfixed": h["unfixed"],
            "routine": h["routine"], "stale": stale, "state": state, "was": was, "worst": worst,
            "kev": any(f["kev"] for f in live) and not stale, "last_kev": any(f["kev"] for f in live),
            "days_open": days_open,
            "patches": patches_of(live, unread), "missing": missing,
            "findings": live[:FINDINGS_SHOWN] + [f for f in open_ if f["accepted"]],
            "live": len(live), "accepted": len(open_) - len(live)})
        summary["stale"] += int(stale)
        if stale:
            summary["stale_exposed"] += int(bool(live))
            summary["stale_kev"] += int(any(f["kev"] for f in live))
            continue
        summary["accepted"] += len(open_) - len(live)
        summary["pending"] += int(state == "pending")
        if live:
            summary["exposed"] += 1
            summary[_bucket(worst)] += 1
            summary["kev"] += int(any(f["kev"] for f in live))
            if summary["oldest_days"] is None or days_open > summary["oldest_days"]:
                summary["oldest_days"], summary["oldest_host"] = days_open, h["hostname"]
    rank_state = {"exposed": 0, "accepted": 1, "stale": 2, "pending": 3, "partial": 4, "unsupported": 5, "clear": 6}
    out_hosts.sort(key=lambda h: (rank_state[h["state"]], not h["kev"], -RANK.get(h["worst"], 0),
                                  -(h["days_open"] or 0), h["hostname"]))
    if places is not None:
        heard = {h["node"] for h in out_hosts if h["node"] and not h["stale"]}
        quiet = {h["node"] for h in out_hosts if h["node"] and h["stale"]}
        summary["places"] = reporting.tally(places, heard, quiet)
        summary["unplaced"] = sum(1 for h in out_hosts if not h["node"])
    return {"enabled": on, "window": window, "today": today, "stale_days": STALE_DAYS,
            "summary": summary, "hosts": out_hosts,
            "history": history(window, findings, accs, kev, now, quiet_from=_quiet_from(hosts, now)),
            "feeds": feeds_}


def _quiet_from(hosts, now):
    out = {}
    for h in hosts:
        e = _epoch(h["reported_at"])
        if _older_than(h["reported_at"], STALE_DAYS * 24, now):
            out[h["id"]] = _today(e + STALE_DAYS * 86400) if e is not None else "0000-00-00"
    return out


def history(window, findings, accs, kev, now, quiet_from=None):
    quiet_from = quiet_from or {}
    end = dt.date.fromisoformat(_today(now))
    days = [(end - dt.timedelta(days=i)).isoformat() for i in range(window - 1, -1, -1)]
    acc_of = {(a["host_id"], a["vuln_id"]): a for a in accs}
    out = []
    seen_cves = set()
    for d in days:
        worst, has_kev = {}, set()
        for f in findings:
            if _day(f["first_seen"]) > d or (f["closed_at"] and _day(f["closed_at"]) <= d):
                continue
            if f["host_id"] in quiet_from and quiet_from[f["host_id"]] <= d:
                continue
            a = acc_of.get((f["host_id"], f["vuln_id"]))
            if a and _active(a, d):
                continue
            seen_cves.add(f["vuln_id"])
            h = f["host_id"]
            if h not in worst or RANK.get(f["severity"], 0) > RANK.get(worst[h], 0):
                worst[h] = f["severity"]
            k = kev.get(f["vuln_id"])
            if k and k["date_added"] and k["date_added"] <= d:
                has_kev.add(h)
        counts = {s: 0 for s in RANK}
        kevs = {s: 0 for s in RANK}
        for h, s in worst.items():
            counts[_bucket(s)] += 1
            if h in has_kev:
                kevs[_bucket(s)] += 1
        out.append({"day": d, "total": len(worst), **counts, "kev": kevs})
    marks = sorted({(kev[c]["date_added"], c) for c in seen_cves
                    if c in kev and days[0] <= (kev[c]["date_added"] or "") <= days[-1]})
    return {"days": out, "marks": [{"day": d, "cve": c, "name": kev[c]["name"]} for d, c in marks]}


def kev_nodes(index=None, now=None):
    return marks_of(overview(DEFAULT_WINDOW, index=index, now=now))


def marks_of(body):
    if not body.get("enabled"):
        return {"nodes": [], "kev": 0, "exposed": 0}
    nodes = sorted({h["node"] for h in body["hosts"] if h["kev"] and h["node"]})
    return {"nodes": nodes, "kev": body["summary"]["kev"], "exposed": body["summary"]["exposed"]}


REPORT_ROWS = 12


def known_flaws(body, apt_silent=None):
    head = "## KNOWN FLAWS\n\n"
    if body is None or (not body.get("enabled") and not body.get("hosts")):
        return head + ("_THREATS is off on this Atlas (ATLAS_THREATS): no machine's packages "
                       "have been checked against the advisories._\n")
    s = body["summary"]
    hosts = body["hosts"]
    if not hosts:
        return head + ("_No machine has reported its packages yet: nothing has been checked. "
                       "A packages token (Settings, Connections) and the collector "
                       "(collectors/packages) start it._\n")
    f = body.get("feeds") or {}
    lines = [head.rstrip("\n"), ""]
    alarms = []
    if s["kev"]:
        alarms.append(f"{s['kev']} with a known-exploited flaw")
    if s["critical"] or s["high"]:
        alarms.append(f"{s['critical'] + s['high']} critical or high")
    lines.append(f"- {s['exposed']} of {s['hosts'] - s.get('stale', 0)} machines heard from have a fix waiting"
                 + (f" ({', '.join(alarms)})" if alarms else ""))
    p = s.get("places")
    if p and p["expected"]:
        lines.append(f"- {p['reporting']} of the {p['expected']} machines on the map report"
                     + (f"; not reporting: {', '.join(p['silent'])}" if p["silent"] else ""))
    if apt_silent and body.get("enabled"):
        lines.append("- apt sees upgrades waiting where THREATS hears nothing: "
                     + ", ".join(f"{r.get('node') or r.get('host')} ({r.get('apt')})" for r in apt_silent))
    if s["oldest_days"] is not None:
        lines.append(f"- the oldest open: {s['oldest_host']}, {s['oldest_days']} "
                     f"day{'s' if s['oldest_days'] != 1 else ''}")
    told = [f"{s['accepted']} accepted" if s["accepted"] else "",
            f"{s['pending']} waiting to be matched" if s["pending"] else "",
            (f"{s['stale']} not heard from in {STALE_DAYS} days, so not counted"
             + (f" ({s.get('stale_kev', 0)} last had a known-exploited flaw)" if s.get("stale_kev") else "")
             if s["stale"] else "")]
    if any(told):
        lines.append("- " + " · ".join(t for t in told if t))
    lines.append(f"- KEV catalogue read {_day(f.get('kev_at')) or 'not yet'}"
                 f" · OSV asked {_day(f.get('osv_at')) or 'not yet'}"
                 + ("" if body.get("enabled") else " · THREATS is off now: this is what was kept"))
    if f.get("error"):
        lines.append(f"- the last read failed: {f['error']}")

    exposed = [h for h in hosts if h["state"] == "exposed"]
    if exposed:
        lines += ["", "    machine              worst     KEV  patches  oldest"]
        for h in exposed[:REPORT_ROWS]:
            lines.append(f"    {h['hostname'][:20]:<20} {h['worst'] or 'unrated':<9} "
                         f"{'yes' if h['kev'] else '':<4} {len(h['patches']):>7}  "
                         f"{h['days_open']} day{'s' if h['days_open'] != 1 else ''}")
        if len(exposed) > REPORT_ROWS:
            lines.append(f"    and {len(exposed) - REPORT_ROWS} more (THREATS has them all)")

    kev_lines = []
    for h in exposed:
        for p in h["patches"]:
            for x in p["exploited"]:
                kev_lines.append(f"- {h['hostname']}: {p['package']} {p['installed'] or ''} → "
                                 f"{p['fixed'] or 'no fix named'} · {x['id']}"
                                 + (f" ({x['name']}, on the list since {x['added']})" if x["name"] else ""))
    if kev_lines:
        lines += ["", "### Known exploited, with a fix waiting", "", *kev_lines]

    accepted = [(h, x) for h in hosts for x in h["findings"] if x.get("accepted")]
    if accepted:
        lines += ["", "### Accepted, and not counted", ""]
        for h, x in accepted:
            a = x["accepted"]
            lines.append(f"- {h['hostname']}: {x['vuln_id']} in {x['package']}: {a['reason']} "
                         f"({'until ' + a['expires_at'] if a['expires_at'] else 'for good'})")

    unseen = [h for h in hosts if h["stale"] or h["state"] in ("pending", "unsupported")]
    if unseen:
        lines += ["", "### Not checked lately", ""]
        why = {"pending": "waiting for its first match", "unsupported": "a system OSV cannot be asked about"}
        for h in unseen:
            last = ""
            if h["stale"] and h.get("was") == "exposed":
                last = (f"; it last had {h['live']} open"
                        + (", a known-exploited one among them" if h.get("last_kev") else ""))
            lines.append(f"- {h['hostname']}: "
                         + (f"no report since {_day(h['reported_at'])}{last}" if h["stale"] else why[h["state"]]))
    return "\n".join(lines) + "\n"


def known_flaws_now(data=None, apt_silent=None):
    try:
        if not enabled() and not os.path.exists(path()):
            return known_flaws(None)
        with _db() as conn:
            kept = conn.execute("SELECT 1 FROM hosts LIMIT 1").fetchone()
        if not enabled() and not kept:
            return known_flaws(None)
        if data is None:
            return known_flaws(overview(), apt_silent)
        return known_flaws(overview(index=node_index(data), places=reporting.expected_places(data)), apt_silent)
    except Exception as e:
        log.warning("threats: the report could not read the store: %s", e)
        return "## KNOWN FLAWS\n\n_THREATS could not be read just now: nothing is said about known flaws._\n"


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
