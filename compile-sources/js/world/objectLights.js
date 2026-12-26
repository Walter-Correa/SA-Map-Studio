// SPDX-License-Identifier: MPL-2.0
// The glow of the lights that the models of the game have (2D effects of the DFF): lamp posts, signs, aerials, traffic lights... Each one is on at the hours
// that the model says (by the hour of the View menu), blinks at its own pace and goes out with the distance, as in the game. One draw call for all of them.
import * as THREE from 'three';
import { objectAnims } from './objectAnim.js';
import { clockNow } from './clock.js';

const MAX = 4096;
const FAR_ONLY = 0x10, HIDDEN = 0x08, AT_DAY = 0x20, AT_NIGHT = 0x40;

// How much of a light is on (0 to 1). t: milliseconds; i: place of the light in its model; seed: number of the object; e: matrix of the object
function blink(kind, t, i, seed, e, color) {
  const flicker = (s) => ((((t >>> 11) ^ s) & 3) !== 0 || ((s ^ t) & 0x60) !== 0 ? 1 : 0);
  switch (kind) {
    case 0: return 1;
    case 1: case 2: return flicker(seed);
    case 3: return ((i << 7) + t) & 0x200 ? 1 : 0;
    case 4: return ((i << 8) + t) & 0x400 ? 1 : 0;
    case 5: return ((i << 9) + t) & 0x800 ? 1 : 0;
    case 6: return (seed & 0xff) > 16 ? 1 : flicker(seed * 8);
    case 7: { // a traffic light: green, yellow and red in turns, one of the two streets after the other and then both stopped
      const p = t % 16384, now = Math.abs(e[0]) > Math.abs(e[1]) ? (p < 5000 ? 1 : p < 6000 ? 2 : 0) : (p < 6000 ? 0 : p < 11000 ? 1 : p < 12000 ? 2 : 0);
      return (color[0] > 1.5 * color[1] ? 0 : color[1] > 1.5 * color[0] ? 1 : 2) === now ? 1 : 0;
    }
    case 11: case 12: case 13: { // three groups one after the other, each one coming and going softly
      const n = Math.trunc(Math.trunc((kind - 11) * 3333 + t + e[12] * 20) + e[13] * 10) % 10000, step = Math.trunc(n / 1111), f = (n - step * 1111) / 1111;
      return step === 0 ? f : step === 1 || step === 2 ? 1 : step === 3 ? 1 - f : 0;
    }
    default: return 0; // crossings (with a train only), bridges and rain
  }
}

const VERT = `
attribute float size;
attribute vec3 tint;
uniform float scale;
varying vec3 vTint;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz);
  mv.xyz *= 1.0 - min(0.35 + size * 0.15, d * 0.3) / d;       // a bit nearer, so that the lamp itself does not cover its light
  vTint = tint;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(size * scale / max(0.1, -mv.z), 900.0);
}`;
const FRAG = `
uniform sampler2D glow;
varying vec3 vTint;
void main() { vec4 c = texture2D(glow, gl_PointCoord); gl_FragColor = vec4(c.rgb * c.a * vTint, 1.0); }`;

