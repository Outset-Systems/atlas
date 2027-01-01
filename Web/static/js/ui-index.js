
import { A, $, esc, host, glassAttrs, svcKey, zoneById, FALLBACK_HUE, themeText } from './config.js';
import { say } from './words.js';
import { chronicleItems, buildChronicle, buildAbyss } from './chronicle.js';
import { premiseList, premiseScope } from './premises.js';

const drawer = $('index-drawer');

function zoneHeader(list, hue, html) {
  const head = document.createElement('div');
  head.className = 'idx-zone';
  head.style.setProperty('--zone-hue', hue);
  head.innerHTML = html;
  list.appendChild(head);
}

function buildPremises() {
  const list = $('premises-list');
  list.innerHTML = '';
  const rows = premiseList();
  premisesTab(rows.length > 0);
  if (!rows.length) return;
  const at = premiseScope();
  const row = (id, name, word, depth, search) => {
    const btn = document.createElement('button');
    btn.className = 'idx-item idx-prem';
    btn.dataset.premise = id;
    btn.dataset.search = search.toLowerCase();
    btn.style.setProperty('--pm-depth', String(depth));
    if (id === at) btn.setAttribute('aria-current', 'true');
    btn.innerHTML = `<span class="idx-name">${esc(name)}</span><span class="idx-role">${esc(word)}</span>`;
    list.appendChild(btn);
    return btn;
  };
  row('', 'Every place', '', 0, 'every place every premise');
  for (const p of rows) {
    if (p.key) {
      const head = document.createElement('button');
      head.className = 'idx-item idx-place-head';
      head.dataset.admin = p.key;
      head.dataset.search = `${p.name} ${p.word}`.toLowerCase();
      head.style.setProperty('--pm-depth', String(p.depth));
      head.title = `${p.name}, from above`;
      head.innerHTML = `<span class="idx-name">${esc(p.name)}</span><span class="idx-role">${esc(p.word)}</span>`;
      list.appendChild(head);
      continue;
    }
    const room = p.level === 'room';
    const btn = row(p.id, p.name, room && p.within ? p.within : p.word, p.depth, `${p.name} ${p.word} ${p.kind}`);
    if (room) { btn.dataset.seek = '1'; btn.hidden = true; }
  }
}
function markPremise() {
  const at = premiseScope();
  for (const b of $('premises-list').querySelectorAll('.idx-prem')) {
    if (b.dataset.premise === at) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
}
addEventListener('atlas:premise', markPremise);
addEventListener('atlas:admin-table', () => {
  if (!drawer.classList.contains('open')) { listsStale = true; return; }
  buildPremises();
  applyIndexSearch();
});

function buildIndex() {
  const list = $('index-list');
  list.innerHTML = '';
  buildPremises();
  for (const z of A.DATA.zones) {
    const nodes = A.DATA.nodes.filter(n => n.zone === z.id);
    if (!nodes.length) continue;
    zoneHeader(list, z.hue, `${esc(z.name)} <span class="sub">vlan ${esc(z.vlan)}</span>`);
    for (const n of nodes) {
      const btn = document.createElement('button');
      btn.className = 'idx-item';
      btn.dataset.search = `${n.name} ${n.role} ${z.name} ${n.ip || ''}`.toLowerCase();
      btn.innerHTML = `<span class="idx-dot" style="background:${esc(z.hue)}"></span>` +
        `<span class="idx-name">${esc(n.name)}</span>` +
        `<span class="idx-role">${esc(n.role.split('·')[0].trim())}</span>`;
      btn.addEventListener('click', () => { A.toggleDrawer(false); A.focusNode(n.id); });
      list.appendChild(btn);
    }
  }
}

const PIN_KEY = 'atlas-pins';
const getPins = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || '[]'); } catch { return []; } };
const setPins = (p) => { try { localStorage.setItem(PIN_KEY, JSON.stringify(p)); } catch {   } };
function togglePin(url) {
  const p = getPins(); const i = p.indexOf(url);
  if (i >= 0) p.splice(i, 1); else p.push(url);
  setPins(p); buildServices();
}

