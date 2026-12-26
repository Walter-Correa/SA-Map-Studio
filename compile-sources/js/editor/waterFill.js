// SPDX-License-Identifier: MPL-2.0
// Filling a basin of the ground with water: from a place clicked inside it, the shore is found by the collision the game uses (world/groundCol.js), on a
// grid of 1 m, then by the ground as it is drawn, in parts of 0.125 m (coarser for a big lake), and covered with few rectangles (their corners are on the
// 2 m of the water of the game). They go a little into the ground around, where the land is higher than the water: the shore seen is the one of the land.
// No point of the shore is left dry, and they do not come out on the other side of it. The level from where the water would run out is worked out too.
import * as THREE from 'three';
import { sharedGround, COL_REACH } from '../world/groundCol.js';
import { iplQuaternion } from '../world/models.js';
import { GRID, even } from './waterModel.js';

export const FILL_REACH = 380;                    // m to each side of the click
export const RECTS = 160;                                // the most rectangles of one lake
const STEP = 1;                                   // m of each square of the ground read
const WET = 4;                                    // how much more the water counts than the land at its shore
const INTO = 10;                                  // how far they may go into the land (cells)
const FINE = [8, 4, 2], PARTS = 3e6;              // parts of a square to each side, for the ground as it is drawn: the most of them that keep it under PARTS
const SKIN = 0.02;                                // m of water that is none: a surface at the level itself
const SHORE = 5;                                  // m from the shore of the collision where the drawn ground is looked at too
export const HIDDEN = 0.25;                              // m the land has to be over the water to hide it
const WASH = 0.12;                                // m over the water that its waves reach: ground outside the basin as low as this is seen under it
const LAYERS = 8;                                 // surfaces kept in each square (the lowest ones): the ground, floors, roofs, bridges
const HEAD = 4;                                   // m over the water where a surface still holds it (a wall, a floor around a pool); higher, it is over it
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// The surfaces that look up in each square of 1 m around (cx, cy), from the map (without what the project removes) and the objects of the project
// (up to LAYERS, the lowest). levelAt(g, ref) then gives each square its height for a water near ref. objects: [{ model, matrix }]. stop() ends it.
// hidden: the pieces of the map that are not there
export async function readGround(app, cx, cy, objects = [], stop = () => false, hidden = app.streamer.hidden) {
  const col = sharedGround(app.gd, app.streamer), st = app.streamer, n = 2 * FILL_REACH / STEP, x0 = even(cx) - FILL_REACH, y0 = even(cy) - FILL_REACH;
  const low = new Float32Array(n * n).fill(Infinity), zs = new Float32Array(n * n * LAYERS), count = new Uint8Array(n * n), reach = FILL_REACH + COL_REACH, list = [];
  for (const cell of st.grid.values()) for (const inst of cell) {
    if (inst.isLod || hidden.has(inst.index) || Math.abs(inst.x - cx) > reach || Math.abs(inst.y - cy) > reach || inst.z > 900) continue;
    list.push({ model: inst.def.model, inst });
  }
  for (const o of objects) list.push(o);
  for (let wait = list, t = performance.now(); ;) {
    wait = wait.filter(e => col.col(e.model) === undefined);
    if (!wait.length) break;
    if (stop() || performance.now() - t > 240000) return null;
    await sleep(60);
  }
  const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const grid = { low, zs, count, n, x0, y0 };
  let t = performance.now();
  for (const e of list) {
    const c = col.col(e.model);
    if (!c) continue;
    if (e.matrix) m.copy(e.matrix);
    else m.compose(p.set(e.inst.x, e.inst.y, e.inst.z), iplQuaternion(e.inst, q), one);
    put(grid, c, m.elements);
    if (performance.now() - t > 30) { await sleep(0); if (stop()) return null; t = performance.now(); }
  }
  return grid;
}

const BOX = [[4, 5, 7, 6], [0, 2, 3, 1], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];     // the faces of a box, seen from outside

