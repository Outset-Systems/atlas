
import { A, CFG, $, esc, mayEditPage } from './config.js';
import { standChoices, standOps } from './location-set-model.js';
import { premiseIndex, premiseOfPlan, under } from './premises-model.js';

const WHY = 'Off here: putting a place in a premise needs an admin, on an Atlas that takes changes.';
const fallback = () => CFG.THEME?.text?.rack_location || '';
const editor = () => import('./editor/index.js').then((m) => m.Editor);

const row = $('sp-stand');
const pick = $('sp-stand-pick');
const save = $('sp-stand-save');
const say = (text) => { const el = $('sp-stand-say'); if (el) el.textContent = text || ''; };

let placeId = '';
let choice = null;
let plan = '';

function hide() {
  placeId = ''; choice = null;
  if (row) row.hidden = true;
}

function draw() {
  if (!row || !placeId || !A.editMode) return hide();
  const node = (A.DATA?.nodes || []).find((n) => n && n.id === placeId);
  choice = node ? standChoices(A.DATA, fallback(), placeId) : null;
  if (!node || !choice) return hide();
  const name = node.name || node.id;
  const now = choice.options.find((o) => o.id === choice.current);
  const t = choice.target;
  const through = t.via === 'host' && t.kind === 'rack'
    ? ` It runs on ${t.host}, which is in ${t.name}, so the whole rack goes where it is put.`
    : t.via === 'host' ? ` It runs on ${t.host || t.name}, so that is what is put somewhere.`
    : t.kind === 'rack' ? ` It is in ${t.name}, so the whole rack goes where it is put.` : '';
  const what = $('sp-stand-what');
  if (!choice.options.length) {
    what.innerHTML = `<b>${esc(name)}</b> is moved. This map has no premises yet: add them under PREMISES (Premises…, below).`;
    $('sp-stand-pick-row').hidden = true;
    row.hidden = false;
    return;
  }
  what.innerHTML = `<b>${esc(name)}</b> stands in ${now ? esc(now.path) : 'no premise'}.${esc(through)}`;
  $('sp-stand-pick-row').hidden = false;
  const keep = pick.value;
  pick.innerHTML = (now ? '' : '<option value="">Pick a premise…</option>')
    + choice.options.map((o) => `<option value="${esc(o.id)}">${esc(o.path)}</option>`).join('');
  pick.value = choice.options.some((o) => o.id === keep) ? keep : choice.current;
  paint();
  row.hidden = false;
}

function suggest() {
  if (!plan || !choice || !choice.options.length || row.hidden || !mayEditPage()) return;
  const ix = premiseIndex(A.DATA);
  const owner = premiseOfPlan(ix, plan);
  if (!owner || !choice.options.some((o) => o.id === owner)) return;
  if (choice.current && (choice.current === owner || under(ix, choice.current, owner))) return;
  pick.value = owner;
  paint();
  say(`Dropped on the plan of ${choice.options.find((o) => o.id === owner).path}: picked for it. Put it there to save.`);
}

function paint() {
  const ok = mayEditPage();
  pick.disabled = !ok;
  save.disabled = !ok || !choice || !pick.value || pick.value === choice.current;
  save.title = ok ? '' : WHY;
  if (!ok) say(WHY);
}

addEventListener('atlas:moves', (e) => {
  const moved = e.detail;
  if (!moved || moved.kind !== 'places' || !moved.id) return;
  if (moved.id !== placeId) { placeId = moved.id; if (pick) pick.value = ''; say(''); }
  plan = moved.plan || '';
  draw();
  suggest();
});
addEventListener('atlas:data', () => { if (placeId) draw(); });
$('sp-editmode')?.addEventListener('change', (e) => { if (!e.target.checked) hide(); });
pick?.addEventListener('change', () => { say(''); paint(); });

save?.addEventListener('click', async () => {
  const id = placeId;
  const premiseId = pick.value;
  if (!id || !premiseId) return;
  save.disabled = true;
  try {
    const Editor = await editor();
    await Editor.load();
    const fresh = standChoices(Editor.data, fallback(), id);
    const ops = standOps(Editor.data, fresh, premiseId);
    if (!ops.length) { say('It already stands there.'); return; }
    const path = fresh.options.find((o) => o.id === premiseId)?.path || premiseId;
    const name = (Editor.data.nodes || []).find((n) => n && n.id === id)?.name || id;
    await Editor.apply(ops, `${name} put in ${path} (MAP EDITOR, PLACES)`);
    say(`Saved: ${name} stands in ${path}. Undo it under RECORDS.`);
  } catch (err) {
    say(`Not saved: ${err.message || err}`);
  } finally {
    paint();
  }
});
