// SPDX-License-Identifier: MPL-2.0
// Reference points: named points of the editor (not of a project: the same ones in Multiplayer and Singleplayer), kept
// in the settings of the editor. They are managed in Go to > Reference points (made from a typed coordinate, a click on
// the 3D map or a click on the map of San Andreas), drawn on the 3D map with their region, and serve as a place to go to,
// a turning point (Origin menu) and a target of Align. They never go into an export. Every change the user makes to them
// (create, rename, move, color, hide, order, delete) is a step of the undo/redo of the open project.
import * as THREE from 'three';
import { app, $, esc, fmt, store, toast, showPrompt, showConfirm, parseCoords } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { nextName } from '../editor/mapList.js';
import { zoneLabel, onZonesReady } from '../editor/zones.js';
import { setGotoMapPins, openGotoMap } from './gotoMap.js';

const KEY = 'refPoints', MIGRATED = 'refPointsMigrated';
const COLORS = ['#ffd34d', '#4dc3ff', '#ff6b6b', '#7ee07e', '#c58cff', '#ff9f43'];
const HEX = /^#[0-9a-f]{6}$/i;
const r4 = (v) => Math.round(+v * 10000) / 10000;
const newId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const svg = (id) => `<svg><use href="#${id}"/></svg>`;

function clean(r) {
  if (!r || typeof r !== 'object' || ![r.x, r.y, r.z].every(v => v !== null && v !== '' && Number.isFinite(+v))) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : newId(),
    name: String(r.name ?? '').trim().slice(0, 40) || t('Ponto {0}', 1),
    x: r4(r.x), y: r4(r.y), z: r4(r.z),
    color: HEX.test(r.color) ? r.color.toLowerCase() : COLORS[0],
    hidden: !!r.hidden,
  };
}
const loaded = store.get(KEY, []);
let points = (Array.isArray(loaded) ? loaded : []).map(clean).filter(Boolean);

export const refPoints = () => points;
export const refPoint = (id) => points.find(r => r.id === id) || null;
function save() {
  store.set(KEY, points);
  app.emit('ref-points');
}
// The camera goes to the point (a little behind it, looking at it, as Go to does)
export const goToRef = (r) => app.emit('teleport', { x: r.x, y: r.y, z: r.z });

// ------------------------------------------------------------------------------------------------ undo and redo

// The points live in the settings of the editor, not in a project: a change goes into the undo/redo of the open project as a
// step of its own, with the whole list before and after it. When the project undoes or redoes that step, the list comes back.
const watched = new WeakSet();
function watch(p) {
  if (watched.has(p)) return;
  watched.add(p);
  p.on((ch) => {
    const op = ch?.type === 'undo' ? p.redoStack.at(-1) : ch?.type === 'redo' ? p.undoStack.at(-1) : null;
    if (op?.refPoints) restore(op.refPoints[ch.type === 'undo' ? 'before' : 'after']);
  });
}
function restore(json) {
  points = JSON.parse(json).map(clean).filter(Boolean);
  if (form?.id && !refPoint(form.id)) form = null;
  renaming = null;
  save();
}
// before: JSON of the list before the change (the change is already made)
function record(label, before) {
  save();
  const after = JSON.stringify(points), p = app.project;
  if (before === after || !p?.undoStack || !p.on) return;
  watch(p);
  // (newer than every step of the open projects: the undo button takes the newest step of all of them)
  const all = [p, ...[...(app.editor?.extraProjects?.values?.() || [])].map(e => e?.project)].filter(q => q?.undoStack);
  const top = Math.max(0, ...all.flatMap(q => [...q.undoStack, ...q.redoStack].map(o => Math.max(o._seq || 0, o._redoSeq || 0))));
  p.pushStep({ label, before: [], after: [], refPoints: { before, after }, _seq: top + 0.001 });
  app.emit('project-change', { type: 'ref-points', uids: [] });
}
const snap = () => JSON.stringify(points);

