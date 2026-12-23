// SPDX-License-Identifier: MPL-2.0
// The water editor (Singleplayer): a mode of the map, opened by its button, where the pieces of the game's own water and the lakes of the project are
// picked, moved, reshaped and made. The shapes the game takes are in editor/waterModel.js, what a change does to the pieces beside in
// editor/waterEdit.js, the filling of a basin in editor/waterFill.js, what is drawn over the map in ui/waterMarks.js and the right panel in
// ui/waterPanel.js. While something is dragged the water is drawn as it will be; letting go makes one step of the undo history.
import * as THREE from 'three';
import { app, $, $$, esc, store, toast } from './common.js';
import { t } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { numStep, bindNumSteps } from './numStep.js';
import { renderInspector } from './inspector.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeBrush } from './brush.js';
import { closeTraffic } from './trafficPanel.js';
import { WaterMarks, lineOf, middlesOf } from './waterMarks.js';
import { makeWater } from '../editor/project.js';
import { EDGE, GRID, even, cleanOutline, corner, lakeShape, outlineOk, rectOf, rectPts, resolveWater, waterBox } from '../editor/waterModel.js';
import { waterUnits, withChanges, ringOf, cornerAt, isLake, moveSide, moveCorner, moveShore, hasShore, shoreOf, moveUnits, addCorner, dropCorner, cutOut, connected } from '../editor/waterEdit.js';
import { readGround, readDrawn, floodOf, aroundOf, basinOf, fillBasin, HIDDEN, RECTS } from '../editor/waterFill.js';
import { openScope, closeScope, scopeChanged, DRAFT } from '../editor/undoScope.js';

const NEAR_PX = 11;                               // how near the mouse has to be to a corner (px)
const SNAP_PX = 14;                               // to stick to a corner of another water (px)
const ABOVE = 0.3;                                // m over the ground clicked, so the water does not flicker with it
const NEW = { big: 0.05, small: 0.1, fx: 0, fy: 0, visible: true, shallow: false };
const TOOLS = ['select', 'rect', 'outline', 'fill', 'dry'];

let on = false, tool = 'select', bar = null, own = null, prevHook = null, marks = null, pivot = null;
let units = [], sel = [], at = -1, hover = null, hoverHandle = -1;       // the water as units; the ids picked; the corner picked; what is under the mouse
let drag = null, line = null, busy = null;                               // what is being dragged; the points of the outline being made; the basin being read
let drawn = null;                                                        // the waters on the map (as JSON); null = a preview is
let working = false;                                                     // a change of the tool is being made
const opts = { auto: true, level: 10, depth: 3, brim: false, joined: true };

export const waterOpen = () => on;
export const waterState = () => ({ units: sel.map(unit), at, joined: opts.joined });
const isSp = () => app.project?.mode === 'sp';
const water = () => app.vp?.water;
const unit = (id) => units.find(u => u.id === id);

// ------------------------------------------------------------------------------------------------ the water drawn

// What is on the map: the waters of the project without the ones the map list hides (a piece of the game hidden is not drawn either)
function shownWaters() {
  if (!isSp()) return [];
  const L = app.project.list, hidden = (w) => L.isHidden(w.uid, 'waters');
  return app.project.waters.filter(w => w.of || !hidden(w)).map(w => (w.of && hidden(w) ? { ...w, gone: true } : w));
}

// The map follows the project, always (the tool does not have to be open)
export function watchWater() {
  const update = () => {
    if (!water() || !app.project) return;
    if (!drag && !line) showProject();
    if (!on || working) return;
    if (!isSp()) { closeWater(); return; }
    read();
    setTimeout(() => { if (on && !held) placeGizmo(); }, 0);             // (the editor drops the manipulator when the project changes)
  };
  for (const ev of ['project', 'project-change', 'map-list']) app.on(ev, update);
  app.on('game-data', async () => {
    if (!water()) return;
    try { water().setFile(await app.gd.fs.text('data/water.dat')); drawn = null; update(); } catch { /* the water stays as it was */ }
  });
  update();
}

function showProject() {
  const list = shownWaters(), key = JSON.stringify(list);
  if (key === drawn) return;
  drawn = key;
  water().setWaters(list);
}

function read() {
  const L = app.project.list, list = shownWaters(), was = new Map(sel.map(id => [id, unit(id)?.game?.line]));
  units = waterUnits(resolveWater(water().file, list), list, { locked: (u) => L.isLocked(u, 'waters') });
  // (a piece of the game goes by another id once it is changed, and back when that is undone)
  sel = sel.map(id => unit(id) || (was.get(id) !== undefined && units.find(u => u.game?.line === was.get(id)))).filter(Boolean).map(u => u.id);
  if (sel.length !== 1 || at >= ringOf(unit(sel[0]).data).length) at = -1;
  mark();
  placeGizmo();
  renderInspector();
}

