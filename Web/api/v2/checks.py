import logging
import time

from flask import jsonify, make_response, request

import demofigures
import engines.authority as authority
import integrations
import watch
import watch_history
from context import atlas
from engines.places import service_key
from redaction import (cleared, hidden_node_ids, link_cleared, no_store, redact_for_groups,
                       sees_everything, viewer_groups, visible_monitors)
from security import is_admin

from . import bp
from .admin import admin_bp
from .auth import write_required

log = logging.getLogger("atlas.api.v2")

KEY_MAX = 512

NOT_FOUND = {"error": "no such check"}

BAD_BODY = {"error": 'expected {"key": "<a host id or a service key>"} and nothing else'}
UNREADABLE = {"error": "lab data unreadable"}
OFF = {"error": "Atlas's own checks are off: turn the checks source on to ask one", "why": "off"}
UNMANAGED = {"error": "this is marked unmanaged: Atlas does not watch it", "why": "unmanaged"}
KUMA = {"error": "a Kuma monitor watches this: Atlas asks it only with Check beside Kuma on",
        "why": "kuma", "watched_by": "kuma"}
SOON = {"error": "this check was asked a moment ago: ask again shortly", "why": "soon"}
SPENT = {"error": "the checks' budget for this minute is spent: ask again shortly", "why": "spent"}


def _not_found():
    return no_store(make_response(jsonify(NOT_FOUND), 404))


def _visible(data, t, groups, hidden, monitors):
    if t is None:
        return False
    if t.kind in watch.SHADOW_KINDS and not is_admin():
        return False
    if t.place in hidden:
        return False
    node = next((n for n in data.get("nodes") or []
                 if isinstance(n, dict) and n.get("id") == t.place), None)
    if node is None or not cleared(node, groups):
        return False
    if t.kind in (authority.PLACE, authority.SHADOW_PLACE):
        return True
    if t.key not in monitors:
        return False
    links = [link for link in (node.get("links") if isinstance(node.get("links"), list) else [])
             if isinstance(link, dict) and service_key(t.place, link) == t.key]
    return bool(links) and all(link_cleared(link, groups) for link in links)


def _for_viewer(answer, groups):
    if not sees_everything(groups) and isinstance(answer.get("tls"), dict):
        answer = {**answer, "tls": {k: v for k, v in answer["tls"].items() if k != "names"}}
    return answer


def _checks_on():
    return "checks" in integrations.enabled_sources()


BAD_DAYS = {"error": "days must be 1, 7, 30 or 90"}


@bp.route("/checks/history/<path:key>")
def check_history_read(key):
    raw_days = request.args.get("days", "30")
    try:
        days = int(raw_days)
    except (TypeError, ValueError):
        return no_store(make_response(jsonify(BAD_DAYS), 400))
    if days not in watch_history.ALLOWED_DAYS:
        return no_store(make_response(jsonify(BAD_DAYS), 400))
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError) as e:
        log.error("v2 checks history: lab data unreadable: %s", type(e).__name__)
        return no_store(make_response(jsonify(UNREADABLE), 500))
    groups = viewer_groups()
    hidden = hidden_node_ids(data, groups)
    monitors = visible_monitors(data, groups)
    ts = watch.targets(data)
    t = watch.find(data, key, ts) if len(key) <= KEY_MAX else None
    if not _visible(data, t, groups, hidden, monitors) or t.kind in watch.SHADOW_KINDS:
        return _not_found()
    now = time.time()
    if demofigures.enabled():
        summary = demofigures.check_history(t.ckey, days, int(now))
    else:
        summary = watch_history.summarize(t.ckey, days=days, now=now)
    payload = {
        "key": t.key,
        "thing": "place" if t.kind in (authority.PLACE, authority.SHADOW_PLACE) else "service",
        "days": days,
        **summary,
    }
    return no_store(make_response(jsonify(payload)))


BAD_TARGET = {"error": "target is a percentage above 0 and at most 100, with two decimals at most"}
BAD_FORMAT = {"error": "format is json or csv"}


def uptime_report(days, target):
    import sla_report
    data, _, _ = atlas().dataset()
    groups = viewer_groups()
    hidden = hidden_node_ids(data, groups)
    monitors = visible_monitors(data, groups)
    nodes = {n["id"]: n for n in redact_for_groups(data)[0].get("nodes") or []
             if isinstance(n, dict) and n.get("id")}
    things = []
    for t in watch.targets(data):
        if t.kind in watch.SHADOW_KINDS or not _visible(data, t, groups, hidden, monitors):
            continue
        node = nodes.get(t.place) or {}
        host = str(node.get("name") or t.place)
        if t.kind == authority.PLACE:
            things.append({"kind": "host", "name": host, "host": "", "key": t.key,
                           "ckey": t.ckey, "every": t.every})
            continue
        label = next((str(link.get("label") or "") for link in (node.get("links") or [])
                      if isinstance(link, dict) and service_key(t.place, link) == t.key), "")
        things.append({"kind": "service", "name": label or t.key, "host": host, "key": t.key,
                       "ckey": t.ckey, "every": t.every})
    now = time.time()
    if demofigures.enabled():
        since = watch_history.hour_floor(now) - (days * 24 - 1) * 3600
        totals = {th["ckey"]: sla_report.totals_from_hours(
            demofigures.check_history(th["ckey"], days, int(now)).get("hours"), since) for th in things}
    else:
        totals = watch_history.window_totals([th["ckey"] for th in things], days, now=now)
    meta = data.get("meta") if isinstance(data.get("meta"), dict) else {}
    return sla_report.build(things, totals, days, target, now=now,
                            title=str(meta.get("title") or ""), kept=totals is not None)


