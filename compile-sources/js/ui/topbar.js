// SPDX-License-Identifier: MPL-2.0
// The top bar. Two designs, picked in View (kept per user):
//   - 'rows' (the default): two rows with every button, its icon and its name, and no categories. The buttons go as the words of a text: the first row
//     takes all that fit in the window and the others go to the second. Here the user puts them in another order, by dragging them in the bar or in
//     the window of ui/topbarLayout.js, where some can be hidden too.
//   - 'menus': one row. The tools are in categories (Create, Map, Resources, Settings): a button with its icon and name that opens a list.
//     A tool is in one place only, and nothing here can be arranged.
// In both, a name goes only when the window has no room for it: first the bar takes its compact size, then the names hide one by one.
// Every tool keeps its one button (btnGoto, btnRaces...) with its own click: the lists only press it, and its panel opens under the category.
// A new tool needs its button in index.html, its line in TOOLS and its place in ORDER.
import { $, $$, store, esc, watchSize } from './common.js';
import { t, onLanguageChange, getLanguage, getLanguages } from './i18n.js';
import { capProjectName } from './projects.js';
import { keysOf, showKey } from './keymap.js';

const isLight = () => document.documentElement.dataset.theme === 'light';
// The tools of the categories, in their order. group: the heading they are under; only: the mode the tool exists in (the CSS hides its button in the
// other one); key: its shortcut (ui/keymap.js)
export const TOOLS = {
  btnBuilder: { menu: 'create', group: () => t('Construção'), name: () => t('Montar'), desc: () => t('Peças ao longo de um caminho, cópias em série e cômodos') },
  btnBrush: { menu: 'create', group: () => t('Construção'), name: () => t('Pincel'), desc: () => t('Pinta árvores, pedras e outros objetos na superfície') },
  btnDemolish: { menu: 'create', group: () => t('Construção'), name: () => t('Demolir'), desc: () => t('Remove muitos prédios e objetos do mapa de uma vez') },
  btnAi: { menu: 'create', group: () => t('Construção'), name: () => t('IA'), desc: () => t('Um programa de IA monta no mapa o que você pedir, e você decide o que entra') },
  btnAutoCreate: { menu: 'create', group: () => t('Construção'), name: () => t('Auto Criar'), desc: () => t('Interiores, casas, labirintos e mapas montados sozinhos') },
  btnTraffic: { menu: 'create', group: () => t('Construção'), only: 'sp', name: () => t('Trânsito'), desc: () => t('Ruas e calçadas por onde andam os carros e as pessoas do jogo') },
  btnWater: { menu: 'create', group: () => t('Construção'), only: 'sp', name: () => t('Água'), desc: () => t('Cria lagos e piscinas e muda a água do jogo') },
  btnDoors: { menu: 'create', group: () => t('Jogo'), name: () => t('Entradas'), desc: () => t('Marcadores que levam para dentro e para fora') },
  btnRaces: { menu: 'create', group: () => t('Jogo'), name: () => t('Corridas'), desc: () => t('Trajeto, voltas, grade de largada e prêmios') },
  btnCheckpoints: { menu: 'create', group: () => t('Jogo'), name: () => t('Checkpoints'), desc: () => t('Pontos que o jogador precisa alcançar') },
  btnMapIcons: { menu: 'create', group: () => t('Jogo'), name: () => t('MapIcons'), desc: () => t('Ícones no radar e no mapa do jogo') },
  btnGangZones: { menu: 'create', group: () => t('Jogo'), only: 'mp', name: () => t('GangZones'), desc: () => t('Áreas coloridas no mapa do radar') },
  btnAreas: { menu: 'create', group: () => t('Jogo'), name: () => t('Áreas'), desc: () => t('Lugares do mapa que disparam ações quando o jogador entra, sai ou fica dentro') },
  btnTextDraws: { menu: 'create', group: () => t('Textos'), only: 'mp', name: () => t('TextDraws'), desc: () => t('Editor visual da tela do jogador') },
  btn3DText: { menu: 'create', group: () => t('Textos'), only: 'mp', name: () => t('3DTexts'), desc: () => t('Textos flutuando no mapa') },
  btnGoto: { menu: 'map', group: () => t('Câmera e vista'), key: 'goto', name: () => t('Ir para'), desc: () => t('Locais, interiores, pontos de referência e coordenadas') },
  btnView: { menu: 'map', group: () => t('Câmera e vista'), name: () => t('Visão'), desc: () => t('Distância, clima, hora e o que aparece no mapa') },
  btnDiagnosis: { menu: 'map', group: () => t('Conferir'), name: () => t('Diagnóstico'), desc: () => t('Confere o projeto e lista o que pode dar errado no jogo') },
  btnVersions: { menu: 'map', group: () => t('Conferir'), name: () => t('Versões'), desc: () => t('Pontos de restauração e o que mudou desde cada um') },
  btnMeasure: { menu: 'map', group: () => t('Conferir'), key: 'tool.measure', name: () => t('Medir'), desc: () => t('Distâncias, alturas e inclinação no mapa') },
  btnMods: { menu: 'map', group: () => t('Conferir'), only: 'sp', name: () => t('Mods do jogo'), desc: () => t('Os outros mods no mapa e os arquivos de que ele é feito') },
  btnModels: { menu: 'resources', group: () => t('Catálogos'), name: () => t('Modelos'), desc: () => t('Seus próprios modelos para usar como objetos') },
  btnSounds: { menu: 'resources', group: () => t('Catálogos'), only: 'mp', name: () => t('Sons'), desc: () => t('Catálogo de sons do jogo, com prévia') },
  btnColors: { menu: 'resources', group: () => t('Catálogos'), only: 'mp', name: () => t('Cores'), desc: () => t('Seletor e conversor de cores') },
  btnWorld: { menu: 'resources', group: () => t('Jogo'), only: 'sp', name: () => t('Mundo'), desc: () => t('Ponto inicial do jogador, clima e hora fixos, as cores do céu de cada clima e hora, e o radar e o mapa do menu') },
  btnData: { menu: 'resources', group: () => t('Jogo'), only: 'sp', name: () => t('Dados'), desc: () => t('Handling, distância de visão e texturas trocadas') },
  btnLanguage: { menu: 'settings', name: () => t('Idioma'), desc: () => getLanguages().find(l => l.code === getLanguage())?.name || '', plain: true },
  btnTheme: { menu: 'settings', name: () => t('Tema'), desc: () => (isLight() ? t('Mudar para o tema escuro') : t('Mudar para o tema claro')) },
  btnHelp: { menu: 'settings', key: 'help', name: () => t('Atalhos de teclado'), desc: () => t('Ver e trocar as teclas de atalho') },
  btnAbout: { menu: 'settings', name: () => t('Histórico de versões'), desc: () => t('O que mudou em cada versão') },
  btnLogs: { menu: 'settings', name: () => t('Registros e Diagnóstico'), desc: () => t('Registros de erros e diagnóstico do sistema') },
};
// The names of the tools that are open now (Logs > Copy resource usage)
export const openTools = () => Object.keys(TOOLS).filter(id => byId(id)?.getAttribute('aria-pressed') === 'true').map(id => TOOLS[id].name());
const MENUS = { create: 'menuCreate', map: 'menuMap', resources: 'menuResources', settings: 'menuSettings' };   // category -> its button (its list is beside it)

