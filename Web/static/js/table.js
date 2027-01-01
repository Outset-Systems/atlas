
import { STATIC, A, CFG, $, esc, canAdminWrite, getJSON, mayEditMap, editor } from './config.js';
import { say, setStyleWords } from './words.js';
import { picture } from './picture-state.js';

const WALLPAPER_KEY = 'atlas-wallpaper';
const TILT_KEY = 'atlas-tilt';

const THEMABLE = [
  'abyss', 'surface', 'surface-2', 'ink-line', 'ink-soft',
  'parchment', 'parchment-dim', 'card-ink', 'card-ink-soft',
  'gilt', 'gilt-bright', 'gilt-rgb', 'text', 'text-dim',
  'discover', 'discover-hover', 'depth', 'depth-rgb',
];
const VALUE_OK = /^[#a-zA-Z0-9(),.\s%-]{1,64}$/;

const stored = () => {
  try {
    return JSON.parse(localStorage.getItem(WALLPAPER_KEY) || 'null') || CFG.DEFAULT_STYLE;
  } catch { return CFG.DEFAULT_STYLE; }
};
export const chosenStyle = () => stored()?.name || null;
export const styleName = () => stored()?.label || null;
const store = (v) => {
  try {
    if (v) localStorage.setItem(WALLPAPER_KEY, JSON.stringify(v));
    else localStorage.removeItem(WALLPAPER_KEY);
  } catch {   }
};

const veilTitle = document.querySelector('.veil-title');
const realmName = { tab: document.title, veil: veilTitle?.textContent || '' };

let own = { bright: false, geo: null, night: null };
export function ownLook(m) {
  own = { bright: m?.bright === true, geo: m?.geo || null, night: m?.night || null };
  look(stored());
}

const ownSrc = $('map-base')?.getAttribute('src') || '';
let pending = null;
const picking = () => Boolean(pending && !pending.signal.aborted);
const artUrl = (url) => (url ? String(url).replace(/^static\/(?:~[^/]+\/)?map\//, `${STATIC}map/`) : '');
const sameArt = (a, b) => Boolean(a && b) && new URL(a, location.href).href === new URL(b, location.href).href;
const dark = () => document.documentElement.dataset.scheme === 'dark';
const refused = new Set();
let swapping = 0;
let geoWas = 'null';

function shownPicture(style) {
  const r = picture.region;
  if (r && A.inRegion?.()) {
    const under = style ? style.bright === true : own.bright;
    return { day: r.day, night: artUrl(r.night), bright: under || Boolean(picture.regionBright?.()), geo: r.geo, region: true };
  }
  return style
    ? { day: artUrl(style.url), night: artUrl(style.night), bright: style.bright === true, geo: style.geo || null }
    : { day: ownSrc, night: artUrl(own.night), bright: own.bright, geo: own.geo };
}

function look(style) {
  const base = $('map-base');
  const p = shownPicture(style);
  picture.geo = p.geo;
  const geoNow = JSON.stringify(p.geo);
  if (geoNow !== geoWas) { geoWas = geoNow; dispatchEvent(new CustomEvent('atlas:picture')); }
  const onNight = Boolean(p.night) && sameArt(base?.src, p.night);
  if (p.region) {
    document.body.classList.toggle('style-bright', p.bright && !onNight);
    if (base && p.night && !picking()) showFor(base, p, onNight);
    return;
  }
  const inRegion = Boolean(A.inRegion?.());
  const planInk = inRegion && (p.night || p.geo) ? Boolean(picture.regionBright?.()) : null;
  document.body.classList.toggle('style-bright', planInk ?? (p.bright && (inRegion || !onNight)));
  if (!base || !p.night || picking() || inRegion) return;
  showFor(base, p, onNight);
}

function showFor(base, p, onNight) {
  if (!onNight && !sameArt(base.src, p.day)) return;
  const want = dark() && !refused.has(p.night) ? p.night : p.day;
  if (refused.has(want) || sameArt(base.src, want)) return;
  if (!A.MAPW && !(base.complete && base.naturalWidth)) { waitForBase(base); return; }
  swapTo(base, want);
}

export function lookAgain() {
  swapping++;
  look(stored());
}

export const nightUrl = (r) => artUrl(r.night_url);
export function artNow(src) {
  const s = stored();
  const day = s ? artUrl(s.url) : ownSrc, night = artUrl(s ? s.night : own.night);
  if (!night || refused.has(night) || !(sameArt(src, day) || sameArt(src, night))) return src;
  return dark() ? night : day;
}

let baseWait = false;
function waitForBase(base) {
  if (baseWait) return;
  baseWait = true;
  const again = () => { baseWait = false; look(stored()); };
  base.addEventListener('load', again, { once: true });
  base.addEventListener('error', () => { baseWait = false; }, { once: true });
}

function swapTo(base, url) {
  const token = ++swapping;
  const img = new Image();
  img.onload = () => {
    if (token !== swapping || picking() || (A.inRegion?.() && !picture.region)) return;
    const now = shownPicture(stored());
    const shown = sameArt(base.src, now.day) || sameArt(base.src, now.night);
    const want = dark() && !refused.has(now.night) ? now.night : now.day;
    if (!shown || !sameArt(url, want)) return;
    const w = A.MAPW || (base.complete ? base.naturalWidth : 0);
    const h = A.MAPH || (base.complete ? base.naturalHeight : 0);
    if (!w || !h) { waitForBase(base); return; }
    if (img.naturalWidth !== w || img.naturalHeight !== h) {
      refused.add(url);
      look(stored());
      return;
    }
    base.src = url;
    look(stored());
  };
  img.onerror = () => {
    if (token !== swapping) return;
    refused.add(url);
    look(stored());
  };
  img.src = url;
}

if (typeof MutationObserver === 'function') {
  new MutationObserver(() => look(stored()))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
  let regionWas = false;
  new MutationObserver(() => {
    const now = document.body.classList.contains('region-open');
    if (now !== regionWas) { regionWas = now; look(stored()); }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

function wear(style) {
  A.stylePlaces = Object.keys(style?.places || {}).length ? style.places : null;
  A.styleZones = style?.zones || null;
  A.styleLogos = style?.logos || null;
  A.styleArt = style?.name || null;
  A.styleLabel = style?.label || null;
  document.body.classList.toggle('on-style', Boolean(style));
  look(style);
  setStyleWords(style?.words);
  document.body.classList.toggle('tripwire-eye', (style ? style.tripwire : CFG.THEME?.tripwire) === 'eye');
  const label = style?.label;
  document.title = label ? `${label} Atlas` : realmName.tab;
  if (veilTitle) veilTitle.textContent = label ? label.toUpperCase() : realmName.veil;
}

const styleOf = (m) => ({
  name: m.name, url: m.url, theme: m.theme || null,
  label: m.label || null, bright: m.bright === true, places: m.places || {}, zones: m.zones || {},
  words: m.words || {}, tripwire: m.tripwire || 'bird', logos: m.logos || {},
  geo: m.geo || null, night: m.night || null,
});

export function refreshStyle(m) {
  const had = stored();
  if (!m || !had || m.name !== had.name) return;
  const now = styleOf(m);
  if (JSON.stringify([had.label, had.bright, had.places, had.zones, had.words, had.tripwire, had.logos, had.geo ?? null, had.night ?? null]) ===
      JSON.stringify([now.label, now.bright, now.places, now.zones, now.words, now.tripwire, now.logos, now.geo, now.night])) return;
  store({ ...had, ...now });
  wear(now);
  A.buildWorld?.();
}

function applyTheme(theme) {
  const root = document.documentElement;
  for (const key of THEMABLE) root.style.removeProperty('--' + key);
  if (!theme) return;
  for (const key of THEMABLE) {
    const val = theme[key];
    if (typeof val === 'string' && VALUE_OK.test(val)) root.style.setProperty('--' + key, val);
  }
}

const mapBase = $('map-base');
(function applyEarly() {
  const pick = stored();
  wear(pick);
  if (!mapBase || !pick?.url) { if (pick?.theme) applyTheme(pick.theme); return; }
  mapBase.dataset.realmSrc = mapBase.src;
  mapBase.src = artUrl(pick.url);
  look(pick);
  applyTheme(pick.theme || null);
  mapBase.addEventListener('error', () => {
    if (picking()) return;
    store(null);
    applyTheme(null);
    wear(null);
    mapBase.src = mapBase.dataset.realmSrc;
    if (A.MAPW && !mapBase.naturalWidth) {
      try {
        if (!sessionStorage.getItem('atlas-wallpaper-retry')) {
          sessionStorage.setItem('atlas-wallpaper-retry', '1');
          location.reload();
        }
      } catch {   }
    }
  }, { once: true });
})();

async function buildTable() {
  const holder = $('sp-maps');
  if (!holder) return;
  let maps = [];
  try {
    maps = ((await getJSON('api/v2/maps')).maps || []).filter((m) => !m.zoom || m.name === stored()?.name);
  } catch {   }
  if (!maps.length) {
    holder.innerHTML = '<div class="sp-hint">No map images found. Using the default background.</div>';
    drawOwn([], mayEditMap());
    buildProvisioners(holder);
    return;
  }
  const current = stored();
  const admin = mayEditMap();
  let builtIn = null;
  if (admin) {
    try {
      const Editor = await editor();
      builtIn = new Set(((await Editor.mapArt()).images || []).filter((i) => i.bundled).map((i) => i.name));
    } catch {   }
  }
  const acts = (m) => {
    if (!admin) return '';
    const why = !builtIn ? 'The list of map images could not be read'
      : builtIn.has(m.name) ? 'Built into the Atlas: it cannot be deleted here'
        : m.default ? 'This is the map’s own picture: choose another above first'
          : m.name === CFG.DEFAULT_STYLE?.name ? 'This Atlas shows this map to everyone to start with (ATLAS_DEFAULT_STYLE)' : '';
    return '<span class="spm-acts">' +
      `<button type="button" class="spm-act" data-rename="${esc(m.name)}" title="Rename ${esc(m.label)}" aria-label="Rename ${esc(m.label)}">✎\uFE0E</button>` +
      `<button type="button" class="spm-act spm-del" data-delete="${esc(m.name)}"${why ? ' disabled' : ''} ` +
        `title="${esc(why || `Delete ${m.label}`)}" aria-label="Delete ${esc(m.label)}">✕\uFE0E</button></span>`;
  };
  holder.innerHTML = maps.map((m) =>
    `<div class="spm-item" data-item="${esc(m.name)}">` +
    `<div class="spm-row spm-still${m.default ? ' on' : ''}">` +
      `<img class="spm-thumb" src="${esc(m.url)}" alt="" loading="lazy">` +
      `<span class="spm-label">${esc(m.label)}</span>` +
      (m.default ? `<span class="spm-tag">${say('the realm’s')}</span>` : '') +
      (m.theme ? `<span class="spm-tag spm-tag-theme">theme</span>` : '') +
    `</div>${acts(m)}</div>`
  ).join('');
  for (const b of holder.querySelectorAll('[data-rename]')) {
    b.addEventListener('click', () => startRename(holder, maps.find((x) => x.name === b.dataset.rename)));
  }
  for (const b of holder.querySelectorAll('[data-delete]')) {
    b.addEventListener('click', () => pressDelete(b, maps.find((x) => x.name === b.dataset.delete)));
  }
  drawOwn(maps, admin);
  drawMine(maps, current);
  buildProvisioners(holder);
}
A.buildCartographer = buildTable;

const isStyle = (m) => Object.keys(m.places || {}).length > 0 || Object.keys(m.zones || {}).length > 0 ||
  (Array.isArray(m.regions) && m.regions.length > 0);

const OWN_SAY = 'What everyone sees who has chosen no background of their own. Hosts and zoom maps keep their spots on it, so a picture of another shape may need them moved. The page loads again to draw it.';
function drawOwn(maps, admin) {
  const own = $('med-own');
  const sayEl = $('med-own-say');
  if (!own || !sayEl) return;
  const now = maps.find((m) => m.default);
  const offered = maps.filter((m) => m.default || (!isStyle(m) && !m.zoom));
  own.innerHTML = offered.map((m) => `<option value="${esc(m.name)}">${esc(m.label)}</option>`).join('');
  if (now) own.value = now.name;
  own.disabled = !admin || offered.length < 2;
  own.onchange = () => setOwn(maps.find((m) => m.name === own.value), now);
  const styles = maps.length - offered.length;
  sayEl.textContent = [
    OWN_SAY,
    styles ? `${styles === 1 ? 'One map style is' : `${styles} map styles are`} not offered: a style would lose where it seats each host, and its zoom maps.` : '',
    CFG.DEFAULT_STYLE ? `This Atlas starts every browser on ${CFG.DEFAULT_STYLE.label || CFG.DEFAULT_STYLE.name} (ATLAS_DEFAULT_STYLE), which comes before the map's own.` : '',
    admin ? '' : 'Off here: it needs an admin, on an Atlas that takes changes.',
  ].filter(Boolean).join(' ');
}
async function setOwn(m, was) {
  const own = $('med-own');
  if (!m || m.name === was?.name) return;
  own.disabled = true;
  try {
    const Editor = await editor();
    await Editor.load();
    await Editor.apply([{ op: 'upsert', section: 'meta', body: { map_image: m.name } }],
      `the map's own picture is ${m.label} (MAP EDITOR)`);
    A.showToast?.(`${m.label} is the map's own picture now, for everyone.`);
    setTimeout(() => location.reload(), 900);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
    buildTable();
  }
}

function drawMine(maps, current) {
  const mine = $('sp-mine');
  if (!mine) return;
  const own = maps.find((m) => m.default);
  const rows = [...maps].sort((a, b) => Number(Boolean(b.default)) - Number(Boolean(a.default)));
  mine.innerHTML = rows.map((m) =>
    `<option value="${esc(m.name)}">${esc(m.label)}${m.default ? ' (the map’s own)' : ''}</option>`).join('');
  const worn = current ? current.name : own?.name;
  if (rows.some((m) => m.name === worn)) mine.value = worn;
  mine.disabled = rows.length < 2;
  mine.onchange = () => { const m = maps.find((x) => x.name === mine.value); if (m) pick(m); };
}

function startRename(holder, m) {
  const item = m && holder.querySelector(`.spm-item[data-item="${CSS.escape(m.name)}"]`);
  if (!item) return;
  item.innerHTML =
    `<input class="dir-input spm-name" type="text" maxlength="60" autocomplete="off" spellcheck="false" value="${esc(m.label)}" aria-label="The map's name">` +
    '<button type="button" class="sp-btn sp-btn-go spm-save">Save</button>' +
    '<button type="button" class="sp-btn spm-cancel">Cancel</button>';
  const input = item.querySelector('.spm-name');
  const save = async () => {
    const label = input.value.trim().replace(/\s+/g, ' ');
    try {
      const Editor = await editor();
      await Editor.load();
      const list = (Array.isArray(Editor.data?.meta?.map_art) ? Editor.data.meta.map_art : [])
        .filter((e) => e && typeof e === 'object');
      const had = list.find((e) => e.name === m.name);
      const entry = { ...(had || { name: m.name }) };
      if (label) entry.label = label; else delete entry.label;
      const rest = list.filter((e) => e.name !== m.name);
      const next = Object.keys(entry).length > 1 ? [...rest, entry] : rest;
      await Editor.apply([{ op: 'upsert', section: 'meta', body: { map_art: next.length ? next : null } }],
        label ? `the map ${m.name} is named ${label} (MAP EDITOR)` : `the map ${m.name} has its own name back (MAP EDITOR)`);
      A.showToast?.(label ? `It is ${label} now.` : 'It has its own name back.');
      await buildTable();
      try {
        refreshStyle(((await getJSON('api/v2/maps')).maps || []).find((x) => x.name === m.name));
      } catch {   }
    } catch (err) {
      A.showToast?.(`Not renamed: ${err.message || err}`);
    }
  };
  item.querySelector('.spm-save').addEventListener('click', save);
  item.querySelector('.spm-cancel').addEventListener('click', () => buildTable());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    else if (e.key === 'Escape') buildTable();
  });
  input.focus();
  input.select();
}

function pressDelete(b, m) {
  if (!m || b.disabled) return;
  if (!b.classList.contains('armed')) {
    b.classList.add('armed');
    b.textContent = 'Delete?';
    b.title = `Press again to delete ${m.label} for everyone. This cannot be undone.`;
    setTimeout(() => { if (b.isConnected) buildTable(); }, 5000);
    return;
  }
  b.disabled = true;
  (async () => {
    try {
      const Editor = await editor();
      await Editor.deleteMapArt(m.name);
      A.showToast?.(`${m.label} is deleted.`);
      try {
        await Editor.load();
        const list = Array.isArray(Editor.data?.meta?.map_art) ? Editor.data.meta.map_art : [];
        if (list.some((e) => e?.name === m.name)) {
          const rest = list.filter((e) => e?.name !== m.name);
          await Editor.apply([{ op: 'upsert', section: 'meta', body: { map_art: rest.length ? rest : null } }],
            `the deleted map ${m.name} no longer has a name kept (MAP EDITOR)`);
        }
      } catch {   }
      if (stored()?.name === m.name && !CFG.DEFAULT_STYLE) {
        store(null);
        location.reload();
        return;
      }
    } catch (err) {
      A.showToast?.(`Not deleted: ${err.message || err}`);
    }
    buildTable();
  })();
}

function buildProvisioners(holder) {
  if (!canAdminWrite()) {
    const off = document.createElement('div');
    off.className = 'spm-new';
    off.innerHTML =
      `<div class="sp-actions"><button class="sp-btn" type="button" disabled>Upload a map image…</button></div>` +
      `<div class="sp-hint">Upload is off here: it needs an admin, on an Atlas that takes changes.</div>`;
    holder.append(off);
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'spm-new';
  wrap.innerHTML =
    `<div class="sp-actions">` +
      `<button class="sp-btn" id="spm-upload">Upload a map image…</button>` +
      `<input type="file" id="spm-file" accept="image/png,image/jpeg,image/gif,image/webp" hidden>` +
    `</div>` +
    `<div class="sp-actions spm-survey-row">` +
      `<input class="dir-input spm-grow" id="spm-query" type="text" autocomplete="off" spellcheck="false"` +
        ` placeholder="an address or a zip code…" aria-label="Draw a picture of the streets round an address or zip code">` +
      `<button class="sp-btn" id="spm-survey">Draw picture</button>` +
    `</div>` +
    `<div class="sp-hint">Upload adds an image to the list for everyone. Draw picture paints the real` +
      ` buildings round an address from OpenStreetMap, as a picture for the 2D map; it takes up to a minute.` +
      ` The 3D map's Build map is under THE MAP STANDS ON.</div>`;
  holder.append(wrap);

  const file = wrap.querySelector('#spm-file');
  wrap.querySelector('#spm-upload').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      const j = await (await editor()).uploadMapArt(f);
      A.showToast?.(`${j.name} joins the gallery.`);
      buildTable();
    } catch (e) { A.showToast?.(e.message || 'the upload did not arrive'); }
    finally { file.value = ''; }
  });

  const q = wrap.querySelector('#spm-query');
  const go = wrap.querySelector('#spm-survey');
  const runSurvey = async () => {
    const query = q.value.trim();
    if (!query) { q.focus(); return; }
    go.disabled = true;
    const label = go.textContent;
    go.textContent = 'Drawing…';
    try {
      const j = await (await editor()).surveyMapArt(query);
      A.showToast?.(`Surveyed ${j.surveyed} — ${j.name} joins the gallery.`);
      q.value = '';
      buildTable();
    } catch (e) { A.showToast?.(e.message || 'the survey did not answer'); }
    finally { go.disabled = false; go.textContent = label; }
  };
  go.addEventListener('click', runSurvey);
  q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') runSurvey(); });
}

let stood = null;
function pick(m) {
  swapping++;
  A.leaveRegion?.();
  if (!picking()) {
    let kept = null;
    try { kept = localStorage.getItem(WALLPAPER_KEY); } catch {   }
    stood = { kept, style: stored(), src: mapBase?.getAttribute('src') };
  }
  if (m.default && !CFG.DEFAULT_STYLE) { store(null); applyTheme(null); }
  else { store(styleOf(m)); applyTheme(m.theme || null); }
  wear(stored());
  const target = m.default && !CFG.DEFAULT_STYLE ? (mapBase.dataset.realmSrc || m.url) : m.url;
  if (mapBase && mapBase.src !== new URL(target, location.href).href) {
    pending?.abort();
    const done = new AbortController();
    pending = done;
    const { signal } = done;
    mapBase.addEventListener('load', () => {
      if (!sameArt(mapBase.src, target)) return;
      done.abort();
      if (mapBase.naturalWidth === A.MAPW && mapBase.naturalHeight === A.MAPH) {
        look(stored());
        A.buildWorld?.();
        A.onStyleChange?.();
        A.showToast?.('The table is redressed.');
      } else {
        location.reload();
      }
    }, { signal });
    mapBase.addEventListener('error', () => {
      done.abort();
      try {
        if (stood.kept === null) localStorage.removeItem(WALLPAPER_KEY);
        else localStorage.setItem(WALLPAPER_KEY, stood.kept);
      } catch {   }
      applyTheme(stood.style?.theme || null);
      if (stood.src) mapBase.src = stood.src;
      wear(stood.style);
      A.showToast?.('That map could not be loaded. The table is as it was.');
      buildTable();
    }, { signal });
    mapBase.src = target;
  } else {
    look(stored());
    A.showToast?.(m.default ? 'The map’s own backdrop stands.' : 'The table is redressed.');
  }
  buildTable();
}

try { localStorage.removeItem(TILT_KEY); } catch {   }
document.body.classList.remove('tilted');
