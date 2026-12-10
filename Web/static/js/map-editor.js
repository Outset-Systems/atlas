
import { A, $, esc, canAdminWrite, getJSON, sendJSON, mayEditMap } from './config.js';
import { boxContext, setZoomMapShown, zoomMaps } from './regions.js';
import { premiseIndex, premiseOfPlan } from './premises-model.js';
import { isCoordinates, isStreet, moveOf, newId } from './premises-edit-model.js';
import { drawPremises, paintPlaces, placesOf } from './map-premises.js';
import './map-stand.js';
import { GROUND_KEY, GROUNDS, groundCookie, groundOf, groundSeen } from './worldmap-model.js';
import { REMEMBER, remembered } from './editor/wizard-model.js';

const drawer = $('map-drawer');
const zoomList = $('med-zoom');
const WHY = 'Off here: it needs an admin, on an Atlas that takes changes.';

export const mapEditorOpen = () => Boolean(drawer?.classList.contains('open'));

export function openMapEditorAt(key) {
  if (!toggleMapEditor(true)) return false;
  const sec = drawer.querySelector(`.sp-sec[data-sec="${key}"]`);
  if (sec?.classList.contains('closed')) sec.querySelector('.sp-sub')?.click();
  sec?.scrollIntoView({ block: 'start' });
  return Boolean(sec);
}

export function toggleMapEditor(open) {
  if (!drawer) return false;
  let will = open ?? !mapEditorOpen();
  if (will && (A.PHONE || A.VIEW !== 'map')) will = false;
  if (will === mapEditorOpen()) return will;
  if (will) {
    A.buildCartographer?.();
    drawSetup({ fold: true });
    drawGround();
    drawSaved();
    drawUndo();
    drawZoomMaps();
    drawNames();
    drawPremises();
    kindForHere();
  }
  drawer.classList.toggle('open', will);
  drawer.setAttribute('aria-hidden', String(!will));
  document.body.classList.toggle('editor-open', will);
  if (will) drawer.querySelector('.sp-sub, input, button')?.focus({ preventScroll: true });
  else if (drawer.contains(document.activeElement)) document.activeElement.blur();
  dispatchEvent(new CustomEvent('atlas:map-editor-state', { detail: { open: will } }));
  return will;
}

