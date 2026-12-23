// SPDX-License-Identifier: MPL-2.0
// The map list (left panel, Project tab): every item of the project in a tree by kind and group, by layer or by model,
// with search, names of the list's own and the count of each model. The eye hides an item in the editor only; the lock
// makes a click and the selection loop go through it. Named layers, and whole categories, can be hidden or locked.
// Nothing of it changes the export: it is kept in Project.list (editor/mapList.js) and saved with the project.
import { app, $, $$, esc, fmt, store, toast, modelLabel, showConfirm, showPrompt } from './common.js';
import { waterBox } from '../editor/waterModel.js';
import { t } from './i18n.js';
import { isText } from '../editor/materials.js';
import { Project } from '../editor/project.js';
import { MAP_KINDS, categoryOf, nextName } from '../editor/mapList.js';
import { builtKind, renameBuilt } from '../editor/builtNames.js';
import { goodName } from './builtList.js';
import { openGangZoneDialog } from './gangzoneDialog.js';
import { openTextDrawEditor } from './textdrawEditor.js';
import { racePointName } from './raceDialog.js';
import { SHAPE_NAMES } from './areaPanel.js';

// The categories, in the order of the list. sp / mp: only in that mode (the rest has no equivalent there)
const CATS = [
  { id: 'vehicles', kind: 'vehicles', title: 'Veículos', icon: 'i-car', empty: 'Nenhum veículo.' },
  { id: 'doors', title: 'Entradas e saídas', icon: 'i-pin', empty: 'Nenhuma entrada criada ainda.' },
  { id: 'spawns', kind: 'spawns', title: 'Local de spawn', icon: 'i-flag', empty: 'Crie um em Mundo.', sp: true },
  { id: 'actors', kind: 'actors', title: 'Actors', icon: 'i-actor', empty: 'Nenhum actor criado.' },
  { id: 'labels', kind: 'labels', title: 'Textos 3D', icon: 'i-text3d', empty: 'Nenhum texto 3D criado.', mp: true },
  { id: 'pickups', kind: 'pickups', title: 'Pickups', icon: 'i-diamond', empty: 'Nenhum pickup criado.' },
  { id: 'checkpoints', kind: 'checkpoints', title: 'Checkpoints', icon: 'i-flag', empty: 'Nenhum checkpoint criado.' },
  { id: 'mapIcons', kind: 'mapIcons', title: 'MapIcons', icon: 'i-pin', empty: 'Nenhum mapicon criado.' },
  { id: 'areas', kind: 'areas', title: 'Áreas', icon: 'i-area', empty: 'Nenhuma área. Crie em Áreas, na barra de cima.' },
  { id: 'bounds', kind: 'bounds', title: 'Limites do mundo', icon: 'i-bounds', empty: 'Nenhum limite. Crie em Áreas, na aba Limites do mundo.', mp: true },
  { id: 'gangZones', kind: 'gangZones', title: 'GangZones', icon: 'i-map', empty: 'Nenhuma gangzone criada.', mp: true },
  { id: 'textDraws', kind: 'textDraws', title: 'TextDraws', icon: 'i-text', empty: 'Nenhum textdraw criado.', mp: true },
  { id: 'objects', kind: 'objects', title: 'Objetos', icon: 'i-cube', empty: 'Nenhum objeto padrão.' },
  { id: 'objectsTex', kind: 'objects', title: 'Texturizações', icon: 'i-image', empty: 'Nenhum objeto texturizado.' },
  { id: 'objectsText', kind: 'objects', title: 'Texto em objetos', icon: 'i-text', empty: 'Nenhum objeto com texto.', mp: true },
  { id: 'removed', kind: 'removed', title: 'Objetos removidos', icon: 'i-demolish', empty: 'Clique num objeto do mapa e use "Remover objeto".' },
  { id: 'vegRemoved', kind: 'vegRemoved', title: 'Vegetação removida', icon: 'i-map', empty: 'Ligue Mostrar vegetação do terreno e clique num arbusto (na grama, com Alt).', sp: true },
  { id: 'waters', kind: 'waters', title: 'Água', icon: 'i-water', empty: 'Crie lagos ou mude a água do jogo em Água, na barra de cima.', sp: true },
];
const VIEWS = ['kind', 'layer', 'model'];
const isSp = () => Project.defaultMode === 'sp';
const catsHere = () => CATS.filter(c => !(c.sp && !isSp()) && !(c.mp && isSp()));
const onMap = (kind) => MAP_KINDS.includes(kind);

let view = 'kind';
let collapsed = new Set();      // keys of closed branches: cat:<id>, g:<group>, l:<layer>, m:<model>; groups and models start closed
let opened = new Set();         // groups and models opened by the user
let lastHtml = null;
let fromList = false;           // the selection came from a click in the list (no scrolling to it)

