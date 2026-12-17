
export const IDLE_AFTER_MS = 60000;
export const idle = (now, touchedAt) => now - touchedAt > IDLE_AFTER_MS;

export function ownPath(url, home) {
  let to, at;
  try { to = new URL(url, home); at = new URL('.', home); } catch { return null; }
  if (to.origin !== at.origin || !to.pathname.startsWith(at.pathname)) return null;
  return to.pathname.slice(at.pathname.length);
}

export const FEED = 'api/v2/signals';
const TILES = 'world-tiles';

export function held({ signedOut, path, method = 'GET', isIdle }) {
  if (!signedOut || path === null || method.toUpperCase() !== 'GET') return false;
  if (path === FEED) return false;
  return path === TILES || isIdle;
}

export function saysSignedOut({ path, status, reason, redirected }) {
  if (path === null) return false;
  if (status === 401) return reason === 'Sign in required';
  return path === FEED && redirected === true;
}

export const beatDue = (signedOut, beat) => !signedOut || beat % 10 === 0;
