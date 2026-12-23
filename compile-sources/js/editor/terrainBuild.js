// SPDX-License-Identifier: MPL-2.0
// The own models of a sculpted terrain (editor/terrain.js): its grid cut in pieces the game takes, each one a DFF with its collision and, in
// Singleplayer, a model with fewer faces to be seen from far (its LOD). Pure: runs in a worker (formats/terrain.worker.js).
//   - A piece has at most CHUNK_CELLS squares on a side and CHUNK_SIDE m: its vertices fit the 65535 of a model with the four textures, its
//     points the 256 m from its origin that a collision keeps (in 1/128 m) and, in the Singleplayer, the game draws all of it from as far
//     as a building with a collision is drawn (299 m from its origin). Measured in the game: the Singleplayer takes a piece of 125 x 125
//     squares (31,250 faces of collision), and with 110 the cut faces of the textures (mixFaces) still fit; the SA-MP 0.3.DL
//     client does not load a model whose collision (inside the DFF) is bigger than 256 KiB ("Failed to load model"), and with 107 x 107
//     squares it has 258,780 bytes, so the pieces of the Multiplayer have up to 107. The faces of the image do not count there: it loaded
//     one with 68,694.
//   - The origin of each piece is on 1/16 m: the points the pieces share come out at the same place in all of them (also in the collision,
//     in 1/128 m), so there is no seam between them.
//   - The textures mix as on the ground of the game: a face is drawn once for each texture it has, see-through by the alpha of the vertices.
//     The game draws nothing where the alpha is under 140 of 255 (measured in the Singleplayer, outside of the interiors), and with the
//     flag LIGHT of the geometry it does not look at the alpha of the vertices at all (each texture came out whole, with a hard edge). So
//     the texture with the smallest share goes below, whole, and the one with the biggest share on top: a face where two textures take
//     turns as the biggest is cut there (mixFaces).
//   - The light of the sky and the sun (formats/shade.js) is worked out on the whole grid at once, so the pieces meet with no seam.
//   - The collision of each face is of the ground of the texture that covers most of it, and its faces go in groups of 8 by 8 squares.
//   - The grass of the game (Singleplayer, visual effects above low) grows on the faces of the collision of a ground that makes it, as many
//     plants on each face as its area times the density of plants.dat (0.1 a m² for the grass), rounded down, and the game keeps at most 256
//     such faces at once, the first ones it finds within 100 m of the camera (CPlantMgr). A face of a square of 1, 2 or 4 m gets no plant
//     (measured: an island of squares of 4 m had no grass), and of 8 m there are about 1,000 in those 100 m (one of 8 m had grass only in
//     some places). So in the Singleplayer a block of squares of such a ground that is flat (every point of it within FLAT of its two faces)
//     is two faces of PLANT_MIN to PLANT_MAX m: at most about 250 of them in those 100 m.
import { buildDff, buildCol3 } from '../formats/rwbuild.js';
import { lightParts, dffWithLight } from '../formats/dffLight.js';
import { shadeParts } from '../formats/shade.js';

export const CHUNK_CELLS = { sp: 110, mp: 107 }, CHUNK_SIDE = 300;
const LOD_STEP = 4;                                  // the LOD takes one point in 4 on each side
const SKIRT = 3;                                     // m: the LOD goes down this much at its border (no gap beside a piece drawn near)
const GROUP = 8;                                     // squares on a side of a group of faces of the collision
const ORIGIN = 1 / 16;
const PLANTS = new Set([9, 10, 11, 12, 13]);         // the grounds that make the grass of the game (surfinfo.dat): the grass, lush and dry
const PLANT_MIN = 16, PLANT_MAX = 32;                // m: the sides of a block of grass made two faces (128 to 512 m² a face)
const FLAT = 0.075;                                  // m: how far a point of such a block may be from its two faces

