
import { A, $ } from './config.js';

const openers = new Map();

export function focusDialog(root, build) {
  if (!openers.has(root)) openers.set(root, document.activeElement);
  root.inert = false;
  build?.();
  if (root !== [...openers.keys()].at(-1) || root.contains(document.activeElement)) return;
  const panel = root.querySelector('[role="dialog"]');
  panel.tabIndex = -1;
  panel.focus({ preventScroll: true });
}

export function restoreFocus(root) {
  if (!openers.has(root)) return;
  const opener = openers.get(root);
  openers.delete(root);
  if (root.contains(document.activeElement) || document.activeElement === document.body) {
    opener?.focus({ preventScroll: true });
  }
  root.inert = true;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
  const root = [...openers.keys()].at(-1);
  if (!root || root.id === 'settings' || document.querySelector('dialog[open]')) return;
  const stops = [...root.querySelectorAll('a[href], button, input, select, textarea, summary, iframe, [tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
      el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
  const first = stops[0], last = stops.at(-1);
  if (stops.includes(document.activeElement) && document.activeElement !== (e.shiftKey ? first : last)) return;
  e.preventDefault();
  ((e.shiftKey ? last : first) || root.querySelector('[role="dialog"]')).focus();
});

export function makeScene({ id, closeId, build, onClose }) {
  let root = null;
  function open() {
    if (!root) return;
    root.classList.add('open');
    root.setAttribute('aria-hidden', 'false');
    focusDialog(root, build);
    A.closeCard?.();
  }
  function close() {
    if (!root?.classList.contains('open')) return;
    onClose?.();
    restoreFocus(root);
    root.classList.remove('open');
    root.setAttribute('aria-hidden', 'true');
    A.setSceneActive?.('atlas');
  }
  function mount() {
    root = $(id);
    if (!root) return null;
    $(closeId)?.addEventListener('click', () => { close(); A.recenter?.(true); });
    root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
    return root;
  }
  return { open, close, mount };
}
