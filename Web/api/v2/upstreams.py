from flask import jsonify, make_response

import cloud_view
from context import atlas
from redaction import no_store, sees_everything, viewer_groups

from . import bp
from .feeds import _redact_feed, build_feed


def _blocks():
    if cloud_view.active():
        return {}
    ctx = atlas()
    feed = build_feed(ctx)
    groups = viewer_groups()
    if not sees_everything(groups):
        feed = _redact_feed(ctx, feed, groups)
    return feed.get("upstreams") or {}


@bp.route("/upstreams")
def upstreams_list():
    return no_store(make_response(jsonify({"upstreams": _blocks()})))


@bp.route("/upstreams/<uid>")
def upstream_one(uid):
    block = _blocks().get(uid)
    if block is None:
        return no_store(make_response(jsonify({"error": "no such upstream"}), 404))
    return no_store(make_response(jsonify(block)))
