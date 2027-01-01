import json
import os

import api_tokens
import mcp_tools
import schema

CONTRACT = "2.7.0"

OPENAPI_PATH = "/api/v2/openapi.json"

_STRING = {"type": "string"}
TYPE_MAP = {
    "text": _STRING, "longtext": _STRING, "slug": _STRING, "ref": _STRING,
    "ip": _STRING, "cidr": _STRING, "color": _STRING, "path": _STRING,
    "url": _STRING, "link": _STRING, "date": _STRING, "datetime": _STRING,
    "select": _STRING,
    "bool": {"type": "boolean"},
    "int": {"type": "integer"},
    "number": {"type": "number"},
    "percent": {"type": "number"},
    "scalar": {"type": ["string", "number", "boolean"]},
    "strings": {"type": "array", "items": {"type": "string"}},
    "json": {},
    "objects": None,
    "object": None,
}

HIDDEN_SECTIONS = frozenset({"stones", "names"})
HIDDEN_FIELDS = {"nodes": frozenset({"accounts"}), "upstreams": frozenset({"page", "probe"})}

_ANY_OBJECT = {"type": "object", "additionalProperties": True}

_WHEN = {"type": "string", "description": "UTC, as `2026-11-09T21:14:03Z`."}
STAMPED = {"nodes": {"provenance": {
    "type": "object", "additionalProperties": True,
    "description": ("When this host was charted and whether a person has checked it. "
                    "Written by the server at each change. Absent on a host charted "
                    "before the map kept it: treat that as unknown. The names (who) are "
                    "kept too and are not sent to a token."),
    "properties": {
        "charted_at": _WHEN,
        "source": {"type": "string", "examples": ["hand", "survey", "unifi"],
                   "description": "`hand`, or the import that wrote it."},
        "changed_at": _WHEN,
        "reviewed": {"type": "boolean",
                     "description": "False until a person saves the host by hand."},
        "reviewed_at": _WHEN,
        "changed_since_review": {
            "type": "boolean",
            "description": ("Present and true when the host has changed since a person "
                            "reviewed it, most often because an import added to it. "
                            "`reviewed` stays true; what changed is unconfirmed until the "
                            "next review.")},
    }}}}


def _field(fld):
    kind = fld["type"]
    if kind == "objects":
        out = {"type": "array", "items": _entry(fld.get("of") or [])}
    elif kind == "object":
        out = _entry(fld.get("of") or [])
    else:
        out = dict(TYPE_MAP[kind])
    words = fld.get("help") or ""
    if fld.get("options"):
        out["examples"] = [o for o in fld["options"] if o != ""]
    if fld.get("ref"):
        words = (words + f" Names an entry in `{fld['ref']}`.").strip()
    if words:
        out["description"] = words
    return out


def _entry(fields, hidden=frozenset()):
    return {"type": "object", "additionalProperties": True,
            "properties": {f["name"]: _field(f) for f in fields if f["name"] not in hidden}}


def dataset_schema():
    props = {}
    for key in schema.FILE_ORDER:
        if key in HIDDEN_SECTIONS:
            continue
        if key == "signals":
            props[key] = _entry(schema.SIGNAL_FIELDS)
            props[key]["description"] = "Which monitor watches which host. Not the live feed."
            continue
        sec = schema.get(key)
        entry = _entry(sec["fields"], HIDDEN_FIELDS.get(key, frozenset()))
        entry["properties"].update(STAMPED.get(key, {}))
        if sec["kind"] == "object":
            props[key] = entry
        else:
            props[key] = {"type": "array", "items": entry}
        props[key]["description"] = f"The {sec['plural']}."
    return {
        "type": "object", "additionalProperties": True, "properties": props,
        "description": ("The whole map. No field is promised present: a hand-edited "
                        "dataset is served as it is, and keys the catalogue does not "
                        "know are kept. Hosts a token may not see are removed, with "
                        "everything that names them."),
    }


def _json(ref, description):
    return {"description": description,
            "content": {"application/json": {"schema": {"$ref": f"#/components/schemas/{ref}"}}}}


def _refusals(*extra):
    out = {"401": {"$ref": "#/components/responses/Unauthorized"},
           "403": {"$ref": "#/components/responses/Off"},
           "429": {"$ref": "#/components/responses/TooMany"}}
    for status in extra:
        out[status] = {"$ref": "#/components/responses/Unreadable"}
    return out


def _also_400(path, why):
    path["get"]["responses"]["400"] = _json("Unreadable", why)
    return path


def _get(op_id, summary, description, ok, parameters=None, extra=()):
    op = {"operationId": op_id, "summary": summary, "description": description,
          "responses": {"200": ok, **_refusals(*extra)}}
    if parameters:
        op["parameters"] = parameters
    return {"get": op}


_STATE = {"type": "string",
          "examples": ["healthy", "degraded", "down", "slumbering", "maintenance"]}
