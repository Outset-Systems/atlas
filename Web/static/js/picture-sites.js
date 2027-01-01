
import { A, $, esc } from './config.js';
import { premiseIndex, standsAt } from './premises-model.js';
import { groundSeen, siteLinks, worldSites } from './worldmap-model.js';
import { netBundles, pictureLines, wiresOf } from './site-nets-model.js';
import { NET_FOCUS, netFocus, showNetKey } from './net-key.js';
import { openOnWorld, openPremise, premiseScope } from './premises.js';
import { siteWhat } from './worldmap.js';
import { siteFloor, toFloor } from './blueprint.js';
import { heardOf } from './unheard.js';
import { TAGS_CHANGED, dressLabel, labelSize, placeLabels, tagHTML, tagSentence } from './upstream-tags.js';
import { marksGeo, pictureHomeX, pictureMarks } from './picture-sites-model.js';
import { picture } from './picture-state.js';

export { pictureMarks };

const layer = $('picture-sites');
let drawn = [];
let wrote = '', wroteLinks = '';

function atTop() {
  return Boolean(A.DATA) && !A.PHONE && A.VIEW === 'map' && groundSeen(A.DATA) === 'picture' &&
    !premiseScope() && !A.inRegion?.();
}

function shownGeo() {
  if (!A.DATA || A.PHONE || A.VIEW !== 'map' || groundSeen(A.DATA) !== 'picture') return null;
  return marksGeo({ geo: picture.geo, region: picture.region, regionOpen: Boolean(A.inRegion?.()), premise: premiseScope() });
}

function worked(geo) {
  const ix = premiseIndex(A.DATA);
  const where = standsAt(A.DATA, ix);
  const sites = worldSites(ix, where, A.DATA.nodes, heardOf).map((s) => ({ ...s, what: siteWhat(s).join(' · ') }));
  return { sites, ...pictureMarks(geo, sites, siteLinks(ix, where, A.DATA.routes, sites)) };
}

const STEP = 4, BOW = 0.12;
let looked = '';
function netLines(geo) {
  const ix = premiseIndex(A.DATA), where = standsAt(A.DATA, ix);
  const net = netBundles(ix, where, A.DATA, worldSites(ix, where, A.DATA.nodes, heardOf), heardOf);
  if (!net.bundles.length) return null;
  if (!A.inRegion?.()) for (const h of net.hosts) {
    const n = A.DATA.nodes.find((x) => x?.id === h.id);
    if (Number.isFinite(n?.x) && Number.isFinite(n?.y)) net.ends.set(h.id, { lat: geo.north - (n.y / 100) * (geo.north - geo.south), lon: geo.west + (n.x / 100) * (geo.east - geo.west) });
  }
  const host = new Set(net.hosts.map((h) => h.id));
  const svg = pictureLines(geo, net.ends, net.bundles).filter(({ bundle }) => !(host.has(bundle.a) && host.has(bundle.b))).map(({ bundle, at: [p, q] }) => {
    const w = A.MAPW / 100, h = A.MAPH / 100, dx = (q.x - p.x) * w, dy = (q.y - p.y) * h, len = Math.hypot(dx, dy) || 1;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - (len * BOW * (Math.abs(dx) / len)) / h };
    const d = `d="M${p.x.toFixed(3)} ${p.y.toFixed(3)}Q${mid.x.toFixed(3)} ${mid.y.toFixed(3)} ${q.x.toFixed(3)} ${q.y.toFixed(3)}"`;
    const mine = Boolean(looked) && (bundle.a === looked || bundle.b === looked);
    const { n, wires } = wiresOf(bundle, { zone: looked ? '' : netFocus(), fan: mine, faint: Boolean(looked) && !mine });
    return `<path class="ps-bed${wires[0].faint ? ' ps-faint' : ''}" style="--bed:${n * STEP + 2}" ${d}/>` + wires.map((s) => {
      const off = s.off || 0;
      return `<path class="ps-wire ps-${s.part}${s.tone ? ` ps-tone-${s.tone}` : ''}${s.faint ? ' ps-faint' : ''}" ` +
        `style="--ox:${((-dy / len) * off * STEP / w).toFixed(4)};--oy:${((dx / len) * off * STEP / h).toFixed(4)};` +
        `${/^#[0-9a-f]{3,8}$/i.test(s.hue || '') ? `--net:${s.hue}` : ''}" ${d}/>`;
    }).join('');
  }).join('');
  return { svg, key: net.key };
}

