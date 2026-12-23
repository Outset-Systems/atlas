
import { A, REDUCED, esc } from './config.js'; import { dressLabel, labelSize, placeLabels, tagHTML } from './upstream-tags.js';
import { BLOCK_MAX_M, SITE_VIEW, blockHead, blockUnsure, findBuildings, frameBoxOk, frameView, frameWheeledToTop, globeMargin, globeView, inRing, ownFilters, reachRing, swayAmplitude, swayLon, SWAY_PERIOD_S, tilesNeeded } from './worldmap-model.js';
import { hoopLayers, refocus, standName } from './worldmap-ring.js';

const BASE = new URL('./vendor/maplibre/', import.meta.url).href;
const PICK_ZOOM = 18;
let lib = null;

async function library() {
  if (lib) return lib;
  if (!document.getElementById('maplibre-css')) {
    const link = document.createElement('link');
    link.id = 'maplibre-css'; link.rel = 'stylesheet'; link.href = `${BASE}maplibre-gl.css`;
    document.head.append(link);
  }
  const m = await import('./vendor/maplibre/maplibre-gl.mjs');
  m.setWorkerUrl(`${BASE}maplibre-gl-worker.mjs`);
  lib = m;
  return m;
}

function tileReader() {
  if (window.pmtiles) return Promise.resolve(window.pmtiles);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${BASE}pmtiles.js`;
    s.onload = () => resolve(window.pmtiles);
    s.onerror = () => reject(new Error('the tile reader did not load'));
    document.head.append(s);
  });
}

const token = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function styleFor(tilesUrl, overture = false) {
  const abyss = token('--abyss', '#0D0B07'), surface = token('--surface', '#16120D');
  const raised = token('--surface-2', '#1E1912'), line = token('--ink-line', '#3A342A');
  const soft = token('--ink-soft', '#57503F'), gilt = token('--gilt', '#C9A554');
  const style = {
    version: 8,
    sources: {
      own: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      links: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      draft: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      core: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      reach: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [{ id: 'ground', type: 'background', paint: { 'background-color': abyss } }],
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.35, position: [1.2, 210, 40] },
  };
  if (tilesUrl) {
    style.sources.world = { type: 'vector', url: `pmtiles://${tilesUrl}`,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' +
        (overture ? ' · buildings © <a href="https://overturemaps.org/">Overture Maps Foundation</a>' : '') };
    style.layers.push(
      { id: 'earth', type: 'fill', source: 'world', 'source-layer': 'earth', paint: { 'fill-color': surface } },
      { id: 'water', type: 'fill', source: 'world', 'source-layer': 'water', paint: { 'fill-color': abyss } },
      { id: 'roads', type: 'line', source: 'world', 'source-layer': 'roads',
        paint: { 'line-color': line, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 14, 1.2, 17, 5] } },
      { id: 'buildings', type: 'fill-extrusion', source: 'world', 'source-layer': 'buildings', minzoom: 13,
        paint: { 'fill-extrusion-color': raised, 'fill-extrusion-opacity': 0.92,
          'fill-extrusion-height': ['coalesce', ['get', 'height'], 7],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0] } },
    );
  }
  style.layers.push(
    { id: 'own', type: 'fill-extrusion', source: 'own', minzoom: 12,
      paint: { 'fill-extrusion-color': soft, 'fill-extrusion-opacity': 0.95,
        'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': 0,
        'fill-extrusion-vertical-gradient': true } },
    { id: 'own-edge', type: 'line', source: 'own', minzoom: 12, paint: { 'line-color': gilt, 'line-width': 1.5 } },
    { id: 'own-cap', type: 'fill-extrusion', source: 'own', minzoom: 12, layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': gilt, 'fill-extrusion-opacity': 0.32,
        'fill-extrusion-base': ['get', 'height'], 'fill-extrusion-height': ['+', ['get', 'height'], 0.4] } },
    ...(tilesUrl ? [
      { id: 'own-real', type: 'fill-extrusion', source: 'world', 'source-layer': 'buildings', minzoom: 13, filter: realFilter([]),
        paint: { 'fill-extrusion-color': soft, 'fill-extrusion-opacity': 0.95,
          'fill-extrusion-height': ['coalesce', ['get', 'height'], 7],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
          'fill-extrusion-vertical-gradient': true } },
      { id: 'own-real-edge', type: 'line', source: 'world', 'source-layer': 'buildings', minzoom: 13, filter: realFilter([]),
        paint: { 'line-color': gilt, 'line-width': 1.5 } },
      { id: 'own-real-cap', type: 'fill-extrusion', source: 'world', 'source-layer': 'buildings', minzoom: 13, filter: realFilter([]),
        layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': gilt, 'fill-extrusion-opacity': 0.32,
          'fill-extrusion-base': ['coalesce', ['get', 'height'], 7],
          'fill-extrusion-height': ['+', ['coalesce', ['get', 'height'], 7], 0.4] } },
    ] : []),
    { id: 'reach-fill', type: 'fill', source: 'reach', paint: { 'fill-color': token('--tone-info', '#7FB0C4'), 'fill-opacity': 0.16 } },
    { id: 'reach-edge', type: 'line', source: 'reach', paint: { 'line-color': token('--tone-info', '#7FB0C4'), 'line-width': 1.4, 'line-opacity': 0.8, 'line-dasharray': [3, 2] } },
    { id: 'draft-fill', type: 'fill', source: 'draft', paint: { 'fill-color': gilt, 'fill-opacity': 0.22 } },
    { id: 'draft-edge', type: 'line', source: 'draft', paint: { 'line-color': gilt, 'line-width': 2 } },
    { id: 'links', type: 'line', source: 'links', layout: { 'line-cap': 'round' },
      paint: { 'line-color': gilt, 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [2, 2] } },
    ...hoopLayers(token('--text', '#E8DFC8'), '#000000'),
    { id: 'core-stem', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'stem'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'hue'], token('--text-dim', '#9A8F78')], 'line-width': 2.4, 'line-opacity': 1, 'line-dasharray': [0, 2.2] } },
    { id: 'core-inner', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'inner'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': token('--text-dim', '#9A8F78'), 'line-width': 1, 'line-opacity': 0.35 } },
    { id: 'core-wan', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'wan'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'hue'], gilt], 'line-width': 2, 'line-opacity': 0.85, 'line-dasharray': [2, 1.5] } },
  );
  if (tilesUrl) {
    const dim = token('--text-dim', '#9A8F78');
    const text = { 'text-color': dim, 'text-halo-color': abyss, 'text-halo-width': 1.4 };
    style.layers.push(
      { id: 'road-names', type: 'symbol', source: 'world', 'source-layer': 'roads', minzoom: 14,
        filter: ['has', 'name'],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': [LABEL_FACE],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 17, 13], 'symbol-spacing': 320,
          'text-max-angle': 35 },
        paint: text },
      { id: 'place-names', type: 'symbol', source: 'world', 'source-layer': 'places',
        filter: ['has', 'name'],
        layout: { 'text-field': ['get', 'name'], 'text-font': [LABEL_FACE], 'text-transform': 'uppercase',
          'text-letter-spacing': 0.16, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 15, 13],
          'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 20] },
        paint: text },
    );
  }
  return style;
}