const list = () => app.project.list;

// A branch draws this many rows, and as many more at each "Mostrar mais": thousands of items would be hundreds of thousands of elements in the page.
// The selected ones further down come after the button
const ROWS = 300, PICKED = 60;
const more = new Map();                 // branch -> how many rows it shows
function rowsOf(key, rows, sel, draw = ([k, o]) => itemRow(k, o, sel), picked = ([, o]) => sel.has(o.uid)) {
  const n = more.get(key) || ROWS;
  if (rows.length <= n) return rows.map(draw).join('');
  return rows.slice(0, n).map(draw).join('')
    + `<button type="button" class="btn small block" data-ml-more="${esc(key)}">${esc(t('Mostrar mais ({0})', rows.length - n))}</button>`
    + rows.slice(n).filter(picked).slice(0, PICKED).map(draw).join('');
}
// The list changed: saved with the project (a step of the undo history: Project.touch), and the map follows it
function changed() {
  app.project.touch('list');
  app.editor.applyListView();
  app.emit('map-list');
  render();
}

// ------------------------------------------------------------------------------------------------ items

function itemLabel(kind, o) {
  let name = modelLabel(o.model), id = o.model;
  if (kind === 'actors') { name = `Skin ${o.skin}`; id = o.skin; }
  else if (kind === 'labels') { name = o.text || 'Texto 3D'; id = (o.drawDist || 50) + 'm'; }
  else if (kind === 'pickups') { name = `Pickup #${o.model}`; id = `Tipo ${o.type || 1}`; }
  else if (kind === 'checkpoints') { name = racePointName(o) || (o.cpKind === 'race' ? `Race CP (Tipo ${o.type ?? 0})` : 'Checkpoint'); id = `R ${o.size ?? 4}`; }
  else if (kind === 'mapIcons') { name = `MapIcon #${o.type ?? 0}`; id = `Estilo ${o.style ?? 0}`; }
  else if (kind === 'spawns') { name = 'Local de spawn'; id = `${Math.round(o.rz || 0)}°`; }
  else if (kind === 'areas') { name = o.name; id = t(SHAPE_NAMES[o.shape]); }
  else if (kind === 'bounds') { name = o.name; id = `${fmt(o.sx, 0)} x ${fmt(o.sy, 0)}`; }
  else if (kind === 'gangZones') { name = o.name || 'GangZone'; id = `${o.minx},${o.miny}`; }
  else if (kind === 'textDraws') { name = o.text || 'TextDraw'; id = `Font ${o.font ?? 1}`; }
  else if (kind === 'removed') { name = modelLabel(o.model); id = o.model; }
  else if (kind === 'waters') { name = o.gone ? t('Água do jogo apagada') : o.of ? t('Água do jogo') : t('Lago'); id = 'Z ' + fmt(waterBox(o).z, 1); }
  return [String(name), id];
}

function matcher(q) {
  if (!q) return () => true;
  return (kind, o) => {
    const [name, id] = itemLabel(kind, o);
    const own = list().names.get(o.uid) || '';
    return String(o.model ?? o.skin ?? '').startsWith(q) || String(id).toLowerCase().startsWith(q) || name.toLowerCase().includes(q) ||
      own.toLowerCase().includes(q) || String(o.comment || '').toLowerCase().includes(q) || String(o.group?.name || '').toLowerCase().includes(q);
  };
}

const svg = (id) => `<svg><use href="#${id}"/></svg>`;
function eyeBtn(attr, hidden, title) {
  return `<button type="button" class="btn icon ml-eye${hidden ? ' on' : ''}" ${attr} aria-pressed="${hidden}" title="${title}" aria-label="${title}">${svg(hidden ? 'i-eye-off' : 'i-eye')}</button>`;
}
function lockBtn(attr, locked, title) {
  return `<button type="button" class="btn icon ml-lock${locked ? ' on' : ''}" ${attr} aria-pressed="${locked}" title="${title}" aria-label="${title}">${svg(locked ? 'i-lock' : 'i-unlock')}</button>`;
}

