import json
import logging
import os
import re

log = logging.getLogger("atlas.data.chartpacks")

DEFAULT_PACKS = ("containers", "llm", "patch", "crowdsec", "hosts", "traefik", "ssh")

KINDS = ("series", "bars", "stat", "table")
UNITS = ("pct", "bytes", "bps", "count")
SOURCES = ("prom", "loki")
PACK_FIELDS = {"id", "version", "title", "for", "needs", "note", "fragments", "charts"}
CHART_FIELDS = {"key", "title", "kind", "unit", "source", "window", "max_window",
                "limit", "admin", "grafana", "order", "queries"}

MAX_FILE_BYTES = 256 * 1024
MAX_OPERATOR_PACKS = 20
MAX_CHARTS = 40
MAX_QUERIES = 6
MAX_QUERY_CHARS = 2000
MAX_FRAGMENTS = 20
MAX_LIMIT = 50

_ID = re.compile(r"^[a-z][a-z0-9_]{1,30}\Z")
_KEY = re.compile(r"^[a-z][a-z0-9_]{0,30}\.[a-z][a-z0-9_]{0,40}\Z")
_FRAGMENT_NAME = re.compile(r"^[a-z][a-z0-9_]{0,40}\Z")
_TOKEN = re.compile(r"<<([^<>]*)>>")
_FOREIGN_TOKENS = ("$__rate_interval", "$__interval", "$__auto")


class PackError(ValueError):
    pass


def shipped_dir():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "chartpacks")


def operator_dir():
    import settings
    return os.path.join(settings.data_dir(), "chartpacks")


def _text(value, limit):
    return isinstance(value, str) and 0 < len(value.strip()) <= limit


def _expand(query, fragments, builtins, where):
    def put(match):
        name = match.group(1)
        if name in fragments:
            return fragments[name]
        if name in builtins:
            return builtins[name]
        raise PackError(f"{where}: <<{name}>> is not one of this pack's fragments or a built-in one")
    return _TOKEN.sub(put, query)


def _chart(raw, pack_id, operator, fragments, builtins, windows):
    if not isinstance(raw, dict):
        raise PackError("a chart must be an object")
    key = raw.get("key")
    if not (isinstance(key, str) and _KEY.match(key)):
        raise PackError("a chart's key is two lower-case words joined by a dot, like nginx.requests")
    where = f"chart {key}"
    unknown = sorted(set(raw) - CHART_FIELDS)
    if unknown:
        raise PackError(f"{where}: it has a field Atlas does not know ({', '.join(unknown)})")
    if operator and not key.startswith(pack_id + "."):
        raise PackError(f"{where}: in your own pack every key starts with the pack's id and a dot ({pack_id}.)")
    if not _text(raw.get("title"), 80):
        raise PackError(f"{where}: its title is text of at most 80 characters")
    if raw.get("kind") not in KINDS:
        raise PackError(f"{where}: its kind is one of {', '.join(KINDS)}")
    if raw.get("unit") not in UNITS:
        raise PackError(f"{where}: its unit is one of {', '.join(UNITS)}")
    if raw.get("source") not in SOURCES:
        raise PackError(f"{where}: its source is prom or loki")
    if raw.get("window") not in windows:
        raise PackError(f"{where}: its window is one of {', '.join(windows)}")
    if "max_window" in raw and raw["max_window"] not in windows:
        raise PackError(f"{where}: its max_window is one of {', '.join(windows)}")
    limit = raw.get("limit")
    if "limit" in raw and not (type(limit) is int and 1 <= limit <= MAX_LIMIT):
        raise PackError(f"{where}: its limit is a whole number from 1 to {MAX_LIMIT}")
    if "admin" in raw and not isinstance(raw["admin"], bool):
        raise PackError(f"{where}: admin is true or false")
    if "order" in raw and type(raw["order"]) is not int:
        raise PackError(f"{where}: order is a whole number")
    grafana = raw.get("grafana")
    if grafana is not None and not (
            isinstance(grafana, list) and len(grafana) == 2 and _text(grafana[0], 80)
            and type(grafana[1]) is int):
        raise PackError(f"{where}: grafana is a dashboard uid and a panel number, or left out")
    queries = raw.get("queries")
    if not (isinstance(queries, list) and 1 <= len(queries) <= MAX_QUERIES):
        raise PackError(f"{where}: it needs from 1 to {MAX_QUERIES} queries")
    built = []
    for pair in queries:
        if not (isinstance(pair, list) and len(pair) == 2
                and isinstance(pair[0], str) and isinstance(pair[1], str)):
            raise PackError(f"{where}: each query is a pair, the query and its legend")
        query, legend = pair
        if not query.strip() or len(query) > MAX_QUERY_CHARS:
            raise PackError(f"{where}: a query is text of at most {MAX_QUERY_CHARS} characters")
        if len(legend) > 120:
            raise PackError(f"{where}: a legend is at most 120 characters")
        foreign = [t for t in _FOREIGN_TOKENS if t in query]
        if foreign:
            raise PackError(f"{where}: {foreign[0]} is not substituted here; "
                            "the window tokens are $__ri, $__step and $__range")
        if raw["kind"] == "table" and "$__range" not in query:
            raise PackError(f"{where}: a table adds up the whole window, so its query needs $__range")
        built.append((_expand(query, fragments, builtins, where), legend))
    spec = {"title": raw["title"].strip(), "kind": raw["kind"], "unit": raw["unit"],
            "source": raw["source"], "window": raw["window"],
            "grafana": (grafana[0], grafana[1]) if grafana else None,
            "queries": built, "pack": pack_id}
    if "max_window" in raw:
        spec["max_window"] = raw["max_window"]
    if "limit" in raw:
        spec["limit"] = limit
    admin = raw.get("admin", operator)
    if admin:
        spec["admin"] = True
    return key, spec, raw.get("order")