_BY_ID = {"type": "object", "additionalProperties": {
    "type": "object", "additionalProperties": True, "properties": {"state": _STATE}}}


def _roster_schema():
    text = {"type": ["string", "null"]}
    ids = {"type": "array", "items": {"type": "string"}}
    row = {
        "id": {"type": "string"},
        "name": text,
        "state": {"type": ["string", "null"], "examples": list(_STATE["examples"]),
                  "description": "The live state. Null is unknown, not healthy."},
        "cause": {**text, "description": (
            "What explains this host's fault, when something does: a host's id, or `up:<id>` for "
            "a down upstream (an outside service) that the host names.")},
        "zone": text,
        "zone_name": text,
        "kind": {**text, "examples": list(schema.NODE_KINDS)},
        "role": text,
        "addresses": {**ids, "description": ("The host's `ip` and `mac`, then `ipv6`, `hostname` "
                                              "and `fqdn` when present. Only those with a value.")},
        "services": {"type": "integer", "description": "How many services the host lists."},
        "confirmed_by": {**text, "description": "The source whose answer gave the host its state."},
        "charted_source": {**text, "description": "`hand`, or the import that wrote the host."},
        "reviewed": {"type": ["boolean", "null"],
                     "description": "Null for a host charted before the map kept provenance."},
        "reviewed_at": {**text, "description": "UTC."},
        "reviewed_by": {**text, "description": "Who reviewed it. Sent to an admin only."},
        "changed_since_review": {"type": "boolean"},
        "unchecked": {"type": "boolean",
                      "description": ("Never reviewed, or reviewed and changed by an import since. "
                                      "False for a host charted before the map kept provenance.")},
        "maintenance": {"type": "object", "properties": {
            "now": {"type": "boolean", "description": "Under repair now."},
            "next": {**text, "description": "When the next window that names it opens, UTC."},
            "mode_since": {**text, "description": (
                "In maintenance mode (on until turned off): when it began, UTC. Null otherwise.")}}},
        "cert": {"type": ["object", "null"], "description": (
            "The certificate tied to this host (its `place`) that lapses first. `days` is whole "
            "days left, negative once lapsed, null when its date is not charted."),
            "properties": {"name": text, "days": {"type": ["integer", "null"]}, "expires": text}},
        "collections": {**ids, "description": "The collections this host is in."},
        "depends_on": {**ids, "description": "Hosts this one cannot work without."},
        "unmanaged": {"type": "boolean", "description": (
            "Not watched on purpose (marked so, or in a collection marked so): it has no "
            "state and raises nothing.")},
        "premise": {**text, "description": (
            "The premise it stands in: its own, its rack's, its host's, or the one its older "
            "location text names. Null when it stands in none.")},
        "premise_path": {**ids, "description": "That premise's ids from the site down, itself last."},
        "device": {**text, "examples": [d for d in schema.DEVICE_KINDS if d]},
        "shows": {"type": "string", "enum": ["site", "floor"], "description": (
            "The zoom level the map draws it at: its own setting, else a collection's, "
            "else by its device type.")},
        "headline": {"type": "boolean", "description": (
            "One of the few things its site shows first on the map of every site.")},
    }
    return {"type": "object", "properties": {
        "stamp": {**text, "description": "The dataset's version, as an editor sends it back."},
        "generated_at": {"type": "string", "description": "When this answer was made, UTC."},
        "zones": {"type": "array", "items": {"type": "object", "properties": {
            "id": {"type": "string"}, "name": text}}},
        "premises": {"type": "array", "description": (
            "Every premise on the map: site, building, floor, room, desk."),
            "items": {"type": "object", "properties": {
                "id": {"type": "string"}, "name": text, "level": text, "parent": text}}},
        "collections": {"type": "array", "description": "Named lists of hosts. Not access.",
                        "items": {"type": "object", "properties": {
                            "id": {"type": "string"}, "name": text, "note": text,
                            "unmanaged": {"type": "boolean",
                                          "description": "Every host and service in it is unmanaged."},
                            "shows": {**text, "description": (
                                "The zoom level its hosts are drawn at, `site` or `floor`; null when it sets none.")},
                            "services": {"type": "array", "items": {"type": "string"}, "description": (
                                "Its services by key: a monitor's name, or <host id>/<label>.")},
                            "places": ids}}},
        "rows": {"type": "array", "description": "One per host (one page of them, when asked).",
                 "items": {"type": "object", "additionalProperties": True, "properties": row}},
        "total": {"type": "integer", "description": "Asked for a page: how many rows matched in all."},
        "offset": {"type": "integer", "description": "Asked for a page: where it starts."},
        "limit": {"type": ["integer", "null"], "description": "Asked for a page: its most rows."},
    }}


