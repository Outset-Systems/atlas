
import { A, $, esc } from './config.js';
import * as M from './alerts-model.js';
import * as Store from './alert-store.js';
import {
  t, tOr, list, clock, stamp, field, input, select, check, toggle, showProblems, byFieldOf, formBox,
  noticeHTML, offHTML, answerNotice, keepFocus, focusKey, refocus, sameEntry,
} from './alert-forms.js';

const POLL_MS = 60000;

const S = {
  deliveries: null,
  delError: '',
  form: null,
  ruleForm: null,
  digestEl: null,
  digestDirty: false,
  digestWas: null,
  parts: {},
  msg: null,
  busy: false,
  tests: {},
  armed: '',
  armedRule: '',
};

let sec = null;
let el = {};
let timer = 0;
let open = false;

const body = () => Store.ALERTS.body;
const unfolded = () => Boolean(sec && !sec.hidden && !sec.classList.contains('closed'));


function frame() {
  sec = $('sp-alerts');
  if (!sec) return false;
  sec.hidden = !A.MAY_ALERTS;
  if (sec.hidden) return false;
  if (el.main && sec.contains(el.main)) return true;
  sec.innerHTML = `
    <button class="sp-sub" type="button">${esc(t('alerts_setup_title'))} <span class="sp-sub-plain">· ${esc(t('alerts_setup_sub'))}</span></button>
    <div class="sp-sec-body al-setup">
      <p class="acct-note">${esc(t('alerts_setup_note'))}</p>
      <div class="al-strip" aria-live="polite"></div>
      <div class="al-msg" aria-live="polite"></div>
      <div class="al-main"></div>
    </div>`;
  el = {
    strip: sec.querySelector('.al-strip'),
    msg: sec.querySelector('.al-msg'),
    main: sec.querySelector('.al-main'),
  };
  el.main.addEventListener('click', onClick);
  el.main.addEventListener('change', onChange);
  A.applySettingsFolds?.();
  return true;
}


function tell(text, kind = 'info', problems = []) {
  S.msg = text ? { kind, text, problems } : null;
  if (el.msg) el.msg.innerHTML = noticeHTML(S.msg);
}

function drawStrip() {
  if (!el.strip) return;
  const b = body();
  if (!b) { el.strip.innerHTML = ''; return; }
  const state = M.onOff(b.status, t);
  const bits = M.statusBits(b.status, clock, t);
  const overN = Object.keys(M.overMap(b)).length;
  const promNote = M.promTroubleNote(b.status, stamp, t);
  const notes = promNote ? [...state.notes, promNote] : state.notes;
  el.strip.innerHTML = `
    <div class="al-status">
      <span class="al-onoff ${state.off ? 'al-is-off' : 'al-is-on'}">
        <span class="svc-health ${state.off ? '' : 'h-up'}" aria-hidden="true"></span>${esc(state.off ? t('alerts_off') : t('alerts_on'))}</span>
      ${bits.map((x, i) => `<span class="al-bit${i === 0 && list(b.status.hosts).length ? ' al-mono' : ''}${overN > 0 && i === bits.length - 1 ? ' al-warn' : ''}">${esc(x)}</span>`).join('')}
    </div>
    ${notes.length && !state.off ? `<ul class="al-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
}

const RULES_HERE = {
  rite: { sec: 'rites', title: 'alerts_t_rites', field: 'alerts_f_rite', none: 'alerts_rites_none',
          items: M.rites, always: true, uncharted: 'alerts_rites_uncharted', minutes: 0, never: [] },
  upstream: { sec: 'upstreams', title: 'alerts_t_upstreams', field: 'alerts_f_upstream', none: 'alerts_upstreams_none',
              items: M.upstreams, minutes: M.DEFAULT_RULE_MINUTES.state, never: ['slumbering'] },
};

const SWITCHES = [
  { key: 'tripwires', cls: 'al-form-trip', title: 'alerts_t_tripwires', on: 'alerts_f_tripwires_on', sentence: M.tripwireSentence },
  { key: 'renewals', cls: 'al-form-renew', title: 'alerts_t_renewals', on: 'alerts_f_renewals_on', sentence: M.renewalSentence },
  { key: 'certificates', cls: 'al-form-certs', title: 'alerts_t_certificates', on: 'alerts_f_certificates_on', sentence: M.certificateSentence, days: true },
];
const partEls = () => Object.values(S.parts).map((p) => p.el).filter(Boolean);
const partsDirty = () => Object.values(S.parts).some((p) => p.dirty);
function dropParts(all = false) {
  for (const [k, p] of Object.entries(S.parts)) if (all || !p.dirty) delete S.parts[k];
}

