
import { LEVELS, premiseIndex } from './premises-model.js';
import { clean } from './locations-model.js';

export const FIELDS = Object.freeze({
  site: ['address', 'kind', 'country', 'state'],
  building: [],
  floor: ['order'],
  room: ['kind'],
  desk: ['kind'],
});

export const KIND_WORDS = Object.freeze({
  '': 'None', office: 'Office', cubicle: 'Cubicle', conference: 'Conference room', idf: 'IDF (wiring closet)',
  mdf: 'MDF (main wiring room)', 'server-room': 'Server room', print: 'Print room', storage: 'Storage',
  datacenter: 'Data centre', other: 'Other',
});

export function kindChoices(level, stored = '') {
  const out = level === 'site'
    ? [{ value: '', label: 'Office or other' }, { value: 'datacenter', label: KIND_WORDS.datacenter }]
    : Object.keys(KIND_WORDS).filter((k) => k !== 'datacenter').map((k) => ({ value: k, label: KIND_WORDS[k] }));
  const have = String(stored || '');
  if (have && !out.some((o) => o.value === have)) out.push({ value: have, label: KIND_WORDS[have] || have });
  return out;
}

export const kindSelected = (choices, now) => (choices.some((o) => o.value === now) ? now : '');

export const WORKED_OUT = 'Worked out from the map';
const COUNTRY_CODE = /^[A-Z]{2}$/;
const STATE_CODE = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;
const PLACE_CODE = { country: COUNTRY_CODE, state: STATE_CODE };
const byLabel = (a, b) => a.label.localeCompare(b.label);
const nameOr = (n, code) => (typeof n === 'string' && n ? n : code);
function withKept(list, kept, pattern, label) {
  const code = String(kept || '');
  if (code && pattern.test(code) && !list.some((o) => o.value === code)) list.push({ value: code, label: label(code) });
  return list;
}

export function countryChoices(table, kept = '') {
  const all = table?.countries && typeof table.countries === 'object' ? table.countries : {};
  const list = Object.keys(all).filter((code) => COUNTRY_CODE.test(code) && all[code])
    .map((code) => ({ value: code, label: nameOr(all[code].name, code) })).sort(byLabel);
  return [{ value: '', label: WORKED_OUT }, ...withKept(list, kept, COUNTRY_CODE, (c) => c)];
}

export function stateChoices(table, country, kept = '') {
  const states = Array.isArray(table?.states) ? table.states : [];
  const list = country ? states.filter((s) => s && s.country === country && STATE_CODE.test(s.code))
    .map((s) => ({ value: s.code, label: nameOr(s.name, s.code) })).sort(byLabel) : [];
  const named = (code) => nameOr(states.find((s) => s?.code === code)?.name, code);
  return [{ value: '', label: WORKED_OUT }, ...withKept(list, kept, STATE_CODE, named)];
}

export const LEVEL_WORDS = Object.freeze({
  site: 'Site', building: 'Building', floor: 'Floor', room: 'Room', desk: 'Desk',
});

const rank = (level) => LEVELS.indexOf(level);

export function rowsOf(data) {
  const ix = premiseIndex(data);
  const out = [];
  const seen = new Set();
  const walk = (list, depth) => {
    for (const p of list) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({ p, depth });
      walk(ix.children.get(p.id) || [], depth + 1);
    }
  };
  walk(ix.tops, 0);
  return out;
}

export function parentsFor(data, level, except = '') {
  const r = rank(level);
  if (r <= 0) return [];
  const ix = premiseIndex(data);
  const inside = new Set();
  if (except) {
    const stack = [except];
    while (stack.length) {
      const id = stack.pop();
      if (inside.has(id)) continue;
      inside.add(id);
      for (const c of ix.children.get(id) || []) stack.push(c.id);
    }
  }
  return rowsOf(data).filter(({ p }) => !inside.has(p.id) && rank(p.level) >= 0 && rank(p.level) < r);
}

export const standsAlone = (level) => level === 'site';

