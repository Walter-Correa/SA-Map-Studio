// SPDX-License-Identifier: MPL-2.0
// Keeps the plan of the room builder (Montar > Cômodos) one that can be built, whatever was done to it: a corner dragged over another one, past
// a wall or into the room next to it, or a room drawn with walls that cross. The walls are put in order again around the same corners, the room that
// was changed last keeps its place and the ones it went over give way, and the doors, windows and passages go to where they fit in their walls.
// The math of the plan is in editor/roomPlan.js.
import { SAME, area, ccw, isSimple, dist, sub, add, mul, dot, cross, unit, left, segCross, distToSeg, lineHit, cutBoth, sideOf, overlaps } from './roomGeo.js';
import { openingSpan, openingSize, storyLayout, KIT } from './roomPlan.js';

export const MIN_AREA = 1;               // m²: less than this is not a room
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const wrap = (i, n) => ((i % n) + n) % n;
const eq = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

// ------------------------------------------------------------------------------------------------ one room

// Where the outline touches itself: a corner on a wall that is not one of its own two (i: the corner, j: the wall from j to j + 1)
function pinch(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (j === i || j === wrap(i - 1, n)) continue;
    if (distToSeg(pts[i], pts[j], pts[(j + 1) % n]) < SAME) return [i, j];
  }
  return null;
}
const good = (pts) => isSimple(pts) && Math.abs(area(pts)) >= MIN_AREA && !pinch(pts) && !foldAt(pts);
// A corner where the wall goes back over itself (its index + 1, 0: none)
function foldAt(pts) {
  for (let i = 0, n = pts.length; i < n; i++) {
    const u = unit(sub(pts[i], pts[wrap(i - 1, n)])), v = unit(sub(pts[(i + 1) % n], pts[i]));
    if (Math.abs(cross(u, v)) < 2e-3 && dot(u, v) < 0) return i + 1;
  }
  return 0;
}

// The outline put in order; pins: the corners being dragged (kept). null when what is left is not a room
export function healPoly(src, pins = []) {
  if (good(src)) return src;
  let p = src.map((q, i) => ({ q, pin: pins.includes(i) }));
  const xy = () => p.map(o => o.q);
  for (let guard = 0; guard < 400; guard++) {
    const n = p.length;
    if (n < 3) return null;
    // the same corner twice
    const i0 = p.findIndex((o, i) => dist(o.q, p[(i + 1) % n].q) < SAME);
    if (i0 >= 0) { const j = (i0 + 1) % n; if (p[j].pin) p[i0].pin = true; p.splice(j, 1); continue; }
    // a wall that goes back over itself: the corner at its end goes out, or gives its turn to the next one when it is the one being dragged
    const f = foldAt(xy());
    if (f) {
      const i = f - 1;
      if (!p[i].pin || n === 3) { p.splice(i, 1); continue; }
      const a = p[wrap(i - 1, n)].q, c = p[(i + 1) % n].q, k = dist(p[i].q, c) < dist(p[i].q, a) ? (i + 1) % n : wrap(i - 1, n);   // (the nearest one is between the other two)
      [p[i], p[k]] = [p[k], p[i]];
      p[k].pin = p[i].pin = false;
      continue;
    }
    // two walls that cross: the corners between them are gone through the other way around (it always makes the outline shorter)
    let hit = null;
    const pts = xy();
    for (let i = 0; i < n && !hit; i++) for (let j = i + 2; j < n && !hit; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segCross(pts[i], pts[i + 1], pts[j], pts[(j + 1) % n], 0)) hit = [i, j];
    }
    if (hit) { p = [...p.slice(0, hit[0] + 1), ...p.slice(hit[0] + 1, hit[1] + 1).reverse(), ...p.slice(hit[1] + 1)]; continue; }
    // the outline touches itself: the bigger of the two parts
    const t = pinch(pts);
    if (t) {
      const [i, j] = t, loop = (a, b) => { const out = []; for (let k = a; ; k = (k + 1) % n) { out.push(p[k]); if (k === b) return out; } };
      const A = loop(i, j), B = loop((j + 1) % n, i), size = (l) => (l.length < 3 ? 0 : Math.abs(area(l.map(o => o.q))));
      p = size(A) >= size(B) ? A : B;
      continue;
    }
    break;
  }
  const out = xy();
  return good(out) ? out : null;
}

// ------------------------------------------------------------------------------------------------ one room over another

