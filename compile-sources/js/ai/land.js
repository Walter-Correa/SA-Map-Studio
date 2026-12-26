// SPDX-License-Identifier: MPL-2.0
// The map as something to measure, for the AI: the heights of the ground, what it is made of, the water and what stands in a place, anywhere on the map,
// whether it is loaded or not. It comes from the collision of the models (world/groundCol.js) and counts the draft in: its objects are there, and the
// buildings it removes are not.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { sharedGround, COL_REACH } from '../world/groundCol.js';
import { isGroundModel } from '../world/groundModels.js';
import { modelBoxes } from '../world/modelSizes.js';
import { iplQuaternion } from '../world/models.js';
import { isTreeModel } from '../editor/groundFollow.js';
import { waterLevels } from '../editor/waterEdit.js';
import { surfaceGroup } from '../data/surfaces.js';
import { hiddenHere, liveOf, others } from './draft.js';
import { AiError, until } from './link.js';
import { markPlace } from './mark.js';

const D2R = Math.PI / 180, TOP = 700, BOTTOM = -300, CELL = 200, STEP = 0.4;
const EMPTY = [];
const SKY = 900, ROOM = 150;                      // m: the interiors of the game are over this height; how far one goes

// The interior the AI works in: a place with no height means its floor, not the land a kilometer under it. It is the one of the mark, of the
// selection or of the last height the AI gave
let room = null;
export function workIn(a) {
  const many = (v) => (Array.isArray(v) ? v : []);
  const list = [a.at, a.to, ...many(a.path), ...many(a.area), ...many(a.objects).map(o => o?.at)].filter(v => Array.isArray(v) && v.length > 2);
  if (list.length) room = list[0][2] > SKY ? { x: list[0][0], y: list[0][1], z: list[0][2] } : null;
}
export function floorOf(x, y) {
  const one = app.editor?.selection?.[0];
  for (const r of [markPlace(), one && app.editor.findProjectOf(one)?.find(one), room]) if (r?.z > SKY && Math.hypot(r.x - x, r.y - y) < ROOM) return r.z;
  return null;
}

// Where an item of the project is: from its own space to the map
export function matrixOf(o) {
  return new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y, o.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler((o.rx || 0) * D2R, (o.ry || 0) * D2R, (o.rz || 0) * D2R, 'ZXY')), new THREE.Vector3(1, 1, 1));
}
export const turnOf = (inst) => new THREE.Euler().setFromQuaternion(iplQuaternion(inst, new THREE.Quaternion()), 'ZXY').z / D2R;

const shapes = new WeakMap();                     // the loaded model of an own object -> its collision, made of its faces
function shapeOf(top) {
  if (shapes.has(top)) return shapes.get(top);
  const verts = [], faces = [], v = new THREE.Vector3(), box = new THREE.Box3();
  top.updateMatrixWorld(true);
  const home = top.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  top.traverse(o => {
    const at = o.isMesh && !o.userData.noPick && !o.userData.isLabel && o.geometry?.attributes.position;
    if (!at) return;
    const first = verts.length / 3, index = o.geometry.index;
    m.multiplyMatrices(home, o.matrixWorld);
    for (let i = 0; i < at.count; i++) { v.fromBufferAttribute(at, i).applyMatrix4(m); box.expandByPoint(v); verts.push(v.x, v.y, v.z); }
    for (let i = 0; i < (index ? index.count : at.count); i++) faces.push(first + (index ? index.getX(i) : i));
  });
  const col = faces.length ? { verts: Float32Array.from(verts), faces: Uint32Array.from(faces), boxes: null, bounds: [...box.min.toArray(), ...box.max.toArray()] } : null;
  shapes.set(top, col);
  return col;
}

const boxCols = new Map();                        // a model with no collision to read (the objects of SA-MP): its box as one. A few hundred at most
let boxes = null;

// What is solid of a model: undefined while it is read, null when the player goes through it
export function solidOf(id) {
  const def = app.gd.models.get(id);
  if (!def) return null;
  if (def.source === 'samsp-custom') {
    const top = app.models.ready.get(id);
    if (!top) { app.models.getModel(id).catch(() => {}); return app.models.ready.has(id) ? null : undefined; }
    return shapeOf(top);
  }
  const col = sharedGround(app.gd, app.streamer).col(def.model);
  if (col) return col.bounds ? col : null;
  if (col === undefined) return undefined;
  if (!boxCols.has(id)) { const b = boxes?.get(id); boxCols.set(id, b ? { verts: null, faces: null, boxes: Float32Array.from(b), bounds: b } : null); }
  return boxCols.get(id);
}

