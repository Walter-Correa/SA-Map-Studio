// SPDX-License-Identifier: MPL-2.0
// The sculpted terrain (Montar > Terreno, ui/terrainBuilder.js): a grid of heights and the share of up to 4 textures at each point of it,
// made into own models (editor/terrainBuild.js) in pieces the game can take. The grid is kept by the terrain (in the group of its pieces),
// so it can be changed later and the pieces made again. Everything here is pure: the panel, the map and the worker use it.
//
// The grid: nx by ny squares of `cell` m, (nx + 1) * (ny + 1) points, row by row (x first). A point (i, j) stands at
// x = (i - nx / 2) * cell, y = (j - ny / 2) * cell in the terrain's own space, its height (m) over the terrain's place. paint: 4 bytes a
// point, the share (0 to 255, 255 in all) of each texture.

export const CELLS = [1, 2, 4, 8];                 // the sizes of a square offered (m)
export const MAX_POINTS = 1100000;                // points of the grid at most (1 km of side with squares of 1 m)
export const MAX_SIDE = 4000;                     // m
export const LAYERS = 4;
export const TALLEST = 650;                       // m up or down that can be asked for
export const Q = 0.02;                            // the heights are kept in steps of 2 cm (from -655 to 655 m)
// What the ground of each texture is made of, for the steps, the dust of the tires and (in Singleplayer) the grass of the game:
// [surface of data/surfinfo.dat, name]
export const TERRAIN_SURFACES = [
  [10, 'Grama'], [13, 'Grama seca'], [26, 'Terra'], [6, 'Cascalho'], [33, 'Areia'], [35, 'Pedra'], [1, 'Asfalto'], [4, 'Calçada e concreto'],
];
export const TERRAIN_DEFAULT = Object.freeze({ fit: false, band: 8, lod: true, tile: 8 });

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// A new terrain: w by h m (rounded to whole squares), flat at height 0, all of the first texture
export function newTerrain(w, h, cell, layers) {
  cell = CELLS.includes(+cell) ? +cell : 2;
  const nx = clamp(Math.round(w / cell), 2, Math.floor(MAX_SIDE / cell)), ny = clamp(Math.round(h / cell), 2, Math.floor(MAX_SIDE / cell));
  const n = (nx + 1) * (ny + 1);
  if (n > MAX_POINTS) return null;
  const paint = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) paint[i * 4] = 255;
  return { nx, ny, cell, heights: new Float32Array(n), paint, layers: (layers || []).slice(0, LAYERS), ...TERRAIN_DEFAULT, shade: null };
}

export const pointCount = (t) => (t.nx + 1) * (t.ny + 1);
export const sizeOf = (t) => [t.nx * t.cell, t.ny * t.cell];
// The place of point (i, j) in the terrain's space
export const px = (t, i) => (i - t.nx / 2) * t.cell;
export const py = (t, j) => (j - t.ny / 2) * t.cell;

// The height at any place of the terrain's space (between the points, on the two triangles of the square, as the model has it); null outside
export function heightAt(t, x, y, heights = t.heights) {
  const fx = x / t.cell + t.nx / 2, fy = y / t.cell + t.ny / 2;
  if (fx < 0 || fy < 0 || fx > t.nx || fy > t.ny) return null;
  const i = Math.min(t.nx - 1, Math.floor(fx)), j = Math.min(t.ny - 1, Math.floor(fy)), u = fx - i, v = fy - j, W = t.nx + 1;
  const a = heights[j * W + i], b = heights[j * W + i + 1], c = heights[(j + 1) * W + i], d = heights[(j + 1) * W + i + 1];
  // (the square is cut from (i, j) to (i + 1, j + 1), as in editor/terrainBuild.js)
  return u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
}

