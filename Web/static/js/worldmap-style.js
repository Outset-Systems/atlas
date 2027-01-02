
import { wireLayers } from './worldmap-links.js';
import { dayOf, farTones, reInk, token } from './worldmap-ink.js';

export function styleFor(tilesUrl, overture = false) {
  const abyss = token('--abyss', '#0D0B07'), surface = token('--surface', '#16120D');
  const raised = token('--surface-2', '#1E1912'), line = token('--ink-line', '#3A342A');
  const soft = token('--ink-soft', '#57503F'), gilt = token('--gilt', '#C9A554');
  const style = {
    version: 8,
    sources: {
      own: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      links: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      draft: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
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
    ...wireLayers('links', token),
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

export const realFilter = (ids) => ['in', ['id'], ['literal', ids]];

const LABEL_FACE = 'Alegreya Sans';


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

const NEAR_PAST = 0.5, NEAR_FULL = 1.2, GLOBE_ZOOM_GUESS = 2.3;

export function globeInks(map, host, { tilesUrl, overture, landUrl, bordersUrl, statesFarUrl, statesUrl, off }) {
  let globeOn = false, globeAdded = false;
  let globeFramed = null;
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
    const soft = token('--ink-soft', '#57503F'), far = farTones(abyss, surface, raised);
    return { abyss, line, soft, sea: meet(far.sea, abyss), land: meet(far.land, surface) };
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
    if (on) map.setPaintProperty('ground', 'background-color', globeInk.sea);
    else reInk(map, dayOf(styleFor(tilesUrl, overture)));
    map.setSky(on ? skyFor() : undefined);
    tilesUnder(on);
    host.classList.toggle('wm-globe-on', on);
    if (!on) off();
  }
  const schemeWatch = typeof MutationObserver === 'function' ? new MutationObserver(() => { reInk(map, dayOf(styleFor(tilesUrl, overture))); tileInk = null; if (globeOn) inkGlobe(); }) : null;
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
  function framedAt(view) {
    if (globeFramed !== view.zoom) { globeFramed = view.zoom; stateFades(); }
  }
  return { setGlobe, addNearStates, framedAt, schemeWatch, globeOn: () => globeOn };
}
