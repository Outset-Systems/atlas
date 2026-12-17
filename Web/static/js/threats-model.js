
const list = (v) => (Array.isArray(v) ? v : []);

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
export const WINDOWS = [7, 21, 30];
export const DEFAULT_WINDOW = 21;

export function band(h) {
  const row = h || {};
  if (row.state === 'exposed') {
    if (row.kev) return { cls: 's-lapsed', word: 'KEV' };
    if (row.worst === 'critical' || row.worst === 'high') return { cls: 's-lapsed', word: row.worst };
    return { cls: 's-soon', word: row.worst || 'exposed' };
  }
  if (row.state === 'stale') return { cls: 's-unknown', word: 'not heard' };
  if (row.state === 'accepted') return { cls: 's-unknown', word: 'accepted' };
  if (row.state === 'pending') return { cls: 's-unknown', word: 'matching' };
  if (row.state === 'partial') return { cls: 's-unknown', word: 'partial' };
  if (row.state === 'unsupported') return { cls: 's-unknown', word: 'not matched' };
  return { cls: 's-calm', word: 'clear' };
}

export const dayOf = (stamp) => String(stamp || '').slice(0, 10);

export const unreadWord = (n, more) =>
  `${Number(n || 0).toLocaleString('en-US')}${more ? '+' : ''} more ${n === 1 && !more ? 'advisory' : 'advisories'} not read in full`;

export const countWord = (n) => `${n} ${n === 1 ? 'advisory' : 'advisories'}`;

