import gzip
import hashlib
import logging
import os
import posixpath
import re
from pathlib import Path
from threading import Lock

from flask import Flask, Response, abort, request

import settings


log = logging.getLogger("atlas.web.assets")


def _stamp(path):
    st = os.stat(path)
    return st.st_mtime_ns, st.st_size


def scan(root):
    digest, seen = hashlib.sha256(), {}
    for path in sorted(root.rglob("*")):
        if path.is_file():
            name = path.relative_to(root).as_posix()
            seen[name] = _stamp(path)
            digest.update(name.encode() + b"\0")
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()[:20], seen


_ROOT = Path(settings.HERE) / "static"
PAGE_CSS = "page.css"
SHEETS = tuple(re.findall(r'<link rel="stylesheet" href="static/\{\{ asset_dir \}\}([\w.-]+\.css)">',
                          (Path(settings.HERE) / "templates/_stylesheets.html").read_text(encoding="utf-8")))


def token(tree, sheets):
    return hashlib.sha256("\n".join([tree, *sheets]).encode()).hexdigest()[:20]


_TREE, _SEEN = scan(_ROOT)
_TOKEN = token(_TREE, SHEETS)
DIRECTORY = f"~{_TOKEN}/"
PRELOAD = re.findall(r"""^import\s+(?:[^;\n]+?\s+from\s+)?['"]\./([\w./-]+\.js)['"]""",
                     (_ROOT / "js/atlas.js").read_text(encoding="utf-8"), re.M)

_STATIC_TEXT = {"text/javascript", "application/javascript", "text/css", "image/svg+xml", "application/json"}
_PRIVATE = ("/auth/", "/api/v2/auth/", "/api/v2/admin/tokens")
_packed = {}
_lock = Lock()


def _static_gzip(resp):
    tag = resp.headers["ETag"]
    with _lock:
        if tag not in _packed:
            data = gzip.compress(b"".join(resp.response), compresslevel=6, mtime=0)
            if len(_packed) >= 256 or sum(map(len, _packed.values())) + len(data) > 16 * 1024 * 1024:
                _packed.clear()
            if len(data) <= 16 * 1024 * 1024:
                _packed[tag] = data
        else:
            data = _packed[tag]
    resp.close()
    resp.direct_passthrough = False
    return data


def _compress(resp):
    if (resp.status_code not in (200, 304) or "Range" in request.headers
            or "Content-Encoding" in resp.headers or "Set-Cookie" in resp.headers
            or request.path.startswith(_PRIVATE)):
        return
    static = request.endpoint == "static"
    if static:
        if resp.mimetype not in _STATIC_TEXT:
            return
    elif (resp.is_streamed or resp.direct_passthrough or not (resp.is_json or resp.mimetype == "text/html")
          or (resp.status_code != 304 and len(resp.get_data()) <= 1024)):
        return

    resp.vary.add("Accept-Encoding")
    if not request.accept_encodings["gzip"]:
        return
    tag, _ = resp.get_etag()
    if resp.status_code != 304:
        resp.set_data(_static_gzip(resp) if static else gzip.compress(resp.get_data(), compresslevel=4, mtime=0))
        resp.headers["Content-Encoding"] = "gzip"
    if tag:
        resp.set_etag(tag, weak=True)


class AtlasApp(Flask):
    def send_static_file(self, filename):
        if posixpath.normpath(filename).rstrip(". ").lower().endswith(".style.json"):
            abort(404)
        token, slash, name = filename.partition("/")
        stamped = bool(slash) and token.startswith("~")
        if (name if stamped else filename) == PAGE_CSS:
            resp, files = self._page_css(), SHEETS
        elif not stamped:
            return super().send_static_file(filename)
        else:
            resp, files = super().send_static_file(name), (name,)
        if (token + "/" == DIRECTORY and not self.debug
                and all(self._as_named(f) for f in files)):
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            resp.headers["Cache-Control"] = "no-cache"
        return resp

    def _as_named(self, name):
        try:
            return _SEEN.get(name) == _stamp(os.path.join(self.static_folder, name))
        except OSError:
            return False

    def _page_css(self):
        parts = []
        for name in SHEETS:
            try:
                parts.append((Path(self.static_folder) / name).read_bytes())
            except OSError:
                log.warning("the stylesheet %s is listed and not there", name)
        resp = Response(b"\n".join(parts), mimetype="text/css")
        resp.add_etag()
        return resp.make_conditional(request)

    def process_response(self, response):
        resp = super().process_response(response)
        if settings.GZIP:
            _compress(resp)
        return resp