// ------------------------------------------------------------------------------------------------ the points of projects

// The points older versions kept in the project come to the editor once (a point deleted here does not come back)
function migrate() {
  const L = app.project?.list;
  if (!L?.refs?.length) return;
  const done = new Set(store.get(MIGRATED, []));
  let n = 0;
  for (const old of L.refs) {
    if (done.has(old.id)) continue;
    done.add(old.id);
    const r = clean({ ...old, color: COLORS[points.length % COLORS.length] });
    if (!r) continue;
    if (refPoint(r.id)) r.id = newId();
    points.push(r);
    n++;
  }
  L.refs = [];                                 // the project saves no points any more
  store.set(MIGRATED, [...done].slice(-500));
  if (n) { save(); toast(n === 1 ? t('Um ponto de referência do projeto passou para o Ir para') : t('{0} pontos de referência do projeto passaram para o Ir para', n), 'ok', 5000); }
}

// ------------------------------------------------------------------------------------------------ making and moving

async function create(p) {
  const n = nextName(points.map(r => r.name), t('Ponto {0}', '\u0001'));
  const v = await showPrompt({ title: 'Novo ponto de referência', desc: 'Um nome para o ponto.', value: t('Ponto {0}', n) });
  if (v === null || v === undefined) return null;
  return add(String(v).trim() || t('Ponto {0}', n), p);
}
export function add(name, p, color = '') {
  const r = clean({ id: newId(), name, x: p.x, y: p.y, z: p.z, color: HEX.test(color) ? color : COLORS[points.length % COLORS.length] });
  const before = snap();
  points.push(r);
  record('Criar ponto de referência', before);
  toast(t('Ponto de referência "{0}" criado', r.name));
  return r;
}
// before: the list before the move, when the point already went there (dragged on the 3D map)
function moveTo(r, p, before = snap()) {
  r.x = r4(p.x); r.y = r4(p.y); r.z = r4(p.z);
  record('Mudar o lugar do ponto de referência', before);
  toast(t('O ponto "{0}" mudou de lugar', r.name));
}
async function remove(r) {
  const ok = await showConfirm(t('Apagar o ponto de referência "{0}"?', r.name), { confirmText: 'Apagar', danger: true });
  if (ok && refPoint(r.id)) takeOff(r);
}
export function takeOff(r) {
  const before = snap();
  points = points.filter(x => x.id !== r.id);
  if (form?.id === r.id) form = null;
  record('Apagar ponto de referência', before);
  toast(t('Ponto "{0}" apagado', r.name));
}
// Another name, color or place, shown or hidden: one step for all that changes at once
export function changeRef(r, set) {
  const before = snap();
  Object.assign(r, clean({ ...r, ...set, id: r.id }));
  record('Mudar o ponto de referência', before);
}
// Hidden from the 3D map by the button of its tag (it shows again from the list of Go to > Reference points)
function hideRef(r) {
  const before = snap();
  r.hidden = true;
  record('Esconder ponto de referência', before);
  toast(t('Ponto "{0}" escondido. Para mostrar de novo: Ir para > Pontos de referência', r.name), 'ok', 5000);
}
// The point goes before (or after) another one of the list
function reorder(id, targetId, after) {
  const r = refPoint(id), to = refPoint(targetId);
  if (!r || !to || r === to) return;
  const before = snap(), list = points.filter(x => x !== r);
  list.splice(list.indexOf(to) + (after ? 1 : 0), 0, r);
  points = list;
  record('Mudar a ordem dos pontos de referência', before);
}

