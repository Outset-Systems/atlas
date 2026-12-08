
import { LEVELS, premiseIndex } from './premises-model.js';
import { clean } from './locations-model.js';

export const FIELDS = Object.freeze({
  site: ['address'],
  building: [],
  floor: ['order'],
  room: ['kind'],
  desk: ['kind'],
});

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
    if (key === 'order') body.order = raw === '' || raw === undefined ? null : Number(raw);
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
