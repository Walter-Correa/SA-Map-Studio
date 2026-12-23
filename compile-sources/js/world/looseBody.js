// SPDX-License-Identifier: MPL-2.0
// A thing of the street that came loose (a cone, a sign, a hydrant, a barrel) as it flies, falls and rolls in "Test in editor": its weight, how it turns and
// how the air holds it come from data/object.dat, and it moves by the rules of the vehicles (world/driver.js), so one pushes the other as in the game.
// The unit of speed is the one of the game: metres per 1/50 of a second.
import { Driver } from './driver.js';

const FPS = 50, STEP = 1 / 50, GRAVITY = 0.008;
const POINTS = 14;                      // the points of its shape that touch what is around, at most
const STILL = 0.012, STILL_TURN = 0.02, SLEEPS = 0.5;      // slower than this (and than this much of a turn) for so many s, it stops being calculated

// The points of a shape (world/walkCol.js) that reach farthest to each side: [[x, y, z, radius]]
export function cornersOf(shape) {
  const all = [], { v, boxes: B, sph: S } = shape;
  if (v) for (let i = 0; i < v.length; i += 3) all.push([v[i], v[i + 1], v[i + 2], 0]);
  for (let i = 0; i < B.length; i += 6) for (let k = 0; k < 8; k++) all.push([B[i + (k & 1 ? 3 : 0)], B[i + (k & 2 ? 4 : 1)], B[i + (k & 4 ? 5 : 2)], 0]);
  for (let i = 0; i < S.length; i += 4) all.push([S[i], S[i + 1], S[i + 2], S[i + 3]]);
  const out = [], ways = [];
  for (const z of [-1, 1]) for (const x of [-1, 1]) for (const y of [-1, 1]) ways.push([x, y, z]);
  ways.push([1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]);
  for (const [x, y, z] of ways) {
    let best = null, far = -Infinity;
    for (const p of all) { const d = p[0] * x + p[1] * y + p[2] * z + p[3]; if (d > far) { far = d; best = p; } }
    if (best && out.length < POINTS && !out.some(p => Math.hypot(p[0] - best[0], p[1] - best[1], p[2] - best[2]) < 0.05)) out.push(best);
  }
  // (a point is a small ball that reaches as far as it)
  return out.map(([x, y, z, r]) => {
    if (r) return [x, y, z, r];
    const k = [x - shape.cx, y - shape.cy, z - shape.cz], l = Math.hypot(...k) || 1, s = Math.min(0.05, l * 0.4);
    return [x - k[0] / l * s, y - k[1] / l * s, z - k[2] / l * s, s];
  });
}

export class LooseBody {
  // at: { x, y, z, q (its turn, [x, y, z, w]) }; row: { mass, turn, air, sinks } of object.dat
  constructor(col, uid, shape, at, row, { grip = null, water = null } = {}) {
    Object.assign(this, { col, uid, grip, water, kind: 'object', x: at.x, y: at.y, z: at.z, q: at.q.slice() });
    this.mass = Math.max(1, Math.min(row.mass, 50000)); this.turnMass = Math.max(1, row.turn);
    this.air = Math.max(0.9, Math.min(1, row.air || 0.99)); this.lift = GRAVITY * 100 / Math.max(10, row.sinks || 50);
    this.cx = shape.cx; this.cy = shape.cy; this.cz = shape.cz; this.long = shape.rad; this.high = shape.hi[2] - shape.lo[2];
    this.balls = cornersOf(shape);
    this.m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.mx = this.my = this.mz = this.tx = this.ty = this.tz = 0;
    this.out = []; this.contacts = 0; this.touch = 0; this.hit = 0; this.blow = null; this.scrape = null; this.still = 0; this.awake = 1; this.rest = 1;
    this.turn();
  }
  get vx() { return this.mx * FPS; } get vy() { return this.my * FPS; } get vz() { return this.mz * FPS; }
  // One frame. false when it lies still
  update(dt) {
    if (this.awake) { this.awake = 0; this.rest = SLEEPS; }
    if (this.rest <= 0) return false;
    dt = Math.min(dt, 0.1);
    const v = Math.hypot(this.mx, this.my, this.mz) * FPS, n = Math.max(1, Math.min(4, Math.ceil(Math.max(dt / STEP, v * dt / 0.4)))), ts = dt * FPS / n;
    this.col.without = this.uid;
    const ok = this.col.near(this.x, this.y, this.z, this.long + v * dt + 1);
    this.col.without = null;
    if (!ok) return true;
    this.hit = 0; this.blow = null; this.scrape = null;
    for (let k = 0; k < n; k++) this.step(ts);
    const a = Math.hypot(this.tx, this.ty, this.tz), s = Math.hypot(this.mx, this.my, this.mz);
    this.rest = s < STILL && a < STILL_TURN && this.touch ? this.rest - dt : SLEEPS;
    if (this.rest <= 0) this.mx = this.my = this.mz = this.tx = this.ty = this.tz = 0;
    return true;
  }
  step(ts) {
    this.mz -= GRAVITY * ts;
    const level = this.water?.(this.x + this.comX(), this.y + this.comY(), this.z + this.comZ() + 1), deep = level === null || level === undefined ? 0 : Math.max(0, Math.min(1, (level - this.z - this.comZ()) / Math.max(0.2, this.high) + 0.5));
    if (deep) { this.mz += this.lift * deep * ts; const k = Math.pow(1 - 0.05 * deep, ts); this.mx *= k; this.my *= k; this.mz *= k; this.tx *= k; this.ty *= k; this.tz *= k; }
    const k = Math.pow(this.air, ts), r = this.touch ? Math.pow(0.94, ts) : k;               // (what it lies on also stops it from turning)
    this.mx *= k; this.my *= k; this.mz *= k; this.tx *= r; this.ty *= r; this.tz *= r;
    const cx = this.comX(), cy = this.comY(), cz = this.comZ(), a = Math.hypot(this.tx, this.ty, this.tz);
    if (a > 0.6) { const s = 0.6 / a; this.tx *= s; this.ty *= s; this.tz *= s; }
    this.rotate(this.tx * ts, this.ty * ts, this.tz * ts);
    this.x += this.mx * ts + cx - this.comX(); this.y += this.my * ts + cy - this.comY(); this.z += this.mz * ts + cz - this.comZ();
    this.collide();
  }
}
for (const k of ['turn', 'rotate', 'push', 'comX', 'comY', 'comZ', 'twist', 'massAt', 'speedAt', 'spin', 'collide']) LooseBody.prototype[k] = Driver.prototype[k];
