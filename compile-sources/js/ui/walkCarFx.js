// SPDX-License-Identifier: MPL-2.0
// What happens to the vehicles of "Test in editor" (ui/walkCars.js) besides going: the smoke, the dust, the water and the marks of the wheels, the exhaust,
// the sparks of what scrapes, the broken parts of a knock, the health, the smoke and the fire of a vehicle that had too many, and how it blows up. The
// effects are the ones of the game (world/gameFx.js), with the amounts it uses; the parts are the ones of each model. Nothing of the project changes: what
// broke is whole again at the end of the test.
import * as THREE from 'three';
import { app } from './common.js';
import { readGrip, gripOf } from '../world/vehicleData.js';

const FULL = 1000, SMOKES = 650, BURNS = 250;
const BURN_TIME = 5;                    // s on fire until it blows up
const WRECK_FIRE = 9;                   // s the fire goes on after that
const BACK = 10;                        // s from the explosion, or in the water, until it comes back whole to its place
// The explosions of the game: how far each one is felt (m), what is seen of it, and how hard it pushes the vehicles
const BLASTS = {
  car: { wide: 9, fx: 'explosion_medium', fuel: true, push: 300 }, big: { wide: 25, fx: 'explosion_large', fuel: true, push: 600 },
  grenade: { wide: 9, fx: 'explosion_small', push: 300 }, rocket: { wide: 10, fx: 'explosion_small', push: 300 }, tank: { wide: 10, fx: 'explosion_large', push: 150 },
};
const SHAKES = 100;                     // m: how far the camera feels one
const CAR_HURTS = 1100;                 // what it takes from a vehicle at its strongest
export const blastAt = (l, wide) => Math.min(1, Math.max(0, 2 * (1 - l / wide)));      // how much of it is felt that far from its middle: all of it until half of the way
export const BLAST_HURTS = 165, FOLK_HURTS = 250; // what it takes from the player at its strongest, and from the people of Singleplayer
const DUST_FAR = 45;                    // m from the camera: farther, the wheels throw nothing
const NO_EXHAUST = 0x1000, TWO_EXHAUSTS = 0x2000;
const PUFFS = 26;                       // times a second a wheel throws something
const BITS = 14;                        // loose parts on the ground at the same time
// What each kind of ground throws: the effect, its color and how much of its size and life
const THROWN = {
  grass: { fx: 'prt_wheeldirt', c: [0.12, 0.26, 0.07], size: 0.05, life: 0.1, up: 2.6 }, gravel: { fx: 'prt_wheeldirt', c: [0.33, 0.28, 0.22], size: 0.045, life: 0.09, up: 2.2 },
  mud: { fx: 'prt_wheeldirt', c: [0.2, 0.14, 0.08], size: 0.07, life: 0.11, up: 2.4 }, dust: { fx: 'prt_smokeii_3_expand', c: [0.95, 0.85, 0.65], a: 0.32, size: 0.42, life: 0.2, up: 0.8 },
  sand: { fx: 'prt_smokeii_3_expand', c: [1.35, 1.15, 0.8], a: 0.34, size: 0.45, life: 0.2, up: 0.9 }, spray: { fx: 'prt_watersplash', c: [0.8, 0.85, 0.9], a: 0.35, size: 0.12, life: 0.07, up: 1.6 },
};
// How easily each part gives in (the game's own scale), and how many knocks it takes to come off (0: never)
const PARTS = {
  bump_front: [2.5, 3], bump_rear: [2.5, 3], wing_lf: [2.5, 0], wing_rf: [2.5, 0], windscreen: [1.5, 0], bonnet: [3.2, 3], boot: [3.2, 3], door_lf: [1.25, 4], door_rf: [1.25, 4], door_lr: [1.25, 4], door_rr: [1.25, 4],
};
const GIVES = 150;
const ROOF = { every: 1.07, slow: 2.5, most: 6 };              // on its roof with him inside: looked at every so many s, below that speed (m/s), and how much it takes
const rnd = (a, b) => a + Math.random() * (b - a);
const V = new THREE.Vector3(), Q = new THREE.Quaternion();
const TANK = 432, CRUSHES = 5;          // the tank, and from how fast it blows up the vehicles it touches (m/s)

