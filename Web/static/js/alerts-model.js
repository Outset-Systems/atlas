
import { fill } from './words-model.js';

export const ALERTS_TEXT = {
  alerts_loading: 'Reading the alerts…',
  alerts_failed: 'The alerts could not be read: {why}',

  alerts_on: 'On',
  alerts_off: 'Off',
  alerts_hosts: 'may send to {hosts}',
  alerts_no_hosts: 'no host is allowed',
  alerts_poll: 'looks every {n} s',
  alerts_poll_off: 'the poll is off',
  alerts_poll_stopped: 'the poll is not running',
  alerts_tick: 'last looked {when}',
  alerts_tick_never: 'has not looked yet',

  alerts_off_title: 'Alerts are off.',
  alerts_off_both: 'Atlas sends nothing until two settings are in its environment: ATLAS_ALERTS=1, and ATLAS_ALERT_HOSTS listing the hosts it may send to, for example ntfy.example:443. No host is listed yet.',
  alerts_off_flag: 'The hosts it may send to are listed in ATLAS_ALERT_HOSTS. Set ATLAS_ALERTS=1 as well to turn alerts on.',
  alerts_off_hosts: 'ATLAS_ALERTS is set, but ATLAS_ALERT_HOSTS lists no host, so there is nowhere Atlas may send. List them as host:port, for example ntfy.example:443.',
  alerts_off_restart: 'Restart Atlas after changing its environment. Destinations and rules can be made once it is on.',
  alerts_poll_needed: 'Alerts need the annals\' poll; it is off. Set ATLAS_ANNALS_POLL above 0 and run Atlas under gunicorn, or nothing will be sent.',
  alerts_poll_dead: 'Alerts need the annals\' poll, and it is not running: it runs under gunicorn, never under flask run. Nothing is sent until it does.',
  alerts_no_link: 'ATLAS_PUBLIC_URL is not set, so messages will carry no link to the host.',

  alerts_t_destinations: 'Destinations',
  alerts_t_digest: 'The daily digest',
  alerts_t_tripwires: 'Tripwires',
  alerts_t_renewals: 'Renewals',
  alerts_t_certificates: 'Certificates',
  alerts_t_rites: 'Scheduled jobs',
  alerts_t_deliveries: 'Deliveries',
  alerts_add_destination: 'Add a destination',
  alerts_add_rule: 'Add a rule',
  alerts_edit: 'Edit',
  alerts_remove: 'Remove',
  alerts_remove_sure: 'Yes, remove it',
  alerts_save: 'Save',
  alerts_cancel: 'Cancel',
  alerts_saving: 'Saving…',
  alerts_saved: 'Saved.',
  alerts_stale: 'Someone changed the alerts while you were editing. They have been read again: make your change once more.',
  alerts_refused: 'That was not saved: {why}',
  alerts_fix: 'That was not saved. Put these right first:',
  alerts_fix_form: 'That was not saved. The form says what to put right.',

  alerts_dest_none: 'There is nowhere to send yet. Add a destination first; a rule sends to one.',
  alerts_kind_ntfy: 'ntfy',
  alerts_kind_gotify: 'Gotify',
  alerts_kind_webhook: 'A JSON webhook',
  alerts_kind_discord: 'Discord',
  alerts_discord_url_hint: 'The webhook\'s address up to its id. The operator lists discord.com:443 in ATLAS_ALERT_HOSTS first.',
  alerts_discord_secret_hint: 'The token, the part of the webhook\'s address after the id: the server reads it from ATLAS_ALERT_SECRET_<NAME> or its _FILE; Atlas never stores it.',
  alerts_kind_slack: 'Slack',
  alerts_slack_url_hint: 'The webhook\'s address up to /services. The operator lists hooks.slack.com:443 in ATLAS_ALERT_HOSTS first.',
  alerts_slack_secret_hint: 'The three path parts after /services (T…/B…/token): the server reads them from ATLAS_ALERT_SECRET_<NAME> or its _FILE; Atlas never stores them.',
  alerts_kind_email: 'Email',
  alerts_email_url_hint: 'smtps://host:465 (implicit TLS) or smtp+starttls://host:587 (STARTTLS). The operator lists host:port in ATLAS_ALERT_HOSTS first.',
  alerts_email_user_hint: 'Optional SMTP login name. Pair with a named secret for the password, or leave both blank for an unauthenticated TLS relay.',
  alerts_email_secret_hint: 'The SMTP password: the server reads ATLAS_ALERT_SECRET_<NAME> or its _FILE; Atlas never stores it.',
  alerts_f_from: 'From',
  alerts_f_to: 'To',
  alerts_f_username: 'User name',
  alerts_f_name: 'Name',
  alerts_f_kind: 'Kind',
  alerts_f_url: 'Address',
  alerts_f_secret: 'Secret\'s name',
  alerts_secret_hint: 'The server reads ATLAS_ALERT_SECRET_<NAME> or its _FILE; Atlas never stores the secret.',
  alerts_hosts_hint: 'Only these hosts are allowed: {hosts}.',
  alerts_secret_none: 'no secret',
  alerts_secret_bound: 'secret from ATLAS_ALERT_SECRET_{name}',
  alerts_secret_unbound: 'the address changed, so ATLAS_ALERT_SECRET_{name} is not sent to it: edit it to name the secret again',
  alerts_f_bind: 'Send ATLAS_ALERT_SECRET_{name} to this address',
  alerts_test: 'Send a test',
  alerts_testing: 'Sending…',
  alerts_in_use: 'Rules send here: {names}. Change them first.',

  alerts_f_rule_name: 'Name',
  alerts_f_note: 'Note (for you; never sent)',
  alerts_f_states: 'When it goes',
  alerts_f_minutes: 'And stays for (minutes; 0 sends at once)',
  alerts_f_dest: 'Send to',
  alerts_f_enabled: 'On',
  alerts_pick: 'Pick one…',
  alerts_resolution: 'Atlas looks every {n} seconds, so a wait is measured to the nearest {n} seconds.',
  alerts_resolution_off: 'Atlas measures a wait at the annals\' poll, which is off.',
  alerts_rule_on: 'Send by this rule',
  alerts_rule_paused: 'paused',
  alerts_rule_over: 'over limit',
  alerts_suspended: 'Suspended: what it watches is hidden from a viewer with no groups, so nothing about it is sent.',
  alerts_suspended_check: 'Suspended: this target has no built-in check Atlas records, so nothing is sent.',
  alerts_suspended_prom: 'Suspended: Prometheus is not configured (ATLAS_PROM_URL is unset), so nothing is sent.',
  alerts_suspended_addr: 'Suspended: this host has no address Prometheus can be asked about, so nothing is sent.',
  alerts_rule_now: 'When {target} goes {states}, send to {dest} at once.',
  alerts_rule_wait: 'When {target} goes {states} and stays for {wait}, send to {dest}.',
  alerts_f_watch: 'Watch',
  alerts_w_state: 'State change',
  alerts_w_ms: 'Response time',
  alerts_w_uptime: 'Uptime',
  alerts_w_cpu: 'CPU',
  alerts_w_ram: 'Memory',
  alerts_w_disk: 'Disk',
  alerts_w_no_check: 'Needs a built-in check of its own. Add one in Check… to watch response time or uptime.',
  alerts_w_kuma: 'Watched by Kuma. Response time and uptime rules read Atlas\'s own built-in checks only.',
  alerts_w_no_prom: 'CPU, memory and disk rules need Prometheus (set Prometheus URL in Settings › Data sources).',
  alerts_w_no_addr: 'This host has no address or Prometheus instance to ask about.',
  alerts_f_limit_ms: 'Slower than (ms)',
  alerts_f_limit_uptime: 'Below (%)',
  alerts_f_limit_pct: 'Above (%)',
  alerts_f_window: 'Over',
  alerts_win_24h: '24 hours',
  alerts_win_7d: '7 days',
  alerts_win_30d: '30 days',
  alerts_win_90d: '90 days',
  alerts_rule_ms_now: 'When {target} is slower than {limit} ms, send to {dest} at once.',
  alerts_rule_ms_wait: 'When {target} is slower than {limit} ms and stays for {wait}, send to {dest}.',
  alerts_rule_uptime: 'When {target} has uptime below {limit}% over {window}, send to {dest}.',
  alerts_rule_cpu_now: 'When {target} has CPU above {limit}%, send to {dest} at once.',
  alerts_rule_cpu_wait: 'When {target} has CPU above {limit}% and stays for {wait}, send to {dest}.',
  alerts_rule_ram_now: 'When {target} has memory above {limit}%, send to {dest} at once.',
  alerts_rule_ram_wait: 'When {target} has memory above {limit}% and stays for {wait}, send to {dest}.',
  alerts_rule_disk_now: 'When {target} has a disk above {limit}%, send to {dest} at once.',
  alerts_rule_disk_wait: 'When {target} has a disk above {limit}% and stays for {wait}, send to {dest}.',
  alerts_check_resolution: 'This check asks every {every} seconds, and alerts look every {n} seconds.',
  alerts_check_short_wait: 'A wait shorter than the check\'s interval ({every} seconds) waits for at least two slow answers.',
  alerts_uptime_note: 'Checked once an hour from built-in check history. Needs a quarter of the window and 12 answered checks before it sends.',
  alerts_cpu_resolution: 'Prometheus averages CPU over 5 minutes before the wait begins. Atlas looks every {n} seconds.',
  alerts_cpu_resolution_off: 'Prometheus averages CPU over 5 minutes before the wait begins. Atlas measures a wait at the annals\' poll, which is off.',
  alerts_prom_dup_note: 'If Alertmanager already sends CPU, memory or disk alerts, keep them in one place or you will get two messages.',
  alerts_need_limit_ms: 'The response time limit is a whole number of milliseconds from {min} to {max}.',
  alerts_need_limit_uptime: 'The uptime limit is a percentage above 0 and at most 100.',
  alerts_need_limit_pct: 'The percentage limit is a number above 0 and below 100 (at most one decimal place).',
  alerts_need_window: 'Pick a window: 24 hours, 7 days, 30 days or 90 days.',
  alerts_over_ms: 'Over limit now: {value} ms (since {when}).',
  alerts_over_ms_nodate: 'Over limit now: {value} ms.',
  alerts_over_uptime: 'Over limit now: {value}% over {window} (since {when}).',
  alerts_over_uptime_nodate: 'Over limit now: {value}% over {window}.',
  alerts_over_cpu: 'Over limit now: CPU {value}% (since {when}).',
  alerts_over_cpu_nodate: 'Over limit now: CPU {value}%.',
  alerts_over_ram: 'Over limit now: memory {value}% (since {when}).',
  alerts_over_ram_nodate: 'Over limit now: memory {value}%.',
  alerts_over_disk: 'Over limit now: disk {value}% (since {when}).',
  alerts_over_disk_nodate: 'Over limit now: disk {value}%.',
  alerts_prom_blind: 'Prometheus is not answering (since {when}); CPU, memory and disk rules are paused.',
  alerts_prom_blind_nodate: 'Prometheus is not answering; CPU, memory and disk rules are paused.',
  alerts_status_over_one: '1 rule over limit',
  alerts_status_over_many: '{n} rules over limit',
  alerts_t_over: 'Over limit now',
  alerts_t_place: '{name}',
  alerts_t_collection: 'any host in the collection {name}',
  alerts_t_network: 'any host on the network {name}',
  alerts_t_gone_place: 'a host no longer on the map ({id})',
  alerts_t_gone_collection: 'a collection that no longer exists ({id})',
  alerts_t_gone_network: 'a network no longer on the map ({id})',
  alerts_t_service: 'the service {name}',
  alerts_t_gone_service: 'a service no longer on the map ({id})',
  alerts_t_rite: 'the job {name}',
  alerts_t_gone_rite: 'a job no longer on the map ({id})',
  alerts_f_rite: 'Job',
  alerts_rites_none: 'No rule on a scheduled job yet.',
  alerts_rites_uncharted: 'No scheduled jobs are charted on the map yet.',
  alerts_t_nothing: 'nothing yet',
  alerts_nowhere: 'nowhere yet',
  alerts_or: 'or',
  alerts_go_down: 'down',
  alerts_go_degraded: 'degraded',
  alerts_go_healthy: 'up',
  alerts_go_maintenance: 'into maintenance',
  alerts_go_slumbering: 'to sleep',
  alerts_go_none: 'anywhere yet',
  alerts_state_down: 'Down',
  alerts_state_degraded: 'Degraded',
  alerts_state_healthy: 'Up',
  alerts_state_maintenance: 'In maintenance',
  alerts_state_slumbering: 'Asleep',
  alerts_min_one: '1 minute',
  alerts_min_many: '{n} minutes',
  alerts_hour_one: 'an hour',
  alerts_hour_many: '{n} hours',

  alerts_need_name: 'Name it.',
  alerts_need_target: 'Pick what the rule watches.',
  alerts_need_state: 'Pick at least one state.',
  alerts_need_dest: 'Pick where to send it.',
  alerts_need_dest_first: 'Add a destination first.',
  alerts_need_minutes: 'The wait is a whole number of minutes, from 0 to 1440.',
  alerts_need_url: 'Give the address to send to.',
  alerts_need_kind: 'Pick {kinds}.',
  alerts_need_secret: 'Name the secret this kind sends; it cannot send without one.',
  alerts_bad_url: 'The address must start with https:// or http://.',
  alerts_bad_email_url: 'The address must start with smtps:// or smtp+starttls://.',
  alerts_bad_email_addr: 'Give a single plain email address (no display name, comma or line break).',
  alerts_need_email_user: 'An email secret needs a user name to log in with.',
  alerts_need_email_secret: 'A user name needs a named secret for its password.',
  alerts_bad_userinfo: 'The address may not carry a user name or password. Name a secret instead.',
  alerts_bad_query: 'The address may not carry a query (?…). Name a secret instead.',
  alerts_bad_host: '{host} is not in ATLAS_ALERT_HOSTS, so Atlas will not send there.',
  alerts_bad_fragment: 'The address may not carry a fragment (#…).',
  alerts_bad_ntfy: 'An ntfy address names its topic, as https://ntfy.example/atlas.',
  alerts_bad_gotify: 'A Gotify address is the server itself, or ends in /message.',
  alerts_bad_secret: 'A secret\'s name is capitals, digits and _ only, at most 40 of them, as NTFY_LAB.',
  alerts_need_hour: 'The hour is a whole number from 0 to 23.',
  alerts_need_cert_days: 'Certificate days are a whole number from 1 to 365.',
  alerts_need_review_days: 'Review days are a whole number from 1 to 3650.',

  alerts_f_digest_on: 'Send the digest',
  alerts_f_hour: 'Hour of the day (server time)',
  alerts_f_cert_days: 'Certificates lapsing within (days)',
  alerts_f_review_days: 'Hosts not checked in (days)',
  alerts_f_drift: 'Monitors the map has not charted',
  alerts_f_uncharted: 'Devices a source sees that the map has not charted',
  alerts_unsupported: 'not supported yet',
  alerts_digest_off: 'The daily digest is not sent.',
  alerts_f_tripwires_on: 'Send when a tripwire is touched',
  alerts_tripwires_off: 'Nothing is sent when a tripwire is touched. The annals still record it.',
  alerts_tripwires_line: 'When a tripwire is touched, send to {dest} at once. The message says that one was touched and when, never which or where.',
  alerts_f_renewals_on: 'Send when a renewal comes inside its notice window',
  alerts_renewals_off: 'Nothing is sent when a renewal comes due. RENEWALS and the digest still say so.',
  alerts_renewals_line: 'When a renewal comes inside its notice window, or past its date, send to {dest}. The message gives how many, never which or what they cost. What was already due when this is switched on is not sent.',
  alerts_f_certificates_on: 'Send when a certificate comes near lapsing',
  alerts_f_certificates_days: 'Notice window (days)',
  alerts_certificates_off: 'Nothing is sent when a certificate comes near lapsing. The overview and the digest still say so.',
  alerts_certificates_line: 'When a certificate is within {days} days of lapsing, or has lapsed, send to {dest}. The message gives how many, never which host. What was already due when this is switched on is not sent.',
  alerts_digest_line: 'Every day at {hour}, send to {dest}: {what}.',
  alerts_d_certs: 'certificates lapsing within {n} days',
  alerts_d_review: 'hosts not checked in {n} days',
  alerts_d_drift: 'monitors the map has not charted',
  alerts_d_uncharted: 'devices the map has not charted',
  alerts_and: 'and',

  alerts_o_delivered: 'delivered',
  alerts_o_refused: 'refused',
  alerts_o_refused_status: 'refused (HTTP {status})',
  alerts_o_unreachable: 'unreachable',
  alerts_o_blocked: 'blocked',
  alerts_deliveries_none: 'Nothing has been sent yet.',
  alerts_deliveries_failed: 'The deliveries could not be read: {why}',
  alerts_l_rule: 'Rule “{rule}”',
  alerts_l_test: 'A test',
  alerts_l_digest: 'The daily digest',
  alerts_l_tripwire: 'A touched tripwire',
  alerts_l_renewal: 'Renewals come due',
  alerts_l_certificate: 'Certificates near lapsing',
  alerts_l_fold: 'The changes held back by the rate limit',
  alerts_l_one: '1 change',
  alerts_l_many: '{n} changes',
  alerts_l_crossed: 'crossed limit',
  alerts_l_recovered: 'recovered',
  alerts_l_line: '{what} to {dest}: {outcome}.',
  alerts_l_line_t: '{what} ({transition}) to {dest}: {outcome}.',
  alerts_l_line_n: '{what}, {count}, to {dest}: {outcome}.',

  alerts_setup_title: 'ALERTS',
  alerts_setup_sub: 'where word goes, the daily digest, the log',
  alerts_setup_note: 'Where alerts are sent, the daily digest, and what was sent. The rules are made in NODES: a host’s bell, or the ⋯ beside a collection or a network.',

  alerts_panel_title: 'Alerts on {target}',
  alerts_panel_shut: 'Close',
  alerts_panel_none: 'No rule of its own yet.',
  alerts_panel_also: 'Also reached through:',
  alerts_panel_one: '1 rule',
  alerts_panel_many: '{n} rules',
  alerts_panel_no_dest: 'A rule sends to a destination, and there is none yet.',
  alerts_panel_to_setup: 'Open Settings › Alerts',
  alerts_panel_setup: 'Destinations, the daily digest and the log are in Settings › Alerts.',
  alerts_t_orphans: 'Rules on something gone',
  alerts_panel_unmanaged: 'No rule sends for this host: it is unmanaged, not ours to watch, so it has no state to send about. Its own rules are listed here to be removed.',
  alerts_panel_held: 'No rule sends for this host: it is behind an access group, and the alerts read the map as someone with no group does. Its own rules are listed here to be removed; a new one could not be saved.',
  alerts_orphans_note: 'These rules watch a host, a collection or a network that is no longer on the map, so NODES has no bell for them, and they send nothing. Remove them here, or bring their target back.',

  annals_sent: 'sent to {to}',
};

