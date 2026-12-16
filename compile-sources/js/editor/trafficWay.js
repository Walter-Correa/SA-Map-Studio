// SPDX-License-Identifier: MPL-2.0
// From places marked on the map, or road pieces already built, to the line of a street: it follows the ground and has only the points it needs.
import * as THREE from 'three';
import { pathCurve } from './builder.js';
import { groundUnder } from './groundFollow.js';
import { isRoadModel } from '../world/roadPieces.js';
import { roadSockets, warmRoad } from './roadSnap.js';

const STEP = 4, FAR = 36;                         // m: between two heights read on the ground, and between two points at most (as the game does)
const TOL = 0.3;                                  // m: how far from the ground line the street between two points may pass
const DROP = 4;                                   // m: a ground this much lower at once is under a bridge that is missing: the line goes on straight
const OVER = 1;                                   // m over the line where a surface is still the one of the street; higher it is a porch, a roof or a bridge over it
const FIT_STEP = 2;                               // m: between two heights read along a stretch to fit it to the ground
const JOINT = 4, MAX_SAMPLES = 4000;              // m: ends of two pieces this near are joined

// The ground under a place, from a little over z down: what the screen shows (the game puts its points on its collision: see groundOf)
const drawnGround = (ed) => (x, y, z) => groundUnder(ed, x, y, z + 3, null, true)?.z ?? null;
// The surface of a street at a place near the height z: the one under OVER over z, when it is near (a porch, a roof or a bridge over the
// street is not it); when there is none near, the place is inside the ground of a slope and the surface is the one over it, looked for from
// 3 m over z (under looks from 3 m over the height it is given)
export function surfaceNear(under, x, y, z) {
  const low = under(x, y, z - 3 + OVER);
  return low !== null && low > z - DROP ? low : under(x, y, z);
}

// Marks: [{ x, y, z, ... }]. Returns the points of the line, where the marks that are on the network (id or link) are the marks themselves.
// ground(x, y, z): the height of the ground under a place, looked for from a little over z (the collision of the game, as its own points are)
export function wayOf(ed, marks, { curve = true, water = false, ground = null } = {}) {
  if (marks.length < 2) return marks.slice();
  const under = ground || drawnGround(ed);
  // (a mark clicked on the screen goes to the ground the game has there, when it is near)
  if (!water) marks = marks.map(m => { if (m.id || m.link) return m; const z = surfaceNear(under, m.x, m.y, m.z); return z !== null && Math.abs(z - m.z) < 3 ? { ...m, z } : m; });
  const v = marks.map(m => new THREE.Vector3(m.x, m.y, m.z)), smooth = curve && marks.length > 2, out = [marks[0]];
  const whole = smooth ? pathCurve(v, true) : null, n = v.length - 1;
  for (let i = 0; i < n; i++) {
    const a = v[i], b = v[i + 1], count = Math.max(1, Math.min(MAX_SAMPLES, Math.ceil(a.distanceTo(b) / STEP))), line = [a.clone()];
    let last = a.z;
    for (let k = 1; k < count; k++) {
      const f = k / count, p = whole ? whole.getPoint((i + f) / n) : a.clone().lerp(b, f);
      if (water) p.z = ed.vp.water?.levelUnder(p.x, p.y, 1000) ?? a.z + (b.z - a.z) * f;
      else {
        const straight = last + (b.z - last) / (count - k + 1), g = surfaceNear(under, p.x, p.y, Math.max(last, straight));
        p.z = g !== null && g > last - DROP ? g : straight;
      }
      last = p.z;
      line.push(p);
    }
    line.push(b.clone());
    const kept = simple(line);
    for (const p of kept.slice(1, -1)) out.push({ x: p.x, y: p.y, z: p.z });
    out.push(marks[i + 1]);
  }
  // a mark in the middle of a straight stretch is not a point of the street, unless it joins something
  return thin(out);
}

