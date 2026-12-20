
import { under } from './premises-model.js';

const MAX_LAT = 85;

export function coordsOf(p) {
  const lat = typeof p?.lat === 'number' ? p.lat : NaN;
  const lon = typeof p?.lon === 'number' ? p.lon : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon };
}

export function worldSites(index, where, nodes, stateOf = () => null) {
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string');
  const out = [];
  for (const p of index.tops) {
    if (p.level !== 'site') continue;
    const at = coordsOf(p);
    if (!at) continue;
    const states = list.filter((n) => under(index, where.get(n.id), p.id)).map((n) => stateOf(n.id));
    out.push({
      id: p.id, name: p.name || p.id, address: typeof p.address === 'string' ? p.address : '',
      lat: at.lat, lon: at.lon, count: states.length,
      buildings: (index.children.get(p.id) || []).filter((c) => c.level === 'building').length,
      trouble: states.filter((s) => s === 'down' || s === 'degraded').length, unheard: states.filter((s) => s === 'unheard').length,
      worst: ['down', 'degraded'].find((s) => states.includes(s)) || '',
      kind: p.kind === 'datacenter' ? 'datacenter' : '',
      ...(typeof p.country === 'string' ? { country: p.country } : {}),
      ...(typeof p.state === 'string' ? { state: p.state } : {}),
    });
  }
  return out;
}

const EARTH_KM = 6371;
const RAD = Math.PI / 180;
const unit = (lat, lon) => {
  const la = lat * RAD, lo = lon * RAD;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
};
export function spreadKm(sites) {
  const list = (Array.isArray(sites) ? sites : []).filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon));
  let best = 0;
  for (let i = 0; i < list.length; i++) {
    const a = unit(list[i].lat, list[i].lon);
    for (let j = i + 1; j < list.length; j++) {
      const b = unit(list[j].lat, list[j].lon);
      const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      best = Math.max(best, Math.acos(dot) * EARTH_KM);
    }
  }
  return best;
}
export const GLOBE_MIN_KM = 500;
export const globeApplies = (sites) => spreadKm(sites) > GLOBE_MIN_KM;

export function greatArc(a, b, steps = 48) {
  const va = unit(a[1], a[0]), vb = unit(b[1], b[0]);
  const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
  const ang = Math.acos(dot);
  if (ang < 1e-9 || Math.PI - ang < 1e-9) return [a, b];
  const sin = Math.sin(ang);
  const out = [[a[0], a[1]]];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, ka = Math.sin((1 - t) * ang) / sin, kb = Math.sin(t * ang) / sin;
    const x = ka * va[0] + kb * vb[0], y = ka * va[1] + kb * vb[1], z = ka * va[2] + kb * vb[2];
    let lon = Math.atan2(y, x) / RAD;
    const prev = out[i - 1][0];
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    out.push([lon, Math.asin(Math.max(-1, Math.min(1, z))) / RAD]);
  }
  return out;
}

const CAP_EXACT = 40;
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : null; };
function smallestCap(vs) {
  const pts = [];
  for (const v of vs) if (!pts.some((q) => dot3(q, v) > 1 - 1e-15)) pts.push(v);
  if (!pts.length) return null;
  const holds = (c, cos) => pts.every((v) => dot3(c, v) >= cos - 1e-12);
  let best = null;
  const offer = (c) => {
    if (!c) return;
    const cos = Math.min(...pts.map((v) => dot3(c, v)));
    if (cos > 1e-9 && (!best || cos > best.cos) && holds(c, cos)) best = { c, cos };
  };
  if (pts.length === 1) return { c: pts[0], cos: 1 };
  if (pts.length > CAP_EXACT) {
    let c = norm3(pts.reduce((m, v) => [m[0] + v[0], m[1] + v[1], m[2] + v[2]], [0, 0, 0]));
    if (!c) return null;
    for (let k = 1; k <= 2000; k++) {
      let far = pts[0];
      for (const v of pts) if (dot3(c, v) < dot3(c, far)) far = v;
      const t = 1 / (k + 1);
      c = norm3([c[0] + (far[0] - c[0]) * t, c[1] + (far[1] - c[1]) * t, c[2] + (far[2] - c[2]) * t]) || c;
    }
    offer(c);
    return best;
  }
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j];
      offer(norm3([a[0] + b[0], a[1] + b[1], a[2] + b[2]]));
      for (let k = j + 1; k < pts.length; k++) {
        const q = pts[k];
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
        const n = norm3([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
        if (n) { offer(n); offer([-n[0], -n[1], -n[2]]); }
      }
    }
  }
  return best;
}

export function globeMargin(sites, center, zoom, vh) {
  const list = (Array.isArray(sites) ? sites : []).filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon));
  const [lon, lat] = center;
  const cam = 1.5 * vh, drawn = (512 * 2 ** zoom) / (2 * Math.PI * Math.cos(lat * RAD));
  const face = Math.acos(drawn / (drawn + cam)) / RAD;
  const c = unit(lat, lon);
  const farthest = list.reduce((m, s) => Math.max(m, Math.acos(Math.max(-1, Math.min(1, dot3(c, unit(s.lat, s.lon))))) / RAD), 0);
  return face - farthest;
}

export function globeView(sites, vw, vh) {
  const list = (Array.isArray(sites) ? sites : []).filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon));
  const want = (Math.min(vw, vh) * 0.82) / 2, cam = 1.5 * vh;
  const radius = (want * want) / cam + Math.sqrt((want ** 4) / (cam * cam) + want * want);
  const zoomAt = (lat) => {
    const zoom = Math.log2((radius * 2 * Math.PI * Math.cos(lat * RAD)) / 512);
    return Math.max(0.6, Math.min(3, Number.isFinite(zoom) ? zoom : 0.6));
  };
  const marginAt = (center, zoom) => globeMargin(list, center, zoom, vh);
  let center;
  const cap = list.length ? smallestCap(list.map((s) => unit(s.lat, s.lon))) : null;
  if (cap) {
    const lat = Math.asin(Math.max(-1, Math.min(1, cap.c[2]))) / RAD;
    center = [Math.atan2(cap.c[1], cap.c[0]) / RAD, lat];
    const held = [center[0], Math.max(-50, Math.min(50, lat))];
    const unfloored = Math.log2((radius * 2 * Math.PI * Math.cos(lat * RAD)) / 512) >= 0.6;
    if (held[1] !== lat && (!unfloored || marginAt(held, zoomAt(held[1])) >= 10)) center = held;
  } else {
    let x = 0, y = 0, z = 0;
    for (const s of list) { const v = unit(s.lat, s.lon); x += v[0]; y += v[1]; z += v[2]; }
    const n = list.length || 1;
    x /= n; y /= n; z /= n;
    if (!list.length) center = [0, 20];
    else if (Math.hypot(x, y, z) < 0.05) center = [list[0].lon, 20];
    else {
      const lat = Math.asin(z / Math.hypot(x, y, z)) / RAD;
      center = [Math.atan2(y, x) / RAD, Math.max(-50, Math.min(50, lat))];
    }
  }
  const zoom = zoomAt(center[1]);
  return { center, zoom, margin: marginAt(center, zoom) };
}


