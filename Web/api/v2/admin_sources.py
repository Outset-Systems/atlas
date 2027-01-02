import glob
import logging
import os
import re
from urllib.parse import unquote_plus

from flask import jsonify

import settings
from context import atlas
from security import actor

from . import _body, _part, admin
from .admin import (
    _probe_allowed, _secret_stays_home, _valid_url, admin_bp,
)
from .auth import write_required

log = logging.getLogger("atlas.api.v2")


def _hub_state():
    try:
        hub = atlas().signals
        last = hub.last_sources()
        return {"enabled": list(getattr(hub, "enabled", [])), "last": last}
    except Exception:
        return {"enabled": [], "last": {}}


class _Moved(Exception):
    pass


def _asked(url, **kwargs):
    import requests
    r = requests.get(url, timeout=5, allow_redirects=False, **kwargs)
    if 300 <= r.status_code < 400:
        where = "".join(c for c in str(getattr(r, "headers", {}).get("Location") or "") if c.isprintable())
        raise _Moved(where[:120] or "somewhere else")
    return r


_PROBE_NAMES = {"prometheus": "Prometheus", "loki": "Loki", "kuma": "Kuma", "decoys": "the decoy feed"}


def _probe(kind, url, key, path=None, verify=True):
    base = (url or "").rstrip("/")
    if not base:
        return False, "no URL to ask"
    try:
        if kind == "prometheus":
            r = _asked(base + "/-/ready")
            r.raise_for_status()
            q = _asked(base + "/api/v1/query", params={"query": "count(up == 1)"})
            q.raise_for_status()
            res = q.json().get("data", {}).get("result", [])
            n = int(float(res[0]["value"][1])) if res else 0
            return True, f"Prometheus is ready — {n} watchfire{'s' if n != 1 else ''} up"
        if kind == "loki":
            r = _asked(base + "/ready")
            r.raise_for_status()
            return True, "Loki is ready"
        if kind == "kuma":
            r = _asked(base + "/metrics", auth=("", key) if key else None, verify=verify)
            if r.status_code == 401:
                return False, "Kuma refused the key"
            r.raise_for_status()
            n = sum(1 for line in r.text.splitlines() if line.startswith("monitor_status{"))
            return True, f"Kuma answers — {n} monitor{'s' if n != 1 else ''}"
        if kind == "decoys":
            import envnames
            import integrations
            header = envnames.env("ATLAS_DECOYS_KEY_HEADER")
            r = _asked(base + (path or integrations.decoys_path()), headers={header: key or ""})
            if r.status_code in (401, 403, 404):
                return False, "the decoy feed did not admit that key"
            r.raise_for_status()
            stones = r.json().get("stones", {})
            n = len(stones)
            return True, f"the decoy feed answers — {n} decoy{'s' if n != 1 else ''} charted"
        return False, f"unknown source {kind!r}"
    except _Moved as e:
        why = "the key is not sent on" if kind in ("kuma", "decoys") else "Atlas does not follow it"
        return False, f"{_PROBE_NAMES[kind]} redirected to {e}, and {why}. Use the final URL."
    except Exception as e:
        return False, f"did not answer: {e.__class__.__name__}: {str(e)[:120]}"


_PROBE_FIELDS = {"prometheus": ("ATLAS_PROM_URL", None),
                 "loki": ("ATLAS_LOKI_URL", None),
                 "kuma": ("ATLAS_KUMA_URL", "ATLAS_KUMA_API_KEY"),
                 "decoys": ("ATLAS_DECOYS_URL", "ATLAS_DECOYS_KEY")}


def _chart_packs():
    import chart_catalogue
    import chart_packs
    out = chart_packs.summary(chart_catalogue.PACKS)
    out["setting"] = "ATLAS_CHART_PACKS"
    return out


@admin_bp.route("/chart-packs")
def chart_packs_get():
    return jsonify(_chart_packs())


@admin_bp.route("/integrations")
def integrations_get():
    import integrations
    return jsonify({"settings": integrations.describe(),
                    "allowed": list(integrations.ALLOWED),
                    "groups": {k: list(v) for k, v in integrations.GROUPS.items()},
                    "sources": list(integrations.SOURCES),
                    "hub": _hub_state()})


