// Retake the README pictures from the bundled demo lab (the Fernhill Workshop).
//
// Start a look-only Atlas on the demo lab first, from Web/:
//
//   ATLAS_AUTH_MODE=standalone ATLAS_FALLBACK=bundled ATLAS_DEMO_FIGURES=1 \
//   ATLAS_READONLY=1 ATLAS_WHOIS=0 ATLAS_DATA=/tmp/atlas-shots/lab.json \
//   gunicorn -b 127.0.0.1:5006 -w 1 app:app
//
// then, with Playwright and ffmpeg installed:
//
//   node tools/screenshots.mjs [http://127.0.0.1:5006] [docs/img]
//
// Every picture is 1440x900 in the dark scheme, plus one phone picture at
// 390x844 and tour.gif made from the desktop pictures. Every name and address
// in them is invented: they come from the demo lab, never from a real map.

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:5006';
const OUT = process.argv[3] || 'docs/img';
// WebGL for the street map in a headless browser
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// the status band shows a clock: pin it, so retaken pictures differ only where Atlas did
const CLOCK = new Date('2026-12-07T10:42:00Z');

const settle = (page, ms = 1500) => page.waitForTimeout(ms);

async function open(page) {
  await page.clock.setFixedTime(CLOCK);
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  // the loading screen ticks off its steps, then the map draws its tiles
  await page.waitForSelector('.scene[data-scene="rack"]', { state: 'visible' });
  await settle(page, 6000);
}

async function scene(page, id) {
  await page.keyboard.press('Escape');
  await page.click(`.scene[data-scene="${id}"]`);
  await settle(page, 2000);
}

// pick the first row of the scene's left-hand list, so the detail column is filled
async function pickFirst(page, selector) {
  const row = page.locator(selector).first();
  if (await row.count()) { await row.click(); await settle(page, 800); }
}

const SHOTS = [
  { file: 'map', go: async () => {} },
  { file: 'racks', go: async (p) => { await scene(p, 'rack'); await pickFirst(p, '.rel-unit, [data-unit]'); } },
  { file: 'resources', go: async (p) => { await scene(p, 'rack'); await p.click('.rel-tool[data-scene="tribute"]'); await settle(p); } },
  { file: 'topology', go: async (p) => { await scene(p, 'path'); } },
  { file: 'addresses', go: async (p) => { await scene(p, 'ledger'); } },
  { file: 'calendar', go: async (p) => { await scene(p, 'calendar'); } },
  { file: 'certificates', go: async (p) => { await scene(p, 'seals'); } },
  { file: 'tripwires', go: async (p) => { await scene(p, 'stones'); } },
];

const browser = await chromium.launch({ args: ARGS });
const frames = mkdtempSync(join(tmpdir(), 'atlas-tour-'));
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  await open(page);
  for (const [i, shot] of SHOTS.entries()) {
    await shot.go(page);
    await page.screenshot({ path: `${OUT}/${shot.file}.png` });
    await page.screenshot({ path: join(frames, `${String(i).padStart(2, '0')}.png`) });
    console.log('✓', shot.file);
  }
  await page.close();

  const phone = await browser.newPage({ ...devices['iPhone 13'], colorScheme: 'dark' });
  await open(phone);
  // a phone opens Hardware from its band of tabs; pick a loose machine for its detail
  await phone.locator('.scene[data-scene="rack"]:visible').first().click();
  await settle(phone, 2500);
  await phone.locator('.rel-rear-item:visible').nth(1).click();
  await settle(phone);
  await phone.screenshot({ path: `${OUT}/phone.png` });
  console.log('✓ phone');
  await phone.close();

  // two seconds a picture, at 960 wide, one palette for the whole tour
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '0.5', '-i', join(frames, '%02d.png'),
    '-vf', 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer',
    '-loop', '0', `${OUT}/tour.gif`]);
  console.log('✓ tour.gif');
} finally {
  await browser.close();
  rmSync(frames, { recursive: true, force: true });
}
