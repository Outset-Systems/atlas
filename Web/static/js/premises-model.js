
import { inRack, rackList } from './rack-model.js';
import { hashGet, hashWith } from './region-model.js';

export const LEVELS = ['site', 'building', 'floor', 'room', 'desk'];
const RANK = new Map(LEVELS.map((l, i) => [l, i]));
export const fold = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'room';
const byName = (a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), undefined,
  { numeric: true, sensitivity: 'base' });

export function premiseIndex(data) {
  const rows = (Array.isArray(data?.premises) ? data.premises : [])
    .filter((p) => p && typeof p.id === 'string' && p.id);
  const byId = new Map(rows.map((p) => [p.id, p]));
  const children = new Map(rows.map((p) => [p.id, []]));
  const tops = [];
  for (const p of rows) {
    const parent = typeof p.parent === 'string' && byId.has(p.parent) && p.parent !== p.id ? p.parent : null;
    (parent ? children.get(parent) : tops).push(p);
  }
  const sortKids = (list) => list.sort((a, b) => {
    const oa = Number.isFinite(a.order) ? a.order : null;
    const ob = Number.isFinite(b.order) ? b.order : null;
    if (oa !== null && ob !== null && oa !== ob) return oa - ob;
    if ((oa === null) !== (ob === null)) return oa === null ? 1 : -1;
    return byName(a, b);
  });
  for (const list of children.values()) sortKids(list);
  sortKids(tops);
  const parentOf = (id) => {
    const p = byId.get(id);
    return p && typeof p.parent === 'string' && byId.has(p.parent) && p.parent !== id ? p.parent : null;
  };
  return {
    byId, children, tops, parentOf,
    rank: (id) => RANK.get(byId.get(id)?.level) ?? LEVELS.length,
    get size() { return byId.size; },
  };
}

export function lineage(index, id) {
  const out = [];
  for (let at = id, hops = 0; at && index.byId.has(at) && hops < 16; hops++) {
    if (out.includes(at)) break;
    out.unshift(at);
    at = index.parentOf(at);
  }
  return out;
}

export function floorOf(index, id, { first = false } = {}) {
  const line = lineage(index, id), level = (x) => index.byId.get(x)?.level;
  const on = line.find((x) => level(x) === 'floor');
  if (on || !first) return on || '';
  const below = (x, want) => (index.children.get(x) || []).filter((p) => p.level === want);
  const home = line.find((x) => level(x) === 'building');
  const houses = home ? [{ id: home }] : line.length ? below(line.at(-1), 'building') : [];
  if (!home && line.length && below(line.at(-1), 'floor').length) return below(line.at(-1), 'floor')[0].id;
  return houses.map((b) => below(b.id, 'floor')[0]?.id).find(Boolean) || '';
}

export function under(index, id, scope) {
  if (!scope) return true;
  return !!id && lineage(index, id).includes(scope);
}

function nameMap(index) {
  const seen = new Map();
  for (const p of index.byId.values()) {
    const k = fold(p.name);
    if (!k) continue;
    seen.set(k, seen.has(k) ? null : p.id);
  }
  return seen;
}

export function premiseNamed(data, name) {
  const text = String(name ?? '');
  const ix = premiseIndex(data);
  if (/[›/]/.test(text)) {
    const want = text.split(/[›/]/).map(fold).filter(Boolean);
    if (!want.length) return null;
    const hits = [...ix.byId.keys()].filter((id) => {
      const line = lineage(ix, id).map((pid) => fold(ix.byId.get(pid)?.name));
      return line.length >= want.length && want.every((w, i) => line[line.length - want.length + i] === w);
    });
    return hits.length === 1 ? hits[0] : null;
  }
  const k = fold(text);
  return (k && nameMap(ix).get(k)) || null;
}