_SECRETISH = ("KEY", "SECRET", "PASSWORD", "TOKEN")
_SECRETISH_PARAMS = _SECRETISH + ("PASSWD", "PWD")


def _query_secrets_hidden(value):
    head, mark, query = value.partition("?")
    if not mark:
        return value
    pairs = []
    for pair in query.split("&"):
        name, equals, _ = pair.partition("=")
        if equals and any(tag in unquote_plus(name).upper() for tag in _SECRETISH_PARAMS):
            pair = name + "=***"
        pairs.append(pair)
    return head + mark + "&".join(pairs)


def _known_env_names():
    import integrations
    import auth_config
    names = set()
    web = os.path.dirname(os.path.abspath(settings.__file__))
    pattern = re.compile(r'"((?:ATLAS|PROMETHEUS)_[A-Z0-9_]+|HUB_URL)"')
    tests = os.path.join(web, "tests") + os.sep
    for path in glob.glob(os.path.join(web, "**", "*.py"), recursive=True):
        if path.startswith(tests):
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                names |= set(pattern.findall(fh.read()))
        except OSError:
            pass
    names |= set(integrations.ALLOWED)
    names |= set(auth_config.ALLOWED)
    names |= {"ATLAS_AUTH_MODE", "ATLAS_HUB_SECRET", "ATLAS_HUB_SECRET_FILE",
              "ATLAS_HUB_AUTH_HEADER", "ATLAS_ADMIN_GROUP", "ATLAS_THEME", "HUB_URL", "ATLAS_METRICS_TOKEN", "ATLAS_METRICS_TOKEN_FILE",
              "ATLAS_KUMA_URL", "ATLAS_KUMA_API_KEY", "ATLAS_KUMA_API_KEY_FILE",
              "ATLAS_DECOYS_URL", "ATLAS_DECOYS_KEY", "ATLAS_DECOYS_KEY_FILE",
              "ATLAS_DECOYS_KEY_HEADER", "ATLAS_DECOYS_PATH",
              "ATLAS_TRIPWIRES_WEBHOOK", "ATLAS_TRIPWIRES_SECRET", "ATLAS_TRIPWIRES_SECRET_FILE",
              "ATLAS_TRIPWIRES_STATE", "ATLAS_TRIPWIRES_REQUIRE_TIME",
              "ATLAS_LOKI_URL", "ATLAS_INTEGRATIONS", "PROMETHEUS_MULTIPROC_DIR"}
    return sorted(names)


@admin_bp.route("/deployment")
def deployment_view():
    import auth_config
    import integrations
    layer = {"settings": "settings", "deployment": "environment", "unset": "default"}
    stored = integrations.sources()
    dir_stored, dir_values = auth_config.sources(), auth_config.effective()
    from urllib.parse import urlsplit, urlunsplit
    from flask import current_app

    def shown(name, value, secret):
        if secret:
            return "set" if value else "unset"
        if "?" in value and value.index("?") < value.rfind("@"):
            scheme = re.match(r"[A-Za-z][A-Za-z0-9+.-]*://", value)
            return (scheme.group(0) if scheme else "") + "***"
        try:
            u = urlsplit(value)
            if u.password or u.username:
                host = u.hostname or ""
                if u.port:
                    host += f":{u.port}"
                return urlunsplit((u.scheme, f"{u.username or ''}:***@{host}", u.path, u.query, u.fragment))
        except ValueError:
            pass
        if "@" in value:
            scheme, sep, rest = value.partition("://")
            return (scheme + sep if sep else "") + "***@" + rest.rpartition("@")[2]
        return value

    rows = []
    for name in _known_env_names():
        secret = any(tag in name for tag in _SECRETISH) or name in integrations.SECRETS
        if name in integrations.ALLOWED:
            value, source = integrations.get(name), layer[stored[name]]
        elif name in auth_config.ALLOWED:
            value, source = dir_values[name], layer[dir_stored[name]]
        else:
            import envnames
            value = os.environ.get(name, "") or (
                (envnames.env(name) or "") if envnames.is_set(name) else "")
            source = "environment" if value else "default"
            if name == "ATLAS_DATA_BACKEND":
                why = getattr(settings, "DATA_BACKEND_WHY", "")
                eff = settings.DATA_BACKEND
                value = f"{eff} ({why})" if (source == "default" and why) else eff
                warn = getattr(settings, "DATA_BACKEND_WARNING", "")
                if warn:
                    value = f"{value} · {warn}"
            elif name == "ATLAS_DB_URL" and not value:
                import store
                value = store.db_url()
            elif name == "ATLAS_DATA" and not value:
                value = settings.DATA_PATH
            elif name == "ATLAS_MULTI_SITE" and settings.MULTI_SITE and settings.DATA_BACKEND == "file":
                value = f"{value or '1'} (no effect on JSON file)"
        rows.append({"name": name, "source": source, "secret": secret,
                     "value": _query_secrets_hidden(shown(name, value, secret))})
    import envnames
    token_set = bool(envnames.secret("ATLAS_METRICS_TOKEN"))
    return jsonify({"version": settings.APP_VERSION, "mode": settings.auth_config().get("mode", ""),
                    "metrics": bool(current_app.config.get("METRICS_ENABLED")) and token_set,
                    "metrics_registry": bool(current_app.config.get("METRICS_ENABLED")),
                    "metrics_token": token_set,
                    "knobs": rows})