// The first place where a line (in the terrain's space: from o along the unit direction d) meets the terrain, or null
export function rayHit(t, o, d, far = 5000, heights = t.heights) {
  const [W, H] = sizeOf(t);
  // the part of the line over the rectangle of the terrain
  let t0 = 0, t1 = far;
  for (const [oo, dd, lo, hi] of [[o[0], d[0], -W / 2, W / 2], [o[1], d[1], -H / 2, H / 2]]) {
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return null; continue; }
    let a = (lo - oo) / dd, b = (hi - oo) / dd;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  if (t0 > t1) return null;
  const step = t.cell * 0.5;
  const above = (s) => { const x = o[0] + d[0] * s, y = o[1] + d[1] * s, h = heightAt(t, x, y, heights); return h === null ? null : o[2] + d[2] * s - h; };
  let prev = t0, pv = above(t0);
  if (pv !== null && pv <= 0) return null;                    // (the eye under the ground)
  for (let s = t0 + step; s <= t1 + step; s += step) {
    const cur = Math.min(s, t1), v = above(cur);
    if (v === null) { prev = cur; pv = v; continue; }
    if (v <= 0 && pv !== null) {
      let a = prev, b = cur;
      for (let k = 0; k < 20; k++) { const m = (a + b) / 2, mv = above(m); if (mv !== null && mv > 0) a = m; else b = m; }
      return [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b];
    }
    prev = cur; pv = v;
    if (cur >= t1) break;
  }
  return null;
}

// ------------------------------------------------------------------------------------------------ brushes

const fall = (d, r) => (d >= r ? 0 : (1 - (d / r) ** 2) ** 2);

// The points a circle (radius r, in the terrain's space) touches: { i0, i1, j0, j1 }, or null
export function rectOf(t, x, y, r) {
  const i0 = Math.max(0, Math.floor((x - r) / t.cell + t.nx / 2)), i1 = Math.min(t.nx, Math.ceil((x + r) / t.cell + t.nx / 2));
  const j0 = Math.max(0, Math.floor((y - r) / t.cell + t.ny / 2)), j1 = Math.min(t.ny, Math.ceil((y + r) / t.cell + t.ny / 2));
  return i0 > i1 || j0 > j1 ? null : { i0, i1, j0, j1 };
}
export const joinRect = (a, b) => (!a ? b : !b ? a : { i0: Math.min(a.i0, b.i0), i1: Math.max(a.i1, b.i1), j0: Math.min(a.j0, b.j0), j1: Math.max(a.j1, b.j1) });

// One touch of the brush of shape at (x, y): kind 'up', 'down', 'smooth' or 'flat' (to the height `level`); strength 0 to 1 (a touch of a
// sixtieth of a second: the brush gives one at every frame while it is held, with the time it took). Returns the points changed (rect) or null
export function shapeDab(t, kind, x, y, r, strength, level = 0) {
  const rc = rectOf(t, x, y, r);
  if (!rc) return null;
  const W = t.nx + 1, h = t.heights;
  const step = Math.max(0.01, r * 0.008) * strength;            // up and down: a bigger circle raises faster (at full strength, half its radius a second)
  let src = null;
  if (kind === 'smooth') {                                      // (the mean of the neighbors as they were before this touch)
    const { i0, i1, j0, j1 } = rc;
    src = new Float32Array((i1 - i0 + 3) * (j1 - j0 + 3));
    for (let j = j0 - 1, k = 0; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++, k++) src[k] = h[clamp(j, 0, t.ny) * W + clamp(i, 0, t.nx)];
  }
  const sw = rc.i1 - rc.i0 + 3;
  for (let j = rc.j0; j <= rc.j1; j++) for (let i = rc.i0; i <= rc.i1; i++) {
    const f = fall(Math.hypot(px(t, i) - x, py(t, j) - y), r);
    if (!f) continue;
    const k = j * W + i;
    if (kind === 'up') h[k] += step * f;
    else if (kind === 'down') h[k] -= step * f;
    else if (kind === 'flat') h[k] += (level - h[k]) * Math.min(1, f * strength * 0.15);
    else if (kind === 'smooth') {
      const s = (j - rc.j0 + 1) * sw + (i - rc.i0 + 1);
      const mean = (src[s - sw - 1] + src[s - sw] + src[s - sw + 1] + src[s - 1] + src[s] + src[s + 1] + src[s + sw - 1] + src[s + sw] + src[s + sw + 1]) / 9;
      h[k] += (mean - h[k]) * Math.min(1, f * strength * 0.5);
    }
    h[k] = clamp(h[k], -600, 600);
  }
  return rc;
}

