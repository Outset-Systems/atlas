import { devOf } from './rail-model.js';
import { M_PER_DEG, SITE_VIEW, blockHead, buildingItems, coreLayout, wanLine } from './worldmap-model.js';
import { hangSpots } from './worldmap-hearts.js';
import { ROUND, hubPlate, nearness, onGround, onScreen, plate, ringRadius } from './worldmap-ring.js';

const PX = 2;
const RING_GAP = 85, SVC_W = 200, HEAD_GAP = 75, FIRST = 150;
const OPEN_ZOOM = 0.8;
const LONE_ZOOM = 0.6;
const DEEP = 1.7;

export function treeLayout(site, split, { open = new Set(), item = '', services = [], heads = {}, roofs = {}, names = {}, via = null, vh = 900, mid = null, aside = 0, room = Infinity } = {}, view = SITE_VIEW) {
  const near = Boolean(split?.groups && split.groups.some((g) => open.has(g.id) && g.items.length));
  const lone = !split?.groups && Boolean(split?.loose?.length);
  const zoom = view.zoom + (near ? OPEN_ZOOM : lone ? LONE_ZOOM : 0);
  const { mpp, spot } = coreLayout(site, [], { ...view, zoom });
  const b = (view.bearing * Math.PI) / 180;
  const mLon = M_PER_DEG * Math.cos((site.lat * Math.PI) / 180) || 1;
  const local = (ll) => {
    const east = (ll[0] - site.lon) * mLon, north = (ll[1] - site.lat) * M_PER_DEG;
    return [(east * Math.cos(b) - north * Math.sin(b)) / mpp, (east * Math.sin(b) + north * Math.cos(b)) / mpp];
  };
  const wides = {};
  const nodes = [], stems = [], hoops = [], at = { site: spot(0, 0) }, xy = { site: [0, 0] };
  const put = (cell, x, fwd, stem = true) => {
    at[cell.key] = spot(x, fwd);
    xy[cell.key] = [x, fwd];
    nodes.push({ key: cell.key, kind: cell.kind, id: cell.id, name: cell.name, parent: cell.parent && (stem || cell.kind === 'item') ? cell.parent : '', ...(cell.near ? { near: cell.near } : {}) });
    if (stem && cell.parent) stems.push([cell.parent, cell.key]);
  };
  const ring = (list, key, hubBox) => {
    const [cx, cf] = xy[key];
    const things = [0, 1, 2].flatMap((t) => list.filter((n) => n.tier === t)).concat(list.filter((n) => ![0, 1, 2].includes(n.tier)));
    const plates = things.map((n) => plate(n.name, n.device || n.role || ''));
    things.forEach((n, i) => { wides[`n:${n.id}`] = plates[i].w; });
    const radii = new Map();
    const radius = (o) => { if (!radii.has(o)) radii.set(o, ringRadius(plates, hubBox, o)); return radii.get(o); };
    const [ex, ef] = mid ? [mid[0] - aside / PX, mid[1]] : [cx, cf];
    const [mx, my] = onScreen((cx - ex) * PX, (cf - ef) * PX, view.pitch, vh);
    const slot = (t, r) => {
      const [x, f] = onGround(mx + r * Math.sin(t), my + r * ROUND * Math.cos(t), view.pitch, vh);
      return [ex + x / PX, ef + f / PX];
    };
    const seen = ([x, f]) => {
      const [sx, sy] = onScreen((x - ex) * PX, (f - ef) * PX, view.pitch, vh);
      return [sx - mx, sy - my];
    };
    const others = Object.keys(xy).filter((k) => k.startsWith('b:') && k !== key).map((k) => seen(xy[k]));
    const clash = (t, r) => others.filter((q) => Math.abs(r * Math.sin(t) - q[0]) < 170 && Math.abs(r * ROUND * Math.cos(t) - q[1]) < 100).length;
    let turn = 0, r = radius(0), worst = Infinity;
    search: for (const k of [1, 1.3, 1.6, 2, 2.5, 3]) {
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9, 10, -10, 11, -11, 12]) {
        const o = (step * Math.PI) / 12;
        const n = things.reduce((sum, _, i) => sum + clash((i / things.length) * 2 * Math.PI + o, radius(o) * k), 0);
        if (n < worst) { worst = n; turn = o; r = radius(o) * k; }
        if (!n) break search;
      }
    }
    things.forEach((n, i) => {
      const t = (i / things.length) * 2 * Math.PI + turn;
      const [x, f] = slot(t, r);
      put({ key: `n:${n.id}`, id: n.id, name: n.name, kind: 'item', parent: key, near: Math.round(nearness(t) * 100) / 100 }, x, f, false);
    });
    if (things.length > 1) hoops.push(Array.from({ length: 73 }, (_, i) => spot(...slot((i / 72) * 2 * Math.PI, r))));
    const host = things.findIndex((n) => n.id === item);
    if (host < 0 || (!services.length && !via)) return;
    const box = (x, y, b, k = 1) => [x - (b.w * k) / 2 - 5, -y - 10 * k, x + (b.w * k) / 2 + 5, -y + (b.h - 8) * k + 4];
    const taken = things.map((n, i) => { const s = seen(xy[`n:${n.id}`]); return box(s[0], s[1], plates[i], nearness((i / things.length) * 2 * Math.PI + turn)); });
    if (hubBox) taken.push([-hubBox.w / 2, -hubBox.up, hubBox.w / 2, hubBox.down]);
    for (const q of others) taken.push(box(q[0], q[1], { w: 130, h: 58 }));
    const top = `n:${things[host].id}`, from = seen(xy[top]);
    const wide = (n) => { const b = plate(n.name, n.what || ''); return { ...b, w: Math.min(b.w, Math.max(SVC_W, plate(n.name).w)) }; };
    const cells = [...(via ? [{ ...via, kind: 'guest' }] : []), ...services].map((sv) => ({ w: wide(sv),
      cell: sv.kind === 'guest' ? { key: `n:${sv.id}`, id: sv.id, name: sv.name, kind: 'item' } : { key: `s:${services.indexOf(sv)}`, id: sv.key, name: sv.name, kind: 'service' } }));
    const spots = hangSpots(cells.map((c) => (x, y) => box(x, y, c.w)), { from, taken, host: taken[host], chained: Boolean(via), room,
      away: Math.atan2(from[0], from[1] / ROUND) || 0, high: vh / 2 - 54 - my, low: 64 - vh / 2 - my });
    cells.forEach(({ w, cell }, i) => {
      if (!spots[i]) return;
      const [r, f] = onGround(mx + spots[i][0], my + spots[i][1], view.pitch, vh);
      wides[cell.key] = w.w;
      put({ ...cell, parent: via && i ? `n:${via.id}` : top }, ex + r / PX, ef + f / PX);
    });
  };
  const roof = (id) => {
    const [x, f] = local(heads[id]);
    return [x, f + ((roofs[id] || 0) * Math.tan((view.pitch * Math.PI) / 180)) / mpp];
  };
  let hub = null;
  if (!split?.groups) {
    const own = Object.keys(heads).filter((id) => Array.isArray(heads[id]));
    if (lone && own.length === 1) {
      xy.site = roof(own[0]);
      at.site = spot(...xy.site);
      hub = { id: own[0], at: at.site };
    }
    ring(split?.loose || [], 'site', hub ? hubPlate(names[hub.id] || '') : null);
  } else {
    const cells = split.groups.map((g) => ({ g, box: Array.isArray(heads[g.id]) ? roof(g.id) : null }));
    const free = cells.filter((c) => !c.box);
    free.forEach((c, i) => { c.at = [(i - (free.length - 1) / 2) * HEAD_GAP, -FIRST]; });
    const boxed = cells.filter((c) => c.box).sort((p, q) => p.box[0] - q.box[0]);
    const got = [];
    boxed.forEach((c, i) => got.push(i ? Math.max(c.box[0], got[i - 1] + HEAD_GAP) : c.box[0]));
    const drift = got.length ? (got.reduce((a, v) => a + v, 0) - boxed.reduce((a, c) => a + c.box[0], 0)) / got.length : 0;
    boxed.forEach((c, i) => { c.at = [got[i] - drift, c.box[1]]; });
    for (const c of cells) {
      put({ key: `b:${c.g.id}`, id: c.g.id, name: c.g.name, kind: 'building', parent: 'site' }, c.at[0], c.at[1], !c.box);
    }
    if (split.loose.length) ring(split.loose, 'site', null);
    for (const c of cells) if (open.has(c.g.id)) ring(c.g.items, `b:${c.g.id}`, hubPlate(c.g.name, true));
  }
  return framed({ nodes, at, wides, stems, hoops, hub, mpp, spot, local, zoom }, Object.values(xy), mid);
}

