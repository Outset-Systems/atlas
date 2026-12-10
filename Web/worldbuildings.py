import gzip
import logging
import re
import struct
from concurrent.futures import ThreadPoolExecutor

log = logging.getLogger("atlas.data.worldbuildings")

LIST_URL = ("https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/"
            "?list-type=2&prefix=tiles/&delimiter=/")
FILE_URL = ("https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/"
            "tiles/{release}/buildings.pmtiles")
ZOOMS = (13, 14, 15)
SOURCE_MAX = 14
LAYER = "buildings"
SOURCE_LAYER = "building"
BUFFER = 256
THREADS = 6
assert max(ZOOMS) <= SOURCE_MAX + 1
_RELEASE = re.compile(r"<Prefix>tiles/(\d{4}-\d{2}-\d{2}\.\d{1,3})/</Prefix>")
_RELEASE_OK = re.compile(r"^\d{4}-\d{2}-\d{2}\.\d{1,3}\Z")
_MASK53 = (1 << 53) - 1


class BuildingsError(ValueError):
    pass


class NoFile(BuildingsError):
    pass



RELEASES_TRIED = 2


def releases(open_url):
    try:
        with open_url(LIST_URL) as resp:
            text = resp.read(256 * 1024).decode("utf-8", "replace")
    except Exception as e:
        log.warning("worldbuildings: the release list did not answer: %s", e)
        raise BuildingsError("Overture's buildings did not answer; the streets are fetched without them.") from e
    found = sorted(set(_RELEASE.findall(text)), key=_release_key)
    if not found:
        raise BuildingsError("Overture listed no release of its buildings; the streets are fetched without them.")
    return found[::-1][:RELEASES_TRIED]


def _release_key(r):
    day, n = r.split(".")
    return day, int(n)


def file_url(release):
    if not _RELEASE_OK.match(release or ""):
        raise BuildingsError("That Overture release is not one Atlas reads.")
    return FILE_URL.format(release=release)



def _varint(b, i):
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        s += 7
        if c < 0x80:
            return r, i


def _fields(b):
    i = 0
    while i < len(b):
        k, i = _varint(b, i)
        f, t = k >> 3, k & 7
        if t == 0:
            v, i = _varint(b, i)
        elif t == 2:
            n, i = _varint(b, i)
            v = b[i:i + n]
            i += n
        elif t == 5:
            v = b[i:i + 4]
            i += 4
        elif t == 1:
            v = b[i:i + 8]
            i += 8
        else:
            raise ValueError(f"wire type {t}")
        yield f, t, v


def _put_varint(n):
    out = bytearray()
    while True:
        c = n & 0x7F
        n >>= 7
        if n:
            out.append(c | 0x80)
        else:
            out.append(c)
            return bytes(out)


def _key(field, wire):
    return _put_varint(field << 3 | wire)


def _bytes(field, payload):
    return _key(field, 2) + _put_varint(len(payload)) + payload


def _uint(field, n):
    return _key(field, 0) + _put_varint(n)


def _packed(values):
    return b"".join(_put_varint(v) for v in values)


def _unpack(b):
    out, i = [], 0
    while i < len(b):
        v, i = _varint(b, i)
        out.append(v)
    return out


def _zz(n):
    return (n >> 1) ^ -(n & 1)


def _zig(n):
    return (n << 1) ^ (n >> 63)


def _number(value):
    for f, t, v in _fields(value):
        if f == 3 and t == 1:
            return struct.unpack("<d", v)[0]
        if f == 2 and t == 5:
            return struct.unpack("<f", v)[0]
        if f in (4, 5) and t == 0:
            return v if f == 5 else (v - (1 << 64) if v >= 1 << 63 else v)
        if f == 6 and t == 0:
            return _zz(v)
    return None


def _double(x):
    return _key(3, 1) + struct.pack("<d", float(x))


def _unzip(data):
    return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data


def outlines(tile):
    extent, out = 4096, []
    for f, _t, layer in _fields(_unzip(tile)):
        if f != 3:
            continue
        name, keys, values, feats, size = None, [], [], [], 4096
        for lf, _lt, lv in _fields(layer):
            if lf == 1:
                name = lv.decode("utf-8", "replace")
            elif lf == 2:
                feats.append(lv)
            elif lf == 3:
                keys.append(lv.decode("utf-8", "replace"))
            elif lf == 4:
                values.append(lv)
            elif lf == 5:
                size = lv
        if name != SOURCE_LAYER:
            continue
        extent = size
        for ft in feats:
            fid, kind, tags, geom = None, None, b"", b""
            for ff, _ft, fv in _fields(ft):
                if ff == 1:
                    fid = fv
                elif ff == 2:
                    tags = fv
                elif ff == 3:
                    kind = fv
                elif ff == 4:
                    geom = fv
            if kind != 3 or fid is None or not geom:
                continue
            t = _unpack(tags)
            props = {}
            for i in range(0, len(t) - 1, 2):
                if t[i] < len(keys) and t[i + 1] < len(values) and keys[t[i]] in ("height", "min_height"):
                    props[keys[t[i]]] = _number(values[t[i + 1]])
            out.append((fid, props.get("height"), props.get("min_height"), _unpack(geom)))
    return extent, out


def _paths(cmds):
    out, x, y, i = [], 0, 0, 0
    while i < len(cmds):
        cid, count = cmds[i] & 7, cmds[i] >> 3
        i += 1
        if cid == 7:
            out.append((7, []))
            continue
        pts = []
        for _ in range(count):
            x += _zz(cmds[i])
            y += _zz(cmds[i + 1])
            i += 2
            pts.append((x, y))
        out.append((cid, pts))
    return out


