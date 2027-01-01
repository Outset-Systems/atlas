
import { A, CFG, $, esc, getJSON } from './config.js';
import { bindNote, fromWords, kindNote, readLine, readsHead, sectionWentThrough, setups } from './connections-model.js';
import { post, reviewSystem } from './connection-review.js';
import { folds } from './fold.js';

const SOURCE = { file: 'saved', env: 'deployment', default: 'default' };
const LIFETIME = (d) => (d ? `${d} days` : 'never expires');

let issued = '';
let issuedKind = '';
let issuedId = '';

function forgetIssued() {
  issued = ''; issuedKind = ''; issuedId = '';
  const box = document.getElementById('con-fresh');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  for (const code of document.querySelectorAll('#sp-connections .con-code')) code.textContent = '';
}
addEventListener('atlas:settings', (e) => { if (!e.detail?.open) forgetIssued(); });
let kind = 'full';
let tab = 'local';
const FIRST_TAB = { full: 'local', cloud: 'claude', relay: 'relay', packages: 'linux' };

const endpoint = () => new URL('api/v2/mcp', document.baseURI).href;
const readUrl = () => new URL('api/v2/signals', document.baseURI).href;

function lifeOptions(tok) {
  const p = (tok.profiles && tok.profiles[kind]) || { lifetimes: tok.lifetimes, default_days: tok.default_days };
  return p.lifetimes.map((d) =>
    `<option value="${d ?? ''}"${d === p.default_days ? ' selected' : ''}>${LIFETIME(d)}</option>`).join('');
}

const F = folds('tokens');

function tokenRow(t) {
  const when = (t.last_used ? `last used ${esc(t.last_used)}` : 'not used yet') +
    (t.profile === 'packages' ? ` · ${t.host ? `sends for ${esc(t.host)} only` : 'not yet tied to a machine'}` : '');
  const ends = t.expired ? 'expired' : t.expires ? `expires ${esc(t.expires)}` : 'never expires';
  const view = t.profile === 'relay' ? 'relay, sends only' : t.profile === 'packages' ? 'packages, sends only' : t.profile === 'cloud' ? 'cloud view'
    : t.untyped ? 'full view, made before tokens had a kind' : 'full view';
  const key = `token:${t.id}`;
  const first = false;
  return `<div class="con-tok${F.shut(key, first, 'con-shut')}" data-fold-box data-fold-class="con-shut">
    <div class="con-token${t.expired ? ' con-dead' : ''}" ${F.head(key, first, t.name)}>
      <span class="ldg-fold" aria-hidden="true">▾</span>
      <span class="con-name">${esc(t.name)}</span>
      <span class="dir-src">${view}</span>
      <span class="con-meta con-ends">${ends}</span>
    </div>
    <div class="con-tok-more">
      <div class="con-token-acts">
        <span class="con-meta">${when} · ${esc(fromWords(t.networks))}</span>
        <button class="sp-btn" type="button" data-reads="${esc(t.id)}" data-name="${esc(t.name)}" aria-expanded="false">What it read</button>
        <button class="sp-btn sp-btn-warn" type="button" data-revoke="${esc(t.id)}" data-name="${esc(t.name)}">Revoke</button>
      </div>
      <div class="acct-note" data-reads-for="${esc(t.id)}" hidden></div>
    </div>
  </div>`;
}

const SENDS_ONLY = new Set(['relay', 'packages']);
function accessHTML(access, count) {
  const kept = count
    ? ` The reading ${count === 1 ? 'token below is' : `${count} tokens below are`} kept, and refused until it is on again.`
    : '';
  const senders = ' Relay and package-list tokens only send, so they still work, and can still be made below.';
  if (access.on) {
    return `<div class="con-access con-access-on">
        <span><strong>Agent access is on.</strong> A tool that holds a token can read this map.</span>
        <button class="sp-btn sp-btn-warn" type="button" id="con-access" data-on="0">Turn off</button>
      </div>`;
  }
  if (access.locked) {
    return `<div class="con-access">
        <span><strong>Agent access is off, and locked.</strong> This deployment sets
          <code>ATLAS_AGENT_API=0</code>, so it can only be turned on there.${kept}${senders}</span>
      </div>`;
  }
  return `<div class="con-access">
      <span><strong>Agent access is off.</strong> No tool can read this map: every reading token is refused
        and the MCP address answers "not found".${kept}${senders}</span>
      <button class="sp-btn sp-btn-go" type="button" id="con-access" data-on="1">Turn on</button>
    </div>`;
}

