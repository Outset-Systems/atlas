
import { A, $ } from './config.js';

let lingerTick = 0;
export function linger(layer) {
  if (!layer || layer.hidden) return;
  layer.classList.add('wm-linger');
  const since = Date.now();
  clearInterval(lingerTick);
  lingerTick = setInterval(() => {
    if (!document.body.classList.contains('region-open') && Date.now() - since < 2000) return;
    clearInterval(lingerTick); lingerTick = 0;
    layer.classList.remove('wm-linger');
  }, 40);
}
let cardFade = 0, fadeEnd = null;
export function dressCard(on, here) {
  const cl = document.body.classList;
  const card = $('card');
  clearTimeout(cardFade);
  if (fadeEnd) { card?.removeEventListener('transitionend', fadeEnd); fadeEnd = null; }
  if (on) { cl.add('world-card'); return; }
  if (!cl.contains('world-card')) return;
  if (A.cardOpen?.() || !card) { cl.remove('world-card'); return; }
  const undress = () => {
    clearTimeout(cardFade);
    if (fadeEnd) { card.removeEventListener('transitionend', fadeEnd); fadeEnd = null; }
    if (!(here() && A.cardOpen?.())) cl.remove('world-card');
  };
  fadeEnd = (e) => { if (e.target === card && e.propertyName === 'opacity') undress(); };
  card.addEventListener('transitionend', fadeEnd);
  cardFade = setTimeout(undress, 1200);
}
