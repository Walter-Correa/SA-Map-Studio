// SPDX-License-Identifier: MPL-2.0
// Aligning, spreading and pushing the selection by the real edges of the boxes of the items, and the points the tape
// measure snaps to (corners, middles of the edges and centers of the faces of a box). The axes are the world's, or
// the first selected item's own when the manipulator is on Object axes (L), so walls turned on the map still line up.
// This module only knows the 3D side; the buttons live in ui/align.js.
import * as THREE from 'three';
import { getLocalBox, quatOfItem } from './editor.js';

const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const AXES = ['x', 'y', 'z'];
const MOVABLE = new Set(['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']);
const EPS = 0.002;

// The eight corners of the box of a node, in the world
function cornersOf(node) {
  node.updateMatrixWorld(true);
  const lb = getLocalBox(node), out = [];
  for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) for (const z of [lb.min.z, lb.max.z]) out.push(node.localToWorld(new THREE.Vector3(x, y, z)));
  return out;
}

// The rotation of the axes used: the first item's own on Object axes, else none (the world's)
export function frameOf(ed, items) {
  if (ed.space !== 'local') return new THREE.Quaternion();
  const node = items.length ? ed.nodes.get(items[0].uid) : null;
  if (!node) return new THREE.Quaternion();
  if (items[0].kind === 'pickups') return quatOfItem(items[0].item, 'pickups');   // (its node spins as in the game)
  node.updateMatrixWorld(true);
  return node.getWorldQuaternion(new THREE.Quaternion());
}

// The box of some items in the frame (inv: the inverse of the frame's rotation)
function boxIn(ed, list, inv) {
  const box = new THREE.Box3();
  for (const s of list) {
    const node = ed.nodes.get(s.uid);
    if (node && node.visible !== false) for (const c of cornersOf(node)) box.expandByPoint(c.applyQuaternion(inv));
    else box.expandByPoint(new THREE.Vector3(s.item.x, s.item.y, s.item.z).applyQuaternion(inv));
  }
  return box;
}

// What moves as one piece: the objects of one group together, each other item alone. An item attached to another
// follows it, so it is not moved by itself.
export function unitsOf(ed, items) {
  const units = new Map();
  for (const s of items) {
    if (!MOVABLE.has(s.kind) || ed.isProjectReadonly(s.project)) continue;
    if (s.item.attach?.to && ed.nodes.has(s.item.attach.to)) continue;
    const key = s.item.group?.id ? 'g:' + s.item.group.id : s.uid;
    if (!units.has(key)) units.set(key, []);
    units.get(key).push(s);
  }
  return [...units.values()];
}

// Moves each unit by its offset (in the frame), one undo step per project
function applyMoves(ed, moves, q, label) {
  const byProject = new Map();
  for (const { unit, d } of moves) {
    if (Math.abs(d.x) < 1e-5 && Math.abs(d.y) < 1e-5 && Math.abs(d.z) < 1e-5) continue;
    const w = d.clone().applyQuaternion(q);
    for (const s of unit) {
      if (!byProject.has(s.project)) byProject.set(s.project, new Map());
      byProject.get(s.project).set(s.uid, w);
    }
  }
  let n = 0;
  for (const [p, map] of byProject) {
    p.updateItems(label, [...map.keys()], (o) => {
      const w = map.get(o.uid);
      o.x = round(o.x + w.x); o.y = round(o.y + w.y); o.z = round(o.z + w.z);
    });
    n += map.size;
  }
  ed.attachGizmo();
  ed.refreshSelectionBoxes();
  return n;
}

const edgeOf = (box, axis, edge) => (edge === 'min' ? box.min[axis] : edge === 'max' ? box.max[axis] : (box.min[axis] + box.max[axis]) / 2);

