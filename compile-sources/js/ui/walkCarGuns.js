// SPDX-License-Identifier: MPL-2.0
// The weapons of the armed vehicles in "Test in editor" (ui/walkFight.js), with the buttons, the rates and the places of the game. The first button (left
// button, Alt or right Ctrl) fires the cannon of the tank, the water of the fire engine, the guns of the police boat, the rockets of the Hunter and the
// flares of the Hydra; the second one (left Ctrl) fires the machine guns of what flies and the rockets of the Hydra. The turrets follow the camera at the
// speed of the game. With the handbrake held the Hydra looks for a vehicle ahead, and after a while its rocket follows it (the launcher that a person
// carries does the same while it is aimed). The water is a jet of pieces that fall, stop at the first wall, throw people over and put fires out.
import * as THREE from 'three';
import { app } from './common.js';
import { weaponOf } from '../world/combat.js';

const DEG = Math.PI / 180;
// turn, lift: how fast the turret turns and rises (rad/s); over: how much higher than the camera it points; low, high: its limits (rad); reach: m ahead of its axis
// the water leaves; speed: of the water (m/s)
const TURRETS = {
  432: { turn: 0.75, lift: 0.25, over: 15 * DEG, low: -7 * DEG, high: 35 * DEG }, 407: { turn: 2.5, lift: 1, over: 15 * DEG, low: -20 * DEG, high: 20 * DEG, reach: 1.2, speed: 25 },
  601: { turn: 2.5, lift: 1, over: 22 * DEG, low: -10 * DEG, high: 35 * DEG, reach: 2, speed: 20 },
};
// first, second: what each button does. every: s between two shots; at: from where, in the model (m); gun: the weapon whose bullets it fires
const ARMED = {
  432: { first: 'shell', any: true, every: 0.8, far: 60, kick: 0.1 }, 407: { first: 'water', any: true }, 601: { first: 'water', any: true },
  430: { first: 'boat', any: true, every: 0.15, far: 60, at: [2, 2.5, 1], rounds: 20, loads: 1.4, damage: 15 },
  425: { first: 'rockets', second: 'guns', every: 0.06, gun: 38, at: [[0, 4.41, -1.27]], rockets: [2.17, 1, -0.8], wait: 0.5 },
  520: { first: 'flare', second: 'rockets', lock: true, rockets: [3.7, 0.98, -1.02], single: [3.92, 0.98, -1.02], wait: 0.5, slow: 1 },
  476: { second: 'guns', every: 0.08, gun: 31, pair: true, at: [0, 1, 2, 3, 4, 5].map(i => [2.19 + 0.2 * (i - 1), 1.5, -0.58]) },
  447: { second: 'guns', every: 0.04, gun: 31, at: [[-0.5, 2.4, -0.785]] },
};
const LOCKS = 1.5, NEAR_LINE = 1.2, SIGHTS = 250;   // s until a rocket follows, how far from the line ahead a vehicle can be, and how far away (m)
const PIECES = 32, RATE = 30, FALLS = 10;           // the water: how many pieces it has, how many leave in a second, and how it falls (m/s²)
const WETS = { near: 2.2, again: 1.1, fire: 2 };    // m: who it throws over (and s until it can again), and the fires it puts out
const FLIES = new Set(['plane', 'heli']);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), rnd = (a, b) => a + Math.random() * (b - a);
const V = new THREE.Vector3(), W = new THREE.Vector3(), UP = new THREE.Vector3(0, 0, 1), SIDE = new THREE.Vector3(1, 0, 0), QZ = new THREE.Quaternion(), QX = new THREE.Quaternion();

export const armed = (model) => ARMED[model] || null;

