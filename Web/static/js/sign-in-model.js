
import { age } from './scene-state-model.js';

const DAYS = (reading) => Number(reading?.days) || 30;

export function signInOf(placeId, account, reading, roster = []) {
  const users = reading?.places?.[placeId];
  if (!users) return { read: false, at: null };
  const name = String(account?.name || '');
  return { read: true, at: users[name] || looseMatch(users, name, roster) };
}

export function looseMatch(users, name, roster = []) {
  const charted = new Set((roster || []).map((x) => String(x?.name || '')));
  const hits = Object.keys(users || {}).filter((u) => u !== name && u.toLowerCase() === name.toLowerCase() && !charted.has(u));
  return hits.length === 1 ? users[hits[0]] : null;
}

export function signInWord(si, reading, now = Date.now()) {
  if (!si?.read) return '';
  return si.at ? `SSH sign-in ${age(si.at, now)}` : `no SSH sign-in in ${DAYS(reading)} days`;
}

export function unusedCount(nodes, reading) {
  let n = 0;
  for (const node of nodes || []) {
    for (const a of Array.isArray(node?.accounts) ? node.accounts : []) {
      const si = signInOf(node.id, a, reading, node.accounts);
      if (si.read && !si.at) n += 1;
    }
  }
  return n;
}