// Aligns the edge (min, mid, max) of every unit on the axis to: the first selected ('first'), the box of the selection
// ('box') or a point (Vector3 in the world). Returns how many items moved, or an error text.
export function alignSelection(ed, axis, edge, target) {
  const items = ed.selectedItems();
  const units = unitsOf(ed, items);
  const point = target instanceof THREE.Vector3 ? target : null;
  if (!units.length) return 'Nada na seleção pode ser movido';
  if (!point && units.length < 2) return 'Selecione pelo menos dois itens (ou alinhe a um ponto de referência)';
  const q = frameOf(ed, items), inv = q.clone().invert();
  const boxes = units.map(u => boxIn(ed, u, inv));
  let goal;
  let still = -1;
  if (point) goal = point.clone().applyQuaternion(inv)[axis];
  else if (target === 'box') goal = edgeOf(boxes.reduce((a, b) => a.clone().union(b)), axis, edge);
  else {
    still = units.findIndex(u => u.some(s => s.uid === items[0].uid));
    if (still < 0) still = 0;
    goal = edgeOf(boxes[still], axis, edge);
  }
  const moves = units.map((unit, i) => {
    const d = new THREE.Vector3();
    if (i !== still) d[axis] = goal - edgeOf(boxes[i], axis, edge);
    return { unit, d };
  });
  return applyMoves(ed, moves, q, 'Alinhar');
}

// Spreads the units along the axis: the same space between their edges (the first and last stay), or a fixed space
// after the first one (gap in m)
export function distributeSelection(ed, axis, gap = null) {
  const items = ed.selectedItems();
  const units = unitsOf(ed, items);
  if (gap === null && units.length < 3) return 'Selecione pelo menos três itens para espaçar por igual';
  if (gap !== null && units.length < 2) return 'Selecione pelo menos dois itens';
  const q = frameOf(ed, items), inv = q.clone().invert();
  const list = units.map(unit => ({ unit, box: boxIn(ed, unit, inv) }))
    .sort((a, b) => edgeOf(a.box, axis, 'mid') - edgeOf(b.box, axis, 'mid'));
  const size = (b) => b.max[axis] - b.min[axis];
  if (gap === null) {
    const span = list[list.length - 1].box.max[axis] - list[0].box.min[axis];
    gap = (span - list.reduce((n, e) => n + size(e.box), 0)) / (list.length - 1);
  }
  let pos = list[0].box.max[axis] + gap;
  const moves = list.map((e, i) => {
    const d = new THREE.Vector3();
    if (i === 0) return { unit: e.unit, d };
    d[axis] = pos - e.box.min[axis];
    pos += size(e.box) + gap;
    return { unit: e.unit, d };
  });
  return applyMoves(ed, moves, q, 'Distribuir');
}

// Moves the whole selection along the axis (dir 1 or -1) until its box touches the box of the nearest project item in
// that way, so walls meet without a gap. Only items that face it (their boxes cross on the other two axes) count.
export function pushSelection(ed, axis, dir) {
  const items = ed.selectedItems();
  const units = unitsOf(ed, items);
  if (!units.length) return 'Nada na seleção pode ser movido';
  const q = frameOf(ed, items), inv = q.clone().invert();
  const moving = units.flat();
  const box = boxIn(ed, moving, inv);
  const mine = new Set(items.map(s => s.uid));
  const others = AXES.filter(a => a !== axis);
  let best = Infinity;
  for (const [uid, node] of ed.nodes) {
    if (mine.has(uid) || !node.visible || !node.parent) continue;
    const kind = ed.kindOf(uid);
    if (!MOVABLE.has(kind)) continue;
    const nb = new THREE.Box3();
    for (const c of cornersOf(node)) nb.expandByPoint(c.applyQuaternion(inv));
    if (others.some(a => nb.max[a] <= box.min[a] + EPS || nb.min[a] >= box.max[a] - EPS)) continue;
    const gapTo = dir > 0 ? nb.min[axis] - box.max[axis] : box.min[axis] - nb.max[axis];
    if (gapTo >= -EPS && gapTo < best) best = gapTo;
  }
  if (!Number.isFinite(best)) return 'Nenhum item do projeto nessa direção';
  if (Math.abs(best) < 1e-4) return 'Já está encostado';
  const d = new THREE.Vector3();
  d[axis] = best * dir;
  return applyMoves(ed, units.map(unit => ({ unit, d })), q, 'Encostar');
}

