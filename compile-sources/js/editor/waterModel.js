// SPDX-License-Identifier: MPL-2.0
// The water of the game as data (Singleplayer): reading data/water.dat, putting the changes of the project on it, making lakes of any
// outline out of the pieces the game takes, counting what the game has room for and writing the file again.
//
// What the game takes (gta_sa.exe 1.0): a piece is a rectangle along the axes or a right triangle with its two short sides along them, with
// corners in whole meters (the file only has even ones, and the water near the camera is drawn in squares of 2 m, so everything made here is
// even). Each corner has the level, the current and the two heights of the waves. The type: bit 0 = seen, bit 1 = shallow (there is water only
// down to 6 m under the surface). A corner at the edge of the map (3000) always becomes open sea: level 0, big waves 1. Two corners at the same
// place and level are one corner, with the waves of the first one read. Where two pieces are one over the other, the first of the file is the
// one that counts, up to 20 m above it: a lake over another water has to come before it.
export const EDGE = 3000;
export const GRID = 2;
// The room of the game, which the original file fills to the last corner, and the most the script of the mod takes with more room
// (formats/cleoWater.js). "list" is the table of what there is in each square of 500 m: one piece alone costs nothing, more cost one each plus one
export const LIMITS = { vertices: 1021, quads: 301, triangles: 6, list: 700 };
export const EXTENDED = { vertices: 16000, quads: 4000, triangles: 4000, list: 12000 };
export const SHALLOW_DEPTH = 6;
export const WAVES = { calm: [0.05, 0.1], lake: [0.2, 0.24], sea: [1, 0] };