function itemRow(kind, o, sel) {
  const L = list();
  const [label, id] = itemLabel(kind, o);
  const own = L.names.get(o.uid);
  const cat = categoryOf(kind, o);
  // (an attached object is hidden and locked with the item it hangs on)
  const hidden = onMap(kind) && app.editor.listHidden(app.project, kind, o), locked = onMap(kind) && app.editor.listLockedItem(app.project, kind, o);
  const extra = kind === 'removed'
    ? `<button type="button" class="btn icon" data-restore="${o.uid}" title="Restaurar objeto" aria-label="Restaurar">${svg('i-restore')}</button>`
    : kind === 'waters' && o.of ? `<button type="button" class="btn icon" data-restore-water="${o.uid}" title="Voltar à água do jogo" aria-label="Voltar à água do jogo">${svg('i-restore')}</button>`
    : `<button type="button" class="btn icon" data-del="${o.uid}" title="Apagar" aria-label="Apagar">${svg('i-trash')}</button>`;
  const mats = kind === 'objects' && o.materials?.length ? `<span class="ol-tag" title="${t('{0} trocas de material', o.materials.length)}">${o.materials.some(isText) ? 'Aa' : '◧'} ${o.materials.length}</span>` : '';
  const cmt = o.comment && kind !== 'gangZones' ? `<span class="ol-comment" title="${esc(o.comment)}">// ${esc(o.comment)}</span>` : '';
  const vis = onMap(kind)
    ? eyeBtn(`data-eye="${o.uid}"`, L.hidden.has(o.uid), L.hidden.has(o.uid) ? 'Mostrar no editor' : 'Esconder no editor') +
      lockBtn(`data-lock="${o.uid}"`, L.locked.has(o.uid), L.locked.has(o.uid) ? 'Destravar' : 'Travar: o clique e o laço não pegam o item')
    : '';
  const cls = `ol-item${sel.has(o.uid) ? ' active' : ''}${hidden ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}`;
  const nameEl = own
    ? `<span class="ol-name own" data-rename="${o.uid}" title="${esc(label)}" translate="no">${esc(own)}</span>`
    : `<span class="ol-name" data-rename="${o.uid}">${esc(label)}</span>`;
  return `<div class="${cls}" data-uid="${o.uid}" data-kind="${kind}"${onMap(kind) ? ' draggable="true"' : ''}>${nameEl}${cmt}${mats}<span class="ol-id">${esc(id)}</span>${vis}${extra}</div>`;
}

// The items of a category, as [kind, item]
function itemsOf(c, p = app.project) {
  const ord = (arr) => (app.outlineInverted ? [...(arr || [])].reverse() : (arr || []));
  if (c.id.startsWith('objects')) return ord(p.objects).filter(o => categoryOf('objects', o) === c.id).map(o => ['objects', o]);
  return c.kind ? ord(p[c.kind]).map(o => [c.kind, o]) : [];
}

// ------------------------------------------------------------------------------------------------ views

function caret(key, open) {
  return `<button type="button" class="ml-caret${open ? ' open' : ''}" data-toggle="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Recolher' : 'Abrir'}"></button>`;
}
const isOpen = (key, q, byDefault = true) => !!q || (byDefault ? !collapsed.has(key) : opened.has(key));

function catHead(c, count) {
  const L = list();
  const key = 'cat:' + c.id;
  let tools = '';
  if (c.kind && onMap(c.kind)) {
    const h = L.hiddenCats.has(c.id), k = L.lockedCats.has(c.id);
    tools = eyeBtn(`data-cat-eye="${c.id}"`, h, h ? 'Mostrar a categoria' : 'Esconder a categoria inteira') +
      lockBtn(`data-cat-lock="${c.id}"`, k, k ? 'Destravar a categoria' : 'Travar a categoria inteira');
  }
  return `<div class="ol-head">${caret(key, !collapsed.has(key))}${svg(c.icon)}<span class="ml-title">${c.title}</span> <span class="count">${count}</span>${tools}</div>`;
}

function groupBlock(gid, rows, sel, q) {
  const L = list();
  const name = rows[0][1].group?.name || 'Grupo';
  const uids = rows.map(([, o]) => o.uid);
  const allHidden = uids.every(u => L.hidden.has(u)), allLocked = uids.every(u => L.locked.has(u));
  const open = isOpen('g:' + gid, q, false);
  const active = uids.some(u => sel.has(u));
  const body = open ? rowsOf('g:' + gid, rows, sel) : '';
  return `<div class="ml-grp"><div class="ml-grp-head${active ? ' has-active' : ''}" data-group="${esc(gid)}">${caret('g:' + gid, open)}${svg('i-layers')}
    <span class="ol-name" data-rename-group="${esc(gid)}" translate="no">${esc(name)}</span><span class="count">${rows.length}</span>
    ${eyeBtn(`data-grp-eye="${esc(gid)}"`, allHidden, allHidden ? 'Mostrar o grupo' : 'Esconder o grupo')}${lockBtn(`data-grp-lock="${esc(gid)}"`, allLocked, allLocked ? 'Destravar o grupo' : 'Travar o grupo')}</div>
    <div class="ml-children">${body}</div></div>`;
}

