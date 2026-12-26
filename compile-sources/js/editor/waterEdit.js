// SPDX-License-Identifier: MPL-2.0
// Changing the water of the map (editor/waterModel.js) without opening cracks: each piece of the game and each lake of the project is a unit, and a
// change is worked out on copies of their data. A side that is moved takes with it the sides of the other pieces on the same line that touch it,
// since the game only has water where the pieces meet to the meter. Nothing here touches the project: the functions return the new data by unit,
// for the preview while dragging and for the step of the undo history when it is done.
import { GRID, EDGE, even, rectOf, rectPts, outlineOk, outlineArea, orderCorners, corner, lakeShape, splitOutline, meanZ, waterBox, makeWaterItem, resolveWater } from './waterModel.js';
import { bestRect } from './waterFill.js';

const MIN = GRID;                                 // the smallest side of a piece
const LEVEL = 1;                                  // m: pieces on one line are joined when their levels are this near
const copy = (o) => JSON.parse(JSON.stringify(o));

// The water of the map as units: { id, item (of the project, or null), game (the piece of the file, or null), data (what an item of the project has or
// would have), locked }. A piece of the game that was not changed goes by its line
export function waterUnits(resolved, waters, { hidden = () => false, locked = () => false } = {}) {
  const items = new Map(waters.map(w => [w.uid, w])), out = [], seen = new Set();
  for (const p of resolved.pieces) {
    const w = p.uid && items.get(p.uid);
    if (w && (seen.has(w.uid) || hidden(w.uid))) continue;
    if (w) { seen.add(w.uid); out.push({ id: w.uid, item: w, game: p.game, data: w, locked: locked(w.uid) }); continue; }
    if (!p.game) continue;
    const g = p.game;
    out.push({ id: 'g' + g.line, item: null, game: g, data: { type: 'piece', of: g.key, v: g.v, visible: g.visible, shallow: g.shallow }, locked: false });
  }
  return out;
}

export const isLake = (d) => d.type === 'lake';
export const boxOfLake = (d) => (isLake(d) ? rectOf(d) : null);

// The corners shown for a unit: of a piece or an outline; a lake of many rectangles (a filled basin) has none here: its shore is pulled by moveShore
export function ringOf(d) {
  if (!isLake(d)) { const v = d.v; return v.length === 4 ? [v[0], v[1], v[3], v[2]].map(p => [p.x, p.y]) : v.map(p => [p.x, p.y]); }
  const b = boxOfLake(d);
  return b ? rectPts(b) : d.rects ? [] : d.pts;
}
// (a place in the ring -> the corner of the piece)
const ringIndex = (d, i) => (!isLake(d) && d.v.length === 4 ? [0, 1, 3, 2][i] : i);
export const levelOf = (d) => (isLake(d) ? d.z : meanZ(d.v));
export const isSloped = (d) => !isLake(d) && d.v.some(p => Math.abs(p.z - d.v[0].z) > 0.005);
export const cornerAt = (d, i) => (isLake(d) ? { x: ringOf(d)[i][0], y: ringOf(d)[i][1], z: d.z } : d.v[ringIndex(d, i)]);

// What moves by whole sides: the pieces and the lakes of one rectangle. Their corners as {x, y, z}
const rigid = (d) => !isLake(d) || !!boxOfLake(d);
function rigidCorners(d) {
  if (!isLake(d)) return d.v;
  return rectPts(boxOfLake(d)).map(([x, y]) => ({ x, y, z: d.z }));
}
function putCorners(d, v) {
  if (!isLake(d)) { d.v = v.map(corner); return orderCorners(d.v) ? ((d.v = orderCorners(d.v)), true) : false; }
  const xs = v.map(p => p.x), ys = v.map(p => p.y), r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (d.rects) d.rects = [r]; else d.pts = rectPts(r);
  return r[2] > r[0] && r[3] > r[1];
}

const ax = (axis) => (axis ? 'y' : 'x'), other = (axis) => (axis ? 'x' : 'y');

// The sides of a rigid unit on the lines across an axis: [{ at, lo, hi, z }]
function sidesOf(d, axis) {
  const v = rigidCorners(d), a = ax(axis), b = other(axis), out = [];
  for (const at of new Set(v.map(p => p[a]))) {
    const on = v.filter(p => p[a] === at);
    if (on.length < 2) continue;
    const bs = on.map(p => p[b]);
    out.push({ at, lo: Math.min(...bs), hi: Math.max(...bs), z: (on[0].z + on[1].z) / 2 });
  }
  return out;
}

