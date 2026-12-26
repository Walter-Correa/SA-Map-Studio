// SPDX-License-Identifier: MPL-2.0
// The light that the lamps of the map throw on the ground by night (lamp posts, signs, traffic lights...): the size, the color and the strength are in each
// model (its 2D effects), as in the game. All of them are one draw. The ground under each lamp is looked for once, when it comes near.
import * as THREE from 'three';
import { FloorTris, cutTo, decalMaterial } from './groundDecal.js';

const REACH = 90, FADE = 20;            // m from the camera, the last ones going out (the game stops at 40)
const MAX = 60000;                      // points of all of them
const LOOK = 300;                       // ms
const V = new THREE.Vector3(), BALL = new THREE.Sphere();

// changes(): a number that goes up when the project changes (a floor may have been put under a lamp, or taken away)
export function startLampPools(vp, models, { streamer, ed, ground, lights, changes }) {
  const floor = new FloorTris({ ground, ed, gd: models.gd }), pools = new Map(), cam = new THREE.Vector3();
  const geo = new THREE.BufferGeometry(), state = { on: true, reach: REACH, count: 0 };
  let mesh = null, next = 0, round = 0, dirty = false, seen = 0, order = [];
  models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((list) => {
    const t = list.find(x => x.name.toLowerCase() === 'shad_exp');
    if (!t) return;
    mesh = new THREE.Mesh(geo, decalMaterial(models.makeTexture(t).texture, true));
    Object.assign(mesh, { frustumCulled: false, renderOrder: 1, visible: false, raycast() { } });
    // (editor/stillPicture.js) with none in front of the camera, the lamps that blink change nothing in the picture
    mesh.unseen = (frustum) => !order.some(p => p.k > 0 && frustum.intersectsSphere(BALL.set(p.at, p.l.pool.size * 1.5 + p.l.pool.drop)));
    mesh.name = 'luz_postes'; mesh.userData.noPick = mesh.userData.inGame = true;
    vp.scene.add(mesh);
    vp.lampPools = mesh;
  }).catch(() => {});

  const look = () => {
    round++;
    const now = changes?.() || 0;
    if (now !== seen) { seen = now; for (const p of pools.values()) p.old = true; }
    for (const { obj, l, seed } of lights.near()) {
      if (!l.pool || !obj.parent) continue;
      V.set(l.at[0], l.at[1], l.at[2]).applyMatrix4(obj.matrixWorld);
      if (V.distanceTo(cam) > state.reach + l.pool.size) continue;
      const key = `${obj.id}:${l.i}`;
      let p = pools.get(key);
      if (p && p.at.distanceTo(V) > 0.02) p = null;      // (the object was moved)
      if (!p) { pools.set(key, p = { at: V.clone(), list: null, k: -1, first: 0, n: 0 }); dirty = true; }
      Object.assign(p, { round, obj, l, seed });
    }
    for (const [k, p] of pools) if (p.round !== round) { pools.delete(k); dirty = true; }
  };
  // The ground of one lamp a frame
  const lay = () => {
    for (const p of pools.values()) {
      if (p.list && !p.old) continue;
      const s = p.l.pool.size, tris = floor.around(p.at.x, p.at.y, p.at.z - p.l.pool.drop, p.at.z, s);
      if (!tris) continue;
      const out = [];
      cutTo(tris, p.at.x, p.at.y, s, 0, 0, s, (...c) => out.push(...c));
      p.old = false;
      if (p.list?.length === out.length && out.every((v, i) => p.list[i] === Math.fround(v))) return;
      p.list = new Float32Array(out); dirty = true;
      return;
    }
  };
  const join = () => {
    order = [...pools.values()].filter(p => p.list?.length);
    let n = 0;
    for (const p of order) { p.n = n + p.list.length / 5 <= MAX ? p.list.length / 5 : 0; p.first = n; n += p.n; p.k = -1; }
    const has = geo.getAttribute('position')?.count || 0;
    if (n > has) {
      geo.dispose();
      for (const [name, size] of [['position', 3], ['uv', 2], ['color', 3]]) { const a = new THREE.BufferAttribute(new Float32Array(Math.ceil(n * 1.5 / 3) * 3 * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
    }
    const P = geo.getAttribute('position'), U = geo.getAttribute('uv');
    if (!P) return;
    for (const p of order) for (let i = 0; i < p.n; i++) { const s = i * 5, t = p.first + i; P.array.set(p.list.subarray(s, s + 3), t * 3); U.array.set(p.list.subarray(s + 3, s + 5), t * 2); }
    P.needsUpdate = U.needsUpdate = true;
    geo.setDrawRange(0, n);
    state.count = order.length; state.points = n;
  };

  vp.onFrame(() => {
    if (!mesh) return;
    if (!state.on || !lights.on) { mesh.visible = false; if (pools.size) { pools.clear(); dirty = true; } return; }
    vp.camera.getWorldPosition(cam);
    const t = performance.now();
    if (t >= next) { next = t + LOOK; look(); }
    lay();
    if (dirty) { dirty = false; join(); }
    const C = geo.getAttribute('color');
    let any = false, wrote = false;
    for (const p of order) {
      const k = Math.min(1, Math.max(0, (state.reach - p.at.distanceTo(cam)) / FADE)) * lights.lit(p.l, p.seed, p.obj.matrixWorld.elements) * p.l.pool.bright;
      if (k > 0) any = true;
      if (Math.abs(k - p.k) < 0.002) continue;
      p.k = k; wrote = true;
      const [r, g, b] = p.l.color;
      for (let i = p.first; i < p.first + p.n; i++) C.setXYZ(i, r / 255 * k, g / 255 * k, b / 255 * k);
    }
    if (wrote) C.needsUpdate = true;
    mesh.visible = any;
  });
  return state;
}
