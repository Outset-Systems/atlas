
import { A, $, esc, canAdminWrite, getJSON, sendJSON, themeText } from './config.js';
import { boxContext, setZoomMapShown, zoomMaps } from './regions.js';
import { LEVELS, fromLocations, premiseIndex, premiseOfPlan } from './premises-model.js';
import { GROUNDS, groundOf } from './worldmap-model.js';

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
    drawGround();
    drawSaved();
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

const GROUND_SAY = $('med-ground-say')?.textContent || '';
function drawGround() {
  const pick = $('med-ground');
  const say = $('med-ground-say');
  if (!pick || !say) return;
  const now = groundOf(A.DATA);
  const can = canAdminWrite() && Boolean(A.editorReady?.());
  for (const box of pick.querySelectorAll('input[type="radio"]')) {
    box.checked = box.value === now;
    box.disabled = !can;
  }
  say.textContent = can ? GROUND_SAY : `${GROUND_SAY} ${WHY}`;
}
$('med-ground')?.addEventListener('change', async () => {
  const pick = $('med-ground');
  const say = $('med-ground-say');
  const next = pick.querySelector('input[type="radio"]:checked')?.value;
  if (!GROUNDS.includes(next) || next === groundOf(A.DATA)) return;
  for (const box of pick.querySelectorAll('input[type="radio"]')) box.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    await Editor.apply([{ op: 'upsert', section: 'meta', body: { ground: next } }],
      `the map stands on ${next === 'world' ? 'the world' : 'a picture'} (MAP EDITOR)`);
    A.showToast?.(next === 'world' ? 'The map stands on the world.' : 'The map stands on its picture.');
  } catch (err) {
    say.textContent = `Not saved: ${err.message || err}`;
  } finally {
    drawGround();
  }
});
addEventListener('atlas:data', () => { if (mapEditorOpen()) { drawGround(); drawSaved(); } });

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
  const can = canAdminWrite() && Boolean(A.editorReady?.());
  box.hidden = !can;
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

const LEVEL_WORDS = { site: 'site', building: 'building', floor: 'floor', room: 'room', desk: 'desk' };
function drawPremises() {
  const count = $('med-prem-count');
  if (!count) return;
  const ix = premiseIndex(A.DATA);
  const tally = LEVELS.map((l) => [l, [...ix.byId.values()].filter((p) => p.level === l).length])
    .filter(([, n]) => n);
  count.textContent = tally.length
    ? tally.map(([l, n]) => `${n} ${LEVEL_WORDS[l]}${n === 1 ? '' : 's'}`).join(' · ')
    : 'This map has no premises yet.';
  const can = canAdminWrite() && Boolean(A.editorReady?.());
  const offer = can && fromLocations(A.DATA, 'Home', themeText('rack_location', '')).length > 0;
  $('med-prem-from').hidden = !offer;
  $('med-prem-edit').disabled = !can;
  $('med-prem-why').textContent = can ? '' : WHY;
  $('med-prem-why').hidden = can;
}
$('med-prem-make')?.addEventListener('click', async () => {
  const go = $('med-prem-make');
  const site = $('med-prem-site').value.trim().replace(/\s+/g, ' ');
  if (!site) { $('med-prem-site').focus(); return; }
  go.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const ops = fromLocations(Editor.data, site, themeText('rack_location', ''));
    if (!ops.length) { A.showToast?.('Nothing to make: the map already has premises, or names no location.'); return; }
    await Editor.apply(ops, 'premises made from the locations (MAP EDITOR)');
    A.showToast?.(`Made ${ops.filter((o) => o.section === 'premises').length} premises.`);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
  } finally {
    go.disabled = false;
    drawPremises();
  }
});
$('med-prem-edit')?.addEventListener('click', async () => {
  if ($('med-prem-edit').disabled) return;
  const { openDesk } = await import('./editor/panel.js');
  toggleMapEditor(false);
  openDesk('premises');
});
addEventListener('atlas:data', () => { if (mapEditorOpen()) drawPremises(); });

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
  const can = canAdminWrite() && Boolean(A.editorReady?.());
  wrap.hidden = !can;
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
  const go = $('med-names-save');
  const say = $('med-names-say');
  go.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const zones = Array.isArray(Editor.data?.zones) ? Editor.data.zones : [];
    const ops = [];
    const title = $('med-title').value.trim().replace(/\s+/g, ' ');
    if (!title) { say.textContent = 'A name cannot be blank.'; $('med-title').focus(); return; }
    if (title !== String(Editor.data?.meta?.title || '')) ops.push({ op: 'upsert', section: 'meta', body: { title } });
    for (const [id, zone] of NAMED) {
      const z = zones.find((x) => x && x.id === zone);
      const name = $(id).value.trim().replace(/\s+/g, ' ');
      if (!z || $(id).disabled) continue;
      if (!name) { say.textContent = 'A name cannot be blank.'; $(id).focus(); return; }
      if (name !== z.name) ops.push({ op: 'upsert', section: 'zones', id: zone, body: { name } });
    }
    if (!ops.length) { say.textContent = 'Nothing changed.'; return; }
    await Editor.apply(ops, 'the names of the map, the sky and the depths (MAP EDITOR)');
    if (!A.styleLabel && ops.some((o) => o.section === 'meta')) document.title = title;
    say.textContent = NAMES_SAY;
    A.showToast?.('The names are saved.');
    drawNames();
  } catch (err) {
    say.textContent = `Not saved: ${err.message || err}`;
  } finally {
    go.disabled = false;
  }
});

addEventListener('atlas:view', (e) => { if (e.detail?.view !== 'map') toggleMapEditor(false); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !mapEditorOpen()) return;
  toggleMapEditor(false);
});
