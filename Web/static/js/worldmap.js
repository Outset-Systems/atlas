
import { A, $, esc, canAdminWrite } from './config.js';
import { watchNodes } from './decoys.js';
import { kevNodes } from './threats-marks.js';
import { HIDDEN_KEY, SHOWN_LAYERS, TILE_LAYERS, devOf, devicesShown, hiddenFrom } from './rail-model.js';
import { headlineOf, lineage, premiseIndex, showsByCollection, standsAt, under } from './premises-model.js';
import { openPremise, premiseScope, sheetFor, siteInBand, standAt, standHome, standIn } from './premises.js';
import {
  HOME_SITE, blockHead, boxFromCorners, buildingItems, coreGroups, degreeLabel, fitSites, footprintFields, footprintOf, footprintRing, frameBoxOk, globeApplies, groundSeen, impliedSite,
  SITE_VIEW, labelSides, realBlocks, rollState, siteBlocks, siteBounds, siteCore, sitesWithout, spotsInBox, spotsInShape, spreadKm, worldSites,
} from './worldmap-model.js';
import { aboveShows, treeFitted, waysOut, wifiReach } from './worldmap-tree.js';
import { foldMark, foldRing, noFolds, siteWatch } from './worldmap-ring.js';
import { hungFrom, hungIn } from './worldmap-hearts.js';
import { kindsOf, netBundles, wiresOf } from './site-nets-model.js'; import { NET_FOCUS, netFocus, showNetKey } from './net-key.js';
import { siteAngle, tiltButton } from './worldmap-angle.js';
import { dressCard, linger } from './worldmap-fades.js';
import { crownLine } from './worldmap-wans.js';
import { mountGround } from './worldmap-ground.js';
import { overviewLayered } from './views.js';
import { mayEditMap, stateOf } from './config.js';
import { heardOf } from './unheard.js'; import { TAGS_CHANGED, tagHTML, tagSentence } from './upstream-tags.js';
import { looseToSite } from './location-set-model.js';

const layer = $('world-map');
try { localStorage.removeItem('atlas.world'); } catch {   }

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
function tree() {
  if (!read.ix || read.data !== A.DATA) {
    const ix = premiseIndex(A.DATA);
    read = { data: A.DATA, ix, where: standsAt(A.DATA, ix), via: showsByCollection(A.DATA) };
  }
  return read;
}

function room() {
  const top = crownLine() + 96;
  return { left: 130, top, right: Math.max(360, innerWidth - 220), bottom: Math.max(top + 120, innerHeight - 110) };
}

