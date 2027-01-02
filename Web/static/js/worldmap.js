
import { A, $, esc } from './config.js';
import { HIDDEN_KEY, TILE_LAYERS, hiddenFrom } from './rail-model.js';
import { lineage } from './premises-model.js';
import { openPremise, premiseScope, sheetFor, standAt, standHome, standIn } from './premises.js';
import {
  HOME_SITE, degreeLabel, fitSites, frameBoxOk, globeApplies, groundSeen, impliedSite, labelSides, siteBounds, sitesWithout, spreadKm, worldSites,
} from './worldmap-model.js';
import { foldPress, noFolds, siteWatch, splitPress } from './worldmap-ring.js';
import { netBundles } from './site-nets-model.js'; import { NET_FOCUS, netFocus, showNetKey } from './net-key.js'; import { drawLinks, linkKey } from './worldmap-wires.js';
import { siteAngle, tiltButton } from './worldmap-angle.js';
import { dressCard, linger } from './worldmap-fades.js';
import { crownLine } from './worldmap-wans.js';
import { mountGround } from './worldmap-ground.js';
import { overviewLayered } from './views.js';
import { heardOf } from './unheard.js'; import { TAGS_CHANGED, tagHTML, tagSentence } from './upstream-tags.js';

import { blocksOf, buildingsUnder, coreSpec, fanFor, siteFrame, siteKev, siteOfBuilding, siteWhat, takeFound, tree, watchNow } from './worldmap-core.js';
import { emptySiteNote, putAtSite, siteTools } from './worldmap-edit.js';

const layer = $('world-map');
try { localStorage.removeItem('atlas.world'); } catch {   }

function room() {
  const top = crownLine() + 96;
  return { left: 130, top, right: Math.max(360, innerWidth - 220), bottom: Math.max(top + 120, innerHeight - 110) };
}

