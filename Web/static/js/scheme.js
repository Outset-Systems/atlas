
import { isToggleKey, otherScheme, parsePick, readStored, resolveScheme, writeStored } from './scheme-model.js';

const root = document.documentElement;
let store = null;
try { store = localStorage; } catch {   }

let scheme = resolveScheme(readStored(store));

function paint() {
  root.dataset.scheme = scheme;
  for (const r of document.querySelectorAll('input[name="sp-scheme"]')) r.checked = r.value === scheme;
}

export function setPick(pick) {
  if (!parsePick(pick)) return;
  scheme = parsePick(pick);
  writeStored(store, scheme);
  paint();
}

paint();
addEventListener('keydown', (e) => {
  if (!isToggleKey(e)) return;
  e.preventDefault();
  setPick(otherScheme(scheme));
});
document.getElementById('settings-panel')?.addEventListener('change', (e) => {
  const r = e.target;
  if (r instanceof HTMLInputElement && r.name === 'sp-scheme' && r.checked) setPick(r.value);
});