let flatEl = null, groundHost = null, ground = null, groundTried = false, atSite = '';
let groundFailed = false;
let groundLate = false;
const GROUND_WAIT_MS = 6000;
let netOn = false;
let globeLinksOff = false, floorNet = false;
const atGlobeStop = () => Boolean(ground && !layer?.hidden && (ground.atGlobe() || ground.frame()));
const fromAbove = () => Boolean(ground?.at() && (inside || above));
const onFloor = () => fromAbove() && Boolean(inside || !buildingsUnder(tree().ix, above).length);
const linksShown = () => (atGlobeStop() ? !globeLinksOff : onFloor() ? floorNet : netOn);
let shownSites = [], shownGlobe = false;
let admin = null, tableAsked = false, tableDue = false;
function askTable() {
  if (tableAsked) return;
  tableAsked = tableDue = true;
  const answered = () => { if (tableDue) { tableDue = false; paint(); } };
  setTimeout(answered, 3000);
  Promise.all([import('./admin.js'), import('./admin-model.js'), import('./admin-stop-model.js')])
    .then(([a, m, st]) => { admin = { ...a, ...m, ...st }; return a.adminTable(); })
    .then((t) => { if (t) tellStop(); })
    .catch(() => {   })
    .finally(answered);
}
const ONE_COUNTRY_KM = 9000;
const tableNow = () => (shownGlobe && admin ? admin.adminNow() : null);
function topStop() {
  const key = tableNow() ? admin.topKey(tableNow(), shownSites) : '';
  const box = key ? admin.adminBox(tableNow(), key, shownSites) : null;
  return frameBoxOk(box) ? { key, box } : null;
}
function goFrame(key) {
  const t = tableNow();
  const box = t && key ? admin.adminBox(t, key, shownSites) : null;
  if (!ground || !frameBoxOk(box)) return false;
  fanned = ''; inHome = false;
  arrive('');
  ground.toFrame(box, key);
  return ground.frame() === key;
}
function goUp() {
  const t = tableNow(), site = ground?.at(), key = ground?.frame(), top = topStop()?.key || '';
  if (site ? shownSites.length === 1 : !key || key === top) return false;
  const up = t ? admin.upKey(t, site ? { site: shownSites.find((s) => s.id === site) || null } : { key }) : '';
  if (up && up !== top && goFrame(up)) return true;
  const over = up && up !== top ? admin.upKey(t, { key: up }) : '';
  if (!over || over === top || !goFrame(over)) ground.toAll();
  return true;
}
function goBack() {
  if (inside) { leaveBuilding(); return true; }
  if (above) { const site = above; above = ''; facing = siteAngle().bearing; ground.toSite(site); paint(); return true; }
  return goUp();
}
function flip() {
  const site = ground?.at();
  if (!site || fromAbove()) { goBack(); return; }
  const own = buildingsUnder(tree().ix, site);
  if (own.length === 1) enterBuilding(own[0].id); else siteFromAbove(site);
}
let toldStop = '', retell = false;
function tellStop() {
  const t = tableNow();
  if (!ground || !t) return;
  const site = ground.at();
  const detail = { ...admin.stopDetail(t, site ? { site: shownSites.find((s) => s.id === site) || { id: site } } : { key: ground.frame() }, topStop()?.key || ''),
    ground: 'world' };
  const said = JSON.stringify(detail);
  if (said === toldStop) return;
  toldStop = said;
  dispatchEvent(new CustomEvent('atlas:admin-at', { detail }));
}
let inHome = false;
let cardHere = false;
function showCard(n) { cardHere = true; spread = ''; A.collapseConstellation?.(); A.openCard?.(n); }
let openBuildings = new Set(), openItem = '', openFolds = noFolds();
let spread = '', hung = null, hungBy = '';
let inside = '', boxed = '', converting = false, wantSite = '';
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
function blocksOf(ix, s) {
  const blocks = siteBlocks(ix, s);
  const mine = new Map();
  for (const f of blocks) {
    const hit = found.get(f.properties.id);
    if (hit && hit.key === JSON.stringify(f.properties.pick || null)) mine.set(f.properties.id, hit.shape);
  }
  return realBlocks(blocks, mine);
}
const siteOfBuilding = (id) => (id ? lineage(tree().ix, id)[0] || '' : '');
function shutCard() { if (cardHere) { cardHere = false; A.closeCard?.(); } openItem = ''; if (!inside) openBuildings = new Set(); sayHung(); }
function sayHung(h = null, by = '') {
  hung = h; hungBy = by;
  document.body.classList.toggle('tree-split', Boolean(cardHere && h?.full)); document.body.classList.toggle('tree-bare', Boolean(cardHere && h?.bare));
}
function arrive(site) {
  shutCard();
  above = '';
  openBuildings = new Set(); openFolds = noFolds();
  unfolded = site || '';
  inside = ''; boxed = '';
}
function enterBuilding(id) {
  const site = siteOfBuilding(id);
  if (!site) return;
  shutCard();
  fanned = ''; inHome = false;
  inside = id; boxed = ''; above = '';
  openBuildings = new Set([id]);
  unfolded = site;
  paint();
}
let above = '';
function siteFromAbove(id) {
  const { ix } = tree();
  const s = ix.byId.get(id);
  if (!ground || s?.level !== 'site') return false;
  if (above === id) {
    above = ''; facing = siteAngle().bearing; ground.toSite(id, true);
    dispatchEvent(new CustomEvent('atlas:see-ground', { detail: { ground: 'picture' } }));
    return true;
  }
  const ring = blocksOf(ix, s).flatMap((f) => f.geometry?.coordinates?.[0] || []);
  if (!ring.length) return false;
  above = id;
  ground.toBox(ring);
  paint();
  return true;
}
function leaveBuilding() {
  if (!inside) return;
  const site = siteOfBuilding(inside);
  shutCard();
  inside = ''; boxed = '';
  openBuildings = new Set();
  facing = siteAngle().bearing;
  if (ground && site) ground.toSite(site);
  paint();
}
function buildingAgain() {
  if (!inside) return;
  const { ix } = tree();
  const floor = (ix.children.get(inside) || []).find((p) => p.level === 'floor');
  if (!floor) { leaveBuilding(); return; }
  shutCard();
  lingerToPlan();
  openPremise(floor.id, { exact: true });
}
const lingerToPlan = () => linger(layer);
let facing = siteAngle().bearing;
const ONE_ZOOM = 0.6;
function buildingsUnder(ix, id) { return (ix.children.get(id) || []).filter((p) => p.level === 'building'); }
function siteView(s, bearing = siteAngle().bearing) {
  const { ix } = tree();
  const one = buildingsUnder(ix, s.id).length <= 1;
  return { ...SITE_VIEW, pitch: above === s.id ? 0 : siteAngle().pitch, bearing, zoom: SITE_VIEW.zoom + (one ? ONE_ZOOM : 0) };
}
const quiet = (n) => ['', 'healthy'].includes(heardOf(n.id) || '');
function siteTree(s, sites, state = { open: openBuildings, item: openItem, folds: openFolds }, side = {}, view = siteView(s, facing)) {
  const { ix, where } = tree();
  const core = siteCore(ix, where, A.DATA?.nodes, A.DATA?.routes, s.id, sites, asked());
  const split = coreGroups(ix, where, core.items, s.id);
  const { host, via, back, placed } = hungFrom(A.DATA, state.item, new Set(core.items.map((n) => n.id)));
  const home = (split.groups || []).find((g) => host && g.items.some((n) => n.id === host))?.id;
  if (home && spread === 'all') state.open.add(home);
  const watch = watchNow();
  const loud = (n) => !quiet(n) || n.asked || Boolean(watch?.has(n.id)) || kevNodes().has(n.id);
  const fold = (list) => foldRing(list, { ...state.folds, vh: innerHeight, keep: host, loud, alone: (n) => loud(n) || n.id === host });
  split.loose = fold(split.loose);
  for (const g of split.groups || []) g.items = fold(g.items);
  const ringed = new Set([...split.loose, ...(split.groups || []).flatMap((g) => g.items)].map((n) => n.id));
  const hangs = hungIn(A.DATA, state.item, spread, { placed, shut: Boolean(home) && !state.open.has(home), ringed }), services = hangs.list;
  const blocks = blocksOf(ix, s), by = (of) => Object.fromEntries(blocks.map((f) => [f.properties.id, of(f)]));
  const { lay, frame } = treeFitted(s, split, { open: state.open, item: host, via, services, heads: by(blockHead),
    roofs: by((f) => f.properties.height), names: by((f) => f.properties.name) }, innerWidth, innerHeight, side, view);
  return { core, split, services, hangs, by: back, lay, frame };
}
const asked = () => devicesShown(Object.keys(SHOWN_LAYERS).filter((id) => document.body.classList.contains(`show-${id}`)));
function watchNow() {
  return document.body.classList.contains('decoys-on') ? watchNodes() : null;
}
function siteKev(ix, where, siteId) {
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
const HOLD_MS = 8000;
let heldAt = '', heldSince = 0, holdTick = 0;
function holdTree() {
  if (!ground || !atSite || ground.looked(atSite)) { heldAt = ''; return false; }
  if (heldAt !== atSite) { heldAt = atSite; heldSince = Date.now(); }
  if (Date.now() - heldSince > HOLD_MS) return false;
  if (!holdTick) holdTick = setTimeout(() => { holdTick = 0; paint(); }, 150);
  return true;
}
const hostZone = (id) => (A.DATA?.nodes || []).find((n) => n?.id === id)?.zone || '';
function innerWires(pairs, at) {
  const hues = netHues(), zone = netFocus();
  return pairs.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => ({ line: [at.get(a), at.get(b)], hue: hues.get(hostZone(b)) || '',
    down: heardOf(a) === 'down' || heardOf(b) === 'down', faint: Boolean(zone) && hostZone(b) !== zone }));
}
function wanWires(wans, nets, site) {
  return wans.map((w) => {
    const b = nets.bundles.find((x) => w.site && (x.a === site ? x.b : x.b === site ? x.a : '') === w.site)
      || { kind: 'way', way: true, strands: [], down: heardOf(w.from) === 'down' || heardOf(w.to) === 'down' };
    return { ...w, tone: b.down ? 'down' : b.kind, draw: wiresOf(b, { fan: netOn && !netFocus(), zone: netFocus() }) };
  });
}
function buildingState(id) {
  const { ix, where } = tree();
  return rollState((A.DATA?.nodes || []).filter((n) => n?.id && under(ix, where.get(n.id), id)).map((n) => heardOf(n.id)));
}
function coreSpec(sites, nets) {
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
      sayHung({ full: false, next: 'all', bare: Boolean(openItem) && !hungFrom(A.DATA, openItem, new Set(core.items.map((n) => n.id))).placed });
      return {
        items: held.map((n) => {
          const st = heardOf(n.id);
          return { key: `n:${n.id}`, kind: 'item', id: n.id, name: n.name, at: at.get(n.id), open: openItem === n.id, plain: true,
            state: st || '', watch: watchNow()?.get(n.id)?.voice || '', kev: kevNodes().has(n.id), dev: devOf(n.device || ''),
            what: String(n.device || nodes.get(n.id)?.role || '').replace(/-/g, ' '),
            dot: st && DOT[st] ? `<span class="svc-health ${DOT[st]}"></span>` : '' };
        }),
        stems: [],
        inner: linksShown() ? innerWires(inner, at) : [],
        wan: [],
        frame: null,
        quiet: blocks.map((f) => f.properties.id),
        box: box.geometry.coordinates[0],
      };
    }
  }
  const { core, split, services, hangs, by, lay, frame } = siteTree(s, sites, undefined, side);
  sayHung(hangs, by);
  const say = (g) => {
    const n = g.items.reduce((sum, x) => sum + (x.folds?.length || 1), 0);
    return n ? `${n} core ${n === 1 ? 'device' : 'devices'}` : 'no core device';
  };
  const svc = new Map(services.map((x) => [x.key, x]));
  const hues = netHues();
  const wans = wanWires(waysOut(sites, core, split, lay, hues, A.DATA?.nodes), nets, s.id);
  const watch = watchNow();
  const rung = new Map([...split.loose, ...(split.groups || []).flatMap((g) => g.items)].map((n) => [n.id, n]));
  return {
    items: lay.nodes.map((n) => {
      if (n.kind === 'building') {
        const g = split.groups.find((x) => x.id === n.id);
        return { key: n.key, kind: 'building', id: n.id, name: n.name, at: lay.at[n.key], open: openBuildings.has(n.id),
          what: say(g), dot: '', state: buildingState(n.id), kev: buildingKev(n.id) };
      }
      if (n.kind === 'service') {
        return { key: n.key, kind: 'service', id: n.id, name: n.name, at: lay.at[n.key], what: svc.get(n.id)?.what || 'service', dot: '' };
      }
      const fold = rung.get(n.id);
      if (fold?.folds) return { ...foldMark(fold, { heard: heardOf, kev: kevNodes(), watch, above: Boolean(fold.far) && aboveShows(tree(), A.DATA?.nodes, s.id, core.items, fold.folds) }), key: n.key, at: lay.at[n.key], near: n.near };
      const st = heardOf(n.id);
      const it = core.items.find((x) => x.id === n.id);
      return { key: n.key, kind: 'item', id: n.id, name: n.name, at: lay.at[n.key], near: n.near, open: openItem === n.id,
        state: st || '', watch: watch?.get(n.id)?.voice || '', kev: kevNodes().has(n.id), dev: devOf(it?.device || ''),
        what: svc.get(n.id)?.what || String(it?.device || nodes.get(n.id)?.role || '').replace(/-/g, ' '),
        dot: st && DOT[st] ? `<span class="svc-health ${DOT[st]}"></span>` : '' };
    }),
    stems: lay.stems.map(([a, b]) => ({ line: [lay.at[a], lay.at[b]], hue: a.startsWith('n:') ? hues.get(nodes.get(a.slice(2))?.zone) || '' : '' }))
      .filter((l) => l.line[0] && l.line[1]),
    hoops: lay.hoops, hub: lay.hub,
    inner: [],
    reach: document.body.classList.contains('show-wifi') ? wifiReach(s, core, split, blocksOf(tree().ix, s)) : [],
    wan: wans,
    frame: above === s.id ? null : frame,
    why: [openItem, spread, [...openFolds.shown], openFolds.page, [...openBuildings], facing, side, innerWidth, innerHeight],
  };
}
function siteFrame(s, sites) {
  if (s.implied) return null;
  return siteTree(s, sites, { open: new Set(), item: '', folds: noFolds() }, {}, siteView(s)).frame;
}
function pressTree(kind, id) {
  if (kind === 'building') { if (inside === id) buildingAgain(); else enterBuilding(id); return; }
  if (kind === 'fold-far') {
    const [own] = buildingsUnder(tree().ix, atSite);
    if (own) { enterBuilding(own.id); return; }
    if (siteFromAbove(atSite)) return;
  }
  if (kind.startsWith('fold')) { if (id === 'fold:+') openFolds.page += 1; else openFolds.shown.add(id); paint(); return; }
  if (kind !== 'item') return;
  const back = openItem === id;
  if (back && !hungBy) { shutCard(); paint(); return; }
  if (back) id = hungBy;
  const n = (A.DATA?.nodes || []).find((x) => x && x.id === id);
  if (!n) return;
  showCard(n);
  openItem = id;
  paint();
}
addEventListener('atlas:tree-split', (e) => {
  const id = e.detail?.id;
  if (!ground || layer.hidden || !cardHere || !id || openItem !== id) return;
  e.preventDefault();
  if (!hung || hung.bare) return;
  if (inside || above) { ringAgain(atSite); pressTree('item', id); spread = 'all'; } else spread = hung.next;
  paint();
});
function ringAgain(site) { arrive(site); facing = siteAngle().bearing; ground.toSite(site); }
let zone = '';
try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {   }
function enterHome() { inHome = true; fanned = ''; paint(); }
const uncharted = () => document.body.dataset.seeded !== '1' && document.body.dataset.demo !== '1' &&
  !(A.DATA?.nodes?.length) && !(A.DATA?.premises?.length) && !A.DATA?.meta?.ground;