// A ramp from a = [x, y, z] to b, r wide on each side: the points near the line go to its height, softly at the sides
export function rampDab(t, a, b, r) {
  const rc = joinRect(rectOf(t, a[0], a[1], r), rectOf(t, b[0], b[1], r));
  if (!rc) return null;
  const W = t.nx + 1, dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
  let changed = null;
  for (let j = rc.j0; j <= rc.j1; j++) for (let i = rc.i0; i <= rc.i1; i++) {
    const x = px(t, i), y = py(t, j);
    const s = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L2, 0, 1);
    const d = Math.hypot(x - (a[0] + dx * s), y - (a[1] + dy * s));
    // (full on the band of the ramp, then softly down to the ground at its sides)
    const f = d <= r * 0.5 ? 1 : fall(d - r * 0.5, r * 0.5);
    if (!f) continue;
    const k = j * W + i;
    t.heights[k] += (a[2] + (b[2] - a[2]) * s - t.heights[k]) * f;
    changed = joinRect(changed, { i0: i, i1: i, j0: j, j1: j });
  }
  return changed;
}

// One touch of the brush of texture: more of texture `layer` at (x, y), the others giving way
export function paintDab(t, layer, x, y, r, strength) {
  const rc = rectOf(t, x, y, r);
  if (!rc) return null;
  const W = t.nx + 1, p = t.paint;
  for (let j = rc.j0; j <= rc.j1; j++) for (let i = rc.i0; i <= rc.i1; i++) {
    const f = Math.min(1, fall(Math.hypot(px(t, i) - x, py(t, j) - y), r) * strength * 0.12);
    if (!f) continue;
    const k = (j * W + i) * 4;
    const now = p[k + layer], add = Math.min(255 - now, Math.round((255 - now) * f + 1));
    if (add <= 0) continue;
    const rest = 255 - now, left = rest - add;
    let sum = 0;
    for (let l = 0; l < LAYERS; l++) if (l !== layer) { p[k + l] = rest ? Math.floor(p[k + l] * left / rest) : 0; sum += p[k + l]; }
    p[k + layer] = 255 - sum;
  }
  return rc;
}

// The whole terrain of one texture
export function coverWith(t, layer) {
  t.paint.fill(0);
  for (let i = layer; i < t.paint.length; i += LAYERS) t.paint[i] = 255;
}
// Whether the paint inside a rect is still the one of `was` (a copy of the paint of before)
export function sameRect(t, was, rc) {
  const W = t.nx + 1;
  for (let j = rc.j0; j <= rc.j1; j++) for (let k = (j * W + rc.i0) * LAYERS, end = (j * W + rc.i1 + 1) * LAYERS; k < end; k++) if (t.paint[k] !== was[k]) return false;
  return true;
}

// A texture taken away from the terrain: its share goes to the first texture; the ones after it move down one place
export function dropLayer(t, layer) {
  const p = t.paint, n = pointCount(t);
  for (let v = 0; v < n; v++) {
    const k = v * 4, w = p[k + layer];
    for (let l = layer; l < LAYERS - 1; l++) p[k + l] = p[k + l + 1];
    p[k + LAYERS - 1] = 0;
    p[k] = Math.min(255, p[k] + w);
  }
  t.layers.splice(layer, 1);
}

// The grid with squares added to its sides (left, right, bottom, top; less than 0: taken away): what is added goes on from the border, with its
// height and its textures. The middle of the terrain moves by the shift that comes back (m, in the terrain's space). null: too small or too big
export function resizeTerrain(t, { l = 0, r = 0, b = 0, u = 0 }) {
  const nx = t.nx + l + r, ny = t.ny + b + u, n = (nx + 1) * (ny + 1);
  if (nx < 2 || ny < 2 || nx * t.cell > MAX_SIDE || ny * t.cell > MAX_SIDE || n > MAX_POINTS) return null;
  const heights = new Float32Array(n), paint = new Uint8Array(n * 4), W = t.nx + 1;
  for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) {
    const o = clamp(j - b, 0, t.ny) * W + clamp(i - l, 0, t.nx);
    heights[k] = t.heights[o];
    for (let c = 0; c < 4; c++) paint[k * 4 + c] = t.paint[o * 4 + c];
  }
  return { grid: { nx, ny, cell: t.cell, heights, paint }, shift: [(r - l) / 2 * t.cell, (u - b) / 2 * t.cell] };
}

