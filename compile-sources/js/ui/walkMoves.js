// SPDX-License-Identifier: MPL-2.0
// What the person of "Test in editor" does with his whole body, as in the game: he goes to the door of a vehicle, opens it, gets in and shuts it (or gets
// on a bike), gets out, jumps out of one that moves, falls off a bike that hits something, lies there and gets up. While one of these goes on it holds the
// person (ui/walkTest.js draws nothing else of him). The animations are the ones of each group of vehicles of the game, and the place he stands at comes from
// them: the seat, less the way the animation takes him.
import * as THREE from 'three';
import { pedPlay, pedClip, pedRootAt, moveAction, cycleSpeed } from '../world/pedAnim.js';
import { seatOf } from '../editor/npcOverlay.js';
import { LIMITS } from '../world/walker.js';

// The animations of each group of vehicles (vehicles.ide): to the door, open, in, shut from inside; out, shut from outside. %: LHS or RHS
const SETS = {
  common: { lib: 'ped', open: 'CAR_open_%', in: 'CAR_getin_%', shut: 'CAR_closedoor_%', slide: 'CAR_shuffle_RHS', out: 'CAR_getout_%', close: 'CAR_close_%' },
  low: { lib: 'ped', open: 'CAR_open_%', in: 'CAR_getinL_%', shut: 'CAR_closedoorL_%', slide: 'CAR_Lshuffle_RHS', out: 'CAR_getoutL_%', close: 'CAR_close_%' },
  jump: { lib: 'ped', in: 'CAR_jumpin_%', out: 'CAR_getout_%', close: 'CAR_close_%' },
  truck: { lib: 'truck', to: 'TRUCK_ALIGN_%', open: 'TRUCK_open_%', in: 'TRUCK_getin_%', shut: 'TRUCK_closedoor_%', slide: 'TRUCK_shuffle', out: 'TRUCK_getout_%', close: 'TRUCK_close_%' },
  dozer: { lib: 'dozer', to: 'DOZER_align_%', in: 'DOZER_getin_%', out: 'DOZER_getout_%' },
  buggy: { lib: 'bf_injection', in: 'BF_getin_%', out: 'BF_getout_%' },
  shamal: { lib: 'shamal', to: 'shamal_align', open: 'shamal_open', in: 'shamal_getin_LHS', out: 'shamal_getout_LHS' },
  nevada: { lib: 'nevada', in: 'nevada_getin', out: 'nevada_getout' },
  vortex: { lib: 'vortex', in: 'CAR_jumpin_%', out: 'vortex_getout_%' },
  bus: { lib: 'bus', open: 'BUS_open', in: 'BUS_getin_%', out: 'BUS_getout_%', close: 'BUS_close' },
  coach: { lib: 'coach', open: 'COACH_opn$', in: 'COACH_in$', out: 'COACH_out$' },
  tank: { lib: 'tank', to: 'TANK_align_LHS', open: 'TANK_open_LHS', in: 'TANK_getin_LHS', out: 'TANK_getout_LHS', close: 'TANK_close_LHS' },
  rustler: { lib: 'rustler', to: 'Plane_align_LHS', open: 'Plane_open', in: 'Plane_getin', out: 'Plane_getout', close: 'Plane_close' },
  kart: { lib: 'kart', in: 'KART_getin_%', out: 'KART_getout_%' },
  quad: { lib: 'quad', in: 'QUAD_geton_%', out: 'QUAD_getoff_%' },
};
// (slide: from the seat beside to the one of the driver)
// The number of the group in the last column of handling.cfg, when it says more than vehicles.ide: low cars, the ones he jumps into, the ones without doors
const GROUPS = { 1: 'low', 17: 'dozer', 19: 'jump', 23: 'vortex', 25: 'buggy', 26: 'shamal', 27: 'rustler', 29: 'nevada' };
const DOOR = { open: [0.37, 0.73], shut: [0.5, 0.75], out: [0.05, 0.38], close: [0.27, 0.59] };       // when the door moves in each animation
const CRAWL = { room: 0.35, least: 0.3 };                                                             // m beside a car on its roof where he comes out, and how much it leans (up.z) for that
const WIDE = 1.25;                      // rad: how far a door opens
const RUN = 4.6;                        // m/s to the door
// Out of a moving vehicle, measured in the game (m/s): slower than STEP he gets out by the door; with the key pressed at JUMP or faster he throws himself out
// a moment later (LATE, s; a car, only below MOST); else the vehicle brakes (BRAKE, m/s in a second) as long as the key is held. He goes on with it for a
// while as he rolls (AWAY, s)
const STEP = 0.5, STEP_UP = 2.5, STEP_TURN = 0.02, JUMP = { bike: 14.4, car: 16.8 }, LATE = 0.1, MOST = 35.4, BRAKE = { bike: 23, car: 27 }, AWAY = { bike: 0.73, car: 0.45 };
const UP = 1.37;                        // s of getting up
const RISES = [0.45, 0.85];             // s: when a bike that lies on the ground comes up as he lifts it
const SLIDES = 23;                      // m/s in a second: how fast who lies on the ground stops
// How much a fall hurts, by how fast he gets to the ground (m/s, measured in the game: 5 points from 3 m on, 18 from 9 m, 41 from 22 m; from 31 m on he dies)
export const fallHurt = (v) => (v < 10 ? 0 : v < 18 ? 5 : v < 35 ? (v - 11.4) * 2.3 : 1000);
const LINES = 0.6, HIGH = 0.5;          // s to slide into his place beside the vehicle; m from the ground up to which he stands on it there
const AXIS = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), V = new THREE.Vector3();
// Where a vehicle is for who gets in or out: a bike that leans on its stand is only drawn so, and he does not lean with it
const POSE = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
const poseOf = (c) => (c.kind === 'bike' && c.drv && c.node.isObject3D ? POSE.compose(new THREE.Vector3(c.drv.x, c.drv.y, c.drv.z), new THREE.Quaternion().fromArray(c.drv.q), ONE) : c.node.matrixWorld);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class WalkMoves {
  // hooks: { col, walker, body() ({ holder, ped }), sound(name, x, y, z, strong, more), hurt(points) (true when he dies), landed() (what ended: on his feet again, or seated) }
  constructor(hooks) { Object.assign(this, hooks); this.now = null; this.doors = new Map(); this.t = 0; }
  // Something holds him: the keys do not move him
  get busy() { return !!this.now; }
  // In a vehicle he does not drive yet, or any more
  get aboard() { return this.now?.kind === 'in' || this.now?.kind === 'out' ? this.now : null; }

  setOf(c, seat) {
    const kind = c.def.vehicleType || 'car', lib = String(c.def.anims || 'null').toLowerCase();
    if (kind === 'boat') return null;
    if (c.kind === 'bike') { const name = lib === 'null' ? 'bikes' : lib; return { lib: name, in: `${name}_jumpon$`, out: `${name}_getoff%`, bike: true }; }
    const own = SETS[GROUPS[c.drv.hd.anim]] || SETS[lib] || SETS.common;
    return own === SETS.jump && seat ? SETS.common : own;
  }
  async clips(set, side, names) {
    const out = {};
    await Promise.all(names.map(async (k) => {
      if (!set[k]) return;
      const name = set[k].replace('%', side).replace('$', side === 'LHS' ? 'L' : 'R').replace(/^wayfarer/, 'WF'), c = await pedClip(set.lib, name);
      if (c) out[k] = { key: k, name, lib: set.lib, ...c };
    }));
    return out;
  }

  // He gets in: goes to the door and in. done(): he is seated (at once when there is no way to show it)
  async enter(c, seat, from) {
    const set = this.setOf(c, seat), side = seat ? 'RHS' : 'LHS', at = seatOf(c.node, seat), turnId = this.turnId = (this.turnId || 0) + 1;
    if (!set || !at) return false;
    if (set.bike && c.drv.m[8] < 0.7) return this.pickUp(c, seat, from, set, at, turnId);
    let clips = await this.clips(set, side, ['to', 'open', 'in', 'shut']);
    // (a bike is mounted from the side he is at)
    if (set.bike || c.def.vehicleType === 'quad') {
      const other = await this.clips(set, seat ? 'LHS' : 'RHS', ['in']), me = V.set(from.x, from.y, from.z + 1).applyMatrix4(poseOf(c).clone().invert()).clone();
      const far = (k) => { if (!k.in?.to) return Infinity; const s = this.stand(at, k.in); return Math.hypot(s.x - me.x, s.y - me.y) + (this.free(c, s) ? 0 : 50); };
      if (far(other) < far(clips)) clips = other;
    }
    if (turnId !== this.turnId || !clips.in?.to) return false;
    let stand = this.stand(at, clips.in), way = this.way(c, from, stand), door = this.door(c, seat);
    // (the driver uses the door he is nearer to, or the one that has room: by the other one he goes over to his seat)
    const beside = !seat && !set.bike && !this.taken?.(c.uid, 1) && seatOf(c.node, 1), far = beside && beside.x - at.x > 0.5 && this.door(c, 1);
    if (far) {
      const by = set === SETS.jump ? SETS.common : set, right = by.slide ? await this.clips(by, 'RHS', ['to', 'open', 'in', 'shut', 'slide']) : {};
      if (turnId !== this.turnId) return false;
      if (right.in?.to && right.slide) {
        const s = this.stand(beside, right.in), w = this.way(c, from, s);
        if (w && (!way || w.length < way.length - 0.3)) { clips = right; stand = s; way = w; door = far; }
      }
    }
    if (!way) return false;
    const steps = [];
    if (way.length > 0.15) steps.push({ key: 'go', way, duration: way.length / RUN });
    for (const k of ['to', 'open', 'in', 'shut', 'slide']) if (clips[k] && (door || k === 'in' || k === 'to')) steps.push(clips[k]);
    this.start({ kind: 'in', c, seat, side, stand, steps, door, from });
    return true;
  }
  // A bike that lies on the ground: he goes to its side, puts it up (from RISES[0] to RISES[1] s) and gets on it
  async pickUp(c, seat, from, set, at, turnId) {
    this.col.near(c.drv.x, c.drv.y, c.drv.z, 4);
    const d = c.drv, yaw = Math.atan2(-d.m[1], d.m[4]), g = this.col.floor(d.x, d.y, d.z + 0.6, d.z - 1.5, this.col.list.filter(o => o.uid !== c.uid)), w = d.wheels[0], z = (g ? g.z : d.low) + w.r - w.z;
    const to = new THREE.Quaternion().setFromAxisAngle(AXIS, yaw), up = { ...c, node: { matrixWorld: new THREE.Matrix4().compose(new THREE.Vector3(d.x, d.y, z), to, new THREE.Vector3(1, 1, 1)) } };
    const me = V.set(from.x, from.y, from.z + 1).applyMatrix4(up.node.matrixWorld.clone().invert()).clone();
    for (const side of me.x > 0 ? ['LHS', 'RHS'] : ['RHS', 'LHS']) {
      const clips = await this.clips(set, side, ['in']), name = `BIKE_pickup${side === 'LHS' ? 'L' : 'R'}`, lift = await pedClip('ped', name);
      if (turnId !== this.turnId) return false;
      if (!clips.in?.to || !lift) continue;
      const stand = this.stand(at, clips.in), feet = (g ? g.z : d.low) + 1, F = clips.in.from || { x: 0, y: 0 }, by = { x: stand.x + F.x, y: stand.y + F.y, z: feet - z }, off = { ...by, x: by.x + Math.sign(by.x) * 0.5 }, way = this.free(up, off) && this.way(up, from, off);
      if (!way) continue;
      this.start({ kind: 'in', c, seat, side, stand, door: null, from, steps: [...(way.length > 0.15 ? [{ key: 'go', way, duration: way.length / RUN }] : []), { key: 'lift', lib: 'ped', name, duration: lift.duration }, clips.in],
        lift: { q: d.q.slice(), z: d.z, to, at: z, yaw, off, by, up: up.node.matrixWorld } });
      return true;
    }
    return false;
  }
  // The bike as he puts it up. u: s since he took it
  raise(s, u) {
    const L = s.lift, d = s.c.drv, k = clamp((u - RISES[0]) / (RISES[1] - RISES[0]), 0, 1), e = k * k * (3 - 2 * k), { holder } = this.body(), p = V.copy(L.off).lerp(L.by, e).applyMatrix4(L.up);
    d.q = Q.fromArray(L.q).slerp(L.to, e).toArray(); d.z = L.z + (L.at - L.z) * e; d.vx = d.vy = d.vz = 0; d.turn();
    if (k >= 1) d.place(d.x, d.y, L.at, L.yaw);
    d.stand = true; s.c.rest = 0;
    this.shows?.(s.c);
    const w = clamp(u * 7, 0, 1);
    holder.position.lerp(p, w); holder.quaternion.slerp(L.to, w);
  }
  // How he can leave a vehicle now: 'step' (by the door), 'jump', or '' (not yet). s: { t (s since the key), from (how fast it went then) }
  leaves(c, s) {
    const d = c.drv, flat = Math.hypot(d.vx, d.vy), up = Math.abs(d.m[8]), spins = Math.hypot(d.tx, d.ty, d.tz);
    if (c.kind === 'boat' || (up <= 0.1 ? Math.abs(d.vz) <= STEP_UP && flat <= STEP && spins <= STEP_TURN : flat <= STEP && Math.abs(d.vz) <= STEP_UP && spins <= STEP_TURN)) return 'step';
    s.from ??= flat;
    return s.from >= JUMP[c.kind === 'bike' ? 'bike' : 'car'] && s.t >= LATE && (d.flies || c.kind === 'bike' || flat <= MOST) ? 'jump' : '';
  }
  // The vehicle slows down for him to get out
  slow(c, dt) {
    const d = c.drv, flat = Math.hypot(d.vx, d.vy);
    if (d.flies && !d.grounded) { const k = Math.pow(0.9, dt * 50); d.vx *= k; d.vy *= k; d.vz *= k; d.tx *= k; d.ty *= k; d.tz *= k; return; }
    if (!d.contacts || flat < 0.01) return;
    const k = Math.max(0, 1 - BRAKE[c.kind === 'bike' ? 'bike' : 'car'] * dt / flat);
    d.vx *= k; d.vy *= k;
  }
  // He gets out: false when it has to be at once. left(): the vehicle is left (where he stands)
  async exit(c, seat, left, jump = false) {
    const d = c.drv, set = this.setOf(c, seat), side = seat ? 'RHS' : 'LHS', at = seatOf(c.node, seat), turnId = this.turnId = (this.turnId || 0) + 1;
    if (this.now || !set || !at) return false;
    if (d.m[8] < CRAWL.least && !set.bike && c.def.vehicleType !== 'quad' && !d.flies) return this.crawl(c, seat, at, left, turnId);
    if (d.m[8] < 0.6) return false;
    if (jump) return this.jumpOut(c, set, side, left);
    let clips = null, stand = null;
    // (by his own door; with no room there, by the other one)
    const both = set.bike || c.def.vehicleType === 'quad', other = !both && !seat && !this.taken?.(c.uid, 1) && this.door(c, 1) && seatOf(c.node, 1), from = (s) => (s === 'RHS' && other ? other : at);
    const ways = (await Promise.all((both || other ? ['LHS', 'RHS'] : [side]).map(async s => ({ side: s, k: await this.clips(set, s, both ? ['in', 'out'] : ['out', 'close']) })))).filter(o => o.k.out?.from)
      .map((o) => { const T = o.k.out.from, p = from(o.side); return { ...o, s: { x: p.x - T.x, y: p.y - T.y, z: p.z - (both && o.k.in?.to || T).z } }; }).sort((a, b) => (seat ? b.s.x - a.s.x : a.s.x - b.s.x));       // (its left side first)
    let by = seat;
    for (const o of ways) if (this.free(c, o.s)) { clips = o.k; stand = o.s; if (other && o.side === 'RHS') by = 1; break; }
    if (turnId !== this.turnId || this.now || !clips) return false;
    const door = this.door(c, by);
    this.start({ kind: 'out', c, seat, side, stand, steps: [clips.out, ...(clips.close && door ? [clips.close] : [])], door, left });
    return true;
  }
  // Out of a car that lies on its side or on its roof: he crawls out on the side of his door, or on the one where there is room
  async crawl(c, seat, at, left, id) {
    const clip = await pedClip('ped', 'CAR_crawloutRHS'), d = c.drv, m = d.m, { min, max } = c.box, list = () => this.col.list.filter(o => o.uid !== c.uid);
    if (id !== this.turnId || this.now || !clip?.from) return false;
    const l = Math.hypot(m[1], m[4]) || 1, fx = m[1] / l, fy = m[4] / l, rx = fy, ry = -fx, p = V.copy(at).applyMatrix4(c.node.matrixWorld), along = (p.x - d.x) * fx + (p.y - d.y) * fy;
    const over = m[2] * rx + m[5] * ry, looks = (m[0] * rx + m[3] * ry) * (seat ? 1 : -1), wide = Math.max(-min.x, max.x) * Math.abs(looks), first = Math.abs(looks) > 0.4 ? Math.sign(looks) : Math.sign(over) || 1;
    for (const s of [first, -first]) {
      const far = wide + (over * s > 0 ? max.z : -min.z) * Math.abs(over) + CRAWL.room, x = d.x + fx * along + rx * s * far, y = d.y + fy * along + ry * s * far;
      this.col.near(x, y, d.z, 4);
      const near = list(), g = this.col.floor(x, y, d.low + 1.2, d.low - 1.5, near);
      if (!g || g.nz < 0.6 || this.col.ray(d.x + fx * along, d.y + fy * along, g.z + 0.6, rx * s, ry * s, 0, far + 0.2, { list: near }) || this.col.contacts(x, y, g.z + 1, 0.3, [], near).some(k => k.nz < 0.65 && k.depth > 0.05)) continue;
      const heading = Math.atan2(-fx, fy) + (s < 0 ? Math.PI : 0);
      this.start({ kind: 'out', c, seat, side: '', stand: null, door: null, left, world: { x, y, z: g.z, heading }, steps: [{ key: 'out', lib: 'ped', name: 'CAR_crawloutRHS', ...clip }] });
      return true;
    }
    return false;
  }
  stand(at, clip) { return { x: at.x - clip.to.x, y: at.y - clip.to.y, z: at.z - clip.to.z }; }
  // (who gets out does not sit any more: nothing of how he rode stays in his body)
  start(s) { this.now = Object.assign(s, { i: -1, u: 0 }); if (s.kind === 'out') s.c.ped = null; this.next(); }
  next() {
    const s = this.now, was = s.steps[s.i]?.key, st = s.steps[++s.i];
    s.u = 0; s.off = null; s.fresh = s.kind === 'in' && (!was || was === 'go');
    if (!st) { this.end(); return; }
    if (s.c) { s.c.drv.boards = st.key === 'in' || st.key === 'out'; if (s.kind === 'in' && s.c.kind === 'bike' && st.key === 'in') s.c.rest = Math.max(s.c.rest || 0, st.duration + 0.5); }          // (it settles on its wheels meanwhile, and gets straight)
    const { ped, holder } = this.body();
    if (st.key === 'go') { const a = moveAction('jog'); pedPlay(ped, { ...a, rate: RUN / (cycleSpeed(a.name) || RUN) }); }
    else pedPlay(ped, { lib: st.lib, name: st.name, loop: 0, freeze: 1, delta: st.key === 'lift' ? 8 : s.fresh ? 4 : 1000, inPlace: st.key === 'lift' });
    if (st.key === 'open' || st.key === 'out' && s.door) this.sound('door', s.c.drv.x, s.c.drv.y, s.c.drv.z, 1, { model: s.c.item.model });
    s.told = false;
    if (st.key !== 'go' && st.key !== 'lift' && !s.world) { this.lineUp(s, st, 0, holder); holder.updateMatrixWorld(true); }
  }
  // Given up (he is taken to another place, he dies): nothing more happens of it
  cancel() {
    const s = this.now;
    this.turnId = (this.turnId || 0) + 1;
    if (!s) return;
    if (s.door) this.swing(s.c, s.door, 0);
    if (s.c) { s.c.ped = null; s.c.drv.boards = false; }
    this.now = null;
  }
  // The rest of it at once (a key that drives, another action of the project)
  finish() {
    const s = this.now;
    if (!s) return;
    if (s.kind === 'fall') { this.up(s); return; }
    if (s.kind === 'out' && !s.gone) { s.gone = true; s.left?.(this.placeOf(s)); }
    if (s.door) this.swing(s.c, s.door, 0);
    this.now = null; this.turnId = (this.turnId || 0) + 1;
    s.c.ped = null; s.c.drv.boards = false;
    this.landed?.(s);
  }
  end() { this.finish(); }

  tick(dt, keys = false) {
    this.t += dt;
    const s = this.now, late = this.shutLater;
    if (late && (late.t -= dt) < 0.45) { this.swing(late.c, late.door, Math.max(0, late.t / 0.45)); if (late.t <= 0) this.shutLater = null; }
    if (!s) return false;
    if (s.kind === 'fall') { this.fall(dt, s, keys); return !!this.now; }
    const st = s.steps[s.i];
    s.u += dt;
    // (on the way to the door, a key he walks with takes him back)
    if (keys && st.key === 'go' && s.u > 0.2) { this.cancel(); this.landed?.(null); return false; }
    // (a key he drives or walks with cuts the shutting of the door)
    if (keys && s.u > 0.12 && (st.key === 'shut' || st.key === 'close')) { this.finish(); return false; }
    const { holder } = this.body(), c = s.c, u = clamp(s.u / Math.max(0.01, st.duration), 0, 1);
    if (st.key === 'go') {
      const p = this.along(st.way, s.u * RUN), g = this.col.floor(p.x, p.y, s.from.z + 1.2, s.from.z - 1.2);
      holder.position.set(p.x, p.y, (g ? g.z : s.from.z) + 1);
      holder.rotation.set(0, 0, p.heading);
    } else if (st.key === 'lift') this.raise(s, s.u);
    else if (s.world) { holder.position.set(s.world.x, s.world.y, s.world.z + 1); holder.rotation.set(0, 0, s.world.heading); } else {
      this.lineUp(s, st, u, holder);
      const when = DOOR[st.key];
      if (s.door && when) {
        const k = clamp((u - when[0]) / (when[1] - when[0]), 0, 1), e = k * k * (3 - 2 * k), shuts = st.key === 'shut' || st.key === 'close';
        this.swing(c, s.door, shuts ? 1 - e : e);
        if (shuts && k >= 1 && !s.told) { s.told = true; this.sound('doorShut', c.drv.x, c.drv.y, c.drv.z, 1, { model: c.item.model }); }
      }
    }
    holder.updateMatrixWorld(true);
    if (s.u >= st.duration) {
      if (st.key === 'out') { s.gone = true; s.left?.(this.placeOf(s)); if (this.now !== s) return true; }
      this.next();
    }
    return !!this.now;
  }
  // His place beside the vehicle while he gets in or out, as in the game: on his feet on the ground, straight, at the door; at the height and with the turn of
  // the vehicle from the middle of the way in on, and until the middle of the way out. He slides there in LINES s from where he was
  lineUp(s, st, u, holder) {
    const pose = poseOf(s.c), on = st.key === 'in' ? Math.min(1, u * 2) : st.key === 'out' ? Math.min(1, (1 - u) * 2) : st.key === 'shut' || st.key === 'slide' ? 1 : 0, at = V.set(s.stand.x, s.stand.y, s.stand.z).applyMatrix4(pose);
    Q.setFromRotationMatrix(pose);
    if (on < 1) {
      const yaw = s.c.drv.yaw, g = this.col.floor(at.x, at.y, at.z + 0.6, at.z - 1.6), flat = Q2.setFromAxisAngle(AXIS, yaw);
      if (g && Math.abs(g.z + 1 - at.z) < HIGH) { at.z = g.z + 1 + (at.z - g.z - 1) * on; Q.slerp(flat, 1 - on); }
    }
    if (s.fresh) {
      s.off ||= { x: holder.position.x - at.x, y: holder.position.y - at.y, z: holder.position.z - at.z, q: holder.quaternion.clone() };
      const left = Math.max(0, 1 - s.u / LINES);
      if (left) { at.x += s.off.x * left; at.y += s.off.y * left; at.z += s.off.z * left; Q.slerp(s.off.q, left); }
    }
    holder.position.copy(at); holder.quaternion.copy(Q);
  }
  // Where he stands beside the vehicle, on the ground: { x, y, z (the feet), heading }
  placeOf(s) {
    if (s.world) return s.world;
    const p = V.set(s.stand.x, s.stand.y, s.stand.z).applyMatrix4(poseOf(s.c)), g = this.col.floor(p.x, p.y, p.z + 0.6, p.z - 2.5);
    return { x: p.x, y: p.y, z: g ? g.z : p.z - 1, heading: s.c.drv.yaw };
  }
  // Room for him there: no wall between the vehicle and the place, and ground under it
  free(c, stand) {
    const p = V.set(stand.x, stand.y, stand.z).applyMatrix4(poseOf(c)).clone(), d = c.drv, dx = p.x - d.x, dy = p.y - d.y, l = Math.hypot(dx, dy) || 1, out = [];
    this.col.near(p.x, p.y, p.z, 4);
    const list = this.col.list.filter(o => o.uid !== c.uid), g = this.col.floor(p.x, p.y, p.z + 0.4, p.z - 2.6, list);
    if (!g || g.nz < 0.6 || g.z > p.z - 0.3) return false;
    if (this.col.ray(d.x, d.y, g.z + 1.1, dx / l, dy / l, 0, l + 0.3, { list })) return false;
    return !this.col.contacts(p.x, p.y, g.z + 1, 0.3, out, list).some(k => k.nz < 0.65 && k.depth > 0.05);
  }
  // The way to the door on foot, round the vehicle: { length, points }, or null when there is no room beside the door
  way(c, from, stand) {
    if (!this.free(c, stand)) return null;
    const inv = poseOf(c).clone().invert(), a = new THREE.Vector3(from.x, from.y, from.z + 1).applyMatrix4(inv), b = stand, B = c.box, half = c.drv.flies ? Math.min(B.max.x, 1.8) : B.max.x, X = half + 0.35, F = B.max.y + 0.4, R = B.min.y - 0.4, x = half - 0.15;           // (he goes under the wings)
    const cuts = (p, q) => {                                        // (the straight way goes through the vehicle)
      for (let i = 1; i < 16; i++) { const u = i / 16, px = p.x + (q.x - p.x) * u, py = p.y + (q.y - p.y) * u; if (Math.abs(px) < x && py < B.max.y - 0.1 && py > B.min.y + 0.1) return true; }
      return false;
    };
    let mid = [];
    if (cuts(a, b)) {
      const s = Math.sign(a.x) || 1, e = Math.sign(b.x) || -1, ends = [F, R].map(y => [{ x: s * X, y }, { x: e * X, y }]).map(m => [...(Math.abs(a.x) < X && Math.abs(a.y - m[0].y) < 0.8 ? [] : [m[0]]), m[1]]);
      const long = (m) => [a, ...m, b].reduce((n, p, i, all) => (i ? n + Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) : 0), 0);
      mid = long(ends[0]) <= long(ends[1]) ? ends[0] : ends[1];
    }
    const pts = [a, ...mid, b].map(p => new THREE.Vector3(p.x, p.y, 0).applyMatrix4(poseOf(c)));
    pts[0].set(from.x, from.y, 0);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return { length, points: pts, heading: from.heading };
  }
  along(way, l) {
    const P = way.points;
    for (let i = 1; i < P.length; i++) {
      const dx = P[i].x - P[i - 1].x, dy = P[i].y - P[i - 1].y, k = Math.hypot(dx, dy);
      if (l <= k || i === P.length - 1) {
        const u = k ? Math.min(1, l / k) : 1, want = k > 0.05 ? Math.atan2(-dx, dy) : way.heading;
        way.heading += turn(want - way.heading) * 0.25;
        return { x: P[i - 1].x + dx * u, y: P[i - 1].y + dy * u, heading: way.heading };
      }
      l -= k;
    }
    return { x: P[0].x, y: P[0].y, heading: way.heading };
  }

  // ---- the doors
  door(c, seat) {
    const name = seat ? 'door_rf' : 'door_lf', found = c.node.children[0]?.children.filter(o => o.isMesh && o.userData.frameName?.startsWith(name) && o.visible) || [];
    return found.length ? { parts: found, way: seat ? 1 : -1 } : null;
  }
  swing(c, door, open) {
    for (const o of door.parts) {
      let q = this.doors.get(o);
      if (!q) this.doors.set(o, q = o.quaternion.clone());
      o.quaternion.copy(q).multiply(Q.setFromAxisAngle(AXIS, door.way * WIDE * open));
      o.updateMatrix(); o.updateMatrixWorld(true);
      if (!open) { o.quaternion.copy(q); this.doors.delete(o); }
    }
  }

  // ---- falling
  // Off a bike that hit something, or out of a vehicle that moves: he flies, slides on the ground and gets up. hits: how much it hurts (points)
  // falls: which way he falls (none: by where he goes); own: uid of the bike he fell off
  throw({ x, y, z, vx, vy, vz, heading, hits = 0, roll = null, falls = '', own = null }) {
    if (this.now) this.finish();
    const { ped, holder } = this.body(), back = -Math.sin(heading) * vx + Math.cos(heading) * vy >= 0;
    this.turnId = (this.turnId || 0) + 1;
    // (thrown ahead he falls on his face; hit from the front, on his back)
    const name = falls || (back ? 'KO_skid_back' : 'KO_skid_front'), s = this.now = { kind: 'fall', x, y, z, vx, vy, vz, heading, t: 0, still: 0, face: name === 'KO_skid_back', hits, own, up: 0, ground: false, long: 0.95 };
    pedClip('ped', name).then((k) => { if (k) s.long = k.duration; });
    pedPlay(ped, roll ? { lib: roll.lib, name: roll.name, loop: 0, freeze: 1, delta: 10, inPlace: true } : { lib: 'ped', name, loop: 0, freeze: 1, delta: 10 });
    holder.rotation.set(0, 0, heading);
  }
  // He opens the door and throws himself out: he rolls beside the vehicle, on with it at first, and gets up (off a bike, he lets it go on under him and lands on
  // his feet). false when there is no room for it
  async jumpOut(c, set, side, left) {
    const id = this.turnId, clip = async (lib, name, right) => { const k = await pedClip(lib, name); return k?.from ? { lib, name, ...k, right } : null; };
    const d = c.drv, clear = (r) => { const k = r ? 1 : -1; this.col.near(d.x, d.y, d.z, 5); return !this.col.ray(d.x, d.y, d.z + 0.3, d.m[0] * k, d.m[3] * k, d.m[6] * k, c.box.max.x + 1, { list: this.col.list.filter(o => o.uid !== c.uid && !o.body) }); };
    if (!set.bike && !clear(side === 'RHS')) return false;
    const roll = set.bike ? await clip(set.lib, `${set.lib === 'wayfarer' ? 'WF' : set.lib}_getoffBACK`, false) : await clip('ped', `CAR_rollout_${side}`, side === 'RHS');
    if (id !== this.turnId || this.now || !roll) return false;
    const at = seatOf(c.node, roll.right ? 1 : 0) || { x: 0, y: 0, z: 0 }, p = V.set(at.x, at.y, at.z).applyMatrix4(c.node.matrixWorld).clone(), door = set.bike ? null : this.door(c, roll.right ? 1 : 0), heading = d.yaw, v = { x: d.vx, y: d.vy, z: d.vz };
    pedRootAt(roll.lib, roll.name, 0);                               // (its way is read now)
    const sx = p.x + Math.cos(heading) * roll.from.x - Math.sin(heading) * roll.from.y, sy = p.y + Math.sin(heading) * roll.from.x + Math.cos(heading) * roll.from.y;
    if (door) { this.sound('door', d.x, d.y, d.z, 1, { model: c.item.model }); this.swing(c, door, 1); this.shutLater = { c, door, t: 0.9 }; }
    left?.({ x: sx, y: sy, z: Math.max(d.low, p.z - 1), heading, thrown: !!set.bike });
    this.throw({ x: sx, y: sy, z: Math.max(d.low + 0.05, p.z - 1), vx: 0, vy: 0, vz: 0, heading, roll });
    Object.assign(this.now, { face: true, rolls: { lib: roll.lib, name: roll.name, long: roll.duration, x: p.x, y: p.y, v, away: AWAY[set.bike ? 'bike' : 'car'], stands: !!set.bike } });
    return true;
  }
  // The roll itself: the way of the animation, and the one of the vehicle for a moment
  tumble(dt, s) {
    const r = s.rolls, was = [s.x, s.y], k = Math.pow(0.96, dt * 50), at = pedRootAt(r.lib, r.name, Math.min(s.t, r.long)), c = Math.cos(s.heading), n = Math.sin(s.heading);
    if (s.t < r.away) { r.x += r.v.x * dt; r.y += r.v.y * dt; r.v.x *= k; r.v.y *= k; }
    if (at) { s.x = r.x + c * at.x - n * at.y; s.y = r.y + n * at.x + c * at.y; }
    const dx = s.x - was[0], dy = s.y - was[1], l = Math.hypot(dx, dy);
    this.col.near(s.x, s.y, s.z, 3);
    const list = this.col.list.filter(o => !o.body && o.kind !== 'vehicles'), h = l > 0.001 ? this.col.ray(was[0], was[1], s.z + 0.5, dx / l, dy / l, 0, l + 0.35, { list }) : null;
    // (a wall stops him where he is)
    if (h && h.nz < 0.7) { r.x += was[0] - s.x; r.y += was[1] - s.y; s.x = was[0]; s.y = was[1]; r.v.x = r.v.y = 0; }
    s.vz -= LIMITS.gravity * dt; s.z += s.vz * dt;
    const g = this.col.floor(s.x, s.y, s.z + 0.9, s.z - 0.4, list), level = this.walker.water?.(s.x, s.y, s.z + 1) ?? null;
    if (level !== null && level > s.z + 0.9 && (!g || level > g.z + LIMITS.wade)) { this.up(s); return; }
    if (g && s.z <= g.z + 0.02) { if (!s.ground) { s.ground = true; this.sound('feet', s.x, s.y, g.z, 1); s.hits += fallHurt(-s.vz); } s.z = g.z; s.vz = 0; }
    // (no ground under him any more: he falls as anybody)
    else if (s.vz < -6) { s.rolls = null; s.vx = dx / dt; s.vy = dy / dt; return; }
    if (s.t >= r.long) { if (r.stands) { this.up(s); return; } s.rolls = null; s.up = 0.001; pedPlay(this.body().ped, { lib: 'ped', name: 'getup_front', loop: 0, freeze: 1, delta: 8 }); }
  }
  // Who gets up where a vehicle lies (his own bike, most of the time) does it beside it, not on top. null: there is none
  beside(s) {
    this.col.near(s.x, s.y, s.z, 3);
    const { list } = this.col, bodies = list.filter(c => c.kind === 'vehicles'), rest = list.filter(c => c.kind !== 'vehicles');
    const clear = (x, y, z) => [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([a, b]) => !this.col.floor(x + a, y + b, z + 1.8, z + 0.1, bodies));
    if (clear(s.x, s.y, s.z)) return null;
    for (const far of [0.5, 0.8, 1.1, 1.5]) for (let i = 0; i < 12; i++) {
      const a = s.heading + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI / 6, x = s.x + Math.cos(a) * far, y = s.y + Math.sin(a) * far, g = this.col.floor(x, y, s.z + 0.5, s.z - 0.6, rest);
      if (g && clear(x, y, g.z) && !this.col.ray(s.x, s.y, s.z + 0.8, Math.cos(a), Math.sin(a), 0, far + 0.4, { list: rest })) return { x, y, z: g.z };
    }
    return null;
  }
  fall(dt, s, keys) {
    const { ped, holder } = this.body(), k = this.walker;
    s.t += dt;
    if (s.rolls && !s.up) { this.tumble(dt, s); if (this.now !== s) return; if (s.hits > 0 && s.ground) { const n = s.hits; s.hits = 0; if (this.hurt(n)) { this.now = null; k.place(s.x, s.y, s.z + 0.03, s.heading); return; } } }
    else if (!s.up) {
      s.vz -= LIMITS.gravity * dt;
      const v = Math.hypot(s.vx, s.vy, s.vz), l = v * dt;
      this.col.near(s.x, s.y, s.z, 3 + l);
      const list = this.col.list.filter(c => c.uid !== s.own), flat = Math.hypot(s.vx, s.vy);                       // (his own bike does not hold him)
      if (flat > 0.3) {
        const h = this.col.ray(s.x, s.y, s.z + 0.5, s.vx / flat, s.vy / flat, 0, flat * dt + 0.45, { list });
        if (h && h.nz < 0.7) { const n = s.vx * h.nx + s.vy * h.ny; if (n < 0) { if (n < -2) this.sound('feet', s.x, s.y, s.z, 1); s.vx -= n * h.nx; s.vy -= n * h.ny; } }
      }
      const z0 = s.z;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const g = this.col.floor(s.x, s.y, Math.max(z0, s.z) + 0.6, s.z - 0.3, list), level = k.water?.(s.x, s.y, s.z + 1) ?? null;
      if (level !== null && level > s.z + 0.9 && (!g || level > g.z + LIMITS.wade)) { this.up(s); return; }          // (he falls into the water: he swims)
      if (g && s.z <= g.z + 0.02) {
        if (!s.ground) { s.ground = true; const hit = -s.vz; if (hit > 5) this.sound('feet', s.x, s.y, g.z, 1); s.hits += fallHurt(hit); }
        s.z = g.z; s.vz = 0;
        const slow = Math.max(0, 1 - SLIDES * dt / Math.max(0.01, flat));
        s.vx *= slow; s.vy *= slow;
      }
      if (s.hits > 0 && s.ground) { const n = s.hits; s.hits = 0; if (this.hurt(n)) { this.now = null; k.place(s.x, s.y, s.z + 0.03, s.heading); return; } }
      s.still = s.ground && Math.hypot(s.vx, s.vy) < 0.4 ? s.still + dt : 0;
      if (!s.dies && (s.still > 0 && s.t > s.long || s.t > 9)) { s.up = 0.001; s.aside = this.beside(s); pedPlay(ped, { lib: 'ped', name: s.face ? 'getup_front' : 'getup', loop: 0, freeze: 1, delta: 8 }); }
    } else {
      if (s.aside) { const e = Math.min(1, dt / Math.max(dt, UP * 0.7 - s.up)); s.x += (s.aside.x - s.x) * e; s.y += (s.aside.y - s.y) * e; s.z += (s.aside.z - s.z) * e; }
      s.up += dt;
      if (s.up >= UP || keys && s.up > 1.05) { this.up(s); return; }
    }
    Object.assign(k, { x: s.x, y: s.y, z: s.z, speed: 0, vx: 0, vy: 0, vz: 0, heading: s.heading, mode: 'ground' });
    holder.position.set(s.x, s.y, s.z + 1);
    holder.rotation.set(0, 0, s.heading);
    holder.updateMatrixWorld(true);
  }
  up(s) { this.now = null; this.walker.place(s.x, s.y, s.z + 0.03, s.heading); this.landed?.(s); }

  // Everything as it was: the doors shut
  dispose() {
    this.now = null; this.turnId = (this.turnId || 0) + 1;
    this.shutLater = null;
    for (const [o, q] of this.doors) { o.quaternion.copy(q); o.updateMatrix(); }
    this.doors.clear();
  }
}
