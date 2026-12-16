// SPDX-License-Identifier: MPL-2.0
// The right panel of the water editor (ui/waterTool.js): the properties of the waters picked and how much of the room of the game the map uses
import { app, $, esc, fmt, plural } from './common.js';
import { t } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { LIMITS, EXTENDED, WAVES, SHALLOW_DEPTH, rectOf, writeWater, overLimits } from '../editor/waterModel.js';
import { isLake, isSloped, levelOf, ringOf, cornerAt, boxOfLake, moveUnits, moveCorner, setLevel, setFlat, setCornerLevel, setCorners, setFlags } from '../editor/waterEdit.js';
import { waterState, changeWater, deleteWater, duplicateWater, restoreWater, refillLake, splitLake, selectConnected, focusWater, boxOfUnits } from './waterTool.js';

const WAVE_MAX = 5, FORCE_MAX = 1.9;
const R2D = 180 / Math.PI;
const step = (name, value, attrs) => numStep(`<input type="number" data-water-field="${name}" value="${value === null ? '' : value}" ${value === null ? `placeholder="${esc(t('Vários'))}"` : ''} ${attrs}>`);
const field = (label, name, value, attrs, tip = '') => `<label${tip ? ` title="${esc(tip)}"` : ''}>${esc(label)}${step(name, value, attrs)}</label>`;
const act = (id, icon, text, tip = '') => `<button type="button" class="btn" data-water-act="${id}"${tip ? ` title="${esc(tip)}"` : ''}><svg><use href="#${icon}"/></svg>${esc(text)}</button>`;
const round = (v, d = 2) => +(+v).toFixed(d);
// The value all of them have, or null
const common = (list, get) => { const a = get(list[0]); return list.every(u => Math.abs(get(u) - a) < 0.0005) ? a : null; };
const cornersOf = (d) => (isLake(d) ? [d] : d.v);
const mean = (d, k) => { const c = cornersOf(d); return c.reduce((s, p) => s + p[k], 0) / c.length; };
// Where the water is seen to go: the game slides the picture against the numbers of the file (gta_sa.exe 0x6EF8E2, seen in the game too)
const current = (d) => ({ x: -mean(d, 'fx'), y: -mean(d, 'fy') });
// The direction as on a compass: 0 = north, 90 = east
const force = (u) => { const c = current(u.data); return Math.hypot(c.x, c.y); };
const heading = (u) => { const c = current(u.data); return Math.hypot(c.x, c.y) < 0.005 ? 0 : (Math.atan2(c.x, c.y) * R2D + 360) % 360; };

// ------------------------------------------------------------------------------------------------ the room of the game

let usedKey = '', usedNow = null;
export function waterUse(project = app.project) {
  const file = app.vp?.water?.file;
  if (!file) return null;
  const key = JSON.stringify(project.waters);
  if (key !== usedKey || usedNow?.file !== file) {
    const w = writeWater(file, project.waters);
    usedKey = key;
    usedNow = { file, used: w.used, script: w.first.length + w.rest.length };
  }
  return usedNow;
}

const limitNames = () => ({ vertices: t('Cantos'), quads: t('Retângulos'), triangles: t('Triângulos'), list: t('Peças por região') });

function limitsSection() {
  const use = waterUse();
  if (!use) return '';
  const { used, script } = use, names = limitNames(), bad = overLimits(used, EXTENDED);
  const rows = Object.keys(LIMITS).map(k => `<div class="stat-line${bad.includes(k) ? ' over' : ''}"><span>${esc(names[k])}</span><b translate="no">${used[k]} / ${LIMITS[k]}</b></div>`).join('');
  const note = bad.length ? t('Água demais no projeto: nem o script do mod consegue colocar tudo no jogo. Apague ou simplifique alguns lagos.')
    : script ? plural(script, 'peça não cabe no arquivo de água do jogo e é colocada pelo script do mod, que precisa do CLEO.', 'peças não cabem no arquivo de água do jogo e são colocadas pelo script do mod, que precisa do CLEO.')
      : t('O arquivo de água do jogo já vem cheio: a água a mais é colocada pelo script do mod, que precisa do CLEO.');
  return `<div class="insp-section"><div class="insp-label">${esc(t('Limites do jogo'))}</div>${rows}<p class="insp-note${bad.length ? ' water-bad' : ''}">${esc(note)}</p></div>`;
}

