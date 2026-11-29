
import { A, $, esc } from './config.js';
import { headlineOf, premiseIndex, premiseOf, showsByCollection } from './premises-model.js';
import { openPremise, premiseScope, standAt } from './premises.js';
import {
  degreeLabel, fitSites, labelSides, siteBlocks, siteBounds, sitesWithout, worldApplies, worldSites,
} from './worldmap-model.js';
import { mountGround } from './worldmap-ground.js';

const CHOICE_KEY = 'atlas.world';
const layer = $('world-map');
let choice = '';
try { choice = localStorage.getItem(CHOICE_KEY) || ''; } catch {   }

const stateOf = (id) => A.signalsFeed?.nodes?.[id]?.state || null;
const DOT = { down: 'h-down', degraded: 'h-degraded' };

let read = { data: null, ix: null, where: null, via: null };
function tree() {
  if (read.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    read = { data: A.DATA, ix, where: premiseOf(A.DATA, ix), via: showsByCollection(A.DATA) };
  }
  return read;
}

function room() {
  const top = ($('scenes-list')?.getBoundingClientRect().bottom || 56) + 96;
  return { left: 130, top, right: Math.max(360, innerWidth - 220), bottom: Math.max(top + 120, innerHeight - 110) };
}

let flatEl = null, groundHost = null, ground = null, groundTried = false, atSite = '';
function parts() {
  if (!flatEl) {
    groundHost = document.createElement('div'); groundHost.className = 'wm-map';
    flatEl = document.createElement('div'); flatEl.className = 'wm-flat';
    layer.replaceChildren(groundHost, flatEl);
  }
  return flatEl;
}
function startGround() {
  if (groundTried) return;
  groundTried = true;
  mountGround(groundHost, {
    tilesUrl: document.body.dataset.worldTiles === '1' ? 'world-tiles' : '',
    on: {
      open: (id) => openPremise(id),
      stop: (site) => { atSite = site; layer.classList.toggle('wm-at-site', Boolean(site)); standAt(site); paint(); },
    },
  }).then((g) => {
    if (!g) return;
    ground = g;
    layer.classList.add('wm-live');
    paint();
  });
}

let fanned = '';
function fanFor(site, style = '') {
  const { ix, where, via } = tree();
  const { items, more } = headlineOf(ix, where, A.DATA?.nodes, site.id, via);
  const rows = items.map((n) => {
    const st = stateOf(n.id);
    const dot = st && DOT[st] ? `<span class="svc-health ${DOT[st]}" aria-hidden="true"></span>` : '<span class="wm-fan-dot" aria-hidden="true"></span>';
    return `<button type="button" class="wm-fan-item" data-fan-node="${esc(n.id)}" data-fan-site="${esc(site.id)}">${dot}` +
      `<span class="wm-fan-name">${esc(n.name || n.id)}</span>` +
      `<span class="wm-fan-what">${esc(String(n.device || n.role || '').replace(/-/g, ' '))}</span></button>`;
  }).join('');
  return `<div class="wm-fan" role="group" aria-label="${esc(`${site.name}: what it shows first`)}"${style}>` +
    (rows || '<p class="wm-fan-none">No gateway is charted here yet.</p>') +
    (more ? `<span class="wm-fan-more">and ${more} more</span>` : '') +
    `<button type="button" class="wm-fan-open" data-open-site="${esc(site.id)}">Open ${esc(site.name)} ›</button></div>`;
}

