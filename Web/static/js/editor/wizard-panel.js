
import { A, $, esc } from '../config.js';
import { restoreFocus } from '../scene.js';
import Editor from './store.js';
import { makeEl as el } from './form.js';
import { GROUPS, STATE_WORDS, stateOf, withSource } from './wizard-model.js';

let root, bodyEl, stepEl, sideEl, countEl;
export { root, bodyEl, stepEl, sideEl, countEl };
export let facts = { systems: [], settings: {}, sources: [] };


export function button(label, kind, onClick) {
  const btn = el('button', `dsk-btn${kind ? ' dsk-btn-' + kind : ''}`, esc(label));
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

export function bar(...buttons) {
  const row = el('div', 'wiz-bar');
  row.append(...buttons);
  bodyEl.append(row);
  return row;
}
export const gap = () => el('span', 'wiz-gap');

export function fail(err, host = bodyEl) {
  host.querySelector(':scope > .dsk-notice-bad')?.remove();
  const box = el('div', 'dsk-notice dsk-notice-bad', esc(err.message || String(err)));
  for (const problem of err.problems || []) {
    if (problem !== err.message) box.append(el('div', 'dsk-dim', esc(problem)));
  }
  host.prepend(box);
}

export function resultLine(host) {
  const line = el('div', 'wiz-result');
  line.setAttribute('role', 'status');
  host.append(line);
  return (text, cls = '') => { line.className = `wiz-result${cls ? ' ' + cls : ''}`; line.textContent = text; };
}

export function side(label) {
  sideEl.innerHTML = '';
  sideEl.hidden = label === null;
  root.classList.toggle('wiz-two', label === null);
  if (label !== null) sideEl.setAttribute('aria-label', label);
  return sideEl;
}

export const blurb = (text) => el('p', 'wiz-blurb', text);

export function bare(heading) {
  stepEl.innerHTML = '<div class="wiz-steps-h">Guided setup</div>';
  bodyEl.innerHTML = '';
  countEl.textContent = '';
  side(null);
  bodyEl.append(el('div', 'wiz-head-step', `<h2 class="wiz-h">${esc(heading)}</h2>`));
  return bodyEl;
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


export async function readFacts() {
  const [con, int] = await Promise.all([Editor.connections(), Editor.integrations()]);
  facts = { systems: con.systems || [], settings: int.settings || {}, sources: int.sources || [] };
  return facts;
}

export const DOT = { connected: '●', idle: '○', waiting: '◐', env: '◐', later: '' };

export function drawSource(c, again, away) {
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
