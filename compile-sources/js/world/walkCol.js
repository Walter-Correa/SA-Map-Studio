// SPDX-License-Identifier: MPL-2.0
// The collision the walker of "Test in editor" (world/walker.js, ui/walkTest.js) bumps into: the collisions of the game (faces, boxes and
// spheres of the COL archives, read through world/groundCol.js) where the map puts each model, and the ones of the objects and vehicles of the
// project (world/collision.js, own models too) where their nodes are now, so a gate that opens takes its collision along. Each model is made
// ready once, in its own space, with a grid of its faces; a question turns the sphere or the line into that space, so nothing of the map is
// copied or moved. What the game does not put in the way of a person on foot is left out (the parts of a vehicle that only touch the road).
import * as THREE from 'three';
import { sharedGround } from './groundCol.js';
import { modelCol, colParts } from './collision.js';
import { iplQuaternion } from './models.js';
import { isShown } from '../editor/viewport.js';

const GRID_MIN = 40;          // a model with more faces than this gets a grid of them
const GRID_MAX = 96;          // cells on a side, at most
const FINE = 16;              // m: the squares of world/groundCol.js near()
const NEAR_OBJECTS = 40;      // m: the objects of the project looked at again every so often (refresh: he goes 4 m at most between two, the camera 14 m)

// ---------------------------------------------------------------------------  one model, in its own space
// verts / faces (3 indices each) / surf: the faces; boxes: 6 numbers each (min x, y, z, max x, y, z) and boxSurf; spheres: 4 numbers each (x, y, z,
// radius) and sphSurf
export class Shape {
  constructor({ verts = null, faces = null, surf = null, lit = null, boxes = null, boxSurf = null, boxLit = null, spheres = null, sphSurf = null }) {
    this.lit = lit; this.boxLit = boxLit;             // (the light each one gives to who stands on it: world/collision.js)
    this.v = verts; this.f = faces; this.surf = surf || new Uint8Array(faces ? faces.length / 3 : 0);
    this.boxes = boxes || new Float32Array(0); this.boxSurf = boxSurf || new Uint8Array(this.boxes.length / 6);
    this.sph = spheres || new Float32Array(0); this.sphSurf = sphSurf || new Uint8Array(this.sph.length / 4);
    const n = this.n = faces ? faces.length / 3 : 0;
    // the normal of each face, from the order of its corners: the faces of the game go round clockwise seen from their front, so (c - a) x (b - a)
    // (the floors of the map point up with it: tested on the runway of Los Santos)
    const N = this.nrm = new Float32Array(n * 3), v = verts;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const grow = (x, y, z, r = 0) => { lo[0] = Math.min(lo[0], x - r); lo[1] = Math.min(lo[1], y - r); lo[2] = Math.min(lo[2], z - r); hi[0] = Math.max(hi[0], x + r); hi[1] = Math.max(hi[1], y + r); hi[2] = Math.max(hi[2], z + r); };
    for (let i = 0; i < n; i++) {
      const a = faces[i * 3] * 3, b = faces[i * 3 + 1] * 3, c = faces[i * 3 + 2] * 3;
      const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
      let nx = wy * uz - wz * uy, ny = wz * ux - wx * uz, nz = wx * uy - wy * ux;
      const l = Math.hypot(nx, ny, nz);
      if (l > 1e-12) { nx /= l; ny /= l; nz /= l; } else { nx = ny = nz = 0; }
      N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz;
      grow(v[a], v[a + 1], v[a + 2]); grow(v[b], v[b + 1], v[b + 2]); grow(v[c], v[c + 1], v[c + 2]);
    }
    const B = this.boxes;
    for (let i = 0; i < B.length; i += 6) { grow(B[i], B[i + 1], B[i + 2]); grow(B[i + 3], B[i + 4], B[i + 5]); }
    const S = this.sph;
    for (let i = 0; i < S.length; i += 4) grow(S[i], S[i + 1], S[i + 2], S[i + 3]);
    this.empty = !(lo[0] <= hi[0]);
    this.lo = lo; this.hi = hi;
    this.cx = (lo[0] + hi[0]) / 2; this.cy = (lo[1] + hi[1]) / 2; this.cz = (lo[2] + hi[2]) / 2;
    this.rad = this.empty ? 0 : Math.hypot(hi[0] - this.cx, hi[1] - this.cy, hi[2] - this.cz);
    this.grid = n > GRID_MIN ? this.makeGrid() : null;
    this.stamp = new Uint32Array(n); this.mark = 0;
  }

