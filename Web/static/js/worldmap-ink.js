
export const ROLES = {
  '--abyss': '--map-sea', '--surface': '--map-land', '--surface-2': '--map-block',
  '--ink-line': '--map-road', '--ink-soft': '--map-soft', '--gilt': '--map-gilt',
  '--text': '--map-ink', '--text-dim': '--map-dim', '--tone-info': '--map-reach',
};

export function token(name, fallback) {
  const css = getComputedStyle(document.documentElement);
  const read = (n) => (n ? css.getPropertyValue(n).trim() : '');
  return read(ROLES[name]) || read(name) || fallback;
}

export const farTones = (water, earth, raised, read = token) => (read('--map-halo', '')
  ? { sea: water, land: earth } : { sea: earth, land: raised });

const isHue = (v) => Array.isArray(v) && v[0] === 'coalesce' && JSON.stringify(v[1]) === '["get","hue"]';
export const DEEPER = 0.36;
const deeper = (v, ink) => ['interpolate-lab', ['linear'], DEEPER, 0, ['to-color', v], 1, ink];

export function dayOf(style, read = token) {
  const halo = read('--map-halo', '');
  if (!halo) return style;
  const ink = read('--text', '#0f172a');
  for (const { paint = {} } of style.layers) {
    for (const [prop, value] of Object.entries(paint)) {
      if (prop === 'text-halo-color' || value === '#000000') paint[prop] = halo;
      else if (prop.endsWith('-color') && isHue(value)) paint[prop] = deeper(value, ink);
    }
  }
  const ground = style.layers.find((l) => l.id === 'ground');
  if (ground && !style.layers.some((l) => l.id === 'earth')) ground.paint['background-color'] = read('--surface', '#edf1f6');
  if (style.light) style.light = { ...style.light, intensity: 0.2 };
  return style;
}

export function reInk(map, style) {
  if (!map.getLayer(style.layers[0].id)) { map.once('style.load', () => reInk(map, style)); return; }
  for (const { id, paint = {} } of style.layers) {
    if (!map.getLayer(id)) continue;
    for (const [prop, value] of Object.entries(paint)) if (prop.endsWith('-color')) map.setPaintProperty(id, prop, value);
  }
  if (style.light) map.setLight(style.light);
}
