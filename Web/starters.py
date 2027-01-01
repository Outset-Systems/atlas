import json
import logging
import os
import re
import shutil

import mapart
import schema
import settings
from validation import validate

log = logging.getLogger("atlas.data.starters")

MANIFEST = "starter.json"
THUMB = "thumb.webp"
BUNDLED_MANIFEST = os.path.join(settings.HERE, "default-starter.json")
BUNDLED_SIGNALS = os.path.join(settings.HERE, "demo-signals.json")
BUNDLED_FIGURES = os.path.join(settings.HERE, "demo-figures.json")

ID = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
SIZES = ("small", "medium", "large")
GROUNDS = ("world", "picture")
MAX = 12


class Starter:

    def __init__(self, *, id, name, line, size, ground, dataset, maps_dir=None,
                 tiles="", signals="", figures="", bundled=False, home=None):
        self.id, self.name, self.line = id, name, line
        self.size, self.ground = size, ground
        self.dataset, self.maps_dir = dataset, maps_dir
        self.tiles, self.signals, self.figures = tiles, signals, figures
        self.bundled, self.home = bundled, home

    def read(self):
        try:
            with open(self.dataset, encoding="utf-8") as fh:
                data = json.load(fh)
        except OSError as e:
            raise ValueError(f"the starting map {self.id!r} cannot be read: {e}") from e
        if not isinstance(data, dict):
            raise ValueError(f"the starting map {self.id!r} is not a JSON object")
        return schema.upgrade(data)

    def describe(self):
        out = {"id": self.id, "name": self.name, "line": self.line,
               "size": self.size, "ground": self.ground}
        try:
            data = self.read()
        except ValueError:
            return {**out, "readable": False}

        def count(key):
            value = data.get(key)
            return len(value) if isinstance(value, list) else 0

        return {**out, "readable": True, "places": count("nodes"), "networks": count("zones"),
                "premises": count("premises"), "zoom_maps": count("regions"),
                "thumb": bool(self.picture(data)[0])}

    def picture(self, data=None):
        own = os.path.join(self.home, THUMB) if self.home else ""
        if own and os.path.isfile(own):
            found = _raster(own)
            if found[0]:
                return found
        if data is None:
            try:
                data = self.read()
            except ValueError:
                return "", ""
        meta = data.get("meta") if isinstance(data.get("meta"), dict) else {}
        if "picture" not in (self.ground, meta.get("ground")):
            return "", ""
        name = mapart.safe_name(meta.get("map_image") if isinstance(meta.get("map_image"), str) else "")
        if not name:
            return "", ""
        for directory in (self.maps_dir, mapart.BUNDLED_DIR):
            path = os.path.join(directory, name) if directory else ""
            if path and os.path.isfile(path):
                return _raster(path)
        return "", ""


def _manifest(path):
    try:
        with open(path, encoding="utf-8") as fh:
            raw = json.load(fh)
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict):
        return None
    ident = str(raw.get("id") or "").strip().lower()
    if not ID.fullmatch(ident):
        log.warning("starting map at %s: no usable id", path)
        return None
    name = " ".join(str(raw.get("name") or "").split())[:60] or ident
    line = " ".join(str(raw.get("line") or "").split())[:160]
    size = raw.get("size") if raw.get("size") in SIZES else ""
    ground = raw.get("ground") if raw.get("ground") in GROUNDS else ""
    return {"id": ident, "name": name, "line": line, "size": size, "ground": ground}


def _raster(path):
    try:
        with open(path, "rb") as fh:
            kind = mapart.sniff(fh.read(16))
    except OSError:
        kind = None
    return (path, mapart.MIMETYPES[kind]) if kind else ("", "")


def _first(directory, pattern):
    try:
        names = sorted(n for n in os.listdir(directory) if re.fullmatch(pattern, n))
    except OSError:
        return ""
    for name in names:
        path = os.path.join(directory, name)
        if os.path.isfile(path):
            return path
    return ""


def _bundled():
    said = _manifest(BUNDLED_MANIFEST)
    if not said or not os.path.isfile(settings.DEFAULT_DATA_PATH):
        return None
    tiles = settings.DEFAULT_WORLD_TILES if os.path.isfile(settings.DEFAULT_WORLD_TILES) else ""
    return Starter(**said, dataset=settings.DEFAULT_DATA_PATH, tiles=tiles,
                   signals=BUNDLED_SIGNALS if os.path.isfile(BUNDLED_SIGNALS) else "",
                   figures=BUNDLED_FIGURES if os.path.isfile(BUNDLED_FIGURES) else "",
                   bundled=True)


def _folder(path):
    said = _manifest(os.path.join(path, MANIFEST))
    if not said:
        return None
    dataset = _first(path, r"lab-data[\w.-]*\.json")
    if not dataset:
        log.warning("starting map %s: no lab-data*.json in %s", said["id"], path)
        return None
    maps_dir = os.path.join(path, "maps")
    return Starter(**said, dataset=dataset, home=path,
                   maps_dir=maps_dir if os.path.isdir(maps_dir) else None,
                   tiles=_first(path, r"world-tiles[\w.-]*\.pmtiles"),
                   signals=_first(path, r"signals[\w.-]*\.json"),
                   figures=_first(path, r"figures[\w.-]*\.json"))