// Puts the selection against a side of another item (uid), as that one is turned: on top of it and in the middle, or beside it with the bottoms level.
// gap: meters left between them; stay: it only goes to that side, without the rest
const SIDES = { left: ['x', -1], right: ['x', 1], back: ['y', -1], front: ['y', 1], bottom: ['z', -1], top: ['z', 1] };
export function againstItem(ed, uid, side, gap = 0, stay = false) {
  const items = ed.selectedItems(), units = unitsOf(ed, items), node = ed.nodes.get(uid);
  if (!units.length || !node) return 'Nada na seleção pode ser movido';
  const [axis, dir] = SIDES[side], q = frameOf({ nodes: ed.nodes, space: 'local' }, [{ uid, kind: ed.kindOf(uid), item: ed.findProjectOf(uid).find(uid) }]), inv = q.clone().invert();
  const box = boxIn(ed, units.flat(), inv), on = boxIn(ed, [{ uid }], inv), d = new THREE.Vector3();
  d[axis] = dir > 0 ? on.max[axis] + gap - box.min[axis] : on.min[axis] - gap - box.max[axis];
  if (!stay) for (const a of AXES) if (a !== axis) d[a] = edgeOf(on, a, a === 'z' ? 'min' : 'mid') - edgeOf(box, a, a === 'z' ? 'min' : 'mid');
  return applyMoves(ed, units.map(unit => ({ unit, d })), q, 'Encostar');
}

// ------------------------------------------------------------------------------------------------ snap points

// The node that holds a hit part: a project item, or the map building it belongs to
export function ownerOf(ed, obj) {
  const uid = obj?.userData?.uid;
  if (uid) return ed.nodes.get(uid) || null;
  const inst = obj?.userData?.instance;
  if (!inst) return null;
  let o = obj;
  while (o.parent && o.parent.userData?.instance === inst) o = o.parent;
  return o;
}

// The box of a map building in its own space (worked out here: the streamer's nodes keep nothing of the editor)
function buildingBox(node) {
  const inv = node.matrixWorld.clone().invert(), box = new THREE.Box3(), part = new THREE.Box3(), m = new THREE.Matrix4();
  node.traverse(c => {
    if (!c.isMesh || !c.geometry || c.visible === false) return;
    if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
    box.union(part.copy(c.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, c.matrixWorld)));
  });
  return box.isEmpty() ? new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()) : box;
}

// The 26 points of a box: 8 corners, 12 middles of the edges and 6 centers of the faces, in the world
export function snapPointsOf(node) {
  node.updateMatrixWorld(true);
  const b = node.userData?.uid ? getLocalBox(node) : buildingBox(node), out = [];
  const vals = (a) => [b.min[a], (b.min[a] + b.max[a]) / 2, b.max[a]];
  for (const [i, x] of vals('x').entries()) for (const [j, y] of vals('y').entries()) for (const [k, z] of vals('z').entries()) {
    const mids = (i === 1) + (j === 1) + (k === 1);
    if (mids === 3) continue;                                   // the middle of the box is inside it
    out.push({ p: node.localToWorld(new THREE.Vector3(x, y, z)), kind: mids === 0 ? 'corner' : mids === 1 ? 'edge' : 'face' });
  }
  return out;
}

// The snap point nearest the mouse (within px pixels), of the box under it
export function snapNear(ed, e, hitObject, px = 14) {
  const node = ownerOf(ed, hitObject);
  if (!node) return null;
  const rect = ed.vp.renderer.domElement.getBoundingClientRect();
  const cam = ed.vp.camera;
  let best = null, bestD = px;
  for (const s of snapPointsOf(node)) {
    const v = s.p.clone().project(cam);
    if (v.z < -1 || v.z > 1) continue;
    const d = Math.hypot((v.x + 1) / 2 * rect.width + rect.left - e.clientX, (-v.y + 1) / 2 * rect.height + rect.top - e.clientY);
    if (d <= bestD) { bestD = d; best = s; }
  }
  return best;
}
