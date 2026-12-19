
import { A, $, esc } from '../config.js';
import { focusDialog, restoreFocus } from '../scene.js';
import { say } from '../words.js';
import Editor from './store.js';
import { buildForm, makeEl as el } from './form.js';
import {
  REVIEW_BATCH, armedLabel, inBatches, markedLine, reviewOps, sentence, standing, twoPress, waiting,
} from '../roster-model.js';
import { VIRTUAL, desk, iconBtn, notice, problemList, run } from './desk-kit.js';
import { drawSurvey, refreshSurveyBadge } from './survey.js';
import { drawChanges } from './changes.js';
import { drawMapArt, seatRegionView } from './form-extras.js';

let root, sideEl, bodyEl, titleEl, subEl;
let booted = false;

Object.assign(desk, { setHead, show, open: openDesk });


function setHead(label, lore) {
  titleEl.textContent = say(label);
  subEl.textContent = say(lore || '');
}

function drawSidebar() {
  sideEl.innerHTML = '';
  for (const key of Editor.sectionKeys()) {
    const section = Editor.section(key);
    const count = section.kind === 'object' ? '' : String(Editor.entries(key).length);
    const btn = el('button', `dsk-nav${key === desk.active ? ' on' : ''}`,
      `<span class="dsk-nav-name">${esc(section.plural.toUpperCase())}</span>` +
      `<span class="dsk-nav-n">${count}</span>`);
    btn.addEventListener('click', () => show(key));
    sideEl.append(btn);
  }
  sideEl.append(el('div', 'dsk-nav-rule'));
  for (const [key, meta] of Object.entries(VIRTUAL)) {
    const btn = el('button', `dsk-nav${key === desk.active ? ' on' : ''}`,
      `<span class="dsk-nav-name">${esc(meta.label)}</span><span class="dsk-nav-n" ` +
      `id="dsk-n-${key}"></span>`);
    btn.addEventListener('click', () => show(key));
    sideEl.append(btn);
  }
}


function columnsFor(section) {
  const skip = new Set(['objects', 'longtext', 'json', 'percent', 'strings']);
  const preferred = [section.id_field, section.title_field].filter(Boolean);
  const rest = section.fields
    .filter((f) => !skip.has(f.type) && !preferred.includes(f.name))
    .map((f) => f.name);
  return [...new Set([...preferred, ...rest])].slice(0, 5)
    .map((name) => section.fields.find((f) => f.name === name))
    .filter(Boolean);
}

function cellText(field, value) {
  if (value === undefined || value === null || value === '') return '—';
  if (field.type === 'bool') return value ? 'yes' : '—';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

function drawTable(key) {
  const section = Editor.section(key);
  setHead(section.plural.toUpperCase(), section.lore);
  bodyEl.innerHTML = '';

  if (section.kind === 'object') return drawObjectForm(key, section);

  const bar = el('div', 'dsk-bar');
  bar.append(el('span', 'dsk-bar-sub', esc(section.subtitle)));
  const search = el('input', 'dsk-input dsk-search');
  search.type = 'search';
  search.placeholder = `Search ${section.plural}…`;
  const add = el('button', 'dsk-btn dsk-btn-go', `+ new ${esc(section.singular)}`);
  add.addEventListener('click', () => drawForm(key, null, null));
  bar.append(search, add);
  bodyEl.append(bar);

  const entries = Editor.entries(key);
  if (!entries.length) {
    bodyEl.append(notice(`No ${section.plural} yet. Add the first one.`));
    return;
  }

  const columns = columnsFor(section);
  const overridden = new Set(Editor.overridden[key] || []);
  const table = el('table', 'dsk-table');
  table.innerHTML =
    `<thead><tr>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}` +
    `<th class="dsk-th-act"></th></tr></thead>`;
  const tbody = el('tbody');

  entries.forEach((entry, index) => {
    const id = section.id_field ? entry[section.id_field] : null;
    const tr = el('tr');
    tr.dataset.find = JSON.stringify(entry).toLowerCase();
    for (const column of columns) {
      const td = el('td', column.type === 'color' ? 'dsk-td-color' : '');
      if (column.type === 'color' && entry[column.name]) {
        td.innerHTML = `<span class="dsk-dot" style="background:${esc(entry[column.name])}"></span>` +
                       `<code>${esc(entry[column.name])}</code>`;
      } else {
        td.innerHTML = `<span${['ip', 'cidr', 'slug'].includes(column.type) ? ' class="dsk-mono"' : ''}>` +
                       `${esc(cellText(column, entry[column.name]))}</span>`;
      }
      tr.append(td);
    }
    const act = el('td', 'dsk-td-act');
    const ref = section.id_field ? { id } : { index };
    act.append(
      iconBtn('✎', 'Edit', () => drawForm(key, entry, ref)),
      iconBtn('⧉', 'Duplicate', () => duplicate(key, entry)),
      iconBtn('✕', `Remove this ${section.singular}`, () => confirmDelete(key, entry, ref), 'warn'));
    tr.append(act);
    if (key === 'nodes') {
      const state = standing(entry);
      tr.dataset.standing = state;
      tr.dataset.id = id;
      tr.title = sentence(entry);
      if (state !== 'checked') {
        tr.classList.add(`dsk-p-${state}`);
        act.prepend(iconBtn('✓', 'Mark as checked: you have looked at this and it is right',
          () => markChecked([id])));
      }
    }
    if (entry.state) tr.classList.add(`dsk-w-${entry.state}`);
    if (section.id_field && overridden.has(id)) {
      tr.classList.add('dsk-overridden');
      tr.title = 'The map is drawing this somewhere else — a saved layout overrides it.';
    }
    tbody.append(tr);
  });

  table.append(tbody);
  if (key === 'nodes') {
    const waitingFor = reviewNotice(entries, section, tbody);
    if (waitingFor) bodyEl.append(waitingFor);
  }
  bodyEl.append(table);

  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    for (const tr of tbody.children) tr.hidden = q && !tr.dataset.find.includes(q);
  });
}


