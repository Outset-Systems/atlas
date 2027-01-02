
import { A, $, esc } from './config.js';
import { ringZoom } from './constellation.js';
import { coreMark } from './core-mark.js';
import { toFloor } from './blueprint.js';
import { onWorldMap, openOnWorld } from './premises.js';
import { aimY, floorsAt, freshRing, ringLay, ringPress, ringStep } from './picture-ring-model.js';
import { foldMark } from './worldmap-ring.js';
import { siteWhat, tree, watchNow } from './worldmap-core.js';
import { devOf } from './rail-model.js';
import { kevNodes } from './threats-marks.js';
import { heardOf } from './unheard.js';
import { refocus, surface } from './world.js';
import { picture } from './picture-state.js';

const layer = $('picture-ring');
const card = document.createElement('aside');
card.id = 'site-card';
card.className = 'no-tabs';
$('card')?.after(card);

const SIDE = 410, RING_ROOM = 230;
const narrow = () => innerWidth <= 720;
const MARK = 11;
let state = freshRing();
let told = '';
let held = null, wrote = '', repaint = () => {};
let spots = new Map(), known = [];
let stand = null;

export const openSite = () => state.site;
export const onRing = (paint) => { repaint = paint; };
picture.ringUp = () => Boolean(state.site);

function takeStand() {
  const m = spots.get(state.site);
  if (!m || !A.cam || !A.MAPW) return;
  const x = A.cam.x + (m.x / 100) * A.MAPW * A.cam.k, y = A.cam.y + (m.y / 100) * A.MAPH * A.cam.k;
  const onLeft = card.classList.contains('card-left'), left = narrow() ? 16 : onLeft ? SIDE : 90, right = innerWidth - (narrow() ? 16 : onLeft ? 90 : SIDE);
  stand = { x, y, vh: Math.max(420, 2 * Math.min(y, innerHeight - y)), room: Math.max(360, 2 * Math.min(x - left, right - x)) };
}

export function pressSite(id) {
  const again = state.site === id;
  A.closeCard?.();
  if (again) { A.recenter?.(true); return; }
  const m = spots.get(id);
  if (!m) return;
  surface();
  state = freshRing(id);
  aim(m);
  repaint();
}
function aim(m) {
  const k = ringZoom(), a = A.focusAnchor?.(m.x, k) || { x: innerWidth / 2, cardLeft: true };
  const side = !narrow() && Boolean(a.cardLeft) && a.x - SIDE > RING_ROOM;
  card.classList.toggle('card-left', side);
  A.setCardSide?.(side);
  let foot = 0;
  if (narrow()) { const s = known.find((x) => x.id === state.site); if (s) paintCard(s); foot = Math.min(innerHeight - 260, 90 + (card.offsetHeight || 250)); }
  A.glideTo(m.x, aimY(m.y, { vh: innerHeight, h: A.MAPH * k, room: RING_ROOM, foot }), k, a.x);
  takeStand();
}

const siteMark = (id) => document.querySelector(`.ps-site[data-site="${CSS.escape(id)}"]`);
function shut() {
  if (!state.site) return;
  const from = state.site, held = layer.contains(document.activeElement) || card.contains(document.activeElement);
  state = freshRing(); stand = null;
  repaint();
  if (held) refocus(siteMark(from));
}
const putAway = A.closeCard;
let stepping = false;
A.closeCard = function closeCard() { putAway?.(); if (!stepping) shut(); };
function shutItem(next) {
  const from = state.item, held = $('card')?.contains(document.activeElement) || layer.contains(document.activeElement);
  stepping = true;
  try { A.closeCard(); } finally { stepping = false; }
  state = next;
  repaint();
  if (held) refocus(layer.querySelector(`.wm-core[data-key="n:${CSS.escape(from)}"]`) || siteMark(state.site));
}
picture.ringBack = () => {
  if (!state.site || A.sceneOpen) return false;
  const next = ringStep(state);
  if (next) shutItem(next); else { shut(); A.recenter?.(true); }
  return true;
};
addEventListener('atlas:card-opening', (e) => { if (state.site && e.detail?.id !== state.item) shut(); });
addEventListener('atlas:tree-split', (e) => {
  if (!state.item || e.detail?.id !== state.item) return;
  e.preventDefault();
  state = { ...state, spread: held?.hangs.next || '' };
  repaint();
});
addEventListener('resize', () => { const m = spots.get(state.site); if (!m) return;
  card.style.transition = 'none';
  aim(m); repaint();
  card.style.transition = '';
});

