import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from contextvars import copy_context

import settings

from engines.base import (
    DEGRADED, DOWN, HEALTHY, MAINTENANCE, _Adapter, _TIMEOUT,
    _VALID_STATES, _VALID_STONE_STATES, _coerce_feed, _read_secret, monitor_map,
)
from engines.checks import (
    ChecksAdapter, _check_url, _checks_adapter,
)
from engines.deception import DeceptionAdapter, _deception_adapter
from engines.demo import DemoFeedAdapter
from engines.komodo import KomodoAdapter, _komodo_adapter
from engines.kuma import (
    KumaAdapter, _KUMA_STATE, _kuma_adapter, _parse_kuma_metrics,
)
from engines.places import (
    service_key, service_places, services_of, unmanaged_ids, unmanaged_service_keys,
)
from engines.prometheus import PrometheusAdapter, _prometheus_adapter
import engines.authority as authority
from engines.registry import builders as _registered_builders, find as _registered
from engines.relay import RelayAdapter
import engines.runtime
from engines.static import StaticFileAdapter
from engines.unifi import (
    UniFiAdapter, _unifi_adapter, unifi_places,
)
from engines.upstream import UpstreamAdapter, _upstream_adapter

log = logging.getLogger("atlas.live.signals")


def demo_feed_path():
    if settings.STARTER:
        import starters
        path = starters.signals_path()
        return path if path and os.path.isfile(path) else None
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo-signals.json")
    return path if os.path.isfile(path) else None


_merge = authority.merge


_map_log = logging.getLogger("atlas.api.v2")


def push_map(adapters, data):
    for adapter in adapters:
        use_map = getattr(adapter, "use_map", None)
        if use_map is not None:
            try:
                use_map(data)
            except Exception as e:
                _map_log.warning("signals: %s could not read the map (%s: %s)",
                                 getattr(adapter, "name", "a source"), type(e).__name__, e)


PATIENCE = 15.0

STALE = 120.0