def _overview_schema():
    text = {"type": ["string", "null"]}
    count = {"type": "integer"}
    ref = {"type": "object", "properties": {"id": {"type": "string"}, "name": text}}
    refs = {"type": "array", "items": ref}
    return {"type": "object", "properties": {
        "generated_at": {"type": "string", "description": "When this answer was made, UTC."},
        "admin": {"type": "boolean", "description": "Whether the reader sees everything. Never true for a token."},
        "states": {"type": "object", "description": (
            "The reader's hosts by live state. `unknown` is a host with no state, not a healthy one."),
            "properties": {k: count for k in ("healthy", "degraded", "down", "slumbering",
                                              "maintenance", "unknown", "total")}},
        "down": {"type": "array", "description": (
            "Hosts down or degraded on their own account, down first, then by name. A host "
            "whose fault another visible host explains is that host's fallout and is not listed; "
            "one behind a down upstream is, with the upstream as its `cause`."),
            "items": {"type": "object", "properties": {
                "id": {"type": "string"}, "name": text,
                "state": {"type": "string", "examples": ["down", "degraded"]},
                "cause": {**text, "description": (
                    "`up:<id>` for a host down behind a down upstream (an outside service), which "
                    "is still listed because its outage may be its own. Never a host: one behind "
                    "another visible host is not listed. Null otherwise.")},
                "downstream": {**refs, "description": (
                    "Every visible host that needs this one, directly or through another, from "
                    "`parent` and `depends_on` only.")},
                "declared": {"type": "boolean", "description": (
                    "Whether any visible host declares that it needs this one. False means nothing "
                    "is declared to depend on it, not that nothing is affected.")}}}},
        "unacked": {"type": "object", "description": "Events nobody has acknowledged, of any gravity.",
                    "properties": {
                        "count": count,
                        "items": {"type": "array", "description": "Newest first, at most 8.",
                                  "items": {"type": "object", "properties": {
                                      "id": {"type": "integer"}, "at": {"type": "string"},
                                      "kind": {"type": "string"}, "target": {"type": "string"},
                                      "name": text, "from": text, "to": text}}}}},
        "critical": {"type": "object", "description": (
            "What went down on its own account in the last 30 days (2026-11-21): every grave "
            "event in the annals the reader may see (a host, service, job or upstream down, not one "
            "explained by another host's fault; a grave trip for an admin only), newest first. "
            "A host down behind a down upstream is still listed."),
            "properties": {
                "days": {"type": "integer", "description": "How far back it reads: 30."},
                "count": {**count, "description": "Every such event in the window."},
                "since": {**text, "description": (
                    "When the annals were trimmed inside the window, their oldest kept event: "
                    "nothing before it can be said. Null otherwise.")},
                "items": {"type": "array", "description": "Newest first, at most 200.",
                          "items": {"type": "object", "properties": {
                              "id": {"type": "integer"}, "at": {"type": "string"},
                              "kind": {"type": "string"}, "target": {"type": "string"},
                              "name": text, "to": text,
                              "place": {"type": ["object", "null"], "properties": ref["properties"],
                                        "description": "The host, for a host or a charted service."},
                              "status": {"type": "string",
                                         "examples": ["cleared", "down", "unknown", "open", "acknowledged"],
                                         "description": (
                                             "How it stands now. `unknown`: no longer watched. "
                                             "`open` / `acknowledged`: a trip, which never clears.")},
                              "cleared_at": {**text, "description": "When it first left down, UTC."},
                              "after": {**text, "description": "The state it left down for."}}}}}},
        "maintenance": {"type": "array", "description": (
            "Repair windows open now or opening within 7 days, soonest first, with the reader's "
            "hosts in each. A window that names only hosts the reader may not see is not listed."),
            "items": {"type": "object", "properties": {
                "window": text, "reason": text,
                "starts": {**text, "description": "This occurrence's start, UTC."},
                "ends": {**text, "description": "This occurrence's end, UTC. Null when it has none."},
                "now": {"type": "boolean", "description": "Open now."},
                "places": refs}}},
        "certs": {"type": "array", "description": (
            "Certificates with 30 days or fewer left, lapsed ones included, soonest first."),
            "items": {"type": "object", "properties": {
                "name": text, "place": {"type": ["object", "null"], "properties": ref["properties"]},
                "days": {"type": "integer", "description": "Whole days left, negative once lapsed."},
                "expires": text}}},
        "review": {"type": "object", "properties": {
            "unchecked": {**count, "description": "Hosts an import wrote or changed that no person has checked since."},
            "stale": {**count, "description": "Hosts with no review, or none in 90 days."},
            "items": {"type": "array", "description": "Never reviewed first, then the oldest review; at most 8.",
                      "items": {"type": "object", "properties": {
                          "id": {"type": "string"}, "name": text, "reviewed_at": text}}}}},
        "changes": {"type": "object", "description": (
            "For an admin, the last 8 entries in the change log. For anyone else, a token "
            "included, how many of their hosts changed in 7 days, with no names."),
            "properties": {
                "items": {"type": "array", "items": {"type": "object", "properties": {
                    "at": text, "by": text, "summary": text}}},
                "count_7d": count}},
        "sources": {"type": "object", "properties": {
            "all_ok": {"type": "boolean", "description": "No source was silent on the last build."},
            "silent": count,
            "items": {"type": "array", "description": "Each source, for an admin. Empty for anyone else.",
                      "items": {"type": "object", "properties": {
                          "name": {"type": "string"}, "ok": {"type": "boolean"},
                          "last_ok": {**text, "description": "When it last answered, UTC."},
                          "url": {"type": "string", "description": (
                              "Where the source's own console opens. Sent only for a source that "
                              "has one and whose address is set.")},
                          "open_in": {"type": "string", "examples": ["auto", "here", "tab"],
                                      "description": "How `url` opens. `tab` unless the map charts that address."}}}}}},
        "favourites": {"type": "object", "description": (
            "The reader's services marked as a favourite (`links[].favourite`), the most "
            "opened first, otherwise in the map's order. An address charted on two hosts "
            "is listed once."),
            "properties": {kind: {"type": "array", "items": {"type": "object", "properties": {
                "label": {"type": "string"}, "url": {"type": "string"},
                "open_in": {"type": "string", "examples": ["auto", "here", "tab"]},
                "place": ref,
                "opens": {**count, "description": (
                    "How often it has been opened from OVERVIEW on this Atlas. "
                    "0 on a look-only Atlas, which counts nothing.")}}}} for kind in ("internal", "external")}},
        "upstreams": {"type": "object", "description": (
            "The outside services the reader's sites rely on. Absent when the reader's map "
            "charts none."),
            "properties": {
                "relay": {**text, "enum": ["ok", "silent", None], "description": (
                    "The relay's light. `silent`: nothing below can be judged. Null on a map "
                    "with no relay.")},
                "charted": {**count, "description": (
                    "How many upstreams the reader's map charts. Fewer rows than this means "
                    "some could not be judged.")},
                "rows": {"type": "array", "description": (
                    "One per upstream, in the map's order: the block `/api/v2/upstreams` gives, "
                    "with its id and the sites that rely on it by name. No rows means the "
                    "upstreams could not be judged, not that they are up."),
                    "items": {"allOf": [_UPSTREAM_REF, {"type": "object", "properties": {
                        "id": {"type": "string"},
                        "sites": {"type": "array", "description": (
                            "The sites that rely on it, in the map's order."),
                            "items": {"type": "object", "properties": {
                                "id": {"type": "string"}, "name": text,
                                "places": {**count, "description": (
                                    "How many of the site's hosts rely on it.")}}}}}}]}}}},
        "drift": {"type": "object", "description": "Monitors the map has not charted. Sent to an admin only.",
                  "properties": {"count": count, "items": {"type": "array", "items": {"type": "string"}}}},
    }}


