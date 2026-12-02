
import { REDUCED, esc } from './config.js';
import { SITE_VIEW } from './worldmap-model.js';

const BASE = new URL('./vendor/maplibre/', import.meta.url).href;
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

function styleFor(tilesUrl) {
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
    },
    layers: [{ id: 'ground', type: 'background', paint: { 'background-color': abyss } }],
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.35, position: [1.2, 210, 40] },
  };
  if (tilesUrl) {
    style.sources.world = { type: 'vector', url: `pmtiles://${tilesUrl}`,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' };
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
    { id: 'draft-fill', type: 'fill', source: 'draft', paint: { 'fill-color': gilt, 'fill-opacity': 0.22 } },
    { id: 'draft-edge', type: 'line', source: 'draft', paint: { 'line-color': gilt, 'line-width': 2 } },
    { id: 'links', type: 'line', source: 'links', layout: { 'line-cap': 'round' },
      paint: { 'line-color': gilt, 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [2, 2] } },
    { id: 'core-stem', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'stem'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': token('--text-dim', '#9A8F78'), 'line-width': 2, 'line-opacity': 0.9, 'line-dasharray': [0, 2.5] } },
    { id: 'core-inner', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'inner'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': token('--text-dim', '#9A8F78'), 'line-width': 1, 'line-opacity': 0.35 } },
    { id: 'core-wan', type: 'line', source: 'core', filter: ['==', ['get', 'kind'], 'wan'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': gilt, 'line-width': 2, 'line-opacity': 0.85, 'line-dasharray': [2, 1.5] } },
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

const LABEL_FACE = 'Alegreya Sans';

const { zoom: SITE_ZOOM, pitch: SITE_PITCH, bearing: SITE_BEARING } = SITE_VIEW;

export async function mountGround(host, { tilesUrl = '', on = {} } = {}) {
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
      container: host, style: styleFor(tilesUrl ? new URL(tilesUrl, location.href).href : ''),
      center: [0, 20], zoom: 1, pitch: 0, bearing: 0, maxPitch: 70,
      attributionControl: tilesUrl ? { compact: false } : false,
      scrollZoom: false, doubleClickZoom: false, keyboard: false, boxZoom: false,
      fadeDuration: REDUCED ? 0 : 300,
    });
  } catch (err) {
    console.warn('world map: no WebGL for the ground, keeping the flat level', err);
    return null;
  }
  await new Promise((resolve) => { if (map.loaded()) resolve(); else map.once('load', resolve); });
  setTimeout(() => host.classList.add('wm-ready'), 4000);

  let sites = [], labels = [], at = '', bounds = null, first = true;
  let coreMarks = [], coreKey = '', frameKey = '';
  let noded = new Set();
  const shade = () => { for (const l of labels) l.getElement().hidden = noded.has(l.getElement().dataset.id); };
  function standWans() {
    const box = (el) => el.getBoundingClientRect();
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > -6 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > -4;
    const taken = coreMarks.filter((mk) => !mk.wanLine).map((mk) => box(mk.getElement()));
    const card = document.getElementById('card');
    if (card?.classList.contains('visible')) taken.push(box(card));
    for (const c of document.querySelectorAll('.rl-crumb')) taken.push(box(c));
    const top = (document.getElementById('scenes-list')?.getBoundingClientRect().bottom || 56) + 4;
    for (const mk of coreMarks.filter((x) => x.wanLine)) {
      const el = mk.getElement();
      const w = el.offsetWidth, h = el.offsetHeight;
      const [a, b] = mk.wanLine;
      const pa = map.project(a);
      let best = null;
      for (let i = 1; i <= 48 && !(best && best.cover === 0); i++) {
        const t = i / 48;
        const ll = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const p = map.project(ll);
        if (Math.hypot(p.x - pa.x, p.y - pa.y) < 40) continue;
        const r = { left: p.x - w / 2, right: p.x + w / 2, top: p.y - h / 2, bottom: p.y + h / 2 };
        if (r.left < 8 || r.right > innerWidth - 8 || r.top < top || r.bottom > innerHeight - 30) continue;
        const cover = taken.reduce((sum, q) => sum + (hit(r, q)
          ? Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)) + 1 : 0), 0);
        if (!best || cover < best.cover) best = { ll, r, cover };
      }
      if (best) { mk.setLngLat(best.ll); taken.push(best.r); } else taken.push(box(el));
      el.style.visibility = '';
    }
  }
  function hideCore() {
    for (const mk of coreMarks) mk.remove();
    coreMarks = []; coreKey = '';
    noded = new Set(); shade();
    map.getSource('core')?.setData({ type: 'FeatureCollection', features: [] });
  }
  const marks = new Map();
  let size = { w: host.clientWidth, h: host.clientHeight };
  const move = (opts) => (REDUCED ? map.jumpTo(opts) : map.flyTo({ ...opts, duration: 1100, essential: true }));

  function toAll(jump = false) {
    at = '';
    frameKey = '';
    hideCore();
    host.classList.remove('wm-at-site');
    for (const l of labels) l.remove();
    labels = [];
    if (bounds) {
      const w = host.clientWidth, h = host.clientHeight;
      const padding = { top: Math.min(170, h * 0.25), bottom: Math.min(120, h * 0.18),
        left: Math.min(160, w * 0.15), right: Math.min(300, w * 0.28) };
      map.fitBounds(bounds, { padding, maxZoom: 15, pitch: 0, bearing: 0, duration: REDUCED || jump ? 0 : 1100, essential: true });
    }
    on.stop?.('');
  }

  function toSite(id) {
    const s = sites.find((x) => x.id === id);
    if (!s) return;
    at = id;
    host.classList.add('wm-at-site');
    frameKey = s.frame ? JSON.stringify(s.frame) : '';
    move({ center: s.frame?.center || [s.lon, s.lat], zoom: s.frame?.zoom || SITE_ZOOM, pitch: SITE_PITCH, bearing: SITE_BEARING });
    nameBlocks(s);
    on.stop?.(id);
  }

  function nameBlocks(s) {
    for (const l of labels) l.remove();
    labels = (s.blocks || []).filter((f) => f.properties.id !== s.id).map((f) => {
      const ring = f.geometry.coordinates[0];
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'wm-block';
      el.dataset.id = f.properties.id;
      el.hidden = noded.has(f.properties.id);
      el.textContent = f.properties.name;
      el.setAttribute('aria-label', `Open ${f.properties.name}`);
      el.addEventListener('click', (e) => { e.stopPropagation(); on.open?.(f.properties.id); });
      return new m.Marker({ element: el, anchor: 'bottom', offset: [0, -8] })
        .setLngLat([(ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2]).addTo(map);
    });
  }

  map.on('click', 'own', (e) => {
    const f = e.features?.[0];
    if (!f) return;
    if (at === f.properties.site) on.open?.(f.properties.id); else toSite(f.properties.site);
  });
  map.on('mouseenter', 'own', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'own', () => { map.getCanvas().style.cursor = ''; });
  let wheelAt = 0;
  host.addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = performance.now();
    if (at && !e.ctrlKey && now - wheelAt > 600) toAll();
    wheelAt = now;
  }, { passive: false });

  return {
    at: () => at,
    toAll, toSite,
    update(list, nextBounds) {
      const moved = JSON.stringify(nextBounds) !== JSON.stringify(bounds);
      sites = list; bounds = nextBounds;
      map.getSource('own')?.setData({ type: 'FeatureCollection', features: list.flatMap((s) => s.blocks || []) });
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
        el.className = `wm-site wm-pin${s.worst ? ` wm-${s.worst}` : ''}`;
        el.title = s.address || s.name;
        el.setAttribute('aria-label', s.say);
        el.innerHTML = '<span class="wm-mark" aria-hidden="true"></span>' +
          `<span class="wm-text"><span class="wm-name">${s.dot || ''}${esc(s.name)}</span><span class="wm-n">${esc(s.what)}</span></span>`;
        mk.setLngLat([s.lon, s.lat]);
      }
      for (const [id, mk] of marks) if (!seen.has(id)) { mk.remove(); marks.delete(id); }
      if (at && !seen.has(at)) at = '';
      if (at) nameBlocks(sites.find((x) => x.id === at));
      if (!at && (moved || first)) {
        const jump = first;
        first = false;
        toAll(jump);
        if (jump) map.once('idle', () => host.classList.add('wm-ready'));
      }
    },
    draft(ring) {
      map.getSource('draft')?.setData({ type: 'FeatureCollection',
        features: ring ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] : [] });
    },
    drawBox(done) {
      map.easeTo({ pitch: 0, bearing: 0, duration: REDUCED ? 0 : 500 });
      map.dragPan.disable();
      const canvas = map.getCanvas();
      canvas.style.cursor = 'crosshair';
      let from = null;
      const ring = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [a[0], a[1]]];
      const down = (e) => { from = [e.lngLat.lng, e.lngLat.lat]; e.preventDefault(); };
      const move = (e) => { if (from) this.draft(ring(from, [e.lngLat.lng, e.lngLat.lat])); };
      const stop = () => {
        map.off('mousedown', down); map.off('mousemove', move); map.off('mouseup', up);
        map.dragPan.enable();
        canvas.style.cursor = '';
      };
      const up = (e) => {
        const a = from, b = [e.lngLat.lng, e.lngLat.lat];
        stop();
        from = null;
        if (a && (a[0] !== b[0] || a[1] !== b[1])) done(a, b); else { this.draft(null); done(null, null); }
      };
      map.on('mousedown', down); map.on('mousemove', move); map.on('mouseup', up);
      return () => { stop(); this.draft(null); };
    },
    core(spec, pick) {
      const key = spec ? JSON.stringify(spec) : '';
      if (key === coreKey) return;
      hideCore();
      if (!spec) return;
      coreKey = key;
      const fk = spec.frame ? JSON.stringify(spec.frame) : '';
      if (at && fk && fk !== frameKey) {
        frameKey = fk;
        const to = { center: spec.frame.center, zoom: spec.frame.zoom, pitch: SITE_PITCH, bearing: SITE_BEARING };
        if (REDUCED) map.jumpTo(to); else map.easeTo({ ...to, duration: 700, essential: true });
      }
      const line = (coords, kind) => ({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: coords } });
      map.getSource('core')?.setData({ type: 'FeatureCollection',
        features: [...(spec.stems || []).map((l) => line(l, 'stem')), ...spec.inner.map((l) => line(l, 'inner')),
          ...spec.wan.map((w) => line(w.line, 'wan'))] });
      noded = new Set(spec.items.filter((n) => n.kind === 'building').map((n) => n.id));
      shade();
      coreMarks = [
        ...spec.items.map((n) => {
          if (n.kind === 'building') {
            const el = document.createElement('div');
            el.className = `wm-core wm-core-building${n.open ? ' wm-core-open' : ''}`;
            el.dataset.coreKey = n.key;
            el.innerHTML = `<button type="button" class="wm-core-mark" aria-expanded="${Boolean(n.open)}" ` +
              `aria-label="${esc(`${n.name}, ${n.what}. Press to ${n.open ? 'fold it away' : 'see what it stands on'}.`)}"></button>` +
              `<button type="button" class="wm-core-text" aria-label="${esc(`Open ${n.name}`)}">` +
              `<span class="wm-core-name">${esc(n.name)}</span><span class="wm-core-what">${esc(n.what)}</span></button>`;
            el.querySelector('.wm-core-mark').addEventListener('click', (e) => { e.stopPropagation(); pick?.(n.kind, n.id); });
            el.querySelector('.wm-core-text').addEventListener('click', (e) => { e.stopPropagation(); on.open?.(n.id); });
            return new m.Marker({ element: el, anchor: 'top', offset: [0, -9] }).setLngLat(n.at).addTo(map);
          }
          const svc = n.kind === 'service';
          const el = document.createElement(svc ? 'span' : 'button');
          el.className = `wm-core wm-core-${n.kind}${n.open ? ' wm-core-open' : ''}`;
          el.dataset.coreKey = n.key;
          if (!svc) {
            el.type = 'button';
            el.setAttribute('aria-expanded', String(Boolean(n.open)));
            el.setAttribute('aria-label', `${n.name}, ${n.what}. Press ${n.open ? 'to shut its card' : 'for its card and its services'}.`);
            el.addEventListener('click', (e) => { e.stopPropagation(); pick?.(n.kind, n.id); });
          } else el.title = n.what;
          el.innerHTML = `<span class="wm-core-mark" aria-hidden="true">${n.dot || ''}</span>` +
            `<span class="wm-core-text"><span class="wm-core-name">${esc(n.name)}</span><span class="wm-core-what">${esc(n.what)}</span></span>`;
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
      if (!w || !h || (w === size.w && h === size.h)) return;
      const fresh = !size.w;
      size = { w, h };
      map.resize();
      if (!at && !fresh) toAll();
    },
    destroy() { hideCore(); for (const l of labels) l.remove(); for (const mk of marks.values()) mk.remove(); map.remove(); },
  };
}
