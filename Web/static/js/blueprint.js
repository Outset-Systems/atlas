
import { A } from './config.js';
import { floorOf, lineage, premiseIndex, standsAt } from './premises-model.js';
import { openPremise, premiseScope } from './premises.js';
import { regionBusy } from './regions.js';
import { usePlans } from './world.js';

let read = { data: null, ix: null, where: null };
function tree() {
  if (read.data !== A.DATA || !read.ix) { const ix = premiseIndex(A.DATA); read = { data: A.DATA, ix, where: standsAt(A.DATA, ix) }; }
  return read;
}
export const hostFloor = (id) => { const { ix, where } = tree(); return floorOf(ix, where.get(id)); };
export const siteFloor = (id) => floorOf(tree().ix, id, { first: true });
export const onPlan = (id) => lineage(tree().ix, premiseScope()).includes(id);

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

usePlans((id) => {
  const floor = hostFloor(id);
  if (!floor || onPlan(floor)) return false;
  toFloor(floor, id);
  return true;
});
