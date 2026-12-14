import logging

from flask import jsonify

from . import activity
import threats
from context import atlas

from .admin import admin_bp

log = logging.getLogger("atlas.api.v2")


def _index():
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError):
        return {}
    return threats.node_index(data)


@admin_bp.route("/activity/pressure")
def activity_pressure():
    try:
        heard = threats.heard()
    except Exception:
        heard = None
    return jsonify(activity.joined(activity.pressure(), _index(), heard=heard))


@admin_bp.route("/activity/sign-ins")
def activity_sign_ins():
    reading = activity.last_used()
    return jsonify({**reading, "places": activity.places_last_used(reading, _index())})


def report_readings():
    out = {"feed": {}, "apt_silent": None, "sign_ins": None}
    try:
        from .feeds import build_feed
        out["feed"] = build_feed(atlas())
    except Exception as e:
        log.warning("security report: feed unavailable: %s", e)
    try:
        press = activity.pressure_kept()
        if press:
            out["apt_silent"] = activity.joined(press, _index(), heard=threats.heard()).get("apt_silent")
    except Exception as e:
        log.warning("security report: apt not read: %s", e)
    try:
        out["sign_ins"] = activity.last_used_kept()
    except Exception as e:
        log.warning("security report: sign-ins not read: %s", e)
        out["sign_ins"] = {"error": "the logs could not be read just now", "hosts": {}}
    return out
