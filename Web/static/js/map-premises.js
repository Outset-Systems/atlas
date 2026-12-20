
import { A, $, esc, mayEditMap, themeText } from './config.js';
import { LEVELS, fromLocations, premiseIndex } from './premises-model.js';
import {
  FIELDS, KIND_WORDS, LEVEL_WORDS, childLevel, kindChoices, kindSelected, parentsFor, premiseOps, problemOf, rowsOf, standsAlone,
  countryChoices, stateChoices,
} from './premises-edit-model.js';
import { placeTable } from './premises.js';

const WHY = 'Off here: it needs an admin, on an Atlas that takes changes.';
const PLURAL = { site: 'sites', building: 'buildings', floor: 'floors', room: 'rooms', desk: 'desks' };

const can = mayEditMap;
const editor = () => import('./editor/index.js').then((m) => m.Editor);

let form = null;
let places = [];
function clearPlaces() { places = []; $('med-prem-match-wrap').hidden = true; }

export function drawPremises() {
  const tree = $('med-prem-tree');
  if (!tree) return;
  const rows = rowsOf(A.DATA);
  const ok = can();
  const tally = LEVELS.map((l) => [l, rows.filter(({ p }) => p.level === l).length]).filter(([, n]) => n);
  $('med-prem-count').textContent = tally.length
    ? `· ${tally.map(([l, n]) => `${n} ${n === 1 ? l : PLURAL[l]}`).join(' · ')}`
    : '· sites, buildings, floors, rooms';
  tree.innerHTML = rows.length ? rows.map(({ p, depth }) => {
    const add = childLevel(p.level);
    const name = esc(p.name || p.id);
    const kind = p.kind ? ` · ${esc(KIND_WORDS[p.kind] || p.kind)}` : '';
    const where = p.level === 'site' && Number.isFinite(Number(p.lat)) && p.lat !== '' && p.lat !== null ? ' · on the 3D map' : '';
    return `<div class="med-prem-row${form?.editing === p.id ? ' on' : ''}" role="listitem" style="--med-depth:${Math.min(depth, 4)}">` +
      `<button type="button" class="med-prem-name" data-prem-edit="${esc(p.id)}"${ok ? '' : ' disabled'} title="${ok ? `Change ${name}` : WHY}">${name}</button>` +
      `<span class="med-prem-level">${esc(p.level || '')}${kind}${where}</span>` +
      (add ? `<button type="button" class="med-prem-plus" data-prem-add="${esc(p.id)}"${ok ? '' : ' disabled'} ` +
        `title="Add a ${add} inside ${name}" aria-label="Add a ${add} inside ${name}">+</button>` : '') +
      '</div>';
  }).join('') : '<div class="sp-hint">This map has no premises yet. Start with a site: a place with an address, such as a home or an office.</div>';
  $('med-prem-add').disabled = !ok;
  $('med-prem-edit').disabled = !ok;
  const offer = ok && fromLocations(A.DATA, 'Home', themeText('rack_location', '')).length > 0;
  $('med-prem-from').hidden = !offer;
  $('med-prem-why').textContent = ok ? '' : WHY;
  $('med-prem-why').hidden = ok;
  if (!ok && form) closeForm();
}


function levelsInside(parentId) {
  if (!parentId) return ['site'];
  const p = premiseIndex(A.DATA).byId.get(parentId);
  const r = LEVELS.indexOf(p?.level);
  return r < 0 ? [] : LEVELS.slice(r + 1);
}

function fillParents(level, chosen) {
  const sel = $('med-prem-parent');
  const rows = parentsFor(A.DATA, level, form?.editing || '');
  sel.innerHTML = (standsAlone(level) ? '<option value="">Nothing: it stands alone</option>' : '') +
    rows.map(({ p, depth }) => `<option value="${esc(p.id)}">${' '.repeat(depth)}${esc(p.name || p.id)} (${esc(p.level)})</option>`).join('');
  if ([...sel.options].some((o) => o.value === chosen)) sel.value = chosen;
  $('med-prem-parent-wrap').hidden = standsAlone(level) && !rows.length;
  if (!standsAlone(level) && !rows.length) {
    say(`A ${level} stands inside something broader, and this map has nothing it can stand in yet. Add a site first.`);
  }
}

let openedKind = '';
function fillKinds(level, chosen) {
  const sel = $('med-prem-kind');
  const opts = kindChoices(level, openedKind);
  sel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  sel.value = kindSelected(opts, chosen);
}

