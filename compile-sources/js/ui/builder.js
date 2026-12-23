// SPDX-License-Identifier: MPL-2.0
// The Build panel (Montar): pieces along a path clicked on the map, copies of the selection in series (line, grid,
// ring, stairs, spiral) and rooms drawn on the map (ui/roomBuilder.js). The result is shown as see-through ghosts while the settings change and becomes one group of
// the project in one undo step. A repetition keeps its settings, so selecting it later lets them be changed again.
import * as THREE from 'three';
import { app, $, $$, esc, plural, store, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { newGroupId } from '../editor/project.js';
import { pathCurve, pathPieces, pieceLength, fitDistance, REPEAT_TYPES, repeatDefaults, repeatMatrices, transformItem, MAX_PIECES } from '../editor/builder.js';
import { streetRoute } from '../editor/npcRoute.js';
import { stopMeasure } from './editTools.js';
import { closeBrush } from './brush.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { roomSteps, roomsBody, mountRooms, showRooms, hideRooms, setupRoomInput, roomsProjectChanged, roomsProjectEdited } from './roomBuilder.js';
import { terrainSteps, terrainBody, mountTerrain, showTerrain, hideTerrain, terrainProjectChanged, terrainProjectEdited } from './terrainBuilder.js';
import { openScope, closeScope, scopeChanged, nextStep } from '../editor/undoScope.js';
import { listBox, bindList, drawList, showOnMap } from './builtList.js';
import { freeName } from '../editor/builtNames.js';

const YAW_ONLY = new Set(['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']);
const TYPE_NAMES = { line: 'Linha', grid: 'Grade', ring: 'Anel', stairs: 'Escada', spiral: 'Caracol' };
const num = (v, d = 2) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });

let panel = null, tab = 'path';
let ghosts = null, ghostMat = null, line = null, dots = null;
let points = [], undone = [], picking = false, ownHook = null, prevHook = null;
let routed = null;                 // the points of the path through the streets (or null)
let editing = null;                // { groupId, project } while a repetition of the project is being changed
let whole = false;                 // while changing a repetition: the whole group is the base of a new one (a repetition of the repetition)
let drag = null;                   // { i, moved } while a marked point is dragged

// ------------------------------------------------------------------------------------------------ ghosts

function scene() { return app.editor.vp.scene; }

function clearGhosts() {
  if (ghosts) { scene().remove(ghosts); ghosts = null; }
}

function ghostOf(model, it) {
  const o = app.models.instantiate(model);
  if (!o) return null;
  o.traverse(m => { if (m.isMesh) { m.material = ghostMat; m.renderOrder = 3; m.raycast = () => {}; } if (m.isPoints || m.isSprite) m.visible = false; });
  o.position.set(it.x, it.y, it.z);
  o.rotation.set((it.rx || 0) * Math.PI / 180, (it.ry || 0) * Math.PI / 180, (it.rz || 0) * Math.PI / 180, 'ZXY');
  o.userData.noPick = true;
  return o;
}

async function showGhosts(items) {
  clearGhosts();
  if (!ghostMat) ghostMat = new THREE.MeshBasicMaterial({ color: 0x5fb3ff, transparent: true, opacity: 0.35, depthWrite: false });
  const g = new THREE.Group();
  g.userData.noPick = true;
  ghosts = g;
  scene().add(g);
  const shown = items.slice(0, 600);
  await Promise.all([...new Set(shown.map(i => i.model))].map(id => app.models.getModel(id)));
  if (ghosts !== g) return;                                   // replaced meanwhile
  for (const it of shown) { const o = ghostOf(it.model, it); if (o) g.add(o); }
}

// ------------------------------------------------------------------------------------------------ path

function drawPath(curvePts) {
  if (line) { scene().remove(line); line.geometry.dispose(); line.material.dispose(); line = null; }
  if (dots) { scene().remove(dots); const d = dots.children[0]; d?.geometry.dispose(); d?.material.dispose(); dots = null; }     // (the dots share both)
  if (curvePts && curvePts.length >= 2) {
    line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curvePts), new THREE.LineBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true }));
    line.renderOrder = 998;
    scene().add(line);
  }
  if (points.length) {
    dots = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.18, 10, 8), mat = new THREE.MeshBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true });
    for (const p of points) { const d = new THREE.Mesh(geo, mat); d.position.copy(p); d.renderOrder = 999; dots.add(d); }
    scene().add(dots);
  }
}

const field = (id) => $('#' + id, panel);
const val = (id, def = 0) => { const v = parseFloat(String(field(id)?.value ?? '').replace(',', '.')); return Number.isFinite(v) ? v : def; };

function pathModels() {
  return String(field('bpModels').value || '').split(/[\s,;]+/).map(s => parseInt(s, 10)).filter(id => Number.isFinite(id) && app.gd.models.has(id));
}

