
import * as U from './overview-upstreams-model.js';

const nameButton = (id, name, esc) =>
  `<button type="button" class="ov-place" data-up="${esc(id)}">${esc(name)}</button>`;

const cutNames = (rows, esc) => `<span class="ov-up-cut"></span> ${rows.map((row, i) =>
  `<span class="ov-up-name" data-more>${nameButton(row.id, row.name || row.id, esc)}${
    i < rows.length - 1 ? '<span aria-hidden="true"> ·</span>' : ''}</span>`).join(' ')}`;

function troubleRow(row, t, when, { esc, dot }) {
  const said = U.rowDetail(row, t, when);
  return `
      <li class="ov-row ov-w ov-w-${row.state === 'down' ? 'down' : 'warn'}" data-key="${esc(`up:${row.id}`)}">
        <div class="ov-row-head">${dot(row.state)}${nameButton(row.id, row.name || row.id, esc)}
          <span class="ov-mono ov-w-word">${esc(U.rowWord(row, t))}</span></div>
        ${said ? `<div class="ov-takes"><span class="ov-quiet">${esc(said)}</span></div>` : ''}
      </li>`;
}

export function sectionHTML(tile, t, when, kit) {
  if (!tile) return '';
  const { esc, fitList } = kit;
  const parts = U.split(tile);
  const fold = U.foldLine(parts, t);
  const rows = parts.trouble.map((row) => troubleRow(row, t, when, kit));
  const body = [
    rows.length ? fitList('upstreams', 'ov-watch-list', rows, '', cutNames(parts.trouble, esc)) : '',
    fold ? `<p class="ov-line ov-up-fold"><span class="ov-up-names">${
      fold.names.map((x, i) => `<span class="ov-up-name"${x.keep ? ' data-keep' : ''}>${i ? '<span aria-hidden="true">· </span>' : ''}${nameButton(x.id, x.name, esc)}</span>`).join(' ')}</span>
      <span class="ov-mono ov-up-n">${esc(fold.say)}</span></p>` : '',
  ].join('');
  return `<section class="ov-up" aria-label="${esc(t('ov_up_title'))}">
      <h3 class="ov-tile-title">${esc(t('ov_up_title'))}</h3>
      ${body || `<p class="ov-line">${esc(U.offlineLine(tile, t) || t('ov_up_not_judged'))}</p>`}</section>`;
}

function stateLine(d, esc) {
  const at = d.line.indexOf(d.word);
  if (at < 0) return esc(d.line);
  return `${esc(d.line.slice(0, at))}<span class="ov-up-word">${esc(d.word)}</span>${esc(d.line.slice(at + d.word.length))}`;
}

export function detailHTML(row, t, when, kit) {
  const { esc, dot, fitList, stacked, canGo } = kit;
  const d = U.detail(row, t, when);
  const back = esc(t('ov_up_close'));
  const relied = d.relied.map((s) => `
      <li class="ov-row"><div class="ov-row-head">${canGo?.(s.id)
    ? `<button type="button" class="ov-place" data-up-site="${esc(s.id)}" title="${esc(t('ov_up_go_site'))}">${esc(s.name)}</button>`
    : `<span class="ov-what">${esc(s.name)}</span>`}
        ${s.n ? `<span class="ov-mono ov-w-word">${esc(s.say)}</span>` : ''}</div></li>`);
  return `<section class="ov-up-detail" data-key="${esc(`up:${row.id}`)}" aria-label="${esc(d.title)}">
      ${stacked ? `<button type="button" class="ov-go" data-up-close="1" aria-label="${esc(t('ov_up_back_say'))}">${esc(t('ov_up_back'))}</button>` : ''}
      <div class="ov-up-head"><h3 class="ov-tile-title">${esc(d.title)}</h3>
        ${stacked ? '' : `<button type="button" class="ov-close" data-up-close="1" aria-label="${back}" title="${back}">✕</button>`}</div>
      <p class="ov-up-state">${dot(d.state)}<span>${stateLine(d, esc)}</span></p>
      ${d.verdict ? `<p class="ov-up-verdict">${esc(d.verdict)}</p>` : ''}
      <ul class="ov-up-signals">${d.signals.map((s) => `
        <li class="ov-up-signal"><div class="ov-row-head"><h4 class="ov-up-label">${esc(s.label)}</h4>
          ${s.word ? `<span class="ov-mono ov-w-word">${esc(s.word)}</span>` : ''}</div>
          ${s.text ? `<p class="ov-quiet">${esc(s.text)}</p>` : ''}</li>`).join('')}</ul>
      ${relied.length ? `<div class="ov-up-relied"><h4 class="ov-up-label">${esc(t('ov_up_relied'))}</h4>
        ${fitList('relied', 'ov-up-sites', relied)}</div>` : ''}
      ${d.watching ? `<p class="ov-quiet ov-up-watching">${esc(d.watching)}</p>` : ''}</section>`;
}
