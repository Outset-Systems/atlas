
const PAST = 0.6;

export function wheeledOut({ site = '', zoom = NaN, stop = NaN, outAt = 0, flownAt = 0, upAt = 0, now = 0 } = {}) {
  return Boolean(site) && outAt > flownAt && now - outAt <= 1200 && now - upAt >= 900 && zoom < stop - PAST;
}

export function restWheel(map, still = false, later = setTimeout) {
  map.scrollZoom.disable();
  map.scrollZoom.reset();
  later(() => map.scrollZoom.enable(), still ? 300 : 1300);
}
