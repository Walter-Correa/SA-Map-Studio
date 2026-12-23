// SPDX-License-Identifier: MPL-2.0
// The furniture of the room builder when the plan changes: the pieces of each room that changed go to where they fit in its new walls, the same
// pieces with what was changed in them by hand. What was against a wall stays against it (in a corner, it stays in the corner), what is on another
// piece, before it or over it goes with it, what was in the middle stays in the middle. The rules are the ones of the furnishing (autoFurnish.js):
// inside the walls, the doors, the stairs and the windows free, room to reach each piece, and none over another. A piece that does not fit where it
// was slides along the wall, then goes to another wall, and what has no place left goes out.
import * as THREE from 'three';
import { infoOf, frontOf, kindOf, REACH, turn, angOf, boxAt, span, hit, inside, before, wallsOf } from './autoFurnish.js';
import { spaceOf } from './roomFurnish.js';
import * as RP from './roomPlan.js';

const D2R = Math.PI / 180;
const mid = (box) => [box.reduce((s, p) => s + p[0], 0) / box.length, box.reduce((s, p) => s + p[1], 0) / box.length];
const sizeOf = (box) => Math.abs(RP.area(box));
const rel = (box, w) => box.map(p => [p[0] - w.a[0], p[1] - w.a[1]]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const still = (T) => Math.abs(T.ang) < 1e-6 && Math.hypot(T.to[0] - T.from[0], T.to[1] - T.from[1]) < 1e-3;
// T: a turn of ang degrees around `from`, which goes to `to`
const movePt = (T, p) => { const q = turn(p[0] - T.from[0], p[1] - T.from[1], T.ang); return [T.to[0] + q[0], T.to[1] + q[1]]; };

// Every room of the plan: Map(id -> { k, room, get (its surroundings, made when they are asked for) })
function roomsOf(plan) {
  const out = new Map();
  plan.stories.forEach((st, k) => {
    let lay = null;
    for (const r of st.rooms) {
      let s;
      out.set(r.id, { k, pts: r.pts, get: () => { if (s === undefined) { lay ||= RP.storyLayout(plan, k); s = spaceOf(plan, k, lay, lay.rooms.find(x => x.id === r.id)); } return s; } });
    }
  });
  return out;
}

// items: the furniture in the frame of the plan [{ uid, model, x, y, z, rx, ry, rz, part (the id of its room, when it says so) }].
// Gives { move: Map(uid -> { x, y, z, rz }), drop: [uid] }: only what changes
export async function refit(from, to, items, env) {
  const out = { move: new Map(), drop: [] };
  if (!items.length) return out;
  const old = roomsOf(from), now = roomsOf(to), groups = new Map();
  for (const it of items) {
    let id = it.part && (old.has(it.part) || now.has(it.part)) ? it.part : null;
    if (!id && !it.part) {
      const k = from.stories.findIndex((_, i) => it.z < RP.storyZ(from, i + 1) - 0.2), st = from.stories[k < 0 ? from.stories.length - 1 : k];
      id = st.rooms.find(r => RP.inPoly([it.x, it.y], r.pts))?.id || null;
    }
    if (!id) continue;                               // (put out of the rooms by hand: it stays)
    if (!now.has(id)) { out.drop.push(it.uid); continue; }
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(it);
  }
  for (const [id, list] of groups) {
    const a = old.get(id)?.get() || null, b = now.get(id).get();
    if (!b) { out.drop.push(...list.map(i => i.uid)); continue; }
    const same = (s) => JSON.stringify({ ...s, top: 0, space: { ...s.space, type: '' } });
    if (a && same(a) === same(b)) {
      // (the floor of the story may have more tiles one over the other now: the rugs stay over them)
      if (Math.abs(a.top - b.top) > 1e-4) for (const it of list) if (kindOf(it.model)?.pool === 'rug' && it.z < a.top + 0.05) out.move.set(it.uid, { x: it.x, y: it.y, z: Math.round(rugZ(it, a, b) * 1e4) / 1e4, rz: it.rz || 0 });
      continue;
    }
    await refitRoom(a, b, list, env, out);
  }
  return out;
}

// The height of a rug on the floor b, from the one it has on the floor a (one put there by an older version was under the highest tiles)
const rugZ = (it, a, b) => b.top + it.z - (it.z >= a.top - 1e-3 ? a.top : a.up);

async function refitRoom(a, b, items, env, out) {
  const src = a || b, W0 = wallsOf(src.space).walls, W1 = wallsOf(b.space).walls, poly = b.space.poly, big = Math.sqrt(Math.abs(RP.area(poly)));
  // ---------------------------------------------------------------- what each piece is: { it, box, z0, z1 (from the floor), front, kind }
  const P = [];
  for (const it of items) {
    let info = await infoOf(env, it.model).catch(() => null);
    if (!info || !Number.isFinite(info.min.x)) info = { min: new THREE.Vector3(-0.25, -0.25, 0), max: new THREE.Vector3(0.25, 0.25, 0.5) };
    const rz = it.rz || 0, front = turn(...frontOf(info, 'depth', it.model), rz);
    if (Math.abs(it.rx || 0) > 0.01 || Math.abs(it.ry || 0) > 0.01) {                 // (tilted by hand: the box around it)
      const e = new THREE.Euler((it.rx || 0) * D2R, (it.ry || 0) * D2R, 0, 'ZXY'), bb = new THREE.Box3();
      for (let i = 0; i < 8; i++) bb.expandByPoint(new THREE.Vector3(i & 1 ? info.max.x : info.min.x, i & 2 ? info.max.y : info.min.y, i & 4 ? info.max.z : info.min.z).applyEuler(e));
      info = bb;
    }
    const box = boxAt(info, rz, it.x, it.y), z0 = it.z - src.up + info.min.z, z1 = it.z - src.up + info.max.z, k = kindOf(it.model);
    P.push({ it, box, c: mid(box), size: sizeOf(box), z0, z1, front, pool: k?.pool, mode: k?.mode || '', stray: !inside(boxAt(info, rz, it.x, it.y), src.space.poly, 0.3) });
  }
  const over = (p, q) => { const n = q.box.length; let s = 0; for (let i = 0; i < n; i++) { const u = q.box[i], v = q.box[(i + 1) % n]; if ((v[0] - u[0]) * (p.c[1] - u[1]) - (v[1] - u[1]) * (p.c[0] - u[0]) >= -1e-6) s++; } return s === n || s === 0; };
  for (const p of P) {
    if (p.z1 > src.height - 0.2 && p.z0 > 1.5) p.kind = 'ceil';
    else if (p.z1 < 0.1 && p.z0 > -0.2) p.kind = 'rug';
    else if (p.z0 < 0.15) p.kind = 'floor';
    else if (p.mode === 'hang' && wallFor(p, 0.1)) p.kind = 'hung';                    // (a picture over a cabinet is on the wall, not on it)
    else {
      const on = P.filter(q => q !== p && q.z0 < p.z0 - 0.05 && q.z1 > 0.15 && p.z0 < q.z1 + 0.15 && over(p, q)).sort((x, y) => y.z0 - x.z0)[0];
      if (on) { p.kind = 'on'; p.on = on; } else p.kind = p.mode === 'hang' || wallFor(p, 0.25) ? 'hung' : 'ceil';
    }
  }
  // the wall behind a piece: { w, s0, s1 (its ends along it) }
  function wallFor(p, gap) {
    let best = null, bs = Infinity;
    if (p.stray) return null;
    for (const w of W0) {
      const q = rel(p.box, w), [s0, s1] = span(q, w.u), [d0] = span(q, w.n), off = Math.abs((((angOf(p.front) - angOf(w.n)) % 90) + 135) % 90 - 45);
      if (d0 < -0.2 || d0 > gap || s1 < 0 || s0 > w.l || off > 12) continue;
      const score = Math.abs(d0) + (dot(p.front, w.n) > 0.9 ? 0 : 0.25);
      if (score < bs) { bs = score; best = { w, s0, s1 }; }
    }
    return best;
  }
  // a piece out of its room (the plan changed before without it): as if the wall it needs were right behind it
  const ownWall = (p) => { const n = p.front, u = [n[1], -n[0]], [s0, s1] = span(p.box, u), [d0] = span(p.box, n), g = p.kind === 'hung' ? 0.02 : 0.04; return { w: { a: [u[0] * s0 + n[0] * (d0 - g), u[1] * s0 + n[1] * (d0 - g)], l: s1 - s0, u, n, none: true }, s0: 0, s1: s1 - s0 }; };

  // ---------------------------------------------------------------- what goes together
  // a unit: a piece with everything on it, always as one
  const units = P.filter(p => p.kind !== 'on').map((p, i) => ({ i, p, kind: p.kind, all: [p] }));
  const unitOf = (p) => { let q = p; for (let g = 0; q.on && g < 20; g++) q = q.on; return units.find(u => u.p === q); };
  for (const p of P) if (p.kind === 'on') { const u = unitOf(p); if (u) u.all.push(p); else units.push({ i: units.length, p, kind: 'ceil', all: [p] }); }
  for (const u of units) if (u.kind === 'floor' || u.kind === 'hung') u.at = wallFor(u.p, u.kind === 'hung' ? 0.25 : 0.35) || (u.p.stray && (u.kind === 'hung' || u.p.mode === 'wall' || u.p.mode === 'corner') ? ownWall(u.p) : null);
  // a group: { main: [units], kids: [units that go with them], w, s0, s1 (against a wall) }
  const groups = [], gOf = new Map(), join = (g, u) => { g.kids.push(u); gOf.set(u, g); };
  const floor = units.filter(u => u.kind === 'floor').sort((x, y) => y.p.size - x.p.size);
  for (const w of new Set(floor.filter(u => u.at).map(u => u.at.w))) {
    let g = null;
    for (const u of floor.filter(x => x.at?.w === w).sort((x, y) => x.at.s0 - y.at.s0)) {
      if (g && u.at.s0 < g.s1 + 0.15) { g.main.push(u); g.s1 = Math.max(g.s1, u.at.s1); } else groups.push(g = { main: [u], kids: [], w, s0: u.at.s0, s1: u.at.s1 });
      gOf.set(u, g);
    }
  }
  for (const u of floor.filter(x => !x.at)) {
    // before a piece that is against a wall (the chair of a desk, the table before a couch), or beside a bigger one of the middle (the chairs of a table)
    let host = null, bd = Infinity;
    for (const v of floor) {
      if (v === u || !gOf.has(v)) continue;
      let d;
      if (v.at) {
        const q = rel(u.p.box, v.at.w), c = dot([u.p.c[0] - v.at.w.a[0], u.p.c[1] - v.at.w.a[1]], v.at.w.u), [d0] = span(q, v.at.w.n), [, d1] = span(rel(v.p.box, v.at.w), v.at.w.n);
        if (c < v.at.s0 - 0.35 || c > v.at.s1 + 0.35 || d0 > d1 + 0.75) continue;
        d = Math.max(0, d0 - d1) + Math.abs(c - (v.at.s0 + v.at.s1) / 2);
      } else if (v.p.size >= u.p.size && hit(u.p.box, v.p.box, 0.45)) d = RP.dist(u.p.c, v.p.c) - Math.sqrt(v.p.size) / 2;
      else continue;
      if (d < bd) { bd = d; host = v; }
    }
    if (host) join(gOf.get(host), u); else { const g = { main: [u], kids: [] }; groups.push(g); gOf.set(u, g); }
  }
  for (const u of units.filter(x => x.kind === 'hung' && x.at)) {
    const c = (u.at.s0 + u.at.s1) / 2, host = u.at.w.none ? null : floor.filter(v => v.at?.w === u.at.w && c > v.at.s0 - 0.05 && c < v.at.s1 + 0.05).sort((x, y) => Math.abs(c - (x.at.s0 + x.at.s1) / 2) - Math.abs(c - (y.at.s0 + y.at.s1) / 2))[0];
    if (host) join(gOf.get(host), u); else groups.push({ main: [u], kids: [], w: u.at.w, s0: u.at.s0, s1: u.at.s1, hung: true });
  }
  for (const u of units.filter(x => x.kind === 'rug')) {
    const host = floor.filter(v => !v.at && hit(u.p.box, v.p.box)).sort((x, y) => RP.dist(u.p.c, x.p.c) - RP.dist(u.p.c, y.p.c))[0];
    if (host) join(gOf.get(host), u); else groups.push({ main: [u], kids: [], free: true });
  }
  for (const u of units.filter(x => x.kind === 'ceil' || (x.kind === 'hung' && !x.at))) groups.push({ main: [u], kids: [], free: true });
  const wide = (g) => g.main.reduce((s, u) => s + u.p.size, 0);

  // ---------------------------------------------------------------- whether a unit fits at a place
  const need = (u) => (u.at && u.kind === 'floor' ? (REACH[u.p.pool] ?? 0.45) * 0.5 : 0);
  const solids = (u, T) => u.all.map(p => ({ box: p.box.map(q => movePt(T, q)), z0: p.z0, z1: p.z1 }));
  const frontAt = (u, T) => { const m = need(u); return m > 0 ? before(u.p.box.map(q => movePt(T, q)), turn(u.at.w.n[0], u.at.w.n[1], T.ang), m) : null; };
  const touch = (x, y, m) => x.some(s => y.some(q => s.z0 < q.z1 - 0.02 && q.z0 < s.z1 - 0.02 && hit(s.box, q.box, m)));
  const NONE = { ang: 0, from: [0, 0], to: [0, 0] };
  // what already was against the rules (put so by hand): it can stay so
  const sets = () => new Map(units.map(u => [u, new Set()])), was = sets(), near = sets(), close = sets(), S0 = new Map(units.map(u => [u, solids(u, NONE)])), F0 = new Map(units.map(u => [u, frontAt(u, NONE)]));
  const solid = (u) => u.kind === 'floor' || u.kind === 'hung';
  for (const u of units) {
    const w = was.get(u), s = S0.get(u);
    if (src.space.keep.some(k => hit(s[0].box, k))) w.add('keep');
    if (!s.every(q => inside(q.box, src.space.poly, 0.03))) w.add('poly');
    if (src.space.windows.some(q => s[0].z1 > q.z0 + 0.05 && s[0].z0 < q.z1 && hit(s[0].box, q.poly))) w.add('win');
    if (F0.get(u) && (!inside(F0.get(u), src.space.poly, 0.03) || units.some(v => v !== u && v.kind === 'floor' && hit(F0.get(u), S0.get(v)[0].box)))) w.add('front');
    if (solid(u)) for (const v of units) {
      if (v === u || !solid(v)) continue;
      if (touch(s, S0.get(v), -0.02)) w.add(v);                                       // one in the other (the chair of a desk): so they stay, together
      else if (touch(s, S0.get(v), 0.1)) near.get(u).add(v);
      if ((F0.get(v) && u.kind === 'floor' && hit(s[0].box, F0.get(v))) || (F0.get(u) && v.kind === 'floor' && hit(S0.get(v)[0].box, F0.get(u)))) close.get(u).add(v);
    }
  }
  const placed = [];                                 // { u, T, s (its solids), front, g }
  const fits = (u, T, g, more = []) => {
    const s = solids(u, T), ok = was.get(u), same = still(T);
    if (u.kind === 'ceil') return inside(s[0].box, poly, 0.05) && !placed.some(q => solid(q.u) && touch(s, q.s, 0));
    if (!inside(s[0].box, poly, u.kind === 'rug' ? 0.05 : 0.01)) return false;
    if (u.kind === 'rug') return true;
    if (s.length > 1 && !ok.has('poly') && !s.every(q => inside(q.box, poly, 0.03))) return false;
    if (b.space.keep.some(k => hit(s[0].box, k)) && !(same && ok.has('keep'))) return false;
    if (b.space.windows.some(q => s[0].z1 > q.z0 + 0.05 && s[0].z0 < q.z1 && hit(s[0].box, q.poly)) && !(same && ok.has('win'))) return false;
    if (u.kind === 'hung' && s[0].z1 > b.height - 0.05) return false;
    const fr = frontAt(u, T), all = more.length ? [...placed, ...more] : placed;
    for (const q of all) {
      if (!solid(q.u)) continue;
      const both = q.g === g, move = q.T === T || (same && still(q.T));
      if (!(ok.has(q.u) && (both || move)) && touch(s, q.s, both || move || near.get(u).has(q.u) ? 0 : u.kind !== q.u.kind ? 0.1 : 0.03)) return false;
      if (!both && !(move && close.get(u).has(q.u)) && u.kind === 'floor' && q.u.kind === 'floor' && ((q.front && hit(s[0].box, q.front)) || (fr && !ok.has('front') && hit(fr, q.s[0].box)))) return false;
    }
    return !fr || ok.has('front') || inside(fr, poly, 0.03);
  };
  // the group with T: { units that fit [{ u, T }], out: the others }, or null when one of the main ones does not
  const attempt = (g, T) => {
    const got = [];
    for (const u of g.main) { if (!fits(u, T, g, got)) return null; got.push({ u, T, s: solids(u, T), front: frontAt(u, T), g }); }
    const lost = [];
    for (const u of g.kids) {
      let t = null;
      const c = movePt(T, u.p.c), n = u.kind === 'floor' && g.w ? turn(g.w.n[0], g.w.n[1], T.ang) : null;
      // (a table before a couch or a chair of the desk can be a little nearer, or a little to a side)
      for (const [d, e] of n ? [[0, 0], [-0.1, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [-0.1, 0.4], [-0.1, -0.4]] : [[0, 0]]) {
        const x = d || e ? { ang: T.ang, from: u.p.c, to: [c[0] + n[0] * d - n[1] * e, c[1] + n[1] * d + n[0] * e] } : T;
        if (fits(u, x, g, got)) { t = x; break; }
      }
      if (t) got.push({ u, T: t, s: solids(u, t), front: null, g }); else lost.push(u);
    }
    return { got, lost };
  };

  // ---------------------------------------------------------------- where each group goes
  const alike = src.space.poly.length === poly.length && W0.length === W1.length && W0.every((w, i) => dot(w.n, W1[i].n) > 0.6);
  const cost = (w, v) => {
    const c = [v.a[0] + v.u[0] * v.l / 2, v.a[1] + v.u[1] * v.l / 2], m = w.none ? c : [w.a[0] + w.u[0] * w.l / 2, w.a[1] + w.u[1] * w.l / 2];
    return (1 - dot(w.n, v.n)) * big * 1.5 + RP.dist(c, m) * 0.5 + (v.l < 0.8 ? big : 0) + (alike && W0.indexOf(w) === W1.indexOf(v) && !w.none ? -big : 0);
  };
  const wallSpots = function* (g) {
    const len = g.s1 - g.s0, end = g.hung ? 0.1 : 0.02;
    const list = W1.filter(v => v.l > len + 0.02 && (!g.hung || v.real)).sort((x, y) => cost(g.w, x) - cost(g.w, y));
    for (const v of list) {
      const free = v.l - len, room0 = g.w.l - g.s1, ang = angOf(v.n) - angOf(g.w.n), P0 = [g.w.a[0] + g.w.u[0] * g.s0, g.w.a[1] + g.w.u[1] * g.s0];
      const at = (s) => ({ ang: Math.abs(ang) < 1e-4 ? 0 : ang, from: P0, to: [v.a[0] + v.u[0] * s, v.a[1] + v.u[1] * s] });
      const same = Math.abs(v.l - g.w.l) < 0.01 && RP.dist(v.a, g.w.a) < 0.01 && !at(0).ang;
      // in the corner: it stays in it; else as far along the wall as it was
      const s = same ? g.s0 : g.w.none ? free / 2 : g.s0 <= 0.3 && g.s0 <= room0 ? g.s0 : room0 <= 0.3 ? free - room0 : free * Math.max(0, Math.min(1, g.s0 / Math.max(0.01, g.s0 + room0)));
      const lo = Math.min(end, free / 2), hi = free - lo, s1 = same ? s : Math.max(lo, Math.min(hi, s));
      yield at(s1);
      for (let d = 0.12; d < free; d += 0.12) { if (s1 + d <= hi) yield at(s1 + d); if (s1 - d >= lo) yield at(s1 - d); }
    }
  };
  const c0 = src.space.core, c1 = b.space.core;
  // from the middle of the old room to the one of the new one (its biggest rectangle: turned as little as it can be)
  let tilt = (((c1.ang - c0.ang) / D2R) % 90 + 135) % 90 - 45;
  if (Math.abs(tilt) < 1e-4) tilt = 0;
  const swap = Math.abs(Math.sin(c1.ang - c0.ang - tilt * D2R)) > 0.5, kx = (swap ? c1.d : c1.w) / c0.w, ky = (swap ? c1.w : c1.d) / c0.d;
  const across = (p) => { const q = turn(p[0] - c0.x, p[1] - c0.y, -c0.ang / D2R), r = turn(q[0] * kx, q[1] * ky, c0.ang / D2R + tilt); return [c1.x + r[0], c1.y + r[1]]; };
  const freeSpots = function* (g) {
    const c = g.main[0].p.stray ? [c1.x, c1.y] : across(g.main[0].p.c), at = (p, ang) => ({ ang, from: g.main[0].p.c, to: p });
    yield at(c, tilt);
    const far = Math.max(c1.w, c1.d);
    for (let r = 0.25; r < far; r += 0.25) {
      const n = Math.max(8, Math.round(r * 2 * Math.PI / 0.4));
      for (let i = 0; i < n; i++) { const p = [c[0] + Math.cos(i / n * 2 * Math.PI) * r, c[1] + Math.sin(i / n * 2 * Math.PI) * r]; if (RP.inPoly(p, poly)) { yield at(p, tilt); if (r <= 2) yield at(p, tilt + 90); } }
    }
  };
  const spots = (g) => (g.w ? wallSpots(g) : freeSpots(g));
  const keep = (r) => placed.push(...r.got);
  const settle = (list) => {
    // the ones that fit where they should be, the biggest first; then the others look for a place
    const wait = [];
    for (const g of list) { const T = spots(g).next().value, r = T && attempt(g, T); if (r && !r.lost.length) keep(r); else wait.push(g); }
    for (let i = 0; i < wait.length; i++) {
      const g = wait[i];
      let best = null, n = 0;
      for (const T of spots(g)) {
        const r = attempt(g, T);
        if (r && (!best || r.lost.length < best.lost.length)) best = r;
        if (best && !best.lost.length) break;
        if (best && ++n > 40) break;                 // (nearer matters more than one little thing more)
      }
      if (best) { keep(best); late.push(...best.lost); continue; }
      if (g.main.length > 1) {                       // side by side they do not fit anymore: each one on its own, with what is nearest to it
        const own = g.main.slice().sort((x, y) => y.p.size - x.p.size).map(u => ({ main: [u], kids: [], w: g.w, s0: u.at.s0, s1: u.at.s1 }));
        for (const u of g.kids) own.slice().sort((x, y) => RP.dist(u.p.c, x.main[0].p.c) - RP.dist(u.p.c, y.main[0].p.c))[0].kids.push(u);
        wait.push(...own);
      } else late.push(...g.kids);
    }
  };
  const late = [];                                   // what went with a piece that has no place, or has none beside it anymore
  settle(groups.filter(g => !g.hung && !g.free).sort((x, y) => wide(y) - wide(x)));
  settle([...groups.filter(g => g.hung), ...late.splice(0).filter(u => u.kind === 'hung').map(u => ({ main: [u], kids: [], w: u.at.w, s0: u.at.s0, s1: u.at.s1, hung: true }))].sort((x, y) => wide(y) - wide(x)));
  settle(groups.filter(g => g.free));

  // ---------------------------------------------------------------- the pieces that changed place, and the ones without one
  const done = new Map();
  for (const q of placed) for (const p of q.u.all) done.set(p, q.T);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  for (const p of P) {
    const T = done.get(p), it = p.it;
    if (!T) { out.drop.push(it.uid); continue; }
    const z = p.kind === 'ceil' && p.z1 > src.height - 0.2 ? it.z - src.up - src.height + b.up + b.height : p.kind === 'rug' && p.pool === 'rug' ? rugZ(it, src, b) : it.z - src.up + b.up;
    if (still(T) && Math.abs(z - it.z) < 1e-4) continue;
    const [x, y] = movePt(T, [it.x, it.y]);
    out.move.set(it.uid, { x: r4(x), y: r4(y), z: r4(z), rz: Math.round(((((it.rz || 0) + T.ang) % 360 + 360) % 360) * 1e3) / 1e3 });
  }
}
