// SPDX-License-Identifier: MPL-2.0
// Some vehicles and people going along the streets near the camera, to see in the editor what the game will do with them (Singleplayer). Nothing of it is
// part of the project. They drive on their lane, on the right side, turn at the junctions and leave where the streets end or the camera goes away.
import * as THREE from 'three';
import { laneOffsets } from '../editor/trafficNet.js';
import { makePed, pedMove, loadPedAnims } from './pedAnim.js';
import { wheelsOf } from './vehicleWheels.js';

const CARS = [400, 401, 404, 405, 410, 412, 418, 420, 421, 426, 436, 445, 458, 466, 474, 475, 478, 479, 489, 492, 496, 516, 518, 526, 527, 529, 540, 546, 547, 549, 550, 551, 560, 565, 585];
const BOATS = [446, 452, 453, 454, 473, 484, 493];
const PEOPLE = [7, 9, 10, 12, 14, 15, 17, 19, 20, 21, 22, 24, 25, 29, 35, 40, 41, 44, 47, 56, 59, 60, 67, 72, 98, 101];
const KINDS = { car: { max: 14, from: CARS }, boat: { max: 3, from: BOATS }, ped: { max: 12, from: PEOPLE } };
const NEAR = 20, FAR = 120, AWAY = 170;           // m: where they appear and where they go away
const WALK = 1.45, TURN = 7, GAP = 4;             // m/s; m before a junction where a vehicle starts to turn; m between two vehicles
const CELL = 1, READS = 96, READ_MS = 3;          // m: the squares of the ground read; how many are read in each frame at most, and for how long (ms)
const STILL = 3;                                  // s a vehicle crossing a junction may stand still before the others go
const STOP = 9, HOLD = 9;                         // m before a junction where a vehicle waits its turn; s a turn may last at most
const CLIMB = 6, FOLLOW = 14, TILT = 9;           // m/s a wheel goes up or down at most; how fast it follows its ground and the car tilts (1/s)
const OFF_LINE = 2.5;                             // m: a ground farther than this from the line of the street is another (under a bridge, in a tunnel)
const FAR_LINE = 6;                               // m: how far from the line the ground a wheel follows may go
const AHEAD = 0.4;                                // s: how far ahead of a car its ground is read
const any = (list) => list[Math.floor(Math.random() * list.length)];

// The ground under the places the vehicles and people go by, read once for each square of CELL m (every surface of a band of BAND m of height,
// for bridges, floors and roofs), a few in each frame, the ones asked for now first; a ray only looks at the models whose box covers it. Its
// height at a place near the height z is the surface just under z in the squares around it (a roof or a porch over the street is not it),
// mixed; where the squares do not agree (the edge of the road, a kerb) the place itself is read, on a grid of FINE m
const NONE = NaN, BAND = 24, UNDER = OFF_LINE, OVER = 1.2, STEP = 0.35, EMPTY_AGAIN = 20, AROUND = 300, AROUND_AGAIN = 60,
  EDGE = 0.1, FINE = 0.25, FINE_READS = 24, FINE_MS = 2;
