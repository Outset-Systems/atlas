
import { A, CFG, $, esc, themeText, WRITE_HEADERS, postJSON, readJSON, getJSON } from './config.js';
import { renderConnections } from './connections.js';

const SOURCE_WORD = { ldap: 'VIA AD', oidc: 'VIA SSO', local: 'LOCAL ACCOUNT' };

function renderAccount() {
  renderProfile();
  renderSecurity();
  renderSessions();
}

function renderProfile() {
  const el = $('sp-account');
  if (!el) return;
  const a = CFG.AUTH || {};
  if (!a.mode || a.mode === 'standalone') { el.hidden = true; return; }
  el.hidden = false;
  const who = esc(a.user || 'unknown');
  const via = a.session === 'hub' ? 'VIA THE HUB' : (SOURCE_WORD[a.source] || '');
  const badges = [
    a.admin ? '<span class="acct-badge">ADMIN</span>' : '',
    via ? `<span class="acct-badge acct-badge-quiet">${via}</span>` : '',
  ].join('');
  const picker = a.canSignOut
    ? `<div class="sp-hint">Emblem, worn beside your name</div><div class="acct-emblems" id="acct-emblems">` +
      EMBLEMS.map(e => `<button class="acct-emb${a.emblem === e ? ' on' : ''}" data-emblem="${e}">${e}</button>`).join('') +
      `<button class="acct-emb acct-emb-clear${a.emblem ? '' : ' on'}" data-emblem="" title="No emblem">·</button>` +
      `</div>`
    : '';
  const details = a.canSignOut && a.source === 'local'
    ? `<details class="acct-pw" id="acct-profile"><summary class="sp-hint">Name and email</summary>
         <input class="dir-input" id="prof-name" placeholder="display name" maxlength="120" autocomplete="name">
         <input class="dir-input" id="prof-email" type="email" placeholder="email (optional)" maxlength="254" autocomplete="email">
         <div class="sp-actions"><button class="sp-btn" id="prof-save" type="button">Save</button></div>
       </details>`
    : a.canSignOut ? `<div class="sp-hint">Your name and email come from your ${a.source === 'oidc' ? 'single sign-on provider' : 'directory'}.</div>` : '';
  el.innerHTML =
    `<button class="sp-sub" type="button">PROFILE <span class="sp-sub-plain">· who you are here</span></button>
     <div class="sp-sec-body">
     <div class="acct-row">${a.emblem ? `<span class="acct-worn">${esc(a.emblem)}</span>` : ''}<span class="acct-name">${who}</span>${badges}</div>` +
    (a.canSignOut ? '' : `<div class="acct-note">Signed in through ${esc(themeText('hub_name', 'the Hub'))}.</div>`) +
    details + picker + `</div>`;
  $('acct-profile')?.addEventListener('toggle', (e) => { if (e.target.open) loadProfile(); });
  $('prof-save')?.addEventListener('click', saveProfile);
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
  A.applySettingsFolds?.();
}

async function loadProfile() {
  try {
    const me = await authApi('api/v2/auth/me');
    if ($('prof-name')) $('prof-name').value = me.display_name || '';
    if ($('prof-email')) $('prof-email').value = me.email || '';
  } catch { /* the fields stay empty */ }
}

async function saveProfile() {
  const btn = $('prof-save');
  btn.disabled = true;
  try {
    await authPost('api/v2/auth/me/profile', {
      display_name: $('prof-name').value.trim(), email: $('prof-email').value.trim() });
    A.showToast?.('Saved.');
  } catch (err) {
    A.showToast?.(err.message || 'that did not save');
  } finally {
    btn.disabled = false;
  }
}


let SEC = null;

function securitySummary(s) {
  if (s.mfa_enabled) return 'Two-factor sign-in is on: your password needs a code from your authenticator app.';
  if (s.passkeys && s.mfa_required) return 'You sign in with a passkey, which counts as two factors. Your password alone does not sign you in.';
  if (s.passkeys) return 'You can sign in with a passkey. Your password still signs in on its own; turn on the authenticator app to cover it too.';
  if (s.mfa_required) return 'This Atlas requires a second factor. Add a passkey or turn on the authenticator app.';
  return 'Two-factor sign-in is off. A passkey or the authenticator app makes your account much harder to take over.';
}

