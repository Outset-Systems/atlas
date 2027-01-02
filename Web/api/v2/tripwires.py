import logging

from flask import Blueprint, abort, jsonify, make_response, request

import api_tokens
import atlas_auth
import tripwires
from context import atlas
from redaction import vary_on_viewer

from . import bp
from .auth import whole_map_required

log = logging.getLogger("atlas.api.v2")

hook_bp = Blueprint("tripwires_ingest", __name__, url_prefix="/ingest/tripwires")


@hook_bp.before_request
def _fence():
    if not tripwires.enabled():
        abort(404)
    return None


@hook_bp.route("", methods=["POST"], strict_slashes=False)
def trip():
    length = request.content_length
    if length is not None and length > tripwires.MAX_BYTES:
        return jsonify({"error": f"payload too large (max {tripwires.MAX_BYTES} bytes)"}), 413
    ip = atlas_auth.client_ip()
    raw = request.stream.read(tripwires.MAX_BYTES + 1)
    if len(raw) > tripwires.MAX_BYTES:
        return jsonify({"error": f"payload too large (max {tripwires.MAX_BYTES} bytes)"}), 413

    waiting = api_tokens.guessing("tripwires", ip)
    credential, refusal = tripwires.authenticate(raw, stores=not waiting)
    if refusal:
        if waiting:
            return api_tokens.told_to_wait()
        api_tokens.guessed("tripwires", ip)
        return refusal
    if not tripwires.limiter.hit(credential):
        return jsonify({"error": f"rate limit: {tripwires.RATE_LIMIT} requests/minute"}), 429

    payload = tripwires.parse_body(raw)
    if payload is None:
        return jsonify({"error": "expected a JSON object (or OpenCanary's form body)"}), 422
    reading = tripwires.interpret(payload)
    if reading is None:
        return jsonify({"error": "not an OpenCanary, Canarytokens or "
                                 "{tripwire_id, at, kind} payload"}), 422

    claim, refused = tripwires.admit(reading, raw, tripwires.signed_stamp(credential))
    if refused == "repeat":
        return jsonify({"ok": True, "trip": False, "duplicate": True, "source": reading["source"]})
    if refused:
        message, status = tripwires.REFUSALS[refused][1]
        return jsonify({"error": message}), status
    try:
        return _accept(reading)
    except Exception:
        tripwires.forget(claim)
        raise


def _accept(reading):
    if reading["contact_only"]:
        beat = reading.get("beat")
        promised = tripwires.touch(reading["source"], tripped=False, beat=beat)
        said = {"heartbeat": beat["sender"], "promised": promised} if beat else {}
        return jsonify({"ok": True, "trip": False, "source": reading["source"], **said})

    try:
        data, _, _ = atlas().dataset()
        stones = data.get("stones") or []
    except (OSError, ValueError):
        stones = []
    stone = tripwires.match(reading, stones)
    event, coalesced = tripwires.record(reading, stone)
    tripwires.touch(reading["source"], tripped=True)
    return jsonify({"ok": True, "trip": True, "source": reading["source"],
                    "matched": stone is not None,
                    "tripwire": str(stone["id"]) if stone else None,
                    "event": event["id"], "coalesced": coalesced})


bp.register_blueprint(hook_bp)


def _private(payload):
    resp = make_response(jsonify(payload))
    resp.headers["Cache-Control"] = "no-store, private"
    return vary_on_viewer(resp)


@bp.route("/tripwires")
@whole_map_required
def tripwires_read():
    from .feeds import build_feed
    ctx = atlas()
    try:
        data, _, _ = ctx.dataset()
    except (OSError, ValueError):
        data = {}
    try:
        feed = build_feed(ctx)
    except Exception as e:
        log.warning("tripwires: feed unavailable: %s", e)
        feed = {}
    return _private(tripwires.overview(data, feed))


@bp.route("/tripwires/setup")
@whole_map_required
def tripwires_setup():
    return _private(tripwires.setup(request.url_root))