export const frameBoxOk = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite)
  && b[0] < b[2] && b[1] <= b[3] && b[0] >= -180 && b[2] <= 180 && b[1] >= -90 && b[3] <= 90;

export const FRAME_TOP_SLACK = 0.2;
export function frameWheeledToTop({ frame = '', site = '', own = false, falling = false, sphere = NaN, globe = NaN } = {}) {
  return Boolean(frame) && !site && own === true && falling === true
    && Number.isFinite(sphere) && Number.isFinite(globe) && sphere <= globe + FRAME_TOP_SLACK;
}

export function frameView(box, vw, vh, pad = {}, maxZoom = 7) {
  if (!frameBoxOk(box) || !(vw > 0) || !(vh > 0)) return null;
  const [w, s, e, n] = box;
  const { top = 0, right = 0, bottom = 0, left = 0 } = pad;
  const roomW = Math.max(40, vw - left - right), roomH = Math.max(40, vh - top - bottom);
  const want = { x: (left - right) / 2, y: (bottom - top) / 2 };
  const edge = [];
  const STEPS = 24;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    edge.push([w + (e - w) * t, s], [w + (e - w) * t, n], [w, s + (n - s) * t], [e, s + (n - s) * t]);
  }
  const cam = 1.5 * vh;
  let lon0 = (w + e) / 2, lat0 = (s + n) / 2, zoom = 3;
  const clampLat = (v) => Math.max(-80, Math.min(80, v));
  lat0 = clampLat(lat0);
  for (let round = 0; round < 20; round++) {
    const R = (512 * 2 ** zoom) / (2 * Math.PI * Math.cos(lat0 * RAD));
    const sl0 = Math.sin(lat0 * RAD), cl0 = Math.cos(lat0 * RAD);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [lon, lat] of edge) {
      const dl = (lon - lon0) * RAD, sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD);
      const cosc = sl0 * sl + cl0 * cl * Math.cos(dl);
      const k = cam / (cam + R * (1 - cosc));
      const x = R * cl * Math.sin(dl) * k, y = R * (cl0 * sl - sl0 * cl * Math.cos(dl)) * k;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const fit = Math.min(roomW / Math.max(1e-9, x1 - x0), roomH / Math.max(1e-9, y1 - y0));
    const mx = (x0 + x1) / 2 - want.x / fit, my = (y0 + y1) / 2 - want.y / fit;
    lon0 += (mx / (R * cl0)) / RAD;
    lat0 = clampLat(lat0 + (my / R) / RAD);
    zoom = Math.max(0, Math.min(maxZoom, zoom + Math.log2(fit)));
  }
  lon0 = ((lon0 + 540) % 360) - 180;
  return { center: [lon0, lat0], zoom };
}

export const SWAY_PERIOD_S = 90;
export function swayAmplitude(margin) {
  const a = Math.min(20, Math.max(0, margin - 6));
  return Number.isFinite(a) && a >= 2 ? a : 0;
}
export function swayLon(lon0, amplitude, t) {
  const lon = lon0 + amplitude * Math.sin((2 * Math.PI * t) / SWAY_PERIOD_S);
  return ((lon + 540) % 360) - 180;
}

const NAME_GAP = 23;
export function globeNames(points, vw, { right = vw, left = 0 } = {}) {
  const list = (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  const sides = new Map(labelSides(list).map((s) => [s.id, s.side]));
  const sideOf = (p) => {
    const w = p.w || 0;
    const overRight = Math.max(0, p.x + NAME_GAP + w - right), overLeft = Math.max(0, left - (p.x - NAME_GAP - w));
    const want = sides.get(p.id) === 'left' || overRight > 0 ? 'left' : 'right';
    if (want === 'left' && overLeft > 0) return overRight < overLeft ? 'right' : 'left';
    return want;
  };
  const order = [...list].sort((a, b) => (b.weight || 0) - (a.weight || 0) ||
    String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)));
  const placed = [], out = new Map();
  const hits = (a, q) => a.l < q.r && q.l < a.r && a.t < q.b && q.t < a.b;
  const rings = list.map((p) => ({ id: p.id, l: p.x - 11, r: p.x + 11, t: p.y - 11, b: p.y + 11 }));
  for (const p of order) {
    const side = sideOf(p);
    const w = p.w || 0, h = p.h || 0;
    const box = side === 'left'
      ? { l: p.x - NAME_GAP - w, r: p.x - NAME_GAP, t: p.y - h / 2, b: p.y + h / 2 }
      : { l: p.x + NAME_GAP, r: p.x + NAME_GAP + w, t: p.y - h / 2, b: p.y + h / 2 };
    const shown = !placed.some((q) => hits(box, q)) && !rings.some((q) => q.id !== p.id && hits(box, q));
    if (shown) placed.push(box);
    out.set(p.id, { id: p.id, side, shown });
  }
  return list.map((p) => out.get(p.id));
}

export function geoSpot(geo, lat, lon) {
  if (!geo || ![geo.west, geo.east, geo.north, geo.south].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  if (!(geo.west < geo.east) || !(geo.south < geo.north)) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lon < geo.west || lon > geo.east || lat < geo.south || lat > geo.north) return null;
  return { x: ((lon - geo.west) / (geo.east - geo.west)) * 100, y: ((geo.north - lat) / (geo.north - geo.south)) * 100 };
}


