
import { upstreamOf } from './overview-upstreams-model.js';

export const currentPoll = (seq, latest) => seq === latest;

export function tally(ids, feedNodes) {
  const nodes = feedNodes || {};
  let dark = 0;
  let caused = 0;
  const darkIds = [];
  for (const id of ids || []) {
    const info = nodes[id];
    if (!info || !info.state || info.state === 'healthy') continue;
    if (info.state === 'down') {
      if (info.cause && !upstreamOf(info.cause)) caused++;
      else { dark++; darkIds.push(id); }
    }
  }
  return { dark, caused, darkIds };
}

export function colophonText(dark, caused, firstName, upstream = '') {
  if (dark > 0) {
    const behind = caused
      ? ` — ${caused} host${caused === 1 ? '' : 's'} behind ${dark === 1 ? 'it' : 'them'}`
      : '';
    return dark === 1
      ? `⚠ ${firstName}${upstream ? ` (behind ${upstream})` : ''} has gone dark${behind}`
      : `⚠ ${dark} hosts are dark${behind}`;
  }
  if (caused > 0) {
    return `⚠ ${caused} host${caused === 1 ? '' : 's'} still unreachable`;
  }
  return '';
}

export function unheardNow({ feed = null, last = {}, lost = false } = {}) {
  const nodes = feed?.nodes || {};
  const silent = feed?.unheard || {};
  const out = {};
  for (const id of new Set([...Object.keys(silent), ...(lost ? Object.keys(last) : [])])) {
    if (nodes[id]?.state) continue;
    out[id] = { by: silent[id] || '', was: last[id] || '' };
  }
  return out;
}

export function lastHeard(feed, last = {}) {
  const out = {};
  for (const [id, info] of Object.entries(feed?.nodes || {})) if (info?.state) out[id] = info.state;
  for (const id of Object.keys(feed?.unheard || {})) if (!out[id] && last[id]) out[id] = last[id];
  return out;
}

export function unheardWords({ was = '' } = {}, name = '') {
  const why = name ? `Not heard: ${name} is silent.` : 'Not heard: the map is not being updated.';
  return was ? `${why} Last known: ${was}.` : why;
}

export function colophonLook({ warning = '', silentNote = '', fallback = '' } = {}) {
  if (silentNote) return { text: silentNote, alarm: false, silent: true };
  if (warning) return { text: warning, alarm: true, silent: false };
  return { text: fallback, alarm: false, silent: false };
}