// The two pictures of the game over the vehicle a rocket looks for: green while it looks, red when it would follow it
class Marks {
  constructor() {
    this.group = new THREE.Group(); this.far = 1; this.pics = [0, 1].map(i => this.picture(i)); this.group.visible = false;
    app.vp.scene.add(this.group);
    app.models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((list) => {
      if (!this.gone) ['lockon', 'lockonfire'].forEach((name, i) => { const t = list.find(x => x.name.toLowerCase() === name), m = this.pics[i].material; if (t) { m.map = app.models.makeTexture(t).texture; m.opacity = 1; m.needsUpdate = true; } });
    }).catch(() => { });
  }
  picture(i) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, opacity: 0 }));
    Object.assign(s, { renderOrder: 893 + i, raycast() { } });
    s.userData.noPick = s.userData.inGame = true;
    this.group.add(s);
    return s;
  }
  show(dt, p, ready) {
    this.group.visible = !!p;
    if (!p) { this.far = 1; return; }
    const high = 2 * Math.tan(app.vp.camera.fov * DEG / 2) * 72 / 448, ring = this.pics[1];
    this.far = Math.max(0, this.far - dt * 0.8); this.angle = ((this.angle || 0) + dt * Math.PI * 2) % (Math.PI * 2);
    for (const s of this.pics) { const k = s === ring ? high * 0.8 / 1.8 : high; s.position.copy(p); s.scale.set(k * 1.4, k, 1); s.material.color.set(ready ? 0xff0000 : 0xffffff); }
    // (the small one spins around the vehicle, closer and closer)
    ring.material.rotation = -this.angle; ring.center.set(0.5, 0.5 + this.far * 2);
  }
  dispose() { this.gone = true; this.group.removeFromParent(); for (const s of this.pics) { s.material.map?.dispose(); s.material.dispose(); } }
}

