
import { A, CFG, $, esc } from '../config.js';
import { focusDialog, restoreFocus } from '../scene.js';
import Editor from './store.js';
import { buildForm, makeEl as el } from './form.js';
import { openDesk } from './panel.js';
import { reviewCsv, LEASE_HELP } from './survey.js';
import {
  CATALOGUE, GROUPS, REMEMBER, STATE_WORDS, STEPS,
  built, canTick, destinationId, entry, mergeReviews, picksFor, plan,
  remembered, reviewTally, shares, shelves, stateOf, suggestNetworks, withSource,
} from './wizard-model.js';
import { openMapEditorAt } from '../map-editor.js';
import * as Alerts from '../alert-store.js';
import { tOr } from '../alert-forms.js';
import { plural } from '../words-model.js';
import { setups } from '../connections-model.js';
import { askProof } from '../account.js';

let root, bodyEl, stepEl, sideEl, countEl;
let mem = remembered('');
let facts = { systems: [], settings: {}, sources: [] };
let beginFrom = [];
let firstGround = '';


function keep() {
  try { localStorage.setItem(REMEMBER, JSON.stringify(mem)); } catch {   }
}

function button(label, kind, onClick) {
  const btn = el('button', `dsk-btn${kind ? ' dsk-btn-' + kind : ''}`, esc(label));
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

function bar(...buttons) {
  const row = el('div', 'wiz-bar');
  row.append(...buttons);
  bodyEl.append(row);
  return row;
}
const gap = () => el('span', 'wiz-gap');

function fail(err, host = bodyEl) {
  host.querySelector(':scope > .dsk-notice-bad')?.remove();
  const box = el('div', 'dsk-notice dsk-notice-bad', esc(err.message || String(err)));
  for (const problem of err.problems || []) {
    if (problem !== err.message) box.append(el('div', 'dsk-dim', esc(problem)));
  }
  host.prepend(box);
}

const indexOf = (id) => STEPS.findIndex((s) => s.id === id);

function resultLine(host) {
  const line = el('div', 'wiz-result');
  line.setAttribute('role', 'status');
  host.append(line);
  return (text, cls = '') => { line.className = `wiz-result${cls ? ' ' + cls : ''}`; line.textContent = text; };
}

async function patient(ask, say) {
  for (let tries = 0; ; tries += 1) {
    try { return await ask(); } catch (err) {
      if (err.status !== 429 || tries >= 5) throw err;
      say?.('Asked a lot in one minute. Waiting a moment, then carrying on.');
      await new Promise((done) => { setTimeout(done, 15000); });
    }
  }
}


const STEP_DRAW = {};
let turn = 0;
function go(id) {
  turn += 1;
  if (onBundled()) { stepBundled(); return; }
  mem.step = id;
  keep();
  STEP_DRAW[id]();
}
const after = (id) => STEPS[Math.min(indexOf(id) + 1, STEPS.length - 1)].id;
const before = (id) => STEPS[Math.max(indexOf(id) - 1, 0)].id;

function frame(id, tally = '') {
  const at = indexOf(id);
  stepEl.innerHTML = '<div class="wiz-steps-h">Guided setup</div>';
  STEPS.forEach((s, i) => {
    const done = Boolean(mem.done[s.id]) && i !== at;
    const item = el('button', `wiz-step${i === at ? ' on' : ''}${done ? ' done' : ''}`,
      `<i aria-hidden="true">${done ? '✓' : i + 1}</i>` +
      `<span class="wiz-step-t"><span class="wiz-step-n">${esc(s.label)}</span>` +
      `<span class="wiz-step-l">${esc(done ? mem.done[s.id] : s.line)}</span></span>`);
    item.type = 'button';
    if (i === at) item.setAttribute('aria-current', 'step');
    item.addEventListener('click', () => go(s.id));
    stepEl.append(item);
  });
  stepEl.append(el('p', 'wiz-steps-note',
    'Every step can be skipped. Anything set up here can be changed later in Settings and the map editor.'));
  bodyEl.innerHTML = '';
  bodyEl.append(el('div', 'wiz-head-step',
    `<span class="wiz-kicker">Step ${at + 1} of ${STEPS.length} · guided setup</span>` +
    `<h2 class="wiz-h">${esc(STEPS[at].label)}</h2>`));
  countEl.textContent = tally;
  side(null);
  bodyEl.scrollTop = 0;
  return bodyEl;
}

function side(label) {
  sideEl.innerHTML = '';
  sideEl.hidden = label === null;
  root.classList.toggle('wiz-two', label === null);
  if (label !== null) sideEl.setAttribute('aria-label', label);
  return sideEl;
}

const blurb = (text) => el('p', 'wiz-blurb', text);


const slug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '').slice(0, 40) || 'site';

function holds(s) {
  const parts = [plural(s.places || 0, 'host', 'hosts'), plural(s.networks || 0, 'network', 'networks')];
  if (s.premises) parts.push(plural(s.premises, 'premise', 'premises'));
  return `${parts.join(' · ')} · ${s.ground === 'world' ? 'on the world map' : 'on a picture'}`;
}
const onBundled = () => document.body.dataset.demo === '1';
function stepBundled() {
  stepEl.innerHTML = '<div class="wiz-steps-h">Guided setup</div>';
  bodyEl.innerHTML = '';
  countEl.textContent = '';
  side(null);
  bodyEl.append(el('div', 'wiz-head-step', '<h2 class="wiz-h">Where do you want to begin?</h2>'),
    blurb('This Atlas has no map of its own yet: it is showing the one it came with. Begin from a ' +
      'map that is already drawn and it becomes this Atlas’s own, one recorded change that ' +
      'RECORDS can undo. For a blank map instead, set ATLAS_FALLBACK=empty and start again.'));
  const from = el('div', 'wiz-from');
  for (const s of beginFrom) {
    const link = button(s.name, '', () => begin(s));
    link.title = [s.line, holds(s)].filter(Boolean).join(' · ');
    from.append(link);
  }
  if (!beginFrom.length) from.append(el('span', '', 'This Atlas was given no starting maps.'));
  bodyEl.append(from);
  bar(gap(), button('I will do this later', '', close));
}

async function begin(s) {
  try {
    await Editor.startFrom(s.id);
  } catch (err) { fail(err); return; }
  mem.done.name = s.name;
  mem.step = 'lab';
  keep();
  A.showToast?.(`This Atlas now begins from ${s.name}.`);
  location.reload();
}