function parts() {
  if (!flatEl) {
    groundHost = document.createElement('div'); groundHost.className = 'wm-map';
    flatEl = document.createElement('div'); flatEl.className = 'wm-flat';
    layer.replaceChildren(groundHost, flatEl);
  }
  return flatEl;
}
function startGround() {
  if (groundTried) return;
  groundTried = true;
  setTimeout(() => { if (!ground && !groundFailed) { groundLate = true; paint(); } }, GROUND_WAIT_MS);
  mountGround(groundHost, {
    tilesUrl: document.body.dataset.worldTiles === '1'
      ? `world-tiles${document.body.dataset.worldTilesV ? `?v=${encodeURIComponent(document.body.dataset.worldTilesV)}` : ''}` : '',
    overture: Boolean(document.body.dataset.worldBuildings),
    landUrl: new URL('../geo/world-land.json', import.meta.url).href,
    bordersUrl: new URL('../geo/world-borders.json', import.meta.url).href,
    statesFarUrl: new URL('../geo/world-states-far.json', import.meta.url).href,
    statesUrl: new URL('../geo/world-states.json', import.meta.url).href,
    on: {
      open: (id) => {
        if (id === HOME_SITE) { enterHome(); return; }
        if (tree().ix.byId.get(id)?.level === 'building') { if (inside === id) buildingAgain(); else enterBuilding(id); return; }
        if (!buildingsUnder(tree().ix, id).length && siteFromAbove(id)) return;
        openPremise(id, { exact: false });
      },
      name: (id) => {
        if (id === HOME_SITE) { enterHome(); return; }
        if (tree().ix.byId.get(id)?.level !== 'building') { openPremise(id, { exact: false }); return; }
        sheetFor(id);
        if (inside !== id) enterBuilding(id);
      },
      again: (site) => { if (site === atSite) { foldSite(); } },
      stop: (site) => {
        if (site !== atSite) {
          facing = siteAngle().bearing;
          const keep = inside && siteOfBuilding(inside) === site ? inside : '';
          arrive(site);
          if (keep) { inside = keep; openBuildings = new Set([keep]); }
        }
        atSite = site; layer.classList.toggle('wm-at-site', Boolean(site)); standAt(site); paint();
        tellStop();
        if (site && wanted) { const id = wanted; wanted = ''; if (openItem !== id) pressTree('item', id); } },
      land: (lat, lon) => {
        const t = tableNow();
        if (!t || !ground || ground.at() || goUp()) return;
        const key = admin.landKey(t, ground.frame(), lat, lon);
        if (key && admin.underTop(t, key, topStop()?.key || '', shownSites)) goFrame(key);
      },
      post: (id) => { const n = (A.DATA?.nodes || []).find((x) => x?.id === id); if (n) showCard(n); },
      lands: () => Boolean(tableNow()),
      out: () => goBack(),
      turn: (on) => dressColumn(on),
      turned: (bearing) => { facing = bearing; if (atSite && unfolded === atSite) paint(); },
      real: (hits) => {
        let changed = false;
        for (const h of hits) {
          const had = found.get(h.id);
          if (h.shape) {
            if (had?.key !== h.key || had.shape.id !== h.shape.id) { found.set(h.id, { key: h.key, shape: h.shape }); changed = true; }
            else if (String(had.shape.kin || '') !== String(h.shape.kin || '')) { found.set(h.id, { key: h.key, shape: { ...had.shape, kin: h.shape.kin } }); changed = true; }
          } else if (had) { found.delete(h.id); changed = true; }
        }
        if (changed) { keepFound(); boxed = ''; paint(); }
      },
    },
  }).then((g) => {
    if (!g) { groundFailed = true; paint(); return; }
    ground = g;
    let stored = null;
    try { stored = localStorage.getItem(HIDDEN_KEY); } catch {   }
    const hidden = hiddenFrom(stored);
    for (const id of TILE_LAYERS) if (hidden.has(id)) ground.shown(id, false);
    layer.classList.add('wm-live');
    paint();
  });
}

