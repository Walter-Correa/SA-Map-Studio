// SPDX-License-Identifier: MPL-2.0
// The Sky and weather tab of the World window (Singleplayer): the day cycle of the game (data/timecyc.dat) as a table of the weathers by the
// 8 hours of the file, the fields of the cell picked, a ruler of the day that goes through the change from one hour to the next as the game
// does, ready-made changes, copies, the original of the game to compare and to go back to, and the import of another timecyc.dat. While the
// tab is open the map shows the weather and the hour of the cell (app.skyPreview, see applyEnv in app.js), with the light of the game
// (the night is not brightened unless asked). What the project keeps is in editor/sky.js; the map follows it through ui/skyState.js.
import { app, $, esc, toast, watchSize } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { weatherParts, weatherPlaces } from './weather.js';
import { FIELD, HOURS, WEATHERS, readTimecycFile } from '../formats/timecyc.js';
import { diffsOf, setField, copyCell, copyWeather, resetCells, resetField, darkerNight, fogFarther, warmerSunset, skyCount } from '../editor/sky.js';
import { skyBase, skyBaseNow, projectTable, applySky, setSkyCompare, skyComparing, timecycFilesOf, skyWhy } from './skyState.js';
import { colorsAt } from '../world/timecyc.js';
import { openScope, closeScope } from '../editor/undoScope.js';
import { decodeText } from '../formats/binary.js';

// The fields of a cell, by group. color: the key of an RGB(A) color; alpha: the strength that goes with it; num: one number. live: seen in the
// preview of the editor
const GROUPS = [
  ['Céu', [{ color: 'skyTop', live: true }, { color: 'skyBottom', live: true }]],
  ['Sol', [{ color: 'sunCore', live: true }, { color: 'sunCorona', live: true }, { num: 'sunSize', live: true }]],
  ['Nuvens', [{ color: 'clouds', live: true }, { color: 'fluffy', live: true }, { num: 'cloudAlpha', live: true }]],
  ['Distância e neblina', [{ num: 'farClip', live: true }, { num: 'fogStart', live: true }]],
  ['Luz', [{ color: 'amb', live: true }, { color: 'ambObj', live: true }, { num: 'dirMult' }, { color: 'dir' }]],
  ['Filtros da tela', [{ color: 'filter1', alpha: 'alpha1', live: true }, { color: 'filter2', alpha: 'alpha2', live: true }, { num: 'intensityLimit' }]],
  ['Água', [{ color: 'water', live: true }, { num: 'waterFogAlpha' }]],
  ['Brilhos e sombras', [{ num: 'spriteSize' }, { num: 'spriteBright' }, { num: 'lightOnGround' }, { num: 'shadow' }, { num: 'lightShadow' }, { num: 'poleShadow' }]],
];
const NAMES = {
  skyTop: () => t('Céu no alto'), skyBottom: () => t('Céu no horizonte'), sunCore: () => t('Sol'), sunCorona: () => t('Brilho em volta do sol'), sunSize: () => t('Tamanho do sol'),
  clouds: () => t('Nuvens baixas'), fluffy: () => t('Nuvens altas'), cloudAlpha: () => t('Quanto as nuvens altas cobrem o céu'), farClip: () => t('Fim da visão (m)'),
  fogStart: () => t('Começo da neblina (m)'), amb: () => t('Luz ambiente dos prédios e do chão'), ambObj: () => t('Luz ambiente dos veículos, pessoas e objetos'),
  dirMult: () => t('Luz direcional dos veículos e pessoas'), dir: () => t('Cor da luz direcional'), filter1: () => t('Filtro 1 da tela'), filter2: () => t('Filtro 2 da tela'),
  intensityLimit: () => t('Luz a partir da qual a tela ganha brilho'), water: () => t('Cor da água'), waterFogAlpha: () => t('Neblina debaixo da água'),
  spriteSize: () => t('Tamanho do brilho das luzes'), spriteBright: () => t('Força do brilho das luzes'), lightOnGround: () => t('Luz dos postes no chão'),
  shadow: () => t('Força das sombras'), lightShadow: () => t('Força das sombras das luzes'), poleShadow: () => t('Força das sombras dos postes'),
};
const TIPS = {
  skyBottom: () => t('Também é a cor da neblina.'), sunCore: () => t('A cor do miolo do sol.'), clouds: () => t('A faixa de nuvens perto do horizonte.'),
  fluffy: () => t('As nuvens grandes do céu.'), cloudAlpha: () => t('0 sem nuvens, 255 coberto.'), farClip: () => t('Até onde o mapa é desenhado: a neblina termina aqui.'),
  amb: () => t('Somada à luz pintada nos modelos do mapa.'), ambObj: () => t('E dos objetos sem luz pintada.'),
  dirMult: () => t('0, 1 ou 2: o jogo usa só a parte inteira. O arquivo do PC não tem este número, e o jogo usa 0.'), dir: () => t('O jogo lê este número e não usa.'),
  filter1: () => t('O jogo soma à imagem a imagem multiplicada por esta cor, com esta força (o arquivo do PC usa 255, que o jogo lê como 127).'),
  intensityLimit: () => t('Partes da imagem mais claras que isso ganham um brilho em volta.'), water: () => t('O quarto número é quanto a água cobre o que está embaixo.'),
  waterFogAlpha: () => t('0 a 100.'), spriteSize: () => t('Faróis, postes e luzes do mapa.'),
};
TIPS.filter2 = TIPS.filter1;
const PARTS = ['R', 'G', 'B', 'A'];
const PART_NAMES = () => [t('Vermelho'), t('Verde'), t('Azul'), t('Cobertura')];
const HOW = [['one', () => t('Só neste horário')], ['add', () => t('Em todos os horários do clima, somando a mesma diferença')], ['same', () => t('Em todos os horários do clima, com o mesmo valor')]];

