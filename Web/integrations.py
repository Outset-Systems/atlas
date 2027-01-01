import json
import logging
import os
import threading

import envnames
import settings
from engines import registry

log = logging.getLogger("atlas.live.integrations")

GROUPS = {
    "sources": (
        "ATLAS_SIGNALS_SOURCES",
        "ATLAS_PROM_URL",
        "ATLAS_LOKI_URL",
        "ATLAS_KUMA_URL",
        "ATLAS_KUMA_API_KEY",
        "ATLAS_DECOYS_URL",
        "ATLAS_DECOYS_KEY",
        "ATLAS_DECOYS_PATH",
    ),
    "realm": (
        "HUB_URL",
        "ATLAS_SCROLL_ROOT",
        "ATLAS_BEAT_TOKEN",
    ),
    "glass": (
        "ATLAS_EMBED_HOSTS",
        "ATLAS_EMBED_SERVICES",
        "ATLAS_EMBED_PROBE",
        "ATLAS_WHOIS",
    ),
    "connections": (
        "ATLAS_PROXMOX_URL", "ATLAS_PROXMOX_TOKEN", "ATLAS_PROXMOX_INSECURE",
        "ATLAS_PORTAINER_URL", "ATLAS_PORTAINER_KEY", "ATLAS_PORTAINER_INSECURE",
        "ATLAS_KOMODO_URL", "ATLAS_KOMODO_KEY", "ATLAS_KOMODO_SECRET", "ATLAS_KOMODO_INSECURE",
        "ATLAS_NETBOX_URL", "ATLAS_NETBOX_API_TOKEN", "ATLAS_NETBOX_INSECURE",
        "ATLAS_UNIFI_URL", "ATLAS_UNIFI_SITE", "ATLAS_UNIFI_API_KEY", "ATLAS_UNIFI_USERNAME",
        "ATLAS_UNIFI_PASSWORD", "ATLAS_UNIFI_INSECURE", "ATLAS_KUMA_INSECURE",
        "ATLAS_WINDOWS_URL", "ATLAS_WINDOWS_USERNAME", "ATLAS_WINDOWS_PASSWORD",
        "ATLAS_DIRECTORY_URL", "ATLAS_DIRECTORY_USERNAME", "ATLAS_DIRECTORY_PASSWORD",
        "ATLAS_SNMP_TARGETS", "ATLAS_SNMP_VERSION", "ATLAS_SNMP_USER",
        "ATLAS_SNMP_AUTH_PROTO", "ATLAS_SNMP_AUTH_PASS",
        "ATLAS_SNMP_PRIV_PROTO", "ATLAS_SNMP_PRIV_PASS", "ATLAS_SNMP_COMMUNITY",
        "ATLAS_PROXMOX_LOOK_MINUTES", "ATLAS_PORTAINER_LOOK_MINUTES",
        "ATLAS_KOMODO_LOOK_MINUTES", "ATLAS_NETBOX_LOOK_MINUTES",
        "ATLAS_UNIFI_LOOK_MINUTES", "ATLAS_KUMA_LOOK_MINUTES",
        "ATLAS_SNMP_LOOK_MINUTES",
        "ATLAS_M365_TENANT", "ATLAS_M365_CLIENT_ID", "ATLAS_M365_CLIENT_SECRET",
    ),
}
ALLOWED = GROUPS["sources"] + GROUPS["realm"] + GROUPS["glass"] + GROUPS["connections"]
BOOLS = ("ATLAS_EMBED_SERVICES", "ATLAS_EMBED_PROBE", "ATLAS_WHOIS", "ATLAS_PROXMOX_INSECURE",
         "ATLAS_PORTAINER_INSECURE", "ATLAS_KOMODO_INSECURE", "ATLAS_NETBOX_INSECURE",
         "ATLAS_UNIFI_INSECURE", "ATLAS_KUMA_INSECURE")
