
import { A, CFG, $, esc, canAdminWrite, ago, onWorld } from './config.js';
import { movedCount } from './places.js';
import { describe, zoomKey } from './keys-model.js';
import { bandFollows } from './rail-model.js';
import { makeScene } from './scene.js';
import { goAdminStop } from './premises.js';
import { openRenewals, closeRenewals } from './renewals.js';
import { openThreats, closeThreats } from './threats.js';
import { litCount } from './tripwire-model.js';
import { mouse, searxngOn, setSearXNGOn, searxngService, updateSeekRow } from './ui-index.js';

const toast = $('toast');

let toastTimer = 0;
A.showToast = function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), CFG.TOAST_MS);
};

$('premises-list').addEventListener('click', (e) => {
  const head = e.target.closest('.idx-place-head');
  const b = head || e.target.closest('.idx-prem');
  if (!b) return;
  A.toggleDrawer(false);
  if (A.VIEW !== 'map' || A.sceneOpen) { closeAllScenes(); setSceneActive('atlas'); if (A.VIEW !== 'map') A.setView('map', { remember: true }); }
  if (head) { goAdminStop(head.dataset.admin); return; }
  dispatchEvent(new CustomEvent('atlas:premise-pick', { detail: { id: b.dataset.premise } }));
});


let makingWay = false;
function setSceneActive(name) {
  document.querySelectorAll('[data-scene]').forEach(b => b.classList.toggle('active', b.dataset.scene === name));
  if (bandFollows(name, makingWay)) document.querySelector(`.scene[data-scene="${name}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.body.classList.toggle('scene-open', name !== 'atlas');
  A.sceneOpen = name !== 'atlas';
}
A.setSceneActive = setSceneActive;

function closeAllScenes() {
  A.closeReliquary?.(); A.closeTribute?.(); A.closeLedger?.(); A.closePath?.();
  A.closeCalendar?.(); A.closeSeals?.(); A.closeStones?.(); A.closeAnnals?.();
  closeRenewals(); closeThreats(); A.closeAccounts?.(); A.closeTrust?.(); A.closeSettings?.();
  if (A.sceneOpen) setSceneActive('atlas');
}
A.closeAllScenes = closeAllScenes;

if (canAdminWrite()) $('scene-accounts')?.removeAttribute('hidden');
if (canAdminWrite()) $('scene-renewals')?.removeAttribute('hidden');
if (canAdminWrite() || CFG.DEMO_THREATS) $('scene-threats')?.removeAttribute('hidden');
if (canAdminWrite() || CFG.DEMO_TRUST) $('scene-trust')?.removeAttribute('hidden');

if (document.body.dataset.demo === '1' && !canAdminWrite() && CFG.DEMO_MAPS?.length) {
  const invite = document.createElement('div');
  invite.id = 'first-survey';
  invite.className = 'fs-demo fs-maps';
  const others = CFG.DEMO_MAPS.map((m) => `<a class="fs-map" href="${esc(m.href)}">${esc(m.name)}</a>`).join(' · ');
  invite.innerHTML = '<span class="fs-head">YOU ARE LOOKING AT THE DEMO</span>' +
    (CFG.DEMO_MAP ? `<span class="fs-sub">this map is ${esc(CFG.DEMO_MAP)}</span>` : '') +
    `<span class="fs-sub fs-others">see also ${others}</span>` +
    (CFG.DEMO_LINK
      ? `<a class="fs-sub fs-map fs-out" href="${esc(CFG.DEMO_LINK)}" target="_blank" rel="noopener">get Atlas for your own lab ›</a>`
      : '');
  document.body.append(invite);
} else if (document.body.dataset.demo === '1' && !canAdminWrite() && CFG.DEMO_LINK) {
  const invite = document.createElement('a');
  invite.id = 'first-survey';
  invite.className = 'fs-demo fs-link';
  invite.href = CFG.DEMO_LINK;
  invite.target = '_blank';
  invite.rel = 'noopener';
  invite.innerHTML = '<span class="fs-head">YOU ARE LOOKING AT THE DEMO</span>' +
    '<span class="fs-sub">get Atlas for your own lab ›</span>';
  document.body.append(invite);
}

document.querySelectorAll('[data-scene]').forEach(btn => {
  btn.addEventListener('click', (ev) => {
    const scenes = { rack: A.openReliquary, tribute: A.openTribute, ledger: A.openLedger,
                     path: A.openPath, calendar: A.openCalendar,
                     seals: A.openSeals, stones: A.openStones, annals: A.openAnnals,
                     renewals: openRenewals, threats: openThreats, accounts: A.openAccounts, trust: A.openTrust,
                     settings: A.openSettings };
    const deselect = btn.classList.contains('active');
    if (btn.dataset.scene === 'atlas') {
      const onMark = Boolean(ev?.target?.closest?.('.cs-brand-mark'));
      const toTop = onMark || ev?.detail === 'top';
      const thenOverview = () => { if (onMark && !A.PHONE) A.setView('overview', { remember: true }); };
      if (onMark && !A.PHONE && A.VIEW === 'overview' && !A.sceneOpen) {
        closeViewMenu(false);
        A.setView('map', { remember: true });
        setSceneActive('atlas');
        return;
      }
      if (A.sceneOpen && !toTop) {
        closeAllScenes();
        setSceneActive('atlas');
        closeViewMenu(false);
        return;
      }
      closeAllScenes();
      setSceneActive('atlas');
      A.closeCard?.();
      closeViewMenu(false);
      mapEditor(false);
      if (A.PHONE) { A.deckTop?.(); return; }
      if (A.VIEW !== 'map') A.setView('map', { remember: true });
      if (!dispatchEvent(new CustomEvent('atlas:top', { cancelable: true }))) { thenOverview(); return; }
      if (A.inRegion?.()) { A.leaveToMap(); thenOverview(); return; }
      A.home(true);
      thenOverview();
      return;
    }
    if (deselect && btn.dataset.place) {
      dispatchEvent(new CustomEvent('atlas:scene-place', { detail: { scene: btn.dataset.scene, place: '' } }));
      return;
    }
    makingWay = !deselect; try { closeAllScenes(); } finally { makingWay = false; }
    if (deselect) { setSceneActive('atlas'); return; }
    mapEditor(false);
    setSceneActive(btn.dataset.scene);
    scenes[btn.dataset.scene]?.();
  });
});

const zoomBtn = (dir) => {
  if (onWorld()) dispatchEvent(new CustomEvent('atlas:world-zoom', { detail: { dir } }));
  else A.zoomAt(innerWidth / 2, innerHeight / 2, dir > 0 ? CFG.ZOOM_BTN : 1 / CFG.ZOOM_BTN);
};
$('btn-zoom-in').addEventListener('click', () => zoomBtn(1));
$('btn-zoom-out').addEventListener('click', () => zoomBtn(-1));
const underWorld = () => document.body.classList.contains('world-under');
$('btn-fit')?.addEventListener('click', () => {
  if (!onWorld() && !underWorld()) return;
  if (dispatchEvent(new CustomEvent('atlas:top', { cancelable: true })) && A.inRegion?.()) A.leaveToMap();
});
$('btn-search')?.addEventListener('click', (e) => { e.stopPropagation(); A.openPalette?.(); });

let tripwiresAt = 0;
function paintMarks() {
  const feed = A.signalsFeed || {};
  if (canAdminWrite() && Date.now() - tripwiresAt > 60000) {
    tripwiresAt = Date.now();
    A.loadTripwires?.().then((ov) => { if (ov) paintMarks(); });
  }
  const tripped = litCount(A.tripwires, feed.stones);
  const down = Object.values(feed.nodes || {}).filter((n) => n && n.state === 'down').length;
  const mark = (scene, n, words) => {
    const b = document.querySelector(`.scene[data-scene="${scene}"]`);
    if (!b) return;
    if (!('rest' in b.dataset) && !b.dataset.mark) b.dataset.rest = b.title || '';
    if (n) { b.dataset.mark = String(n); b.title = words; }
    else { delete b.dataset.mark; if (b.dataset.rest) b.title = b.dataset.rest; else b.removeAttribute('title'); }
  };
  mark('stones', tripped, `${tripped} tripped`);
  mark('atlas', down, `${down} ${down === 1 ? 'host is' : 'hosts are'} down. Back to the whole map`);
}
addEventListener('atlas:feed', paintMarks);
addEventListener('atlas:tripwires', paintMarks);

addEventListener('keydown', (e) => {
  const action = zoomKey(describe(e), { scene: !!A.sceneOpen, deck: document.body.classList.contains('deck') });
  if (!action) return;
  const btn = $(action === 'zoom-in' ? 'btn-zoom-in' : 'btn-zoom-out');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  zoomBtn(action === 'zoom-in' ? 1 : -1);
});
$('btn-net').addEventListener('click', () => {
  if (onWorld()) dispatchEvent(new CustomEvent('atlas:world-net')); else A.toggleNet();
});
$('btn-rotate')?.addEventListener('click', () => dispatchEvent(new CustomEvent('atlas:world-rotate')));

const reveals = new Set();
function hoverReveal(anchor, cluster, { delay = 220, onChange = () => {}, refuse = () => false, shut = () => {} } = {}) {
  if (!anchor || !cluster) return { close() {} };
  let timer = null;
  let over = false;
  const atOnce = (change) => {
    cluster.style.transition = 'none';
    change();
    void cluster.offsetWidth;
    cluster.style.transition = '';
  };
  const cut = () => {
    clearTimeout(timer);
    if (!cluster.classList.contains('peek') && !cluster.classList.contains('open')) return false;
    atOnce(() => { cluster.classList.remove('peek'); shut(); onChange(); });
    return true;
  };
  reveals.add(cut);
  const keyed = () => {
    const el = document.activeElement;
    return !!el && (anchor.contains(el) || cluster.contains(el)) && el.matches(':focus-visible');
  };
  const peek = (on, how) => {
    clearTimeout(timer);
    if (on) {
      if (refuse(how)) return;
      let took = false;
      for (const other of reveals) if (other !== cut && other()) took = true;
      const show = () => { cluster.classList.add('peek'); onChange(); };
      if (took) atOnce(show); else show();
      return;
    }
    timer = setTimeout(() => {
      if (how === 'pointer' ? keyed() : over) return;
      cluster.classList.remove('peek');
      if (how === 'pointer') shut();
      onChange();
    }, delay);
  };
  [anchor, cluster].forEach(el => {
    el.addEventListener('pointerenter', (e) => { if (mouse(e)) { over = true; peek(true, 'pointer'); } });
    el.addEventListener('pointerleave', (e) => { if (mouse(e)) { over = false; peek(false, 'pointer'); } });
    el.addEventListener('focusin', (e) => {
      if (e.target.matches?.(':focus-visible')) peek(true, 'focus');
    });
    el.addEventListener('focusout', (e) => {
      if (anchor.contains(e.relatedTarget) || cluster.contains(e.relatedTarget)) return;
      peek(false, 'focus');
    });
  });
  return { close() { clearTimeout(timer); cluster.classList.remove('peek'); onChange(); } };
}

function mapEditor(open) {
  dispatchEvent(new CustomEvent('atlas:map-editor', { detail: { open } }));
}

const viewMenu = $('view-menu');
const viewMore = $('view-more');
const sceneHome = $('scene-home');
const viewItems = () => [...viewMenu.querySelectorAll('[role="menuitem"]')].filter((b) => !b.hidden && b.getClientRects().length);
const inViewChrome = (el) => !!el && (viewMenu.contains(el) || sceneHome.contains(el));
let viewHush = false;

function paintViewMenu() {
  const shown = viewMenu.classList.contains('peek') || viewMenu.classList.contains('open');
  viewMore.setAttribute('aria-expanded', String(shown));
  if (!shown) return;
  const r = (sceneHome.closest('.zoom-stack') && sceneHome.querySelector('[data-scene="atlas"]') || sceneHome).getBoundingClientRect();
  viewMenu.style.setProperty('--view-menu-x', `${Math.max(8, Math.round(r.left))}px`);
  viewMenu.style.setProperty('--view-menu-y', `${Math.max(8, Math.round(r.top))}px`);
  viewMenu.style.left = viewMenu.style.right = '';
  if (sceneHome.closest('#premise-bar')) {
    const w = viewMenu.offsetWidth || 240;
    viewMenu.style.left = `${Math.max(8, Math.min(Math.round(r.left), innerWidth - w - 8))}px`;
    viewMenu.style.right = 'auto';
    viewMenu.style.setProperty('--view-menu-y', `${Math.round(r.bottom + 8)}px`);
  } else if (sceneHome.closest('.zoom-stack')) {
    const leftHalf = r.left + r.width / 2 < innerWidth / 2;
    viewMenu.style.left = leftHalf ? `${Math.round(r.right + 10)}px` : 'auto';
    viewMenu.style.right = leftHalf ? 'auto' : `${Math.round(innerWidth - r.left + 10)}px`;
  } else if (sceneHome.closest('.cs-band') || (document.documentElement.dataset.shell === 'rails' && sceneHome.closest('#band-labels')
             && document.documentElement.dataset.band !== 'folded')) {
    viewMenu.style.left = `${Math.max(8, Math.round(r.left))}px`;
    viewMenu.style.right = 'auto';
    viewMenu.style.setProperty('--view-menu-y', `${Math.round(r.bottom + 8)}px`);
  }
  viewMenu.dataset.railName = sceneHome.querySelector('.scene-name')?.textContent.trim() || '';
}
const viewReveal = hoverReveal(sceneHome, viewMenu, {
  onChange: paintViewMenu,
  refuse: (how) => A.PHONE || (how === 'focus' && viewHush),
  shut: () => viewMenu.classList.remove('open'),
});
function openViewMenu(focusFirst) {
  viewHush = false;
  viewMenu.classList.add('open');
  paintViewMenu();
  if (focusFirst) viewItems()[0]?.focus();
}
function closeViewMenu(focusOpener) {
  if (focusOpener) viewHush = true;
  viewMenu.classList.remove('open');
  viewReveal.close();
  if (focusOpener) (viewMore.getClientRects().length ? viewMore : sceneHome?.querySelector('[data-scene="atlas"]'))?.focus();
}

viewMenu.addEventListener('click', (e) => {
  if (e.target !== viewMenu || !viewMenu.dataset.railName) return;
  const first = viewItems()[0];
  if (first && e.clientY >= first.getBoundingClientRect().top) return;
  const atlas = document.querySelector('.cs-brand[data-scene="atlas"]') || sceneHome?.querySelector('[data-scene="atlas"]');
  atlas?.dispatchEvent(new CustomEvent('click', { detail: 'top' }));
});
viewMore.addEventListener('click', (e) => {
  e.stopPropagation();
  if (viewMenu.classList.contains('open')) closeViewMenu(e.detail === 0);
  else openViewMenu(true);
});
viewMore.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown') return;
  e.preventDefault(); e.stopPropagation();
  openViewMenu(true);
});
sceneHome?.querySelector('[data-scene="atlas"]')?.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' || A.PHONE) return;
  e.preventDefault(); e.stopPropagation();
  openViewMenu(true);
});
viewMenu.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') return;
  e.stopPropagation();
  const items = viewItems();
  const at = items.indexOf(document.activeElement);
  const go = (i) => { e.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
  if (e.key === 'ArrowDown') go(at + 1);
  else if (e.key === 'ArrowUp') go(at < 0 ? items.length - 1 : at - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(items.length - 1);
  else if (e.key === 'Escape') { e.preventDefault(); closeViewMenu(true); }
});
viewMenu.addEventListener('click', (e) => {
  if (e.target.closest('[data-act="records"]')) {
    e.stopPropagation();
    closeViewMenu(false);
    if (viewMenu.contains(document.activeElement)) document.activeElement.blur();
    dispatchEvent(new CustomEvent('atlas:records'));
    return;
  }
  const item = e.target.closest('[data-view]');
  if (!item || item === viewMenu || !viewMenu.contains(item)) return;
  e.stopPropagation();
  const keyboard = e.detail === 0;
  const wasAway = A.VIEW !== 'map';
  closeAllScenes();
  setSceneActive('atlas');
  A.setView(item.dataset.view, { remember: true });
  if (item.dataset.view === 'map' && wasAway) A.home?.(true);
  closeViewMenu(keyboard);
  if (!keyboard && viewMenu.contains(document.activeElement)) document.activeElement.blur();
  if (item.dataset.view === 'map') mapEditor(wasAway ? true : undefined);
});
[viewMenu, sceneHome].forEach((el) => el.addEventListener('focusout', (e) => {
  if (inViewChrome(e.relatedTarget)) return;
  viewHush = false;
  if (viewMenu.classList.contains('open')) { viewMenu.classList.remove('open'); paintViewMenu(); }
}));
document.addEventListener('pointerdown', (e) => {
  if (!viewMenu.classList.contains('open') || inViewChrome(e.target)) return;
  closeViewMenu(false);
});

const labels = $('band-labels');
function paintBandArrows() {
  const room = labels.scrollWidth - labels.clientWidth;
  $('scenes-list').classList.toggle('over', room > 1);
  $('band-prev').disabled = labels.scrollLeft <= 1;
  $('band-next').disabled = labels.scrollLeft >= room - 1;
}
const slideBand = (by) => labels.scrollBy({ left: by, behavior: 'smooth' });
$('band-prev').addEventListener('click', () => slideBand(-240));
$('band-next').addEventListener('click', () => slideBand(240));
labels.addEventListener('scroll', paintBandArrows, { passive: true });
labels.addEventListener('wheel', (e) => {
  if (document.body.classList.contains('chrome-rail')) return;
  if (!e.deltaY || labels.scrollWidth <= labels.clientWidth) return;
  e.preventDefault();
  labels.scrollLeft += e.deltaY;
}, { passive: false });
new ResizeObserver(paintBandArrows).observe(labels);

const settingsScene = makeScene({
  id: 'settings', closeId: 'set-close',
  build: () => {
    A.renderSettingsSections();
    renderSources();
    paintSettingsWho();
    clearInterval(sourcesTimer);
    sourcesTimer = setInterval(renderSources, 5000);
    dispatchEvent(new CustomEvent('atlas:settings', { detail: { open: true } }));
  },
  onClose: () => {
    clearInterval(sourcesTimer);
    searchSettings('');
    dispatchEvent(new CustomEvent('atlas:settings', { detail: { open: false } }));
  },
});
A.openSettings = settingsScene.open;
A.closeSettings = settingsScene.close;
settingsScene.mount();


function renderSources() {
  const el = $('sp-sources');
  if (!el) return;
  const src = A.signalsSources;
  const sec = el.closest('.sp-sec');
  if (!src) {
    el.innerHTML = '<span class="sp-src sp-src-silent">no feed: nothing is reporting</span>';
    setRowState(sec, 'nothing reporting', '');
    return;
  }
  const names = Object.keys(src);
  if (!names.length) {
    el.innerHTML = '<span class="sp-src sp-src-silent">no sources configured</span>';
    setRowState(sec, 'none configured', '');
    return;
  }
  const ok = names.filter((n) => src[n] === 'ok').length;
  setRowState(sec, `${ok} of ${names.length} reporting`, ok === names.length ? 'up' : 'warn');
  const age = A.signalsAt ? ago(Date.now() - A.signalsAt) : '';
  el.innerHTML =
    names.map((n) => `<span class="sp-src sp-src-${src[n] === 'ok' ? 'ok' : 'silent'}">${esc(n)}</span>`).join('') +
    (age ? `<span class="sp-src-age">read ${age}</span>` : '');
}

var sourcesTimer = 0;

const FOLD_KEY = 'atlas-sp-folds';
const getFolds = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); } catch { return {}; } };
const FOLD_DEFAULT_OPEN = new Set(['account', 'table', 'ground', 'pictures']);
const FOLD_PANELS = ['settings-panel', 'map-editor-body'];
if (A.PHONE) {
  const words = document.querySelector('#map-editor-body .sp-sec[data-sec="words"]');
  const you = document.querySelector('#settings-panel [data-group="you"]');
  if (words && you) you.append(words);
}
function applyFolds() {
  const folds = getFolds();
  const openIn = new Set();
  for (const sec of document.querySelectorAll(':is(#settings-panel, #map-editor-body) .sp-sec')) {
    if (sec.classList.contains('sp-fixed')) continue;
    if (sec.dataset.fold === 'auto') continue;
    const key = sec.dataset.sec;
    let closed = Object.hasOwn(folds, key)
      ? Boolean(folds[key])
      : !FOLD_DEFAULT_OPEN.has(key);
    if (!closed && sec.closest('#settings-panel') && !sec.hidden) {
      if (openIn.has(sec.parentElement)) closed = true;
      else openIn.add(sec.parentElement);
    }
    sec.classList.toggle('closed', closed);
  }
  syncSettingsDrawer();
}
for (const id of FOLD_PANELS) $(id)?.addEventListener('click', (e) => {
  const head = e.target.closest('.sp-sub');
  const sec = head?.closest('.sp-sec');
  if (!sec || !sec.dataset.sec || sec.classList.contains('sp-fixed')) return;
  const closed = sec.classList.toggle('closed');
  if (sec.dataset.fold === 'auto') return;
  if (!closed && sec._load) { const f = sec._load; sec._load = null; f(); }
  const folds = getFolds();
  folds[sec.dataset.sec] = closed;
  if (!closed && sec.closest('#settings-panel')) {
    for (const other of sec.parentElement.querySelectorAll(':scope > .sp-sec')) {
      if (other === sec || !other.dataset.sec || other.classList.contains('sp-fixed') || other.dataset.fold === 'auto') continue;
      other.classList.add('closed');
      folds[other.dataset.sec] = true;
    }
  }
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(folds)); } catch {   }
});
A.applySettingsFolds = applyFolds;

const SET_TAB_KEY = 'atlas-sp-tab';
const setPanel = $('settings-panel');
const setTabs = $('set-tabs');
const setGroups = () => [...(setPanel?.querySelectorAll(':scope > .sp-group') || [])];
const groupHolds = (g) => [...g.querySelectorAll(':scope > .sp-sec')].some((s) => !s.hidden);
let setTab = '';
try { setTab = localStorage.getItem(SET_TAB_KEY) || ''; } catch {   }

function pickSettingsTab(name, keep) {
  setTab = name;
  if (keep) { try { localStorage.setItem(SET_TAB_KEY, name); } catch {   } }
  syncSettingsDrawer();
}

function syncSettingsDrawer() {
  if (!setPanel || !setTabs) return;
  const live = setGroups().filter(groupHolds).map((g) => g.dataset.group);
  const on = live.includes(setTab) ? setTab : live[0] || '';
  for (const g of setGroups()) g.classList.toggle('tab-on', g.dataset.group === on);
  for (const t of setTabs.querySelectorAll('.set-tab')) {
    const mine = t.dataset.tab === on;
    t.classList.toggle('gone', !live.includes(t.dataset.tab));
    t.classList.toggle('active', mine);
    t.setAttribute('aria-selected', mine ? 'true' : 'false');
  }
  setTabs.classList.toggle('lone', live.length < 2);
  paintRowStates();
}

function setRowState(sec, text, dot) {
  if (!sec) return;
  if (text) sec.dataset.state = text; else delete sec.dataset.state;
  if (dot) sec.dataset.dot = dot; else delete sec.dataset.dot;
  paintRowStates();
}
A.setSettingsRowState = (id, text, dot) => setRowState($(id), text, dot);

function paintRowStates() {
  for (const sec of setPanel?.querySelectorAll('.sp-sec') || []) {
    const head = sec.querySelector(':scope > .sp-sub');
    if (!head) continue;
    const plain = head.querySelector(':scope > .sp-sub-plain');
    if (plain && /^·\s/.test(plain.textContent)) plain.textContent = plain.textContent.replace(/^·\s+/, '');
    let state = head.querySelector(':scope > .sp-state');
    const text = sec.dataset.state || '';
    head.classList.toggle('has-state', Boolean(text));
    if (!text) { state?.remove(); continue; }
    if (!state) { state = document.createElement('span'); state.className = 'sp-state'; head.append(state); }
    if (state.textContent !== text) state.textContent = text;
  }
}

function paintBrowserRows() {
  const pick = setPanel?.querySelector('input[name="sp-scheme"]:checked');
  setRowState(setPanel?.querySelector('[data-sec="colours"]'), pick?.parentElement.textContent.trim() || '', '');
  const seek = $('sp-searxng');
  setRowState(setPanel?.querySelector('[data-sec="seeking"]'), seek ? (seek.checked ? 'on' : 'off') : '', '');
}

function paintSettingsWho() {
  const el = $('set-who');
  const a = CFG.AUTH || {};
  if (el) el.textContent = a.user && a.mode && a.mode !== 'standalone' ? `${a.user}${a.admin ? ' · admin' : ''}` : '';
  paintBrowserRows();
}

function searchSettings(words) {
  const box = $('set-search');
  if (!setPanel || !box) return;
  if (box.value !== words) box.value = words;
  const q = words.trim().toLowerCase();
  let hits = 0;
  for (const sec of setPanel.querySelectorAll('.sp-sec')) {
    const hit = !q || sec.textContent.toLowerCase().includes(q);
    sec.classList.toggle('no-hit', !hit);
    if (hit && !sec.hidden) hits += 1;
  }
  setPanel.classList.toggle('searching', Boolean(q));
  setTabs?.classList.toggle('searching', Boolean(q));
  $('set-search-clear').hidden = !q;
  $('set-none').hidden = !q || hits > 0;
}

setTabs?.addEventListener('click', (e) => {
  const tab = e.target.closest('.set-tab');
  if (!tab) return;
  searchSettings('');
  pickSettingsTab(tab.dataset.tab, true);
});
$('set-search')?.addEventListener('input', (e) => searchSettings(e.target.value));
$('set-search-clear')?.addEventListener('click', () => { searchSettings(''); $('set-search')?.focus(); });
setPanel?.addEventListener('change', () => setTimeout(paintBrowserRows, 0));

applyFolds();

const spSearXNG = $('sp-searxng');
if (spSearXNG) {
  spSearXNG.checked = searxngOn();
  spSearXNG.addEventListener('change', (e) => {
    setSearXNGOn(e.target.checked);
    updateSeekRow();
    if (e.target.checked && !searxngService()) {
      A.showToast('No SearXNG is charted on this map — the row will appear once one is.');
    }
  });
}

$('sp-editmode').addEventListener('change', (e) => {
  A.setEditMode(e.target.checked);
  $('sp-edit-hint').hidden = !e.target.checked;
  if (e.target.checked && !A.netOn()) A.showToast('Move the dots — drag any host to reposition it.');
});
$('sp-save').addEventListener('click', async (e) => {
  e.stopPropagation();
  try {
    const res = await A.savePositions();
    const what = `${res.saved} ${res.saved === 1 ? 'spot' : 'spots'}`;
    A.showToast(!res.saved ? 'No hosts have been moved yet.'
      : res.style ? `Saved ${what} to ${res.style}. Everyone who views this map style sees them there.`
      : `Saved ${res.saved} ${res.saved === 1 ? 'host' : 'hosts'} to the map — permanent for everyone.`);
  } catch (err) {
    A.showToast(`Could not save: ${err.message || err}`);
  }
});
$('sp-copy').addEventListener('click', (e) => {
  e.stopPropagation();
  const n = A.copyPositions();
  A.showToast(n ? `${n} moved ${n === 1 ? 'host' : 'hosts'} copied to clipboard.`
                : 'No hosts have been moved yet.');
});
let resetArmed = 0;
const disarmReset = () => {
  clearTimeout(resetArmed);
  resetArmed = 0;
  const b = $('sp-reset');
  b.classList.remove('armed');
  b.textContent = 'Reset';
  b.title = '';
};
$('sp-reset').addEventListener('click', (e) => {
  e.stopPropagation();
  const n = movedCount();
  if (!n) { A.showToast('No hosts have been moved yet.'); return; }
  if (!resetArmed) {
    const b = $('sp-reset');
    b.classList.add('armed');
    b.textContent = `Discard ${n}?`;
    b.title = `Press again to throw away ${n} unsaved ${n === 1 ? 'move' : 'moves'}. This cannot be undone.`;
    resetArmed = setTimeout(disarmReset, 5000);
    return;
  }
  disarmReset();
  A.resetPositions();
});
const MOVED_HEAD = $('sp-moved-head')?.textContent || '';
function paintMoved() {
  const n = movedCount();
  const line = $('sp-moved');
  const head = $('sp-moved-head');
  if (line) {
    line.hidden = !n;
    line.textContent = n ? `${n} ${n === 1 ? 'move' : 'moves'} not saved yet.` : '';
  }
  if (head) head.textContent = n ? `· ${n} not saved` : MOVED_HEAD;
  if (resetArmed) disarmReset();
}
addEventListener('atlas:moves', paintMoved);
addEventListener('atlas:map-editor-state', paintMoved);
paintMoved();