async function saveToMap(build, { button = null, say = null } = {}) {
  if (button) button.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const plan = build(Editor.data);
    if (typeof plan === 'string') { if (say) say.textContent = plan; return null; }
    if (!plan || !plan.ops?.length) return null;
    await Editor.apply(plan.ops, plan.note || '');
    return true;
  } catch (err) {
    if (say) say.textContent = `Not saved: ${err.message || err}`;
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

const GROUND_SAY = $('med-ground-say')?.textContent || '';
function drawGround() {
  const pick = $('med-ground');
  const say = $('med-ground-say');
  if (!pick || !say) return;
  const now = groundOf(A.DATA);
  const can = mayEditMap();
  for (const box of pick.querySelectorAll('input[type="radio"]')) {
    box.checked = box.value === now;
    box.disabled = !can;
  }
  say.textContent = can ? GROUND_SAY : `${GROUND_SAY} ${WHY}`;
  const head = $('med-ground-head');
  if (head) head.textContent = now === 'world' ? '· the 3D map' : '· the 2D map';
  const build = $('med-build');
  if (build) {
    build.hidden = now !== 'world';
    $('med-build-q').disabled = !can;
    $('med-build-go').disabled = !can;
    drawStreets(can);
  }
  const pictures = $('med-pictures');
  if (pictures) pictures.hidden = now !== 'picture';
  const mine = $('med-ground-mine');
  if (mine) {
    const seen = groundSeen(A.DATA);
    mine.checked = seen === 'world';
    const tag = $('med-ground-mine-tag');
    if (tag) tag.hidden = seen === now;
  }
}
function keepGroundCookie() {
  document.cookie = groundCookie(undefined, { path: location.pathname, secure: location.protocol === 'https:' });
}
keepGroundCookie();
function seeGround(want) {
  if (!GROUNDS.includes(want)) return;
  try { localStorage.setItem(GROUND_KEY, want); } catch {   }
  keepGroundCookie();
  drawGround();
  dispatchEvent(new CustomEvent('atlas:ground-seen'));
}
$('med-ground-mine')?.addEventListener('change', (e) => seeGround(e.target.checked ? 'world' : 'picture'));
addEventListener('atlas:see-ground', (e) => seeGround(e.detail?.ground));
$('med-ground')?.addEventListener('change', async () => {
  const pick = $('med-ground');
  const say = $('med-ground-say');
  const next = pick.querySelector('input[type="radio"]:checked')?.value;
  if (!GROUNDS.includes(next) || next === groundOf(A.DATA)) return;
  for (const box of pick.querySelectorAll('input[type="radio"]')) box.disabled = true;
  const saved = await saveToMap(() => ({ ops: [{ op: 'upsert', section: 'meta', body: { ground: next } }],
    note: `the map stands on ${next === 'world' ? 'the world' : 'a picture'} (MAP EDITOR)` }), { say });
  if (saved) {
    keepGroundCookie();
    A.showToast?.(next === 'world' ? 'The map stands on the world.' : 'The map stands on its picture.');
  }
  drawGround();
});
addEventListener('atlas:data', () => { if (mapEditorOpen()) { drawGround(); drawSaved(); drawSetup(); drawUndo(); } });

export function setupRan(data = A.DATA) {
  let text = '';
  try { text = localStorage.getItem(REMEMBER) || ''; } catch {   }
  const { done } = remembered(text);
  if (done.finish === 'done') return true;
  return (Array.isArray(data?.nodes) ? data.nodes : []).length > 0;
}
function drawSetup({ fold = false } = {}) {
  const sec = $('med-setup');
  if (!sec || sec.hidden) return;
  const ran = setupRan();
  if (fold) sec.classList.toggle('closed', ran);
  const head = $('med-setup-head');
  if (head) head.textContent = ran ? '· done; open it again any time' : '· six steps from a blank map';
  const say = $('med-setup-say');
  if (say) {
    say.textContent = ran
      ? 'This map is set up. Guided setup opens on the step it was left on, to add a connection or alerts.'
      : 'Six steps: name the map, say what your lab runs, connect it, review what was found, set alerts, finish.';
  }
}

const NEW_SITE = '+new';
let found = null;
let places = [];
function sitesOf(data = A.DATA) {
  return (Array.isArray(data?.premises) ? data.premises : []).filter((p) => p && p.level === 'site' && p.id);
}
const SAVE_WORDS = $('med-build-save')?.textContent || 'Save site here';
let farAsked = '';
function moveNow() {
  const pick = $('med-build-site');
  if (!found || !pick || pick.value === NEW_SITE) return null;
  const site = sitesOf().find((p) => p.id === pick.value);
  const move = site ? moveOf(site, found) : null;
  return move ? { site, move, key: `${site.id}|${found.lat},${found.lon}` } : null;
}
function unask() {
  const was = farAsked;
  farAsked = '';
  const save = $('med-build-save');
  if (save) save.textContent = SAVE_WORDS;
  if (was && $('med-build-say')) $('med-build-say').textContent = BUILD_SAY;
}
function paintWhere() {
  const pick = $('med-build-site');
  const at = `Found: ${found.found} (${found.lat.toFixed(4)}, ${found.lon.toFixed(4)}).`;
  const far = moveNow();
  const site = pick && pick.value !== NEW_SITE ? sitesOf().find((p) => p.id === pick.value) : null;
  const then = far && far.move.km < 0.01 ? ` Saving keeps ${far.site.name || far.site.id} where it stands.`
    : far ? ` Saving moves ${far.site.name || far.site.id} ${far.move.words}${far.move.far ? ', which is far: Save asks again first' : ''}.`
    : site ? ` Saving stands ${site.name || site.id} on the map for the first time.`
    : pick && !$('med-build-site-wrap')?.hidden ? ' Saving makes a new site here.' : ' Saving makes this map\'s first site here.';
  $('med-build-where').textContent = at + then;
}
function paintFound() {
  const box = $('med-build-found');
  if (!box) return;
  unask();
  box.hidden = !found;
  if (!found) return;
  paintPlaces($('med-build-match'), $('med-build-match-wrap'), places, places.indexOf(found));
  const sites = sitesOf();
  const pick = $('med-build-site');
  pick.innerHTML = sites.map((p) => `<option value="${esc(p.id)}">Move ${esc(p.name || p.id)} here</option>`).join('') +
    `<option value="${NEW_SITE}">A new site here</option>`;
  const unplaced = sites.find((p) => !Number.isFinite(Number(p.lat)) || p.lat === '' || p.lat === null);
  pick.value = unplaced ? unplaced.id : NEW_SITE;
  $('med-build-site-wrap').hidden = !sites.length;
  const paintName = () => { $('med-build-name-wrap').hidden = pick.value !== NEW_SITE; };
  pick.onchange = () => { unask(); paintName(); paintWhere(); };
  paintName();
  paintWhere();
}
async function runBuild() {
  const q = $('med-build-q');
  const go = $('med-build-go');
  const say = $('med-build-say');
  const query = q.value.trim();
  if (!query) { q.focus(); return; }
  say.textContent = BUILD_SAY;
  go.disabled = true;
  const label = go.textContent;
  go.textContent = 'Looking…';
  found = null;
  places = [];
  paintFound();
  try {
    const { Editor } = await import('./editor/index.js');
    places = placesOf(await Editor.locate(query), query).map((m) => ({ query, ...m }));
    found = places[0];
    paintFound();
    $('med-build-save').focus();
  } catch (err) {
    say.textContent = `Not found: ${err.message || err}`;
  } finally {
    go.disabled = false;
    go.textContent = label;
  }
}
async function saveBuild() {
  if (!found) return;
  const say = $('med-build-say');
  const far = moveNow();
  if (far?.move.far && farAsked !== far.key) {
    farAsked = far.key;
    $('med-build-save').textContent = `Press again to move it ${far.move.words}`;
    say.textContent = `That moves ${far.site.name || far.site.id} ${far.move.words} from where it stands now. `
      + 'If that is the place, press Save again; else pick another, or Cancel.';
    return;
  }
  unask();
  const pick = $('med-build-site');
  let id = '';
  const saved = await saveToMap((data) => {
    const sites = sitesOf(data);
    const at = { lat: found.lat, lon: found.lon, ...(isCoordinates(found.query) ? {} : { address: found.query }) };
    if (sites.length && pick.value !== NEW_SITE && sites.some((p) => p.id === pick.value)) {
      id = pick.value;
      const had = String(sites.find((p) => p.id === id)?.address || '').trim();
      const body = had && !isStreet(found.query) ? { lat: at.lat, lon: at.lon } : at;
      return { ops: [{ op: 'upsert', section: 'premises', id, body }],
        note: `the site ${id} stands at ${found.query} (MAP EDITOR, Build map)` };
    }
    const name = ($('med-build-name').value || '').trim().replace(/\s+/g, ' ') || 'Home';
    id = newId(data, name);
    return { ops: [{ op: 'insert', section: 'premises', body: { id, name, level: 'site', ...at } }],
      note: `a site ${name} at ${found.query} (MAP EDITOR, Build map)` };
  }, { button: $('med-build-save'), say });
  if (!saved) return;
  A.showToast?.('The site stands there now, for everyone.');
  found = null;
  places = [];
  $('med-build-q').value = '';
  paintFound();
  say.textContent = BUILD_SAY;
  if (streetsFetch() && await fetchStreets(id, $('med-streets-say'))) return;
  setTimeout(() => dispatchEvent(new CustomEvent('atlas:site-crumb', { detail: { id }, cancelable: true })), 400);
}
const FLY_KEY = 'atlas.flyTo';
const SAID_KEY = 'atlas.streetsSaid';
const streetsFetch = () => document.body.dataset.streetsFetch === '1';
const STREETS_HAVE = 'The 3D map draws the streets and buildings round the sites they were fetched for. '
  + 'Fetch streets adds any site stood since.';
const STREETS_NONE = 'No streets yet: the sites stand on plain ground. Fetch streets gets them '
  + 'round every site that has a place on the map.';
function drawStreets(can) {
  const row = $('med-streets'), say = $('med-streets-say');
  if (!row || !say) return;
  const show = streetsFetch();
  row.hidden = !show;
  say.hidden = !show;
  $('med-streets-go').disabled = !can;
  if (show && !say.dataset.busy) say.textContent = document.body.dataset.worldTiles === '1' ? STREETS_HAVE : STREETS_NONE;
  const build = $('med-build-say');
  if (build && !show && !build.dataset.told) {
    build.dataset.told = '1';
    build.textContent = `${BUILD_SAY.replace(/, a site of this map is stood there, and the streets[^.]*\./, ' and a site of this map is stood there.')} This Atlas draws its streets from its operator's own tile file (ATLAS_WORLD_TILES), where it has one.`;
  }
}
async function fetchStreets(id, say) {
  say.dataset.busy = '1';
  say.hidden = false;
  say.textContent = 'Fetching the streets round every site… (about ten seconds a site)';
  try {
    const { Editor } = await import('./editor/index.js');
    const got = await Editor.fetchStreets();
    const houses = typeof got?.houses_say === 'string' ? got.houses_say : '';
    say.textContent = `Streets fetched.${houses ? ` ${houses}` : ''} Loading the 3D map again…`;
    try {
      if (id) sessionStorage.setItem(FLY_KEY, id);
      if (houses) sessionStorage.setItem(SAID_KEY, houses);
    } catch {   }
    location.reload();
    return true;
  } catch (err) {
    say.textContent = `The streets did not come: ${err.message || err}`;
    return false;
  } finally {
    delete say.dataset.busy;
  }
}
$('med-streets-go')?.addEventListener('click', async () => {
  const go = $('med-streets-go');
  go.disabled = true;
  try { await fetchStreets('', $('med-streets-say')); } finally { go.disabled = false; }
});
{
  let flyTo = '';
  try { flyTo = sessionStorage.getItem(FLY_KEY) || ''; sessionStorage.removeItem(FLY_KEY); } catch {   }
  if (flyTo) {
    const ask = (left) => {
      const crumb = new CustomEvent('atlas:site-crumb', { detail: { id: flyTo }, cancelable: true });
      if (dispatchEvent(crumb) && left > 0) setTimeout(() => ask(left - 1), 500);
    };
    addEventListener('atlas:data', () => setTimeout(() => ask(30), 600), { once: true });
  }
  let said = '';
  try { said = sessionStorage.getItem(SAID_KEY) || ''; sessionStorage.removeItem(SAID_KEY); } catch {   }
  if (said) addEventListener('atlas:data', () => setTimeout(() => A.showToast?.(said), 900), { once: true });
}
const BUILD_SAY = $('med-build-say')?.textContent || '';
$('med-build-go')?.addEventListener('click', runBuild);
$('med-build-q')?.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { e.preventDefault(); runBuild(); }
});
$('med-build-save')?.addEventListener('click', saveBuild);
$('med-build-cancel')?.addEventListener('click', () => { found = null; places = []; paintFound(); });
$('med-build-match')?.addEventListener('change', (e) => {
  found = places[Number(e.target.value)] || found;
  unask();
  paintWhere();
});