let open = false, sel = { w: 10, h: 4 }, time = 12, how = 'one', bright = false, copyWhat = 'hour', copyTo = { w: 0, h: 4 }, presetAll = false;
let reveal = false;             // the cell picked is brought into view in the table at the next drawing
let gesture = null;            // the table when a change began (a drag of a color, typing in a field): the change is made on it
let selfChange = false;
const two = (n) => String(n).padStart(2, '0');
const clock = (time) => { const m = Math.round(time * 60) % 1440; return `${two(Math.floor(m / 60))}:${two(m % 60)}`; };
const hourLabel = (h) => `${two(HOURS[h])}:00`;
const hex = (rgb) => '#' + rgb.slice(0, 3).map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const weatherLabel = (w) => weatherParts(w).filter(Boolean).join(' · ');
const fmtNum = (f, v) => (f.step < 1 ? (+v).toFixed(f.step < 0.1 ? 2 : 1) : String(Math.round(v)));
const sp = () => app.project?.mode === 'sp';

// ---------------------------------------------------------------------------------------------- the tables
const base = () => skyBaseNow()?.file?.table || null;
const shown = () => (skyComparing() ? base() : projectTable());
const diffs = () => app.project?.timecyc || {};
const changedCell = (w, h) => !!diffs()[w]?.[HOURS[h]];
const changedField = (w, h, key) => diffs()[w]?.[HOURS[h]]?.[key] !== undefined;

// A new table of the project: its differences go into the project, as one step of undo (label: a step of its own with that name)
function putTable(table, label = null) {
  const b = base();
  if (!b || !app.project) return;
  selfChange = true;
  try {
    app.project.timecyc = diffsOf(b, table);
    app.project.touch('timecyc', label);
  } finally { selfChange = false; }
  applySky();
}

// ---------------------------------------------------------------------------------------------- the preview on the map
function preview() {
  if (!open) return;
  app.skyPreview = { weather: sel.w, time, bright };
  app.applyEnv?.();
}
function endPreview() {
  if (!app.skyPreview) return;
  app.skyPreview = null;
  app.applyEnv?.();
}

// ---------------------------------------------------------------------------------------------- drawing
function cellStyle(c) { return 'background:linear-gradient(' + hex(c.skyTop) + ',' + hex(c.skyBottom) + ')'; }

