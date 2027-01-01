
import { A, $, esc } from '../config.js';
import { say } from '../words.js';
import {
  MISSING_CAVEAT, MOVED_CAVEAT, badgeCount, badgeTitle,
} from '../survey-model.js';
import Editor from './store.js';
import { buildForm, makeEl as el } from './form.js';
import { readOnlyWords } from './form-model.js';
import { VIRTUAL, desk, iconBtn, notice, problemList, run } from './desk-kit.js';

export function updateSurveyBadges(payload) {
  const n = badgeCount(payload);
  const text = n > 0 ? String(n) : '';
  const tip = badgeTitle(payload?.summary);

  const side = $('dsk-n-survey');
  if (side) {
    side.textContent = text;
    if (tip) side.title = tip;
    else side.removeAttribute('title');
  }

  for (const [hostId, badgeId] of [['view-records', 'view-records-badge'], ['view-more', 'view-more-badge']]) {
    const host = document.getElementById(hostId);
    if (!host) continue;
    let b = document.getElementById(badgeId);
    if (!b) {
      b = document.createElement('span');
      b.id = badgeId;
      b.className = 'survey-badge';
      host.append(b);
    }
    b.textContent = text;
    b.hidden = n === 0;
    if (tip) b.title = tip;
    else b.removeAttribute('title');
  }
}

export async function refreshSurveyBadge() {
  try {
    const payload = await Editor.discovery();
    updateSurveyBadges(payload);
    return payload;
  } catch {
    return null;
  }
}


export const LEASE_HELP =
  'Or your router\'s DHCP leases — the devices that asked it for an address, with the ' +
  'names they gave themselves. Copy the file and paste it whole: ' +
  '<code>/var/dhcpd/var/db/dhcpd.leases</code> on pfSense or OPNsense, ' +
  '<code>kea-leases4.csv</code> where they run Kea, <code>/etc/pihole/dhcp.leases</code> ' +
  'on Pi-hole, <code>/tmp/dhcp.leases</code> on OpenWrt, or on Windows Server ' +
  '<code>Get-DhcpServerv4Lease -ScopeId 10.0.0.0 | ConvertTo-Csv</code>.';

