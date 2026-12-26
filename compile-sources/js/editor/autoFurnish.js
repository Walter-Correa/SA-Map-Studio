// SPDX-License-Identifier: MPL-2.0
// Auto Criar: the furniture and the decoration of the rooms of an interior. The pools are the models of the game by kind of piece; every kind of room has a plan of
// what goes in it and how (against a wall, in a corner, in the middle, hung on a wall, in the middle of the ceiling, as a rug, or over another piece).
// A room is a polygon with its walls (furnishRoom): each piece goes with its back to a real wall, whatever the angle of the wall, turned by the
// front of its model (FRONT, SIDE and SEAT, taken from the models looked at one by one from both sides), with room to reach it.
import * as THREE from 'three';
import { UNIT, HEIGHT, DIP } from './autoInterior.js';

const D2R = Math.PI / 180;
const THICK = 0.18;                    // the walls that belong to the neighbor of a room take this much of the room
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// The pools: the models by kind of piece. The front of a model is its -y, unless FRONT says otherwise
export const POOLS = {
  bed: [1795, 1797, 1798, 1700, 1701, 1725, 1745, 1793, 1794],
  wardrobe: [1743, 1730, 2167, 2025, 2204, 2084],
  dresser: [1741, 2020, 2021, 1743, 1730],
  nightstand: [1740],
  couch: [1753, 1756, 1760, 1702, 1707, 1703, 1706, 1761, 1763, 1764, 1766, 1768],
  armchair: [1704, 1708, 1711, 1705, 1758, 1759, 1769, 1735, 1755, 1757],
  tvStand: [2313, 1743, 1730, 2084, 2020, 2021, 1741],
  tv: [1747, 1748, 1749, 1750, 1751, 1752, 1786, 1781, 2312, 2316, 1518, 1429, 1791, 1792, 2317],
  tvUnit: [2296],
  tvFlat: [19787, 19786],
  stereo: [2101, 2102, 2103],
  stereoBig: [2099, 2100],
  speaker: [2229, 2230, 2231, 2232, 2233],
  coffee: [2370, 2024, 2126, 2110, 2109, 2111],
  dining: [1825],
  plant: [2194, 2203, 2241, 2811],
  lampFloor: [2239, 2108, 2023],
  lampTable: [2077, 2726, 2238],
  deskLamp: [2196],
  lampCeil: [2073, 2074, 2076],
  picture: range(2255, 2289),
  trophy: [1736],
  clock: [19825],
  rug: [2815, 2817, 2818],
  small: [2812, 2813, 2816, 2820, 2822, 2826, 2827, 2829, 2830, 2825, 2814],
  kitchenSmall: [2812, 2820, 2822, 2830, 2821, 2823],
  fridge: [2127, 2147, 2131],
  stove: [2017, 2135, 2129],
  sink: [2130, 2136, 2013],
  counter: [2132, 2133, 2134, 2339, 2340, 2336, 2128],
  washer: [2018],
  desk: [2165, 2166, 2169, 2173, 2185],
  pc: [2190],
  chair: [1806, 1722, 1739],
  filing: [2197],
  bookshelf: [2204, 2161, 2162, 2164, 1742],
  copier: [2186],
  toilet: [2514, 2521, 2528, 2738, 2525],
  basin: [2518, 2523, 2524, 2739],
  bath: [2516, 2519, 2526, 2522],
  shower: [2517, 2527],
  radiator: [1738],
};
// The models whose front is not the -y: the chairs 1806 and 1722 look at the +y and the 1739 at the -x; the desk 2185 has its screen (and who sits
// at it) at the +y; the head of the desk lamp points at the +x
const FRONT = { 1806: [0, 1], 1722: [0, 1], 1739: [-1, 0], 2185: [0, 1], 2196: [1, 0] };
export function frontOf(info, cls, id) { return FRONT[id] || [0, -1]; }
// The models with an end that goes against a wall too (in a corner): the side of the model. The baths with the taps or the screen at the +x
const SIDE = { 2522: [1, 0], 2526: [1, 0] };
// Where who works at a desk sits, in the model, when it is not in front of the middle of it: the inside of the L of the desk 2166
const SEAT = { 2166: [0.62, 0.32] };
// the desks that already have a computer on them
const HAS_PC = new Set([2165, 2185]);
// pieces of kitchen made to go together, side by side
const SETS = [[2127, 2129, 2130, 2128], [2131, 2132, 2133, 2134, 2339, 2340], [2017, 2013, 2018], [2135, 2136], [2147, 2336]];
// m free in front of a piece, to reach it (the rest: 0.45)
export const REACH = { plant: 0, lampFloor: 0, speaker: 0.1, radiator: 0.1, nightstand: 0.25, chair: 0.35, armchair: 0.4, couch: 0.35, trophy: 0, coffee: 0, dining: 0, shower: 0.5, fridge: 0.6, stove: 0.6, sink: 0.6 };
// small things that look the same way as the piece they are on; the rest of the small things go turned at random
const ALIGNED = new Set(['tv', 'stereo', 'pc', 'deskLamp']);
// kinds that only one is put in a room, even with the level "Bastante"
const ONLY_ONE = new Set(['bed', 'fridge', 'stove', 'washer', 'toilet', 'bath', 'shower', 'tvStand', 'tvUnit', 'coffee', 'dining', 'desk', 'rug', 'lampCeil', 'stereoBig', 'copier', 'trophy', 'clock']);