function draw() {
  if (!el.main) return;
  drawStrip();
  if (el.msg) el.msg.innerHTML = noticeHTML(S.msg);
  const b = body();
  if (!b) {
    el.main.innerHTML = Store.ALERTS.error
      ? `<div class="dsk-notice dsk-notice-bad">${esc(t('alerts_failed', { why: Store.ALERTS.error }))}</div>`
      : `<div class="dsk-notice">${esc(t('alerts_loading'))}</div>`;
    return;
  }
  const state = M.onOff(b.status, t);
  if (state.off) { S.form = null; S.ruleForm = null; el.main.innerHTML = offHTML(state); return; }
  const stale = Store.ALERTS.error ? `<div class="dsk-notice dsk-notice-warn">${esc(t('alerts_failed', { why: Store.ALERTS.error }))}</div>` : '';
  el.main.innerHTML = `${stale}
    ${section('destinations', 'alerts_t_destinations', 'add-dest', 'alerts_add_destination', destinationsHTML())}
    ${overHTML()}
    ${Object.entries(RULES_HERE).map(([kind, def]) => (drawn(kind)
    ? section(def.sec, def.title, `add-${kind}`, 'alerts_add_rule', rulesHTML(kind)) : '')).join('')}
    ${orphansHTML()}
    ${section('digest', 'alerts_t_digest', '', '', '')}
    ${SWITCHES.map((sw) => section(sw.key, sw.title, '', '', '')).join('')}
    ${section('deliveries', 'alerts_t_deliveries', '', '', '<div class="al-log-slot"></div>')}`;
  if (S.form?.el) el.main.querySelector('[data-sec="destinations"] .al-slot')?.append(S.form.el);
  if (S.ruleForm) el.main.querySelector(`[data-sec="${RULES_HERE[S.ruleForm.kind].sec}"] .al-slot`)?.append(S.ruleForm.el);
  if (!S.digestEl) S.digestEl = digestForm();
  el.main.querySelector('[data-sec="digest"] .al-slot')?.append(S.digestEl);
  for (const sw of SWITCHES) {
    if (!S.parts[sw.key]) S.parts[sw.key] = switchForm(sw);
    el.main.querySelector(`[data-sec="${sw.key}"] .al-slot`)?.append(S.parts[sw.key].el);
  }
  for (const x of el.main.querySelectorAll('[data-act="add-dest"]')) x.disabled = S.busy || Boolean(S.form);
  for (const [kind, def] of Object.entries(RULES_HERE)) {
    const canAdd = body().doc.destinations.length > 0 && def.items(A.DATA).length > 0;
    for (const x of el.main.querySelectorAll(`[data-act="add-${kind}"]`)) x.disabled = S.busy || Boolean(S.ruleForm) || !canAdd;
  }
  drawDeliveries();
}

function section(key, titleKey, act, actKey, inner) {
  return `<section class="al-sec" data-sec="${key}" aria-label="${esc(t(titleKey))}">
      <header class="al-sec-head"><h3 class="al-sec-title">${esc(t(titleKey))}</h3>
        ${act ? `<button type="button" class="dsk-btn dsk-btn-sm" data-act="${act}">${esc(t(actKey))}</button>` : ''}</header>
      ${inner}
      <div class="al-slot"></div>
    </section>`;
}

function secretPhrase(d) {
  const name = M.secretName(d.secret);
  if (!name) return t('alerts_secret_none');
  return d.secret_bound === false ? t('alerts_secret_unbound', { name }) : t('alerts_secret_bound', { name });
}

function destinationsHTML() {
  const dests = body().doc.destinations;
  if (!dests.length) return `<p class="al-empty">${esc(t('alerts_dest_none'))}</p>`;
  return `<ul class="al-list">${dests.map((d) => {
    const test = S.tests[d.id];
    const editing = S.form?.id === d.id;
    const armed = S.armed === d.id;
    return `<li class="al-row${editing ? ' al-editing' : ''}" data-dest="${esc(d.id)}">
        <div class="al-row-head">
          <span class="al-name">${esc(d.name || d.id)}</span>
          <span class="al-kind">${esc(kindWord(d.kind))}</span>
          <span class="al-acts">
            <button type="button" class="dsk-btn dsk-btn-sm" data-act="test" data-id="${esc(d.id)}"${test?.pending ? ' disabled' : ''}>${esc(test?.pending ? t('alerts_testing') : t('alerts_test'))}</button>
            <button type="button" class="dsk-btn dsk-btn-sm" data-act="edit" data-id="${esc(d.id)}">${esc(t('alerts_edit'))}</button>
            <button type="button" class="dsk-btn dsk-btn-sm${armed ? ' dsk-btn-warn' : ''}" data-act="remove" data-id="${esc(d.id)}">${esc(armed ? t('alerts_remove_sure') : t('alerts_remove'))}</button>
          </span>
        </div>
        <span class="al-mono al-url">${esc(M.shownAddress(d.url))}</span>
        <span class="al-quiet${d.secret && d.secret_bound === false ? ' al-warn' : ''}">${esc(secretPhrase(d))}</span>
        ${test && !test.pending ? `<span class="al-test al-tone-${test.tone}" role="status">${esc(test.text)}</span>` : ''}
      </li>`;
  }).join('')}</ul>`;
}

