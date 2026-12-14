// SPDX-License-Identifier: MPL-2.0
// Pictures made of GangZones: a grid of cells (each one empty or one colour of a small palette) becomes as few
// rectangles as possible, cells of the same colour joined. The grid comes from a picture, a text or the shapes of
// objects seen from above (ui/radarDrawing.js); this file only does the arithmetic, without the page.

export const MAX_GANG_ZONES = 1024;   // GangZoneCreate in SA-MP and open.mp (MAX_GANG_ZONES of the includes)

// A grid: { cols, rows, cells: Int16Array (palette index, -1 = empty), palette: [[r, g, b]] }

// Greedy cover: from the first free cell (top left), as far right as the colour goes, then down while the whole
// row matches. Every cell ends in exactly one rectangle, so translucent zones never overlap.
function greedy(cells, cols, rows) {
  const used = new Uint8Array(cols * rows), out = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x, c = cells[i];
      if (c < 0 || used[i]) continue;
      let w = 1;
      while (x + w < cols && !used[i + w] && cells[i + w] === c) w++;
      let h = 1;
      grow: while (y + h < rows) {
        const row = (y + h) * cols + x;
        for (let k = 0; k < w; k++) if (used[row + k] || cells[row + k] !== c) break grow;
        h++;
      }
      for (let yy = 0; yy < h; yy++) used.fill(1, (y + yy) * cols + x, (y + yy) * cols + x + w);
      out.push({ x, y, w, h, c });
    }
  }
  return out;
}

// The rectangles of a grid: the cover is tried along the rows and along the columns, and the one with fewer wins
export function gridRects(grid) {
  const { cols, rows, cells } = grid;
  const a = greedy(cells, cols, rows);
  const tr = new Int16Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) tr[x * rows + y] = cells[y * cols + x];
  const b = greedy(tr, rows, cols).map(r => ({ x: r.y, y: r.x, w: r.h, h: r.w, c: r.c }));
  return b.length < a.length ? b : a;
}

