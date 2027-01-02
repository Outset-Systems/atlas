
import { A, $, editor, esc, mayEditMap } from './config.js';
import { worldSites } from './worldmap-model.js';
import { boxFromCorners, footprintFields, footprintOf, footprintRing } from './worldmap-site.js';
import { heardOf } from './unheard.js';
import { looseToSite } from './location-set-model.js';
import { tree } from './worldmap-core.js';

export function emptySiteNote(sites, here) {
  const s = here ? sites.find((x) => x.id === here && !x.implied && !x.count) : null;
  if (!s) return '';
  const { count } = looseToSite(A.DATA, s.id);
  if (!count) return '';
  const them = count === 1 ? '1 host on this map stands' : `${count} hosts on this map stand`;
  const act = mayEditMap()
    ? ` <button type="button" class="wm-fan-open wm-put" data-put-site="${esc(s.id)}">Put ${count === 1 ? 'it' : 'them'} at ${esc(s.name)} ›</button>`
    : ' Someone who may edit the map can put them at a site.';
  return `<p class="wm-note wm-note-empty">${esc(s.name)} holds no hosts: ${them} in no premise, ` +
    `and with more than one site Atlas does not guess which holds them.${act}</p>`;
}
export async function putAtSite(btn, paint) {
  const id = btn.dataset.putSite;
  const site = (A.DATA?.premises || []).find((p) => p && p.id === id);
  if (!site || !looseToSite(A.DATA, id).ops.length) return;
  btn.disabled = true;
  try {
    const Editor = await editor();
    await Editor.load();
    const fresh = looseToSite(Editor.data, id);
    if (!fresh.ops.length) { paint(); return; }
    await Editor.apply(fresh.ops, `${fresh.count} ${fresh.count === 1 ? 'host' : 'hosts'} in no premise put at ${site.name || id} (3D map)`);
    A.showToast?.(`${fresh.count} ${fresh.count === 1 ? 'host stands' : 'hosts stand'} at ${site.name || id} now.`);
  } catch (err) {
    A.showToast?.(`Not saved: ${err.message || err}`);
    btn.disabled = false;
  }
}

