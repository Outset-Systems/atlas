import { favouriteOf } from './favourite-model.js';
import { serviceEntries } from './world-model.js';

const NAMED = 2;

export function hangsOf(data, id, spread = '', ringed = new Set()) {
  if (!id) return { list: [], full: false, next: '' };
  const nodes = (data?.nodes || []).filter((n) => n && typeof n.id === 'string');
  const hearted = (link) => Boolean(favouriteOf(data, link?.url));
  const once = (links) => links.filter((l, i) => !l.url || links.findIndex((x) => x.url === l.url) === i);
  const own = serviceEntries(nodes, id).map((e, i) => ({ hearted: hearted(e.link), url: e.link?.url || '',
    key: `${e.host.id}:${i}`, kind: 'service', id: `${e.host.id}:${i}`, name: e.link?.label || e.link?.url || 'service', what: e.link?.desc || 'service' }));
  const guests = nodes.filter((n) => n.parent === id && n.id !== id && !ringed.has(n.id)).map((n) => {
    const favs = once((n.links || []).filter(hearted)).map((l) => l.label || l.url), more = favs.length - NAMED;
    const count = (n.links || []).length;
    return { hearted: favs.length > 0, key: n.id, kind: 'guest', id: n.id, name: n.name || n.id,
      what: favs.length ? favs.slice(0, NAMED).join(', ') + (more > 0 ? ` +${more}` : '') : count ? `${count} ${count === 1 ? 'service' : 'services'}` : n.role || '' };
  });
  const every = [...own, ...guests];
  let first = once(own.filter((x) => x.hearted)).concat(guests.filter((x) => x.hearted));
  if (!first.length) first = own.length ? own : guests;
  const more = every.length > first.length;
  const full = more ? spread === 'all' : spread !== 'none';
  return { full, next: !full ? 'all' : more ? '' : 'none', list: (full ? every : more ? first : []).map(({ hearted: _h, url: _u, ...x }) => x) };
}

export function hungFrom(data, id, ringed) {
  if (!id || ringed.has(id)) return { host: id, via: null, back: '', placed: Boolean(id) };
  const byId = new Map((data?.nodes || []).filter((x) => x && x.id).map((x) => [x.id, x]));
  const n = byId.get(id), met = new Set([id]);
  let up = n?.parent;
  while (up && !ringed.has(up) && !met.has(up)) { met.add(up); up = byId.get(up)?.parent; }
  if (!up || !ringed.has(up)) return { host: '', via: null, back: '', placed: false };
  return { host: up, via: { id: n.id, name: n.name || n.id, what: n.role || '' }, back: byId.has(n.parent) ? n.parent : up, placed: true };
}

export function hungIn(data, id, spread, { placed, shut, ringed }) {
  if (!placed || shut) return { list: [], full: false, next: placed ? 'all' : '', bare: Boolean(id) && !placed };
  return { ...hangsOf(data, id, spread, ringed), bare: false };
}

const STARTS = [96, 126, 156, 186];
const NEAR = 380, MOST = 900, STEP = 14;
const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
function runsUnder([p, q], b) {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  if (Math.max(p[0], q[0]) < b[0] || Math.min(p[0], q[0]) > b[2] || -Math.min(p[1], q[1]) < b[1] || -Math.max(p[1], q[1]) > b[3]) return false;
  for (let k = 0.12; k < 0.9; k += 0.06) {
    const x = p[0] + dx * k, y = -(p[1] + dy * k);
    if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return true;
  }
  return false;
}

export function hangSpots(boxes, { from, away, taken, host, low = -Infinity, high = Infinity, room = Infinity, chained = false }) {
  const spotFor = (boxAt, start, hub, names, lines, whole, alone) => {
    const tries = [[true, NEAR, whole, 0], [false, MOST, whole, 1], [false, MOST, alone, 3], [false, MOST, null, 9, 33]];
    for (const [clear, most, within, cost, turns = 17] of tries) {
      if (within && within[1] - within[0] > room) continue;
      for (let far = start; far < most; far += STEP) {
        for (let step = 0; step < turns; step++) {
          const t = away + ((step % 2 ? 1 : -1) * Math.ceil(step / 2) * Math.PI) / 16;
          const at = [hub[0] + far * Math.sin(t), hub[1] + far * 0.85 * Math.cos(t)];
          if (at[1] > high || at[1] < low) continue;
          const b = boxAt(...at), line = [hub, at];
          if (within && Math.max(within[1], b[2]) - Math.min(within[0], b[0]) > room) continue;
          if (!taken.every((a) => apart(a, b)) || !names.every((a) => apart(a, b))) continue;
          if (clear && (names.some((a) => runsUnder(line, a)) || lines.some((l) => runsUnder(l, b)))) continue;
          return { at, b, line, cost };
        }
      }
    }
    return null;
  };
  let best = null;
  for (const start of STARTS) {
    const spots = [], names = [], lines = [];
    const whole = [Math.min(...taken.map((b) => b[0])), Math.max(...taken.map((b) => b[2]))], alone = [host[0], host[2]];
    let cost = 0, hub = from;
    for (const boxAt of boxes) {
      const s = spotFor(boxAt, start, hub, names, lines, whole, alone);
      spots.push(s ? s.at : null);
      cost += s ? s.cost : 100;
      if (best && cost >= best.cost) break;
      if (!s) continue;
      for (const e of [whole, alone]) { e[0] = Math.min(e[0], s.b[0]); e[1] = Math.max(e[1], s.b[2]); }
      names.push(s.b); lines.push(s.line);
      if (chained && spots.length === 1) hub = s.at;
    }
    if (!best || cost < best.cost) best = { cost, spots };
    if (!best.cost) break;
  }
  return best.spots;
}
