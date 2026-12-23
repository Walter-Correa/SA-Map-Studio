// SPDX-License-Identifier: MPL-2.0
// The geometry of the room builder (editor/roomPlan.js): points of the plan are [x, y] in meters. Polygons, the walls a set of rooms makes
// (a wall that two rooms share is one wall, with a room on each side) and how the walls meet at their ends.
export const EPS = 1e-6;
export const SAME = 0.02;                                  // corners of a room nearer than this are one (editor/roomHeal.js)
export const SNAP = 0.01;                                  // points closer than this are the same point

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const left = (d) => [-d[1], d[0]];                  // the normal to the left of a direction

// Signed area (counterclockwise: positive)
export function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
export const ccw = (pts) => (area(pts) < 0 ? pts.slice().reverse() : pts.slice());

// Is p inside the polygon (on the edge counts as inside when `edge` is true)
export function inPoly(p, pts, edge = true) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (distToSeg(p, a, b) < 1e-7) return edge;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function distToSeg(p, a, b) {          // (with no arrays made on the way: it runs hundreds of thousands of times for one floor)
  const dx = b[0] - a[0], dy = b[1] - a[1], px = p[0] - a[0], py = p[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0, ex = px - dx * t, ey = py - dy * t;
  return Math.sqrt(ex * ex + ey * ey);
}

// Where the segments a-b and c-d cross inside both (not at their ends): the point, or null
export function segCross(a, b, c, d, margin = 1e-4) {
  const r = sub(b, a), s = sub(d, c), den = cross(r, s);
  if (Math.abs(den) < EPS) return null;
  const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den;
  const mt = margin / (len(r) || 1), mu = margin / (len(s) || 1);
  return t > mt && t < 1 - mt && u > mu && u < 1 - mu ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

// The lines p + s·d and q + u·e: s of the crossing, or null when they are parallel
export function lineHit(p, d, q, e) {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  return cross(sub(q, p), e) / den;
}

// A simple polygon: no edge crosses another one and no point repeats
export function isSimple(pts) {
  const n = pts.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) if (dist(pts[i], pts[(i + 1) % n]) < SNAP) return false;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    if (segCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n], 0)) return false;
  }
  return Math.abs(area(pts)) > 1e-4;
}

// The polygon with each edge moved inward by d[i] (counterclockwise polygon; negative: outward). Corners where two edges are almost
// in line keep the point moved along the normal
export function offsetPoly(pts, d) {
  const n = pts.length, out = [];
  const dd = (i) => (Array.isArray(d) ? d[(i + n) % n] : d);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const u1 = unit(sub(b, a)), u2 = unit(sub(c, b));
    const p1 = add(a, mul(left(u1), dd(i - 1))), p2 = add(b, mul(left(u2), dd(i)));
    const s = lineHit(p1, u1, p2, u2);
    if (s === null || Math.abs(cross(u1, u2)) < 1e-4) out.push(add(b, mul(left(u2), dd(i))));
    else out.push(add(p1, mul(u1, s)));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ rectangles (a frame and its extents)

// A rectangle turned by `ang` (radians): its corners. c0: [u0, v0], size [a, b] along u = (cos, sin) and v = left of u
// offsetPoly for an outline whose straight runs change offset at a point (a wall of one thickness, then of another): a step there
export function offsetSteps(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const u1 = unit(sub(b, a)), u2 = unit(sub(c, b)), d1 = d[(i - 1 + n) % n], d2 = d[i];
    if (Math.abs(cross(u1, u2)) < 1e-4 && dot(u1, u2) > 0) {
      out.push(add(b, mul(left(u1), d1)));
      if (Math.abs(d1 - d2) > 1e-6) out.push(add(b, mul(left(u2), d2)));
      continue;
    }
    const p1 = add(a, mul(left(u1), d1)), p2 = add(b, mul(left(u2), d2));
    const s = lineHit(p1, u1, p2, u2);
    out.push(s === null ? p2 : add(p1, mul(u1, s)));
  }
  return out;
}
export function rectCorners(ang, u0, v0, a, b) {
  const u = [Math.cos(ang), Math.sin(ang)], v = left(u);
  const at = (s, t) => [u[0] * s + v[0] * t, u[1] * s + v[1] * t];
  return [at(u0, v0), at(u0 + a, v0), at(u0 + a, v0 + b), at(u0, v0 + b)];
}