function framed(lay, pts, stand) {
  const xs = pts.map((p) => p[0]), fs = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minF = Math.min(...fs), maxF = Math.max(...fs);
  const mid = stand || [(minX + maxX) / 2, (minF + maxF) / 2 - (maxF - minF) * 0.08 - 20];
  return { ...lay, mid, focus: lay.spot(mid[0], mid[1]), span: { w: maxX - minX + RING_GAP, d: maxF - minF } };
}

export function wanSpot(layout, from, to, taken = [], lens = [160, 220, 320, 470, 620]) {
  const clear = (ll) => {
    const [x, f] = layout.local(ll);
    const off = (q) => { const [qx, qf] = layout.local(q); return [Math.abs(x - qx) * PX, ((qf - f) * PX) / DEEP]; };
    return Object.values(layout.at).every((q) => { const [dx, dy] = off(q); return dx > 135 || dy < -65 || dy > 115; })
      && taken.every((q) => { const [dx, dy] = off(q); return dx > 210 || Math.abs(dy) > 34; });
  };
  let first = null;
  for (const len of lens) {
    const w = wanLine(from, to, layout, len);
    if (!first) first = w;
    if (clear(w.at)) return w;
  }
  return first;
}

export function treeFrame(layout, vw, vh, view = SITE_VIEW, { left = 0, right = 0, hold = false } = {}) {
  const room = Math.max(1, vw - left - right);
  const need = Math.max(1, (layout.span.w * PX * 1.2 + 300) / room, ((layout.span.d * PX) / DEEP * 1.1 + 220) / Math.max(1, vh));
  const base = layout.zoom ?? view.zoom;
  const zoom = hold ? base : Math.max(15, base - Math.log2(need));
  const aside = (left - right) / 2;
  const center = aside && layout.mid ? layout.spot(layout.mid[0] - (aside / PX) * 2 ** (base - zoom), layout.mid[1]) : layout.focus;
  return { center, focus: layout.focus, offset: [Math.round(aside), 0], zoom: Math.round(zoom * 100) / 100 };
}