// What each kind of room gets: [pool, how many (min, max), mode, options]. Modes: 'wall' (against a wall), 'corner', 'center', 'deskchair', 'hang' (on a wall, at the
// height opt.z), 'ceiling' (in the middle of the ceiling), 'rug' (flat on the floor, in the middle). opt.on: what goes over the piece, [pool, chance, most, 'center'];
// opt.sees: the piece it goes in front of, across the room (the TV and the couch); opt.by: the piece it goes beside; opt.before: the piece it stands before; opt.row:
// side by side with the others of the row
const LAMPS = [['lampTable', 0.85, 1], ['small', 0.35, 1]];
const FURNITURE = {
  sala: [['couch', 1, 1, 'wall'], ['tvStand', 1, 1, 'wall', { sees: 'couch', flat: 0.35, on: [['tv', 1, 1, 'center'], ['stereo', 0.4, 1], ['small', 0.3, 1]] }], ['coffee', 1, 1, 'center', { before: 'couch', on: [['small', 0.9, 2]] }],
    ['rug', 0, 1, 'rug', { before: 'couch' }], ['couch', 0, 1, 'wall'],
    ['armchair', 0, 2, 'wall'], ['plant', 0, 2, 'corner'], ['picture', 1, 3, 'hang', { z: 1.6 }], ['lampCeil', 1, 1, 'ceiling'], ['lampFloor', 0, 1, 'corner']],
  quarto: [['rug', 0, 1, 'rug'], ['bed', 1, 1, 'wall'], ['nightstand', 1, 2, 'wall', { by: 'bed', on: LAMPS }], ['wardrobe', 1, 1, 'wall'],
    ['dresser', 0, 1, 'wall', { on: [['tv', 0.5, 1, 'center'], ['lampTable', 0.4, 1], ['stereo', 0.4, 1]] }], ['plant', 0, 1, 'corner'], ['picture', 1, 3, 'hang', { z: 1.6 }],
    ['lampCeil', 1, 1, 'ceiling'], ['tvFlat', 0, 1, 'hang', { z: 1.45, sees: 'bed' }]],
  cozinha: [['fridge', 1, 1, 'wall', { row: true }], ['stove', 1, 1, 'wall', { row: true, on: [['kitchenSmall', 0.3, 1]] }], ['sink', 1, 1, 'wall', { row: true, on: [['kitchenSmall', 0.5, 1]] }], ['counter', 0, 2, 'wall', { row: true, on: [['kitchenSmall', 0.6, 2]] }],
    ['washer', 0, 1, 'wall', { row: true }], ['dining', 0, 1, 'center'], ['picture', 0, 1, 'hang', { z: 1.9 }], ['clock', 0, 1, 'hang', { z: 2.3 }], ['lampCeil', 1, 1, 'ceiling'], ['plant', 0, 1, 'corner']],
  banheiro: [['toilet', 1, 1, 'wall'], ['basin', 1, 1, 'wall'], ['bath', 0, 1, 'wall'], ['shower', 0, 1, 'corner'], ['radiator', 0, 1, 'wall'],
    ['picture', 0, 1, 'hang', { z: 1.7 }], ['lampCeil', 1, 1, 'ceiling'], ['plant', 0, 1, 'corner']],
  escritorio: [['rug', 0, 1, 'rug'], ['desk', 1, 1, 'wall', { on: [['pc', 0.7, 1, 'center'], ['deskLamp', 0.5, 1], ['small', 0.3, 1]] }], ['chair', 1, 1, 'deskchair'], ['filing', 1, 2, 'wall'], ['bookshelf', 0, 1, 'wall'],
    ['copier', 0, 1, 'wall'], ['plant', 0, 1, 'corner'], ['picture', 1, 2, 'hang', { z: 1.6 }], ['clock', 0, 1, 'hang', { z: 2.3 }], ['lampCeil', 1, 1, 'ceiling']],
  landing: [['rug', 0, 1, 'rug'], ['picture', 2, 4, 'hang', { z: 1.6 }], ['plant', 1, 2, 'corner'], ['lampFloor', 0, 1, 'corner'], ['dresser', 0, 1, 'wall', { on: LAMPS }], ['clock', 0, 1, 'hang', { z: 2.3 }], ['lampCeil', 1, 1, 'ceiling']],
  hall: [['rug', 0, 1, 'rug'], ['picture', 2, 4, 'hang', { z: 1.6 }], ['plant', 0, 2, 'corner'], ['lampFloor', 0, 1, 'corner'], ['dresser', 0, 1, 'wall', { on: LAMPS }], ['lampCeil', 1, 1, 'ceiling'], ['clock', 0, 1, 'hang', { z: 2.3 }]],
};
// What the level "Bastante" (a lot) adds to each kind of room, besides what the level "Poucos" (a few) has
const EXTRA = {
  sala: [['bookshelf', 1, 2, 'wall'], ['chair', 0, 2, 'wall'], ['plant', 1, 2, 'corner'], ['dresser', 0, 1, 'wall', { on: [['lampTable', 0.7, 1], ['small', 0.6, 2], ['stereo', 0.5, 1]] }], ['picture', 1, 3, 'hang', { z: 1.6 }],
    ['trophy', 0, 1, 'hang', { z: 2.1 }], ['clock', 0, 1, 'hang', { z: 2.3 }], ['speaker', 0, 2, 'wall'], ['stereoBig', 0, 1, 'wall'], ['tvUnit', 0, 1, 'wall'], ['lampFloor', 1, 1, 'corner'], ['couch', 0, 1, 'wall'], ['tvFlat', 0, 1, 'hang', { z: 1.5 }]],
  quarto: [['wardrobe', 0, 1, 'wall'], ['bookshelf', 0, 1, 'wall'], ['chair', 0, 1, 'wall'], ['plant', 1, 2, 'corner'], ['nightstand', 0, 1, 'wall', { on: LAMPS }], ['picture', 1, 2, 'hang', { z: 1.6 }],
    ['lampFloor', 0, 1, 'corner'], ['speaker', 0, 2, 'wall'], ['clock', 0, 1, 'hang', { z: 2.3 }], ['stereoBig', 0, 1, 'wall']],
  cozinha: [['counter', 1, 2, 'wall', { row: true, on: [['kitchenSmall', 0.6, 2]] }], ['chair', 1, 2, 'wall'], ['plant', 1, 2, 'corner'], ['bookshelf', 0, 1, 'wall'], ['picture', 1, 1, 'hang', { z: 1.9 }]],
  banheiro: [['basin', 0, 1, 'wall'], ['shower', 0, 1, 'corner'], ['plant', 1, 1, 'corner'], ['picture', 1, 1, 'hang', { z: 1.7 }], ['clock', 0, 1, 'hang', { z: 2.2 }]],
  escritorio: [['bookshelf', 1, 2, 'wall'], ['filing', 1, 2, 'wall'], ['plant', 1, 2, 'corner'], ['chair', 0, 2, 'wall'], ['armchair', 0, 1, 'wall'], ['picture', 1, 2, 'hang', { z: 1.6 }],
    ['lampFloor', 0, 1, 'corner'], ['tvFlat', 0, 1, 'hang', { z: 1.5 }]],
  hall: [['picture', 1, 3, 'hang', { z: 1.6 }], ['plant', 1, 2, 'corner'], ['dresser', 0, 1, 'wall', { on: LAMPS }], ['lampFloor', 0, 1, 'corner']],
  landing: [['picture', 1, 3, 'hang', { z: 1.6 }], ['plant', 1, 2, 'corner'], ['bookshelf', 0, 1, 'wall'], ['armchair', 0, 1, 'wall'], ['lampFloor', 0, 1, 'corner'], ['trophy', 0, 1, 'hang', { z: 2.1 }]],
};