function confirmHTML(s, a) {
  if (s.confirmed) {
    return `<div class="acct-confirm acct-confirmed" id="sec-confirm"><div class="acct-note">Confirmed. The changes below need nothing more for a few minutes.</div></div>`;
  }
  const canPasskey = s.passkeys_on && s.passkeys > 0;
  const proof = s.source === 'oidc'
    ? `<div class="sp-hint">Single sign-on accounts confirm by signing in again; you will be asked when a change needs it.</div>`
    : `<input class="dir-input" id="sec-current" type="password" placeholder="current password" autocomplete="current-password">` +
      (s.mfa_enabled ? `<input class="dir-input" id="sec-code" inputmode="numeric" placeholder="authenticator code" autocomplete="one-time-code">` : '');
  return `<div class="acct-confirm" id="sec-confirm">
      <div class="sp-hint">Changes below ask you to confirm it is you${canPasskey ? ': use a passkey, or type your password' : ''}${s.mfa_enabled && !canPasskey ? ' and a code' : ''}.</div>
      ${canPasskey ? `<div class="sp-actions"><button class="sp-btn sp-btn-go" id="sec-pk-confirm" type="button">Confirm with a passkey</button></div>` : ''}
      ${proof}
    </div>`;
}

async function renderSecurity() {
  const el = $('sp-security');
  if (!el) return;
  const a = CFG.AUTH || {};
  if (!a.mode || a.mode === 'standalone' || !a.canSignOut) { el.hidden = true; return; }
  el.hidden = false;
  if (!el.innerHTML) {
    el.innerHTML = `<button class="sp-sub" type="button">SIGN-IN &amp; SECURITY <span class="sp-sub-plain">· password, passkeys, two-factor</span></button>
      <div class="sp-sec-body"><div class="sp-hint">…</div></div>`;
    A.applySettingsFolds?.();
  }
  const keepOpen = new Set([...el.querySelectorAll('details[open]')].map((d) => d.id));
  try { SEC = await authApi('api/v2/auth/me/security'); }
  catch { el.querySelector('.sp-sec-body').innerHTML = `<div class="sp-hint">Your sign-in settings could not be loaded.</div>`; return; }
  const s = SEC;
  CFG.AUTH.mfa = s.mfa_enabled;
  CFG.AUTH.passkeyCount = s.passkeys;
  const pwForm = s.local
    ? `<details class="acct-pw" id="sec-pw"><summary class="sp-hint">Password</summary>
         <input class="dir-input" id="pw-current" type="password" placeholder="current password" autocomplete="current-password">
         <input class="dir-input" id="pw-new" type="password" placeholder="new password" autocomplete="new-password">
         <input class="dir-input" id="pw-again" type="password" placeholder="new password, again" autocomplete="new-password">
         <div class="sp-hint">Changing it ends your other sessions. Your passkeys stay.</div>
         <div class="sp-actions"><button class="sp-btn" id="pw-save" type="button">Change password</button></div>
       </details>`
    : `<div class="sp-hint">Your password is managed by your ${s.source === 'oidc' ? 'single sign-on provider' : 'directory'}.</div>`;
  const pkForm = s.passkeys_on
    ? `<details class="acct-pw" id="acct-pk"><summary class="sp-hint">Passkeys <span class="sp-sub-plain">· ${s.passkeys || 'none yet'}</span></summary>
         <div id="pk-list"><div class="sp-hint">…</div></div>
         <input class="dir-input" id="pk-name" placeholder="name for a new passkey (laptop, phone)" maxlength="64" autocomplete="off" spellcheck="false">
         <div class="sp-actions"><button class="sp-btn" id="pk-add" type="button">Add a passkey</button></div>
         <div class="sp-hint" id="pk-where" hidden>Passkeys work at ${esc(a.passkeyHost || '')} only. Open the Atlas there to add one.</div>
       </details>`
    : '';
  const totpForm = `<details class="acct-pw" id="sec-totp"><summary class="sp-hint">Authenticator app <span class="sp-sub-plain">· ${s.mfa_enabled ? 'on' : 'off'}</span></summary>
       <div id="totp-body">${s.mfa_enabled
         ? `<div class="sp-hint">Sign-in with your password asks for a code from the app.</div>
            <div class="sp-actions"><button class="sp-btn" id="totp-start" type="button">Move to a new app</button>
            <button class="sp-btn sp-btn-warn" id="totp-off" type="button">Turn off</button></div>`
         : `<div class="sp-hint">Scan a code with an app such as your phone's password manager, then type the code it shows.</div>
            <div class="sp-actions"><button class="sp-btn" id="totp-start" type="button">Set up the authenticator app</button></div>`}</div>
     </details>`;
  const hasFactor = s.mfa_enabled || s.passkeys > 0;
  const codesForm = `<details class="acct-pw" id="sec-codes"><summary class="sp-hint">Backup codes <span class="sp-sub-plain">· ${hasFactor ? `${s.backup_codes_left} of ${s.backup_codes_total} left` : 'none'}</span></summary>
       <div id="codes-body">${hasFactor
         ? `<div class="sp-hint">Each code signs you in once if you lose your authenticator app or passkey. Making new codes cancels the old ones.</div>
            <div class="sp-actions"><button class="sp-btn" id="codes-new" type="button">Make new codes</button></div>`
         : `<div class="sp-hint">You get backup codes when you add a passkey or turn on the authenticator app.</div>`}</div>
     </details>`;
  el.querySelector('.sp-sec-body').innerHTML =
    `<div class="acct-note">${securitySummary(s)}</div>` + confirmHTML(s, a) + pwForm + pkForm + totpForm + codesForm;
  for (const id of keepOpen) { const d = $(id); if (d) d.open = true; }
  $('sec-pk-confirm')?.addEventListener('click', confirmWithPasskey);
  $('pw-save')?.addEventListener('click', changePassword);
  $('acct-pk')?.addEventListener('toggle', (e) => { if (e.target.open) loadPasskeys(); });
  if ($('acct-pk')?.open) loadPasskeys();
  $('pk-add')?.addEventListener('click', addPasskey);
  $('totp-start')?.addEventListener('click', startTotp);
  $('totp-off')?.addEventListener('click', turnOffTotp);
  $('codes-new')?.addEventListener('click', renewCodes);
}

