import ipaddress
import logging
import os
import re

import envnames
import theme as _theme


log = logging.getLogger("atlas.settings")

APP_KEY = "atlas"

APP_NAME = _theme.T["app_name"]
APP_BRAND = os.environ.get("ATLAS_BRAND", "").strip() or "The Atlas"
APP_VERSION = "0.2.0-dev.135"
ACCENT_COLOR = "#C9A554"

HERE = os.path.dirname(os.path.abspath(__file__))

ENV_REJECTED = []


def _rejected(name, raw, used):
    entry = (name, str(raw)[:40], str(used))
    if entry not in ENV_REJECTED:
        ENV_REJECTED.append(entry)


def env_flag(name, default=False, strict=False, unknown=None):
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    if strict:
        if raw in ("1", "0"):
            return raw == "1"
        _rejected(name, raw, "off")
        return False
    said = envnames.yes_no(raw)
    if said is None:
        said = default if unknown is None else unknown
        _rejected(name, raw, "on" if said else "off")
    return said

HOST = os.environ.get("ATLAS_HOST", "0.0.0.0")
def _log_level(raw):
    level = (raw or "").strip().upper() or "INFO"
    if isinstance(getattr(logging, level, None), int):
        return level
    _rejected("ATLAS_LOG_LEVEL", raw, "INFO")
    return "INFO"


LOG_LEVEL = _log_level(os.environ.get("ATLAS_LOG_LEVEL", "INFO"))

def _parse_log_levels(raw):
    levels, rejected = {}, []
    for part in (raw or "").split(","):
        part = part.strip()
        if not part:
            continue
        name, _, level = part.partition("=")
        name, level = name.strip(), level.strip().upper()
        if not name or not isinstance(getattr(logging, level, None), int):
            rejected.append(part)
            continue
        levels[name] = level
    return levels, rejected


LOG_LEVELS, LOG_LEVELS_REJECTED = _parse_log_levels(
    os.environ.get("ATLAS_LOG_LEVELS", ""))
DEBUG = env_flag("ATLAS_DEBUG", strict=True)
GZIP = env_flag("ATLAS_GZIP", default=True)

def data_dir():
    return os.path.dirname(os.environ.get("ATLAS_DATA", "/data/lab-data.json")) or "."


DATA_PATH = os.environ.get("ATLAS_DATA", "/data/lab-data.json")
DEFAULT_DATA_PATH = os.path.join(HERE, "default-lab-data.json")
DATA_DIR = data_dir()

SITE_SLUG = os.environ.get("ATLAS_SITE", "default")
MULTI_SITE = env_flag("ATLAS_MULTI_SITE")

FALLBACK = os.environ.get("ATLAS_FALLBACK", "empty").lower().strip()

STARTERS_DIR = os.environ.get("ATLAS_STARTERS", "").strip()
STARTER = os.environ.get("ATLAS_STARTER", "").strip().lower()


def bundled_shown():
    if FALLBACK != "bundled":
        return False
    if DATA_BACKEND == "file":
        return not os.path.exists(DATA_PATH)
    import labdata
    return not labdata.db_seeded(SITE_SLUG)

POSITIONS_PATH = os.environ.get("ATLAS_POSITIONS", os.path.join(DATA_DIR, "positions.json"))
RACK_PATH = os.environ.get("ATLAS_RACK", os.path.join(DATA_DIR, "rack.json"))
TOPOLOGY_LAYOUT_PATH = os.environ.get("ATLAS_TOPOLOGY_LAYOUT",
                                      os.path.join(DATA_DIR, "topology-layout.json"))
