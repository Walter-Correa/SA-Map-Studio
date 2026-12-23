// SPDX-License-Identifier: MPL-2.0
// The camera of "Test in editor" (ui/walkTest.js), as the one of the game: behind the person or the vehicle, farther for a longer one, towed in the
// turns, tilted with the way the vehicle goes up or down, opening its view with the speed, and nearer when a wall is in the way. V goes through the
// same views as in the game, in the same order; Q and E look to the sides. Every distance, height, angle and time was measured in the game, view by view.
import * as THREE from 'three';
import { app, store } from './common.js';
import { FOV } from './walkScreen.js';
import { Cinema } from './walkCinema.js';
import { seatOf } from '../editor/npcOverlay.js';
import { pedBone } from '../world/pedAnim.js';

// Between what it looks at and the camera nothing may be: how wide the camera is there (m, in a vehicle and on foot), how fast it goes back where it was once the
// way is free (part of what is missing, and of all of it at the most, for each 1/50 s), and the least that stays of its distance
const WIDE = { ride: 0.65, foot: 0.3 }, BACK = [0.1, 0.03], LEAST = 0.06;
const HEAD = 1.6;                       // m above the feet: where it looks
// V on foot, in order: how far it is, and how far down it looks when it is put behind him
const FOOT = [{ dist: 3.5, pitch: -0.05 }, { dist: 1.45, pitch: -0.21 }, { dist: 5.6, pitch: -0.08 }];
const CLOSE = 2;                        // m: running at the camera he comes as near as this, and it goes back when he walks away
const RIDE = ['mid', 'near', 'front', 'cinema', 'far'];   // and V in a vehicle
const PACE = 6;                         // m/s: from one distance to the other
const STILL = 1;                        // s without the mouse until it goes back behind him
const FAST = { from: 0.4, most: 100, keep: 0.98 };   // the view opens from 72 km/h on (part of 180 km/h, degrees for each 1/50 s), up to 100
const FRONT = 60;                       // degrees: the view from inside
const TILT = 2.6;                       // how fast it tilts with an aircraft
// On the ground and on the water a point on a rope is dragged behind the vehicle, and the camera turns to see the vehicle from there: how much of the way it goes sideways
// pulls the rope (and at the most), how the turn of the camera starts and stops, how fast it turns at the most, how fast it tilts, and how far up and down. For each 1/50 s
const ROPE = { car: { pull: 0.075, most: 0.05, keep: 0.85, turn: 0.2, tilt: 0.5, up: 0.785, down: 1.553 }, boat: { pull: 0.005, most: 0.05, keep: 0.9, turn: 0.05, tilt: 0.5, up: 0.349, down: 1.222 } };
// For each kind of vehicle: the point it looks at (part of its height, and m less), how much farther than its length, how much more in each distance
// (near, middle, far), how far down it looks in each, how far behind the point that tows the camera is, and how much of the slope it takes
const KINDS = {
  car: { rope: 'car', a: 1.3, b: 0.4, c: 1, zoom: { near: -1, mid: 1, far: 6 }, down: { near: 0.08, mid: 0.07, far: 0.055 }, tow: 15, wide: true },
  bike: { rope: 'car', a: 1.1, b: 0.1, c: 1, zoom: { near: -0.2, mid: 1.4, far: 6 }, down: { near: 0.08, mid: 0.08, far: 0.05 }, tow: 11, wide: true },
  quad: { rope: 'car', a: 1.1, b: 0.1, c: 1, zoom: { near: -1, mid: 1, far: 6 }, down: { near: 0.08, mid: 0.07, far: 0.055 }, tow: 11 },
  boat: { rope: 'boat', a: 1.3, b: 0.4, c: 1, zoom: { near: -2.41, mid: 6.49, far: 15 }, down: { near: 0.08, mid: 0.08, far: 0.08 }, tow: 15 },
  plane: { a: 1.1, b: 0.2, c: 3.5, zoom: { near: 0.05, mid: 1.9, far: 15.9 }, down: { near: 0.08, mid: 0.08, far: 0.06 }, tow: 25, slope: 1 },
  heli: { c: 1, zoom: { near: -3.2, mid: 0.65, far: 15.9 }, down: { near: 0.15, mid: 0.3, far: 0.15 }, tow: 15, slope: 0.1, over: 0.6 },
};
// From inside, looking to the left, to the right and back: how far from the place of ahead (m: to the right, ahead, up)
const LOOKS = {
  car: { left: [-0.35, 0, 0], right: [-0.35, 0, 0], back: [0, 0.25, 0] }, bike: { left: [1.45, 0, 0], right: [-1.45, 0, 0], back: [0, 2.3, 0] },
  boat: { left: [0, 0, -0.47], right: [0.4, 0, -0.47], back: [0, 0.22, -0.47] }, heli: { back: [0, 0, -0.25] }, plane: { back: [0, 0.25, 0] },
};
const CUT = 0.3;                        // m: nearer than this nothing is drawn
const NOWHERE = [0, 0, 0], NECK = 5, WHEELIE = 0.28;
// Aiming on foot: a jump to over the shoulder (m from the point it looks at to him, and to the right)
const AIM = { up: 1.5, near: 1, arm: 1.6, side: 0.188, narrow: 50 };
const wrap = (a) => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
const behind = (heading) => Math.atan2(Math.cos(heading), -Math.sin(heading));
const at = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(), M = new THREE.Matrix4();

