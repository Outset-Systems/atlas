
import { A, $, esc, ago, nodeById, getJSON } from './config.js';
import { say } from './words.js';
import { makeScene } from './scene.js';
import {
  DAY_MIN, layoutDay, layoutForge, nextTurning, fmtClock, dayName,
  every, clockPhrase, isSilent, nextParts, foldDay, weekOf, tally, ritesWithin, laneOf, riteNode,
  inWords, placeOf, weekRuns,
} from './calendar-model.js';
import { drawLevelLine, levelFor } from './scene-places.js';
import { sceneShell, nodeDetail } from './scene-shell.js';

const pct = (min) => `${(min / DAY_MIN * 100).toFixed(3)}%`;

const VERDICT = {
  kept: { cls: 'v-kept', mark: '✓' },
  late: { cls: 'v-late', mark: '◔' },
  missed: { cls: 'v-missed', mark: '✕' },
  failed: { cls: 'v-failed', mark: '✕' },
  awaited: { cls: 'v-awaited', mark: '·' },
  unwatched: { cls: 'v-unwatched', mark: '·' },
};

const elapsed = (seconds) => ago(seconds * 1000);

function when(r) {
  if (typeof r.age_s === 'number') return elapsed(r.age_s);
  const then = new Date(r.last?.at);
  if (Number.isNaN(then.getTime())) return r.last?.at || '';
  return elapsed((Date.now() - then.getTime()) / 1000);
}

function told(r) {
  const last = r.last;
  switch (r.verdict) {
    case 'kept':
      return `turned ${when(r)}`;
    case 'late':
      return `late — last turned ${when(r)}, ${every(r.expect_every)}`;
    case 'missed':
      return `MISSED — last turned ${when(r)}, expected ${every(r.expect_every)}`;
    case 'failed':
      return `FAILED ${when(r)}${last.note ? ` — ${last.note}` : ''}`;
    case 'awaited':
      return 'not yet reporting';
    default:
      return 'not timed';
  }
}


function rulerHTML(zoneNote) {
  let marks = '';
  for (let h = 0; h < 24; h += 3) marks += `<span style="left:${pct(h * 60)}">${String(h).padStart(2, '0')}</span>`;
  return `<div class="cal-ruler">
    <i class="cal-mark"></i>
    <span class="cal-name"><b>THE HOURS</b><i>${esc(zoneNote)}</i></span>
    <div class="cal-hours">${marks}</div>
    <span class="cal-meta"></span>
  </div>`;
}

function rowHTML(lane, { nowMin, today }) {
  const r = lane.rite;
  const v = VERDICT[r.verdict] || VERDICT.unwatched;
  const last = r.last;
  const took = last && last.duration_s != null ? ` · took ${last.duration_s}s` : '';
  const title = [told(r), last ? `last beat ${last.at}${last.source ? ` via ${last.source}` : ''}` : '']
    .filter(Boolean).join(' · ');
  const runs = (r.runs || []).slice(-8).map((run) =>
    `<i class="cal-tick ${run.status === 'fail' ? 'bad' : 'good'}" title="${esc(run.at)}"></i>`).join('');

  let track = '';
  if (lane.every) {
    const teeth = lane.every >= 30;
    track = `<i class="cal-wash${teeth ? ' combed' : ''}" ` +
      `style="--cal-every:${(lane.every / DAY_MIN * 100).toFixed(4)}%" ` +
      `title="${esc(lane.name)} · every ${lane.every} min, all day"></i>`;
  } else {
    track = lane.today.map((b) => {
      const cls = ['cal-blk', b.hit ? 'hit' : '', lane.ghost ? 'ghost' : ''].filter(Boolean).join(' ');
      const tip = `${lane.name} · ${fmtClock(b.start)}–${fmtClock(b.end)}Z` +
        (lane.model ? ` · ${lane.model}` : '') + (b.hit ? say(' · MEETS ANOTHER RITE HERE') : '');
      return `<i class="${cls}" style="left:${pct(b.start)};width:${pct(b.end - b.start)}" title="${esc(tip)}"></i>`;
    }).join('');
  }
  const idle = lane.blocks.length && !lane.today.length && !lane.every
    ? '<i class="cal-idle">not on this day</i>' : '';
  const where = [lane.host, lane.model].filter(Boolean).join(' · ');
  const said = [lane.when, lane.note].filter(Boolean).join(' — ')
    || `${lane.name}${where ? ` · ${where}` : ''}`;

  return `<div data-key="${esc(lane.key)}" tabindex="0" class="cal-row ${v.cls} tone-${lane.tone}${lane.from === 'when' ? ' read' : ''}" title="${esc(said)}">
    <span class="cal-mark" title="${esc(r.verdict || 'unwatched')}">${v.mark}</span>
    <span class="cal-name"><b>${esc(lane.name)}</b><i>${esc(where)}</i></span>
    <div class="cal-track">${track}${idle}${today
      ? `<i class="cal-now" style="left:${pct(nowMin)}" title="now · ${fmtClock(nowMin)}Z"></i>` : ''}</div>
    <span class="cal-meta"><em>${esc(clockPhrase(lane))}</em>
      <i class="cal-truth" title="${esc(title)}">${esc(told(r))}${esc(took)}<span class="cal-ticks">${runs}</span></i></span>
  </div>`;
}

