// SPDX-License-Identifier: MPL-2.0
// Items that go along the ground: while they are dragged they go up and down with the terrain, the water and the other objects, standing on them as Surface
// (End) puts them (what is half buried stays so), and the objects may lean with the slope. The same lean is used when an object is placed, put on
// the surface (End) and painted with the brush. The items dragged together keep their shape, or each one (a group counts as one) follows its own ground.
import * as THREE from 'three';
import { getLocalBox, solidBox, isGround, PED_GROUND, MARK_HEIGHT } from './editor.js';
import { isBoat, boatFloat } from '../world/vehicleNames.js';
import { isShown } from './viewport.js';
import { sharedGround } from '../world/groundCol.js';

const R2D = 180 / Math.PI;
const UP = new THREE.Vector3(0, 0, 1), DOWN = new THREE.Vector3(0, 0, -1);
const STEEP = 0.35;                               // a surface whose normal points up less than this is a wall: nothing stands on it
const LEAN_MIN = 0.5;                             // the objects lean up to 60 degrees
const SUNK = 2;                                   // an item this deep in the water stands on its floor, not on the surface (m)
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

const round = (v) => Math.round(v * 1e4) / 1e4;
const deg = (v) => { const r = Math.round(v * R2D * 1e4) / 1e4; return r === 0 ? 0 : r; };

// The rotation that takes what stands upright to what stands on a surface with this normal, turning as little as possible
export const leanOf = (normal) => new THREE.Quaternion().setFromUnitVectors(UP, normal);

// rx, ry, rz in degrees of a rotation, as the items keep them
export function anglesOf(quat) {
  const e = new THREE.Euler().setFromQuaternion(quat, 'ZXY');
  return { rx: deg(e.x), ry: deg(e.y), rz: deg(e.z) };
}

// The direction (in the map) of what was up in an object before it leaned with a slope, or null when it never did or was turned by hand since
const sameAngle = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 0.02;
export function leanUp(item, quat) {
  const l = item.lean;
  return l && sameAngle(l.rx, item.rx || 0) && sameAngle(l.ry, item.ry || 0) ? new THREE.Vector3(...l.up).applyQuaternion(quat).normalize() : null;
}
// What an object keeps of how it stood: up (in the map) before its turn quat, and the angles it has now. null: it stands as it did
export function leanMark(up, quat, rot) {
  const l = up.clone().applyQuaternion(quat.clone().invert()).normalize();
  return { up: l.toArray().map(v => Math.round(v * 1e6) / 1e6), rx: rot.rx, ry: rot.ry };
}

// What is not ground for the items being moved: themselves and what hangs on them (it comes along)
export function notOf(ed, uids) {
  const own = new Set(uids);
  return (object) => {
    let uid = object.userData.uid;
    for (let n = 0; uid && n < 16; n++) { if (own.has(uid)) return true; uid = ed.findProjectOf(uid)?.find(uid)?.attach?.to; }
    return false;
  };
}

// Nothing stands on the leaves of a tree: what is under them counts. Trees are the models with the flags of the game for the ones that sway in the wind
// and those of its vegetation files, but for the stones, pots and walls in them
const TREES = 0x2000 | 0x4000, GREEN = /(?:vegepart|procobj)\.ide$/i, HARD = /rock|rubb|_rub_|pot_|planter|column|balcny|_log/i;
function isTree(ed, object) {
  const u = object.userData, id = u.instance?.id ?? (u.uid ? ed.findProjectOf(u.uid)?.find(u.uid)?.model : undefined);
  return isTreeModel(id === undefined ? null : ed.gd.models.get(id));
}
export const isTreeModel = (def) => !!def && (!!(def.flags & TREES) || (GREEN.test(def.source || '') && !HARD.test(def.model)));
const standsOn = (ed, skip) => (h) => isGround(h) && isShown(h.object) && !skip?.(h.object) && !isTree(ed, h.object);

// Has a piece of the map no collision (the wires of the poles, the glow of a lamp)? Nothing stands on it in the game. Not known yet: false
export const isGhostly = (ed, h) => {
  const inst = h.object.userData.instance;
  return !!inst && !inst.isLod && sharedGround(ed.gd, ed.streamer)?.col(inst.def.model) === null;
};
// The first of these hits that is ground; where no piece has a collision (a far part of the map, drawn by its low models) the first one seen
function firstGround(ed, hits, skip) {
  const ok = standsOn(ed, skip);
  let seen = null;
  for (const h of hits) if (ok(h)) { if (!isGhostly(ed, h)) return h; seen ||= h; }
  return seen;
}

