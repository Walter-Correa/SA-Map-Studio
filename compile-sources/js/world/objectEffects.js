// SPDX-License-Identifier: MPL-2.0
// The particle effects of the models (2D effects of the DFF) as the game makes them: fire, smoke, water, sparks... Where the particles are born, which way
// they go, their size, color and picture all come from the game's own file (models/effects.fxp), so an effect shows in the map where it shows in the game.
// Some are born away from the point of the object: the main flame of fire_bike, for instance, starts 30 cm ahead of it.
import * as THREE from 'three';
import { clockNow } from './clock.js';
import { lightUniforms } from './gameLight.js';

const MAX_PARTICLES = 6000, MAX_EFFECTS = 80;
const RAD = Math.PI / 180;

// ---------- The file of the game ----------
// name of the effect (lower case) -> { length, pause, once, far, emitters: [{ textures, blend, near, far, turn, at, born, life, look }] }
export function parseEffects(text) {
  const all = new Map();
  let fx = null, em = null, part = null, keys = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const cut = line.indexOf(':'), key = cut < 0 ? line : line.slice(0, cut), value = cut < 0 ? '' : line.slice(cut + 1).trim();
    if (key === 'FX_SYSTEM_DATA') { fx = { lengths: [], pause: 0, once: false, far: 100, emitters: [] }; em = part = keys = null; continue; }
    if (!fx) continue;
    if (key.startsWith('FX_PRIM_') && key !== 'FX_PRIM_BASE_DATA') { em = { textures: [], blend: [4, 5], near: 1e9, far: 1e9, turn: null, at: [0, 0, 0], parts: new Map() }; fx.emitters.push(em); part = keys = null; continue; }
    if (key.startsWith('FX_INFO_')) { part = { perParticle: true, v: {} }; em?.parts.set(key.slice(8).replace(/_DATA$/, ''), part); keys = null; continue; }
    if (key === 'LODSTART') { if (em) em.near = parseFloat(value); part = null; continue; }
    if (key === 'LODEND') { if (em) em.far = parseFloat(value); continue; }
    if (part) {
      if (key === 'TIMEMODEPRT') part.perParticle = value !== '0';
      else if (key === 'TIME') keys?.push([parseFloat(value), 0]);
      else if (key === 'VAL') { if (keys?.length) keys[keys.length - 1][1] = parseFloat(value); }
      else if (key !== 'LOOPED' && key !== 'NUM_KEYS' && !key.startsWith('FX_')) keys = part.v[key] = [];
    } else if (em) {
      if (/^TEXTURE\d?$/.test(key)) em.textures.push(value && value !== 'NULL' ? value.toLowerCase() : '');
      else if (key === 'SRCBLENDID') em.blend[0] = +value;
      else if (key === 'DSTBLENDID') em.blend[1] = +value;
      else if (key === 'MATRIX') {
        const m = value.split(/\s+/).map(Number);
        if (m.length >= 12 && m.every(Number.isFinite)) { em.turn = m.slice(0, 9); em.at = m.slice(9, 12); }
      }
    } else if (key === 'NAME') all.set(value.toLowerCase(), fx);
    else if (key === 'LENGTH') fx.lengths.push(parseFloat(value) || 0);
    else if (key === 'LOOPINTERVALMIN') fx.pause = parseFloat(value) || 0;
    else if (key === 'PLAYMODE') fx.once = value === '0';
    else if (key === 'CULLDIST') fx.far = parseFloat(value) || 100;
  }
  for (const f of all.values()) f.length = Math.max(0.05, f.lengths[0] || 1);
  return all;
}

// The value of a list of keys [time, value] at a time (between two keys, the part that is due)
function at(keys, t, otherwise = 0) {
  if (!keys || !keys.length) return otherwise;
  if (keys.length === 1 || t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t < t1) { const [t0, v0] = keys[i - 1]; return v0 + (v1 - v0) * (t - t0) / (t1 - t0 || 1); }
  }
  return keys[keys.length - 1][1];
}

// The chance of the particles (a fixed seed for the pictures of the catalog, see stillEffects)
let random = Math.random;
const rnd = (a = 0, b = 1) => a + (b - a) * random();
const rnd1 = () => random() * 2 - 1;