// The same terrain with squares of another size (m); its sides go to whole squares. null: too many points
export function recellTerrain(t, cell) {
  const [w, h] = sizeOf(t), at = newTerrain(w, h, cell, []);
  if (!at) return null;
  const W = t.nx + 1;
  for (let j = 0, k = 0; j <= at.ny; j++) for (let i = 0; i <= at.nx; i++, k++) {
    const fx = clamp(px(at, i) / t.cell + t.nx / 2, 0, t.nx), fy = clamp(py(at, j) / t.cell + t.ny / 2, 0, t.ny);
    at.heights[k] = heightAt(t, (fx - t.nx / 2) * t.cell, (fy - t.ny / 2) * t.cell);
    const i0 = Math.min(t.nx - 1, Math.floor(fx)), j0 = Math.min(t.ny - 1, Math.floor(fy)), a = fx - i0, c = fy - j0;
    for (let p = 0; p < 4; p++) {
      const v = (di, dj) => t.paint[((j0 + dj) * W + i0 + di) * 4 + p];
      at.paint[k * 4 + p] = Math.round((v(0, 0) * (1 - a) + v(1, 0) * a) * (1 - c) + (v(0, 1) * (1 - a) + v(1, 1) * a) * c);
    }
  }
  return { nx: at.nx, ny: at.ny, cell: at.cell, heights: at.heights, paint: at.paint };
}

// The heights from a picture in shades of gray (rgba, w by h pixels): black is `low`, white is `high`
export function heightsFromPicture(t, rgba, w, h, low, high) {
  const W = t.nx + 1;
  for (let j = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++) {
    // (the top of the picture is the north of the terrain)
    const u = i / t.nx * (w - 1), v = (1 - j / t.ny) * (h - 1);
    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fu = u - x0, fv = v - y0;
    const g = (x, y) => { const k = (y * w + x) * 4; return (rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114) / 255; };
    const val = (g(x0, y0) * (1 - fu) + g(x1, y0) * fu) * (1 - fv) + (g(x0, y1) * (1 - fu) + g(x1, y1) * fu) * fv;
    t.heights[j * W + i] = low + (high - low) * val;
  }
}

// A copy of the points of a rect (for the undo of a stroke) and putting them back
export function takeRect(t, rc) {
  const W = t.nx + 1, w = rc.i1 - rc.i0 + 1, n = w * (rc.j1 - rc.j0 + 1);
  const h = new Float32Array(n), p = new Uint8Array(n * 4);
  for (let j = rc.j0, k = 0; j <= rc.j1; j++, k += w) {
    h.set(t.heights.subarray(j * W + rc.i0, j * W + rc.i1 + 1), k);
    p.set(t.paint.subarray((j * W + rc.i0) * 4, (j * W + rc.i1 + 1) * 4), k * 4);
  }
  return { rc, h, p };
}
export function putRect(t, { rc, h, p }) {
  const W = t.nx + 1, w = rc.i1 - rc.i0 + 1;
  for (let j = rc.j0, k = 0; j <= rc.j1; j++, k += w) {
    t.heights.set(h.subarray(k, k + w), j * W + rc.i0);
    t.paint.set(p.subarray(k * 4, (k + w) * 4), (j * W + rc.i0) * 4);
  }
}

// ------------------------------------------------------------------------------------------------ the edge on the ground of the game

// The heights with the edge brought to the ground around (ground: Float32Array, one for each point, NaN where there is none; null: no fit):
// the points of the border a bit under it (so no seam shows), softly back to the terrain's own heights `band` m inside. Into out, only
// for the points of rc when given
export function fittedHeights(t, ground, out = new Float32Array(t.heights.length), rc = null) {
  const W = t.nx + 1, band = Math.max(t.cell, t.band);
  const i0 = rc ? rc.i0 : 0, i1 = rc ? rc.i1 : t.nx, j0 = rc ? rc.j0 : 0, j1 = rc ? rc.j1 : t.ny;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * W + i, s = Math.min(i, j, t.nx - i, t.ny - j) * t.cell, g = ground && s < band ? ground[k] : NaN;
    if (!Number.isFinite(g)) { out[k] = t.heights[k]; continue; }
    const u = s / band, f = u * u * (3 - 2 * u);
    out[k] = (g - 0.05) * (1 - f) + t.heights[k] * f;
  }
  return out;
}
// The points the fit looks at (inside the band): their indexes
export function bandPoints(t) {
  const out = [], W = t.nx + 1, n = Math.ceil(Math.max(t.cell, t.band) / t.cell);
  for (let j = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++) if (Math.min(i, j, t.nx - i, t.ny - j) < n) out.push(j * W + i);
  return out;
}