// The height of the surface at x, y that is nearest to the height z: under a bridge it is the street, not the bridge (null: none)
function surfaceNear(x, y, z) {
  const ed = app.editor;
  const rc = new THREE.Raycaster(new THREE.Vector3(x, y, z + 300), new THREE.Vector3(0, 0, -1), 0, 1300);
  rc.camera = ed.vp.camera;
  let best = null;
  for (const h of rc.intersectObjects(ed.pickTargets(), true)) {
    const u = h.object.userData || {};
    if (u.noPick || h.object.isSprite || u.isLabel || u.isPickup || u.isCheckpoint || u.isMapIcon) continue;
    if (best === null || Math.abs(h.point.z - z) < Math.abs(best - z)) best = h.point.z;
  }
  const water = ed.vp.water?.levelUnder(x, y, z + 300) ?? null;   // (points left under the water stay nearer to its floor)
  return water !== null && (best === null || Math.abs(water - z) < Math.abs(best - z)) ? water : best;
}

async function pathOptions() {
  const models = pathModels();
  await Promise.all(models.map(id => app.models.getModel(id)));
  const boxes = new Map();
  for (const id of models) { const box = app.models.ready.get(id)?.userData.box; if (box) boxes.set(id, box); }
  const touch = field('bpSpacing').value === 'touch';
  return {
    models, boxes,
    spacing: touch ? 'touch' : Math.max(0.2, val('bpEvery', 5)),
    gap: touch ? val('bpGap', 0) : 0,
    yaw: val('bpYaw', 0), follow: field('bpFollow').checked, tilt: field('bpTilt').checked,
    side: val('bpSide', 0), both: field('bpBoth').checked,
    ground: field('bpGround').checked ? surfaceNear : null,
    lift: val('bpLift', 0),
  };
}

// Auto fit: the point i goes to the distance from its neighbor (the previous one; for the first, the next) that makes the pieces
// end right on it (whole pieces in a row, or whole steps of "every so many meters"). Only on straight lines and curves
async function fitPoint(i, keepZ = false) {
  if (!field('bpFit').checked || !['curve', 'lines'].includes(field('bpRoute').value) || points.length < 2) return;
  const target = points[i];
  const opts = await pathOptions();
  if (!opts.models.length || points[i] !== target || points.length < 2) return;      // the points changed meanwhile
  const lengths = opts.spacing === 'touch' ? opts.models.map(id => pieceLength(opts.boxes.get(id), opts.gap)) : [opts.spacing];
  const flat = !opts.tilt;
  const dist = (a, b) => flat ? Math.hypot(b.x - a.x, b.y - a.y) : a.distanceTo(b);
  const k = i === 0 ? 1 : i - 1;                                    // the neighbor that stays
  let first = 0;
  if (opts.spacing === 'touch' && i > 0) for (let j = 1; j < i; j++) first += fitDistance(dist(points[j - 1], points[j]), lengths, first).count;
  const a = points[k], p = points[i];
  const dx = p.x - a.x, dy = p.y - a.y, hd = Math.hypot(dx, dy);
  if (hd < 0.05) return;
  const want = fitDistance(dist(a, p), lengths, first).dist;
  let z = p.z, h = want;
  for (let n = 0; n < 3; n++) {
    if (!flat) h = Math.sqrt(Math.max(0.0001, want * want - (z - a.z) ** 2));
    const x = a.x + dx / hd * h, y = a.y + dy / hd * h;
    if (!keepZ) { const g = surfaceNear(x, y, p.z); z = g === null ? a.z + (p.z - a.z) * h / hd : g; }
    points[i] = new THREE.Vector3(x, y, z);
    if (flat) break;
  }
}

