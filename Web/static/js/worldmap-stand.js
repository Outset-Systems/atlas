
import { DEEPER, token } from './worldmap-ink.js';
import { hueAt, lineNear, turner } from './link-fade.js';

const DOWN_MS = 900, UP_MS = 1100;
const LIFT = 9;
const FAR = 4000;

export const ringScale = (zoom, laid) => (Number.isFinite(laid) ? Math.min(1, 2 ** (zoom - laid)) : 1);
export const eased = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
export const between = (p, q, e) => ({ x: p.x + (q.x - p.x) * e, y: p.y + (q.y - p.y) * e });
export const turnsOver = (was, next) => Boolean(was && next) && was.site === next.site && was.flat !== next.flat;
export function outward(a, p, q, len = FAR) {
  const d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  return [a, { x: a.x + ((q.x - p.x) / d) * len, y: a.y + ((q.y - p.y) / d) * len }];
}

export function bow(a, b, others) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const met = others.some((p) => {
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len, off = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
    return along > 20 && along < len - 20 && off < 16;
  });
  return met ? 34 + (50 * Math.abs(dy)) / len : 0;
}

const xy = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
const seg = (a, b) => `M${xy(a)}L${xy(b)}`;
function wire(a, b, others) {
  const aside = bow(a, b, others);
  if (!aside) return seg(a, b);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, n = [(b.y - a.y) / len, -(b.x - a.x) / len];
  const way = (Math.abs(n[1]) > 0.3 ? n[1] < 0 : n[0] > 0) ? 2 * aside : -2 * aside;
  return `M${xy(a)}Q${xy({ x: (a.x + b.x) / 2 + n[0] * way, y: (a.y + b.y) / 2 + n[1] * way })} ${xy(b)}`;
}
const circle = (c, r) => `M${xy({ x: c.x - r, y: c.y })}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const inkOf = (h, or) => (/^#[0-9a-f]{3,8}$/i.test(h || '') ? `color-mix(in lab, ${h} ${100 - DEEPER * 100}%, var(--map-ink, ${h}))` : or);
const NEAR = 8;
const TOKENS = { site: '--net-site', core: '--net-core', way: '--net-way' };
const toneInk = (tone) => (tone === 'down' ? 'var(--sem-down)'
  : `color-mix(in lab, var(${TOKENS[tone] || TOKENS.way}) ${100 - DEEPER * 100}%, var(--map-ink, var(${TOKENS[tone] || TOKENS.way})))`);
export const ROOF_EDGE = 0.9;
export function wanStroke(wire) {
  const look = wire.part === 'net' ? `stroke:${inkOf(wire.hue, toneInk('site'))};stroke-width:2.4`
    : wire.part === 'trunk' ? `stroke:${toneInk(wire.tone)};stroke-width:2.2`
      : `stroke:${toneInk(wire.tone)};stroke-width:${wire.tone === 'down' ? 2.6 : 1.8};stroke-dasharray:5 6`;
  return `${look};stroke-opacity:${wire.faint ? 0.2 : 0.9}`;
}

export function standTree(map, still = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'wm-tree-lines');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
  map.getCanvas().after(svg);
  let spec = null, rows = [], marks = [], lines = [], glide = null, frame = 0;
  const seen = (ll) => map.project(ll);
  const ringAt = (round) => {
    const c = seen(round.at), k = ringScale(map.getZoom(), spec.zoom);
    return { x: c.x + round.x * k, y: c.y + round.y * k };
  };
  const came = (n) => glide?.from.get(n.key) || (n.holds && glide?.from.get(`n:${n.holds[0]}`));
  const through = () => (glide ? eased((performance.now() - glide.t0) / glide.ms) : 1);
  function spot(n, e) {
    const to = n.round ? ringAt(n.round) : seen(n.at), from = e < 1 && came(n);
    return from ? between(seen(from), to, e) : to;
  }
  function place() {
    if (!spec) return;
    const e = through(), at = new Map();
    for (const [n, mk] of rows) {
      const p = spot(n, e), c = seen(mk.getLngLat());
      at.set(n.key, p);
      if (n.round || e < 1 || mk.glided) mk.setOffset([p.x - c.x, p.y - c.y - LIFT]);
      mk.glided = e < 1;
    }
    for (const l of lines) {
      l.el.setAttribute('d', l.d(at));
      if (l.fade) l.el.style.opacity = l.fade(e);
    }
  }
  function fly() {
    cancelAnimationFrame(frame);
    if (!glide) return;
    if (performance.now() - glide.t0 >= glide.ms) glide = null; else frame = requestAnimationFrame(fly);
    place();
  }
  map.on('move', place);

  const ends = (w, at) => {
    const p = seen(w.line[0]), end = seen(w.line[1]);
    return outward(at.get(w.from) || p, p, seen(w.at), w.far ? FAR : Math.hypot(end.x - p.x, end.y - p.y));
  };
  let ways = [], over = '';
  const turn = turner((ms) => { const w = ways.find((x) => x.key === over); if (w) w.el.style.stroke = inkOf(hueAt(w.own, w.hues, ms)); });
  const point = (key) => {
    if (key !== over) for (const w of ways) w.el.style.stroke = w.stroke;
    over = key;
    turn(ways.some((w) => w.key === key) ? key : '');
  };
  map.on('mousemove', ({ point: { x, y }, originalEvent: { buttons, target } }) => {
    if (buttons || !matchMedia('(hover: hover)').matches) return;
    const named = ways.find((w) => w.name?.contains(target));
    const at = named || target !== map.getCanvas() ? null : new Map(rows.map(([n]) => [n.key, spot(n, through())]));
    point(named?.key || (at ? lineNear(ways.map((w) => ({ link: w.key, at: ends(w.way, at) })), x, y, NEAR) : ''));
  });
  map.on('mouseout', () => point(''));
  function draw() {
    svg.replaceChildren();
    lines = []; ways = [];
    const add = (css, d, fade) => {
      const el = document.createElementNS(svg.namespaceURI, 'path');
      el.style.cssText = `fill:none;stroke-linecap:round;${css}`;
      svg.append(el);
      lines.push({ el, d, fade });
    };
    const ring = (d, fade) => {
      add('stroke:var(--map-halo, #000);stroke-width:5;stroke-opacity:0.3', d, fade);
      add('stroke:var(--map-ink, var(--text));stroke-width:1.2;stroke-opacity:0.55', d, fade);
    };
    for (const h of spec.hoops || []) ring(() => circle(seen(h.at), h.r * ringScale(map.getZoom(), spec.zoom)), (e) => e);
    for (const pts of glide?.hoops || []) ring(() => `M${pts.map((q) => xy(seen(q))).join('L')}Z`, (e) => Math.max(0, 1 - 1.5 * e));
    const pair = (at, a, b) => (at.has(a) && at.has(b) ? seg(at.get(a), at.get(b)) : '');
    const edge = (w, d) => { if (spec.flat) add(`stroke:var(--map-halo, transparent);stroke-width:${w};stroke-opacity:${ROOF_EDGE}`, d, (e) => e); };
    const route = (l) => (at) => {
      if (!at.has(l.a) || !at.has(l.b)) return '';
      const e = through(), all = e < 1 ? [] : [...at];
      return wire(at.get(l.a), at.get(l.b), all.filter(([k]) => k !== l.a && k !== l.b).map(([, p]) => p));
    };
    for (const l of spec.inner || []) if (!l.faint) edge(5, route(l));
    for (const l of spec.inner || []) {
      add(`stroke:${l.down ? 'var(--sem-down)' : inkOf(l.hue, 'var(--map-dim, var(--text-dim))')};stroke-width:${l.down ? 2.6 : 'var(--map-route, 1.8)'};stroke-opacity:${l.faint ? 0.12 : 0.9}${l.down ? ';stroke-dasharray:7 6' : ''}`, route(l), (e) => e);
    }
    if (spec.flat && spec.stems?.length) add('stroke:var(--map-halo, #000);stroke-width:5;stroke-opacity:0.6', (at) => spec.stems.map((s) => pair(at, s.a, s.b)).join(''));
    for (const s of spec.stems || []) add(`stroke:${inkOf(s.hue, 'var(--map-dim, var(--text-dim))')};stroke-width:2.4;stroke-dasharray:0 5.3`, (at) => pair(at, s.a, s.b));
    for (const [i, w] of (spec.wan || []).entries()) {
      const x = w.draw || { part: 'dash', tone: 'way' }, line = (at) => seg(...ends(w, at));
      if (!x.faint) edge(6, line);
      add(wanStroke(x), line, (e) => e);
      const { el } = lines.at(-1);
      if (x.hues) ways.push({ el, way: w, key: `${spec.site} ${i} ${w.label}`, name: marks[rows.length + i]?.getElement(), hues: x.hues, stroke: el.style.stroke, own: token(TOKENS[x.tone] || TOKENS.way, '#a3abb3') });
    }
    point(over);
  }

  return {
    clear(next = null) {
      if (turnsOver(spec, next) && !still) {
        const e = through(), from = new Map(), keys = new Set(next.items.flatMap((n) => [n.key, ...(n.holds || []).slice(0, 1).map((id) => `n:${id}`)]));
        const ground = (p) => map.unproject([p.x, p.y]);
        for (const [n, mk] of rows) {
          const ll = ground(spot(n, e));
          from.set(n.key, ll);
          for (const id of n.holds || []) from.set(`n:${id}`, ll);
          if (keys.has(n.key) || n.holds?.some((id) => keys.has(`n:${id}`))) continue;
          const el = mk.getElement();
          delete el.dataset.key; el.inert = true; el.style.pointerEvents = 'none';
          marks = marks.filter((x) => x !== mk);
          el.animate([{ opacity: 1 }, { opacity: 0 }], 260).onfinish = () => mk.remove();
        }
        const hoops = (spec.hoops || []).map((h) => {
          const c = seen(h.at), r = h.r * ringScale(map.getZoom(), spec.zoom);
          return Array.from({ length: 48 }, (_, i) => ground({ x: c.x + r * Math.sin((i / 24) * Math.PI), y: c.y - r * Math.cos((i / 24) * Math.PI) }));
        });
        glide = { t0: performance.now(), ms: next.flat ? DOWN_MS : UP_MS, from, hoops };
      } else if (!next || next.site !== spec?.site) glide = null;
      cancelAnimationFrame(frame);
      for (const mk of marks) mk.remove();
      marks = []; rows = []; lines = []; ways = []; spec = null;
      if (!next) point('');
      svg.replaceChildren();
    },
    show(next, all) {
      spec = next; marks = all;
      rows = next.items.map((n, i) => [n, all[i]]);
      next.wan.forEach((w, i) => { all[next.items.length + i].wanLine = () => ends(w, new Map(rows.map(([n]) => [n.key, spot(n, through())]))); });
      if (glide) for (const [n, mk] of rows) {
        if (came(n)) continue;
        const a = mk.getElement().animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], glide.ms);
        a.currentTime = performance.now() - glide.t0;
      }
      draw();
      if (glide) fly(); else place();
    },
    left: () => (glide ? Math.max(0, glide.ms - (performance.now() - glide.t0)) : 0),
  };
}
