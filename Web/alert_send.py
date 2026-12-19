import calendar
import email.message
import email.policy
import email.utils
import http.client
import ipaddress
import logging
import os
import re
import smtplib
import socket
import ssl
import threading
import time
import urllib.parse

import envnames
import schema
import senders
import settings
from jsonio import iso_utc
from jsonl_log import CappedLog
from senders.shape import (
    MAX_BODY, _URL_CHARS, _CONTROL, _one_line, prepared,
    TITLE_MAX, TAGS_MAX, base_headers, plain_body)

log = logging.getLogger("atlas.live.alerts.send")


def __getattr__(name):
    if name == "KINDS":
        return senders.kinds()
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


OUTCOMES = ("delivered", "refused", "unreachable", "blocked")
TRANSITIONS = ("crossed", "recovered")
SECRET_PREFIX = "ATLAS_ALERT_SECRET_"
SECRET_NAME = re.compile(r"^[A-Z0-9_]{1,40}$")
NAME_MAX = 60
URL_MAX = 2048
DEFAULT_PORTS = {"http": 80, "https": 443}
SMTP_PORTS = {"smtps": 465, "smtp+starttls": 587}
_ALL_PORTS = {**DEFAULT_PORTS, **SMTP_PORTS}

MAX_READ = 1024
CONNECT_S = 3.0
TOTAL_S = 5.0
SMTP_TOTAL_S = 15.0

RESOLVE_S = 3.0
MACHINE_TTL_S = 300.0

METADATA_ADDRESSES = frozenset(map(ipaddress.ip_address, (
    "fd00:ec2::254", "100.100.100.200", "192.0.0.192")))

LOG_FILE = "alert-deliveries.jsonl"
KEEP_DAYS = 90
MAX_ROWS = 100_000
PRUNE_EVERY_S = 3600
TAIL_BYTES = 2 * 1024 * 1024
LOCK_WAIT_S = 0.5

_HOSTNAME = re.compile(r"^[a-z0-9_]([a-z0-9_-]{0,62})(\.[a-z0-9_]([a-z0-9_-]{0,62}))*$")
_PATH_CHARS = re.compile(r"^[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$")
_STAMP = "%Y-%m-%dT%H:%M:%SZ"



def _setting(name, env_name):
    value = getattr(settings, name, None)
    if callable(value):
        value = value()
    if value is None:
        value = os.environ.get(env_name)
    return value


def enabled():
    value = _setting("ALERTS_ENABLED", "ATLAS_ALERTS")
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


def _hosts_raw():
    return _setting("ALERT_HOSTS", "ATLAS_ALERT_HOSTS") or ""


def log_path():
    configured = getattr(settings, "ALERT_LOG_PATH", None)
    return configured or os.path.join(settings.DATA_DIR, LOG_FILE)



def _ip(text):
    try:
        ip = ipaddress.ip_address(text)
    except ValueError:
        return None
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip


def _norm_host(host):
    host = (host or "").strip().lower().rstrip(".")
    if host.startswith("[") and host.endswith("]"):
        host = host[1:-1]
    if not host or "%" in host:
        return None
    ip = _ip(host)
    if ip is not None:
        return str(ip)
    if ":" in host or not _HOSTNAME.match(host) or len(host) > 253:
        return None
    return host


