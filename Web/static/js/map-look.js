
import { A, $, esc, canAdminWrite, FALLBACK_HUE } from './config.js';
import { mapEditorOpen } from './map-editor.js';

const WHY = 'Off here: it needs an admin, on an Atlas that takes changes.';
const SAY = $('med-look-say')?.textContent || '';
const HEX = /^#[0-9a-f]{6}$/i;

const el = {
  zone: $('med-look-zone'), hue: $('med-look-hue'), net: $('med-look-net'), name: $('med-look-name'),
  node: $('med-look-node'), shape: $('med-look-shape'), nodeHue: $('med-look-node-hue'),
  clear: $('med-look-node-clear'), say: $('med-look-say'),
};
const may = () => canAdminWrite() && Boolean(A.editorReady?.());
const zones = () => (Array.isArray(A.DATA?.zones) ? A.DATA.zones : []);
const nodes = () => (Array.isArray(A.DATA?.nodes) ? A.DATA.nodes : []);
const hex = (v, or) => (HEX.test(String(v || '')) ? String(v) : HEX.test(String(or || '')) ? String(or) : FALLBACK_HUE);

function fill(select, rows, had) {
  select.innerHTML = rows.map((r) => `<option value="${esc(r.id)}">${esc(r.name || r.id)}</option>`).join('');
  if (rows.some((r) => r.id === had)) select.value = had;
}

export function drawLook() {
  if (!el.zone || !el.node) return;
  const can = may();
  fill(el.zone, zones(), el.zone.value);
  fill(el.node, [...nodes()].sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id))), el.node.value);
  const z = zones().find((x) => x.id === el.zone.value);
  const n = nodes().find((x) => x.id === el.node.value);
  const nz = n && zones().find((x) => x.id === n.zone);

  el.hue.value = hex(z?.hue);
  el.net.value = hex(z?.net_hue, z?.hue);
  el.name.checked = Boolean(z) && !z.hide_label;
  for (const box of el.shape.querySelectorAll('input[type="radio"]')) {
    box.checked = Boolean(n) && box.value === (n.shape || '');
    box.disabled = !can || !n;
  }
  el.nodeHue.value = hex(n?.hue, nz?.hue);
  el.clear.disabled = !can || !n || !n.hue;
  el.clear.title = n && !n.hue ? 'It already takes its network\'s colour' : '';
  for (const c of [el.hue, el.net, el.name]) c.disabled = !can || !z;
  el.nodeHue.disabled = !can || !n;
  el.zone.disabled = !zones().length;
  el.node.disabled = !nodes().length;
  el.say.textContent = !can ? WHY
    : document.body.classList.contains('on-style')
      ? `${SAY} On this map style a network's name is drawn where the style puts it.`
      : SAY;
}

async function save(section, id, body, said) {
  if (!may() || !id) return;
  try {
    const { Editor } = await import('./editor/index.js');
    await Editor.load();
    await Editor.apply([{ op: 'upsert', section, id, body }], `${said} (MAP EDITOR)`);
    A.showToast?.(said.replace(/^./, (c) => c.toUpperCase()) + '.');
  } catch (err) {
    el.say.textContent = `Not saved: ${err.message || err}`;
    return;
  }
  drawLook();
}
const zoneName = () => el.zone.selectedOptions[0]?.textContent || el.zone.value;
const nodeName = () => el.node.selectedOptions[0]?.textContent || el.node.value;

el.zone?.addEventListener('change', drawLook);
el.node?.addEventListener('change', drawLook);
el.hue?.addEventListener('change', () => {
  const z = zones().find((x) => x.id === el.zone.value);
  const followed = z?.net_hue && String(z.net_hue).toLowerCase() === String(z.hue || '').toLowerCase();
  save('zones', el.zone.value, { hue: el.hue.value, ...(followed ? { net_hue: null } : {}) }, `${zoneName()} has a new colour`);
});
el.net?.addEventListener('change', () => {
  const z = zones().find((x) => x.id === el.zone.value);
  const same = z && el.net.value.toLowerCase() === String(z.hue || '').toLowerCase();
  save('zones', el.zone.value, { net_hue: same ? null : el.net.value },
    same ? `${zoneName()}'s routes take its colour` : `${zoneName()}'s routes have a new colour`);
});
el.name?.addEventListener('change', () => save('zones', el.zone.value, { hide_label: el.name.checked ? null : true },
  el.name.checked ? `${zoneName()}'s name is drawn` : `${zoneName()}'s name is not drawn`));
el.shape?.addEventListener('change', () => {
  const shape = el.shape.querySelector('input[type="radio"]:checked')?.value ?? '';
  save('nodes', el.node.value, { shape: shape || null },
    shape ? `${nodeName()}'s marker is a ${shape}` : `${nodeName()} has its own marker back`);
});
el.nodeHue?.addEventListener('change', () => save('nodes', el.node.value, { hue: el.nodeHue.value }, `${nodeName()} has its own colour`));
el.clear?.addEventListener('click', () => {
  if (el.clear.disabled) return;
  save('nodes', el.node.value, { hue: null }, `${nodeName()} takes its network's colour`);
});

addEventListener('atlas:map-editor-state', (e) => { if (e.detail?.open) drawLook(); });
addEventListener('atlas:data', () => { if (mapEditorOpen()) drawLook(); });
