// SPDX-License-Identifier: MPL-2.0
// Movement in several stages: an object that goes through a list of stops by itself. Each stop has a place, a turn, the speed of the way to it and
// the time the object waits there. It goes round (cycle: A, B, C, A), back and forth (A, B, C, B, A) or once each time something starts it (A to C,
// then C to A). Areas start it, stop it or send it to a stop.
// A route: o.move = { stops: [{ x, y, z, rx, ry, rz, speed, turn, wait }], repeat, start, group }. stops[0] is the object's own place (only its
// speed, turn and wait are kept: the place is the object's); speed (m/s) is that of the way to the stop, turn (°/s) is used when that way only
// turns; wait (ms) is how long it stays there. stops[0].speed is the way back to the start in a cycle. group: the other objects of its group go with it.
// The old movement (o.move = { targetX, targetY, targetZ, speed, targetRx, targetRy, targetRz }: one MoveObject from the object's place) stays as
// it was, so an old project opens, saves and exports the same: it is shown as two stops and becomes a route when it is changed.
// Shared by the editor (panel, timeline, test), the Pawn export and import, the test server and the Singleplayer mod (formats/cleoRoutes.js).
import * as THREE from 'three';

export const REPEATS = ['cycle', 'pingpong', 'once'];
export const STARTS = ['load', 'trigger'];
export const ROUTE_OPS = ['start', 'stop', 'next', 'goto'];
export const MAX_STOPS = 32;
export const SPLIT_DEG = 90;          // a way that turns more than this on an axis goes in steps (each axis turns in a straight line)
export const MOVE_MIN = 0.01;         // m: a way shorter than this only turns (its time comes from the turn speed)
export const FAST = 15;               // m/s: faster than this, a big object hits the players in the way (Diagnosis)
export const TURN_FAST = 360;         // °/s
const MIN_SPEED = 0.01, MIN_TURN = 0.1;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const POSE = ['x', 'y', 'z', 'rx', 'ry', 'rz'], ROT = ['rx', 'ry', 'rz'];

