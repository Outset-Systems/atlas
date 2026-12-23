
import { under } from './premises-model.js';

export const ROUND = 0.75;
const NEAR = 1.05, FAR = 0.9;
const GAP = 6, LEAST = 110, MOST = 600;
export const LOUD = ['speaking', 'stirred', 'unheard', 'silent'];
export const RING_FULL = 12;
export const RING_MOST = 18;
export const ringMost = (vh) => (vh < 800 ? 14 : RING_MOST);

export function onGround(x, y, pitch, vh) {
  const p = (pitch * Math.PI) / 180, far = 1.5 * Math.max(300, vh);
  const fwd = y / Math.max(0.12, Math.cos(p) - (y * Math.sin(p)) / far);
  return [x * (1 + (fwd * Math.sin(p)) / far), fwd];
}

export function onScreen(x, fwd, pitch, vh) {
  const p = (pitch * Math.PI) / 180, k = 1 + (fwd * Math.sin(p)) / (1.5 * Math.max(300, vh));
  return [x / k, (fwd * Math.cos(p)) / k];
}

export function plate(name, what = '') {
  return { w: 20 + Math.max(String(name).length * 6.6, String(what).length * 5.4), h: 58 };
}
export function hubPlate(name, marked = false) {
  const w = 22 + String(name).length * 9.6;
  return marked ? { w, up: 9, down: 50 } : { w, up: 13, down: 13 };
}

export const nearness = (t) => FAR + ((NEAR - FAR) * (1 - Math.cos(t))) / 2;

export function ringRadius(plates, hub, turn = 0) {
  const n = plates.length;
  const clear = (r) => {
    const boxes = plates.map((b, i) => {
      const t = (i / n) * 2 * Math.PI + turn, k = nearness(t);
      const x = r * Math.sin(t), y = -r * ROUND * Math.cos(t);
      return [x - (b.w * k) / 2, y - 8 * k, x + (b.w * k) / 2, y + (b.h - 8) * k];
    });
    if (hub) boxes.push([-hub.w / 2, -hub.up, hub.w / 2, hub.down]);
    return boxes.every((a, i) => boxes.slice(i + 1).every((b) =>
      a[2] + GAP <= b[0] || b[2] + GAP <= a[0] || a[3] + GAP <= b[1] || b[3] + GAP <= a[1]));
  };
  let r = LEAST;
  while (r < MOST && !clear(r)) r += 2;
  return r;
}

const MANY = { '': 'other hosts', ap: 'access points', nas: 'NAS units', ups: 'UPS units', storage: 'storage units' };
const plural = (device) => MANY[device]
  || `${device.replace(/-/g, ' ')}${/(s|x|ch|sh)$/.test(device) ? 'es' : 's'}`;

export function foldRing(items, { alone = () => false, loud = alone, keep = '', shown = new Set(), page = 0, vh = 900 } = {}) {
  let list = items.slice();
  const most = ringMost(vh);
  const kinds = new Map();
  for (const n of items) {
    const device = n.device || '';
    if (n.tier === 0 || shown.has(`fold:${device}`) || alone(n)) continue;
    if (!kinds.has(device)) kinds.set(device, []);
    kinds.get(device).push(n);
  }
  for (const [device, folds] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    if (list.length <= RING_FULL || folds.length < 3) break;
    const fold = { id: `fold:${device}`, name: `${folds.length} ${plural(device)}`, device, tier: folds[0].tier, folds };
    list = list.map((n) => (n === folds[0] ? fold : n)).filter((n) => !folds.includes(n));
  }
  if (list.length > most) {
    const fixed = [...list.filter((n) => n.id === keep), ...list.filter((n) => n.tier === 0 && n.id !== keep), ...list.filter((n) => n.folds && n.tier !== 0)].slice(0, most >> 1);
    const rest = list.filter((n) => !fixed.includes(n));
    const queue = [...rest.filter(loud), ...rest.filter((n) => !loud(n))];
    const room = most - 1 - fixed.length, from = (page % Math.ceil(queue.length / room)) * room;
    const out = queue.filter((_, i) => i < from || i >= from + room);
    const folds = out.flatMap((n) => n.folds || [n]);
    list = [...list.filter((n) => !out.includes(n)), { id: 'fold:+', name: `${folds.length} more`, device: '', tier: 3, folds }];
  }
  return list.map((n) => (n.folds && list.length - 1 + n.folds.length > most ? { ...n, far: true } : n));
}

export const noFolds = () => ({ shown: new Set(), page: 0 });

export function foldMark(fold, { heard, kev, watch, above }) {
  const states = fold.folds.map((n) => heard(n.id) || '');
  const ill = states.filter((s) => s && s !== 'healthy').length, well = states.every((s) => s === 'healthy');
  const flaw = fold.folds.some((n) => kev.has(n.id)), voices = fold.folds.map((n) => watch?.get(n.id)?.voice).filter(Boolean);
  return { kind: above ? 'fold-far' : 'fold', id: fold.id, name: fold.name, dot: '', kev: flaw,
    watch: LOUD.find((v) => voices.includes(v)) || '', state: ['down', 'degraded'].find((s) => states.includes(s)) || (well ? 'healthy' : ''),
    what: ill ? `${ill} not healthy` : flaw || voices.length ? 'press to look' : well ? 'all healthy' : 'press to show',
    press: above ? 'to see them in the building from above' : fold.id === 'fold:+' ? 'for the next of them' : 'to show each of them',
    next: `n:${fold.folds[0].id}` };
}

export function siteWatch(watch, ix, where, siteId) {
  if (!watch) return '';
  let best = '';
  for (const [id, w] of watch) {
    if (!under(ix, where.get(id), siteId)) continue;
    if (!best || LOUD.indexOf(w.voice) < LOUD.indexOf(best)) best = w.voice;
  }
  return best;
}

export function hoopLayers(ink, shade) {
  const only = { source: 'core', filter: ['==', ['get', 'kind'], 'hoop'] };
  return [
    { id: 'core-hoop-shade', type: 'line', ...only, paint: { 'line-color': shade, 'line-width': 16, 'line-blur': 14, 'line-opacity': 0.45 } },
    { id: 'core-hoop', type: 'line', ...only, paint: { 'line-color': ink, 'line-width': 1.2, 'line-opacity': 0.55 } },
  ];
}

export function refocus(marks, had) {
  if (!had?.key) return;
  const els = marks.map((mk) => mk.getElement());
  const el = els.find((x) => x.dataset.key === had.key) || els.find((x) => x.dataset.key === had.next);
  (el?.matches('button') ? el : el?.querySelector('button'))?.focus({ preventScroll: true });
}

export function standName(labels, hub) {
  for (const l of labels) {
    const el = l.getElement();
    const here = Boolean(hub) && el.dataset.id === hub.id;
    if (here && !l.boxed) l.boxed = l.getLngLat();
    if (here) l.setLngLat(hub.at).setOffset([0, el.offsetHeight / 2]);
    else if (l.boxed) { l.setLngLat(l.boxed).setOffset([0, -8]); l.boxed = null; }
  }
}
