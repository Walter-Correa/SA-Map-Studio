// SPDX-License-Identifier: MPL-2.0
// Is the picture of the map going to be the same as the last one? With the camera still, most of the map stands still too, and drawing the same
// picture again 30 times a second was almost all the CPU and the card the editor used with nobody touching it. The viewport asks here before
// each picture that nothing asked for (editor/viewport.js): everything the picture is made of is read and compared with the last time. What
// moves by itself (the water, the particles, people, pickups, lights that blink) changes something read here, so it goes on as before.
//
// Read: the camera, the fog, the light of the game and, of every object the camera sees, its place, its shape, its materials and its pictures.
// An object with an onBeforeRender of its own moves in a way that is not seen from here (the stars, the animated objects of the game): with one of
// them in sight, the picture is never the same. unseen(frustum, clear) of an object that is always drawn says that nothing of it is in sight (the
// water); clear: what the camera sees nearer than the end of the fog, where everything has the color of the fog.
// steady: its onBeforeRender moves nothing.
// There is no list of what moves: a new thing in the map needs nothing here.
import * as THREE from 'three';

const F = new Float32Array(16), I = new Int32Array(F.buffer), PLAIN = THREE.Object3D.prototype.onBeforeRender;
const frustum = new THREE.Frustum(), clear = new THREE.Frustum(), eye = new THREE.Vector3(), ahead = new THREE.Vector3(), matrix = new THREE.Matrix4(), seen = new Set();
const NUMBERS = ['version', 'opacity', 'alphaTest', 'side', 'blending', 'size', 'rotation', 'linewidth', 'dashSize', 'gapSize', 'scale', 'polygonOffsetFactor', 'polygonOffsetUnits', 'emissiveIntensity'];
const SWITCHES = ['visible', 'transparent', 'depthTest', 'depthWrite', 'colorWrite', 'polygonOffset', 'wireframe', 'fog'];
let h = 0, moves = false, ids = 0, tell = null;

const mix = (n) => { h = Math.imul(h ^ n, 0x01000193); h ^= h >>> 15; };
const num = (v) => { F[0] = v; mix(I[0]); };
const many = (list, n = list.length) => { for (let at = 0; at < n; at += 16) { const k = Math.min(16, n - at); for (let i = 0; i < k; i++) F[i] = list[at + i]; for (let i = 0; i < k; i++) mix(I[i]); } };

function picture(t) {
  if (!t) { mix(1); return; }
  if (t.isVideoTexture || t.isRenderTargetTexture) moves = true;          // (what is drawn in them is not known here)
  mix(t.id); mix(t.version); num(t.offset.x); num(t.offset.y); num(t.repeat.x); num(t.repeat.y); num(t.rotation);
  if (!t.matrixAutoUpdate) many(t.matrix.elements);                        // (it slides by its matrix: world/objectAnim.js)
}
// The value of a uniform: a number, a picture, a color, a vector, a matrix, or a list of them
function value(v) {
  if (v === null || v === undefined) mix(1);
  else if (typeof v === 'number') num(v);
  else if (typeof v === 'boolean') mix(v ? 2 : 3);
  else if (v.isTexture) picture(v);
  else if (v.elements) many(v.elements);
  else if (v.isColor) { num(v.r); num(v.g); num(v.b); }
  else if (ArrayBuffer.isView(v)) many(v);
  else if (Array.isArray(v)) for (const x of v) value(x);
  else { num(v.x ?? 0); num(v.y ?? 0); num(v.z ?? 0); num(v.w ?? 0); }
}
function material(m) {
  mix(m.id);
  if (seen.has(m)) return;
  seen.add(m);
  for (const k of NUMBERS) if (m[k] !== undefined) num(m[k]);
  let on = 0;
  for (const k of SWITCHES) on = on * 2 + (m[k] ? 1 : 0);
  mix(on);
  if (m.isShaderMaterial) { for (const k in m.uniforms) value(m.uniforms[k].value); return; }
  if (m.color) { num(m.color.r); num(m.color.g); num(m.color.b); }
  if (m.emissive) { num(m.emissive.r); num(m.emissive.g); num(m.emissive.b); }
  picture(m.map); if (m.alphaMap) picture(m.alphaMap);
}
const buffer = (a) => { const b = a.isInterleavedBufferAttribute ? a.data : a; mix(b.stillId ??= ++ids); mix(b.version); };
function shape(g) {
  mix(g.id);
  if (g.index) buffer(g.index);
  for (const k in g.attributes) buffer(g.attributes[k]);
  num(g.drawRange.start); num(g.drawRange.count);
}

function look(o, layers) {
  if (!o.visible) return;
  if (o.isLight) { num(o.intensity); value(o.color); if (o.groundColor) value(o.groundColor); many(o.matrixWorld.elements); if (o.target) many(o.target.matrixWorld.elements); }
  else if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.layers.test(layers)
    && !(o.frustumCulled && !(o.isSprite ? frustum.intersectsSprite(o) : frustum.intersectsObject(o))) && !o.unseen?.(frustum, clear)) {
    if (o.onBeforeRender !== PLAIN && !o.steady) moves = true;
    mix(o.id); num(o.renderOrder); many(o.matrixWorld.elements);
    if (o.geometry) shape(o.geometry);
    if (o.isSprite) { num(o.center.x); num(o.center.y); }
    if (o.isInstancedMesh) { mix(o.count); buffer(o.instanceMatrix); if (o.instanceColor) buffer(o.instanceColor); }
    if (o.morphTargetInfluences) many(o.morphTargetInfluences);
    if (o.isSkinnedMesh) for (const b of o.skeleton.bones) many(b.matrixWorld.elements);
    if (Array.isArray(o.material)) for (const m of o.material) { if (m) material(m); } else if (o.material) material(o.material);
    if (tell) { tell(o, h, moves); h = 0; moves = false; }
  }
  if (!moves) for (const c of o.children) look(c, layers);                // (the bones too: what a person holds hangs from one)
}

// What the next picture would be, as one number (null: something in it moves by itself). The places of the objects are brought up to date.
// told(object, its number, moves by itself): for the tests, which look for what changed
export function pictureOf(scene, camera, light, told = null) {
  tell = told;
  scene.updateMatrixWorld();
  if (!camera.parent) camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
  h = 0x811c9dc5 | 0; moves = false; seen.clear();
  many(camera.matrixWorld.elements); many(camera.projectionMatrix.elements);
  const f = scene.fog, b = scene.background;
  if (f) { value(f.color); num(f.near ?? 0); num(f.far ?? 0); }
  clear.copy(frustum);
  if (f?.isFog && camera.isPerspectiveCamera) {
    eye.setFromMatrixPosition(camera.matrixWorld); camera.getWorldDirection(ahead);
    clear.planes[4].setFromNormalAndCoplanarPoint(ahead, eye).negate().constant += Math.min(f.far, camera.far);      // (4: the far one)
  }
  value(b?.isTexture || b?.isColor ? b : null);
  if (light) { value(light.now.light); value(light.now.gain); value(light.now.flat); num(light.clip || 0); }
  look(scene, camera.layers);
  seen.clear();
  return moves ? null : h;
}