// The water as a change leaves it, without changing the project
function preview(changes, extra = []) {
  const list = [...withChanges(shownWaters(), changes), ...extra];
  water().setWaters(list);
  drawn = null;
  mark(waterUnits(water().resolved, list));
}
function dropPreview() { showProject(); mark(); }

// ------------------------------------------------------------------------------------------------ changing the project

const same = (a, b) => a.length === b.length && a.every((p, i) => ['x', 'y', 'z', 'big', 'small', 'fx', 'fy'].every(k => Math.abs(p[k] - b[i][k]) < 1e-4));

// changes: new data by unit (null = the item goes away); made: the data of new items. A piece of the game back as it is in the file is no change.
// then: what stays picked, from the new ids of the units and the ones of the new items
function commit(label, changes, made = [], then = null) {
  const p = app.project, now = new Map(), fresh = [], game = new Map(water().file.pieces.map(g => [g.key, g]));
  const plain = (d) => { const g = !d.gone && d.of && game.get(d.of); return g && same(d.v, g.v) && d.visible === g.visible && d.shallow === g.shallow ? g : null; };
  const add = (d) => { const w = makeWater({ ...d, uid: '' }); p.waters.push(w); fresh.push(w.uid); return w.uid; };
  const run = () => {
    for (const [id, d] of changes) {
      const i = p.waters.findIndex(w => w.uid === id), g = d && plain(d);
      if (g) now.set(id, 'g' + g.line);
      if (i < 0) { if (d && !g) now.set(id, add(d)); } else if (!d || g) p.waters.splice(i, 1); else p.waters[i] = makeWater({ ...d, uid: id });
    }
    made.forEach(add);
    return fresh;
  };
  working = true;
  try { p.transact(label, [...changes.keys()].filter(id => p.find(id)), run); } finally { working = false; }
  sel = then ? then(fresh) : sel.map(id => now.get(id) || id);
  if (sel.length !== 1) at = -1;
  showProject();
  if (on) read();
}

const apply = (label, changes) => { if (changes?.size) commit(label, changes); else { dropPreview(); read(); } };
const free = () => sel.filter(id => !unit(id).locked);
const lockedToast = () => toast(t('Água travada na lista do mapa: destrave para mudar.'), 'warn', 4000);

// A change of the panel: fn(units, ids) of editor/waterEdit.js
export function changeWater(label, fn) {
  if (!free().length) { lockedToast(); read(); return; }
  apply(label, fn(units, free()));
}

export function deleteWater() {
  const u = sel.length === 1 && unit(sel[0]);
  if (at >= 0 && u && isLake(u.data) && !u.locked && ringOf(u.data).length > 3) {        // a corner of an outline
    const d = dropCorner(u.data, at);
    if (d) { at = -1; commit('Apagar canto da água', new Map([[u.id, d]])); return; }
  }
  const list = free().map(unit);
  if (!list.length) { lockedToast(); return; }
  commit(list.length > 1 ? 'Apagar águas' : 'Apagar água', new Map(list.map(o => [o.id, o.data.of ? { ...o.data, gone: true } : null])), [], () => []);
  if (list.some(o => o.data.of)) toast(t('Água do jogo apagada. Ela volta pela lista do mapa ou com Ctrl+Z.'), 'ok', 4000);
}

// The pieces of the game changed or deleted back to what they are in the file
export function restoreWater(uids = free()) {
  const p = app.project, keys = new Map(uids.map(id => [id, p.find(id)?.of]).filter(([, of]) => of));
  if (!keys.size) return;
  const back = water().file.pieces.filter(g => [...keys.values()].includes(g.key)).map(g => 'g' + g.line);
  commit('Voltar à água do jogo', new Map([...keys.keys()].map(id => [id, null])), [], () => (on ? back : []));
}

export function duplicateWater() {
  const list = sel.map(unit), b = boxOfUnits(list), by = even(Math.min(60, Math.max(10, (b.x1 - b.x0) * 0.15)));
  const made = list.map(u => {                                           // beside the original: over it the copy would not be seen
    const { uid, seed, ...d } = JSON.parse(JSON.stringify(u.data));
    if (!isLake(d)) return { ...d, of: '', v: d.v.map(p => corner({ ...p, x: p.x + by, y: p.y + by })) };
    return d.rects ? { ...d, rects: d.rects.map(r => r.map(v => v + by)) } : { ...d, pts: d.pts.map(q => q.map(v => v + by)) };
  });
  commit(made.length > 1 ? 'Duplicar águas' : 'Duplicar água', new Map(), made, (fresh) => fresh);
}

