import datetime as dt
import json
import logging
import os
import re
import sqlite3
import threading
import time
from contextlib import contextmanager

import reporting
import settings
import threats_feeds as feeds
from filelock import LockTimeout, exclusive
from importers.wire import node_index, slugify
from jsonio import epoch_of, iso_utc
from threats.flaws import REPORT_ROWS, known_flaws, known_flaws_now
from threats.intake import (
    _CVE, _HOST, _KB, _MSRC, _PKG, _VER, MAX_BYTES, MAX_PACKAGES, MAX_UPDATES, RATE_LIMIT, _text, read_report,
    receive)
from threats.matching import (
    _CVE_IN, _FRACTION, KEV_HOURS, REQUERY_HOURS, _cached, _keep, _query_linux, linux_findings, match_linux,
    read_first, refresh_kev, run_once, same_modified, windows_findings)
from threats.scene import (
    DEFAULT_WINDOW, STALE_DAYS, WINDOWS, _active, _bucket, _quiet_from, _worst, heard, history, kev_nodes,
    marks_of, match_node, overview, patches_of, shape)
from threats.store import (
    _DAY, _READY, _READY_LOCK, _SCHEMA, _TABLES, MAX_REASON, RANK, Refused, _apply, _day, _db, _meta,
    _older_than, _set_meta, _today, accept, connect, enabled, forget, forget_all, path, unaccept)
from threats.versions import _deb_part, _deb_upstream, deb_compare, one_version

log = logging.getLogger("atlas.live.threats")


DETAIL_BUDGET = 400
PACKAGE_DETAILS = 60
FINDINGS_SHOWN = 60


_thread = None
_started = False
_lock = threading.Lock()


def interval():
    return settings.env_int("ATLAS_THREATS_POLL", 600, 60, zero_off=True)


NOT_DONE = ("another worker is at it", "failed")


def _turn():
    did = run_once()
    if did.get("why") not in NOT_DONE:
        import workers
        workers.finished("threats")
    return did


def start(app, stop=None):
    global _thread, _started
    every = interval()
    if not every or not enabled():
        return None
    with _lock:
        if _started:
            return None
        stop = stop or threading.Event()

        def loop():
            first = True
            while not stop.wait(30 if first else every):
                first = False
                _turn()

        t = threading.Thread(target=loop, name="atlas-threats", daemon=True)
        t.start()
        _started, _thread = True, t
        import workers
        workers.started("threats")
    log.info("threats: matching every %ss", every)
    return t