def _parse_hosts(raw):
    entries, portless, problems = [], set(), []
    for item in re.split(r"[,\s]+", raw or ""):
        item = item.strip()
        if not item:
            continue
        if item.startswith("["):
            host, _, rest = item[1:].partition("]")
            port = rest[1:] if rest.startswith(":") else None
            if rest and not rest.startswith(":"):
                host = None
        elif item.count(":") == 1:
            host, port = item.split(":")
        elif ":" in item:
            problems.append(f"{item} in ATLAS_ALERT_HOSTS: write an IPv6 address in "
                            "brackets with its port, as [2001:db8::5]:443")
            continue
        else:
            host, port = item, None
        norm = _norm_host(host)
        if norm is None:
            problems.append(f"{item} in ATLAS_ALERT_HOSTS is not a host name or an address")
            continue
        if not port:
            portless.add(norm)
            problems.append(f"{item} in ATLAS_ALERT_HOSTS has no port; list it as "
                            f"{item}:443 or with the port the receiver listens on")
            continue
        if not port.isdigit() or not 1 <= int(port) <= 65535:
            problems.append(f"{item} in ATLAS_ALERT_HOSTS has a port that is not 1 to 65535")
            continue
        pair = (norm, int(port))
        if pair not in entries:
            entries.append(pair)
    return entries, portless, problems


def allowed_hosts(raw=None):
    return _parse_hosts(_hosts_raw() if raw is None else raw)[0]


def host_problems(raw=None):
    return _parse_hosts(_hosts_raw() if raw is None else raw)[2]



def _bracket(host):
    return f"[{host}]" if ":" in host else host


def _ports_for(kind):
    return SMTP_PORTS if senders.protocol(kind) == "smtp" else DEFAULT_PORTS


def _target(url, ports=_ALL_PORTS):
    if not isinstance(url, str):
        return None
    try:
        parts = urllib.parse.urlsplit(url.strip())
        port = parts.port or ports.get(parts.scheme.lower())
    except ValueError:
        return None
    scheme = parts.scheme.lower()
    host = _norm_host(parts.hostname)
    if scheme not in ports or host is None or port is None:
        return None
    return scheme, host, port, parts.path or "/"


def origin(url):
    target = _target(url)
    if target is None:
        return None
    scheme, host, port, _ = target
    return f"{scheme}://{_bracket(host)}:{port}"


def _path_for(kind, path):
    return senders.send_path(kind, path)


def _kind_words():
    names = list(senders.kinds())
    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} or {names[-1]}"


def check_destination(dest):
    if not isinstance(dest, dict):
        return ["A destination must be an object."]
    problems = []
    name = dest.get("name")
    if not isinstance(name, str) or not name.strip():
        problems.append("Give the destination a name.")
    elif len(name.strip()) > NAME_MAX:
        problems.append(f"A destination's name is at most {NAME_MAX} characters.")
    kind = dest.get("kind")
    entry = senders.find(kind)
    if entry is None:
        problems.append(f"The kind must be {_kind_words()}." if senders.kinds()
                        else "No kind of destination can send.")
    secret = dest.get("secret")
    if secret is not None and (not isinstance(secret, str) or not SECRET_NAME.match(secret)):
        problems.append("A secret is named in capitals, digits and underscores, at most "
                        "40 characters, as NTFY_LAB; Atlas reads ATLAS_ALERT_SECRET_<name>.")
    elif secret and entry is not None and entry.secret_use.get("in") == "none":
        problems.append("This kind of destination takes no secret.")
    elif not secret and entry is not None and senders.secret_in_path(kind):
        problems.append("This kind of destination needs a secret: name it, and the "
                        "server reads ATLAS_ALERT_SECRET_<name>.")
    problems.extend(_check_url(dest.get("url"), kind))
    problems.extend(senders.check_fields(kind, dest))
    return problems


