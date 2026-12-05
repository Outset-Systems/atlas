
import { A, $, esc } from './config.js';
import { hoverReveal } from './ui.js';
import { askPlace, offerFor, placeName, tallyFor } from './scene-places.js';
import { menuGroups } from './locations-model.js';

function bandMenu(scene, menuId) {
  const button = document.querySelector(`.scene[data-scene="${scene}"]`);
  const menu = $(menuId);
  if (!button || !menu) return;
  const items = () => [...menu.querySelectorAll('[role="menuitem"], .band-fold')].filter((b) => !b.hidden);
  const folded = new Set();
  let foldedFor = null;
  const shown = () => menu.classList.contains('peek');
  let hush = false;

  function fill() {
    const at = button.dataset.place || '';
    const offer = A.DATA ? offerFor(scene, at) : [];
    if (offer.length < 2) { menu.innerHTML = ''; return; }
    const groups = menuGroups(offer);
    const sites = groups.filter((g) => g.site);
    if (foldedFor !== A.DATA) {
      foldedFor = A.DATA;
      folded.clear();
      if (sites.length > 1 && offer.length > 12) {
        for (const g of sites) if (!g.items.some((x) => x.loc.key === at)) folded.add(g.site);
      }
    }
    const row = ({ loc, via }, site) => {
      const t = tallyFor(scene, loc);
      const tally = `${t.n} ${t.word}` + (t.down ? ` · ${t.down} down` : '');
      return `<button type="button" role="menuitem" data-place="${esc(loc.key)}"${site ? ` data-premise data-under="${esc(site)}"` : ''}`
        + `${loc.key === at ? ' aria-current="true"' : ''}${site && folded.has(site) ? ' hidden' : ''}>`
        + `<span class="band-row-name">${esc(placeName(loc))}${via ? `<span class="band-row-via">${esc(via)}</span>` : ''}</span>`
        + `<span class="band-row-tally${t.down ? ' is-down' : ''}">${esc(tally)}</span></button>`;
    };
    menu.innerHTML = groups.map((g) => {
      if (!g.site) return g.items.map((x) => row(x, '')).join('');
      const head = sites.length > 1
        ? `<button type="button" class="band-menu-head band-fold" data-fold-site="${esc(g.site)}" aria-expanded="${!folded.has(g.site)}">`
          + `<span class="band-fold-mark" aria-hidden="true">›</span>${esc(g.site)}<span class="band-row-tally">${g.items.length}</span></button>`
        : `<div class="band-menu-head" aria-hidden="true">${esc(g.site)}</div>`;
      return head + g.items.map((x) => row(x, g.site)).join('');
    }).join('');
  }
  function fold(site) {
    if (folded.has(site)) folded.delete(site); else folded.add(site);
    for (const b of menu.querySelectorAll('[data-under]')) if (b.dataset.under === site) b.hidden = folded.has(site);
    menu.querySelector(`[data-fold-site="${CSS.escape(site)}"]`)?.setAttribute('aria-expanded', String(!folded.has(site)));
  }
  function paint() {
    button.setAttribute('aria-expanded', String(shown()));
    if (!shown()) return;
    const r = button.getBoundingClientRect();
    const room = Math.max(8, innerWidth - menu.offsetWidth - 8);
    menu.style.setProperty('--view-menu-x', `${Math.min(room, Math.max(8, Math.round(r.left)))}px`);
    const floor = Math.max(8, innerHeight - menu.offsetHeight - 8);
    menu.style.setProperty('--view-menu-y', `${Math.min(floor, Math.max(8, Math.round(r.top)))}px`);
    menu.dataset.railName = button.querySelector('.scene-name')?.textContent.trim() || '';
  }
  button.addEventListener('pointerenter', fill);
  button.addEventListener('focusin', fill);
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-controls', menuId);

  const reveal = hoverReveal(button, menu, {
    onChange: paint,
    refuse: (how) => A.PHONE || !menu.childElementCount || (how === 'focus' && hush),
  });
  const handBack = () => { hush = true; reveal.close(); button.focus(); };
  for (const el of [button, menu]) {
    el.addEventListener('focusout', (e) => {
      if (!button.contains(e.relatedTarget) && !menu.contains(e.relatedTarget)) hush = false;
    });
  }

  button.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' || !shown()) return;
    e.preventDefault(); e.stopPropagation();
    items()[0]?.focus();
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') return;
    e.stopPropagation();
    const list = items();
    const i = list.indexOf(document.activeElement);
    const go = (n) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? list.length - 1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); handBack(); }
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && document.activeElement?.dataset.foldSite) {
      const site = document.activeElement.dataset.foldSite;
      if (folded.has(site) === (e.key === 'ArrowRight')) { e.preventDefault(); fold(site); }
    }
  });
  menu.addEventListener('click', (e) => {
    const head = e.target.closest('[data-fold-site]');
    if (head) { e.stopPropagation(); fold(head.dataset.foldSite); return; }
    const item = e.target.closest('[data-place]');
    if (!item) return;
    e.stopPropagation();
    const keyboard = e.detail === 0;
    askPlace(scene, item.dataset.place);
    if (!button.classList.contains('active')) button.click();
    if (keyboard) handBack();
    else {
      reveal.close();
      if (menu.contains(document.activeElement)) document.activeElement.blur();
    }
  });
}

bandMenu('rack', 'hardware-menu');
bandMenu('tribute', 'resources-menu');
bandMenu('path', 'topology-menu');
