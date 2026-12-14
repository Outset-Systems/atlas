
import { sendJSON } from './config.js';

const OPEN = new Set();
addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d?.classList?.contains('toff')) return;
  if (d.open) OPEN.add(d.dataset.off); else OPEN.delete(d.dataset.off);
}, true);
export const foldOpen = (scene) => OPEN.has(scene);

const ROUTE = {
  threats: 'api/v2/admin/threats',
};
const ASK_MS = 6000;

export function wireForget(root, done) {
  const btn = root?.querySelector('.toff-forget-btn');
  if (!btn || !ROUTE[btn.dataset.forget]) return;
  const said = btn.parentElement.querySelector('.toff-said');
  let armed = 0;
  btn.addEventListener('click', async () => {
    if (!armed) {
      btn.textContent = 'Press again to forget it all';
      armed = setTimeout(() => { armed = 0; btn.textContent = 'Forget everything'; }, ASK_MS);
      return;
    }
    clearTimeout(armed);
    armed = 0;
    const r = await sendJSON(ROUTE[btn.dataset.forget], { forget: 'everything' }, { method: 'DELETE', button: btn });
    btn.textContent = 'Forget everything';
    if (!r.ok) { if (said) said.textContent = r.body.error || `refused (${r.status})`; return; }
    if (said) said.textContent = 'Forgotten.';
    done?.(r.body.forgot || {});
  });
}