function renderSessions() {
  const el = $('sp-sessions');
  if (!el) return;
  const a = CFG.AUTH || {};
  if (!a.mode || a.mode === 'standalone') { el.hidden = true; return; }
  el.hidden = false;
  const hubOut = CFG.HUB_URL
    ? `<a class="sp-btn" href="${esc(CFG.HUB_URL)}/logout">Sign out at the Hub</a>` : '';
  const body = a.canSignOut
    ? `<div class="sp-hint">Sign out here, or end every other session of your account, on any device, if you think one was left signed in.</div>
       <div class="sp-actions"><button class="sp-btn sp-btn-warn" id="acct-signout" type="button">Sign out</button>
       <button class="sp-btn" id="acct-end-others" type="button">Sign out everywhere else</button></div>`
    : `<div class="sp-hint">You are signed in through ${esc(themeText('hub_name', 'the Hub'))}. Sign out there.</div>` +
      ((hubOut || a.mode === 'hybrid')
        ? `<div class="sp-actions">${hubOut}${a.mode === 'hybrid' ? `<a class="sp-btn" href="auth/login">Sign in to the Atlas</a>` : ''}</div>` : '');
  el.innerHTML =
    `<button class="sp-sub" type="button">SESSIONS <span class="sp-sub-plain">· where you are signed in</span></button>
     <div class="sp-sec-body">${body}</div>`;
  $('acct-signout')?.addEventListener('click', signOut);
  $('acct-end-others')?.addEventListener('click', endOtherSessions);
  A.applySettingsFolds?.();
}

async function endOtherSessions() {
  const btn = $('acct-end-others');
  btn.disabled = true;
  try {
    await authPost('api/v2/auth/sessions/end-others');
    A.showToast?.('Every other session of your account has ended.');
  } catch (err) {
    A.showToast?.(err.message || 'the other sessions did not end');
  } finally {
    btn.disabled = false;
  }
}

function proof() {
  return { current: $('sec-current')?.value || '', code: $('sec-code')?.value || '' };
}

function clearProof() {
  for (const id of ['sec-current', 'sec-code']) { const f = $(id); if (f) f.value = ''; }
}

async function passkeyKit() {
  await import('./passkey.js');
  return window.AtlasPasskey;
}

async function confirmWithPasskey() {
  const btn = $('sec-pk-confirm');
  btn.disabled = true;
  let kit = null;
  try {
    kit = await passkeyKit();
    if (!kit.supported(CFG.AUTH.passkeyHost)) throw new Error(`Passkeys work at ${CFG.AUTH.passkeyHost} only.`);
    const opts = await authPost('api/v2/auth/passkey/confirm/options');
    const credential = await kit.signIn(opts);
    await authPost('api/v2/auth/passkey/confirm', { credential });
    await renderSecurity();
  } catch (err) {
    A.showToast?.(kit && err && err.name ? kit.reason(err) : (err.message || 'that did not confirm it is you'));
    btn.disabled = false;
  }
}