export function premisePaths(data, within = '') {
  const ix = premiseIndex(data);
  const out = [];
  const walk = (list, names) => {
    for (const p of list) {
      const here = [...names, p.name || p.id];
      if (p.level !== 'desk' || (within && under(ix, p.id, within))) out.push(here.join(' › '));
      if (names.length < 8) walk(ix.children.get(p.id) || [], here);
    }
  };
  walk(ix.tops, []);
  return out;
}

function sayer(index) {
  const named = nameMap(index);
  return (ref, text) => {
    if (typeof ref === 'string' && index.byId.has(ref)) return ref;
    const k = fold(text);
    return (k && named.get(k)) || null;
  };
}

export function rackPremises(data, index = premiseIndex(data)) {
  const out = new Map();
  if (!index.size) return out;
  const said = sayer(index);
  for (const r of Array.isArray(data?.racks) ? data.racks : []) {
    if (!r || typeof r.id !== 'string') continue;
    const at = said(r.premise, r.location);
    if (at) out.set(r.id, at);
  }
  return out;
}

export function premiseOf(data, index = premiseIndex(data)) {
  const out = new Map();
  if (!index.size) return out;
  const said = sayer(index);
  const nodes = (Array.isArray(data?.nodes) ? data.nodes : []).filter((n) => n && typeof n.id === 'string');

  const racks = rackList(Array.isArray(data?.racks) ? data.racks : [], '');
  const rackPremise = rackPremises(data, index);
  const racked = new Set();
  for (const section of [data?.rack, data?.rack_rear]) {
    for (const r of racks) {
      for (const slot of inRack(Array.isArray(section) ? section : [], racks, r.id)) {
        if (!slot || typeof slot.node !== 'string' || !slot.node || racked.has(slot.node)) continue;
        racked.add(slot.node);
        const at = rackPremise.get(r.id);
        if (at) out.set(slot.node, at);
      }
    }
  }
  const vms = Array.isArray(data?.vms) ? data.vms.filter((v) => v && typeof v.id === 'string') : [];
  const guests = new Set(vms.map((v) => v.id));
  for (const n of nodes) if (n.kind === 'vm') guests.add(n.id);
  for (const n of nodes) {
    if (racked.has(n.id) || guests.has(n.id)) continue;
    const at = said(n.premise, n.location);
    if (at) out.set(n.id, at);
  }
  const hostOf = new Map(vms.map((v) => [v.id, v.host]));
  for (const n of nodes) if (guests.has(n.id) && !hostOf.get(n.id) && n.parent) hostOf.set(n.id, n.parent);
  for (const id of guests) {
    let host = hostOf.get(id);
    for (let hops = 0; host && guests.has(host) && hops < 8; hops++) host = hostOf.get(host);
    if (host && out.has(host)) out.set(id, out.get(host));
  }
  return out;
}

export function atTheOnlySite(index, where, nodes) {
  const sites = index.tops.filter((p) => p.level === 'site');
  if (sites.length !== 1 || index.tops.length !== 1) return where;
  const loose = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string' && !where.has(n.id));
  if (!loose.length) return where;
  const out = new Map(where);
  for (const n of loose) out.set(n.id, sites[0].id);
  return out;
}

export function standsAt(data, index = premiseIndex(data)) {
  return atTheOnlySite(index, premiseOf(data, index), data?.nodes);
}

export function ownHolders(where) {
  return new Set(where.values());
}

export function descend(index, own, id) {
  let at = id;
  for (let hops = 0; at && hops < 16; hops++) {
    const kids = index.children.get(at) || [];
    if (kids.length !== 1 || own.has(at)) break;
    at = kids[0].id;
  }
  return at;
}

export const wouldDescend = (index, own, id) => !!id && descend(index, own, id) !== id;

export function leaveTo(index, own, id) {
  let at = index.parentOf(id);
  for (let hops = 0; at && hops < 16 && wouldDescend(index, own, at); hops++) at = index.parentOf(at);
  return at || null;
}