export const isRoute = (o) => !!o?.move && Array.isArray(o.move.stops);
export const isOldMove = (o) => !!o?.move && !Array.isArray(o.move.stops);
const num = (v, d, lo, hi) => { const x = +v; return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
const r4 = (v) => Math.round(v * 10000) / 10000;
const clone = (v) => JSON.parse(JSON.stringify(v));
export const poseOf = (p) => ({ x: +p.x || 0, y: +p.y || 0, z: +p.z || 0, rx: +p.rx || 0, ry: +p.ry || 0, rz: +p.rz || 0 });
export const lerpPose = (a, b, f) => Object.fromEntries(POSE.map(k => [k, a[k] + (b[k] - a[k]) * f]));
// The same angle as `to` (in turns of 360) nearest to `from`: the short way round
export const shortTo = (from, to) => from + ((((to - from) % 360) + 540) % 360 - 180);

// ---------------------------------------------------------------------------  the data
export function normalizeStop(s, k) {
  s = s && typeof s === 'object' ? s : {};
  const out = { speed: r4(num(s.speed, 3, 0, 200)), turn: r4(num(s.turn, 45, 0, 3600)), wait: Math.round(num(s.wait, 0, 0, 600000)) };
  if (k > 0) for (const a of POSE) out[a] = r4(num(s[a], 0, a.startsWith('r') ? -36000 : -100000, a.startsWith('r') ? 36000 : 100000));
  return out;
}
export function normalizeRoute(m) {
  const stops = (Array.isArray(m?.stops) ? m.stops : []).slice(0, MAX_STOPS).map(normalizeStop);
  if (!stops.length) stops.push(normalizeStop({}, 0));
  return {
    stops,
    repeat: REPEATS.includes(m.repeat) ? m.repeat : 'pingpong',
    start: STARTS.includes(m.start) ? m.start : 'load',
    group: !!m.group,
    ...(m.comment ? { comment: String(m.comment) } : {}),
  };
}

// What a movement does: { repeat, start } (the old one: once when the map loads in the Multiplayer, back and forth in the Singleplayer)
export const routeMode = (o, mode) => (isRoute(o) ? { repeat: o.move.repeat, start: o.move.start } : { repeat: mode === 'sp' ? 'pingpong' : 'once', start: 'load' });

// The stops with their places (the first one is the object's). The old movement turns only in the Multiplayer (the Singleplayer one slides)
export function routeStops(o, mode) {
  const m = o?.move;
  if (!m) return [];
  const home = poseOf(o);
  if (!isRoute(o)) {
    const rot = (v, own) => (v === undefined || v === -1000 || mode === 'sp' ? own : +v || 0);
    const sp = Math.max(MIN_SPEED, +m.speed || 3);
    return [{ ...home, speed: sp, turn: 45, wait: 0 },
      { x: +m.targetX || 0, y: +m.targetY || 0, z: +m.targetZ || 0, rx: rot(m.targetRx, home.rx), ry: rot(m.targetRy, home.ry), rz: rot(m.targetRz, home.rz), speed: sp, turn: 45, wait: 0 }];
  }
  return m.stops.map((s, k) => (k ? { ...s } : { ...s, ...home }));
}

// A new route: from the object's place to 5 m beside it, back and forth
export function newRoute(o) {
  return normalizeRoute({ stops: [{ speed: 3, turn: 45, wait: 2000 }, { ...poseOf(o), x: (+o.x || 0) + 5, speed: 3, turn: 45, wait: 2000 }], repeat: 'pingpong', start: 'load' });
}
// The old movement as a route that does the same (it becomes one when the panel changes it)
export function toRoute(o, mode) {
  if (isRoute(o)) return clone(o.move);
  const st = routeStops(o, mode), how = routeMode(o, mode);
  return normalizeRoute({ stops: st, ...how, ...(o.move?.comment ? { comment: o.move.comment } : {}) });
}

// What an item points to goes with it when a transform of the map (Matrix4) moves it, turned by `turn` degrees around Z: its stops, and the open place of a gate
export function moveTargets(o, m, turn = 0) {
  const at = (q) => { const v = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(m); return { x: v.x, y: v.y, z: v.z }; }, g = o?.gate;
  moveRouteBy(o, at, turn);
  if (!g) return;
  const p = at({ x: g.ox, y: g.oy, z: g.oz });
  Object.assign(g, { ox: r4(p.x), oy: r4(p.y), oz: r4(p.z), ...(turn && Number.isFinite(g.orz) ? { orz: r4((((g.orz + turn) % 360) + 360) % 360) } : {}) });
}

// Every place of a route moved by `at` ({ x, y, z } -> { x, y, z }) and turned by `turn` degrees around Z: the selection moved, a prefab placed,
// items pasted. The old movement moves its target the same way
export function moveRouteBy(o, at, turn = 0) {
  const m = o?.move;
  if (!m) return;
  if (!isRoute(o)) {
    const p = at({ x: +m.targetX || 0, y: +m.targetY || 0, z: +m.targetZ || 0 });
    Object.assign(m, { targetX: r4(p.x), targetY: r4(p.y), targetZ: r4(p.z) });
    if (turn && Number.isFinite(m.targetRz) && m.targetRz !== -1000) m.targetRz = r4(m.targetRz + turn);
    return;
  }
  m.stops.forEach((s, k) => {
    if (!k) return;
    const p = at({ x: s.x, y: s.y, z: s.z });
    Object.assign(s, { x: r4(p.x), y: r4(p.y), z: r4(p.z) });
    if (turn) s.rz = r4(s.rz + turn);
  });
}

// ---------------------------------------------------------------------------  the way
// The time of a way (s): its length at its speed, or (a way that only turns) its largest turn at its turn speed
export function legTime(a, b, seg) {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (d >= MOVE_MIN) return d / Math.max(+seg.speed || 0, MIN_SPEED);
  const ang = Math.max(...ROT.map(k => Math.abs(b[k] - a[k])));
  return ang < 0.01 ? 0 : ang / Math.max(+seg.turn || 0, MIN_TURN);
}
// The points the object goes through: the stops and, between two of them, the steps of a turn larger than SPLIT_DEG on an axis.
// Each point: its pose, stop (the number of the stop, -1 for a step), wait (ms), time (s of the way from the point before).
// A cycle ends with the start again, its turn the short way from the last stop (M: the last point; there it is the start again)
export function routeTrack(o, mode) {
  const st = routeStops(o, mode), how = routeMode(o, mode);
  const pts = st.length ? [{ ...poseOf(st[0]), stop: 0, wait: st[0].wait, time: 0 }] : [];
  const leg = (a, b, seg, stop) => {
    const n = Math.max(1, Math.ceil(Math.max(...ROT.map(k => Math.abs(b[k] - a[k]))) / SPLIT_DEG - 1e-6));
    const time = legTime(a, b, seg);
    for (let j = 1; j <= n; j++) pts.push({ ...lerpPose(a, b, j / n), stop: j === n ? stop : -1, wait: j === n ? seg.wait : 0, time: time / n });
  };
  for (let k = 1; k < st.length; k++) leg(poseOf(st[k - 1]), poseOf(st[k]), st[k], k);
  if (how.repeat === 'cycle' && st.length > 1) {
    const a = poseOf(st[st.length - 1]), h = poseOf(st[0]);
    leg(a, { ...h, rx: shortTo(a.rx, h.rx), ry: shortTo(a.ry, h.ry), rz: shortTo(a.rz, h.rz) }, st[0], 0);
  }
  return { pts, M: Math.max(0, pts.length - 1), ...how };
}

// The run as the timeline shows it: from the start, what the object does when nothing stops it (a cycle, a trip there and back, or the trip once
// and then back: two starts). items: { kind: 'move', a, b (points) | 'wait', p, t0, dur (s) }; trigger: the time of the second start (once)
export function routeTimeline(o, mode) {
  const tr = routeTrack(o, mode), { pts, M } = tr, items = [];
  let t = 0, trigger = -1;
  const move = (a, b) => { const d = pts[Math.max(a, b)].time; items.push({ kind: 'move', a, b, t0: t, dur: d }); t += d; };
  const wait = (p) => { const w = pts[p].wait / 1000; if (w > 0) { items.push({ kind: 'wait', p, t0: t, dur: w }); t += w; } };
  if (M > 0) {
    for (let p = 1; p <= M; p++) { move(p - 1, p); if (pts[p].stop >= 0 && (tr.repeat !== 'once' || p < M)) wait(p); }
    if (tr.repeat !== 'cycle') {
      if (tr.repeat === 'once') trigger = t;
      for (let p = M - 1; p >= 0; p--) { move(p + 1, p); if (pts[p].stop >= 0 && (tr.repeat !== 'once' || p > 0)) wait(p); }
    }
  }
  return { ...tr, items, total: t, trigger };
}
// The pose at the time t (s) of the timeline
export function poseAtTime(tl, t) {
  const { pts, items, total } = tl;
  if (!items.length) return poseOf(pts[0] || {});
  t = Math.max(0, Math.min(total, t));
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (t > it.t0 + it.dur && i < items.length - 1) continue;
    if (it.kind === 'wait') return poseOf(pts[it.p]);
    return lerpPose(pts[it.a], pts[it.b], it.dur > 0 ? Math.min(1, Math.max(0, (t - it.t0) / it.dur)) : 1);
  }
  return poseOf(pts[0]);
}
// The ways between the stops as the panel shows them: { from, to (stops), time (s), speed (m/s, 0: it only turns), turn (largest °/s) }
export function routeLegs(o, mode) {
  const st = routeStops(o, mode), how = routeMode(o, mode), out = [];
  const add = (a, b, seg, from, to, closing = false) => {
    const pa = poseOf(a), pb = poseOf(b);
    if (closing) for (const k of ROT) pb[k] = shortTo(pa[k], pb[k]);
    const time = legTime(pa, pb, seg), d = Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
    const ang = Math.max(...ROT.map(k => Math.abs(pb[k] - pa[k])));
    const axes = ROT.filter(k => Math.abs(pb[k] - pa[k]) > SPLIT_DEG).length;
    out.push({ from, to, time, dist: d, speed: d >= MOVE_MIN && time > 0 ? d / time : 0, turn: time > 0 ? ang / time : 0, angle: ang, axes });
  };
  for (let k = 1; k < st.length; k++) add(st[k - 1], st[k], st[k], k - 1, k);
  if (how.repeat === 'cycle' && st.length > 1) add(st[st.length - 1], st[0], st[0], st.length - 1, 0, true);
  return out;
}

