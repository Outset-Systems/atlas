
import { A, esc } from './config.js';
import * as M from './alerts-model.js';
import * as Store from './alert-store.js';
import { hasRecordedCheck } from './history-model.js';
import { checkAsk } from './menu-model.js';
import {
  t, list, stamp, field, input, select, check, toggle, showProblems, byFieldOf, formBox, noticeHTML, offHTML, answerNotice,
  keepFocus, focusKey, refocus, sameEntry,
} from './alert-forms.js';

const S = {
  target: null,
  form: null,
  armed: '',
  msg: null,
  busy: false,
};

let host = null;
let onShut = () => {};
let onMoved = () => {};

const body = () => Store.ALERTS.body;
const same = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id);
const heldPlace = (id) => list(body()?.status?.held).includes(id);
function unmanagedPlace(id) {
  const node = list(A.DATA?.nodes).find((n) => n && n.id === id);
  if (node?.unmanaged === true) return true;
  const members = (v) => (typeof v === 'string' ? [v] : list(v));
  return list(A.DATA?.collections).some((c) => c && c.unmanaged === true && members(c.places).includes(id));
}

export function mount(el, { shut, moved } = {}) {
  host = el;
  if (shut) onShut = shut;
  if (moved) onMoved = moved;
  host.addEventListener('click', onClick);
  host.addEventListener('change', onChange);
  host.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.target && !S.form) { e.stopPropagation(); close(); }
  });
}

export const current = () => S.target;

export function openFor(target) {
  if (same(S.target, target)) { close(); return false; }
  S.target = { kind: target.kind, id: target.id };
  S.form = null;
  S.armed = '';
  S.msg = null;
  draw();
  if (!body()) Store.read();
  host?.querySelector('.al-panel-title')?.focus();
  onMoved(S.target);
  return true;
}

function stillThere(target) {
  if (!A.DATA) return true;
  return M.unreachableRules([{ target }], A.DATA).length === 0;
}

export function close() {
  const was = S.target;
  S.target = null;
  S.form = null;
  S.armed = '';
  S.msg = null;
  draw();
  onShut(was);
}


function tell(text, kind = 'info', problems = []) {
  S.msg = text ? { kind, text, problems } : null;
  host?.querySelector('.al-panel-msg')?.replaceChildren();
  const seat = host?.querySelector('.al-panel-msg');
  if (seat) seat.innerHTML = noticeHTML(S.msg);
}

export function draw() {
  if (!host) return;
  if (!S.target) { host.innerHTML = ''; host.hidden = true; return; }
  if (!stillThere(S.target)) { close(); return; }
  host.hidden = false;
  const b = body();
  const phrase = M.targetPhrase(S.target, A.DATA, t);
  const head = `<header class="al-panel-head">
      <h3 class="al-panel-title" tabindex="-1">${esc(t('alerts_panel_title', { target: phrase }))}</h3>
      <button type="button" class="dsk-btn dsk-btn-sm" data-act="shut" title="${esc(t('alerts_panel_shut'))}">${esc(t('alerts_panel_shut'))}</button>
    </header>`;
  if (!b) {
    host.innerHTML = `<section class="al-panel" aria-label="${esc(phrase)}">${head}` +
      (Store.ALERTS.error
        ? `<div class="dsk-notice dsk-notice-bad">${esc(t('alerts_failed', { why: Store.ALERTS.error }))}</div>`
        : `<div class="dsk-notice">${esc(t('alerts_loading'))}</div>`) + '</section>';
    return;
  }
  const state = M.onOff(b.status, t);
  if (state.off) {
    S.form = null;
    host.innerHTML = `<section class="al-panel" aria-label="${esc(phrase)}">${head}${offHTML(state)}` +
      `<p class="al-quiet">${esc(t('alerts_panel_setup'))}</p></section>`;
    return;
  }
  const rules = M.rulesOn(b.doc.rules, S.target.kind, S.target.id);
  const noDest = !b.doc.destinations.length;
  const unmanaged = S.target.kind === 'place' && unmanagedPlace(S.target.id);
  const held = S.target.kind === 'place' && (unmanaged || heldPlace(S.target.id));
  const foot = held ? `<p class="al-warn al-note">${esc(t(unmanaged ? 'alerts_panel_unmanaged' : 'alerts_panel_held'))}</p>`
    : `<div class="al-panel-foot">
        <button type="button" class="dsk-btn dsk-btn-sm" data-act="add"${S.form || S.busy || noDest ? ' disabled' : ''}>${esc(t('alerts_add_rule'))}</button>
        ${noDest ? `<span class="al-quiet">${esc(t('alerts_panel_no_dest'))}</span>
          <button type="button" class="dsk-btn dsk-btn-sm" data-act="setup">${esc(t('alerts_panel_to_setup'))}</button>` : ''}
      </div>`;
  host.innerHTML = `<section class="al-panel" aria-label="${esc(phrase)}">${head}
      <div class="al-panel-msg" aria-live="polite">${noticeHTML(S.msg)}</div>
      ${rules.length ? `<ul class="al-list">${rules.map(ruleHTML).join('')}</ul>`
        : held ? '' : `<p class="al-empty">${esc(t('alerts_panel_none'))}</p>`}
      ${S.target.kind === 'place' && !held ? alsoHTML() : S.target.kind === 'service' ? alsoServiceHTML() : ''}
      <div class="al-slot"></div>
      ${foot}
    </section>`;
  if (S.form?.el) host.querySelector('.al-slot')?.append(S.form.el);
}

