
import { A, $ } from './config.js';
import { setPick } from './scheme.js';
import {
  FOLD_KEY, HIDDEN_KEY, SHOWN_KEY, SHOWN_LAYERS, chromeFor, countOn, fit, flag,
  foldKey, groupsFor, hiddenFrom, shownFrom, toggled, unfolded,
} from './rail-model.js';

const body = document.body;
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch {   } };

body.classList.toggle('chrome-rail', chromeFor({ phone: Boolean(A.PHONE) }) === 'rail');

export const onRail = () => body.classList.contains('chrome-rail');

const idxTools = $('idx-tools');
if (onRail() && idxTools) {
  const gear = $('btn-menu-settings');
  if (gear) idxTools.append(gear);
  idxTools.addEventListener('click', (e) => { if (!e.target.closest?.('.rail-group')) A.toggleDrawer?.(false); }, true);
}

const sceneHome = $('scene-home');
const column = document.querySelector('.zoom-stack');
const brand = document.querySelector('.cs-band .cs-brand');
const band = $('cs-band');
const compass = sceneHome?.querySelector('.scene[data-scene="atlas"]');
if (compass) compass.title = 'Atlas: the whole map, and the views over it';
const bandUp = () => Boolean(brand && band && document.documentElement.dataset.band !== 'folded');
const railIsBar = () => Boolean(brand && band && body.classList.contains('overview-up') && bandUp());
const railHeads = () => Boolean(brand && band && body.classList.contains('overview-up') && !bandUp());
const labels = $('band-labels');
const premiseBar = $('premise-bar');
const barHead = $('pm-head');
const barUp = () => Boolean(barHead && premiseBar && !premiseBar.hidden && !body.classList.contains('phone') &&
  !body.classList.contains('scene-open'));
let seat = '';
function placeHome() {
  if (!onRail() || !sceneHome || !column) return;
  const want = railIsBar() ? 'rail' : railHeads() && labels ? 'rail-head' : bandUp() ? 'band' : barUp() ? 'bar' : 'column';
  if (want === seat) return;
  seat = want;
  if (want === 'band') band.prepend(sceneHome);
  else if (want === 'rail' || want === 'rail-head') labels.prepend(sceneHome);
  else if (want === 'bar') barHead.append(sceneHome);
  else column.prepend(sceneHome);
  const named = want === 'band' || want === 'rail';
  if (brand && band) { if (!named) band.prepend(brand); else sceneHome.prepend(brand); }
  sceneHome.classList.toggle('home-brand', named && Boolean(brand));
  body.classList.toggle('atlas-in-tools', want === 'column');
  dispatchEvent(new CustomEvent('atlas:home-seat', { detail: { seat: want } }));
}
placeHome();
const homeInTools = () => Boolean(sceneHome?.closest('.zoom-stack'));

const searchWrap = $('idx-search-wrap');
if (onRail() && searchWrap && $('btn-menu')) {
  $('btn-menu').before(searchWrap);
  body.classList.add('rail-bar');
}

const nav = $('scenes-list');
const foldBtn = $('rail-fold');
const flagEl = $('rail-flag');
const groupBtns = [...document.querySelectorAll('.rail-group')];
const onTheRail = (btn) => Boolean(btn.closest('#rail-groups'));
const inTools = (btn) => Boolean(btn.closest('#tool-groups'));
const IN_INDEX = 'display';

function paintFold() {
  const open = unfolded(read(FOLD_KEY));
  body.classList.toggle('rail-open', open);
  foldBtn?.setAttribute('aria-expanded', String(open));
  foldBtn?.setAttribute('aria-label', open ? 'Fold the rail' : 'Show the names');
  const name = foldBtn?.querySelector('.scene-name');
  if (name) name.textContent = open ? 'FOLD' : 'NAMES';
  hideFlag();
}
function turnFold() {
  write(FOLD_KEY, toggled(read(FOLD_KEY)));
  paintFold();
  closeMenus();
  paintFit();
}

const shown = (el) => !el.hidden;
function paintFit() {
  const scenes = [...document.querySelectorAll('#band-labels .scene')].filter(shown).length;
  const groups = groupBtns.filter((b) => onTheRail(b) && b.dataset.group !== 'layers' && b.dataset.offered === '1').length;
  const how = fit({ height: innerHeight, scenes, groups });
  body.classList.toggle('rail-fit-layers', how !== 'full' && groups > 1);
  const layers = groupBtns.find((b) => b.dataset.group === 'layers');
  if (layers) layers.hidden = !(how !== 'full' && groups > 1);
}