export const even = (v) => Math.round(v / GRID) * GRID;
const clampXY = (v, e = EDGE) => Math.max(-e, Math.min(e, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

// A corner as the game keeps it
export function corner(p) {
  const x = Math.trunc(clampXY(num(p.x))), y = Math.trunc(clampXY(num(p.y)));
  if (Math.abs(x) >= EDGE || Math.abs(y) >= EDGE) return { x, y, z: 0, big: 1, small: 0, fx: 0, fy: 0 };
  return { x, y, z: num(p.z), big: num(p.big), small: num(p.small), fx: num(p.fx), fy: num(p.fy) };
}

// The corners in the order of the game: of a rectangle (x0, y0), (x1, y0), (x0, y1), (x1, y1); of a triangle the two of the side along X, from
// the smaller X, and the other one. null when they are no piece for the game
export function orderCorners(v) {
  if (v.length === 4) {
    const s = [...v].sort((a, b) => a.y - b.y || a.x - b.x);
    return s[0].y === s[1].y && s[2].y === s[3].y && s[0].x === s[2].x && s[1].x === s[3].x && s[0].x < s[1].x && s[0].y < s[2].y ? s : null;
  }
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
    if (v[a].y !== v[b].y || v[a].x === v[b].x || v[c].y === v[a].y) continue;
    if (v[c].x !== v[a].x && v[c].x !== v[b].x) return null;
    return v[a].x < v[b].x ? [v[a], v[b], v[c]] : [v[b], v[a], v[c]];
  }
  return null;
}

// water.dat: its lines as they are and the pieces of them. key: the numbers of the line, what a change of the project finds its piece by
export function parseWater(text) {
  const lines = String(text || '').split('\n'), pieces = [];
  lines.forEach((raw, line) => {
    const s = raw.trim();
    if (!s || /^[;*p]/i.test(s)) return;
    const n = s.split(/\s+/).map(Number);
    if (n.some(v => !Number.isFinite(v))) return;
    const k = n.length >= 28 ? 4 : n.length >= 21 ? 3 : 0;
    if (!k) return;
    const v = [];
    for (let i = 0; i < k; i++) v.push(corner({ x: n[i * 7], y: n[i * 7 + 1], z: n[i * 7 + 2], fx: n[i * 7 + 3], fy: n[i * 7 + 4], big: n[i * 7 + 5], small: n[i * 7 + 6] }));
    const type = n.length > k * 7 ? n[k * 7] : 1;
    pieces.push({ line, key: n.join(' '), v: orderCorners(v) || v, visible: !!(type & 1), shallow: !!(type & 2) });
  });
  return { lines, pieces };
}

const placeKey = (v) => v.map(p => p.x + ',' + p.y).sort().join(' ');

// The pieces of the game with the changes of the project: [{ v, visible, shallow, line (of the file, -1 = new), raw (the line as it is in the
// file), uid (of the item of the project), game (the piece of the file it comes from) }]. lost: the changes whose piece is not in this file
// (another water.dat): a changed piece goes in as a new one, a deleted one does nothing
export function resolveWater(file, waters = []) {
  const byKey = new Map(), byPlace = new Map(), edit = new Map(), lost = [];
  for (const g of file.pieces) {
    if (!byKey.has(g.key)) byKey.set(g.key, g);
    const k = placeKey(g.v);
    if (!byPlace.has(k)) byPlace.set(k, g);
  }
  const added = [];
  for (const w of waters) {
    if (w.type === 'lake') { added.push(w); continue; }
    if (w.of) {
      const g = byKey.get(w.of) || byPlace.get(placeOf(w.of));
      if (g) { if (!edit.has(g)) edit.set(g, w); continue; }                // (two changes of one piece, from an imported project: the first counts)
      lost.push(w);
      if (w.gone) continue;
    }
    added.push(w);
  }
  const pieces = [];
  for (const g of file.pieces) {
    const w = edit.get(g);
    if (!w) pieces.push({ v: g.v, visible: g.visible, shallow: g.shallow, line: g.line, raw: true, uid: null, game: g });
    else if (!w.gone) pieces.push({ ...ownPiece(w), line: g.line, game: g });
  }
  for (const w of added) pieces.push(...(w.type === 'lake' ? lakePieces(w) : [ownPiece(w)]));
  return { pieces: pieces.filter(p => orderCorners(p.v)), lost };
}

function placeOf(key) {
  const n = key.split(' ').map(Number), k = n.length >= 28 ? 4 : 3, v = [];
  for (let i = 0; i < k; i++) v.push(corner({ x: n[i * 7], y: n[i * 7 + 1] }));
  return placeKey(v);
}

const ownPiece = (w) => ({ v: w.v.map(corner), visible: w.visible !== false, shallow: !!w.shallow, line: -1, raw: false, uid: w.uid, game: null });

// ------------------------------------------------------------------------------------------------ lakes

const shapes = new Map();   // the pieces of each outline, kept (the same lakes are asked for at every frame of a drag)

// The rectangles and triangles of a lake, as corners [x, y]
export function lakeShape(w) {
  if (w.rects?.length) return w.rects.map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]);
  const key = JSON.stringify(w.pts);
  let s = shapes.get(key);
  if (!s) {
    if (shapes.size > 400) shapes.clear();
    shapes.set(key, s = splitOutline(w.pts || []));
  }
  return s;
}

function lakePieces(w) {
  const at = (p) => corner({ x: p[0], y: p[1], z: w.z, big: w.big, small: w.small, fx: w.fx, fy: w.fy });
  return lakeShape(w).map(s => ({ v: orderCorners(s.map(at)) || [], visible: w.visible !== false, shallow: !!w.shallow, line: -1, raw: false, uid: w.uid, game: null }));
}

// Any outline that does not cross itself, as the pieces of the game: cut in strips at the height of every corner, each strip is rectangles with
// a triangle at each slanted side. Done lying and standing, and the way with fewer pieces is taken
export function splitOutline(pts) {
  if (pts.length < 3) return [];
  const lying = strips(pts), standing = strips(pts.map(([x, y]) => [y, x])).map(s => s.map(([y, x]) => [x, y]));
  return standing.length < lying.length ? standing : lying;
}

