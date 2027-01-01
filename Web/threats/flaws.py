import logging
import os

import reporting
from importers.wire import node_index
from threats.scene import STALE_DAYS, overview
from threats.store import _day, _db, enabled, path

log = logging.getLogger("atlas.live.threats")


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