const drawn = (kind) => Boolean(RULES_HERE[kind].always || RULES_HERE[kind].items(A.DATA).length || S.ruleForm?.kind === kind);

function rulesHTML(kind) {
  const b = body();
  const def = RULES_HERE[kind];
  const known = new Set(def.items(A.DATA).map((r) => r.id));
  const rules = list(b.doc.rules).filter((r) => {
    const tg = M.targetOf(r);
    return tg && tg.kind === kind && (!A.DATA || known.has(tg.id));
  });
  if (!rules.length) {
    return `<p class="al-empty">${esc(t(known.size || !A.DATA ? def.none : def.uncharted || def.none))}</p>`;
  }
  const ctx = { data: A.DATA, destinations: b.doc.destinations };
  const held = M.suspendedIds(b);
  return `<ul class="al-list">${rules.map((r) => {
    const on = M.ruleOn(r);
    const armed = S.armedRule === r.id;
    const editing = S.ruleForm?.id === r.id;
    const unasked = M.unaskedNote(M.targetOf(r), A.signalsFeed, A.DATA, tOr);
    return `<li class="al-row${on ? '' : ' al-paused'}${editing ? ' al-editing' : ''}" data-rule="${esc(r.id)}">
        <div class="al-row-head">
          <input type="checkbox" class="dsk-check" data-act="toggle-rule" data-id="${esc(r.id)}"${on ? ' checked' : ''}${S.busy ? ' disabled' : ''}
            aria-label="${esc(`${t('alerts_rule_on')}: ${r.name || r.id}`)}" title="${esc(t('alerts_rule_on'))}">
          <span class="al-name">${esc(r.name || r.id)}</span>
          ${on ? '' : `<span class="al-tag">${esc(t('alerts_rule_paused'))}</span>`}
          <span class="al-acts">
            <button type="button" class="dsk-btn dsk-btn-sm" data-act="edit-${kind}" data-id="${esc(r.id)}">${esc(t('alerts_edit'))}</button>
            <button type="button" class="dsk-btn dsk-btn-sm${armed ? ' dsk-btn-warn' : ''}" data-act="remove-rule" data-id="${esc(r.id)}">${esc(armed ? t('alerts_remove_sure') : t('alerts_remove'))}</button>
          </span>
        </div>
        <p class="al-sentence">${esc(M.ruleSentence(r, ctx, t))}</p>
        ${r.note ? `<p class="al-quiet al-note">${esc(r.note)}</p>` : ''}
        ${held.has(String(r.id)) ? `<p class="al-warn al-note">${esc(t('alerts_suspended'))}</p>` : ''}
        ${unasked ? `<p class="al-warn al-note">${esc(unasked)}</p>` : ''}
      </li>`;
  }).join('')}</ul>`;
}

function ruleForm(kind, was) {
  const b = body();
  const doc = b.doc;
  const def = RULES_HERE[kind];
  const name = input('text', was.name);
  name.maxLength = 80;
  const target = select([['', t('alerts_pick')], ...def.items(A.DATA).map((x) => [x.id, x.name])], was.target?.id || '');
  const note = input('text', was.note || '', 'dsk-input al-wide');
  note.maxLength = 300;
  const states = document.createElement('div');
  states.className = 'al-states';
  const chosen = new Set(list(was.to));
  for (const s of b.states.filter((x) => chosen.has(x) || !def.never.includes(x))) {
    const box = check(chosen.has(s));
    box.value = s;
    const lab = document.createElement('label');
    lab.className = 'nv-toggle';
    lab.append(box, document.createTextNode(` ${M.stateLabel(s, t)}`));
    states.append(lab);
  }
  const statesField = document.createElement('fieldset');
  statesField.className = 'nv-field al-field al-fieldset';
  statesField.dataset.field = 'to';
  const legend = document.createElement('legend');
  legend.className = 'nv-label';
  legend.textContent = t('alerts_f_states');
  const statesProblem = document.createElement('span');
  statesProblem.className = 'al-problem';
  statesProblem.dataset.for = 'to';
  statesField.append(legend, states, statesProblem);
  const minutes = input('number', String(was.for_minutes ?? 0), 'dsk-input dsk-mono al-num');
  minutes.min = '0';
  minutes.max = '1440';
  minutes.step = '1';
  const dest = select([['', t('alerts_pick')], ...doc.destinations.map((d) => [d.id, d.name || d.id])], was.destination || '');
  const enabled = check(M.ruleOn(was));
  const sentence = document.createElement('p');
  sentence.className = 'al-sentence al-preview';
  sentence.setAttribute('aria-live', 'polite');
  const why = document.createElement('span');
  why.className = 'al-warn al-note';
  why.setAttribute('role', 'status');
  const targetField = field('target', t(def.field), target);
  target.after(why);
  const read = () => ({
    ...was,
    name: name.value.trim(),
    note: note.value.trim(),
    enabled: enabled.checked,
    target: { kind, id: target.value },
    to: [...states.querySelectorAll('input:checked')].map((x) => x.value),
    for_minutes: minutes.value === '' ? '' : Number(minutes.value),
    destination: dest.value,
  });
  const preview = () => {
    const entry = read();
    sentence.textContent = M.ruleSentence(entry, { data: A.DATA, destinations: doc.destinations }, t);
    why.textContent = M.unaskedNote(entry.target, A.signalsFeed, A.DATA, tOr);
    why.hidden = !why.textContent;
  };
  preview();
  const box = formBox(`al-form-${kind}`, [
    field('name', t('alerts_f_rule_name'), name),
    targetField,
    field('note', t('alerts_f_note'), note),
    statesField,
    field('for_minutes', t('alerts_f_minutes'), minutes),
    field('destination', t('alerts_f_dest'), dest),
    toggle('enabled', t('alerts_f_enabled'), enabled),
  ], t('alerts_save'), () => saveRule(was.id || '', read()), closeRuleForm, [sentence], () => S.busy);
  box.addEventListener('input', preview);
  box.addEventListener('change', preview);
  return box;
}