STEP_DRAW.name = function stepName() {
  frame('name');
  const meta = Editor.data?.meta || {};
  const wrap = el('div', 'wiz-narrow');
  wrap.append(blurb('Give this Atlas a name and choose what the map stands on. Both can change later.'));
  const form = buildForm('meta', meta, { only: ['title'] });
  wrap.append(form.el);

  let ground = firstGround || (meta.ground === 'picture' ? 'picture' : 'world');
  const picks = el('div', 'wiz-picks');
  picks.setAttribute('role', 'radiogroup');
  picks.setAttribute('aria-label', 'The map stands on');
  const GROUNDS = [
    ['world', 'The world', 'Each site stands at its address. Best for more than one site.'],
    ['picture', 'A picture', 'A floor plan or a drawing you upload.'],
  ];
  const blank = !Editor.entries('nodes').length && !Editor.entries('zones').length;
  const needsSite = () => blank && ground === 'world' && !Editor.entries('premises').length;
  const site = buildForm('premises', { name: 'Home', level: 'site' }, { only: ['name', 'address', 'lat', 'lon'] });
  const siteBox = el('div', 'wiz-site');
  siteBox.append(el('div', 'wiz-label', 'First site'), site.el, el('p', 'wiz-hint',
    'An address or a zip code. With no lookup service, type the two numbers: any online map shows ' +
    'the latitude and longitude of a place. Add more sites under PREMISES.'));
  const pictureNote = el('p', 'wiz-hint',
    'The map editor keeps the pictures: upload one of your own, or draw one from an address. ' +
    'Finish opens it there. Until then the map stands on the picture this Atlas came with.');
  const show = () => {
    for (const b of picks.children) {
      const on = b.dataset.ground === ground;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    siteBox.hidden = !needsSite();
    pictureNote.hidden = ground !== 'picture';
  };
  for (const [value, title, line] of GROUNDS) {
    const b = el('button', 'wiz-pick', `<span class="wiz-pick-t">${esc(title)}</span><span class="wiz-pick-l">${esc(line)}</span>`);
    b.type = 'button';
    b.dataset.ground = value;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { ground = value; show(); });
    picks.append(b);
  }
  wrap.append(el('div', 'wiz-label', 'The map stands on'), picks, siteBox, pictureNote);
  show();

  if (beginFrom.length) {
    const from = el('div', 'wiz-from', '<span>Or begin from a map already drawn:</span>');
    for (const s of beginFrom) {
      const link = button(s.name, '', () => begin(s));
      link.title = [s.line, holds(s)].filter(Boolean).join(' · ');
      from.append(link);
    }
    from.append(el('span', 'wiz-hint', 'One recorded change, and RECORDS can undo it.'));
    wrap.append(from);
  }
  bodyEl.append(wrap);

  bar(gap(),
    button('Skip', '', () => go('lab')),
    button('Next: your lab ›', 'go', async () => {
      try {
        const said = form.read();
        await Editor.upsert('meta', null, { ...said, ground });
        if (needsSite()) {
          const place = site.read();
          if (place.address || (place.lat != null && place.lon != null)) {
            const taken = new Set(Editor.entries('premises').map((p) => p.id));
            let id = slug(place.name);
            for (let n = 2; taken.has(id); n += 1) id = `${slug(place.name)}-${n}`;
            await Editor.insert('premises', { ...place, id, level: 'site' });
            const made = Editor.entries('premises').find((p) => p.id === id);
            if (made && (made.lat == null || made.lon == null)) {
              A.showToast?.('The site is saved without coordinates: it is listed, not drawn, until it has them.');
            }
          }
        }
        const title = said.title ?? Editor.data?.meta?.title ?? '';
        mem.done.name = `${title} · ${ground === 'world' ? 'the world' : 'a picture'}`;
        go('lab');
      } catch (err) { fail(err, wrap); }
    }));
};


STEP_DRAW.lab = function stepLab() {
  const tally = () => {
    const p = plan(mem.picked);
    return `${mem.picked.length} picked · ${p.ready.length} ready to connect`;
  };
  frame('lab', tally());
  bodyEl.append(blurb('Tick what you run. The next step asks only about these. Anything this Atlas ' +
    'cannot read yet is marked, so you know what is coming.'));
  const next = button('', 'go', () => {
    mem.done.lab = `${mem.picked.length} picked`;
    go('connect');
  });
  const drawPlan = () => {
    const p = plan(mem.picked);
    const box = side('Your setup plan');
    box.append(el('div', 'wiz-side-h', 'Your plan'));
    const list = el('ul', 'wiz-plan');
    for (const c of p.ready) {
      list.append(el('li', '', `<span>${esc(c.name)}</span><span class="wiz-mono">${esc(c.needs || c.pick || '')}</span>`));
    }
    if (p.noted.length) {
      list.append(el('li', 'wiz-dim', `<span>${esc(p.noted.map((c) => c.name).join(', '))}</span><span class="wiz-mono">noted for later</span>`));
    }
    if (!mem.picked.length) list.append(el('li', 'wiz-dim', '<span>Nothing ticked yet.</span>'));
    box.append(list, el('p', 'wiz-hint',
      'Ticked but not built yet: this browser remembers it, and Finish names it again. Nothing is sent anywhere.'));
    countEl.textContent = tally();
    next.textContent = p.ready.length ? `Next: connect ${p.ready.length} ›` : 'Next: connect ›';
  };
  for (const g of GROUPS) {
    const sec = el('div', 'wiz-group', `<div class="wiz-group-h">${esc(g.label)}</div>`);
    const grid = el('div', 'wiz-ticks');
    for (const c of CATALOGUE.filter((x) => x.group === g.id)) {
      const on = mem.picked.includes(c.id);
      const tick = el('label', `wiz-tick${on ? ' on' : ''}${built(c) ? '' : ' wiz-later'}`,
        `<input type="checkbox"${on ? ' checked' : ''}>` +
        `<span class="wiz-tick-t"><span>${esc(c.name)}</span>` +
        `<span class="wiz-tick-l">${esc(built(c) ? (c.pick || '') : 'not built yet')}</span></span>`);
      tick.querySelector('input').addEventListener('change', (e) => {
        mem.picked = e.target.checked ? [...new Set([...mem.picked, c.id])] : mem.picked.filter((id) => id !== c.id);
        tick.classList.toggle('on', e.target.checked);
        keep();
        drawPlan();
      });
      grid.append(tick);
    }
    sec.append(grid);
    bodyEl.append(sec);
  }
  bar(button('‹ Back', '', () => go('name')), gap(),
    button('Show me everything', '', () => {
      mem.picked = [];
      mem.done.lab = 'everything';
      mem.shelf = 'all';
      go('connect');
    }),
    next);
  drawPlan();
};


async function readFacts() {
  const [con, int] = await Promise.all([Editor.connections(), Editor.integrations()]);
  facts = { systems: con.systems || [], settings: int.settings || {}, sources: int.sources || [] };
  return facts;
}

