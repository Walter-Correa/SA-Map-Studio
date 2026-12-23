// SPDX-License-Identifier: MPL-2.0
// What the game does with its own effects while someone plays, for "Test in editor": the smoke of the tyres, the sparks, the dust and the water the wheels
// throw, fire, explosions (all of models/effects.fxp, drawn by world/objectEffects.js) and the marks the tyres leave on the ground. Made when the test
// starts and gone with it; everything has a limit, so a long test costs the same as a short one.
import * as THREE from 'three';
import { Effect, effectFiles, painter } from './objectEffects.js';

const MAX = 2600;                       // particles at the same time
const MARKS = 1400;                     // pieces of tyre mark at the same time: the oldest ones go first
const MARK_LIFE = 25, MARK_FADE = 6;    // s
const MARK_LONG = 0.45;                 // m between two points of a mark
// The color of a mark on each kind of ground, and how strong it is
const MARK = { DEFAULT: [0, 0, 0, 0.62], SANDY: [0.36, 0.29, 0.2, 0.55], MUDDY: [0.24, 0.17, 0.1, 0.6] };
const M = new THREE.Matrix4();

export class GameFx {
  constructor(vp, models) {
    this.vp = vp;
    this.list = [];                      // what is playing: { fx, at, node, until }
    this.kinds = new Map();              // effects that only get particles one by one (emit)
    this.time = 0;
    effectFiles(models).then((files) => {
      if (!files || this.gone) return;
      this.names = files.names;
      this.paint = painter(files.pictures, MAX);
      Object.assign(this.paint.mesh, { renderOrder: 891, visible: false });
      this.paint.mesh.userData.inGame = true;
      vp.scene.add(this.paint.mesh);
    });
    this.makeMarks(models);
  }
  has(name) { return !!this.names?.has(name); }

  // An effect of the game at a place (at: x, y, z) of the world or of a node, turned as it is. seconds: when nothing new is born any more (none: at the end of the
  // effect, or never for one that repeats). null when it is not known or it is too far
  play(name, at, { node = null, seconds = Infinity, turn = null } = {}) {
    const def = this.names?.get(name);
    if (!def || this.list.length > 60) return null;
    const fx = new Effect(def, name), one = { fx, at, node, turn, until: this.time + seconds };
    fx.single = true;
    this.list.push(one);
    return one;
  }
  stop(one) { if (one) one.fx.idle = true; }
  kill(one) { const i = this.list.indexOf(one); if (i >= 0) this.list.splice(i, 1); }

  // One particle of an effect: where, which way (m/s) and how much of its own color, size and life (see Effect.one)
  emit(name, x, y, z, vx, vy, vz, k) {
    if (!this.paint || this.alive > MAX - 60) return;
    let fx = this.kinds.get(name);
    if (!fx) {
      const def = this.names.get(name);
      if (!def) return;
      this.kinds.set(name, fx = new Effect(def, name));
      fx.idle = true;
    }
    fx.one(x, y, z, vx, vy, vz, k);
  }

  tick(dt) {
    this.time += dt;
    this.tickMarks();
    const paint = this.paint;
    if (!paint) return;
    const cam = this.vp.camera.position, t = Math.min(0.05, dt);
    let room = MAX, any = false;
    this.alive = 0;
    paint.begin(this.vp.camera);
    for (const fx of this.kinds.values()) { fx.step(t, [0, 0, 0], M.identity(), 0, 0); this.alive += fx.count; if (fx.count) { any = true; paint.effect(fx); } }
    room -= this.alive;
    this.list = this.list.filter((q) => {
      const { fx, at, node } = q;
      if (this.time > q.until || (node && !node.parent)) fx.idle = true;
      const m = node ? node.matrixWorld : q.turn || M.identity(), p = P.set(at[0], at[1], at[2]).applyMatrix4(m), d = p.distanceTo(cam);
      if (d < fx.def.far * 1.5) { room = fx.step(t, at, m, d * 0.6, room); paint.effect(fx); any = true; this.alive += fx.count; } else if (!fx.idle) fx.time += t;
      return fx.count > 0 || !(fx.idle || (fx.def.once && fx.time >= fx.def.length));
    });
    if (any) paint.end(); else paint.mesh.visible = false;
  }