export const HOME_SITE = '~home';
const ZONE_SPOTS = {
  'America/New_York': [40.71, -74.01], 'America/Denver': [39.74, -104.99],
  'America/Phoenix': [33.45, -112.07], 'America/Los_Angeles': [34.05, -118.24], 'America/Anchorage': [61.22, -149.9],
  'Pacific/Honolulu': [21.31, -157.86], 'America/Toronto': [43.65, -79.38], 'America/Vancouver': [49.28, -123.12],
  'America/Mexico_City': [19.43, -99.13], 'America/Bogota': [4.71, -74.07], 'America/Lima': [-12.05, -77.04],
  'America/Sao_Paulo': [-23.55, -46.63], 'America/Argentina/Buenos_Aires': [-34.6, -58.38], 'America/Santiago': [-33.45, -70.67],
  'Europe/London': [51.51, -0.13], 'Europe/Dublin': [53.35, -6.26], 'Europe/Lisbon': [38.72, -9.14],
  'Europe/Madrid': [40.42, -3.7], 'Europe/Paris': [48.86, 2.35], 'Europe/Brussels': [50.85, 4.35],
  'Europe/Amsterdam': [52.37, 4.9], 'Europe/Berlin': [52.52, 13.4], 'Europe/Zurich': [47.38, 8.54],
  'Europe/Rome': [41.9, 12.5], 'Europe/Vienna': [48.21, 16.37], 'Europe/Prague': [50.08, 14.44],
  'Europe/Warsaw': [52.23, 21.01], 'Europe/Stockholm': [59.33, 18.07], 'Europe/Oslo': [59.91, 10.75],
  'Europe/Copenhagen': [55.68, 12.57], 'Europe/Helsinki': [60.17, 24.94], 'Europe/Athens': [37.98, 23.73],
  'Europe/Istanbul': [41.01, 28.98], 'Europe/Kyiv': [50.45, 30.52], 'Europe/Moscow': [55.76, 37.62],
  'Atlantic/Reykjavik': [64.15, -21.94], 'Africa/Cairo': [30.04, 31.24], 'Africa/Lagos': [6.52, 3.38],
  'Africa/Nairobi': [-1.29, 36.82], 'Africa/Johannesburg': [-26.2, 28.05], 'Asia/Dubai': [25.2, 55.27],
  'Asia/Karachi': [24.86, 67.0], 'Asia/Kolkata': [19.08, 72.88], 'Asia/Dhaka': [23.81, 90.41],
  'Asia/Bangkok': [13.76, 100.5], 'Asia/Singapore': [1.35, 103.82], 'Asia/Jakarta': [-6.21, 106.85],
  'Asia/Hong_Kong': [22.32, 114.17], 'Asia/Shanghai': [31.23, 121.47], 'Asia/Manila': [14.6, 120.98],
  'Asia/Seoul': [37.57, 126.98], 'Asia/Tokyo': [35.68, 139.69], 'Australia/Perth': [-31.95, 115.86],
  'Australia/Adelaide': [-34.93, 138.6], 'Australia/Brisbane': [-27.47, 153.03], 'Australia/Sydney': [-33.87, 151.21],
  'Australia/Melbourne': [-37.81, 144.96], 'Pacific/Auckland': [-36.85, 174.76],
};
const ANY_SPOTS = [[51.51, -0.13], [40.71, -74.01], [35.68, 139.69], [-33.87, 151.21], [48.86, 2.35], [-23.55, -46.63],
  [1.35, 103.82], [52.52, 13.4], [-26.2, 28.05], [19.43, -99.13], [59.33, 18.07]];