const SAVED_SAY = 'A saved map is this whole setup: every site, building, place, network and route. '
  + 'Opening one replaces the map on screen; the change log can undo it.';
let savedRows = null, savedArmed = '';
const savedWhen = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
function paintSaved(msg = '') {
  const list = $('med-saved-list'), say = $('med-saved-say');
  if (!list || !say) return;
  const rows = savedRows || [];
  list.innerHTML = rows.length ? rows.map((m) => {
    const what = [`${m.places} ${m.places === 1 ? 'place' : 'places'}`, m.sites ? `${m.sites} ${m.sites === 1 ? 'site' : 'sites'}` : '',
      savedWhen(m.saved_at) ? `saved ${savedWhen(m.saved_at)}` : ''].filter(Boolean).join(' · ');
    const arm = (act) => savedArmed === `${act}:${m.id}`;
    return `<div class="med-saved-row" role="listitem">
        <span class="med-saved-name">${esc(m.name)}<span class="med-saved-what">${esc(what)}</span></span>
        <button type="button" class="sp-btn med-saved-btn" data-saved-open="${esc(m.id)}">${arm('open') ? 'Press again to open' : 'Open'}</button>
        <button type="button" class="sp-btn sp-btn-warn med-saved-btn" data-saved-delete="${esc(m.id)}" aria-label="Delete the saved map ${esc(m.name)}">${arm('delete') ? 'Press again' : 'Delete'}</button>
      </div>`;
  }).join('') : '<div class="sp-hint">No map is saved yet.</div>';
  say.textContent = msg || SAVED_SAY;
}
async function drawSaved() {
  const box = $('med-saved');
  if (!box) return;
  const can = mayEditMap();
  box.hidden = !can;
  const sec = $('med-saved-sec');
  if (sec) sec.hidden = !can;
  if (!can) return;
  try { savedRows = (await getJSON('api/v2/admin/saved-maps')).maps || []; paintSaved(); }
  catch (err) { savedRows = []; paintSaved(`The saved maps could not be read: ${err.message || err}`); }
}
$('med-saved-save')?.addEventListener('click', async (e) => {
  const input = $('med-saved-name');
  const name = (input?.value || '').trim();
  if (!name) { paintSaved('Give the saved map a name first.'); input?.focus(); return; }
  const res = await sendJSON('api/v2/admin/saved-maps', { name }, { button: e.currentTarget });
  if (!res.ok) { paintSaved(`Not saved: ${(res.body.problems || [res.body.error]).filter(Boolean).join(' ') || res.status}`); return; }
  if (input) input.value = '';
  savedArmed = '';
  await drawSaved();
  paintSaved(res.body.replaced ? `Saved over “${res.body.name}”.` : `Saved as “${res.body.name}”.`);
});
$('med-saved-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('med-saved-save')?.click(); } });
$('med-saved-list')?.addEventListener('click', async (e) => {
  const open = e.target.closest('[data-saved-open]')?.dataset.savedOpen;
  const del = e.target.closest('[data-saved-delete]')?.dataset.savedDelete;
  const key = open ? `open:${open}` : del ? `delete:${del}` : '';
  if (!key) return;
  const row = (savedRows || []).find((m) => m.id === (open || del));
  if (savedArmed !== key) {
    savedArmed = key;
    paintSaved(open ? `Press again to open “${row?.name || open}” in place of the map on screen.` : `Press again to delete “${row?.name || del}”. It cannot be undone.`);
    return;
  }
  savedArmed = '';
  if (open) {
    const res = await sendJSON(`api/v2/admin/saved-maps/${encodeURIComponent(open)}/open`, {});
    if (!res.ok) { paintSaved(`Not opened: ${(res.body.problems || [res.body.error]).filter(Boolean).join(' ') || res.status}`); return; }
    paintSaved(`Opening “${res.body.name}”…`);
    location.reload();
    return;
  }
  const res = await sendJSON(`api/v2/admin/saved-maps/${encodeURIComponent(del)}`, undefined, { method: 'DELETE' });
  if (!res.ok) { paintSaved(`Not deleted: ${(res.body.problems || [res.body.error]).filter(Boolean).join(' ') || res.status}`); return; }
  await drawSaved();
  paintSaved(`Deleted “${row?.name || del}”.`);
});

const UNDO_ARM_MS = 5000;
let undoLast = null, undoStamp = null, undoArmed = 0;
function undoWhat(rev) {
  const what = rev.note || (Array.isArray(rev.summary) ? rev.summary.join(' · ') : '') || 'a change';
  const d = new Date(rev.at);
  const when = Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `Last: ${what}${rev.actor ? `, by ${rev.actor}` : ''}${when ? `, ${when}` : ''}.`;
}
function paintUndo(msg = '') {
  const what = $('med-undo-what'), go = $('med-undo-go'), say = $('med-undo-say');
  if (!what || !go || !say) return;
  const armed = undoArmed > Date.now();
  if (!undoLast) what.textContent = 'Nothing has been changed on this map yet.';
  else what.textContent = undoWhat(undoLast);
  go.disabled = !undoLast || !undoLast.revertable;
  go.textContent = armed ? 'Press again to undo it' : 'Undo the last change';
  say.textContent = msg || (undoLast && !undoLast.revertable
    ? 'Its copy of the map from before has been pruned, so it can no longer be undone here.'
    : 'The undo is recorded as a change of its own, so it can be undone too.');
}
async function drawUndo() {
  const sec = $('med-undo-sec');
  if (!sec) return;
  const can = mayEditMap();
  sec.hidden = !can;
  if (!can) return;
  try {
    const got = await getJSON('api/v2/admin/revisions?limit=1');
    undoLast = (got.revisions || [])[0] || null;
    undoStamp = got.stamp || null;
    paintUndo();
  } catch (err) {
    undoLast = null;
    paintUndo(`The change log could not be read: ${err.message || err}`);
  }
}
$('med-undo-go')?.addEventListener('click', async (e) => {
  if (!undoLast?.revertable) return;
  if (undoArmed <= Date.now()) {
    undoArmed = Date.now() + UNDO_ARM_MS;
    paintUndo(`Press again within five seconds to take back: ${undoWhat(undoLast).replace(/^Last: /, '')}`);
    setTimeout(() => { if (undoArmed && undoArmed <= Date.now()) { undoArmed = 0; paintUndo(); } }, UNDO_ARM_MS + 50);
    return;
  }
  undoArmed = 0;
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.revert(undoLast.id, undoStamp);
    A.showToast?.('The last change is undone.');
  } catch (err) {
    paintUndo(`Not undone: ${err.message || err}`);
    btn.disabled = false;
    return;
  }
  await drawUndo();
});


