// SPDX-License-Identifier: MPL-2.0
// The body of "Test in editor" (ui/walkTest.js): a person the size of CJ that walks, runs, sprints, jumps, falls and floats on the water against
// the collision of world/walkCol.js. The body is a column of spheres: the ones of the legs start above the highest step, so a step lower than
// that does not stop him and the line under the feet takes him up onto it; a higher one stops the spheres. The ground he stands on is the
// highest surface under the spheres of his feet; steeper than the slope of the game, he slides off it. A jump at a wall he can climb takes him up
// onto it, or over it when it is thin (see CLIMB). The numbers come from the game, measured with a script (see LIMITS), not guessed.

import { Swim } from './swim.js';

// What the game allows, measured in GTA San Andreas 1.0 (a CLEO script that drives CJ on courses of objects on the runway of Los Santos and on the
// slopes of the map, and writes where he is frame by frame, with the frame limiter on)
export const LIMITS = {
  radius: 0.34,        // m: half the width of the body (he goes through 0.7 m, not through 0.65 m)
  height: 1.85,        // m: from the feet to the top of the head
  step: 0.45,          // m: the highest step he goes up walking or running (0.44 m yes, 0.46 m no)
  stepSprint: 0.49,    // m: sprinting (0.48 m yes, 0.5 m no)
  stepDown: 0.6,       // m: how far down he follows the ground without falling (stairs, slopes)
  slope: 61.5,         // degrees: the steepest ground he stands on and walks up (61° yes, 62° no)
  steep: 15,           // degrees: on the steep slope surfaces of the game (STEEP_SLIDYGRASS, STEEP_CLIFF) he does not go up from 16°
  walk: 1.57,          // m/s, walking (Alt)
  run: 5.84,           // m/s, running (the normal pace with the keyboard)
  sprint: 9.8,         // m/s, sprinting (Space held)
  jump: 5.81,          // m/s up when he leaves the ground: 0.84 m high
  jumpDelay: 0.23,     // s from the key to leaving the ground (the take-off of the animation; he is seen in the air 0.25 s after it)
  // m/s forward while he takes off, and in the air, by the speed before the jump (standing, walking, running, sprinting): the jump is 3.2 m long
  // standing, 3.4 m walking, 4.7 m running and 6 m sprinting, after 0.9 / 1 / 1.5 / 2 m of take-off
  jumpTakeoff: [[0, 3.7], [1.6, 3.8], [6, 6.1], [10, 8]],
  jumpAir: [[0, 5.7], [1.6, 6], [6, 8.3], [10, 10.7]],
  jumpRoom: 2.7,       // m over the ground: under a ceiling lower than this the jump key does nothing (2.6 m no, 2.8 m yes)
  gravity: 20.1,       // m/s² (the game: 0.008 per frame of 1/50 s)
  fall: 45,            // m/s: the fastest he falls
  wade: 1.2,           // m of water over the feet from which he swims (world/swim.js)
  turn: 12,            // rad/s: how fast he turns to where he goes
  accel: 15,           // m/s²: how fast he gets to the pace (running in 0.43 s, sprinting in 0.52 s, to 90 %)
  stop: 22,            // m/s²: how fast he stops (0.76 m from running, 2.2 m from sprinting)
};
const STEEP_SURF = new Set([17, 18]);                 // STEEP_SLIDYGRASS, STEEP_CLIFF of surfinfo.dat

