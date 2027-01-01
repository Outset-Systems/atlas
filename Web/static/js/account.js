
import { A, CFG, $, esc, themeText, WRITE_HEADERS, postJSON, readJSON, getJSON } from './config.js';
import { renderConnections } from './connections.js';
import { sectionWentThrough } from './connections-model.js';

function renderAccount() {
  const el = $('sp-account');
  if (!el) return;
  const a = CFG.AUTH || {};
  if (!a.mode || a.mode === 'standalone') { el.hidden = true; return; }
  el.hidden = false;
  const who = esc(a.user || 'unknown');
  const via = a.session === 'hub' ? 'VIA THE HUB'
            : a.source === 'ldap' ? 'VIA AD'
            : a.source === 'oidc' ? 'VIA SSO'
            : a.source === 'local' ? 'LOCAL ACCOUNT'
            : '';
  const badges = [
    a.admin ? '<span class="acct-badge">ADMIN</span>' : '',
    via ? `<span class="acct-badge acct-badge-quiet">${via}</span>` : '',
    a.mode === 'accounts' && a.mfa ? '<span class="acct-badge acct-badge-quiet">MFA</span>' : '',
  ].join('');
  const note = a.canSignOut
    ? (a.mfa ? 'Two-factor sign-in is on for this account.'
       : a.passkeyCount && a.mfaRequired ? 'This account signs in with a passkey (two factors in one).'
       : a.passkeyCount ? 'This account has a passkey; its password still signs in on its own. Turn on two-factor to cover the password too.'
       : 'Two-factor sign-in is off for this account.')
    : `Signed in through ${themeText('hub_name', 'the Hub')}. Sign out there.`;
  const hubOut = CFG.HUB_URL
    ? `<a class="sp-btn" href="${esc(CFG.HUB_URL)}/logout">Sign out at the Hub</a>` : '';
  const doors = !a.canSignOut
    ? hubOut + (a.mode === 'hybrid'
        ? `<a class="sp-btn" href="auth/login">Sign in to the Atlas</a>` : '')
    : '';
  const otherDoor = doors ? `<div class="sp-actions">${doors}</div>` : '';
  const picker = a.canSignOut
    ? `<div class="acct-emblems" id="acct-emblems">` +
      EMBLEMS.map(e => `<button class="acct-emb${a.emblem === e ? ' on' : ''}" data-emblem="${e}">${e}</button>`).join('') +
      `<button class="acct-emb acct-emb-clear${a.emblem ? '' : ' on'}" data-emblem="" title="No emblem">·</button>` +
      `</div>`
    : '';
  const signin = a.canSignOut ? signInList(a) : '';
  el.innerHTML =
    `<button class="sp-sub" type="button">ACCOUNT <span class="sp-sub-plain">· your sign-in</span></button>
     <div class="sp-sec-body">
     <div class="acct-row">${a.emblem ? `<span class="acct-worn">${esc(a.emblem)}</span>` : ''}<span class="acct-name">${who}</span>${badges}</div>
     <div class="acct-note">${note}</div>` + picker + signin +
    (a.canSignOut
      ? `<div class="sp-actions"><button class="sp-btn sp-btn-warn" id="acct-signout">Sign out</button>` +
        `<button class="sp-btn sp-btn-warn" id="acct-signout-all" type="button" title="Ends every session of this account, in every browser, this one too">Sign out everywhere</button></div>`
      : otherDoor) +
    `</div>`;
  if (a.canSignOut) $('acct-signout')?.addEventListener('click', signOut);
  $('acct-signout-all')?.addEventListener('click', signOutEverywhere);
  $('acct-signin')?.addEventListener('click', signInPress);
  paintEnrolment();
  if ($('pk-list')) loadPasskeys();
  $('acct-emblems')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.acct-emb');
    if (!btn) return;
    try {
      const j = await authPost('api/v2/auth/me/emblem', { emblem: btn.dataset.emblem });
      CFG.AUTH.emblem = j.emblem;
      const row = el.querySelector('.acct-row');
      let worn = row.querySelector('.acct-worn');
      if (j.emblem && !worn) {
        worn = document.createElement('span');
        worn.className = 'acct-worn';
        row.prepend(worn);
      }
      if (worn) { worn.textContent = j.emblem; worn.hidden = !j.emblem; }
      for (const b of el.querySelectorAll('.acct-emb')) {
        b.classList.toggle('on', b.dataset.emblem === j.emblem);
      }
    } catch (err) { A.showToast?.(err.message || 'the mark did not take'); }
  });
  paintAccountState();
  A.applySettingsFolds?.();
}

function paintAccountState() {
  const a = CFG.AUTH || {};
  const n = a.passkeyCount || 0;
  const keys = n ? `${n} passkey${n > 1 ? 's' : ''}` : '';
  const text = !a.canSignOut ? `through ${themeText('hub_name', 'the Hub')}`
    : a.source === 'ldap' ? 'directory account'
    : a.source === 'oidc' ? 'single sign-on'
    : ['password', a.mfa ? 'two-factor' : '', keys].filter(Boolean).join(' · ');
  const covered = a.canSignOut && (a.mfa || (n && a.mfaRequired));
  A.setSettingsRowState?.('sp-account', text, covered ? 'up' : '');
}


const pkOffered = (a) => a.source === 'local' && a.passkeys;