def _check_url(url, kind):
    if not isinstance(url, str) or not url.strip():
        return ["Give the destination an address (a URL)."]
    url = url.strip()
    if len(url) > URL_MAX:
        return [f"The address is longer than {URL_MAX} characters."]
    if not _URL_CHARS.match(url) or "\\" in url:
        return ["The address has spaces or characters a URL cannot carry."]
    ports = _ports_for(kind)
    scheme = url.split(":", 1)[0].lower() if ":" in url else ""
    if scheme not in ports:
        if ports is SMTP_PORTS:
            return ["The address must start with smtps:// or smtp+starttls://."]
        return ["The address must start with http:// or https://."]
    problems = []
    authority = url.split("://", 1)[-1].split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
    if "@" in authority or schema.carries_credentials(url):
        problems.append("The address carries a user name or password (user:pass@host). "
                        "Name a secret instead; Atlas sends it in a header.")
    if "?" in url:
        problems.append("The address may not carry a query string (?...). A key goes in "
                        "a named secret, never in the URL.")
    if "#" in url:
        problems.append("The address may not carry a fragment (#...).")
    if problems:
        return problems
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return ["The address does not parse as a URL."]
    try:
        parts.port
    except ValueError:
        return ["The address's port is not a number from 1 to 65535."]
    target = _target(url, ports)
    if target is None:
        return ["The address's host is not a host name or an address."]
    scheme, host, port, path = target
    if not _PATH_CHARS.match(path):
        problems.append("The address's path has characters a URL cannot carry.")
    problems.extend(senders.check_path(kind, path))
    problems.extend(senders.check_address(kind, scheme, host, port, path))
    ip = _ip(host)
    if ip is not None and _refused_ip(ip):
        problems.append("Alerts may not be sent to a loopback, link-local, multicast, "
                        "reserved or unspecified address, or to Atlas itself.")
    entries, portless, _ = _parse_hosts(_hosts_raw())
    if (host, port) not in entries:
        if host in portless:
            problems.append(f"{host} is in ATLAS_ALERT_HOSTS without a port, so nothing "
                            f"may be sent to it; the operator lists it as {_bracket(host)}:{port}.")
        elif not entries:
            problems.append("ATLAS_ALERT_HOSTS is empty, so alerts may not be sent anywhere.")
        else:
            problems.append(f"{_bracket(host)}:{port} is not in ATLAS_ALERT_HOSTS; only "
                            "the operator can add a host there.")
    return problems


def normalised(dest):
    out = dict(dest)
    target = _target(dest.get("url"))
    kind = dest.get("kind")
    if target is not None and senders.rewrites_url(kind):
        scheme, host, port, path = target
        default = DEFAULT_PORTS[scheme] == port
        hostport = _bracket(host) if default else f"{_bracket(host)}:{port}"
        out["url"] = f"{scheme}://{hostport}{_path_for(kind, path)}"
    return out



def bind_secret(dest):
    out = dict(dest)
    out["secret_origin"] = origin(dest.get("url")) if dest.get("secret") else None
    return out


def unbind_if_moved(old, new):
    out = dict(new)
    old = old or {}
    bound = old.get("secret_origin")
    keep = (bool(bound) and bool(new.get("secret"))
            and new.get("secret") == old.get("secret")
            and bound == origin(old.get("url"))
            and bound == origin(new.get("url")))
    out["secret_origin"] = bound if keep else None
    note = None
    if bound and new.get("secret") and not keep:
        note = (f"The address moved to another host, so the secret {new.get('secret')} "
                "is no longer sent with it. Name the secret again to send it there.")
    return out, note


def _secret_state(dest):
    name = dest.get("secret")
    if not name:
        return None, None
    if not isinstance(name, str) or not SECRET_NAME.match(name):
        return None, "the secret's name is not valid"
    current = origin(dest.get("url"))
    if not current or dest.get("secret_origin") != current:
        return None, "its secret is not bound to this address; name the secret again"
    value = envnames.secret(SECRET_PREFIX + name) or None
    if value is None:
        return None, f"{SECRET_PREFIX}{name} is not set"
    if _CONTROL.search(value) or not value.isascii():
        return None, f"{SECRET_PREFIX}{name} holds characters a header cannot carry"
    return value, None


def secret_for(dest):
    return _secret_state(dest)[0]