function hideFlag() { if (flagEl) flagEl.hidden = true; }
function showFlag(btn) {
  if (!flagEl || !onRail() || body.classList.contains('rail-open')) return;
  const id = btn.dataset.scene || btn.dataset.group || '';
  const said = btn === foldBtn
    ? { name: 'SHOW THE NAMES', line: 'or press [' }
    : flag(id, btn.querySelector('.scene-name')?.textContent || '');
  flagEl.querySelector('.rail-flag-name').textContent = said.name;
  flagEl.querySelector('.rail-flag-line').textContent = said.line;
  flagEl.hidden = false;
  const r = btn.getBoundingClientRect();
  const y = Math.round(r.top + r.height / 2 - flagEl.offsetHeight / 2);
  flagEl.style.setProperty('--flag-y', `${Math.max(8, Math.min(innerHeight - flagEl.offsetHeight - 8, y))}px`);
  flagEl.style.setProperty('--flag-x', `${Math.max(8, Math.min(innerWidth - flagEl.offsetWidth - 8, Math.round(r.left)))}px`);
  flagEl.style.setProperty('--flag-under', `${Math.round(r.bottom + 8)}px`);
}
const mouse = (e) => e.pointerType === 'mouse' || e.pointerType === 'pen';
function bindFlag(btn) {
  btn.addEventListener('pointerenter', (e) => { if (mouse(e)) showFlag(btn); });
  btn.addEventListener('pointerleave', hideFlag);
  btn.addEventListener('focusin', (e) => { if (e.target.matches?.(':focus-visible')) showFlag(btn); });
  btn.addEventListener('focusout', hideFlag);
  btn.addEventListener('click', hideFlag);
}

let hiddenLayers = hiddenFrom(read(HIDDEN_KEY));
const shownLayers = shownFrom(read(SHOWN_KEY));
const dressShown = (offered = null) => {
  for (const id of Object.keys(SHOWN_LAYERS)) {
    const on = shownLayers.has(id) && (!offered || offered.has(id));
    if (body.classList.contains(`show-${id}`) === on) continue;
    body.classList.toggle(`show-${id}`, on);
    if (offered) dispatchEvent(new CustomEvent('atlas:devices', { detail: { id, on } }));
  }
};
dressShown();
const where = () => ({
  map: body.classList.contains('world-open') ? 'street' : 'picture', tiles: body.dataset.worldTiles === '1',
  devices: A.DATA ? new Set((A.DATA.nodes || []).map((n) => n && n.device).filter(Boolean)) : undefined,
});
const pick = () => document.documentElement.dataset.schemePick || 'auto';
function isOn(id) {
  if (id === 'watch') return body.classList.contains('decoys-on');
  if (id === 'net') return Boolean($('btn-net')?.classList.contains('lit'));
  if (id in SHOWN_LAYERS) return shownLayers.has(id);
  return !hiddenLayers.has(id);
}
const onIds = (group) => group.layers.filter((l) => l.kind === 'switch' && isOn(l.id)).map((l) => l.id);
function act(id, value) {
  if (id === 'watch') A.toggleDecoys?.();
  else if (id === 'net') $('btn-net')?.click();
  else if (id === 'scheme') setPick(value === 'auto' ? null : value);
  else if (id in SHOWN_LAYERS) {
    if (shownLayers.has(id)) shownLayers.delete(id); else shownLayers.add(id);
    write(SHOWN_KEY, JSON.stringify([...shownLayers]));
    dressShown();
    dispatchEvent(new CustomEvent('atlas:devices', { detail: { id, on: shownLayers.has(id) } }));
  }
  else {
    if (hiddenLayers.has(id)) hiddenLayers.delete(id); else hiddenLayers.add(id);
    write(HIDDEN_KEY, JSON.stringify([...hiddenLayers]));
    dispatchEvent(new CustomEvent('atlas:world-layer', { detail: { id, on: !hiddenLayers.has(id) } }));
  }
  requestAnimationFrame(paintLayers);
}
function schemeWords() {
  const say = (v) => document.querySelector(`input[name="sp-scheme"][value="${v}"]`)?.nextElementSibling?.textContent?.trim();
  return [['light', say('light') || 'Light'], ['dark', say('dark') || 'Dark'], ['auto', say('auto') || 'Light/Dark']];
}
function rows(group) {
  return group.layers.map((l) => {
    if (l.kind === 'choice') {
      return `<div class="band-menu-head">${l.name}</div>` + schemeWords().map(([v, word]) =>
        `<button type="button" role="menuitemradio" aria-checked="${pick() === v}" data-layer="scheme" data-value="${v}">` +
        `<span>${word}</span><span class="rail-tick" aria-hidden="true">${pick() === v ? '✓' : '·'}</span></button>`).join('');
    }
    const on = isOn(l.id);
    return `<button type="button" role="menuitemcheckbox" aria-checked="${on}" data-layer="${l.id}">` +
      `<span>${l.name}</span><span class="rail-tick" aria-hidden="true">${on ? '✓' : '·'}</span></button>`;
  }).join('');
}