// The texture of the surface that was hit, by its name (the same grass goes on from one piece of the terrain to the next)
function textureAt(hit) {
  const o = hit.object, k = hit.face?.materialIndex ?? 0;
  return o.userData.textures?.[k] || (Array.isArray(o.material) ? o.material[k] : o.material)?.map?.uuid || '';
}

const worldNormal = (h) => {
  if (!h.face) return UP.clone();
  const n = h.face.normal.clone();
  if (h.object.isInstancedMesh && h.instanceId !== undefined) { const m = new THREE.Matrix4(); h.object.getMatrixAt(h.instanceId, m); n.transformDirection(m); }
  n.transformDirection(h.object.matrixWorld);
  return n.z < 0 ? n.negate() : n;                // (the models are seen from both sides)
};

// The surface under a place, from a height down: { z, normal, water, object, texture } or null. skip: what does not count; floor: the water does not count;
// piece: of the ground that is ready (editor/groundPatch.js), for who asks for many points of it
export function groundUnder(ed, x, y, fromZ, skip = null, floor = false, piece = null) {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, y, fromZ), DOWN, 0, 2500);
  rc.camera = ed.vp.camera;
  const hit = firstGround(ed, piece ? piece.hits(rc) : rc.intersectObjects(ed.pickTargets(), true), skip);
  const water = floor ? null : ed.vp.water?.levelUnder(x, y, fromZ) ?? null;
  if (water !== null && (!hit || water > hit.point.z)) return { z: water, normal: UP.clone(), water: true, object: hit?.object, texture: '' };
  return hit ? { z: hit.point.z, normal: worldNormal(hit), water: false, object: hit.object, texture: textureAt(hit) } : null;
}

// The surface under a place of the screen: the same and its { x, y }, or null. A wall gives the ground at its foot
export function groundAt(ed, ndc, skip = null, floor = false) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, ed.vp.camera);
  rc.far = Math.max(1500, ed.vp.camera.far);
  const hit = firstGround(ed, rc.intersectObjects(ed.pickTargets(), true), skip), water = floor ? null : ed.vp.water?.hit(rc);
  if (water && (!hit || water.distance < hit.distance)) return { x: water.point.x, y: water.point.y, z: water.point.z, normal: UP.clone(), water: true, object: hit?.object, texture: '' };
  if (!hit) return null;
  const normal = worldNormal(hit);
  if (normal.z >= STEEP) return { x: hit.point.x, y: hit.point.y, z: hit.point.z, normal, water: false, object: hit.object, texture: textureAt(hit) };
  const foot = rc.ray.at(Math.max(0, hit.distance - 0.1), new THREE.Vector3()), g = groundUnder(ed, foot.x, foot.y, foot.z, skip, floor);
  return g && { x: foot.x, y: foot.y, ...g };
}

// The slope under something of this half size (m) standing at x, y on the surface g: of the plane through the ground at its sides, so that a stone or a
// step under its middle does not turn it; where they are not on one plane, of the surface under the middle
export function slopeAt(ed, x, y, g, hx, hy, skip = null, floor = false, piece = null) {
  if (g.water) return UP.clone();
  const own = g.normal.z >= LEAN_MIN ? g.normal.clone() : UP.clone();
  const rx = Math.min(6, hx * 0.7), ry = Math.min(6, hy * 0.7);
  if (rx < 0.15 || ry < 0.15) return own;
  const far = Math.max(rx, ry), at = (dx, dy) => {
    const s = groundUnder(ed, x + dx, y + dy, g.z + far * 1.2 + 0.3, skip, floor, piece);
    return s && !s.water ? new THREE.Vector3(x + dx, y + dy, s.z) : null;
  };
  const e = at(rx, 0), w = at(-rx, 0), n = at(0, ry), s = at(0, -ry);
  if (!e || !w || !n || !s) return own;
  const ew = (e.z + w.z) / 2, ns = (n.z + s.z) / 2, flat = 0.1 + far * 0.2;
  if (Math.abs(ew - ns) > flat || Math.abs((ew + ns) / 2 - g.z) > flat) return own;
  const plane = e.sub(w).cross(n.sub(s)).normalize();
  return plane.z >= LEAN_MIN ? plane : own;
}