// The faces of a collision that look up, in the squares whose middle they cover
function put(g, { verts, faces, boxes }, e) {
  const at = (x, y, z) => [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]];
  if (faces) {
    const v = [];
    for (let i = 0; i < verts.length; i += 3) v.push(at(verts[i], verts[i + 1], verts[i + 2]));
    for (let i = 0; i < faces.length; i += 3) triangle(g, v[faces[i]], v[faces[i + 2]], v[faces[i + 1]]);      // (the faces of the game turn the other way)
  }
  if (boxes) for (let i = 0; i < boxes.length; i += 6) {
    const c = [];
    for (let k = 0; k < 8; k++) c.push(at(boxes[i + (k & 1 ? 3 : 0)], boxes[i + (k & 2 ? 4 : 1)], boxes[i + (k & 4 ? 5 : 2)]));
    for (const [a, b, d, f] of BOX) { triangle(g, c[a], c[b], c[d]); triangle(g, c[a], c[d], c[f]); }
  }
}

function triangle(g, a, b, c) {
  const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (nz <= 1e-6) return;                                             // it looks down or it is a wall
  const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - g.x0) / STEP - 0.5)), i1 = Math.min(g.n - 1, Math.floor((Math.max(a[0], b[0], c[0]) - g.x0) / STEP - 0.5));
  const j0 = Math.max(0, Math.ceil((Math.min(a[1], b[1], c[1]) - g.y0) / STEP - 0.5)), j1 = Math.min(g.n - 1, Math.floor((Math.max(a[1], b[1], c[1]) - g.y0) / STEP - 0.5));
  for (let j = j0; j <= j1; j++) {
    const y = g.y0 + (j + 0.5) * STEP;
    for (let i = i0; i <= i1; i++) {
      const x = g.x0 + (i + 0.5) * STEP;
      const s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / nz, r = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / nz;
      if (s < -1e-6 || r < -1e-6 || s + r > 1 + 1e-6) continue;
      const z = a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * r, k = j * g.n + i;
      if (z < g.low[k]) g.low[k] = z;
      layer(g, k, z);
    }
  }
}

// A surface in the list of a square (kept in order, from the lowest; one as near as 5 cm to another is the same)
function layer(g, k, z) {
  const at = k * LAYERS, c = g.count[k];
  let i = 0;
  while (i < c && g.zs[at + i] < z) i++;
  if ((i < c && g.zs[at + i] - z < 0.05) || (i > 0 && z - g.zs[at + i - 1] < 0.05)) return;
  if (i >= LAYERS) return;
  for (let m = Math.min(c, LAYERS - 1); m > i; m--) g.zs[at + m] = g.zs[at + m - 1];
  g.zs[at + i] = z;
  if (c < LAYERS) g.count[k] = c + 1;
}

// The height of each square for a water near the level ref (g.low): its highest surface up to HEAD over ref (a floor, a wall round a pool, the
// ground); a roof or a bridge higher than that is over the water and does not hold it. A square whose surfaces are all higher is land
export function levelAt(g, ref) {
  const { zs, count, low, n } = g, top = ref + HEAD;
  for (let k = 0; k < n * n; k++) {
    const c = count[k], at = k * LAYERS;
    if (!c) { low[k] = Infinity; continue; }
    let h = zs[at];
    for (let i = 1; i < c && zs[at + i] <= top; i++) h = zs[at + i];
    low[k] = h;
  }
}

// The basin of a place clicked at height z: g.low set for its water and { start (square), floor (m), spill (the level it runs out from) }, or null.
// The level is worked out again with the surfaces near it until it stays the same (a pool on a floor over a hill holds by its walls, not by the hill)
export function basinOf(g, x, y, z) {
  const start = cellAt(g, x, y);
  if (start < 0 || !g.count[start]) return null;
  // (the floor is the surface clicked: the highest one up to a little over the click)
  const at = start * LAYERS;
  let floor = g.zs[at];
  for (let i = 1; i < g.count[start] && g.zs[at + i] <= z + 0.5; i++) floor = g.zs[at + i];
  let ref = Math.max(z, floor), spill = -Infinity;
  for (let i = 0; i < 8; i++) {
    levelAt(g, ref);
    g.low[start] = floor;
    const s = spillLevel(g, start);
    if (!Number.isFinite(s) || s <= spill + 0.01) { spill = Math.max(spill, s); break; }
    spill = s;
    if (s <= ref) break;
    ref = s;
  }
  levelAt(g, Math.max(ref, spill));
  g.low[start] = floor;
  return { start, floor, spill };
}

