
import { A, HEALTH_DOT, esc, themeText } from './config.js';
import { OVERVIEW_TEXT, fill } from './overview-model.js';
import { siteTags } from './overview-upstreams-model.js';
import { globeNames } from './worldmap-model.js';

export const TAGS_CHANGED = 'atlas:upstream-tags';

const t = (key, vars = {}) => fill(themeText(key, OVERVIEW_TEXT[key] || ''), vars);

let read = { feed: null, tags: {} };
function tagsOf(feed) {
  if (read.feed !== feed) read = { feed, tags: siteTags(feed?.upstreams, t) };
  return read.tags;
}
const tagOf = (siteId, feed) => (Object.hasOwn(tagsOf(feed), siteId) ? tagsOf(feed)[siteId] : null);

export function tagHTML(siteId, feed) {
  const tag = tagOf(siteId, feed);
  if (!tag) return '';
  return `<span class="wm-up"><span class="svc-health ${HEALTH_DOT[tag.state] || ''}"></span>${esc(`${tag.name} · ${tag.word}`)}` +
    `${tag.more ? `<span class="wm-up-more"> +${tag.more}</span>` : ''}</span>`;
}

export const tagSay = (siteId, feed) => tagOf(siteId, feed)?.say || '';

export function tagSentence(siteId, feed) {
  const say = tagSay(siteId, feed);
  return say ? ` ${say}.` : '';
}

const LINE_GAP = 2;
export function labelSize(el) {
  const name = el?.querySelector('.wm-name'), tag = el?.querySelector('.wm-up');
  const w = name?.offsetWidth || 0, h = name?.offsetHeight || 0, under = tag?.offsetHeight || 0;
  return { w, h, tagged: under ? { w: Math.max(w, tag.offsetWidth || 0), h: h + LINE_GAP + under } : null };
}

const NAME_GAP = 23, RING = 11;
const boxAt = (p, side, { w, h }) => ({ t: p.y - h / 2, b: p.y + h / 2,
  ...(side === 'left' ? { l: p.x - NAME_GAP - w, r: p.x - NAME_GAP } : { l: p.x + NAME_GAP, r: p.x + NAME_GAP + w }) });
const hits = (a, q) => a.l < q.r && q.l < a.r && a.t < q.b && q.t < a.b;

export function placeLabels(points, vw, { right = vw, left = 0 } = {}) {
  const names = globeNames(points, vw, { right, left }).map((n) => ({ ...n, tag: false }));
  const at = new Map((points || []).map((p) => [p?.id, p]));
  const spot = (n) => at.get(n.id);
  const tags = names.filter((n) => n.shown && spot(n).tagged);
  if (!tags.length) return names;
  const rings = names.map((n) => {
    const { x, y } = spot(n);
    return { id: n.id, l: x - RING, r: x + RING, t: y - RING, b: y + RING };
  });
  const boxes = new Map(names.filter((n) => n.shown).map((n) => [n.id, boxAt(spot(n), n.side, spot(n))]));
  const past = (box) => Math.max(0, box.r - right, left - box.l);
  const clear = (id, box) => !rings.some((q) => q.id !== id && hits(box, q)) &&
    ![...boxes].some(([other, q]) => other !== id && hits(box, q));
  tags.sort((a, b) => (spot(b).weight || 0) - (spot(a).weight || 0) ||
    String(spot(a).name ?? a.id).localeCompare(String(spot(b).name ?? b.id)));
  for (const n of tags) {
    const p = spot(n), room = past(boxes.get(n.id));
    for (const side of [n.side, n.side === 'left' ? 'right' : 'left']) {
      const box = boxAt(p, side, p.tagged);
      if (past(box) > room || !clear(n.id, box)) continue;
      boxes.set(n.id, box);
      n.side = side; n.tag = true;
      break;
    }
  }
  return names;
}

export function dressLabel(el, n) {
  el?.classList.toggle('wm-name-left', n.side === 'left');
  el?.classList.toggle('wm-name-off', !n.shown);
  el?.classList.toggle('wm-tag-off', !n.tag);
}

export function tagsKey(feed) {
  const tags = Object.entries(tagsOf(feed)).sort(([a], [b]) => (a < b ? -1 : 1));
  return tags.length ? JSON.stringify(tags) : '';
}
let told = '';
addEventListener('atlas:feed', () => {
  const key = tagsKey(A.signalsFeed);
  if (key === told) return;
  told = key;
  const held = document.activeElement, flat = held?.closest?.('.wm-flat');
  dispatchEvent(new CustomEvent(TAGS_CHANGED));
  if (!flat || !held.dataset.site || held.isConnected) return;
  [...flat.querySelectorAll('.wm-site')].find((el) => el.dataset.site === held.dataset.site)?.focus({ preventScroll: true });
});