let flatEl = null, groundHost = null, ground = null, groundTried = false, atSite = '';
let groundFailed = false;
let groundLate = false;
const GROUND_WAIT_MS = 6000;
let netOn = false;
let globeLinksOff = false, floorNet = true;
const atGlobeStop = () => Boolean(ground && !layer?.hidden && (ground.atGlobe() || ground.frame()));
const fromAbove = () => Boolean(ground?.at() && (inside || above));
const linksShown = () => (atGlobeStop() ? !globeLinksOff : fromAbove() ? floorNet : netOn);
let shownSites = [], shownGlobe = false;
let admin = null, tableAsked = false, tableDue = false;
function askTable() {
  if (tableAsked) return;
  tableAsked = tableDue = true;
  const answered = () => { if (tableDue) { tableDue = false; paint(); } };
  setTimeout(answered, 3000);
  Promise.all([import('./admin.js'), import('./admin-model.js'), import('./admin-stop-model.js')])
    .then(([a, m, st]) => { admin = { ...a, ...m, ...st }; return a.adminTable(); })
    .then((t) => { if (t) tellStop(); })
    .catch(() => {   })
    .finally(answered);
}
const ONE_COUNTRY_KM = 9000;
const tableNow = () => (shownGlobe && admin ? admin.adminNow() : null);
function topStop() {
  const key = tableNow() ? admin.topKey(tableNow(), shownSites) : '';
  const box = key ? admin.adminBox(tableNow(), key, shownSites) : null;
  return frameBoxOk(box) ? { key, box } : null;
}
function goFrame(key) {
  const t = tableNow();
  const box = t && key ? admin.adminBox(t, key, shownSites) : null;
  if (!ground || !frameBoxOk(box)) return false;
  fanned = ''; inHome = false;
  arrive('');
  ground.toFrame(box, key);
  return ground.frame() === key;
}
function goUp() {
  const t = tableNow(), site = ground?.at(), key = ground?.frame(), top = topStop()?.key || '';
  if (site ? shownSites.length === 1 : !key || key === top) return false;
  const up = t ? admin.upKey(t, site ? { site: shownSites.find((s) => s.id === site) || null } : { key }) : '';
  if (up && up !== top && goFrame(up)) return true;
  const over = up && up !== top ? admin.upKey(t, { key: up }) : '';
  if (!over || over === top || !goFrame(over)) ground.toAll();
  return true;
}
function goBack() {
  if (inside) { leaveBuilding(); return true; }
  if (above) { const site = above; above = ''; facing = siteAngle().bearing; ground.toSite(site); paint(); return true; }
  return goUp();
}
function flip() {
  const site = ground?.at();
  if (!site || fromAbove()) { goBack(); return; }
  const own = buildingsUnder(tree().ix, site);
  if (own.length === 1) enterBuilding(own[0].id); else siteFromAbove(site);
}
let toldStop = '', retell = false;
function tellStop() {
  const t = tableNow();
  if (!ground || !t) return;
  const site = ground.at();
  const detail = { ...admin.stopDetail(t, site ? { site: shownSites.find((s) => s.id === site) || { id: site } } : { key: ground.frame() }, topStop()?.key || ''),
    ground: 'world' };
  const said = JSON.stringify(detail);
  if (said === toldStop) return;
  toldStop = said;
  dispatchEvent(new CustomEvent('atlas:admin-at', { detail }));
}
let inHome = false;
let cardHere = false;
function showCard(n) { cardHere = true; spread = ''; A.collapseConstellation?.(); A.openCard?.(n); }
let openBuildings = new Set(), openItem = '', openFolds = noFolds();
let spread = '', hung = null, hungBy = '';
let inside = '', boxed = '', converting = false, wantSite = '';
function shutCard() { if (cardHere) { cardHere = false; A.closeCard?.(); } openItem = ''; if (!inside) openBuildings = new Set(); sayHung(); }
function sayHung(h = null, by = '') {
  hung = h; hungBy = by;
  document.body.classList.toggle('tree-split', Boolean(cardHere && h?.full)); document.body.classList.toggle('tree-bare', Boolean(cardHere && h?.bare));
}
function arrive(site) {
  shutCard();
  above = '';
  openBuildings = new Set(); openFolds = noFolds();
  unfolded = site || '';
  inside = ''; boxed = '';
}
function enterBuilding(id) {
  const site = siteOfBuilding(id);
  if (!site) return;
  shutCard();
  fanned = ''; inHome = false;
  inside = id; boxed = ''; above = '';
  openBuildings = new Set([id]);
  unfolded = site;
  paint();
}
let above = '', splitView = null;
function siteFromAbove(id) {
  const { ix } = tree();
  const s = ix.byId.get(id);
  if (!ground || s?.level !== 'site') return false;
  if (above === id) {
    above = ''; facing = siteAngle().bearing; ground.toSite(id, true);
    dispatchEvent(new CustomEvent('atlas:see-ground', { detail: { ground: 'picture' } }));
    return true;
  }
  const ring = blocksOf(ix, s).flatMap((f) => f.geometry?.coordinates?.[0] || []);
  if (!ring.length) return false;
  above = id; splitView = null;
  ground.toBox(ring);
  paint();
  return true;
}
function leaveBuilding() {
  if (!inside) return;
  const site = siteOfBuilding(inside);
  shutCard();
  inside = ''; boxed = '';
  openBuildings = new Set();
  facing = siteAngle().bearing;
  if (ground && site) ground.toSite(site);
  paint();
}
function buildingAgain() {
  if (!inside) return;
  const { ix } = tree();
  const floor = (ix.children.get(inside) || []).find((p) => p.level === 'floor');
  if (!floor) { leaveBuilding(); return; }
  shutCard();
  lingerToPlan();
  openPremise(floor.id, { exact: true });
}
const lingerToPlan = () => linger(layer);
let facing = siteAngle().bearing;
const HOLD_MS = 8000;
let heldAt = '', heldSince = 0, holdTick = 0;
function holdTree() {
  if (!ground || !atSite || ground.looked(atSite)) { heldAt = ''; return false; }
  if (heldAt !== atSite) { heldAt = atSite; heldSince = Date.now(); }
  if (Date.now() - heldSince > HOLD_MS) return false;
  if (!holdTick) holdTick = setTimeout(() => { holdTick = 0; paint(); }, 150);
  return true;
}
function pressTree(kind, id) {
  if (kind === 'building') { if (inside === id) buildingAgain(); else enterBuilding(id); return; }
  if (kind === 'fold-far') {
    const [own] = buildingsUnder(tree().ix, atSite);
    if (own) { enterBuilding(own.id); return; }
    if (siteFromAbove(atSite)) return;
  }
  if (kind.startsWith('fold')) { openFolds = foldPress(openFolds, id); paint(); return; }
  if (kind !== 'item') return;
  const back = openItem === id;
  if (back && !hungBy) { shutCard(); paint(); return; }
  if (back) id = hungBy;
  const n = (A.DATA?.nodes || []).find((x) => x && x.id === id);
  if (!n) return;
  const el = inside || above ? layer.querySelector(`.wm-core[data-key="n:${CSS.escape(id)}"]`) : null;
  if (el) A.setCardSide?.(el.getBoundingClientRect().left > innerWidth / 2);
  showCard(n);
  openItem = id;
  if (inside || above) { spread = 'all'; splitView = ground.looksAt(); }
  paint();
}
addEventListener('atlas:tree-split', (e) => {
  const id = e.detail?.id, whose = splitPress({ shown: layer?.hidden === false, card: cardHere, id, open: openItem, hung });
  if (whose) e.preventDefault();
  if (whose !== 'ring') return;
  spread = hung.next; splitView = inside || above ? ground.looksAt() : null; paint();
});
function ringAgain(site) { arrive(site); facing = siteAngle().bearing; ground.toSite(site); }
let zone = '';
try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {   }
function enterHome() { inHome = true; fanned = ''; paint(); }
const uncharted = () => document.body.dataset.seeded !== '1' && document.body.dataset.demo !== '1' &&
  !(A.DATA?.nodes?.length) && !(A.DATA?.premises?.length) && !A.DATA?.meta?.ground;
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
  setTimeout(() => { if (!ground && !groundFailed) { groundLate = true; paint(); } }, GROUND_WAIT_MS);
  mountGround(groundHost, {
    tilesUrl: document.body.dataset.worldTiles === '1'
      ? `world-tiles${document.body.dataset.worldTilesV ? `?v=${encodeURIComponent(document.body.dataset.worldTilesV)}` : ''}` : '',
    overture: Boolean(document.body.dataset.worldBuildings),
    landUrl: new URL('../geo/world-land.json', import.meta.url).href,
    bordersUrl: new URL('../geo/world-borders.json', import.meta.url).href,
    statesFarUrl: new URL('../geo/world-states-far.json', import.meta.url).href,
    statesUrl: new URL('../geo/world-states.json', import.meta.url).href,
    on: {
      open: (id) => {
        if (id === HOME_SITE) { enterHome(); return; }
        if (tree().ix.byId.get(id)?.level === 'building') { if (inside === id) buildingAgain(); else enterBuilding(id); return; }
        if (!buildingsUnder(tree().ix, id).length && siteFromAbove(id)) return;
        openPremise(id, { exact: false });
      },
      name: (id) => {
        if (id === HOME_SITE) { enterHome(); return; }
        if (tree().ix.byId.get(id)?.level !== 'building') { openPremise(id, { exact: false }); return; }
        sheetFor(id);
        if (inside !== id) enterBuilding(id);
      },
      again: (site) => { if (site === atSite) { foldSite(); } },
      stop: (site) => {
        if (site !== atSite) {
          facing = siteAngle().bearing;
          const keep = inside && siteOfBuilding(inside) === site ? inside : '';
          arrive(site);
          if (keep) { inside = keep; openBuildings = new Set([keep]); }
        }
        atSite = site; layer.classList.toggle('wm-at-site', Boolean(site)); standAt(site); paint();
        tellStop();
        if (site && wanted) { const id = wanted; wanted = ''; if (openItem !== id) pressTree('item', id); } },
      land: (lat, lon) => {
        const t = tableNow();
        if (!t || !ground || ground.at() || goUp()) return;
        const key = admin.landKey(t, ground.frame(), lat, lon);
        if (key && admin.underTop(t, key, topStop()?.key || '', shownSites)) goFrame(key);
      },
      post: (id) => { const n = (A.DATA?.nodes || []).find((x) => x?.id === id); if (n) { showCard(n); openItem = ''; paint(); } },
      lands: () => Boolean(tableNow()),
      out: () => goBack(),
      turn: (on) => dressColumn(on),
      turned: (bearing) => { facing = bearing; if (atSite && unfolded === atSite) paint(); },
      real: (hits) => { if (takeFound(hits)) { boxed = ''; paint(); } },
    },
  }).then((g) => {
    if (!g) { groundFailed = true; paint(); return; }
    ground = g;
    let stored = null;
    try { stored = localStorage.getItem(HIDDEN_KEY); } catch {   }
    const hidden = hiddenFrom(stored);
    for (const id of TILE_LAYERS) if (hidden.has(id)) ground.shown(id, false);
    layer.classList.add('wm-live');
    paint();
  });
}

