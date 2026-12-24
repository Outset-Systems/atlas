
import { greatArc } from './worldmap-model.js';

const HEX = /^#[0-9a-f]{3,8}$/i;
const WIDE = 2, STEP = 3;

const is = (kind) => ['==', ['get', 'kind'], kind];
const strand = (id, kind, gilt, more = {}) => ({ id, type: 'line', source: 'links', filter: is(kind), layout: { 'line-join': 'round' },
  paint: { 'line-color': ['coalesce', ['get', 'hue'], gilt], 'line-width': WIDE, 'line-offset': ['*', ['get', 'off'], STEP], ...more } });

export const linkLayers = (gilt, dark) => [
  { id: 'links', type: 'line', source: 'links', filter: is('plain'), layout: { 'line-cap': 'round' },
    paint: { 'line-color': gilt, 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [2, 2] } },
  { id: 'links-bed', type: 'line', source: 'links', filter: is('bed'), layout: { 'line-join': 'round' },
    paint: { 'line-color': dark, 'line-width': ['+', ['*', ['get', 'n'], STEP], 2], 'line-opacity': 0.6 } },
  strand('links-net', 'net', gilt),
  strand('links-way', 'way', gilt, { 'line-dasharray': [3, 2] }),
];

export function linkFeatures(ends, bundles, globe) {
  const line = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  return (bundles || []).flatMap(({ a, b, way, strands }) => {
    const p = ends.get(a), q = ends.get(b);
    if (!p || !q) return [];
    const from = [p.lon, p.lat], to = [q.lon, q.lat], at = globe ? greatArc(from, to) : [from, to];
    if (!way && !strands[0].id) return [line(at, { kind: 'plain' })];
    return [line(at, { kind: 'bed', n: strands.length }),
      ...strands.map((s) => line(at, { kind: way ? 'way' : 'net', off: s.off, ...(HEX.test(s.hue) ? { hue: s.hue } : {}) }))];
  });
}

export function postMarks(m, map, open) {
  const marks = new Map();
  return (hosts) => {
    const now = new Set((hosts || []).map((h) => h.id));
    for (const [id, mk] of marks) if (!now.has(id)) { mk.remove(); marks.delete(id); }
    for (const h of hosts || []) {
      let mk = marks.get(h.id);
      if (!mk) {
        const el = document.createElement('button'), dot = document.createElement('span'), name = document.createElement('span');
        el.type = 'button'; el.className = 'wm-post'; dot.className = 'wm-post-mark'; name.className = 'wm-post-name';
        dot.setAttribute('aria-hidden', 'true');
        el.append(dot, name);
        el.addEventListener('click', (e) => { e.stopPropagation(); open(h.id); });
        mk = new m.Marker({ element: el, anchor: 'left', offset: [-11, 0] }).setLngLat([h.lon, h.lat]).addTo(map);
        marks.set(h.id, mk);
      }
      const el = mk.getElement();
      el.querySelector('.wm-post-name').textContent = h.name;
      el.setAttribute('aria-label', `${h.name}. Press for its card.`);
      if (HEX.test(h.hue)) el.style.setProperty('--post', h.hue);
      mk.setLngLat([h.lon, h.lat]);
    }
  };
}
