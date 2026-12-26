// SPDX-License-Identifier: MPL-2.0
// The keyboard shortcuts: one table of actions with their default keys. Every key of the editor asks this table
// (matches(id, e)), so the user can change any of them in the Shortcuts window: press a key, see a conflict, restore the
// default (one or all), export and import the set as JSON. Only the changes are kept (store 'keymap').
// A key is written "Ctrl+Alt+Shift+K": letters follow the keyboard layout (the letter printed on the key), digits and
// the camera keys follow the place of the key, a symbol ("?") ignores Shift. The camera keys are held, not pressed:
// they go to the fly camera as key codes (editor/viewport.js setCameraKeys).
import { $, esc, store, toast } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { isTyping, setCameraKeys } from '../editor/viewport.js';

// ctx: where the key works. global: anywhere (even typing); map: the map with no window open; placing: while an item
// is being placed (comes before the map keys); measure: while the tape measure is on; camera: held to fly.
// free: Shift changes how the action works (finer step, the other way), so the key also works with Shift.
export const ACTIONS = [
  { id: 'cam.forward', group: 'Câmera', label: 'Andar para a frente', keys: ['W', 'ArrowUp'], ctx: 'camera' },
  { id: 'cam.back', group: 'Câmera', label: 'Andar para trás', keys: ['S', 'ArrowDown'], ctx: 'camera' },
  { id: 'cam.left', group: 'Câmera', label: 'Andar para a esquerda', keys: ['A', 'ArrowLeft'], ctx: 'camera' },
  { id: 'cam.right', group: 'Câmera', label: 'Andar para a direita', keys: ['D', 'ArrowRight'], ctx: 'camera' },
  { id: 'cam.up', group: 'Câmera', label: 'Subir', keys: ['E', 'Space'], ctx: 'camera' },
  { id: 'cam.down', group: 'Câmera', label: 'Descer', keys: ['Q', 'C'], ctx: 'camera' },
  { id: 'cam.fast', group: 'Câmera', label: 'Mais rápido (4 vezes), segurando', keys: ['Shift'], ctx: 'camera' },
  { id: 'cam.slow', group: 'Câmera', label: 'Mais devagar (um quarto), segurando', keys: ['Alt'], ctx: 'camera' },
  { id: 'view.focus', group: 'Câmera', label: 'Focar na seleção', keys: ['F'], ctx: 'map' },
  { id: 'goto', group: 'Câmera', label: 'Teleportar para uma coordenada', keys: ['Ctrl+G'], ctx: 'global' },

  { id: 'sel.all', group: 'Seleção e edição', label: 'Selecionar todos os itens do projeto', keys: ['Ctrl+A'], ctx: 'map' },
  { id: 'sel.clear', group: 'Seleção e edição', label: 'Limpar a seleção (ou cancelar a inserção)', keys: ['Esc'], ctx: 'map' },
  { id: 'mode.move', group: 'Seleção e edição', label: 'Mover', keys: ['G', '1'], ctx: 'map' },
  { id: 'mode.rotate', group: 'Seleção e edição', label: 'Girar', keys: ['R', '2'], ctx: 'map' },
  { id: 'mode.texture', group: 'Seleção e edição', label: 'Ferramenta Textura', keys: ['T', '3'], ctx: 'map' },
  { id: 'space.toggle', group: 'Seleção e edição', label: 'Eixos do mundo ou do objeto', keys: ['L'], ctx: 'map' },
  { id: 'sel.turn90', group: 'Seleção e edição', label: 'Girar 90° no eixo Z', keys: ['X'], ctx: 'map' },
  { id: 'sel.raise', group: 'Seleção e edição', label: 'Subir a seleção (Shift: passo fino)', keys: ['PageUp'], ctx: 'map', free: true },
  { id: 'sel.lower', group: 'Seleção e edição', label: 'Descer a seleção (Shift: passo fino)', keys: ['PageDown'], ctx: 'map', free: true },
  { id: 'sel.drop', group: 'Seleção e edição', label: 'Colocar na superfície', keys: ['End'], ctx: 'map' },
  { id: 'sel.follow', group: 'Seleção e edição', label: 'Acompanhar a superfície ao arrastar (ligar ou desligar)', keys: ['J'], ctx: 'map' },
  { id: 'sel.duplicate', group: 'Seleção e edição', label: 'Duplicar (de novo: repete o passo)', keys: ['Ctrl+D'], ctx: 'map' },
  { id: 'sel.copy', group: 'Seleção e edição', label: 'Copiar os itens selecionados', keys: ['Ctrl+C'], ctx: 'map' },
  { id: 'sel.paste', group: 'Seleção e edição', label: 'Colar: escolher onde (também em outro projeto)', keys: ['Ctrl+V'], ctx: 'map' },
  { id: 'sel.pasteAt', group: 'Seleção e edição', label: 'Colar onde o mouse está', keys: ['Ctrl+Shift+V'], ctx: 'map' },
  { id: 'sel.delete', group: 'Seleção e edição', label: 'Apagar a seleção', keys: ['Delete', 'Backspace'], ctx: 'map' },

  { id: 'list.hide', group: 'Lista do mapa', label: 'Esconder a seleção', keys: ['H'], ctx: 'map' },
  { id: 'list.isolate', group: 'Lista do mapa', label: 'Isolar a seleção', keys: ['Shift+H'], ctx: 'map' },
  { id: 'list.showAll', group: 'Lista do mapa', label: 'Mostrar tudo', keys: ['Alt+H'], ctx: 'map' },
  { id: 'list.findReplace', group: 'Lista do mapa', label: 'Localizar e substituir', keys: ['Ctrl+H'], ctx: 'global' },

  { id: 'place.turn', group: 'Ao posicionar', label: 'Girar 15° antes de soltar (Shift: o outro lado)', keys: ['R'], ctx: 'placing', free: true },
  { id: 'place.turn90', group: 'Ao posicionar', label: 'Girar 90° antes de soltar (Shift: o outro lado)', keys: ['X'], ctx: 'placing', free: true },

  { id: 'tool.measure', group: 'Ferramentas', label: 'Trena: ligar ou desligar', keys: ['M'], ctx: 'map' },
  { id: 'tool.measureUndo', group: 'Ferramentas', label: 'Trena: apagar o último ponto', keys: ['Backspace'], ctx: 'measure' },
  { id: 'tool.pivot', group: 'Ferramentas', label: 'Próximo ponto de giro', keys: ['P'], ctx: 'map' },
  { id: 'media.photo', group: 'Ferramentas', label: 'Foto rápida do mapa (sem a interface)', keys: ['F8'], ctx: 'map' },

  { id: 'test.walk', group: 'Testar no editor', label: 'Andar como jogador onde a câmera olha', keys: ['B'], ctx: 'map' },
  { id: 'test.free', group: 'Testar no editor', label: 'Durante o teste: câmera livre (de novo: o jogador aparece onde ela está)', keys: ['F7'], ctx: 'map' },
  { id: 'test.full', group: 'Testar no editor', label: 'Durante o teste: tela cheia', keys: ['F11'], ctx: 'map' },

  { id: 'undo', group: 'Projeto e interface', label: 'Desfazer', keys: ['Ctrl+Z'], ctx: 'map' },
  { id: 'redo', group: 'Projeto e interface', label: 'Refazer', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], ctx: 'map' },
  { id: 'save', group: 'Projeto e interface', label: 'Salvar agora', keys: ['Ctrl+S'], ctx: 'global' },
  { id: 'sidebars', group: 'Projeto e interface', label: 'Recolher ou abrir os menus laterais', keys: ['F10'], ctx: 'map' },
  { id: 'help', group: 'Projeto e interface', label: 'Janela de atalhos', keys: ['?'], ctx: 'map' },
];

