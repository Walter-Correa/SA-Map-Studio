// SPDX-License-Identifier: MPL-2.0
// The Find and replace window (Project tab, beside the map list, and Ctrl+H): a search of models, textures, colors or texts of the
// project, only where the user wants (selection, layer, group or area). While the window is open the items that would change are
// counted, listed and lit on the map; Replace changes all of them as one step of the undo history (with the entrances, which are not
// items: Project.recordWhole). The search itself is editor/findReplace.js.
import * as THREE from 'three';
import { app, $, $$, esc, toast, plural, modelLabel } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { Project } from '../editor/project.js';
import { searchTypes, usedValues, findMatches, replaceIn, liftFor, rgbHex, hexRgb, MODEL_KINDS } from '../editor/findReplace.js';
import { idFits } from './inspector.js';
import { carColorHex } from '../world/vehicleMods.js';
import { openAreas } from './areaTool.js';
import { openSequence } from './seqPanel.js';
import { openRaces } from './raceDialog.js';
import { openDoor } from './doorDialog.js';
import { openVehicleColorPicker } from './palette.js';
import { numStep, bindNumSteps } from './numStep.js';
import { openScope, closeScope } from '../editor/undoScope.js';

const TYPE_NAMES = { model: 'Modelo', texture: 'Textura', color: 'Cor', carColor: 'Cor de veículo', text: 'Texto' };
const KIND_NAMES = { objects: 'Objetos', vehicles: 'Veículos', actors: 'Actors', pickups: 'Pickups' };
const WHERE = [['all', 'Todo o projeto'], ['selection', 'Só nos itens selecionados'], ['layer', 'Numa camada'], ['group', 'Num grupo'], ['area', 'Numa área']];
const MAX_ROWS = 200;
const isSp = () => (app.project?.mode || Project.defaultMode) === 'sp';

let dlg = null, timer = 0, busy = false;
const q = { type: 'model', kind: 'objects', from: null, to: null, fitHeight: true, find: '', repl: '', caseSens: false, whole: false };
const scope = { where: 'all', id: '' };
let res = { found: [], changing: [], ready: false, kept: 0 };
let texWord = '', texAsked = false;
const shown = () => (res.ready ? res.changing : res.found);
// An item found, or an entrance (doors: not an item of the project)
const itemOf = (m) => (m.kind === 'doors' ? (app.project.doors || []).find(d => d.uid === m.uid) : app.project.find(m.uid));
const ROW_KINDS = { objects: 'Objeto', vehicles: 'Veículo', actors: 'Actor', pickups: 'Pickup', labels: 'Texto 3D', textDraws: 'TextDraw', gangZones: 'GangZone',
  checkpoints: 'Checkpoint', areas: 'Área', races: 'Corrida', doors: 'Entrada', sequences: 'Sequência' };

// ---------------------------------------------------------------------------------------------- the items lit on the map
// One set of lines (the edges of the box of each item found), drawn over everything and pulsing while the window is open
const marks = {
  lines: null, beat: null,
  show(list) {
    this.clear();
    const box = new THREE.Box3(), pos = [], boxes = [];
    for (const m of list) {
      if (m.kind === 'doors') {                                    // an entrance: a box around each side that is set
        const d = itemOf(m);
        for (const s of [d?.out, d?.in]) if (s) boxes.push(new THREE.Box3(new THREE.Vector3(s.x - 1, s.y - 1, s.z - 1), new THREE.Vector3(s.x + 1, s.y + 1, s.z + 2)));
        continue;
      }
      // a race: its points
      const uids = m.kind === 'races' ? app.project.checkpoints.filter(c => c.route === m.uid).map(c => c.uid) : [m.uid];
      for (const u of uids) {
        const n = app.editor?.nodes.get(u);
        if (!n || !n.visible) continue;
        box.setFromObject(n);
        if (!box.isEmpty()) boxes.push(box.clone());
      }
    }
    for (const bx of boxes) {
      const a = bx.min, b = bx.max, c = [[a.x, a.y, a.z], [b.x, a.y, a.z], [b.x, b.y, a.z], [a.x, b.y, a.z], [a.x, a.y, b.z], [b.x, a.y, b.z], [b.x, b.y, b.z], [a.x, b.y, b.z]];
      for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) pos.push(...c[i], ...c[j]);
    }
    if (!pos.length || !app.vp) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false });
    this.lines = new THREE.LineSegments(geo, mat);
    this.lines.name = 'findMarks';
    this.lines.renderOrder = 1001;
    this.lines.userData.noPick = true;
    this.lines.raycast = () => {};
    app.vp.scene.add(this.lines);
    let time = 0;
    this.beat = (dt) => { time += dt; mat.opacity = 0.45 + 0.55 * Math.abs(Math.sin(time * 3)); };
    app.vp.frameCallbacks.push(this.beat);
    app.vp.requestRender();
  },
  clear() {
    if (this.beat) { const i = app.vp.frameCallbacks.indexOf(this.beat); if (i >= 0) app.vp.frameCallbacks.splice(i, 1); this.beat = null; }
    if (this.lines) { this.lines.parent?.remove(this.lines); this.lines.geometry.dispose(); this.lines.material.dispose(); this.lines = null; app.vp?.requestRender(); }
  },
};