let fanned = '';
let unfolded = '';

let painting = false, paintAgain = false;
let paintCapped = false;
function paint() {
  if (painting) { paintAgain = true; return; }
  for (let round = 0; round < 4; round++) {
    paintAgain = false;
    painting = true;
    try { paintOnce(); } finally { painting = false; }
    if (!paintAgain) return;
  }
  if (!paintCapped) {
    paintCapped = true;
    console.warn('worldmap: four paints in a row each asked for another; the map is left as the last one drew it');
  }
}

function paintOnce() {
  if (!layer) return;
  const { ix, where } = tree();
  const real = ix.size ? worldSites(ix, where, A.DATA?.nodes, heardOf) : [];
  const home = real.length ? null : impliedSite(A.DATA, zone, heardOf);
  if (!home) inHome = false;
  const sites = home ? [home] : real;
  const can = Boolean(A.DATA) && groundSeen(A.DATA) === 'world' && (A.VIEW === 'map' || overviewLayered()) && !A.PHONE;
  const cl = document.body.classList;
  const scope = premiseScope();
  if (can && scope && !converting && !groundFailed && !A.inRegion?.() &&
      ix.byId.get(scope)?.level === 'building' && real.some((x) => x.id === siteOfBuilding(scope))) {
    converting = true;
    try { openPremise('', { exact: true }); } finally { converting = false; }
    enterBuilding(scope);
    return;
  }
  if (can && scope && !converting && !groundFailed && !A.inRegion?.() &&
      ix.byId.get(scope)?.level === 'site' && buildingsUnder(ix, scope).length && real.some((x) => x.id === scope)) {
    converting = true;
    try { openPremise('', { exact: true }); } finally { converting = false; }
    fanned = ''; inHome = false;
    if (!ground || ground.at() !== scope) { arrive(scope); atSite = ''; wantSite = scope; }
    paint();
    return;
  }
  if (cardHere && !A.cardOpen?.()) { cardHere = false; openItem = ''; }
  standHome(can && home ? home.name : '', inHome);
  const on = can && !inHome && !premiseScope() && !A.inRegion?.() &&
    !cl.contains('in-sky') && !cl.contains('depths') && !(A.cardOpen?.() && !cardHere);
  dressCard(on && cardHere, () => cardHere);
  const couldBefore = document.body.classList.contains('world-can');
  document.body.classList.toggle('world-can', can && !premiseScope());
  document.body.classList.toggle('world-under', can && Boolean(premiseScope() || A.inRegion?.()));
  const was = !layer.hidden;
  layer.hidden = !on;
  if (!on) sayHung();
  if (on && !was) retell = true;
  document.body.classList.toggle('wm-above', on && Boolean(ground) && Boolean(above) && ground.at() === above && !buildingsUnder(ix, above).length);
  if (A.DATA) document.body.classList.remove('world-first');
  document.body.classList.toggle('world-open', on);
  if (was !== on || couldBefore !== (can && !premiseScope())) dispatchEvent(new CustomEvent('atlas:world', { detail: { open: on } }));
  const flat = parts();
  dressColumn();
  if (!on) { fanned = ''; standIn(''); standAt(''); flat.replaceChildren(); return; }
  standAt(ground ? atSite : '');
  standIn(ground && inside && siteOfBuilding(inside) === atSite ? inside : '');
  if (fanned && !sites.some((s) => s.id === fanned)) fanned = '';
  if (uncharted()) { flat.replaceChildren(); return; }
  startGround();
  if (!ground && !groundFailed && !groundLate) { flat.replaceChildren(); return; }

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
    const what = siteWhat(s);
    return `<button type="button" class="wm-site wm-${side.get(s.id)}${s.health ? ` wm-${s.health}` : ''}${s.kind === 'datacenter' ? ' wm-dc' : ''}" data-site="${esc(s.id)}"` +
      ` style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px"` +
      ` title="${esc(s.address || s.name)}" aria-expanded="${fanned === s.id}"` +
      ` aria-label="${esc(`${s.name}: ${what.join(', ')}.${tagSentence(s.id, A.signalsFeed)} ${fanned === s.id ? 'Press to open it.' : 'Press to see what it shows first.'}`)}">` +
      '<span class="wm-mark" aria-hidden="true"></span>' +
      `<span class="wm-text"><span class="wm-name">${esc(s.name)}</span>` +
      `<span class="wm-n">${esc(what.join(' · '))}</span>${tagHTML(s.id, A.signalsFeed)}</span></button>`;
  }).join('');
  const missing = sitesWithout(ix);
  const plain = groundFailed
    ? '<p class="wm-note wm-note-plain">This browser could not start the street map (it needs WebGL 2, which is off or blocked here), ' +
      'so the sites stand on a plain grid. Everything still opens as usual.</p>' : '';
  const note = plain + (home
    ? '<p class="wm-note">This map has no site with coordinates yet, so it stands at a spot picked for it. ' +
      'Give a site its latitude and longitude under MAP EDITOR, Premises, to put it where it is.</p>'
    : !sites.length && !missing
    ? '<p class="wm-note">No site is on the world yet. Add one, with its latitude and longitude, under MAP EDITOR, Premises. ' +
      'Hosts with no site are not drawn here: to see them on a picture, set that under MAP EDITOR, The map.</p>'
    : missing
      ? `<p class="wm-note">${missing} ${missing === 1 ? 'site has' : 'sites have'} no coordinates yet, and ${missing === 1 ? 'is' : 'are'} not drawn here. ` +
        'Find them under Premises, in the Index.</p>' : '');
  const globe = globeApplies(sites);
  shownSites = sites; shownGlobe = globe;
  if (globe && ground) askTable();
  if (retell && ground) { retell = false; toldStop = ''; tellStop(); }
  const nets = netBundles(ix, where, A.DATA, sites, heardOf), joined = linksShown() && !fromAbove() ? nets.bundles : [];
  showNetKey('world', linkKey({ shown: linksShown(), globe: atGlobeStop(), at: ground?.at(), floor: fromAbove() ? inside || ground.at() : '', nets, joined, ix, where, nodes: A.DATA?.nodes, zones: A.DATA?.zones, routes: A.DATA?.routes, heard: heardOf }));
  const emptyNote = emptySiteNote(sites, ground?.at() || fanned);
  const linkLines = joined.map((l) => {
    const a = at.get(l.a), b = at.get(l.b);
    return a && b ? `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>` : '';
  }).join('');
  const netNote = netOn && !fromAbove() && !joined.some((l) => !l.way) && sites.length > 1
    ? '<p class="wm-note wm-note-net">No route on this map joins one site to another.</p>' : '';
  flat.innerHTML =
    `<svg class="wm-ground" width="${innerWidth}" height="${innerHeight}" aria-hidden="true"><g class="wm-lines">${lines}</g>` +
    `<g class="wm-ticks">${ticks}</g></svg>` +
    (linkLines ? `<svg class="wm-links" width="${innerWidth}" height="${innerHeight}" aria-hidden="true">${linkLines}</svg>` : '') +
    `${marks}${note}${netNote}${emptyNote}` +
    (() => {
      const s = ground ? null : sites.find((x) => x.id === fanned);
      if (!s) return '';
      const p = at.get(s.id);
      const left = side.get(s.id) === 'left';
      return fanFor(s, ` style="top:${(p.y + 30).toFixed(1)}px;${left ? `right:${(innerWidth - p.x + 14).toFixed(1)}px` : `left:${(p.x + 14).toFixed(1)}px`}"`);
    })();
  if (ground) {
    ground.resize();
    const watch = watchNow();
    ground.update(sites.map((s) => {
      const what = siteWhat(s);
      return { ...s, what: what.join(' · '), say: `${s.name}: ${what.join(', ')}.${tagSentence(s.id, A.signalsFeed)} Press to go down to it.`,
        watch: s.implied ? '' : siteWatch(watch, ix, where, s.id),
        kev: !s.implied && siteKev(ix, where, s.id),
        direct: Boolean(s.implied), blocks: s.implied ? [] : blocksOf(ix, s), frame: siteFrame(s, sites, above) };
    }), siteBounds(sites), { globe, top: topStop(), asking: tableDue && !wantSite && !inside && spreadKm(sites) < ONE_COUNTRY_KM });
    if (wantSite) {
      const to = wantSite; wantSite = '';
      if (ground.at() !== to && sites.some((x) => x.id === to)) { ground.toSite(to); return; }
    }
    if (inside && ground.at() !== siteOfBuilding(inside)) {
      if (sites.some((x) => x.id === siteOfBuilding(inside))) { ground.toSite(siteOfBuilding(inside)); return; }
      inside = ''; boxed = '';
    }
    const waited = Boolean(atSite) && heldAt === atSite;
    const spec = holdTree() ? null : coreSpec(sites, nets, { ground, atSite, unfolded, cardHere, inside, above, facing, splitView,
      openItem, openBuildings, openFolds, spread, linksShown, sayHung });
    ground.core(spec, pressTree, { still: waited });
    if (inside && spec?.box && boxed !== inside) { boxed = inside; ground.toBox(spec.box); }
    drawLinks({ ground, layer, globe, atGlobe: atGlobeStop, repaint: paint, focus: netFocus, event: NET_FOCUS, net: { ...nets, bundles: spec ? joined.filter((b) => b.a !== atSite && b.b !== atSite) : joined } });
  }
  paintFoot();
  paintPick();
}