// Rows of items, the objects of one group gathered under it
function rowsWithGroups(key, rows, sel, q) {
  const groups = new Map(), out = [];
  for (const r of rows) {
    const g = r[1].group?.id;
    if (!g) { out.push(r); continue; }
    if (!groups.has(g)) { groups.set(g, []); out.push(['group', g]); }
    groups.get(g).push(r);
  }
  return rowsOf(key, out, sel, ([k, o]) => (k === 'group' ? groupBlock(o, groups.get(o), sel, q) : itemRow(k, o, sel)),
    ([k, o]) => (k === 'group' ? groups.get(o).some(([, x]) => sel.has(x.uid)) : sel.has(o.uid)));
}

function doorRows(q) {
  const all = app.project.doors || [];
  return all.filter(d => !q || d.name.toLowerCase().includes(q)).map(d =>
    `<div class="ol-item" data-door="${d.uid}"><span class="ol-name" translate="no">${esc(d.name)}</span><span class="ol-id">${d.interior}</span><button type="button" class="btn icon" data-door-del="${d.uid}" title="Apagar" aria-label="Apagar">${svg('i-trash')}</button></div>`).join('');
}

function vegRows(q) {
  return (app.project.vegRemoved || []).filter(r => !q || r.model.includes(q) || r.colFile.includes(q)).map(r =>
    `<div class="ol-item" data-uid="${r.uid}" data-kind="vegRemoved"><span class="ol-name">${esc(r.model)}</span><span class="ol-veg-col" title="${esc(r.colFile)}">${esc(r.colFile)}</span><span class="ol-id">${r.faces.length}x</span><button type="button" class="btn icon" data-restore-veg="${r.uid}" title="Restaurar vegetação" aria-label="Restaurar">${svg('i-restore')}</button></div>`).join('');
}

function kindView(q, sel) {
  const match = matcher(q);
  return catsHere().map(c => {
    const key = 'cat:' + c.id, open = isOpen(key, '', true);
    let rows = '', count = 0;
    if (c.id === 'doors') { count = (app.project.doors || []).length; rows = doorRows(q); }
    else if (c.id === 'vegRemoved') { count = (app.project.vegRemoved || []).length; rows = vegRows(q); }
    else {
      const all = itemsOf(c);
      count = all.length;
      const shown = open ? all.filter(([k, o]) => match(k, o)) : [];
      rows = c.id.startsWith('objects') ? rowsWithGroups(key, shown, sel, q) : rowsOf(key, shown, sel);
    }
    const empty = rows ? '' : `<div class="ol-empty">${q ? 'Nada encontrado.' : c.empty}</div>`;
    return `<div class="ol-group">${catHead(c, count)}${open ? rows + empty : ''}</div>`;
  }).join('');
}

// Every item drawn on the map, as [kind, item]
function mapItems() {
  const p = app.project, out = [];
  for (const k of MAP_KINDS) {
    if (isSp() ? k === 'labels' || k === 'bounds' : k === 'waters') continue;
    for (const o of p[k] || []) out.push([k, o]);
  }
  return app.outlineInverted ? out.reverse() : out;
}

function layerView(q, sel) {
  const L = list(), match = matcher(q);
  const items = mapItems().filter(([k, o]) => match(k, o));
  const block = (l) => {
    const key = 'l:' + (l?.id || '-');
    const mine = items.filter(([, o]) => (L.layerOf.get(o.uid) || null) === (l?.id || null));
    const total = mapItems().filter(([, o]) => (L.layerOf.get(o.uid) || null) === (l?.id || null)).length;
    const open = isOpen(key, q, true);
    const put = `<button type="button" class="btn icon" data-layer-put="${l?.id || ''}" title="${l ? 'Pôr os itens selecionados nesta camada' : 'Tirar os itens selecionados das camadas'}" aria-label="Pôr a seleção aqui">${svg('i-in')}</button>`;
    const tools = l
      ? eyeBtn(`data-layer-eye="${l.id}"`, l.hidden, l.hidden ? 'Mostrar a camada' : 'Esconder a camada') +
        lockBtn(`data-layer-lock="${l.id}"`, l.locked, l.locked ? 'Destravar a camada' : 'Travar a camada') +
        `<button type="button" class="btn icon" data-layer-del="${l.id}" title="Apagar a camada (os itens ficam no projeto)" aria-label="Apagar a camada">${svg('i-trash')}</button>`
      : '';
    const title = l ? `<span class="ol-name" data-rename-layer="${l.id}" translate="no">${esc(l.name)}</span>` : '<span class="ol-name">Sem camada</span>';
    const rows = open ? rowsOf(key, mine, sel) || `<div class="ol-empty">${q ? 'Nada encontrado.' : 'Nenhum item. Selecione itens e use o botão desta camada, ou arraste as linhas para cá.'}</div>` : '';
    return `<div class="ol-group ml-layer${l?.hidden ? ' is-hidden' : ''}"><div class="ol-head ml-layer-head" data-layer="${l?.id || ''}">${caret(key, open)}${svg('i-layers')}${title} <span class="count">${total}</span>${put}${tools}</div>${rows}</div>`;
  };
  const hint = L.layers.length ? '' : '<div class="ol-empty">Crie uma camada no botão + acima para juntar itens com um nome, e esconder ou travar todos de uma vez.</div>';
  return hint + L.layers.map(block).join('') + block(null);
}