  // The faces sorted into squares of the model's own plane (x, y): a question looks only at the squares it touches
  makeGrid() {
    const { v, f, n, lo, hi } = this;
    const w = Math.max(hi[0] - lo[0], 0.01), h = Math.max(hi[1] - lo[1], 0.01);
    let cs = Math.max(1, Math.sqrt(w * h / Math.max(1, n / 3)));
    cs = Math.max(cs, w / GRID_MAX, h / GRID_MAX);
    const nx = Math.max(1, Math.ceil(w / cs)), ny = Math.max(1, Math.ceil(h / cs));
    const span = (i) => {
      const a = f[i * 3] * 3, b = f[i * 3 + 1] * 3, c = f[i * 3 + 2] * 3;
      const x0 = Math.min(v[a], v[b], v[c]), x1 = Math.max(v[a], v[b], v[c]), y0 = Math.min(v[a + 1], v[b + 1], v[c + 1]), y1 = Math.max(v[a + 1], v[b + 1], v[c + 1]);
      return [Math.max(0, Math.floor((x0 - lo[0]) / cs)), Math.min(nx - 1, Math.floor((x1 - lo[0]) / cs)), Math.max(0, Math.floor((y0 - lo[1]) / cs)), Math.min(ny - 1, Math.floor((y1 - lo[1]) / cs))];
    };
    const count = new Int32Array(nx * ny + 1);
    for (let i = 0; i < n; i++) { const [a, b, c, d] = span(i); for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) count[y * nx + x + 1]++; }
    for (let k = 1; k <= nx * ny; k++) count[k] += count[k - 1];
    const items = new Int32Array(count[nx * ny]), fill = count.slice(0, nx * ny);
    for (let i = 0; i < n; i++) { const [a, b, c, d] = span(i); for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) items[fill[y * nx + x]++] = i; }
    return { x0: lo[0], y0: lo[1], cs, nx, ny, start: count, items };
  }

  // Calls fn(face) once for each face whose square touches the box (local x0..x1, y0..y1)
  faces(x0, y0, x1, y1, fn) {
    const g = this.grid;
    if (!g) { for (let i = 0; i < this.n; i++) fn(i); return; }
    const m = ++this.mark;
    if (m === 0xFFFFFFFF) { this.stamp.fill(0); this.mark = 1; }
    const a = Math.max(0, Math.floor((x0 - g.x0) / g.cs)), b = Math.min(g.nx - 1, Math.floor((x1 - g.x0) / g.cs));
    const c = Math.max(0, Math.floor((y0 - g.y0) / g.cs)), d = Math.min(g.ny - 1, Math.floor((y1 - g.y0) / g.cs));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) {
      const k = y * g.nx + x;
      for (let j = g.start[k]; j < g.start[k + 1]; j++) { const i = g.items[j]; if (this.stamp[i] !== this.mark) { this.stamp[i] = this.mark; fn(i); } }
    }
  }
}