// What is left of the room A without the room B: its biggest part, or null when nothing worth a room is left, or B would be a hole in it
export function cutRoom(A, B) {
  const P = ccw(A), Q = ccw(B), c = cutBoth(P, Q), edges = [];
  for (const e of c.P) { const s = sideOf(c.nodes, e, Q, c.Q); if (s === 0 || s === 3) edges.push(e); }
  for (const e of c.Q) if (sideOf(c.nodes, e, P, c.P) === 1) edges.push([e[1], e[0]]);
  const used = new Set(), loops = [];
  for (const e0 of edges) {
    if (used.has(e0)) continue;
    const loop = [];
    let e = e0;
    for (let guard = 0; e && !used.has(e) && guard < 999; guard++) {
      used.add(e); loop.push(c.nodes[e[0]]);
      const din = unit(sub(c.nodes[e[1]], c.nodes[e[0]])), turn = (o) => { const d = unit(sub(c.nodes[o[1]], c.nodes[o[0]])); return Math.atan2(cross(din, d), dot(din, d)); };
      // (where two parts touch at a point, the way that stays in the same part: the most to the left)
      e = edges.filter(o => o[0] === e[1] && !used.has(o)).sort((x, y) => turn(y) - turn(x))[0];
    }
    if (loop.length > 2) loops.push(loop);
  }
  if (loops.some(l => area(l) < -SAME)) return null;
  const best = loops.sort((x, y) => area(y) - area(x))[0];
  if (!best) return null;
  // (the points that only cut a straight wall go out; the corners the room had there stay)
  const pts = best.filter((b, i) => {
    const a = best[wrap(i - 1, best.length)], d = best[(i + 1) % best.length];
    return Math.abs(cross(unit(sub(b, a)), unit(sub(d, b)))) > 1e-3 || P.some(q => dist(q, b) < SAME / 2);
  });
  const out = healPoly(pts.map(q => q.map(r4)));
  return out && (area(A) < 0 ? out.slice().reverse() : out);
}

// ------------------------------------------------------------------------------------------------ a story

// The story made one that can be built. was: the story before the change (where the openings were); first: the ids of the rooms changed, which
// keep their place; pins: { id: [corners being dragged] }. Gives { story, lost (openings with no wall left for them), changed }, or null when there is no way
export function healStory(plan, story, { was = story, first = [], pins = {} } = {}) {
  const st = JSON.parse(JSON.stringify(story));
  for (const r of st.rooms) r.pts = r.pts.map(q => q.map(r4));
  let changed = false;
  const fresh = new Set(st.rooms.filter(r => { const o = was.rooms.find(x => x.id === r.id); return !o || !eq(o.pts, r.pts); }).map(r => r.id)), slid = new Set();
  // the corners of the other rooms that were in the middle of a wall of a changed one go with it
  for (const r of st.rooms.filter(x => fresh.has(x.id))) {
    const o = was.rooms.find(x => x.id === r.id);
    if (!o || o.pts.length !== r.pts.length) continue;
    for (let i = 0, n = r.pts.length; i < n; i++) {
      const a = o.pts[i], b = o.pts[(i + 1) % n], a1 = r.pts[i], b1 = r.pts[(i + 1) % n];
      if ((dist(a, a1) < 1e-6 && dist(b, b1) < 1e-6) || dist(a1, b1) < SAME) continue;
      for (const w of st.rooms) {
        const w0 = w !== r && was.rooms.find(x => x.id === w.id);
        if (w0) w.pts.forEach((q, j) => {
          // (not the ones that were moved themselves)
          if (!w0.pts.some(p => dist(p, q) < 1e-6) || dist(q, a) < SAME || dist(q, b) < SAME || distToSeg(q, a, b) > SAME) return;
          const m = w.pts.length, ends = [w.pts[(j + 1) % m], w.pts[wrap(j - 1, m)]].filter(e => distToSeg(e, a, b) > SAME), u1 = sub(b1, a1);
          let t = ends.length ? lineHit(a1, u1, q, sub(ends[0], q)) : null;            // (its other wall stays straight)
          if (t === null || t < 0 || t > 1) t = dist(q, a) / dist(a, b);
          w.pts[j] = add(a1, mul(u1, t)).map(r4);
          slid.add(w.id); changed = true;
        });
      }
    }
  }
  for (const id of slid) fresh.add(id);
  for (const r of st.rooms) {
    if (!fresh.has(r.id)) continue;                  // (what was not touched stays as it is)
    const q = healPoly(r.pts, pins[r.id] || []);
    if (!q) return null;
    if (!eq(q, r.pts)) { r.pts = q; changed = true; }
  }
  const order = [...first.map(id => st.rooms.find(r => r.id === id)).filter(Boolean), ...st.rooms.filter(r => !first.includes(r.id))];
  for (let round = 0; ; round++) {
    let hit = null;
    for (let i = 1; i < order.length && !hit; i++) for (let j = 0; j < i && !hit; j++) if ((fresh.has(order[i].id) || fresh.has(order[j].id)) && overlaps(order[i].pts, order[j].pts)) hit = [order[i], order[j]];
    if (!hit) break;
    if (round > 60) return null;
    const a = cutRoom(hit[0].pts, hit[1].pts), b = a ? null : cutRoom(hit[1].pts, hit[0].pts);      // (a room inside the other one: the big one goes around it)
    if (!a && !b) return null;
    const [r, q] = a ? [hit[0], a] : [hit[1], b];
    r.pts = q; fresh.add(r.id);
    changed = true;
  }
  if (fresh.size && storyLayout({ ...plan, stories: [{ ...st, open: [] }] }, 0).issues.some(i => i.kind === 'cross' || i.kind === 'overlap')) return null;
  const lost = fitOpenings(plan, st, was);
  return { story: st, lost: lost.n, changed: changed || lost.moved };
}