function modelView(q, sel) {
  const match = matcher(q);
  const byModel = new Map();
  for (const [k, o] of mapItems()) {
    const id = k === 'actors' ? o.skin : o.model;
    if (id === undefined || !['objects', 'vehicles', 'pickups', 'actors'].includes(k)) continue;
    const key = `${k}:${id}`;
    if (!byModel.has(key)) byModel.set(key, { kind: k, id, rows: [] });
    byModel.get(key).rows.push([k, o]);
  }
  const groups = [...byModel.values()]
    .map(g => ({ ...g, shown: g.rows.filter(([k, o]) => match(k, o)) }))
    .filter(g => g.shown.length || (q && (String(g.id).startsWith(q) || modelLabel(g.id).toLowerCase().includes(q))))
    .sort((a, b) => b.rows.length - a.rows.length || a.id - b.id);
  const head = `<div class="ml-models-note">${byModel.size === 1 ? t('Um modelo') : t('{0} modelos diferentes', byModel.size)}</div>`;
  if (!groups.length) return head + `<div class="ol-empty">${q ? 'Nada encontrado.' : 'Nenhum item no mapa.'}</div>`;
  return head + groups.map(g => {
    const key = `m:${g.kind}:${g.id}`, open = isOpen(key, '', false);
    const name = g.kind === 'actors' ? `Skin ${g.id}` : modelLabel(g.id);
    const active = g.rows.some(([, o]) => sel.has(o.uid));
    return `<div class="ml-grp"><div class="ml-grp-head ml-model${active ? ' has-active' : ''}" data-model="${esc(key)}" title="Clique: seleciona todos os itens deste modelo">${caret(key, open)}
      <span class="ol-name">${esc(name)}</span><span class="ol-id" translate="no">${g.id}</span><span class="count">${g.rows.length}</span></div>
      <div class="ml-children">${open ? rowsOf(key, g.shown.length ? g.shown : g.rows, sel) : ''}</div></div>`;
  }).join('');
}

// ------------------------------------------------------------------------------------------------ render

export function renderMapList() { render(); }

function render() {
  const host = $('#outline');
  if (!host || !app.project) return;
  const q = ($('#outlineSearch')?.value || '').trim().toLowerCase();
  const sel = new Set(app.editor.selection);
  const html = view === 'layer' ? layerView(q, sel) : view === 'model' ? modelView(q, sel) : kindView(q, sel);
  // most changes (a move, a turn) do not change the list: the page is only rebuilt when it does
  if (html !== lastHtml) {
    host.innerHTML = html;
    lastHtml = html;
    if (!fromList) host.querySelector('.ol-item.active, .has-active')?.scrollIntoView({ block: 'nearest' });
  }
  fromList = false;
  $$('[data-ml-view]').forEach(b => { b.classList.toggle('active', b.dataset.mlView === view); b.setAttribute('aria-pressed', String(b.dataset.mlView === view)); });
  const L = list();
  $('#btnMlShowAll')?.classList.toggle('on', L.anyHidden);
  const p = app.project;
  const count = ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'gangZones', 'textDraws', 'doors', 'removed', 'areas']
    .reduce((n, k) => n + (p[k]?.length || 0), 0) + (isSp() ? (p.vegRemoved?.length || 0) + p.waters.length : p.bounds.length);
  const c = $('#outlineCount');
  if (c) c.textContent = count;
}

// ------------------------------------------------------------------------------------------------ actions

// Hides (or shows) items one by one
function setHidden(uids, on) {
  const L = list();
  for (const u of uids) on ? L.hidden.add(u) : L.hidden.delete(u);
  changed();
}

export function hideSelection() {
  const ed = app.editor;
  const uids = ed.selection.filter(u => onMap(ed.kindOf(u)) && ed.findProjectOf(u) === app.project);
  if (!uids.length) { toast('Selecione os itens a esconder', 'warn'); return; }
  setHidden(uids, true);
  toast(uids.length === 1 ? 'Item escondido no editor' : t('{0} itens escondidos no editor', uids.length));
}

