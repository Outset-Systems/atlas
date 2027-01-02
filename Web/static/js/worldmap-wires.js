
import { under } from './premises-model.js';
import { rollState } from './worldmap-model.js';
import { kindsOf, linkId, wireOf } from './site-nets-model.js';

const known = (nodes) => (Array.isArray(nodes) ? nodes : []).filter((n) => n?.id);

export function placeState({ ix, where }, nodes, id, heard) {
  return rollState(known(nodes).filter((n) => under(ix, where.get(n.id), id)).map((n) => heard(n.id)));
}

export function routeInk(nodes, hues, heard, zone = '') {
  const zoneOf = new Map(known(nodes).map((n) => [n.id, n.zone]));
  return (a, b) => ({ hue: hues.get(zoneOf.get(b)) || '', down: heard(a) === 'down' || heard(b) === 'down',
    faint: Boolean(zone) && zoneOf.get(b) !== zone });
}
export const hostWires = (pairs, ink) => pairs.map(([a, b]) => ({ a: `n:${a}`, b: `n:${b}`, ...ink(a, b) }));

export function wanWires(wans, nets, site, { fan = false, heard = () => null, zone = '' } = {}) {
  return wans.map((w) => {
    const far = w.site || w.ends?.[1] || '';
    const link = (far && nets.bundles.find((x) => (x.a === site ? x.b : x.b === site ? x.a : '') === far))
      || { kind: 'way', way: true, strands: [], down: (w.ends || []).some((id) => heard(id) === 'down') };
    return { ...w, kind: link.kind, draw: wireOf(link, { turn: fan && !zone, zone }) };
  });
}

const WAY_KINDS = new Set(['wan', 'edge']);
function looseWays({ at, nets, ix, where, routes, heard }) {
  const ends = [...nets.ends.keys()], inSite = (id) => under(ix, where.get(id), at);
  const linked = (id) => ends.some((e) => e === id || under(ix, where.get(id), e));
  return (Array.isArray(routes) ? routes : []).filter((r) => r && typeof r.from === 'string' && typeof r.to === 'string'
    && WAY_KINDS.has(r.kind) && inSite(r.from) !== inSite(r.to) && !linked(inSite(r.from) ? r.to : r.from))
    .map((r) => ({ kind: 'way', way: true, down: heard(r.from) === 'down' || heard(r.to) === 'down' }));
}
export function linkKey({ shown, globe, at, floor, nets, joined, ix, where, nodes, zones, routes, heard = () => null }) {
  if (!shown) return null;
  if (globe) return joined.length ? nets.key : null;
  if (!at) return null;
  const mine = nets.bundles.filter((b) => b.a === at || b.b === at), kinds = kindsOf([...mine, ...looseWays({ at, nets, ix, where, routes, heard })]);
  if (floor) {
    const held = new Set(known(nodes).filter((n) => under(ix, where.get(n.id), floor)).map((n) => n.zone));
    return { kinds, nets: known(zones).filter((z) => held.has(z.id)).map((z) => ({ id: z.id, name: z.name || z.id, hue: z.net_hue || z.hue || '' })) };
  }
  const carried = new Set(mine.flatMap((b) => b.strands.map((s) => s.id)));
  return { kinds, nets: nets.key.nets.filter((n) => carried.has(n.id)) };
}

export function lookFor(looked, zone) {
  return (b) => {
    const mine = Boolean(looked) && [b.a, b.b, linkId(b)].includes(looked);
    return { zone: looked ? '' : zone, turn: mine, faint: Boolean(looked) && !mine };
  };
}

let last = null, looked = '', onLine = '', hooked = false;
function paintLinks() {
  if (!last?.ground) return;
  if (!last.atGlobe()) looked = '';
  last.ground.links(last.net, last.globe, lookFor(looked, last.focus()));
}
function lookAt(id) { if (id !== looked) { looked = id; paintLinks(); } }

export function drawLinks({ ground, layer, net, globe, atGlobe, repaint, focus, event }) {
  if (!hooked && layer) {
    hooked = true;
    for (const [ev, on] of [['pointerover', true], ['focusin', true], ['pointerout', false], ['focusout', false]]) {
      layer.addEventListener(ev, (e) => {
        const id = e.target.closest?.('.wm-pin')?.dataset.pin;
        if (id && (!on || last?.atGlobe())) lookAt(on ? id : '');
      });
    }
    layer.addEventListener('wm-link', ({ detail }) => {
      if (detail ? last?.atGlobe() : looked === onLine) lookAt(detail);
      onLine = detail;
    });
    addEventListener(event, () => last?.repaint());
  }
  last = { ground, net, globe, atGlobe, repaint, focus };
  paintLinks();
}