function codesHTML(codes) {
  return `<div class="acct-note">Save these somewhere safe, away from this device. They are shown once, and each signs you in one time.</div>
    <div class="acct-codes">${codes.map((c) => `<code>${esc(c)}</code>`).join('')}</div>
    <div class="sp-actions"><button class="sp-btn" id="codes-copy" type="button">Copy</button>
    <button class="sp-btn sp-btn-go" id="codes-done" type="button">I have saved them</button></div>`;
}

function showCodes(codes) {
  const det = $('sec-codes');
  if (!det || !codes || !codes.length) return;
  det.open = true;
  $('codes-body').innerHTML = codesHTML(codes);
  $('codes-copy')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(codes.join('\n')).then(
      () => A.showToast?.('Copied.'), () => A.showToast?.('Copy them by hand.'));
  });
  $('codes-done')?.addEventListener('click', () => renderSecurity());
  det.scrollIntoView?.({ block: 'nearest' });
}

async function changePassword() {
  const btn = $('pw-save');
  const current = $('pw-current').value, next = $('pw-new').value, again = $('pw-again').value;
  if (!current || !next) { A.showToast?.('Both the current and the new password are needed.'); return; }
  if (next !== again) { A.showToast?.('The new passwords do not match.'); return; }
  btn.disabled = true;
  try {
    const r = await authPost('api/v2/auth/password', { current, new: next });
    for (const id of ['pw-current', 'pw-new', 'pw-again']) $(id).value = '';
    btn.closest('details').open = false;
    A.showToast?.('Password changed. Your other sessions have ended.');
    if (r && r.mfaSetupRequired) { location.href = 'auth/login?step=enroll'; return; }
    renderSecurity();
  } catch (err) {
    A.showToast?.(err.message || 'the password did not change');
  } finally {
    btn.disabled = false;
  }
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
  box.innerHTML = keys.length
    ? keys.map((k) =>
        `<div class="usr-row"><div class="usr-id"><span class="usr-name">${esc(k.name || 'Passkey')}</span>` +
        `<span class="acct-badge acct-badge-quiet" title="${esc(k.created || '')}">ADDED ${esc(stampLocal(k.created).slice(0, 10))}</span>` +
        (k.last_used ? `<span class="acct-badge acct-badge-quiet" title="${esc(k.last_used)}">USED ${esc(stampLocal(k.last_used).slice(0, 10))}</span>` : '') +
        (k.backed_up ? `<span class="acct-badge acct-badge-quiet" title="Synced by its password manager or platform, so it also works on your other devices">SYNCED</span>`
                     : `<span class="acct-badge acct-badge-quiet" title="Kept on one device or security key only">ONE DEVICE</span>`) +
        `</div><div class="usr-acts"><button class="sp-btn sp-btn-warn pk-rm" data-id="${Number(k.id)}" type="button">Remove</button></div></div>`).join('')
    : `<div class="sp-hint">No passkeys yet. A passkey signs you in with this device's fingerprint, face or PIN, and needs no password or code.</div>`;
  box.querySelectorAll('.pk-rm').forEach((b) => b.addEventListener('click', () => removePasskey(b)));
}

async function addPasskey() {
  const btn = $('pk-add');
  btn.disabled = true;
  let kit = null;
  try {
    kit = await passkeyKit();
    const opts = await authPost('api/v2/auth/passkey/register/options',
      { ...proof(), name: $('pk-name')?.value.trim() || '' });
    const credential = await kit.register(opts);
    const r = await authPost('api/v2/auth/passkey/register/verify', { credential });
    clearProof();
    A.showToast?.('Passkey added.');
    await renderSecurity();
    if (r && r.backup_codes && r.backup_codes.length) showCodes(r.backup_codes);
  } catch (err) {
    A.showToast?.(kit && err && err.name && err.name !== 'Error' ? kit.reason(err) : (err.message || 'the passkey was not added'));
  } finally {
    if ($('pk-add')) $('pk-add').disabled = false;
  }
}

async function removePasskey(btn) {
  btn.disabled = true;
  try {
    await authPost('api/v2/auth/passkey/remove', { ...proof(), id: Number(btn.dataset.id) });
    clearProof();
    A.showToast?.('Passkey removed. Other sessions of this account have ended.');
    renderSecurity();
  } catch (err) {
    A.showToast?.(err.message || 'the passkey was not removed');
    btn.disabled = false;
  }
}

