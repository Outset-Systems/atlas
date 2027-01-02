
import { A, $, esc, stateOf } from './config.js';
import { watchNodes } from './decoys.js';
import { kevNodes } from './threats-marks.js';
import { SHOWN_LAYERS, devOf, devicesShown } from './rail-model.js';
import { headlineOf, lineage, premiseIndex, showsByCollection, standsAt, under } from './premises-model.js';
import { SITE_VIEW, blockHead, buildingItems, coreGroups, realBlocks, siteBlocks, siteCore, spotsInBox, spotsInShape } from './worldmap-site.js';
import { aboveShows, hangAbove, treeFitted, waysFromAbove, waysOut, wifiReach, wiresAmong } from './worldmap-tree.js';
import { foldMark, foldRing, noFolds } from './worldmap-ring.js';
import { hungFrom, hungIn } from './worldmap-hearts.js';
import { netFocus } from './net-key.js';
import { hostWires, placeState, routeInk, wanWires } from './worldmap-wires.js';
import { siteAngle } from './worldmap-angle.js';
import { heardOf } from './unheard.js';
import { hostFloor } from './blueprint.js';

const DOT = { down: 'h-down', degraded: 'h-degraded' };
const dotFor = (state) => (state && DOT[state] ? `<span class="svc-health ${DOT[state]}" aria-hidden="true"></span>` : '');
export function siteWhat(s) {
  const what = [`${s.count} ${s.count === 1 ? 'host' : 'hosts'}`];
  if (s.buildings > 1) what.unshift(`${s.buildings} buildings`);
  if (s.trouble) what.push(`${s.trouble} in trouble`);
  if (s.unheard) what.push(`${s.unheard} not heard`);
  return what;
}

let read = { data: null, ix: null, where: null, via: null };
export function tree() {
  if (!read.ix || read.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    read = { data: A.DATA, ix, where: standsAt(A.DATA, ix), via: showsByCollection(A.DATA) };
  }
  return read;
}

