import logging
import math
import os
import re
import tempfile
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import worldbuildings
from outbound import NO_REDIRECT_OPENER

log = logging.getLogger("atlas.data.worldtiles")

BUILDS_URL = "https://build-metadata.protomaps.dev/builds.json"
BUILD_URL = "https://build.protomaps.com/{key}"
USER_AGENT = "atlas-world-tiles"
HALF_KM = 0.8
MAX_ZOOM = 15
MAX_SITES = 24
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_READ_BYTES = 4 * 1024 * 1024
OVERTURE_READ_BYTES = 16 * 1024 * 1024
TIMEOUT_S = 20
THREADS = 6
LAYERS = frozenset({"earth", "water", "roads", "buildings", "places"})
_BUILD_KEY = re.compile(r"^\d{8}\.pmtiles\Z")


class TilesError(ValueError):
    pass


_one_at_a_time = threading.Lock()


def _open(url, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    return NO_REDIRECT_OPENER.open(req, timeout=TIMEOUT_S)


def refusal(config, backend):
    if config.WORLD_TILES:
        return ("This Atlas draws its streets from the operator's own tile file "
                "(ATLAS_WORLD_TILES), which Atlas never writes over.")
    if backend != "file" and getattr(config, "MULTI_SITE", False):
        return "Fetching streets is not available in multi-site mode; set ATLAS_WORLD_TILES instead."
    return ""


def version(path):
    try:
        st = os.stat(path)
    except (OSError, TypeError):
        return ""
    return f"{int(st.st_mtime)}-{st.st_size}"


def latest_build():
    import json
    try:
        with _open(BUILDS_URL) as resp:
            rows = json.loads(resp.read(2 * 1024 * 1024))
    except Exception as e:
        log.warning("worldtiles: the build list did not answer: %s", e)
        raise TilesError("The street map's source did not answer. Try again in a minute.") from e
    keys = sorted(str(r.get("key", "")) for r in rows if isinstance(r, dict))
    keys = [k for k in keys if _BUILD_KEY.match(k)]
    if not keys:
        raise TilesError("The street map's source listed no build to read from.")
    return keys[-1]


def remote_bytes(key):
    if not _BUILD_KEY.match(key):
        raise TilesError("That build's name is not one Atlas reads.")
    return range_reader(BUILD_URL.format(key=key))


def range_reader(url, max_read=MAX_READ_BYTES, who="The street map's source"):
    cache, guard = {}, threading.Lock()

    def get_bytes(offset, length):
        k = (offset, length)
        with guard:
            if k in cache:
                return cache[k]
        if length <= 0 or length > max_read:
            raise TilesError(f"{who} asked for a read Atlas will not make.")
        with _open(url, {"Range": f"bytes={offset}-{offset + length - 1}"}) as resp:
            if resp.status != 206:
                raise TilesError(f"{who} did not answer a part of its file.")
            body = resp.read(length + 1)
        if len(body) != length:
            raise TilesError(f"{who} sent a part of the wrong size.")
        with guard:
            cache[k] = body
        return body
    return get_bytes


def points_of(data):
    out = []
    for p in (data or {}).get("premises") or []:
        if not isinstance(p, dict) or p.get("level") != "site":
            continue
        try:
            lat, lon = float(p.get("lat")), float(p.get("lon"))
        except (TypeError, ValueError):
            continue
        if math.isfinite(lat) and math.isfinite(lon) and -85 <= lat <= 85 and -180 <= lon <= 180:
            out.append((str(p.get("id") or ""), lat, lon))
    return out


def _tile_of(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


def _box(lat, lon, half_km=HALF_KM):
    dlat = half_km / 111.32
    dlon = half_km / (111.32 * max(math.cos(math.radians(lat)), 0.01))
    return lat - dlat, lon - dlon, lat + dlat, lon + dlon


def wanted(points, half_km=HALF_KM, maxzoom=MAX_ZOOM):
    out = set()
    for _id, lat, lon in points:
        s, w, n, e = _box(lat, lon, half_km)
        for z in range(0, maxzoom + 1):
            x0, y0 = _tile_of(n, w, z)
            x1, y1 = _tile_of(s, e, z)
            for x in range(x0, x1 + 1):
                for y in range(y0, y1 + 1):
                    out.add((z, x, y))
    return out


def bounds(points, half_km=HALF_KM):
    boxes = [_box(lat, lon, half_km) for _id, lat, lon in points]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes),
            max(b[2] for b in boxes), max(b[3] for b in boxes))