// ---------- One effect in the map ----------
const HERE = [0, 0, 0], STILL = new THREE.Matrix4();
const tmp = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), up2 = new THREE.Vector3(), origin = new THREE.Vector3();

// (single: one that plays once does not play again; idle: nothing new is born; drift: a speed all its particles start with; share: only this much of what is
// due is born; held: the time of the effect stays there, 0 to 1; only: just this emitter works. All for the test in the editor, world/gameFx.js)
export class Effect {
  constructor(def, name) {
    this.def = def;
    this.name = name;
    this.time = 0;
    this.lists = def.emitters.map(() => []);
    this.due = def.emitters.map(() => 0);
    this.rest = 0;                                              // seconds until an effect that plays once plays again
    this.wait = 0;                                              // pause between two turns of one that repeats
    this.count = 0;
    this.single = this.idle = false; this.drift = null; this.share = 1; this.held = this.only = null;
  }

  // spot: the point of the effect in its object; m: the matrix of the object; d: how far the camera is
  step(dt, spot, m, d, room) {
    const { def } = this;
    if (this.rest > 0) { this.rest -= dt; if (this.rest <= 0) { this.time = 0; this.due.fill(0); } }
    let on = !this.idle && this.rest <= 0 && this.wait <= 0;
    if (this.wait > 0) { this.wait -= dt; if (this.wait <= 0) this.time = 0; }
    if (on) {
      if (this.held === null) this.time += dt; else this.time = this.held * def.length * 0.999;
      if (this.time >= def.length) {
        if (def.once) { on = false; this.time = def.length; if (!this.count && !this.single) this.rest = 1.5; } // it would not be seen again: the editor repeats it
        else if (def.pause > 0 || def.lengths[1] > 0) this.wait = rnd(def.pause, Math.max(def.pause, def.lengths[1] || 0));
        else this.time %= def.length;
      }
    }
    origin.set(spot[0], spot[1], spot[2]).applyMatrix4(m);
    this.count = 0;
    def.emitters.forEach((em, i) => {
      const list = this.lists[i];
      for (let k = list.length - 1; k >= 0; k--) if (!this.move(em, list[k], dt)) { list[k] = list[list.length - 1]; list.pop(); }
      if (on && (this.only === null || this.only === i) && !em.parts.has('HEATHAZE')) {                     // the haze only bends what is behind it: there is nothing to draw
        const lod = em.far > em.near ? 1 - Math.min(1, Math.max(0, (d - em.near) / (em.far - em.near))) : d <= em.near ? 1 : 0;
        this.due[i] += at(em.parts.get('EMRATE')?.v.RATE, this.time, 10) * dt * lod * this.share;
        while (this.due[i] >= 1) { this.due[i]--; if (room > 0) { room--; list.push(this.born(em, spot, m)); } }
      }
      this.count += list.length;
    });
    return room;
  }