async function markChecked(ids) {
  let outcome;
  try {
    outcome = await inBatches(ids, (part) =>
      run(() => Editor.apply(reviewOps(part), 'marked as checked'), false), REVIEW_BATCH);
  } catch (err) {
    A.showToast?.(err.message || 'That could not be saved.');
    return;
  }
  if (outcome.stopped) return;
  A.showToast?.(markedLine(outcome.done));
  show('nodes');
}

function reviewNotice(entries, section, tbody) {
  const line = waiting(entries, section.plural);
  if (!line) return null;
  const box = el('div', 'dsk-notice dsk-notice-warn dsk-review');
  box.append(el('div', 'dsk-review-text',
    `${esc(line)} Open one and save it, press ✓ on its row, or mark several at once.`));
  const only = el('button', 'dsk-btn', 'Show only these');
  const all = el('button', 'dsk-btn', 'Mark the ones shown as checked');
  only.addEventListener('click', () => {
    const on = tbody.classList.toggle('dsk-only-pending');
    only.textContent = on ? `Show every ${section.singular}` : 'Show only these';
    disarm();
  });
  const arm = twoPress();
  function disarm() {
    arm.disarm();
    all.textContent = 'Mark the ones shown as checked';
    all.classList.remove('dsk-btn-go');
  }
  all.addEventListener('click', async () => {
    const step = arm.press(() => [...tbody.children]
      .filter((tr) => !tr.hidden && tr.dataset.standing !== 'checked')
      .map((tr) => tr.dataset.id));
    if (step.write) {
      all.disabled = true;
      await markChecked(step.write);
      all.disabled = false;
      disarm();
      return;
    }
    if (!step.armed) return;
    all.textContent = armedLabel(step.armed.length);
    all.classList.add('dsk-btn-go');
  });
  const bar = el('div', 'dsk-review-bar');
  bar.append(only, all);
  box.append(bar);
  return box;
}