let cancelPick = null;
// A click on the 3D map gives the point (Esc gives up and runs back)
function pickIn3D(then, back) {
  const ed = app.editor;
  cancelPick?.();
  const prev = ed.clickHook;
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    off();
    toast('Escolha do ponto cancelada');
    back?.();
  };
  const off = () => {
    window.removeEventListener('keydown', onKey, true);
    if (ed.clickHook === hook) ed.clickHook = prev;
    cancelPick = null;
  };
  const hook = (pt) => { off(); then({ x: pt.x, y: pt.y, z: pt.z }); return true; };
  ed.clickHook = hook;
  window.addEventListener('keydown', onKey, true);
  cancelPick = off;
  toast('Clique no mapa 3D para marcar o ponto (Esc cancela)', 'ok', 4000);
}
// A click on the map of San Andreas: the camera goes there and the point is the ground (or the water) it lands on
function pickOnMap(then, back) {
  openGotoMap(({ x, y }) => {
    app.emit('teleport', { x, y, z: null, interior: 0, water: true, done: (zz) => then({ x, y, z: zz }) });
  }, back, { pins: false });
}

// ------------------------------------------------------------------------------------------------ Go to > Reference points

let panel = null, hooks = { close() {}, reopen() {} };
let form = null;                 // null, or { id: the point being moved (null: a new one), coords: the typed coordinate is open }
let query = '';
let renaming = null;             // the id of the point whose name is being typed in its own row
let shownIds = [];               // the points the list shows (the search may hide some): the arrows move among them
let dragId = null;               // the point whose row is being dragged to another place of the list

function formHtml() {
  const f = form || { id: null, coords: false };
  const r = f.id ? refPoint(f.id) : null;
  const title = r ? esc(t('Mudar o lugar de "{0}"', r.name)) : 'Novo ponto de referência';
  const how = `<div class="ref-how">
      <button type="button" class="btn small${f.coords ? ' active' : ''}" data-ref-how="coords" title="Digite o X, o Y e o Z do ponto"><svg><use href="#i-edit"/></svg>Digitar a coordenada</button>
      <button type="button" class="btn small" data-ref-how="click" title="O ponto fica onde você clicar no mapa 3D"><svg><use href="#i-focus"/></svg>Clicar no mundo 3D</button>
      <button type="button" class="btn small" data-ref-how="map" title="Abre o mapa de San Andreas: o ponto fica onde você clicar, na superfície"><svg><use href="#i-map"/></svg>Escolher no mapa</button>
      ${r ? `<button type="button" class="btn small" data-ref-how="cancel"><svg><use href="#i-x"/></svg>Cancelar</button>` : ''}
    </div>`;
  let coords = '';
  if (f.coords) {
    const at = r || app.vp.camera.position;
    const n = nextName(points.map(p => p.name), t('Ponto {0}', '\u0001'));
    coords = `<form class="ref-coords" id="refCoordsForm">
      ${r ? '' : `<label class="ref-name-field">Nome <input type="text" name="name" maxlength="40" value="${esc(t('Ponto {0}', n))}" spellcheck="false" autocomplete="off"></label>`}
      <label>X <input type="number" name="x" step="any" value="${fmt(at.x, 4)}" required></label>
      <label>Y <input type="number" name="y" step="any" value="${fmt(at.y, 4)}" required></label>
      <label>Z <input type="number" name="z" step="any" value="${fmt(at.z, 4)}" required></label>
      <div class="ref-coords-btns">
        <button type="submit" class="btn primary small">${r ? 'Mudar o lugar' : 'Criar o ponto'}</button>
        <button type="button" class="btn small" data-ref-how="close">Cancelar</button>
      </div>
      <div class="pop-note plain">Colar "x, y, z" ou uma linha com SetPlayerPos num dos campos preenche os três.</div>
    </form>`;
  }
  return `<div class="ref-form${r ? ' moving' : ''}"><div class="pop-title" ${r ? 'translate="no"' : ''}>${title}</div>${how}${coords}</div>`;
}