let fanned = '';
let unfolded = '';
function fanFor(site, style = '') {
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

function emptySiteNote(sites) {
  const here = ground?.at() || fanned;
  const s = here ? sites.find((x) => x.id === here && !x.implied && !x.count) : null;
  if (!s) return '';
  const { count } = looseToSite(A.DATA, s.id);
  if (!count) return '';
  const them = count === 1 ? '1 host on this map stands' : `${count} hosts on this map stand`;
  const act = mayEditMap()
    ? ` <button type="button" class="wm-fan-open wm-put" data-put-site="${esc(s.id)}">Put ${count === 1 ? 'it' : 'them'} at ${esc(s.name)} ›</button>`
    : ' Someone who may edit the map can put them at a site.';
  return `<p class="wm-note wm-note-empty">${esc(s.name)} holds no hosts: ${them} in no premise, ` +
    `and with more than one site Atlas does not guess which holds them.${act}</p>`;
}
async function putAtSite(btn) {
  const id = btn.dataset.putSite;
  const site = (A.DATA?.premises || []).find((p) => p && p.id === id);
  if (!site || !looseToSite(A.DATA, id).ops.length) return;
  btn.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const fresh = looseToSite(Editor.data, id);
    if (!fresh.ops.length) { paint(); return; }
    await Editor.apply(fresh.ops, `${fresh.count} ${fresh.count === 1 ? 'host' : 'hosts'} in no premise put at ${site.name || id} (3D map)`);
    A.showToast?.(`${fresh.count} ${fresh.count === 1 ? 'host stands' : 'hosts stand'} at ${site.name || id} now.`);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
    btn.disabled = false;
  }
}

let painting = false, paintAgain = false;
let paintCapped = false;
function paint() {
  if (painting) { paintAgain = true; return; }
  for (let round = 0; round < 4; round++) {
    paintAgain = false;
    painting = true;
    try { paintOnce(); } finally { painting = false; }
    if (!paintAgain) return;
  }
  if (!paintCapped) {
    paintCapped = true;
    console.warn('worldmap: four paints in a row each asked for another; the map is left as the last one drew it');
  }
}

