// SPDX-License-Identifier: MPL-2.0
// The land the AI asks for in words (a hill, a ridge, a path up to its top, an island) on the grid of a terrain (editor/terrain.js), which the user makes
// with the brushes of Montar > Terreno. Everything works in the terrain's own space (m from its middle), with heights over its base; nothing here knows the map.
import * as T from '../editor/terrain.js';
import { dice } from '../editor/scatter.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const soft = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const R2D = 180 / Math.PI;

// ---------------------------------------------------------------------------------------------- places on the grid
// How much of a shape each point has, 0 to 1. where: { at, r } a circle, { area } a polygon, { points, w } along a line, or nothing: all of it; edge: m it
// takes to end, outside of the shape. Gives fn(x, y)
const segDist = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], s = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1); return [Math.hypot(x - a[0] - dx * s, y - a[1] - dy * s), s]; };
export function insideOf(x, y, area) {
  let yes = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) if ((area[i][1] > y) !== (area[j][1] > y) && x < (area[j][0] - area[i][0]) * (y - area[i][1]) / (area[j][1] - area[i][1]) + area[i][0]) yes = !yes;
  return yes;
}
export function shareOf(where, edge) {
  const out = (d) => (d <= 0 ? 1 : edge > 0 ? 1 - soft(d / edge) : 0);
  if (where.area) return (x, y) => (insideOf(x, y, where.area) ? 1 : out(Math.min(...where.area.map((a, i) => segDist(x, y, a, where.area[(i + 1) % where.area.length])[0]))));
  if (where.at) return (x, y) => out(Math.hypot(x - where.at[0], y - where.at[1]) - where.r);
  return () => 1;
}
// The points near a line (within r of it): fn(index of the point, distance, height of the line there)
function alongLine(t, line, r, fn) {
  const n = T.pointCount(t), far = new Float32Array(n).fill(Infinity), level = new Float32Array(n), W = t.nx + 1;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], rc = T.joinRect(T.rectOf(t, a[0], a[1], r), T.rectOf(t, b[0], b[1], r));
    if (rc) for (let j = rc.j0; j <= rc.j1; j++) for (let q = rc.i0; q <= rc.i1; q++) {
      const [d, s] = segDist(T.px(t, q), T.py(t, j), a, b), k = j * W + q;
      if (d < far[k]) { far[k] = d; level[k] = (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * s; }
    }
  }
  for (let k = 0; k < n; k++) if (far[k] <= r) fn(k, far[k], level[k]);
}
const each = (t, fn) => { for (let j = 0, k = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++, k++) fn(k, T.px(t, i), T.py(t, j)); };

// A smooth noise from -1 to 1, with bumps `scale` m apart, always the same for a seed
export function noise(seed) {
  const draw = dice(seed), table = Float32Array.from({ length: 1024 }, () => draw() * 2 - 1), at = (x, y) => table[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) & 1023];
  const one = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = soft(x - i), v = soft(y - j); return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
  return (x, y) => (one(x, y) + one(x * 2.1 + 40, y * 2.1 - 17) * 0.45 + one(x * 4.3 - 9, y * 4.3 + 71) * 0.2) / 1.35;
}