def _in_time(call, timeout):
    box = {}

    def work():
        try:
            box["value"] = call()
        except BaseException as e:
            box["error"] = e

    worker = threading.Thread(target=work, name="atlas-alert-resolve", daemon=True)
    worker.start()
    worker.join(timeout)
    if worker.is_alive():
        raise TimeoutError("took too long")
    if "error" in box:
        raise box["error"]
    return box.get("value")


_machine = {"at": None, "addresses": frozenset()}


def _machine_addresses():
    now = time.monotonic()
    if _machine["at"] is not None and now - _machine["at"] < MACHINE_TTL_S:
        return _machine["addresses"]
    found = set()
    try:
        name = socket.gethostname()
        infos = _in_time(lambda: socket.getaddrinfo(name, None), RESOLVE_S) if name else ()
        for info in infos or ():
            ip = _ip(str(info[4][0]).split("%", 1)[0])
            if ip is not None and not ip.is_unspecified:
                found.add(ip)
    except Exception:
        pass
    _machine.update(at=now, addresses=frozenset(found))
    return _machine["addresses"]


def _own_addresses():
    out = set(_machine_addresses())
    ip = _ip(str(getattr(settings, "HOST", "") or ""))
    if ip is not None and not ip.is_unspecified:
        out.add(ip)
    return out


def _refused_ip(ip):
    if ip.version == 4 and ip in ipaddress.ip_network("0.0.0.0/8"):
        return True
    return (ip.is_loopback or ip.is_link_local or ip.is_multicast
            or ip.is_unspecified or ip.is_reserved or ip in METADATA_ADDRESSES
            or ip in _own_addresses())


def _vet(host, port, resolver):
    try:
        infos = _in_time(lambda: resolver(host, port, proto=socket.IPPROTO_TCP), RESOLVE_S)
    except TimeoutError:
        log.warning("alerts: %s did not resolve within %ss", host, RESOLVE_S)
        return None, ("unreachable", "the name did not resolve in time")
    except (OSError, UnicodeError):
        return None, ("unreachable", "the name did not resolve")
    addresses = []
    for info in infos or ():
        try:
            raw = str(info[4][0])
        except (IndexError, TypeError):
            return None, ("blocked", "the name resolved to something that is not an address")
        ip = _ip(raw.split("%", 1)[0])
        if ip is None:
            return None, ("blocked", "the name resolved to something that is not an address")
        if _refused_ip(ip):
            log.warning("alerts: refusing %s, which resolves to %s", host, ip)
            return None, ("blocked", "the name resolves to an address alerts may not reach")
        addresses.append(ip)
    if not addresses:
        return None, ("unreachable", "the name did not resolve")
    literal = _ip(host)
    if literal is not None and any(a != literal for a in addresses):
        log.warning("alerts: %s resolved to %s", host, addresses)
        return None, ("blocked", "the address resolved to a different address")
    return addresses[0], None


class ShapeError(ValueError):
    pass


_HEADER_NAME = re.compile(r"^[A-Za-z0-9-]{1,64}$")
_HEADER_VALUE = re.compile(r"^[\x20-\x7e]*$")


def _checked(headers, body):
    if not isinstance(body, bytes) or len(body) > MAX_BODY:
        raise ShapeError(f"the message is not a body of at most {MAX_BODY} bytes")
    if not isinstance(headers, dict) or not all(
            isinstance(k, str) and isinstance(v, str) and _HEADER_NAME.fullmatch(k)
            and _HEADER_VALUE.fullmatch(v) for k, v in headers.items()):
        raise ShapeError("the message has a header that cannot be sent")
    return headers, body


def build_request(kind, message, secret=None):
    entry = senders.find(kind) or senders.find("webhook")
    if entry is None:
        raise ShapeError("no kind of destination can send")
    return entry.build(prepared(message), secret)



def _ca_bundle():
    for name in ("REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE"):
        value = (os.environ.get(name) or "").strip()
        if value:
            return value
    try:
        import certifi
        return certifi.where()
    except ImportError:
        return None