// The jet of a fire engine: three crossed ribbons through its pieces
class Jet {
  constructor(shots) {
    this.shots = shots; this.list = []; this.next = 0;
    const n = (PIECES - 1) * 12, geo = this.geo = new THREE.BufferGeometry(), index = [];
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < n; i += 4) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    Object.assign(this.mesh, { frustumCulled: false, renderOrder: 40, visible: false, raycast() { } });
    this.mesh.userData.noPick = this.mesh.userData.inGame = true;
    app.vp.scene.add(this.mesh);
  }
  // from: where it leaves now (null: nothing does), { x, y, z, vx, vy, vz }
  tick(dt, from, who) {
    const { list, shots } = this;
    if (!from && !list.length) { this.mesh.visible = false; return; }
    for (const p of list) {
      p.t += dt;
      if (p.hit) continue;
      p.vz -= FALLS * dt;
      const v = Math.hypot(p.vx, p.vy, p.vz) || 1, far = v * dt, h = shots.trace(p.x, p.y, p.z, p.vx / v, p.vy / v, p.vz / v, far, who, { people: false }), wet = shots.water?.(p.x, p.y, p.z + 2);
      if (h) { p.x = h.x; p.y = h.y; p.z = h.z; p.hit = h; if (h.c?.kind === 'vehicles') shots.douse(h.c.uid); } else { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (wet !== null && wet !== undefined && p.z < wet) { p.z = wet; p.hit = { x: p.x, y: p.y, z: wet, nx: 0, ny: 0, nz: 1 }; } }
      this.wets(p, who);
    }
    this.next -= dt;
    if (from && this.next <= 0) { this.next = Math.max(-1 / RATE, this.next) + 1 / RATE; list.unshift({ ...from, vz: from.vz + rnd(0, 0.75), t: 0, hit: null }); }
    while (list.length && (list.length > PIECES || list[list.length - 1].t > PIECES / RATE)) list.pop();
    this.draw(from);
  }
  // Who it reaches is thrown over, and the fires near it go out
  wets(p, who) {
    const { shots } = this;
    for (const q of shots.people()) {
      if (q === who || q.dead || q.away || q.car || (q.wetAt || 0) > shots.t || Math.hypot(q.x - p.x, q.y - p.y, q.z + 0.9 - p.z) > WETS.near) continue;
      q.wetAt = shots.t + WETS.again;
      const s = Math.hypot(p.vx, p.vy) || 1;
      q.out?.();
      q.take(0, { by: who, kind: 'blast', dx: p.vx / s, dy: p.vy / s, strong: true, vx: p.vx * 0.3, vy: p.vy * 0.3, vz: 2.5 });
      shots.fx.emit('prt_smokeii_3_expand', q.x, q.y, q.z + 1, p.vx * 0.1, p.vy * 0.1, 0.5, { a: 0.6, size: 0.75, life: 0.2 });
    }
    for (const f of shots.fires) if (shots.t < f.until && Math.hypot(f.x - p.x, f.y - p.y) < WETS.fire && Math.abs(f.z - p.z) < WETS.fire) shots.quench(f);
  }
  draw(from) {
    const P = this.geo.attributes.position, C = this.geo.attributes.color, eye = app.vp.camera.position, list = from ? [from, ...this.list] : this.list;
    let n = 0;
    const put = (p, x, y, z, a) => { P.setXYZ(n, p.x + x, p.y + y, p.z + z); C.setXYZW(n, 0.58, 0.58, 1, a); n++; };
    for (let i = 0; i + 1 < list.length && i < PIECES - 1; i++) {
      const a = list[i], b = list[i + 1];
      // (what was thrown before he stopped for a moment is another jet)
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 5) {
        const size = (i * i / PIECES + 3) / 20, k = 0.25 * (1 - i / PIECES), l = 0.25 * (1 - (i + 1) / PIECES);
        V.set(a.x - b.x, a.y - b.y, a.z - b.z).cross(W.set(a.x - eye.x, a.y - eye.y, a.z - eye.z)).normalize();
        for (const [x, y, z] of [[V.x, V.y, V.z], [0.71, 0.71, 0], [0.4, 0, 0.92]]) { const X = x * size, Y = y * size, Z = z * size; put(b, -X, -Y, -Z, l); put(b, X, Y, Z, l); put(a, -X, -Y, -Z, k); put(a, X, Y, Z, k); }
      }
      if (b.hit) {
        const h = b.hit;
        if (from) for (let j = 0; j < 2; j++) this.shots.fx.emit('prt_watersplash', h.x, h.y, h.z, (h.nx || 0) * 3 * rnd(0.2, 1.8), (h.ny || 0) * 3 * rnd(0.2, 1.8), (h.nz || 0) * 3 * rnd(0.2, 1.8), { a: 0.15, size: 0.75, life: 0.2 });
        break;
      }
    }
    this.geo.setDrawRange(0, n / 4 * 6); P.needsUpdate = C.needsUpdate = true; this.mesh.visible = n > 0;
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose(); }
}

export class CarGuns {
  // fight: the player (ui/walkFight.js)
  constructor(fight) { this.fight = fight; this.w = fight.w; this.shots = fight.shots; this.wait = {}; this.was = [false, false]; this.turned = new Map(); this.target = null; this.since = 0; this.side = 1; this.cycle = 0; this.rounds = 0; }
  // One frame at the wheel of an armed vehicle. first, second: the two buttons; lock: whether he looks for a target
  tick(dt, c, first, second, lock) {
    const a = ARMED[c.item.model], pressed = [first && !this.was[0], second && !this.was[1]], any = first || second, on = !c.wear?.wreck;
    this.was = [first, second];
    for (const k in this.wait) this.wait[k] -= dt;
    this.seek(dt, a.lock && lock && on ? c : null);
    if (TURRETS[c.item.model]) this.turret(dt, c);
    if (a.first === 'water') { this.water(dt, c, any && on); return; }
    this.jet?.tick(dt, null, this.fight);
    if (!on) return;
    if (a.first === 'shell') { if (pressed[0] || pressed[1]) this.shell(c, a); return; }
    if (a.first === 'boat') { this.boat(c, a, any); return; }
    if (a.second === 'guns' && second) this.guns(c, a);
    if (a.first === 'rockets' && pressed[0] && !second) this.rockets(c, a, a.rockets);
    if (a.first === 'flare' && pressed[0]) this.flare(c);
    if (a.second === 'rockets' && pressed[1]) { if (this.locked) this.follow(c, a); else this.rockets(c, a, a.rockets); }
  }
  // Every frame he is not at the wheel of one: what already left goes on. aim: { from, dir } of the launcher he aims with
  idle(dt, aim = null) { this.was = [true, true]; this.jet?.tick(dt, null, this.fight); this.seek(dt, null, aim); }
  ready(k, every) { if ((this.wait[k] || 0) > 0) return false; this.wait[k] = every; return true; }
  at(c, p, out = new THREE.Vector3()) { return out.fromArray(p).applyMatrix4(c.node.matrixWorld); }