def _layers(metadata):
    return {str(v.get("id")) for v in (metadata or {}).get("vector_layers") or [] if isinstance(v, dict)}


def _held(path):
    from pmtiles.reader import MemorySource, Reader, all_tiles
    from pmtiles.tile import zxy_to_tileid
    try:
        if os.path.getsize(path) > MAX_FILE_BYTES:
            return None
        with open(path, "rb") as f:
            buf = f.read()
        src = MemorySource(buf)
        reader = Reader(src)
        header, metadata = reader.header(), reader.metadata()
        if not LAYERS <= _layers(metadata):
            return None
        tiles = {zxy_to_tileid(*zxy): bytes(data) for zxy, data in all_tiles(src)}
        return header, metadata, tiles
    except FileNotFoundError:
        return None
    except Exception as e:
        log.warning("worldtiles: %s could not be read, cutting afresh: %s", path, e)
        return None


def cut(data, out, *, source=None, half_km=HALF_KM):
    if not (isinstance(half_km, (int, float)) and not isinstance(half_km, bool) and 0 < half_km <= HALF_KM):
        raise TilesError(f"The streets are cut from just past a site to {HALF_KM} km round each site; "
                         f"{half_km!r} km is not in that range.")
    from pmtiles.tile import zxy_to_tileid

    points = points_of(data)
    if not points:
        raise TilesError("No site stands on the map yet. Build map stands one first.")
    left_out = max(0, len(points) - MAX_SITES)
    points = points[:MAX_SITES]
    want = {zxy_to_tileid(*zxy) for zxy in wanted(points, half_km)}

    if not _one_at_a_time.acquire(blocking=False):
        raise TilesError("Streets are already being fetched. Try again in a minute.")
    try:
        import filelock
        try:
            with filelock.exclusive(out + ".lock", timeout=2):
                return _cut_locked(points, left_out, want, out, source, half_km)
        except filelock.LockTimeout as e:
            raise TilesError("Streets are already being fetched. Try again in a minute.") from e
    finally:
        _one_at_a_time.release()