const menus = new Map();
function menuFor(gid) {
  if (menus.has(gid)) return menus.get(gid);
  const menu = document.createElement('div');
  menu.className = 'view-menu band-menu rail-menu';
  menu.id = `rail-menu-${gid}`;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', gid.toUpperCase());
  menu.dataset.railName = gid.toUpperCase();
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-layer]');
    if (!b) return;
    e.stopPropagation();
    act(b.dataset.layer, b.dataset.value);
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeMenus(true); }
  });
  const index = gid === IN_INDEX ? $('index-drawer') : null;
  if (index) menu.classList.add('rail-menu-index');
  (index || body).append(menu);
  menus.set(gid, menu);
  return menu;
}
function fillMenu(gid) {
  const offered = groupsFor(where());
  const menu = menuFor(gid);
  menu.innerHTML = gid === 'layers'
    ? offered.filter((g) => g.id !== IN_INDEX).map((g) => `<div class="band-menu-head">${g.id.toUpperCase()}</div>${rows(g)}`).join('')
    : rows(offered.find((g) => g.id === gid) || { layers: [] });
}
let openGid = '';
function closeMenus(focusOpener = false) {
  if (!openGid) return;
  const was = groupBtns.find((b) => b.dataset.group === openGid);
  menus.get(openGid)?.classList.remove('open');
  was?.setAttribute('aria-expanded', 'false');
  openGid = '';
  if (focusOpener) was?.focus();
}
function openMenu(btn) {
  const gid = btn.dataset.group;
  closeMenus();
  fillMenu(gid);
  const menu = menus.get(gid);
  const r = btn.getBoundingClientRect();
  menu.style.setProperty('--view-menu-y', `${Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, Math.round(r.top)))}px`);
  menu.style.left = menu.style.right = '';
  if (inTools(btn)) {
    const leftHalf = r.left + r.width / 2 < innerWidth / 2;
    menu.style.left = leftHalf ? `${Math.round(r.right + 10)}px` : 'auto';
    menu.style.right = leftHalf ? 'auto' : `${Math.round(innerWidth - r.left + 10)}px`;
  }
  menu.classList.add('open');
  btn.setAttribute('aria-expanded', 'true');
  openGid = gid;
  menu.querySelector('button')?.focus({ preventScroll: true });
}