// The mouse and the keys that belong to a window or a moment: listed, not changed
const FIXED = [
  { group: 'Câmera', keys: 'Botão direito + arrastar', label: 'Olhar em volta' },
  { group: 'Câmera', keys: 'Roda do mouse', label: 'Avançar e recuar (com o botão direito: velocidade)' },
  { group: 'Câmera', keys: 'Botão do meio + arrastar', label: 'Deslizar a câmera' },
  { group: 'Câmera', keys: 'Duplo clique', label: 'Focar na seleção' },
  { group: 'Seleção e edição', keys: 'Clique', label: 'Selecionar (Shift ou Ctrl soma, Alt: só a peça do grupo)' },
  { group: 'Seleção e edição', keys: 'Arrastar fora dos itens', label: 'Laço: seleciona os itens cercados (Shift ou Ctrl soma, Alt pega só objetos)' },
  { group: 'Seleção e edição', keys: 'Ctrl + Alt + arrastar', label: 'Laço: seleciona os prédios e objetos do mapa cercados (Shift soma)' },
  { group: 'Seleção e edição', keys: 'Ferramenta Textura + clique', label: 'Escolher o índice de material (Ctrl: somar ou tirar outro índice, Shift: somar outro objeto)' },
  { group: 'Seleção e edição', keys: 'Setas', label: 'Nas janelas de edição: mover o item selecionado (Shift: passo fino)' },
  { group: 'Ao posicionar', keys: 'Shift + clique', label: 'Soltar e continuar posicionando' },
  { group: 'Ao posicionar', keys: 'Botão direito', label: 'Cancelar inserção' },
  { group: 'Ferramentas', keys: 'Alt + roda do mouse', label: 'Pincel de objetos e Demolir: mudar o raio' },
  { group: 'Ferramentas', keys: 'Shift + arrastar', label: 'Pincel de objetos: apagar os da mistura' },
  { group: 'Ferramentas', keys: 'Esc', label: 'Terminar a trena, a escolha de um ponto ou o pincel de textura' },
  { group: 'Projeto e interface', keys: 'Esc', label: 'Fechar um menu aberto' },
  { group: 'Testar no editor', keys: 'W A S D / Setas', label: 'Andar para onde a câmera olha' },
  { group: 'Testar no editor', keys: 'Espaço', label: 'Correr mais rápido, segurando' },
  { group: 'Testar no editor', keys: 'Alt', label: 'Andar devagar, segurando' },
  { group: 'Testar no editor', keys: 'Shift', label: 'Pular e escalar' },
  { group: 'Testar no editor', keys: 'F / Enter', label: 'Entrar no veículo e sair dele' },
  { group: 'Testar no editor', keys: 'Mouse', label: 'Olhar em volta' },
  { group: 'Testar no editor', keys: 'Botão esquerdo', label: 'Atirar' },
  { group: 'Testar no editor', keys: 'Botão direito', label: 'Mirar' },
  { group: 'Testar no editor', keys: 'Roda do mouse / Q E', label: 'Trocar de arma' },
  { group: 'Testar no editor', keys: 'C', label: 'Agachar' },
  { group: 'Testar no editor', keys: 'V', label: 'Trocar a câmera' },
  { group: 'Testar no editor', keys: 'Esc', label: 'Soltar o mouse' },
];

