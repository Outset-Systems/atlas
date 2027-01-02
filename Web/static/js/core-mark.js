import { esc } from './config.js';

export const STATES = new Set(['healthy', 'degraded', 'down', 'maintenance', 'unheard']);

export function coreMark(n, pick) {
  const svc = n.kind === 'service';
  const el = document.createElement(svc ? 'span' : 'button');
  el.className = `wm-core wm-core-${n.kind}${n.open ? ' wm-core-open' : ''}${STATES.has(n.state) ? ` wm-is-${n.state}` : ''}`;
  Object.assign(el.dataset, { key: n.key, next: n.next || '' }, n.watch ? { watch: n.watch } : {});
  if (n.kev) el.dataset.kev = '1';
  if (n.dev) el.dataset.dev = n.dev;
  if (!svc) {
    el.type = 'button';
    if (!n.press) el.setAttribute('aria-expanded', String(Boolean(n.open)));
    el.setAttribute('aria-label', `${n.name}, ${n.what}. Press ${n.press ? n.press : n.open ? 'to shut its card' : 'for its card and its services'}.`);
    el.addEventListener('click', (e) => { e.stopPropagation(); pick?.(n.kind, n.id); });
  } else el.title = n.what;
  el.innerHTML = `<span class="wm-core-mark" aria-hidden="true">${n.dot || ''}</span>` +
    `<span class="wm-core-text"><span class="wm-core-name">${esc(n.name)}</span><span class="wm-core-what">${esc(n.what)}</span></span>`;
  return el;
}
