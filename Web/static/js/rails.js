// The rails shell (ATLAS_THEME=rails): a boot screen that names each
// loading step, and a status band across the top that folds into the
// index. Does nothing in the classic shell.
import { A, $ } from './config.js';
import { siteOfPremise } from './premises.js';
import { BOOT_STEPS, bootProgress, clock, surveyCounts, watchState } from './rails-model.js';

const ON = document.documentElement.dataset.shell === 'rails';
const done = new Set();

function mark(step, note, state = 'done') {
  const li = document.querySelector(`#cs-steps [data-step="${step}"]`);
  if (!li) return;
  li.dataset.state = state;
  if (note != null) li.querySelector('.cs-step-note').textContent = note;
  if (state === 'done') done.add(step);
  const next = BOOT_STEPS.find((s) => !done.has(s));
  for (const el of document.querySelectorAll('#cs-steps [data-step]')) {
    if (!el.dataset.state || el.dataset.state === 'now') el.dataset.state = el.dataset.step === next ? 'now' : '';
  }
  const bar = $('cs-progress');
  if (bar) bar.style.width = bootProgress(done) + '%';
}

function set(id, text) {
  const el = $(id);
  if (el && el.textContent !== String(text)) el.textContent = String(text);
}

function paintSurvey() {
  const c = surveyCounts(A.DATA);
  set('cs-sites', c.sites);
  set('cs-buildings', c.buildings);
  set('cs-places', c.places);
  set('cs-uplinks', c.uplinks);
  return c;
}

function paintWatch() {
  const w = watchState(A.signalsFeed, A.signalsSources);
  set('cs-live-word', w.word);
  set('cs-sources', w.sources);
  set('cs-trouble-n', w.trouble);
  const live = $('cs-live');
  if (live) live.dataset.tone = w.live === 'live' ? 'up' : w.live === 'partial' ? 'warn' : 'quiet';
  const trouble = $('cs-trouble');
  if (trouble) trouble.dataset.tone = w.tone;
  return w;
}

if (ON) {
  mark('survey', null, 'now');

  addEventListener('atlas:boot', (e) => {
    const { step, note } = e.detail || {};
    if (step === 'survey') {
      const c = paintSurvey();
      mark('survey', `${c.places} places`);
    } else if (step === 'map') {
      mark('map', note || '');
    } else if (step === 'draw') {
      const c = surveyCounts(A.DATA);
      mark('draw', `${c.sites} · ${c.buildings}`);
    } else if (step === 'open') {
      if (!done.has('sources')) mark('sources', 'still asking', 'slow');
      mark('open', '');
    }
  });

  addEventListener('atlas:data', paintSurvey);

  addEventListener('atlas:feed', () => {
    const w = paintWatch();
    if (!done.has('sources')) mark('sources', w.sources === '–' ? 'none set' : `${w.sources} answering`);
  });

  // the feed can go quiet without an event: re-read it with the clock
  const tick = () => {
    set('cs-clock', clock(new Date()));
    if (done.has('draw')) paintWatch();
  };
  tick();
  setInterval(tick, 1000);

  // Zoomed into a site, the band is named for that site; the map's own name
  // drops to the line under it, and comes back when you leave.
  const brandName = document.querySelector('.cs-brand-name');
  const brandRealm = document.querySelector('.cs-brand-realm');
  const words = document.querySelector('.cs-brand-words');
  const ownName = brandName?.textContent || '';
  const ownRealm = brandRealm?.textContent ?? null;
  let realmEl = brandRealm;
  addEventListener('atlas:premise', (e) => {
    if (!brandName || !words) return;
    const pid = e.detail?.id || e.detail?.stood || '';
    const site = siteOfPremise(pid);
    if (site) {
      brandName.textContent = site.name.toUpperCase();
      if (!realmEl) {
        realmEl = document.createElement('span');
        realmEl.className = 'cs-brand-realm';
        words.append(realmEl);
      }
      realmEl.textContent = ownName;
      realmEl.hidden = false;
    } else {
      brandName.textContent = ownName;
      if (realmEl && ownRealm == null) realmEl.hidden = true;
      else if (realmEl) realmEl.textContent = ownRealm;
    }
  });

  // The status band can fold into the index. Then only the Outset mark is
  // left, on top of the map tools, and it opens the index.
  const root = document.documentElement;
  const stats = $('cs-stats');
  const band = stats?.parentElement;
  const slot = $('cs-drawer-band');
  const fold = $('cs-fold');
  const markBtn = $('cs-mark');
  const drawer = $('index-drawer');
  let store = null;
  try { store = localStorage; } catch { /* private mode: the fold lasts the visit */ }

  // a phone keeps its band of tabs, so the fold only applies with the rail
  const onRail = document.body.classList.contains('chrome-rail');
  let want = false;
  const apply = () => {
    const on = want && onRail;
    root.dataset.band = on ? 'folded' : 'open';
    if (stats && slot && band) (on ? slot : band).appendChild(stats);
    if (fold) {
      fold.setAttribute('aria-pressed', String(on));
      const say = on ? 'Put the status band back across the top' : 'Fold the status band into the index';
      fold.title = say;
      fold.setAttribute('aria-label', say);
    }
  };
  const setFolded = (on) => {
    want = on;
    try { store?.setItem('atlas.band', on ? 'folded' : 'open'); } catch { /* full or blocked */ }
    apply();
  };
  want = store?.getItem('atlas.band') === 'folded';
  apply();

  // the index's tools close it once used; folding keeps it open, since the
  // band's counts are now in it
  fold?.addEventListener('click', () => {
    setFolded(!want);
    A.toggleDrawer?.(true);
  });
  markBtn?.addEventListener('click', () => A.toggleDrawer?.());
  if (drawer && markBtn) {
    new MutationObserver(() => {
      const open = drawer.classList.contains('open');
      markBtn.setAttribute('aria-expanded', String(open));
      markBtn.classList.toggle('active', open);
    }).observe(drawer, { attributes: true, attributeFilter: ['class'] });
  }
}