// Is the convex polygon q (a rectangle) inside the polygon pts (a few mm of tolerance on the edges)
export function rectInside(q, pts, tol = 0.002) {
  for (const p of q) if (!inPoly(p, pts) && distPoly(p, pts) > tol) return false;
  for (const p of pts) if (convexHas(q, p, tol)) return false;             // a corner of the polygon inside the rectangle (more than touching it)
  for (let i = 0; i < q.length; i++) for (let j = 0; j < pts.length; j++) {
    if (segCross(q[i], q[(i + 1) % q.length], pts[j], pts[(j + 1) % pts.length], tol)) return false;
  }
  return true;
}
export function distPoly(p, pts) { let m = Infinity; for (let i = 0; i < pts.length; i++) m = Math.min(m, distToSeg(p, pts[i], pts[(i + 1) % pts.length])); return m; }
// p inside a convex counterclockwise polygon, `m` meters in from its edges (negative: a little out of them counts)
export function convexHas(q, p, m = 0) {
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dx * dx + dy * dy) || 1;
    if ((dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / l < m) return false;
  }
  return true;
}
// Two convex polygons overlap (more than touching)
// A rectangle (or any convex polygon) and any polygon overlap by more than m: a corner of one inside the other, or edges that cross
export function polyHit(q, poly, m = 0.002) {
  if (poly.length === 4 && isConvex(poly)) return convexOverlap(q, poly, m);
  const pc = ccw(poly);
  for (const p of q) if (inPoly(p, pc, false) && distPoly(p, pc) > m) return true;
  for (const p of pc) if (convexHas(q, p, m)) return true;
  for (let i = 0; i < q.length; i++) for (let j = 0; j < pc.length; j++) if (segCross(q[i], q[(i + 1) % q.length], pc[j], pc[(j + 1) % pc.length], m)) return true;
  return false;
}
const isConvex = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const c = cross(sub(pts[(i + 1) % pts.length], pts[i]), sub(pts[(i + 2) % pts.length], pts[(i + 1) % pts.length])); if (Math.abs(c) < 1e-12) continue; if (s && Math.sign(c) !== s) return false; s = Math.sign(c); } return true; };
export function convexOverlap(a, b, m = 0.002) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const e = unit(sub(poly[(i + 1) % poly.length], poly[i])), n = left(e);
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (const p of a) { const s = dot(p, n); amin = Math.min(amin, s); amax = Math.max(amax, s); }
    for (const p of b) { const s = dot(p, n); bmin = Math.min(bmin, s); bmax = Math.max(bmax, s); }
    if (amax <= bmin + m || bmax <= amin + m) return false;
  }
  return true;
}

// ------------------------------------------------------------------------------------------------ two outlines, one over the other