async function startTotp() {
  const btn = $('totp-start');
  btn.disabled = true;
  try {
    const r = await authPost('api/v2/auth/mfa/setup', proof());
    clearProof();
    $('totp-body').innerHTML =
      `<div class="sp-hint">Scan this with your authenticator app, or type the key by hand.</div>
       <div class="acct-qr">${r.qr_svg}</div>
       <div class="acct-secret"><code>${esc(r.secret)}</code></div>
       <input class="dir-input" id="totp-code" inputmode="numeric" placeholder="the code the app shows" autocomplete="one-time-code">
       <div class="sp-actions"><button class="sp-btn sp-btn-go" id="totp-confirm" type="button">Turn on</button>
       <button class="sp-btn" id="totp-cancel" type="button">Cancel</button></div>`;
    $('totp-confirm').addEventListener('click', confirmTotp);
    $('totp-cancel').addEventListener('click', () => renderSecurity());
    $('totp-code').focus();
  } catch (err) {
    A.showToast?.(err.message || 'the authenticator app could not be set up');
    btn.disabled = false;
  }
}

async function confirmTotp() {
  const btn = $('totp-confirm');
  btn.disabled = true;
  try {
    const r = await authPost('api/v2/auth/mfa/confirm', { code: $('totp-code').value.trim() });
    A.showToast?.('The authenticator app is on.');
    await renderSecurity();
    showCodes(r.backup_codes || []);
  } catch (err) {
    A.showToast?.(err.message || 'that code did not match');
    btn.disabled = false;
  }
}

async function turnOffTotp() {
  const btn = $('totp-off');
  btn.disabled = true;
  try {
    await authPost('api/v2/auth/mfa/disable', proof());
    clearProof();
    A.showToast?.('The authenticator app is off. Other sessions of this account have ended.');
    renderSecurity();
  } catch (err) {
    A.showToast?.(err.message || 'the authenticator app is still on');
    btn.disabled = false;
  }
}

