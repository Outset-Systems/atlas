
const octets = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip ?? '').trim());
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
};
const toInt = (p) => ((p[0] * 16777216) + (p[1] << 16) + (p[2] << 8) + p[3]);

export function inCidr(ip, cidr) {
  const addr = octets(ip);
  const [base, bits] = String(cidr ?? '').trim().split('/');
  const net = octets(base);
  const len = Number(bits);
  if (!addr || !net || !Number.isInteger(len) || len < 0 || len > 32) return false;
  const size = 2 ** (32 - len);
  return Math.floor(toInt(addr) / size) === Math.floor(toInt(net) / size);
}

export function suggestNetworks(ips, zones = []) {
  const found = new Map();
  for (const ip of ips || []) {
    const p = octets(ip);
    if (!p || zones.some((z) => inCidr(ip, z.subnet))) continue;
    const key = `${p[0]}.${p[1]}.${p[2]}`;
    found.set(key, (found.get(key) || 0) + 1);
  }
  return [...found].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))
    .map(([key, count]) => ({
      id: `net-${key.replaceAll('.', '-')}`,
      name: `Network ${key}.x`,
      subnet: `${key}.0/24`,
      count,
    }));
}


export const STEPS = [
  { id: 'name', label: 'Start', line: 'title and ground' },
  { id: 'lab', label: 'Your lab', line: 'what you run' },
  { id: 'connect', label: 'Connect', line: 'read each source' },
  { id: 'review', label: 'Review', line: 'what lands on the map' },
  { id: 'alerts', label: 'Alerts', line: 'where word goes' },
  { id: 'finish', label: 'Finish', line: 'sign-in, relay, tokens' },
];

const SIZE_ORDER = ['small', 'medium', 'large'];
const sizeRank = (s) => (SIZE_ORDER.includes(s.size) ? SIZE_ORDER.indexOf(s.size) : SIZE_ORDER.length);

export function startingMaps(list) {
  if (!list || list.empty !== true || !Array.isArray(list.starters)) return [];
  return list.starters.filter((s) => s && s.readable).sort((a, b) => sizeRank(a) - sizeRank(b));
}

export function mapFacts(s = {}) {
  const n = (key) => (Number.isInteger(s[key]) && s[key] > 0 ? s[key] : 0);
  const rows = [
    ['Stands on', s.ground === 'world' ? 'the world map' : 'a picture', false],
    ['Hosts', String(n('places')), true],
    ['Networks', String(n('networks')), true],
    ['Zoom maps', n('zoom_maps') ? String(n('zoom_maps')) : 'none', n('zoom_maps') > 0],
  ];
  if (n('premises')) rows.push(['Premises', String(n('premises')), true]);
  return rows;
}

export const GROUPS = [
  { id: 'machines', label: 'Machines and guests', line: 'hypervisors, containers, device managers' },
  { id: 'network', label: 'Network', line: 'who is on which wire' },
  { id: 'health', label: 'Health', line: 'built-in checks, charts, logs' },
  { id: 'security', label: 'Security', line: 'tripwires, decoys, known flaws' },
  { id: 'notes', label: 'Notes', line: 'where each host is written up' },
];