// A lake of several pieces as separate ones, each with its corners
export function splitLake() {
  const u = unit(sel[0]);
  if (u.locked) { lockedToast(); return; }
  const { uid, rects, pts, seed, ...rest } = JSON.parse(JSON.stringify(u.data));
  const parts = lakeShape(u.data).map(s => ({ ...rest, pts: s.length === 4 ? rectPts([Math.min(...s.map(p => p[0])), Math.min(...s.map(p => p[1])), Math.max(...s.map(p => p[0])), Math.max(...s.map(p => p[1]))]) : s }));
  commit('Separar o lago em peças', new Map([[u.id, null]]), parts, (fresh) => fresh);
}

export function selectConnected() { sel = connected(units, sel); at = -1; read(); }

export function boxOfUnits(list) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, z: 0 };
  for (const u of list) { const w = waterBox(u.data); b.x0 = Math.min(b.x0, w.x0); b.y0 = Math.min(b.y0, w.y0); b.x1 = Math.max(b.x1, w.x1); b.y1 = Math.max(b.y1, w.y1); b.z += w.z / list.length; }
  return b;
}

export function focusWater(list = sel.map(unit)) {
  const b = boxOfUnits(list), d = Math.min(400, Math.max(25, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) * 0.6));
  app.vp.fly.setPose(new THREE.Vector3((b.x0 + b.x1) / 2 - d * 0.7, (b.y0 + b.y1) / 2 - d * 0.7, b.z + d * 0.8), Math.PI / 4, -0.65);
  app.streamer.invalidate();
}

const mark = (list = units) => marks?.draw({ list, sel, hover, at, hoverHandle, line, drag, edit: tool === 'select' });

// ------------------------------------------------------------------------------------------------ the mouse

const rc = new THREE.Raycaster(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), UP = new THREE.Vector3(0, 0, 1);
function ray(e) { rc.setFromCamera(app.vp.ndc(e), app.vp.camera); return rc.ray; }
function onPlane(e, z) { const r = ray(e), p = r.intersectPlane(new THREE.Plane(UP, -z), new THREE.Vector3()); return p && p.distanceTo(r.origin) < 8000 ? p : null; }
function farPx(e, p) {
  const r = app.vp.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3(...p).project(app.vp.camera);
  return v.z > 1 ? Infinity : Math.hypot(r.left + (v.x + 1) / 2 * r.width - e.clientX, r.top + (1 - v.y) / 2 * r.height - e.clientY);
}

// The ground, object or water under the mouse (surfacePoint gives a place in the air when there is none)
function solidUnder(e) { const s = app.editor.surfacePoint(e); return s?.object || s?.water ? s : null; }

// The waters under the mouse that nothing hides, the nearest first
function unitsUnder(e) {
  const r = ray(e).clone(), hits = [];
  for (const p of water().resolved.pieces) {
    for (const [i, j, k] of p.v.length === 4 ? [[0, 1, 2], [3, 2, 1]] : [[0, 1, 2]]) {
      const h = r.intersectTriangle(va.copy(p.v[i]), vb.copy(p.v[j]), vc.copy(p.v[k]), false, new THREE.Vector3());
      if (h) { hits.push([h.distanceTo(r.origin), p.uid || 'g' + p.line]); break; }
    }
  }
  const front = hits.length && solidUnder(e)?.point, far = front ? front.distanceTo(r.origin) + 0.5 : Infinity;
  return [...new Set(hits.filter(h => h[0] <= far && unit(h[1])).sort((a, b) => a[0] - b[0]).map(h => h[1]))];
}

// The corner of the water picked that is under the mouse, or the middle of a side (counted after the corners)
function handleUnder(e) {
  const u = tool === 'select' && sel.length === 1 && unit(sel[0]);
  if (!u || u.locked) return -1;
  if (hasShore(u.data)) return shoreUnder(e, u.data);
  const n = ringOf(u.data).length;
  let best = -1, d = NEAR_PX;
  for (let i = 0; i < n; i++) { const c = cornerAt(u.data, i), k = farPx(e, [c.x, c.y, c.z]); if (k < d) { d = k; best = i; } }
  // (an arrow of the manipulator may be over the middle of a side: what is seen on top is what moves)
  if (best < 0 && !app.editor.gizmoUnderPointer(e, true)) for (const m of middlesOf(u.data)) { const k = farPx(e, m.slice(0, 3)); if (k < d) { d = k; best = n + m[3]; } }
  return best;
}

// The same on the shore of a filled basin: a side anywhere on its line, or a corner (counted after the sides)
function shoreUnder(e, d) {
  const { sides, corners } = shoreOf(d);
  let best = -1, near = NEAR_PX;
  corners.forEach((c, i) => { const k = farPx(e, [c.x, c.y, d.z]); if (k < near) { near = k; best = sides.length + i; } });
  if (best >= 0 || app.editor.gizmoUnderPointer(e, true)) return best;
  const p = onPlane(e, d.z);
  if (!p) return -1;
  sides.forEach((s, i) => {
    const along = Math.max(s.lo, Math.min(s.hi, s.axis ? p.x : p.y)), k = farPx(e, s.axis ? [along, s.at, d.z] : [s.at, along, d.z]);
    if (k < near) { near = k; best = i; }
  });
  return best;
}

