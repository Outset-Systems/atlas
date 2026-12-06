
import { A, $, esc, getJSON, sendJSON, canAdminWrite } from './config.js';
import { makeScene } from './scene.js';
import { folds } from './fold.js';
import { opensAtFirst } from './fold-model.js';
import { button, field, input, select, check, toggle, formBox, showProblems, byFieldOf } from './alert-forms.js';
import * as M from './renewals-model.js';
import { sceneShell } from './scene-shell.js';

const API = 'api/v2/admin/renewals';
const F = folds('renewals');

let listEl, headEl, barEl, msgEl, fileEl;
const S = {
  body: null,
  error: '',
  form: null,
  armed: '',
  busy: false,
};

const tell = (text, kind = 'ok') => { if (msgEl) msgEl.innerHTML = text ? `<div class="dsk-notice dsk-notice-${kind}">${esc(text)}</div>` : ''; };

async function load() {
  try { S.body = await getJSON(API); S.error = ''; } catch (err) { S.error = err.message || String(err); }
  draw();
}

function rowHTML(r) {
  const b = M.band(r);
  const hike = r.price_change_pct !== null && r.price_change_pct >= 5
    ? `<span class="seal-renews seal-manual">up ${esc(String(r.price_change_pct))}% on the cost before</span>` : '';
  const auto = r.auto_renews
    ? `<span class="seal-renews${r.status === 'active' && r.attention ? ' seal-manual' : ''}">renews by itself</span>`
    : '<span class="seal-renews">renewed by hand</span>';
  const acts = `<span class="rn-acts">
      <button type="button" class="sp-btn" data-act="edit" data-id="${esc(r.id)}">Edit</button>
      <button type="button" class="sp-btn${S.armed === r.id ? ' sp-btn-warn' : ''}" data-act="remove" data-id="${esc(r.id)}">${S.armed === r.id ? 'Remove for good?' : 'Remove'}</button>
    </span>`;
  return `<div class="seal ${b.cls}" data-row="${esc(r.id)}" data-key="${esc(r.id)}" tabindex="0">
    <span class="seal-name">${esc(r.name)}
      ${r.vendor ? `<i class="seal-host">${esc(r.vendor)}</i>` : ''}</span>
    <span class="seal-mid">
      <span class="seal-issuer">${esc(M.costLine(r))}${r.status !== 'active' ? ` · ${esc(r.status)}` : ''}</span>${auto}${hike}
      ${r.notes ? `<span class="seal-note">${esc(r.notes)}</span>` : ''}
      ${r.url ? `<a class="seal-note" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">where it is managed</a>` : ''}
      ${acts}
    </span>
    <span class="seal-when">
      <span class="seal-days">${esc(b.word)}</span>
      <span class="seal-date">${esc(r.renews || '—')}</span>
    </span>
  </div>`;
}

function drawHead() {
  if (!headEl) return;
  if (!S.body) { headEl.innerHTML = ''; return; }
  const h = M.headParts(S.body.summary);
  const first = h.alarms.length
    ? `<span class="rt-alarm">${esc(h.alarms.join(' · '))}</span>`
    : `<span class="rt-calm">${h.tracked ? 'nothing is inside its notice window' : 'nothing tracked yet'}</span>`;
  headEl.innerHTML = first
    + h.spend.map((s) => `<span class="rt-waiting"> · ${esc(s)}</span>`).join('')
    + (h.hikes.length ? `<span class="rt-warn"> · dearer than before: ${esc(h.hikes.join(', '))}</span>` : '');
}

function draw() {
  if (!listEl) return;
  drawHead();
  for (const b of barEl.querySelectorAll('button')) b.disabled = S.busy || !S.body;
  if (!S.body) {
    listEl.innerHTML = `<div class="ldg-note">${esc(S.error ? `The renewals could not be read: ${S.error}` : 'Reading…')}</div>`;
    return;
  }
  const groups = M.groups(S.body.renewals);
  listEl.innerHTML = (S.error ? `<div class="dsk-notice dsk-notice-warn">${esc(`The renewals could not be read again: ${S.error}`)}</div>` : '')
    + '<div class="rn-new-slot"></div>'
    + (groups.map((g) => {
      const fold = `cat:${g.key}`;
      const first = opensAtFirst(g.attention + g.lapsed, groups.length);
      return `<div class="ldg-block${F.shut(fold, first)}" data-fold-box style="--z-hue:var(--gilt)">
        <div class="ldg-zhead" ${F.head(fold, first, g.head.toLowerCase())}>
          <span class="ldg-fold" aria-hidden="true">▾</span>
          <span class="ldg-zname">${esc(g.head)}</span>
          <span class="ldg-zcount">${g.members.length}${
            g.lapsed ? ` · <b class="acc-flag">${g.lapsed} past</b>` : ''}${
            g.attention ? ` · <span class="rt-warn">${g.attention} to look at</span>` : ''}</span>
        </div>
        ${g.members.map(rowHTML).join('')}
      </div>`;
    }).join('') || '<div class="ldg-note">Nothing is tracked yet. Add what you pay for, or import a CSV: a name column is enough, and cost, renewal date, vendor and cycle are read when they are there.</div>');
  if (S.form?.el) {
    const seat = S.form.id
      ? listEl.querySelector(`[data-row="${CSS.escape(S.form.id)}"]`)
      : listEl.querySelector('.rn-new-slot');
    if (seat && S.form.id) { seat.closest('.ldg-block')?.classList.remove('ldg-folded'); seat.after(S.form.el); }
    else if (seat) seat.append(S.form.el);
    else S.form = null;
  }
}

function formFor(r) {
  const b = S.body;
  const was = r || {};
  const name = input('text', was.name || '');
  const vendor = input('text', was.vendor || '');
  const category = select(b.categories.map((c) => [c, c]), was.category || 'subscription');
  const cost = input('number', was.cost ?? '', 'dsk-input dsk-mono al-num');
  cost.min = '0'; cost.step = '0.01';
  const currency = input('text', was.currency || 'USD', 'dsk-input dsk-mono al-num');
  currency.maxLength = 3;
  const quantity = input('number', String(was.quantity ?? 1), 'dsk-input dsk-mono al-num');
  quantity.min = '0'; quantity.step = '1';
  const cycle = select(b.cycles.map((c) => [c, { monthly: 'monthly', annual: 'yearly', multi_year: 'a term of years', one_time: 'once' }[c] || c]), was.cycle || 'annual');
  const term = input('number', was.term_years ?? '', 'dsk-input dsk-mono al-num');
  term.min = '1'; term.max = '50'; term.step = '1';
  const renews = input('date', was.renews || '');
  const notice = input('number', String(was.notice_days ?? 30), 'dsk-input dsk-mono al-num');
  notice.min = '0'; notice.max = '730'; notice.step = '1';
  const auto = check(was.auto_renews);
  const status = select(b.statuses.map((s) => [s, s]), was.status || 'active');
  const url = input('url', was.url || '');
  const notes = input('text', was.notes || '');
  const num = (el) => (el.value === '' ? '' : Number(el.value));
  const read = () => ({
    ...(was.id ? { id: was.id } : {}),
    name: name.value.trim(), vendor: vendor.value.trim(), category: category.value,
    cost: cost.value === '' ? 0 : Number(cost.value), currency: currency.value.trim().toUpperCase(),
    quantity: num(quantity), cycle: cycle.value, term_years: term.value === '' ? null : Number(term.value),
    renews: renews.value, notice_days: num(notice), auto_renews: auto.checked, status: status.value,
    url: url.value.trim(), notes: notes.value.trim(),
  });
  return formBox('rn-form', [
    field('name', 'NAME', name),
    field('vendor', 'VENDOR', vendor),
    field('category', 'KIND', category),
    field('cost', 'COST (EACH, PER CYCLE)', cost),
    field('currency', 'CURRENCY', currency),
    field('quantity', 'HOW MANY', quantity),
    field('cycle', 'BILLED', cycle),
    field('term_years', 'TERM (YEARS)', term, 'For a term of years: spreads the cost over them.'),
    field('renews', 'RENEWS ON', renews),
    field('notice_days', 'NOTICE (DAYS)', notice, 'How long before that day it needs a look.'),
    toggle('auto_renews', 'Renews by itself', auto),
    field('status', 'STATUS', status, 'watch: decided, keeping an eye on it. cancelled and expired cost nothing.'),
    field('url', 'WHERE IT IS MANAGED', url),
    field('notes', 'NOTE', notes),
  ], was.id ? 'SAVE' : 'ADD', () => save(read()), closeForm, [], () => S.busy);
}

function openForm(id) {
  if (!S.body) return;
  S.armed = '';
  tell('');
  const r = id ? S.body.renewals.find((x) => x.id === id) : null;
  if (id && !r) return;
  S.form = { id: id || '', el: formFor(r) };
  draw();
  S.form.el.querySelector('input')?.focus();
}

function closeForm() {
  const id = S.form?.id;
  S.form = null;
  draw();
  (id ? listEl.querySelector(`[data-act="edit"][data-id="${CSS.escape(id)}"]`) : barEl.querySelector('[data-act="add"]'))?.focus();
}

async function write(path, payload, okText) {
  S.busy = true;
  draw();
  const r = await sendJSON(path, { ...payload, expect: S.body.stamp });
  S.busy = false;
  if (r.ok && r.body.renewals) {
    S.body = { ...S.body, ...r.body };
    S.error = '';
    tell(okText(r.body));
  } else {
    if (r.status === 409) await load();
    tell(r.body.error || 'That could not be saved.', 'bad');
  }
  return r;
}

async function save(record) {
  const checks = M.check(record);
  if (checks.length) { showProblems(S.form?.el, byFieldOf(checks)); return; }
  const form = S.form;
  const r = await write(API, { renewal: record }, () => (record.id ? 'Saved.' : 'Added.'));
  if (r.ok) S.form = null;
  draw();
  if (!r.ok && r.status === 422 && form?.el) {
    const { byField, general } = M.problemsByField(r.body.problems);
    showProblems(form.el, byField, general);
  }
}

async function removeOne(id) {
  if (S.armed !== id) { S.armed = id; draw(); listEl.querySelector(`[data-act="remove"][data-id="${CSS.escape(id)}"]`)?.focus(); return; }
  S.armed = '';
  if (S.form?.id === id) S.form = null;
  await write(`${API}/${encodeURIComponent(id)}/delete`, {}, () => 'Removed.');
  draw();
}

async function importFile(file) {
  if (!file) return;
  if (file.size > 512 * 1024) { tell('That file is over 512 KB.', 'bad'); return; }
  const text = await file.text();
  const r = await write(`${API}/import`, { csv: text }, (body) => M.importLine(body.imported));
  if (!r.ok && r.status === 422) tell(`${r.body.error}: ${(r.body.problems || []).join(' ')}`, 'bad');
  draw();
}

const scene = makeScene({
  id: 'renewals', closeId: 'rn-close',
  build: () => { S.armed = ''; tell(''); draw(); load(); },
  onClose: () => { S.form = null; S.armed = ''; },
});
export const openRenewals = scene.open;
export const closeRenewals = scene.close;

function describeRenewal(row) {
  const r = (S.body?.renewals || []).find((x) => String(x.id) === row.dataset.key);
  if (!r) return null;
  const b = M.band(r);
  const actions = [];
  if (r.url) actions.push({ main: true, label: 'Where it is managed ↗', href: r.url });
  actions.push({ label: 'Edit', run: () => openForm(r.id) });
  actions.push({ label: S.armed === r.id ? 'Remove for good?' : 'Remove', run: () => removeOne(r.id) });
  return {
    kicker: `RENEWAL · ${String(M.CATEGORY_WORDS[r.category] || r.category || '').toUpperCase()}`,
    name: r.name,
    state: { 's-lapsed': 'down', 's-soon': 'degraded', 's-watch': 'degraded', 's-calm': 'healthy' }[b.cls] || '',
    stateWord: b.word,
    role: r.vendor || '',
    lore: r.notes || '',
    facts: [['Costs', M.costLine(r)], ['Renews', r.renews || '—'], ['How', r.auto_renews ? 'by itself' : 'by hand'],
      ['Status', r.status || ''], ['Change', r.price_change_pct != null ? `${r.price_change_pct}% on the cost before` : '']],
    actions,
  };
}

export function buildRenewalsScene() {
  if (!canAdminWrite() || !scene.mount()) return;
  listEl = $('rn-list'); headEl = $('rn-head'); barEl = $('rn-bar'); msgEl = $('rn-msg');
  fileEl = input('file');
  fileEl.accept = '.csv,text/csv';
  fileEl.hidden = true;
  fileEl.addEventListener('change', () => { const f = fileEl.files?.[0]; fileEl.value = ''; importFile(f); });
  const add = button('sp-btn sp-btn-go', 'ADD', () => openForm(''));
  add.dataset.act = 'add';
  const exp = document.createElement('a');
  exp.className = 'sp-btn';
  exp.href = `${API}/export`;
  exp.textContent = 'EXPORT CSV';
  exp.setAttribute('download', 'renewals.csv');
  barEl.append(add, button('sp-btn', 'IMPORT CSV', () => fileEl.click()), exp, fileEl);
  sceneShell($('renewals'), { rows: '.seal[data-key]', describe: describeRenewal, hint: 'Pick a renewal to see what it costs and when it renews.' });
  F.wire(listEl);
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b || S.busy) return;
    if (b.dataset.act === 'edit') openForm(b.dataset.id);
    else if (b.dataset.act === 'remove') removeOne(b.dataset.id);
  });
}