export const CATALOGUE = [
  { id: 'hyperv', group: 'machines', name: 'Hyper-V', how: 'relay', key: 'hyperv',
    about: 'Hosts and VMs, read by your relay.', pick: 'via the relay', needs: 'relay + restart' },
  { id: 'proxmox', group: 'machines', name: 'Proxmox VE', how: 'connector', key: 'proxmox',
    about: 'Nodes, VMs and containers.', pick: 'API token' },
  { id: 'portainer', group: 'machines', name: 'Portainer', how: 'connector', key: 'portainer',
    about: 'Docker environments and stacks.', pick: 'access token' },
  { id: 'komodo', group: 'machines', name: 'Komodo', how: 'connector', key: 'komodo',
    about: 'Servers and stacks.', pick: 'API key and secret' },
  { id: 'vmware', group: 'machines', name: 'VMware vSphere', how: 'later',
    about: 'vCenter or ESXi hosts and their VMs.' },
  { id: 'intune', group: 'machines', name: 'Microsoft Intune', how: 'later',
    about: 'Laptops and phones, read-only.' },
  { id: 'vps', group: 'machines', name: 'VPS', how: 'later',
    about: 'A cloud server, via a relay on it.' },

  { id: 'unifi', group: 'network', name: 'UniFi Network', how: 'connector', key: 'unifi',
    about: 'Networks, gear and switch ports.', pick: 'API key, view only' },
  { id: 'netbox', group: 'network', name: 'NetBox', how: 'connector', key: 'netbox',
    about: 'Devices, VMs and VLANs.', pick: 'API token' },
  { id: 'aruba', group: 'network', name: 'Aruba', how: 'later',
    about: 'Instant On, Central or AOS-CX.' },
  { id: 'opnsense', group: 'network', name: 'OPNsense / pfSense', how: 'later',
    about: 'Leases over the API. Paste them for now.' },

  { id: 'checks', group: 'health', name: 'Atlas checks', how: 'switch', source: 'checks',
    about: 'Built in: web, port, DNS, certificates.', pick: 'built in' },
  { id: 'kuma', group: 'health', name: 'Uptime Kuma', how: 'connector', key: 'kuma',
    about: 'Its monitors, tied to hosts.', pick: 'API key' },
  { id: 'prometheus', group: 'health', name: 'Prometheus', how: 'source', kind: 'prometheus',
    about: 'Charts on a card.', pick: 'URL',
    fields: [{ key: 'ATLAS_PROM_URL', label: 'URL', kind: 'url', hint: 'http://prometheus.lab.example:9090' }] },
  { id: 'loki', group: 'health', name: 'Loki', how: 'source', kind: 'loki',
    about: 'Log lines on a card.', pick: 'URL',
    fields: [{ key: 'ATLAS_LOKI_URL', label: 'URL', kind: 'url', hint: 'http://loki.lab.example:3100' }] },
  { id: 'decoys', group: 'security', name: 'Decoy feed', how: 'source', kind: 'decoys',
    about: 'What your decoys have seen.', pick: 'URL and key',
    fields: [{ key: 'ATLAS_DECOYS_URL', label: 'URL', kind: 'url', hint: 'https://decoys.lab.example' },
      { key: 'ATLAS_DECOYS_KEY', label: 'Key', kind: 'secret' }] },
  { id: 'tripwires', group: 'security', name: 'Tripwires', how: 'env',
    about: 'OpenCanary and Canarytokens report in.', pick: 'set in .env', needs: '.env + restart',
    steps: ['Set ATLAS_TRIPWIRES_WEBHOOK=1 and ATLAS_TRIPWIRES_SECRET in .env.',
      'Restart this Atlas.',
      'Run cli.py tripwires-key for the address and key a decoy posts to.'] },
  { id: 'threats', group: 'security', name: 'THREATS', how: 'env',
    about: 'Known flaws with a fix waiting, from each machine\u2019s own package list.', pick: 'set in .env',
    needs: '.env + restart',
    steps: ['Set ATLAS_THREATS=1 in .env.',
      'Restart this Atlas.',
      'In Finish, make a packages token for each machine and paste its setup lines on that machine.'] },

  { id: 'obsidian', group: 'notes', name: 'Obsidian vault', how: 'path',
    about: 'Each host links to its note.', pick: 'folder path',
    fields: [{ key: 'ATLAS_SCROLL_ROOT', label: 'Vault folder', kind: 'text', hint: 'the folder your notes are in' }] },
  { id: 'wiki', group: 'notes', name: 'Wiki', how: 'later',
    about: 'BookStack, Wiki.js, Markdown.' },
];

export const entry = (id) => CATALOGUE.find((c) => c.id === id) || null;
export const built = (c) => c.how !== 'later';
export function stateOf(c, facts = {}) {
  if (c.how === 'later') return 'later';
  if (c.how === 'env') return 'env';
  const sys = (facts.systems || []).find((s) => s.key === c.key);
  if (c.how === 'relay') return sys?.configured ? 'connected' : 'waiting';
  if (c.how === 'connector') return sys?.configured ? 'connected' : 'idle';
  if (c.how === 'switch') return liveSources(facts).includes(c.source) ? 'connected' : 'idle';
  const first = (c.fields || [])[0];
  const held = first && facts.settings?.[first.key];
  return held && (held.set || held.value) ? 'connected' : 'idle';
}

export const STATE_WORDS = {
  connected: 'connected', idle: 'not set up', waiting: 'waiting for a relay',
  env: 'set in .env', later: 'not built yet',
};

