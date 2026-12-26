// SPDX-License-Identifier: MPL-2.0
// Tools that act on the selection: the free-hand selection loop, the tape measure, the point the selection turns
// around and pulling apart faces that lie on the same plane
// (two faces on one plane flicker in the game, since neither is in front of the other).
// This module only knows the 3D side; the windows, buttons and texts live in ui/editTools.js.
import * as THREE from 'three';
import { getLocalBox } from './editor.js';
import { nextStep } from './undoScope.js';

const R2D = 180 / Math.PI;
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const normDeg = (a) => { let v = ((a % 360) + 360) % 360; if (v > 359.99995) v = 0; return round(v, 4); };
// Kinds that only turn around Z (the game gives them a heading, not a full rotation)
const YAW_ONLY = new Set(['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']);
const MOVABLE = new Set(['objects', ...YAW_ONLY]);

// ------------------------------------------------------------------------------------------------ boxes

// The eight corners of a node's own box, in the world
function cornersOf(node) {
  const lb = getLocalBox(node);
  const out = [];
  for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) for (const z of [lb.min.z, lb.max.z]) out.push(node.localToWorld(new THREE.Vector3(x, y, z)));
  return out;
}

// The box (aligned to the world axes) around the selected items; empty when none has a node
export function selectionBox(ed, items) {
  const box = new THREE.Box3();
  for (const s of items) {
    const node = ed.nodes.get(s.uid);
    if (node) { node.updateMatrixWorld(true); for (const c of cornersOf(node)) box.expandByPoint(c); }
    else box.expandByPoint(new THREE.Vector3(s.item.x, s.item.y, s.item.z));
  }
  return box;
}

// ------------------------------------------------------------------------------------------------ pivot

export const PIVOT_MODES = ['origin', 'center', 'base', 'point'];

// The point the selection turns around for the chosen mode, or null for the usual one (the origin of a single item,
// the average of the origins of several). 'point' uses the point picked on the map, while it is set.
export function pivotFor(ed, items) {
  const mode = ed.pivotMode || 'origin';
  if (mode === 'origin' || !items.length) return null;
  if (mode === 'point') return ed.pivotPoint ? ed.pivotPoint.clone() : null;
  const box = selectionBox(ed, items);
  if (box.isEmpty()) return null;
  const c = box.getCenter(new THREE.Vector3());
  if (mode === 'base') c.z = box.min.z;
  return c;
}

// A small marker on the turning point while it is not the usual one
export class PivotMarker {
  constructor(scene) {
    const g = new THREE.OctahedronGeometry(0.18, 0);
    const m = new THREE.MeshBasicMaterial({ color: 0x5fb3ff, depthTest: false, transparent: true, opacity: 0.9 });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.renderOrder = 999;
    this.mesh.userData.noPick = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  show(p, camera) {
    if (!p) { this.mesh.visible = false; return; }
    this.mesh.position.copy(p);
    const s = Math.max(0.6, camera.position.distanceTo(p) / 25);
    this.mesh.scale.setScalar(s);
    this.mesh.visible = true;
  }
}

// ------------------------------------------------------------------------------------------------ coplanar faces

// How much of each side of its box a model really has, 0 to 1: [+x, -x, +y, -y, +z, -z]. A table has almost nothing at the bottom, only its feet; a floor has it all.
// After them, how much there is that lies flat along each axis, at any depth ([x, y, z]): a fence is flat in y, a rock in none. Kept with the geometry, and gone with it
const SIDES = new WeakMap(), ON_SIDE = 0.005;
export function sidesOf(node) {
  if (node.userData?.sides) return node.userData.sides;
  const meshes = [];
  node.traverse(c => { if (c.isMesh && c.geometry?.attributes?.position) meshes.push(c.geometry); });
  if (!meshes.length) return null;
  const was = SIDES.get(meshes[0]);
  if (was) return was;
  const b = getLocalBox(node), size = b.getSize(new THREE.Vector3()), lo = b.min.toArray(), hi = b.max.toArray(), sum = [0, 0, 0, 0, 0, 0, 0, 0, 0], p = [0, 1, 2].map(() => new THREE.Vector3()), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (const g of meshes) {
    const pos = g.attributes.position, ix = g.index, n = ix ? ix.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, ix ? ix.getX(i + k) : i + k);
      const big = u.subVectors(p[1], p[0]).cross(v.subVectors(p[2], p[0])).length();
      for (let a = 0; a < 3; a++) {
        if (Math.abs(u.getComponent(a)) > big * 0.99) sum[6 + a] += big / 2;
        for (let s = 0; s < 2; s++) if (p.every(q => Math.abs(q.getComponent(a) - (s ? lo[a] : hi[a])) < ON_SIDE)) sum[a * 2 + s] += big / 2;
      }
    }
  }
  const area = [size.y * size.z, size.x * size.z, size.x * size.y], out = sum.map((k, i) => Math.min(1, k / (area[i < 6 ? i >> 1 : i - 6] || Infinity)));
  SIDES.set(meshes[0], out);
  return out;
}