_UPSTREAM_REF = {"$ref": "#/components/schemas/Upstream"}
_UPSTREAMS_BY_ID = {"type": "object", "additionalProperties": _UPSTREAM_REF}


def _upstream_schema():
    text = {"type": ["string", "null"]}
    names = {"type": "array", "items": {"type": "string"}}
    vendor = {"type": ["string", "null"], "enum": ["healthy", "degraded", "down", "maintenance", None]}
    return {
        "type": "object", "description": (
            "An outside service a site relies on, such as Microsoft 365 or an internet line, "
            "judged from up to three signals: the vendor's status feed, Atlas's own check and "
            "the relay."),
        "properties": {
            "name": {"type": "string", "description": "As the reader's map names it, else its id."},
            "kind": {"type": "string", "examples": [k for k in schema.UPSTREAM_KINDS if k]},
            "state": {"type": ["string", "null"],
                      "enum": ["healthy", "degraded", "down", "maintenance", "unknown", None],
                      "description": ("Null when nobody watches it. `unknown` when it is watched and "
                                      "nothing can be said, which is not healthy.")},
            "since": {**text, "description": (
                "Since when it has been in that state, UTC: the vendor's own start time for an "
                "incident that gives one, else when Atlas first saw it. Null with no state, and "
                "when it is `unknown`.")},
            "verdict": {"type": "string",
                        "enum": ["", "unwatched", "offline", "planned", "theirs", "ours",
                                 "unconfirmed", "unheard"],
                        "description": (
                            "Whose fault a problem is. `theirs`: the vendor reports it. `planned`: "
                            "the vendor's own maintenance. `ours`: at least two upstreams have a "
                            "check and every one of those checks fails together, so likely the "
                            "line or DNS where Atlas runs. `unconfirmed`: "
                            "only Atlas's check says so. `offline`: the relay is silent, so it "
                            "cannot be judged. `unheard`: nothing has been heard yet, or the feed "
                            "went quiet after reporting trouble (`feed.last`). `unwatched`: "
                            "nobody asks. Empty when it is up.")},
            "said_by": {"type": "string", "enum": ["", "feed", "probe", "relay"],
                        "description": "The signal the state came from."},
            "watched": {"type": "boolean", "description": "False when no source gives a reading for it."},
            "feed_silent": {"type": "boolean", "description": (
                "True when it is up by Atlas's check alone, its vendor's feed not answering.")},
            "feed": {"type": ["object", "null"], "description": (
                "What the vendor's status feed says. Null when none is charted or nobody watches."),
                "properties": {
                    "state": {**vendor, "description": "Null when the feed gives no state."},
                    "incident": {**text, "description": "The vendor's id for the incident."},
                    "text": {**text, "description": (
                        "The vendor's own words, at most 300 characters. Untrusted: escape it.")},
                    "updated": {**text, "description": "When the vendor last wrote, UTC. Null when it gave no time that can be read."},
                    "components": {"type": "object", "additionalProperties": vendor, "description": (
                        "The vendor's parts this map counts, by name, each with its state.")},
                    "missing": {**names, "description": "Charted parts the vendor's feed does not list."},
                    "trouble": {**text, "description": (
                        "Why the feed gives no state. Only for a reader who sees everything, "
                        "never a token.")},
                    "last": {"type": ["string", "null"], "enum": ["degraded", "down", None],
                             "description": (
                        "What the vendor last reported, when that was trouble and the feed gives no "
                        "state now. The upstream is not called up while this stands, whatever "
                        "Atlas's check says. Null otherwise.")},
                    "last_at": {**text, "description": "When that was heard, UTC."}}},
            "probe": {"type": ["object", "null"], "description": (
                "What Atlas's own check says. Null when none is charted or nobody watches."),
                "properties": {
                    "state": {"type": ["string", "null"], "enum": ["healthy", "degraded", "down", None],
                              "description": "Null when it has not been heard."},
                    "ms": {"type": ["integer", "null"], "description": "How long the answer took."},
                    "why": {"type": "string", "description": "Why it failed, in fixed words. Empty when it did not."},
                    "asks": {**text, "description": (
                        "The host it asks. Only for a reader who sees everything, never a token.")}}},
            "relay": {**text, "enum": ["ok", "silent", None],
                      "description": "The relay's light. Null on a map with no relay."},
            "watching": {**names, "description": (
                "The vendor's parts that count. Empty when the whole page does.")},
            "relied_on_by": {"type": "object", "description": (
                "Who relies on it, counted over only the hosts and sites the reader may see."),
                "properties": {
                    "sites": {**names, "description": "The ids of the sites, in the map's order."},
                    "by_site": {"type": "object", "additionalProperties": {"type": "integer"},
                                "description": "How many hosts, by site id. A site with none has no entry."},
                    "places": {"type": "integer", "description": (
                        "How many hosts in all, each once, one that stands in no site included.")}}},
        }}


