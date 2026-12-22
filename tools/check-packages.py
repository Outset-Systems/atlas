#!/usr/bin/env python3

import http.client
import json
import os
import re
import sys
import urllib.request

OSV = "https://api.osv.dev/v1/querybatch"
TIMEOUT_S = 20

ACCEPTED: dict[str, str] = {
    "GHSA-rr9w-vmjp-9cg9": "Pillow's ImageMath, which Atlas never uses; no fixed version yet "
                           "(the owner, 2026-12-22: \"Accept and publish\")",
}

_PIN = re.compile(r"^([A-Za-z0-9][A-Za-z0-9_.\-]*)(?:\[[^\]]*\])?==([^\s;\\=][^\s;\\]*)(?=[\s;\\]|$)")


class CannotCheck(Exception):
    pass


def pins(text: str) -> list[tuple[str, str]]:
    out = []
    for line in text.splitlines():
        match = _PIN.match(line)
        if match:
            out.append((match.group(1), match.group(2)))
        elif line and not line[0].isspace() and not line.startswith("#"):
            raise CannotCheck(f"a line of the lock is not a pin: {line.strip()!r}")
    return out


def _post(url: str, payload: bytes) -> bytes:
    request = urllib.request.Request(
        url, data=payload, method="POST",
        headers={"Content-Type": "application/json", "User-Agent": "check-packages"})
    with urllib.request.urlopen(request, timeout=TIMEOUT_S) as answer:
        return answer.read()


def ask_osv(queries: list[dict]) -> list[dict]:
    try:
        raw = _post(OSV, json.dumps({"queries": queries}).encode("utf-8"))
    except (OSError, http.client.HTTPException) as error:
        raise CannotCheck(str(error) or type(error).__name__) from error
    try:
        results = json.loads(raw)["results"]
    except (ValueError, TypeError, KeyError) as error:
        raise CannotCheck("the answer was not the JSON expected") from error
    if not isinstance(results, list) or len(results) != len(queries):
        raise CannotCheck("the answer did not hold one result for each package")
    for result in results:
        if not isinstance(result, dict):
            raise CannotCheck("a result in the answer was not an object")
        if result.get("next_page_token"):
            raise CannotCheck("the answer for a package was cut short")
        vulns = result.get("vulns", [])
        if not isinstance(vulns, list) or not all(
                isinstance(v, dict) and isinstance(v.get("id"), str) for v in vulns):
            raise CannotCheck("a flaw in the answer had no id")
    return results


def flaws(pinned: list[tuple[str, str]], ask=ask_osv) -> dict[tuple[str, str], list[str]]:
    queries = [{"package": {"name": name, "ecosystem": "PyPI"}, "version": version}
               for name, version in pinned]
    out = {}
    for pin, result in zip(pinned, ask(queries)):
        ids = [v["id"] for v in result.get("vulns", [])]
        if ids:
            out[pin] = ids
    return out


def _default_lock() -> str:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(root, "Web", "requirements-lock.txt")


def main(argv: list[str] | None = None, ask=ask_osv) -> int:
    argv = sys.argv[1:] if argv is None else argv
    path = argv[0] if argv else _default_lock()
    try:
        with open(path, encoding="utf-8") as fh:
            pinned = pins(fh.read())
        if not pinned:
            raise CannotCheck(f"no pinned package in {path}")
        found = flaws(pinned, ask)
    except (OSError, CannotCheck) as error:
        print(f"could not check: {error}", file=sys.stderr)
        return 2
    except Exception as error:
        print(f"could not check: {type(error).__name__}: {error}", file=sys.stderr)
        return 2

    failing = accepted = 0
    for (name, version), ids in found.items():
        for flaw in ids:
            if flaw in ACCEPTED:
                accepted += 1
                print(f"{name} {version}: {flaw} (accepted: {ACCEPTED[flaw]})")
            else:
                print(f"{name} {version}: {flaw}")
        failing += any(flaw not in ACCEPTED for flaw in ids)

    count = f"{len(pinned)} package" + ("" if len(pinned) == 1 else "s")
    if failing:
        print(f"{count}, {failing} with known flaws")
        return 1
    tail = f" beyond the {accepted} accepted" if accepted else ""
    print(f"{count}, no known flaws{tail}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