// Climbing, measured in the same way (walls of objects, more than 250 tries). He takes the ledge by himself at the end of the take-off of a jump, or in
// the air while the jump still takes him forward; he pulls himself up with no key, and no key stops him. A fall with no jump never takes a ledge.
export const CLIMB = {
  reach: 1.84,         // m ahead of his middle: the farthest wall he takes
  low: 0.99,           // m over the feet: the lowest ledge (a lower one he jumps onto)
  high: 3.52,          // m over the feet: the highest ledge from the ground (3.5 m yes, 3.55 m no)
  highAir: 3.05,       // m over the feet: the highest one in the air
  fall: 9.9,           // m/s: falling faster than this he no longer takes a ledge
  angle: 67,           // degrees between the way he goes and the wall (60° yes, 75° no)
  thin: 0.41,          // m: a wall thinner than this he goes over, a thicker one he stands on
  behind: 0.75,        // m under the ledge: ground behind a thin wall higher than this holds him: he stands instead of going over
  up: 46,              // degrees: a top that goes up away from him, steeper than this, he refuses
  down: 41.5,          // degrees: a top that goes down away from him, steeper than this, he goes over
  round: 0.4,          // m from the side to the crest of a round top: farther, he refuses
  head: 2.25,          // m free over the ledge, from its edge to 0.3 m in (2.3 m yes, 2.2 m no)
  headIn: 2.07,        // m free 0.5 m in (2.1 m yes, 2.05 m no)
  floor: 0.55,         // m of floor before a higher wall behind the ledge
  speed: 10.5,         // m/s: how fast he gets to the ledge
  hold: 0.4,           // m from the wall, with his middle at the height of the ledge, while he pulls himself up
  stand: 0.8,          // s of pulling himself up; then he stands 0.15 m inside the edge
  standIn: 0.15,
  over: 0.96,          // s of going over; then he is 0.53 m past the face, at the same height, and falls forward at 0.9 m/s
  overIn: 0.53, overSpeed: 0.9,
  // A wall he can not climb makes the jump go straight up, 1.33 m high, after the same way forward of the take-off as any jump, when it is in a
  // ball of wallSize m of radius, wall m in front of him: 1.25 m away straight ahead, 1.6 m at 61° (yes at 1.2 and 1.54, no at 1.4 and 1.74)
  wall: 0.9, wallSize: 0.35,
  slide: 0.32,         // of the speed of the jump: how fast he slides along a wall he hit in the air
  wallJump: 7.31, wallDelay: 0.3,
  // A vehicle is never a ledge: in a jump his body slides up its side, so he gets as high as in the jump at a wall and lands on what is low
  // enough (the hood and the roof of the cars, a van; not a bus or a truck). Measured beside six vehicles, standing 0.45 to 2.1 m away and running
  // Out of the water: he takes the edge (up to 2.2 m over the water, 2.4 m no). One up to hangs m over it he climbs at once; from a higher one
  // he hangs, his hands on it, for as long as nothing is pressed. The jump key, held or pressed again, pulls him up (then he goes on as on land),
  // the key to get in a vehicle lets go; no other key does anything
  highWater: 2.3, hangs: 1.2, hang: 1.1, grab: 0.48, pull: 0.92,
  sideSpeed: 4.8,      // m/s forward from there on, at the most
};
// CLIMBABLE 0 in surfinfo.dat
const NO_CLIMB = new Set([17, 18, 45, 46, 47, 50, 52, 53, 57, 60, 62, 70, 158, 166, 168, 169, 170, 175]);
// Where his body is while the animation takes it, from the place that stands still: [s, m forward, m up] (the camera follows this, not the place)
const STAND_PATH = [[0, 0, 0], [0.2, 0, 0.13], [0.4, 0.02, 0.53], [0.5, 0.08, 0.76], [0.6, 0.25, 0.94], [0.8, 0.55, 1]];
const OVER_PATH = [[0, 0, 0], [0.09, 0, 0], [0.49, 0.02, 0.2], [0.69, 0.1, 0.4], [0.79, 0.28, 0.4], [0.89, 0.55, 0.29], [0.96, 0.93, 0]];
// a value of a table of [speed, value] at that speed (straight between the rows)
function byTable(rows, v) {
  if (v <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) if (v <= rows[i][0]) { const [a, va] = rows[i - 1], [b, vb] = rows[i]; return va + (vb - va) * (v - a) / (b - a); }
  return rows[rows.length - 1][1];
}

const SUB = 1 / 60;                 // the longest step of the simulation (s)
const RING = 8;                     // lines under the feet around the middle one
const PUSHES = 4;                   // times the spheres are pushed out of what they went into, at each step
const SQUEEZE = 0.01;               // m into a surface after the pushes that holds him (0.65 m between two walls does, 0.7 m does not)

const isVehicle = (hit) => hit.c?.kind === 'vehicles';

