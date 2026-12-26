// SPDX-License-Identifier: MPL-2.0
// Thumbnails of the catalog objects.
// - First looks in the disk cache (Dados/cache/miniaturas): they appear right away.
// - What is missing is drawn in batches (several objects per graphics card read)
//   and saved to disk, so it is only generated once.
// - "Preparar todas" generates the missing ones in the background, little by little.
import * as THREE from 'three';
import { particleKind } from '../world/particlePreview.js';
import { writingGhost, freeModelParts } from '../world/models.js';
import { isWritingObject } from '../world/categories.js';
import { effectFiles, stillEffects } from '../world/objectEffects.js';
import { filesKey } from '../world/gameMods.js';

const SIZE = 192;                    // drawn big and anti-aliased: shown at 72 px they stay sharp
const COLS = 4, ROWS = 4;            // batch of up to 16 thumbnails per read
const BATCH = COLS * ROWS;

export class Thumbnails extends EventTarget {
  constructor(renderer, models) {
    super();
    this.renderer = renderer;
    this.models = models;
    this.isIdle = null;         // set by the app: true while the camera is not moving
    this.have = new Set();      // ids with a (current resolution) thumbnail on disk
    this.stale = new Set();     // ids with an old low resolution thumbnail: shown meanwhile and drawn again
    this.failed = new Set();    // ids that could not be drawn again in this session
    this.urls = new Map();      // id -> url (disk or generated now) | null
    this.waiting = new Map();   // id -> [callbacks]
    this.queue = [];
    this.busy = false;
    this.target = new THREE.WebGLRenderTarget(SIZE * COLS, SIZE * ROWS, { samples: 4, depthBuffer: true });
    this.scene = new THREE.Scene();
    this.scene.background = null;   // transparent: the page paints the (themed) thumbnail background
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.5));
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 5000);
    this.pixels = new Uint8Array(SIZE * COLS * SIZE * ROWS * 4);
    this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(SIZE, SIZE) : Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    this.ctx = this.canvas.getContext('2d');
    this.background = { running: false, done: 0, total: 0 };
    this.batches = 0;
  }

  // Thumbnails of the own models are kept in memory only (their ids are not the game's, so they must not be saved)
  custom = new Map();
  isCustom = () => false;
  drawing = new Set();        // ids of the batch being drawn
  again = new Set();          // of these, the ones whose model changed meanwhile: drawn once more
  keep = new Set();           // ids whose model stays in memory after its thumbnail (the panel is about to show them)
  canRelease(id) { return !this.keep.has(id) && !this.models.isAsked(id) && (this.releasable ? this.releasable(id) : true); }

  // A model that a mod of the Modloader adds or changes has its thumbnail under a key made from its files: the thumbnail of the model
  // the game has with the same id stays as it is, and the one of the mod is ready the next time
  modKeys = new Map();        // id -> key ('' for the models as they are in the game)
  modHave = new Set();        // keys on the disk
  modKey(id) {
    const gd = this.models?.gd;
    if (!gd?.layer) return '';
    if (!this.modKeys.has(id)) {
      const d = gd.models.get(id), files = [gd.entry((d?.model || '') + '.dff')];
      for (let t = d?.txd, n = 0; t && n < 8; t = gd.txdParents.get(t), n++) files.push(gd.entry(t + '.txd'));
      this.modKeys.set(id, d && (d.mod || files.some(f => f?.mod)) ? filesKey(files.filter(Boolean), d.model) : '');
    }
    return this.modKeys.get(id);
  }
  // Whether the thumbnail is ready
  known(id) { const k = this.modKey(id); return this.custom.has(id) || (k ? this.modHave.has(k) : this.have.has(id)); }
  // The thumbnail of a model is drawn again (its picture did not load)
  drop(id) { const k = this.modKey(id); if (k) this.modHave.delete(k); else this.have.delete(id); this.failed.delete(id); }
  // The files of the game are other ones now (the mods that are shown changed)
  forgetGame() {
    this.modKeys.clear();
    this.failed.clear();
    for (const id of this.drawing) this.again.add(id);
  }

  // The files of an own model changed: what was drawn of it is dropped
  forget(id) {
    const u = this.custom.get(id);
    if (u) URL.revokeObjectURL(u);
    this.custom.delete(id);
    this.failed.delete(id);
    if (this.drawing.has(id)) this.again.add(id);
  }

  async loadIndex() {
    try {
      const data = await (await fetch('/api/thumbs/index')).json();
      for (const id of data.obj || []) this.have.add(id);
      for (const id of data.stale || []) this.stale.add(id);
      for (const k of data.mod || []) this.modHave.add(k);
      // Effects drawn before with a marker (or with their name) are drawn again once, as old thumbnails
      const fixed = this.fxFixed();
      for (const id of [...this.have]) if (!fixed.has(id) && (this.isFx(id) || isWritingObject(id))) { this.have.delete(id); this.stale.add(id); }
      return data;
    } catch { return { obj: [], tex: [] }; }
  }

  isFx(id) { const d = this.models?.gd?.models?.get(id); return !!d && !['cars', 'peds', 'weap'].includes(d.type) && !!particleKind(d.model); }
  fxFixed() { try { return new Set(JSON.parse(localStorage.getItem('samap.fxThumbs3') || '[]')); } catch { return new Set(); } }
  markFx(id) {
    if (!this.isFx(id) && !isWritingObject(id)) return;
    const s = this.fxFixed(); s.add(id);
    try { localStorage.setItem('samap.fxThumbs3', JSON.stringify([...s])); } catch { /* no storage */ }
  }
  // Parts made only for the 3D map (an effect's box and name) stay out of the pictures; parts made only for the
  // pictures (the still cloud of an effect) are shown
  static hideMapOnly(obj) { obj.traverse(o => { if (o.userData.mapOnly) o.visible = false; else if (o.userData.thumbOnly) o.visible = true; }); }
  // An emitter of particles is drawn with its effect as the game makes it, when the files of the game are known: its still
  // cloud gives way. The particles face the camera, so they are measured with it already turned the way of the picture
  stillEffect(id, obj, files) {
    if (!files) return null;
    const cloud = [];
    obj.traverse(o => { if (o.userData.thumbOnly) cloud.push(o); });
    if (!cloud.length) return null;
    const fx = stillEffects(files, this.models.effects.get(id));
    if (!fx) return null;
    this.camera.position.set(0.75, -1.0, 0.65).normalize().multiplyScalar(30);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    const box = fx.draw(this.camera).clone();
    if (box.isEmpty()) return null;
    for (const o of cloud) o.visible = false;
    return { fx, box };
  }
  // the particles, turned to the camera once it is in its place
  showStill(still) { this.camera.updateMatrixWorld(); still.fx.draw(this.camera); this.scene.add(still.fx.mesh); }

  url(id) {
    if ((id === 0 || id === '0') && this.have.has(0)) return '/thumbs/obj/0.webp?v=4';
    if (this.custom.has(id)) return this.custom.get(id);
    const k = this.modKey(id);
    if (k) return this.modHave.has(k) ? `/thumbs/mod/${k}.webp` : null;
    if (this.have.has(id)) return `/thumbs/obj/${id}.webp?v=5`;
    return this.stale.has(id) ? `/thumbs/obj/${id}.webp?v=3` : null;
  }

  // An old low resolution thumbnail is drawn again only after the editor has started (about 8 s) and while the camera
  // is still: drawing it uses the graphics card and made the 3D view stutter when it happened while moving
  upgrade(id, cb) {
    const attempt = () => {
      if (performance.now() < 8000 || (this.isIdle && !this.isIdle())) { setTimeout(attempt, 1000); return; }
      this.request(id, cb);
    };
    setTimeout(attempt, 1000);
  }

  request(id, cb) {
    if ((id === 0 || id === '0') && this.have.has(0)) { cb('/thumbs/obj/0.webp?v=4'); return; }
    if (this.known(id)) { cb(this.url(id)); return; }
    if (this.failed.has(id)) { cb(null); return; }
    if (this.waiting.has(id)) { this.waiting.get(id).push(cb); return; }
    this.waiting.set(id, [cb]);
    this.queue.push(id);
    this.pump();
  }

  // Prepares thumbnails in the background in a contained, light way
  async prepareAllOnBoot() {}

  // Discards requests that left the screen (the ones in the background continue)
  cancelExcept(ids) {
    const keep = new Set(ids);
    this.queue = this.queue.filter(id => keep.has(id) || this.background.ids?.has(id) || (this.waiting.delete(id), false));
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const batch = [];
        while (batch.length < BATCH && this.queue.length) {
          const id = this.queue.shift();
          if (this.known(id)) { this.finish(id, this.url(id)); continue; }
          if (!this.waiting.has(id) && !this.background.ids?.has(id)) continue;
          batch.push(id);
        }
        if (!batch.length) continue;
        // Loads the batch models in parallel (in the worker group)
        const loaded = new Set(batch.filter(id => this.models.ready.has(id)));
        const timeout = () => new Promise(r => setTimeout(() => r(null), 20000));
        this.drawing = new Set(batch);
        const templates = await Promise.all(batch.map(id => Promise.race([this.models.getModel(id).catch(() => null), timeout()])));
        // a batch that fails leaves its ids without a thumbnail; the ones after it are still drawn
        const results = await this.renderBatch(batch, templates).catch((err) => { console.warn('Miniaturas', err); return []; });
        for (let i = 0; i < batch.length; i++) {
          const id = batch[i];
          const blob = results[i] ? await results[i].catch(() => null) : null;
          this.drawing.delete(id);
          if (this.again.delete(id)) { if (this.waiting.has(id)) this.queue.push(id); continue; }
          if (blob && this.isCustom(id)) {
            this.custom.set(id, URL.createObjectURL(blob));
          } else if (blob) {
            const k = this.modKey(id);
            try {
              const res = await fetch(k ? `/api/thumbs/mod/${k}` : `/api/thumbs/obj/${id}`, { method: 'POST', body: blob });
              if (res.ok && k) this.modHave.add(k);
              else if (res.ok) { this.have.add(id); this.stale.delete(id); this.markFx(id); }
            } catch (_) {}
          }
          if (!this.known(id)) this.failed.add(id);
          const diskUrl = this.known(id) ? this.url(id) : null;
          if (this.background.ids?.delete(id)) { this.background.done++; this.dispatchEvent(new Event('progress')); }
          this.finish(id, diskUrl);
          // Models loaded only for the thumbnail leave memory immediately
          if (!loaded.has(id) && this.canRelease(id)) this.releaseModel(id);
        }
        // Immediately frees textures to keep RAM/VRAM usage minimal
        this.models.releaseTxds?.();
        await new Promise(r => setTimeout(r, this.background.running && !this.waiting.size ? 150 : 0));
        await new Promise(r => requestAnimationFrame(r));
      }
    } finally {
      this.busy = false;
      this.drawing.clear();
    }
    if (this.background.running && !this.background.ids.size) this.stopBackground(true);
  }

  // One model drawn alone at a larger size, for the hover preview of the catalog (not saved on disk).
  // Returns an object URL (revoked by the caller) or null.
  async renderLarge(id, size = 384) {
    for (let i = 0; this.busy && i < 100; i++) await new Promise(r => setTimeout(r, 30));
    if (this.busy) return null;
    this.busy = true;
    const wasReady = this.models.ready.has(id);
    let tg = null, obj = null, still = null;
    const r = this.renderer, prev = r.getRenderTarget(), prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    try {
      const timeout = new Promise(r => setTimeout(() => r(null), 8000));
      const t = await Promise.race([this.models.getModel(id).catch(() => null), timeout]);
      if (!t) return null;
      tg = new THREE.WebGLRenderTarget(size, size, { samples: 4, depthBuffer: true });
      obj = this.models.instantiate(id, true);
      Thumbnails.hideMapOnly(obj);
      if (isWritingObject(id)) writingGhost(obj, true);
      this.scene.add(obj);
      still = this.stillEffect(id, obj, await effectFiles(this.models));
      const box = still?.box || obj.userData.thumbBox || obj.userData.box || new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(0.3, box.getBoundingSphere(new THREE.Sphere()).radius);
      const dist = radius / Math.sin((this.camera.fov / 2) * Math.PI / 180) * 1.05;
      const def = this.models?.gd?.models?.get(id);
      const isCarOrPed = def?.type === 'cars' || def?.type === 'peds' || (id >= 0 && id <= 311) || (id >= 400 && id <= 611);
      const dir = isCarOrPed ? new THREE.Vector3(0.75, 1.0, 0.65).normalize() : new THREE.Vector3(0.75, -1.0, 0.65).normalize();
      this.camera.position.copy(center).addScaledVector(dir, dist);
      this.camera.near = dist / 100; this.camera.far = dist * 4;
      this.camera.up.set(0, 0, 1);
      this.camera.lookAt(center);
      this.camera.updateProjectionMatrix();
      r.setRenderTarget(tg);
      r.setClearColor(0x000000, 0);
      r.clear();
      if (still) this.showStill(still);
      r.render(this.scene, this.camera);
      const px = new Uint8Array(size * size * 4);
      r.readRenderTargetPixels(tg, 0, 0, size, size, px);
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      const d = img.data;
      for (let k = 0; k < d.length; k += 4) {
        const a = d[k + 3];
        if (a > 0 && a < 255) { const f = 255 / a; d[k] = Math.min(255, d[k] * f); d[k + 1] = Math.min(255, d[k + 1] * f); d[k + 2] = Math.min(255, d[k + 2] * f); }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
      return blob ? URL.createObjectURL(blob) : null;
    } catch { return null; }
    finally {
      r.setRenderTarget(prev);                                // whatever happens, the map goes on being drawn on the screen
      r.setClearColor(prevClear, prevAlpha);
      if (still) this.scene.remove(still.fx.mesh);
      if (obj) { this.scene.remove(obj); obj.traverse(o => { if (o.isMesh) { o.geometry = null; o.material = null; } }); }
      if (tg) tg.dispose();
      if (!wasReady && this.canRelease(id)) this.releaseModel(id);
      this.busy = false;
      if (this.queue.length) this.pump();
    }
  }

  finish(id, url) {
    const cbs = this.waiting.get(id) || [];
    this.waiting.delete(id);
    for (const cb of cbs) cb(url);
  }

  releaseModel(id) {
    freeModelParts(this.models.ready.get(id));                     // (with the markers of the effects, made for the model alone)
    this.models.ready.delete(id);
    this.models.models.delete(id);
  }

  // Draws up to 16 models on a single texture and reads the pixels once (without freezing the screen)
  async renderBatch(ids, templates) {
    const files = await effectFiles(this.models);
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const tg = this.target;
    tg.scissorTest = true;
    const drawn = [];
    const prevClear = new THREE.Color();
    r.getClearColor(prevClear);
    const prevAlpha = r.getClearAlpha();
    const draw = (id, i) => {
      const col = i % COLS, row = Math.floor(i / COLS);
      // On a render target three.js uses the target's own viewport/scissor
      tg.viewport.set(col * SIZE, row * SIZE, SIZE, SIZE);
      tg.scissor.set(col * SIZE, row * SIZE, SIZE, SIZE);
      r.setRenderTarget(tg);
      r.setClearColor(0x000000, 0);
      // a model may have left memory since it was asked for (the files of an own model changed)
      const obj = templates[i] ? this.models.instantiate(id, true) : null;
      if (!obj) { r.clear(); return false; }
      Thumbnails.hideMapOnly(obj);
      if (isWritingObject(id)) writingGhost(obj, true);
      this.scene.add(obj);
      const still = this.stillEffect(id, obj, files);
      const box = still?.box || obj.userData.thumbBox || obj.userData.box || new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(0.3, box.getBoundingSphere(new THREE.Sphere()).radius);
      const dist = radius / Math.sin((this.camera.fov / 2) * Math.PI / 180) * 1.05;
      const def = this.models?.gd?.models?.get(id);
      const isCarOrPed = def?.type === 'cars' || def?.type === 'peds' || (id >= 0 && id <= 311) || (id >= 400 && id <= 611);
      const dir = isCarOrPed
        ? new THREE.Vector3(0.75, 1.0, 0.65).normalize()
        : new THREE.Vector3(0.75, -1.0, 0.65).normalize();
      this.camera.position.copy(center).addScaledVector(dir, dist);
      this.camera.near = dist / 100; this.camera.far = dist * 4;
      this.camera.up.set(0, 0, 1);
      this.camera.lookAt(center);
      this.camera.updateProjectionMatrix();
      if (still) this.showStill(still);
      r.render(this.scene, this.camera);
      if (still) this.scene.remove(still.fx.mesh);
      this.scene.remove(obj);
      obj.traverse(o => {
        if (o.isMesh) {
          o.geometry = null;
          o.material = null;
        }
      });
      return true;
    };
    // whatever happens, the map goes on being drawn on the screen: an error here left the renderer on this target, and the
    // map stood still until the editor was opened again
    try {
      ids.forEach((id, i) => {
        try { drawn.push(draw(id, i)); } catch (err) { console.warn('Miniatura', id, err); drawn.push(false); }
      });
    } finally {
      for (const o of [...this.scene.children]) if (!o.isLight) this.scene.remove(o);
      r.setRenderTarget(prev);
      r.setClearColor(prevClear, prevAlpha);
    }
    try { await r.readRenderTargetPixelsAsync(tg, 0, 0, SIZE * COLS, SIZE * ROWS, this.pixels); }
    catch { r.readRenderTargetPixels(tg, 0, 0, SIZE * COLS, SIZE * ROWS, this.pixels); }
    const W = SIZE * COLS;
    return ids.map((id, i) => {
      if (!drawn[i]) return null;
      const col = i % COLS, row = Math.floor(i / COLS);
      const img = this.ctx.createImageData(SIZE, SIZE);
      for (let y = 0; y < SIZE; y++) {
        // The reading goes from bottom to top
        const srcRow = row * SIZE + (SIZE - 1 - y);
        const src = (srcRow * W + col * SIZE) * 4;
        img.data.set(this.pixels.subarray(src, src + SIZE * 4), y * SIZE * 4);
      }
      // Blended (translucent) pixels come out premultiplied by alpha: undo it before encoding
      const d = img.data;
      for (let k = 0; k < d.length; k += 4) {
        const a = d[k + 3];
        if (a > 0 && a < 255) { const f = 255 / a; d[k] = Math.min(255, d[k] * f); d[k + 1] = Math.min(255, d[k + 1] * f); d[k + 2] = Math.min(255, d[k + 2] * f); }
      }
      this.ctx.putImageData(img, 0, 0);
      return this.canvas.convertToBlob
        ? this.canvas.convertToBlob({ type: 'image/webp', quality: 0.92 })
        : new Promise(res => this.canvas.toBlob(res, 'image/webp', 0.92));
    });
  }

  // ---------- background generation ----------
  startBackground(ids) {
    const missing = ids.filter(id => !this.have.has(id) && !this.urls.has(id));
    this.background = { running: true, done: 0, total: missing.length, ids: new Set(missing) };
    this.queue.push(...missing);
    this.dispatchEvent(new Event('progress'));
    this.pump();
  }

  stopBackground(finished = false) {
    if (!this.background.running) return;
    this.models.releaseTxds?.();
    const ids = this.background.ids || new Set();
    this.queue = this.queue.filter(id => !ids.has(id) || this.waiting.has(id));
    this.background.running = false;
    this.background.finished = finished;
    this.background.ids = new Set();
    this.dispatchEvent(new Event('progress'));
  }
}