export const chunkCells = (cell, mp = false) => Math.max(8, Math.min(CHUNK_CELLS[mp ? 'mp' : 'sp'], Math.floor(CHUNK_SIDE / cell)));
// How the terrain is cut: { K (squares on a side of a piece at most), ci, cj (pieces on x and on y), xs, ys (where each piece starts and the
// last one ends, in squares) }: the pieces of a row have the same size, give or take a square. mp: the pieces of the Multiplayer
export function chunkGrid(t, mp = false) {
  const K = chunkCells(t.cell, mp), ci = Math.ceil(t.nx / K), cj = Math.ceil(t.ny / K);
  const cuts = (n, c) => Array.from({ length: c + 1 }, (_, a) => Math.round(a * n / c));
  return { K, ci, cj, xs: cuts(t.nx, ci), ys: cuts(t.ny, cj) };
}
// From the middle of a piece of w by h m to its farthest corner (m)
export const farOf = (w, h) => Math.hypot(w, h) / 2;

// The normals of the grid, from its heights (the same on both sides of a seam between pieces)
function gridNormals(t, H) {
  const W = t.nx + 1, n = new Float32Array(W * (t.ny + 1) * 3), c2 = 2 * t.cell;
  for (let j = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++) {
    const hx = H[j * W + Math.min(t.nx, i + 1)] - H[j * W + Math.max(0, i - 1)], hy = H[Math.min(t.ny, j + 1) * W + i] - H[Math.max(0, j - 1) * W + i];
    const dx = (i > 0 && i < t.nx ? c2 : t.cell), dy = (j > 0 && j < t.ny ? c2 : t.cell);
    const x = -hx / dx, y = -hy / dy, l = Math.hypot(x, y, 1), k = (j * W + i) * 3;
    n[k] = x / l; n[k + 1] = y / l; n[k + 2] = 1 / l;
  }
  return n;
}

// The light of each point of the grid: { day, night } (RGBA, 4 bytes a point)
export function gridLight(t, H, options, progress) {
  const W = t.nx + 1, n = W * (t.ny + 1), positions = new Float32Array(n * 3);
  for (let j = 0, k = 0; j <= t.ny; j++) for (let i = 0; i <= t.nx; i++, k++) { positions[k * 3] = (i - t.nx / 2) * t.cell; positions[k * 3 + 1] = (j - t.ny / 2) * t.cell; positions[k * 3 + 2] = H[k]; }
  const tris = new Uint32Array(t.nx * t.ny * 6);
  for (let j = 0, w = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    tris[w++] = a; tris[w++] = b; tris[w++] = d; tris[w++] = a; tris[w++] = d; tris[w++] = c;
  }
  return shadeParts([{ positions, normals: gridNormals(t, H), tris }], [], options, progress)[0];
}

