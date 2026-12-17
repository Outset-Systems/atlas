
import { A, $, esc, getJSON, sendJSON, canAdminWrite, CFG } from './config.js';
import { makeScene } from './scene.js';
import { folds } from './fold.js';
import { opensAtFirst } from './fold-model.js';
import { field, input, select, formBox, showProblems, byFieldOf } from './alert-forms.js';
import * as M from './threats-model.js';
import { stateHTML, threatsState } from './scene-state-model.js';
import { turningOffHTML } from './turning-off-model.js';
import { wireForget, foldOpen } from './turning-off.js';
import { sceneShell } from './scene-shell.js';
import { takeKev, watchKev } from './threats-marks.js';

const DEMO = () => !canAdminWrite() && CFG.DEMO_THREATS;
const API = 'api/v2/admin/threats';
const PRESSURE = 'api/v2/admin/activity/pressure';
const READ = () => (DEMO() ? 'api/v2/threats' : API);
const F = folds('threats');
const WINDOW_KEY = 'atlas.threats.window';

let listEl, headEl, msgEl, topEl, winEl;
let shell = null;
const S = {
  body: null,
  error: '',
  window: M.DEFAULT_WINDOW,
  form: null,
  armed: '',
  pressure: null,
  busy: false,
};

const tell = (text, kind = 'ok') => { if (msgEl) msgEl.innerHTML = text ? `<div class="dsk-notice dsk-notice-${kind}">${esc(text)}</div>` : ''; };
const hostKey = (h) => `host:${h.id}`;
const hostOf = (key) => (S.body?.hosts || []).find((h) => hostKey(h) === key) || null;

async function load() {
  try {
    S.body = await getJSON(`${READ()}?window=${S.window}d`);
    S.error = '';
    takeKev(M.kevFrom(S.body));
  } catch (err) { S.error = err.message || String(err); }
  draw();
  loadPressure();
}

async function loadPressure() {
  if (DEMO()) { S.pressure = null; return; }
  try { S.pressure = await getJSON(PRESSURE); } catch { S.pressure = null; }
  draw();
}

function cardsHTML(summary) {
  return `<div class="th-cards">${M.cards(summary).map((c) => `
    <div class="th-card" data-tone="${esc(c.tone)}">
      <span class="th-card-label">${esc(c.label)}</span>
      <span class="th-card-value">${esc(c.value)}${c.unit ? `<small>${esc(c.unit)}</small>` : ''}</span>
      <span class="th-card-note">${esc(c.note)}</span>
    </div>`).join('')}</div>`;
}

function legendHTML() {
  return `<span class="th-legend" aria-hidden="true">
    <span><svg viewBox="0 0 11 11"><rect width="11" height="11" class="th-f-critical"/><rect width="11" height="11" fill="url(#th-hatch)"/></svg>KEV</span>
    ${M.SEVERITIES.map((s) => `<span><i class="th-sw th-f-${s}"></i>${s}</span>`).join('')}
  </span>`;
}