layer?.addEventListener('click', (e) => {
  const item = e.target.closest('[data-fan-node]');
  if (item) {
    const n = (A.DATA?.nodes || []).find((x) => x && x.id === item.dataset.fanNode);
    if (n) { showCard(n); paint(); }
    return;
  }
  const open = e.target.closest('[data-open-site]');
  if (open) { openPremise(open.dataset.openSite); return; }
  const put = e.target.closest('[data-put-site]');
  if (put) { putAtSite(put, paint); return; }
  const site = e.target.closest('[data-site]');
  if (site?.dataset.site === HOME_SITE) { enterHome(); return; }
  if (site) {
    if (fanned === site.dataset.site) { fanned = ''; paint(); return; }
    fanned = site.dataset.site;
    paint();
    layer.querySelector('.wm-fan button')?.focus({ preventScroll: true });
    return;
  }
  if (fanned && !e.target.closest('.wm-fan')) { fanned = ''; paint(); return; }
  if (!ground?.at() || dragged || e.detail > 1 || e.target.closest('.wm-fan, button, a')) return;
  if (cardHere && A.cardOpen?.()) { shutCard(); paint(); } else goBack();
});
let downAt = null, dragged = false;
layer?.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; dragged = false; }, true);
layer?.addEventListener('pointerup', (e) => {
  dragged = Boolean(downAt) && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6;
  downAt = null;
}, true);
function foldSite() {
  shutCard();
  openBuildings = new Set(); openFolds = noFolds();
  unfolded = unfolded === atSite ? '' : atSite;
  paint();
}
addEventListener('atlas:site-crumb', (e) => {
  const id = String(e.detail?.id || '');
  if (!ground || groundFailed || A.PHONE || groundSeen(A.DATA) !== 'world') return;
  const { ix } = tree();
  if (ix.byId.get(id)?.level === 'floor') { shutCard(); lingerToPlan(); return; }
  if (ix.byId.get(id)?.level !== 'site') return;
  e.preventDefault();
  openPremise('', { exact: true });
  fanned = ''; inHome = false;
  arrive(id);
  atSite = '';
  ground.toSite(id);
  paint();
});
addEventListener('atlas:premise-out', (e) => {
  if (A.PHONE || groundFailed || groundSeen(A.DATA) !== 'world') return;
  const { ix } = tree();
  const id = String(e.detail?.id || '');
  const b = lineage(ix, id).find((x) => ix.byId.get(x)?.level === 'building');
  if (!b || b === id) return;
  e.preventDefault();
  openPremise(b, { exact: true });
});
addEventListener('atlas:scene-place', (e) => {
  const key = String(e.detail?.place || '');
  if (!key.startsWith('@') || !ground || groundFailed || layer.hidden) return;
  const { ix } = tree();
  const site = lineage(ix, key.slice(1))[0];
  if (!site || ix.byId.get(site)?.level !== 'site' || site === ground.at()) return;
  fanned = ''; inHome = false;
  ground.toSite(site);
});
let wanted = '';
addEventListener('atlas:find-node', (e) => {
  const id = String(e.detail?.id || '');
  if (!id || !ground || groundFailed || A.PHONE || groundSeen(A.DATA) !== 'world') return;
  const { ix, where } = tree();
  const site = lineage(ix, where.get(id))[0];
  if (!site || ix.byId.get(site)?.level !== 'site') return;
  e.preventDefault();
  if (A.VIEW !== 'map') A.setView?.('map', { remember: true });
  if (premiseScope()) openPremise('', { exact: true });
  if (!cardHere || inside || above || atSite !== site || openItem === id) shutCard();
  fanned = ''; inHome = false;
  if ((inside || above) && atSite === site) { ringAgain(site); pressTree('item', id); return; }
  inside = ''; boxed = '';
  if (ground.at() === site && atSite === site) { pressTree('item', id); return; }
  wanted = id;
  atSite = '';
  paint();
  ground.toSite(site);
});
addEventListener('atlas:watch', () => paint());
addEventListener('atlas:kev', () => paint());
addEventListener('atlas:devices', () => paint());
const netAt = () => (atGlobeStop() ? 'globe' : fromAbove() ? 'floor' : 'site');
const looksDown = () => netAt() === 'site' && Boolean(ground?.at()) && shownSites.length === 1 && buildingsUnder(tree().ix, ground.at()).length < 2;
function setNet(where, on) { if (where === 'globe') globeLinksOff = !on; else if (where === 'floor') floorNet = on; else netOn = on; }
let lent = 'site';
addEventListener('atlas:world-net', (e) => {
  const want = e.detail?.want; if (want) lent = netAt();
  if (want !== undefined) setNet(lent, want); else if (looksDown()) { floorNet = true; flip(); } else setNet(netAt(), !linksShown());
  paint(); dispatchEvent(new CustomEvent('atlas:world', { detail: { open: !layer.hidden } })); });