const DOT = { connected: '●', idle: '○', waiting: '◐', env: '◐', later: '' };

STEP_DRAW.connect = async function stepConnect(selected = '') {
  const mine = turn;
  if (!selected) {
    frame('connect');
    bodyEl.append(blurb('Asking this Atlas what is set up.'));
  }
  try { await readFacts(); } catch (err) { frame('connect'); fail(err); bar(button('‹ Back', '', () => go('lab'))); return; }
  if (mine !== turn) return;
  const lists = shelves(mem.picked);
  let shelf = mem.shelf && lists[mem.shelf] ? mem.shelf : (lists.lab.length ? 'lab' : 'all');
  let chosen = selected;

  const draw = () => {
    const shown = lists[shelf];
    const live = lists.all.filter((c) => stateOf(c, facts) === 'connected').length;
    frame('connect', `${live} of ${(shelf === 'lab' ? lists.lab : lists.all).length} connected`);
    const chips = el('div', 'wiz-chips');
    for (const [key, label] of [['lab', `Your lab · ${lists.lab.length}`],
      ['all', `Everything Atlas reads · ${lists.all.length}`], ['later', `Coming later · ${lists.later.length}`]]) {
      const chip = el('button', `wiz-chip${key === shelf ? ' on' : ''}`, esc(label));
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(key === shelf));
      chip.addEventListener('click', () => { shelf = key; mem.shelf = key; keep(); draw(); });
      chips.append(chip);
    }
    chips.append(gap(), el('span', 'wiz-mono wiz-dim', 'read-only everywhere · nothing lands until you review it'));
    bodyEl.append(chips);
    if (!shown.length) {
      bodyEl.append(el('div', 'dsk-notice', shelf === 'lab'
        ? 'Nothing is ticked in Your lab. Choose Everything Atlas reads to see every source.'
        : 'Nothing here.'));
    }
    for (const g of GROUPS) {
      const members = shown.filter((c) => c.group === g.id);
      if (!members.length) continue;
      const sec = el('div', 'wiz-group',
        `<div class="wiz-group-h">${esc(g.label)} <span class="wiz-group-l">${esc(g.line)}</span></div>`);
      const grid = el('div', 'wiz-cards');
      for (const c of members) {
        const state = stateOf(c, facts);
        const card = el('button', `wiz-card wiz-is-${state}${c.id === chosen ? ' on' : ''}`,
          `<span class="wiz-card-t">${esc(c.name)}</span>` +
          `<span class="wiz-card-l">${esc(c.about)}</span>` +
          `<span class="wiz-card-s">${DOT[state] ? DOT[state] + ' ' : ''}${esc(c.how === 'env' ? c.needs : STATE_WORDS[state])}</span>`);
        card.type = 'button';
        card.setAttribute('aria-pressed', String(c.id === chosen));
        card.addEventListener('click', () => { chosen = c.id; draw(); });
        grid.append(card);
      }
      sec.append(grid);
      bodyEl.append(sec);
    }
    if (shelf !== 'later') {
      const paste = el('div', 'wiz-paste', '<span class="wiz-paste-t">No API to read?</span><span class="wiz-dim">Paste an</span>');
      for (const [kind, label] of [['nmap', 'nmap scan'], ['leases', 'router’s DHCP leases'], ['csv', 'CSV device list']]) {
        paste.append(button(label, '', () => pasteStep(kind)));
      }
      paste.append(gap(), el('span', 'wiz-mono wiz-dim', 'the Atlas never scans by itself'));
      bodyEl.append(paste);
    }
    bar(button('‹ Back', '', () => go('lab')), gap(),
      button('Skip', '', () => go('review')),
      button('Next: review ›', 'go', () => {
        mem.done.connect = `${live} connected`;
        go('review');
      }));
    const c = entry(chosen);
    if (c) {
      drawSource(c, () => stepConnect(c.id), () => { chosen = ''; draw(); });
      if (matchMedia('(max-width: 1100px)').matches) sideEl.scrollIntoView({ block: 'start' });
    }
    else {
      const box = side('How this works');
      box.append(el('div', 'wiz-side-h', 'Choose a source'),
        el('p', 'wiz-hint', 'Pick a card to set it up here. Use each system’s read-only credential: ' +
          'this Atlas never starts, stops or changes anything on them.'));
    }
  };
  draw();
};

