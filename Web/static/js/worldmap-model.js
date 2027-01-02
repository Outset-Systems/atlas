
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

export function rollState(states) {
  const has = (s) => states.includes(s);
  const watched = states.filter((s) => ['healthy', 'degraded', 'down', 'maintenance', 'slumbering'].includes(s));
  if (has('down') && watched.every((s) => s === 'down')) return 'down';
  if (has('down') || has('degraded')) return 'degraded';
  return ['healthy', 'maintenance', 'unheard'].find(has) || '';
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
      worst: ['down', 'degraded'].find((s) => states.includes(s)) || '', health: rollState(states),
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
    worst: ['down', 'degraded'].find((s) => states.includes(s)) || '', health: rollState(states),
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
export const groundHasNoSky = (shell, data, store) => shell === 'rails' && groundSeen(data, store) === 'world';
export const GROUND_COOKIE = 'atlas_ground';
export function groundCookie(store, { path = '/', secure = false } = {}) {
  let choice = null;
  try { choice = (store === undefined ? globalThis.localStorage : store)?.getItem(GROUND_KEY); } catch {   }
  const folder = path.slice(0, path.lastIndexOf('/') + 1) || '/';
  const tail = `; path=${folder}; SameSite=Lax${secure ? '; Secure' : ''}`;
  return GROUNDS.includes(choice) ? `${GROUND_COOKIE}=${choice}; max-age=31536000${tail}`
    : `${GROUND_COOKIE}=; max-age=0${tail}`;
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

export function siteBounds(sites) {
  if (!sites.length) return null;
  const lons = sites.map((s) => s.lon), lats = sites.map((s) => s.lat);
  const pad = 0.002;
  return [[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]];
}
