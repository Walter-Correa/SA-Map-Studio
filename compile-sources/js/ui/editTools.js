// SPDX-License-Identifier: MPL-2.0
// Interface of the editing tools (editor/editTools.js): the free-hand selection loop drawn with the left button, the
// tape measure (button and M key), the turning point of the selection (button and P key), and the inspector block
// that pulls apart faces that share a plane.
import { app, $, $$, esc, store, toast, copyText } from './common.js';
import { t, uiLocale } from './i18n.js';
import { PIVOT_MODES, pivotFor, PivotMarker, separateCoplanar, itemsInLasso, TapeMeasure } from '../editor/editTools.js';
import { newGroupId } from '../editor/project.js';
import { saveSelectionAsPrefab } from './prefabs.js';
import { openBuilder, stopPathPicking } from './builder.js';

const PIVOT_LABEL = { origin: 'Origem', center: 'Centro', base: 'Base', point: 'Ponto' };
const PIVOT_TOAST = { origin: 'Ponto de giro: origem', center: 'Ponto de giro: centro', base: 'Ponto de giro: base', point: 'Ponto de giro: ponto escolhido' };
const num = (v, d = 2) => Number(v).toLocaleString(uiLocale(), { minimumFractionDigits: 0, maximumFractionDigits: d });

// ------------------------------------------------------------------------------------------------ pivot

function setPivotMode(mode, { pick = false } = {}) {
  const ed = app.editor;
  ed.pivotMode = PIVOT_MODES.includes(mode) ? mode : 'origin';
  store.set('pivotMode', ed.pivotMode === 'point' ? 'origin' : ed.pivotMode);          // a picked point is only for this session
  const lbl = $('#btnPivot .lbl');
  if (lbl) lbl.textContent = PIVOT_LABEL[ed.pivotMode];
  $('#btnPivot')?.setAttribute('aria-pressed', String(ed.pivotMode !== 'origin'));
  $$('#popPivot input[name="pivotMode"]').forEach(r => { r.checked = r.value === ed.pivotMode; });
  if (ed.pivotMode === 'point' && (pick || !ed.pivotPoint)) pickPivotPoint();
  ed.attachGizmo();
}

