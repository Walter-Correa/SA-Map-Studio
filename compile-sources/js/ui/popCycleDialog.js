// SPDX-License-Identifier: MPL-2.0
// Movement by kind of zone (Singleplayer, Game zones tab of the Areas tool): data/popcycle.dat as a table like the one of Sky and weather. Each
// row is a kind of population, each column 2 hours of the day (weekdays and weekends apart); a cell is how many pedestrians the game keeps
// around the player there and then, and opening it shows its 24 numbers: the most pedestrians and cars, the share of dealers, gangs, cops and
// others, and how the others are split in groups. The window sits at the right of the map without blocking it.
import { app, $, esc, toast } from './common.js';
import { t } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { zonesBase, zonesBaseNow, projectZones, changeZones } from './gameZoneState.js';
import { cycleTable, setCycle, resetCycle } from '../editor/gameZones.js';
import { POP_TYPES, POP_COLUMNS, POP_SLOTS, popRow } from '../formats/gameZones.js';
import { POP_NAMES } from './gameZoneTool.js';
import { openScope, closeScope } from '../editor/undoScope.js';

const COL_NAMES = {
  peds: () => t('Pedestres (máximo)'), cars: () => t('Carros (máximo)'), dealers: () => t('Traficantes'), gang: () => t('Gangues'), cops: () => t('Policiais'),
  other: () => t('Outros'), workers: () => t('Trabalhadores'), business: () => t('Executivos'), clubbers: () => t('Baladeiros'), farmers: () => t('Fazendeiros'),
  beachfolk: () => t('Gente de praia'), parkfolk: () => t('Gente de parque'), casualRich: () => t('Casuais ricos'), casualAverage: () => t('Casuais médios'),
  casualPoor: () => t('Casuais pobres'), prostitutes: () => t('Prostitutas'), criminals: () => t('Criminosos'), golfers: () => t('Golfistas'),
  servants: () => t('Empregados'), aircrew: () => t('Tripulação'), entertainers: () => t('Artistas'), factory: () => t('Operários'),
  desertfolk: () => t('Gente do deserto'), aircrewRunway: () => t('Equipe da pista'),
};
const GROUPS = [[() => t('Quantidade'), [0, 1]], [() => t('Parte de cada grupo (%)'), [2, 3, 4, 5]], [() => t('Grupos dos outros (%)'), Array.from({ length: 18 }, (_, i) => 6 + i)]];
const HOW = [['one', () => t('Só neste horário')], ['day', () => t('Em todos os horários deste dia')], ['both', () => t('Em todos os horários dos dois dias')]];
const two = (n) => String(n).padStart(2, '0');
const C = POP_COLUMNS.length;

let dlg = null, sel = { type: 5, slot: 6 }, day = 0, how = 'one';

const base = () => zonesBaseNow()?.cycle;
const table = () => { const b = base(); return b?.ok ? cycleTable(b.table, projectZones()) : null; };
const changed = (row, col = null) => { const c = projectZones()?.cycle?.[row]; return !!c && (col == null ? Object.keys(c).length > 0 : c[col] !== undefined); };

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'dialog narrow docked-right';
  dlg.id = 'dlgPopCycle';
  dlg.innerHTML = `<div class="dialog-body"><header class="dialog-head"><h2>${esc(t('Movimento por tipo de zona'))}</h2>
    <button class="btn icon" data-pc="close" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></header><div id="pcBody"></div></div>`;
  document.body.appendChild(dlg);
  bindNumSteps(dlg);
  dlg.addEventListener('click', onClick);
  dlg.addEventListener('change', onChange);
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dlg.close(); } });
  dlg.addEventListener('close', () => closeScope('popcycle'));
  app.on('project', () => { if (dlg.open && app.project?.mode !== 'sp') dlg.close(); else render(); });
  app.on('project-change', () => { if (dlg.open) render(); });
}

export function closePopCycle() { if (dlg?.open) dlg.close(); }

