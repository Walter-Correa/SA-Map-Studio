// SPDX-License-Identifier: MPL-2.0
// Drawing a square of the radar in the style of the game (Singleplayer): the shapes seen from above go into masks of 1 m a cell over the
// square (and a margin around it, so a shape cut by the edge is judged whole); the small and thin pieces are taken out, the ones that touch
// become one shape, and the holes of a building (a room without a roof) are filled. Each mask is then laid over the picture of the square in
// a color read from that same picture. No DOM and no app here: ui/radarState.js gathers what goes in.
import { tileBox, SPAN } from '../formats/radarTiles.js';

export const MARGIN = 48;                       // m around the square (more than the smallest piece the panel lets choose)
export const MASK = SPAN + MARGIN * 2;          // cells of a side of a mask (1 m each)

// An empty mask of the square n: cell (i, j) is the meter x0 + i + 0.5, y1 - j - 0.5 (j grows to the south, as the picture)
export function makeMask(n) {
  const b = tileBox(n);
  return { n, left: b.x0 - MARGIN, top: b.y1 + MARGIN, size: MASK, data: new Uint8Array(MASK * MASK) };
}
export const maskEmpty = (m) => !m.data.some(v => v);

// ---------------------------------------------------------------------------------------------- shapes into a mask
// A polygon of the world ([[x, y], ...]), filled by the centers of the cells (even-odd rule)
export function fillPoly(m, pts) {
  if (pts.length < 3) return;
  const S = m.size, d = m.data;
  let jy0 = Infinity, jy1 = -Infinity;
  const P = pts.map(([x, y]) => [x - m.left, m.top - y]);
  for (const p of P) { if (p[1] < jy0) jy0 = p[1]; if (p[1] > jy1) jy1 = p[1]; }
  const j0 = Math.max(0, Math.floor(jy0)), j1 = Math.min(S - 1, Math.ceil(jy1));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const cy = j + 0.5;
    xs.length = 0;
    for (let k = 0, l = P.length - 1; k < P.length; l = k++) {
      const a = P[l], b = P[k];
      if ((a[1] <= cy) !== (b[1] <= cy)) xs.push(a[0] + (cy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] - 0.5)), i1 = Math.min(S - 1, Math.floor(xs[k + 1] - 0.5));
      if (i1 >= i0) d.fill(1, j * S + i0, j * S + i1 + 1);
    }
  }
}
export function fillCircle(m, x, y, r) {
  const pts = [];
  const k = Math.max(8, Math.min(32, Math.round(r)));
  for (let i = 0; i < k; i++) pts.push([x + Math.cos(i / k * Math.PI * 2) * r, y + Math.sin(i / k * Math.PI * 2) * r]);
  fillPoly(m, pts);
}
// A strip from a to b, w wide, with round ends (a street)
export function strokeSeg(m, ax, ay, bx, by, w) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), h = w / 2;
  if (len > 0.01) {
    const nx = -dy / len * h, ny = dx / len * h;
    fillPoly(m, [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
  }
  fillCircle(m, ax, ay, h); fillCircle(m, bx, by, h);
}
// The box of the world the mask covers (to skip what is far)
export function maskTouches(m, x0, y0, x1, y1) { return x1 >= m.left && x0 <= m.left + m.size && y1 >= m.top - m.size && y0 <= m.top; }

// ---------------------------------------------------------------------------------------------- cleaning a mask
// Min (erode) or max (dilate) over a square of side 2r + 1, row then column
function spread(src, S, r, max) {
  const tmp = new Uint8Array(S * S), out = new Uint8Array(S * S);
  const run = (get, set, len) => {
    // count of set cells in the window: max -> any, min -> all
    for (let line = 0; line < len; line++) {
      let c = 0;
      for (let k = 0; k <= Math.min(r, S - 1); k++) c += get(line, k);
      for (let i = 0; i < S; i++) {
        const lo = Math.max(0, i - r), hi = Math.min(S - 1, i + r), width = hi - lo + 1;
        set(line, i, max ? (c > 0 ? 1 : 0) : (c === width && width === 2 * r + 1 ? 1 : 0));
        if (i + r + 1 < S) c += get(line, i + r + 1);
        if (i - r >= 0) c -= get(line, i - r);
      }
    }
  };
  run((j, i) => src[j * S + i], (j, i, v) => { tmp[j * S + i] = v; }, S);
  run((i, j) => tmp[j * S + i], (i, j, v) => { out[j * S + i] = v; }, S);
  return out;
}
// Takes out what is thinner than 2r + 1 m (an opening: erode, then dilate back)
export function openMask(m, r) {
  if (r < 1) return;
  const eroded = spread(m.data, m.size, r, false);
  const back = spread(eroded, m.size, r, true);
  for (let i = 0; i < back.length; i++) back[i] &= m.data[i];
  m.data = back;
}

// The connected parts of value v (8 neighbors): Int32Array of the part of each cell (-1 elsewhere) and the size of each part
function parts(d, S, v) {
  const label = new Int32Array(S * S).fill(-1), sizes = [], touch = [];
  const stack = new Int32Array(S * S);
  for (let s = 0; s < S * S; s++) {
    if (d[s] !== v || label[s] >= 0) continue;
    const id = sizes.length;
    let top = 0, size = 0, edge = false;
    stack[top++] = s; label[s] = id;
    while (top) {
      const c = stack[--top], i = c % S, j = (c - i) / S;
      size++;
      if (i === 0 || j === 0 || i === S - 1 || j === S - 1) edge = true;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= S || jj >= S) continue;
        const q = jj * S + ii;
        if (d[q] === v && label[q] < 0) { label[q] = id; stack[top++] = q; }
      }
    }
    sizes.push(size); touch.push(edge);
  }
  return { label, sizes, touch };
}
// Takes out the parts smaller than minArea m² (not the ones that go on beyond the mask: most of them may be in the next square)
export function dropSmall(m, minArea) {
  const { label, sizes, touch } = parts(m.data, m.size, 1);
  for (let s = 0; s < label.length; s++) if (label[s] >= 0 && !touch[label[s]] && sizes[label[s]] < minArea) m.data[s] = 0;
}
// Fills the holes inside the shapes (empty parts away from the edges) up to maxArea m²
export function fillHoles(m, maxArea) {
  const { label, sizes, touch } = parts(m.data, m.size, 0);
  for (let s = 0; s < label.length; s++) if (label[s] >= 0 && !touch[label[s]] && sizes[label[s]] <= maxArea) m.data[s] = 1;
}

