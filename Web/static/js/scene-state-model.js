
const DAY = 86400000;

export function age(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const ms = Math.max(0, now - t);
  if (ms < 3600000) return `${Math.max(1, Math.round(ms / 60000))} min ago`;
  if (ms < DAY) return `${Math.round(ms / 3600000)} h ago`;
  const d = Math.floor(ms / DAY);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

const newest = (isos) => isos.filter((v) => Number.isFinite(Date.parse(v || '')))
  .sort((a, b) => Date.parse(b) - Date.parse(a))[0] || '';

const line = (mark, word, facts = [], tail = '') => ({ mark, word, facts: facts.filter(Boolean), tail });

export function threatsState(body, now = Date.now()) {
  if (!body) return null;
  const s = body.summary || {};
  const hosts = Array.isArray(body.hosts) ? body.hosts : [];
  if (body.enabled === false) {
    return hosts.length
      ? line('○', 'OFF', ['this is what was kept', `${hosts.length} ${hosts.length === 1 ? 'machine' : 'machines'}`], 'on: ATLAS_THREATS=1')
      : line('○', 'OFF', ['nothing kept'], 'on: ATLAS_THREATS=1');
  }
  if (!hosts.length) return line('○', 'WAITING', ['on, nothing heard yet'], 'off: ATLAS_THREATS');
  const heard = hosts.filter((h) => h.state !== 'stale');
  if (!heard.length) {
    return line('◐', 'STALE', [`last heard ${age(newest(hosts.map((h) => h.reported_at)), now)}`], 'off: ATLAS_THREATS');
  }
  const p = s.places;
  const reporting = p && p.expected
    ? `${p.reporting} of ${p.expected} ${p.expected === 1 ? 'machine' : 'machines'} reporting`
    : `${heard.length} ${heard.length === 1 ? 'machine' : 'machines'} reporting`;
  return line('●', 'LIVE', [reporting, `last heard ${age(newest(heard.map((h) => h.reported_at)), now)}`], 'off: ATLAS_THREATS');
}

export function tripwiresState(ov, now = Date.now(), unread = false) {
  if (unread) return line('◐', 'NOT READ', [ov ? 'showing the last answer' : 'no answer yet']);
  if (!ov) return null;
  const decoys = ov.sources?.decoys || {};
  const hook = ov.sources?.webhook || {};
  const silent = Array.isArray(hook.lost) ? hook.lost.length : 0;
  const hookFacts = hook.contact === 'ok'
    ? [`webhook last heard ${age(hook.last_heard, now)}`,
       silent ? `${silent} ${silent === 1 ? 'heartbeat' : 'heartbeats'} lost` : '']
    : hook.contact === 'lost' ? ['webhook heartbeat lost', `last heard ${age(hook.last_heard, now)}`]
    : hook.contact === 'waiting' ? ['webhook on, nothing heard yet'] : [];
  if (hook.contact === 'lost') {
    return line('◐', 'STALE', [decoys.contact === 'ok' ? 'decoy feed answering'
      : decoys.contact === 'lost' ? 'decoy feed not answering' : '', ...hookFacts]);
  }
  if (decoys.contact === 'ok') return line('●', 'LIVE', ['decoy feed answering', ...hookFacts]);
  if (decoys.contact === 'lost') return line('◐', 'STALE', ['decoy feed not answering', ...hookFacts]);
  if (hook.contact === 'ok') return line('●', 'ON', hookFacts);
  if (hook.contact === 'waiting') return line('○', 'WAITING', ['on, nothing heard yet']);
  return line('○', 'OFF', ['no decoy feed, no webhook'], 'on: Settings, Sources or ATLAS_TRIPWIRES_WEBHOOK');
}


export function accountsState(surveyed, expected) {
  if (!surveyed) return line('○', 'WAITING', ['no roster charted yet']);
  return line('●', 'CHARTED', [`${surveyed} of ${expected} hosts charted`]);
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
const TONE = { '●': 'up', '◐': 'warn', '○': 'dim' };

export function stateHTML(st) {
  if (!st) return '';
  return `<span class="sst-mark sst-${TONE[st.mark] || 'dim'}">${esc(st.mark)}</span>` +
    `<span class="sst-word">${esc(st.word)}</span>` +
    st.facts.map((f) => `<span class="sst-fact"> · ${esc(f)}</span>`).join('') +
    (st.tail ? `<span class="sst-tail"> · ${esc(st.tail)}</span>` : '');
}