function drawSource(c, again, away) {
  const state = stateOf(c, facts);
  const group = GROUPS.find((g) => g.id === c.group)?.label || '';
  const box = side(`Selected: ${c.name}`);
  const top = el('div', 'wiz-side-top');
  top.append(el('div', 'wiz-mono wiz-dim', esc(`${group}${c.how === 'relay' ? ' · via relay' : ''}`)),
    el('div', 'wiz-side-name', `<h3 class="wiz-side-h2">${esc(c.name)}</h3>` +
      `<span class="wiz-mono wiz-is-${state}">${DOT[state] ? DOT[state] + ' ' : ''}${esc(STATE_WORDS[state])}</span>`));
  box.append(top);
  const acts = el('div', 'wiz-side-acts');
  const say = resultLine(box);
  const done = () => box.append(acts);

  if (c.how === 'later') {
    box.insertBefore(blurb(`${esc(c.about)} Nothing reads this yet. Tick it in Your lab and Finish names it again.`), box.lastChild);
    acts.append(button('Not now', '', away));
    return done();
  }
  if (c.how === 'env') {
    box.insertBefore(blurb(`${esc(c.about)} It is built, and it is switched on in the deployment, not from this page.`), box.lastChild);
    const list = el('ol', 'wiz-howto');
    for (const step of c.steps || []) list.append(el('li', '', esc(step)));
    box.insertBefore(list, box.lastChild);
    box.insertBefore(el('div', 'wiz-needs', esc(`Needs: ${c.needs}`)), box.lastChild);
    acts.append(button('Not now', '', away));
    return done();
  }
  if (c.how === 'relay') {
    box.insertBefore(blurb('Hyper-V is read by the Atlas relay, a small program on a machine in your network. ' +
      'The Windows account stays in the relay’s files and never reaches this server.'), box.lastChild);
    const list = el('ol', 'wiz-howto');
    for (const step of ['Issue the relay a token: cli.py token-issue --site <site> --scopes ingest.',
      'In relay.toml set [hyperv] enabled = true and list its hosts.',
      'Start the relay. Its first report shows here as connected.']) list.append(el('li', '', esc(step)));
    box.insertBefore(list, box.lastChild);
    box.insertBefore(el('div', 'wiz-needs',
      'Relay pushes need ATLAS_INGEST_ENABLED=1 (and ATLAS_MULTI_SITE=1 for multi-site row ingest), then a restart. ' +
      'Or run the relay with --dump and load it with cli.py hyperv-load.'), box.lastChild);
    acts.append(button('Check for a report', 'go', async (e) => {
      e.target.disabled = true;
      say('Asking…');
      try {
        const answer = await Editor.testConnection(c.key, {});
        if (answer.ok) { say(answer.detail || 'A relay has reported.', 'good'); again(); return; }
        say(answer.error || 'No relay has reported.', 'bad');
      } catch (err) { say(err.message, 'bad'); }
      e.target.disabled = false;
    }), button('Not now', '', away));
    return done();
  }
  if (c.how === 'switch') {
    const on = state === 'connected';
    box.insertBefore(blurb('Built in, with nothing to install: each host can be given a web, port, DNS or ' +
      'certificate check, and its marker takes the answer. Turning it on adds no checks by itself; ' +
      'add them to a host in the map editor.'), box.lastChild);
    acts.append(button(on ? 'Turn off' : 'Turn on', on ? '' : 'go', async (e) => {
      e.target.disabled = true;
      try {
        await Editor.saveIntegrations({ ATLAS_SIGNALS_SOURCES: withSource(facts, c.source, !on) });
        again();
      } catch (err) { say(err.message, 'bad'); e.target.disabled = false; }
    }), button('Not now', '', away));
    return done();
  }

  const sys = c.how === 'connector' ? facts.systems.find((s) => s.key === c.key) : null;
  if (c.how === 'connector' && !sys) {
    box.insertBefore(blurb('This Atlas does not list that system.'), box.lastChild);
    acts.append(button('Not now', '', away));
    return done();
  }
  box.insertBefore(blurb(esc(sys ? `${sys.about} ${sys.credential}` : c.about)), box.lastChild);
  const fields = sys ? sys.fields : c.fields.map((f) => ({ ...f, ...(facts.settings[f.key] || {}) }));
  const form = el('div', 'wiz-form');
  for (const f of fields) {
    if (f.kind === 'insecure') {
      form.append(el('label', 'wiz-check',
        `<input type="checkbox" data-key="${esc(f.key)}"${f.value === '1' ? ' checked' : ''}> ${esc(f.label)}`));
      continue;
    }
    const secret = f.kind === 'secret' || f.secret === true;
    const row = el('label', 'wiz-field', `<span class="wiz-label">${esc(f.label || f.key)}</span>`);
    const input = el('input', 'dsk-input dsk-mono');
    input.dataset.key = f.key;
    input.spellcheck = false;
    if (secret) {
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.placeholder = f.set ? 'leave blank to keep the stored one' : 'not set';
    } else {
      input.autocomplete = 'off';
      input.value = f.value || '';
      input.placeholder = f.hint || '';
    }
    row.append(input);
    form.append(row);
  }
  box.insertBefore(form, box.lastChild);
  const typed = () => {
    const out = {};
    for (const input of form.querySelectorAll('[data-key]')) {
      out[input.dataset.key] = input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value.trim();
    }
    return out;
  };
  const test = async () => (sys ? Editor.testConnection(c.key, typed()) : Editor.testSource(c.kind, typed()));
  const canTest = Boolean(sys) || c.how === 'source';
  const save = button(canTest ? 'Save and read it' : 'Save', 'go', async () => {
    save.disabled = true;
    try {
      if (canTest) {
        say('Asking it…');
        const answer = await test();
        if (!answer.ok) { say(answer.error || 'It did not answer.', 'bad'); save.disabled = false; return; }
      }
      await Editor.saveIntegrations(typed());
      A.showToast?.(`${c.name} is saved.`);
      again();
    } catch (err) { say(err.message, 'bad'); save.disabled = false; }
  });
  acts.append(save);
  const more = el('div', 'wiz-side-two');
  if (canTest) {
    more.append(button('Test', '', async (e) => {
      e.target.disabled = true;
      say('Asking it…');
      try {
        const answer = await test();
        say(answer.ok ? (answer.detail || 'It answered.') : (answer.error || 'It did not answer.'), answer.ok ? 'good' : 'bad');
      } catch (err) { say(err.message, 'bad'); }
      e.target.disabled = false;
    }));
  }
  more.append(button('Not now', '', away));
  acts.append(more);
  return done();
}


function scanCommand() {
  const nets = Editor.entries('zones')
    .map((z) => String(z.subnet || '').trim())
    .filter((s) => /^[0-9a-f.:]+\/\d{1,3}$/i.test(s));
  return `nmap -sn -oX - ${nets.length ? [...new Set(nets)].join(' ') : '<your subnet, e.g. 192.168.1.0/24>'}`;
}

function commandRow(cmd) {
  const row = el('div', 'wiz-cmd');
  const box = el('input', 'dsk-input dsk-mono');
  box.type = 'text';
  box.readOnly = true;
  box.value = cmd;
  box.setAttribute('aria-label', 'The command to run');
  box.addEventListener('focus', () => box.select());
  const copy = button('Copy', '', async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      copy.textContent = 'Copied';
    } catch {
      box.focus();
      box.select();
      copy.textContent = 'Press Ctrl+C';
    }
  });
  row.append(box, copy);
  return row;
}

const NET_HUES = ['#7FB0C4', '#7A9B6E', '#C49A52', '#C06B62', '#9B8BC4', '#D3869B'];

function foundNetworks(ips, then) {
  const found = suggestNetworks(ips, Editor.entries('zones'));
  if (!found.length) { then(); return; }
  frame('connect');
  bodyEl.append(el('div', 'wiz-label', found.length === 1 ? 'We found a network' : `We found ${found.length} networks`),
    blurb('Your devices sit on these. Name them, add a VLAN if you use one, and untick any you do not want. ' +
      'This is a best guess from their addresses, and you can change it later.'));
  const rows = found.map((net) => {
    const row = el('div', 'wiz-net');
    const on = el('input', 'dsk-check');
    on.type = 'checkbox';
    on.checked = true;
    on.setAttribute('aria-label', `Add ${net.subnet}`);
    const name = el('input', 'dsk-input');
    name.value = net.name;
    name.setAttribute('aria-label', 'Network name');
    const subnet = el('input', 'dsk-input dsk-mono wiz-net-sub');
    subnet.value = net.subnet;
    subnet.setAttribute('aria-label', 'Subnet');
    const vlan = el('input', 'dsk-input');
    vlan.placeholder = 'VLAN';
    vlan.setAttribute('aria-label', 'VLAN, if it has one');
    row.append(on, name, subnet, vlan,
      el('div', 'wiz-net-n', `${net.count} device${net.count === 1 ? '' : 's'}`));
    bodyEl.append(row);
    return { net, on, name, subnet, vlan };
  });
  bar(gap(), button('Skip', '', then),
    button('Add them ›', 'go', async () => {
      const chosen = rows.filter((r) => r.on.checked);
      if (!chosen.length) { then(); return; }
      const ops = chosen.map((r, i) => ({
        op: 'insert', section: 'zones',
        body: {
          id: r.net.id,
          name: r.name.value.trim() || r.net.name,
          vlan: /^\d+$/.test(r.vlan.value.trim()) ? Number(r.vlan.value.trim()) : (r.vlan.value.trim() || '—'),
          subnet: r.subnet.value.trim() || r.net.subnet,
          hue: NET_HUES[i % NET_HUES.length],
          lore: 'Newly surveyed ground.',
          label_x: 20 + (i % 3) * 30,
          label_y: 20 + Math.floor(i / 3) * 30,
        },
      }));
      try {
        await Editor.apply(ops, 'networks read from an import');
        then();
      } catch (err) { fail(err); }
    }));
}