export async function readBoxes() { return boxes ||= await modelBoxes(app.gd); }
export const forgetBoxes = () => { boxes = null; boxCols.clear(); Land.last = null; };         // (another map of the game: a mod came in or went out)

// Is a model ground (land, streets) for who builds over it? Of the objects of the project too: the floor someone made
const isLand = (def, col) => !!def && isGroundModel(def, col) === true;
// (a terrain of the project is land; its model says nothing of what it is made of, so its first texture does)
const isTerrain = (o) => o.group?.gen?.type === 'terrain';

export class Land {
  constructor(p) {
    this.p = p; this.hidden = hiddenHere(p); this.ground = sharedGround(app.gd, app.streamer);
    const w = app.vp.water, was = liveOf(p), own = p !== was && w?.file && JSON.stringify(p.waters) !== JSON.stringify(was.waters);
    this.level = own ? waterLevels(w.file, p.waters) : (x, y, z) => w?.levelUnder?.(x, y, z) ?? null;      // (the water the draft makes, dries or raises counts)
    this.cells = new Map();                       // the solid objects of the project by squares of 200 m
    this.grounds = new Map();                     // the group of a terrain -> the surface of its first texture
    const beside = others(p).flatMap(e => e.project.objects.filter(o => !p.find(o.uid)));                   // (they are on the map too)
    for (const o of beside.length ? [...p.objects, ...beside] : p.objects) {
      if (isTerrain(o) && o.group.gen.params?.terrain) this.grounds.set(o.group.id, o.group.gen.params.terrain.layers?.[0]?.surface | 0);
      if (o.attach?.to || !Number.isFinite(o.x + o.y + o.z)) continue;
      const k = Math.floor(o.x / CELL) + ',' + Math.floor(o.y / CELL), l = this.cells.get(k);
      if (l) l.push({ o }); else this.cells.set(k, [{ o }]);
    }
  }

  // The land of a project as it is now (kept until the project changes, or one beside it)
  static of(p) {
    const now = [p, ...others(p).map(e => e.project)].map(q => `${q.name}|${q.version}`).join('|');
    if (Land.last?.p !== p || Land.last.version !== now) { Land.last = new Land(p); Land.last.version = now; }
    return Land.last;
  }