// The point of the face i nearest to (px, py, pz) into P; returns 0 when it is inside the face, else 1 (an edge or a corner)
const P = new Float64Array(3);
function nearestOnFace(s, i, px, py, pz) {
  const v = s.v, f = s.f, a = f[i * 3] * 3, b = f[i * 3 + 1] * 3, c = f[i * 3 + 2] * 3;
  const ax = v[a], ay = v[a + 1], az = v[a + 2];
  const abx = v[b] - ax, aby = v[b + 1] - ay, abz = v[b + 2] - az, acx = v[c] - ax, acy = v[c + 1] - ay, acz = v[c + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { P[0] = ax; P[1] = ay; P[2] = az; return 1; }
  const bpx = px - v[b], bpy = py - v[b + 1], bpz = pz - v[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { P[0] = v[b]; P[1] = v[b + 1]; P[2] = v[b + 2]; return 1; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); P[0] = ax + abx * t; P[1] = ay + aby * t; P[2] = az + abz * t; return 1; }
  const cpx = px - v[c], cpy = py - v[c + 1], cpz = pz - v[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { P[0] = v[c]; P[1] = v[c + 1]; P[2] = v[c + 2]; return 1; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); P[0] = ax + acx * t; P[1] = ay + acy * t; P[2] = az + acz * t; return 1; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    P[0] = v[b] + (v[c] - v[b]) * t; P[1] = v[b + 1] + (v[c + 1] - v[b + 1]) * t; P[2] = v[b + 2] + (v[c + 2] - v[b + 2]) * t; return 1;
  }
  const den = 1 / (va + vb + vc), sv = vb * den, sw = vc * den;
  P[0] = ax + abx * sv + acx * sw; P[1] = ay + aby * sv + acy * sw; P[2] = az + abz * sv + acz * sw;
  return 0;
}

// Where a line (o + d t, t from 0 to len) crosses the face i: t, or -1
function lineFace(s, i, ox, oy, oz, dx, dy, dz, len) {
  const v = s.v, f = s.f, a = f[i * 3] * 3, b = f[i * 3 + 1] * 3, c = f[i * 3 + 2] * 3;
  const ax = v[a], ay = v[a + 1], az = v[a + 2];
  const e1x = v[b] - ax, e1y = v[b + 1] - ay, e1z = v[b + 2] - az, e2x = v[c] - ax, e2y = v[c + 1] - ay, e2z = v[c + 2] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const w = (dx * qx + dy * qy + dz * qz) * inv;
  if (w < 0 || u + w > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t >= 0 && t <= len ? t : -1;
}

// ---------------------------------------------------------------------------  a model placed in the world
// m / inv: the matrix of the place and its inverse (three.js order); scale: how much bigger the model is drawn (the same on every side)
export class Place {
  constructor() { this.m = new Float64Array(16); this.inv = new Float64Array(16); this.scale = 1; }
  fromMatrix(mat) {
    const e = mat.elements, M = this.m;
    for (let k = 0; k < 16; k++) M[k] = e[k];
    const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
    this.scale = Math.max(1e-6, (sx + sy + sz) / 3);
    tmpM.copy(mat).invert();
    for (let k = 0; k < 16; k++) this.inv[k] = tmpM.elements[k];
    return this;
  }
  // local point into L
  local(x, y, z) { const e = this.inv; L[0] = e[0] * x + e[4] * y + e[8] * z + e[12]; L[1] = e[1] * x + e[5] * y + e[9] * z + e[13]; L[2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
  localDir(x, y, z) { const e = this.inv; L[0] = e[0] * x + e[4] * y + e[8] * z; L[1] = e[1] * x + e[5] * y + e[9] * z; L[2] = e[2] * x + e[6] * y + e[10] * z; }
  world(x, y, z) { const e = this.m; W[0] = e[0] * x + e[4] * y + e[8] * z + e[12]; W[1] = e[1] * x + e[5] * y + e[9] * z + e[13]; W[2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
  // a direction (a normal) into the world, of length 1
  worldDir(x, y, z) {
    const e = this.m;
    let a = e[0] * x + e[4] * y + e[8] * z, b = e[1] * x + e[5] * y + e[9] * z, c = e[2] * x + e[6] * y + e[10] * z;
    const l = Math.hypot(a, b, c) || 1;
    W[0] = a / l; W[1] = b / l; W[2] = c / l;
  }
}
const L = new Float64Array(3), W = new Float64Array(3), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

// ---------------------------------------------------------------------------  the collision around the walker
// A collider: { shape, place, cx, cy, cz, rad (the sphere around it in the world), kind: 'map' | 'objects' | 'vehicles', uid, inst }
export class WalkCol {
  constructor(app) {
    this.app = app;
    this.ground = sharedGround(app.gd, app.streamer);
    this.mapShapes = new WeakMap();      // collision of groundCol -> Shape
    this.mapPlaces = new WeakMap();      // instance -> collider
    this.own = new Map();                // key of a model of the project -> Shape | null | 'reading'
    this.reach = new Map();              // model -> how far it reaches from its origin (reachOf)
    this.items = [];                     // the colliders of the project near the walker (refresh)
    this.byUid = new Map();
    this.extra = new Map();              // uid -> node: the vehicles of the test (ui/walkCars.js), which the project does not have
    this.waiting = false;                // a collision near the walker is still being read
    this.oneSided = false;               // see contacts()
    this.without = null;                 // the uid of the one that asks (a vehicle does not hit itself)
    this.list = []; this.seen = new Set();
  }

  // ------------------------------------------------------------- the models of the map
  shapeOfMap(col) {
    let s = this.mapShapes.get(col);
    if (!s) {
      const boxes = col.boxes || null;
      s = new Shape({ verts: col.verts, faces: col.faces, surf: col.surf, lit: col.lit, boxes, boxSurf: col.boxSurf, boxLit: col.boxLit, spheres: col.spheres, sphSurf: col.sphSurf });
      this.mapShapes.set(col, s);
    }
    return s;
  }
  mapCollider(inst, col) {
    let c = this.mapPlaces.get(inst);
    if (!c || c.shape.src !== col) {
      const shape = this.shapeOfMap(col);
      shape.src = col;
      const place = new Place().fromMatrix(tmpM.compose(tmpV.set(inst.x, inst.y, inst.z), iplQuaternion(inst, tmpQ), ONE));
      place.world(shape.cx, shape.cy, shape.cz);
      c = { shape, place, cx: W[0], cy: W[1], cz: W[2], rad: shape.rad, kind: 'map', inst, uid: null };
      this.mapPlaces.set(inst, c);
    }
    return c;
  }

  // ------------------------------------------------------------- the objects and vehicles of the project
  keyOf(def) { return def.source === 'samsp-custom' ? `c${def.id}|${this.app.gd.entries.get(String(def.model || '').toLowerCase() + '.dff')?.img || ''}` : (def.type === 'cars' ? 'v' : 'g') + String(def.model).toLowerCase(); }
  ownShape(def) {
    if (def.source !== 'samsp-custom' && def.type !== 'cars') {
      const col = this.ground.col(def.model);             // (the models of the game: the same reading as the map's)
      if (col === undefined) return undefined;
      return col ? this.shapeOfMap(col) : null;
    }
    const key = this.keyOf(def);
    const got = this.own.get(key);
    if (got === 'reading') return undefined;
    if (got !== undefined) return got;
    this.own.set(key, 'reading');
    modelCol(this.app.gd, def).then((col) => {
      const c = col && colParts(col.buffer, col.block);
      const s = c && (c.faces?.length || c.boxes.length || c.spheres.length) ? new Shape({
        verts: c.verts, faces: c.faces, surf: c.surf, lit: c.lit, boxLit: Uint8Array.from(c.boxLit),
        boxes: Float32Array.from(c.boxes.flatMap(b => b.slice(0, 6))), boxSurf: Uint8Array.from(c.boxes, b => b[6]),
        spheres: Float32Array.from(c.spheres.flatMap(b => b.slice(0, 4))), sphSurf: Uint8Array.from(c.spheres, b => b[4]),
      }) : null;
      this.own.set(key, s);
    }).catch(() => this.own.set(key, null));
    return undefined;
  }

  // How far a model reaches from its origin (m), from its box once the editor has read it (0 before): a big one (a piece of a terrain is up to
  // 300 m wide) is looked at from that much farther, or he went through it far from its middle
  reachOf(model) {
    let r = this.reach.get(model);
    if (r !== undefined) return r;
    const b = this.app.editor.models?.ready?.get(model)?.userData.box;
    if (!b || b.isEmpty()) return 0;
    r = Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.y, b.max.y), Math.max(-b.min.z, b.max.z));
    this.reach.set(model, r);
    return r;
  }

  // A vehicle of the test that is gone: nobody hits it any more
  forget(uid) { this.extra.delete(uid); this.byUid.delete(uid); this.items = this.items.filter(c => c.uid !== uid); }

  // The objects and vehicles of the project near (x, y, z): looked at again every few tenths of a second and when the project changes
  refresh(x, y, z) {
    const ed = this.app.editor, out = [], byUid = new Map();
    let waiting = false;
    for (const [uid, node] of this.extra.size ? [...ed.nodes, ...this.extra] : ed.nodes) {
      const kind = node.userData.kind;
      if (kind !== 'objects' && kind !== 'vehicles') continue;
      // where it was drawn (the map works out every node's place each frame: doing it again for thousands of objects took most of the time)
      const e = node.matrixWorld.elements, sc = node.scale, near = NEAR_OBJECTS + this.reachOf(node.userData.model) * Math.max(sc.x, sc.y, sc.z);
      if (Math.abs(e[12] - x) > near || Math.abs(e[13] - y) > near || Math.abs(e[14] - z) > near + NEAR_OBJECTS) {
        if (e[12] !== 0 || e[13] !== 0 || e[14] !== 0) continue;
        node.getWorldPosition(tmpV);                       // (a node not drawn yet)
        if (Math.abs(tmpV.x - x) > near || Math.abs(tmpV.y - y) > near || Math.abs(tmpV.z - z) > near + NEAR_OBJECTS) continue;
      }
      if (node.userData.walkSkip || !isShown(node)) continue;
      const item = ed.project.find(uid) || ed.findItem?.(uid);
      // (what is attached to a vehicle goes with it and does not collide in the game)
      if (kind === 'objects' && item?.attach?.to && ed.project.find(item.attach.to)?.uid && ed.nodes.get(item.attach.to)?.userData.kind === 'vehicles') continue;
      const def = this.app.gd.models.get(node.userData.model ?? item?.model);
      if (!def) continue;
      const shape = this.ownShape(def);
      if (shape === undefined) { waiting = true; continue; }
      if (!shape || shape.empty) { byUid.set(uid, { shape: null, node, kind, uid }); continue; }
      const c = { shape, node, place: new Place(), kind, uid, cx: 0, cy: 0, cz: 0, rad: 0 }, was = this.byUid.get(uid);
      if (was?.hp !== undefined || was?.cracked || was?.bent) { c.hp = was.hp; c.cracked = was.cracked; c.bent = was.bent; }      // (what was already done to it: ui/walkStreet.js)
      this.placeOf(c);
      out.push(c);
      byUid.set(uid, c);
    }
    this.items = out;
    this.byUid = byUid;
    this.itemsWaiting = waiting;
  }
  // Where a collider of the project is now (its node may be moving)
  placeOf(c) {
    if (!c.place) return;                    // (a model with no collision)
    c.node.updateWorldMatrix(true, false);
    c.place.fromMatrix(c.node.matrixWorld);
    c.place.world(c.shape.cx, c.shape.cy, c.shape.cz);
    c.cx = W[0]; c.cy = W[1]; c.cz = W[2];
    c.rad = c.shape.rad * c.place.scale;
  }
  // Every frame: the ones that move (gates, moving objects) follow their nodes
  follow(moving) { for (const c of this.items) if (moving.has(c.uid)) this.placeOf(c); }

  // ------------------------------------------------------------- what is near
  // The colliders whose sphere touches the box around (x, y, z) with this reach; false while a collision there is still being read
  near(x, y, z, reach) {
    const list = this.list, seen = this.seen, st = this.app.streamer;
    list.length = 0; seen.clear();
    let ok = true;
    for (let i = Math.floor((x - reach) / FINE); i <= Math.floor((x + reach) / FINE); i++) for (let j = Math.floor((y - reach) / FINE); j <= Math.floor((y + reach) / FINE); j++) {
      const insts = this.ground.near(i * FINE + FINE / 2, j * FINE + FINE / 2);
      if (!insts) { ok = false; continue; }
      for (const inst of insts) {
        if (inst.isLod || seen.has(inst) || !st.instanceVisibleByFilter(inst)) continue;
        seen.add(inst);
        const col = this.ground.col(inst.def.model);
        if (col === undefined) { ok = false; continue; }
        if (!col) continue;
        const c = this.mapCollider(inst, col);
        if (c.shape.empty) continue;
        const r = c.rad + reach;
        if (Math.abs(c.cx - x) > r || Math.abs(c.cy - y) > r || Math.abs(c.cz - z) > r) continue;
        list.push(c);
      }
    }
    for (const c of this.items) {
      const r = c.rad + reach;
      if (c.uid === this.without) continue;
      if (Math.abs(c.cx - x) > r || Math.abs(c.cy - y) > r || Math.abs(c.cz - z) > r) continue;
      list.push(c);
    }
    this.waiting = !ok || !!this.itemsWaiting;
    return ok;
  }

  // ------------------------------------------------------------- questions (all in the world: x, y, z)
  // The surfaces a sphere goes into, from the list of near(): out gets { nx, ny, nz (out of the surface, toward the center), depth, surf, c (the
  // collider), z (height of the point touched), face: true when it is a face of a mesh }. oneSided: a face only pushes toward the side its
  // normal points to (the way the game treats a sphere that touches it)
  contacts(x, y, z, r, out, list = this.list) {
    for (const c of list) {
      const rr = c.rad + r;
      if (Math.abs(c.cx - x) > rr || Math.abs(c.cy - y) > rr || Math.abs(c.cz - z) > rr) continue;
      const s = c.shape, pl = c.place, lr = r / pl.scale;
      pl.local(x, y, z);
      const lx = L[0], ly = L[1], lz = L[2];
      if (lx < s.lo[0] - lr || ly < s.lo[1] - lr || lz < s.lo[2] - lr || lx > s.hi[0] + lr || ly > s.hi[1] + lr || lz > s.hi[2] + lr) continue;
      if (s.n) s.faces(lx - lr, ly - lr, lx + lr, ly + lr, (i) => {
        const N = s.nrm, nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
        const a = s.f[i * 3] * 3, dist = (lx - s.v[a]) * nx + (ly - s.v[a + 1]) * ny + (lz - s.v[a + 2]) * nz;
        if (dist > lr || dist < -lr) return;
        const edge = nearestOnFace(s, i, lx, ly, lz);
        const ex = lx - P[0], ey = ly - P[1], ez = lz - P[2], d = Math.hypot(ex, ey, ez);
        if (d >= lr) return;
        let ux, uy, uz, depth;
        if (this.oneSided && !edge) { ux = nx; uy = ny; uz = nz; depth = lr - dist; }
        else if (d > 1e-6) { ux = ex / d; uy = ey / d; uz = ez / d; depth = lr - d; }
        else { ux = nx; uy = ny; uz = nz; depth = lr; }
        if (!(ux || uy || uz)) return;
        pl.worldDir(ux, uy, uz);
        const wx = W[0], wy = W[1], wz = W[2];
        pl.world(P[0], P[1], P[2]);
        out.push({ nx: wx, ny: wy, nz: wz, depth: depth * pl.scale, surf: s.surf[i], c, z: W[2], face: true, behind: dist < 0 });
      });
      const B = s.boxes;
      for (let k = 0; k < B.length; k += 6) {
        const qx = Math.max(B[k], Math.min(lx, B[k + 3])), qy = Math.max(B[k + 1], Math.min(ly, B[k + 4])), qz = Math.max(B[k + 2], Math.min(lz, B[k + 5]));
        const ex = lx - qx, ey = ly - qy, ez = lz - qz, d = Math.hypot(ex, ey, ez);
        if (d >= lr) continue;
        let ux, uy, uz, depth;
        if (d > 1e-6) { ux = ex / d; uy = ey / d; uz = ez / d; depth = lr - d; } else {
          // the center is inside the box: out through the nearest side
          const sides = [lx - B[k], B[k + 3] - lx, ly - B[k + 1], B[k + 4] - ly, lz - B[k + 2], B[k + 5] - lz];
          let m = 0;
          for (let q = 1; q < 6; q++) if (sides[q] < sides[m]) m = q;
          ux = m === 0 ? -1 : m === 1 ? 1 : 0; uy = m === 2 ? -1 : m === 3 ? 1 : 0; uz = m === 4 ? -1 : m === 5 ? 1 : 0;
          depth = lr + sides[m];
        }
        pl.worldDir(ux, uy, uz);
        const wx = W[0], wy = W[1], wz = W[2];
        pl.world(qx, qy, qz);
        out.push({ nx: wx, ny: wy, nz: wz, depth: depth * pl.scale, surf: s.boxSurf[k / 6], c, z: W[2], face: false });
      }
      const S = s.sph;
      for (let k = 0; k < S.length; k += 4) {
        const ex = lx - S[k], ey = ly - S[k + 1], ez = lz - S[k + 2], d = Math.hypot(ex, ey, ez), sr = S[k + 3];
        if (d >= lr + sr) continue;
        let ux = 0, uy = 0, uz = 1;
        if (d > 1e-6) { ux = ex / d; uy = ey / d; uz = ez / d; }
        pl.worldDir(ux, uy, uz);
        const wx = W[0], wy = W[1], wz = W[2];
        pl.world(S[k] + ux * sr, S[k + 1] + uy * sr, S[k + 2] + uz * sr);
        out.push({ nx: wx, ny: wy, nz: wz, depth: (lr + sr - d) * pl.scale, surf: s.sphSurf[k / 4], c, z: W[2], face: false });
      }
    }
    return out;
  }

  // How much of the way from (x, y, z), long m along (dx, dy, dz), a ball that grows from nothing to a radius of wide at the end goes without touching anything:
  // 0 to 1 (the camera of the game). counts(collider): the ones it minds. The back of a surface that lies down does not stop it
  cone(x, y, z, dx, dy, dz, long, wide, counts, least = 0.06) {
    this.near(x + dx * long / 2, y + dy * long / 2, z + dz * long / 2, long / 2 + wide);
    const list = this.list.filter(counts), hits = [];
    if (!list.length) return 1;
    const free = (t) => { hits.length = 0; this.contacts(x + dx * long * t, y + dy * long * t, z + dz * long * t, wide * t, hits, list); return !hits.some(h => !h.behind || Math.abs(h.nz) < 0.5); };
    const first = this.ray(x, y, z, dx, dy, dz, long * least, { list });
    if (first && (!first.back || Math.abs(first.nz) < 0.5)) return least;
    let good = least, bad = 0;
    for (let t = least; ; t = Math.min(1, t * (1 + 0.9 * wide / long))) {
      if (!free(t)) { bad = t; break; }
      good = t;
      if (t >= 1) return 1;
    }
    for (let i = 0; i < 6 && bad - good > 0.001; i++) { const m = (good + bad) / 2; if (free(m)) good = m; else bad = m; }
    return good;
  }

  // The first surface a line meets from (ox, oy, oz) along the direction (dx, dy, dz) of length 1, up to len: { t, nx, ny, nz (facing the line),
  // surf, c, face }, or null. front: only the faces whose front the line meets (the lines of the game, which see a face from one side only)
  ray(ox, oy, oz, dx, dy, dz, len, { front = false, list = this.list, skip = null } = {}) {
    let best = null, bt = len;
    for (const c of list) {
      if (skip && skip(c)) continue;
      // (the line against the sphere around the collider)
      const fx = c.cx - ox, fy = c.cy - oy, fz = c.cz - oz, along = fx * dx + fy * dy + fz * dz;
      const tc = Math.max(0, Math.min(bt, along)), gx = ox + dx * tc - c.cx, gy = oy + dy * tc - c.cy, gz = oz + dz * tc - c.cz;
      if (gx * gx + gy * gy + gz * gz > c.rad * c.rad) continue;
      const s = c.shape, pl = c.place;
      pl.local(ox, oy, oz);
      const lx = L[0], ly = L[1], lz = L[2];
      pl.localDir(dx, dy, dz);
      const lx2 = L[0], ly2 = L[1], lz2 = L[2], ll = Math.hypot(lx2, ly2, lz2) || 1;
      const ux = lx2 / ll, uy = ly2 / ll, uz = lz2 / ll, lenL = bt * ll;
      const ex = lx + ux * lenL, ey = ly + uy * lenL;
      let hit = null;
      if (s.n) s.faces(Math.min(lx, ex), Math.min(ly, ey), Math.max(lx, ex), Math.max(ly, ey), (i) => {
        const N = s.nrm, dn = N[i * 3] * ux + N[i * 3 + 1] * uy + N[i * 3 + 2] * uz;
        if (front && dn >= 0) return;
        const t = lineFace(s, i, lx, ly, lz, ux, uy, uz, hit ? hit.t : lenL);
        if (t < 0) return;
        hit = { t, nx: dn > 0 ? -N[i * 3] : N[i * 3], ny: dn > 0 ? -N[i * 3 + 1] : N[i * 3 + 1], nz: dn > 0 ? -N[i * 3 + 2] : N[i * 3 + 2], surf: s.surf[i], lit: s.lit?.[i], face: true, back: dn > 0 };
      });
      const B = s.boxes;
      for (let q = 0; q < B.length; q += 6) {
        let t0 = 0, t1 = hit ? hit.t : lenL, axis = -1, sign = 0;
        const o = [lx, ly, lz], d = [ux, uy, uz];
        let miss = false;
        for (let a = 0; a < 3; a++) {
          const mn = B[q + a], mx = B[q + 3 + a];
          if (Math.abs(d[a]) < 1e-9) { if (o[a] < mn || o[a] > mx) { miss = true; break; } continue; }
          let ta = (mn - o[a]) / d[a], tb = (mx - o[a]) / d[a], sg = -1;
          if (ta > tb) { [ta, tb] = [tb, ta]; sg = 1; }
          if (ta > t0) { t0 = ta; axis = a; sign = sg; }
          if (tb < t1) t1 = tb;
          if (t0 > t1) { miss = true; break; }
        }
        if (miss || axis < 0) continue;                           // (a line that starts inside the box does not meet it)
        hit = { t: t0, nx: axis === 0 ? sign : 0, ny: axis === 1 ? sign : 0, nz: axis === 2 ? sign : 0, surf: s.boxSurf[q / 6], lit: s.boxLit?.[q / 6], face: false };
      }
      const S = s.sph;
      for (let q = 0; q < S.length; q += 4) {
        const mx = lx - S[q], my = ly - S[q + 1], mz = lz - S[q + 2], b = mx * ux + my * uy + mz * uz, cc = mx * mx + my * my + mz * mz - S[q + 3] * S[q + 3];
        if (cc > 0 && b > 0) continue;
        const disc = b * b - cc;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t < 0 || t > (hit ? hit.t : lenL)) continue;
        const px = mx + ux * t, py = my + uy * t, pz = mz + uz * t, pr = Math.hypot(px, py, pz) || 1;
        hit = { t, nx: px / pr, ny: py / pr, nz: pz / pr, surf: s.sphSurf[q / 4], face: false };
      }
      const tw = hit ? hit.t / ll : Infinity;                       // (the length of the line in the space of the model is ll times the world's)
      if (tw < bt) {
        pl.worldDir(hit.nx, hit.ny, hit.nz);
        best = { t: tw, nx: W[0], ny: W[1], nz: W[2], surf: hit.surf, lit: hit.lit, c, face: hit.face, back: !!hit.back };
        bt = tw;
      }
    }
    return best;
  }

  // The highest surface under (x, y) between zTop and zBottom (a line straight down; as the lines of the game, it meets a face from either side):
  // { z, nx, ny, nz (up), surf, c }, or null
  floor(x, y, zTop, zBottom, list = this.list) {
    const h = this.ray(x, y, zTop, 0, 0, -1, zTop - zBottom, { list });
    return h && { z: zTop - h.t, nx: h.nx, ny: h.ny, nz: h.nz, surf: h.surf, lit: h.lit, c: h.c };
  }
}
