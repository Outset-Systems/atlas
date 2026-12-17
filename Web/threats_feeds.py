import json
import logging
import math
import re
import urllib.parse

import outbound

log = logging.getLogger("atlas.live.threats.feeds")

USER_AGENT = "atlas-threats"
OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch"
OSV_VULN_URL = "https://api.osv.dev/v1/vulns/"
KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"

OSV_BATCH = 1000
OSV_BATCH_MAX_BYTES = 16 * 1024 * 1024
OSV_VULN_MAX_BYTES = 4 * 1024 * 1024
OSV_PAGES = 20
KEV_MAX_BYTES = 24 * 1024 * 1024
TIMEOUT = 30

SEVERITIES = ("critical", "high", "medium", "low")
_CVE = re.compile(r"^CVE-\d{4}-\d{4,}$")


class FeedError(RuntimeError):
    pass


def ecosystem(os_id, version_id, version=""):
    os_id = str(os_id or "").strip().lower()
    version_id = str(version_id or "").strip()
    if not re.fullmatch(r"[0-9][0-9.]*", version_id):
        return None
    if os_id == "ubuntu":
        lts = "LTS" in str(version or "") or (version_id.endswith(".04") and int(version_id.split(".")[0]) % 2 == 0)
        return f"Ubuntu:{version_id}:LTS" if lts else f"Ubuntu:{version_id}"
    if os_id == "debian":
        return f"Debian:{version_id.split('.')[0]}"
    return None


_W = {
    "AV": {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2},
    "AC": {"L": 0.77, "H": 0.44},
    "UI": {"N": 0.85, "R": 0.62},
    "CIA": {"H": 0.56, "L": 0.22, "N": 0.0},
}


def _roundup(x):
    whole = int(round(x * 100000))
    if whole % 10000 == 0:
        return whole / 100000.0
    return (math.floor(whole / 10000) + 1) / 10.0


def cvss3_score(vector):
    parts = dict(p.split(":", 1) for p in str(vector or "").split("/")[1:] if ":" in p)
    if not str(vector or "").startswith("CVSS:3"):
        return None
    try:
        changed = parts["S"] == "C"
        pr = {"N": 0.85, "L": 0.68 if changed else 0.62, "H": 0.5 if changed else 0.27}[parts["PR"]]
        av, ac, ui = _W["AV"][parts["AV"]], _W["AC"][parts["AC"]], _W["UI"][parts["UI"]]
        c, i, a = (_W["CIA"][parts[k]] for k in ("C", "I", "A"))
    except KeyError:
        return None
    iss = 1 - (1 - c) * (1 - i) * (1 - a)
    impact = 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 if changed else 6.42 * iss
    if impact <= 0:
        return 0.0
    exploit = 8.22 * av * ac * pr * ui
    return _roundup(min(1.08 * (impact + exploit) if changed else impact + exploit, 10))


def rating(score):
    if score is None:
        return None
    if score >= 9.0:
        return "critical"
    if score >= 7.0:
        return "high"
    if score >= 4.0:
        return "medium"
    return "low" if score > 0 else None


_UBUNTU_PRIORITY = {"critical": "critical", "high": "high", "medium": "medium",
                    "low": "low", "negligible": "low"}


def severity_of(record):
    best = None
    distro = None
    for s in record.get("severity") or []:
        if not isinstance(s, dict):
            continue
        if s.get("type") == "CVSS_V3":
            score = cvss3_score(s.get("score"))
            if score is not None and (best is None or score > best):
                best = score
        elif s.get("type") == "Ubuntu":
            distro = _UBUNTU_PRIORITY.get(str(s.get("score") or "").lower(), distro)
    if best is not None and rating(best):
        return rating(best), best
    return distro, None


def cves_of(record):
    seen = []
    for word in [record.get("id")] + list(record.get("aliases") or []) + list(record.get("upstream") or []):
        word = str(word or "")
        m = re.search(r"CVE-\d{4}-\d{4,}", word)
        if m and m.group(0) not in seen:
            seen.append(m.group(0))
    return seen


def fixes_of(record):
    out = {}
    for a in record.get("affected") or []:
        pkg = (a or {}).get("package") or {}
        eco, name = pkg.get("ecosystem"), pkg.get("name")
        if not eco or not name:
            continue
        fixed = None
        for r in a.get("ranges") or []:
            if (r or {}).get("type") != "ECOSYSTEM":
                continue
            for ev in r.get("events") or []:
                if isinstance(ev, dict) and ev.get("fixed"):
                    fixed = str(ev["fixed"])
        if fixed:
            out[f"{eco}|{name}"] = fixed
    return out