// Everything on the line of a side that has to move with it: the pieces that touch it, the ones that touch those, and so on
function lineOf(units, side, axis, joined, seeds) {
  const ids = new Set(seeds.map(u => u.id));
  let { lo, hi } = side;
  if (joined) {
    const near = [];
    for (const u of units) if (!ids.has(u.id) && !u.locked && rigid(u.data)) for (const s of sidesOf(u.data, axis)) if (s.at === side.at && Math.abs(s.z - side.z) < LEVEL) near.push([u.id, s]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [id, s] of near) if (!ids.has(id) && s.lo < hi && s.hi > lo) { ids.add(id); lo = Math.min(lo, s.lo); hi = Math.max(hi, s.hi); grew = true; }
    }
    // the point of a triangle and the corners of a free outline that lie on the line
    for (const u of units) {
      if (ids.has(u.id) || u.locked || Math.abs(levelOf(u.data) - side.z) >= LEVEL || (isLake(u.data) && !ringOf(u.data).length) || (rigid(u.data) && u.data.v?.length !== 3)) continue;
      if (ringOf(u.data).some(p => p[axis] === side.at && p[1 - axis] >= lo && p[1 - axis] <= hi)) ids.add(u.id);
    }
  }
  return { ids, lo, hi, at: side.at, axis };
}

// Moves the corners of `d` that are on the line; false when the unit would not be a piece any more
function slide(d, line, by) {
  const a = ax(line.axis), b = other(line.axis);
  if (rigid(d)) return putCorners(d, rigidCorners(d).map(p => ({ ...p, [a]: p[a] === line.at ? p[a] + by : p[a] })));
  d.pts = d.pts.map(p => (p[line.axis] === line.at && p[1 - line.axis] >= line.lo && p[1 - line.axis] <= line.hi ? (line.axis ? [p[0], p[1] + by] : [p[0] + by, p[1]]) : p));
  return outlineOk(d.pts);
}

// How far the line can go before a piece on it is left without room (or leaves the map)
function roomOf(byId, line, by) {
  const a = ax(line.axis);
  let lo = -EDGE - line.at, hi = EDGE - line.at;
  for (const id of line.ids) {
    const d = byId.get(id).data;
    if (!rigid(d)) continue;
    for (const p of rigidCorners(d)) if (p[a] !== line.at) { if (p[a] < line.at) lo = Math.max(lo, p[a] + MIN - line.at); else hi = Math.min(hi, p[a] - MIN - line.at); }
  }
  return Math.max(lo, Math.min(hi, by));
}

// Runs a change over copies of the units it touches: take(id) gives the copy
function change(units, fn) {
  const byId = new Map(units.map(u => [u.id, u])), out = new Map();
  const take = (id) => { if (!out.has(id)) out.set(id, copy(byId.get(id).data)); return out.get(id); };
  return fn(byId, take) === false ? null : out;
}

// A side of a unit (i: the one from the corner i of its ring to the next), along the axis it crosses. null when it is not one that can move alone
export function moveSide(units, id, i, dx, dy, joined) {
  return change(units, (byId, take) => {
    const u = byId.get(id), ring = ringOf(u.data), p = ring[i], q = ring[(i + 1) % ring.length];
    if (!rigid(u.data)) return false;
    const axis = p[0] === q[0] ? 0 : p[1] === q[1] ? 1 : -1;
    if (axis < 0) return false;                                        // (the slanted side of a triangle)
    return pushLine(units, byId, take, u, axis, p[axis], even(axis ? dy : dx), joined);
  });
}

function pushLine(units, byId, take, u, axis, at, by, joined) {
  if (Math.abs(at) >= EDGE) return false;                              // the edge of the map stays
  const side = sidesOf(u.data, axis).find(s => s.at === at);
  let line;
  if (side) line = lineOf(units, side, axis, joined, [u]);
  else { const v = rigidCorners(u.data).find(p => p[ax(axis)] === at); line = { ids: new Set([u.id]), axis, at, lo: v[other(axis)], hi: v[other(axis)] }; }
  by = roomOf(byId, line, by);
  for (const id of line.ids) { const before = byId.get(id).data, d = take(id); if (!slide(d, line, by) && !rigid(before)) Object.assign(d, copy(before)); }
  return true;
}

// ---- the shore of a lake of many rectangles (a filled basin)