function rowHtml(r, i, n) {
  const eye = r.hidden ? 'Mostrar no mapa' : 'Esconder no mapa';
  const naming = renaming === r.id;
  const where = `<small class="ref-zone" translate="no">${esc(zoneLabel(r.x, r.y, r.z))}</small>
      <small class="ref-xyz" translate="no">${fmt(r.x, 2)}, ${fmt(r.y, 2)}, ${fmt(r.z, 2)}</small>`;
  // the name is typed in the row itself (a window over the menu closed it)
  const main = naming
    ? `<div class="ref-main is-naming"><input type="text" class="ref-name-input" data-ref-name maxlength="40" value="${esc(r.name)}" spellcheck="false" autocomplete="off" translate="no" aria-label="Nome do ponto" title="Enter confirma, Esc cancela">${where}</div>`
    : `<button type="button" class="ref-main" data-ref-act="go" title="Ir até o ponto"><span class="ref-name" translate="no">${esc(r.name)}</span>${where}</button>`;
  return `<div class="ref-row${r.hidden ? ' is-hidden' : ''}${form?.id === r.id ? ' is-moving' : ''}" data-ref="${esc(r.id)}" draggable="${naming ? 'false' : 'true'}" title="Arraste para mudar a ordem">
    <div class="ref-order">
      <button type="button" class="ref-step" data-ref-act="up" title="Subir" aria-label="Subir"${i ? '' : ' disabled'}>${svg('i-up')}</button>
      <button type="button" class="ref-step" data-ref-act="down" title="Descer" aria-label="Descer"${i < n - 1 ? '' : ' disabled'}>${svg('i-down')}</button>
    </div>
    <input type="color" class="ref-swatch" value="${r.color}" data-ref-color title="Cor do ponto" aria-label="Cor do ponto">
    ${main}
    <div class="ref-acts">
      <button type="button" class="btn icon small" data-ref-act="go" title="Ir até o ponto" aria-label="Ir até o ponto">${svg('i-pin')}</button>
      <button type="button" class="btn icon small${naming ? ' active' : ''}" data-ref-act="rename" title="Renomear" aria-label="Renomear">${svg('i-edit')}</button>
      <button type="button" class="btn icon small" data-ref-act="move" title="Mudar o lugar" aria-label="Mudar o lugar">${svg('i-move')}</button>
      <button type="button" class="btn icon small" data-ref-act="hide" title="${eye}" aria-label="${eye}">${svg(r.hidden ? 'i-eye-off' : 'i-eye')}</button>
      <button type="button" class="btn icon small" data-ref-act="delete" title="Apagar" aria-label="Apagar">${svg('i-trash')}</button>
    </div>
  </div>`;
}

// q: the text of the search field of Go to (name or region)
export function renderRefPanel(q = query) {
  query = String(q || '').trim().toLowerCase();
  if (!panel || panel.hidden) return;
  const shown = points.filter(r => !query || `${r.name} ${zoneLabel(r.x, r.y, r.z)}`.toLowerCase().includes(query));
  shownIds = shown.map(r => r.id);
  if (renaming && !shownIds.includes(renaming)) renaming = null;
  const empty = points.length ? 'Nenhum ponto encontrado.' : 'Nenhum ponto de referência ainda. Crie um acima: eles valem para todos os projetos, no Multiplayer e no Singleplayer.';
  panel.innerHTML = formHtml() + `<div class="ref-list">${shown.length ? shown.map((r, i) => rowHtml(r, i, shown.length)).join('') : `<div class="ref-empty">${empty}</div>`}</div>`;
  const input = panel.querySelector('[data-ref-name]');
  if (input) { input.focus({ preventScroll: true }); input.select(); }
}

function chosen(p) {
  const id = form?.id;
  form = null;
  if (id) { const r = refPoint(id); if (r) moveTo(r, p); } else create(p);
  renderRefPanel();
}

// keep: the typed name is kept (Enter, or the field lost the focus); otherwise it is given up (Esc)
function endRename(keep) {
  const input = panel?.querySelector('[data-ref-name]'), r = refPoint(renaming);
  renaming = null;
  const v = String(input?.value || '').trim().slice(0, 40);
  if (keep && r && v && v !== r.name) { const before = snap(); r.name = v; record('Renomear ponto de referência', before); }
  else renderRefPanel();
}

