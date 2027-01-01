
const KEY = 'atlas-words';
const WORD_KEY_OK = /^[\p{L}' ’-]{2,30}$/u;
const WORD_OK = /^[\p{L}\p{N}' ’-]{1,30}$/u;
const MAX_WORDS = 40;

export const STANDARD = {
  'enter the realm': 'sign in',
  'over the map': 'the zone above the map',
  'the realm’s': 'default',
  'scried from the deep': 'live',
  'scried live': 'live',
  'the deep': 'the registry',
  'the scribe is not answering': 'the chart did not load',
  'chronicle of changes': 'change log',
  'but the chronicle remembers': 'but the change log keeps it',
  'stopped turning': 'stopped running',
  'is turning': 'is running',
  'a fortnight': 'two weeks',
  'vassal of the hypervisor': 'guest of the host',
  'once around the moon': 'once a month',
  chronicle: 'charts',
  realm: 'zone', realms: 'zones',
  rite: 'job', rites: 'jobs',
  vassal: 'guest', vassals: 'guests',
  watching: 'chart', watchings: 'charts',
  scrying: 'loading', scryings: 'reports',
  forge: 'model host',
  seal: 'certificate', seals: 'certificates',
  annals: 'history',
  stone: 'tripwire', stones: 'tripwires',
};

export function cleanWords(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [from, to] of Object.entries(raw).slice(0, MAX_WORDS)) {
    const key = String(from).trim().toLowerCase();
    if (WORD_KEY_OK.test(key) && typeof to === 'string' && WORD_OK.test(to.trim())) out[key] = to.trim();
  }
  return out;
}

const shaped = (to, hit) => {
  if (hit.length > 1 && hit === hit.toUpperCase()) return to.toUpperCase();
  if (hit[0] !== hit[0].toLowerCase()) return to[0].toUpperCase() + to.slice(1);
  return to;
};

export function makeSay(table) {
  const keys = Object.keys(table).sort((a, z) => z.length - a.length);
  if (!keys.length) return (text) => text;
  const alts = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, 'giu');
  return (text) => String(text).replace(re, (hit) => shaped(table[hit.toLowerCase()], hit));
}

export function readMode(store) {
  try { return store?.getItem(KEY) === 'standard' ? 'standard' : 'lore'; } catch { return 'lore'; }
}

export function writeMode(store, mode) {
  try { store?.setItem(KEY, mode); } catch {   }
}


export function ago(ms, { seconds = false } = {}) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (s < 60) return seconds ? `${s}s ago` : 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function agoSince(iso, now = Date.now(), opts) {
  const at = Date.parse(iso);
  if (!iso || Number.isNaN(at)) return '';
  return ago(now - at, opts);
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function fill(text, vars = {}) {
  return String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}


export const list = (v) => (Array.isArray(v) ? v : []);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