function pasteStep(kind) {
  const csv = kind === 'csv';
  const leases = kind === 'leases';
  frame('connect');
  bodyEl.append(el('div', 'wiz-label', csv ? 'Paste your device list' : leases ? 'Paste your router’s leases' : 'Paste your scan'),
    blurb(csv
      ? 'The first line is the header: <code>name,ip,kind,zone,role,url</code>. Only <code>name</code> is required. ' +
        'It is checked whole before anything is written, with the line number of every problem.'
      : leases
        ? LEASE_HELP.replace(/^Or your/, 'Your')
        : 'Run this on a machine inside the network, where you have the right to, then paste everything it prints. ' +
          'A ping sweep is enough; run it with <code>sudo</code> and nmap also names each device’s maker.'));
  if (kind === 'nmap') bodyEl.append(commandRow(scanCommand()));
  const area = el('textarea', 'dsk-input dsk-area dsk-mono');
  area.rows = 12;
  area.setAttribute('aria-label', 'Paste here');
  area.placeholder = csv
    ? 'name,ip,kind,zone,role,url\nGATEWAY,10.0.0.1,network,main,the way in,http://10.0.0.1\n'
    : leases
      ? 'lease 10.0.0.20 { … }   or   1792400000 aa:bb:cc:dd:ee:ff 10.0.0.20 nas *'
      : '<?xml version="1.0"?><nmaprun …>  (paste the whole output here)';
  bodyEl.append(area);
  bar(button('‹ Back', '', () => go('connect')), gap(),
    button('Read it ›', 'go', async () => {
      const text = area.value;
      if (!text.trim()) return;
      try {
        if (csv) {
          const { nodes } = await Editor.importCsv(text);
          foundNetworks(nodes.map((n) => n.ip), async () => {
            close();
            await reviewCsv(text);
          });
          return;
        }
        const res = leases ? await Editor.leases(text) : await Editor.scan(text);
        mem.survey = res.seen || 0;
        keep();
        A.showToast?.(leases ? `${res.seen} devices from ${res.format} leases, filed in THE SURVEY.`
          : `${res.seen} devices answered, filed in THE SURVEY.`);
        const { observed } = await Editor.discovery();
        foundNetworks(observed.filter((o) => o.undocumented && !o.ignored).map((o) => o.ip), () => go('connect'));
      } catch (err) { fail(err); }
    }));
}