  *around(x, y, reach) {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) for (let j = Math.floor((y - reach) / CELL); j <= Math.floor((y + reach) / CELL); j++)
      for (const e of this.cells.get(i + ',' + j) || EMPTY) if (Math.hypot(e.o.x - x, e.o.y - y) <= reach) yield e;
  }

  // Reads what is needed to measure within `reach` m of these places: [[x, y], ...]
  async load(places, reach = 0, job = null) {
    await readBoxes();
    const want = new Map();
    for (const [x, y] of places) for (let dx = -reach; ; dx = Math.min(reach, dx + CELL)) {
      for (let dy = -reach; ; dy = Math.min(reach, dy + CELL)) { want.set(Math.floor((x + dx) / 100) + ',' + Math.floor((y + dy) / 100), [x + dx, y + dy]); if (dy >= reach) break; }
      if (dx >= reach) break;
    }
    const left = [...want.values()];
    const ok = await until(() => {
      while (left.length) {
        const [x, y] = left[left.length - 1];
        if (!this.ground.near(x, y)) return false;
        for (const e of this.around(x, y, COL_REACH)) if (e.col === undefined && !this.solid(e)) return false;
        left.pop();
      }
      return true;
    }, job, 60000);
    if (!ok) throw new AiError('The files of the game around this place took too long to read. Try again.');
  }
  // Is the collision of an object of the project read?
  solid(e) {
    const col = solidOf(e.o.model);
    if (col === undefined) return false;
    e.col = col;
    if (col) e.inverse = matrixOf(e.o).invert();
    return true;
  }

  // Every surface over and under a place: [{ z, kind, tree, land, inst | item }], from the top
  surfaces(x, y, top = TOP, bottom = BOTTOM) {
    const out = [], zs = [], of = [], g = this.ground, len = top - bottom;
    const take = (def, col, what) => {
      if (zs.length) {
        const ter = what.item && isTerrain(what.item), tree = isTreeModel(def), land = ter || isLand(def, col), own = ter ? this.grounds.get(what.item.group.id) || 0 : 0;
        zs.forEach((z, i) => out.push({ z, kind: surfaceGroup(of[i] || own).id, tree, land, ...what }));
      }
      zs.length = 0; of.length = 0;
    };
    for (const inst of g.near(x, y) || EMPTY) {
      if (inst.isLod || this.hidden.has(inst.index)) continue;
      const col = g.col(inst.def.model);
      if (!col) continue;
      g.through(inst, col, x, y, top, len, zs, of);
      take(inst.def, col, { inst });
    }
    for (const e of this.around(x, y, COL_REACH)) {
      if (!e.col) continue;
      g.throughItem(e, x, y, top, len, zs, of);
      take(app.gd.models.get(e.o.model), e.col, { item: e.o });
    }
    return out.sort((a, b) => b.z - a.z);
  }

  // The ground of a place: { x, y, z, kind, water (its level, over the ground), roof (what is above, m over it), inst | item }, or null.
  // near: the height meant, for a place with floors (an interior, a bridge); without it, the land or the street, and only then a roof
  at(x, y, near = null, not = null) {
    near ??= floorOf(x, y);
    let all = near !== null && near > SKY ? this.surfaces(x, y, near + ROOM / 3, near - ROOM / 3) : [];
    if (!all.length) all = this.surfaces(x, y);
    if (not) all = all.filter(s => !s.item || !not.has(s.item.uid));
    const solid = all.filter(s => !s.tree);
    let s = null;
    if (near !== null) s = solid.find(a => a.z <= near + 1) || solid[solid.length - 1];
    else s = solid.find(a => a.land) || solid[0];
    const water = this.level(x, y, near !== null ? near + 1 : TOP);
    if (!s) return water === null ? null : { x, y, z: water, kind: 'water', water };
    const over = solid.filter(a => a.z > s.z + 0.5 && a.inst !== s.inst), roof = over.length ? over[over.length - 1].z - s.z : 0;
    return { x, y, z: s.z, kind: s.kind, land: s.land, ...(water !== null && water > s.z + 0.05 ? { water } : {}), ...(roof ? { roof } : {}), inst: s.inst, item: s.item };
  }

  // The way the ground faces there (up when it cannot be said): from the heights a step to each side
  normal(x, y, z, not = null, step = STEP) {
    const h = (dx, dy) => { let best = null; for (const s of this.surfaces(x + dx, y + dy, z + step * 2 + 0.2, z - step * 2 - 0.2)) if (!s.tree && !(not && s.item && not.has(s.item.uid)) && (best === null || Math.abs(s.z - z) < Math.abs(best - z))) best = s.z; return best; };
    const e = h(step, 0), w = h(-step, 0), n = h(0, step), s = h(0, -step);
    if (e === null || w === null || n === null || s === null) return new THREE.Vector3(0, 0, 1);
    return new THREE.Vector3((w - e) / (2 * step), (s - n) / (2 * step), 1).normalize();
  }

  // Buildings of the map around a place, without the land: [{ inst, d }], the nearest first. of: fn(inst) says which ones count
  buildings(x, y, radius, z = null, of = null) {
    const out = [], v = new THREE.Vector3(), q = new THREE.Quaternion();
    app.streamer.eachNear(x, y, radius + COL_REACH, (inst) => {
      if (inst.isLod || this.hidden.has(inst.index) || app.streamer.hiddenIpls.has(inst.ipl)) return;
      const b = boxes?.get(inst.id);
      if (b) v.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).applyQuaternion(iplQuaternion(inst, q)); else v.set(0, 0, 0);
      const d = Math.hypot(inst.x + v.x - x, inst.y + v.y - y);
      if (d > radius || (z !== null && Math.abs(inst.z + v.z - z) > radius * 1.5 + 60) || (of && !of(inst))) return;
      out.push({ inst, d });
    });
    return out.sort((a, b) => a.d - b.d);
  }
  isLandInst(inst) { return isLand(inst.def, this.ground.col(inst.def.model)); }

  // What a box touches: { box: [min x, y, z, max x, y, z] in its own space, matrix }. Trees count by their trunk, the land does not.
  // not: uids left out. Gives [{ inst | item }]
  touching(box, matrix, not = null, land = false) {
    const c = new THREE.Vector3((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2).applyMatrix4(matrix);
    const r = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2, out = [], seen = new Set(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const look = (inst) => {
      if (seen.has(inst.index) || inst.isLod || this.hidden.has(inst.index)) return;
      seen.add(inst.index);
      const col = this.ground.col(inst.def.model);
      if (!col || (!col.bounds && !col.spheres) || (!land && isLand(inst.def, col))) return;
      m.compose(new THREE.Vector3(inst.x, inst.y, inst.z), iplQuaternion(inst, q), one).invert().multiply(matrix);
      if (boxTouches(box, m, col)) out.push({ inst });
    };
    for (let x = c.x - r; ; x = Math.min(c.x + r, x + 16)) {
      for (let y = c.y - r; ; y = Math.min(c.y + r, y + 16)) { for (const i of this.ground.near(x, y) || EMPTY) look(i); if (y >= c.y + r) break; }
      if (x >= c.x + r) break;
    }
    for (const e of this.around(c.x, c.y, COL_REACH + r)) {
      if (!e.col || not?.has(e.o.uid) || (!land && (isTerrain(e.o) || isLand(app.gd.models.get(e.o.model), e.col)))) continue;
      if (boxTouches(box, m.copy(e.inverse).multiply(matrix), e.col)) out.push({ item: e.o });
    }
    return out;
  }
}

// The bounds of a collision made of spheres alone (a cone, a hydrant)
function ballBounds(col) {
  if (col.around) return col.around;
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], s = col.spheres;
  for (let i = 0; i < s.length; i += 4) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], s[i + k] - s[i + 3]); b[k + 3] = Math.max(b[k + 3], s[i + k] + s[i + 3]); }
  return col.around = b;
}

