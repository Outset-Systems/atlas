import copy
import json

import provenance
import schema
from dataset.errors import RejectedError

OPS = ("upsert", "insert", "delete", "move", provenance.REVIEW)



def _section_or_reject(key):
    s = schema.get(key)
    if s is None:
        raise RejectedError(f"unknown section {key!r}")
    if s["store"] != "dataset":
        raise RejectedError(
            f"{key} is not part of the dataset — it is edited through its own "
            f"endpoint (/api/admin/{key})")
    return s


def _find_index(data, section_key, entry_id):
    s = _section_or_reject(section_key)
    id_field = s["id_field"]
    if not id_field:
        return -1
    for i, entry in enumerate(data.get(section_key) or []):
        if isinstance(entry, dict) and entry.get(id_field) == entry_id:
            return i
    return -1


def _target_index(data, op):
    section_key = op["section"]
    s = _section_or_reject(section_key)
    if s["id_field"] and op.get("id") is not None:
        return _find_index(data, section_key, op["id"])
    if op.get("index") is not None:
        try:
            index = int(op["index"])
        except (TypeError, ValueError):
            raise RejectedError(f"{section_key}: index must be a whole number")
        entries = data.get(section_key) or []
        if not (0 <= index < len(entries)):
            raise RejectedError(
                f"{section_key}: there is no entry #{index + 1} to change")
        return index
    return -1



def dependents(data, section_key, entry_id):
    out = []
    for other_key in schema.SECTIONS:
        other = schema.get(other_key)
        if other["kind"] != "list":
            continue
        for name, inner, target, _ in schema.ref_fields(other_key):
            if target != section_key:
                continue
            for i, entry in enumerate(data.get(other_key) or []):
                if not isinstance(entry, dict):
                    continue
                if inner is not None:
                    hit = any(
                        isinstance(sub, dict) and entry_id in schema.as_list(sub.get(inner))
                        for sub in (entry.get(name) or []))
                else:
                    hit = entry_id in schema.as_list(entry.get(name))
                if hit:
                    out.append({
                        "section": other_key,
                        "index": i,
                        "field": name if inner is None else f"{name}.{inner}",
                        "label": _entry_label(other_key, entry, i),
                    })
    return out


def _entry_label(section_key, entry, index):
    s = schema.get(section_key)
    for field_name in (s["id_field"], s["title_field"]):
        if field_name and isinstance(entry, dict) and entry.get(field_name):
            return str(entry[field_name])
    return f"#{index + 1}"


def _cascade_delete(data, section_key, entry_id):
    removed = []
    for other_key in list(schema.SECTIONS):
        other = schema.get(other_key)
        if other["kind"] != "list":
            continue
        refs = [(name, inner) for name, inner, target, _ in schema.ref_fields(other_key)
                if target == section_key]
        if not refs:
            continue
        kept = []
        for i, entry in enumerate(data.get(other_key) or []):
            if not isinstance(entry, dict):
                kept.append(entry)
                continue
            drop = False
            for path, inner in refs:
                fld = schema.field(other_key, path)
                if inner is not None:
                    for sub in entry.get(path) or []:
                        if isinstance(sub, dict) and inner in sub:
                            sub[inner] = [v for v in schema.as_list(sub[inner]) if v != entry_id]
                    continue
                if entry.get(path) == entry_id or entry_id in schema.as_list(entry.get(path)):
                    if fld and (fld.get("required") or fld.get("follows")):
                        drop = True
                    elif isinstance(entry.get(path), list):
                        entry[path] = [v for v in entry[path] if v != entry_id]
                    else:
                        entry.pop(path, None)
            if drop:
                removed.append({"section": other_key,
                                "label": _entry_label(other_key, entry, i)})
            else:
                kept.append(entry)
        if other_key in data:
            data[other_key] = kept
    return removed


def _unpin(data, place_id):
    for region in data.get("regions") or []:
        pins = region.get("places") if isinstance(region, dict) else None
        if isinstance(pins, dict) and place_id in pins:
            region["places"] = {k: v for k, v in pins.items() if k != place_id}
    signals = data.get("signals")
    kuma = signals.get("kuma") if isinstance(signals, dict) else None
    if isinstance(kuma, dict):
        signals["kuma"] = {name: target for name, target in kuma.items() if target != place_id}