// The squares of 2 m that rectangles cover, with one around them; more: rectangles that have to fit too
function squaresOf(rects, more = []) {
  const all = [...rects, ...more], x0 = Math.min(...all.map(r => r[0])) - GRID, y0 = Math.min(...all.map(r => r[1])) - GRID;
  const w = (Math.max(...all.map(r => r[2])) - x0) / GRID + 1, h = (Math.max(...all.map(r => r[3])) - y0) / GRID + 1, on = new Uint8Array(w * h);
  const each = ([a, b, c, d], fn) => { for (let j = (b - y0) / GRID; j < (d - y0) / GRID; j++) for (let i = (a - x0) / GRID; i < (c - x0) / GRID; i++) if (fn(j * w + i, i, j) === false) return false; return true; };
  for (const r of rects) each(r, k => { on[k] = 1; });
  return { x0, y0, w, h, on, each };
}

const shores = new WeakMap();                     // by the rectangles of the lake: it is asked for at every move of the mouse
// { sides: [{ axis (0: its x is `at`, 1: its y), at, lo, hi, out (1 or -1: where the land is), shown }], corners: [{ x, y, sides: [the one across x, the one across y], shown }] }
export function shoreOf(d) {
  let s = shores.get(d.rects);
  if (s) return s;
  const { x0, y0, w, h, on } = squaresOf(d.rects), sides = [], corners = [], ends = new Map(), from = [x0, y0];
  for (const axis of [0, 1]) {
    const n = axis ? h : w, m = axis ? w : h, step = axis ? w : 1, side = axis ? 1 : w;
    for (let a = 1; a < n; a++) for (let b = 0, run = null; b <= m; b++) {
      const k = a * step + b * side, out = b < m ? on[k - step] - on[k] : 0;
      if (run && run.out !== out) { run.hi = from[1 - axis] + b * GRID; run = null; }
      if (out && !run) sides.push(run = { axis, at: from[axis] + a * GRID, lo: from[1 - axis] + b * GRID, hi: 0, out });
    }
  }
  // (a dot on the ones that are long for this lake; the others are pulled by their line)
  const long = Math.max(2 * GRID, Math.max(w, h) * GRID * 0.05);
  for (const q of sides) q.shown = q.hi - q.lo >= long;
  for (const q of sides) if (!q.axis) for (const y of [q.lo, q.hi]) ends.set(`${q.at} ${y}`, q);
  for (const q of sides) if (q.axis) for (const x of [q.lo, q.hi]) { const o = ends.get(`${x} ${q.at}`); if (o) corners.push({ x, y: q.at, sides: [o, q], shown: o.shown && q.shown }); }
  shores.set(d.rects, s = { sides, corners });
  return s;
}
export const hasShore = (d) => isLake(d) && !ringOf(d).length;

