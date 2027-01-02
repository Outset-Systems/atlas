
import { greatArc } from './worldmap-model.js';
import { linkId, wireOf } from './site-nets-model.js';
import { hueAt, turner } from './link-fade.js';
import { token } from './worldmap-ink.js';

const HEX = /^#[0-9a-f]{3,8}$/i;
const TONES = { site: ['--net-site', '#7FB0C4'], core: ['--net-core', '#B9A0DC'], way: ['--net-way', '#A3ABB3'], down: ['--sem-down', '#FB4934'] };

const is = (part) => ['==', ['get', 'part'], part];
const seen = (full) => ['case', ['boolean', ['get', 'faint'], false], 0.22, full];
const ink = (token) => ['coalesce', ['get', 'hue'], ['feature-state', 'hue'],
  ['match', ['get', 'tone'], ...Object.entries(TONES).flatMap(([t, v]) => [t, token(...v)]), token(...TONES.site)]];

export function wireLayers(source, token) {
  const round = { 'line-join': 'round', 'line-cap': 'round' };
  return [
    { id: `${source}-bed`, type: 'line', source, filter: is('bed'), layout: round,
      paint: { 'line-color': '#000000', 'line-width': 6, 'line-opacity': seen(0.6) } },
    { id: `${source}-glow`, type: 'line', source, filter: is('trunk'), layout: round,
      paint: { 'line-color': ink(token), 'line-width': 9, 'line-blur': 8, 'line-opacity': seen(0.35) } },
    { id: `${source}-trunk`, type: 'line', source, filter: is('trunk'), layout: round,
      paint: { 'line-color': ink(token), 'line-width': 2.2, 'line-opacity': seen(0.95) } },
    { id: `${source}-dash`, type: 'line', source, filter: is('dash'),
      paint: { 'line-color': ink(token), 'line-width': ['match', ['get', 'tone'], 'down', 2.6, 1.6], 'line-opacity': seen(0.9), 'line-dasharray': [3, 2.5] } },
    { id: `${source}-net`, type: 'line', source, filter: is('net'), layout: { 'line-join': 'round' },
      paint: { 'line-color': ink(token), 'line-width': 2.4, 'line-opacity': seen(1) } },
  ];
}

export function wireFeatures(coordinates, { hue, hues, ...wire }, link = '', id = 0) {
  const line = (properties, more) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates }, ...more });
  return [line({ part: 'bed', faint: Boolean(wire.faint), link }),
    line({ ...wire, ...(HEX.test(hue || '') ? { hue } : {}) }, hues && { id, hues })];
}

export function linkFeatures(ends, bundles, globe, look = () => ({})) {
  return (bundles || []).flatMap((b, i) => {
    const p = ends.get(b.a), q = ends.get(b.b);
    if (!p || !q) return [];
    const from = [p.lon, p.lat], to = [q.lon, q.lat];
    return wireFeatures(globe ? greatArc(from, to) : [from, to], wireOf(b, look(b)), linkId(b), i + 1);
  });
}

const NEAR = 6;
export function linksOn(map, source) {
  let turning = [], last = '', over = '';
  const turn = turner((ms) => {
    for (const w of turning) {
      const hue = hueAt(w.own, w.hues, ms);
      if (hue !== w.now) map.setFeatureState({ source, id: w.id }, { hue: w.now = hue });
    }
  });
  const say = (link) => {
    if (link === over) return;
    over = link;
    map.getContainer().dispatchEvent(new CustomEvent('wm-link', { bubbles: true, detail: link }));
  };
  map.on('mousemove', ({ point: { x, y }, originalEvent: e }) => {
    if (e.buttons || !matchMedia('(hover: hover)').matches) return;
    const on = e.target === map.getCanvas() && map.getLayer(`${source}-bed`)
      && map.queryRenderedFeatures([[x - NEAR, y - NEAR], [x + NEAR, y + NEAR]], { layers: [`${source}-bed`] })[0];
    say(on ? on.properties.link : '');
  });
  map.on('mouseout', () => say(''));
  return (net, globe, look) => {
    if (!map.getSource(source)) return;
    const features = linkFeatures(net.ends, net.bundles, globe, look), lit = features.filter((f) => f.hues);
    const now = lit.map((f) => `${f.id} ${f.hues}`).join();
    if (now !== last) {
      if (last) map.removeFeatureState({ source });
      turning = lit.map((f) => ({ id: f.id, hues: f.hues, own: token(...(TONES[f.properties.tone] || TONES.site)) }));
      last = now;
    }
    map.getSource(source).setData({ type: 'FeatureCollection', features });
    turn(now);
  };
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