def _carry_rename(data, section_key, old_id, new_id):
    if not (isinstance(old_id, str) and isinstance(new_id, str)) or not old_id \
            or not new_id or old_id == new_id:
        return 0
    moved = 0
    for other_key, name in schema.followers(section_key):
        entries = data.get(other_key)
        for entry in entries if isinstance(entries, list) else []:
            if not isinstance(entry, dict) or entry.get(name) != old_id:
                continue
            if not any(entry.get(n) == new_id for o, n in schema.followers(section_key)
                       if o == other_key and n != name):
                moved += 1
            entry[name] = new_id
    return moved



def _place_section(data, section_key):
    if section_key in data:
        return
    order = schema.FILE_ORDER
    if section_key not in order:
        data[section_key] = []
        return
    want = order.index(section_key)
    rebuilt = {}
    placed = False
    for key in data:
        if not placed and key in order and order.index(key) > want:
            rebuilt[section_key] = []
            placed = True
        rebuilt[key] = data[key]
    if not placed:
        rebuilt[section_key] = []
    data.clear()
    data.update(rebuilt)


def _apply_review(data, op, s):
    section_key = op.get("section")
    if section_key != provenance.SECTION:
        raise RejectedError(f"only a host can be marked as checked, not a {s['singular']}")
    index = _find_index(data, section_key, op.get("id")) if isinstance(op.get("id"), str) else -1
    if index < 0:
        raise RejectedError(f"{section_key}: there is no such host to mark as checked")
    return f"checked {s['noun']} {_entry_label(section_key, data[section_key][index], index)}"


def _refuse_url_credentials(section_key, body):
    if schema.carries_credentials(body):
        raise RejectedError(f"{section_key}: {schema.URL_CREDENTIALS}")


def _apply_object(data, op, s):
    kind, section_key = op.get("op"), op.get("section")
    if kind != "upsert":
        raise RejectedError(f"{section_key} can only be updated, not {kind}ed")
    body = op.get("body")
    if not isinstance(body, dict):
        raise RejectedError(f"{section_key}: body must be an object")
    _refuse_url_credentials(section_key, body)
    merged = dict(data.get(section_key) or {})
    merged.update(body)
    for key, value in body.items():
        if value is None:
            merged.pop(key, None)
    data[section_key] = merged
    return f"updated {s['singular']}"


def _apply_upsert(data, op, s, entries):
    kind, section_key = op.get("op"), op.get("section")
    body = op.get("body")
    if not isinstance(body, dict):
        raise RejectedError(f"{section_key}: body must be an object")
    _refuse_url_credentials(section_key, body)
    index = -1 if kind == "insert" else _target_index(data, op)
    label = _entry_label(section_key,
                         entries[index] if index >= 0 else body,
                         index if index >= 0 else len(entries))
    if index >= 0:
        was = entries[index]
        merged = dict(was)
        merged.update(body)
        for key, value in body.items():
            if value is None:
                merged.pop(key, None)
        entries[index] = merged
        note = ""
        id_field = s["id_field"]
        if id_field:
            carried = _carry_rename(data, section_key, was.get(id_field), merged.get(id_field))
            if carried:
                note = (f" (and {carried} thing{'s' if carried != 1 else ''} that pointed "
                        "at it, carried to the new id)")
        return f"changed {s['noun']} {label}{note}"
    if (section_key == "nodes" and body.get("device") in schema.ENDPOINT_DEVICES
            and "unmanaged" not in body):
        body = {**body, "unmanaged": True}
    entries.append(body)
    return f"added {s['noun']} {label}"


def _apply_delete(data, op, s, entries):
    section_key = op.get("section")
    index = _target_index(data, op)
    if index < 0:
        raise RejectedError(f"{section_key}: nothing to remove")
    entry = entries.pop(index)
    label, note = _entry_label(section_key, entry, index), ""
    gone = isinstance(entry, dict) and _find_index(data, section_key, entry.get(s["id_field"] or "")) < 0
    if op.get("cascade") and s["id_field"] and gone:
        removed = _cascade_delete(data, section_key, entry.get(s["id_field"]))
        if removed:
            note = f" (and {len(removed)} thing{'s' if len(removed) != 1 else ''} that pointed at it)"
    if section_key == "nodes" and gone:
        _unpin(data, entry.get("id"))
    return f"removed {s['noun']} {label}{note}"


def _apply_move(data, op, s, entries):
    section_key = op.get("section")
    index = _target_index(data, op)
    if index < 0:
        raise RejectedError(f"{section_key}: nothing to move")
    try:
        to = max(0, min(len(entries) - 1, int(op.get("to"))))
    except (TypeError, ValueError):
        raise RejectedError(f"{section_key}: 'to' must be a position")
    entry = entries.pop(index)
    entries.insert(to, entry)
    return f"moved {s['noun']} {_entry_label(section_key, entry, to)}"