class GroundCache {
  constructor(ed) {
    this.ed = ed; this.map = new Map(); this.old = new Map(); this.todo = new Map(); this.fresh = new Set(); this.empty = new Set(); this.fine = new Map();
    this.age = 0; this.spent = 0; this.fineMs = 0;
  }
  // The height of the ground at (x, y) near the height z: null while it is being read, NaN when there is none
  at(x, y, z, fine = true) {
    const fx = x / CELL - 0.5, fy = y / CELL - 0.5, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, lv = Math.floor(z / BAND);
    const a = this.cell(i, j, lv), b = this.cell(i + 1, j, lv), c = this.cell(i, j + 1, lv), d = this.cell(i + 1, j + 1, lv);
    if (a === null || b === null || c === null || d === null) return null;
    let sum = 0, weight = 0, lo = Infinity, hi = -Infinity, best = 0, most = 0;
    for (const [list, wt] of [[a, (1 - u) * (1 - v)], [b, u * (1 - v)], [c, (1 - u) * v], [d, u * v]]) {
      const h = list.find(h => h <= z + OVER && h >= z - UNDER);           // (from the highest)
      if (h === undefined || wt <= 0) continue;
      sum += h * wt; weight += wt; lo = Math.min(lo, h); hi = Math.max(hi, h);
      if (wt > most) { most = wt; best = h; }
    }
    if (weight <= 0.2) return NONE;
    // (where the squares do not agree, at the edge of the road, a kerb or a step, the place itself is read when there is time for it; else a step
    // is not mixed into a slope: the nearest square)
    if (fine && hi - lo > EDGE) { const e = this.exact(x, y, z); if (e !== null) return e; }
    return hi - lo > STEP ? best : sum / weight;
  }
  exact(x, y, z) {
    const i = Math.round(x / FINE), j = Math.round(y / FINE), lv = Math.floor(z / BAND), k = `${i},${j},${lv}`;
    let list = this.fine.get(k);
    if (list === undefined) {
      if (this.spent >= FINE_READS || this.fineMs >= FINE_MS) return null;
      this.spent++;
      const px = i * FINE, py = j * FINE, t0 = performance.now();
      list = this.ed.getSurfacesAt(px, py, (lv + 1) * BAND + OVER + 1, BAND + OVER + UNDER + 2, this.around ? this.targetsAt(px, py) : undefined);
      this.fineMs += performance.now() - t0;
      this.fine.set(k, list);
    }
    const h = list.find(h => h <= z + OVER && h >= z - UNDER);
    if (h === undefined) return null;
    // (read at the nearest point of a grid of FINE m: what the ground climbs from there to the place, as the squares say, is added, so on a
    // slope the height does not go in steps)
    const a = this.at(x, y, h, false), b = this.at(i * FINE, j * FINE, h, false), d = a - b;
    return Number.isFinite(d) && Math.abs(d) < FINE ? h + d : h;
  }
  // The same, and when there is nothing near z, the surface up to OFF_LINE m over it: a long straight stretch of the game goes into the middle of
  // a bulging road, as on the steep streets (a roof or a porch over the street is only taken when there is no street under it)
  near(x, y, z) {
    const v = this.at(x, y, z);
    return Number.isNaN(v) ? this.at(x, y, z + OFF_LINE - OVER) : v;
  }
  cell(i, j, lv) {
    const k = `${i},${j},${lv}`, h = this.map.get(k);
    if (h !== undefined) return h;
    if (!this.todo.has(k)) this.todo.set(k, [i, j, lv]);
    this.fresh.add(k);                                                     // (asked for now: read before the others)
    return this.old.get(k) ?? null;                                        // (what was read before, until it is read again)
  }
  // What a ray at (x, y) may hit: the items and models of the map whose box covers it (a ray against all of them is slow). The list of the ones
  // near the centre is made again every second (models come in and leave)
  targetsAt(x, y) {
    const out = [];
    for (const e of this.around) if (x >= e.x0 && x <= e.x1 && y >= e.y0 && y <= e.y1) out.push(e.o);
    return out;
  }
  look(c) {
    if (this.around && this.age % AROUND_AGAIN !== 1 && Math.hypot(c.x - this.nx, c.y - this.ny) < AROUND / 4) return;
    this.nx = c.x; this.ny = c.y; this.around = [];
    const box = this.box ||= new THREE.Box3();
    for (const t of this.ed.pickTargets()) {
      for (const o of t === this.ed.root ? t.children : [t]) {
        box.setFromObject(o);
        if (box.isEmpty() || box.max.x < c.x - AROUND || box.min.x > c.x + AROUND || box.max.y < c.y - AROUND || box.min.y > c.y + AROUND) continue;
        this.around.push({ o, x0: box.min.x - 0.01, x1: box.max.x + 0.01, y0: box.min.y - 0.01, y1: box.max.y + 0.01 });
      }
    }
  }
  read(count, ms, c) {
    if (c) this.look(c);
    // (read again every few seconds: the map near the camera comes in after the low detail of far away. Meanwhile the reading from before
    // is used, so a wheel never goes without ground)
    if ((this.age += 1) > 180) { this.age = 0; this.old = this.map; this.map = new Map(); }
    const until = performance.now() + ms;
    this.spent = 0; this.fineMs = 0;
    if ((this.age % 180) === 0 || this.fine.size > 40000) this.fine.clear();
    const one = (k, [i, j, lv]) => {                                       // (false: enough for now)
      if (count-- <= 0 || performance.now() > until) return false;
      this.todo.delete(k);
      const x = (i + 0.5) * CELL, y = (j + 0.5) * CELL;
      const list = this.ed.getSurfacesAt(x, y, (lv + 1) * BAND + OVER + 1, BAND + OVER + UNDER + 2, this.around ? this.targetsAt(x, y) : undefined);
      this.map.set(k, list);
      if (!list.length) this.empty.add(k);
      return true;
    };
    let more = true;
    for (const k of this.fresh) { const v = this.todo.get(k); if (v && !(more = one(k, v))) break; }
    this.fresh.clear();
    if (more) for (const [k, v] of this.todo) if (!one(k, v)) break;
    // (a square with nothing may have been read before the model there came in: read again soon)
    if (this.age % EMPTY_AGAIN === 0) { for (const k of this.empty) this.map.delete(k); this.empty.clear(); }
    if (this.map.size > 60000) { this.map.clear(); this.old.clear(); this.empty.clear(); }
    if (this.todo.size > 4000) this.todo.clear();
  }
}

