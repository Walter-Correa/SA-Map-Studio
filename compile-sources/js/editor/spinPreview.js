// SPDX-License-Identifier: MPL-2.0
// Turning 3D picture of one model or of a prefab, for the hover preview of the catalog.
// - Drawn by the renderer of the map (no other WebGL context): at the start of each frame of the map the model is drawn
//   on a small target, which is read without waiting for the graphics card and painted on a canvas of the preview.
// - One at a time: a new one (or the mouse leaving) stops the one before, and a model loaded only for the preview
//   leaves memory when it stops, as the thumbnails do.
// - Framed by its size (the sphere around it), with the light of the thumbnails; the first picture faces the way of
//   the thumbnail, then it turns around the vertical axis.
// - The effects of particles of a model (an emitter, a torch, a fountain) go on as in the map (objectEffects.js), in
//   the place of their still cloud; without the files of the game the still cloud turns with the model.
import * as THREE from 'three';
import { Thumbnails } from './thumbs.js';
import { writingGhost } from '../world/models.js';
import { isWritingObject } from '../world/categories.js';
import { effectFiles, liveEffects } from '../world/objectEffects.js';

const TURN = 0.8;           // radians per second (a turn in about 8 s)
const FOV = 35;
const D2R = Math.PI / 180;

let scene = null, camera = null, target = null, pixels = null, image = null, hooked = false, reading = false, job = null;

function setup() {
  if (scene) return;
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.2));
  // a soft light from the side of the viewer, turning with the camera: the faces show their shape as the model turns
  const key = new THREE.DirectionalLight(0xffffff, 0.7);
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 5000);
  key.position.set(-0.6, 0.8, 1);
  key.target.position.set(0, 0, -1);
  camera.add(key, key.target);
  scene.add(camera);
}

// The color under the picture (the background of the canvas, as the theme paints the thumbnails)
function backColor(canvas) {
  const m = getComputedStyle(canvas).backgroundColor.match(/[\d.]+/g) || [64, 76, 88];
  return new THREE.Color(+m[0] / 255, +m[1] / 255, +m[2] / 255);
}

function frame(app, dt) {
  const j = job;
  if (!j?.obj || reading || !j.canvas.isConnected) return;
  const r = app.vp.renderer, size = j.size;
  if (!target || target.width !== size) {
    target?.dispose();
    target = new THREE.WebGLRenderTarget(size, size, { samples: 4, depthBuffer: true });
    pixels = new Uint8Array(size * size * 4);
    image = new ImageData(size, size);
  }
  j.angle += dt * TURN;
  const { center, dist, rise } = j;
  camera.position.set(center.x + Math.cos(j.angle) * dist * (1 - rise * rise) ** 0.5, center.y + Math.sin(j.angle) * dist * (1 - rise * rise) ** 0.5, center.z + dist * rise);
  camera.near = dist / 100; camera.far = dist * 4;
  camera.up.set(0, 0, 1);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const prev = r.getRenderTarget(), prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
  try {
    j.live?.step(Math.min(0.05, dt), camera);
    r.setRenderTarget(target);
    r.setClearColor(j.back, 1);
    r.clear();
    r.render(scene, camera);
  } catch (err) {
    console.warn('Prévia girando', err);
    j.fail();
    return;
  } finally {
    r.setRenderTarget(prev);                 // whatever happens, the map goes on being drawn on the screen
    r.setClearColor(prevClear, prevAlpha);
  }
  reading = true;
  r.readRenderTargetPixelsAsync(target, 0, 0, size, size, pixels).then(() => {
    reading = false;
    if (job !== j || target.width !== size) return;
    // the reading goes from bottom to top
    const row = size * 4;
    for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
    j.ctx.putImageData(image, 0, 0);
    j.painted();
  }).catch((err) => { reading = false; console.warn('Prévia girando', err); if (job === j) j.fail(); });
}