// The two outlines cut where they meet: { nodes, P, Q: [[a, b] of each one (indexes)] }
export function cutBoth(P, Q) {
  const nodes = [];
  const id = (p) => { let k = nodes.findIndex(q => dist(q, p) < SAME / 2); if (k < 0) { nodes.push([p[0], p[1]]); k = nodes.length - 1; } return k; };
  P.forEach(id); Q.forEach(id);
  for (let i = 0; i < P.length; i++) for (let j = 0; j < Q.length; j++) { const x = segCross(P[i], P[(i + 1) % P.length], Q[j], Q[(j + 1) % Q.length], 0); if (x) id(x); }
  const parts = (pts) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], d = sub(b, a), l2 = dot(d, d), on = [];
      nodes.forEach((p, k) => { if (distToSeg(p, a, b) < SAME / 2) on.push([dot(sub(p, a), d) / (l2 || 1), k]); });
      on.sort((x, y) => x[0] - y[0]);
      for (let k = 0; k + 1 < on.length; k++) if (on[k][1] !== on[k + 1][1]) out.push([on[k][1], on[k + 1][1]]);
    }
    return out;
  };
  return { nodes, P: parts(P), Q: parts(Q) };
}
// Where the part a-b is, seen from an outline: 1 inside, 0 outside, 2 along it the same way, 3 along it the other way
export function sideOf(nodes, [a, b], poly, parts) {
  if (parts.some(([c, d]) => c === a && d === b)) return 2;
  if (parts.some(([c, d]) => c === b && d === a)) return 3;
  const m = mul(add(nodes[a], nodes[b]), 0.5);
  return inPoly(m, poly, false) ? 1 : 0;
}
// Is one room over the other (more than touching)?
export function overlaps(A, B) {
  const P = ccw(A), Q = ccw(B), box = (q) => [Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1])), Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))];
  const a = box(P), b = box(Q);
  if (a[0] >= b[2] - SAME || b[0] >= a[2] - SAME || a[1] >= b[3] - SAME || b[1] >= a[3] - SAME) return false;
  const c = cutBoth(P, Q), deep = (e, poly) => distPoly(mul(add(c.nodes[e[0]], c.nodes[e[1]]), 0.5), poly) > SAME;
  return c.P.some(e => { const s = sideOf(c.nodes, e, Q, c.Q); return s === 2 || (s === 1 && deep(e, Q)); }) || c.Q.some(e => sideOf(c.nodes, e, P, c.P) === 1 && deep(e, P));
}

// ------------------------------------------------------------------------------------------------ the walls of a story

// rooms: [{ id, pts (counterclockwise) }]. Returns { nodes: [[x, y]], walls: [{ a, b (nodes), p0, p1, u (unit), len, L, R (the room on each side, or null) }],
// issues }. The edges of the rooms are cut where a point of another room is on them, so a wall that two rooms share (also only a part of it)
// is one wall. L is the room to the left of p0 -> p1.
export function storyWalls(rooms) {
  const nodes = [], issues = [];
  const nodeOf = (p) => {
    for (let i = 0; i < nodes.length; i++) if (dist(nodes[i], p) < SNAP) return i;
    nodes.push([p[0], p[1]]);
    return nodes.length - 1;
  };
  for (const r of rooms) r.pts.forEach(p => nodeOf(p));
  const byKey = new Map();
  for (const r of rooms) {
    const n = r.pts.length;
    for (let i = 0; i < n; i++) {
      const ia = nodeOf(r.pts[i]), ib = nodeOf(r.pts[(i + 1) % n]);
      const a = nodes[ia], b = nodes[ib], d = sub(b, a), l = len(d);
      if (l < SNAP) continue;
      // the points of the other rooms on this edge cut it
      const cuts = [];
      nodes.forEach((p, k) => {
        if (k === ia || k === ib) return;
        const t = dot(sub(p, a), d) / (l * l);
        if (t > 0 && t < 1 && distToSeg(p, a, b) < SNAP) cuts.push({ k, t });
      });
      cuts.sort((x, y) => x.t - y.t);
      const chain = [ia, ...cuts.map(c => c.k), ib];
      for (let j = 0; j + 1 < chain.length; j++) {
        const s = chain[j], e = chain[j + 1];
        if (s === e) continue;
        const key = Math.min(s, e) + '-' + Math.max(s, e);
        let w = byKey.get(key);
        if (!w) { w = { a: Math.min(s, e), b: Math.max(s, e), L: null, R: null, edges: [] }; byKey.set(key, w); }
        const side = s === w.a ? 'L' : 'R';                   // this room is to the left of s -> e
        if (w[side] && w[side] !== r) issues.push({ kind: 'overlap', rooms: [w[side].id, r.id], at: mid(nodes[s], nodes[e]) });
        else w[side] = r;
        w.edges.push({ room: r, edge: i, from: dot(sub(nodes[s], a), d) / l, dir: side });
      }
    }
  }
  const walls = [...byKey.values()].map(w => {
    const p0 = nodes[w.a], p1 = nodes[w.b], d = sub(p1, p0);
    return { ...w, p0, p1, u: unit(d), len: len(d), openings: [] };
  });
  // walls that cross each other (rooms over one another)
  for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) {
    const A = walls[i], B = walls[j];
    if (A.a === B.a || A.a === B.b || A.b === B.a || A.b === B.b) continue;
    const x = segCross(A.p0, A.p1, B.p0, B.p1, SNAP);
    if (x) issues.push({ kind: 'cross', at: x, walls: [i, j] });
  }
  return { nodes, walls, issues };
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// ------------------------------------------------------------------------------------------------ where the walls meet

