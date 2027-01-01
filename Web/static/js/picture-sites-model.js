
import { geoSpot } from './worldmap-model.js';

export function pictureMarks(geo, sites, links) {
  const marks = [];
  for (const s of Array.isArray(sites) ? sites : []) {
    if (!s || typeof s.id !== 'string') continue;
    const at = geoSpot(geo, s.lat, s.lon);
    if (!at) continue;
    marks.push({ id: s.id, x: at.x, y: at.y, name: s.name || s.id, what: s.what || '',
      worst: s.worst || '', health: s.health || '', kind: s.kind === 'datacenter' ? 'datacenter' : '' });
  }
  const at = new Map(marks.map((m) => [m.id, { x: m.x, y: m.y }]));
  const lines = [];
  for (const l of Array.isArray(links) ? links : []) {
    const a = at.get(l?.a), b = at.get(l?.b);
    if (a && b) lines.push([a, b]);
  }
  return { marks, lines };
}

export function pictureHomeX(geo, marks, v, fallbackX) {
  const list = (Array.isArray(marks) ? marks : []).filter((m) => m && Number.isFinite(m.x));
  if (!geo || !list.length || !(v?.mapW > 0) || !(v?.mapH > 0) || !(v?.vw > 0)) return fallbackX;
  const k = Math.max(v.vw / v.mapW, v.vh / v.mapH);
  const pad = Math.max(0, Math.min(v.pad || 0, v.vw / 4));
  const span = ((v.vw - 2 * pad) / (v.mapW * k)) * 100;
  const xs = [...list].sort((a, b) => a.x - b.x);
  const lo = xs[0].x, hi = xs[xs.length - 1].x;
  if (hi - lo <= span) return (lo + hi) / 2;
  let best = null;
  for (let i = 0; i < xs.length; i++) {
    let w = 0, end = i;
    for (let j = i; j < xs.length && xs[j].x - xs[i].x <= span; j++) { w += xs[j].weight || 0; end = j; }
    const n = end - i + 1;
    if (!best || w > best.w || (w === best.w && n > best.n)) best = { w, n, lo: xs[i].x, hi: xs[end].x };
  }
  return (best.lo + best.hi) / 2;
}


export function regionPicture(r, day) {
  if (!r || r.drawn) return null;
  const geo = r.geo && typeof r.geo === 'object' && !Array.isArray(r.geo) ? r.geo : null;
  const night = typeof r.night_url === 'string' && r.night_url ? r.night_url : null;
  return geo || night ? { day, night, geo } : null;
}

export function marksGeo({ geo = null, region = null, regionOpen = false, premise = '' } = {}) {
  if (premise) return null;
  return (regionOpen ? region?.geo : geo) || null;
}