export class WalkCamera {
  constructor(screen, heading) {
    this.screen = screen;
    // (the views chosen with V and how far the wheel took them are the ones of the last test)
    const kept = store.get('walkView', null) || {};
    this.foot = FOOT[kept.foot] ? kept.foot : 0; this.ridden = RIDE[kept.ridden] ? kept.ridden : 0; this.zoom = Math.max(0.35, Math.min(3.2, +kept.zoom || 1));
    this.yaw = behind(heading); this.pitch = FOOT[this.foot].pitch;
    this.now = FOOT[this.foot].dist * this.zoom; this.near = 0;   // now: how far it is, on its way to where it should be; near: how much he came at it
    this.mouseAt = -10; this.fov = FOV; this.shake = 0; this.side = 0;
    this.free = 1; this.wanted = new THREE.Vector3(); this.end = null; this.spin = 0;     // (free: how much of its distance nothing is in the way of; end: of the rope, null: straight behind)
    this.car = null; this.cinema = new Cinema(); this.shot = null; this.hides = false; this.cut = CUT; this.aim = null;     // (aim: { fov, first }, set by who aims: ui/walkFight.js)
    this.was = new THREE.Vector3(); this.slide = new THREE.Vector3(); this.moved = false; this.tilt = null;   // (what it looks at goes from him to the vehicle, and back, little by little)
  }
  // The view in use in the vehicle, and from inside it
  get view() { return this.car ? RIDE[this.ridden] : ''; }
  get front() { return this.view === 'front'; }
  down() { return this.car ? this.car.down(this.view) : FOOT[this.foot].pitch; }
  behind(heading) { this.yaw = behind(heading); this.pitch = this.down(); this.mouseAt = -10; this.near = 0; this.cinema.reset(); this.shot = null; this.end = null; this.spin = 0; this.free = 1; }
  turn(dx, dy, t) { this.yaw -= dx; this.pitch = Math.max(-1.55, Math.min(this.aim ? 0.785 : 0.95, this.pitch - dy)); this.mouseAt = t; }
  wheel(up) { this.zoom = Math.max(0.35, Math.min(3.2, this.zoom * (up ? 1 / 1.15 : 1.15))); this.keep(); }
  keep() { store.set('walkView', { foot: this.foot, ridden: this.ridden, zoom: Math.round(this.zoom * 100) / 100 }); }
  next() {
    this.zoom = 1;
    if (!this.car) { this.foot = (this.foot + 1) % FOOT.length; this.keep(); return; }
    this.ridden = (this.ridden + 1) % RIDE.length; this.cinema.reset(); this.shot = null; this.keep();
    if (this.view === 'far') this.now = this.car.dist('far');            // (from the cinema it goes at once)
    if (this.view === 'mid' || this.view === 'near' || this.view === 'far') this.tilt = this.down();
  }
  // Into a vehicle (its record in ui/walkCars.js), or on foot again (null)
  ride(c) {
    this.moved = true; this.cinema.reset(); this.shot = null; this.hides = false; this.near = 0; this.aim = null; this.end = null; this.spin = 0;
    if (!c) { this.car = null; this.tilt = this.down(); return; }
    const type = c.def?.vehicleType, kind = KINDS[type === 'quad' ? 'quad' : c.kind] || KINDS.car, { min, max } = c.bounds || c.box, long = 2 * Math.abs(min.y);
    const up = kind.over ? 0 : Math.max(0, max.z * kind.a - kind.b), dist = (view) => kind.c + long + up + (kind.zoom[view] ?? kind.zoom.mid);
    const seat = seatOf(c.node, 0) || { y: 0, z: 0 };
    this.car = {
      kind, up, dist, over: (kind.over || 0) * max.z, wide: kind.wide && type !== 'bmx', top: max.z, long,
      down: (view) => -((kind.down[view] ?? kind.down.mid) + (kind.over ? 0 : 0.3 * up / dist(view))),
      eye: { y: seat.y + 0.08, z: seat.z + (c.kind === 'boat' ? 1.12 : 0.62) }, by: LOOKS[c.kind] || LOOKS.car, type: c.kind, two: c.kind === 'bike', under: c.kind === 'heli', node: c.node, ped: () => c.ped,
    };
    this.tilt = this.down();
  }
  jolt(speed) { this.shake = Math.max(this.shake, Math.min(0.22, speed * 0.012)); }