// ---------------------------------------------------------------------------  the run (editor test; the same rules as the Pawn and CLEO ones)
// at: the point it is at (or left); to: the point it goes to (-1: still); dir: the way along the points; run: it goes on by itself; goal: the point
// it was sent to (-1: none). A step of a big turn never stops; at a stop it waits and goes on while it runs, or stays
export class RouteRunner {
  constructor(o, mode, { started } = {}) {
    this.tr = routeTrack(o, mode);
    this.at = 0; this.to = -1; this.dir = 1; this.goal = -1; this.f = 0; this.dur = 0; this.waitLeft = 0; this.waiting = false;
    this.run = started ?? this.tr.start === 'load';
    if (this.run) this.next();
  }
  get moving() { return this.to >= 0; }
  pose() { const p = this.tr.pts; return this.to >= 0 ? lerpPose(p[this.at], p[this.to], this.f) : poseOf(p[this.at]); }
  go(p) { this.to = p; this.f = 0; this.waiting = false; this.dur = this.tr.pts[Math.max(this.at, p)].time; }
  next() {
    const M = this.tr.M;
    let p = this.at + this.dir;
    if (p < 0 || p > M) { this.dir = -this.dir; p = this.at + this.dir; }
    if (p >= 0 && p <= M && M > 0) this.go(p);
  }
  tick(dt) {
    for (let guard = 0; dt > 0 && guard < 256; guard++) {
      if (this.to >= 0) {
        const left = (1 - this.f) * this.dur;
        if (dt >= left) { dt -= left; this.arrive(); } else { this.f += dt / this.dur; dt = 0; }
      } else if (this.waiting) {
        if (dt >= this.waitLeft) { dt -= this.waitLeft; this.waiting = false; if (this.run) this.next(); } else { this.waitLeft -= dt; dt = 0; }
      } else break;
    }
  }
  arrive() {
    const { pts, M, repeat } = this.tr;
    let p = this.to;
    this.to = -1; this.f = 0;
    if (repeat === 'cycle' && p === M) p = 0;
    this.at = p;
    if (pts[p].stop < 0 || (this.goal >= 0 && this.goal !== p)) return this.next();
    if (this.goal >= 0) { this.goal = -1; return; }
    if (!this.run) return;
    if (repeat === 'once' && p === (this.dir > 0 ? M : 0)) { this.run = false; this.dir = -this.dir; return; }
    if (pts[p].wait > 0) { this.waiting = true; this.waitLeft = pts[p].wait / 1000; } else this.next();
  }
  // op: start, stop (at the next stop), next (the next stop), goto (the stop `stop`)
  op(op, stop = 0) {
    const { pts, M, repeat } = this.tr;
    if (op === 'stop') { this.run = false; this.goal = -1; this.waiting = false; return; }
    if (this.to >= 0 || M === 0) return;
    this.waiting = false;
    if (op === 'start') {
      this.run = true; this.goal = -1;
      if (repeat === 'once') this.dir = this.at >= M ? -1 : this.at <= 0 ? 1 : this.dir;
      this.next();
      return;
    }
    let g = this.at;
    if (op === 'next') {
      if (repeat === 'cycle') { do g++; while (g < M && pts[g].stop < 0); if (g >= M) g = 0; }
      else { let d = this.dir; do { g += d; if (g < 0 || g > M) { d = -d; g = this.at + d; } } while (pts[g].stop < 0); }
    } else {
      g = pts.findIndex(p => p.stop === stop);
      if (g < 0) return;
    }
    if (g === this.at) return;
    this.run = false; this.goal = g;
    if (repeat !== 'cycle') this.dir = g > this.at ? 1 : -1;
    this.next();
  }
}