export const cellAt = (g, x, y) => {
  const i = Math.floor((x - g.x0) / STEP), j = Math.floor((y - g.y0) / STEP);
  return i < 0 || j < 0 || i >= g.n || j >= g.n ? -1 : j * g.n + i;
};

// The level from where the water put at a square runs out of the basin: over the lowest way from there to the end of the grid (or to a place without
// ground). A level under it stays inside
export function spillLevel(g, start) {
  const { low, n } = g, best = new Float32Array(n * n).fill(Infinity), heap = [[low[start], start]];
  best[start] = low[start];
  while (heap.length) {
    const [h, k] = pop(heap);
    if (h > best[k]) continue;
    const i = k % n, j = (k - i) / n;
    if (!i || !j || i === n - 1 || j === n - 1 || !Number.isFinite(low[k])) return h;
    for (const o of [k - 1, k + 1, k - n, k + n]) {
      const to = Number.isFinite(low[o]) ? Math.max(h, low[o]) : h;
      if (to < best[o]) { best[o] = to; push(heap, [to, o]); }
    }
  }
  return Infinity;
}

function push(h, e) {
  let i = h.push(e) - 1;
  while (i) { const p = (i - 1) >> 1; if (h[p][0] <= e[0]) break; h[i] = h[p]; i = p; }
  h[i] = e;
}
function pop(h) {
  const top = h[0], e = h.pop();
  if (h.length) {
    let i = 0;
    for (;;) { let c = i * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[c][0] >= e[0]) break; h[i] = h[c]; i = c; }
    h[i] = e;
  }
  return top;
}

// The ground as it is drawn, for the shore of a lake: the highest surface of each part of a square (fine: parts to a side) that is not over `top`, of the map and of the objects of
// the project (nodes), or -Infinity where nothing is drawn (or only the low models of far away). Read from the triangles: thousands of rays take
// seconds. box: [i0, j0, i1, j1] of the squares of 1 m to read. The leaves and the wires do not count (what has no collision), nor what is not shown.
// land: the pieces of the map ([[drawing, instance]]), instead of the ones on the screen
export async function readDrawn(app, g, [i0, j0, i1, j1], top, nodes = [], stop = () => false, land = null) {
  const size = (i1 - i0 + 1) * (j1 - j0 + 1), fine = FINE.find(n => size * n * n <= PARTS) || FINE.at(-1);
  const w = (i1 - i0 + 1) * fine, h = (j1 - j0 + 1) * fine, z = new Float32Array(w * h).fill(-Infinity), X = g.x0 + i0, Y = g.y0 + j0, D = 1 / fine;
  const box = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), list = [];
  const ghost = (def) => sharedGround(app.gd, app.streamer).col(def.model) === null;
  const take = (root, of) => root.traverseVisible(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.userData.noPick || !o.geometry?.attributes.position) return;
    const inst = of || o.userData.instance;
    if (inst?.isLod) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    o.updateWorldMatrix(true, false);
    box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    if (box.min.x < X + w * D && box.max.x > X && box.min.y < Y + h * D && box.max.y > Y && box.min.z < top) list.push([o, inst]);
  });
  if (land) for (const [o, inst] of land) take(o, inst);
  else for (const o of app.streamer.pickables()) if (o.visible) take(o);
  for (const o of nodes) if (o.visible) take(o);
  let t = performance.now();
  for (const [o, inst] of list) {
    const pos = o.geometry.attributes.position, index = o.geometry.index, n = index ? index.count : pos.count, mats = Array.isArray(o.material) ? o.material : null, flip = o.matrixWorld.determinant() < 0 ? -1 : 1;
    const none = inst?.def && ghost(inst.def);
    for (const part of mats ? o.geometry.groups : [{ start: 0, count: n, materialIndex: 0 }]) {
      const m = mats ? mats[part.materialIndex] : o.material;
      if (!m || m.visible === false || (none && (m.transparent || m.alphaTest > 0))) continue;
      for (let k = part.start, end = Math.min(n, part.start + part.count); k + 2 < end; k += 3) {
        a.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, index ? index.getX(k + 1) : k + 1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(pos, index ? index.getX(k + 2) : k + 2).applyMatrix4(o.matrixWorld);
        const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (Math.abs(nz) < 1e-7 || (m.side === THREE.FrontSide && nz * flip < 0) || (m.side === THREE.BackSide && nz * flip > 0)) continue;
        const p0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - X) / D - 0.5)), p1 = Math.min(w - 1, Math.floor((Math.max(a.x, b.x, c.x) - X) / D - 0.5));
        const q0 = Math.max(0, Math.ceil((Math.min(a.y, b.y, c.y) - Y) / D - 0.5)), q1 = Math.min(h - 1, Math.floor((Math.max(a.y, b.y, c.y) - Y) / D - 0.5));
        for (let q = q0; q <= q1; q++) for (let p = p0; p <= p1; p++) {
          const x = X + (p + 0.5) * D, y = Y + (q + 0.5) * D;
          const s = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / nz, r = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / nz;
          if (s < -1e-6 || r < -1e-6 || s + r > 1 + 1e-6) continue;
          const v = a.z + (b.z - a.z) * s + (c.z - a.z) * r, at = q * w + p;
          if (v <= top && v > z[at]) z[at] = v;
        }
      }
    }
    if (performance.now() - t > 30) { await sleep(0); if (stop()) return null; t = performance.now(); }
  }
  return { z, w, h, i0, j0, i1, j1, fine };
}

