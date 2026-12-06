import logging

from flask import Response, jsonify, request

import renewals
from security import actor

from .admin import admin_bp
from .auth import write_required

log = logging.getLogger("atlas.api.v2")

_STALE = "someone else changed the renewals while you were editing; reload and try again"


def _listing():
    rows, stamp = renewals.read()
    return {"renewals": renewals.annotate(rows), "summary": renewals.summary(rows), "stamp": stamp,
            "categories": list(renewals.CATEGORIES), "cycles": list(renewals.CYCLES),
            "statuses": list(renewals.STATUSES)}


def _expect(body):
    expect = body.get("expect") if isinstance(body, dict) else None
    return expect if isinstance(expect, str) and expect else None


def _no_stamp():
    return jsonify({"error": "expected `expect`: the stamp the renewals were read with"}), 400


@admin_bp.route("/renewals")
def renewals_read():
    return jsonify(_listing())


@admin_bp.route("/renewals", methods=["POST"])
@write_required
def renewals_put():
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not isinstance(body.get("renewal"), dict):
        return jsonify({"error": "expected {renewal, expect}"}), 400
    expect = _expect(body)
    if expect is None:
        return _no_stamp()
    try:
        saved, _ = renewals.put(body["renewal"], expect=expect)
    except renewals.StaleError:
        return jsonify({"error": _STALE}), 409
    except renewals.Refused as e:
        return jsonify({"error": "that renewal has problems", "problems": e.problems}), 422
    log.info("renewal %s saved by %s", saved.get("id"), actor())
    return jsonify({"ok": True, "id": saved.get("id"), **_listing()})


@admin_bp.route("/renewals/<rid>/delete", methods=["POST"])
@write_required
def renewals_delete(rid):
    expect = _expect(request.get_json(silent=True))
    if expect is None:
        return _no_stamp()
    try:
        renewals.remove(rid, expect=expect)
    except renewals.StaleError:
        return jsonify({"error": _STALE}), 409
    except renewals.Refused as e:
        return jsonify({"error": e.problems[0], "problems": e.problems}), 404
    log.info("renewal %s removed by %s", rid, actor())
    return jsonify({"ok": True, **_listing()})


@admin_bp.route("/renewals/import", methods=["POST"])
@write_required
def renewals_import():
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not isinstance(body.get("csv"), str):
        return jsonify({"error": "expected {csv, expect}"}), 400
    expect = _expect(body)
    if expect is None:
        return _no_stamp()
    try:
        result = renewals.import_csv(body["csv"], expect=expect)
    except renewals.StaleError:
        return jsonify({"error": _STALE}), 409
    except renewals.Refused as e:
        return jsonify({"error": "that file could not be imported", "problems": e.problems}), 422
    log.info("renewals imported by %s: %d added, %d changed", actor(), result["added"], result["changed"])
    return jsonify({"ok": True, "imported": {k: result[k] for k in ("added", "changed", "unchanged", "notes")},
                    **_listing()})


@admin_bp.route("/renewals/export")
def renewals_export():
    return Response(renewals.export_csv(), mimetype="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="renewals.csv"'})