export function crumbs(index, own, id) {
  const line = lineage(index, id);
  const out = [];
  let held = [];
  line.forEach((pid, i) => {
    const p = index.byId.get(pid);
    const item = { id: pid, name: p.name || pid, level: p.level };
    const last = i === line.length - 1;
    const kids = index.children.get(pid) || [];
    if (!last && wouldDescend(index, own, pid) && kids[0]?.id === line[i + 1]) {
      held.push(item);
      return;
    }
    out.push({ ...item, skipped: held });
    held = [];
  });
  return out;
}

export const crumbLabel = (c) => [...c.skipped.map((s) => s.name), c.name].join(' · ');

export function fromLocations(data, siteName = 'Home', fallback = '') {
  if (premiseIndex(data).size) return [];
  const names = new Map();
  const note = (text) => {
    const shown = String(text ?? '').trim().replace(/\s+/g, ' ');
    const k = fold(shown);
    if (k && !names.has(k)) names.set(k, shown);
    return k;
  };
  const racks = (Array.isArray(data?.racks) ? data.racks : []).filter((r) => r && typeof r.id === 'string');
  const nodes = (Array.isArray(data?.nodes) ? data.nodes : []).filter((n) => n && typeof n.id === 'string');
  for (const r of racks) note(r.location || fallback);
  for (const n of nodes) if (n.location) note(n.location);
  if (!names.size) return [];
  const site = slug(siteName) || 'site';
  const used = new Set([site, ...racks.map((r) => r.id), ...nodes.map((n) => n.id)]);
  const idOf = new Map();
  for (const [k, shown] of names) {
    let id = `${site}-${slug(shown)}`;
    for (let i = 2; used.has(id); i++) id = `${site}-${slug(shown)}-${i}`;
    used.add(id);
    idOf.set(k, id);
  }
  const ops = [{ op: 'upsert', section: 'premises', id: site,
    body: { id: site, name: String(siteName).trim() || 'Home', level: 'site' } }];
  for (const [k, shown] of names) {
    ops.push({ op: 'upsert', section: 'premises', id: idOf.get(k),
      body: { id: idOf.get(k), name: shown, level: 'room', parent: site } });
  }
  for (const r of racks) {
    const room = idOf.get(fold(r.location || fallback));
    if (room && !r.premise) ops.push({ op: 'upsert', section: 'racks', id: r.id, body: { premise: room } });
  }
  for (const n of nodes) {
    if (!n.location || n.premise) continue;
    ops.push({ op: 'upsert', section: 'nodes', id: n.id, body: { premise: idOf.get(fold(n.location)) } });
  }
  return ops;
}


const HASH_KEY = 'premise';
export const premiseFromHash = (hash) => hashGet(hash, HASH_KEY);
export const hashWithPremise = (hash, id) => hashWith(hash, HASH_KEY, id);


export const ROOM_DEVICES = Object.freeze(new Set(['laptop', 'desktop', 'kiosk', 'printer', 'scanner',
  'mfp', 'phone', 'display', 'room-system', 'camera', 'iot']));

export const SHOWS = Object.freeze(['site', 'floor']);

export function showsByCollection(data) {
  const out = new Map();
  for (const c of Array.isArray(data?.collections) ? data.collections : []) {
    if (!c || !SHOWS.includes(c.shows)) continue;
    const places = Array.isArray(c.places) ? c.places : (typeof c.places === 'string' && c.places ? [c.places] : []);
    for (const id of places) if (typeof id === 'string' && !out.has(id)) out.set(id, c.shows);
  }
  return out;
}

export function levelOf(n, via = null) {
  if (SHOWS.includes(n?.shows)) return n.shows;
  const said = via?.get(n?.id);
  if (said) return said;
  return ROOM_DEVICES.has(n?.device) ? 'floor' : 'site';
}

export function manySites(index) {
  return index.tops.filter((p) => p.level === 'site').length >= 2;
}