STEP_DRAW.review = async function stepReview() {
  const mine = turn;
  frame('review');
  const status = blurb('Asking each connected system what it knows.');
  bodyEl.append(status);
  let systems = [];
  try { systems = (await readFacts()).systems.filter((s) => s.configured); } catch (err) { fail(err); }
  if (mine !== turn) return;
  const views = [];
  const silent = [];
  for (const sys of systems) {
    status.textContent = `Asking ${sys.name} what it knows.`;
    try {
      const view = await patient(() => Editor.review(sys.key), (text) => { status.textContent = text; });
      if (view.ok) views.push({ key: sys.key, name: sys.name, rows: view.rows || [], notes: view.notes || [], stamp: view.stamp });
      else silent.push(`${sys.name}: ${view.error || 'it did not answer.'}`);
    } catch (err) { silent.push(`${sys.name}: ${err.message}`); }
    if (mine !== turn) return;
  }
  const { rows, left } = mergeReviews(views);
  let only = 'all';

  const draw = () => {
    const t = reviewTally(rows);
    frame('review', `${t.all} found · ${t.charted} already on the map`);
    if (!systems.length) {
      bodyEl.append(el('div', 'dsk-notice',
        'Nothing is connected yet, so there is nothing to review. Go back to Connect, or carry on and add hosts by hand in the map editor.'));
    } else {
      bodyEl.append(blurb('Everything your sources know, as one list. A machine seen by two sources is one row. ' +
        'Untick anything you do not want on the map.'));
    }
    for (const line of silent) bodyEl.append(el('div', 'dsk-notice dsk-notice-warn', esc(line)));
    if (mem.survey) {
      bodyEl.append(el('div', 'dsk-notice', esc(`${plural(mem.survey, 'device', 'devices')} from a pasted scan or lease file ` +
        'wait in THE SURVEY, in RECORDS, to be gone through one by one.')));
    }
    if (rows.length) {
      const chips = el('div', 'wiz-chips');
      for (const [key, label] of [['all', `All · ${t.all}`], ['place', `Hosts · ${t.places}`], ['zone', `Networks · ${t.networks}`]]) {
        const chip = el('button', `wiz-chip${key === only ? ' on' : ''}`, esc(label));
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(key === only));
        chip.addEventListener('click', () => { only = key; draw(); });
        chips.append(chip);
      }
      bodyEl.append(chips);
      const table = el('table', 'wiz-table',
        '<thead><tr><th></th><th>Name</th><th>Kind</th><th>Address</th><th>Seen by</th><th>State</th></tr></thead>');
      const tb = el('tbody', '');
      for (const row of rows) {
        if (only !== 'all' && row.type !== only) continue;
        const ok = canTick(row);
        const state = row.status === 'charted' ? 'already on map'
          : row.note ? row.note : row.status === 'clash' ? 'differs from the map' : 'new';
        const tr = el('tr', ok ? '' : 'wiz-off',
          `<td><input type="checkbox" aria-label="Add ${esc(row.name)}"${row.ticked && ok ? ' checked' : ''}${ok ? '' : ' disabled'}></td>` +
          `<td>${esc(row.name)}</td>` +
          `<td class="wiz-dim">${esc(row.type === 'zone' ? 'network' : (row.detail || row.group || 'host'))}</td>` +
          `<td class="wiz-mono">${esc(row.ip || '')}</td>` +
          `<td>${row.seen.map((s) => `<span class="wiz-seen">${esc(s)}</span>`).join('')}</td>` +
          `<td class="wiz-mono wiz-state-${row.status === 'charted' ? 'on' : row.note || row.status === 'clash' ? 'warn' : 'new'}">${esc(state)}</td>`);
        tr.querySelector('input').addEventListener('change', (e) => {
          row.ticked = e.target.checked;
          add.textContent = addLabel();
          add.disabled = !reviewTally(rows).ticked;
        });
        tb.append(tr);
      }
      table.append(tb);
      const scroll = el('div', 'wiz-scroll');
      scroll.append(table);
      bodyEl.append(scroll);
      if (left) {
        bodyEl.append(el('div', 'wiz-mono wiz-dim', esc(`${plural(left, 'Wi-Fi client', 'Wi-Fi clients')} left out (phones and speakers). ` +
          'Add any you want from Settings, Connections, Review.')));
      }
    }
    const addLabel = () => `Add ${reviewTally(rows).ticked} to the map ›`;
    const add = button(addLabel(), 'go', () => land());
    add.disabled = !t.ticked;
    bar(button('‹ Back', '', () => go('connect')), gap(),
      button(rows.length ? 'Add none for now' : 'Skip', '', () => go('alerts')),
      ...(rows.length ? [add] : []));

    if (views.length) {
      const box = side('From your sources');
      box.append(el('div', 'wiz-side-h', 'From your sources'));
      const list = el('ul', 'wiz-plan');
      for (const view of views) {
        const places = view.rows.filter((r) => r.type === 'place').length;
        const nets = view.rows.filter((r) => r.type === 'zone').length;
        list.append(el('li', '', `<span>${esc(view.name)}</span><span class="wiz-mono">${esc(
          [nets ? plural(nets, 'network', 'networks') : '', plural(places, 'host', 'hosts')].filter(Boolean).join(' · '))}</span>`));
      }
      const noted = plan(mem.picked).noted;
      if (noted.length) list.append(el('li', 'wiz-dim', `<span>${esc(noted.map((c) => c.name).join(', '))}</span><span class="wiz-mono">not built yet</span>`));
      box.append(list);
      for (const view of views) for (const note of view.notes) box.append(el('p', 'wiz-hint', esc(`${view.name}: ${note}`)));
      box.append(el('p', 'wiz-hint', 'Each lands marked as not yet checked by a person. An import is one recorded ' +
        'change for each source, and RECORDS can undo each.'));
    }
  };

  const land = async () => {
    const want = shares(rows);
    frame('review');
    const say = blurb('Adding to the map.');
    bodyEl.append(say);
    const lines = el('div', 'wiz-landed');
    bodyEl.append(lines);
    let total = 0;
    let firstOne = true;
    for (const view of views) {
      const ids = want[view.key];
      if (!ids?.length) continue;
      try {
        let fresh = view;
        if (!firstOne) {
          say.textContent = `Reading ${view.name} again.`;
          const again = await patient(() => Editor.review(view.key), (text) => { say.textContent = text; });
          if (!again.ok) throw new Error(again.error || 'it did not answer.');
          fresh = { ...view, rows: again.rows || [], stamp: again.stamp };
        }
        firstOne = false;
        const picks = picksFor(fresh.rows, ids);
        if (!picks.length) { lines.append(el('div', 'dsk-notice', esc(`${view.name}: all of it is on the map already.`))); continue; }
        say.textContent = `Adding from ${view.name}.`;
        const result = await patient(() => Editor.importPicks(view.key, picks, fresh.stamp), (text) => { say.textContent = text; });
        const main = fresh.rows.filter((r) => picks.includes(r.key) && (r.type === 'place' || r.type === 'zone')).length;
        const rest = picks.length - main;
        total += main;
        const line = el('div', 'dsk-notice', esc(`${view.name}: added ${main}${rest ? `, with ${plural(rest, 'port or link', 'ports and links')}` : ''}. `));
        if (result.revision != null) {
          const after = Editor.stamp;
          const undo = button('Undo', '', async () => {
            undo.disabled = true;
            try {
              await Editor.revert(result.revision, after);
              line.textContent = `${view.name}: undone. The map is as it was before it.`;
            } catch (err) { undo.disabled = false; fail(err); }
          });
          line.append(undo);
        }
        lines.append(line);
      } catch (err) {
        lines.append(el('div', 'dsk-notice dsk-notice-bad', esc(`${view.name}: ${err.message} Nothing was added from it.`)));
      }
    }
    say.textContent = total
      ? 'Added. Each host is marked as not yet checked by a person; the map editor lists them.'
      : 'Nothing was added.';
    mem.done.review = `${total} added`;
    keep();
    bar(button('‹ Review again', '', () => go('review')), gap(), button('Next: alerts ›', 'go', () => go('alerts')));
  };

  draw();
};