// Hides every item of the map but the selected ones
export function isolateSelection() {
  const ed = app.editor;
  const keep = new Set(ed.selection);
  if (!keep.size) { toast('Selecione os itens que devem ficar à vista', 'warn'); return; }
  // what is attached to a kept item stays with it (and what it hangs on, else it would be hidden with that one)
  const items = mapItems().map(([, o]) => o);
  for (let grew = true; grew;) {
    grew = false;
    for (const o of items) {
      const to = o.attach?.to;
      if (to && keep.has(to) && !keep.has(o.uid)) { keep.add(o.uid); grew = true; }
      if (to && keep.has(o.uid) && !keep.has(to)) { keep.add(to); grew = true; }
    }
  }
  const others = items.map(o => o.uid).filter(u => !keep.has(u));
  if (!others.length) { toast('Não há outros itens para esconder', 'warn'); return; }
  setHidden(others, true);
  toast(others.length === 1 ? 'Só a seleção à vista (um item escondido)' : t('Só a seleção à vista ({0} itens escondidos)', others.length));
}

export function showAll() {
  const L = list();
  if (!L.anyHidden) { toast('Nada está escondido'); return; }
  L.showAll();
  changed();
  toast('Tudo à vista de novo');
}

function toggleSet(set, key) { set.has(key) ? set.delete(key) : set.add(key); }

async function renameItem(el, current, save) {
  // edited in place: Enter saves, Esc gives up, an empty name goes back to the usual one
  const inp = document.createElement('input');
  inp.className = 'ml-rename';
  inp.value = current;
  inp.maxLength = 60;
  inp.spellcheck = false;
  inp.setAttribute('translate', 'no');
  el.replaceWith(inp);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    if (ok && inp.value.trim() !== current) save(inp.value.trim());
    lastHtml = null;
    render();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', (e) => e.stopPropagation());
}

function renameGroup(gid, name) {
  if (!name) return;
  // (something made in Montar: its name is the one of its models too)
  if (builtKind(app.project.objects.find(o => o.group?.id === gid)?.group)) { const ok = goodName(app.project, name, gid); if (ok) renameBuilt(app.project, gid, ok); return; }
  const uids = app.project.objects.filter(o => o.group?.id === gid).map(o => o.uid);
  app.project.updateItems('Renomear grupo', uids, (o) => { o.group = { ...o.group, name: name.slice(0, 60) }; });
}

async function newLayer() {
  const L = list();
  const n = nextName(L.layers.map(l => l.name), t('Camada {0}', '\u0001'));
  const name = await showPrompt({ title: 'Nova camada', desc: 'O nome da camada (só no editor; não muda a exportação).', value: t('Camada {0}', n) });
  if (name === null || name === undefined) return;
  const l = L.addLayer(String(name).trim() || t('Camada {0}', n));
  const sel = app.editor.selection.filter(u => onMap(app.editor.kindOf(u)) && app.project.find(u));
  if (sel.length) L.moveToLayer(sel, l.id);
  view = 'layer';
  store.set('mlView', view);
  changed();
  toast(sel.length > 1 ? t('Camada criada com {0} itens selecionados', sel.length) : sel.length ? 'Camada criada com o item selecionado' : 'Camada criada');
}

function selectUids(uids, add, focus = true) {
  const ed = app.editor;
  fromList = true;
  ed.select(uids, add);
  if (focus && uids.some(u => ed.nodes.has(u))) ed.focusSelection();
}