// A corner of another water near the mouse, to stick to: [x, y, z] (Alt: none)
function cornerNear(e, skip = null) {
  if (e.altKey) return null;
  let best = null, d = SNAP_PX;
  for (const u of units) {
    if (u.id === skip) continue;
    ringOf(u.data).forEach((_, i) => {
      const c = cornerAt(u.data, i), k = Math.abs(c.x) < EDGE && Math.abs(c.y) < EDGE ? farPx(e, [c.x, c.y, c.z]) : Infinity;
      if (k < d) { d = k; best = [c.x, c.y, c.z]; }
    });
  }
  return best;
}

const inMap = (v) => Math.max(GRID - EDGE, Math.min(EDGE - GRID, even(v)));
// Where a new water starts: the place and the level (typed, of the corner it sticks to, or of what was clicked)
function startAt(e) {
  const c = cornerNear(e);
  if (opts.auto && c) return { x: inMap(c[0]), y: inMap(c[1]), z: c[2] };
  const s = opts.auto ? solidUnder(e) : null;
  if (opts.auto && !s) { toast(t('Não há superfície nem água nesse lugar. Clique em outro ou desmarque "Nível do lugar clicado".'), 'warn', 5000); return null; }
  const z = s ? Math.round((s.point.z + (s.water ? 0 : ABOVE)) * 10) / 10 : opts.level, p = s ? s.point : onPlane(e, z);
  return p && { x: inMap(c ? c[0] : p.x), y: inMap(c ? c[1] : p.y), z };
}
function nextAt(e, z) { const c = cornerNear(e), p = c ? { x: c[0], y: c[1] } : onPlane(e, z); return p && [inMap(p.x), inMap(p.y)]; }

function down(e) {
  if (e.button !== 0) return;
  const ed = app.editor;
  if (ed.clickHook !== own) { closeWater(); return; }
  const h = handleUnder(e);
  if (tool === 'select' && h < 0 && ed.gizmoUnderPointer(e)) return;     // (the corners go before the manipulator)
  e.stopPropagation();
  document.activeElement?.blur?.();
  if (tool === 'outline') { outlineClick(e); return; }
  if (tool === 'fill') { fillAt(e); return; }
  drag = { kind: 'click', x0: e.clientX, y0: e.clientY };
  if (tool !== 'select') {
    const s = startAt(e);
    drag = s && { ...drag, kind: tool, from: s, z: s.z };
    return;
  }
  if (h < 0) return;
  if (hasShore(unit(sel[0]).data)) {
    const { data } = unit(sel[0]), { sides, corners } = shoreOf(data), c = corners[h - sides.length], [a, b] = c ? [] : lineOf(sides[h], data.z), start = c ? [c.x, c.y, data.z] : a.map((v, i) => (v + b[i]) / 2);
    Object.assign(drag, { kind: 'handle', i: h, side: true, shore: true, start, from: onPlane(e, data.z) });
    return;
  }
  const d = unit(sel[0]).data, n = ringOf(d).length, i = h < n ? h : h - n, c = h < n ? cornerAt(d, i) : null;
  const start = c ? [c.x, c.y, c.z] : middlesOf(d).find(m => m[3] === i);
  Object.assign(drag, { kind: 'handle', i, side: h >= n, start, from: onPlane(e, start[2]) });
}

function move(e) {
  if (app.editor.clickHook !== own) { closeWater(); return; }            // another tool took the clicks on the map
  if (line && !e.buttons) { line.to = nextAt(e, line.z); outlinePreview(); return; }
  if (!drag) {
    if (e.buttons || e.target !== app.vp.renderer.domElement) return;
    const h = handleUnder(e), id = tool === 'select' && h < 0 ? unitsUnder(e)[0] || null : null;
    app.vp.renderer.domElement.style.cursor = h >= 0 ? 'move' : tool !== 'select' ? 'crosshair' : id ? 'pointer' : 'default';
    if (h !== hoverHandle || id !== hover) { hoverHandle = h; hover = id; mark(); }
    return;
  }
  if (drag.kind === 'click' || (!drag.active && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4)) return;
  drag.active = true;
  if (drag.kind === 'handle') { pull(e); return; }
  const p = nextAt(e, drag.z);
  if (!p) return;
  const r = [Math.min(p[0], drag.from.x), Math.min(p[1], drag.from.y), Math.max(p[0], drag.from.x), Math.max(p[1], drag.from.y)];
  drag.rect = r[2] > r[0] && r[3] > r[1] ? r : null;
  hint(drag.rect ? t('{0} x {1} m, no nível {2}', r[2] - r[0], r[3] - r[1], drag.z) : null);
  if (drag.kind === 'dry') mark(); else preview(new Map(), drag.rect ? [{ ...NEW, uid: 'draft', type: 'lake', pts: rectPts(drag.rect), z: drag.z }] : []);
}

