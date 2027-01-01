
import { geoSpot } from './worldmap-model.js';
import { under } from './premises-model.js';

const list = (x) => (Array.isArray(x) ? x : []);
const on = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
const hueOf = (z) => z?.net_hue || z?.hue || '';

export function worldHosts(data, where, heard = () => null) {
  const zones = new Map(list(data?.zones).filter((z) => z?.id).map((z) => [z.id, z]));
  return list(data?.nodes).filter((n) => n?.id && !where.has(n.id) && on(n.lat, 90) && on(n.lon, 180))
    .map((n) => ({ id: n.id, name: n.name || n.id, lat: n.lat, lon: n.lon, hue: n.hue || hueOf(zones.get(n.zone)), state: heard(n.id) || '' }));
}

export const LINE_KINDS = [
  { tone: 'site', name: 'Site link' }, { tone: 'core', name: 'Data centre link' },
  { tone: 'way', name: 'Way out', way: true }, { tone: 'down', name: 'Link down', way: true },
];
const toneOf = (b) => (b.down ? 'down' : b.kind);
export const kindsOf = (bundles) => LINE_KINDS.filter((k) => bundles.some((b) => toneOf(b) === k.tone));

// What one link draws: one line, its networks fanned out, or the one network being followed.
export function wiresOf(bundle, { zone = '', fan = false, faint = false } = {}) {
  const named = bundle.strands.filter((s) => s.id);
  if (fan && named.length && !bundle.down) return { n: named.length, wires: named.map((s) => ({ part: 'net', hue: s.hue, off: s.off })) };
  const hit = zone && named.find((s) => s.id === zone);
  if (hit && !bundle.down) return { n: 1, wires: [{ part: 'net', hue: hit.hue, off: 0 }] };
  return { n: 1, wires: [{ part: bundle.down || bundle.way ? 'dash' : 'trunk', tone: toneOf(bundle), faint: Boolean(faint || (zone && !hit)) }] };
}

export function netBundles(index, where, data, sites, heard = () => null) {
  const centre = new Set(list(sites).filter((s) => s.kind === 'datacenter').map((s) => s.id));
  const hosts = worldHosts(data, where, heard), host = new Map(hosts.map((h) => [h.id, h]));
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
    if (!pairs.has(key)) pairs.set(key, { a, b, carried: new Set(), routes: 0, dark: 0 });
    const pair = pairs.get(key);
    pair.routes += 1;
    if (heard(r.from) === 'down' || heard(r.to) === 'down') pair.dark += 1;
    for (const z of list(r.carries)) pair.carried.add(z);
  }
  const used = new Set();
  const bundles = [...pairs.values()].map(({ a, b, carried, routes, dark }) => {
    const out = host.get(a) || host.get(b);
    let strands = list(data?.zones).filter((z) => z && carried.has(z.id)).map((z) => ({ id: z.id, name: z.name || z.id, hue: hueOf(z) }));
    for (const s of strands) used.add(s.id);
    if (!strands.length) strands = [{ id: '', name: '', hue: out?.hue || '' }];
    return { a, b, way: Boolean(out), down: dark === routes, kind: out ? 'way' : centre.has(a) && centre.has(b) ? 'core' : 'site', strands: strands.map((s, i) => ({ ...s, off: i - (strands.length - 1) / 2 })) };
  });
  const key = { kinds: kindsOf(bundles),
    nets: list(data?.zones).filter((z) => used.has(z?.id)).map((z) => ({ id: z.id, name: z.name || z.id, hue: hueOf(z) })) };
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