// The rectangles with one side of the shore pulled: more water on its whole length, or less (what is left there keeps 2 m)
function pushShore(rects, s, by) {
  const { axis, at, lo, hi, out } = s, more = by * out > 0, end = Math.max(GRID - EDGE, Math.min(EDGE - GRID, at + by));
  const strip = (a, b) => (axis ? [lo, Math.min(a, b), hi, Math.max(a, b)] : [Math.min(a, b), lo, Math.max(a, b), hi]);
  if (end === at || (end - at) * by < 0) return rects;
  by = end - at;
  const g = squaresOf(rects, [strip(at, end)]), step = axis ? g.w : 1, side = axis ? 1 : g.w, changed = new Uint8Array(g.on.length);
  if (more) g.each(strip(at, end), k => { if (!g.on[k]) changed[k] = 1; });
  else {
    // (from the side inwards, while there is water: what is on the other side of a gap stays)
    const first = ((at - (axis ? g.y0 : g.x0)) / GRID - (out > 0 ? 1 : 0)) * step, wide = [], most = Math.abs(end - at) / GRID;
    for (let b = (lo - (axis ? g.x0 : g.y0)) / GRID; b < (hi - (axis ? g.x0 : g.y0)) / GRID; b++) { let n = 0; while (n <= most && g.on[first + b * side - out * n * step]) n++; wide.push([b, n]); }
    const deep = Math.min(most, Math.max(...wide.map(q => q[1])) - 1);
    if (deep < 1) return rects;
    for (const [b, n] of wide) for (let i = 0; i < Math.min(n, deep); i++) changed[first + b * side - out * i * step] = 1;
    by = -out * deep * GRID;
  }
  // the rectangles that only have to be longer or shorter, and what is left as few new ones
  const kept = [], left = new Uint8Array(g.on.length), i = axis + (out > 0 ? 2 : 0), back = axis + (out > 0 ? 0 : 2), o = 1 - axis;
  const none = (r) => g.each(r, k => !changed[k]), all = (r) => g.each(r, k => !!changed[k]);
  if (more) left.set(changed);
  for (const r of rects) {
    const to = r.with(i, r[i] + by), own = r[i] === at && r[o] >= lo && r[o + 2] <= hi;
    if (more) {
      const won = own && to.with(back, r[i]);
      if (won && all(won)) { kept.push(to); g.each(won, k => { left[k] = 0; }); } else kept.push(r);
    } else if (none(r)) kept.push(r);
    else if (own && to[axis] < to[axis + 2] && none(to) && all(r.with(back, to[i]))) kept.push(to);
    else g.each(r, k => { if (!changed[k]) left[k] = 1; });
  }
  return joinRects([...kept, ...coverOf(g, left)]);
}
// Squares as few rectangles
function coverOf(g, left) {
  const out = [], ks = [];
  left.forEach((v, k) => { if (v) ks.push(k); });
  if (!ks.length) return out;
  const is = ks.map(k => k % g.w), i0 = is.reduce((a, b) => Math.min(a, b)), i1 = is.reduce((a, b) => Math.max(a, b)), j0 = Math.floor(ks[0] / g.w), j1 = Math.floor(ks[ks.length - 1] / g.w), w = i1 - i0 + 1, h = j1 - j0 + 1, state = new Uint8Array(w * h);
  for (const k of ks) state[(Math.floor(k / g.w) - j0) * w + k % g.w - i0] = 2;
  for (let r; (r = bestRect(state, w, h));) {
    for (let j = r.j0; j <= r.j1; j++) state.fill(0, j * w + r.i0, j * w + r.i1 + 1);
    out.push([g.x0 + (i0 + r.i0) * GRID, g.y0 + (j0 + r.j0) * GRID, g.x0 + (i0 + r.i1 + 1) * GRID, g.y0 + (j0 + r.j1 + 1) * GRID]);
  }
  return out;
}
// Two that share a whole side are one
function joinRects(rects) {
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j], x = a[0] === b[0] && a[2] === b[2] && (a[3] === b[1] || b[3] === a[1]), y = a[1] === b[1] && a[3] === b[3] && (a[2] === b[0] || b[2] === a[0]);
    if (x || y) { rects.splice(j, 1); rects[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; return joinRects(rects); }
  }
  return rects;
}

// A side (k: its place in shoreOf) or a corner (after the sides) of the shore of such a lake follows the mouse. The parts of the lake along it change together
export function moveShore(units, id, k, dx, dy) {
  return change(units, (byId, take) => {
    const { data } = byId.get(id), { sides, corners } = shoreOf(data), pulled = k < sides.length ? [sides[k]] : corners[k - sides.length].sides;
    let { rects } = data;
    for (const s of pulled) {
      // (the second side of a corner is another length once the first one moved)
      const now = rects === data.rects ? s : shoreOf({ rects }).sides.filter(q => q.axis === s.axis && q.at === s.at && q.out === s.out && q.lo < s.hi && q.hi > s.lo).sort((a, b) => Math.min(b.hi, s.hi) - Math.max(b.lo, s.lo) - Math.min(a.hi, s.hi) + Math.max(a.lo, s.lo))[0];
      if (now) rects = pushShore(rects, now, even(s.axis ? dy : dx));
    }
    take(id).rects = rects.map(r => [...r]);
    return true;
  });
}

// A corner of a unit: of a piece or a rectangle, its two sides; of a free outline (or free: a rectangle pulled out of its shape), the corner alone and
// the same corner of the outlines beside it
export function moveCorner(units, id, i, dx, dy, joined, free = false) {
  return change(units, (byId, take) => {
    const u = byId.get(id), p = ringOf(u.data)[i];
    dx = even(dx); dy = even(dy);
    if (rigid(u.data) && !(free && isLake(u.data))) {
      const a = pushLine(units, byId, take, u, 0, p[0], dx, joined);
      // (the second side starts from the units as they were: each one only changes the other axis)
      const b = pushLine(units, byId, take, u, 1, p[1], dy, joined);
      return a || b;
    }
    const to = [p[0] + dx, p[1] + dy];
    for (const o of units) {
      if (o !== u && (!joined || o.locked || !isLake(o.data) || !o.data.pts || rectOf(o.data) || Math.abs(o.data.z - u.data.z) > 0.05)) continue;
      const pts = ringOf(o.data), k = o === u ? i : pts.findIndex(q => q[0] === p[0] && q[1] === p[1]);
      if (k < 0) continue;
      const d = take(o.id);
      delete d.rects;
      d.pts = pts.map((q, n) => (n === k ? to : [...q]));
      if (o !== u && !outlineOk(d.pts)) d.pts = pts;
    }
    return true;
  });
}