export function hiddenAt(index, where, n, scope, via = null) {
  if (!n || !index.size) return false;
  const at = where.get(n.id);
  const floorish = levelOf(n, via) === 'floor';
  if (!scope) return Boolean(at) && (floorish || manySites(index));
  if (!under(index, at, scope)) return true;
  if (!floorish || at === scope) return false;
  const line = lineage(index, at);
  return line.slice(line.indexOf(scope) + 1).some((id) => index.byId.get(id)?.level === 'floor');
}

const CAST = [
  ['gateways', 'Gateways', ['router', 'firewall']],
  ['switching', 'Switches and wireless', ['switch', 'ap']],
  ['servers', 'Servers and storage', ['server', 'storage']],
  ['desks', 'Laptops and desktops', ['laptop', 'desktop', 'kiosk', 'phone']],
  ['printing', 'Printers and scanners', ['printer', 'scanner', 'mfp']],
  ['rooms', 'Screens, cameras and sensors', ['display', 'room-system', 'camera', 'iot']],
];
const castOf = (n) => {
  const hit = CAST.find(([, , devices]) => devices.includes(n.device));
  if (hit) return hit[0];
  if (n.kind === 'network') return 'switching';
  return n.kind === 'vm' || n.kind === 'physical' ? 'servers' : 'other';
};

export function castAt(index, where, nodes, scope, via = null, stateOf = () => null) {
  const list = (Array.isArray(nodes) ? nodes : [])
    .filter((n) => n && typeof n.id === 'string' && !hiddenAt(index, where, n, scope, via)
      && (scope ? true : where.has(n.id)));
  const groups = new Map();
  for (const n of list) {
    const key = castOf(n);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id: n.id, name: n.name || n.id, what: n.device || n.role || n.kind || '',
      state: stateOf(n.id) || '',
      services: (Array.isArray(n.links) ? n.links : []).map((l) => l && l.label).filter((l) => typeof l === 'string' && l) });
  }
  const order = [...CAST.map(([key, title]) => [key, title]), ['other', 'Other']];
  return order.filter(([key]) => groups.has(key)).map(([key, title]) => ({ key, title, items: groups.get(key) }));
}

export function headlineOf(index, where, nodes, site, via = null, max = 5) {
  const mine = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string'
    && under(index, where.get(n.id), site) && levelOf(n, via) === 'site');
  const marked = mine.filter((n) => n.headline === true);
  const all = marked.length ? marked : mine.filter((n) => n.device === 'router' || n.device === 'firewall');
  return { items: all.slice(0, max), more: Math.max(0, all.length - max) };
}

export function schematic(index, where, nodes, scope, stateOf = () => null) {
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string');
  const kids = ((scope ? index.children.get(scope) : index.tops) || []).map((p) => {
    const inside = list.filter((n) => under(index, where.get(n.id), p.id));
    const states = inside.map((n) => stateOf(n.id));
    const worst = ['down', 'degraded'].find((s) => states.includes(s)) || '';
    return { id: p.id, name: p.name || p.id, level: p.level || '', kind: p.kind || '',
      count: inside.length, trouble: states.filter((s) => s === 'down' || s === 'degraded').length,
      unheard: states.filter((s) => s === 'unheard').length, worst };
  });
  const here = list.filter((n) => where.get(n.id) === scope);
  return { kids, here };
}


const BOX = ['x', 'y', 'w', 'h'];
export function boxOf(p) {
  if (!p || !BOX.every((k) => Number.isFinite(p[k]))) return null;
  return p.w > 0 && p.h > 0 ? { x: p.x, y: p.y, w: p.w, h: p.h } : null;
}