// What a model of the pools is ({ pool, mode }: how it goes in a room, see FURNITURE), null for the others
let kinds = null;
export function kindOf(id) {
  if (!kinds) {
    const modes = new Map();
    for (const list of [...Object.values(FURNITURE), ...Object.values(EXTRA)]) for (const [pool, , , mode] of list) if (!modes.has(pool)) modes.set(pool, mode);
    kinds = new Map();
    for (const [pool, ids] of Object.entries(POOLS)) for (const i of ids) if (!kinds.has(i) || (!kinds.get(i).mode && modes.has(pool))) kinds.set(i, { pool, mode: modes.get(pool) || '' });
  }
  return kinds.get(id) || null;
}

// ---------------------------------------------------------------- the size of a model
const bboxCache = new Map();
export async function infoOf(env, id) {
  if (bboxCache.has(id)) return bboxCache.get(id);
  const g = await env.models.getModel(id);
  const b = new THREE.Box3().setFromObject(g);
  const info = { min: b.min.clone(), max: b.max.clone() };
  bboxCache.set(id, info);
  return info;
}

// The top of a model seen from above, on a grid of TOP m: the height of what is on it at each place (a TV goes on the board of a cabinet, not at the
// height of its raised ends; cups go beside the sink, not over the bowl)
const TOP = 0.025;
const topCache = new Map();
async function topOf(env, id) {
  if (topCache.has(id)) return topCache.get(id);
  const g = await env.models.getModel(id), info = await infoOf(env, id);
  const nx = Math.max(1, Math.ceil((info.max.x - info.min.x) / TOP)), ny = Math.max(1, Math.ceil((info.max.y - info.min.y) / TOP));
  const h = new Float32Array(nx * ny).fill(-Infinity), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    const pos = o.isMesh && o.geometry?.attributes?.position;
    if (!pos) return;
    const ix = o.geometry.index, n = ix ? ix.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      const [a, b, c] = v, det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(det) < 1e-7) continue;
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - info.min.x) / TOP)), i1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x, c.x) - info.min.x) / TOP));
      const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y, c.y) - info.min.y) / TOP)), j1 = Math.min(ny - 1, Math.floor((Math.max(a.y, b.y, c.y) - info.min.y) / TOP));
      for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
        const x = info.min.x + (q + 0.5) * TOP, y = info.min.y + (j + 0.5) * TOP;
        const s = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / det, t = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / det;
        if (s < -0.01 || t < -0.01 || s + t > 1.01) continue;
        const z = a.z + (b.z - a.z) * s + (c.z - a.z) * t;
        if (z > h[j * nx + q]) h[j * nx + q] = z;
      }
    }
  });
  const top = { h, nx, ny, info };
  topCache.set(id, top);
  return top;
}
// Where something with that box (in the model of the piece) rests: the highest place under it, when nearly all of it is at that height; else null
function restAt(top, [x0, y0, x1, y1]) {
  const { h, nx, ny, info } = top, at = (v, lo, n) => Math.max(0, Math.min(n - 1, Math.floor((v - lo) / TOP)));
  const i0 = at(x0, info.min.x, nx), i1 = at(x1, info.min.x, nx), j0 = at(y0, info.min.y, ny), j1 = at(y1, info.min.y, ny);
  let z = -Infinity, n = 0, on = 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) z = Math.max(z, h[j * nx + i]);
  if (z === -Infinity) return null;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { n++; if (h[j * nx + i] > z - 0.015) on++; }
  return on >= n * 0.85 ? z : null;
}