// The marked point under the pointer (on the screen, within a few pixels), or -1
function pointAt(e) {
  const vp = app.editor.vp, rect = vp.renderer.domElement.getBoundingClientRect();
  let best = -1, bd = 12;
  points.forEach((p, i) => {
    const s = p.clone().project(vp.camera);
    if (s.z < -1 || s.z > 1) return;
    const d = Math.hypot(rect.left + (s.x + 1) / 2 * rect.width - e.clientX, rect.top + (1 - s.y) / 2 * rect.height - e.clientY);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

// Dragging a marked point: it follows the surface under the pointer and, with the auto fit, snaps when it is let go
function setupPointDrag() {
  const dom = app.editor.vp.renderer.domElement;
  let hover = false;
  const active = () => panel && !panel.hidden && tab === 'path' && points.length;
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target !== dom || !active()) return;
    const i = pointAt(e);
    if (i < 0) return;
    e.stopPropagation(); e.preventDefault();
    drag = { i, moved: false };
    dom.style.cursor = 'grabbing';
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (drag) {
      e.stopPropagation();
      const hit = app.editor.surfacePoint(e)?.point;
      if (!hit) return;
      points[drag.i] = hit.clone(); drag.moved = true; routed = null;
      drawPath(null); schedulePath();
      return;
    }
    if (e.target !== dom) return;
    const over = !!active() && pointAt(e) >= 0;
    if (over !== hover) { hover = over; dom.style.cursor = over ? 'grab' : 'default'; }
  }, true);
  const end = async (e) => {
    if (!drag) return;
    e.stopPropagation();
    const { i, moved } = drag;
    drag = null; hover = false; dom.style.cursor = 'default';
    if (!moved) return;
    await fitPoint(i);
    routed = null; updatePath();
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

let pathTimer = 0;
function schedulePath() { clearTimeout(pathTimer); pathTimer = setTimeout(updatePath, 120); }

async function curvePoints() {
  const mode = field('bpRoute').value;
  if ((mode === 'roads' || mode === 'walks') && points.length >= 2) {
    if (!routed) {
      const all = [];
      for (let i = 1; i < points.length; i++) {
        const seg = await streetRoute(points[i - 1], points[i], mode === 'roads', 0).catch(() => null);
        if (!seg?.length) { toast('Não achei um caminho pelas ruas entre esses pontos; usei uma linha reta', 'warn'); all.push(points[i - 1], points[i]); continue; }
        for (const p of seg) all.push(new THREE.Vector3(p.x, p.y, p.z));
      }
      routed = all.filter((p, i) => !i || p.distanceTo(all[i - 1]) > 0.05);
    }
    return { pts: routed, smooth: false };
  }
  return { pts: points, smooth: mode === 'curve' };
}

let lastPath = [];
async function updatePath() {
  if (!panel || tab !== 'path') return;
  scopeChanged();
  const { pts, smooth } = await curvePoints();
  const curve = pathCurve(pts, smooth);
  drawPath(curve ? curve.getSpacedPoints(Math.min(400, Math.max(8, Math.round(curve.getLength() / 2)))) : null);
  const opts = await pathOptions();
  opts.corners = smooth ? null : pts;
  lastPath = curve && opts.models.length ? pathPieces(curve, opts) : [];
  showGhosts(lastPath);
  const len = curve ? curve.getLength() : 0;
  field('bpInfo').textContent = !opts.models.length ? 'Escolha as peças (IDs) ou use a seleção.'
    : points.length < 2 ? 'Clique no mapa para marcar pelo menos dois pontos.'
      // (pieces apart, so that the page translation finds each count)
      : [plural(points.length, 'ponto', 'pontos'), `${num(len, 1)} m`, plural(lastPath.length, 'peça', 'peças'), ...(lastPath.length >= MAX_PIECES ? [t('(limite de {0})', MAX_PIECES)] : [])].join(' · ');
}

function setPicking(on) {
  const ed = app.editor;
  if (on && !picking) {
    stopMeasure();
    picking = true;
    prevHook = ed.clickHook;
    const hook = ownHook = (pt, e) => {
      // left behind by another tool that took the clicks meanwhile and gave them back later: it gives the click back too
      if (!picking || ownHook !== hook) { if (ed.clickHook === hook) ed.clickHook = null; return false; }
      const p = pt.clone();
      const level = !!(e?.shiftKey && points.length);
      if (level) p.z = points[points.length - 1].z;
      p.n = nextStep(); points.push(p); undone = []; routed = null;
      fitPoint(points.length - 1, level).finally(schedulePath);
      return true;
    };
    ed.clickHook = ownHook;
  } else if (!on && picking) {
    picking = false;
    if (ed.clickHook === ownHook) ed.clickHook = prevHook;
    prevHook = ownHook = null;
  }
  field('bpPick')?.setAttribute('aria-pressed', String(picking));
}

// Another tool takes the clicks on the map (tape measure, turning point): the marking of points stops first, so that the
// tool gives the clicks back to the editor and not to a marking that may be closed meanwhile
export function stopPathPicking() { if (picking) setPicking(false); }

function createPath() {
  if (!lastPath.length) { toast('Nada para criar: marque os pontos e escolha as peças', 'warn'); return; }
  const p = app.project;
  const id = newGroupId();
  // (the name is kept in the project and shown as it is: translated now, singular and plural as whole texts)
  const name = freeName(p, t(lastPath.length === 1 ? 'Caminho ({0} peça)' : 'Caminho ({0} peças)', lastPath.length));
  const data = lastPath.map((it, i) => ({ kind: 'objects', ...it, group: { id, name, gen: { type: 'path', params: {} }, src: 0, n: i + 1 } }));
  const uids = p.addItems(t('Caminho de peças'), data);
  app.editor.select(uids);
  toast(plural(uids.length, 'peça criada no caminho', 'peças criadas no caminho'));
  points = []; routed = null; lastPath = [];
  clearGhosts(); drawPath(null); updatePath();
}

// ------------------------------------------------------------------------------------------------ repetition

// The base of a repetition: the selected movable items (with their boxes) or, when editing, the base pieces of the group
// (with "the whole group", all its pieces)
function baseItems() {
  const ed = app.editor;
  if (editing) {
    const list = editing.project.objects.filter(o => o.group?.id === editing.groupId && (whole || (o.group.n | 0) === 0));
    return list.map(o => ({ uid: o.uid, kind: 'objects', item: o, project: editing.project }));
  }
  return ed.selectedItems().filter(s => s.kind === 'objects' || YAW_ONLY.has(s.kind)).filter(s => !s.item.attach?.to);
}

// The repetition the selection belongs to (everything selected is in one group made here), or null
function selectedRepetition() {
  const s = app.editor.selectedItems();
  const g = s.length && s.every(x => x.item.group?.gen && x.item.group.id === s[0].item.group.id) ? s[0].item.group : null;
  return g && REPEAT_TYPES.includes(g.gen.type) ? { g, project: s[0].project } : null;
}

// Follows the selection: a repetition selected comes back with its settings, to be changed (also when the panel is opened by
// "Change repetition" in the inspector, after the selection was made)
function syncEditing() {
  const r = selectedRepetition();
  if (r) {
    editing = { groupId: r.g.id, project: r.project };
    whole = false;
    repParams = repeatDefaults(baseFrame(baseItems()).size);
    repParams[r.g.gen.type] = { ...repParams[r.g.gen.type], ...r.g.gen.params };
    field('brType').value = r.g.gen.type;
    renderRepeatFields();
  } else if (editing && !app.editor.selectedItems().some(x => x.item.group?.id === editing.groupId)) { editing = null; whole = false; repParams = null; }
  field('brWhole').checked = whole;
}

function baseFrame(items) {
  const ed = app.editor;
  const box = new THREE.Box3();
  for (const s of items) {
    const node = ed.nodes.get(s.uid);
    if (node) box.expandByObject(node); else box.expandByPoint(new THREE.Vector3(s.item.x, s.item.y, s.item.z));
  }
  const c = box.getCenter(new THREE.Vector3());
  c.z = box.min.z;
  const rz = (items[0]?.item.rz || 0) * Math.PI / 180;
  const f = new THREE.Vector3(-Math.sin(rz), Math.cos(rz), 0);       // the first piece's local +Y on the ground
  return { box, c, f, size: box.getSize(new THREE.Vector3()) };
}

const PARAMS = {
  line: [['count', 'Quantidade', 1], ['dx', 'Passo X (m)', 0.01], ['dy', 'Passo Y (m)', 0.01], ['dz', 'Passo Z (m)', 0.01], ['turn', 'Giro por cópia (°)', 0.5]],
  grid: [['cols', 'Colunas', 1], ['rows', 'Linhas', 1], ['floors', 'Andares', 1], ['dx', 'Passo X (m)', 0.01], ['dy', 'Passo Y (m)', 0.01], ['dz', 'Passo Z (m)', 0.01]],
  ring: [['count', 'Quantidade', 1], ['radius', 'Raio (m)', 0.1], ['arc', 'Arco (°)', 1], ['face', 'Virar para o centro', 'check']],
  stairs: [['count', 'Degraus', 1], ['rise', 'Subida por degrau (m)', 0.01], ['run', 'Avanço por degrau (m)', 0.01], ['dir', 'Direção', 'dir']],
  spiral: [['count', 'Degraus', 1], ['radius', 'Raio (m)', 0.1], ['rise', 'Subida por degrau (m)', 0.01], ['turn', 'Giro por degrau (°)', 0.5]],
};

let repParams = null;              // the values of each kind, kept while the panel is open

function renderRepeatFields() {
  const type = field('brType').value;
  const prm = repParams[type];
  field('brFields').innerHTML = PARAMS[type].map(([k, label, step]) => {
    if (step === 'check') return `<label class="check"><input type="checkbox" data-p="${k}" ${prm[k] !== false ? 'checked' : ''}> ${esc(t(label))}</label>`;
    if (step === 'dir') return `<label class="field">${esc(t(label))}<select data-p="${k}"><option value="y" ${prm[k] !== 'x' ? 'selected' : ''}>${esc(t('Para a frente da peça (Y)'))}</option><option value="x" ${prm[k] === 'x' ? 'selected' : ''}>${esc(t('Para o lado da peça (X)'))}</option></select></label>`;
    return `<label class="field">${esc(t(label))}<input type="number" data-p="${k}" step="${step}" value="${prm[k]}"></label>`;
  }).join('');
  field('brCenterNote').hidden = !(type === 'ring' || type === 'spiral');
}

function readRepeat() {
  const type = field('brType').value;
  const prm = repParams[type];
  $$('[data-p]', field('brFields')).forEach(el => {
    const k = el.dataset.p;
    if (el.type === 'checkbox') prm[k] = el.checked;
    else if (el.tagName === 'SELECT') prm[k] = el.value;
    else { const v = parseFloat(String(el.value).replace(',', '.')); if (Number.isFinite(v)) prm[k] = v; }
  });
  for (const k of ['count', 'cols', 'rows', 'floors']) if (k in prm) prm[k] = Math.max(k === 'count' ? 2 : 1, Math.min(MAX_PIECES, Math.round(prm[k])));
  return { type, prm };
}

let lastRepeat = [];
function updateRepeat() {
  if (!panel || tab !== 'repeat') return;
  // the group being changed is gone (undone, deleted): back to the selection
  if (editing && !editing.project.objects.some(o => o.group?.id === editing.groupId)) { editing = null; whole = false; field('brWhole').checked = false; }
  const base = baseItems();
  field('brBase').textContent = editing && whole ? t('Base: o grupo inteiro ({0} peças). Ele vira a base de uma repetição nova.', base.length)
    : editing ? t('Mudando a repetição: {0} peças de base', base.length)
      : base.length ? t('Base: {0}', plural(base.length, 'item selecionado', 'itens selecionados')) : t('Selecione os objetos que vão ser repetidos.');
  field('brApply').textContent = editing && !whole ? t('Aplicar') : t('Criar');
  field('brApply').title = editing && !whole ? t('Troca as cópias deste grupo pelas novas') : '';
  field('brWholeRow').hidden = !editing;
  field('brCopy').hidden = !editing;
  if (!base.length) { lastRepeat = []; clearGhosts(); field('brInfo').textContent = ''; return; }
  if (!repParams) repParams = repeatDefaults(baseFrame(base).size);
  const { type, prm } = readRepeat();
  const { c, f } = baseFrame(base);
  const center = app.editor.pivotMode === 'point' && app.editor.pivotPoint ? app.editor.pivotPoint : null;
  const all = repeatMatrices(type, prm, c, f, center);
  const mats = all.slice(0, Math.max(1, Math.floor(MAX_PIECES / base.length)));         // the limit counts every piece of every copy
  lastRepeat = [];
  mats.forEach((m, i) => base.forEach((s, k) => lastRepeat.push({ src: k, n: i + 1, kind: s.kind, model: s.item.model, data: s.item, ...transformItem(s.item, m, YAW_ONLY.has(s.kind)) })));
  showGhosts(lastRepeat.filter(r => r.kind === 'objects'));
  field('brInfo').textContent = t('Cópias: {0}. Itens novos: {1}.', mats.length, lastRepeat.length) + (mats.length < all.length || lastRepeat.length >= MAX_PIECES - 1 ? ' ' + t('(limite de {0})', MAX_PIECES) : '');
}

function applyRepeat() {
  const base = baseItems();
  if (!base.length || !lastRepeat.length) { toast('Nada para repetir: selecione a base primeiro', 'warn'); return; }
  const { type, prm } = readRepeat();
  const p = base[0].project;
  const making = !editing || whole;                                 // a new group (with "the whole group": a repetition of the repetition)
  const id = making ? newGroupId() : editing.groupId;
  const name = making ? freeName(app.project, t('Repetição: {0}', t(TYPE_NAMES[type]))) : (base[0].item.group?.name || TYPE_NAMES[type]);
  const gen = { type, params: { ...prm } };
  const baseUids = base.map(s => s.uid);
  const old = making ? [] : p.objects.filter(o => o.group?.id === id && (o.group.n | 0) > 0).map(o => o.uid);
  const copies = lastRepeat.map(r => {
    const copy = JSON.parse(JSON.stringify(r.data));
    for (const k of ['uid', 'origin', 'preComment', 'blankLinesBefore']) delete copy[k];
    const out = { ...copy, kind: r.kind, x: r.x, y: r.y, z: r.z, rz: r.rz };
    if (r.rx !== undefined) { out.rx = r.rx; out.ry = r.ry; }
    if (r.kind === 'objects') out.group = { id, name, gen, src: r.src, n: r.n };
    return out;
  });
  // one undo step: the old copies go, the base gets the group and the new copies come in
  const st = p.undoStack;
  const seq0 = st[st.length - 1]?._seq;
  p.transact(making ? t('Repetir seleção') : t('Mudar repetição'), [...baseUids, ...old], () => {
    const rm = new Set(old);
    p.objects = p.objects.filter(o => !rm.has(o.uid));
    base.forEach((s, k) => { if (s.kind === 'objects') { const o = p.find(s.uid); if (o) o.group = { id, name, gen, src: k, n: 0 }; } });
    return [];
  });
  const first = st[st.length - 1];
  const firstIsMine = first && first._seq !== seq0;
  const uids = p.addItems(t('Repetir seleção'), copies);
  // the two steps become one: the additions join the step before (only when that step is this one)
  const top = st[st.length - 1];
  if (firstIsMine && uids.length && top !== first && st[st.length - 2] === first) {
    st.pop();
    first.before.push(...top.before); first.after.push(...top.after);
  }
  app.editor.syncAll();
  app.editor.select([...baseUids, ...uids]);
  editing = { groupId: id, project: p };
  whole = false; field('brWhole').checked = false;
  toast(plural(uids.length, 'item novo na repetição', 'itens novos na repetição'));
  updateRepeat();
}

// A copy of the repetition being changed (base and copies, same settings) beside it: a new group, to be changed apart
function copyGroup() {
  if (!editing) return;
  const p = editing.project;
  const members = p.objects.filter(o => o.group?.id === editing.groupId);
  if (!members.length) return;
  const box = new THREE.Box3();
  for (const o of members) { const node = app.editor.nodes.get(o.uid); if (node) box.expandByObject(node); else box.expandByPoint(new THREE.Vector3(o.x, o.y, o.z)); }
  const dx = Math.round((box.max.x - box.min.x + 2) * 100) / 100;
  const id = newGroupId(), name = freeName(p, members[0].group.name || t('Grupo'));
  const data = members.map(o => {
    const c = JSON.parse(JSON.stringify(o));
    for (const k of ['uid', 'origin', 'preComment', 'blankLinesBefore']) delete c[k];
    c.x = Math.round((c.x + dx) * 1e4) / 1e4;
    c.group = { ...c.group, id, name };
    return { ...c, kind: 'objects' };
  });
  const uids = p.addItems(t('Copiar grupo'), data);
  app.editor.syncAll();
  app.editor.select(uids);                                          // the copy is the one being changed now
  toast(t(uids.length === 1 ? 'Cópia do grupo criada ao lado ({0} peça)' : 'Cópia do grupo criada ao lado ({0} peças)', uids.length));
}

// ------------------------------------------------------------------------------------------------ panel

function build() {
  panel = document.createElement('div');
  panel.className = 'builder-panel';
  panel.innerHTML = `
    <div class="bp-head"><svg><use href="#i-path"/></svg><b>Montar</b>
      <button type="button" class="btn icon small" data-b="close" title="Fechar" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></div>
    <div class="bp-tabs" role="tablist">
      <button type="button" class="chip" data-tab="path" role="tab">Caminho de peças</button>
      <button type="button" class="chip" data-tab="repeat" role="tab">Repetir seleção</button>
      <button type="button" class="chip" data-tab="rooms" role="tab">Cômodos</button>
      <button type="button" class="chip" data-tab="terrain" role="tab">Terreno</button>
    </div>
    <div class="bp-body" data-body="path">
      ${listBox('path')}
      <label class="field">Peças (IDs, em sequência)<span class="bp-row"><input id="bpModels" placeholder="970, 1408" spellcheck="false"><button type="button" class="btn small" data-b="fromsel" title="Usa os modelos dos objetos selecionados">Da seleção</button></span></label>
      <label class="field">Espaço entre as peças<select id="bpSpacing"><option value="touch">Encostadas, pelo tamanho de cada peça</option><option value="every">Uma a cada tantos metros</option></select></label>
      <div class="pair">
        <label class="field" data-only="every">A cada (m)<input type="number" id="bpEvery" step="0.5" value="5"></label>
        <label class="field" data-only="touch">Folga (m)<input type="number" id="bpGap" step="0.05" value="0"></label>
        <label class="field">Altura extra (m)<input type="number" id="bpLift" step="0.05" value="0"></label>
      </div>
      <div class="pair">
        <label class="field">Giro extra (°)<input type="number" id="bpYaw" step="1" value="0"></label>
        <label class="field">Para o lado (m)<input type="number" id="bpSide" step="0.25" value="0"></label>
      </div>
      <div class="bp-checks">
        <label class="check"><input type="checkbox" id="bpFollow" checked> Seguir a direção</label>
        <label class="check"><input type="checkbox" id="bpTilt"> Inclinar na subida</label>
        <label class="check"><input type="checkbox" id="bpBoth"> Nos dois lados</label>
        <label class="check"><input type="checkbox" id="bpGround" checked> Na superfície</label>
        <label class="check" title="Cada ponto marcado ou arrastado vai para a distância certa para as peças terminarem nele, borda com borda (retas e curvas)"><input type="checkbox" id="bpFit"> Encaixe automático</label>
      </div>
      <label class="field">Traçado<select id="bpRoute"><option value="curve">Curva suave entre os pontos</option><option value="lines">Retas entre os pontos</option><option value="roads">Pelas ruas</option><option value="walks">Pelas calçadas</option></select></label>
      <div class="bp-info" id="bpInfo"></div>
      <div class="bp-actions">
        <button type="button" class="btn small" id="bpPick" data-b="pick" aria-pressed="false" title="Cada clique no mapa marca um ponto (Shift: mesma altura do ponto anterior). Arraste um ponto marcado para mudar o lugar dele"><svg><use href="#i-pin"/></svg>Marcar pontos</button>
        <button type="button" class="btn small" data-b="undo">Desfazer ponto</button>
        <button type="button" class="btn small" data-b="clear">Limpar</button>
        <button type="button" class="btn small primary" data-b="create">Criar</button>
      </div>
    </div>
    <div class="bp-body" data-body="repeat" hidden>
      ${listBox('repeat')}
      <div class="bp-info" id="brBase"></div>
      <label class="field">Tipo<select id="brType">${REPEAT_TYPES.map(k => `<option value="${k}">${esc(t(TYPE_NAMES[k]))}</option>`).join('')}</select></label>
      <div class="bp-fields" id="brFields"></div>
      <div class="bp-note" id="brCenterNote">O centro fica à direita da base, à distância do raio. Com o ponto de giro em "Um ponto escolhido no mapa", ele vira o centro.</div>
      <label class="check" id="brWholeRow" hidden title="Cada cópia leva o grupo todo (base e cópias). O grupo atual vira a base de uma repetição nova e deixa de ser mudado sozinho"><input type="checkbox" id="brWhole"> Repetir o grupo inteiro</label>
      <div class="bp-info" id="brInfo"></div>
      <div class="bp-actions">
        <button type="button" class="btn small" id="brCopy" data-b="copygroup" hidden title="Cria outro grupo igual a este, ao lado, com a mesma repetição, para mudar em separado">Copiar grupo</button>
        <button type="button" class="btn small primary" id="brApply" data-b="apply">Criar</button>
      </div>
    </div>${roomsBody()}${terrainBody()}`;
  for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => e.stopPropagation());
  app.editor.vp.renderer.domElement.parentElement.appendChild(panel);
  // (a path is only its pieces: it is chosen on the map; a repetition chosen opens with its settings)
  const choose = (id) => { app.editor.select(app.project.objects.filter(o => o.group?.id === id).map(o => o.uid)); showOnMap(app.project, id); };
  for (const k of ['path', 'repeat']) bindList($(`[data-built="${k}"]`, panel), { open: choose });
  mountRooms(panel);
  mountTerrain(panel);
  setupRoomInput();
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-body="rooms"], [data-body="terrain"]')) return;            // (the rooms and the terrain have their own handlers)
    const tb = e.target.closest('[data-tab]');
    if (tb) { setTab(tb.dataset.tab); return; }
    const b = e.target.closest('[data-b]');
    if (!b) return;
    const a = b.dataset.b;
    if (a === 'close') closeBuilder();
    else if (a === 'pick') setPicking(!picking);
    else if (a === 'undo') undoPoint();
    else if (a === 'clear') { points = []; undone = []; routed = null; updatePath(); }
    else if (a === 'create') createPath();
    else if (a === 'fromsel') {
      const ids = [...new Set(app.editor.selectedObjects().map(s => s.item.model))];
      if (!ids.length) toast('Selecione um ou mais objetos para usar como peças', 'warn');
      else { field('bpModels').value = ids.join(', '); updatePath(); }
    } else if (a === 'copygroup') copyGroup();
    else if (a === 'apply') applyRepeat();
  });
  panel.addEventListener('input', (e) => {
    if (e.target.closest('[data-body="rooms"], [data-body="terrain"]')) return;
    if (e.target.closest('[data-body="path"]')) { if (e.target.id === 'bpRoute') routed = null; syncSpacing(); schedulePath(); }
    else if (e.target.id === 'brType') { renderRepeatFields(); updateRepeat(); }
    else if (e.target.id === 'brWhole') { whole = e.target.checked; updateRepeat(); }
    else updateRepeat();
  });
  panel.addEventListener('change', async (e) => {
    if (e.target.closest('[data-body="rooms"], [data-body="terrain"]')) return;
    if (e.target.closest('[data-body="path"]')) {
      if (e.target.id === 'bpRoute') routed = null;
      syncSpacing();
      // the auto fit turned on: the points already marked are fitted, one after the other
      if (e.target.id === 'bpFit' && e.target.checked) for (let i = 1; i < points.length; i++) await fitPoint(i);
      if (e.target.id === 'bpFit') routed = null;
      schedulePath();
    } else if (e.target.id !== 'brWhole') updateRepeat();
  });
  const saved = store.get('builder', {});
  if (saved.models) field('bpModels').value = saved.models;
  if (saved.spacing) field('bpSpacing').value = saved.spacing;
  if (saved.fit) field('bpFit').checked = true;
  syncSpacing();
  setupPointDrag();
  app.editor.addEventListener('selection', () => {
    if (panel && !panel.hidden) drawLists();
    if (!panel || panel.hidden || tab !== 'repeat') return;
    syncEditing();
    updateRepeat();
  });
}

