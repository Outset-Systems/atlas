
import { under } from './premises-model.js';

const GAP = 6, LEAST = 110, MOST = 600;
const LEAST_MARKS = 6, HUB = { w: 160, up: 13, down: 13 };
export const LOUD = ['speaking', 'stirred', 'unheard', 'silent'];
export const RING_FULL = 12;
export const RING_MOST = 18;
export function ringMost(vh, list = []) {
  const wide = list.map((n) => plate(n.name, n.device || n.role || '')).sort((a, b) => b.w - a.w);
  const room = (vh - 64 - 10 - 64) / 2;
  let most = vh < 800 ? 14 : RING_MOST;
  if (wide.length) most = Math.min(most, Math.max(LEAST_MARKS, wide.length));
  while (most > LEAST_MARKS && ringRadius(wide.slice(0, most), HUB) > room) most--;
  return most;
}

export function onGround(x, y, pitch, vh) {
  const p = (pitch * Math.PI) / 180, far = 1.5 * Math.max(300, vh);
  const fwd = y / Math.max(0.12, Math.cos(p) - (y * Math.sin(p)) / far);
  return [x * (1 + (fwd * Math.sin(p)) / far), fwd];
}

export function onScreen(x, fwd, pitch, vh) {
  const p = (pitch * Math.PI) / 180, k = 1 + (fwd * Math.sin(p)) / (1.5 * Math.max(300, vh));
  return [x / k, (fwd * Math.cos(p)) / k];
}

const WHAT_W = 150;
export function plate(name, what = '') {
  return { w: 20 + Math.max(String(name).length * 6.6, Math.min(WHAT_W, String(what).length * 5.4)), h: 58 };
}
export function hubPlate(name, marked = false) {
  const w = 22 + String(name).length * 9.6;
  return marked ? { w, up: 9, down: 50 } : { w, up: 13, down: 13 };
}

export function ringRadius(plates, hub, turn = 0) {
  const n = plates.length;
  const clear = (r) => {
    const boxes = plates.map((b, i) => {
      const t = (i / n) * 2 * Math.PI + turn;
      const x = r * Math.sin(t), y = -r * Math.cos(t);
      return [x - b.w / 2, y - 8, x + b.w / 2, y + b.h - 8];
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

export function foldRing(items, { ring = '', alone = () => false, loud = alone, keep = '', shown = new Set(), pages = new Map(), page = pages.get(ring) || 0, vh = 900 } = {}) {
  let list = items.slice();
  const most = ringMost(vh, items);
  const idOf = (device) => `fold:${ring}:${device}`;
  const kinds = new Map();
  for (const n of items) {
    const device = n.device || '';
    if (n.tier === 0 || shown.has(idOf(device)) || alone(n)) continue;
    if (!kinds.has(device)) kinds.set(device, []);
    kinds.get(device).push(n);
  }
  for (const [device, folds] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    if (list.length <= Math.min(RING_FULL, most) || folds.length < 3) break;
    const fold = { id: idOf(device), name: `${folds.length} ${plural(device)}`, device, tier: folds[0].tier, folds };
    list = list.map((n) => (n === folds[0] ? fold : n)).filter((n) => !folds.includes(n));
  }
  if (list.length > most) {
    const fixed = [...list.filter((n) => n.id === keep), ...list.filter((n) => n.tier === 0 && n.id !== keep), ...list.filter((n) => n.folds && n.tier !== 0)].slice(0, most >> 1);
    const rest = list.filter((n) => !fixed.includes(n));
    const queue = [...rest.filter(loud), ...rest.filter((n) => !loud(n))];
    const room = most - 1 - fixed.length, from = (page % Math.ceil(queue.length / room)) * room;
    const out = queue.filter((_, i) => i < from || i >= from + room);
    const folds = out.flatMap((n) => n.folds || [n]);
    list = [...list.filter((n) => !out.includes(n)), { id: idOf('+'), name: `${folds.length} more`, device: '', tier: 3, folds }];
  }
  return list.map((n) => (n.folds && list.length - 1 + n.folds.length > most ? { ...n, far: true } : n));
}

export const restFold = (id) => String(id).endsWith(':+');

export const noFolds = () => ({ shown: new Set(), pages: new Map() });

export function foldPress(folds, id) {
  if (!restFold(id)) return { ...folds, shown: new Set([...folds.shown, id]) };
  const ring = String(id).slice('fold:'.length, -':+'.length);
  return { ...folds, pages: new Map([...folds.pages, [ring, (folds.pages.get(ring) || 0) + 1]]) };
}

export function foldMark(fold, { heard, kev, watch, above }) {
  const states = fold.folds.map((n) => heard(n.id) || '');
  const ill = states.filter((s) => s && s !== 'healthy').length, well = states.every((s) => s === 'healthy');
  const flaw = fold.folds.some((n) => kev.has(n.id)), voices = fold.folds.map((n) => watch?.get(n.id)?.voice).filter(Boolean);
  return { kind: above ? 'fold-far' : 'fold', id: fold.id, name: fold.name, dot: '', kev: flaw,
    watch: LOUD.find((v) => voices.includes(v)) || '', state: ['down', 'degraded'].find((s) => states.includes(s)) || (well ? 'healthy' : ''),
    what: ill ? `${ill} not healthy` : flaw || voices.length ? 'press to look' : well ? 'all healthy' : 'press to show',
    press: above ? 'to see them in the building from above' : restFold(fold.id) ? 'for the next of them' : 'to show each of them',
    next: `n:${fold.folds[0].id}`, holds: fold.folds.map((n) => n.id) };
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

export function splitPress({ shown, card, id, open, hung }) {
  if (!shown || !card || !id) return '';
  return open !== id || !hung || hung.bare ? 'map' : 'ring';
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