function strips(pts) {
  const ys = [...new Set(pts.map(p => p[1]))].sort((a, b) => a - b), rects = [], tris = [];
  const edges = pts.map((a, i) => [a, pts[(i + 1) % pts.length]]).filter(([a, b]) => a[1] !== b[1]).map(([a, b]) => (a[1] < b[1] ? [a, b] : [b, a]));
  // where an edge is at a height, on the grid (the strip above and the one below get the same place: no gap between them)
  const xAt = ([a, b], y) => (y === a[1] ? a[0] : y === b[1] ? b[0] : even(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])));
  for (let i = 0; i + 1 < ys.length; i++) {
    const y0 = ys[i], y1 = ys[i + 1], mid = (y0 + y1) / 2;
    const on = edges.filter(([a, b]) => a[1] <= y0 && b[1] >= y1).map(e => ({ e, m: e[0][0] + (e[1][0] - e[0][0]) * (mid - e[0][1]) / (e[1][1] - e[0][1]) })).sort((a, b) => a.m - b.m);
    for (let k = 0; k + 1 < on.length; k += 2) strip(on[k].e, on[k + 1].e, y0, y1);
  }
  function strip(left, right, y0, y1) {
    const l0 = xAt(left, y0), l1 = xAt(left, y1), r0 = xAt(right, y0), r1 = xAt(right, y1), a = Math.max(l0, l1), b = Math.min(r0, r1);
    if (a > b) {                                   // both sides lean so much that no rectangle fits between them: in two halves
      const m = even((y0 + y1) / 2);
      if (m > y0 && m < y1) { strip(left, right, y0, m); strip(left, right, m, y1); }
      else if (even((r0 + r1) / 2) > even((l0 + l1) / 2)) rects.push([even((l0 + l1) / 2), y0, even((r0 + r1) / 2), y1]);
      return;
    }
    if (l0 !== l1) tris.push(l0 < l1 ? [[l0, y0], [l1, y0], [l1, y1]] : [[l1, y1], [l0, y1], [l0, y0]]);
    if (a < b) rects.push([a, y0, b, y1]);
    if (r0 !== r1) tris.push(r0 < r1 ? [[r0, y0], [r0, y1], [r1, y1]] : [[r1, y0], [r0, y0], [r1, y1]]);
  }
  for (let i = 0; i < rects.length; i++) {          // strips one over the other with the same sides are one rectangle
    for (let k = i + 1; k < rects.length; k++) {
      const a = rects[i], b = rects[k];
      if (a[0] === b[0] && a[2] === b[2] && a[3] === b[1]) { a[3] = b[3]; rects.splice(k, 1); k = i; }
    }
  }
  return [...rects.map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]), ...tris];
}

// Whether an outline is one a lake can have: at least three corners that enclose something and no side that crosses or touches another
export function outlineOk(pts) {
  const n = pts.length;
  if (n < 3 || outlineArea(pts) < GRID * GRID) return false;
  const turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const on = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    for (let k = i + 1; k < n; k++) {
      const c = pts[k], d = pts[(k + 1) % n];
      if (k === i + 1 || (i === 0 && k === n - 1)) {                                           // neighbors share a corner: only folding back over the other is wrong
        const [p, q, r] = k === i + 1 ? [a, b, d] : [b, a, c];
        if (turn(p, q, r) === 0 && (on(p, q, r) || on(q, r, p))) return false;
        continue;
      }
      const t1 = turn(a, b, c), t2 = turn(a, b, d), t3 = turn(c, d, a), t4 = turn(c, d, b);
      if (t1 !== t2 && t3 !== t4) return false;
      if ((!t1 && on(a, b, c)) || (!t2 && on(a, b, d)) || (!t3 && on(c, d, a)) || (!t4 && on(c, d, b))) return false;
    }
  }
  return true;
}

export const outlineArea = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

// The corners of an outline without the ones in the middle of a straight side and the repeated ones
export function cleanOutline(pts) {
  let out = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  out = out.filter((p, i) => {
    const a = out[(i + out.length - 1) % out.length], b = out[(i + 1) % out.length];
    return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
  });
  return out;
}

