// SPDX-License-Identifier: MPL-2.0
// The parts of the vehicles that move in "Test in editor", besides the wheels and the propellers, with the keys, the angles and the speeds of the game. Num 8
// and Num 2 move the blade of the dozer, the fork of the forklift, the ramps of the packer, the body of the dumper, the hoist of the tow truck and of the
// tractor, the door of the Andromada and the nozzles of the Hydra (down it hovers, back it flies as a plane: world/driver.js). The key 2 puts the landing
// gear away in the air: less air against it, no wheels under it. The rudder, the ailerons and the elevators follow the keys, the drum of the cement truck
// turns, the reel of the combine goes with it, and the lamps of the ZR-350 come up at night. Everything goes back to its place in the end.
import * as THREE from 'three';

const FPS = 50, DEG = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// part: the frame that moves; axis; by: how much with the arm all the way (rad, m for `slide`); up, down: s from one end to the other with Num 2 and Num 8
const ARMS = {
  486: { part: 'misc_a', by: 0.5, up: 5, down: 5 }, 406: { part: 'misc_a', by: 0.5, up: 5, down: 5 }, 592: { part: 'misc_b', by: 0.375, up: 5, down: 5 }, 443: { part: 'misc_a', by: -0.25, up: 5, down: 5 },
  530: { part: 'misc_a', by: 1.5, slide: true, up: -2.5, down: -5 }, 525: { part: 'misc_a', other: 'misc_b', by: 0.4, up: -1.6, down: -1.6 }, 531: { part: 'misc_a', by: 0.4, up: -1.6, down: -1.6 },
  520: { by: 0, up: 4, down: 4, from: 1 },
};
// The landing gear of each plane, put away: [frame, axis, angle]
const LEGS = {
  476: [['gear_l', 'y', -85 * DEG], ['gear_r', 'y', 85 * DEG]], 519: [['gear_l', 'y', -85 * DEG], ['gear_r', 'y', 85 * DEG], ['misc_a', 'x', 130 * DEG]], 577: [['gear_l', 'y', -85 * DEG], ['gear_r', 'y', 85 * DEG], ['misc_a', 'x', 130 * DEG]],
  520: [['gear_l', 'x', -90 * DEG], ['gear_r', 'x', -90 * DEG], ['misc_a', 'x', -80 * DEG], ['misc_b', 'x', 130 * DEG]], 553: [['gear_l', 'x', 75 * DEG], ['gear_r', 'x', 75 * DEG]],
  592: [['gear_l', 'x', 130 * DEG], ['gear_r', 'x', 130 * DEG], ['misc_a', 'x', -130 * DEG]],
};
const HYDRA = 520, NOZZLES = ['wheel_lm_dummy', 'wheel_rm_dummy'], JET = [0.7, -0.45, 0.05];       // the frames of its nozzles, and where they blow
const CEMENT = 524, COMBINE = 532, FAN = 424, LAMPS = 477, LAMPS_UP = 40 * DEG;
const AXIS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }, Q = new THREE.Quaternion(), V = new THREE.Vector3(), M = new THREE.Matrix4(), N = new THREE.Matrix4();
const FRAMES = /^(misc_[a-e]|gear_[lr]|rudder|aileron_[lr]|elevator_[lr]|wheel_[lr]m_dummy)(_ok)?$/;

export const hasArm = (model) => !!ARMS[model];
export const hasGear = (model) => !!LEGS[model];
export const isNozzle = (model, name) => model === HYDRA && NOZZLES.includes(name);

export class CarParts {
  constructor({ cars, fx, sound }) { Object.assign(this, { cars, fx, sound }); this.list = new Map(); }
  // The parts of a vehicle: { node, model, parts: { name: { o, q, p } }, arm (0 to 1), legs (0 down, 1 away; under 0: coming down) }
  of(c) {
    let s = this.list.get(c.uid);
    if (s && s.node === c.node) return s;
    if (s) this.back(s);
    s = { node: c.node, model: c.item.model, parts: {}, arm: ARMS[c.item.model]?.from || 0, legs: 0, spin: 0, held: true, jets: null };
    c.node.traverse((o) => { const n = FRAMES.exec(String(o.userData.frameName || o.name || '').toLowerCase()); if (n) s.parts[n[1]] ||= { o, q: o.quaternion.clone(), p: o.position.clone(), shown: o.visible }; });
    this.list.set(c.uid, s);
    return s;
  }
  turn(s, name, axis, by, then = null) {
    const p = s.parts[name];
    if (!p) return;
    p.o.quaternion.copy(p.q).multiply(Q.setFromAxisAngle(typeof axis === 'string' ? AXIS[axis] : axis, by));
    if (then) p.o.quaternion.multiply(Q.setFromAxisAngle(AXIS[then[0]], then[1]));
    p.o.updateMatrix(); p.o.updateMatrixWorld(true);
  }

