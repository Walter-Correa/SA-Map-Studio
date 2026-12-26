// SPDX-License-Identifier: MPL-2.0
// Interface of the editing tools (editor/editTools.js): the free-hand selection loop drawn with the left button, the
// tape measure (button and M key), the turning point of the selection (button and P key), and the inspector block
// that pulls apart faces that share a plane.
import * as THREE from 'three';
import { app, $, $$, esc, store, toast, copyText } from './common.js';
import { t, uiLocale, onLanguageChange } from './i18n.js';
import { keysOf, showKey } from './keymap.js';
import { PIVOT_MODES, pivotFor, PivotMarker, separateCoplanar, itemsInLasso, TapeMeasure } from '../editor/editTools.js';
import { newGroupId } from '../editor/project.js';
import { constructionFor, furnitureOf } from '../editor/groupKeep.js';
import { saveSelectionAsPrefab } from './prefabs.js';
import { openBuilder, stopPathPicking } from './builder.js';
import { brushOpen, closeBrush } from './brush.js';
import { demolishOpen, demolishEsc, closeDemolish, selectMapArea } from './demolish.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { alignSection, bindAlign, setupAlign, repeatSection, bindRepeat, loadRepeatSettings } from './align.js';
import { setupRefPoints, refPoints, refPoint } from './refPoints.js';
import { snapNear } from '../editor/align.js';
import { openScope, closeScope, scopeChanged } from '../editor/undoScope.js';

const PIVOT_LABEL = { origin: 'Origem', center: 'Centro', base: 'Base', point: 'Ponto' };
const PIVOT_TOAST = { origin: 'Ponto de giro: origem', center: 'Ponto de giro: centro', base: 'Ponto de giro: base', point: 'Ponto de giro: ponto escolhido' };
const num = (v, d = 2) => Number(v).toLocaleString(uiLocale(), { minimumFractionDigits: 0, maximumFractionDigits: d });

// ------------------------------------------------------------------------------------------------ axes and turning point

// The Axis button: its icon tells the axes of the arrows (World or Object) and its color a turning point that is not the origin. The panel and the tip
// of the button have the rest
let spaceWas = '';
export function showAxis() {
  const ed = app.editor, btn = $('#btnAxis'), world = ed.space === 'world', pivot = ed.pivotMode || 'origin';
  btn.querySelector('use').setAttribute('href', world ? '#i-globe' : '#i-cube');
  btn.setAttribute('aria-pressed', String(pivot !== 'origin'));
  btn.title = t('Eixos das setas: {0}. Ponto de giro: {1}.', t(world ? 'Mundo' : 'Objeto'), t(PIVOT_LABEL[pivot]));
  $$('#popAxis input[name="gizmoSpace"]').forEach(r => { r.checked = r.value === ed.space; });
  $$('#popAxis input[name="pivotMode"]').forEach(r => { r.checked = r.value === pivot; });
  for (const [box, action] of [['#axisSpaceKey', 'space.toggle'], ['#axisPivotKey', 'tool.pivot']]) {
    const key = keysOf(action)[0];
    $(box).textContent = key ? showKey(key) : '';
  }
  if (spaceWas && spaceWas !== ed.space && $('#popAxis').hidden) toast(world ? 'Eixos do mundo' : 'Eixos do objeto', 'ok', 1500);      // changed with the key
  spaceWas = ed.space;
}

function setPivotMode(mode, { pick = false } = {}) {
  const ed = app.editor;
  ed.pivotMode = PIVOT_MODES.includes(mode) ? mode : 'origin';
  store.set('pivotMode', ed.pivotMode === 'point' ? 'origin' : ed.pivotMode);          // a picked point is only for this session
  showAxis();
  if (ed.pivotMode === 'point' && (pick || !ed.pivotPoint)) pickPivotPoint();
  ed.attachGizmo();
}