function signInList(a) {
  const line = (k, small, btn) =>
    `<div class="sgn-line"><span class="sgn-k">${k}${small ? `<small>${small}</small>` : ''}</span>${btn || ''}</div>`;
  const press = (act, label, cls = '') => `<button class="sp-btn ${cls}" type="button" data-sgn="${act}">${label}</button>`;
  const password = a.source === 'local' ? line('Password', '', press('password', 'Change'))
    : line('Password', a.source === 'oidc' ? 'kept by your single sign-on' : 'kept by your directory', '');
  const totp = a.mfa
    ? line('Authenticator app', a.mfaRequired ? 'on, and required on this Atlas' : 'on: a code is asked at every password sign-in',
           a.mfaRequired ? '' : press('mfa-off', 'Turn off', 'sp-btn-warn'))
    : line('Authenticator app', a.source === 'local' ? 'off: the password signs in on its own' : 'off', press('mfa-on', 'Turn on', 'sp-btn-go'));
  const keys = pkOffered(a)
    ? `<div id="pk-list"><div class="sp-hint">…</div></div>` +
      line('', '', `<button class="sp-btn" type="button" data-sgn="pk-add" id="pk-add">Add a passkey</button>`) +
      `<div class="sp-hint" id="pk-where" hidden>Passkeys work at ${esc(a.passkeyHost || '')} only. Open the Atlas there to add one.</div>`
    : '';
  return `<div class="sgn" id="acct-signin">${password}${totp}${keys}` +
    `<div id="acct-ask"></div><div id="acct-enrol"></div></div>`;
}

export function askProof(host, { title, fields = [], go, warn, code = CFG.AUTH.mfa, run }) {
  if (!host) return;
  const sso = CFG.AUTH.source === 'oidc';
  host.innerHTML =
    `<form class="sgn-ask" autocomplete="off">
       <div class="sgn-ask-t">${esc(title)}</div>
       ${fields.map((f) => `<input class="dir-input" name="${f.name}" type="${f.type || 'text'}" placeholder="${esc(f.label)}"
            aria-label="${esc(f.label)}" autocomplete="${f.auto || 'off'}" ${f.max ? `maxlength="${f.max}"` : ''} spellcheck="false">`).join('')}
       ${sso ? '<a class="sp-btn" href="auth/oidc/start?reauth=1&amp;next=/">Sign in again first</a>' : `<input class="dir-input" name="current" type="password" placeholder="your current password" aria-label="Your current password" autocomplete="current-password">`}
       ${code ? `<input class="dir-input" name="code" inputmode="numeric" placeholder="authenticator code" aria-label="Authenticator code" autocomplete="one-time-code">` : ''}
       <div class="sp-actions"><button class="sp-btn ${warn ? 'sp-btn-warn' : 'sp-btn-go'}" type="submit">${esc(go)}</button>
         <button class="sp-btn" type="button" data-ask-cancel>Cancel</button></div>
       <div class="dir-result" role="status"></div>
     </form>`;
  const form = host.firstElementChild;
  const say = form.querySelector('.dir-result');
  form.querySelector('[data-ask-cancel]').addEventListener('click', () => { host.innerHTML = ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = Object.fromEntries([...form.querySelectorAll('input[name]')].map((f) => [f.name, f.value]));
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      await run(values);
      if (host.firstElementChild === form) host.innerHTML = '';
    } catch (err) {
      say.className = 'dir-result dir-bad';
      say.textContent = err.message || 'That was refused.';
      btn.disabled = false;
    }
  });
  form.querySelector('input')?.focus();
}

addEventListener('atlas:settings', (e) => {
  if (e.detail?.open) return;
  for (const host of document.querySelectorAll('#acct-ask, #dir-ask, #sp-users .usr-ask, #sp-connections .con-ask')) host.innerHTML = '';
});

function signInPress(e) {
  const btn = e.target.closest('[data-sgn]');
  if (!btn) return;
  const host = $('acct-ask');
  const act = btn.dataset.sgn;
  if (act === 'password') {
    askProof(host, {
      title: 'Change your password', go: 'Change password', code: false,
      fields: [{ name: 'new', label: 'new password', type: 'password', auto: 'new-password' },
               { name: 'again', label: 'new password, again', type: 'password', auto: 'new-password' }],
      run: changePassword,
    });
  } else if (act === 'mfa-on') {
    askProof(host, { title: 'Turn on the authenticator app', go: 'Continue', run: beginEnrolment });
  } else if (act === 'mfa-off') {
    askProof(host, { title: 'Turn off the authenticator app', go: 'Turn off', warn: true, run: turnOffAuthenticator });
  } else if (act === 'pk-add') {
    askProof(host, {
      title: 'Add a passkey', go: 'Add a passkey',
      fields: [{ name: 'name', label: 'a name for it (laptop, phone)', max: 64 }],
      run: addPasskey,
    });
  } else if (act === 'pk-remove') {
    askProof(host, {
      title: `Remove the passkey ${btn.dataset.name || ''}`.trim(), go: 'Remove', warn: true,
      run: (v) => removePasskey(Number(btn.dataset.id), v),
    });
  }
}

async function changePassword({ current, new: next, again }) {
  if (!current || !next) throw new Error('Both the current and the new password are needed.');
  if (next !== again) throw new Error('The new passwords do not match.');
  const r = await authPost('api/v2/auth/password', { current, new: next });
  const gone = (r && r.passkeysRemoved) || 0;
  A.showToast?.(gone ? `Password changed. ${gone === 1 ? 'Your passkey was' : gone + ' passkeys were'} removed; add ${gone === 1 ? 'it' : 'them'} again.`
                     : 'Password changed.');
  if (r && r.mfaSetupRequired) { location.href = 'auth/login?step=enroll'; return; }
  if (gone) loadPasskeys();
}

const enrolment = { pending: null, codes: null };