function groupHTML(group, ctx) {
  const place = group.kind === 'forge'
    ? (nodeById(group.place)?.name || group.place.toUpperCase())
    : null;
  const drawn = group.lanes.filter((l) => l.today.length || l.every).length;
  const silent = group.lanes.filter((l) => isSilent(l.rite.verdict)).length;
  let count = `${group.lanes.length} ${say(group.lanes.length === 1 ? 'rite' : 'rites')}`;
  if (group.kind !== 'listed') count += ` · ${drawn} on this day`;
  if (group.kind === 'forge') {
    count += group.hits.length
      ? ` · <b class="cal-broken">${group.hits.length} meeting${group.hits.length === 1 ? '' : 's'}</b>`
      : (group.standing.length ? ' · <b class="cal-warnish">they meet on other days</b>' : ' · no two at once');
  }
  if (silent) count += ` · <b class="cal-broken">${silent} silent</b>`;

  const foot = [];
  if (group.kind === 'forge') {
    const next = nextTurning(group.lanes.filter((l) => l.blocks.length), ctx.now);
    if (next) {
      const { clock, day, wait } = nextParts(next, ctx.now);
      const at = `${clock}Z${day ? ` ${day}` : ''}`;
      foot.push(`<span class="cal-next">next · <b>${esc(next.lane.name)}</b> at ${esc(at)} · in ${wait}</span>`);
    }
    if (group.hits.length) {
      foot.push(`<span class="cal-hits">${group.hits.slice(0, 3).map((h) =>
        `${fmtClock(h.at)}Z ${esc(h.lanes.join(' × '))}`).join(' · ')}${group.hits.length > 3 ? ' · …' : ''} — ` +
        `nothing arbitrates; the second call waits for a swap inside its own timeout</span>`);
    }
    const unclocked = group.lanes.filter((l) => !l.blocks.length);
    if (unclocked.length) {
      foot.push(`<span class="cal-quiet">${unclocked.map((l) => `<b>${esc(l.name)}</b>`).join(', ')} ` +
        `turn${unclocked.length === 1 ? 's' : ''} without a clock and cannot be planned around</span>`);
    }
  }

  const { shown, folded } = foldDay(group);
  const open = opened.has(group.key);
  const rows = open ? group.lanes : shown;

  return `<div class="cal-grp k-${group.kind}">
    <div class="cal-ghead">
      <span class="cal-gname">${esc(place ? `${say('THE FORGE')} · ${place}` : say(group.title))}</span>
      <span class="cal-gsub">${esc(say(group.sub))}</span>
      <span class="cal-gcount">${count}</span>
    </div>
    ${rows.map((l) => rowHTML(l, ctx)).join('')}
    ${folded.length ? foldHTML(group, folded, open, ctx) : ''}
    ${foot.length ? `<div class="cal-gfoot">${foot.join('')}</div>` : ''}
  </div>`;
}

function foldHTML(group, folded, open, ctx) {
  const n = folded.length;
  let what;
  if (group.kind === 'listed') {
    const names = folded.slice(0, 3).map((l) => `<b>${esc(l.name)}</b>`).join(', ');
    what = `<span>${names}${n > 3 ? ` and ${n - 3} more` : ''}</span>`;
  } else {
    what = `<span>${n} ${say(n === 1 ? 'rite' : 'rites')} not on this day</span>`;
    const next = nextTurning(folded, ctx.now);
    if (next) {
      const { clock, day, wait } = nextParts(next, ctx.now);
      what += `<span>next · <b>${esc(next.lane.name)}</b> ${esc(day || 'today')} ${esc(clock)}Z · in ${esc(wait)}</span>`;
    }
  }
  return `<button class="cal-fold" data-fold="${esc(group.key)}" aria-expanded="${open}">
    ${what}<span class="cal-fold-do">${open ? 'FOLD ‹' : 'SHOW ›'}</span></button>`;
}


export function calendarPointerHTML(node, rites, { now = new Date() } = {}) {
  const { lanes, unclocked } = layoutForge(rites, node.id);
  if (!lanes.length && !unclocked.length) return '';
  const n = lanes.length + unclocked.length;
  const next = nextTurning(lanes, now);
  const { clock, day, wait } = next ? nextParts(next, now) : {};
  const line = next
    ? `next · <b>${esc(next.lane.name)}</b> at ${esc(clock)}Z` +
      `${day ? ` ${esc(day)}` : ''} · in ${wait}`
    : `${n} ${say(n === 1 ? 'rite' : 'rites')} ask it, none with a clock`;
  return `<div class="cv-head">${say('the forge')}'s day · utc</div>` +
    `<span class="cal-next">${line}</span>` +
    `<button class="card-link card-forge-link" id="btn-card-forge" title="${say("Every rite of the realm on one day — this forge's among them")}">` +
    `THE CALENDAR ›</button>`;
}


let listEl, headEl, RITES = null, SHOWN = [], offset = 0, shell = null;
let mode = 'week';
const opened = new Set();

function verdictHTML(t) {
  const quiet = (s) => `<span class="cal-quiet">${s}</span>`;
  const late = t.late ? ` · <span class="cal-warnish">${t.late} late</span>` : '';
  const waiting = t.awaited ? quiet(` · ${t.awaited} not yet reporting`) : '';
  if (t.silent) {
    return `<span class="cal-alarm">${t.silent} ${say(`${t.silent > 1 ? 'rites have' : 'rite has'} stopped turning`)}</span>${late}${waiting}`;
  }
  if (!t.kept && !t.late) {
    return t.awaited
      ? quiet(`${say('no rite has reported yet')} · ${t.awaited} awaited`)
      : quiet(say('the rites could not be asked — this is the chart, not what ran'));
  }
  if (!t.late && !t.awaited) return `<span class="cal-calm">${say('every timed rite is turning')}</span>`;
  return `<span class="cal-calm">${t.kept} turning</span>${late}${waiting}`;
}