const SUSPENDED_KEYS = {
  no_check: 'alerts_suspended_check',
  no_prometheus: 'alerts_suspended_prom',
  no_address: 'alerts_suspended_addr',
};

function ruleHTML(r) {
  const b = body();
  const on = M.ruleOn(r);
  const armed = S.armed === r.id;
  const editing = S.form?.id === r.id;
  const held = M.suspendedIds(b).has(String(r.id));
  const heldWhy = M.suspendedWhy(b, r.id);
  const over = on && !held ? M.overMap(b)[String(r.id)] || null : null;
  return `<li class="al-row${on ? '' : ' al-paused'}${over ? ' al-over' : ''}${editing ? ' al-editing' : ''}" data-rule="${esc(r.id)}">
      <div class="al-row-head">
        <input type="checkbox" class="dsk-check" data-act="toggle" data-id="${esc(r.id)}"${on ? ' checked' : ''}${S.busy ? ' disabled' : ''}
          aria-label="${esc(`${t('alerts_rule_on')}: ${r.name || r.id}`)}" title="${esc(t('alerts_rule_on'))}">
        <span class="al-name">${esc(r.name || r.id)}</span>
        ${on ? '' : `<span class="al-tag">${esc(t('alerts_rule_paused'))}</span>`}
        ${over ? `<span class="al-tag al-tag-over">${esc(t('alerts_rule_over'))}</span>` : ''}
        <span class="al-acts">
          <button type="button" class="dsk-btn dsk-btn-sm" data-act="edit" data-id="${esc(r.id)}">${esc(t('alerts_edit'))}</button>
          <button type="button" class="dsk-btn dsk-btn-sm${armed ? ' dsk-btn-warn' : ''}" data-act="remove" data-id="${esc(r.id)}">${esc(armed ? t('alerts_remove_sure') : t('alerts_remove'))}</button>
        </span>
      </div>
      <p class="al-sentence">${esc(M.ruleSentence(r, { data: A.DATA, destinations: b.doc.destinations }, t))}</p>
      ${over ? `<p class="al-warn al-note">${esc(M.overLine(r, over, stamp, t))}</p>` : ''}
      ${r.note ? `<p class="al-quiet al-note">${esc(r.note)}</p>` : ''}
      ${held ? `<p class="al-warn al-note">${esc(t(SUSPENDED_KEYS[heldWhy] || 'alerts_suspended'))}</p>` : ''}
    </li>`;
}

function doorsHTML(doors) {
  if (!doors.length) return '';
  return `<div class="al-also"><p class="al-quiet">${esc(t('alerts_panel_also'))}</p><ul class="al-also-list">${doors.map((d) =>
    `<li><button type="button" class="dsk-btn dsk-btn-sm" data-act="go" data-kind="${d.kind}" data-id="${esc(d.id)}">` +
    `${esc(M.targetPhrase(d, A.DATA, t))} · ${esc(d.n === 1 ? t('alerts_panel_one') : t('alerts_panel_many', { n: d.n }))}</button></li>`).join('')}</ul></div>`;
}

