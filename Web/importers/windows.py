import settings

from . import windows_client, winrm, wire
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
    return wire.ca_file(settings.windows_ca_file())


def asked(base):
    return winrm.target(base)[0].lower()


def read(base, creds, *, runner=winrm.run):
    username, password = (list(creds) + ["", ""])[:2]
    text = runner(base, username, password, windows_client.ACCOUNTS_COMMAND, ca_file=ca_file())
    return windows_client.parse_accounts(text, asked(base))


def probe(base, creds, verify=True):
    got = wire.answered(lambda: read(base, creds), "The host", Unanswered)
    users = got["users"]
    enabled = sum(1 for u in users if u["enabled"])
    admins = next((g["members"] for g in got["groups"] if g["group"] == "Administrators"), None)
    words = (f"{got['hostname']}: {plural(len(users), 'local account')}, {enabled} enabled; "
             + ("Administrators not read" if admins is None
                else f"{plural(len(admins), 'member')} in Administrators"))
    return words


def survey(base, creds, verify=True):
    raise wire.readings("A Windows machine's accounts")