function press(kind, id) {
  const next = ringPress(state, kind, id, state.item === id ? held?.back || '' : '');
  if (next.item === state.item) { state = next; repaint(); return; }
  if (!next.item) { shutItem(next); return; }
  state = next;
  A.openCard?.((A.DATA?.nodes || []).find((n) => n?.id === next.item));
  repaint();
}

function leave(go) {
  A.closeCard?.();
  if (A.inRegion?.()) Promise.resolve(A.leaveToMap?.()).then(go, go); else go();
}
card.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  e.stopPropagation();
  const id = state.site;
  if (b.dataset.floor) leave(() => toFloor(b.dataset.floor));
  else if ('world' in b.dataset) leave(() => openOnWorld(id));
  else picture.ringBack();
});

const PLAN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5h11v11h-11zM2.5 8.5h4M9 2.5v5h4.5M9 13.5v-2.5"/></svg>';
const GLOBE = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c2 1.6 2.6 3.4 2.6 5.5S10 11.9 8 13.5C6 11.9 5.4 10.1 5.4 8S6 4.1 8 2.5z"/></svg>';
function paintCard(s) {
  const floors = floorsAt(tree().ix, s.id), many = floors.length > 1;
  const html = '<div class="card-sheet"><div class="card-top"><button type="button" class="card-close" title="Close (Esc)" aria-label="Close">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div><div class="card-inner">' +
    `<header class="card-head"><h3>${esc(s.name)}</h3></header>${s.address ? `<p class="card-lore">${esc(s.address)}</p>` : ''}` +
    `<p class="sc-what">${esc(siteWhat(s).join(' · '))}</p>${many ? '<p class="sc-head">Floor plans</p>' : ''}<div class="card-actions">` +
    floors.map((f) => `<button type="button" class="card-plan" data-floor="${esc(f.id)}" title="${esc(`Open the floor plan of ${f.name}`)}">${PLAN}` +
      `<span>${many ? `${esc(f.name)}` : 'Floor plan'}</span></button>`).join('') +
    (onWorldMap(s.id) ? `<button type="button" class="card-plan" data-world title="See it on the 3D map">${GLOBE}<span>3D map</span></button>` : '') +
    '</div></div></div>';
  card.setAttribute('aria-label', s.name);
  card.classList.toggle('sc-many', many);
  if (card.dataset.wrote !== html) { card.innerHTML = html; card.dataset.wrote = html; }
}