// ---------------------------------------------------------------------------  the group that goes with it
// The other objects of the object's group (when the route takes its group): not attached, not moving by themselves
export function groupMembers(project, o) {
  if (!isRoute(o) || !o.move.group || !o.group?.id) return [];
  return (project.objects || []).filter(x => x !== o && x.group?.id === o.group.id && !x.attach && !x.move && !x.gate);
}
const quatOf = (p) => new THREE.Quaternion().setFromEuler(new THREE.Euler((p.rx || 0) * D2R, (p.ry || 0) * D2R, (p.rz || 0) * D2R, 'ZXY'));
// Where `x` is seen from `o`: the offsets of an object attached to it (AttachObjectToObject)
export function offsetsFrom(o, x) {
  const inv = quatOf(o).invert();
  const p = new THREE.Vector3(x.x - o.x, x.y - o.y, x.z - o.z).applyQuaternion(inv);
  const e = new THREE.Euler().setFromQuaternion(inv.multiply(quatOf(x)), 'ZXY');
  return { ox: r4(p.x), oy: r4(p.y), oz: r4(p.z), rx: r4(e.x * R2D), ry: r4(e.y * R2D), rz: r4(e.z * R2D) };
}
// The other way round: the place in the world of what is attached to o with these offsets
export function placeFrom(o, a) {
  const q = quatOf(o), p = new THREE.Vector3(+a.ox || 0, +a.oy || 0, +a.oz || 0).applyQuaternion(q), own = quatOf({ rx: +a.rx || 0, ry: +a.ry || 0, rz: +a.rz || 0 });
  const e = new THREE.Euler().setFromQuaternion(a.type === 'vehicle' || a.syncRot !== 0 ? q.multiply(own) : own, 'ZXY');
  return { x: r4(o.x + p.x), y: r4(o.y + p.y), z: r4(o.z + p.z), rx: r4(e.x * R2D), ry: r4(e.y * R2D), rz: r4(e.z * R2D) };
}
// The objects that go with a route of their group, as attachments: uid -> { to, type, ox, oy, oz, rx, ry, rz, syncRot } (the first route claims an object)
export function groupAttachments(project) {
  const out = new Map();
  for (const o of project.objects || []) {
    if (o.attach) continue;
    for (const x of groupMembers(project, o)) if (!out.has(x.uid)) out.set(x.uid, { to: o.uid, type: 'object', ...offsetsFrom(o, x), syncRot: 1 });
  }
  return out;
}
// The world place of an object attached with `off` to a host at `pose`
export function placeOn(pose, off) {
  const q = quatOf(pose);
  const p = new THREE.Vector3(off.ox, off.oy, off.oz).applyQuaternion(q);
  return { position: new THREE.Vector3(pose.x + p.x, pose.y + p.y, pose.z + p.z), quaternion: q.multiply(quatOf(off)) };
}
export const quatOfPose = quatOf;

// ---------------------------------------------------------------------------  Pawn
export const routeIdent = (id) => `Route_${id}`;
export const routeVar = (id, k) => `${routeIdent(id)}_Obj[${k}]`;
export const ROUTE_OP_CODE = { start: 0, stop: 1, next: 2, goto: 3 };