// A corner or a side of the water picked follows the mouse
function pull(e) {
  const u = unit(sel[0]), snap = cornerNear(e, u.id), p = snap ? { x: snap[0], y: snap[1] } : onPlane(e, drag.start[2]);
  if (!p || !drag.from) return;
  const dx = p.x - (snap ? drag.start[0] : drag.from.x), dy = p.y - (snap ? drag.start[1] : drag.from.y);
  if (drag.shore) drag.changes = moveShore(units, u.id, drag.i, dx, dy);
  else if (drag.side && isLake(u.data) && !rectOf(u.data)) {                  // a new corner in the middle of a side of the outline, already being pulled
    const d = addCorner(u.data, drag.i), c = d.pts[drag.i + 1];
    d.pts[drag.i + 1] = [even(c[0] + dx), even(c[1] + dy)];
    drag.changes = new Map([[u.id, d]]);
  } else drag.changes = drag.side ? moveSide(units, u.id, drag.i, dx, dy, opts.joined) : moveCorner(units, u.id, drag.i, dx, dy, opts.joined, e.shiftKey);
  const mine = drag.changes?.get(u.id);
  drag.bad = !mine || (!!mine.pts && !outlineOk(mine.pts));
  hint(drag.bad && mine ? t('As bordas não podem se cruzar: solte para voltar.') : null);
  if (!drag.bad) preview(drag.changes);
}

function up(e) {
  if (!drag || e.button > 0) return;
  const was = drag;
  drag = null;
  hint();
  if (was.kind === 'handle') {
    if (!was.side) at = was.i; else if (was.active) at = -1;
    if (was.active && !was.bad) apply(was.side ? 'Mudar a borda da água' : 'Mover canto da água', was.changes); else { dropPreview(); read(); }
    return;
  }
  if (was.kind === 'click') { pick(e); return; }
  if (!was.rect) { dropPreview(); toast(t('Segure o botão do mouse e arraste para marcar o retângulo.'), 'warn'); return; }
  if (was.kind === 'rect') { addLake({ pts: rectPts(was.rect), z: was.z }); return; }
  const { changes, made } = cutOut(units, was.rect);
  if (changes.size) commit('Secar área', changes, made, () => []); else { mark(); toast(t('Não há água nessa área.'), 'warn'); }
}

// What is under the mouse; again at the same place, the next water under it. Shift or Ctrl adds and takes away
function pick(e) {
  const under = unitsUnder(e), more = e.shiftKey || e.ctrlKey || e.metaKey;
  at = -1;
  // (an item of the project and no water there: it is selected, which closes this tool)
  if (!under.length && !more && app.editor.itemUnder(e)) { closeWater(); app.editor.pick(e); return; }
  if (!under.length) { if (!more) sel = []; }
  else if (more) sel = sel.includes(under[0]) ? sel.filter(id => id !== under[0]) : [...sel, under[0]];
  else sel = [under[(sel.length === 1 ? under.indexOf(sel[0]) + 1 : 0) % under.length]];
  read();
}

function addLake(d) {
  setTool('select');
  commit('Criar água', new Map(), [{ ...NEW, type: 'lake', ...d }], (fresh) => fresh);
}

// ------------------------------------------------------------------------------------------------ outline

function outlineClick(e) {
  if (!line) {
    const s = startAt(e);
    if (s) { line = { pts: [[s.x, s.y]], z: s.z, to: null }; scopeChanged(); mark(); hint(t('Nível {0}. Clique nos próximos cantos; Backspace tira o último.', s.z)); }
    return;
  }
  const p = nextAt(e, line.z), last = line.pts[line.pts.length - 1];
  if (!p) return;
  if (line.pts.length > 2 && (farPx(e, [...line.pts[0], line.z]) < SNAP_PX || String(p) === String(last))) { closeOutline(); return; }   // (the first point, or a double click)
  if (String(p) !== String(last)) line.pts.push(p);
  line.to = null;
  outlinePreview();
}

function outlinePreview() {
  const pts = cleanOutline(line.to ? [...line.pts, line.to] : line.pts), ok = outlineOk(pts);
  hint(ok ? t('Feche no primeiro ponto, com dois cliques ou com Enter.') : pts.length > 2 ? t('As bordas não podem se cruzar.') : t('Nível {0}. Clique nos próximos cantos; Backspace tira o último.', line.z));
  if (ok) preview(new Map(), [{ ...NEW, uid: 'draft', type: 'lake', pts, z: line.z }]); else dropPreview();
}

function closeOutline() {
  const pts = cleanOutline(line.pts), z = line.z;
  if (!outlineOk(pts)) { toast(pts.length < 3 ? t('O contorno precisa de pelo menos três cantos.') : t('As bordas não podem se cruzar.'), 'warn'); return; }
  line = null; scopeChanged();
  addLake({ pts, z });
}

