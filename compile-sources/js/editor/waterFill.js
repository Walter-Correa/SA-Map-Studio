// SPDX-License-Identifier: MPL-2.0
// Filling a basin of the ground with water: from a place clicked inside it, the shore is found by the collision the game uses (world/groundCol.js), on a
// grid of 1 m, and covered with few rectangles (their corners are on the 2 m of the water of the game). They go a little into the ground around, where the land is higher than the water and hides them, so
// the shore seen is the one of the land; they never come out on the other side of it. The level from where the water would run out is worked out too.
import * as THREE from 'three';
import { sharedGround, COL_REACH } from '../world/groundCol.js';
import { iplQuaternion } from '../world/models.js';
import { GRID, even } from './waterModel.js';

export const FILL_REACH = 380;                    // m to each side of the click
const RECTS = 160;                                // the most rectangles of one lake
const STEP = 1;                                   // m of each square of the ground read
const WET = 4;                                    // how much more the water counts than the land at its shore
const INTO = 10;                                  // how far they may go into the land (cells)
const LOOK = 3;                                   // squares of 2 m around the water where the drawn land is looked at
const SHORE = 5;                                  // m from the shore of the collision where the drawn ground is looked at too
export const HIDDEN = 0.25;                              // m the land has to be over the water to hide it
const LAYERS = 8;                                 // surfaces kept in each square (the lowest ones): the ground, floors, roofs, bridges
const HEAD = 4;                                   // m over the water where a surface still holds it (a wall, a floor around a pool); higher, it is over it
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// The surfaces that look up in each square of 1 m around (cx, cy), from the map (without what the project removes) and the objects of the project
// (up to LAYERS, the lowest). levelAt(g, ref) then gives each square its height for a water near ref. objects: [{ model, matrix }]. stop() ends it
export async function readGround(app, cx, cy, objects = [], stop = () => false) {
  const col = sharedGround(app.gd, app.streamer), st = app.streamer, n = 2 * FILL_REACH / STEP, x0 = even(cx) - FILL_REACH, y0 = even(cy) - FILL_REACH;
  const low = new Float32Array(n * n).fill(Infinity), zs = new Float32Array(n * n * LAYERS), count = new Uint8Array(n * n), reach = FILL_REACH + COL_REACH, list = [];
  for (const cell of st.grid.values()) for (const inst of cell) {
    if (inst.isLod || st.hidden.has(inst.index) || Math.abs(inst.x - cx) > reach || Math.abs(inst.y - cy) > reach || inst.z > 900) continue;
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

// The water of the basin at a level: { rects, area (m2), depth (m, the deepest place) }, or null when nothing is under the level there.
// look(x, y, top): the height of the ground drawn on the screen there (or null). The collision of a shore is often coarser than its drawing: squares
// of land near the water where the drawing is under the level get water too, so no corner of the drawn shore stays dry
export function fillBasin(g, start, level, look = null) {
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
  if (look) {
    let edge = [];
    for (let k = 0; k < n * n; k++) if (wet[k]) edge.push(k);
    const seen = new Uint8Array(n * n);
    for (let ring = 0; ring < SHORE && edge.length; ring++) {
      const next = [];
      for (const k of edge) {
        const i = k % n, j = (k - i) / n;
        for (const [o, ok] of [[k - 1, i > 0], [k + 1, i < n - 1], [k - n, j > 0], [k + n, j < n - 1]]) {
          if (!ok || wet[o] || seen[o]) continue;
          seen[o] = 1;
          const a = o % n, b = (o - a) / n, z = look(g.x0 + (a + 0.5) * STEP, g.y0 + (b + 0.5) * STEP, level + 2);
          if (z === null || z === undefined || !(z < level - 0.02)) continue;
          wet[o] = 1; next.push(o); count++;
          a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
        }
      }
      edge = next;
    }
  }
  // In squares of 2 m: 1 = may be covered (land that hides it), 1 + WET = has to be (there is water in it), 2 = better covered (the first land around the
  // water, the corners too: the shore may go a little into it), 0 = may not
  const S = GRID / STEP, N = Math.floor(n / S), x0 = Math.max(0, Math.floor(a0 / S) - INTO), x1 = Math.min(N - 1, Math.floor(a1 / S) + INTO);
  const y0 = Math.max(0, Math.floor(b0 / S) - INTO), y1 = Math.min(N - 1, Math.floor(b1 / S) + INTO), w = x1 - x0 + 1, h = y1 - y0 + 1;
  const state = new Uint8Array(w * h);
  // (land the drawing has lower than the collision does not hide the water: it would be seen over it)
  const drawnHigh = (p, q) => {
    if (!look) return true;
    for (let b = q; b < Math.min(n, q + S); b++) for (let a = p; a < Math.min(n, p + S); a++) {
      const z = look(g.x0 + (a + 0.5) * STEP, g.y0 + (b + 0.5) * STEP, level + 2);
      if (z !== null && z !== undefined && z < level + HIDDEN) return false;
    }
    return true;
  };
  let left = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = (i + x0) * S, q = (j + y0) * S;
    let water = false, near = false, land = Infinity;
    for (let b = Math.max(0, q - 1); b <= Math.min(n - 1, q + S); b++) for (let a = Math.max(0, p - 1); a <= Math.min(n - 1, p + S); a++) {
      const k = b * n + a, inside = a >= p && b >= q && a < p + S && b < q + S;
      if (wet[k]) { near = true; if (inside) water = true; }
      else if (inside) land = Math.min(land, Number.isFinite(low[k]) ? low[k] : -Infinity);
    }
    const s = state[j * w + i] = water ? 1 + WET : near ? 2 : land >= level + HIDDEN ? 1 : 0;
    if (s) left += s - 1;
  }
  // the drawing is looked at in the land near the shore (the rectangles cross more land only between two parts of the water)
  if (look) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (state[j * w + i] !== 1) continue;
    let close = false;
    for (let b = Math.max(0, j - LOOK); b <= Math.min(h - 1, j + LOOK) && !close; b++) for (let a = Math.max(0, i - LOOK); a <= Math.min(w - 1, i + LOOK); a++) if (state[b * w + a] > 1) { close = true; break; }
    if (close && !drawnHigh((i + x0) * S, (j + y0) * S)) state[j * w + i] = 0;
  }
  const rects = [];
  while (left > 0 && rects.length < RECTS) {
    const r = bestRect(state, w, h);
    if (!r || r.gain < WET) break;               // (only some strips of the shore are left, under half a meter wide)
    for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) state[j * w + i] = 0;
    left -= r.gain;
    const X = (i) => g.x0 + (i + x0) * GRID, Y = (j) => g.y0 + (j + y0) * GRID;
    rects.push([X(r.i0), Y(r.j0), X(r.i1 + 1), Y(r.j1 + 1)]);
  }
  return rects.length ? { rects, area: count * STEP * STEP, depth: level - deep } : null;
}

// The rectangle that covers the most of what is still to be covered, with the least land under it
function bestRect(state, w, h) {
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
