// The console shell's status band, as plain data: what the map holds and how
// the watch sees it. No DOM here, so it can be checked without a browser.

const TROUBLE = new Set(['down', 'degraded']);

export function surveyCounts(data) {
  const premises = Array.isArray(data?.premises) ? data.premises : [];
  const level = (l) => premises.filter((p) => p && p.level === l).length;
  const stubs = Array.isArray(data?.stubs) ? data.stubs : [];
  const routes = Array.isArray(data?.routes) ? data.routes : [];
  const uplinkStubs = stubs.filter((s) => s && s.kind === 'internet').length;
  return {
    sites: level('site'),
    buildings: level('building'),
    places: Array.isArray(data?.nodes) ? data.nodes.length : 0,
    // a lab with no internet stub still reaches the world by a wan route
    uplinks: uplinkStubs || (routes.some((r) => r && r.kind === 'wan') ? 1 : 0),
  };
}

export function watchState(feed, sources) {
  const list = Object.values(sources || {});
  const ok = list.filter((s) => s === 'ok').length;
  const nodes = Object.values(feed?.nodes || {});
  const down = nodes.filter((n) => n && n.state === 'down').length;
  const trouble = nodes.filter((n) => n && TROUBLE.has(n.state)).length;
  let live = 'static';
  if (list.length && ok === list.length) live = 'live';
  else if (ok) live = 'partial';
  else if (list.length) live = 'silent';
  return {
    live,
    word: { live: 'LIVE', partial: 'PARTIAL', silent: 'NO ANSWER', static: 'STATIC' }[live],
    sources: list.length ? `${ok}/${list.length}` : '–',
    trouble,
    tone: down ? 'down' : trouble ? 'warn' : 'up',
  };
}

export function clock(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export const BOOT_STEPS = ['survey', 'map', 'draw', 'sources', 'open'];

export function bootProgress(done) {
  const n = BOOT_STEPS.filter((s) => done.has(s)).length;
  return Math.round((n / BOOT_STEPS.length) * 100);
}