function openRuleForm(kind, id) {
  S.armedRule = '';
  S.msg = null;
  const was = id ? body().doc.rules.find((r) => r.id === id)
    : { enabled: true, to: ['down'], for_minutes: RULES_HERE[kind].minutes, target: { kind, id: '' } };
  if (!was) return;
  S.ruleForm = { kind, id, was: Store.clone(was), el: ruleForm(kind, was) };
  draw();
  S.ruleForm.el.querySelector('input, select')?.focus();
}

function closeRuleForm() {
  const kind = S.ruleForm?.kind;
  S.ruleForm = null;
  S.msg = null;
  draw();
  el.main.querySelector(`[data-act="add-${kind}"]`)?.focus({ preventScroll: true });
}

async function saveRule(id, entry) {
  const form = S.ruleForm?.el;
  const checks = M.checkRule(entry, { destinations: body().doc.destinations }, t);
  if (checks.length) { showProblems(form, byFieldOf(checks)); tell(t('alerts_fix'), 'warn'); return; }
  const rules = body().doc.rules;
  const at = id ? rules.findIndex((r) => r.id === id) : rules.length;
  const label = id || M.slugFor(entry.name, rules.map((r) => r.id), 'rule');
  const was = S.ruleForm?.was;
  await saveChange((doc) => {
    const i = id ? doc.rules.findIndex((r) => r.id === id) : -1;
    if (id && (i < 0 || !sameEntry(doc.rules[i], was))) return Store.CONFLICT;
    const built = { ...entry, for_minutes: Number(entry.for_minutes) || 0 };
    if (i >= 0) doc.rules[i] = { ...doc.rules[i], ...built };
    else doc.rules.push({ ...built, id: M.slugFor(entry.name, doc.rules.map((r) => r.id), 'rule') });
    return true;
  }, { form, prefix: `rules[${Math.max(at, 0)}]`, label: `rule ${label}` },
  (ok) => { if (ok) S.ruleForm = null; }, [`[data-act="add-${entry.target.kind}"]`]);
}

async function toggleRule(id, on) {
  const had = body().doc.rules.find((r) => r.id === id);
  if (!had) return;
  const was = Store.clone(had);
  await saveChange((doc) => {
    const i = doc.rules.findIndex((r) => r.id === id);
    if (i < 0 || !sameEntry(doc.rules[i], was)) return Store.CONFLICT;
    doc.rules[i] = { ...doc.rules[i], enabled: Boolean(on) };
    return true;
  }, {}, () => {}, [`[data-act="toggle-rule"][data-id="${CSS.escape(id)}"]`]);
}

function overHTML() {
  const b = body();
  const over = M.overMap(b);
  const rows = list(b.doc.rules).filter((r) => r && M.ruleOn(r) && Object.hasOwn(over, String(r.id)));
  if (!rows.length) return '';
  const ctx = { data: A.DATA, destinations: b.doc.destinations };
  const inner = `<ul class="al-list">${rows.map((r) => `<li class="al-row al-over" data-rule="${esc(r.id)}">
      <div class="al-row-head">
        <span class="al-name">${esc(r.name || r.id)}</span>
        <span class="al-tag al-tag-over">${esc(t('alerts_rule_over'))}</span>
      </div>
      <p class="al-sentence">${esc(M.ruleSentence(r, ctx, t))}</p>
      <p class="al-warn al-note">${esc(M.overLine(r, over[String(r.id)], stamp, t))}</p>
    </li>`).join('')}</ul>`;
  return section('over', 'alerts_t_over', '', '', inner);
}

