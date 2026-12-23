// SPDX-License-Identifier: MPL-2.0
// The ground anywhere on the map, without loading that part of the map: the collision the game itself uses (the COL archives of
// the IMG files, faces and boxes) placed where the map puts each model (the IPL instances the editor reads for the whole map at
// start), plus whatever the caller adds (the project's objects). A vertical line through a point gives the height of every surface
// it crosses. The archives are read only when a place needs them, once, and onReady says when the last one read is there.
import * as THREE from 'three';
import { colIndex } from './colIndex.js';
import { listColBlocks, colFaces, colShadow } from '../formats/rwwrite.js';
import { colParts } from './collision.js';
import { iplQuaternion } from './models.js';

// How far the collision of a model reaches from the place of its instance: the largest pieces of land of the map are a bit less
// than 250 m from their center to a corner
export const COL_REACH = 260;
const CELL = 200;   // the cells of the streamer's grid of instances (world/streamer.js)
const FINE_KEEP = 60000;   // ms: that index leaves memory this long after its last use (the one of the whole map has dozens of MB)
const FINE = 16;    // m: the squares of the index of the instances whose collision reaches each place (many places asked, as a whole map)

// The boxes of one collision block (min and max corners in model space), after its spheres
function colBoxes(buffer, block) {
  const v = new DataView(buffer), p = block.pos, end = block.pos + block.size;
  const version = new Uint8Array(buffer, p + 3, 1)[0];
  let at, n;
  if (version === 0x4C) {             // version 1: counted spheres (20 bytes), an unused count, counted boxes (28 bytes)
    let q = p + 72;
    if (q + 4 > end) return null;
    q += 4 + v.getUint32(q, true) * 20;
    q += 4;
    if (q + 4 > end) return null;
    n = v.getUint32(q, true); at = q + 4;
  } else {                            // versions 2 to 4: the count and the offset (from the size field) of the boxes
    if (p + 108 > end) return null;
    n = v.getUint16(p + 74, true); at = p + 4 + v.getUint32(p + 88, true);
  }
  if (!n || at + n * 28 > end) return null;
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n * 6; i++) out[i] = v.getFloat32(at + Math.floor(i / 6) * 28 + (i % 6) * 4, true);
  return out;
}

// Where the segment from `o` along `d` (t from 0 to len) enters and leaves an axis box; null when it misses it
function slab(o, d, mn, mx, len) {
  let t0 = 0, t1 = len;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < mn[k] || o[k] > mx[k]) return null; continue; }
    let a = (mn[k] - o[k]) / d[k], b = (mx[k] - o[k]) / d[k];
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

// Every place the segment crosses a collision (faces and boxes), as distances from its start
function crossings(col, o, d, len, out) {
  const b = col.bounds;
  if (!b) return;
  if (!slab(o, d, [b[0] - 0.01, b[1] - 0.01, b[2] - 0.01], [b[3] + 0.01, b[4] + 0.01, b[5] + 0.01], len)) return;
  const { verts, faces, boxes } = col;
  if (faces) {
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i] * 3, bb = faces[i + 1] * 3, c = faces[i + 2] * 3;
      const ax = verts[a], ay = verts[a + 1], az = verts[a + 2];
      const e1x = verts[bb] - ax, e1y = verts[bb + 1] - ay, e1z = verts[bb + 2] - az;
      const e2x = verts[c] - ax, e2y = verts[c + 1] - ay, e2z = verts[c + 2] - az;
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const w = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (w < 0 || u + w > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t >= 0 && t <= len) out.push(t);
    }
  }
  if (boxes) for (let i = 0; i < boxes.length; i += 6) {
    const hit = slab(o, d, [boxes[i], boxes[i + 1], boxes[i + 2]], [boxes[i + 3], boxes[i + 4], boxes[i + 5]], len);
    // (a ray that starts inside the box does not cross its top: the place is inside something solid, a wall, a step)
    if (hit) { if (hit[0] > 1e-6) out.push(hit[0]); out.push(hit[1]); }
  }
}