def uptime_report_args():
    import sla_report
    try:
        days = int(request.args.get("days", str(sla_report.DEFAULT_DAYS)))
    except (TypeError, ValueError):
        return None, None, BAD_DAYS
    if days not in watch_history.ALLOWED_DAYS:
        return None, None, BAD_DAYS
    target = sla_report.target_of(request.args.get("target", str(sla_report.DEFAULT_TARGET)))
    if target is None:
        return None, None, BAD_TARGET
    return days, target, None


@bp.route("/reports/uptime")
def uptime_report_read():
    import sla_report
    days, target, problem = uptime_report_args()
    if problem:
        return no_store(make_response(jsonify(problem), 400))
    fmt = request.args.get("format", "json")
    if fmt not in ("json", "csv"):
        return no_store(make_response(jsonify(BAD_FORMAT), 400))
    try:
        report = uptime_report(days, target)
    except (OSError, ValueError) as e:
        log.error("v2 uptime report: lab data unreadable: %s", type(e).__name__)
        return no_store(make_response(jsonify(UNREADABLE), 500))
    if fmt == "json":
        return no_store(jsonify(report))
    resp = make_response(("\ufeff" + sla_report.to_csv(report)).encode("utf-8"))
    resp.headers["Content-Type"] = "text/csv; charset=utf-8"
    resp.headers["Content-Disposition"] = f'attachment; filename="{sla_report.filename(report)}"'
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return no_store(resp)


@bp.route("/checks/<path:key>")
def check_read(key):
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError) as e:
        log.error("v2 checks: lab data unreadable: %s", type(e).__name__)
        return no_store(make_response(jsonify(UNREADABLE), 500))
    groups = viewer_groups()
    hidden = hidden_node_ids(data, groups)
    monitors = visible_monitors(data, groups)
    ts = watch.targets(data)
    t = watch.find(data, key, ts) if len(key) <= KEY_MAX else None
    if not _visible(data, t, groups, hidden, monitors):
        return _not_found()
    answer = watch.answer_for(watch.load(), t, factor=watch.stretch(ts))
    answer["on"] = _checks_on()
    return no_store(make_response(jsonify(_for_viewer(answer, groups))))


@admin_bp.route("/checks/run", methods=["POST"])
@write_required
def check_run():
    body = request.get_json(silent=True)
    if (not isinstance(body, dict) or set(body) != {"key"} or not isinstance(body["key"], str)
            or not 0 < len(body["key"]) <= KEY_MAX):
        return jsonify(BAD_BODY), 400
    key = body["key"]
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError) as e:
        log.error("v2 checks: lab data unreadable: %s", type(e).__name__)
        return jsonify(UNREADABLE), 500
    groups = viewer_groups()
    ts = watch.targets(data)
    t = watch.find(data, key, ts)
    if t is None:
        why = watch.not_asked(data, key)
        if why and why["why"] == "unmanaged":
            return jsonify(UNMANAGED), 409
        if why and why["why"] == authority.MONITOR:
            return jsonify({**KUMA, "monitor": why["monitor"]}), 409
        return _not_found()
    if not _visible(data, t, groups, hidden_node_ids(data, groups), visible_monitors(data, groups)):
        return _not_found()
    if not _checks_on():
        return jsonify(OFF), 409
    outcome, value = watch.ask_now(data, key, ts=ts)
    if outcome in ("soon", "spent"):
        resp = make_response(jsonify({**(SOON if outcome == "soon" else SPENT), "retry_after": value}), 429)
        resp.headers["Retry-After"] = str(value)
        return resp
    if outcome == "none":
        return _not_found()
    answer = {**_for_viewer(value, groups), "on": True, "asked": outcome == "asked"}
    if outcome == "held":
        answer["stored"] = True
    return jsonify(answer)



DIAGNOSE_BAD_BODY = {"error": 'expected {"id": "<a host id>"} and nothing else'}
NO_PLACE = {"error": "no such host"}
PLANNED = {"error": "this host is planned, not built: there is nothing to ask yet", "why": "planned"}
DIAGNOSE_SOON = {"error": "this host was asked a moment ago: ask again shortly", "why": "soon"}
DIAGNOSE_SPENT = {"error": "the checks' budget for this minute cannot cover these steps: ask again shortly",
                  "why": "spent"}


@admin_bp.route("/diagnose", methods=["POST"])
@write_required
def diagnose_place():
    import diagnose
    body = request.get_json(silent=True)
    if (not isinstance(body, dict) or set(body) != {"id"} or not isinstance(body["id"], str)
            or not 0 < len(body["id"]) <= KEY_MAX):
        return jsonify(DIAGNOSE_BAD_BODY), 400
    pid = body["id"]
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError) as e:
        log.error("v2 diagnose: lab data unreadable: %s", type(e).__name__)
        return jsonify(UNREADABLE), 500
    hidden = hidden_node_ids(data, viewer_groups())
    known = any(isinstance(n, dict) and n.get("id") == pid for n in data.get("nodes") or [])
    if not known or pid in hidden:
        return jsonify(NO_PLACE), 404
    if not _checks_on():
        return jsonify(OFF), 409
    outcome, value = diagnose.diagnose(data, pid, hidden=hidden)
    if outcome in ("soon", "spent"):
        resp = make_response(jsonify({**(DIAGNOSE_SOON if outcome == "soon" else DIAGNOSE_SPENT),
                                      "retry_after": value}), 429)
        resp.headers["Retry-After"] = str(value)
        return resp
    if outcome == "unmanaged":
        return jsonify(UNMANAGED), 409
    if outcome == "planned":
        return jsonify(PLANNED), 409
    if outcome != "asked":
        return jsonify(NO_PLACE), 404
    return jsonify(value)