// What was grabbed with the mouse and goes with it over the level of its base, from any part of it: the point of the base is the one that follows the
// mouse, so the top of a pole, over the horizon, moves it as its foot does. Looking along the ground a small move of the mouse would be a very long way:
// it never goes farther than reach, and with the base out of sight or almost at the height of the eyes it goes by the size of things on the screen
export class MouseHold {
  // base: the middle of the base of the item; at: the point of it under the mouse
  constructor(vp, e, base, at = null) {
    const { camera } = vp, eye = camera.position;
    const seen = (p) => { const s = p.clone().project(camera); return p.clone().sub(eye).dot(camera.getWorldDirection(new THREE.Vector3())) > camera.near && Math.abs(s.x) < 1.5 && Math.abs(s.y) < 2.5 ? s : null; };
    this.vp = vp;
    this.start = vp.ndc(e).clone();
    this.from = base.clone();
    let s = seen(base);
    if (!s && at) { this.from.set(at.x, at.y, base.z); s = seen(this.from); }        // (a long item, with its middle behind the camera)
    this.high = eye.z - base.z;
    const way = Math.hypot(this.from.x - eye.x, this.from.y - eye.y);
    this.reach = Math.max(40, Math.hypot(way, this.high) * 4);
    this.level = !s || Math.abs(this.high) < way * 0.04;
    if (this.level) {
      const d = Math.max(1, (at || base).distanceTo(eye));
      this.unit = d * Math.tan(camera.fov * Math.PI / 360);                          // m for half of the height of the screen, at its distance
      this.right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      this.ahead = new THREE.Vector3(-this.right.y, this.right.x, 0).normalize();
    } else this.off = new THREE.Vector2(s.x - this.start.x, s.y - this.start.y);
  }

  ndc(e) { return this.vp.ndc(e).clone().add(this.off); }

  // How far it goes from where it was: { x, y } (m)
  to(e) {
    if (this.level) {
      const m = this.vp.ndc(e).clone().sub(this.start), { camera } = this.vp, x = m.x * camera.aspect * this.unit, y = m.y * this.unit * 3;
      return { x: this.right.x * x + this.ahead.x * y, y: this.right.y * x + this.ahead.y * y };
    }
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.ndc(e), this.vp.camera);
    const d = rc.ray.direction, o = rc.ray.origin, flat = Math.hypot(d.x, d.y) || 1e-9;
    const down = -d.z * Math.sign(this.high), far = Math.sqrt(Math.max(1, this.reach ** 2 - this.high ** 2));
    const way = down > 0 ? Math.min(far, Math.abs(this.high) / down * flat) : far;
    return { x: o.x + d.x / flat * way - this.from.x, y: o.y + d.y / flat * way - this.from.y };
  }
}

// Items that move as one piece over the ground
class Piece {
  constructor(ed, items, tilt) {
    this.ed = ed;
    this.items = items;
    this.leans = tilt && items.some(i => i.kind === 'objects');
    const box = new THREE.Box3();
    for (const i of items) { const b = i.node && solidBox(i.node); if (b && !b.isEmpty()) box.union(b); else box.expandByPoint(i.pos); }
    this.box = box;
    this.up = UP;
    this.base = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);
    this.half = new THREE.Vector2((box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2);
  }

  // Where it is over the ground when the drag begins
  settle(skip) {
    const { ed, base, box } = this, top = box.max.z + 0.1;
    const water = ed.vp.water?.levelUnder(base.x, base.y, top) ?? null;
    this.floor = water !== null && base.z < water - SUNK;
    const g = groundUnder(ed, base.x, base.y, top, skip, this.floor);
    this.ground = g;
    if (!g) return;
    // What leaned with the ground before knows how it stood. Of the others it is seen by the slope they are on
    const main = this.leans && this.items.find(i => i.kind === 'objects'), known = main && leanUp(main.item, main.quat);
    if (known) this.tiltTo(known);
    else if (this.leans && !g.water) this.standOn(slopeAt(ed, base.x, base.y, g, this.half.x, this.half.y, skip, this.floor));
    // (leaning, its base is not over the same place as when it was measured upright)
    if (this.up !== UP) this.ground = groundUnder(ed, this.base.x, this.base.y, top, skip, this.floor) || g;
    this.last = this.ground.z;
    this.boat = this.items.length === 1 && this.items[0].kind === 'vehicles' && isBoat(this.items[0].item.model) ? this.items[0] : null;
    this.over = Math.min(this.base.z - this.last, this.stand());
  }

