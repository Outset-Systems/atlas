
import { A, $, esc, canAdminWrite, stateOf } from './config.js';
import { heardOf } from './unheard.js';
import {
  boxesOn, crumbLabel, crumbs, descend, hashWithPremise, hiddenAt, leaveTo, lineage, ownHolders,
  planSpots, premiseFromHash, premiseIndex, premiseOfPlan, schematic, standsAt, under,
  floorStack, floorStep, boxFor, boxStop, castAt, manySites, showsByCollection, levelOf, drawnPlans, DRAWN,
  menuRows, zoomRungs, crumbDoes, siteApart, headLooks, zoomGoes, zoomLooks, placeLine, withHeadings,
} from './premises-model.js';
import { floorKey, describe } from './keys-model.js';
import { globeApplies, groundOf, groundSeen, worldSites } from './worldmap-model.js';

const SCOPE_KEY = 'atlas.premise';
const bar = $('premise-bar');
const barLine = $('pm-trail');
const sheet = $('premise-sheet');
const announce = $('premise-announce');

let scope = '';
try { scope = localStorage.getItem(SCOPE_KEY) || ''; } catch {   }
function keepScope(id) {
  try { if (id) localStorage.setItem(SCOPE_KEY, id); else localStorage.removeItem(SCOPE_KEY); } catch {   }
}
let menuOpen = false;
let sheetAt = '';


let read = { data: null, ix: null, where: null, own: null, via: null, drawn: [], sites: null };
function tree() {
  if (read.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    const where = standsAt(A.DATA, ix);
    read = { data: A.DATA, ix, where, own: ownHolders(where), via: showsByCollection(A.DATA),
      drawn: ix.size ? drawnPlans(A.DATA, ix) : [], sites: null };
  }
  return read;
}
function mapSites() {
  const r = tree();
  r.sites ??= r.ix.size ? worldSites(r.ix, r.where, A.DATA?.nodes) : [];
  return r.sites;
}

let placeKit = null, placeAsked = false;
let placeStop = { key: '', country: '', state: '', site: '' };
const farApart = () => !A.PHONE && Boolean(A.DATA) && globeApplies(mapSites());
function askPlaces() {
  if (placeAsked || !farApart()) return;
  placeAsked = true;
  Promise.all([import('./admin.js'), import('./admin-model.js')])
    .then(([a, m]) => { placeKit = { ...a, ...m }; return a.adminTable(); })
    .then((t) => {
      if (!t) return;
      paintBar();
      dispatchEvent(new CustomEvent('atlas:admin-table'));
    })
    .catch(() => {   });
}
export function placeTable() {
  if (!farApart()) return null;
  askPlaces();
  return placeKit?.adminNow() || null;
}
addEventListener('atlas:admin-at', (e) => {
  const d = e.detail || {};
  if (d.ground === 'picture') return;
  placeStop = { key: String(d.key || ''), country: String(d.country || ''), state: String(d.state || ''), site: String(d.site || ''), top: String(d.top || '') };
  paintBar();
});
function placeNow() {
  const none = { rungs: [], out: null };
  if (A.PHONE || !document.body.classList.contains('world-open') || groundSeen(A.DATA) !== 'world') return none;
  const t = placeTable();
  if (!t) return none;
  return placeLine(placeStop, (k) => placeKit.adminName(t, k), (k) => placeKit.adminUp(t, k, {}));
}
const PLACE_SEP = '<span class="rl-sep" aria-hidden="true">›</span>';
function placeHtml(place, more) {
  if (!place.rungs.length) return '';
  return place.rungs.map((r) => `<button type="button" class="${r.here ? 'rl-crumb rl-here' : 'rl-crumb'}" data-admin="${esc(r.key)}"` +
    `${r.here ? ' aria-current="location"' : ''} title="${esc(`${r.name}, from above`)}">${esc(r.name)}</button>`).join(PLACE_SEP) +
    (more ? PLACE_SEP : '');
}
function placeOutHtml(place) {
  return place.out === null ? ''
    : `<button type="button" class="rl-crumb pm-out" data-admin-out="${esc(place.out)}" title="Back out (Esc)" aria-label="Back out">✕</button>`;
}
let placeAsk = 0;
addEventListener('atlas:top', () => { placeAsk++; });
export async function goAdminStop(key) {
  if (!key) return;
  const ask = ++placeAsk;
  A.closeCard?.();
  const hadPremise = Boolean(premiseScope());
  if (hadPremise) openPremise('', { exact: true });
  if (groundSeen(A.DATA) === 'picture') {
    const { hasAdminRegion } = await import('./regions.js');
    if (ask !== placeAsk) return;
    if (hasAdminRegion(key)) { dispatchEvent(new CustomEvent('atlas:admin-stop', { detail: { key } })); return; }
    if (!hadPremise && A.inRegion?.()) A.leaveToMap?.();
    dispatchEvent(new CustomEvent('atlas:see-ground', { detail: { ground: 'world' } }));
    placeStop = { key: '', country: '', state: '', site: '' };
  } else if (!hadPremise && A.inRegion?.()) A.leaveToMap?.();
  stopOnWorld(key, ask);
}
function stopOnWorld(key, ask, tries = 0) {
  if (ask !== placeAsk || groundSeen(A.DATA) !== 'world') return;
  dispatchEvent(new CustomEvent('atlas:admin-stop', { detail: { key } }));
  if (placeStop.key === key || tries >= 30) return;
  setTimeout(() => stopOnWorld(key, ask, tries + 1), 150);
}

