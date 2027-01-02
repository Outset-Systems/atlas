import json
import logging
import threading
import time
from collections import defaultdict, deque

from flask import g, jsonify, request

import settings

log = logging.getLogger("atlas.live.ingest")

MAX_BYTES = 1024 * 1024
RATE_LIMIT = 60
RATE_WINDOW = 60.0
SNAPSHOT_RING = 10


def enabled():
    return bool(settings.INGEST_ENABLED)


def writes_rows():
    return settings.multi_site_db()


def announce(url_prefix):
    log.warning(
        "SECURITY: relay ingest is ENABLED at %s/* — these endpoints bypass the Hub "
        "session gate and trust bearer tokens alone. On the db backend issue them with "
        "`python cli.py token-issue` and revoke with `token-revoke`; on the file backend "
        "make and revoke a relay token under Settings, Connections.", url_prefix)


MAX_TRACKED = 4096


class _RateLimiter:

    def __init__(self, limit=RATE_LIMIT, window=RATE_WINDOW):
        self.limit, self.window = limit, window
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key):
        now = time.monotonic()
        with self._lock:
            if len(self._hits) >= MAX_TRACKED:
                self._forget(now)
            q = self._hits[key]
            while q and now - q[0] > self.window:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            return True

    def _forget(self, now):
        for key in [k for k, q in self._hits.items() if not q or now - q[-1] > self.window]:
            del self._hits[key]

    def reset(self):
        with self._lock:
            self._hits.clear()


limiter = _RateLimiter()


def _bearer():
    import security
    return security.bearer_token(request) or None


def _file_token(token):
    import api_tokens
    import atlas_auth
    rec, why = api_tokens.relay(token, atlas_auth.client_ip())
    if why == "outside":
        return jsonify({"error": "this token only works from the networks it was bound to"}), 403
    if rec is None:
        log.warning("ingest: unknown token from %s", request.remote_addr)
        return jsonify({"error": "unknown token"}), 401
    g.site_slug, g.token_id = settings.SITE_SLUG, rec["id"]
    return None


def authenticate():
    import api_tokens
    import atlas_auth
    ip = atlas_auth.client_ip()
    if api_tokens.guessing("ingest", ip):
        return api_tokens.told_to_wait()
    refusal = _token_refusal()
    if refusal and refusal[1] in (401, 403):
        api_tokens.guessed("ingest", ip)
    return refusal


def _token_refusal():
    token = _bearer()
    if not token:
        return jsonify({"error": "missing bearer token"}), 401

    length = request.content_length
    if length is not None and length > MAX_BYTES:
        return jsonify({"error": f"payload too large (max {MAX_BYTES} bytes)"}), 413

    if not writes_rows():
        refusal = _file_token(token)
        if refusal:
            return refusal
        if not limiter.hit(g.token_id):
            return jsonify({"error": f"rate limit: {RATE_LIMIT} requests/minute"}), 429
        return None

    from store import session_scope
    from store.tokens import verify_token
    with session_scope() as session:
        site, row, err = verify_token(session, token, scope="ingest")
        if err == "unknown":
            log.warning("ingest: unknown token from %s", request.remote_addr)
            return jsonify({"error": "unknown token"}), 401
        if err == "revoked":
            log.warning("ingest: revoked token %s from %s", row.id, request.remote_addr)
            return jsonify({"error": "token revoked"}), 401
        if err == "scope":
            return jsonify({"error": "token lacks the 'ingest' scope"}), 403
        if site is None:
            return jsonify({"error": "token's site no longer exists"}), 403
        g.site_slug, g.token_id = site.slug, row.id

    if not limiter.hit(g.token_id):
        return jsonify({"error": f"rate limit: {RATE_LIMIT} requests/minute"}), 429
    return None


def body():
    data = request.stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        return None, (jsonify({"error": f"payload too large (max {MAX_BYTES} bytes)"}), 413)
    try:
        payload = json.loads(data) if request.is_json else None
    except (ValueError, RecursionError):
        payload = None
    if not isinstance(payload, dict):
        return None, (jsonify({"error": "expected a JSON object"}), 422)
    named = payload.get("site")
    if named and named != g.site_slug:
        log.warning("ingest: token %s tried to write site %r (owns %r)",
                    g.token_id, named, g.site_slug)
        return None, (jsonify({"error": "token is not valid for that site"}), 403)
    return payload, None