async function renewCodes() {
  const btn = $('codes-new');
  btn.disabled = true;
  try {
    const r = await authPost('api/v2/auth/mfa/backup-codes', proof());
    clearProof();
    showCodes(r.backup_codes || []);
  } catch (err) {
    A.showToast?.(err.message || 'no new codes were made');
    btn.disabled = false;
  }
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
    const acts = self ? `<span class="usr-self">you</span>` :
      `<button class="sp-btn usr-act" data-u="${esc(u.username)}" data-act="active" data-on="${u.active ? 0 : 1}">${u.active ? 'Block' : 'Unblock'}</button>` +
      (u.source === 'ldap' || u.source === 'oidc' ? '' :
        `<button class="sp-btn usr-act" data-u="${esc(u.username)}" data-act="admin" data-on="${u.is_admin ? 0 : 1}">${u.is_admin ? 'Demote' : 'Make admin'}</button>`) +
      (u.mfa_enabled || u.passkeys ? `<button class="sp-btn usr-act" data-u="${esc(u.username)}" data-act="reset-mfa">Reset MFA</button>` : '');
    return `<div class="usr-row${u.active ? '' : ' usr-blocked'}">` +
      `<div class="usr-id">${u.emblem ? `<span class="acct-worn">${esc(u.emblem)}</span>` : ''}` +
      `<span class="usr-name">${esc(u.username)}</span>${chips}</div>` +
      `<div class="usr-acts">${acts}</div></div>`;
  }).join('');
  body.innerHTML = rows +
    `<div class="usr-new">` +
      `<input class="dir-input" id="usr-new-name" placeholder="username" autocomplete="off" spellcheck="false">` +
      `<input class="dir-input" id="usr-new-pass" type="password" placeholder="password" autocomplete="new-password">` +
      `<label class="usr-new-admin"><input type="checkbox" id="usr-new-admin"> admin</label>` +
      `<button class="sp-btn sp-btn-go" id="usr-create">Create</button>` +
    `</div>` +
    `<div class="sp-hint">Local accounts only. Directory users sign in with their directory ` +
    `password and appear here after their first sign-in. A blocked user cannot sign in either way.</div>`;
  body.querySelectorAll('.usr-act').forEach((b) => b.addEventListener('click', async () => {
    const u = b.dataset.u, act = b.dataset.act;
    try {
      if (act === 'reset-mfa') await authPost(`api/v2/auth/users/${encodeURIComponent(u)}/reset-mfa`);
      else await authPost(`api/v2/auth/users/${encodeURIComponent(u)}/${act}`, { on: b.dataset.on === '1' });
      loadUsers(); refreshSigninsIfOpen();
    } catch (e) { A.showToast?.(e.message); }
  }));
  $('usr-create')?.addEventListener('click', async () => {
    try {
      await authPost('api/v2/auth/users', {
        username: $('usr-new-name').value.trim(),
        password: $('usr-new-pass').value,
        is_admin: $('usr-new-admin').checked,
      });
      A.showToast?.('The account is written.');
      loadUsers(); refreshSigninsIfOpen();
    } catch (e) { A.showToast?.(e.message); }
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

async function loadSignins() {
  const body = sectionBody('sp-signins');
  if (!body) return;
  let events = [];
  try { events = (await authApi('api/v2/auth/audit?limit=60')).events || []; }
  catch { body.innerHTML = `<div class="sp-hint">Sign-in history could not be loaded.</div>`; return; }
  const rows = events.map((e) =>
    `<div class="aud-row${/fail|locked|denied/.test(e.event) ? ' aud-bad' : ''}">` +
    `<span class="aud-ts" title="${esc(e.ts || '')}">${esc(stampLocal(e.ts))}</span>` +
    `<span class="aud-ev">${esc(e.event)}</span>` +
    `<span class="aud-who">${esc(e.username || '')}</span>` +
    `<span class="aud-ip">${esc(e.ip || '')}</span></div>`).join('');
  body.innerHTML = `<div class="aud-list">` +
    (rows || `<div class="sp-hint">Nothing recorded yet.</div>`) + `</div>`;
}

function refreshSigninsIfOpen() {
  const el = $('sp-signins');
  if (el && !el.hidden && !el.classList.contains('closed') && !el._load) loadSignins();
}

function renderUsers() { adminSection('sp-users', 'USERS', 'who can sign in', loadUsers); }
function renderSignins() { adminSection('sp-signins', 'SIGN-IN HISTORY', 'recent attempts', loadSignins); }

function renderSettingsSections() {
  renderAccount();
  renderDirectory();
  renderConnections();
  const integrations = readIntegrations();
  renderSources(integrations);
  renderRealm(integrations);
  renderDeployment();
  renderUsers();
  renderSignins();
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
  const rows = (d.knobs || []).map((k) =>
    `<div class="dep-row${k.source === 'default' ? ' dep-default' : ''}">` +
      `<span class="dep-name">${esc(k.name)}</span>` +
      `<span class="dep-val${k.secret ? ' dep-secret' : ''}">${esc(k.value || (k.source === 'default' ? '—' : ''))}</span>` +
      `<span class="dir-src">${esc(SRC[k.source] || k.source)}</span></div>`).join('');
  el.innerHTML =
    `<button class="sp-sub" type="button">DEPLOYMENT <span class="sp-sub-plain">· every setting, read-only</span></button>
     <div class="sp-sec-body">
     <div class="acct-note">v${esc(d.version)} · ${esc(d.mode)} mode · self-report ${d.metrics ? 'on' : 'off'}.
       Every setting the Atlas knows and where its value came from. To change one, use
       Data sources or Lab settings; the rest are set in the deployment.</div>
     <div class="dep-list">${rows}</div>
     </div>`;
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

async function renderSources(pending = readIntegrations()) {
  const el = $('sp-integrations');
  if (!el) return;
  el.hidden = !CFG.AUTH.admin;
  if (el.hidden) return;
  const cfg = await pending;
  if (!cfg) { el.hidden = true; return; }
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

async function renderDirectory() {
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
  } catch { el.hidden = true; return; }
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
     <div class="dir-result" id="dir-result"></div>
     </div>`;
  $('dir-test')?.addEventListener('click', testDirectory);
  $('dir-save')?.addEventListener('click', saveDirectory);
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

async function saveDirectory() {
  const box = $('dir-result');
  try {
    const r = await postJSON('api/v2/admin/auth', { settings: directoryValues() });
    const j = await readJSON(r);
    if (!r.ok) {
      box.className = 'dir-result dir-bad';
      box.textContent = j?.error || 'That configuration was refused.';
      return;
    }
  } catch {
    box.className = 'dir-result dir-bad';
    box.textContent = 'The save did not reach the server.';
    return;
  }
  try { await renderDirectory(); } catch {   }
  const fresh = $('dir-result') || box;
  fresh.className = 'dir-result dir-ok';
  fresh.textContent = 'Saved. New sign-ins use this directory from now on.';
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


A.renderSettingsSections = renderSettingsSections;
