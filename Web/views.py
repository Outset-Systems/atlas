import html
import logging
import os

from flask import Blueprint, jsonify, make_response, render_template, request, send_file

import demoreports
import mapart
import redaction
import reports
import settings
import worldtiles
from context import atlas
from security import is_admin

log = logging.getLogger("atlas.web.views")

bp = Blueprint("views", __name__)


@bp.route("/")
def index():
    title = _realm_title()
    seeded = atlas().reader.seeded()
    style = _default_style()
    tiles = _world_tiles()
    return render_template(
        "index.html",
        editable=settings.writes_enabled() and is_admin(),
        seeded=seeded,
        demo=not seeded and settings.FALLBACK == "bundled",
        client_config=_client_config(style),
        world_tiles=bool(tiles),
        world_tiles_v=worldtiles.version(tiles) if tiles else "",
        world_buildings=worldtiles.buildings_of(tiles) if tiles else "",
        streets_fetch=not worldtiles.refusal(settings, atlas().backend),
        ground=_ground(),
        map_image=_map_image(style),
        realm_title=title,
        veil_title=_veil_title(title),
    )


GROUNDS = ("world", "picture")


def ground_of(data):
    meta = data.get("meta") if isinstance(data, dict) else None
    said = meta.get("ground") if isinstance(meta, dict) else None
    return said if said in GROUNDS else "world"


GROUND_COOKIE = "atlas_ground"


def _ground():
    seen = request.cookies.get(GROUND_COOKIE)
    if seen in GROUNDS:
        return seen
    try:
        data, _, _ = atlas().dataset()
    except (OSError, ValueError):
        return "world"
    return ground_of(data)


def _realm_title():
    try:
        data, _, _ = atlas().dataset()
        title = str((data.get("meta") or {}).get("title") or "").strip()
    except (OSError, ValueError):
        title = ""
    return title or settings.APP_BRAND


def _veil_title(title):
    short = title[:-len(" Atlas")] if title.endswith(" Atlas") else title
    return (short or title).upper()


def _default_style():
    if not settings.DEFAULT_STYLE:
        return None
    from api.v2.reads import maps_for_viewer
    return next((m for m in maps_for_viewer() if m["name"] == settings.DEFAULT_STYLE), None)


def _client_config(style):
    config = settings.client_config()
    if style:
        config["defaultStyle"] = style
    return config


def _map_image(style=None):
    if style:
        return style["url"]
    try:
        data, _, _ = atlas().dataset()
        name = (data.get("meta") or {}).get("map_image") or mapart.DEFAULT
    except (OSError, ValueError):
        name = mapart.DEFAULT
    path, bundled = mapart.resolve(name)
    if path:
        return mapart.url_of(os.path.basename(path), bundled)
    return mapart.url_of(mapart.DEFAULT, True)


@bp.route("/world-tiles")
def world_tiles():
    path = _world_tiles()
    if not path:
        return jsonify({"error": "no tile file"}), 404
    resp = send_file(path, mimetype="application/octet-stream", conditional=True, max_age=3600)
    resp.cache_control.public = False
    resp.cache_control.private = True
    return redaction.vary_on_viewer(resp)


def _world_tiles():
    path = settings.world_tiles_path()
    if not path or not redaction.sees_everything(redaction.viewer_groups()):
        return ""
    return path


@bp.route("/map-art/<name>")
def map_art(name):
    blob, kind = mapart.read_upload(name)
    if blob is None:
        return jsonify({"error": "no such render"}), 404
    if not kind:
        log.warning("refusing to serve map art %s: not a raster image",
                    mapart.safe_name(name))
        return jsonify({"error": "that render is not a usable image"}), 415

    resp = make_response(blob)
    resp.headers["Content-Type"] = mapart.MIMETYPES[kind]
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Content-Disposition"] = "inline"
    resp.headers["Cache-Control"] = "private, max-age=300"
    return resp


def _demo_report(name):
    if name != "uptime":
        return demoreports.security()
    from api.v2.feeds import _redact_feed, build_feed
    from redaction import redact_for_groups, sees_everything, viewer_groups
    ctx = atlas()
    try:
        raw, _, _ = ctx.dataset()
    except (OSError, ValueError):
        return "_The board could not read the map._"
    groups = viewer_groups()
    feed = build_feed(ctx)
    if not (sees_everything(groups) and is_admin()):
        feed = _redact_feed(ctx, feed, groups, data=raw)
    return demoreports.uptime(redact_for_groups(raw)[0], feed)


@bp.route("/report/sla")
def report_sla():
    from urllib.parse import urlencode

    import sla_report
    from api.v2 import checks
    days, target, problem = checks.uptime_report_args()
    if problem:
        days, target = sla_report.DEFAULT_DAYS, sla_report.DEFAULT_TARGET
    try:
        made = checks.uptime_report(days, target)
    except (OSError, ValueError):
        resp = make_response("<!doctype html><meta charset='utf-8'><title>Uptime report</title>"
                             "<p>The report could not read the map.</p>", 500)
        resp.headers["Cache-Control"] = "no-store"
        return resp

    def link(days=days, target=target, fmt=None):
        query = urlencode({"days": days, "target": f"{target:g}"})
        if fmt == "csv":
            return f"../api/v2/reports/uptime?{query}&format=csv"
        return f"sla?{query}"

    resp = make_response(sla_report.to_html(made, link))
    resp.headers["Cache-Control"] = "no-store"
    return resp


@bp.route("/report/<name>")
def report(name):
    status = 200
    if demoreports.enabled() and name in demoreports.NAMES:
        body = _demo_report(name)
    elif name in reports.REPORTS and not is_admin():
        body, status = "_This scroll is kept for an admin._", 403
    elif name == "security":
        from api.v2.admin_activity import report_readings
        body = reports._security_scroll(report_readings())
    elif name in reports.REPORTS:
        body, _ = reports._read_report(name)
        if body is None:
            body = "_The scribes have not yet delivered this report._"
    else:
        body, status = "_No such scroll._", 404
    page = (
        "<!doctype html><meta charset='utf-8'>"
        f"<title>{html.escape(name)} report</title>"
        "<style>body{background:#1d2021;color:#ebdbb2;margin:0;padding:1.2rem 1.6rem;}"
        "pre{font:12.5px/1.55 'Cascadia Code',Consolas,monospace;white-space:pre-wrap;"
        "word-break:break-word;margin:0;}</style>"
        f"<pre>{html.escape(body)}</pre>"
    )
    resp = make_response(page, status)
    resp.headers["Cache-Control"] = "no-cache"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    return resp