export class GroundCol {
  constructor(gd, streamer, onReady) {
    this.gd = gd; this.streamer = streamer; this.onReady = onReady;
    this.index = null; this.indexing = null;
    this.cols = new Map();    // lowercase model name -> { verts, faces, boxes, bounds } (the last three null when it only has spheres) | null (no collision)
    this.files = new Set();   // archives asked for
    this.pending = 0;
    this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._d = new THREE.Vector3();
  }

  // The files of the game are other ones now (the mods of the Modloader that are shown changed)
  reset() { this.index = this.indexing = null; this.cols.clear(); this.files.clear(); this.fine = null; }

  // The instances whose collision may reach the square of FINE m of (x, y), once every collision near it is read (else null). Each cell of
  // the streamer is put in the index when all of its collisions are read; the index starts again when the streamer's grid changes
  near(x, y) {
    const st = this.streamer;
    if (!this.fine || this.fine.grid !== st.grid) this.fine = { grid: st.grid, cells: new Map(), built: new Map(), ready: new Set() };
    this.fineAt = performance.now();
    this.fineTimer ||= setInterval(() => {
      if (this.fine && performance.now() - this.fineAt < FINE_KEEP) return;
      this.fine = null;
      clearInterval(this.fineTimer);
      this.fineTimer = 0;
    }, FINE_KEEP / 2);
    const F = this.fine, fx = Math.floor(x / FINE), fy = Math.floor(y / FINE), key = fx * 100000 + fy;
    if (!F.ready.has(key)) {
      const r = Math.ceil(COL_REACH / CELL) + 1, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let gx = cx - r; gx <= cx + r; gx++) for (let gy = cy - r; gy <= cy + r; gy++) if (!this.built(gx, gy)) return null;
      F.ready.add(key);
    }
    return F.cells.get(key) || NONE;
  }
  built(gx, gy) {
    const F = this.fine, list = this.streamer.grid.get(gx + ',' + gy) || NONE, k = gx * 100000 + gy, was = F.built.get(k);
    if (was !== undefined) {
      if (was === list.length) return true;
      this.fine = { grid: this.streamer.grid, cells: new Map(), built: new Map(), ready: new Set() };   // (the grid changed: everything again)
      return false;
    }
    for (const inst of list) if (!inst.isLod && this.col(inst.def.model) === undefined) return false;
    for (const inst of list) {
      if (inst.isLod) continue;
      const col = this.col(inst.def.model), b = col?.bounds, s = col?.spheres;
      let rad = b ? Math.sqrt(Math.max(b[0] * b[0], b[3] * b[3]) + Math.max(b[1] * b[1], b[4] * b[4]) + Math.max(b[2] * b[2], b[5] * b[5])) : 0;
      if (s) for (let i = 0; i < s.length; i += 4) rad = Math.max(rad, Math.hypot(s[i], s[i + 1], s[i + 2]) + s[i + 3]);      // (a cone or a hydrant is made of spheres only)
      if (!rad) continue;
      rad += 0.5;
      for (let i = Math.floor((inst.x - rad) / FINE); i <= Math.floor((inst.x + rad) / FINE); i++) for (let j = Math.floor((inst.y - rad) / FINE); j <= Math.floor((inst.y + rad) / FINE); j++) {
        const key = i * 100000 + j;
        let c = F.cells.get(key);
        if (!c) F.cells.set(key, c = []);
        c.push(inst);
      }
    }
    F.built.set(k, list.length);
    return true;
  }

  get busy() { return !this.index || this.pending > 0; }

  // The collision of a model: undefined while it is being read (the reading starts), null when it has none
  col(name) {
    if (!this.index) { const asked = this.indexing ||= colIndex(this.gd).then((ix) => { if (this.indexing === asked) { this.index = ix; this.onReady?.(); } }); return undefined; }
    const key = String(name || '').toLowerCase();
    if (this.cols.has(key)) return this.cols.get(key);
    const ref = this.index.get(key);
    if (!ref) { this.cols.set(key, null); return null; }
    this.read(ref.file);
    return undefined;
  }

  async read(file) {
    if (this.files.has(file)) return;
    this.files.add(file);
    this.pending++;
    const index = this.index;
    try {
      const buf = await this.gd.readEntry(file);
      if (buf && index === this.index) for (const block of listColBlocks(buf)) {
        if (this.cols.has(block.name) || this.index.get(block.name)?.file !== file) continue;
        const f = colFaces(buf, block), boxes = colBoxes(buf, block), parts = colParts(buf, block);
        const bounds = f?.bounds || (boxes ? [...boxBounds(boxes)] : null), shadow = colShadow(buf, block);     // (shadow: world/castShadows.js)
        // (the surfaces and the spheres are for the walker of Test in editor, world/walkCol.js: the lines down above use faces and boxes)
        this.cols.set(block.name, f || boxes || parts.spheres.length || shadow ? {
          shadow,
          verts: f?.verts || null, faces: f?.faces || null, boxes, bounds, surf: parts.surf, lit: parts.lit,
          boxSurf: Uint8Array.from(parts.boxes, b => b[6]), boxLit: Uint8Array.from(parts.boxLit), spheres: parts.spheres.length ? Float32Array.from(parts.spheres.flatMap(s => s.slice(0, 4))) : null,
          sphSurf: Uint8Array.from(parts.spheres, s => s[4]),
        } : null);
      }
    } catch { /* an archive that cannot be read is skipped */ }
    // the models of an archive that did not come are taken as without collision, so nothing waits for them forever
    if (index === this.index) for (const [name, ref] of index) if (ref.file === file && !this.cols.has(name)) this.cols.set(name, null);
    if (--this.pending === 0) this.onReady?.();
  }

  // Heights of the surfaces a vertical line at x, y crosses from zTop down to zBottom: the map's models (without the instances the
  // project removes) and `extra` ({ col, inverse: Matrix4 of the item } of the project's objects). null while a collision there is
  // still being read.
  surfacesAt(x, y, zTop, zBottom, extra = []) {
    const st = this.streamer, len = zTop - zBottom, zs = [];
    let waiting = false;
    const r = Math.ceil(COL_REACH / CELL) + 1, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), hits = [];
    const o = [0, 0, 0], d = [0, 0, 0], near = this.near(x, y);
    // (with the index, only the instances that may reach the place; while it is not ready there, every one around)
    for (let gx = near ? 0 : cx - r; gx <= (near ? 0 : cx + r); gx++) for (let gy = near ? 0 : cy - r; gy <= (near ? 0 : cy + r); gy++) {
      for (const inst of near || st.grid.get(gx + ',' + gy) || NONE) {
        if (inst.isLod || st.hidden.has(inst.index)) continue;
        const dx = inst.x - x, dy = inst.y - y;
        if (dx * dx + dy * dy > COL_REACH * COL_REACH) continue;
        const col = this.col(inst.def.model);
        if (col === undefined) { waiting = true; continue; }
        if (!col) continue;
        const qi = iplQuaternion(inst, this._q).invert();
        this._v.set(x - inst.x, y - inst.y, zTop - inst.z).applyQuaternion(qi);
        this._d.set(0, 0, -1).applyQuaternion(qi);
        o[0] = this._v.x; o[1] = this._v.y; o[2] = this._v.z; d[0] = this._d.x; d[1] = this._d.y; d[2] = this._d.z;
        hits.length = 0;
        crossings(col, o, d, len, hits);
        for (const t of hits) zs.push(zTop - t);
      }
    }
    for (const e of extra) {
      this._v.set(x, y, zTop).applyMatrix4(e.inverse);
      this._d.set(x, y, zTop - 1).applyMatrix4(e.inverse).sub(this._v);   // one meter down, in the item's space (it may be scaled)
      const k = this._d.length();
      if (!k) continue;
      o[0] = this._v.x; o[1] = this._v.y; o[2] = this._v.z; d[0] = this._d.x / k; d[1] = this._d.y / k; d[2] = this._d.z / k;
      hits.length = 0;
      crossings(e.col, o, d, len * k, hits);
      for (const t of hits) zs.push(zTop - t / k);
    }
    return waiting ? null : zs;
  }
}

const NONE = [];

// The one ground of the editor: every part that asks reads each collision archive once between them all
let shared = null;
export function sharedGround(gd, streamer) {
  if (!shared && gd && streamer) shared = new GroundCol(gd, streamer);
  return shared;
}

function boxBounds(boxes) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < boxes.length; i += 6) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], boxes[i + k]); b[k + 3] = Math.max(b[k + 3], boxes[i + 3 + k]); }
  return b;
}
