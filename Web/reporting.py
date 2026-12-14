EXPECTED_KINDS = ("physical", "vm")
EXPECTED_DEVICES = ("", "server", "storage", "desktop", "laptop", "kiosk")


def expected(node):
    return (isinstance(node, dict) and node.get("kind") in EXPECTED_KINDS
            and (node.get("device") or "") in EXPECTED_DEVICES
            and not node.get("planned") and not node.get("unmanaged"))


def expected_places(data):
    return [{"id": n["id"], "name": n.get("name") or n["id"]}
            for n in (data or {}).get("nodes") or [] if expected(n) and n.get("id")]


def tally(places, heard, stale=()):
    heard, stale = set(heard), set(stale) - set(heard)
    ids = [p["id"] for p in places]
    return {"expected": len(ids),
            "reporting": sum(1 for i in ids if i in heard),
            "stale": sum(1 for i in ids if i in stale),
            "silent": [p["name"] for p in places if p["id"] not in heard and p["id"] not in stale]}