export function premiseScope() {
  const { ix } = tree();
  return scope && ix?.byId.has(scope) ? scope : '';
}

let stoodAt = '';
export function standAt(siteId) {
  const next = siteId && tree().ix?.byId.has(siteId) ? siteId : '';
  if (next === stoodAt) return;
  stoodAt = next;
  paintBar();
  if (!premiseScope()) dispatchEvent(new CustomEvent('atlas:premise', { detail: { id: '', stood: next } }));
}
let stoodIn = '';
let stoodSheet = false, sheetWanted = '';
export function sheetFor(buildingId) {
  if (buildingId && buildingId === stoodIn) { stoodSheet = true; sheetWanted = ''; paintBar(); paintSheet(); return; }
  sheetWanted = buildingId || '';
}
export function standIn(buildingId) {
  const next = buildingId && tree().ix?.byId.get(buildingId)?.level === 'building' ? buildingId : '';
  if (next === stoodIn) return;
  stoodIn = next;
  stoodSheet = Boolean(next) && sheetWanted === next;
  if (next) sheetWanted = '';
  paintBar();
  paintSheet();
  if (!premiseScope()) dispatchEvent(new CustomEvent('atlas:premise', { detail: { id: '', stood: next || stoodAt } }));
}
let homeName = '', homeIn = false;
export function standHome(name, inside) {
  const next = String(name || '');
  if (next === homeName && Boolean(inside) === homeIn) return;
  homeName = next; homeIn = Boolean(inside);
  paintBar();
}
const listScope = () => premiseScope() || (stoodIn && tree().ix?.byId.has(stoodIn) ? stoodIn : '') ||
  (stoodAt && tree().ix?.byId.has(stoodAt) ? stoodAt : '');

export function scopeHolds(id) {
  const at = listScope();
  if (!at) return true;
  const { ix, where } = tree();
  return under(ix, where.get(id), at);
}
export function scopeHoldsPremise(pid) {
  const at = listScope();
  return !at || under(tree().ix, pid, at);
}
export function sitesAtTop() {
  const { ix, where } = tree();
  if (listScope() || !ix.size || !manySites(ix)) return [];
  return ix.tops.filter((p) => p.level === 'site').map((p) => ({
    id: p.id, name: p.name || p.id, holds: (id) => under(ix, where.get(id), p.id) }));
}
export function siteOf(id) {
  const { ix, where } = tree();
  const top = ix.byId.get(lineage(ix, where.get(id))[0]);
  return top ? { id: top.id, name: top.name || top.id } : null;
}
export function siteOfPremise(pid) {
  const { ix } = tree();
  if (!pid || !ix?.byId.has(pid)) return null;
  const top = ix.byId.get(lineage(ix, pid)[0]);
  return top?.level === 'site' ? { id: top.id, name: top.name || top.id } : null;
}
export function revealPlace(id) {
  const { ix, where, via } = tree();
  const n = (A.DATA?.nodes || []).find((x) => x && x.id === id);
  if (!n || !ix.size || !hiddenAt(ix, where, n, premiseScope(), via)) return false;
  const at = where.get(id);
  const to = levelOf(n, via) === 'floor' ? at : lineage(ix, at)[0];
  if (!to) return false;
  openPremise(to, { exact: true });
  return true;
}
export function scopeName() {
  const at = listScope();
  const p = at ? tree().ix.byId.get(at) : null;
  return p ? p.name || p.id : '';
}

export function hiddenByPremise(n) {
  const { ix, where, via } = tree();
  return ix.size ? hiddenAt(ix, where, n, premiseScope(), via) : false;
}


export function openPremise(id, { exact = false } = {}) {
  const { ix, own } = tree();
  let to = id && ix.byId.has(id) ? id : '';
  if (to && !exact) to = descend(ix, own, to);
  const was = premiseScope();
  const changed = to !== was;
  if (changed) planImages = null;
  scope = to;
  keepScope(to);
  writeHash(to);
  menuOpen = false;
  paint();
  if (changed) {
    const wasPlanless = Boolean(was) && !planAbove(was);
    followPlan(to, true);
    A.buildWorld?.();
    A.repaintSignals?.();
    framePlaces(to, wasPlanless);
    dispatchEvent(new CustomEvent('atlas:premise', { detail: { id: to } }));
    if (announce) {
      const p = ix.byId.get(to);
      announce.textContent = p ? `${p.name}, ${p.level}. Escape goes back out.` : 'Every premise.';
    }
  }
}

let goingTop = 0;
addEventListener('atlas:top', (e) => {
  if (!premiseScope()) return;
  e.preventDefault();
  goingTop = Date.now();
  openPremise('', { exact: true });
});

export function leavePremise() {
  const { ix, own } = tree();
  const at = premiseScope();
  if (!at) return false;
  if (!dispatchEvent(new CustomEvent('atlas:premise-out', { cancelable: true, detail: { id: at } }))) return true;
  openPremise(leaveTo(ix, own, at) || '', { exact: true });
  return true;
}

