import csv
import html
import io
import time

WINDOW_KEYS = {1: "24h", 7: "7d", 30: "30d", 90: "90d"}


def floor(days):
    import alerts
    return alerts.UPTIME_MIN_ANSWERED, alerts.UPTIME_MIN_HOURS[WINDOW_KEYS[days]]


DEFAULT_DAYS = 30
DEFAULT_TARGET = 99.9
WINDOW_WORDS = {1: "24 hours", 7: "7 days", 30: "30 days", 90: "90 days"}
COLUMNS = ("kind", "name", "host", "key", "uptime_pct", "target_pct", "met", "answered",
           "down", "no_answer", "est_minutes_down", "mean_ms", "max_ms", "covered_pct", "since")
VERDICTS = {True: "met", False: "missed", None: "not enough history"}
TARGET_LINKS = (99.0, 99.5, 99.9, 99.99)


def target_of(raw):
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if not (0 < value <= 100) or value != value or round(value, 2) != value:
        return None
    return value


def totals_from_hours(rows, since_hour):
    out = {"healthy": 0, "degraded": 0, "down": 0, "unasked": 0, "ms_count": 0,
           "ms_sum": 0, "ms_max": None, "hours": 0, "first": None}
    for r in rows or []:
        if r.get("at", 0) < since_hour:
            continue
        answered = r.get("healthy", 0) + r.get("degraded", 0) + r.get("down", 0)
        for k in ("healthy", "degraded", "down", "unasked"):
            out[k] += int(r.get(k) or 0)
        if answered > 0:
            out["hours"] += 1
            out["first"] = r["at"] if out["first"] is None else min(out["first"], r["at"])
        if r.get("ms_mean") is not None and answered > 0:
            out["ms_count"] += answered
            out["ms_sum"] += int(round(r["ms_mean"] * answered))
        if r.get("ms_max") is not None:
            out["ms_max"] = r["ms_max"] if out["ms_max"] is None else max(out["ms_max"], r["ms_max"])
    return out


def row(thing, days, target, totals):
    t = totals or {}
    healthy, degraded, down = (int(t.get(k) or 0) for k in ("healthy", "degraded", "down"))
    answered = healthy + degraded + down
    uptime = round(100.0 * (healthy + degraded) / answered, 3) if answered else None
    need_answers, need_hours = floor(days)
    enough = answered >= need_answers and int(t.get("hours") or 0) >= need_hours
    met = (uptime >= target) if enough else None
    ms_count = int(t.get("ms_count") or 0)
    every = thing.get("every") or 60
    first = t.get("first")
    return {
        "kind": thing["kind"], "name": thing["name"], "host": thing.get("host") or "",
        "key": thing["key"], "uptime_pct": uptime, "target_pct": target, "met": met,
        "answered": answered, "down": down, "no_answer": int(t.get("unasked") or 0),
        "est_minutes_down": round(down * every / 60.0, 1) if answered else None,
        "mean_ms": round(t["ms_sum"] / ms_count, 1) if ms_count and t.get("ms_sum") is not None else None,
        "max_ms": t.get("ms_max"),
        "covered_pct": round(100.0 * int(t.get("hours") or 0) / (days * 24), 1),
        "since": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(first)) if first is not None else None,
    }


def build(things, totals, days, target, now=None, title="", kept=True):
    rows = [row(th, days, target, (totals or {}).get(th["ckey"])) for th in things]
    rows.sort(key=lambda r: (r["met"] is None, r["met"] is True,
                             r["uptime_pct"] if r["uptime_pct"] is not None else 101.0,
                             r["host"].lower(), r["name"].lower()))
    judged = [r for r in rows if r["met"] is not None]
    now = time.time() if now is None else now
    return {
        "title": title, "days": days, "window": WINDOW_WORDS[days], "target_pct": target,
        "made": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(now)), "history_kept": bool(kept),
        "summary": {"checks": len(rows), "met": sum(r["met"] is True for r in rows),
                    "missed": sum(r["met"] is False for r in rows),
                    "not_enough": len(rows) - len(judged),
                    "worst_pct": min((r["uptime_pct"] for r in judged), default=None)},
        "rows": rows,
    }