  // ------------------------------------------------------------- the turrets
  turret(dt, c) {
    const T = TURRETS[c.item.model], m = c.drv.m, { yaw, pitch } = this.w.cam, k = Math.cos(pitch), x = Math.cos(yaw) * k, y = Math.sin(yaw) * k, z = Math.sin(pitch);
    let s = this.turned.get(c.uid);
    if (!s || s.node !== c.node) {
      s = { node: c.node, turn: 0, up: 0.05, parts: {} };
      c.node.traverse(o => { const n = /^misc_([abc])/i.exec(o.userData.frameName || o.name || ''); if (n) s.parts[n[1].toLowerCase()] ||= { o, q: o.quaternion.clone() }; });
      this.turned.set(c.uid, s);
    }
    const lx = x * m[0] + y * m[3] + z * m[6], ly = x * m[1] + y * m[4] + z * m[7], lz = x * m[2] + y * m[5] + z * m[8];
    s.turn = wrap(s.turn + clamp(wrap(Math.atan2(-lx, ly) - s.turn), -T.turn * dt, T.turn * dt));
    s.up = clamp(s.up + clamp(Math.atan2(lz, Math.hypot(lx, ly)) + T.over - s.up, -T.lift * dt, T.lift * dt), T.low, T.high);
    // (behind, the barrel of the tank stays over its engine)
    if (c.item.model === 432 && Math.abs(s.turn) > Math.PI / 2) { const b = Math.cos(s.turn) * 1.3; s.up = Math.max(s.up, b >= -1 ? T.low - b * (T.low * -1 - 3 * DEG) : -3 * DEG); }
    const { a, b } = s.parts;
    QZ.setFromAxisAngle(UP, s.turn); QX.setFromAxisAngle(SIDE, s.up);
    if (a) { a.o.quaternion.copy(a.q).multiply(QZ); if (!b) a.o.quaternion.multiply(QX); }
    if (b) b.o.quaternion.copy(b.q).multiply(QX);
    return s;
  }
  // Which way it points in the world, and the place of one of its parts
  points(c, name) {
    const s = this.turned.get(c.uid), m = c.drv.m, k = Math.cos(s.up), x = -Math.sin(s.turn) * k, y = Math.cos(s.turn) * k, z = Math.sin(s.up), p = s.parts[name] || s.parts.a, from = new THREE.Vector3();
    if (p) { p.o.updateWorldMatrix(true, false); from.setFromMatrixPosition(p.o.matrixWorld); } else this.at(c, [0, 1.5, 1.8], from);
    return { from, dir: [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z] };
  }
  // The height of whoever is right ahead, on foot or in a vehicle: these guns aim up and down by themselves
  aims(from, dir, far, c) {
    const flat = Math.hypot(dir[0], dir[1]) || 1, ux = dir[0] / flat, uy = dir[1] / flat, rise = dir[2] / flat;
    let best = null, least = Infinity;
    const look = (p, wide) => {
      const x = p.x - from.x, y = p.y - from.y, d = Math.hypot(x, y), ahead = x * ux + y * uy, off = ahead > 0 ? Math.abs(x * uy - y * ux) : d, dz = Math.abs(p.z - from.z - rise * d);
      if (d > far || d < 1 || dz * 3 >= d || off > wide || Math.hypot(d, dz) >= least) return;
      least = Math.hypot(d, dz); best = { d, z: p.z };
    };
    for (const r of this.w.cars.list()) if (r.uid !== c.uid) look(r.node.position, 9);
    for (const p of this.shots.people()) if (!p.player && !p.dead && !p.away && !p.car) look({ x: p.x, y: p.y, z: p.z + 1 }, 3);
    if (!best) return dir;
    const z = (best.z - from.z) / best.d, l = Math.hypot(1, z);
    return [ux / l, uy / l, z / l];
  }

