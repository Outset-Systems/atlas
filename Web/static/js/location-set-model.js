
import { clean, whereabouts } from './locations-model.js';
import { lineage, premiseIndex, premiseNamed, premiseOf, premisePaths, standsAt } from './premises-model.js';
import { rackList } from './rack-model.js';

const listOf = (v) => (Array.isArray(v) ? v : []);

export const IMPLIED_RACK = { id: 'rack-a', name: 'Rack A' };

export function knownLocations(data, fallback = '', within = '') {
  const named = whereabouts(data, fallback).list.filter((l) => !l.premise).map((l) => l.name).filter(Boolean);
  return [...premisePaths(data, within), ...named];
}

export function locationTarget(data, fallback, ask) {
  const d = data && typeof data === 'object' ? data : {};
  const where = whereabouts(d, fallback);
  const base = clean(fallback);
  const racks = rackList(d.racks, base);
  const shownAt = (key) => where.list.find((l) => l.key === key)?.name || base;

  const rackTarget = (rackId, extra = {}) => {
    const rack = racks.find((r) => r.id === rackId);
    if (!rack) return { kind: 'none', why: 'missing' };
    const record = listOf(d.racks).find((r) => r && r.id === rackId);
    const written = clean(record?.location);
    return { kind: 'rack', id: rack.id, name: rack.name, implied: !record,
      current: written || base, written, via: '', asked: rack.name, ...extra };
  };

  if (ask && Object.hasOwn(ask, 'rack')) return rackTarget(ask.rack ?? '');

  const nodes = listOf(d.nodes).filter((n) => n && typeof n.id === 'string');
  const node = nodes.find((n) => n.id === ask?.node);
  if (!node) return { kind: 'none', why: 'missing' };
  const asked = node.name || node.id;

  let at = node;
  let via = '';
  if (where.guests.has(node.id)) {
    const hostOf = new Map(listOf(d.vms).filter((v) => v && typeof v.id === 'string').map((v) => [v.id, v.host]));
    let host = hostOf.get(node.id) || node.parent;
    for (let hops = 0; host && where.guests.has(host) && hops < 8; hops++) {
      host = hostOf.get(host) || nodes.find((n) => n.id === host)?.parent;
    }
    at = nodes.find((n) => n.id === host && !where.guests.has(n.id));
    if (!at) return { kind: 'none', why: 'guest', asked };
    via = 'host';
  }

  if (where.racked.has(at.id)) {
    return rackTarget(where.rackOf.get(at.id), { via: via || 'rack', asked, host: via ? at.name || at.id : '' });
  }
  const written = clean(at.location);
  return { kind: 'place', id: at.id, name: at.name || at.id, implied: false, iron: at.kind === 'physical' || Boolean(written),
    current: where.ofNode.has(at.id) ? shownAt(where.ofNode.get(at.id)) : written || base,
    written, via, asked, host: via ? at.name || at.id : '' };
}

export function locationOps(data, target, name) {
  if (!target || target.kind === 'none') return [];
  const said = clean(name);
  if (said === target.written) return [];
  const meant = Array.isArray(data?.premises) && data.premises.length ? premiseNamed(data, said) : null;
  const body = meant ? { premise: meant, location: null }
    : { location: said || null, ...(Array.isArray(data?.premises) && data.premises.length ? { premise: null } : {}) };
  if (target.kind === 'place') {
    return [{ op: 'upsert', section: 'nodes', id: target.id, body }];
  }
  if (!target.implied) {
    return [{ op: 'upsert', section: 'racks', id: target.id, body }];
  }
  if (!said) return [];
  const taken = new Set(listOf(data?.racks).map((r) => r?.id));
  let id = IMPLIED_RACK.id;
  for (let n = 2; taken.has(id); n++) id = `${IMPLIED_RACK.id}-${n}`;
  return [{ op: 'insert', section: 'racks', body: { id, name: target.name || IMPLIED_RACK.name, location: said } }];
}

