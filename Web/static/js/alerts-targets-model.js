
const list = (v) => (Array.isArray(v) ? v : []);

export function lookup(data, kind, id) {
  const d = data || {};
  if (kind === 'service') return services(d).find((s) => s.id === id) || null;
  if (kind === 'rite') return rites(d).find((r) => r.id === id) || null;
  if (kind === 'upstream') return upstreams(d).find((u) => u.id === id) || null;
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

export function upstreams(data) {
  const out = new Map();
  for (const u of list(data?.upstreams)) {
    if (!u || typeof u.id !== 'string' || !u.id.trim() || out.has(u.id)) continue;
    out.set(u.id, { id: u.id, name: (typeof u.name === 'string' && u.name.trim()) || u.id });
  }
  return [...out.values()];
}

const UNASKED = "Atlas is not asking about {name}, so this sends nothing. Turn on the Upstreams source and tick the upstream's poll.";
const plainSay = (key, plain, vars) => plain.replace('{name}', () => vars.name);

export function unaskedNote(target, feed, data, say = plainSay) {
  if (target?.kind !== 'upstream') return '';
  const blocks = feed?.upstreams;
  if (!blocks || !Object.hasOwn(blocks, target.id) || blocks[target.id]?.watched !== false) return '';
  const name = upstreams(data).find((u) => u.id === target.id)?.name || target.id;
  return say('alerts_upstream_unasked', UNASKED, { name });
}
