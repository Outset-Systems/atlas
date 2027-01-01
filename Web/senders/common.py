STORED = ("url", "secret", "from_addr", "to_addr", "username")
TYPES = ("url", "secret-name", "text", "select", "email")
SECRET_IN = ("header", "path", "auth", "none")
EMPTY = "Atlas alert"


def url_field(placeholder):
    return {"name": "url", "type": "url", "required": True,
            "label": "alerts_f_url", "text": "Address", "placeholder": placeholder}


SECRET_FIELD = {
    "name": "secret", "type": "secret-name", "required": False,
    "label": "alerts_f_secret", "text": "Secret's name",
    "hint": "alerts_secret_hint",
    "hint_text": ("The server reads ATLAS_ALERT_SECRET_<NAME> or its _FILE; "
                  "Atlas never stores the secret."),
    "placeholder": "NTFY_LAB",
}


def add_secret(headers, use, secret):
    if secret and use.get("in") == "header":
        headers[use["header"]] = f"{use.get('prefix', '')}{secret}"
    return headers


def content(title, body, link):
    text = title or ""
    if body:
        text = f"{text}\n\n{body}" if text else body
    if link:
        text = f"{text}\n{link}" if text else link
    return text or EMPTY