  // The rope behind the vehicle d, for this frame. What it looks at: at. held: the mouse has the camera
  drag(dt, d, c, held) {
    const r = ROPE[c.kind.rope], ts = Math.max(dt * 50, 0.05), view = this.view, dist = c.dist(view) * this.zoom, low = -c.down(view), long = Math.max(dist, c.kind.tow * (view === 'near' ? 0.65 : 1));
    const x = d.x, y = d.y, z = d.z + c.up, tie = (tilt) => { const q = Math.cos(tilt) * long; (this.end ||= new THREE.Vector3()).set(x - Math.cos(this.yaw) * q, y - Math.sin(this.yaw) * q, z - Math.sin(tilt) * long); };
    if (held) { this.spin = 0; tie(Math.max(-1.5, Math.min(1.5, this.pitch + low))); return; }
    if (!this.end) tie(0);
    dir.set(x, y, z).sub(this.end).normalize();
    const vx = d.vx / 50, vy = d.vy / 50, vz = d.vz / 50, along = vx * dir.x + vy * dir.y + vz * dir.z, aside = Math.hypot(vx - along * dir.x, vy - along * dir.y, vz - along * dir.z);
    const rope = Math.atan2(dir.y, dir.x), want = Math.hypot(vx, vy) > 0.02 ? Math.atan2(vy, vx) : rope, most = r.most * ts;
    const to = rope + Math.max(-most, Math.min(most, Math.min(1, ts * r.pull * aside) * wrap(want - rope))), keep = r.keep ** ts;
    this.spin = keep * this.spin + (1 - keep) * Math.max(-r.turn, Math.min(r.turn, wrap(to - this.yaw) / ts));
    if (Math.abs(this.spin) < 0.0001) this.spin = 0;
    this.yaw += this.spin * ts;
    const tilt = Math.max(-r.down, Math.min(r.up, Math.asin(Math.max(-1, Math.min(1, dir.z))) - low));
    this.pitch += Math.max(-ts, Math.min(ts, (tilt - this.pitch) * (1 - r.tilt ** ts)));
    tie(tilt + low);
  }