LOOK_MINUTES = ("ATLAS_PROXMOX_LOOK_MINUTES", "ATLAS_PORTAINER_LOOK_MINUTES",
                "ATLAS_KOMODO_LOOK_MINUTES", "ATLAS_NETBOX_LOOK_MINUTES",
                "ATLAS_UNIFI_LOOK_MINUTES", "ATLAS_KUMA_LOOK_MINUTES",
                "ATLAS_SNMP_LOOK_MINUTES")
LOOK_MIN_MINUTES = 15
LOOK_MAX_MINUTES = 10080
SNMP_MAX_TARGETS = 32
SNMP_VERSIONS = ("", "v3", "v2c")
SNMP_AUTH_PROTOS = ("", "sha256", "sha1")
SNMP_PRIV_PROTOS = ("", "aes128", "none")
TARGET_LISTS = ("ATLAS_SNMP_TARGETS",)


def flag(name, default=True):
    raw = get(name).strip()
    if raw == "":
        return default
    return raw == "1"


SECRETS = ("ATLAS_KUMA_API_KEY", "ATLAS_DECOYS_KEY", "ATLAS_BEAT_TOKEN", "ATLAS_PROXMOX_TOKEN",
           "ATLAS_PORTAINER_KEY", "ATLAS_KOMODO_KEY", "ATLAS_KOMODO_SECRET", "ATLAS_NETBOX_API_TOKEN",
           "ATLAS_UNIFI_API_KEY", "ATLAS_UNIFI_USERNAME", "ATLAS_UNIFI_PASSWORD",
           "ATLAS_WINDOWS_USERNAME", "ATLAS_WINDOWS_PASSWORD",
           "ATLAS_DIRECTORY_USERNAME", "ATLAS_DIRECTORY_PASSWORD",
           "ATLAS_SNMP_AUTH_PASS", "ATLAS_SNMP_PRIV_PASS", "ATLAS_SNMP_COMMUNITY",
           "ATLAS_M365_CLIENT_SECRET")
SECRET_HOMES = {"ATLAS_KUMA_URL": ("ATLAS_KUMA_API_KEY",),
                "ATLAS_DECOYS_URL": ("ATLAS_DECOYS_KEY",),
                "ATLAS_PROXMOX_URL": ("ATLAS_PROXMOX_TOKEN",),
                "ATLAS_PORTAINER_URL": ("ATLAS_PORTAINER_KEY",),
                "ATLAS_KOMODO_URL": ("ATLAS_KOMODO_KEY", "ATLAS_KOMODO_SECRET"),
                "ATLAS_NETBOX_URL": ("ATLAS_NETBOX_API_TOKEN",),
                "ATLAS_UNIFI_URL": ("ATLAS_UNIFI_API_KEY", "ATLAS_UNIFI_USERNAME", "ATLAS_UNIFI_PASSWORD"),
                "ATLAS_WINDOWS_URL": ("ATLAS_WINDOWS_USERNAME", "ATLAS_WINDOWS_PASSWORD"),
                "ATLAS_DIRECTORY_URL": ("ATLAS_DIRECTORY_USERNAME", "ATLAS_DIRECTORY_PASSWORD"),
                "ATLAS_SNMP_TARGETS": ("ATLAS_SNMP_AUTH_PASS", "ATLAS_SNMP_PRIV_PASS", "ATLAS_SNMP_COMMUNITY"),
                "ATLAS_M365_TENANT": ("ATLAS_M365_CLIENT_SECRET",)}
URLS = ("ATLAS_PROM_URL", "ATLAS_LOKI_URL", "ATLAS_KUMA_URL", "ATLAS_DECOYS_URL", "HUB_URL",
        "ATLAS_PROXMOX_URL", "ATLAS_PORTAINER_URL", "ATLAS_KOMODO_URL", "ATLAS_NETBOX_URL",
        "ATLAS_UNIFI_URL", "ATLAS_WINDOWS_URL")
LDAPS_URLS = ("ATLAS_DIRECTORY_URL",)
SOURCES = registry.listed_names()
SOURCE_NEEDS = registry.needs()

