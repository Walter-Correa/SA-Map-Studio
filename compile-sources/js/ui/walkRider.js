// SPDX-License-Identifier: MPL-2.0
// How who drives sits in "Test in editor", as in the game: his hands go with the wheel and he looks back in reverse, each kind of vehicle with its own
// animations; who rides a bike leans with it and with his weight, puts a foot on the ground when it stops and walks it back; who rides a bicycle pedals,
// stands on the pedals, coasts and hops. The poses are not played: how far he leans is how far into them he is.
import { pedMix, pedGrips } from '../world/pedAnim.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The sets of who sits at a wheel: how he sits, to the left, to the right, and looking back (none: he does not)
const CAR = { sit: 'CAR_sit', l: 'Drive_L', r: 'Drive_R', slowL: 'Drive_L_slow', slowR: 'Drive_R_slow', back: 'CAR_LB' }, LOW = { sit: 'CAR_Lsit', l: 'Drive_LO_L', r: 'Drive_LO_R', side: 'CAR_sitpLO' };
const BOAT = { sit: 'DRIVE_BOAT', l: 'DRIVE_BOAT_L', r: 'DRIVE_BOAT_R', back: 'DRIVE_BOAT_back' }, KART = { sit: 'KART_drive', l: 'KART_L', r: 'KART_R', back: 'KART_LB' };
const TRUCK = { sit: 'Drive_truck', l: 'Drive_truck_L', r: 'Drive_truck_R', back: 'Drive_truck_back' };
const STANDS = new Set([430, 453, 454, 472, 473, 484]);                   // the boats steered standing: Predator, Reefer, Tropic, Coastguard, Dinghy, Marquis
const CART = new Set([539, 571]), BIG = new Set([406, 444, 486, 531, 532, 556, 557, 572]);     // (the Vortex; the Dozer, the tractors, the mower, the monsters...)
const IS_LOW = 4;                                                         // in the flags of the model (handling.cfg)
const WHEEL = 0.61, SLOW = 20.8, FULL = 0.22 / 0.133;                      // rad: the wheel all the way; m/s: under it the hands cross on the wheel; how soon the pose is whole
const RIDDEN = { wayfarer: 'WF' };
const RIDE_SHOWN = 0.56;                                                  // how far a pose is before it is the only one

const carSet = (def, low) => (def.vehicleType === 'boat' ? (STANDS.has(def.id) ? BOAT : CAR) : CART.has(def.id) || def.anims === 'kart' ? KART : BIG.has(def.id) || def.anims === 'truck' ? TRUCK : low ? LOW : CAR);
// (who never drove much holds the wheel in another way: the player of a new game)
const NEW = '_weak';
const gripOf = (node) => { const m = node?.children[0]?.userData?.dummies?.bargrip; return m ? [Math.abs(m.elements[12]), m.elements[13], m.elements[14]] : null; };
const isBike = (def) => def?.vehicleType === 'bike' || def?.vehicleType === 'bmx' || def?.vehicleType === 'quad';
const prefix = (lib) => RIDDEN[lib] || lib;

// How somebody sits in a vehicle (its line of vehicles.ide), at the wheel (seat 0) or as a passenger. hd: its line of handling.cfg, when it is known
export function ridePose(def, seat, hd = null, me = false) {
  const lib = String(def?.anims || 'null').toLowerCase();
  if (isBike(def)) return { lib, name: seat && def.vehicleType !== 'bmx' ? `${prefix(lib)}_Passenger` : `${prefix(lib)}_Ride`, loop: 1, delta: 1000 };
  const set = carSet(def || {}, hd?.model & IS_LOW);
  return { lib: 'ped', name: seat ? set.side || 'CAR_sitp' : set.sit + (me && set === CAR ? NEW : ''), loop: 1, delta: 1000 };
}

// A bicycle: how fast its pedals go for its speed (m per 1/50 s), and how much the frame sways while he pedals and while he stands on the pedals
const BMX = { sprint: 0.3, pedal: 0.07, pace: (v) => Math.min(2.5, 3 * v) }, MTB = { sprint: 0.087, pedal: 0.02, pace: (v, d) => Math.min(2, 5 * v / Math.max(0.12, Math.max(1, d.gear) / Math.max(1, d.gears.length - 1) * d.vMax - 0.05)) };
const LEVEL = [0.24, 0.74];                                               // parts of a turn where the two pedals are at the same height: he coasts there
const TAP = { each: 0.17, fades: 0.35, from: 0.6, gap: 0.4 };             // the throttle pressed again and again: how much each press adds, what is lost in a s, from how much on he stands up
const HOP = { charge: 0.5, to: 0.6, rate: 1.5, up: 0.057, after: 0.1 };    // s until it is as strong as it gets, the part of the animation he waits in, how fast the rest goes
// Where the right hand holds a bicycle that does not say it, in its own axes, and how far who rides it goes ahead and back with it, whole (rad): the
// springs give way under his weight, and the game draws the bicycle level
const GRIP = { choppa: [0.25, 0.21, 0.69], other: [0.25, 0.29, 0.525] }, BENDS = { bmx: [0.127, 0.173], mtb: [0.102, 0.17], choppa: [0.09, 0.144] };

