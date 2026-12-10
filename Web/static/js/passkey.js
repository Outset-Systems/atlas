(function () {
  'use strict';

  function toBytes(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  function toText(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function ids(list) {
    return (list || []).map(function (c) {
      return { type: c.type, id: toBytes(c.id), transports: c.transports };
    });
  }

  function supported(host) {
    return !!(window.PublicKeyCredential && navigator.credentials &&
              navigator.credentials.get && navigator.credentials.create) &&
           (!host || window.location.hostname === host);
  }

  function signIn(opts) {
    opts.challenge = toBytes(opts.challenge);
    opts.allowCredentials = ids(opts.allowCredentials);
    return navigator.credentials.get({ publicKey: opts }).then(function (cred) {
      var r = cred.response;
      return {
        id: cred.id, rawId: toText(cred.rawId), type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: {},
        response: {
          clientDataJSON: toText(r.clientDataJSON),
          authenticatorData: toText(r.authenticatorData),
          signature: toText(r.signature),
          userHandle: r.userHandle ? toText(r.userHandle) : undefined
        }
      };
    });
  }

  function register(opts) {
    opts.challenge = toBytes(opts.challenge);
    opts.user.id = toBytes(opts.user.id);
    opts.excludeCredentials = ids(opts.excludeCredentials);
    return navigator.credentials.create({ publicKey: opts }).then(function (cred) {
      var r = cred.response;
      return {
        id: cred.id, rawId: toText(cred.rawId), type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: {},
        response: {
          clientDataJSON: toText(r.clientDataJSON),
          attestationObject: toText(r.attestationObject),
          transports: r.getTransports ? r.getTransports() : undefined
        }
      };
    });
  }

  function reason(err) {
    if (err && err.name === 'NotAllowedError') return 'No passkey was used. Try again when you are ready.';
    if (err && err.name === 'InvalidStateError') return 'This device already holds a passkey for this account.';
    if (err && err.name === 'SecurityError') return 'This browser will not use a passkey at this address.';
    return (err && err.message) || 'That did not work. Try again.';
  }

  window.AtlasPasskey = { supported: supported, signIn: signIn, register: register, reason: reason };
})();