// ---------------------------------------------------------------------------------------------- window
function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'dialog narrow docked-right fr-dock';
  dlg.id = 'dlgFindReplace';
  dlg.innerHTML = `<div class="dialog-body"><header class="dialog-head"><h2>${esc(t('Localizar e substituir'))}</h2>
    <button type="button" class="btn icon" data-fr="close" aria-label="${esc(t('Fechar'))}" title="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></header>
    <div id="frBody" class="fr-body"></div></div>`;
  document.body.appendChild(dlg);
  bindNumSteps(dlg);
  dlg.addEventListener('click', onClick);
  dlg.addEventListener('input', onInput);
  dlg.addEventListener('change', onInput);
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeFindReplace(); } });
  dlg.addEventListener('close', () => { closeScope('find'); marks.clear(); clearTimeout(timer); });
  app.on('project', () => { if (dlg.open) { resetFor(); render(); } });
  app.on('project-change', () => { if (dlg.open && !busy) later(); });
  app.editor.addEventListener('selection', () => { if (dlg.open && scope.where === 'selection') later(); });
  app.texlib?.addEventListener?.('indexed', () => { if (dlg.open && q.type === 'texture') render(); });
  onLanguageChange(() => { if (dlg.open) { dlg.querySelector('h2').textContent = t('Localizar e substituir'); render(); } });
}

export function closeFindReplace() { if (dlg?.open) dlg.close(); }

export function openFindReplace() {
  if (!app.project) return;
  if (!dlg) build();
  resetFor();
  document.getElementById('dlgRefImages')?.close();            // (the two windows sit at the same place)
  if (!dlg.open) dlg.show();
  openScope('find');
  render();
  dlg.querySelector('[data-fr-type].active')?.focus({ preventScroll: true });
}

// The search goes on making sense after a change of project or mode
function resetFor() {
  if (!searchTypes(isSp()).includes(q.type)) q.type = 'model';
  if (scope.where !== 'all' && scope.where !== 'selection' && !choicesOf(scope.where).some(c => c.id === scope.id)) scope.id = choicesOf(scope.where)[0]?.id || '';
}

const later = () => { clearTimeout(timer); timer = setTimeout(() => { render(); }, 150); };

// ---------------------------------------------------------------------------------------------- the parts of the window
function choicesOf(where) {
  const p = app.project;
  if (!p) return [];
  if (where === 'layer') return p.list.layers.map(l => ({ id: l.id, name: l.name }));
  if (where === 'area') return (p.areas || []).map(a => ({ id: a.uid, name: a.name }));
  if (where === 'group') {
    const seen = new Map();
    for (const k of MODEL_KINDS) for (const o of p[k] || []) if (o.group?.id && !seen.has(o.group.id)) seen.set(o.group.id, o.group.name || t('Grupo'));
    return [...seen].map(([id, name]) => ({ id, name }));
  }
  return [];
}

const opt = (value, label, on, attrs = '') => `<option value="${esc(value)}"${on ? ' selected' : ''}${attrs}>${esc(label)}</option>`;
const field = (label, inner, cls = '') => `<label class="field${cls ? ' ' + cls : ''}">${esc(label)}${inner}</label>`;

function modelName(kind, id) {
  if (kind === 'actors') return `Skin ${id}`;
  if (kind === 'pickups') return `${modelLabel(id)}`;
  return modelLabel(id);
}