export function planSpots(index, where, nodes, pid, pins = {}, skip = () => false, spread = false) {
  const out = {};
  const list = (Array.isArray(nodes) ? nodes : [])
    .filter((n) => n && typeof n.id === 'string' && !skip(n) && under(index, where.get(n.id), pid));
  const boxed = new Map();
  const loose = [];
  const boxes = new Map(boxesOn(index, pid).map((b) => [b.p.id, b.box]));
  for (const n of list) {
    const pin = pins && pins[n.id];
    if (pin && Number.isFinite(pin.x) && Number.isFinite(pin.y)) { out[n.id] = { x: pin.x, y: pin.y }; continue; }
    const line = lineage(index, where.get(n.id));
    const child = line[line.indexOf(pid) + 1];
    const box = child ? boxes.get(child) : null;
    if (box) {
      if (!boxed.has(child)) boxed.set(child, { box, ids: [] });
      boxed.get(child).ids.push(n.id);
    } else loose.push(n.id);
  }
  for (const { box, ids } of boxed.values()) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(ids.length * (box.w / box.h))));
    const rows = Math.max(1, Math.ceil(ids.length / cols));
    ids.forEach((id, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out[id] = { x: box.x + box.w * (0.12 + 0.76 * (cols === 1 ? 0.5 : c / (cols - 1))),
        y: box.y + box.h * (0.22 + 0.66 * (rows === 1 ? 0.5 : r / (rows - 1))) };
    });
  }
  if (spread && !boxes.size && loose.length) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(loose.length * 1.6)));
    const rows = Math.max(1, Math.ceil(loose.length / cols));
    loose.forEach((id, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out[id] = { x: 18 + 64 * (cols === 1 ? 0.5 : c / (cols - 1)), y: 28 + 44 * (rows === 1 ? 0.5 : r / (rows - 1)) };
    });
    return out;
  }
  loose.forEach((id, i) => {
    out[id] = { x: loose.length === 1 ? 50 : 4 + (92 * i) / (loose.length - 1), y: 95 };
  });
  return out;
}

export const DRAWN = 'plan~';
const realPlan = (data, p) => (p && typeof p.region === 'string' && p.region
  && (Array.isArray(data?.regions) ? data.regions : []).some((r) => r && r.id === p.region) ? p.region : '');

export function drawnPlans(data, index = premiseIndex(data)) {
  const out = [];
  for (const p of index.byId.values()) {
    if (p.level !== 'floor') continue;
    if (lineage(index, p.id).some((id) => realPlan(data, index.byId.get(id)))) continue;
    out.push({ id: DRAWN + p.id, name: p.name || p.id, standalone: true, drawn: true, premise: p.id, map: '' });
  }
  return out;
}

export function premiseOfPlan(index, regionId) {
  if (!regionId) return '';
  if (String(regionId).startsWith(DRAWN)) {
    const id = String(regionId).slice(DRAWN.length);
    return index.byId.has(id) ? id : '';
  }
  for (const p of index.byId.values()) if (p.region === regionId) return p.id;
  return '';
}

export function boxesOn(index, pid) {
  const kids = index.children.get(pid) || [];
  const bare = kids.filter((p) => !boxOf(p));
  const cols = Math.max(1, Math.ceil(Math.sqrt(bare.length)));
  const rows = Math.max(1, Math.ceil(bare.length / cols));
  const W = 84 / cols;
  const H = 76 / rows;
  return kids.map((p) => {
    const own = boxOf(p);
    if (own) return { p, box: own, auto: false };
    const i = bare.indexOf(p);
    return { p, auto: true, box: { x: 8 + (i % cols) * W + W * 0.06, y: 8 + Math.floor(i / cols) * H + H * 0.06,
      w: W * 0.88, h: H * 0.88 } };
  });
}

