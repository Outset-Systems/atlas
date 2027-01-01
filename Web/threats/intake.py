import json
import logging
import re
import time

import threats_feeds as feeds
from jsonio import iso_utc
from threats.matching import windows_findings
from threats.store import Refused, _apply, _db
from threats.versions import one_version

log = logging.getLogger("atlas.live.threats")

MAX_BYTES = 4 * 1024 * 1024
MAX_PACKAGES = 20000
MAX_UPDATES = 2000
RATE_LIMIT = 12

_MSRC = {"critical": "critical", "important": "high", "moderate": "medium", "low": "low"}

_HOST = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})$")
_PKG = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.+_~:-]{0,127}$")
_VER = re.compile(r"^[A-Za-z0-9.+~:_-]{1,128}$")
_KB = re.compile(r"^(?:KB)?(\d{6,8})$", re.I)
_CVE = re.compile(r"^CVE-\d{4}-\d{4,}$")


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