// How a size limit cleans a mask of shapes. min: the smallest piece drawn, in meters
export function cleanShapes(m, min, { holes = 1600 } = {}) {
  if (holes) fillHoles(m, holes);
  openMask(m, Math.max(0, Math.floor((min - 1) / 2)));
  dropSmall(m, min * min);
}

// ---------------------------------------------------------------------------------------------- from the masks to the picture
// The part of each pixel of an N x N picture of the square that the mask covers (0 to 1), from a summed-area table
export function coverage(m, N) {
  const S = m.size, sat = new Float64Array((S + 1) * (S + 1));
  for (let j = 0; j < S; j++) {
    let row = 0;
    for (let i = 0; i < S; i++) { row += m.data[j * S + i]; sat[(j + 1) * (S + 1) + i + 1] = sat[j * (S + 1) + i + 1] + row; }
  }
  // the sum over a box of fractional cell coordinates, cell by cell at the borders
  const at = (x, y) => {
    x = Math.max(0, Math.min(S, x)); y = Math.max(0, Math.min(S, y));
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const v = (ii, jj) => sat[Math.min(S, jj) * (S + 1) + Math.min(S, ii)];
    // bilinear in the table: the integral of a piecewise constant map
    return v(i, j) * (1 - fx) * (1 - fy) + v(i + 1, j) * fx * (1 - fy) + v(i, j + 1) * (1 - fx) * fy + v(i + 1, j + 1) * fx * fy;
  };
  const out = new Float32Array(N * N), px = SPAN / N;
  for (let y = 0; y < N; y++) {
    const ya = MARGIN + y * px, yb = ya + px;
    for (let x = 0; x < N; x++) {
      const xa = MARGIN + x * px, xb = xa + px;
      out[y * N + x] = Math.max(0, Math.min(1, (at(xb, yb) - at(xa, yb) - at(xb, ya) + at(xa, ya)) / (px * px)));
    }
  }
  return out;
}

