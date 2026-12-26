// SPDX-License-Identifier: MPL-2.0
// A piece of the ground kept ready, for whoever asks for the surface under many points close together (the object brush: hundreds of them at each move of the
// mouse). Asking the map goes through every triangle of every model near the point; here the triangles of the piece are in squares, seen from above, and
// only the ones of the square of the point are looked at. The answer is the same one: the hits of a ray that goes straight down (editor/groundFollow.js).
import * as THREE from 'three';

const SQUARES = 32;                               // on each side of the piece
const OLD = 3000;                                 // ms: some models of the map move by themselves
const FAR = 2500;                                 // m down, as the ray

let kept = null;                                  // the last piece: { ed, ... }, only one at a time

// The piece that has the circle around a place
export function patchAt(ed, x, y, radius) {
  const key = keyOf(ed), now = performance.now();
  if (!kept || kept.ed !== ed || kept.key !== key || now - kept.at > OLD || !kept.has(x, y, radius)) kept = new GroundPatch(ed, x, y, radius + Math.max(8, radius * 0.25), key);
  return kept;
}
export function forgetPatch() { kept = null; }

// Changes when something comes to the map, leaves it, or an item of the project goes to another place
function keyOf(ed) {
  const [own, ...map] = ed.pickTargets();
  let n = map.length, sum = 0;
  for (const o of map) sum += o.id * 1.000001;
  for (const o of own.children) { const p = o.position, r = o.rotation; n++; sum += o.id + p.x * 0.37 + p.y * 0.73 + p.z * 1.31 + r.x * 7.1 + r.y * 11.3 + r.z * 13.7; }
  return n + ':' + sum;
}

class GroundPatch {
  constructor(ed, x, y, half, key) {
    this.ed = ed; this.key = key; this.at = performance.now();
    this.x0 = x - half; this.y0 = y - half; this.x1 = x + half; this.y1 = y + half;
    this.size = 2 * half / SQUARES;
    this.meshes = []; this.others = [];           // others: what is not made only of triangles that stay (a person): the ray goes through them
    this.xyz = []; this.info = [];                // 9 numbers for each triangle; 5: the mesh, its material, its three corners
    const box = new THREE.Box3(), [own, ...map] = ed.pickTargets();
    for (const o of [...own.children, ...map]) {
      box.setFromObject(o);
      if (box.isEmpty() || box.min.x > this.x1 || box.max.x < this.x0 || box.min.y > this.y1 || box.max.y < this.y0) continue;
      o.traverse((m) => this.add(m));
    }
    this.sort();
  }

  has(x, y, r) { return x - r >= this.x0 && x + r <= this.x1 && y - r >= this.y0 && y + r <= this.y1; }

  add(m) {
    if (m.raycast !== THREE.Mesh.prototype.raycast || m.isSkinnedMesh || m.isInstancedMesh || m.isBatchedMesh || m.geometry?.morphAttributes.position) {
      if (m.isMesh || m.isSprite || m.isLine || m.isPoints) this.others.push(m);
      return;
    }
    const geo = m.geometry, pos = geo?.attributes.position, mat = m.material;
    if (!pos || !mat || !m.layers.isEnabled(0)) return;
    const w = new Float64Array(pos.count * 3), v = new THREE.Vector3(), id = this.meshes.length, turned = m.matrixWorld.determinant() < 0;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); w[i * 3] = v.x; w[i * 3 + 1] = v.y; w[i * 3 + 2] = v.z; }
    this.meshes.push(m);
    const index = geo.index, count = index ? index.count : pos.count, range = geo.drawRange;
    const part = (from, to, material, k) => {
      if (!material) return;
      const end = Math.min(count, to, range.start + range.count);
      for (let i = Math.max(from, range.start); i + 2 < end; i += 3) {
        const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
        const ax = w[a * 3], ay = w[a * 3 + 1], bx = w[b * 3], by = w[b * 3 + 1], cx = w[c * 3], cy = w[c * 3 + 1];
        if (Math.max(ax, bx, cx) < this.x0 || Math.min(ax, bx, cx) > this.x1 || Math.max(ay, by, cy) < this.y0 || Math.min(ay, by, cy) > this.y1) continue;
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (!area) continue;                      // (seen from above it is only a line)
        const front = area > 0 !== turned;
        if (material.side === THREE.FrontSide ? !front : material.side === THREE.BackSide ? front : false) continue;
        this.xyz.push(ax, ay, w[a * 3 + 2], bx, by, w[b * 3 + 2], cx, cy, w[c * 3 + 2]);
        this.info.push(id, k, a, b, c);
      }
    };
    if (Array.isArray(mat)) for (const g of geo.groups) part(g.start, g.start + g.count, mat[g.materialIndex], g.materialIndex);
    else part(0, count, mat, 0);
  }

  // The triangles of each square, one list after the other
  sort() {
    const { xyz } = this, n = xyz.length / 9, first = this.first = new Int32Array(SQUARES * SQUARES + 1);
    const each = (fn) => {
      for (let t = 0, i = 0; t < n; t++, i += 9) {
        const x1 = this.col(Math.max(xyz[i], xyz[i + 3], xyz[i + 6])), y0 = this.row(Math.min(xyz[i + 1], xyz[i + 4], xyz[i + 7])), y1 = this.row(Math.max(xyz[i + 1], xyz[i + 4], xyz[i + 7]));
        for (let x = this.col(Math.min(xyz[i], xyz[i + 3], xyz[i + 6])); x <= x1; x++) for (let y = y0; y <= y1; y++) fn(x * SQUARES + y, t);
      }
    };
    each((s) => { first[s + 1]++; });
    for (let s = 0; s < SQUARES * SQUARES; s++) first[s + 1] += first[s];
    const next = first.slice(), list = this.list = new Int32Array(first[SQUARES * SQUARES]);
    each((s, t) => { list[next[s]++] = t; });
  }
  col(x) { return Math.min(SQUARES - 1, Math.max(0, Math.floor((x - this.x0) / this.size))); }
  row(y) { return Math.min(SQUARES - 1, Math.max(0, Math.floor((y - this.y0) / this.size))); }

  // What a ray straight down from this place goes through, the first one first: as the ones of a Raycaster
  hits(ray) {
    const { x, y, z } = ray.ray.origin, { xyz, info, first, list } = this, out = ray.intersectObjects(this.others, false);
    const s = this.col(x) * SQUARES + this.row(y);
    for (let k = first[s]; k < first[s + 1]; k++) {
      const t = list[k], i = t * 9, ax = xyz[i], ay = xyz[i + 1], bx = xyz[i + 3], by = xyz[i + 4], cx = xyz[i + 6], cy = xyz[i + 7];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const v = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area, w = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      const h = xyz[i + 2] + v * (xyz[i + 5] - xyz[i + 2]) + w * (xyz[i + 8] - xyz[i + 2]);
      if (h > z || z - h > FAR) continue;
      const j = t * 5, object = this.meshes[info[j]], a = info[j + 2], b = info[j + 3], c = info[j + 4], pos = object.geometry.attributes.position;
      const normal = THREE.Triangle.getNormal(new THREE.Vector3().fromBufferAttribute(pos, a), new THREE.Vector3().fromBufferAttribute(pos, b), new THREE.Vector3().fromBufferAttribute(pos, c), new THREE.Vector3());
      out.push({ distance: z - h, point: new THREE.Vector3(x, y, h), object, face: { a, b, c, normal, materialIndex: info[j + 1] } });
    }
    return out.sort((p, q) => p.distance - q.distance);
  }
}