  // How high its base is over the ground when it stands on it: the people, the pickups and the markers have a height of their own
  stand() {
    const low = this.items.reduce((a, b) => (b.pos.z < a.pos.z ? b : a)), off = low.pos.z - this.base.z;
    if (low.kind === 'actors') return PED_GROUND - off;
    if (low.kind === 'pickups' || low.kind === 'labels') return MARK_HEIGHT - off;
    return ['checkpoints', 'mapIcons', 'spawns'].includes(low.kind) ? -off : 0;
  }

  // A boat goes into the water as deep as it floats
  overAt(g) {
    const b = this.boat, h = b && b.pos.z - this.base.z;
    return !b ? this.over : g.water ? boatFloat(-h) - h : Math.max(0, this.over);
  }

  // What stands upright, or turned in a way of its own, leans from the vertical; what already lies along the slope is measured from it, so it does not
  // lean twice. Several upright items on a slope are a level set (a house): it stays level
  standOn(normal) {
    if (normal.z > 0.9994) return;
    const main = this.items.find(i => i.kind === 'objects');
    if (!AXES.some(a => Math.abs(a.clone().applyQuaternion(main.quat).dot(normal)) > 0.99) || AXES.some(a => Math.abs(a.clone().applyQuaternion(main.quat).z) > 0.9994)) { if (this.items.length > 1) this.leans = false; return; }
    this.tiltTo(normal);
  }

  // It is already leaning: normal is its up. The middle of its base is measured along it
  tiltTo(normal) {
    if (normal.z > 0.999999) return;
    const q = leanOf(normal), back = q.clone().invert(), box = new THREE.Box3(), p = new THREE.Vector3();
    for (const i of this.items) {
      const b = i.node && getLocalBox(i.node);
      if (!b) continue;
      for (let k = 0; k < 8; k++) box.expandByPoint(p.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyQuaternion(i.quat).add(i.pos).applyQuaternion(back));
    }
    if (box.isEmpty()) return;
    this.up = normal;
    this.base.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z).applyQuaternion(q);
  }

  // Puts it at x, y on the surface g, over it as it was (over: at another height)
  place(x, y, g, skip, over = this.overAt(g)) {
    const to = new THREE.Vector3(x, y, g.z + over);
    const turn = this.leans ? leanOf(slopeAt(this.ed, x, y, g, this.half.x, this.half.y, skip, this.floor)).multiply(leanOf(this.up).invert()) : null;
    const turned = turn && Math.abs(turn.w) < 1 - 1e-9;
    const up = turned ? this.up.clone().applyQuaternion(turn) : null, upright = up?.z > 0.999999;
    this.last = g.z;
    for (const i of this.items) {
      const pos = i.pos.clone().sub(this.base);
      if (turned) pos.applyQuaternion(turn);
      pos.add(to);
      const lean = turned && i.kind === 'objects', quat = lean ? turn.clone().multiply(i.quat) : i.quat;
      const it = i.item;
      it.x = round(pos.x); it.y = round(pos.y); it.z = round(pos.z);
      if (i.kind === 'objects') {
        Object.assign(it, lean ? anglesOf(quat) : i.rot);
        if (upright) for (const a of ['rx', 'ry', 'rz']) if (Math.abs(it[a] - Math.round(it[a])) < 0.002) it[a] = Math.round(it[a]) || 0;
        it.lean = !lean ? i.lean : upright ? null : leanMark(up, quat, it);
      }
      if (i.node) { i.node.position.set(it.x, it.y, it.z); i.node.quaternion.copy(quat); i.node.updateMatrixWorld(true); }
    }
  }
}

// A drag of items over the ground. starts: [{ uid, kind, item, node, pos, quat, rot: { rx, ry, rz } }] as they are when it begins; grabbed: the uid under the mouse
export class GroundDrag {
  constructor(ed, starts, grabbed = null) {
    this.ed = ed;
    this.skip = notOf(ed, starts.map(s => s.uid));
    const each = ed.snap.groundEach && starts.length > 1, sets = new Map();
    const own = new Map(starts.map(s => [s.uid, s.item.group?.id || (s.item.attach?.to && starts.some(o => o.uid === s.item.attach.to) ? s.item.attach.to : s.uid)]));
    if (each) {                                   // what stands on another one of them goes with it: a stack is one piece
      for (const s of starts) {
        const to = own.get(this.under(s)), from = own.get(s.uid);
        if (to && to !== from) for (const [uid, key] of own) if (key === from) own.set(uid, to);
      }
    }
    for (const s of starts) {
      const key = each ? own.get(s.uid) : '';
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(s);
    }
    this.pieces = [...sets.values()].map(items => new Piece(ed, items, ed.snap.tilt));
    for (const p of this.pieces) p.settle(this.skip);
    this.main = this.pieces.find(p => p.items.some(i => i.uid === grabbed)) || this.pieces[0];
  }

