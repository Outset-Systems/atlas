
import { under } from './premises-model.js';

const MAX_LAT = 85;

export function coordsOf(p) {
  const lat = typeof p?.lat === 'number' ? p.lat : NaN;
  const lon = typeof p?.lon === 'number' ? p.lon : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon };
}

export function worldSites(index, where, nodes, stateOf = () => null) {
  const list = (Array.isArray(nodes) ? nodes : []).filter((n) => n && typeof n.id === 'string');
  const out = [];
  for (const p of index.tops) {
    if (p.level !== 'site') continue;
    const at = coordsOf(p);
    if (!at) continue;
    const states = list.filter((n) => under(index, where.get(n.id), p.id)).map((n) => stateOf(n.id));
    out.push({
      id: p.id, name: p.name || p.id, address: typeof p.address === 'string' ? p.address : '',
      lat: at.lat, lon: at.lon, count: states.length,
      buildings: (index.children.get(p.id) || []).filter((c) => c.level === 'building').length,
      trouble: states.filter((s) => s === 'down' || s === 'degraded').length,
      worst: ['down', 'degraded'].find((s) => states.includes(s)) || '',
    });
  }
  return out;
}

export function sitesWithout(index) {
  return index.tops.filter((p) => p.level === 'site' && !coordsOf(p)).length;
}

export function worldApplies(sites, choice = '') {
  return sites.length >= 2 && choice !== 'picture';
}

export function mercator(lat, lon) {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return {
    x: (lon + 180) / 360,
    y: (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2,
  };
}

const lonOf = (x) => x * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

export function graticuleStep(span) {
  const steps = [90, 45, 30, 15, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001];
  return steps.find((s) => span / s >= 3) ?? steps[steps.length - 1];
}

export function fitSites(sites, vw, vh, box = { left: 0, top: 0, right: vw, bottom: vh }) {
  if (!sites.length || !(vw > 0) || !(vh > 0)) return { scale: 0, points: [], lines: [], bounds: null };
  const m = sites.map((s) => ({ s, ...mercator(s.lat, s.lon) }));
  const minX = Math.min(...m.map((p) => p.x)), maxX = Math.max(...m.map((p) => p.x));
  const minY = Math.min(...m.map((p) => p.y)), maxY = Math.max(...m.map((p) => p.y));
  const w = Math.max(1, box.right - box.left), h = Math.max(1, box.bottom - box.top);
  const MAX_SCALE = w / 1e-5;
  const scale = Math.min(w / Math.max(maxX - minX, 1e-12), h / Math.max(maxY - minY, 1e-12), MAX_SCALE);
  const ox = box.left + w / 2 - ((minX + maxX) / 2) * scale;
  const oy = box.top + h / 2 - ((minY + maxY) / 2) * scale;
  const points = m.map((p) => ({ id: p.s.id, x: p.x * scale + ox, y: p.y * scale + oy }));
  const west = lonOf((0 - ox) / scale), east = lonOf((vw - ox) / scale);
  const north = latOf(Math.max(0, (0 - oy) / scale)), south = latOf(Math.min(1, (vh - oy) / scale));
  const step = graticuleStep(Math.max(east - west, 1e-9));
  const lines = [];
  const first = (v) => Math.ceil(v / step) * step;
  for (let lon = first(Math.max(-180, west)), n = 0; lon <= Math.min(180, east) && n < 40; lon += step, n++) {
    lines.push({ axis: 'lon', deg: Math.round(lon * 1e6) / 1e6, at: mercator(0, lon).x * scale + ox });
  }
  for (let lat = first(Math.max(-MAX_LAT, south)), n = 0; lat <= Math.min(MAX_LAT, north) && n < 40; lat += step, n++) {
    lines.push({ axis: 'lat', deg: Math.round(lat * 1e6) / 1e6, at: mercator(lat, 0).y * scale + oy });
  }
  return { scale, points, lines, bounds: { west, east, north, south } };
}

export function labelSides(points, near = 150, line = 26) {
  return points.map((p) => {
    const crowded = points.some((q) => q !== p && q.x > p.x && q.x - p.x < near && Math.abs(q.y - p.y) < line);
    return { id: p.id, side: crowded ? 'left' : 'right' };
  });
}

export function degreeLabel(axis, deg) {
  const v = Math.abs(deg);
  const text = String(Math.round(v * 1000) / 1000);
  if (axis === 'lat') return `${text}°${deg > 0 ? 'N' : deg < 0 ? 'S' : ''}`;
  return `${text}°${deg > 0 ? 'E' : deg < 0 ? 'W' : ''}`;
}

export function blockHeight(index, buildingId, storey = 3.5) {
  const floors = (index.children.get(buildingId) || [])
    .filter((p) => p.level === 'floor' && !(Number.isFinite(p.order) && p.order < 0));
  return Math.max(1, floors.length) * storey;
}


const M_PER_DEG = 111320;

export function siteBlocks(index, site, { w = 34, d = 22, gap = 14, storey = 3.5 } = {}) {
  const kids = (index.children.get(site.id) || []).filter((p) => p.level === 'building');
  const list = kids.length ? kids : [{ id: site.id, name: site.name, self: true }];
  const mLon = M_PER_DEG * Math.cos((site.lat * Math.PI) / 180) || 1;
  const total = list.length * w + (list.length - 1) * gap;
  return list.map((b, i) => {
    const x0 = -total / 2 + i * (w + gap), x1 = x0 + w;
    const at = (x, y) => [site.lon + x / mLon, site.lat + y / M_PER_DEG];
    return {
      type: 'Feature',
      properties: { id: b.id, site: site.id, name: b.name || b.id,
        height: b.self ? storey : blockHeight(index, b.id, storey) },
      geometry: { type: 'Polygon', coordinates: [[at(x0, -d / 2), at(x1, -d / 2), at(x1, d / 2), at(x0, d / 2), at(x0, -d / 2)]] },
    };
  });
}

export function siteBounds(sites) {
  if (!sites.length) return null;
  const lons = sites.map((s) => s.lon), lats = sites.map((s) => s.lat);
  const pad = 0.002;
  return [[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]];
}