export function replaceHash(next) {
  if (next === location.hash.replace(/^#/, '')) return;
  try { history.replaceState(history.state, '', `${location.pathname}${location.search}${next ? `#${next}` : ''}`); } catch {   }
}
function writeHash(id) { replaceHash(hashWithPremise(location.hash, id || null)); }


let openRegion = () => {};
let regionOpen = () => '';
export function useRegions(doors) {
  openRegion = doors.open;
  regionOpen = doors.current;
}

function planAbove(id) {
  const { ix } = tree();
  for (const pid of lineage(ix, id).reverse()) {
    const region = premisePlan(pid);
    if (region) return { region, owner: pid };
  }
  return null;
}

let following = false;
function followPlan(id, stop = false) {
  const want = planAbove(id);
  const open = regionOpen();
  const go = (region) => {
    following = true;
    Promise.resolve(openRegion(region)).finally(() => { following = false; paint(); if (region && stop) settle(); });
  };
  if (want) { if (open !== want.region) go(want.region); else if (stop) settle(); return; }
  if (open && premiseOfPlan(tree().ix, open)) go(null);
}

function framePlaces(id, wasPlanless) {
  if (!A.MAPW || !A.glideTo || A.PHONE) return;
  if (!id) { if (wasPlanless && !regionOpen()) A.home?.(true); return; }
  if (planAbove(id)) return;
  const shown = (A.DATA?.nodes || []).filter((n) => n && !n.off_map && Number.isFinite(n.x) && Number.isFinite(n.y) && !hiddenByPremise(n));
  if (!shown.length) return;
  const xs = shown.map((n) => n.x), ys = shown.map((n) => n.y);
  const MIN = 14;
  const w = Math.max(MIN, Math.max(...xs) - Math.min(...xs)), h = Math.max(MIN, Math.max(...ys) - Math.min(...ys));
  const box = { x: (Math.min(...xs) + Math.max(...xs)) / 2 - w / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 - h / 2, w, h };
  const stop = boxStop(box, A.MAPW, A.MAPH, innerWidth, innerHeight, A.fitScale(), 150);
  if (stop) A.glideTo(stop.nx, stop.ny, stop.k);
}

function settle() {
  const at = premiseScope();
  const plan = at ? planAbove(at) : null;
  if (!plan || regionOpen() !== plan.region || !A.MAPW || !A.glideTo) return;
  const box = boxFor(tree().ix, plan.owner, at);
  const stop = box && boxStop(box, A.MAPW, A.MAPH, innerWidth, innerHeight, A.fitScale());
  if (stop) A.glideTo(stop.nx, stop.ny, stop.k);
  else A.home?.(true);
}

export function planFor(regionId, pins) {
  const { ix, where } = tree();
  const owner = ix.size ? premiseOfPlan(ix, regionId) : '';
  if (!owner) return null;
  return planSpots(ix, where, A.DATA?.nodes, owner, pins, (n) => Boolean(n._realOff ?? n.off_map),
    String(regionId).startsWith(DRAWN));
}

export function regionChanged(entered, left) {
  const { ix, own } = tree();
  if (!ix.size) return;
  const at = premiseScope();
  if (entered) {
    const owner = premiseOfPlan(ix, entered);
    if (owner && !under(ix, at, owner)) setScopeQuietly(owner);
    else paint();
    return;
  }
  if (following || Date.now() - goingTop < 4000) { paint(); return; }
  const owner = premiseOfPlan(ix, left);
  if (owner && at && under(ix, at, owner)) {
    if (!dispatchEvent(new CustomEvent('atlas:premise-out', { cancelable: true, detail: { id: owner } }))) return;
    const to = leaveTo(ix, own, owner) || '';
    setScopeQuietly(to);
    if (to && planAbove(to)) setTimeout(() => { if (premiseScope() === to && !regionOpen()) followPlan(to); }, 700);
  } else paint();
}

export function planInBuilding(regionId) {
  const { ix } = tree();
  const owner = premiseOfPlan(ix, regionId);
  return Boolean(owner) && lineage(ix, owner).some((x) => x !== owner && ix.byId.get(x)?.level === 'building');
}

function setScopeQuietly(id) {
  scope = id;
  keepScope(id);
  writeHash(id);
  paint();
  dispatchEvent(new CustomEvent('atlas:premise', { detail: { id } }));
}

export function premiseBoxes(regionId) {
  const { ix } = tree();
  const owner = ix.size && regionId ? premiseOfPlan(ix, regionId) : '';
  if (!owner) return [];
  return boxesOn(ix, owner).map(({ p, box, auto }) => {
    const el = document.createElement('div');
    el.className = `rg-frame pm-box${auto ? ' pm-box-auto' : ''}`;
    el.dataset.premise = p.id;
    el.style.left = box.x + '%';
    el.style.top = box.y + '%';
    el.style.width = box.w + '%';
    el.style.height = box.h + '%';
    el.innerHTML = `<button class="rg-tab" type="button" aria-label="Open ${esc(p.name || p.id)}">` +
      `<span class="rg-name">${esc(p.name || p.id)}</span></button>`;
    el.querySelector('.rg-tab').addEventListener('click', (e) => { e.stopPropagation(); openPremise(p.id); });
    return el;
  });
}

export function planRooms(regionId) {
  const { ix } = tree();
  const owner = ix.size && regionId ? premiseOfPlan(ix, regionId) : '';
  if (!owner) return [];
  return boxesOn(ix, owner).map(({ p, box, auto }) => ({ id: p.id, name: p.name || p.id, ...box, auto }));
}

export function paintPremiseBoxes(container) {
  const { ix, where } = tree();
  if (!ix.size || !container) return;
  const RANK = ['down', 'degraded', 'maintenance', 'unheard', 'healthy'];
  for (const el of container.querySelectorAll('.pm-box')) {
    const id = el.dataset.premise;
    const states = (A.DATA?.nodes || []).filter((n) => n && under(ix, where.get(n.id), id)).map((n) => heardOf(n.id));
    const worst = RANK.find((st) => states.includes(st));
    if (worst) el.dataset.state = worst; else delete el.dataset.state;
    el.classList.toggle('pm-box-here', id === premiseScope());
  }
}


const LEVEL_WORD = { site: 'Site', building: 'Building', floor: 'Floor', room: 'Room', desk: 'Desk' };

const unfolded = new Set();
function treeRows(ix) {
  return menuRows(ix, unfolded);
}
const foldWord = (row) => `${row.open ? 'Fold' : 'Unfold'} ${row.p.name || row.p.id}`;
function toggleFold(id) {
  if (unfolded.has(id)) unfolded.delete(id); else unfolded.add(id);
}

function paintBar() {
  if (!bar) return;
  const { ix, own } = tree();
  const overWorld = !A.PHONE && document.body.classList.contains('world-open') && !premiseScope();
  const at = premiseScope();
  const inHome = !at && Boolean(homeName) && homeIn;
  const atStop = overWorld && Boolean(stoodIn) && A.VIEW === 'map';
  const cl = document.body.classList;
  const bare = !A.PHONE && A.VIEW === 'map' && !at && !inHome && !atStop && !regionOpen() &&
    !cl.contains('in-sky') && !cl.contains('depths');
  const on = atStop || bare || (!overWorld && (A.PHONE ? Boolean(ix.size) : (Boolean(at) || inHome) && A.VIEW === 'map'));
  bar.hidden = !on;
  paintHead();
  document.body.classList.toggle('phone-premises', on && Boolean(A.PHONE));
  if (!on) return;
  const place = placeNow();
  if (bare) {
    const site = overWorld && stoodAt ? ix.byId.get(stoodAt) : null;
    barLine.innerHTML = zoomHtml() + placeHtml(place, site && !siteInBand()) + (site && !siteInBand()
      ? `<button type="button" class="rl-crumb rl-here" data-premise="${esc(site.id)}" aria-current="location" ` +
        `title="${esc(`${site.name || site.id}, from an angle`)}">${esc(site.name || site.id)}</button>` : '') + placeOutHtml(place);
    return;
  }
  if (atStop) {
    const b = ix.byId.get(stoodIn);
    const site = lineage(ix, stoodIn)[0] || '';
    const sep = '<span class="rl-sep" aria-hidden="true">›</span>';
    const floors = (ix.children.get(stoodIn) || []).filter((p) => p.level === 'floor');
    barLine.innerHTML = zoomHtml() + placeHtml(place, true) + (site && !siteInBand() ? `<button type="button" class="rl-crumb" data-premise="${esc(site)}">${esc(ix.byId.get(site)?.name || site)}</button>${sep}` : '') +
      `<button type="button" class="rl-crumb rl-here pm-fold" data-fold-stood aria-current="location" aria-expanded="${stoodSheet}" ` +
      `title="${stoodSheet ? 'Hide this, and see only the map' : 'Show what stands here'}">${esc(b?.name || stoodIn)}</button>` +
      (floors.length ? sep + floors.map((f) => `<button type="button" class="rl-crumb pm-floor" data-premise="${esc(f.id)}" ` +
        `title="${esc(`The plan of ${f.name || f.id}`)}">${esc(f.name || f.id)}</button>`).join('<span class="pm-dot" aria-hidden="true">·</span>') : '') +
      (site ? `<button type="button" class="rl-crumb pm-out" data-premise="${esc(site)}" title="Back to the site (Esc)" aria-label="Back to the site">✕</button>` : '');
    return;
  }
  const trail = at ? (A.PHONE ? crumbs(ix, own, at) : siteApart(crumbs(ix, own, at))) : [];
  const crumbHtml = trail.map((c, i) => {
    const last = i === trail.length - 1;
    const skipped = c.skipped.length
      ? ` title="${esc(`Opened through ${c.skipped.map((s) => s.name).join(', ')}`)}"` : '';
    const shut = sheetAt !== at;
    const sep = i || A.PHONE ? '<span class="rl-sep" aria-hidden="true">›</span>' : '';
    return sep + (last
      ? (A.PHONE
        ? `<span class="rl-crumb rl-here" aria-current="location"${skipped}>${esc(crumbLabel(c))}</span>`
        : crumbDoes({ level: ix.byId.get(c.id)?.level, here: true }) === 'hardware'
          ? `<button type="button" class="rl-crumb rl-here pm-hw" data-hardware aria-current="location" ` +
            `title="${esc(`The hardware on ${crumbLabel(c)}`)}">${esc(crumbLabel(c))}</button>`
          : `<button type="button" class="rl-crumb rl-here pm-fold" data-fold aria-current="location" aria-expanded="${!shut}"${
          skipped || ` title="${shut ? 'Show what stands here' : 'Hide this, and see only the map'}"`}>${esc(crumbLabel(c))}</button>`)
      : `<button type="button" class="rl-crumb" data-premise="${esc(c.id)}"${skipped}>${esc(crumbLabel(c))}</button>`);
  }).join('');
  const rows = treeRows(ix).filter((r) => r.shown).map((r) => {
    const { p, depth } = r;
    const twist = r.folds
      ? `<button type="button" class="pm-twist" data-fold-premise="${esc(p.id)}" aria-expanded="${r.open}" ` +
        `aria-label="${esc(foldWord(r))}"><span aria-hidden="true">›</span></button>`
      : '<span class="pm-twist pm-twist-none" aria-hidden="true"></span>';
    return `<div class="pm-line" style="--pm-depth:${depth}">${twist}` +
      `<button type="button" role="menuitem" class="pm-row" data-premise="${esc(p.id)}"` +
      `${p.id === at ? ' aria-current="true"' : ''}><span class="pm-name">${esc(p.name || p.id)}</span>` +
      `<span class="pm-level">${esc(LEVEL_WORD[p.level] || p.level || '')}</span></button></div>`;
  }).join('');
  const homeHtml = inHome
    ? `<span class="rl-crumb rl-here" aria-current="location">${esc(homeName)}</span>`
    : '';
  barLine.innerHTML =
    (A.PHONE ? `<button type="button" class="rl-crumb pm-open" aria-haspopup="menu" aria-expanded="${menuOpen}" ` +
      'aria-controls="premise-menu">Premises ▾</button>' : zoomHtml() + homeHtml) + crumbHtml +
    (at ? '<button type="button" class="rl-crumb pm-out" data-out title="Back out (Esc)" aria-label="Back out">✕</button>' : '') +
    (A.PHONE ? `<div class="pm-menu" id="premise-menu" role="menu"${menuOpen ? '' : ' hidden'}>` +
      `<button type="button" role="menuitem" class="pm-row" data-premise=""${at ? '' : ' aria-current="true"'}>` +
      '<span class="pm-name">Every premise</span></button>' + rows + '</div>' : '');
}

const ZOOM_GLYPH = {
  world: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5S9.5 5.8 12 3.5z"/>',
  picture: '<path d="M4 6.5l5-2 6 2 5-2v13l-5 2-6-2-5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
};
function zoomHtml() {
  if (A.PHONE) return '';
  const headed = document.body.classList.contains('chrome-rail');
  const seen = groundSeen(A.DATA);
  const rungs = zoomRungs(seen, { headed });
  const where = { seen, atTop: !premiseScope() && !A.inRegion?.(), headInBar: Boolean($('scene-home')?.closest('#premise-bar')) };
  return '<span class="pm-zooms">' + rungs.map((z) => {
    const look = rungs.length === 1 ? zoomLooks(z.key, where) : { glyph: z.key, pressed: z.pressed };
    const word = zoomRungs(seen).find((r) => r.key === look.glyph).word;
    return `<button type="button" class="pm-zoom" data-zoom="${z.key}" aria-pressed="${look.pressed}" title="${esc(word)}" aria-label="${esc(word)}">` +
      '<svg class="ci-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" ' +
      `stroke-linejoin="round" aria-hidden="true">${ZOOM_GLYPH[look.glyph]}</svg></button>`;
  }).join('') + '</span>';
}
function goZoom(key) {
  key = zoomGoes(key, { seen: groundSeen(A.DATA), atTop: !premiseScope() && !A.inRegion?.() });
  if (key !== groundSeen(A.DATA)) dispatchEvent(new CustomEvent('atlas:see-ground', { detail: { ground: key } }));
  A.closeCard?.();
  const leaving = Boolean(premiseScope() || A.inRegion?.());
  if (premiseScope()) openPremise('', { exact: true });
  if (A.inRegion?.()) A.leaveToMap?.();
  if (key === 'world') dispatchEvent(new CustomEvent('atlas:top', { cancelable: true }));
  else if (leaving) setTimeout(() => { if (!premiseScope() && !A.inRegion?.()) A.home?.(true); }, 900);
  else A.home?.(true);
  paintBar();
}
function showHardware() {
  A.closeAllScenes?.();
  A.setSceneActive?.('rack');
  A.openReliquary?.();
}
addEventListener('atlas:ground-seen', () => paintBar());

const HEAD_GLYPHS =
  '<svg class="pm-head-glyph pm-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ZOOM_GLYPH.world}</svg>` +
  '<svg class="pm-head-glyph pm-mark" viewBox="0 0 24 24" aria-hidden="true">' +
  '<circle class="pm-ring" cx="11" cy="13" r="7.5" pathLength="360"/><circle class="pm-dot" cx="18.5" cy="5.5" r="3"/></svg>';
function headed() { return Boolean($('scene-home')?.closest('#premise-bar')); }
function paintHead() {
  const sceneHome = $('scene-home');
  const btn = sceneHome?.querySelector('.scene[data-scene="atlas"]');
  if (!btn) return;
  if (!btn.querySelector('.pm-head-glyph')) btn.insertAdjacentHTML('afterbegin', HEAD_GLYPHS);
  const look = headLooks(groundSeen(A.DATA));
  sceneHome.dataset.ground = look.glyph;
  if (headed()) { btn.title = look.word; btn.setAttribute('aria-label', look.word); }
  else { btn.title = headLooks('world').word; btn.removeAttribute('aria-label'); }
}
addEventListener('atlas:home-seat', () => { paintBar(); paintHead(); });
const sceneHome = $('scene-home');
sceneHome?.addEventListener('click', (e) => {
  if (!headed() || !e.target.closest?.('.scene[data-scene="atlas"]')) return;
  if (headLooks(groundSeen(A.DATA)).does !== 'world') return;
  e.stopImmediatePropagation();
  e.preventDefault();
  goZoom('world');
}, true);

export function premiseList() {
  const { ix } = tree();
  if (!ix?.size) return [];
  const rows = menuRows(ix, new Set(ix.byId.keys())).map(({ p, depth }) => ({
    id: p.id, name: p.name || p.id, level: p.level || '', word: LEVEL_WORD[p.level] || '', kind: p.kind || '', depth,
    within: [ix.byId.get(ix.parentOf(p.id))?.name, ix.byId.get(lineage(ix, p.id)[0])?.name].filter(Boolean).join(', '),
  }));
  const t = placeTable();
  return t ? withHeadings(rows, placeKit.adminGroups(t, mapSites())) : rows;
}
addEventListener('atlas:premise-pick', (e) => { placeAsk++; openPremise(String(e.detail?.id || '')); });

export function openOnWorld(id) {
  if (crumbDoes({ level: tree().ix.byId.get(id)?.level, seen: groundSeen(A.DATA) }) !== 'world') return false;
  dispatchEvent(new CustomEvent('atlas:see-ground', { detail: { ground: 'world' } }));
  openPremise(id, { exact: true });
  return true;
}

bar?.addEventListener('click', (e) => {
  placeAsk++;
  if (e.target.closest('.pm-open')) {
    menuOpen = !menuOpen;
    paintBar();
    if (menuOpen) bar.querySelector('.pm-menu [aria-current="true"], .pm-menu .pm-row')?.focus();
    return;
  }
  const zoom = e.target.closest('[data-zoom]');
  if (zoom) { goZoom(zoom.dataset.zoom); return; }
  if (e.target.closest('[data-hardware]')) { showHardware(); return; }
  if (e.target.closest('[data-out]')) { leavePremise(); return; }
  const rung = e.target.closest('[data-admin], [data-admin-out]');
  if (rung) {
    dispatchEvent(new CustomEvent('atlas:admin-stop', { detail: { key: rung.dataset.admin ?? rung.dataset.adminOut ?? '' } }));
    return;
  }
  const twist = e.target.closest('[data-fold-premise]');
  if (twist) {
    const id = twist.dataset.foldPremise;
    toggleFold(id);
    paintBar();
    bar.querySelector(`[data-fold-premise="${CSS.escape(id)}"]`)?.focus();
    return;
  }
  if (e.target.closest('[data-fold-stood]')) {
    stoodSheet = !stoodSheet;
    paintBar(); paintSheet();
    bar.querySelector('[data-fold-stood]')?.focus({ preventScroll: true });
    return;
  }
  if (e.target.closest('[data-fold]')) {
    sheetAt = sheetAt === premiseScope() ? '' : premiseScope();
    paint();
    bar.querySelector('[data-fold]')?.focus({ preventScroll: true });
    return;
  }
  const row = e.target.closest('[data-premise]');
  if (!row) return;
  const crumb = row.classList.contains('rl-crumb');
  if (crumb && openOnWorld(row.dataset.premise)) return;
  if (crumb && !dispatchEvent(new CustomEvent('atlas:site-crumb', { cancelable: true, detail: { id: row.dataset.premise } }))) return;
  openPremise(row.dataset.premise, { exact: crumb });
});
bar?.addEventListener('keydown', (e) => {
  if (!menuOpen) return;
  const items = [...bar.querySelectorAll('.pm-menu .pm-row')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(0, i - 1)]?.focus(); }
  else if (e.key === 'Escape') { e.stopPropagation(); menuOpen = false; paintBar(); bar.querySelector('.pm-open')?.focus(); }
});
addEventListener('pointerdown', (e) => {
  if (menuOpen && bar && !bar.contains(e.target)) { menuOpen = false; paintBar(); }
});


const DOT = { down: 'h-down', degraded: 'h-degraded', healthy: 'h-up', maintenance: 'h-maint' };

export function premisePlan(id) {
  const p = tree().ix.byId.get(id);
  const region = p && typeof p.region === 'string' ? p.region : '';
  if (region && (A.DATA?.regions || []).some((r) => r && r.id === region)) return region;
  return tree().drawn.some((r) => r.premise === id) ? DRAWN + id : '';
}

export function stoodNow() {
  return stoodIn || stoodAt || '';
}

export function siteInBand() {
  const root = document.documentElement;
  return root.dataset.shell === 'rails' && root.dataset.band !== 'folded' &&
    document.body.classList.contains('chrome-rail') && Boolean($('cs-band'));
}

export function walkedByPremises() {
  return Boolean(tree().ix?.size);
}

export function drawnPlansNow() { return tree().drawn; }

function paintSheet() {
  if (!sheet) return;
  const open = premiseScope();
  const stood = !open && stoodSheet && stoodIn && !A.PHONE && document.body.classList.contains('world-open') ? stoodIn : '';
  const at = open || stood;
  const plan = open ? planAbove(open) : null;
  const { ix, where, via } = tree();
  const cl = document.body.classList;
  const everySite = !at && ix.size > 0 && manySites(ix) && !cl.contains('world-open') && !regionOpen() &&
    groundOf(A.DATA) !== 'world' &&
    !cl.contains('in-sky') && !cl.contains('depths') && !A.cardOpen?.() && !A.PHONE;
  if (sheetAt && sheetAt !== at) sheetAt = '';
  const on = A.VIEW === 'map' &&
    (everySite || Boolean(stood) || (Boolean(at) && sheetAt === at && !(plan && regionOpen() === plan.region)));
  sheet.hidden = !on;
  if (!on) return;
  const p = at ? ix.byId.get(at) : { level: '', name: 'Every site', id: '' };
  const { kids } = schematic(ix, where, A.DATA?.nodes, at, heardOf);
  const cast = at ? castAt(ix, where, A.DATA?.nodes, at, via, stateOf) : [];
  const tiles = kids.map((k) => {
    const dot = k.worst ? `<span class="svc-health ${DOT[k.worst]}" aria-hidden="true"></span>` : '';
    const trouble = k.trouble ? ` · ${k.trouble} in trouble` : '';
    const unheard = k.unheard ? ` · ${k.unheard} not heard` : '';
    return `<button type="button" class="pm-tile" data-premise="${esc(k.id)}">` +
      `<span class="pm-tile-level">${esc(LEVEL_WORD[k.level] || k.level)}${k.kind ? ` · ${esc(k.kind)}` : ''}</span>` +
      `<span class="pm-tile-name">${dot}${esc(k.name)}</span>` +
      `<span class="pm-tile-n">${k.count} ${k.count === 1 ? 'host' : 'hosts'}${esc(trouble + unheard)}</span></button>`;
  }).join('');
  const places = cast.map((g) => `<h3 class="pm-sub">${esc(g.title)}</h3><ul class="pm-places">${g.items.map((n) => {
    const dot = n.state && DOT[n.state] ? `<span class="svc-health ${DOT[n.state]}" aria-hidden="true"></span>` : '<span class="pm-dot-none" aria-hidden="true"></span>';
    const services = n.services.length ? `<span class="pm-place-svc">${esc(n.services.slice(0, 4).join(' · '))}${n.services.length > 4 ? ` +${n.services.length - 4}` : ''}</span>` : '';
    return `<li><button type="button" class="pm-place" data-node="${esc(n.id)}">${dot}` +
      `<span class="pm-place-name">${esc(n.name)}</span>` +
      `<span class="pm-place-what">${esc(String(n.what).replace(/-/g, ' '))}</span>${services}</button></li>`;
  }).join('')}</ul>`).join('');
  sheet.innerHTML =
    `<header class="pm-head"><span class="pm-head-level">${esc(LEVEL_WORD[p.level] || p.level)}${p.kind ? ` · ${esc(p.kind)}` : ''}</span>` +
    `<h2 class="pm-head-name">${esc(p.name || p.id)}</h2>` +
    (p.address ? `<p class="pm-head-note">${esc(p.address)}</p>` : '') +
    (open && canAdminWrite() && A.editorReady?.() ? planDoor() : '') + '</header>' +
    (kids.length ? `<div class="pm-tiles">${tiles}</div>` : '') +
    places +
    (!kids.length && !cast.length ? '<p class="pm-empty">Nothing stands here yet.</p>' : '');
}

let planImages = null;
function planDoor() {
  if (!planImages) {
    return '<div class="pm-plan"><button type="button" class="dsk-btn dsk-btn-sm" data-plan="ask">Give it a plan…</button></div>';
  }
  if (!planImages.length) return '<div class="pm-plan"><span class="pm-head-note">Upload a picture first (MAP EDITOR › Pictures).</span></div>';
  return '<div class="pm-plan"><select class="dsk-input" id="pm-plan-pick" aria-label="The picture">' +
    planImages.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('') + '</select>' +
    '<button type="button" class="dsk-btn dsk-btn-sm dsk-btn-go" data-plan="save">Make it the plan</button>' +
    '<button type="button" class="dsk-btn dsk-btn-sm" data-plan="cancel">Cancel</button></div>';
}
async function planPress(what) {
  if (what === 'cancel') { planImages = null; paintSheet(); return; }
  const { Editor } = await import('./editor/index.js');
  if (what === 'ask') {
    try { planImages = ((await Editor.mapArt()).images || []).map((i) => i?.name).filter(Boolean); } catch { planImages = []; }
    paintSheet();
    return;
  }
  const at = premiseScope();
  const p = tree().ix.byId.get(at);
  const map = $('pm-plan-pick')?.value;
  if (!p || !map) return;
  await Editor.load();
  const taken = new Set((Editor.data?.regions || []).map((r) => r?.id));
  let id = `${at}-plan`;
  for (let n = 2; taken.has(id); n++) id = `${at}-plan-${n}`;
  try {
    await Editor.apply([
      { op: 'insert', section: 'regions', body: { id, name: p.name || at, map, standalone: true, auto: false,
        x: 0, y: 0, w: 100, h: 100 } },
      { op: 'upsert', section: 'premises', id: at, body: { region: id } },
    ], `a plan for ${p.name || at}`);
    planImages = null;
    A.showToast?.(`${p.name || at} has a plan.`);
    followPlan(at);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
  }
}

sheet?.addEventListener('click', (e) => {
  const plan = e.target.closest('[data-plan]');
  if (plan) { planPress(plan.dataset.plan); return; }
  const tile = e.target.closest('.pm-tile');
  if (tile) { openPremise(tile.dataset.premise); return; }
  const place = e.target.closest('.pm-place');
  if (!place) return;
  const n = (A.DATA?.nodes || []).find((x) => x && x.id === place.dataset.node);
  if (n) A.openCard?.(n);
});


const floorsEl = $('floor-stack');
let floors = null;

function paintFloors() {
  if (!floorsEl) return;
  const { ix, where } = tree();
  const shown = Boolean(ix.size) && (A.PHONE || A.VIEW === 'map');
  floors = shown ? floorStack(ix, where, A.DATA?.nodes, premiseScope(), stateOf) : null;
  floorsEl.hidden = !floors;
  document.body.classList.toggle('has-floors', Boolean(floors));
  if (!floors) { floorsEl.replaceChildren(); document.body.style.removeProperty('--floors-h'); return; }
  const holder = ix.byId.get(floors.holder);
  floorsEl.setAttribute('aria-label', holder ? `Floors of ${holder.name || holder.id}` : 'Floors');
  floorsEl.innerHTML = floors.floors.map((f) => {
    const trouble = f.worst ? `, ${f.worst === 'down' ? 'something down' : 'something degraded'}` : '';
    return `<button type="button" class="chrome fs-floor${f.here ? ' fs-here' : ''}" data-floor="${esc(f.id)}"` +
      `${f.here ? ' aria-current="true"' : ''} title="${esc(f.name)}" aria-label="${esc(f.name + trouble)}">` +
      `<span class="fs-label">${esc(f.label)}</span>` +
      (f.worst ? `<span class="svc-health ${DOT[f.worst]} fs-dot" aria-hidden="true"></span>` : '') + '</button>';
  }).join('');
  document.body.style.setProperty('--floors-h', `${floorsEl.offsetHeight}px`);
}

function stepFloor(dir) {
  const to = floorStep(floors, dir);
  if (!to) return false;
  openPremise(to);
  floorsEl?.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
  return true;
}

floorsEl?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-floor]');
  if (b && b.dataset.floor !== floors?.at) openPremise(b.dataset.floor);
});
addEventListener('keydown', (e) => {
  const action = floorKey(describe(e), {
    floors: Boolean(floors), scene: !!A.sceneOpen, away: !A.PHONE && document.body.classList.contains('deck'),
  });
  if (!action) return;
  e.preventDefault();
  stepFloor(action === 'floor-up' ? 1 : -1);
});