function modelPart() {
  const used = usedValues(app.project, 'model', q.kind, isSp());
  if (!used.some(u => u.value === q.from)) q.from = used[0]?.value ?? null;
  const fits = Number.isInteger(q.to) && idFits(q.kind, q.to);
  const toName = !Number.isInteger(q.to) ? '' : fits ? modelName(q.kind, q.to) : t('Esse ID não serve para esse tipo de item');
  return field(t('Itens'), `<select data-fr-in="kind">${MODEL_KINDS.map(k => opt(k, t(KIND_NAMES[k]), k === q.kind)).join('')}</select>`)
    + field(t('Localizar'), used.length
      ? `<select data-fr-in="from" translate="no">${used.map(u => opt(u.value, `${modelName(q.kind, u.value)} · ${u.value} (${u.count})`, u.value === q.from)).join('')}</select>`
      : `<select disabled>${opt('', t('Nenhum no projeto'), true)}</select>`)
    + field(t('Trocar por (ID)'), numStep(`<input type="number" data-fr-in="to" min="0" max="30000" step="1" value="${Number.isInteger(q.to) ? q.to : ''}">`))
    + `<div class="fr-name${fits ? '' : ' bad'}" translate="no">${esc(toName)}</div>`
    + (q.kind === 'objects' ? `<label class="check" title="${esc(t('O objeto sobe ou desce para a base do modelo novo ficar onde estava a do antigo. Objetos presos a outro item ficam como estão'))}"><input type="checkbox" data-fr-in="fitHeight"${q.fitHeight ? ' checked' : ''}> ${esc(t('Ajustar a altura pela caixa do modelo novo'))}</label>` : '')
    + `<div class="pop-note plain">${esc(t('Posição e giro ficam. Texturas, cores e peças vão junto quando o modelo novo tem lugar para elas.'))}</div>`;
}

function texturePart() {
  const used = usedValues(app.project, 'texture', null, isSp());
  if (!used.some(u => u.value === q.from)) q.from = used[0]?.value ?? null;
  const lib = app.texlib;
  if (lib && lib.state === 'none' && !lib.items.length && !texAsked) { texAsked = true; lib.tryCache().then((ok) => { if (ok) render(); else lib.startIndex(); }); }
  const w = texWord.trim().toLowerCase();
  const found = w && lib?.items.length ? lib.items.filter(i => i.name.includes(w) || i.txd.includes(w) || (i.txd + '/' + i.name).includes(w)).slice(0, 40) : [];
  const to = q.to && typeof q.to === 'object' ? q.to : null;
  const wait = !lib?.items.length ? `<div class="pop-note plain">${esc(t('Lendo as texturas do jogo...'))}</div>` : '';
  const list = found.length
    ? `<div class="fr-texlist" role="listbox" aria-label="${esc(t('Texturas'))}">${found.map(i => `<button type="button" class="fr-tex${to && to.txd === i.txd && to.texture === i.name ? ' active' : ''}" data-fr-tex="${esc(i.key)}" translate="no"><b>${esc(i.name)}</b><small>${esc(i.txd)}</small></button>`).join('')}</div>`
    : w && lib?.items.length ? `<div class="pop-note plain">${esc(t('Nenhuma textura com esse nome.'))}</div>` : '';
  return field(t('Localizar'), used.length
    ? `<select data-fr-in="from" translate="no">${used.map(u => opt(u.value, `${u.texture} · ${u.txd} (${u.count})`, u.value === q.from)).join('')}</select>`
    : `<select disabled>${opt('', t('Nenhuma textura trocada no projeto'), true)}</select>`)
    + field(t('Trocar por'), `<input type="search" data-fr-in="texWord" value="${esc(texWord)}" placeholder="${esc(t('Nome da textura ou do TXD'))}" spellcheck="false">`)
    + wait + list
    + (to ? `<div class="fr-chosen" translate="no">${esc(to.texture)} · ${esc(to.txd)}</div>` : '')
    + `<div class="pop-note plain">${esc(t('Troca a textura em todos os índices dos objetos. A cor de cada troca fica.'))}</div>`;
}

