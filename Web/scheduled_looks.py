import datetime as dt
import logging
import os
import threading
import time

import connections
import demofigures
import discovery
import integrations
import settings
import source_state
from filelock import LockTimeout, exclusive
from jsonio import iso_utc, write_json_atomic

log = logging.getLogger("atlas.live.looks")

LOOK_CONNECTORS = ("proxmox", "portainer", "komodo", "netbox", "unifi", "kuma", "snmp")
INTERVAL_KEYS = {key: f"ATLAS_{key.upper()}_LOOK_MINUTES" for key in LOOK_CONNECTORS}

MIN_MINUTES = integrations.LOOK_MIN_MINUTES
MAX_MINUTES = integrations.LOOK_MAX_MINUTES
LOOK_TIMEOUT_S = 60
SNMP_LOOK_BUDGET_S = 45.0
WAKE_EVERY_S = 60

LOCK_ENV = "ATLAS_SCHEDULED_LOOKS"
_NO = frozenset(("0", "false", "no", "off"))

_active_lock = threading.Lock()
_active_threads = {}


def path():
    return settings.LOOKS_STATE_PATH


def locked():
    return settings.scheduled_looks_locked()


def is_demo():
    return bool(demofigures.enabled() or settings.bundled_shown())


def allowed():
    return not locked() and not is_demo()


def interval_minutes(key):
    if key not in INTERVAL_KEYS:
        return 0
    raw = str(integrations.get(INTERVAL_KEYS[key]) or "").strip()
    if not raw or raw == "0" or not raw.isdigit():
        return 0
    n = int(raw)
    return n if MIN_MINUTES <= n <= MAX_MINUTES else 0


def enabled_connectors():
    out = []
    for key in LOOK_CONNECTORS:
        if key == "snmp" and settings.snmp_locked():
            continue
        mins = interval_minutes(key)
        if mins > 0:
            out.append((key, mins))
    return out


def _epoch(stamp):
    try:
        return dt.datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=dt.timezone.utc).timestamp()
    except (TypeError, ValueError):
        return None


def _shape(raw):
    raw = raw if isinstance(raw, dict) else {}
    rows = raw.get("connectors") if isinstance(raw.get("connectors"), dict) else {}
    out = {}
    for key in LOOK_CONNECTORS:
        row = rows.get(key)
        if not isinstance(row, dict):
            continue
        entry = {
            "at": row.get("at") if isinstance(row.get("at"), str) else None,
            "tried_at": row.get("tried_at") if isinstance(row.get("tried_at"), str) else None,
            "ok": bool(row.get("ok")),
            "error": str(row.get("error") or "")[:300],
            "trouble": str(row.get("trouble") or ""),
            "running_since": row.get("running_since") if isinstance(row.get("running_since"), str) else None,
            "settings_stamp": str(row.get("settings_stamp") or ""),
            "candidates": row.get("candidates") if isinstance(row.get("candidates"), list) else [],
            "notes": [str(n) for n in (row.get("notes") or []) if isinstance(n, str)],
        }
        if isinstance(row.get("targets"), dict):
            targets = {}
            for lbl, info in row["targets"].items():
                if isinstance(lbl, str) and isinstance(info, dict):
                    targets[lbl] = {
                        "key": str(info.get("key") or ""),
                        "status": str(info.get("status") or ""),
                        "at": info.get("at") if isinstance(info.get("at"), str) else None,
                    }
            entry["targets"] = targets
        if isinstance(row.get("next_index"), int) and not isinstance(row.get("next_index"), bool):
            entry["next_index"] = max(0, row["next_index"])
        out[key] = entry
    return {"connectors": out}


def load_state():
    p = path()
    if not os.path.isfile(p):
        return {"connectors": {}}
    try:
        import json
        with open(p, encoding="utf-8") as fh:
            return _shape(json.load(fh))
    except (OSError, ValueError):
        return {"connectors": {}}