  born(em, spot, m) {
    const t = this.time, v = (part, key, otherwise) => at(em.parts.get(part)?.v[key], t, otherwise);
    const p = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, turn: 0, a: random(), b: random(), c: random(), spin: random(), from: null };
    p.life = Math.max(0.02, v('EMLIFE', 'LIFE', 1) + v('EMLIFE', 'BIAS', 0) * rnd1());
    p.turn = em.parts.has('EMROTATION') ? rnd(v('EMROTATION', 'ANGLEMIN', 0), v('EMROTATION', 'ANGLEMAX', 0)) * RAD : 0;
    // The place: in a box, or in or on a ball, around the point of the emitter
    tmp.set(0, 0, 0);
    if (em.parts.has('EMSIZE')) {
      const r = v('EMSIZE', 'RADIUS', 0);
      if (Math.abs(r) < 1e-4) tmp.set(rnd(v('EMSIZE', 'SIZEMINX'), v('EMSIZE', 'SIZEMAXX')), rnd(v('EMSIZE', 'SIZEMINY'), v('EMSIZE', 'SIZEMAXY')), rnd(v('EMSIZE', 'SIZEMINZ'), v('EMSIZE', 'SIZEMAXZ')));
      else { tmp.set(rnd1(), rnd1(), rnd1()).normalize().multiplyScalar(r < 0 ? -r : r * random()); }
    }
    tmp.x += v('EMPOS', 'X', 0); tmp.y += v('EMPOS', 'Y', 0); tmp.z += v('EMPOS', 'Z', 0);
    const turned = (q) => { const k = em.turn; if (k) q.set(q.x * k[0] + q.y * k[3] + q.z * k[6], q.x * k[1] + q.y * k[4] + q.z * k[7], q.x * k[2] + q.y * k[5] + q.z * k[8]); return q; };
    const away = v('EMDIR', 'DIRX', 0) > 10;                     // away from the point of the emitter
    dir.copy(tmp);
    turned(tmp).add(side.set(em.at[0] + spot[0], em.at[1] + spot[1], em.at[2] + spot[2])).applyMatrix4(m);
    p.x = tmp.x; p.y = tmp.y; p.z = tmp.z;
    // The way: inside a cone around the direction of the emitter
    const speed = v('EMSPEED', 'SPEED', 0) + v('EMSPEED', 'BIAS', 0) * rnd1();
    if (speed) {
      if (!away) dir.set(v('EMDIR', 'DIRX', 0), v('EMDIR', 'DIRY', 0), em.parts.has('EMDIR') ? v('EMDIR', 'DIRZ', 1) : 1);
      if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1);
      turned(dir).normalize();
      const open = rnd(v('EMANGLE', 'MIN', 0), v('EMANGLE', 'MAX', 0)) * RAD, round = random() * 2 * Math.PI;
      side.set(Math.abs(dir.z) < 0.9 ? 0 : 1, 0, Math.abs(dir.z) < 0.9 ? 1 : 0).cross(dir).normalize();
      up2.crossVectors(dir, side);
      dir.multiplyScalar(Math.cos(open)).addScaledVector(side, Math.sin(open) * Math.cos(round)).addScaledVector(up2, Math.sin(open) * Math.sin(round));
      dir.transformDirection(m).multiplyScalar(speed);
      p.vx = dir.x; p.vy = dir.y; p.vz = dir.z;
    }
    if (em.parts.has('ATTRACTPT')) p.from = [origin.x, origin.y, origin.z];
    if (this.drift) { p.vx += this.drift[0]; p.vy += this.drift[1]; p.vz += this.drift[2]; }
    return p;
  }
  // One more particle of its first emitter, there and going that way, as the game makes the smoke of a tyre or a spark. k: { r, g, b, a, size, life }, how much
  // of its own color, size and life it has
  one(x, y, z, vx, vy, vz, k) {
    const p = this.born(this.def.emitters[0], HERE, STILL);
    p.x += x; p.y += y; p.z += z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = Math.max(0.02, p.life * (k.life ?? 1)); p.k = k; if (k.turn !== undefined) p.turn = k.turn;
    this.lists[0].push(p);
  }

  // false when its life is over
  move(em, p, dt) {
    p.age += dt;
    if (p.age >= p.life) return false;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const own = p.age / p.life, all = this.time / this.def.length;
    for (const [kind, part] of em.parts) {
      const t = part.perParticle ? own : all, v = part.v;
      if (kind === 'FORCE') { p.vx += at(v.FORCEX, t) * dt; p.vy += at(v.FORCEY, t) * dt; p.vz += at(v.FORCEZ, t) * dt; }   // in the axes of the world
      else if (kind === 'FRICTION') { const f = at(v.FRICTION, t, 1) ** (dt * 50); p.vx *= f; p.vy *= f; p.vz *= f; }
      else if (kind === 'JITTER') {
        tmp.set(rnd1(), rnd1(), rnd1()).normalize().multiplyScalar(at(v.JITTERFACTOR, t) * dt);
        p.x += tmp.x; p.y += tmp.y; p.z += tmp.z;
      } else if (kind === 'NOISE') {
        const speed = Math.hypot(p.vx, p.vy, p.vz);
        tmp.set(rnd1(), rnd1(), rnd1()).normalize().multiplyScalar(at(v.NOISE, t) * dt);
        tmp.x += p.vx; tmp.y += p.vy; tmp.z += p.vz;
        tmp.setLength(speed);
        p.vx = tmp.x; p.vy = tmp.y; p.vz = tmp.z;
      } else if (kind === 'ATTRACTPT' && p.from) {
        tmp.set(p.from[0] - p.x, p.from[1] - p.y, p.from[2] - p.z);
        if (tmp.length() > 0.1) { tmp.setLength(at(v.FORCE, t) * dt); p.vx += tmp.x; p.vy += tmp.y; p.vz += tmp.z; }
      } else if (kind === 'ROTSPEED') {
        const cw = at(v.MAXCW, t), ccw = at(v.MAXCCW, t), cw0 = at(v.MINCW, t), ccw0 = at(v.MINCCW, t);
        const right = cw || cw0, left = ccw || ccw0;
        if (right && (!left || p.spin < 0.5)) p.turn += (cw0 + (cw - cw0) * (left ? p.spin * 2 : p.spin)) * RAD * dt;
        else if (left) p.turn -= (ccw0 + (ccw - ccw0) * (right ? p.spin * 2 - 1 : p.spin)) * RAD * dt;
      }
    }
    if (p.k?.float !== undefined) { p.z = p.k.float; p.vz = 0; }                // (on the water: FX_INFO_FLOAT_DATA)
    return true;
  }
}

