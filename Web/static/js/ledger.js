
import { A, CFG, $, esc, zoneById, nodeById, FALLBACK_HUE, getJSON } from './config.js';
import { say } from './words.js';
import { makeScene } from './scene.js';
import { drawLevelLine, levelFor } from './scene-places.js';
import { sceneShell, nodeDetail } from './scene-shell.js';
import {
  INTENT_SAYS, INTENT_WORD, certLabel, certTone, namesCount, namesNote, usersTitle, usesLabel,
} from './names-model.js';
import {
  GRID_LIMIT, chartedAddresses, countLabel, drawable, formatAddress, freeV4,
  looseAddresses, nextFree, occupancy, prefixesOf, rangeAt, sharersOf, usableRange,
} from './ipam.js';

let listEl;
let level = { name: '', on: false, holds: () => true };
const touches = (prefix, charted) => !level.on
  || occupancy(prefix, charted).direct.some(({ node }) => level.holds(node.id))
  || prefix.children.some((child) => touches(child, charted));

function liveDot(id) {
  const st = A.signalsFeed?.nodes?.[id]?.state;
  return `<span class="svc-health ${st ? (A.svcHealthClass[st] || '') : ''}" title="${esc(st || 'no signal')}"></span>`;
}

const hueOf = (prefix) => zoneById(prefix.zone)?.hue || FALLBACK_HUE;

function summaryHTML(prefixes, charted) {
  const free = freeV4(prefixes, charted);

  const ifaces = (A.DATA.interfaces || []);
  const byDevice = {};
  for (const i of ifaces) (byDevice[i.device] ||= []).push(i);
  for (const [device, list] of Object.entries(byDevice)) {
    if (list.some((i) => i.kind === 'power')) delete byDevice[device];
  }
  const portOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  for (const list of Object.values(byDevice)) list.sort((a, b) => portOrder.compare(String(a.name), String(b.name)));

  const ports = Object.keys(byDevice).length
    ? Object.entries(byDevice).filter(([device]) => level.holds(device)).map(([device, list]) => {
        const node = nodeById(device);
        return `<div class="ldg-portgroup"><span class="ldg-portgroup-name">` +
          `${esc(node?.name || device)}</span><div class="ldg-ports">` +
          list.map((i) => {
            const z = A.DATA.zones.find((zz) => String(zz.vlan) === String(i.vlan));
            return `<span class="ldg-port${i.poe ? ' poe' : ''}" style="--p-hue:${esc(z?.hue || FALLBACK_HUE)}" ` +
              `title="${esc(i.name)} · ${esc(i.kind || 'rj45')}${i.vlan ? ' · vlan ' + esc(i.vlan) : ' · trunk'}` +
              `${i.speed ? ' · ' + esc(i.speed) : ''}${i.poe ? ' · PoE' : ''}${i.peer ? ' → ' + esc(i.peer) : ''}">` +
              `${esc(i.name)}</span>`;
          }).join('') + `</div></div>`;
      }).join('')
    : `<div class="ldg-note">port-level truth awaits the surveyor — add <code>ports</code> ` +
      `from the map editor (or curate <code>interfaces[]</code>) and every faceplate appears here, ` +
      `coloured by ${say('realm')}.</div>`;

  return `<div class="ldg-block ldg-path" style="--z-hue:var(--gilt)">
    <div class="ldg-zhead">
      <span class="ldg-zname">THE SURVEY</span>
      <span class="ldg-zsub">${prefixes.length} prefixes · ${charted.size} charted souls · ` +
      `${countLabel(free)} free grounds</span>
      <span class="ldg-zcount ldg-znote">routes live in TOPOLOGY</span>
    </div>
    ${ports}
  </div>`;
}

const FOLDED_BY_DEFAULT = new Set(CFG.THEME.foldedZones || []);