export function paintRing(marks, sites) {
  spots = new Map(marks.map((m) => [m.id, m])); known = sites;
  const s = state.site && spots.has(state.site) ? known.find((x) => x.id === state.site) : null;
  if (!s && state.site) {
    const mine = Boolean(state.item);
    state = freshRing(); stand = null;
    if (mine) putAway?.();
  }
  if (s && state.item && !(A.DATA?.nodes || []).some((n) => n?.id === state.item)) {
    const held = $('card')?.contains(document.activeElement);
    state = { ...state, item: '', spread: '' };
    putAway?.();
    if (held) refocus(siteMark(state.site));
  }
  if (told !== state.site) { told = state.site; dispatchEvent(new CustomEvent('atlas:ring')); }
  document.body.classList.toggle('ring-split', Boolean(s && state.item && held));
  card.classList.toggle('visible', Boolean(s) && !state.item);
  card.setAttribute('aria-hidden', String(!s || Boolean(state.item)));
  if (!s) { held = null; wrote = ''; document.body.classList.remove('ring-split', 'ring-bare'); layer?.replaceChildren(); for (const b of document.querySelectorAll('.ps-under')) { b.classList.remove('ps-under'); b.firstElementChild.inert = false; } return; }
  if (!stand) takeStand();
  paintCard(s);
  const { ix, where } = tree(), watch = watchNow(), kev = kevNodes();
  const loud = (n) => !['', 'healthy'].includes(heardOf(n.id) || '') || Boolean(watch?.has(n.id)) || kev.has(n.id);
  const label = document.querySelector('.ps-site.ps-open .wm-text');
  held = ringLay({ data: A.DATA, ix, where, sites, name: s.name, vh: stand?.vh, room: stand?.room, hub: label ? { w: label.offsetWidth + 12, h: label.offsetTop + label.offsetHeight - MARK + 6 } : null, loud }, state);
  document.body.classList.toggle('ring-split', Boolean(state.item && held.hangs.full));
  document.body.classList.toggle('ring-bare', Boolean(state.item && held.hangs.bare));
  const hues = new Map((A.DATA?.zones || []).map((z) => [z.id, z.net_hue || z.hue || '']));
  const rows = held.marks.map((n) => {
    if (n.fold) return { ...foldMark(n.fold, { heard: heardOf, kev, watch, above: false }), key: n.key, x: n.x, y: n.y };
    if (n.kind === 'service') return n;
    const st = heardOf(n.id) || '';
    return { ...n, what: String(n.what || '').replace(/-/g, ' '), open: state.item === n.id, state: st, watch: watch?.get(n.id)?.voice || '', kev: kev.has(n.id), dev: devOf(n.device),
      dot: ['down', 'degraded'].includes(st) ? `<span class="svc-health h-${st}"></span>` : '' };
  });
  const m = spots.get(s.id), at = new Map(rows.map((n) => [n.key, n]));
  const key = JSON.stringify([m.x, m.y, held.hoop, held.stems, rows]);
  if (key !== wrote) { wrote = key; draw(m, rows, at, hues); }
  stepBack();
}

function stepBack() {
  const m = spots.get(state.site);
  if (!m || !held || !A.cam) return;
  const reach = held.hoop + 70, w = A.MAPW * A.cam.k / 100, h = A.MAPH * A.cam.k / 100;
  for (const b of document.querySelectorAll('#picture-sites .ps-site')) {
    const o = spots.get(b.dataset.site);
    const under = Boolean(o) && o !== m && Math.abs((o.x - m.x) * w) < reach + 60 && Math.abs((o.y - m.y) * h) < reach;
    b.parentElement.classList.toggle('ps-under', under);
    const had = under && b === document.activeElement;
    b.inert = under;
    if (had) refocus(siteMark(state.site));
  }
}
export function ringMoved() {
  if (!state.site) return;
  const cl = document.body.classList;
  if (cl.contains('depths') || cl.contains('in-sky')) { A.closeCard(); return; }
  stepBack();
}

function draw(m, rows, at, hues) {
  const had = layer.querySelector('.wm-core:focus')?.dataset;
  const nodes = new Map((A.DATA?.nodes || []).map((n) => [n.id, n]));
  const box = document.createElement('div');
  box.className = 'ps-at pr-at';
  box.style.cssText = `left:${m.x.toFixed(3)}%;top:${m.y.toFixed(3)}%`;
  const r = held.hoop, hoop = r ? `<circle class="pr-halo" r="${r.toFixed(1)}"/><circle class="pr-hoop" r="${r.toFixed(1)}"/>` : '';
  box.innerHTML = `<svg class="pr-lines" aria-hidden="true">${hoop}${held.stems.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => {
    const p = at.get(a), q = at.get(b), hue = hues.get(nodes.get(a.slice(2))?.zone) || '';
    return `<line class="pr-stem" x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}"${/^#[0-9a-f]{3,8}$/i.test(hue) ? ` style="--net:${hue}"` : ''}/>`;
  }).join('')}</svg>`;
  for (const n of rows) {
    const el = coreMark(n, press);
    el.style.cssText = `left:${n.x.toFixed(1)}px;top:${n.y.toFixed(1)}px`;
    box.append(el);
  }
  const fresh = !layer.childElementCount;
  layer.replaceChildren(box);
  if (fresh) box.classList.add('pr-in');
  if (had?.key) {
    const els = [...box.querySelectorAll('.wm-core')];
    const to = els.find((e) => e.dataset.key === had.key) || els.find((e) => e.dataset.key === had.next);
    if (to) to.focus({ preventScroll: true }); else refocus(siteMark(state.site));
  }
}