// ------------------------------------------------------------------------------------------------ the waters picked

function nameOf(u) {
  const own = u.item && app.project.list.names.get(u.id);
  return own || (u.data.of || u.game ? t('Água do jogo') : t('Lago'));
}

function propsHtml(list, at) {
  const one = list.length === 1 ? list[0] : null, d = one?.data, b = boxOfUnits(list), off = list.every(u => u.locked) ? 'disabled' : '', num = (v) => (v === null ? null : fmt(v, 2));
  const box = one && (isLake(d) ? boxOfLake(d) : null), sloped = list.some(u => isSloped(u.data)), z = common(list, u => levelOf(u.data));
  const sub = !one ? '' : one.locked ? t('Travada na lista do mapa') : d.of || one.game ? (one.item ? t('Peça do jogo, mudada') : t('Peça original do jogo')) : isLake(d) && d.seed ? t('Bacia enchida pelo terreno') : t('Água do projeto');
  const c = one && at >= 0 && at < ringOf(d).length ? cornerAt(d, at) : null;
  const waves = (id, label) => { const [big, small] = WAVES[id], is = list.every(u => cornersOf(u.data).every(p => Math.abs(p.big - big) < 0.005 && Math.abs(p.small - small) < 0.005)); return `<button type="button" class="btn small${is ? ' active' : ''}" data-water-waves="${id}" aria-pressed="${is}" ${off}>${esc(label)}</button>`; };
  const flag = (name, value, label, tip) => { const is = list.every(u => !!u.data[name] === value); return `<button type="button" class="btn small${is ? ' active' : ''}" data-water-flag="${name}" data-value="${value ? 1 : ''}" aria-pressed="${is}" title="${esc(tip)}" ${off}>${esc(label)}</button>`; };
  const edited = list.some(u => u.item?.of), many = one && isLake(d) && !box && (d.rects || d.pts.length > 3);
  return `<div class="water-title"><div class="insp-name"${one && one.item && app.project.list.names.get(one.id) ? ' translate="no"' : ''}>${esc(one ? nameOf(one) : plural(list.length, 'água escolhida', 'águas escolhidas'))}</div>${sub ? `<div class="insp-sub">${esc(sub)}</div>` : ''}</div>
    <div class="insp-section"><div class="insp-label">${esc(t('Nível da água'))}</div>
      <div class="pair one">${field(sloped ? t('Altura do meio (Z)') : t('Altura (Z)'), 'z', num(z), `step="0.5" ${off}`)}</div>
      ${sloped ? `<p class="insp-note">${esc(t('Esta água é inclinada. Clique num canto para ver o nível dele.'))}</p><button type="button" class="btn small" data-water-act="flat" ${off}><svg><use href="#i-water"/></svg>${esc(t('Deixar plana'))}</button>` : ''}
      ${one && d.seed ? `<button type="button" class="btn small" data-water-act="refill" title="${esc(t('Depois de mudar o nível, o editor acha a margem pelo terreno outra vez'))}" ${off}><svg><use href="#i-restore"/></svg>${esc(t('Refazer a margem'))}</button>` : ''}</div>
    <div class="insp-section"><div class="insp-label">${esc(t('Lugar (centro)'))}</div>
      <div class="pair">${field('X', 'x', fmt((b.x0 + b.x1) / 2, 2), `step="2" ${off}`)}${field('Y', 'y', fmt((b.y0 + b.y1) / 2, 2), `step="2" ${off}`)}</div>
      ${box ? `<div class="pair">${field(t('Largura em X (m)'), 'w', box[2] - box[0], `step="2" min="2" ${off}`)}${field(t('Largura em Y (m)'), 'h', box[3] - box[1], `step="2" min="2" ${off}`)}</div>` : ''}</div>
    ${c ? `<div class="insp-section"><div class="insp-label">${esc(t('Canto escolhido'))}</div>
      <div class="pair">${field('X', 'cx', fmt(c.x, 2), `step="2" ${off}`)}${field('Y', 'cy', fmt(c.y, 2), `step="2" ${off}`)}</div>
      ${isLake(d) ? '' : `<div class="pair one">${field(t('Nível do canto (Z)'), 'cz', fmt(c.z, 2), `step="0.5" ${off}`)}</div>`}</div>` : ''}
    <div class="insp-section"><div class="insp-label">${esc(t('Ondas'))}</div>
      <div class="scope-toggle">${waves('calm', t('Calma'))}${waves('lake', t('Média'))}${waves('sea', t('Mar aberto'))}</div>
      <div class="pair">${field(t('Ondas longas'), 'big', num(common(list, u => mean(u.data, 'big'))), `step="0.05" min="0" max="${WAVE_MAX}" ${off}`)}${field(t('Ondas curtas'), 'small', num(common(list, u => mean(u.data, 'small'))), `step="0.05" min="0" max="${WAVE_MAX}" ${off}`)}</div></div>
    <div class="insp-section"><div class="insp-label">${esc(t('Correnteza'))}</div>
      <div class="pair">${field(t('Força'), 'force', num(common(list, force)), `step="0.1" min="0" max="${FORCE_MAX}" ${off}`)}${field(t('Direção (graus)'), 'heading', common(list, heading) === null ? null : Math.round(common(list, heading)), `step="15" ${off}`, t('0 = norte, 90 = leste, 180 = sul, 270 = oeste'))}</div>
      <p class="insp-note">${esc(t('A seta no mapa mostra a direção. No jogo a correnteza só move o desenho da água: ela não empurra o jogador nem os barcos.'))}</p></div>
    <div class="insp-section"><div class="insp-label">${esc(t('Profundidade'))}</div>
      <div class="scope-toggle">${flag('shallow', false, t('Funda'), t('Há água até o fundo, como no mar'))}${flag('shallow', true, t('Rasa'), t('Só há água até {0} m abaixo da superfície: um túnel ou uma sala mais embaixo fica sem água', SHALLOW_DEPTH))}</div>
      <div class="insp-label">${esc(t('No jogo'))}</div>
      <div class="scope-toggle">${flag('visible', true, t('Visível'), t('A água aparece no jogo'))}${flag('visible', false, t('Invisível'), t('Dá para nadar, mas a água não aparece'))}</div></div>
    <div class="btn-grid">${act('dup', 'i-copy', t('Duplicar'), 'Ctrl+D')}${act('focus', 'i-focus', t('Focar'), 'F')}${act('connected', 'i-layers', t('Escolher ligadas'), t('Escolhe toda a água que encosta nesta, no mesmo nível: o rio, o lago ou o mar inteiro'))}
      ${many ? act('split', 'i-grid', t('Separar em peças'), t('Cada parte do lago vira uma água, com cantos para arrastar')) : ''}${edited ? act('restore', 'i-restore', t('Voltar ao original'), t('Desfaz as mudanças desta água do jogo')) : ''}
      <button type="button" class="btn danger" data-water-act="del" title="Delete"><svg><use href="#i-trash"/></svg>${esc(t('Apagar'))}</button></div>`;
}

