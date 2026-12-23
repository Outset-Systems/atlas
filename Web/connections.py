import requests

import integrations
import settings
from importers import directory, hyperv, komodo, kuma, netbox, portainer, proxmox, snmp, unifi, windows
from importers.wire import Refused as _Refused

CONNECTORS = (proxmox, hyperv, windows, directory, portainer, komodo, netbox, unifi, kuma, snmp)

SYSTEMS = tuple(m.SYSTEM for m in CONNECTORS)
ASKS_ONLY = ({
    "key": "m365", "name": "Microsoft 365",
    "about": "Microsoft's own word on its service health, for an upstream on the map. "
             "It adds nothing to the map.",
    "credential": "An Entra app with the application permission ServiceHealth.Read.All, "
                  "with admin consent.",
    "note": "Nothing is asked until the Upstreams source is on (add upstream to the live "
            "sources, in Data sources) and the upstream's own poll is ticked on the map, "
            "with m365-graph as its status feed.",
    "fields": (("ATLAS_M365_TENANT", "Tenant", "contoso.onmicrosoft.com, or the tenant's id", "text"),
               ("ATLAS_M365_CLIENT_ID", "Client ID", "the app's application (client) id", "text"),
               ("ATLAS_M365_CLIENT_SECRET", "Client secret", "", "secret")),
},)
_BY_KEY = {s["key"]: s for s in SYSTEMS}
_PROBES = {m.SYSTEM["key"]: m.probe for m in CONNECTORS}
_SURVEYS = {m.SYSTEM["key"]: m.survey for m in CONNECTORS}
_OBSERVERS = {m.SYSTEM["key"]: m.observe for m in CONNECTORS if hasattr(m, "observe")}
_RELAYED = {m.SYSTEM["key"]: m for m in CONNECTORS if m.SYSTEM.get("relay")}


def describe():
    import scheduled_looks
    settings_now = integrations.describe()
    look_meta = scheduled_looks.describe_all()
    out = []

    def described(system):
        fields = []
        for spec in system["fields"]:
            key, label, hint, kind = spec[:4]
            f = settings_now.get(key) or {}
            item = {"key": key, "label": label, "hint": hint, "kind": kind,
                    "value": f.get("value") or "", "set": bool(f.get("set")),
                    "source": f.get("source") or ""}
            if len(spec) > 4:
                item["options"] = [{"value": v, "label": lbl} for v, lbl in spec[4]]
            fields.append(item)
        return fields

    for system in SYSTEMS:
        fields = described(system)
        row = {"key": system["key"], "name": system["name"], "about": system["about"],
               "credential": system["credential"], "fields": fields,
               "observes": system["key"] in _OBSERVERS,
               "relay": system["key"] in _RELAYED,
               "configured": (_RELAYED[system["key"]].reported() if system["key"] in _RELAYED
                              else any(f["kind"] in ("url", "targets") and f["value"] for f in fields))}
        if system["key"] == "snmp" and settings.snmp_locked():
            row["locked"] = True
            row["lock_reason"] = "SNMP is locked off by ATLAS_SNMP=0 in the deployment."
        if system["key"] in look_meta:
            row["look"] = look_meta[system["key"]]
        out.append(row)
    for system in ASKS_ONLY:
        fields = described(system)
        out.append({"key": system["key"], "name": system["name"], "about": system["about"],
                    "credential": system["credential"], "note": system["note"], "fields": fields,
                    "observes": False, "relay": False, "asks_only": True,
                    "configured": all(f["set"] for f in fields)})
    return out


def known(key):
    return key in _BY_KEY


def relayed(key):
    return key in _RELAYED


def field(key, kind):
    return [f[0] for f in _BY_KEY[key]["fields"] if f[3] == kind]


def schemes(key):
    return tuple(_BY_KEY[key].get("schemes") or ("http", "https"))


def credentials(key, value):
    return [value(f[0]) for f in _BY_KEY[key]["fields"] if f[3] in ("secret", "text", "select")]


def insecure(key, value):
    names = field(key, "insecure")
    return bool(names) and str(value(names[0])).strip() == "1"


def ready(key, creds):
    test = _BY_KEY[key].get("ready")
    return test(creds) if test else all(creds)


def saved(key):
    bases = field(key, "url") or field(key, "targets")
    return (integrations.get(bases[0]) if bases else "", credentials(key, integrations.get),
            insecure(key, integrations.get))


_ODD_ANSWER = (ValueError, AttributeError, TypeError, KeyError, OverflowError)


def _with_monitors(rows, notes):
    url, creds, unverified = saved("kuma")
    url = url.rstrip("/")
    if not (url and all(creds)):
        return rows, notes
    from importers import review
    try:
        monitors = kuma.metrics(url, creds, not unverified)
    except (_Refused, requests.exceptions.RequestException, *_ODD_ANSWER) as e:
        why = str(e).rstrip(".") if isinstance(e, _Refused) else "it did not answer"
        return rows, notes + [f"Uptime Kuma is set up but did not list its monitors ({why}), "
                              "so no monitors come with this review."]
    watched = review.watch(rows, monitors)
    if watched:
        notes = notes + [f"Kuma watches {watched} of these host{'' if watched == 1 else 's'}. "
                         "Their monitors land with them."]
    return rows, notes


def _asking_detail(key, url, creds, ask):
    from engines.base import trouble_of
    base = (url or "").rstrip("/")
    relayed_here = key in _RELAYED
    if not relayed_here:
        if not base:
            empty_msg = "No devices listed to ask." if field(key, "targets") else "No URL to ask."
            return False, empty_msg, "error"
        if not ready(key, creds):
            return False, "No credential to ask with.", "error"
    try:
        return True, ask(base), None
    except _Refused as e:
        return False, str(e), trouble_of(e)
    except requests.exceptions.SSLError as e:
        return False, "The certificate was not trusted. If it is self-signed, tick the box.", trouble_of(e)
    except requests.exceptions.RequestException as e:
        return False, f"Did not answer: {e.__class__.__name__}.", trouble_of(e)
    except _ODD_ANSWER as e:
        if relayed_here:
            return False, "The relay's last report could not be read. Wait for its next one.", trouble_of(e)
        return False, "It answered, but not in a way this Atlas understands. Is that the right URL?", trouble_of(e)


def _asking(key, url, creds, ask):
    ok, answer, _ = _asking_detail(key, url, creds, ask)
    return ok, answer


def probe(key, url, creds, insecure=False):
    return _asking(key, url, creds, lambda base: _PROBES[key](base, creds, not insecure))


def survey(key, url, creds, insecure=False):
    def ask(base):
        rows, notes = _SURVEYS[key](base, creds, not insecure)
        return (rows, notes) if key == "kuma" else _with_monitors(rows, notes)
    return _asking(key, url, creds, ask)


def survey_raw_detail(key, url, creds, insecure=False):
    return _asking_detail(key, url, creds, lambda base: _SURVEYS[key](base, creds, not insecure))


def observes(key):
    return key in _OBSERVERS


def observe(key, url, creds, insecure=False):
    return _asking(key, url, creds, lambda base: _OBSERVERS[key](base, creds, not insecure))


def observe_detail(key, url, creds, insecure=False):
    return _asking_detail(key, url, creds, lambda base: _OBSERVERS[key](base, creds, not insecure))


def label(key):
    return _BY_KEY[key]["name"]
