
import { A, esc } from '../config.js';
import Editor from './store.js';
import { buildForm, makeEl as el } from './form.js';
import { mapFacts } from './wizard-model.js';
import { plural } from '../words-model.js';

const SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };
const BLANK = ':blank';
let last = '';

const slug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '').slice(0, 40) || 'site';

function nameForm(K) {
  const meta = Editor.data?.meta || {};
  const wrap = el('div', 'wiz-narrow wiz-begin-form');
  const form = buildForm('meta', meta, { only: ['title'] });
  form.el.classList.add('wiz-one');
  wrap.append(form.el);

  let ground = K.ground() || (meta.ground === 'picture' ? 'picture' : 'world');
  const picks = el('div', 'wiz-picks');
  picks.setAttribute('role', 'radiogroup');
  picks.setAttribute('aria-label', 'The map stands on');
  const GROUNDS = [
    ['world', 'The world', 'Each site stands at its address. Best for more than one site.'],
    ['picture', 'A picture', 'A floor plan or a drawing you upload.'],
  ];
  const blank = !Editor.entries('nodes').length && !Editor.entries('zones').length;
  const needsSite = () => blank && ground === 'world' && !Editor.entries('premises').length;
  const site = buildForm('premises', { name: 'Home', level: 'site' }, { only: ['name', 'address', 'lat', 'lon'] });
  const siteBox = el('div', 'wiz-site');
  siteBox.append(el('div', 'wiz-label', 'First site'), site.el, el('p', 'wiz-hint',
    'An address or a zip code. With no lookup service, type the two numbers: any online map shows ' +
    'the latitude and longitude of a place. Add more sites under PREMISES.'));
  const pictureNote = el('p', 'wiz-hint',
    'The map editor keeps the pictures: upload one of your own, or draw one from an address. ' +
    'Finish opens it there. Until then the map stands on the picture this Atlas came with.');
  const show = () => {
    for (const b of picks.children) {
      const on = b.dataset.ground === ground;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    siteBox.hidden = !needsSite();
    pictureNote.hidden = ground !== 'picture';
  };
  for (const [value, title, line] of GROUNDS) {
    const b = el('button', 'wiz-pick', `<span class="wiz-pick-t">${esc(title)}</span><span class="wiz-pick-l">${esc(line)}</span>`);
    b.type = 'button';
    b.dataset.ground = value;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { ground = value; show(); });
    picks.append(b);
  }
  wrap.append(el('div', 'wiz-label', 'The map stands on'), picks, siteBox, pictureNote);
  show();

  const next = async () => {
    try {
      const said = form.read();
      await Editor.upsert('meta', null, { ...said, ground });
      if (needsSite()) {
        const place = site.read();
        if (place.address || (place.lat != null && place.lon != null)) {
          const taken = new Set(Editor.entries('premises').map((p) => p.id));
          let id = slug(place.name);
          for (let n = 2; taken.has(id); n += 1) id = `${slug(place.name)}-${n}`;
          await Editor.insert('premises', { ...place, id, level: 'site' });
          const made = Editor.entries('premises').find((p) => p.id === id);
          if (made && (made.lat == null || made.lon == null)) {
            A.showToast?.('The site is saved without coordinates: it is listed, not drawn, until it has them.');
          }
        }
      }
      const title = said.title ?? Editor.data?.meta?.title ?? '';
      K.mem().done.name = `${title} · ${ground === 'world' ? 'the world' : 'a picture'}`;
      K.go('lab');
    } catch (err) { K.fail(err, wrap); }
  };
  return { wrap, next };
}


function card(s, pick) {
  const size = SIZES[s.size] ? `<span class="wiz-map-size">${SIZES[s.size]}</span>` : '';
  const facts = mapFacts(s).map(([k, v, counted]) =>
    `<span class="wiz-map-k">${esc(k)}</span><span${counted ? ' class="wiz-map-v"' : ''}>${esc(v)}</span>`).join('');
  const b = el('button', 'wiz-map',
    (s.thumb ? `<span class="wiz-map-thumb"><img alt="" loading="lazy" src="${esc(Editor.starterThumb(s.id))}">${size}</span>` : '') +
    `<span class="wiz-map-body">${s.thumb ? '' : size}<span class="wiz-map-name">${esc(s.name)}</span>` +
    (s.line ? `<span class="wiz-map-line">${esc(s.line)}</span>` : '') +
    `<span class="wiz-map-facts">${facts}</span></span>`);
  b.type = 'button';
  b.dataset.map = s.id;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => pick(s.id));
  b.querySelector('img')?.addEventListener('error', () => {
    const thumb = b.querySelector('.wiz-map-thumb');
    const tag = thumb?.querySelector('.wiz-map-size');
    if (tag) b.querySelector('.wiz-map-body').prepend(tag);
    thumb?.remove();
  });
  return b;
}