export async function drawSurvey(still = () => true) {
  desk.setHead(VIRTUAL.survey.label, VIRTUAL.survey.lore);
  desk.body.innerHTML = '';

  const payload = await Editor.discovery();
  if (!still()) return;
  const {
    observed = [],
    survey_new: surveyNew = [],
    missing = [],
    moved = [],
  } = payload;
  updateSurveyBadges(payload);

  desk.body.append(el('div', 'dsk-bar',
    `<span class="dsk-bar-sub">The Atlas never probes the network itself. Run a sweep ` +
    `where you already have the rights, or copy your router's DHCP leases, and hand it ` +
    `the result.</span>`));

  let observers = [];
  try {
    observers = (await Editor.connections()).systems.filter((s) => s.observes && s.configured);
  } catch {   }
  if (!still()) return;
  for (const sys of observers) {
    const read = el('button', 'dsk-btn', `Read ${esc(sys.name)}`);
    read.title = 'Everything connected now, filed here beside a scan. Nothing is charted.';
    read.addEventListener('click', async () => {
      read.disabled = true;
      try {
        const res = await Editor.observe(sys.key);
        if (!res.ok) throw new Error(res.error || 'It did not answer.');
        A.showToast?.(`${res.seen} seen by ${res.source} · ${res.new} new to the survey.`);
        desk.show('survey');
      } catch (err) {
        desk.body.append(problemList(err));
      } finally { read.disabled = false; }
    });
    desk.body.append(read);
  }

  const paste = el('details', 'dsk-drop');
  paste.innerHTML = `<summary>Bring in a survey (nmap XML) or DHCP leases</summary>` +
    `<p class="dsk-help">A sweep, on a machine that can see the segment:<br>` +
    `<code>nmap -sn -oX - 192.0.2.0/24</code><br>A ping sweep is enough — a port scan is ` +
    `not required and not advised on someone else's network.</p>` +
    `<p class="dsk-help">${LEASE_HELP}</p>`;
  const area = el('textarea', 'dsk-input dsk-area dsk-mono');
  area.rows = 5;
  area.placeholder = '<?xml version="1.0"?><nmaprun …>   or a lease file';
  const go = el('button', 'dsk-btn dsk-btn-go', 'File this survey');
  go.addEventListener('click', async () => {
    if (!area.value.trim()) return;
    go.disabled = true;
    try {
      const res = await Editor.fileSurvey(area.value);
      A.showToast?.(res.format
        ? `${res.seen} ${res.format} leases · ${res.new} new to the survey.`
        : `${res.seen} answered · ${res.new} new to the survey.`);
      area.value = '';
      desk.show('survey');
    } catch (err) {
      paste.append(problemList(err));
    } finally { go.disabled = false; }
  });
  paste.append(area, go);
  desk.body.append(paste);

  desk.body.append(el('h3', 'dsk-sec-h', 'New devices'));

  if (!observed.length && !surveyNew.length) {
    desk.body.append(notice('Nothing surveyed yet.'));
  }

  if (observed.length) {
  const chosen = new Set();
  const boxes = [];
  const table = el('table', 'dsk-table');
  table.innerHTML = '<thead><tr><th class="dsk-th-pick"></th><th>Address</th><th>Name</th>' +
    '<th>Vendor</th><th>Open ports</th><th>Looks like</th><th>' + say('Realm') + '</th><th>State</th>' +
    '<th class="dsk-th-act"></th></tr></thead>';
  const all = el('input', 'dsk-check');
  all.type = 'checkbox';
  all.title = 'Choose every uncharted device';
  all.setAttribute('aria-label', 'Choose every uncharted device');
  table.querySelector('.dsk-th-pick').append(all);
  const sync = () => {
    chart.disabled = chosen.size === 0;
    chart.textContent = chosen.size ? `Chart ${chosen.size} of these ›` : 'Chart the chosen ›';
    const open = boxes.filter((b) => !b.box.disabled);
    all.checked = open.length > 0 && open.every((b) => b.box.checked);
    all.disabled = open.length === 0;
  };
  all.addEventListener('change', () => {
    for (const { box, key } of boxes) {
      if (box.disabled) continue;
      box.checked = all.checked;
      all.checked ? chosen.add(key) : chosen.delete(key);
    }
    sync();
  });
  const tbody = el('tbody');
  for (const row of observed) {
    const tr = el('tr', row.ignored ? 'dsk-dim-row' : '');
    const pick = el('td', 'dsk-td-pick');
    const box = el('input', 'dsk-check');
    box.type = 'checkbox';
    box.disabled = !row.undocumented || row.ignored;
    boxes.push({ box, key: row.key });
    box.addEventListener('change', () => {
      box.checked ? chosen.add(row.key) : chosen.delete(row.key);
      sync();
    });
    pick.append(box);
    tr.append(pick);
    tr.append(el('td', '', `<span class="dsk-mono">${esc(row.ip || row.mac || '—')}</span>`));
    tr.append(el('td', '', esc(row.hostname || '—')));
    tr.append(el('td', '', esc(row.vendor || '—')));
    tr.append(el('td', '', esc((row.ports || []).map((p) => p.port).slice(0, 8).join(' ') || '—')));
    const guess = row.suggestion;
    const looks = el('td', '', guess
      ? `${esc(guess.role)} <span class="dsk-dim">${esc(guess.kind)}</span>` : '—');
    if (guess) looks.title = `A guess: ${guess.because}. Check it when you chart it.`;
    tr.append(looks);
    tr.append(el('td', '', esc(row.suggested_zone || '—')));
    const seenBy = row.source ? ` <span class="dsk-dim">· ${esc(row.source)}</span>` : '';
    tr.append(el('td', '', row.ignored
      ? '<span class="dsk-dim">silenced</span>'
      : row.undocumented
        ? `<span class="dsk-warn">uncharted</span>${seenBy}`
        : `<span class="dsk-ok">charted as ${esc(row.matched_node)}</span>`));
    const act = el('td', 'dsk-td-act');
    const hush = iconBtn(row.ignored ? '👁' : '🚫',
      row.ignored ? 'Bring it back into the survey' : "Silence it — I don't want this charted",
      async () => {
        hush.disabled = true;
        try {
          await Editor.decide([row.key], row.ignored ? 'unignore' : 'ignore');
          if (still()) desk.show('survey');
        } catch (err) {
          const said = problemList(err);
          table.before(said);
          said.scrollIntoView?.({ block: 'nearest' });
        } finally { hush.disabled = false; }
      });
    act.append(hush);
    tr.append(act);
    tbody.append(tr);
  }
  table.append(tbody);
  desk.body.append(table);

  const bar = el('div', 'dsk-formbar');
  const chart = el('button', 'dsk-btn dsk-btn-go', 'Chart the chosen ›');
  chart.addEventListener('click', () => draftReview([...chosen], still));
  bar.append(chart);
  desk.body.append(bar);
  sync();
  }

  if (surveyNew.length) {
    desk.body.append(el('p', 'dsk-sec-note',
      'Also seen by scheduled connector looks (open Settings › Connections › Review on that system to add them):'));
    const st = el('table', 'dsk-table');
    st.innerHTML = '<thead><tr><th>Name</th><th>Address</th><th>System</th><th>Detail</th></tr></thead>';
    const sb = el('tbody');
    for (const row of surveyNew) {
      const tr = el('tr');
      tr.append(
        el('td', '', esc(row.name || '—')),
        el('td', '', `<span class="dsk-mono">${esc(row.ip || '—')}</span>`),
        el('td', '', esc(row.connector_label || row.connector || '—')),
        el('td', '', esc(row.detail || '—')),
      );
      sb.append(tr);
    }
    st.append(sb);
    desk.body.append(st);
  }

  desk.body.append(el('h3', 'dsk-sec-h', `No longer reported${missing.length ? ` (${missing.length})` : ''}`));
  if (missing.length) {
    const mt = el('table', 'dsk-table');
    mt.innerHTML = '<thead><tr><th>Host</th><th>Address</th><th>System</th><th class="dsk-th-act"></th></tr></thead>';
    const mb = el('tbody');
    for (const row of missing) {
      const tr = el('tr', 'dsk-row-link');
      tr.title = 'Open this host in the editor';
      const sysLabel = esc(row.connector_label || row.connector || '—');
      const why = row.reason ? ` <span class="dsk-dim">· ${esc(row.reason)}</span>` : '';
      tr.append(
        el('td', '', esc(row.name || row.id)),
        el('td', '', `<span class="dsk-mono">${esc(row.ip || '—')}</span>`),
        el('td', '', `${sysLabel}${why}`),
      );
      const act = el('td', 'dsk-td-act');
      const openBtn = el('button', 'dsk-btn dsk-btn-sm', 'Open');
      openBtn.type = 'button';
      openBtn.addEventListener('click', (e) => { e.stopPropagation(); A.editPlace?.(row.id); });
      act.append(openBtn);
      tr.append(act);
      tr.addEventListener('click', () => A.editPlace?.(row.id));
      mb.append(tr);
    }
    mt.append(mb);
    desk.body.append(mt);
  } else {
    desk.body.append(el('p', 'dsk-sec-note', 'None.'));
  }
  desk.body.append(el('p', 'dsk-help dsk-caveat', esc(MISSING_CAVEAT)));

  desk.body.append(el('h3', 'dsk-sec-h', `Moved${moved.length ? ` (${moved.length})` : ''}`));
  if (moved.length) {
    const vt = el('table', 'dsk-table');
    vt.innerHTML = '<thead><tr><th>Host / cable</th><th>Change</th><th>System</th><th class="dsk-th-act"></th></tr></thead>';
    const vb = el('tbody');
    for (const row of moved) {
      const tr = el('tr', row.id ? 'dsk-row-link' : '');
      if (row.id) tr.title = 'Open this host in the editor';
      tr.append(
        el('td', '', esc(row.name || row.id || '—')),
        el('td', '', esc(row.detail || '—')),
        el('td', '', esc(row.connector_label || row.connector || '—')),
      );
      const act = el('td', 'dsk-td-act');
      if (row.id) {
        const openBtn = el('button', 'dsk-btn dsk-btn-sm', 'Open');
        openBtn.type = 'button';
        openBtn.addEventListener('click', (e) => { e.stopPropagation(); A.editPlace?.(row.id); });
        act.append(openBtn);
        tr.addEventListener('click', () => A.editPlace?.(row.id));
      }
      tr.append(act);
      vb.append(tr);
    }
    vt.append(vb);
    desk.body.append(vt);
  } else {
    desk.body.append(el('p', 'dsk-sec-note', 'None.'));
  }
  desk.body.append(el('p', 'dsk-help dsk-caveat', esc(MOVED_CAVEAT)));
}