function chartSVG(history, w) {
  const h = 220;
  const g = M.chart(history, w, h);
  const grid = g.ticks.map((t) => `<line class="th-grid" x1="${g.left}" x2="${g.right}" y1="${t.y}" y2="${t.y}"/>` +
    `<text class="th-tick" x="${g.left - 8}" y="${t.y + 3.5}" text-anchor="end">${t.v}</text>`).join('');
  const bars = g.bars.map((b) => `<g class="th-bar"><title>${esc(M.barWords(b))}</title>` +
    `<rect class="th-hit" x="${b.x}" y="${g.top}" width="${b.w}" height="${g.bottom - g.top}"/>` +
    b.parts.map((p) => `<rect class="th-f-${p.sev}" x="${p.x}" y="${p.y + 1}" width="${p.w}" height="${Math.max(0, p.h - 1)}" rx="2"/>` +
      (p.kev ? `<rect fill="url(#th-hatch)" x="${p.x}" y="${p.kevY + 1}" width="${p.w}" height="${Math.max(0, p.kevH - 1)}" rx="2"/>` : '')).join('') +
    (b.label ? `<text class="th-tick" x="${b.cx}" y="${h - 6}" text-anchor="middle">${esc(b.label)}</text>` : '') + '</g>').join('');
  const marks = g.marks.map((mk) => `<g class="th-mark"><title>${esc(`${mk.cves.join(', ')} joined the KEV catalogue`)}</title>` +
    `<line class="th-kevline" x1="${mk.x}" x2="${mk.x}" y1="${g.top - 6}" y2="${g.bottom}"/>` +
    (mk.label ? `<text class="th-kevlbl" x="${mk.x + (mk.x + 72 > g.right ? -6 : 6)}" y="${g.top - 9}"${mk.x + 72 > g.right ? ' text-anchor="end"' : ''}>KEV added</text>` : '') + '</g>').join('');
  return `<svg class="th-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img"
      aria-label="Exposed machines by severity, one bar a day, the last ${S.window} days">
    <defs><pattern id="th-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" class="th-hatch-line"/></pattern></defs>
    ${grid}${bars}${marks}</svg>`;
}

function splitHTML(summary) {
  const s = M.split(summary);
  const bar = s.total
    ? `<span class="th-splitbar" aria-label="${s.kev} on the KEV list, ${s.not} not">
        ${s.kev ? `<span class="th-split-kev" style="flex:${s.kev}"><b>${s.kev}</b></span>` : ''}
        ${s.not ? `<span class="th-split-not" style="flex:${s.not}"><b>${s.not}</b></span>` : ''}</span>`
    : '<span class="th-splitbar th-split-none">nothing exposed</span>';
  return `<div class="th-split">
    <span class="th-h">KEV vs not</span>${bar}
    <span class="th-split-key"><span><b>${s.kev}</b> on the KEV list</span><span><b>${s.not}</b> not known exploited</span></span>
    <span class="th-split-line">A KEV match blinks its node on the map and its row here.</span>
  </div>`;
}

let drawnWidth = 0;
const chartWidth = () => Math.max(240, Math.floor((topEl?.clientWidth || 1000) - 44 - 28));

function drawTop() {
  if (!topEl) return;
  if (!S.body) { topEl.innerHTML = ''; return; }
  const b = S.body;
  drawnWidth = chartWidth();
  topEl.innerHTML = cardsHTML(b.summary) +
    `<div class="th-chart">
      <div class="th-chart-head"><span class="th-h">Exposed nodes by severity</span>
        <span class="th-meta">last ${S.window} days</span>${legendHTML()}</div>
      ${chartSVG(b.history, drawnWidth)}
      <div class="th-caption">one bar a day</div>
    </div>` + splitHTML(b.summary);
}

function drawWindow() {
  if (!winEl) return;
  winEl.innerHTML = M.WINDOWS.map((d) =>
    `<button type="button" class="th-chip" data-window="${d}" aria-pressed="${d === S.window}">${d}d</button>`).join('');
}

