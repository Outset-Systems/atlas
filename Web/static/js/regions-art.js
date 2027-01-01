
import { STATIC, A, REDUCED, $ } from './config.js';
import { drawnPlansNow } from './premises-tree.js';
import * as M from './region-model.js';
import { planSheets } from './plan-sheet.js';
import { artNow, chosenStyle, nightUrl, ownLook, refreshStyle } from './table.js';

const stage = $('stage');
const FADE_MS = REDUCED ? 0 : 200;

const NONE = Object.freeze([]);
let withDrawn = { from: null, drawn: null, side: null, earth: NONE, fromFile: new Set(), list: [] };
export let styleRegions = new Map();
let realmArt = null;
const ownFile = () => (realmArt && styleRegions.get(realmArt)) || NONE;
export const datasetRegions = () => {
  const own = Array.isArray(A.DATA?.regions) ? A.DATA.regions : NONE;
  const drawn = drawnPlansNow();
  const side = ownFile();
  if (withDrawn.from !== own || withDrawn.drawn !== drawn || withDrawn.side !== side) {
    const earth = side.length ? M.geoRegions(side, [...own, ...drawn].map((r) => r?.id)) : NONE;
    const same = withDrawn.from === own && withDrawn.drawn === drawn &&
      earth.length === withDrawn.earth.length && earth.every((r, i) => r === withDrawn.earth[i]);
    withDrawn = { from: own, drawn, side, earth, fromFile: new Set(earth.map((r) => r.id)),
      list: same ? withDrawn.list : earth.length || drawn.length ? [...own, ...earth, ...drawn] : own };
  }
  return withDrawn.list;
};
export const inOwnFile = (r) => !onOtherStyle() && (datasetRegions(), withDrawn.fromFile.has(r.id));
export const onOtherStyle = () => {
  const art = chosenStyle();
  return Boolean(art) && art !== realmArt;
};

export const regionArt = () => (onOtherStyle() ? chosenStyle() : '');
export const everyRegion = () => (onOtherStyle() ? styleRegions.get(chosenStyle()) || [] : datasetRegions());

let plansFrom = null, plansList = [];
export const plans = () => {
  const all = datasetRegions();
  if (all !== plansFrom) { plansFrom = all; plansList = all.filter((r) => r && r.standalone === true); }
  return plansList;
};

export let MAPS_BY_NAME;
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const isLight = () => document.documentElement.dataset.scheme === 'light';
const sheets = () => planSheets(token);
export const drawnPicture = (r) => (r?.drawn ? { ...sheets(), geo: null } : null);
export const artUrl = (r) => (r.drawn ? sheets()[isLight() ? 'day' : 'night'] : mapUrl(r.map));
const mapUrl = (name) => {
  const known = MAPS_BY_NAME?.[name];
  return known ? known.url : `${STATIC}map/${encodeURIComponent(name)}`;
};

export function useMaps(maps) {
  MAPS_BY_NAME = Object.fromEntries(maps.map((m) => [m.name, m]));
  realmArt = maps.find((m) => m.default)?.name || null;
  ownLook(maps.find((m) => m.default));
  styleRegions = new Map(maps.map((m) => [m.name, m.regions || []]));
  for (const art of [...styleRegions.values()].flat()) MAPS_BY_NAME[art.map] ??= art;
  if (!chosenStyle()) return false;
  refreshStyle(maps.find((m) => m.name === chosenStyle()));
  return true;
}

let paintSmall = null;
export function smallMap(img, parent, top) {
  paintSmall = () => { img.src = !parent ? artNow(top) : !isLight() && parent.night_url ? nightUrl(parent) : artUrl(parent); };
  paintSmall();
}
if (typeof MutationObserver === 'function') {
  new MutationObserver(() => paintSmall?.())
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
}

export async function loadArt(url) {
  const img = new Image();
  await new Promise((ok, fail) => {
    img.onload = () => ok();
    img.onerror = () => fail(new Error('the detailed map could not be loaded'));
    img.src = url;
  });
  try { await img.decode?.(); } catch {   }
  return { url, w: img.naturalWidth || 2048, h: img.naturalHeight || 2048 };
}

export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function crossing(change) {
  document.body.classList.add('rg-crossing');
  stage.classList.add('rg-fading');
  await wait(FADE_MS);
  change();
  stage.classList.remove('rg-fading');
  await wait(FADE_MS);
  document.body.classList.remove('rg-crossing');
}