function weekHTML(day) {
  const drawnIso = day.toISOString().slice(0, 10);
  const todayIso = new Date().toISOString().slice(0, 10);
  return `<nav class="cal-week" aria-label="The week">${weekOf(SHOWN, day).map((w) => {
    const on = w.iso === drawnIso;
    const cls = ['cal-wday', on ? 'on' : '', w.iso === todayIso ? 'today' : '', w.hits ? 'meets' : ''].filter(Boolean).join(' ');
    const tip = `${dayName(w.dow)} ${w.iso} · ${w.drawn} ${say(w.drawn === 1 ? 'rite' : 'rites')}` +
      (w.hits ? ` · ${w.hits} meeting${w.hits === 1 ? '' : 's'} at ${say('the forge')}` : '') +
      (w.iso === todayIso ? ' · today' : '');
    return `<button class="${cls}" data-day="${w.iso}" aria-pressed="${on}" title="${esc(tip)}">
      <b>${dayName(w.dow).toUpperCase()}</b><span>${w.date.getUTCDate()}</span>
      <i><em>${w.drawn}</em><s> ${say(w.drawn === 1 ? 'rite' : 'rites')}</s>${w.hits ? '<u> · meets</u>' : ''}</i></button>`;
  }).join('')}</nav>`;
}

function weekLabel(day) {
  const since = (day.getUTCDay() + 6) % 7;
  const a = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - since));
  const z = new Date(a.getTime() + 6 * 86400000);
  return `${a.toISOString().slice(0, 10)} – ${z.toISOString().slice(5, 10)}`;
}


const PLACE_HUES = 8;
const HOURS_SHOWN = [0, 3, 6, 9, 12, 15, 18, 21];
const wk = { q: '', focus: null, said: '', hover: null, openPlace: null, kept: null, places: [], data: null };

const placeKey = (r) => placeOf(r, A.DATA?.nodes);
function placesOf(rites) {
  const count = new Map();
  for (const r of rites) { const p = placeKey(r); count.set(p, (count.get(p) || 0) + 1); }
  const named = [...count.keys()].filter((p) => p !== 'No place')
    .sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b));
  if (count.has('No place')) named.push('No place');
  let hue = 0;
  return named.map((p) => ({ name: p, n: count.get(p), hue: p !== 'No place' && hue < PLACE_HUES ? hue++ : -1 }));
}
const hueVar = (place) => {
  const p = wk.places.find((x) => x.name === place);
  return p && p.hue >= 0 ? `var(--cal-place-${p.hue})` : 'var(--cal-place-none)';
};

const mondayOf = (day) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - (day.getUTCDay() + 6) % 7));

function badge(run, lane) {
  const v = lane.rite.verdict;
  if (run.when !== 'last') return '';
  return isSilent(v) ? ' v-missed' : v === 'late' ? ' v-late' : '';
}