// The faces of a node's box in the world: { n (normal), d (n . point), center, axes [u, v], half [hu, hv] }. The one that looks down is only there when the model has
// it: what stands on the ground beside another thing (a table, a pot, a chair) has its feet at the same height, and nothing of it flickers
export function facesOf(node) {
  if (isEffect(node)) return [];
  const lb = getLocalBox(node);
  const m = node.matrixWorld;
  const rot = new THREE.Matrix3().setFromMatrix4(m);
  const ax = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map(v => v.applyMatrix3(rot).normalize());
  const c = lb.getCenter(new THREE.Vector3()).applyMatrix4(m);
  const h = lb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const half = [h.x, h.y, h.z];
  const faces = [], sides = sidesOf(node), turn = new THREE.Quaternion().setFromRotationMatrix(m), model = node.userData?.model;
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, k = (i + 2) % 3;
    for (const sgn of [1, -1]) {
      const n = ax[i].clone().multiplyScalar(sgn);
      const share = sides ? sides[i * 2 + (sgn < 0 ? 1 : 0)] : 1;
      if ((n.z < -0.9 && share < 0.15) || (share < 0.02 && sides[6 + i] < 0.1)) continue;
      const center = c.clone().addScaledVector(n, half[i]);
      faces.push({ n, d: n.dot(center), center, axes: [ax[j], ax[k]], half: [half[j], half[k]], bare: share < 0.02, turn, model });
    }
  }
  return faces;
}

// An effect of the game (fire, smoke, water): it has no faces, only the mark the editor shows in its place
const isEffect = (node) => !!(node.userData?.noSize || node.children?.[0]?.userData?.noSize);

// Are two faces on the same plane, facing the same way, and one over the other? A bare one has nothing of the model on it (a fence, inside its box): it only counts between two
// of the same model turned the same way, whose real faces are together when their boxes are
export function facesMeet(a, b, tolerance = 0.003) {
  if (a.n.dot(b.n) <= 0.9999 || Math.abs(a.d - b.d) > tolerance) return false;
  if ((a.bare || b.bare) && !(a.model !== undefined && a.model === b.model && Math.abs(a.turn.dot(b.turn)) > 0.99999)) return false;
  return facesOverlap(a, b, a.bare || b.bare ? 0.05 : 0.01);             // (the ends of two pieces of a fence, one over the other by a finger, are not seen)
}

// Do two faces on the same plane overlap? (each one tested against the other's rectangle, in the plane)
export function facesOverlap(a, b, least = 0.01) {
  const sepAxes = [...a.axes, ...b.axes];
  for (const axis of sepAxes) {
    const ra = Math.abs(a.axes[0].dot(axis)) * a.half[0] + Math.abs(a.axes[1].dot(axis)) * a.half[1];
    const rb = Math.abs(b.axes[0].dot(axis)) * b.half[0] + Math.abs(b.axes[1].dot(axis)) * b.half[1];
    const dist = Math.abs(a.center.clone().sub(b.center).dot(axis));
    if (dist >= ra + rb - least) return false;
  }
  return true;
}