const BY_ID = new Map(ACTIONS.map(a => [a.id, a]));
let custom = {};                      // id -> [keys], only the actions the user changed
let compiled = new Map();             // id -> [{ ctrl, alt, shift, key }]

// ------------------------------------------------------------------------------------------------ keys and events

const NAMED = { Escape: 'Esc', ' ': 'Space', Spacebar: 'Space', Del: 'Delete' };
const MODS = /^(?:Control|Alt|Shift|Meta|AltGraph|OS)$/;
const CAMERA_MODS = { ShiftLeft: 'Shift', ShiftRight: 'Shift', AltLeft: 'Alt', AltRight: 'Alt', ControlLeft: 'Ctrl', ControlRight: 'Ctrl' };

// The name of the key of an event (without the modifiers), or '' for a modifier alone
function keyOf(e) {
  if (!e.key || MODS.test(e.key)) return '';
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();                    // the letter of the layout
  if (/^Key[A-Z]$/.test(e.code || '')) return e.code.slice(3);                 // another alphabet: the place of the key
  const d = /^(?:Digit|Numpad)(\d)$/.exec(e.code || '');
  if (d) return d[1];
  if (NAMED[e.key]) return NAMED[e.key];
  if (e.key.length === 1) return e.key;                                        // a symbol: ? / . , ...
  return e.key;                                                                // F1..F12, PageUp, Delete, ArrowUp...
}
const isSymbol = (k) => k.length === 1 && !/^[A-Z0-9]$/.test(k);

