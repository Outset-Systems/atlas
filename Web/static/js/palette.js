
import { A, CFG, $, esc, host, zoneById, FALLBACK_HUE } from './config.js';
import { rankWithin } from './palette-model.js';
import { focusDialog, restoreFocus } from './scene.js';
import { openPremise, sitesAtTop } from './premises.js';
import { siteOf } from './premises-tree.js';
import { levelFor } from './scene-places.js';

let root, input, listEl;
let items = [];
let shown = [];
let active = 0;

function buildIndex() {
  items = [];
  const level = levelFor('palette');
  const tops = sitesAtTop();
  for (const s of tops) {
    items.push({
      kind: 'site', label: s.name, sub: 'site', hue: FALLBACK_HUE,
      hay: `${s.name} site`.toLowerCase(),
      run: () => { close(); openPremise(s.id); },
    });
  }
  const many = tops.length > 0 || level.on;

  for (const n of A.DATA.nodes) {
    const zone = zoneById(n.zone);
    const hue = zone ? zone.hue : FALLBACK_HUE;
    const away = !level.holds(n.id);
    const site = many && (away || !level.on) ? siteOf(n.id) : null;
    const at = site ? `${site.name} · ` : '';
    items.push({
      kind: 'place',
      away,
      label: n.name,
      sub: `${at}${zone ? zone.name : ''}${n.ip && n.ip !== '—' ? ' · ' + n.ip : ''}`.trim(),
      hue,
      hay: `${n.name} ${n.role || ''} ${n.ip || ''} ${zone ? zone.name : ''}`.toLowerCase(),
      run: () => { close(); A.focusNode(n.id); },
    });
    for (const l of n.links || []) {
      if (!l?.url) continue;
      items.push({
        kind: 'service',
        away,
        label: l.label,
        sub: `${at}${n.name} · ${host(l.url)}`,
        hue: l.hue || hue,
        hay: `${l.label} ${n.name} ${l.url}`.toLowerCase(),
        run: () => {
          close();
          A.openHere(l.url, l.label, { sub: `a service of ${n.name}`, openIn: l.open_in });
        },
      });
    }
  }
}

function render() {
  const q = input.value.trim().toLowerCase();
  shown = rankWithin(items, q, CFG.PALETTE_MAX);

  listEl.innerHTML = shown.length
    ? shown.map((it, i) => (
        `<button class="pal-row" data-i="${i}" id="pal-option-${i}" role="option" tabindex="-1">` +
        `<span class="pal-dot" style="background:${esc(it.hue)}"></span>` +
        `<span class="pal-kind">${it.kind === 'site' ? '▣' : it.kind === 'place' ? '◆' : '›'}</span>` +
        `<span class="pal-label">${esc(it.label)}</span>` +
        `<span class="pal-sub">${esc(it.sub)}</span></button>`
      )).join('')
    : `<div class="pal-empty">No host or service by that name.</div>`;

  setActive(0);
  for (const row of listEl.children) {
    if (row.dataset.i === undefined) continue;
    row.addEventListener?.('mousemove', () => setActive(Number(row.dataset.i)));
    row.addEventListener?.('click', () => shown[Number(row.dataset.i)]?.run());
  }
}

function setActive(i) {
  if (!shown.length) {
    input.removeAttribute('aria-activedescendant');
    return;
  }
  active = (i + shown.length) % shown.length;
  for (const row of listEl.children) {
    const selected = Number(row.dataset.i) === active;
    row.classList.toggle('active', selected);
    row.setAttribute('aria-selected', String(selected));
    if (selected) input.setAttribute('aria-activedescendant', row.id);
  }
  listEl.children[active]?.scrollIntoView({ block: 'nearest' });
}

function open() {
  if (!root) return;
  buildIndex();
  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  input.value = '';
  input.setAttribute('aria-expanded', 'true');
  render();
  focusDialog(root, () => input.focus());
}

function close() {
  if (!root) return;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  restoreFocus(root);
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
}
A.openPalette = open;
A.closePalette = close;

let paletteWired = false;
A.buildPalette = function buildPalette() {
  root = $('palette');
  input = $('pal-input');
  listEl = $('pal-list');
  if (!root) return;
  if (paletteWired) return;
  paletteWired = true;

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActive(active + 1); break;
      case 'ArrowUp': e.preventDefault(); setActive(active - 1); break;
      case 'Enter': e.preventDefault(); shown[active]?.run(); break;
      case 'Escape': e.preventDefault(); close(); break;
    }
  });
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
};