// Number of filled cells
function filledCells(grid) {
  let n = 0;
  for (const c of grid.cells) if (c >= 0) n++;
  return n;
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

// A palette of k colours for the pixels (RGBA bytes; pixels with alpha below 128 do not count): k-means started
// from the most common colour and then always the farthest one, so the same picture always gives the same palette
export function makePalette(data, k) {
  const px = [];
  const step = Math.max(1, Math.floor(data.length / 4 / 20000));
  for (let i = 0; i < data.length; i += 4 * step) if (data[i + 3] >= 128) px.push([data[i], data[i + 1], data[i + 2]]);
  if (!px.length) return [];
  // the most common colour (in steps of 16)
  const count = new Map();
  let best = null, bestN = 0;
  for (const p of px) {
    const key = (p[0] >> 4) << 8 | (p[1] >> 4) << 4 | (p[2] >> 4);
    const n = (count.get(key) || 0) + 1;
    count.set(key, n);
    if (n > bestN) { bestN = n; best = p; }
  }
  const centers = [best.slice()];
  const near = px.map(p => dist2(p, centers[0]));
  while (centers.length < k) {
    let far = -1, farD = 0;
    for (let i = 0; i < px.length; i++) if (near[i] > farD) { farD = near[i]; far = i; }
    if (far < 0 || farD < 64) break;   // fewer different colours than asked
    centers.push(px[far].slice());
    for (let i = 0; i < px.length; i++) near[i] = Math.min(near[i], dist2(px[i], px[far]));
  }
  for (let it = 0; it < 8; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) { const d = dist2(p, centers[c]); if (d < bd) { bd = d; bi = c; } }
      const s = sum[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    for (let c = 0; c < centers.length; c++) if (sum[c][3]) centers[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
  }
  return centers.map(c => c.map(v => Math.round(v)));
}

export function nearestColor(palette, r, g, b) {
  let bi = 0, bd = Infinity;
  for (let c = 0; c < palette.length; c++) { const d = dist2([r, g, b], palette[c]); if (d < bd) { bd = d; bi = c; } }
  return bi;
}

// Grid of a picture already reduced to cols x rows pixels (RGBA bytes). dropColor: palette index left empty (the
// background), or -1.
export function gridFromPixels(data, cols, rows, palette, dropColor = -1) {
  const cells = new Int16Array(cols * rows).fill(-1);
  for (let i = 0; i < cols * rows; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const c = nearestColor(palette, data[o], data[o + 1], data[o + 2]);
    if (c !== dropColor) cells[i] = c;
  }
  return { cols, rows, cells, palette };
}

// The colour of the corners of the picture: taken as its background
export function cornerColor(grid) {
  const { cols, rows, cells } = grid;
  const n = new Map();
  for (const i of [0, cols - 1, (rows - 1) * cols, rows * cols - 1]) if (cells[i] >= 0) n.set(cells[i], (n.get(cells[i]) || 0) + 1);
  let best = -1, bestN = 0;
  for (const [c, k] of n) if (k > bestN) { bestN = k; best = c; }
  return best;
}

// Largest detail (from `min` to `max`) whose drawing fits in `budget` zones. build(detail) -> { rects }.
// The count grows with the detail almost always, so a binary search finds it; the best one seen is kept.
export function fitDetail(build, min, max, budget) {
  let lo = min, hi = max, best = null;
  const top = build(max);
  if (top.rects.length <= budget) return { detail: max, ...top };
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = build(mid);
    if (r.rects.length <= budget) { best = { detail: mid, ...r }; lo = mid + 1; } else hi = mid - 1;
  }
  return best || { detail: min, ...build(min) };
}

// Cells of triangles seen from above. tris: flat array x0, y0, x1, y1, x2, y2, ... in world units; the grid covers
// box { minx, miny, maxx, maxy } with square cells of `cell` units. A cell is filled when its centre is inside a
// triangle (or, for triangles thinner than a cell, when the triangle touches the cell's centre line).
export function rasterTriangles(tris, box, cell) {
  const cols = Math.max(1, Math.ceil((box.maxx - box.minx) / cell)), rows = Math.max(1, Math.ceil((box.maxy - box.miny) / cell));
  const cells = new Int16Array(cols * rows).fill(-1);
  const cx = (i) => box.minx + (i + 0.5) * cell, cy = (j) => box.maxy - (j + 0.5) * cell; // row 0 is the north
  for (let t = 0; t < tris.length; t += 6) {
    const ax = tris[t], ay = tris[t + 1], bx = tris[t + 2], by = tris[t + 3], qx = tris[t + 4], qy = tris[t + 5];
    const area = (bx - ax) * (qy - ay) - (qx - ax) * (by - ay);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - box.minx) / cell)), i1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx, qx) - box.minx) / cell));
    const j0 = Math.max(0, Math.floor((box.maxy - Math.max(ay, by, qy)) / cell)), j1 = Math.min(rows - 1, Math.floor((box.maxy - Math.min(ay, by, qy)) / cell));
    // a triangle within one cell marks that cell, so small pieces do not vanish
    if (i0 === i1 && j0 === j1) { cells[j0 * cols + i0] = 0; continue; }
    let hit = false;
    if (Math.abs(area) > 1e-9) {
      for (let j = j0; j <= j1; j++) {
        const py = cy(j);
        for (let i = i0; i <= i1; i++) {
          const px = cx(i);
          const w0 = (bx - px) * (qy - py) - (qx - px) * (by - py);
          const w1 = (qx - px) * (ay - py) - (ax - px) * (qy - py);
          const w2 = (ax - px) * (by - py) - (bx - px) * (ay - py);
          if ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0)) { cells[j * cols + i] = 0; hit = true; }
        }
      }
    }
    // seen edge-on (a wall, a fence) or thinner than a cell: its edges are drawn as lines
    if (!hit) for (const [x0, y0, x1, y1] of [[ax, ay, bx, by], [bx, by, qx, qy], [qx, qy, ax, ay]]) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (cell / 2)) + 1;
      for (let s = 0; s <= n; s++) {
        const i = Math.floor((x0 + (x1 - x0) * s / n - box.minx) / cell), j = Math.floor((box.maxy - (y0 + (y1 - y0) * s / n)) / cell);
        if (i >= 0 && i < cols && j >= 0 && j < rows) cells[j * cols + i] = 0;
      }
    }
  }
  return { cols, rows, cells, palette: [[255, 255, 255]] };
}

// World rectangles of the cells: { minx, miny, maxx, maxy, c } for a grid placed with its top left corner at
// (left, top) and cells of `cell` units. Shared edges get the same rounded value, so neighbours touch exactly.
export function rectsToWorld(rects, left, top, cell) {
  const r2 = (v) => Math.round(v * 100) / 100;
  return rects.map(r => ({
    minx: r2(left + r.x * cell), maxx: r2(left + (r.x + r.w) * cell),
    maxy: r2(top - r.y * cell), miny: r2(top - (r.y + r.h) * cell), c: r.c,
  }));
}