export function siteTools({ layer, now, ringAgain }) {
  const foot = { pick: $('med-foot-pick'), draw: $('med-foot-draw'), turn: $('med-foot-turn'), deg: $('med-foot-deg'),
    wide: $('med-foot-w'), deep: $('med-foot-d'),
    save: $('med-foot-save'), clear: $('med-foot-clear'), say: $('med-foot-say') };
  let footBox = null, footOff = null, footFor = '', footDrag = null;
  const FOOT_SAY = 'Pick a building and draw its box on the street map. Then drag the box to move it, set its width and depth, and turn it to lie along the real one. A box whose middle is on a building the street map knows lights that building in its place.';
  const FOOT_MIN = 1, FOOT_MAX = 2000;
  const showFoot = () => now().ground?.draft(footBox ? footprintRing(footBox) : null);
  const footSec = foot.pick?.closest('.sp-sec');
  const footKind = $('med-box-kind');
  const footTools = $('med-foot-tools');
  const footOut = () => document.body.classList.contains('editor-open') && Boolean(footSec) &&
    !footSec.classList.contains('closed') && footKind?.value === 'building';
  footSec?.querySelector('.sp-sub')?.addEventListener('click', () => setTimeout(paintFoot, 0));
  addEventListener('atlas:box-kind', () => paintFoot());
  function footBuildings() {
    const { atSite } = now();
    const { ix } = tree();
    return atSite ? (ix.children.get(atSite) || []).filter((p) => p.level === 'building') : [];
  }
  function paintFoot() {
    const { ground, atSite } = now();
    if (!foot.pick) return;
    const may = mayEditMap();
    const list = !layer.hidden && ground ? footBuildings() : [];
    const ready = may && list.length > 0;
    if (footTools) footTools.hidden = !ready;
    if (footFor !== atSite) { footFor = atSite; footBox = null; footOff?.(); footOff = null; ground?.draft(null); }
    const had = foot.pick.value;
    foot.pick.innerHTML = list.map((b) => `<option value="${esc(b.id)}">${esc(b.name || b.id)}</option>`).join('');
    if (list.some((b) => b.id === had)) foot.pick.value = had;
    const chosen = list.find((b) => b.id === foot.pick.value);
    if (!footBox && chosen && footprintOf(chosen)) footBox = footprintOf(chosen);
    foot.pick.disabled = !ready;
    foot.draw.disabled = !ready;
    foot.turn.disabled = !ready || !footBox;
    foot.save.disabled = !ready || !footBox;
    foot.clear.disabled = !ready || !chosen || !footprintOf(chosen);
    foot.turn.value = String(Math.round(footBox?.turn || 0));
    foot.deg.textContent = `${foot.turn.value}°`;
    for (const [el, v] of [[foot.wide, footBox?.w], [foot.deep, footBox?.d]]) {
      if (!el) continue;
      el.disabled = !ready || !footBox;
      if (document.activeElement !== el) el.value = footBox ? String(Math.round(v * 10) / 10) : '';
    }
    const editing = ready && footOut();
    if (!footOff) ground?.draft(editing && footBox ? footprintRing(footBox) : null);
    if (ground && !footDrag) {
      const held = () => footBox && !footOff && footOut();
      footDrag = ground.dragBox(() => (held() ? footprintRing(footBox) : null), (dLon, dLat) => {
        footBox = { ...footBox, lon: footBox.lon + dLon, lat: footBox.lat + dLat };
        showFoot();
      });
    }
    foot.say.textContent = !may ? 'Off here: it needs an admin, on an Atlas that takes changes.'
      : layer.hidden || !ground ? 'Building boxes are drawn on the world map\'s street view, which is not up now.'
        : !atSite ? 'On the world map, press a site to go down to it. Then pick one of its buildings here and draw its box.'
          : !list.length ? 'This site has no building yet. Add one under Premises.'
            : FOOT_SAY;
  }
  foot.pick?.addEventListener('change', () => { footBox = null; now().ground?.draft(null); paintFoot(); });
  foot.draw?.addEventListener('click', () => {
    const { ground } = now();
    if (!ground || foot.draw.disabled) return;
    footOff?.();
    foot.say.textContent = 'Drag from one corner of the building to the opposite one.';
    footOff = ground.drawBox((a, b) => {
      footOff = null;
      footBox = a && b ? boxFromCorners(a, b) : footBox;
      paintFoot();
      foot.turn.focus({ preventScroll: true });
    });
  });
  foot.turn?.addEventListener('input', () => {
    if (!footBox) return;
    footBox = { ...footBox, turn: Number(foot.turn.value) || 0 };
    foot.deg.textContent = `${foot.turn.value}°`;
    showFoot();
  });
  for (const [el, key] of [[foot.wide, 'w'], [foot.deep, 'd']]) {
    el?.addEventListener('input', () => {
      const v = Number(el.value);
      if (!footBox || !Number.isFinite(v) || v < FOOT_MIN || v > FOOT_MAX) return;
      footBox = { ...footBox, [key]: v };
      showFoot();
    });
    el?.addEventListener('change', paintFoot);
  }
  async function saveFoot(body, said) {
    const id = foot.pick.value;
    if (!id) return;
    foot.save.disabled = true; foot.clear.disabled = true;
    try {
      const Editor = await editor();
      await Editor.load();
      await Editor.apply([{ op: 'upsert', section: 'premises', id, body }], `${said} (MAP EDITOR)`);
      footBox = null;
      now().ground?.draft(null);
      A.showToast?.(said.replace(/^./, (c) => c.toUpperCase()) + '.');
    } catch (err) {
      foot.say.textContent = `Not saved: ${err.message || err}`;
    } finally {
      paintFoot();
    }
  }
  foot.save?.addEventListener('click', () => { if (footBox) saveFoot(footprintFields(footBox), 'the building\'s box is saved'); });
  foot.clear?.addEventListener('click', () => saveFoot(
    { foot_lat: null, foot_lon: null, foot_w: null, foot_d: null, foot_turn: null }, 'the building\'s box is removed'));
  addEventListener('atlas:map-editor-state', paintFoot);

  const pick = { row: $('med-pick'), go: $('med-pick-go'), say: $('med-pick-say') };
  let pickOff = null;
  const PICK_SAY = 'Pick the building, then press your building on the street map: the site stands on it, and that building is lit in its place, at its own size. Escape calls it off.';
  function pickSite() {
    const { atSite } = now();
    const { ix, where } = tree();
    const sites = ix.size ? worldSites(ix, where, A.DATA?.nodes, heardOf) : [];
    return sites.find((s) => s.id === atSite) || (sites.length === 1 ? sites[0] : null);
  }
  function paintPick() {
    const { ground } = now();
    if (!pick.row || !pick.go || !pick.say) return;
    const show = mayEditMap() && Boolean(ground) && !layer.hidden && document.body.dataset.worldTiles === '1';
    pick.row.hidden = !show;
    pick.say.hidden = !show;
    if (!show) { pickOff?.(); pickOff = null; return; }
    if (pickOff || pick.say.dataset.busy) return;
    const s = pickSite();
    pick.go.disabled = !s;
    pick.say.textContent = s ? PICK_SAY : 'On the world map, press a site to go down to it, then pick its building here.';
  }
  pick.go?.addEventListener('click', () => {
    const { ground } = now();
    const s = pickSite();
    if (!ground || !s || pick.go.disabled) return;
    pickOff?.();
    pick.go.disabled = true;
    pick.say.textContent = `Press ${s.name}'s building on the street map. Escape calls it off.`;
    pickOff = ground.pickBuilding([s.lon, s.lat], async (pt) => {
      pickOff = null;
      if (!pt) { paintPick(); return; }
      const body = { lat: Math.round(pt[1] * 1e6) / 1e6, lon: Math.round(pt[0] * 1e6) / 1e6 };
      pick.say.dataset.busy = '1';
      pick.say.textContent = 'Standing the site on it…';
      try {
        const Editor = await editor();
        await Editor.load();
        await Editor.apply([{ op: 'upsert', section: 'premises', id: s.id, body }], `${s.name} stood on its building (MAP EDITOR)`);
        A.showToast?.(`${s.name} stands on its building now.`);
        delete pick.say.dataset.busy;
        if (ground) ringAgain(s.id);
        paintPick();
      } catch (err) {
        delete pick.say.dataset.busy;
        pick.say.textContent = `Not saved: ${err.message || err}`;
        pick.go.disabled = false;
      }
    }, () => { pick.say.textContent = 'That is bare ground. Press a building, or Escape to call it off.'; });
  });
  addEventListener('atlas:map-editor-state', paintPick);
  function dropPick() {
    pickOff();
    pickOff = null;
    paintPick();
  }
  return { paintFoot, paintPick, picking: () => Boolean(pickOff), dropPick };
}
