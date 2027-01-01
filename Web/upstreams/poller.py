import logging
import threading
import time

from upstreams import catalog, m365_graph, probes, reading, statuspage, store

log = logging.getLogger("atlas.live.upstreams")

POLL = 15
BUDGET = 25.0
INLINE_BUDGET = 3.0
STALE = 60.0
MAX_BYTES = 2 * 1024 * 1024
TIMEOUT = 10.0
UA = "Atlas-upstream"
SUMMARY = "/api/v2/summary.json"

NO_CONNECTION = "no Microsoft 365 connection is set"
BAD_TENANT = "the Microsoft 365 tenant is not a GUID or a DNS name"
NOT_ANSWERED = "the feed has not answered"
PAGE_REFUSED = "the status page is at an address Atlas does not ask"
PAGE_SILENT = "the status page did not answer"
PAGE_UNCHARTED = "the status page is not charted as https://host"
SIGN_IN_SILENT = "the Microsoft 365 sign-in did not answer"
SIGN_IN_EMPTY = "the Microsoft 365 sign-in gave no token"
SIGN_IN_REFUSED = ("Microsoft refused the sign-in: check the client id and secret, "
                   "which may have expired")
GRAPH_SILENT = "Microsoft Graph did not answer"
GRAPH_REFUSED = ("Microsoft refused the request: the app needs ServiceHealth.Read.All "
                 "with admin consent")
UNREADABLE = "the answer could not be read"
NO_ANSWER_IN_TIME = "no answer in time"
NOT_STARTED = "the feed could not be asked"

_CHECKS_AT_LEAST = 1.0
_EARLY = 60.0

_tokens = {}
_tokens_lock = threading.Lock()
_memory_round = threading.Lock()
_clock = time.monotonic
_Thread = threading.Thread
_running = {}
_running_lock = threading.Lock()


class _Abandoned(BaseException):
    pass


class _Ask:

    def __init__(self, key):
        self.key = key
        self.done = threading.Event()
        self.result = None
        self.broke = False
        self.abandoned = False


def _get(url, data=None, headers=None, timeout=TIMEOUT):
    import outbound
    return outbound.get_json_bounded(url, max_bytes=MAX_BYTES, timeout=timeout, user_agent=UA,
                                     data=data, headers=headers)



_PLAIN = (str, int, float, type(None))


def _text(value):
    return reading.encodable(value[:reading.TEXT_MAX]) if isinstance(value, str) else value


def _pick(row, keys):
    return {k: _text(row[k]) for k in keys if k in row and isinstance(row[k], _PLAIN)}


def _names(row):
    comps = row.get("components")
    if not isinstance(comps, list):
        return []
    return [_pick(c, ("name",)) for c in comps if isinstance(c, dict)]


def _rows(value, keep):
    return [keep(r) for r in value if isinstance(r, dict)] if isinstance(value, list) else None


def _cut_summary(summary):
    if not isinstance(summary, dict):
        return {}
    out = {}
    if isinstance(summary.get("status"), dict):
        out["status"] = _pick(summary["status"], ("indicator",))
    for key, keep in (
            ("components", lambda c: _pick(c, ("name", "status"))),
            ("incidents", lambda i: {**_pick(i, ("id", "name", "status", "created_at", "started_at",
                                                 "updated_at")), "components": _names(i)}),
            ("scheduled_maintenances", lambda m: {**_pick(m, ("id", "name", "status", "started_at", "scheduled_for",
                                                              "updated_at")), "components": _names(m)})):
        rows = _rows(summary.get(key), keep)
        if rows is not None:
            out[key] = rows
    return out


def _cut_graph(answer, keys):
    rows = _rows(answer.get("value") if isinstance(answer, dict) else None, lambda r: _pick(r, keys))
    return {"value": rows} if rows is not None else {}


_OVERVIEW_KEYS = ("service", "status")
_ISSUE_KEYS = ("id", "title", "service", "status", "isResolved", "startDateTime", "lastModifiedDateTime")



def _connection():
    import integrations
    found = tuple(integrations.get(name).strip() for name in
                  ("ATLAS_M365_TENANT", "ATLAS_M365_CLIENT_ID", "ATLAS_M365_CLIENT_SECRET"))
    return found if all(found) else None


