// SPDX-License-Identifier: MPL-2.0
// The lights of the vehicles in "Test in editor", as in the game: on by night, in the rain and in the fog; the lamps of the model lit up, their glow (bigger the
// more it looks at the camera), the beam seen from the side, the light on the road ahead, the red ones behind that get stronger with the brake, and the
// flashing ones of who has a siren. Only of vehicles with somebody inside, as in the game.
import * as THREE from 'three';
import { app } from './common.js';
import { Decal } from '../world/groundDecal.js';

const GLOOMY = new Set([8, 9, 16]);     // the weathers of the game with rain or fog
const LAMPS = 8;                        // vehicles with lights at the same time, at most
const POOLS = 4;                        // of them, with the light on the road
const SEEN = 150, POOL_SEEN = 60;       // m
const POOL = 45 / 255;                  // how strong the light on the road is
const LONG = 3;                         // m of a beam
const GLOW = 0.5;
const P = new THREE.Vector3(), C = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), S = new THREE.Vector3();
const BEAM = [0, 1, 4, 1, 3, 4, 2, 3, 4, 0, 2, 4];

export class WalkLights {
  // hooks: { cars, floor (world/groundDecal.js FloorTris), others() (vehicles that somebody else drives: [{ uid, node, item, brake }]), siren(c) }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.lit = new Map();               // uid -> { node, list: [{ o, m }] } the lamps of the model that are on
    this.onMats = new Map(); this.pools = []; this.t = 0; this.seen = new Set();
    const geo = this.geo = new THREE.BufferGeometry(), n = LAMPS * 4 * BEAM.length;
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.tint = new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4);
    for (const [name, a] of [['position', this.pos], ['color', this.tint]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
    // (its own small material: a basic one with four numbers a color would take the light of the map: world/gameLight.js)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'attribute vec4 color; varying float vA; void main() { vA = color.a; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4( vec3( vA ), 1.0 ); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.beams = new THREE.Mesh(geo, this.mat);
    Object.assign(this.beams, { frustumCulled: false, renderOrder: 890, visible: false, raycast() { } });
    this.beams.userData.noPick = this.beams.userData.inGame = true;
    app.vp.scene.add(this.beams);
    const { models } = app.editor, get = (img, ...names) => models.pool.run('txd', { img, offset: 0, size: 0 }).then(l => names.map((n) => { const t = l.find(x => x.name.toLowerCase() === n); return t ? models.makeTexture(t).texture : null; })).catch(() => []);
    get('models/particle.txd', 'headlight', 'headlight1').then(([two, one]) => {
      if (this.gone) { two?.dispose(); one?.dispose(); return; }
      this.pics = [two, one];
      if (two && one) for (let i = 0; i < POOLS; i++) this.pools.push(new Decal(app.vp.scene, two, { light: true, order: 1 }));
    });
    get('models/generic/vehicle.txd', 'vehiclelightson128').then(([t]) => { if (this.gone) t?.dispose(); else this.on = t; });
  }
  dark() {
    const l = app.vp.gameLight, h = l?.time ?? 12;
    return h >= 20.3 || h < 6.6 || GLOOMY.has(l?.weather ?? -1);
  }

  tick(dt) {
    this.t += dt;
    const more = app.objectLights?.more;
    if (!more) return;
    more.length = 0;
    this.seen.clear();
    app.vp.camera.getWorldPosition(C);
    const list = [], mine = this.cars.on;
    if (mine) list.push({ uid: mine.uid, node: mine.node, item: mine.item, brake: mine.drv.pedal || 0, bike: mine.kind === 'bike', quad: mine.def.vehicleType === 'quad', wreck: mine.wear?.wreck, siren: this.siren(mine) });
    for (const o of this.others()) if (!mine || o.uid !== mine.uid) list.push(o);
    const dark = this.dark();
    let beams = 0, pools = 0, n = 0;
    for (const v of list) {
      if (n >= LAMPS || v.wreck || !v.node?.visible) continue;
      const D = v.node.children[0]?.userData.dummies;
      if (!D || (!D.headlights && !D.taillights)) continue;
      const m = v.node.matrixWorld;
      P.setFromMatrixPosition(m);
      const away = P.distanceTo(C);
      if (away > SEEN) continue;
      n++;
      m.extractBasis(R, F, U);
      R.normalize(); F.normalize(); U.normalize();
      this.lamps(v, dark, v.brake > 0);
      for (const k of ['headlights', 'headlights2']) if (dark && D[k]) beams = this.front(D[k].elements, m, beams);
      if (dark || v.brake > 0) for (const k of ['taillights', 'taillights2']) if (D[k]) this.rear(D[k].elements, m, v.brake > 0 ? 128 : 96);
      if (v.siren) this.flash(v, m);
      if (dark && D.headlights && away < POOL_SEEN && pools < this.pools.length) this.road(this.pools[pools++], D.headlights.elements, v, away);
    }
    for (let i = pools; i < this.pools.length; i++) this.pools[i].hide();
    this.beams.visible = beams > 0;
    if (beams) { this.geo.setDrawRange(0, beams); for (const a of [this.pos, this.tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, beams * a.itemSize); a.needsUpdate = true; } }
    for (const uid of [...this.lit.keys()]) if (!this.seen.has(uid)) this.off(uid);
  }

  // The two lamps of a place (the other side has its x turned round); in the middle there is only one
  sides(e, m, each) { for (const s of Math.abs(e[12]) < 0.05 ? [1] : [1, -1]) each(T.set(e[12] * s, e[13], e[14]).applyMatrix4(m)); }
  front(e, m, at) {
    this.sides(e, m, (p) => {
      N.copy(C).sub(p);
      const far = N.length() || 1;
      N.divideScalar(far);
      const k = N.dot(F);
      if (k > 0) {
        const a = Math.sqrt(k), i = (a * 0.5 + 0.3) * GLOW, x = p.x + F.x * 0.05, y = p.y + F.y * 0.05, z = p.z + F.z * 0.05;
        app.objectLights.more.push({ x, y, z, r: 210 / 255 * i, g: 210 / 255 * i, b: 195 / 255 * i, size: (1 - far / SEEN) * a * 0.4 });
        if (a > 0.9 && far < 40) app.objectLights.more.push({ x, y, z, r: 0.63, g: 0.63, b: 0.55, size: 0.075 });
      }
      const alpha = (1 - Math.abs(k)) * 32 / 255;
      if (alpha < 0.01 || at + BEAM.length > this.pos.count) return;
      const d = S.copy(F).addScaledVector(U, -0.15).normalize(), side = R2.crossVectors(d, N).normalize(), q = p.addScaledVector(F, -0.1);
      for (const i of BEAM) {
        const l = i < 2 ? 0 : i === 4 ? 0.2 : LONG, w = i === 0 ? -0.05 : i === 1 ? 0.05 : i === 2 ? -0.5 : i === 3 ? 0.5 : 0;
        this.pos.setXYZ(at, q.x + d.x * l + side.x * w, q.y + d.y * l + side.y * w, q.z + d.z * l + side.z * w);
        this.tint.setW(at++, i === 2 || i === 3 ? 0 : alpha);
      }
    });
    return at;
  }
  rear(e, m, red) {
    this.sides(e, m, (p) => {
      N.copy(C).sub(p);
      const far = N.length() || 1, k = -N.dot(F) / far;
      if (k > 0) app.objectLights.more.push({ x: p.x, y: p.y, z: p.z, r: red / 255 * (k * 0.5 + 0.2) * 1.2, g: 0, b: 0, size: (1 - far / SEEN) * k * (red > 100 ? 0.3 : 0.2) });
    });
  }
  // Red and blue one after the other, on the roof
  flash(v, m) {
    const box = this.cars.box(v), top = (box?.max.z ?? 0.8) - 0.06, on = Math.floor(this.t * 5) % 2;
    for (const s of [1, -1]) { T.set(0.42 * s, -0.3, top).applyMatrix4(m); const k = (on === (s > 0 ? 1 : 0) ? 0.9 : 0.12) * GLOW * 2; app.objectLights.more.push({ x: T.x, y: T.y, z: T.z, r: s > 0 ? k : 0, g: 0, b: s > 0 ? 0 : k, size: 0.45 }); }
  }
  // The light on the road ahead
  road(pool, e, v, away) {
    const one = v.bike || v.quad || Math.abs(e[12]) < 0.05, l = Math.hypot(F.x, F.y) || 1, fx = F.x / l, fy = F.y / l, w = one ? 1.25 : Math.abs(e[12]) * 4, off = w * 2 + 1 + e[13];
    const x = P.x + fx * off, y = P.y + fy * off, r = w * 2 + 5;
    if (!pool.tris || Math.hypot(x - pool.x, y - pool.y) > 4 || Math.abs(P.z - pool.z) > 1.5) { const t = this.floor.around(x, y, P.z - 6, P.z + 2.5, r); if (t || !pool.tris || Math.hypot(x - pool.x, y - pool.y) > r) Object.assign(pool, { tris: t || [], x, y, z: P.z }); }
    const map = this.pics[one ? 1 : 0];
    if (pool.mat.map !== map) { pool.mat.map = map; }
    pool.put(pool.tris, { x, y, ax: fy * w, ay: -fx * w, bx: fx * w * 2, by: fy * w * 2 }, POOL * Math.min(1, (POOL_SEEN - away) / 15) * 1.6);
  }

  // ---- the lamps of the model: another picture and no shade on them
  lamps(v, dark, brake) {
    if (!this.on) return;
    const key = `${dark ? 1 : 0}${brake ? 1 : 0}`, was = this.lit.get(v.uid);
    if (was && was.key === key && was.node === v.node) { this.seen.add(v.uid); return; }
    this.off(v.uid);
    if (key === '00') return;
    const list = [], on = (m) => {
      const k = m.userData.lamp;
      if (k === undefined || !(k < 2 ? dark : dark || brake)) return m;
      let n = this.onMats.get(m);
      if (!n) { n = new THREE.MeshBasicMaterial({ map: this.on, side: m.side, transparent: m.transparent, opacity: m.opacity, fog: true }); n.userData = { ...m.userData, shared: false }; this.onMats.set(m, n); }
      return n;
    };
    v.node.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const all = [].concat(o.material);
      if (!all.some(m => m.userData.lamp !== undefined)) return;
      const next = all.map(on);
      if (next.every((m, i) => m === all[i])) return;
      list.push({ o, m: o.material });
      o.material = Array.isArray(o.material) ? next : next[0];
    });
    this.lit.set(v.uid, { key, node: v.node, list });
    this.seen.add(v.uid);
  }
  off(uid) { const l = this.lit.get(uid); if (!l) return; for (const { o, m } of l.list) o.material = m; this.lit.delete(uid); }

  dispose() {
    this.gone = true;
    for (const uid of [...this.lit.keys()]) this.off(uid);
    if (app.objectLights) app.objectLights.more.length = 0;
    for (const p of this.pools) p.dispose();
    for (const m of this.onMats.values()) m.dispose();
    for (const t of [...(this.pics || []), this.on]) t?.dispose();
    this.beams.removeFromParent(); this.geo.dispose(); this.mat.dispose();
  }
}
const R2 = new THREE.Vector3();
