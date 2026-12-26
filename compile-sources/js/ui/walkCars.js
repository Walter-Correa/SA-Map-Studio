// SPDX-License-Identifier: MPL-2.0
// The vehicles in "Test in editor" (ui/walkTest.js): the ones of the project, and the ones an action or a race gives, can be entered and driven
// (world/driver.js), so what the project does with a vehicle can be tried. Each vehicle stays where it is left until the test ends; then the ones of the
// project go back to their place and the others are gone.
import * as THREE from 'three';
import { app } from './common.js';
import { Driver, SIDE_STAND } from '../world/driver.js';
import { handlingFor, readHandling, readGrip } from '../world/vehicleData.js';
import { wheelPlaces } from '../world/vehicleWheels.js';
import { modelCol, colParts } from '../world/collision.js';
import { vehicleName, boatFloat } from '../world/vehicleNames.js';
import { seatOf } from '../editor/npcOverlay.js';
import { ridePose } from './walkRider.js';
import { isNozzle } from './walkCarParts.js';
import { pedPlay } from '../world/pedAnim.js';
import { LIMITS } from '../world/walker.js';
import { SWIM } from '../world/swim.js';

const D2R = Math.PI / 180;
const REACH = 2.6;                      // m between the person and the side of a vehicle he can get into
const KIND = { car: 'car', mtruck: 'car', quad: 'car', bike: 'bike', bmx: 'bike', boat: 'boat', plane: 'plane', heli: 'heli' };       // vehicles.ide
const NITRO = { 1008: 5, 1009: 2, 1010: 10 };                       // the parts with nitro: how many charges
const BURNS = 20, FILLS = [2, 8];                                   // s: a charge burns, and until the next one is ready (off the throttle, on it)
const HYDRA = 520;
const SEAPLANES = new Set([417, 447, 460]);       // Leviathan, Seasparrow, Skimmer: they stay on the water
// How the hull of a boat goes into the water (world/driver.js)
const HULL = new Map([[446, 'fast'], [452, 'fast'], [493, 'fast'], [595, 'fast'], [473, 'raft'], [472, 'raft'], [484, 'sail']]);
const REST = 1.2;                        // s without moving until a vehicle nobody drives stops being calculated
const ROLLS = 3;                         // m/s: slower than this, the one he left puts the handbrake on
const LOOSE = 10;                        // vehicles nobody drives that move at the same time, at most
// Nobody gets into them: the ones driven by remote control and the trailers (the trains by their kind in vehicles.ide)
const CLOSED = new Set([441, 464, 465, 501, 564, 594, 435, 450, 584, 591, 606, 607, 608, 610, 611]);
export const canDrive = (model) => { const d = app.gd?.models.get(model); return !!d && d.type === 'cars' && !CLOSED.has(model) && !!KIND[d.vehicleType || 'car']; };

// The box of a vehicle in its own place
const M = new THREE.Matrix4(), INV = new THREE.Matrix4(), B = new THREE.Box3();
function boxOf(node) {
  const out = new THREE.Box3();
  node.updateMatrixWorld(true);
  INV.copy(node.matrixWorld).invert();
  node.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    out.union(B.copy(o.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(INV, o.matrixWorld)));
  });
  return out.isEmpty() ? new THREE.Box3(new THREE.Vector3(-1, -2.4, -0.7), new THREE.Vector3(1, 2.4, 0.7)) : out;
}

