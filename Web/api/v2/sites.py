import hashlib
from datetime import timezone

from flask import abort, jsonify, make_response, request

import redaction
import settings
from context import atlas
from redaction import (cleared, hidden_slugs, hidden_words, link_cleared, private_no_cache,
                       redact_for_groups, sees_everything, vary_on_viewer, viewer_groups)

from . import bp

NODE_STATUSES = ("documented", "retired", "all")


def _db_only():
    if atlas().backend != "db" or not settings.MULTI_SITE:
        abort(404)


def _iso(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _site_or_404(session, slug):
    from store.labdata import get_site
    site = get_site(session, slug)
    if site is None:
        return None, (jsonify({"error": f"no such site: {slug!r}"}), 404)
    return site, None


@bp.route("/sites")
def list_sites():
    _db_only()
    from sqlalchemy import func, select
    from store import session_scope
    from store.models import Node, Site, Zone

    groups = viewer_groups()
    with session_scope() as session:
        out = []
        for site in session.scalars(select(Site).order_by(Site.slug)):
            if sees_everything(groups):
                nodes = session.scalar(
                    select(func.count(Node.id))
                    .where(Node.site_id == site.id, Node.status != "retired"))
            else:
                nodes = sum(1 for n in session.scalars(
                    select(Node).where(Node.site_id == site.id, Node.status != "retired"))
                    if cleared(n.extra_json if isinstance(n.extra_json, dict) else {}, groups))
            zones = session.scalar(
                select(func.count(Zone.id)).where(Zone.site_id == site.id))
            out.append({
                "slug": site.slug,
                "name": site.name,
                "data_version": site.data_version,
                "updated_at": _iso(site.updated_at),
                "counts": {"zones": zones, "nodes": nodes},
            })
    return private_no_cache(jsonify({"sites": out}))


@bp.route("/sites/<slug>/lab-data")
def site_lab_data(slug):
    _db_only()
    from store import session_scope
    from store.labdata import dump_labdata, site_stamp
    from validation import validate

    with session_scope() as session:
        site, err = _site_or_404(session, slug)
        if err:
            return err
        stamp = site_stamp(session, slug)
        data = dump_labdata(session, slug)

    problems = validate(data)
    data, gkey = redact_for_groups(data)
    resp = make_response(jsonify(data))
    version, ts = stamp
    gtag = hashlib.sha1(gkey.encode("utf-8")).hexdigest()[:8]
    resp.set_etag(f"{settings.APP_VERSION}-{slug}-{version}-{ts}-{gtag}")
    resp.headers["Cache-Control"] = "private, no-cache"
    if problems:
        resp.headers["X-Atlas-Data-Problems"] = str(len(problems))
    return vary_on_viewer(resp.make_conditional(request))


@bp.route("/sites/<slug>/nodes")
def site_nodes(slug):
    _db_only()
    from sqlalchemy import select
    from store import session_scope
    from store.models import Node

    status = (request.args.get("status") or "documented").lower()
    if status not in NODE_STATUSES:
        return jsonify({"error": f"status must be one of {list(NODE_STATUSES)}"}), 400
    source = request.args.get("source")

    groups = viewer_groups()
    with session_scope() as session:
        site, err = _site_or_404(session, slug)
        if err:
            return err
        q = select(Node).where(Node.site_id == site.id)
        if status != "all":
            q = q.where(Node.status == status)
        if source:
            q = q.where(Node.external_source == source)
        rows = list(session.scalars(q.order_by(Node.sort_order, Node.slug)))

        names = slugs = None
        if not sees_everything(groups):
            whole = {"nodes": [{**(n.extra_json or {}), "id": n.slug, "name": n.name, "ip": n.ip}
                               for n in session.scalars(select(Node).where(Node.site_id == site.id))]}
            names, slugs = hidden_words(whole, groups), hidden_slugs(whole, groups)

        def says_hidden(link):
            return redaction._link_says({**(link.extra_json or {}), "label": link.label,
                                         "url": link.url}, names, slugs)

        out = []
        shown = {n.slug for n in rows if cleared(n.extra_json or {}, groups)}
        for n in rows:
            extra = n.extra_json or {}
            if not cleared(extra, groups):
                continue
            out.append({
                "id": n.slug,
                "name": n.name,
                "kind": n.kind,
                "zone": n.zone_slug,
                "parent": n.parent_slug if n.parent_slug in shown or sees_everything(groups) else None,
                "ip": n.ip,
                "hw": n.hw,
                "role": None if redaction._names_hidden(n.role, "words", names, slugs) else n.role,
                "status": n.status,
                "x": n.x, "y": n.y, "layout_locked": n.layout_locked,
                "source": n.external_source,
                "external_ref": n.external_ref,
                "first_seen": _iso(n.first_seen),
                "last_imported": _iso(n.last_imported),
                "links": [{"label": l.label, "url": l.url}
                          for l in n.links
                          if link_cleared(l.extra_json or {}, groups) and not says_hidden(l)],
            })
    resp = make_response(jsonify({"site": slug, "count": len(out), "nodes": out}))
    return private_no_cache(resp)


@bp.route("/sites/<slug>/observed")
def site_observed(slug):
    _db_only()
    from sqlalchemy import select
    from store import session_scope
    from store.models import Node, ObservedNode

    show_all = request.args.get("all") in ("1", "true", "yes")
    groups = viewer_groups()
    everything = sees_everything(groups)
    with session_scope() as session:
        site, err = _site_or_404(session, slug)
        if err:
            return err
        q = select(ObservedNode).where(ObservedNode.site_id == site.id)
        if not show_all:
            q = q.where(ObservedNode.matched_node_id.is_(None))
        rows = list(session.scalars(q.order_by(ObservedNode.ip, ObservedNode.id)))
        all_nodes = list(session.scalars(select(Node).where(Node.site_id == site.id)))
        node_slugs = {n.id: n.slug for n in all_nodes}
        if not everything:
            visible_ids = {n.id for n in all_nodes
                           if cleared(n.extra_json or {}, groups)}
            rows = [o for o in rows
                    if o.matched_node_id is not None
                    and o.matched_node_id in visible_ids]
        out = [{
            "ip": o.ip,
            "mac": o.mac,
            "hostname": o.hostname,
            "vendor": (o.raw_json or {}).get("vendor"),
            "ports": (o.raw_json or {}).get("ports") or [],
            "source": o.source,
            "first_seen": _iso(o.first_seen),
            "last_seen": _iso(o.last_seen),
            "matched_node": node_slugs.get(o.matched_node_id),
            "undocumented": o.matched_node_id is None,
        } for o in rows]
    undocumented = sum(1 for o in out if o["undocumented"])
    resp = make_response(jsonify({"site": slug, "count": len(out),
                                  "undocumented": undocumented, "observed": out}))
    return private_no_cache(resp)
