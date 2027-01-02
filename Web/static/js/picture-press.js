
import { A, $ } from './config.js';
import { geoAt, adminAtOf } from './region-model.js';
import { groundSeen, worldSites } from './worldmap-model.js';
import { premiseIndex, standsAt } from './premises-model.js';
import { premiseScope } from './premises.js';
import { hasAdminRegion, regionBusy, regionOpen } from './regions.js';
import { adminNow } from './admin.js';
import { landKey, underTop } from './admin-stop-model.js';
import { picture } from './picture-state.js';

const SECOND_MS = 240;
const viewport = $('viewport'), stage = $('stage');

let sitesOf = { data: null, sites: [] };
function sites() {
  if (sitesOf.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    sitesOf = { data: A.DATA, sites: worldSites(ix, standsAt(A.DATA, ix), A.DATA.nodes) };
  }
  return sitesOf.sites;
}

function keyAt(x, y) {
  if (!A.DATA || A.PHONE || A.VIEW !== 'map' || A.editMode || !A.cam || !A.MAPW) return '';
  if (groundSeen(A.DATA) !== 'picture' || premiseScope() || regionBusy() || stage.getAnimations().length) return '';
  const table = adminNow();
  if (!table) return '';
  const p = geoAt(A.inRegion?.() ? picture.region?.geo : picture.geo,
    ((x - A.cam.x) / (A.MAPW * A.cam.k)) * 100, ((y - A.cam.y) / (A.MAPH * A.cam.k)) * 100);
  if (!p) return '';
  const key = landKey(table, adminAtOf(regionOpen())?.key || '', p.lat, p.lon);
  return key && hasAdminRegion(key) && underTop(table, key, '', sites()) ? key : '';
}

const bare = (e) => e.target === viewport || e.target instanceof HTMLImageElement;
const over = () => Boolean(A.cardOpen?.() || picture.ringUp?.() || A.sceneOpen || document.querySelector('.view-menu.open, .pm-menu:not([hidden])'));
let clean = false, due = 0;
const callOff = () => clearTimeout(due);
addEventListener('pointerdown', () => { callOff(); clean = !over(); }, true);
addEventListener('wheel', callOff, { capture: true, passive: true });
viewport?.addEventListener('pointermove', () => { if (viewport.classList.contains('dragging')) clean = false; }, { passive: true });
viewport?.addEventListener('click', (e) => {
  callOff();
  if (!bare(e) || e.detail > 1 || !clean) return;
  const x = e.clientX, y = e.clientY, key = keyAt(x, y);
  if (!key) return;
  due = setTimeout(() => {
    if (!over() && keyAt(x, y) === key) dispatchEvent(new CustomEvent('atlas:admin-stop', { detail: { key } }));
  }, SECOND_MS);
}, true);

let seen = null;
viewport?.addEventListener('pointermove', (e) => {
  const first = !seen;
  seen = e;
  if (first) requestAnimationFrame(() => {
    const at = seen;
    seen = null;
    viewport.classList.toggle('press-land', at.pointerType === 'mouse' && !at.buttons && bare(at) && Boolean(keyAt(at.clientX, at.clientY)));
  });
}, { passive: true });