function paintOnce() {
  if (!layer) return;
  const { ix, where } = tree();
  const real = ix.size ? worldSites(ix, where, A.DATA?.nodes, heardOf) : [];
  const home = real.length ? null : impliedSite(A.DATA, zone, heardOf);
  if (!home) inHome = false;
  const sites = home ? [home] : real;
  const can = Boolean(A.DATA) && groundSeen(A.DATA) === 'world' && (A.VIEW === 'map' || overviewLayered()) && !A.PHONE;
  const cl = document.body.classList;
  const scope = premiseScope();
  if (can && scope && !converting && !groundFailed && !A.inRegion?.() &&
      ix.byId.get(scope)?.level === 'building' && real.some((x) => x.id === siteOfBuilding(scope))) {
    converting = true;
    try { openPremise('', { exact: true }); } finally { converting = false; }
    enterBuilding(scope);
    return;
  }
  if (can && scope && !converting && !groundFailed && !A.inRegion?.() &&
      ix.byId.get(scope)?.level === 'site' && buildingsUnder(ix, scope).length && real.some((x) => x.id === scope)) {
    converting = true;
    try { openPremise('', { exact: true }); } finally { converting = false; }
    fanned = ''; inHome = false;
    if (!ground || ground.at() !== scope) { arrive(scope); atSite = ''; wantSite = scope; }
    paint();
    return;
  }
  if (cardHere && !A.cardOpen?.()) { cardHere = false; openItem = ''; }
  standHome(can && home ? home.name : '', inHome);
  const on = can && !inHome && !premiseScope() && !A.inRegion?.() &&
    !cl.contains('in-sky') && !cl.contains('depths') && !(A.cardOpen?.() && !cardHere);
  dressCard(on && cardHere, () => cardHere);
  const couldBefore = document.body.classList.contains('world-can');
  document.body.classList.toggle('world-can', can && !premiseScope());
  document.body.classList.toggle('world-under', can && Boolean(premiseScope() || A.inRegion?.()));
  const was = !layer.hidden;
  layer.hidden = !on;
  if (!on) sayHung();
  if (on && !was) retell = true;
  document.body.classList.toggle('wm-above', on && Boolean(ground) && Boolean(above) && ground.at() === above && !buildingsUnder(ix, above).length);
  if (A.DATA) document.body.classList.remove('world-first');
  document.body.classList.toggle('world-open', on);
  if (was !== on || couldBefore !== (can && !premiseScope())) dispatchEvent(new CustomEvent('atlas:world', { detail: { open: on } }));
  const flat = parts();
  dressColumn();
  if (!on) { fanned = ''; standIn(''); standAt(''); flat.replaceChildren(); return; }
  standAt(ground ? atSite : '');
  standIn(ground && inside && siteOfBuilding(inside) === atSite ? inside : '');
  if (fanned && !sites.some((s) => s.id === fanned)) fanned = '';
  if (uncharted()) { flat.replaceChildren(); return; }
  startGround();
  if (!ground && !groundFailed && !groundLate) { flat.replaceChildren(); return; }

  let fit = fitSites(sites, innerWidth, innerHeight, room());
  let sides = labelSides(fit.points);
  const NAME_ROOM = 300;
  if (sides.some((s) => s.side === 'left' && fit.points.find((p) => p.id === s.id).x < NAME_ROOM)) {
    fit = fitSites(sites, innerWidth, innerHeight, { ...room(), left: Math.min(NAME_ROOM, innerWidth / 2 - 40) });
    sides = labelSides(fit.points);
  }
  const at = new Map(fit.points.map((p) => [p.id, p]));
  const side = new Map(sides.map((s) => [s.id, s.side]));
  const lines = fit.lines.map((l) => (l.axis === 'lon'
    ? `<line x1="${l.at.toFixed(1)}" y1="0" x2="${l.at.toFixed(1)}" y2="${innerHeight}"/>`
    : `<line x1="0" y1="${l.at.toFixed(1)}" x2="${innerWidth}" y2="${l.at.toFixed(1)}"/>`)).join('');
  const ticks = fit.lines.map((l) => (l.axis === 'lon'
    ? `<text x="${(l.at + 4).toFixed(1)}" y="${innerHeight - 34}">${esc(degreeLabel('lon', l.deg))}</text>`
    : `<text x="${innerWidth - 8}" y="${(l.at - 4).toFixed(1)}" text-anchor="end">${esc(degreeLabel('lat', l.deg))}</text>`)).join('');
  const marks = sites.map((s) => {
    const p = at.get(s.id);
    const what = siteWhat(s);
    return `<button type="button" class="wm-site wm-${side.get(s.id)}${s.state ? ` wm-${s.state}` : ''}${s.kind === 'datacenter' ? ' wm-dc' : ''}" data-site="${esc(s.id)}"` +
      ` style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px"` +
      ` title="${esc(s.address || s.name)}" aria-expanded="${fanned === s.id}"` +
      ` aria-label="${esc(`${s.name}: ${what.join(', ')}.${tagSentence(s.id, A.signalsFeed)} ${fanned === s.id ? 'Press to open it.' : 'Press to see what it shows first.'}`)}">` +
      '<span class="wm-mark" aria-hidden="true"></span>' +
      `<span class="wm-text"><span class="wm-name">${esc(s.name)}</span>` +
      `<span class="wm-n">${esc(what.join(' · '))}</span>${tagHTML(s.id, A.signalsFeed)}</span></button>`;
  }).join('');
  const missing = sitesWithout(ix);
  const plain = groundFailed
    ? '<p class="wm-note wm-note-plain">This browser could not start the street map (it needs WebGL 2, which is off or blocked here), ' +
      'so the sites stand on a plain grid. Everything still opens as usual.</p>' : '';
  const note = plain + (home
    ? '<p class="wm-note">This map has no site with coordinates yet, so it stands at a spot picked for it. ' +
      'Give a site its latitude and longitude under MAP EDITOR, Premises, to put it where it is.</p>'
    : !sites.length && !missing
    ? '<p class="wm-note">No site is on the world yet. Add one, with its latitude and longitude, under MAP EDITOR, Premises. ' +
      'Hosts with no site are not drawn here: to see them on a picture, set that under MAP EDITOR, The map.</p>'
    : missing
      ? `<p class="wm-note">${missing} ${missing === 1 ? 'site has' : 'sites have'} no coordinates yet, and ${missing === 1 ? 'is' : 'are'} not drawn here. ` +
        'Find them under Premises, in the Index.</p>' : '');
  const globe = globeApplies(sites);
  shownSites = sites; shownGlobe = globe;
  if (globe && ground) askTable();
  if (retell && ground) { retell = false; toldStop = ''; tellStop(); }
  const nets = netBundles(ix, where, A.DATA, sites, heardOf), joined = linksShown() && !onFloor() ? nets.bundles : [];
  showNetKey('world', keyFor(nets, joined));
  const emptyNote = emptySiteNote(sites);
  const linkLines = joined.map((l) => {
    const a = at.get(l.a), b = at.get(l.b);
    return a && b ? `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>` : '';
  }).join('');
  const netNote = netOn && !onFloor() && !joined.some((l) => !l.way) && sites.length > 1
    ? '<p class="wm-note wm-note-net">No route on this map joins one site to another.</p>' : '';
  flat.innerHTML =
    `<svg class="wm-ground" width="${innerWidth}" height="${innerHeight}" aria-hidden="true"><g class="wm-lines">${lines}</g>` +
    `<g class="wm-ticks">${ticks}</g></svg>` +
    (linkLines ? `<svg class="wm-links" width="${innerWidth}" height="${innerHeight}" aria-hidden="true">${linkLines}</svg>` : '') +
    `${marks}${note}${netNote}${emptyNote}` +
    (() => {
      const s = ground ? null : sites.find((x) => x.id === fanned);
      if (!s) return '';
      const p = at.get(s.id);
      const left = side.get(s.id) === 'left';
      return fanFor(s, ` style="top:${(p.y + 30).toFixed(1)}px;${left ? `right:${(innerWidth - p.x + 14).toFixed(1)}px` : `left:${(p.x + 14).toFixed(1)}px`}"`);
    })();
  if (ground) {
    ground.resize();
    const watch = watchNow();
    ground.update(sites.map((s) => {
      const what = siteWhat(s);
      return { ...s, what: what.join(' · '), say: `${s.name}: ${what.join(', ')}.${tagSentence(s.id, A.signalsFeed)} Press to go down to it.`,
        watch: s.implied ? '' : siteWatch(watch, ix, where, s.id),
        kev: !s.implied && siteKev(ix, where, s.id),
        direct: Boolean(s.implied), blocks: s.implied ? [] : blocksOf(ix, s), frame: siteFrame(s, sites) };
    }), siteBounds(sites), { globe, top: topStop(), asking: tableDue && !wantSite && !inside && spreadKm(sites) < ONE_COUNTRY_KM });
    if (wantSite) {
      const to = wantSite; wantSite = '';
      if (ground.at() !== to && sites.some((x) => x.id === to)) { ground.toSite(to); return; }
    }
    if (inside && ground.at() !== siteOfBuilding(inside)) {
      if (sites.some((x) => x.id === siteOfBuilding(inside))) { ground.toSite(siteOfBuilding(inside)); return; }
      inside = ''; boxed = '';
    }
    const waited = Boolean(atSite) && heldAt === atSite;
    const spec = holdTree() ? null : coreSpec(sites, nets);
    ground.core(spec, pressTree, { still: waited });
    if (inside && spec?.box && boxed !== inside) { boxed = inside; ground.toBox(spec.box); }
    // At a site its own links are drawn from the building they leave by, so they are not drawn twice.
    wired = { ...nets, bundles: joined.filter((b) => !atSite || (b.a !== atSite && b.b !== atSite)), globe };
    drawWires();
  }
  paintFoot();
  paintPick();
}

