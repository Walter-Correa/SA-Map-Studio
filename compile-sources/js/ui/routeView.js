// SPDX-License-Identifier: MPL-2.0
// The route of the selected object on the map (editor/moveRoute.js): a line through its stops and a see-through copy of the object at each
// stop, with its number. A click on a copy takes the manipulator to it: dragging it moves (or turns) that stop, as one step of the undo
// history; a click on anything else gives the manipulator back. Also the preview: the object, its group and what is attached to it put where
// they are at a moment of the route (the timeline of the panel and Test in the editor).
import * as THREE from 'three';
import { app, toast } from './common.js';
import { t } from './i18n.js';
import { isRoute, routeStops, routeTrack, toRoute, poseOf, shortTo, groupMembers, offsetsFrom, placeOn, quatOfPose } from '../editor/moveRoute.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const r4 = (v) => Math.round(v * 10000) / 10000;
let view = null;        // { uid, key, group, ghosts: [Object3D by stop], line }
let edit = null;        // { uid, k, ghost, mode }
let ghostMat = null, editMat = null;
export const editingStop = () => (edit ? { uid: edit.uid, k: edit.k } : null);

const mode = () => app.project?.mode;
// The one object selected, when it moves by itself
function selectedMover() {
  const ed = app.editor, p = app.project;
  if (!ed || !p || ed.selection.length !== 1) return null;
  const o = p.find(ed.selection[0]);
  return o && p.kindOf(o.uid) === 'objects' && o.move && !o.attach ? o : null;
}

// ---------------------------------------------------------------------------  the line and the copies
function label(text) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20,24,30,0.85)'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#f0a630'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#ffffff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(1.2, 1.2, 1); s.renderOrder = 5; s.userData.noPick = true;
  return s;
}
function ghost(model, pose) {
  const o = app.models.instantiate(model);
  if (!o) return null;
  o.traverse(m => { if (m.isMesh) { m.material = ghostMat; m.renderOrder = 3; } if (m.isPoints || m.isSprite) m.visible = false; });
  o.rotation.order = 'ZXY';
  o.position.set(pose.x, pose.y, pose.z);
  o.rotation.set(pose.rx * D2R, pose.ry * D2R, pose.rz * D2R, 'ZXY');
  o.userData.noPick = true;
  return o;
}
function dispose(v) {
  if (!v) return;
  v.group.parent?.remove(v.group);
  v.group.traverse(m => { if (m.isSprite) { m.material.map?.dispose(); m.material.dispose(); } if (m.isLine) { m.geometry.dispose(); m.material.dispose(); } });
}
function linePoints(o) {
  return routeTrack(o, mode()).pts.map(p => new THREE.Vector3(p.x, p.y, p.z));
}
function draw(force = false) {
  const o = selectedMover();
  const key = o ? `${o.uid}|${app.project.version}|${o.model}` : '';
  if (!force && view?.key === key) return;
  if (edit && edit.uid !== o?.uid) endEdit();
  dispose(view);
  view = null;
  if (!o) { app.vp?.requestRender(); return; }
  if (!ghostMat) {
    ghostMat = new THREE.MeshBasicMaterial({ color: 0xf0a630, transparent: true, opacity: 0.3, depthWrite: false });
    editMat = new THREE.MeshBasicMaterial({ color: 0x5fb3ff, transparent: true, opacity: 0.45, depthWrite: false });
  }
  const group = new THREE.Group();
  group.name = 'route-view';
  group.userData.noPick = true;
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePoints(o)), new THREE.LineBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true, opacity: 0.9 }));
  line.renderOrder = 4; line.userData.noPick = true;
  group.add(line);
  const stops = routeStops(o, mode()), ghosts = [];
  const v = view = { uid: o.uid, key, group, ghosts, line, labels: [] };
  stops.forEach((s, k) => {
    const l = label(String(k + 1));
    l.position.set(s.x, s.y, s.z + 1.5);
    group.add(l);
    v.labels.push(l);
  });
  app.vp.scene.add(group);
  const make = () => {
    if (view !== v) return;
    stops.forEach((s, k) => {
      if (!k) return;
      const g = ghost(o.model, poseOf(s));
      if (!g) return;
      g.userData.routeStop = k;
      ghosts[k] = g;
      group.add(g);
    });
    if (edit && edit.uid === o.uid) attachEdit();
    app.vp.requestRender();
  };
  if (app.models.ready?.has?.(o.model)) make();
  else Promise.resolve(app.models.getModel(o.model)).catch(() => null).then(make);
  app.vp.requestRender();
}