async function draftReview(keys, still = () => true) {
  const { nodes } = await Editor.draftsFrom(keys);
  if (!still()) return;
  drawDrafts(nodes, `${nodes.length} host${nodes.length === 1 ? '' : 's'} from the survey`,
    'A survey can say a thing answered, not what it is: each lands as <code>unknown</code> ' +
    'unless its maker or its own name suggests a type, and then its role line says why. ' +
    say('Check those, give them names and realms now, or later.'));
}

function drawDrafts(nodes, headline, caveat, premises = []) {
  desk.setHead('CHART THESE HOSTS', 'nothing is written until you say so');
  desk.body.innerHTML = '';
  const refused = readOnlyWords(Editor.ctx);
  if (refused) {
    const n = notice(refused, 'warn');
    n.classList.add('dsk-readonly');
    desk.body.append(n);
  }
  if (!nodes.length) { desk.body.append(notice('Nothing to chart.')); return; }
  desk.body.append(el('div', 'dsk-bar', `<span class="dsk-bar-sub">${esc(headline)}. ` +
    (caveat || 'Correct anything that came through wrong, then chart them.') + `</span>`));
  const made = new Set(premises.map((p) => p.id));
  if (premises.length) {
    desk.body.append(el('div', 'dsk-bar', `<span class="dsk-bar-sub">${premises.length} new ` +
      `premise${premises.length === 1 ? '' : 's'} made with them: ` +
      `${esc(premises.slice(0, 8).map((p) => p.name).join(', '))}${premises.length > 8 ? ' …' : ''}.</span>`));
  }

  const forms = nodes.map((node) => {
    const wrap = el('details', 'dsk-draft');
    wrap.open = nodes.length <= 3;
    wrap.append(el('summary', '', `${esc(node.name)} <span class="dsk-mono">${esc(node.ip)}</span>`));
    const form = buildForm('nodes', node);
    wrap.append(form.el);
    desk.body.append(wrap);
    return form;
  });

  const errors = el('div', 'dsk-form-errors');
  const bar = el('div', 'dsk-formbar');
  const cancel = el('button', 'dsk-btn', 'Not yet');
  cancel.addEventListener('click', () => desk.show('survey'));
  const go = el('button', 'dsk-btn dsk-btn-go', `Chart ${forms.length}`);
  go.addEventListener('click', async () => {
    errors.innerHTML = '';
    let ops;
    try {
      ops = [
        ...premises.map((p) => ({ op: 'insert', section: 'premises', body: p })),
        ...forms.map((f, i) => {
          const body = f.read();
          if (!body.premise && made.has(nodes[i].premise)) body.premise = nodes[i].premise;
          if (['laptop', 'desktop', 'phone'].includes(body.device) && body.unmanaged !== true) body.unmanaged = false;
          return { op: 'insert', section: 'nodes', body };
        }),
      ];
    } catch (err) { errors.append(notice(err.message, 'bad')); return; }
    go.disabled = true;
    try {
      await run(() => Editor.apply(ops, 'charted from a survey', 'survey'));
      desk.show('nodes');
    } catch (err) {
      errors.append(problemList(err));
      go.disabled = false;
    }
  });
  bar.append(cancel, go);
  desk.body.append(errors, bar);
}

export async function reviewCsv(text) {
  const { nodes, premises = [] } = await Editor.importCsv(text);
  await desk.open();
  drawDrafts(nodes, `${nodes.length} host${nodes.length === 1 ? '' : 's'} from your list`,
    'Positions default to the middle of the map — drag them where they belong afterwards, ' +
    'or set them here.', premises);
}