const EDGE = 84;
function outOf(lay, vw, vh, pitch, { left = 0, right = 0 }) {
  const on = lay.nodes.map((n) => {
    const [x, f] = lay.local(lay.at[n.key]);
    return [...onScreen((x - lay.mid[0]) * PX + (left - right) / 2, (f - lay.mid[1]) * PX, pitch, vh), (lay.wides[n.key] || 0) / 2];
  });
  if (!on.length) return [0, 0];
  const into = (least, most) => (least > most ? (least + most) / 2 : Math.min(most, Math.max(least, 0)));
  const ys = on.map((p) => p[1]);
  const across = (list) => [Math.max(...list.map((p) => p[0] + p[2])) - (vw / 2 - Math.max(right, EDGE)), Math.min(...list.map((p) => p[0] - p[2])) + (vw / 2 - Math.max(left, EDGE))];
  const hung = new Set(lay.stems.flat()), first = on.filter((_, i) => hung.has(lay.nodes[i].key));
  const all = across(on), some = first.length && all[0] > all[1] ? across(first) : all;
  return [into(...some),
    into(Math.max(...ys) + 10 - (vh / 2 - 64), Math.min(...ys) - 54 + (vh / 2 - 10))];
}

export function treeFitted(site, split, ask, vw, vh, side = {}, view = SITE_VIEW) {
  const key = JSON.stringify([site.id, site.lat, site.lon, split, { ...ask, open: [...(ask.open || [])] }, vw, vh, side, view]);
  if (stood.key !== key) stood = { key, tree: fitTree(site, split, ask, vw, vh, side, view) };
  return stood.tree;
}
let stood = { key: '', tree: null };
function fitTree(site, split, ask, vw, vh, side, view) {
  const opts = { ...ask, vh, room: vw - Math.max(EDGE, side.left || 0) - Math.max(EDGE, side.right || 0) };
  const lay = treeLayout(site, split, opts, view);
  const frame = treeFrame(lay, vw, vh, view, side);
  const back = lay.zoom - frame.zoom;
  const settle = (l, o, v) => {
    let eyed = l;
    for (let i = 0, off = [0, 0]; i < 4 && (!i || Math.hypot(...off) > 1); i++) {
      const mid = [eyed.mid[0] + off[0] / PX, eyed.mid[1] + onGround(0, off[1], view.pitch, vh)[1] / PX];
      eyed = treeLayout(site, split, { ...o, mid, aside: ((side.left || 0) - (side.right || 0)) / 2 }, v);
      off = outOf(eyed, vw, vh, view.pitch, side);
    }
    return { lay: eyed, frame: treeFrame(eyed, vw, vh, view, { ...side, hold: true }) };
  };
  if (back <= 0.01) return settle(lay, opts, view);
  const at = { ...view, zoom: view.zoom - back };
  return settle(treeLayout(site, split, opts, at), opts, at);
}