let turnOn = false;
const dressTilt = tiltButton($('btn-tilt'), {
  state: () => ({ site: Boolean(ground?.at()), above: fromAbove(), now: ground?.angle() }), flip,
  changed: () => { if (ground?.at() && !fromAbove()) ringAgain(ground.at()); },
});
function dressColumn(turning) {
  if (turning !== undefined) turnOn = turning;
  const world = Boolean(layer && !layer.hidden);
  const net = $('btn-net'), rot = $('btn-rotate');
  net?.classList.toggle('lit', world ? linksShown() : Boolean(A.netOn?.()));
  net?.setAttribute('title', !world ? 'Show the network layer (N)'
    : fromAbove() ? `${linksShown() ? 'Hide' : 'Show'} the routes between hosts here`
    : looksDown() ? 'Look straight down on the routes between hosts here' : `${atGlobeStop() && linksShown() ? 'Hide' : 'Show'} the links between sites`);
  rot?.classList.toggle('lit', world && turnOn);
  dressTilt({ site: world && Boolean(ground?.at()), above: fromAbove() });
  for (const id of ['btn-zoom-in', 'btn-zoom-out', 'btn-rotate', 'btn-fit']) { const b = $(id); if (b) b.disabled = world && !ground; }
  rot?.setAttribute('aria-pressed', String(world && turnOn));
}
addEventListener('atlas:world-zoom', (e) => {
  if (!ground || layer.hidden) return;
  ground.zoomBy(Number(e.detail?.dir) || 1);
});
addEventListener('atlas:world-rotate', () => {
  if (!ground || layer.hidden) return;
  ground.turn();
});
const { paintFoot, paintPick, picking, dropPick } = siteTools({ layer, now: () => ({ ground, atSite }), ringAgain });