// ---------------------------------------------------------------------------  a stop moved with the manipulator
function ghostAt(e) {
  if (!view) return null;
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  rc.far = 1500;
  const list = view.ghosts.filter(Boolean);
  for (const h of rc.intersectObjects(list, true)) {
    let g = h.object;
    while (g && g.userData.routeStop === undefined) g = g.parent;
    if (!g) continue;
    const ed = app.editor, front = app.vp.raycast(app.vp.ndc(e), ed.pickTargets(), undefined, ed.pickFilter);
    if (front && front.distance < h.distance - 0.5) return null;
    return g.userData.routeStop;
  }
  return null;
}
function attachEdit() {
  const g = view?.ghosts[edit?.k];
  const ed = app.editor, tc = ed.tc;
  if (!g || !edit) return;
  edit.ghost = g;
  g.traverse(m => { if (m.isMesh) m.material = editMat; });
  tc.attach(g);
  tc.setMode(edit.mode);
  tc.setSpace(ed.space || 'world');
  tc.showX = tc.showY = tc.showZ = true;
  tc.enabled = true;
  ed.gizmo.visible = true;
  if (ed.externalGizmo) ed.externalGizmo.object = g;
  ed.applySnap?.();
  app.vp.requestRender();
}
// Takes the manipulator to the stop k of the selected object (k > 0: the first stop is the object itself)
export function editStop(k) {
  const o = selectedMover();
  if (!o || k < 1) return;
  if (edit) endEdit(false);
  const ed = app.editor;
  edit = { uid: o.uid, k, ghost: null, mode: ed.mode === 'rotate' ? 'rotate' : 'translate' };
  ed.externalGizmo = { object: null, hold: true, mode: () => edit?.mode || 'translate', toggle: () => setEditMode(edit?.mode === 'rotate' ? 'translate' : 'rotate') };
  draw();
  attachEdit();
}
function setEditMode(m) {
  if (!edit) return;
  edit.mode = m;
  app.editor.mode = m;
  app.editor.emit('mode');
  attachEdit();
}
export function endEdit(back = true) {
  if (!edit) return;
  edit.ghost?.traverse(m => { if (m.isMesh) m.material = ghostMat; });
  edit = null;
  const ed = app.editor;
  ed.externalGizmo = null;
  ed.tc.detach();
  if (back) ed.attachGizmo();
  app.vp?.requestRender();
}
// The pose of the copy being dragged: the place, and (turning) the angles nearest to the ones the stop had (the same turn written the same way)
function ghostPose(g, was) {
  const e = new THREE.Euler().setFromQuaternion(g.quaternion, 'ZXY');
  const rot = edit?.mode === 'rotate' ? { rx: r4(shortTo(was.rx, e.x * R2D)), ry: r4(shortTo(was.ry, e.y * R2D)), rz: r4(shortTo(was.rz, e.z * R2D)) } : { rx: was.rx, ry: was.ry, rz: was.rz };
  return { x: r4(g.position.x), y: r4(g.position.y), z: r4(g.position.z), ...rot };
}
function onDrag() {
  if (!edit?.ghost || app.editor.tc.object !== edit.ghost || !view) return;
  const o = app.project.find(edit.uid);
  if (!o) return;
  const pts = linePoints(o), st = routeStops(o, mode()), track = routeTrack(o, mode()).pts;
  // (the line follows the copy: the point of this stop and the steps of a big turn around it are not exact until it is let go)
  const k = track.findIndex(p => p.stop === edit.k);
  if (k >= 0) pts[k].copy(edit.ghost.position);
  view.line.geometry.setFromPoints(pts);
  view.labels[edit.k]?.position.set(edit.ghost.position.x, edit.ghost.position.y, edit.ghost.position.z + 1.5);
  if (st[edit.k]) edit.live = ghostPose(edit.ghost, st[edit.k]);
}
function onDragEnd() {
  if (!edit?.live) return;
  const { uid, k, live } = edit;
  edit.live = null;
  const md = mode();
  app.project.updateItems(t('Mover parada'), [uid], (o) => {
    if (!o.move) return;
    if (!isRoute(o)) o.move = toRoute(o, md);
    const s = o.move.stops[k];
    if (s) Object.assign(s, live);
  });
}