function setupHTML() {
  const all = setups(issuedKind === kind ? issued : '', kind, endpoint(), readUrl());
  if (!all[tab]) tab = FIRST_TAB[kind];
  const s = all[tab];
  const tabs = Object.entries(all).map(([k, v]) =>
    `<button class="con-tab${k === tab ? ' on' : ''}" type="button" role="tab" aria-selected="${k === tab}" data-tab="${k}">${esc(v.name)}</button>`).join('');
  return `<div class="con-tabs" role="tablist" aria-label="Set up a tool">${tabs}</div>
    <div class="con-lang">${esc(s.lang)}</div>
    <pre class="con-code" id="con-code">${esc(s.text)}</pre>
    <div class="sp-actions"><button class="sp-btn" type="button" id="con-copy">Copy</button></div>
    <div class="acct-note">${esc(s.note)}</div>`;
}

function systemCard(sys) {
  const rows = sys.fields.map((f) => {
    if (f.kind === 'insecure') {
      return `<label class="con-check"><input type="checkbox" data-key="${esc(f.key)}"${f.value === '1' ? ' checked' : ''}>
        ${esc(f.label)} <span class="con-meta">(skip the certificate check)</span></label>`;
    }
    if (f.kind === 'select') {
      const chip = SOURCE[f.source] || '';
      const opts = (f.options || []).map((o) =>
        `<option value="${esc(o.value)}"${(f.value || (f.options[0] && f.options[0].value)) === o.value ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
      return `<label class="dir-row" data-field-key="${esc(f.key)}">
        <span class="dir-label">${esc(f.label)}<span class="dir-src">${esc(chip)}</span></span>
        <select class="dir-input" data-key="${esc(f.key)}">${opts}</select>
      </label>`;
    }
    if (f.kind === 'targets') {
      const chip = SOURCE[f.source] || '';
      return `<label class="dir-row" data-field-key="${esc(f.key)}">
        <span class="dir-label">${esc(f.label)}<span class="dir-src">${esc(chip)}</span></span>
        <textarea class="dir-input dsk-mono" rows="2" data-key="${esc(f.key)}" placeholder="${esc(f.hint)}" autocomplete="off" spellcheck="false">${esc(f.value)}</textarea>
      </label>`;
    }
    const secret = f.kind === 'secret';
    const hint = secret ? (f.set ? 'leave blank to keep the stored one' : 'not set') : f.hint;
    const chip = secret ? (f.set ? 'kept' : 'unset') : (SOURCE[f.source] || '');
    return `<label class="dir-row" data-field-key="${esc(f.key)}">
        <span class="dir-label">${esc(f.label)}<span class="dir-src">${esc(chip)}</span></span>
        <input class="dir-input" data-key="${esc(f.key)}"${secret ? ' type="password" data-secret="1" autocomplete="new-password"' : ' autocomplete="off"'}
               value="${secret ? '' : esc(f.value)}" placeholder="${esc(hint)}" spellcheck="false">
      </label>`;
  }).join('');
  const snmpNote = sys.key === 'snmp'
    ? '<div class="acct-note" data-snmp-warn hidden></div>' : '';
  const lockNote = sys.locked
    ? `<div class="acct-note">${esc(sys.lock_reason || 'Locked off by the deployment.')}</div>` : '';
  let lookHTML = '';
  if (sys.look) {
    const lk = sys.look;
    const chip = lk.locked ? 'locked' : (SOURCE[lk.source] || '');
    let note = '';
    if (lk.locked) {
      note = '<div class="acct-note">Scheduled looks are locked off by <code>ATLAS_SCHEDULED_LOOKS=0</code> in the deployment.</div>';
    } else if (lk.last) {
      if (lk.last.running_since) {
        note = `<div class="acct-note">Still running since ${esc(lk.last.running_since)}.</div>`;
      } else if (lk.last.ok && lk.last.at) {
        note = `<div class="acct-note">Last scheduled look: ${esc(lk.last.at)} · ok.</div>`;
      } else if (lk.last.error) {
        note = `<div class="acct-note">Last scheduled look failed: ${esc(lk.last.error)}</div>`;
      }
    }
    lookHTML = `<label class="dir-row">
        <span class="dir-label">Scheduled look (minutes)<span class="dir-src">${esc(chip)}</span></span>
        <input class="dir-input" data-key="${esc(lk.key)}" autocomplete="off" spellcheck="false"
               value="${lk.minutes ? esc(String(lk.minutes)) : ''}" placeholder="off (15–10080)"${lk.locked ? ' disabled' : ''}>
      </label>${note}`;
  }
  const state = sys.relay ? (sys.configured ? 'reported by a relay' : 'no relay has reported')
    : (sys.configured ? 'set up' : 'not set up');
  const idle = sys.locked ? (sys.lock_reason || 'Locked off by the deployment')
    : sys.relay ? 'A relay has to report first'
      : (sys.key === 'snmp' ? 'Save at least one device and credential first' : 'Save a URL and credential first');
  const looks = sys.asks_only ? '' : `
        <button class="sp-btn" type="button" data-sys-test="${esc(sys.key)}"${sys.locked ? ' disabled' : ''}>${sys.relay ? 'Check' : 'Test'}</button>
        <button class="sp-btn" type="button" data-sys-review="${esc(sys.key)}"${sys.configured && !sys.locked ? '' : ` disabled title="${esc(idle)}"`}>Review</button>`;
  return `<details class="con-system" data-system="${esc(sys.key)}"${sys.configured ? ' open' : ''}>
      <summary><span class="ldg-fold" aria-hidden="true">▾</span><span class="con-name">${esc(sys.name)}</span>
        <span class="con-meta">${state} · ${esc(sys.about)}</span></summary>
      <div class="acct-note">${esc(sys.credential)}</div>
      ${sys.note ? `<div class="acct-note">${esc(sys.note)}</div>` : ''}
      ${lockNote}
      ${rows}
      ${snmpNote}
      ${lookHTML}
      <div class="sp-actions">${looks}
        ${sys.relay ? '' : `<button class="sp-btn sp-btn-go" type="button" data-sys-save="${esc(sys.key)}">Save</button>`}
      </div>
      <div class="dir-result" data-sys-result="${esc(sys.key)}"></div>
      <div class="con-review" data-review="${esc(sys.key)}" hidden></div>
    </details>`;
}

function systemValues(card) {
  const out = {};
  for (const input of card.querySelectorAll('[data-key]')) {
    out[input.dataset.key] = input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value.trim();
  }
  return out;
}

async function testSystem(key, card, box, btn) {
  box.className = 'dir-result';
  box.textContent = 'Asking…';
  btn.disabled = true;
  try {
    const { j } = await post('api/v2/admin/connections/test', { key, settings: systemValues(card) });
    box.className = 'dir-result ' + (j.ok ? 'dir-ok' : 'dir-bad');
    box.textContent = j.ok ? j.detail : (j.error || 'It did not answer.');
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = 'It did not answer.';
  } finally {
    btn.disabled = false;
  }
}

async function saveSystem(card, box, btn, redraw) {
  const { r, j } = await post('api/v2/admin/integrations', { settings: systemValues(card) }, { button: btn });
  if (!r.ok) {
    box.className = 'dir-result dir-bad';
    box.textContent = j.error || 'Could not save.';
    return;
  }
  const read = await redraw();
  const fresh = document.querySelector(`[data-sys-result="${card.dataset.system}"]`);
  if (fresh) { fresh.className = 'dir-result dir-ok'; fresh.textContent = sectionWentThrough('Saved.', read); }
}

function wireSetup(el) {
  for (const b of el.querySelectorAll('[data-tab]')) {
    b.addEventListener('click', () => {
      tab = b.dataset.tab;
      $('con-setup').innerHTML = setupHTML();
      wireSetup(el);
    });
  }
  $('con-copy')?.addEventListener('click', async (e) => {
    const text = $('con-code')?.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      e.target.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents($('con-code'));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      e.target.textContent = 'Press Ctrl+C';
    }
  });
}

const freshHTML = () => `Copy this now. It will not be shown again.
       <pre class="con-code">${esc(issued)}</pre>`;

function showIssued(el) {
  if (!issued) return;
  const box = $('con-fresh');
  box.hidden = false;
  box.innerHTML = freshHTML();
  $('con-setup').innerHTML = setupHTML();
  wireSetup(el);
}

export async function renderConnections(askProof, after = false) {
  const redraw = () => renderConnections(askProof, true);
  const el = $('sp-connections');
  if (!el) return;
  el.hidden = !CFG.AUTH.admin;
  if (el.hidden) return;
  let tok, con;
  try {
    [tok, con] = await Promise.all([getJSON('api/v2/admin/tokens'), getJSON('api/v2/admin/connections')]);
  } catch {
    if (!after) { el.hidden = true; return false; }
    showIssued(el);
    return false;
  }

  const access = tok.access || { on: true, locked: false };
  const pick = (value, label, hint) =>
    `<label class="con-check"><input type="radio" name="con-kind" value="${value}"${kind === value ? ' checked' : ''}>
       ${label} <span class="con-meta">${hint}</span></label>`;
  if (!access.on && !SENDS_ONLY.has(kind)) { kind = 'packages'; tab = FIRST_TAB[kind]; }
  const making = `<div class="con-kinds" role="radiogroup" aria-label="What the token is for">
       ${access.on ? pick('full', 'A local model or a script', 'full view, stays on your network') : ''}
       ${access.on ? pick('cloud', 'A cloud AI tool', 'reduced view, 30 days at most') : ''}
       ${pick('relay', 'A relay on another network', 'sends only, reads nothing')}
       ${pick('packages', 'A machine\u2019s package list', 'sends only, for THREATS')}
     </div>
     <div class="acct-note" id="con-kind-note">${esc(kindNote(tok, kind))}</div>
     <label class="con-check"><input type="checkbox" id="con-lan" checked>
       Only from the local network <span class="con-meta">refused from anywhere else</span></label>
     <div class="acct-note">${esc(bindNote(tok.you))}</div>
     <div class="dir-test">
       <input class="dir-input" id="con-name" placeholder="what is it for?" maxlength="64" autocomplete="off">
       <select class="dir-input con-life" id="con-life" aria-label="Lifetime">${lifeOptions(tok)}</select>
       <button class="sp-btn sp-btn-go" type="button" id="con-issue">Create</button>
     </div>
     <div class="con-ask" id="con-issue-ask"></div>
     <div class="dir-result" id="con-result"></div>
     <div id="con-setup">${setupHTML()}</div>`;
  el.innerHTML =
    `<button class="sp-sub" type="button">CONNECTIONS <span class="sp-sub-plain">· AI tools, scripts and other systems</span></button>
     <div class="sp-sec-body">
     <div class="sp-sub-h">Let a tool read this map</div>
     <div class="acct-note">A token is read-only and sees no more than a viewer with no groups: no accounts,
       no tripwires, no restricted hosts. <em>A cloud tool sends what it reads to its model's vendor,
       so say which kind of tool a token is for.</em> A local model keeps the map here.</div>
     ${accessHTML(access, tok.tokens.filter((t) => !SENDS_ONLY.has(t.profile)).length)}
     <div class="con-ask" id="con-access-ask"></div>
     <div id="con-fresh" class="con-fresh" ${issued ? '' : 'hidden'}>${freshHTML()}</div>
     <div class="con-tokens" id="con-tokens">${tok.tokens.map((t) => tokenRow(t)).join('') || '<div class="acct-note">No tokens yet.</div>'}</div>
     ${making}
     <div class="sp-sub-h">Let this Atlas read a system</div>
     <div class="acct-note">Test makes one or two read-only calls and reports what it found. Review lists
       what the system knows, using what is saved here, and you tick what to add to the map. A scheduled
       look, if you give an inventory system an interval, only reads and never changes the map. Use each
       system's read-only credential.</div>
     ${con.systems.map(systemCard).join('')}
     </div>`;

  wireSetup(el);
  F.wire($('con-tokens'));
  function refused(proof, message) {
    if (proof) throw new Error(message);
    const box = $('con-result');
    box.className = 'dir-result dir-bad';
    box.textContent = message;
  }
  async function redrawn(done) {
    if (await redraw()) return;
    const box = $('con-result');
    box.className = 'dir-result dir-ok';
    box.textContent = sectionWentThrough(done, false);
  }
  $('con-access')?.addEventListener('click', (e) => {
    const on = e.target.dataset.on === '1';
    if (!on && !confirm('Turn agent access off? Every tool reading this map stops at once. Tokens are kept.')) return;
    const run = async (proof) => {
      const { r, j } = await post('api/v2/admin/tokens/access', { on, ...proof }, { button: e.target });
      if (!r.ok) return refused(proof, j.error || 'Could not change agent access.');
      if (!on) forgetIssued();
      await redrawn(on ? 'Agent access is on.' : 'Agent access is off.');
    };
    if (on && CFG.AUTH.canSignOut) {
      askProof($('con-access-ask'), { title: 'Turn on agent access', go: 'Turn on', run });
    } else {
      run();
    }
  });
  for (const radio of el.querySelectorAll('input[name="con-kind"]')) {
    radio.addEventListener('change', () => {
      kind = radio.value;
      tab = FIRST_TAB[kind];
      $('con-kind-note').textContent = kindNote(tok, kind);
      $('con-life').innerHTML = lifeOptions(tok);
      $('con-setup').innerHTML = setupHTML();
      wireSetup(el);
    });
  }
  async function issue(proof) {
    const days = $('con-life').value;
    const { r, j } = await post('api/v2/admin/tokens',
      { name: $('con-name').value, days: days ? Number(days) : null, profile: kind,
        networks: $('con-lan').checked ? 'lan' : null, ...proof }, { button: $('con-issue') });
    if (!r.ok) return refused(proof, j.error || 'Could not create a token.');
    issued = j.secret;
    issuedKind = j.token?.profile || kind;
    issuedId = j.token?.id || '';
    await redrawn('The token was made. Copy it now, above: it will not be shown again.');
  }
  $('con-issue')?.addEventListener('click', () => {
    if (CFG.AUTH.canSignOut) {
      askProof($('con-issue-ask'), { title: 'Create a token', go: 'Create', run: issue });
    } else {
      issue();
    }
  });
  for (const b of el.querySelectorAll('[data-reads]')) {
    b.addEventListener('click', async () => {
      const box = el.querySelector(`[data-reads-for="${CSS.escape(b.dataset.reads)}"]`);
      if (!box.hidden) { box.hidden = true; b.setAttribute('aria-expanded', 'false'); return; }
      box.hidden = false;
      b.setAttribute('aria-expanded', 'true');
      box.textContent = 'Reading the log…';
      try {
        const j = await getJSON(`api/v2/admin/tokens/reads?token=${encodeURIComponent(b.dataset.reads)}&limit=50`);
        box.innerHTML = `${esc(readsHead(j.reads, j.keep_days, b.dataset.name))}
          ${j.reads.length ? `<pre class="con-code">${j.reads.map((row) => esc(readLine(row))).join('\n')}</pre>` : ''}`;
      } catch { box.textContent = 'The log could not be read.'; }
    });
  }
  for (const b of el.querySelectorAll('[data-revoke]')) {
    b.addEventListener('click', async () => {
      if (!confirm(`Revoke "${b.dataset.name}"? Anything using it stops at once.`)) return;
      const { r, j } = await post(`api/v2/admin/tokens/${encodeURIComponent(b.dataset.revoke)}`, undefined,
        { method: 'DELETE', button: b });
      if (!r.ok) {
        const box = $('con-result');
        box.className = 'dir-result dir-bad';
        box.textContent = j.error || 'Could not revoke that token.';
        return;
      }
      if (issuedId && b.dataset.revoke === issuedId) forgetIssued();
      await redrawn('The token was revoked.');
    });
  }
  for (const card of el.querySelectorAll('[data-system]')) {
    const key = card.dataset.system;
    const box = card.querySelector('[data-sys-result]');
    card.querySelector('[data-sys-test]')?.addEventListener('click', (e) => testSystem(key, card, box, e.target));
    card.querySelector('[data-sys-save]')?.addEventListener('click', (e) => saveSystem(card, box, e.target, redraw));
    card.querySelector('[data-sys-review]')?.addEventListener('click', (e) => reviewSystem(key, card, box, e.target));
    if (key === 'snmp') {
      const syncSnmp = () => {
        const ver = card.querySelector('[data-key="ATLAS_SNMP_VERSION"]')?.value || 'v3';
        const priv = card.querySelector('[data-key="ATLAS_SNMP_PRIV_PROTO"]')?.value || 'aes128';
        const v2c = ver === 'v2c';
        for (const k of ['ATLAS_SNMP_USER', 'ATLAS_SNMP_AUTH_PROTO', 'ATLAS_SNMP_AUTH_PASS', 'ATLAS_SNMP_PRIV_PROTO']) {
          const row = card.querySelector(`[data-field-key="${k}"]`);
          if (row) row.hidden = v2c;
        }
        const privRow = card.querySelector('[data-field-key="ATLAS_SNMP_PRIV_PASS"]');
        if (privRow) privRow.hidden = v2c || priv === 'none';
        const commRow = card.querySelector('[data-field-key="ATLAS_SNMP_COMMUNITY"]');
        if (commRow) commRow.hidden = !v2c;
        const warn = card.querySelector('[data-snmp-warn]');
        if (warn) {
          if (v2c) {
            warn.textContent = 'SNMPv2c sends its community string in clear text on the wire. Use SNMPv3 whenever the device supports it.';
            warn.hidden = false;
          } else if (priv === 'none') {
            warn.textContent = 'Without privacy, SNMPv3 readings cross the network in clear.';
            warn.hidden = false;
          } else {
            warn.textContent = '';
            warn.hidden = true;
          }
        }
      };
      syncSnmp();
      card.querySelector('[data-key="ATLAS_SNMP_VERSION"]')?.addEventListener('change', syncSnmp);
      card.querySelector('[data-key="ATLAS_SNMP_PRIV_PROTO"]')?.addEventListener('change', syncSnmp);
    }
  }
  A.applySettingsFolds?.();
  return true;
}