let wired = null, looked = '';
function drawWires() {
  if (!ground || !wired) return;
  if (!atGlobeStop()) looked = '';
  const zone = netFocus();
  ground.links(wired, wired.globe, (b) => {
    const mine = Boolean(looked) && (b.a === looked || b.b === looked);
    return { zone: looked ? '' : zone, fan: mine, faint: Boolean(looked) && !mine };
  });
}
function keyFor(nets, joined) {
  if (!linksShown()) return null;
  if (atGlobeStop()) return joined.length ? nets.key : null;
  const at = ground?.at();
  if (!at) return null;
  if (onFloor()) {
    const held = new Set((A.DATA?.nodes || []).filter((n) => n?.id && under(tree().ix, tree().where.get(n.id), inside || at)).map((n) => n.zone));
    return { kinds: [], nets: (A.DATA?.zones || []).filter((z) => held.has(z?.id)).map((z) => ({ id: z.id, name: z.name || z.id, hue: z.net_hue || z.hue || '' })) };
  }
  const mine = nets.bundles.filter((b) => b.a === at || b.b === at), carried = new Set(mine.flatMap((b) => b.strands.map((s) => s.id)));
  return { kinds: kindsOf(mine), nets: nets.key.nets.filter((n) => carried.has(n.id)) };
}
function lookAt(id) { if (id !== looked) { looked = id; drawWires(); } }
for (const [ev, on] of [['pointerover', true], ['focusin', true], ['pointerout', false], ['focusout', false]]) {
  layer?.addEventListener(ev, (e) => {
    const id = e.target.closest?.('.wm-pin')?.dataset.pin;
    if (id && (!on || atGlobeStop())) lookAt(on ? id : '');
  });
}
addEventListener(NET_FOCUS, () => paint());

layer?.addEventListener('click', (e) => {
  const item = e.target.closest('[data-fan-node]');
  if (item) {
    const n = (A.DATA?.nodes || []).find((x) => x && x.id === item.dataset.fanNode);
    if (n) { showCard(n); paint(); }
    return;
  }
  const open = e.target.closest('[data-open-site]');
  if (open) { openPremise(open.dataset.openSite); return; }
  const put = e.target.closest('[data-put-site]');
  if (put) { putAtSite(put); return; }
  const site = e.target.closest('[data-site]');
  if (site?.dataset.site === HOME_SITE) { enterHome(); return; }
  if (site) {
    if (fanned === site.dataset.site) { fanned = ''; paint(); return; }
    fanned = site.dataset.site;
    paint();
    layer.querySelector('.wm-fan button')?.focus({ preventScroll: true });
    return;
  }
  if (fanned && !e.target.closest('.wm-fan')) { fanned = ''; paint(); return; }
  if (!ground?.at() || dragged || e.detail > 1 || e.target.closest('.wm-fan, button, a')) return;
  if (cardHere && A.cardOpen?.()) { shutCard(); paint(); } else goBack();
});
let downAt = null, dragged = false;
layer?.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; dragged = false; }, true);
layer?.addEventListener('pointerup', (e) => {
  dragged = Boolean(downAt) && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6;
  downAt = null;
}, true);
function foldSite() {
  shutCard();
  openBuildings = new Set(); openFolds = noFolds();
  unfolded = unfolded === atSite ? '' : atSite;
  paint();
}
addEventListener('atlas:site-crumb', (e) => {
  const id = String(e.detail?.id || '');
  if (!ground || groundFailed || A.PHONE || groundSeen(A.DATA) !== 'world') return;
  const { ix } = tree();
  if (ix.byId.get(id)?.level === 'floor') { shutCard(); lingerToPlan(); return; }
  if (ix.byId.get(id)?.level !== 'site') return;
  e.preventDefault();
  openPremise('', { exact: true });
  fanned = ''; inHome = false;
  arrive(id);
  atSite = '';
  ground.toSite(id);
  paint();
});
addEventListener('atlas:premise-out', (e) => {
  if (A.PHONE || groundFailed || groundSeen(A.DATA) !== 'world') return;
  const { ix } = tree();
  const id = String(e.detail?.id || '');
  const b = lineage(ix, id).find((x) => ix.byId.get(x)?.level === 'building');
  if (!b || b === id) return;
  e.preventDefault();
  openPremise(b, { exact: true });
});
addEventListener('atlas:scene-place', (e) => {
  const key = String(e.detail?.place || '');
  if (!key.startsWith('@') || !ground || groundFailed || layer.hidden) return;
  const { ix } = tree();
  const site = lineage(ix, key.slice(1))[0];
  if (!site || ix.byId.get(site)?.level !== 'site' || site === ground.at()) return;
  fanned = ''; inHome = false;
  ground.toSite(site);
});
let wanted = '';
addEventListener('atlas:find-node', (e) => {
  const id = String(e.detail?.id || '');
  if (!id || !ground || groundFailed || A.PHONE || groundSeen(A.DATA) !== 'world') return;
  const { ix, where } = tree();
  const site = lineage(ix, where.get(id))[0];
  if (!site || ix.byId.get(site)?.level !== 'site') return;
  e.preventDefault();
  if (A.VIEW !== 'map') A.setView?.('map', { remember: true });
  if (premiseScope()) openPremise('', { exact: true });
  if (!cardHere || inside || above || atSite !== site || openItem === id) shutCard();
  fanned = ''; inHome = false;
  if ((inside || above) && atSite === site) { ringAgain(site); pressTree('item', id); return; }
  inside = ''; boxed = '';
  if (ground.at() === site && atSite === site) { pressTree('item', id); return; }
  wanted = id;
  atSite = '';
  paint();
  ground.toSite(site);
});
addEventListener('atlas:watch', () => paint());
addEventListener('atlas:kev', () => paint());
addEventListener('atlas:devices', () => paint());
const netAt = () => (atGlobeStop() ? 'globe' : onFloor() ? 'floor' : 'site');
const looksDown = () => netAt() === 'site' && Boolean(ground?.at()) && shownSites.length === 1 && buildingsUnder(tree().ix, ground.at()).length < 2;
function setNet(where, on) { if (where === 'globe') globeLinksOff = !on; else if (where === 'floor') floorNet = on; else netOn = on; }
let lent = 'site';
addEventListener('atlas:world-net', (e) => {
  const want = e.detail?.want; if (want) lent = netAt();
  if (want !== undefined) setNet(lent, want); else if (looksDown()) { floorNet = true; flip(); } else setNet(netAt(), !linksShown());
  paint(); dispatchEvent(new CustomEvent('atlas:world', { detail: { open: !layer.hidden } })); });