def _mark(conn):
    import crypto_at_rest
    try:
        return crypto_at_rest.keyed_mark("m365", conn[1], conn[2])
    except Exception as e:
        log.debug("upstreams: no mark for the Microsoft 365 connection (%s)", type(e).__name__)
        return ""


def _code(e):
    code = getattr(e, "code", None)
    return code if isinstance(code, int) and not isinstance(code, bool) else None


def _kind(e):
    return type(e).__name__ if _code(e) is None else f"{type(e).__name__} {_code(e)}"


def _refused_page(origin):
    import watch
    from urllib.parse import urlsplit
    host = urlsplit(origin).hostname or ""
    return watch.refused_host(host) or watch._resolves_refused(host, 443)


def _fixed(origin):
    return origin in catalog.FIXED_PAGES.values()


def _ask_page(key, rec, now, get):
    origin = key[len("page:"):]
    if not _fixed(origin) and _refused_page(origin):
        return store.failed(rec, PAGE_REFUSED, now)
    try:
        answer = get(origin + SUMMARY)
    except Exception as e:
        log.warning("upstreams: %s did not answer (%s)", key, _kind(e))
        return store.failed(rec, PAGE_SILENT, now)
    return store.heard(rec, {"summary": _cut_summary(answer)}, now)


def _token(conn, mark, now, get, ask):
    tenant, client, secret = conn
    with _tokens_lock:
        held = _tokens.get((tenant, client, mark))
    if held and now < held[1] - _EARLY:
        return held[0]
    url, body, headers = m365_graph.token_request(tenant, client, secret)
    answer = get(url, data=body, headers=headers)
    token = answer.get("access_token") if isinstance(answer, dict) else None
    if not isinstance(token, str) or not token:
        return None
    life = answer.get("expires_in")
    life = float(life) if isinstance(life, (int, float)) and not isinstance(life, bool) and life > 0 else 300.0
    with _tokens_lock:
        if not ask.abandoned and mark:
            _tokens.clear()
            _tokens[(tenant, client, mark)] = (token, now + life)
    return token


def _forget_token(ask):
    with _tokens_lock:
        if not ask.abandoned:
            _tokens.clear()


def _asked_as(conn, mark):
    return {"tenant": conn[0], **({"mark": mark} if mark else {})}


def _ask_graph(entries, rec, now, get, conn, mark, spent, ask):
    who = _asked_as(conn, mark)
    if not m365_graph.valid_tenant(conn[0]):
        return {**store.failed(rec, BAD_TENANT, now), **who}
    try:
        token = _token(conn, mark, now, get, ask)
    except Exception as e:
        refused = _code(e) in (400, 401)
        log.warning("upstreams: m365-graph sign-in %s (%s)", "was refused" if refused else "did not answer", _kind(e))
        return {**store.failed(rec, SIGN_IN_REFUSED if refused else SIGN_IN_SILENT, now), **who}
    if token is None:
        log.warning("upstreams: m365-graph sign-in gave no token")
        return {**store.failed(rec, SIGN_IN_EMPTY, now), **who}
    auth = {"Authorization": f"Bearer {token}"}
    if spent():
        return rec
    try:
        overviews = get(m365_graph.OVERVIEWS_URL, headers=auth)
    except Exception as e:
        _forget_token(ask)
        refused = _code(e) in (401, 403)
        log.warning("upstreams: m365-graph %s (%s)", "refused" if refused else "did not answer", _kind(e))
        return {**store.failed(rec, GRAPH_REFUSED if refused else GRAPH_SILENT, now), **who}
    if isinstance(overviews, dict) and overviews.get("@odata.nextLink"):
        log.info("upstreams: Microsoft Graph has a next page of services; only the first is read")
    issues = None
    sick = any(m365_graph.unhealthy(overviews, catalog.components_of(e)) for e in entries)
    if sick and not spent():
        try:
            issues = _cut_graph(get(m365_graph.ISSUES_URL, headers=auth), _ISSUE_KEYS)
        except Exception as e:
            log.warning("upstreams: m365-graph issues did not answer (%s)", _kind(e))
    answer = {"overviews": _cut_graph(overviews, _OVERVIEW_KEYS), "issues": issues}
    return {**store.heard(rec, answer, now), **who}