// The faces of a piece, once for each texture they have: { pos, uv, day, night (RGBA), tris: [a, b, c, material], layers (the texture of each
// material: they go in the order the game draws them) }. how: 'cut', each face has its textures from the smallest share to the biggest, cut
// where two of them take turns (the alpha of what goes on top never gets to what the game does not draw). A piece painted point by point
// passes the vertices of a model that way: 'whole' does not cut the faces, and 'list' has the textures always in the order of the list, with
// the vertices of a point shared by all its faces
export const SHOWN = 141 / 255;
const NEAR = 0.04;                // the least alpha of what goes on top; shares closer than this are the same
function mixFaces(t, H, light, { i0, i1, j0, j1 }, { count, tile, cx, cy, zc }, how) {
  const W = t.nx + 1, P = t.paint, sorted = how !== 'list', pos = [], uv = [], day = [], night = [], faces = [], points = new Map(), kinds = new Set();
  const point = (k) => {
    let p = points.get(k);
    if (p) return p;
    const i = k % W, j = (k - i) / W, w = [];
    let all = 0;
    for (let l = 0; l < count; l++) { w.push(P[k * 4 + l]); all += w[l]; }
    if (all) for (let l = 0; l < count; l++) w[l] /= all; else w[0] = 1;
    // v: x, y, z, the light of the day and the one of the night; at: its vertices (texture, place in the pile and alpha -> index)
    p = { v: [(i - t.nx / 2) * t.cell, (j - t.ny / 2) * t.cell, H[k], ...[0, 1, 2].map(c => light.day[k * 4 + c]), ...[0, 1, 2].map(c => light.night[k * 4 + c])], w, at: new Map() };
    points.set(k, p);
    return p;
  };
  const between = (p, q, f) => ({ v: p.v.map((a, n) => a + (q.v[n] - a) * f), w: p.w.map((a, n) => a + (q.w[n] - a) * f), at: new Map() });
  const halves = (poly, l, m) => {
    const d = poly.map(p => p.w[l] - p.w[m]);
    if (!d.some(v => v > NEAR) || !d.some(v => v < -NEAR)) return [poly];
    const A = [], B = [];
    poly.forEach((p, n) => {
      const o = (n + 1) % poly.length;
      if (d[n] >= -NEAR) A.push(p);
      if (d[n] <= NEAR) B.push(p);
      if (Math.min(d[n], d[o]) < -NEAR && Math.max(d[n], d[o]) > NEAR) { const x = between(p, poly[o], d[n] / (d[n] - d[o])); A.push(x); B.push(x); }
    });
    return [A, B].filter(x => x.length > 2);
  };
  const vert = (p, kind, alpha) => {
    const key = kind * 256 + alpha;
    let n = p.at.get(key);
    if (n === undefined) {
      n = pos.length / 3; p.at.set(key, n);
      const [x, y, z, ...c] = p.v;
      pos.push(x - cx, y - cy, z - zc); uv.push(x / tile, -y / tile);
      day.push(c[0], c[1], c[2], alpha); night.push(c[3], c[4], c[5], alpha);
    }
    return n;
  };
  const draw = (poly) => {
    const sum = (l) => poly.reduce((n, p) => n + p.w[l], 0), pile = [];
    for (let l = 0; l < count; l++) if (sum(l) > 0.004) pile.push(l);
    if (sorted) pile.sort((x, y) => sum(x) - sum(y) || x - y);
    pile.forEach((l, n) => {
      const kind = (sorted ? n : l) * 4 + l;         // the ones of the same place in the pile are drawn together, before the next place
      const vs = poly.map((p) => {
        let under = 0;
        for (let m = 0; m <= n; m++) under += p.w[pile[m]];
        const a = !n || under <= 0 ? 1 : p.w[l] / under;
        return vert(p, kind, Math.round(255 * (sorted ? Math.max(a, SHOWN) : a)));
      });
      kinds.add(kind);
      for (let c = 2; c < vs.length; c++) {
        const [x, y, z] = [poly[0].v, poly[c - 1].v, poly[c].v];
        if (Math.abs((y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0])) > 1e-6) faces.push([vs[0], vs[c - 1], vs[c], kind]);
      }
    });
  };
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const a = j * W + i;
    for (const f of [[a, a + 1, a + W + 1], [a, a + W + 1, a + W]]) {
      let parts = [f.map(point)];
      if (how === 'cut') for (let l = 0; l < count; l++) for (let m = l + 1; m < count; m++) parts = parts.flatMap(p => halves(p, l, m));
      parts.forEach(draw);
    }
  }
  const order = [...kinds].sort((x, y) => x - y), at = new Map(order.map((k, m) => [k, m]));
  for (const f of faces) f[3] = at.get(f[3]);
  return { pos, uv, day, night, tris: faces, layers: order.map(k => k % 4) };
}

// The texture that covers most of the face a, b, c (points of the grid)
function mainLayer(paint, a, b, c, count) {
  let best = 0, bw = -1;
  for (let l = 0; l < count; l++) { const w = paint[a * 4 + l] + paint[b * 4 + l] + paint[c * 4 + l]; if (w > bw) { bw = w; best = l; } }
  return best;
}