// ---------- How the particles look ----------
const VERT = `
attribute vec4 tint;
varying vec2 vAt;
varying vec4 vTint;
void main() { vAt = uv; vTint = tint; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
// (the filter of the picture is over them too, and what does not shine by itself is darker at night: world/gameLight.js)
const DIM = 0.6;
const FRAG = `
uniform sampler2D picture;
uniform vec4 saLight;
uniform vec4 saGain;
uniform float dim, own;
varying vec2 vAt;
varying vec4 vTint;
void main() { gl_FragColor = texture2D(picture, vAt) * vTint; gl_FragColor.rgb *= saGain.rgb * (1.0 - dim * saLight.w) * mix(1.0, gl_FragColor.a, own); }`;
// The way of mixing with what is behind, by the number in the file
const FACTORS = [THREE.ZeroFactor, THREE.OneFactor, THREE.SrcColorFactor, THREE.OneMinusSrcColorFactor, THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor,
  THREE.DstAlphaFactor, THREE.OneMinusDstAlphaFactor, THREE.DstColorFactor, THREE.OneMinusDstColorFactor];

// ---------- The files of the game, read once for the map and for the pictures of the catalog ----------
const loaded = new WeakMap();
export function effectFiles(models) {
  let files = loaded.get(models);
  if (!files) {
    files = (async () => {
      const [text, list] = await Promise.all([models.gd.fs.text('models/effects.fxp'), models.pool.run('txd', { img: 'models/effectsPC.txd', offset: 0, size: 0 })]);
      const pictures = new Map();
      for (const t of list) {
        const { texture } = models.makeTexture(t);
        texture.colorSpace = THREE.NoColorSpace;                // mixed as the game does, with the values of the file
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        pictures.set(t.name.toLowerCase(), texture);
      }
      const names = parseEffects(text);
      return names.size && pictures.size ? { names, pictures } : null;
    })().catch(() => null);                                     // without them, the effects keep the plain cloud of their marker
    loaded.set(models, files);
  }
  return files;
}

// ---------- Drawing the particles ----------
// Four corners for each one, facing the camera, lying flat or along its way. seeThrough: for a picture with nothing behind
// (the catalog), where the particles must also leave how much they cover
export function painter(pictures, max, seeThrough = false) {
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3), uv = new THREE.BufferAttribute(new Float32Array(max * 8), 2);
  const tint = new THREE.BufferAttribute(new Float32Array(max * 16), 4), index = new Uint16Array(max * 6);
  for (const [name, a] of [['position', pos], ['uv', uv], ['tint', tint]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
  for (let i = 0, v = 0; i < index.length; i += 6, v += 4) index.set([v, v + 1, v + 2, v, v + 2, v + 3], i);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  const mats = [], matOf = new Map();
  const mesh = new THREE.Mesh(geo, mats);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.noPick = true;
  // (editor/stillPicture.js) with none of the particles in front of the camera, they change nothing in the picture
  const room = new THREE.Box3(), spot = new THREE.Vector3();
  const space = (target) => { target.makeEmpty(); for (let i = 0; i < count * 4; i++) target.expandByPoint(spot.fromBufferAttribute(pos, i)); return target; };
  mesh.unseen = (frustum) => !frustum.intersectsBox(space(room));

  const material = (picture, blend, lit) => {
    const key = picture + '|' + blend + '|' + lit;
    let i = matOf.get(key);
    if (i === undefined) {
      const t = pictures.get(picture);
      if (!t) return -1;
      i = mats.length;
      // (times its opacity by now, own: a color above white must not be cut before it is mixed)
      const own = blend[0] === 4 || !FACTORS[blend[0]];
      mats.push(new THREE.ShaderMaterial({
        uniforms: { picture: { value: t }, dim: { value: lit ? 0 : DIM }, own: { value: own ? 1 : 0 }, ...lightUniforms }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: own ? THREE.OneFactor : FACTORS[blend[0]], blendDst: FACTORS[blend[1]] ?? THREE.OneMinusSrcAlphaFactor,
        // in the map its picture stays opaque; in the catalog the cover adds up, so a flame on nothing is still seen
        blendSrcAlpha: seeThrough ? THREE.OneFactor : THREE.ZeroFactor, blendDstAlpha: seeThrough ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
      }));
      matOf.set(key, i);
    }
    return i;
  };

  const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3(), cam = new THREE.Vector3();
  const r = new THREE.Vector3(), u = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
  let count = 0, cover = 0;
  const corner = (k, x, y, s, t, c) => {
    pos.setXYZ(k, p.x + r.x * x + u.x * y, p.y + r.y * x + u.y * y, p.z + r.z * x + u.z * y);
    uv.setXY(k, s, t);
    tint.setXYZW(k, c[0], c[1], c[2], c[3]);
  };
  const color = [1, 1, 1, 1], RGB = ['RED', 'GREEN', 'BLUE'], RGB_MIN = RGB.map(k => k + 'MIN'), RGB_MAX = RGB.map(k => k + 'MAX');
  const put = (fx, em, q) => {
    const own = q.age / q.life, all = fx.time / fx.def.length;
    const val = (part, key, otherwise) => at(part.v[key], part.perParticle ? own : all, otherwise);
    p.set(q.x, q.y, q.z);
    const parts = em.parts;
    // Size (the whole width and height) and how it varies from one particle to another
    let w = 0.1, h = 0.1;
    const size = parts.get('SIZE');
    if (size) { w = val(size, 'SIZEX') + val(size, 'SIZEXBIAS') * (q.a - 0.5); h = val(size, 'SIZEY') + val(size, 'SIZEYBIAS') * (q.b - 0.5); }
    // Which part of the picture is on each side of the point
    let top = 0.5, bottom = -0.5, left = 0.5, rightOf = -0.5;
    const rect = parts.get('SPRITERECT');
    if (rect) { top = val(rect, 'TOP'); bottom = val(rect, 'BOTTOM'); left = val(rect, 'LEFT'); rightOf = val(rect, 'RIGHT'); }
    color[0] = color[1] = color[2] = color[3] = 1;
    const tone = parts.get('COLOUR') || parts.get('COLOURBRIGHT') || parts.get('COLOURRANGE');
    if (tone) {
      if (tone.v.RED) {
        const more = tone.v.BIAS ? val(tone, 'BIAS') * (q.a * 2 - 1) : 0;
        for (let i = 0; i < 3; i++) color[i] = Math.min(255, Math.max(0, val(tone, RGB[i]) + more)) / 255;
      } else for (let i = 0; i < 3; i++) { const a = val(tone, RGB_MIN[i], 255), b = val(tone, RGB_MAX[i], 255); color[i] = (a + (b - a) * (i ? i > 1 ? q.c : q.b : q.a)) / 255; }
      color[3] = val(tone, 'ALPHA', 255) / 255;
    }
    const mine = q.k;
    if (mine) { color[0] *= mine.r ?? 1; color[1] *= mine.g ?? 1; color[2] *= mine.b ?? 1; color[3] *= mine.a ?? 1; w *= mine.size ?? 1; h *= mine.size ?? 1; }
    if (color[3] <= 0.003) return;
    cover += Math.abs(w * h) * color[3] * Math.max(color[0], color[1], color[2]);
    // Facing the camera, lying flat or along its way
    r.copy(right).negate(); u.copy(up); n.copy(back);
    const flat = parts.get('FLAT'), way = parts.get('DIR'), trail = parts.get('TRAIL');
    if (flat) { r.set(val(flat, 'RX'), val(flat, 'RY'), val(flat, 'RZ')); u.set(val(flat, 'UX'), val(flat, 'UY'), val(flat, 'UZ')); n.set(val(flat, 'AX'), val(flat, 'AY'), val(flat, 'AZ')); }
    else if (way || trail) {
      if (way) u.set(val(way, 'X'), val(way, 'Y'), val(way, 'Z')); else u.set(0, 0, 0);
      if (u.lengthSq() < 1e-6) u.set(q.vx, q.vy, q.vz);
      const len = u.length();
      if (len < 1e-6) u.set(0, 0, 1); else u.multiplyScalar(1 / len);
      n.copy(p).sub(cam).normalize();
      r.crossVectors(n, u);
      n.crossVectors(r, u);
      if (trail) { top = len * val(trail, 'TRAILTIME'); bottom = 0; }
    }
    if (q.turn) { r.applyAxisAngle(n, q.turn); u.applyAxisAngle(n, q.turn); }
    let picture = em.textures[0];
    const anim = parts.get('ANIMTEX');
    if (anim) picture = em.textures[Math.round(val(anim, 'TEXID', 1)) - 1] || picture;
    const mat = material(picture, em.blend, parts.has('SELFLIT'));
    if (mat < 0 || count >= max) return;
    const k = count * 4;
    corner(k, left * w, top * h, 0, 0, color);
    corner(k + 1, rightOf * w, top * h, 1, 0, color);
    corner(k + 2, rightOf * w, bottom * h, 1, 1, color);
    corner(k + 3, left * w, bottom * h, 0, 1, color);
    const g = geo.groups[geo.groups.length - 1];
    if (g && g.materialIndex === mat) g.count += 6; else geo.addGroup(count * 6, 6, mat);
    count++;
  };

  return {
    mesh,
    get count() { return count; },
    // how much the particles show: their size, how opaque and how bright they are
    get cover() { return cover; },
    // the camera the particles will face (its matrix up to date)
    begin(camera) { camera.getWorldPosition(cam); camera.matrixWorld.extractBasis(right, up, back); count = cover = 0; geo.clearGroups(); },
    // every living particle of an effect
    effect(fx) { fx.def.emitters.forEach((em, i) => { for (const q of fx.lists[i]) put(fx, em, q); }); },
    end() {
      mesh.visible = count > 0;
      if (count) for (const a of [pos, uv, tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, count * 4 * a.itemSize); a.needsUpdate = true; }
    },
    // the space the drawn particles take
    dispose() { mesh.removeFromParent(); geo.dispose(); for (const m of mats) m.dispose(); },
    box: space,
  };
}

// ---------- The map ----------
export function startObjectEffects(vp, models, streamer, ed) {
  const state = { on: true, ready: false, names: null };
  let paint = null;
  effectFiles(models).then(files => {
    if (!files) return;
    state.names = files.names;
    paint = painter(files.pictures, MAX_PARTICLES);
    paint.mesh.renderOrder = 890;                               // after the map and its glass, before the lights and the marks of the editor
    paint.mesh.visible = false;
    paint.mesh.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
    vp.scene.add(paint.mesh);
    state.ready = true;
  });

  // The effects around the camera, a few times a second
  let near = [], nextLook = 0, last = 0;
  const live = new Map(), cleared = new WeakMap(), cam = new THREE.Vector3(), p = new THREE.Vector3();
  const look = () => {
    const found = [];
    const add = (obj, id) => {
      const list = models.effects.get(id);
      if (!list) return;
      // The plain cloud of a marker gives way to the effect itself
      const first = obj.children[0];
      let mark = cleared.get(obj);
      if (first && mark?.first !== first) {
        cleared.set(obj, mark = { first, emitter: false });
        obj.traverse(o => { if (o.userData.plainCloud !== undefined) { mark.emitter = true; if (state.names.has(o.userData.plainCloud)) o.visible = false; } });
      }
      if (!state.on && !mark?.emitter) return;                  // with the animations off, only the emitters, which are nothing but their effect
      for (let i = 0; i < list.length; i++) {
        const def = state.names.get(list[i].name.toLowerCase());
        if (!def) continue;
        const d = p.set(...list[i].at).applyMatrix4(obj.matrixWorld).distanceTo(cam);
        if (d < def.far) found.push({ obj, i, d, def, at: list[i].at, name: list[i].name });
      }
    };
    for (const o of streamer.shown.values()) add(o, o.userData.instance.id);
    for (const n of ed.nodes.values()) if (n.userData.kind === 'objects' && n.visible && n.parent) add(n, n.userData.model);
    const placing = ed.placing;                                 // the piece that follows the pointer, before it is put down
    if (placing?.ready && placing.ghost.parent) add(placing.ghost, placing.model);
    found.sort((a, b) => a.d - b.d);
    near = found.slice(0, MAX_EFFECTS);
    const keep = new Set(near.map(x => x.obj));
    for (const o of live.keys()) if (!keep.has(o)) live.delete(o);
    for (const x of near) {
      let mine = live.get(x.obj);
      if (!mine) live.set(x.obj, mine = []);
      if (!mine[x.i] || mine[x.i].def !== x.def) {
        const fx = mine[x.i] = new Effect(x.def, x.name);
        if (!x.def.once) for (let t = 0; t < 1.5; t += 0.05) fx.step(0.05, x.at, x.obj.matrixWorld, x.d, 60);   // already burning when it comes into view
      }
      x.fx = mine[x.i];
    }
    near.reverse();                                             // drawn from the farthest to the nearest
  };

  vp.onFrame(() => {
    if (!state.ready) return;
    const now = clockNow(), dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    vp.camera.getWorldPosition(cam);
    if (now >= nextLook) { nextLook = now + 250; look(); }
    if (!near.length) { paint.mesh.visible = false; return; }
    let room = MAX_PARTICLES - paint.count;
    paint.begin(vp.camera);
    for (const x of near) {
      if (!x.obj.parent) continue;
      x.d = p.set(...x.at).applyMatrix4(x.obj.matrixWorld).distanceTo(cam);
      room = x.fx.step(dt, x.at, x.obj.matrixWorld, x.d, room);
      paint.effect(x.fx);
    }
    paint.end();
  });
  state.live = live;
  return state;
}

// ---------- Where an effect is ----------
// The middle of the places where the particles of an effect are born, in the coordinates of its point (the flames of
// fire_bike are born up to 30 cm to one side of it). Null when the effect is not known
export function birthCenter(files, name) {
  const def = files?.names.get(String(name || '').toLowerCase());
  if (!def) return null;
  const box = new THREE.Box3(), q = new THREE.Vector3();
  for (const em of def.emitters) {
    if (em.parts.has('HEATHAZE') || !em.textures.some(Boolean)) continue;   // nothing of it is drawn
    const v = (part, key) => at(em.parts.get(part)?.v[key], 0, 0);
    let lo = [0, 0, 0], hi = [0, 0, 0];
    if (em.parts.has('EMSIZE') && Math.abs(v('EMSIZE', 'RADIUS')) < 1e-4) {
      lo = ['X', 'Y', 'Z'].map(a => v('EMSIZE', 'SIZEMIN' + a)); hi = ['X', 'Y', 'Z'].map(a => v('EMSIZE', 'SIZEMAX' + a));
    }
    const shift = [v('EMPOS', 'X'), v('EMPOS', 'Y'), v('EMPOS', 'Z')], k = em.turn;
    for (let c = 0; c < 8; c++) {
      q.set((c & 1 ? hi : lo)[0] + shift[0], (c & 2 ? hi : lo)[1] + shift[1], (c & 4 ? hi : lo)[2] + shift[2]);
      if (k) q.set(q.x * k[0] + q.y * k[3] + q.z * k[6], q.x * k[1] + q.y * k[4] + q.z * k[7], q.x * k[2] + q.y * k[5] + q.z * k[8]);
      box.expandByPoint(q.set(q.x + em.at[0], q.y + em.at[1], q.z + em.at[2]));
    }
  }
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}

// ---------- The pictures of the catalog ----------
// The effects known in the file of the game, each { def, at, m }
const stills = new WeakMap(), ROOM = 3000, NO_TURN = new THREE.Matrix4();
const known = (files, list) => (list || []).map(e => ({ def: files?.names.get(String(e.name).toLowerCase()), at: e.at, m: e.m || NO_TURN })).filter(e => e.def);
// The camera of the thumbnails, looking at the middle of the model
function thumbEye() {
  const eye = new THREE.PerspectiveCamera();
  eye.position.set(0.75, -1.0, 0.65).multiplyScalar(30);
  eye.up.set(0, 0, 1);
  eye.lookAt(0, 0, 0);
  eye.updateMatrixWorld();
  return eye;
}
// The effects (each { def, at, m }) run with a fixed chance up to the moment they show most, seen by eye. Null when nothing of them is seen
function atTheirMost(list, paint, eye) {
  const DT = 0.05;
  // one that plays once is seen while it is still being made (an explosion with its fire); the others once they are going
  const steps = list.every(e => e.def.once) ? Math.min(60, Math.ceil(Math.max(...list.map(e => e.def.length)) / DT) + 1) : 60;
  const run = (upTo, measure) => {
    let seed = 20261203;
    random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    try {
      const all = list.map(e => ({ ...e, fx: new Effect(e.def, '') }));
      let alive = 0, most = 0, best = 0;
      for (let s = 1; s <= upTo; s++) {
        let room = ROOM - alive;
        alive = 0;
        for (const e of all) { room = e.fx.step(DT, e.at, e.m, 0, room); alive += e.fx.count; }
        if (!measure) continue;
        paint.begin(eye);
        for (const e of all) paint.effect(e.fx);
        if (paint.cover > most) { most = paint.cover; best = s; }
      }
      return { all, best };
    } finally { random = Math.random; }
  };
  const best = run(steps, true).best;
  return best ? run(best, false).all : null;
}

// The effects of a model (models.effects) at the moment they show most, in the model's own coordinates. The chance comes from a
// fixed seed, so the picture is always the same. Null when none of them is known or nothing of them is seen.
// draw(camera) turns the particles to that camera (its matrix up to date) and returns the space they take; mesh is what is
// drawn. There is one mesh for all of them: draw one picture at a time.
export function stillEffects(files, list) {
  const mine = known(files, list);
  if (!mine.length) return null;
  let paint = stills.get(files);
  if (!paint) stills.set(files, paint = painter(files.pictures, ROOM, true));
  const all = atTheirMost(mine, paint, thumbEye());
  if (!all) return null;
  const box = new THREE.Box3();
  return {
    mesh: paint.mesh,
    draw(camera) { paint.begin(camera); for (const e of all) paint.effect(e.fx); paint.end(); return paint.box(box); },
  };
}

// ---------- The turning picture of the catalog ----------
// The effects going on as in the map, for the hover preview (spinPreview.js). list: as in models.effects, each with m, the
// matrix of its object in the picture (none: in the model's own coordinates). They start at the moment of the still picture
// and box is the space they take then, seen from the side of the thumbnails. step(dt, camera) moves them on and turns
// them to that camera (its matrix up to date). Null when none of them is known or nothing of them is seen.
// There is one mesh for all of them: one turning picture at a time.
const turning = new WeakMap();
export function liveEffects(files, list) {
  const mine = known(files, list);
  if (!mine.length) return null;
  let paint = turning.get(files);
  if (!paint) turning.set(files, paint = painter(files.pictures, ROOM));
  const eye = thumbEye();
  const all = atTheirMost(mine, paint, eye);
  if (!all) return null;
  paint.begin(eye);
  for (const e of all) paint.effect(e.fx);
  const box = paint.box(new THREE.Box3());
  let alive = all.reduce((n, e) => n + e.fx.count, 0);
  return {
    mesh: paint.mesh,
    box,
    step(dt, camera) {
      let room = ROOM - alive;
      alive = 0;
      for (const e of all) { room = e.fx.step(dt, e.at, e.m, 0, room); alive += e.fx.count; }
      paint.begin(camera);
      for (const e of all) paint.effect(e.fx);
      paint.end();
    },
  };
}