// The other buttons, which are in the bar in both designs
const BAR = {
  barGizmo: { name: () => t('Mover, Girar e Textura'), icon: '#i-move' },
  btnAxis: { name: () => t('Eixo: Mundo ou Objeto, e ponto de giro') },
  btnSnap: {}, btnUndo: {}, btnRedo: {}, btnImport: {}, btnExport: {}, btnSpTest: { only: 'sp' }, btnTest: { only: 'mp' },
};
const EDIT = ['barGizmo', 'btnAxis', 'btnSnap', 'btnUndo', 'btnRedo'], FILE = ['btnImport', 'btnExport', 'btnSpTest', 'btnTest'];
// The buttons of the two rows as they come, in the order the bar always had
const ORDER = [
  ...EDIT, 'btnGoto', 'btnView', 'btnDiagnosis', 'btnVersions', 'btnMods', 'btnMeasure', 'btnBuilder', 'btnBrush', 'btnDemolish', 'btnWater', 'btnTraffic', 'btnAutoCreate', 'btnAi',
  'btnDoors', 'btnRaces', 'btnCheckpoints', 'btnMapIcons', 'btnGangZones', 'btnAreas', 'btnTextDraws', 'btn3DText', 'btnSounds', 'btnColors', 'btnWorld', 'btnData', 'btnModels',
  ...FILE, 'btnLanguage', 'btnTheme', 'btnHelp', 'btnAbout', 'btnLogs',
];
const TOOL_IDS = Object.keys(TOOLS).filter(id => TOOLS[id].menu !== 'settings');
const HIDE = new Set([...TOOL_IDS.filter(id => id !== 'btnView'), 'btnAxis', 'btnSnap', 'btnImport']);   // the ones the user may hide
// The order in which the names go when there is no room for all of them: the least used first
const NAMES = ['btnLogs', 'btnAbout', 'btnHelp', 'btnTheme', 'btnLanguage', 'btnRedo', 'btnUndo', 'texture', 'rotate', 'translate', 'btnAxis', 'btnSnap',
  ...[...TOOL_IDS].reverse(), 'btnImport', 'btnExport', 'btnMode', 'menuSettings', 'menuResources', 'menuMap', 'menuCreate', 'btnSpTest', 'btnTest'];