// For each selected object, the direction to push it so its faces stop sharing a plane with another object of the
// project (same plane, facing the same way and covering each other). Returns [{ uid, dir, with }] for the ones in contact
// (with: the objects each one shares a plane with).
export function findCoplanar(ed, items, tolerance = 0.003) {
  const out = [];
  const others = [];
  for (const [uid, node] of ed.nodes) {
    if (ed.kindOf(uid) !== 'objects' || !node.visible) continue;
    others.push({ uid, node });
  }
  for (const s of items) {
    if (s.kind !== 'objects') continue;
    const node = ed.nodes.get(s.uid);
    if (!node) continue;
    node.updateMatrixWorld(true);
    const mine = facesOf(node);
    const sphere = new THREE.Sphere();
    selectionBox(ed, [s]).getBoundingSphere(sphere);
    const dir = new THREE.Vector3(), mates = new Set();
    for (const o of others) {
      if (o.uid === s.uid) continue;
      const pos = o.node.getWorldPosition(new THREE.Vector3());
      const lb = getLocalBox(o.node);
      if (pos.distanceTo(sphere.center) > sphere.radius + lb.getSize(new THREE.Vector3()).length()) continue;
      o.node.updateMatrixWorld(true);
      for (const fb of facesOf(o.node)) {
        for (const fa of mine) {
          if (!facesMeet(fa, fb, tolerance)) continue;
          mates.add(o.uid);
          // one way for each plane: two opposite sides (the front and the back of a wall) would cancel out, and the other planes would stay as they are
          if (Math.abs(dir.dot(fa.n)) < 0.35) dir.add(fa.n);
        }
      }
    }
    if (mates.size) out.push({ uid: s.uid, dir: dir.normalize(), with: mates });
  }
  return out;
}

// Pushes the selected objects that share a plane with another one by `step` meters along that plane's normal
// (one undo step). Two that share a plane do not go the same way together: the first one stays and the other moves, a third one on the
// same plane goes two steps, and so on. Returns how many moved.
export function separateCoplanar(ed, step = 0.01) {
  const items = ed.selectedItems().filter(s => s.kind === 'objects' && !s.item.attach?.to);
  const all = findCoplanar(ed, items), here = new Set(all.map(f => f.uid)), steps = new Map();
  for (const f of all) {
    const taken = new Set([...f.with].map(u => (here.has(u) ? steps.get(u) : 0)));   // (an object that is not selected stays where it is)
    let n = 0;
    while (taken.has(n)) n++;
    steps.set(f.uid, n);
  }
  const found = all.filter(f => steps.get(f.uid) > 0);
  if (!found.length) return 0;
  const byProject = new Map();
  for (const f of found) {
    const p = ed.findProjectOf(f.uid);
    if (!byProject.has(p)) byProject.set(p, []);
    byProject.get(p).push(f);
  }
  for (const [p, list] of byProject) {
    const move = new Map(list.map(f => [f.uid, f.dir]));
    p.updateItems('Separar faces', list.map(f => f.uid), (o) => {
      const d = move.get(o.uid), k = step * steps.get(o.uid);
      o.x = round(o.x + d.x * k); o.y = round(o.y + d.y * k); o.z = round(o.z + d.z * k);
    });
  }
  return found.length;
}

// ------------------------------------------------------------------------------------------------ lasso