def _save_state(state):
    p = path()
    os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
    write_json_atomic(p, _shape(state), keep_backup=False)
    try:
        os.chmod(p, 0o600)
    except OSError:
        pass


def _update_connector(key, fields):
    state = load_state()
    cur = dict(state["connectors"].get(key) or {})
    cur.update(fields)
    state["connectors"][key] = cur
    _save_state(state)
    return state


def _clear_running_since(key, stamp):
    try:
        with exclusive(path() + ".work", timeout=1.0):
            state = load_state()
            cur = state["connectors"].get(key)
            if cur and cur.get("running_since") == stamp:
                cur["running_since"] = None
                _save_state(state)
    except (OSError, LockTimeout):
        pass


def _credential_mark(key, url, creds, insecure):
    from engines.unifi import _saved_at
    return source_state.mark(key, (url or "").rstrip("/"), tuple(creds), not insecure, _saved_at())


def _is_due(entry, now, every_s):
    if not entry:
        return True
    has_refused = entry.get("trouble") == source_state.REFUSED or any(
        t.get("status") in ("refused", "held")
        for t in (entry.get("targets") or {}).values()
    )
    if has_refused:
        if entry.get("settings_stamp") != str(integrations.stamp()):
            return True
    tried = _epoch(entry.get("tried_at"))
    if tried is None:
        return True
    return (now - tried) >= every_s


def _run_connector(key, url, creds, insecure):
    observed = None
    if connections.observes(key):
        ok_obs, ans_obs, trouble_obs = connections.observe_detail(key, url, creds, insecure)
        if not ok_obs:
            if trouble_obs == source_state.REFUSED:
                return {"ok": False, "error": ans_obs, "trouble": trouble_obs,
                        "candidates": [], "notes": [], "observed": None}
            log.debug("scheduled looks: %s observe failed (%s)", key, trouble_obs)
        else:
            observed = ans_obs[0] if isinstance(ans_obs, tuple) else ans_obs

    ok_srv, ans_srv, trouble_srv = connections.survey_raw_detail(key, url, creds, insecure)
    if not ok_srv:
        return {"ok": False, "error": ans_srv, "trouble": trouble_srv or source_state.ERROR,
                "candidates": [], "notes": [], "observed": observed}
    candidates, notes = ans_srv
    return {"ok": True, "error": "", "trouble": "", "candidates": candidates,
            "notes": notes, "observed": observed}


