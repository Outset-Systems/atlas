
import { A, $, esc } from './config.js';
import {
  DRAWN, boxesOn, drawnPlans, headLooks, lineage, menuRows, ownHolders, planSpots, premiseIndex, premiseOfPlan,
  showsByCollection, standsAt, zoomLooks, zoomRungs,
} from './premises-model.js';
import { groundSeen, worldSites } from './worldmap-model.js';


let read = { data: null, ix: null, where: null, own: null, via: null, drawn: [], sites: null };
export function tree() {
  if (read.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    const where = standsAt(A.DATA, ix);
    read = { data: A.DATA, ix, where, own: ownHolders(where), via: showsByCollection(A.DATA),
      drawn: ix.size ? drawnPlans(A.DATA, ix) : [], sites: null };
  }
  return read;
}
export function mapSites() {
  const r = tree();
  r.sites ??= r.ix.size ? worldSites(r.ix, r.where, A.DATA?.nodes) : [];
  return r.sites;
}

const PLACE_SEP = '<span class="rl-sep" aria-hidden="true">›</span>';
export function placeHtml(place, more) {
  if (!place.rungs.length) return '';
  return place.rungs.map((r) => `<button type="button" class="${r.here ? 'rl-crumb rl-here' : 'rl-crumb'}" data-admin="${esc(r.key)}"` +
    `${r.here ? ' aria-current="location"' : ''} title="${esc(`${r.name}, from above`)}">${esc(r.name)}</button>`).join(PLACE_SEP) +
    (more ? PLACE_SEP : '');
}
export function placeOutHtml(place) {
  return place.out === null ? ''
    : `<button type="button" class="rl-crumb pm-out" data-admin-out="${esc(place.out)}" title="Back out (Esc)" aria-label="Back out">✕</button>`;
}

export function levelHtml(line) {
  return line.map((r) => (r.here ? `<span class="rl-crumb rl-here" aria-current="location">${esc(r.name)}</span>`
    : `<button type="button" class="rl-crumb" data-to="${esc(r.to)}">${esc(r.name)}</button>`)).join(PLACE_SEP);
}
export const LEVEL_OUT = '<button type="button" class="rl-crumb pm-out" data-to-out title="Back out (Esc)" aria-label="Back out">✕</button>';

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

export function planAbove(id) {
  const { ix } = tree();
  for (const pid of lineage(ix, id).reverse()) {
    const region = premisePlan(pid);
    if (region) return { region, owner: pid };
  }
  return null;
}

export function planFor(regionId, pins) {
  const { ix, where } = tree();
  const owner = ix.size ? premiseOfPlan(ix, regionId) : '';
  if (!owner) return null;
  return planSpots(ix, where, A.DATA?.nodes, owner, pins, (n) => Boolean(n._realOff ?? n.off_map),
    String(regionId).startsWith(DRAWN));
}

export function planInBuilding(regionId) {
  const { ix } = tree();
  const owner = premiseOfPlan(ix, regionId);
  return Boolean(owner) && lineage(ix, owner).some((x) => x !== owner && ix.byId.get(x)?.level === 'building');
}

export function planRooms(regionId) {
  const { ix } = tree();
  const owner = ix.size && regionId ? premiseOfPlan(ix, regionId) : '';
  if (!owner) return [];
  return boxesOn(ix, owner).map(({ p, box, auto }) => ({ id: p.id, name: p.name || p.id, ...box, auto }));
}

export const LEVEL_WORD = { site: 'Site', building: 'Building', floor: 'Floor', room: 'Room', desk: 'Desk' };

const unfolded = new Set();
export function treeRows(ix) {
  return menuRows(ix, unfolded);
}
export const foldWord = (row) => `${row.open ? 'Fold' : 'Unfold'} ${row.p.name || row.p.id}`;
export function toggleFold(id) {
  if (unfolded.has(id)) unfolded.delete(id); else unfolded.add(id);
}

const ZOOM_GLYPH = {
  world: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5S9.5 5.8 12 3.5z"/>',
  picture: '<path d="M4 6.5l5-2 6 2 5-2v13l-5 2-6-2-5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
};

export function zoomsHtml(seen, where) {
  const rungs = zoomRungs(seen, where);
  if (!rungs.length) return '';
  return '<span class="pm-zooms">' + rungs.map((z) => {
    const look = rungs.length === 1 ? zoomLooks(z.key, { seen, ...where }) : { glyph: z.key, pressed: z.pressed };
    const word = zoomRungs(seen).find((r) => r.key === look.glyph).word;
    return `<button type="button" class="pm-zoom" data-zoom="${z.key}" aria-pressed="${look.pressed}" title="${esc(word)}" aria-label="${esc(word)}">` +
      '<svg class="ci-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" ' +
      `stroke-linejoin="round" aria-hidden="true">${ZOOM_GLYPH[look.glyph]}</svg></button>`;
  }).join('') + '</span>';
}

const HEAD_GLYPHS =
  '<svg class="pm-head-glyph pm-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ZOOM_GLYPH.world}</svg>` +
  '<svg class="pm-head-glyph pm-mark" viewBox="0 0 24 24" aria-hidden="true">' +
  '<circle class="pm-ring" cx="11" cy="13" r="7.5" pathLength="360"/><circle class="pm-dot" cx="18.5" cy="5.5" r="3"/></svg>';
export function headed() { return Boolean($('scene-home')?.closest('#premise-bar')); }
export function paintHead() {
  const sceneHome = $('scene-home');
  const btn = sceneHome?.querySelector('.scene[data-scene="atlas"]');
  if (!btn) return;
  if (!btn.querySelector('.pm-head-glyph')) btn.insertAdjacentHTML('afterbegin', HEAD_GLYPHS);
  const look = headLooks(groundSeen(A.DATA));
  sceneHome.dataset.ground = look.glyph;
  if (headed()) { btn.title = look.word; btn.setAttribute('aria-label', look.word); }
  else { btn.title = headLooks('world').word; btn.removeAttribute('aria-label'); }
}

export const DOT = { down: 'h-down', degraded: 'h-degraded', healthy: 'h-up', maintenance: 'h-maint' };

export function premisePlan(id) {
  const p = tree().ix.byId.get(id);
  const region = p && typeof p.region === 'string' ? p.region : '';
  if (region && (A.DATA?.regions || []).some((r) => r && r.id === region)) return region;
  return tree().drawn.some((r) => r.premise === id) ? DRAWN + id : '';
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