  // ---- the marks of the tyres: a ribbon that follows each wheel that slides
  makeMarks(models) {
    const geo = new THREE.BufferGeometry(), index = new Uint16Array(MARKS * 6);
    this.mPos = new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3); this.mTint = new THREE.BufferAttribute(new Float32Array(MARKS * 16), 4);
    const uv = new Float32Array(MARKS * 8);
    for (let i = 0; i < MARKS; i++) { uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6); }
    for (const a of [this.mPos, this.mTint]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.mPos); geo.setAttribute('color', this.mTint); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    // (its own shader: a basic material with four numbers a color takes the light of the map, world/gameLight.js)
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null } }, vertexShader: 'attribute vec4 color; varying vec4 vC; varying vec2 vAt; void main() { vC = color; vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D map; varying vec4 vC; varying vec2 vAt; void main() { gl_FragColor = texture2D( map, vAt ) * vC; }', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, side: THREE.DoubleSide });
    this.marks = new THREE.Mesh(geo, mat);
    Object.assign(this.marks, { frustumCulled: false, renderOrder: 2, visible: false, raycast() { } });
    this.marks.userData.noPick = this.marks.userData.inGame = true;
    this.vp.scene.add(this.marks);
    this.born = new Float64Array(MARKS).fill(-1e9); this.strong = new Float32Array(MARKS);
    this.next = 0; this.used = 0; this.ends = new Map(); this.markAt = 0;
    models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((list) => {
      const t = list.find(x => x.name === 'particleskid');
      if (!t || this.gone) return;
      this.skid = models.makeTexture(t).texture;
      this.skid.wrapT = THREE.RepeatWrapping;
      mat.uniforms.map.value = this.skid;
    }).catch(() => { });
  }
  // The wheel `key` slides there (the point it touches and the way out of the ground); wide: m; kind: of data/surfinfo.dat; k: how strong
  mark(key, x, y, z, nx, ny, nz, wide, kind, k = 1) {
    const e = this.ends.get(key), z1 = z + 0.012;
    if (!e || this.time - e.t > 0.25) { this.ends.set(key, { x, y, z: z1, t: this.time, a: null }); return; }
    e.t = this.time;
    const dx = x - e.x, dy = y - e.y, dz = z1 - e.z, l = Math.hypot(dx, dy, dz);
    if (l < MARK_LONG) return;
    if (l > 4) { Object.assign(e, { x, y, z: z1, a: null }); return; }
    // (across: the way it goes by the way out of the ground)
    let ax = dy * nz - dz * ny, ay = dz * nx - dx * nz, az = dx * ny - dy * nx;
    const al = Math.hypot(ax, ay, az) || 1, w = wide / 2 / al;
    ax *= w; ay *= w; az *= w;
    const a = e.a || [e.x - ax, e.y - ay, e.z - az, e.x + ax, e.y + ay, e.z + az], b = [x - ax, y - ay, z1 - az, x + ax, y + ay, z1 + az], i = this.next, c = MARK[kind] || MARK.DEFAULT;
    this.mPos.array.set(a, i * 12); this.mPos.array.set(b, i * 12 + 6);
    for (let v = 0; v < 4; v++) this.mTint.array.set([c[0], c[1], c[2], c[3] * k], (i * 4 + v) * 4);
    this.born[i] = this.time; this.strong[i] = c[3] * k;
    this.mPos.addUpdateRange(i * 12, 12); this.mPos.needsUpdate = true;
    this.mTint.addUpdateRange(i * 16, 16); this.mTint.needsUpdate = true;
    this.next = (i + 1) % MARKS; this.used = Math.max(this.used, i + 1);
    Object.assign(e, { x, y, z: z1, a: b });
    this.marks.geometry.setDrawRange(0, this.used * 6);
    this.marks.visible = true;
  }
  tickMarks() {
    if (!this.used || this.time < this.markAt) return;
    this.markAt = this.time + 0.25;
    let alive = false;
    for (let i = 0; i < this.used; i++) {
      const age = this.time - this.born[i];
      if (age > MARK_LIFE + 1) continue;
      alive = true;
      if (age < MARK_LIFE - MARK_FADE) continue;
      const k = Math.max(0, (MARK_LIFE - age) / MARK_FADE) * this.strong[i];
      for (let v = 0; v < 4; v++) this.mTint.array[(i * 4 + v) * 4 + 3] = k;
      this.mTint.addUpdateRange(i * 16, 16); this.mTint.needsUpdate = true;
    }
    if (!alive) { this.marks.visible = false; this.used = this.next = 0; }
    for (const [k, e] of this.ends) if (this.time - e.t > 1) this.ends.delete(k);
  }

  dispose() {
    this.gone = true;
    this.paint?.dispose();
    this.marks.removeFromParent(); this.marks.geometry.dispose(); this.marks.material.dispose();
    this.skid?.dispose();
    this.list.length = 0; this.kinds.clear();
  }
}
const P = new THREE.Vector3();