class _Response:

    def __init__(self, conn, resp, timer):
        self._conn, self._resp, self._timer = conn, resp, timer
        self.status = resp.status
        self.headers = getattr(resp, "headers", None)

    def read(self, amount):
        return self._resp.read(amount, decode_content=False)

    def close(self):
        self._timer.cancel()
        try:
            self._resp.close()
        finally:
            self._conn.close()


def default_transport(*, address, port, scheme, host, path, headers, body,
                      connect_timeout=CONNECT_S, total_timeout=TOTAL_S, ca_certs=None,
                      method="POST"):
    from urllib3.connection import HTTPConnection, HTTPSConnection

    if method != "POST":
        raise ValueError("alerts only POST")
    started = time.monotonic()
    if scheme == "https":
        conn = HTTPSConnection(address, port, timeout=connect_timeout,
                               server_hostname=host, assert_hostname=host,
                               cert_reqs="CERT_REQUIRED",
                               ca_certs=ca_certs or _ca_bundle())
    else:
        conn = HTTPConnection(address, port, timeout=connect_timeout)

    def kill():
        sock = getattr(conn, "sock", None)
        try:
            if sock is not None:
                sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    timer = threading.Timer(total_timeout, kill)
    timer.daemon = True
    timer.start()
    try:
        conn.connect()
        conn.timeout = max(0.05, total_timeout - (time.monotonic() - started))
        conn.sock.settimeout(conn.timeout)
        conn.request("POST", path, body=body, headers=headers,
                     preload_content=False, decode_content=False)
        resp = conn.getresponse()
    except BaseException:
        timer.cancel()
        conn.close()
        raise
    return _Response(conn, resp, timer)


def _why(exc, late):
    if late or isinstance(exc, (socket.timeout, TimeoutError)):
        return "timed out"
    try:
        from urllib3 import exceptions as u3
        if isinstance(exc, u3.SSLError):
            return "the certificate did not verify"
        if isinstance(exc, (u3.ConnectTimeoutError, u3.ReadTimeoutError)):
            return "timed out"
        from urllib3.util.ssl_match_hostname import CertificateError
        if isinstance(exc, CertificateError):
            return "the certificate did not verify"
    except ImportError:
        pass
    if isinstance(exc, (ssl.SSLError, ssl.CertificateError)):
        return "the certificate did not verify"
    if isinstance(exc, ConnectionRefusedError):
        return "the connection was refused"
    if isinstance(exc, (OSError, http.client.HTTPException, smtplib.SMTPException)):
        return "could not connect"
    return "the request could not be made"



class _StarttlsUnsupported(smtplib.SMTPNotSupportedError):
    pass


class _PinnedSMTP(smtplib.SMTP):

    def __init__(self, pinned_address, socks, *args, **kwargs):
        self._pinned_address = str(pinned_address)
        self._socks = socks
        super().__init__(*args, **kwargs)

    def _get_socket(self, host, port, timeout):
        af = socket.AF_INET6 if ":" in self._pinned_address else socket.AF_INET
        sock = socket.socket(af, socket.SOCK_STREAM)
        self._socks.append(sock)
        try:
            sock.settimeout(timeout)
            sock.connect((self._pinned_address, port))
        except BaseException:
            sock.close()
            raise
        return sock


class _PinnedSMTPSSL(_PinnedSMTP):

    def __init__(self, pinned_address, socks, context, *args, **kwargs):
        self._tls_context = context
        super().__init__(pinned_address, socks, *args, **kwargs)

    def _get_socket(self, host, port, timeout):
        raw = super()._get_socket(host, port, timeout)
        try:
            tls = self._tls_context.wrap_socket(raw, server_hostname=self._host)
            self._socks.append(tls)
            return tls
        except BaseException:
            raw.close()
            raise