function weekMarksHTML(day, ctx) {
  const monday = mondayOf(day);
  const data = ctx.week || weekRuns(SHOWN, monday, ctx.now);
  wk.data = data;
  const laneBy = new Map(data.lanes.map((l) => [l.key, l]));
  const todayIso = new Date().toISOString().slice(0, 10);
  const hourly = data.lanes.filter((l) => l.hourly && data.runs.some((r) => r.key === l.key));
  const railW = hourly.length ? hourly.length * 8 + 6 : 0;
  let heads = '', cols = '';
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getTime() + i * 86400000);
    const iso = d.toISOString().slice(0, 10), today = iso === todayIso;
    heads += `<div class="cal-wkhead${today ? ' today' : ''}"><b>${esc(dayName(d.getUTCDay()).toUpperCase())}</b><span>${d.getUTCDate()}</span></div>`;
    let inner = '';
    const mine = data.runs.filter((r) => r.day === i);
    for (const r of mine.filter((x) => x.hourly)) {
      const lane = laneBy.get(r.key), k = hourly.indexOf(lane);
      inner += `<button type="button" class="cal-mk hr ${r.when}${badge(r, lane)}" data-key="${esc(r.key)}" data-at="${r.at}" tabindex="-1" ` +
        `style="--c:${hueVar(placeKey(lane.rite))};left:${7 + k * 8}px;top:${pct(r.start)}" ` +
        `aria-label="${esc(`${lane.name}, ${fmtClock(r.start)}Z`)}"></button>`;
    }
    const timed = mine.filter((x) => !x.hourly);
    const ends = []; let cluster = [];
    const flush = () => { const n = Math.max(...cluster.map((r) => r.col)) + 1; cluster.forEach((r) => { r.of = n; }); cluster = []; ends.length = 0; };
    for (const r of timed) {
      if (cluster.length && ends.every((e) => e <= r.start)) flush();
      let col = ends.findIndex((e) => e <= r.start); if (col < 0) col = ends.length;
      ends[col] = r.start + 28; r.col = col; cluster.push(r);
    }
    if (cluster.length) flush();
    for (const r of timed) {
      const lane = laneBy.get(r.key);
      const cls = `cal-mk ${r.when}${badge(r, lane)}${r.meets.length ? ' meets' : ''}`;
      inner += `<button type="button" class="${cls}" data-key="${esc(r.key)}" data-at="${r.at}" ` +
        `style="--c:${hueVar(placeKey(lane.rite))};left:calc(${railW / 2}px + 50% + ${((r.col - (r.of - 1) / 2) * 18).toFixed(1)}px);top:${pct(r.start)}" ` +
        `aria-label="${esc(`${lane.name}, ${dayName(d.getUTCDay())} ${fmtClock(r.start)}Z, ${lane.host || placeKey(lane.rite)}`)}"></button>`;
    }
    if (today) inner += `<i class="cal-wknow" style="top:${pct(ctx.nowMin)}" title="now · ${fmtClock(ctx.nowMin)}Z"></i>`;
    cols += `<div class="cal-wkday${today ? ' today' : ''}" data-day="${i}">${inner}</div>`;
  }
  const gutter = `<div class="cal-wkgut">${HOURS_SHOWN.map((h) => `<span style="top:${pct(h * 60)}">${String(h).padStart(2, '0')}</span>`).join('')}` +
    `<span class="cal-wkread" id="cal-wkread"></span></div>`;
  const lines = `<div class="cal-wklines">${HOURS_SHOWN.slice(1).map((h) => `<i style="top:${pct(h * 60)}"></i>`).join('')}</div>`;
  const notThisWeek = data.lanes.filter((l) => l.ghost && !data.runs.some((r) => r.key === l.key));
  const off = [
    data.steady.length && `${data.steady.length} run all day, every few minutes`,
    notThisWeek.length && `${notThisWeek.length} monthly, not this week`,
    data.unclocked.length && `${data.unclocked.length} have no hour charted`,
  ].filter(Boolean);
  return `<div class="cal-wkgrid" id="cal-wkgrid"><div></div>${heads}${gutter}${cols}${lines}` +
    `<i class="cal-wkcross" id="cal-wkcross"></i><svg class="cal-wkthread" id="cal-wkthread" aria-hidden="true"></svg></div>` +
    `<div class="cal-wklegend"><span>UTC</span><span><i class="cal-wkkey"></i> its time has passed</span>` +
    `<span><i class="cal-wkkey ahead"></i> still to come</span><span><i class="cal-wkkey badge"></i> its latest run missed (amber: late)</span>` +
    `<span><i class="cal-wkkey meets"></i> meets another at ${esc(say('the forge'))}</span><span>colour: the place it runs on</span>` +
    (off.length ? `<span>Not on the clock: ${esc(off.join('; '))}</span>` : '') + `</div>`;
}

function weekCount(data) {
  const timed = data.runs.filter((r) => !r.hourly).length;
  const nameOf = new Map(data.lanes.map((l) => [l.key, l.name]));
  const met = new Set(data.runs.filter((r) => r.meets.length)
    .map((r) => `${r.day}|${[nameOf.get(r.key), ...r.meets].sort().join('|')}`)).size;
  return `${data.lanes.length} ${say(data.lanes.length === 1 ? 'rite' : 'rites')} · ${timed} timed runs this week` +
    (met ? ` · <span class="cal-alarm">${met} meeting${met === 1 ? '' : 's'} at ${say('the forge')}</span>` : '');
}

function taskListHTML() {
  const lanes = (SHOWN || []).map((r, i) => laneOf(r, i));
  return wk.places.map((p) => {
    const mine = lanes.filter((l) => placeKey(l.rite) === p.name).sort((a, b) => a.name.localeCompare(b.name));
    return `<button type="button" class="cal-tgrp" data-place="${esc(p.name)}" style="--c:${hueVar(p.name)}"><i></i>` +
      `<span>${esc(p.name.toUpperCase())}</span><em>${mine.length}</em></button>` +
      mine.map((l) => `<button type="button" class="cal-task" data-key="${esc(l.key)}" data-place="${esc(p.name)}" style="--c:${hueVar(p.name)}">` +
        `<b>${esc(l.name)}</b><span>${esc(clockPhrase(l))}</span></button>`).join('');
  }).join('') + '<p class="cal-tnone" id="cal-tnone" hidden></p>';
}

function popHTML(key, at) {
  const lane = wk.data?.lanes.find((l) => l.key === key);
  if (!lane) return '';
  const r = lane.rite, run = wk.data.runs.find((x) => x.key === key && x.at === at);
  const d = new Date(at), now = Date.now();
  const v = VERDICT[r.verdict] || VERDICT.unwatched;
  const facts = [['Runs', clockPhrase(lane)], ['On', lane.host || placeKey(r)], lane.model ? ['Model', lane.model] : null,
    run && run.when === 'ahead' ? ['This run', `in ${inWords(Math.round((at - now) / 60000))}`] : null,
    ['Last', `${v.mark} ${told(r)}`]].filter(Boolean);
  return `<button type="button" class="cal-pop-x" aria-label="Close">×</button>` +
    `<h4><i style="background:${hueVar(placeKey(r))}"></i>${esc(lane.name)}</h4>` +
    `<div class="cal-pop-when">${esc(dayName(d.getUTCDay()))} ${d.getUTCDate()} · ${esc(fmtClock(run ? run.start : 0))}Z</div>` +
    (lane.note ? `<p class="cal-pop-note">${esc(lane.note)}</p>` : '') +
    (run?.meets.length ? `<p class="cal-pop-meets">Meets ${esc(run.meets.join(', '))} at ${esc(say('the forge'))} here: one waits for the other.</p>` : '') +
    `<dl>${facts.map(([k, x]) => `<dt>${esc(k)}</dt><dd class="${k === 'Last' ? v.cls : ''}">${esc(x)}</dd>`).join('')}</dl>` +
    `<div class="cal-pop-hint">${wk.kept ? 'Esc or × to close.' : 'Click to keep this open.'}</div>`;
}

