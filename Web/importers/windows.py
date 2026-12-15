import os

import settings

from . import windows_client, winrm
from .hyperv_client import Unanswered
from .wire import Refused, plural

KEY = "windows"

SYSTEM = {
    "key": KEY, "name": "Windows hosts",
    "about": "Who can sign in to a Windows host, and who holds its admin groups. Read on a "
             "schedule, kept apart from the map.",
    "credential": "On the host, run relay/hyperv-jea/Install-AtlasHyperVReader.ps1 for a "
                  "local account in no group, and relay/hyperv-jea/Enable-AtlasWinRMHttps.ps1 "
                  "for an HTTPS listener open to this Atlas only. The address is "
                  "https://<the name on the host's certificate>:5986 and the account is "
                  "HOST\\name. The certificate is checked against ATLAS_WINDOWS_CA_FILE, else "
                  "ATLAS_LDAP_CA_FILE, else the system's trust; there is no box to skip it.",
    "fields": (("ATLAS_WINDOWS_URL", "Address", "https://host.example:5986", "url"),
               ("ATLAS_WINDOWS_USERNAME", "Account", "HOST\\atlas-read", "secret"),
               ("ATLAS_WINDOWS_PASSWORD", "Its password", "", "secret")),
}


def ca_file():
    named = settings.windows_ca_file()
    if named is None:
        return None
    name, value = named
    if not os.path.isfile(value):
        raise Refused(f"{name} names a file this Atlas cannot read.")
    return value


def asked(base):
    return winrm.target(base)[0].lower()


def read(base, creds, *, runner=winrm.run):
    username, password = (list(creds) + ["", ""])[:2]
    text = runner(base, username, password, windows_client.ACCOUNTS_COMMAND, ca_file=ca_file())
    return windows_client.parse_accounts(text, asked(base))


def probe(base, creds, verify=True):
    try:
        got = read(base, creds)
    except ValueError as e:
        raise Refused(f"{str(e)[:1].upper()}{str(e)[1:]}.") from None
    except Unanswered as e:
        raise Refused(f"The host did not answer: {e}.") from None
    users = got["users"]
    enabled = sum(1 for u in users if u["enabled"])
    admins = next((g["members"] for g in got["groups"] if g["group"] == "Administrators"), None)
    words = (f"{got['hostname']}: {plural(len(users), 'local account')}, {enabled} enabled; "
             + ("Administrators not read" if admins is None
                else f"{plural(len(admins), 'member')} in Administrators"))
    return words


def survey(base, creds, verify=True):
    raise Refused("A Windows machine's accounts are readings, not hosts: Atlas reads them on a "
                  "schedule and keeps them apart from the map. Test the connection to read "
                  "it once.")