export function openPopCycle(type = null) {
  if (app.project?.mode !== 'sp') return;
  if (!dlg) build();
  if (Number.isInteger(type)) sel = { type, slot: sel.slot };
  const world = document.getElementById('dlgWorld');      // (the two windows sit at the same place)
  if (world?.open && world.classList.contains('docked')) world.close();
  if (!dlg.open) dlg.show();
  openScope('popcycle');
  render();
  zonesBase().then(() => render());
}

function render() {
  const box = dlg?.querySelector('#pcBody');
  if (!box || !dlg.open) return;
  const b = base();
  if (!b) { box.innerHTML = `<p class="sp-lead">${esc(t('Lendo o popcycle.dat do jogo…'))}</p>`; return; }
  if (!b.ok) { box.innerHTML = `<p class="sp-lead">${esc(t('Não deu para ler o popcycle.dat do jogo.'))}</p>`; return; }
  const tb = table(), maxPeds = Math.max(1, ...POP_TYPES.map((_, ty) => Math.max(...Array.from({ length: POP_SLOTS }, (_, s) => tb[popRow(ty, day, s) * C]))));
  const row = popRow(sel.type, day, sel.slot), cell = tb.subarray(row * C, row * C + C), orig = b.table.subarray(row * C, row * C + C);
  const scroll = box.querySelector('.sky-grid-box')?.scrollTop, mod = zonesBaseNow()?.cycleMod;
  const head = `<tr><th scope="col"><span class="sky-sr">${esc(t('Tipo de população'))}</span></th>${Array.from({ length: POP_SLOTS }, (_, s) => `<th scope="col" translate="no">${two(s * 2)}</th>`).join('')}</tr>`;
  const rows = POP_TYPES.map((_, ty) => `<tr${ty === sel.type ? ' class="on"' : ''}><th scope="row"><span class="sky-wname">${esc(POP_NAMES[ty]())}</span></th>${Array.from({ length: POP_SLOTS }, (_, s) => {
    const r = popRow(ty, day, s), v = tb[r * C], on = ty === sel.type && s === sel.slot, k = v / maxPeds;
    return `<td><button type="button" class="sky-cell pc-cell${on ? ' on' : ''}${changed(r) ? ' changed' : ''}" data-ty="${ty}" data-s="${s}" style="background:rgba(79,195,247,${(0.08 + 0.8 * k).toFixed(2)})" aria-pressed="${on}" aria-label="${esc(`${POP_NAMES[ty]()}, ${two(s * 2)}:00, ${t('{0} pedestres', v)}`)}"${on ? '' : ' tabindex="-1"'} translate="no">${v}</button></td>`;
  }).join('')}</tr>`).join('');
  const sum = (cols) => cols.reduce((n, c) => n + cell[c], 0);
  const field = (c) => {
    const edited = changed(row, c);
    return `<label class="sky-field pc-field${edited ? ' changed' : ''}"><span class="sky-name">${esc(COL_NAMES[POP_COLUMNS[c]]())}${edited ? `<i class="sky-dot" title="${esc(t('Original: {0}', orig[c]))}"></i>` : ''}</span>
      ${numStep(`<input type="number" min="0" max="${c < 2 ? 255 : 100}" step="1" value="${cell[c]}" data-col="${c}" translate="no">`)}${edited ? `<span class="sky-tip">${esc(t('Original: {0}', orig[c]))}</span>` : ''}</label>`;
  };
  box.innerHTML = `<p class="sp-lead">${esc(t('Quantas pessoas e carros o jogo põe em volta do jogador em cada tipo de zona, a cada 2 horas (arquivo popcycle.dat). O tipo de cada zona se muda nela, na aba Zonas do jogo. O projeto guarda só o que muda do original.'))}</p>
    ${mod ? `<p class="insp-note">${esc(t('O original vem do mod {0}.', mod))}</p>` : ''}
    <div class="sky-bar"><div class="seg" role="group" aria-label="${esc(t('Dias'))}"><button type="button" class="seg-btn${day ? '' : ' active'}" data-day="0" aria-pressed="${!day}">${esc(t('Dias de semana'))}</button><button type="button" class="seg-btn${day ? ' active' : ''}" data-day="1" aria-pressed="${!!day}">${esc(t('Fim de semana'))}</button></div>
      <span class="sky-bar-acts"><button type="button" class="btn small danger" data-pc="reset-all"${Object.keys(projectZones()?.cycle || {}).length ? '' : ' disabled'}>${esc(t('Voltar tudo ao original'))}</button></span></div>
    <div class="sky-grid-box"><table class="sky-grid pc-grid" aria-label="${esc(t('Tipos de zona e horários'))}"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
    <section class="sky-cellbox"><div class="sky-cellhead"><h3>${esc(`${POP_NAMES[sel.type]()} · ${day ? t('Fim de semana') : t('Dias de semana')} · ${two(sel.slot * 2)}:00–${two(sel.slot * 2 + 2)}:00`)}</h3>
      <span class="sky-bar-acts"><button type="button" class="btn small" data-pc="reset-cell"${changed(row) ? '' : ' disabled'}>${esc(t('Voltar este horário ao original'))}</button></span></div>
      <label class="sky-line"><span>${esc(t('Cada mudança vale'))}</span><select id="pcHow">${HOW.map(([v, l]) => `<option value="${v}"${v === how ? ' selected' : ''}>${esc(l())}</option>`).join('')}</select></label>
      ${GROUPS.map(([name, cols], gi) => `<fieldset class="door-side sky-group"><legend>${esc(name())}</legend><div class="pc-fields">${cols.map(field).join('')}</div>
        ${gi > 0 ? `<p class="insp-note${sum(cols) !== 100 ? ' warn' : ''}">${esc(t('Soma: {0}% (o jogo espera 100%)', sum(cols)))}</p>` : ''}</fieldset>`).join('')}
    </section>`;
  const grid = box.querySelector('.sky-grid-box');
  if (grid && scroll !== undefined) grid.scrollTop = scroll;
}

