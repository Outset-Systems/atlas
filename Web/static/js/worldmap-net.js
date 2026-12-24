
import { M_PER_DEG, mPerDegLon, spotsInShape } from './worldmap-model.js';

const NONE = '';

function frameOf(ring) {
  const c = ring.slice(0, 4), lat = (c[0][1] + c[2][1]) / 2, mLon = mPerDegLon(lat);
  const k = c.map((p, i) => [p[1] * M_PER_DEG - p[0] * mLon, i]).sort((x, y) => y[0] - x[0])[0][1];
  const a = c[k], p1 = c[(k + 1) % 4], p3 = c[(k + 3) % 4];
  const [b, d] = p1[0] - a[0] >= p3[0] - a[0] ? [p1, p3] : [p3, p1];
  const m = (q) => [(q[0] - a[0]) * mLon, (q[1] - a[1]) * M_PER_DEG];
  const [bx, by] = m(b), [dx, dy] = m(d), det = bx * dy - by * dx || 1;
  return {
    across: Math.hypot(bx, by) || 1, down: Math.hypot(dx, dy) || 1,
    uv: (p) => { const [x, y] = m(p); return [(x * dy - y * dx) / det, (y * bx - x * by) / det]; },
    at: ([u, v]) => [a[0] + u * (b[0] - a[0]) + v * (d[0] - a[0]), a[1] + u * (b[1] - a[1]) + v * (d[1] - a[1])],
  };
}

export function shareOut(weights, aspect) {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!(total > 0)) return [];
  let best = null;
  for (let r = 1; r <= weights.length; r++) {
    const rows = [[]];
    let left = total, held = 0;
    weights.forEach((w, i) => {
      const row = rows[rows.length - 1], goal = left / (r - rows.length + 1);
      if (row.length && rows.length < r && held + w / 2 > goal) { left -= held; held = 0; rows.push([i]); } else row.push(i);
      held += w;
    });
    const rects = [];
    let v = 0;
    for (const row of rows) {
      const sum = row.reduce((s, i) => s + weights[i], 0), h = sum / total;
      let u = 0;
      for (const i of row) { rects[i] = [u, v, u + weights[i] / sum, v + h]; u += weights[i] / sum; }
      v += h;
    }
    const worst = Math.max(...rects.map(([u0, v0, u1, v1]) => Math.abs(Math.log(((u1 - u0) * aspect) / (v1 - v0) / 2))));
    if (!best || worst < best.worst - 1e-9) best = { worst, rects };
  }
  return best.rects;
}

export function clipRing(ring, [x0, y0, x1, y1]) {
  let out = ring.slice();
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  for (const [axis, edge, sign] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const pts = out;
    out = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], pin = (p[axis] - edge) * sign >= 0, qin = (q[axis] - edge) * sign >= 0;
      if (pin) out.push(p);
      if (pin !== qin) { const t = (edge - p[axis]) / (q[axis] - p[axis]); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    });
  }
  return out.length >= 3 ? out : [];
}
const areaOf = (ring) => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

function midAt(rings, v) {
  let best = null;
  for (const ring of rings) {
    const xs = [];
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; if ((p[1] > v) !== (q[1] > v)) xs.push(p[0] + ((v - p[1]) / (q[1] - p[1])) * (q[0] - p[0])); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[1] - best[0]) best = [xs[i], xs[i + 1]];
  }
  return best && (best[0] + best[1]) / 2;
}

export function bow(a, b, steps = 14) {
  const mLon = mPerDegLon(a[1]) / M_PER_DEG, dx = (b[0] - a[0]) * mLon, dy = b[1] - a[1];
  const mid = [(a[0] + b[0]) / 2 - (dy * 0.12) / mLon, (a[1] + b[1]) / 2 + dx * 0.12];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, k = 1 - t;
    return [k * k * a[0] + 2 * k * t * mid[0] + t * t * b[0], k * k * a[1] + 2 * k * t * mid[1] + t * t * b[1]];
  });
}

