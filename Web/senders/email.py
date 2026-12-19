import re

from . import shape as guard
from .common import SECRET_FIELD, url_field

kind = "email"
protocol = "smtp"
label = "Email"
fields = (
    {**url_field("smtps://mail.example:465"),
     "hint": "alerts_email_url_hint",
     "hint_text": ("smtps://host:465 (implicit TLS) or smtp+starttls://host:587 (STARTTLS). "
                   "The operator lists host:port in ATLAS_ALERT_HOSTS first.")},
    {"name": "from_addr", "type": "email", "required": True,
     "label": "alerts_f_from", "text": "From",
     "placeholder": "atlas@example.com"},
    {"name": "to_addr", "type": "email", "required": True,
     "label": "alerts_f_to", "text": "To",
     "placeholder": "ops@example.com"},
    {"name": "username", "type": "text", "required": False,
     "label": "alerts_f_username", "text": "User name",
     "hint": "alerts_email_user_hint",
     "hint_text": ("Optional SMTP login name. Pair with a named secret for the password, "
                   "or leave both blank for an unauthenticated TLS relay."),
     "placeholder": "atlas@example.com"},
    {**SECRET_FIELD, "required": False, "placeholder": "SMTP_LAB",
     "hint": "alerts_email_secret_hint",
     "hint_text": ("The SMTP password: the server reads ATLAS_ALERT_SECRET_<NAME> or its "
                   "_FILE; Atlas never stores it.")},
)
secret_use = {"in": "auth"}

EMPTY = "Atlas alert"

ADDR_MAX = 254
USER_MAX = 254
_LOCAL = re.compile(r"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*\Z")
_DOMAIN = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+\Z"
)
_SCHEMES = ("smtps", "smtp+starttls")


def valid_address(value):
    if not isinstance(value, str) or not value or len(value) > ADDR_MAX or not value.isascii():
        return False
    if guard._CONTROL.search(value) or any(c.isspace() for c in value):
        return False
    if value.count("@") != 1:
        return False
    local, domain = value.split("@", 1)
    if not (1 <= len(local) <= 64) or not _LOCAL.fullmatch(local):
        return False
    return bool(_DOMAIN.fullmatch(domain))


def valid_username(value):
    if not isinstance(value, str):
        return False
    text = value.strip()
    return bool(text) and len(text) <= USER_MAX and not guard._CONTROL.search(text)


def check_address(scheme, host, port, path):
    problems = []
    if scheme not in _SCHEMES:
        problems.append("An email address starts with smtps:// or smtp+starttls://.")
    if path not in ("", "/"):
        problems.append("An email address names the mail server only (no path).")
    return problems


def check_fields(dest):
    problems = []
    if not valid_address(dest.get("from_addr")):
        problems.append("Give a single plain sender address (no display name, comma or line break).")
    if not valid_address(dest.get("to_addr")):
        problems.append("Give a single plain recipient address (no display name, comma or line break).")
    raw_user = dest.get("username")
    has_user = False
    if raw_user is not None and not (isinstance(raw_user, str) and not raw_user.strip()):
        if not valid_username(raw_user):
            problems.append(f"The SMTP user name must be a single line of at most {USER_MAX} characters.")
        else:
            has_user = True
    has_secret = bool(dest.get("secret"))
    if has_user and not has_secret:
        problems.append("A user name needs a named secret for its password.")
    elif has_secret and not has_user:
        problems.append("An email secret needs a user name to log in with.")
    return problems


def build(message, secret=None):
    m = guard.prepared(message)
    subject = m.title or EMPTY
    text = m.body or ""
    if m.link:
        text = f"{text}\n\n{m.link}" if text else m.link
    if not text:
        text = subject
    return {"Subject": subject}, guard.plain_body(text)