  // ------------------------------------------------------------- what they fire
  shell(c, a) {
    if (!this.ready('shell', a.every)) return;
    const { shots, w } = this, d = c.drv, { from, dir } = this.points(c, 'c'), to = this.aims(from, dir, a.far, c), h = shots.trace(from.x, from.y, from.z, ...to, a.far, this.fight), t = h ? h.t * 0.96 : a.far;
    shots.launchSound(this.fight);
    shots.fx.play('tank_fire', [0, 0, 0], { turn: shots.along(from.x, from.y, from.z, ...to) });
    // (it goes off there at once, in the air too, and the tank feels it)
    const F = -a.kick * d.mass;
    d.push(dir[0] * F, dir[1] * F, dir[2] * F); d.twist(dir[0] * F, dir[1] * F, dir[2] * F, from.x - d.x, from.y - d.y, from.z - d.z);
    w.cam.jolt(10);
    shots.boom(from.x + to[0] * t, from.y + to[1] * t, from.z + to[2] * t, this.fight, 'tank');
  }
  boat(c, a, on) {
    if (!on) { if ((this.wait.boat || 0) < -a.loads) this.rounds = 0; return; }
    if (!this.ready('boat', a.every)) return;
    const { shots, fight } = this, m = c.drv.m, l = Math.max(0.1, Math.hypot(m[1], m[4])), gun = { ...weaponOf(31), damage: a.damage, range: a.far };
    for (const s of [1, -1]) {
      const from = this.at(c, [a.at[0] * s, a.at[1], a.at[2]]), x = m[1] / l * a.far + rnd(-1.92, 1.92), y = m[4] / l * a.far + rnd(-1.92, 1.92), z = rnd(-2.56, 2.56), n = Math.hypot(x, y, z), dir = this.aims(from, [x / n, y / n, z / n], a.far, c);
      shots.flash(from, ...dir); shots.bullet(fight, gun, from, ...dir, true, new Set());
    }
    shots.sound(fight, weaponOf(31));
    if (++this.rounds >= a.rounds) { this.rounds = 0; this.wait.boat = a.loads; }
  }
  guns(c, a) {
    if (!this.ready('guns', a.every)) return;
    const { shots, fight } = this, m = c.drv.m, gun = weaponOf(a.gun, a.gun === 31 ? 0 : 999), dir = [m[1], m[4], m[7]];
    if (a.pair) this.cycle = (this.cycle + 1) % (a.at.length / 2);
    for (const p of a.pair ? [a.at[this.cycle * 2], a.at[this.cycle * 2 + 1]] : a.at) { const from = this.at(c, p); shots.flash(from, ...dir); shots.bullet(fight, gun, from, ...dir, true, new Set()); }
    shots.sound(fight, weaponOf(31));
  }
  rocket(c, p, to = null) {
    const d = c.drv, m = d.m, dir = [m[1], m[4], m[7]], f = this.shots.launch(this.fight, this.at(c, [p[0], p[1] + 1, p[2]]), dir, !!to, to), v = Math.max(0, d.vx * dir[0] + d.vy * dir[1] + d.vz * dir[2]);
    if (f) { f.vx += dir[0] * v; f.vy += dir[1] * v; f.vz += dir[2] * v; }
  }
  rockets(c, a, p) { if (!this.ready('rockets', a.wait)) return; this.rocket(c, p); this.rocket(c, [-p[0], p[1], p[2]]); this.shots.launchSound(this.fight); }
  follow(c, a) { if (!this.ready('follow', a.slow)) return; const p = a.single; this.side = -this.side; this.rocket(c, [p[0] * this.side, p[1], p[2]], this.target); this.shots.launchSound(this.fight); }
  flare(c) {
    if (!this.ready('flare', 2)) return;
    const d = c.drv, p = this.at(c, [0, -2.5, -1]), f = this.shots.sends({ kind: 'flare', who: this.fight, x: p.x, y: p.y, z: p.z, t: 0, vx: d.vx * 0.5, vy: d.vy * 0.5, vz: d.vz * 0.5 - 2, turn: 0 });
    if (f) { f.fxAt = [f.x, f.y, f.z]; f.fx = this.shots.fx.play('smoke_flare', f.fxAt); }
  }
  water(dt, c, on) {
    const T = TURRETS[c.item.model], d = c.drv;
    let from = null;
    if (on) { const { from: p, dir } = this.points(c, 'a'); from = { x: p.x + dir[0] * T.reach + d.vx * dt, y: p.y + dir[1] * T.reach + d.vy * dt, z: p.z + dir[2] * T.reach, vx: dir[0] * T.speed + d.vx, vy: dir[1] * T.speed + d.vy, vz: dir[2] * T.speed + d.vz * 0.3 }; this.shots.gunLoop(this.fight, 9, -8); }
    (this.jet ||= new Jet(this.shots)).tick(dt, from, this.fight);
  }