def _build_mail(from_addr, to_addr, subject, body):
    if not (senders.mail.valid_address(from_addr) and senders.mail.valid_address(to_addr)):
        raise ShapeError("the mail address cannot be sent")
    if not (isinstance(subject, str) and subject and len(subject) <= TITLE_MAX
            and not _CONTROL.search(subject)):
        raise ShapeError("the mail subject cannot be sent")
    if not isinstance(body, bytes) or len(body) > MAX_BODY:
        raise ShapeError(f"the message is not a body of at most {MAX_BODY} bytes")
    msg = email.message.EmailMessage(policy=email.policy.SMTP)
    try:
        msg["From"] = from_addr
        msg["To"] = to_addr
        msg["Subject"] = subject
        msg["Date"] = email.utils.formatdate(usegmt=True)
        msg["Message-ID"] = email.utils.make_msgid(domain=from_addr.split("@", 1)[1])
        msg["Auto-Submitted"] = "auto-generated"
        msg.set_content(body.decode("utf-8"), subtype="plain", charset="utf-8")
        return msg.as_bytes(policy=email.policy.SMTP)
    except ValueError as e:
        raise ShapeError("the mail message cannot be sent") from e


def smtp_transport(*, address, port, scheme, host, from_addr, to_addr, raw_message,
                   username=None, password=None, connect_timeout=CONNECT_S,
                   total_timeout=SMTP_TOTAL_S, ca_certs=None):
    if scheme not in SMTP_PORTS:
        raise ValueError("alerts only send mail over TLS")
    ctx = ssl.create_default_context(cafile=ca_certs or _ca_bundle())
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED

    started = time.monotonic()
    socks = []
    holder = {"smtp": None, "killed": False}

    def kill():
        holder["killed"] = True
        seen = list(socks)
        cur = getattr(holder["smtp"], "sock", None)
        if cur is not None:
            seen.append(cur)
        for sock in seen:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def remaining():
        left = max(0.05, total_timeout - (time.monotonic() - started))
        cur = getattr(holder["smtp"], "sock", None)
        if cur is not None:
            cur.settimeout(left)

    timer = threading.Timer(total_timeout, kill)
    timer.daemon = True
    timer.start()
    smtp = None
    try:
        if scheme == "smtps":
            smtp = _PinnedSMTPSSL(address, socks, ctx, host=host, port=port,
                                  local_hostname="localhost", timeout=connect_timeout)
        else:
            smtp = _PinnedSMTP(address, socks, host=host, port=port,
                               local_hostname="localhost", timeout=connect_timeout)
        holder["smtp"] = smtp
        remaining()
        code, _ = smtp.ehlo()
        if not (200 <= code < 300):
            raise smtplib.SMTPHeloError(code, b"")
        if scheme == "smtp+starttls":
            remaining()
            try:
                smtp.starttls(context=ctx)
            except smtplib.SMTPNotSupportedError as e:
                raise _StarttlsUnsupported("STARTTLS not supported") from e
            remaining()
            code, _ = smtp.ehlo()
            if not (200 <= code < 300):
                raise smtplib.SMTPHeloError(code, b"")
        if username and password:
            remaining()
            smtp.login(username, password)
        remaining()
        smtp.sendmail(from_addr, [to_addr], raw_message)
        try:
            smtp.quit()
        except Exception:
            pass
    except BaseException:
        if holder["killed"]:
            raise TimeoutError("timed out") from None
        raise
    finally:
        timer.cancel()
        if smtp is not None:
            try:
                smtp.close()
            except Exception:
                pass
        for sock in socks:
            try:
                sock.close()
            except OSError:
                pass


def _smtp_code(exc):
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        for pair in (exc.recipients or {}).values():
            if isinstance(pair, (tuple, list)) and pair and isinstance(pair[0], int):
                return pair[0]
        return None
    code = getattr(exc, "smtp_code", None)
    return code if isinstance(code, int) and not isinstance(code, bool) else None


