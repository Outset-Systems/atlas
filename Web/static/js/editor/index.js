
import { A } from '../config.js';
import Editor from './store.js';
import { buildDesk, closeDesk, deskOpen, editPlace, newPlace, openDesk, removePlace } from './panel.js';
import { refreshSurveyBadge } from './survey.js';
import { OPEN_EDITOR, openWizard } from './wizard.js';
import { buildWizard, close as closeWizard } from './wizard-panel.js';
import { openMapEditorAt } from '../map-editor.js';

const SCENE_EDITORS = [
  { at: '#reliquary .rel-tools', section: 'rack', title: 'Show or hide the editing tools', tools: 'reliquary', records: 'rel-records' },
  { at: '#tribute .trb-head', section: 'vms', title: 'Add or remove guests' },
  { at: '#ledger .ldg-head', section: 'prefixes', title: 'Edit networks, prefixes and addressing' },
  { at: '#path .ldg-head', section: 'routes', title: 'Open WIRING, where the cables are drawn', view: 'topology' },
  { at: '#calendar .ldg-head', section: 'rites', title: 'Add or remove scheduled jobs' },
  { at: '#stones .ldg-head', section: 'stones', title: 'Add a honeypot or a canary token' },
  { at: '#chronicle .chron-head', section: 'chronicle', title: 'Add or remove charts' },
  { at: '#abyss .abyss-head', section: 'abyss', title: 'Add or remove reports' },
];

const editable = () => document.body.dataset.editable === '1';

function addHeaderButtons() {
  for (const { at, section, title, tools, records, view } of SCENE_EDITORS) {
    const host = document.querySelector(at);
    if (!host) continue;
    const btn = document.createElement('button');
    btn.className = 'scene-edit';
    btn.textContent = '✎';
    btn.title = title;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (view) { A.closeAllScenes?.(); A.setView?.(view, { remember: true }); return; }
      if (!tools) { openDesk(section); return; }
      const scene = document.getElementById(tools);
      const on = !scene.classList.contains('tools-on');
      scene.classList.toggle('tools-on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('on', on);
      dispatchEvent(new CustomEvent('atlas:scene-tools', { detail: { scene: tools, on } }));
    });
    if (tools) btn.setAttribute('aria-pressed', 'false');
    const door = records && document.getElementById(records);
    if (door) {
      door.hidden = false;
      door.addEventListener('click', (e) => { e.stopPropagation(); openDesk(section); });
    }
    host.insertBefore(btn, host.querySelector('.ldg-close, .rel-close, .trb-close'));
  }
}

function addSettingsEntry() {
  const doors = document.getElementById('med-doors');
  if (!doors) return;
  const block = document.createElement('div');
  block.className = 'med-door sp-editor';
  block.innerHTML =
    '<div class="sp-sub">RECORDS <span class="sp-sub-plain">· everything else on the map</span></div>' +
    '<div class="sp-hint">Under RECORDS in the ATLAS menu, or press E. Every change is recorded and can be undone there.</div>';
  doors.append(block);
  addSetupEntry();
}

function addSetupEntry() {
  const sec = document.getElementById('med-setup');
  const acts = document.getElementById('med-setup-acts');
  if (!sec || !acts) return;
  const first = document.createElement('button');
  first.className = 'sp-btn sp-btn-go';
  first.type = 'button';
  first.textContent = 'Open guided setup';
  first.title = 'Six steps: start, your lab, connect, review, alerts, finish. It opens where you left it';
  first.addEventListener('click', (e) => { e.stopPropagation(); openWizard(); });
  acts.append(first);
  sec.hidden = false;
}

function addMenuEntry() {
  const item = document.getElementById('view-records');
  if (!item) return;
  item.hidden = false;
  addEventListener('atlas:records', () => openDesk());
}

function offerFirstSurvey() {
  if (document.body.dataset.seeded === '1') return;
  const demo = document.body.dataset.demo === '1';
  const invite = document.createElement('div');
  invite.id = 'first-survey';
  if (demo) invite.classList.add('fs-demo');
  invite.innerHTML = demo
    ? '<span class="fs-head">YOU ARE LOOKING AT THE DEMO LAB</span>' +
      '<span class="fs-sub">to chart your own, set ATLAS_FALLBACK=empty in .env and run up -d</span>'
    : '<span class="fs-head">THIS ATLAS IS UNCHARTED</span>' +
      '<span class="fs-sub">start guided setup on</span>' +
      '<span class="fs-choices"><button type="button" class="dsk-btn" data-ground="world">The world</button>' +
      '<button type="button" class="dsk-btn" data-ground="picture">A picture</button></span>';
  if (!demo) {
    invite.classList.add('fs-first');
    invite.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-ground]');
      if (pick) openWizard({ ground: pick.dataset.ground });
    });
  }
  document.body.append(invite);
  offerStartingMaps(invite);
}

async function offerStartingMaps(invite) {
  let list;
  try { list = await Editor.starters(); } catch { return; }
  if (!list.empty || !(list.starters || []).some((s) => s.readable)) return;
  const more = document.createElement('span');
  more.className = 'fs-begin';
  more.innerHTML = '<span class="fs-sub">or begin from</span>' +
    '<button type="button" class="dsk-btn" data-begin="1">A map already drawn</button>';
  more.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); openWizard(); });
  invite.append(more);
}

function wireKeys() {
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (e.key === 'Escape') {
      if (deskOpen()) { e.stopPropagation(); closeDesk(); }
      closeWizard();
      return;
    }
    if (typing) return;
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      deskOpen() ? closeDesk() : openDesk();
    }
  }, true);
}

function openEditorAfterSetup() {
  let at = '';
  try {
    at = sessionStorage.getItem(OPEN_EDITOR) || '';
    sessionStorage.removeItem(OPEN_EDITOR);
  } catch { return; }
  if (!at) return;
  let tries = 0;
  const open = () => {
    tries += 1;
    if (document.body.classList.contains('pre') || A.VIEW !== 'map') {
      if (tries < 40) setTimeout(open, 250);
      return;
    }
    openMapEditorAt(at);
  };
  open();
}

function init() {
  buildDesk();
  buildWizard();
  if (!editable()) return;
  addHeaderButtons();
  addSettingsEntry();
  addMenuEntry();
  offerFirstSurvey();
  wireKeys();
  openEditorAfterSetup();
  refreshSurveyBadge();
  addEventListener('atlas:survey-refresh', () => refreshSurveyBadge());
}

if (document.readyState === 'loading') {
  addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

A.editorReady = () => editable();
A.editPlace = (id) => (editable() ? editPlace(id) : undefined);
A.newPlace = () => (editable() ? newPlace() : undefined);
A.removePlace = (id) => (editable() ? removePlace(id) : undefined);
export { Editor };