// ---------------------------------------------------------------- shapes seen from above (convex polygons, the corners in order)
export const turn = (x, y, rz) => { const c = Math.cos(rz * D2R), s = Math.sin(rz * D2R); return [x * c - y * s, x * s + y * c]; };
export const angOf = (v) => Math.atan2(v[1], v[0]) / D2R;
// the box of a model turned rz degrees around its origin, at (x, y)
export const boxAt = (info, rz, x = 0, y = 0) => [[info.min.x, info.min.y], [info.max.x, info.min.y], [info.max.x, info.max.y], [info.min.x, info.max.y]]
  .map(([a, b]) => { const p = turn(a, b, rz); return [p[0] + x, p[1] + y]; });
export const span = (pts, v) => { let a = Infinity, b = -Infinity; for (const p of pts) { const t = p[0] * v[0] + p[1] * v[1]; if (t < a) a = t; if (t > b) b = t; } return [a, b]; };
// Whether two of them are nearer than m
export function hit(a, b, m = 0) {
  for (const q of [a, b]) {
    for (let i = 0; i < q.length; i++) {
      const p = q[i], r = q[(i + 1) % q.length], l = Math.hypot(r[0] - p[0], r[1] - p[1]);
      if (l < 1e-6) continue;
      const n = [(r[1] - p[1]) / l, (p[0] - r[0]) / l], [a0, a1] = span(a, n), [b0, b1] = span(b, n);
      if (a0 >= b1 + m - 1e-6 || b0 >= a1 + m - 1e-6) return false;
    }
  }
  return true;
}
function inPoly(p, poly) {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}
// A piece inside the room: its corners (eps toward its middle) and no wall going through it
export function inside(box, poly, eps = 0.01) {
  const cx = box.reduce((s, p) => s + p[0], 0) / box.length, cy = box.reduce((s, p) => s + p[1], 0) / box.length;
  const q = box.map(p => { const l = Math.hypot(p[0] - cx, p[1] - cy) || 1; return [p[0] - (p[0] - cx) / l * eps, p[1] - (p[1] - cy) / l * eps]; });
  if (!q.every(p => inPoly(p, poly))) return false;
  for (let i = 0; i < poly.length; i++) if (hit([poly[i], poly[(i + 1) % poly.length]], q)) return false;
  return true;
}

// The place in front of a piece that looks at n, m deep
export function before(box, n, m) {
  if (m <= 0) return null;
  const u = [-n[1], n[0]], [s0, s1] = span(box, u), [, d1] = span(box, n), e = Math.min(0.05, (s1 - s0) / 4);
  return [[s0 + e, d1], [s1 - e, d1], [s1 - e, d1 + m], [s0 + e, d1 + m]].map(([s, d]) => [u[0] * s + n[0] * d, u[1] * s + n[1] * d]);
}
// The walls of a room (see furnishRoom): { a, l (length), u (along it), n (into the room), open, real }. edges: every side; walls: the ones a piece can go against
export function wallsOf({ walls: sides, core }) {
  const wallOf = ({ a, b, open }, real = true) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; return { a, l, u, n: [-u[1], u[0]], open: !!open, real }; };
  const edges = sides.map(w => wallOf(w)), walls = edges.filter(w => !w.open && w.l > 0.4);
  // a room with hardly a straight wall (a round one): the furniture of the floor goes along the sides of the rectangle inside it
  if (walls.reduce((s, w) => s + (w.l > 1.2 ? w.l : 0), 0) < 2.5 && !edges.some(w => w.open)) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const p = turn(x * core.w / 2, y * core.d / 2, core.ang / D2R); return [p[0] + core.x, p[1] + core.y]; });
    c.forEach((a, i) => walls.push(wallOf({ a, b: c[(i + 1) % 4] }, false)));
  }
  return { edges, walls };
}

