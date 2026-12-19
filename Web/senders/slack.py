import json
import re

from . import shape as guard
from .common import SECRET_FIELD, url_field

kind = "slack"
label = "Slack"
fields = (
    {**url_field("https://hooks.slack.com/services"),
     "hint": "alerts_slack_url_hint",
     "hint_text": ("The webhook's address up to /services. The operator lists "
                   "hooks.slack.com:443 in ATLAS_ALERT_HOSTS first.")},
    {**SECRET_FIELD, "required": True, "placeholder": "SLACK_LAB",
     "hint": "alerts_slack_secret_hint",
     "hint_text": ("The three path parts after /services (T…/B…/token): "
                   "the server reads them from ATLAS_ALERT_SECRET_<NAME> or its _FILE; "
                   "Atlas never stores them.")},
)
secret_use = {"in": "path"}

HOST = "hooks.slack.com"
EMPTY = "Atlas alert"

_PATH = re.compile(r"^/services/?\Z")
_WITH_SECRET = re.compile(r"^/services/.+\Z")
_SECRET = re.compile(r"^[A-Za-z0-9]{1,32}/[A-Za-z0-9]{1,32}/[A-Za-z0-9_-]{1,200}\Z")


def check_address(scheme, host, port, path):
    problems = []
    if scheme != "https":
        problems.append("A Slack address starts with https://.")
    if host != HOST:
        problems.append("A Slack address is on hooks.slack.com.")
    elif port != 443:
        problems.append("A Slack address uses port 443.")
    if _WITH_SECRET.match(path):
        problems.append("A Slack address stops at /services: the path after it "
                        "goes in a named secret, never in the address.")
    elif not _PATH.match(path):
        problems.append("A Slack address is https://hooks.slack.com/services.")
    return problems


def secret_path(path, secret):
    if not (isinstance(path, str) and _PATH.match(path)
            and isinstance(secret, str) and _SECRET.match(secret)):
        return None
    return f"{path.rstrip('/')}/{secret}"


def escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def content(title, body, link):
    text = title or ""
    if body:
        text = f"{text}\n\n{body}" if text else body
    if link:
        text = f"{text}\n{link}" if text else link
    return text or EMPTY


def _size(doc):
    return len(json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def build(message, secret=None):
    m = guard.prepared(message)
    headers = guard.base_headers("application/json")
    title = escape(m.title)
    body = escape(m.body)
    link = escape(m.link) if m.link else None

    def doc(text, kept_link=link):
        return {"text": content(title, text, kept_link),
                "unfurl_links": False, "unfurl_media": False}

    if link and _size(doc("…", link)) > guard.MAX_BODY:
        link = None
    return headers, guard.json_body(lambda text: doc(text, link), body)