export class WalkCarFx {
  // hooks: { fx (world/gameFx.js), cars, water(x, y, z), floor(x, y, z), wet() (0 to 1: how much it rains), at() (the person on foot, { x, y, z }), hurtHim(points),
  // safe(vehicle) (nothing hurts it: god mode), back(vehicle) (it came back to its place),
  // unlit(uid) (its lamps go off: whoever changes its parts or its materials needs the ones of the model; ui/walkLights.js lights them again),
  // thrown(vehicle, how much, the knock) (the rider falls off), dead() (he was in it when it blew up), shake(speed), sound(name, x, y, z, strong) }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.t = 0; this.worn = new Set(); this.bits = []; this.fires = [];
    readGrip().then((g) => { this.grip = g; });
  }
  // (worn: whoever has something to be put right, also when nobody else keeps the record of the vehicle any more)
  wear(c) { this.worn.add(c); return c.wear ||= { health: FULL, parts: {}, burn: 0, smoke: null, fire: null, wreck: false, puff: 0, gas: 0, spark: 0, lift: 0, wasIn: 0 }; }
  dummy(c, name) { return c.node.children[0]?.userData.dummies?.[name] || null; }
  // A point of the vehicle in the world (V)
  point(c, x, y, z) { return V.set(x, y, z).applyMatrix4(c.node.matrixWorld); }

  tick(dt) {
    this.t += dt;
    const { cars } = this;
    if (cars.on) this.one(cars.on, dt, true);
    for (const c of cars.loose.values()) if (c.rest > 0 || c.wear?.burn || c.wear?.fire || (c.drv.m[8] < 0 && (c.taken || cars.made.has(c.uid)))) this.one(c, dt, false);
    for (const c of [...cars.loose.values()]) this.lostFor(c, dt);
    this.tickBits(dt);
    for (const f of this.fires) if (this.t > f.until) { this.fx.stop(f.one); f.w.burning = false; }
    this.fires = this.fires.filter(f => this.t <= f.until);
  }

  // One of the project that blew up, or that went down in the water, comes back after a while as the vehicles of the game do. The ones of the test stay as they are
  lostFor(c, dt) {
    if (this.cars.made.has(c.uid)) return;
    const w = c.wear, d = c.drv, gone = w?.wreck || (d.sunk && c.kind !== 'boat' && !d.hover);
    if (!gone) { if (w) w.away = 0; return; }
    const k = this.wear(c);
    k.away = (k.away || 0) + dt;
    if (k.away < BACK) return;
    this.cars.again(c.uid);
    this.back?.(c);
  }

  one(c, dt, driven) {
    const d = c.drv, w = this.wear(c), far = Math.hypot(d.x - app.vp.camera.position.x, d.y - app.vp.camera.position.y, d.z - app.vp.camera.position.z) > DUST_FAR;
    if (!far) { this.wheels(c, w, dt); if (driven && !w.wreck) this.exhaust(c, w, dt); }
    if (c.kind === 'boat') this.boat(c, w, dt, far);
    else if (c.kind === 'heli' || c.drv.hovers) this.rotor(c, w);
    this.splash(c, w);
    if (d.scrape && !far) this.sparks(c, w, dt);
    if (d.tipped) this.tipped(c);
    if (d.blow) this.knock(c, w, driven);
    if (!w.wreck && (c.kind === 'car' || c.kind === 'boat')) this.onRoof(c, w, dt);
    this.health(c, w, dt);
    this.nitro(c, w);
  }

  // On its roof: with him inside nothing happens for a few seconds and then it is on fire; with nobody it loses its health little by little
  onRoof(c, w, dt) {
    const d = c.drv, up = d.m[8];
    if (up >= 0 || (d.sunk && c.kind !== 'boat')) { w.roof = w.roofAt = 0; return; }
    if (c !== this.cars.on) { if (up < 0) this.hurt(c, w, 200 * dt); return; }
    w.roofAt = (w.roofAt || 0) + dt;
    if (w.roofAt < ROOF.every) return;
    w.roofAt -= ROOF.every;
    if (d.speed >= ROOF.slow) return;
    w.roof = (w.roof || 0) + (up < -0.5 ? 2 : 1);
    if (w.roof > ROOF.most && !this.safe?.(c)) { w.health = Math.min(w.health, BURNS - 1); w.last = this.t; }
  }
  // A tyre bursts (i: which wheel): it jumps to one side, and from then on it pulls (world/driver.js). false when it cannot
  burst(c, i) {
    const d = c.drv, q = d.wheels[i], w = this.wear(c);
    if (!q || q.flat || w.wreck || c.kind === 'boat' || c.kind === 'heli' || d.hover || c.def.vehicleType === 'bmx' || c.def.vehicleType === 'train' || c.item.model === 432 || this.safe?.(c)) return false;
    q.flat = true;
    this.sound?.('burst', d.x + q.px, d.y + q.py, d.z + q.pz, 1);
    if (c.kind !== 'bike') { const m = d.m, a = rnd(-0.03, 0.03) * d.mass, b = rnd(-0.03, 0.03); d.push(m[0] * a, m[3] * a, m[6] * a); d.spin(2, b * 0.5); }
    c.rest = Math.max(c.rest || 0, 2);
    return true;
  }

  // ------------------------------------------------------------- the wheels
  wheels(c, w, dt) {
    const d = c.drv, bike = c.kind === 'bike', small = bike ? (d.mass < 200 ? 0.2 : 0.5) : 1, wide = bike ? (d.mass < 200 ? 0.05 : 0.13) : d.mass > 4500 ? 0.36 : 0.25;
    w.puff += dt * PUFFS;
    const n = Math.min(3, Math.floor(w.puff));
    w.puff -= Math.floor(w.puff);
    const v = Math.hypot(d.vx, d.vy, d.vz), wet = this.wet?.() || 0;
    for (let i = 0; i < d.wheels.length; i++) {
      const q = d.wheels[i];
      if (!q.on || q.sea) continue;
      const x = d.x + q.px, y = d.y + q.py, z = d.z + q.pz, s = gripOf(this.grip, q.surf), slides = q.state && (q.state !== 'skid' || q.slip > 0.45), spin = q.state === 'spin';
      if (slides && !(d.hover)) this.fx.mark(`${c.uid}:${i}`, x, y, z, q.nx, q.ny, q.nz, wide, s.mark, Math.min(1, 0.35 + q.slip * 0.65));
      if (!n) continue;
      const thrown = s.dust || (wet > 0.2 ? 'spray' : ''), k = THROWN[thrown];
      if (k && (v > 2.5 || spin) && (slides || v > 5)) {
        // (behind the wheel, the way it turns)
        const back = spin && v < 6 ? -5 : -0.35 * d.forward, m = d.m, few = slides ? n : Math.random() < 0.55 ? 1 : 0, big = Math.min(1.6, 0.6 + v / 30) * small;
        for (let j = 0; j < few; j++) this.fx.emit(k.fx, x + rnd(-0.1, 0.1), y + rnd(-0.1, 0.1), z + 0.05, m[1] * back + rnd(-1, 1), m[4] * back + rnd(-1, 1), k.up * rnd(0.4, 1.2) * Math.min(1, 0.4 + v / 20),
          { r: k.c[0], g: k.c[1], b: k.c[2], a: k.a ?? 1, size: k.size * big, life: k.life * rnd(0.7, 1.3) });
      }
      // the smoke of the rubber, on what is firm
      if (slides && !s.dust && wet < 0.5 && (spin || v > 2)) {
        const c0 = rnd(0.5, 1), slow = v < 7, many = spin ? 1 : Math.min(3, n);
        for (let j = 0; j < many; j++) this.fx.emit('prt_smokeii_3_expand', x - d.vx * dt * j / many, y - d.vy * dt * j / many, z + 0.05, spin ? rnd(-0.6, 0.6) : 0, spin ? rnd(-0.6, 0.6) : 0, spin ? rnd(0, 0.8) : 0.5,
          { r: c0 * 1.7, g: c0 * 1.7, b: c0 * 1.85, a: spin ? (slow ? 0.5 : 0.3) : 0.45 * Math.min(1, q.slip + 0.2), size: (spin ? (slow ? 1 : 0.5) : 0.6) * small, life: (spin ? 0.5 : 0.3) * (bike && small < 0.5 ? 0.3 : 1) });
      }
    }
  }
  exhaust(c, w, dt) {
    const d = c.drv, h = d.hd, v = d.speed / 50;
    if (c.kind !== 'car' && c.kind !== 'bike' || h.model & NO_EXHAUST || h.engine === 'E' || d.mass < 200 || v > 0.25 || d.sunk) return;
    const at = this.dummy(c, 'exhaust');
    if (!at) return;
    w.gas += dt * 22;
    if (w.gas < 1) return;
    w.gas %= 1;
    if (rnd(1, 3) * (Math.abs(d.gas || 0) + 1.1) <= 2.5) return;
    const e = at.elements, m = d.m, ahead = d.forward > 2.5 ? [d.vx * 0.6, d.vy * 0.6, d.vz * 0.6] : [m[1] * -1.3, m[4] * -1.3, m[7] * -1.3], k = { r: 1.7, g: 1.7, b: 1.9, a: 0.25 - v * 0.5, size: 0.2, life: Math.max(0.05, 0.2 - v * 0.5) };
    for (const side of h.model & TWO_EXHAUSTS ? [1, -1] : [1]) { const p = this.point(c, e[12] * side, e[13], e[14]); this.fx.emit('prt_smokeii_3_expand', p.x, p.y, p.z, ...ahead, k); }
  }
  nitro(c, w) {
    const on = c.drv.boost && !w.wreck;
    if (on && !w.jets) {
      const at = this.dummy(c, 'exhaust');
      if (at) w.jets = (c.drv.hd.model & TWO_EXHAUSTS ? [1, -1] : [1]).map(s => this.fx.play('nitro', [at.elements[12] * s, at.elements[13], at.elements[14]], { node: c.node })).filter(Boolean);
    } else if (!on && w.jets) { for (const j of w.jets) this.fx.stop(j); w.jets = null; }
    for (const j of w.jets || []) j.fx.held = 0.5 + Math.max(0, c.drv.gas) * 0.49;
  }

  // ------------------------------------------------------------- the water
  boat(c, w, dt, far) {
    const d = c.drv, v = d.speed, level = d.grounded ? this.water(d.x, d.y, d.z + 1) : null;
    if (far || level === null || level === undefined || v < 3) return;
    w.wake = (w.wake || 0) + dt * 20;
    const { min, max } = c.box, m = d.m, big = Math.min(1, v / 25) * Math.min(1.4, (max.x - min.x) / 3);
    while (w.wake >= 1) {
      w.wake--;
      for (const s of [-1, 1]) {
        const x = max.x * s * 0.75, y = min.y * rnd(0.2, 0.9), px = d.x + m[0] * x + m[1] * y, py = d.y + m[3] * x + m[4] * y;
        this.fx.emit('prt_boatsplash', px, py, level + 0.05, m[0] * s * rnd(1.5, 4) * big + d.vx * 0.35, m[3] * s * rnd(1.5, 4) * big + d.vy * 0.35, rnd(1.5, 3.8) * big, { a: 0.4, size: 0.2 * big, life: 0.16 });
      }
      this.fx.emit('prt_boatsplash', d.x + m[1] * min.y + rnd(-0.4, 0.4), d.y + m[4] * min.y + rnd(-0.4, 0.4), level + 0.05, d.vx * 0.1, d.vy * 0.1, rnd(0.6, 2.4) * big, { a: 0.5, size: 0.3 * big, life: 0.24 });
    }
  }
  // One that falls into the water, or that goes through it
  splash(c, w) {
    const d = c.drv, level = this.water(d.x, d.y, d.z + 1), low = d.z + c.box.min.z * 0.6, inside = level !== null && level !== undefined && low < level;
    if (inside && !w.inside && c.kind !== 'boat' && this.t - w.wasIn > 1) {
      const v = Math.hypot(d.vx, d.vy, d.vz);
      if (v > 2) {
        for (const s of [-1, 0, 1]) this.fx.play('water_splash_big', [d.x + d.m[1] * s * 1.5, d.y + d.m[4] * s * 1.5, level]);
        this.sound?.('splash', d.x, d.y, level, Math.min(1, v / 12));
      }
    }
    if (inside) w.wasIn = this.t;
    w.inside = inside;
  }
  rotor(c, w) {
    const d = c.drv, on = d.rotor > 0.5 && !w.wreck && (!d.hovers || (d.nozzle >= 0.6 && d.rider)), level = on ? this.water(d.x, d.y, d.z) : null, g = on ? this.floor(d.x, d.y, d.z + 0.5) : null;
    const under = level !== null && level !== undefined && (g === null || level > g) ? level : g, h = under === null ? 99 : d.z + c.box.min.z - under;
    if (!on || h > 14) { if (w.dust) { this.fx.stop(w.dust); w.dust = null; } return; }
    w.dust ||= this.fx.play('heli_dust', [d.x, d.y, under]);
    if (!w.dust) return;
    Object.assign(w.dust.fx, { held: Math.max(0, 1 - h / 14), only: under === level ? 2 : 0, share: 0.7 });
    w.dust.at = [d.x, d.y, under + 0.1];
  }

  // ------------------------------------------------------------- knocks
  sparks(c, w, dt) {
    const s = c.drv.scrape, firm = !gripOf(this.grip, s.surf).dust;
    if (!firm || s.l < 0.12) return;
    w.spark += Math.min(3, s.l * 6) * dt * 30;
    const n = Math.min(5, Math.floor(w.spark)), v = s.l * 50 * 0.45;
    w.spark %= 1;
    for (let i = 0; i < n; i++) this.fx.emit('prt_spark', s.x, s.y, s.z + 0.03, s.tx * v + s.nx * 1.5 + rnd(-1.6, 1.6), s.ty * v + s.ny * 1.5 + rnd(-1.6, 1.6), s.tz * v + s.nz * 1.5 + rnd(0, 2.6), { life: rnd(0.4, 0.9) });
    if (n && this.t - (w.scraped || 0) > 0.22) { w.scraped = this.t; this.sound?.('scrape', s.x, s.y, s.z, Math.min(1, s.l * 1.6)); }
  }
  // (a bike that went over on its rear wheel throws him off)
  tipped(c) { if (c.drv.tipped > 38 && c === this.cars.on && !c.seat) { c.drv.tipped = 0; this.thrown?.(c, 90, null); } }
  knock(c, w, driven) {
    const b = c.drv.blow, d = c.drv, mass = d.mass, least = mass / 1500 * 25, up = b.nx * d.m[2] + b.ny * d.m[5] + b.nz * d.m[8];
    if (b.other) {
      const o = [...this.cars.loose.values(), this.cars.on].find(q => q?.drv === b.other);
      // (the tank blows up what it drives into)
      if (o && c.item.model === TANK && o.item.model !== TANK && d.speed > CRUSHES) this.blowUp(o); else if (o) this.take(o, this.wear(o), { ...b, nx: -b.nx, ny: -b.ny, nz: -b.nz }, b.force, false);
    }
    if (b.force < least * 0.8) return;
    if (this.t - (w.knocked || 0) > 0.12) { w.knocked = this.t; this.sound?.(up > 0.6 ? 'land' : 'crash', b.x, b.y, b.z, Math.min(1, b.force / mass * 3)); }
    if (up > 0.6) return;                                                                 // (landing on its wheels breaks nothing)
    this.take(c, w, b, b.force, driven);
  }
  take(c, w, b, force, driven) {
    const d = c.drv, mass = d.mass, least = mass / 1500 * 25;
    if (force <= least) return;
    // the rider comes off
    if ((c.kind === 'bike' || c.def.vehicleType === 'quad') && c === this.cars.on) {
      const m = d.m, ahead = b.nx * m[1] + b.ny * m[4] + b.nz * m[7], side = b.nx * m[0] + b.ny * m[3] + b.nz * m[6], up = b.nx * m[2] + b.ny * m[5] + b.nz * m[8];
      let k = Math.abs(ahead) > 0.85 && b.nz > 0.85 ? 7 * b.nz * b.nz + 0.6 : 0.6;
      if (m[8] < 0) k = 5;
      const by = force / mass * 576 * (Math.abs(ahead) * k + Math.max(up, 0) * 0.05 + Math.abs(side) * 0.45 - Math.min(up, 0) * 1.5);
      if (by > 75) { this.thrown?.(c, by, b); if (c !== this.cars.on) driven = false; }
    }
    const n = Math.min(10, 2 + Math.round((force - least) / mass * 40));
    for (let i = 0; i < n; i++) {
      this.fx.emit('prt_spark', b.x, b.y, b.z, b.nx * 3 + rnd(-4, 4), b.ny * 3 + rnd(-4, 4), rnd(0, 4), { life: rnd(0.4, 1) });
      if (i < 4 && c.kind !== 'bike') this.fx.emit('prt_cardebris', b.x, b.y, b.z, b.nx * 2.5 + rnd(-3, 3), b.ny * 2.5 + rnd(-3, 3), rnd(1, 4.5), { r: 0.5, g: 0.5, b: 0.5, size: 0.05, life: 0.18 });
    }
    if (force > least * 3) this.fx.emit('prt_collisionsmoke', b.x, b.y, b.z, 0, 0, 0.4, { r: 0.75, g: 0.7, b: 0.65, a: 0.25, size: 0.25, life: 0.2 });
    if (driven) this.shake?.(force / mass * 50);
    if (c.kind === 'car' && !this.safe?.(c)) this.break(c, w, b, force);
    this.hurt(c, w, (force - least) * (d.hd.damage || 0.5) * 0.6 * (driven ? 0.5 : 0.67));
  }
  hurt(c, w, by) { if (!w.wreck && by > 0 && !this.safe?.(c)) { w.health = Math.max(1, w.health - by); w.last = this.t; } }

  // The part that was hit gives in: first it bends, after some more it comes off
  break(c, w, b, force) {
    const d = c.drv, m = d.m, rx = b.x - d.x, ry = b.y - d.y, rz = b.z - d.z, x = rx * m[0] + ry * m[3] + rz * m[6], y = rx * m[1] + ry * m[4] + rz * m[7], z = rx * m[2] + ry * m[5] + rz * m[8];
    const { min, max } = c.box, u = x / max.x, side = u > 0 ? 'r' : 'l', out = [];
    const v = y > 0 ? y / max.y : -y / min.y;
    if (v > 0.72) {
      out.push(v < 0 ? 'bump_rear' : 'bump_front');
      if (Math.abs(u) > 0.5) out.push(`wing_${side}f`);
      if (w.parts.bump_front && force > d.mass * 0.2) out.push('bonnet', 'windscreen');
    } else if (v < -0.72) { out.push('bump_rear'); if ((w.parts.bump_rear || 0) < 2) out.push('boot'); } else if (z > max.z * 0.6) out.push('windscreen');
    else out.push(v > 0.3 ? `wing_${side}f` : v > -0.15 ? `door_${side}f` : `door_${side}r`);
    for (const p of out) if (force * 4 * (d.hd.damage || 0.5) * PARTS[p][0] * (p === 'windscreen' ? 0.6 : 1) > GIVES) this.worse(c, w, p);
  }
  worse(c, w, part) {
    const s = w.parts[part] = (w.parts[part] || 0) + 1, off = PARTS[part][1];
    // (with the paintjob on them before any of them is taken to the vehicle)
    w.broken ||= app.editor.models.brokenParts(c.item.model).then(async (g) => { if (this.gone) return null; await app.editor.applyVehicleVisuals(g, { ...c.item, components: [] }); return g; }).catch(() => null);
    w.broken.then((g) => {
      if (!g || this.gone || c.wear !== w || !c.node.parent) return;                       // (put right while they were being read)
      const body = c.node.children[0], whole = body.children.find(o => o.userData.frameName === `${part}_ok`), bent = g.children.find(o => o.name === `${part}_dam`) || body.children.find(o => o.name === `${part}_dam`);
      if (!whole || !(whole.visible || bent?.parent === body)) return;
      if (bent && bent.parent !== body) { body.add(bent); bent.userData.noPick = true; whole.visible = false; (w.swapped ||= []).push({ whole, bent }); this.unlit?.(c.uid); if (w.wreck) this.darken(w, bent); if (part === 'windscreen') this.glass(c); }
      if (off && s >= off) {
        const from = bent || whole;
        if (from.visible) this.drop(c, from);
        from.visible = false; whole.visible = false;
        if (!bent) (w.swapped ||= []).push({ whole });
      }
      app.vp.requestRender();
    });
  }
  glass(c) {
    const p = this.point(c, 0, c.box.max.y * 0.35, c.box.max.z * 0.7).clone();
    for (let i = 0; i < 12; i++) this.fx.emit('prt_glass', p.x + rnd(-0.5, 0.5), p.y + rnd(-0.5, 0.5), p.z, rnd(-2, 2) + c.drv.vx * 0.5, rnd(-2, 2) + c.drv.vy * 0.5, rnd(0, 2.5), { size: 0.02, life: 0.16 });
    this.sound?.('glass', p.x, p.y, p.z, 0.8);
  }
  // A part that came off: it flies, falls and stays a while
  drop(c, mesh) {
    if (this.bits.length >= BITS) this.bits.shift().o.removeFromParent();
    const o = new THREE.Group(), inner = mesh.clone(false), d = c.drv, mid = new THREE.Vector3();
    mesh.updateWorldMatrix(true, false);
    mesh.geometry.boundingBox || mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox.getCenter(mid);
    inner.position.copy(mid).negate(); inner.quaternion.identity(); inner.scale.setScalar(1); inner.visible = true;
    o.add(inner);
    o.position.copy(mid).applyMatrix4(mesh.matrixWorld); mesh.getWorldQuaternion(o.quaternion);
    o.userData.inGame = o.userData.noPick = true; inner.userData = { noPick: true };
    app.vp.scene.add(o);
    const s = mesh.geometry.boundingBox.getSize(V), flat = Math.min(s.x, s.y, s.z) / 2;
    this.bits.push({ o, flat, vx: d.vx * 0.7 + rnd(-2, 2), vy: d.vy * 0.7 + rnd(-2, 2), vz: Math.max(0, d.vz) + rnd(2, 5), ax: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), turn: rnd(3, 9), t: 0 });
  }
  tickBits(dt) {
    this.bits = this.bits.filter((b) => {
      b.t += dt;
      if (b.t > 20) { b.o.removeFromParent(); return false; }
      if (b.still) return true;
      const p = b.o.position;
      b.vz -= 20 * dt;
      p.x += b.vx * dt; p.y += b.vy * dt; p.z += b.vz * dt;
      b.o.quaternion.premultiply(Q.setFromAxisAngle(b.ax, b.turn * dt));
      const g = this.floor(p.x, p.y, p.z + 0.8);
      if (g !== null && p.z < g + b.flat + 0.03) {
        p.z = g + b.flat + 0.03;
        if (b.vz < -2) { this.fx.emit('prt_spark', p.x, p.y, g + 0.05, b.vx * 0.3, b.vy * 0.3, 2, {}); this.sound?.('part', p.x, p.y, g, Math.min(1, -b.vz / 10)); }
        b.vz = -b.vz * 0.3; b.vx *= 0.65; b.vy *= 0.65; b.turn *= 0.55;
        if (Math.hypot(b.vx, b.vy, b.vz) < 0.7) b.still = true;
      }
      return true;
    });
  }

  // ------------------------------------------------------------- the health, the fire and the end
  health(c, w, dt) {
    const d = c.drv, plane = c.kind === 'plane';
    if (w.wreck) return;
    const h = w.health, sunk = d.sunk && c.kind !== 'boat';
    if (h < SMOKES && h >= BURNS && !plane && !sunk) {
      const e = this.dummy(c, 'engine')?.elements;
      w.smoke ||= this.fx.play(d.hd.engine === 'E' && this.fx.has('overheat_car_electric') ? 'overheat_car_electric' : 'overheat_car', e ? [e[12], e[13], e[14]] : [0, c.box.max.y * 0.7, c.box.max.z * 0.3], { node: c.node });
      if (w.smoke) { w.smoke.fx.held = 1 - (h - BURNS) / (SMOKES - BURNS); w.smoke.fx.drift = [d.vx, d.vy, d.vz]; }
    } else if (w.smoke) { this.fx.stop(w.smoke); w.smoke = null; }
    if (h >= BURNS || sunk) { w.burn = 0; if (w.fire) { this.fx.stop(w.fire); w.fire = null; } return; }
    const e = this.dummy(c, 'engine')?.elements;
    w.fire ||= this.fx.play(c.kind === 'bike' ? 'fire_bike' : 'fire_car', e ? [e[12], e[13], e[14]] : [0, c.box.max.y * 0.6, 0.2], { node: c.node });
    if (w.fire) w.fire.fx.drift = [d.vx, d.vy, d.vz];
    if (!w.burn) this.sound?.('fire', d.x, d.y, d.z, 1);
    w.burn += dt;
    if (w.burn > BURN_TIME) this.blowUp(c);
  }
  // It blows up: thrown up, black, on fire; whoever is near feels it
  blowUp(c) {
    const w = this.wear(c), d = c.drv, inside = c === this.cars.on;
    if (w.wreck) return;
    if (this.safe?.(c)) { this.blast(d.x, d.y, d.z, { but: c }); return; }
    w.wreck = true; w.health = 0; w.burn = 0;
    for (const k of ['smoke', 'fire']) if (w[k]) { this.fx.stop(w[k]); w[k] = null; }
    for (const p of c.kind === 'car' ? ['bump_front', 'bump_rear', 'bonnet', 'boot', 'windscreen', 'door_lf', 'door_rf'] : []) { this.worse(c, w, p); if (PARTS[p][1] && Math.random() < 0.6) { w.parts[p] = 5; this.worse(c, w, p); } }
    this.scorch(c, w);
    d.push(rnd(-0.02, 0.02) * d.mass, rnd(-0.02, 0.02) * d.mass, 0.13 * d.mass);
    d.twist(0, 0, 0.012 * d.mass, rnd(-1, 1), rnd(-1.5, 1.5), 0);
    c.rest = 4;
    this.blast(d.x, d.y, d.z, { but: c, kind: c.kind === 'plane' || c.kind === 'heli' || c.kind === 'boat' ? 'big' : 'car' });
    const fire = this.fx.play('fire_large', [0, 0, 0.3], { node: c.node, seconds: WRECK_FIRE });
    if (fire) { w.burning = true; this.fires.push({ one: fire, until: this.t + WRECK_FIRE, w }); }
    if (inside) this.dead?.();
  }
  // An explosion of the game there. kind: of what (BLASTS)
  blast(x, y, z, { but = null, kind = 'car' } = {}) {
    const { wide, fx, fuel, push } = BLASTS[kind];
    this.fx.play(fx, [x, y, z + 0.3]);
    // (the burning fuel that flies out of a vehicle, in up to four ways)
    if (fuel) for (let i = 0; i < 4; i++) {
      if (i && Math.random() < 0.5) continue;
      const a = rnd(-1, 1), b = rnd(-1, 1), up = rnd(0.2, 1), from = rnd(0.5, 2), v = rnd(20, 30);
      for (const s of [0.03, 0.1, 0.17]) { const l = from + v * s; this.fx.play('explosion_fuel_car', [x + a * l, y + b * l, z + up * l]); }
    }
    this.sound?.('boom', x, y, z, 1);
    const me = this.at(), l = Math.hypot(me.x - x, me.y - y, me.z + 1 - z);
    if (l < SHAKES) this.shake?.(18 * (1 - l / SHAKES));
    this.scar?.(x, y, z);
    this.people?.(x, y, z, wide);
    this.street?.blown(x, y, z, wide, push);
    if (l < wide && !this.cars.on) this.hurtHim?.(BLAST_HURTS * blastAt(l, wide));
    for (const o of [this.cars.on, ...this.cars.loose.values()]) {
      if (!o || o === but) continue;
      const q = o.drv, dx = q.x - x, dy = q.y - y, dz = q.z - z, r = Math.hypot(dx, dy, dz) || 1;
      if (r > wide) continue;
      // (it lifts the side that is nearer, and moves what is light)
      const k = blastAt(r, wide), { min, max } = o.box, m = q.m, at = [-dx * m[0] - dy * m[3] - dz * m[6], -dx * m[1] - dy * m[4] - dz * m[7], -dx * m[2] - dy * m[5] - dz * m[8]].map((v, i) => { const e = 'xyz'[i]; return Math.max(min[e], Math.min(max[e], v)); });
      const px = m[0] * at[0] + m[1] * at[1] + m[2] * at[2], py = m[3] * at[0] + m[4] * at[1] + m[5] * at[2], pz = m[6] * at[0] + m[7] * at[1] + m[8] * at[2];
      const nx = dx + px, ny = dy + py, nz = Math.max(0.2, dz + pz), n = Math.hypot(nx, ny, nz) || 1, f = k * push * Math.min(1, q.mass / 3000);
      q.twist(nx / n * f, ny / n * f, nz / n * f, px, py, pz);
      q.push(nx / n * f * 0.25, ny / n * f * 0.25, nz / n * f * 0.4);
      o.rest = 3;
      const w = this.wear(o);
      if (w.wreck) continue;
      // (one that has no more to give blows up at once)
      if (CAR_HURTS * k >= w.health && !this.safe?.(o)) { w.health = 1; w.burn = Math.max(w.burn || 0, BURN_TIME - rnd(0.05, 0.4)); } else this.hurt(o, w, CAR_HURTS * k);
    }
  }
  // Burnt: every piece of it gets dark
  scorch(c, w) {
    w.burnt = [];
    this.unlit?.(c.uid);
    this.darken(w, c.node);
  }
  darken(w, root) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      w.burnt.push({ o, m: o.material });
      const dark = (m) => { const n = m.clone(); n.userData = { ...m.userData }; n.color?.multiplyScalar(0.12); return n; };
      o.material = Array.isArray(o.material) ? o.material.map(dark) : dark(o.material);
    });
  }
  // As good as new (the action of the project that repairs, and the end of the test)
  repair(c) {
    const w = c?.wear;
    if (!w) return;
    for (const k of ['smoke', 'fire', 'dust']) if (w[k]) this.fx.stop(w[k]);
    for (const f of this.fires) if (f.w === w) { this.fx.stop(f.one); w.burning = false; }
    this.fires = this.fires.filter(f => f.w !== w);
    for (const j of w.jets || []) this.fx.stop(j);
    for (const q of c.drv.wheels) q.flat = false;
    for (const s of w.swapped || []) { s.whole.visible = true; s.bent?.removeFromParent(); s.bent?.traverse(o => o.geometry?.dispose()); }
    for (const b of w.burnt || []) { for (const m of [b.o.material].flat()) m.dispose(); b.o.material = b.m; }
    c.wear = null; this.worn.delete(c);
    w.broken?.then((g) => g?.traverse(o => o.geometry?.dispose()));       // (the broken parts it did not use)
  }

  dispose() {
    this.gone = true;
    for (const b of this.bits) b.o.removeFromParent();
    for (const c of [...this.worn]) this.repair(c);
    this.bits.length = 0;
  }
}