  // c: the vehicle he is in, input: his keys (world/driver.js, with arm (1 Num 2, -1 Num 8) and gear); dark: whether the lamps are on
  tick(dt, c, input, dark) {
    for (const r of this.cars.list()) if (r.item.model === CEMENT && !this.cars.loose.get(r.uid)?.wear?.wreck) this.drum(dt, this.of(r));
    if (this.on && this.on !== c?.uid) this.jets(this.list.get(this.on), null);
    this.on = c?.uid;
    if (!c || c.wear?.wreck) return;
    const s = this.of(c), { model } = s, d = c.drv, own = c.seat === 0 ? input : {}, A = ARMS[model];
    if (A) this.arm(dt, s, A, own.arm || 0, d);
    if (LEGS[model]) this.legs(dt, s, c, !!own.gear);
    if (c.kind === 'plane') this.wings(s, c, d);
    if (model === COMBINE) { s.spin -= clamp(d.forward / FPS, 0, 0.1) * dt * FPS; this.turn(s, 'misc_b', 'x', s.spin); }
    if (model === FAN) { s.spin += (own.gas ? 0.5 : 0.3) * dt * FPS; this.turn(s, 'misc_a', 'y', s.spin); this.turn(s, 'misc_e', 'y', s.spin * 1.5); }
    if (model === LAMPS) { s.spin = clamp(s.spin + (dark ? 0.01 : -0.01) * dt * FPS, 0, LAMPS_UP); this.turn(s, 'misc_a', 'x', s.spin); }
    if (model === HYDRA) this.jets(s, d, own.gas || 0);
  }
  drum(dt, s) { s.spin = (s.spin + (0.5 + s.arm) * 0.02 * dt * FPS) % (Math.PI * 2); this.turn(s, 'misc_a', 'x', -10 * DEG); this.turn(s, 'misc_b', 'x', -10 * DEG, ['y', s.spin]); }
  arm(dt, s, A, way, d) {
    if (way) s.arm = clamp(s.arm + way * dt / Math.abs(way > 0 ? A.up : A.down) * Math.sign(A.up), 0, 1);
    if (s.model === HYDRA) { d.nozzle = s.arm; for (const n of NOZZLES) this.turn(s, n, 'x', s.arm * Math.PI / 2); return; }
    if (A.slide) { const p = s.parts[A.part]; if (p) { p.o.position.z = p.p.z + s.arm * A.by; p.o.updateMatrix(); p.o.updateMatrixWorld(true); } return; }
    this.turn(s, A.part, 'x', s.arm * A.by);
    if (A.other) this.turn(s, A.other, 'x', -s.arm * A.by);
  }
  // The landing gear: a second to go away and another one to come back, only with no wheel on the ground
  legs(dt, s, c, key) {
    const d = c.drv, press = key && !s.held, step = 0.02 * dt * FPS;
    s.held = key;
    if (press && !d.wheels.some(w => w.on)) { if (s.legs === 0) s.legs = 1e-3; else if (s.legs === 1) s.legs = -1; else s.legs = -s.legs; }
    if (s.legs > 0 && s.legs < 1) s.legs = Math.min(1, s.legs + step); else if (s.legs < 0) s.legs = Math.min(0, s.legs + step) || 0;
    const away = Math.abs(s.legs);
    d.away = away;
    if (away !== s.was) for (const [name, axis, by] of LEGS[s.model]) this.turn(s, name, axis, by * away);
    if ((away > 0) !== !!s.none) { s.none = away > 0; for (const w of c.wheels) if (w.w) w.o.visible = !s.none; }
    s.was = away;
  }
  // The surfaces that turn a plane. Each one goes around the line from its own place to the mark of its hinge in the model
  wings(s, c, d) {
    const flap = LEGS[s.model] && d.hd.fly?.gearDown > 1 ? 0.3 * (1 - (d.away || 0)) : 0, [steer, nose, rudder] = d.stick, at = c.node.children[0]?.userData.dummies;
    const hinge = (name, mark, plain) => {
      const p = s.parts[name];
      if (!p) return plain;
      if (p.hinge) return p.hinge;
      const m = at?.[mark];
      p.hinge = plain;
      if (m) { V.setFromMatrixPosition(m).sub(p.p); if (V.length() > 0.02) p.hinge = V.clone().normalize(); }
      if (p.hinge.dot(plain) < 0) p.hinge = p.hinge.clone().negate();
      return p.hinge;
    };
    const side = (v) => { const o = v.clone(); o.y = -o.y; o.z = -o.z; return o; };
    if (s.parts.rudder) this.turn(s, 'rudder', hinge('rudder', 'rudder_pos', AXIS.z), -rudder * 40 * DEG);
    const a = hinge('aileron_r', 'aileron_pos', AXIS.x), e = hinge('elevator_r', 'elevator_pos', AXIS.x);
    this.turn(s, 'aileron_r', a, steer * 30 * DEG + flap); this.turn(s, 'aileron_l', side(a), -steer * 30 * DEG + flap);
    this.turn(s, 'elevator_r', e, nose * 25 * DEG); this.turn(s, 'elevator_l', side(e), nose * 25 * DEG);
  }
  // The hot air out of the four mouths of the Hydra
  jets(s, d, gas = 0) {
    if (!s) return;
    if (!d) { for (const j of s.jets || []) this.fx.stop(j); s.jets = null; return; }
    s.jets ||= [0, 1, 2, 3].map(() => this.fx.play('jetthrust', [0, 0, 0], { turn: new THREE.Matrix4() })).filter(Boolean);
    s.jets.forEach((j, i) => {
      const p = s.parts[NOZZLES[i >> 1]];
      if (!p) return;
      p.o.updateWorldMatrix(true, false);
      j.turn.copy(p.o.matrixWorld).multiply(N.makeTranslation(i % 2 ? JET[0] : -JET[0], JET[1], JET[2]));
      j.fx.held = (gas + 1) / 2;
    });
  }
  back(s) {
    this.jets(s, null);
    for (const p of Object.values(s.parts)) { p.o.quaternion.copy(p.q); p.o.position.copy(p.p); p.o.visible = p.shown; p.o.updateMatrix(); }
    if (s.none) for (const c of [this.cars.on, ...this.cars.loose.values()]) if (c?.node === s.node) for (const w of c.wheels) w.o.visible = true;
  }
  // A vehicle that is gone, or that goes back to its place
  forget(uid) { const s = this.list.get(uid); if (s) { this.back(s); this.list.delete(uid); } }
  dispose() { for (const s of this.list.values()) this.back(s); this.list.clear(); }
}