// The squares of 1 m under a level that are joined to the one it starts from: { wet, count, deep (the lowest), box: [i0, j0, i1, j1] }, or null
export function floodOf(g, start, level) {
  const { low, n } = g;
  if (!(low[start] < level)) return null;
  const wet = new Uint8Array(n * n), open = [start];
  let a0 = n, a1 = 0, b0 = n, b1 = 0, count = 0, deep = Infinity;
  wet[start] = 1;
  while (open.length) {
    const k = open.pop(), i = k % n, j = (k - i) / n;
    count++;
    deep = Math.min(deep, low[k]);
    a0 = Math.min(a0, i); a1 = Math.max(a1, i); b0 = Math.min(b0, j); b1 = Math.max(b1, j);
    for (const [o, ok] of [[k - 1, i > 0], [k + 1, i < n - 1], [k - n, j > 0], [k + n, j < n - 1]]) if (ok && !wet[o] && low[o] < level) { wet[o] = 1; open.push(o); }
  }
  return { wet, count, deep, box: [a0, b0, a1, b1] };
}

// The squares around a flood where its rectangles may go
export const aroundOf = (g, [a0, b0, a1, b1]) => { const r = INTO * GRID; return [Math.max(0, a0 - r), Math.max(0, b0 - r), Math.min(g.n - 1, a1 + r), Math.min(g.n - 1, b1 + r)]; };