function prefixHTML(prefix, charted, depth = 0) {
  const hue = hueOf(prefix);
  const stats = occupancy(prefix, charted);
  const zone = zoneById(prefix.zone);
  const version = prefix.net.version;
  const folded = FOLDED_BY_DEFAULT.has(prefix.zone);

  const head =
    `<div class="ldg-zhead" role="button" tabindex="0"
       aria-expanded="${folded ? 'false' : 'true'}"
       title="${folded ? 'Unfold' : 'Fold'} this ground">
      <span class="ldg-fold" aria-hidden="true">▾</span>
      <span class="ldg-zname">${esc(prefix.name || zone?.name || prefix.cidr)}</span>
      <span class="ldg-zsub">${esc(prefix.cidr)}${zone ? ` · vlan ${esc(zone.vlan)}` : ''}` +
        `${prefix.role && prefix.role !== 'prefix' ? ` · ${esc(prefix.role)}` : ''}` +
        `${version === 6 ? ' · ipv6' : ''}</span>
      <span class="ldg-zcount">${stats.container
        ? `${prefix.children.length} delegated · ${countLabel(stats.free)} undivided`
        : `${level.on ? `${stats.direct.filter(({ node }) => level.holds(node.id)).length} here · ` : ''}` +
          `${stats.direct.length} charted · ${countLabel(stats.free)} free`}</span>
    </div>`;

  const bar = stats.total > 0n
    ? `<div class="ldg-util" title="${stats.percent}% of the prefix is spoken for">
         <span class="ldg-util-fill" style="width:${Math.max(stats.percent, 1)}%"></span>
         <span class="ldg-util-pct">${stats.percent < 1 && stats.percent > 0
           ? '<1' : Math.round(stats.percent)}%</span>
       </div>`
    : '';

  let grid;
  if (prefix.role === 'container') {
    grid = `<div class="ldg-note">a container — its ground is divided among ` +
           `${prefix.children.length} prefix${prefix.children.length === 1 ? '' : 'es'} below.</div>`;
  } else if (drawable(prefix.net)) {
    grid = gridHTML(prefix, charted);
  } else {
    grid = `<div class="ldg-note">${countLabel(prefix.net.size)} addresses — too much ground ` +
           `to draw cell by cell (the grid stops at ${GRID_LIMIT}). ` +
           `${stats.direct.length} charted below.</div>`;
  }

  const free = stats.container ? null : nextFree(prefix.net, new Set(charted.keys()), prefix.ranges);
  const legend = [
    ...(prefix.ranges || []).map((r) =>
      `<span class="ldg-legend-item ldg-r-${esc(r.kind || 'dhcp')}">` +
      `${esc(r.kind || 'dhcp')} ${esc(r.start)}–${esc(r.end)}${r.note ? ` · ${esc(r.note)}` : ''}</span>`),
    free ? `<span class="ldg-legend-item ldg-next">next free <code>${esc(free)}</code></span>` : '',
  ].filter(Boolean).join('');

  const table = stats.direct.filter(({ node }) => level.holds(node.id)).map(({ value, node }) => {
    const band = rangeAt(prefix, value);
    const shared = sharersOf(A.DATA.nodes, node);
    return `<button class="ldg-host" data-id="${esc(node.id)}">` +
      `<span class="ldg-host-ip">${esc(formatAddress(version, value))}</span>` +
      `<span class="ldg-host-name">${liveDot(node.id)}${esc(node.name)}</span>` +
      `<span class="ldg-host-role">${esc((node.role || '').split('·')[0].trim())}` +
      `${band ? ` <i class="ldg-inband">in the ${esc(band.kind || 'dhcp')} range</i>` : ''}` +
      `${shared.length ? ` <i class="ldg-shared">shared with ${
        esc(shared.map((n) => n.name).join(', '))}</i>` : ''}</span>` +
      `</button>`;
  }).join('');

  return `<div class="ldg-block${depth ? ' ldg-child' : ''}${folded ? ' ldg-folded' : ''}" style="--z-hue:${esc(hue)}">
    ${head}${bar}${grid}
    ${legend ? `<div class="ldg-legend">${legend}</div>` : ''}
    <div class="ldg-hosts">${table}</div>
  </div>` + prefix.children.filter((child) => touches(child, charted))
    .map((child) => prefixHTML(child, charted, depth + 1)).join('');
}

