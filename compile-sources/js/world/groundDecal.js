// SPDX-License-Identifier: MPL-2.0
// What lies on the ground as a picture: the light of a lamp or of the headlights, the shadow of a person, a burnt mark. As the game does it, the triangles of the
// collision under the place (the map's and the ones of the objects of the project) are cut to the rectangle of the picture, so it follows kerbs, stairs and
// slopes exactly and never floats over them.
import * as THREE from 'three';
import { modelCol, colParts } from './collision.js';
import { iplQuaternion } from './models.js';

const CELL = 16;                        // m: the squares of world/groundCol.js near()
const OVER = 0.03;                      // m over the ground
const FLATTEST = 0.2;                   // how much a face looks up to count as ground
const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);

// The ground of the places asked for: triangles of the world that look up
export class FloorTris {
  // ground(): world/groundCol.js; ed: the editor (the objects of the project); gd: the data of the game
  constructor({ ground, ed, gd }) { this.ground = ground; this.ed = ed; this.gd = gd; this.own = new Map(); this.found = new Set(); }
  shapeOf(def) {
    if (def.source !== 'samsp-custom') return this.ground()?.col(def.model);
    const key = `${def.id}|${def.model}`;
    if (!this.own.has(key)) {
      this.own.set(key, undefined);
      modelCol(this.gd, def).then((c) => { const p = c && colParts(c.buffer, c.block); this.own.set(key, p ? { verts: p.verts, faces: p.faces, boxes: Float32Array.from(p.boxes.flatMap(b => b.slice(0, 6))) } : null); }).catch(() => this.own.set(key, null));
    }
    return this.own.get(key);
  }
  // Every triangle inside the box of r m around x, y and between two heights, in a list of numbers (9 for each one); null while a collision there is still being read
  around(x, y, low, high, r) {
    const g = this.ground(), out = [];
    if (!g) return null;
    this.found.clear();
    let wait = false;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((y - r) / CELL); j <= Math.floor((y + r) / CELL); j++) {
      const list = g.near(i * CELL + CELL / 2, j * CELL + CELL / 2);
      if (!list) { wait = true; continue; }
      for (const inst of list) {
        if (this.found.has(inst) || g.streamer.hidden.has(inst.index)) continue;
        this.found.add(inst);
        const col = g.col(inst.def.model);
        if (col) this.take(col, M.compose(V.set(inst.x, inst.y, inst.z), iplQuaternion(inst, Q), ONE), x, y, low, high, r, out);
      }
    }
    for (const n of this.ed.nodes.values()) {
      if (n.userData.kind !== 'objects' || !n.visible || !n.parent) continue;
      const e = n.matrixWorld.elements, def = this.gd.models.get(n.userData.model);
      if (!def || Math.abs(e[12] - x) > r + 120 || Math.abs(e[13] - y) > r + 120) continue;
      const col = this.shapeOf(def);
      if (col === undefined) { wait = true; continue; }
      if (col) this.take(col, n.matrixWorld, x, y, low, high, r, out);
    }
    return wait ? null : out;
  }
  take(col, m, x, y, low, high, r, out) {
    const e = m.elements, one = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
      const px = e[0] * ax + e[4] * ay + e[8] * az + e[12], qx = e[0] * bx + e[4] * by + e[8] * bz + e[12], sx = e[0] * cx + e[4] * cy + e[8] * cz + e[12];
      if ((px < x - r && qx < x - r && sx < x - r) || (px > x + r && qx > x + r && sx > x + r)) return;
      const py = e[1] * ax + e[5] * ay + e[9] * az + e[13], qy = e[1] * bx + e[5] * by + e[9] * bz + e[13], sy = e[1] * cx + e[5] * cy + e[9] * cz + e[13];
      if ((py < y - r && qy < y - r && sy < y - r) || (py > y + r && qy > y + r && sy > y + r)) return;
      const pz = e[2] * ax + e[6] * ay + e[10] * az + e[14], qz = e[2] * bx + e[6] * by + e[10] * bz + e[14], sz = e[2] * cx + e[6] * cy + e[10] * cz + e[14];
      if ((pz < low && qz < low && sz < low) || (pz > high && qz > high && sz > high)) return;
      const ux = qx - px, uy = qy - py, uz = qz - pz, vx = sx - px, vy = sy - py, vz = sz - pz, nz = ux * vy - uy * vx, l = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz);
      if (!l || nz / l < FLATTEST) return;
      out.push(px, py, pz, qx, qy, qz, sx, sy, sz);
    };
    const { verts: v, faces: f, boxes: b } = col;
    if (f) for (let i = 0; i < f.length; i += 3) { const p = f[i] * 3, q = f[i + 1] * 3, s = f[i + 2] * 3; one(v[p], v[p + 1], v[p + 2], v[s], v[s + 1], v[s + 2], v[q], v[q + 1], v[q + 2]); }      // (the faces of a collision go round the other way)
    if (b) for (let i = 0; i < b.length; i += 6) {
      const x0 = b[i], y0 = b[i + 1], x1 = b[i + 3], y1 = b[i + 4], z = b[i + 5];              // (its top)
      one(x0, y0, z, x1, y0, z, x1, y1, z); one(x0, y0, z, x1, y1, z, x0, y1, z);
    }
  }
}