def _send_smtp(dest, message, resolver, transport):
    kind = dest["kind"]
    scheme, host, port, _ = _target(dest["url"], SMTP_PORTS)
    secret = None
    if dest.get("secret"):
        secret, why = _secret_state(dest)
        if secret is None:
            return _result("blocked", why=why)
    username = dest.get("username")
    username = username.strip() if isinstance(username, str) and username.strip() else None
    if bool(username) != bool(secret):
        return _result("blocked", why="SMTP authentication needs both a user name and a bound secret")
    address, refused = _vet(host, port, resolver)
    if address is None:
        return _result(refused[0], why=refused[1])
    from_addr = dest.get("from_addr")
    to_addr = dest.get("to_addr")
    try:
        headers, body = build_request(kind, message, None)
        subject = headers.get("Subject") if isinstance(headers, dict) else None
        raw_message = _build_mail(from_addr, to_addr, subject, body)
    except ShapeError as e:
        log.warning("alert to %s: blocked (%s)", dest.get("id"), e)
        return _result("blocked", why=str(e))
    deadline = time.monotonic() + SMTP_TOTAL_S
    try:
        transport(address=str(address), port=port, scheme=scheme, host=host,
                  from_addr=from_addr, to_addr=to_addr, raw_message=raw_message,
                  username=username, password=secret,
                  connect_timeout=CONNECT_S, total_timeout=SMTP_TOTAL_S)
    except _StarttlsUnsupported:
        why = "STARTTLS is not supported by the server"
        log.info("alert to %s: refused (%s)", dest.get("id"), why)
        return _result("refused", None, why)
    except smtplib.SMTPNotSupportedError:
        why = "SMTP authentication is not supported"
        log.info("alert to %s: refused (%s)", dest.get("id"), why)
        return _result("refused", None, why)
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPResponseException) as e:
        code = _smtp_code(e)
        why = f"SMTP {code}" if code is not None else "SMTP refused"
        log.info("alert to %s: refused (%s)", dest.get("id"), why)
        result = _result("refused", None, why)
        if code is not None and 400 <= code < 500:
            result["retry"] = True
        return result
    except Exception as e:
        why = _why(e, time.monotonic() >= deadline)
        log.info("alert to %s: unreachable (%s)", dest.get("id"), why)
        return _result("unreachable", None, why)
    log.info("alert to %s: delivered (SMTP)", dest.get("id"))
    return _result("delivered", None, None)



def _result(outcome, status=None, why=None):
    return {"outcome": outcome, "status": status, "why": why}


def send(dest, message, *, resolver=None, transport=None):
    try:
        if not enabled():
            return _result("blocked", why="alerts are off (ATLAS_ALERTS)")
        problems = check_destination(dest)
        if problems:
            return _result("blocked", why=problems[0])
        if senders.protocol(dest.get("kind")) == "smtp":
            return _send_smtp(dest, message, resolver or socket.getaddrinfo,
                              transport or smtp_transport)
        return _send(dest, message, resolver or socket.getaddrinfo,
                     transport or default_transport)
    except Exception as e:
        log.warning("alert not sent: %s", e.__class__.__name__)
        return _result("unreachable", why="the request could not be made")


