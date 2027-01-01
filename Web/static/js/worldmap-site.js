
import { under } from './premises-model.js';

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


export const SITE_VIEW = Object.freeze({ zoom: 17.2, pitch: 58, bearing: -24 });

const CORE_TIER = { router: 0, firewall: 0, switch: 1, server: 2, storage: 2 };
const ASKED_MAX = 12;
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
    .sort((a, b) => a.tier - b.tier || Boolean(a.guess) - Boolean(b.guess) || a.name.localeCompare(b.name));
  const had = new Set(core.map((n) => n.id));
  const extra = also && also.size
    ? list.filter((n) => inSite(n.id) && also.has(n.device) && !had.has(n.id))
      .map((n) => ({ ...asItem(n, 3), asked: true }))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, ASKED_MAX)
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