export function homeSpot(title = '', zone = '') {
  const known = ZONE_SPOTS[zone];
  if (known) return { lat: known[0], lon: known[1] };
  let h = 0;
  for (const ch of String(title)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const [lat, lon] = ANY_SPOTS[h % ANY_SPOTS.length];
  return { lat, lon };
}

export function impliedSite(data, zone = '', stateOf = () => null) {
  const nodes = (Array.isArray(data?.nodes) ? data.nodes : []).filter((n) => n && typeof n.id === 'string');
  if (!nodes.length) return null;
  const placed = (Array.isArray(data?.premises) ? data.premises : [])
    .some((p) => p && p.level === 'site' && !p.parent && coordsOf(p));
  if (placed) return null;
  const title = String(data?.meta?.title || '').trim();
  const name = (title.endsWith(' Atlas') ? title.slice(0, -6) : title).trim() || 'This map';
  const states = nodes.map((n) => stateOf(n.id));
  return {
    id: HOME_SITE, implied: true, name, address: '', ...homeSpot(title, zone), count: nodes.length, buildings: 0,
    trouble: states.filter((s) => s === 'down' || s === 'degraded').length, unheard: states.filter((s) => s === 'unheard').length,
    worst: ['down', 'degraded'].find((s) => states.includes(s)) || '',
  };
}

export function siteLinks(index, where, routes, sites) {
  const ids = sites.map((s) => s.id);
  const siteOf = (node) => {
    const at = where.get(node);
    return at ? ids.find((id) => under(index, at, id)) || '' : '';
  };
  const pairs = new Map();
  for (const r of Array.isArray(routes) ? routes : []) {
    if (!r || typeof r.from !== 'string' || typeof r.to !== 'string') continue;
    const a = siteOf(r.from), b = siteOf(r.to);
    if (!a || !b || a === b) continue;
    const key = [a, b].sort().join('\u0000');
    pairs.set(key, (pairs.get(key) || 0) + 1);
  }
  return [...pairs].map(([key, count]) => { const [a, b] = key.split('\u0000'); return { a, b, count }; });
}

export function sitesWithout(index) {
  return index.tops.filter((p) => p.level === 'site' && !coordsOf(p)).length;
}

export const GROUNDS = ['world', 'picture'];
export function groundOf(data) {
  const said = data?.meta?.ground;
  return GROUNDS.includes(said) ? said : 'world';
}

export const GROUND_KEY = 'atlas.ground';
export function groundSeen(data, store) {
  let choice = null;
  try { choice = (store === undefined ? globalThis.localStorage : store)?.getItem(GROUND_KEY); } catch {   }
  return GROUNDS.includes(choice) ? choice : groundOf(data);
}
export const GROUND_COOKIE = 'atlas_ground';
export function groundCookie(store, { path = '/', secure = false } = {}) {
  let choice = null;
  try { choice = (store === undefined ? globalThis.localStorage : store)?.getItem(GROUND_KEY); } catch {   }
  const folder = path.slice(0, path.lastIndexOf('/') + 1) || '/';
  const tail = `; path=${folder}; SameSite=Lax${secure ? '; Secure' : ''}`;
  return GROUNDS.includes(choice) ? `${GROUND_COOKIE}=${choice}; max-age=31536000${tail}`
    : `${GROUND_COOKIE}=; max-age=0${tail}`;
}

export function worldApplies(sites, ground = 'world') {
  return ground !== 'picture';
}

export function mercator(lat, lon) {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return {
    x: (lon + 180) / 360,
    y: (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2,
  };
}

const lonOf = (x) => x * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

export function graticuleStep(span) {
  const steps = [90, 45, 30, 15, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001];
  return steps.find((s) => span / s >= 3) ?? steps[steps.length - 1];
}

export function fitSites(sites, vw, vh, box = { left: 0, top: 0, right: vw, bottom: vh }) {
  if (!(vw > 0) || !(vh > 0)) return { scale: 0, points: [], lines: [], bounds: null };
  const frame = sites.length ? sites : [{ lat: 68, lon: -150 }, { lat: -50, lon: 160 }];
  const m = frame.map((s) => ({ s, ...mercator(s.lat, s.lon) }));
  const minX = Math.min(...m.map((p) => p.x)), maxX = Math.max(...m.map((p) => p.x));
  const minY = Math.min(...m.map((p) => p.y)), maxY = Math.max(...m.map((p) => p.y));
  const w = Math.max(1, box.right - box.left), h = Math.max(1, box.bottom - box.top);
  const MAX_SCALE = w / 1e-5;
  const scale = Math.min(w / Math.max(maxX - minX, 1e-12), h / Math.max(maxY - minY, 1e-12), MAX_SCALE);
  const ox = box.left + w / 2 - ((minX + maxX) / 2) * scale;
  const oy = box.top + h / 2 - ((minY + maxY) / 2) * scale;
  const points = sites.length ? m.map((p) => ({ id: p.s.id, x: p.x * scale + ox, y: p.y * scale + oy })) : [];
  const west = lonOf((0 - ox) / scale), east = lonOf((vw - ox) / scale);
  const north = latOf(Math.max(0, (0 - oy) / scale)), south = latOf(Math.min(1, (vh - oy) / scale));
  const step = graticuleStep(Math.max(east - west, 1e-9));
  const lines = [];
  const first = (v) => Math.ceil(v / step) * step;
  for (let lon = first(Math.max(-180, west)), n = 0; lon <= Math.min(180, east) && n < 40; lon += step, n++) {
    lines.push({ axis: 'lon', deg: Math.round(lon * 1e6) / 1e6, at: mercator(0, lon).x * scale + ox });
  }
  for (let lat = first(Math.max(-MAX_LAT, south)), n = 0; lat <= Math.min(MAX_LAT, north) && n < 40; lat += step, n++) {
    lines.push({ axis: 'lat', deg: Math.round(lat * 1e6) / 1e6, at: mercator(lat, 0).y * scale + oy });
  }
  return { scale, points, lines, bounds: { west, east, north, south } };
}

export function labelSides(points, near = 150, line = 26) {
  return points.map((p) => {
    const crowded = points.some((q) => q !== p && q.x > p.x && q.x - p.x < near && Math.abs(q.y - p.y) < line);
    return { id: p.id, side: crowded ? 'left' : 'right' };
  });
}

export function degreeLabel(axis, deg) {
  const v = Math.abs(deg);
  const text = String(Math.round(v * 1000) / 1000);
  if (axis === 'lat') return `${text}°${deg > 0 ? 'N' : deg < 0 ? 'S' : ''}`;
  return `${text}°${deg > 0 ? 'E' : deg < 0 ? 'W' : ''}`;
}

export function blockHeight(index, buildingId, storey = 3.5) {
  const floors = (index.children.get(buildingId) || [])
    .filter((p) => p.level === 'floor' && !(Number.isFinite(p.order) && p.order < 0));
  return Math.max(1, floors.length) * storey;
}


export const M_PER_DEG = 111320;
export const mPerDegLon = (lat) => M_PER_DEG * Math.cos((lat * Math.PI) / 180) || 1;

export function reachRing(at, m) {
  const mLon = mPerDegLon(at[1]);
  return Array.from({ length: 49 }, (_, i) => {
    const t = (i / 48) * 2 * Math.PI;
    return [at[0] + (m * Math.cos(t)) / mLon, at[1] + (m * Math.sin(t)) / M_PER_DEG];
  });
}

const real = (v) => typeof v === 'number' && Number.isFinite(v);

export function footprintOf(p) {
  if (!p || !real(p.foot_lat) || !real(p.foot_lon) || !real(p.foot_w) || !real(p.foot_d)) return null;
  if (p.foot_w <= 0 || p.foot_d <= 0 || Math.abs(p.foot_lat) > 90 || Math.abs(p.foot_lon) > 180) return null;
  return { lat: p.foot_lat, lon: p.foot_lon, w: p.foot_w, d: p.foot_d, turn: real(p.foot_turn) ? p.foot_turn : 0 };
}

export function footprintRing(f) {
  const mLon = mPerDegLon(f.lat);
  const t = ((f.turn || 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const at = (x, y) => [f.lon + (x * c + y * s) / mLon, f.lat + (-x * s + y * c) / M_PER_DEG];
  const hw = f.w / 2, hd = f.d / 2;
  const ring = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
  return [...ring, ring[0]];
}

export function spotsInBox(ring, n) {
  if (!Array.isArray(ring) || ring.length < 4 || !(n > 0)) return [];
  const c = ring.slice(0, 4);
  const lat = (c[0][1] + c[2][1]) / 2;
  const mLon = mPerDegLon(lat);
  const k = c.map((p, i) => [p[1] * M_PER_DEG - p[0] * mLon, i]).sort((x, y) => y[0] - x[0])[0][1];
  const a = c[k], p1 = c[(k + 1) % 4], p3 = c[(k + 3) % 4];
  const [b, d] = p1[0] - a[0] >= p3[0] - a[0] ? [p1, p3] : [p3, p1];
  const len = (p, q) => Math.hypot((q[0] - p[0]) * mLon, (q[1] - p[1]) * M_PER_DEG);
  const across = len(a, b) || 1, down = len(a, d) || 1;
  let cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * across) / down))));
  const rows = Math.ceil(n / cols);
  cols = Math.ceil(n / rows);
  const spots = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), col = i % cols;
    const inRow = Math.min(cols, n - r * cols);
    const u = (col + 0.5) / inRow, v = (r + 0.5) / rows;
    spots.push([a[0] + u * (b[0] - a[0]) + v * (d[0] - a[0]), a[1] + u * (b[1] - a[1]) + v * (d[1] - a[1])]);
  }
  return spots;
}

export function boxFromCorners(a, b) {
  const lat = (a[1] + b[1]) / 2, lon = (a[0] + b[0]) / 2;
  const mLon = mPerDegLon(lat);
  return { lat, lon, w: Math.abs(a[0] - b[0]) * mLon, d: Math.abs(a[1] - b[1]) * M_PER_DEG, turn: 0 };
}