function paint() {
  if (!layer) return;
  const geo = shownGeo();
  const net = geo && A.netOn?.() ? netLines(geo) : null;
  showNetKey('picture', net?.key);
  if (!geo) {
    looked = '';
    if (layer.childElementCount) layer.replaceChildren();
    drawn = [];
    wrote = wroteLinks = '';
    return;
  }
  const { sites, marks, lines } = worked(geo);
  const links = net ? net.svg : lines.map(([a, b]) =>
    `<line x1="${a.x.toFixed(3)}" y1="${a.y.toFixed(3)}" x2="${b.x.toFixed(3)}" y2="${b.y.toFixed(3)}"/>`).join('');
  const html =
    marks.map((m) => `<div class="ps-at" style="left:${m.x.toFixed(3)}%;top:${m.y.toFixed(3)}%">` +
      `<button type="button" class="wm-site ps-site${m.health ? ` wm-${m.health}` : ''}${m.kind === 'datacenter' ? ' wm-dc' : ''}"` +
      ` data-site="${esc(m.id)}" title="${esc(sites.find((s) => s.id === m.id)?.address || m.name)}"` +
      ` aria-label="${esc(`${m.name}: ${m.what}.${tagSentence(m.id, A.signalsFeed)} Press ${siteFloor(m.id) ? 'for its floor plan' : 'to go to it on the 3D map'}.`)}">` +
      '<span class="wm-mark" aria-hidden="true"></span>' +
      `<span class="wm-text"><span class="wm-name">${esc(m.name)}</span><span class="wm-n">${esc(m.what)}</span>${tagHTML(m.id, A.signalsFeed)}</span>` +
      '</button></div>').join('');
  const svg = layer.querySelector('.ps-links');
  if (html !== wrote || !drawn.length || Boolean(links) !== Boolean(svg)) {
    layer.innerHTML = (links ? `<svg class="wm-links ps-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${links}</svg>` : '') + html;
    wrote = html; wroteLinks = links;
  } else if (links !== wroteLinks) svg.innerHTML = wroteLinks = links;
  zoomed();
  measureEdges();
  const weight = new Map(sites.map((s) => [s.id, s.count || 0]));
  if (drawn.length && drawn[0].el?.isConnected) {
    for (const m of drawn) m.weight = weight.get(m.id) || 0;
    placeNames();
    return;
  }
  drawn = marks.map((m) => {
    const el = layer.querySelector(`[data-site="${CSS.escape(m.id)}"]`);
    return { ...m, el, ...labelSize(el), weight: weight.get(m.id) || 0 };
  });
  placeNames();
}

function zoomed() {
  if (layer?.childElementCount) layer.style.setProperty('--psk', A.cam?.k || 1);
}

let edges = { left: 0, right: 0 };
function measureEdges() {
  const rail = $('scenes-list');
  const column = document.querySelector('.zoom-stack');
  edges = {
    left: (rail?.offsetWidth ? rail.getBoundingClientRect().right : 0) + 8,
    right: (column?.offsetWidth ? column.getBoundingClientRect().left : innerWidth) - 8,
  };
}

function placeNames() {
  if (!drawn.length || !A.cam || !A.MAPW) return;
  const { left, right } = edges;
  const points = drawn.map((m) => ({
    id: m.id, name: m.name, w: m.w, h: m.h, tagged: m.tagged, weight: m.weight,
    x: A.cam.x + (m.x / 100) * A.MAPW * A.cam.k, y: A.cam.y + (m.y / 100) * A.MAPH * A.cam.k,
  }));
  const els = new Map(drawn.map((m) => [m.id, m.el]));
  for (const n of placeLabels(points, innerWidth, { right, left })) dressLabel(els.get(n.id), n);
}

picture.homeFocusX = (mid) => {
  const geo = picture.geo;
  if (!geo || !A.DATA || !A.MAPW || A.inRegion?.()) return mid;
  const { sites, marks } = worked(geo);
  const hosts = new Map(sites.map((s) => [s.id, s.count || 0]));
  measureEdges();
  const pad = Math.max(edges.left, innerWidth - edges.right, 0);
  return pictureHomeX(geo, marks.map((m) => ({ ...m, weight: hosts.get(m.id) || 0 })),
    { vw: innerWidth, vh: innerHeight, mapW: A.MAPW, mapH: A.MAPH, pad }, mid);
};
let moved = false;
for (const ev of ['pointerdown', 'wheel', 'keydown']) {
  addEventListener(ev, () => { moved = true; }, { capture: true, once: true, passive: true });
}

const prevMove = A.onCameraMove;
A.onCameraMove = (userMove) => {
  prevMove?.(userMove);
  if (!drawn.length) return;
  zoomed();
  placeNames();
};

for (const ev of ['atlas:data', 'atlas:premise', 'atlas:view', 'atlas:world', 'atlas:ground-seen', 'atlas:picture', NET_FOCUS, TAGS_CHANGED]) {
  addEventListener(ev, paint);
}
addEventListener('atlas:picture', () => {
  if (A.inRegion?.()) { moved = true; return; }
  if (!moved && picture.geo && A.MAPW && atTop()) A.home?.(false);
});
addEventListener('resize', () => { if (drawn.length) { measureEdges(); placeNames(); } });
let bodyWas = '';
new MutationObserver(() => {
  const now = ['region-open', 'net-on'].filter((c) => document.body.classList.contains(c)).join(' ');
  if (now !== bodyWas) { bodyWas = now; paint(); }
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });
setInterval(() => { if (!document.hidden && drawn.length) paint(); }, 15000);

function lookAt(id) {
  if (id === looked) return;
  looked = id;
  const geo = shownGeo(), svg = layer.querySelector('.ps-links');
  if (!geo || !svg || !A.netOn?.()) return;
  svg.innerHTML = wroteLinks = netLines(geo)?.svg || '';
}
for (const [ev, on] of [['pointerover', true], ['focusin', true], ['pointerout', false], ['focusout', false]]) {
  layer?.addEventListener(ev, (e) => {
    const id = e.target.closest?.('.ps-site')?.dataset.site;
    if (id) lookAt(on ? id : '');
  });
}

layer?.addEventListener('click', (e) => {
  const b = e.target.closest('.ps-site');
  if (!b) return;
  e.stopPropagation();
  const cl = document.body.classList;
  if (cl.contains('depths')) A.descend?.();
  else if (cl.contains('in-sky')) A.home?.(true);
  const id = b.dataset.site, floor = siteFloor(id);
  const go = () => { if (floor) toFloor(floor); else if (!openOnWorld(id)) openPremise(id, { exact: true }); };
  if (A.inRegion?.()) Promise.resolve(A.leaveToMap?.()).then(go, go);
  else go();
});

if (A.DATA) paint();