function orphansHTML() {
  const lost = M.unreachableRules(body().doc.rules, A.DATA);
  if (!lost || !lost.length) return '';
  const ctx = { data: A.DATA, destinations: body().doc.destinations };
  const inner = `<p class="al-quiet">${esc(t('alerts_orphans_note'))}</p><ul class="al-list">${lost.map((r) => {
    const id = typeof r.id === 'string' ? r.id : '';
    const armed = id && S.armedRule === id;
    return `<li class="al-row${M.ruleOn(r) ? '' : ' al-paused'}">
        <div class="al-row-head">
          <span class="al-name">${esc(r.name || r.id || '')}</span>
          ${id ? `<span class="al-acts"><button type="button" class="dsk-btn dsk-btn-sm${armed ? ' dsk-btn-warn' : ''}" data-act="remove-rule" data-id="${esc(id)}">${esc(armed ? t('alerts_remove_sure') : t('alerts_remove'))}</button></span>` : ''}
        </div>
        <p class="al-sentence">${esc(M.ruleSentence(r, ctx, t))}</p>
      </li>`;
  }).join('')}</ul>`;
  return section('orphans', 'alerts_t_orphans', '', '', inner);
}

async function removeOrphan(id) {
  if (S.armedRule !== id) {
    S.armedRule = id;
    draw();
    el.main.querySelector(`[data-act="remove-rule"][data-id="${CSS.escape(id)}"]`)?.focus();
    return;
  }
  S.armedRule = '';
  await saveChange((doc) => { doc.rules = doc.rules.filter((r) => !(r && r.id === id)); },
    {}, () => {}, ['[data-act="remove-rule"]', '[data-act="add-dest"]']);
}

function drawDeliveries() {
  const slot = el.main?.querySelector('.al-log-slot');
  if (!slot) return;
  if (!S.deliveries) {
    slot.innerHTML = S.delError
      ? `<p class="al-empty">${esc(t('alerts_deliveries_failed', { why: S.delError }))}</p>`
      : `<p class="al-empty">${esc(t('alerts_loading'))}</p>`;
    return;
  }
  const ctx = { rules: body()?.doc.rules, destinations: body()?.doc.destinations };
  const warn = S.delError ? `<p class="al-empty">${esc(t('alerts_deliveries_failed', { why: S.delError }))}</p>` : '';
  if (!S.deliveries.length) { slot.innerHTML = `${warn}<p class="al-empty">${esc(t('alerts_deliveries_none'))}</p>`; return; }
  const DOT = { up: 'h-up', warn: 'h-degraded', down: 'h-down' };
  slot.innerHTML = `${warn}<ul class="al-log">${S.deliveries.map((row) => {
    const at = M.toMs(row.at);
    return `<li class="al-log-row">
        <span class="al-mono al-when"${row.at ? ` title="${esc(String(row.at))}"` : ''}>${esc(at === null ? '' : stamp(at))}</span>
        <span class="al-log-line"><span class="svc-health ${DOT[M.outcomeTone(row.outcome)]}" aria-hidden="true"></span>${esc(M.deliveryLine(row, ctx, t))}</span>
      </li>`;
  }).join('')}</ul>`;
}


const kinds = () => M.kindList(body()?.kinds);
const kindWord = (kind) => tOr(`alerts_kind_${kind}`, kinds().find((k) => k.kind === kind)?.label || kind || '');

function control(f, value) {
  if (f.type === 'select') {
    return select(list(f.options).filter(Array.isArray).map(([v, plain, key]) => [v, tOr(key, plain || v)]), value ?? '');
  }
  if (f.type === 'url') {
    const box = input('url', value, 'dsk-input dsk-mono al-wide');
    box.placeholder = f.placeholder || '';
    box.spellcheck = false;
    return box;
  }
  if (f.type === 'email') {
    const box = input('email', value || '', 'dsk-input dsk-mono');
    box.placeholder = f.placeholder || '';
    box.spellcheck = false;
    return box;
  }
  if (f.type === 'secret-name') {
    const box = input('text', value || '', 'dsk-input dsk-mono');
    box.placeholder = f.placeholder || '';
    box.maxLength = 40;
    box.spellcheck = false;
    box.autocomplete = 'off';
    return box;
  }
  const box = input('text', value);
  if (f.placeholder) box.placeholder = f.placeholder;
  return box;
}