// A lake that is one rectangle along the axes: [x0, y0, x1, y1], or null
export function rectOf(w) {
  if (w.type !== 'lake') return null;
  if (w.rects) return w.rects.length === 1 ? [...w.rects[0]] : null;
  if (w.pts.length !== 4) return null;
  const xs = [...new Set(w.pts.map(p => p[0]))], ys = [...new Set(w.pts.map(p => p[1]))];
  if (xs.length !== 2 || ys.length !== 2 || new Set(w.pts.map(String)).size !== 4) return null;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export const rectPts = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ------------------------------------------------------------------------------------------------ what the game has room for

// Counts the pieces as the game does. add() says whether the piece still fits in `max`, and only counts it when it does
export class WaterRoom {
  constructor(max = null) { this.max = max; this.points = new Set(); this.quads = 0; this.triangles = 0; this.list = 0; this.squares = new Uint16Array(144); }
  get used() { return { vertices: this.points.size, quads: this.quads, triangles: this.triangles, list: this.list }; }
  add(p) {
    const quad = p.v.length === 4, fresh = [...new Set(p.v.map(c => c.x + ',' + c.y + ',' + Math.fround(c.z)))].filter(k => !this.points.has(k)), in500 = [];
    for (let gx = 0; gx < 12; gx++) {
      const x = gx * 500 - EDGE;
      if (!(p.v[1].x > x && p.v[0].x < x + 500)) continue;
      for (let gy = 0; gy < 12; gy++) {
        const y = gy * 500 - EDGE, ya = p.v[0].y, yb = p.v[2].y;
        if (Math.max(ya, yb) > y && Math.min(ya, yb) < y + 500) in500.push(gx * 12 + gy);
      }
    }
    const cost = in500.reduce((n, i) => n + (this.squares[i] === 0 ? 0 : this.squares[i] === 1 ? 3 : 1), 0), m = this.max;
    if (m && (this.points.size + fresh.length > m.vertices || this.quads + quad > m.quads || this.triangles + !quad > m.triangles || this.list + cost > m.list)) return false;
    for (const k of fresh) this.points.add(k);
    for (const i of in500) this.squares[i]++;
    if (quad) this.quads++; else this.triangles++;
    this.list += cost;
    return true;
  }
}

export function countWater(pieces) {
  const room = new WaterRoom();
  for (const p of pieces) room.add(p);
  return room.used;
}

// What of the counts goes past a table of limits: [name of the limit]
export const overLimits = (used, max) => Object.keys(max).filter(k => used[k] > max[k]);

const boxOf = (v) => [Math.min(...v.map(p => p.x)), Math.min(...v.map(p => p.y)), Math.max(...v.map(p => p.x)), Math.max(...v.map(p => p.y))];
export const meanZ = (v) => v.reduce((s, p) => s + p.z, 0) / v.length;

// The new pieces that lie over a lower water: the game takes the first one of the file, so these go first, the highest before the others
export function overWater(pieces) {
  const box = new Map(pieces.map(p => [p, boxOf(p.v)]));
  return pieces.filter(p => p.line < 0 && pieces.some(q => {
    const a = box.get(p), b = box.get(q);
    return q !== p && q.uid !== p.uid && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3] && meanZ(q.v) < meanZ(p.v) - 0.05;
  })).sort((a, b) => meanZ(b.v) - meanZ(a.v));
}

// ------------------------------------------------------------------------------------------------ writing

const waterLine = (p) => p.v.map(c => `${c.x.toFixed(1)} ${c.y.toFixed(1)} ${[c.z, c.fx, c.fy, c.big, c.small].map(n => (+n).toFixed(5)).join(' ')}`).join('    ')
  + '  ' + ((p.visible ? 1 : 0) | (p.shallow ? 2 : 0));