STEP_DRAW.alerts = async function stepAlerts() {
  const mine = turn;
  frame('alerts');
  bodyEl.append(blurb('Reading how alerts are set up.'));
  await Alerts.read({ fresh: true });
  if (mine !== turn) return;
  const body = Alerts.ALERTS.body;
  const nav = () => bar(button('‹ Back', '', () => go('review')), gap(),
    button('Skip', '', () => go('finish')),
    button('Next: finish ›', 'go', () => {
      const n = Alerts.ALERTS.body?.doc.destinations.length || 0;
      mem.done.alerts = n ? plural(n, 'sender', 'senders') : 'none yet';
      go('finish');
    }));
  if (!body) {
    frame('alerts');
    bodyEl.append(el('div', 'dsk-notice dsk-notice-bad', esc(Alerts.ALERTS.error || 'The alerts could not be read.')));
    nav();
    return;
  }
  const dests = body.doc.destinations;
  frame('alerts', dests.length ? plural(dests.length, 'sender', 'senders') : 'no sender yet');
  const wrap = el('div', 'wiz-narrow');
  bodyEl.append(wrap);
  wrap.append(blurb('Where a down host is announced: ntfy, Discord, Gotify or a webhook. ' +
    'Which hosts raise an alert is set on each host, in NODES.'));
  if (!body.status.on) {
    wrap.append(el('div', 'wiz-needs',
      'Alerts are switched on in the deployment, not from this page. In .env set ATLAS_ALERTS=1 and list the ' +
      'hosts they may send to in ATLAS_ALERT_HOSTS (host:port, comma separated), then restart this Atlas. ' +
      'A sender can be added here after that.'));
    wrap.append(el('div', 'wiz-mono wiz-dim', '◐ .env + restart'));
    nav();
    return;
  }

  const say = resultLine(wrap);
  const tryIt = async (id, btn) => {
    btn.disabled = true;
    say('Sending a test.');
    const r = await Alerts.send(`${Alerts.API}/destinations/${encodeURIComponent(id)}/test`, {});
    btn.disabled = false;
    const sent = r.ok && r.body?.outcome === 'sent';
    say(sent ? 'The test was sent. Look for it where the sender delivers.'
      : `The test was not delivered: ${r.body?.why || r.why}`, sent ? 'good' : 'bad');
  };
  if (dests.length) {
    const list = el('ul', 'wiz-plan');
    for (const d of dests) {
      const li = el('li', '', `<span>${esc(d.name || d.id)} <span class="wiz-mono wiz-dim">${esc(d.kind)}</span></span>`);
      li.append(button('Send a test', '', (e) => tryIt(d.id, e.target)));
      list.append(li);
    }
    wrap.insertBefore(list, wrap.lastChild);
  }

  const kinds = Array.isArray(body.kinds) ? body.kinds : [];
  const form = el('div', 'wiz-form');
  const kindRow = el('label', 'wiz-field', '<span class="wiz-label">Kind</span>');
  const kindSel = el('select', 'dsk-input');
  kindSel.innerHTML = kinds.map((k) => `<option value="${esc(k.kind)}">${esc(k.label || k.kind)}</option>`).join('');
  kindRow.append(kindSel);
  const nameRow = el('label', 'wiz-field', '<span class="wiz-label">Name</span>');
  const nameIn = el('input', 'dsk-input');
  nameIn.maxLength = 60;
  nameIn.placeholder = 'what you call it, e.g. Lab alerts';
  nameRow.append(nameIn);
  const fieldBox = el('div', 'wiz-form');
  const drawFields = () => {
    fieldBox.innerHTML = '';
    const kind = kinds.find((k) => k.kind === kindSel.value);
    for (const f of kind?.fields || []) {
      const row = el('label', 'wiz-field', `<span class="wiz-label">${esc(tOr(f.label, f.text) || f.name)}</span>`);
      const input = el('input', 'dsk-input dsk-mono');
      input.dataset.name = f.name;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.placeholder = f.placeholder || '';
      row.append(input);
      if (f.type === 'secret-name') {
        row.append(el('span', 'wiz-hint', esc('A name, not the secret itself. The secret is kept in the deployment as ' +
          'ATLAS_ALERT_SECRET_<NAME>, or its _FILE. Leave it blank for a sender that needs none.')));
      } else if (f.hint) row.append(el('span', 'wiz-hint', esc(tOr(f.hint, f.hint_text))));
      fieldBox.append(row);
    }
  };
  kindSel.addEventListener('change', drawFields);
  drawFields();
  form.append(el('div', 'wiz-label', dests.length ? 'Add another sender' : 'Add a sender'), kindRow, nameRow, fieldBox);
  const add = button('Add this sender', 'go', async () => {
    const name = nameIn.value.trim();
    if (!name) { say('Give the sender a name.', 'bad'); return; }
    add.disabled = true;
    let id = '';
    const r = await Alerts.save((doc) => {
      id = destinationId(name, doc.destinations.map((d) => d.id));
      const made = { id, name, kind: kindSel.value, url: '', secret: null };
      for (const input of fieldBox.querySelectorAll('[data-name]')) {
        if (input.dataset.name in made) made[input.dataset.name] = input.value.trim() || (input.dataset.name === 'secret' ? null : '');
      }
      doc.destinations.push(made);
    });
    add.disabled = false;
    if (!r.ok) { say((r.body?.problems || [r.why]).join(' '), 'bad'); return; }
    A.showToast?.(`${name} is added. Send it a test.`);
    stepAlerts();
  });
  const acts = el('div', 'wiz-side-two');
  acts.append(add);
  form.append(acts);
  wrap.insertBefore(form, wrap.lastChild);
  nav();
};


const SIGNIN = { local: 'local accounts', ldap: 'your directory (LDAP)', oidc: 'single sign-on (OIDC)' };

function tokenButton(label, name, ask, out, run) {
  return button(label, '', async (e) => {
    if (!name.value.trim()) { name.focus(); return; }
    if (CFG.AUTH.canSignOut) {
      askProof(ask, { title: label, go: 'Create', run });
      return;
    }
    e.target.disabled = true;
    try { await run(); }
    catch (err) { out.hidden = false; out.textContent = err.message; }
    finally { e.target.disabled = false; }
  });
}

STEP_DRAW.finish = async function stepFinish() {
  const mine = turn;
  const charted = Editor.entries('nodes').length;
  frame('finish', plural(charted, 'host charted', 'hosts charted'));
  bodyEl.append(blurb(charted
    ? 'The map is charted. These make it safe to share and keep it live. Each is optional.'
    : 'Nothing is on the map yet, and that is fine: the map editor is where hosts are added by hand. ' +
      'These make an Atlas safe to share and keep it live. Each is optional.'));
  const grid = el('div', 'wiz-finish');
  bodyEl.append(grid);
  const card = (title, line, state, ...acts) => {
    const box = el('div', 'wiz-fin',
      `<span class="wiz-fin-t">${esc(title)}</span><span class="wiz-fin-l">${esc(line)}</span>` +
      `<span class="wiz-mono wiz-fin-s">${esc(state)}</span>`);
    if (acts.length) { const row = el('div', 'wiz-side-two'); row.append(...acts); box.append(row); }
    grid.append(box);
    return box;
  };
  const toSettings = () => { close(); A.openSettings?.(); };

  const auth = CFG.AUTH || {};
  const how = auth.mode === 'hub' ? 'the Hub signs people in'
    : auth.mode === 'standalone' ? 'no sign-in: anyone who can reach this Atlas reads it'
      : `${SIGNIN[auth.source] || 'local accounts'}${auth.mfa ? ' · with a second factor' : ''}`;
  card('Sign-in',
    'Local accounts with a one-time code work as they are. A directory (LDAPS) is set in Settings, Directory. ' +
    'Single sign-on (Entra ID, Authentik, any OIDC provider) is set in .env, then a restart.',
    `${auth.source === 'oidc' || auth.source === 'ldap' ? '●' : '○'} ${how}`,
    button('Open Settings', '', toSettings));

  const relay = facts.systems.find((s) => s.relay);
  card('The relay',
    'Reads what sits inside your network (Hyper-V, NetBox, scans, health) and sends it out. Nothing listens. ' +
    'Create a relay token under Settings, Connections (or cli.py token-issue with ATLAS_MULTI_SITE=1).',
    relay?.configured ? '● a relay has reported' : '○ no relay has reported · relay + restart');

  const tokenCard = card('Let tools read Atlas',
    'A read-only API token, for a script or the MCP server of an AI assistant on your network.',
    'asking…');
  const tokenState = tokenCard.querySelector('.wiz-fin-s');
  try {
    const tok = await Editor.tokens();
    if (mine !== turn) return;
    const access = tok.access || { on: true };
    const n = (tok.tokens || []).filter((t) => t.profile !== 'relay' && t.profile !== 'packages').length;
    tokenState.textContent = !access.on
      ? `○ agent access is off${access.locked ? ', and locked by the deployment' : ''}`
      : n ? `● ${plural(n, 'token', 'tokens')}` : '○ no tokens';
    const row = el('div', 'wiz-side-two');
    if (access.on) {
      const name = el('input', 'dsk-input');
      name.placeholder = 'what is it for?';
      name.maxLength = 64;
      name.setAttribute('aria-label', 'What the token is for');
      const out = el('div', 'wiz-token');
      out.hidden = true;
      const ask = el('div', 'wiz-ask');
      row.append(name, tokenButton('Make a token', name, ask, out, async (proof) => {
        const made = await Editor.issueToken(name.value.trim(), tok.default_days ?? null, proof);
        out.hidden = false;
        out.innerHTML = 'Copy this now. It will not be shown again. It is read-only and refused from outside the local network.' +
          `<pre class="wiz-mono">${esc(made.secret)}</pre>`;
        tokenState.textContent = `● ${plural(n + 1, 'token', 'tokens')}`;
        name.value = '';
      }));
      tokenCard.append(row, ask, out);
    } else {
      row.append(button('Open Settings', '', toSettings));
      tokenCard.append(row);
    }
  } catch { tokenState.textContent = 'could not be read'; }

  await threatsCard(card, mine);
  if (mine !== turn) return;

  const noted = plan(mem.picked).noted;
  if (noted.length) {
    bodyEl.append(el('div', 'wiz-noted',
      `<span class="wiz-side-h">Noted for later</span><span>${esc(noted.map((c) => c.name).join(', '))}. ` +
      'Not built yet; this browser remembers that you run them.</span>'));
  }
  bar(button('‹ Back', '', () => go('alerts')), gap(),
    button('Finish later', '', close),
    button('Open the map ›', 'go', () => {
      mem.done.finish = 'done';
      mem.step = 'name';
      keep();
      openTheMap();
    }));
};