async function beginEnrolment({ current, code }) {
  const r = await authPost('api/v2/auth/mfa/setup', { current, code });
  enrolment.pending = { secret: r.secret, qr: r.qr_svg };
  enrolment.codes = null;
  paintEnrolment();
}

function paintEnrolment() {
  const host = $('acct-enrol');
  if (!host) return;
  if (enrolment.codes) {
    host.innerHTML =
      `<div class="sgn-ask"><div class="sgn-ask-t">Keep these backup codes</div>
         <div class="sp-hint">Each signs you in once if the authenticator is lost. They are shown this once.</div>
         <div class="sgn-codes">${enrolment.codes.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
         <div class="sp-actions"><button class="sp-btn sp-btn-go" type="button" id="sgn-codes-done">I have saved them</button></div></div>`;
    $('sgn-codes-done').addEventListener('click', () => { enrolment.codes = null; paintEnrolment(); });
    return;
  }
  if (!enrolment.pending) { host.innerHTML = ''; return; }
  host.innerHTML =
    `<form class="sgn-ask" autocomplete="off"><div class="sgn-ask-t">Scan this with your authenticator app</div>
       <div class="sgn-qr">${enrolment.pending.qr}</div>
       <div class="sp-hint">Or type the key: <span class="sgn-secret">${esc(enrolment.pending.secret)}</span></div>
       <input class="dir-input" name="code" inputmode="numeric" placeholder="the code it shows" aria-label="The code the authenticator shows" autocomplete="one-time-code">
       <div class="sp-actions"><button class="sp-btn sp-btn-go" type="submit">Confirm</button>
         <button class="sp-btn" type="button" id="sgn-enrol-cancel">Cancel</button></div>
       <div class="dir-result" role="status"></div></form>`;
  const form = host.firstElementChild;
  $('sgn-enrol-cancel').addEventListener('click', () => { enrolment.pending = null; paintEnrolment(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const say = form.querySelector('.dir-result');
    try {
      const r = await authPost('api/v2/auth/mfa/confirm', { code: form.elements.code.value });
      enrolment.pending = null;
      enrolment.codes = r.backup_codes || [];
      CFG.AUTH.mfa = true;
      renderAccount();
    } catch (err) {
      say.className = 'dir-result dir-bad';
      say.textContent = err.message || 'That code was refused.';
    }
  });
}

async function turnOffAuthenticator({ current, code }) {
  await authPost('api/v2/auth/mfa/disable', { current, code });
  CFG.AUTH.mfa = false;
  A.showToast?.('The authenticator app is off. Other sessions of this account have ended.');
  renderAccount();
}


async function passkeyKit() {
  await import('./passkey.js');
  return window.AtlasPasskey;
}

async function loadPasskeys() {
  const box = $('pk-list');
  if (!box) return;
  const kit = await passkeyKit().catch(() => null);
  const here = !!(kit && kit.supported(CFG.AUTH.passkeyHost));
  if ($('pk-add')) $('pk-add').disabled = !here;
  if ($('pk-where')) $('pk-where').hidden = here;
  let keys = [];
  try { keys = (await authApi('api/v2/auth/passkey/list')).passkeys || []; }
  catch { box.innerHTML = `<div class="sp-hint">The passkeys could not be loaded.</div>`; return; }
  CFG.AUTH.passkeyCount = keys.length;
  paintAccountState();
  box.innerHTML = keys.length
    ? keys.map((k) =>
        `<div class="sgn-line"><span class="sgn-k">Passkey · ${esc(k.name || 'unnamed')}` +
        `<small title="${esc(k.created || '')}${k.last_used ? ' · used ' + esc(k.last_used) : ''}">added ${esc(stampLocal(k.created).slice(0, 10))}` +
        `${k.last_used ? ` · used ${esc(stampLocal(k.last_used).slice(0, 10))}` : ' · never used'}</small></span>` +
        `<button class="sp-btn sp-btn-warn" type="button" data-sgn="pk-remove" data-id="${Number(k.id)}" data-name="${esc(k.name || '')}">Remove</button></div>`).join('')
    : `<div class="sp-hint">No passkeys yet. A passkey signs you in with this device's fingerprint, face or PIN, and needs no password or code.</div>`;
}

async function addPasskey({ current, code, name }) {
  const kit = await passkeyKit();
  try {
    const opts = await authPost('api/v2/auth/passkey/register/options', { current, code, name: (name || '').trim() });
    const credential = await kit.register(opts);
    await authPost('api/v2/auth/passkey/register/verify', { credential });
  } catch (err) {
    throw new Error(kit.reason ? kit.reason(err) : (err.message || 'the passkey was not added'));
  }
  A.showToast?.('Passkey added.');
  loadPasskeys();
}

async function removePasskey(id, { current, code }) {
  await authPost('api/v2/auth/passkey/remove', { current, code, id });
  A.showToast?.('Passkey removed. Other sessions of this account have ended.');
  loadPasskeys();
}


const EMBLEMS = ['🗡','🛡','🏹','🪄','🧭','🗺','⚗','🔥','🌙','⭐','🍄','👁'];

const hubNamedAdminHint =
  `<div class="sp-hint">You are signed in through ${esc(themeText('hub_name', 'the Hub'))}. Managing accounts needs ` +
  `an Atlas sign-in: <a href="auth/login">sign in to the Atlas directly</a>.</div>`;

function authAdminPosture() {
  const a = CFG.AUTH;
  if (!a.admin || (a.mode !== 'accounts' && a.mode !== 'hybrid')) return 'hide';
  return a.canSignOut ? 'full' : 'hub-named';
}

async function authApi(path, opts) {
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'refused');
  return j;
}