  // The uid of the moved item that another one stands on
  under(s) {
    const b = s.node && solidBox(s.node);
    if (!b || b.isEmpty()) return null;
    const g = groundUnder(this.ed, (b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.max.z + 0.1, notOf(this.ed, [s.uid]), true);
    return g && b.min.z - g.z < 0.3 ? g.object.userData.uid : null;
  }

  get climbed() { return this.main.last - this.main.ground.z; }     // how much higher the ground under what was grabbed is than where the drag began
  get ok() { return !!this.main?.ground; }        // (with no ground under what was grabbed, it moves at its height)

  // The mouse takes the place on the ground under the piece: the distance on the screen between the two is kept. at: the point of the item under the mouse
  grab(e, at = null) {
    const b = this.main.base;
    this.hold = new MouseHold(this.ed.vp, e, new THREE.Vector3(b.x, b.y, this.main.ground.z), at);
  }

  // Follows the mouse. step: the grid of the positions (0: none). With no surface under the mouse (the sky, the far hills) it goes along the plane it is on
  toMouse(e, step = 0) {
    const { hold } = this, flat = hold.to(e);
    let g = hold.level ? null : groundAt(this.ed, hold.ndc(e), this.skip, this.main.floor), dx, dy;
    if (g && this.ed.vp.camera.position.distanceTo(g) > hold.reach) g = null;
    if (g) { dx = g.x - hold.from.x; dy = g.y - hold.from.y; } else ({ x: dx, y: dy } = flat);
    if (step > 0) { dx = Math.round(dx / step) * step; dy = Math.round(dy / step) * step; }
    this.move(dx, dy, g && Math.hypot(hold.from.x - this.main.base.x, hold.from.y - this.main.base.y) < 0.5 ? g : null);
  }

  // Moves everything by dx, dy from where it was. at: the surface the main piece goes to, when it is known
  move(dx, dy, at = null) {
    for (const p of this.pieces) {
      if (!p.ground) { p.over = p.over ?? 0; p.leans = false; p.place(p.base.x + dx, p.base.y + dy, { z: p.base.z, normal: UP, water: true }, this.skip, 0); continue; }
      const x = p.base.x + dx, y = p.base.y + dy, from = p === this.main && at ? at.z : p.last;
      // from a little over the ground it was on, by how far it goes at once: a street under a bridge stays the street
      const far = Math.hypot(x - (p.atX ?? p.base.x), y - (p.atY ?? p.base.y));
      p.atX = x; p.atY = y;
      const g = groundUnder(this.ed, x, y, from + Math.max(1.5, p === this.main && at ? 0.3 : far * 1.5), this.skip, p.floor) || groundUnder(this.ed, x, y, from + 300, this.skip, p.floor);
      p.place(x, y, g || { z: p.last, normal: UP, water: true }, this.skip);
    }
  }
}

// The pose of an object put on the surface g at its place, leaning with it: what changes in the item
export function leanOnGround(ed, start, skip) {
  const copy = { ...start, node: start.node, item: { ...start.item } }, p = new Piece(ed, [copy], true);
  const keep = start.node && { pos: start.node.position.clone(), quat: start.node.quaternion.clone() };
  p.settle(skip);
  if (!p.ground || (p.ground.water && !leanUp(start.item, start.quat))) return null;
  p.leans = true;
  p.place(p.base.x, p.base.y, p.ground, skip, 0);
  if (keep) { start.node.position.copy(keep.pos); start.node.quaternion.copy(keep.quat); start.node.updateMatrixWorld(true); }
  const { x, y, z, rx, ry, rz, lean } = copy.item;
  return { x, y, z, rx, ry, rz, lean };
}

// The start of an item for a GroundDrag
export function startOf(ed, s) {
  const node = ed.nodes.get(s.uid), i = s.item;
  const quat = node ? node.quaternion.clone() : new THREE.Quaternion().setFromEuler(new THREE.Euler((i.rx || 0) / R2D, (i.ry || 0) / R2D, (i.rz || 0) / R2D, 'ZXY'));
  return { uid: s.uid, kind: s.kind, item: i, lean: i.lean ?? null, node, pos: new THREE.Vector3(i.x, i.y, i.z), quat, rot: { rx: i.rx || 0, ry: i.ry || 0, rz: i.rz || 0 } };
}
