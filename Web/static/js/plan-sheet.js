
export const SHEET_INKS = {
  night: [['--abyss', '#1d2021'], ['--ink-line', '#504945'], ['--ink-soft', '#665c54']],
  day: [['--map-land', '#edf1f6'], ['--map-line', '#94a3b8'], ['--map-coast', '#64748b']],
};

const W = 1600, H = 1000, STEP = 50;

export function sheetUrl([ground, line, wall]) {
  let grid = '';
  for (let x = STEP; x < W; x += STEP) grid += `M${x} 0V${H}`;
  for (let y = STEP; y < H; y += STEP) grid += `M0 ${y}H${W}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<rect width="${W}" height="${H}" fill="${ground}"/>`
    + `<path d="${grid}" stroke="${line}" stroke-width="1" opacity="0.45" fill="none"/>`
    + `<rect x="60" y="50" width="${W - 120}" height="${H - 100}" fill="none" stroke="${wall}" stroke-width="3"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function planSheets(read) {
  const of = (inks) => sheetUrl(inks.map(([name, fallback]) => read(name) || fallback));
  return { day: of(SHEET_INKS.day), night: of(SHEET_INKS.night) };
}