// How strong a pixel is drawn for the part covered: the edges stay soft as in the game's own pictures, a sliver does not show
export const strength = (c) => Math.max(0, Math.min(1, (c - 0.18) / 0.6));

// ---------------------------------------------------------------------------------------------- colors
// The color that most of the samples have ([r, g, b, ...]), as the average of the ones that are near it; null without samples.
// avoid: colors that only win when nothing else is there
export function commonColor(samples, avoid = []) {
  const n = samples.length / 3;
  if (!n) return null;
  const bins = new Map();
  for (let i = 0; i < samples.length; i += 3) {
    const k = (samples[i] >> 4) << 8 | (samples[i + 1] >> 4) << 4 | (samples[i + 2] >> 4);
    bins.set(k, (bins.get(k) || 0) + 1);
  }
  const near = (k, c) => Math.abs(((k >> 8) << 4) + 8 - c[0]) + Math.abs((((k >> 4) & 15) << 4) + 8 - c[1]) + Math.abs(((k & 15) << 4) + 8 - c[2]) < 60;
  let best = -1, count = -1;
  for (const [k, c] of bins) {
    const weight = avoid.some(a => a && near(k, a)) ? c * 0.02 : c;
    if (weight > count) { count = weight; best = k; }
  }
  const acc = [0, 0, 0];
  let m = 0;
  for (let i = 0; i < samples.length; i += 3) {
    const k = (samples[i] >> 4) << 8 | (samples[i + 1] >> 4) << 4 | (samples[i + 2] >> 4);
    if (k !== best) continue;
    acc[0] += samples[i]; acc[1] += samples[i + 1]; acc[2] += samples[i + 2]; m++;
  }
  return acc.map(v => Math.round(v / m));
}

// The pixel of the picture at a point of the world (or null outside the square)
export function pixelAt(pic, n, x, y) {
  const b = tileBox(n), N = pic.width;
  const i = Math.floor((x - b.x0) / SPAN * N), j = Math.floor((b.y1 - y) / SPAN * N);
  if (i < 0 || j < 0 || i >= N || j >= N) return null;
  const o = (j * N + i) * 4;
  return [pic.rgba[o], pic.rgba[o + 1], pic.rgba[o + 2]];
}

// The parts of a picture's mask (strength > 0.4) and, for each, the colors around it that are not in any mask: the ground that was
// under a building taken away. Returns an RGB per pixel (Uint8Array N*N*3) for the pixels of the mask
export function groundUnder(pic, cov, busy, avoid) {
  const N = pic.width, on = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) on[i] = cov[i] > 0.05 ? 1 : 0;
  const { label, sizes } = parts(on, N, 1);
  const color = new Uint8Array(N * N * 3), ring = Math.min(4, Math.max(2, Math.round(N / 64)));
  const lists = sizes.map(() => []);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const s = j * N + i;
    if (on[s] || busy[s] > 0.05) continue;
    // a pixel of the ground near a part: within `ring` pixels of it
    const seen = new Set();
    for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
      const l = label[jj * N + ii];
      if (l >= 0 && !seen.has(l)) { seen.add(l); lists[l].push(pic.rgba[s * 4], pic.rgba[s * 4 + 1], pic.rgba[s * 4 + 2]); }
    }
  }
  const colors = lists.map(l => commonColor(l, avoid));
  for (let s = 0; s < N * N; s++) {
    const l = label[s];
    if (l < 0) continue;
    const c = colors[l] || avoid.find(Boolean) || [128, 128, 128];
    color[s * 3] = c[0]; color[s * 3 + 1] = c[1]; color[s * 3 + 2] = c[2];
  }
  return color;
}

