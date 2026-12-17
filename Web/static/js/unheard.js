
import { stateOf } from './config.js';
import { unheardWords } from './signals-model.js';
import { t } from './nodes-text.js';

let now = {};

export const setUnheard = (map) => { now = map; };
export const isUnheard = (id) => Object.hasOwn(now, id);

export const heardOf = (id) => stateOf(id) || (isUnheard(id) ? 'unheard' : null);

export function unheardTitle(id) {
  if (!isUnheard(id)) return '';
  const { by } = now[id];
  return unheardWords(now[id], by && (t(`nodes_by_${by}`) || by));
}
