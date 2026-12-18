import datetime
import hashlib
import logging
import os
import secrets

import settings
from filelock import LockTimeout
from jsonio import iso_utc
from jsonstore import JsonStore

log = logging.getLogger("atlas.live.signals")

REFUSED, UNREACHABLE, ERROR = "refused", "unreachable", "error"
SETTLED_S = 600


def _when(text):
    try:
        return datetime.datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=datetime.timezone.utc).timestamp()
    except (TypeError, ValueError):
        return None


def _shape(raw):
    out = {}
    for name, row in (raw.items() if isinstance(raw, dict) else ()):
        if isinstance(row, dict) and _when(row.get("since")) is not None:
            why = row.get("why")
            out[name] = {"since": row["since"], "why": why if why in (REFUSED, UNREACHABLE) else ERROR}
    return out


_STORE = JsonStore(lambda: settings.SOURCE_STATE_PATH, _shape)



RETRY_S = 3600
_MARK_ROUNDS = 100_000

wrote_refusal = False


def refused_path():
    return os.path.join(os.path.dirname(settings.SOURCE_STATE_PATH) or ".", "source-refused.json")


def _shape_refused(raw):
    raw = raw if isinstance(raw, dict) else {}
    rows = raw.get("sources") if isinstance(raw.get("sources"), dict) else {}
    return {"salt": raw["salt"] if isinstance(raw.get("salt"), str) else "",
            "sources": {name: {"with": row["with"], "at": row["at"]} for name, row in rows.items()
                        if isinstance(row, dict) and isinstance(row.get("with"), str)
                        and _when(row.get("at")) is not None}}


_REFUSED = JsonStore(refused_path, _shape_refused)


def _save_refused(kept):
    global wrote_refusal
    _REFUSED.save(kept)
    wrote_refusal = True


def mark(*parts):
    try:
        salt = _REFUSED.load()["salt"]
        if not salt:
            with _REFUSED.locked():
                kept = _REFUSED.load()
                if not kept["salt"]:
                    kept["salt"] = secrets.token_hex(16)
                    _save_refused(kept)
                salt = kept["salt"]
        return hashlib.pbkdf2_hmac("sha256", repr(parts).encode("utf-8"), bytes.fromhex(salt),
                                   _MARK_ROUNDS).hex()
    except (OSError, LockTimeout, ValueError) as e:
        log.debug("no mark for a source's credential (%s)", type(e).__name__)
        return None


def held(name, with_mark, now):
    try:
        row = _REFUSED.load()["sources"].get(name)
        return bool(row and with_mark and row["with"] == with_mark
                    and 0 <= now - _when(row["at"]) < RETRY_S)
    except OSError:
        return False


def refused(name, with_mark, now):
    try:
        with _REFUSED.locked():
            kept = _REFUSED.load()
            news = (kept["sources"].get(name) or {}).get("with") != with_mark
            kept["sources"][name] = {"with": with_mark, "at": iso_utc(now)}
            _save_refused(kept)
            return news
    except (OSError, LockTimeout) as e:
        log.warning("could not keep that %s refused the credential: %s", name, type(e).__name__)
        return True


def answered(name):
    try:
        if name not in _REFUSED.load()["sources"]:
            return
        with _REFUSED.locked():
            kept = _REFUSED.load()
            if kept["sources"].pop(name, None) is not None:
                _save_refused(kept)
    except (OSError, LockTimeout) as e:
        log.warning("could not forget that %s was refused: %s", name, type(e).__name__)


def note(feed, now):
    trouble = feed.get("source_trouble") or {}

    def after(was):
        return {name: {"since": was.get(name, {}).get("since") or iso_utc(now), "why": why}
                for name, why in trouble.items()}
    try:
        if after(_STORE.load()) == _STORE.load():
            return
        with _STORE.locked():
            _STORE.save(after(_STORE.load()))
    except (OSError, LockTimeout) as e:
        log.warning("could not keep the sources' state: %s", e)


def silent(now):
    out = []
    for name, row in _STORE.load().items():
        seconds = int(now - _when(row["since"]))
        if name != "deception" and seconds >= SETTLED_S:
            out.append({"name": name, **row, "seconds": seconds})
    return sorted(out, key=lambda r: (-r["seconds"], r["name"]))


def sentence(row):
    import engines.registry
    said = {REFUSED: "refused Atlas's key or password",
            UNREACHABLE: "has not answered"}.get(row["why"], "answered with an error")
    day = datetime.datetime.fromtimestamp(_when(row["since"])).strftime("%d %b %H:%M").lstrip("0")
    days = row["seconds"] // 86400
    long = f" ({days} day{'' if days == 1 else 's'})" if days else ""
    return f"{engines.registry.label_of(row['name'])} {said}, since {day}{long}"