let cancelPick = null;           // gives up picking the turning point (Esc)
function pickPivotPoint() {
  const ed = app.editor;
  stopMeasure();
  stopPathPicking();
  closeBrush(); closeDemolish(); closeTraffic(); closeWater();
  cancelPick?.();
  const prev = ed.clickHook;
  toast('Clique no mapa para escolher o ponto de giro', 'ok', 3500);
  const hook = ed.clickHook = (pt) => {
    ed.pivotPoint = pt.clone();
    ed.pivotFromRef = false;
    ed.clickHook = prev;
    cancelPick = null;
    setPivotMode('point');
    toast('Ponto de giro escolhido');
    return true;
  };
  cancelPick = () => {
    cancelPick = null;
    if (ed.clickHook === hook) ed.clickHook = prev;
    if (!ed.pivotPoint) setPivotMode('origin');
  };
}

// The reference points of the editor as turning points: only when chosen in the turning point menu
function useRefAsPivot(r) {
  const ed = app.editor;
  ed.pivotPoint = new THREE.Vector3(r.x, r.y, r.z);
  ed.pivotFromRef = true;
  setPivotMode('point');
  toast(t('Ponto de giro: {0}', r.name));
}
function installPivotRefs() {
  const pop = $('#popAxis');
  if (!pop) return;
  const box = document.createElement('div');
  box.className = 'pivot-refs';
  pop.appendChild(box);
  const fill = () => {
    const refs = refPoints();
    box.innerHTML = refs.length ? `<div class="pop-title">Pontos de referência</div>` + refs.map(r =>
      `<button type="button" class="btn small block" data-pivot-ref="${esc(r.id)}" translate="no"><svg style="color: ${esc(r.color)}"><use href="#i-pin"/></svg>${esc(r.name)}</button>`).join('') : '';
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pivot-ref]');
    const r = b && refPoint(b.dataset.pivotRef);
    if (!r) return;
    pop.hidden = true;
    useRefAsPivot(r);
  });
  app.on('ref-points', fill);
  fill();
}

function cyclePivot() {
  const ed = app.editor;
  const i = PIVOT_MODES.indexOf(ed.pivotMode || 'origin');
  let next = PIVOT_MODES[(i + 1) % PIVOT_MODES.length];
  // P never stops to ask for a point, and never lands on a reference point by itself (that one is chosen in the menu)
  if (next === 'point' && (!ed.pivotPoint || ed.pivotFromRef)) next = 'origin';
  setPivotMode(next);
  toast(PIVOT_TOAST[next], 'ok', 1500);
}

// ------------------------------------------------------------------------------------------------ lasso

// The line of a selection loop over the map view: its points in px, or null to take it away
let loopSvg = null;
export function screenLoop(points) {
  if (!loopSvg) {
    loopSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    loopSvg.classList.add('lasso-layer');
    loopSvg.setAttribute('aria-hidden', 'true');
    loopSvg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'polygon'));
    app.editor.vp.renderer.domElement.parentElement.appendChild(loopSvg);
  }
  loopSvg.style.display = points ? '' : 'none';          // an svg element has no hidden property
  loopSvg.firstChild.setAttribute('points', (points || []).map(p => p.join(',')).join(' '));
}

function installLasso() {
  const ed = app.editor;
  let pts = [];
  const local = (x, y) => { const r = ed.vp.renderer.domElement.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  ed.lassoHook = {
    begin(x, y) { pts = [local(x, y)]; screenLoop(pts); },
    move(e) {
      const p = local(e.clientX, e.clientY);
      const last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 3) { pts.push(p); screenLoop(pts); }
    },
    cancel() { pts = []; screenLoop(null); },
    end(e) {
      const poly = pts;
      this.cancel();
      if (poly.length < 3) return;
      if ((e.ctrlKey || e.metaKey) && e.altKey) { selectMapArea(poly, e.shiftKey); return; }      // the buildings of the map, not the items of the project
      const uids = itemsInLasso(ed, poly, e.altKey);
      const add = e.shiftKey || e.ctrlKey;
      if (!uids.length) { if (!add) ed.clearSelection(); return; }
      ed.select(add ? [...new Set([...ed.selection, ...uids])] : uids);
    },
  };
}