// The lists of the paths and of the repetitions (the ones of the rooms and the terrain are drawn by their own tabs)
function drawLists() {
  const ids = new Set(app.editor.selectedObjects().map(s => s.item.group?.id)), one = ids.size === 1 ? [...ids][0] : null;
  for (const k of ['path', 'repeat']) drawList($(`[data-built="${k}"]`, panel), one);
}

function syncSpacing() {
  const touch = field('bpSpacing').value === 'touch';
  $$('[data-only]', panel).forEach(el => { el.hidden = el.dataset.only !== (touch ? 'touch' : 'every'); });
  store.set('builder', { models: field('bpModels').value, spacing: field('bpSpacing').value, fit: field('bpFit').checked });
}

function setTab(name, groupId) {
  tab = name;
  $$('[data-tab]', panel).forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('[data-body]', panel).forEach(b => { b.hidden = b.dataset.body !== name; });
  panel.classList.toggle('wide', name === 'rooms' || name === 'terrain');
  drawLists();
  clearGhosts();
  if (name !== 'rooms') hideRooms();
  if (name !== 'terrain') hideTerrain();
  if (name === 'rooms') { setPicking(false); drawPath(null); showRooms(groupId); } else if (name === 'terrain') { setPicking(false); drawPath(null); showTerrain(groupId); } else if (name === 'path') { drawPath(null); updatePath(); } else {
    setPicking(false); drawPath(null);
    syncEditing();
    if (!repParams) { const base = baseItems(); if (base.length) repParams = repeatDefaults(baseFrame(base).size); }
    if (!repParams) repParams = repeatDefaults(new THREE.Vector3(1, 1, 1));
    renderRepeatFields();
    updateRepeat();
  }
}