export function footprintFields(f) {
  const to = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
  return { foot_lat: to(f.lat, 6), foot_lon: to(f.lon, 6), foot_w: to(f.w, 1), foot_d: to(f.d, 1), foot_turn: to(f.turn || 0, 0) };
}

export function siteBlocks(index, site, { w = 34, d = 22, gap = 14, storey = 3.5 } = {}) {
  const kids = (index.children.get(site.id) || []).filter((p) => p.level === 'building');
  const list = kids.length ? kids : [{ id: site.id, name: site.name, self: true }];
  const mLon = mPerDegLon(site.lat);
  const total = list.length * w + (list.length - 1) * gap;
  const atAddress = list.find((b) => b.self || !footprintOf(b));
  return list.map((b, i) => {
    const x0 = -total / 2 + i * (w + gap), x1 = x0 + w;
    const at = (x, y) => [site.lon + x / mLon, site.lat + y / M_PER_DEG];
    const foot = b.self ? null : footprintOf(b);
    const pick = foot ? { pick: [foot.lon, foot.lat], near: 0 }
      : b === atAddress ? { pick: [site.lon, site.lat], near: PICK_NEAR } : {};
    return {
      type: 'Feature',
      properties: { id: b.id, site: site.id, name: b.name || b.id,
        height: b.self ? storey : blockHeight(index, b.id, storey), ...pick },
      geometry: { type: 'Polygon', coordinates: [foot
        ? footprintRing(foot)
        : [at(x0, -d / 2), at(x1, -d / 2), at(x1, d / 2), at(x0, d / 2), at(x0, -d / 2)]] },
    };
  });
}

export const PICK_NEAR = 60;

export const inRing = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const inPolys = (p, polys) => polys.some((ring) => inRing(p, ring));

function edgeMetres(p, ring) {
  const mLon = mPerDegLon(p[1]);
  const xy = (q) => [(q[0] - p[0]) * mLon, (q[1] - p[1]) * M_PER_DEG];
  let best = Infinity;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = xy(ring[i]), [bx, by] = xy(ring[i + 1]);
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export function pickBuilding(pieces, point, near = 0, taken = new Set()) {
  if (!Array.isArray(point) || !Array.isArray(pieces)) return null;
  const free = pieces.filter((b) => b && b.id != null && !taken.has(b.id) && Array.isArray(b.polys));
  const over = free.find((b) => inPolys(point, b.polys));
  if (over) return over.id;
  if (!(near > 0)) return null;
  let best = null, dist = near;
  for (const b of free) {
    for (const ring of b.polys) {
      const m = edgeMetres(point, ring);
      if (m <= dist) { dist = m; best = b.id; }
    }
  }
  return best;
}

export function kinOf(pieces, shape) {
  if (!shape || !Array.isArray(pieces)) return [];
  const mid = (b) => {
    const pts = b.polys.flat();
    return [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
  };
  const others = pieces.filter((b) => b && b.id != null && b.id !== shape.id && Array.isArray(b.polys) && b.polys.length);
  const kin = new Set();
  const outlines = [shape.polys];
  for (const b of others) {
    if (inPolys(shape.head, b.polys)) { kin.add(b.id); outlines.push(b.polys); }
    else if (inPolys(mid(b), shape.polys)) kin.add(b.id);
  }
  for (const b of others) if (!kin.has(b.id) && outlines.slice(1).some((polys) => inPolys(mid(b), polys))) kin.add(b.id);
  return [...kin].sort((a, z) => a - z);
}

export function shapeOf(pieces, id) {
  const mine = (pieces || []).filter((b) => b && b.id === id);
  const polys = mine.flatMap((b) => b.polys || []).filter((r) => Array.isArray(r) && r.length >= 4);
  if (!polys.length) return null;
  const pts = polys.flat();
  const w = Math.min(...pts.map((q) => q[0])), e = Math.max(...pts.map((q) => q[0]));
  const s = Math.min(...pts.map((q) => q[1])), n = Math.max(...pts.map((q) => q[1]));
  const ring = [[w, s], [e, s], [e, n], [w, n], [w, s]];
  const mid = [(w + e) / 2, (s + n) / 2];
  const head = inPolys(mid, polys) ? mid
    : gridIn(ring, polys, 9).sort((a, b) => Math.hypot(a[0] - mid[0], a[1] - mid[1]) - Math.hypot(b[0] - mid[0], b[1] - mid[1]))[0] || mid;
  const height = mine.map((b) => b.height).find((h) => real(h) && h > 0);
  return { id, polys, ring, head, ...(height ? { height } : {}) };
}

function gridIn(ring, polys, k) {
  const [w, s] = ring[0], [e, n] = ring[2];
  const out = [];
  for (let r = 0; r < k; r++) {
    for (let c = 0; c < k; c++) {
      const p = [w + ((c + 0.5) / k) * (e - w), n - ((r + 0.5) / k) * (n - s)];
      if (inPolys(p, polys)) out.push(p);
    }
  }
  return out;
}

export function spotsInShape(shape, n) {
  if (!shape || !(n > 0)) return [];
  const plain = spotsInBox(shape.ring, n);
  if (plain.every((p) => inPolys(p, shape.polys))) return plain;
  for (let k = Math.ceil(Math.sqrt(n)); k <= 24; k++) {
    const on = gridIn(shape.ring, shape.polys, k);
    if (on.length >= n) {
      return Array.from({ length: n }, (_, i) => on[Math.floor(((i + 0.5) * on.length) / n)]);
    }
  }
  return plain;
}

export function realBlocks(blocks, found) {
  if (!found || !found.size) return blocks;
  return blocks.map((f) => {
    const shape = found.get(f.properties.id);
    if (!shape) return f;
    return { ...f, shape, far: f.geometry,
      properties: { ...f.properties, real: shape.id, head: shape.head, ...(shape.height ? { height: shape.height } : {}) },
      geometry: { type: 'Polygon', coordinates: [shape.ring] } };
  });
}

export const OWN_FAR_ZOOM = 13;
export function blockUnsure(f, { tiles = false, sought = null, far = null } = {}) {
  const p = f?.properties || {};
  return Boolean(tiles) && Boolean(p.pick) && p.real == null && !sought?.has(p.site) && !far?.has(p.site);
}
export function ownFilters(farZoom = OWN_FAR_ZOOM) {
  const sure = ['all', ['!', ['has', 'real']], ['!', ['has', 'unsure']]];
  return {
    box: ['any', sure, ['<', ['zoom'], farZoom]],
    cap: sure,
  };
}

export const BLOCK_MAX_M = 600;

export function findBuildings(pieces, blocks) {
  const one = (shape) => {
    if (!shape) return null;
    const [w, s] = shape.ring[0], [e, n] = shape.ring[2];
    const wide = (e - w) * M_PER_DEG * Math.cos((n * Math.PI) / 180), tall = (n - s) * M_PER_DEG;
    return wide <= BLOCK_MAX_M && tall <= BLOCK_MAX_M ? shape : null;
  };
  const taken = new Set();
  const hits = [];
  for (const f of blocks || []) {
    if (!f.properties?.pick) continue;
    const id = pickBuilding(pieces, f.properties.pick, f.properties.near || 0, taken);
    const shape = id != null ? one(shapeOf(pieces, id)) : null;
    if (shape) {
      taken.add(id);
      const kin = kinOf(pieces, shape).filter((k) => !taken.has(k));
      if (kin.length) shape.kin = kin;
      for (const k of kin) taken.add(k);
    }
    hits.push({ id: f.properties.id, key: JSON.stringify(f.properties.pick), shape });
  }
  return hits;
}

export function tilesOver([[w, s], [e, n]], z) {
  const k = 2 ** z;
  const col = (lon) => Math.min(k - 1, Math.max(0, Math.floor(((lon + 180) / 360) * k)));
  const row = (lat) => {
    const r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
    return Math.min(k - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * k)));
  };
  const out = new Set();
  for (let x = col(w); x <= col(e); x++) for (let y = row(n); y <= row(s); y++) out.add(`${x}/${y}`);
  return out;
}