def _schemas():
    return {
        "Upstream": _upstream_schema(),
        "Upstreams": {"type": "object", "properties": {
            "upstreams": {**_UPSTREAMS_BY_ID, "description": (
                "One per upstream the reader's map charts, by id. `{}` when it charts none, and also "
                "when the map could not be read or judging failed.")}}},
        "Dataset": dataset_schema(),
        "Maps": {"type": "object", "properties": {"maps": {"type": "array", "items": {
            "type": "object", "additionalProperties": True, "properties": {
                "name": {"type": "string", "description": "The image's file name."},
                "label": {"type": "string"},
                "url": {"type": "string", "description": "Where the image is served."},
                "default": {"type": "boolean", "description": "The map's own picture."},
                "zoom": {"type": "boolean", "description": "Art a region zooms into, not a backdrop."},
                "bright": {"type": "boolean"},
                "theme": {"type": ["object", "null"], "additionalProperties": True},
                "regions": {"type": "array", "items": _ANY_OBJECT},
                "places": {**_ANY_OBJECT, "description": "Where this picture seats each host, by id."},
                "zones": _ANY_OBJECT,
                "logos": _ANY_OBJECT,
                "words": _ANY_OBJECT,
                "tripwire": {"type": "string"},
                "geo": {"type": ["object", "null"], "description": (
                    "Where on earth the picture's edges are (`west`, `east`, `north`, `south`, degrees), "
                    "so sites are marked on it where they are; null for a picture that is not of the world."),
                    "properties": {k: {"type": "number"} for k in ("west", "east", "north", "south")}},
                "night": {"type": ["string", "null"], "description": (
                    "Where its picture for a dark scheme is served, the same size; null when it has none.")},
            }}}}},
        "Signals": {
            "type": "object", "additionalProperties": True,
            "description": ("Live health, merged from every source this Atlas is pointed "
                            "at. A host or service with no entry is unknown, not healthy."),
            "properties": {
                "generated": {"type": "number", "description": "When the feed was built, epoch seconds."},
                "cached": {"type": "boolean", "description": "Served from the 30 second cache."},
                "sources": {"type": "object", "additionalProperties": {"type": "string"},
                            "description": "Each source by name: `ok`, or `silent` when it did not answer."},
                "sources_at": {"type": "object", "additionalProperties": {"type": ["string", "null"]},
                               "description": ("Each source by name: when it last answered, UTC, or null "
                                               "if it has not since the server started.")},
                "nodes": {**_BY_ID, "description": "Hosts by id."},
                "services": {**_BY_ID, "description": "Services by monitor name."},
                "stacks": {"type": "object", "description": (
                    "What Komodo says of the stack behind a service, keyed like `services`. Absent "
                    "when the `komodo` source is off or silent. It is how the service is deployed, "
                    "never whether it is up."),
                    "additionalProperties": {"type": "object", "properties": {
                        "state": {"type": "string", "description": "Komodo's word for the stack."},
                        "image": {"type": "string", "enum": ["waiting", "undeployed"], "description": (
                            "`waiting`: the registry has another image under the same tag. "
                            "`undeployed`: that image is on the host and not in use yet. Absent when "
                            "Komodo reports neither, which does not mean the service is up to date.")}}}},
                "rites": {**_BY_ID, "description": "Scheduled jobs that are late, missed or failed, by key."},
                "causes": {**_ANY_OBJECT, "description": (
                    "By what explains them, the ids of the hosts it explains: a host's id, or "
                    "`up:<id>` for a down upstream.")},
                "confirmed_by": {"type": "object", "additionalProperties": {"type": "string"},
                                 "description": ("Hosts by id: the source whose answer gave the host "
                                                 "its state in this feed. Absent for a host under "
                                                 "repair, whose state comes from the window.")},
                "unheard": {"type": "object", "additionalProperties": {"type": "string"},
                            "description": ("Hosts by id with no state because the source that speaks "
                                            "for them is silent: that source's name.")},
                "upstreams": {**_UPSTREAMS_BY_ID, "description": (
                    "The outside services this map's sites rely on, by id: one block per "
                    "upstream the reader's map charts, `{}` when it charts none, and also when the "
                    "map could not be read or judging failed. Sorted by id, not in map order.")},
                "maintenance": {"type": "array", "items": _ANY_OBJECT},
                "unmanaged": {"type": "array", "items": {"type": "string"}, "description": (
                    "Hosts by id that are not watched on purpose: they have no state here.")},
                "maintenance_services": {"type": "array", "items": {"type": "string"}, "description": (
                    "Services by key under a repair window now, their host left watched.")},
                "repairs": _ANY_OBJECT,
                "metrics": _ANY_OBJECT,
                "drift": _ANY_OBJECT,
            }},
        "Rites": {"type": "object", "properties": {"rites": {"type": "array", "items": {
            "type": "object", "additionalProperties": True,
            "description": "A scheduled job as charted, with what actually happened to it.",
            "properties": {
                "key": {"type": "string"},
                "name": {"type": "string"},
                "host": {"type": "string"},
                "cadence": {"type": "string", "examples": list(schema.RITE_CADENCES)},
                "when": {"type": "string"},
                "verdict": {"type": "string",
                            "examples": ["kept", "late", "missed", "failed", "awaited", "unwatched"],
                            "description": ("`awaited`: watched, never reported. "
                                            "`unwatched`: no interval is expected of it.")},
                "expect_every": {"type": ["number", "null"], "description": "Seconds."},
                "grace": {"type": ["number", "null"], "description": "Seconds."},
                "age_s": {"type": "number", "description": "Seconds since it last reported."},
                "last": {**_ANY_OBJECT, "description": ("The last report: `at`, `status`, `duration_s`. What the job "
                                                        "wrote about its run and the address it posted "
                                                        "from are not sent to a token.")},
                "runs": {"type": "array", "items": _ANY_OBJECT},
            }}}}},
        "Events": {"type": "object", "properties": {
            "events": {"type": "array", "description": "Newest first.", "items": {
                "type": "object", "additionalProperties": True, "properties": {
                    "id": {"type": "integer"},
                    "at": {"type": "string", "description": "When it was first observed, UTC."},
                    "kind": {"type": "string", "description": (
                        "What changed state: `node` (a host), `service`, `rite` (a job) or "
                        "`upstream` (an outside service).")},
                    "target": {"type": "string"},
                    "name": {"type": "string"},
                    "from": {"type": ["string", "null"]},
                    "to": {"type": "string"},
                    "gravity": {"type": "string",
                                "examples": ["grave", "warn", "planned", "clear", "consequence"],
                                "description": (
                                    "`consequence` is a host down behind another down host. One "
                                    "down behind an upstream keeps its own gravity, so a `grave` "
                                    "event may carry a `cause`.")},
                    "cause": {"type": "string", "description": (
                        "Present when another fault explains this one: a host's id, or `up:<id>` "
                        "for a down upstream.")},
                    "outlived": {"type": "boolean", "description": (
                        "Present and true on a host still down after the host that "
                        "explained it is back: its own outage starts here, so `from` "
                        "and `to` are both `down`. It never names a host as its cause; it "
                        "carries an `up:` cause when a down upstream still explains it.")},
                    "ack": {"type": ["object", "null"], "additionalProperties": True,
                            "description": ("`at`: when it was acknowledged; null if it was not. "
                                            "Who, and what they wrote, are for admins.")},
                }}},
            "counts": {"type": "object", "properties": {
                "total": {"type": "integer"}, "unacked": {"type": "integer"},
                "last_24h": {"type": "integer"}}},
        }},
        "Roster": _roster_schema(),
        "Overview": _overview_schema(),
        "Refusal": {"type": "object", "properties": {
            "error": {"type": "string"}, "reason": {"type": "string"}}},
        "Unreadable": {"type": "object", "properties": {"error": {"type": "string"}}},
        "RpcRequest": {"type": "object", "required": ["jsonrpc", "method"], "properties": {
            "jsonrpc": {"const": "2.0"},
            "id": {"type": ["string", "integer"]},
            "method": {"type": "string",
                       "examples": ["initialize", "ping", "tools/list", "tools/call"]},
            "params": _ANY_OBJECT}},
        "RpcReply": {"type": "object", "properties": {
            "jsonrpc": {"const": "2.0"},
            "id": {"type": ["string", "integer", "null"]},
            "result": _ANY_OBJECT,
            "error": {"type": "object", "properties": {
                "code": {"type": "integer"}, "message": {"type": "string"}}}}},
    }