function alsoServiceHTML() {
  const rules = body().doc.rules;
  const doors = list(A.DATA?.collections)
    .filter((c) => c && typeof c.id === 'string' && list(c.services).includes(S.target.id))
    .map((c) => ({ kind: 'collection', id: c.id, n: M.rulesOn(rules, 'collection', c.id).length }))
    .filter((d) => d.n);
  return doorsHTML(doors);
}

function alsoHTML() {
  const row = placeRow(S.target.id);
  if (!row) return '';
  const cover = M.rulesCovering(body().doc.rules, row);
  const doors = [
    ...cover.collections.map((c) => ({ kind: 'collection', id: c.id, n: c.rules.length })),
    ...(cover.network.length ? [{ kind: 'network', id: row.zone, n: cover.network.length }] : []),
  ];
  return doorsHTML(doors);
}

function placeRow(id) {
  const node = list(A.DATA?.nodes).find((n) => n && n.id === id);
  if (!node) return null;
  const members = (v) => (typeof v === 'string' ? [v] : list(v));
  const collections = list(A.DATA?.collections)
    .filter((c) => c && typeof c.id === 'string' && members(c.places).includes(id)).map((c) => c.id);
  return { id, zone: typeof node.zone === 'string' ? node.zone : '', collections };
}


function checkEveryOf(target) {
  const nodes = list(A.DATA?.nodes);
  let raw;
  if (target?.kind === 'place') {
    raw = nodes.find((n) => n && n.id === target.id)?.check_every;
  } else if (target?.kind === 'service') {
    for (const node of nodes) {
      if (!node || typeof node.id !== 'string') continue;
      const link = list(node.links).find((l) => l && typeof l === 'object' && M.serviceKey(node.id, l) === target.id);
      if (link) { raw = link.check_every; break; }
    }
  }
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(3600, Math.max(20, Math.trunc(raw))) : 60;
}

function hasHostAddress(id) {
  const node = list(A.DATA?.nodes).find((n) => n && n.id === id);
  if (!node) return false;
  if (typeof node.prom_instance === 'string' && node.prom_instance.trim()) return true;
  const ip = typeof node.ip === 'string' ? node.ip.trim() : '';
  return Boolean(ip && ip !== '—');
}

