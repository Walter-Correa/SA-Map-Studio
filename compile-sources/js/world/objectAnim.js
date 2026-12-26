// SPDX-License-Identifier: MPL-2.0
// What the game moves by itself in its objects: the parts with an animation of the game (models of the "anim" section of the IDE files: windmills,
// turning signs, oil pumps, the yellow arrow of the entrances...) and the pictures that slide over a surface (waterfalls, neon signs, conveyor belts...).
// Everything runs from one clock, so two equal objects side by side move together, as in the game.
import * as THREE from 'three';

export const objectAnims = { on: true, time: 0 };         // time: seconds, stands still while the animations are off
let last = 0;

// Once per drawn frame (now: seconds)
export function tickObjectAnims(now, models) {
  if (objectAnims.on && last) objectAnims.time += Math.min(now - last, 1);
  last = now;
  for (const u of models.sliding.values()) slide(u.texture, u.anim, objectAnims.time);
}

// ---------------------------------------------------------------- sliding pictures
// The place of the picture at a time: between two keys in a straight line (or in steps, as the file says)
function slide(texture, anim, time) {
  const t = time % anim.duration, keys = anim.keys;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= t) i++;
  const a = keys[i], b = keys[i + 1], span = b[0] - a[0];
  const f = span > 0 ? Math.min(1, Math.max(0, (t - a[0]) / span)) : 1;
  const v = (k) => a[k] + (b[k] - a[k]) * f;
  if (anim.linear) { texture.matrix.set(v(1), v(3), v(5), v(2), v(4), v(6), 0, 0, 1); return; }
  const turn = v(1), sx = v(2), sy = v(3), skew = v(4), c = Math.cos(turn), s = Math.sin(turn);
  texture.matrix.set(c * sx, c * skew - s * sy, v(5), s * sx, s * skew + c * sy, v(6), 0, 0, 1);
}

// The same picture with a place of its own (the graphics card keeps one copy of it)
export function slidingTexture(texture, anim) {
  const t = texture.clone();
  t.matrixAutoUpdate = false;
  t.version = 1;                                          // (needsUpdate would send the picture to the graphics card again)
  slide(t, anim, objectAnims.time);
  return t;
}

// ---------------------------------------------------------------- parts that move
// An animation file of the game (ANP3): animation name -> its parts, each with the keys { t, q, p }
export function parseIfp(buf) {
  const out = new Map();
  if (!buf || buf.byteLength < 36) return out;
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const name = (p) => { let s = ''; for (let i = 0; i < 24 && u8[p + i]; i++) s += String.fromCharCode(u8[p + i]); return s.toLowerCase(); };
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'ANP3') return out;
  let p = 36;
  for (let a = v.getUint32(32, true); a > 0 && p + 36 <= buf.byteLength; a--) {
    const parts = [], anim = name(p);
    let n = v.getUint32(p + 24, true);
    for (p += 36; n > 0 && p + 36 <= buf.byteLength; n--) {
      const part = { name: name(p), bone: v.getInt32(p + 32, true), keys: [] };
      const type = v.getUint32(p + 24, true), frames = v.getUint32(p + 28, true);
      const size = { 1: 20, 2: 32, 3: 10, 4: 16 }[type];
      p += 36;
      if (!size) return out;                              // not a file of the game
      for (let k = 0; k < frames && p + size <= buf.byteLength; k++, p += size) {
        const small = type > 2, num = (i) => (small ? v.getInt16(p + i * 2, true) : v.getFloat32(p + i * 4, true));
        const key = { t: small ? num(4) / 60 : num(4), q: new THREE.Quaternion(num(0), num(1), num(2), num(3)), p: null };
        if (small) { key.q.x /= 4096; key.q.y /= 4096; key.q.z /= 4096; key.q.w /= 4096; }
        key.q.normalize();
        if (type === 4) key.p = new THREE.Vector3(num(5), num(6), num(7)).divideScalar(1024);
        if (type === 2) key.p = new THREE.Vector3(num(5), num(6), num(7));
        part.keys.push(key);
      }
      if (part.keys.length) parts.push(part);
    }
    out.set(anim, parts);
  }
  return out;
}

