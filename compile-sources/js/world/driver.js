// SPDX-License-Identifier: MPL-2.0
// How a vehicle goes in "Test in editor" (ui/walkCars.js), against the same collision the person walks on (world/walkCol.js). It is a rigid body: the
// springs of its wheels hold it up, the tyres grip the surface under them, the engine works through its gears, and its own collision (the spheres of
// its model) hits the map and the other vehicles, so it climbs ramps, goes round a loop, jumps, slides, rolls over and floats. The numbers are the
// ones of the handling of the game (world/vehicleData.js), in the units the game works in: metres and radians per 1/50 of a second (`ts`: how many
// of those a step has).
import { PLAIN, gripOf } from './vehicleData.js';

const FPS = 50;                         // units of time of the game in a second
const GRAVITY = 0.008;                  // m per unit², what the vehicles fall with
const STEP = 0.0084;                    // s: the longest step of the calculation
const MOST = 14;                        // steps in a frame
const LIFT = 0.2;                       // m: a wheel also finds the ground this far over the top of its spring
const KEEP = 4;                         // units a wheel still counts as on the ground after it left it
const EFFORT = 3.4;                     // how much more who rides a bicycle pushes when he stands on its pedals
const IDLE = 0.9;                       // the drag of a wheel nobody drives (divided by the mass)
const DAMP_MOST = 0.25;                 // of the speed of a spring, taken off in one step
const BOUNCE = 0.05;                    // of the speed against a wall that comes back
const SPIN_LOSS = 0.12, SPIN_FROM = 0.3;
const AIR = 0.0005;                     // of the drag of the handling: how the air holds it
const NOSE = [-1.2, 1.55, -0.16];          // rad/s: how fast a bike turns in the air with his weight ahead, back, and with none (measured in the game)
const NITRO = 2;
const CALM = 0.007, CALM_TURN = 0.004;    // slower than this with no pedal pressed, the wheels hold it where it is (units: 0.35 m/s)
const CALM_FOR = 5;                    // units until they do
const SOFT_Z = 0.7;                     // steeper than this is a wall: a hit against it lifts little
const V_MOST = 3, W_MOST = 0.25;
const AIR_TURN = 0.0007, AIR_MOST = [0.06, 0.06, 0.02];   // how much the driver of a car turns it in the air (per 1/50 s), and how fast it turns by that at most (on each axis)
const BIKE_LEVER = 2.7;                  // how much what a bike's tyres push ahead lifts its nose, or its tail (measured in the game)
const TARMAC = 4.5;                     // what a tyre holds on a road
// A bike, measured in the game. Nobody moves his weight: with the pedals its nose rises or dives this much, no more (rad); with his weight back and the engine
// pushing it rises on one wheel, and goes over; with his weight ahead and the brake, its tail (rad/s), up to a little past the angle of its handling (HEAVY: what its own
// weight takes from that)
const NOD = 0.13, REAR_UP = 1.95, TAIL_UP = 1.35, TAIL_PAST = 0.09, HEAVY = 0.4;
const LOOSE = 0.72;                     // what its tyres hold on what is not a road (sand, grass, mud), of what a car's would
export const SIDE_STAND = [-0.175, -0.262];    // rad: how it leans when it is still, with who rides it (a foot on the ground) and on its stand (straight while he gets on or off: boards)
const FALLS = 0.01;                     // how fast it falls over with nobody on it, when it is not on its stand
const AIR_LEAN = 0.52, AIR_YAW = 0.45;  // in the air, the keys of the sides: how far it leans (rad) and how fast it turns (rad/s)
const SEA = { tyre: 0.6, body: 0, group: 5, wet: 0 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const FRAME = 50 / 30;                 // a frame of the game, at the 30 a second it was made for
const LIFTS = 0.68;                    // the speed of the blades, of the most they have, that lifts a helicopter
const HOVER_FROM = 0.6;                 // how far down the nozzles of a plane point when it starts to hover
const T = [0, 0, 0];                    // what speedAt() gives

// How the hull of a boat is spread over the water, by row (back, middle, ahead) and column
const HULL = { plain: [0.75, 0.9, 0.75, 0.95, 1, 0.95, 0.4, 0.7, 0.4], sail: [0.55, 0.95, 0.55, 0.75, 1.1, 0.75, 0.3, 0.8, 0.3], raft: [0.65, 0.85, 0.65, 0.85, 1.1, 0.85, 0.65, 0.95, 0.65], fast: [0.7, 0.9, 0.7, 0.95, 1, 0.95, 0.6, 0.7, 0.6] };

export class Driver {
  // kind: 'car' | 'bike' | 'boat' | 'plane' | 'heli'; box: { min, max } of the model in its own place; wheels: the middle of the four wheels (front left,
  // front right, rear left, rear right; a bike: front and rear) { x, y, z, r }; handling: of world/vehicleData.js handlingFor(); balls: the spheres of
  // its collision [[x, y, z, radius]]; hull: the kind of boat (HULL); hover: goes on the water as on the ground; water(x, y, z): the level of the
  // water there or null; grip: of readGrip(); hovers: how the Hydra flies while its nozzles point down (the numbers of another aircraft)
  constructor(col, { kind, box, wheels, handling, balls = null, hull = 'plain', hover = false, water = null, grip = null, airTurn = AIR_TURN, hovers = null }) {
    const h = this.hd = handling || PLAIN;
    Object.assign(this, { col, kind, box, hover, water, grip, airTurn, hovers });
    this.nozzle = hovers ? 1 : 0; this.away = 0;                                          // (0 to 1: how far down they point; how far away the landing gear is)
    this.mass = h.mass || 1500; this.turnMass = h.turn || 4000;
    this.cx = h.cx; this.cy = h.cy; this.cz = this.czOwn = h.cz; this.offFor = 0;                                     // the centre of mass
    this.two = kind === 'bike';
    this.air = h.drag > 0.01 ? h.drag * AIR : h.drag;
    this.hull = HULL[hull] || HULL.plain;
    this.side = GRAVITY * (0.66 + 0.25 * h.grip) * (this.mass < 200 ? 1.35 : 1); this.held = TARMAC;      // (a bike: how hard it turns)
    this.lift = this.mass * 0.8 / (h.sub || 75);                                         // what the water pushes up with
    this.setGears();
    this.lock = clamp(h.lock || 30, 10, 60) * Math.PI / 180;
    const n = wheels.length;
    this.wheels = wheels.map((w, i) => {
      const front = this.two ? i === 0 : i < 2, up = kind === 'boat' ? 0 : h.upper, low = kind === 'boat' ? 0 : h.lower, r = w.r || 0.35, spring = Math.max(0.02, up - low);
      return { x: w.x, y: w.y, z: w.z, r, front, top: w.z + up, spring, line: spring + r, bias: front ? 2 * h.bias : 2 - 2 * h.bias, share: (front ? h.bias : 1 - h.bias) * 4 / n,
        drive: h.drive === '4' || (h.drive === 'F') === front, spin: 0, speed: 0, count: 0, t: 1, was: 1, deep: 0, on: false, sea: false, state: '', slip: 0,
        at: w.z, px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 1, c: null, surf: 0, wz: 0 };
    });
    this.base = Math.max(0.6, this.wheels[0].y - this.wheels[n - 1].y);
    this.balls = (balls?.length ? balls : this.makeBalls()).map(b => [b[0], b[1], b[2], Math.max(0.05, b[3])]);
    this.m = [1, 0, 0, 0, 1, 0, 0, 0, 1];         // its turn: the rows of the matrix (right, ahead and up are its columns)
    this.q = [0, 0, 0, 1];
    this.x = this.y = this.z = 0;                 // the middle of the vehicle, as the project keeps it
    this.rider = false; this.stand = true;        // (a bike: somebody rides it; it stands on its side stand)
    this.floorC = null; this.waiting = false; this.cap = 0; this.boost = false; this.contacts = 0; this.touch = 0; this.landed = false; this.drown = 0;
    this.out = [];
    this.reset();
  }
  reset() {
    this.stick = [0, 0, 0];                       // (a plane: the ailerons, the elevators and the rudder, which follow the keys)
    this.mx = this.my = this.mz = 0;              // its speed
    this.tx = this.ty = this.tz = 0;              // how it turns
    this.raw = 0; this.steer = 0; this.gas = 0; this.pedal = 0; this.gear = 1; this.ratio = 0; this.pull = 1; this.lean = 0; this.tip = 0; this.tipped = 0; this.burn = false; this.warm = 1;
    this.grounded = false; this.sunk = false; this.still = 0; this.sea = null; this.wet ||= 0; this.hit = 0; this.scrape = null; this.rotor = 0; this.airFor = 0; this.wave = 0; this.over = false;
    for (const w of this.wheels) { w.count = 0; w.t = w.was = 1; w.on = false; w.state = ''; w.c = null; w.at = w.z; w.slip = 0; w.speed = 0; }
  }

  // The speeds of the gears, from the top speed of the handling
  setGears() {
    const h = this.hd, acc = h.acc * 0.00016;
    let v = h.max * 0.0055556;
    while (v > 0) { v -= 0.01; if (v * v * (Math.max(h.drag, 0.01) / 2) / 1000 <= acc / 6) break; }
    const flat = h.flags & 0x1000000;
    this.vMax = flat ? h.max * 0.0055556 : v * 1.2;                                      // (0x1000000: the top speed is the one written)
    this.vBack = flat ? Math.min(-v / 4.8, -0.2) : this.two ? -0.05 : Math.min(-v * 0.3, -0.2);
    this.acc = acc / (h.drive === '4' ? 4 : 2);
    const n = Math.max(1, h.gears | 0), half = 0.5 * this.vMax / n, most = this.vMax - half, g = [{ max: this.vBack, up: -0.01, down: this.vBack }];
    for (let i = 1; i <= n; i++) g.push({ max: i * most / n + half, up: 0, down: -0.01 });
    for (let i = 1; i <= n; i++) {
      const from = i > 1 ? g[i - 1].max : 0, d = g[i].max - from;
      if (i < n) { g[i].up = 0.6667 * d + from; g[i + 1].down = 0.42 * d + from; } else g[i].up = this.vMax;
    }
    this.gears = g;
  }

  // The spheres of the body when the collision of its model cannot be read: around its sides, over the wheels
  makeBalls() {
    const { min, max } = this.box, air = this.kind === 'heli' || this.kind === 'plane';
    let hw = Math.min(-min.x, max.x), y0 = min.y, y1 = max.y;
    if (air) { hw = Math.min(hw, 1.4); y0 = Math.max(y0, -6); y1 = Math.min(y1, 7); }          // (the body, without the wings and the rotor)
    hw = Math.max(0.25, hw);
    const r = clamp(hw * 0.9, 0.25, 0.5), out = [], high = max.z - min.z, z = [min.z + Math.min(0.42 + r, high - r)];
    if (!air && high - r - 0.05 > z[0] - min.z + r) z.push(max.z - r - 0.05);
    const n = Math.max(1, Math.ceil((y1 - y0 - 2 * r) / (r * 2)));
    for (const zz of z) for (let k = 0; k <= n; k++) {
      const y = y0 + r + (y1 - y0 - 2 * r) * k / n;
      if (hw - r < 0.1) out.push([0, y, zz, r]); else out.push([-(hw - r), y, zz, r], [hw - r, y, zz, r]);
    }
    return out;
  }

  // ------------------------------------------------------------- its place, for who uses it (metres and seconds)
  place(x, y, z, yaw) {
    Object.assign(this, { x, y, z });
    this.q = [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)];
    this.turn();
    this.reset();
  }
  // Carried by what is under it: to another place, and turned
  carry(x, y, z, turn) {
    Object.assign(this, { x, y, z });
    if (!turn) return;
    this.rotate(0, 0, turn);
    const c = Math.cos(turn), s = Math.sin(turn);
    [this.mx, this.my] = [this.mx * c - this.my * s, this.mx * s + this.my * c];
  }
  get vx() { return this.mx * FPS; } set vx(v) { this.mx = v / FPS; }
  get vy() { return this.my * FPS; } set vy(v) { this.my = v / FPS; }
  get vz() { return this.mz * FPS; } set vz(v) { this.mz = v / FPS; }
  get speed() { return Math.hypot(this.mx, this.my, this.mz) * FPS; }                                       // m/s
  get forward() { const m = this.m; return (this.mx * m[1] + this.my * m[4] + this.mz * m[7]) * FPS; }
  get yaw() { return Math.atan2(-this.m[1], this.m[4]); }                                                   // rad: 0 = north, counterclockwise
  get pitch() { return Math.asin(clamp(this.m[7], -1, 1)); }                                                // nose up
  get roll() { return Math.atan2(-this.m[6], this.m[8]); }                                                  // to the right
  get parked() { return this.still >= CALM_FOR; }                                                          // held by its wheels: it does not creep down a slope
  get flies() { return this.kind === 'heli' || this.kind === 'plane'; }
  get low() {                                                                                               // the ground under it
    let s = 0, n = 0;
    for (const w of this.wheels) if (w.on) { s += w.wz; n++; }
    return n ? s / n : this.z + this.box.min.z;
  }
  // How fast the engine turns, 0 to 1 (for its sound)
  get revs() {
    const g = this.gears[this.gear] || this.gears[1], from = this.gear > 1 ? this.gears[this.gear - 1].max * 0.55 : 0;
    return clamp((Math.abs(this.forward) / FPS - from) / Math.max(0.05, Math.abs(g.max) - from), 0, 1);
  }

  // The turn as a matrix, from the quaternion
  turn() {
    const [x, y, z, w] = this.q, m = this.m;
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w);
    m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w);
    m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y);
  }
  // Turned by that much around the axes of the world, around its origin
  rotate(ax, ay, az) {
    const a = Math.hypot(ax, ay, az);
    if (a < 1e-9) return;
    const s = Math.sin(a / 2) / a, bx = ax * s, by = ay * s, bz = az * s, bw = Math.cos(a / 2), [x, y, z, w] = this.q;
    const qx = bw * x + bx * w + by * z - bz * y, qy = bw * y - bx * z + by * w + bz * x, qz = bw * z + bx * y - by * x + bz * w, qw = bw * w - bx * x - by * y - bz * z;
    const l = 1 / Math.hypot(qx, qy, qz, qw);
    this.q[0] = qx * l; this.q[1] = qy * l; this.q[2] = qz * l; this.q[3] = qw * l;
    this.turn();
  }

  // ------------------------------------------------------------- forces (the points are from its origin, turned as the world)
  push(fx, fy, fz) { const k = 1 / this.mass; this.mx += fx * k; this.my += fy * k; this.mz += fz * k; }
  comX() { const m = this.m; return m[0] * this.cx + m[1] * this.cy + m[2] * this.cz; }
  comY() { const m = this.m; return m[3] * this.cx + m[4] * this.cy + m[5] * this.cz; }
  comZ() { const m = this.m; return m[6] * this.cx + m[7] * this.cy + m[8] * this.cz; }
  twist(fx, fy, fz, px, py, pz) {
    const rx = px - this.comX(), ry = py - this.comY(), rz = pz - this.comZ(), k = 1 / this.turnMass;
    this.tx += (ry * fz - rz * fy) * k; this.ty += (rz * fx - rx * fz) * k; this.tz += (rx * fy - ry * fx) * k;
  }
  // How heavy it is for a push there, in that direction
  massAt(px, py, pz, dx, dy, dz) {
    const rx = px - this.comX(), ry = py - this.comY(), rz = pz - this.comZ(), ax = ry * dz - rz * dy, ay = rz * dx - rx * dz, az = rx * dy - ry * dx;
    return 1 / ((ax * ax + ay * ay + az * az) / this.turnMass + 1 / this.mass);
  }
  // The same for a tyre: the game does not count the centre of mass there, and that is what keeps the tail of its cars behind in a bend
  tyreMass(px, py, pz, dx, dy, dz) {
    const ax = py * dz - pz * dy, ay = pz * dx - px * dz, az = px * dy - py * dx;
    return 1 / ((ax * ax + ay * ay + az * az) / this.turnMass + 1 / this.mass);
  }
  speedAt(px, py, pz) {
    const rx = px - this.comX(), ry = py - this.comY(), rz = pz - this.comZ();
    T[0] = this.mx + this.ty * rz - this.tz * ry; T[1] = this.my + this.tz * rx - this.tx * rz; T[2] = this.mz + this.tx * ry - this.ty * rx;
  }
  // Turned around one of its own axes (0 right: the nose up; 1 ahead: to the right; 2 up: to the left)
  // Thrown up by who rides it (m per 1/50 s), its nose a little first
  hop(v) { this.mz += v; this.spin(0, 0.012); }
  spin(axis, by) { const m = this.m; this.tx += m[axis] * by; this.ty += m[axis + 3] * by; this.tz += m[axis + 6] * by; }

  // ------------------------------------------------------------- a frame
  // input: { gas (-1 back or brake, 1 ahead), steer (1 left, -1 right), hand (the handbrake), nose (1 down and ahead, -1 up), rudder (1 left), burn (both
  // pedals) }
  update(dt, input) {
    dt = Math.min(dt, 0.1);
    if (!(dt > 1e-6)) return;           // (two frames at the same moment: nothing moves, and nothing can be divided by it)
    const v = this.speed, len = Math.max(-this.box.min.y, this.box.max.y);
    if (!this.col.near(this.x, this.y, this.z, Math.min(len, 9) + v * dt + 2.5)) { this.waiting = true; return; }
    this.waiting = false;
    this.hit = 0; this.scrape = null; this.blow = null;
    const n = clamp(Math.ceil(Math.max(dt / STEP, v * dt / 0.3)), 1, MOST), ts = dt * FPS / n;
    for (let k = 0; k < n; k++) this.step(ts, input);
    // what is seen of it: each wheel at the end of its spring, followed in a moment
    const m = this.m, k = 1 - Math.exp(-dt * 26);
    for (const w of this.wheels) w.at += (w.top - w.spring * w.t - w.at) * k;
    this.airFor = this.contacts || this.kind === 'boat' ? 0 : this.airFor + dt;
    this.hit *= FPS;                                                                                       // m/s
    this.over = m[8] < 0.25 && this.speed < 1.5 && !this.flies;                                            // on its side or its roof
  }

  step(ts, input) {
    const boat = this.kind === 'boat';
    this.pedals(ts, input);
    if (!boat) { this.feel(); this.springs(ts); this.tyres(ts, input); }
    // (what flies feels its weight before the air, a whole frame of the game of it: the lift answers to the speed that leaves)
    const weight = this.flies ? GRAVITY * Math.max(ts, FRAME) : 0;
    this.mz -= weight;
    if (boat) this.sail(ts);
    else if (this.kind === 'plane') this.fly(ts, input);
    else if (this.kind === 'heli') this.rotors(ts, input);
    else if (this.hover) this.cushion(ts, input);
    if (!boat && !this.hover) this.float(ts);
    // the weight and the air
    this.mz += weight - GRAVITY * ts;
    const v = Math.hypot(this.mx, this.my, this.mz), k = Math.pow(Math.max(0, 1 - v * this.air * (this.away >= 1 ? this.hd.fly.gearUp : 1)), ts), w = Math.pow(0.99, ts * 0.6);
    this.mx *= k; this.my *= k; this.mz *= k; this.tx *= w; this.ty *= w; this.tz *= w;
    if (this.two) this.balance(ts, input); else if (!boat && !this.flies) { this.rollBack(ts, v); this.tumble(ts, input); }
    if (v > V_MOST) { const s = V_MOST / v; this.mx *= s; this.my *= s; this.mz *= s; }
    const a = Math.hypot(this.tx, this.ty, this.tz);
    if (a > W_MOST) { const s = W_MOST / a; this.tx *= s; this.ty *= s; this.tz *= s; }
    if (this.cap > 0) { const most = this.cap / 3.6 / FPS, s = Math.hypot(this.mx, this.my); if (s > most) { this.mx *= most / s; this.my *= most / s; } }
    // nearly still and with no pedal pressed, its wheels hold it: it goes nowhere along the ground, only its springs still move
    const calm = !boat && !this.gas && !this.burn && !(this.kind === 'heli' && this.rotor > LIFTS) && v < CALM && a < CALM_TURN && this.contacts >= Math.min(3, this.wheels.length);
    this.still = calm ? this.still + ts : 0;
    if (this.parked) this.hold(v, a);
    // the centre of mass goes on, and it turns around it
    const cx = this.comX(), cy = this.comY(), cz = this.comZ();
    this.rotate(this.tx * ts, this.ty * ts, this.tz * ts);
    this.x += this.mx * ts + cx - this.comX(); this.y += this.my * ts + cy - this.comY(); this.z += this.mz * ts + cz - this.comZ();
    this.collide();
  }

  hold(v, a) {
    let nx = 0, ny = 0, nz = 0;
    for (const w of this.wheels) if (w.on) { nx += w.nx; ny += w.ny; nz += w.nz; }
    const l = Math.hypot(nx, ny, nz) || 1, up = v < 0.0045 && a < 0.003 ? 0 : (this.mx * nx + this.my * ny + this.mz * nz) / l / l;
    this.mx = nx * up; this.my = ny * up; this.mz = nz * up;
    if (up) this.tz = 0; else this.tx = this.ty = this.tz = 0;
  }

  // The pedals and the wheel as the game reads them from the keys
  pedals(ts, { gas = 0, steer = 0, hand = false, burn = false }) {
    const f = this.forward / FPS, m = this.m;
    this.hand = hand;
    this.raw = clamp(this.raw + (steer - this.raw) * Math.min(1, ts / 5), -1, 1);
    this.gas = 0; this.pedal = 0;
    if (this.keeps && !gas) gas = 1;                                       // (a bicycle: the pedals pressed again and again, or not at all: ui/walkRider.js)
    if (this.coasts && gas > 0) gas = 0;
    this.burn = burn && Math.abs(f) < 0.03 && !this.flies && this.kind !== 'boat';
    if (this.burn) this.gas = 1; else if (gas) { if (Math.abs(f) < 0.01 || gas * f > 0) this.gas = gas; else this.pedal = Math.abs(gas); }
    let a = this.lock * (this.two ? 0.76 : 1) * this.raw * Math.abs(this.raw);
    if (this.two && f > 0.01 && this.grounded) {
      // (a bike turns no more than it can lean: the same push to the side at any speed)
      const most = Math.atan(this.side * Math.min(1, this.held / TARMAC) * this.base / (f * f));
      if (Math.abs(a) > most) a = Math.sign(a) * most;
    } else if (f > 0.01 && this.grounded) {
      // the faster it goes the less the wheel turns: what the tyres can hold (sliding, and against the slide, it turns whole)
      const side = this.mx * m[0] + this.my * m[3] + this.mz * m[6], hold = TARMAC * this.hd.grip / 1000 * 16;
      const most = Math.asin(Math.min(1, hold / (f * f))) / this.lock;
      if (most < 1 && !(a < 0 && side > 0.05) && !(a > 0 && side < -0.05) && !hand) a *= most;
    }
    this.steer = a;
  }

  // ------------------------------------------------------------- the wheels
  // Where each wheel finds the ground, looking down as the vehicle is turned
  feel() {
    const m = this.m, dx = -m[2], dy = -m[5], dz = -m[8];
    let on = 0, floorC = null;
    for (const w of this.wheels) {
      const sx = this.x + m[0] * w.x + m[1] * w.y + m[2] * w.top, sy = this.y + m[3] * w.x + m[4] * w.y + m[5] * w.top, sz = this.z + m[6] * w.x + m[7] * w.y + m[8] * w.top;
      let h = this.col.ray(sx - dx * LIFT, sy - dy * LIFT, sz - dz * LIFT, dx, dy, dz, w.line + LIFT);
      if (h && h.nx * dx + h.ny * dy + h.nz * dz > -0.15) h = null;                                         // (the side of something, not a ground)
      if (this.away) h = null;                                                                               // (its wheels are inside)
      if (this.hover && this.kind === 'plane') h = null;                                                   // (a Skimmer has no wheels: on land its floats touch)
      if (this.hover && dz < -0.3) {
        const lv = this.water?.(sx, sy, sz + 1), t = lv === null || lv === undefined ? Infinity : (sz - LIFT * dz - lv + (this.flies ? 0.35 : 0)) / -dz;
        if (t < (h ? h.t : w.line + LIFT)) h = { t: Math.max(0, t), nx: 0, ny: 0, nz: 1, surf: 39, c: null, sea: true };
      }
      w.was = w.t;
      if (!h) { w.on = false; w.t = 1; w.deep = 0; continue; }
      const d = h.t - LIFT;                                                                                   // from the top of the spring
      w.on = true; on++;
      w.t = clamp((d - w.r) / w.spring, 0, 1);
      // (a tyre that burst holds that corner lower, now more and now less)
      if (w.flat && Math.random() * (98 + Math.abs(this.forward) * 0.8) < 100) w.t = Math.min(1, w.t + w.r / w.line / 4);
      w.deep = Math.max(0, w.r - d);
      w.sea = !!h.sea;
      w.nx = h.nx; w.ny = h.ny; w.nz = h.nz; w.surf = h.surf; w.c = h.c;
      w.px = sx + dx * d - this.x; w.py = sy + dy * d - this.y; w.pz = sz + dz * d - this.z; w.wz = this.z + w.pz;
      floorC = h.c || floorC;
    }
    this.floorC = floorC;
    this.contacts = on;
    this.landed = on > 0 || this.touch > 0;
  }

  springs(ts) {
    const h = this.hd, m = this.m;
    for (const w of this.wheels) if (w.on) { this.speedAt(w.px, w.py, w.pz); w.vx = T[0]; w.vy = T[1]; w.vz = T[2]; }
    for (const w of this.wheels) {
      if (!w.on) continue;
      const push = (1 - w.t) * this.mass * h.force * w.share * 0.016 * ts;
      // along the ground's own way up; on a wall or a ceiling, along the vehicle's
      const up = w.nz > 0.35, ax = up ? w.nx : m[2], ay = up ? w.ny : m[5], az = up ? w.nz : m[8];
      const vn = w.vx * ax + w.vy * ay + w.vz * az, mass = this.massAt(w.px, w.py, w.pz, ax, ay, az);
      let f = push + clamp(-clamp(ts * h.damp, 0, DAMP_MOST) * vn * mass, -push * 0.999, push * 0.999);
      // pressed in a moment (a landing), a heavy damper holds more
      if (h.comp > 0 && w.was - w.t > 0.3 && vn < 0) f += Math.min(-vn * mass * 0.5, h.comp * 0.002 * this.mass * (w.was - w.t) * ts);
      // past the end of the spring: the wheel itself stops on the ground
      if (w.deep > 0) {
        if (vn < 0) f = Math.max(f, -vn * mass * 0.55);
        const k = Math.min(0.06, w.deep * 0.35);
        this.x += w.nx * k; this.y += w.ny * k; this.z += w.nz * k;
      }
      this.push(ax * f, ay * f, az * f);
      this.twist(ax * f, ay * f, az * f, w.px, w.py, w.pz);
    }
  }

  // How hard the engine pushes each wheel it drives in this step
  engine(ts, f) {
    if (this.flies || this.hover || !this.gas || this.sunk || this.burn) { this.pull += (1 - this.pull) * 0.1; if (f >= -0.01 && this.gear === 0) this.gear = 1; return 0; }
    const g = this.gears, n = g.length - 1, h = this.hd;
    if (f < this.vBack || f > this.vMax) return 0;
    for (let k = 0; k <= n; k++) {
      const q = g[this.gear];
      if (f > q.up && this.gear < n && !(this.gear === 0 && this.gas <= 0)) this.gear++;
      else if (f < q.down && this.gear > 0 && !(this.gear === 1 && this.gas >= 0)) this.gear--;
      else break;
    }
    if (this.gas < 0 && f < 0.01) this.gear = 0;
    const q = g[this.gear], part = n > 1 ? 1 - (this.gear - 1) / (n - 1) : 0;
    const mult = n === 1 ? 1 : this.gear === 0 ? 4.5 : 1 + part * part * (h.flags & 1 ? 5 : h.flags & 2 ? 4 : 3), fast = this.boost && this.gas > 0;
    let a = mult * this.acc * (fast && !this.two ? NITRO : 1) * (1 + (this.effort || 0) * EFFORT) * 0.4 * this.gas * ts;
    // an engine with a lot of inertia takes its time to go up
    const some = this.vMax / n / 3, first = this.gear === 1;
    const now = this.gear === 0 ? some - f : first ? some + f : f - q.down, all = this.gear === 0 ? some - q.down : first ? some + q.up : q.up - q.down, r = now / Math.max(0.01, all);
    if (this.wheels.some(w => w.drive && w.count > 0)) {
      const slow = clamp(1 - (r - this.ratio) * h.inertia * (fast ? 0.5 : 1) / ts, 0.1, 1), keep = Math.pow(0.85, ts);
      this.ratio = r; this.pull = slow * (1 - keep) + keep * this.pull;
    } else { this.ratio = Math.min(1, this.ratio + Math.abs(this.gas) / Math.max(1, h.inertia) * ts * 0.1); this.pull = 0.1; }
    a *= this.pull;
    const over = this.gear === 0 ? q.max - f : f - q.max;
    return over > 0 ? a * (1 - Math.min(over / 0.05, 1)) : a;
  }

  tyres(ts, { hand = false, nose = 0 }) {
    const h = this.hd, m = this.m, rear = h.flags & 0x20;
    let on = 0;
    // (all the tyres answer to the same moment: one after the other, the last ones would feel what the first ones just did)
    for (const w of this.wheels) { w.count = w.on ? KEEP : Math.max(0, w.count - ts); if (w.on) { on++; this.speedAt(w.px, w.py, w.pz); w.vx = T[0]; w.vy = T[1]; w.vz = T[2]; } }
    this.grounded = on >= (this.two ? 1 : 2);
    const thrust = this.engine(ts, this.forward / FPS), brake0 = h.brake * 0.0004 * this.pedal * ts;
    if (!this.burn && this.warm > 1) this.warm = 1 + (this.warm - 1) * Math.pow(0.995, ts);
    for (const w of this.wheels) {
      if (!w.on) {
        // turning in the air
        w.state = ''; w.slip = 0;
        w.speed = w.drive && this.gas ? clamp(w.speed + this.gas * 0.05 * ts, -0.8, 1.2) : w.speed * Math.pow(0.97, ts);
        w.spin += w.speed * ts / w.r;
        continue;
      }
      // (a bike that brakes with nobody ahead barely lifts its tail: it brakes as if its two tyres were there)
      const both = this.two && on === 1 && w.front && this.pedal > 0 && !(nose > 0) ? 2 : 1;
      let gone = w.drive ? thrust : 0, brake = brake0 * both * (w.front ? 2 * h.brakeBias : 2 - 2 * h.brakeBias), grip = h.grip / 1000 * (w.front ? 2 * h.gripBias : 2 - 2 * h.gripBias);
      if (hand && !w.front && !(h.flags & 0x10)) brake = 20000;
      const smoke = this.burn && w.drive && (!w.front || h.drive === 'F');
      if (this.burn) { brake = 20000; gone = 0; if (smoke) this.warm = Math.min(3, this.warm + ts / 1000); }
      if (!w.front && w.drive) grip *= this.warm;
      const s = w.sea ? SEA : gripOf(this.grip, w.surf);
      // the more its spring is pressed, the more it grips
      // (not a bike: whoever rides it keeps its two tyres on the ground, however hard it brakes)
      let hold = s.tyre * grip * (1 + s.wet * this.wet) * (this.two ? w.bias * both : Math.min(w.bias * h.force * 4 * (1 - w.t), 2)) * ts;
      if (this.two) { const loose = s.group > 2 ? LOOSE : 1; hold *= (this.mass < 200 ? 2 : 1.6) * loose; if (w.front) this.held = s.tyre * loose; } else if (s.group > 2) hold *= h.flags & 0x200000 ? 1.4 : h.flags & 0x100000 ? 1.15 : 1;
      // the way it rolls, on the ground it is on
      const a = rear ? (w.front ? 0 : -this.steer) : w.front ? this.steer : hand && h.flags & 0x40 ? -this.steer * 0.5 : 0, dn = m[1] * w.nx + m[4] * w.ny + m[7] * w.nz;
      let fx = m[1] - dn * w.nx, fy = m[4] - dn * w.ny, fz = m[7] - dn * w.nz;
      const l = Math.hypot(fx, fy, fz) || 1;
      fx /= l; fy /= l; fz /= l;
      let rx = fy * w.nz - fz * w.ny, ry = fz * w.nx - fx * w.nz, rz = fx * w.ny - fy * w.nx;
      if (a) {
        const c = Math.cos(a), k = Math.sin(a), ux = c * fx - k * rx, uy = c * fy - k * ry, uz = c * fz - k * rz;
        rx = k * fx + c * rx; ry = k * fy + c * ry; rz = k * fz + c * rz; fx = ux; fy = uy; fz = uz;
      }
      this.wheel(w, ts, on, gone, brake, hold, fx, fy, fz, rx, ry, rz);
      if (smoke) { w.state = 'spin'; w.slip = 1; w.speed = 0.6; w.spin += 0.6 * ts / w.r; }
    }
  }

  // One tyre: what it gives ahead and to the side, no more than it can hold
  wheel(w, ts, on, thrust, brake, hold, fx, fy, fz, rx, ry, rz) {
    const h = this.hd, vf = w.vx * fx + w.vy * fy + w.vz * fz, vr = w.vx * rx + w.vy * ry + w.vz * rz, was = w.state, braking = brake !== 0, driving = !braking && thrust !== 0;
    hold = Math.max(0, hold);          // (a spring stretched to its end holds nothing: never less than that)
    if (was) { hold *= h.loss; if (was === 'spin') hold *= 1 - Math.abs(this.gas) * SPIN_LOSS; }
    let state = '', side = -vr / on, ahead = 0;
    // (a tyre that burst holds half as much, and pulls to one side and to the other: the more, the faster it goes)
    if (w.flat) { const k = this.two ? 0.05 : 0.13; hold *= 0.5; side += Math.min(Math.max(vf, 0), this.two ? 0.12 : 0.3) * (Math.random() * 2 - 1) * k; }
    if (driving) { ahead = thrust; side = clamp(side, -hold, hold); } else if (vf) {
      ahead = -vf / on;
      if (!braking && !this.gas) brake = this.kind === 'plane' ? (Math.abs(vf) < 0.03 ? 0.0008 * ts : 0) : IDLE * ts * (this.two ? (this.mass < 200 ? 0.01 : 0.41) / (this.mass + 200) : (this.mass < 500 ? 0.1 : 1) / this.mass);
      if (brake > hold) { if (Math.abs(vf) > 0.005) state = 'lock'; } else ahead = clamp(ahead, -brake, brake);
    }
    const all = Math.hypot(side, ahead);
    if (all > hold) {
      if (!state) state = driving && (vf > 0.15 && w.front ? 2 : 1) * SPIN_FROM * hold < Math.abs(ahead) ? 'spin' : 'skid';
      let k = hold / all;
      if (!was && state === 'spin') k *= h.loss * (1 - Math.abs(this.gas) * SPIN_LOSS);
      ahead *= k; side *= k;
    }
    if (state === 'spin' && this.gas < 0) state = '';
    w.state = state;
    w.slip = state === 'spin' ? 1 : Math.min(1, Math.hypot(vr, state === 'lock' ? vf : 0) * 6);
    w.speed = state === 'lock' || this.parked ? 0 : state === 'spin' ? Math.max(vf, 0) + 0.35 : vf;
    w.spin += w.speed * ts / w.r;
    if (!ahead && !side) return;
    // (one or two wheels far from the middle would throw it back faster than it came)
    if (on < 3 && !this.two) { const x = w.px - this.comX(), y = w.py - this.comY(), k = (1 + (x * x + y * y) * this.mass / this.turnMass) / on; if (k > 1.5) { ahead *= 1.5 / k; side *= 1.5 / k; } }
    let px = fx * ahead + rx * side, py = fy * ahead + ry * side, pz = fz * ahead + rz * side;
    this.push(px * this.mass, py * this.mass, pz * this.mass);
    // the nose dives and rises less the more its springs resist it
    if (!this.two && h.dive > 0 && (braking || driving)) { const k = (braking ? 1 : 0.5) * h.dive * ahead; px -= fx * k; py -= fy * k; pz -= fz * k; }
    const l = Math.hypot(px, py, pz);
    if (l < 1e-12) return;
    const f = Math.min(this.tyreMass(w.px, w.py, w.pz, px / l, py / l, pz / l), 1.4 * this.massAt(w.px, w.py, w.pz, px / l, py / l, pz / l));
    px *= f; py *= f; pz *= f;
    if (!this.two) { this.twist(px, py, pz, w.px, w.py, w.pz); return; }
    // a bike is held up by who rides it: the push to the side only turns it, the one ahead only lifts its nose
    const m = this.m, s = px * m[0] + py * m[3] + pz * m[6], pr = w.px * m[0] + w.py * m[3] + w.pz * m[6], pf = w.px * m[1] + w.py * m[4] + w.pz * m[7];
    // (on one wheel, the weight of who rides it says how far: balance())
    if (on > 1 && (w.front || (!braking && thrust >= 0))) this.twist((px - s * m[0]) * BIKE_LEVER, (py - s * m[3]) * BIKE_LEVER, (pz - s * m[6]) * BIKE_LEVER, w.px - pr * m[0], w.py - pr * m[3], w.pz - pr * m[6]);
    this.twist(s * m[0], s * m[3], s * m[6], pf * m[1], pf * m[4], pf * m[7]);
  }

  // In the air the driver turns it a little: to the sides, and its nose with the keys of the weight; with the handbrake, around itself. Never while he
  // accelerates. Off its wheels for a while, his weight at one side or the other helps it to turn over
  tumble(ts, { gas = 0, steer = 0, nose = 0, hand = false }) {
    const m = this.m;
    this.offFor = this.contacts < 3 ? this.offFor + ts / FPS : 0;
    if (this.offFor > 0.5) {
      const k = Math.min(1, this.offFor - 0.5) * 2, top = 0.08 * this.box.max.z;
      this.cz = this.czOwn + (m[8] > -0.4 ? -steer * top * (m[6] > 0 ? k : -k) : -top * 0.5);
    } else this.cz = this.czOwn;
    if (this.contacts || this.sunk) return;
    const by = this.airTurn * Math.min(1, 3000 / this.turnMass) * ts;
    const go = (axis, want) => { if (want && (this.tx * m[axis] + this.ty * m[axis + 3] + this.tz * m[axis + 6]) * Math.sign(want) < AIR_MOST[axis]) this.spin(axis, want * by); };
    // (with the throttle pressed, only the handbrake and the wheel still turn it)
    if (gas > 0) { if (hand) go(2, steer); return; }
    go(hand ? 2 : 1, hand ? steer : -steer); go(0, -nose);
  }

  // Nearly still on two of its wheels, it falls back on the four
  rollBack(ts, v) {
    if (this.contacts < 1 || this.contacts > 3 || v > 0.06 || this.m[8] < 0.05 || this.m[8] > 0.97) return;
    this.spin(1, (this.m[6] > 0 ? 1 : -1) * 0.0025 * ts);
  }

  // The rider keeps the bike upright over the ground it is on (in the air, over the world), leans it into the turns and moves his weight
  balance(ts, { nose = 0, steer = 0 }) {
    const m = this.m, b = this.hd.bike, on = this.contacts > 0, front = this.wheels[0], back = this.wheels[1];
    let nx = 0, ny = 0, nz = 0;
    for (const w of this.wheels) if (w.on) { nx += w.nx; ny += w.ny; nz += w.nz; }
    if (!on) nz = 1;
    // how far its side is from the plane of that ground
    const l = Math.hypot(nx, ny, nz) || 1, tilt = (m[0] * nx + m[3] * ny + m[6] * nz) / l, rate = this.tx * m[1] + this.ty * m[4] + this.tz * m[7];
    // (with nobody on it, it stands on its side stand; knocked, or left as it goes, it falls over)
    if (!this.rider && this.stand && (Math.abs(tilt) > 0.5 || this.blow?.force / this.mass > 0.06)) this.stand = false;
    if (this.rider || this.stand) this.spin(1, tilt * (on ? 0.03 : 0.0025) * ts - rate * Math.min(1, (on ? 0.35 : 0.06) * ts));
    else { if (on) this.spin(1, -(tilt + (tilt < 0 ? -0.00006 : 0.00006)) * FALLS * ts); this.lean *= Math.pow(0.95, ts); return; }
    // his weight ahead and back: a wheel up while it accelerates or brakes, and the turn of a jump
    const wheelie = back.on && !front.on, stoppie = front.on && !back.on, turns = this.tx * m[0] + this.ty * m[3] + this.tz * m[6];
    const up = Math.asin(clamp((nx * m[1] + ny * m[4] + nz * m[7]) / l, -1, 1)), aim = (v, k) => this.spin(0, (v / FPS - turns) * Math.min(1, k * ts));
    this.tip = on ? this.tip + (nose - this.tip) * Math.min(1, 0.15 * ts) : 0;
    // (past its balance with the engine still pushing, it goes over: tipped, 1/50 s)
    this.tipped = up > 1.1 && nose < 0 && this.gas > 0 && (on || this.touch) ? this.tipped + ts : 0;
    // (in the air it turns as fast as his weight takes it, no more; left alone its nose falls a little)
    if (!on) {
      if (nose || m[7] > -0.35) aim(nose > 0 ? NOSE[0] : nose < 0 ? NOSE[1] : NOSE[2], nose ? 0.4 : 0.06);
      if (steer) this.spin(2, (steer * AIR_YAW / FPS - (this.tx * m[2] + this.ty * m[5] + this.tz * m[8])) * Math.min(1, 0.1 * ts));
    } else if (nose < 0 && this.gas > 0 && this.forward > 0.5 && !stoppie) aim(REAR_UP * -this.tip + HEAVY, 0.6);
    else if (nose > 0 && this.pedal > 0 && !wheelie) { if (stoppie || this.forward > 2) aim(clamp((-Math.abs(b?.stoppie ?? -35) / 57.3 - TAIL_PAST - up) * 5, -TAIL_UP * this.tip, TAIL_UP) - HEAVY, 0.6); }
    // on one wheel with his weight back, the engine let go, he finds the balance; else it comes down by itself
    else if (wheelie) aim(nose < 0 ? clamp(((b?.wheelie ?? 35) / 57.3 - up) * 4, -1.2, 0.6) : clamp((NOD - up) * 8, -1.4, 0.5), 0.4);
    else if (stoppie) aim(clamp((-NOD - up) * 8, -0.5, 1.4), 0.4);
    // the lean that is seen: to the side it turns to; nearly still, it stands on a foot
    const f = this.forward / FPS, most = (b?.maxLean ?? 45) * Math.PI / 180;
    const want = !on ? (steer ? -steer * AIR_LEAN : this.lean) : Math.hypot(this.mx, this.my) < 0.02 && !this.gas ? (this.boards ? 0 : SIDE_STAND[this.rider ? 0 : 1]) : -Math.asin(clamp(f * f * Math.tan(this.steer) / this.base / GRAVITY, -1, 1));
    this.lean += (clamp(want, -most, most) - this.lean) * (1 - Math.pow(b?.desLean ?? 0.93, ts));
  }

  // ------------------------------------------------------------- against the map and the other vehicles
  // (a vehicle of the test that can be pushed is the `body` of its collider: another Driver)
  collide() {
    const out = this.out, m = this.m, col = this.col;
    out.length = 0;
    for (const b of this.balls) {
      const px = m[0] * b[0] + m[1] * b[1] + m[2] * b[2], py = m[3] * b[0] + m[4] * b[1] + m[5] * b[2], pz = m[6] * b[0] + m[7] * b[1] + m[8] * b[2], n = out.length;
      col.contacts(this.x + px, this.y + py, this.z + pz, b[3], out);
      // where each surface touches it: on the sphere
      for (let i = n; i < out.length; i++) { const c = out[i]; c.px = px - c.nx * b[3]; c.py = py - c.ny * b[3]; c.pz = pz - c.nz * b[3]; }
    }
    this.touch = out.length;
    this.beach = false;
    if (!out.length) return;
    if (this.col.street && this.kind !== 'object' && this.strikes(out) && !out.length) return;
    // (a boat: how much its hull holds on what it lies on, shared by the places where it touches. Loose ground holds three times as much, walls and wooden piers not at all)
    const boat = this.kind === 'boat';
    if (boat) for (const c of out) { const s = gripOf(this.grip, c.surf); c.rub = c.nz > 0.6 && s.step !== 'wood' ? s.body / out.length * (s.group === 3 || s.group === 4 ? 3 : 1) * this.stepLong : 0; if (c.nz > 0.1) this.beach = true; }
    let best = null, sum = 0, worst = null;
    for (let turn = 0; turn < 3; turn++) {
      let any = false;
      for (const c of out) {
        const o = c.c?.body && c.c.body !== this ? c.c.body : null;
        let ox = 0, oy = 0, oz = 0;
        if (o) { ox = this.x + c.px - o.x; oy = this.y + c.py - o.y; oz = this.z + c.pz - o.z; }
        this.speedAt(c.px, c.py, c.pz);
        let vx = T[0], vy = T[1], vz = T[2];
        if (o) { o.speedAt(ox, oy, oz); vx -= T[0]; vy -= T[1]; vz -= T[2]; }
        const vn = vx * c.nx + vy * c.ny + vz * c.nz;
        if (vn >= -1e-5) continue;
        any = true;
        let mass = this.massAt(c.px, c.py, c.pz, c.nx, c.ny, c.nz);
        if (o) mass = 1 / (1 / mass + 1 / o.massAt(ox, oy, oz, c.nx, c.ny, c.nz));
        const J = -(1 + BOUNCE) * vn * mass, k = c.nz < SOFT_Z && c.nz > -SOFT_Z ? 0.3 : 1;
        if (-vn > this.hit) this.hit = -vn;
        sum += J;
        if (!worst || J > worst.J) worst = { J, c, o };
        this.push(c.nx * J, c.ny * J, c.nz * J * k);
        this.twist(c.nx * J, c.ny * J, c.nz * J * k, c.px, c.py, c.pz);
        if (o) { o.push(-c.nx * J, -c.ny * J, -c.nz * J * k); o.twist(-c.nx * J, -c.ny * J, -c.nz * J * k, ox, oy, oz); o.awake = 1; }
        // the rub along the surface
        const tx = vx - vn * c.nx, ty = vy - vn * c.ny, tz = vz - vn * c.nz, l = Math.hypot(tx, ty, tz);
        if (l < 1e-5) continue;
        const under = m[2] * c.nx + m[5] * c.ny + m[8] * c.nz > 0.707 && this.contacts > 1, mu = under ? 0.08 : 0.115 * gripOf(this.grip, c.surf).body;
        const most = Math.min(this.massAt(c.px, c.py, c.pz, tx / l, ty / l, tz / l) * l, boat ? c.rub : J * mu), F = -most / l;
        if (boat) c.rub -= most;
        this.push(tx * F, ty * F, tz * F);
        this.twist(tx * F, ty * F, tz * F, c.px, c.py, c.pz);
        if (l > 0.1 && (!best || l > best.l)) best = { l, x: this.x + c.px, y: this.y + c.py, z: this.z + c.pz, nx: c.nx, ny: c.ny, nz: c.nz, tx: tx / l, ty: ty / l, tz: tz / l, surf: c.surf };
      }
      if (!any) break;
    }
    if (best) this.scrape = best;
    // (the hardest knock of the frame: how hard, in the game's units (mass x speed), where, which way it pushes and against what)
    if (worst && sum > (this.blow?.force || 0)) { const c = worst.c; this.blow = { force: sum, x: this.x + c.px, y: this.y + c.py, z: this.z + c.pz, nx: c.nx, ny: c.ny, nz: c.nz, surf: c.surf, other: worst.o }; }
    // out of what it went into: the deepest one, then what is left of the others
    for (let k = 0, move = 0; k < 4 && move < 0.3; k++) {
      let deep = null, d = 0.006;
      for (const c of out) if (c.depth > d) { d = c.depth; deep = c; }
      if (!deep) break;
      const by = Math.min(0.15, deep.depth * 0.7);
      this.x += deep.nx * by; this.y += deep.ny * by; this.z += deep.nz * by; move += by;
      for (const c of out) c.depth -= by * (c.nx * deep.nx + c.ny * deep.ny + c.nz * deep.nz);
    }
  }

  // What it hits of the things of the street (ui/walkStreet.js): the ones that give in come out of `out`, and it goes on with what is left of its speed.
  // true when one did
  strikes(out) {
    const S = this.col.street;
    let cut = false;
    for (const c of out) {
      const q = c.c;
      if (!q || q.loose || q.kind === 'vehicles' || !S.of(q)) continue;
      this.speedAt(c.px, c.py, c.pz);
      let vn = T[0] * c.nx + T[1] * c.ny + T[2] * c.nz;
      if (q.body) { q.body.speedAt(this.x + c.px - q.body.x, this.y + c.py - q.body.y, this.z + c.pz - q.body.z); vn -= T[0] * c.nx + T[1] * c.ny + T[2] * c.nz; }
      if (vn >= -1e-4) continue;
      const mass = this.massAt(c.px, c.py, c.pz, c.nx, c.ny, c.nz), hard = -(1 + BOUNCE) * vn, x = this.x + c.px, y = this.y + c.py, z = this.z + c.pz;
      const got = S.strike(q, hard * (q.body ? 1 / (1 / mass + 1 / q.body.mass) : mass), { x, y, z, nx: c.nx, ny: c.ny, nz: c.nz }, this.two);
      if (!got) continue;
      cut = true;
      let J = got.back;
      if (got.body) {
        // (what came loose takes its part of the blow)
        const o = got.body, ox = x - o.x, oy = y - o.y, oz = z - o.z, part = hard / (1 / mass + 1 / o.massAt(ox, oy, oz, c.nx, c.ny, c.nz));
        o.push(-c.nx * part, -c.ny * part, -c.nz * part); o.twist(-c.nx * part, -c.ny * part, -c.nz * part, ox, oy, oz); o.awake = 1;
        J += part;
      }
      this.push(c.nx * J, c.ny * J, c.nz * J); this.twist(c.nx * J, c.ny * J, c.nz * J, c.px, c.py, c.pz);
      if (J > (this.blow?.force || 0)) this.blow = { force: J, x, y, z, nx: c.nx, ny: c.ny, nz: c.nz, surf: c.surf, other: null };
    }
    if (cut) { let n = 0; for (const c of out) if (!c.c?.loose) out[n++] = c; out.length = this.touch = n; }
    return cut;
  }

  // ------------------------------------------------------------- the water
  // The level of the water where it is, or null. The water is looked for from above, so its level stays known while it goes down in it
  seaLevel(z) { return (this.sea = this.water?.(this.x, this.y, Math.max(z, this.sea ?? z) + 1.5) ?? null); }
  float(ts) {
    const level = this.seaLevel(this.z), { min, max } = this.box, m = this.m;
    if (level === null || level < this.z + min.z - 0.5) { this.sunk = false; return; }
    const high = max.z - min.z, hx = Math.min(max.x, 1.6);
    let all = 0, tx = 0, ty = 0;
    for (let i = 0; i < 9; i++) {
      const x = (i % 3 - 1) * hx, y = min.y + (max.y - min.y) * (i / 3 | 0) / 2, px = m[0] * x + m[1] * y, py = m[3] * x + m[4] * y, d = clamp(level - (this.z + m[6] * x + m[7] * y) - min.z * m[8], 0, high);
      if (d > 0) { all += d; tx += px * d; ty += py * d; }
    }
    if (!all) { this.sunk = false; return; }
    const part = all / (9 * high);
    this.sunk = level > this.z + max.z * 0.25;
    this.drown = this.sunk ? Math.min(1, this.drown + ts * 0.003) : Math.max(0, this.drown - ts * 0.01);       // (it fills with water)
    const F = part * this.lift * (1 - 0.75 * this.drown) * ts, k = Math.pow(1 - 0.06 * part, ts), w = Math.pow(1 - 0.05 * part, ts);
    this.push(0, 0, F); this.twist(0, 0, F * 0.6, tx / all, ty / all, 0);
    this.mx *= k; this.my *= k; this.mz *= Math.pow(1 - 0.09 * part, ts); this.tx *= w; this.ty *= w; this.tz *= w;
  }

  sail(ts) {
    const h = this.hd, b = h.boat, m = this.m, { min, max } = this.box, level = this.seaLevel(this.z);
    this.contacts = 0; this.floorC = null; this.stepLong = ts;
    // (out of the water, or on the bottom: only what it lies on holds it)
    if (level === null || level < this.z + min.z - 0.6) { this.sunk = level === null; this.grounded = false; this.wave = 0; return; }
    this.sunk = false;
    // what the water pushes up with at nine points under it, with its waves
    const y0 = min.y * 0.9, y1 = max.y * 1.1, z0 = min.z - 0.1, high = max.z - z0, each = ts * this.lift / (9 * high);
    let force = 0, deep = 0, tx = 0, ty = 0;
    for (let i = 0; i < 9; i++) {
      const x = min.x + (max.x - min.x) * (i % 3) / 2, y = y0 + (y1 - y0) * (i / 3 | 0) / 2, px = m[0] * x + m[1] * y, py = m[3] * x + m[4] * y, pz = m[6] * x + m[7] * y;
      const lv = this.water(this.x + px, this.y + py, this.z + 3) ?? level, off = clamp(lv - this.z - pz, z0, max.z);
      if (off <= z0) continue;
      const vol = this.hull[i], d = Math.max(0, off - z0 - (1 - vol)) * vol, add = d * d;
      deep += add;
      this.speedAt(px, py, pz);
      const f = Math.max(0, 1 - T[2] * h.damp) * add * each;
      force += f; tx += px * f; ty += py * f;
      this.twist(0, 0, f, px, py, pz);
    }
    const im = deep / (9 * high), on = force > ts * this.mass * 0.0008;
    this.push(0, 0, force);
    this.grounded = on; this.wave = on ? im : 0;
    if (!b) return;
    const v2 = this.mx * this.mx + this.my * this.my + this.mz * this.mz, vf = this.forward / FPS, gas = this.pedal ? (vf > 0 ? -this.pedal : this.pedal) : this.gas;
    const beach = this.beach;                                // (its hull touches the bottom: it does not rise, and going back pulls five times as hard, so it always gets off)
    if (on && !beach && m[8] > 0 && gas > 0.05) {
      // the faster, the more it rises out of the water
      const f = Math.min(v2 * b.plane * force * 0.5 * gas, ts * b.planeMax * this.mass / 125);
      this.push(m[2] * f, m[5] * f, m[8] * f);
      this.twist(m[2] * f, m[5] * f, m[8] * f, tx / force - m[1] * b.planeAt, ty / force - m[4] * b.planeAt, -m[7] * b.planeAt);
    }
    if (m[8] > -0.6) {
      const a = -clamp(1 - vf * h.gripBias * (this.hand ? 0.5 : 1), 0, 1) * this.steer, s = Math.sin(a), py = min.y * b.thrustY, pz = min.z * b.thrustZ;
      const wx = m[1] * py + m[2] * pz, wy = m[4] * py + m[5] * pz, wz = m[7] * py + m[8] * pz, under = (this.water(this.x + wx, this.y + wy, this.z + 3) ?? level) - (this.z + wz) + 0.5;
      if (under > 0) {
        const d = Math.min(1, under * under);
        if (Math.abs(gas) > 0.01) {
          // the propeller, where it is
          const F = d * gas * 40 * this.acc * this.mass * ts, lx = -s, ly = Math.cos(a), lz = -Math.abs(this.steer);
          const fx = (m[0] * lx + m[1] * ly + m[2] * lz) * F, fy = (m[3] * lx + m[4] * ly + m[5] * lz) * F, fz = (m[6] * lx + m[7] * ly + m[8] * lz) * F;
          if (beach) { const back = gas < 0 ? 5 : 1; this.push(fx * back, fy * back, Math.max(0, fz)); } else {
          this.push(fx, fy, fz);
          this.twist(fx, fy, fz, wx - m[2] * b.thrustApp, wy - m[5] * b.thrustApp, wz - m[8] * b.thrustApp);
          const side = -(fx * m[0] + fy * m[3] + fz * m[6]) * h.grip;
          this.twist(m[0] * side, m[3] * side, m[6] * side, m[2], m[5], m[8]);
          }
        } else if (!beach) {
          const F = -s * Math.min(vf * h.loss, this.turnMass * 0.01) * d * ts;
          this.push(m[0] * F, m[3] * F, m[6] * F);
          this.twist(m[0] * F, m[3] * F, m[6] * F, wx, wy, wz);
        }
      }
    }
    if (h.bias) {
      // it does not slide sideways as on ice
      const rx = m[4], ry = -m[1], F = (rx * this.mx + ry * this.my) * h.bias * ts * im * this.mass * -0.1;
      this.push((rx - ry * 0.3) * F, (ry + rx * 0.3) * F, 0);
    }
    if (on && !beach) {
      const now = this.forward / FPS, k = 1 / (im * im * h.force * this.mass / 1000 * (now * now + 0.05) + 1), rx = Math.pow(b.moveX * k, ts * 0.5), ry = Math.pow(b.moveY * k, ts * 0.5), rz = Math.pow(b.moveZ * k, ts * 0.5);
      const lx = (this.mx * m[0] + this.my * m[3] + this.mz * m[6]) * rx, ly = now * ry, lz = (this.mx * m[2] + this.my * m[5] + this.mz * m[8]) * rz;
      this.mx = m[0] * lx + m[1] * ly + m[2] * lz; this.my = m[3] * lx + m[4] * ly + m[5] * lz; this.mz = m[6] * lx + m[7] * ly + m[8] * lz;
      this.mz *= this.mz <= 0 ? (1 - rz) * 0.5 + rz : rz;
      const F = (ry - 1) * ly * this.mass;                   // (the water holds the hull below, so it noses down)
      this.twist(m[1] * F, m[4] * F, m[7] * F, -m[2], -m[5], -m[8]);
    }
    // it turns as the water lets it
    const ax = this.tx * m[0] + this.ty * m[3] + this.tz * m[6], ay = this.tx * m[1] + this.ty * m[4] + this.tz * m[7], az = this.tx * m[2] + this.ty * m[5] + this.tz * m[8];
    const bx = ax * Math.pow(b.turnX, ts) / (ax * ax * 1000 + 1), by = ay * Math.pow(b.turnY, ts), bz = az * Math.pow(b.turnZ, ts);
    this.tx = m[0] * bx + m[1] * by + m[2] * bz; this.ty = m[3] * bx + m[4] * by + m[5] * bz; this.tz = m[6] * bx + m[7] * by + m[8] * bz;
  }

  // ------------------------------------------------------------- in the air
  fly(ts, { gas = 0, steer = 0, nose = 0, rudder = 0 }) {
    const f = this.hd.fly, m = this.m;
    if (!f) return;
    const v = Math.hypot(this.mx, this.my, this.mz), vf = this.forward / FPS, on = this.landed, side = -(this.mx * m[0] + this.my * m[3] + this.mz * m[6]), tail = this.box.min.y;
    const q = 1 - Math.pow(0.8, ts), s = this.stick;
    s[0] += (steer - s[0]) * q; s[1] += (nose - s[1]) * q; s[2] += (rudder - s[2]) * q;
    [steer, nose, rudder] = s;
    this.rotor += ((gas > 0 ? 1.9 : gas < 0 ? 0.55 : 1) - this.rotor) * Math.min(1, 0.02 * ts);                 // (the propeller, as it is seen)
    if (this.hovers && this.nozzle >= HOVER_FROM) { if ((gas > 0 || !on) && !this.sunk) this.rotors(ts, { gas: gas * 0.25, steer, nose, rudder }, this.hovers); return; }
    let go = 0;
    if (on && gas <= 0) { if (gas < 0 && vf < 0.02) go = Math.min(gas - vf * 7.76, 0) * f.thrust; } else {
      go = (1 + gas) * f.thrust * 0.5;
      if (vf > 0 && f.fallOff < 1) go *= Math.max(0, 1 - (f.fallOff < 0 ? (vf + f.fallOff) ** 2 * 3 : (vf - f.fallOff) ** 2 * 0.65));
    }
    if (this.sunk) go = 0;
    const weight = this.mass * GRAVITY * ts, F = go * weight, S = side * Math.abs(side) * f.slip * this.mass * ts, right = -steer;
    const a = this.nozzle * Math.PI / 2, up = Math.sin(a) * F, ahead = Math.cos(a) * F;
    this.push(m[1] * ahead + m[2] * up + m[0] * S, m[4] * ahead + m[5] * up + m[3] * S, m[7] * ahead + m[8] * up + m[6] * S);
    // the rudder and the fin, the wings, the tail (each one a push at its own arm)
    this.speedAt(m[1] * tail, m[4] * tail, m[7] * tail);
    const vs = -(T[0] * m[0] + T[1] * m[3] + T[2] * m[6]), vu = -(T[0] * m[2] + T[1] * m[5] + T[2] * m[8]);
    this.spin(2, (vs * Math.abs(vs) * f.yawStab + vf * f.yaw * clamp(right - rudder, -1, 1)) * ts * -tail);
    this.spin(1, f.roll * vf * right * ts);
    if (!on || v > 0.3) {
      const flat = (m[4] * m[0] - m[1] * m[3]) * (m[8] <= 0 ? -1 : 1);
      this.spin(1, (1 - Math.abs(m[7])) * (1 - flat) * (m[6] > 0 ? -1 : 1) * f.rollStab * ts * 0.5);
    }
    this.spin(0, (vu * Math.abs(vu) * f.pitchStab + vf * f.pitch * nose) * ts * tail);
    // what holds it up
    const angle = -Math.asin(clamp((this.mx * m[2] + this.my * m[5] + this.mz * m[8]) / Math.max(0.01, v), -1, 1)), over = this.z - 800;
    let L = (angle * f.attack + f.form * (this.away >= 1 ? 1 : f.gearDown)) * this.mass * ts * vf * vf;
    if (L > weight && over > 0) L = Math.max(0, 1 - over * 0.02) * weight;
    this.push(m[2] * L, m[5] * L, m[8] * L);
    this.resist(ts, f, v * 2);
  }
  // jet: the numbers of a plane that hovers (its nozzles push where they point, and it has no rotor to wait for)
  rotors(ts, { gas = 0, steer = 0, nose = 0, rudder = 0 }, jet = null) {
    const f = jet || this.hd.fly, m = this.m;
    if (!f) return;
    // the blades turn faster by themselves while somebody is at the controls: five seconds until they lift it, and as long to stop when he leaves
    if (!jet) this.rotor = clamp(this.rotor + (this.sunk ? -0.01 : this.rider ? 0.00273 : -0.0025) * ts, 0, 1);
    if (!jet && (this.rotor < LIFTS || !this.rider)) { this.resist(ts, f, 1); return; }
    const k = Math.pow(f.moveRes, ts), W = this.mass * GRAVITY * ts, t = jet ? this.nozzle * Math.PI / 2 : Math.PI / 2, s = Math.sin(t), c = Math.cos(t);
    const X = m[2] * s + m[1] * c, Y = m[5] * s + m[4] * c, Z = m[8] * s + m[7] * c;
    this.mx *= k; this.my *= k; this.mz *= k;
    let along = this.mx * X + this.my * Y + this.mz * Z;
    if (along > 0) along *= 2;
    this.push(0, 0, (0.5 - this.mz) * W);
    let a = gas * f.thrust + 0.45 - along * f.fallOff;
    if (this.z > 800) a = a / (this.z - 790) * 10;
    this.push(X * a * W, Y * a * W, Z * a * W);
    // it comes back to level, tilts with the keys and turns with the tail
    const F = f.form;
    this.spin(1, (m[8] <= 0 ? (m[6] < 0 ? -F : F) : clamp(m[6], -F, F)) * f.attack * ts);
    this.spin(0, -(m[8] <= 0 ? (m[7] < 0 ? -F : F) : clamp(m[7], -F, F)) * f.attack * ts);
    this.spin(0, -nose * f.pitch * ts); this.spin(1, -steer * f.roll * ts);
    const side = -(this.mx * m[0] + this.my * m[3] + this.mz * m[6]), S = side * Math.abs(side) * f.slip * this.mass * ts;
    this.push(m[0] * S, m[3] * S, m[6] * S);
    this.spin(2, (side * Math.abs(side) * f.yawStab - rudder * f.yaw * 2) * ts);
    this.resist(ts, f, Math.hypot(this.mx, this.my, this.mz) + 1);
  }
  // The air against its turns
  resist(ts, f, power) {
    const m = this.m, slow = (a, t, s) => a * (s <= 0 ? Math.pow(t, ts * power) : 1 + (Math.pow(t / (a * a * s + 1), ts) - 1) * power);
    const a = slow(this.tx * m[0] + this.ty * m[3] + this.tz * m[6], f.turnX, f.speedX), b = slow(this.tx * m[1] + this.ty * m[4] + this.tz * m[7], f.turnY, f.speedY), c = slow(this.tx * m[2] + this.ty * m[5] + this.tz * m[8], f.turnZ, f.speedZ);
    this.tx = m[0] * a + m[1] * b + m[2] * c; this.ty = m[3] * a + m[4] * b + m[5] * c; this.tz = m[6] * a + m[7] * b + m[8] * c;
    const v = Math.hypot(this.mx, this.my, this.mz);
    if (v > 1.5) { this.mx *= 1.5 / v; this.my *= 1.5 / v; this.mz *= 1.5 / v; }
  }
  // A Vortex: its own fan pushes it, over the ground and the water
  cushion(ts, { gas = 0, steer = 0 }) {
    const f = this.hd.fly, m = this.m;
    if (!f) return;
    const F = gas * f.thrust * this.mass * GRAVITY * ts, vf = this.forward / FPS, k = Math.pow(0.995, ts);
    if (this.contacts) { this.push(m[1] * F, m[4] * F, m[7] * F); this.mx *= k; this.my *= k; }
    this.spin(2, steer * 0.0011 * (0.4 + Math.min(1, Math.abs(vf) * 2)) * ts * (vf < -0.02 ? -1 : 1));
    this.tz *= Math.pow(0.95, ts);
  }
}