function rowsOf() {
  if (how === 'one') return [popRow(sel.type, day, sel.slot)];
  const days = how === 'both' ? [0, 1] : [day];
  return days.flatMap(d => Array.from({ length: POP_SLOTS }, (_, s) => popRow(sel.type, d, s)));
}
function onClick(e) {
  const c = e.target.closest('[data-ty]');
  if (c) { sel = { type: +c.dataset.ty, slot: +c.dataset.s }; render(); dlg.querySelector('.pc-cell.on')?.focus({ preventScroll: true }); return; }
  const d = e.target.closest('[data-day]');
  if (d) { day = +d.dataset.day; render(); return; }
  const act = e.target.closest('[data-pc]')?.dataset.pc;
  if (act === 'close') dlg.close();
  else if (act === 'reset-cell') changeZones(z => resetCycle(z, [popRow(sel.type, day, sel.slot)]), t('Voltar o movimento ao original'));
  else if (act === 'reset-all') changeZones(z => resetCycle(z, Object.keys(z?.cycle || {})), t('Voltar o movimento ao original'));
}
function onChange(e) {
  if (e.target.id === 'pcHow') { how = e.target.value; return; }
  const col = e.target.dataset.col;
  if (col === undefined) return;
  const v = Math.round(parseFloat(String(e.target.value).replace(',', '.')));
  if (!Number.isFinite(v)) { render(); return; }
  const b = base();
  if (!b?.ok) return;
  const max = +col < 2 ? 255 : 100;
  if (v < 0 || v > max) toast(t('Use um número de 0 a {0}.', max), 'warn');
  changeZones(z => setCycle(b.table, z, rowsOf(), +col, Math.max(0, Math.min(max, v))), t('Mudar o movimento por tipo de zona'));
}
