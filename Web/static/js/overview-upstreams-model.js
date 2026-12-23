
import { plainT } from './overview-model.js';

export const TROUBLE = ['down', 'degraded', 'maintenance'];

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const nameOf = (row) => text(row?.name) || text(row?.id);
const spoken = (...parts) => parts.filter(Boolean).join(' ');
const stopped = (s) => (s && !/[.!?]$/.test(s) ? `${s}.` : s);
const opened = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function listed(names, t) {
  return names.length < 2 ? (names[0] || '')
    : t('ov_up_and', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

const hosts = (n, t) => t(n === 1 ? 'ov_up_hosts_one' : 'ov_up_hosts', { n });

export const upstreamOf = (cause) => (typeof cause === 'string' && cause.startsWith('up:') ? cause.slice(3) : '');

export function causeName(cause, data) {
  if (typeof cause !== 'string') return '';
  const uid = upstreamOf(cause);
  const row = list(uid ? data?.upstreams : data?.nodes).find((x) => x?.id === (uid || cause));
  return (row && nameOf(row)) || cause;
}

export function split(tile) {
  const offline = tile?.relay === 'silent';
  const none = !offline && Array.isArray(tile?.rows) && !tile.rows.length;
  const out = { offline, none, trouble: [], up: [], unheard: [], unwatched: [] };
  if (offline) return out;
  for (const row of list(tile?.rows)) {
    if (!row || !row.id) continue;
    if (TROUBLE.includes(row.state)) out.trouble.push(row);
    else if (row.watched === false) out.unwatched.push(row);
    else if (row.state === 'healthy') out.up.push(row);
    else out.unheard.push(row);
  }
  out.trouble.sort((a, z) => TROUBLE.indexOf(a.state) - TROUBLE.indexOf(z.state));
  return out;
}

const vendorSays = (row) => row?.verdict === 'theirs' || row?.verdict === 'planned';

const troubleSentence = (row, t) =>
  t(vendorSays(row) ? `ov_up_head_${row.state}` : 'ov_up_head_unreachable', { name: nameOf(row) });

export function headSentence(tile, t) {
  const { trouble } = split(tile);
  if (!trouble.length) return '';
  if (trouble.length === 1) return troubleSentence(trouble[0], t);
  const allOurs = trouble.every((row) => row.verdict === 'ours');
  return t(allOurs ? 'ov_up_head_ours' : 'ov_up_head_many', { n: trouble.length });
}

export function offlineLine(tile, t) {
  return split(tile).offline ? t('ov_up_offline_all') : '';
}

const lastSaid = (row) => (['down', 'degraded'].includes(row?.feed?.last) ? row.feed.last : '');

const answered = (feed) => Boolean(list(feed?.missing).length || Object.keys(feed?.components || {}).length
  || text(feed?.incident) || text(feed?.text));

export function rowWord(row, t) {
  if (TROUBLE.includes(row?.state) || row?.state === 'healthy') return t(`ov_up_${row.state}`);
  if (row?.watched === false) return t('ov_up_unwatched');
  return t(row?.verdict === 'offline' ? 'ov_up_offline' : 'ov_up_unheard');
}

function checkClause(row, t) {
  const state = row?.probe?.state;
  if (state === 'healthy') return t('ov_up_check_answers');
  return state === 'down' || state === 'degraded' ? t('ov_up_check_agrees') : '';
}

const unconfirmed = (row) => (!row.feed ? 'nofeed' : row.feed.state === 'healthy' ? 'well' : 'quiet');

export function rowDetail(row, t, when) {
  let who = '';
  let meaning = '';
  if (vendorSays(row)) {
    const wanted = row.verdict === 'planned' ? TROUBLE : ['down', 'degraded'];
    const parts = Object.entries(row.feed?.components || {})
      .filter(([, state]) => wanted.includes(state)).map(([name]) => name);
    const key = row.verdict === 'planned' ? 'ov_up_planned' : 'ov_up_per_vendor';
    who = parts.length ? t(`${key}_parts`, { parts: listed(parts, t) }) : t(key);
    meaning = row.verdict === 'theirs' ? checkClause(row, t) : '';
  } else if (row.verdict === 'ours' || row.verdict === 'unconfirmed') {
    who = t('ov_up_per_check');
    meaning = t(row.verdict === 'ours' ? 'ov_up_ours_why' : `ov_up_unconfirmed_${unconfirmed(row)}_why`);
  }
  const at = row.since ? when(row.since) : '';
  if (who) who = at ? t('ov_up_since', { what: who, when: at }) : who;
  return spoken(stopped(who), meaning, reliesLine(row, t));
}

function reliesLine(row, t) {
  const named = list(row.sites).filter(nameOf);
  const n = count(row.relied_on_by?.places);
  if (!named.length) return n ? t(n === 1 ? 'ov_up_hosts_rely_one' : 'ov_up_hosts_rely', { n }) : '';
  const here = named.reduce((sum, site) => sum + count(site.places), 0);
  const outside = Math.max(0, n - here);
  const key = `ov_up_relies${here ? '' : '_bare'}${named.length === 1 ? '_one' : ''}`;
  let said = t(key, { sites: listed(named.map(nameOf), t), hosts: hosts(here, t) });
  if (outside) said = t(here ? 'ov_up_outside' : 'ov_up_outside_bare', { what: said, hosts: hosts(outside, t) });
  return stopped(said);
}

const feedLost = (row) => Boolean(row.feed_silent || text(row.feed?.trouble) || lastSaid(row));

export function foldLine(parts, t) {
  const kinds = ['up', 'unheard', 'unwatched'].filter((k) => parts[k].length);
  if (!kinds.length) return null;
  const named = (rows, keep) => rows.map((row) => ({ id: row.id, name: nameOf(row), keep }));
  return {
    names: [...named(parts.unheard, true), ...named(parts.up.filter(feedLost), true),
            ...named(parts.unwatched, false), ...named(parts.up.filter((row) => !feedLost(row)), false)],
    say: kinds.map((k) => t(`ov_up_n_${k}`, { n: parts[k].length })).join(' · '),
  };
}

export function calm(tile, t) {
  const { up } = split(tile);
  return up.length && up.length === tile.charted ? t('ov_up_calm') : '';
}

export function verdictLine(row, t) {
  switch (row?.verdict) {
    case 'theirs': return spoken(t('ov_up_v_theirs'), checkClause(row, t));
    case 'unconfirmed': return t(`ov_up_v_unconfirmed_${unconfirmed(row)}`);
    case 'unheard':
      if (!lastSaid(row)) return t('ov_up_v_unheard');
      return t(`ov_up_v_${answered(row.feed) ? 'unsaid' : 'unheard'}_${lastSaid(row)}`);
    case 'unwatched': case 'offline': case 'planned': case 'ours':
      return t(`ov_up_v_${row.verdict}`);
    default: return row?.feed_silent ? t('ov_up_v_feed_silent') : '';
  }
}

function feedSignal(row, t, when) {
  const feed = row.feed;
  if (!feed) return { word: '', text: t(row.watched === false ? 'ov_up_not_asked' : 'ov_up_no_feed') };
  const known = TROUBLE.includes(feed.state) || feed.state === 'healthy';
  const incident = [text(feed.incident), text(feed.text)].filter(Boolean).join(': ');
  const missing = list(feed.missing).filter(Boolean);
  let said = stopped(incident);
  if (!said && !known) said = stopped(opened(text(feed.trouble)));
  if (!said && feed.state === 'healthy') said = t('ov_up_feed_well');
  const updated = feed.updated ? when(feed.updated) : '';
  const last = !known && lastSaid(row) && feed.last_at ? when(feed.last_at) : '';
  return {
    word: t(known ? `ov_up_${feed.state}` : 'ov_up_not_answering'),
    text: spoken(said, last && t('ov_up_last_heard', { when: last }), updated && t('ov_up_updated', { when: updated }),
      missing.length && t('ov_up_missing', { parts: missing.join(', ') })),
  };
}

function probeSignal(row, t) {
  const probe = row.probe;
  if (!probe) return { word: '', text: t(row.watched === false ? 'ov_up_not_asked' : 'ov_up_no_probe') };
  const host = text(probe.asks) || t('ov_up_it');
  if (probe.state === 'healthy') {
    return { word: Number.isFinite(probe.ms) ? t('ov_up_ms', { n: probe.ms }) : t('ov_up_answering'),
             text: t('ov_up_probe_answers', { host }) };
  }
  if (!TROUBLE.includes(probe.state)) return { word: t('ov_up_unheard'), text: '' };
  const why = text(probe.why);
  return { word: t(`ov_up_${probe.state}`),
           text: stopped(why ? t('ov_up_probe_failed_why', { host, why }) : t('ov_up_probe_failed', { host })) };
}

function relaySignal(row, t) {
  if (row.relay === 'ok') return { word: t('ov_up_answering'), text: t('ov_up_relay_ok') };
  if (row.relay === 'silent') return { word: t('ov_up_silent'), text: t('ov_up_relay_silent') };
  return { word: '', text: t('ov_up_no_relay') };
}

export function detail(row, t, when) {
  const r = row || {};
  const known = TROUBLE.includes(r.state) || r.state === 'healthy';
  const since = known && r.since ? when(r.since) : '';
  const word = r.verdict === 'unheard' && !lastSaid(r) ? t('ov_up_unheard_yet') : rowWord(r, t);
  const watching = list(r.watching).filter(Boolean);
  return {
    title: t('ov_up_detail', { name: nameOf(r) }),
    state: text(r.state),
    word,
    since,
    line: since ? t('ov_up_since', { what: word, when: since }) : word,
    verdict: verdictLine(r, t),
    signals: [
      { key: 'feed', label: t('ov_up_feed'), ...feedSignal(r, t, when) },
      { key: 'probe', label: t('ov_up_probe'), ...probeSignal(r, t) },
      { key: 'relay', label: t('ov_up_relay'), ...relaySignal(r, t) },
    ],
    relied: list(r.sites).filter((s) => s && s.id)
      .map((s) => ({ id: s.id, name: nameOf(s), n: count(s.places), say: hosts(count(s.places), t) })),
    watching: watching.length ? t('ov_up_watching', { parts: watching.join(', ') }) : '',
  };
}

export function siteTags(blocks, t = plainT) {
  const by = Object.create(null);
  for (const block of Object.values(blocks || {})) {
    if (!block || !TROUBLE.includes(block.state)) continue;
    for (const site of list(block.relied_on_by?.sites)) (by[site] ||= []).push(block);
  }
  const out = [];
  for (const [site, rows] of Object.entries(by)) {
    rows.sort((a, z) => (TROUBLE.indexOf(a.state) - TROUBLE.indexOf(z.state)) || nameOf(a).localeCompare(nameOf(z)));
    const more = rows.length - 1;
    const say = troubleSentence(rows[0], t).replace(/[.]$/, '');
    const word = t(`ov_up_word_${vendorSays(rows[0]) ? rows[0].state : 'unreachable'}`);
    out.push([site, { state: rows[0].state, name: nameOf(rows[0]), more, word,
                      say: more ? t(more === 1 ? 'ov_up_say_more_one' : 'ov_up_say_more', { say, n: more }) : say }]);
  }
  return Object.fromEntries(out);
}