function dropOutline() { line = null; dropPreview(); hint(); scopeChanged(); }
function dropLastCorner() { line.pts.pop(); if (line.pts.length) outlinePreview(); else dropOutline(); }

// ------------------------------------------------------------------------------------------------ filling a basin

const projectCols = () => app.project.objects.map(o => ({ model: app.gd.models.get(o.model)?.model, node: app.editor.nodes.get(o.uid) })).filter(e => e.model && e.node)
  .map(({ model, node }) => { node.updateMatrixWorld(true); return { model, matrix: node.matrixWorld.clone() }; });

const LOWER = 10, FAULT = 0.03;                   // steps of 5 cm a full basin may be lowered, and m2 of it dry or of water outside that nobody sees
// The lake of the place clicked: { rects, z, seed, depth }, or null with the reason said. level: null = by the bar (the depth at the click or the brim)
async function basinAt(x, y, at, level = null) {
  const mine = busy = {};
  hint(t('Lendo o terreno em volta…'));
  const g = await readGround(app, x, y, projectCols(), () => busy !== mine);
  if (busy !== mine) return null;
  const done = () => { busy = null; if (on) hint(); };
  const basin = g ? basinOf(g, x, y, at) : null, floor = basin?.floor, start = basin?.start;
  if (!basin || !Number.isFinite(floor)) { done(); toast(t('Não consegui ler o terreno nesse lugar.'), 'error', 5000); return null; }
  // (the brim: as high as the water stays inside, under the land around it by as much as its waves need to not be seen over it)
  const top = Math.floor((basin.spill - HIDDEN) * 10) / 10;
  if (top - floor < 0.3) { done(); toast(t('Esse lugar não é uma bacia: a água escorreria. Clique na parte mais funda de um buraco ou vale fechado, ou desenhe o contorno.'), 'warn', 7000); return null; }
  let z = level ?? (opts.brim ? top : Math.round((floor + opts.depth) * 10) / 10);
  if (z > top) { z = top; toast(t('Acima do nível {0} a água sairia da bacia: o lago ficou nesse nível.', top), 'warn', 6000); }
  const flood = floodOf(g, start, z), nodes = app.project.objects.map(o => app.editor.nodes.get(o.uid)).filter(Boolean);
  const drawn = flood && await readDrawn(app, g, aroundOf(g, flood.box), z + 2, nodes, () => busy !== mine);
  if (busy !== mine) return null;
  // (at the brim: a little lower while some of the shore stays dry or the water is seen outside, where the ground beyond the rim is as low as it)
  let f = flood && fillBasin(g, start, z, drawn);
  const fault = (o) => o.out + o.dry * 2;
  // (a lake that already took all the rectangles there are has its dry parts for that: lowering it would not help. The editor breathes between two tries)
  if (f && level === null && opts.brim) for (let i = 1; i <= LOWER && fault(f) > FAULT && f.rects.length < RECTS; i++) {
    await new Promise(r => setTimeout(r));
    if (busy !== mine) return null;
    const lower = Math.round((top - i / 20) * 100) / 100, o = lower - floor >= 0.3 ? fillBasin(g, start, lower, drawn) : null;
    if (o && fault(o) < fault(f) - 0.02) { f = o; z = lower; }
  }
  done();
  if (!f) { toast(t('O nível está abaixo da superfície desse lugar.'), 'warn', 5000); return null; }
  return { rects: f.rects, z, seed: [even(x), even(y), Math.round(floor * 100) / 100], depth: f.depth };
}

async function fillAt(e) {
  const s = app.editor.groundPointFromEvent(e), p = app.project;
  if (busy || !s) return;
  const b = await basinAt(s.x, s.y, s.z);
  if (!b || !on || app.project !== p) return;
  addLake({ rects: b.rects, z: b.z, seed: b.seed });
  toast(t('Lago feito: nível {0}, até {1} m de profundidade.', b.z, Math.round(b.depth * 10) / 10), 'ok', 4500);
}

// The shore of a filled lake worked out again for its level (or for the ground changed around it)
export async function refillLake() {
  const u = unit(sel[0]), p = app.project;
  if (u.locked) { lockedToast(); return; }
  if (busy) return;
  const b = await basinAt(u.data.seed[0], u.data.seed[1], u.data.z - 0.5, u.data.z), w = app.project === p && p.find(u.id);
  if (b && w) commit('Refazer a margem do lago', new Map([[u.id, { ...w, rects: b.rects, z: b.z }]]));
}

// ------------------------------------------------------------------------------------------------ the gizmo

