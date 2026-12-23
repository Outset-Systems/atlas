from urllib.parse import urlsplit

import premises
import schema

KINDS = schema.UPSTREAM_KINDS
FEEDS = schema.UPSTREAM_FEEDS
FIXED_PAGES = {"github": "https://www.githubstatus.com",
               "cloudflare": "https://www.cloudflarestatus.com"}

_STANDS_READS = ("nodes", "premises", "racks", "rack", "rack_rear", "vms")


def _rows(data, key):
    rows = data.get(key) if isinstance(data, dict) else None
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _has_id(row):
    return isinstance(row.get("id"), str) and bool(row["id"].strip())


def charted(data):
    out, seen = [], set()
    for row in _rows(data, "upstreams"):
        if _has_id(row) and row["id"] not in seen:
            seen.add(row["id"])
            out.append(row)
    return out


def by_id(data):
    return {row["id"]: row for row in charted(data)}


def names(data):
    return {uid: (row["name"].strip() if isinstance(row.get("name"), str) else "") or uid
            for uid, row in by_id(data).items()}


def keep_charted(view):
    if isinstance(view.get("upstreams"), list):
        view["upstreams"] = [row for row in _rows(view, "upstreams") if _has_id(row)]
    known = by_id(view)
    for section, field in (("premises", "depends_on"), ("nodes", "upstreams")):
        for row in _rows(view, section):
            if field in row:
                row[field] = _named(row[field], known)
    return view


def polled(data):
    return [row for row in charted(data) if row.get("poll") is True]


def _clean(text):
    return not any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in text)


def valid_page(value):
    if not isinstance(value, str) or not value.startswith("https://") or not _clean(value):
        return False
    if any(c in value for c in "?#@\\"):
        return False
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return False
    host = parts.hostname
    return (bool(host) and port is None and parts.path in ("", "/")
            and parts.netloc.lower() in (host, f"[{host}]"))


def page_of(entry):
    if not isinstance(entry, dict):
        return ""
    feed = entry.get("feed")
    if isinstance(feed, str) and feed in FIXED_PAGES:
        return FIXED_PAGES[feed]
    if feed == "statuspage" and valid_page(entry.get("page")):
        return entry["page"].rstrip("/")
    return ""


def components_of(entry):
    raw = entry.get("components") if isinstance(entry, dict) else None
    if not isinstance(raw, list):
        return []
    return [c.strip() for c in raw if isinstance(c, str) and c.strip()]


def _probe_shape(value):
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text or not _clean(text):
        return None
    try:
        parts = urlsplit(text)
        port = parts.port
    except ValueError:
        return None
    scheme = parts.scheme.lower()
    if scheme in ("http", "https"):
        if parts.username is not None or parts.password is not None:
            return None
        return ("http", text, "", 0) if parts.hostname else None
    if scheme != "tcp" or not parts.hostname or not port:
        return None
    if parts.path or parts.query or parts.fragment or parts.username is not None:
        return None
    return ("tcp", "", parts.hostname, port)


def _refused(host):
    import watch
    return watch.refused_host(host)


def _userinfo(value):
    if not isinstance(value, str):
        return False
    try:
        parts = urlsplit(value.strip())
        return parts.username is not None or parts.password is not None
    except ValueError:
        return "@" in value


def probe_of(entry):
    shape = _probe_shape(entry.get("probe") if isinstance(entry, dict) else None)
    if shape is None:
        return None
    host = shape[2] or urlsplit(shape[1]).hostname
    return None if _refused(host) else shape


def _named(value, known):
    out = []
    for uid in schema.as_list(value):
        if isinstance(uid, str) and uid in known and uid not in out:
            out.append(uid)
    return out


def own(data):
    known = set(by_id(data))
    out = {}
    for node in _rows(data, "nodes"):
        if not _has_id(node):
            continue
        ids = _named(node.get("upstreams"), known)
        if ids:
            out[node["id"]] = ids
    return out


def relies(data):
    ids = [row["id"] for row in charted(data)]
    out = {uid: {"sites": [], "by_site": {}, "places": []} for uid in ids}
    if not out:
        return out
    known = set(ids)
    rows = [p for p in _rows(data, "premises") if isinstance(p.get("id"), str)]
    listed = {p["id"]: _named(p.get("depends_on"), known) for p in rows}
    view = {key: (data.get(key) if isinstance(data.get(key), list) else [])
            for key in _STANDS_READS}
    lines = {}

    def line(pid):
        if pid not in lines:
            lines[pid] = premises.lineage(view, pid)
        return lines[pid]

    sites = {uid: set() for uid in ids}
    for p in rows:
        for uid in listed[p["id"]]:
            top = line(p["id"])
            if top:
                sites[uid].add(top[0])
    stands = premises.stands(view)
    owned = own(data)
    hosts = {uid: [] for uid in ids}
    homes = {}
    for node in _rows(data, "nodes"):
        if not _has_id(node) or node.get("planned"):
            continue
        hid = node["id"]
        where = line(stands[hid]) if isinstance(stands.get(hid), str) else []
        names = list(owned.get(hid, []))
        for pid in where:
            names += [uid for uid in listed.get(pid, []) if uid not in names]
        for uid in names:
            if hid in hosts[uid]:
                continue
            hosts[uid].append(hid)
            if where:
                sites[uid].add(where[0])
                homes.setdefault(uid, {}).setdefault(where[0], []).append(hid)
    order = [p["id"] for p in rows]
    for uid in ids:
        ranked = [pid for pid in dict.fromkeys(order) if pid in sites[uid]]
        mine = homes.get(uid, {})
        out[uid] = {"sites": ranked,
                    "by_site": {s: mine[s] for s in ranked if s in mine},
                    "places": sorted(hosts[uid])}
    return out


def problems(data):
    hosts = {n["id"] for n in _rows(data, "nodes") if isinstance(n.get("id"), str)}
    stubs = {s["id"] for s in _rows(data, "stubs") if isinstance(s.get("id"), str)}
    out = []
    for row in charted(data):
        label = f"upstream {row['id']!r}"
        if row["id"] in hosts:
            out.append(f"{label}: id {row['id']!r} is also a host's id; one id would name two things")
        elif row["id"] in stubs:
            out.append(f"{label}: id {row['id']!r} is also a stub's id; one id would name two things")
        feed, page = row.get("feed"), row.get("page")
        if feed == "statuspage" and not valid_page(page):
            out.append(f"{label}: a statuspage feed needs its page as https://host, "
                       "nothing after it")
        elif feed == "statuspage" and _refused(urlsplit(page).hostname):
            out.append(f"{label}: page may not ask a link-local or metadata address")
        elif feed != "statuspage" and page not in (None, ""):
            out.append(f"{label}: page is read only with a statuspage feed; "
                       f"its feed is {feed or 'blank'}")
        probe = row.get("probe")
        if probe not in (None, ""):
            if _userinfo(probe):
                out.append(f"{label}: probe carries a user name or password; a check sends none")
            elif _probe_shape(probe) is None:
                out.append(f"{label}: probe {probe!r} is not https://, http:// or tcp://host:port")
            elif probe_of(row) is None:
                out.append(f"{label}: probe {probe!r} may not ask a link-local or metadata address")
        has_feed = isinstance(feed, str) and feed in FEEDS and bool(feed)
        if row.get("poll") is True and not has_feed and probe_of(row) is None:
            out.append(f"{label}: poll is on, but it has no feed and no probe to ask")
    return out