function drawForm(key, entry, ref) {
  const section = Editor.section(key);
  const editing = Boolean(ref);
  setHead(`${editing ? 'EDIT' : 'NEW'} ${section.singular.toUpperCase()}`, section.subtitle);
  bodyEl.innerHTML = '';

  const form = buildForm(key, entry);
  const errors = el('div', 'dsk-form-errors');

  if (editing && section.id_field && (Editor.overridden[key] || []).includes(entry[section.id_field])) {
    bodyEl.append(notice(
      'A saved layout is currently placing this somewhere other than the position below. ' +
      'Changing the position here will clear that override.', 'warn'));
  }

  if (editing && key === 'nodes') {
    const checked = standing(entry) === 'checked';
    bodyEl.append(notice(
      sentence(entry) + (checked ? '' : ' Saving it here, changed or not, marks it as checked.'),
      checked ? 'info' : 'warn'));
  }
  bodyEl.append(errors, form.el);
  watch(form);
  if (key === 'regions') seatRegionView(form);

  const bar = el('div', 'dsk-formbar');
  const cancel = el('button', 'dsk-btn', 'Cancel');
  cancel.addEventListener('click', () => show(key));
  const save = el('button', 'dsk-btn dsk-btn-go', editing ? 'Save' : `Add ${esc(section.singular)}`);
  save.addEventListener('click', async () => {
    errors.innerHTML = '';
    let body;
    try {
      body = form.read();
    } catch (err) {
      errors.append(notice(err.message, 'bad'));
      return;
    }
    save.disabled = true;
    try {
      await run(() => Editor.saveEntry(key, editing ? ref : null, body));
      show(key);
    } catch (err) {
      errors.append(problemList(err));
    } finally {
      save.disabled = false;
    }
  });
  bar.append(cancel, save);
  bodyEl.append(bar);
  form.focus();
}

function drawObjectForm(key, section) {
  const form = buildForm(key, Editor.data?.[key] || {});
  const errors = el('div', 'dsk-form-errors');
  bodyEl.append(el('div', 'dsk-bar', `<span class="dsk-bar-sub">${esc(section.subtitle)}</span>`),
                errors, form.el);
  watch(form);
  const bar = el('div', 'dsk-formbar');
  const save = el('button', 'dsk-btn dsk-btn-go', 'Save');
  save.addEventListener('click', async () => {
    errors.innerHTML = '';
    let body;
    try { body = form.read(); } catch (err) { errors.append(notice(err.message, 'bad')); return; }
    try {
      await run(() => Editor.upsert(key, null, body));
      show(key);
    } catch (err) { errors.append(problemList(err)); }
  });
  bar.append(save);
  bodyEl.append(bar);
  if (key === 'meta') drawMapArt(form);
}

async function duplicate(key, entry) {
  const section = Editor.section(key);
  const copy = JSON.parse(JSON.stringify(entry));
  if (section.id_field) {
    const taken = new Set(Editor.entries(key).map((e) => e[section.id_field]));
    let candidate = `${copy[section.id_field]}-copy`;
    let n = 2;
    while (taken.has(candidate)) candidate = `${copy[section.id_field]}-copy-${n++}`;
    copy[section.id_field] = candidate;
  }
  if (copy.name) copy.name = `${copy.name} (COPY)`;
  drawForm(key, copy, null);
}

async function confirmDelete(key, entry, ref) {
  const section = Editor.section(key);
  const id = section.id_field ? entry[section.id_field] : null;
  const label = id || entry[section.title_field] || `#${ref.index + 1}`;

  let deps = [];
  if (id) {
    try { deps = (await Editor.dependents(key, id)).dependents || []; } catch {   }
  }

  bodyEl.innerHTML = '';
  setHead(`REMOVE ${String(label).toUpperCase()}`, 'this cannot be undone from here — but the chronicle remembers');
  bodyEl.append(notice(`Remove the ${section.singular} “${label}”?`, 'warn'));

  let cascade = false;
  if (deps.length) {
    const box = el('div', 'dsk-deps');
    box.append(el('div', 'dsk-deps-head',
      `${deps.length} other ${deps.length === 1 ? 'thing points' : 'things point'} at it:`));
    box.append(el('ul', 'dsk-problems', deps.map((d) => {
      const target = Editor.section(d.section);
      return `<li><strong>${esc(target ? target.noun || target.singular : d.section)} ` +
             `${esc(d.label)}</strong> <span class="dsk-dim">(${esc(d.field)})</span></li>`;
    }).join('')));
    const check = el('label', 'dsk-field dsk-field-bool');
    const input = el('input', 'dsk-check');
    input.type = 'checkbox';
    input.addEventListener('change', () => { cascade = input.checked; });
    check.append(input, el('span', 'dsk-label',
      'Also remove or unhook everything above (otherwise the removal is refused)'));
    box.append(check);
    bodyEl.append(box);
  }

  const bar = el('div', 'dsk-formbar');
  const cancel = el('button', 'dsk-btn', 'Keep it');
  cancel.addEventListener('click', () => show(key));
  const go = el('button', 'dsk-btn dsk-btn-warn', 'Remove');
  const errors = el('div', 'dsk-form-errors');
  go.addEventListener('click', async () => {
    errors.innerHTML = '';
    try {
      await run(() => Editor.removeEntry(key, ref, cascade));
      show(key);
    } catch (err) { errors.append(problemList(err)); }
  });
  bar.append(cancel, go);
  bodyEl.append(errors, bar);
}