function rowHTML(h) {
  const b = M.band(h);
  const f = M.topFinding(h);
  const badges = f ? `${f.kev && !f.accepted ? '<span class="th-badge th-badge-kev"><span class="th-kevdot"></span>KEV</span>' : ''}` +
    `<span class="th-badge th-sev" data-sev="${esc(f.severity)}">${esc(f.severity.toUpperCase())}</span>` +
    (f.cvss !== null && f.cvss !== undefined ? `<span class="th-badge th-cvss">CVSS ${esc(f.cvss.toFixed(1))}</span>` : '') +
    (h.live > 1 ? `<span class="th-badge th-cvss">+${h.live - 1} more</span>` : '') : '';
  const where = h.node ? '' : '<i class="th-off">not on the map</i>';
  const fig = M.pressureOf(h, S.pressure);
  const push = M.pressed(h, fig)
    ? `<span class="th-badge th-press" title="${esc(M.pressureLine(fig))}">PRESSED</span>` : '';
  return `<tr class="th-row ${b.cls}${h.kev ? ' th-row-kev' : ''}${h.state === 'stale' ? ' th-row-stale' : ''}" data-row="${esc(hostKey(h))}" data-key="${esc(hostKey(h))}" tabindex="0">
    <td class="th-node">${esc(h.hostname)}${h.stale ? ` <i class="th-off">last heard ${esc(M.dayOf(h.reported_at))}, not counted</i>` : ''}${where}</td>
    <td><span class="th-pkg" title="${esc(f ? f.package : '')}">${esc(f ? f.package : M.systemWord(h))}</span></td>
    <td class="th-ver">${esc(f ? M.versionWord(f.installed) : '')}</td>
    <td class="th-ver th-fix">${esc(f ? M.versionWord(f.fixed) : '')}</td>
    <td class="th-cve">${f ? `<span class="th-id">${esc(f.vuln_id)}</span>${f.kev_name ? `<span class="th-nick">${esc(f.kev_name)}</span>` : ''}` : ''}</td>
    <td><span class="th-badges">${push}${badges || `<span class="seal-days">${esc(b.word)}</span>`}</span></td>
    <td class="th-days">${esc(h.days_open === null || h.days_open === undefined ? '' : String(h.days_open))}</td>
  </tr>`;
}

function blocksHTML() {
  const gs = M.groups(S.body.hosts);
  if (!gs.length) {
    return `<div class="ldg-note">${esc(S.body.enabled
      ? 'No machine has reported yet. Make a packages token (Settings, Connections), then run the collector on a machine (collectors/packages in the repository: it only reads).'
      : 'THREATS is off: set ATLAS_THREATS=1 on this Atlas to open the door machines report through and let it read OSV and the KEV catalogue. Then make a packages token (Settings, Connections) and run the collector (collectors/packages).')}</div>`;
  }
  const silent = S.body.summary?.places?.silent || [];
  return gs.map((g) => {
    const fold = `group:${g.key}`;
    const first = opensAtFirst(g.key === 'exposed' || g.key === 'accepted', gs.length);
    return `<div class="ldg-block${F.shut(fold, first)}" data-fold-box style="--z-hue:var(--gilt)">
      <div class="ldg-zhead" ${F.head(fold, first, g.head.toLowerCase())}>
        <span class="ldg-fold" aria-hidden="true">▾</span>
        <span class="ldg-zname">${esc(g.head)}</span>
        <span class="ldg-zcount">${g.members.length}</span>
      </div>
      <table class="th-table"><thead><tr><th>Node</th><th>Package</th><th>Installed</th><th>Fixed</th><th>CVE</th><th>Badges</th><th class="th-days">Days open</th></tr></thead>
      <tbody>${(g.key === 'exposed' ? M.pressedFirst(g.members, S.pressure) : g.members).map(rowHTML).join('')}</tbody></table>
    </div>`;
  }).join('') + (silent.length ? silentHTML(silent, gs.length) : '');
}

function silentHTML(names, groups) {
  const fold = 'group:silent';
  const first = opensAtFirst(false, groups + 1);
  return `<div class="ldg-block${F.shut(fold, first)}" data-fold-box style="--z-hue:var(--text-dim)">
      <div class="ldg-zhead" ${F.head(fold, first, 'not reporting')}>
        <span class="ldg-fold" aria-hidden="true">▾</span>
        <span class="ldg-zname">NOT REPORTING</span>
        <span class="ldg-zcount">${names.length}</span>
      </div>
      <div class="ldg-note">${esc(names.join(' · '))}: on the map as machines, and no report has come
        from any of them. Run the collector there (collectors/packages), or mark the host unmanaged
        if it is not ours to watch.</div>
    </div>`;
}