export class Walker {
  constructor(col, limits = LIMITS) {
    this.col = col; this.L = limits;
    this.x = 0; this.y = 0; this.z = 0;        // the feet
    this.heading = 0;                          // rad: 0 = north (+Y), counterclockwise as the game
    this.speed = 0;                            // m/s along the heading, on the ground and in the water
    this.vx = 0; this.vy = 0; this.vz = 0;     // m/s in the air
    this.mode = 'ground';                      // 'ground' | 'air' | 'water' | 'climb'
    this.climb = null;                         // the ledge he is on (see findLedge), with { t: s since he got to it, held: he got to it }
    this.jumpV = null;                         // [m/s east, m/s north] of the jump he is in
    this.straight = false;                     // the jump goes straight up (a wall he can not climb in front of him)
    this.jumped = false;                       // in the air because he jumped (not because the ground ended)
    this.jumpZ = null;                         // the height he jumped from, until the side of a vehicle takes him up
    this.floorN = [0, 0, 1]; this.floorC = null;
    this.fellFrom = null;                      // where the ground ended under him (a fall that was no jump)
    this.events = [];                          // what happened at the last update: { type: 'land' | 'fall' | 'cross' | 'water' | 'jump', ... }
    this.stuckFor = 0; this.pressing = 0;
    this.water = null;                         // (x, y, z) -> level of the water at that place, or null
    this.waterMemo = { k: '', v: null, t: 0 };
    this.cosSlope = Math.cos(limits.slope * Math.PI / 180);
    this.cosSteep = Math.cos(limits.steep * Math.PI / 180);
    this.swim = new Swim(this);
    this.takeoff = 0;                          // s left of the take-off of a jump (he is still on the ground)
    this.setBody();
  }

  setBody() {
    const { radius: r, height: h } = this.L, step = Math.max(this.L.step, this.L.stepSprint || 0);
    // the legs and the body above the step, a sphere at least every 0.7 radius; in the air the feet too
    const lo = step + r, hi = h - r, n = Math.max(1, Math.ceil((hi - lo) / (r * 0.7)));
    this.body = Array.from({ length: n + 1 }, (_, k) => lo + (hi - lo) * k / n);
    const m = Math.max(1, Math.ceil((lo - r) / (r * 0.7)));
    this.legs = Array.from({ length: m }, (_, k) => r + (lo - r) * k / m);
  }

  turnTo(heading, most) { const d = ((heading - this.heading + Math.PI * 3) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; this.heading += Math.max(-most, Math.min(most, d)); }
  place(x, y, z, heading = this.heading) {
    Object.assign(this, { x, y, z, heading, speed: 0, vx: 0, vy: 0, vz: 0, mode: 'air', jumped: false, fellFrom: null, takeoff: 0, climb: null, straight: false, jumpV: null });
    this.swim.start(null); this.swim.breath = 1;
    this.settle = true;                         // (the first fall onto the ground is no fall of the diagnosis)
  }

  get center() { return { x: this.x, y: this.y, z: this.z + 1 }; }     // the place of a person in the game: 1 m above the feet

  // input: { dx, dy (where to go, in the map, length 0 to 1), pace: 'walk' | 'run' | 'sprint', jump (pressed now), drop (pressed now: lets go) }
  update(dt, input) {
    this.events.length = 0;
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(SUB, left);
      this.tick(h, input);
      input = { ...input, jump: false, drop: false, ...(input.swim?.dive ? { swim: { ...input.swim, dive: false } } : null) };
      left -= h;
    }
    return this.events;
  }

  waterAt(x, y, z) {
    if (!this.water) return null;
    const k = `${Math.round(x)}|${Math.round(y)}|${Math.round(z / 4)}`, m = this.waterMemo, now = performance.now();
    if (m.k !== k || now - m.t > 500) { m.k = k; m.v = this.water(x, y, z); m.t = now; }
    return m.v;
  }