export class TrafficPreview {
  constructor(ed, net) {
    this.ed = ed; this.net = net;
    this.group = new THREE.Group();
    this.group.userData.noPick = true;
    this.list = []; this.wait = 0; this.loading = 0;
    this.holds = new Map(); this.clock = 0;                       // junction -> { m, came, since }: the vehicle crossing it (one at a time, or the ones behind it)
    this.ground = new GroundCache(ed);
    this.shown = { car: true, boat: true, ped: true };
    this.density = null;                                          // (x, y, kind) -> how many of that kind there, against the usual (the game zones)
    ed.vp.scene.add(this.group);
    this.group.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
  }

  tick(dt) {
    this.clock += dt;
    const c = this.centre();
    this.wait -= dt;
    if (this.wait <= 0 && this.loading < 2) { this.wait = 0.15; this.spawn(c); }
    for (const m of [...this.list]) {
      if (!this.shown[m.type] || Math.hypot(m.at.x - c.x, m.at.y - c.y) > AWAY || !this.move(m, dt)) this.drop(m);
    }
    this.ground.read(READS, READ_MS, c);
  }

  // The place on the ground the camera looks at, or under it when it looks far away
  centre() {
    const cam = this.ed.vp.camera, d = cam.getWorldDirection(this.dir ||= new THREE.Vector3()), h = 70;
    const flat = Math.hypot(d.x, d.y) || 1;
    return { x: cam.position.x + d.x / flat * h, y: cam.position.y + d.y / flat * h };
  }