REVISIONS_DIR = os.environ.get("ATLAS_REVISIONS", os.path.join(DATA_DIR, "revisions"))
OBSERVED_PATH = os.environ.get("ATLAS_OBSERVED", os.path.join(DATA_DIR, "observed.json"))
EVENTS_PATH = os.environ.get("ATLAS_EVENTS", os.path.join(DATA_DIR, "events.json"))
SOURCE_STATE_PATH = os.path.join(DATA_DIR, "source-state.json")
WORKERS_PATH = os.path.join(DATA_DIR, "workers.json")
LOOKS_STATE_PATH = os.path.join(DATA_DIR, "scheduled-looks.json")
REPORTS_DIR = os.environ.get("ATLAS_REPORTS", os.path.join(DATA_DIR, "reports"))
MAINTENANCE_PATH = os.environ.get("ATLAS_MAINTENANCE", os.path.join(DATA_DIR, "maintenance.json"))
RENEWALS_PATH = os.environ.get("ATLAS_RENEWALS_FILE", os.path.join(DATA_DIR, "renewals.json"))
CHECKS_HISTORY_PATH = os.environ.get("ATLAS_CHECKS_HISTORY_FILE",
                                     os.path.join(DATA_DIR, "checks-history.db"))


def checks_history_path():
    return os.environ.get("ATLAS_CHECKS_HISTORY_FILE") or CHECKS_HISTORY_PATH


def scheduled_looks_locked():
    return (os.environ.get("ATLAS_SCHEDULED_LOOKS") or "").strip().lower() in envnames.NO


def snmp_locked():
    return (os.environ.get("ATLAS_SNMP") or "").strip().lower() in envnames.NO


BEATS_PATH = os.environ.get("ATLAS_BEATS", os.path.join(DATA_DIR, "heartbeats.json"))

BEATS_DIR = os.environ.get("ATLAS_BEATS_DIR", os.path.join(DATA_DIR, "beats"))

MAPS_DIR = os.environ.get("ATLAS_MAPS", os.path.join(DATA_DIR, "maps"))

WORLD_TILES = os.environ.get("ATLAS_WORLD_TILES", "").strip()
DEFAULT_WORLD_TILES = os.path.join(HERE, "default-world-tiles.pmtiles")
LOADED_WORLD_TILES = os.path.join(DATA_DIR, "world-tiles.pmtiles")


def world_tiles_path():
    if WORLD_TILES:
        return WORLD_TILES if os.path.isfile(WORLD_TILES) else ""
    if bundled_shown():
        import starters
        return starters.tiles_path()
    if (DATA_BACKEND == "file" or not MULTI_SITE) and os.path.isfile(LOADED_WORLD_TILES):
        return LOADED_WORLD_TILES
    return ""

ADDRESS_LOOKUP = os.environ.get("ATLAS_ADDRESS_LOOKUP", "").strip()

ALERTS_ENABLED = env_flag("ATLAS_ALERTS")
ALERT_HOSTS = os.environ.get("ATLAS_ALERT_HOSTS", "").strip()
PUBLIC_URL = os.environ.get("ATLAS_PUBLIC_URL", "").strip()
ALERTS_PATH = os.environ.get("ATLAS_ALERTS_FILE", os.path.join(DATA_DIR, "alerts.json"))
ALERTS_STATE_PATH = os.environ.get("ATLAS_ALERTS_STATE", os.path.join(DATA_DIR, "alerts-state.json"))
ALERT_LOG_PATH = os.environ.get("ATLAS_ALERT_LOG", os.path.join(DATA_DIR, "alert-deliveries.jsonl"))


def alerts_on():
    return bool(ALERTS_ENABLED and ALERT_HOSTS)

ALLOW_INSECURE = env_flag("ATLAS_ALLOW_INSECURE", strict=True)

INSECURE_COOKIES = os.environ.get("ATLAS_INSECURE_COOKIES", "").strip() in ("1", "true", "yes")


def auth_mode():
    return (envnames.env("ATLAS_AUTH_MODE") or "standalone").lower().strip()


def env_int(name, default, floor, zero_off=False):
    raw = os.environ.get(name, str(default)).strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        _rejected(name, raw, default)
        return default
    if zero_off and value == 0:
        return 0
    if value < floor:
        _rejected(name, raw, default)
        return default
    return value


def beat_token():
    try:
        import integrations
        value = integrations.get("ATLAS_BEAT_TOKEN")
        if value:
            return value
    except Exception:
        pass
    return envnames.secret("ATLAS_BEAT_TOKEN") or None


def threats_path():
    return os.environ.get("ATLAS_THREATS_FILE") or os.path.join(data_dir(), "threats.db")