export { fill };

export const plainT = (key, vars) => fill(ALERTS_TEXT[key] ?? key, vars);

export const STATES = ['down', 'degraded', 'maintenance', 'slumbering', 'healthy'];
export const KINDS = ['ntfy', 'gotify', 'webhook'];
const PLACEHOLDERS = { ntfy: 'https://ntfy.example/lab-alerts', gotify: 'https://gotify.example', webhook: 'https://hooks.example/atlas' };
const FIELD_TYPES = ['url', 'secret-name', 'text', 'select', 'email'];

export function kindList(given) {
  const field = (f) => f && typeof f === 'object' && typeof f.name === 'string' && f.name
    && FIELD_TYPES.includes(f.type);
  const told = list(given)
    .filter((k) => k && typeof k.kind === 'string' && k.kind && list(k.fields).some((f) => field(f) && f.name === 'url'))
    .map((k) => ({ kind: k.kind, label: String(k.label || k.kind), fields: list(k.fields).filter(field) }));
  if (told.length) return told;
  return KINDS.map((kind) => ({
    kind,
    label: ALERTS_TEXT[`alerts_kind_${kind}`],
    fields: [
      { name: 'url', type: 'url', required: true, label: 'alerts_f_url', placeholder: PLACEHOLDERS[kind] },
      { name: 'secret', type: 'secret-name', required: false, label: 'alerts_f_secret', hint: 'alerts_secret_hint', placeholder: 'NTFY_LAB' },
    ],
  }));
}