function paintLayers() {
  const offered = groupsFor(where());
  dressShown(new Set(offered.flatMap((g) => g.layers.map((l) => l.id))));
  let total = 0;
  for (const btn of groupBtns) {
    const gid = btn.dataset.group;
    if (gid === 'layers') continue;
    const g = offered.find((x) => x.id === gid);
    btn.dataset.offered = g ? '1' : '0';
    btn.hidden = !g;
    if (!g) { if (openGid === gid) closeMenus(); continue; }
    const n = countOn(g, onIds(g));
    if (onTheRail(btn)) total += n;
    btn.querySelector('.rail-count').textContent = n ? String(n) : '';
    btn.classList.toggle('lit', g.plain && n > 0);
    if (g.plain) {
      btn.removeAttribute('aria-haspopup'); btn.removeAttribute('aria-expanded');
      btn.setAttribute('aria-pressed', String(n > 0));
    } else {
      btn.setAttribute('aria-haspopup', 'menu'); btn.removeAttribute('aria-pressed');
      if (!btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', String(openGid === gid));
    }
  }
  const layers = groupBtns.find((b) => b.dataset.group === 'layers');
  if (layers) layers.querySelector('.rail-count').textContent = total ? String(total) : '';
  const extra = (groupBtns.filter((b) => inTools(b) && !b.hidden).length + (homeInTools() ? 1 : 0)) * 52;
  body.style.setProperty('--tools-extra', `${extra}px`);
  if (openGid === IN_INDEX && !body.classList.contains('drawer-open')) closeMenus();
  if (openGid) fillMenu(openGid);
  paintFit();
}

function pressGroup(btn) {
  const gid = btn.dataset.group;
  const g = groupsFor(where()).find((x) => x.id === gid);
  if (g?.plain) { act(g.layers[0].id); return; }
  if (openGid === gid) closeMenus(); else openMenu(btn);
}

if (onRail() && nav) {
  paintFold();
  foldBtn?.addEventListener('click', turnFold);
  addEventListener('keydown', (e) => {
    const t = e.target || {};
    if (!foldKey({ key: e.key, tag: t.tagName, editable: Boolean(t.isContentEditable), ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey })) return;
    e.preventDefault();
    turnFold();
  });
  for (const btn of nav.querySelectorAll('.scene, .rail-group, .rail-fold')) bindFlag(btn);
  $('band-labels')?.addEventListener('scroll', hideFlag, { passive: true });
  for (const btn of groupBtns) {
    btn.addEventListener('click', (e) => { e.stopPropagation(); pressGroup(btn); });
  }
  addEventListener('pointerdown', (e) => {
    if (!openGid) return;
    if (e.target.closest?.('.rail-menu, #rail-groups, #tool-groups, #idx-tools .rail-group')) return;
    closeMenus();
  }, true);
  for (const btn of nav.querySelectorAll('.scene')) btn.addEventListener('pointerenter', () => closeMenus());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && openGid) closeMenus(true); });
  addEventListener('resize', () => { paintFit(); closeMenus(); hideFlag(); });

  let inOverview = false, netByOverview = '';
  const lendNet = (want) => dispatchEvent(new CustomEvent('atlas:world-net', { detail: { want } }));
  function overviewNet() {
    const now = body.classList.contains('overview-up');
    if (now === inOverview) return;
    if (now && (body.classList.contains('pre') || body.classList.contains('world-first') || !A.DATA)) return;
    inOverview = now;
    if (now) {
      if (isOn('net')) return;
      netByOverview = body.classList.contains('world-open') ? 'world' : 'picture';
      if (netByOverview === 'world') lendNet(true); else act('net');
      return;
    }
    const by = netByOverview;
    netByOverview = '';
    if (by === 'world') lendNet(false); else if (by && isOn('net')) act('net');
  }
  let queued = false;
  const queue = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; placeHome(); overviewNet(); paintLayers(); }); };
  new MutationObserver(queue).observe(body, { attributes: true, attributeFilter: ['class', 'data-world-tiles'] });
  new MutationObserver(queue).observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme-pick'] });
  new MutationObserver(() => { placeHome(); queue(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-band'] });
  if (premiseBar) new MutationObserver(() => { placeHome(); queue(); }).observe(premiseBar, { attributes: true, attributeFilter: ['hidden'] });
  const net = $('btn-net');
  if (net) new MutationObserver(queue).observe(net, { attributes: true, attributeFilter: ['class'] });
  addEventListener('atlas:world', queue);
  addEventListener('atlas:data', queue);
  addEventListener('atlas:view', queue);
  paintLayers();
  queue();

  const tail = $('band-tail');
  const markHead = () => {
    if (!tail || body.classList.contains('drawer-open')) return;
    if (document.documentElement.dataset.band !== 'folded') return;
    if (body.classList.contains('deck')) return;
    const y = Math.round(tail.getBoundingClientRect().top);
    if (y > 0) body.style.setProperty('--rail-head-y', `${y}px`);
  };
  new ResizeObserver(markHead).observe(nav);
  addEventListener('resize', markHead);
  new MutationObserver(markHead).observe(document.documentElement, { attributes: true, attributeFilter: ['data-band', 'data-sides'] });
  markHead();
}
