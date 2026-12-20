
import { A, $, esc } from './config.js';
import { premiseIndex, standsAt } from './premises-model.js';
import { globeNames, groundSeen, siteLinks, worldSites } from './worldmap-model.js';
import { openOnWorld, openPremise, premiseScope } from './premises.js';
import { siteWhat } from './worldmap.js';
import { heardOf } from './unheard.js';
import { marksGeo, pictureHomeX, pictureMarks } from './picture-sites-model.js';
import { picture } from './picture-state.js';

export { pictureMarks };

const layer = $('picture-sites');
let drawn = [];
let wrote = '';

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

function paint() {
  if (!layer) return;
  const geo = shownGeo();
  if (!geo) {
    if (layer.childElementCount) layer.replaceChildren();
    drawn = [];
    wrote = '';
    return;
  }
  const { sites, marks, lines } = worked(geo);
  const links = lines.map(([a, b]) =>
    `<line x1="${a.x.toFixed(3)}" y1="${a.y.toFixed(3)}" x2="${b.x.toFixed(3)}" y2="${b.y.toFixed(3)}"/>`).join('');
  const html =
    (links ? `<svg class="wm-links ps-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${links}</svg>` : '') +
    marks.map((m) => `<div class="ps-at" style="left:${m.x.toFixed(3)}%;top:${m.y.toFixed(3)}%">` +
      `<button type="button" class="wm-site ps-site${m.worst ? ` wm-${m.worst}` : ''}${m.kind === 'datacenter' ? ' wm-dc' : ''}"` +
      ` data-site="${esc(m.id)}" title="${esc(sites.find((s) => s.id === m.id)?.address || m.name)}"` +
      ` aria-label="${esc(`${m.name}: ${m.what}. Press to go to it on the 3D map.`)}">` +
      '<span class="wm-mark" aria-hidden="true"></span>' +
      `<span class="wm-text"><span class="wm-name">${esc(m.name)}</span><span class="wm-n">${esc(m.what)}</span></span>` +
      '</button></div>').join('');
  if (html !== wrote || !drawn.length) layer.innerHTML = wrote = html;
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
    const name = el?.querySelector('.wm-name');
    return { ...m, el, w: name?.offsetWidth || 0, h: name?.offsetHeight || 0, weight: weight.get(m.id) || 0 };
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
    id: m.id, name: m.name, w: m.w, h: m.h, weight: m.weight,
    x: A.cam.x + (m.x / 100) * A.MAPW * A.cam.k, y: A.cam.y + (m.y / 100) * A.MAPH * A.cam.k,
  }));
  const els = new Map(drawn.map((m) => [m.id, m.el]));
  for (const n of globeNames(points, innerWidth, { right, left })) {
    const el = els.get(n.id);
    el?.classList.toggle('wm-name-left', n.side === 'left');
    el?.classList.toggle('wm-name-off', !n.shown);
  }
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

for (const ev of ['atlas:data', 'atlas:premise', 'atlas:view', 'atlas:world', 'atlas:ground-seen', 'atlas:picture']) {
  addEventListener(ev, paint);
}
addEventListener('atlas:picture', () => {
  if (A.inRegion?.()) { moved = true; return; }
  if (!moved && picture.geo && A.MAPW && atTop()) A.home?.(false);
});
addEventListener('resize', () => { if (drawn.length) { measureEdges(); placeNames(); } });
let regionWas = false;
new MutationObserver(() => {
  const now = document.body.classList.contains('region-open');
  if (now !== regionWas) { regionWas = now; paint(); }
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });
setInterval(() => { if (!document.hidden && drawn.length) paint(); }, 15000);

layer?.addEventListener('click', (e) => {
  const b = e.target.closest('.ps-site');
  if (!b) return;
  e.stopPropagation();
  const cl = document.body.classList;
  if (cl.contains('depths')) A.descend?.();
  else if (cl.contains('in-sky')) A.home?.(true);
  const id = b.dataset.site;
  const go = () => { if (!openOnWorld(id)) openPremise(id, { exact: true }); };
  if (A.inRegion?.()) Promise.resolve(A.leaveToMap?.()).then(go, go);
  else go();
});

if (A.DATA) paint();