export function startObjectLights(vp, models, streamer, ed) {
  const geo = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3), tint = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3), size = new THREE.BufferAttribute(new Float32Array(MAX), 1);
  for (const [name, a] of [['position', at], ['tint', tint], ['size', size]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { scale: { value: 1 }, glow: { value: null } }, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.raycast = () => {};
  points.renderOrder = 900;                               // after the map and its glass, before the marks of the editor
  points.userData.noPick = true;
  points.visible = false;
  points.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
  vp.scene.add(points);
  // The picture of the glow: the one of the game
  models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then(list => {
    const t = list.find(x => x.name === 'coronastar');
    if (t) mat.uniforms.glow.value = models.makeTexture(t).texture;
  }).catch(() => {});

  // more: lights of this frame that no object of the map has, { x, y, z, r, g, b (0 to 1, with how strong it is), size } (the vehicles of the test in the editor)
  const state = { on: true, hour: 10, viewH: 0, more: [] };
  let near = [], nextLook = 0, wrote = false, top = 0;       // top: the most lights there ever were (what is after it was never written)
  // One light in the buffers, which go to the card again only when something in them changed
  const set = (a, i, x, y, z) => {
    const l = a.array, k = i * 3;
    if (l[k] === Math.fround(x) && l[k + 1] === Math.fround(y) && l[k + 2] === Math.fround(z)) return;
    l[k] = x; l[k + 1] = y; l[k + 2] = z; wrote = true;
  };
  const put = (i, x, y, z, r, g, b, s) => { set(at, i, x, y, z); set(tint, i, r, g, b); if (size.array[i] !== Math.fround(s)) { size.array[i] = s; wrote = true; } };
  // (editor/stillPicture.js) with no light in front of the camera, the ones that blink change nothing in the picture
  points.unseen = (frustum) => {
    for (let i = 0; i < geo.drawRange.count; i++) if (frustum.intersectsSphere(ball.set(p.fromBufferAttribute(at, i), size.array[i] * 3 + 1))) return false;
    return true;
  };
  const cam = new THREE.Vector3(), p = new THREE.Vector3(), ball = new THREE.Sphere();

  // By night from 21:00 to 6:00, with an hour of change on each side
  const nightNow = () => { const h = state.hour; return h >= 21 || h < 6 ? 1 : h < 7 ? 7 - h : h >= 20 ? h - 20 : 0; };
  // For the light on the ground (world/lampPools.js): the lights around, and how much of one is on now (0 to 1)
  state.near = () => near;
  state.lit = (l, seed, e) => {
    const night = nightNow(), day = l.flags & AT_DAY, dark = l.flags & AT_NIGHT, k = day && dark ? 1 : day ? 1 - night : dark ? night : 0;
    return k > 0 ? k * blink(l.flash, Math.floor(objectAnims.time * 1000), l.i, seed, e, l.color) : 0;
  };

  // The objects with lights around the camera, a few times a second
  const look = () => {
    near = [];
    const add = (obj, id, seed) => {
      const list = models.lights.get(id);
      if (!list) return;
      p.setFromMatrixPosition(obj.matrixWorld);
      const d = p.distanceTo(cam);
      for (const l of list) if ((d < l.far + 60 && l.size > 0 && !(l.flags & HIDDEN)) || (l.pool && d < 120)) near.push({ obj, l, seed });
    };
    for (const [idx, o] of streamer.shown) add(o, o.userData.instance.id, (idx * 40503) & 0xffff);
    for (const n of ed.nodes.values()) {
      if (n.userData.kind !== 'objects' || !n.visible || !n.parent) continue;
      let seed = 0;
      for (const ch of String(n.userData.uid)) seed = (seed * 31 + ch.charCodeAt(0)) & 0xffff;
      add(n, n.userData.model, seed);
    }
  };

  vp.onFrame(() => {
    const show = state.on && !!mat.uniforms.glow.value;
    points.visible = show;
    if (!show) return;
    vp.camera.getWorldPosition(cam);
    const now = clockNow();
    if (now >= nextLook) { nextLook = now + 250; look(); }
    const night = nightNow();
    const t = Math.floor(objectAnims.time * 1000), bright = 0.45 + 0.35 * night;
    let n = 0;
    for (const { obj, l, seed } of near) {
      if (n >= MAX) break;
      if (!(l.size > 0) || l.flags & HIDDEN) continue;    // (it only lights the ground)
      const day = l.flags & AT_DAY, dark = l.flags & AT_NIGHT;
      let k = day && dark ? 1 : day ? 1 - night : dark ? night : 0, big = l.size, power = bright;
      if (!obj.parent) continue;
      const e = obj.matrixWorld.elements;
      if (l.flash === 7) { // the lamps of a traffic light shine by day too (a smaller glow), on the side turned to the camera
        if (((cam.x - e[12]) * e[4] + (cam.y - e[13]) * e[5] + (cam.z - e[14]) * e[6] > 0) !== l.at[1] > 0) continue;
        big *= 0.35 + 0.65 * k;
        power = 0.8;
        k = 1;
      }
      if (k <= 0) continue;
      p.set(l.at[0], l.at[1], l.at[2]).applyMatrix4(obj.matrixWorld);
      const d = p.distanceTo(cam);
      if (d >= l.far) continue;
      if (d > l.far / 2) k *= 2 - d / (l.far / 2);
      if (l.flags & FAR_ONLY) k *= Math.min(1, Math.max(0, (d - 35) / 15));
      k *= blink(l.flash, t, l.i, seed, e, l.color) * power;
      if (k <= 0.004) continue;
      put(n++, p.x, p.y, p.z, l.color[0] / 255 * k, l.color[1] / 255 * k, l.color[2] / 255 * k, big);
    }
    for (const c of state.more) { if (n >= MAX) break; put(n++, c.x, c.y, c.z, c.r, c.g, c.b, c.size); }
    geo.setDrawRange(0, n);
    if (!n) { points.visible = false; return; }
    top = Math.max(top, n);
    if (wrote) for (const a of [at, tint, size]) { a.clearUpdateRanges(); a.addUpdateRange(0, top * a.itemSize); a.needsUpdate = true; }
    wrote = false;
    // A glow is 2.8 times its size, in metres
    // (state.viewH: the height of a photo bigger than the screen, ui/media.js)
    mat.uniforms.scale.value = 2.8 * (state.viewH || vp.renderer.domElement.height) / 2 * vp.camera.projectionMatrix.elements[5];
  });
  return state;
}