function drawHead() {
  if (!headEl) return;
  const stateEl = $('th-state');
  if (stateEl) stateEl.innerHTML = stateHTML(threatsState(S.body));
  if (!S.body) { headEl.innerHTML = ''; return; }
  const h = M.headParts(S.body);
  const s = S.body.summary || {};
  const first = h.alarms.length
    ? `<span class="rt-alarm">${esc(h.alarms.join(' · '))}</span>`
    : s.stale_exposed
      ? `<span class="rt-warn">nothing exposed among those heard from; ${esc(String(s.stale_exposed))} not heard from ${s.stale_exposed === 1 ? 'was' : 'were'} when last seen</span>`
      : `<span class="rt-calm">${!h.tracked ? 'nothing reported yet' : s.stale ? 'no machine heard from is exposed' : 'no machine is exposed'}</span>`;
  headEl.innerHTML = first + h.facts.map((s) => (s.endsWith('not reporting') && h.silent.length
    ? `<span class="rt-waiting" title="${esc(h.silent.join(', '))}"> · ${esc(s)}</span>`
    : `<span class="rt-waiting"> · ${esc(s)}</span>`)).join('') +
    (h.error ? `<span class="rt-warn"> · ${esc(h.error)}</span>` : '') +
    aptHTML(M.aptSilent(S.pressure));
}

function aptHTML(apt) {
  return apt ? `<span class="rt-warn" title="${esc(apt.names.join(', '))}"> · ${esc(apt.text)}</span>` : '';
}

function draw() {
  if (!listEl) return;
  drawWindow();
  drawHead();
  drawTop();
  if (!S.body) {
    listEl.innerHTML = `<div class="ldg-note">${esc(S.error ? `THREATS could not be read: ${S.error}` : 'Reading…')}</div>`;
    shell?.refresh?.();
    return;
  }
  listEl.innerHTML = (S.error ? `<div class="dsk-notice dsk-notice-warn">${esc(`THREATS could not be read again: ${S.error}`)}</div>` : '') + blocksHTML()
    + turningOffHTML('threats', canAdminWrite(), foldOpen('threats'));
  wireForget(listEl, () => load());
  if (S.form?.el) {
    const row = listEl.querySelector(`[data-row="${CSS.escape(S.form.key)}"]`);
    if (row) {
      row.closest('.ldg-block')?.classList.remove('ldg-folded');
      const tr = document.createElement('tr');
      tr.className = 'th-form-row';
      const td = document.createElement('td');
      td.colSpan = 7;
      td.append(S.form.el);
      tr.append(td);
      row.after(tr);
    } else S.form = null;
  }
  shell?.refresh?.();
}

function closeForm() { S.form = null; draw(); }

function seatForm(key, el) {
  S.armed = '';
  tell('');
  S.form = { key, el };
  draw();
  el.querySelector('select, input, textarea')?.focus();
}

async function write(path, payload, method, okText) {
  S.busy = true;
  const r = await sendJSON(path, payload, { method });
  S.busy = false;
  if (r.ok) {
    S.form = null;
    S.armed = '';
    tell(okText);
    await load();
  } else {
    tell(r.body.error || 'That could not be saved.', 'bad');
    draw();
  }
  return r;
}

function acceptForm(h) {
  const open = (h.findings || []).filter((f) => !f.accepted);
  const pick = select(open.map((f) => [f.vuln_id, M.findingWord(f)]), open[0]?.vuln_id || '');
  const reason = input('text', '');
  const until = input('date', '');
  const read = () => ({ vuln_id: pick.value, reason: reason.value.trim(), expires_at: until.value || null });
  return formBox('rn-form', [
    field('vuln_id', 'WHICH FINDING', pick),
    field('reason', 'WHY IT IS ACCEPTED', reason, 'Kept with the acceptance. The finding stays listed, marked accepted, and leaves the counts and the blink.'),
    field('expires_at', 'UNTIL (OPTIONAL)', until, 'On that day it counts again by itself. Empty is for good.'),
  ], 'ACCEPT THE RISK', async () => {
    const fields = read();
    const checks = M.checkAccept(fields, S.body?.today || '');
    if (checks.length) { showProblems(S.form?.el, byFieldOf(checks)); return; }
    await write(`${API}/acceptances`, { host_id: h.id, ...fields }, 'POST', `Accepted on ${h.hostname}.`);
  }, closeForm, [], () => S.busy);
}