// The file of the mod: the lines of the game's own as they are, the changed ones in their place, the new pieces before all the others (over
// another water) or after them. What the game has no room for stays out: { first, rest } are for the script of the mod
export function writeWater(file, waters) {
  const { pieces, lost } = resolveWater(file, waters), room = new WaterRoom(LIMITS), over = new Set(overWater(pieces));
  const order = [...pieces.filter(p => p.raw), ...pieces.filter(p => !p.raw && p.line >= 0), ...over, ...pieces.filter(p => p.line < 0 && !over.has(p))];
  const inFile = new Set(order.filter(p => room.add(p)));
  const eol = file.lines.some(l => l.endsWith('\r')) ? '\r' : '', at = new Map(pieces.filter(p => p.line >= 0).map(p => [p.line, p]));
  const gameLines = new Set(file.pieces.map(g => g.line)), lines = [], fresh = [...over].filter(p => inFile.has(p)).map(p => waterLine(p) + eol);
  let started = false;
  file.lines.forEach((raw, i) => {
    if (gameLines.has(i) && !started) { started = true; lines.push(...fresh); }
    if (!gameLines.has(i)) { lines.push(raw); return; }
    const p = at.get(i);
    if (p && inFile.has(p)) lines.push(p.raw ? raw : waterLine(p) + eol);
  });
  const last = pieces.filter(p => p.line < 0 && !over.has(p) && inFile.has(p)).map(p => waterLine(p) + eol);
  if (last.length) {
    const end = lines[lines.length - 1]?.trim() === '' ? lines.pop() : null;                  // (the file ends in a line break: it still does)
    if (end === null && lines.length && eol && !lines[lines.length - 1].endsWith(eol)) lines[lines.length - 1] += eol;
    lines.push(...last);
    if (end !== null) lines.push(end);
  }
  const out = order.filter(p => !inFile.has(p));
  return { text: lines.join('\n'), first: out.filter(p => over.has(p)), rest: out.filter(p => !over.has(p)), used: countWater(pieces), fileUsed: room.used, lost };
}

// ------------------------------------------------------------------------------------------------ the items of the project

// piece: a rectangle or triangle with its own corners: one of the game changed (of = its line as it is in the file), deleted (gone) or a copy
// (of = ''). lake: an outline (pts) or the rectangles that fill a basin of the ground (rects, seed = the point clicked), flat
export function makeWaterItem(data, uid) {
  const base = { uid, type: data.type === 'lake' ? 'lake' : 'piece', name: String(data.name || '').slice(0, 80), visible: data.visible !== false, shallow: !!data.shallow };
  if (base.type === 'piece') {
    const v = (Array.isArray(data.v) ? data.v : []).slice(0, 4).map(corner);
    return { ...base, of: String(data.of || ''), gone: !!data.gone, v: orderCorners(v) || v };
  }
  const xy = (v) => clampXY(even(num(v)), EDGE - GRID);
  const f = (v, lo, hi) => r3(Math.max(lo, Math.min(hi, num(v))));
  const out = { ...base, z: f(data.z, -500, 5000), big: f(data.big, 0, 5), small: f(data.small, 0, 5), fx: f(data.fx, -1.98, 1.98), fy: f(data.fy, -1.98, 1.98) };
  const rects = (Array.isArray(data.rects) ? data.rects : []).filter(r => Array.isArray(r) && r.length === 4).map(r => r.map(xy)).filter(r => r[0] < r[2] && r[1] < r[3]);
  if (rects.length) out.rects = rects;
  else out.pts = (Array.isArray(data.pts) ? data.pts : []).filter(p => Array.isArray(p)).map(p => [xy(p[0]), xy(p[1])]);
  if (rects.length && Array.isArray(data.seed)) out.seed = data.seed.slice(0, 3).map(v => num(v));
  return out;
}

export const waterItemOk = (w) => !!w && (w.type === 'lake' ? !!w.rects || w.pts.length >= 3 : w.v.length >= 3 && !(w.gone && !w.of));

// The middle and the box of an item of the project, for the lists and the camera
export function waterBox(w) {
  const pts = w.type === 'piece' ? w.v.map(p => [p.x, p.y]) : w.rects ? w.rects.flatMap(rectPts) : w.pts;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  return { x0, y0, x1, y1, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: w.type === 'piece' ? meanZ(w.v) : w.z };
}