function emptyHtml() {
  return `<div class="insp-empty"><h3>${esc(t('Água do mapa'))}</h3><ul>
    <li>${esc(t('Clique numa água do mapa para mudar o nível, as ondas e a forma dela. Clique de novo no mesmo lugar para pegar a que está embaixo.'))}</li>
    <li>${esc(t('Use Retângulo ou Contorno para desenhar uma piscina ou um lago, e Encher para encher um buraco do terreno.'))}</li>
    <li>${esc(t('Azul é a água do jogo, verde é a do projeto e violeta é a que não aparece no jogo.'))}</li></ul></div>`;
}

// ------------------------------------------------------------------------------------------------ what the fields do

const LABELS = { z: 'Mudar o nível da água', x: 'Mover água', y: 'Mover água', w: 'Mudar o tamanho da água', h: 'Mudar o tamanho da água', cx: 'Mover canto da água', cy: 'Mover canto da água', cz: 'Mudar o nível de um canto da água', big: 'Mudar as ondas', small: 'Mudar as ondas', force: 'Mudar a correnteza', heading: 'Mudar a correnteza' };

function changed(name, v) {
  const { units: list, at, joined } = waterState(), u = list[0], b = boxOfUnits(list);
  changeWater(LABELS[name], (units, ids) => {
    if (name === 'z') return setLevel(units, ids, v, joined);
    if (name === 'x') return moveUnits(units, ids, v - (b.x0 + b.x1) / 2, 0, 0, joined);
    if (name === 'y') return moveUnits(units, ids, 0, v - (b.y0 + b.y1) / 2, 0, joined);
    if (name === 'w' || name === 'h') { const r = rectOf(u.data); return moveCorner(units, u.id, 2, name === 'w' ? v - (r[2] - r[0]) : 0, name === 'h' ? v - (r[3] - r[1]) : 0, joined); }
    if (name === 'cz') return setCornerLevel(units, u.id, at, v, joined);
    if (name === 'cx' || name === 'cy') { const c = cornerAt(u.data, at); return moveCorner(units, u.id, at, name === 'cx' ? v - c.x : 0, name === 'cy' ? v - c.y : 0, joined); }
    if (name === 'big' || name === 'small') return setCorners(units, ids, { [name]: Math.max(0, Math.min(WAVE_MAX, v)) });
    const n = name === 'force' ? Math.max(0, Math.min(FORCE_MAX, v)) : force(u) || 0.5, a = (name === 'heading' ? v : heading(u)) / R2D;
    return setCorners(units, ids, { fx: round(-Math.sin(a) * n, 5), fy: round(-Math.cos(a) * n, 5) });
  });
}