export function childLevel(level) {
  const r = rank(level);
  return r >= 0 && r < LEVELS.length - 1 ? LEVELS[r + 1] : '';
}

const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '').slice(0, 40);

const STREET_WORD = /(?:^|[\s.])(?:street|avenue|road|lane|drive|court|boulevard|terrace|parkway|highway|rue|via|calle|avenida|rua)(?=$|[\s.,])|\p{L}*(?:straße|strasse|weg|gasse|platz|allee|straat|laan|gracht|plein|kade)(?=$|[\s.,\d])/iu;
export function isStreet(q) {
  const first = String(q ?? '').split(',')[0].trim();
  if (!/\d/.test(first)) return false;
  if (/^\d{1,6}[a-z]?(?:-\d+)?\s+\p{L}[\p{L}'.-]*\s+\p{L}/iu.test(first)) return true;
  return STREET_WORD.test(first);
}

export const isCoordinates = (q) => /^\s*-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*$/.test(String(q ?? ''));

export const FAR_KM = 5;
const EARTH_KM = 6371.0088;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
export function moveOf(site, to) {
  const [la1, lo1, la2, lo2] = [num(site?.lat), num(site?.lon), num(to?.lat), num(to?.lon)];
  if ([la1, lo1, la2, lo2].some(Number.isNaN) || (la1 === 0 && lo1 === 0)) return null;
  const r = Math.PI / 180;
  const a = Math.sin(((la2 - la1) * r) / 2) ** 2
    + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  const km = 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  return { km, far: km > FAR_KM, words: distanceWords(km) };
}
export function distanceWords(km) {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.round((km * 1000) / 10) * 10} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

export function newId(data, name, parent = '') {
  const used = new Set(premiseIndex(data).byId.keys());
  const own = slug(name) || 'premise';
  const base = parent ? `${parent}-${own}`.slice(0, 60).replace(/-+$/, '') : own;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function problemOf(data, form, editing = '') {
  const level = form.level;
  if (!LEVELS.includes(level)) return 'Pick what it is.';
  if (!clean(form.name)) return 'Give it a name.';
  const parent = form.parent || '';
  if (!parent && !standsAlone(level)) return `A ${level} stands inside something: pick where.`;
  if (parent && !parentsFor(data, level, editing).some(({ p }) => p.id === parent)) {
    return `A ${level} cannot stand there: pick a broader premise.`;
  }
  if (form.order !== undefined && form.order !== '' && !Number.isInteger(Number(form.order))) {
    return 'The floor number is a whole number (B1 is -1).';
  }
  return '';
}

export function premiseOps(data, form, editing = '') {
  if (problemOf(data, form, editing)) return null;
  const level = form.level;
  const body = { name: clean(form.name), level };
  body.parent = form.parent || (editing ? null : undefined);
  for (const key of FIELDS[level] || []) {
    const raw = form[key];
    if (PLACE_CODE[key]) {
      if (!Object.hasOwn(form, key)) continue;
      const code = clean(raw);
      body[key] = PLACE_CODE[key].test(code) ? code : null;
    } else if (key === 'order') body.order = raw === '' || raw === undefined ? null : Number(raw);
    else body[key] = clean(raw) || null;
  }
  if (level === 'site' && Number.isFinite(form.lat) && Number.isFinite(form.lon)) {
    body.lat = form.lat;
    body.lon = form.lon;
  }
  if (!editing) {
    for (const k of Object.keys(body)) if (body[k] === null || body[k] === undefined) delete body[k];
    return { op: 'insert', section: 'premises', body: { id: newId(data, body.name, body.parent || ''), ...body } };
  }
  const was = premiseIndex(data).byId.get(editing);
  if (!was) return null;
  for (const k of Object.keys(body)) {
    const now = body[k] === undefined ? null : body[k];
    const before = was[k] === undefined || was[k] === '' ? null : was[k];
    if (now === before) delete body[k];
  }
  return Object.keys(body).length ? { op: 'upsert', section: 'premises', id: editing, body } : null;
}