// For every wall end: the corners of its footprint (exact, for the own model: the sides of the walls meet at the corner points of the node,
// and the polygon of those points closes the node) and, for walls made of boxes (the pieces of the game), how far each one goes past the node.
// hw(wall): half its thickness. At each node one wall (the owner, the one that goes on through the node, else the longest) covers the
// node; the others end where they meet its box (a corner of their end goes into it, never out of the walls).
// Returns per wall: { ends: [{ cR, cL (corners at the start: right and left of p0 -> p1), ... }, { at the end }], box: [s0, s1] (along p0 -> p1),
// owner: [bool, bool] } and per node: { poly (the corner points), out (how far an owner box goes out of the walls, m) }
export function wallJoints(nodes, walls, hw) {
  const at = nodes.map(() => []);
  walls.forEach((w, i) => { at[w.a].push({ w, i, start: true }); at[w.b].push({ w, i, start: false }); });
  const res = walls.map(() => ({ ends: [null, null], box: [0, 0], owner: [false, false] }));
  const nodeInfo = nodes.map(() => ({ poly: [], out: 0 }));
  nodes.forEach((N, ni) => {
    const list = at[ni];
    if (!list.length) return;
    // each wall leaving the node: its direction, half thickness, and side lines (seen from the node)
    for (const e of list) {
      e.v = e.start ? e.w.u : mul(e.w.u, -1);
      e.h = hw(e.w);
      e.ang = Math.atan2(e.v[1], e.v[0]);
    }
    list.sort((p, q) => p.ang - q.ang);
    const n = list.length;
    const corner = (A, B) => {
      // between A and the next one counterclockwise (B): A's left side and B's right side
      const pa = add(N, mul(left(A.v), A.h)), pb = add(N, mul(left(B.v), -B.h));
      let turn = B.ang - A.ang; if (turn <= 0) turn += 2 * Math.PI;
      if (n === 1) return null;
      if (Math.abs(turn - Math.PI) < 1e-3) return { p: pa, q: pb };                 // in line: a step when the thicknesses differ
      const s = lineHit(pa, A.v, pb, B.v);
      if (s === null) return { p: pa, q: pb };
      const p = add(pa, mul(A.v, s));
      // a sharp corner (less than 25°) is cut instead of ending in a long point
      if (turn > Math.PI && 2 * Math.PI - turn < 25 * Math.PI / 180) return { p: add(N, mul(left(A.v), A.h)), q: add(N, mul(left(B.v), -B.h)), bevel: true };
      return { p, q: p };
    };
    const cs = list.map((A, k) => corner(A, list[(k + 1) % n]));
    const poly = [];
    list.forEach((A, k) => {
      const prev = cs[(k - 1 + n) % n], next = cs[k];
      // A seen from the node: right corner (prev.q) and left corner (next.p); in the wall's own direction (p0 -> p1) at its start right is right
      const cR = prev ? prev.q : add(N, mul(left(A.v), -A.h)), cL = next ? next.p : add(N, mul(left(A.v), A.h));
      res[A.i].ends[A.start ? 0 : 1] = A.start ? { cR, cL } : { cR: cL, cL: cR };
      if (next) { poly.push(next.p); if (next.q !== next.p) poly.push(next.q); }
    });
    nodeInfo[ni].poly = poly;
    // the boxes: the owner and how far it goes past the node (it covers every corner point of the node)
    if (n === 1) { const A = list[0]; setBox(res[A.i], A.start, 0); return; }
    let owner = null, best = -1;
    for (const A of list) {
      const through = list.some(B => B !== A && dot(A.v, B.v) < -0.985);
      const score = (through ? 1e6 : 0) + A.w.len;
      if (score > best) { best = score; owner = A; }
    }
    let e = 0;
    for (const p of poly) e = Math.max(e, dot(sub(N, p), owner.v));
    setBox(res[owner.i], owner.start, e);
    res[owner.i].owner[owner.start ? 0 : 1] = true;
    const ob = { c: add(N, mul(owner.v, -e)), v: owner.v, h: owner.h };          // the owner's box from c along v, thickness 2h
    // the others: they start where their sides leave the owner's box (the nearest of the two)
    for (const A of list) {
      if (A === owner) continue;
      let s = Infinity;
      for (const side of [-1, 1]) {
        const p = add(N, mul(left(A.v), side * A.h));
        const out = exitBox(p, A.v, ob);
        s = Math.min(s, out === null ? Math.max(0, dot(sub(side < 0 ? res[A.i].ends[A.start ? 0 : 1].cR : res[A.i].ends[A.start ? 0 : 1].cL, N), A.v)) : out);
      }
      setBox(res[A.i], A.start, -s);
    }
    // what of the owner's box is out of the walls: its far corners against the node polygon and the other walls
    const far = [add(ob.c, mul(left(ob.v), ob.h)), add(ob.c, mul(left(ob.v), -ob.h))];
    let out = 0;
    for (const p of far) {
      if (poly.length >= 3 && inPoly(p, ccw(poly))) continue;
      let inside = false;
      for (const B of list) {
        if (B === owner) continue;
        const r = sub(p, N), along = dot(r, B.v), across = Math.abs(cross(B.v, r));
        if (along >= -1e-4 && across <= B.h + 1e-4) { inside = true; break; }
      }
      if (!inside) out = Math.max(out, Math.min(...list.filter(B => B !== owner).map(B => Math.max(0, Math.abs(cross(B.v, sub(p, N))) - B.h))));
    }
    nodeInfo[ni].out = out;
  });
  return { joints: res, nodeInfo };
}
// how far (along the wall, from its own node) its box starts or ends: d > 0 goes past the node, d < 0 stops before it
function setBox(r, start, d) { if (start) r.box[0] = -d; else r.box[1] = d; }
// The line p + s·v leaves the box (from c along bv, length to infinity, thickness 2h): the s where it leaves (when it is inside near s = 0)
function exitBox(p, v, b) {
  const n = left(b.v);
  // inside: across in [-h, h] and along >= 0 (the box of the owner goes on along its wall)
  let lo = -Infinity, hi = Infinity;
  const slab = (q0, dq, min, max) => {
    if (Math.abs(dq) < 1e-9) { if (q0 < min - 1e-6 || q0 > max + 1e-6) { lo = Infinity; hi = -Infinity; } return; }
    let t0 = (min - q0) / dq, t1 = (max - q0) / dq;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
  };
  const r = sub(p, b.c);
  slab(dot(r, n), dot(v, n), -b.h, b.h);
  slab(dot(r, b.v), dot(v, b.v), 0, 1e6);
  // (the outer side of a wall at a corner wider than 90° touches the box of the owner right at its corner: that one point counts)
  if (hi < lo - 1e-6 || hi < -0.5 || hi > 5) return null;
  return hi;
}