export function destinationValues(fields, read) {
  const out = {};
  for (const f of list(fields)) {
    const v = read(f.name);
    out[f.name] = f.type === 'secret-name' ? secretName(v) : f.type === 'select' ? String(v ?? '') : String(v ?? '').trim();
  }
  if (!('secret' in out)) out.secret = null;
  return out;
}
export const ruleOn = (rule) => ((rule && rule.enabled) ?? true) === true;

export const TARGETS = ['place', 'collection', 'network', 'service', 'rite'];
export const READING_WINDOWS = ['24h', '7d', '30d', '90d'];
export const PROM_MEASURES = ['cpu', 'ram', 'disk'];
export const isPromMeasure = (m) => PROM_MEASURES.includes(m);
export const DEFAULT_RULE_MINUTES = { state: 5, ms: 10, cpu: 15, ram: 15, disk: 5 };
export const DEFAULT_PROM_LIMIT = { cpu: 90, ram: 90, disk: 85 };
export const isReadingRule = (rule) => Boolean(rule && typeof rule === 'object' && rule.kind === 'reading');
export const windowPhrase = (win, t = plainT) => (ALERTS_TEXT[`alerts_win_${win}`] ? t(`alerts_win_${win}`) : String(win || ''));

const list = (v) => (Array.isArray(v) ? v : []);
const blank = (v) => v === null || v === undefined || String(v).trim() === '';
const wholeIn = (v, lo, hi) => {
  if (blank(v)) return false;
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi;
};