DECOYS_PATH_DEFAULT = "/api/tripwires"

_lock = threading.Lock()
_cache = {"mtime": None, "data": {}}
_said = None


def valid_decoys_path(value):
    v = str(value or "")
    return (0 < len(v) <= 200 and v.startswith("/") and not v.startswith("//")
            and not any(c.isspace() or c in "?#\\" for c in v))


def valid_unifi_site(value):
    from importers.unifi import SITE_OK
    return bool(SITE_OK.match(str(value or "")))


def valid_m365_tenant(value):
    from upstreams import m365_graph
    return m365_graph.valid_tenant(str(value or ""))


def valid_look_minutes(value):
    text = str(value or "").strip()
    if text in ("", "0"):
        return True
    if not text.isdigit():
        return False
    n = int(text)
    return LOOK_MIN_MINUTES <= n <= LOOK_MAX_MINUTES


def parse_snmp_targets(raw):
    import ipaddress
    import re
    import watch

    text = str(raw or "").strip()
    if not text:
        return []
    tokens = [t.strip() for t in re.split(r"[\s,;]+", text) if t.strip()]
    if len(tokens) > SNMP_MAX_TARGETS:
        raise ValueError(f"List at most {SNMP_MAX_TARGETS} SNMP devices.")
    out, seen = [], set()
    _ip_range = re.compile(r"^\d+\.\d+\.\d+\.\d+-\d")
    _host_ok = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$")
    for tok in tokens:
        if "/" in tok or "*" in tok or "://" in tok or _ip_range.match(tok):
            raise ValueError("List explicit device addresses only, not subnets, ranges or wildcards.")
        host, port = tok, 161
        if tok.startswith("["):
            if "]" not in tok:
                raise ValueError(f"Invalid SNMP target {tok!r}.")
            inner, rest = tok[1:].split("]", 1)
            host = inner
            if rest:
                if not rest.startswith(":") or not rest[1:].isdigit():
                    raise ValueError(f"Invalid port on SNMP target {tok!r}.")
                port = int(rest[1:])
        elif tok.count(":") == 1:
            h_part, p_part = tok.rsplit(":", 1)
            if not p_part.isdigit():
                raise ValueError(f"Invalid port on SNMP target {tok!r}.")
            host, port = h_part, int(p_part)
        elif tok.count(":") > 1:
            host = tok
        if not (1 <= port <= 65535):
            raise ValueError("An SNMP port must be between 1 and 65535.")
        if watch.refused_host(host):
            raise ValueError("That address is not one Atlas will ask.")
        try:
            ip = ipaddress.ip_address(host.split("%", 1)[0])
            if watch._refused_ip(ip) or ip == ipaddress.IPv4Address("255.255.255.255"):
                raise ValueError("That address is not one Atlas will ask.")
            norm_host = str(ip).lower()
        except ValueError as e:
            if "not one Atlas will ask" in str(e):
                raise
            if not _host_ok.match(host):
                raise ValueError(f"Invalid SNMP host {host!r}.") from None
            norm_host = host.lower()
        pair = (norm_host, port)
        if pair not in seen:
            seen.add(pair)
            out.append(pair)
    return out


def validate_snmp_targets(raw):
    try:
        parse_snmp_targets(raw)
        return None
    except ValueError as e:
        return str(e)


def decoys_path():
    raw = get("ATLAS_DECOYS_PATH").strip()
    if not raw:
        return DECOYS_PATH_DEFAULT
    if not valid_decoys_path(raw):
        log.warning("ATLAS_DECOYS_PATH %r is not an absolute path; using %s",
                    raw, DECOYS_PATH_DEFAULT)
        return DECOYS_PATH_DEFAULT
    return raw


def path():
    return os.environ.get("ATLAS_INTEGRATIONS") or os.path.join(
        settings.DATA_DIR, "integrations.json")


def stamp():
    try:
        return os.path.getmtime(path())
    except OSError:
        return None


