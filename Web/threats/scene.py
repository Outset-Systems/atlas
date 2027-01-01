import datetime as dt
import json
import os
import time

import reporting
import threats
from importers.wire import slugify
from jsonio import epoch_of
from threats.store import RANK, Refused, _day, _db, _meta, _older_than, _today, enabled, path
from threats.versions import deb_compare

STALE_DAYS = 2
WINDOWS = (7, 21, 30)
DEFAULT_WINDOW = 21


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
                "days_open": max(0, int((now - (epoch_of(f["first_seen"]) or now)) // 86400))}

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
            "findings": live[:threats.FINDINGS_SHOWN] + [f for f in open_ if f["accepted"]],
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
        e = epoch_of(h["reported_at"])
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
