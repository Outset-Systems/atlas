import logging

from flask import jsonify, send_file

import dataset as ds
import starters
from context import atlas
from security import actor

from .admin import _store_refusal, admin_bp
from .auth import write_required

log = logging.getLogger("atlas.api.v2")


def _empty(ctx):
    try:
        return ctx.store.empty()
    except (ds.RejectedError, OSError, ValueError):
        return False


@admin_bp.route("/starters")
def starters_list():
    return jsonify({"starters": [s.describe() for s in starters.listed()],
                    "empty": _empty(atlas())})


@admin_bp.route("/starters/<ident>/thumb")
def starters_thumb(ident):
    starter = starters.find(ident)
    path, mimetype = starter.picture() if starter else ("", "")
    if not path:
        return jsonify({"error": "no picture for that starting map"}), 404
    resp = send_file(path, mimetype=mimetype, conditional=True)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@admin_bp.route("/starters/<ident>", methods=["POST"])
@write_required
def starters_load(ident):
    starter = starters.find(ident)
    if starter is None:
        return jsonify({"error": "no such starting map"}), 404
    ctx = atlas()
    try:
        result = starters.load(ctx, starter, actor())
    except (ds.ConflictError, ds.BusyError, ds.RejectedError) as e:
        return _store_refusal(e)
    except ValueError as e:
        return jsonify({"error": str(e), "problems": [str(e)]}), 422
    except OSError as e:
        log.error("v2: could not begin from %s: %s", starter.id, e)
        return jsonify({"error": f"could not save: {e}"}), 500
    return jsonify(result)