def _look_snmp(url, creds, now, timeout_s=LOOK_TIMEOUT_S):
    from engines.unifi import _saved_at
    from importers import snmp

    if settings.snmp_locked():
        return {"key": "snmp", "ran": False, "why": "locked by ATLAS_SNMP=0"}
    try:
        targets = integrations.parse_snmp_targets(url)
    except ValueError:
        return {"key": "snmp", "ran": False, "why": "not configured"}
    if not targets:
        return {"key": "snmp", "ran": False, "why": "not configured"}

    prev_entry = load_state()["connectors"].get("snmp") or {}
    prev_targets = prev_entry.get("targets") or {}
    start_idx = prev_entry.get("next_index") or 0
    offset = start_idx % len(targets)
    ordered = targets[offset:] + targets[:offset]
    idx_by_label = {snmp.target_label(h, p): i for i, (h, p) in enumerate(targets)}

    saved_at = _saved_at()
    marks = {}
    for h, p in targets:
        slot = f"snmp:{h}:{p}"
        marks[(h, p)] = (slot, source_state.mark(slot, h, p, tuple(creds), saved_at))

    def skip_check(h, p):
        slot, mark = marks[(h, p)]
        return bool(mark and source_state.held(slot, mark, now))

    def on_outcome(row):
        slot, mark = marks[(row["host"], row["port"])]
        if not mark:
            return
        if row["status"] in ("answered", "partial"):
            source_state.answered(slot)
        elif row["status"] == "refused":
            if source_state.refused(slot, mark, now):
                log.warning("scheduled looks: snmp device %s refused the credential; holding until "
                            "settings are saved or the hourly retry.", row["target"])

    result = {}
    stamp = iso_utc(now)
    done = threading.Event()
    timed_out = threading.Event()
    budget = min(float(SNMP_LOOK_BUDGET_S), max(0.05, float(timeout_s)))

    def worker():
        try:
            devices, outcomes = snmp.read_targets(
                url, creds, budget_s=budget, targets=ordered,
                skip_check=skip_check, on_outcome=on_outcome,
            )
            result.update({"ok": True, "devices": devices, "outcomes": outcomes})
        except Exception as e:
            result.update({"ok": False, "error": f"Did not answer ({type(e).__name__}).",
                           "devices": [], "outcomes": []})
        finally:
            done.set()
            if timed_out.is_set():
                with _active_lock:
                    if (_active_threads.get("snmp") or {}).get("stamp") == stamp:
                        _active_threads.pop("snmp", None)
                _clear_running_since("snmp", stamp)

    t = threading.Thread(target=worker, name="atlas-look-snmp", daemon=True)
    t.start()
    t.join(timeout=timeout_s)

    if not done.is_set() and t.is_alive():
        timed_out.set()
        with _active_lock:
            _active_threads["snmp"] = {"thread": t, "since": now, "stamp": stamp}
        _update_connector("snmp", {
            "tried_at": stamp,
            "ok": False,
            "trouble": source_state.UNREACHABLE,
            "running_since": stamp,
            "error": f"Timed out after {int(timeout_s)}s; still running since {stamp}.",
        })
        log.warning("scheduled looks: snmp timed out after %ss; still running since %s",
                    int(timeout_s), stamp)
        return {"key": "snmp", "ran": True, "ok": False, "why": "timeout"}

    if not result.get("ok"):
        _update_connector("snmp", {
            "tried_at": stamp,
            "ok": False,
            "trouble": source_state.ERROR,
            "running_since": None,
            "settings_stamp": str(integrations.stamp()),
            "error": str(result.get("error") or "Look failed.")[:300],
        })
        return {"key": "snmp", "ran": True, "ok": False, "why": source_state.ERROR}

    devices = result.get("devices") or []
    outcomes = result.get("outcomes") or []
    targets_state = {}
    first_skipped = None
    for o in outcomes:
        lbl = o["target"]
        prev = prev_targets.get(lbl) or {}
        last_key = o["key"] or prev.get("key") or ""
        last_at = stamp if o["status"] in ("answered", "partial") else prev.get("at")
        targets_state[lbl] = {"key": last_key, "status": o["status"], "at": last_at}
        if first_skipped is None and o["status"] == "skipped":
            first_skipped = idx_by_label.get(lbl)
    next_index = first_skipped if first_skipped is not None else 0

    fail_notes = [f"{o['target']}: {o['error']}" for o in outcomes
                  if o["status"] not in ("answered", "partial")]
    if devices:
        cands, notes = snmp.candidates(devices)
        _update_connector("snmp", {
            "at": stamp,
            "tried_at": stamp,
            "ok": True,
            "error": "",
            "trouble": "",
            "running_since": None,
            "settings_stamp": str(integrations.stamp()),
            "candidates": cands,
            "notes": notes + fail_notes,
            "targets": targets_state,
            "next_index": next_index,
        })
        log.info("scheduled looks: snmp ok (%d/%d answered, %d candidates)",
                 len(devices), len(outcomes), len(cands))
        return {"key": "snmp", "ran": True, "ok": True}

    statuses = {o["status"] for o in outcomes}
    if statuses and statuses <= {"held"}:
        trouble = source_state.REFUSED
        err = "Credential was refused; waiting for settings to be saved or the hourly retry."
    elif statuses and statuses <= {"refused", "held"}:
        trouble = source_state.REFUSED
        err = "; ".join(fail_notes) or "SNMP credential refused."
    else:
        trouble = source_state.UNREACHABLE
        err = "; ".join(fail_notes) or "No SNMP device answered."
    _update_connector("snmp", {
        "tried_at": stamp,
        "ok": False,
        "error": err[:300],
        "trouble": trouble,
        "running_since": None,
        "settings_stamp": str(integrations.stamp()),
        "candidates": [],
        "notes": fail_notes,
        "targets": targets_state,
        "next_index": next_index,
    })
    log.warning("scheduled looks: snmp failed (%s)", trouble)
    return {"key": "snmp", "ran": True, "ok": False, "why": trouble}