export function tilesNeeded(blocks, hits, z) {
  const out = new Set();
  const add = (set) => { for (const t of set) out.add(t); };
  for (const f of blocks || []) {
    const p = f.properties?.pick;
    if (!Array.isArray(p)) continue;
    const m = f.properties.near || 0;
    const dLat = m / M_PER_DEG, dLon = m / mPerDegLon(p[1]);
    add(tilesOver([[p[0] - dLon, p[1] - dLat], [p[0] + dLon, p[1] + dLat]], z));
  }
  for (const h of hits || []) if (h.shape) add(tilesOver([h.shape.ring[0], h.shape.ring[2]], z));
  return out;
}

export function blockHead(f) {
  if (Array.isArray(f.properties?.head)) return f.properties.head;
  const r = f.geometry.coordinates[0];
  return [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2];
}

export function siteBounds(sites) {
  if (!sites.length) return null;
  const lons = sites.map((s) => s.lon), lats = sites.map((s) => s.lat);
  const pad = 0.002;
  return [[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]];
}


export const SITE_VIEW = Object.freeze({ zoom: 17.2, pitch: 58, bearing: -24 });

const CORE_TIER = { router: 0, firewall: 0, switch: 1, server: 2, storage: 2 };
const CORE_MAX = 12;
const OUT_KINDS = new Set(['wan', 'edge']);

const GUESS_WORDS = [
  [/\bfirewall\b/, 'firewall'], [/\b(router|gateway)\b/, 'router'], [/\bswitch\b/, 'switch'],
  [/\b(nas|san|storage)\b/, 'storage'],
];
export function deviceGuess(n) {
  if (!n || n.device || n.kind === 'vm') return '';
  const words = String(n.role || '').toLowerCase();
  for (const [re, device] of GUESS_WORDS) if (re.test(words)) return device;
  return n.kind === 'physical' ? 'server' : '';
}

