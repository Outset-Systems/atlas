
const NONE = Object.freeze({ country: '', state: '' });

const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[0] <= b[2] && b[1] <= b[3];
const isStateKey = (k) => typeof k === 'string' && k.indexOf('-') > 0;
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
const countryOf = (table, key) => {
  const c = table?.countries && typeof key === 'string' && Object.hasOwn(table.countries, key) ? table.countries[key] : null;
  return c && typeof c === 'object' ? c : null;
};
const stateOf = (table, key) => (Array.isArray(table?.states) && typeof key === 'string' && key
  ? table.states.find((s) => s?.code === key) || null : null);

function inRing(ring, lat, lon) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const NEAR = 0.1;

function ringDistance(ring, lat, lon) {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - lon) * k, ay = ring[i - 1][1] - lat;
    const bx = (ring[i][0] - lon) * k, by = ring[i][1] - lat;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export function placeOf(table, lat, lon) {
  if (!Array.isArray(table?.states) || typeof lat !== 'number' || typeof lon !== 'number'
      || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ...NONE };
  const ringsOf = (s) => (Array.isArray(s.rings) ? s.rings : []).filter(Array.isArray);
  let best = null;
  for (const s of table.states) {
    const b = s?.box;
    if (!isBox(b) || lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
    if (best && area(b) >= area(best.box)) continue;
    if (ringsOf(s).some((r) => inRing(r, lat, lon))) best = s;
  }
  if (!best) {
    let near = Infinity;
    for (const s of table.states) {
      const b = s?.box;
      if (!isBox(b) || lon < b[0] - NEAR || lon > b[2] + NEAR || lat < b[1] - NEAR || lat > b[3] + NEAR) continue;
      for (const r of ringsOf(s)) {
        const d = ringDistance(r, lat, lon);
        if (d <= NEAR && d < near) { near = d; best = s; }
      }
    }
  }
  return best ? { country: String(best.country || ''), state: String(best.code || '') } : { ...NONE };
}

export function sitePlace(table, site) {
  if (!table || !site || typeof site !== 'object') return { ...NONE };
  const st = stateOf(table, site.state);
  if (st) return { country: String(st.country || ''), state: st.code };
  const here = placeOf(table, site.lat, site.lon);
  if (countryOf(table, site.country)) {
    return { country: site.country, state: here.country === site.country ? here.state : '' };
  }
  return here;
}

export function adminName(table, key) {
  const n = (isStateKey(key) ? stateOf(table, key) : countryOf(table, key))?.name;
  return typeof n === 'string' ? n : '';
}

export function adminBox(table, key, sites = []) {
  const isState = isStateKey(key);
  const item = isState ? stateOf(table, key) : countryOf(table, key);
  if (!item || !isBox(item.box)) return null;
  const box = [...(isState && isBox(item.frame) ? item.frame : item.box)];
  for (const s of Array.isArray(sites) ? sites : []) {
    const p = sitePlace(table, s);
    if ((isState ? p.state : p.country) !== key) continue;
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    box[0] = Math.min(box[0], s.lon); box[2] = Math.max(box[2], s.lon);
    box[1] = Math.min(box[1], s.lat); box[3] = Math.max(box[3], s.lat);
  }
  return box;
}

export function adminCrumbs(table, place, here = '') {
  const out = [];
  const cn = adminName(table, place?.country);
  if (cn) out.push({ key: place.country, level: 'country', name: cn, here: place.country === here });
  const sn = adminName(table, place?.state);
  if (sn) out.push({ key: place.state, level: 'state', name: sn, here: place.state === here });
  return out;
}

export function adminUp(table, at, place) {
  if (!table) return '';
  if (at === 'site') return (adminName(table, place?.state) && place.state) || (adminName(table, place?.country) && place.country) || '';
  if (isStateKey(at)) {
    const c = stateOf(table, at)?.country;
    return typeof c === 'string' && adminName(table, c) ? c : '';
  }
  return '';
}

export function adminGroups(table, sites) {
  if (!table || !Array.isArray(sites)) return [];
  const by = (a, b) => a.name.localeCompare(b.name);
  const tree = new Map();
  const lost = [];
  for (const s of sites) {
    const p = sitePlace(table, s);
    const cn = adminName(table, p.country);
    if (!cn) { lost.push(s); continue; }
    if (!tree.has(p.country)) tree.set(p.country, { name: cn, states: new Map(), loose: [] });
    const c = tree.get(p.country);
    const sn = p.state && adminName(table, p.state);
    if (!sn) { c.loose.push(s); continue; }
    if (!c.states.has(p.state)) c.states.set(p.state, { name: sn, sites: [] });
    c.states.get(p.state).sites.push(s);
  }
  const row = (type, key, name, depth) => ({ type, key, name, depth });
  const site = (s, depth) => row('site', s.id, s.name || s.id, depth);
  const out = [];
  for (const [ck, c] of [...tree].map(([k, v]) => [k, { ...v, key: k }]).sort((a, b) => by(a[1], b[1]))) {
    out.push(row('country', ck, c.name, 0));
    for (const [sk, st] of [...c.states].sort((a, b) => by(a[1], b[1]))) {
      out.push(row('state', sk, st.name, 1));
      for (const s of st.sites) out.push(site(s, 2));
    }
    for (const s of c.loose) out.push(site(s, 1));
  }
  for (const s of lost) out.push(site(s, 0));
  return out;
}

export function decodeTable(raw) {
  if (!raw || typeof raw !== 'object' || !raw.countries || typeof raw.countries !== 'object'
      || Array.isArray(raw.countries) || !Array.isArray(raw.states)) return null;
  const states = [];
  for (const s of raw.states) {
    if (!s || typeof s.code !== 'string' || !isBox(s.box)) continue;
    let rings;
    if (Array.isArray(s.rings)) rings = s.rings;
    else if (Array.isArray(s.r)) {
      rings = [];
      for (const flat of s.r) {
        if (!Array.isArray(flat) || flat.length < 4 || flat.length % 2 || !flat.every(Number.isFinite)) { rings = null; break; }
        const ring = [];
        let x = 0, y = 0;
        for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; ring.push([x / 100, y / 100]); }
        rings.push(ring);
      }
    } else rings = null;
    if (!rings) continue;
    const { r, ...rest } = s;
    const out = { ...rest, rings };
    if (!isBox(s.frame)) delete out.frame;
    states.push(out);
  }
  return { ...raw, states };
}
