
import { A, esc, themeText } from './config.js';
import { hardwareCount, holdsHardware, holdsPlaces, offered, placesAtKey, placesCount, shelved, whereabouts } from './locations-model.js';
import { holdsHosts, hostsOf } from './tribute-model.js';
import { scopeHolds, scopeHoldsPremise, scopeName } from './premises.js';

const wide = new Set();
addEventListener('atlas:premise', () => wide.clear());

export function levelFor(scene) {
  const name = scopeName();
  const on = Boolean(name) && !wide.has(scene);
  return {
    name, on,
    holds: (id) => !on || scopeHolds(id),
    holdsLoc: (loc) => !on || Boolean(loc && loc.premise && scopeHoldsPremise(loc.premise)),
  };
}

export function drawLevelLine(el, scene, redraw) {
  if (!el) return;
  el.querySelector('.trb-level')?.remove();
  const name = scopeName();
  if (!name) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'trb-level';
  b.textContent = wide.has(scene) ? `Showing everything. Show ${name} only` : `Showing ${name}. Show everything`;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (wide.has(scene)) wide.delete(scene); else wide.add(scene);
    redraw();
  });
  el.append(b);
}

let read = { data: null, where: null, hosts: null };

export function whereNow() {
  if (!read.where || read.data !== A.DATA) {
    read = { data: A.DATA, where: whereabouts(A.DATA, themeText('rack_location', '')), hosts: null };
  }
  return read.where;
}

export function hostsNow() {
  const where = whereNow();
  if (!read.hosts) read.hosts = hostsOf(A.DATA, where.ofNode, where.rackOf);
  return read.hosts;
}

export function offerFor(scene, keep = '') {
  const where = whereNow();
  const holds = scene === 'tribute' ? holdsHosts(hostsNow())
    : scene === 'path' ? holdsPlaces(where) : holdsHardware(where);
  const level = levelFor(scene);
  return offered(where, holds, keep).filter((o) => o.loc.key === keep || level.holdsLoc(o.loc));
}

export function tallyFor(scene, loc) {
  const where = whereNow();
  const n = scene === 'tribute' ? hostsNow().filter((h) => h.location === loc.key && h.guests.length).length
    : scene === 'path' ? placesCount(where, loc) : hardwareCount(where, loc);
  const word = scene === 'tribute' ? (n === 1 ? 'host' : 'hosts') : scene === 'path' ? (n === 1 ? 'place' : 'places') : (n === 1 ? 'thing' : 'things');
  const feed = A.signalsFeed?.nodes || {};
  const down = placesAtKey(where, loc.key).filter((id) => feed[id]?.state === 'down').length;
  return { n, word, down };
}

export const placeName = (loc) => (loc && loc.name) || 'Here';

export function whereLine(loc, rack = null) {
  if (!loc) return '';
  const whole = (name) => String(name).replace(/ /g, '\u00a0');
  return rack ? `${whole(placeName(loc))}\u00a0· ${whole(rack.name)}` : placeName(loc);
}

export function markPlace(scene, key) {
  const btn = document.querySelector(`.scene[data-scene="${scene}"]`);
  if (!btn) return;
  if (key) btn.dataset.place = key; else delete btn.dataset.place;
}

export function askPlace(scene, place) {
  dispatchEvent(new CustomEvent('atlas:scene-place', { detail: { scene, place: place || '' } }));
}

const seg = (on, attrs, label) => `<button type="button" class="rel-seg${on ? ' is-on' : ''}" ${attrs}`
  + ` aria-pressed="${on}">${esc(label)}</button>`;

export function drawPlacePicker(el, scene, key, onPick, allLabel = 'All') {
  if (!el) return;
  const offer = offerFor(scene, key);
  el.hidden = offer.length < 2 && !key;
  el.innerHTML = seg(key === '', 'data-place=""', allLabel)
    + offer.map((o) => seg(o.loc.key === key, `data-place="${esc(o.loc.key)}"`, placeName(o.loc))).join('');
  el.onclick = (e) => {
    const b = e.target.closest('[data-place]');
    if (!b) return;
    e.stopPropagation();
    onPick(b.dataset.place);
  };
}

export function racksOffered(scene, key) {
  const where = whereNow();
  const offer = offerFor(scene, key);
  const at = key ? offer.find((o) => o.loc.key === key) : (where.list.length === 1 ? offer[0] : null);
  if (!at) return [];
  if (at.racks.length >= 2) return at.racks;
  const beside = scene === 'rack' ? at.loc.loose.filter(shelved) : at.loc.loose;
  const more = beside.length > 0 || at.loc.racks.filter((r) => (where.fitted.get(r.id) || 0) > 0).length > 1;
  return at.racks.length === 1 && where.list.length > 1 && more ? at.racks : [];
}

export function drawRackPicker(el, scene, key, rackId, onPick, allLabel = 'All') {
  if (!el) return;
  const racks = racksOffered(scene, key);
  el.hidden = !racks.length;
  el.innerHTML = !racks.length ? '' : seg(rackId === null, 'data-whole="1"', allLabel)
    + racks.map((r) => seg(r.id === rackId, `data-rack="${esc(r.id)}"`, r.name)).join('');
  el.onclick = (e) => {
    const b = e.target.closest('[data-rack], [data-whole]');
    if (!b) return;
    e.stopPropagation();
    onPick(b.dataset.whole ? null : b.dataset.rack);
  };
}
