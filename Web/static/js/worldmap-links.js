
import { greatArc } from './worldmap-model.js';
import { wiresOf } from './site-nets-model.js';

const HEX = /^#[0-9a-f]{3,8}$/i;
const STEP = 4;
const TONES = { site: ['--net-site', '#7FB0C4'], core: ['--net-core', '#B9A0DC'], way: ['--net-way', '#A3ABB3'], down: ['--map-down', '#FB4934'] };

const is = (part) => ['==', ['get', 'part'], part];
const seen = (full) => ['case', ['boolean', ['get', 'faint'], false], 0.22, full];
const toneInk = (token) => ['match', ['get', 'tone'], ...Object.entries(TONES).flatMap(([t, v]) => [t, token(...v)]), token(...TONES.site)];

// One look for every wire on the 3D map, whichever source holds it.
export function wireLayers(source, token) {
  const ink = toneInk(token), round = { 'line-join': 'round', 'line-cap': 'round' };
  return [
    { id: `${source}-wire-bed`, type: 'line', source, filter: is('bed'), layout: round,
      paint: { 'line-color': token('--abyss', '#0D0B07'), 'line-width': ['+', ['*', ['get', 'n'], STEP], 2], 'line-opacity': seen(0.6) } },
    { id: `${source}-wire-glow`, type: 'line', source, filter: is('trunk'), layout: round,
      paint: { 'line-color': ink, 'line-width': 9, 'line-blur': 8, 'line-opacity': seen(0.35) } },
    { id: `${source}-wire-trunk`, type: 'line', source, filter: is('trunk'), layout: round,
      paint: { 'line-color': ink, 'line-width': 2.2, 'line-opacity': seen(0.95) } },
    { id: `${source}-wire-dash`, type: 'line', source, filter: is('dash'),
      paint: { 'line-color': ink, 'line-width': ['match', ['get', 'tone'], 'down', 2.6, 1.6], 'line-opacity': seen(0.9), 'line-dasharray': [3, 2.5] } },
    { id: `${source}-wire-net`, type: 'line', source, filter: is('net'), layout: { 'line-join': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'hue'], ink], 'line-width': 2.4, 'line-offset': ['*', ['get', 'off'], STEP], 'line-opacity': seen(1) } },
  ];
}
export function inkWires(map, source, token) {
  const ink = toneInk(token);
  for (const part of ['glow', 'trunk', 'dash']) map.setPaintProperty(`${source}-wire-${part}`, 'line-color', ink);
  map.setPaintProperty(`${source}-wire-net`, 'line-color', ['coalesce', ['get', 'hue'], ink]);
  map.setPaintProperty(`${source}-wire-bed`, 'line-color', token('--abyss', '#0D0B07'));
}

export function wireFeatures(coordinates, { n, wires }) {
  const line = (properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  return [line({ part: 'bed', n, faint: Boolean(wires[0]?.faint) }),
    ...wires.map(({ hue, ...w }) => line({ ...w, ...(HEX.test(hue || '') ? { hue } : {}) }))];
}

export function linkFeatures(ends, bundles, globe, look) {
  return (bundles || []).flatMap((b) => {
    const p = ends.get(b.a), q = ends.get(b.b);
    if (!p || !q) return [];
    const from = [p.lon, p.lat], to = [q.lon, q.lat];
    return wireFeatures(globe ? greatArc(from, to) : [from, to], wiresOf(b, look(b)));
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
      if (h.state) el.dataset.state = h.state; else delete el.dataset.state;
      el.setAttribute('aria-label', `${h.name}${h.state ? `, ${h.state}` : ''}. Press for its card.`);
      if (HEX.test(h.hue)) el.style.setProperty('--post', h.hue);
      mk.setLngLat([h.lon, h.lat]);
    }
  };
}
