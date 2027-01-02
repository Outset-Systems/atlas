
import { A, CFG, $, esc, themeText, HEALTH_DOT } from './config.js';
import { tally, colophonText, colophonLook, lastHeard, unheardNow, currentPoll } from './signals-model.js';
import { causeName, upstreamOf } from './overview-upstreams-model.js';
import { session } from './session.js';
import { beatDue } from './session-model.js';
import { isUnheard, setUnheard, unheardTitle } from './unheard.js';

const STATE_CLASS = { degraded: 's-degraded', down: 's-down', slumbering: 's-slumber', maintenance: 's-maint', unheard: 's-unheard' };
const CAUSED_CLASS = 's-caused';
const ALL_STATE_CLASSES = Object.values(STATE_CLASS);
const STATE_VAR = { down: '--sem-down', degraded: '--sem-warn', slumbering: '--sem-slumber', maintenance: '--sem-warn', unheard: '--sem-slumber' };
let _hueCache = null;
function stateHue(state) {
  if (!_hueCache) {
    const cs = getComputedStyle(document.body);
    _hueCache = {};
    for (const [st, v] of Object.entries(STATE_VAR)) _hueCache[st] = cs.getPropertyValue(v).trim() || '#fb4934';
  }
  return _hueCache[state] || '#fb4934';
}
A.stateHue = stateHue;
const colophon = $('colophon');
const COLOPHON_DEFAULT = colophon ? colophon.textContent : themeText('colophon', '— charted by Atlas —');

let sequence = 0;
let misses = 0;
let live = false;
A.signalsFeed = null;
A.signalsSources = null;
A.signalsAt = 0;

let last = {};


function wearUnheard(mk) {
  if (mk.classList.contains('s-unmanaged') || !isUnheard(mk.dataset.id)) return;
  mk.classList.add(STATE_CLASS.unheard);
  mk.style.setProperty('--mk-hue', 'var(--sem-slumber)');
  mk.style.setProperty('--mk-glow', 'transparent');
  mk.title = unheardTitle(mk.dataset.id);
}

const markersEl = () => $('markers');

const SVC_HEALTH_CLASS = HEALTH_DOT;
A.svcHealthClass = SVC_HEALTH_CLASS;

A.paintServiceHealth = function paintServiceHealth(rootEl) {
  const svcs = A.signalsFeed?.services || {};
  for (const el of (rootEl || document).querySelectorAll('.svc-health[data-kuma]')) {
    const st = svcs[el.dataset.kuma]?.state;
    el.className = 'svc-health' + (st ? ' ' + (SVC_HEALTH_CLASS[st] || '') : '');
    el.title = st ? `health: ${st}` : 'no monitor data';
  }
};

function paintMarks() {
  const feed = A.signalsFeed;
  const nodes = feed?.nodes || {};
  const unmanaged = new Set(Array.isArray(feed?.unmanaged) ? feed.unmanaged : []);

  for (const mk of markersEl().children) {
    const info = nodes[mk.dataset.id];
    mk.classList.remove(...ALL_STATE_CLASSES, CAUSED_CLASS);
    mk.classList.toggle('s-unmanaged', unmanaged.has(mk.dataset.id));
    mk.title = '';
    if (!info || !info.state || info.state === 'healthy') {
      restoreBase(mk, info?.state);
      wearUnheard(mk);
      continue;
    }
    mk.classList.remove('s-up');
    const cls = STATE_CLASS[info.state];
    if (cls) mk.classList.add(cls);
    const sh = STATE_VAR[info.state] ? `var(${STATE_VAR[info.state]})` : stateHue(info.state);
    mk.style.setProperty('--mk-hue', sh);
    mk.style.setProperty('--mk-glow', `color-mix(in srgb, ${sh} 40%, transparent)`);
    if (info.state === 'down' && info.cause) {
      if (!upstreamOf(info.cause)) mk.classList.add(CAUSED_CLASS);
      mk.title = `behind ${causeName(info.cause, A.DATA)}`;
    }
  }
}
addEventListener('atlas:marks', () => { if (A.signalsFeed) paintMarks(); else for (const mk of markersEl().children) wearUnheard(mk); });

function apply(feed) {
  A.signalsFeed = feed;
  setUnheard(unheardNow({ feed, last }));
  last = lastHeard(feed, last);
  dispatchEvent(new CustomEvent('atlas:feed'));
  paintMarks();
  const nodes = feed?.nodes || {};
  const charted = (A.DATA?.nodes || []).filter((n) => !n.off_map);
  const { dark, caused, darkIds: [first] } = tally(charted.map((n) => n.id), nodes);

  A.paintServiceHealth();
  A.paintConstellationHealth?.();
  A.paintDecoys?.();
  A.paintRoutes?.();
  A.paintFolds?.();
  A.paintTopology?.();
  A.refreshStonesScene?.();
  paintDrift(feed?.drift);

  if (colophon) {
    const warning = colophonText(dark, caused, charted.find((n) => n.id === first)?.name, causeName(nodes[first]?.cause, A.DATA));
    paintColophon(colophonLook({ warning, fallback: COLOPHON_DEFAULT }));
  }
}