const IN = new Float64Array(24), CUT = new Float64Array(24);     // (a triangle cut by four sides has at most seven corners: x, y, z of each, in the picture)
// Cuts the triangles to a rectangle: its middle x, y, the way from the middle to its right side (ax, ay) and to its top (bx, by), and gives each corner to
// put(x, y, z, u, v), three at a time
export function cutTo(tris, x, y, ax, ay, bx, by, put) {
  const la = ax * ax + ay * ay, lb = bx * bx + by * by;
  if (!la || !lb) return;
  for (let t = 0; t < tris.length; t += 9) {
    let n = 3, from = IN, to = CUT;
    for (let k = 0; k < 3; k++) {
      const dx = tris[t + k * 3] - x, dy = tris[t + k * 3 + 1] - y;
      from[k * 3] = (dx * ax + dy * ay) / la; from[k * 3 + 1] = (dx * bx + dy * by) / lb; from[k * 3 + 2] = tris[t + k * 3 + 2];
    }
    for (let s = 0; s < 4 && n; s++) {
      const c = s >> 1, sign = s & 1 ? -1 : 1;
      let m = 0;
      for (let k = 0; k < n; k++) {
        const p = k * 3, q = (k + 1) % n * 3, dp = 1 - from[p + c] * sign, dq = 1 - from[q + c] * sign;
        if (dp >= 0) { to[m * 3] = from[p]; to[m * 3 + 1] = from[p + 1]; to[m * 3 + 2] = from[p + 2]; m++; }
        if ((dp >= 0) !== (dq >= 0)) { const u = dp / (dp - dq); for (let i = 0; i < 3; i++) to[m * 3 + i] = from[p + i] + (from[q + i] - from[p + i]) * u; m++; }
      }
      n = m; const w = from; from = to; to = w;
    }
    for (let k = 1; k + 1 < n; k++) for (const i of [0, k, k + 1]) { const u = from[i * 3], v = from[i * 3 + 1]; put(x + ax * u + bx * v, y + ay * u + by * v, from[i * 3 + 2] + OVER, u * 0.5 + 0.5, v * 0.5 + 0.5); }
  }
}

// The material of a picture on the ground: it darkens (a shadow) or adds light
export const decalMaterial = (map, light) => new THREE.MeshBasicMaterial({
  map, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: !light, ...(light ? { blending: THREE.AdditiveBlending } : {}),
});

// One picture that moves: put() each frame with the triangles around it
export class Decal {
  constructor(scene, map, { light = false, order = 1, max = 900, material = null } = {}) {
    this.max = max; this.light = light;
    const geo = this.geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3); this.uv = new THREE.BufferAttribute(new Float32Array(max * 2), 2); this.tint = new THREE.BufferAttribute(new Float32Array(max * 3).fill(1), 3);
    for (const [name, a] of [['position', this.pos], ['uv', this.uv], ['color', this.tint]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
    this.mat = material || decalMaterial(map, light);
    this.mesh = new THREE.Mesh(geo, this.mat);
    Object.assign(this.mesh, { frustumCulled: false, renderOrder: order, visible: false, raycast() { } });
    this.mesh.userData.noPick = this.mesh.userData.inGame = true;
    scene.add(this.mesh);
  }
  // rect: { x, y, ax, ay, bx, by } (see cutTo); strong: 0 to 1; color: [r, g, b] of a light
  put(tris, rect, strong, color = null) {
    let n = 0;
    if (strong > 0.004 && tris?.length) {
      const P = this.pos.array, U = this.uv.array;
      cutTo(tris, rect.x, rect.y, rect.ax, rect.ay, rect.bx, rect.by, (x, y, z, u, v) => { if (n >= this.max) return; P[n * 3] = x; P[n * 3 + 1] = y; P[n * 3 + 2] = z; U[n * 2] = u; U[n * 2 + 1] = v; n++; });
      n -= n % 3;
    }
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const a of [this.pos, this.uv]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    this.geo.setDrawRange(0, n);
    if (this.light) this.mat.color.setRGB(...(color || [1, 1, 1])).multiplyScalar(strong); else { this.mat.opacity = strong; if (color) this.mat.color.setRGB(...color); }
  }
  hide() { this.mesh.visible = false; }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}