def _encode(paths):
    out, x, y = [], 0, 0
    for cid, pts in paths:
        out.append(cid & 7 | (len(pts) if cid != 7 else 1) << 3)
        for px, py in pts:
            out += (_zig(px - x), _zig(py - y))
            x, y = px, py
    return out


def _child(cmds, extent, qx, qy):
    paths = [(cid, [(px * 2 - qx * extent, py * 2 - qy * extent) for px, py in pts]) for cid, pts in _paths(cmds)]
    xs = [p[0] for _c, pts in paths for p in pts]
    ys = [p[1] for _c, pts in paths for p in pts]
    if not xs or max(xs) < -BUFFER or min(xs) > extent + BUFFER or max(ys) < -BUFFER or min(ys) > extent + BUFFER:
        return None
    return _encode(paths)


def _mint(source_id):
    return ((source_id * 0x9E3779B97F4A7C15) & ((1 << 64) - 1)) >> 11 & _MASK53 or 1


def layer_for(z, x, y, source):
    extent, items = source
    q = (x & 1, y & 1) if z > SOURCE_MAX else None
    keys = [b"height", b"min_height"]
    values, index = [], {}
    feats = []
    for fid, height, min_height, cmds in items:
        geom = _child(cmds, extent, *q) if q else cmds
        if not geom:
            continue
        tags = []
        for k, v in ((0, height), (1, min_height)):
            if v is None:
                continue
            v = round(float(v), 2)
            if v not in index:
                index[v] = len(values)
                values.append(v)
            tags += (k, index[v])
        feats.append(_uint(1, _mint(fid)) + (_bytes(2, _packed(tags)) if tags else b"")
                     + _uint(3, 3) + _bytes(4, _packed(geom)))
    body = (_uint(15, 2) + _bytes(1, LAYER.encode())
            + b"".join(_bytes(2, f) for f in feats)
            + b"".join(_bytes(3, k) for k in keys)
            + b"".join(_bytes(4, _double(v)) for v in values)
            + _uint(5, extent))
    return _bytes(3, body), len(feats)


def swap(tile, layer, gzipped):
    raw = _unzip(tile)
    kept = []
    for f, t, v in _fields(raw):
        if f == 3:
            name = next((lv for lf, _lt, lv in _fields(v) if lf == 1), b"")
            if name == LAYER.encode():
                continue
        kept.append(_bytes(f, v) if t == 2 else _key(f, t) + (_put_varint(v) if t == 0 else v))
    out = b"".join(kept) + layer
    return gzip.compress(out, mtime=0) if gzipped else out



def merge(tiles, gzipped, get_bytes):
    from pmtiles.reader import Reader
    from pmtiles.tile import tileid_to_zxy
    reader = Reader(get_bytes)
    try:
        meta = reader.metadata()
    except Exception as e:
        log.warning("worldbuildings: header failed: %s", e)
        raise NoFile("Overture's buildings did not answer; the streets are fetched without them.") from e
    if SOURCE_LAYER not in {str(v.get("id")) for v in (meta or {}).get("vector_layers") or [] if isinstance(v, dict)}:
        raise BuildingsError("Overture's buildings file no longer has the layer Atlas reads.")
    targets = sorted(t for t in tiles if tileid_to_zxy(t)[0] in ZOOMS)
    parents = sorted({_parent(*tileid_to_zxy(t)) for t in targets})

    def one(zxy):
        body = reader.get(*zxy)
        return zxy, (outlines(body) if body else (4096, []))
    try:
        with ThreadPoolExecutor(max_workers=THREADS) as pool:
            source = dict(pool.map(one, parents))
    except Exception as e:
        log.warning("worldbuildings: a tile read failed: %s", e)
        raise BuildingsError("Overture's buildings stopped answering part way; the streets are kept without them.") from e
    out, put = dict(tiles), 0
    for t in targets:
        z, x, y = tileid_to_zxy(t)
        layer, n = layer_for(z, x, y, source[_parent(z, x, y)])
        out[t] = swap(tiles[t], layer, gzipped)
        put += n
    return out, put


def _parent(z, x, y):
    while z > SOURCE_MAX:
        z, x, y = z - 1, x // 2, y // 2
    return z, x, y



def put_in(have, new, header, buildings, *, open_url, reader_for, max_bytes):
    try:
        tried = releases(open_url)
    except BuildingsError as e:
        return None, str(e), None
    except Exception as e:
        log.warning("worldbuildings: Overture's release list failed: %s", e)
        return None, "Overture's buildings were not put in; the streets are fetched without them.", None
    gz = getattr(header.get("tile_compression"), "value", header.get("tile_compression")) == 2
    say = ""
    for release in tried:
        whole = release != buildings
        todo = have if whole else {t: have[t] for t in new}
        if not todo:
            return None, "", None
        try:
            merged, houses = merge(todo, gz, reader_for(file_url(release)))
        except NoFile as e:
            log.warning("worldbuildings: Overture %s did not answer, trying the release before: %s", release, e)
            say = str(e)
            continue
        except BuildingsError as e:
            log.warning("worldbuildings: Overture's buildings were not put in: %s", e)
            return None, str(e), None
        except Exception as e:
            log.warning("worldbuildings: Overture's buildings were not put in: %s", e)
            return None, "Overture's buildings were not put in; the streets are fetched without them.", None
        out = {**have, **merged}
        if sum(len(b) for b in out.values()) > max_bytes:
            log.warning("worldbuildings: Overture %s would make the file too big; kept without", release)
            return None, ("Overture's buildings would make the street map's file too big; "
                          "the streets are fetched without them."), None
        return houses, "", (out, release)
    return None, say, None