let pop = null;
function popEl() {
  if (pop && pop.isConnected) return pop;
  pop = document.createElement('div');
  pop.className = 'cal-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'A run');
  pop.hidden = true;
  $('calendar').append(pop);
  pop.addEventListener('click', (e) => { if (e.target.closest('.cal-pop-x')) closePop(); });
  return pop;
}
function showPop(mk, keep) {
  const el = popEl();
  if (keep) wk.kept = { key: mk.dataset.key, at: +mk.dataset.at };
  el.innerHTML = popHTML(mk.dataset.key, +mk.dataset.at);
  el.classList.toggle('kept', Boolean(keep));
  el.hidden = false;
  const b = mk.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let x = b.right + 12;
  if (x + w > innerWidth - 8) x = b.left - w - 12;
  el.style.left = `${Math.max(8, x)}px`;
  el.style.top = `${Math.min(Math.max(8, b.top - 14), innerHeight - h - 8)}px`;
  requestAnimationFrame(() => el.classList.add('on'));
}
function closePop() {
  wk.kept = null;
  if (!pop) return;
  pop.classList.remove('on', 'kept');
  pop.hidden = true;
}

function applyFocus() {
  const grid = $('cal-wkgrid');
  if (!grid) return;
  const keys = wk.hover ? new Set([wk.hover]) : wk.focus;
  grid.classList.toggle('focusing', Boolean(keys));
  grid.querySelectorAll('.cal-mk').forEach((m) => m.classList.toggle('in', Boolean(keys) && keys.has(m.dataset.key)));
  listEl.querySelectorAll('.cal-task').forEach((t) => {
    t.classList.toggle('on', Boolean(wk.focus) && wk.focus.has(t.dataset.key));
    t.classList.toggle('hov', t.dataset.key === wk.hover);
  });
  listEl.querySelectorAll('.cal-tgrp').forEach((g) => g.classList.toggle('on', wk.said === g.dataset.place));
  const line = $('cal-tfocus');
  if (line) {
    line.innerHTML = wk.focus ? `<span>Showing ${esc(wk.said)}</span><button type="button" id="cal-tclear">Show all</button>` : '';
    const clear = $('cal-tclear');
    if (clear) clear.onclick = () => { setSearch(''); setFocus(null); };
  }
  drawThread(keys && keys.size === 1 ? [...keys][0] : null);
}
function setFocus(keys, said = '') {
  wk.focus = keys && keys.size ? keys : null;
  wk.said = wk.focus ? said : '';
  applyFocus();
}
function drawThread(key) {
  const svg = $('cal-wkthread'), grid = $('cal-wkgrid');
  if (!svg || !grid) return;
  if (!key) { svg.innerHTML = ''; return; }
  const box = grid.getBoundingClientRect();
  const pts = [...grid.querySelectorAll(`.cal-mk:not(.hr)[data-key="${CSS.escape(key)}"]`)].map((m) => {
    const b = m.getBoundingClientRect();
    return `${(b.left - box.left + b.width / 2).toFixed(1)} ${(b.top - box.top + b.height / 2).toFixed(1)}`;
  });
  const lane = wk.data?.lanes.find((l) => l.key === key);
  svg.innerHTML = pts.length > 1 && lane ? `<path d="M${pts.join(' L')}" style="stroke:${hueVar(placeKey(lane.rite))}"/>` : '';
}

function setSearch(q) {
  wk.q = q;
  const input = $('cal-tq');
  if (input && input.value !== q) input.value = q;
  const s = q.trim().toLowerCase();
  const lanes = new Map((SHOWN || []).map((r, i) => laneOf(r, i)).map((l) => [l.key, l]));
  let shown = 0;
  listEl.querySelectorAll('.cal-task').forEach((t) => {
    const l = lanes.get(t.dataset.key);
    const hit = !s || (l && [l.name, l.host, placeKey(l.rite), l.model, l.note, l.when].some((x) => String(x || '').toLowerCase().includes(s)));
    t.hidden = !hit;
    if (hit) shown++;
  });
  listEl.querySelectorAll('.cal-tgrp').forEach((g) => {
    g.hidden = ![...listEl.querySelectorAll(`.cal-task[data-place="${CSS.escape(g.dataset.place)}"]`)].some((t) => !t.hidden);
  });
  const none = $('cal-tnone');
  if (none) { none.hidden = shown > 0; none.textContent = `Nothing matches “${q.trim()}”.`; }
  fitTasks();
}