function onClick(e) {
  const ed = app.editor, project = app.project, L = list();
  const b = (sel) => e.target.closest(sel);
  let el;
  if ((el = b('[data-toggle]'))) {
    const key = el.dataset.toggle;
    const byDefaultOpen = key.startsWith('cat:') || key.startsWith('l:');
    if (byDefaultOpen) toggleSet(collapsed, key); else toggleSet(opened, key);
    store.set('mlCollapsed', [...collapsed]);
    lastHtml = null; render();
    return;
  }
  if ((el = b('[data-ml-more]'))) { const k = el.dataset.mlMore; more.set(k, (more.get(k) || ROWS) + ROWS); fromList = true; render(); return; }
  if ((el = b('[data-eye]'))) { toggleSet(L.hidden, el.dataset.eye); changed(); return; }
  if ((el = b('[data-lock]'))) { toggleSet(L.locked, el.dataset.lock); changed(); return; }
  if ((el = b('[data-cat-eye]'))) { toggleSet(L.hiddenCats, el.dataset.catEye); changed(); return; }
  if ((el = b('[data-cat-lock]'))) { toggleSet(L.lockedCats, el.dataset.catLock); changed(); return; }
  if ((el = b('[data-grp-eye]')) || (el = b('[data-grp-lock]'))) {
    const gid = el.dataset.grpEye || el.dataset.grpLock, set = el.dataset.grpEye ? L.hidden : L.locked;
    const uids = project.objects.filter(o => o.group?.id === gid).map(o => o.uid);
    const all = uids.every(u => set.has(u));
    for (const u of uids) all ? set.delete(u) : set.add(u);
    changed();
    return;
  }
  if ((el = b('[data-layer-eye]'))) { const l = L.layers.find(x => x.id === el.dataset.layerEye); if (l) { l.hidden = !l.hidden; changed(); } return; }
  if ((el = b('[data-layer-lock]'))) { const l = L.layers.find(x => x.id === el.dataset.layerLock); if (l) { l.locked = !l.locked; changed(); } return; }
  if ((el = b('[data-layer-put]'))) {
    const uids = ed.selection.filter(u => onMap(ed.kindOf(u)) && project.find(u));
    if (!uids.length) { toast('Selecione no mapa os itens a pôr na camada', 'warn'); return; }
    L.moveToLayer(uids, el.dataset.layerPut || null);
    changed();
    return;
  }
  if ((el = b('[data-layer-del]'))) {
    const l = L.layers.find(x => x.id === el.dataset.layerDel);
    if (!l) return;
    showConfirm(t('Apagar a camada "{0}"? Os itens dela ficam no projeto, sem camada.', l.name), { confirmText: 'Apagar camada' }).then(ok => { if (ok) { L.removeLayer(l.id); changed(); } });
    return;
  }
  if ((el = b('[data-door-del]'))) { app.emit('door-delete', el.dataset.doorDel); return; }
  if ((el = b('[data-door]'))) { app.emit('door-select', el.dataset.door); return; }
  // Any kind (labels, pickups, zones...) is deleted the same way: one undo step, and the project is saved
  if ((el = b('[data-del]'))) {
    if (onMap(ed.kindOf(el.dataset.del)) && ed.listBlocked(el.dataset.del)) { toast('Item escondido ou travado na lista do mapa: mostre ou destrave antes de apagar.', 'warn', 4000); return; }
    project.deleteItems('Apagar', [el.dataset.del]);
    return;
  }
  if ((el = b('[data-restore]'))) { ed.restoreRemoved([el.dataset.restore]); toast('Objeto restaurado'); return; }
  if ((el = b('[data-restore-water]'))) { project.deleteItems('Voltar à água do jogo', [el.dataset.restoreWater]); toast('Água do jogo restaurada'); return; }
  if ((el = b('[data-restore-veg]'))) { ed.restoreVegRemoved([el.dataset.restoreVeg]); toast('Vegetação restaurada'); return; }
  if ((el = b('[data-model]'))) {
    const [kind, id] = el.dataset.model.split(':');
    const uids = mapItems().filter(([k, o]) => k === kind && String(k === 'actors' ? o.skin : o.model) === id).map(([, o]) => o.uid);
    selectUids(uids.filter(u => !ed.isItemHidden(u)), e.shiftKey || e.ctrlKey);
    return;
  }
  if ((el = b('[data-group]'))) {
    const uids = project.objects.filter(o => o.group?.id === el.dataset.group).map(o => o.uid);
    selectUids(uids, e.shiftKey || e.ctrlKey);
    return;
  }
  const it = b('.ol-item');
  if (!it || !it.dataset.uid) return;
  const kind = it.dataset.kind, uid = it.dataset.uid;
  if (kind === 'gangZones') { openGangZoneDialog(); return; }
  if (kind === 'textDraws') { openTextDrawEditor(); return; }
  if (kind === 'removed' || kind === 'vegRemoved') {
    const r = project.find(uid);
    if (r) ed.goTo(r.x - 30, r.y - 30, r.z + 25, Math.PI / 4);
    return;
  }
  if (kind === 'waters') { app.emit('water-select', uid); return; }
  selectUids([uid], e.shiftKey || e.ctrlKey);
}

function onDblClick(e) {
  const L = list();
  let el;
  if ((el = e.target.closest('[data-rename]'))) {
    const uid = el.dataset.rename, p = app.project, o = p.find(uid);
    if (!o || !onMap(p.kindOf(uid))) { if (e.target.closest('.ol-item')) app.editor.focusSelection(); return; }
    renameItem(el, L.names.get(uid) || '', (v) => { L.rename(uid, v); changed(); });
    return;
  }
  if ((el = e.target.closest('[data-rename-group]'))) { const gid = el.dataset.renameGroup; renameItem(el, el.textContent, (v) => renameGroup(gid, v)); return; }
  if ((el = e.target.closest('[data-rename-layer]'))) {
    const l = L.layers.find(x => x.id === el.dataset.renameLayer);
    if (l) renameItem(el, l.name, (v) => { if (v) { l.name = v.slice(0, 60); changed(); } });
    return;
  }
  if (e.target.closest('.ol-item[data-uid]')) app.editor.focusSelection();
}

