
import { fill } from './words-model.js';
import { checkAsk } from './menu-model.js';

export const UP_THRESHOLD = 99.5;
export const DOWN_THRESHOLD = 50;

const DAY_S = 86400;
const GAP_S = 2 * 3600;

export const HISTORY_TEXT = {
  hist_30d: '30 days',
  hist_answer_time: 'Answer time',
  hist_none: 'No check history yet.',
  hist_day_ok: '{day} · {pct}% ({n} checks)',
  hist_day_one: '{day} · {pct}% (1 check)',
  hist_day_none: '{day} · nothing asked',
};

export const plainT = (key, vars) => fill(HISTORY_TEXT[key] ?? key, vars);

export function classifyDay(up, answered) {
  if (!(answered > 0)) return 'none';
  const pct = (100 * up) / answered;
  if (pct >= UP_THRESHOLD) return 'up';
  if (pct < DOWN_THRESHOLD) return 'down';
  return 'partly';
}

const isoDay = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

export function dailyMarks(hours, nowSec = Math.floor(Date.now() / 1000), days = 30, t = plainT) {
  const today0 = Math.floor(nowSec / DAY_S) * DAY_S;
  const start0 = today0 - (days - 1) * DAY_S;
  const buckets = new Map();
  for (const h of Array.isArray(hours) ? hours : []) {
    if (!h || typeof h.at !== 'number') continue;
    const d0 = Math.floor(h.at / DAY_S) * DAY_S;
    if (d0 < start0 || d0 > today0) continue;
    const ans = (Number(h.healthy) || 0) + (Number(h.degraded) || 0) + (Number(h.down) || 0);
    const up = (Number(h.healthy) || 0) + (Number(h.degraded) || 0);
    const cur = buckets.get(d0) || { up: 0, answered: 0 };
    cur.up += up;
    cur.answered += ans;
    buckets.set(d0, cur);
  }
  const marks = [];
  let hasAny = false;
  for (let i = 0; i < days; i++) {
    const d0 = start0 + i * DAY_S;
    const day = isoDay(d0);
    const b = buckets.get(d0) || { up: 0, answered: 0 };
    const state = classifyDay(b.up, b.answered);
    const pct = b.answered > 0 ? (100 * b.up) / b.answered : null;
    if (b.answered > 0) hasAny = true;
    const title = b.answered > 0
      ? t(b.answered === 1 ? 'hist_day_one' : 'hist_day_ok', { day, pct: pct.toFixed(2), n: b.answered })
      : t('hist_day_none', { day });
    marks.push({ day, state, pct, answered: b.answered, title });
  }
  return { marks, hasAny };
}

export function latencySeries(hours, w = 160, h = 26) {
  const pts = (Array.isArray(hours) ? hours : [])
    .filter((r) => r && Number.isFinite(r.at) && Number.isFinite(r.ms_mean))
    .sort((a, b) => a.at - b.at);
  if (!pts.length) return { segments: [], latestMs: null, meanMs: null, minMs: null, maxMs: null };
  const t0 = pts[0].at;
  const t1 = pts[pts.length - 1].at;
  const maxVal = Math.max(10, ...pts.map((p) => p.ms_mean));
  const xs = (at) => (t1 > t0 ? ((at - t0) / (t1 - t0)) * w : w / 2);
  const ys = (v) => h - (Math.max(0, v) / maxVal) * (h - 2) - 1;

  const groups = [[pts[0]]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].at - pts[i - 1].at > GAP_S) groups.push([pts[i]]);
    else groups[groups.length - 1].push(pts[i]);
  }
  const segments = groups
    .filter((g) => g.length >= 2)
    .map((g) => g.map((p) => `${xs(p.at).toFixed(1)},${ys(p.ms_mean).toFixed(1)}`).join(' '));

  const means = pts.map((p) => p.ms_mean);
  const mins = pts.map((p) => p.ms_min).filter(Number.isFinite);
  const maxs = pts.map((p) => p.ms_max).filter(Number.isFinite);
  const meanMs = Math.round(means.reduce((a, b) => a + b, 0) / means.length);
  return {
    segments,
    latestMs: Math.round(means[means.length - 1]),
    meanMs,
    minMs: mins.length ? Math.round(Math.min(...mins)) : Math.round(Math.min(...means)),
    maxMs: maxs.length ? Math.round(Math.max(...maxs)) : Math.round(Math.max(...means)),
  };
}

export function hasRecordedCheck(kind, data, id, opts = {}) {
  const nonShadow = data && typeof data === 'object'
    ? { ...data, meta: { ...(data.meta || {}), shadow_kuma: false } }
    : data;
  return checkAsk(kind, nonShadow, id, opts) === true;
}

export const historyPath = (key, days = 30) =>
  `api/v2/checks/history/${String(key).split('/').map(encodeURIComponent).join('/')}?days=${days}`;