  async spawn(c) {
    const most = (k) => (k === 'boat' || !this.density ? KINDS[k].max : Math.round(KINDS[k].max * Math.max(0, Math.min(2.5, this.density(c.x, c.y, k) ?? 1))));
    const kinds = Object.keys(KINDS).filter(k => this.shown[k] && this.list.filter(m => m.type === k).length < most(k));
    if (!kinds.length) return;
    const type = any(kinds), a = Math.random() * Math.PI * 2, r = NEAR + Math.random() * (FAR - NEAR);
    const from = any(this.net.nodesNear(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, 35, type).filter(n => !n.off && Math.random() * 15 < n.amount) || []);
    if (!from) return;
    const l = this.choose(from.id, null);
    if (!l) return;
    const id = any(KINDS[type].from), { models } = this.ed;
    this.loading++;
    // (people move with the animations of the game, read once)
    const [ready] = await Promise.all([models.getModel(id).catch(() => null), type === 'ped' ? loadPedAnims(models.gd).catch(() => null) : null]);
    this.loading--;
    if (!ready || this.gone || !this.net.link(l.key)) return;
    const node = type === 'ped' ? makePed(models, id) : models.instantiate(id);
    if (!node) return;
    if (type !== 'ped') this.ed.applyVehicleVisuals(node, { model: id, color1: Math.floor(Math.random() * 126), color2: Math.floor(Math.random() * 126) });
    const holder = new THREE.Group(), m = { type, node: holder, ped: node, gone: 0, lift: 0, pace: 0.85 + Math.random() * 0.3, speed: 0, at: new THREE.Vector3(), way: null, side: (Math.random() - 0.5) * 1.2 };
    const box = ready.userData.box;
    m.low = type === 'ped' ? 1 : type === 'boat' ? 0 : box ? -box.min.z : 0.6;        // (people have their origin at the waist)
    m.long = box ? (box.max.y - box.min.y) / 2 : 2.2;
    holder.add(node);
    node.position.set(0, 0, 0);
    if (type === 'car') {                                                       // (a car stands on its four wheels, as in the preview of a race)
      const own = new THREE.Box3().setFromObject(node);
      if (!own.isEmpty()) { m.wheels = wheelsOf(node, own); m.off = [0, 0, 0, 0]; m.got = [false, false, false, false]; m.pitch = 0; m.roll = 0; holder.visible = false; }
    }
    m.way = this.piece(m, from.id, l, null);
    m.done = Math.random() * m.way.len * 0.8;
    this.place(m);
    if (this.list.some(o => o.type === type && type !== 'ped' && o.at.distanceTo(m.at) < 12)) return;
    holder.traverse(o => { o.raycast = () => {}; o.userData.noPick = true; });
    this.group.add(holder);
    this.list.push(m);
    if (type === 'ped') pedMove(node, 'walk');
  }

  // The next stretch from a point: any but the one it came by, if there is another
  choose(id, came) {
    const ok = this.net.linksOf(id).filter(l => { const v = this.net.from(l, id); return (this.net.node(id).type === 'ped' || v.go > 0) && !this.net.node(v.to).off; });
    const on = ok.filter(l => l.key !== came);
    return on.length ? any(on) : came && this.net.node(id).type === 'ped' ? ok[0] : null;
  }

