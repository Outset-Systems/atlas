
import { A, $ } from './config.js';
import { planOffered, premiseIndex, standsAt } from './premises-model.js';
import { openPremise, premiseScope } from './premises.js';
import { regionBusy } from './regions.js';
import { linger } from './worldmap-fades.js';
import { picture } from './picture-state.js';

let read = { data: null, ix: null, where: null };
function tree() {
  if (read.data !== A.DATA || !read.ix) { const ix = premiseIndex(A.DATA); read = { data: A.DATA, ix, where: standsAt(A.DATA, ix) }; }
  return read;
}
export function toFloor(id, lit = '', waits = 0) {
  if (regionBusy() && waits < 40) { setTimeout(() => toFloor(id, lit, waits + 1), 120); return; }
  openPremise(id, { exact: true });
  const cl = document.body.classList;
  const light = (tries) => {
    if (!lit || !premiseScope()) return;
    if (cl.contains('region-open') && !cl.contains('rg-crossing')) {
      for (const mk of document.querySelectorAll('#markers .mk')) mk.classList.toggle('active', mk.dataset.id === lit);
    } else if (tries) setTimeout(() => light(tries - 1), 150);
  };
  light(40);
}

picture.planOf = (id) => { const { ix, where } = tree(); return planOffered(ix, where.get(id), premiseScope()); };
picture.toPlan = (id) => {
  const floor = picture.planOf(id);
  if (!floor) return;
  A.closeCard?.();
  linger($('world-map'));
  toFloor(floor, id);
};