function gridHTML(prefix, charted) {
  const range = usableRange(prefix.net);
  const version = prefix.net.version;
  let cells = '';
  for (let a = prefix.net.network; a <= prefix.net.broadcast; a++) {
    const node = charted.get(a);
    const edge = range && (a < range.first || a > range.last);
    const band = rangeAt(prefix, a);
    if (node) {
      cells += `<span class="ldg-cell lit" data-id="${esc(node.id)}" ` +
        `style="--c-hue:${esc(hueOf(prefix))}" ` +
        `title="${esc(node.name)} · ${esc(formatAddress(version, a))}"></span>`;
    } else if (edge) {
      cells += `<span class="ldg-cell edge" title="${esc(formatAddress(version, a))} · ` +
        `${a === prefix.net.network ? 'the network address' : 'the broadcast address'}"></span>`;
    } else if (band) {
      cells += `<span class="ldg-cell ldg-r-${esc(band.kind || 'dhcp')}" ` +
        `title="${esc(formatAddress(version, a))} · ${esc(band.kind || 'dhcp')}` +
        `${band.note ? ' · ' + esc(band.note) : ''}"></span>`;
    } else {
      cells += `<span class="ldg-cell" title="${esc(formatAddress(version, a))}"></span>`;
    }
  }
  return `<div class="ldg-grid">${cells}</div>`;
}

function nameRowHTML(row) {
  const place = row.uses?.[0]?.place;
  const cert = certLabel(row.cert);
  const tone = certTone(row.cert);
  const inner =
    `<span class="ldg-name-host">${esc(row.name)}</span>` +
    `<span class="ldg-host-role ldg-name-uses" title="${esc(usersTitle(row))}">${esc(usesLabel(row))}</span>` +
    `<span class="ldg-name-cert${tone ? ` ${tone}` : ''}"${row.cert ? ` title="${esc(row.cert.name)} · ${esc(row.cert.expires)}"` : ''}>` +
      `${esc(cert)}</span>` +
    `<span class="ldg-legend-item ldg-intent" title="${esc(INTENT_SAYS[row.intent] || '')}${row.rule ? ` · by ${esc(row.rule)}` : ''}">` +
      `${esc(INTENT_WORD[row.intent] || row.intent)}</span>`;
  const cls = `ldg-name ldg-i-${esc(row.intent)}`;
  return place
    ? `<button class="ldg-host ${cls}" data-id="${esc(place)}">${inner}</button>`
    : `<div class="${cls}">${inner}</div>`;
}

const NOTES = {
  empty: 'no names on the map: every service is reached by its address.',
  undecided: 'nothing says yet what these names are meant to be. Add a rule like ' +
    '<code>*.example.com</code> under <em>names</em> in the map editor, and an exact name for each exception.',
};

function namesHTML(body) {
  const rows = (body?.names || []).filter((row) => {
    const places = (row.uses || []).map((u) => u?.place).filter(Boolean);
    return !places.length || places.some((id) => level.holds(id));
  });
  const counts = body?.counts || {};
  const said = namesNote(body);
  const note = said ? `<div class="ldg-note">${NOTES[said]}</div>` : '';
  return `<div class="ldg-block ldg-names-block" style="--z-hue:var(--sem-info)">
    <div class="ldg-zhead" role="button" tabindex="0" aria-expanded="true" title="Fold this ground">
      <span class="ldg-fold" aria-hidden="true">▾</span>
      <span class="ldg-zname">NAMES</span>
      <span class="ldg-zsub">every name the map uses, and what it is meant to be</span>
      <span class="ldg-zcount">${level.on ? `${rows.length} here · ` : ''}${esc(namesCount(counts))}</span>
    </div>
    ${note}
    <div class="ldg-names">${rows.map(nameRowHTML).join('')}</div>
  </div>`;
}