// ------------------------------------------------------------------------------------------------ kept in the project

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
async function squeeze(bytes, way) {
  const st = new Blob([bytes]).stream().pipeThrough(way === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(st).arrayBuffer());
}

// What the project keeps of a terrain (JSON): the heights in steps of Q and the paint, squeezed
export async function packTerrain(t, extra = {}) {
  const n = pointCount(t), hq = new Int16Array(n);
  for (let i = 0; i < n; i++) hq[i] = clamp(Math.round(t.heights[i] / Q), -32767, 32767);
  return {
    v: 1, nx: t.nx, ny: t.ny, cell: t.cell, layers: t.layers.map(l => ({ txd: String(l.txd || ''), texture: String(l.texture || ''), model: l.model | 0, surface: l.surface | 0 })),
    fit: !!t.fit, band: +t.band || 8, lod: t.lod !== false, tile: +t.tile || 8, shade: t.shade || null,
    h: b64(await squeeze(new Uint8Array(hq.buffer), 'in')), p: b64(await squeeze(t.paint, 'in')), ...extra,
  };
}

// What the project keeps of the game's ground under the edge of a terrain (its heights there, NaN elsewhere: see sampleGround in
// ui/terrainBuilder.js), in steps of Q, squeezed; and the ground of that (null when it does not fit the terrain)
const NO_GROUND = -32768;
export async function packGround(g) {
  const q = new Int16Array(g.length);
  for (let i = 0; i < g.length; i++) q[i] = Number.isFinite(g[i]) ? clamp(Math.round(g[i] / Q), -32767, 32767) : NO_GROUND;
  return { v: 1, n: g.length, h: b64(await squeeze(new Uint8Array(q.buffer), 'in')) };
}
export async function unpackGround(t, k) {
  if (k?.v !== 1 || k.n !== pointCount(t)) return null;
  try {
    const b = await squeeze(unb64(k.h), 'out');
    if (b.length !== k.n * 2) return null;
    const q = new Int16Array(b.buffer, b.byteOffset, k.n), out = new Float32Array(k.n);
    for (let i = 0; i < k.n; i++) out[i] = q[i] === NO_GROUND ? NaN : q[i] * Q;
    return out;
  } catch { return null; }
}

// The terrain of what the project keeps, or null when it is not one
export async function unpackTerrain(k) {
  if (!k || k.v !== 1 || !(k.nx >= 2) || !(k.ny >= 2) || !CELLS.includes(k.cell)) return null;
  const n = (k.nx + 1) * (k.ny + 1);
  try {
    const hb = await squeeze(unb64(k.h), 'out'), pb = await squeeze(unb64(k.p), 'out');
    if (hb.length !== n * 2 || pb.length !== n * 4) return null;
    const hq = new Int16Array(hb.buffer, hb.byteOffset, n), heights = new Float32Array(n);
    for (let i = 0; i < n; i++) heights[i] = hq[i] * Q;
    const layers = (Array.isArray(k.layers) ? k.layers : []).slice(0, LAYERS).map(l => ({ txd: String(l.txd || ''), texture: String(l.texture || ''), model: l.model | 0, surface: l.surface | 0 }));
    if (!layers.length) return null;
    return { nx: k.nx, ny: k.ny, cell: k.cell, heights, paint: new Uint8Array(pb), layers, fit: !!k.fit, band: clamp(+k.band || 8, 1, 100), lod: k.lod !== false, tile: clamp(+k.tile || 8, 1, 64), shade: k.shade || null };
  } catch { return null; }
}