// The openings of the story on the walls it has now, each one as near as it can be to where it was, without going past the end of its wall or over another
// one. Only the ones whose wall changed. Changes st.open; gives { n: how many had no place, moved }
function fitOpenings(plan, st, was) {
  const out = [], done = { n: 0, moved: false };
  if (!st.open.length) return done;
  const flip = new Map(st.rooms.map(r => [r.id, area(r.pts) < 0]));
  const walls = storyLayout({ ...plan, stories: [{ ...st, open: [] }] }, 0).walls, kit = plan.mode === 'kit';
  const taken = [];                                  // [wall, from, to]
  const list = st.open.map((o, i) => {
    const r1 = st.rooms.find(r => r.id === o.room), r0 = was.rooms.find(r => r.id === o.room) || r1, src = r0?.pts;
    if (!r1 || !src || o.edge >= src.length) return { o, i, keep: !!r1 };
    const a = src[o.edge], b = src[(o.edge + 1) % src.length], l = dist(a, b), at = add(a, mul(unit(sub(b, a)), Math.min(o.d, l)));
    const n0 = mul(left(unit(sub(b, a))), area(src) < 0 ? -1 : 1), same = eq(r1.pts, src);
    return { o, i, r1, at, n0, same, idx: r1.pts.length === src.length && !same };
  });
  const span = (o) => openingSpan(plan, o);
  // (the panel of the kit with a door is a little to the side of its doorway, when the wall has room: see storyLayout)
  const mid = (o, s) => { const m = s - (kit && o.kind === 'door' ? KIT.DOOR.c : 0); return m - span(o) / 2 < -0.005 ? s : m; };
  const put = (r, w, s, o) => {                       // on the wall w, s meters from its start: the edge of the room it is on
    const p = add(w.p0, mul(w.u, s)), pts = r.pts, n = pts.length;
    let e = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = distToSeg(p, pts[i], pts[(i + 1) % n]); if (d < bd - 1e-6) { bd = d; e = i; } }
    return { ...o, room: r.id, edge: e, d: Math.round(dist(pts[e], p) * 1e3) / 1e3 };
  };
  const mine = (r) => walls.filter(w => w.L?.id === r.id || w.R?.id === r.id);
  const inward = (w, r) => mul(left(w.u), w.L?.id === r.id ? 1 : -1);
  // how far from the ends of the wall its middle can be. What the walls it meets take of its ends: the panel of the kit may go into them, its doorway may not
  const room = (w, o) => {
    const e0 = Math.max(0, -w.joint.box[0]), e1 = Math.max(0, -w.joint.box[1]), half = span(o) / 2, hole = openingSize(plan, o).w / 2;
    return [Math.max((kit ? 0 : e0) + half, e0 + hole), w.len - Math.max((kit ? 0 : e1) + half, e1 + hole)];
  };
  // (the ones whose wall is the same keep their place before the others look for one)
  const move = list.filter(x => x.r1 && !x.same);
  for (const q of list.filter(x => x.same || x.keep || !x.r1)) {
    if (!q.r1) { if (q.keep) out[q.i] = q.o; else done.n++; continue; }
    const w = mine(q.r1).find(x => distToSeg(q.at, x.p0, x.p1) < SAME), s = w ? dot(sub(q.at, w.p0), w.u) : 0, [lo, hi] = w ? room(w, q.o) : [0, 0];
    // (a wall next to it changed, and it does not fit there anymore)
    if (!w || s < lo - 0.005 || s > hi + 0.005) { move.push(q); continue; }
    const m = mid(q.o, s);
    out[q.i] = q.o; taken.push([w, m - span(q.o) / 2, m + span(q.o) / 2]);
  }
  for (const q of move) {
    const r = q.r1, half = span(q.o) / 2, big = Math.sqrt(Math.abs(area(r.pts))) * 2;
    // the wall it was on, wherever it went: the same edge when the corners are the same ones, else the wall that looks the same way nearest to it
    let from = q.at;
    if (q.idx) {
      const pts = r.pts, a = pts[q.o.edge], b = pts[(q.o.edge + 1) % pts.length], u = unit(sub(b, a));
      if (dot(mul(left(u), flip.get(r.id) ? -1 : 1), q.n0) > 0.3) from = add(a, mul(u, Math.max(0, Math.min(dist(a, b), dot(sub(q.at, a), u)))));
    }
    const cost = (w) => (1 - dot(inward(w, r), q.n0)) * big + distToSeg(from, w.p0, w.p1);
    let best = null;
    for (const w of mine(r).sort((x, y) => cost(x) - cost(y))) {
      const [lo, hi] = room(w, q.o);
      if (hi < lo - 0.005) continue;
      const s0 = Math.max(lo, Math.min(Math.max(lo, hi), dot(sub(from, w.p0), w.u)));
      const free = (s) => s >= lo - 1e-6 && s <= Math.max(lo, hi) + 1e-6 && !taken.some(([x, a, b]) => x === w && mid(q.o, s) - half < b - 1e-4 && mid(q.o, s) + half > a + 1e-4);
      const spots = [s0, ...taken.filter(([x]) => x === w).flatMap(([, a, b]) => [a - half, b + half, b + half + 0.02])].filter(free).sort((x, y) => Math.abs(x - s0) - Math.abs(y - s0));
      if (spots.length) { best = [w, spots[0]]; break; }
      if (cost(w) > big) break;                      // (not to a wall that looks another way)
    }
    if (!best) { done.n++; done.moved = true; continue; }
    const [w, s] = best;
    taken.push([w, mid(q.o, s) - half, mid(q.o, s) + half]);
    const next = put(r, w, s, q.o);
    if (next.edge !== q.o.edge || Math.abs(next.d - q.o.d) > 1e-3) done.moved = true;
    out[q.i] = next;
  }
  st.open = out.filter(Boolean);
  // (the ends of a wall in a very sharp corner are not where its joints say: what still does not fit there goes out)
  for (let guard = 0; guard < 9; guard++) {
    const bad = storyLayout({ ...plan, stories: [st] }, 0).issues.find(i => ['open-big', 'open-lost', 'open-overlap'].includes(i.kind) && i.open !== undefined);
    if (!bad) break;
    st.open.splice(bad.open, 1); done.n++; done.moved = true;
  }
  return done;
}