function fitTasks() {
  const l = $('cal-tlist');
  if (!l) return;
  const fits = () => l.scrollHeight <= l.clientHeight + 1;
  const squeeze = () => {
    for (const [pad, fs] of [['3px', '0.88rem'], ['2px', '0.84rem'], ['1px', '0.78rem']]) {
      l.style.setProperty('--cal-tpad', pad); l.style.setProperty('--cal-tfs', fs);
      if (fits()) return true;
    }
    return false;
  };
  l.classList.remove('folded');
  l.querySelectorAll('.cal-task.away').forEach((t) => t.classList.remove('away'));
  if (squeeze()) return;
  l.classList.add('folded');
  const open = [...l.querySelectorAll('.cal-tgrp:not([hidden])')].map((g) => g.dataset.place);
  openPlace(open.includes(wk.openPlace) ? wk.openPlace : open[0]);
  squeeze();
}
function openPlace(p) {
  wk.openPlace = p;
  const l = $('cal-tlist');
  if (!l?.classList.contains('folded')) return;
  l.querySelectorAll('.cal-task').forEach((t) => t.classList.toggle('away', t.dataset.place !== p));
  l.querySelectorAll('.cal-tgrp').forEach((g) => g.classList.toggle('open', g.dataset.place === p));
}

function paintWeek(day, ctx) {
  wk.places = placesOf(SHOWN || []);
  if (!listEl.querySelector(':scope > .cal-wk')) {
    listEl.innerHTML = `<div class="cal-wk">
      <nav class="cal-tasks" aria-label="Tasks">
        <div class="cal-tfind">
          <input type="search" id="cal-tq" placeholder="Find a task, place or model" autocomplete="off" aria-label="Find a task, place or model">
          <div class="cal-tfocus" id="cal-tfocus"></div>
        </div>
        <div class="cal-tlist" id="cal-tlist"></div>
      </nav>
      <div class="cal-wkmain" id="cal-wkmain"></div>
    </div>`;
    bindWeek();
  }
  $('cal-tlist').innerHTML = taskListHTML();
  $('cal-wkmain').innerHTML = weekMarksHTML(day, ctx);
  setSearch(wk.q);
  requestAnimationFrame(fitTasks);
  document.fonts?.ready.then(() => { fitTasks(); applyFocus(); });
  if (wk.focus) {
    const keys = new Set(wk.data.lanes.map((l) => l.key));
    wk.focus = new Set([...wk.focus].filter((k) => keys.has(k)));
    if (!wk.focus.size) wk.focus = null;
  }
  applyFocus();
  if (wk.kept) {
    const mk = listEl.querySelector(`.cal-mk[data-key="${CSS.escape(wk.kept.key)}"][data-at="${wk.kept.at}"]`);
    if (mk) showPop(mk, true); else closePop();
  }
}

function bindWeek() {
  const wrap = listEl.querySelector('.cal-wk');
  const input = $('cal-tq');
  input.value = wk.q;
  input.addEventListener('input', () => setSearch(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const keys = new Set([...listEl.querySelectorAll('.cal-task:not([hidden])')].map((t) => t.dataset.key));
      setFocus(input.value.trim() ? keys : null, `“${input.value.trim()}” · ${keys.size}`);
    }
  });
  const tlist = $('cal-tlist');
  tlist.addEventListener('click', (e) => {
    const t = e.target.closest('.cal-task'), g = e.target.closest('.cal-tgrp');
    if (t) {
      const only = wk.focus && wk.focus.size === 1 && wk.focus.has(t.dataset.key);
      setFocus(only ? null : new Set([t.dataset.key]), t.querySelector('b').textContent);
    } else if (g) {
      clearTimeout(openPlace.t); openPlace(g.dataset.place);
      const p = g.dataset.place;
      setFocus(wk.said === p ? null : new Set([...tlist.querySelectorAll(`.cal-task[data-place="${CSS.escape(p)}"]`)].map((x) => x.dataset.key)), p);
    }
  });
  tlist.addEventListener('pointerover', (e) => {
    const g = e.target.closest('.cal-tgrp');
    clearTimeout(openPlace.t);
    if (g && g.dataset.place !== wk.openPlace) openPlace.t = setTimeout(() => openPlace(g.dataset.place), 280);
    const t = e.target.closest('.cal-task');
    wk.hover = t ? t.dataset.key : null;
    applyFocus();
  });
  tlist.addEventListener('pointerleave', () => { clearTimeout(openPlace.t); wk.hover = null; applyFocus(); });
  tlist.addEventListener('focusin', (e) => { const g = e.target.closest('.cal-tgrp'); if (g) openPlace(g.dataset.place); });

  const main = $('cal-wkmain');
  main.addEventListener('pointerover', (e) => {
    const mk = e.target.closest('.cal-mk');
    if (!mk || wk.kept) return;
    wk.hover = mk.dataset.key; applyFocus(); showPop(mk, false);
  });
  main.addEventListener('pointerout', (e) => {
    if (!e.target.closest('.cal-mk') || e.relatedTarget?.closest?.('.cal-mk')) return;
    wk.hover = null; applyFocus();
    if (!wk.kept) closePop();
  });
  main.addEventListener('click', (e) => {
    const mk = e.target.closest('.cal-mk');
    if (!mk) { if (wk.kept) closePop(); return; }
    showPop(mk, true);
    setFocus(new Set([mk.dataset.key]), wk.data?.lanes.find((l) => l.key === mk.dataset.key)?.name || '');
  });
  main.addEventListener('focusin', (e) => {
    const mk = e.target.closest('.cal-mk');
    if (mk && !wk.kept) { wk.hover = mk.dataset.key; applyFocus(); showPop(mk, false); }
  });
  main.addEventListener('focusout', () => { wk.hover = null; applyFocus(); if (!wk.kept) closePop(); });
  main.addEventListener('pointermove', (e) => {
    const grid = $('cal-wkgrid'), day = grid?.querySelector('.cal-wkday');
    if (!day) return;
    const b = day.getBoundingClientRect(), y = e.clientY - b.top;
    const inside = y >= 0 && y <= b.height && e.target.closest('.cal-wkgrid');
    grid.classList.toggle('pointing', Boolean(inside));
    if (!inside) return;
    const m = Math.round(y / b.height * DAY_MIN / 5) * 5;
    $('cal-wkcross').style.top = `${day.offsetTop + y}px`;
    const rd = $('cal-wkread'); rd.textContent = fmtClock(m); rd.style.top = pct(m);
  });
  main.addEventListener('pointerleave', () => $('cal-wkgrid')?.classList.remove('pointing'));
  bindWeek.ro?.disconnect();
  bindWeek.ro = new ResizeObserver(() => { fitTasks(); applyFocus(); });
  bindWeek.ro.observe(wrap);
}

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || mode !== 'week' || !$('calendar')?.classList.contains('open')) return;
  if (wk.kept || pop?.classList.contains('on')) closePop();
  else if (wk.focus) setFocus(null);
  else if (wk.q) setSearch('');
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