export function siteCore(index, where, nodes, routes, siteId, sites = [], also = null) {
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string');
  const byId = new Map(list.map((n) => [n.id, n]));
  const inSite = (id) => under(index, where.get(id), siteId);
  const tierOf = (n) => {
    if (n.device in CORE_TIER) return CORE_TIER[n.device];
    if (n.headline === true) return 1;
    const guess = deviceGuess(n);
    return guess in CORE_TIER ? CORE_TIER[guess] : -1;
  };
  const asItem = (n, tier) => {
    const guess = n.device in CORE_TIER || n.headline === true ? '' : deviceGuess(n);
    return { id: n.id, name: n.name || n.id, device: n.device || '', role: n.role || '', tier, ...(guess ? { guess } : {}) };
  };
  const core = list.filter((n) => inSite(n.id) && tierOf(n) >= 0)
    .map((n) => asItem(n, tierOf(n)))
    .sort((a, b) => a.tier - b.tier || Boolean(a.guess) - Boolean(b.guess) || a.name.localeCompare(b.name))
    .slice(0, CORE_MAX);
  const had = new Set(core.map((n) => n.id));
  const extra = also && also.size
    ? list.filter((n) => inSite(n.id) && also.has(n.device) && !had.has(n.id))
      .map((n) => ({ ...asItem(n, 3), asked: true }))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, CORE_MAX)
    : [];
  const items = [...core, ...extra];
  const shown = new Set(items.map((n) => n.id));
  const gate = items.find((n) => n.tier === 0)?.id || items[0]?.id || '';
  const otherSite = (id) => sites.find((s) => s.id !== siteId && under(index, where.get(id), s.id)) || null;
  const inner = [], wan = [], seen = new Set();
  for (const r of Array.isArray(routes) ? routes : []) {
    if (!r || typeof r.from !== 'string' || typeof r.to !== 'string' || r.kind === 'telemetry') continue;
    const aIn = inSite(r.from), bIn = inSite(r.to);
    if (aIn && bIn) {
      if (!shown.has(r.from) || !shown.has(r.to)) continue;
      const key = [r.from, r.to].sort().join('\u0000');
      if (!seen.has(key)) { seen.add(key); inner.push([r.from, r.to]); }
      continue;
    }
    if (aIn === bIn) continue;
    const here = aIn ? r.from : r.to, there = aIn ? r.to : r.from;
    const from = shown.has(here) ? here : gate;
    if (!from) continue;
    const site = otherSite(there);
    if (!site && !OUT_KINDS.has(r.kind)) continue;
    const to = site ? site.id : `~${there}`;
    const key = `${from}\u0000${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    wan.push(site ? { from, to: there, site: site.id, name: site.name, kind: r.kind || '' }
      : { from, to: there, site: '', name: byId.get(there)?.name || there, kind: r.kind || '' });
  }
  return { items, inner, wan };
}

const NOT_FROM_ABOVE = new Set(['laptop', 'desktop', 'phone']);
const notAMachine = (n) => n.kind === 'vm' || (n.kind === 'network' && !n.device);
const fromAbove = (n) => !notAMachine(n) && !NOT_FROM_ABOVE.has(n.device)
  && !(!n.device && typeof n.origin === 'string' && n.origin.startsWith('unifi:client/'));
export function buildingItems(index, where, nodes, routes, buildingId, core = []) {
  const tier = new Map((core || []).map((n) => [n.id, n.tier]));
  const items = (Array.isArray(nodes) ? nodes : [])
    .filter((n) => n && typeof n.id === 'string' && (fromAbove(n) || (tier.has(n.id) && !notAMachine(n)))
      && under(index, where.get(n.id), buildingId))
    .map((n) => ({ id: n.id, name: n.name || n.id, device: n.device || '', role: n.role || '', tier: tier.has(n.id) ? tier.get(n.id) : 3 }))
    .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const held = new Set(items.map((n) => n.id));
  const inner = [], seen = new Set();
  for (const r of Array.isArray(routes) ? routes : []) {
    if (!r || r.kind === 'telemetry' || !held.has(r.from) || !held.has(r.to) || r.from === r.to) continue;
    const key = [r.from, r.to].sort().join('\u0000');
    if (!seen.has(key)) { seen.add(key); inner.push([r.from, r.to]); }
  }
  return { items, inner };
}

export function coreLayout(site, items, view = SITE_VIEW) {
  const mpp = (156543.03392 * Math.cos((site.lat * Math.PI) / 180)) / 2 ** view.zoom;
  const b = (view.bearing * Math.PI) / 180;
  const mLon = M_PER_DEG * Math.cos((site.lat * Math.PI) / 180) || 1;
  const spot = (right, fwd) => {
    const east = (right * Math.cos(b) + fwd * Math.sin(b)) * mpp;
    const north = (-right * Math.sin(b) + fwd * Math.cos(b)) * mpp;
    return [site.lon + east / mLon, site.lat + north / M_PER_DEG];
  };
  const ROW = 190, FIRST = 150, GAP = 200;
  const rows = [0, 1, 2].map((t) => items.filter((n) => n.tier === t));
  const used = rows.filter((r) => r.length);
  const at = {};
  used.forEach((row, ri) => {
    row.forEach((n, i) => { at[n.id] = spot((i - (row.length - 1) / 2) * GAP, -(FIRST + ri * ROW)); });
  });
  const deep = used.length ? FIRST + (used.length - 1) * ROW : 0;
  return { at, focus: spot(0, -deep / 2 - 40), mpp, spot };
}

export function wanLine(from, to, layout, len = 320) {
  if (!to) {
    const o = layout.spot(0, 0), r = layout.spot(1, 0);
    const side = (from[0] - o[0]) * (r[0] - o[0]) + (from[1] - o[1]) * (r[1] - o[1]) < -1e-12 ? -1 : 1;
    const v = [layout.spot(150 * side, 45)[0] - o[0], layout.spot(150 * side, 45)[1] - o[1]];
    const k = len / 320;
    const end = [from[0] + v[0] * k, from[1] + v[1] * k];
    const far = [from[0] + v[0] * 2.6, from[1] + v[1] * 2.6];
    return { line: [from, far], at: end };
  }
  const lat0 = from[1];
  const mLon = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180) || 1;
  const dx = (to[0] - from[0]) * mLon, dy = (to[1] - from[1]) * M_PER_DEG;
  const dist = Math.hypot(dx, dy) || 1;
  const want = Math.min(len * layout.mpp, dist / 2);
  return { line: [from, to], at: [from[0] + (dx / dist) * want / mLon, from[1] + (dy / dist) * want / M_PER_DEG] };
}


export function coreGroups(index, where, items, siteId) {
  const buildings = (index?.children.get(siteId) || []).filter((p) => p.level === 'building');
  const list = Array.isArray(items) ? items : [];
  if (buildings.length < 2) return { groups: null, loose: list.slice() };
  const groups = buildings.map((b) => ({ id: b.id, name: b.name || b.id, items: [] }));
  const loose = [];
  for (const n of list) {
    const g = groups.find((x) => under(index, where.get(n.id), x.id));
    (g ? g.items : loose).push(n);
  }
  return { groups, loose };
}

const PX = 2;
const RING_GAP = 85, RING_MIN = 112, SVC_R = 82, SVC_GAP = 76, SVC_RISE = 52, HEAD_GAP = 75, FIRST = 150;
const OPEN_ZOOM = 0.8;
const LONE_ZOOM = 0.6, RING_LONE = 86;
const DEEP = 1.7;

export function treeLayout(site, split, { open = new Set(), item = '', services = [], heads = {}, tight = 1 } = {}, view = SITE_VIEW) {
  const near = Boolean(split?.groups && split.groups.some((g) => open.has(g.id) && g.items.length));
  const lone = !split?.groups && Boolean(split?.loose?.length);
  const zoom = view.zoom + (near ? OPEN_ZOOM : lone ? LONE_ZOOM : 0);
  const { mpp, spot } = coreLayout(site, [], { ...view, zoom });
  const b = (view.bearing * Math.PI) / 180;
  const mLon = M_PER_DEG * Math.cos((site.lat * Math.PI) / 180) || 1;
  const local = (ll) => {
    const east = (ll[0] - site.lon) * mLon, north = (ll[1] - site.lat) * M_PER_DEG;
    return [(east * Math.cos(b) - north * Math.sin(b)) / mpp, (east * Math.sin(b) + north * Math.cos(b)) / mpp];
  };
  const nodes = [], stems = [], at = { site: spot(0, 0) }, xy = { site: [0, 0] };
  const put = (cell, x, fwd, stem = true) => {
    at[cell.key] = spot(x, fwd);
    xy[cell.key] = [x, fwd];
    nodes.push({ key: cell.key, kind: cell.kind, id: cell.id, name: cell.name, parent: stem ? cell.parent : '' });
    if (stem && cell.parent) stems.push([cell.parent, cell.key]);
  };
  const ring = (list, key) => {
    const [cx, cf] = xy[key];
    const things = [0, 1, 2].flatMap((t) => list.filter((n) => n.tier === t)).concat(list.filter((n) => ![0, 1, 2].includes(n.tier)));
    const r = Math.max(lone ? RING_LONE : RING_MIN, (things.length * RING_GAP) / (2 * Math.PI)) * tight;
    const slot = (t, k = 1) => [cx + r * k * Math.sin(t), cf + r * k * DEEP * Math.cos(t) * (Math.cos(t) > 0 ? 1.25 : 1)];
    const others = Object.keys(xy).filter((k) => k.startsWith('b:') && k !== key).map((k) => xy[k]);
    const clash = (p) => others.filter((q) => Math.abs(p[0] - q[0]) * PX < 170 && Math.abs(p[1] - q[1]) * PX / DEEP < 100).length;
    let turn = 0, wide = 1, worst = Infinity;
    search: for (const k of [1, 1.3, 1.6, 2]) {
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9, 10, -10, 11, -11, 12]) {
        const o = (step * Math.PI) / 12;
        const n = things.reduce((sum, _, i) => sum + clash(slot((i / things.length) * 2 * Math.PI + o, k)), 0);
        if (n < worst) { worst = n; turn = o; wide = k; }
        if (!n) break search;
      }
    }
    things.forEach((n, i) => {
      const [x, f] = slot((i / things.length) * 2 * Math.PI + turn, wide);
      put({ key: `n:${n.id}`, id: n.id, name: n.name, kind: 'item', parent: key }, x, f);
    });
    const host = things.find((n) => n.id === item);
    if (!host || !services.length) return;
    const [hx, hf] = xy[`n:${host.id}`];
    const away = Math.atan2(hx - cx, (hf - cf) / DEEP);
    const SPAN = (2 * Math.PI) / 3;
    let i = 0, far = SVC_R * tight;
    while (i < services.length) {
      const take = services.slice(i, i + Math.floor((SPAN * far) / SVC_GAP) + 1);
      const step = take.length > 1 ? SPAN / (take.length - 1) : 0;
      take.forEach((sv, j) => {
        const t = away + (j - (take.length - 1) / 2) * step;
        put({ key: `s:${i + j}`, id: sv.key, name: sv.name, kind: 'service', parent: `n:${host.id}` },
          hx + far * Math.sin(t), hf + far * DEEP * Math.cos(t) * (Math.cos(t) > 0 ? 1.5 : 1));
      });
      i += take.length;
      far += SVC_RISE;
    }
  };
  if (!split?.groups) {
    const own = Object.values(heads).filter((h) => Array.isArray(h));
    if (lone && own.length === 1) { xy.site = local(own[0]); at.site = spot(xy.site[0], xy.site[1]); }
    ring(split?.loose || [], 'site');
  } else {
    const cells = split.groups.map((g) => ({ g, box: Array.isArray(heads[g.id]) ? local(heads[g.id]) : null }));
    const free = cells.filter((c) => !c.box);
    free.forEach((c, i) => { c.at = [(i - (free.length - 1) / 2) * HEAD_GAP, -FIRST]; });
    const boxed = cells.filter((c) => c.box).sort((p, q) => p.box[0] - q.box[0]);
    const got = [];
    boxed.forEach((c, i) => got.push(i ? Math.max(c.box[0], got[i - 1] + HEAD_GAP) : c.box[0]));
    const drift = got.length ? (got.reduce((a, v) => a + v, 0) - boxed.reduce((a, c) => a + c.box[0], 0)) / got.length : 0;
    boxed.forEach((c, i) => { c.at = [got[i] - drift, c.box[1]]; });
    for (const c of cells) {
      put({ key: `b:${c.g.id}`, id: c.g.id, name: c.g.name, kind: 'building', parent: 'site' }, c.at[0], c.at[1], !c.box);
    }
    if (split.loose.length) ring(split.loose, 'site');
    for (const c of cells) if (open.has(c.g.id)) ring(c.g.items, `b:${c.g.id}`);
  }
  return framed({ nodes, at, stems, mpp, spot, local, zoom }, Object.values(xy));
}

function framed(lay, pts) {
  const xs = pts.map((p) => p[0]), fs = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minF = Math.min(...fs), maxF = Math.max(...fs);
  const mid = [(minX + maxX) / 2, (minF + maxF) / 2 - (maxF - minF) * 0.08 - 20];
  return { ...lay, mid, focus: lay.spot(mid[0], mid[1]), span: { w: maxX - minX + RING_GAP, d: maxF - minF } };
}

export function wanSpot(layout, from, to, taken = [], lens = [160, 220, 320, 470, 620]) {
  const clear = (ll) => {
    const [x, f] = layout.local(ll);
    const off = (q) => { const [qx, qf] = layout.local(q); return [Math.abs(x - qx) * PX, ((qf - f) * PX) / DEEP]; };
    return Object.values(layout.at).every((q) => { const [dx, dy] = off(q); return dx > 135 || dy < -65 || dy > 115; })
      && taken.every((q) => { const [dx, dy] = off(q); return dx > 210 || Math.abs(dy) > 34; });
  };
  let first = null;
  for (const len of lens) {
    const w = wanLine(from, to, layout, len);
    if (!first) first = w;
    if (clear(w.at)) return w;
  }
  return first;
}

export function treeFrame(layout, vw, vh, view = SITE_VIEW, { left = 0, right = 0, hold = false } = {}) {
  const room = Math.max(1, vw - left - right);
  const need = Math.max(1, (layout.span.w * PX * 1.2 + 300) / room, ((layout.span.d * PX) / DEEP * 1.1 + 220) / Math.max(1, vh));
  const base = layout.zoom ?? view.zoom;
  const zoom = hold ? base : Math.max(15, base - Math.log2(need));
  const aside = (left - right) / 2;
  const center = aside && layout.mid ? layout.spot(layout.mid[0] - (aside / PX) * 2 ** (base - zoom), layout.mid[1]) : layout.focus;
  return { center, focus: layout.focus, offset: [Math.round(aside), 0], zoom: Math.round(zoom * 100) / 100 };
}

export function treeFitted(site, split, opts, vw, vh, side = {}, view = SITE_VIEW) {
  const lay = treeLayout(site, split, opts, view);
  const frame = treeFrame(lay, vw, vh, view, side);
  const back = lay.zoom - frame.zoom;
  if (back <= 0.01) return { lay, frame };
  const at = { ...view, zoom: view.zoom - back };
  const again = treeLayout(site, split, opts, at);
  const short = again.zoom - treeFrame(again, vw, vh, at, side).zoom;
  const fit = short > 0.01 ? treeLayout(site, split, { ...opts, tight: Math.max(0.8, 2 ** -short) }, at) : again;
  return { lay: fit, frame: treeFrame(fit, vw, vh, view, { ...side, hold: true }) };
}