let opened = { country: '', state: '' };
function placePickers() {
  if ($('med-prem-country') || !$('med-prem-kind-wrap')) return Boolean($('med-prem-country'));
  $('med-prem-kind-wrap').insertAdjacentHTML('afterend',
    '<label class="rel-add-field" id="med-prem-country-wrap" hidden><span>Country</span>' +
    '<select id="med-prem-country" class="dir-input"></select></label>' +
    '<label class="rel-add-field" id="med-prem-state-wrap" hidden><span>State or province</span>' +
    '<select id="med-prem-state" class="dir-input"></select></label>');
  $('med-prem-country').addEventListener('change', (e) => {
    fillStates(e.target.value, e.target.value === opened.country ? opened.state : '');
  });
  return true;
}
function fillOptions(sel, opts, chosen) {
  sel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  sel.value = kindSelected(opts, chosen);
}
function fillStates(country, chosen) {
  fillOptions($('med-prem-state'), stateChoices(placeTable(), country, country === opened.country ? opened.state : ''), chosen);
}
function fillPlaces() {
  if (!placeTable() || !placePickers()) return;
  fillOptions($('med-prem-country'), countryChoices(placeTable(), opened.country), opened.country);
  fillStates($('med-prem-country').value, opened.state);
}
const placesOffered = () => Boolean($('med-prem-country-wrap')) && !$('med-prem-country-wrap').hidden;

function showFields(level) {
  const want = new Set(FIELDS[level] || []);
  $('med-prem-address-wrap').hidden = !want.has('address');
  $('med-prem-order-wrap').hidden = !want.has('order');
  $('med-prem-kind-wrap').hidden = !want.has('kind');
  const places = want.has('country') && Boolean(placeTable()) && Boolean($('med-prem-country'));
  for (const id of ['med-prem-country-wrap', 'med-prem-state-wrap']) if ($(id)) $(id).hidden = !places;
}

function say(text) { $('med-prem-say').textContent = text || ''; }

function openForm({ editing = '', level = 'site', parent = '' } = {}) {
  const ix = premiseIndex(A.DATA);
  const was = editing ? ix.byId.get(editing) : null;
  form = { editing, located: null };
  clearPlaces();
  const lvl = was ? was.level : level;
  const levelSel = $('med-prem-level');
  const offered = was ? LEVELS : (parent ? levelsInside(parent) : ['site', ...LEVELS.slice(1)]);
  levelSel.innerHTML = offered.map((l) => `<option value="${l}">${LEVEL_WORDS[l]}</option>`).join('');
  levelSel.value = offered.includes(lvl) ? lvl : offered[0];
  $('med-prem-name').value = was ? String(was.name || '') : '';
  $('med-prem-address').value = was ? String(was.address || '') : '';
  $('med-prem-order').value = was && Number.isFinite(was.order) ? String(was.order) : '';
  openedKind = was ? String(was.kind || '') : '';
  fillKinds(levelSel.value, openedKind);
  opened = { country: was ? String(was.country || '') : '', state: was ? String(was.state || '') : '' };
  fillPlaces();
  $('med-prem-found').textContent = was && was.level === 'site' && Number.isFinite(Number(was.lat)) && was.lat !== null && was.lat !== ''
    ? `On the 3D map at ${Number(was.lat).toFixed(4)}, ${Number(was.lon).toFixed(4)}. Find again to move it.`
    : 'Find gives it its place on the 3D map.';
  $('med-prem-form-h').textContent = was
    ? `Changing ${was.name || was.id}`
    : parent ? `Adding inside ${ix.byId.get(parent)?.name || parent}` : 'Adding a site';
  $('med-prem-more-row').hidden = !was;
  say('');
  fillParents(levelSel.value, was ? (was.parent || '') : parent);
  showFields(levelSel.value);
  $('med-prem-form').hidden = false;
  $('med-prem-acts').hidden = true;
  drawPremises();
  $('med-prem-name').focus();
}

function closeForm() {
  form = null;
  $('med-prem-form').hidden = true;
  $('med-prem-acts').hidden = false;
  drawPremises();
}

function readForm() {
  const level = $('med-prem-level').value;
  const out = { level, name: $('med-prem-name').value, parent: $('med-prem-parent').value || '' };
  if ((FIELDS[level] || []).includes('address')) out.address = $('med-prem-address').value;
  if ((FIELDS[level] || []).includes('order')) out.order = $('med-prem-order').value.trim();
  if ((FIELDS[level] || []).includes('kind')) out.kind = $('med-prem-kind').value;
  if ((FIELDS[level] || []).includes('country') && placesOffered()) {
    out.country = $('med-prem-country').value;
    out.state = $('med-prem-state').value;
  }
  if (level === 'site' && form?.located) { out.lat = form.located.lat; out.lon = form.located.lon; }
  return out;
}

