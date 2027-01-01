import logging

from flask import jsonify, request

import filelock
import mapart
from security import actor

from . import _body
from .admin import admin_bp
from .auth import write_required

log = logging.getLogger("atlas.api.v2")


@admin_bp.route("/map-art")
def map_art_list():
    return jsonify({"images": mapart.available(),
                    "default": mapart.DEFAULT,
                    "max_bytes": mapart.MAX_BYTES})


@admin_bp.route("/map-art", methods=["POST"])
@write_required
def map_art_upload():
    upload = request.files.get("image")
    if not upload:
        return jsonify({"error": "send a file as `image`"}), 400
    name = (request.form.get("name") or upload.filename or "").strip()
    try:
        stored = mapart.save(name, upload.read())
    except ValueError as e:
        return jsonify({"error": str(e), "problems": [str(e)]}), 422
    except OSError as e:
        log.error("v2: could not store map art: %s", e)
        return jsonify({"error": f"could not store that render: {e}"}), 500
    log.info("v2: map art %s uploaded by %s", stored, actor())
    return jsonify({"ok": True, "name": stored, "images": mapart.available()})


@admin_bp.route("/map-art/survey", methods=["POST"])
@write_required
def map_art_survey():
    body = _body()
    q = body.get("query") or ""
    import worldsurvey
    try:
        name, display = worldsurvey.survey(q, _country(body))
    except worldsurvey.SurveyError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        log.error("v2: survey failed for %r: %s", q, e, exc_info=True)
        return jsonify({"error": "the survey failed — see the server log"}), 502
    log.info("v2: survey render %s stored by %s", name, actor())
    return jsonify({"ok": True, "name": name, "surveyed": display,
                    "images": mapart.available()})


def _country(body):
    cc = body.get("country")
    return cc if isinstance(cc, str) and len(cc) == 2 and cc.isalpha() and cc.isascii() else None


@admin_bp.route("/locate", methods=["POST"])
@write_required
def locate():
    body = _body()
    q = body.get("query") or ""
    import worldsurvey
    try:
        matches = worldsurvey.locate(q, _country(body))
    except worldsurvey.SurveyError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        log.error("v2: locate failed: %s", e, exc_info=True)
        return jsonify({"error": "the lookup failed — see the server log"}), 502
    log.info("v2: a place was looked up by %s", actor())
    lat, lon, display = matches[0]
    return jsonify({"ok": True, "lat": lat, "lon": lon, "found": display,
                    "matches": [{"lat": a, "lon": o, "found": d} for a, o, d in matches]})


@admin_bp.route("/world-tiles", methods=["POST"])
@write_required
def world_tiles_fetch():
    from context import atlas
    ctx = atlas()
    import worldtiles
    refusal = worldtiles.refusal(ctx.config, ctx.backend)
    if refusal:
        return jsonify({"error": refusal}), 409
    try:
        data, _, _ = ctx.dataset()
        out = ctx.config.LOADED_WORLD_TILES
        summary = worldtiles.cut(data, out)
    except worldtiles.TilesError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        log.error("v2: fetching streets failed: %s", e, exc_info=True)
        return jsonify({"error": "fetching streets failed — see the server log"}), 502
    log.info("v2: streets round %d sites fetched by %s (%d new tiles, buildings %s)",
             summary["sites"], actor(), summary["fetched"], summary.get("buildings") or "the street map's own")
    return jsonify({"ok": True, **summary, "v": worldtiles.version(out)})


@admin_bp.route("/map-art/<name>/layout", methods=["POST"])
@write_required
def map_art_layout(name):
    try:
        saved = mapart.save_layout(name, request.get_json(silent=True))
    except ValueError as e:
        return jsonify({"error": str(e)}), 422
    except OSError as e:
        log.error("v2: could not save the layout of %s: %s", name, e)
        return jsonify({"error": f"could not save that layout: {e}"}), 500
    log.info("v2: layout of map style %s saved by %s (%d spots)", name, actor(), saved)
    from .reads import maps_for_viewer
    return jsonify({"ok": True, "saved": saved, "maps": maps_for_viewer()})


@admin_bp.route("/map-art/<name>", methods=["DELETE"])
@write_required
def map_art_delete(name):
    try:
        mapart.remove(name)
    except ValueError as e:
        return jsonify({"error": str(e)}), 422
    except filelock.LockTimeout:
        resp = jsonify({"error": "a save is holding that render: try again in a moment"})
        resp.headers["Retry-After"] = "2"
        return resp, 503
    except OSError as e:
        return jsonify({"error": f"could not remove that render: {e}"}), 500
    log.info("v2: map art %s removed by %s", name, actor())
    return jsonify({"ok": True, "images": mapart.available()})
