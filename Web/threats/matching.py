import datetime as dt
import json
import logging
import re
import time

import threats
import threats_feeds as feeds
from filelock import LockTimeout, exclusive
from jsonio import iso_utc
from threats.store import RANK, _apply, _db, _meta, _older_than, _set_meta, enabled, path

log = logging.getLogger("atlas.live.threats")

REQUERY_HOURS = 20
KEV_HOURS = 20
_CVE_IN = re.compile(r"CVE-\d{4}-\d{4,}")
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
    cap = threats.PACKAGE_DETAILS if cap is None else cap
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
    budget = threats.DETAIL_BUDGET if budget is None else budget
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