// Starts the turning picture on the canvas, px wide on the page. what: the id of a model, or the items of a prefab
// ({ model, x, y, z, rx, ry, rz }, where they stand in it). Returns { ready, stop }: ready resolves true once the first
// picture is on the canvas, false when it cannot turn (no model, not found, an error): the caller keeps its still
// picture then.
export function startSpin(app, what, canvas, px) {
  stopSpin();
  setup();
  if (!hooked) { hooked = true; app.vp.onFrame((dt) => { if (job) frame(app, dt); }); }
  const thumbs = app.thumbs, models = app.models, set = Array.isArray(what);
  const items = (set ? what : [{ model: what }]).filter(it => Number.isFinite(it.model));
  const ids = [...new Set(items.map(it => it.model))];
  let done;
  const ready = new Promise((res) => { done = res; });
  const j = {
    canvas, obj: null, live: null, angle: 0, size: 0, kept: [], wasReady: new Set(ids.filter(id => models.ready.has(id))), stopped: false,
    painted() { if (done) { done(true); done = null; } },
    fail() { if (done) { done(false); done = null; } stop(); },
  };
  const stop = () => {
    if (j.stopped) return;
    j.stopped = true;
    if (done) { done(false); done = null; }
    if (job === j) job = null;
    if (j.live) { scene.remove(j.live.mesh); j.live = null; }
    if (j.obj) {
      scene.remove(j.obj);
      j.obj.traverse((o) => { if (o.isMesh) { o.geometry = null; o.material = null; } });
      j.obj = null;
    }
    for (const id of j.kept) thumbs.keep.delete(id);
    for (const id of ids) if (!j.wasReady.has(id) && thumbs.canRelease(id) && !thumbs.drawing.has(id)) thumbs.releaseModel(id);
  };
  j.stop = stop;
  job = j;
  if (!items.length) { j.fail(); return { ready, stop }; }
  // the models stay in memory while they turn, even if a thumbnail drawn meanwhile loaded them
  for (const id of ids) if (!thumbs.keep.has(id)) { thumbs.keep.add(id); j.kept.push(id); }
  const timeout = new Promise((res) => setTimeout(() => res(null), 15000));
  Promise.race([Promise.all(ids.map(id => models.getModel(id).catch(() => null))), timeout]).then(async (got) => {
    if (j.stopped) return;
    if (!got?.some(Boolean)) { j.fail(); return; }
    const root = new THREE.Group(), parts = [];
    for (const it of items) {
      const obj = models.instantiate(it.model, true);
      if (!obj) continue;
      Thumbnails.hideMapOnly(obj);
      if (isWritingObject(it.model)) writingGhost(obj, true);
      const holder = new THREE.Group();
      holder.rotation.order = 'ZXY';
      holder.position.set(+it.x || 0, +it.y || 0, +it.z || 0);
      holder.rotation.set((+it.rx || 0) * D2R, (+it.ry || 0) * D2R, (+it.rz || 0) * D2R);
      holder.add(obj);
      root.add(holder);
      parts.push({ id: it.model, obj });
    }
    if (!parts.length) { j.fail(); return; }
    root.updateMatrixWorld(true);
    // The effects of particles, each in the place of its object
    const fx = parts.flatMap(p => (models.effects.get(p.id) || []).map(e => ({ ...e, m: p.obj.matrixWorld })));
    const files = fx.length ? await effectFiles(models) : null;
    if (j.stopped) return;
    const live = files ? liveEffects(files, fx) : null;
    const box = new THREE.Box3();
    for (const p of parts) {
      const u = p.obj.userData;
      const going = live && (models.effects.get(p.id) || []).some(e => files.names.has(String(e.name).toLowerCase()));
      if (going) p.obj.traverse((o) => { if (o.userData.thumbOnly) o.visible = false; });   // the still cloud gives way to the effect
      if (going && u.noSize) continue;                                                          // an emitter is nothing but its effect
      const b = going ? u.box : (u.thumbBox || u.box);
      box.union(b ? b.clone().applyMatrix4(p.obj.matrixWorld) : new THREE.Box3().setFromObject(p.obj));
    }
    if (live) box.union(live.box);
    if (box.isEmpty()) { j.fail(); return; }
    j.center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.3, box.getBoundingSphere(new THREE.Sphere()).radius);
    j.dist = radius / Math.sin((FOV / 2) * Math.PI / 180) * 1.05;
    // the first picture faces the way of the thumbnail (people and vehicles from the front, objects and prefabs from the other side)
    const id = ids[0], def = models.gd?.models?.get(id);
    const front = !set && (def?.type === 'cars' || def?.type === 'peds' || (id >= 0 && id <= 311) || (id >= 400 && id <= 611));
    const dir = new THREE.Vector3(0.75, front ? 1.0 : -1.0, 0.65).normalize();
    j.angle = Math.atan2(dir.y, dir.x);
    j.rise = dir.z;
    j.size = Math.max(64, Math.min(640, Math.round((px || 297) * Math.min(window.devicePixelRatio || 1, 2))));
    canvas.width = j.size; canvas.height = j.size;
    j.ctx = canvas.getContext('2d');
    j.back = backColor(canvas);
    scene.add(root);
    j.obj = root;
    if (live) { scene.add(live.mesh); j.live = live; }
  }).catch(() => { if (!j.stopped) j.fail(); });
  return { ready, stop };
}

export function stopSpin() { job?.stop(); }