// ------------------------------------------------------------------------------------------------ closing a room being drawn

// The corners of the room when its first corner is clicked. With the angle of 90° (square) every wall has to be straight: a last corner a little out of
// line with the first one goes into line (up to `reach` m), else the corner that is missing is put
export function closeRoom(draft, { square = false, reach = 1.7 } = {}) {
  const pts = draft.map(p => [p[0], p[1]]), n = pts.length, A = pts[0], E = pts[n - 1];
  if (!square || n < 3) return pts;
  const straight = (a, b) => Math.abs(a[0] - b[0]) < SAME || Math.abs(a[1] - b[1]) < SAME;
  // (a wall made free on purpose, with Ctrl: the last one may be free too)
  if (straight(E, A) || pts.some((p, i) => i && !straight(pts[i - 1], p))) return pts;
  const D = pts[n - 2], d = unit(sub(E, D)), k = dot(sub(A, D), d);
  const moved = [...pts.slice(0, -1), add(D, mul(d, k)).map(r4)];
  if (k > 0.3 && Math.abs(k - dist(D, E)) <= reach && isSimple(moved)) return moved;
  const more = [[A[0], E[1]], [E[0], A[1]]].map(c => [...pts, c]).filter(q => isSimple(q) && !foldAt(q) && !pinch(q));
  // (the one that turns at the last corner, instead of going on along the same wall)
  const turns = (q) => Math.abs(cross(d, unit(sub(q[n], E))));
  return more.sort((x, y) => turns(y) - turns(x))[0] || pts;
}