// Whole units. joined: the pieces beside them stretch or shrink to stay touching them
export function moveUnits(units, ids, dx, dy, dz, joined) {
  return change(units, (byId, take) => {
    const mine = new Set(ids), sel = units.filter(u => mine.has(u.id) && !u.locked);
    if (!sel.length) return false;
    dx = even(dx); dy = even(dy);
    const lines = [], limit = (list, by) => {
      for (const l of list) by = roomOf(byId, { ...l, ids: new Set([...l.ids].filter(id => !mine.has(id))) }, by);
      return by;
    };
    if (joined && (dx || dy)) {
      for (const axis of [0, 1]) {
        if (!(axis ? dy : dx)) continue;
        for (const u of sel) if (rigid(u.data)) for (const s of sidesOf(u.data, axis)) {
          if (lines.some(l => l.axis === axis && l.at === s.at && l.lo <= s.lo && l.hi >= s.hi)) continue;
          const l = lineOf(units, s, axis, true, sel.filter(o => rigid(o.data) && sidesOf(o.data, axis).some(q => q.at === s.at && q.lo < s.hi && q.hi > s.lo)));
          if ([...l.ids].some(id => !mine.has(id))) lines.push(l);
        }
      }
    }
    // a piece held between two of the moving ones goes whole: only the ones with a side that stays need room for it
    const held = new Map();
    for (const l of lines) for (const id of l.ids) if (!mine.has(id)) held.set(id + l.axis, (held.get(id + l.axis) || 0) + 1);
    const tight = lines.map(l => ({ ...l, ids: new Set([...l.ids].filter(id => !mine.has(id) && held.get(id + l.axis) < 2)) }));
    dx = limit(tight.filter(l => !l.axis), dx); dy = limit(tight.filter(l => l.axis), dy);
    for (const u of sel) {                                            // no unit goes out of the map
      const r = isLake(u.data) && u.data.rects ? u.data.rects.flatMap(rectPts) : ringOf(u.data), e = isLake(u.data) ? EDGE - GRID : EDGE;
      for (const [x, y] of r) { dx = Math.max(-e - x, Math.min(e - x, dx)); dy = Math.max(-e - y, Math.min(e - y, dy)); }
    }
    for (const l of lines) for (const id of l.ids) if (!mine.has(id)) {
      const before = byId.get(id).data, d = take(id);
      if (!slide(d, l, l.axis ? dy : dx) && !rigid(before)) Object.assign(d, copy(before));
    }
    if (dz && joined) followLevel(units, sel, mine, take, () => dz);
    for (const u of sel) {
      const d = take(u.id);
      if (!isLake(d)) d.v = d.v.map(p => corner({ ...p, x: p.x + dx, y: p.y + dy, z: p.z + dz }));
      else {
        d.z = round(d.z + dz);
        if (d.rects) d.rects = d.rects.map(([a, b, c, e]) => [a + dx, b + dy, c + dx, e + dy]); else d.pts = d.pts.map(([x, y]) => [x + dx, y + dy]);
        if (d.seed) d.seed = [d.seed[0] + dx, d.seed[1] + dy, d.seed[2]];
      }
    }
    return true;
  });
}

const round = (v) => Math.round(v * 1000) / 1000;

// The corners of the other pieces of the game that lie on the units that go up or down go with them, so the water stays in one
function followLevel(units, sel, mine, take, dzOf) {
  for (const u of sel) {
    const dz = dzOf(u);
    if (!dz || isLake(u.data)) continue;
    const xs = u.data.v.map(p => p.x), ys = u.data.v.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (const o of units) {
      if (mine.has(o.id) || o.locked || isLake(o.data)) continue;
      o.data.v.forEach((p, k) => {
        if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1 || Math.abs(p.z - levelIn(u.data, p.x, p.y)) > 0.05) return;
        const d = take(o.id);
        d.v[k] = corner({ ...p, z: round(p.z + dz) });
      });
    }
  }
}

// The level of a piece at a place, as the game works it out: each half of a rectangle is one plane
export function levelIn(d, x, y) {
  if (isLake(d)) return d.z;
  const v = d.v;
  let t = v;
  if (v.length === 4) {
    const u = (x - v[0].x) / (v[1].x - v[0].x), w = (y - v[0].y) / (v[2].y - v[0].y);
    t = u + w <= 1 ? [v[0], v[1], v[2]] : [v[3], v[2], v[1]];
  }
  const [a, b, c] = t, k = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) || 1;
  const s = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / k, r = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / k;
  return a.z + (b.z - a.z) * s + (c.z - a.z) * r;
}