function foldable(head) {
  const toggle = () => {
    const block = head.closest('.ldg-block');
    const nowFolded = block.classList.toggle('ldg-folded');
    head.setAttribute('aria-expanded', String(!nowFolded));
    head.title = `${nowFolded ? 'Unfold' : 'Fold'} this ground`;
  };
  head.addEventListener('click', toggle);
  head.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
  });
}

let namesAsked = 0;
async function drawNames(goTo) {
  const asked = ++namesAsked;
  const slot = document.createElement('div');
  slot.className = 'ldg-names-slot';
  listEl.append(slot);
  let body;
  try {
    body = await getJSON('api/v2/names');
  } catch (e) {
    if (asked === namesAsked) {
      slot.innerHTML = `<div class="ldg-note">the names could not be read: ${esc(e.message)}</div>`;
    }
    return;
  }
  if (asked !== namesAsked || !slot.isConnected) return;
  slot.innerHTML = namesHTML(body);
  for (const row of slot.querySelectorAll('.ldg-name[data-id]')) {
    row.addEventListener('click', () => goTo(row.dataset.id));
  }
  for (const head of slot.querySelectorAll('.ldg-zhead[role="button"]')) foldable(head);
}

function build() {
  level = levelFor('ledger');
  drawLevelLine($('ldg-where'), 'ledger', build);
  const charted = chartedAddresses(A.DATA);
  const prefixes = prefixesOf(A.DATA);
  const all = prefixes.filter((p) => !p.parent);
  const roots = all.filter((p) => touches(p, charted));

  listEl.innerHTML = summaryHTML(prefixes, charted) +
    (roots.length
      ? roots.map((p) => prefixHTML(p, charted)).join('')
      : all.length ? `<div class="ldg-note">No address is charted in ${esc(level.name)}.</div>`
      : `<div class="ldg-note">no ground surveyed yet — give a ${say('realm')} a subnet, or add a ` +
        `<code>prefix</code> from the map editor, and its addresses appear here.</div>`);

  const loose = looseAddresses(prefixes, charted).filter(([, node]) => level.holds(node.id));
  if (loose.length) {
    listEl.insertAdjacentHTML('beforeend',
      `<div class="ldg-block" style="--z-hue:#C49A52">
        <div class="ldg-zhead">
          <span class="ldg-zname">OFF THE SURVEY</span>
          <span class="ldg-zsub">charted, but inside no prefix you have described</span>
          <span class="ldg-zcount">${loose.length}</span>
        </div>
        <div class="ldg-hosts">` +
        loose.map(([value, node]) =>
          `<button class="ldg-host" data-id="${esc(node.id)}">` +
          `<span class="ldg-host-ip">${esc(node.ip)}</span>` +
          `<span class="ldg-host-name">${liveDot(node.id)}${esc(node.name)}</span>` +
          `<span class="ldg-host-role">${esc((node.role || '').split('·')[0].trim())}</span>` +
          `</button>`).join('') +
      `</div></div>`);
  }

  const goTo = (id) => { close(); A.focusNode(id); };
  for (const c of listEl.querySelectorAll('.ldg-cell.lit, .ldg-host')) {
    c.addEventListener('click', () => goTo(c.dataset.id));
  }

  for (const head of listEl.querySelectorAll('.ldg-zhead[role="button"]')) foldable(head);

  drawNames(goTo);
}

const scene = makeScene({ id: 'ledger', closeId: 'ldg-close', build: () => build() });
const { open, close } = scene;
addEventListener('atlas:premise', () => { if ($('ledger')?.classList.contains('open')) build(); });
A.openLedger = open;
A.closeLedger = close;

A.buildLedgerScene = function buildLedgerScene() {
  if (!scene.mount()) return;
  listEl = $('ldg-list');
  sceneShell($('ledger'), { rows: '.ldg-host[data-id], .ldg-cell.lit[data-id]', describe: (r) => nodeDetail(r.dataset.id),
    allLabel: 'Every network', hint: 'Pick an address to see what holds it.' });
};
