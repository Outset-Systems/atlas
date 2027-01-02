
import { SITE_VIEW } from './worldmap-site.js';

export const ANGLE_KEY = 'atlas.world.angle';
export const STANDARD = Object.freeze({ pitch: SITE_VIEW.pitch, bearing: SITE_VIEW.bearing });
const LEAST = 20, MOST = 70;
const turn = (b) => ((((b + 180) % 360) + 360) % 360) - 180;

export function angleOf(v) {
  if (!v || !Number.isFinite(v.pitch) || !Number.isFinite(v.bearing) || v.pitch < LEAST) return null;
  return { pitch: Math.round(Math.min(MOST, v.pitch) * 10) / 10, bearing: Math.round(turn(v.bearing) * 10) / 10 };
}
export const sameAngle = (a, b) => Math.abs(a.pitch - b.pitch) < 3 && Math.abs(turn(a.bearing - b.bearing)) < 3;

const shelf = (store) => (store === undefined ? globalThis.localStorage : store);
let kept;
export function siteAngle(store) {
  if (kept === undefined || store !== undefined) {
    kept = null;
    try { kept = angleOf(JSON.parse(shelf(store)?.getItem(ANGLE_KEY) || 'null')); } catch {   }
  }
  return kept || STANDARD;
}
export function keepAngle(v, store) {
  const a = v && angleOf(v);
  kept = a && !sameAngle(a, STANDARD) ? a : null;
  try { if (kept) shelf(store)?.setItem(ANGLE_KEY, JSON.stringify(kept)); else shelf(store)?.removeItem(ANGLE_KEY); } catch {   }
  return siteAngle();
}

export function tiltButton(btn, { state, flip, changed }) {
  if (!btn) return Object.assign(() => {}, { shut: () => false });
  const menu = document.createElement('div');
  menu.className = 'view-menu band-menu rail-menu tilt-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'The angle sites open at');
  menu.innerHTML = '<button type="button" role="menuitem" data-angle="keep">Make this angle the default</button>' +
    '<button type="button" role="menuitem" data-angle="standard">Back to the standard angle</button>' +
    '<p class="tilt-hint">Turn or tilt the map first, then keep that angle here.</p>';
  document.body.append(menu);
  const [keep, standard] = menu.querySelectorAll('button'), hint = menu.querySelector('p');
  let timer = 0;
  const fill = () => {
    const s = state(), now = s.site && !s.above ? angleOf(s.now) : null;
    keep.disabled = !now || sameAngle(now, siteAngle());
    standard.hidden = siteAngle() === STANDARD;
    hint.hidden = !keep.disabled || !standard.hidden;
  };
  const shut = () => { clearTimeout(timer); menu.classList.remove('open'); };
  const open = () => {
    clearTimeout(timer);
    const s = state();
    if (!s.site || s.above) { shut(); return; }
    fill();
    const r = btn.getBoundingClientRect(), left = r.left + r.width / 2 < innerWidth / 2;
    menu.style.setProperty('--view-menu-y', `${Math.round(Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, r.top)))}px`);
    menu.style.left = left ? `${Math.round(r.right + 10)}px` : 'auto';
    menu.style.right = left ? 'auto' : `${Math.round(innerWidth - r.left + 10)}px`;
    menu.classList.add('open');
  };
  const leave = () => { clearTimeout(timer); timer = setTimeout(shut, 220); };
  for (const el of [btn, menu]) {
    el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') open(); });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') leave(); });
    el.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) open(); });
    el.addEventListener('focusout', leave);
  }
  btn.addEventListener('focusout', (e) => {
    const first = [keep, standard].find((b) => !b.disabled && !b.hidden);
    if (first && menu.classList.contains('open') && e.relatedTarget && e.relatedTarget === btn.nextElementSibling) first.focus();
  });
  const away = (e) => { if (!btn.contains(e.target) && !menu.contains(e.target)) shut(); };
  addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch' || !e.target.closest?.('.wm-map')) away(e); }, true);
  addEventListener('click', away, true);
  addEventListener('pointerup', () => { if (menu.classList.contains('open')) setTimeout(fill, 400); }, true);
  btn.addEventListener('click', () => { flip(); open(); });
  menu.addEventListener('click', (e) => {
    const what = e.target.closest('button')?.dataset.angle;
    if (!what) return;
    keepAngle(what === 'keep' ? state().now : null);
    changed();
    if (menu.contains(document.activeElement)) btn.focus({ preventScroll: true });
    fill();
    if (what === 'keep') shut();
  });
  const dress = ({ site, above }) => {
    document.body.classList.toggle('wm-straight', Boolean(site && above));
    btn.disabled = !site;
    btn.classList.toggle('lit', Boolean(site && above));
    btn.setAttribute('aria-pressed', String(Boolean(site && above)));
    btn.title = !site ? 'Look straight down on a site (go to a site first)' : above ? 'Look from an angle' : 'Look straight down';
    if (btn.disabled || above) shut(); else if (menu.classList.contains('open')) fill();
  };
  dress.shut = () => {
    const was = menu.classList.contains('open');
    if (was) { if (menu.contains(document.activeElement)) btn.focus(); shut(); }
    return was;
  };
  return dress;
}