export function aboveShows({ ix, where }, nodes, siteId, core, folds) {
  const own = (ix.children.get(siteId) || []).filter((p) => p.level === 'building');
  if (own.length > 1) return false;
  const held = new Set(buildingItems(ix, where, nodes, [], own[0]?.id || siteId, core).items.map((n) => n.id));
  return folds.every((n) => held.has(n.id));
}

export function waysOut(sites, core, split, lay, hues, nodes) {
  const zoneOf = new Map((nodes || []).filter((n) => n && n.id).map((n) => [n.id, n.zone]));
  const hueOf = (id) => hues.get(zoneOf.get(id)) || '';
  const spot = new Map(sites.map((x) => [x.id, [x.lon, x.lat]]));
  const foldOf = new Map([...(split.loose || []), ...(split.groups || []).flatMap((g) => g.items)].flatMap((n) => (n.folds || []).map((x) => [x.id, n.id])));
  const groupOf = new Map((split.groups || []).flatMap((g) => g.items.flatMap((n) => (n.folds || [n]).map((x) => [x.id, g]))));
  const anyBuilding = Object.keys(lay.at).find((k) => k.startsWith('b:'));
  const fromKey = (id) => (lay.at[`n:${id}`] ? `n:${id}` : lay.at[`n:${foldOf.get(id)}`] ? `n:${foldOf.get(id)}` : groupOf.has(id) && lay.at[`b:${groupOf.get(id).id}`] ? `b:${groupOf.get(id).id}` : anyBuilding || 'site');
  const wans = [], seenWan = new Set();
  for (const w of core.wan) {
    const from = fromKey(w.from);
    const k = `${from}\u0000${w.site || w.name}`;
    if (seenWan.has(k)) continue;
    seenWan.add(k);
    const drawn = wanSpot(lay, lay.at[from], w.site ? spot.get(w.site) : null, wans.map((x) => x.at));
    wans.push({ line: drawn.line, at: drawn.at, label: `WAN · ${w.name}`, hue: hueOf(w.to) || hueOf(w.from), from: w.from, to: w.to, site: w.site || '' });
  }
  return wans;
}

const REACH_M = 25;
export function wifiReach(s, core, split, blocks) {
  const heads = Object.fromEntries(blocks.map((f) => [f.properties.id, blockHead(f)]));
  const seen = new Map();
  for (const n of core.items.filter((x) => devOf(x.device) === 'ap')) {
    const g = (split.groups || []).find((x) => x.items.some((y) => y.id === n.id));
    const at = (g && heads[g.id]) || Object.values(heads)[0] || [s.lon, s.lat];
    const k = at.join(',');
    if (seen.has(k)) seen.get(k).names.push(n.name); else seen.set(k, { at, m: REACH_M, names: [n.name] });
  }
  return [...seen.values()];
}
