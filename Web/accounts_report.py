import time

import reporting
import threats
from jsonio import iso_utc


def _rosters(data):
    return [n for n in (data or {}).get("nodes") or []
            if isinstance(n, dict) and n.get("id") and isinstance(n.get("accounts"), list) and n["accounts"]]


def _loose(users, name, charted):
    hits = [u for u in users if u != name and u.lower() == name.lower() and u not in charted]
    return len(hits) == 1


def section(data, sign_ins=None, index=None, now=None):
    head = "## ACCOUNTS\n\n"
    expected = reporting.expected_places(data)
    charted = _rosters(data)
    if not charted:
        return head + (f"_No roster is charted: {len(expected)} of the map's machines could hold one. "
                       "Rosters are charted on each place's own form in the map editor._\n")
    ids = {p["id"] for p in expected}
    surveyed = sum(1 for n in charted if n["id"] in ids)
    read_at = (sign_ins or {}).get("read_at") if ((sign_ins or {}).get("sources") or {}).get("loki", True) else None
    lines = [head.rstrip("\n"), "",
             f"_as of {iso_utc(time.time() if now is None else now)}"
             + (f" · sign-ins read {read_at}" if read_at else "") + "_", "",
             f"- {surveyed} of the {len(expected)} machines on the map have a roster charted"]
    loud = [f"{a.get('name') or '?'} on {n.get('name') or n['id']}"
            for n in charted for a in n["accounts"] if isinstance(a, dict) and a.get("sudo") == "nopasswd"]
    lines.append(f"- elevate without a password: {', '.join(loud)}" if loud
                 else "- no account elevates without a password")
    if sign_ins is None:
        lines.append("- last SSH sign-ins: not read just now (open ACCOUNTS, or this page again shortly)")
    elif not (sign_ins.get("sources") or {}).get("loki", True) or sign_ins.get("error"):
        if sign_ins.get("error"):
            lines.append("- last SSH sign-ins: the logs could not be read just now")
    else:
        days = int(sign_ins.get("days") or 30)
        places = {}
        for label, users in (sign_ins.get("hosts") or {}).items():
            node = threats.match_node(label, index or {})
            if node:
                places.setdefault(node, {}).update(users)
        quiet, read = [], 0
        for n in charted:
            users = places.get(n["id"])
            if users is None:
                continue
            read += 1
            charted = {str((a or {}).get("name") or "") for a in n["accounts"]}
            for a in n["accounts"]:
                name = str((a or {}).get("name") or "")
                if name and name not in users and not _loose(users, name, charted):
                    quiet.append(f"{name} on {n.get('name') or n['id']}")
        if read:
            lines.append(f"- no SSH sign-in in {days} days: {', '.join(quiet)}" if quiet
                         else f"- every charted account on the {read} machines whose logs are read "
                              f"signed in over SSH in the last {days} days")
            lines.append("  (a service account that never signs in is expected to be here; "
                         "a person's that has not in a month is worth a look)" if quiet else "")
    out = [x for i, x in enumerate(lines) if x != "" or i in (1, 3)]
    return "\n".join(out) + "\n"