def _look_one(key, now, timeout_s=LOOK_TIMEOUT_S):
    with _active_lock:
        active = _active_threads.get(key)
        if active is not None:
            if active["thread"].is_alive():
                since = active["stamp"]
                _update_connector(key, {
                    "ok": False,
                    "running_since": since,
                    "error": f"Still running since {since}.",
                })
                return {"key": key, "ran": False, "why": "still running"}
            _active_threads.pop(key, None)

    url, creds, insecure = connections.saved(key)
    if not (url or "").strip() or not connections.ready(key, creds):
        return {"key": key, "ran": False, "why": "not configured"}

    if key == "snmp":
        return _look_snmp(url, creds, now, timeout_s=timeout_s)

    mark = _credential_mark(key, url, creds, insecure)
    if mark and source_state.held(key, mark, now):
        _update_connector(key, {
            "tried_at": iso_utc(now),
            "ok": False,
            "trouble": source_state.REFUSED,
            "running_since": None,
            "settings_stamp": str(integrations.stamp()),
            "error": "Credential was refused; waiting for settings to be saved or the hourly retry.",
        })
        return {"key": key, "ran": False, "why": "refused hold"}

    result = {}
    stamp = iso_utc(now)
    done = threading.Event()
    timed_out = threading.Event()

    def target():
        try:
            result.update(_run_connector(key, url, creds, insecure))
        except Exception as e:
            result.update({"ok": False, "error": f"Did not answer ({type(e).__name__}).",
                           "trouble": source_state.ERROR, "candidates": [], "notes": [],
                           "observed": None})
        finally:
            done.set()
            if timed_out.is_set():
                with _active_lock:
                    if (_active_threads.get(key) or {}).get("stamp") == stamp:
                        _active_threads.pop(key, None)
                _clear_running_since(key, stamp)

    t = threading.Thread(target=target, name=f"atlas-look-{key}", daemon=True)
    t.start()
    t.join(timeout=timeout_s)

    if not done.is_set() and t.is_alive():
        timed_out.set()
        with _active_lock:
            _active_threads[key] = {"thread": t, "since": now, "stamp": stamp}
        _update_connector(key, {
            "tried_at": stamp,
            "ok": False,
            "trouble": source_state.UNREACHABLE,
            "running_since": stamp,
            "error": f"Timed out after {int(timeout_s)}s; still running since {stamp}.",
        })
        log.warning("scheduled looks: %s timed out after %ss; still running since %s",
                    key, int(timeout_s), stamp)
        return {"key": key, "ran": True, "ok": False, "why": "timeout"}

    if result.get("ok"):
        if mark:
            source_state.answered(key)
        observed = result.get("observed")
        if observed:
            try:
                discovery.record(observed)
            except Exception as e:
                log.warning("scheduled looks: %s could not record observed hosts (%s)",
                            key, type(e).__name__)
        _update_connector(key, {
            "at": stamp,
            "tried_at": stamp,
            "ok": True,
            "error": "",
            "trouble": "",
            "running_since": None,
            "settings_stamp": str(integrations.stamp()),
            "candidates": result.get("candidates") or [],
            "notes": result.get("notes") or [],
        })
        log.info("scheduled looks: %s ok (%d candidates)", key, len(result.get("candidates") or []))
        return {"key": key, "ran": True, "ok": True}

    trouble = result.get("trouble") or source_state.ERROR
    if mark and trouble == source_state.REFUSED:
        if source_state.refused(key, mark, now):
            log.warning("scheduled looks: %s refused the credential; holding until settings "
                        "are saved or the hourly retry.", key)
    else:
        log.warning("scheduled looks: %s failed (%s)", key, trouble)
    _update_connector(key, {
        "tried_at": stamp,
        "ok": False,
        "trouble": trouble,
        "running_since": None,
        "settings_stamp": str(integrations.stamp()),
        "error": str(result.get("error") or "Look failed.")[:300],
    })
    return {"key": key, "ran": True, "ok": False, "why": trouble}


