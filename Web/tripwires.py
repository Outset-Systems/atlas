import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import time
from datetime import date, datetime, timezone
from urllib.parse import parse_qs, urlsplit

import envnames
import events
import schema
import settings
from ingest import _RateLimiter
from jsonio import iso_utc
from jsonstore import JsonStore
from engines.base import STONE_STATES

log = logging.getLogger("atlas.live.tripwires")

MAX_BYTES = 64 * 1024
RATE_LIMIT = 60
CAP = 200
LIT_HOURS = 24
COALESCE_SECONDS = 600
RECENT_PER_TRIPWIRE = 10
UNMATCHED_SHOWN = 20
SECRET_MIN = 16
SOURCES = ("opencanary", "canarytokens", "generic")
KEY_PLACEHOLDER = "YOUR-WEBHOOK-KEY"
REPLAY_WINDOW = 24 * 3600
SIGNED_SKEW = 300
SEEN_CAP = 4096
SENDERS_CAP = 32
SENDER_NAME_CAP = 64
BEAT_MIN, BEAT_MAX = 60, 7 * 86400
_KEY_LABEL = b"atlas-tripwires-key/v1"

limiter = _RateLimiter(limit=RATE_LIMIT, window=60.0)


def secret():
    value = envnames.secret("ATLAS_TRIPWIRES_SECRET")
    if value and len(value) < SECRET_MIN:
        log.warning("ATLAS_TRIPWIRES_SECRET is shorter than %d characters; ignored", SECRET_MIN)
        return ""
    return value


def webhook_key(secret_value=None):
    s = secret() if secret_value is None else secret_value
    if not s:
        return ""
    return "atlas_tw_" + hmac.new(s.encode("utf-8"), _KEY_LABEL, hashlib.sha256).hexdigest()[:48]


def enabled():
    if (envnames.env("ATLAS_TRIPWIRES_WEBHOOK") or "").strip() != "1":
        return False
    return bool(secret()) or settings.multi_site_db()


def state_path():
    return envnames.env("ATLAS_TRIPWIRES_STATE") or os.path.join(
        os.path.dirname(settings.EVENTS_PATH) or ".", "tripwires.json")


def require_time():
    return (envnames.env("ATLAS_TRIPWIRES_REQUIRE_TIME") or "").strip() == "1"


def _shape_state(raw):
    raw = raw if isinstance(raw, dict) else {}
    part = lambda key: raw.get(key) if isinstance(raw.get(key), dict) else {}
    return {"sources": {k: v for k, v in part("sources").items()
                        if k in SOURCES and isinstance(v, dict)},
            "seen": {k: int(v) for k, v in part("seen").items()
                     if isinstance(k, str) and isinstance(v, (int, float))
                     and not isinstance(v, bool)},
            "senders": {k: v for k, v in part("senders").items()
                        if isinstance(k, str) and isinstance(v, dict)}}


_STATE = JsonStore(state_path, _shape_state)


def _refuse(message, status):
    from flask import jsonify
    return jsonify({"error": message}), status


def authenticate(raw, stores=True):
    from flask import request

    s = secret()
    signature = request.headers.get("X-Atlas-Signature")
    if signature is not None:
        if not s:
            return None, _refuse("signatures are not configured (no ATLAS_TRIPWIRES_SECRET)", 401)
        signed = raw
        stamp = request.headers.get("X-Atlas-Timestamp")
        if stamp is not None:
            if _stamp(stamp) is None:
                return None, _refuse("bad X-Atlas-Timestamp (Unix seconds expected)", 401)
            signed = stamp.strip().encode("ascii") + b"." + raw
        want = "sha256=" + hmac.new(s.encode("utf-8"), signed, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want.encode(), signature.strip().lower().encode()):
            (log.warning if stores else log.debug)("tripwires: bad signature from %s", request.remote_addr)
            return None, _refuse("bad signature", 401)
        return "hmac", None

    import security
    given = security.bearer_token(request) or (request.args.get("key") or "").strip()
    if not given:
        return None, _refuse("missing credential (bearer key, ?key=, or X-Atlas-Signature)", 401)

    key = webhook_key(s)
    if key and hmac.compare_digest(key.encode(), given.encode()):
        return "key", None

    if stores and settings.multi_site_db():
        from store import session_scope
        from store.tokens import verify_token
        with session_scope() as session:
            site, row, err = verify_token(session, given, scope="tripwires")
            if err == "revoked":
                log.warning("tripwires: revoked token %s from %s", row.id, request.remote_addr)
                return None, _refuse("token revoked", 401)
            if err == "scope":
                return None, _refuse("token lacks the 'tripwires' scope", 403)
            if err is None:
                if site is None or site.slug != settings.SITE_SLUG:
                    return None, _refuse("token is not valid for this site", 403)
                return f"token:{row.id}", None
    (log.warning if stores else log.debug)("tripwires: unknown credential from %s", request.remote_addr)
    return None, _refuse("unknown credential", 401)


