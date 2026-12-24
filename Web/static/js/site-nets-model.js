
import { geoSpot } from './worldmap-model.js';
import { under } from './premises-model.js';

const list = (x) => (Array.isArray(x) ? x : []);
const on = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
const hueOf = (z) => z?.net_hue || z?.hue || '';

export function worldHosts(data, where) {
  const zones = new Map(list(data?.zones).filter((z) => z?.id).map((z) => [z.id, z]));
  return list(data?.nodes).filter((n) => n?.id && !where.has(n.id) && on(n.lat, 90) && on(n.lon, 180))
    .map((n) => ({ id: n.id, name: n.name || n.id, lat: n.lat, lon: n.lon, hue: n.hue || hueOf(zones.get(n.zone)) }));
}

export function netBundles(index, where, data, sites) {
  const hosts = worldHosts(data, where), host = new Map(hosts.map((h) => [h.id, h]));
  const ids = list(sites).map((s) => s.id);
  const endOf = (node) => {
    if (host.has(node)) return node;
    const at = where.get(node);
    return at ? ids.find((id) => under(index, at, id)) || '' : '';
  };
  const pairs = new Map();
  for (const r of list(data?.routes)) {
    if (!r || typeof r.from !== 'string' || typeof r.to !== 'string') continue;
    const [a, b] = [endOf(r.from), endOf(r.to)].sort();
    if (!a || !b || a === b) continue;
    if (r.kind === 'telemetry' && (host.has(a) || host.has(b))) continue;
    const key = `${a}\u0000${b}`;
    if (!pairs.has(key)) pairs.set(key, { a, b, carried: new Set() });
    for (const z of list(r.carries)) pairs.get(key).carried.add(z);
  }
  const used = new Set(), ways = new Set();
  const bundles = [...pairs.values()].map(({ a, b, carried }) => {
    const out = host.get(a) || host.get(b);
    let strands = list(data?.zones).filter((z) => z && carried.has(z.id)).map((z) => ({ id: z.id, name: z.name || z.id, hue: hueOf(z) }));
    for (const s of strands) used.add(s.id);
    if (!strands.length) strands = [{ id: '', name: '', hue: out?.hue || '' }];
    if (out) ways.add(out.hue);
    return { a, b, way: Boolean(out), strands: strands.map((s, i) => ({ ...s, off: i - (strands.length - 1) / 2 })) };
  });
  const key = [
    ...list(data?.zones).filter((z) => used.has(z?.id)).map((z) => ({ name: z.name || z.id, hue: hueOf(z), way: false })),
    ...(ways.size ? [{ name: 'Way out', hue: ways.size === 1 ? [...ways][0] : '', way: true }] : []),
  ];
  const ends = new Map([...list(sites), ...hosts].map((s) => [s.id, { lat: s.lat, lon: s.lon }]));
  return { ends, bundles, key, hosts };
}

export function pictureLines(geo, ends, bundles) {
  if (!geoSpot(geo, geo?.north, geo?.west)) return [];
  const spot = (e) => ({ x: ((e.lon - geo.west) / (geo.east - geo.west)) * 100, y: ((geo.north - e.lat) / (geo.north - geo.south)) * 100 });
  const inside = (p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;
  const cut = (p, q) => {
    let t = 1;
    for (const d of ['x', 'y']) {
      const run = q[d] - p[d];
      if (run > 0) t = Math.min(t, (100 - p[d]) / run); else if (run < 0) t = Math.min(t, -p[d] / run);
    }
    return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
  };
  const out = [];
  for (const bundle of list(bundles)) {
    const a = ends.get(bundle.a), b = ends.get(bundle.b);
    if (!a || !b) continue;
    const p = spot(a), q = spot(b);
    if (inside(p)) out.push({ bundle, at: [p, cut(p, q)] });
    else if (inside(q)) out.push({ bundle, at: [cut(q, p), q] });
  }
  return out;
}