function parse(combo) {
  const parts = String(combo).split('+');
  const key = parts.pop() || (combo.endsWith('+') ? '+' : '');
  const has = (m) => parts.includes(m);
  return { ctrl: has('Ctrl'), alt: has('Alt'), shift: has('Shift'), key };
}
function comboOf(e) {
  const key = keyOf(e);
  if (!key) return '';
  const ctrl = e.ctrlKey || e.metaKey;
  const parts = [];
  if (ctrl) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey && !isSymbol(key)) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

// The key name shown to the user
const SHOW = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Page Up', PageDown: 'Page Down', Delete: 'Delete', Backspace: 'Backspace', Space: 'Espaço' };
const keyName = (p) => (p === 'Space' ? t(SHOW.Space) : p === 'Ctrl' ? t('Ctrl') : SHOW[p] || p);   // (Strg on the German keyboard)
export const showKey = (combo) => String(combo).split('+').map(keyName).join(' + ').replace(/ \+ $/, ' + +');

export const keysOf = (id) => custom[id] || BY_ID.get(id)?.keys || [];
// A tooltip that ends with the key of an action, "Undo (Ctrl+Z)": with the key the user chose for it
export const withKey = (text, id) => {
  const key = keysOf(id)[0], base = String(text).replace(/\s*\([^()]*\)$/, '');
  return key ? `${base} (${showKey(key).replace(/ \+ /g, '+')})` : base;
};
// The tooltips of the page with a key (data-key: the action): they follow the keys of the user and the language
const HINTS = [...document.querySelectorAll('[data-key]')].map(el => ({ el, id: el.dataset.key, src: el.title }));
function syncHints() {
  for (const h of HINTS) {
    if (!custom[h.id] && !h.own) continue;
    h.own = true;
    h.el.title = withKey(t(h.src), h.id);
  }
}

function compile() {
  compiled = new Map(ACTIONS.filter(a => a.ctx !== 'camera').map(a => [a.id, keysOf(a.id).map(parse)]));
  const cam = {};
  for (const a of ACTIONS) if (a.ctx === 'camera') cam[a.id.slice(4)] = keysOf(a.id).flatMap(codesOf);
  setCameraKeys(cam);
}

// The key codes of a camera key: a letter or a digit is the place of the key, Shift and Alt are both sides of it
function codesOf(k) {
  if (/^[A-Z]$/.test(k)) return [k.replace(/^/, 'Key$&')];
  if (/^\d$/.test(k)) return ['Digit' + k, 'Numpad' + k];
  if (k === 'Shift') return ['ShiftLeft', 'ShiftRight'];
  if (k === 'Alt') return ['AltLeft'];
  if (k === 'Ctrl') return ['ControlLeft', 'ControlRight'];
  return [k];
}
// The name of a camera key from an event (the place of the key)
function cameraKeyOf(e) {
  if (CAMERA_MODS[e.code]) return CAMERA_MODS[e.code];
  if (/^Key[A-Z]$/.test(e.code || '')) return e.code.slice(3);
  const d = /^(?:Digit|Numpad)(\d)$/.exec(e.code || '');
  if (d) return d[1];
  return e.code || '';
}

// Whether the event is one of the keys of the action
export function matches(id, e) {
  const list = compiled.get(id);
  if (!list || !e.key) return false;
  const key = keyOf(e);
  if (!key) return false;
  const ctrl = e.ctrlKey || e.metaKey, free = BY_ID.get(id)?.free;
  return list.some(c => c.key === key && c.ctrl === ctrl && c.alt === e.altKey
    && (isSymbol(key) || c.shift === e.shiftKey || (free && !c.shift)));
}