function svcRow(list, svc) {
  const { name, url, kuma } = svc;
  const sub = svc.group === 'CHRONICLE' ? say('a watching of the lab')
                                        : `a service of ${svc.group}`;
  const pinned = getPins().includes(url);
  const row = document.createElement('div');
  row.className = 'svc-row-wrap';
  row.dataset.search = `${name} ${url}`.toLowerCase();
  row.innerHTML =
    `<a class="svc-row" href="${esc(url)}" target="_blank" rel="noopener"` +
      `${glassAttrs(name, sub, svc.open_in)}>` +
      `<span class="svc-health"${kuma ? ` data-kuma="${esc(kuma)}"` : ''}></span>` +
      `<span class="svc-name">${esc(name)}</span>` +
      `<span class="svc-host">${esc(host(url))}</span></a>` +
    `<button class="svc-pin${pinned ? ' on' : ''}" title="${pinned ? 'Unpin' : 'Pin to top'}">${pinned ? '★' : '☆'}</button>`;
  row.querySelector('.svc-pin').addEventListener('click', (e) => { e.stopPropagation(); togglePin(url); });
  list.appendChild(row);
}

function allServices() {
  const out = [];
  for (const c of chronicleItems()) {
    out.push({ ghue: 'var(--gilt)', group: 'CHRONICLE', gsub: 'reports',
      name: c.title, url: c.url, open_in: c.open_in });
  }
  for (const n of A.DATA.nodes) {
    if (!n.links?.length) continue;
    const zone = zoneById(n.zone);
    for (const l of n.links) {
      if (!l?.url) continue;
      out.push({ ghue: zone ? zone.hue : FALLBACK_HUE, group: n.name,
        gsub: n.ip !== '—' ? n.ip : '', name: l.label, url: l.url, kuma: svcKey(l, n.id),
        open_in: l.open_in });
    }
  }
  return out;
}

let applyIndexSearch;

function buildServices() {
  const list = $('services-list');
  list.innerHTML = '';
  const svcs = allServices();
  const pins = getPins();

  const pinned = svcs.filter(s => pins.includes(s.url));
  if (pinned.length) {
    zoneHeader(list, 'var(--gilt)', `PINNED <span class="sub">favorites</span>`);
    for (const s of pinned) svcRow(list, s);
  }

  let group = null;
  for (const s of svcs) {
    if (s.group !== group) {
      group = s.group;
      zoneHeader(list, s.ghue, `${esc(s.group)} <span class="sub">${esc(s.gsub || '')}</span>`);
    }
    svcRow(list, s);
  }
  A.paintServiceHealth?.(list);
  applyIndexSearch?.();
}

const LIST_TABS = ['premises', 'hosts', 'services'];
const LAST_TAB_KEY = 'atlas-drawer-tab';
let lastListTab = 'premises';
let shownTab = 'premises';
try {
  const saved = localStorage.getItem(LAST_TAB_KEY);
  if (LIST_TABS.includes(saved)) lastListTab = saved;
} catch {   }