class SignalsHub:

    def __init__(self, adapters=None, ttl=30.0, factory=None):
        self._factory = factory
        self._stamp = None
        self._last_ok = {}
        self._spoke = {}
        if factory is not None:
            self._refresh_adapters(force=True)
        else:
            self.adapters = list(adapters or [])
        self.ttl = ttl
        self._lock = threading.Lock()
        self._asking = threading.Lock()
        self._open = {}
        self._cache = None
        self._cache_at = 0.0

    def _refresh_adapters(self, force=False):
        if self._factory is None:
            return False
        import integrations
        now = integrations.stamp()
        if not force and now == self._stamp:
            return False
        self._stamp = now
        self.adapters = list(self._factory())
        self._cache = None
        return True

    def reload(self):
        with self._lock:
            return self._refresh_adapters()

    def last_sources(self):
        feed = self._cache or {}
        return dict(feed.get("sources") or {})

    def last_ok(self):
        return dict(self._last_ok)

    def _sources_at(self, adapters):
        return {a.name: self._last_ok.get(a.name) for a in adapters}

    @property
    def enabled(self):
        return [a.name for a in self.adapters]

    def _unheard(self, adapters, sources, nodes):
        out = {}
        for a in adapters:
            if sources.get(a.name) != "silent":
                continue
            asked = getattr(a, "speaks_for", None)
            for nid in sorted((asked() if asked else set()) | self._spoke.get(a.name, set())):
                if not authority.gives_state(nodes.get(nid)):
                    out.setdefault(nid, a.name)
        return out

    def _ask(self, adapters):
        now, open_ = time.monotonic(), {a: q for a, q in self._open.items() if a in adapters}
        done = {a for a, (f, _) in open_.items() if f.done()}
        late = {a: open_[a][0].result() for a in done if now - open_[a][1] < STALE}
        self._open = {a: q for a, q in open_.items() if a not in done}
        busy, asked = set(self._open), {}
        if adapters:
            pool = ThreadPoolExecutor(max_workers=len(adapters), thread_name_prefix="atlas-source")
            try:
                asked = {a: pool.submit(copy_context().run, a.fetch) for a in adapters if a not in busy}
                wait(asked.values(), timeout=PATIENCE)
            finally:
                pool.shutdown(wait=False)
        answers = []
        for a in adapters:
            f = asked.get(a)
            if f is not None and f.done():
                answers.append(f.result())
                continue
            if f is not None:
                self._open[a] = (f, now)
                log.warning("%s: %s (no answer in %.0fs)", a.name,
                            "its last answer stands" if a in late else "silent", PATIENCE)
            answers.append(late.get(a))
        return answers

    def _build(self, adapters):
        feeds, sources, names, trouble = [], {}, [], {}
        for a, partial in zip(adapters, self._ask(adapters)):
            if partial is None:
                partial, trouble[a.name] = {}, "unreachable"
            feeds.append(partial)
            names.append(a.name)
            sources[a.name] = "ok" if partial else "silent"
            if partial:
                self._last_ok[a.name] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self._spoke[a.name] = {nid for nid, info in (partial.get("nodes") or {}).items()
                                       if authority.gives_state(info)}
        merged = _merge(feeds, names)
        merged["unheard"] = self._unheard(adapters, sources, merged["nodes"])
        merged["sources"] = sources
        merged["source_trouble"] = {
            a.name: why for a in adapters
            if sources[a.name] == "silent" and (why := trouble.get(a.name) or getattr(a, "trouble", None))}
        merged["sources_at"] = self._sources_at(adapters)
        merged["generated"] = time.time()
        try:
            import metrics
            metrics.record_sources(sources)
        except Exception:
            pass
        return merged

    def _kept(self, for_s):
        if self._cache is None or time.monotonic() - self._cache_at >= for_s:
            return None
        return {**self._cache, "cached": True}

    def feed(self):
        with self._lock:
            try:
                self._refresh_adapters()
            except Exception as e:
                log.warning("signals: could not refresh adapters: %s", e)
            fresh, older = self._kept(self.ttl), self._kept(self.ttl + STALE)
        if fresh is not None:
            return fresh
        if not self._asking.acquire(blocking=older is None):
            return older
        try:
            with self._lock:
                fresh, adapters = self._kept(self.ttl), self.adapters
            if fresh is not None:
                return fresh
            try:
                built = self._build(adapters)
            except Exception as e:
                log.error("signals build failed, serving empty feed: %s", e)
                built = {"nodes": {}, "services": {}, "stones": {}, "metrics": {},
                         "confirmed_by": {}, "unheard": {},
                         "sources": {a.name: "silent" for a in adapters},
                         "sources_at": self._sources_at(adapters),
                         "generated": time.time()}
            with self._lock:
                if adapters is self.adapters:
                    self._cache, self._cache_at = built, time.monotonic()
            return {**built, "cached": False}
        finally:
            self._asking.release()


_BUILDERS = _registered_builders()


def _handed(name):
    if name == "static":
        return os.environ.get("ATLAS_SIGNALS_FILE", "/data/signals.json")
    if name == "relay":
        return settings.SITE_SLUG
    return None


def _build(source, integrations):
    if source.needs is None:
        return source.build(_handed(source.name))
    url = integrations.get(source.needs)
    if not url:
        log.warning("%s source requested but %s unset — skipping", source.name, source.needs)
        return None
    return source.build(url)


def make_adapters():
    import integrations
    adapters = []
    names = integrations.enabled_sources()
    if not names and settings.FALLBACK == "bundled" and settings.DATA_BACKEND in ("file", "db"):
        demo = demo_feed_path()
        if demo:
            adapters.append(DemoFeedAdapter(demo, settings.DATA_PATH,
                                            seeded=lambda: not settings.bundled_shown()))
    for name in names:
        source = _registered(name)
        if source is None or not source.listed:
            log.warning("unknown signals source %r — ignoring", name)
            continue
        try:
            adapter = _build(source, integrations)
        except Exception as e:
            if not source.guarded:
                raise
            log.warning("unifi source could not be built (%s) — skipping", type(e).__name__)
            adapter = None
        if adapter is not None:
            adapters.append(adapter)
    log.info("signals: %d source(s) enabled: %s", len(adapters),
             ", ".join(a.name for a in adapters) or "(none — static/degraded map)")
    return adapters


def build_hub_from_env():
    return SignalsHub(factory=make_adapters)