export function listWords(items, t = plainT, join = 'alerts_or') {
  const xs = list(items).filter((x) => !blank(x)).map(String);
  if (xs.length <= 1) return xs[0] || '';
  return `${xs.slice(0, -1).join(', ')} ${t(join)} ${xs[xs.length - 1]}`;
}

export function stateList(given) {
  const xs = list(given).filter((s) => typeof s === 'string' && s);
  return xs.length ? xs : STATES.slice();
}

export const stateLabel = (s, t = plainT) => (ALERTS_TEXT[`alerts_state_${s}`] ? t(`alerts_state_${s}`) : String(s));

const goes = (s, t) => (ALERTS_TEXT[`alerts_go_${s}`] ? t(`alerts_go_${s}`) : String(s));

export function lookup(data, kind, id) {
  const d = data || {};
  if (kind === 'service') return services(d).find((s) => s.id === id) || null;
  if (kind === 'rite') return rites(d).find((r) => r.id === id) || null;
  const where = kind === 'place' ? d.nodes : kind === 'collection' ? d.collections : kind === 'network' ? d.zones : null;
  return list(where).find((x) => x && x.id === id) || null;
}

export function riteKey(rite) {
  const raw = (typeof rite?.key === 'string' && rite.key.trim()) || (typeof rite?.name === 'string' ? rite.name : '');
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

export function rites(data) {
  const out = [];
  const seen = new Set();
  for (const r of list(data?.rites)) {
    if (!r || typeof r !== 'object') continue;
    const id = riteKey(r);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = typeof r.name === 'string' && r.name ? r.name : id;
    const host = typeof r.host === 'string' ? r.host.trim() : '';
    out.push({ id, name: host ? `${name} (${host})` : name, label: name, host });
  }
  return out;
}

export function serviceKey(placeId, link) {
  const monitor = link?.kuma;
  if (typeof monitor === 'string' && monitor) return monitor;
  return `${placeId}/${typeof link?.label === 'string' ? link.label : ''}`;
}

export function services(data) {
  const out = [];
  const seen = new Set();
  for (const node of list(data?.nodes)) {
    if (!node || typeof node.id !== 'string') continue;
    for (const link of list(node.links)) {
      if (!link || typeof link !== 'object') continue;
      const id = serviceKey(node.id, link);
      if (seen.has(id)) continue;
      seen.add(id);
      const label = typeof link.label === 'string' && link.label ? link.label : id;
      out.push({ id, name: `${label} on ${node.name || node.id}`, place: node.id, label });
    }
  }
  return out;
}

export function targetPhrase(target, data, t = plainT) {
  const kind = target?.kind;
  const id = target?.id;
  if (!TARGETS.includes(kind) || blank(id)) return t('alerts_t_nothing');
  if (!data) return t(`alerts_t_${kind}`, { name: id });
  const found = lookup(data, kind, id);
  if (!found) return t(`alerts_t_gone_${kind}`, { id });
  return t(`alerts_t_${kind}`, { name: found.name || id });
}

export function waitPhrase(minutes, t = plainT) {
  const n = Number(minutes) || 0;
  if (n >= 60 && n % 60 === 0) return n === 60 ? t('alerts_hour_one') : t('alerts_hour_many', { n: n / 60 });
  return n === 1 ? t('alerts_min_one') : t('alerts_min_many', { n });
}

const destName = (id, destinations) => {
  if (blank(id)) return '';
  const d = list(destinations).find((x) => x && x.id === id);
  return d ? String(d.name || d.id) : String(id);
};

export function ruleSentence(rule, { data, destinations } = {}, t = plainT) {
  const r = rule || {};
  const target = targetPhrase(r.target, data, t);
  const dest = destName(r.destination, destinations) || t('alerts_nowhere');
  if (isReadingRule(r)) {
    const limit = blank(r.limit) ? '…' : String(r.limit);
    if (r.measure === 'uptime') {
      return t('alerts_rule_uptime', { target, limit, window: windowPhrase(r.window, t), dest });
    }
    const n = Number(r.for_minutes) || 0;
    if (isPromMeasure(r.measure)) {
      const key = n <= 0 ? `alerts_rule_${r.measure}_now` : `alerts_rule_${r.measure}_wait`;
      return n <= 0 ? t(key, { target, limit, dest }) : t(key, { target, limit, wait: waitPhrase(n, t), dest });
    }
    if (n <= 0) return t('alerts_rule_ms_now', { target, limit, dest });
    return t('alerts_rule_ms_wait', { target, limit, wait: waitPhrase(n, t), dest });
  }
  const states = list(r.to).filter((s) => !blank(s));
  const vars = {
    target,
    states: states.length ? listWords(states.map((s) => goes(s, t)), t) : t('alerts_go_none'),
    dest,
  };
  const n = Number(r.for_minutes) || 0;
  if (n <= 0) return t('alerts_rule_now', vars);
  return t('alerts_rule_wait', { ...vars, wait: waitPhrase(n, t) });
}


const DEFAULT_PORTS = { 'https:': '443', 'http:': '80', 'smtps:': '465', 'smtp+starttls:': '587' };
const portOf = (u) => u.port || DEFAULT_PORTS[u.protocol] || '';

export function hostAllowed(url, hosts) {
  let u;
  try { u = new URL(url); } catch { return false; }
  const want = `${u.hostname.toLowerCase()}:${portOf(u)}`;
  return list(hosts).some((h) => String(h || '').trim().toLowerCase() === want);
}

export function secretName(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  return s || null;
}
const SECRET_RE = /^[A-Z0-9_]{1,40}$/;

export function kindWords(kinds, t = plainT) {
  const word = (k) => {
    const key = `alerts_kind_${k.kind}`;
    const said = t(key);
    const w = said && said !== key ? said : String(k.label || k.kind);
    return w.replace(/^(A|An) /, (m) => m.toLowerCase());
  };
  return listWords(list(kinds).map((k) => (typeof k === 'string' ? { kind: k, label: k } : k))
    .filter((k) => k && typeof k.kind === 'string' && k.kind).map(word), t);
}

const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const validEmailAddr = (v) => typeof v === 'string' && v.length > 0 && v.length <= 254 && EMAIL_RE.test(v);

export function checkDestination(dest, { hosts, kinds } = {}, t = plainT) {
  const d = dest || {};
  const out = [];
  const offered = list(kinds).length ? list(kinds) : kindList();
  const known = offered.map((k) => (typeof k === 'string' ? k : k?.kind));
  const isEmail = d.kind === 'email';
  const schemes = isEmail ? ['smtps:', 'smtp+starttls:'] : ['https:', 'http:'];
  if (blank(d.name)) out.push({ field: 'name', text: t('alerts_need_name') });
  if (!known.includes(d.kind)) out.push({ field: 'kind', text: t('alerts_need_kind', { kinds: kindWords(offered, t) }) });
  if (blank(d.url)) out.push({ field: 'url', text: t('alerts_need_url') });
  else {
    let u = null;
    try { u = new URL(String(d.url).trim()); } catch {   }
    if (!u || !schemes.includes(u.protocol)) out.push({ field: 'url', text: t(isEmail ? 'alerts_bad_email_url' : 'alerts_bad_url') });
    else if (u.username || u.password) out.push({ field: 'url', text: t('alerts_bad_userinfo') });
    else if (u.search || String(d.url).includes('?')) out.push({ field: 'url', text: t('alerts_bad_query') });
    else if (u.hash || String(d.url).includes('#')) out.push({ field: 'url', text: t('alerts_bad_fragment') });
    else if (d.kind === 'ntfy' && !u.pathname.replace(/\//g, '')) out.push({ field: 'url', text: t('alerts_bad_ntfy') });
    else if (d.kind === 'gotify' && u.pathname.replace(/\/+$/, '') && !u.pathname.replace(/\/+$/, '').endsWith('/message')) {
      out.push({ field: 'url', text: t('alerts_bad_gotify') });
    } else if (list(hosts).length && !hostAllowed(u.href, hosts)) {
      out.push({ field: 'url', text: t('alerts_bad_host', { host: `${u.hostname}:${portOf(u)}` }) });
    }
  }
  const secret = secretName(d.secret);
  if (secret && !SECRET_RE.test(secret)) out.push({ field: 'secret', text: t('alerts_bad_secret') });
  const declared = offered.find((k) => k && typeof k === 'object' && k.kind === d.kind);
  if (!secret && list(declared?.fields).some((f) => f && f.name === 'secret' && f.required === true)) {
    out.push({ field: 'secret', text: t('alerts_need_secret') });
  }
  if (isEmail) {
    if (!validEmailAddr(String(d.from_addr ?? '').trim())) out.push({ field: 'from_addr', text: t('alerts_bad_email_addr') });
    if (!validEmailAddr(String(d.to_addr ?? '').trim())) out.push({ field: 'to_addr', text: t('alerts_bad_email_addr') });
    const hasUser = !blank(d.username);
    if (hasUser && !secret) out.push({ field: 'secret', text: t('alerts_need_email_secret') });
    else if (secret && !hasUser) out.push({ field: 'username', text: t('alerts_need_email_user') });
  }
  return out;
}

export function checkRule(rule, { destinations, readingLimits } = {}, t = plainT) {
  const r = rule || {};
  const out = [];
  if (blank(r.name)) out.push({ field: 'name', text: t('alerts_need_name') });
  if (isReadingRule(r)) {
    if (isPromMeasure(r.measure)) {
      if (r.target?.kind !== 'place' || blank(r.target?.id)) {
        out.push({ field: 'target', text: t('alerts_need_target') });
      }
      const n = blank(r.limit) ? NaN : Number(r.limit);
      if (!Number.isFinite(n) || n <= 0 || n >= 100 || Math.round(n * 10) / 10 !== n) {
        out.push({ field: 'limit', text: t('alerts_need_limit_pct') });
      }
      if (!wholeIn(r.for_minutes ?? 0, 0, 1440)) out.push({ field: 'for_minutes', text: t('alerts_need_minutes') });
    } else {
      if (!['place', 'service'].includes(r.target?.kind) || blank(r.target?.id)) {
        out.push({ field: 'target', text: t('alerts_need_target') });
      }
      if (r.measure === 'uptime') {
        const n = blank(r.limit) ? NaN : Number(r.limit);
        if (!Number.isFinite(n) || n <= 0 || n > 100 || Math.round(n * 100) / 100 !== n) {
          out.push({ field: 'limit', text: t('alerts_need_limit_uptime') });
        }
        if (!READING_WINDOWS.includes(r.window)) out.push({ field: 'window', text: t('alerts_need_window') });
      } else {
        const msMin = Number(readingLimits?.ms_min) || 10;
        const msMax = Number(readingLimits?.ms_max) || 10000;
        if (!wholeIn(r.limit, msMin, msMax)) {
          out.push({ field: 'limit', text: t('alerts_need_limit_ms', { min: msMin, max: msMax }) });
        }
        if (!wholeIn(r.for_minutes ?? 0, 0, 1440)) out.push({ field: 'for_minutes', text: t('alerts_need_minutes') });
      }
    }
  } else {
    if (!TARGETS.includes(r.target?.kind) || blank(r.target?.id)) out.push({ field: 'target', text: t('alerts_need_target') });
    if (!list(r.to).filter((s) => !blank(s)).length) out.push({ field: 'to', text: t('alerts_need_state') });
    if (!wholeIn(r.for_minutes ?? 0, 0, 1440)) out.push({ field: 'for_minutes', text: t('alerts_need_minutes') });
  }
  if (!list(destinations).length) out.push({ field: 'destination', text: t('alerts_need_dest_first') });
  else if (blank(r.destination)) out.push({ field: 'destination', text: t('alerts_need_dest') });
  return out;
}

export function checkDigest(digest, { destinations } = {}, t = plainT) {
  const g = digest || {};
  const out = [];
  if (!wholeIn(g.hour, 0, 23)) out.push({ field: 'hour', text: t('alerts_need_hour') });
  if (!wholeIn(g.cert_days, 1, 365)) out.push({ field: 'cert_days', text: t('alerts_need_cert_days') });
  if (!wholeIn(g.review_days, 1, 3650)) out.push({ field: 'review_days', text: t('alerts_need_review_days') });
  if (g.enabled) {
    if (!list(destinations).length) out.push({ field: 'destination', text: t('alerts_need_dest_first') });
    else if (blank(g.destination)) out.push({ field: 'destination', text: t('alerts_need_dest') });
  }
  return out;
}

export function checkSwitch(part, { destinations, hasDays } = {}, t = plainT) {
  const g = part || {};
  const out = [];
  if (hasDays && !wholeIn(g.days, 1, 365)) out.push({ field: 'days', text: t('alerts_need_cert_days') });
  if (g.enabled) {
    if (!list(destinations).length) out.push({ field: 'destination', text: t('alerts_need_dest_first') });
    else if (blank(g.destination)) out.push({ field: 'destination', text: t('alerts_need_dest') });
  }
  return out;
}

export function slugFor(name, taken = [], fallback = 'alert') {
  const base = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || fallback;
  const have = new Set(list(taken));
  if (!have.has(base)) return base;
  for (let i = 2; ; i++) if (!have.has(`${base}-${i}`)) return `${base}-${i}`;
}

const FIELD_WORDS = [
  [/sends to a destination|destination that does not exist/i, 'destination'],
  [/no address Prometheus can be asked about|Prometheus is not configured|CPU, memory or disk rule watches|compare above a limit/i, 'watch'],
  [/target|cannot be alerted|reading rule watches|no built-in check/i, 'target'],
  [/sender address/i, 'from_addr'],
  [/recipient address/i, 'to_addr'],
  [/address|url\b|ATLAS_ALERT_HOSTS|\bport\b|\bhost\b|topic|loopback/i, 'url'],
  [/user name/i, 'username'],
  [/secret/i, 'secret'],
  [/\bnote\b/i, 'note'],
  [/\bname\b/i, 'name'],
  [/response time limit|uptime limit|percentage limit|percentage above|above 0 and below 100|milliseconds from/i, 'limit'],
  [/uptime window|24h, 7d/i, 'window'],
  [/measure|compares above|compares below/i, 'watch'],
  [/\bstates?\b/i, 'to'],
  [/how long|minutes/i, 'for_minutes'],
  [/\bkind\b/i, 'kind'],
  [/\bhour\b/i, 'hour'],
  [/certificate days/i, 'cert_days'],
  [/notice days/i, 'days'],
  [/review days/i, 'review_days'],
  [/\bdrift\b/i, 'drift'],
  [/uncharted/i, 'uncharted'],
  [/\benabled\b/i, 'enabled'],
];
export const fieldOfSentence = (text) => FIELD_WORDS.find(([re]) => re.test(text))?.[1] || '';

export function sortProblems(problems, prefix = '', label = '') {
  const byField = {};
  const general = [];
  const mine = [];
  const want = String(prefix || '');
  const forms = want ? [want, want.replace(/\[(\d+)\]/, '.$1'), want.replace(/\.(\d+)$/, '[$1]')] : [];
  for (const p of list(problems)) {
    if (p && typeof p === 'object') {
      const where = String(p.field ?? p.path ?? p.where ?? '');
      const text = String(p.message ?? p.problem ?? p.error ?? JSON.stringify(p));
      const hit = forms.find((f) => where === f || where.startsWith(`${f}.`) || where.startsWith(`${f}[`));
      if (hit && where !== hit) {
        const field = where.slice(hit.length).replace(/^[.[]/, '').split(/[.[\]]/)[0];
        (byField[field] = byField[field] || []).push(text);
      } else general.push(where && !hit ? `${where}: ${text}` : text);
    } else if (!blank(p)) {
      const text = String(p);
      if (label && text.startsWith(`${label}: `)) {
        const rest = text.slice(label.length + 2);
        const field = fieldOfSentence(rest);
        const said = rest.charAt(0).toUpperCase() + rest.slice(1);
        if (field) (byField[field] = byField[field] || []).push(said);
        else mine.push(said);
      } else general.push(text);
    }
  }
  return { byField, general, mine };
}


export function suspendedIds(body) {
  const ids = new Set(list(body?.status?.suspended ?? body?.suspended).map(String));
  for (const r of list(body?.doc?.rules)) if (r && r.suspended === true) ids.add(String(r.id));
  return ids;
}

export const suspendedWhy = (body, id) => {
  const map = body?.status?.suspended_why;
  return map && typeof map === 'object' ? String(map[String(id)] || '') : '';
};

export const overMap = (body) => {
  const map = body?.status?.over;
  return map && typeof map === 'object' ? map : {};
};

export function overLine(rule, entry, stampFn, t = plainT) {
  if (!entry || typeof entry !== 'object') return '';
  const at = toMs(entry.since);
  const when = at !== null && stampFn ? stampFn(at) : '';
  const value = entry.value === null || entry.value === undefined ? '…' : String(entry.value);
  if (rule?.measure === 'uptime') {
    const window = windowPhrase(rule.window, t);
    return when ? t('alerts_over_uptime', { value, window, when }) : t('alerts_over_uptime_nodate', { value, window });
  }
  if (isPromMeasure(rule?.measure)) {
    const m = rule.measure;
    return when ? t(`alerts_over_${m}`, { value, when }) : t(`alerts_over_${m}_nodate`, { value });
  }
  return when ? t('alerts_over_ms', { value, when }) : t('alerts_over_ms_nodate', { value });
}

export function promTroubleNote(status, stampFn, t = plainT) {
  const pt = status?.prom_trouble;
  if (!pt || typeof pt !== 'object') return '';
  const at = toMs(pt.since);
  const when = at !== null && stampFn ? stampFn(at) : '';
  return when ? t('alerts_prom_blind', { when }) : t('alerts_prom_blind_nodate');
}

export const pollRunning = (status) => Number(status?.poll_seconds) > 0 && status?.poll_running !== false;

export function onOff(status, t = plainT) {
  const s = status || {};
  const hosts = list(s.hosts);
  const off = typeof s.on === 'boolean' ? !s.on : !(s.enabled === true && hosts.length > 0);
  const lines = [];
  if (off) {
    if (s.enabled === true) lines.push(t('alerts_off_hosts'));
    else lines.push(hosts.length ? t('alerts_off_flag') : t('alerts_off_both'));
    lines.push(t('alerts_off_restart'));
  }
  const notes = [];
  if (!(Number(s.poll_seconds) > 0)) notes.push(t('alerts_poll_needed'));
  else if (s.poll_running === false) notes.push(t('alerts_poll_dead'));
  if (s.public_url_set !== true) notes.push(t('alerts_no_link'));
  return { off, title: off ? t('alerts_off_title') : '', lines, notes };
}

export function toMs(when) {
  if (when === null || when === undefined || when === '') return null;
  if (typeof when === 'number') return when > 1e12 ? when : when * 1000;
  const ms = Date.parse(when);
  return Number.isNaN(ms) ? null : ms;
}

export function statusBits(status, clock, t = plainT) {
  const s = status || {};
  const hosts = list(s.hosts);
  const bits = [hosts.length ? t('alerts_hosts', { hosts: hosts.join(', ') }) : t('alerts_no_hosts')];
  bits.push(pollRunning(s) ? t('alerts_poll', { n: Number(s.poll_seconds) })
    : Number(s.poll_seconds) > 0 ? t('alerts_poll_stopped') : t('alerts_poll_off'));
  const at = toMs(s.last_tick);
  bits.push(at === null ? t('alerts_tick_never') : t('alerts_tick', { when: clock(at) }));
  const overN = s.over && typeof s.over === 'object' ? Object.keys(s.over).length : 0;
  if (overN > 0) bits.push(overN === 1 ? t('alerts_status_over_one') : t('alerts_status_over_many', { n: overN }));
  return bits;
}


export function unchartedSupport(body, t = plainT) {
  const b = body || {};
  if (b.supports?.uncharted === true || b.status?.uncharted === true) return { ok: true, why: '' };
  const said = b.unsupported?.uncharted ?? b.status?.uncharted_why;
  if (typeof said === 'string' && said.trim()) return { ok: false, why: said.trim() };
  for (const p of list(b.problems)) {
    const text = typeof p === 'string' ? p : String(p?.message ?? p?.problem ?? '');
    const where = typeof p === 'object' && p ? String(p.field ?? p.path ?? '') : '';
    if (/uncharted/i.test(where) || /uncharted/i.test(text)) return { ok: false, why: text };
  }
  return { ok: false, why: t('alerts_unsupported') };
}

const hh = (h) => `${String(Number(h) || 0).padStart(2, '0')}:00`;

export function digestSentence(digest, { destinations } = {}, t = plainT) {
  const g = digest || {};
  if (!g.enabled) return t('alerts_digest_off');
  const what = [
    t('alerts_d_certs', { n: Number(g.cert_days) || 0 }),
    t('alerts_d_review', { n: Number(g.review_days) || 0 }),
  ];
  if (g.drift) what.push(t('alerts_d_drift'));
  if (g.uncharted) what.push(t('alerts_d_uncharted'));
  const vars = { hour: hh(g.hour), dest: destName(g.destination, destinations) || t('alerts_nowhere') };
  return t('alerts_digest_line', { ...vars, what: listWords(what, t, 'alerts_and') });
}

export function tripwireSentence(trips, { destinations } = {}, t = plainT) {
  const g = trips || {};
  if (!g.enabled) return t('alerts_tripwires_off');
  return t('alerts_tripwires_line', { dest: destName(g.destination, destinations) || t('alerts_nowhere') });
}

export function renewalSentence(part, { destinations } = {}, t = plainT) {
  const g = part || {};
  if (!g.enabled) return t('alerts_renewals_off');
  return t('alerts_renewals_line', { dest: destName(g.destination, destinations) || t('alerts_nowhere') });
}

export function certificateSentence(part, { destinations } = {}, t = plainT) {
  const g = part || {};
  if (!g.enabled) return t('alerts_certificates_off');
  return t('alerts_certificates_line', {
    days: Number(g.days) || 30,
    dest: destName(g.destination, destinations) || t('alerts_nowhere'),
  });
}


export function outcomeWord(outcome, status, t = plainT) {
  if (outcome === 'refused') {
    return Number(status) > 0 ? t('alerts_o_refused_status', { status: Number(status) }) : t('alerts_o_refused');
  }
  if (['delivered', 'unreachable', 'blocked'].includes(outcome)) return t(`alerts_o_${outcome}`);
  return String(outcome || '');
}

export const outcomeTone = (outcome) => (outcome === 'delivered' ? 'up' : outcome === 'refused' ? 'warn' : 'down');

export function testLine(answer, t = plainT) {
  const a = answer || {};
  const word = outcomeWord(a.outcome, a.status, t);
  const why = blank(a.why) ? '' : String(a.why).trim();
  return why && a.outcome !== 'delivered' ? `${word}: ${why}` : word;
}

export function newestFirst(rows) {
  return list(rows).filter((r) => r && typeof r === 'object')
    .slice().sort((a, b) => (toMs(b.at) ?? 0) - (toMs(a.at) ?? 0));
}

export function deliveryLine(row, { rules, destinations } = {}, t = plainT) {
  const r = row || {};
  let what;
  if (blank(r.rule) || r.rule === 'test') what = t('alerts_l_test');
  else if (r.rule === 'digest') what = t('alerts_l_digest');
  else if (r.rule === 'tripwire') what = t('alerts_l_tripwire');
  else if (r.rule === 'renewal') what = t('alerts_l_renewal');
  else if (r.rule === 'certificate') what = t('alerts_l_certificate');
  else if (r.rule === 'fold') what = t('alerts_l_fold');
  else {
    const rule = list(rules).find((x) => x && x.id === r.rule);
    what = t('alerts_l_rule', { rule: rule?.name || r.rule });
  }
  const n = Array.isArray(r.events) ? r.events.length : Number(r.events) || 0;
  const dest = destName(r.destination, destinations) || t('alerts_nowhere');
  let outcome = outcomeWord(r.outcome, r.status, t);
  if (!blank(r.why) && r.outcome !== 'delivered') outcome += `: ${String(r.why).trim()}`;
  if (n > 0) {
    return t('alerts_l_line_n', { what, count: n === 1 ? t('alerts_l_one') : t('alerts_l_many', { n }), dest, outcome });
  }
  if (r.transition === 'crossed' || r.transition === 'recovered') {
    return t('alerts_l_line_t', { what, transition: t(`alerts_l_${r.transition}`), dest, outcome });
  }
  return t('alerts_l_line', { what, dest, outcome });
}

export function sentNote(sent, t = plainT) {
  const names = [...new Set(list(sent).map((s) => (s && typeof s === 'object' ? s.to : s))
    .filter((x) => !blank(x)).map(String))];
  return names.length ? t('annals_sent', { to: listWords(names, t, 'alerts_and') }) : '';
}

export function shownAddress(raw) {
  let u;
  try { u = new URL(String(raw ?? '')); } catch { return ''; }
  const path = u.pathname.replace(/\/+$/, '');
  if (!path) return `${u.protocol}//${u.host}`;
  return `${u.protocol}//${u.host}/…${path.slice(-4)}`;
}


export function targetOf(rule) {
  const tg = rule && typeof rule === 'object' ? rule.target : null;
  if (!tg || typeof tg !== 'object' || typeof tg.id !== 'string' || !tg.id) return null;
  const kind = tg.kind === 'set' ? 'collection' : tg.kind;
  return TARGETS.includes(kind) ? { kind, id: tg.id } : null;
}

export function rulesOn(rules, kind, id) {
  return list(rules).filter((r) => {
    const tg = targetOf(r);
    return tg !== null && tg.kind === kind && tg.id === id;
  });
}

export function rulesCovering(rules, row) {
  const own = [];
  const network = [];
  const byCollection = new Map();
  const id = row && typeof row.id === 'string' ? row.id : '';
  const zone = row && typeof row.zone === 'string' ? row.zone : '';
  const mine = new Set(list(row?.collections).filter((c) => typeof c === 'string'));
  for (const r of list(rules)) {
    const tg = targetOf(r);
    if (!tg) continue;
    if (tg.kind === 'place' && tg.id === id) own.push(r);
    else if (tg.kind === 'collection' && mine.has(tg.id)) {
      if (!byCollection.has(tg.id)) byCollection.set(tg.id, []);
      byCollection.get(tg.id).push(r);
    } else if (tg.kind === 'network' && zone && tg.id === zone) network.push(r);
  }
  const all = [...own, ...[...byCollection.values()].flat(), ...network];
  return {
    own,
    collections: [...byCollection].map(([cid, rs]) => ({ id: cid, rules: rs })),
    network,
    count: all.length,
    on: all.filter(ruleOn).length,
  };
}

export function watchedIds(rules, kind) {
  const out = new Set();
  for (const r of list(rules)) {
    const tg = targetOf(r);
    if (tg && tg.kind === kind) out.add(tg.id);
  }
  return out;
}

export function unreachableRules(rules, data) {
  if (!data || typeof data !== 'object') return null;
  const nodes = list(data.nodes).filter((n) => n && typeof n.id === 'string');
  const places = new Set(nodes.map((n) => n.id));
  const collections = new Set(list(data.collections).filter((c) => c && typeof c.id === 'string').map((c) => c.id));
  const zones = new Set(list(data.zones).filter((z) => z && typeof z.id === 'string').map((z) => z.id));
  const peopled = new Set(nodes.map((n) => n.zone).filter((z) => typeof z === 'string' && zones.has(z)));
  const keys = new Set(services(data).map((s) => s.id));
  const riteKeys = new Set(rites(data).map((r) => r.id));
  return list(rules).filter((r) => r && typeof r === 'object').filter((r) => {
    const tg = targetOf(r);
    if (!tg) return true;
    if (tg.kind === 'place') return !places.has(tg.id);
    if (tg.kind === 'collection') return !collections.has(tg.id);
    if (tg.kind === 'service') return !keys.has(tg.id);
    if (tg.kind === 'rite') return !riteKeys.has(tg.id);
    return !peopled.has(tg.id);
  });
}

export function rulesReachingService(rules, key, collections) {
  const holding = new Set(list(collections)
    .filter((c) => c && typeof c.id === 'string' && list(c.services).includes(key)).map((c) => c.id));
  return list(rules).filter((r) => {
    const tg = targetOf(r);
    return tg !== null && ((tg.kind === 'service' && tg.id === key) || (tg.kind === 'collection' && holding.has(tg.id)));
  });
}