const ROLLUP_MS = 2500;
const OVERVIEW_ROLLUP_MS = 1000;
const rollupWait = () => (document.body.classList.contains('overview-up') ? OVERVIEW_ROLLUP_MS : ROLLUP_MS);
export const mouse = (e) => e.pointerType === 'mouse';
const working = (panel) => {
  const el = document.activeElement;
  if (el && el.id === 'idx-search' && panel.id === 'index-drawer') return true;
  return !!el && panel.contains(el) && (el.matches('input, textarea, select') || el.matches(':focus-visible'));
};
function idleRollup(panel, parts, { isUp, rollUp, wait = rollupWait }) {
  let timer = null;
  let fade = null;
  let inside = false;
  let byTouch = false;
  addEventListener('pointerdown', (e) => { byTouch = e.pointerType !== 'mouse'; }, true);
  const wake = () => {
    clearTimeout(timer); clearTimeout(fade); timer = null;
    panel.classList.remove('idle');
  };
  const later = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (inside || !isUp()) return;
      if (working(panel)) return;
      panel.classList.remove('idle');
      rollUp();
    }, ms);
  };
  let fresh = false;
  const leave = () => {
    inside = false;
    if (!isUp()) return;
    clearTimeout(fade);
    if (!fresh) fade = setTimeout(() => { if (!inside && isUp()) panel.classList.add('idle'); }, Math.min(160, wait() / 4));
    later(wait());
  };
  for (const el of parts) {
    el.addEventListener('pointerenter', (e) => { if (mouse(e)) { inside = true; if (el === panel) fresh = false; wake(); } });
    el.addEventListener('pointerleave', (e) => { if (mouse(e)) leave(); });
  }
  panel.addEventListener('focusin', () => { if (working(panel)) wake(); });
  panel.addEventListener('focusout', (e) => {
    if (panel.contains(e.relatedTarget) || inside || byTouch || !isUp()) return;
    if (panel.classList.contains('idle') || timer) { panel.classList.add('idle'); later(wait()); }
  });
  const rest = () => { if (!inside && !byTouch && isUp()) leave(); };
  const opened = () => { fresh = true; wake(); if (!inside && !byTouch) later(ROLLUP_MS); };
  return { wake, leave, rest, opened };
}

let drawerIdle = null;
A.toggleDrawer = function toggleDrawer(open) {
  const willOpen = open ?? !drawer.classList.contains('open');
  if (willOpen && listsStale) buildLists();
  if (!willOpen) drawerIdle?.wake();
  else if (!drawer.classList.contains('open')) drawerIdle?.opened();
  drawer.classList.toggle('open', willOpen);
  drawer.setAttribute('aria-hidden', String(!willOpen));
  document.body.classList.toggle('drawer-open', willOpen);
};

$('btn-menu').addEventListener('click', () => A.toggleDrawer());
drawerIdle = idleRollup(drawer, [drawer, $('btn-menu'), $('idx-search-wrap')].filter(Boolean), {
  isUp: () => drawer.classList.contains('open'),
  rollUp: () => A.toggleDrawer(false),
});

const DRAWER_SECTIONS = { premises: 'premises-list', hosts: 'index-list', services: 'services-list' };
const tabButton = (name) => document.querySelector(`.dtab[data-tab="${name}"]`);
function selectDrawerTab(name, { remember = true } = {}) {
  shownTab = name;
  if (remember && LIST_TABS.includes(name)) {
    lastListTab = name;
    try { localStorage.setItem(LAST_TAB_KEY, name); } catch {   }
  }
  document.querySelectorAll('.dtab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  for (const [key, id] of Object.entries(DRAWER_SECTIONS)) {
    const el = $(id);
    if (el) el.hidden = key !== name;
  }
  updateSeekRow();
}

function premisesTab(any) {
  const tab = tabButton('premises');
  if (!tab) return;
  tab.hidden = !any;
  if (!any && shownTab === 'premises') selectDrawerTab('hosts', { remember: false });
  else if (any && lastListTab === 'premises' && shownTab !== 'premises') selectDrawerTab('premises', { remember: false });
}

document.querySelectorAll('.dtab').forEach(tab => {
  tab.addEventListener('click', () => selectDrawerTab(tab.dataset.tab));
});

function filterList(listEl, q) {
  let header = null, headerMatch = false, shown = 0, hits = 0;
  const flush = () => { if (header) header.hidden = shown === 0 && !headerMatch; };
  for (const el of listEl.children) {
    if (el.classList.contains('idx-zone')) {
      flush();
      header = el; shown = 0;
      headerMatch = Boolean(q) && el.textContent.toLowerCase().includes(q);
      continue;
    }
    const hay = el.dataset.search || el.textContent.toLowerCase();
    const match = el.dataset.seek ? Boolean(q) && hay.includes(q) : !q || headerMatch || hay.includes(q);
    el.hidden = !match;
    if (match) { shown++; if (q) hits++; }
  }
  flush();
  return hits;
}