// The texture that covers most of a face of the far version, by every point of the grid in it and not only its corners: the block goes from
// i0 to i1 and from j0 to j1; its face under the diagonal, or the one over it (upper)
function coverLayer(paint, W, i0, i1, j0, j1, upper, count) {
  const sum = new Array(count).fill(0), w = i1 - i0, h = j1 - j0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = (i - i0) * h - (j - j0) * w;
    if (upper ? d > 0 : d < 0) continue;
    for (let l = 0; l < count; l++) sum[l] += paint[(j * W + i) * 4 + l];
  }
  return sum.indexOf(Math.max(...sum));
}

// The ground of the s by s squares from point a of the grid when all of them are of one ground that makes the grass of the game and they
// are flat: every point within FLAT of the faces a, b, d and a, d, c of the block (as those of a square); -1 when not
function grassBlock(t, H, P, surfaces, count, a, s) {
  const W = t.nx + 1, b = a + s, c = a + s * W, d = c + s;
  let g = -1;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const p = a + j * W + i;
    for (const [x, y, z] of [[p, p + 1, p + W + 1], [p, p + W + 1, p + W]]) {
      const f = surfaces[mainLayer(P, x, y, z, count)] | 0;
      if (!PLANTS.has(f) || (g >= 0 && f !== g)) return -1;
      g = f;
    }
  }
  const ha = H[a], hb = H[b], hc = H[c], hd = H[d];
  for (let j = 0; j <= s; j++) for (let i = 0; i <= s; i++) {
    const z = j <= i ? ha + (hb - ha) * i / s + (hd - hb) * j / s : ha + (hd - hc) * i / s + (hc - ha) * j / s;
    if (Math.abs(H[a + j * W + i] - z) > FLAT) return -1;
  }
  return g;
}