// The level of the water at a place that is at z or under it, of the file with these waters of a project: fn(x, y, z) -> its height, or null
export function waterLevels(file, waters) {
  const list = resolveWater(file, waters).pieces.map(p => ({ v: orderCorners(p.v), x0: Math.min(...p.v.map(c => c.x)), y0: Math.min(...p.v.map(c => c.y)), x1: Math.max(...p.v.map(c => c.x)), y1: Math.max(...p.v.map(c => c.y)) }));
  const in3 = ([a, b, c], x, y) => { const s = (p, q) => Math.sign((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)), n = [s(a, b), s(b, c), s(c, a)]; return !(n.includes(1) && n.includes(-1)); };
  return (x, y, z) => {
    let best = null;
    for (const p of list) {
      if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1 || (p.v.length === 3 && !in3(p.v, x, y))) continue;
      const at = levelIn(p, x, y);
      if (at <= z && (best === null || at > best)) best = at;
    }
    return best ?? (z >= 0 && Math.max(Math.abs(x), Math.abs(y)) > EDGE ? 0 : null);
  };
}

// The level of units: each one goes to z by its middle (a sloped piece keeps its slope)
export function setLevel(units, ids, z, joined) {
  return change(units, (byId, take) => {
    const mine = new Set(ids), sel = units.filter(u => mine.has(u.id) && !u.locked), dz = (u) => round(z - levelOf(u.data));
    if (joined) followLevel(units, sel, mine, take, dz);
    for (const u of sel) {
      const d = take(u.id), by = dz(u);
      if (isLake(d)) d.z = round(z); else d.v = d.v.map(p => corner({ ...p, z: round(p.z + by) }));
    }
    return sel.length > 0;
  });
}

export function setFlat(units, ids) {
  return change(units, (byId, take) => {
    for (const id of ids) { const d = take(id); if (!isLake(d)) { const z = round(levelOf(d)); d.v = d.v.map(p => corner({ ...p, z })); } }
    return true;
  });
}

// The level of one corner of a piece, and of the same corner of the pieces beside it
export function setCornerLevel(units, id, i, z, joined) {
  return change(units, (byId, take) => {
    const u = byId.get(id), at = cornerAt(u.data, i);
    for (const o of units) {
      if (isLake(o.data) || (o !== u && (!joined || o.locked))) continue;
      o.data.v.forEach((p, k) => { if (p.x === at.x && p.y === at.y && Math.abs(p.z - at.z) < 0.05) { const d = take(o.id); d.v[k] = corner({ ...p, z: round(z) }); } });
    }
    return true;
  });
}

// The waves and the current (big, small, fx, fy): of every corner of the units. The game keeps one corner for all the pieces that meet there, so
// the corners of the others at the same place change too
export function setCorners(units, ids, set) {
  return change(units, (byId, take) => {
    const at = new Set(), key = (p) => p.x + ',' + p.y + ',' + p.z.toFixed(3);
    for (const id of ids) {
      const u = byId.get(id);
      if (u.locked) continue;
      if (isLake(u.data)) Object.assign(take(id), set); else for (const p of u.data.v) at.add(key(p));
    }
    for (const u of units) {
      if (u.locked || isLake(u.data) || !u.data.v.some(p => at.has(key(p)))) continue;
      const d = take(u.id);
      d.v = d.v.map(p => corner(at.has(key(p)) ? { ...p, ...set } : p));
    }
    return true;
  });
}

// What belongs to the whole piece (visible, shallow)
export function setFlags(units, ids, set) {
  return change(units, (byId, take) => { for (const id of ids) if (!byId.get(id).locked) Object.assign(take(id), set); return true; });
}

// A corner put in the middle of a side of an outline, or taken away
export function addCorner(d, i) {
  const pts = ringOf(d), a = pts[i], b = pts[(i + 1) % pts.length], m = [even((a[0] + b[0]) / 2), even((a[1] + b[1]) / 2)];
  const { rects, ...rest } = copy(d);
  return { ...rest, pts: [...pts.slice(0, i + 1), m, ...pts.slice(i + 1)] };
}
export function dropCorner(d, i) {
  const pts = ringOf(d).filter((_, k) => k !== i);
  if (!outlineOk(pts)) return null;
  const { rects, ...rest } = copy(d);
  return { ...rest, pts };
}