// ------------------------------------------------------------------------------------------------ tape measure

let tape = null, panel = null, tags = null, measuring = false, prevHook = null, ownHook = null, hoverOn = false;
let ended = false;            // a click on a point already marked ends the line; the next click goes on from the last point
let lastMove = null;          // the last move of the mouse over the map (Alt pressed without moving shows the free point)

function ensureMeasureUi() {
  if (panel) return;
  const host = app.editor.vp.renderer.domElement.parentElement;
  tags = document.createElement('div');
  tags.className = 'measure-tags';
  host.appendChild(tags);
  panel = document.createElement('div');
  panel.className = 'measure-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="mp-head"><svg><use href="#i-ruler"/></svg><b>Medir</b>
      <button type="button" class="btn icon small" data-m="close" title="Fechar (Esc)" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></div>
    <div class="mp-rows" id="measureRows"></div>
    <div class="mp-hint">Clique no mapa para marcar os pontos. Shift mantém a altura do ponto anterior; Backspace apaga o último. Arraste um ponto marcado para mudar o lugar dele. Clique num ponto já marcado para encerrar; o clique seguinte continua do último ponto.</div>
    <label class="check" title="Perto de um canto, do meio de uma aresta ou do centro de uma face da caixa do item sob o mouse, o ponto gruda nele. Segure Alt para soltar"><input type="checkbox" id="measureSnap"> Grudar em cantos, meios de aresta e centros de face</label>
    <div class="mp-actions">
      <button type="button" class="btn icon small" data-m="undo" title="Desfazer ponto (Backspace)" aria-label="Desfazer ponto"><svg><use href="#i-undo"/></svg></button>
      <button type="button" class="btn icon small" data-m="redo" title="Refazer ponto" aria-label="Refazer ponto"><svg><use href="#i-redo"/></svg></button>
      <button type="button" class="btn small" data-m="copy"><svg><use href="#i-copy"/></svg>Copiar</button>
      <button type="button" class="btn small" data-m="clear"><svg><use href="#i-trash"/></svg>Limpar</button>
    </div>`;
  for (const ev of ['pointerdown', 'mousedown', 'wheel']) panel.addEventListener(ev, (e) => e.stopPropagation());
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    if (b.dataset.m === 'close') stopMeasure();
    else if (b.dataset.m === 'clear') { tape.clear(); ended = false; renderMeasure(); }
    else if (b.dataset.m === 'undo') undoMeasure();
    else if (b.dataset.m === 'redo') redoMeasure();
    else if (b.dataset.m === 'copy') copyMeasure();
  });
  const snapBox = $('#measureSnap', panel);
  snapBox.checked = store.get('measureSnap', true);
  snapBox.addEventListener('change', () => store.set('measureSnap', snapBox.checked));
  host.appendChild(panel);
  tape = new TapeMeasure(app.editor.vp.scene);
  const dom = app.editor.vp.renderer.domElement;
  // Under the mouse: where the next point goes (the snap marker with its name, or the free point on the surface) and the line to it
  const hover = (e) => {
    if (!measuring || e.buttons) { showSnap(null); if (hoverOn) { hoverOn = false; tape.setHover(null); renderMeasure(); } return; }
    lastMove = e;
    const p = measureAt(e);
    if (ended || !tape.points.length) { if (hoverOn) { hoverOn = false; tape.setHover(null); renderMeasure(); } return; }
    if (p) { hoverOn = true; tape.setHover(p); renderMeasure(); }
  };
  dom.addEventListener('pointermove', hover);
  dom.addEventListener('pointerleave', () => { lastMove = null; showSnap(null); if (hoverOn) { hoverOn = false; tape.setHover(null); renderMeasure(); } });
  // Alt held or let go without moving the mouse: the marker shows it at once (and the browser does not take the key for its menu)
  const altKey = (e) => {
    if (e.key !== 'Alt' || !measuring) return;
    e.preventDefault();
    if (lastMove) hover({ clientX: lastMove.clientX, clientY: lastMove.clientY, altKey: e.type === 'keydown', shiftKey: e.shiftKey, buttons: 0 });
  };
  window.addEventListener('keydown', altKey);
  window.addEventListener('keyup', altKey);
  // A marked point can be dragged to another place (one undo step); a click on it without moving still ends the line.
  // The press is taken before the editor sees it, so it does not drag the object under the point nor make a click.
  const onPoint = (e) => tape.pointAt(app.editor.vp.camera, dom.getBoundingClientRect(), e.clientX, e.clientY);
  let drag = null, grabCursor = false;
  dom.addEventListener('pointerdown', (e) => {
    if (!measuring || e.button !== 0 || !tape.points.length) return;
    const i = onPoint(e);
    if (i < 0) return;
    e.stopImmediatePropagation();
    drag = { i, x: e.clientX, y: e.clientY, moved: false };
    try { dom.setPointerCapture(e.pointerId); } catch (_) {}
  }, true);
  dom.addEventListener('pointermove', (e) => {
    if (!drag) {
      // the hand shows that a point can be dragged
      const over = measuring && !e.buttons && tape.points.length && onPoint(e) >= 0;
      if (over !== grabCursor) { grabCursor = over; dom.style.cursor = over ? 'grab' : ''; }
      return;
    }
    e.stopImmediatePropagation();
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= 4) return;
    const p = measureAt(e, false);
    if (!p) return;
    if (!drag.moved) { drag.moved = true; tape.keep(); hoverOn = false; tape.setHover(null); dom.style.cursor = 'grabbing'; }
    tape.movePoint(drag.i, p);
    renderMeasure();
  }, true);
  const dropPoint = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    e.stopImmediatePropagation();
    try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
    dom.style.cursor = grabCursor ? 'grab' : '';
    if (!d.moved && e.type === 'pointerup') { ended = true; hoverOn = false; tape.setHover(null); }      // a click on a marked point ends the line
    renderMeasure();
  };
  dom.addEventListener('pointerup', dropPoint, true);
  dom.addEventListener('pointercancel', dropPoint, true);
  app.editor.vp.onFrame(() => { if (measuring || tape.points.length) { tape.scaleTo(app.editor.vp.camera); placeTags(); } });
}

// The point under the mouse for the tape: it snaps to the corners, middles of the edges and centers of the faces of the
// box under the mouse, when the mouse is near one of them (Alt or the option turned off: the point stays free, where the mouse is on
// the surface); Shift keeps the height of the point before. level: false while a point is dragged. The marker shows which: the green
// mark with the name of the snap point, or the white dot of a free point
let snapEl = null;
const SNAP_PX = 18;
const SNAP_TITLE = { corner: 'Canto', edge: 'Meio da aresta', face: 'Centro da face' };
function measureAt(e, level = true) {
  const ed = app.editor;
  const hit = ed.surfacePoint(e);
  if (!hit?.point) { showSnap(null); return null; }
  let p = hit.point.clone(), s = null;
  if (store.get('measureSnap', true) && !e.altKey && hit.object && !hit.water) s = snapNear(ed, e, hit.object, SNAP_PX);
  if (s) p = s.p.clone();
  showSnap(s || { p, kind: 'free' });
  if (level && e.shiftKey && tape.points.length) p.z = tape.points[tape.points.length - 1].z;
  return p;
}
function showSnap(s) {
  if (!snapEl) {
    if (!s) return;
    snapEl = document.createElement('div');
    snapEl.className = 'measure-snap';
    snapEl.innerHTML = '<span class="ms-name"></span>';
    app.editor.vp.renderer.domElement.parentElement.appendChild(snapEl);
  }
  if (!s || !measuring) { snapEl.hidden = true; return; }
  const r = app.editor.vp.renderer.domElement.getBoundingClientRect();
  const v = s.p.clone().project(app.editor.vp.camera);
  snapEl.hidden = false;
  snapEl.dataset.kind = s.kind;
  snapEl.firstChild.textContent = SNAP_TITLE[s.kind] ? t(SNAP_TITLE[s.kind]) : '';
  snapEl.style.left = `${(v.x + 1) / 2 * r.width}px`;
  snapEl.style.top = `${(-v.y + 1) / 2 * r.height}px`;
}

// Shift keeps the height of the point before (a level line)
function measurePoint(pt, e) {
  if (!pt) return null;
  const p = pt.clone();
  if (e?.shiftKey && tape.points.length) p.z = tape.points[tape.points.length - 1].z;
  return p;
}

function startMeasure() {
  const ed = app.editor;
  ensureMeasureUi();
  if (measuring) return;
  stopPathPicking();
  closeBrush(); closeDemolish(); closeTraffic(); closeWater();
  measuring = true;
  prevHook = ed.clickHook;
  const hook = ownHook = (pt, e) => {
    // left behind when the measuring ended under another tool (the points of a NPC) that gave the clicks back later
    if (!measuring || ownHook !== hook) { if (ed.clickHook === hook) ed.clickHook = null; return false; }
    // a click on a point already marked ends the line (no part of 0 m); the next click on the map goes on from the last point
    if (e && tape.points.length && tape.pointAt(ed.vp.camera, ed.vp.renderer.domElement.getBoundingClientRect(), e.clientX, e.clientY) >= 0) {
      ended = true; hoverOn = false; tape.setHover(null); renderMeasure();
      return true;
    }
    ended = false;
    tape.add((e && measureAt(e)) || measurePoint(pt, e));
    showSnap(null);
    renderMeasure();
    return true;
  };
  ed.clickHook = ownHook;
  ed.measuring = true;
  openScope('tape', { local: { undo: () => tape.past.at(-1)?.n || 0, redo: () => tape.future.at(-1)?.n || 0, step: (redo) => (redo ? redoMeasure() : undoMeasure()) } });
  ed.attachGizmo();
  panel.hidden = false;
  $('#btnMeasure')?.setAttribute('aria-pressed', 'true');
  renderMeasure();
}

function stopMeasure() {
  if (!measuring) return;
  measuring = false;
  closeScope('tape');
  const ed = app.editor;
  if (ed.clickHook === ownHook) ed.clickHook = prevHook;
  prevHook = ownHook = null;
  ed.measuring = false;
  ed.attachGizmo();
  tape.reset();
  ended = false;
  panel.hidden = true;
  tags.replaceChildren();
  $('#btnMeasure')?.setAttribute('aria-pressed', 'false');
  showSnap(null);
}

function undoMeasure() {
  if (!tape.undo()) return;
  ended = false;
  renderMeasure();
}

function redoMeasure() { if (tape.redo()) { ended = false; renderMeasure(); } }

function heading(h) { return h === null ? '—' : `${num(h, 1)}°`; }

function renderMeasure() {
  if (!panel) return;
  scopeChanged();
  const st = tape.stats();
  const last = st.parts[st.parts.length - 1];
  const rows = [];
  rows.push(['Pontos', num(st.points, 0)]);
  if (st.parts.length) {
    rows.push(['Total', `${num(st.total)} m`]);
    if (st.parts.length > 1 || Math.abs(st.ground - st.total) > 0.005) rows.push(['No plano', `${num(st.ground)} m`]);
    rows.push([st.parts.length > 1 ? 'Último trecho' : 'Trecho', `${num(last.len)} m`]);
    rows.push(['Altura', `${last.dz >= 0 ? '+' : ''}${num(last.dz)} m`]);
    rows.push(['Inclinação', last.slope === null ? '—' : `${num(last.slope, 1)}%`]);
    rows.push(['Direção', heading(last.heading)]);
  }
  const undoBtn = $('[data-m="undo"]', panel), redoBtn = $('[data-m="redo"]', panel);
  if (undoBtn) undoBtn.disabled = !tape.canUndo;
  if (redoBtn) redoBtn.disabled = !tape.canRedo;
  $('#measureRows', panel).innerHTML = rows.map(([k, v]) => `<div class="stat-line"><span>${k}</span><b translate="no">${v}</b></div>`).join('');
  // one tag in the middle of each part
  const need = st.parts.length;
  while (tags.children.length > need) tags.lastChild.remove();
  while (tags.children.length < need) { const d = document.createElement('div'); d.className = 'measure-tag'; d.setAttribute('translate', 'no'); tags.appendChild(d); }
  st.parts.forEach((pt, i) => { tags.children[i].textContent = `${num(pt.len)} m`; tags.children[i].dataset.i = i; tags.children[i].classList.toggle('live', st.live && i === need - 1); });
  placeTags();
}

function placeTags() {
  if (!tags || !tags.children.length) return;
  const cam = app.editor.vp.camera;
  const r = app.editor.vp.renderer.domElement.getBoundingClientRect();
  const st = tape.stats();
  [...tags.children].forEach((el, i) => {
    const part = st.parts[i];
    if (!part) { el.style.display = 'none'; return; }
    const v = part.mid.clone().project(cam);
    if (v.z < -1 || v.z > 1) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.style.left = `${(v.x + 1) / 2 * r.width}px`;
    el.style.top = `${(-v.y + 1) / 2 * r.height}px`;
  });
}

function copyMeasure() {
  const st = tape.stats();
  if (!st.parts.length) { toast('Marque pelo menos dois pontos', 'warn'); return; }
  const f = (v) => (Math.round(v * 1000) / 1000).toString();
  const lines = tape.points.map((p, i) => `${i + 1}: ${f(p.x)}, ${f(p.y)}, ${f(p.z)}`);
  lines.push(`= ${f(st.total)} m`);
  copyText(lines.join('\n'));
  toast('Medida copiada');
}

// ------------------------------------------------------------------------------------------------ inspector block

// The block of the inspector with the faces on one plane and the group (objects and the other movable items)
export function editToolsSection(hasObjects = true) {
  const step = store.get('faceStep', 0.01);
  return `<div class="insp-section edit-tools">
    ${hasObjects ? `<div class="insp-label">Faces no mesmo plano</div>
    <div class="btn-row">
      <button type="button" class="btn small" data-edit-tool="faces" title="Afasta os objetos selecionados cujas faces estão no mesmo plano de outro objeto do projeto (elas piscam no jogo)"><svg><use href="#i-layers"/></svg>Afastar faces</button>
      <select id="faceStep" title="Quanto o objeto se afasta" aria-label="Distância">
        ${[0.002, 0.005, 0.01, 0.02, 0.05].map(v => `<option value="${v}" ${v === step ? 'selected' : ''}>${num(v, 3)} m</option>`).join('')}
      </select>
    </div>` : ''}
    ${alignSection()}
    ${repeatSection()}
    ${groupRow()}
  </div>`;
}

export function bindEditTools() {
  const root = $('#inspector');
  if (!root || !$('.edit-tools', root)) return;
  $('#faceStep', root)?.addEventListener('change', (e) => store.set('faceStep', +e.target.value));
  bindAlign(root);
  bindRepeat(root);
  $$('[data-edit-tool]', root).forEach(b => b.onclick = () => {
    const ed = app.editor;
    if (b.dataset.editTool === 'group') groupSelection(true);
    else if (b.dataset.editTool === 'ungroup') groupSelection(false);
    else if (b.dataset.editTool === 'prefab') saveSelectionAsPrefab();
    else if (b.dataset.editTool === 'regen') openBuilder('repeat');
    else if (b.dataset.editTool === 'plan') { const s = app.editor.selectedObjects()[0], id = s && constructionFor(s.project, s.item.group); if (id) openBuilder('rooms', id); }
    else if (b.dataset.editTool.startsWith('whole')) {
      const s = app.editor.selectedObjects()[0], id = s && constructionFor(s.project, s.item.group), kind = b.dataset.editTool.slice(5);
      const furn = id && furnitureOf(s.project, s.project.objects.find(o => o.group?.id === id)?.group);
      if (id) app.editor.select(s.project.objects.filter(o => (kind !== 'furn' && o.group?.id === id) || (kind !== 'rooms' && furn && o.group?.id === furn)).map(o => o.uid));
    }
    else if (b.dataset.editTool === 'terrain') { const g = app.editor.selectedObjects()[0]?.item.group; if (g) openBuilder('terrain', g.id); }
    else if (b.dataset.editTool === 'faces') {
      const n = separateCoplanar(ed, +($('#faceStep', root)?.value || 0.01));
      if (n) { ed.attachGizmo(); ed.refreshSelectionBoxes(); toast(n === 1 ? 'Um objeto afastado' : `${n} objetos afastados`); }
      else toast('Nenhuma face no mesmo plano de outro objeto do projeto', 'warn');
    }
  });
}

// ------------------------------------------------------------------------------------------------ setup

export function setupEditTools() {
  const ed = app.editor;
  ed.pivotMode = store.get('pivotMode', 'origin');
  ed.pivotPoint = null;
  ed.pivotOverride = (items) => pivotFor(ed, items);
  const marker = new PivotMarker(ed.vp.scene);
  ed.vp.onFrame(() => {
    // to rotate, the gizmo itself is on the turning point; the marker shows where it is while moving (where the gizmo is elsewhere)
    const show = ed.pivotMode !== 'origin' && ed.selection.length && ed.gizmo.visible && ed.mode === 'translate' && !ed.placing;
    marker.show(show ? (ed._gizmoHome || null) : null, ed.vp.camera);
  });
  installLasso();
  setupRefPoints();
  setupAlign();
  loadRepeatSettings();
  installPivotRefs();

  const pop = $('#popAxis');
  $$('#popAxis input[name="gizmoSpace"]').forEach(r => r.addEventListener('change', () => { if (r.checked) ed.setSpace(r.value); }));
  onLanguageChange(showAxis);
  $$('#popAxis input[name="pivotMode"]').forEach(r => r.addEventListener('change', () => { if (r.checked) setPivotMode(r.value, { pick: r.value === 'point' }); }));
  $('#btnPivotPick')?.addEventListener('click', () => { pop.hidden = true; ed.pivotMode = 'point'; pickPivotPoint(); });
  $('#btnMeasure')?.addEventListener('click', () => (measuring ? stopMeasure() : startMeasure()));
  setPivotMode(ed.pivotMode);

  ed.keyHook = (e, is) => {
    const esc = e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (measuring && esc) { stopMeasure(); return true; }
    if (cancelPick && esc) { cancelPick(); return true; }
    if (brushOpen() && esc) { closeBrush(); return true; }
    if (demolishOpen() && esc) { demolishEsc(); return true; }
    if (measuring && is('tool.measureUndo', e)) { undoMeasure(); return true; }
    if (is('tool.measure', e)) { measuring ? stopMeasure() : startMeasure(); return true; }
    if (is('tool.pivot', e) && !ed.placing) { cyclePivot(); return true; }
    return false;
  };
  // the picked point stays valid until it is changed; a new project forgets it
  app.on?.('project', () => { if (ed.pivotMode === 'point') { ed.pivotPoint = null; setPivotMode('origin'); } });
}

export { stopMeasure };

// ------------------------------------------------------------------------------------------------ groups

// The group row of the inspector: group or ungroup the selected objects, save them as a prefab, change a repetition
function groupRow() {
  const objs = app.editor.selectedObjects();
  const ids = new Set(objs.map(s => s.item.group?.id || ''));
  const one = ids.size === 1 && !ids.has('') ? objs[0].item.group : null;
  const gen = one?.gen && one.gen.type !== 'path' && one.gen.type !== 'rooms' && one.gen.type !== 'terrain';
  const terrain = one?.gen?.type === 'terrain', p = objs[0]?.project;
  // a piece of a construction or of its furniture: the ways to take more of it at once
  // (the furniture has a group of its own: both chosen together are still one construction)
  const homes = new Set(objs.map(s => (s.project === p && s.item.group ? s.item.group.id : null)));
  const of = p && !homes.has(null) ? new Set([...homes].map(id => constructionFor(p, objs.find(s => s.item.group.id === id).item.group))) : new Set();
  const home = of.size === 1 ? [...of][0] : null, furn = home ? furnitureOf(p, p.objects.find(o => o.group?.id === home)?.group) : null;
  const picks = !home ? '' : `<div class="insp-label"><span>${esc(t('Selecionar da construção'))}</span></div><div class="btn-row">
      <button type="button" class="btn small" data-edit-tool="wholeall" title="${esc(t('Todas as peças da construção (o mesmo que Alt + clique numa peça)'))}">${esc(furn ? t('Tudo, com os móveis') : t('Todas as peças'))}</button>
      ${furn ? `<button type="button" class="btn small" data-edit-tool="wholerooms">${esc(t('Só a construção'))}</button><button type="button" class="btn small" data-edit-tool="wholefurn">${esc(t('Só os móveis'))}</button>` : ''}</div>`;
  return `${picks}<div class="insp-label"><span>Grupo</span>${one ? ` <span class="tag" translate="no">${esc(one.name || '')}</span>` : ''}</div>
    <div class="btn-row">
      ${one ? '' : objs.length > 1 ? '<button type="button" class="btn small" data-edit-tool="group" title="Um clique em qualquer peça seleciona o grupo todo (Alt + clique pega só a peça)">Agrupar</button>'
        : '<button type="button" class="btn small" disabled title="Selecione 2 ou mais objetos (Shift + clique) para agrupar. Só objetos entram em grupos.">Agrupar</button>'}
      ${[...ids].some(Boolean) ? '<button type="button" class="btn small" data-edit-tool="ungroup">Desagrupar</button>' : ''}
      ${gen ? '<button type="button" class="btn small" data-edit-tool="regen" title="Abre a repetição com os valores dela para mudar">Mudar repetição</button>' : ''}
      ${home ? `<button type="button" class="btn small" data-edit-tool="plan" title="${esc(t('Abre a planta da construção no Montar (Cômodos) para mudar'))}">${esc(t('Editar a planta'))}</button>` : ''}
      ${terrain ? `<button type="button" class="btn small" data-edit-tool="terrain" title="${esc(t('Abre o terreno no Montar (Terreno) para mudar'))}">${esc(t('Editar o terreno'))}</button>` : ''}
      <button type="button" class="btn small" data-edit-tool="prefab" title="Guarda os itens selecionados para colocar de novo em qualquer projeto (catálogo, atalho Conjuntos)">Salvar como conjunto</button>
    </div>`;
}

function groupSelection(on) {
  const ed = app.editor;
  const objs = ed.selectedObjects().filter(s => !ed.isProjectReadonly(s.project));
  if (!objs.length) return;
  const byProject = new Map();
  for (const s of objs) { if (!byProject.has(s.project)) byProject.set(s.project, []); byProject.get(s.project).push(s.uid); }
  const id = newGroupId();
  // "Group 3" in the language of the editor: one more than the highest number of the groups named like that
  // (the number may come first in the language: "{0}. csoport")
  const [pre, post = ''] = t('Grupo {0}', '\u0001').split('\u0001');
  const n = 1 + app.project.objects.reduce((m, o) => {
    const g = String(o.group?.name || '');
    if (g.length < pre.length + post.length || !g.startsWith(pre) || !g.endsWith(post)) return m;
    const mid = g.slice(pre.length, g.length - post.length);
    return /^\s*\d+\s*$/.test(mid) ? Math.max(m, +mid) : m;
  }, 0);
  for (const [p, uids] of byProject) p.updateItems(on ? 'Agrupar' : 'Desagrupar', uids, (o) => { o.group = on ? { id, name: t('Grupo {0}', n) } : null; });
  toast(on ? 'Agrupado: um clique numa peça seleciona o grupo todo' : 'Desagrupado');
}