def accounts_seen_path():
    return os.environ.get("ATLAS_ACCOUNTS_SEEN_FILE") or os.path.join(data_dir(), "accounts-seen.db")


def windows_ca_file():
    for name in ("ATLAS_WINDOWS_CA_FILE", "ATLAS_LDAP_CA_FILE"):
        value = (os.environ.get(name) or "").strip()
        if value:
            return name, value
    return None


def komodo_ca_file():
    value = (os.environ.get("ATLAS_KOMODO_CA_FILE") or "").strip()
    return ("ATLAS_KOMODO_CA_FILE", value) if value else None


def directory_ca_file():
    for name in ("ATLAS_DIRECTORY_CA_FILE", "ATLAS_LDAP_CA_FILE"):
        value = (os.environ.get(name) or "").strip()
        if value:
            return name, value
    return None


def directory_extra_groups():
    raw = (os.environ.get("ATLAS_LDAP_ADMIN_GROUPS") or "").strip()
    parts = raw.split(";") if ";" in raw else raw.split(",")
    out = []
    for p in (x.strip() for x in parts):
        m = re.match(r"CN=((?:\\.|[^,])+),", p, re.IGNORECASE)
        name = (m.group(1) if m else p).strip()
        if name and name not in out:
            out.append(name)
    return out


def accounts_db_path():
    explicit = os.environ.get("ATLAS_ACCOUNTS_DB")
    if explicit:
        return explicit
    return os.path.join(data_dir(), "accounts.db")


def _read_only():
    explicit = os.environ.get("ATLAS_READONLY")
    if explicit is not None and explicit.strip():
        return env_flag("ATLAS_READONLY", unknown=True)
    return auth_mode() not in ("hub", "accounts", "hybrid") and not ALLOW_INSECURE


READ_ONLY = _read_only()


def _choose_backend():
    raw = os.environ.get("ATLAS_DATA_BACKEND", "").strip().lower()
    if raw:
        if raw in ("file", "db"):
            return raw, "explicit"
        raise ValueError(f"ATLAS_DATA_BACKEND must be 'file' or 'db', not {raw!r}.")
    if os.path.exists(DATA_PATH):
        return "file", "json map found"
    if READ_ONLY:
        try:
            import store
            if store.sqlite_has_seeded_site():
                return "db", "sqlite map found"
        except Exception:
            pass
        return "file", "read-only"
    return "db", "new install"


DATA_BACKEND, DATA_BACKEND_WHY = _choose_backend()
DATA_BACKEND_WARNING = ""


def multi_site_db():
    return DATA_BACKEND == "db" and bool(MULTI_SITE)


DEFAULT_STYLE = os.environ.get("ATLAS_DEFAULT_STYLE", "").strip()
DEMO_TRUST = os.environ.get("ATLAS_DEMO_TRUST", "").strip()
_DEMO_LINK = os.environ.get("ATLAS_DEMO_LINK", "").strip()
DEMO_LINK = _DEMO_LINK if _DEMO_LINK.startswith("https://") and " " not in _DEMO_LINK else ""


def _demo_maps(raw):
    out = []
    for part in str(raw or "").split(";"):
        name, sep, href = part.partition("=")
        name, href = " ".join(name.split())[:40], href.strip()
        if sep and name and href.startswith("https://") and " " not in href and len(out) < 6:
            out.append({"name": name, "href": href})
    return out


DEMO_MAPS = _demo_maps(os.environ.get("ATLAS_DEMO_MAPS", ""))


LOGIN_MAX_USER = env_int("ATLAS_LOGIN_MAX_USER", 5, 1)
LOGIN_MAX_IP = env_int("ATLAS_LOGIN_MAX_IP", 20, 1)
LOGIN_WINDOW_S = env_int("ATLAS_LOGIN_WINDOW_MIN", 15, 1) * 60

SESSION_IDLE_S = env_int("ATLAS_SESSION_IDLE_MIN", 60, 1) * 60
SESSION_ABS_S = env_int("ATLAS_SESSION_ABS_HOURS", 12, 1) * 3600
PORT = env_int("ATLAS_PORT", 5006, 1)


