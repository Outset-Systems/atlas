
export const REST = 700, FADE = 800;

const parts = (hex) => {
  const h = hex.replace('#', ''), full = h.length < 6 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
};
export function between(a, b, k) {
  const p = parts(a), q = parts(b);
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

export function hueAt(own, hues, ms) {
  const turn = Math.floor(Math.max(0, ms) / (FADE + REST)), t = Math.min(1, (Math.max(0, ms) % (FADE + REST)) / FADE);
  const to = hues[turn % hues.length], from = turn ? hues[(turn - 1) % hues.length] : own;
  return between(from, to, t * t * (3 - 2 * t));
}

export function lineNear(lines, x, y, near) {
  let best = near, hit = '';
  for (const { link, at } of lines) {
    for (let i = 1; i < at.length; i += 1) {
      const p = at[i - 1], dx = at[i].x - p.x, dy = at[i].y - p.y;
      const k = Math.min(1, Math.max(0, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1)));
      const far = Math.hypot(x - p.x - k * dx, y - p.y - k * dy);
      if (far <= best) { best = far; hit = link; }
    }
  }
  return hit;
}

export function turner(paint) {
  let on = '', began = 0, frame = 0;
  const tick = (now) => { paint(Math.max(0, now - began)); frame = requestAnimationFrame(tick); };
  return (what) => {
    if (what === on) return;
    on = what; cancelAnimationFrame(frame);
    if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    began = performance.now(); frame = requestAnimationFrame(tick);
  };
}
