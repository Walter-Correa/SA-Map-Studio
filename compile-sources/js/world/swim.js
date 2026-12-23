// SPDX-License-Identifier: MPL-2.0
// How the person of "Test in editor" (world/walker.js) swims. On the water he always turns to where the camera looks and only goes ahead, as in the game
// with the mouse: slowly with the key to go ahead, fast with the key to sprint (faster when it is pressed again and again). The key to shoot takes him
// down; under the water the key to sprint makes a stroke to where the camera looks, up and down too, and with no key he rises little by little for as
// long as he has breath. The key to jump throws him out of the water, or takes the edge in front of him. The numbers were measured in the game.
import { CLIMB } from './walker.js';

export const SWIM = {
  breast: 2.9, crawl: 3.45, most: 4.2,                 // m/s on the water: slowly, fast, and with the key pressed again and again
  under: 2.1, beat: 0.75, stroke: 1.5,                 // m/s under it, how much it goes up and down in each stroke, and how long one is (s)
  rise: 0.85, floor: -68,                              // m/s: how he rises by himself; m: no deeper than this
  plunge: 8.2,                                         // 1/s: how fast the water stops who fell into it (from 10 m he goes 2.9 m down, from 30 m 4.3)
  feet: { tread: 1.55, breast: 1.4, crawl: 1.2 },      // m: his feet under the surface
  dive: 1.07, down: 5,                                 // s going down, and the speed it gets to (m/s)
  up: 7.2, gravity: 20.1,                              // m/s out of the water with the jump key
  breath: 23, back: 21, drown: 10,                     // s of breath (half with strokes), s to get it back, and the health he loses each second without it
};
const KEEP = 0.9;                                      // of his speed that is left after each 1/50 s in the water
const SHALLOW = 1.05;                                  // m of water where he stands up
const STEEP = Math.PI / 4, MOST = 80 / 180 * Math.PI;  // rad: he comes out of the water going up from the first one on; he never goes steeper than the second
const BODY = [0.7, 1, 1.35];                           // m over his feet: the spheres of who is under the water
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Swim {
  constructor(walker) {
    this.k = walker;
    this.breath = 1;                                   // 0 to 1
    this.start(null);
  }
  // In the water, at that level of it
  start(level) {
    this.state = 'tread'; this.t = 0; this.level = level;
    this.pitch = 0; this.roll = 0; this.lift = 0;      // rad: his body nose up, over to the right, and how fast the surface turns him up
    this.goes = 0; this.fast = 0; this.pressedAt = -1; this.held = false; this.clock = 0;
    this.fell = this.k.vz < -6;                        // (he fell into it: the water takes his speed, and only then he swims)
  }
  get under() { return this.state === 'dive' || this.state === 'under'; }
  to(state) { if (this.state !== state) { this.state = state; this.t = 0; this.k.events.push({ type: 'swim', state, x: this.k.x, y: this.k.y, z: this.level }); } }
  // Out of the water, or on it, he gets his breath back
  rest(dt) { this.breath = Math.min(1, this.breath + dt / SWIM.back); }

  // input.swim: { yaw, pitch (rad: where the camera looks), f (1: ahead), sprint, dive }; without it he goes to input.dx, input.dy
  tick(dt, input) {
    const k = this.k, ts = dt * 50, ahead = Math.hypot(input.dx || 0, input.dy || 0) > 0.05;
    const s = input.swim || { yaw: ahead ? Math.atan2(input.dy, input.dx) : k.heading + Math.PI / 2, pitch: 0, f: ahead ? 1 : 0, sprint: ahead && input.pace === 'sprint' };
    this.t += dt; this.clock += dt;
    // (the water he was in: from under it the level is over him)
    const level = k.waterAt(k.x, k.y, Math.max(k.z + 3, (this.level ?? k.z) + 0.5));
    if (level === null) { k.mode = 'air'; k.jumped = false; this.rest(dt); return; }
    this.level = level;
    if (s.sprint && !this.held) { if (this.clock - this.pressedAt < 0.4) this.fast = 0.4; this.pressedAt = this.clock; }
    this.held = !!s.sprint; this.fast = Math.max(0, this.fast - dt);

    if (this.state !== 'dive' && this.state !== 'out') {
      const off = wrap(s.yaw - Math.PI / 2 - k.heading), side = clamp(off * 10, -1, 1);
      k.heading += off * (1 - Math.exp(-dt * 8));
      if (this.state !== 'tread') this.roll -= 0.04 * ts * side;
      if (this.state === 'under') {
        const tilt = clamp((s.pitch - this.pitch) * 10, -1, 1);
        if (this.lift === 0 || tilt > 0) this.pitch += tilt * dt;
        this.pitch = clamp(this.pitch + 0.05 * dt, -MOST, MOST);
      }
    }
    this.roll *= 0.95 ** ts;
    if (this.state !== 'under') this.pitch *= 0.95 ** ts;

    if (this.state === 'out') return this.leap(dt);
    if (this.state !== 'dive' && this.state !== 'under') {
      if (input.jump) {
        // (a low edge he climbs at once; from a higher one he hangs, and goes up while the key is held)
        if (k.takeLedge(CLIMB.highWater + level - k.z, 0.3)) { k.climb.hang = k.climb.top - level > CLIMB.hangs; return; }
        this.to('out'); k.vx = k.vy = 0; k.vz = SWIM.up;
        return;
      }
      if (s.dive) { this.to('dive'); this.goes = 0; } else this.to(s.sprint ? 'crawl' : s.f > 0.5 ? 'breast' : 'tread');
    }
    if (this.state === 'dive' || this.state === 'under') this.below(dt, ts, s); else this.above(dt, ts);
    if (this.state === 'under') {
      this.breath -= dt / SWIM.breath * (s.sprint ? 2 : 1);
      if (this.breath <= 0) { this.breath = 0; k.events.push({ type: 'drown', by: SWIM.drown * dt }); }
    } else this.rest(dt);
  }

  // On the water: he floats at the height of each stroke, and stands up where it is shallow
  above(dt, ts) {
    const k = this.k, { state } = this, pace = state === 'crawl' ? (this.fast > 0 ? SWIM.most : SWIM.crawl) : SWIM.breast;
    this.goes = state === 'tread' ? Math.max(0, this.goes - dt * SWIM.crawl) : this.goes + clamp(pace - this.goes, -dt * SWIM.crawl, dt * 3 * SWIM.crawl);
    this.flow(ts, -Math.sin(k.heading) * this.goes, Math.cos(k.heading) * this.goes);
    const want = clamp((this.level - SWIM.feet[state] - k.z) / dt, -5, 5);
    if (this.fell && k.vz < -1.5) k.vz *= Math.exp(-SWIM.plunge * dt);
    else { this.fell = false; k.vz = k.vz * KEEP ** ts; k.vz += clamp(want - k.vz, -50 * dt, 50 * dt); }
    const px = k.x, py = k.y, pz = k.z;
    this.move(dt, k.body);
    k.crossed(px, py, pz);
    if (this.level - k.z - 1 > 2) { this.to('under'); this.pitch = 0; return; }          // (he fell from high: he goes on from down there)
    const f = k.ground(this.level + 0.1, k.z - 0.5);
    if (!f?.walk) return;
    if (this.level - f.z < SHALLOW) { k.z = f.z; k.vz = 0; k.mode = 'ground'; k.floorN = f.n; k.floorC = f.c; k.floorSurf = f.surf; } else if (k.z < f.z) { k.z = f.z; k.vz = 0; }
  }

  // Under it
  below(dt, ts, s) {
    const k = this.k, fx = -Math.sin(k.heading), fy = Math.cos(k.heading), root = k.z + 1;
    if (this.state === 'dive') {
      this.flow(ts, fx * 0.4, fy * 0.4, -SWIM.down * Math.min(1, this.t / SWIM.dive));
      if (this.t >= SWIM.dive) { this.to('under'); this.pitch = 0; this.lift = 0; this.beat = 0; }
    } else {
      // (a stroke that began goes on to its end)
      if (s.sprint && !(this.beat > 0)) this.beat = SWIM.stroke;
      const v = this.beat > 0 ? SWIM.under + SWIM.beat * Math.cos((SWIM.stroke - this.beat - 0.8) / SWIM.stroke * Math.PI * 2) : 0;
      this.beat = Math.max(0, (this.beat || 0) - dt);
      const falls = this.fell && k.vz < -1.5;
      if (falls) k.vz *= Math.exp(-SWIM.plunge * dt); else this.fell = false;
      this.flow(ts, fx * Math.cos(this.pitch) * v, fy * Math.cos(this.pitch) * v, falls ? null : Math.sin(this.pitch) * v + SWIM.rise);
      // near the surface it turns him up, until he is out of it
      const down = this.pitch < 0;
      if (root + 0.65 + (down ? -Math.sin(this.pitch) : 0) > this.level) {
        if (this.pitch > STEEP && root + 0.65 > this.level) { this.to('tread'); this.lift = 0; this.goes = 0; return; }
        this.lift = Math.min(down ? 0.05 : 0.025, this.lift + dt / 10);
        this.pitch += this.lift * ts;
        if (!down) k.vz += clamp(clamp((this.level - 0.2 - 0.33 * this.pitch - root) / dt, -5, 5) - k.vz, -50 * dt, 50 * dt);
      } else this.lift = this.lift > 0.001 ? this.lift * 0.95 : 0;
    }
    this.move(dt, BODY);
    if (k.z + 1 < SWIM.floor) { k.z = SWIM.floor - 1; k.vz = Math.max(0, k.vz); }
  }

  // Thrown out of it, straight up, and back into it
  leap(dt) {
    const k = this.k;
    k.vz -= SWIM.gravity * dt;
    this.move(dt, k.body);
    if (k.vz < 0 && k.z <= this.level - SWIM.feet.tread) { this.to('tread'); this.goes = 0; }
  }

  // The water slows him down and takes him to the speed of the stroke
  flow(ts, x, y, z = null) {
    const k = this.k, keep = KEEP ** ts;
    k.vx = k.vx * keep + x * (1 - keep); k.vy = k.vy * keep + y * (1 - keep);
    if (z !== null) k.vz = k.vz * keep + z * (1 - keep);
  }
  move(dt, spheres) {
    const k = this.k;
    k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt;
    for (let n = 0; n < 4; n++) {
      const got = k.worst(spheres);
      if (!got) break;
      const { nx, ny, nz, depth } = got, into = k.vx * nx + k.vy * ny + k.vz * nz;
      k.x += nx * depth; k.y += ny * depth; k.z += nz * depth;
      if (into < 0) { k.vx -= nx * into; k.vy -= ny * into; k.vz -= nz * into; }
    }
    k.inside = 0;
    k.speed = Math.hypot(k.vx, k.vy);
  }

  // What he looks like: { name, loop, rate, delta (how fast it takes over) } of the animations of swimming
  get clip() {
    const { state } = this;
    if (state === 'crawl') return { name: 'SWIM_crawl', loop: 1, rate: this.fast > 0 ? 1.2 : 1, delta: 4 };
    if (state === 'breast') return { name: 'Swim_Breast', loop: 1, rate: 1, delta: 2 };
    if (state === 'dive') return { name: 'Swim_Dive_Under', loop: 0, rate: 1, delta: 8 };
    if (state === 'under') return this.beat > 0 ? { name: 'Swim_Under', loop: 1, rate: 1, delta: 4 } : { name: 'Swim_Glide', loop: 1, rate: 1, delta: 4 };
    if (state === 'out') return this.t < 0.33 ? { name: 'SWIM_jumpout', loop: 0, rate: 1, delta: 8 } : { lib: 'ped', name: 'CLIMB_jump', loop: 0, rate: 1, delta: 8 };
    return { name: 'Swim_Tread', loop: 1, rate: 1, delta: this.t < 0.05 && this.goes < 0.5 ? 4 : 1.2 };
  }
}