def _cut_locked(points, left_out, want, out, source, half_km=HALF_KM):
    from pmtiles.reader import Reader
    from pmtiles.tile import tileid_to_zxy

    held = _held(out)
    have = dict(held[2]) if held else {}
    missing = sorted(want - set(have))
    header = held[0] if held else None
    metadata = held[1] if held else None
    key = (metadata or {}).get("atlas:build", "")
    buildings = (metadata or {}).get("atlas:buildings", "")
    fetched, new = 0, set()

    if missing:
        if source:
            key, get_bytes = source
        else:
            key = latest_build()
            get_bytes = remote_bytes(key)
        reader = Reader(get_bytes)
        try:
            fresh_header, fresh_metadata = reader.header(), reader.metadata()
        except TilesError:
            raise
        except Exception as e:
            log.warning("worldtiles: build %s header failed: %s", key, e)
            raise TilesError("The street map's source did not answer. Try again in a minute.") from e
        if not LAYERS <= _layers(fresh_metadata):
            raise TilesError("The street map's source no longer has the layers this map draws.")
        if header and (header.get("tile_type") != fresh_header.get("tile_type")
                       or header.get("tile_compression") != fresh_header.get("tile_compression")):
            have = {}
            missing = sorted(want)
            buildings = ""
        header, metadata = fresh_header, fresh_metadata
        maxzoom = int(fresh_header.get("max_zoom", MAX_ZOOM))
        missing = [t for t in missing if tileid_to_zxy(t)[0] <= maxzoom]

        def one(tile_id):
            z, x, y = tileid_to_zxy(tile_id)
            return tile_id, reader.get(z, x, y)
        try:
            with ThreadPoolExecutor(max_workers=THREADS) as pool:
                for tile_id, body in pool.map(one, missing):
                    if body is not None:
                        have[tile_id] = bytes(body)
                        new.add(tile_id)
                        fetched += 1
        except TilesError:
            raise
        except Exception as e:
            log.warning("worldtiles: build %s tile read failed: %s", key, e)
            raise TilesError("The street map's source stopped answering part way. "
                             "Nothing was lost; try again in a minute.") from e

    if not have:
        raise TilesError("The street map's source holds nothing round these sites.")

    houses, houses_say, merged = worldbuildings.put_in(
        have, new, header, buildings, open_url=lambda url, headers=None: _open(url, headers),
        reader_for=lambda url: range_reader(url, max_read=OVERTURE_READ_BYTES, who="Overture's buildings file"),
        max_bytes=MAX_FILE_BYTES)
    swapped = merged is not None
    if swapped:
        have, buildings = merged
    elif houses_say and fetched and buildings:
        buildings = f"{buildings.split(' ')[0]} (in part)"
    size = sum(len(b) for b in have.values())
    if size > MAX_FILE_BYTES:
        raise TilesError("The streets round every site would make too big a file. "
                         "Fewer sites, or the operator's own tile file (ATLAS_WORLD_TILES).")

    if fetched or swapped or not held or _bounds_of(header) != _e7(bounds(points, half_km)):
        _write(out, header, dict(metadata, **{"atlas:build": key, "atlas:buildings": buildings}), have, points,
               half_km)
    log.info("worldtiles: %d sites, %d tiles (%d fetched), %d bytes, build %s, buildings %s (%s put in)",
             len(points), len(have), fetched, size, key, buildings or "none", houses)
    return {"sites": len(points), "left_out": left_out, "tiles": len(have),
            "fetched": fetched, "bytes": os.path.getsize(out), "build": key,
            "buildings": buildings, "houses": houses, "houses_say": houses_say}


_BUILDINGS_SEEN = {}


def buildings_of(path):
    v = version(path)
    if not v:
        return ""
    if _BUILDINGS_SEEN.get(path, ("", ""))[0] == v:
        return _BUILDINGS_SEEN[path][1]
    try:
        from pmtiles.reader import MmapSource, Reader
        with open(path, "rb") as f:
            got = str(Reader(MmapSource(f)).metadata().get("atlas:buildings") or "")
    except Exception:
        got = ""
    _BUILDINGS_SEEN[path] = (v, got)
    return got


def _e7(b):
    s, w, n, e = b
    return (int(s * 1e7), int(w * 1e7), int(n * 1e7), int(e * 1e7))


def _bounds_of(header):
    h = header or {}
    return (h.get("min_lat_e7"), h.get("min_lon_e7"), h.get("max_lat_e7"), h.get("max_lon_e7"))


def _write(out, header, metadata, tiles, points, half_km=HALF_KM):
    from pmtiles.writer import Writer
    s, w, n, e = _e7(bounds(points, half_km))
    _id, lat, lon = points[-1]
    head = {
        "tile_type": header["tile_type"],
        "tile_compression": header["tile_compression"],
        "min_lat_e7": s, "min_lon_e7": w, "max_lat_e7": n, "max_lon_e7": e,
        "center_zoom": 14, "center_lat_e7": int(lat * 1e7), "center_lon_e7": int(lon * 1e7),
    }
    folder = os.path.dirname(out) or "."
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".world-tiles-", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "wb") as f:
            writer = Writer(f)
            for tile_id in sorted(tiles):
                writer.write_tile(tile_id, tiles[tile_id])
            writer.finalize(head, metadata)
        os.replace(tmp, out)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