function paint() {
  if (!layer) return;
  const { ix, where } = tree();
  const sites = ix.size ? worldSites(ix, where, A.DATA?.nodes, stateOf) : [];
  const can = sites.length >= 2 && A.VIEW === 'map' && !A.PHONE;
  const cl = document.body.classList;
  const on = can && worldApplies(sites, choice) && !premiseScope() && !A.inRegion?.() &&
    !cl.contains('in-sky') && !cl.contains('depths') && !A.cardOpen?.();
  const couldBefore = document.body.classList.contains('world-can');
  document.body.classList.toggle('world-can', can && !premiseScope());
  const was = !layer.hidden;
  layer.hidden = !on;
  document.body.classList.toggle('world-open', on);
  if (was !== on || couldBefore !== (can && !premiseScope())) dispatchEvent(new CustomEvent('atlas:world', { detail: { open: on } }));
  const flat = parts();
  if (!on) { fanned = ''; standAt(''); flat.replaceChildren(); return; }
  standAt(ground ? atSite : '');
  if (fanned && !sites.some((s) => s.id === fanned)) fanned = '';
  startGround();

  let fit = fitSites(sites, innerWidth, innerHeight, room());
  let sides = labelSides(fit.points);
  const NAME_ROOM = 300;
  if (sides.some((s) => s.side === 'left' && fit.points.find((p) => p.id === s.id).x < NAME_ROOM)) {
    fit = fitSites(sites, innerWidth, innerHeight, { ...room(), left: Math.min(NAME_ROOM, innerWidth / 2 - 40) });
    sides = labelSides(fit.points);
  }
  const at = new Map(fit.points.map((p) => [p.id, p]));
  const side = new Map(sides.map((s) => [s.id, s.side]));
  const lines = fit.lines.map((l) => (l.axis === 'lon'
    ? `<line x1="${l.at.toFixed(1)}" y1="0" x2="${l.at.toFixed(1)}" y2="${innerHeight}"/>`
    : `<line x1="0" y1="${l.at.toFixed(1)}" x2="${innerWidth}" y2="${l.at.toFixed(1)}"/>`)).join('');
  const ticks = fit.lines.map((l) => (l.axis === 'lon'
    ? `<text x="${(l.at + 4).toFixed(1)}" y="${innerHeight - 34}">${esc(degreeLabel('lon', l.deg))}</text>`
    : `<text x="${innerWidth - 8}" y="${(l.at - 4).toFixed(1)}" text-anchor="end">${esc(degreeLabel('lat', l.deg))}</text>`)).join('');
  const marks = sites.map((s) => {
    const p = at.get(s.id);
    const what = [`${s.count} ${s.count === 1 ? 'place' : 'places'}`];
    if (s.buildings > 1) what.unshift(`${s.buildings} buildings`);
    if (s.trouble) what.push(`${s.trouble} in trouble`);
    const dot = s.worst ? `<span class="svc-health ${DOT[s.worst]}" aria-hidden="true"></span>` : '';
    return `<button type="button" class="wm-site wm-${side.get(s.id)}${s.worst ? ` wm-${s.worst}` : ''}" data-site="${esc(s.id)}"` +
      ` style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px"` +
      ` title="${esc(s.address || s.name)}" aria-expanded="${fanned === s.id}"` +
      ` aria-label="${esc(`${s.name}: ${what.join(', ')}. ${fanned === s.id ? 'Press to open it.' : 'Press to see what it shows first.'}`)}">` +
      '<span class="wm-mark" aria-hidden="true"></span>' +
      `<span class="wm-text"><span class="wm-name">${dot}${esc(s.name)}</span>` +
      `<span class="wm-n">${esc(what.join(' · '))}</span></span></button>`;
  }).join('');
  const missing = sitesWithout(ix);
  const note = missing
    ? `<p class="wm-note">${missing} ${missing === 1 ? 'site has' : 'sites have'} no coordinates yet, and ${missing === 1 ? 'is' : 'are'} not drawn here. ` +
      'Find them under Premises.</p>' : '';
  flat.innerHTML =
    `<svg class="wm-ground" width="${innerWidth}" height="${innerHeight}" aria-hidden="true"><g class="wm-lines">${lines}</g>` +
    `<g class="wm-ticks">${ticks}</g></svg>${marks}${note}` +
    (() => {
      const id = ground ? atSite : fanned;
      const s = sites.find((x) => x.id === id);
      if (!s) return '';
      if (ground) return fanFor(s, ' data-at="ground"');
      const p = at.get(s.id);
      const left = side.get(s.id) === 'left';
      return fanFor(s, ` data-at="flat" style="top:${(p.y + 30).toFixed(1)}px;${left ? `right:${(innerWidth - p.x + 14).toFixed(1)}px` : `left:${(p.x + 14).toFixed(1)}px`}"`);
    })() +
    '<div class="wm-up"><button type="button" data-up>‹ Every site</button>' +
    `<span class="wm-here" aria-current="location">${esc(sites.find((s) => s.id === atSite)?.name || '')}</span></div>` +
    '<button type="button" class="wm-picture" data-picture>Show the picture instead</button>';
  if (ground) {
    ground.resize();
    ground.update(sites.map((s) => {
      const what = [`${s.count} ${s.count === 1 ? 'place' : 'places'}`];
      if (s.buildings > 1) what.unshift(`${s.buildings} buildings`);
      if (s.trouble) what.push(`${s.trouble} in trouble`);
      return { ...s, what: what.join(' · '), say: `${s.name}: ${what.join(', ')}. Press to go down to it.`,
        dot: s.worst ? `<span class="svc-health ${DOT[s.worst]}" aria-hidden="true"></span>` : '',
        blocks: siteBlocks(ix, s) };
    }), siteBounds(sites));
  }
}

