import datetime as dt
import re
import ssl
import time
from urllib.parse import urlparse

import settings

from .hyperv_client import Unanswered
from .wire import Refused, plural

KEY = "directory"
DEFAULT_PORT = 636
TIMEOUT = 15
PAGE = 500
MAX_USERS = 5000
MAX_MEMBERS = 2000
STALE_DAYS = 90

PRIVILEGED = ("Domain Admins", "Enterprise Admins", "Schema Admins", "Administrators",
              "Account Operators", "Server Operators", "Backup Operators", "Print Operators",
              "DnsAdmins", "Group Policy Creator Owners")

UAC_DISABLED = 0x2
UAC_PASSWD_NOTREQD = 0x20
UAC_REVERSIBLE = 0x80
UAC_DONT_EXPIRE = 0x10000
UAC_UNCONSTRAINED = 0x80000
UAC_NO_PREAUTH = 0x400000
UAC_PROTOCOL_TRANSITION = 0x1000000

FLAGS = {
    "reversible": "its password is stored with reversible encryption",
    "no_preauth": "Kerberos pre-authentication is off (its hash can be asked for)",
    "delegation_unconstrained": "it is trusted for unconstrained delegation",
    "delegation_constrained": "it may act for others to named services",
    "spn": "a service principal name sits on a person (its ticket can be cracked offline)",
    "admincount_left": "adminCount is 1 but it is in none of the groups read",
    "stale": f"enabled and not signed in for {STALE_DAYS} days",
}

USER_ATTRS = ("sAMAccountName", "userAccountControl", "lastLogonTimestamp", "pwdLastSet",
              "servicePrincipalName", "adminCount", "msDS-AllowedToDelegateTo")
MEMBER_ATTRS = ("sAMAccountName", "objectClass")
GROUP_ATTRS = ("sAMAccountName", "objectSid")
IN_CHAIN = "1.2.840.113556.1.4.1941"

_REFUSED = {
    "525": "there is no such account",
    "52e": "the account or its password is wrong",
    "530": "the account may not sign in at this time",
    "531": "the account may not sign in from here",
    "532": "its password has expired",
    "533": "the account is disabled",
    "701": "the account has expired",
    "773": "its password must be changed first",
    "775": "the account is locked out",
}


class SignInRefused(Unanswered):
    pass


SYSTEM = {
    "key": KEY, "name": "Directory (Active Directory)",
    "about": "Who holds the domain's privileged groups, nested and primary members included, "
             "and which accounts carry risky flags. Read on a schedule, kept apart from the map.",
    "credential": "Make a domain user for Atlas alone, in no group beyond Domain Users, with a "
                  "long password; an ordinary user can read what this asks. The address is "
                  "ldaps://<a name on the DC's certificate>:636 (plain ldap:// is refused), and "
                  "the account is name@domain or DOMAIN\\name. The certificate is checked against "
                  "ATLAS_DIRECTORY_CA_FILE, else ATLAS_LDAP_CA_FILE, else the system's trust.",
    "fields": (("ATLAS_DIRECTORY_URL", "Address", "ldaps://dc.example:636", "url"),
               ("ATLAS_DIRECTORY_USERNAME", "Account", "atlas-read@corp.example", "secret"),
               ("ATLAS_DIRECTORY_PASSWORD", "Its password", "", "secret")),
    "schemes": ("ldaps",),
}


def target(url):
    raw = str(url or "").strip()
    try:
        u = urlparse(raw)
        port = u.port
    except ValueError:
        raise ValueError("the address is ldaps://host:port and its port is a number") from None
    if u.scheme.lower() != "ldaps":
        raise ValueError("the address must start ldaps:// (the directory is read over TLS only)")
    if u.username or u.password or u.query or u.fragment or u.path not in ("", "/"):
        raise ValueError("the address is ldaps://host:port and nothing else")
    if not u.hostname:
        raise ValueError("the address has no host")
    return u.hostname.lower(), port or DEFAULT_PORT


def asked(base):
    return target(base)[0]


def ca_file():
    import os
    named = settings.directory_ca_file()
    if named is None:
        return None
    name, value = named
    if not os.path.isfile(value):
        raise Refused(f"{name} names a file this Atlas cannot read.")
    return value


def _one(v):
    if isinstance(v, (list, tuple)):
        return v[0] if v else None
    return v


def _all(v):
    if v is None:
        return []
    return list(v) if isinstance(v, (list, tuple)) else [v]


def _int(v, default=0):
    v = _one(v)
    if isinstance(v, bool):
        return int(v)
    try:
        return int(v)
    except (TypeError, ValueError):
        return default


