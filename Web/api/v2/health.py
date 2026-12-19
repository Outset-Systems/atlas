import logging
import time

from flask import jsonify

import settings
from context import atlas
from jsonio import iso_utc
from hub_auth import app_status

from . import bp

log = logging.getLogger("atlas.api.v2")


def _relay_metric(ctx):
    if ctx.backend != "db" or not settings.MULTI_SITE:
        return []
    from engines.relay import RELAY_MAX_AGE, relay_age_seconds
    age = relay_age_seconds(ctx.site)
    if age is None:
        return []
    stale = age > RELAY_MAX_AGE
    return [{"label": "Relay Stale (min)" if stale else "Relay Age (min)",
             "value": int(age // 60)}]


def _silent_sources(now):
    import source_state
    rows = source_state.silent(now)
    return {"silent": len(rows), "refused": sum(r["why"] == source_state.REFUSED for r in rows),
            "since": rows[0]["since"] if rows else None}


def card():
    ctx = atlas()
    healthy, nodes, zones, services, mtime, problems = True, 0, 0, 0, 0, []
    sources = _silent_sources(time.time())
    import scheduled_looks
    looks = scheduled_looks.health_summary()
    try:
        data, mtime, problems = ctx.dataset()
        places = [n for n in data.get("nodes") or [] if isinstance(n, dict)]
        nodes = len(places)
        zones = len(data.get("zones") or [])
        services = sum(len(n.get("links") or []) for n in places)
    except (OSError, ValueError) as e:
        log.error("health: lab-data unreadable: %s", e)
        healthy = False
    out = app_status(
        app_key=settings.APP_KEY,
        name=settings.APP_BRAND,
        version=settings.APP_VERSION,
        healthy=healthy and not problems,
        summary={
            "headline_metric": nodes,
            "headline_label": "Hosts Charted",
            "secondary_metrics": [
                {"label": "Realms", "value": zones},
                {"label": "Services", "value": services},
                *_relay_metric(ctx),
                *([{"label": "Sources Silent", "value": sources["silent"]}] if sources["silent"] else []),
                *([{"label": "Looks Hung", "value": looks["hung"]}] if looks["hung"] else []),
                *([{"label": "Data Problems", "value": len(problems)}] if problems else []),
            ],
            "latest_activity": iso_utc(mtime),
        },
        icon="map",
        accent=settings.ACCENT_COLOR,
    )
    import annalist
    out["annalist"] = annalist.liveness()
    out["sources"] = sources
    import workers
    out["workers"] = workers.report(time.time())
    out["looks"] = looks
    return out


@bp.route("/health")
def health():
    return jsonify(card())
