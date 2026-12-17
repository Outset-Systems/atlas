
import { FEED, held, idle, ownPath, saysSignedOut } from './session-model.js';
import { currentPoll } from './signals-model.js';

export const session = { signedOut: false };

let touchedAt = Date.now();
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove']) {
  addEventListener(type, () => { touchedAt = Date.now(); }, { capture: true, passive: true });
}

function setSignedOut(out) {
  if (session.signedOut === out) return;
  session.signedOut = out;
  const note = document.getElementById('signed-out');
  if (note) note.hidden = !out;
  dispatchEvent(new CustomEvent('atlas:session', { detail: { signedOut: out } }));
}

const ask = window.fetch.bind(window);
let feedSequence = 0;
window.fetch = async function atlasFetch(input, init) {
  const made = input instanceof Request ? input : null;
  const path = ownPath(made ? made.url : String(input), document.baseURI);
  if (path === null) return ask(input, init);
  const isIdle = idle(Date.now(), touchedAt);
  const method = init?.method || made?.method || 'GET';
  if (held({ signedOut: session.signedOut, path, method, isIdle })) throw new Error('signed out');
  let sent = init;
  if (isIdle) {
    const headers = new Headers(init?.headers || made?.headers);
    headers.set('X-Atlas-Idle', '1');
    sent = { ...init, headers };
  }
  const seq = path === FEED ? ++feedSequence : 0;
  const res = await ask(input, sent);
  const reason = res.status === 401 ? (await res.clone().json().catch(() => null))?.reason : '';
  if (path === FEED && !currentPoll(seq, feedSequence)) return res;
  if (saysSignedOut({ path, status: res.status, reason, redirected: res.redirected })) setSignedOut(true);
  else if (path === FEED && res.ok) setSignedOut(false);
  return res;
};