async function begin(K, s) {
  try {
    await Editor.startFrom(s.id);
  } catch (err) {
    K.fail(err);
    K.body().querySelector(':scope > .dsk-notice-bad')?.scrollIntoView({ block: 'nearest' });
    return false;
  }
  const mem = K.mem();
  mem.done.name = s.name;
  mem.step = 'lab';
  K.keep();
  A.showToast?.(`This Atlas now begins from ${s.name}.`);
  location.reload();
  return true;
}

function offer(K, maps, { form = null, later = null, tell = () => {} }) {
  const body = K.body();
  let choice = maps.some((s) => s.id === last) || (form && last === BLANK) ? last : '';
  if (form && K.ground()) choice = BLANK;

  const pick = (id) => { choice = id; last = id; show(); };
  const grid = el('div', 'wiz-maps');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Maps already drawn');
  grid.append(...maps.map((s) => card(s, pick)));
  body.append(grid);

  let blankCard = null;
  if (form) {
    blankCard = el('button', 'wiz-map wiz-map-blank',
      '<span class="wiz-map-mark" aria-hidden="true">+</span><span class="wiz-map-body">' +
      '<span class="wiz-map-name">A blank map</span><span class="wiz-map-line">Name it, choose the world ' +
      'or a picture, and chart your own hosts in the steps that follow.</span></span>');
    blankCard.type = 'button';
    blankCard.addEventListener('click', () => {
      pick(BLANK);
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      blankCard.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    });
    body.append(blankCard, form.wrap);
  }
  body.append(el('p', 'wiz-hint',
    'A map already drawn becomes this Atlas’s own in one recorded change, and RECORDS can undo it.'));

  const hint = el('span', 'wiz-bar-hint');
  const skip = K.button('Skip', '', () => K.go('lab'));
  const go = K.button('', 'go', async () => {
    const map = maps.find((s) => s.id === choice);
    if (map) {
      go.disabled = true;
      if (!(await begin(K, map))) go.disabled = false;
    } else if (form && choice === BLANK) await form.next();
  });
  K.bar(K.gap(), hint, ...(later ? [K.button('I will do this later', '', later)] : []), ...(form ? [skip] : []), go)
    .classList.add('wiz-bar-stay');

  function show() {
    const map = maps.find((s) => s.id === choice);
    const blank = Boolean(form) && choice === BLANK;
    for (const c of grid.children) c.setAttribute('aria-pressed', String(c.dataset.map === choice));
    blankCard?.setAttribute('aria-pressed', String(blank));
    if (form) form.wrap.hidden = !blank;
    skip.hidden = !blank;
    hint.hidden = blank;
    hint.textContent = map ? 'one recorded change' : form ? 'Pick a map, or a blank one' : 'Pick a map';
    go.textContent = map ? `Begin from ${map.name} ›` : blank ? 'Next: your lab ›' : form ? 'Next ›' : 'Begin ›';
    go.disabled = !map && !blank;
    tell(map ? `${map.name} picked` : blank ? 'a blank map' : `${plural(maps.length, 'map', 'maps')} to begin from`,
      map ? map.name : blank ? 'a blank map' : 'a map to begin from');
  }
  show();
  if (blankCard && choice === BLANK) blankCard.scrollIntoView({ block: 'start' });
}


export function stepStart(K) {
  const empty = !['nodes', 'zones', 'premises'].some((section) => Editor.entries(section).length);
  const maps = empty ? K.maps() : [];
  if (!maps.length) {
    K.frame('name', '', { heading: 'Name' });
    const form = nameForm(K);
    form.wrap.prepend(K.blurb('Give this Atlas a name and choose what the map stands on. Both can change later.'));
    K.body().append(form.wrap);
    K.bar(K.gap(), K.button('Skip', '', () => K.go('lab')), K.button('Next: your lab ›', 'go', form.next));
    return;
  }
  K.frame('name', '', { heading: 'Where do you want to begin?' });
  K.body().append(K.blurb('This Atlas has no map yet. Begin from one that is already drawn, or from a ' +
    'blank one. Everything can be changed afterwards.'));
  offer(K, maps, { form: nameForm(K), tell: K.tell });
}

export function stepBundled(K) {
  const body = K.bare('Where do you want to begin?');
  body.append(K.blurb('This Atlas has no map of its own yet: it is showing the one it came with. Begin from a ' +
    'map that is already drawn and it becomes this Atlas’s own, one recorded change that ' +
    'RECORDS can undo. For a blank map instead, set ATLAS_FALLBACK=empty and start again.'));
  const maps = K.maps();
  if (!maps.length) {
    body.append(el('p', 'wiz-hint', 'This Atlas was given no starting maps.'));
    K.bar(K.gap(), K.button('I will do this later', '', K.close));
    return;
  }
  offer(K, maps, { later: K.close, tell: (count) => K.tell(count) });
}
