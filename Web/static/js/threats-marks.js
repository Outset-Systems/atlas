
import { $, getJSON, canAdminWrite, CFG, visibleInterval } from './config.js';

const API = () => (!canAdminWrite() && CFG.DEMO_THREATS ? 'api/v2/threats/marks' : 'api/v2/admin/threats/marks');
const EVERY_MS = 10 * 60 * 1000;

let nodes = new Set();
let count = 0;
let told = '';

export const kevNodes = () => nodes;

function paintPicture() {
  const markers = $('markers');
  if (!markers) return;
  for (const mk of markers.children) mk.classList.toggle('mk-kev', nodes.has(mk.dataset.id));
}

function paintButton() {
  const b = document.querySelector('.scene[data-scene="threats"]');
  if (!b) return;
  if (!b.dataset.rest && b.title) b.dataset.rest = b.title;
  if (count) {
    b.dataset.mark = String(count);
    b.title = `${count} ${count === 1 ? 'machine has' : 'machines have'} a known-exploited flaw open`;
  } else {
    delete b.dataset.mark;
    if (b.dataset.rest) b.title = b.dataset.rest; else b.removeAttribute('title');
  }
}

export function takeKev(answer) {
  nodes = new Set(answer?.nodes || []);
  count = Number(answer?.kev) || 0;
  paintPicture();
  paintButton();
  const key = [...nodes].sort().join(',');
  if (key !== told) { told = key; dispatchEvent(new CustomEvent('atlas:kev')); }
}

async function read() {
  try { takeKev(await getJSON(API())); } catch {   }
}

export function watchKev() {
  if (!(canAdminWrite() || CFG.DEMO_THREATS)) return;
  visibleInterval(read, EVERY_MS, true);
  addEventListener('atlas:feed', paintPicture);
}
