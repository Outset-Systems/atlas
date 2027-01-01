
import { CARD_H, CARD_W, adjacency, isObj, layers, okId, rows, taggedList, vlanLabel, vlanNumber, words } from './topology-model.js';


export function pathToHead(graph, id) {
  const info = layers(graph);
  const entry = info.get(id);
  if (!entry || entry.loose) return { things: [], links: [] };
  const things = [id];
  const links = [];
  let at = entry;
  while (at.up) {
    things.push(at.up.id);
    links.push(at.up.link);
    at = info.get(at.up.id);
  }
  return { things, links };
}

function zonesByVlan(zones) {
  const out = new Map();
  for (const z of rows(zones)) {
    const v = vlanNumber(z.vlan);
    if (v !== null && !out.has(v)) out.set(v, z);
  }
  return out;
}

function vlanOfZone(zones) {
  const out = new Map();
  for (const z of rows(zones)) {
    const v = vlanNumber(z.vlan);
    if (okId(z.id) && v !== null && !out.has(z.id)) out.set(z.id, v);
  }
  return out;
}

export function carries(link, vlan) {
  const v = vlanNumber(vlan);
  if (v === null || !isObj(link) || (link.layer && link.layer !== 'cable')) return false;
  return vlanNumber(link.vlan) === v || taggedList(link.tagged).includes(v);
}

export function onVlan(graph, thingId, vlan, zones) {
  const v = vlanNumber(vlan);
  const t = graph.byId.get(thingId);
  if (v === null || !t) return false;
  if (t.zone !== null && vlanOfZone(zones).get(t.zone) === v) return true;
  return (adjacency(graph).get(thingId) || []).some(({ link }) => carries(link, v));
}

export function vlanList(graph, zones) {
  const byVlan = zonesByVlan(zones);
  const zoneVlan = vlanOfZone(zones);
  const found = new Map();
  const entry = (v) => {
    if (!found.has(v)) found.set(v, { cables: 0, things: new Set() });
    return found.get(v);
  };
  for (const v of byVlan.keys()) entry(v);
  for (const t of graph.things) {
    const v = t.zone === null ? undefined : zoneVlan.get(t.zone);
    if (v !== undefined) entry(v).things.add(t.id);
  }
  for (const link of graph.links) {
    if (link.layer !== 'cable') continue;
    const carried = new Set([vlanNumber(link.vlan), ...taggedList(link.tagged)]);
    carried.delete(null);
    for (const v of carried) {
      const e = entry(v);
      e.cables++;
      e.things.add(link.a);
      e.things.add(link.b);
    }
  }
  return [...found.keys()].sort((a, b) => a - b).map((v) => {
    const z = byVlan.get(v);
    return {
      vlan: v, name: z ? words(z.name) || null : null, hue: z ? words(z.hue) || null : null,
      cables: found.get(v).cables, things: found.get(v).things.size,
    };
  });
}

export function stripes(link, zones) {
  if (!isObj(link) || (link.layer && link.layer !== 'cable')) return [];
  const byVlan = zonesByVlan(zones);
  const order = [vlanNumber(link.vlan), ...taggedList(link.tagged)].filter((v) => v !== null);
  const out = [];
  for (const v of new Set(order)) {
    const hue = byVlan.has(v) ? words(byVlan.get(v).hue) : '';
    if (hue) out.push(hue);
  }
  return out;
}

export function find(graph, text) {
  const q = words(text).toLowerCase();
  if (!q) return [];
  const adj = adjacency(graph);
  const out = [];
  for (const t of graph.things) {
    let hit = [t.name, t.id, t.ip].some((s) => s && s.toLowerCase().includes(q));
    if (!hit) {
      hit = (adj.get(t.id) || []).some(({ link }) => {
        const port = link.a === t.id ? link.aPort : link.bPort;
        return port !== '' && port.toLowerCase().includes(q);
      });
    }
    if (hit) out.push(t.id);
  }
  return out;
}

export function seen(positions, box, margin = 0) {
  const m = Number.isFinite(margin) ? margin : 0;
  if (!isObj(box)) return [];
  const bx0 = box.x - m;
  const by0 = box.y - m;
  const bx1 = box.x + box.w + m;
  const by1 = box.y + box.h + m;
  const entries = positions instanceof Map ? [...positions] : Object.entries(positions || {});
  const out = [];
  for (const [id, p] of entries) {
    if (!isObj(p)) continue;
    if (p.x <= bx1 && p.x + CARD_W >= bx0 && p.y <= by1 && p.y + CARD_H >= by0) out.push(id);
  }
  return out;
}

export function connections(graph) {
  const info = layers(graph);
  const adj = adjacency(graph);
  const out = [];
  for (const t of graph.things) {
    if (t.type === 'group') continue;
    if (t.type === 'stub' && !adj.get(t.id).some(({ link }) => link.layer === 'cable')) continue;
    const row = { id: t.id, name: t.name, to: '', toId: '', port: '', farPort: '', vlan: '', poe: '', path: '' };
    const up = info.get(t.id).up;
    const link = up && up.layer === 'cable' ? graph.linkById.get(up.link) : null;
    if (link) {
      const mine = link.a === t.id;
      row.to = graph.byId.get(up.id).name;
      row.toId = up.id;
      row.port = mine ? link.aPort : link.bPort;
      row.farPort = mine ? link.bPort : link.aPort;
      row.vlan = vlanLabel(link);
      row.poe = link.poe === null ? '' : link.poe;
      row.path = pathToHead(graph, t.id).things.map((id) => graph.byId.get(id).name).join(' \u203a ');
    }
    out.push(row);
  }
  const key = (r) => r.name.toLowerCase();
  return out.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka !== kb) return ka < kb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}


export function groupHolding(graph, id) {
  for (const t of graph.things) {
    if (t.type === 'group' && Array.isArray(t.members) && t.members.includes(id)) return t.id;
  }
  return null;
}

export function vlanLit(graph, vlan, zones) {
  if (vlanNumber(vlan) === null) return { things: [], links: [] };
  return {
    things: graph.things.filter((t) => onVlan(graph, t.id, vlan, zones)).map((t) => t.id),
    links: graph.links.filter((l) => carries(l, vlan)).map((l) => l.id),
  };
}

export function pathMarks(things, links, failedAt) {
  const ts = Array.isArray(things) ? things : [];
  const ls = Array.isArray(links) ? links : [];
  if (!Number.isInteger(failedAt) || failedAt < 0 || failedAt >= ts.length) {
    return { things: [...ts], links: [...ls], failedThing: null, failedLink: null };
  }
  return {
    things: ts.slice(0, failedAt + 1),
    links: ls.slice(0, failedAt),
    failedThing: ts[failedAt],
    failedLink: failedAt > 0 && failedAt - 1 < ls.length ? ls[failedAt - 1] : null,
  };
}