// ------------------------------------------------------------------------------------------------ the user's set

function load() {
  const d = store.get('keymap', null);
  custom = {};
  if (d && typeof d === 'object') for (const [id, keys] of Object.entries(d)) {
    const clean = sanitize(id, keys);
    if (clean) custom[id] = clean;
  }
  compile();
  syncHints();
}
onLanguageChange(syncHints);
function save() {
  store.set('keymap', custom);
  compile();
  syncHints();
}
function sanitize(id, keys) {
  const a = BY_ID.get(id);
  if (!a || !Array.isArray(keys)) return null;
  const out = [...new Set(keys.filter(k => typeof k === 'string' && k && k.length <= 32).map(String))].slice(0, 3);
  if (a.ctx === 'camera' && out.some(k => k.includes('+') && k !== '+')) return null;
  return out;
}
function setKeys(id, keys) {
  const def = BY_ID.get(id).keys;
  if (keys.length === def.length && keys.every((k, i) => k === def[i])) delete custom[id];
  else custom[id] = keys;
}

// Two contexts that can see the same key press
function overlap(a, b) {
  if (a === 'global' || b === 'global') return true;
  if (a === b) return true;
  const pair = new Set([a, b]);
  return pair.has('camera') && (pair.has('map') || pair.has('placing') || pair.has('measure'));
}
// Whether key k of action b would go off with the key combo of action a
function clash(a, combo, b, k) {
  if (!overlap(a.ctx, b.ctx)) return false;
  if (k === combo) return true;
  // a camera key is held: it goes off with the map keys of the same key that have no Ctrl or Alt
  const c = parse(combo), d = parse(k);
  if (a.ctx === 'camera' && b.ctx !== 'camera') return d.key === c.key && !d.ctrl && !d.alt;
  if (b.ctx === 'camera' && a.ctx !== 'camera') return d.key === c.key && !c.ctrl && !c.alt;
  return false;
}
// The actions that already use this key where the action also works
function conflictsOf(id, combo) {
  const a = BY_ID.get(id);
  return ACTIONS.filter(b => b.id !== id && keysOf(b.id).some(k => clash(a, combo, b, k)));
}

// ------------------------------------------------------------------------------------------------ the Shortcuts window

let capture = null;                   // { id, index, btn } while waiting for a key
let query = '';

const groups = () => [...new Set(ACTIONS.map(a => a.group))];
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function rowHtml(a) {
  const keys = keysOf(a.id), changed = !!custom[a.id];
  const chips = keys.map((k, i) => `<span class="km-key"><button type="button" class="km-chip" data-km-set="${a.id}" data-km-i="${i}" title="Clique e aperte a nova tecla">${esc(showKey(k))}</button><button type="button" class="km-del" data-km-del="${a.id}" data-km-i="${i}" aria-label="Tirar esta tecla" title="Tirar esta tecla">×</button></span>`).join('');
  const add = keys.length < 3 ? `<button type="button" class="km-chip add" data-km-set="${a.id}" data-km-i="${keys.length}" title="Outra tecla para a mesma ação">+</button>` : '';
  return `<div class="km-row${changed ? ' changed' : ''}" data-km-row="${a.id}">
    <span class="km-label">${esc(a.label)}</span>
    <span class="km-keys">${chips || '<span class="km-none">Sem tecla</span>'}${add}</span>
    <button type="button" class="btn icon small km-reset" data-km-reset="${a.id}" title="Voltar à tecla padrão" aria-label="Voltar à tecla padrão" ${changed ? '' : 'disabled'}><svg><use href="#i-undo"/></svg></button>
  </div>`;
}