@admin_bp.route("/integrations/test", methods=["POST"])
@write_required
def integrations_test():
    if not _probe_allowed(actor()):
        return jsonify({"ok": False, "error": "Too many tests in a minute — wait a moment."}), 429
    import integrations
    body = _body()
    kind = str(body.get("kind") or "").strip().lower()
    if kind not in _PROBE_FIELDS:
        return jsonify({"ok": False, "error": f"not a source that can be tested: {kind!r}"}), 400
    proposed = _part(body, "settings")
    unknown = [k for k in proposed if k not in integrations.ALLOWED]
    if unknown:
        return jsonify({"ok": False, "error": f"not an integration setting: {unknown[0]}"}), 400
    url_key, secret_key = _PROBE_FIELDS[kind]
    url = str(proposed.get(url_key) or "").strip() or integrations.get(url_key)
    if not url:
        return jsonify({"ok": False, "error": f"No URL is set for {kind} — nothing to ask."}), 400
    if not _valid_url(url):
        return jsonify({"ok": False, "error": "That is not an http(s) URL with a host."}), 400
    if integrations.moves_secret(url_key, proposed):
        return jsonify({"ok": False, "error": _secret_stays_home()}), 400
    key = (str(proposed.get(secret_key) or "").strip() or integrations.get(secret_key)) if secret_key else None
    path = None
    if kind == "decoys":
        path = str(proposed.get("ATLAS_DECOYS_PATH") or "").strip() or None
        if path and not integrations.valid_decoys_path(path):
            return jsonify({"ok": False, "error": "ATLAS_DECOYS_PATH must be an absolute "
                                                  "path like /api/tripwires."}), 400
    extra = {"path": path} if path else {}
    if kind == "kuma":
        ticked = str(proposed.get("ATLAS_KUMA_INSECURE") or "").strip()
        if (ticked or integrations.get("ATLAS_KUMA_INSECURE").strip()) == "1":
            extra["verify"] = False
    ok, detail = admin._probe(kind, url, key, **extra)
    log.info("v2: source test %s by %s: ok=%s", kind, actor(), ok)
    return jsonify({"ok": ok, "detail": detail if ok else "", "error": "" if ok else detail})