async function forget(h) {
  const key = `forget:${h.id}`;
  if (S.armed !== key) { S.armed = key; shell?.refresh?.(); return; }
  await write(`${API}/hosts/${h.id}`, undefined, 'DELETE', `Forgot ${h.hostname}. If it reports again it starts afresh.`);
}

function findOnMap(id) {
  A.closeAllScenes?.();
  if (dispatchEvent(new CustomEvent('atlas:find-node', { cancelable: true, detail: { id } }))) A.focusNode?.(id);
}

const scene = makeScene({
  id: 'threats', closeId: 'th-close',
  build: () => { S.armed = ''; tell(''); draw(); load(); },
  onClose: () => { S.form = null; S.armed = ''; },
});
export const openThreats = scene.open;
export const closeThreats = scene.close;

function upgradeHTML(p) {
  const named = new Set((p.exploited || []).map((k) => k.id));
  const rest = p.ids.filter((id) => !named.has(id));
  const left = p.count - named.size - rest.length;
  const idsLine = rest.length ? rest.join(', ') + (left > 0 ? ` and ${left} more` : '') : (left > 0 ? `and ${left} more` : '');
  return `<div class="th-patch" data-sev="${esc(p.severity)}">
    <div class="th-patch-t">${esc(p.package)}</div>
    <div class="th-patch-k">${p.installed
      ? `${esc(p.installed)} → <b>${esc(M.versionWord(p.fixed))}</b>`
      : `install <b>${esc(M.versionWord(p.fixed))}</b>`}</div>
    <div class="th-badges">${p.kev ? `<span class="th-badge th-badge-kev"><span class="th-kevdot"></span>KEV${p.kev > 1 ? ` ×${p.kev}` : ''}</span>` : ''}
      <span class="th-badge th-sev" data-sev="${esc(p.severity)}">${esc(p.severity.toUpperCase())}</span>
      <span class="th-badge th-cvss">${esc(M.countWord(p.count))}${p.cvss !== null && p.cvss !== undefined ? ` · ${esc(p.cvss.toFixed(1))}` : ''}</span>
      <span class="th-badge th-cvss">${esc(M.daysWord(p.days_open))}</span></div>
    ${(p.exploited || []).map((k) => `<div class="th-patch-k">${esc(k.id)} on the KEV list since ${esc(k.added)}${k.name ? `: ${esc(k.name)}` : ''}</div>`).join('')}
    ${idsLine ? `<div class="th-patch-ids">${esc(idsLine)}</div>` : ''}
    ${p.unread || p.more ? `<div class="th-patch-ids">${esc(M.unreadWord(p.unread, p.more))}</div>` : ''}
  </div>`;
}

function patchHTML(f) {
  return `<div class="th-patch" data-sev="${esc(f.severity)}">
    <div class="th-patch-t">${esc(f.title || f.package)}</div>
    <div class="th-patch-k">${f.installed
      ? `${esc(f.package)} · ${esc(f.installed)} → <b>${esc(M.versionWord(f.fixed))}</b>${f.advisory && f.advisory !== f.fixed ? ` · ${esc(f.advisory)}` : ''}`
      : `install <b>${esc(M.versionWord(f.fixed))}</b>`}</div>
    <div class="th-badges">${f.kev && !f.accepted ? '<span class="th-badge th-badge-kev"><span class="th-kevdot"></span>KEV</span>' : ''}
      <span class="th-badge th-sev" data-sev="${esc(f.severity)}">${esc(f.severity.toUpperCase())}</span>
      <span class="th-badge th-cvss">${esc(f.vuln_id)}${f.cvss !== null && f.cvss !== undefined ? ` · ${esc(f.cvss.toFixed(1))}` : ''}</span>
      <span class="th-badge th-cvss">${esc(M.daysWord(f.days_open))}</span></div>
    ${f.kev_name ? `<div class="th-patch-k">On the KEV list since ${esc(f.kev_added)}: ${esc(f.kev_name)}</div>` : ''}
    ${f.accepted ? `<div class="th-patch-acc">Accepted: ${esc(f.accepted.reason)}${f.accepted.expires_at ? ` (until ${esc(f.accepted.expires_at)})` : ' (for good)'}</div>` : ''}
  </div>`;
}