// Rows dragged onto a layer go into it (the whole selection when the row dragged is selected)
function bindDrag(host) {
  host.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('.ol-item[draggable="true"]');
    if (!row) return;
    const uid = row.dataset.uid, sel = app.editor.selection;
    const uids = sel.includes(uid) ? sel : [uid];
    e.dataTransfer.setData('text/x-sams-uids', JSON.stringify(uids));
    e.dataTransfer.effectAllowed = 'move';
  });
  host.addEventListener('dragover', (e) => {
    const head = e.target.closest('.ml-layer-head');
    if (!head || !e.dataTransfer.types.includes('text/x-sams-uids')) return;
    e.preventDefault();
    $$('.ml-layer-head.drop', host).forEach(h => h !== head && h.classList.remove('drop'));
    head.classList.add('drop');
  });
  host.addEventListener('dragleave', (e) => e.target.closest?.('.ml-layer-head')?.classList.remove('drop'));
  host.addEventListener('drop', (e) => {
    const head = e.target.closest('.ml-layer-head');
    if (!head) return;
    e.preventDefault();
    head.classList.remove('drop');
    let uids = [];
    try { uids = JSON.parse(e.dataTransfer.getData('text/x-sams-uids') || '[]'); } catch (_) {}
    uids = uids.filter(u => app.project.find(u));
    if (!uids.length) return;
    list().moveToLayer(uids, head.dataset.layer || null);
    changed();
  });
}

// ------------------------------------------------------------------------------------------------ setup

// A click on the padlock drawn over a locked item: what locks it is unlocked (the item, its layer or its category; for an attached
// object, the item it hangs on), and the toast says what
function unlockItem(uid) {
  const p = app.editor.findProjectOf(uid) || app.project, L = p.list, said = [];   // (it may be of a project shown along with the open one)
  for (let u = uid, n = 0; u && n < 16; n++) {
    const o = p.find(u);
    if (!o) break;
    const kind = p.kindOf(u), cat = categoryOf(kind, o), layer = L.layer(u);
    if (L.locked.delete(u)) said.push(t('Item destravado'));
    if (layer?.locked) { layer.locked = false; said.push(t('Camada destravada: {0}', layer.name)); }
    if (L.lockedCats.delete(cat)) said.push(t('Categoria destravada: {0}', t(CATS.find(c => c.id === cat)?.title || cat)));
    u = o.attach?.to;
  }
  if (!said.length) return;
  if (p !== app.project) p.touch('list');
  changed();
  toast(said.join(' · '));
}

export function setupMapList() {
  app.editor.unlockHook = unlockItem;
  view = VIEWS.includes(store.get('mlView', 'kind')) ? store.get('mlView', 'kind') : 'kind';
  collapsed = new Set(store.get('mlCollapsed', []));
  const host = $('#outline');
  const bar = document.createElement('div');
  bar.className = 'ml-bar';
  bar.innerHTML = `<div class="seg ml-views" role="group" aria-label="Organizar a lista">
      <button type="button" class="btn seg-btn" data-ml-view="kind" title="Por tipo, com os objetos de cada grupo juntos">Tipos</button>
      <button type="button" class="btn seg-btn" data-ml-view="layer" title="Por camada: grupos de itens com nome, que se escondem ou travam juntos">Camadas</button>
      <button type="button" class="btn seg-btn" data-ml-view="model" title="Quantos itens de cada modelo; o clique seleciona todos">Modelos</button>
    </div>
    <button type="button" class="btn icon small" id="btnMlNewLayer" title="Nova camada (com os itens selecionados)" aria-label="Nova camada">${svg('i-plus')}</button>
    <button type="button" class="btn icon small" id="btnMlShowAll" title="Mostrar tudo o que a lista escondeu" aria-label="Mostrar tudo">${svg('i-eye')}</button>`;
  host.parentElement.insertBefore(bar, host.previousElementSibling?.classList.contains('outline-actions') ? host.previousElementSibling : host);
  bar.addEventListener('click', (e) => {
    const v = e.target.closest('[data-ml-view]');
    if (v) { view = v.dataset.mlView; store.set('mlView', view); lastHtml = null; render(); return; }
    if (e.target.closest('#btnMlNewLayer')) newLayer();
    if (e.target.closest('#btnMlShowAll')) showAll();
  });
  host.addEventListener('click', onClick);
  host.addEventListener('dblclick', onDblClick);
  bindDrag(host);
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(render, 60); };
  $('#outlineSearch')?.addEventListener('input', render);
  app.editor.addEventListener('selection', later);
  app.on('project-change', later);
  app.on('project', () => { lastHtml = null; more.clear(); render(); app.editor.applyListView(); });
  render();
}
