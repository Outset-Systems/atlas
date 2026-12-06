// The rails shell (ATLAS_THEME=rails): a boot screen that names each
// loading step, and a status band across the top. Does nothing in the
// classic shell.
import { A, $ } from './config.js';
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
  // the rail shows scenes as icons: their words become the tooltip and the name
  for (const b of document.querySelectorAll('#band-labels .scene')) {
    const word = b.textContent.trim();
    if (!word) continue;
    if (!b.title) b.title = word.charAt(0) + word.slice(1).toLowerCase();
    if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', b.title);
  }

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
}