  // Thrown through the air (m/s)
  blow(vx, vy, vz) { this.mode = 'air'; this.jumped = false; this.straight = false; this.takeoff = 0; this.fellFrom = null; this.speed = 0; this.z += 0.04; Object.assign(this, { vx, vy, vz }); }
  tick(dt, input) {
    const L = this.L, col = this.col;
    if (!col.near(this.x, this.y, this.z + L.height / 2, L.height + 2)) { this.waiting = true; return; }   // (a collision there is still being read)
    this.waiting = false;
    if (this.mode === 'climb') { this.climbTick(dt, input); return; }
    if (this.mode !== 'water') this.swim.rest(dt);
    const want = Math.min(1, Math.hypot(input.dx || 0, input.dy || 0));
    const px = this.x, py = this.y, pz = this.z;

    // in the water: the level over the feet
    const level = this.mode === 'water' ? null : this.waterAt(this.x, this.y, this.z + 3);
    if (level !== null && level - this.z > L.wade && !(this.mode === 'air' && this.vz > 0)) {
      this.events.push({ type: 'water', x: this.x, y: this.y, z: level, speed: this.mode === 'air' ? -this.vz : 0 });
      if (this.mode === 'ground') this.vz = 0;
      this.mode = 'water'; this.jumped = this.straight = false; this.jumpV = null; this.takeoff = 0; this.fellFrom = null;
      this.swim.start(level); this.swim.goes = Math.min(this.speed, 3);
    }
    if (this.mode === 'water') { this.swim.tick(dt, input); return; }

    // where he faces and how fast he goes
    if (input.slide && this.mode === 'ground' && !(this.takeoff > 0)) {
      // (he goes one way and faces another: the steps of who aims, a roll, the way a blow takes him)
      const s = input.slide;
      if (s.face !== undefined) this.turnTo(s.face, L.turn * dt);
      this.vx = s.vx; this.vy = s.vy; this.speed = Math.hypot(s.vx, s.vy);
    } else if (this.mode !== 'air') {
      if (want > 0.05) this.turnTo(Math.atan2(-input.dx, input.dy), L.turn * dt);
      const pace = L[input.pace] || L.run;
      const target = want > 0.05 ? pace * want : 0;
      const rate = target > this.speed ? L.accel : L.stop;
      if (this.takeoff > 0) {
        // the take-off of a jump: forward at the speed of the jump, then up
        const v = byTable(L.jumpTakeoff, this.jumpFrom);
        this.vx = -Math.sin(this.heading) * v; this.vy = Math.cos(this.heading) * v;
        this.takeoff -= dt;
        if (this.takeoff <= 0) {
          this.takeoff = 0;
          if (!this.straight && this.takeLedge(CLIMB.high)) return;
          const a = this.straight ? 0 : byTable(L.jumpAir, this.jumpFrom);
          this.mode = 'air'; this.vz = this.straight ? CLIMB.wallJump : L.jump; this.jumped = true; this.fellFrom = null; this.jumpZ = this.z;
          this.vx = -Math.sin(this.heading) * a; this.vy = Math.cos(this.heading) * a;
          this.jumpV = [this.vx, this.vy];
          this.events.push({ type: 'jump', x: this.x, y: this.y, z: this.z });
        }
      } else {
        this.speed += Math.max(-rate * dt, Math.min(rate * dt, target - this.speed));
        this.vx = -Math.sin(this.heading) * this.speed; this.vy = Math.cos(this.heading) * this.speed;
        if (this.mode === 'ground' && input.jump && !col.ray(this.x, this.y, this.z + 0.6, 0, 0, 1, L.jumpRoom - 0.6)) {
          this.straight = this.blockedAhead();
          this.takeoff = this.straight ? CLIMB.wallDelay : L.jumpDelay; this.jumpFrom = this.speed; this.events.push({ type: 'takeoff' });
        }
      }
    }
    if (this.mode !== 'ground') this.takeoff = 0;
    this.sprinting = input.pace === 'sprint' && want > 0.05;
    let dz = 0;
    if (this.mode === 'air') {
      // (the fall of the step itself: the same height as the game's at any step)
      const vz = Math.max(-L.fall, this.vz - L.gravity * dt);
      dz = (this.vz + vz) / 2 * dt;
      this.vz = vz; this.down = -vz;             // (how fast he comes down, before what he touches stops him)
    }
    if (this.mode === 'ground') this.vz = this.down = 0;
    // in a jump he takes a ledge he gets to, while he still goes forward
    if (this.mode === 'air' && this.jumped && !this.straight && this.vz > -CLIMB.fall && -Math.sin(this.heading) * this.vx + Math.cos(this.heading) * this.vy > 0.5 && this.takeLedge(CLIMB.highAir)) return;
    const wasInside = this.inside || 0;
    // a jump against something low (up to 0.98 m): his legs go over its edge and the jump goes on, so he gets on top of it
    const jumping = this.mode === 'air' && this.jumped && this.jumpV, inAir = jumping ? this.body : [...this.legs, ...this.body];
    if (jumping && Math.hypot(this.vx, this.vy) < 0.5 * Math.hypot(...jumping)) {
      const jl = Math.hypot(...jumping) || 1;
      if (!this.worst(inAir, this.x + jumping[0] / jl * 0.1, this.y + jumping[1] / jl * 0.1, this.z + dz)) { this.vx = jumping[0]; this.vy = jumping[1]; }
    }

    this.x += this.vx * dt; this.y += this.vy * dt; this.z += dz;

    // out of what the spheres went into
    const spheres = this.mode === 'air' ? inAir : this.body;
    let deepest = 0;
    for (let k = 0; k < PUSHES; k++) {
      const got = this.worst(spheres);
      if (!got) { deepest = 0; break; }
      deepest = got.depth;
      let { nx, ny, nz } = got;
      if (this.mode !== 'air') {
        // on his feet a surface only pushes him sideways: up would be climbing it
        const hl = Math.hypot(nx, ny);
        if (hl < 0.3) { this.x = px; this.y = py; this.speed = 0; continue; }
        const push = Math.min(got.depth / hl, got.depth * 2 + 0.02);
        this.x += nx / hl * push; this.y += ny / hl * push;
        const into = (this.vx * nx + this.vy * ny) / hl;
        if (into < 0) { this.vx -= nx / hl * into; this.vy -= ny / hl * into; }
      } else {
        this.x += nx * got.depth; this.y += ny * got.depth; this.z += nz * got.depth;
        const into = this.vx * nx + this.vy * ny + this.vz * nz;
        const v0 = Math.hypot(this.vx, this.vy);
        if (into < 0) { this.vx -= nx * into; this.vy -= ny * into; this.vz -= nz * into; }
        // (in a jump he slides along a wall much slower than when he walks)
        if (jumping && into < 0 && !isVehicle(got) && Math.abs(nz) < 0.3) {
          const v = Math.hypot(this.vx, this.vy), most = CLIMB.slide * Math.hypot(...jumping) * Math.min(1, v / (v0 || 1));
          if (v > most) { this.vx *= most / v; this.vy *= most / v; }
        }
        // up the side of a vehicle, once a jump
        if (jumping && isVehicle(got) && this.jumpZ !== null && Math.abs(nz) < 0.8) {
          this.vz = Math.max(this.vz, Math.sqrt(Math.max(0, CLIMB.wallJump ** 2 - 2 * L.gravity * (this.z - this.jumpZ))));
          const v = Math.hypot(...jumping);
          if (v > CLIMB.sideSpeed) this.jumpV = jumping.map(q => q * CLIMB.sideSpeed / v);
          this.jumpZ = null;
        }
      }
    }
    // on his feet, a place narrower than his body: he does not go in (the game stops him too; a place he was already inside does not hold him)
    if (deepest > SQUEEZE && wasInside <= SQUEEZE && this.mode !== 'air') { this.x = px; this.y = py; deepest = wasInside; }
    this.inside = deepest;
    this.crossed(px, py, pz);

    // the ground
    if (this.mode === 'ground') {
      const step = this.sprinting ? L.stepSprint : L.step, maxStep = Math.max(L.step, L.stepSprint);
      const f = this.ground(this.z + maxStep, this.z - L.stepDown, this.x, this.y, this.x - px, this.y - py);
      // a step higher than the one of this pace, a slope too steep, or going up a steep slope surface of the game: he stays where he was
      const up = f && f.z > pz + 1e-3;
      const stop = f && ((f.top > pz + step + 1e-3) || (!f.walk && f.z > pz + 0.02) || (up && f.steep && (this.x !== px || this.y !== py)));
      if (f && f.walk && !stop) { this.z = f.z; this.floorN = f.n; this.floorC = f.c; this.floorSurf = f.surf; return; }
      if (stop) {
        this.x = px; this.y = py; this.speed = Math.min(this.speed, f.walk ? this.speed : this.speed * 0.5);
        const g = this.ground(this.z + maxStep, this.z - L.stepDown);
        if (g && g.walk) { this.z = g.z; this.floorN = g.n; this.floorC = g.c; this.floorSurf = g.surf; return; }
      }
      // the ground ended (or it is too steep to stand on): he falls
      this.mode = 'air'; this.vz = 0; this.jumped = false;
      if (!this.settle) this.fellFrom = { x: px, y: py, z: pz, dx: this.vx, dy: this.vy };
      return;
    }
    // in the air: lands on a surface he can stand on (a push straight up can leave a speed of 0.0000001 up)
    if (this.vz <= 0.01) {
      // (from where he was a step ago, so a fast fall does not go through a floor; he lands when he gets to it, not before)
      const f = this.ground(Math.max(pz, this.z) + (jumping ? L.step : L.radius), this.z - Math.max(0.03, -this.vz * dt));
      if (f && f.walk && f.z >= this.z - 0.03) {
        const from = this.fellFrom, drop = from ? from.z - f.z : 0;
        this.z = f.z; this.floorN = f.n; this.floorC = f.c; this.floorSurf = f.surf; this.mode = 'ground';
        this.events.push({ type: 'land', x: this.x, y: this.y, z: f.z, jumped: this.jumped, from, drop, speed: Math.max(-this.vz, this.down || 0) });
        this.vz = 0; this.jumped = false; this.jumpV = null; this.straight = false; this.fellFrom = null; this.settle = false;
      }
    }
  }

