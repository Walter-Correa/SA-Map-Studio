// SPDX-License-Identifier: MPL-2.0
// What is seen of a shot in "Test in editor", as the game draws it (measured in it): the flash that is part of the model of each weapon, the smoke and the
// shell, the trace of the bullet through the air, what it throws up where it lands (by the surface), the blood and the stains it leaves on the ground.
import * as THREE from 'three';
import { Decal } from './groundDecal.js';
import { lightUniforms } from './gameLight.js';

const { saGain } = lightUniforms;          // the filter of the picture, over all of this too

const FLASH = 0.25, FULL = 350 / 255;                   // s a flash lasts, and how long it stays whole
const DIM = new Set([25]);                              // (the pump shotgun shows no flash)
const SMOKES = 0.2;                                     // s of smoke out of the barrel
const TRACES = 60, TRACE_LIFE = 0.3, WIDE = 0.01, FRONT = 0.7;   // the traces at the same time, s each one lasts, half of its width (m) and how much its front shows
const STAINS = 26, UNDER = 4;                           // the stains at the same time, and how far under the wound the ground may be (m)
const DRIP = 0.132, DRIPS = 3, SPARE = 8;                // s between the drops of who bleeds, for how long he does, and how many stains the drops leave to the others
const CLOSE = 25;                                       // m: what a blow throws up is not made farther than this
const SEEN = 60;                                        // m: farther than this what a bullet throws up is not made
// The shell of each weapon: how big, how far behind the end of the barrel it comes out (m) and its color
const SHELL = {
  28: [0.3, 0.2], 29: [0.3, 0.2], 32: [0.3, 0.2], 25: [0.45, 0.3, [0.6, 0.1, 0.1]], 26: [0.45, 0.3], 27: [0.45, 0.3, [0.6, 0.1, 0.1]], 30: [0.25, 0.65], 31: [0.25, 0.65], 33: [0.25, 0.65], 38: [0.25, 0.65],
};
const rnd = (a, b) => a + Math.random() * (b - a);
const AXIS = new THREE.Vector3(1, 0, 0), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), C = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), S = new THREE.Vector3();