// One piece: the points (i0..i1, j0..j1) of the grid. H: the heights (with the edge fitted); light: gridLight. Returns { cx, cy, zc (its
// origin in the terrain's space), dff, col, verts, faces, used (the textures it has) } and, with lod, { lod: { dff, col } }. grass: the
// blocks of grass of the collision in bigger faces (Singleplayer)
export function buildChunk(t, H, light, { i0, i1, j0, j1 }, { names, surfaces, tile = 8, lod = false, grass = false, name = 'terrain' }) {
  const W = t.nx + 1, count = names.length, P = t.paint;
  const cx = ((i0 + i1) / 2 - t.nx / 2) * t.cell, cy = ((j0 + j1) / 2 - t.ny / 2) * t.cell;
  let zl = Infinity, zh = -Infinity;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = H[j * W + i]; if (h < zl) zl = h; if (h > zh) zh = h; }
  const zc = Math.round((zl + zh) / 2 / ORIGIN) * ORIGIN;
  if (zh - zc > 250 || zc - zl > 250) throw new Error('tall');
  const at = { count, tile, cx, cy, zc };
  let mix;
  for (const how of ['cut', 'whole', 'list']) {
    mix = mixFaces(t, H, light, { i0, i1, j0, j1 }, at, how);
    if (mix.pos.length / 3 <= 65535) break;
  }
  const { pos, uv, day, night, tris, layers } = mix;
  if (pos.length / 3 > 65535) throw new Error('verts');
  // the collision: in the Singleplayer, the flat blocks of grass first (the biggest first), two faces and a group each; then the other
  // squares, in groups of GROUP by GROUP
  const cverts = [], cfaces = [], groups = [], cv = new Map(), ni = i1 - i0, nj = j1 - j0, taken = new Uint8Array(ni * nj);
  const cvert = (k) => { let v = cv.get(k); if (v === undefined) { const i = k % W, j = (k - i) / W; v = cverts.length; cverts.push([(i - t.nx / 2) * t.cell - cx, (j - t.ny / 2) * t.cell - cy, H[k] - zc]); cv.set(k, v); } return v; };
  if (grass) for (let s = Math.floor(PLANT_MAX / t.cell); s >= 1 && s * t.cell >= PLANT_MIN; s >>= 1) {
    for (let bj = 0; bj + s <= nj; bj += s) for (let bi = 0; bi + s <= ni; bi += s) {
      const a = (j0 + bj) * W + i0 + bi, g = taken[bj * ni + bi] ? -1 : grassBlock(t, H, P, surfaces, count, a, s);
      if (g < 0) continue;
      for (let j = 0; j < s; j++) taken.fill(1, (bj + j) * ni + bi, (bj + j) * ni + bi + s);
      const b = a + s, c = a + s * W, d = c + s;
      groups.push({ from: cfaces.length, to: cfaces.length + 1 });
      cfaces.push([cvert(a), cvert(b), cvert(d), g], [cvert(a), cvert(d), cvert(c), g]);
    }
  }
  for (let gj = j0; gj < j1; gj += GROUP) for (let gi = i0; gi < i1; gi += GROUP) {
    const from = cfaces.length;
    for (let j = gj; j < Math.min(j1, gj + GROUP); j++) for (let i = gi; i < Math.min(i1, gi + GROUP); i++) {
      if (taken[(j - j0) * ni + i - i0]) continue;
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      for (const [x, y, z] of [[a, b, d], [a, d, c]]) cfaces.push([cvert(x), cvert(y), cvert(z), surfaces[mainLayer(P, x, y, z, count)] | 0]);
    }
    if (cfaces.length > from) groups.push({ from, to: cfaces.length - 1 });
  }
  const col = buildCol3(name, { mesh: { verts: cverts, faces: cfaces }, groups });
  const raw = buildDff(name, { positions: new Float32Array(pos), uvs: new Float32Array(uv), tris }, layers.map(l => ({ texture: names[l] })), col);
  const dff = withColors(raw, day, night);
  const out = { cx, cy, zc, dff, col, verts: pos.length / 3, faces: cfaces.length, used: [...new Set(layers)].sort((a, b) => a - b) };
  if (lod) out.lod = buildLod(t, H, light, { i0, i1, j0, j1 }, { names, tile, cx, cy, zc, name: name + 'l' });
  return out;
}

// The DFF with the light and the alpha of its vertices
function withColors(bytes, day, night) {
  const read = lightParts(bytes);
  if (!read || read.geos.length !== 1) throw new Error('dff');
  return dffWithLight(bytes, read, [{ day: new Uint8Array(day), night: new Uint8Array(night), seeThrough: true }]);
}