// Does a box (its corners put in the space of a collision by the matrix) touch it? The box against each face and each box, by the planes that may part them
function boxTouches(b, m, col) {
  const e = m.elements, h = [(b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2], mid = new THREE.Vector3(b[0] + h[0], b[1] + h[1], b[2] + h[2]).applyMatrix4(m);
  const ax = [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]], c = [mid.x, mid.y, mid.z];
  const reach = [0, 1, 2].map(k => Math.abs(ax[0][k]) * h[0] + Math.abs(ax[1][k]) * h[1] + Math.abs(ax[2][k]) * h[2]), w = col.bounds || ballBounds(col);
  for (let k = 0; k < 3; k++) if (c[k] - reach[k] > w[k + 3] || c[k] + reach[k] < w[k]) return false;
  const span = (n) => Math.abs(n[0] * ax[0][0] + n[1] * ax[0][1] + n[2] * ax[0][2]) * h[0] + Math.abs(n[0] * ax[1][0] + n[1] * ax[1][1] + n[2] * ax[1][2]) * h[1] + Math.abs(n[0] * ax[2][0] + n[1] * ax[2][1] + n[2] * ax[2][2]) * h[2];
  const parted = (n, pts) => {                    // does the plane across n leave the box on one side and the points on the other?
    const r = span(n);
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { const d = n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) + n[2] * (p[2] - c[2]); if (d < lo) lo = d; if (d > hi) hi = d; }
    return lo > r + 1e-6 || hi < -r - 1e-6;
  };
  const cross = (a, d) => [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]], sub = (a, d) => [a[0] - d[0], a[1] - d[1], a[2] - d[2]];
  const { verts, faces, boxes: list } = col;
  if (faces) for (let i = 0; i < faces.length; i += 3) {
    const t = [0, 1, 2].map(k => { const a = faces[i + k] * 3; return [verts[a], verts[a + 1], verts[a + 2]]; });
    let apart = false;
    for (let k = 0; k < 3 && !apart; k++) apart = Math.min(t[0][k], t[1][k], t[2][k]) > c[k] + reach[k] || Math.max(t[0][k], t[1][k], t[2][k]) < c[k] - reach[k];
    if (apart) continue;
    const s = [sub(t[1], t[0]), sub(t[2], t[1]), sub(t[0], t[2])];
    if (ax.some(n => parted(n, t)) || parted(cross(s[0], s[1]), t)) continue;
    for (const u of s) { for (const n of ax) { const k = cross(u, n); if (Math.hypot(...k) > 1e-9 && parted(k, t)) { apart = true; break; } } if (apart) break; }
    if (!apart) return true;
  }
  if (list) for (let i = 0; i < list.length; i += 6) {
    const p = [];
    for (let k = 0; k < 8; k++) p.push([list[i + (k & 1 ? 3 : 0)], list[i + (k & 2 ? 4 : 1)], list[i + (k & 4 ? 5 : 2)]]);
    const own = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    if (ax.some(n => parted(n, p)) || own.some(n => parted(n, p))) continue;
    if (!own.some(u => ax.some(n => { const k = cross(u, n); return Math.hypot(...k) > 1e-9 && parted(k, p); }))) return true;
  }
  const balls = col.spheres;
  if (balls) for (let i = 0; i < balls.length; i += 4) {
    const d = [balls[i] - c[0], balls[i + 1] - c[1], balls[i + 2] - c[2]];
    let far = 0;
    for (let k = 0; k < 3; k++) far += Math.max(0, Math.abs(d[0] * ax[k][0] + d[1] * ax[k][1] + d[2] * ax[k][2]) - h[k]) ** 2;
    if (far < balls[i + 3] ** 2) return true;
  }
  return false;
}