const authPost = (path, payload) => authApi(path, {
  method: 'POST',
  headers: WRITE_HEADERS,
  body: JSON.stringify(payload || {}),
});

function adminSection(id, title, plain, load) {
  const el = $(id);
  if (!el) return;
  const posture = authAdminPosture();
  el.hidden = posture === 'hide';
  if (el.hidden) return;
  el.innerHTML =
    `<button class="sp-sub" type="button">${title} <span class="sp-sub-plain">\u00b7 ${plain}</span></button>` +
    `<div class="sp-sec-body">` +
    (posture === 'hub-named' ? hubNamedAdminHint : `<div class="sp-hint">\u2026</div>`) +
    `</div>`;
  el._load = posture === 'full' ? load : null;
  A.applySettingsFolds?.();
  if (el._load && !el.classList.contains('closed')) { const f = el._load; el._load = null; f(); }
}

const sectionBody = (id) => $(id)?.querySelector('.sp-sec-body');

async function loadUsers() {
  const body = sectionBody('sp-users');
  if (!body) return;
  let users = [];
  try { users = (await authApi('api/v2/auth/users')).users || []; }
  catch { body.innerHTML = `<div class="sp-hint">The user list could not be loaded.</div>`; return; }
  const me = CFG.AUTH.user;
  const rows = users.map((u) => {
    const chips =
      (u.is_admin ? `<span class="acct-badge">ADMIN</span>` : '') +
      `<span class="acct-badge acct-badge-quiet">${u.source === 'ldap' ? 'AD' : u.source === 'oidc' ? 'SSO' : 'LOCAL'}</span>` +
      (u.mfa_enabled ? `<span class="acct-badge acct-badge-quiet">MFA</span>` : '') +
      (u.passkeys ? `<span class="acct-badge acct-badge-quiet">PASSKEY${u.passkeys > 1 ? 'S' : ''}</span>` : '');
    const self = u.username === me;
    const local = u.source !== 'ldap' && u.source !== 'oidc';
    const name = esc(u.username);
    const acts = self ? `<span class="usr-self">you</span>` :
      `<button class="sp-btn usr-manage" type="button" aria-expanded="false">Manage ▾</button>`;
    const menu = self ? '' :
      `<div class="usr-menu" hidden>` +
      `<button class="sp-btn usr-act" data-u="${name}" data-act="active" data-on="${u.active ? 0 : 1}">${u.active ? 'Block' : 'Unblock'}</button>` +
      (local ? `<button class="sp-btn usr-act" data-u="${name}" data-act="admin" data-on="${u.is_admin ? 0 : 1}">${u.is_admin ? 'Demote' : 'Make admin'}</button>` : '') +
      (u.mfa_enabled || u.passkeys ? `<button class="sp-btn usr-act" data-u="${name}" data-act="reset-mfa">Reset MFA</button>` : '') +
      (local ? `<button class="sp-btn usr-act" data-u="${name}" data-act="password">Set password</button>` : '') +
      `<button class="sp-btn sp-btn-warn usr-act" data-u="${name}" data-act="delete">Delete</button>` +
      `<div class="usr-ask"></div></div>`;
    return `<div class="usr-row${u.active ? '' : ' usr-blocked'}">` +
      `<div class="usr-id">${u.emblem ? `<span class="acct-worn">${esc(u.emblem)}</span>` : ''}` +
      `<span class="usr-name">${name}</span>${chips}</div>` +
      `<div class="usr-acts">${acts}</div>${menu}</div>`;
  }).join('');
  body.innerHTML = rows +
    `<div class="usr-new">` +
      `<input class="dir-input" id="usr-new-name" placeholder="username" autocomplete="off" spellcheck="false">` +
      `<input class="dir-input" id="usr-new-pass" type="password" placeholder="password" autocomplete="new-password">` +
      `<label class="usr-new-admin"><input type="checkbox" id="usr-new-admin"> admin</label>` +
      `<button class="sp-btn sp-btn-go" id="usr-create">Create</button>` +
    `</div><div class="usr-ask" id="usr-new-ask"></div>` +
    `<div class="sp-hint">Local accounts only. Directory users sign in with their directory ` +
    `password and appear here after their first sign-in. A blocked user cannot sign in either way.</div>`;
  body.querySelectorAll('.usr-manage').forEach((b) => b.addEventListener('click', () => {
    const menu = b.closest('.usr-row').querySelector('.usr-menu');
    menu.hidden = !menu.hidden;
    b.setAttribute('aria-expanded', String(!menu.hidden));
  }));
  body.querySelectorAll('.usr-act').forEach((b) => b.addEventListener('click', async () => {
    const u = b.dataset.u, act = b.dataset.act;
    const path = `api/v2/auth/users/${encodeURIComponent(u)}`;
    if (act === 'password') {
      askProof(b.closest('.usr-menu').querySelector('.usr-ask'), {
        title: `Set a new password for ${u}`, go: 'Set password',
        fields: [{ name: 'new', label: `new password for ${u}`, type: 'password', auto: 'new-password' }],
        run: async ({ current, code, new: next }) => {
          const r = await authPost(`${path}/password`, { current, code, new: next });
          const gone = r.passkeysRemoved || 0;
          A.showToast?.(`${u} has a new password, and is signed out everywhere.` + (gone ? ` ${gone === 1 ? 'Its passkey was' : 'Its passkeys were'} removed.` : ''));
          loadUsers(); refreshSigninsIfOpen();
        },
      });
      return;
    }
    const on = b.dataset.on === '1';
    const what = {
      active: on ? [`Unblock ${u}`, 'Unblock'] : [`Block ${u}: it cannot sign in, and its sessions end`, 'Block', true],
      admin: on ? [`Make ${u} an admin`, 'Make admin'] : [`Take admin from ${u}`, 'Demote', true],
      'reset-mfa': [`Reset ${u}'s authenticator and passkeys`, 'Reset MFA', true],
      delete: [`Delete ${u}. This cannot be undone.`, `Delete ${u}`, true],
    }[act];
    askProof(b.closest('.usr-menu').querySelector('.usr-ask'), {
      title: what[0], go: what[1], warn: what[2],
      run: async ({ current, code }) => {
        const proof = JSON.stringify({ current, code, on });
        await authApi(`${path}/${act}`, { method: 'POST', headers: WRITE_HEADERS, body: proof });
        loadUsers(); refreshSigninsIfOpen();
      },
    });
  }));
  $('usr-create')?.addEventListener('click', () => {
    const username = $('usr-new-name').value.trim(), password = $('usr-new-pass').value, is_admin = $('usr-new-admin').checked;
    askProof($('usr-new-ask'), {
      title: `Create ${username || 'the account'}${is_admin ? ' as an admin' : ''}`, go: 'Create',
      run: async ({ current, code }) => {
        await authPost('api/v2/auth/users', { username, password, is_admin, current, code });
        A.showToast?.('The account is written.');
        loadUsers(); refreshSigninsIfOpen();
      },
    });
  });
}