def _stamp(value):
    text = str(value or "").strip()
    return int(text) if text.isascii() and text.isdigit() and len(text) <= 12 else None


def signed_stamp(credential):
    from flask import request
    if credential != "hmac":
        return None
    return _stamp(request.headers.get("X-Atlas-Timestamp"))


_SPACE = re.compile(r"[\t\n\r]")
_STRIP = re.compile(r"[\x00-\x1f\x7f<>&\"'`\\\u200b-\u200f\u202a-\u202e\u2066-\u2069]")


def clean(value, cap=CAP):
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        value = str(value)
    if not isinstance(value, str):
        return None
    value = " ".join(_STRIP.sub("", _SPACE.sub(" ", value[:cap * 4])).split())
    return value[:cap] or None


def clean_ip(value):
    if not isinstance(value, str) or not value or len(value) > 64:
        return None
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return None


def clean_port(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if isinstance(value, int) and 0 < value < 65536:
        return value
    return None


_TIME_FORMATS = ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M:%S (UTC)")


def parse_time(value):
    if not isinstance(value, str) or not value or len(value) > 40:
        return None
    text = value.strip()
    dt = None
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        for fmt in _TIME_FORMATS:
            try:
                dt = datetime.strptime(text, fmt)
                break
            except ValueError:
                continue
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    epoch = dt.timestamp()
    if epoch > time.time() + 86400 or dt.year < 2000:
        return None
    return iso_utc(epoch)


def parse_body(raw):
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return None
    try:
        obj = json.loads(text)
    except (ValueError, RecursionError):
        obj = None
        if "=" in text and not text.lstrip().startswith(("{", "[")):
            try:
                form = parse_qs(text, max_num_fields=50, strict_parsing=True)
            except ValueError:
                return None
            obj = {k: v[0] for k, v in form.items() if v}
    return obj if isinstance(obj, dict) else None


OPENCANARY_LOGTYPES = {
    1000: "boot", 1001: "message", 1002: "debug", 1003: "error", 1004: "ping",
    1005: "config saved", 1006: "example",
    2000: "FTP login attempt", 2001: "FTP auth attempt",
    3000: "HTTP GET", 3001: "HTTP login attempt", 3002: "HTTP unimplemented method",
    3003: "HTTP redirect",
    4000: "SSH new connection", 4001: "SSH version sent", 4002: "SSH login attempt",
    5000: "SMB file open", 5001: "port scan (SYN)", 5002: "port scan (nmap OS)",
    5003: "port scan (nmap NULL)", 5004: "port scan (nmap XMAS)", 5005: "port scan (nmap FIN)",
    6001: "telnet login attempt", 6002: "telnet connection",
    7001: "HTTP proxy login attempt", 8001: "MySQL login attempt",
    9001: "MSSQL login (SQL auth)", 9002: "MSSQL login (Windows auth)",
    9003: "MySQL connection", 10001: "TFTP", 11001: "NTP monlist", 12001: "VNC",
    13001: "SNMP command", 14001: "RDP", 15001: "SIP request", 16001: "git clone",
    17001: "Redis command", 18001: "TCP banner connection", 18002: "TCP banner keep-alive",
    18003: "TCP banner secret received", 18004: "TCP banner data (keep-alive)",
    18005: "TCP banner data", 19001: "LLMNR query response", 20001: "MongoDB login attempt",
}
OPENCANARY_CONTACT = range(1000, 1007)
CANARYTOKENS_TEST_TOKEN = "a+test+token"


def _reading(source, keys, signal=None, src=None, port=None, sent_at=None,
             contact_only=False, label=None):
    keys = [(field, v) for field, v in keys if v]
    return {"source": source, "keys": keys, "signal": clean(signal, 80),
            "src": src, "port": port, "sent_at": sent_at, "contact_only": contact_only,
            "label": clean(label) or (keys[0][1] if keys else None)}


def _opencanary(p):
    rec = p
    if "logtype" not in p and isinstance(p.get("message"), str):
        try:
            rec = json.loads(p["message"])
        except (ValueError, RecursionError):
            return None
    if not isinstance(rec, dict) or "logtype" not in rec:
        return None
    try:
        logtype = int(rec.get("logtype"))
    except (TypeError, ValueError):
        return None
    node = clean(rec.get("node_id"))
    dst = clean(rec.get("dst_host"), 64)
    port = clean_port(rec.get("dst_port"))
    keys = []
    if port:
        keys += [("sensor", node and f"{node}:{port}"), ("sensor", dst and f"{dst}:{port}")]
    keys += [("sensor", node), ("sensor", dst), ("id", node)]
    return _reading("opencanary", keys,
                    signal=OPENCANARY_LOGTYPES.get(logtype, f"logtype {logtype}"),
                    src=clean_ip(rec.get("src_host")), port=port,
                    sent_at=parse_time(rec.get("utc_time") or rec.get("local_time")),
                    contact_only=logtype in OPENCANARY_CONTACT,
                    label=node or dst)


def _canarytokens(p):
    if not ("manage_url" in p or ("token" in p and "channel" in p)):
        return None
    token, memo = clean(p.get("token")), clean(p.get("memo"))
    signal = " ".join(x for x in (clean(p.get("channel"), 40), clean(p.get("token_type"), 40)) if x)
    return _reading("canarytokens",
                    [("sensor", token), ("id", memo), ("sensor", memo)],
                    signal=signal or "canarytoken", src=clean_ip(p.get("src_ip")),
                    sent_at=parse_time(p.get("time")),
                    contact_only=p.get("token") == CANARYTOKENS_TEST_TOKEN,
                    label=token)


def _heartbeat(p):
    name, every = clean(p.get("heartbeat"), SENDER_NAME_CAP), p.get("interval")
    if not isinstance(p.get("heartbeat"), str) or not name:
        return None
    if isinstance(every, bool) or not isinstance(every, int) or every < 0:
        return None
    out = _reading("generic", [], signal="heartbeat", sent_at=parse_time(p.get("at")),
                   contact_only=True, label=name)
    out["beat"] = {"sender": name, "interval": every and min(max(every, BEAT_MIN), BEAT_MAX)}
    return out


def _generic(p):
    if "tripwire_id" not in p:
        return _heartbeat(p) if "heartbeat" in p else None
    tid = clean(p.get("tripwire_id"))
    return _reading("generic", [("id", tid), ("sensor", tid)],
                    signal=p.get("kind") or "trip", src=clean_ip(p.get("src")),
                    port=clean_port(p.get("port")), sent_at=parse_time(p.get("at")),
                    contact_only=p.get("kind") == "ping", label=tid)


def interpret(payload):
    if not isinstance(payload, dict):
        return None
    for reader in (_generic, _opencanary, _canarytokens):
        out = reader(payload)
        if out is not None:
            return out
    return None


def match(reading, stones):
    by = {"id": {}, "sensor": {}}
    for s in stones or []:
        if not isinstance(s, dict) or not s.get("id"):
            continue
        by["id"].setdefault(str(s["id"]).strip().lower(), s)
        if isinstance(s.get("sensor"), str) and s["sensor"].strip():
            by["sensor"].setdefault(s["sensor"].strip().lower(), s)
    for field, value in reading["keys"]:
        hit = by[field].get(str(value).strip().lower())
        if hit is not None:
            return hit
    return None


def gravity_for(stone):
    if stone is None or stone.get("zone") != "wan":
        return "grave"
    return {"critical": "grave", "high": "grave", "medium": "warn"}.get(
        stone.get("severity"), "quiet")


def _epoch(iso):
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return 0.0


REFUSALS = {
    "repeat": ("repeats", None),
    "stale": ("stale", ("the message's own time is too old (or its signed timestamp too far "
                        "from this clock) to tell from a replay; refused and counted", 409)),
    "untimed": ("untimed", ("this message must carry a time: sign it with "
                            "X-Atlas-Timestamp, or give the body its own time", 422)),
}


def admit(reading, raw, stamp=None):
    now = time.time()
    sent = _epoch(reading["sent_at"]) if reading.get("sent_at") else None
    if stamp is None and sent is None and not (reading.get("beat") or require_time()):
        return None, None
    with _STATE.locked():
        state = _STATE.load()
        seen = {k: v for k, v in state["seen"].items() if v > now}
        digest = reason = None
        if stamp is None and sent is None:
            reason = "untimed"
        elif abs(now - stamp) > SIGNED_SKEW if stamp is not None else sent < now - REPLAY_WINDOW:
            reason = "stale"
        else:
            prefix = b"" if stamp is None else str(stamp).encode() + b"."
            digest = hashlib.sha256(prefix + raw).hexdigest()[:32]
            if digest in seen:
                digest, reason = None, "repeat"
            else:
                seen[digest] = int(stamp + SIGNED_SKEW if stamp is not None
                                   else max(now, sent) + REPLAY_WINDOW) + 1
                long_lived = now + 2 * SIGNED_SKEW
                others = sorted((k for k in seen if k != digest),
                                key=lambda k: (seen[k] <= long_lived, seen[k]))
                for old in others[:max(0, len(seen) - SEEN_CAP)]:
                    del seen[old]
        if reason:
            row = state["sources"].setdefault(reading["source"], {})
            counter = REFUSALS[reason][0]
            row[counter] = int(row.get(counter) or 0) + 1
            if reason != "repeat":
                row["last_refused"] = iso_utc(now)
            log.warning("tripwires: refused a %s message from %s", reason, reading["source"])
        state["seen"] = seen
        _STATE.save(state)
    return digest, reason


def forget(digest):
    if not digest:
        return
    with _STATE.locked():
        state = _STATE.load()
        if state["seen"].pop(digest, None) is not None:
            _STATE.save(state)


def touch(source, tripped, beat=None):
    now = iso_utc()
    promised = False
    with _STATE.locked():
        state = _STATE.load()
        row = state["sources"].setdefault(source, {})
        row["last_heard"] = now
        row["heard"] = int(row.get("heard") or 0) + 1
        if tripped:
            row["last_trip"] = now
            row["trips"] = int(row.get("trips") or 0) + 1
        if beat:
            senders, name = state["senders"], beat["sender"]
            if not beat["interval"]:
                senders.pop(name, None)
            elif name in senders or len(senders) < SENDERS_CAP:
                senders[name] = {"last_beat": now, "interval": beat["interval"]}
                promised = True
            else:
                log.warning("tripwires: %d senders already promised; a new one is heard, "
                            "not remembered", SENDERS_CAP)
        _STATE.save(state)
    return promised


def record(reading, stone):
    now = iso_utc()
    target = str(stone["id"]) if stone else "unmatched"
    sensor = reading["label"]
    with events.locked():
        store = events.load()
        for ev in reversed(store["events"][-200:]):
            trip = ev.get("trip") if ev.get("kind") == "tripwire" else None
            if not isinstance(trip, dict) or ev.get("ack"):
                continue
            if (ev.get("target") == target and trip.get("source") == reading["source"]
                    and trip.get("sensor") == sensor
                    and time.time() - _epoch(trip.get("last_at")) <= COALESCE_SECONDS):
                trip["count"] = min(int(trip.get("count") or 1) + 1, 10 ** 6)
                trip["last_at"] = now
                events.commit(store)
                return ev, True
        event = {
            "id": events.next_id(store), "at": now, "kind": "tripwire", "target": target,
            "name": (str(stone.get("name") or stone["id"])[:CAP] if stone else "unmatched trip"),
            "from": "quiet", "to": "tripped", "gravity": gravity_for(stone), "ack": None,
            "trip": {"source": reading["source"], "sensor": sensor,
                     "signal": reading["signal"], "src": reading["src"],
                     "port": reading["port"], "sent_at": reading["sent_at"],
                     "count": 1, "last_at": now},
        }
        store["events"].append(event)
        events.commit(store)
    log.warning("tripwire: %s tripped (%s)", target, reading["source"])
    return event, False


def is_trip(event):
    return isinstance(event, dict) and event.get("kind") == "tripwire"


def listing_without_trips(limit=100, visible=None, unacked_only=False,
                          visible_services=None, visible_rites=None, visible_upstreams=None):
    out = [events.for_viewer(e)
           for e in events.listing(limit=events.KEEP, visible=visible,
                                   unacked_only=unacked_only, visible_services=visible_services,
                                   visible_rites=visible_rites,
                                   visible_upstreams=visible_upstreams)
           if not is_trip(e)]
    return out[:limit]


def counts_without_trips(visible=None, visible_services=None, visible_rites=None, visible_upstreams=None):
    return events._counts(listing_without_trips(limit=events.KEEP, visible=visible,
                                                visible_services=visible_services,
                                                visible_rites=visible_rites, visible_upstreams=visible_upstreams))


_STONE_FIELDS = ("id", "name", "kind", "host", "zone", "severity", "placement",
                 "mimics", "planted", "expires", "sensor", "retired", "note")
_DECOY_STATES = tuple(sorted(STONE_STATES))


def _trip_view(ev):
    trip = ev.get("trip") or {}
    return {"event": ev.get("id"), "tripwire": None if ev.get("target") == "unmatched"
            else ev.get("target"), "name": ev.get("name"), "source": trip.get("source"),
            "signal": trip.get("signal"), "sensor": trip.get("sensor"),
            "src": trip.get("src"), "port": trip.get("port"), "at": ev.get("at"),
            "last_at": trip.get("last_at") or ev.get("at"), "sent_at": trip.get("sent_at"),
            "count": trip.get("count") or 1, "gravity": ev.get("gravity"),
            "ack": ev.get("ack")}


def _decoy(info):
    if not isinstance(info, dict) or info.get("state") not in _DECOY_STATES:
        return None
    return {"state": info["state"], "last_spoke": clean(info.get("last_spoke"), 40)}


def _expiry(value, today):
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return (date.fromisoformat(value.strip()) - today).days
    except ValueError:
        return None


def _latest(*isos):
    vals = [v for v in isos if isinstance(v, str) and v]
    return max(vals, key=_epoch) if vals else None


def _decoy_source(feed, stones_live):
    import integrations
    fs = feed.get("sources") or {}
    configured = ("deception" in integrations.enabled_sources()
                  and bool(integrations.get("ATLAS_DECOYS_URL")))
    out = {"configured": configured, "path": integrations.decoys_path(), "demo": False}
    if "deception" in fs:
        out["contact"] = "ok" if fs["deception"] == "ok" else "lost"
    elif configured:
        out["contact"] = "lost"
    elif fs.get("demo") == "ok" and stones_live:
        out["contact"], out["demo"] = "ok", True
    else:
        out["contact"] = "off"
    metric = (feed.get("metrics") or {}).get("unattributed_trips")
    out["unattributed"] = metric if isinstance(metric, (int, float)) else None
    out["last_trip"] = _latest(*[d["last_spoke"] for d in stones_live.values()
                                 if d and d["state"] != "silent"])
    return out


def lost_after(interval):
    return max(3 * interval, interval + 300)


def _webhook_source(now=None):
    now = time.time() if now is None else now
    whole = _STATE.load()
    state = whole["sources"]
    senders = {}
    for name, row in whole["senders"].items():
        try:
            every = int(row.get("interval"))
        except (TypeError, ValueError):
            continue
        senders[name] = {"last_beat": row.get("last_beat"), "interval": every,
                         "lost": now - _epoch(row.get("last_beat")) > lost_after(every)}
    lost = sorted(n for n, s in senders.items() if s["lost"])
    by = {name: {"last_heard": row.get("last_heard"), "last_trip": row.get("last_trip"),
                 "heard": int(row.get("heard") or 0), "trips": int(row.get("trips") or 0),
                 "repeats": int(row.get("repeats") or 0), "stale": int(row.get("stale") or 0),
                 "untimed": int(row.get("untimed") or 0),
                 "last_refused": row.get("last_refused"),
                 "lost": name == "generic" and bool(senders) and len(lost) == len(senders)}
          for name, row in state.items()}
    on = enabled()
    has_secret = bool(secret())
    last_heard = _latest(*[r["last_heard"] for r in by.values()])
    fresh = any(r["last_heard"] and not r["lost"] for r in by.values())
    contact = "off" if not on else "waiting" if not last_heard else "ok" if fresh else "lost"
    return {"configured": on, "contact": contact,
            "auth": {"signature": on and has_secret, "key": on and has_secret,
                     "token": on and settings.multi_site_db()},
            "last_heard": last_heard,
            "last_trip": _latest(*[r["last_trip"] for r in by.values()]),
            "refused": {k: sum(r[k] for r in by.values()) for k in ("repeats", "stale", "untimed")},
            "last_refused": _latest(*[r["last_refused"] for r in by.values()]),
            "senders": senders, "lost": lost,
            "by": by}


_SPEAKS_FOR = {"honeypot": ("opencanary", "generic"), "token": ("canarytokens", "generic")}


def _hearing(sources):
    w = sources["webhook"]
    by = w["by"] if w["contact"] == "ok" else {}
    out = {fam: any((by.get(n) or {}).get("last_heard") and not (by.get(n) or {}).get("lost")
                    for n in names)
           for fam, names in _SPEAKS_FOR.items()}
    out["decoys"] = sources["decoys"]["contact"] == "ok"
    return out


def overview(data, feed, now=None):
    now = time.time() if now is None else now
    cutoff = now - LIT_HOURS * 3600
    today = datetime.fromtimestamp(now, timezone.utc).date()
    stones = [s for s in (data.get("stones") or []) if isinstance(s, dict) and s.get("id")]
    ids = {str(s["id"]) for s in stones}
    live = {str(k): _decoy(v) for k, v in (feed.get("stones") or {}).items()}

    trips = [e for e in events.listing(limit=events.KEEP) if is_trip(e)]
    by_target, unmatched = {}, []
    for ev in trips:
        if ev.get("target") in ids:
            by_target.setdefault(ev["target"], []).append(ev)
        else:
            unmatched.append(ev)

    sources = {"decoys": _decoy_source(feed, {k: v for k, v in live.items() if v}),
               "webhook": _webhook_source(now)}
    heard_by = _hearing(sources)
    out_stones, counts = [], {"charted": len(stones), "lit": 0, "stirred": 0, "unheard": 0,
                              "unacked": 0, "unmatched": len(unmatched), "expired": 0}
    for s in stones:
        sid = str(s["id"])
        evs = by_target.get(sid, [])
        recent = [e for e in evs if _epoch((e.get("trip") or {}).get("last_at") or e.get("at")) >= cutoff]
        decoy = live.get(sid)
        unacked = sum(1 for e in evs if not e.get("ack"))
        lit = any(not e.get("ack") for e in evs) or bool(decoy and decoy["state"] == "speaking")
        stirred = not lit and (bool(recent) or bool(decoy and decoy["state"] == "stirred"))
        family = schema.stone_family(s)
        heard = bool(decoy) and heard_by["decoys"] or heard_by[family]
        state = "lit" if lit else ("stirred" if stirred else ("quiet" if heard else "unheard"))
        views = [_trip_view(e) for e in evs[:RECENT_PER_TRIPWIRE]]
        if decoy and decoy["state"] != "silent":
            views.insert(0, {"event": None, "tripwire": sid, "name": s.get("name"),
                             "source": "decoys", "signal": decoy["state"], "sensor": None,
                             "src": None, "port": None, "at": decoy["last_spoke"],
                             "last_at": decoy["last_spoke"], "sent_at": None, "count": 1,
                             "gravity": "grave" if decoy["state"] == "speaking" else "warn",
                             "ack": None})
        days = _expiry(s.get("expires"), today)
        row = {k: s.get(k) for k in _STONE_FIELDS}
        row["retired"] = bool(s.get("retired"))
        row.update({
            "family": family,
            "state": state, "lit": lit, "unacked": unacked,
            "trips_in_window": len(recent),
            "last_trip": _latest(*([(e.get("trip") or {}).get("last_at") for e in evs[:1]]
                                   + [decoy["last_spoke"] if decoy and decoy["state"] != "silent"
                                      else None])),
            "expires_in_days": days, "expired": days is not None and days < 0,
            "decoy": decoy, "trips": views,
        })
        counts["lit"] += lit
        counts["stirred"] += stirred
        counts["unheard"] += state == "unheard" and not row["retired"]
        counts["unacked"] += unacked
        counts["expired"] += row["expired"]
        out_stones.append(row)

    return {
        "generated": iso_utc(now), "lit_window_hours": LIT_HOURS,
        "tripwires": out_stones,
        "unmatched": [_trip_view(e) for e in unmatched[:UNMATCHED_SHOWN]],
        "sources": sources,
        "counts": counts,
    }


REPORT_DAYS = 7
_SENDER_WORD = {"opencanary": "OpenCanary", "canarytokens": "Canarytokens", "generic": "a script (generic)"}


def report_section(ov, now=None, trips=None):
    now = time.time() if now is None else now
    head = "## TRIPWIRES\n\n"
    stones = [s for s in ov.get("tripwires") or [] if not s.get("retired")]
    src = ov.get("sources") or {}
    hook, decoys = src.get("webhook") or {}, src.get("decoys") or {}
    if not stones and hook.get("contact") == "off" and decoys.get("contact") == "off":
        return head + "_No tripwire is charted and nothing listens for one._\n"
    lines = [head.rstrip("\n"), "", f"_as of {ov.get('generated') or iso_utc(now)}_", ""]
    week = now - REPORT_DAYS * 86400
    names = {str(s.get("id")): s.get("name") or str(s.get("id")) for s in ov.get("tripwires") or []}
    recent = [_trip_view(e) for e in trips or []
              if _epoch((e.get("trip") or {}).get("last_at") or e.get("at")) >= week]
    n = sum(int(t.get("count") or 1) for t in recent)
    named = sorted({names.get(str(t.get("tripwire")), "an unmatched trip") for t in recent})
    lines.append(f"- trips in the last {REPORT_DAYS} days: {n}" + (f" ({', '.join(named)})" if named else ""))
    c = ov.get("counts") or {}
    lit = [s.get("name") or s.get("id") for s in stones if s.get("lit")]
    lines.append(f"- {len(stones)} tripwire{'s' if len(stones) != 1 else ''} charted"
                 + (f"; lit, waiting for an acknowledgement: {', '.join(lit)}" if lit else "; none lit"))
    if c.get("expired"):
        lines.append(f"- {c['expired']} past {'its' if c['expired'] == 1 else 'their'} expiry date")
    heard = []
    for name, row in sorted((hook.get("by") or {}).items()):
        word = _SENDER_WORD.get(name, name)
        heard.append(f"{word} last heard {_day(row.get('last_heard'))}" if row.get("last_heard")
                     else f"{word} never heard")
    if hook.get("contact") == "off":
        heard.append("the webhook is off")
    elif not hook.get("by"):
        heard.append("the webhook is on and has heard no sender yet")
    heard.append({"ok": "the decoy feed answers", "lost": "the decoy feed does not answer",
                  "off": "no decoy feed"}.get(decoys.get("contact"), "no decoy feed"))
    lines.append("- listening: " + "; ".join(heard))
    unheard = [s.get("name") or s.get("id") for s in stones if s.get("state") == "unheard"]
    if unheard:
        lines.append(f"- nothing listens for: {', '.join(unheard)}: touched, they would show nothing")
    senders = hook.get("senders") or {}
    if senders:
        lines.append("- heartbeats: " + "; ".join(
            f"{name} every {s.get('interval')} s, " + ("LOST" if s.get("lost")
                                                       else f"last beat {_day(s.get('last_beat'))}")
            for name, s in sorted(senders.items())))
    elif hook.get("contact") == "ok":
        lines.append("- a webhook sender has no heartbeat: \"last heard\" is its last word, not proof it still listens")
    refused = hook.get("refused") or {}
    said = [f"{refused[k]} {word}" for k, word in (
        ("stale", "too old to tell from a replay"), ("repeats", "sent twice"),
        ("untimed", "with no time")) if refused.get(k)]
    if said:
        lines.append("- refused: " + ", ".join(said) + f" (last {_day(hook.get('last_refused'))})")
    return "\n".join(lines) + "\n"


def _day(iso):
    return str(iso or "")[:10] or "never"


def report_section_now(data, feed, now=None):
    try:
        trips = [e for e in events.listing(limit=events.KEEP) if is_trip(e)]
        return report_section(overview(data or {}, feed or {}, now), now, trips)
    except Exception as e:
        log.warning("tripwires: the report could not read them: %s", e)
        return "## TRIPWIRES\n\n_The tripwires could not be read just now: nothing is said of them._\n"


def _is_loopback(url):
    host = (urlsplit(url).hostname or "").lower()
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def setup(base_url):
    import integrations
    url = base_url.rstrip("/") + "/api/v2/ingest/tripwires"
    key_url = f"{url}?key={KEY_PLACEHOLDER}"
    db = settings.multi_site_db()
    handler = {
        "class": "opencanary.logger.WebhookHandler",
        "url": url,
        "method": "POST",
        "data": {"message": "%(message)s"},
        "status_code": 200,
        "headers": {"Authorization": f"Bearer {KEY_PLACEHOLDER}",
                    "Content-Type": "application/json"},
    }
    example = {"tripwire_id": "finance-doc", "at": iso_utc(), "kind": "opened"}
    return {
        "enabled": enabled(),
        "url": url,
        "loopback": _is_loopback(url),
        "backend": settings.DATA_BACKEND,
        "site": settings.SITE_SLUG,
        "secret_set": bool(secret()),
        "enable": ["ATLAS_TRIPWIRES_WEBHOOK=1", "ATLAS_TRIPWIRES_SECRET=YOUR-SECRET"],
        "key_command": "python cli.py tripwires-key",
        "compose_exec": "docker compose -f compose.public.yaml exec atlas",
        "token_command": (f"python cli.py token-issue --site {settings.SITE_SLUG} "
                          "--scopes tripwires --label opencanary") if db else None,
        "auth": [
            {"scheme": "bearer", "header": "Authorization",
             "value": f"Bearer {KEY_PLACEHOLDER}", "for": "opencanary"},
            {"scheme": "query", "url": key_url, "for": "canarytokens"},
            {"scheme": "signature", "header": "X-Atlas-Signature",
             "value": "sha256=HEX-HMAC-SHA256-OF-THE-RAW-BODY", "for": "generic"},
        ],
        "opencanary": {
            "handler_name": "Webhook",
            "handler": handler,
            "config": json.dumps({"logger": {"class": "PyLogger", "kwargs": {
                "formatters": {"plain": {"format": "%(message)s"}},
                "handlers": {"Webhook": handler}}}}, indent=2),
            "notes": [
                "Add the Webhook handler to logger.kwargs.handlers in opencanary.conf.",
                "Set the tripwire's `Reported as` to the canary's device.node_id, "
                "or node_id:port for one service.",
                "Boot and ping messages count as contact, not trips.",
            ],
        },
        "canarytokens": {
            "webhook_url": key_url,
            "notes": [
                "Paste the URL as the token's webhook. Canarytokens sends a test "
                "on save; it counts as contact, not a trip.",
                "Write the tripwire's id as the token's reminder, or put the "
                "token id in the tripwire's `Reported as`.",
            ],
        },
        "generic": {
            "example": example,
            "curl": (f"curl -X POST {url} -H 'Authorization: Bearer {KEY_PLACEHOLDER}' "
                     f"-H 'Content-Type: application/json' -d '{json.dumps(example)}'"),
        },
        "matching": [
            "generic: tripwire_id = a tripwire's id or its `Reported as`",
            "opencanary: `Reported as` = node_id:port, dst_host:port, node_id or "
            "dst_host; else id = node_id",
            "canarytokens: `Reported as` = the token id; else id or `Reported as` = the reminder",
            "anything else is an unmatched trip: still an event, never dropped",
        ],
        "decoys": {"setting": "ATLAS_DECOYS_PATH", "path": integrations.decoys_path(),
                   "default": integrations.DECOYS_PATH_DEFAULT},
    }