let held = null;                                  // where the manipulator started
function placeGizmo() {
  const ed = app.editor, tc = ed.tc, list = tool === 'select' ? free().map(unit) : [];
  if (!list.length) { if (tc.object === pivot) { tc.detach(); ed.gizmo.visible = false; } return; }
  const b = boxOfUnits(list);
  pivot.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z);
  pivot.updateMatrixWorld(true);
  tc.attach(pivot);
  tc.setMode('translate');
  tc.setSpace('world');
  tc.showX = tc.showY = tc.showZ = true;
  tc.enabled = true;
  ed.gizmo.visible = true;
}
function gizmoMoved() {
  if (!held || app.editor.tc.object !== pivot) return;
  const d = pivot.position.clone().sub(held.at);
  held.changes = moveUnits(units, held.ids, d.x, d.y, Math.round(d.z * 20) / 20, opts.joined);
  if (held.changes) preview(held.changes);
}
function gizmoHeld(e) {
  if (on && e.value && app.editor.tc.object === pivot) { held = { at: pivot.position.clone(), ids: free(), changes: null }; return; }
  if (!held || e.value) return;
  const was = held;
  held = null;
  setTimeout(() => { if (on) apply('Mover água', was.changes); }, 0);    // (the editor drops the manipulator when a drag ends)
}

// ------------------------------------------------------------------------------------------------ the bar and the keys

const HINTS = {
  select: () => t('Clique numa água para escolher (Shift junta outras). Arraste os cantos e as bordas dela para mudar a forma.'),
  rect: () => t('Arraste no mapa para marcar o retângulo.'),
  outline: () => t('Clique em cada canto do lago, na ordem, com o formato que quiser.'),
  fill: () => t('Clique no fundo de um buraco ou vale: o editor acha a margem pelo terreno.'),
  dry: () => t('Arraste no mapa para tirar a água de dentro do retângulo.'),
};
function hint(text = null) { $('#waterHint', bar).textContent = text || HINTS[tool](); }

function buildBar() {
  const b = (id, icon, name, tip) => `<button type="button" class="btn small" data-water="${id}" title="${esc(tip)}"><svg><use href="#${icon}"/></svg>${esc(name)}</button>`;
  bar = document.createElement('div');
  bar.className = 'door-bar water-bar';
  bar.id = 'waterBar';
  bar.hidden = true;
  bar.innerHTML = `<div class="water-bar-row"><b>${esc(t('Água'))}</b>
      ${b('select', 'i-move', t('Escolher'), t('Escolher, mover e mudar a forma das águas do mapa'))}${b('rect', 'i-water-rect', t('Retângulo'), t('Água nova num retângulo arrastado no mapa'))}${b('outline', 'i-water-outline', t('Contorno'), t('Lago ou piscina de qualquer formato, clicando nos cantos'))}${b('fill', 'i-water', t('Encher'), t('Enche um buraco ou vale do terreno e acha a margem sozinho'))}${b('dry', 'i-water-dry', t('Secar área'), t('Tira a água de dentro de um retângulo arrastado no mapa'))}
      <button type="button" class="btn small primary" data-water="done"><svg><use href="#i-check"/></svg>${esc(t('Concluir'))}</button></div>
    <div class="water-bar-row" id="waterOpts">
      <label class="check" data-for="select" title="${esc(t('As peças vizinhas esticam ou encolhem junto, para não abrir buracos na água'))}"><input type="checkbox" data-opt="joined"> ${esc(t('Manter as vizinhas unidas'))}</label>
      <label class="check" data-for="rect outline"><input type="checkbox" data-opt="auto"> ${esc(t('Nível do lugar clicado'))}</label>
      <label class="water-num" data-for="rect outline" data-off="auto"><span>${esc(t('Nível (Z)'))}</span>${numStep('<input type="number" data-opt="level" step="0.5" min="-500" max="2000">')}</label>
      <label class="check" data-for="fill"><input type="checkbox" data-opt="brim"> ${esc(t('Até a borda da bacia'))}</label>
      <label class="water-num" data-for="fill" data-off="brim"><span>${esc(t('Profundidade no clique (m)'))}</span>${numStep('<input type="number" data-opt="depth" step="0.5" min="0.5" max="300">')}</label>
    </div>
    <div class="water-hint" id="waterHint" aria-live="polite"></div>`;
  addMapBar(bar);
  bindNumSteps(bar);
  bar.addEventListener('click', (e) => { const id = e.target.closest('[data-water]')?.dataset.water; if (id === 'done') closeWater(); else if (id) setTool(id); });
  bar.addEventListener('change', (e) => {
    const k = e.target.dataset.opt;
    if (!k) return;
    if (e.target.type === 'checkbox') opts[k] = e.target.checked;
    else { const v = parseFloat(String(e.target.value).replace(',', '.')); if (Number.isFinite(v)) opts[k] = Math.max(+e.target.min, Math.min(+e.target.max, v)); e.target.value = opts[k]; }
    store.set('waterTool', { ...opts });
    showBar();
    if (line && !opts.auto) { line.z = opts.level; outlinePreview(); }
  });
}