const REAL_KEY = 'atlas.world.real';
const found = new Map();
try {
  for (const [id, hit] of JSON.parse(localStorage.getItem(REAL_KEY) || '[]')) {
    if (typeof id === 'string' && hit && typeof hit.key === 'string' && hit.shape && Array.isArray(hit.shape.polys) && Array.isArray(hit.shape.ring)) found.set(id, hit);
  }
} catch {   }
function keepFound() {
  try { localStorage.setItem(REAL_KEY, JSON.stringify([...found])); } catch {   }
}
export function blocksOf(ix, s) {
  const blocks = siteBlocks(ix, s);
  const mine = new Map();
  for (const f of blocks) {
    const hit = found.get(f.properties.id);
    if (hit && hit.key === JSON.stringify(f.properties.pick || null)) mine.set(f.properties.id, hit.shape);
  }
  return realBlocks(blocks, mine);
}
export const siteOfBuilding = (id) => (id ? lineage(tree().ix, id)[0] || '' : '');
export function takeFound(hits) {
  let changed = false;
  for (const h of hits) {
    const had = found.get(h.id);
    if (h.shape) {
      if (had?.key !== h.key || had.shape.id !== h.shape.id) { found.set(h.id, { key: h.key, shape: h.shape }); changed = true; }
      else if (String(had.shape.kin || '') !== String(h.shape.kin || '')) { found.set(h.id, { key: h.key, shape: { ...had.shape, kin: h.shape.kin } }); changed = true; }
    } else if (had) { found.delete(h.id); changed = true; }
  }
  if (changed) keepFound();
  return changed;
}
const ONE_ZOOM = 0.6;
export function buildingsUnder(ix, id) { return (ix.children.get(id) || []).filter((p) => p.level === 'building'); }
function siteView(s, above, bearing = siteAngle().bearing) {
  const { ix } = tree();
  const one = buildingsUnder(ix, s.id).length <= 1;
  return { ...SITE_VIEW, pitch: above === s.id ? 0 : siteAngle().pitch, bearing, zoom: SITE_VIEW.zoom + (one ? ONE_ZOOM : 0) };
}
const quiet = (n) => ['', 'healthy'].includes(heardOf(n.id) || '');
function siteTree(s, sites, state, side, view) {
  const { spread } = state;
  const { ix, where } = tree();
  const core = siteCore(ix, where, A.DATA?.nodes, A.DATA?.routes, s.id, sites, asked());
  const split = coreGroups(ix, where, core.items, s.id);
  const { host, via, back, placed } = hungFrom(A.DATA, state.item, new Set(core.items.map((n) => n.id)));
  const home = (split.groups || []).find((g) => host && g.items.some((n) => n.id === host))?.id;
  if (home && spread === 'all') state.open.add(home);
  const watch = watchNow();
  const loud = (n) => !quiet(n) || n.asked || Boolean(watch?.has(n.id)) || kevNodes().has(n.id);
  const fold = (list, ring) => foldRing(list, { ...state.folds, ring, vh: innerHeight, keep: host, loud, alone: (n) => loud(n) || n.id === host });
  split.loose = fold(split.loose, s.id);
  for (const g of split.groups || []) g.items = fold(g.items, g.id);
  const ringed = new Set([...split.loose, ...(split.groups || []).flatMap((g) => g.items)].map((n) => n.id));
  const hangs = hungIn(A.DATA, state.item, spread, { placed, shut: Boolean(home) && !state.open.has(home), ringed }), services = hangs.list;
  const blocks = blocksOf(ix, s), by = (of) => Object.fromEntries(blocks.map((f) => [f.properties.id, of(f)]));
  const { lay, frame } = treeFitted(s, split, { open: state.open, item: host, via, services, heads: by(blockHead),
    roofs: by((f) => f.properties.height), names: by((f) => f.properties.name) }, innerWidth, innerHeight, side, view);
  return { core, split, services, hangs, by: back, lay, frame };
}
const asked = () => devicesShown(Object.keys(SHOWN_LAYERS).filter((id) => document.body.classList.contains(`show-${id}`)));
export function watchNow() {
  return document.body.classList.contains('decoys-on') ? watchNodes() : null;
}
export function siteKev(ix, where, siteId) {
  for (const id of kevNodes()) if (under(ix, where.get(id), siteId)) return true;
  return false;
}
function buildingKev(buildingId) {
  if (!kevNodes().size) return false;
  const { ix, where } = tree();
  for (const id of kevNodes()) if (under(ix, where.get(id), buildingId)) return true;
  return false;
}
function netHues() {
  return new Map((A.DATA?.zones || []).filter((z) => z && z.id).map((z) => [z.id, z.net_hue || z.hue || '']));
}
export function coreSpec(sites, nets, { ground, atSite, unfolded, cardHere, inside, above, facing, splitView,
  openItem, openBuildings, openFolds, spread, linksShown, sayHung }) {
  if (!ground || !atSite || unfolded !== atSite) return null;
  const s = sites.find((x) => x.id === atSite);
  if (!s || s.implied) return null;
  const card = cardHere && A.cardOpen?.() ? $('card') : null;
  const side = {};
  if (card && card.offsetWidth) {
    if (card.classList.contains('card-left')) side.left = card.offsetLeft + card.offsetWidth + 16;
    else side.right = innerWidth - card.offsetLeft + 16;
  }
  const nodes = new Map((A.DATA?.nodes || []).filter((n) => n && n.id).map((n) => [n.id, n]));
  const boxId = inside || (above === s.id ? s.id : '');
  if (boxId) {
    const { ix, where } = tree();
    const blocks = blocksOf(ix, s);
    const box = blocks.find((f) => f.properties.id === boxId);
    if (box) {
      const core = siteCore(ix, where, A.DATA?.nodes, A.DATA?.routes, s.id, sites, asked());
      const { items: held, inner } = buildingItems(ix, where, A.DATA?.nodes, A.DATA?.routes, boxId, core.items);
      const spots = box.shape ? spotsInShape(box.shape, held.length) : spotsInBox(box.geometry.coordinates[0], held.length);
      const at = new Map(held.map((n, i) => [n.id, spots[i]]));
      const laid = (spread && splitView) || { zoom: ground.boxZoom() }, out = hangAbove(A.DATA, held, at, { item: openItem, spread, ...laid, vw: innerWidth, vh: innerHeight, side });
      sayHung(out.hung, out.back);
      return {
        items: [...held.map((n) => ({ key: `n:${n.id}`, kind: 'item', id: n.id, name: n.name, at: at.get(n.id), dev: devOf(n.device || ''),
          what: String(n.device || nodes.get(n.id)?.role || '').replace(/-/g, ' ') })), ...out.items].map((n) => {
          if (n.kind === 'service') return { ...n, dot: '' };
          const st = heardOf(n.id); return { ...n, open: openItem === n.id, plain: true, press: hostFloor(n.id) ? 'for its floor plan' : '',
            state: st || '', watch: watchNow()?.get(n.id)?.voice || '', kev: kevNodes().has(n.id),
            dot: st && DOT[st] ? `<span class="svc-health ${DOT[st]}"></span>` : '' };
        }),
        stems: out.stems.map(([a, b]) => ({ a, b, hue: netHues().get(nodes.get(a.slice(2))?.zone) || '' })), zoom: laid.zoom,
        inner: linksShown() ? hostWires(inner, routeInk(A.DATA?.nodes, netHues(), heardOf, netFocus())) : [],
        wan: linksShown() ? wanWires(waysFromAbove(s, sites, core, at, netHues(), A.DATA?.nodes), nets, s.id, { fan: true, heard: heardOf, zone: netFocus() }) : [],
        frame: null, site: s.id, flat: boxId,
        quiet: blocks.map((f) => f.properties.id),
        box: box.geometry.coordinates[0],
      };
    }
  }
  const { core, split, services, hangs, by, lay, frame } = siteTree(s, sites, { open: openBuildings, item: openItem, folds: openFolds, spread }, side, siteView(s, above, facing));
  sayHung(hangs, by);
  const say = (g) => {
    const n = g.items.reduce((sum, x) => sum + (x.folds?.length || 1), 0);
    return n ? `${n} core ${n === 1 ? 'device' : 'devices'}` : 'no core device';
  };
  const svc = new Map(services.map((x) => [x.key, x]));
  const hues = netHues();
  const wans = wanWires(waysOut(sites, core, split, lay, hues, A.DATA?.nodes), nets, s.id, { fan: linksShown(), heard: heardOf, zone: netFocus() });
  const watch = watchNow(), round = (key) => (above === s.id ? undefined : lay.off[key]);
  const rung = new Map([...split.loose, ...(split.groups || []).flatMap((g) => g.items)].map((n) => [n.id, n]));
  return {
    items: lay.nodes.map((n) => {
      if (n.kind === 'building') {
        const g = split.groups.find((x) => x.id === n.id);
        return { key: n.key, kind: 'building', id: n.id, name: n.name, at: lay.at[n.key], open: openBuildings.has(n.id),
          what: say(g), dot: '', state: placeState(tree(), A.DATA?.nodes, n.id, heardOf), kev: buildingKev(n.id) };
      }
      if (n.kind === 'service') {
        return { key: n.key, kind: 'service', id: n.id, name: n.name, at: lay.at[n.key], what: svc.get(n.id)?.what || 'service', dot: '', round: round(n.key) };
      }
      const fold = rung.get(n.id);
      if (fold?.folds) return { ...foldMark(fold, { heard: heardOf, kev: kevNodes(), watch, above: Boolean(fold.far) && aboveShows(tree(), A.DATA?.nodes, s.id, core.items, fold.folds) }), key: n.key, at: lay.at[n.key], round: round(n.key) };
      const st = heardOf(n.id);
      const it = core.items.find((x) => x.id === n.id);
      return { key: n.key, kind: 'item', id: n.id, name: n.name, at: lay.at[n.key], round: round(n.key), open: openItem === n.id,
        state: st || '', watch: watch?.get(n.id)?.voice || '', kev: kevNodes().has(n.id), dev: devOf(it?.device || ''),
        what: svc.get(n.id)?.what || String(it?.device || nodes.get(n.id)?.role || '').replace(/-/g, ' '),
        dot: st && DOT[st] ? `<span class="svc-health ${DOT[st]}"></span>` : '' };
    }),
    stems: lay.stems.map(([a, b]) => ({ a, b, hue: a.startsWith('n:') ? hues.get(nodes.get(a.slice(2))?.zone) || '' : '' })),
    hoops: above === s.id ? [] : lay.hoops, hub: lay.hub, site: s.id, flat: above === s.id ? 'all' : '', zoom: lay.zoom,
    inner: above === s.id && linksShown() ? wiresAmong(core.inner, split, lay, routeInk(A.DATA?.nodes, hues, heardOf, netFocus())) : [],
    reach: document.body.classList.contains('show-wifi') ? wifiReach(s, core, split, blocksOf(tree().ix, s)) : [],
    wan: above === s.id && !linksShown() ? [] : wans,
    frame: above === s.id ? null : frame,
    why: [openItem, spread, [...openFolds.shown], [...openFolds.pages], [...openBuildings], facing, side, innerWidth, innerHeight],
  };
}
export function siteFrame(s, sites, above) {
  if (s.implied) return null;
  return siteTree(s, sites, { open: new Set(), item: '', folds: noFolds(), spread: '' }, {}, siteView(s, above)).frame;
}
export function fanFor(site, style = '') {
  const { ix, where, via } = tree();
  const { items, more } = headlineOf(ix, where, A.DATA?.nodes, site.id, via);
  const rows = items.map((n) => {
    const st = stateOf(n.id);
    const dot = dotFor(st) || '<span class="wm-fan-dot" aria-hidden="true"></span>';
    return `<button type="button" class="wm-fan-item" data-fan-node="${esc(n.id)}">${dot}` +
      `<span class="wm-fan-name">${esc(n.name || n.id)}</span>` +
      `<span class="wm-fan-what">${esc(String(n.device || n.role || '').replace(/-/g, ' '))}</span></button>`;
  }).join('');
  return `<div class="wm-fan" role="group" aria-label="${esc(`${site.name}: what it shows first`)}"${style}>` +
    (rows || '<p class="wm-fan-none">No gateway is charted here yet.</p>') +
    (more ? `<span class="wm-fan-more">and ${more} more</span>` : '') +
    `<button type="button" class="wm-fan-open" data-open-site="${esc(site.id)}">Open ${esc(site.name)} ›</button></div>`;
}