export function roomOps(data, owner, name, level, rect, targets = []) {
  const ix = premiseIndex(data);
  const parent = ix.byId.get(owner);
  if (!parent || !String(name || '').trim()) return [];
  const want = LEVELS.includes(level) ? level : 'room';
  const rank = Math.max(LEVELS.indexOf(want), ix.rank(owner) + 1);
  if (rank >= LEVELS.length) return [];
  const used = new Set([...ix.byId.keys()]);
  let id = `${owner}-${slug(name)}`;
  for (let n = 2; used.has(id); n++) id = `${owner}-${slug(name)}-${n}`;
  const round = (v) => Math.round(v * 10) / 10;
  const ops = [{ op: 'insert', section: 'premises', body: {
    id, name: String(name).trim(), level: LEVELS[rank], parent: owner,
    x: round(rect.x), y: round(rect.y), w: round(rect.w), h: round(rect.h) } }];
  for (const t of targets) {
    if (t.kind === 'place') ops.push({ op: 'upsert', section: 'nodes', id: t.id, body: { premise: id } });
    else if (t.kind === 'rack' && !t.implied) ops.push({ op: 'upsert', section: 'racks', id: t.id, body: { premise: id } });
  }
  return ops;
}


export function floorLabel(p) {
  const name = String(p?.name || p?.id || '').trim();
  const basement = /^(?:sub-?)?basement/i.test(name) || /^b\s*\d+$/i.test(name);
  const tail = name.match(/(\d+)\s*$/);
  if (tail) return (basement ? 'B' : '') + tail[1];
  const word = name.match(/^(basement|ground|mezzanine|roof|lobby)/i);
  if (word) return word[1][0].toUpperCase();
  if (Number.isFinite(p?.order)) return p.order < 0 ? `B${-p.order}` : String(p.order);
  return name.slice(0, 3).toUpperCase();
}

export function floorStack(index, where, nodes, scope, stateOf = () => null) {
  if (!scope || !index.byId.has(scope)) return null;
  const line = lineage(index, scope);
  const at = [...line].reverse().find((id) => index.byId.get(id)?.level === 'floor') || '';
  const siblings = at
    ? (index.parentOf(at) ? index.children.get(index.parentOf(at)) : index.tops)
    : index.children.get(scope);
  const floors = (siblings || []).filter((p) => p.level === 'floor');
  if (floors.length < 2) return null;
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string');
  return {
    at,
    holder: at ? index.parentOf(at) || '' : scope,
    floors: [...floors].reverse().map((p) => {
      const states = list.filter((n) => under(index, where.get(n.id), p.id)).map((n) => stateOf(n.id));
      return { id: p.id, name: p.name || p.id, label: floorLabel(p), here: p.id === at,
        worst: ['down', 'degraded'].find((s) => states.includes(s)) || '' };
    }),
  };
}

export function floorStep(stack, dir) {
  if (!stack || !stack.floors.length) return '';
  const i = stack.floors.findIndex((f) => f.here);
  if (i < 0) {
    const ground = [...stack.floors].reverse().find((f) => !/^B/.test(f.label));
    return (ground || stack.floors[stack.floors.length - 1]).id;
  }
  const to = stack.floors[i + (dir > 0 ? -1 : 1)];
  return to ? to.id : '';
}


export function boxStop(box, mapW, mapH, vw, vh, fit, pad = 72) {
  if (!box || !(box.w > 0) || !(box.h > 0) || !(mapW > 0) || !(mapH > 0)) return null;
  const k = Math.min((vw - 2 * pad) / ((box.w / 100) * mapW), (vh - 2 * pad) / ((box.h / 100) * mapH));
  return { nx: box.x + box.w / 2, ny: box.y + box.h / 2, k: Math.max(k, fit) };
}

export function boxFor(index, owner, id) {
  if (!id || id === owner) return null;
  const line = lineage(index, id);
  return boxesOn(index, owner).find((b) => line.includes(b.p.id))?.box || null;
}


export function menuRows(index, open = new Set()) {
  const out = [];
  const walk = (list, depth, shown) => {
    for (const p of list) {
      if (p.level === 'desk' || depth > 8) continue;
      const kids = (index.children.get(p.id) || []).filter((k) => k.level !== 'desk');
      const unfolded = kids.length > 0 && open.has(p.id);
      out.push({ p, depth, folds: kids.length > 0, open: unfolded, shown });
      walk(kids, depth + 1, shown && unfolded);
    }
  };
  walk(index.tops, 0, true);
  return out;
}