def run_once(now=None, timeout_s=LOOK_TIMEOUT_S):
    now = time.time() if now is None else float(now)
    if locked():
        return {"ran": False, "why": "locked by ATLAS_SCHEDULED_LOOKS=0", "checked": []}
    if is_demo():
        return {"ran": False, "why": "demo never looks", "checked": []}
    enabled = enabled_connectors()
    if not enabled:
        return {"ran": False, "why": "none scheduled", "checked": []}

    checked = []
    try:
        with exclusive(path() + ".work", timeout=0.5):
            state = load_state()
            for key, mins in enabled:
                entry = state["connectors"].get(key)
                if not _is_due(entry, now, mins * 60):
                    continue
                res = _look_one(key, now, timeout_s=timeout_s)
                if res.get("ran"):
                    checked.append(key)
                    import workers
                    workers.finished("looks")
                state = load_state()
        return {"ran": True, "why": "", "checked": checked}
    except LockTimeout:
        return {"ran": False, "why": "another worker is at it", "checked": []}
    except Exception as e:
        log.warning("scheduled looks: round failed: %s", type(e).__name__)
        return {"ran": False, "why": "failed", "checked": checked}


def health_summary():
    state = load_state()
    hung = []
    for key, row in state["connectors"].items():
        since = row.get("running_since")
        if since:
            hung.append(since)
    if not hung:
        return {"hung": 0, "since": None}
    return {"hung": len(hung), "since": min(hung)}


def describe_all():
    settings_now = integrations.describe()
    state = load_state()["connectors"]
    is_locked = locked()
    out = {}
    for key in LOOK_CONNECTORS:
        env_key = INTERVAL_KEYS[key]
        f = settings_now.get(env_key) or {}
        row = state.get(key)
        last = None
        if row:
            last = {
                "at": row.get("at"),
                "tried_at": row.get("tried_at"),
                "ok": bool(row.get("ok")),
                "error": row.get("error") or "",
                "running_since": row.get("running_since"),
            }
        out[key] = {
            "key": env_key,
            "minutes": interval_minutes(key),
            "source": f.get("source") or "unset",
            "locked": is_locked or (key == "snmp" and settings.snmp_locked()),
            "last": last,
        }
    return out



def _real_ip(ip):
    return ip if isinstance(ip, str) and ip not in ("", "—") else ""


def _moved_guests(rows, nodes_by_id, key, label, at):
    from importers import review
    by_origin = {n.get("origin"): n.get("id") for n in nodes_by_id.values() if n.get("origin")}
    key_to_nid = {}
    for row in rows:
        if row.get("type") == "place" and row.get("status") == review.CHARTED and row.get("matched"):
            key_to_nid[row["key"]] = row["matched"]

    out = []
    for row in rows:
        if row.get("type") != "place" or row.get("status") != review.CHARTED or not row.get("matched"):
            continue
        parent_key = row.get("parent")
        if not parent_key:
            continue
        node = nodes_by_id.get(row["matched"])
        if not isinstance(node, dict):
            continue
        old_parent = node.get("parent")
        if not old_parent or not isinstance(old_parent, str):
            continue
        new_parent = key_to_nid.get(parent_key) or by_origin.get(parent_key)
        if not new_parent or new_parent == old_parent or new_parent not in nodes_by_id:
            continue
        old_name = (nodes_by_id.get(old_parent) or {}).get("name") or old_parent
        new_name = (nodes_by_id.get(new_parent) or {}).get("name") or new_parent
        out.append({
            "kind": "guest",
            "id": node["id"],
            "name": node.get("name") or node["id"],
            "connector": key,
            "connector_label": label,
            "from": old_parent,
            "from_name": old_name,
            "to": new_parent,
            "to_name": new_name,
            "detail": f"moved from {old_name} to {new_name}",
            "at": at,
        })
    return out


