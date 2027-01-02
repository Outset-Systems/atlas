
import { REDUCED } from './config.js';
import { BLOCK_MAX_M, blockUnsure, findBuildings, inRing, ownFilters, tilesNeeded } from './worldmap-site.js';
import { realFilter } from './worldmap-style.js';

const PICK_ZOOM = 18;

export function buildingsOn(map, host, { tilesUrl, on, now, toSite, setTurning }) {
  let drawing = false;
  function looked(id) {
    const { sites } = now();
    const s = sites.find((x) => x.id === id);
    const picked = (s?.blocks || []).filter((f) => f.properties.pick);
    return !tilesUrl || !picked.length || sought.has(id) || far.has(id) || picked.every((f) => f.properties.real != null);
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
    const { sites, at } = now();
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
    const { sites, at } = now();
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
    const t = `${c.x}/${c.y}`, { sites } = now();
    const near = (s) => tilesNeeded((s.blocks || []).map((f) => ({ properties: { ...f.properties, near: BLOCK_MAX_M } })), [], deep).has(t);
    if (!sites.some((s) => sought.get(s.id) !== picksOf(s) && near(s))) return;
    lookSoon = true;
    queueMicrotask(() => { lookSoon = false; seekReal(); });
  });
  let wasClose = null;
  map.on('zoom', () => { if (tilesUrl && nearEnough() !== wasClose) { wasClose = nearEnough(); paintOwn(); } });
  map.on('idle', () => {
    seekReal(true);
    const { at } = now();
    if (tilesUrl && at && !sought.has(at) && !far.has(at) && map.getZoom() < deep) { far.add(at); paintOwn(); }
  });

  const pressBlock = (p, e) => {
    e.originalEvent?.stopPropagation();
    if (picking) return;
    if (now().at === p.site) on.open?.(p.id); else toSite(p.site);
  };
  map.on('click', 'own', (e) => { const f = e.features?.[0]; if (f) pressBlock(f.properties, e); });
  for (const id of ['own', ...(tilesUrl ? ['own-real'] : [])]) {
    map.on('mouseenter', id, () => { if (!picking) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { if (!picking) map.getCanvas().style.cursor = ''; });
  }
  if (tilesUrl) map.on('click', 'own-real', (e) => { const p = realOf.get(e.features?.[0]?.id); if (p) pressBlock(p, e); });

  const hands = {
    draft(ring) {
      map.getSource('draft')?.setData({ type: 'FeatureCollection',
        features: ring ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] : [] });
    },
    drawBox(done) {
      if (now().turning) setTurning(false);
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
      if (now().turning) setTurning(false);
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
        const poly = drawing || now().turning ? null : ring();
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
  };
  return { looked, paintOwn, picking: () => picking, drawing: () => drawing, hands };
}