function render() {
  const box = $('#kmList');
  if (!box) return;
  const q = fold(query.trim());
  const hit = (...texts) => !q || texts.some(s => fold(t(s)).includes(q) || fold(s).includes(q));
  let html = '';
  for (const g of groups()) {
    const acts = ACTIONS.filter(a => a.group === g && hit(a.label, g, ...keysOf(a.id).map(showKey)));
    const fixed = FIXED.filter(f => f.group === g && hit(f.label, f.keys, g));
    if (!acts.length && !fixed.length) continue;
    html += `<section class="km-group"><h3>${esc(g)}</h3>${acts.map(rowHtml).join('')}${fixed.map(f => `<div class="km-row fixed"><span class="km-label">${esc(f.label)}</span><span class="km-keys"><span class="km-fixed">${esc(f.keys)}</span></span><span class="km-tag" title="O mouse e as teclas das janelas não mudam">Fixo</span></div>`).join('')}</section>`;
  }
  box.innerHTML = html || '<p class="km-empty">Nenhum atalho com esse nome.</p>';
  if (capture) markCapture();
}

function markCapture() {
  const btn = $(`[data-km-set="${capture.id}"][data-km-i="${capture.index}"]`, $('#kmList'));
  if (!btn) return;
  btn.classList.add('waiting');
  btn.textContent = t('Aperte uma tecla…');
  btn.focus({ preventScroll: true });
}

function stopCapture() {
  capture = null;
  $('#kmConflict').hidden = true;
  render();
}

function startCapture(id, index) {
  capture = { id, index };
  $('#kmConflict').hidden = true;
  render();
}

// A key pressed while waiting: Esc cancels, the camera takes keys alone (Shift, Alt included), the others a combination
function onCaptureKey(e) {
  if (!capture) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const a = BY_ID.get(capture.id);
  if (e.key === 'Escape' && !e.shiftKey && !e.ctrlKey && !e.altKey) { stopCapture(); return; }
  let combo;
  if (a.ctx === 'camera') {
    if (e.ctrlKey && !CAMERA_MODS[e.code]) return;
    combo = cameraKeyOf(e);
  } else {
    combo = comboOf(e);
  }
  if (!combo) return;                                      // a modifier alone: wait for the key
  if (a.ctx !== 'camera' && /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Tab)$/.test(combo)) return;
  const others = conflictsOf(capture.id, combo);
  if (others.length) {
    const box = $('#kmConflict');
    box.hidden = false;
    $('#kmConflictText').textContent = t('{0} já é a tecla de: {1}.', showKey(combo), others.map(o => `"${t(o.label)}"`).join(', '));
    box.dataset.combo = combo;
    box.dataset.others = others.map(o => o.id).join(' ');
    return;
  }
  apply(combo);
}

// The shortcuts for the control by AI: what there is, and new keys for one ([]: none, null: the ones it came with). Returns the labels of the actions that
// have one of these keys already, and then nothing changes, unless replace takes the key from them
export const shortcutList = () => ACTIONS.map(a => ({ id: a.id, label: a.label, group: a.group, keys: keysOf(a.id), own: !!custom[a.id] }));
export function setShortcut(id, keys, replace = false) {
  const a = BY_ID.get(id), clean = keys ? sanitize(id, keys) : a?.keys;
  if (!a || !clean || (keys && clean.length !== keys.length) || (a.ctx !== 'camera' && clean.some(k => !parse(k).key))) return null;
  const others = clean.map(k => [k, conflictsOf(id, k)]);
  if (!replace && others.some(o => o[1].length)) return others.flatMap(([k, list]) => list.map(o => `${k}: ${o.id}`));
  for (const [k, list] of others) for (const o of list) setKeys(o.id, keysOf(o.id).filter(x => !clash(a, k, o, x)));
  setKeys(id, [...clean]);
  save();
  if ($('#dlgHelp')?.open) render();
  return [];
}

function apply(combo, takeFrom = []) {
  const { id, index } = capture;
  const a = BY_ID.get(id);
  for (const o of takeFrom) if (BY_ID.has(o)) setKeys(o, keysOf(o).filter(k => !clash(a, combo, BY_ID.get(o), k)));
  const keys = [...keysOf(id)];
  keys[index] = combo;
  setKeys(id, [...new Set(keys.filter(Boolean))]);
  save();
  capture = null;
  $('#kmConflict').hidden = true;
  render();
}

