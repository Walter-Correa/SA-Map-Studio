// SPDX-License-Identifier: MPL-2.0
// The photo of a square of the radar (Radar and map tab, Singleplayer): the 3D map of the editor seen from straight above, at noon with clear
// weather, without fog and without the marks of the editor (icons, texts, checkpoints, helpers). The models of the game around the square are
// loaded first as if the camera stood on it, with the view distance stretched to the whole square; the map of the user goes back as it was.
import * as THREE from 'three';
import { app } from './common.js';
import { tileBox, SPAN } from '../formats/radarTiles.js';

const KEEP = new Set(['mundo', 'vegetacao_procedural', 'agua', 'projeto', 'attached']);   // the parts of the scene the photo has
const PHOTO_KINDS = new Set(['objects']);                                                 // and, of the project, its objects
const REACH = 560;                                                                        // m around the middle of the square
const WAIT = 120000;                                                                      // ms at most for the models of a square
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Loads the models of the game around a point as the streamer does for a camera there, and waits until nothing is left to load
async function loadAround(x, y, z, cancelled) {
  const st = app.streamer, cam = new THREE.PerspectiveCamera(90, 1, 1, 4000);
  cam.position.set(x, y, z);
  cam.up.set(0, 0, 1);
  cam.lookAt(x, y + 1, z);
  cam.updateMatrixWorld();
  st.hold = cam;
  app.vp.lowFps = true;                         // (the map of the user, under the window, is drawn slowly meanwhile: the loading goes faster)
  const end = performance.now() + WAIT;
  let calm = 0;
  try {
    while (performance.now() < end && !cancelled()) {
      st.update(cam, true);
      st.pump();
      await sleep(40);
      const busy = st.stats.pending > 0 || st.loading > 0 || st.dirty;
      calm = busy ? 0 : calm + 1;
      if (calm >= 4) break;
    }
  } finally { app.vp.lowFps = false; }
}

// Renders the square n as size x size pixels: { width, height, rgba } (rows from the north). cancelled(): stops waiting
export async function photoOfTile(n, size, cancelled = () => false) {
  const vp = app.vp, st = app.streamer, b = tileBox(n), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const settings = { ...st.settings };
  try {
    // every detailed model of the square in reach of a camera at its middle, also the big ones that stand a bit outside it (the corners
    // are 354 m away; a piece of ground of the game reaches 200 m); no LOD: with them the whole map would load
    st.settings.maxDistance = REACH;
    st.settings.drawScale = 50;
    st.settings.showLod = false;
    const ground = app.editor?.surfaceZAt?.(cx, cy, 1200) ?? 20;
    await loadAround(cx, cy, (ground ?? 20) + 40, cancelled);
    if (cancelled()) return null;
    return render(vp, b, size);
  } finally {
    Object.assign(st.settings, settings);
    st.hold = null;
    st.invalidate();
  }
}

// One picture of the scene seen from above, made in one go (the map of the user never sees the changes)
function render(vp, b, size) {
  const scene = vp.scene, r = vp.renderer;
  const cam = new THREE.OrthographicCamera(-SPAN / 2, SPAN / 2, SPAN / 2, -SPAN / 2, 1, 6000);
  cam.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 3000);
  cam.up.set(0, 1, 0);
  cam.lookAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const hidden = [], env = vp._env ? [...vp._env] : null, fog = scene.fog, bg = scene.background;
  const hide = (o) => { if (o.visible) { o.visible = false; hidden.push(o); } };
  app.editor.showSelected(false);                    // (the items selected are in the photo as any other)
  for (const c of scene.children) {
    if (c.isLight || c === cam) continue;
    if (!KEEP.has(c.name)) { hide(c); continue; }
    if (c.name === 'projeto') for (const node of c.children) if (!PHOTO_KINDS.has(node.userData?.kind)) hide(node);
  }
  const target = new THREE.WebGLRenderTarget(size, size, { samples: 4, depthBuffer: true });
  const was = r.getRenderTarget(), pixels = new Uint8Array(size * size * 4);
  try {
    vp.setEnvironment(1, 12, 0);                      // (noon, sunny)
    app.vp.water?.setEnvironment?.(1, 12, 0);
    scene.fog = null;
    scene.background = new THREE.Color(0x3a4a5a);
    r.setRenderTarget(target);
    r.clear();
    r.render(scene, cam);
    r.readRenderTargetPixels(target, 0, 0, size, size, pixels);
  } finally {
    r.setRenderTarget(was);
    target.dispose();
    for (const o of hidden) o.visible = true;
    app.editor.showSelected(true);
    scene.fog = fog;
    scene.background = bg;
    if (env) { vp.setEnvironment(...env); app.vp.water?.setEnvironment?.(...env); }
    vp.requestRender?.();
  }
  // the rows of WebGL go from the bottom: the picture goes from the north
  const out = new Uint8Array(size * size * 4), row = size * 4;
  for (let y = 0; y < size; y++) out.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { width: size, height: size, rgba: out };
}