const idxSearch = $('idx-search'), idxClear = $('idx-search-clear');
applyIndexSearch = function () {
  const q = idxSearch.value.trim().toLowerCase();
  idxClear.hidden = !q;
  const hits = {};
  for (const [key, id] of Object.entries(DRAWER_SECTIONS)) hits[key] = filterList($(id), q);
  for (const key of LIST_TABS) {
    const badge = tabButton(key)?.querySelector('.dtab-hits');
    if (!badge) continue;
    badge.hidden = !q;
    badge.textContent = q ? String(hits[key]) : '';
  }
  const open = (key) => !tabButton(key)?.hidden;
  if (q && !hits[shownTab]) {
    const other = LIST_TABS.find((key) => hits[key] && open(key));
    if (other) selectDrawerTab(other, { remember: false });
  } else if (!q && shownTab !== lastListTab && open(lastListTab)) {
    selectDrawerTab(lastListTab, { remember: false });
  }
  updateSeekRow();
};

const SEARXNG_KEY = 'atlas-searxng';
export const searxngOn = () => { try { return localStorage.getItem(SEARXNG_KEY) === '1'; } catch { return false; } };
export const setSearXNGOn = (on) => { try { localStorage.setItem(SEARXNG_KEY, on ? '1' : '0'); } catch {   } };
export function searxngService() {
  for (const n of A.DATA?.nodes || []) {
    for (const l of n.links || []) {
      if (l.url && (l.container === 'searxng' || /searxng/i.test(l.label || ''))) return l;
    }
  }
  return null;
}
export function updateSeekRow() {
  const row = $('idx-seek');
  if (!row) return;
  const q = idxSearch.value.trim();
  row.hidden = !(searxngOn() && q && searxngService());
}
$('idx-seek')?.addEventListener('click', () => {
  const svc = searxngService();
  const q = idxSearch.value.trim();
  if (!svc || !q) return;
  window.open(svc.url.replace(/\/+$/, '') + '/search?q=' + encodeURIComponent(q),
    '_blank', 'noopener');
});
idxSearch.addEventListener('input', applyIndexSearch);
const searchOutside = () => !drawer.contains(idxSearch);
const openForSearch = () => { if (searchOutside() && !drawer.classList.contains('open')) A.toggleDrawer(true); };
idxSearch.addEventListener('focus', openForSearch);
idxSearch.addEventListener('input', openForSearch);
idxSearch.addEventListener('blur', () => { if (searchOutside()) drawerIdle?.rest(); });
idxSearch.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); if (idxSearch.value) { idxSearch.value = ''; applyIndexSearch(); } else idxSearch.blur(); }
});
idxClear.addEventListener('click', () => { idxSearch.value = ''; applyIndexSearch(); idxSearch.focus(); });
if (lastListTab !== 'premises') selectDrawerTab(lastListTab, { remember: false });

function nameRegionHeads() {
  const sky = A.DATA.zones?.find(z => z.id === 'upper');
  if (sky) {
    $('chronicle').querySelector('.chron-head').textContent = `THE ${sky.name.toUpperCase()}`;
    $('chronicle').querySelector('.chron-sub').textContent =
      `vlan ${sky.vlan} · ${say('over the map')}`;
  }
  const depths = A.DATA.zones?.find(z => z.id === 'lower');
  if (depths) {
    const name = /^(the )?depths$/i.test(depths.name.trim()) ? themeText('depths', depths.name) : depths.name;
    $('abyss').querySelector('.abyss-head').textContent = name.toUpperCase();
  }
}

let listsStale = false;
function buildLists() {
  listsStale = false;
  buildIndex();
  buildServices();
}

A.buildUI = function buildUI() {
  if (drawer.classList.contains('open')) buildLists();
  else listsStale = true;
  buildChronicle();
  buildAbyss();
  nameRegionHeads();
};