addEventListener('atlas:ground-seen', () => { paint(); A.measureWorld?.(); });

addEventListener('atlas:top', () => {
  fanned = ''; inHome = false;
  arrive('');
  atSite = '';
  if (ground) ground.toAll(); else paint();
});
addEventListener('atlas:admin-stop', (e) => {
  if (!ground || groundFailed || !layer || layer.hidden || !tableNow()) return;
  toldStop = '';
  const key = String(e.detail?.key || '');
  if (key) { goFrame(key); return; }
  fanned = ''; inHome = false;
  arrive('');
  ground.toAll();
});

for (const ev of ['atlas:data', 'atlas:premise', 'atlas:view', TAGS_CHANGED, 'resize']) addEventListener(ev, paint);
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
  if (picking()) {
    e.preventDefault();
    e.stopImmediatePropagation();
    dropPick();
    return;
  }
  if (A.sceneOpen || A.cardOpen?.() || document.getElementById('palette')?.classList.contains('open')
    || document.querySelector('.ov-up-detail') || document.body.classList.contains('ov-band-up')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .pm-menu')) return;
  const took = dressTilt.shut() || goBack();
  if (!took && !fanned) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (took) return;
  const was = fanned;
  fanned = '';
  paint();
  layer.querySelector(`[data-site="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
}, true);

addEventListener('atlas:world-layer', (e) => ground?.shown(e.detail.id, e.detail.on));

addEventListener('atlas:site-2d', (e) => {
  const id = String(e.detail?.id || '');
  if (!id || !tree().ix.byId.has(id)) return;
  shutCard();
  openPremise(id, { exact: true });
});
