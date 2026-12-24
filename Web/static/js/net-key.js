
import { esc } from './config.js';

const HEX = /^#[0-9a-f]{3,8}$/i;
const told = new Map();

export function showNetKey(ground, key) {
  const html = (key || []).map((k) => `<span class="nk-one"><i class="nk-line${k.way ? ' nk-way' : ''}"` +
    `${HEX.test(k.hue) ? ` style="--nk:${k.hue}"` : ''} aria-hidden="true"></i>${esc(k.name)}</span>`).join('');
  if ((told.get(ground)?.html || '') === html) return;
  let el = told.get(ground)?.el;
  if (!el) {
    el = document.createElement('div');
    el.className = `net-key nk-${ground}`;
    el.setAttribute('role', 'note');
    el.setAttribute('aria-label', 'The networks drawn between sites');
    document.body.append(el);
  }
  el.hidden = !html;
  el.innerHTML = html;
  told.set(ground, { el, html });
}