function describeRow(row) {
  const h = hostOf(row.dataset.key || '');
  if (!h) return null;
  const b = M.band(h);
  const live = (h.findings || []).filter((f) => !f.accepted);
  const accepted = (h.findings || []).filter((f) => f.accepted);
  const actions = [];
  if (h.node) actions.push({ main: true, label: 'Open node', run: () => findOnMap(h.node) });
  if (live.length && !DEMO()) actions.push({ main: !h.node, label: 'Accept with a reason', run: () => seatForm(hostKey(h), acceptForm(h)) });
  if (!DEMO()) actions.push({ label: S.armed === `forget:${h.id}` ? 'Forget it and its findings?' : 'Forget', run: () => forget(h) });
  const also = M.alsoLine(h);
  const push = M.pressureLine(M.pressureOf(h, S.pressure));
  return {
    kicker: `THREATS · ${(h.os || h.platform || '').toUpperCase()}`,
    name: `Missing patches on ${h.hostname}`,
    state: { 's-lapsed': 'down', 's-soon': 'degraded', 's-calm': 'healthy' }[b.cls] || '',
    stateWord: b.word,
    facts: [['On the map', h.node ? h.node : 'no host has this name'], ['System', M.systemWord(h)],
      ['Reported', M.dayOf(h.reported_at)], ['Matched', h.platform === 'linux' ? (M.dayOf(h.matched_at) || 'not yet') : ''],
      ['Open', h.days_open !== null && h.days_open !== undefined ? M.daysWord(h.days_open) : '']],
    html: ((h.patches || []).length || accepted.length
      ? (h.patches || []).map(upgradeHTML).join('') + accepted.map(patchHTML).join('')
      : h.missing ? '' : '<p class="scn-hint">Nothing missing.</p>') +
      (also ? `<p class="th-also">${esc(also)}</p>` : '') +
      (push ? `<p class="th-press-line">${esc(push)}</p>` : ''),
    lists: DEMO() ? [] : [{ title: 'Accepted', items: accepted.map((f) => ({
      name: `Withdraw ${f.vuln_id}`, sub: f.accepted.reason,
      run: () => write(`${API}/acceptances/${f.accepted.id}`, undefined, 'DELETE', `${f.vuln_id} counts again on ${h.hostname}.`) })) }],
    actions,
  };
}

export function buildThreatsScene() {
  if (!(canAdminWrite() || CFG.DEMO_THREATS) || !scene.mount()) return;
  listEl = $('th-list'); headEl = $('th-head'); msgEl = $('th-msg'); topEl = $('th-top'); winEl = $('th-window');
  try { const w = Number(localStorage.getItem(WINDOW_KEY)); if (M.WINDOWS.includes(w)) S.window = w; } catch {   }
  winEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-window]');
    if (!b || S.busy) return;
    S.window = Number(b.dataset.window);
    try { localStorage.setItem(WINDOW_KEY, String(S.window)); } catch {   }
    drawWindow();
    load();
  });
  shell = sceneShell($('threats'), { rows: 'tr.th-row[data-key]', describe: describeRow,
    hint: 'Pick a machine to see its missing patches.' });
  F.wire(listEl);
  new ResizeObserver(() => { if (S.body && Math.abs(chartWidth() - drawnWidth) > 8) drawTop(); }).observe(topEl);
  listEl.addEventListener('keydown', (e) => {
    const row = e.target.closest('tr.th-row');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
  });
  watchKev();
}
