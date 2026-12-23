
export const SCENES = [
  { id: 'atlas', gate: null, line: 'the map, and the views over it' },
  { id: 'rack', gate: null, line: 'racks and the machines in them, and what they share out' },
  { id: 'path', gate: null, line: 'how the hosts connect' },
  { id: 'ledger', gate: null, line: 'every network and its addresses' },
  { id: 'calendar', gate: null, line: 'every scheduled job on one clock' },
  { id: 'seals', gate: null, line: 'certificates and the days they have left' },
  { id: 'annals', gate: null, line: 'what changed, and when' },
  { id: 'renewals', gate: 'admin', line: 'what is paid for, and when it renews' },
  { id: 'stones', gate: null, line: 'the decoys, and which have been touched' },
  { id: 'threats', gate: 'admin-or-demo-threats', line: 'which machines have a known flaw with a fix waiting' },
  { id: 'accounts', gate: 'admin', line: 'who holds a key to each host' },
  { id: 'trust', gate: 'admin-or-demo-trust', line: 'who may speak for a client' },
];

export const GROUPS = [
  { id: 'tripwires', line: 'tripwires drawn where they stand', layers: [
    { id: 'watch', on: 'any', kind: 'switch', name: 'The tripwire watch' },
  ] },
  { id: 'network', line: 'the routes between hosts', layers: [
    { id: 'net', on: 'any', kind: 'switch', name: 'Routes' },
  ] },
  { id: 'printers', line: 'the printers, where they stand', layers: [
    { id: 'printers', on: 'any', kind: 'switch', name: 'Printers' },
  ] },
  { id: 'wifi', line: 'the access points and their reach', layers: [
    { id: 'wifi', on: 'any', kind: 'switch', name: 'Wi-Fi' },
  ] },
  { id: 'terrain', line: 'the ground under the map', layers: [
    { id: 'buildings', on: 'tiles', kind: 'switch', name: 'Buildings in 3D' },
    { id: 'road-names', on: 'tiles', kind: 'switch', name: 'Street names' },
  ] },
  { id: 'display', line: 'how the map is drawn', layers: [
    { id: 'scheme', on: 'any', kind: 'choice', name: 'Scheme' },
    { id: 'place-names', on: 'tiles', kind: 'switch', name: 'Place names' },
  ] },
];

export const HIDDEN_KEY = 'atlas.rail.hidden';
export const SHOWN_KEY = 'atlas.rail.shown';
export const SHOWN_LAYERS = { printers: ['printer', 'mfp'], wifi: ['ap'] };
export function shownFrom(stored) {
  let list = [];
  try { list = JSON.parse(stored || '[]'); } catch { list = []; }
  return new Set((Array.isArray(list) ? list : []).filter((id) => id in SHOWN_LAYERS));
}
export const devicesShown = (on) => new Set([...(on || [])].flatMap((id) => SHOWN_LAYERS[id] || []));
export const devOf = (device) => (SHOWN_LAYERS.printers.includes(device) ? 'printer' : SHOWN_LAYERS.wifi.includes(device) ? 'ap' : '');
export const TILE_LAYERS = ['buildings', 'road-names', 'place-names'];

export function hiddenFrom(stored) {
  let list = [];
  try { list = JSON.parse(stored || '[]'); } catch { list = []; }
  return new Set((Array.isArray(list) ? list : []).filter((id) => TILE_LAYERS.includes(id)));
}

export const chromeFor = ({ phone = false } = {}) => (phone ? 'band' : 'rail');

const hasDevices = (layer, devices) =>
  !(layer.id in SHOWN_LAYERS) || !(devices instanceof Set) || SHOWN_LAYERS[layer.id].some((d) => devices.has(d));
const offered = (layer, { map, tiles, devices }) =>
  hasDevices(layer, devices) && (
    layer.on === 'any'
    || (layer.on === 'picture' && map === 'picture')
    || (layer.on === 'tiles' && map === 'street' && !!tiles));

export function groupsFor(where) {
  return GROUPS.map((g) => ({ ...g, layers: g.layers.filter((l) => offered(l, where)) }))
    .filter((g) => g.layers.length)
    .map((g) => ({ ...g, plain: g.layers.length === 1 && g.layers[0].kind === 'switch' }));
}

export function countOn(group, on) {
  const lit = new Set(on || []);
  return group.layers.filter((l) => l.kind === 'switch' && lit.has(l.id)).length;
}

export const RAIL = { inset: 18, pad: 12, button: 44, gap: 2, rule: 9 };

export function railHeight(buttons, rules) {
  return RAIL.pad + buttons * RAIL.button + Math.max(0, buttons - 1) * RAIL.gap + rules * RAIL.rule;
}

export function fit({ height, scenes, groups }) {
  const room = height - 2 * RAIL.inset;
  const rules = groups ? 2 : 1;
  if (railHeight(scenes + groups + 1, rules) <= room) return 'full';
  if (groups > 1 && railHeight(scenes + 2, 2) <= room) return 'layers';
  return 'scroll';
}

export const FOLD_KEY = 'atlas.rail.unfolded';

export const unfolded = (stored) => stored === '1';

export const toggled = (stored) => (unfolded(stored) ? '0' : '1');

export function foldKey(ev) {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.tag || '') || ev.editable) return false;
  if (ev.ctrl || ev.meta || ev.alt) return false;
  return ev.key === '[';
}

export function flag(id, name) {
  const scene = SCENES.find((s) => s.id === id);
  const group = GROUPS.find((g) => g.id === id);
  return {
    name: (name || (group ? group.id : id)).trim().toUpperCase(),
    line: scene ? scene.line : group ? group.line : '',
  };
}