const ONE = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), MOVED = new THREE.Matrix4(), BALL = new THREE.Sphere();

// The animation of one model, over the frames of its DFF
export class ObjectClip {
  // parts: see parseIfp. The first frame is the object itself (the game puts it at the object's coordinates), so the parts are looked for below it
  constructor(parts, frames) {
    this.frames = frames;
    this.tracks = new Map();
    this.duration = 0;
    for (const part of parts) {
      let i = part.bone >= 0 ? frames.findIndex(f => f.boneId === part.bone) : -1;
      if (i < 0) i = frames.findIndex((f, k) => k > 0 && (f.name || '').toLowerCase() === part.name);
      if (i < 0 || this.tracks.has(i)) continue;
      this.tracks.set(i, part.keys);
      this.duration = Math.max(this.duration, part.keys[part.keys.length - 1].t);
    }
    const same = (a, b) => a.q.angleTo(b.q) < 0.002 && (!a.p || !b.p || a.p.distanceTo(b.p) < 0.002);
    this.moves = this.duration > 0 && [...this.tracks.values()].some(keys => keys.some(k => !same(k, keys[0])));
    this.rest = frames.map(f => new THREE.Matrix4().set(
      f.rot[0], f.rot[3], f.rot[6], f.pos[0],
      f.rot[1], f.rot[4], f.rot[7], f.pos[1],
      f.rot[2], f.rot[5], f.rot[8], f.pos[2],
      0, 0, 0, 1));
    this.at = -1;
    this.world = frames.map(() => new THREE.Matrix4());
    this.done = [];
  }

  // Does the frame, or one above it, move?
  animated(i) {
    for (let n = 0; i >= 0 && n < 64; n++) { if (this.tracks.has(i)) return true; i = this.frames[i].parent; }
    return false;
  }

  // Where a frame is, in relation to the object, at the time of the clock (worked out once per drawn frame for all the copies of the model)
  matrix(i, time = objectAnims.time) {
    if (this.at !== time) { this.at = time; this.done.length = 0; }
    if (this.done[i]) return this.world[i];
    this.done[i] = true;
    const keys = this.tracks.get(i), m = this.world[i], parent = this.frames[i].parent;
    if (keys) {
      const t = this.duration > 0 ? time % this.duration : 0;
      let k = 0;
      while (k < keys.length - 1 && keys[k + 1].t <= t) k++;
      const a = keys[k], b = keys[Math.min(k + 1, keys.length - 1)], span = b.t - a.t, f = span > 0 ? Math.max(0, (t - a.t) / span) : 0;
      quat.slerpQuaternions(a.q, b.q, f);
      if (a.p) pos.copy(a.p).lerp(b.p || a.p, f); else pos.setFromMatrixPosition(this.rest[i]);
      m.compose(pos, quat, ONE);
    } else m.copy(this.rest[i]);
    if (parent >= 0 && parent !== i && parent < this.frames.length) m.premultiply(this.matrix(parent, time));
    return m;
  }

  // Makes a copy of a part (in an object of the map) follow the animation: its place is set right before it is drawn, so what is out of sight costs nothing
  follow(mesh, frame) {
    const clip = this;
    mesh.frustumCulled = false;                           // (the part may move out of the sphere of its first place)
    mesh.onBeforeRender = function () {
      if (!objectAnims.on) return;
      this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, clip.matrix(frame));
      for (const c of this.children) c.matrixWorld.multiplyMatrices(this.matrixWorld, c.matrix);   // the red of the selection
    };
    // (editor/stillPicture.js) out of sight, it changes nothing in the picture; with the animations off it stands still, in the place it has in the model
    Object.defineProperty(mesh, 'steady', { get: () => !objectAnims.on });
    mesh.unseen = function (frustum) {
      if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
      const place = objectAnims.on ? MOVED.multiplyMatrices(this.parent.matrixWorld, clip.matrix(frame)) : this.matrixWorld;
      return !frustum.intersectsSphere(BALL.copy(this.geometry.boundingSphere).applyMatrix4(place));
    };
  }
}