def _days_since(v, now):
    v = _one(v)
    if v in (None, "", b""):
        return -1
    if isinstance(v, dt.datetime):
        if v.year <= 1601:
            return -1
        ts = (v if v.tzinfo else v.replace(tzinfo=dt.timezone.utc)).timestamp()
    else:
        try:
            n = int(v)
        except (TypeError, ValueError):
            return -1
        if n <= 0 or n >= 0x7FFFFFFFFFFFFFFF:
            return -1
        ts = n / 10_000_000 - 11_644_473_600
    return max(0, int((now - ts) // 86400))


def _rid(v):
    v = _one(v)
    if isinstance(v, (bytes, bytearray)):
        if len(v) >= 12 and v[0] == 1 and len(v) == 8 + 4 * v[1]:
            return int.from_bytes(v[-4:], "little")
        return None
    m = re.fullmatch(r"S-1-\d+(?:-\d+)+", str(v or "").strip())
    return int(str(v).rsplit("-", 1)[1]) if m else None


def _esc(value):
    return (str(value).replace("\\", "\\5c").replace("*", "\\2a")
            .replace("(", "\\28").replace(")", "\\29").replace("\x00", "\\00"))


def _cn(dn):
    m = re.match(r"\s*CN=((?:\\.|[^,])+)", str(dn or ""), re.IGNORECASE)
    return m.group(1) if m else str(dn or "")


def _kind(classes):
    got = {str(c).lower() for c in _all(classes)}
    for kind in ("computer", "group", "user"):
        if kind in got:
            return kind
    return "foreign" if "foreignsecurityprincipal" in got else "other"


def _name(entry):
    return str(_one(entry["attrs"].get("samaccountname")) or _cn(entry["dn"]))


def gather(search, now, extra=()):
    root = search("", "(objectClass=*)", ("defaultNamingContext", "dnsHostName"), base_scope=True)
    base = str(_one(root[0]["attrs"].get("defaultnamingcontext")) or "") if root else ""
    if not base:
        raise Unanswered("it did not name its domain (no defaultNamingContext)")
    domain = ".".join(re.findall(r"DC=([^,]+)", base, re.IGNORECASE)).lower()
    said = str(_one(root[0]["attrs"].get("dnshostname")) or "")

    names = list(dict.fromkeys(list(PRIVILEGED) + [n for n in extra if n]))
    flt = "(&(objectClass=group)(|" + "".join(f"(sAMAccountName={_esc(n)})" for n in names) + "))"
    found = {}
    for g in search(base, flt, GROUP_ATTRS):
        found.setdefault(_name(g).lower(), g)

    groups, holders, all_read = [], set(), True
    for wanted in names:
        g = found.get(wanted.lower())
        if g is None:
            continue
        members = _members(search, base, g)
        groups.append({"group": _name(g), "members": members})
        if members is None:
            all_read = False
        else:
            holders |= {m["name"].lower() for m in members if m["kind"] == "user"}

    people = search(base, "(&(objectCategory=person)(objectClass=user))", USER_ATTRS)
    if len(people) > MAX_USERS:
        raise Unanswered(f"it has more than {MAX_USERS} person accounts, more than Atlas reads")
    users = [_user(p, now, holders if all_read else None) for p in people]
    users.sort(key=lambda u: u["name"].lower())
    return {"hostname": said or domain, "domain": domain, "users": users, "groups": groups}


def _members(search, base, group):
    dn = group["dn"]
    direct = {e["dn"].lower() for e in search(base, f"(memberOf={_esc(dn)})", ("objectClass",))}
    chain = search(base, f"(memberOf:{IN_CHAIN}:={_esc(dn)})", MEMBER_ATTRS)
    rid = _rid(group["attrs"].get("objectsid"))
    primary = search(base, f"(primaryGroupID={rid})", MEMBER_ATTRS) if rid else []
    if len(chain) + len(primary) > MAX_MEMBERS:
        return None
    out = {}
    for e in primary:
        out[e["dn"].lower()] = {"name": _name(e), "kind": _kind(e["attrs"].get("objectclass")),
                                "source": "primary group"}
    for e in chain:
        out.setdefault(e["dn"].lower(), {
            "name": _name(e), "kind": _kind(e["attrs"].get("objectclass")),
            "source": "direct" if e["dn"].lower() in direct else "nested"})
    return sorted(out.values(), key=lambda m: m["name"].lower())


def _user(entry, now, holders):
    a = entry["attrs"]
    name = _name(entry)
    uac = _int(a.get("useraccountcontrol"))
    enabled = not uac & UAC_DISABLED
    last = _days_since(a.get("lastlogontimestamp"), now)
    pwd = _days_since(a.get("pwdlastset"), now)
    built_in = name.lower() == "krbtgt"
    flags = []
    if uac & UAC_REVERSIBLE:
        flags.append("reversible")
    if uac & UAC_NO_PREAUTH:
        flags.append("no_preauth")
    if uac & UAC_UNCONSTRAINED:
        flags.append("delegation_unconstrained")
    if uac & UAC_PROTOCOL_TRANSITION or _all(a.get("msds-allowedtodelegateto")):
        flags.append("delegation_constrained")
    if _all(a.get("serviceprincipalname")) and not built_in:
        flags.append("spn")
    if holders is not None and _int(a.get("admincount")) == 1 and not built_in \
            and name.lower() not in holders:
        flags.append("admincount_left")
    if enabled and (last >= STALE_DAYS or (last == -1 and (pwd == -1 or pwd >= STALE_DAYS))):
        flags.append("stale")
    return {"name": name, "enabled": enabled,
            "password_required": not uac & UAC_PASSWD_NOTREQD,
            "password_expires": not uac & UAC_DONT_EXPIRE,
            "last_logon_days": last, "password_age_days": pwd, "flags": flags}


def _refused(message):
    m = re.search(r"\bdata ([0-9a-f]{3})\b", str(message or ""), re.IGNORECASE)
    why = _REFUSED.get(m.group(1).lower()) if m else None
    return SignInRefused(f"the directory refused the account: {why or 'wrong account or password'}")


def _searcher(conn):
    from ldap3 import BASE, SUBTREE

    def search(base, flt, attrs, base_scope=False):
        out, cookie = [], None
        while True:
            conn.search(base, flt, search_scope=BASE if base_scope else SUBTREE,
                        attributes=list(attrs), paged_size=None if base_scope else PAGE,
                        paged_cookie=cookie)
            result = conn.result or {}
            if result.get("result") not in (0, None):
                raise Unanswered(f"a search was refused ({result.get('description') or 'no reason'})")
            for r in conn.response or ():
                if r.get("type") == "searchResEntry":
                    out.append({"dn": r.get("dn") or "",
                                "attrs": {k.lower(): v for k, v in (r.get("attributes") or {}).items()}})
            if base_scope or len(out) > max(MAX_USERS, MAX_MEMBERS):
                return out
            cookie = (((result.get("controls") or {}).get("1.2.840.113556.1.4.319") or {})
                      .get("value") or {}).get("cookie")
            if not cookie:
                return out

    return search


def _connect(host, port, username, password, ca, timeout):
    try:
        from ldap3 import NONE, SIMPLE, Connection, Server, Tls
        from ldap3.core import exceptions as lx
    except ImportError:
        raise Unanswered("this Atlas has no ldap3 to read a directory with") from None
    tls = Tls(validate=ssl.CERT_REQUIRED, ca_certs_file=ca or None)
    server = Server(host, port=port, use_ssl=True, tls=tls, get_info=NONE,
                    connect_timeout=timeout)
    conn = Connection(server, user=username, password=password, authentication=SIMPLE,
                      auto_bind=False, auto_referrals=False, read_only=True,
                      raise_exceptions=False, receive_timeout=timeout)
    try:
        conn.open()
        bound = conn.bind()
    except lx.LDAPSocketOpenError as e:
        if "certificate" in str(e).lower():
            raise Unanswered("its certificate was not trusted (or does not name this address); "
                             "check ATLAS_DIRECTORY_CA_FILE or ATLAS_LDAP_CA_FILE") from None
        raise Unanswered("it could not be reached") from None
    except lx.LDAPException as e:
        raise Unanswered(f"it did not answer ({type(e).__name__})") from None
    if not bound:
        result = conn.result or {}
        try:
            conn.unbind()
        except Exception:
            pass
        if result.get("result") == 49:
            raise _refused(result.get("message"))
        raise Unanswered(f"it would not bind ({result.get('description') or 'no reason given'})")

    def close():
        try:
            conn.unbind()
        except Exception:
            pass

    return _searcher(conn), close


def read(base, creds, *, connect=_connect, now=None):
    username, password = (list(creds) + ["", ""])[:2]
    if not username or not password:
        raise ValueError("an account and its password are both needed")
    host, port = target(base)
    search, close = connect(host, port, username, password, ca_file(), TIMEOUT)
    try:
        return gather(search, now or time.time(), settings.directory_extra_groups())
    except (Unanswered, ValueError):
        raise
    except Exception as e:
        if type(e).__module__.startswith("ldap3"):
            raise Unanswered(f"it stopped answering ({type(e).__name__})") from None
        raise
    finally:
        close()


def probe(base, creds, verify=True):
    try:
        got = read(base, creds)
    except ValueError as e:
        raise Refused(f"{str(e)[:1].upper()}{str(e)[1:]}.") from None
    except Unanswered as e:
        raise Refused(f"The directory did not answer: {e}.") from None
    users = got["users"]
    enabled = sum(1 for u in users if u["enabled"])
    flagged = sum(1 for u in users if u["enabled"] and u["flags"])
    admins = next((g["members"] for g in got["groups"] if g["group"].lower() == "domain admins"),
                  False)
    held = ("Domain Admins not found" if admins is False
            else "Domain Admins not read (too many members)" if admins is None
            else f"{plural(len(admins), 'member')} in Domain Admins")
    return (f"{got['domain']}: {plural(len(users), 'person account')}, {enabled} enabled, "
            f"{flagged} enabled with a flag; {held}; {plural(len(got['groups']), 'group')} read")


def survey(base, creds, verify=True):
    raise Refused("The directory's accounts are readings, not hosts: Atlas reads them on a "
                  "schedule and keeps them apart from the map. Test the connection to read "
                  "it once.")