layer?.addEventListener('click', (e) => {
  if (e.target.closest('[data-picture]')) { choose('picture'); return; }
  if (e.target.closest('[data-up]')) { ground?.toAll(); return; }
  const item = e.target.closest('[data-fan-node]');
  if (item) {
    const n = (A.DATA?.nodes || []).find((x) => x && x.id === item.dataset.fanNode);
    openPremise(item.dataset.fanSite, { exact: true });
    if (n) A.openCard?.(n);
    return;
  }
  const open = e.target.closest('[data-open-site]');
  if (open) { openPremise(open.dataset.openSite); return; }
  const site = e.target.closest('[data-site]');
  if (site) {
    if (fanned === site.dataset.site) { openPremise(site.dataset.site); return; }
    fanned = site.dataset.site;
    paint();
    layer.querySelector('.wm-fan button')?.focus({ preventScroll: true });
    return;
  }
  if (fanned && !e.target.closest('.wm-fan')) { fanned = ''; paint(); return; }
  if (ground?.at() && !dragged && !e.target.closest('.wm-fan, .wm-up, button, a')) ground.toAll();
});
let downAt = null, dragged = false;
layer?.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; dragged = false; }, true);
layer?.addEventListener('pointerup', (e) => {
  dragged = Boolean(downAt) && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6;
  downAt = null;
}, true);
addEventListener('atlas:top', () => {
  fanned = '';
  if (ground?.at()) ground.toAll(); else paint();
});

function choose(next) {
  choice = next;
  try { if (next) localStorage.setItem(CHOICE_KEY, next); else localStorage.removeItem(CHOICE_KEY); } catch {   }
  paint();
}
addEventListener('atlas:world-choice', (e) => choose(e.detail?.choice === 'picture' ? 'picture' : ''));

for (const ev of ['atlas:data', 'atlas:premise', 'atlas:view', 'resize']) addEventListener(ev, paint);
let asideWas = '';
const aside = () => ['region-open', 'in-sky', 'depths'].filter((c) => document.body.classList.contains(c)).join(' ') +
  (A.cardOpen?.() ? ' card' : '');
const watch = new MutationObserver(() => {
  const now = aside();
  if (now !== asideWas) { asideWas = now; paint(); }
});
watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
if ($('card')) watch.observe($('card'), { attributes: true, attributeFilter: ['class'] });
setInterval(() => { if (!document.hidden && (document.body.classList.contains('world-can'))) paint(); }, 15000);
if (A.DATA) paint();

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.body.classList.contains('world-open')) return;
  if (A.sceneOpen || A.cardOpen?.() || document.getElementById('palette')?.classList.contains('open')) return;
  if (!ground?.at() && !fanned) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .pm-menu')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (ground?.at()) { ground.toAll(); return; }
  const was = fanned;
  fanned = '';
  paint();
  layer.querySelector(`[data-site="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
}, true);