export function zoomRungs(seen, { headed = false, headInBar = false, atTop = false, inLevel = false } = {}) {
  const on2D = seen === 'picture';
  const globe = !headed || (on2D && inLevel && !headInBar);
  const sheet = !(on2D && atTop && headInBar);
  return [
    { key: 'world', word: '3D map: every site on the streets', pressed: !on2D },
    { key: 'picture', word: '2D map: the picture of every site', pressed: on2D },
  ].filter((z) => (z.key === 'world' ? globe : sheet));
}


export function headLooks(seen) {
  return seen === 'picture'
    ? { glyph: 'globe', does: 'world', word: '3D map: every site on the streets, and the views over it' }
    : { glyph: 'mark', does: 'home', word: 'Atlas: the whole map, and the views over it' };
}

export function markGoes({ seen = 'world', view = 'map', scene = false } = {}) {
  return seen === 'picture' && view === 'map' && !scene ? 'world' : '';
}

export function zoomGoes(key, { seen = 'world', atTop = false } = {}) {
  return key === 'picture' && seen === 'picture' && atTop ? 'world' : key;
}

export function zoomLooks(key, { seen = 'world', atTop = false } = {}) {
  const glyph = zoomGoes(key, { seen, atTop });
  return { glyph, pressed: glyph === seen };
}

export function crumbDoes({ level, here = false, seen = 'world' }) {
  if (level === 'floor') return here ? 'hardware' : '';
  if ((level === 'site' || level === 'building') && seen !== 'world') return 'world';
  return '';
}

export function siteApart(trail) {
  const [first, ...rest] = trail;
  const site = first?.skipped?.[0];
  if (!site || site.level !== 'site') return trail;
  return [{ ...site, skipped: [] }, { ...first, skipped: first.skipped.slice(1) }, ...rest];
}


const PLACE_WORD = { country: 'Country', state: 'State' };

export function placeLine(stop, name, upOf) {
  const none = { rungs: [], out: null };
  if (!stop || typeof stop !== 'object' || stop.ground === 'picture' || (!stop.key && !stop.site)) return none;
  const rungs = [];
  for (const level of ['country', 'state']) {
    const key = typeof stop[level] === 'string' ? stop[level] : '';
    const shown = key ? String(name(key) || '') : '';
    if (shown) rungs.push({ key, level, name: shown, here: Boolean(stop.key) && key === stop.key });
  }
  if (!rungs.length || (stop.key && !rungs.some((r) => r.here))) return none;
  if (stop.top && stop.top === stop.state) rungs.splice(0, rungs.findIndex((r) => r.key === stop.top));
  return { rungs, out: stop.key && stop.key !== stop.top ? String(upOf(stop.key) || '') : null };
}

export function withHeadings(rows, groups) {
  if (!Array.isArray(groups) || !groups.length || !Array.isArray(rows)) return rows;
  const blocks = new Map();
  const order = [];
  for (const r of rows) {
    if (!r.depth || !order.length) { order.push(r.id); blocks.set(r.id, []); }
    blocks.get(order[order.length - 1]).push(r);
  }
  const out = [];
  const used = new Set();
  let waiting = [];
  for (const g of groups) {
    if (g.type === 'country' || g.type === 'state') {
      waiting = [...waiting.filter((h) => h.depth < g.depth),
        { id: '', key: g.key, level: g.type, name: g.name, word: PLACE_WORD[g.type], kind: '', depth: g.depth, within: '' }];
    } else if (g.type === 'site' && blocks.has(g.key) && !used.has(g.key)) {
      used.add(g.key);
      out.push(...waiting.filter((h) => h.depth < g.depth));
      waiting = [];
      for (const r of blocks.get(g.key)) out.push({ ...r, depth: r.depth + g.depth });
    }
  }
  for (const id of order) if (!used.has(id)) out.push(...blocks.get(id));
  return out;
}