const EDGE = 8;                                   // the least room between a panel and the window (px)

const byId = (id) => document.getElementById(id);
const slotOf = (id) => { const b = byId(id), up = b?.parentElement; return up?.classList.contains('pop-anchor') ? up : b; };
const idOf = (slot) => slot.id || slot.querySelector(':scope > button[id]')?.id || '';
const mode = () => ($('#app')?.classList.contains('mode-sp') ? 'sp' : 'mp');
const toolsOf = (menu) => Object.keys(TOOLS).filter(id => TOOLS[id].menu === menu && toolHere(id));
const seen = (e) => !!e?.getClientRects().length;
// the buttons of NAMES that are on the screen: [{ id, b }]
const namedNow = () => NAMES.map(id => ({ id, b: byId(id) || $(`.topbar .seg-btn[data-mode="${id}"]`) })).filter(n => seen(n.b));

export const toolName = (id) => (BAR[id] || TOOLS[id])?.name?.() || byId(id)?.querySelector('span[class^="lbl"]')?.textContent?.trim() || id;
export const toolIcon = (id) => BAR[id]?.icon || byId(id)?.querySelector('use')?.getAttribute('href') || '#i-wrench';
export const toolHere = (id) => { const only = (BAR[id] || TOOLS[id])?.only; return !only || only === mode(); };
export const canHide = (id) => HIDE.has(id);

// ---------------------------------------------------------------------------  what the user chose

export const isRows = () => store.get('topbarDesign', 'rows') === 'rows';

// The buttons of the two rows: { order: [ids], hidden: [ids] }. Who arranged the one row of 4.4.0 keeps its order and what was hidden
export function getOrder() {
  const known = (x) => (Array.isArray(x) ? [...new Set(x)].filter(id => ORDER.includes(id)) : []);
  const v = store.get('topbarOrder', null);
  if (Array.isArray(v?.order)) {
    const order = known(v.order);
    ORDER.forEach((id, i) => { if (!order.includes(id)) order.splice(i ? order.indexOf(ORDER[i - 1]) + 1 : 0, 0, id); });      // (a tool that is new in this version)
    return { order, hidden: known(v.hidden).filter(canHide) };
  }
  const old = store.get('topbarLayout', null), moved = known(old?.order).filter(id => !EDIT.includes(id)), hidden = known(old?.hidden).filter(canHide);
  if (['btnSpace', 'btnPivot'].every(id => old?.hidden?.includes?.(id))) hidden.push('btnAxis');      // (the two buttons btnAxis was up to 4.4.0)
  let n = 0;
  return { order: ORDER.map(id => (moved.includes(id) ? moved[n++] : id)), hidden };
}
export function setOrder({ order, hidden }) { store.set('topbarOrder', { order, hidden }); applyTopbar(); }
export function resetOrder() { setOrder({ order: ORDER, hidden: [] }); }

