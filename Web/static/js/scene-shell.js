// One shell for the list scenes: what to show (left), the scene itself (centre), and the
// thing picked (right, with its actions pinned at the bottom). The scenes keep drawing their
// own centre; the shell reads the blocks they draw to offer a filter, and asks each scene to
// describe a row when it is picked. On a phone the filter is a dropdown and the pick a sheet.
import { A, esc, glassAttrs, nodeById, zoneById } from './config.js';
import { whereNow, placeName } from './scene-places.js';

const PHONE_Q = '(max-width: 900px)';
const phone = () => matchMedia(PHONE_Q).matches;

export const STATE_WORD = { healthy: '✓ up', degraded: '! degraded', down: '✕ down', maintenance: '· maintenance', slumbering: '· asleep' };
export const stateOf = (id) => A.signalsFeed?.nodes?.[id]?.state || '';

// Where a machine stands, in words, and the rack it is in (if any).
export function whereOf(id) {
  const w = whereNow();
  const key = w.ofNode.get(id);
  const loc = key ? w.list.find((l) => l.key === key) : null;
  const rackId = w.rackOf.get(id) || null;
  const rack = rackId && loc ? loc.racks.find((r) => r.id === rackId) : null;
  return { loc, rack, said: [loc ? placeName(loc) : '', rack ? rack.name : ''].filter(Boolean).join(' · ') };
}

export function showRack(id) {
  const { loc, rack } = whereOf(id);
  A.closeAllScenes?.();
  A.setSceneActive?.('rack');
  A.openReliquary?.();
  if (loc) dispatchEvent(new CustomEvent('atlas:scene-place', { detail: { scene: 'rack', place: loc.key, rack: rack ? rack.id : null } }));
}

const findOnMap = (id) => { A.closeAllScenes?.(); A.focusNode?.(id); };

// The usual description of a machine on the map; a scene adds its own facts and actions.
export function nodeDetail(id, more = {}) {
  const n = nodeById(id);
  if (!n) return null;
  const zone = zoneById(n.zone);
  const { rack, said } = whereOf(id);
  const facts = [];
  if (n.ip && n.ip !== '—') facts.push(['Address', n.ip]);
  if (zone) facts.push(['Network', `${zone.name}${zone.vlan ? ` · vlan ${zone.vlan}` : ''}`]);
  if (said) facts.push(['Stands', said]);
  if (n.hw) facts.push(['Hardware', n.hw]);
  const services = (n.links || []).filter((l) => l?.url);
  const first = services[0];
  const actions = [];
  if (first) actions.push({ main: true, label: `Open ${first.label} ↗`, href: first.url, glass: glassAttrs(first.label, `a service of ${n.name}`, first.open_in) });
  actions.push({ label: 'Find on the map', run: () => findOnMap(id) });
  if (rack) actions.push({ label: 'In the rack', run: () => showRack(id) });
  return {
    kicker: [zone?.name, said].filter(Boolean).join(' · ').toUpperCase(),
    name: n.name,
    state: stateOf(id),
    role: (n.role || '').split('·')[0].trim(),
    lore: n.lore || '',
    ...more,
    facts: [...(more.factsFirst || []), ...facts, ...(more.facts || [])],
    lists: [...(more.lists || []),
      ...(services.length > 1 ? [{ title: 'More services', items: services.slice(1).map((l) => ({ name: l.label, href: l.url, dot: l.hue })) }] : [])],
    actions: more.actions || actions,
  };
}

