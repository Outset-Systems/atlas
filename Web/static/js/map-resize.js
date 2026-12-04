
import { A, $, esc, canAdminWrite } from './config.js';
import { clampRect, dragRect, rectOnScreen } from './region-model.js';
import { frameRegions } from './regions.js';

const MIN = 2;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const box = $('med-resize');
const sayEl = $('med-resize-say');
const SAY = sayEl?.textContent || '';

let layer = null;
let raf = 0;
let drawn = '';
let drag = null;
let pending = new Map();

const on = () => Boolean(box?.checked);
const tilted = () => document.body.classList.contains('tilted');
const overWorld = () => document.body.classList.contains('world-open');
const mayWrite = () => canAdminWrite() && Boolean(A.editorReady?.());

function reason() {
  if (!mayWrite()) return 'Off here: it needs an admin, on an Atlas that takes changes.';
  if (A.onOtherStyle?.()) return 'Off on this map style: its zoom maps are written in the style\'s own file.';
  if (tilted()) return 'Lay the map flat first.';
  if (overWorld()) return 'Off over the world map: open the plan of a floor, or a map that stands on a picture, first.';
  return '';
}

function paintDoor() {
  if (!box || !sayEl) return;
  const why = reason();
  box.disabled = Boolean(why);
  if (why && box.checked) { box.checked = false; stop(); }
  sayEl.textContent = why || SAY;
}


function build(list) {
  layer.innerHTML = list.map((r) =>
    `<div class="mrz-box${r.auto ? ' mrz-auto' : ''}" data-key="${esc(r.key)}" tabindex="-1">` +
      `<span class="mrz-name">${esc(r.name || r.id)}</span>` +
      HANDLES.map((c) => `<span class="mrz-h mrz-${c}" data-c="${c}"></span>`).join('') +
    '</div>').join('');
  drawn = sign(list);
}
const sign = (list) => list.map((r) => r.key + (r.auto ? '~' : '')).join('|');

function layout() {
  if (!layer || !(A.cam && A.MAPW && A.MAPH)) return;
  const { list } = frameRegions();
  if (sign(list) !== drawn && !drag) build(list);
  for (const r of list) {
    const el = layer.querySelector(`.mrz-box[data-key="${CSS.escape(r.key)}"]`);
    if (!el) continue;
    const s = rectOnScreen(pending.get(r.key) || r, A.cam, A.MAPW, A.MAPH);
    Object.assign(el.style, { left: `${s.left}px`, top: `${s.top}px`, width: `${s.width}px`, height: `${s.height}px` });
  }
}

function tick() {
  if (!on()) return;
  if (tilted() || overWorld()) { paintDoor(); return; }
  layout();
  raf = requestAnimationFrame(tick);
}

function dragged(e) {
  const k = A.cam.k;
  const dx = ((e.clientX - drag.start.x) / (A.MAPW * k)) * 100;
  const dy = ((e.clientY - drag.start.y) / (A.MAPH * k)) * 100;
  return dragRect(drag.rect, drag.handle, dx, dy, MIN);
}

function onDown(e) {
  const el = e.target.closest?.('.mrz-box');
  if (!el || e.button !== 0 || drag) return;
  const r = frameRegions().list.find((x) => x.key === el.dataset.key);
  if (!r) return;
  e.preventDefault();
  e.stopPropagation();
  drag = { key: r.key, section: r.section, id: r.id, name: r.name || r.id, auto: Boolean(r.auto), handle: e.target.dataset?.c || '', el,
    pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, rect: { x: r.x, y: r.y, w: r.w, h: r.h } };
  el.classList.add('dragging');
  hold(true);
  try { el.setPointerCapture(e.pointerId); } catch {   }
}

function onMove(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  pending.set(drag.key, dragged(e));
  layout();
}

const hold = (yes) => document.body.classList.toggle('mrz-dragging', yes);

function cancel() {
  if (!drag) return;
  hold(false);
  pending.delete(drag.key);
  drag.el.classList.remove('dragging');
  try { drag.el.releasePointerCapture(drag.pointer); } catch {   }
  drag = null;
  layout();
}

async function onUp(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const { key, section, id, name, el, auto, rect: was } = drag;
  const rect = clampRect(dragged(e));
  drag = null;
  hold(false);
  el.classList.remove('dragging');
  if (!rect || (rect.x === was.x && rect.y === was.y && rect.w === was.w && rect.h === was.h)) {
    pending.delete(key);
    layout();
    return;
  }
  pending.set(key, rect);
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    const ops = [{ op: 'upsert', section, id, body: rect }];
    if (auto) {
      for (const other of frameRegions().list) {
        const stood = other.auto && other.key !== key ? clampRect(other) : null;
        if (stood) ops.push({ op: 'upsert', section: other.section, id: other.id, body: stood });
      }
    }
    await Editor.apply(ops,
      `${name}: its box moved or resized on the ${section === 'premises' ? 'plan' : 'map'} (MAP EDITOR)`);
    A.showToast?.(`${name} is saved.`);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
  } finally {
    pending.delete(key);
    layout();
  }
}


function start() {
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'mrz-layer';
    document.body.append(layer);
    layer.addEventListener('pointerdown', onDown);
    layer.addEventListener('pointermove', onMove);
    layer.addEventListener('pointerup', onUp);
    layer.addEventListener('pointercancel', cancel);
  }
  drawn = '';
  layer.innerHTML = '';
  layer.classList.add('on');
  cancelAnimationFrame(raf);
  layout();
  raf = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(raf);
  drag = null;
  hold(false);
  pending = new Map();
  layer?.classList.remove('on');
  if (box) box.checked = false;
}

box?.addEventListener('change', () => {
  paintDoor();
  if (on()) start(); else stop();
});
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !drag) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  cancel();
}, true);
addEventListener('atlas:map-editor-state', (e) => { if (e.detail?.open) paintDoor(); else stop(); });
addEventListener('atlas:view', (e) => { if (e.detail?.view !== 'map') stop(); });
addEventListener('atlas:world', paintDoor);
addEventListener('atlas:premise', paintDoor);
paintDoor();