// The steps each tab keeps itself: the points of the path, the plan of the rooms and the strokes of the terrain
const pathSteps = { undo: () => points.at(-1)?.n || 0, redo: () => undone.at(-1)?.n || 0, step: (redo) => (redo ? redoPoint() : undoPoint()) };
const steps = () => ({ path: pathSteps, rooms: roomSteps, terrain: terrainSteps }[tab] || null);
function undoPoint() { const p = points.pop(); if (!p) return; p.n = nextStep(); undone.push(p); routed = null; updatePath(); }
function redoPoint() { const p = undone.pop(); if (!p) return; p.n = nextStep(); points.push(p); routed = null; updatePath(); }

// which: the tab; groupId: with "rooms", the construction of the project to change; with "terrain", the terrain
export function openBuilder(which, groupId) {
  closeBrush(); closeTraffic(); closeWater();
  if (!panel) build();
  panel.hidden = false;
  openScope('builder', { local: { undo: () => steps()?.undo() || 0, redo: () => steps()?.redo() || 0, step: (redo) => steps()?.step(redo) } });
  $('#btnBuilder')?.setAttribute('aria-pressed', 'true');
  setTab(which || tab, groupId);
}

export function closeBuilder() {
  if (!panel) return;
  closeScope('builder');
  setPicking(false);
  clearGhosts(); drawPath(null);
  hideRooms();
  hideTerrain();
  panel.hidden = true;
  editing = null; whole = false; repParams = null;
  $('#btnBuilder')?.setAttribute('aria-pressed', 'false');
}

export function setupBuilder() {
  $('#btnBuilder')?.addEventListener('click', () => (panel && !panel.hidden ? closeBuilder() : openBuilder()));
  // the project changed under the panel (undo, another project): the preview follows
  app.on('project-change', (ch) => { if (panel && !panel.hidden) drawLists(); if (panel && !panel.hidden && tab === 'repeat') updateRepeat(); if (panel && !panel.hidden && tab === 'rooms') roomsProjectEdited(ch); if (panel && !panel.hidden && tab === 'terrain') terrainProjectEdited(); });
  app.on('project', () => { roomsProjectChanged(); terrainProjectChanged(); if (panel && !panel.hidden) setTab(tab); });
}
