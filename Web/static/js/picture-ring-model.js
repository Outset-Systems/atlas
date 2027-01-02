
import { foldPress, foldRing, noFolds, plate } from './worldmap-ring.js';
import { hungFrom, hungIn } from './worldmap-hearts.js';
import { siteCore } from './worldmap-site.js';
import { treeLayout } from './worldmap-tree.js';

const FLAT = { bearing: 0, pitch: 0, zoom: 17 };

export const freshRing = (site = '') => ({ site, item: '', folds: noFolds(), spread: '' });

export function ringPress(state, kind, id, back = '') {
  if (kind === 'fold') return { ...state, folds: foldPress(state.folds, id) };
  if (kind !== 'item') return state;
  const item = state.item === id ? back : id;
  return { ...state, item, spread: item ? 'all' : '' };
}
export function aimY(y, { vh, h, room, foot = 0 }) {
  const rest = vh * 0.44, above = (y / 100) * h, below = 0.98 * h - above;
  const at = foot ? (vh - foot) / 2 : Math.max(Math.min(rest, Math.max(room, above)), Math.min(vh - below, vh - room));
  return y + ((rest - at) / h) * 100;
}
export const ringStep = (state) => (state.item ? { ...state, item: '', spread: '' } : null);

export function floorsAt(index, siteId) {
  const below = (id, level) => (index.children.get(id) || []).filter((p) => p.level === level);
  const houses = below(siteId, 'building');
  return [...below(siteId, 'floor').map((f) => ({ id: f.id, name: f.name || f.id })),
    ...houses.flatMap((b) => below(b.id, 'floor').map((f) => ({ id: f.id, name: `${houses.length > 1 ? `${b.name || b.id} · ` : ''}${f.name || f.id}` })))];
}

function grown(marks, hub) {
  const over = (k) => marks.some((m) => m.kind !== 'service' && Math.abs(m.x * k) < (plate(m.name, m.what).w + hub.w) / 2 && m.y * k - 10 < hub.h && m.y * k + 50 > -12);
  let k = 1;
  while (k < 2.5 && over(k)) k += 0.05;
  return k;
}

export function ringLay({ data, ix, where, sites = [], name = '', vh = 900, room = Infinity, hub = null, loud = () => false }, state) {
  const core = siteCore(ix, where, data?.nodes, data?.routes, state.site, sites);
  const { host, via, back, placed } = hungFrom(data, state.item, new Set(core.items.map((n) => n.id)));
  const loose = foldRing(core.items, { ...state.folds, ring: state.site, vh, keep: host, loud, alone: (n) => loud(n) || n.id === host });
  const hangs = hungIn(data, state.item, state.spread, { placed, shut: false, ringed: new Set(loose.map((n) => n.id)) });
  const lay = treeLayout({ lat: 0, lon: 0 }, { loose }, { item: host, via, services: hangs.list, heads: { own: [0, 0] }, names: { own: name }, vh, room }, FLAT);
  const rung = new Map(loose.map((n) => [n.id, n])), hung = new Map(hangs.list.map((s) => [s.key, s]));
  const marks = lay.nodes.filter((n) => lay.off[n.key]).map((n) => {
    const on = rung.get(n.id), sv = hung.get(n.id);
    return { key: n.key, kind: n.kind, id: n.id, name: n.name, x: lay.off[n.key].x, y: lay.off[n.key].y,
      device: on?.device || '', fold: on?.folds ? on : null, what: sv?.what || on?.device || on?.role || (via?.id === n.id ? via.what : '') };
  });
  const k = hub ? grown(marks, hub) : 1, parent = new Map(lay.stems.map(([a, b]) => [b, a])), by = new Map(marks.map((m) => [m.key, m]));
  const host0 = (m) => { let at = m; while (at && !rung.has(at.id)) at = by.get(parent.get(at.key)); return at || m; };
  const moved = marks.map((m) => { const h = host0(m); return { ...m, x: m.x + h.x * (k - 1), y: m.y + h.y * (k - 1) }; });
  return { marks: moved, hoop: (lay.hoops[0]?.r || 0) * k, stems: lay.stems, hangs, back };
}