// All the water that touches the given units at their level, step by step: a whole river or lake, or the sea
export function connected(units, ids) {
  const shape = (u) => (isLake(u.data) ? lakeShape(u.data).map(s => boxOf(s)) : [boxOf(u.data.v.map(p => [p.x, p.y]))]);
  const boxOf = (s) => [Math.min(...s.map(p => p[0])), Math.min(...s.map(p => p[1])), Math.max(...s.map(p => p[0])), Math.max(...s.map(p => p[1]))];
  const boxes = new Map(units.map(u => [u.id, shape(u)])), byId = new Map(units.map(u => [u.id, u])), out = new Set(ids), open = [...ids];
  const meet = (p, q) => {                                            // a common side (a corner alone does not join them), or one over the other
    const w = Math.min(p[2], q[2]) - Math.max(p[0], q[0]), h = Math.min(p[3], q[3]) - Math.max(p[1], q[1]);
    return w >= 0 && h >= 0 && w + h > 0;
  };
  while (open.length) {
    const u = byId.get(open.pop());
    for (const o of units) {
      if (out.has(o.id)) continue;
      const touch = boxes.get(u.id).some(p => boxes.get(o.id).some(q => {
        if (!meet(p, q)) return false;
        const x = (Math.max(p[0], q[0]) + Math.min(p[2], q[2])) / 2, y = (Math.max(p[1], q[1]) + Math.min(p[3], q[3])) / 2;
        return Math.abs(levelIn(u.data, x, y) - levelIn(o.data, x, y)) < 0.3;
      }));
      if (touch) { out.add(o.id); open.push(o.id); }
    }
  }
  return [...out];
}

// Takes the water out of a rectangle: what is left of each unit it touches stays, in pieces. { changes (by unit), made (the data of the new items) }
export function cutOut(units, [rx0, ry0, rx1, ry1]) {
  const changes = new Map(), made = [];
  for (const u of units) {
    if (u.locked) continue;
    const d = u.data, shapes = isLake(d) ? lakeShape(d) : [d.v.map(p => [p.x, p.y])];
    const quads = [], tris = [];
    let hit = false;
    for (const s of shapes) {
      const xs = s.map(p => p[0]), ys = s.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
      const ax0 = Math.max(x0, rx0), ay0 = Math.max(y0, ry0), ax1 = Math.min(x1, rx1), ay1 = Math.min(y1, ry1);
      if (ax0 >= ax1 || ay0 >= ay1 || (s.length === 3 && !clip(s, ax0, ay0, ax1, ay1))) { (s.length === 4 ? quads : tris).push(s.length === 4 ? [x0, y0, x1, y1] : s); continue; }
      hit = true;
      // the strips beside, under and over the rectangle
      for (const [a, b, c, e] of [[x0, y0, ax0, y1], [ax1, y0, x1, y1], [ax0, y0, ax1, ay0], [ax0, ay1, ax1, y1]]) {
        if (a >= c || b >= e) continue;
        if (s.length === 4) { quads.push([a, b, c, e]); continue; }
        const part = clip(s, a, b, c, e);
        for (const q of part ? splitOutline(part) : []) {
          if (q.length === 3) tris.push(q); else quads.push([Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1])), Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))]);
        }
      }
    }
    if (!hit) continue;
    if (isLake(d)) {
      const { pts, rects, seed, ...rest } = copy(d), parts = [...(quads.length ? [{ ...rest, rects: quads }] : []), ...tris.map(p => ({ ...rest, pts: p }))];
      changes.set(u.id, parts.shift() || null);
      made.push(...parts);
      continue;
    }
    const parts = [...quads.map(([a, b, c, e]) => [[a, b], [c, b], [a, e], [c, e]]), ...tris].map(s => ({ ...copy(d), of: '', v: orderCorners(s.map(([x, y]) => corner({ x, y, ...valuesIn(d, x, y) }))) })).filter(p => p.v);
    changes.set(u.id, parts.length ? { ...parts.shift(), of: d.of } : d.of ? { ...copy(d), gone: true } : null);
    made.push(...parts);
  }
  return { changes, made };
}