function lanesNow() {
  return (SHOWN || []).map((r, i) => laneOf(r, i));
}

const VERDICT_STATE = { kept: 'healthy', late: 'degraded', missed: 'down', failed: 'down', awaited: '', unwatched: '' };
function describeRite(key) {
  const lanes = lanesNow();
  const lane = lanes.find((l) => l.key === key);
  if (!lane) return null;
  const r = lane.rite;
  const node = riteNode(r, A.DATA?.nodes);
  const d = node ? nodeDetail(node.id) : null;
  const last = r.last;
  const next = lane.blocks.length ? nextTurning([lane], new Date()) : null;
  const nextSaid = next ? (({ clock, day, wait }) => `${clock}Z${day ? ` ${day}` : ''} · in ${wait}`)(nextParts(next, new Date())) : '';
  const same = lanes.filter((l) => l !== lane && ((lane.host && l.host === lane.host) || (lane.asks && l.asks === lane.asks)));
  return {
    kicker: [lane.host, lane.model, lane.cadence].filter(Boolean).join(' · ').toUpperCase(),
    name: lane.name,
    state: VERDICT_STATE[r.verdict] || '',
    stateWord: `${(VERDICT[r.verdict] || VERDICT.unwatched).mark} ${r.verdict || 'not watched'}`,
    role: clockPhrase(lane),
    lore: lane.note || '',
    facts: [['Runs', lane.when || clockPhrase(lane)], ['Days', lane.daysLabel || 'every day'],
      ['Last run', last ? `${told(r)}${last.duration_s != null ? ` · took ${last.duration_s}s` : ''}` : told(r)],
      ['Next', nextSaid], ['Model', lane.model], ['Shares', lane.asks ? `${nodeById(lane.asks)?.name || lane.asks}, one at a time` : '']],
    lists: [{ title: lane.asks ? 'Asks the same model' : 'On the same host',
      items: same.slice(0, 8).map((l) => ({ name: l.name, sub: clockPhrase(l), run: () => shell?.pick(l.key) })) }],
    actions: d ? d.actions.filter((a) => !a.main) : [],
  };
}

const drawnDate = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