export class ShotFx {
  // fx: world/gameFx.js; floor: FloorTris (world/groundDecal.js)
  constructor({ scene, camera, models, fx, floor }) {
    Object.assign(this, { scene, camera, models, fx, floor });
    this.t = 0; this.flashes = new Map(); this.traces = []; this.stains = []; this.idle = []; this.cut = new Map();
    const n = TRACES * 12, geo = this.geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.glow = new THREE.BufferAttribute(new Float32Array(n), 1);
    for (const [name, a] of [['position', this.pos], ['glow', this.glow]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
    this.lines = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { saGain }, vertexShader: 'attribute float glow; varying float vA; void main() { vA = glow; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform vec4 saGain; varying float vA; void main() { gl_FragColor = vec4( vec3( 1.0, 1.0, 0.5 ) * saGain.rgb * vA, vA ); }', transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    Object.assign(this.lines, { frustumCulled: false, renderOrder: 890, visible: false, raycast() { } });
    this.lines.userData.noPick = this.lines.userData.inGame = true;
    scene.add(this.lines);
    models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((l) => {
      const p = l.find(x => x.name.toLowerCase() === 'bloodpool_64');
      if (!p || this.gone) return;
      this.pool = models.makeTexture(p).texture;
      this.pool.colorSpace = THREE.NoColorSpace;
    }).catch(() => { });
  }

  // ------------------------------------------------------------- the weapon
  // weapon: its model in the hand; id: which one it is; out: the end of the barrel; dir: where it points; side: the way to his right (x, y); body: the node of who shoots
  shot(weapon, id, out, dir, side, body, quiet = false) {
    if (weapon && !DIM.has(id)) this.flash(weapon);
    if (id === 23 && quiet) return;
    if (body) { A.copy(out); body.worldToLocal(A); this.fx.play('gunsmoke', [A.x, A.y, A.z], { node: body, seconds: SMOKES }); }
    const [size, back, [r, g, b] = [0.5, 0.5, 0.5]] = SHELL[id] || [0.25, 0.2];
    this.fx.emit('prt_gunshell', out.x - dir[0] * back, out.y - dir[1] * back, out.z - dir[2] * back, side[0], side[1], rnd(0.5, 1.5), { size, r, g, b });
  }
  // The flash of the model of the weapon, turned at random round the barrel at each shot
  flash(weapon) {
    const id = weapon.userData.def?.id ?? weapon.userData.model, from = this.models.flashes.get(id);
    if (!from) return;
    let f = this.flashes.get(weapon);
    if (!f) {
      const mats = [from.material].flat().map(m => new THREE.ShaderMaterial({
        uniforms: { map: { value: m.map }, strong: { value: 1 }, saGain }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
        fragmentShader: 'uniform sampler2D map; uniform float strong; uniform vec4 saGain; varying vec2 vAt; void main() { gl_FragColor = texture2D( map, vAt ); gl_FragColor.a *= strong; gl_FragColor.rgb *= saGain.rgb * gl_FragColor.a; }', transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
      }));
      const mesh = new THREE.Mesh(from.geometry, mats);
      Object.assign(mesh, { name: 'flash', renderOrder: 889, matrixAutoUpdate: false, frustumCulled: false, raycast() { } });
      mesh.userData.noPick = mesh.userData.inGame = true;
      weapon.add(mesh);
      this.flashes.set(weapon, f = { mesh, mats, turn: 0, left: 0 });
    }
    f.turn += rnd(-2, 2) * Math.PI; f.left = FLASH;
    f.mesh.matrix.copy(from.userData.frame).multiply(M.makeRotationFromQuaternion(Q.setFromAxisAngle(AXIS, f.turn)));
    f.mesh.visible = true; f.mesh.updateMatrixWorld(true);
  }
  tickFlashes(dt) {
    for (const [weapon, f] of this.flashes) {
      if (!weapon.parent) { this.flashes.delete(weapon); f.mesh.removeFromParent(); f.mats.forEach(m => m.dispose()); continue; }
      if (!f.mesh.visible) continue;
      f.left -= dt;
      f.mesh.visible = f.left > 0;
      for (const m of f.mats) m.uniforms.strong.value = Math.min(1, FULL * f.left / FLASH);
    }
  }

  // ------------------------------------------------------------- the bullet in the air
  // From the barrel to where it lands: a piece of it, that its tail eats
  trace(x, y, z, dx, dy, dz, long) {
    if (long < 0.5) return;
    if (this.traces.length >= TRACES) this.traces.shift();
    const from = Math.random() * long, to = Math.min(long, from + rnd(2, 5)), n = this.traces.length;
    this.traces.push({ x, y, z, dx, dy, dz, from, to, born: this.t, life: TRACE_LIFE / (n > 10 ? 4 : n > 5 ? 2 : 1) });
  }
  tickTraces() {
    if (!this.traces.length) { this.lines.visible = false; return; }
    this.traces = this.traces.filter(q => this.t - q.born < q.life);
    this.camera.getWorldPosition(C);
    const P = this.pos.array, G = this.glow.array;
    let n = 0;
    const put = (p, side, k, a) => { P[n * 3] = p.x + S.x * side * k; P[n * 3 + 1] = p.y + S.y * side * k; P[n * 3 + 2] = p.z + S.z * side * k; G[n++] = a; };
    for (const q of this.traces) {
      const k = 1 - (this.t - q.born) / q.life, tail = q.to - (q.to - q.from) * k, w = WIDE * k, a = FRONT * k;
      A.set(q.x + q.dx * tail, q.y + q.dy * tail, q.z + q.dz * tail); B.set(q.x + q.dx * q.to, q.y + q.dy * q.to, q.z + q.dz * q.to);
      S.set(q.dx, q.dy, q.dz).cross(C.clone().sub(B)).normalize();
      for (const s of [-1, 1]) { put(A, 0, 0, 0); put(B, 0, 0, a); put(B, s, w, 0); put(A, 0, 0, 0); put(B, s, w, 0); put(A, s, w, 0); }
    }
    this.lines.visible = n > 0;
    this.geo.setDrawRange(0, n);
    for (const a of [this.pos, this.glow]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }

  // ------------------------------------------------------------- where it lands
  near(p) { return this.camera.getWorldPosition(C).distanceTo(p) < SEEN; }
  // h: { x, y, z, nx, ny, nz }; kind: BULLET_FX of data/surfinfo.dat; pellet: one of the many of a shotgun
  lands(h, kind, pellet = false) {
    if (kind === 'NONE' || !this.near(h)) return;
    const { fx } = this, { x, y, z, nx, ny, nz } = h;
    if (kind === 'WOOD') {
      for (let i = pellet ? 1 : 4; i > 0; i--) fx.emit('prt_blood', x, y, z, nx * 4 + rnd(-2, 2), ny * 4 + rnd(-2, 2), nz * 4 + rnd(-2, 2), { r: rnd(0.14, 0.25), g: rnd(0.12, 0.15), b: rnd(0.04, 0.07), size: rnd(0.7, 1) });
      return;
    }
    if (kind === 'SAND' || kind === 'DUST') {
      const [r, g, b] = kind === 'SAND' ? [0.81, 0.67, 0.57] : [0.6, 0.6, 0.6];
      for (let i = 0; i < 2; i++) fx.emit('prt_sand', x, y, z, nx * 0.3, ny * 0.3, nz * 0.3, { r, g, b, a: pellet ? 0.15 : 0.3, size: 0.4, life: 0.3 });
      return;
    }
    for (let i = pellet ? 2 : 8; i > 0; i--) {
      // (they do not come out all at once: a fan of them)
      const vx = nx * 3 + rnd(-1.2, 1.2), vy = ny * 3 + rnd(-1.2, 1.2), vz = nz * 3 + rnd(-1.2, 1.2), age = rnd(0.006, 0.05);
      fx.emit('prt_spark', x + vx * age, y + vy * age, z + vz * age, vx, vy, vz, { life: 0.8 });
    }
    fx.emit('prt_smokeii_3_expand', x, y, z, nx, ny, nz, { a: pellet ? 0.15 : 0.3, size: 0.4, life: 0.075 });
  }
  splash(x, y, z) { if (this.near(A.set(x, y, z))) this.fx.play('water_splash', [x, y, z]); }

  // ------------------------------------------------------------- the blood
  // Out of the wound at p, that way (to who hurt him); n: how much of it. Now and then a stain falls on the ground
  blood(p, dx, dy, dz, n) {
    if (!this.near(p)) return;
    for (let i = 0; i < n; i++) this.fx.emit('prt_blood', p.x, p.y, p.z, dx * 1.5 + rnd(-1, 1), dy * 1.5 + rnd(-1, 1), dz * 1.5 + rnd(-1, 1), { r: 0.75, g: 0, b: 0, size: rnd(0.7, 1), life: 0.8 });
    const k = Math.random();
    if (k < 0.3) this.stain(p.x + dx * 0.5 + rnd(-0.3, 0.3), p.y + dy * 0.5 + rnd(-0.3, 0.3), p.z, k < 0.13 ? 0.2 : 0.1, k < 0.13 ? rnd(8, 12) : rnd(2, 6));
  }
  // Who was cut leaves drops where he goes. who: { x, y, z }
  bleeds(who) { this.cut.set(who, { until: this.t + DRIPS, next: 0, x: who.x, y: who.y }); }
  tickDrops() {
    for (const [p, c] of this.cut) {
      if (this.t >= c.until) { this.cut.delete(p); continue; }
      if (this.t < c.next) continue;
      const goes = Math.hypot(p.x - c.x, p.y - c.y) > 0.03 || p.fall;
      c.next = this.t + DRIP; c.x = p.x; c.y = p.y;
      if (goes && this.stains.length < STAINS - SPARE && this.near(A.set(p.x, p.y, p.z))) this.stain(p.x + rnd(-0.45, 0.45), p.y + rnd(-0.45, 0.45), p.z + 0.3, rnd(0.15, 0.34), rnd(2, 6));
    }
  }
  // A blow on a vehicle or a wall. h: { x, y, z, nx, ny, nz }; saws: a chainsaw on a vehicle, which throws sparks
  punch(h, saws = false) {
    if (this.camera.getWorldPosition(C).distanceTo(A.set(h.x, h.y, h.z)) > CLOSE) return;
    const { x, y, z, nx = 0, ny = 0, nz = 0 } = h;
    for (const age of [0, 0.05]) this.fx.emit('prt_smokeii_3_expand', x + nx * age, y + ny * age, z + nz * age, nx, ny, nz, { a: 0.4, size: 0.1, life: 0.1 });
    if (saws) for (let i = 0; i < 32; i++) this.fx.emit('prt_spark', x, y, z, nx * 4 + rnd(-1.4, 1.4), ny * 4 + rnd(-1.4, 1.4), 3 + rnd(-1.4, 1.4), { life: 0.8 });
  }
  // On the ground under a place. half: half of its size (m); life: s; grows: s it takes to get to that size
  stain(x, y, z, half, life, grows = 0) {
    if (!this.pool) return;
    if (this.stains.length >= STAINS) this.end(this.stains.shift());
    this.stains.push({ x, y, z, half, life, grows, born: this.t, decal: null, tris: null, put: 0 });
  }
  end(s) { if (s.decal) { s.decal.hide(); this.idle.push(s.decal); s.decal = null; } }
  tickStains() {
    let done = false;
    for (const s of this.stains) {
      const age = this.t - s.born, k = s.grows ? Math.min(1, 0.15 + 0.85 * age / s.grows) : 1;
      if (age >= s.life) { this.end(s); s.over = done = true; continue; }
      s.tris ||= this.floor.around(s.x, s.y, s.z - UNDER, s.z + 0.2, s.half * 1.3);
      if (!s.tris) continue;
      s.decal ||= this.idle.pop() || new Decal(this.scene, null, { order: 1, max: 240, material: new THREE.ShaderMaterial({
        uniforms: { map: { value: this.pool }, strong: { value: 1 }, saGain }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
        fragmentShader: 'uniform sampler2D map; uniform float strong; uniform vec4 saGain; varying vec2 vAt; void main() { vec4 c = texture2D( map, vAt ); gl_FragColor = vec4( c.rgb * vec3( 0.784, 0.0, 0.0 ) * saGain.rgb * strong, c.a * strong ); }',
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      }) });
      if (s.put !== k && (k === 1 || k - s.put > 0.02)) { s.put = k; s.decal.put(s.tris, { x: s.x, y: s.y, ax: s.half * k, ay: 0, bx: 0, by: s.half * k }, 1); }
      s.decal.mat.uniforms.strong.value = Math.min(1, (s.life - age) / (s.life / 4));
    }
    if (done) this.stains = this.stains.filter(s => !s.over);
  }

  tick(dt) { this.t += dt; this.tickFlashes(dt); this.tickTraces(); if (this.cut.size) this.tickDrops(); if (this.stains.length) this.tickStains(); }
  dispose() {
    this.gone = true;
    this.lines.removeFromParent(); this.geo.dispose(); this.lines.material.dispose();
    for (const f of this.flashes.values()) { f.mesh.removeFromParent(); f.mats.forEach(m => m.dispose()); }
    for (const s of this.stains) this.end(s);
    for (const d of this.idle) d.dispose();
    this.flashes.clear(); this.stains.length = this.idle.length = this.traces.length = 0;
    this.pool?.dispose();
  }
}