def _in_time(key, wait, get, work, failed):
    with _running_lock:
        if key in _running:
            return None
        ask = _running[key] = _Ask(key)

    def guarded(url, data=None, headers=None):
        if ask.abandoned:
            raise _Abandoned()
        return get(url, data=data, headers=headers)

    def run():
        try:
            ask.result = work(guarded, ask)
        except _Abandoned:
            pass
        except Exception as e:
            ask.broke = True
            if not ask.abandoned:
                log.warning("upstreams: %s could not be asked (%s)", key, type(e).__name__)
        finally:
            with _running_lock:
                if _running.get(key) is ask:
                    del _running[key]
            ask.done.set()

    try:
        _Thread(target=run, name="atlas-upstream-ask", daemon=True).start()
    except Exception as e:
        with _running_lock:
            if _running.get(key) is ask:
                del _running[key]
        log.warning("upstreams: %s could not be asked (%s)", key, type(e).__name__)
        return failed(NOT_STARTED)
    if not ask.done.wait(max(0.0, wait)):
        with _tokens_lock:
            ask.abandoned = not ask.done.is_set()
        if ask.abandoned:
            log.warning("upstreams: %s gave no answer in time", key)
            return failed(NO_ANSWER_IN_TIME)
    if ask.broke:
        return failed(PAGE_SILENT if key.startswith("page:") else GRAPH_SILENT)
    return ask.result


def _advance(kept, data, now, budget, get):
    began = _clock()

    def spent():
        return _clock() - began >= budget

    def clock():
        return now if now is not None else time.time()

    keys = {}
    for entry in catalog.polled(data):
        key = store.feed_key(entry)
        if key:
            keys.setdefault(key, []).append(entry)
    feeds = {k: v for k, v in kept["feeds"].items() if k in keys}
    said = _words(data, kept["feeds"], kept["last"])
    for key, entries in keys.items():
        rec = feeds.get(key)
        conn, mark = _connection() if key == store.M365 else None, ""
        if key == store.M365:
            if conn is None:
                continue
            if isinstance(rec, dict) and rec.get("tenant") != conn[0]:
                feeds.pop(key)
                rec = None
            mark = _mark(conn)
            if isinstance(rec, dict) and mark and rec.get("mark") != mark:
                rec = store.due_now(rec)
        when = clock()
        if not store.due(rec, when):
            continue
        left = budget - (_clock() - began)
        if left <= 0:
            break
        who = _asked_as(conn, mark) if conn else {}

        def failed(trouble, rec=rec, when=when, who=who):
            return {**store.failed(rec, trouble, when), **who}
        if key == store.M365:
            def work(asker, ask, entries=entries, rec=rec, when=when, conn=conn, mark=mark):
                return _ask_graph(entries, rec, when, asker, conn, mark, spent, ask)
        else:
            def work(asker, ask, key=key, rec=rec, when=when):
                return _ask_page(key, rec, when, asker)
        asked = _in_time(key, min(TIMEOUT, left), get, work, failed)
        if asked is not None:
            feeds[key] = asked
    return {**kept, "at": clock(), "feeds": feeds, "last": _words(data, feeds, said)}


def ask_round(data, now=None, budget=BUDGET, get=None, path=None, checks_path=None):
    import filelock
    import watch
    began = _clock()
    where = store.path_of(path)
    if get is None:
        def get(url, data=None, headers=None):
            left = budget - (_clock() - began)
            return _get(url, data=data, headers=headers, timeout=max(1.0, min(TIMEOUT, left)))
    try:
        with filelock.writing_now(where) as save:
            kept = _advance(store.load(where), data, now, budget, get)
            try:
                save(kept)
                store.release(where)
            except Exception as e:
                log.warning("upstreams: the round could not be stored (%s)", type(e).__name__)
                store.hold(where, kept)
    except filelock.LockTimeout:
        return False
    except OSError as e:
        log.debug("upstreams: no shared store here (%s); keeping one in memory", type(e).__name__)
        if not _memory_round.acquire(blocking=False):
            return False
        try:
            store.hold(where, _advance(store.load(where), data, now, budget, get))
        finally:
            _memory_round.release()
    left = max(_CHECKS_AT_LEAST, budget - (_clock() - began))
    heard = watch.tick(data, path=probes.path_of(checks_path), ts=probes.targets(data), budget=left, now=now)
    probes.keep(checks_path, heard)
    return True