function paint() {
  askPlaces();
  const open = regionOpen();
  document.body.classList.toggle('premise-plan-open', Boolean(open && tree().ix.size && premiseOfPlan(tree().ix, open)));
  paintBar();
  paintSheet();
  paintFloors();
}


addEventListener('atlas:data', () => {
  paint();
  const at = premiseScope();
  if (at && !document.body.classList.contains('pre')) followPlan(at);
});
addEventListener('atlas:view', () => { menuOpen = false; paint(); });
addEventListener('atlas:world', () => { paintBar(); paintSheet(); });
setInterval(() => {
  if (document.hidden) return;
  if (sheet && !sheet.hidden) paintSheet();
  if (floors) paintFloors();
}, 15000);
addEventListener('hashchange', () => {
  const asked = premiseFromHash(location.hash);
  if (asked !== null && asked !== premiseScope()) openPremise(asked);
});
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !premiseScope() || A.VIEW !== 'map') return;
  if (document.body.classList.contains('mrz-dragging')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .pm-menu')) return;
  if (A.sceneOpen || A.cardOpen?.() || A.glassOpen?.()) return;
  if (document.querySelector('#map-drawer.open, #index-drawer.open, #palette.open')) return;
  if (A.inRegion?.()) {
    const { ix } = tree();
    const owner = premiseOfPlan(ix, regionOpen());
    const at = premiseScope();
    if (!owner || at === owner || !under(ix, at, owner)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  leavePremise();
}, true);

function first() {
  const asked = premiseFromHash(location.hash);
  if (asked) scope = asked;
  if (A.DATA) {
    writeHash(premiseScope());
    paint();
    if (premiseScope()) dispatchEvent(new CustomEvent('atlas:premise', { detail: { id: premiseScope() } }));
  }
  const lifted = () => {
    if (document.body.classList.contains('pre')) { setTimeout(lifted, 250); return; }
    if (premiseScope()) followPlan(premiseScope(), true);
  };
  lifted();
}
addEventListener('atlas:data', function once() { removeEventListener('atlas:data', once); first(); });