// The water of the basin at a level: { rects, area (m2), depth (m, the deepest place), out (m2 of it seen outside the basin), dry (m2 of the basin with none) }, or null
// when nothing is under the level there. drawn: the ground as it is drawn (readDrawn), read around it. The collision of a shore is often coarser than its drawing, and
// the rim of a pool narrower than the squares of the water: each square of 2 m is looked at in small parts, as water of the basin, land that hides the
// water, or ground outside where it would be seen
export function fillBasin(g, start, level, drawn = null) {
  const { low, n } = g, f = floodOf(g, start, level), fine = drawn?.fine || 2;
  if (!f) return null;
  const S = GRID / STEP, N = Math.floor(n / S), [a0, b0, a1, b1] = f.box, x0 = Math.max(0, Math.floor(a0 / S) - INTO), x1 = Math.min(N - 1, Math.floor(a1 / S) + INTO);
  const y0 = Math.max(0, Math.floor(b0 / S) - INTO), y1 = Math.min(N - 1, Math.floor(b1 / S) + INTO), w = x1 - x0 + 1, h = y1 - y0 + 1;
  const W = w * S * fine, H = h * S * fine, at = new Float32Array(W * H), sea = new Uint8Array(W * H);         // sea: 1 = water of the basin, 2 = its shore, that the waves wash
  let edge = [];
  for (let q = 0; q < H; q++) for (let p = 0; p < W; p++) {
    const i = x0 * S + (p / fine | 0), j = y0 * S + (q / fine | 0), k = j * n + i, o = q * W + p;
    let z = -Infinity;
    if (drawn && i >= drawn.i0 && i <= drawn.i1 && j >= drawn.j0 && j <= drawn.j1) z = drawn.z[((j - drawn.j0) * fine + q % fine) * drawn.w + (i - drawn.i0) * fine + p % fine];
    at[o] = z === -Infinity ? (Number.isFinite(low[k]) ? low[k] : -Infinity) : z;                                // (nothing drawn: by the collision)
    if (f.wet[k] && at[o] < level - SKIN) sea[o] = 1;
  }
  // the parts of the drawing under the level beside that water are water too, and so is the shore a little over it
  const grow = (mark, under, rings) => {
    for (let r = 0; r < rings && edge.length; r++) {
      const next = [];
      for (const o of edge) {
        const p = o % W, q = (o - p) / W;
        for (const [k, ok] of [[o - 1, p > 0], [o + 1, p < W - 1], [o - W, q > 0], [o + W, q < H - 1]]) if (ok && !sea[k] && at[k] < under && at[k] !== -Infinity) { sea[k] = mark; next.push(k); }
      }
      edge = next;
    }
  };
  const border = () => { edge = []; for (let o = 0; o < sea.length; o++) if (sea[o]) edge.push(o); };
  border(); grow(1, level - SKIN, SHORE * fine);
  border(); grow(2, level + WASH, SHORE * fine);
  // In squares of 2 m: 1 = may be covered (land that hides it), 1 + WET = has to be (there is water in it), 2 = better covered (the first land around the
  // water: the shore may go a little into it), 0 = may not (the water would be seen outside)
  const state = new Uint8Array(w * h), seen = new Float32Array(w * h), wet = new Float32Array(w * h), F = S * fine;
  let left = 0, count = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let water = 0, out = 0, under = 0, near = false;
    for (let q = j * F - 1; q <= j * F + F; q++) for (let p = i * F - 1; p <= i * F + F; p++) {
      if (p < 0 || q < 0 || p >= W || q >= H) continue;
      const o = q * W + p, inside = p >= i * F && q >= j * F && p < i * F + F && q < j * F + F;
      if (sea[o] === 1) { near = true; if (inside) water++; }
      else if (inside && !sea[o] && at[o] < level + WASH) { if (at[o] < level) { under++; out++; } else out += 0.5; }             // (over the level only the waves reach it)
    }
    count += water;
    wet[j * w + i] = water;
    seen[j * w + i] = out;
    const s = state[j * w + i] = water && water * 2 >= under ? 1 + WET : out ? 0 : near ? 2 : 1;
    if (s) left += s - 1;
  }
  const rects = [], parts = fine * fine;
  let out = 0, dry = count;
  while (left > 0 && rects.length < RECTS) {
    const r = bestRect(state, w, h);
    if (!r || r.gain < WET) break;               // (only the land beside the shore is left)
    for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) { const o = j * w + i; state[o] = 0; out += seen[o]; dry -= wet[o]; seen[o] = wet[o] = 0; }
    left -= r.gain;
    const X = (i) => g.x0 + (i + x0) * GRID, Y = (j) => g.y0 + (j + y0) * GRID;
    rects.push([X(r.i0), Y(r.j0), X(r.i1 + 1), Y(r.j1 + 1)]);
  }
  return rects.length ? { rects, area: count / parts, depth: level - f.deep, out: out / parts, dry: dry / parts } : null;
}