def _send(dest, message, resolver, transport):
    kind = dest["kind"]
    scheme, host, port, path = _target(dest["url"])
    secret = None
    if dest.get("secret"):
        secret, why = _secret_state(dest)
        if secret is None:
            return _result("blocked", why=why)
    elif senders.secret_in_path(kind):
        return _result("blocked", why="this kind of destination needs a secret")
    address, refused = _vet(host, port, resolver)
    if address is None:
        return _result(refused[0], why=refused[1])
    try:
        headers, body = _checked(*build_request(kind, message, secret))
        path = senders.secret_path(kind, _path_for(kind, path), secret)
        if not (isinstance(path, str) and path.startswith("/") and _PATH_CHARS.fullmatch(path)):
            raise ShapeError("the kind's path cannot be sent")
    except ShapeError as e:
        log.warning("alert to %s: blocked (%s)", dest.get("id"), e)
        return _result("blocked", why=str(e))
    headers["Host"] = (_bracket(host) if DEFAULT_PORTS[scheme] == port
                       else f"{_bracket(host)}:{port}")
    deadline = time.monotonic() + TOTAL_S
    try:
        resp = transport(method="POST", address=str(address), port=port, scheme=scheme, host=host,
                         path=path, headers=headers, body=body,
                         connect_timeout=CONNECT_S, total_timeout=TOTAL_S)
    except Exception as e:
        why = _why(e, time.monotonic() >= deadline)
        log.info("alert to %s: unreachable (%s)", dest.get("id"), why)
        return _result("unreachable", why=why)
    try:
        status = int(resp.status)
        after = (getattr(resp, "headers", None) or {}).get("Retry-After")
        try:
            resp.read(MAX_READ)
        except Exception:
            pass
    finally:
        try:
            resp.close()
        except Exception:
            pass
    if 200 <= status < 300:
        outcome, why = "delivered", None
    elif 300 <= status < 400:
        outcome, why = "refused", f"HTTP {status}: redirects are not followed"
    else:
        outcome, why = "refused", f"HTTP {status}"
    log.info("alert to %s: %s (HTTP %s)", dest.get("id"), outcome, status)
    result = _result(outcome, status, why)
    if status in (408, 425, 429) or 500 <= status < 600:
        result["retry"] = True
        if isinstance(after, str) and re.fullmatch(r"[0-9]+", after.strip()):
            digits = after.strip().lstrip("0")
            result["retry_after"] = min(3600, int(digits[:5] or "0"))
    return result



def _clip(value, limit):
    return None if value is None else _one_line(value, limit)


def _row(entry):
    entry = entry if isinstance(entry, dict) else {}
    at = entry.get("at")
    if not (isinstance(at, str) and _epoch(at) is not None):
        at = iso_utc()
    events = entry.get("events")
    events = [e if isinstance(e, int) else _clip(e, 80)
              for e in (events if isinstance(events, (list, tuple)) else [])[:100]]
    status = entry.get("status")
    outcome = entry.get("outcome")
    row = {"at": at, "rule": _clip(entry.get("rule"), 80),
           "destination": _clip(entry.get("destination"), 80), "events": events,
           "outcome": outcome if outcome in OUTCOMES else "unknown",
           "status": status if isinstance(status, int) and not isinstance(status, bool) else None,
           "why": _clip(entry.get("why"), 200)}
    folded = entry.get("folded")
    if isinstance(folded, int) and not isinstance(folded, bool) and folded > 0:
        row["folded"] = folded
    transition = entry.get("transition")
    if isinstance(transition, str) and transition in TRANSITIONS:
        row["transition"] = transition
    return row


def _epoch(at):
    try:
        return calendar.timegm(time.strptime(at, _STAMP))
    except (TypeError, ValueError):
        return None


_LOG = CappedLog(what="alert delivery log", log=log, stamp_of=lambda row: _epoch(row.get("at")),
                 keep_days=lambda: KEEP_DAYS, max_rows=MAX_ROWS, tail_bytes=TAIL_BYTES,
                 prune_every_s=PRUNE_EVERY_S, lock_wait_s=LOCK_WAIT_S, row_bytes=150)


def log_delivery(entry, path=None):
    target = path or log_path()
    try:
        _LOG.append(target, _row(entry))
        return True
    except Exception as e:
        log.warning("alert delivery not logged: %s", e.__class__.__name__)
        return False


def read_deliveries(limit=100, path=None):
    try:
        limit = max(1, min(int(limit), 1000))
    except (TypeError, ValueError):
        limit = 100
    out = []
    for row in _LOG.newest_first(path or log_path()):
        out.append(row)
        if len(out) >= limit:
            break
    return out