def _cell(value):
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    text = str(value)
    if isinstance(value, str) and text[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def to_csv(report):
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(COLUMNS)
    for r in report["rows"]:
        w.writerow([VERDICTS[r["met"]] if c == "met" else _cell(r[c]) for c in COLUMNS])
    return out.getvalue()


def filename(report):
    return f"atlas-uptime-{report['days']}d-{report['made'][:10]}.csv"


def _num(value, unit=""):
    return "–" if value is None else f"{value:g}{unit}"


def to_html(report, link):
    e = html.escape
    s = report["summary"]
    need_answers, need_hours = floor(report["days"])
    if not report["history_kept"]:
        lead = "No check history is kept on this Atlas yet, so there is nothing to report."
    elif not report["rows"]:
        lead = "No built-in check is on the map for you to see."
    else:
        lead = (f"{s['met']} of {s['checks']} met {report['target_pct']:g}% over {report['window']}"
                + (f", {s['missed']} missed" if s["missed"] else "")
                + (f", {s['not_enough']} without enough history" if s["not_enough"] else "") + "."
                + (f" Nothing has {need_hours} hours of history yet, which this window needs: "
                   "try a shorter one." if s["checks"] and s["not_enough"] == s["checks"] else ""))
    windows = " · ".join(
        f"<b>{e(words)}</b>" if d == report["days"] else f"<a href='{e(link(days=d))}'>{e(words)}</a>"
        for d, words in WINDOW_WORDS.items())
    targets = " · ".join(
        f"<b>{t:g}%</b>" if t == report["target_pct"] else f"<a href='{e(link(target=t))}'>{t:g}%</a>"
        for t in sorted({*TARGET_LINKS, report["target_pct"]}))
    body = []
    for r in report["rows"]:
        cls = {True: "ok", False: "bad", None: "none"}[r["met"]]
        what = e(r["name"]) + (f" <span class='on'>on {e(r['host'])}</span>" if r["host"] else "")
        body.append(
            f"<tr class='{cls}'><td>{what}</td><td class='n'>{_num(r['uptime_pct'], '%')}</td>"
            f"<td>{e(VERDICTS[r['met']])}</td><td class='n'>{r['answered']}</td>"
            f"<td class='n'>{r['down']}</td><td class='n'>{_num(r['est_minutes_down'])}</td>"
            f"<td class='n'>{_num(r['mean_ms'])}</td><td class='n'>{_num(r['max_ms'])}</td>"
            f"<td class='n'>{_num(r['covered_pct'], '%')}</td></tr>")
    table = ("<table><thead><tr><th>Check</th><th class='n'>Uptime</th><th>Verdict</th>"
             "<th class='n'>Answers</th><th class='n'>Failed</th><th class='n'>Est. minutes down</th>"
             "<th class='n'>Mean ms</th><th class='n'>Max ms</th><th class='n'>Hours covered</th>"
             "</tr></thead><tbody>" + "".join(body) + "</tbody></table>") if report["rows"] else ""
    return (
        "<!doctype html><html lang='en'><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<title>Uptime report, {e(report['window'])}</title>"
        "<style>"
        "body{background:#1d2021;color:#ebdbb2;margin:0;padding:1.4rem 1.8rem;"
        "font:13px/1.5 'Cascadia Code',Consolas,monospace}"
        "h1{font-size:1.15rem;font-weight:600;margin:0 0 .2rem;letter-spacing:.04em}"
        "p{margin:.3rem 0;max-width:70rem}a{color:#fabd2f}.dim{color:#a89984}"
        "table{border-collapse:collapse;margin-top:1rem;width:100%;max-width:70rem}"
        "th,td{text-align:left;padding:.3rem .7rem .3rem 0;border-bottom:1px solid #504945;vertical-align:top}"
        "th{color:#a89984;font-weight:400}.n{text-align:right;white-space:nowrap}"
        ".on{color:#a89984}tr.bad td:nth-child(2),tr.bad td:nth-child(3){color:#fb4934}"
        "tr.ok td:nth-child(3){color:#b8bb26}tr.none td{color:#a89984}"
        "@media print{body{background:#fff;color:#000;padding:0}a{color:#000;text-decoration:none}"
        ".dim,.on,th,tr.none td{color:#444}th,td{border-color:#bbb}.noprint{display:none}"
        "tr.bad td:nth-child(2),tr.bad td:nth-child(3){color:#000;font-weight:700}"
        "tr.ok td:nth-child(3){color:#000}}"
        "</style>"
        f"<h1>UPTIME REPORT{' · ' + e(report['title']) if report['title'] else ''}</h1>"
        f"<p>{e(lead)}</p>"
        f"<p class='dim'>Made {e(report['made'])} · window {e(report['window'])} · target {report['target_pct']:g}%</p>"
        f"<p class='noprint'>Window: {windows}</p>"
        f"<p class='noprint'>Target: {targets}</p>"
        f"<p class='noprint'><a href='{e(link(fmt='csv'))}'>Download CSV</a> · "
        "print this page to keep it as a PDF</p>"
        f"{table}"
        "<p class='dim'>Uptime is answers that were healthy or degraded over all answers Atlas's own "
        "checks got; an ask with no answer counts neither way. Minutes down is an estimate: failed "
        f"answers times the check's interval. A verdict needs {need_answers} answers, and answers in "
        f"{need_hours} of the window's {report['days'] * 24} hours: the same floor an uptime alert rule "
        "waits for. Maintenance windows are not taken out, so planned work counts as time down. "
        "A check watched only by another monitor is not here: Atlas keeps no history for it.</p>"
        "</html>")
