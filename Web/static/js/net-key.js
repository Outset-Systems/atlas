
import { esc } from './config.js';

const HEX = /^#[0-9a-f]{3,8}$/i;
const told = new Map();
export const NET_FOCUS = 'atlas:net-focus';
let focus = '';
export const netFocus = () => focus;

function press(e) {
  const b = e.target.closest('[data-net]');
  if (!b) return;
  focus = focus === b.dataset.net ? '' : b.dataset.net;
  dress();
  dispatchEvent(new CustomEvent(NET_FOCUS));
}
function dress() {
  for (const { el } of told.values()) {
    el.classList.toggle('nk-following', Boolean(focus));
    for (const b of el.querySelectorAll('[data-net]')) b.setAttribute('aria-pressed', String(b.dataset.net === focus));
  }
}

export function showNetKey(ground, key) {
  const kinds = key?.kinds || [], nets = key?.nets || [];
  if (key && focus && !nets.some((n) => n.id === focus)) focus = '';
  const html = (kinds.length ? `<span class="nk-set">${kinds.map((k) =>
    `<span class="nk-one"><i class="nk-line nk-tone-${k.tone}${k.way ? ' nk-way' : ''}" aria-hidden="true"></i>${esc(k.name)}</span>`).join('')}</span>` : '') +
    (nets.length ? `<span class="nk-set nk-nets">${nets.map((n) =>
      `<button type="button" class="nk-net" data-net="${esc(n.id)}" aria-pressed="${n.id === focus}" title="Follow ${esc(n.name)} across the map"` +
      `${HEX.test(n.hue) ? ` style="--nk:${n.hue}"` : ''}><i class="nk-dot" aria-hidden="true"></i>${esc(n.name)}</button>`).join('')}</span>` : '');
  if ((told.get(ground)?.html || '') === html) return;
  let el = told.get(ground)?.el;
  if (!el) {
    el = document.createElement('div');
    el.className = `net-key nk-${ground}`;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'The links drawn here, and the networks they carry');
    el.addEventListener('click', press);
    document.body.append(el);
  }
  el.hidden = !html;
  el.innerHTML = html;
  told.set(ground, { el, html });
  dress();
}
