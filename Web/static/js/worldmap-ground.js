
import { A, REDUCED, esc } from './config.js'; import { dressLabel, labelSize, placeLabels, tagHTML } from './upstream-tags.js';
import { frameBoxOk, frameView, frameWheeledToTop, globeMargin, globeView, swayAmplitude, swayLon, SWAY_PERIOD_S } from './worldmap-model.js'; import { SITE_VIEW, blockHead, reachRing } from './worldmap-site.js';
import { refocus, standName } from './worldmap-ring.js';
import { standTree } from './worldmap-stand.js'; import { boxPad } from './worldmap-tree.js';
import { siteAngle } from './worldmap-angle.js';
import { linksOn, postMarks } from './worldmap-links.js';
import { crownLine, standWans } from './worldmap-wans.js';
import { restWheel, wheeledOut } from './worldmap-wheel.js';
import { dayOf } from './worldmap-ink.js';
import { globeInks, styleFor } from './worldmap-style.js';
import { buildingsOn } from './worldmap-buildings.js';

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

const STATES = new Set(['healthy', 'degraded', 'down', 'maintenance', 'unheard']);

const { zoom: SITE_ZOOM } = SITE_VIEW;

const SWAY_REST_MS = 20000;
const SWAY_STEP_MS = 33;

const FRAME_MAX_ZOOM = 7;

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
      container: host, style: dayOf(styleFor(tilesUrl ? new URL(tilesUrl, location.href).href : '', overture)),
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
  let boxZoom = null;
  let topStop = null;
  const lone = () => sites.length === 1 && !sites[0].direct;
  let faced = siteAngle().bearing;
  let coreMarks = [], coreKey = '', frameKey = '';
  const tree = standTree(map, REDUCED);
  let aim = null, framing = false, byTurn = false, handed = false, why = '';
  map.on('moveend', () => { if (!framing) aim = null; });
  let flownAt = 0, ownAt = 0;
  let noded = new Set(), hubbed = null;
  const shade = () => { for (const l of labels) l.getElement().hidden = noded.has(l.getElement().dataset.id); standName(labels, hubbed); };
  function refit(offset) {
    const rs = coreMarks.filter((mk) => !mk.wanLine).map((mk) => mk.getElement().getBoundingClientRect()).filter((r) => r.width);
    if (!rs.length) return;
    const pad = 110;
    const x0 = Math.min(...rs.map((r) => r.left)) - pad, x1 = Math.max(...rs.map((r) => r.right)) + pad;
    const y0 = Math.min(...rs.map((r) => r.top)) - pad / 2, y1 = Math.max(...rs.map((r) => r.bottom)) + pad / 2;
    const side = Math.abs(offset[0]) * 2;
    const top = crownLine() + 8;
    const roomW = Math.max(1, innerWidth - side - 70), roomH = Math.max(1, innerHeight - top - 30);
    const need = Math.max((x1 - x0) / roomW, (y1 - y0) / roomH);
    const inside = x0 >= (offset[0] > 0 ? side : 0) + 60 && x1 <= innerWidth - (offset[0] < 0 ? side : 0) - 8 && y0 >= top && y1 <= innerHeight - 30;
    if (need <= 1 && inside) return;
    const mid = map.unproject([(x0 + x1) / 2, (y0 + y1) / 2]);
    const zoom = map.getZoom() - Math.min(1.5, Math.max(0, Math.log2(need)) + 0.05);
    map.easeTo({ center: mid, offset: [offset[0], (top - 30) / 2], zoom, duration: REDUCED ? 0 : 400, essential: true });
  }
  function hideCore(next = null) {
    tree.clear(next);
    coreMarks = []; coreKey = '';
    noded = new Set(); hubbed = null; shade();
    map.getSource('reach')?.setData({ type: 'FeatureCollection', features: [] });
  }
  const marks = new Map();
  let size = { w: host.clientWidth, h: host.clientHeight };
  let blind = false;
  const move = (opts) => (REDUCED ? map.jumpTo(opts) : map.flyTo({ ...opts, duration: 1100, essential: true }));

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

  let globeWanted = false, globeStop = false, globeZoom = null;
  let globeFloored = false;
  let frameAt = '', frameBox = null;
  const { setGlobe, addNearStates, framedAt, schemeWatch, globeOn } = globeInks(map, host, { tilesUrl, overture, landUrl, bordersUrl, statesFarUrl, statesUrl,
    off: () => { globeStop = false; frameAt = ''; frameBox = null; host.classList.remove('wm-globe'); stopSway(); clearNames(); } });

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
    framedAt(view);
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
    if (lone()) { toSite(sites[0].id, jump); return; }
    if (globeWanted && topStop) { toFrame(topStop.box, topStop.key, jump); return; }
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
    if (!globeOn() || !key || typeof key !== 'string' || !frameBoxOk(box)) return;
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
      boxZoom = null; stopZoom = lat0(view.zoom, view.center[1]);
      if (key === topStop?.key || map.getMinZoom() > view.zoom) map.setMinZoom(0);
      if (REDUCED || jump) map.jumpTo(to); else map.flyTo({ ...to, duration: 1100, essential: true });
      if (key === topStop?.key) map.setMinZoom(Math.max(0, lat0(view.zoom, view.center[1]) - 0.75));
    }
    on.stop?.('');
  }

  function toSite(id, jump = false) {
    const s = sites.find((x) => x.id === id);
    if (!s) return;
    flownAt = performance.now();
    at = id; first = false;
    frameAt = ''; frameBox = null;
    globeStop = false; host.classList.remove('wm-globe'); stopSway(); clearNames();
    host.classList.add('wm-at-site');
    for (const [sid, mk] of marks) mk.getElement().classList.toggle('wm-here', sid === id);
    frameKey = s.frame ? JSON.stringify(s.frame) : '';
    stopZoom = s.frame?.zoom || SITE_ZOOM; boxZoom = null; handed = false;
    const { pitch, bearing } = siteAngle();
    if (lone()) { map.setMinZoom(Math.max(0, stopZoom - 4)); globeFloored = true; }
    if (!host.clientWidth || !host.clientHeight) blind = true;
    room();
    const to = { center: s.frame?.center || [s.lon, s.lat], zoom: stopZoom, pitch, bearing };
    faced = bearing;
    if (jump) map.jumpTo(to); else { move(to); if (!REDUCED) aim = { pitch, bearing }; }
    nameBlocks(s);
    on.stop?.(id);
  }


  const wires = linksOn(map, 'links'), posts = postMarks(m, map, (id) => on.post?.(id));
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

  const { looked, paintOwn, picking, drawing, hands } = buildingsOn(map, host, { tilesUrl, on, toSite, setTurning,
    now: () => ({ sites, at, turning }) });
  map.on('movestart', (e) => { if (e.originalEvent) handed = true; });
  map.on('moveend', () => { if (!turnFrom && coreMarks.some((mk) => mk.wanLine)) standWans(map, coreMarks); });
  map.on('moveend', () => {
    if (turnFrom || framing || aim) return;
    const b = map.getBearing();
    if (Math.abs(((b - faced + 540) % 360) - 180) < 4) return;
    faced = b;
    byTurn = true;
    try { on.turned?.(Math.round(b * 10) / 10); } finally { byTurn = false; }
  });

  let turning = false, turnFrom = null;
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

  let outAt = 0, upAt = 0;
  host.addEventListener('wheel', (e) => { if (e.deltaY > 0) outAt = performance.now(); }, { passive: true, capture: true });
  map.on('zoom', () => {
    const now = performance.now();
    if (boxZoom === null && lone()) return;
    const stood = at || (frameAt === topStop?.key ? '' : frameAt);
    if (!wheeledOut({ site: stood, zoom: at ? map.getZoom() : sphereZoom(), stop: boxZoom ?? stopZoom, outAt, flownAt, upAt, now })) return;
    upAt = now;
    restWheel(map, REDUCED);
    if (on.out) on.out(); else toAll();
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
    restWheel(map, REDUCED);
    toAll();
  });
  host.addEventListener('mousedown', (e) => { if (e.detail > 1 && performance.now() - flownAt < 600) e.stopPropagation(); }, true);
  map.on('dblclick', (e) => {
    if (drawing() || turning || e.originalEvent?.target !== map.getCanvas()) return;
    if (performance.now() - flownAt < 600 || (atWide() && on.lands?.())) return;
    map.easeTo({ zoom: map.getZoom() + (e.originalEvent.shiftKey ? -1 : 1), around: e.lngLat,
      duration: REDUCED ? 0 : 300, essential: true });
  });
  map.on('click', (e) => {
    if (!on.land || !atWide() || picking() || drawing() || turning || e.originalEvent?.target !== map.getCanvas()) return;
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
      const padding = boxPad(w, h);
      const b = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
      const fit = { padding, maxZoom: 20.5, pitch: 0, bearing: 0 };
      boxZoom = map.cameraForBounds(b, fit)?.zoom ?? null;
      map.fitBounds(b, { ...fit, duration: REDUCED ? 0 : 900, essential: true });
    },
    boxZoom: () => boxZoom, looksAt: () => ({ zoom: map.getZoom(), middle: map.getCenter().toArray() }),
    angle: () => ({ pitch: map.getPitch(), bearing: map.getBearing() }),
    zoomBy(dir) { ownAt = performance.now(); map.easeTo({ zoom: map.getZoom() + (dir > 0 ? 1 : -1), duration: REDUCED ? 0 : 300, essential: true }); },
    shown(id, on) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); },
    turn(want = !turning) { if (!drawing()) setTurning(want); return turning; },
    atGlobe,
    update(list, nextBounds, { globe = false, top = null, asking = false } = {}) {
      const moved = JSON.stringify(nextBounds) !== JSON.stringify(bounds);
      sites = list; bounds = nextBounds;
      const turned = Boolean(globe) !== globeWanted || (top?.key || '') !== (topStop?.key || '');
      globeWanted = Boolean(globe); topStop = top;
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
        el.className = `wm-site wm-pin${s.health ? ` wm-${s.health}` : ''}${s.kind === 'datacenter' ? ' wm-dc' : ''}${s.id === at ? ' wm-here' : ''}`; el.dataset.pin = s.id;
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
      if (!at && !gone && !(first && asking) && (first || turned || (moved && !frameAt))) {
        const jump = first || !host.classList.contains('wm-ready');
        first = false;
        toAll(jump);
        if (jump) map.once('idle', () => host.classList.add('wm-ready'));
      }
      paintOwn();
      if (atWide()) nameGlobe();
    },
    ...hands,
    core(spec, pick, { still = false } = {}) {
      const key = spec ? JSON.stringify(spec) : '';
      if (key === coreKey) return;
      const had = document.activeElement?.closest?.('.wm-core')?.dataset;
      hideCore(spec);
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
        const tilted = !going && Math.abs(map.getPitch() - siteAngle().pitch) > 8;
        if (tilted) {
          const mine = key;
          const later = () => { if (coreKey === mine) refit(f.offset || [0, 0]); };
          if (map.isMoving()) map.once('moveend', later); else requestAnimationFrame(later);
        }
      }
      map.getSource('reach')?.setData({ type: 'FeatureCollection', features: (spec.reach || []).map((r) => (
        { type: 'Feature', properties: { names: (r.names || []).join(', ') }, geometry: { type: 'Polygon', coordinates: [reachRing(r.at, r.m)] } })) });
      noded = new Set([...spec.items.filter((n) => n.kind === 'building').map((n) => n.id), ...(spec.quiet || [])]);
      hubbed = spec.hub || null; shade();
      coreMarks = [
        ...spec.items.map((n) => {
          if (n.kind === 'building') {
            const el = document.createElement('div');
            el.className = `wm-core wm-core-building${n.open ? ' wm-core-open' : ''}${STATES.has(n.state) ? ` wm-is-${n.state}` : ''}`;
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
          return new m.Marker({ element: el, anchor: 'top', offset: [0, -9] }).setLngLat(n.round?.at || n.at).addTo(map);
        }),
        ...spec.wan.map((w) => {
          const el = document.createElement('span');
          el.className = `wm-wan wm-wan-${w.kind || 'way'}`; el.textContent = w.label;
          el.style.visibility = 'hidden';
          return new m.Marker({ element: el, anchor: 'center' }).setLngLat(w.at).addTo(map);
        }),
      ];
      tree.show(spec, coreMarks);
      refocus(coreMarks, had);
      const mine = coreKey, settle = () => { if (coreKey === mine) standWans(map, coreMarks); };
      const rest = () => setTimeout(settle, tree.left());
      if (map.isMoving()) map.once('moveend', rest); else rest();
    },
    links(net, globe, look) {
      wires(net, globe, look);
      posts(net.hosts);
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