def _parse(entry, key, answer):
    answer = answer if isinstance(answer, dict) else {}
    comps = catalog.components_of(entry)
    if key == store.M365:
        return m365_graph.parse(answer.get("overviews"), answer.get("issues"), comps)
    return statuspage.parse(answer.get("summary"), comps)


def _word(entry, key, rec):
    if not isinstance(rec, dict) or "answer" not in rec:
        return None
    try:
        state = _parse(entry, key, rec["answer"]).get("state")
    except Exception as e:
        log.debug("upstreams: %s gave an answer that could not be read (%s)", key, type(e).__name__)
        return None
    at = rec.get("heard")
    ok = isinstance(state, str) and isinstance(at, (int, float)) and not isinstance(at, bool)
    return {"state": state, "at": at} if ok else None


def _has_feed(entry):
    feed = entry.get("feed")
    return isinstance(feed, str) and feed in catalog.FEEDS and bool(feed)


def _words(data, feeds, before):
    out = {}
    for entry in catalog.polled(data):
        if _has_feed(entry):
            key = store.feed_key(entry)
            word = _word(entry, key, feeds.get(key)) or before.get(entry["id"])
            if word:
                out[entry["id"]] = word
    return out


def _with_last(half, word):
    if half.get("state") is None and word:
        return {**half, "last": word["state"], "last_at": word["at"]}
    return half


def _feed(entry, key, rec, now, conn):
    if not key:
        return {"state": None, "trouble": PAGE_UNCHARTED}
    if key == store.M365:
        if conn is None:
            return {"state": None, "trouble": NO_CONNECTION}
        if isinstance(rec, dict) and rec.get("tenant") != conn[0]:
            rec = None
    else:
        import watch
        from urllib.parse import urlsplit
        if watch.refused_host(urlsplit(key[len("page:"):]).hostname or ""):
            return {"state": None, "trouble": PAGE_REFUSED}
    if not store.fresh(rec, now):
        trouble = rec.get("trouble") if isinstance(rec, dict) else None
        return {"state": None, "trouble": trouble if isinstance(trouble, str) and trouble else NOT_ANSWERED}
    return {**_parse(entry, key, rec["answer"]), "heard": rec["heard"]}


def readings(data, now=None, path=None, checks_path=None):
    now = time.time() if now is None else now
    polled = catalog.polled(data)
    if not polled:
        return {}
    kept = store.load(path)
    checks = probes.heard(data, now=now, path=checks_path)
    conn = _connection() if any(store.feed_key(e) == store.M365 for e in polled) else None
    out = {}
    for entry in polled:
        uid = entry["id"]
        raw = {}
        if _has_feed(entry):
            key = store.feed_key(entry)
            rec = kept["feeds"].get(key)
            word = _word(entry, key, rec) or kept["last"].get(uid)
            try:
                half = _feed(entry, key, rec, now, conn)
            except Exception as e:
                log.warning("upstreams: %s gave an answer that could not be read (%s)", key, type(e).__name__)
                half = {"state": None, "trouble": UNREADABLE}
            raw["feed"] = _with_last(half, word)
        if uid in checks:
            raw["probe"] = checks[uid]
        out[uid] = reading.coerce(raw)
    return out


def stale(now=None, path=None):
    now = time.time() if now is None else now
    at = store.load(path)["at"]
    return at is None or not 0 <= now - at < STALE



_started = False
_lock = threading.Lock()


def _round(app):
    try:
        import integrations
        if "upstream" not in integrations.enabled_sources():
            return
        with app.app_context():
            data, _, _ = app.extensions["atlas"].dataset()
        if ask_round(data):
            import workers
            workers.finished("upstreams")
    except Exception as e:
        log.warning("upstreams: a round failed (%s)", type(e).__name__)


def start(app, stop=None):
    global _started
    with _lock:
        if _started:
            return None
        stop = stop or threading.Event()

        def loop():
            while not stop.wait(POLL):
                _round(app)

        t = threading.Thread(target=loop, name="atlas-upstreams", daemon=True)
        t.start()
        _started = True
        import workers
        workers.started("upstreams")
    log.info("upstreams: asking what is due every %ss", POLL)
    return t