async function onPanelClick(e) {
  const how = e.target.closest('[data-ref-how]')?.dataset.refHow;
  if (how) {
    if (how === 'cancel' || how === 'close') { form = how === 'close' && form?.id ? { id: form.id, coords: false } : null; renderRefPanel(); return; }
    if (how === 'coords') { form = { id: form?.id || null, coords: !form?.coords }; renderRefPanel(); $('#refCoordsForm input', panel)?.focus(); return; }
    const id = form?.id || null;
    hooks.close();
    const then = (p) => { form = { id, coords: false }; chosen(p); };
    if (how === 'click') pickIn3D(then, () => hooks.reopen());
    else pickOnMap(then, () => hooks.reopen());
    return;
  }
  const row = e.target.closest('.ref-row');
  const act = e.target.closest('[data-ref-act]')?.dataset.refAct;
  const r = row && refPoint(row.dataset.ref);
  if (!r || !act) return;
  if (act === 'go') { hooks.close(); goToRef(r); }
  else if (act === 'rename') {
    if (renaming === r.id) { endRename(true); return; }
    renaming = r.id;
    renderRefPanel();
  } else if (act === 'up' || act === 'down') {
    const k = shownIds.indexOf(r.id), to = shownIds[act === 'up' ? k - 1 : k + 1];
    if (k < 0 || !to) return;
    reorder(r.id, to, act === 'down');
    panel.querySelector(`.ref-row[data-ref="${CSS.escape(r.id)}"] [data-ref-act="${act}"]:not(:disabled)`)?.focus({ preventScroll: true });
  } else if (act === 'move') {
    form = form?.id === r.id ? null : { id: r.id, coords: false };
    renderRefPanel();
    panel.scrollTop = 0;
  } else if (act === 'hide') {
    const before = snap();
    r.hidden = !r.hidden;
    record(r.hidden ? 'Esconder ponto de referência' : 'Mostrar ponto de referência', before);
  } else if (act === 'delete') {
    await remove(r);
    hooks.reopen();
  }
}

// Dragging a row to another place of the list: a line shows where it goes (before or after the row under the mouse)
function dropSpot(e) {
  const row = e.target.closest?.('.ref-row');
  if (!row || !dragId || row.dataset.ref === dragId) return null;
  const box = row.getBoundingClientRect();
  return { row, after: e.clientY > box.top + box.height / 2 };
}
function clearDrop() { panel?.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after')); }
function setupRowDrag() {
  panel.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('.ref-row');
    if (!row || renaming) { e.preventDefault(); return; }
    dragId = row.dataset.ref;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    row.classList.add('is-dragging');
  });
  panel.addEventListener('dragover', (e) => {
    const spot = dropSpot(e);
    clearDrop();
    if (!spot) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    spot.row.classList.add(spot.after ? 'drop-after' : 'drop-before');
  });
  panel.addEventListener('drop', (e) => {
    const spot = dropSpot(e), id = dragId;
    clearDrop();
    if (!spot) return;
    e.preventDefault();
    dragId = null;
    reorder(id, spot.row.dataset.ref, spot.after);
  });
  panel.addEventListener('dragend', () => {
    dragId = null;
    clearDrop();
    panel.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
  });
}

function onCoordsSubmit(e) {
  if (e.target.id !== 'refCoordsForm') return;
  e.preventDefault();
  const f = e.target, num = (k) => +f.elements[k].value;
  const p = { x: num('x'), y: num('y'), z: num('z') };
  if (![p.x, p.y, p.z].every(Number.isFinite)) { toast('Preencha o X, o Y e o Z', 'warn'); return; }
  const id = form?.id;
  if (id) { form = null; const r = refPoint(id); if (r) moveTo(r, p); }
  else { form = null; add(String(f.elements.name?.value || '').trim() || t('Ponto {0}', nextName(points.map(x => x.name), t('Ponto {0}', '\u0001'))), p); }
  renderRefPanel();
}