export class Rider {
  // c: the vehicle (ui/walkCars.js), ped: who drives it
  constructor(c, ped) {
    const { def } = c, lib = String(def.anims || 'null').toLowerCase(), pre = prefix(lib);
    Object.assign(this, { c, ped, uid: c.uid, side: 0, stick: 0, fore: 0, still: 0, push: 0, walk: 0 });
    this.bike = isBike(def); this.quad = def.vehicleType === 'quad'; this.cycle = def.vehicleType === 'bmx';
    const add = (l, names) => names.map(name => (name ? { lib: l, name, w: 0 } : null));
    if (this.bike) {
      this.poses = add(lib, [`${pre}_Left`, `${pre}_Right`, `${pre}_Fwd`, `${pre}_Back`, this.quad ? null : `${pre}_Still`, this.quad ? `${pre}_reverse` : `${pre}_pushes`]);
      if (this.cycle) { [this.pedal, this.sprint, this.hop] = add(lib, [`${pre}_pedal`, `${pre}_sprint`, `${pre}_bunnyhop`]); Object.assign(this, { turn: LEVEL[0], tap: 0, tapAt: 9, stands: 0, runs: 0, was: 0, held: 0, jump: 0, look: lib === 'mtb' ? MTB : BMX, grip: gripOf(c.node) || GRIP[lib] || GRIP.other, bends: BENDS[lib] || BENDS.bmx }); }
    } else {
      const set = this.set = carSet(def, c.drv.hd.model & IS_LOW);
      this.poses = add('ped', set === CAR ? ['Drive_L_weak', 'Drive_R_weak', 'Drive_L_weak_slow', 'Drive_R_weak_slow', `CAR_LB${NEW}`] : [set.l, set.r, set.slowL, set.slowR, set.back]);
    }
    pedMix(ped, [this.pedal, this.sprint, ...this.poses, this.hop].filter(Boolean));
  }
  stop() { pedMix(this.ped, null); pedGrips(this.ped, null); if (this.cycle) { this.c.crank = null; this.c.bend = 0; Object.assign(this.c.drv, { sway: 0, effort: 0, keeps: false, coasts: false }); } }

  tick(dt, input) { if (this.bike) this.ride(dt, input); else this.drive(dt); }

  // At a wheel
  drive(dt) {
    const d = this.c.drv, [l, r, slowL, slowR, back] = this.poses, steer = clamp(Math.abs(d.steer) / WHEEL, 0, 1), slow = !!slowL && Math.abs(d.forward) < SLOW;
    if (back) back.w = clamp(back.w + (d.gas < 0 && d.forward < -0.05 ? 4 : -4) * dt, 0, 1);
    const free = 1 - (back?.w || 0);
    // (over 0: to the left. Straight again, the hands take a moment)
    for (const [m, on] of [[l, d.steer > 0 && !slow], [r, d.steer < 0 && !slow], [slowL, d.steer > 0 && slow], [slowR, d.steer < 0 && slow]]) if (m) { m.w = steer > 0.01 ? (on ? steer * free : 0) : Math.max(0, m.w - 4 * dt); if (on) m.t = Math.min(1, steer * FULL); }
  }

  // On a bike, a bicycle or a quad
  ride(dt, input) {
    const { c } = this, d = c.drv, ts = dt * 50, ease = (k) => 1 - Math.pow(k, ts), v = d.forward / 50, up = Math.asin(clamp(d.m[7], -1, 1)), [l, r, fwd, back, still, walks] = this.poses;
    const goes = v < 0 && -v < 1.5 * Math.abs(d.vBack), away = v < 0 && !goes;                     // (rolling back faster than he can walk it, he only holds on)
    const side = away ? 0 : this.quad ? -(input.steer || 0) : clamp((d.lean || 0) / ((d.hd.bike?.fullLean || 38) / 57.3), -1, 1);
    this.side += (side - this.side) * ease(this.quad ? 0.93 : 0.86);
    this.stick += ((input.nose || 0) - this.stick) * ease(0.785);
    let to = this.stick;
    if (d.pedal > 0.5 && v > 0.01) to = Math.max(to, 0.1);
    else if (d.gas > 0.5 && !(input.nose > 0) && v > 0 && v < d.vMax * 0.3) to = Math.min(to, -0.3);
    if (up > 0.35 && d.wheels[1].on && !d.wheels[0].on) to = Math.max(to, 0.25);
    this.fore += (away ? 0 : to * clamp(1 - (Math.abs(side) - 0.3) / 0.26, 0, 1)) * ease(0.89) - this.fore * ease(0.89);
    const slow = Math.abs(v) < 0.02;
    this.still = clamp(this.still + (slow && d.contacts ? 2 : -4) * dt, 0, 1); this.push = clamp(this.push + (goes && !slow && d.gas < 0 ? 4 : -4) * dt, 0, 1);
    this.walk = !this.push ? 0 : this.quad ? 1 : (this.walk + dt / (walks.clip?.duration || 0.8)) % 1;
    const s = Math.abs(this.side), f = Math.abs(this.fore), all = Math.hypot(s, f) || 1, rest = Math.max(0, 1 - this.still - this.push);
    const a = (s > RIDE_SHOWN ? 1 : f > RIDE_SHOWN ? 0 : s / all) * rest, b = (s > RIDE_SHOWN ? 0 : f > RIDE_SHOWN ? 1 : f / all) * rest;
    let kept = 1;
    if (this.cycle) kept = 1 - this.pedals(dt, input, v, rest);
    l.w = this.side < 0 ? a * kept : 0; r.w = this.side > 0 ? a * kept : 0; l.t = r.t = s; fwd.w = this.fore > 0 ? b * kept : 0; back.w = this.fore < 0 ? b * kept : 0; fwd.t = back.t = f;
    if (still) still.w = this.still * kept;
    walks.w = this.push; walks.t = this.walk;
  }