function paint() {
  const now = new Date();
  const day = drawnDate();
  const today = offset === 0;
  const level = levelFor('calendar');
  SHOWN = level.on ? ritesWithin(RITES, A.DATA?.nodes, level.holds) : (RITES || []);
  drawLevelLine($('cal-where'), 'calendar', paint);
  const view = layoutDay(SHOWN, { dow: day.getUTCDay() });
  const ctx = { now, today, nowMin: now.getUTCHours() * 60 + now.getUTCMinutes() };
  if (mode === 'week') ctx.week = weekRuns(SHOWN, mondayOf(day), now);

  if (headEl) {
    const meetings = view.hits.length
      ? ` · <span class="cal-alarm">${view.hits.length} meeting${view.hits.length === 1 ? '' : 's'} at ${say('the forge')}</span>`
      : '';
    headEl.innerHTML = `<span class="cal-verdict">${verdictHTML(tally(SHOWN))}</span>
      <span class="cal-count">${mode === 'week' ? weekCount(ctx.week) : `${view.drawn.length} of ${view.lanes.length} ${say('rites')} fall on this day${meetings}`}</span>
      <span class="cal-step">
        <span class="rel-viewtoggle cal-mode" role="group" aria-label="How much to show">
          <button type="button" class="rel-seg${mode === 'day' ? ' is-on' : ''}" data-mode="day" aria-pressed="${mode === 'day'}">Day</button>
          <button type="button" class="rel-seg${mode === 'week' ? ' is-on' : ''}" data-mode="week" aria-pressed="${mode === 'week'}">Week</button>
        </span>
        <button class="cal-arrow" id="cal-prev" title="The ${mode} before" aria-label="The ${mode} before">‹</button>
        <b id="cal-when">${esc(mode === 'week' ? weekLabel(day) : `${dayName(day.getUTCDay()).toUpperCase()} ${day.toISOString().slice(0, 10)}`)}</b>
        <button class="cal-arrow" id="cal-next" title="The ${mode} after" aria-label="The ${mode} after">›</button>
        <button class="cal-today" id="cal-today" ${today ? 'disabled' : ''}>${mode === 'week' ? 'THIS WEEK' : 'TODAY'}</button>
      </span>
      ${mode === 'day' ? weekHTML(day) : ''}`;
    const step = mode === 'week' ? 7 : 1;
    $('cal-prev').onclick = () => { offset -= step; paint(); };
    $('cal-next').onclick = () => { offset += step; paint(); };
    headEl.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { mode = b.dataset.mode; paint(); }; });
    $('cal-today').onclick = () => { offset = 0; paint(); };
    headEl.querySelectorAll('.cal-wday').forEach((b) => {
      b.onclick = () => {
        const todayUtc = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
        offset = Math.round((Date.parse(`${b.dataset.day}T00:00:00Z`) - todayUtc) / 86400000);
        paint();
        headEl.querySelector(`.cal-wday[data-day="${b.dataset.day}"]`)?.focus();
      };
    });
  }

  const body = $('calendar')?.querySelector('.scn-body');
  body?.classList.toggle('cal-week-on', mode === 'week');
  const fleet = $('cal-fleet');
  if (fleet) fleet.classList.toggle('cal-week-off', mode === 'week');
  listEl.classList.toggle('cal-weekview', mode === 'week');
  if (mode === 'week' && (RITES || []).length && SHOWN.length) {
    paintWeek(day, ctx);
    return;
  }
  closePop();
  listEl.innerHTML = view.groups.length
    ? rulerHTML(today ? 'UTC · the hairline is now' : `UTC · ${dayName(day.getUTCDay()).toUpperCase()} — not today`)
      + view.groups.map((g) => groupHTML(g, ctx)).join('')
    : level.on && (RITES || []).length
      ? `<div class="ldg-note">Nothing scheduled runs in ${esc(level.name)}.</div>`
      : `<div class="ldg-note">${say('no rites charted — add them in the map editor.')}</div>`;
}

async function build() {
  listEl.innerHTML = `<div class="ldg-note">${say('asking the rites what they did…')}</div>`;
  try {
    RITES = (await getJSON('api/v2/rites')).rites || [];
  } catch {
    RITES = (A.DATA.rites || []).map((r) => ({ ...r, verdict: 'unwatched' }));
  }
  paint();
  buildFleet();
}

async function buildFleet() {
  const host = $('cal-fleet');
  if (!host || !window.OutsetCalendar) return;
  let v = null;
  try {
    v = await getJSON('api/v2/calendar');
  } catch {   }
  if (!v?.fleet) { host.hidden = true; host.innerHTML = ''; return; }
  const n = (v.planned || []).length, o = (v.overlaps || []).length;
  host.hidden = false;
  host.innerHTML = `<div class="cal-grp k-fleet">
    <div class="cal-ghead">
      <span class="cal-gname">THE FLEET'S DAY · VIA THE HUB</span>
      <span class="cal-gsub">every registered app's manifest, as the Hub reads it — hours in your zone</span>
      <span class="cal-gcount">${n} planned block${n === 1 ? '' : 's'} across ${
        new Set((v.planned || []).map((p) => p.app)).size} apps${
        o ? ` · <b class="cal-broken">${o} overlap${o === 1 ? '' : 's'}</b>` : ' · no two want one model at once'}</span>
    </div>
    <div class="calendar-host" id="cal-fleet-cal"></div>
    <div class="cal-gfoot"><span class="cal-quiet">Run now and on/off live in the Hub — the Atlas charts, it does not command.</span></div>
  </div>`;
  window.OutsetCalendar.render($('cal-fleet-cal'), v, {});
}

const scene = makeScene({ id: 'calendar', closeId: 'cal-close', build: () => build() });
addEventListener('atlas:premise', () => { if (RITES && $('calendar')?.classList.contains('open')) paint(); });
A.openCalendar = scene.open;
A.closeCalendar = scene.close;

A.buildCalendarScene = function buildCalendarScene() {
  if (!scene.mount()) return;
  listEl = $('cal-list');
  headEl = $('cal-head');
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('.cal-fold');
    if (!b) return;
    const key = b.dataset.fold;
    if (opened.has(key)) opened.delete(key); else opened.add(key);
    paint();
    listEl.querySelector(`.cal-fold[data-fold="${CSS.escape(key)}"]`)?.focus();
  });
  shell = sceneShell($('calendar'), { rows: '.cal-row[data-key]', describe: (r) => describeRite(r.dataset.key),
    byKey: describeRite, hint: 'Pick a job to see when it runs and how it did.',
    filter: () => {
      if (mode === 'week') return [];
      const lanes = lanesNow();
      if (!lanes.length) return [];
      return [{ head: `Jobs · ${lanes.length}`, items: lanes.map((l) => {
        const v = VERDICT[l.rite.verdict] || VERDICT.unwatched;
        return { name: l.name, sub: [l.host, clockPhrase(l)].filter(Boolean).join(' · '), count: v.mark,
          dot: { kept: 'var(--sem-up)', late: 'var(--sem-warn)', missed: 'var(--sem-down)', failed: 'var(--sem-down)' }[l.rite.verdict],
          on: shell?.current() === l.key, pick: () => shell?.pick(l.key) };
      }) }];
    } });
};