function drawZoomMaps() {
  if (!zoomList) return;
  const rows = zoomMaps();
  const had = zoomList.contains(document.activeElement) ? document.activeElement.dataset.zoom : null;
  if (!rows.length) {
    zoomList.innerHTML = '<div class="sp-hint">This map has no zoom maps.</div>';
  } else {
    zoomList.innerHTML = rows.map((r) => `
      <label class="sp-row med-zoom-row${r.reachable ? '' : ' med-zoom-off'}" style="--med-depth:${Math.min(r.depth, 4)}">
        <span class="med-zoom-name">${esc(r.name)}${
          r.byDefault ? '' : ' <span class="med-zoom-tag">hidden to start with</span>'}${
          r.reachable ? '' : ' <span class="med-zoom-tag">inside a hidden one</span>'}</span>
        <input type="checkbox" data-zoom="${esc(r.id)}"${r.on ? ' checked' : ''}
               aria-label="Show ${esc(r.name)}">
      </label>`).join('');
  }
  if (had) zoomList.querySelector(`[data-zoom="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  paintZoomDoor();
}

function paintZoomDoor() {
  const add = $('med-zoom-add');
  const why = $('med-zoom-why');
  if (!add || !why) return;
  let reason = '';
  if (!canAdminWrite() || !A.editorReady?.()) reason = WHY;
  else if (A.onOtherStyle?.()) reason = 'Off on this map style: its zoom maps are written in the style\'s own file.';
  add.disabled = Boolean(reason);
  why.textContent = reason;
  why.hidden = !reason;
}

zoomList?.addEventListener('change', (e) => {
  const box = e.target;
  if (!(box instanceof HTMLInputElement) || !box.dataset.zoom) return;
  setZoomMapShown(box.dataset.zoom, box.checked);
});
$('med-zoom-add')?.addEventListener('click', async () => {
  if ($('med-zoom-add').disabled) return;
  const { openDesk } = await import('./editor/panel.js');
  toggleMapEditor(false);
  openDesk('regions');
});
addEventListener('atlas:zoom-maps', () => { if (mapEditorOpen()) drawZoomMaps(); });


const kind = $('med-box-kind');
const KIND_SAY = {
  zoom: 'A part of the picture that opens into a detailed map of its own when you zoom in.',
  room: "A room or a desk on a floor's plan. What stands inside the box is put in it.",
  location: 'A name for where hardware stands. The machines inside the box are told it; the box itself is not kept.',
};
const onWorld = () => document.body.classList.contains('world-open');
function planOwner() {
  const level = boxContext().level;
  return level ? premiseOfPlan(premiseIndex(A.DATA), level.id) : '';
}
function kindForHere() {
  if (!kind) return;
  kind.value = onWorld() ? 'building' : planOwner() ? 'room' : 'zoom';
  paintBoxes(true);
}
export function paintBoxes(tell = false) {
  if (!kind) return;
  const k = kind.value;
  let off = '';
  if (k !== 'building' && onWorld()) off = "Drawn on a picture or a floor's plan. The street map is up now: open a site's plan, or set the map on a picture under The map.";
  else if (k === 'room' && !planOwner()) off = "Open a floor's plan first: a room is a box on it.";
  else if (k === 'zoom' && A.onOtherStyle?.()) off = "Off on this map style: its zoom maps are written in the style's own file.";
  $('med-box-say').hidden = k === 'building';
  $('med-box-say').textContent = off || KIND_SAY[k] || '';
  $('med-box-draw').hidden = k === 'building' || Boolean(off);
  $('med-box-move').hidden = !(k === 'zoom' || k === 'room') || Boolean(off);
  const resize = $('med-resize');
  if ($('med-box-move').hidden && resize?.checked) {
    resize.checked = false;
    resize.dispatchEvent(new Event('change', { bubbles: true }));
  }
  $('med-box-list').hidden = k !== 'zoom' || Boolean(off);
  $('med-box-foot').hidden = k !== 'building';
  if (tell) dispatchEvent(new CustomEvent('atlas:box-kind', { detail: { kind: k } }));
}
kind?.addEventListener('change', () => paintBoxes(true));
for (const told of ['atlas:world', 'atlas:premise']) {
  addEventListener(told, () => { if (mapEditorOpen()) kindForHere(); });
}
for (const told of ['atlas:zoom-maps', 'atlas:data']) {
  addEventListener(told, () => { if (mapEditorOpen()) paintBoxes(true); });
}
paintBoxes();


function paintWrites() {
  const save = $('sp-save');
  const why = $('sp-save-why');
  if (!save || !why) return;
  const off = !canAdminWrite();
  save.disabled = off;
  why.textContent = off ? `Save to map is off here: it needs an admin, on an Atlas that takes changes. Your moves still stay in this browser.` : '';
  why.hidden = !off;
}
paintWrites();


addEventListener('atlas:map-editor', (e) => toggleMapEditor(e.detail?.open));
drawer?.addEventListener('click', (e) => {
  const to = e.target.closest('[data-med-to]');
  if (to) openMapEditorAt(to.dataset.medTo);
});
const SIDE_KEY = 'atlas-editor-side';
const sideBtn = $('med-side');
function paintSide(right) {
  document.body.classList.toggle('editor-right', right);
  if (!sideBtn) return;
  const words = right ? 'Move to the left side' : 'Move to the right side';
  sideBtn.title = words;
  sideBtn.setAttribute('aria-label', words);
}
let sideRight = false;
try { sideRight = localStorage.getItem(SIDE_KEY) === 'right'; } catch {   }
paintSide(sideRight);
sideBtn?.addEventListener('click', () => {
  sideRight = !sideRight;
  try { localStorage.setItem(SIDE_KEY, sideRight ? 'right' : 'left'); } catch {   }
  paintSide(sideRight);
});

$('med-min')?.addEventListener('click', () => toggleMapEditor(false));

const NAMED = [['med-sky', 'upper'], ['med-depths', 'lower']];
const NAMES_SAY = $('med-names-say')?.textContent || '';
async function drawNames() {
  const wrap = $('med-names');
  if (!wrap) return;
  const can = mayEditMap();
  wrap.hidden = !can;
  const off = $('med-names-off');
  if (off) off.hidden = can;
  if (!can) return;
  $('med-names-say').textContent = NAMES_SAY;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const zones = Array.isArray(Editor.data?.zones) ? Editor.data.zones : [];
    $('med-title').value = String(Editor.data?.meta?.title || '');
    for (const [id, zone] of NAMED) {
      const z = zones.find((x) => x && x.id === zone);
      $(id).value = z ? String(z.name || '') : '';
      $(id).disabled = !z;
      $(`${id}-wrap`).hidden = !z;
    }
  } catch {   }
}
$('med-names-save')?.addEventListener('click', async () => {
  const say = $('med-names-say');
  const title = $('med-title').value.trim().replace(/\s+/g, ' ');
  let retitled = false;
  const saved = await saveToMap((data) => {
    const zones = Array.isArray(data?.zones) ? data.zones : [];
    const ops = [];
    if (!title) { $('med-title').focus(); return 'A name cannot be blank.'; }
    if (title !== String(data?.meta?.title || '')) ops.push({ op: 'upsert', section: 'meta', body: { title } });
    for (const [id, zone] of NAMED) {
      const z = zones.find((x) => x && x.id === zone);
      const name = $(id).value.trim().replace(/\s+/g, ' ');
      if (!z || $(id).disabled) continue;
      if (!name) { $(id).focus(); return 'A name cannot be blank.'; }
      if (name !== z.name) ops.push({ op: 'upsert', section: 'zones', id: zone, body: { name } });
    }
    if (!ops.length) return 'Nothing changed.';
    retitled = ops.some((o) => o.section === 'meta');
    return { ops, note: 'the names of the map, the sky and the depths (MAP EDITOR)' };
  }, { button: $('med-names-save'), say });
  if (!saved) return;
  if (!A.styleLabel && retitled) document.title = title;
  say.textContent = NAMES_SAY;
  A.showToast?.('The names are saved.');
  drawNames();
});

addEventListener('atlas:view', (e) => { if (e.detail?.view !== 'map') toggleMapEditor(false); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !mapEditorOpen()) return;
  toggleMapEditor(false);
});