// A pasted "x, y, z" (or a SetPlayerPos line) fills the three fields
function onCoordsPaste(e) {
  const input = e.target.closest?.('#refCoordsForm input[type="number"]');
  if (!input) return;
  const c = parseCoords(e.clipboardData?.getData('text') || '');
  if (!c || c.z === null) return;
  e.preventDefault();
  const f = input.form;
  f.elements.x.value = fmt(c.x, 4); f.elements.y.value = fmt(c.y, 4); f.elements.z.value = fmt(c.z, 4);
}

// close(): closes the Go to menu; reopen(): opens it again (on this tab)
export function setupRefPanel(el, h) {
  panel = el;
  hooks = { ...hooks, ...h };
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('submit', onCoordsSubmit);
  panel.addEventListener('paste', onCoordsPaste);
  // The color: the point takes it on the map while it is chosen (the picker sends "input"); once it is kept ("change"), it is one step
  // of the undo, from the color before the picker opened. Cancel or Esc in the picker give the field that color back.
  const before = new Map();                                     // id of a point being colored -> its color before
  const colorOf = (e) => e.target.matches('[data-ref-color]') && { r: refPoint(e.target.closest('.ref-row')?.dataset.ref), c: e.target.value.toLowerCase() };
  panel.addEventListener('input', (e) => {
    const { r, c } = colorOf(e) || {};
    if (!r || !HEX.test(c)) return;
    if (!before.has(r.id)) before.set(r.id, r.color);
    r.color = c;
    if (c === before.get(r.id)) { before.delete(r.id); drawRefs(); } else tintRef(r);
  });
  panel.addEventListener('change', (e) => {
    const { r, c } = colorOf(e) || {};
    if (!r || !HEX.test(c)) return;
    const was = before.has(r.id) ? before.get(r.id) : r.color;
    before.delete(r.id);
    r.color = was;
    if (c === was) { drawRefs(); return; }
    const list = snap();
    r.color = c;
    record('Mudar a cor do ponto de referência', list);
  });
  // the name typed in a row: Enter keeps it, Esc gives it up (without closing the menu), leaving the field keeps it
  panel.addEventListener('keydown', (e) => {
    if (!e.target.matches('[data-ref-name]')) return;
    if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false); }
  });
  panel.addEventListener('focusout', (e) => {
    if (e.target.matches('[data-ref-name]') && renaming && e.target.isConnected) endRename(true);
  });
  setupRowDrag();
  app.on('ref-points', () => renderRefPanel());
}

// ------------------------------------------------------------------------------------------------ on the 3D map

let markers = null, tags = null, screen = [];
const mats = new Map();
// (no fog and no tone: the pin keeps its color far away and inside the interiors, where the scene is lit and fogged differently)
const matOf = (color) => {
  if (!mats.has(color)) mats.set(color, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95, fog: false, toneMapped: false }));
  return mats.get(color);
};
// Dark text on a light color, light text on a dark one
const inkOf = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140 ? '#1c1c1c' : '#ffffff'; };