// A stretch of a street laid on the ground: the places between its ends a and b where new points are needed so that the line between them
// passes at most TOL from the ground (over hills and holes the straight line would go into the ground or fly over it). [{ x, y, z }], from a to b
export function groundFit(a, b, under) {
  const len = Math.hypot(b.x - a.x, b.y - a.y), count = Math.max(1, Math.min(MAX_SAMPLES, Math.ceil(len / FIT_STEP))), line = [new THREE.Vector3(a.x, a.y, a.z)];
  const gap = [];
  let last = a.z;
  for (let k = 1; k < count; k++) {
    const f = k / count, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, straight = a.z + (b.z - a.z) * f;
    const g = surfaceNear(under, x, y, Math.max(last, straight));
    // (a ground far under the street is under a bridge that is missing, and far over it is over a tunnel: there the line goes straight, from
    // the last place on the ground to the next one, so no point is left in the air or inside the ground. Far is from the place before, so a
    // long hill is followed)
    const on = g !== null && Math.abs(g - last) < DROP;
    line.push(new THREE.Vector3(x, y, on ? g : straight));
    if (!on) gap.push(k);
    last = on ? g : straight;
  }
  line.push(new THREE.Vector3(b.x, b.y, b.z));
  for (let i = 0; i < gap.length;) {
    let j = i;
    while (j + 1 < gap.length && gap[j + 1] === gap[j] + 1) j++;
    const from = line[gap[i] - 1], to = line[gap[j] + 1];
    for (let k = gap[i]; k <= gap[j]; k++) line[k].z = from.z + (to.z - from.z) * ((k - gap[i] + 1) / (gap[j] - gap[i] + 2));
    i = j + 1;
  }
  return simple(line, Infinity).slice(1, -1).map(p => ({ x: p.x, y: p.y, z: p.z }));
}