  // k: the walker; d: the driver of the vehicle he is in (null: on foot); ray(x, y, z, dx, dy, dz, length): how far the first wall is, or null; cone(x, y, z, dx, dy, dz,
  // length, wide): how much of that way is free for the camera (0 to 1)
  // look (rad): to the left, to the right or back, at once; ask: what the cinema asks of the map (ui/walkCinema.js)
  // dry(x, y): the level of the water there, with its waves, that the camera stays over (he swims on it), or null
  tick(dt, { k, d, t, moving, held, look, ray, ask, cone, dry = null }) {
    const c = this.car, cam = app.vp.camera, fly = app.vp.fly, still = !held && t - this.mouseAt > STILL;
    if (d && c) {
      const v = Math.hypot(d.vx, d.vy, d.vz), steep = Math.abs(d.m[7]) > 0.85;             // (going straight up in a loop it has no side to go to)
      if (c.kind.rope) this.drag(dt, d, c, !still);
      // an aircraft tows it: a point some metres behind it follows where it goes
      else if (still && !steep && Math.abs(d.forward) > 1) {
        const tow = Math.max(c.dist(this.view), c.kind.tow * (this.view === 'near' && c.kind.tow < 20 && !c.over ? 0.65 : 1)), flat = Math.hypot(d.vx, d.vy);
        const off = wrap((d.forward > 0 && flat > 1 ? Math.atan2(d.vy, d.vx) : behind(d.yaw)) - this.yaw);
        this.yaw += Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, off))) * Math.min(1, Math.max(flat, 2) / tow * dt);
      }
      if (still && !c.kind.rope) {
        const slope = v > 2 ? Math.atan2(d.vz, Math.max(2, Math.hypot(d.vx, d.vy))) : 0;
        this.pitch += (Math.max(-1, Math.min(0.75, this.down() + slope * (c.kind.slope ?? 0.85))) - this.pitch) * (1 - Math.exp(-dt * TILT));
      }
      const k50 = dt * 50, more = this.front ? 0 : Math.max(0, this.fov - FOV) + (c.wide ? Math.max(0, Math.abs(d.forward) / 50 - FAST.from) * k50 : 0);
      this.fov = this.front ? FRONT : Math.min(FAST.most, FOV + more * FAST.keep ** k50);
    } else {
      const wide = this.aim?.fov || FOV, turn = AIM.narrow * dt;
      this.fov = Math.abs(wide - this.fov) <= turn ? wide : this.fov + Math.sign(wide - this.fov) * turn;
      // running at the camera he comes nearer to it; walking away it is left behind until the distance of the view
      const goes = moving ? k.speed * Math.cos(wrap(behind(k.heading) - this.yaw)) : 0;
      this.near = Math.max(0, Math.min(Math.max(0, FOOT[this.foot].dist * this.zoom - CLOSE), this.near - goes * dt));
      // the camera follows him while he walks and the mouse is still, as in the game: he pulls it along, so it goes round as he goes to a side
      // (turned to stay behind him, he ran in circles with S held)
      if (moving && still && k.mode !== 'air' && k.mode !== 'climb') this.yaw += Math.sin(wrap(behind(k.heading) - this.yaw)) * k.speed / Math.max(2.5, this.now) * dt;
    }
    if (held || t - this.mouseAt < 0.1 || (d && c?.kind.rope)) this.tilt = null;
    if (this.tilt !== null) { this.pitch += (this.tilt - this.pitch) * (1 - Math.exp(-dt * 5)); if (Math.abs(this.tilt - this.pitch) < 0.004) this.tilt = null; }
    this.screen.look(this.fov);
    this.shake = Math.max(0, this.shake - dt * 0.45);
    const jx = this.shake ? (Math.random() - 0.5) * this.shake : 0, jz = this.shake ? (Math.random() - 0.5) * this.shake : 0;
    this.side = look;
    const yaw = this.yaw + this.side;

    this.hides = false; this.cut = CUT;
    if (d && c && (this.front || (this.view === 'cinema' && !this.film(dt, d, c, ask) && !d.flies))) { this.inside(d, c, look, jz); return; }
    if (d && c && this.view === 'cinema' && this.shot) return;
    const seen = k.seen;
    if (!(d && c) && this.aim) { this.over(seen, yaw, ray, jx, jz); return; }
    if (d && c) at.set(d.x + d.m[2] * c.over, d.y + d.m[5] * c.over, d.z + c.up + d.m[8] * c.over); else at.set(seen.x, seen.y, seen.z + HEAD);
    if (this.moved) { this.moved = false; this.slide.copy(this.was).sub(at); if (this.slide.length() > 9) this.slide.set(0, 0, 0); }
    this.slide.multiplyScalar(Math.exp(-dt * 6));
    at.add(this.slide);
    this.was.copy(at);
    const want = d && c ? c.dist(this.view) * this.zoom : FOOT[this.foot].dist * this.zoom - this.near, step = PACE * dt;
    this.now = Math.abs(want - this.now) <= step ? want : this.now + Math.sign(want - this.now) * step;
    // nothing may be between them: it comes nearer at once, and goes back little by little when the way is free and it moves
    const pitch = this.pitch, u50 = dt * 50;
    dir.set(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch));
    const free = cone(at.x, at.y, at.z, -dir.x, -dir.y, -dir.z, this.now, d && c ? WIDE.ride : WIDE.foot, LEAST);
    cam.position.copy(at).addScaledVector(dir, -this.now);
    const goes = cam.position.distanceToSquared(this.wanted) > (0.006 * u50) ** 2;
    this.wanted.copy(cam.position);
    if (free < this.free) this.free = free; else if (goes) this.free = Math.min(free, this.free + Math.min((free - this.free) * u50 * BACK[0], BACK[1] * u50));
    const dist = this.now * this.free;
    cam.position.set(at.x - dir.x * dist + jx, at.y - dir.y * dist, at.z - dir.z * dist + jz);
    if (dry) cam.position.z = Math.max(cam.position.z, dry(cam.position.x, cam.position.y) + 0.3);
    fly.yaw = yaw; fly.pitch = pitch;
    fly.apply();
  }
  // Over the shoulder of who aims, or from his eyes (the sniper rifle): what is in the middle of the screen is what he hits
  over(seen, yaw, ray, jx, jz) {
    const cam = app.vp.camera, fly = app.vp.fly, narrow = (FOV - this.fov) / 20, first = this.aim.first;
    const rx = Math.sin(yaw), ry = -Math.cos(yaw), side = first ? 0.067 : AIM.side + 0.056 * narrow;
    at.set(seen.x + rx * side, seen.y + ry * side, seen.z + (first ? 1.65 : AIM.up + 0.1 * Math.max(0, narrow)) - (this.aim.low || 0));
    dir.set(Math.cos(this.pitch) * Math.cos(yaw), Math.cos(this.pitch) * Math.sin(yaw), Math.sin(this.pitch));
    const far = first ? 0 : AIM.near + AIM.arm * Math.cos(this.pitch), wall = far ? ray(at.x, at.y, at.z, -dir.x, -dir.y, -dir.z, far + 0.3) : null, dist = wall === null ? far : Math.max(0.3, wall - 0.3);
    this.was.set(seen.x, seen.y, seen.z + HEAD); this.now = Math.max(this.now, dist);
    cam.position.set(at.x - dir.x * dist + jx, at.y - dir.y * dist, at.z - dir.z * dist + jz);
    fly.yaw = yaw; fly.pitch = this.pitch;
    fly.apply();
  }
  // From inside the vehicle, at its front and turned as it is: ahead nothing of it is seen, nor of who is in it. To the sides and back it goes at once, off
  // that place, and they are seen. On one wheel, a bike is seen from behind
  inside(d, c, look, jz) {
    const cam = app.vp.camera, e = c.node.matrixWorld.elements, { eye, by } = c, [sx, sy, sz] = look && by[look > 3 ? 'back' : look > 0 ? 'left' : 'right'] || NOWHERE;
    const put = (x, y, z) => cam.position.set(e[12] + e[0] * x + e[4] * y + e[8] * z, e[13] + e[1] * x + e[5] * y + e[9] * z, e[14] + e[2] * x + e[6] * y + e[10] * z);
    this.screen.look(FRONT);
    if (c.two && d.m[7] > WHEELIE && d.wheels[1].on && !d.wheels[0].on) {
      const l = Math.hypot(d.m[1], d.m[4]) || 1, fx = d.m[1] / l, fy = d.m[4] / l;
      cam.position.set(d.x - fx * 2 - fy * 0.45, d.y - fy * 2 + fx * 0.45, d.z + 1.1);
      at.set(fx, fy, 0).add(cam.position); up.set(0, 0, 1);
      this.screen.look(FOV);
    } else {
      put(sx, eye.y + sy, eye.z + sz);
      const neck = c.two && pedBone(c.ped(), NECK);                           // (of a bike, the eyes go up and down with who rides it)
      if (neck) cam.position.z = neck.matrixWorld.elements[14] + 0.15;
      cam.position.z += jz;
      const s = Math.sin(look), q = Math.cos(look), down = look > 3 && c.under;
      if (down) { at.set(-e[8], -e[9], -e[10]); up.set(e[4], e[5], e[6]); } else { at.set(e[4] * q - e[0] * s, e[5] * q - e[1] * s, e[6] * q - e[2] * s); up.set(e[8], e[9], e[10]); }
      at.add(cam.position);
      this.hides = !look;
      this.cut = look ? 0.08 : CUT;                                                    // (who is in it may be this near)
    }
    cam.quaternion.setFromRotationMatrix(M.lookAt(cam.position, at, up));
    cam.updateMatrixWorld();
  }
  // The cinema (ui/walkCinema.js). False: no shot can be done there, and it is seen from inside (an aircraft, by the camera of always)
  film(dt, d, c, ask) {
    const cam = app.vp.camera, s = this.shot = this.cinema.tick(dt, d, c.type, ask);
    if (!s) return false;
    this.screen.look(s.fov);
    cam.position.set(s.x, s.y, s.z); cam.up.set(0, 0, 1);
    cam.lookAt(d.x, d.y, d.z);
    cam.updateMatrixWorld();
    return true;
  }
}