function showBar() {
  for (const el of $$('[data-opt]', bar)) if (el.type === 'checkbox') el.checked = opts[el.dataset.opt]; else el.value = opts[el.dataset.opt];
  for (const el of $$('[data-for]', bar)) el.hidden = !el.dataset.for.split(' ').includes(tool) || !!(el.dataset.off && opts[el.dataset.off]);
  $('#waterOpts', bar).hidden = tool === 'dry';
  for (const b of $$('[data-water]:not(.primary)', bar)) { b.classList.toggle('active', b.dataset.water === tool); b.setAttribute('aria-pressed', String(b.dataset.water === tool)); }
}

function setTool(k) {
  tool = TOOLS.includes(k) ? k : 'select';
  line = drag = busy = hover = null; hoverHandle = -1;
  if (tool !== 'select') { sel = []; at = -1; }
  showProject();
  showBar();
  hint();
  read();
}

function keys(e) {
  if (!on || document.querySelector('dialog[open]:not(.docked)') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Escape') {
    if (line) dropOutline();
    else if (drag || busy) { drag = busy = null; dropPreview(); hint(); }
    else if (tool !== 'select') setTool('select');
    else if (sel.length) { sel = []; read(); } else closeWater();
  } else if (line && (k === 'Backspace' || k === 'Delete')) dropLastCorner();
  else if (line && k === 'Enter') closeOutline();
  else if (sel.length && k === 'Delete') deleteWater();
  else if (sel.length && ctrl && k === 'd') duplicateWater();
  else if (sel.length && !ctrl && !e.altKey && k === 'f') focusWater();
  else return;
  e.preventDefault();
  e.stopPropagation();
}

// ------------------------------------------------------------------------------------------------ opening and closing

export function openWater() {
  if (on || !isSp()) return;
  const ed = app.editor;
  if (!water()) { toast(t('Esta pasta do GTA não tem o arquivo de água (data/water.dat).'), 'error', 5000); return; }
  stopMeasure(); closeBuilder(); closeBrush(); closeTraffic(); app.emit('map-tool', 'water');
  if (!bar) buildBar();
  if (!marks) { marks = new WaterMarks(app.vp.scene); pivot = new THREE.Object3D(); app.vp.scene.add(pivot); }
  Object.assign(opts, store.get('waterTool', {}));
  ed.clearSelection();
  on = true;
  openScope('water', { local: { undo: () => (line ? DRAFT : 0), redo: () => 0, step: dropLastCorner } });
  prevHook = ed.clickHook;
  // (a click does not select objects meanwhile. Left behind by another tool that took the clicks and gives them back later, it gives the click back too)
  const hook = own = ed.clickHook = () => { if (on && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  ed.externalGizmo = { object: null, mode: () => 'translate', toggle() {} };
  $('#btnWater')?.setAttribute('aria-pressed', 'true');
  marks.visible = true;
  bar.hidden = false;
  setTool('select');
}

export function closeWater() {
  if (!on) return;
  on = false;
  closeScope('water');
  const ed = app.editor;
  line = drag = busy = held = hover = null; sel = []; at = -1;
  showProject();
  $('#btnWater')?.setAttribute('aria-pressed', 'false');
  bar.hidden = true;
  marks.visible = false;
  if (ed.clickHook === own) ed.clickHook = prevHook;
  own = prevHook = null;
  ed.externalGizmo = null;
  if (ed.tc.object === pivot) ed.tc.detach();
  app.vp.renderer.domElement.style.cursor = '';
  ed.attachGizmo();
  renderInspector();
}

// An item of the map list: the tool opens on it
function selectWater(uid) {
  const w = app.project.find(uid);
  if (!w) return;
  openWater();
  if (!on) return;
  setTool('select');
  sel = unit(uid) ? [uid] : [];
  read();
  focusWater([{ data: w }]);
}

export function setupWaterTool() {
  const ed = app.editor, dom = app.vp.renderer.domElement;
  $('#btnWater')?.addEventListener('click', () => (on ? closeWater() : openWater()));
  app.on('map-tool', (who) => { if (who === 'door' || who === 'walk') closeWater(); });
  dom.parentElement.addEventListener('pointerdown', (e) => { if (on && e.target === dom) down(e); }, true);
  window.addEventListener('pointermove', (e) => { if (on && !held) move(e); });
  window.addEventListener('pointerup', (e) => { if (on) up(e); }, true);
  window.addEventListener('pointercancel', () => { if (on && drag) { drag = null; dropPreview(); } });
  window.addEventListener('keydown', keys, true);
  ed.tc.addEventListener('objectChange', gizmoMoved);
  ed.tc.addEventListener('dragging-changed', gizmoHeld);
  ed.on('selection', () => { if (on && ed.selection.length) closeWater(); });
  app.on('project', closeWater);
  app.on('water-select', selectWater);
}
