
export function crownLine() {
  const bar = document.body.classList.contains('chrome-rail') ? document.querySelector('.premise-bar') : document.getElementById('scenes-list');
  return bar?.getBoundingClientRect().bottom || 56;
}

export function standWans(map, marks) {
  const box = (el) => el.getBoundingClientRect();
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > -6 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > -4;
  const taken = marks.filter((mk) => !mk.wanLine).map((mk) => box(mk.getElement()));
  const card = document.getElementById('card');
  if (card?.classList.contains('visible')) taken.push(box(card));
  for (const c of document.querySelectorAll('.rl-crumb')) taken.push(box(c));
  for (const c of document.querySelectorAll('.zoom-stack .chrome')) if (c.offsetWidth) taken.push(box(c));
  const top = crownLine() + 4;
  for (const mk of marks.filter((x) => x.wanLine)) {
    const el = mk.getElement();
    const w = el.offsetWidth, h = el.offsetHeight;
    const [pa, pb] = mk.wanLine();
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const across = [-(pb.y - pa.y) / len, (pb.x - pa.x) / len];
    const out = Math.min(len, Math.hypot(innerWidth, innerHeight));
    let best = null;
    for (const nudge of [0, 20, -20, 40, -40, 60, -60, 80, -80]) {
      for (let i = 1; i <= 48 && !(best && best.cover === 0); i++) {
        const t = (i / 48) * (out / len);
        const along = { x: pa.x + (pb.x - pa.x) * t, y: pa.y + (pb.y - pa.y) * t };
        const p = { x: along.x + across[0] * nudge, y: along.y + across[1] * nudge };
        if (Math.hypot(p.x - pa.x, p.y - pa.y) < 40) continue;
        const r = { left: p.x - w / 2, right: p.x + w / 2, top: p.y - h / 2, bottom: p.y + h / 2 };
        if (r.left < 8 || r.right > innerWidth - 8 || r.top < top || r.bottom > innerHeight - 30) continue;
        const cover = taken.reduce((sum, q) => sum + (hit(r, q)
          ? Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)) + 1 : 0), 0);
        if (!best || cover < best.cover) best = { p, r, cover };
      }
      if (best && best.cover === 0) break;
    }
    if (best) { mk.setLngLat(map.unproject([best.p.x, best.p.y])); taken.push(best.r); } else taken.push(box(el));
    el.style.visibility = '';
  }
}