// ---------------------------------------------------------------------------------------------- paint
// More of a texture at a point: share 0 (as it is) to 1 (only this one)
function paintAt(t, layer, k, share) {
  const p = t.paint, now = p[k * 4 + layer], add = Math.round((255 - now) * share);
  if (add <= 0) return;
  const rest = 255 - now, left = rest - add;
  let sum = 0;
  for (let l = 0; l < T.LAYERS; l++) if (l !== layer) { p[k * 4 + l] = rest ? Math.floor(p[k * 4 + l] * left / rest) : 0; sum += p[k * 4 + l]; }
  p[k * 4 + layer] = 255 - sum;
}
// How steep the land is at each point, in degrees
export function slopes(t, h = t.heights) {
  const W = t.nx + 1, out = new Float32Array(h.length);
  for (let j = 0, k = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++, k++) {
    const l = Math.max(0, i - 1), r = Math.min(t.nx, i + 1), b = Math.max(0, j - 1), u = Math.min(t.ny, j + 1);
    out[k] = Math.atan(Math.hypot((h[j * W + r] - h[j * W + l]) / ((r - l) * t.cell), (h[u * W + i] - h[b * W + i]) / ((u - b) * t.cell))) * R2D;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- shapes
// Each one changes the heights of the grid (t), with what the AI said (o), its places already in the space of the terrain
export const SHAPES = {
  // a hill, or a hollow with h below 0. top: the radius that is flat; rough: 0 (round) to 1 (broken sides, as a rock)
  hill(t, o) {
    const top = o.top || 0, rough = o.rough || 0, bumps = noise(o.seed ?? 7), sides = noise((o.seed ?? 7) + 31);
    each(t, (k, x, y) => {
      const dx = x - o.at[0], dy = y - o.at[1], d = Math.hypot(dx, dy) || 1e-6;
      const r = o.r * (1 + 0.3 * rough * sides(dx / d * 1.6, dy / d * 1.6));
      if (d >= r) return;
      const f = 1 - soft((d - top) / Math.max(0.01, r - top));
      t.heights[k] += o.h * f * (1 + (d > top ? 0.35 * rough * bumps(x / (o.r * 0.22), y / (o.r * 0.22)) * (1 - f) * 2 : 0));
    });
  },
  // raised (or dug) along a line: a ridge, a dam, the bed of a river
  ridge(t, o) { alongLine(t, o.line, o.w / 2, (k, d) => { const top = Math.min(o.top || 0, o.w / 2 - 0.01); t.heights[k] += o.h * (1 - soft((d - top) / (o.w / 2 - top))); }); },
  // a part at one height: a plateau, a place for a building
  flat(t, o) {
    const f = shareOf(o, o.edge ?? 6);
    let h = o.h;
    if (h === undefined) { let n = 0, s = 0; each(t, (k, x, y) => { if (f(x, y) === 1) { n++; s += t.heights[k]; } }); h = n ? s / n : 0; }
    each(t, (k, x, y) => { t.heights[k] += (h - t.heights[k]) * f(x, y); });
  },
  raise(t, o) { const f = shareOf(o, o.edge ?? 6); each(t, (k, x, y) => { t.heights[k] += o.h * f(x, y); }); },
  rough(t, o) { const f = shareOf(o, o.edge ?? 6), n = noise(o.seed ?? 11), s = o.scale || 20; each(t, (k, x, y) => { t.heights[k] += o.h * n(x / s, y / s) * f(x, y); }); },
  smooth(t, o) {
    const f = shareOf(o, o.edge ?? 6), W = t.nx + 1;
    for (let n = 0; n < (o.times ?? 4); n++) {
      const was = t.heights.slice(), at = (i, j) => was[clamp(j, 0, t.ny) * W + clamp(i, 0, t.nx)];
      for (let j = 0, k = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++, k++) {
        const w = f(T.px(t, i), T.py(t, j));
        if (w) t.heights[k] += ((at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1) + (at(i - 1, j - 1) + at(i + 1, j - 1) + at(i - 1, j + 1) + at(i + 1, j + 1)) * 0.5) / 6 - was[k]) * w;
      }
    }
  },
  // a way to walk or drive on: level from side to side, its height goes evenly with the land under it (or from h[0] to h[1])
  path(t, o) {
    const line = profile(t, o), edge = o.edge ?? Math.max(1.5, o.w * 0.6);
    alongLine(t, line, o.w / 2 + edge, (k, d, z) => { t.heights[k] += (z - t.heights[k]) * (d <= o.w / 2 ? 1 : 1 - soft((d - o.w / 2) / edge)); });
    return line;
  },
  // the land over the water with its shore, in the shape of the terrain (or inside area): h over the water, beach m until the water, deep m under it at the border
  island(t, o) {
    const [w, l] = T.sizeOf(t), beach = o.beach, bend = noise(o.seed ?? 5), rough = o.rough ?? 0.4, a = w / 2 - beach - 2, b = l / 2 - beach - 2;
    each(t, (k, x, y) => {
      let d;                                                   // m from the shore, to the land
      if (o.area) { d = Math.min(...o.area.map((p, i) => segDist(x, y, p, o.area[(i + 1) % o.area.length])[0])); if (!insideOf(x, y, o.area)) d = -d; } else {
        const q = Math.hypot(x / a, y / b), dir = Math.hypot(x, y) || 1;
        d = (1 - q) * Math.min(a, b) - Math.min(a, b) * 0.22 * rough * (1 + bend(x / dir * 1.8, y / dir * 1.8));
      }
      d += rough * 0.25 * beach * bend(x / (beach * 1.7), y / (beach * 1.7));
      t.heights[k] = o.water + (d >= 0 ? o.h * soft(d / beach) : -o.deep * soft(-d / beach));
    });
  },
  // rows of heights, the first one the north border, each one from west to east
  heights(t, o) {
    const rows = o.rows, H = rows.length, W = rows[0].length;
    for (let j = 0, k = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++, k++) {
      const u = i / t.nx * (W - 1), v = (1 - j / t.ny) * (H - 1), x = Math.min(W - 2, Math.floor(u)), y = Math.min(H - 2, Math.floor(v)), a = soft(u - x), b = soft(v - y);
      t.heights[k] = (rows[y][x] * (1 - a) + rows[y][x + 1] * a) * (1 - b) + (rows[y + 1][x] * (1 - a) + rows[y + 1][x + 1] * a) * b;
    }
  },
};

// The line of a path with the height of each of its points: the one of the land there, evened out along the way
export function profile(t, o) {
  const pts = [], step = Math.max(0.5, t.cell / 2);
  for (let i = 1; i < o.line.length; i++) { const [a, b] = [o.line[i - 1], o.line[i]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let s = i === 1 ? 0 : 1; s <= n; s++) pts.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]); }
  if (o.h) return pts.map(([x, y], i) => [x, y, o.h[0] + (o.h[1] - o.h[0]) * i / (pts.length - 1)]);
  const [w, l] = T.sizeOf(t);
  let z = pts.map(([x, y]) => T.heightAt(t, clamp(x, -w / 2, w / 2), clamp(y, -l / 2, l / 2)) ?? 0);
  const reach = Math.max(2, Math.round(Math.max(o.w, 3) / step));
  for (let n = 0; n < 3; n++) { const was = z; z = was.map((v, i) => { const m = Math.min(reach, i, was.length - 1 - i); let s = 0; for (let q = -m; q <= m; q++) s += was[i + q]; return s / (2 * m + 1); }); }      // (the two ends stay where they are)
  return pts.map(([x, y], i) => [x, y, z[i]]);
}
// The steepest part of a path, in degrees, over 2 m of it
export function steepest(line) {
  let most = 0;
  for (let i = 0; i < line.length; i++) { let j = i, d = 0; while (j + 1 < line.length && d < 2) { d += Math.hypot(line[j + 1][0] - line[j][0], line[j + 1][1] - line[j][1]); j++; } if (d >= 1) most = Math.max(most, Math.atan(Math.abs(line[j][2] - line[i][2]) / d) * R2D); }
  return most;
}