// Is the point inside the polygon (screen points)? Even-odd rule.
export function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// The items of the editable projects whose middle falls inside the loop drawn on the screen (points in pixels of the
// map view). onlyObjects leaves out vehicles, actors, pickups and the other kinds.
export function itemsInLasso(ed, poly, onlyObjects = false) {
  const rect = ed.vp.renderer.domElement.getBoundingClientRect();
  const cam = ed.vp.camera;
  const out = [];
  for (const [uid, node] of ed.nodes) {
    if (!node.visible || !node.parent) continue;
    const p = ed.findProjectOf(uid);
    if (!p || ed.isProjectReadonly(p) || !p.find(uid) || ed.listLocked(uid)) continue;
    const kind = p.kindOf(uid);
    if (onlyObjects && kind !== 'objects') continue;
    if (!MOVABLE.has(kind)) continue;
    node.updateMatrixWorld(true);
    const lb = getLocalBox(node);
    const c = node.localToWorld(lb.getCenter(new THREE.Vector3()));
    const v = c.clone().project(cam);
    if (v.z < -1 || v.z > 1) continue;
    const sx = (v.x + 1) / 2 * rect.width, sy = (-v.y + 1) / 2 * rect.height;
    if (inPolygon(sx, sy, poly)) out.push(uid);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ tape measure

// The points and lines of the tape measure, drawn over everything. The numbers are worked out here; the labels are
// written by the interface.
export class TapeMeasure {
  constructor(scene) {
    this.scene = scene;
    this.points = [];
    this.group = new THREE.Group();
    this.group.renderOrder = 998;
    this.group.userData.noPick = true;
    scene.add(this.group);
    this.lineMat = new THREE.LineBasicMaterial({ color: 0x5fb3ff, depthTest: false, transparent: true });
    this.dotGeo = new THREE.SphereGeometry(0.12, 12, 8);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true });
    this.hover = null;           // the point under the mouse (the next one), drawn as a dashed line
    this.past = [];              // the points before each change (undo) and after each undone change (redo)
    this.future = [];
  }
  // (each step has its number in the order of everything done in the editor: editor/undoScope.js)
  keep() { this.past.push({ points: this.points, n: nextStep() }); this.future = []; }
  add(p) { this.keep(); this.points = [...this.points, p.clone()]; this.redraw(); }
  // Puts point i in another place (a new list, so the undo history keeps the old one; keep() comes before)
  movePoint(i, p) { this.points = this.points.map((q, k) => (k === i ? p.clone() : q)); this.redraw(); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  undo() { if (!this.past.length) return false; this.future.push({ points: this.points, n: nextStep() }); this.points = this.past.pop().points; this.redraw(); return true; }
  redo() { if (!this.future.length) return false; this.past.push({ points: this.points, n: nextStep() }); this.points = this.future.pop().points; this.redraw(); return true; }
  // Clear can be undone; reset (closing the tool) forgets everything
  clear() { if (this.points.length) this.keep(); this.points = []; this.hover = null; this.redraw(); }
  reset() { this.points = []; this.past = []; this.future = []; this.hover = null; this.redraw(); }
  // The index of the point drawn within px pixels of the screen position (x, y), or -1
  pointAt(camera, rect, x, y, px = 12) {
    let best = -1, bestD = px;
    this.points.forEach((p, i) => {
      const v = p.clone().project(camera);
      if (v.z < -1 || v.z > 1) return;
      const d = Math.hypot((v.x + 1) / 2 * rect.width + rect.left - x, (-v.y + 1) / 2 * rect.height + rect.top - y);
      if (d <= bestD) { bestD = d; best = i; }
    });
    return best;
  }
  setHover(p) { this.hover = p ? p.clone() : null; this.redraw(); }
  redraw() {
    for (const c of [...this.group.children]) { this.group.remove(c); if (c.geometry && c.geometry !== this.dotGeo) c.geometry.dispose(); }
    const pts = this.hover && this.points.length ? [...this.points, this.hover] : this.points;
    if (pts.length >= 2) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.lineMat);
      line.renderOrder = 998;
      this.group.add(line);
    }
    for (const p of this.points) {
      const dot = new THREE.Mesh(this.dotGeo, this.dotMat);
      dot.position.copy(p);
      dot.renderOrder = 999;
      this.group.add(dot);
    }
  }
  // Sizes the dots to the distance from the camera, so they stay visible
  scaleTo(camera) {
    for (const c of this.group.children) if (c.isMesh) c.scale.setScalar(Math.max(0.5, camera.position.distanceTo(c.position) / 30));
  }
  // Numbers of each part: length, length on the ground, height, slope (%) and the heading in the SA-MP way
  // (0 = north, counterclockwise); plus the total
  stats() {
    const pts = this.hover && this.points.length ? [...this.points, this.hover] : this.points;
    const parts = [];
    let total = 0, ground = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const flat = Math.hypot(dx, dy);
      const len = Math.hypot(flat, dz);
      total += len; ground += flat;
      parts.push({ a, b, len, flat, dz, slope: flat > 1e-6 ? dz / flat * 100 : null, heading: flat > 1e-6 ? normDeg(Math.atan2(-dx, dy) * R2D) : null, mid: a.clone().lerp(b, 0.5) });
    }
    return { parts, total, ground, points: this.points.length, live: !!(this.hover && this.points.length) };
  }
  dispose() {
    this.clear();
    this.scene.remove(this.group);
  }
}