  // From there to here through a face in one step (a thin wall the game lets him through too: the sphere pushes out on the side its middle is on)
  crossed(px, py, pz) {
    const mx = this.x - px, my = this.y - py, ml = Math.hypot(mx, my), hit = ml > 1e-4 && this.col.ray(px, py, pz + 1, mx / ml, my / ml, 0, ml);
    if (hit && hit.face && Math.abs(hit.nz) < 0.7) this.events.push({ type: 'cross', x: px + mx / ml * hit.t, y: py + my / ml * hit.t, z: pz, c: hit.c });
  }

  // ---------------------------------------------------------------------------  climbing
  // The ledge in front of him that he can climb, from low to high m over his feet, or null: { x, y, z (the feet while he holds it), to: { x, y, z } (where
  // he ends), over: he goes over it, heading, top, c: the collider, surf }. The walls of the shelves and slabs count too: the lowest ledge with room
  findLedge(high, low = CLIMB.low, reach = CLIMB.reach) {
    const col = this.col, fx = -Math.sin(this.heading), fy = Math.cos(this.heading), long = reach + CLIMB.round + 0.05;
    col.near(this.x, this.y, this.z + 2.5, 4);
    const at = (h) => col.ray(this.x, this.y, this.z + h, fx, fy, 0, long);
    // up the wall, 0.1 m at a time: a ledge is where the line stops meeting it
    let run = [];
    for (let h = low - 0.1; h <= high + 0.1; h += 0.1) {
      const hit = at(h), last = run[run.length - 1];
      if (last && (!hit || hit.t > last.t + CLIMB.round)) {
        let a = h - 0.1, b = h, edge = last;
        for (let k = 0; k < 7; k++) { const m = (a + b) / 2, q = at(m); if (q && q.t <= last.t + CLIMB.round) { a = m; edge = q; } else b = m; }
        const got = last.t <= reach && a >= low && a <= high && this.testLedge([...run.slice(-5), edge], this.z + a, fx, fy);
        if (got) return got;
        run = [];
      }
      if (hit) run.push(hit); else run = [];
    }
    return null;
  }
  // run: where the lines met the wall under the ledge, the last one at its edge; top: the height of the ledge
  testLedge(run, top, fx, fy) {
    const col = this.col, D = Math.PI / 180, edge = run[run.length - 1];
    let face = edge;
    for (const q of run) if (q.t < face.t) face = q;
    if (edge.t - face.t > CLIMB.round || NO_CLIMB.has(face.surf)) return null;
    const nl = Math.hypot(face.nx, face.ny);
    if (nl < 0.5 || face.nz > this.cosSlope) return null;                        // (ground he walks on, not a wall)
    if (isVehicle(face) || isVehicle(edge)) return null;
    const ix = -face.nx / nl, iy = -face.ny / nl;                                // into the wall, level
    if (fx * ix + fy * iy < Math.cos(CLIMB.angle * D)) return null;
    const px = this.x + fx * face.t, py = this.y + fy * face.t;
    const floor = (d, up, down) => col.floor(px + ix * d, py + iy * d, top + up, top - down);
    // the top: how much it leans, how thick it is, and the ground behind a thin one
    let over = false;
    const f = floor(CLIMB.standIn, 0.3, 0.45);
    if (f) {
      const lean = Math.acos(Math.min(1, f.nz)) / D, rises = f.nx * ix + f.ny * iy < 0;
      if (rises && lean > CLIMB.up) return null;
      if (!rises && lean > CLIMB.down) over = true;
    }
    // (the thickness counts along the way he goes: a wall 0.35 m thick at 61° holds him)
    const thick = col.floor(px + fx * CLIMB.thin, py + fy * CLIMB.thin, top + 0.5, top - 0.42);
    if (!f || !thick) over = !floor(CLIMB.overIn, 0.3, CLIMB.behind);
    // room over it, and before a higher wall behind it
    for (const [d, room] of [[0.03, CLIMB.head], [0.15, CLIMB.head], [0.3, CLIMB.head], [0.5, CLIMB.headIn]]) {
      if (col.ray(px + ix * d, py + iy * d, top + 0.06, 0, 0, 1, (over ? 1.5 : room) - 0.06)) return null;
    }
    for (const h of [0.55, 1, 1.5]) if (col.ray(px - ix * 0.1, py - iy * 0.1, top + h, ix, iy, 0, 0.1 + CLIMB.floor)) return null;
    const x = px - ix * CLIMB.hold, y = py - iy * CLIMB.hold, z = top - 1;
    if (col.ray(x, y, top - 0.1, 0, 0, 1, 1)) return null;                        // (something over him before the wall)
    const dx = x - this.x, dy = y - this.y, dz = z - this.z, dl = Math.hypot(dx, dy, dz);
    if (dl > 0.05 && col.ray(this.x, this.y, this.z + 1, dx / dl, dy / dl, dz / dl, dl)) return null;
    const d = over ? CLIMB.overIn : CLIMB.standIn, to = { x: px + ix * d, y: py + iy * d, z: over ? z : (f ? f.z : top) };
    if (!over) { const side = this.worst(this.body, to.x, to.y, to.z); if (side && side.depth > 0.12) return null; }
    return { x, y, z, to, over, heading: Math.atan2(-ix, iy), top, c: edge.c, surf: face.surf, t: 0, held: false };
  }
  takeLedge(high, low = CLIMB.low) {
    const l = this.findLedge(high, low);
    if (!l) return false;
    Object.assign(this, { climb: l, mode: 'climb', takeoff: 0, speed: 0, vx: 0, vy: 0, vz: 0, jumped: false, jumpV: null, straight: false, fellFrom: null, inside: 0, settle: false, floorC: null });
    this.events.push({ type: 'climb', x: l.to.x, y: l.to.y, z: l.top, over: l.over });
    return true;
  }
  // A wall in front of him, at the height of his body, that he can not climb: the jump goes straight up
  blockedAhead() {
    const fx = -Math.sin(this.heading), fy = Math.cos(this.heading);
    const wall = (h) => {
      const q = this.col.ray(this.x, this.y, this.z + h, fx, fy, 0, 2.7);
      if (!q || Math.abs(q.nz) >= 0.5 || isVehicle(q)) return false;
      const c = Math.abs(q.nx * fx + q.ny * fy) / Math.hypot(q.nx, q.ny);       // (1: straight ahead)
      return q.t < CLIMB.wall + CLIMB.wallSize / Math.max(c, 0.2);
    };
    return (wall(1) || wall(1.5)) && !this.findLedge(CLIMB.high);
  }
  // The ledge went to another place (a lift, a gate): to(x, y, z) says where a point of it is now
  moveClimb(to, turn) {
    const l = this.climb;
    if (!l) return;
    Object.assign(l, to(l.x, l.y, l.z)); Object.assign(l.to, to(l.to.x, l.to.y, l.to.z)); l.heading += turn;
  }
  climbTick(dt, input = {}) {
    const l = this.climb, z = l.hang ? l.z - CLIMB.hang : l.z;
    this.turnTo(l.heading, this.L.turn * 1.5 * dt);
    if (!l.held) {
      // straight to the ledge, slower at the end
      const dx = l.x - this.x, dy = l.y - this.y, dz = z - this.z, left = Math.hypot(dx, dy, dz), go = Math.min(CLIMB.speed, 4 + left * 22) * dt;
      if (left <= go) { this.x = l.x; this.y = l.y; this.z = z; l.held = true; l.t = 0; }
      else { this.x += dx / left * go; this.y += dy / left * go; this.z += dz / left * go; }
      return;
    }
    if (l.hang) {
      this.x = l.x; this.y = l.y; this.z = z;
      if (input.drop) { this.climb = null; Object.assign(this, { mode: 'air', vx: 0, vy: 0, vz: 0 }); return; }
      if (!l.pulling) {
        // (his hands take the edge first)
        l.grab = (l.grab || 0) + dt; l.asked ||= input.jump;
        l.t = 0; l.pulling = l.grab >= CLIMB.grab && !!(l.asked || input.up);
        return;
      }
      l.t += dt;
      if (l.t < CLIMB.pull) return;
      l.hang = false; l.t = 0;
    }
    l.t += dt;
    this.x = l.x; this.y = l.y; this.z = l.z;
    if (l.t < (l.over ? CLIMB.over : CLIMB.stand)) return;
    this.climb = null; this.heading = l.heading;
    const fx = -Math.sin(l.heading), fy = Math.cos(l.heading), side = l.over ? null : this.worst(this.body, l.to.x, l.to.y, l.to.z);
    const g = l.over ? this.col.floor(l.to.x, l.to.y, l.top, l.to.z) : this.ground(l.to.z + 0.3, l.to.z - 0.5, l.to.x, l.to.y);
    if (l.over) {
      Object.assign(this, { x: l.to.x, y: l.to.y, z: g ? g.z : l.to.z, mode: 'air', vx: fx * CLIMB.overSpeed, vy: fy * CLIMB.overSpeed, vz: 0 });
      this.events.push({ type: 'over', x: this.x, y: this.y, z: this.z });
    } else if (g && g.walk && !(side && side.depth > 0.15)) {
      Object.assign(this, { x: l.to.x, y: l.to.y, z: g.z, mode: 'ground', floorN: g.n, floorC: g.c, floorSurf: g.surf });
      this.events.push({ type: 'climbed', x: this.x, y: this.y, z: this.z });
    } else Object.assign(this, { mode: 'air', vx: 0, vy: 0, vz: 0 });            // (the room over it closed while he went up, or the ledge is gone: he drops)
  }
  // Where his body is seen: while he pulls himself up the animation takes it there, and the place jumps at the end
  get seen() {
    const l = this.climb;
    if (!l?.held) return { x: this.x, y: this.y, z: this.z };
    if (l.hang) return { x: this.x, y: this.y, z: this.z + CLIMB.hang * l.t / CLIMB.pull };
    const rows = l.over ? OVER_PATH : STAND_PATH, f = byTable(rows.map(r => [r[0], r[1]]), l.t), u = byTable(rows.map(r => [r[0], r[2]]), l.t);
    return { x: this.x - Math.sin(l.heading) * f, y: this.y + Math.cos(l.heading) * f, z: this.z + u };
  }