const STATES = new Set(['healthy', 'degraded', 'down', 'maintenance', 'unheard']);

const realFilter = (ids) => ['in', ['id'], ['literal', ids]];

const LABEL_FACE = 'Alegreya Sans';

const { zoom: SITE_ZOOM, pitch: SITE_PITCH, bearing: SITE_BEARING } = SITE_VIEW;


const GRATICULE = (() => {
  const run = (from, to) => Array.from({ length: (to - from) / 5 + 1 }, (_, i) => from + i * 5);
  const meridians = run(-180, 150).filter((lon) => lon % 30 === 0).map((lon) => run(-90, 90).map((lat) => [lon, lat]));
  const parallels = [-60, -30, 0, 30, 60].map((lat) => run(-180, 180).map((lon) => [lon, lat]));
  return { type: 'FeatureCollection', features: [...meridians, ...parallels].map((line) => (
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } })) };
})();

function tint(colour, a) {
  const m = /^#([0-9a-f]{6})$/i.exec(colour);
  if (!m) return colour;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

const SWAY_REST_MS = 20000;
const SWAY_STEP_MS = 33;

const FRAME_MAX_ZOOM = 7;
const NEAR_PAST = 0.5, NEAR_FULL = 1.2, GLOBE_ZOOM_GUESS = 2.3;

const chromePad = (w, h) => ({ top: Math.min(170, h * 0.25), bottom: Math.min(120, h * 0.18),
  left: Math.min(160, w * 0.15), right: Math.min(300, w * 0.28) });

export async function mountGround(host, { tilesUrl = '', overture = false, landUrl = '', bordersUrl = '',
  statesFarUrl = '', statesUrl = '', on = {} } = {}) {
  let m;
  try {
    m = await library();
    if (tilesUrl) {
      const reader = await tileReader();
      if (!mountGround.protocol) {
        mountGround.protocol = new reader.Protocol();
        m.addProtocol('pmtiles', mountGround.protocol.tile);
      }
    }
  } catch (err) {
    console.warn('world map: the ground did not load, keeping the flat level', err);
    return null;
  }
  let map;
  try {
    map = new m.Map({
      container: host, style: styleFor(tilesUrl ? new URL(tilesUrl, location.href).href : '', overture),
      center: [0, 20], zoom: 1, pitch: 0, bearing: 0, maxPitch: 70,
      attributionControl: tilesUrl ? { compact: false } : false,
      scrollZoom: true, doubleClickZoom: false, keyboard: false, boxZoom: false,
      fadeDuration: REDUCED ? 0 : 300,
    });
  } catch (err) {
    console.warn('world map: no WebGL for the ground, keeping the flat level', err);
    return null;
  }
  await new Promise((resolve) => { if (map.loaded()) resolve(); else map.once('load', resolve); });
  setTimeout(() => host.classList.add('wm-ready'), 4000);

  let sites = [], labels = [], at = '', bounds = null, first = true;
  let stopZoom = SITE_ZOOM;
  let faced = SITE_BEARING;
  let coreMarks = [], coreKey = '', frameKey = '';
  let aim = null, framing = false, byTurn = false, handed = false, why = '';
  map.on('moveend', () => { if (!framing) aim = null; });
  let flownAt = 0, ownAt = 0;
  let noded = new Set(), hubbed = null;
  const shade = () => { for (const l of labels) l.getElement().hidden = noded.has(l.getElement().dataset.id); standName(labels, hubbed); };
  function standWans() {
    const box = (el) => el.getBoundingClientRect();
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > -6 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > -4;
    const taken = coreMarks.filter((mk) => !mk.wanLine).map((mk) => box(mk.getElement()));
    const card = document.getElementById('card');
    if (card?.classList.contains('visible')) taken.push(box(card));
    for (const c of document.querySelectorAll('.rl-crumb')) taken.push(box(c));
    for (const c of document.querySelectorAll('.zoom-stack .chrome')) if (c.offsetWidth) taken.push(box(c));
    const top = (document.getElementById('scenes-list')?.getBoundingClientRect().bottom || 56) + 4;
    for (const mk of coreMarks.filter((x) => x.wanLine)) {
      const el = mk.getElement();
      const w = el.offsetWidth, h = el.offsetHeight;
      const [a, b] = mk.wanLine;
      const pa = map.project(a);
      const pb = map.project(b);
      const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      const across = [-(pb.y - pa.y) / len, (pb.x - pa.x) / len];
      let best = null;
      for (const nudge of [0, 20, -20, 40, -40]) {
        for (let i = 1; i <= 48 && !(best && best.cover === 0); i++) {
          const t = i / 48;
          const along = map.project([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          const p = { x: along.x + across[0] * nudge, y: along.y + across[1] * nudge };
          if (Math.hypot(p.x - pa.x, p.y - pa.y) < 40) continue;
          const r = { left: p.x - w / 2, right: p.x + w / 2, top: p.y - h / 2, bottom: p.y + h / 2 };
          if (r.left < 8 || r.right > innerWidth - 8 || r.top < top || r.bottom > innerHeight - 30) continue;
          const cover = taken.reduce((sum, q) => sum + (hit(r, q)
            ? Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)) + 1 : 0), 0);
          if (!best || cover < best.cover) best = { p, r, cover };
        }
        if (best && best.cover === 0) break;
      }
      if (best) { mk.setLngLat(map.unproject([best.p.x, best.p.y])); taken.push(best.r); } else taken.push(box(el));
      el.style.visibility = '';
    }
  }
  function refit(offset) {
    const rs = coreMarks.filter((mk) => !mk.wanLine).map((mk) => mk.getElement().getBoundingClientRect()).filter((r) => r.width);
    if (!rs.length) return;
    const pad = 110;
    const x0 = Math.min(...rs.map((r) => r.left)) - pad, x1 = Math.max(...rs.map((r) => r.right)) + pad;
    const y0 = Math.min(...rs.map((r) => r.top)) - pad / 2, y1 = Math.max(...rs.map((r) => r.bottom)) + pad / 2;
    const side = Math.abs(offset[0]) * 2;
    const top = (document.getElementById('scenes-list')?.getBoundingClientRect().bottom || 56) + 8;
    const roomW = Math.max(1, innerWidth - side - 70), roomH = Math.max(1, innerHeight - top - 30);
    const need = Math.max((x1 - x0) / roomW, (y1 - y0) / roomH);
    const inside = x0 >= (offset[0] > 0 ? side : 0) + 60 && x1 <= innerWidth - (offset[0] < 0 ? side : 0) - 8 && y0 >= top && y1 <= innerHeight - 30;
    if (need <= 1 && inside) return;
    const mid = map.unproject([(x0 + x1) / 2, (y0 + y1) / 2]);
    const zoom = map.getZoom() - Math.min(1.5, Math.max(0, Math.log2(need)) + 0.05);
    map.easeTo({ center: mid, offset: [offset[0], (top - 30) / 2], zoom, duration: REDUCED ? 0 : 400, essential: true });
  }
  function hideCore() {
    for (const mk of coreMarks) mk.remove();
    coreMarks = []; coreKey = '';
    noded = new Set(); hubbed = null; shade();
    map.getSource('core')?.setData({ type: 'FeatureCollection', features: [] });
    map.getSource('reach')?.setData({ type: 'FeatureCollection', features: [] });
  }
  const marks = new Map();
  let size = { w: host.clientWidth, h: host.clientHeight };
  let blind = false;
  const move = (opts) => (REDUCED ? map.jumpTo(opts) : map.flyTo({ ...opts, duration: 1100, essential: true }));

  function looked(id) {
    const s = sites.find((x) => x.id === id);
    const picked = (s?.blocks || []).filter((f) => f.properties.pick);
    return !tilesUrl || !picked.length || sought.has(id) || far.has(id) || picked.every((f) => f.properties.real != null);
  }

  function room() {
    const w = host.clientWidth, h = host.clientHeight;
    const canvas = map.getCanvas();
    if (w && h && (canvas.clientWidth !== w || canvas.clientHeight !== h)) {
      framing = true;
      try { map.resize(); } finally { framing = false; }
      size = { w, h };
    }
    return { w, h };
  }

  let globeWanted = false, globeOn = false, globeAdded = false, globeStop = false, globeZoom = null;
  let globeFramed = null;
  let globeFloored = false;
  let frameAt = '', frameBox = null;
  const GLOBE_LAYERS = ['land', 'coast', 'states-far', 'states', 'borders', 'graticule'];
  const fade = (top) => (tilesUrl ? ['interpolate', ['linear'], ['zoom'], 7, top, 10, 0] : top);
  const meet = (far, near) => (tilesUrl ? ['interpolate', ['linear'], ['zoom'], 7, far, 10, near] : far);
  const STATE_ALPHA = 0.65;
  function stateFade(nearSet) {
    const to = Math.min(6.5, (globeFramed ?? GLOBE_ZOOM_GUESS) + NEAR_FULL);
    const from = Math.min(to - 0.1, (globeFramed ?? GLOBE_ZOOM_GUESS) + NEAR_PAST);
    if (!nearSet) return ['interpolate', ['linear'], ['zoom'], from, STATE_ALPHA, to, 0];
    return ['interpolate', ['linear'], ['zoom'], from, 0, to, STATE_ALPHA, ...(tilesUrl ? [7, STATE_ALPHA, 10, 0] : [])];
  }
  function stateFades() {
    if (map.getLayer('states-far')) map.setPaintProperty('states-far', 'line-opacity', stateFade(false));
    if (map.getLayer('states')) map.setPaintProperty('states', 'line-opacity', stateFade(true));
  }
  function readInk() {
    const abyss = token('--abyss', '#0D0B07'), surface = token('--surface', '#16120D');
    const raised = token('--surface-2', '#1E1912'), line = token('--ink-line', '#3A342A');
    const soft = token('--ink-soft', '#57503F');
    return { abyss, line, soft, sea: meet(surface, abyss), land: meet(raised, surface) };
  }
  function addGlobeLayers() {
    globeInk = readInk();
    const { line, soft } = globeInk;
    const below = tilesUrl && map.getLayer('earth') ? 'earth' : 'own';
    if (landUrl) map.addSource('land', { type: 'geojson', data: landUrl });
    if (bordersUrl) map.addSource('borders', { type: 'geojson', data: bordersUrl });
    if (statesFarUrl) map.addSource('states-far', { type: 'geojson', data: statesFarUrl });
    map.addSource('graticule', { type: 'geojson', data: GRATICULE });
    const layers = [
      ...(landUrl ? [
        { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': globeInk.land } },
        { id: 'coast', type: 'line', source: 'land', paint: { 'line-color': soft, 'line-width': 0.8, 'line-opacity': fade(1) } },
      ] : []),
      ...(statesFarUrl ? [
        { id: 'states-far', type: 'line', source: 'states-far', paint: { 'line-color': line, 'line-width': 0.5,
          'line-opacity': stateFade(false) } },
      ] : []),
      ...(bordersUrl ? [
        { id: 'borders', type: 'line', source: 'borders', paint: { 'line-color': soft, 'line-opacity': fade(1),
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1, 4, 1.8] } },
      ] : []),
      { id: 'graticule', type: 'line', source: 'graticule', paint: { 'line-color': line, 'line-width': 0.4,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 10, 0] } },
    ];
    for (const l of layers) map.addLayer(l, below);
  }
  let globeInk = null;
  function inkGlobe() {
    globeInk = readInk();
    const ink = globeInk;
    if (map.getLayer('land')) map.setPaintProperty('land', 'fill-color', ink.land);
    if (map.getLayer('coast')) map.setPaintProperty('coast', 'line-color', ink.soft);
    if (map.getLayer('borders')) map.setPaintProperty('borders', 'line-color', ink.soft);
    for (const id of ['states-far', 'states', 'graticule']) if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', ink.line);
    map.setPaintProperty('ground', 'background-color', ink.sea);
    map.setSky(skyFor());
    tilesUnder(true);
  }
  function skyFor() {
    const dim = token('--text-dim', '#8A8069');
    const far = (c) => ['interpolate', ['linear'], ['zoom'], 4, c, 6, 'transparent'];
    return { 'sky-color': far(tint(dim, 0.28)), 'horizon-color': far(tint(dim, 0.42)), 'fog-color': 'transparent',
      'fog-ground-blend': 1, 'atmosphere-blend': 0 };
  }
  const TILE_FADE = { earth: 'fill-opacity', water: 'fill-opacity', roads: 'line-opacity', 'place-names': 'text-opacity' };
  const TILE_TONE = { earth: 'land', water: 'sea' };
  let tileInk = null;
  function tilesUnder(on) {
    for (const [id, prop] of Object.entries(TILE_FADE)) {
      if (map.getLayer(id)) map.setPaintProperty(id, prop, on ? ['interpolate', ['linear'], ['zoom'], 7, 0, 10, 1] : undefined);
    }
    if (!tilesUrl || (!on && !tileInk)) return;
    tileInk ??= Object.fromEntries(Object.keys(TILE_TONE).map((id) => [id, map.getPaintProperty(id, 'fill-color')]));
    for (const [id, ink] of Object.entries(TILE_TONE)) {
      if (map.getLayer(id)) map.setPaintProperty(id, 'fill-color', on ? globeInk[ink] : tileInk[id]);
    }
  }
  function setGlobe(on) {
    on = Boolean(on);
    if (on === globeOn) return;
    globeOn = on;
    if (on && !globeAdded) { addGlobeLayers(); globeAdded = true; }
    else if (on) inkGlobe();
    map.setProjection({ type: on ? 'globe' : 'mercator' });
    for (const id of GLOBE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    map.setPaintProperty('ground', 'background-color', on ? globeInk.sea : token('--abyss', '#0D0B07'));
    map.setSky(on ? skyFor() : undefined);
    tilesUnder(on);
    host.classList.toggle('wm-globe-on', on);
    if (!on) { globeStop = false; frameAt = ''; frameBox = null; host.classList.remove('wm-globe'); stopSway(); clearNames(); }
  }
  const schemeWatch = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (globeOn) inkGlobe(); }) : null;
  schemeWatch?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
  let nearAdded = false;
  function addNearStates() {
    if (nearAdded || !statesUrl || !globeOn) return;
    nearAdded = true;
    map.addSource('states', { type: 'geojson', data: statesUrl });
    const layer = { id: 'states', type: 'line', source: 'states',
      paint: { 'line-width': 0.7, 'line-opacity': stateFade(true),
        'line-color': globeInk.line } };
    const under = ['borders', 'graticule'].find((id) => map.getLayer(id)) || (tilesUrl && map.getLayer('earth') ? 'earth' : 'own');
    map.addLayer(layer, under);
  }
  const nearFrom = () => (globeFramed ?? GLOBE_ZOOM_GUESS) + NEAR_PAST;
  map.on('zoom', () => { if (globeOn && !nearAdded && map.getZoom() > nearFrom()) addNearStates(); });

  let swayFrame = 0, swayLast = 0, swayRest = 0, swayFrom = 0, swayPhase = 0;
  let swayA = 0, swayLon0 = 0, swayLat0 = 0;
  const atGlobe = () => globeStop && !at;
  const atWide = () => (globeStop || Boolean(frameAt)) && !at;
  const lat0 = (zoom, lat) => zoom - Math.log2(Math.cos(lat * Math.PI / 180));
  const sphereZoom = () => lat0(map.getZoom(), map.getCenter().lat);
  const atStop = () => atGlobe() && globeZoom != null && sphereZoom() <= globeZoom + 0.05;
  function startSway() {
    if (REDUCED || swayFrame || !atStop() || document.hidden) return;
    clearTimeout(swayRest); swayRest = 0;
    const c = map.getCenter();
    const off = ((c.lng - swayLon0 + 540) % 360) - 180;
    if (Math.abs(off) > swayA || Math.abs(c.lat - swayLat0) > 0.01) {
      swayLon0 = c.lng; swayLat0 = c.lat; swayPhase = 0;
      swayA = swayAmplitude(globeMargin(sites, [c.lng, c.lat], map.getZoom(), host.clientHeight));
    } else swayPhase = swayA ? Math.asin(off / swayA) / (2 * Math.PI) * SWAY_PERIOD_S * 1000 : 0;
    if (!swayA) return;
    swayFrom = performance.now() - swayPhase;
    swayLast = 0;
    const tick = (now) => {
      swayFrame = 0;
      if (!atStop() || document.hidden) return;
      if (!host.clientWidth || map.isMoving()) { rest(); return; }
      if (now - swayLast >= SWAY_STEP_MS) {
        swayLast = now;
        framing = true;
        try { map.jumpTo({ center: [swayLon(swayLon0, swayA, (now - swayFrom) / 1000), map.getCenter().lat] }); } finally { framing = false; }
        nameSoon(now);
      }
      swayFrame = requestAnimationFrame(tick);
    };
    swayFrame = requestAnimationFrame(tick);
  }
  function stopSway() {
    if (swayFrame) cancelAnimationFrame(swayFrame);
    swayFrame = 0;
    clearTimeout(swayRest); swayRest = 0;
  }
  function rest() {
    stopSway();
    if (REDUCED || !atGlobe()) return;
    swayRest = setTimeout(() => { swayRest = 0; startSway(); }, SWAY_REST_MS);
  }
  const touched = () => { if (swayFrame || swayRest) rest(); };

  const NAME_CLASSES = ['wm-name-left', 'wm-name-off', 'wm-tag-off'];
  let namedAt = null, namedWhen = 0;
  function clearNames() {
    for (const mk of marks.values()) mk.getElement().classList.remove(...NAME_CLASSES);
    namedAt = null;
  }
  function nameGlobe() {
    if (!atWide()) return;
    const box = host.getBoundingClientRect();
    const column = document.querySelector('.zoom-stack');
    const right = (column?.offsetWidth ? column.getBoundingClientRect().left : box.right) - box.left - 8;
    const rail = document.getElementById('scenes-list');
    const left = (rail?.offsetWidth ? rail.getBoundingClientRect().right : box.left) - box.left + 8;
    for (const mk of marks.values()) mk.getElement().classList.remove(...NAME_CLASSES);
    const points = [];
    for (const s of sites) {
      const el = marks.get(s.id)?.getElement();
      if (!el) continue;
      const name = el.querySelector('.wm-name');
      if (!name || el.classList.contains('maplibregl-marker-covered')) continue;
      const p = map.project([s.lon, s.lat]);
      points.push({ id: s.id, name: s.name, x: p.x, y: p.y, ...labelSize(el), weight: s.count || 0 });
    }
    for (const n of placeLabels(points, box.width, { right, left })) {
      const el = marks.get(n.id)?.getElement();
      dressLabel(el, n);
    }
    namedAt = points[0] ? { id: points[0].id, x: points[0].x, y: points[0].y } : null;
    namedWhen = performance.now();
  }
  function nameSoon(now) {
    if (now - namedWhen < 250) return;
    const s = namedAt && sites.find((x) => x.id === namedAt.id);
    if (s) {
      const p = map.project([s.lon, s.lat]);
      if (Math.hypot(p.x - namedAt.x, p.y - namedAt.y) < 4) return;
    }
    nameGlobe();
  }
  map.on('moveend', () => {
    if (framing || !atWide()) return;
    nameGlobe();
    if (!swayFrame && !swayRest && atStop()) rest();
  });
  const SWAY_STOPS = ['pointerdown', 'wheel', 'keydown', 'touchstart', 'focusin'];
  for (const ev of SWAY_STOPS) host.addEventListener(ev, touched, { passive: true, capture: true });
  const onShown = () => { if (document.hidden) stopSway(); else rest(); };
  document.addEventListener('visibilitychange', onShown);

  function toGlobe(jump) {
    const { w, h } = room();
    const view = globeView(sites, w, h);
    globeStop = true; globeZoom = lat0(view.zoom, view.center[1]);
    if (globeFramed !== view.zoom) { globeFramed = view.zoom; stateFades(); }
    swayA = swayAmplitude(view.margin); swayLon0 = view.center[0]; swayLat0 = view.center[1];
    host.classList.add('wm-globe');
    stopSway();
    map.setMinZoom(0);
    const to = { center: view.center, zoom: view.zoom, pitch: 0, bearing: 0 };
    if (REDUCED || jump) map.jumpTo(to); else map.flyTo({ ...to, duration: 1100, essential: true });
    const settle = () => {
      if (!atGlobe()) return;
      map.setMinZoom(Math.max(0, lat0(Math.min(map.getZoom(), view.zoom), view.center[1]) - 0.3));
      globeFloored = true;
      if (host.classList.contains('wm-ready')) startSway(); else map.once('idle', () => requestAnimationFrame(startSway));
    };
    if (map.isMoving()) map.once('moveend', settle); else settle();
  }

  function toAll(jump = false) {
    flownAt = performance.now();
    at = '';
    frameKey = '';
    frameAt = ''; frameBox = null;
    hideCore();
    host.classList.remove('wm-at-site');
    for (const mk of marks.values()) mk.getElement().classList.remove('wm-here');
    for (const l of labels) l.remove();
    labels = [];
    if (!host.clientWidth || !host.clientHeight) blind = true;
    if (globeWanted && sites.length) toGlobe(jump);
    else if (bounds) {
      const { w, h } = room();
      const padding = chromePad(w, h);
      map.setMinZoom(0);
      const fit = { padding, maxZoom: 15, pitch: 0, bearing: 0, duration: REDUCED || jump ? 0 : 1100, essential: true };
      const framed = map.cameraForBounds(bounds, { ...fit })?.zoom;
      map.fitBounds(bounds, fit);
      const floor = () => { if (!at) map.setMinZoom(Math.max(0, Math.min(map.getZoom(), framed) - 0.75)); };
      if (framed !== undefined) { if (map.isMoving()) map.once('moveend', floor); else floor(); }
    }
    else if (globeFloored) { map.setMinZoom(0); globeFloored = false; }
    on.stop?.('');
  }

  function toFrame(box, key, jump = false) {
    if (!globeOn || !key || typeof key !== 'string' || !frameBoxOk(box)) return;
    flownAt = performance.now();
    at = '';
    frameKey = '';
    hideCore();
    host.classList.remove('wm-at-site');
    for (const mk of marks.values()) mk.getElement().classList.remove('wm-here');
    for (const l of labels) l.remove();
    labels = [];
    globeStop = false; stopSway();
    frameAt = key; frameBox = [...box];
    host.classList.add('wm-globe');
    if (!host.clientWidth || !host.clientHeight) blind = true;
    const { w, h } = room();
    const view = frameView(box, w, h, chromePad(w, h), FRAME_MAX_ZOOM);
    addNearStates();
    if (view) {
      const to = { center: view.center, zoom: view.zoom, pitch: 0, bearing: 0 };
      if (REDUCED || jump) map.jumpTo(to); else map.flyTo({ ...to, duration: 1100, essential: true });
    }
    on.stop?.('');
  }

  function toSite(id, jump = false) {
    const s = sites.find((x) => x.id === id);
    if (!s) return;
    flownAt = performance.now();
    at = id;
    frameAt = ''; frameBox = null;
    globeStop = false; host.classList.remove('wm-globe'); stopSway(); clearNames();
    host.classList.add('wm-at-site');
    for (const [sid, mk] of marks) mk.getElement().classList.toggle('wm-here', sid === id);
    frameKey = s.frame ? JSON.stringify(s.frame) : '';
    stopZoom = s.frame?.zoom || SITE_ZOOM; handed = false;
    if (!host.clientWidth || !host.clientHeight) blind = true;
    room();
    const to = { center: s.frame?.center || [s.lon, s.lat], zoom: stopZoom, pitch: SITE_PITCH, bearing: SITE_BEARING };
    faced = SITE_BEARING;
    if (jump) map.jumpTo(to); else { move(to); if (!REDUCED) aim = { pitch: SITE_PITCH, bearing: SITE_BEARING }; }
    nameBlocks(s);
    on.stop?.(id);
  }


  function nameBlocks(s) {
    for (const l of labels) l.remove();
    labels = (looked(s.id) ? s.blocks || [] : []).filter((f) => f.properties.id !== s.id).map((f) => {
      const ring = f.geometry.coordinates[0];
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'wm-block';
      el.dataset.id = f.properties.id;
      el.textContent = f.properties.name;
      el.setAttribute('aria-label', `Open ${f.properties.name}`);
      el.addEventListener('click', (e) => { e.stopPropagation(); (on.name || on.open)?.(f.properties.id); });
      return new m.Marker({ element: el, anchor: 'bottom', offset: [0, -8] })
        .setLngLat(blockHead(f)).addTo(map);
    });
    shade();
  }

  const deep = tilesUrl ? map.getSource('world')?.maxzoom ?? 15 : 0;
  if (tilesUrl) {
    for (const id of ['own-real', 'own-real-edge', 'own-real-cap']) map.setLayerZoomRange(id, deep, 24);
    const own = ownFilters();
    for (const id of ['own', 'own-edge']) map.setFilter(id, own.box);
    map.setFilter('own-cap', own.cap);
  }
  let picking = false;
  let tilted = null;
  const dress = () => {
    if (picking) return;
    const now = map.getPitch() > 8;
    if (now === tilted) return;
    tilted = now;
    for (const id of ['own-edge', 'own-real-edge']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', now ? 'none' : 'visible');
    for (const id of ['own-cap', 'own-real-cap']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', now ? 'visible' : 'none');
  };
  dress();
  for (const ev of ['pitch', 'moveend', 'idle']) map.on(ev, dress);
  let realOf = new Map(), realKey = null;
  const sought = new Map();
  const far = new Set();
  const picksOf = (s) => JSON.stringify((s.blocks || []).map((f) => [f.properties.id, f.properties.pick || null]));
  const nearEnough = () => map.getZoom() >= deep;
  function paintOwn() {
    const blocks = sites.flatMap((s) => s.blocks || []);
    const close = nearEnough();
    const waiting = (f) => Boolean(tilesUrl) && f.properties.pick && (f.properties.site === at || close) &&
      !sought.has(f.properties.site) && !far.has(f.properties.site);
    map.getSource('own')?.setData({ type: 'FeatureCollection',
      features: blocks.filter((f) => f.properties.real != null || !waiting(f)).map((f) => ({
        type: 'Feature', geometry: f.far || f.geometry,
        properties: { id: f.properties.id, site: f.properties.site, name: f.properties.name, height: f.properties.height,
          ...(f.properties.real != null ? { real: true } : {}),
          ...(blockUnsure(f, { tiles: tilesUrl, sought, far }) ? { unsure: true } : {}) } })) });
    realOf = new Map(blocks.filter((f) => f.properties.real != null)
      .flatMap((f) => [f.properties.real, ...(f.shape?.kin || [])].map((id) => [id, f.properties])));
    const ids = [...realOf.keys()];
    const key = JSON.stringify(ids);
    if (!tilesUrl || key === realKey) return;
    realKey = key;
    map.setFilter('own-real', realFilter(ids));
    map.setFilter('own-real-edge', realFilter(ids));
    map.setFilter('own-real-cap', realFilter(ids));
    map.setFilter('buildings', ['any', ['<', ['zoom'], deep], ['!', realFilter(ids)]]);
  }
  function seekReal(settled = false) {
    if (!tilesUrl || !nearEnough()) return;
    const view = map.getBounds();
    const due = sites.filter((s) => (s.blocks || []).some((f) => f.properties.pick) &&
      sought.get(s.id) !== picksOf(s) && (s.id === at || view.contains([s.lon, s.lat])));
    if (!due.length) return;
    const outer = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);
    const feats = map.querySourceFeatures('world', { sourceLayer: 'buildings' }).filter((f) => f.id != null);
    const top = Math.max(...feats.map((f) => f._z ?? deep));
    const deepest = feats.filter((f) => (f._z ?? top) === top);
    const inHand = new Set(deepest.filter((f) => f._x != null).map((f) => `${f._x}/${f._y}`));
    if (!settled && (top !== deep || !inHand.size)) return;
    const pieces = deepest.map((f) => ({ id: f.id, polys: outer(f.geometry), height: f.properties?.height }));
    const hits = [];
    let seen = false;
    for (const s of due) {
      const mine = findBuildings(pieces, s.blocks);
      if (!settled && ![...tilesNeeded(s.blocks, mine, deep)].every((t) => inHand.has(t))) continue;
      hits.push(...mine);
      sought.set(s.id, picksOf(s));
      seen = true;
    }
    if (hits.length) on.real?.(hits);
    if (seen) paintOwn();
  }
  let lookSoon = false;
  map.on('sourcedata', (e) => {
    const c = e.tile?.tileID?.canonical;
    if (!tilesUrl || e.sourceId !== 'world' || !c || c.z !== deep || lookSoon) return;
    const t = `${c.x}/${c.y}`;
    const near = (s) => tilesNeeded((s.blocks || []).map((f) => ({ properties: { ...f.properties, near: BLOCK_MAX_M } })), [], deep).has(t);
    if (!sites.some((s) => sought.get(s.id) !== picksOf(s) && near(s))) return;
    lookSoon = true;
    queueMicrotask(() => { lookSoon = false; seekReal(); });
  });
  let wasClose = null;
  map.on('zoom', () => { if (tilesUrl && nearEnough() !== wasClose) { wasClose = nearEnough(); paintOwn(); } });
  map.on('idle', () => {
    seekReal(true);
    if (tilesUrl && at && !sought.has(at) && !far.has(at) && map.getZoom() < deep) { far.add(at); paintOwn(); }
  });

  const pressBlock = (p, e) => {
    e.originalEvent?.stopPropagation();
    if (picking) return;
    if (at === p.site) on.open?.(p.id); else toSite(p.site);
  };
  map.on('click', 'own', (e) => { const f = e.features?.[0]; if (f) pressBlock(f.properties, e); });
  for (const id of ['own', ...(tilesUrl ? ['own-real'] : [])]) {
    map.on('mouseenter', id, () => { if (!picking) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { if (!picking) map.getCanvas().style.cursor = ''; });
  }
  if (tilesUrl) map.on('click', 'own-real', (e) => { const p = realOf.get(e.features?.[0]?.id); if (p) pressBlock(p, e); });
  map.on('movestart', (e) => { if (e.originalEvent) handed = true; });
  map.on('moveend', () => { if (!turnFrom && coreMarks.some((mk) => mk.wanLine)) standWans(); });
  map.on('moveend', () => {
    if (turnFrom || framing || aim) return;
    const b = map.getBearing();
    if (Math.abs(((b - faced + 540) % 360) - 180) < 4) return;
    faced = b;
    byTurn = true;
    try { on.turned?.(Math.round(b * 10) / 10); } finally { byTurn = false; }
  });

  let turning = false, turnFrom = null, drawing = false;
  const canvasBox = map.getCanvasContainer();
  canvasBox.addEventListener('pointerdown', (e) => {
    if (!turning || e.ctrlKey || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.target !== map.getCanvas()) return;
    turnFrom = { x: e.clientX, y: e.clientY, bearing: map.getBearing(), pitch: map.getPitch(), id: e.pointerId };
    canvasBox.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  canvasBox.addEventListener('pointermove', (e) => {
    if (!turnFrom || e.pointerId !== turnFrom.id) return;
    const dx = e.clientX - turnFrom.x, dy = e.clientY - turnFrom.y;
    map.jumpTo({ bearing: turnFrom.bearing - dx * 0.5, pitch: Math.max(0, Math.min(70, turnFrom.pitch - dy * 0.3)) });
  });
  const turnEnd = (e) => {
    if (!turnFrom || e.pointerId !== turnFrom.id) return;
    turnFrom = null;
    map.fire('moveend');
  };
  canvasBox.addEventListener('pointerup', turnEnd);
  canvasBox.addEventListener('pointercancel', turnEnd);
  function setTurning(want) {
    turning = Boolean(want);
    if (turning) { map.dragPan.disable(); map.touchZoomRotate.disableRotation(); } else { map.dragPan.enable(); map.touchZoomRotate.enableRotation(); }
    canvasBox.classList.toggle('wm-turning', turning);
    on.turn?.(turning);
  }

  let wheelAt = 0, upAt = 0;
  host.addEventListener('wheel', () => { wheelAt = performance.now(); }, { passive: true, capture: true });
  map.on('zoom', () => {
    const now = performance.now();
    if (!at || now - wheelAt > 1200 || now - upAt < 900) return;
    if (map.getZoom() < stopZoom - 0.6) {
      upAt = now;
      map.scrollZoom.disable();
      if (on.out) on.out(); else toAll();
      setTimeout(() => map.scrollZoom.enable(), REDUCED ? 300 : 1300);
    }
  });
  let lastZoom = null, lastSphere = null;
  host.addEventListener('wheel', () => { if (map.scrollZoom.isEnabled()) ownAt = performance.now(); }, { passive: true, capture: true });
  host.addEventListener('touchmove', () => { ownAt = performance.now(); }, { passive: true, capture: true });
  map.on('zoom', () => {
    const zoom = map.getZoom(), sphere = sphereZoom();
    const falling = lastZoom !== null && zoom < lastZoom - 1e-6 && sphere < lastSphere - 1e-6;
    lastZoom = zoom; lastSphere = sphere;
    if (framing) return;
    const now = performance.now();
    const own = ownAt > flownAt && now - ownAt < 1200;
    if (!frameWheeledToTop({ frame: frameAt, site: at, own, falling, sphere, globe: globeZoom })) return;
    map.scrollZoom.disable();
    toAll();
    setTimeout(() => map.scrollZoom.enable(), REDUCED ? 300 : 1300);
  });
  map.on('dblclick', (e) => {
    if (drawing || turning || e.originalEvent?.target !== map.getCanvas()) return;
    if (atWide() && on.lands?.()) return;
    map.easeTo({ zoom: map.getZoom() + (e.originalEvent.shiftKey ? -1 : 1), around: e.lngLat,
      duration: REDUCED ? 0 : 300, essential: true });
  });
  map.on('click', (e) => {
    if (!on.land || !atWide() || picking || drawing || turning || e.originalEvent?.target !== map.getCanvas()) return;
    if (e.originalEvent.detail > 1) return;
    const back = map.project(e.lngLat);
    if (!(Math.hypot(back.x - e.point.x, back.y - e.point.y) <= 3)) return;
    const p = e.lngLat.wrap();
    on.land(p.lat, p.lng);
  });

  return {
    at: () => at,
    looked,
    toAll, toSite,
    toFrame,
    frame: () => (at ? '' : frameAt),
    toBox(ring) {
      if (!Array.isArray(ring) || ring.length < 4) return;
      flownAt = performance.now();
      const lons = ring.map((q) => q[0]), lats = ring.map((q) => q[1]);
      const { w, h } = room();
      const padding = { top: Math.min(150, h * 0.2), bottom: Math.min(110, h * 0.15),
        left: Math.min(140, w * 0.12), right: Math.min(160, w * 0.14) };
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding, maxZoom: 20.5, pitch: 0, bearing: 0, duration: REDUCED ? 0 : 900, essential: true });
    },
    zoomBy(dir) { ownAt = performance.now(); map.easeTo({ zoom: map.getZoom() + (dir > 0 ? 1 : -1), duration: REDUCED ? 0 : 300, essential: true }); },
    shown(id, on) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); },
    turn(want = !turning) { if (!drawing) setTurning(want); return turning; },
    atGlobe,
    update(list, nextBounds, { globe = false } = {}) {
      const moved = JSON.stringify(nextBounds) !== JSON.stringify(bounds);
      sites = list; bounds = nextBounds;
      const turned = Boolean(globe) !== globeWanted;
      globeWanted = Boolean(globe);
      setGlobe(globeWanted);
      const seen = new Set();
      for (const s of list) {
        seen.add(s.id);
        let mk = marks.get(s.id);
        if (!mk) {
          const el = document.createElement('button');
          el.type = 'button';
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = sites.find((x) => x.id === s.id) || s;
            if (cur.direct) on.open?.(cur.id);
            else if (at === cur.id) (on.again ? on.again(cur.id) : toAll());
            else toSite(cur.id);
          });
          mk = new m.Marker({ element: el, anchor: 'left', offset: [-11, 0] }).setLngLat([s.lon, s.lat]).addTo(map);
          marks.set(s.id, mk);
        }
        const el = mk.getElement();
        const covered = el.classList.contains('maplibregl-marker-covered');
        el.className = `wm-site wm-pin${s.worst ? ` wm-${s.worst}` : ''}${s.kind === 'datacenter' ? ' wm-dc' : ''}${s.id === at ? ' wm-here' : ''}`;
        if (covered) el.classList.add('maplibregl-marker-covered');
        el.title = s.address || s.name;
        if (s.watch) el.dataset.watch = s.watch; else delete el.dataset.watch;
        if (s.kev) el.dataset.kev = '1'; else delete el.dataset.kev;
        el.setAttribute('aria-label', s.say);
        el.innerHTML = '<span class="wm-mark" aria-hidden="true"></span>' +
          `<span class="wm-text"><span class="wm-name">${esc(s.name)}</span><span class="wm-n">${esc(s.what)}</span>${tagHTML(s.id, A.signalsFeed)}</span>`;
        mk.setLngLat([s.lon, s.lat]);
      }
      for (const [id, mk] of marks) if (!seen.has(id)) { mk.remove(); marks.delete(id); }
      const gone = Boolean(at) && !seen.has(at);
      if (gone) toAll();
      if (at) nameBlocks(sites.find((x) => x.id === at));
      if (!at && !gone && (first || turned || (moved && !frameAt))) {
        const jump = first;
        first = false;
        const one = sites.length === 1 && !sites[0].direct;
        if (jump && one) toSite(sites[0].id, true); else toAll(jump);
        if (jump) map.once('idle', () => host.classList.add('wm-ready'));
      }
      paintOwn();
      if (atWide()) nameGlobe();
    },
    draft(ring) {
      map.getSource('draft')?.setData({ type: 'FeatureCollection',
        features: ring ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] : [] });
    },
    drawBox(done) {
      if (turning) setTurning(false);
      drawing = true;
      map.easeTo({ pitch: 0, bearing: 0, duration: REDUCED ? 0 : 500 });
      map.dragPan.disable();
      const canvas = map.getCanvas();
      canvas.style.cursor = 'crosshair';
      let from = null, last = null;
      const ring = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [a[0], a[1]]];
      const down = (e) => { from = [e.lngLat.lng, e.lngLat.lat]; last = from; e.preventDefault(); };
      const move = (e) => { if (from) { last = [e.lngLat.lng, e.lngLat.lat]; this.draft(ring(from, last)); } };
      const stop = () => {
        map.off('mousedown', down); map.off('mousemove', move); map.off('mouseup', up);
        removeEventListener('mouseup', away);
        map.dragPan.enable();
        drawing = false;
        canvas.style.cursor = '';
      };
      const finish = (b) => {
        const a = from;
        stop();
        from = null;
        if (a && b && (a[0] !== b[0] || a[1] !== b[1])) done(a, b); else { this.draft(null); done(null, null); }
      };
      const up = (e) => finish([e.lngLat.lng, e.lngLat.lat]);
      const away = () => { if (from) finish(last); };
      map.on('mousedown', down); map.on('mousemove', move); map.on('mouseup', up);
      addEventListener('mouseup', away);
      return () => { stop(); this.draft(null); };
    },
    pickBuilding(center, done, missed) {
      if (!tilesUrl) { done(null); return () => {}; }
      if (turning) setTurning(false);
      picking = true;
      map.easeTo({ ...(center ? { center } : {}), zoom: Math.max(map.getZoom(), PICK_ZOOM),
        pitch: 0, bearing: 0, duration: REDUCED ? 0 : 500 });
      const canvas = map.getCanvas();
      canvas.style.cursor = 'crosshair';
      host.classList.add('wm-picking');
      const was = new Map();
      const set = (id, on) => {
        if (!map.getLayer(id)) return;
        was.set(id, map.getLayoutProperty(id, 'visibility') || 'visible');
        map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      };
      for (const id of ['own', 'own-edge', 'own-cap']) set(id, false);
      set('buildings', true);
      const stop = () => {
        if (!picking) return;
        map.off('click', press);
        for (const [id, v] of was) map.setLayoutProperty(id, 'visibility', v);
        host.classList.remove('wm-picking');
        canvas.style.cursor = '';
        picking = false;
        tilted = null;
        dress();
      };
      const press = (e) => {
        e.originalEvent?.stopPropagation();
        const layers = ['buildings', 'own-real'].filter((id) => map.getLayer(id));
        if (!map.queryRenderedFeatures(e.point, { layers }).length) { missed?.(); return; }
        stop();
        done([e.lngLat.lng, e.lngLat.lat]);
      };
      map.on('click', press);
      return stop;
    },
    dragBox(ring, moved) {
      let at = null;
      const canvas = map.getCanvas();
      const down = (e) => {
        const poly = drawing || turning ? null : ring();
        if (!poly || !inRing([e.lngLat.lng, e.lngLat.lat], poly)) return;
        at = e.lngLat;
        e.preventDefault();
        canvas.style.cursor = 'move';
      };
      const move = (e) => {
        if (!at) return;
        moved(e.lngLat.lng - at.lng, e.lngLat.lat - at.lat);
        at = e.lngLat;
      };
      const up = () => { if (at) { at = null; canvas.style.cursor = ''; } };
      map.on('mousedown', down); map.on('mousemove', move); map.on('mouseup', up);
      addEventListener('mouseup', up);
      return () => {
        map.off('mousedown', down); map.off('mousemove', move); map.off('mouseup', up);
        removeEventListener('mouseup', up);
        up();
      };
    },
    core(spec, pick, { still = false } = {}) {
      const key = spec ? JSON.stringify(spec) : '';
      if (key === coreKey) return;
      const had = document.activeElement?.closest?.('.wm-core')?.dataset;
      hideCore();
      if (!spec) return;
      coreKey = key;
      const fk = spec.frame ? JSON.stringify(spec.frame) : '';
      const zoomed = Math.abs(map.getZoom() - stopZoom) > 0.3, was = why, news = was === (why = JSON.stringify(spec.why || ''));
      if (at && fk && fk !== frameKey && (byTurn ? zoomed : news && (zoomed || handed))) frameKey = fk;
      if (at && fk && fk !== frameKey && still && !map.isMoving()) frameKey = fk;
      if (at && fk && fk !== frameKey) {
        frameKey = fk;
        const f = spec.frame;
        stopZoom = f.zoom; handed = false;
        const going = aim;
        const to = { center: f.focus || f.center, offset: f.offset || [0, 0], zoom: f.zoom,
          pitch: going ? going.pitch : map.getPitch(), bearing: going ? going.bearing : map.getBearing() };
        framing = true;
        try { map.easeTo({ ...to, duration: REDUCED ? 0 : going ? 1100 : 700, essential: true }); }
        finally { framing = false; }
        aim = going && map.isMoving() ? going : null;
        const tilted = !going && Math.abs(map.getPitch() - SITE_PITCH) > 8;
        if (tilted) {
          const mine = key;
          const later = () => { if (coreKey === mine) refit(f.offset || [0, 0]); };
          if (map.isMoving()) map.once('moveend', later); else requestAnimationFrame(later);
        }
      }
      const line = (coords, kind, more = {}) => ({ type: 'Feature', properties: { kind, ...more }, geometry: { type: 'LineString', coordinates: coords } });
      const hex = (h) => (/^#[0-9a-f]{3,8}$/i.test(h || '') ? { hue: h } : {});
      map.getSource('reach')?.setData({ type: 'FeatureCollection', features: (spec.reach || []).map((r) => (
        { type: 'Feature', properties: { names: (r.names || []).join(', ') }, geometry: { type: 'Polygon', coordinates: [reachRing(r.at, r.m)] } })) });
      map.getSource('core')?.setData({ type: 'FeatureCollection',
        features: [...(spec.stems || []).map((l) => line(l.line || l, 'stem', hex(l.hue))),
          ...(spec.hoops || []).map((l) => line(l, 'hoop')), ...spec.inner.map((l) => line(l, 'inner')),
          ...spec.wan.map((w) => line(w.line, 'wan', hex(w.hue)))] });
      noded = new Set([...spec.items.filter((n) => n.kind === 'building').map((n) => n.id), ...(spec.quiet || [])]);
      hubbed = spec.hub || null; shade();
      coreMarks = [
        ...spec.items.map((n) => {
          if (n.kind === 'building') {
            const el = document.createElement('div');
            el.className = `wm-core wm-core-building${n.open ? ' wm-core-open' : ''}`;
            el.dataset.key = n.key;
            if (n.kev) el.dataset.kev = '1';
            el.innerHTML = `<button type="button" class="wm-core-mark" aria-expanded="${Boolean(n.open)}" ` +
              `aria-label="${esc(`${n.name}, ${n.what}. Press to ${n.open ? 'fold it away' : 'see what it stands on'}.`)}"></button>` +
              `<button type="button" class="wm-core-text" aria-label="${esc(`Open ${n.name}`)}">` +
              `<span class="wm-core-name">${esc(n.name)}</span><span class="wm-core-what">${esc(n.what)}</span></button>`;
            el.querySelector('.wm-core-mark').addEventListener('click', (e) => { e.stopPropagation(); pick?.(n.kind, n.id); });
            el.querySelector('.wm-core-text').addEventListener('click', (e) => { e.stopPropagation(); (on.name || on.open)?.(n.id); });
            return new m.Marker({ element: el, anchor: 'top', offset: [0, -9] }).setLngLat(n.at).addTo(map);
          }
          const svc = n.kind === 'service';
          const el = document.createElement(svc ? 'span' : 'button');
          el.className = `wm-core wm-core-${n.kind}${n.open ? ' wm-core-open' : ''}${STATES.has(n.state) ? ` wm-is-${n.state}` : ''}`;
          Object.assign(el.dataset, { key: n.key, next: n.next || '' }, n.watch ? { watch: n.watch } : {});
          if (n.kev) el.dataset.kev = '1';
          if (n.dev) el.dataset.dev = n.dev;
          if (!svc) {
            el.type = 'button';
            if (!n.press) el.setAttribute('aria-expanded', String(Boolean(n.open)));
            el.setAttribute('aria-label', `${n.name}, ${n.what}. Press ${n.press ? n.press : n.open ? 'to shut its card' : n.plain ? 'for its card' : 'for its card and its services'}.`);
            el.addEventListener('click', (e) => { e.stopPropagation(); pick?.(n.kind, n.id); });
          } else el.title = n.what;
          el.innerHTML = `<span class="wm-core-mark" aria-hidden="true">${n.dot || ''}</span>` +
            `<span class="wm-core-text"><span class="wm-core-name">${esc(n.name)}</span><span class="wm-core-what">${esc(n.what)}</span></span>`;
          if (n.near) for (const part of el.children) part.style.zoom = n.near;
          return new m.Marker({ element: el, anchor: 'top', offset: [0, -9] }).setLngLat(n.at).addTo(map);
        }),
        ...spec.wan.map((w) => {
          const el = document.createElement('span');
          el.className = 'wm-wan'; el.textContent = w.label;
          el.style.visibility = 'hidden';
          const mk = new m.Marker({ element: el, anchor: 'center' }).setLngLat(w.at).addTo(map);
          mk.wanLine = w.line;
          return mk;
        }),
      ];
      refocus(coreMarks, had);
      const mine = coreKey;
      const settle = () => { if (coreKey === mine) standWans(); };
      if (map.isMoving()) map.once('moveend', settle); else requestAnimationFrame(settle);
    },
    links(list) {
      map.getSource('links')?.setData({ type: 'FeatureCollection',
        features: list.map((line) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } })) });
    },
    resize() {
      const w = host.clientWidth, h = host.clientHeight;
      const canvas = map.getCanvas();
      const stale = blind && Boolean(w && h) && (canvas.clientWidth !== w || canvas.clientHeight !== h);
      if (w && h) blind = false;
      if (!w || !h || (!stale && w === size.w && h === size.h)) return;
      const fresh = !size.w;
      size = { w, h };
      framing = true;
      try { map.resize(); } finally { framing = false; }
      if (!at && !fresh && frameAt) toFrame(frameBox, frameAt, stale);
      else if (!at && !fresh) toAll(stale);
      else if (at && stale) toSite(at);
    },
    destroy() {
      globeStop = false; frameAt = ''; frameBox = null;
      stopSway();
      schemeWatch?.disconnect();
      for (const ev of SWAY_STOPS) host.removeEventListener(ev, touched, { capture: true });
      document.removeEventListener('visibilitychange', onShown);
      hideCore(); for (const l of labels) l.remove(); for (const mk of marks.values()) mk.remove(); map.remove();
    },
  };
}