let turnOn = false;
const dressTilt = tiltButton($('btn-tilt'), {
  state: () => ({ site: Boolean(ground?.at()), above: fromAbove(), now: ground?.angle() }), flip,
  changed: () => { if (ground?.at() && !fromAbove()) ringAgain(ground.at()); },
});
function dressColumn(turning) {
  if (turning !== undefined) turnOn = turning;
  const world = Boolean(layer && !layer.hidden);
  const net = $('btn-net'), rot = $('btn-rotate');
  net?.classList.toggle('lit', world ? linksShown() : Boolean(A.netOn?.()));
  net?.setAttribute('title', !world ? 'Show the network layer (N)'
    : onFloor() ? `${linksShown() ? 'Hide' : 'Show'} the routes between hosts here`
    : looksDown() ? 'Look straight down on the routes between hosts here' : `${atGlobeStop() && linksShown() ? 'Hide' : 'Show'} the links between sites`);
  rot?.classList.toggle('lit', world && turnOn);
  dressTilt({ site: world && Boolean(ground?.at()), above: fromAbove() });
  for (const id of ['btn-zoom-in', 'btn-zoom-out', 'btn-rotate', 'btn-fit']) { const b = $(id); if (b) b.disabled = world && !ground; }
  rot?.setAttribute('aria-pressed', String(world && turnOn));
}
addEventListener('atlas:world-zoom', (e) => {
  if (!ground || layer.hidden) return;
  ground.zoomBy(Number(e.detail?.dir) || 1);
});
addEventListener('atlas:world-rotate', () => {
  if (!ground || layer.hidden) return;
  ground.turn();
});
const foot = { pick: $('med-foot-pick'), draw: $('med-foot-draw'), turn: $('med-foot-turn'), deg: $('med-foot-deg'),
  wide: $('med-foot-w'), deep: $('med-foot-d'),
  save: $('med-foot-save'), clear: $('med-foot-clear'), say: $('med-foot-say') };
let footBox = null, footOff = null, footFor = '', footDrag = null;
const FOOT_SAY = 'Pick a building and draw its box on the street map. Then drag the box to move it, set its width and depth, and turn it to lie along the real one. A box whose middle is on a building the street map knows lights that building in its place.';
const FOOT_MIN = 1, FOOT_MAX = 2000;
const showFoot = () => ground?.draft(footBox ? footprintRing(footBox) : null);
const footSec = foot.pick?.closest('.sp-sec');
const footKind = $('med-box-kind');
const footTools = $('med-foot-tools');
const footOut = () => document.body.classList.contains('editor-open') && Boolean(footSec) &&
  !footSec.classList.contains('closed') && footKind?.value === 'building';
footSec?.querySelector('.sp-sub')?.addEventListener('click', () => setTimeout(paintFoot, 0));
addEventListener('atlas:box-kind', () => paintFoot());
function footBuildings() {
  const { ix } = tree();
  return atSite ? (ix.children.get(atSite) || []).filter((p) => p.level === 'building') : [];
}
function paintFoot() {
  if (!foot.pick) return;
  const may = mayEditMap();
  const list = !layer.hidden && ground ? footBuildings() : [];
  const ready = may && list.length > 0;
  if (footTools) footTools.hidden = !ready;
  if (footFor !== atSite) { footFor = atSite; footBox = null; footOff?.(); footOff = null; ground?.draft(null); }
  const had = foot.pick.value;
  foot.pick.innerHTML = list.map((b) => `<option value="${esc(b.id)}">${esc(b.name || b.id)}</option>`).join('');
  if (list.some((b) => b.id === had)) foot.pick.value = had;
  const chosen = list.find((b) => b.id === foot.pick.value);
  if (!footBox && chosen && footprintOf(chosen)) footBox = footprintOf(chosen);
  foot.pick.disabled = !ready;
  foot.draw.disabled = !ready;
  foot.turn.disabled = !ready || !footBox;
  foot.save.disabled = !ready || !footBox;
  foot.clear.disabled = !ready || !chosen || !footprintOf(chosen);
  foot.turn.value = String(Math.round(footBox?.turn || 0));
  foot.deg.textContent = `${foot.turn.value}°`;
  for (const [el, v] of [[foot.wide, footBox?.w], [foot.deep, footBox?.d]]) {
    if (!el) continue;
    el.disabled = !ready || !footBox;
    if (document.activeElement !== el) el.value = footBox ? String(Math.round(v * 10) / 10) : '';
  }
  const editing = ready && footOut();
  if (!footOff) ground?.draft(editing && footBox ? footprintRing(footBox) : null);
  if (ground && !footDrag) {
    const held = () => footBox && !footOff && footOut();
    footDrag = ground.dragBox(() => (held() ? footprintRing(footBox) : null), (dLon, dLat) => {
      footBox = { ...footBox, lon: footBox.lon + dLon, lat: footBox.lat + dLat };
      showFoot();
    });
  }
  foot.say.textContent = !may ? 'Off here: it needs an admin, on an Atlas that takes changes.'
    : layer.hidden || !ground ? 'Building boxes are drawn on the world map\'s street view, which is not up now.'
      : !atSite ? 'On the world map, press a site to go down to it. Then pick one of its buildings here and draw its box.'
        : !list.length ? 'This site has no building yet. Add one under Premises.'
          : FOOT_SAY;
}
foot.pick?.addEventListener('change', () => { footBox = null; ground?.draft(null); paintFoot(); });
foot.draw?.addEventListener('click', () => {
  if (!ground || foot.draw.disabled) return;
  footOff?.();
  foot.say.textContent = 'Drag from one corner of the building to the opposite one.';
  footOff = ground.drawBox((a, b) => {
    footOff = null;
    footBox = a && b ? boxFromCorners(a, b) : footBox;
    paintFoot();
    foot.turn.focus({ preventScroll: true });
  });
});
foot.turn?.addEventListener('input', () => {
  if (!footBox) return;
  footBox = { ...footBox, turn: Number(foot.turn.value) || 0 };
  foot.deg.textContent = `${foot.turn.value}°`;
  showFoot();
});
for (const [el, key] of [[foot.wide, 'w'], [foot.deep, 'd']]) {
  el?.addEventListener('input', () => {
    const v = Number(el.value);
    if (!footBox || !Number.isFinite(v) || v < FOOT_MIN || v > FOOT_MAX) return;
    footBox = { ...footBox, [key]: v };
    showFoot();
  });
  el?.addEventListener('change', paintFoot);
}
async function saveFoot(body, said) {
  const id = foot.pick.value;
  if (!id) return;
  foot.save.disabled = true; foot.clear.disabled = true;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    await Editor.apply([{ op: 'upsert', section: 'premises', id, body }], `${said} (MAP EDITOR)`);
    footBox = null;
    ground?.draft(null);
    A.showToast?.(said.replace(/^./, (c) => c.toUpperCase()) + '.');
  } catch (err) {
    foot.say.textContent = `Not saved: ${err.message || err}`;
  } finally {
    paintFoot();
  }
}
foot.save?.addEventListener('click', () => { if (footBox) saveFoot(footprintFields(footBox), 'the building\'s box is saved'); });
foot.clear?.addEventListener('click', () => saveFoot(
  { foot_lat: null, foot_lon: null, foot_w: null, foot_d: null, foot_turn: null }, 'the building\'s box is removed'));