  // The deepest surface the spheres went into: { nx, ny, nz, depth, behind, c } or null
  worst(heights, x = this.x, y = this.y, z = this.z) {
    const r = this.L.radius, out = [];
    let best = null;
    for (const h of heights) {
      out.length = 0;
      this.col.contacts(x, y, z + h, r, out);
      for (const c of out) if (c.depth > 1e-4 && (!best || c.depth > best.depth)) best = c;
    }
    return best;
  }

  // The highest place he can stand under his feet, between top and bottom: { z, n, walk, c } or null. The middle line and a ring of lines
  // under the spheres of the feet (a point under the edge of the sphere holds the sphere a little lower)
  // (dx, dy: where he went; then .top is the highest surface the line in the middle and the lines in front found)
  ground(top, bottom, x = this.x, y = this.y, dx = 0, dy = 0) {
    const r = this.L.radius, ring = r * 0.6, drop = r - Math.sqrt(r * r - ring * ring), col = this.col;
    let best = null;
    let high = -Infinity;
    const take = (f, z) => { if (f && (!best || z > best.z + 1e-4)) best = { z, n: [f.nx, f.ny, f.nz], c: f.c, surf: f.surf }; };
    const f0 = col.floor(x, y, top, bottom);
    take(f0, f0?.z);
    if (f0) high = f0.z;
    for (let k = 0; k < RING; k++) {
      const a = k / RING * Math.PI * 2, f = col.floor(x + Math.cos(a) * ring, y + Math.sin(a) * ring, top, bottom - drop);
      if (f) { take(f, f.z - drop); if (Math.cos(a) * dx + Math.sin(a) * dy > 0.3 * Math.hypot(dx, dy)) high = Math.max(high, f.z); }
    }
    if (!best) return null;
    best.top = high;                           // (the highest surface a line found: the height of a step under the edge of his feet)
    // (the middle line decides the slope when it found the same ground: a ring line on the edge of a step sees its side)
    if (f0 && Math.abs(f0.z - best.z) < 0.08) { best.n = [f0.nx, f0.ny, f0.nz]; best.surf = f0.surf; }
    best.walk = best.n[2] >= this.cosSlope;
    best.steep = STEEP_SURF.has(best.surf) && best.n[2] < this.cosSteep;
    return best;
  }

  // How far he could go from where he is, a little in a direction, on his feet (to tell a wall in front from being caught): 0 to 1
  room(dx, dy, dist = 0.25) {
    const r = this.L.radius, x = this.x + dx * dist, y = this.y + dy * dist;
    const hit = this.worst(this.body, x, y, this.z);
    if (!hit) return 1;
    return Math.max(0, 1 - hit.depth / r);
  }
}