async function save() {
  if (!form) return;
  const btn = $('med-prem-save');
  const values = readForm();
  const Editor = await editor();
  try { await Editor.load(); } catch (err) { say(`Not saved: ${err.message || err}`); return; }
  const problem = problemOf(Editor.data, values, form.editing);
  if (problem) { say(problem); return; }
  const op = premiseOps(Editor.data, values, form.editing);
  if (!op) { closeForm(); return; }
  btn.disabled = true;
  try {
    const name = op.body.name || values.name.trim();
    await Editor.apply([op], form.editing
      ? `the premise ${form.editing} changed (MAP EDITOR, PREMISES)`
      : `a ${values.level} ${name} added (MAP EDITOR, PREMISES)`);
    A.showToast?.(form.editing ? `${name || 'It'} is changed.` : `${name} is added.`);
    closeForm();
  } catch (err) {
    say(`Not saved: ${err.message || err}`);
  } finally {
    btn.disabled = false;
  }
}

export function placesOf(j, query) {
  const rows = Array.isArray(j?.matches) && j.matches.length ? j.matches : [j];
  return rows.map((m) => ({ lat: Number(m.lat), lon: Number(m.lon), found: String(m.found || query) }));
}
export function paintPlaces(select, wrap, places, picked = 0) {
  select.innerHTML = places.map((m, i) => `<option value="${i}">${esc(m.found)}</option>`).join('');
  select.value = String(picked);
  wrap.hidden = places.length < 2;
}

function pickPlace(i) {
  const m = places[i];
  if (!m) return;
  if (form) form.located = { lat: m.lat, lon: m.lon };
  $('med-prem-found').textContent = `Found: ${m.found}. Save puts the site there on the 3D map.`;
}

async function find() {
  const btn = $('med-prem-find');
  const query = $('med-prem-address').value.trim();
  if (!query) { $('med-prem-address').focus(); return; }
  btn.disabled = true;
  clearPlaces();
  $('med-prem-found').textContent = 'Looking…';
  try {
    places = placesOf(await (await editor()).locate(query), query);
    paintPlaces($('med-prem-match'), $('med-prem-match-wrap'), places);
    pickPlace(0);
  } catch (err) {
    $('med-prem-found').textContent = `Not found: ${err.message || err}`;
  } finally {
    btn.disabled = false;
  }
}

async function toDesk(fn) {
  const id = form?.editing;
  if (!id) return;
  const panel = await import('./editor/panel.js');
  dispatchEvent(new CustomEvent('atlas:map-editor', { detail: { open: false } }));
  closeForm();
  panel[fn](id);
}


$('med-prem-tree')?.addEventListener('click', (e) => {
  const edit = e.target.closest('[data-prem-edit]')?.dataset.premEdit;
  const add = e.target.closest('[data-prem-add]')?.dataset.premAdd;
  if (edit) openForm({ editing: edit });
  else if (add) {
    const p = premiseIndex(A.DATA).byId.get(add);
    openForm({ level: childLevel(p?.level) || 'room', parent: add });
  }
});
$('med-prem-add')?.addEventListener('click', () => { if (can()) openForm({ level: 'site' }); });
$('med-prem-level')?.addEventListener('change', () => {
  const level = $('med-prem-level').value;
  say('');
  fillParents(level, $('med-prem-parent').value);
  fillKinds(level, $('med-prem-kind').value);
  showFields(level);
});
$('med-prem-save')?.addEventListener('click', save);
$('med-prem-cancel')?.addEventListener('click', closeForm);
$('med-prem-find')?.addEventListener('click', find);
$('med-prem-address')?.addEventListener('input', () => {
  if (form) form.located = null;
  clearPlaces();
});
$('med-prem-match')?.addEventListener('change', (e) => pickPlace(Number(e.target.value)));
$('med-prem-more')?.addEventListener('click', () => toDesk('editPremise'));
$('med-prem-remove')?.addEventListener('click', () => toDesk('removePremise'));
$('med-prem-form')?.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); closeForm(); }
  else if (e.key === 'Enter' && e.target.matches('input')) {
    e.preventDefault();
    if (e.target.id === 'med-prem-address') find(); else save();
  }
});

$('med-prem-make')?.addEventListener('click', async () => {
  const go = $('med-prem-make');
  const site = $('med-prem-site').value.trim().replace(/\s+/g, ' ');
  if (!site) { $('med-prem-site').focus(); return; }
  go.disabled = true;
  try {
    const Editor = await editor();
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
  dispatchEvent(new CustomEvent('atlas:map-editor', { detail: { open: false } }));
  openDesk('premises');
});
addEventListener('atlas:data', () => { if ($('map-drawer')?.classList.contains('open')) drawPremises(); });
addEventListener('atlas:admin-table', () => {
  if (!form) return;
  fillPlaces();
  showFields($('med-prem-level').value);
});
