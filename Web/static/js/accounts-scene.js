
import { A, $, esc, zoneById, FALLBACK_HUE, getJSON } from './config.js';
import { makeScene } from './scene.js';
import { folds } from './fold.js';
import { opensAtFirst } from './fold-model.js';
import { sceneShell, nodeDetail } from './scene-shell.js';
import { expectedPlaces } from './reporting-model.js';
import { stateHTML, accountsState } from './scene-state-model.js';
import { turningOffHTML } from './turning-off-model.js';
import { foldOpen } from './turning-off.js';
import { signInOf, signInWord, unusedCount } from './sign-in-model.js';

let listEl, headEl;
const F = folds('accounts');

const SIGN_INS = 'api/v2/admin/activity/sign-ins';
const SIGN_INS_MS = 5 * 60 * 1000;
let signIns = null;
let signInsAt = 0;
let signInsAsking = false;
async function askSignIns() {
  if (signInsAsking || Date.now() - signInsAt < SIGN_INS_MS) return;
  signInsAsking = true;
  try { signIns = await getJSON(SIGN_INS); } catch { signIns = null; }
  signInsAt = Date.now();
  signInsAsking = false;
  build();
}

const SUDO = {
  nopasswd: { rank: 0, cls: 'acc-nopass', word: 'sudo · no password' },
  password: { rank: 1, cls: 'acc-sudo', word: 'sudo' },
  none: { rank: 2, cls: 'acc-plain', word: 'no sudo' },
};
const SUDO_UNKNOWN = { rank: 1.5, cls: 'acc-unknown', word: 'sudo not charted' };

const SOURCE_WORD = {
  local: 'local', domain: 'directory', service: 'service', agent: 'agent',
};

const sudoOf = (a) => SUDO[a && a.sudo] || (a && a.sudo ? SUDO_UNKNOWN : SUDO.none);

function hosts() {
  return expectedPlaces(A.DATA.nodes);
}

function accountHTML(a, node) {
  const s = sudoOf(a);
  const seen = signInWord(signInOf(node.id, a, signIns, node.accounts), signIns);
  const groups = (a.groups || []).filter(Boolean);
  return `<div class="acc-row ${s.cls}" data-key="${esc(`${node.id}|${a.name || ''}`)}" tabindex="0">
    <span class="acc-name">${esc(a.name || '—')}
      <i class="acc-src">${esc(SOURCE_WORD[a.source] || a.source || 'local')}</i></span>
    <span class="acc-mid">
      <span class="acc-sudo">${esc(s.word)}</span>
      ${groups.length
        ? `<span class="acc-groups">${groups.map((g) =>
            `<span class="acc-group">${esc(g)}</span>`).join('')}</span>`
        : ''}
      ${a.note ? `<span class="acc-note">${esc(a.note)}</span>` : ''}
      ${seen ? `<span class="acc-seen">${esc(seen)}</span>` : ''}
    </span>
  </div>`;
}