function colorPart(car) {
  const used = usedValues(app.project, car ? 'carColor' : 'color', null, isSp());
  if (!used.some(u => u.value === q.from)) q.from = used[0]?.value ?? null;
  const swatch = (v) => (car ? carColorHex(v) : rgbHex(v));
  const chips = used.length
    ? `<div class="fr-colors" role="listbox" aria-label="${esc(t('Localizar'))}">${used.map(u => `<button type="button" class="fr-color${u.value === q.from ? ' active' : ''}" data-fr-from="${u.value}" aria-pressed="${u.value === q.from}" translate="no"><i style="background:${swatch(u.value)}"></i>${esc(car ? String(u.value) : rgbHex(u.value).toUpperCase())}<small>${u.count}</small></button>`).join('')}</div>`
    : `<div class="pop-note plain">${esc(car ? t('Nenhum veículo no projeto.') : t('Nenhuma cor no projeto.'))}</div>`;
  const to = car
    ? `<button type="button" class="btn small fr-carcolor" data-fr="carColor"${Number.isInteger(q.to) ? ' translate="no"' : ''}>${Number.isInteger(q.to) ? `<i style="background:${carColorHex(q.to)}"></i>${q.to}` : esc(t('Escolher a cor'))}</button>`
    : `<input type="color" data-fr-in="toColor" value="${rgbHex(Number.isInteger(q.to) ? q.to : q.from ?? 0xffffff)}" aria-label="${esc(t('Trocar por'))}">`;
  const where = car ? t('Troca a cor 1 e a cor 2 dos veículos.')
    : isSp() ? t('Troca a cor das texturas dos objetos. Cada uma fica com a transparência que tinha.')
      : t('Troca as cores dos materiais, Textos 3D, TextDraws e GangZones. Cada uma fica com a transparência que tinha.');
  return `<div class="field">${esc(t('Localizar'))}${chips}</div>` + `<div class="field">${esc(t('Trocar por'))}${to}</div>` + `<div class="pop-note plain">${esc(where)}</div>`;
}

function textPart() {
  return field(t('Localizar'), `<input type="text" data-fr-in="find" value="${esc(q.find)}" spellcheck="false">`)
    + field(t('Trocar por'), `<input type="text" data-fr-in="repl" value="${esc(q.repl)}" spellcheck="false">`)
    + `<label class="check"><input type="checkbox" data-fr-in="caseSens"${q.caseSens ? ' checked' : ''}> ${esc(t('Diferenciar maiúsculas e minúsculas'))}</label>`
    + `<label class="check"><input type="checkbox" data-fr-in="whole"${q.whole ? ' checked' : ''}> ${esc(t('Só o texto inteiro'))}</label>`
    + `<div class="pop-note plain">${esc(isSp() ? t('Procura nas mensagens e nos menus dos pickups e dos checkpoints, nas mensagens das áreas e nas sequências.')
      : t('Procura nos textos dos materiais, nos Textos 3D, nos TextDraws, nas mensagens das áreas, nos nomes das corridas, nos textos das entradas e nas sequências.'))}</div>`;
}

function wherePart() {
  const list = choicesOf(scope.where);
  const empty = { layer: 'Nenhuma camada no projeto', group: 'Nenhum grupo no projeto', area: 'Nenhuma área no projeto' }[scope.where];
  const second = scope.where === 'all' || scope.where === 'selection' ? ''
    : list.length ? `<select data-fr-in="whereId" aria-label="${esc(t(WHERE.find(w => w[0] === scope.where)[1]))}" translate="no">${list.map(c => opt(c.id, c.name, c.id === scope.id)).join('')}</select>`
      : `<select disabled>${opt('', t(empty), true)}</select>`;
  const sel = scope.where === 'selection' ? `<div class="pop-note plain">${esc(plural(app.editor.selection.length, 'item selecionado', 'itens selecionados'))}</div>` : '';
  return `<div class="field">${esc(t('Onde procurar'))}<select data-fr-in="where">${WHERE.map(([v, l]) => opt(v, t(l), v === scope.where)).join('')}</select>${second}</div>` + sel;
}

function itemName(kind, o) {
  const own = app.project.list.names.get(o.uid);
  if (own) return own;
  if (kind === 'actors') return `Skin ${o.skin ?? 0}`;
  if (kind === 'labels') return o.text || t('Texto 3D');
  if (kind === 'textDraws') return o.text || 'TextDraw';
  if (kind === 'gangZones') return o.name || 'GangZone';
  if (kind === 'sequences' || kind === 'areas' || kind === 'races' || kind === 'doors') return o.name;
  if (kind === 'checkpoints') return t('Checkpoint');
  return `${modelLabel(o.model)} · ${o.model}`;
}