// Paints a texture: in a place, along a line, over or under a height, where it is steep. share: 0 to 1; soft: m it takes to end
export function paint(t, layer, o) {
  const share = o.share ?? 1, m = Math.max(0.01, o.soft ?? 1.5);
  if (o.line) { alongLine(t, o.line, o.w / 2 + m, (k, d) => paintAt(t, layer, k, share * (d <= o.w / 2 ? 1 : 1 - soft((d - o.w / 2) / m)))); return; }
  const f = shareOf(o, m), steep = o.steeper !== undefined ? slopes(t) : null, ragged = noise(o.seed ?? 3);
  each(t, (k, x, y) => {
    let v = f(x, y);
    if (!v) return;
    // (the line of a height or of a slope is a bit ragged, as in nature)
    const h = t.heights[k] + ragged(x / 9, y / 9) * m * 0.5;
    if (o.above !== undefined) v *= soft((h - o.above) / m + 0.5);
    if (o.below !== undefined) v *= soft((o.below - h) / m + 0.5);
    if (steep) v *= soft((steep[k] - o.steeper) / 8 + 0.5);
    paintAt(t, layer, k, v * share);
  });
}
// The share of each texture in the whole terrain, in %
export function sharesOf(t) {
  const n = T.pointCount(t), s = [0, 0, 0, 0];
  for (let i = 0; i < n * 4; i++) s[i & 3] += t.paint[i];
  return s.map(v => v / n / 2.55);
}