// Puts a button before another one (none: at the end)
export function moveTool(order, id, before) {
  const out = order.filter(x => x !== id), i = before ? out.indexOf(before) : -1;
  out.splice(i < 0 ? out.length : i, 0, id);
  return out;
}

// ---------------------------------------------------------------------------  panels that open from the bar

let open = null;                                  // { btn, pop }: the panel that is open and the button it came from

// Where a panel opens: under its button or, when that one is not in the bar, under the category of the tool
function anchorOf(btn) {
  const b = [btn, byId(MENUS[TOOLS[btn.id]?.menu])].find(seen);
  if (b) return b.getBoundingClientRect();
  const bar = $('.topbar').getBoundingClientRect();                                  // (hidden by the user and opened by its shortcut)
  return { left: bar.left + EDGE, bottom: bar.bottom };
}
function place() {
  if (!open) return;
  const { pop } = open, r = anchorOf(open.btn), top = Math.round(r.bottom + EDGE);
  pop.style.top = `${top}px`;
  pop.style.maxHeight = `${Math.max(120, innerHeight - top - EDGE)}px`;
  pop.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left, innerWidth - pop.offsetWidth - EDGE)))}px`;
}
let wide = 0;
const grows = watchSize(() => { if (open && open.pop.offsetWidth !== wide) { wide = open.pop.offsetWidth; place(); } });   // (Go to has wider tabs)
function show(btn, pop) {
  pop.hidden = false;
  open = { btn, pop };
  grows.disconnect();
  grows.observe(pop);
  btn.setAttribute('aria-expanded', 'true');
  place();
}
export function closePopovers() {
  if (open) { open.pop.hidden = true; open.btn.setAttribute('aria-expanded', 'false'); }
  open = null;
}
export function setupPopover(btnSel, popSel, onOpen) {
  const btn = $(btnSel), pop = $(popSel);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = pop.hidden;
    closePopovers();
    if (willOpen) { show(btn, pop); onOpen?.(); place(); }
  });
  pop.addEventListener('click', e => e.stopPropagation());
}

// ---------------------------------------------------------------------------  the categories

const icon = (href) => `<svg aria-hidden="true"><use href="${esc(href)}"/></svg>`;
const countOf = (b) => (b && !b.hidden ? `<span class="${esc(b.className)} tb-count"${b.style.background ? ` style="background:${esc(b.style.background)}"` : ''}>${esc(b.textContent)}</span>` : '');
const ALERTS = {                                  // the count or the mark beside the name of a tool
  btnDiagnosis: () => countOf($('#diagBadge')),
  btnLogs: () => countOf($('#logBadge')),
  btnAbout: () => (byId('btnAbout').classList.contains('has-update') ? '<span class="diag-badge warn tb-count">!</span>' : ''),
};

function renderMenu(menu, pop) {
  let last = '';
  pop.innerHTML = toolsOf(menu).map((id) => {
    const tool = TOOLS[id], group = tool.group?.() || '', key = tool.key && keysOf(tool.key)[0];
    const title = group && group !== last ? `<div class="pop-title">${esc(group)}</div>` : '';
    last = group;
    return `${title}<button type="button" class="tb-go" data-go="${id}"${byId(id).getAttribute('aria-pressed') === 'true' ? ' aria-pressed="true"' : ''}>${icon(toolIcon(id))}
      <span><b>${esc(tool.name())}${ALERTS[id]?.() || ''}</b><small${tool.plain ? ' translate="no"' : ''}>${esc(tool.desc())}</small></span>${key ? `<i class="kbd">${esc(showKey(key))}</i>` : ''}</button>`;
  }).join('');
}

function setupMenu(menu) {
  const btn = byId(MENUS[menu]), pop = btn.parentElement.querySelector('.popover');
  const items = () => [...pop.querySelectorAll('.tb-go')];
  const openIt = () => { closePopovers(); renderMenu(menu, pop); show(btn, pop); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pop.hidden) openIt(); else closePopovers();
  });
  // with a list open, the mouse on the name of another category opens that one
  btn.addEventListener('mouseenter', () => { if (open && open.btn !== btn && open.pop.classList.contains('tb-panel')) openIt(); });
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault(); e.stopPropagation();
    if (pop.hidden) openIt();
    items()[0]?.focus();
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closePopovers(); btn.focus(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const list = items(), i = list.indexOf(document.activeElement);
    list[(i + step + list.length) % list.length]?.focus();
  });
  pop.addEventListener('click', (e) => {
    e.stopPropagation();
    const id = e.target.closest('[data-go]')?.dataset.go;
    if (!id) return;
    closePopovers();
    byId(id).click();
    if (id === 'btnTheme') { openIt(); pop.querySelector('[data-go="btnTheme"]').focus(); }       // the list stays: the theme can be changed back at once
  });
}

// What the tools of a category would show in the bar (pressed, a count) shows on the button of the category
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };   // (the names of the bar are watched: only a real change)
function sync() {
  for (const [menu, id] of Object.entries(MENUS)) byId(id).classList.toggle('has-on', toolsOf(menu).some(x => byId(x).getAttribute('aria-pressed') === 'true'));
  const from = $('#diagBadge'), map = $('#menuMap .diag-badge');
  map.hidden = from.hidden;
  put(map, from.textContent);
  map.className = from.className;
  const logs = $('#logBadge'), badge = $('#menuSettings .diag-badge'), count = !logs.hidden;
  badge.hidden = !count && !byId('btnAbout').classList.contains('has-update');
  put(badge, count ? logs.textContent : '!');
  badge.classList.toggle('warn', !count);
  badge.style.background = count ? logs.style.background : '';
}

// ---------------------------------------------------------------------------  the bar

// Puts the buttons in a box, in this order (only when something changes: a moved element loses the focus)
function fill(box, ids) {
  const slots = ids.map(slotOf).filter(Boolean), now = [...box.children];
  if (slots.length !== now.length || slots.some((s, i) => now[i] !== s)) box.append(...slots);
}

export function applyTopbar() {
  const bar = $('.topbar'), rows = isRows();
  if (!bar) return;
  bar.classList.toggle('rows', rows);
  byId('barSecond').hidden = !rows;
  const hidden = rows ? getOrder().hidden : [];
  for (const id of ORDER) slotOf(id)?.classList.toggle('tb-off', hidden.includes(id));
  if (!rows) { fill(byId('barEdit'), EDIT); fill(byId('barFile'), FILE); fill(byId('barAway'), Object.keys(TOOLS)); }
  $$('input[name="topbarDesign"]').forEach(r => { r.checked = (r.value === 'rows') === rows; });
  fitTopbar();
}

// How much of a row is past its end (px), counting the space it keeps from the edge of the window
const over = (row) => Math.max(...[...row.children].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect().right), 0)
  - row.getBoundingClientRect().right + (parseFloat(getComputedStyle(row).paddingRight) || 0);
const fits = (row) => row.hidden || over(row) <= 0.5;
let shown = [ORDER, []];                          // the two rows as they are on the screen
export const rowsNow = () => shown;

export function fitTopbar() {
  const bar = $('.topbar'), main = byId('barMain'), second = byId('barSecond');
  if (!bar?.clientWidth || !main) return;
  const brand = bar.querySelector('.brand'), lines = isRows() ? [main, second] : [main];
  const compact = () => lines.forEach(r => r.classList.add('tight'));
  capProjectName(null);
  [main, second].forEach(r => r.classList.remove('tight', 'tighter'));
  bar.querySelectorAll('.no-lbl').forEach(e => e.classList.remove('no-lbl'));
  if (isRows()) fitRows(main, second, brand, compact);
  else {
    if (!fits(main)) brand.classList.add('no-lbl');
    if (!fits(main)) { compact(); brand.classList.remove('no-lbl'); }        // (in the compact size there may be room for the name of the program)
    if (!fits(main)) brand.classList.add('no-lbl');
    for (const { b } of namedNow()) { if (fits(main)) break; b.classList.add('no-lbl'); }
  }
  // The smallest windows: narrower icons and, at last, the project's card (its name then in two lines)
  if (!lines.every(fits)) lines.forEach(r => r.classList.add('tighter'));
  const card = bar.querySelector('.project-id');
  if (!fits(main) && card) capProjectName(card.offsetWidth - Math.ceil(over(main)));
  sync();
  place();
}

// The two rows: the first one takes the buttons that fit, in their order, and the second the others (with none left for it, it goes away). When the second
// has no room for all of them, the names go, the least used first
function fitRows(main, second, brand, compact) {
  const { order, hidden } = getOrder(), first = byId('barEdit'), flow = byId('barFlow');
  const split = (end) => { shown = [order.slice(0, end), order.slice(end)]; fill(first, shown[0]); fill(flow, shown[1]); };
  second.hidden = false;
  split(shown[0].length);                         // (every button has to be in the bar to be measured: where it was, so that nothing moves in vain)
  const here = order.filter(id => toolHere(id) && !hidden.includes(id)), names = namedNow();
  const wide = (e) => e.getBoundingClientRect().width;
  // where the first row ends with the first names of the list out, one more at a time up to "most": { at, off, left: what is left out (px) }
  const plan = (most) => {
    const css = getComputedStyle(main), gap = parseFloat(css.columnGap) || 0, pad = parseFloat(css.paddingLeft) || 0, side = parseFloat(css.getPropertyValue('--bar-h'));
    const size = here.map(id => wide(slotOf(id)) + gap), room = main.clientWidth - pad + gap;
    let head = first.getBoundingClientRect().left - main.getBoundingClientRect().left + parseFloat(getComputedStyle(first).paddingLeft) + 1;
    let best = { at: 0, off: 0, left: Infinity };
    for (let off = 0; off <= most; off++) {
      if (off) {
        const { id, b } = names[off - 1], i = here.indexOf(b.classList.contains('seg-btn') ? 'barGizmo' : id), less = wide(b) - side;
        if (i < 0) head -= less; else size[i] -= less;
      }
      let at = 0, end = head;
      while (at < here.length && end + size[at] <= room) end += size[at++];
      const left = Math.max(end, pad + size.slice(at).reduce((a, b) => a + b, 0)) - room;
      if (left < best.left) best = { at, off, left };
      if (left <= 0) break;
    }
    return best;
  };
  let p = plan(0);
  if (p.left > 0) { brand.classList.add('no-lbl'); p = plan(0); }
  if (p.left > 0) {
    compact();
    brand.classList.remove('no-lbl');
    p = plan(0);
    if (p.left > 0) { brand.classList.add('no-lbl'); p = plan(names.length); }
  }
  names.slice(0, p.off).forEach(({ b }) => b.classList.add('no-lbl'));
  split(p.at ? order.indexOf(here[p.at - 1]) + 1 : 0);
  second.hidden = p.at === here.length;
}

// ---------------------------------------------------------------------------  dragging a button of the two rows

function setupDrag(bar) {
  let drag = null;                                // { id, slot, x, y, pid, on, row, before }
  const mark = document.createElement('i'), ghost = document.createElement('div');
  mark.className = 'tb-mark';
  ghost.className = 'tb-ghost';
  const slots = (r) => shown[r].map(slotOf).filter(s => s?.offsetWidth);
  const stop = () => {
    if (drag?.on) { bar.classList.remove('tb-dragging'); drag.slot.classList.remove('tb-held'); mark.remove(); ghost.remove(); }
    drag = null;
  };
  // Puts the dragged button where the mark was. Then the rows are filled again, and the button may have gone to the other one: it changes place with the
  // buttons of the end of its row until it stays in the row where it was left
  const drop = ({ id, row, before }) => {
    if (before === id) return;                                           // (left where it was)
    const { hidden } = getOrder(), others = (r) => slots(r).map(idOf).filter(x => x !== id);
    const put = (next) => { const order = moveTool(shown.flat(), id, next); if (order.join() !== shown.flat().join()) setOrder({ order, hidden }); };
    const after = (x) => { const rest = shown.flat().filter(y => y !== id); return rest[rest.indexOf(x) + 1]; };
    const last = others(row).pop();
    put(before || (last ? after(last) : row ? '' : shown[0][0]));
    const ends = row ? others(1) : others(0).reverse();                    // the buttons it may change place with, the nearest first
    for (const x of ends) { if (shown[row].includes(id)) break; put(row ? after(x) : x); }
  };
  // the row under the mouse and the button the dragged one would come before (none: the end of the row)
  const aim = (e) => {
    const second = byId('barSecond'), line = second.getBoundingClientRect(), row = second.hidden || e.clientY < line.top ? 0 : 1, list = slots(row), own = bar.getBoundingClientRect();
    const next = list.find(s => { const b = s.getBoundingClientRect(); return e.clientX < b.left + b.width / 2; });
    const b = (next || list[list.length - 1])?.getBoundingClientRect(), box = byId(row ? 'barFlow' : 'barEdit').getBoundingClientRect();
    drag.row = row;
    drag.before = next ? idOf(next) : '';
    mark.style.left = `${(b ? (next ? b.left - 3 : b.right + 1) : box.left) - own.left}px`;
    mark.style.top = `${(b ? b.top : (row ? line.top : own.top) + 8) - own.top - 2}px`;
    mark.style.height = `${(b ? b.height : 28) + 4}px`;
    ghost.style.left = `${Math.min(e.clientX + 10, innerWidth - ghost.offsetWidth - EDGE)}px`;
    ghost.style.top = `${e.clientY + 12}px`;
  };
  bar.addEventListener('pointerdown', (e) => {
    if (!isRows() || e.button || e.target.closest('.popover')) return;
    // (the button under the mouse, and not e.target: Undo may be disabled)
    const slot = [0, 1].flatMap(slots).find(s => { const b = s.getBoundingClientRect(); return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom; });
    if (slot) drag = { id: idOf(slot), slot, x: e.clientX, y: e.clientY, pid: e.pointerId, on: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true;
      closePopovers();
      bar.classList.add('tb-dragging');
      drag.slot.classList.add('tb-held');
      ghost.innerHTML = `${icon(toolIcon(drag.id))}<span>${esc(toolName(drag.id))}</span>`;
      bar.append(mark, ghost);
      try { bar.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
    }
    aim(e);
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (drag.on) aim(e);
    const d = drag;
    stop();
    if (!d.on) return;
    // the click that comes with the end of the drag is not a press of the button
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
    drop(d);
  });
  window.addEventListener('pointercancel', stop);
  bar.addEventListener('dragstart', (e) => { if (drag) e.preventDefault(); });               // (the browser's own drag of a selected text)
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.on) { e.stopPropagation(); e.preventDefault(); stop(); } }, true);
}

// ---------------------------------------------------------------------------

export function setupTopbar() {
  const bar = $('.topbar');
  Object.keys(MENUS).forEach(setupMenu);
  document.addEventListener('click', closePopovers);
  $$('input[name="topbarDesign"]').forEach(r => r.addEventListener('change', () => { if (r.checked) { store.set('topbarDesign', r.value); applyTopbar(); } }));
  setupDrag(bar);
  applyTopbar();

  // Readjusts only when the window stops changing size (measuring the bar recalculates the page layout)
  let timer = 0;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(fitTopbar, 120); };
  window.addEventListener('resize', schedule);
  document.fonts?.ready?.then(schedule);
  // A name in the bar changed (World/Object, another language). What changes inside an open panel does not matter, and neither do the buttons that
  // change place nor the project's card, which keeps its width whatever its save state says
  const names = new MutationObserver((list) => {
    if (list.some(m => { const e = m.target.nodeType === 1 ? m.target : m.target.parentElement; return e?.closest('.btn') && !e.closest('.popover'); })) schedule();
  });
  ['barEdit', 'barMenus', 'barFile', 'barAway', 'barSecond', 'btnMode', 'btnProjects'].forEach(id => names.observe(byId(id), { subtree: true, characterData: true, childList: true }));
  const states = new MutationObserver(sync);
  for (const id of Object.keys(TOOLS)) states.observe(byId(id), { attributes: true, attributeFilter: ['aria-pressed'] });
  for (const s of ['#diagBadge', '#logBadge']) states.observe($(s), { attributes: true, childList: true, characterData: true, subtree: true });
  states.observe(byId('btnAbout'), { attributes: true, attributeFilter: ['class'] });
  // the project's card grows and shrinks with the project's name
  const box = $('.topbar .project-box');
  if (box) {
    let w = 0;
    watchSize(() => { if (box.offsetWidth !== w) { w = box.offsetWidth; schedule(); } }, box);
  }
  onLanguageChange(() => { if (open?.pop.classList.contains('tb-panel')) closePopovers(); schedule(); });
  schedule();
}