// MoveObject turns an object only while it moves, so a way (or a gate) that only turns goes up or down a little in the time of the turn: from
// 1 mm to 10 cm, more for slow turns high up. With a step too small for each server tick (float precision), open.mp and SA-MP 0.3.7 end the
// move late or early (1 mm in 9 s at z 27: 13% late; 1 mm in 2 s at z 150: it never ends), as the SA-MP ferris wheel filterscript does with
// 5 cm. ms: the time of the turn; z: the height. The same numbers in the Pawn of routePawn and in samapstudio.pwn (routes and gates)
export const TURN_LIFT = { perMs: 0.00000006, add: 10, min: 0.001, max: 0.1 };
export const turnLift = (ms, z) => Math.min(TURN_LIFT.max, Math.max(TURN_LIFT.min, ms * (Math.abs(z) + TURN_LIFT.add) * TURN_LIFT.perMs));

// The route system of the export. routes: the objects with a route, in export order; id: the map name for the identifiers; dynamic: Streamer
// objects; server: for each route, true when it is a server object even with the Streamer (a NPC surfs on it); center: subtracted from the
// places (relative export); fmt: number formatting; tr: the comments in the language of the Pawn.
// The end of each way comes in OnObjectMoved / OnDynamicObjectMoved, which sends the object on; only the wait at a stop is a timer.
// A way that only turns goes up or down turnLift metres (see below).
export function routePawn(routes, { id, dynamic, server = [], center = { x: 0, y: 0, z: 0 }, fmt, tr }) {
  if (!routes.length) return null;
  const R = routeIdent(id), n = routes.length;
  const mixed = dynamic && routes.some((o, k) => server[k]);
  const anySrv = !dynamic || routes.some((o, k) => server[k]), anyDyn = dynamic && routes.some((o, k) => !server[k]);
  const srv = mixed ? `_:${R}_Obj[r]` : `${R}_Obj[r]`;
  const byKind = (s, d) => (mixed ? [`if (${R}_Srv[r]) ${s}`, `else ${d}`] : [dynamic ? d : s]);
  const tracks = routes.map(o => routeTrack(o, 'mp'));
  const total = tracks.reduce((s, t) => s + t.pts.length, 0);
  const L = [];
  L.push('// ================================================================');
  L.push(`// ${tr('Objetos que se movem por etapas: passam pelas suas paradas em ciclo, indo e voltando ou uma vez a cada chamada.')}`);
  L.push('// ================================================================');
  L.push(`// ${tr('Pontos do caminho: X, Y, Z, RX, RY, RZ (as paradas e os passos de um giro grande)')}`);
  L.push(`stock const Float:${R}_Pt[${total}][6] = {`);
  const firsts = [];
  let first = 0;
  tracks.forEach((t, r) => {
    firsts.push(first);
    t.pts.forEach((p, j) => {
      const last = r === n - 1 && j === t.pts.length - 1;
      const v = [p.x - center.x, p.y - center.y, p.z - center.z, p.rx, p.ry, p.rz].map(x => fmt(r4(x)));
      L.push(`    {${v.join(', ')}}${last ? '' : ','}${j === 0 && routes[r].comment ? ` // ${routes[r].comment}` : ''}`);
    });
    first += t.pts.length;
  });
  L.push('};');
  L.push(`// ${tr('Tempo do caminho até o ponto (ms), espera nele (ms), número da parada (-1: um passo, segue sem parar)')}`);
  L.push(`stock const ${R}_PtCfg[${total}][3] = {`);
  tracks.forEach((t, r) => t.pts.forEach((p, j) => {
    const last = r === n - 1 && j === t.pts.length - 1;
    L.push(`    {${Math.round(p.time * 1000)}, ${p.stop >= 0 ? p.wait : 0}, ${p.stop}}${last ? '' : ','}`);
  }));
  L.push('};');
  L.push(`// ${tr('Primeiro ponto, último ponto, repetição (0 ciclo, 1 vai e volta, 2 uma vez a cada chamada), começa sozinho (1 = sim)')}`);
  L.push(`stock const ${R}_Cfg[${n}][4] = {`);
  tracks.forEach((t, r) => L.push(`    {${firsts[r]}, ${t.M}, ${REPEATS.indexOf(t.repeat)}, ${t.start === 'load' ? 1 : 0}}${r < n - 1 ? ',' : ''}`));
  L.push('};');
  L.push(`stock ${dynamic ? 'STREAMER_TAG_OBJECT:' : ''}${R}_Obj[${n}];`);
  L.push(`stock ${R}_At[${n}]; // ${tr('o ponto onde está')}`);
  L.push(`stock ${R}_To[${n}]; // ${tr('o ponto para onde vai (-1: parado)')}`);
  L.push(`stock ${R}_Dir[${n}]; // ${tr('o sentido (1 ou -1)')}`);
  L.push(`stock ${R}_Goal[${n}]; // ${tr('o ponto para onde foi mandado (-1: nenhum)')}`);
  L.push(`stock ${R}_Seq[${n}]; // ${tr('conta as esperas (uma espera que acabou de outro jeito não faz nada)')}`);
  L.push(`stock bool:${R}_Run[${n}]; // ${tr('segue sozinho de parada em parada')}`);
  if (mixed) L.push(`stock const bool:${R}_Srv[${n}] = {${routes.map((o, k) => (server[k] ? 'true' : 'false')).join(', ')}}; // ${tr('true: objeto do servidor (um NPC anda em cima dele)')}`);
  const decl = L.splice(0).join('\n');

  L.push(`// ${tr('Manda o objeto r para o ponto p do seu caminho (num caminho que só gira, ou quase, o objeto sobe ou desce alguns centímetros: o servidor atrasa um movimento lento demais)')}`);
  L.push(`stock ${R}_Go(r, p)`);
  L.push('{');
  L.push(`    new k = ${R}_Cfg[r][0] + p, s = ${R}_Cfg[r][0] + (p > ${R}_At[r] ? p : ${R}_At[r]);`);
  L.push('    new Float:x, Float:y, Float:z, Float:tz = ' + `${R}_Pt[k][2];`);
  for (const l of byKind(`GetObjectPos(${srv}, x, y, z);`, `GetDynamicObjectPos(${R}_Obj[r], x, y, z);`)) L.push(`    ${l}`);
  L.push(`    x -= ${R}_Pt[k][0], y -= ${R}_Pt[k][1], z -= tz;`);
  L.push(`    new t = ${R}_PtCfg[s][0];`);
  L.push('    if (t < 1) t = 1;');
  const T = TURN_LIFT, f = (x) => String(x).includes('.') ? String(x) : x + '.0';
  L.push(`    new Float:d = floatsqroot(x * x + y * y + z * z), Float:b = float(t) * (floatabs(tz) + ${f(T.add)}) * ${T.perMs.toFixed(8)};`);
  L.push(`    if (b < ${f(T.min)}) b = ${f(T.min)};`);
  L.push(`    else if (b > ${f(T.max)}) b = ${f(T.max)};`);
  L.push('    if (d < b)');
  L.push('    {');
  L.push('        new Float:up = z < b * 0.5 ? b : 0.0;');
  L.push('        tz = tz + up;');
  L.push('        d = floatsqroot(x * x + y * y + (z - up) * (z - up));');
  L.push('    }');
  L.push(`    ${R}_To[r] = p;`);
  const to = `${R}_Pt[k][0], ${R}_Pt[k][1], tz, d * 1000.0 / float(t), ${R}_Pt[k][3], ${R}_Pt[k][4], ${R}_Pt[k][5]`;
  for (const l of byKind(`MoveObject(${srv}, ${to});`, `MoveDynamicObject(${R}_Obj[r], ${to});`)) L.push(`    ${l}`);
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`// ${tr('O próximo ponto no sentido em que vai (vira nas pontas)')}`);
  L.push(`stock ${R}_Next(r)`);
  L.push('{');
  L.push(`    new p = ${R}_At[r] + ${R}_Dir[r];`);
  L.push(`    if (p < 0 || p > ${R}_Cfg[r][1])`);
  L.push('    {');
  L.push(`        ${R}_Dir[r] = -${R}_Dir[r];`);
  L.push(`        p = ${R}_At[r] + ${R}_Dir[r];`);
  L.push('    }');
  L.push(`    if (p < 0 || p > ${R}_Cfg[r][1]) return 0;`);
  L.push(`    return ${R}_Go(r, p);`);
  L.push('}');
  L.push('');
  L.push(`// ${tr('Fim de um caminho (OnObjectMoved ou OnDynamicObjectMoved): espera na parada e segue, ou fica')}`);
  L.push(`stock ${R}_Moved(${['objectid', ...(mixed ? ['bool:server'] : [])].join(', ')})`);
  L.push('{');
  L.push(`    for (new r = 0; r < sizeof(${R}_Obj); r++)`);
  L.push('    {');
  L.push(`        if (_:${R}_Obj[r] != objectid${mixed ? ` || ${R}_Srv[r] != server` : ''} || ${R}_To[r] < 0) continue;`);
  L.push(`        new p = ${R}_To[r], k = ${R}_Cfg[r][0];`);
  L.push(`        ${R}_To[r] = -1;`);
  L.push(`        if (${R}_Cfg[r][2] == 0 && p == ${R}_Cfg[r][1])`);
  L.push('        {');
  L.push(`            // ${tr('ciclo: de volta ao começo, com o giro escrito como no começo')}`);
  L.push('            p = 0;');
  for (const l of byKind(`SetObjectRot(${srv}, ${R}_Pt[k][3], ${R}_Pt[k][4], ${R}_Pt[k][5]);`, `SetDynamicObjectRot(${R}_Obj[r], ${R}_Pt[k][3], ${R}_Pt[k][4], ${R}_Pt[k][5]);`)) L.push(`            ${l}`);
  L.push('        }');
  L.push(`        ${R}_At[r] = p;`);
  L.push('        k += p;');
  L.push(`        if (${R}_PtCfg[k][2] < 0 || (${R}_Goal[r] >= 0 && ${R}_Goal[r] != p)) return ${R}_Next(r), 1;`);
  L.push(`        if (${R}_Goal[r] >= 0)`);
  L.push('        {');
  L.push(`            ${R}_Goal[r] = -1;`);
  L.push('            return 1;');
  L.push('        }');
  L.push(`        if (!${R}_Run[r]) return 1;`);
  L.push(`        if (${R}_Cfg[r][2] == 2 && p == (${R}_Dir[r] > 0 ? ${R}_Cfg[r][1] : 0))`);
  L.push('        {');
  L.push(`            ${R}_Run[r] = false;`);
  L.push(`            ${R}_Dir[r] = -${R}_Dir[r];`);
  L.push('            return 1;');
  L.push('        }');
  L.push(`        if (${R}_PtCfg[k][1] <= 0) return ${R}_Next(r), 1;`);
  // the count goes up before: "++array[i]" given to SetTimerEx reaches the timer wrong with the Pawn compiler of SA-MP 0.3.7
  L.push(`        ${R}_Seq[r]++;`);
  L.push(`        SetTimerEx("${R}_Leave", ${R}_PtCfg[k][1], false, "ii", r, ${R}_Seq[r]);`);
  L.push('        return 1;');
  L.push('    }');
  L.push('    return 0;');
  L.push('}');
  L.push('');
  L.push(`forward ${R}_Leave(r, seq);`);
  L.push(`public ${R}_Leave(r, seq)`);
  L.push('{');
  L.push(`    if (seq == ${R}_Seq[r] && ${R}_Run[r] && ${R}_To[r] < 0) ${R}_Next(r);`);
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`// ${tr('O que as ações fazem com o objeto r: 0 começa (ou volta, no "uma vez"), 1 para na próxima parada, 2 vai à próxima parada, 3 vai à parada stop')}`);
  L.push(`stock ${R}_Op(r, op, stop = 0)`);
  L.push('{');
  L.push(`    if (r < 0 || r >= sizeof(${R}_Obj)) return 0;`);
  L.push(`    new m = ${R}_Cfg[r][1], at = ${R}_At[r], g = at, k = ${R}_Cfg[r][0];`);
  L.push('    if (op == 1)');
  L.push('    {');
  L.push(`        ${R}_Run[r] = false;`);
  L.push(`        ${R}_Goal[r] = -1;`);
  L.push(`        ${R}_Seq[r]++;`);
  L.push('        return 1;');
  L.push('    }');
  L.push(`    if (${R}_To[r] >= 0 || m == 0) return 0; // ${tr('em movimento: termina o caminho antes')}`);
  L.push(`    ${R}_Seq[r]++;`);
  L.push('    if (op == 0)');
  L.push('    {');
  L.push(`        ${R}_Run[r] = true;`);
  L.push(`        ${R}_Goal[r] = -1;`);
  L.push(`        if (${R}_Cfg[r][2] == 2) ${R}_Dir[r] = at >= m ? -1 : at <= 0 ? 1 : ${R}_Dir[r];`);
  L.push(`        return ${R}_Next(r);`);
  L.push('    }');
  L.push('    if (op == 2)');
  L.push('    {');
  L.push(`        if (${R}_Cfg[r][2] == 0)`);
  L.push('        {');
  L.push(`            do g++; while (g < m && ${R}_PtCfg[k + g][2] < 0);`);
  L.push('            if (g >= m) g = 0;');
  L.push('        }');
  L.push('        else');
  L.push('        {');
  L.push(`            new d = ${R}_Dir[r];`);
  L.push('            do');
  L.push('            {');
  L.push('                g += d;');
  L.push('                if (g < 0 || g > m)');
  L.push('                {');
  L.push('                    d = -d;');
  L.push('                    g = at + d;');
  L.push('                }');
  L.push('            }');
  L.push(`            while (${R}_PtCfg[k + g][2] < 0);`);
  L.push('        }');
  L.push('    }');
  L.push('    else');
  L.push('    {');
  L.push(`        for (g = 0; g <= m; g++) if (${R}_PtCfg[k + g][2] == stop) break;`);
  L.push('        if (g > m) return 0;');
  L.push('    }');
  L.push('    if (g == at) return 1;');
  L.push(`    ${R}_Run[r] = false;`);
  L.push(`    ${R}_Goal[r] = g;`);
  L.push(`    if (${R}_Cfg[r][2] != 0) ${R}_Dir[r] = g > at ? 1 : -1;`);
  L.push(`    return ${R}_Next(r);`);
  L.push('}');
  L.push('');
  L.push(`// ${tr('Põe cada objeto no começo do caminho; os que começam sozinhos já saem')}`);
  L.push(`stock ${R}_Start()`);
  L.push('{');
  L.push(`    for (new r = 0; r < sizeof(${R}_Obj); r++)`);
  L.push('    {');
  L.push(`        ${R}_At[r] = 0;`);
  L.push(`        ${R}_To[r] = -1;`);
  L.push(`        ${R}_Dir[r] = 1;`);
  L.push(`        ${R}_Goal[r] = -1;`);
  L.push(`        ${R}_Seq[r]++;`);
  L.push(`        ${R}_Run[r] = ${R}_Cfg[r][3] != 0;`);
  L.push(`        if (${R}_Run[r]) ${R}_Next(r);`);
  L.push('    }');
  L.push('    return 1;');
  L.push('}');
  const hooks = {};
  if (anySrv) hooks.OnObjectMoved = [`${R}_Moved(${['objectid', ...(mixed ? ['true'] : [])].join(', ')});`];
  if (anyDyn) hooks.OnDynamicObjectMoved = [`${R}_Moved(${['_:objectid', ...(mixed ? ['false'] : [])].join(', ')});`];
  const usage = [`${R}_Op(${tr('número')}, 0);  // ${tr('começa o movimento (no "uma vez", vai ao outro lado)')}`, `${R}_Op(${tr('número')}, 1);  // ${tr('para na próxima parada')}`,
    `${R}_Op(${tr('número')}, 2);  // ${tr('vai à próxima parada')}`, `${R}_Op(${tr('número')}, 3, ${tr('parada')});  // ${tr('vai a uma parada (0 é o começo)')}`];
  return { prefix: R, decl, code: L.join('\n'), init: [`${R}_Start();`], exit: [], hooks, usage };
}