export function boxTargets(data, fallback, ids) {
  const byKey = new Map();
  const skipped = [];
  for (const id of ids || []) {
    const t = locationTarget(data, fallback, { node: id });
    if (t.kind === 'none' || (t.kind === 'place' && !t.iron)) { if (t.asked) skipped.push(t.asked); continue; }
    const key = `${t.kind}:${t.id}`;
    if (!byKey.has(key)) byKey.set(key, { ...t, places: [] });
    byKey.get(key).places.push(t.asked);
  }
  return { targets: [...byKey.values()], skipped };
}

export function boxOps(data, targets, name) {
  return (targets || []).flatMap((t) => locationOps(data, t, name));
}

export function placesInside(spots, rect) {
  if (!rect || !spots) return [];
  return Object.keys(spots).filter((id) => {
    const p = spots[id];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y)
      && p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
  });
}

export function regionId(name, taken = []) {
  const base = clean(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'zoom-map';
  const used = new Set(taken);
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function touchWords(targets) {
  const names = (targets || []).map((t) => (t.kind === 'rack' ? `${t.name} (the whole rack)` : t.name));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}


export function standChoices(data, fallback, nodeId) {
  const d = data && typeof data === 'object' ? data : {};
  const target = locationTarget(d, fallback, { node: nodeId });
  if (target.kind === 'none') return null;
  const node = listOf(d.nodes).find((n) => n && n.id === nodeId);
  if (target.kind === 'place' && node?.kind === 'network' && !target.iron && !node.device && !node.premise) return null;
  const ix = premiseIndex(d);
  const options = [];
  const walk = (list, depth) => {
    for (const p of list) {
      const path = lineage(ix, p.id).map((id) => ix.byId.get(id)?.name || id).join(' › ');
      options.push({ id: p.id, path, level: p.level || '' });
      if (depth < 8) walk(ix.children.get(p.id) || [], depth + 1);
    }
  };
  walk(ix.tops, 0);
  const current = (ix.size ? premiseOf(d, ix).get(nodeId) : '') || '';
  return { target, current, options };
}

export function standOps(data, choice, premiseId) {
  if (!choice || !choice.target || choice.target.kind === 'none') return [];
  if (!choice.options.some((o) => o.id === premiseId) || premiseId === choice.current) return [];
  const t = choice.target;
  const body = { premise: premiseId, location: null };
  if (t.kind === 'place') return [{ op: 'upsert', section: 'nodes', id: t.id, body }];
  if (!t.implied) return [{ op: 'upsert', section: 'racks', id: t.id, body }];
  const taken = new Set(listOf(data?.racks).map((r) => r?.id));
  let id = IMPLIED_RACK.id;
  for (let n = 2; taken.has(id); n++) id = `${IMPLIED_RACK.id}-${n}`;
  return [{ op: 'insert', section: 'racks', body: { id, name: t.name || IMPLIED_RACK.name, premise: premiseId } }];
}

export function looseToSite(data, siteId) {
  const d = data && typeof data === 'object' ? data : {};
  const ix = premiseIndex(d);
  if (!ix.byId.has(siteId)) return { count: 0, ops: [] };
  const where = standsAt(d, ix);
  const ops = [], sent = new Set();
  let count = 0;
  for (const n of listOf(d.nodes)) {
    if (!n || typeof n.id !== 'string' || where.has(n.id)) continue;
    const choice = standChoices(d, '', n.id);
    if (!choice || choice.target.kind === 'none') continue;
    count += 1;
    const key = `${choice.target.kind}:${choice.target.id}`;
    if (sent.has(key)) continue;
    sent.add(key);
    for (const op of standOps(d, { ...choice, current: '' }, siteId)) {
      if (op.body && op.body.location === null) {
        const { location, ...keep } = op.body;
        ops.push({ ...op, body: keep });
      } else ops.push(op);
    }
  }
  return { count, ops };
}