// The far version of a piece: one point in LOD_STEP, each face of the texture that covers most of it, no collision (the game needs a
// collision for every model: an empty one)
function buildLod(t, H, light, { i0, i1, j0, j1 }, { names, tile, cx, cy, zc, name }) {
  const W = t.nx + 1, P = t.paint, count = names.length;
  const steps = (a, b) => { const out = []; for (let v = a; v < b; v += LOD_STEP) out.push(v); out.push(b); return out; };
  const is = steps(i0, i1), js = steps(j0, j1);
  const pos = [], uv = [], day = [], night = [], tris = [];
  for (const j of js) for (const i of is) {
    const k = j * W + i, x = (i - t.nx / 2) * t.cell, y = (j - t.ny / 2) * t.cell;
    pos.push(x - cx, y - cy, H[k] - zc); uv.push(x / tile, -y / tile);
    day.push(light.day[k * 4], light.day[k * 4 + 1], light.day[k * 4 + 2], 255);
    night.push(light.night[k * 4], light.night[k * 4 + 1], light.night[k * 4 + 2], 255);
  }
  const used = new Set(), n = is.length, side = new Map();       // side: a side of a face (from, to) -> its texture
  for (let b = 0; b + 1 < js.length; b++) for (let a = 0; a + 1 < is.length; a++) {
    const p = b * n + a, q = p + 1, r = p + n, s = r + 1;
    for (const [m, f] of [[p, q, s], [p, s, r]].entries()) {
      const l = coverLayer(P, W, is[a], is[a + 1], js[b], js[b + 1], !!m, count);
      used.add(l); tris.push([...f, l]);
      for (let c = 0; c < 3; c++) side.set(f[c] * n * js.length + f[(c + 1) % 3], l);
    }
  }
  const order = [...used].sort((a, b) => a - b), matOf = new Map(order.map((l, m) => [l, m]));
  for (const tr of tris) tr[3] = matOf.get(tr[3]);
  // the skirt: the border goes down SKIRT m, with the light of the points and the texture of the face over it
  const ring = [];
  for (let a = 0; a < n; a++) ring.push(a);
  for (let b = 1; b < js.length; b++) ring.push(b * n + n - 1);
  for (let a = n - 2; a >= 0; a--) ring.push((js.length - 1) * n + a);
  for (let b = js.length - 2; b > 0; b--) ring.push(b * n);
  const low = ring.map((v) => {
    const k = pos.length / 3;
    pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2] - SKIRT); uv.push(uv[v * 2], uv[v * 2 + 1]);
    day.push(...day.slice(v * 4, v * 4 + 4)); night.push(...night.slice(v * 4, v * 4 + 4));
    return k;
  });
  for (let r = 0; r < ring.length; r++) {
    const a = ring[r], b = ring[(r + 1) % ring.length], a2 = low[r], b2 = low[(r + 1) % ring.length], m = matOf.get(side.get(a * n * js.length + b)) ?? 0;
    tris.push([a, b, b2, m], [a, b2, a2, m]);
  }
  // (its empty collision inside the DFF too, as the editor would put it when it looks at the model: it is not changed after it is made)
  const col = buildCol3(name, {}), raw = buildDff(name, { positions: new Float32Array(pos), uvs: new Float32Array(uv), tris }, order.map(l => ({ texture: names[l] })), col);
  return { dff: withColors(raw, day, night), col };
}

// The light of open flat ground for every point (a terrain that is not shaded)
function plainLight(t) {
  const n = (t.nx + 1) * (t.ny + 1);
  const one = shadeParts([{ positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), tris: [0, 1, 2, 0, 2, 3] }], [], { strength: 0 })[0];
  const day = new Uint8Array(n * 4), night = new Uint8Array(n * 4);
  for (let k = 0; k < n * 4; k += 4) { day.set(one.day.subarray(0, 4), k); night.set(one.night.subarray(0, 4), k); }
  return { day, night };
}

// The light painted on every point of a terrain, by day and by night: { day, night } (RGBA). shade: the options, or null (not shaded)
export const terrainLight = (t, H, shade, progress = null) => (shade ? gridLight(t, H, shade, progress) : plainLight(t));

// The whole terrain: { chunks: [buildChunk + { ci, cj }], K }. opts: { names, surfaces, tile, lod, shade (options of formats/shade.js, or
// null: not shaded), mp }
export function buildTerrain(t, H, opts, progress = null) {
  const light = terrainLight(t, H, opts.shade, progress && ((d, n) => progress(0.7 * d / n)));
  const { K, ci, cj, xs, ys } = chunkGrid(t, !!opts.mp), chunks = [];
  for (let b = 0; b < cj; b++) for (let a = 0; a < ci; a++) {
    const rect = { i0: xs[a], i1: xs[a + 1], j0: ys[b], j1: ys[b + 1] };
    chunks.push({ ci: a, cj: b, ...rect, ...buildChunk(t, H, light, rect, { ...opts, grass: !opts.mp, name: `terrain${a}_${b}` }) });
    progress?.(0.7 + 0.3 * chunks.length / (ci * cj));
  }
  return { chunks, K };
}