// What of a triangle is inside a rectangle, on the grid; null when nothing (worth a piece) is
function clip(s, x0, y0, x1, y1) {
  let pts = s;
  for (const [k, at, dir] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [], side = (p) => dir * (p[k] - at);
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length], da = side(a), db = side(b);
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const f = da / (da - db); out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
    });
    pts = out;
  }
  pts = pts.map(p => p.map(even)).filter((p, i, l) => { const q = l[(i + 1) % l.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  return pts.length >= 3 && outlineArea(pts) >= GRID * GRID ? pts : null;
}

// The level, the waves and the current of a piece at a place in it
function valuesIn(d, x, y) {
  const v = d.v, out = {};
  let w;
  if (v.length === 4) {
    const s = (x - v[0].x) / (v[1].x - v[0].x), r = (y - v[0].y) / (v[2].y - v[0].y);
    w = [(1 - s) * (1 - r), s * (1 - r), (1 - s) * r, s * r];
  } else {
    const [a, b, c] = v, k = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y), s = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / k, r = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / k;
    w = [1 - s - r, s, r];
  }
  for (const n of ['z', 'big', 'small', 'fx', 'fy']) out[n] = round(v.reduce((t, p, i) => t + p[n] * w[i], 0));
  return out;
}

// The whole project with the changes on it, as the preview draws it: waters plus what changed (a piece of the game changed for the first time is a new item)
export function withChanges(waters, changes) {
  const ids = new Set(waters.map(w => w.uid));
  return [...waters.filter(w => changes.get(w.uid) !== null).map(w => (changes.has(w.uid) ? { ...changes.get(w.uid), uid: w.uid } : w)), ...[...changes].filter(([id]) => !ids.has(id)).map(([id, d]) => ({ ...d, uid: id }))];
}

// ------------------------------------------------------------------------------------------------ into the project

const alike = (a, b) => a.length === b.length && a.every((p, i) => ['x', 'y', 'z', 'big', 'small', 'fx', 'fy'].every(k => Math.abs(p[k] - b[i][k]) < 1e-4));
// Puts changes into the waters of a project. changes: new data by unit (null = the item goes away); made: the data of new items; make(data): an item of
// it. A piece of the game back as it is in the file is no change. Returns { fresh: the uids made, now: Map(unit -> its new id) }
export function putWater(p, file, changes, made, make = (d) => makeWaterItem(d, d.uid)) {
  const now = new Map(), fresh = [], game = new Map(file.pieces.map(g => [g.key, g]));
  const plain = (d) => { const g = !d.gone && d.of && game.get(d.of); return g && alike(d.v, g.v) && d.visible === g.visible && d.shallow === g.shallow ? g : null; };
  const add = (d) => { const w = make({ ...d, uid: '' }); p.waters.push(w); fresh.push(w.uid); return w.uid; };
  for (const [id, d] of changes) {
    const i = p.waters.findIndex(w => w.uid === id), g = d && plain(d);
    if (g) now.set(id, 'g' + g.line);
    if (i < 0) { if (d && !g) now.set(id, add(d)); } else if (!d || g) p.waters.splice(i, 1); else p.waters[i] = make({ ...d, uid: id });
  }
  made.forEach(add);
  return { fresh, now };
}

export const NEW_WATER = { big: 0.05, small: 0.1, fx: 0, fy: 0, visible: true, shallow: false };
// Taken away: a piece of the game is marked, water of the project goes
export const withoutUnits = (list) => new Map(list.map(u => [u.id, u.data.of ? { ...u.data, gone: true } : null]));
export function boxOfUnits(list) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, z: 0 };
  for (const u of list) { const w = waterBox(u.data); b.x0 = Math.min(b.x0, w.x0); b.y0 = Math.min(b.y0, w.y0); b.x1 = Math.max(b.x1, w.x1); b.y1 = Math.max(b.y1, w.y1); b.z += w.z / list.length; }
  return b;
}
// Copies of units, beside them unless a distance is given (over the original a copy would not be seen)
export function copiesOf(list, dx = null, dy = null) {
  const b = boxOfUnits(list), by = even(Math.min(60, Math.max(10, (b.x1 - b.x0) * 0.15))), X = dx ?? by, Y = dy ?? by;
  return list.map(u => {
    const { uid, seed, ...d } = copy(u.data);
    if (!isLake(d)) return { ...d, of: '', v: d.v.map(p => corner({ ...p, x: p.x + X, y: p.y + Y })) };
    return d.rects ? { ...d, rects: d.rects.map(r => [r[0] + X, r[1] + Y, r[2] + X, r[3] + Y]) } : { ...d, pts: d.pts.map(q => [q[0] + X, q[1] + Y]) };
  });
}
// A lake of several pieces as separate ones, each with its corners
export function splitUp(data) {
  const { uid, rects, pts, seed, ...rest } = copy(data);
  return lakeShape(data).map(s => ({ ...rest, pts: s.length === 4 ? rectPts([Math.min(...s.map(p => p[0])), Math.min(...s.map(p => p[1])), Math.max(...s.map(p => p[0])), Math.max(...s.map(p => p[1]))]) : s }));
}