let cancelPick = null;           // gives up picking the turning point (Esc)
function pickPivotPoint() {
  const ed = app.editor;
  stopMeasure();
  stopPathPicking();
  cancelPick?.();
  const prev = ed.clickHook;
  toast('Clique no mapa para escolher o ponto de giro', 'ok', 3500);
  const hook = ed.clickHook = (pt) => {
    ed.pivotPoint = pt.clone();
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

function cyclePivot() {
  const ed = app.editor;
  const i = PIVOT_MODES.indexOf(ed.pivotMode || 'origin');
  let next = PIVOT_MODES[(i + 1) % PIVOT_MODES.length];
  if (next === 'point' && !ed.pivotPoint) next = 'origin';                                // P never stops to ask for a point
  setPivotMode(next);
  toast(PIVOT_TOAST[next], 'ok', 1500);
}

// ------------------------------------------------------------------------------------------------ lasso

function installLasso() {
  const ed = app.editor;
  const host = ed.vp.renderer.domElement.parentElement;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('lasso-layer');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  svg.appendChild(path);
  svg.style.display = 'none';                          // an svg element has no hidden property
  host.appendChild(svg);
  let pts = [];
  const local = (x, y) => { const r = ed.vp.renderer.domElement.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  const draw = () => path.setAttribute('points', pts.map(p => p.join(',')).join(' '));
  ed.lassoHook = {
    begin(x, y) { pts = [local(x, y)]; svg.style.display = ''; draw(); },
    move(e) {
      const p = local(e.clientX, e.clientY);
      const last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 3) { pts.push(p); draw(); }
    },
    cancel() { pts = []; svg.style.display = 'none'; path.setAttribute('points', ''); },
    end(e) {
      const poly = pts;
      this.cancel();
      if (poly.length < 3) return;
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
    else if (b.dataset.m === 'redo') { if (tape.redo()) { ended = false; renderMeasure(); } }
    else if (b.dataset.m === 'copy') copyMeasure();
  });
  host.appendChild(panel);
  tape = new TapeMeasure(app.editor.vp.scene);
  const dom = app.editor.vp.renderer.domElement;
  dom.addEventListener('pointermove', (e) => {
    if (!measuring || ended || !tape.points.length || e.buttons) { if (hoverOn) { hoverOn = false; tape.setHover(null); renderMeasure(); } return; }
    const p = measurePoint(app.editor.surfacePoint(e)?.point, e);
    if (p) { hoverOn = true; tape.setHover(p); renderMeasure(); }
  });
  dom.addEventListener('pointerleave', () => { if (hoverOn) { hoverOn = false; tape.setHover(null); renderMeasure(); } });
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
    const p = app.editor.surfacePoint(e)?.point;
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
    tape.add(measurePoint(pt, e));
    renderMeasure();
    return true;
  };
  ed.clickHook = ownHook;
  panel.hidden = false;
  $('#btnMeasure')?.setAttribute('aria-pressed', 'true');
  renderMeasure();
}

function stopMeasure() {
  if (!measuring) return;
  measuring = false;
  const ed = app.editor;
  if (ed.clickHook === ownHook) ed.clickHook = prevHook;
  prevHook = ownHook = null;
  tape.reset();
  ended = false;
  panel.hidden = true;
  tags.replaceChildren();
  $('#btnMeasure')?.setAttribute('aria-pressed', 'false');
}

function undoMeasure() {
  if (!tape.undo()) return;
  ended = false;
  renderMeasure();
}

function heading(h) { return h === null ? '—' : `${num(h, 1)}°`; }

function renderMeasure() {
  if (!panel) return;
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
    ${groupRow()}
  </div>`;
}

export function bindEditTools() {
  const root = $('#inspector');
  if (!root || !$('.edit-tools', root)) return;
  $('#faceStep', root)?.addEventListener('change', (e) => store.set('faceStep', +e.target.value));
  $$('[data-edit-tool]', root).forEach(b => b.onclick = () => {
    const ed = app.editor;
    if (b.dataset.editTool === 'group') groupSelection(true);
    else if (b.dataset.editTool === 'ungroup') groupSelection(false);
    else if (b.dataset.editTool === 'prefab') saveSelectionAsPrefab();
    else if (b.dataset.editTool === 'regen') openBuilder('repeat');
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

  const pop = $('#popPivot');
  $$('#popPivot input[name="pivotMode"]').forEach(r => r.addEventListener('change', () => { if (r.checked) setPivotMode(r.value, { pick: r.value === 'point' }); }));
  $('#btnPivotPick')?.addEventListener('click', () => { pop.hidden = true; ed.pivotMode = 'point'; pickPivotPoint(); });
  $('#btnMeasure')?.addEventListener('click', () => (measuring ? stopMeasure() : startMeasure()));
  setPivotMode(ed.pivotMode);

  ed.keyHook = (e, k, ctrl) => {
    if (ctrl || e.altKey) return false;
    if (measuring && k === 'escape') { stopMeasure(); return true; }
    if (cancelPick && k === 'escape') { cancelPick(); return true; }
    if (measuring && k === 'backspace') { undoMeasure(); return true; }
    if (k === 'm') { measuring ? stopMeasure() : startMeasure(); return true; }
    if (k === 'p' && !ed.placing) { cyclePivot(); return true; }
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
  const gen = one?.gen && one.gen.type !== 'path';
  return `<div class="insp-label"><span>Grupo</span>${one ? ` <span class="tag" translate="no">${esc(one.name || '')}</span>` : ''}</div>
    <div class="btn-row">
      ${one ? '' : objs.length > 1 ? '<button type="button" class="btn small" data-edit-tool="group" title="Um clique em qualquer peça seleciona o grupo todo (Alt + clique pega só a peça)">Agrupar</button>'
        : '<button type="button" class="btn small" disabled title="Selecione 2 ou mais objetos (Shift + clique) para agrupar. Só objetos entram em grupos.">Agrupar</button>'}
      ${[...ids].some(Boolean) ? '<button type="button" class="btn small" data-edit-tool="ungroup">Desagrupar</button>' : ''}
      ${gen ? '<button type="button" class="btn small" data-edit-tool="regen" title="Abre a repetição com os valores dela para mudar">Mudar repetição</button>' : ''}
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