function build() {
  if (!listEl) return;
  const all = hosts();
  const charted = (A.DATA.nodes || []).filter((n) => Array.isArray(n.accounts) && n.accounts.length);
  const surveyed = all.filter((n) => charted.includes(n)).length;
  const accounts = charted.flatMap((n) => n.accounts);
  const loud = accounts.filter((a) => sudoOf(a) === SUDO.nopasswd).length;
  const unused = unusedCount(charted, signIns);
  if (charted.length) askSignIns();

  const stateEl = $('acc-state');
  if (stateEl) stateEl.innerHTML = stateHTML(accountsState(surveyed, all.length));
  if (headEl) {
    if (!charted.length) {
      headEl.innerHTML =
        `<span class="rt-waiting">nothing charted yet — `
        + `${all.length} place${all.length === 1 ? '' : 's'} could hold a roster</span>`;
    } else {
      const gap = all.length - surveyed;
      headEl.innerHTML = (loud
        ? `<span class="rt-alarm">${loud} account${loud === 1 ? '' : 's'} `
          + `elevate${loud === 1 ? 's' : ''} without a password</span>`
        : `<span class="rt-calm">none elevates without a password</span>`)
        + (gap ? `<span class="rt-waiting"> · ${gap} not yet charted</span>` : '')
        + (unused ? `<span class="rt-waiting"> · ${unused} with no SSH sign-in in ${signIns?.days || 30} days</span>` : '');
    }
  }

  const blocks = charted
    .map((n) => ({
      node: n,
      loud: n.accounts.filter((a) => sudoOf(a) === SUDO.nopasswd).length,
      rows: n.accounts.slice().sort((a, z) => sudoOf(a).rank - sudoOf(z).rank
        || String(a.name || '').localeCompare(String(z.name || ''))),
    }))
    .sort((a, z) => z.loud - a.loud || a.node.name.localeCompare(z.node.name));

  const bar = blocks.length > 1
    ? `<div class="fold-bar"><button type="button" class="dsk-btn dsk-btn-sm" data-fold-all="open">Open all</button>
        <button type="button" class="dsk-btn dsk-btn-sm" data-fold-all="shut">Shut all</button></div>`
    : '';
  listEl.innerHTML = bar + blocks.map(({ node, rows, loud: n }) => {
    const hue = zoneById(node.zone)?.hue || FALLBACK_HUE;
    const key = `place:${node.id}`;
    const first = opensAtFirst(n, blocks.length);
    return `<div class="ldg-block${F.shut(key, first)}" data-fold-box style="--z-hue:${esc(hue)}">
      <div class="ldg-zhead" ${F.head(key, first, `${node.name}'s accounts`)}>
        <span class="ldg-fold" aria-hidden="true">▾</span>
        <span class="ldg-zname">${esc(node.name)}</span>
        <span class="ldg-zsub">${esc(node.role || '')}</span>
        <span class="ldg-zcount">${rows.length} account${rows.length === 1 ? '' : 's'}${
          n ? ` · <b class="acc-flag">${n} silent</b>` : ''}</span>
      </div>
      ${rows.map((a) => accountHTML(a, node)).join('')}
    </div>`;
  }).join('') || `<div class="ldg-note">no accounts charted — add them in the map editor,
    on each place's own form. Chart the posture, never a credential.</div>`;
  listEl.insertAdjacentHTML('beforeend', turningOffHTML('accounts', false, foldOpen('accounts')));
}

const scene = makeScene({ id: 'accounts', closeId: 'acc-close', build: () => build() });
const { open, close } = scene;
A.openAccounts = open;
A.closeAccounts = close;

function describeAccount(row) {
  const [id, ...rest] = row.dataset.key.split('|');
  const name = rest.join('|');
  const node = (A.DATA.nodes || []).find((n) => n.id === id);
  const a = node?.accounts?.find((x) => (x.name || '') === name);
  if (!a) return null;
  const s = sudoOf(a);
  const tone = { 'acc-nopass': 'down', 'acc-sudo': 'degraded', 'acc-plain': 'healthy' }[s.cls] || '';
  const d = nodeDetail(id) || { actions: [] };
  return {
    ...d,
    kicker: `ACCOUNT · ON ${node.name.toUpperCase()}`,
    name: a.name || '—', state: tone, stateWord: s.word,
    role: `${SOURCE_WORD[a.source] || a.source || 'local'} account`, lore: a.note || '',
    facts: [['Host', node.name], ['Elevates', s.word], ['Source', SOURCE_WORD[a.source] || a.source || 'local'],
      ['Groups', (a.groups || []).filter(Boolean).join(', ') || 'none'],
      ['Last SSH sign-in', signInWord(signInOf(id, a, signIns, node.accounts), signIns)]],
    lists: [{ title: `Others on ${node.name}`, items: node.accounts.filter((x) => x !== a).map((x) => ({ name: x.name || '—', sub: sudoOf(x).word })) }],
    actions: d.actions.filter((x) => !x.main),
  };
}

A.buildAccountsScene = function buildAccountsScene() {
  if (!scene.mount()) return;
  listEl = $('acc-list');
  headEl = $('acc-head');
  F.wire(listEl);
  sceneShell($('accounts'), { rows: '.acc-row[data-key]', describe: describeAccount, allLabel: 'Every place', hint: 'Pick an account to see what it may do.' });
};