function exportSet() {
  const all = {};
  for (const a of ACTIONS) all[a.id] = keysOf(a.id);
  const blob = new Blob([JSON.stringify({ app: 'SA Map Studio', type: 'shortcuts', version: 1, keys: all }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'sa-map-studio-shortcuts.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

// quiet: for js/ai/desk.js. Gives how many actions took keys
export async function importSet(file, quiet = false) {
  const tell = quiet ? () => {} : toast;
  let data;
  try { data = JSON.parse(await file.text()); } catch { tell('O arquivo não é um conjunto de atalhos', 'warn'); return 0; }
  const keys = data?.keys && typeof data.keys === 'object' ? data.keys : null;
  if (!keys) { tell('O arquivo não é um conjunto de atalhos', 'warn'); return 0; }
  // (a file with no action of the editor changes nothing)
  if (!Object.entries(keys).some(([id, list]) => sanitize(id, list))) { tell('O arquivo não é um conjunto de atalhos', 'warn'); return 0; }
  let n = 0;
  custom = {};
  for (const [id, list] of Object.entries(keys)) {
    const clean = sanitize(id, list);
    if (!clean) continue;
    setKeys(id, clean);
    n++;
  }
  save();
  render();
  tell(n === 1 ? 'Atalhos importados: 1 ação' : t('Atalhos importados: {0} ações', n));
  return n;
}

export function openShortcuts() {
  const dlg = $('#dlgHelp');
  if (!dlg) return;
  query = '';
  capture = null;
  const search = $('#kmSearch', dlg);
  if (search) search.value = '';
  $('#kmConflict', dlg).hidden = true;
  render();
  if (!dlg.open) dlg.showModal();
  search?.focus();
}

function setupWindow() {
  const dlg = $('#dlgHelp');
  if (!dlg) return;
  const list = $('#kmList', dlg);
  $('#kmSearch', dlg)?.addEventListener('input', (e) => { query = e.target.value; render(); });
  $('#kmSearch', dlg)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });   // Enter would close the window
  list.addEventListener('click', (e) => {
    const set = e.target.closest('[data-km-set]');
    if (set) { startCapture(set.dataset.kmSet, +set.dataset.kmI); return; }
    const del = e.target.closest('[data-km-del]');
    if (del) {
      const id = del.dataset.kmDel;
      setKeys(id, keysOf(id).filter((_, i) => i !== +del.dataset.kmI));
      save(); render(); return;
    }
    const reset = e.target.closest('[data-km-reset]');
    if (reset) { delete custom[reset.dataset.kmReset]; save(); render(); }
  });
  // the key is taken before anything else, so Esc cancels the wait instead of closing the window. (It was heard on the window only:
  // the list drawn again took the clicked button away, the focus went to the page and no key reached the window)
  window.addEventListener('keydown', (e) => { if (capture && dlg.open) onCaptureKey(e); }, true);
  dlg.addEventListener('cancel', (e) => { if (capture) e.preventDefault(); });
  dlg.addEventListener('close', () => { capture = null; });
  $('#kmReplace', dlg)?.addEventListener('click', () => {
    const box = $('#kmConflict', dlg);
    if (capture && box.dataset.combo) apply(box.dataset.combo, (box.dataset.others || '').split(' ').filter(Boolean));
  });
  $('#kmKeep', dlg)?.addEventListener('click', stopCapture);
  $('#kmResetAll', dlg)?.addEventListener('click', () => {
    if (!Object.keys(custom).length) { toast('Os atalhos já são os padrões'); return; }
    custom = {}; save(); render(); toast('Atalhos voltaram ao padrão');
  });
  $('#kmExport', dlg)?.addEventListener('click', exportSet);
  const file = $('#kmImportFile', dlg);
  $('#kmImport', dlg)?.addEventListener('click', () => file?.click());
  file?.addEventListener('change', () => { const f = file.files?.[0]; file.value = ''; if (f) importSet(f); });
}

export function setupKeymap() {
  load();
  setupWindow();
  $('#btnHelp')?.addEventListener('click', openShortcuts);
}

export { isTyping };