function tableHtml(table) {
  const head = `<tr><th scope="col"><span class="sky-sr">${esc(t('Clima'))}</span></th>${HOURS.map((h, i) => `<th scope="col"><button type="button" class="sky-hour" data-col="${i}" title="${esc(t('Ver às {0}', hourLabel(i)))}">${two(h)}</button></th>`).join('')}</tr>`;
  const rows = weatherPlaces().map(([place, ids]) => `<tr class="sky-place"><th colspan="9" scope="rowgroup">${esc(place)}</th></tr>`
    + ids.map(w => `<tr${w === sel.w ? ' class="on"' : ''}><th scope="row"><span class="sky-wname">${esc(weatherParts(w)[1])}</span>${skyComparing() ? '' : `<i class="sky-dot${HOURS.some((_, h) => changedCell(w, h)) ? '' : ' off'}" aria-hidden="true"></i>`}</th>`
      + HOURS.map((_, h) => {
        const on = w === sel.w && h === sel.h, mark = !skyComparing() && changedCell(w, h);
        return `<td><button type="button" class="sky-cell${on ? ' on' : ''}${mark ? ' changed' : ''}" translate="no" data-w="${w}" data-h="${h}" style="${cellStyle(table[w][h])}" aria-pressed="${on}" aria-label="${esc(`${weatherLabel(w)}, ${hourLabel(h)}${mark ? ', ' + t('mudado no projeto') : ''}`)}"${on ? '' : ' tabindex="-1"'}></button></td>`;
      }).join('') + '</tr>').join('')).join('');
  return `<table class="sky-grid" aria-label="${esc(t('Climas e horários'))}"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

function rulerHtml() {
  return `<div class="sky-ruler-box">
    <div class="sky-ruler-head"><span id="skyAt" translate="no">${esc(rulerText())}</span>
      <label class="check"><input type="checkbox" id="skyBright"${bright ? ' checked' : ''}> ${esc(t('Clarear a noite (só no editor)'))}</label></div>
    <div class="sky-ruler" id="skyRuler" role="slider" tabindex="0" aria-label="${esc(t('Hora da prévia'))}" aria-valuemin="0" aria-valuemax="1439" aria-valuenow="${Math.round(time * 60)}" aria-valuetext="${clock(time)}" translate="no">
      <canvas id="skyRulerCanvas" height="28"></canvas><span class="sky-ruler-hand" id="skyHand"></span></div>
    <div class="sky-ruler-marks">${HOURS.map((h, i) => `<button type="button" class="sky-mark-h${i ? '' : ' first'}" data-col="${i}" style="left: ${h / 24 * 100}%">${two(h)}</button>`).join('')}</div>
  </div>`;
}
function rulerText() {
  let i = HOURS.length - 1;
  while (i > 0 && time < HOURS[i]) i--;
  const next = (i + 1) % 8, at = clock(time);
  if (Math.abs(time - HOURS[i]) < 1 / 120) return t('Prévia: {0} às {1}', weatherLabel(sel.w), at);
  const span = ((HOURS[next] + (next ? 0 : 24)) - HOURS[i]), k = Math.round((time - HOURS[i]) / span * 100);
  return t('Prévia: {0} às {1}, {2}% de {3} para {4}', weatherLabel(sel.w), at, k, hourLabel(i), hourLabel(next));
}
function paintRuler() {
  const c = $('#skyRulerCanvas'), table = shown();
  if (!c || !table) return;
  const w = Math.max(48, Math.round(c.parentElement.clientWidth)) || 480;
  if (c.width !== w) c.width = w;
  const g = c.getContext('2d'), h = c.height;
  for (let x = 0; x < w; x++) {
    const k = colorsAt(table, sel.w, (x + 0.5) / w * 24);
    g.fillStyle = hex(k.skyTop); g.fillRect(x, 0, 1, h / 2);
    g.fillStyle = hex(k.skyBottom); g.fillRect(x, h / 2, 1, h / 2);
  }
  const hand = $('#skyHand');
  if (hand) hand.style.left = `${time / 24 * 100}%`;
  const r = $('#skyRuler');
  if (r) { r.setAttribute('aria-valuenow', String(Math.round(time * 60))); r.setAttribute('aria-valuetext', clock(time)); }
  const at = $('#skyAt');
  if (at) at.textContent = rulerText();
}

function colorRow(spec, cell, orig, disabled) {
  const key = spec.color, f = FIELD[key], v = cell[key], names = PART_NAMES(), edited = !skyComparing() && changedField(sel.w, sel.h, key) || (spec.alpha && !skyComparing() && changedField(sel.w, sel.h, spec.alpha));
  const nums = v.map((x, i) => `<label class="sky-part" title="${esc(names[i])}"><span>${PARTS[i]}</span>${numStep(`<input type="number" min="${f.lo}" max="${f.hi}" step="1" value="${Math.round(x)}" data-k="${key}" data-i="${i}" translate="no" aria-label="${esc(`${NAMES[key]()}: ${names[i]}`)}"${disabled}>`)}</label>`).join('');
  const alpha = spec.alpha ? (() => { const a = FIELD[spec.alpha]; return `<label class="sky-part sky-alpha" title="${esc(t('Força'))}"><span>${esc(t('Força'))}</span>${numStep(`<input type="number" min="${a.lo}" max="${a.hi}" step="${a.step}" value="${fmtNum(a, cell[spec.alpha])}" data-k="${spec.alpha}" translate="no" aria-label="${esc(`${NAMES[key]()}: ${t('Força')}`)}"${disabled}>`)}</label>`; })() : '';
  const was = [hex(orig[key]), ...(f.n > 3 ? [orig[key][3]] : [])].join(' · ') + (spec.alpha ? ` · ${fmtNum(FIELD[spec.alpha], orig[spec.alpha])}` : '');
  return fieldRow(spec, key, edited, was, `<input type="color" class="sky-color" value="${hex(v)}" data-k="${key}" data-color="1" aria-label="${esc(NAMES[key]())}"${disabled}>${nums}${alpha}`);
}
function numRow(spec, cell, orig, disabled) {
  const key = spec.num, f = FIELD[key], edited = !skyComparing() && changedField(sel.w, sel.h, key);
  return fieldRow(spec, key, edited, fmtNum(f, orig[key]), `<label class="sky-part sky-one">${numStep(`<input type="number" min="${f.lo}" max="${f.hi}" step="${f.step}" value="${fmtNum(f, cell[key])}" data-k="${key}" aria-label="${esc(NAMES[key]())}"${disabled}>`)}</label>`);
}
function fieldRow(spec, key, edited, was, controls) {
  const tip = TIPS[key]?.(), back = t('Voltar ao original');
  return `<div class="sky-field${edited ? ' changed' : ''}">
    <div class="sky-label"><span class="sky-name">${esc(NAMES[key]())}${edited ? `<i class="sky-dot" title="${esc(t('Original: {0}', was))}"></i>` : ''}</span>
      ${tip ? `<span class="sky-tip">${esc(tip)}</span>` : ''}${spec.live ? '' : `<span class="sky-tip">${esc(t('Não aparece na prévia do editor.'))}</span>`}
      ${edited ? `<span class="sky-tip">${esc(t('Original: {0}', was))}</span>` : ''}</div>
    <div class="sky-controls">${controls}${edited ? `<button type="button" class="btn icon small" data-reset-field="${key}" title="${esc(back)}" aria-label="${esc(back)}"><svg><use href="#i-restore"/></svg></button>` : ''}</div></div>`;
}

function weatherOptions(value) {
  return weatherPlaces().map(([place, ids]) => `<optgroup label="${esc(place)}">${ids.map(w => `<option value="${w}"${w === value ? ' selected' : ''}>${esc(weatherParts(w)[1])}</option>`).join('')}</optgroup>`).join('');
}

function render() {
  const box = $('#worldSky');
  if (!box || box.hidden) return;
  const b = skyBaseNow();
  if (!b) { box.innerHTML = `<p class="sp-lead">${esc(t('Lendo o timecyc.dat do jogo…'))}</p>`; skyBase().then(() => render()); return; }
  if (!b.file.ok) { box.innerHTML = `<p class="sp-lead">${esc(t('Não deu para ler o timecyc.dat do jogo: {0}', skyWhy(b.file.why)))}</p>`; return; }
  const focus = document.activeElement, fid = focus && box.contains(focus) ? (focus.id || `${focus.dataset.k || ''}|${focus.dataset.i || ''}|${focus.dataset.w || ''}|${focus.dataset.h || ''}`) : null;
  const scroll = box.scrollTop, gridScroll = box.querySelector('.sky-grid-box')?.scrollTop;
  const table = shown(), cell = table[sel.w][sel.h], orig = b.file.table[sel.w][sel.h], comparing = skyComparing(), dis = comparing ? ' disabled' : '';
  const count = skyCount(diffs()), cellsChanged = HOURS.some((_, h) => changedCell(sel.w, h));
  const mods = timecycFilesOf();
  box.innerHTML = `
    <p class="sp-lead">${esc(t('As cores e a distância de cada clima nos 8 horários do arquivo de ciclo do dia do jogo (timecyc.dat). Entre um horário e o seguinte o jogo passa de um para o outro aos poucos. O projeto guarda só o que muda do original.'))}</p>
    <p class="insp-note">${esc(t('A prévia segue o jogo sem mods de gráfico (como o SkyGfx), que mudam a luz e as cores.'))}${b.mod ? ' ' + esc(t('O original vem do mod {0}.', b.mod)) : ''}</p>
    <div class="sky-bar">
      <div class="seg" role="group" aria-label="${esc(t('Mostrar'))}"><button type="button" class="seg-btn${comparing ? '' : ' active'}" data-compare="0" aria-pressed="${!comparing}">${esc(t('Projeto'))}</button><button type="button" class="seg-btn${comparing ? ' active' : ''}" data-compare="1" aria-pressed="${comparing}">${esc(t('Original do jogo'))}</button></div>
      <span class="sky-count">${esc(t('Horários mudados: {0}', count))}</span>
      <span class="sky-bar-acts"><button type="button" class="btn small" id="skyImport" aria-expanded="false">${esc(t('Importar timecyc.dat'))}</button>
      <button type="button" class="btn small danger" data-reset="all"${count && !comparing ? '' : ' disabled'}>${esc(t('Voltar tudo ao original'))}</button></span>
    </div>
    <div class="sky-import" id="skyImportBox" hidden>
      <button type="button" class="btn small" data-import="file">${esc(t('De um arquivo…'))}</button>
      ${mods.map((m, i) => `<button type="button" class="btn small" data-import="${i}" title="${esc(m.path)}" translate="no">${esc(m.mod ? t('Do mod {0}: {1}', m.mod, m.name) : t('Da pasta do jogo: {0}', m.name))}</button>`).join('')}
      <input type="file" id="skyFile" accept=".dat,.txt" hidden>
    </div>
    <div class="sky-grid-box">${tableHtml(table)}</div>
    ${rulerHtml()}
    <section class="sky-cellbox" aria-label="${esc(t('Horário escolhido'))}">
      <div class="sky-cellhead"><h3 translate="no">${esc(`${weatherLabel(sel.w)} · ${hourLabel(sel.h)}`)}</h3>
        <span class="sky-bar-acts"><button type="button" class="btn small" data-reset="cell"${changedCell(sel.w, sel.h) && !comparing ? '' : ' disabled'}>${esc(t('Voltar este horário ao original'))}</button>
        <button type="button" class="btn small" data-reset="weather"${cellsChanged && !comparing ? '' : ' disabled'}>${esc(t('Voltar este clima ao original'))}</button></span></div>
      ${comparing ? `<p class="insp-note warn">${esc(t('Mostrando o original do jogo: para mudar, volte para Projeto.'))}</p>` : ''}
      <fieldset class="door-side sky-tools"${dis}><legend>${esc(t('Atalhos'))}</legend>
        <label class="sky-line"><span>${esc(t('Cada mudança vale'))}</span><select id="skyHow">${HOW.map(([v, l]) => `<option value="${v}"${v === how ? ' selected' : ''}>${esc(l())}</option>`).join('')}</select></label>
        <div class="sky-line"><span>${esc(t('Copiar'))}</span>
          <select id="skyCopyWhat" aria-label="${esc(t('O que copiar'))}"><option value="hour"${copyWhat === 'hour' ? ' selected' : ''}>${esc(t('este horário'))}</option><option value="weather"${copyWhat === 'weather' ? ' selected' : ''}>${esc(t('o clima inteiro'))}</option></select>
          <span>${esc(t('para o clima'))}</span>
          <select id="skyCopyW" aria-label="${esc(t('Clima de destino'))}">${weatherOptions(copyTo.w)}</select>
          <span${copyWhat === 'weather' ? ' hidden' : ''}>${esc(t('às'))}</span>
          <select id="skyCopyH" aria-label="${esc(t('Horário de destino'))}"${copyWhat === 'weather' ? ' hidden' : ''}>${HOURS.map((_, h) => `<option value="${h}"${h === copyTo.h ? ' selected' : ''}>${hourLabel(h)}</option>`).join('')}</select>
          <button type="button" class="btn small" id="skyCopy">${esc(t('Copiar'))}</button></div>
        <div class="sky-line"><span>${esc(t('Ajustes prontos'))}</span>
          <button type="button" class="btn small" data-preset="night" title="${esc(t('Menos luz, céu, nuvens e filtro da tela às 20:00, 22:00, 00:00 e 05:00.'))}">${esc(t('Mais escuro à noite'))}</button>
          <button type="button" class="btn small" data-preset="fog" title="${esc(t('O fim da visão um quarto mais longe (até 3000 m), e a neblina começando mais longe, em todos os horários.'))}">${esc(t('Neblina mais longe'))}</button>
          <button type="button" class="btn small" data-preset="sunset" title="${esc(t('Mais vermelho e menos azul no céu, no sol, nas nuvens, na luz e no filtro da tela às 19:00 e, metade, às 20:00.'))}">${esc(t('Pôr do sol mais quente'))}</button>
          <select id="skyPresetWhere" aria-label="${esc(t('Onde aplicar os ajustes prontos'))}"><option value="one"${presetAll ? '' : ' selected'}>${esc(t('neste clima'))}</option><option value="all"${presetAll ? ' selected' : ''}>${esc(t('em todos os climas'))}</option></select></div>
      </fieldset>
      ${GROUPS.map(([name, specs]) => `<fieldset class="door-side sky-group"><legend>${esc(t(name))}</legend>${specs.map(s => (s.color ? colorRow(s, cell, orig, dis) : numRow(s, cell, orig, dis))).join('')}</fieldset>`).join('')}
    </section>`;
  box.scrollTop = scroll;
  const grid = box.querySelector('.sky-grid-box');
  if (grid && gridScroll !== undefined) grid.scrollTop = gridScroll;
  if (reveal && grid) {
    reveal = false;
    const c = grid.querySelector('.sky-cell.on'), head = grid.querySelector('thead')?.offsetHeight || 0;
    if (c) {
      const g = grid.getBoundingClientRect(), r = c.getBoundingClientRect(), up = r.top - g.top - head - 4, down = r.bottom - g.bottom + 4;
      if (up < 0) grid.scrollTop += up; else if (down > 0) grid.scrollTop += down;
    }
  }
  if (fid) {
    const [k, i, w, h] = fid.split('|');
    const el = fid.includes('|') ? [...box.querySelectorAll('[data-k],[data-w]')].find(e => (e.dataset.k || '') === k && (e.dataset.i || '') === i && (e.dataset.w || '') === w && (e.dataset.h || '') === h) : box.querySelector('#' + CSS.escape(fid));
    el?.focus({ preventScroll: true });
  }
  requestAnimationFrame(paintRuler);
}

// Only what an input changes, while it is changed (the fields stay as they are: the one being typed in keeps its focus)
function repaint() {
  const box = $('#worldSky'), table = shown();
  if (!box || !table) return;
  for (const b of box.querySelectorAll('.sky-cell')) {
    const w = +b.dataset.w, h = +b.dataset.h;
    b.setAttribute('style', cellStyle(table[w][h]));
    b.classList.toggle('changed', !skyComparing() && changedCell(w, h));
  }
  for (const i of box.querySelectorAll('.sky-color')) { const c = table[sel.w][sel.h][i.dataset.k]; if (document.activeElement !== i) i.value = hex(c); }
  const n = box.querySelector('.sky-count');
  if (n) n.textContent = t('Horários mudados: {0}', skyCount(diffs()));
  paintRuler();
}


// ---------------------------------------------------------------------------------------------- choosing
function pick(w, h, move = true) {
  sel = { w, h };
  reveal = true;
  if (move) time = HOURS[h];
  copyTo = { w: copyTo.w, h: copyTo.h };
  render();
  preview();
  $('#worldSky')?.querySelector(`.sky-cell[data-w="${w}"][data-h="${h}"]`)?.focus({ preventScroll: false });
}
function setTime(v, follow = true) {
  time = ((v % 24) + 24) % 24;
  // on an hour of the file, its cell is the one open
  const at = HOURS.findIndex(h => Math.abs(h - time) < 1 / 120);
  if (follow && at >= 0 && at !== sel.h) { sel = { w: sel.w, h: at }; render(); }
  else paintRuler();
  preview();
}

// ---------------------------------------------------------------------------------------------- changes
function valueFrom(input, table) {
  const key = input.dataset.k, f = FIELD[key], cur = table[sel.w][sel.h][key];
  if (input.dataset.color) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(input.value);
    if (!m) return null;
    const rgb = [1, 2, 3].map(i => parseInt(m[i], 16));
    return f.n > 3 ? [...rgb, cur[3]] : rgb;
  }
  const v = parseFloat(String(input.value).replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  if (input.dataset.i === undefined) return v;
  const out = [...cur];
  out[+input.dataset.i] = v;
  return out;
}
function onInput(e, done) {
  const input = e.target.closest('[data-k]');
  if (!input || skyComparing()) return;
  if (!gesture) gesture = projectTable();
  const value = valueFrom(input, gesture);
  if (value !== null) { putTable(setField(gesture, sel.w, sel.h, input.dataset.k, value, how)); repaint(); }
  if (done) { gesture = null; render(); }
}

function copyNow() {
  const table = projectTable();
  if (copyWhat === 'weather') {
    if (copyTo.w === sel.w) return toast(t('Escolha outro clima para receber a cópia.'), 'warn');
    putTable(copyWeather(table, sel.w, copyTo.w), t('Copiar o clima {0} para {1}', weatherLabel(sel.w), weatherLabel(copyTo.w)));
    toast(t('Copiado: {0} agora tem os 8 horários de {1}.', weatherLabel(copyTo.w), weatherLabel(sel.w)), 'ok');
  } else {
    if (copyTo.w === sel.w && copyTo.h === sel.h) return toast(t('Escolha outro horário para receber a cópia.'), 'warn');
    putTable(copyCell(table, sel, copyTo), t('Copiar o horário {0} para {1}', `${weatherLabel(sel.w)} ${hourLabel(sel.h)}`, `${weatherLabel(copyTo.w)} ${hourLabel(copyTo.h)}`));
    toast(t('Copiado para {0} às {1}.', weatherLabel(copyTo.w), hourLabel(copyTo.h)), 'ok');
  }
  render();
}
const PRESETS = { night: [darkerNight, 'Céu: mais escuro à noite'], fog: [fogFarther, 'Céu: neblina mais longe'], sunset: [warmerSunset, 'Céu: pôr do sol mais quente'] };
function preset(name) {
  const [run, label] = PRESETS[name];
  putTable(run(projectTable(), presetAll ? null : sel.w), label);
  render();
}
function reset(what) {
  const b = base(), table = projectTable();
  if (what === 'all') putTable(resetCells(table, b), 'Céu: voltar tudo ao original');
  else if (what === 'weather') putTable(resetCells(table, b, sel.w), 'Céu: voltar o clima ao original');
  else putTable(resetCells(table, b, sel.w, sel.h), 'Céu: voltar o horário ao original');
  render();
}

// ---------------------------------------------------------------------------------------------- importing
// A timecyc.dat read as differences of the project: the whole sky of the project becomes the one of the file
export function importTimecycText(text, name) {
  const b = base();
  if (!b) { toast(t('O timecyc.dat do jogo ainda não foi lido.'), 'warn'); return false; }
  const file = readTimecycFile(text);
  if (!file.ok) { toast(t('Não deu para importar {0}: {1}.', name, skyWhy(file.why)), 'error', 7000); return false; }
  putTable(file.table, t('Importar {0}', name));
  const n = skyCount(diffs()), notes = [];
  if (file.kind === 'day24') notes.push(t('É um arquivo de 24 horas: entram os 8 horários que o jogo usa.'));
  if (file.kind === 'console') notes.push(t('É um arquivo de console, com o 52º número de cada linha (luz direcional), que o do PC não tem.'));
  toast([t('Importado. Horários diferentes do original: {0}.', n), ...notes].join(' '), notes.length ? 'warn' : 'ok', notes.length ? 9000 : 5000);
  render();
  return true;
}
async function importFrom(i) {
  const f = timecycFilesOf()[i];
  if (!f) return;
  const text = await app.gd.fs.rawText(f.path);
  if (text == null) return toast(t('Não deu para ler {0}.', f.path), 'error');
  importTimecycText(text, f.mod ? `${f.mod}/${f.name}` : f.name);
}

// ---------------------------------------------------------------------------------------------- the tab
export function showSky(on) {
  open = !!on;
  const box = $('#worldSky');
  if (!box) return;
  box.hidden = !open;
  if (open) {
    const w = app.project?.world;
    if (w && w.weather >= 0 && w.weather < WEATHERS && !$('#worldSky').dataset.seen) sel = { w: w.weather, h: sel.h };
    box.dataset.seen = '1';
    reveal = true;
    openScope('sky');
    render(); preview();
  } else { closeScope('sky'); gesture = null; endPreview(); if (skyComparing()) setSkyCompare(false); }
}
// Opens the tab at a cell (the diagnosis does it)
export function openSkyAt(w, h) { sel = { w, h }; time = HOURS[h]; const box = $('#worldSky'); if (box) box.dataset.seen = '1'; }   // (not the fixed weather of the project)

export function setupSkyPanel() {
  const box = $('#worldSky');
  bindNumSteps(box);
  box.addEventListener('input', (e) => { if (e.target.closest('[data-k]')) onInput(e, false); });
  box.addEventListener('change', (e) => {
    e.stopPropagation();                                   // (the World window saves its own fields on change)
    const el = e.target;
    if (el.closest('[data-k]')) return onInput(e, true);
    if (el.id === 'skyBright') { bright = el.checked; preview(); }
    else if (el.id === 'skyHow') how = el.value;
    else if (el.id === 'skyCopyWhat') { copyWhat = el.value; render(); }
    else if (el.id === 'skyCopyW') copyTo.w = +el.value;
    else if (el.id === 'skyCopyH') copyTo.h = +el.value;
    else if (el.id === 'skyPresetWhere') presetAll = el.value === 'all';
    else if (el.id === 'skyFile' && el.files?.[0]) {
      const file = el.files[0];
      file.arrayBuffer().then(buf => importTimecycText(decodeText(buf), file.name)).catch(err => toast(String(err.message || err), 'error'));
      el.value = '';
    }
  });
  box.addEventListener('focusout', (e) => { if (gesture && e.target.closest?.('[data-k]') && !e.target.matches('input[type="color"]')) gesture = null; });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.w !== undefined) pick(+b.dataset.w, +b.dataset.h);
    else if (b.dataset.col !== undefined) pick(sel.w, +b.dataset.col);
    else if (b.dataset.compare !== undefined) { setSkyCompare(b.dataset.compare === '1'); render(); preview(); }
    else if (b.dataset.reset) reset(b.dataset.reset);
    else if (b.dataset.resetField) {
      // a filter of the screen goes back with its strength: they are one row
      const key = b.dataset.resetField, alpha = GROUPS.flatMap(g => g[1]).find(s => s.color === key)?.alpha;
      let table = resetField(projectTable(), base(), sel.w, sel.h, key);
      if (alpha) table = resetField(table, base(), sel.w, sel.h, alpha);
      putTable(table, 'Céu: voltar o campo ao original');
      render();
    }
    else if (b.dataset.preset) preset(b.dataset.preset);
    else if (b.id === 'skyCopy') copyNow();
    else if (b.id === 'skyImport') { const x = $('#skyImportBox'); x.hidden = !x.hidden; b.setAttribute('aria-expanded', String(!x.hidden)); }
    else if (b.dataset.import === 'file') $('#skyFile').click();
    else if (b.dataset.import !== undefined) importFrom(+b.dataset.import);
  });
  // the keys of the table: the arrows go from cell to cell
  box.addEventListener('keydown', (e) => {
    const c = e.target.closest('.sky-cell');
    if (!c) return;
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Home: [0, -8], End: [0, 8] }[e.key];
    if (!d) return;
    e.preventDefault();
    pick(Math.max(0, Math.min(WEATHERS - 1, sel.w + d[0])), Math.max(0, Math.min(7, sel.h + d[1])));
  });
  // the ruler: dragged with the mouse or moved with the keys
  const ruler = () => $('#skyRuler');
  let dragging = false;
  const at = (e) => { const r = ruler().getBoundingClientRect(); return Math.max(0, Math.min(23.99, (e.clientX - r.left) / r.width * 24)); };
  // (the tab is drawn again when the hand passes by an hour of the file: the window follows the mouse, not the ruler, which is another element then)
  const drop = () => { dragging = false; };
  box.addEventListener('pointerdown', (e) => { if (!e.target.closest('#skyRuler')) return; dragging = true; setTime(Math.round(at(e) * 12) / 12); });
  window.addEventListener('pointermove', (e) => { if (!dragging) return; if (!e.buttons || !ruler()) drop(); else setTime(Math.round(at(e) * 12) / 12); });
  window.addEventListener('pointerup', drop);
  window.addEventListener('pointercancel', drop);
  box.addEventListener('keydown', (e) => {
    if (!e.target.closest('#skyRuler')) return;
    const step = { ArrowLeft: -1 / 6, ArrowRight: 1 / 6, ArrowDown: -1 / 6, ArrowUp: 1 / 6, PageDown: -1, PageUp: 1 }[e.key];
    if (step !== undefined) { e.preventDefault(); setTime(Math.round((time + step) * 6) / 6); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setTime(e.key === 'Home' ? 0 : 23 + 5 / 6); }
  });
  watchSize(() => { if (open) paintRuler(); }, box);
  // undo, redo, a version brought back, another project: the tab shows what the project has now
  app.on('project-change', (ch) => { if (open && !selfChange && !gesture && ['extras', 'transact', 'timecyc', 'undo', 'redo', 'clear'].includes(ch?.type)) render(); });
  app.on('project', () => { delete $('#worldSky').dataset.seen; if (open) render(); });   // another project opens at its own fixed weather
  app.on('sky', () => { if (open && !selfChange && !gesture) requestAnimationFrame(paintRuler); });
  app.on('game-data', () => { if (open) skyBase().then(() => render()); });
  onLanguageChange(() => { if (open) render(); });
}
export { sp as skyMode };