function destinationForm(was = {}) {
  const editing = Boolean(was.id);
  const offered = kinds();
  const name = input('text', was.name);
  name.maxLength = 60;
  const kind = select(offered.map((k) => [k.kind, kindWord(k.kind)]), was.kind || offered[0]?.kind || '');
  const fieldsOf = (k) => (offered.find((x) => x.kind === k) || offered[0] || { fields: [] }).fields;
  const unbound = editing && M.secretName(was.secret) && was.secret_bound === false;
  const bind = check(false);
  const bindField = unbound ? toggle('bind', t('alerts_f_bind', { name: M.secretName(was.secret) }), bind) : null;
  const boxes = {};
  let fields = [];
  let seats = [];
  const shape = (fs) => fs.map((f) => `${f.name}:${f.type}:${f.label || ''}:${f.hint || ''}`).join(',');
  const draw = (fs) => {
    const typed = Object.fromEntries(Object.entries(boxes).map(([n, b]) => [n, b.value]));
    for (const n of Object.keys(boxes)) delete boxes[n];
    seats = fs.map((f) => {
      boxes[f.name] = control(f, f.name in typed ? typed[f.name] : was[f.name]);
      return field(f.name, tOr(f.label, f.text), boxes[f.name], f.hint ? tOr(f.hint, f.hint_text) : '');
    });
    if (bindField && boxes.secret) seats.push(bindField);
    fields = fs;
  };
  draw(fieldsOf(kind.value));
  const kindField = field('kind', t('alerts_f_kind'), kind);
  kind.addEventListener('change', () => {
    const next = fieldsOf(kind.value);
    if (shape(next) === shape(fields)) {
      for (const f of next) if (boxes[f.name] && 'placeholder' in boxes[f.name]) boxes[f.name].placeholder = f.placeholder || '';
      fields = next;
      return;
    }
    const gone = seats;
    draw(next);
    kindField.after(...seats);
    for (const s of gone) if (!seats.includes(s)) s.remove();
  });
  const hosts = list(body().status.hosts);
  const note = document.createElement('p');
  note.className = 'nv-form-note';
  note.textContent = hosts.length ? t('alerts_hosts_hint', { hosts: hosts.join(', ') }) : '';
  return formBox('al-form-dest', [
    field('name', t('alerts_f_name'), name),
    kindField,
    ...seats,
  ], t('alerts_save'), () => saveDestination(was.id || '', {
    name: name.value.trim(), kind: kind.value, ...M.destinationValues(fields, (n) => boxes[n]?.value),
    ...(unbound && bind.checked && boxes.secret ? { bind: true } : {}),
  }), closeForm, [note], () => S.busy);
}