def _load():
    global _said
    p = path()
    try:
        mtime = os.path.getmtime(p)
    except OSError:
        _cache["mtime"], _cache["data"] = None, {}
        return {}
    if _cache["mtime"] != mtime:
        try:
            with open(p, encoding="utf-8") as fh:
                loaded = json.load(fh)
            if not isinstance(loaded, dict):
                raise ValueError("not a JSON object")
            renamed = {}
            for k, v in loaded.items():
                new = envnames.new_name(k)
                if new in ALLOWED and (new == k or new not in loaded):
                    renamed[new] = v
            _cache["data"] = renamed
            _cache["mtime"] = mtime
        except (OSError, ValueError) as exc:
            if _said != (p, str(exc)):
                _said = (p, str(exc))
                log.warning("integrations file unreadable, falling back to the environment",
                            exc_info=True)
            return {}
    _said = None
    return _cache["data"]


def _env(name):
    if name in SECRETS:
        return envnames.secret(name)
    return (envnames.env(name) or "").strip()


def _stored(name):
    raw = _load().get(name)
    if not raw:
        return ""
    if name in SECRETS:
        try:
            import crypto_at_rest
            return crypto_at_rest.decrypt_text(str(raw)) or ""
        except Exception:
            log.warning("integrations: stored %s does not open with the master key", name)
            return ""
    return str(raw)


def get(name, default=""):
    if name not in ALLOWED:
        return default
    return _stored(name) or _env(name) or default


def moves_secret(url_key, proposed, saving=False):
    if url_key in TARGET_LISTS:
        raw = str(proposed.get(url_key) or "").strip()
        if not raw:
            return False
        try:
            want = set(parse_snmp_targets(raw))
        except ValueError:
            return False
        if not want:
            return False
        allowed = set()
        for existing in (get(url_key), _env(url_key)):
            try:
                allowed |= set(parse_snmp_targets(existing))
            except ValueError:
                pass
        if want <= allowed:
            return False
    else:
        url = str(proposed.get(url_key) or "").strip().rstrip("/")
        if not url or url in (get(url_key).rstrip("/"), _env(url_key).rstrip("/")):
            return False
    for name in SECRET_HOMES.get(url_key, ()):
        typed = str(proposed.get(name) or "").strip()
        cleared = saving and name in proposed and proposed[name] is None and not _env(name)
        if not typed and not cleared and get(name):
            return True
    return False


def sources():
    out = {}
    for key in ALLOWED:
        if _stored(key):
            out[key] = "settings"
        elif _env(key):
            out[key] = "deployment"
        else:
            out[key] = "unset"
    return out


def describe():
    src = sources()
    out = {}
    for key in ALLOWED:
        value = get(key)
        out[key] = {
            "value": "" if key in SECRETS else value,
            "set": bool(value),
            "source": src[key],
            "secret": key in SECRETS,
        }
    return out


def enabled_sources():
    raw = get("ATLAS_SIGNALS_SOURCES")
    return [s.strip().lower() for s in raw.split(",") if s.strip()]


def save(values):
    for key in (values or {}):
        if key not in ALLOWED:
            raise ValueError(f"{key} is not an integration setting")
    from filelock import exclusive, lock_for
    from jsonio import write_json_atomic
    with _lock, exclusive(lock_for(path())):
        _cache["mtime"] = None
        clean = _merge(values)
        os.makedirs(os.path.dirname(path()), exist_ok=True)
        write_json_atomic(path(), clean)
        _cache["mtime"] = None
    log.info("integration settings saved (%d keys)", len(clean))
    return describe()


def _merge(values):
    clean = {k: v for k, v in _load().items() if v}
    for key, raw in (values or {}).items():
        if key in SECRETS:
            if raw is None:
                clean.pop(key, None)
                continue
            text = str(raw).strip()
            if text == "":
                continue
            import crypto_at_rest
            clean[key] = crypto_at_rest.encrypt_text(text)
        else:
            text = str(raw or "").strip()
            if text:
                clean[key] = text
            else:
                clean.pop(key, None)
    return clean