// The points of a line that are needed for it to pass at most TOL from all of them, and at most far apart
function simple(line, far = FAR) {
  const keep = new Set([0, line.length - 1]), todo = [[0, line.length - 1]], p = new THREE.Vector3();
  while (todo.length) {
    const [i, j] = todo.pop(), a = line[i], b = line[j], ab = new THREE.Line3(a, b);
    let worst = -1, at = 0;
    for (let k = i + 1; k < j; k++) { const d = ab.closestPointToPoint(line[k], true, p).distanceTo(line[k]); if (d > worst) { worst = d; at = k; } }
    if (worst <= TOL && a.distanceTo(b) > far && j - i > 1) at = (i + j) >> 1;
    else if (worst <= TOL) continue;
    if (at <= i || at >= j) continue;
    keep.add(at); todo.push([i, at], [at, j]);
  }
  return line.filter((_, i) => keep.has(i));
}
function thin(pts) {
  const out = [pts[0]], line = new THREE.Line3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
    line.start.set(a.x, a.y, a.z); line.end.set(c.x, c.y, c.z); q.set(b.x, b.y, b.z);
    if (b.id || b.link || line.distance() > FAR || line.closestPointToPoint(q, true, p).distanceTo(q) > TOL / 2) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// The line in the middle of road pieces that are joined one after the other. items: objects of the project. Returns { marks, width (m, of the narrowest
// end, or 0), left: how many pieces are not in the line }, or null
export async function wayOfPieces(ed, items) {
  const ids = [...new Set(items.map(o => o.model))].filter(isRoadModel);
  await Promise.all(ids.map(id => ed.models.getModel(id).catch(() => null)));
  for (let t = 0; t < 40; t++) { warmRoad(ed.models, ids); if (ids.every(id => roadSockets(id) !== null || t > 5)) break; await new Promise(r => setTimeout(r, 25)); }
  const pieces = items.map((o) => {
    const node = ed.nodes.get(o.uid), m = node ? (node.updateMatrixWorld(true), node.matrixWorld) : null;
    if (!m) return null;
    const box = new THREE.Box3().setFromObject(node), mid = box.getCenter(new THREE.Vector3());
    const ends = (roadSockets(o.model) || []).map(s => ({ at: new THREE.Vector3().setFromMatrixPosition(s.m).applyMatrix4(m), width: s.width || 0 }));
    return { o, ends, mid, top: box.max.z };
  }).filter(Boolean);
  if (!pieces.length) return null;
  const { line, width } = pieces.every(p => p.ends.length >= 2) ? byEnds(pieces) : byOrder(pieces);
  const marks = [];
  for (const { p, top } of line) {
    const g = groundUnder(ed, p.x, p.y, top + 0.5, null, true), prev = marks[marks.length - 1];
    const m = { x: p.x, y: p.y, z: g && g.z > p.z - 12 ? g.z : p.z };
    if (!prev || Math.hypot(m.x - prev.x, m.y - prev.y) > 1) marks.push(m);
  }
  return marks.length > 1 ? { marks, width, left: pieces.length - new Set(line.map(l => l.piece)).size } : null;
}

// Pieces whose ends are known: the longest way from an end to the next one
function byEnds(pieces) {
  const joint = (a, b) => {
    let best = null;
    a.ends.forEach((p, i) => b.ends.forEach((q, j) => { const d = p.at.distanceTo(q.at); if (d < JOINT && (!best || d < best.d)) best = { d, i, j }; }));
    return best;
  };
  const next = new Map(pieces.map(p => [p, []]));
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const k = joint(pieces[i], pieces[j]);
    if (k) { next.get(pieces[i]).push({ to: pieces[j], out: k.i, into: k.j }); next.get(pieces[j]).push({ to: pieces[i], out: k.j, into: k.i }); }
  }
  // (a ring has no end: it starts anywhere)
  const walk = (start) => {
    const seen = new Set([start]), way = [{ piece: start }];
    for (let cur = start; ;) { const n = next.get(cur).find(x => !seen.has(x.to)); if (!n) break; way[way.length - 1].out = n.out; way.push({ piece: n.to, into: n.into }); seen.add(n.to); cur = n.to; }
    return way;
  };
  const tips = pieces.filter(p => next.get(p).length === 1), starts = tips.length ? tips : [pieces[0]];
  const way = starts.slice(0, 50).map(walk).reduce((a, b) => (b.length > a.length ? b : a));
  const line = [];
  let width = Infinity;
  const farFrom = (piece, i) => piece.ends.reduce((best, e, k) => (k !== i && (best < 0 || e.at.distanceTo(piece.ends[i].at) > piece.ends[best].at.distanceTo(piece.ends[i].at)) ? k : best), -1);
  for (const w of way) {
    const { piece } = w;
    if (w.into === undefined) w.into = farFrom(piece, w.out ?? 0);
    if (w.out === undefined) w.out = farFrom(piece, w.into);
    const a = piece.ends[w.into], b = piece.ends[w.out];
    width = Math.min(width, a.width || Infinity, b.width || Infinity);
    line.push({ p: a.at, top: a.at.z, piece }, { p: b.at, top: b.at.z, piece });
  }
  // where two pieces meet there is one place
  const out = [line[0]];
  for (let i = 1; i < line.length - 1; i += 2) { const a = line[i], b = line[i + 1]; out.push({ ...a, p: a.p.clone().add(b.p).multiplyScalar(0.5), top: Math.max(a.top, b.top) }, { ...b, p: null }); }
  out.push(line[line.length - 1]);
  return { line: out.filter(l => l.p), width: Number.isFinite(width) ? width : 0 };
}
// Others: by their middles, in the order they were made along a path, or each one the nearest to the last
function byOrder(pieces) {
  const g = pieces[0].o.group;
  if (pieces.every(p => p.o.group?.id && p.o.group.id === g?.id && Number.isFinite(p.o.group.n))) return { line: pieces.sort((a, b) => a.o.group.n - b.o.group.n).map(p => ({ p: p.mid, top: p.top, piece: p })), width: 0 };
  const d = (a, b) => a.mid.distanceTo(b.mid);
  let first = pieces[0];
  for (let k = 0; k < 2; k++) first = pieces.reduce((a, b) => (d(b, first) > d(a, first) ? b : a), first);
  const rest = new Set(pieces), out = [];
  for (let cur = first; cur;) {
    rest.delete(cur); out.push(cur);
    let best = null;
    for (const p of rest) if (!best || d(p, cur) < d(best, cur)) best = p;
    cur = best;
  }
  return { line: out.map(p => ({ p: p.mid, top: p.top, piece: p })), width: 0 };
}