@admin_bp.route("/integrations", methods=["POST"])
@write_required
def integrations_save():
    import integrations
    proposed = _part(_body(), "settings")
    unknown = [k for k in proposed if k not in integrations.ALLOWED]
    if unknown:
        return jsonify({"error": f"not an integration setting: {unknown[0]}"}), 400

    def in_force(key):
        given = proposed.get(key)
        if key in integrations.SECRETS:
            if given is None and key in proposed:
                return ""
            return str(given or "").strip() or integrations.get(key)
        if key in proposed:
            return str(given or "").strip() or integrations._env(key)
        return integrations.get(key)

    for key in integrations.URLS + integrations.LDAPS_URLS:
        value = in_force(key)
        ldaps = key in integrations.LDAPS_URLS
        if value and not _valid_url(value, ("ldaps",) if ldaps else ("http", "https")):
            said = "an ldaps:// address" if ldaps else "an http(s) URL"
            return jsonify({"error": f"{key} must be {said} with a host."}), 422
        if integrations.moves_secret(key, proposed, saving=True):
            return jsonify({"error": _secret_stays_home()}), 422
    for key in integrations.TARGET_LISTS:
        value = in_force(key)
        if value:
            err = integrations.validate_snmp_targets(value)
            if err:
                return jsonify({"error": err}), 422
        if integrations.moves_secret(key, proposed, saving=True):
            return jsonify({"error": _secret_stays_home()}), 422
    for key, allowed in (("ATLAS_SNMP_VERSION", integrations.SNMP_VERSIONS),
                         ("ATLAS_SNMP_AUTH_PROTO", integrations.SNMP_AUTH_PROTOS),
                         ("ATLAS_SNMP_PRIV_PROTO", integrations.SNMP_PRIV_PROTOS)):
        if key in proposed and str(proposed.get(key) or "").strip().lower() not in allowed:
            return jsonify({"error": f"Invalid value for {key}."}), 422
    hosts = str(proposed.get("ATLAS_EMBED_HOSTS", "") or "")
    if ";" in hosts or "\n" in hosts or "\r" in hosts:
        return jsonify({"error": "ATLAS_EMBED_HOSTS is a space-separated list of origins — no ';' or newlines."}), 422
    decoys_path = str(proposed.get("ATLAS_DECOYS_PATH", "") or "").strip()
    if decoys_path and not integrations.valid_decoys_path(decoys_path):
        return jsonify({"error": "ATLAS_DECOYS_PATH must be an absolute path on the decoy "
                                 "feed, like /api/tripwires — no scheme, host, query or spaces."}), 422
    site = str(proposed.get("ATLAS_UNIFI_SITE", "") or "").strip()
    if site and not integrations.valid_unifi_site(site):
        return jsonify({"error": "ATLAS_UNIFI_SITE is the site's short name from the controller's "
                                 "address, like default: letters, digits, - and _ only."}), 422
    tenant = str(proposed.get("ATLAS_M365_TENANT", "") or "").strip()
    if tenant and not integrations.valid_m365_tenant(tenant):
        return jsonify({"error": "ATLAS_M365_TENANT is the tenant's id or its domain name, like "
                                 "contoso.onmicrosoft.com: letters, digits, - and dots only."}), 422
    if integrations.moves_secret("ATLAS_M365_TENANT", proposed, saving=True):
        return jsonify({"error": _secret_stays_home()}), 422
    for key in integrations.BOOLS:
        if key in proposed and str(proposed.get(key) or "").strip() not in ("", "0", "1"):
            return jsonify({"error": f"{key} must be 1, 0, or blank (the deployment's value)."}), 422
    for key in integrations.LOOK_MINUTES:
        if key in proposed and not integrations.valid_look_minutes(proposed.get(key)):
            return jsonify({"error": f"{key} must be off (0 or blank) or between "
                                     f"{integrations.LOOK_MIN_MINUTES} and {integrations.LOOK_MAX_MINUTES} minutes."}), 422
    wanted = [s.strip().lower() for s in in_force("ATLAS_SIGNALS_SOURCES").split(",") if s.strip()]
    bad = [s for s in wanted if s not in integrations.SOURCES]
    if bad:
        return jsonify({"error": f"unknown signals source: {bad[0]} — one of "
                                 f"{', '.join(integrations.SOURCES)}"}), 422
    for src, need in integrations.SOURCE_NEEDS.items():
        if src in wanted and not in_force(need):
            return jsonify({"error": f"the {src} source needs {need} before it can be enabled."}), 422
    try:
        described = integrations.save(proposed)
    except Exception as e:
        log.warning("v2: integration settings save failed: %s", e)
        return jsonify({"error": f"could not save: {e}"}), 500
    log.info("v2: integration settings changed by %s", actor())
    try:
        atlas().signals.reload()
    except Exception:
        pass
    return jsonify({"ok": True, "settings": described, "hub": _hub_state()})
