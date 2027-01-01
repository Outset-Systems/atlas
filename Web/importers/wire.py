import os
import re

TIMEOUT = 6


class Refused(Exception):

    credential = False


class CredentialRefused(Refused):

    credential = True


def ok(resp, who):
    if resp.status_code in (401, 403):
        raise CredentialRefused(f"{who} refused the credential.")
    if 300 <= resp.status_code < 400:
        raise Refused(f"{who} redirected to {resp.headers.get('Location', 'somewhere else')}. "
                      "Use the final URL.")
    resp.raise_for_status()
    return resp


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def ca_file(named):
    if named is None:
        return None
    name, value = named
    if not os.path.isfile(value):
        raise Refused(f"{name} names a file this Atlas cannot read.")
    return value


def answered(read, who, silent):
    try:
        return read()
    except ValueError as e:
        raise Refused(f"{str(e)[:1].upper()}{str(e)[1:]}.") from None
    except silent as e:
        raise Refused(f"{who} did not answer: {e}.") from None


def readings(what):
    return Refused(f"{what} are readings, not hosts: Atlas reads them on a "
                   "schedule and keeps them apart from the map. Test the connection to read "
                   "it once.")


def slugify(name):
    return re.sub(r"[^a-z0-9]+", "-", str(name or "").lower()).strip("-") or "unnamed"


def node_index(data):
    index = {}
    for n in (data or {}).get("nodes") or []:
        if not isinstance(n, dict) or not n.get("id"):
            continue
        for word in {slugify(n["id"]), slugify(n.get("name") or n["id"])}:
            index[word] = n["id"] if index.get(word, n["id"]) == n["id"] else None
    return index
