
const list = (v) => (Array.isArray(v) ? v : []);
const blank = (v) => v === undefined || v === null || String(v).trim() === '';

export const CYCLE_WORDS = { monthly: 'a month', annual: 'a year', multi_year: 'a term', one_time: 'once' };
export const CATEGORY_WORDS = {
  subscription: 'SUBSCRIPTIONS', saas: 'SOFTWARE SERVICES', licence: 'LICENCES', domain: 'DOMAINS',
  certificate: 'CERTIFICATES', support: 'SUPPORT CONTRACTS', insurance: 'INSURANCE',
  warranty: 'WARRANTIES', hardware: 'HARDWARE', other: 'OTHER',
};

export function band(r) {
  const row = r || {};
  const days = row.days_left;
  if (row.status === 'cancelled' || row.status === 'expired') return { cls: 's-unknown', word: row.status };
  if (days === null || days === undefined) return { cls: 's-unknown', word: 'no date' };
  if (days < 0) return { cls: 's-lapsed', word: `${-days}d past` };
  if (row.attention) return { cls: 's-soon', word: days === 0 ? 'today' : `${days}d left` };
  if (days <= 90) return { cls: 's-watch', word: `${days}d left` };
  return { cls: 's-calm', word: `${days}d left` };
}

export function money(amount, currency = 'USD') {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '';
  const fixed = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency || 'USD'} ${n < 0 ? '-' : ''}${fixed}`;
}

export function costLine(r) {
  const row = r || {};
  const each = `${money(row.cost, row.currency)} ${CYCLE_WORDS[row.cycle] || ''}`.trim();
  return Number(row.quantity) > 1 ? `${each} × ${row.quantity}` : each;
}

export function headParts(summary) {
  const s = summary || {};
  const alarms = [];
  if (s.lapsed) alarms.push(`${s.lapsed} past ${s.lapsed === 1 ? 'its' : 'their'} date`);
  const coming = Math.max(0, (s.attention || 0) - (s.lapsed || 0));
  if (coming) alarms.push(`${coming} inside ${coming === 1 ? 'its' : 'their'} notice window`);
  if (s.auto_renews_unreviewed) {
    alarms.push(`${s.auto_renews_unreviewed} renew${s.auto_renews_unreviewed === 1 ? 's' : ''} by ${s.auto_renews_unreviewed === 1 ? 'itself' : 'themselves'} within 30 days, not yet looked at`);
  }
  const spend = Object.entries(s.by_currency || {}).map(([cur, box]) => {
    const parts = [`${money(box.yearly, cur)} a year`, `${money(box.monthly, cur)} a month`];
    const due = box.windows?.['90'];
    if (due?.count) parts.push(`${money(due.at_stake, cur)} due within 90 days`);
    if (box.committed) parts.push(`${money(box.committed, cur)} paid once or on a term`);
    return parts.join(' · ');
  });
  const hikes = list(s.price_hikes).map((h) => `${h.name} +${h.pct}%`);
  return { alarms, spend, hikes, tracked: s.tracked || 0 };
}

export function groups(rows) {
  const out = new Map();
  for (const r of list(rows)) {
    const key = r?.category || 'other';
    if (!out.has(key)) out.set(key, { key, head: CATEGORY_WORDS[key] || key.toUpperCase(), members: [], attention: 0, lapsed: 0 });
    const g = out.get(key);
    g.members.push(r);
    if (r.days_left !== null && r.days_left !== undefined && r.days_left < 0 && (r.status === 'active' || r.status === 'watch')) g.lapsed += 1;
    else if (r.attention) g.attention += 1;
  }
  return [...out.values()];
}

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function check(r) {
  const row = r || {};
  const out = [];
  if (blank(row.name)) out.push({ field: 'name', text: 'It needs a name.' });
  if (!(typeof row.cost === 'number' && Number.isFinite(row.cost) && row.cost >= 0)) out.push({ field: 'cost', text: 'A number, zero or more.' });
  if (!/^[A-Za-z]{3}$/.test(String(row.currency || ''))) out.push({ field: 'currency', text: 'Three letters, as USD.' });
  if (!whole(row.quantity, 0, 1000000)) out.push({ field: 'quantity', text: 'A whole number, zero or more.' });
  if (!whole(row.notice_days, 0, 730)) out.push({ field: 'notice_days', text: 'A whole number of days, 0 to 730.' });
  if (!blank(row.term_years) && !whole(row.term_years, 1, 50)) out.push({ field: 'term_years', text: 'A whole number of years, 1 to 50.' });
  if (!blank(row.renews) && !/^\d{4}-\d{2}-\d{2}$/.test(String(row.renews))) out.push({ field: 'renews', text: 'A day, as 2027-01-31.' });
  if (!blank(row.url) && !/^https?:\/\/\S+$/.test(String(row.url))) out.push({ field: 'url', text: 'An address starts with http:// or https://.' });
  return out;
}

export function problemsByField(problems) {
  const byField = {};
  const general = [];
  for (const p of list(problems)) {
    const m = /^([a-z_]+): (.+)$/.exec(String(p));
    if (m) (byField[m[1]] = byField[m[1]] || []).push(m[2].charAt(0).toUpperCase() + m[2].slice(1));
    else general.push(String(p));
  }
  return { byField, general };
}

export function importLine(done) {
  const d = done || {};
  const bits = [];
  if (d.added) bits.push(`${d.added} added`);
  if (d.changed) bits.push(`${d.changed} changed`);
  if (d.unchanged) bits.push(`${d.unchanged} already the same`);
  const notes = list(d.notes).length ? ` ${list(d.notes).join('; ')}.` : '';
  return `Imported: ${bits.join(', ') || 'nothing'}.${notes}`;
}