function resultPart() {
  const p = app.project, list = shown(), n = list.length;
  const rows = list.slice(0, MAX_ROWS).map(m => {
    const o = itemOf(m);
    return o ? `<button type="button" class="fr-row" data-fr-uid="${esc(m.uid)}" data-fr-kind="${m.kind}" title="${esc(t('Selecionar e ir até o item'))}"><span translate="no">${esc(itemName(m.kind, o))}</span><small>${esc(t(ROW_KINDS[m.kind]))}</small></button>` : '';
  }).join('');
  const more = n > MAX_ROWS ? `<div class="pop-note plain">${esc(t('E mais {0}', (n - MAX_ROWS).toLocaleString()))}</div>` : '';
  const head = res.ready ? (n ? plural(n, 'item muda', 'itens mudam') : t('Nenhum item muda'))
    : n ? plural(n, 'item encontrado', 'itens encontrados') : t('Nenhum item encontrado');
  const note = n && !res.ready ? t('Escolha pelo que trocar.') : n ? t('Os itens que mudam piscam em amarelo no mapa.') : '';
  const kept = res.ready && res.kept ? plural(res.kept, 'peça feita por uma ferramenta de construção fica como está: mude-a na própria ferramenta.', 'peças feitas por uma ferramenta de construção ficam como estão: mude-as na própria ferramenta.') : '';
  return `<div class="fr-result"><div class="fr-count${n && res.ready ? ' on' : ''}">${esc(head)}</div>${note ? `<div class="pop-note plain">${esc(note)}</div>` : ''}${kept ? `<div class="pop-note">${esc(kept)}</div>` : ''}<div class="fr-rows">${rows}</div>${more}</div>`;
}

// ---------------------------------------------------------------------------------------------- render
function compute() {
  res = app.project ? findMatches(app.project, q, { ...scope, selection: app.editor.selection }, isSp()) : { found: [], changing: [], ready: false, kept: 0 };
  // an ID that this kind of item can not have: nothing changes yet (the name under the field says why)
  if (q.type === 'model' && Number.isInteger(q.to) && !idFits(q.kind, q.to)) res = { ...res, ready: false, changing: [] };
}

function render() {
  const box = dlg?.querySelector('#frBody');
  if (!box || !dlg.open || !app.project) return;
  const types = searchTypes(isSp());
  const part = q.type === 'model' ? modelPart() : q.type === 'texture' ? texturePart() : q.type === 'text' ? textPart() : colorPart(q.type === 'carColor');
  compute();
  const focus = document.activeElement && dlg.contains(document.activeElement) ? document.activeElement.dataset.frIn : null;
  const caret = focus && document.activeElement.selectionStart;
  box.innerHTML = `<div class="seg fr-types" role="tablist">${types.map(k => `<button type="button" class="seg-btn${k === q.type ? ' active' : ''}" role="tab" aria-selected="${k === q.type}" data-fr-type="${k}">${esc(t(TYPE_NAMES[k]))}</button>`).join('')}</div>
    <div class="fr-part">${part}</div><div class="fr-part">${wherePart()}</div>${resultPart()}
    <div class="fr-acts"><button type="button" class="btn primary" data-fr="apply"${res.ready && res.changing.length ? '' : ' disabled'}>${esc(t('Substituir'))}</button></div>`;
  if (focus) {
    const el = box.querySelector(`[data-fr-in="${focus}"]`);
    if (el) { el.focus({ preventScroll: true }); if (typeof caret === 'number' && el.setSelectionRange && el.type !== 'number' && el.type !== 'color') el.setSelectionRange(caret, caret); }
  }
  marks.show(shown());
}

// ---------------------------------------------------------------------------------------------- events
function onInput(e) {
  const el = e.target.closest('[data-fr-in]');
  if (!el) return;
  const k = el.dataset.frIn, typing = e.type === 'input' && (el.type === 'text' || el.type === 'search');
  if (k === 'kind') { q.kind = el.value; q.from = null; q.to = null; }
  else if (k === 'from') q.from = q.type === 'texture' ? el.value : parseInt(el.value, 10);
  else if (k === 'to') { const v = parseInt(el.value, 10); q.to = Number.isFinite(v) ? v : null; if (e.type === 'input') { later(); return; } }
  else if (k === 'fitHeight' || k === 'caseSens' || k === 'whole') q[k] = el.checked;
  else if (k === 'find' || k === 'repl') { q[k] = el.value; if (typing) { later(); return; } }
  else if (k === 'texWord') { texWord = el.value; if (typing) { later(); return; } }
  else if (k === 'toColor') { if (e.type !== 'change') return; q.to = hexRgb(el.value); }
  else if (k === 'where') { scope.where = el.value; scope.id = choicesOf(scope.where)[0]?.id || ''; }
  else if (k === 'whereId') scope.id = el.value;
  if (e.type === 'change' || !typing) render();
}