// ---------------------------------------------------------------------------  the preview
// Puts the object (and its group: they go with it) at a pose; the nodes only, the project stays
// (quick: many at once, as the walking test does: who calls it updates the attached objects and draws once)
export function previewPose(o, pose, members = null, quick = false) {
  const ed = app.editor, node = ed?.nodes.get(o.uid);
  if (!node) return;
  node.position.set(pose.x, pose.y, pose.z);
  node.quaternion.copy(quatOfPose(pose));
  node.updateMatrixWorld(true);
  for (const m of members || []) {
    const n = ed.nodes.get(m.uid);
    if (!n) continue;
    const at = placeOn(pose, m.off);
    n.position.copy(at.position);
    n.quaternion.copy(at.quaternion);
    n.updateMatrixWorld(true);
  }
  if (quick) return;
  ed.updateAttachedChildren();
  ed.refreshSelectionBoxes();
  app.vp.requestRender();
}
// The objects of its group that go with it, with their places seen from it (taken now, from the project)
export const groupOffsets = (project, o) => groupMembers(project, o).map(x => ({ uid: x.uid, off: offsetsFrom(o, x) }));
// Back where the project has them
export function endPreview(o, members = null) {
  const ed = app.editor;
  if (!ed || !o) return;
  ed.resetMoveObject(o.uid);
  for (const m of members || []) ed.resetMoveObject(m.uid);
}

// ---------------------------------------------------------------------------  setup
export function setupRouteView() {
  const ed = app.editor;
  ed.on('selection', () => { if (edit && !(ed.selection.length === 1 && ed.selection[0] === edit.uid)) endEdit(); draw(); });
  app.on('project-change', () => draw());
  app.on('project', () => { endEdit(false); draw(true); });
  app.on('map-tool', () => endEdit());
  ed.tc.addEventListener('objectChange', onDrag);
  ed.tc.addEventListener('dragging-changed', (e) => { if (!e.value && edit) onDragEnd(); });
  // A click on a copy takes it; a click on anything else gives the manipulator back and does what it always does
  const pick = ed.pick.bind(ed);
  ed.pick = (e) => {
    const k = ed.mode === 'texture' ? null : ghostAt(e);
    if (k) { editStop(k); return; }
    if (edit) endEdit();
    pick(e);
  };
  // The top bar's Move / Rotate steer this manipulator while a stop is being moved
  const setMode = ed.setMode.bind(ed);
  ed.setMode = (m) => {
    if (!edit) return setMode(m);
    if (m === 'translate' || m === 'rotate') setEditMode(m);
    else { endEdit(); setMode(m); }
  };
  window.addEventListener('keydown', (e) => { if (edit && e.key === 'Escape' && !e.target.closest?.('input, textarea, select')) endEdit(); });
}
export const routeToast = (n) => toast(t('{0}: arraste a cópia para mudar a parada; um clique fora dela volta ao objeto.', t('Parada {0}', n)));