def _parse_trusted(raw):
    raw = (raw or "").strip()
    if not raw:
        return ()
    if raw.isdigit():
        log.warning("ATLAS_TRUSTED_PROXIES=%r is a hop count; that form is refused — name "
                    "the proxy addresses/CIDRs instead. Trusting no proxy "
                    "until it is fixed.", raw)
        return ()
    nets = []
    for token in raw.split(","):
        token = token.strip()
        if not token:
            continue
        try:
            nets.append(ipaddress.ip_network(token, strict=False))
        except ValueError:
            log.warning("ATLAS_TRUSTED_PROXIES entry %r is not an IP or CIDR; ignoring it.",
                        token)
    return tuple(nets)

TRUSTED_PROXIES = _parse_trusted(os.environ.get("ATLAS_TRUSTED_PROXIES"))
MAX_IP_KEY = 64

INGEST_ENABLED = env_flag("ATLAS_INGEST_ENABLED", strict=True)


def mfa_required():
    return (os.environ.get("ATLAS_MFA_REQUIRED", "") or "").strip().lower()

def embed_hosts():
    import integrations
    return integrations.get("ATLAS_EMBED_HOSTS")


def embed_services():
    import integrations
    return integrations.flag("ATLAS_EMBED_SERVICES", default=True)


def embed_probe():
    import integrations
    return integrations.flag("ATLAS_EMBED_PROBE", default=True)


def whois_enabled():
    import integrations
    return integrations.flag("ATLAS_WHOIS", default=True)


def diagnose_outside():
    return (os.environ.get("ATLAS_DIAGNOSE_OUTSIDE") or "").strip()



def auth_config():
    mode = auth_mode()
    out = {"mode": mode, "user": "", "admin": False, "mfa": False,
           "session": "", "source": "", "emblem": "", "canSignOut": False,
           "passkeys": False, "passkeyHost": "", "passkeyCount": 0, "mfaRequired": False}
    if mode == "standalone":
        return out
    try:
        import atlas_auth
        import security
        out["user"] = security.actor()
        out["admin"] = bool(security.is_admin())
        out["session"] = atlas_auth.session_source()
        if atlas_auth.sessions_enabled():
            acc = atlas_auth.current_account()
            out["mfa"] = bool(acc and acc.get("mfa_enabled"))
            out["source"] = (acc or {}).get("source", "")
            out["emblem"] = (acc or {}).get("emblem", "")
            out["canSignOut"] = out["session"] == "atlas"
            out["mfaRequired"] = bool(acc and atlas_auth.mfa_policy_applies(acc))
            if out["canSignOut"]:
                import passkeys
                out["passkeys"] = passkeys.for_account(acc)
                out["passkeyHost"] = passkeys.rp_id() if out["passkeys"] else ""
                out["passkeyCount"] = (passkeys.accounts_count(acc)
                                       if out["passkeys"] else 0)
    except Exception:
        log.warning("auth_config: could not resolve the viewer", exc_info=True)
    return out


def hub_url():
    from flask import request
    given = request.headers.get("X-Hub-URL")
    if given:
        return given
    import integrations
    return integrations.get("HUB_URL")


def _scroll_root():
    import integrations
    return integrations.get("ATLAS_SCROLL_ROOT")


def client_config():
    auth = auth_config()
    try:
        from notebook import notes_home
    except ImportError:
        notes_home = None
    out = {
        "hubUrl": hub_url(),
        "scrollRoot": _scroll_root(),
        "version": APP_VERSION,
        "auth": auth,
        "notesHome": notes_home(bool(auth.get("admin"))) if notes_home else "",
        "theme": _theme.client(),
        "whois": whois_enabled(),
        "demoTrust": bool(DEMO_TRUST),
        "demoThreats": _demo_threats(),
        "demoLink": DEMO_LINK,
        "demoMaps": DEMO_MAPS,
        "demoMap": _demo_map_name(),
    }
    return out


def _demo_threats():
    import demothreats
    return demothreats.enabled()


def _demo_map_name():
    if not bundled_shown():
        return ""
    import starters
    return starters.shown_name()


def writes_enabled():
    return not READ_ONLY