function detailHTML(d) {
  const state = d.state
    ? `<span class="rel-state" data-state="${esc(d.state)}">${esc(d.stateWord || STATE_WORD[d.state] || d.state)}</span>` : '';
  const facts = (d.facts || []).filter(([, v]) => v !== '' && v != null);
  const lists = (d.lists || []).filter((l) => l.items?.length).map((l, li) =>
    `<div class="rel-detail-sub">${esc(l.title)}</div><div class="scn-links">` +
    l.items.map((it, i) => {
      const inner = `<span class="scn-link-dot" style="${it.dot ? `background:${esc(it.dot)}` : ''}"></span>` +
        `<span class="scn-link-name">${esc(it.name)}</span>` +
        (it.sub ? `<span class="scn-link-sub">${esc(it.sub)}</span>` : '') + (it.href || it.run ? '<span class="scn-link-go">›</span>' : '');
      if (it.href) return `<a class="scn-link" href="${esc(it.href)}" target="_blank" rel="noopener">${inner}</a>`;
      if (it.run) return `<button type="button" class="scn-link" data-l="${li}:${i}">${inner}</button>`;
      return `<div class="scn-link">${inner}</div>`;
    }).join('') + `</div>`).join('');
  const acts = (d.actions || []).map((a, i) => a.href
    ? `<a class="rel-act${a.main ? ' rel-act-main' : ''}" href="${esc(a.href)}" target="_blank" rel="noopener"${a.glass || ''}>${esc(a.label)}</a>`
    : `<button type="button" class="rel-act${a.main ? ' rel-act-main' : ''}" data-a="${i}">${esc(a.label)}</button>`);
  return `<button type="button" class="scn-sheet-close" aria-label="Close">×</button>` +
    `<div class="rel-detail-scroll">` + (d.top || '') +
    (d.kicker ? `<div class="rel-detail-epi">${esc(d.kicker)}</div>` : '') +
    `<div class="rel-detail-namerow"><h3 class="rel-detail-name">${esc(d.name)}</h3>${state}</div>` +
    (d.role ? `<div class="rel-detail-role">${esc(d.role)}</div>` : '') +
    (d.lore ? `<p class="rel-detail-lore">${esc(d.lore)}</p>` : '') +
    (facts.length ? `<dl class="rel-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '') +
    (d.html || '') + lists + `</div>` +
    (acts.length ? `<div class="rel-actions${acts.length === 1 ? ' one' : ''}">${acts.join('')}</div>` : '');
}

// Turn a scene's panel into the three columns. `rows` is what can be picked; `describe(row)`
// says what it is (or null). `filter()` may give its own list; otherwise the blocks are the list.
export function sceneShell(root, { rows, describe, byKey = null, filter = null, hint = 'Pick a row to see it here.', allLabel = 'All', key = (r) => r.dataset.key || r.dataset.id || '' }) {
  const panel = root?.querySelector('.ldg-panel, .trb-panel, .pth-panel');
  const head = panel?.querySelector('.ldg-head, .trb-head');
  if (!panel || !head || panel.querySelector('.scn-body')) return null;
  const body = document.createElement('div');
  body.className = 'scn-body';
  const nav = document.createElement('nav');
  nav.className = 'scn-filter';
  nav.setAttribute('aria-label', 'Show');
  const center = document.createElement('div');
  center.className = 'scn-center';
  const aside = document.createElement('aside');
  aside.className = 'scn-detail rel-detail';
  aside.setAttribute('aria-label', 'Picked');
  for (const el of [...panel.children]) if (el !== head) center.append(el);
  body.append(nav, center, aside);
  panel.append(body);
  panel.classList.add('scn-panel');

  let chosen = '';
  let picked = '';
  let shown = null;
  let userPicked = false;

  function blocks() {
    return [...center.querySelectorAll('.ldg-block')].filter((b) => b.querySelector(':scope > .ldg-zhead .ldg-zname'));
  }
  const blockName = (b) => b.querySelector(':scope > .ldg-zhead .ldg-zname')?.textContent.trim() || '';
  const said = (t) => (t === t.toUpperCase() && /^(THE |[A-Z]+$)/.test(t) ? t.toLowerCase().replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()) : t);
  const blockCount = (b) => (b.querySelector(':scope > .ldg-zhead .ldg-zcount')?.textContent || '').split('·')[0].trim();

  function drawFilter() {
    const own = filter?.();
    let groups;
    if (own) groups = own;
    else {
      const bs = blocks();
      if (chosen && !bs.some((b) => blockName(b) === chosen)) chosen = '';
      for (const b of bs) b.classList.toggle('scn-hidden', Boolean(chosen) && blockName(b) !== chosen);
      groups = bs.length > 1
        ? [{ items: [{ key: '', name: allLabel, on: !chosen }, ...bs.map((b) => ({ key: blockName(b), name: said(blockName(b)), count: blockCount(b), on: blockName(b) === chosen }))] }]
        : [];
    }
    body.classList.toggle('no-filter', !groups.length);
    const all = groups.flatMap((g) => g.items);
    nav.innerHTML = groups.map((g) =>
      (g.head ? `<div class="rel-tree-site">${esc(g.head)}</div>` : '') +
      g.items.map((it) => `<button type="button" class="rel-tree-item${it.on ? ' is-on' : ''}" aria-pressed="${Boolean(it.on)}" data-f="${all.indexOf(it)}">` +
        `<span class="rel-tree-name"><span>${it.dot ? `<span class="scn-dot" style="color:${esc(it.dot)}">●</span>` : ''}${esc(it.name)}</span>` +
        `${it.sub ? `<span class="rel-tree-sub">${esc(it.sub)}</span>` : ''}</span>` +
        (it.count ? `<span class="rel-tree-count">${esc(it.count)}</span>` : '') + `</button>`).join('')).join('') +
      (all.length ? `<select class="scn-filter-pick" aria-label="Show">${all.map((it, i) =>
        `<option value="${i}"${it.on ? ' selected' : ''}>${esc((it.indent ? '· ' : '') + it.name)}${it.count ? ` (${esc(it.count)})` : ''}</option>`).join('')}</select>` : '');
    const pick = (i) => {
      const it = all[i];
      if (!it) return;
      if (it.pick) { it.pick(); return; }
      chosen = it.key;
      drawFilter();
    };
    nav.onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) pick(+b.dataset.f); };
    nav.querySelector('select')?.addEventListener('change', (e) => pick(+e.target.value));
  }

  function drawDetail() {
    const list = [...center.querySelectorAll(rows)].filter((r) => !r.closest('.scn-hidden'));
    let row = picked ? list.find((r) => key(r) === picked) : null;
    if (!row && !phone() && !userPicked) row = list.find((r) => describe(r));
    for (const r of center.querySelectorAll('.scn-picked')) r.classList.remove('scn-picked');
    const d = row ? describe(row) : (picked && byKey ? byKey(picked) : null);
    shown = d;
    if (!d) {
      picked = '';
      aside.classList.remove('sheet-open');
      aside.innerHTML = `<div class="rel-detail-scroll"><p class="scn-hint">${esc(hint)}</p></div>`;
      return;
    }
    if (row) { picked = key(row); row.classList.add('scn-picked'); }
    aside.innerHTML = detailHTML(d);
    aside.onclick = (e) => {
      if (e.target.closest('.scn-sheet-close')) { aside.classList.remove('sheet-open'); return; }
      const a = e.target.closest('[data-a]');
      if (a) { e.stopPropagation(); shown?.actions?.[+a.dataset.a]?.run?.(); return; }
      const l = e.target.closest('[data-l]');
      if (l) { const [li, i] = l.dataset.l.split(':').map(Number); shown?.lists?.filter((x) => x.items?.length)[li]?.items[i]?.run?.(); }
    };
  }

  center.addEventListener('click', (e) => {
    const row = e.target.closest(rows);
    if (!row || !center.contains(row)) return;
    const inner = e.target.closest('button, a, input, select, textarea, label, [role="button"]');
    if (inner && inner !== row) return;
    if (!describe(row)) return;
    e.stopPropagation();
    e.preventDefault();
    picked = key(row);
    userPicked = true;
    drawDetail();
    if (phone()) aside.classList.add('sheet-open');
  }, true);

  let queued = false;
  const refresh = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; drawFilter(); drawDetail(); });
  };
  const reset = () => { chosen = ''; picked = ''; userPicked = false; aside.classList.remove('sheet-open'); };
  new MutationObserver(refresh).observe(center, { childList: true, subtree: true });
  new MutationObserver(() => { if (root.getAttribute('aria-hidden') === 'true') reset(); })
    .observe(root, { attributes: true, attributeFilter: ['aria-hidden'] });
  refresh();
  return {
    refresh,
    reset() { reset(); refresh(); },
    pick(k) { picked = k; userPicked = true; refresh(); if (phone()) aside.classList.add('sheet-open'); },
    current: () => picked,
  };
}