// Import: reads the tables of an exported route system and gives the route to the objects created into Route_<id>_Obj[k].
// masked: the source with the comments blanked; vars: variable name -> imported object
export function importRoutes(masked, vars) {
  const rows = (body) => [...body.matchAll(/\{([^{}]*)\}/g)].map(m => m[1].split(',').map(s => +s.trim()));
  const table = (name, cols) => new Map([...masked.matchAll(new RegExp(`\\b(Route_\\w+?)_${name}\\s*\\[[^\\]]*\\]\\s*\\[\\s*${cols}\\s*\\]\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*;`, 'g'))].map(m => [m[1], rows(m[2])]));
  const pts = table('Pt', 6), cfgs = table('PtCfg', 3), routes = table('Cfg', 4);
  let count = 0;
  for (const [R, list] of routes) {
    const P = pts.get(R), C = cfgs.get(R);
    if (!P || !C) continue;
    list.forEach(([first, M, rep, auto], k) => {
      const o = vars.get(`${R}_Obj[${k}]`);
      if (!o || !Number.isInteger(first) || !Number.isInteger(M) || !P[first + M] || !C[first + M]) return;
      const base = P[first], stops = [], at = (p) => ({ x: p[0] - base[0] + o.x, y: p[1] - base[1] + o.y, z: p[2] - base[2] + o.z, rx: p[3], ry: p[4], rz: p[5] });
      const repeat = REPEATS[rep] || 'pingpong';
      let time = 0, from = at(base);
      const seg = (to, ms) => {
        const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), ang = Math.max(...ROT.map(a => Math.abs(to[a] - from[a]))), s = ms / 1000;
        return { speed: d >= MOVE_MIN && s > 0 ? d / s : 3, turn: d < MOVE_MIN && ang >= 0.01 && s > 0 ? ang / s : 45 };
      };
      stops.push({ wait: C[first][1] });
      for (let j = 1; j <= M; j++) {
        time += C[first + j][0];
        if (C[first + j][2] < 0) continue;
        const to = at(P[first + j]);
        const closing = repeat === 'cycle' && j === M;
        if (closing) Object.assign(stops[0], seg(to, time));
        else stops.push({ ...to, ...seg(to, time), wait: C[first + j][1] });
        from = to; time = 0;
      }
      // (the speed to the first stop only counts in a cycle: otherwise it is taken as the one to the second, as the editor makes it)
      if (repeat !== 'cycle' && stops[1]) Object.assign(stops[0], { speed: stops[1].speed, turn: stops[1].turn });
      o.move = normalizeRoute({ stops, repeat, start: auto ? 'load' : 'trigger' });
      o.gate = null;
      count++;
    });
  }
  return count;
}

// ---------------------------------------------------------------------------  test server (map.txt)
// W|object index|repeat (0 cycle, 1 back and forth, 2 once)|starts by itself|number of points, then a line for each point:
// WP|x|y|z|rx|ry|rz|time of the way to it (ms)|wait (ms)|stop (-1: a step)
export function routeTestLines(o, objIdx, mode = 'mp') {
  const t = routeTrack(o, mode);
  const out = [`W|${objIdx}|${REPEATS.indexOf(t.repeat)}|${t.start === 'load' ? 1 : 0}|${t.pts.length}`];
  for (const p of t.pts) out.push(`WP|${[p.x, p.y, p.z].map(v => v.toFixed(5)).join('|')}|${[p.rx, p.ry, p.rz].map(v => v.toFixed(4)).join('|')}|${Math.round(p.time * 1000)}|${p.stop >= 0 ? p.wait : 0}|${p.stop}`);
  return out;
}