let showing = 0;

let unsaved = false;
function watch(form) {
  unsaved = false;
  for (const kind of ['input', 'change']) form.el.addEventListener(kind, () => { unsaved = true; });
}

async function show(key) {
  const mine = ++showing;
  unsaved = false;
  const still = () => mine === showing;
  desk.active = key;
  drawSidebar();
  bodyEl.scrollTop = 0;
  try {
    if (key === 'changes') await drawChanges(still);
    else if (key === 'survey') await drawSurvey(still);
    else drawTable(key);
  } catch (err) {
    if (!still()) return;
    bodyEl.innerHTML = '';
    bodyEl.append(problemList(err));
  }
  if (still()) readOnlyNote();
}

function readOnlyNote() {
  if (!Editor.ctx || Editor.writable() || bodyEl.querySelector('.dsk-readonly')) return;
  const n = notice(
    Editor.ctx.read_only
      ? 'This Atlas is read-only (ATLAS_READONLY=1). You can look, but nothing here will save.'
      : 'The dataset is not writable by this process — check the mount and its permissions.',
    'warn');
  n.classList.add('dsk-readonly');
  bodyEl.prepend(n);
}

export async function openDesk(sectionKey) {
  if (!root) return;
  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  focusDialog(root);
  A.closeCard?.();
  if (!booted) {
    bodyEl.innerHTML = '<div class="dsk-notice">Opening the map editor…</div>';
    try {
      await Editor.load();
      await Editor.loadRepairs();
      booted = true;
    } catch (err) {
      bodyEl.innerHTML = '';
      bodyEl.append(problemList(err));
      return;
    }
  } else if (unsaved && !sectionKey) {
    if (!bodyEl.querySelector('.dsk-kept')) {
      const kept = notice('This form was closed with changes that are not saved. They are still here.', 'info');
      kept.classList.add('dsk-kept');
      bodyEl.prepend(kept);
    }
    return;
  } else {
    await Editor.reload();
  }
  try {
    await Editor.loadRepairs();
  } catch {   }
  await show(sectionKey || desk.active);
  if ((sectionKey || desk.active) !== 'survey') refreshSurveyBadge();
}

export async function editPlace(id) {
  await openDesk('nodes');
  const entry = (Editor.data?.nodes || []).find((n) => n.id === id);
  if (entry) drawForm('nodes', entry, { id });
}

export async function newPlace() {
  await openDesk('nodes');
  drawForm('nodes', null, null);
}

export async function removePlace(id) {
  await openDesk('nodes');
  const entry = (Editor.data?.nodes || []).find((n) => n.id === id);
  if (entry) await confirmDelete('nodes', entry, { id });
}

export async function editPremise(id) {
  await openDesk('premises');
  const entry = (Editor.data?.premises || []).find((p) => p.id === id);
  if (entry) drawForm('premises', entry, { id });
}
export async function removePremise(id) {
  await openDesk('premises');
  const entry = (Editor.data?.premises || []).find((p) => p.id === id);
  if (entry) await confirmDelete('premises', entry, { id });
}

export function closeDesk() {
  if (!root) return;
  restoreFocus(root);
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
}

export function deskOpen() {
  return root?.classList.contains('open') ?? false;
}

export function buildDesk() {
  root = $('desk');
  if (!root) return;
  sideEl = $('dsk-nav');
  bodyEl = $('dsk-body');
  desk.body = bodyEl;
  titleEl = $('dsk-title');
  subEl = $('dsk-sub');
  $('dsk-close')?.addEventListener('click', () => { closeDesk(); A.recenter?.(true); });
  root.addEventListener('pointerdown', (e) => { if (e.target === root) closeDesk(); });
}