def _paths():
    paths = {
        "/api/v2/lab-data": _get(
            "getDataset", "The whole map",
            "Hosts, zones, routes, addresses, racks, certificates and scheduled jobs, in one "
            "document. Send `If-None-Match` with the last `ETag` to get a 304 when nothing changed.",
            {**_json("Dataset", "The dataset."), "headers": {
                "ETag": {"schema": {"type": "string"}},
                "X-Atlas-Data-Problems": {
                    "schema": {"type": "string"},
                    "description": "How many problems the dataset's own check found. Absent when none."}}},
            extra=("500",)),
        "/api/v2/maps": _get(
            "listMaps", "The pictures the map can be drawn on",
            "Each image, with where it seats the hosts a token may see.",
            _json("Maps", "The pictures.")),
        "/api/v2/signals": _get(
            "getSignals", "Live health",
            "Never fails: a source that does not answer is listed as `silent` and its "
            "hosts have no entry. Reading it can record a state change in the event history.",
            _json("Signals", "The feed.")),
        "/api/v2/upstreams": _get(
            "listUpstreams", "The outside services the sites rely on",
            "Each with its state, whose fault a problem is and what each signal said. The same "
            "blocks `/api/v2/signals` carries, cut the same way, for a reader who wants only them. "
            "Reading it can record a state change in the event history.",
            _json("Upstreams", "The upstreams.")),
        "/api/v2/rites": _get(
            "listScheduledJobs", "Scheduled jobs and whether they ran",
            "Every charted job with its verdict.",
            _json("Rites", "The jobs."), extra=("500",)),
        "/api/v2/events": _get(
            "listEvents", "The event history",
            "State changes, newest first. Tripwire events are never sent to a token.",
            _json("Events", "The events."),
            parameters=[
                {"name": "limit", "in": "query", "schema": {"type": "integer", "minimum": 1, "default": 100},
                 "description": "How many to return. The history keeps 2,000."},
                {"name": "unacked", "in": "query", "schema": {"type": "string", "enum": ["1"]},
                 "description": "`1` returns only events nobody has acknowledged."}]),
        "/api/v2/places/roster": _also_400(_get(
            "getPlacesTable", "Every host, one row each",
            "The hosts this reader may see, each with its live state, network, addresses, "
            "review, repair windows, nearest certificate and collections. Made from the map and the "
            "live health, cut the same way as those two. Any parameter below filters, sorts and "
            "pages the rows by the hosts table's own rules and adds `total`, `offset` and "
            "`limit`; with none, every row comes back. Text sorts in a natural order (numbers as "
            "numbers, accents and case after the letters), which a browser's own locale may order "
            "differently for some names.",
            _json("Roster", "The table."), extra=("500",),
            parameters=[
                {"name": "text", "in": "query", "schema": {"type": "string"},
                 "description": "Every word must appear in the name, id, an address, the role or the network."},
                {"name": "state", "in": "query", "schema": {"type": "string", "examples": [
                    "down", "degraded", "maintenance", "slumbering", "healthy", "unknown", "unmanaged"]}},
                {"name": "zone", "in": "query", "schema": {"type": "string"}, "description": "A network's id."},
                {"name": "premise", "in": "query", "schema": {"type": "string"},
                 "description": "A premise's id: the hosts standing in it or anywhere under it."},
                {"name": "device", "in": "query", "schema": {"type": "string"},
                 "description": "A device word, e.g. `laptop`."},
                {"name": "shows", "in": "query", "schema": {"type": "string", "enum": ["site", "floor"]},
                 "description": "The zoom level the map draws a host at."},
                {"name": "kind", "in": "query", "schema": {"type": "string"}},
                {"name": "collection", "in": "query", "schema": {"type": "string"},
                 "description": "A collection's id."},
                {"name": "unchecked", "in": "query", "schema": {"type": "string", "enum": ["1", "0"]},
                 "description": "`1`: only hosts waiting for a person to check them."},
                {"name": "stale_days", "in": "query", "schema": {"type": "integer", "minimum": 0},
                 "description": "Only hosts nobody has checked in this many days."},
                {"name": "sort", "in": "query", "schema": {"type": "string", "default": "name", "enum": [
                    "state", "name", "zone", "kind", "addresses", "services", "confirmed_by",
                    "reviewed", "maintenance", "cert", "collections"]}},
                {"name": "dir", "in": "query", "schema": {"type": "string", "enum": ["asc", "desc"],
                                                          "default": "asc"}},
                {"name": "limit", "in": "query", "schema": {"type": "integer", "minimum": 1, "maximum": 2000},
                 "description": "The most rows to return. None: every match."},
                {"name": "offset", "in": "query", "schema": {"type": "integer", "minimum": 0, "default": 0}}]),
            "A parameter it cannot use; `error` says which."),
        "/api/v2/overview": _get(
            "getOverview", "The realm at a glance",
            "Hosts by state, what is down and what depends on it, events nobody has "
            "acknowledged, repair windows in the next 7 days, certificates lapsing within 30, "
            "hosts unchecked or not reviewed in 90, how many hosts changed this week and "
            "whether every source answered, and the outside services the sites rely on. Made from the map and the live health, cut the "
            "same way as those two.",
            _json("Overview", "The tiles."), extra=("500",)),
        OPENAPI_PATH: _get(
            "getReference", "This document",
            "The same document as `docs/openapi.json` in the repository.",
            {"description": "OpenAPI 3.1.", "content": {"application/json": {"schema": _ANY_OBJECT}}}),
    }
    paths["/api/v2/lab-data"]["get"]["responses"]["304"] = {"description": "Unchanged since the `ETag` sent."}
    tools = ", ".join(f"`{t['name']}`" for t in mcp_tools.TOOLS)
    paths[api_tokens.MCP_PATH] = {"post": {
        "operationId": "mcp", "summary": "The MCP endpoint",
        "description": ("Model Context Protocol over HTTP: JSON-RPC, tools only, read-only, "
                        "no session and no stream. An MCP client speaks this for you; the "
                        f"tools are {tools}. A token is the only credential it takes."),
        "x-mcp-tools": [t["name"] for t in mcp_tools.TOOLS],
        "requestBody": {"required": True, "content": {"application/json": {
            "schema": {"$ref": "#/components/schemas/RpcRequest"}}}},
        "responses": {"200": _json("RpcReply", "A JSON-RPC reply. A tool's failure is a reply, not a status."),
                      "202": {"description": "A notification was accepted. No body."},
                      "404": {"$ref": "#/components/responses/Off"},
                      **_refusals()},
    }}
    return paths