def _moved_cables(rows, key, label, at):
    from importers import review
    out = []
    for row in rows:
        if row.get("type") != "cable" or row.get("partial"):
            continue
        differs = row.get("group") == review.DIFFERS_GROUP
        changes = row.get("changes") if isinstance(row.get("changes"), dict) else {}
        port_moved = bool(row.get("updates")) and any(
            k.endswith("_port") or k in ("a", "b") for k in changes
        )
        if not (differs or port_moved):
            continue
        ends = row.get("ends") or []
        target_id = ends[0][0] if ends and isinstance(ends[0], list) and ends[0] else ""
        detail = "; ".join(row.get("differs") or []) or row.get("note") or "cable differs from the map"
        out.append({
            "kind": "cable",
            "id": target_id,
            "name": row.get("name") or "cable",
            "connector": key,
            "connector_label": label,
            "detail": detail,
            "at": at,
        })
    return out


def summary(data, backend=None, site=None, observed_rows=None):
    import relayed
    import schema
    from importers import hyperv, review

    nodes = [n for n in (data.get("nodes") or []) if isinstance(n, dict) and n.get("id")]
    nodes_by_id = {n["id"]: n for n in nodes}
    ignored = set(discovery.ignored())

    if observed_rows is None:
        observed_rows = discovery.listing(data, backend, site)
    obs_new = [r for r in observed_rows if r.get("undocumented") and not r.get("ignored")]

    seen_ips = {_real_ip(r.get("ip")) for r in obs_new if _real_ip(r.get("ip"))}
    seen_macs = {schema.mac_key(r.get("mac")) for r in obs_new
                 if r.get("mac") and schema.mac_key(r.get("mac"))}
    seen_keys = {r.get("key") for r in obs_new if r.get("key")}

    state = load_state()["connectors"]
    survey_new = []
    missing = []
    moved = []
    last_look_at = None

    for key in LOOK_CONNECTORS:
        entry = state.get(key)
        if not entry:
            continue
        label = connections.label(key)

        if key == "snmp" and entry.get("tried_at") and not entry.get("running_since"):
            tstate = entry.get("targets") or {}
            if tstate:
                from importers import snmp
                try:
                    live_targets = {snmp.target_label(h, p)
                                    for h, p in integrations.parse_snmp_targets(
                                        integrations.get("ATLAS_SNMP_TARGETS") or "")}
                except ValueError:
                    live_targets = set()
                silent_keys = {
                    info["key"]
                    for lbl, info in tstate.items()
                    if lbl in live_targets and info.get("status") == "silent" and info.get("key")
                }
                for node in nodes:
                    if node.get("planned"):
                        continue
                    origin = node.get("origin")
                    if isinstance(origin, str) and origin.startswith("snmp:") and origin in silent_keys:
                        missing.append({
                            "id": node["id"],
                            "name": node.get("name") or node["id"],
                            "ip": _real_ip(node.get("ip")) or "—",
                            "origin": origin,
                            "connector": "snmp",
                            "connector_label": label,
                            "reason": "did not answer",
                            "at": entry.get("tried_at") or entry.get("at"),
                        })

        if not entry.get("ok"):
            continue
        at = entry.get("at")
        if at and (last_look_at is None or at > last_look_at):
            last_look_at = at
        cands = entry.get("candidates") or []
        if not cands:
            continue
        annotated = review.annotate(cands, data, ignored)

        for row in annotated:
            if row.get("type") != "place" or row.get("status") != review.NEW:
                continue
            rk = row.get("key") or ""
            rip = _real_ip(row.get("ip"))
            rmac = schema.mac_key(row.get("mac")) if row.get("mac") else ""
            if (rk and rk in seen_keys) or (rip and rip in seen_ips) or (rmac and rmac in seen_macs):
                continue
            if rk:
                seen_keys.add(rk)
            if rip:
                seen_ips.add(rip)
            if rmac:
                seen_macs.add(rmac)
            survey_new.append({
                "key": rk,
                "name": row.get("name") or rk,
                "ip": rip or "—",
                "connector": key,
                "connector_label": label,
                "detail": row.get("detail") or "",
                "at": at,
            })

        if key != "snmp":
            cand_keys = {c.get("key") for c in cands if isinstance(c, dict) and c.get("key")}
            prefix = f"{key}:"
            for node in nodes:
                if node.get("planned"):
                    continue
                origin = node.get("origin")
                if isinstance(origin, str) and origin.startswith(prefix) and origin not in cand_keys:
                    missing.append({
                        "id": node["id"],
                        "name": node.get("name") or node["id"],
                        "ip": _real_ip(node.get("ip")) or "—",
                        "origin": origin,
                        "connector": key,
                        "connector_label": label,
                        "at": at,
                    })

        moved.extend(_moved_guests(annotated, nodes_by_id, key, label, at))
        if key in ("unifi", "snmp"):
            moved.extend(_moved_cables(annotated, key, label, at))

    try:
        held = relayed.get("hyperv", site or settings.SITE_SLUG)
        if held and isinstance(held.get("snapshot"), dict):
            hv_cands, _ = hyperv.candidates(held["snapshot"])
            if hv_cands:
                hv_rows = review.annotate(hv_cands, data, ignored)
                moved.extend(_moved_guests(hv_rows, nodes_by_id, "hyperv",
                                           connections.label("hyperv"), held.get("received")))
    except Exception:
        log.debug("scheduled looks: could not check relayed hyperv moves", exc_info=True)

    new_count = len(obs_new) + len(survey_new)
    return {
        "summary": {
            "new": new_count,
            "missing": len(missing),
            "moved": len(moved),
            "total": new_count + len(missing) + len(moved),
            "last_look_at": last_look_at,
        },
        "survey_new": survey_new,
        "missing": missing,
        "moved": moved,
    }


