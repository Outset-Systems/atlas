
try {
  if (localStorage.getItem('atlas-words') === 'standard') {
    var _bl = document.getElementById('b-login');
    if (_bl) _bl.textContent = 'Sign in';
  }
} catch (e) {   }

var _cfg = {};
try {
  _cfg = JSON.parse(document.getElementById('login-config').textContent || '{}');
} catch (e) {
}

var NEXT = _cfg.next || '/';
var err = document.getElementById('err');

function show(stage) {
  document.querySelectorAll('.stage').forEach(function (s) { s.classList.remove('lit'); });
  document.getElementById('stage-' + stage).classList.add('lit');
  err.style.display = 'none';
  var first = document.querySelector('#stage-' + stage + ' input');
  if (first) first.focus();
}
function fail(msg) { err.textContent = msg; err.style.display = 'block'; }

function enableLogin() {
  var b = document.getElementById('b-login');
  if (b) b.disabled = false;
}

var ROOT = window.location.pathname.replace(/\/auth\/login\/?$/, '');
NEXT = ROOT + NEXT;
try {
  if (new URL(NEXT, location.origin).origin !== location.origin) NEXT = ROOT + '/';
} catch (e) { NEXT = ROOT + '/'; }

function post(path, body) {
  return fetch(ROOT + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Atlas-Write': '1' },
    body: JSON.stringify(body || {})
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      return { status: r.status, body: j || {} };
    });
  });
}

var NO_ANSWER = 'The gate did not answer.';

var loginForm = document.getElementById('f-login');
if (loginForm) loginForm.addEventListener('submit', function (e) {
  e.preventDefault();
  var btn = document.getElementById('b-login');
  btn.disabled = true;
  post('/api/v2/auth/login', {
    username: document.getElementById('u').value,
    password: document.getElementById('p').value
  }).then(function (r) {
    if (!r.body.ok) { btn.disabled = false; return fail(r.body.error || 'Sign-in failed.'); }
    if (r.body.mfa_required) return showMfa(!!r.body.backup_only);
    if (r.body.mfa_setup_required) return startEnroll(r.body.passkey_enroll);
    window.location = NEXT;
  }).catch(function () { btn.disabled = false; fail(NO_ANSWER); });
});

function showMfa(backupOnly) {
  var hint = document.getElementById('mfa-hint');
  var input = document.getElementById('c');
  if (hint && backupOnly) {
    hint.textContent = 'This account signs in with a passkey. Without it, use one of ' +
      'the backup codes you saved when you added it. Each code works once.';
  }
  if (input && backupOnly) { input.placeholder = 'backup code'; input.removeAttribute('inputmode'); }
  show('mfa');
}

function showCodes(codes) {
  var box = document.getElementById('codes');
  box.innerHTML = '';
  codes.forEach(function (c) {
    var d = document.createElement('div'); d.textContent = c; box.appendChild(d);
  });
  show('codes');
}

document.getElementById('f-mfa').addEventListener('submit', function (e) {
  e.preventDefault();
  post('/api/v2/auth/login/mfa', { code: document.getElementById('c').value })
    .then(function (r) {
      if (!r.body.ok) return fail(r.body.error || 'Verification failed.');
      window.location = NEXT;
    }).catch(function () { fail(NO_ANSWER); });
});

function startEnroll(passkeyToo) {
  var pk = document.getElementById('pk-enroll');
  if (pk) pk.hidden = !(passkeyToo && PASSKEYS_HERE);
  var again = function (msg) { enableLogin(); fail(msg); };
  post('/api/v2/auth/mfa/setup').then(function (r) {
    if (!r.body.ok) return again(r.body.error || 'Could not begin enrollment.');
    document.getElementById('qr').innerHTML = r.body.qr_svg;
    document.getElementById('secret').textContent = r.body.secret;
    show('enroll');
  }).catch(function () { again(NO_ANSWER); });
}

document.getElementById('f-enroll').addEventListener('submit', function (e) {
  e.preventDefault();
  post('/api/v2/auth/mfa/confirm', { code: document.getElementById('ec').value })
    .then(function (r) {
      if (!r.body.ok) return fail(r.body.error || 'Incorrect code.');
      showCodes(r.body.backup_codes || []);
    }).catch(function () { fail(NO_ANSWER); });
});

document.getElementById('b-done').addEventListener('click', function () {
  window.location = NEXT;
});

var PK = window.AtlasPasskey;
var PASSKEYS_HERE = !!(_cfg.passkeys && PK && PK.supported(_cfg.passkey_host));

function expect(r, fallback) {
  if (r.status !== 200 || r.body.ok === false) throw new Error(r.body.error || fallback);
  return r.body;
}

var pkSignin = document.getElementById('pk-signin');
if (pkSignin && PASSKEYS_HERE) {
  pkSignin.hidden = false;
  var pkBtn = document.getElementById('b-passkey');
  pkBtn.addEventListener('click', function () {
    pkBtn.disabled = true;
    err.style.display = 'none';
    post('/api/v2/auth/passkey/options').then(function (r) {
      return PK.signIn(expect(r, 'Passkeys are not available.'));
    }).then(function (credential) {
      return post('/api/v2/auth/passkey/verify', { credential: credential });
    }).then(function (r) {
      expect(r, 'That passkey did not sign you in.');
      window.location = NEXT;
    }).catch(function (e) {
      pkBtn.disabled = false;
      fail(e instanceof TypeError ? NO_ANSWER : PK.reason(e));
    });
  });
}

var pkEnrollBtn = document.getElementById('b-pk-enroll');
if (pkEnrollBtn && PK) pkEnrollBtn.addEventListener('click', function () {
  pkEnrollBtn.disabled = true;
  err.style.display = 'none';
  post('/api/v2/auth/passkey/register/options', { name: 'Passkey' }).then(function (r) {
    return PK.register(expect(r, 'Could not begin.'));
  }).then(function (credential) {
    return post('/api/v2/auth/passkey/register/verify', { credential: credential });
  }).then(function (r) {
    var body = expect(r, 'That passkey could not be added.');
    if (body.backup_codes && body.backup_codes.length) return showCodes(body.backup_codes);
    window.location = NEXT;
  }).catch(function (e) {
    pkEnrollBtn.disabled = false;
    fail(e instanceof TypeError ? NO_ANSWER : PK.reason(e));
  });
});

if (_cfg.step === 'mfa') showMfa(false);
else if (_cfg.step === 'enroll') startEnroll(_cfg.passkey_enroll);