function drawRefs() {
  if (!markers) return;
  for (const c of [...markers.children]) markers.remove(c);
  tags.replaceChildren();
  for (const r of points) {
    if (r.hidden) continue;
    // a pin with its tip on the point
    const pin = new THREE.Group();
    const head = new THREE.Mesh(markers.userData.head, matOf(r.color));
    head.position.z = 1.25;
    const tip = new THREE.Mesh(markers.userData.tip, matOf(r.color));
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = 0.55;
    pin.add(head, tip);
    pin.position.set(r.x, r.y, r.z);
    pin.userData.ref = r;
    pin.traverse(o => { o.userData.noPick = true; o.renderOrder = 999; o.raycast = () => {}; });
    markers.add(pin);
    // its tag: the name and the region (a click goes to the point, dragging it moves the point) and the buttons that hide and
    // delete the point
    const tag = document.createElement('div');
    tag.className = 'ref-tag';
    tag.setAttribute('translate', 'no');
    tag.dataset.ref = r.id;
    tag.style.background = r.color;
    tag.style.color = inkOf(r.color);
    tag.innerHTML = `<span class="ref-tag-text" title="${esc(t('Clique para ir até o ponto. Arraste o balão ou o pino para mudar o lugar dele'))}"><b>${esc(r.name)}</b><small>${esc(zoneLabel(r.x, r.y, r.z))}</small></span>`
      + `<span class="ref-tag-btns"><button type="button" class="ref-tag-btn" data-ref-hide title="${esc(t('Esconder no mapa'))}" aria-label="${esc(t('Esconder no mapa'))}">${svg('i-eye-off')}</button>`
      + `<button type="button" class="ref-tag-btn" data-ref-del title="${esc(t('Apagar'))}" aria-label="${esc(t('Apagar'))}">${svg('i-trash')}</button></span>`;
    tags.appendChild(tag);
  }
  app.editor.vp.requestRender?.();
}

// While a color is chosen, only the pin and the tag of that point take it (one material for it, not one for each color passed by)
const tinting = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95, fog: false, toneMapped: false });
function tintRef(r) {
  const pin = markers?.children.find(p => p.userData.ref === r);
  if (pin) { tinting.color.set(r.color); pin.traverse(o => { if (o.isMesh) o.material = tinting; }); }
  const tag = tags && [...tags.children].find(el => el.dataset.ref === r.id);
  if (tag) { tag.style.background = r.color; tag.style.color = inkOf(r.color); }
  app.editor.vp.requestRender?.();
}

function placeRefTags() {
  screen = [];
  if (!markers || !markers.children.length) return;
  const cam = app.editor.vp.camera;
  const rect = app.editor.vp.renderer.domElement.getBoundingClientRect();
  const toScreen = (v) => { const p = v.clone().project(cam); return { x: (p.x + 1) / 2 * rect.width, y: (-p.y + 1) / 2 * rect.height, ok: p.z >= -1 && p.z <= 1 }; };
  markers.children.forEach((m, i) => {
    const d = cam.position.distanceTo(m.position);
    const s = Math.max(0.6, d / 25);
    m.scale.setScalar(s);
    const a = toScreen(m.position), b = toScreen(m.position.clone().setZ(m.position.z + 1.7 * s));
    if (a.ok && b.ok) screen.push({ r: m.userData.ref, a, b });
    const el = tags.children[i];
    if (!el) return;
    // the tag goes wherever its pin is drawn, near or far, in the world or in an interior
    if (!b.ok) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.style.left = `${b.x}px`;
    el.style.top = `${b.y}px`;
  });
}

// The pin under the mouse (near the line from its tip to its head)
function pinAt(e) {
  const rect = app.editor.vp.renderer.domElement.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  let best = null, bestD = 12;
  for (const s of screen) {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, len = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / len));
    const d = Math.hypot(x - (s.a.x + k * dx), y - (s.a.y + k * dy));
    if (d <= bestD) { bestD = d; best = s.r; }
  }
  return best;
}

// While a pin is dragged, it and its tag follow the mouse (the list is saved only when the mouse lets go)
function setPin(r, p) {
  r.x = p.x; r.y = p.y; r.z = p.z;
  const pin = markers.children.find(m => m.userData.ref === r);
  pin?.position.set(p.x, p.y, p.z);
  const zone = [...tags.children].find(el => el.dataset.ref === r.id)?.querySelector('small');
  if (zone) zone.textContent = zoneLabel(p.x, p.y, p.z);
  app.editor.vp.requestRender?.();
}