// The border of a building taken away: the game's pictures draw a building a pixel or two bigger than its model, with soft edges, so the
// erased shape left a light line around it. A pixel next to the erased part, more like the building there than like the ground that
// covers it, goes too, when the ground comes back within 2 pixels beyond it (a building beside it, wider than that, stays whole).
// Only where the erased part had the color of the buildings (`building`), so the streets beside it stay. cov and color change in place.
export function eraseRim(pic, cov, busy, color, building) {
  const N = pic.width, src = new Int32Array(N * N).fill(-1);
  const rgb = (s) => [pic.rgba[s * 4], pic.rgba[s * 4 + 1], pic.rgba[s * 4 + 2]];
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // how far a color goes from the ground g to the building b (0 = the ground, 1 = the building)
  const toward = (c, g, b, len2) => ((c[0] - g[0]) * (b[0] - g[0]) + (c[1] - g[1]) * (b[1] - g[1]) + (c[2] - g[2]) * (b[2] - g[2])) / len2;
  for (let s = 0; s < N * N; s++) if (strength(cov[s]) >= 0.9 && far(rgb(s), building) < 60) src[s] = s;
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let pass = 0; pass < 2; pass++) {
    const add = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const t = y * N + x;
      if (src[t] >= 0 || busy[t] > 0.05 || strength(cov[t]) >= 0.9) continue;
      for (const [dx, dy] of steps) {
        const sx = x - dx, sy = y - dy;
        if (sx < 0 || sy < 0 || sx >= N || sy >= N || src[sy * N + sx] < 0) continue;
        const s = sy * N + sx, b = rgb(src[s]), g = [color[s * 3], color[s * 3 + 1], color[s * 3 + 2]];
        const len2 = (b[0] - g[0]) ** 2 + (b[1] - g[1]) ** 2 + (b[2] - g[2]) ** 2;
        if (len2 < 900 || toward(rgb(t), g, b, len2) < 0.3) continue;
        let ends = false;
        for (let k = 1; k <= 2 && !ends; k++) {
          const ux = x + dx * k, uy = y + dy * k;
          ends = ux < 0 || uy < 0 || ux >= N || uy >= N || toward(rgb(uy * N + ux), g, b, len2) < 0.3;
        }
        if (ends) { add.push([t, s]); break; }
      }
    }
    if (!add.length) break;
    for (const [t, s] of add) {
      src[t] = src[s];
      cov[t] = 1;
      for (let k = 0; k < 3; k++) color[t * 3 + k] = color[s * 3 + k];
    }
  }
}

// The picture with the layers over it, in order: [{ cov, color: [r, g, b] or per-pixel Uint8Array (N*N*3) }]
export function compose(pic, layers) {
  const N = pic.width, out = new Uint8Array(pic.rgba);
  for (const { cov, color } of layers) {
    const each = color instanceof Uint8Array;
    for (let s = 0; s < N * N; s++) {
      const a = strength(cov[s]);
      if (!a) continue;
      for (let k = 0; k < 3; k++) {
        const c = each ? color[s * 3 + k] : color[k];
        out[s * 4 + k] = Math.round(out[s * 4 + k] * (1 - a) + c * a);
      }
      out[s * 4 + 3] = 255;
    }
  }
  return { width: N, height: N, rgba: out };
}

// The coverage of a mask at a picture of size N, or null when the mask is empty
export const layerOf = (m, N) => (m && !maskEmpty(m) ? coverage(m, N) : null);

export function samePicture(a, b) {
  if (!a || !b || a.width !== b.width || a.rgba.length !== b.rgba.length) return false;
  for (let i = 0; i < a.rgba.length; i++) if (a.rgba[i] !== b.rgba[i]) return false;
  return true;
}