const LOWER = 10, FAULT = 0.03;                   // steps of 5 cm a full basin may be lowered, and m2 of it dry or of water outside that nobody sees
// The lake of a place at height `at`: { rects, z, seed, depth, floor, top (the highest level it takes), over (the level asked was higher than that) }, or { why }: 'ground'
// (it could not be read), 'open' (the water would run out), 'low' (the level is under the ground there), 'stopped'. level: null = by the depth at
// the place, or by the brim. objects, hidden: as in readGround; nodes(), land(g, box): as in readDrawn, asked once they are needed
export async function findBasin(app, x, y, at, { level = null, depth = 3, brim = false, objects = [], hidden, nodes = () => [], land = null, stop = () => false }) {
  const g = await readGround(app, x, y, objects, stop, hidden);
  if (stop()) return { why: 'stopped' };
  const basin = g ? basinOf(g, x, y, at) : null, floor = basin?.floor, start = basin?.start;
  if (!basin || !Number.isFinite(floor)) return { why: 'ground' };
  // (the brim: as high as the water stays inside, under the land around it by as much as its waves need to not be seen over it)
  const top = Math.floor((basin.spill - HIDDEN) * 10) / 10;
  if (top - floor < 0.3) return { why: 'open', floor, top };
  const asked = level ?? (brim ? top : Math.round((floor + depth) * 10) / 10), over = asked > top;
  let z = over ? top : asked;
  const flood = floodOf(g, start, z), around = flood && aroundOf(g, flood.box), pieces = around && land ? await land(g, around) : null;
  const drawn = flood && !stop() && await readDrawn(app, g, around, z + 2, nodes(), stop, pieces);
  if (stop()) return { why: 'stopped' };
  // (at the brim: a little lower while some of the shore stays dry or the water is seen outside, where the ground beyond the rim is as low as it)
  let f = flood && fillBasin(g, start, z, drawn);
  const fault = (o) => o.out + o.dry * 2;
  // (a lake that already took all the rectangles there are has its dry parts for that: lowering it would not help. The editor breathes between two tries)
  if (f && level === null && brim) for (let i = 1; i <= LOWER && fault(f) > FAULT && f.rects.length < RECTS; i++) {
    await sleep(0);
    if (stop()) return { why: 'stopped' };
    const lower = Math.round((top - i / 20) * 100) / 100, o = lower - floor >= 0.3 ? fillBasin(g, start, lower, drawn) : null;
    if (o && fault(o) < fault(f) - 0.02) { f = o; z = lower; }
  }
  if (!f) return { why: 'low', floor, top };
  return { rects: f.rects, z, seed: [even(x), even(y), Math.round(floor * 100) / 100], depth: f.depth, floor, top, over };
}

// The rectangle that covers the most of what is still to be covered, with the least land under it
export function bestRect(state, w, h) {
  const need = new Int32Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++) for (let i = 0, row = 0; i < w; i++) { row += state[j * w + i] > 1 ? state[j * w + i] - 1 : 0; need[(j + 1) * (w + 1) + i + 1] = need[j * (w + 1) + i + 1] + row; }
  const high = new Int32Array(w + 1), stack = new Int32Array(w + 2);
  let best = null;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) high[i] = state[j * w + i] ? high[i] + 1 : 0;
    let s = 0;
    for (let i = 0; i <= w; i++) {
      while (s && high[stack[s - 1]] >= high[i]) {
        const tall = high[stack[--s]], i0 = s ? stack[s - 1] + 1 : 0, j0 = j - tall + 1;
        if (!tall) continue;
        const W = w + 1, gain = need[(j + 1) * W + i] - need[j0 * W + i] - need[(j + 1) * W + i0] + need[j0 * W + i0], size = tall * (i - i0);
        if (gain && (!best || gain > best.gain || (gain === best.gain && size < best.size))) best = { gain, size, i0, j0, i1: i - 1, j1: j };
      }
      stack[s++] = i;
    }
  }
  if (best) shrink(best);
  return best;
  // without the land at its sides that it does not need
  function shrink(r) {
    const W = w + 1, sum = (i0, j0, i1, j1) => need[(j1 + 1) * W + i1 + 1] - need[j0 * W + i1 + 1] - need[(j1 + 1) * W + i0] + need[j0 * W + i0];
    while (r.i1 > r.i0 && !sum(r.i0, r.j0, r.i0, r.j1)) r.i0++;
    while (r.i1 > r.i0 && !sum(r.i1, r.j0, r.i1, r.j1)) r.i1--;
    while (r.j1 > r.j0 && !sum(r.i0, r.j0, r.i1, r.j0)) r.j0++;
    while (r.j1 > r.j0 && !sum(r.i0, r.j1, r.i1, r.j1)) r.j1--;
  }
}