export function liveSources(facts = {}) {
  const held = facts.settings?.ATLAS_SIGNALS_SOURCES;
  return String(held?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

export function withSource(facts, source, on) {
  const now = liveSources(facts).filter((s) => s !== source);
  if (on) now.push(source);
  return now.join(',');
}

export function shelves(picked = []) {
  const mine = new Set(picked);
  return {
    lab: CATALOGUE.filter((c) => mine.has(c.id) && built(c)),
    all: CATALOGUE.filter(built),
    later: CATALOGUE.filter((c) => !built(c)),
  };
}

export function plan(picked = []) {
  const mine = CATALOGUE.filter((c) => picked.includes(c.id));
  return { ready: mine.filter(built), noted: mine.filter((c) => !built(c)) };
}

const addressed = (ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip || '').trim());
const sameAs = (r) => (r.type === 'zone' ? `zone:${String(r.name || '').trim().toLowerCase()}`
  : addressed(r.ip) ? `ip:${String(r.ip).trim()}` : `name:${String(r.name || '').trim().toLowerCase()}`);

const WIRELESS = 'Wireless clients';
const fresh = (r) => r.status === 'new' && !r.blocked;

export function mergeReviews(views = []) {
  const byId = new Map();
  let left = 0;
  for (const view of views) {
    for (const r of view.rows || []) {
      if (r.type !== 'place' && r.type !== 'zone') continue;
      if (r.status === 'ignored') continue;
      if (r.type === 'place' && r.group === WIRELESS) { if (fresh(r)) left += 1; continue; }
      const id = sameAs(r);
      const row = byId.get(id);
      if (!row) {
        byId.set(id, {
          id, type: r.type, name: r.name, ip: addressed(r.ip) ? r.ip : '', detail: r.detail || '',
          group: r.group || '', seen: [view.name], keys: { [view.key]: r.key }, first: view.key,
          status: r.status, note: r.note || '', blocked: Boolean(r.blocked), ticked: fresh(r),
        });
        continue;
      }
      if (!row.seen.includes(view.name)) row.seen.push(view.name);
      if (!(view.key in row.keys)) row.keys[view.key] = r.key;
      if (String(r.name).toLowerCase() !== String(row.name).toLowerCase() && !row.note && row.status !== 'charted') {
        row.note = `${view.name} calls it ${r.name}`;
      }
      if (r.status === 'charted') { row.status = 'charted'; row.ticked = false; }
    }
  }
  return { rows: [...byId.values()], left };
}

export const canTick = (row) => row.status !== 'charted' && !row.blocked;

export function shares(rows = []) {
  const out = {};
  for (const row of rows) {
    if (!row.ticked || !canTick(row)) continue;
    (out[row.first] ||= []).push(row.id);
  }
  return out;
}

export function picksFor(rows = [], wanted = []) {
  const want = new Set(wanted);
  const take = new Set();
  for (const r of rows) {
    if ((r.type === 'place' || r.type === 'zone') && fresh(r) && want.has(sameAs(r))) take.add(r.key);
  }
  if (!take.size) return [];
  const standing = new Map(rows.map((r) => [r.key, r]));
  const there = (key) => take.has(key) || standing.get(key)?.status === 'charted';
  for (const r of rows) {
    if (!fresh(r)) continue;
    if (r.type === 'port' && there(r.parent)) take.add(r.key);
    if (r.type === 'route' && there(r.parent) && there(r.peer)) take.add(r.key);
  }
  return [...take];
}

export function reviewTally(rows = []) {
  return {
    all: rows.length,
    places: rows.filter((r) => r.type === 'place').length,
    networks: rows.filter((r) => r.type === 'zone').length,
    charted: rows.filter((r) => r.status === 'charted').length,
    ticked: rows.filter((r) => r.ticked && canTick(r)).length,
  };
}

export const REMEMBER = 'atlas.setup';
export function remembered(text) {
  let said = {};
  try { said = JSON.parse(text || '{}') || {}; } catch { said = {}; }
  const ids = new Set(CATALOGUE.map((c) => c.id));
  const steps = new Set(STEPS.map((s) => s.id));
  return {
    step: steps.has(said.step) ? said.step : 'name',
    shelf: ['lab', 'all', 'later'].includes(said.shelf) ? said.shelf : '',
    survey: Number.isInteger(said.survey) && said.survey > 0 ? said.survey : 0,
    picked: Array.isArray(said.picked) ? said.picked.filter((id) => ids.has(id)) : [],
    done: Object.fromEntries(Object.entries(said.done && typeof said.done === 'object' ? said.done : {})
      .filter(([k, v]) => steps.has(k) && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 60)])),
  };
}

export function destinationId(name, taken = []) {
  const base = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 32) || 'sender';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}