  // ------------------------------------------------------------- a rocket that follows
  get locked() { return !!this.target && this.w.t - this.since > LOCKS; }
  // c: the vehicle that looks for one, aim: the launcher of a person who does
  seek(dt, c, aim = null) {
    if (!c && !aim) { this.target = null; this.marks?.show(0, null); return; }
    const m = c?.drv.m, dir = c ? [m[1], m[4], m[7]] : aim.dir, from = c ? c.drv : aim.from, x = from.x + dir[0] * 5, y = from.y + dir[1] * 5, z = from.z + dir[2] * 5;
    let best = null, least = Infinity;
    for (const r of this.w.cars.list()) {
      if (r.uid === c?.uid || r.uid === this.w.cars.on?.uid || this.shots.car(r.uid)?.wear?.wreck) continue;
      const p = r.node.position, dx = p.x - x, dy = p.y - y, dz = p.z - z, l = Math.hypot(dx, dy, dz), ahead = dx * dir[0] + dy * dir[1] + dz * dir[2], off = ahead > 0 ? Math.sqrt(Math.max(0, l * l - ahead * ahead)) : l;
      if (l > SIGHTS || off * NEAR_LINE >= l) continue;
      const k = (Math.sqrt(l) / 10 + off / l) * (c && FLIES.has(app.gd.models.get(r.item?.model)?.vehicleType) ? 0.25 : 1) * (this.target?.uid === r.uid ? 0.25 : 1);
      if (k < least) { least = k; best = r; }
    }
    if (best?.uid !== this.target?.uid) this.since = this.w.t;
    this.target = best;
    (this.marks ||= new Marks()).show(dt, best ? best.node.position : null, this.locked);
  }
  // The turrets as they were
  dispose() { for (const s of this.turned.values()) for (const p of Object.values(s.parts)) p.o.quaternion.copy(p.q); this.turned.clear(); this.jet?.dispose(); this.marks?.dispose(); }
}