def digest_line(data, backend=None, site=None):
    s = summary(data, backend=backend, site=site)["summary"]
    parts = []
    if s["new"]:
        parts.append(f"{s['new']} new device{'' if s['new'] == 1 else 's'}")
    if s["missing"]:
        parts.append(f"{s['missing']} no longer reported")
    if s["moved"]:
        parts.append(f"{s['moved']} moved")
    if not parts:
        return None
    return "Since the last look: " + ", ".join(parts) + " (see Atlas)"


def _turn():
    if not allowed() or not enabled_connectors():
        return {"ran": False, "why": "off", "checked": []}
    res = run_once()
    if res.get("why") not in ("another worker is at it", "failed"):
        import workers
        workers.finished("looks")
    return res


_thread = None
_started = False
_lock = threading.Lock()


def start(app, stop=None):
    global _thread, _started
    if not allowed():
        return None
    with _lock:
        if _started:
            return None
        stop = stop or threading.Event()

        def loop():
            first = True
            while not stop.wait(30 if first else WAKE_EVERY_S):
                first = False
                _turn()

        t = threading.Thread(target=loop, name="atlas-scheduled-looks", daemon=True)
        t.start()
        _started, _thread = True, t
        import workers
        workers.started("looks")
    log.info("scheduled looks: worker ready (polling every %ds when connectors are scheduled)",
             WAKE_EVERY_S)
    return t
