
import { adminName, adminUp, placeOf, sitePlace } from './admin-model.js';

const isCountry = (table, key) => Boolean(table?.countries && typeof key === 'string' && key
  && Object.hasOwn(table.countries, key) && adminName(table, key));

export function frameCountry(table, key) {
  if (!table || typeof key !== 'string' || !key) return '';
  if (isCountry(table, key)) return key;
  return adminUp(table, key, {});
}

export function landKey(table, at, lat, lon) {
  const p = placeOf(table, lat, lon);
  if (!isCountry(table, p.country)) return '';
  let key = p.country;
  if (at && p.state && adminName(table, p.state) && p.country === frameCountry(table, at)) key = p.state;
  return key === at ? '' : key;
}

export function upKey(table, { site = null, key = '' } = {}) {
  if (!table) return '';
  if (site) return adminUp(table, 'site', sitePlace(table, site));
  return key ? adminUp(table, key, {}) : '';
}

export function topKey(table, sites) {
  const at = (Array.isArray(sites) ? sites : []).map((s) => sitePlace(table, s));
  const { country = '', state = '' } = at[0] || {};
  if (!isCountry(table, country) || at.some((p) => p.country !== country)) return '';
  return state && adminName(table, state) && at.every((p) => p.state === state) ? state : country;
}

export const underTop = (table, key, top, sites) => (!top || (key !== top && adminUp(table, key, {}) === top)) &&
  (Array.isArray(sites) ? sites : []).some((s) => { const p = sitePlace(table, s); return p.country === key || p.state === key; });

export function stopDetail(table, { site = null, key = '' } = {}, top = '') {
  const none = { key: '', country: '', state: '', site: '', ...(top ? { top } : {}) };
  if (site && typeof site.id === 'string') {
    const p = table ? sitePlace(table, site) : { country: '', state: '' };
    return { ...none, country: p.country, state: p.state, site: site.id };
  }
  if (!table || !key || !adminName(table, key)) return none;
  if (isCountry(table, key)) return { ...none, key, country: key };
  const country = frameCountry(table, key);
  return country ? { ...none, key, country, state: key } : none;
}
