
const SCHEMES = ['dark', 'light'];
export const SCHEME_KEY = 'atlas.scheme';

export function parsePick(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  return SCHEMES.includes(v) ? v : null;
}

export const resolveScheme = (stored) => parsePick(stored) || 'dark';

export const otherScheme = (s) => (s === 'light' ? 'dark' : 'light');

export function readStored(storage) {
  try { return parsePick(storage?.getItem(SCHEME_KEY)); } catch { return null; }
}

export function writeStored(storage, scheme) {
  if (!storage || !parsePick(scheme)) return false;
  try { storage.setItem(SCHEME_KEY, scheme); return true; } catch { return false; }
}

export function isToggleKey(e) {
  if (!e || e.ctrlKey || e.metaKey || e.altKey) return false;
  const tag = String(e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return false;
  return e.key === 't' || e.key === 'T';
}