const ACTS = {
  dup: duplicateWater, focus: () => focusWater(), connected: selectConnected, del: deleteWater, split: splitLake, refill: refillLake, restore: () => restoreWater(),
  flat: () => changeWater('Deixar a água plana', setFlat),
};

// The panel, drawn in place of the one of the items while the tool is open
export function renderWaterPanel(el) {
  const { units: list, at } = waterState(), was = document.activeElement?.dataset?.waterField;
  el.innerHTML = `<div class="water-panel">${list.length ? propsHtml(list, at) : emptyHtml()}${limitsSection()}</div>`;
  const root = el.firstElementChild;
  bindNumSteps(root);
  root.addEventListener('change', (e) => {
    const name = e.target.dataset.waterField, v = parseFloat(String(e.target.value).replace(',', '.'));
    if (!name) return;
    if (!Number.isFinite(v)) { renderWaterPanel(el); return; }
    changed(name, v);
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.waterAct) ACTS[b.dataset.waterAct]();
    else if (b.dataset.waterWaves) { const [big, small] = WAVES[b.dataset.waterWaves]; changeWater('Mudar as ondas', (units, ids) => setCorners(units, ids, { big, small })); }
    else if (b.dataset.waterFlag) changeWater(b.dataset.waterFlag === 'shallow' ? 'Mudar a profundidade da água' : 'Mostrar ou esconder a água no jogo', (units, ids) => setFlags(units, ids, { [b.dataset.waterFlag]: !!b.dataset.value }));
  });
  if (was) $(`[data-water-field="${was}"]`, root)?.focus();
}