def document():
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "Atlas API",
            "version": CONTRACT,
            "description": (
                "What an API token can read from an Atlas. Tokens are issued in Settings, "
                "Connections, by an admin, once agent access is turned on there. A token is "
                "read-only, sees no more than a signed-in viewer with no groups, and reaches "
                "only the paths in this document. A URL reaches it without `user:pass@` or "
                "its query string. While agent access is off every path here answers 403 to "
                "a token and the MCP endpoint answers 404. A token made for a cloud AI tool "
                "reads a reduced view through the MCP endpoint only, and every other path "
                "here answers it 403. "
                "The rest of `/api/v2` belongs to the page and is not a contract."),
            "license": {"name": "MIT", "identifier": "MIT"},
        },
        "servers": [{"url": "/", "description": "This Atlas."}],
        "security": [{"token": []}],
        "paths": _paths(),
        "components": {
            "securitySchemes": {"token": {
                "type": "http", "scheme": "bearer",
                "description": "`Authorization: Bearer atl_...`"}},
            "schemas": _schemas(),
            "responses": {
                "Unauthorized": _json("Refusal", "No token, or one that is not valid or has expired."),
                "Off": _json("Refusal", "Agent access is turned off on this Atlas, the token tried "
                                        "something other than a read, or it is a cloud token "
                                        "asking for a path other than the MCP endpoint."),
                "TooMany": {**_json("Refusal", f"More than {api_tokens.RATE_PER_MINUTE} requests in a "
                                               "minute on this token."),
                            "headers": {"Retry-After": {"schema": {"type": "string"}}}},
                "Unreadable": _json("Unreadable", "The dataset on disk could not be read."),
            },
        },
    }


def dumps():
    return json.dumps(document(), indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    target = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                          "docs", "openapi.json")
    with open(target, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(dumps())
    print(f"wrote {target}")