def parse(raw, *, operator, builtins, windows):
    if not isinstance(raw, dict):
        raise PackError("a pack is one JSON object")
    unknown = sorted(set(raw) - PACK_FIELDS)
    if unknown:
        raise PackError(f"it has a field Atlas does not know ({', '.join(unknown)})")
    pack_id = raw.get("id")
    if not (isinstance(pack_id, str) and _ID.match(pack_id)):
        raise PackError("its id is lower-case letters, digits and underscores, starting with a letter")
    if type(raw.get("version")) is not int or raw["version"] < 1:
        raise PackError("its version is a whole number from 1")
    if not _text(raw.get("title"), 80):
        raise PackError("its title is text of at most 80 characters")
    for field, limit in (("for", 200), ("note", 600)):
        if field in raw and not _text(raw[field], limit):
            raise PackError(f"its `{field}` is text of at most {limit} characters")
    fragments = raw.get("fragments", {})
    if not (isinstance(fragments, dict) and len(fragments) <= MAX_FRAGMENTS
            and all(isinstance(k, str) and _FRAGMENT_NAME.match(k)
                    and isinstance(v, str) and 0 < len(v) <= MAX_QUERY_CHARS
                    for k, v in fragments.items())):
        raise PackError(f"its fragments are at most {MAX_FRAGMENTS} named pieces of text, "
                        f"each of at most {MAX_QUERY_CHARS} characters")
    taken = sorted(set(fragments) & set(builtins))
    if taken:
        raise PackError(f"a fragment may not take a built-in one's name ({', '.join(taken)})")
    charts = raw.get("charts")
    if not (isinstance(charts, list) and 1 <= len(charts) <= MAX_CHARTS):
        raise PackError(f"it needs from 1 to {MAX_CHARTS} charts")
    out, seen = [], set()
    for entry in charts:
        key, spec, order = _chart(entry, pack_id, operator, fragments, builtins, windows)
        if key in seen:
            raise PackError(f"chart {key}: the key is used twice in this pack")
        seen.add(key)
        out.append((key, spec, order))
    needs = sorted({spec["source"] for _, spec, _ in out})
    if "needs" in raw and raw["needs"] != needs:
        raise PackError(f"its `needs` says {raw['needs']} but its charts ask {needs}")
    return {"id": pack_id, "version": raw["version"], "title": raw["title"].strip(),
            "for": raw.get("for", ""), "note": raw.get("note", ""), "needs": needs, "charts": out}


def _read(path, **how):
    if os.path.getsize(path) > MAX_FILE_BYTES:
        raise PackError(f"it is larger than {MAX_FILE_BYTES // 1024} KB")
    try:
        with open(path, encoding="utf-8") as f:
            raw = json.load(f)
    except (OSError, UnicodeDecodeError) as e:
        raise PackError(f"it could not be read ({type(e).__name__})") from None
    except ValueError:
        raise PackError("it is not JSON") from None
    return parse(raw, **how)