// ---------------------------------------------------------------- the rooms of Auto Criar
// edges: the walls of the layout ('h|y|x' / 'v|x|y' -> the room that owns it); the walls of a room belong to its outside, so the ones that belong to a neighbor take
// THICK of the room. params.hasCeiling: the lamps of the ceiling go only when there is one; params.height: where the ceiling is (Auto Criar: HEIGHT)
export async function furnish(rooms, doors, params, env, rng, place, edges) {
  let count = 0;
  for (const r of rooms) {
    // the free area of the room: its line minus what the walls of the neighbors take (r.of: the room a landing is a part of)
    const own = (key) => { const o = edges && edges.get(key); return !!o && o !== r && o !== r.of; };
    let iw = 0, ie = 0, is = 0, inn = 0;
    for (let y = r.y0; y < r.y1; y++) { if (own('v|' + r.x0 + '|' + y)) iw = THICK; if (own('v|' + r.x1 + '|' + y)) ie = THICK; }
    for (let x = r.x0; x < r.x1; x++) { if (own('h|' + r.y0 + '|' + x)) is = THICK; if (own('h|' + r.y1 + '|' + x)) inn = THICK; }
    const ax0 = r.x0 * UNIT + iw, ax1 = r.x1 * UNIT - ie, ay0 = r.y0 * UNIT + is, ay1 = r.y1 * UNIT - inn;
    const poly = [[ax0, ay0], [ax1, ay0], [ax1, ay1], [ax0, ay1]], virt = new Set(r.virtualSides || []);   // virtual: a side that is not a wall (where the stairs start)
    const keep = [];
    for (const dr of doors) {
      const a = dr.alongX ? [dr.from * UNIT - 0.5, dr.line * UNIT - 1.2, (dr.from + dr.len) * UNIT + 0.5, dr.line * UNIT + 1.2] : [dr.line * UNIT - 1.2, dr.from * UNIT - 0.5, dr.line * UNIT + 1.2, (dr.from + dr.len) * UNIT + 0.5];
      if (a[2] > ax0 - 0.1 && a[0] < ax1 + 0.1 && a[3] > ay0 - 0.1 && a[1] < ay1 + 0.1) keep.push([[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]]);
    }
    count += await furnishRoom({
      poly, walls: poly.map((a, i) => ({ a, b: poly[(i + 1) % 4], open: virt.has(i) })), keep, windows: [], type: r.type,
      core: { x: (ax0 + ax1) / 2, y: (ay0 + ay1) / 2, ang: 0, w: ax1 - ax0, d: ay1 - ay0 },
    }, params, env, rng, place);
  }
  return count;
}