function onClick(e) {
  const b = e.target.closest('[data-fr], [data-fr-type], [data-fr-from], [data-fr-tex], [data-fr-uid]');
  if (!b) return;
  if (b.dataset.frType) {
    if (q.type === b.dataset.frType) return;
    q.type = b.dataset.frType; q.from = null; q.to = null;
    render();
    return;
  }
  if (b.dataset.frFrom !== undefined) { q.from = parseInt(b.dataset.frFrom, 10); render(); return; }
  if (b.dataset.frTex) {
    const i = app.texlib.items.find(x => x.key === b.dataset.frTex);
    if (i) q.to = { model: i.model ?? -1, txd: i.txd, texture: i.name };
    render();
    return;
  }
  if (b.dataset.frUid) {
    // a sequence, a race and an entrance are no items of the map: their window opens on them
    const kind = b.dataset.frKind;
    if (kind === 'sequences') { openSequence(b.dataset.frUid); openAreas('seq'); return; }
    if (kind === 'races') { openRaces(b.dataset.frUid); return; }
    if (kind === 'doors') { openDoor(b.dataset.frUid); return; }
    app.editor.select([b.dataset.frUid]); app.editor.focusSelection(); return;
  }
  const act = b.dataset.fr;
  if (act === 'close') closeFindReplace();
  else if (act === 'apply') apply();
  else if (act === 'carColor') openVehicleColorPicker(b, { value: q.to, max: isSp() ? 126 : 255, onSelect: (id) => { q.to = id; document.querySelectorAll('.veh-color-popover').forEach(x => x.remove()); render(); } });
}

// ---------------------------------------------------------------------------------------------- replace
async function apply() {
  const p = app.project;
  if (busy || !p) return;
  compute();
  if (!res.ready || !res.changing.length) return;
  busy = true;
  const btn = dlg.querySelector('[data-fr="apply"]');
  if (btn) btn.disabled = true;
  try {
    const ctx = {};
    if (q.type === 'model') {
      if (!idFits(q.kind, q.to)) { toast(t('Esse ID não serve para esse tipo de item'), 'warn'); return; }
      const [slots, from, to] = await Promise.all([
        q.kind === 'objects' ? app.models.slots(q.to).catch(() => null) : null,
        q.kind === 'objects' && q.fitHeight ? Promise.resolve(app.models.getModel(q.from)).catch(() => null) : null,
        Promise.resolve(app.models.getModel(q.to)).catch(() => null),
      ]);
      if (q.kind === 'objects') {
        ctx.slots = slots && app.models.ready.get(q.to) ? slots.length : null;
        if (q.fitHeight) ctx.lift = liftFor(from?.userData?.box, to?.userData?.box);
      }
      compute();                                   // (the project may have changed while the models were read)
    }
    const list = res.changing.slice(), n = list.length;
    if (!n) return;
    const doors = list.filter(m => m.kind === 'doors');
    if (doors.length) {
      // the entrances are not items: they go into the same step as the items (one Ctrl+Z brings all of it back)
      const uids = list.filter(m => m.kind !== 'doors').map(m => m.uid), before = uids.map(u => p.snapshot(u));
      const extras = p.snapshotExtras(), meta = p.metaFields();
      for (const u of uids) { const o = p.find(u); if (o) replaceIn(p.kindOf(u), o, q, ctx); }
      for (const m of doors) { const d = itemOf(m); if (d) replaceIn('doors', d, q, ctx); }
      p.recordWhole(t('Localizar e substituir'), before, uids.map(u => p.snapshot(u)), extras, meta);
    } else p.updateItems(t('Localizar e substituir'), list.map(m => m.uid), (o) => replaceIn(p.kindOf(o.uid), o, q, ctx));
    app.editor.syncAll();
    // what was put in is what the window finds now (the items just changed are shown), and the next replacement is chosen again
    if (q.type === 'texture') q.from = (String(q.to.txd) + '/' + String(q.to.texture)).toLowerCase();
    else if (q.type !== 'text') q.from = q.to;
    if (q.type !== 'text') q.to = null;
    toast(plural(n, 'item trocado', 'itens trocados'));
  } finally {
    busy = false;
    render();
  }
}