const driftNote = $('drift-note');
function paintDrift(drift) {
  if (!driftNote) return;
  const list = drift?.uncharted || [];
  if (!list.length) { driftNote.hidden = true; return; }
  $('drift-count').textContent = String(list.length);
  $('drift-list').innerHTML = list.map((n) => `<span class="drift-item">${esc(n)}</span>`).join('');
  const arriving = driftNote.hidden;
  driftNote.hidden = false;
  if (arriving) wakeDrift();
}
let driftTimer = null;
function wakeDrift() {
  if (!driftNote || driftNote.hidden) return;
  driftNote.classList.remove('resting');
  clearTimeout(driftTimer);
  driftTimer = setTimeout(() => {
    if (!driftNote.matches(':hover') && !driftNote.classList.contains('open')) {
      driftNote.classList.add('resting');
    }
  }, CFG.DRIFT_REST_MS);
}
A.wakeDrift = wakeDrift;
driftNote?.addEventListener('mouseleave', wakeDrift);
driftNote?.addEventListener('click', () => {
  const l = $('drift-list');
  l.hidden = !l.hidden;
  driftNote.classList.toggle('open', !l.hidden);
  if (l.hidden) wakeDrift();
});

function restoreBase(mk, state = '') {
  const token = state === 'healthy' ? '--mark-up' : '--sem-slumber';
  mk.classList.toggle('s-up', state === 'healthy');
  mk.style.setProperty('--mk-hue', `var(${token})`);
  mk.style.setProperty('--mk-glow', state === 'healthy' ? `color-mix(in srgb, var(${token}) 33%, transparent)` : 'transparent');
}

function goStatic(note, feed = null) {
  setUnheard(unheardNow({ feed: feed && { unheard: feed.unheard }, last, lost: true }));
  for (const mk of markersEl().children) {
    mk.classList.remove(...ALL_STATE_CLASSES, CAUSED_CLASS);
    mk.title = '';
    restoreBase(mk);
    wearUnheard(mk);
  }
  A.signalsFeed = null;
  dispatchEvent(new CustomEvent('atlas:feed'));
  A.paintServiceHealth?.();
  A.paintRoutes?.();
  A.paintFolds?.();
  A.paintTopology?.();
  A.paintDecoys?.();
  A.refreshStonesScene?.();
  paintDrift(null);
  if (colophon) paintColophon(colophonLook({ silentNote: note, fallback: COLOPHON_DEFAULT }));
}

function paintColophon(look) {
  colophon.textContent = look.text;
  colophon.classList.toggle('alarm', look.alarm);
  colophon.classList.toggle('silent', look.silent);
}

async function poll() {
  const seq = ++sequence;
  try {
    const res = await fetch('api/v2/signals', { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`signals ${res.status}`);
    const feed = await res.json();
    if (!currentPoll(seq, sequence)) return;
    const sources = feed.sources || {};
    const anyLive = Object.values(sources).some((s) => s === 'ok');
    misses = 0;
    A.signalsSources = sources;
    A.signalsAt = Date.now();
    if (!anyLive) {
      const missed = live || Object.keys(feed.unheard || {}).length > 0;
      goStatic(missed ? themeText('silent', '— the watch is silent —') : null, feed);
      return;
    }
    live = true;
    apply(feed);
  } catch (err) {
    if (!currentPoll(seq, sequence)) return;
    missedPoll();
  }
}

function missedPoll() {
  A.signalsSources = null;
  A.refreshStonesScene?.();
  if ((session.signedOut || ++misses >= CFG.SIGNALS_MAX_MISSES) && live) {
    goStatic(session.signedOut ? '— signed out —' : themeText('silent', '— the watch is silent —'));
    live = false;
  }
}

A.refreshSignals = function refreshSignals() { return poll(); };

A.repaintSignals = function repaintSignals() {
  if (A.signalsFeed) apply(A.signalsFeed);
  else for (const mk of markersEl().children) wearUnheard(mk);
};

A.startSignals = function startSignals() {
  if (!CFG.SIGNALS_POLL_MS) return;
  poll();
  let beat = 0;
  setInterval(() => { if (beatDue(session.signedOut, ++beat)) poll(); }, CFG.SIGNALS_POLL_MS);
  addEventListener('atlas:session', () => {
    if (!session.signedOut) return;
    missedPoll();
    poll();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && session.signedOut) poll(); });
};