export function daysWord(n) {
  if (n === null || n === undefined) return '';
  if (n === 0) return 'today';
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

export const versionWord = (v) => (v ? String(v) : '—');

export function topFinding(h) {
  const fs = list(h?.findings);
  return fs.find((f) => !f.accepted) || fs[0] || null;
}

export function cards(summary) {
  const s = summary || {};
  const ch = (s.critical || 0) + (s.high || 0);
  return [
    { key: 'exposed', label: 'Exposed nodes', value: String(s.exposed || 0), tone: 'gilt',
      note: `of ${Math.max(0, (s.hosts || 0) - (s.stale || 0))} reporting${s.accepted ? ` · ${s.accepted} accepted` : ''}` +
        (s.stale ? ` · ${s.stale} not heard` : '') },
    { key: 'kev', label: 'KEV', value: String(s.kev || 0), tone: s.kev ? 'critical' : 'quiet', note: 'known exploited' },
    { key: 'ch', label: 'Critical or high', value: String(ch), tone: ch ? 'high' : 'quiet',
      note: `${s.critical || 0} critical · ${s.high || 0} high` },
    { key: 'oldest', label: 'Oldest open', value: s.oldest_days === null || s.oldest_days === undefined ? '—' : String(s.oldest_days),
      unit: s.oldest_days === null || s.oldest_days === undefined ? '' : (s.oldest_days === 1 ? 'day' : 'days'),
      tone: 'medium', note: s.oldest_host || 'nothing open' },
  ];
}

export function headParts(body) {
  const s = body?.summary || {};
  const alarms = [];
  if (s.kev) alarms.push(`${s.kev} with a known-exploited flaw`);
  if (s.critical || s.high) alarms.push(`${(s.critical || 0) + (s.high || 0)} critical or high`);
  const facts = [];
  const p = s.places;
  if (p && p.expected) {
    if (p.silent?.length) facts.push(`${p.silent.length} not reporting`);
    if (s.unplaced) facts.push(`${s.unplaced} not on the map`);
  }
  if (s.pending) facts.push(`${s.pending} waiting to be matched`);
  if (s.stale) {
    const days = Number(body?.stale_days) || 2;
    facts.push(`${s.stale} not heard from in ${days} days, not counted` +
      (s.stale_kev ? ` (${s.stale_kev} last had a known-exploited flaw)` : ''));
  }
  const f = body?.feeds || {};
  if (f.kev_at) facts.push(`catalogue read ${dayOf(f.kev_at)}`);
  return { alarms, facts, tracked: Boolean(s.hosts), error: f.error || '', enabled: body?.enabled !== false,
           silent: p?.silent || [] };
}

export function split(summary) {
  const kev = summary?.kev || 0;
  const total = summary?.exposed || 0;
  return { kev, not: Math.max(0, total - kev), total };
}

export function chart(history, w, h) {
  const days = list(history?.days);
  const m = { l: 30, r: 8, t: 22, b: 22 };
  const iw = Math.max(1, w - m.l - m.r);
  const ih = Math.max(1, h - m.t - m.b);
  const top = Math.max(4, ...days.map((d) => d.total || 0));
  const y = (v) => m.t + ih - (v / top) * ih;
  const slot = days.length ? iw / days.length : iw;
  const bw = Math.min(34, slot * 0.62);
  const xc = (i) => m.l + slot * i + slot / 2;
  const every = Math.max(days.length <= 7 ? 1 : days.length <= 21 ? 3 : 5, Math.ceil(50 / slot));
  const bars = days.map((d, i) => {
    let base = 0;
    const parts = [];
    for (const sev of SEVERITIES) {
      const n = d[sev] || 0;
      if (!n) continue;
      const kev = (d.kev || {})[sev] || 0;
      parts.push({ sev, n, kev, x: xc(i) - bw / 2, w: bw, y: y(base + n), h: y(base) - y(base + n),
        kevY: y(base + kev), kevH: y(base) - y(base + kev) });
      base += n;
    }
    return { day: d.day, total: d.total || 0, parts, x: m.l + slot * i, w: slot, cx: xc(i),
      label: (days.length - 1 - i) % every === 0 ? shortDay(d.day) : '' };
  });
  const ticks = Array.from({ length: top + 1 }, (_, v) => ({ v, y: y(v) }));
  const at = new Map(days.map((d, i) => [d.day, i]));
  const marks = [];
  for (const mk of list(history?.marks)) {
    if (!at.has(mk.day)) continue;
    const prev = marks.find((x) => x.day === mk.day);
    if (prev) prev.cves.push(mk.cve);
    else marks.push({ day: mk.day, x: xc(at.get(mk.day)), cves: [mk.cve] });
  }
  marks.sort((a, b) => a.x - b.x);
  let lastLabel = -Infinity;
  for (const mk of marks) {
    mk.label = mk.x - lastLabel >= 74;
    if (mk.label) lastLabel = mk.x;
  }
  return { bars, ticks, marks, top: m.t, bottom: m.t + ih, left: m.l, right: w - m.r, h };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : '';
}

export function barWords(bar) {
  if (!bar.total) return `${shortDay(bar.day)}: nothing exposed`;
  const parts = bar.parts.map((p) => `${p.n} ${p.sev}${p.kev ? ` (${p.kev} KEV)` : ''}`);
  return `${shortDay(bar.day)}: ${bar.total} exposed · ${parts.join(', ')}`;
}

export function groups(hosts) {
  const order = [
    ['exposed', 'EXPOSED NOW'], ['accepted', 'ACCEPTED'], ['stale', 'NOT HEARD FROM'], ['pending', 'WAITING TO BE MATCHED'],
    ['partial', 'PARTLY CHECKED'], ['unsupported', 'NOT MATCHED'], ['clear', 'CLEAR'],
  ];
  return order.map(([key, head]) => ({ key, head, members: list(hosts).filter((h) => h.state === key) }))
    .filter((g) => g.members.length);
}

export function systemWord(h) {
  return [h?.os, h?.platform === 'linux' && h?.packages ? `${h.packages} packages` : ''].filter(Boolean).join(' · ');
}

export function alsoLine(h) {
  const bits = [];
  if (h?.missing) bits.push(`${countWord(h.missing)} could not be read`);
  if (h?.unfixed) bits.push(`${h.unfixed} ${h.unfixed === 1 ? 'advisory touches' : 'advisories touch'} a package with no fix yet`);
  if (h?.routine) bits.push(`${h.routine} routine ${h.routine === 1 ? 'update' : 'updates'} with no CVE`);
  return bits.length ? `Also waiting: ${bits.join('; ')}.` : '';
}

export function checkAccept(fields, today) {
  const out = [];
  if (!fields?.vuln_id) out.push({ field: 'vuln_id', text: 'Pick the finding to accept.' });
  if (!String(fields?.reason || '').trim()) out.push({ field: 'reason', text: 'Say why: an acceptance is a record of a decision.' });
  if (fields?.expires_at && !(String(fields.expires_at) > String(today))) {
    out.push({ field: 'expires_at', text: 'Until must be a day after today, or left empty for good.' });
  }
  return out;
}

export const findingWord = (f) => `${f.vuln_id} · ${f.package}${f.kev ? ' · KEV' : ''}`;

export function kevFrom(body) {
  const nodes = list(body?.hosts).filter((h) => h.kev && h.node).map((h) => h.node);
  return { nodes: [...new Set(nodes)].sort(), kev: body?.summary?.kev || 0 };
}


export const PRESSED_REFUSED = 10;

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function pressureOf(h, reading) {
  if (!reading || !h) return null;
  const places = reading.places || {};
  const hosts = reading.hosts || {};
  return (h.node && places[h.node]) || hosts[slug(h.hostname)] || hosts[slug(String(h.hostname).split('.')[0])] || null;
}

export function pressureLine(fig) {
  if (!fig) return '';
  const bits = [];
  if (fig.ssh) bits.push(`SSH in the last day: ${fig.ssh.refused} refused · ${fig.ssh.accepted} signed in`);
  if (fig.crowdsec) bits.push(`its CrowdSec: ${fig.crowdsec.decisions} ${fig.crowdsec.decisions === 1 ? 'decision' : 'decisions'} of its own`);
  if (typeof fig.apt === 'number') bits.push(`apt: ${fig.apt} ${fig.apt === 1 ? 'upgrade' : 'upgrades'} waiting`);
  return bits.join(' · ');
}

export function pressed(h, fig) {
  if (!h?.kev || !fig) return false;
  return (fig.ssh?.refused || 0) >= PRESSED_REFUSED || Boolean(fig.crowdsec);
}

export function pressedFirst(members, reading) {
  const ms = list(members);
  return [...ms.filter((h) => pressed(h, pressureOf(h, reading))), ...ms.filter((h) => !pressed(h, pressureOf(h, reading)))];
}

export function aptSilent(reading) {
  const rows = list(reading?.apt_silent);
  if (!rows.length) return null;
  return { text: `apt sees upgrades waiting on ${rows.length} ${rows.length === 1 ? 'machine' : 'machines'} THREATS hears nothing from`,
           names: rows.map((r) => `${r.node || r.host} (${r.apt})`) };
}