def listed():
    out = []
    own = _bundled()
    if own:
        out.append(own)
    root = settings.STARTERS_DIR
    if root:
        try:
            names = sorted(os.listdir(root))
        except OSError as e:
            log.warning("ATLAS_STARTERS=%s cannot be read: %s", root, e)
            names = []
        for name in names:
            path = os.path.join(root, name)
            if len(out) >= MAX or not os.path.isdir(path):
                continue
            found = _folder(path)
            if found and all(found.id != have.id for have in out):
                out.append(found)
    return out


def find(ident):
    ident = str(ident or "").strip().lower()
    for starter in listed():
        if starter.id == ident:
            return starter
    return None


MISSING = object()
_said_missing = set()


def shown():
    want = settings.STARTER
    if not want:
        return None
    found = find(want)
    if found:
        return found
    if want not in _said_missing:
        _said_missing.add(want)
        log.error("ATLAS_STARTER=%s names no starting map (ATLAS_STARTERS=%s): "
                  "showing the empty map, not another one", want, settings.STARTERS_DIR or "unset")
    return MISSING


def fallback_path(default_path):
    which = shown()
    if which is None:
        return default_path
    return None if which is MISSING else which.dataset


def _of(which, attr, default):
    if which is None:
        return default if os.path.isfile(default) else ""
    return "" if which is MISSING else getattr(which, attr)


def tiles_path():
    return _of(shown(), "tiles", settings.DEFAULT_WORLD_TILES)


def signals_path():
    return _of(shown(), "signals", BUNDLED_SIGNALS)


def figures_path():
    return _of(shown(), "figures", BUNDLED_FIGURES)


def maps_dir():
    if not settings.bundled_shown():
        return ""
    which = shown()
    if which is None or which is MISSING:
        return ""
    return which.maps_dir or ""


def shown_name():
    if not settings.bundled_shown():
        return ""
    which = shown()
    if which is MISSING:
        return ""
    if which is None:
        which = _bundled()
    return which.name if which else ""


ALREADY = ("this Atlas already has a map. A starting map is only for an empty one: "
           "nothing was changed")


def is_empty(data):
    if not isinstance(data, dict):
        return True
    return not any(isinstance(data.get(key), list) and data.get(key)
                   for key in ("nodes", "zones", "premises"))


def _same_bytes(a, b):
    try:
        if os.path.getsize(a) != os.path.getsize(b):
            return False
        with open(a, "rb") as fa, open(b, "rb") as fb:
            return fa.read() == fb.read()
    except OSError:
        return False


def _copy(src, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    shutil.copyfile(src, tmp)
    os.replace(tmp, dest)


def _bring_pictures(starter):
    copied, kept = [], []
    if not starter.maps_dir:
        return copied, kept
    for name in sorted(os.listdir(starter.maps_dir)):
        src = os.path.join(starter.maps_dir, name)
        if not mapart.safe_name(name) or not os.path.isfile(src):
            continue
        if not name.endswith(mapart.STYLE_SUFFIX):
            with open(src, "rb") as fh:
                if not mapart.sniff(fh.read(16)):
                    continue
        if os.path.isfile(os.path.join(mapart.BUNDLED_DIR, name)):
            continue
        dest = os.path.join(settings.MAPS_DIR, name)
        if os.path.isfile(dest):
            if not _same_bytes(src, dest):
                kept.append(name)
            continue
        _copy(src, dest)
        copied.append(name)
    return copied, kept


def _bring_tiles(starter):
    dest = settings.LOADED_WORLD_TILES
    if starter.tiles and os.path.isfile(starter.tiles):
        _copy(starter.tiles, dest)
        return True
    try:
        os.remove(dest)
    except OSError:
        pass
    return False


def load(ctx, starter, actor):
    import dataset as ds
    data = starter.read()
    problems = validate(data, strict=True)
    if problems:
        raise ds.RejectedError([f"the starting map does not validate: {p}" for p in problems[:5]])
    if not ctx.store.empty():
        raise ds.RejectedError(ALREADY)
    copied, kept = _bring_pictures(starter)
    result = ctx.store.start_from(data, actor=actor, label=starter.name, origin=starter.id)
    result["tiles"] = _bring_tiles(starter)
    result["pictures"] = copied
    if kept:
        result["kept"] = kept
    ids = [n.get("id") for n in data.get("nodes") or [] if isinstance(n, dict)]
    ctx.overlays["positions"].drop([i for i in ids if isinstance(i, str)])
    rack = ctx.overlays["rack"]
    rack.drop(list(rack.read().keys()))
    ctx.invalidate()
    log.info("this Atlas now starts from %s (%s), by %s", starter.id, starter.name, actor)
    return result
