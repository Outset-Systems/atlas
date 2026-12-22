
import { agoSince } from './words-model.js';

const VOICE_OF_STATE = { lit: 'speaking', stirred: 'stirred', quiet: 'silent', unheard: 'unheard' };
const RANK = { speaking: 0, stirred: 1, unheard: 1.5, silent: 2 };

const voiceOf = (v) => (v in RANK ? v : 'unheard');

export function familyOf(t) {
  const f = String(t?.family || '').trim();
  if (f === 'honeypot' || f === 'token') return f;
  return String(t?.kind || '').startsWith('honeypot') ? 'honeypot' : 'token';
}

export const TURNED_AWAY_SHOWN_MS = 7 * 86400 * 1000;
export function turnedAway(sources, now = Date.now()) {
  const at = sources?.webhook?.last_refused;
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) && now - t < TURNED_AWAY_SHOWN_MS ? String(at) : '';
}

export function listening(sources) {
  const d = sources?.decoys || {};
  const w = sources?.webhook || {};
  const on = [];
  const lost = [];
  if (d.contact && d.contact !== 'off') (d.contact === 'ok' ? on : lost).push('decoys');
  if (w.contact === 'ok') on.push('webhook');
  else if (w.contact === 'lost') lost.push('webhook');
  const waiting = w.contact === 'waiting';
  const silent = Array.isArray(w.lost) ? w.lost.map(String) : [];
  if (!on.length && !lost.length) return { verdict: waiting ? 'waiting' : 'unset', on, lost, waiting, silent };
  return { verdict: lost.length ? 'lost' : 'ok', on, lost, waiting, silent };
}

export function readOutcome(status) {
  if (status >= 200 && status < 300) return 'ok';
  return status === 403 ? 'not-admin' : 'failed';
}

export function unreadHead(unread, had) {
  if (!unread) return null;
  return { verdict: 'NOT READ',
           sub: 'The tripwires could not be read just now, so the map cannot know whether one has been touched. '
             + (had ? 'What is below is the last answer it got, and may be out of date.'
                    : 'What is below is the chart and what the decoy feed says, without the webhook.') };
}

export function litCount(overview, feedStones) {
  const speaking = Object.entries(feedStones || {}).filter(([, s]) => s && s.state === 'speaking');
  if (!overview || !Array.isArray(overview.tripwires)) return speaking.length;
  const charted = new Set(overview.tripwires.map((t) => String(t.id)));
  const lit = overview.tripwires.filter((t) => t.lit && !t.retired).length;
  return lit + speaking.filter(([id]) => !charted.has(String(id))).length;
}

export function legacySources(signalsSources) {
  if (!signalsSources || !('deception' in signalsSources)) {
    return { decoys: { contact: 'off' }, webhook: { contact: 'off' } };
  }
  return { decoys: { contact: signalsSources.deception === 'ok' ? 'ok' : 'lost' },
           webhook: { contact: 'off' } };
}

export function roster({ overview = null, charted = [], live = {} } = {}) {
  let rows;
  if (overview && Array.isArray(overview.tripwires)) {
    rows = overview.tripwires.map((t) => ({ ...t, voice: VOICE_OF_STATE[t.state] || 'unheard' }));
    const have = new Set(rows.map((t) => String(t.id)));
    for (const [id, info] of Object.entries(live || {})) {
      if (have.has(String(id))) continue;
      rows.push({ id, ...info, voice: voiceOf(info?.state), uncharted: true });
    }
  } else {
    const byId = new Map();
    for (const s of charted) if (s && s.id) byId.set(s.id, { ...s });
    for (const [id, info] of Object.entries(live || {})) {
      byId.set(id, { ...(byId.get(id) || { id }), ...info, id });
    }
    rows = [...byId.values()].map((s) => ({ ...s, voice: voiceOf(s.state) }));
  }
  return rows.sort((a, z) => (RANK[a.voice] - RANK[z.voice])
    || String(a.name || a.id).localeCompare(String(z.name || z.id)));
}

export function byFamily(rows) {
  const out = { honeypot: [], token: [] };
  for (const r of rows) out[familyOf(r)].push(r);
  return out;
}

export const ago = (iso, now = Date.now()) => agoSince(iso, now, { seconds: true }) || null;

const SOURCE_WORD = { opencanary: 'OpenCanary', canarytokens: 'Canarytokens',
                      generic: 'webhook', decoys: 'the decoy feed' };

export function tripLine(trip, now = Date.now()) {
  if (!trip) return '';
  const parts = [];
  const when = ago(trip.last_at || trip.at, now);
  parts.push(trip.signal ? String(trip.signal) : 'tripped');
  if (trip.src) parts.push(`from ${trip.src}${trip.port ? `:${trip.port}` : ''}`);
  else if (trip.port) parts.push(`on port ${trip.port}`);
  parts.push(`via ${SOURCE_WORD[trip.source] || trip.source || 'unknown'}`);
  if ((trip.count | 0) > 1) parts.push(`×${trip.count | 0}`);
  if (when) parts.push(when);
  return parts.join(' · ');
}

export function expiryNote(t) {
  const d = t?.expires_in_days;
  if (typeof d !== 'number') return null;
  if (d < 0) return { level: 'expired', text: `expired ${-d}d ago` };
  if (d <= 14) return { level: 'soon', text: `expires in ${d}d` };
  return { level: 'later', text: `expires ${t.expires}` };
}

export function watchByNode(rows, lost) {
  const nodes = new Map();
  let unplaced = 0, speaking = 0, total = 0, unheard = 0;
  for (const r of rows) {
    if (r.retired) continue;
    total++;
    const voice = lost ? 'unheard' : r.voice;
    if (voice === 'speaking') speaking++;
    if (voice === 'unheard') unheard++;
    if (!r.host) { unplaced++; continue; }
    const cur = nodes.get(r.host);
    if (!cur) nodes.set(r.host, { voice, count: 1 });
    else {
      cur.count++;
      if (RANK[voice] < RANK[cur.voice]) cur.voice = voice;
    }
  }
  return { nodes, unplaced, speaking, total, unheard };
}