// ---------------------------------------------------------------- one room
// space: { poly (counterclockwise, the inside faces of the walls), walls: [{ a, b, open (not a wall: nothing goes against it) }] (along poly), keep: [polygons that stay
// free: the doors, the stairs], windows: [{ poly, z0, z1 (from the floor) }], type, core: the biggest rectangle inside it { x, y (middle), ang (radians), w, d } }
export async function furnishRoom(space, params, env, rng, place) {
  const { poly, core } = space;
  let count = 0;
  const lots = params.furniture >= 2;
  // (env.game: only what the game itself has, because in the Singleplayer each model of the SA-MP counts as a new one)
  const idsOf = (pool) => (POOLS[pool] || []).filter(id => env.gd.models.has(id) && !(env.game && id > 18630));
  const plan = (FURNITURE[space.type] || []).concat(lots ? (EXTRA[space.type] || []) : []);
  const { walls } = wallsOf(space);
  const put = [];                          // the pieces on the floor: { box, h, front (the place in front of it) }
  const hung = [];                         // what hangs on the walls: { box, z0, z1 }
  const over = [];                         // what is over the pieces: { box, z0, z1 }
  const first = {};                        // the first piece of each pool: { id, x, y, rz, box, wall, s (its middle along the wall), n (where it looks at) }
  let row = null;                          // the last piece of the row of the kitchen: { wall, s0, s1, set }
  const wide = (w, box) => span(box.map(p => [p[0] - w.a[0], p[1] - w.a[1]]), w.u);

  // against a wall, with the middle of the piece at s along it and its back gap m from it: { x, y, rz, box }
  const against = (info, id, w, s, gap) => {
    const rz = angOf(w.n) - angOf(frontOf(info, 'depth', id)), b0 = boxAt(info, rz);
    const [s0, s1] = span(b0, w.u), [d0] = span(b0, w.n), k = s - (s0 + s1) / 2, q = gap - d0;
    const x = w.a[0] + w.u[0] * k + w.n[0] * q, y = w.a[1] + w.u[1] * k + w.n[1] * q;
    return { x, y, rz, box: boxAt(info, rz, x, y), half: (s1 - s0) / 2 };
  };
  const halfOf = (info, id) => { const f = frontOf(info, 'depth', id), v = [-f[1], f[0]], [a, b] = span(boxAt(info, 0), v); return (b - a) / 2; };
  const free = (box, h, { margin = 0.05, front = null, skip = null } = {}) => inside(box, poly)
    && !space.keep.some(k => hit(box, k)) && !space.windows.some(w => h > w.z0 + 0.05 && hit(box, w.poly))
    && !put.some(p => p !== skip && (hit(box, p.box, margin) || (p.front && hit(box, p.front))))
    && !hung.some(o => h > o.z0 - 0.05 && hit(box, o.box, 0.02))
    && (!front || (inside(front, poly, 0.03) && !put.some(p => p !== skip && hit(front, p.box))));
  const hangOne = async (id, w, s, zc) => {
    const info = await infoOf(env, id), p = against(info, id, w, s, 0.02), z0 = zc - (info.max.z - info.min.z) / 2, z1 = zc + (info.max.z - info.min.z) / 2;
    if (z1 > (params.height ?? HEIGHT) - 0.1 || !inside(p.box, poly) || space.keep.some(k => hit(p.box, k))) return false;
    if (space.windows.some(q => z1 > q.z0 - 0.05 && z0 < q.z1 + 0.05 && hit(p.box, q.poly))) return false;
    // (nothing tall stands less than 30 cm in front of it)
    if (put.some(t => t.h > z0 - 0.05 && hit(p.box, t.box, 0.3)) || hung.some(o => z1 > o.z0 - 0.12 && z0 < o.z1 + 0.12 && hit(p.box, o.box, 0.12))) return false;
    if (over.some(o => z1 > o.z0 && z0 < o.z1 && hit(p.box, o.box, 0.02))) return false;
    await place(id, p.x, p.y, zc - (info.min.z + info.max.z) / 2, 0, 0, p.rz);
    hung.push({ box: p.box, z0, z1 });
    count++;
    return true;
  };
  // over a piece: where its top is flat under the whole thing (restAt)
  const putOn = async (piece, pool, most, align) => {
    const ids = idsOf(pool), top = await topOf(env, piece.id), I = top.info;
    if (!ids.length) return;
    for (let k = 0; k < most; k++) {
      const id = rng.pick(ids), info = await infoOf(env, id);
      const rz = ALIGNED.has(pool) ? angOf(frontOf(I, 'depth', piece.id)) - angOf(frontOf(info, 'depth', id)) : rng() * 360, b = boxAt(info, rz);   // (in the model of the piece)
      const [bx0, bx1] = span(b, [1, 0]), [by0, by1] = span(b, [0, 1]), w = bx1 - bx0, d = by1 - by0, sw = I.max.x - I.min.x, sd = I.max.y - I.min.y;
      if (w > sw - 0.02 || d > sd - 0.02) continue;
      for (let t = 0; t < 24; t++) {
        const mid = align === 'center' && !piece.tops.length && t < 12;
        // in the middle: as it is, then a little to the back or to the front (a board with a raised edge)
        const f = mid ? (t % 2 ? -1 : 1) * Math.ceil(t / 2) / 12 : 0, fr = frontOf(I, 'depth', piece.id);
        const mx = mid ? (I.min.x + I.max.x) / 2 + f * fr[0] * (sw - w) : I.min.x + w / 2 + rng() * (sw - w);
        const my = mid ? (I.min.y + I.max.y) / 2 + f * fr[1] * (sd - d) : I.min.y + d / 2 + rng() * (sd - d);
        const rect = [mx - w / 2, my - d / 2, mx + w / 2, my + d / 2], g = 0.03;
        if (piece.tops.some(o => rect[0] - g < o[2] && rect[2] + g > o[0] && rect[1] - g < o[3] && rect[3] + g > o[1])) continue;
        const z = restAt(top, rect);
        if (z === null || z - I.min.z > 1.25 || z - I.min.z < 0.2) continue;
        const p = turn(mx - (bx0 + bx1) / 2, my - (by0 + by1) / 2, piece.rz);
        const x = piece.x + p[0], y = piece.y + p[1], z0 = z - I.min.z, z1 = z0 + info.max.z - info.min.z, box = boxAt(info, piece.rz + rz, x, y);
        if (hung.some(o => z1 > o.z0 && z0 < o.z1 && hit(box, o.box, 0.02))) continue;
        await place(id, x, y, z0 - info.min.z, 0, 0, piece.rz + rz);
        over.push({ box, z0, z1 });
        piece.tops.push(rect);
        count++;
        break;
      }
    }
  };
  const putAll = async (piece, on, skipPools = []) => {
    for (const [p, chance, most, align] of on || []) {
      if (skipPools.includes(p) || rng() > chance || (p === 'pc' && HAS_PC.has(piece.id))) continue;
      await putOn(piece, p, most, align);
    }
  };
  const settle = async (pool, id, info, p, extra = {}) => {
    await place(id, p.x, p.y, -info.min.z, 0, 0, p.rz);               // the lowest point of the model on the floor
    count++;
    const piece = { pool, id, x: p.x, y: p.y, rz: p.rz, box: p.box, h: info.max.z - info.min.z, tops: [], ...extra };
    put.push(piece);
    first[pool] ||= piece;
    return piece;
  };
  // a wall for a piece that takes 2 x half m of it, the long ones more often; not: the walls it does not go to
  const pickWall = (half, end, ok = () => true) => {
    const list = walls.filter(w => w.l > 2 * (half + end) && ok(w));
    return list.length ? rng.weighted(list.map(w => [w, w.l - 2 * (half + end) + 0.5])) : null;
  };

  for (const [pool, lo, hi, mode, opt = {}] of plan) {
    const all = idsOf(pool);
    if (!all.length) continue;
    let n = lo + (hi > lo ? rng.int(hi - lo + 1) : 0);
    if (lots && !ONLY_ONE.has(pool) && hi >= 1) n = Math.max(n, hi);          // a lot: every kind that can be repeated goes up to its most
    if (mode === 'ceiling') {
      if (!params.hasCeiling) continue;
      // in the middle of the ceiling; a long room (a corridor) gets one every 6 m or so along its long side
      const along = core.w >= core.d, L = along ? core.w : core.d, k = Math.max(1, Math.round(L / 6.4));
      for (let i = 0; i < k; i++) {
        const id = rng.pick(all), info = await infoOf(env, id), t = ((i + 0.5) / k - 0.5) * L, rz = core.ang / D2R + rng.int(4) * 90;
        const c = turn(along ? t : 0, along ? 0 : t, core.ang / D2R), m = turn((info.min.x + info.max.x) / 2, (info.min.y + info.max.y) / 2, rz);
        await place(id, core.x + c[0] - m[0], core.y + c[1] - m[1], (params.height ?? HEIGHT) - DIP - info.max.z, 0, 0, rz);
        count++;
      }
      continue;
    }
    for (let k = 0; k < n; k++) {
      const kin = opt.row && row?.set ? all.filter(i => row.set.includes(i)) : [];
      const id = rng.pick(kin.length ? kin : all), info = await infoOf(env, id), h = info.max.z - info.min.z;
      const half = halfOf(info, id), front = frontOf(info, 'depth', id);
      if (mode === 'rug') {
        // under the table before the couch, or in the middle of the room
        const by = opt.before && first.coffee?.n ? first.coffee : null;
        for (let t = 0; t < 8; t++) {
          const rz = (by ? angOf(by.n) + 90 : core.ang / D2R) + (by && t < 4 ? 0 : rng.pick([0, 90])), b0 = boxAt(info, rz);
          const mx = b0.reduce((s, p) => s + p[0], 0) / 4, my = b0.reduce((s, p) => s + p[1], 0) / 4;
          const c = by ? [by.box.reduce((s, p) => s + p[0], 0) / 4, by.box.reduce((s, p) => s + p[1], 0) / 4]
            : (() => { const e = turn((rng() - 0.5) * core.w * 0.2, (rng() - 0.5) * core.d * 0.2, core.ang / D2R); return [core.x + e[0], core.y + e[1]]; })();
          if (!inside(boxAt(info, rz, c[0] - mx, c[1] - my), poly, -0.1)) continue;
          await place(id, c[0] - mx, c[1] - my, 0.012 - info.min.z, 0, 0, rz);
          count++;
          break;
        }
        continue;
      }
      if (mode === 'hang') {
        const see = opt.sees && first[opt.sees]?.wall ? first[opt.sees] : null;
        for (let t = 0; t < 40; t++) {
          const w = pickWall(half, 0.2, o => o.real && (!see || t > 24 || o.n[0] * see.n[0] + o.n[1] * see.n[1] < -0.7));
          if (!w) continue;
          const lo2 = 0.2 + half, hi2 = w.l - 0.2 - half;
          let s = lo2 + rng() * (hi2 - lo2);
          if (see && t <= 24) s = Math.max(lo2, Math.min(hi2, seen(see, w) + (rng() - 0.5) * t * 0.1));
          if (await hangOne(id, w, s, opt.z || 1.6)) break;
        }
        continue;
      }
      if (mode === 'deskchair' && first.desk) {
        // at the desk, on the side of who works at it, looking at it
        const dk = first.desk, dn = dk.n, rz = angOf([-dn[0], -dn[1]]) - angOf(front), b0 = boxAt(info, rz), cx = b0.reduce((s, p) => s + p[0], 0) / 4, cy = b0.reduce((s, p) => s + p[1], 0) / 4;
        for (const far of [0.42, 0.34, 0.5, 0.6]) {
          let c;
          if (SEAT[dk.id]) { const q = turn(SEAT[dk.id][0], SEAT[dk.id][1], dk.rz), e = far - 0.42; c = [dk.x + q[0] + dn[0] * e, dk.y + q[1] + dn[1] * e]; }
          else { const u = [-dn[1], dn[0]], [s0, s1] = span(dk.box, u), [, d1] = span(dk.box, dn), s = (s0 + s1) / 2, d = d1 + far; c = [u[0] * s + dn[0] * d, u[1] * s + dn[1] * d]; }
          const p = { x: c[0] - cx, y: c[1] - cy, rz };
          p.box = boxAt(info, rz, p.x, p.y);
          if (!free(p.box, h, { margin: 0.02, skip: dk })) continue;
          await settle(pool, id, info, p, { n: [-dn[0], -dn[1]] });
          break;
        }
        continue;
      }
      if (mode === 'center') {
        const c0 = opt.before && first[opt.before] ? first[opt.before] : null;
        for (let t = 0; t < 40; t++) {
          let rz, c, nn = null;
          if (c0 && t < 16) {
            // before the couch, with its long side along it
            const u = [-c0.n[1], c0.n[0]], long = info.max.x - info.min.x >= info.max.y - info.min.y, [s0, s1] = span(c0.box, u), [, d1] = span(c0.box, c0.n);
            rz = angOf(u) + (long ? 0 : 90);
            const deep = long ? info.max.y - info.min.y : info.max.x - info.min.x, s = (s0 + s1) / 2 + (rng() - 0.5) * 0.04 * t, d = d1 + 0.42 + deep / 2;
            c = [u[0] * s + c0.n[0] * d, u[1] * s + c0.n[1] * d];
            nn = c0.n;
          } else {
            rz = core.ang / D2R + rng.pick([0, 90]);
            const e = turn((rng() - 0.5) * core.w * 0.02 * t, (rng() - 0.5) * core.d * 0.02 * t, core.ang / D2R);
            c = [core.x + e[0], core.y + e[1]];
          }
          const b0 = boxAt(info, rz), p = { x: c[0] - b0.reduce((s, q) => s + q[0], 0) / 4, y: c[1] - b0.reduce((s, q) => s + q[1], 0) / 4, rz };
          p.box = boxAt(info, rz, p.x, p.y);
          if (!inside(p.box, poly, -0.5) || !free(p.box, h, { margin: nn ? 0.38 : 0.6 })) continue;
          await putAll(await settle(pool, id, info, p, { n: nn }), opt.on);
          break;
        }
        continue;
      }
      // against a wall, or in a corner
      const see = opt.sees && first[opt.sees]?.wall ? first[opt.sees] : null, by = opt.by && first[opt.by]?.wall ? first[opt.by] : null, need = REACH[pool] ?? 0.45;
      for (let t = 0; t < 60; t++) {
        let w = null, s = 0;
        const end = mode === 'corner' ? 0.06 : 0.12;
        if (by && t < 6) {                                                     // beside the bed, one side and then the other
          w = by.wall;
          const [b0, b1] = wide(w, by.box);
          s = (t + k) % 2 ? b1 + 0.08 + half : b0 - 0.08 - half;
        } else if (opt.row && row && t < 6) {                                  // side by side with the last one of the row
          w = row.wall;
          s = t % 2 ? row.s0 - 0.01 - half : row.s1 + 0.01 + half;
        } else if (see && t < 24) {                                            // across the room from what it looks at
          w = pickWall(half, end, o => o.n[0] * see.n[0] + o.n[1] * see.n[1] < -0.7);
          if (!w) continue;
          s = Math.max(end + half, Math.min(w.l - end - half, seen(see, w) + (rng() - 0.5) * t * 0.1));
        } else {
          w = pickWall(half, end, o => !see || t > 45 || o !== see.wall);
          if (!w) continue;
          const lo2 = end + half, hi2 = w.l - end - half;
          if (mode === 'corner') {                                             // (a corner that is not square: a little farther from it each time)
            const far = Math.floor(t / 12) * 0.12;
            s = rng() < 0.5 ? Math.min(hi2, lo2 + far) : Math.max(lo2, hi2 - far);
          } else s = lo2 + rng() * (hi2 - lo2);
          if (SIDE[id] && t < 30) {                                            // the end that goes against a wall too
            const q = turn(SIDE[id][0], SIDE[id][1], angOf(w.n) - angOf(front));
            s = q[0] * w.u[0] + q[1] * w.u[1] > 0 ? w.l - 0.04 - half : 0.04 + half;
          }
        }
        if (s < half + 0.02 || s > w.l - half - 0.02) continue;                 // (all of it against this wall)
        const p = against(info, id, w, s, 0.04), reach = need * (t < 40 || lo < 1 ? 1 : 0.5), fr = before(p.box, w.n, reach);
        if (!free(p.box, h, { margin: opt.row && row ? 0.005 : 0.05, front: fr })) continue;
        const piece = await settle(pool, id, info, p, { wall: w, s, n: w.n, front: fr });
        if (opt.row) { const [s0, s1] = wide(w, p.box); row = { wall: w, s0: row?.wall === w ? Math.min(row.s0, s0) : s0, s1: row?.wall === w ? Math.max(row.s1, s1) : s1, set: row?.set || SETS.find(q => q.includes(id)) }; }
        // the TV of the stand is a flat one on the wall above it some of the times
        const flat = opt.flat && w.real && rng() < opt.flat ? idsOf('tvFlat') : [];
        const onWall = flat.length ? await hangOne(rng.pick(flat), w, s, 1.5) : false;
        await putAll(piece, opt.on, onWall ? ['tv'] : []);
        break;
      }
    }
  }
  // where along a wall something is right in front of a piece
  function seen(piece, w) {
    const c = [piece.box.reduce((s, p) => s + p[0], 0) / 4 - w.a[0], piece.box.reduce((s, p) => s + p[1], 0) / 4 - w.a[1]];
    return c[0] * w.u[0] + c[1] * w.u[1];
  }
  return count;
}