_LIST_OPS = {
    "upsert": _apply_upsert,
    "insert": _apply_upsert,
    "delete": _apply_delete,
    "move": _apply_move,
}


def _apply_one(data, op):
    kind = op.get("op")
    if kind not in OPS:
        raise RejectedError(f"unknown operation {kind!r}")

    section_key = op.get("section")
    s = _section_or_reject(section_key)

    if kind == provenance.REVIEW:
        return _apply_review(data, op, s)

    if s["kind"] == "object":
        return _apply_object(data, op, s)

    _place_section(data, section_key)
    entries = data[section_key]
    if not isinstance(entries, list):
        raise RejectedError(f"{section_key} is not a list in this dataset")

    handler = _LIST_OPS.get(kind)
    if handler is None:
        raise RejectedError(f"unknown operation {kind!r}")
    return handler(data, op, s, entries)


def _copy(data):
    try:
        return json.loads(json.dumps(data, ensure_ascii=False))
    except (TypeError, ValueError):
        return copy.deepcopy(data)



def _port_name(value):
    return value.strip().casefold() if isinstance(value, str) else ""


def _port_row(data, op):
    rows = data.get("interfaces")
    if op.get("section") != "interfaces" or op.get("op") != "upsert" or not isinstance(rows, list):
        return None
    try:
        index = _target_index(data, op)
    except RejectedError:
        return None
    if index < 0 or not isinstance(rows[index], dict):
        return None
    return index, rows[index]


def _note_port(data, seen, ports, at):
    index, was = seen
    now = data["interfaces"][index]
    for entry in ports:
        if entry[0] is was:
            entry[0], entry[3] = now, at
            return
    ports.append([now, was.get("device"), was.get("name"), at])


def _carry_ports(before, data, ports, summaries):
    rows = data.get("interfaces") if isinstance(data.get("interfaces"), list) else []
    cables = data.get("cables") if isinstance(data.get("cables"), list) else []
    had = before.get("interfaces") if isinstance(before.get("interfaces"), list) else []
    renamed = {}
    for row, place, name, at in ports:
        new = row.get("name")
        old = _port_name(name)
        if (not cables or not old or not isinstance(place, str) or row.get("device") != place
                or not isinstance(new, str) or not new.strip() or name.strip() == new.strip()
                or not any(r is row for r in rows)):
            continue
        if sum(1 for r in had if isinstance(r, dict) and r.get("device") == place
               and _port_name(r.get("name")) == old) != 1:
            continue
        renamed[(place, old)] = (new.strip(), at)
    if not renamed:
        return
    laid = before.get("cables") if isinstance(before.get("cables"), list) else []
    was = {c["id"]: c for c in laid if isinstance(c, dict) and isinstance(c.get("id"), str)}
    counts = {}
    for cable in cables:
        prior = was.get(cable.get("id")) if isinstance(cable, dict) and isinstance(cable.get("id"), str) else None
        if prior is None:
            continue
        for side in ("a", "b"):
            place, port = cable.get(side), cable.get(side + "_port")
            hit = renamed.get((place, _port_name(port))) if isinstance(place, str) else None
            if hit and prior.get(side) == place and prior.get(side + "_port") == port:
                cable[side + "_port"] = hit[0]
                counts[hit[1]] = counts.get(hit[1], 0) + 1
    for at, n in counts.items():
        summaries[at] += (f" (and {n} cable{'s' if n != 1 else ''} that named it, "
                          "carried to the new name)")


def apply_ops(data, ops):
    if not isinstance(ops, list) or not ops:
        raise RejectedError("no changes were sent")
    if len(ops) > 500:
        raise RejectedError("too many changes in one save (max 500)")
    out = _copy(data)
    summaries = []
    ports = []
    for i, op in enumerate(ops):
        if not isinstance(op, dict):
            raise RejectedError(f"change #{i + 1} is not an operation")
        try:
            seen = _port_row(out, op)
            summaries.append(_apply_one(out, op))
            if seen:
                _note_port(out, seen, ports, i)
        except RejectedError as e:
            raise RejectedError([f"change #{i + 1}: {p}" for p in e.problems])
    if ports:
        _carry_ports(data, out, ports, summaries)
    return out, summaries