async function threatsCard(card, mine) {
  const box = card('THREATS · each machine\u2019s packages',
    'Each machine sends its package list once a day with a token of its own, which reads nothing. ' +
    'Make one for a machine here, then paste the setup lines on that machine.',
    'asking…');
  const state = box.querySelector('.wiz-fin-s');
  let read = null;
  let made = 0;
  try {
    const [r, tok] = await Promise.all([
      Editor.threats(7).catch(() => null),
      Editor.tokens()]);
    if (mine !== turn) return;
    read = r;
    made = (tok.tokens || []).filter((t) => t.profile === 'packages').length;
  } catch {   }
  if (mine !== turn) return;
  const places = read?.summary?.places;
  let tokens = plural(made, 'packages token', 'packages tokens');
  state.textContent = !read ? 'could not be read'
    : !read.enabled ? `○ off · ATLAS_THREATS=1 in .env, then a restart · ${tokens}`
      : `● on · ${places?.expected ? `${places.reporting} of ${places.expected} machines report` : 'nothing reported yet'} · ${tokens}`;
  if (!read) return;
  const row = el('div', 'wiz-side-two');
  const name = el('input', 'dsk-input');
  name.placeholder = 'which machine?';
  name.maxLength = 64;
  name.setAttribute('aria-label', 'Which machine the token is for');
  const out = el('div', 'wiz-token');
  out.hidden = true;
  const ask = el('div', 'wiz-ask');
  row.append(name, tokenButton('Make a packages token', name, ask, out, async (proof) => {
    const fresh = await Editor.issuePackagesToken(`Threats · ${name.value.trim()}`, null, proof);
    const base = new URL('api/v2/mcp', document.baseURI).href;
    const lines = setups('', 'packages', base, new URL('api/v2/signals', document.baseURI).href);
    out.hidden = false;
    out.innerHTML = 'Copy this now. It will not be shown again. It belongs to the first machine that reports with it.' +
      `<pre class="wiz-mono">${esc(fresh.secret)}</pre>` +
      (read.enabled ? '' : '<div class="wiz-needs">THREATS is off: the machine\u2019s reports are refused until ATLAS_THREATS=1 and a restart.</div>') +
      Object.values(lines).map((l) => `<details class="wiz-setup"><summary class="wiz-side-h">${esc(l.name)} · ${esc(l.lang)}</summary>` +
        `<div class="wiz-fin-l">${esc(l.note)}</div><pre class="wiz-mono">${esc(l.text)}</pre></details>`).join('');
    made += 1;
    const now = plural(made, 'packages token', 'packages tokens');
    state.textContent = state.textContent.replace(tokens, now);
    tokens = now;
    name.value = '';
  }));
  box.append(row, ask, out);
}

export const OPEN_EDITOR = 'atlas.setup.editor';
function openTheMap() {
  const picture = (Editor.data?.meta?.ground === 'picture') && !Editor.data?.meta?.map_image;
  const at = picture ? 'pictures' : 'table';
  close();
  if (document.body.dataset.seeded !== '1') {
    try { sessionStorage.setItem(OPEN_EDITOR, at); } catch {   }
    location.reload();
    return;
  }
  A.closeAllScenes?.();
  if (A.VIEW !== 'map') A.setView?.('map');
  if (!openMapEditorAt(at)) A.showToast?.('Setup is done. The map editor is under the pencil, on a wider screen.');
}


export async function openWizard({ ground = '' } = {}) {
  if (!root) return;
  firstGround = ground === 'world' || ground === 'picture' ? ground : '';
  if (!Editor.loaded) {
    try { await Editor.load(); } catch { return; }
  }
  if (!Editor.writable()) {
    A.showToast?.('This Atlas is read-only — there is nothing to set up here.');
    return;
  }
  let kept = '';
  try { kept = localStorage.getItem(REMEMBER) || ''; } catch { kept = ''; }
  mem = remembered(kept);
  beginFrom = [];
  try {
    const list = await Editor.starters();
    if (list.empty) beginFrom = (list.starters || []).filter((s) => s.readable);
  } catch {   }
  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  focusDialog(root, () => go(firstGround ? 'name' : mem.step));
}

export function close() {
  if (!root) return;
  for (const ask of root.querySelectorAll('.wiz-ask')) ask.textContent = '';
  for (const box of root.querySelectorAll('.wiz-token')) { box.hidden = true; box.textContent = ''; }
  restoreFocus(root);
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
}

export function buildWizard() {
  root = $('wizard');
  if (!root) return;
  bodyEl = $('wiz-body');
  stepEl = $('wiz-steps');
  sideEl = $('wiz-side');
  countEl = $('wiz-count');
  $('wiz-close')?.addEventListener('click', close);
  $('wiz-later')?.addEventListener('click', close);
}