function ruleForm(was) {
  const b = body();
  const doc = b.doc;
  const target = { ...S.target };
  const isPlace = target.kind === 'place';
  const canRead = (isPlace || target.kind === 'service') && b.supports?.reading !== false;
  const hasCheck = canRead && hasRecordedCheck(target.kind, A.DATA, target.id);
  const nonShadowData = A.DATA && typeof A.DATA === 'object'
    ? { ...A.DATA, meta: { ...(A.DATA.meta || {}), shadow_kuma: false } } : A.DATA;
  const kumaOnly = canRead && !hasCheck && checkAsk(target.kind, nonShadowData, target.id) === 'kuma';
  const hasProm = b.supports?.prometheus === true;
  const hasAddr = isPlace && hasHostAddress(target.id);
  const canProm = canRead && isPlace && hasProm && hasAddr;
  const initMode = M.isReadingRule(was)
    ? (was.measure === 'uptime' || M.isPromMeasure(was.measure) ? was.measure : 'ms') : 'state';
  const limits = b.reading_limits || {};
  const msMin = Number(limits.ms_min) || 10;
  const msMax = Number(limits.ms_max) || 10000;
  const every = canRead ? checkEveryOf(target) : 60;

  const name = input('text', was.name);
  name.maxLength = 80;
  const note = input('text', was.note || '', 'dsk-input al-wide');
  note.maxLength = 300;

  const watchOpts = [
    ['state', t('alerts_w_state')],
    ['ms', t('alerts_w_ms')],
    ['uptime', t('alerts_w_uptime')],
    ...(isPlace ? [
      ['cpu', t('alerts_w_cpu')],
      ['ram', t('alerts_w_ram')],
      ['disk', t('alerts_w_disk')],
    ] : []),
  ];
  const watchSel = select(watchOpts, initMode);
  for (const opt of watchSel.options) {
    if ((opt.value === 'ms' || opt.value === 'uptime') && !hasCheck && opt.value !== initMode) opt.disabled = true;
    if (M.isPromMeasure(opt.value) && !canProm && opt.value !== initMode) opt.disabled = true;
  }
  const hints = [];
  if (canRead && !hasCheck) hints.push(t(kumaOnly ? 'alerts_w_kuma' : 'alerts_w_no_check'));
  if (canRead && isPlace && !canProm) hints.push(t(!hasProm ? 'alerts_w_no_prom' : 'alerts_w_no_addr'));
  const watchField = canRead ? field('watch', t('alerts_f_watch'), watchSel, hints.join(' ')) : null;

  const states = document.createElement('div');
  states.className = 'al-states';
  const chosen = new Set(list(was.to && was.to.length ? was.to : ['down']));
  for (const s of b.states) {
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

  const defaultMin = M.DEFAULT_RULE_MINUTES[initMode] ?? 5;
  const minutes = input('number', String(was.for_minutes ?? defaultMin), 'dsk-input dsk-mono al-num');
  minutes.min = '0';
  minutes.max = '1440';
  minutes.step = '1';
  const minutesField = field('for_minutes', t('alerts_f_minutes'), minutes);

  const limitMs = input('number', String(initMode === 'ms' && was.limit !== undefined ? was.limit : 800), 'dsk-input dsk-mono al-num');
  limitMs.min = String(msMin);
  limitMs.max = String(msMax);
  limitMs.step = '1';
  const limitMsField = field('limit', t('alerts_f_limit_ms'), limitMs);

  const limitUp = input('number', String(initMode === 'uptime' && was.limit !== undefined ? was.limit : 99), 'dsk-input dsk-mono al-num');
  limitUp.min = '0.01';
  limitUp.max = '100';
  limitUp.step = 'any';
  const limitUpField = field('limit', t('alerts_f_limit_uptime'), limitUp);

  const initPct = M.isPromMeasure(initMode) && was.limit !== undefined
    ? was.limit : (M.DEFAULT_PROM_LIMIT[initMode] ?? 90);
  const limitPct = input('number', String(initPct), 'dsk-input dsk-mono al-num');
  limitPct.min = '0.1';
  limitPct.max = '99.9';
  limitPct.step = 'any';
  const limitPctField = field('limit', t('alerts_f_limit_pct'), limitPct);

  const winSel = select(M.READING_WINDOWS.map((w) => [w, M.windowPhrase(w, t)]),
    initMode === 'uptime' && was.window ? was.window : '7d');
  const winField = field('window', t('alerts_f_window'), winSel);

  const dest = select([['', t('alerts_pick')], ...doc.destinations.map((d) => [d.id, d.name || d.id])], was.destination || '');
  const enabled = check(M.ruleOn(was));

  const sentence = document.createElement('p');
  sentence.className = 'al-sentence al-preview';
  sentence.setAttribute('aria-live', 'polite');
  const resolution = document.createElement('p');
  resolution.className = 'nv-form-note';

  const modeOf = () => (canRead ? watchSel.value : 'state');
  let lastMode = initMode;
  const syncMode = () => {
    const mode = modeOf();
    if (mode !== lastMode) {
      if (!was.id) {
        const prevMin = M.DEFAULT_RULE_MINUTES[lastMode];
        const nextMin = M.DEFAULT_RULE_MINUTES[mode];
        if (nextMin !== undefined && (prevMin === undefined || minutes.value === String(prevMin))) {
          minutes.value = String(nextMin);
        }
        if (M.isPromMeasure(mode)) {
          const prevPct = M.DEFAULT_PROM_LIMIT[lastMode];
          if (prevPct === undefined || limitPct.value === String(prevPct)) {
            limitPct.value = String(M.DEFAULT_PROM_LIMIT[mode]);
          }
        }
      }
      lastMode = mode;
    }
    const isProm = M.isPromMeasure(mode);
    statesField.hidden = mode !== 'state';
    minutesField.hidden = mode === 'uptime';
    limitMsField.hidden = mode !== 'ms';
    limitUpField.hidden = mode !== 'uptime';
    limitPctField.hidden = !isProm;
    winField.hidden = mode !== 'uptime';
    limitMsField.querySelector('.al-problem').dataset.for = mode === 'ms' ? 'limit' : 'limit_hidden';
    limitUpField.querySelector('.al-problem').dataset.for = mode === 'uptime' ? 'limit' : 'limit_hidden';
    limitPctField.querySelector('.al-problem').dataset.for = isProm ? 'limit' : 'limit_hidden';
  };

  const read = () => {
    const mode = modeOf();
    const base = {
      ...(was.id ? { id: was.id } : {}),
      name: name.value.trim(),
      note: note.value.trim(),
      enabled: enabled.checked,
      target,
      destination: dest.value,
    };
    if (mode === 'ms') {
      return {
        ...base,
        kind: 'reading',
        measure: 'ms',
        op: 'gt',
        limit: limitMs.value === '' ? '' : Number(limitMs.value),
        for_minutes: minutes.value === '' ? '' : Number(minutes.value),
      };
    }
    if (mode === 'uptime') {
      return {
        ...base,
        kind: 'reading',
        measure: 'uptime',
        op: 'lt',
        limit: limitUp.value === '' ? '' : Number(limitUp.value),
        window: winSel.value,
      };
    }
    if (M.isPromMeasure(mode)) {
      return {
        ...base,
        kind: 'reading',
        measure: mode,
        op: 'gt',
        limit: limitPct.value === '' ? '' : Number(limitPct.value),
        for_minutes: minutes.value === '' ? '' : Number(minutes.value),
      };
    }
    return {
      ...base,
      to: [...states.querySelectorAll('input:checked')].map((x) => x.value),
      for_minutes: minutes.value === '' ? '' : Number(minutes.value),
    };
  };

  const preview = () => {
    syncMode();
    const cur = read();
    sentence.textContent = M.ruleSentence(cur, { data: A.DATA, destinations: doc.destinations }, t);
    const mode = modeOf();
    if (mode === 'uptime') {
      resolution.textContent = t('alerts_uptime_note');
    } else if (mode === 'ms') {
      const poll = M.pollRunning(b.status) ? t('alerts_check_resolution', { every, n: Number(b.status.poll_seconds) }) : t('alerts_resolution_off');
      const mins = Number(cur.for_minutes) || 0;
      resolution.textContent = mins > 0 && mins * 60 < every
        ? `${poll} ${t('alerts_check_short_wait', { every })}` : poll;
    } else if (mode === 'cpu') {
      const poll = M.pollRunning(b.status) ? t('alerts_cpu_resolution', { n: Number(b.status.poll_seconds) }) : t('alerts_cpu_resolution_off');
      resolution.textContent = `${poll} ${t('alerts_prom_dup_note')}`;
    } else if (mode === 'ram' || mode === 'disk') {
      const poll = M.pollRunning(b.status) ? t('alerts_resolution', { n: Number(b.status.poll_seconds) }) : t('alerts_resolution_off');
      resolution.textContent = `${poll} ${t('alerts_prom_dup_note')}`;
    } else {
      resolution.textContent = M.pollRunning(b.status) ? t('alerts_resolution', { n: Number(b.status.poll_seconds) }) : t('alerts_resolution_off');
    }
  };
  preview();

  const fields = [
    field('name', t('alerts_f_rule_name'), name),
    field('note', t('alerts_f_note'), note),
    ...(watchField ? [watchField] : []),
    statesField,
    limitMsField,
    limitUpField,
    limitPctField,
    winField,
    minutesField,
    field('destination', t('alerts_f_dest'), dest),
    toggle('enabled', t('alerts_f_enabled'), enabled),
  ];
  const box = formBox('al-form-rule', fields, t('alerts_save'),
    () => saveRule(was.id || '', read()), closeForm, [sentence, resolution], () => S.busy);
  box.addEventListener('input', preview);
  box.addEventListener('change', preview);
  return box;
}

function openForm(id) {
  S.armed = '';
  S.msg = null;
  const was = id ? body().doc.rules.find((r) => r.id === id)
    : { enabled: true, to: ['down'], for_minutes: 5, target: { ...S.target } };
  if (!was) return;
  S.form = { id, was: Store.clone(was), el: ruleForm(was) };
  draw();
  S.form.el.querySelector('input, select')?.focus();
}

function closeForm() {
  S.form = null;
  S.msg = null;
  draw();
  host.querySelector('[data-act="add"]')?.focus({ preventScroll: true });
}


async function busy(fn) {
  const key = focusKey(host);
  S.busy = true;
  for (const x of host.querySelectorAll('button, input[data-act]')) x.disabled = true;
  try { return await fn(); } finally {
    S.busy = false;
    for (const x of S.form?.el?.querySelectorAll('button') || []) x.disabled = false;
    settle(key);
  }
}

function settle(key) {
  draw();
  const bad = S.form?.el?.querySelector('.al-problem:not(:empty)')?.closest('label, fieldset')?.querySelector('input, select');
  if (key !== null && bad) { bad.focus(); return; }
  refocus(host, key, '[data-act="add"]', '.al-panel-title');
}

async function saveChange(change, where = {}) {
  return busy(async () => {
    tell(t('alerts_saving'));
    const r = await Store.save(change);
    if (r.unchanged) { S.msg = null; return true; }
    const m = answerNotice(r, where);
    if (r.status === 409 || r.status === 403) S.form = null;
    S.msg = { kind: m.kind, text: m.text, problems: m.problems || [] };
    return r.ok;
  });
}

async function saveRule(id, entry) {
  const form = S.form?.el;
  const checks = M.checkRule(entry, { destinations: body().doc.destinations, readingLimits: body().reading_limits }, t);
  if (checks.length) { showProblems(form, byFieldOf(checks)); tell(t('alerts_fix'), 'warn'); return; }
  const rules = body().doc.rules;
  const at = id ? rules.findIndex((r) => r.id === id) : rules.length;
  const newId = id || M.slugFor(entry.name, rules.map((r) => r.id), 'rule');
  const was = S.form?.was;
  const key = focusKey(host);
  const ok = await saveChange((doc) => {
    const rule = M.isReadingRule(entry) && entry.measure === 'uptime'
      ? { ...entry }
      : { ...entry, for_minutes: Number(entry.for_minutes) || 0 };
    const i = id ? doc.rules.findIndex((r) => r.id === id) : -1;
    if (id && (i < 0 || !sameEntry(doc.rules[i], was))) return Store.CONFLICT;
    if (i >= 0) doc.rules[i] = rule;
    else { rule.id = M.slugFor(entry.name, doc.rules.map((r) => r.id), 'rule'); doc.rules.push(rule); }
    return true;
  }, { form, prefix: `rules[${Math.max(at, 0)}]`, label: `rule ${newId}` });
  if (ok) S.form = null;
  settle(key);
}

async function toggleRule(id, on) {
  await saveChange((doc) => {
    const rule = doc.rules.find((r) => r.id === id);
    if (!rule) return false;
    rule.enabled = on;
    return true;
  });
}

async function removeRule(id) {
  if (S.armed !== id) {
    S.armed = id;
    draw();
    host.querySelector(`[data-act="remove"][data-id="${CSS.escape(id)}"]`)?.focus();
    return;
  }
  S.armed = '';
  await saveChange((doc) => { doc.rules = doc.rules.filter((r) => r.id !== id); });
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || S.busy || b.dataset.act === 'toggle') return;
  const id = b.dataset.id;
  const act = b.dataset.act;
  if (act !== 'remove' && S.armed) S.armed = '';
  if (act === 'shut') close();
  else if (act === 'add') openForm('');
  else if (act === 'edit') openForm(id);
  else if (act === 'remove') removeRule(id);
  else if (act === 'go') openFor({ kind: b.dataset.kind, id });
  else if (act === 'setup') A.openSettings?.();
}

function onChange(e) {
  const box = e.target.closest('[data-act="toggle"]');
  if (box && !S.busy) toggleRule(box.dataset.id, box.checked);
}

Store.listen((changed) => {
  if ((changed || !body()) && S.target && !S.form && !S.busy) keepFocus(host, draw);
});