addEventListener('atlas:map-editor-state', paintFoot);

const pick = { row: $('med-pick'), go: $('med-pick-go'), say: $('med-pick-say') };
let pickOff = null;
const PICK_SAY = 'Pick the building, then press your building on the street map: the site stands on it, and that building is lit in its place, at its own size. Escape calls it off.';
function pickSite() {
  const { ix, where } = tree();
  const sites = ix.size ? worldSites(ix, where, A.DATA?.nodes, heardOf) : [];
  return sites.find((s) => s.id === atSite) || (sites.length === 1 ? sites[0] : null);
}
function paintPick() {
  if (!pick.row || !pick.go || !pick.say) return;
  const show = mayEditMap() && Boolean(ground) && !layer.hidden && document.body.dataset.worldTiles === '1';
  pick.row.hidden = !show;
  pick.say.hidden = !show;
  if (!show) { pickOff?.(); pickOff = null; return; }
  if (pickOff || pick.say.dataset.busy) return;
  const s = pickSite();
  pick.go.disabled = !s;
  pick.say.textContent = s ? PICK_SAY : 'On the world map, press a site to go down to it, then pick its building here.';
}
pick.go?.addEventListener('click', () => {
  const s = pickSite();
  if (!ground || !s || pick.go.disabled) return;
  pickOff?.();
  pick.go.disabled = true;
  pick.say.textContent = `Press ${s.name}'s building on the street map. Escape calls it off.`;
  pickOff = ground.pickBuilding([s.lon, s.lat], async (pt) => {
    pickOff = null;
    if (!pt) { paintPick(); return; }
    const body = { lat: Math.round(pt[1] * 1e6) / 1e6, lon: Math.round(pt[0] * 1e6) / 1e6 };
    pick.say.dataset.busy = '1';
    pick.say.textContent = 'Standing the site on it…';
    try {
      const { Editor } = await import('./editor/index.js');
      await Editor.load();
      await Editor.apply([{ op: 'upsert', section: 'premises', id: s.id, body }], `${s.name} stood on its building (MAP EDITOR)`);
      A.showToast?.(`${s.name} stands on its building now.`);
      delete pick.say.dataset.busy;
      if (ground) ringAgain(s.id);
      paintPick();
    } catch (err) {
      delete pick.say.dataset.busy;
      pick.say.textContent = `Not saved: ${err.message || err}`;
      pick.go.disabled = false;
    }
  }, () => { pick.say.textContent = 'That is bare ground. Press a building, or Escape to call it off.'; });
});
addEventListener('atlas:map-editor-state', paintPick);
addEventListener('atlas:ground-seen', () => { paint(); A.measureWorld?.(); });

addEventListener('atlas:top', () => {
  fanned = ''; inHome = false;
  arrive('');
  atSite = '';
  if (ground) ground.toAll(); else paint();
});
addEventListener('atlas:admin-stop', (e) => {
  if (!ground || groundFailed || !layer || layer.hidden || !tableNow()) return;
  toldStop = '';
  const key = String(e.detail?.key || '');
  if (key) { goFrame(key); return; }
  fanned = ''; inHome = false;
  arrive('');
  ground.toAll();
});

for (const ev of ['atlas:data', 'atlas:premise', 'atlas:view', TAGS_CHANGED, 'resize']) addEventListener(ev, paint);
let asideWas = '';
const aside = () => ['region-open', 'in-sky', 'depths'].filter((c) => document.body.classList.contains(c)).join(' ') +
  (A.cardOpen?.() ? ' card' : '');
const watch = new MutationObserver(() => {
  const now = aside();
  if (now !== asideWas) { asideWas = now; paint(); }
});
watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
if ($('card')) watch.observe($('card'), { attributes: true, attributeFilter: ['class'] });
setInterval(() => { if (!document.hidden && (document.body.classList.contains('world-can'))) paint(); }, 15000);
if (A.DATA) paint();

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.body.classList.contains('world-open')) return;
  if (pickOff) {
    e.preventDefault();
    e.stopImmediatePropagation();
    pickOff();
    pickOff = null;
    paintPick();
    return;
  }
  if (A.sceneOpen || A.cardOpen?.() || document.getElementById('palette')?.classList.contains('open')
    || document.querySelector('.ov-up-detail') || document.body.classList.contains('ov-band-up')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .pm-menu')) return;
  const took = dressTilt.shut() || goBack();
  if (!took && !fanned) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (took) return;
  const was = fanned;
  fanned = '';
  paint();
  layer.querySelector(`[data-site="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
}, true);

addEventListener('atlas:world-layer', (e) => ground?.shown(e.detail.id, e.detail.on));

addEventListener('atlas:site-2d', (e) => {
  const id = String(e.detail?.id || '');
  if (!id || !tree().ix.byId.has(id)) return;
  shutCard();
  openPremise(id, { exact: true });
});