  // The way along a stretch, with the turn that leads into it: { key, from, to, a, b (ends of its lane), turn, len }
  piece(m, from, l, before) {
    const { to } = this.net.from(l, from), p = this.net.node(from), q = this.net.node(to), dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 0.01, ux = dx / len, uy = dy / len;
    const lanes = m.type === 'ped' ? [m.side] : laneOffsets(l, from), k = before ? Math.min(before.k, lanes.length - 1) : Math.floor(Math.random() * lanes.length), off = lanes[k] || 0;
    const cut = Math.min(m.type === 'ped' ? 0.8 : TURN, len * 0.4), at = (s) => ({ x: p.x + ux * s + uy * off, y: p.y + uy * s - ux * off, z: p.z + (q.z - p.z) * s / len });
    const way = { key: l.key, from, to, k, a: before ? at(cut) : at(0), b: at(len - cut), ux, uy };
    way.line = Math.hypot(way.b.x - way.a.x, way.b.y - way.a.y);
    way.arc = 0;
    if (before) {                                                              // the curve from the lane before: through where the two lines cross
      const s = before.b, e = way.a, det = before.ux * uy - before.uy * ux;
      const t = Math.abs(det) > 0.1 ? ((e.x - s.x) * uy - (e.y - s.y) * ux) / det : -1, d = Math.hypot(e.x - s.x, e.y - s.y);
      way.s = s; way.c = t > 0 && t < d * 1.5 ? { x: s.x + before.ux * t, y: s.y + before.uy * t } : { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
      way.arc = (d + Math.hypot(way.c.x - s.x, way.c.y - s.y) + Math.hypot(e.x - way.c.x, e.y - way.c.y)) / 2;
    }
    way.len = way.arc + way.line;
    const fast = p.highway && q.highway ? 24 : 13;
    way.speed = m.type === 'ped' ? WALK : m.type === 'boat' ? 12 : fast;
    return way;
  }

  move(m, dt) {
    let w = m.way;
    if (!this.net.link(w.key) || this.net.node(w.to)?.off) return false;
    let want = w.speed * m.pace;
    if (m.type !== 'ped') {
      if (m.done < w.arc && w.arc > 4) want = Math.min(want, 6);
      else if (w.len - m.done < 14) want = Math.min(want, 7 + (w.len - m.done) * 0.4);
      for (const o of this.list) {                                            // who is ahead on the same way
        if (o === m || o.type !== m.type) continue;
        const dx = o.at.x - m.at.x, dy = o.at.y - m.at.y, ahead = dx * m.ux + dy * m.uy, side = Math.abs(dx * m.uy - dy * m.ux);
        if (ahead > 0 && ahead < 22 && side < 2 && o.ux * m.ux + o.uy * m.uy > 0.3) want = Math.min(want, Math.max(0, (ahead - m.long - o.long - GAP) * 1.2));
      }
      // a junction is crossed by one at a time (and the ones right behind it, on the same way): the others wait before it
      const left = w.len - m.done, junction = this.net.linksOf(w.to).length > 2;
      // (a vehicle that waits holds no other junction, and one that holds a junction but stands still for a while, behind someone, lets the
      // others go: no two wait for each other)
      if (junction && left < STOP + 6 && m.hold !== w.to) {
        const h = this.holds.get(w.to), still = h && h.m.speed < 0.5 && this.clock - (h.m.moved ?? h.since) > STILL;
        const free = !h || !this.list.includes(h.m) || this.clock - h.since > HOLD || h.came === w.key || still;
        if (free) { this.release(m); this.holds.set(w.to, { m, came: w.key, since: this.clock }); m.hold = w.to; }
        else { if (m.hold) this.release(m); want = Math.min(want, Math.max(0, (left - STOP) * 1.5)); }
      }
      m.speed += Math.max(-14 * dt, Math.min(5 * dt, want - m.speed));
      if (m.speed > 0.5) m.moved = this.clock;
    } else m.speed = want;
    const step = m.speed * dt;
    m.done += step; m.gone += step;
    while (m.done >= w.len) {
      const l = this.choose(w.to, w.key);
      if (!l) return false;
      m.done -= w.len;
      m.way = w = this.piece(m, w.to, l, w);
    }
    if (m.hold && w.to !== m.hold && (w.from !== m.hold || m.done > w.arc + 3)) this.release(m);      // (past the junction)
    this.place(m, dt);
    return true;
  }
  release(m) {
    if (m.hold && this.holds.get(m.hold)?.m === m) this.holds.delete(m.hold);
    m.hold = null;
  }

  place(m, dt = 0) {
    const w = m.way, s = m.done;
    let x, y, ux = w.ux, uy = w.uy, z;
    if (s < w.arc) {
      const t = s / w.arc, r = 1 - t;
      x = r * r * w.s.x + 2 * r * t * w.c.x + t * t * w.a.x; y = r * r * w.s.y + 2 * r * t * w.c.y + t * t * w.a.y; z = w.s.z + (w.a.z - w.s.z) * t;
      ux = r * (w.c.x - w.s.x) + t * (w.a.x - w.c.x); uy = r * (w.c.y - w.s.y) + t * (w.a.y - w.c.y);
      const len = Math.hypot(ux, uy) || 1; ux /= len; uy /= len;
    } else { const f = w.line ? (s - w.arc) / w.line : 1; x = w.a.x + (w.b.x - w.a.x) * f; y = w.a.y + (w.b.y - w.a.y) * f; z = w.a.z + (w.b.z - w.a.z) * f; }
    m.ux = ux; m.uy = uy;
    m.node.rotation.order = 'ZXY';
    if (m.wheels) { this.onWheels(m, x, y, z, ux, uy, dt); return; }
    // a person (and a boat on the water): at the height of the ground under it
    const g = m.type === 'boat' ? null : this.ground.near(x, y, z + m.lift);
    if (g !== null && Math.abs(g - z) < OFF_LINE) m.lift += (g - z - m.lift) * (dt ? Math.min(1, dt * 8) : 1);
    m.at.set(x, y, z + m.lift);
    m.node.position.set(x, y, z + m.lift + m.low);
    m.node.rotation.set(0, 0, Math.atan2(-ux, uy));
  }
  // A car with its four wheels on the ground under them, tilted with it. Each wheel looks for the ground near where it was (so on a slope the
  // one ahead does not lose it) and follows it smoothly, at most CLIMB m/s, so the car does not jump; a wheel with nothing under it (a hole
  // of the ground) goes on the plane of the other three, and one that has read nothing yet stays as far from the line of the street as before
  onWheels(m, x, y, z, ux, uy, dt) {
    const rx = uy, ry = -ux, w = m.wheels, g = [0, 0, 0, 0], yaw = Math.atan2(-ux, uy), read = [null, null, null, null];
    for (let i = 0; i < 4; i++) {
      const wx = x + rx * w[i].x + ux * w[i].y, wy = y + ry * w[i].x + uy * w[i].y;
      // (the first ground of a wheel is near the line of the street; then it is the one near where the wheel was, which on a long straight
      // stretch of the game over a bulging road can be a few metres from the line)
      const lim = m.got[i] ? FAR_LINE : OFF_LINE;
      let v = this.ground.near(wx, wy, z + m.off[i]);
      // (a wheel left far under its ground looks for it from the highest of the others)
      if (!(Math.abs(v - z) < lim) && m.got[i]) { const top = Math.max(...m.off); if (top > m.off[i] + 0.5) v = this.ground.at(wx, wy, z + top); }
      if (v !== null && Math.abs(v - z) < lim) read[i] = v - z;
      // (the ground a little ahead is asked for now, so it is read when the wheel gets there)
      if (m.speed > 1) { const a = m.speed * AHEAD; this.ground.near(wx + ux * a, wy + uy * a, z + m.off[i]); }
    }
    for (let i = 0; i < 4; i++) {
      // (a wheel over a hole of the ground, with nothing under it, goes on the plane of the other three: wheels 0 1 in front, 0 2 on the left)
      const to = read[i] !== null ? read[i] : read[i ^ 1] !== null && read[i ^ 2] !== null && read[i ^ 3] !== null && m.got[i] ? read[i ^ 1] + read[i ^ 2] - read[i ^ 3] : null;
      if (to !== null) {
        const smooth = dt && (m.got[i] || m.node.visible), d = (to - m.off[i]) * (smooth ? Math.min(1, dt * FOLLOW) : 1), most = smooth ? CLIMB * dt : Infinity;
        m.off[i] += Math.max(-most, Math.min(most, d));
        m.got[i] = true;
      }
      g[i] = z + m.off[i];
    }
    // (hidden until the four wheels have their ground, or a second at most: it does not appear and then settle)
    m.hid = (m.hid || 0) + dt;
    const shown = m.node.visible || m.got.every(Boolean) || m.hid > 1;
    const yf = (w[0].y + w[1].y) / 2, yr = (w[2].y + w[3].y) / 2, xl = (w[0].x + w[2].x) / 2, xr = (w[1].x + w[3].x) / 2, k = dt && m.node.visible ? Math.min(1, dt * TILT) : 1;
    m.node.visible = shown;
    m.pitch += (Math.atan2((g[0] + g[1]) / 2 - (g[2] + g[3]) / 2, yf - yr) - m.pitch) * k;
    m.roll += (-Math.atan2((g[1] + g[3]) / 2 - (g[0] + g[2]) / 2, xr - xl) - m.roll) * k;
    m.node.rotation.set(m.pitch, m.roll, yaw);
    // as high as puts the wheels on the ground on average, never one of them in it
    const q = m.node.quaternion, v = this.v ||= new THREE.Vector3();
    let sum = 0, top = -Infinity;
    for (let i = 0; i < 4; i++) { const lift = g[i] - v.copy(w[i]).applyQuaternion(q).z; sum += lift; top = Math.max(top, lift); }
    const at = Math.max(sum / 4, top - 0.03);
    m.node.position.set(x, y, at);
    m.at.set(x, y, (g[0] + g[1] + g[2] + g[3]) / 4);
  }

  drop(m) {
    if (m.type === 'ped') pedMove(m.ped, null);
    this.group.remove(m.node);
    this.release(m);
    this.list.splice(this.list.indexOf(m), 1);
  }
  dispose() { this.gone = true; for (const m of [...this.list]) this.drop(m); this.ed.vp.scene.remove(this.group); }
}