def compact(record):
    sev, cvss = severity_of(record)
    summary = str(record.get("summary") or record.get("details") or "").strip().split("\n")[0]
    return {"id": str(record.get("id") or ""), "modified": str(record.get("modified") or ""),
            "cves": cves_of(record), "severity": sev, "cvss": cvss,
            "summary": summary[:300], "fixes": fixes_of(record)}


def _post(url, body, max_bytes):
    return outbound.get_json_bounded(url, max_bytes=max_bytes, timeout=TIMEOUT, user_agent=USER_AGENT,
                                     data=json.dumps(body).encode("utf-8"),
                                     headers={"Content-Type": "application/json"})


def osv_ids(queries, post=_post, short=None):
    out = {}
    queries = list(dict.fromkeys(queries))
    pending = [(q, None) for q in queries]
    for _round in range(OSV_PAGES):
        if not pending:
            break
        more = []
        for start in range(0, len(pending), OSV_BATCH):
            part = pending[start:start + OSV_BATCH]
            asks = []
            for (e, n, v), token in part:
                ask = {"package": {"ecosystem": e, "name": n}, "version": v}
                if token:
                    ask["page_token"] = token
                asks.append(ask)
            try:
                answer = post(OSV_BATCH_URL, {"queries": asks}, OSV_BATCH_MAX_BYTES)
            except Exception as e:
                log.warning("OSV batch query failed: %s: %s", type(e).__name__, e)
                raise FeedError("OSV could not be asked about the packages.") from e
            results = answer.get("results") if isinstance(answer, dict) else None
            if not isinstance(results, list) or len(results) != len(part):
                raise FeedError("OSV answered a different number of questions than it was asked.")
            for (q, _token), r in zip(part, results):
                if not isinstance(r, dict) or not isinstance(r.get("vulns", []), list):
                    raise FeedError("OSV returned an unreadable package answer.")
                ids = out.setdefault(q, [])
                for v in r.get("vulns", []):
                    if not isinstance(v, dict) or not v.get("id"):
                        raise FeedError("OSV returned an advisory without an id.")
                    ids.append((str(v["id"]), str(v.get("modified") or "")))
                token = r.get("next_page_token")
                if token:
                    more.append((q, str(token)))
        pending = more
    if pending:
        log.warning("OSV had more than %d pages of advisories for %d package(s); kept what was read",
                    OSV_PAGES, len(pending))
        if short is not None:
            short.update(q for q, _token in pending)
    return {q: list(dict.fromkeys(ids)) for q, ids in out.items()}


def _get(url, max_bytes):
    return outbound.get_json_bounded(url, max_bytes=max_bytes, timeout=TIMEOUT, user_agent=USER_AGENT)


def osv_vuln(vid, get=_get):
    if not re.fullmatch(r"[A-Za-z0-9._:-]{3,80}", vid or ""):
        raise FeedError("That is not an advisory id.")
    try:
        record = get(OSV_VULN_URL + urllib.parse.quote(vid, safe=":"), OSV_VULN_MAX_BYTES)
        if not isinstance(record, dict) or record.get("id") != vid:
            raise FeedError("OSV did not return the requested advisory.")
        return compact(record)
    except FeedError:
        raise
    except Exception as e:
        log.warning("OSV advisory %s could not be read: %s: %s", vid, type(e).__name__, e)
        raise FeedError("An OSV advisory could not be read.") from e


def kev_catalog(get=_get):
    try:
        body = get(KEV_URL, KEV_MAX_BYTES)
    except Exception as e:
        log.warning("KEV catalogue could not be read: %s: %s", type(e).__name__, e)
        raise FeedError("The known-exploited catalogue could not be read.") from e
    out = []
    for v in (body or {}).get("vulnerabilities") or []:
        cve = str((v or {}).get("cveID") or "")
        if not _CVE.match(cve):
            continue
        out.append({"cve": cve, "date_added": str(v.get("dateAdded") or "")[:10],
                    "name": str(v.get("vulnerabilityName") or "")[:200],
                    "due": str(v.get("dueDate") or "")[:10]})
    if not out:
        raise FeedError("The known-exploited catalogue came back empty.")
    return out