def _files(folder):
    try:
        return sorted(n for n in os.listdir(folder) if n.endswith(".json"))
    except OSError:
        return []


def chosen(raw, shipped_ids):
    text = (raw or "").strip()
    if not text:
        return [p for p in DEFAULT_PACKS if p in shipped_ids]
    if text.lower() == "all":
        return [p for p in DEFAULT_PACKS if p in shipped_ids] + \
               sorted(set(shipped_ids) - set(DEFAULT_PACKS))
    out = []
    for part in text.split(","):
        pid = part.strip().lower()
        if not pid or pid in out:
            continue
        if pid in shipped_ids:
            out.append(pid)
        else:
            log.warning("chart packs: ATLAS_CHART_PACKS names %r, which is not a pack Atlas ships", pid[:40])
    return out


def load(*, builtins, windows, choice=None, shipped=None, operator=None):
    shipped = shipped_dir() if shipped is None else shipped
    operator = operator_dir() if operator is None else operator
    packs, problems = [], []

    def take(folder, name, origin):
        try:
            pack = _read(os.path.join(folder, name), operator=origin == "yours",
                         builtins=builtins, windows=windows)
        except PackError as e:
            problems.append({"file": name, "origin": origin, "why": str(e)})
            (log.error if origin == "shipped" else log.warning)(
                "chart packs: %s pack %s was left out: %s", origin, name, e)
            return None
        except Exception as e:
            problems.append({"file": name, "origin": origin,
                             "why": f"it could not be read ({type(e).__name__})"})
            log.error("chart packs: %s pack %s was left out: %s", origin, name, type(e).__name__)
            return None
        return {**pack, "origin": origin, "file": name}

    for name in _files(shipped):
        pack = take(shipped, name, "shipped")
        if pack is None:
            continue
        if any(p["id"] == pack["id"] for p in packs):
            problems.append({"file": name, "origin": "shipped", "why": "its id is used by another pack"})
            continue
        packs.append(pack)
    if not packs:
        problems.append({"file": "chartpacks", "origin": "shipped",
                         "why": "none of the packs Atlas ships could be read"})
        log.error("chart packs: none of the shipped packs could be read from %s", shipped)
    shipped_ids = [p["id"] for p in packs]
    on = chosen(choice, shipped_ids)
    for p in packs:
        p["on"] = p["id"] in on

    reserved = set(shipped_ids) | {k.split(".", 1)[0] for p in packs for k, _, _ in p["charts"]}
    for n, name in enumerate(_files(operator)):
        if n >= MAX_OPERATOR_PACKS:
            problems.append({"file": name, "origin": "yours",
                             "why": f"at most {MAX_OPERATOR_PACKS} packs of your own are read"})
            continue
        pack = take(operator, name, "yours")
        if pack is None:
            continue
        if pack["id"] in reserved or any(p["id"] == pack["id"] for p in packs):
            problems.append({"file": name, "origin": "yours",
                             "why": f"the id {pack['id']} is already used; give your pack another"})
            continue
        pack["on"] = True
        packs.append(pack)

    rank = {pid: i for i, pid in enumerate(on)}
    rows = []
    for p in packs:
        if not p["on"]:
            continue
        for at, (key, spec, order) in enumerate(p["charts"]):
            rows.append((order is None, order if order is not None else 0,
                         rank.get(p["id"], len(rank)), p["id"], at, key, spec))
    catalogue = {}
    for *_, key, spec in sorted(rows, key=lambda r: r[:5]):
        catalogue.setdefault(key, spec)
    return {"catalogue": catalogue, "packs": packs, "problems": problems}


def summary(loaded):
    return {
        "packs": [{"id": p["id"], "title": p["title"], "for": p["for"], "note": p["note"],
                   "version": p["version"], "needs": p["needs"], "origin": p["origin"],
                   "on": p["on"],
                   "charts": [{"key": k, "title": s["title"], "source": s["source"],
                               "admin": bool(s.get("admin"))} for k, s, _ in p["charts"]]}
                  for p in loaded["packs"]],
        "problems": [dict(p) for p in loaded["problems"]],
    }