function stampLocal(iso) {
  const raw = (iso || '').trim();
  if (!raw) return '';
  const d = new Date(raw);
  if (isNaN(d)) return raw.replace('T', ' ');
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
         `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const AUD_KINDS = [
  ['all', 'aud_all', 'All'],
  ['changes', 'aud_changes', 'Sign-ins and changes'],
  ['failed', 'aud_failed', 'Failed sign-ins'],
];
let audKind = 'all';

async function loadSignins() {
  const body = sectionBody('sp-signins');
  if (!body) return;
  const asked = audKind;
  const tabs = `<div class="con-tabs" role="tablist" aria-label="${esc(themeText('aud_kinds', 'Which rows to show'))}">` +
    AUD_KINDS.map(([k, key, word]) =>
      `<button class="con-tab${k === audKind ? ' on' : ''}" type="button" role="tab" aria-selected="${k === audKind}" data-aud="${k}">${esc(themeText(key, word))}</button>`).join('') +
    `</div>`;
  const draw = (html) => {
    const held = body.contains(document.activeElement) && document.activeElement.matches('.con-tab');
    body.innerHTML = html;
    if (held) body.querySelector('.con-tab.on')?.focus();
    for (const b of body.querySelectorAll('[data-aud]')) {
      b.addEventListener('click', () => { audKind = b.dataset.aud; loadSignins(); });
    }
  };
  let events = [];
  const side = asked === 'all' ? '' : `&kind=${asked}`;
  try { events = (await authApi('api/v2/auth/audit?limit=60' + side)).events || []; }
  catch {
    if (asked === audKind) draw(tabs + `<div class="sp-hint">Sign-in history could not be loaded.</div>`);
    return;
  }
  if (asked !== audKind) return;
  const rows = events.map((e) =>
    `<div class="aud-row${/fail|locked|denied|refused/.test(e.event) ? ' aud-bad' : ''}">` +
    `<span class="aud-ts" title="${esc(e.ts || '')}">${esc(stampLocal(e.ts))}</span>` +
    `<span class="aud-ev">${esc(e.event)}</span>` +
    `<span class="aud-who">${esc(e.username || '')}</span>` +
    `<span class="aud-ip">${esc(e.ip || '')}</span></div>`).join('');
  draw(tabs + `<div class="aud-list">` +
    (rows || `<div class="sp-hint">Nothing recorded yet.</div>`) + `</div>`);
}

function refreshSigninsIfOpen() {
  const el = $('sp-signins');
  if (el && !el.hidden && !el.classList.contains('closed') && !el._load) loadSignins();
}

function renderUsers() { adminSection('sp-users', 'USERS', 'who can sign in', loadUsers); }
function renderSignins() { adminSection('sp-signins', 'SIGN-IN HISTORY', 'recent attempts', loadSignins); }

function renderSettingsSections() {
  renderAccount();
  renderUsers();
  renderSignins();
  renderDirectory();
  renderConnections(askProof);
  const integrations = readIntegrations();
  renderSources(integrations);
  renderRealm(integrations);
  renderDeployment();
}

const REALM_FIELDS = [
  ['HUB_URL', 'Hub URL', 'https://hub.example.com'],
  ['ATLAS_SCROLL_ROOT', 'Docs folder (removed from document paths)', '/srv/docs/'],
  ['ATLAS_BEAT_TOKEN', 'Heartbeat token (scheduled jobs send it)', ''],
  ['ATLAS_EMBED_HOSTS', 'Embedding: extra sites the map may show', 'https://host:port https://other'],
  ['ATLAS_EMBED_SERVICES', 'Embedding: show the map\u2019s own services (1 on, 0 off)', '1'],
  ['ATLAS_EMBED_PROBE', 'Embedding: check a service allows it first (1 on, 0 off)', '1'],
  ['ATLAS_WHOIS', 'Whois: let viewers ask public registries (1 on, 0 off)', '1'],
];

async function readIntegrations() {
  if (!CFG.AUTH.admin) return null;
  try { return await getJSON('api/v2/admin/integrations'); } catch { return null; }
}

async function renderRealm(pending = readIntegrations()) {
  const el = $('sp-realm');
  if (!el) return;
  el.hidden = !CFG.AUTH.admin;
  if (el.hidden) return;
  const cfg = await pending;
  if (!cfg) { el.hidden = true; return; }
  const rows = settingsRows(REALM_FIELDS, cfg, 'token');
  el.innerHTML =
    `<button class="sp-sub" type="button">LAB SETTINGS <span class="sp-sub-plain">· Hub, docs, heartbeats</span></button>
     <div class="sp-sec-body">
     <div class="acct-note">The Hub link, the folder removed from document paths, the token scheduled jobs
       send with their heartbeats, and which sites the map may show inside itself.
       Leave a field blank to use the deployment value.</div>
     ${rows}
     <div class="sp-actions"><button class="sp-btn sp-btn-go" id="realm-save">Save</button></div>
     <div class="dir-result" id="realm-result"></div>
     </div>`;
  $('realm-save')?.addEventListener('click', saveRealm);
  A.applySettingsFolds?.();
}

async function saveRealm() {
  const box = $('realm-result');
  const values = {};
  for (const input of document.querySelectorAll('#sp-realm .dir-input[data-key]')) values[input.dataset.key] = input.value.trim();
  try {
    const r = await postJSON('api/v2/admin/integrations', { settings: values });
    const j = await r.json();
    if (!r.ok) { box.className = 'dir-result dir-bad'; box.textContent = j.error || 'Those settings were refused.'; return; }
    await renderRealm();
    const fresh = $('realm-result');
    if (fresh) { fresh.className = 'dir-result dir-ok'; fresh.textContent = 'Saved. A reload picks up the Hub door and the vault root.'; }
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = 'The save did not reach the server.';
  }
}

async function renderDeployment() {
  const el = $('sp-deployment');
  if (!el) return;
  el.hidden = !CFG.AUTH.admin;
  if (el.hidden) return;
  let d;
  try {
    d = await getJSON('api/v2/admin/deployment');
  } catch { el.hidden = true; return; }
  const SRC = { settings: 'set here', environment: 'from the deployment', default: 'default' };
  const backendKnob = (d.knobs || []).find((k) => k.name === 'ATLAS_DATA_BACKEND');
  const rawBackend = String(backendKnob?.value || '');
  const storeWord = rawBackend.startsWith('db') ? 'SQLite' : 'JSON file';
  const whyMatch = rawBackend.match(/\(([^)]+)\)/);
  const storeDetail = whyMatch ? `${storeWord} (${whyMatch[1]})` : storeWord;
  const warnIdx = rawBackend.indexOf(' · ');
  const storeWarn = warnIdx >= 0 ? ` ${rawBackend.slice(warnIdx + 3)}` : '';
  const rows = (d.knobs || []).map((k) =>
    `<div class="dep-row${k.source === 'default' ? ' dep-default' : ''}">` +
      `<span class="dep-name">${esc(k.name)}</span>` +
      `<span class="dep-val${k.secret ? ' dep-secret' : ''}">${esc(k.value || (k.source === 'default' ? '—' : ''))}</span>` +
      `<span class="dir-src">${esc(SRC[k.source] || k.source)}</span></div>`).join('');
  el.innerHTML =
    `<button class="sp-sub" type="button">DEPLOYMENT <span class="sp-sub-plain">· every setting, read-only</span></button>
     <div class="sp-sec-body">
     <div class="acct-note">v${esc(d.version)} · ${esc(d.mode)} mode · ${esc(storeDetail)} · self-report ${d.metrics ? 'on' : 'off'}.${esc(storeWarn)}
       Every setting the Atlas knows and where its value came from. To change one, use
       Data sources or Lab settings; the rest are set in the deployment.</div>
     <div class="dep-list">${rows}</div>
     </div>`;
  A.setSettingsRowState?.('sp-deployment', `v${d.version} · ${d.mode} mode · ${storeWord}`, '');
  A.applySettingsFolds?.();
}

const SRC_FIELDS = [
  ['ATLAS_SIGNALS_SOURCES', 'Live sources (comma-separated)', 'kuma,prometheus,unifi,checks,deception'],
  ['ATLAS_PROM_URL', 'Prometheus URL', 'http://prometheus:9090'],
  ['ATLAS_LOKI_URL', 'Loki URL', 'http://loki:3100'],
  ['ATLAS_KUMA_URL', 'Uptime-Kuma URL', 'http://kuma:3001'],
  ['ATLAS_KUMA_API_KEY', 'Kuma API key', ''],
  ['ATLAS_DECOYS_URL', `${themeText('decoy_source', 'Decoy feed')} URL`, 'http://decoys:8080'],
  ['ATLAS_DECOYS_KEY', `${themeText('decoy_source', 'Decoy feed')} read key`, ''],
];
const SRC_TESTS = [['prometheus', 'Prometheus'], ['loki', 'Loki'], ['kuma', 'Kuma'], ['decoys', themeText('decoy_source', 'Decoy feed')]];

function chartPacksHTML(cp) {
  if (!cp || !Array.isArray(cp.packs)) return '';
  const row = (p) => {
    const charts = (p.charts || []).map((c) => `${esc(c.title)}${c.admin ? ' <em>(admins)</em>' : ''}`).join(' · ');
    const needs = (p.needs || []).map((n) => (n === 'loki' ? 'Loki' : 'Prometheus')).join(' and ');
    return `<li class="cp-row${p.on ? '' : ' cp-off'}">
      <div><b>${esc(p.title)}</b> <code>${esc(p.id)}</code>
        <em>${p.on ? 'on' : 'off'}${p.origin === 'yours' ? ' · your own' : ''}${needs ? ` · needs ${esc(needs)}` : ''}</em></div>
      ${p.for ? `<div class="cp-for">${esc(p.for)}</div>` : ''}
      <div class="cp-charts">${charts}</div>
    </li>`;
  };
  const bad = (cp.problems || []).map((x) =>
    `<li class="cp-row cp-bad"><b>${esc(x.file)}</b> was left out: ${esc(x.why)}.</li>`).join('');
  return `<div class="cp-box">
    <div class="acct-note"><b>Chart packs.</b> Each pack is a file of charts for one kind of stack.
      Which of Atlas's own are on is the deployment setting <code>${esc(cp.setting || 'ATLAS_CHART_PACKS')}</code>
      (ids, comma separated, or <code>all</code>). Your own packs go in the <code>chartpacks</code> folder of the data
      directory. Packs are read when Atlas starts.</div>
    <ul class="cp-list">${bad}${cp.packs.map(row).join('')}</ul>
  </div>`;
}

async function renderSources(pending = readIntegrations()) {
  const el = $('sp-integrations');
  if (!el) return;
  el.hidden = !CFG.AUTH.admin;
  if (el.hidden) return;
  const cfg = await pending;
  if (!cfg) { el.hidden = true; return; }
  const packs = await getJSON('api/v2/admin/chart-packs').catch(() => null);
  const rows = settingsRows(SRC_FIELDS, cfg, 'key');
  const hub = cfg.hub || {};
  const state = (hub.enabled || []).length
    ? (hub.enabled || []).map((s) => `${esc(s)} <em>${esc(hub.last?.[s] || 'not asked yet')}</em>`).join(' · ')
    : 'no live source is running — the map is static';
  el.innerHTML =
    `<button class="sp-sub" type="button">DATA SOURCES <span class="sp-sub-plain">· health, metrics and logs</span></button>
     <div class="sp-sec-body">
     <div class="acct-note">Where the map gets its health, metrics, logs and tripwires. Test a source before
       you save. Leave a field blank to use the deployment value. Built-in checks (add
       checks to the live sources): asks the service URLs on your map; nothing else.
       Live now: ${state}.</div>
     ${rows}
     <div class="sp-actions src-tests">
       ${SRC_TESTS.map(([k, name]) => `<button class="sp-btn" data-test="${k}">Test ${esc(name)}</button>`).join('')}
       <button class="sp-btn sp-btn-go" id="src-save">Save</button>
     </div>
     <div class="dir-result" id="src-result"></div>
     ${chartPacksHTML(packs)}
     </div>`;
  for (const b of el.querySelectorAll('[data-test]')) b.addEventListener('click', () => testSource(b.dataset.test, b));
  $('src-save')?.addEventListener('click', saveSources);
  A.applySettingsFolds?.();
}

function sourceValues() {
  const out = {};
  for (const input of document.querySelectorAll('#sp-integrations .dir-input[data-key]')) {
    out[input.dataset.key] = input.value.trim();
  }
  return out;
}

async function testSource(kind, btn) {
  const box = $('src-result');
  box.className = 'dir-result';
  box.textContent = `Asking ${kind}…`;
  btn.disabled = true;
  try {
    const r = await postJSON('api/v2/admin/integrations/test', { kind, settings: sourceValues() });
    const j = await r.json();
    box.className = 'dir-result ' + (j.ok ? 'dir-ok' : 'dir-bad');
    box.textContent = j.ok ? j.detail : (j.error || `${kind} did not answer.`);
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = `${kind} did not answer.`;
  } finally {
    btn.disabled = false;
  }
}

async function saveSources() {
  const box = $('src-result');
  try {
    const r = await postJSON('api/v2/admin/integrations', { settings: sourceValues() });
    const j = await r.json();
    if (!r.ok) {
      box.className = 'dir-result dir-bad';
      box.textContent = j.error || 'Those settings were refused.';
      return;
    }
    await renderSources();
    const fresh = $('src-result');
    if (fresh) {
      fresh.className = 'dir-result dir-ok';
      fresh.textContent = 'Saved. The next poll uses the new sources, and charts update as they refresh.';
    }
    A.repaintSignals?.();
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = 'The save did not reach the server.';
  }
}

const DIR_FIELDS = [
  ['ATLAS_AUTH_BACKENDS', 'Sign-in order', 'local,ldap'],
  ['ATLAS_LDAP_URL', 'Directory URL', 'ldaps://dc.example.com:636'],
  ['ATLAS_LDAP_BASE_DN', 'Base DN', 'DC=example,DC=com'],
  ['ATLAS_LDAP_UPN_DOMAIN', 'UPN domain', 'derived from the base DN'],
  ['ATLAS_LDAP_CA_FILE', 'CA bundle', '/run/secrets/directory-ca.pem'],
  ['ATLAS_LDAP_ACCESS_GROUPS', 'Groups allowed to sign in', 'Atlas-Viewers'],
  ['ATLAS_LDAP_ADMIN_GROUPS', 'Admin groups', 'Atlas-Admins'],
  ['ATLAS_LDAP_TIMEOUT', 'Timeout (s)', '5'],
];
const SOURCE_LABEL = { settings: 'set here', deployment: 'from the deployment', unset: 'unset' };

const textRow = (key, label, hint, value, src) =>
  `<label class="dir-row">
        <span class="dir-label">${esc(label)}<span class="dir-src">${esc(src)}</span></span>
        <input class="dir-input" data-key="${key}" value="${esc(value)}" placeholder="${esc(hint)}"
               autocomplete="off" spellcheck="false">
      </label>`;
const secretRow = (key, label, src, set, noun) =>
  `<label class="dir-row">
          <span class="dir-label">${esc(label)}<span class="dir-src">${esc(set ? src + ' · kept' : 'unset')}</span></span>
          <input class="dir-input" type="password" data-key="${key}" data-secret="1" value=""
                 placeholder="${set ? `leave blank to keep the stored ${noun}` : 'not set'}"
                 autocomplete="new-password" spellcheck="false">
        </label>`;
function settingsRows(fields, cfg, noun) {
  return fields.map(([key, label, hint]) => {
    const f = cfg.settings[key] || {};
    const src = SOURCE_LABEL[f.source] || '';
    return f.secret ? secretRow(key, label, src, f.set, noun) : textRow(key, label, hint, f.value || '', src);
  }).join('');
}

async function renderDirectory(after) {
  const el = $('sp-directory');
  if (!el) return;
  const posture = authAdminPosture();
  el.hidden = posture === 'hide';
  if (el.hidden) return;
  if (posture === 'hub-named') {
    el.innerHTML = `<button class="sp-sub" type="button">DIRECTORY SIGN-IN <span class="sp-sub-plain">· Active Directory or LDAP</span></button>` +
      `<div class="sp-sec-body">${hubNamedAdminHint}</div>`;
    A.applySettingsFolds?.();
    return;
  }
  let cfg;
  try {
    cfg = await getJSON('api/v2/admin/auth');
  } catch (e) { if (after) throw e; el.hidden = true; return; }
  el.hidden = false;
  const rows = DIR_FIELDS.map(([key, label, hint]) =>
    textRow(key, label, hint, cfg.settings[key] || '', SOURCE_LABEL[cfg.sources[key]] || '')).join('');
  el.innerHTML =
    `<button class="sp-sub" type="button">DIRECTORY SIGN-IN <span class="sp-sub-plain">· Active Directory or LDAP</span></button>
     <div class="sp-sec-body">
     <div class="acct-note">Lets people sign in with their directory account. Test a real account, then Save.
       Leave a field blank to use the deployment value.</div>
     ${rows}
     <div class="dir-test">
       <input class="dir-input" id="dir-user" placeholder="a directory username to test" autocomplete="off">
       <input class="dir-input" id="dir-pass" type="password" placeholder="their password" autocomplete="off">
     </div>
     <div class="sp-actions">
       <button class="sp-btn" id="dir-test">Test sign-in</button>
       <button class="sp-btn sp-btn-go" id="dir-save" disabled title="Test a real account first">Save</button>
     </div>
     <div id="dir-ask"></div>
     <div class="dir-result" id="dir-result"></div>
     </div>`;
  $('dir-test')?.addEventListener('click', testDirectory);
  $('dir-save')?.addEventListener('click', () => {
    askProof($('dir-ask'), { title: 'Save the directory sign-in', go: 'Save', run: saveDirectory });
  });
  A.applySettingsFolds?.();
}

function directoryValues() {
  const out = {};
  for (const input of document.querySelectorAll('#sp-directory .dir-input[data-key]')) {
    out[input.dataset.key] = input.value.trim();
  }
  return out;
}

async function testDirectory() {
  const box = $('dir-result');
  const btn = $('dir-test');
  box.className = 'dir-result';
  box.textContent = 'Testing the sign-in…';
  btn.disabled = true;
  try {
    const r = await postJSON('api/v2/admin/auth/test', {
      settings: directoryValues(), username: $('dir-user').value, password: $('dir-pass').value,
    });
    const j = await r.json();
    if (j.ok) {
      box.className = 'dir-result dir-ok';
      box.textContent = `${$('dir-user').value} was admitted` +
        (j.is_admin ? ' as an admin. You can save this now.'
                    : ' — but not as a surveyor. A directory-only sign-in still needs a proven admin.');
      $('dir-pass').value = '';
      $('dir-save').disabled = false;
      $('dir-save').title = '';
    } else {
      box.className = 'dir-result dir-bad';
      box.textContent = j.error || 'The directory refused that account.';
    }
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = 'The directory did not answer.';
  } finally {
    btn.disabled = false;
  }
}

async function saveDirectory({ current, code }) {
  const box = $('dir-result');
  let r;
  try { r = await postJSON('api/v2/admin/auth', { settings: directoryValues(), current, code }); }
  catch { throw new Error('The save did not reach the server.'); }
  const j = await readJSON(r).catch(() => null);
  if (!r.ok) throw new Error(j?.error || 'That configuration was refused.');
  const read = await renderDirectory(true).then(() => true, () => false);
  const fresh = $('dir-result') || box;
  fresh.className = 'dir-result dir-ok';
  fresh.textContent = sectionWentThrough('Saved. New sign-ins use this directory from now on.', read);
}

async function signOut() {
  const btn = $('acct-signout');
  if (btn) { btn.disabled = true; btn.textContent = 'Signing out…'; }
  try {
    const r = await postJSON('api/v2/auth/logout');
    if (!r.ok) throw new Error('refused');
    location.href = 'auth/login';
  } catch {
    if (btn) { btn.disabled = false; btn.textContent = 'Sign out'; }
    A.showToast?.('Sign-out did not finish — reload and try again.');
  }
}


async function signOutEverywhere() {
  const btn = $('acct-signout-all');
  if (btn) btn.disabled = true;
  try {
    await authPost('api/v2/auth/logout/all');
    location.href = 'auth/login';
  } catch {
    if (btn) btn.disabled = false;
    A.showToast?.('Sign-out did not finish. Reload and try again.');
  }
}

A.renderSettingsSections = renderSettingsSections;
