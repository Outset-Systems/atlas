import logging

from flask import Blueprint, abort, jsonify, request

import api_tokens
import atlas_auth
import ingest
import reporting
import settings
import threats
from context import atlas
from security import actor, bearer_token

from . import bp
from .admin import admin_bp
from .auth import write_required

log = logging.getLogger("atlas.api.v2")


def _refusal(exc):
    return jsonify({"error": str(exc)}), exc.status


def _map():
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError):
        return {}, None
    return threats.node_index(data), reporting.expected_places(data)


def _index():
    return _map()[0]


def _window():
    raw = str(request.args.get("window") or f"{threats.DEFAULT_WINDOW}d").strip().lower()
    try:
        return int(raw[:-1]) if raw.endswith("d") else int(raw)
    except ValueError:
        return -1


@admin_bp.route("/threats")
def threats_read():
    try:
        index, places = _map()
        return jsonify(threats.overview(_window(), index=index, places=places))
    except threats.Refused as e:
        return _refusal(e)


@admin_bp.route("/threats/marks")
def threats_marks():
    return jsonify(threats.kev_nodes(index=_index()))


@admin_bp.route("/threats/acceptances", methods=["POST"])
@write_required
def threats_accept():
    body = request.get_json(silent=True)
    host_id = body.get("host_id") if isinstance(body, dict) else None
    if not isinstance(host_id, int) or isinstance(host_id, bool):
        return jsonify({"error": "expected {host_id, vuln_id, reason, expires_at}"}), 400
    try:
        return jsonify(threats.accept(host_id, body.get("vuln_id"), body.get("reason"),
                                      body.get("expires_at"), actor())), 201
    except threats.Refused as e:
        return _refusal(e)


@admin_bp.route("/threats/acceptances/<int:acc_id>", methods=["DELETE"])
@write_required
def threats_unaccept(acc_id):
    try:
        threats.unaccept(acc_id, actor())
    except threats.Refused as e:
        return _refusal(e)
    return jsonify({"ok": True})


@admin_bp.route("/threats/hosts/<int:host_id>", methods=["DELETE"])
@write_required
def threats_forget(host_id):
    try:
        threats.forget(host_id, actor())
    except threats.Refused as e:
        return _refusal(e)
    return jsonify({"ok": True})


@admin_bp.route("/threats", methods=["DELETE"])
@write_required
def threats_forget_all():
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or body.get("forget") != "everything" or len(body) != 1:
        return jsonify({"error": 'send {"forget": "everything"} to forget every machine'}), 400
    return jsonify({"ok": True, "forgot": threats.forget_all(actor())})


@bp.route("/threats")
def threats_demo_read():
    import demothreats
    if not demothreats.enabled():
        abort(404)
    try:
        index, places = _map()
        return jsonify(demothreats.overview(_window(), index=index, places=places))
    except threats.Refused as e:
        return _refusal(e)


@bp.route("/threats/marks")
def threats_demo_marks():
    import demothreats
    if not demothreats.enabled():
        abort(404)
    return jsonify(threats.marks_of(demothreats.overview(index=_index())))


hook_bp = Blueprint("threats_ingest", __name__, url_prefix="/ingest/packages")
limiter = ingest._RateLimiter(limit=threats.RATE_LIMIT, window=60.0)


@hook_bp.before_request
def _fence():
    if not threats.enabled():
        abort(404)
    if settings.READ_ONLY:
        return jsonify({"error": "this Atlas is read-only"}), 403
    return None


@hook_bp.route("", methods=["POST"], strict_slashes=False)
def receive():
    length = request.content_length
    if length is not None and length > threats.MAX_BYTES:
        return jsonify({"error": f"payload too large (max {threats.MAX_BYTES} bytes)"}), 413
    token, ip = bearer_token(request), atlas_auth.client_ip()
    if api_tokens.guessing("packages", ip):
        return api_tokens.told_to_wait()
    rec, why = api_tokens.packages(token, ip)
    if rec is None:
        api_tokens.guessed("packages", ip)
        if why == "outside":
            return jsonify({"error": "this token is not allowed from this address"}), 403
        return jsonify({"error": "a packages token is required"}), 401
    if not limiter.hit(rec["id"]):
        return jsonify({"error": f"rate limit: {threats.RATE_LIMIT} reports a minute"}), 429
    raw = request.stream.read(threats.MAX_BYTES + 1)
    if len(raw) > threats.MAX_BYTES:
        return jsonify({"error": f"payload too large (max {threats.MAX_BYTES} bytes)"}), 413
    import json
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return jsonify({"error": "expected a JSON object"}), 422
    try:
        report = threats.read_report(body)
    except threats.Refused as e:
        return _refusal(e)
    ok, held = api_tokens.pin_host(rec["id"], report["hostname"])
    if not ok:
        log.warning("threats: token %s (%s's) refused a report for %s", rec["id"], held, report["hostname"])
        if held is None:
            return jsonify({"error": "a packages token is required"}), 401
        return jsonify({"error": f"this token sends for {held} only: make a token for this machine"}), 403
    try:
        out = threats.receive(body, report=report, token_id=rec["id"])
    except threats.Refused as e:
        return _refusal(e)
    log.info("threats: report from %s with token %s", out["host"], rec["id"])
    return jsonify(out)


bp.register_blueprint(hook_bp)