export class WalkCars {
  // hooks: { col, water(x, y, z), lost(vehicle) (its record is let go: what broke is put back), removed(uid) (one of the test is gone) }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.made = new Map();               // uid -> the vehicles of the test: { uid, node, item }
    this.used = new Set();               // uids of the vehicles of the project taken from their place
    this.nitro = new Map();              // uid -> the nitro of a vehicle: { left (charges), burn (s it still burns), full (0 to 1: ready again), held }
    this.on = null;                      // the one he is in: { uid, node, item, drv, seat, name, kind, wheels, ped, spin }
    this.boxes = new Map();
    this.shapes = new Map(); this.bounds = new Map();             // model -> the spheres of its collision [[x, y, z, radius]]
    this.loose = new Map();              // uid -> the vehicles nobody drives that can be pushed: the same record as `on`, `rest`: for how long it is still
    this.count = 0;
    this.lookAt = 0; this.time = 0;
    this.parked = new Set(); this.parkAt = 0;                     // uids of the bikes that lean on their stand
    readHandling(); readGrip().then((g) => { this.grip = g; });
  }

  item(uid) { return this.made.get(uid)?.item || app.project.find(uid); }
  node(uid) { return this.made.get(uid)?.node || app.editor.nodes.get(uid); }
  list() {
    const out = [...this.made.values()];
    for (const v of app.project.vehicles || []) { const node = app.editor.nodes.get(v.uid); if (node?.visible) out.push({ uid: v.uid, node, item: v }); }
    return out;
  }
  box(rec) { let b = this.boxes.get(rec.item.model); if (!b && rec.node.children[0]?.userData.dummies) this.boxes.set(rec.item.model, b = boxOf(rec.node)); return b || null; }

  // The vehicle a person at that place can get into (the nearest one, or only this one), or null
  near(x, y, z, only = null) {
    let best = null, bd = REACH;
    const v = new THREE.Vector3();
    for (const rec of this.list()) {
      if (only && rec.uid !== only) continue;
      if (Math.hypot(rec.node.position.x - x, rec.node.position.y - y) > 30 || !canDrive(rec.item.model)) continue;
      const box = this.box(rec);
      if (!box) continue;
      v.set(x, y, z + 1).applyMatrix4(INV.copy(rec.node.matrixWorld).invert());
      const wide = Math.min(box.max.x, 1.6), dx = Math.max(0, Math.abs(v.x) - wide), dy = Math.max(0, box.min.y - v.y, v.y - box.max.y), dz = Math.max(0, box.min.z - 1.2 - v.z, v.z - box.max.z - 1.5), d = Math.hypot(dx, dy, dz);
      if (d < bd) { bd = d; best = rec; }
    }
    return best;
  }

  // A vehicle of the test there (an action that gives one, a race); z: the ground. null when its model cannot be read
  async give(model, x, y, z, heading, { color1 = 1, color2 = 1, nitro = false } = {}) {
    const models = app.editor.models;
    models.held.add(model);
    const ok = await models.getModel(model).catch(() => null), m = ok && models.instantiate(model);
    if (!m || this.gone) { this.release(model); return null; }
    const uid = `walk-car-${++this.count}`, node = new THREE.Group(), item = { uid, model, color1, color2, components: [] };
    node.add(m);
    node.userData = { uid, kind: 'vehicles', model, inGame: true };
    node.traverse(o => { o.userData.noPick = true; });
    app.editor.applyVehicleVisuals(m, item);
    node.rotation.set(0, 0, heading, 'ZXY');
    const box = boxOf(node), kind = KIND[app.gd.models.get(model)?.vehicleType || 'car'];
    node.position.set(x, y, kind === 'boat' ? z + boatFloat(box.min.z) : z - box.min.z);
    app.vp.scene.add(node);
    node.updateMatrixWorld(true);
    const rec = { uid, node, item, spot: { x, y, z: node.position.z, heading } };
    this.boxes.set(model, box);
    this.made.set(uid, rec);
    this.col.extra.set(uid, node);
    if (nitro) this.addNitro(uid);
    return rec;
  }
  remove(uid) {
    if (this.on?.uid === uid) this.leave();
    const rec = this.made.get(uid);
    if (!rec) return;
    if (this.loose.has(uid)) this.lost?.(this.loose.get(uid));
    rec.node.removeFromParent();
    this.made.delete(uid); this.col.forget(uid); this.loose.delete(uid);
    this.release(rec.item.model);
    this.removed?.(uid);
  }
  // The model of a vehicle that went away may leave the memory, unless another one of the test has it
  release(model) { if (![...this.made.values()].some(r => r.item.model === model)) app.editor.models.held.delete(model); }

  // How a vehicle goes: its handling, its wheels and its own collision, from the files of the game
  async driver(rec) {
    const model = rec.item.model, def = app.gd.models.get(model), vortex = model === 539, kind = vortex ? 'car' : KIND[def?.vehicleType || 'car'], box = this.box(rec);
    if (!kind || !box) return null;
    const handling = (id) => handlingFor(app.gd.models.get(id)?.handling, app.project.handling).catch(() => null);
    const [h, grip, balls, hunter] = await Promise.all([handling(model), readGrip(), this.balls(def), model === HYDRA ? handling(425) : null]);
    if (this.gone || !rec.node.parent) return null;
    const m = rec.node.children[0], drv = new Driver(this.col, {
      kind, box, wheels: wheelPlaces(m, box, def, kind === 'bike'), handling: h, balls, grip, ...(def.vehicleType === 'mtruck' ? { airTurn: 0.0025 } : {}), hull: HULL.get(model), hover: vortex || SEAPLANES.has(model), water: this.water, hovers: hunter?.fly || null,
    });
    const p = this.parked.has(rec.uid) ? this.placeOf(rec) : { x: rec.node.position.x, y: rec.node.position.y, z: rec.node.position.z, heading: rec.node.rotation.z };
    drv.place(p.x, p.y, p.z, p.heading);
    if (this.parked.has(rec.uid)) drv.lean = SIDE_STAND[1];
    return { ...rec, drv, kind, box, bounds: this.bounds.get(def.id) || box, def, name: vehicleName(model), wheels: this.wheelMeshes(m, kind, drv, def), attached: [], rest: 0 };
  }
  // Where a vehicle was put: the one of the test where it was given, the one of the project in its place
  placeOf(rec) { return this.made.get(rec.uid)?.spot || { x: rec.item.x, y: rec.item.y, z: rec.item.z, heading: (rec.item.rz || 0) * D2R }; }
  // The bikes nobody rides lean on their stand, as in the game
  park() {
    if (this.time < this.parkAt) return;
    this.parkAt = this.time + 0.5;
    let some = false;
    for (const rec of this.list()) {
      if (this.parked.has(rec.uid) || this.loose.has(rec.uid) || this.on?.uid === rec.uid || this.driven?.(rec.uid) || KIND[app.gd.models.get(rec.item.model)?.vehicleType] !== 'bike') continue;
      const box = this.box(rec), p = this.placeOf(rec), n = rec.node;
      if (!box || Math.abs(n.position.x - p.x) + Math.abs(n.position.y - p.y) > 0.01) continue;                       // (one that a script or an action moved)
      this.parked.add(rec.uid);
      leanOver(n, SIDE_STAND[1], box.min.z);
      n.updateMatrixWorld(true);
      some ||= !this.made.has(rec.uid);
    }
    if (some) app.editor.updateAttachedChildren();
  }
  async balls(def) {
    if (!this.shapes.has(def.id)) {
      const c = await modelCol(app.gd, def).catch(() => null), parts = c && colParts(c.buffer, c.block);
      this.shapes.set(def.id, (parts?.spheres || []).map(b => b.slice(0, 4)));
      if (parts?.min) this.bounds.set(def.id, { min: parts.min, max: parts.max });
    }
    return this.shapes.get(def.id);
  }

  // The record of a vehicle, ready to be driven (made once): null when its files cannot be read
  async ready(rec) {
    if (!this.loose.has(rec.uid)) {
      const c = await this.driver(rec).catch(() => null);
      if (c && !this.gone && !this.loose.has(rec.uid) && this.on?.uid !== rec.uid) { this.loose.set(c.uid, c); this.setBody(c.uid, c.drv); }
    }
    return this.gone ? null : this.loose.get(rec.uid) || null;
  }
  // The person gets in. seat: 0 driver, 1 passenger. false while its files are still being read
  async enter(rec, seat = 0) {
    if (this.entering) return false;
    this.entering = true;
    const known = this.loose.get(rec.uid), made = known || await this.driver(rec).catch(() => null), c = this.loose.get(rec.uid) || made;             // (read by somebody else meanwhile)
    this.entering = false;
    if (!c || this.gone || this.on || !rec.node.parent) return false;
    this.loose.delete(rec.uid);
    this.setBody(rec.uid, null);
    if (!known && c.kind === 'heli') c.drv.rotor = 0.23;                                      // (put at the controls at once, the blades already turn a little)
    c.drv.cap = this.cap || 0;
    if (c.kind === 'bike' && c.drv.m[8] < 0.7) c.drv.place(c.drv.x, c.drv.y, c.drv.z + 0.4, Math.atan2(-c.drv.m[1], c.drv.m[4]));                 // (one that lay on the ground)
    this.on = Object.assign(c, { seat, ped: null });
    this.take(c);
    for (const n of [c.node, ...c.attached]) n.userData.walkSkip = true;
    return true;
  }
  // A vehicle of the project leaves its place: it goes back at the end of the test
  take(c) {
    if (this.made.has(c.uid) || c.taken) return;
    c.taken = true;
    this.used.add(c.uid);
    const jar = (c.item.components || []).find(q => NITRO[q | 0]);
    if (jar) this.addNitro(c.uid, NITRO[jar | 0]);
    // (what is attached to a vehicle does not collide in the game)
    c.attached = (app.project.objects || []).filter(o => o.attach?.to === c.uid).map(o => app.editor.nodes.get(o.uid)).filter(Boolean);
  }

  // ---- the vehicles nobody drives: the ones near him can be pushed, and the one he leaves goes on until it stops
  setBody(uid, drv) { const c = this.col.byUid.get(uid); if (c) c.body = drv; }
  look() {
    const d = this.on?.drv;
    for (const [uid, c] of this.loose) this.setBody(uid, c.drv);                               // (the colliders are made again every few tenths of a second)
    if (!d || this.time < this.lookAt || this.reading) return;
    this.lookAt = this.time + 0.4;
    const rec = this.list().find(r => r.uid !== this.on.uid && !this.loose.has(r.uid) && canDrive(r.item.model) && !this.driven?.(r.uid) && Math.hypot(r.node.position.x - d.x, r.node.position.y - d.y) < 26);
    if (!rec) return;
    this.reading = true;
    this.driver(rec).then((c) => { if (c && !this.gone && this.on?.uid !== c.uid && !this.loose.has(c.uid)) { this.loose.set(c.uid, c); this.setBody(c.uid, c.drv); } }).catch(() => { }).finally(() => { this.reading = false; });
  }
  roll(dt) {
    let n = 0;
    this.time += dt;
    this.park();
    for (const [uid, c] of this.loose) {
      const d = c.drv;
      if (d.awake) { d.awake = 0; c.rest = REST; }
      if (!(c.rest > 0) || n >= LOOSE) continue;
      n++;
      this.take(c);                                                                           // (pushed, blown up or moved by a blast: it goes back at the end)
      this.col.without = uid;
      const f = d.forward;
      d.update(dt, d.flies && !d.contacts || c.kind === 'boat' || c.kind === 'bike' && !d.stand ? {} : { hand: Math.abs(f) < ROLLS, gas: Math.abs(f) < ROLLS ? 0 : f > 0 ? -0.3 : 0.3 });       // (a bike he jumped off rolls on)
      this.col.without = null;
      c.rest = d.waiting || d.speed > 0.12 || (!d.contacts && !d.over && c.kind !== 'boat') || (c.kind === 'heli' && d.rotor > 0) ? REST : c.rest - dt;
      if (d.z < -120) { c.rest = 0; continue; }
      this.show(c, dt);
      const q = this.col.byUid.get(uid);
      if (q) this.col.placeOf(q);
    }
  }

  // The parts of the model that move with the wheels: `w` is the wheel of the driver each one follows
  wheelMeshes(m, kind, drv, def) {
    const out = [];
    let hub = null;
    m.traverse((o) => {
      if (!o.isMesh) return;
      const name = String(o.userData.frameName || o.name || '').toLowerCase(), base = { o, q: o.quaternion.clone(), p: o.position.clone() };
      if (isNozzle(def.id, name)) return;
      if (/^wheel/.test(name)) {
        // (a wheel of the tuning shop is inside a holder of its own, turned and mirrored)
        const inside = o.parent === m ? null : o.parent, at = inside ? inside.position : o.position, far = (c) => Math.hypot(c.x - at.x, c.y - at.y);
        if (kind !== 'boat') out.push({ ...base, w: drv.wheels.reduce((a, c) => (far(c) < far(a) ? c : a)), up: 1 / (inside?.scale.z || 1), side: inside && inside.scale.x < 0 ? -1 : 1 });
      } else if ((kind === 'heli' || kind === 'plane') && /rotor|prop/.test(name)) {
        const still = /^static/.test(name);
        out.push({ ...base, still, shown: o.visible, blur: /^moving/.test(name), axis: /prop/.test(name) ? 'y' : /2|rear|tail/.test(name) ? 'x' : 'z' });
      } else if (kind === 'bike' && /^forks_front/.test(name)) out.push({ ...base, part: 'fork', w: drv.wheels[0] });   // (the bars of a bike never turn in the game: the hands of who rides it stay on them)
      else if (def.vehicleType === 'quad' && /^handlebars/.test(name)) out.push({ ...base, part: 'bar', w: drv.wheels[0] });
      else if (kind === 'bike' && /^forks_rear/.test(name)) out.push({ ...base, part: 'arm', w: drv.wheels[1] });
      else if (/^chainset/.test(name)) { hub = base.p; out.push({ ...base, part: 'crank' }); } else if (/^pedal_/.test(name)) out.push({ ...base, part: 'pedal' });
    });
    for (const w of out) if (w.part === 'pedal') w.hub = hub;
    return out.filter(w => w.part !== 'pedal' || w.hub);
  }

  // Where the person gets out: beside a door, else behind, ahead or on the roof. { x, y, z (the feet), heading }
  // (stands: a bike left as it should be, on its side stand)
  leave(stands = true) {
    const c = this.on;
    if (!c) return null;
    this.on = null;
    c.drv.rider = !!c.pilot; c.drv.stand = stands;
    const gas = this.nitro.get(c.uid);
    if (gas?.burn > 0) { gas.burn = 0; gas.full = 0; }
    for (const n of [c.node, ...c.attached]) n.userData.walkSkip = false;
    c.node.updateMatrixWorld(true);
    c.rest = c.pilot ? 0 : REST; c.ped = null; c.drv.steer = c.drv.raw = 0; c.drv.boost = false;             // (it goes on by itself until it stops)
    this.loose.set(c.uid, c);
    const { drv, box } = c, wide = Math.min(box.max.x, 1.7) + 0.6, out = [], v = new THREE.Vector3(), low = drv.low;
    const seat = seatOf(c.node, c.seat), y = seat ? seat.y : 0, left = c.seat ? 1 : -1;
    for (const [lx, ly] of [[left * wide, y], [-left * wide, y], [left * wide, y - 1.2], [0, box.min.y - 0.6], [0, box.max.y + 0.6]]) {
      v.set(lx, ly, 0).applyMatrix4(c.node.matrixWorld);
      const level = this.water?.(v.x, v.y, Math.max(drv.z, (drv.sea ?? drv.z) + 1)), g = this.col.floor(v.x, v.y, low + 1.6, low - 3);
      const deep = level !== null && level !== undefined && (!g || level - g.z > LIMITS.wade);
      if (!deep && (!g || g.nz < 0.5)) continue;
      // (out of one that went down he is down there with it)
      const z = deep ? Math.min(level - SWIM.feet.tread, Math.max(drv.z - 1, g ? g.z : -Infinity)) : g.z, dx = v.x - drv.x, dy = v.y - drv.y, l = Math.hypot(dx, dy) || 1;
      if (this.col.ray(drv.x, drv.y, z + 1, dx / l, dy / l, 0, l + 0.2)) continue;                       // (a wall between them)
      if ([0.8, 1.5].some(h => { out.length = 0; return this.col.contacts(v.x, v.y, z + h, 0.3, out).some(k => k.nz < 0.65 && k.depth > 0.03); })) continue;
      return { x: v.x, y: v.y, z, heading: drv.yaw };
    }
    return { x: drv.x, y: drv.y, z: drv.z + box.max.z + 0.05, heading: drv.yaw };
  }

  addNitro(uid, left = 10) { this.nitro.set(uid, { left, burn: 0, full: 1, held: false }); }
  // As in the game: one press uses a charge, which burns to its end with the key pressed or not; then the next one gets ready, sooner off the throttle
  burnNitro(uid, input, dt) {
    const n = this.nitro.get(uid);
    if (!n) return false;
    const press = !!input.boost && !n.held;
    n.held = !!input.boost;
    if (n.burn > 0) {
      n.burn -= dt;
      if (n.burn <= 0) { n.full = 0; if (!n.left) this.nitro.delete(uid); }
      return n.burn > 0;
    }
    if (n.full < 1) n.full += dt / (FILLS[0] + (FILLS[1] - FILLS[0]) * Math.max(0, input.gas || 0));
    else if (press) { n.left--; n.burn = BURNS; return true; }
    return false;
  }
  // One frame in the vehicle. input: see world/driver.js
  tick(dt, input) {
    const c = this.on;
    if (!c) return null;
    const d = c.drv;
    d.boost = c.seat === 0 && this.burnNitro(c.uid, input, dt); d.rider = true;
    // (with somebody of the project at the wheel it goes where he takes it: ui/walkMind.js)
    if (!c.pilot || c.rest > 0) {
      this.col.without = c.uid;                                                                // (a vehicle does not hit itself)
      d.update(dt, c.seat === 0 && !c.wear?.wreck ? input : {});                                // (what blew up goes nowhere)
      this.col.without = null;
      if (c.pilot) c.rest = d.speed > 0.3 ? Math.max(c.rest - dt, 0.3) : c.rest - dt;
      this.show(c, dt);
    }
    this.look();
    return c;
  }
  // The model as the driver says: its place, its turn, and each wheel on its spring
  show(c, dt) {
    const d = c.drv, n = c.node;
    n.position.set(d.x, d.y, d.z);
    n.quaternion.fromArray(d.q);
    if (d.lean || d.sway) leanOver(n, (d.lean || 0) + (d.sway || 0), d.wheels[0].z - d.wheels[0].r);
    for (const w of c.wheels) {
      const o = w.o;
      if (w.axis) {
        // (a propeller at speed is seen as a disc: the model has both)
        const fast = d.rotor > 0.45;
        if (w.still || w.blur) o.visible = w.still ? !fast : fast;
        w.turn = (w.turn || 0) + dt * 30 * Math.min(1, d.rotor);
        o.quaternion.copy(w.q).premultiply(TURN.setFromAxisAngle(AXIS[w.axis], w.turn));
        continue;
      }
      const s = w.w ? w.w.at - w.w.z : 0;
      if (w.part === 'crank' || w.part === 'pedal') {
        const a = c.crank ?? -d.wheels[1].spin * 0.45;             // (the feet of who pedals say where they are: ui/walkRider.js)
        TURN.setFromAxisAngle(AXIS.x, a);
        if (w.part === 'crank') o.quaternion.copy(w.q).premultiply(TURN); else o.position.copy(w.p).sub(w.hub).applyQuaternion(TURN).add(w.hub);
      } else if (w.part === 'arm') o.quaternion.copy(w.q).premultiply(TURN.setFromAxisAngle(AXIS.x, -s / Math.max(0.3, w.p.y - w.w.y)));
      else if (w.part) { o.quaternion.copy(w.q).premultiply(TURN.setFromAxisAngle(AXIS.z, d.steer)); if (w.part === 'fork') o.position.z = w.p.z + s; } else if (w.w) {
        o.position.z = w.p.z + s * w.up;
        o.quaternion.copy(w.q).premultiply(TURN.setFromAxisAngle(AXIS.x, -w.w.spin));
        if (w.w.front && !(d.hd.flags & 0x20)) o.quaternion.premultiply(TURN.setFromAxisAngle(AXIS.z, d.steer * w.side));
        else if (!w.w.front && d.hd.flags & 0x20) o.quaternion.premultiply(TURN.setFromAxisAngle(AXIS.z, -d.steer * w.side));
      }
      o.updateMatrix();
    }
    n.updateMatrixWorld(true);
    if (c.attached.length) app.editor.updateAttachedChildren();
  }

  // The person in his seat: the holder of his model (ui/walkTest.js) goes with the vehicle (his hands and his body: ui/walkLive.js)
  sit(holder, ped) {
    const c = this.on, at = seatOf(c.node, c.seat) || new THREE.Vector3(c.seat ? 0.45 : -0.45, 0, 0.1);
    holder.quaternion.copy(c.node.quaternion);
    if (c.bend) { TURN.setFromAxisAngle(AXIS.x, c.bend); at.applyQuaternion(TURN); holder.quaternion.multiply(TURN); }        // (ui/walkRider.js)
    holder.position.copy(at.applyMatrix4(c.node.matrixWorld));
    holder.updateMatrixWorld(true);
    if (c.ped === ped) return;
    c.ped = ped;
    pedPlay(ped, ridePose(c.def, c.seat, c.drv.hd, true));
  }

  // A vehicle given to who drives another one: the one of the test is gone, the one of the project goes back to its place
  drop() {
    const uid = this.on?.uid;
    if (!uid) return;
    this.leave();
    if (this.made.has(uid)) this.remove(uid); else this.home(uid);
  }
  home(uid) {
    const c = this.loose.get(uid);
    if (c) { this.lost?.(c); this.still(c); this.loose.delete(uid); }
    this.parked.delete(uid);
    const o = app.project.find(uid), n = app.editor.nodes.get(uid);
    if (o && n) { n.position.set(o.x, o.y, o.z); n.rotation.set(0, 0, (o.rz || 0) * D2R, 'ZXY'); n.updateMatrixWorld(true); }
  }
  // One that blew up or sank comes back as good as new, with what is attached to it: the one of the project to its place, the one of the test to where it was given
  again(uid) {
    const rec = this.made.get(uid), c = this.loose.get(uid);
    if (!rec) { this.home(uid); this.used.delete(uid); if (c) c.taken = false; } else {
      const { x, y, z, heading } = rec.spot, n = rec.node;
      if (c) { this.lost?.(c); this.still(c); this.loose.delete(uid); }
      this.parked.delete(uid);
      n.position.set(x, y, z); n.rotation.set(0, 0, heading, 'ZXY'); n.updateMatrixWorld(true);
    }
    app.editor.updateAttachedChildren();
    const q = this.col.byUid.get(uid);
    if (q) { q.body = null; if (q.place) this.col.placeOf(q); }
  }
  // Its moving parts as the model has them
  still(c) { for (const w of c.wheels) { w.o.position.copy(w.p); w.o.quaternion.copy(w.q); if (w.still || w.blur) w.o.visible = w.shown ?? true; } }
  // The limit of an area (km/h; 0: none)
  limit(kmh) { this.cap = kmh; if (this.on) this.on.drv.cap = kmh; }

  // Everything as it was before the test
  dispose() {
    this.gone = true;
    this.leave();
    for (const uid of [...this.made.keys()]) { app.editor.models.held.delete(this.made.get(uid).item.model); this.remove(uid); }
    const back = [...new Set([...this.used, ...this.parked, ...this.loose.keys()])].filter(uid => app.project.find(uid));
    for (const uid of back) this.home(uid);
    if (back.length) { app.editor.syncSome(back); app.editor.updateAttachedChildren(); }
    return back.length;
  }
}
// A bike leans over the line its wheels touch. foot: how low they touch, in its own axes
function leanOver(n, by, foot) {
  FOOT.set(0, 0, foot); TURN.setFromAxisAngle(AXIS.y, by);
  n.position.add(LEAN.copy(FOOT).sub(FOOT.applyQuaternion(TURN)).applyQuaternion(n.quaternion));
  n.quaternion.multiply(TURN);
}
const TURN = new THREE.Quaternion(), FOOT = new THREE.Vector3(), LEAN = new THREE.Vector3(), AXIS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