function digestForm() {
  const b = body();
  const doc = b.doc;
  S.digestWas = Store.clone(doc.digest);
  const g = { hour: 8, cert_days: 30, review_days: 90, drift: true, uncharted: false, ...doc.digest };
  const enabled = check(g.enabled);
  const hour = select(Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, '0')}:00`]), String(Number(g.hour) || 0));
  const dest = select([['', t('alerts_pick')], ...doc.destinations.map((d) => [d.id, d.name || d.id])], g.destination || '');
  const cert = input('number', String(g.cert_days ?? 30), 'dsk-input dsk-mono al-num');
  const review = input('number', String(g.review_days ?? 90), 'dsk-input dsk-mono al-num');
  cert.min = '1'; cert.max = '365'; cert.step = '1';
  review.min = '1'; review.max = '3650'; review.step = '1';
  const drift = check(g.drift);
  const support = M.unchartedSupport(b, t);
  const uncharted = check(support.ok && g.uncharted);
  uncharted.disabled = !support.ok;
  const unchartedLabel = toggle('uncharted', t('alerts_f_uncharted'), uncharted);
  if (!support.ok) {
    const why = document.createElement('span');
    why.className = 'al-hint';
    why.textContent = ` (${support.why})`;
    unchartedLabel.append(why);
    unchartedLabel.classList.add('al-off-choice');
  }
  const sentence = document.createElement('p');
  sentence.className = 'al-sentence al-preview';
  sentence.setAttribute('aria-live', 'polite');
  const read = () => ({
    ...doc.digest,
    enabled: enabled.checked,
    hour: Number(hour.value),
    destination: dest.value,
    cert_days: cert.value === '' ? '' : Number(cert.value),
    review_days: review.value === '' ? '' : Number(review.value),
    drift: drift.checked,
    uncharted: support.ok ? uncharted.checked : Boolean(doc.digest.uncharted),
  });
  const preview = () => { sentence.textContent = M.digestSentence(read(), { destinations: doc.destinations }, t); };
  preview();
  const box = formBox('al-form-digest', [
    toggle('enabled', t('alerts_f_digest_on'), enabled),
    field('hour', t('alerts_f_hour'), hour),
    field('destination', t('alerts_f_dest'), dest),
    field('cert_days', t('alerts_f_cert_days'), cert),
    field('review_days', t('alerts_f_review_days'), review),
    toggle('drift', t('alerts_f_drift'), drift),
    unchartedLabel,
  ], t('alerts_save'), () => saveDigest(read()), null, [sentence], () => S.busy);
  box.addEventListener('input', () => { S.digestDirty = true; preview(); });
  box.addEventListener('change', () => { S.digestDirty = true; preview(); });
  return box;
}

function switchForm(sw) {
  const doc = body().doc;
  const part = { el: null, dirty: false, was: Store.clone(doc[sw.key]) };
  const g = { enabled: false, destination: null, ...(sw.days ? { days: 30 } : {}), ...doc[sw.key] };
  const enabled = check(g.enabled);
  const dest = select([['', t('alerts_pick')], ...doc.destinations.map((d) => [d.id, d.name || d.id])], g.destination || '');
  const days = sw.days ? input('number', String(g.days ?? 30), 'dsk-input dsk-mono al-num') : null;
  if (days) { days.min = '1'; days.max = '365'; days.step = '1'; }
  const sentence = document.createElement('p');
  sentence.className = 'al-sentence al-preview';
  sentence.setAttribute('aria-live', 'polite');
  const read = () => ({
    ...doc[sw.key],
    enabled: enabled.checked,
    destination: dest.value,
    ...(days ? { days: days.value === '' ? '' : Number(days.value) } : {}),
  });
  const preview = () => { sentence.textContent = sw.sentence(read(), { destinations: doc.destinations }, t); };
  preview();
  const rows = [
    toggle('enabled', t(sw.on), enabled),
    field('destination', t('alerts_f_dest'), dest),
  ];
  if (days) rows.push(field('days', t('alerts_f_certificates_days'), days));
  part.el = formBox(sw.cls, rows, t('alerts_save'), () => saveSwitch(sw, read()), null, [sentence], () => S.busy);
  part.el.addEventListener('input', () => { part.dirty = true; preview(); });
  part.el.addEventListener('change', () => { part.dirty = true; preview(); });
  return part;
}

function openForm(id) {
  S.armed = '';
  S.msg = null;
  const was = id ? body().doc.destinations.find((d) => d.id === id) : {};
  if (!was) return;
  S.form = { id, was: Store.clone(was), el: destinationForm(was) };
  draw();
  S.form.el.querySelector('input, select')?.focus();
}

function closeForm() {
  S.form = null;
  S.msg = null;
  draw();
  el.main.querySelector('[data-act="add-dest"]')?.focus({ preventScroll: true });
}


async function busy(fn, fallbacks = []) {
  const key = focusKey(el.main);
  S.busy = true;
  for (const b of el.main.querySelectorAll('button')) b.disabled = true;
  try { return await fn(); } finally {
    S.busy = false;
    for (const b of el.main.querySelectorAll('button')) b.disabled = false;
    draw();
    const bad = [S.form?.el, S.ruleForm?.el, S.digestEl, ...partEls()].map((f) => f?.querySelector('.al-problem:not(:empty)')
      ?.closest('label, fieldset')?.querySelector('input, select')).find(Boolean);
    if (key !== null && bad) bad.focus();
    else refocus(el.main, key, ...fallbacks);
  }
}

async function saveChange(change, where = {}, after = () => {}, fallbacks = []) {
  return busy(async () => {
    tell(t('alerts_saving'));
    const r = await Store.save(change);
    if (r.unchanged) { tell(''); after(true); return true; }
    const m = answerNotice(r, where);
    if (r.status === 409 || r.status === 403) { S.form = null; S.ruleForm = null; S.digestEl = null; S.digestDirty = false; dropParts(true); }
    else if (r.ok) { if (!S.digestDirty) S.digestEl = null; dropParts(); }
    after(r.ok);
    S.msg = { kind: m.kind, text: m.text, problems: m.problems || [] };
    return r.ok;
  }, fallbacks);
}

async function saveDestination(id, entry) {
  const form = S.form?.el;
  const checks = M.checkDestination(entry, { hosts: body().status.hosts, kinds: kinds() }, t);
  if (checks.length) { showProblems(form, byFieldOf(checks)); tell(t('alerts_fix'), 'warn'); return; }
  const dests = body().doc.destinations;
  const at = id ? dests.findIndex((d) => d.id === id) : dests.length;
  const label = id || M.slugFor(entry.name, dests.map((d) => d.id), 'destination');
  const was = S.form?.was;
  await saveChange((doc) => {
    const i = id ? doc.destinations.findIndex((d) => d.id === id) : -1;
    if (id && (i < 0 || !sameEntry(doc.destinations[i], was))) return Store.CONFLICT;
    if (i >= 0) doc.destinations[i] = { ...doc.destinations[i], ...entry };
    else doc.destinations.push({ id: M.slugFor(entry.name, doc.destinations.map((d) => d.id), 'destination'), ...entry });
    return true;
  }, { form, prefix: `destinations[${Math.max(at, 0)}]`, label: `destination ${label}` },
  (ok) => { if (ok) S.form = null; }, ['[data-act="add-dest"]']);
}

async function saveDigest(digest) {
  const form = S.digestEl;
  const checks = M.checkDigest(digest, { destinations: body().doc.destinations }, t);
  if (checks.length) { showProblems(form, byFieldOf(checks)); tell(t('alerts_fix'), 'warn'); return; }
  const was = S.digestWas;
  await saveChange((doc) => {
    if (!sameEntry(doc.digest, was)) return Store.CONFLICT;
    doc.digest = { ...digest, destination: digest.destination || null };
    return true;
  }, { form, prefix: 'digest', label: 'digest' },
  (ok) => { if (ok) { S.digestDirty = false; S.digestEl = null; } }, ['.al-form-digest .dsk-btn-go']);
}

async function saveSwitch(sw, value) {
  const part = S.parts[sw.key];
  const form = part?.el;
  const checks = M.checkSwitch(value, { destinations: body().doc.destinations, hasDays: Boolean(sw.days) }, t);
  if (checks.length) { showProblems(form, byFieldOf(checks)); tell(t('alerts_fix'), 'warn'); return; }
  const was = part?.was;
  await saveChange((doc) => {
    if (!sameEntry(doc[sw.key], was)) return Store.CONFLICT;
    doc[sw.key] = {
      enabled: Boolean(value.enabled),
      destination: value.destination || null,
      ...(sw.days ? { days: Number(value.days) } : {}),
    };
    return true;
  }, { form, prefix: sw.key, label: sw.key },
  (ok) => { if (ok) delete S.parts[sw.key]; }, [`.${sw.cls} .dsk-btn-go`]);
}

async function removeDestination(id) {
  if (S.armed !== id) { S.armed = id; draw(); el.main.querySelector(`[data-act="remove"][data-id="${CSS.escape(id)}"]`)?.focus(); return; }
  S.armed = '';
  const doc = body().doc;
  const users = doc.rules.filter((r) => r.destination === id).map((r) => r.name || r.id);
  if (doc.digest?.enabled && doc.digest.destination === id) users.push(t('alerts_t_digest'));
  for (const sw of SWITCHES) if (doc[sw.key]?.enabled && doc[sw.key].destination === id) users.push(t(sw.title));
  if (users.length) { keepFocus(el.main, draw, '[data-act="add-dest"]'); tell(t('alerts_in_use', { names: users.join(', ') }), 'warn'); return; }
  await saveChange((d) => {
    d.destinations = d.destinations.filter((x) => x.id !== id);
    if (d.digest?.destination === id) d.digest.destination = null;
    for (const sw of SWITCHES) if (d[sw.key]?.destination === id) d[sw.key].destination = null;
  }, {}, () => {}, ['[data-act="add-dest"]']);
}

async function sendTest(id) {
  S.tests[id] = { pending: true };
  draw();
  const r = await Store.send(`${Store.API}/destinations/${encodeURIComponent(id)}/test`, {});
  S.tests[id] = r.ok && r.body?.outcome
    ? { text: M.testLine(r.body, t), tone: M.outcomeTone(r.body.outcome) }
    : { text: r.why, tone: 'down' };
  draw();
  await loadDeliveries();
  drawDeliveries();
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || S.busy) return;
  const id = b.dataset.id;
  const act = b.dataset.act;
  if (act !== 'remove' && S.armed) S.armed = '';
  if (act !== 'remove-rule' && S.armedRule) S.armedRule = '';
  if (act === 'add-dest') openForm('');
  else if (act === 'edit') openForm(id);
  else if (act === 'edit-rite' || act === 'edit-upstream') openRuleForm(act.slice(5), id);
  else if (act === 'add-rite' || act === 'add-upstream') openRuleForm(act.slice(4), '');
  else if (act === 'remove') removeDestination(id);
  else if (act === 'remove-rule') removeOrphan(id);
  else if (act === 'test') sendTest(id);
}

function onChange(e) {
  const b = e.target.closest('[data-act="toggle-rule"]');
  if (!b || b.disabled || S.busy) return;
  toggleRule(b.dataset.id, b.checked);
}


async function loadDeliveries() {
  try { S.deliveries = await Store.deliveries(50); S.delError = ''; } catch (err) { S.delError = err.message || String(err); }
}

Store.listen((changed) => {
  if (!el.main || !unfolded()) return;
  if (changed && !S.form && !S.ruleForm && !S.digestDirty && !partsDirty() && !S.busy) { S.digestEl = null; dropParts(true); keepFocus(el.main, draw); } else drawStrip();
});

async function start() {
  if (!frame()) return;
  clearInterval(timer);
  timer = setInterval(tick, POLL_MS);
  draw();
  await Promise.all([Store.read(), loadDeliveries()]);
  if (open && unfolded()) draw();
}

async function tick() {
  if (!open || !unfolded()) { clearInterval(timer); timer = 0; return; }
  if (document.hidden) return;
  await Promise.all([Store.read(), loadDeliveries()]);
  drawDeliveries();
}

addEventListener('atlas:settings', (e) => {
  open = Boolean(e.detail?.open);
  if (!open) { clearInterval(timer); timer = 0; return; }
  if (!frame()) return;
  if (unfolded()) start();
});
document.addEventListener('click', (e) => {
  const head = e.target.closest?.('#sp-alerts > .sp-sub');
  if (head && open) setTimeout(() => { if (unfolded() && !timer) start(); }, 0);
});