  // The pedals of a bicycle. Gives how much of him is on them
  pedals(dt, input, v, rest) {
    const { c, pedal, sprint, hop, look } = this, d = c.drv, gas = (input.gas || 0) > 0;
    // (the throttle pressed again and again: he stands on the pedals, and the bicycle goes as if it was held)
    this.tapAt += dt;
    if (gas && !this.was) { if (this.tapAt < TAP.gap) this.tap = Math.min(1, this.tap + TAP.each); this.tapAt = 0; }
    this.was = gas;
    if (this.tapAt > TAP.gap) this.tap = Math.max(0, this.tap - 2 * dt); else this.tap = Math.max(0, this.tap - TAP.fades * dt);
    const hard = this.tap > TAP.from, limit = hard ? 0.7 : 0.4, hops = this.leap(dt, input);
    d.effort = Math.max(this.stands, d.keeps ? this.tap * 0.25 : 0); d.keeps = this.tap > 0 && this.tapAt < TAP.gap;
    const bent = Math.abs(this.side) >= limit || this.stick >= limit;
    d.coasts = bent && v > 0.02;
    const on = !hops && !bent && v > 0.01 && this.push === 0;
    this.runs = clamp(this.runs + (on ? 4 : -4) * dt, 0, 1); this.stands = clamp(this.stands + (hard && on ? 2 : -4) * dt, 0, 1);
    // (with no throttle the pedals go on until they are level, and stay there)
    if (on) {
      const step = look.pace(v, d) * dt / (pedal.clip?.duration || 0.73);
      if (gas || d.keeps) this.turn = (this.turn + step) % 1;
      else { const next = LEVEL.map(q => (q - this.turn + 1) % 1).sort((x, y) => x - y)[0]; this.turn = (this.turn + Math.min(step, next < 0.98 ? next : 0)) % 1; }
    } else if (this.runs === 0) { const q = this.side < -0.3 ? 0.5 : this.side > 0.3 ? 0 : 0.25, e = ((q - this.turn + 1.5) % 1) - 0.5; this.turn = (this.turn + e * Math.min(1, dt * 8) + 1) % 1; }
    const w = this.runs * rest;
    pedal.w = w * (1 - this.stands); sprint.w = w * this.stands; pedal.t = sprint.t = this.turn;
    hop.w = hops ? Math.min(1, (hop.w || 0) + 8 * dt) : Math.max(0, (hop.w || 0) - 4 * dt);
    c.crank = -this.turn * 2 * Math.PI;
    d.sway = Math.sin(this.turn * 2 * Math.PI) * (look.pedal * (gas ? 1 - this.stands : 0) + look.sprint * this.stands) * w;
    // (standing on one wheel it is the bicycle that goes up)
    c.bend = (!d.wheels[0].on && d.wheels[1].on && d.m[7] > 0.1 ? 0 : -this.fore * this.bends[this.fore > 0 ? 0 : 1] - 0.06 * Math.abs(this.side)) * (1 - this.still);
    pedGrips(this.ped, { node: c.node, at: this.grip, right: 1 - this.push, left: 1 });
    return w * (1 - hop.w) + hop.w;
  }
  // The hop: the button held he goes down, let go he jumps with it. True while it lasts
  leap(dt, input) {
    const d = this.c.drv, { hop } = this;
    if (this.jump) {
      this.jump += dt; hop.t = Math.min(1, HOP.to + (this.jump * HOP.rate) / 0.33);
      if (!this.sent && this.jump >= HOP.after) { this.sent = true; if (d.contacts) d.hop(HOP.up * (1 + this.power)); }
      if (this.jump > 0.7 || (this.jump > 0.3 && d.contacts)) { this.jump = 0; this.held = 0; }
      return this.jump > 0;
    }
    if (input.boost && (this.held || d.contacts >= 2)) { this.held = Math.min(HOP.charge, this.held + dt); hop.t = HOP.to * this.held / HOP.charge; return true; }
    if (this.held) { this.power = this.held / HOP.charge; this.jump = 0.001; this.sent = false; return true; }
    return false;
  }
}