export function floorNetwork(box, held, { inner = [], nodes = [], routes = [], zones = [], inside = () => false } = {}) {
  const ring = box?.geometry?.coordinates?.[0];
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const byId = new Map((nodes || []).filter((n) => n && n.id).map((n) => [n.id, n]));
  const known = new Map((zones || []).filter((z) => z && z.id).map((z) => [z.id, z]));
  const zoneOf = (id) => (known.has(byId.get(id)?.zone) ? byId.get(id).zone : NONE);
  const groups = new Map();
  const group = (z) => { if (!groups.has(z)) groups.set(z, { z, items: [], guests: 0 }); return groups.get(z); };
  for (const n of held || []) group(zoneOf(n.id)).items.push(n);
  for (const n of byId.values()) if (n.kind === 'vm' && inside(n.id) && zoneOf(n.id)) group(zoneOf(n.id)).guests += 1;
  if (![...groups.keys()].some(Boolean)) return null;
  const order = [...known.keys(), NONE];
  const list = [...groups.values()].sort((a, b) => order.indexOf(a.z) - order.indexOf(b.z));

  const f = frameOf(ring), polys = (box.shape?.polys || [ring]).map((r) => r.map(f.uv));
  const rects = shareOut(list.map((g) => Math.max(1, g.items.length)), f.across / f.down);
  const gap = 0.012 * Math.max(f.across, f.down), gu = gap / f.across, gv = gap / f.down;
  const spots = new Map(), areas = [], middle = new Map();
  list.forEach((g, i) => {
    const [u0, v0, u1, v1] = rects[i], r = [u0 + gu, v0 + gv, u1 - gu, v1 - gv];
    const cut = polys.map((p) => clipRing(p, r)).filter((p) => p.length && areaOf(p) > 1e-4);
    const rings = cut.length ? cut : [[[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]];
    const top = Math.min(...rings.flat().map((p) => p[1])), foot = Math.max(...rings.flat().map((p) => p[1])), tall = foot - top;
    const lv = top + tall * 0.13, label = [midAt(rings, lv) ?? (r[0] + r[2]) / 2, lv];
    const us = rings.flat().map((p) => p[0]), a = Math.min(...us), b = Math.max(...us), v = top + tall * 0.24;
    const deck = [[a, v], [b, v], [b, foot], [a, foot], [a, v]].map(f.at);
    spotsInShape({ ring: deck, polys: rings.map((p) => [...p, p[0]].map(f.at)) }, g.items.length).forEach((p, n) => spots.set(g.items[n].id, p));
    middle.set(g.z, f.at([midAt(rings, top + tall / 2) ?? (a + b) / 2, top + tall / 2]));
    if (!g.z) return;
    const z = known.get(g.z), guests = g.guests ? `${g.guests} ${g.guests === 1 ? 'VM' : 'VMs'}` : '';
    areas.push({ id: g.z, name: z.name || g.z, hue: z.net_hue || z.hue || '', at: f.at(label),
      what: [z.vlan === undefined || z.vlan === null || z.vlan === '' ? '' : `vlan ${z.vlan}`, z.subnet || ''].filter(Boolean).join(' · '), guests,
      rings: rings.map((p) => [...p, p[0]].map(f.at)) });
  });

  const hueOf = (z) => areas.find((x) => x.id === z)?.hue || '';
  const lines = inner.filter(([a, b]) => spots.has(a) && spots.has(b))
    .map(([a, b]) => ({ line: bow(spots.get(a), spots.get(b)), hue: hueOf(zoneOf(b)) }));
  const bare = new Set(list.filter((g) => g.z && !g.items.length).map((g) => g.z)), drawn = new Set();
  for (const r of routes || []) {
    if (!r || r.kind === 'telemetry') continue;
    for (const [here, there] of [[r.from, r.to], [r.to, r.from]]) {
      const z = zoneOf(there), key = `${here}\u0000${z}`;
      if (!spots.has(here) || !bare.has(z) || !inside(there) || drawn.has(key)) continue;
      drawn.add(key);
      lines.push({ line: bow(spots.get(here), middle.get(z)), hue: hueOf(z) });
    }
  }
  return { spots, areas, lines };
}

export const netLayers = (plain) => [
  { id: 'core-area', type: 'fill', source: 'core', filter: ['==', ['get', 'kind'], 'area'],
    paint: { 'fill-color': ['coalesce', ['get', 'hue'], plain], 'fill-opacity': 0.2 } },
  { id: 'core-area-edge', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'area'], layout: { 'line-join': 'round' },
    paint: { 'line-color': ['coalesce', ['get', 'hue'], plain], 'line-width': 1.6, 'line-opacity': 0.8 } },
  { id: 'core-net', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'net'], layout: { 'line-cap': 'round' },
    paint: { 'line-color': ['coalesce', ['get', 'hue'], plain], 'line-width': 2, 'line-opacity': 0.9 } },
];
const HEX = /^#[0-9a-f]{3,8}$/i;
const feature = (kind, hue, geometry) => ({ type: 'Feature', properties: { kind, ...(HEX.test(hue || '') ? { hue } : {}) }, geometry });
export const netFeatures = (net) => (net ? [
  ...net.areas.map((a) => feature('area', a.hue, { type: 'MultiPolygon', coordinates: a.rings.map((r) => [r]) })),
  ...net.lines.map((l) => feature('net', l.hue, { type: 'LineString', coordinates: l.line })),
] : []);
export function netLabel(area) {
  const el = document.createElement('span'), name = document.createElement('b'), what = document.createElement('i'), guests = document.createElement('i');
  el.className = 'wm-vlan';
  if (HEX.test(area.hue)) el.style.setProperty('--zt-hue', area.hue);
  name.textContent = area.name; what.textContent = area.what; guests.textContent = area.guests;
  el.append(name, what, guests);
  return el;
}