export function setupRefPoints() {
  const ed = app.editor;
  markers = new THREE.Group();
  markers.userData.noPick = true;
  markers.userData.head = new THREE.SphereGeometry(0.38, 16, 12);
  markers.userData.tip = new THREE.ConeGeometry(0.2, 1.1, 12);
  ed.vp.scene.add(markers);
  const host = ed.vp.renderer.domElement.parentElement, canvas = ed.vp.renderer.domElement;
  tags = document.createElement('div');
  tags.className = 'ref-tags';
  host.appendChild(tags);
  ed.vp.onFrame(placeRefTags);
  // the buttons of a tag hide the point and delete it (after asking)
  tags.addEventListener('click', (e) => {
    const r = refPoint(e.target.closest('.ref-tag')?.dataset.ref);
    if (!r) return;
    if (e.target.closest('[data-ref-del]')) remove(r);
    else if (e.target.closest('[data-ref-hide]')) hideRef(r);
  });
  // A pin or its tag: a click takes the camera to the point; dragging moves the point over the map (Esc puts it back)
  // press: { r, x, y, off: the mouse from the tip of the pin, in pixels, drag: null or { before: the list before the move,
  // from: where the point was } }
  let press = null;
  const end = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('keydown', onKey, true);
    canvas.classList.remove('dragging-ref');
    tags.classList.remove('dragging');
    press = null;
  };
  const start = (e, r, off = { x: 0, y: 0 }) => {
    press = { r, x: e.clientX, y: e.clientY, off, drag: null };
    e.stopPropagation();
    e.preventDefault();
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('keydown', onKey, true);
  };
  const onMove = (e) => {
    if (!press) return;
    e.stopPropagation();
    if (!press.drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 6) return;
      press.drag = { before: snap(), from: { x: press.r.x, y: press.r.y, z: press.r.z } };
      canvas.classList.add('dragging-ref');
      tags.classList.add('dragging');
    }
    const hit = ed.surfacePoint({ clientX: e.clientX - press.off.x, clientY: e.clientY - press.off.y })?.point;
    if (hit) setPin(press.r, hit);
  };
  const onUp = (e) => {
    const p = press;
    if (!p) return;
    e.stopPropagation();
    end();
    if (p.drag) moveTo(p.r, p.r, p.drag.before); else goToRef(p.r);
  };
  const onKey = (e) => {
    if (e.key !== 'Escape' || !press) return;
    e.preventDefault();
    e.stopPropagation();
    const p = press;
    end();
    if (p.drag) { setPin(p.r, p.drag.from); toast('O ponto voltou para o lugar dele'); }
  };
  host.addEventListener('pointerdown', (e) => {
    if (press || e.button !== 0 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || ed.clickHook || ed.placing || e.target !== canvas) return;
    const r = pinAt(e);
    if (r) start(e, r);
  }, true);
  // (a tag is held where the mouse took it: the point keeps its distance from the mouse while it moves)
  tags.addEventListener('pointerdown', (e) => {
    if (press || e.button !== 0 || e.target.closest('button')) return;
    const r = refPoint(e.target.closest('.ref-tag')?.dataset.ref);
    if (!r) return;
    const s = screen.find(v => v.r === r), rect = canvas.getBoundingClientRect();
    start(e, r, s ? { x: e.clientX - rect.left - s.a.x, y: e.clientY - rect.top - s.a.y } : undefined);
  });
  host.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    canvas.classList.toggle('over-ref', !ed.clickHook && !ed.placing && !!pinAt(e));
  });
  // the points are pins on the map of Go to (a click on one goes to it)
  setGotoMapPins(() => points.filter(r => !r.hidden));
  app.on('ref-points', drawRefs);
  onLanguageChange(drawRefs);       // (the texts of the tags are made in the language of the moment)
  app.on('project', migrate);
  onZonesReady(() => { drawRefs(); renderRefPanel(); });
  migrate();
  drawRefs();
}
