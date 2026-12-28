// SPDX-License-Identifier: MPL-2.0
// Converts DFF + TXD into Three.js objects, with a cache of models, textures and materials.
// File reading runs in a worker group (loader.worker.js); here only
// mesh assembly and sending textures to the graphics card remain.
import * as THREE from 'three';
import { particleEffect, particleExtras, particleKind, particleMarker, particleThumbBox } from './particlePreview.js';
import { prepDff, prepTxd } from './prep.js';
import { birthCenter, effectFiles } from './objectEffects.js';
import { ObjectClip, parseIfp, slidingTexture } from './objectAnim.js';
import { freePedSpec } from './pedAnim.js';
import { normalizeMaterial, isText, keepsTexture, isNoneTexture, parseColor, argbParts, SIZE_PIXELS, colorSegments, cssColor } from '../editor/materials.js';

const FLAG_ALPHA1 = 4, FLAG_ALPHA2 = 8, FLAG_NO_ZWRITE = 64, FLAG_NO_CULL = 2097152;
const TEXT_BYTES = 64 * 1024 * 1024;      // the pictures of the texts written on objects (SetObjectMaterialText) kept at most
const DRAW_LAST = 2.5;      // render order of the models drawn last (after the water and the grass, at 2)

// The share of the area of a part of a model (a group of its triangles) that faces up, in the model's own coordinates
function upShare(g, gr) {
  const p = g.positions, ix = g.index;
  let up = 0, all = 0;
  for (let k = gr.start; k + 2 < gr.start + gr.count; k += 3) {
    const a = ix[k] * 3, b = ix[k + 1] * 3, c = ix[k + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    all += len;
    if (nz > 0.9 * len) up += len;
  }
  return all ? up / all : 0;
}
// Is the light painted on the model the same in all of its vertices?
function oneColor(c) {
  for (let i = 4; i < c.length; i++) if (i % 4 < 3 && c[i] !== c[i % 4]) return false;
  return c.length > 0;
}
// A part whose vertices are not all opaque in the light painted on them (g.colors: RGBA, 0 to 255)
function fadesIn(g, gr) {
  const c = g.colors, ix = g.index;
  if (!c) return false;
  for (let k = gr.start; k < gr.start + gr.count; k++) if (c[ix[k] * 4 + 3] < 255) return true;
  return false;
}
const GENERIC_TXD = { img: 'models/generic/vehicle.txd', offset: 0, size: 0 };

// Special vehicle paint colors -> neutral display colors
const PAINT_COLORS = {
  '60,255,0': [235, 235, 235], '255,0,175': [110, 110, 120], '0,255,255': [235, 235, 235],
  '255,0,255': [110, 110, 120], '255,175,0': [255, 140, 0], '0,255,200': [255, 140, 0],
  '185,255,0': [200, 0, 0], '255,60,0': [200, 0, 0],
};

// The lamps of a vehicle: front left, front right, rear left and rear right
const LAMPS = { '255,175,0': 0, '0,255,200': 1, '185,255,0': 2, '255,60,0': 3 };

// ---------------------------------------------------------------- worker group
class LoaderPool {
  constructor(gd, s3tc) {
    this.gd = gd;
    this.s3tc = s3tc;
    this.jobs = new Map();
    this.nextId = 1;
    this.workers = [];
    if (typeof Worker === 'undefined' || typeof location === 'undefined') return;
    this.most = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < this.most; i++) this.hire();
  }
  hire() {
    try {
      const w = new Worker(new URL('./loader.worker.js', import.meta.url), { type: 'module' });
      w.busy = 0;
      w.onmessage = (ev) => {
        const job = this.jobs.get(ev.data.id);
        if (!job) return;
        this.jobs.delete(ev.data.id);
        w.busy--;
        ev.data.ok ? job.resolve(ev.data.data) : job.reject(new Error(ev.data.error));
        if (!this.jobs.size) this.rest();
      };
      w.postMessage({ type: 'config', base: location.origin + this.gd.fs.base, s3tc: this.s3tc });
      this.workers.push(w);
      return w;
    } catch { return null; /* no workers: everything runs on the main thread */ }
  }
  // Nothing to read for a while: one of them is enough (each one holds its own memory), and the others come back when there is more
  rest() {
    clearTimeout(this.resting);
    this.resting = setTimeout(() => { if (!this.jobs.size) for (const w of this.workers.splice(1)) w.terminate(); }, 15000);
  }

  // entry.buffer: the bytes themselves, in place of the file (a DFF shown before it is saved: the before and after of a shading)
  async run(type, entry, extra = {}) {
    if (!this.workers.length) {
      // No worker (Node tests): same work, on the main thread
      const buf = entry.buffer ? entry.buffer.slice(0) : await this.gd.fs.read(entry.img, entry.size ? entry.offset : undefined, entry.size || undefined);
      return type === 'dff' ? prepDff(buf, extra.body).data : prepTxd(buf, this.s3tc).data;
    }
    let w = this.workers[0];
    for (const x of this.workers) if (x.busy < w.busy) w = x;
    if (w.busy && this.workers.length < this.most) w = this.hire() || w;
    w.busy++;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      const { buffer, ...where } = entry;
      w.postMessage({ id, type, entry: where, ...(buffer ? { buffer: buffer.slice(0) } : {}), ...extra });
    });
  }
}

export class ModelCache {
  constructor(gamedata, renderer) {
    this.gd = gamedata;
    this.renderer = renderer;
    this.s3tc = !!renderer?.extensions?.get('WEBGL_compressed_texture_s3tc');
    this.pool = new LoaderPool(gamedata, this.s3tc);
    this.txds = new Map();      // txd name -> Promise<Map(textureName -> info)>
    this.models = new Map();    // id -> Promise<template|null>
    this.ready = new Map();     // id -> template (already loaded)
    this.sizes = new Map();     // id -> [x, y, z] in meters or null, kept after the model leaves memory (see sizeOf)
    this.materials = new Map();
    this.overrides = new Map();
    this.textKeys = [];        // the keys of the texts among them, the oldest first
    this.sliding = new Map();   // key of a material whose picture slides -> { texture, anim } (see objectAnim.js)
    this.clips = new Map();     // id -> ObjectClip of the models with parts that move
    this.lights = new Map();    // id -> lights of the model, in its own coordinates (see objectLights.js)
    this.effects = new Map();   // id -> particle effects of the model ({ name, at }), in its own coordinates (see objectEffects.js)
    this.flashes = new Map();   // id -> the flash at the muzzle of a weapon (see shotFx.js)
    this.ifps = new Map();      // animation file -> Promise<Map(animation -> parts)>
    this.genericTxd = null;
    this.uploads = [];          // textures waiting to be sent to the graphics card
    this.placeholderGeo = new THREE.BoxGeometry(1, 1, 1);
    this.missingEdges = new THREE.EdgesGeometry(this.placeholderGeo);
    this.missingMat = new THREE.LineDashedMaterial({ color: 0xd9534f, dashSize: 0.12, gapSize: 0.08 });
    this.anisotropy = Math.min(4, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  }

  // ---------- Texturas ----------
  // used: it goes to the graphics card at once (the pictures of a TXD wait for a model that has them: each one takes 64 KB there, however small it is)
  makeTexture(t, used = true) {
    let tex;
    if (t.mips) {
      const fmt = t.compression === 'DXT1'
        ? (t.alpha ? THREE.RGBA_S3TC_DXT1_Format : THREE.RGB_S3TC_DXT1_Format)
        : t.compression === 'DXT3' ? THREE.RGBA_S3TC_DXT3_Format : THREE.RGBA_S3TC_DXT5_Format;
      tex = new THREE.CompressedTexture(t.mips, t.width, t.height, fmt);
      tex.minFilter = t.mips.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      tex.generateMipmaps = false;
    } else {
      tex = new THREE.DataTexture(t.rgba, t.width, t.height, THREE.RGBAFormat);
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    }
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.anisotropy;
    tex.flipY = false;
    tex.needsUpdate = true;
    if (used) this.uploads.push(tex);
    return { texture: tex, alpha: t.alpha, sent: used };
  }

  loadTxdEntry(key, entry) {
    let p = this.txds.get(key);
    if (!p) {
      p = (entry ? this.pool.run('txd', entry) : Promise.resolve([])).then(list => {
        const map = new Map();
        for (const t of list) {
          try { const info = this.makeTexture(t, false); info.txd = key; info.texture.name = info.name = t.name; map.set(t.name, info); } catch { /* ignora */ }
        }
        return map;
      }).catch(() => new Map());
      this.keepTxd(key, p);
    }
    return p;
  }
  // (p.map: its textures once they are here, for releaseTxds)
  keepTxd(key, p) { this.txds.set(key, p); p.then(map => { p.map = map; }); }

  loadTxd(name) {
    name = (name || '').toLowerCase();
    if (!name) return Promise.resolve(new Map());
    return this.loadTxdEntry(name, this.gd.entry(name + '.txd'));
  }

  loadGenericTxd() { return this.loadTxdEntry('*vehicle', GENERIC_TXD); }

  chainNames(txd) {
    const out = [];
    let cur = (txd || '').toLowerCase();
    while (cur && !out.includes(cur) && out.length < 8) { out.push(cur); cur = this.gd.txdParents.get(cur); }
    return out;
  }

  // The model's TXD, its parents (txdp section of the IDE) and, last, the game's generic vehicle.txd
  async txdChain(txd) {
    const names = this.chainNames(txd);
    const maps = await Promise.all([...names.map(n => this.loadTxd(n)), this.loadGenericTxd()]);
    return maps;
  }

  // Sends a few textures per frame to the graphics card (avoids stutter)
  pumpUploads(budgetMs = 4) {
    if (!this.uploads.length || !this.renderer?.initTexture) return;
    const t0 = performance.now();
    while (this.uploads.length && performance.now() - t0 < budgetMs) {
      const tex = this.uploads.shift();
      try { this.renderer.initTexture(tex); } catch { /* texture already released */ }
    }
  }

  // The copy of a picture that slides with an animation (one for each picture and animation)
  slidingOf(texInfo, anim, animKey) {
    const key = texInfo.texture.uuid + '|' + animKey;
    let s = this.sliding.get(key);
    if (!s) {
      s = { texture: slidingTexture(texInfo.texture, anim), anim };
      this.sliding.set(key, s);
      (texInfo.sliding ||= []).push(key);
    }
    return s.texture;
  }

  // ---------- Materiais ----------
  // anim, animKey: how its picture slides, when it does. solid: a see-through floor of an interior drawn whole (see buildMesh)
  // fade: the light in its vertices has a part see-through (as the layers of a sculpted terrain, editor/terrainBuild.js): the game mixes it
  material(texInfo, color, flags, prelit, isVehicle, flat, anim = null, animKey = '', solid = false, fade = false) {
    if (texInfo && this.gone.has(texInfo.texture)) texInfo = null;      // (released while this model was being made: it would go to the graphics card again, for good)
    let c = solid ? [color[0], color[1], color[2], 255] : color;
    let carColor = 0, lamp = -1;
    if (isVehicle) {
      if (c[0] === 60 && c[1] === 255 && c[2] === 0) carColor = 1;
      else if (c[0] === 255 && c[1] === 0 && c[2] === 175) carColor = 2;
      const mark = c[0] + ',' + c[1] + ',' + c[2], pc = PAINT_COLORS[mark];
      if (pc) c = [...pc, c[3]];
      // (the lamps: that color only says which one it is, and the picture is drawn as it is; ui/walkLights.js puts the one of a lamp that is on)
      if (LAMPS[mark] !== undefined && String(texInfo?.name || '').toLowerCase() === 'vehiclelights128') { lamp = LAMPS[mark]; c = [255, 255, 255, c[3]]; }
    }
    const key = (texInfo ? texInfo.texture.uuid : '-') + '|' + c.join(',') + '|' + flags + '|' + (prelit ? 1 : 0) + '|' + (flat ? 1 : 0) + '|' + carColor + (lamp < 0 ? '' : '|l' + lamp) + (anim ? '|' + animKey : '') + (fade ? '|f' : '') + (solid ? '|s' : '');
    let m = this.materials.get(key);
    if (m) return m;
    if (texInfo && !texInfo.sent && !anim) { texInfo.sent = true; this.uploads.push(texInfo.texture); }
    const params = {
      color: new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255),
      map: !texInfo ? null : anim ? this.slidingOf(texInfo, anim, animKey) : texInfo.texture,
      side: (flags & FLAG_NO_CULL) ? THREE.DoubleSide : THREE.FrontSide,
    };
    const transparentMat = !solid && (c[3] < 255 || (flags & (FLAG_ALPHA1 | FLAG_ALPHA2)));
    if ((texInfo?.alpha && !solid) || transparentMat) {
      // (the test is made on the alpha already multiplied by the opacity: a fixed 0.5 threw away every point of a glass at 40%)
      // (a surface with no alpha at all still draws nothing, not even its depth)
      params.alphaTest = Math.max(0.004, ((flags & (FLAG_ALPHA1 | FLAG_ALPHA2)) ? 0.02 : 0.5) * (transparentMat ? c[3] / 255 : 1));
      if (transparentMat) { params.transparent = true; params.opacity = c[3] / 255; params.depthWrite = !(flags & FLAG_NO_ZWRITE); }
      if (flags & FLAG_ALPHA2) params.blending = THREE.AdditiveBlending;
    }
    if (fade) { params.transparent = true; params.depthWrite = false; }
    if (prelit) {
      params.vertexColors = true;
      m = new THREE.MeshBasicMaterial(params);
    } else {
      if (flat) params.flatShading = true;
      m = new THREE.MeshLambertMaterial(params);
    }
    m.userData.shared = true;
    m.userData.carColor = carColor;
    if (lamp >= 0) m.userData.lamp = lamp;
    if (anim) m.userData.sliding = { anim, animKey };      // (a texture put in its place slides too)
    this.materials.set(key, m);
    return m;
  }

  // ---------- Modelos ----------
  getModel(id) {
    let p = this.models.get(id);
    const have = this.ready.get(id);
    if (have) have.userData.lastUsed = performance.now();              // (whoever asked is about to use it: see evict)
    if (!p) {
      const age = this.age;
      p = this.buildModel(id).then(t => {
        if (age !== this.age) { freeModelParts(t); return this.getModel(id); }      // made from the files of before (see reset)
        // (forgotten while it was being made, as an own model is when its project opens: whoever waits gets the one of now)
        if (this.models.get(id) !== p) { freeModelParts(t); return this.models.get(id) || (this.gd.models.has(id) ? this.getModel(id) : null); }
        this.ready.set(id, t); if (t) this.sizes.set(id, this.measure(id, t)); return t;
      }).catch(err => {
        if (age !== this.age) return null;
        if (this.models.get(id) !== p) return this.models.get(id) || null;
        console.warn('Modelo', id, err); this.ready.set(id, null); this.again(id, age);
        return null;
      });
      this.models.set(id, p);
    }
    return p;
  }

  // A model whose files could not be read (the disk busy, a file in use for a moment) is not given up on: it is tried again, a few times
  tries = new Map();
  onAgain = null;
  again(id, age) {
    const n = (this.tries.get(id) || 0) + 1;
    this.tries.set(id, n);
    if (n > 3) return;
    setTimeout(() => { if (age === this.age && this.ready.get(id) === null) { this.ready.delete(id); this.models.delete(id); this.onAgain?.(); } }, 700 * n);
  }

  // Carl Johnson as SA-MP shows him (the basic clothes: white vest, jeans and sneakers), built as the game builds the player from
  // models/player.img: one model per part of the body, the "normal" body of each one (fat and muscle at zero) and, on the torso, the
  // clothes painted over the skin in one texture (where the vest is clear the skin shows). [dff, txd, texture of each material, skin under it]
  static CJ_LOOK = [
    ['head', 'player_face', ['face', 'face']],
    ['vest', 'vest', ['vest'], ['hands', 'torso8bit']],
    ['hands', 'hands', ['torso8bit']],
    ['jeans', 'jeansdenim', ['legs']],
    ['sneaker', 'sneakerbincblk', ['sneakerbincblk']],
  ];

  // A texture of the clothes over the skin (the clear parts of the clothes show the skin), as the game paints the torso of the player
  cjOverSkin(txdName, texName, [skinTxd, skinTex]) {
    const key = 'cj:' + txdName + '+' + skinTxd;
    if (!this.txds.has(key)) {
      const parts = this.gd.cjParts;
      const read = (n) => { const e = parts.get(n + '.txd'); return e ? this.gd.fs.read(e.img, e.offset, e.size).then(b => prepTxd(b, false).data) : Promise.resolve([]); };
      this.keepTxd(key, Promise.all([read(txdName), read(skinTxd)]).then(([top, under]) => {
        const a = top.find(t => t.name.toLowerCase() === texName), b = under.find(t => t.name.toLowerCase() === skinTex);
        const map = new Map();
        if (!a?.rgba) return map;
        const out = new Uint8Array(a.rgba.length);
        for (let y = 0; y < a.height; y++) {
          for (let x = 0; x < a.width; x++) {
            const i = (y * a.width + x) * 4, al = a.rgba[i + 3] / 255;
            const j = b?.rgba ? ((Math.floor(y * b.height / a.height) * b.width) + Math.floor(x * b.width / a.width)) * 4 : -1;
            for (let k = 0; k < 3; k++) out[i + k] = Math.round(a.rgba[i + k] * al + (j >= 0 ? b.rgba[j + k] : a.rgba[i + k]) * (1 - al));
            out[i + 3] = 255;
          }
        }
        const info = this.makeTexture({ rgba: out, width: a.width, height: a.height, alpha: false });
        info.txd = key; info.name = texName;
        map.set(texName, info);
        return map;
      }).catch(() => new Map()));
    }
    return this.txds.get(key);
  }

  skinInPlace(mesh, skin, frames, root, frameMatrix) {
    // The geometry as it is in the file stays for the preview that poses the skeleton (it skins from the original vertices)
    mesh.userData.rawGeometry = mesh.geometry.clone();
    const frameOfBone = new Map();
    frames.forEach((f, i) => { if (f.boneId !== undefined && !frameOfBone.has(f.boneId)) frameOfBone.set(f.boneId, i); });
    const boneMats = [];
    for (let b = 0; b < skin.numBones; b++) {
      const fi = frameOfBone.get(root.hanim[b]);
      const inv = new THREE.Matrix4().fromArray(skin.inverse, b * 16);
      const e = inv.elements; e[3] = 0; e[7] = 0; e[11] = 0; e[15] = 1;
      boneMats.push(fi === undefined ? new THREE.Matrix4() : frameMatrix(fi).clone().multiply(inv));
    }
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position'), nrm = geo.getAttribute('normal');
    const outP = new Float32Array(pos.count * 3), outN = nrm ? new Float32Array(pos.count * 3) : null;
    const v = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), acc = new THREE.Vector3(), accN = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      acc.set(0, 0, 0); accN.set(0, 0, 0);
      v.fromBufferAttribute(pos, i);
      if (nrm) n.fromBufferAttribute(nrm, i);
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = skin.weights[i * 4 + k], bm = boneMats[skin.indices[i * 4 + k]];
        if (!(w > 0) || !bm) continue;
        sum += w;
        acc.addScaledVector(t.copy(v).applyMatrix4(bm), w);
        if (nrm) accN.addScaledVector(t.copy(n).transformDirection(bm), w);
      }
      if (sum <= 0) acc.copy(v);
      outP.set([acc.x, acc.y, acc.z], i * 3);
      if (outN) { if (accN.lengthSq() > 0) accN.normalize(); else accN.copy(n); outN.set([accN.x, accN.y, accN.z], i * 3); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(outP, 3));
    if (outN) geo.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }

  // The skeleton the game dresses CJ on: models/gta3.img player.dff (only bones, its mesh is a stub). Each piece of clothing carries a skeleton
  // of its own where the breasts hang from the upper arms at the shoulder; the animations of ped.ifp turn the breasts as on the other peds
  // (hanging from the chest), so on that skeleton the shoulder and the arm of the vest twisted backwards. On this one they hang from the chest
  // (the rest pose and the skin of every bone are the same in both); the animations leave them still, on the arms (cjRigFrames).
  cjSkeleton() {
    if (this.cjBones === undefined) {
      const entry = this.gd.entry('player.dff');
      this.cjBones = !entry ? Promise.resolve(null) : this.pool.run('dff', entry).then(dff => {
        const root = dff.frames.find(f => f.hanim), skin = dff.geometries.find(g => g.skin)?.skin;
        if (!root || !skin || skin.numBones !== root.hanim.length) return null;
        return { frames: dff.frames, rig: ModelCache.cjRigFrames(dff.frames), hanim: root.hanim, inverse: skin.inverse,
          index: new Map(root.hanim.map((b, i) => [b, i])) };
      }).catch(() => null);
    }
    return this.cjBones;
  }

  // The frames of the player as the animations move them. The bones 301 and 302 (the game names them breasts, but on CJ they sit on the
  // shoulders) hang from the upper arms, as in the pieces of clothing, whose skin was weighted for that: hanging from the chest, as in
  // player.dff, they stayed put while the arm went down and the shoulder bent in. The rest pose is the same, only the parent changes.
  static cjRigFrames(frames) {
    const local = (f) => new THREE.Matrix4().set(
      f.rot[0], f.rot[3], f.rot[6], f.pos[0],
      f.rot[1], f.rot[4], f.rot[7], f.pos[1],
      f.rot[2], f.rot[5], f.rot[8], f.pos[2],
      0, 0, 0, 1);
    const world = [];
    const at = (i) => world[i] || (world[i] = (frames[i].parent >= 0 && frames[i].parent !== i) ? at(frames[i].parent).clone().multiply(local(frames[i])) : local(frames[i]));
    const byBone = new Map();
    frames.forEach((f, i) => { if (f.boneId !== undefined && !byBone.has(f.boneId)) byBone.set(f.boneId, i); });
    const out = frames.slice();
    for (const [bone, arm] of [[301, 22], [302, 32]]) {
      const i = byBone.get(bone), a = byBone.get(arm);
      if (i === undefined || a === undefined) continue;
      const e = at(a).clone().invert().multiply(at(i)).elements;
      out[i] = { ...frames[i], parent: a, rot: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], pos: [e[12], e[13], e[14]] };
    }
    return out;
  }

  // The skin of a piece of clothing over the skeleton of the player: each vertex keeps its bones (found by their id) and weights, and takes the pose
  // of each bone from player.dff (the bones of the piece that the player has not, the tips of the fingers, toes and head, weigh nothing in them)
  static cjSkin(skin, own, bones) {
    const at = own.map(b => bones.index.get(b) ?? -1);
    const n = skin.indices.length, indices = new Uint8Array(n), weights = new Float32Array(n);
    for (let v = 0; v < n; v += 4) {
      let sum = 0;
      for (let k = v; k < v + 4; k++) {
        const b = at[skin.indices[k]] ?? -1;
        if (b >= 0 && skin.weights[k] > 0) { indices[k] = b; weights[k] = skin.weights[k]; sum += weights[k]; }
      }
      if (sum > 0 && Math.abs(sum - 1) > 1e-4) for (let k = v; k < v + 4; k++) weights[k] /= sum;
    }
    return { numBones: bones.hanim.length, indices, weights, inverse: bones.inverse };
  }

  async buildCj(id, def) {
    const parts = this.gd.cjParts;
    const group = new THREE.Group();
    group.name = def.model;
    const bones = await this.cjSkeleton();
    // the animations of ped.ifp leave the breasts of CJ still on his arms (they are turned for the skeleton of the other peds: world/pedAnim.js)
    if (bones) group.userData.stillBones = [301, 302];
    const matrixOf = (frames) => {
      const world = frames.map(() => null);
      const get = (i) => {
        if (world[i]) return world[i];
        const f = frames[i];
        const m = new THREE.Matrix4().set(
          f.rot[0], f.rot[3], f.rot[6], f.pos[0],
          f.rot[1], f.rot[4], f.rot[7], f.pos[1],
          f.rot[2], f.rot[5], f.rot[8], f.pos[2],
          0, 0, 0, 1);
        world[i] = (f.parent >= 0 && f.parent !== i && f.parent < frames.length) ? get(f.parent).clone().multiply(m) : m;
        return world[i];
      };
      return get;
    };
    const boneMatrix = bones && matrixOf(bones.frames);
    for (const [dffName, txdName, texNames, skin] of ModelCache.CJ_LOOK) {
      const [dff, texMap] = await Promise.all([
        this.pool.run('dff', parts.get(dffName + '.dff'), { body: 'normal' }),
        skin ? this.cjOverSkin(txdName, texNames[0], skin) : this.loadTxdEntry('cj:' + txdName, parts.get(txdName + '.txd')),
      ]);
      const frameMatrix = matrixOf(dff.frames);
      for (const a of dff.atomics) {
        const g = dff.geometries[a.geometry];
        if (!g || !g.positions) continue;
        g.materials.forEach((mt, i) => { mt.texture = texNames[i] || texNames[0]; });
        const mesh = this.buildMesh(g, def, (n) => texMap.get(n) || null, false);
        if (!mesh) continue;
        mesh.name = (dff.frames[a.frame]?.name || '').toLowerCase();
        mesh.userData.frameName = mesh.name;
        const fm = frameMatrix(a.frame);
        mesh.userData.frameMatrix = fm.clone();
        // The clothes are skinned: each vertex goes through the bones of the player (or, without player.dff, of the skeleton in the piece)
        const root = dff.frames.find(f => f.hanim);
        if (g.skin && root) {
          const sk = bones ? ModelCache.cjSkin(g.skin, root.hanim, bones) : g.skin;
          const frames = bones ? bones.rig : dff.frames, hanim = bones ? bones.hanim : root.hanim;
          mesh.userData.skin = sk;
          mesh.userData.hanim = hanim;                                // (each piece of clothing lists the bones in its own order: world/pedAnim.js)
          group.userData.frames = frames;
          this.skinInPlace(mesh, sk, frames, { hanim }, boneMatrix || frameMatrix);
        } else mesh.applyMatrix4(fm);
        // The sneakers sit over the end of the jeans: they win the depth test where both are at the same place
        if (dffName === 'sneaker') {
          mesh.material = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(m => Object.assign(m.clone(), { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
        }
        group.add(mesh);
      }
    }
    const box = new THREE.Box3().setFromObject(group);
    group.userData.box = box;
    group.userData.radius = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
    group.userData.def = def;
    group.userData.txds = [];
    group.userData.slotInfo = [{ texture: '', txd: '' }];
    group.userData.lastUsed = performance.now();
    return group;
  }

  // The animation that the game plays by itself on a model of the "anim" section (the one with the model's own name)
  async objectClip(def, frames) {
    if (def.type !== 'anim' || !def.anim) return null;
    if (!this.ifps.has(def.anim)) this.ifps.set(def.anim, this.gd.readEntry(def.anim + '.ifp').then(parseIfp).catch(() => new Map()));
    const parts = (await this.ifps.get(def.anim)).get(String(def.model).toLowerCase());
    const clip = parts ? new ObjectClip(parts, frames) : null;
    return clip?.tracks.size ? clip : null;
  }

  async buildModel(id) {
    const def = this.gd.models.get(id);
    if (!def) return null;
    if (this.gd.cjParts && String(def.model).toLowerCase() === 'cj') return this.buildCj(id, def);
    const entry = this.gd.entry(def.model + '.dff');
    if (!entry) return null;
    const isVehicle = def.type === 'cars';
    const isCarMod = id >= 1000 && id <= 1193;
    const [dff, chain] = await Promise.all([this.pool.run('dff', entry), this.txdChain(def.txd)]);
    const findTex = (name) => {
      if (!name) return null;
      for (const m of chain) { const t = m.get(name); if (t) return t; }
      return null;
    };
    const group = new THREE.Group();
    group.name = def.model;
    const clip = await this.objectClip(def, dff.frames);
    const lights = [], effects = [];
    const world = dff.frames.map(() => null);
    const frameMatrix = (i) => {
      if (world[i]) return world[i];
      if (clip) return (world[i] = clip.matrix(i, 0).clone());          // a model with an animation stands at its start
      const f = dff.frames[i];
      const m = new THREE.Matrix4().set(
        f.rot[0], f.rot[3], f.rot[6], f.pos[0],
        f.rot[1], f.rot[4], f.rot[7], f.pos[1],
        f.rot[2], f.rot[5], f.rot[8], f.pos[2],
        0, 0, 0, 1);
      world[i] = (f.parent >= 0 && f.parent !== i && f.parent < dff.frames.length) ? frameMatrix(f.parent).clone().multiply(m) : m;
      return world[i];
    };
    const hasWheelDummies = isVehicle && dff.frames.some(f => /^wheel_[lr][fbm]_dummy$/i.test(f.name || ''));
    // Drawn atomics (without damaged or low-quality versions)
    let atomics = dff.atomics.filter(a => !/_dam$|_vlo$|_lo$|^col_|_l[1-3]$/.test(dff.frames[a.frame]?.name || ''));
    if (!atomics.length) atomics = dff.atomics.slice(0, 1);
    const used = new Set();
    const slotInfo = [];
    for (const a of atomics) {
      const g = dff.geometries[a.geometry];
      if (!g || !g.positions || used.has(a.geometry + ':' + a.frame)) continue;
      const fName = (dff.frames[a.frame]?.name || '').toLowerCase();
      // If the vehicle uses wheel dummies, the 'wheel' atomic template will be instantiated only in addWheels
      if (hasWheelDummies && /^wheel$/.test(fName)) continue;
      // The flash at the muzzle of a weapon shows only while it fires: the game hides it on every copy of the model (in the hand, a pickup, an object)
      // (world/shotFx.js shows it at each shot)
      if (def.type === 'weap' && /^gunflash$/.test(fName)) {
        const flash = this.buildMesh(g, def, findTex, false);
        if (flash) { flash.userData.frame = dff.frames[a.frame] ? frameMatrix(a.frame).clone() : new THREE.Matrix4(); this.flashes.set(def.id, flash); }
        continue;
      }
      used.add(a.geometry + ':' + a.frame);
      // Material indices (SetObjectMaterial's "materialindex") and the original texture of each
      g.materials.forEach((mt, i) => {
        if (i > 15 || slotInfo[i]) return;
        const t = mt.texture ? findTex(mt.texture) : null;
        slotInfo[i] = { texture: mt.texture || '', txd: t ? t.txd : '', color: mt.color };
      });
      const alone = !isVehicle && !isCarMod && def.type !== 'peds' && !g.skin && atomics.length === 1 && !clip;
      if (!isVehicle) {
        const placed = (l) => ({ ...l, at: alone || !dff.frames[a.frame] ? l.at : new THREE.Vector3(...l.at).applyMatrix4(frameMatrix(a.frame)).toArray() });
        lights.push(...(g.lights || []).map(placed));
        effects.push(...(g.particles || []).map(placed));
      }
      const mesh = this.buildMesh(g, def, findTex, isVehicle || isCarMod, dff.uvAnims);
      if (!mesh) continue;
      mesh.name = fName;
      if (g.skin) { mesh.userData.skin = g.skin; group.userData.frames = dff.frames; }
      mesh.userData.frameName = fName;
      if (isVehicle && /wheel/.test(fName)) mesh.userData.isStockWheel = true;
      // The game builds an object (a model that is not a vehicle) from its atomic alone and gives it a new frame, so the position that the frame has in the file
      // (some trees, as 738, have the trunk 4 m under their frame) is not applied: the model has its own origin at the object's coordinates
      if (alone && dff.frames[a.frame]) {
        mesh.userData.frameMatrix = new THREE.Matrix4();
      } else if (dff.frames[a.frame]) {
        const fm = frameMatrix(a.frame);
        mesh.userData.frameMatrix = fm.clone();
        mesh.applyMatrix4(fm);
        if (clip?.moves && !g.skin && clip.animated(a.frame)) mesh.userData.moves = a.frame;
      }
      group.add(mesh);
    }
    if (clip?.moves) this.clips.set(id, clip); else this.clips.delete(id);
    if (lights.length) this.lights.set(id, lights); else this.lights.delete(id);
    if (isVehicle) {
      this.addWheels(dff, group, def, findTex, frameMatrix);
      const dummies = {};
      dff.frames.forEach((f, i) => {
        if (f.name) dummies[f.name.toLowerCase()] = frameMatrix(i).clone();
      });
      group.userData.dummies = dummies;
    }
    // Detection strictly by structure and texture:
    // Identifies objects that carry no visible mesh, have microscopic/degenerate geometry (< 8cm)
    // or 100% invisible/transparent materials. Never filters by name.
    let box = new THREE.Box3().setFromObject(group);
    const boxSize = box.isEmpty() ? new THREE.Vector3(0, 0, 0) : box.getSize(new THREE.Vector3());
    const isDegenerate = box.isEmpty() || boxSize.length() < 0.08;

    let hasVisibleMesh = false;
    group.traverse(child => {
      if (child.isMesh && child.geometry) {
        const posCount = child.geometry.attributes?.position?.count || 0;
        const idxCount = child.geometry.index?.count || 0;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const hasVisibleMat = mats.some(m => m && m.visible !== false && (!m.transparent || m.opacity > 0.02));
        if (posCount > 0 && (idxCount > 3 || !isDegenerate) && hasVisibleMat) {
          hasVisibleMesh = true;
        }
      }
    });

    const isInvisible = !hasVisibleMesh || isDegenerate;
    if (isInvisible) {
      // Effects: the point where the game starts the effect, from the model's 2D effects (a second small read of the DFF)
      let fx = null;
      try { fx = particleEffect(await this.gd.readEntry(def.model + '.dff')); } catch { /* unknown: the origin */ }
      // its box, name and line stand over the middle of where the particles are born (not always on the point itself); the
      // bottom of the box stays at the height of the point, so what is put on the ground keeps the effect on the ground
      const born = fx?.name ? birthCenter(await effectFiles(this), fx.name) : null;
      const shown = born ? { ...fx, x: fx.x + born.x, y: fx.y + born.y } : fx;
      const marker = createInvisibleMarkerMesh(id, def, shown);
      group.add(marker);
      // An effect's box is its marker alone (the empty mesh of the file sits at the origin, under the effect's point)
      box = new THREE.Box3().setFromObject(marker.userData.isParticle ? marker : group);
      if (fx?.name && !effects.length) effects.push({ name: fx.name, at: [fx.x, fx.y, fx.z] });
      group.add(particleExtras(def, shown));                   // effects: the model name and a moving cloud (outside the box)
      const kind = particleKind(fx?.name) || particleKind(def.model) || (fx ? 'generic' : null);
      if (kind) group.userData.thumbBox = particleThumbBox(shown, kind);
      if (!slotInfo.length) slotInfo[0] = { texture: '', txd: '', color: [255, 100, 0, 255] };
      group.userData.noSize = true;                         // only a marker: the model has no size of its own
    }
    group.userData.box = box;
    group.userData.radius = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
    group.userData.def = def;
    group.userData.txds = this.chainNames(def.txd);
    if (effects.length) this.effects.set(id, effects); else this.effects.delete(id);
    group.userData.slotInfo = Array.from({ length: slotInfo.length }, (_, i) => slotInfo[i] || { texture: '', txd: '' });
    group.userData.lastUsed = performance.now();
    return group;
  }

  // The broken parts of a vehicle (the pieces *_dam of its file), each one placed as the whole one: a group, empty when it has none. Read when they are
  // asked for: the map never shows them
  async brokenParts(id) {
    const def = this.gd.models.get(id), entry = def && this.gd.entry(def.model + '.dff'), out = new THREE.Group();
    if (!entry) return out;
    const [dff, chain] = await Promise.all([this.pool.run('dff', entry), this.txdChain(def.txd)]);
    const findTex = (name) => { for (const m of name ? chain : []) { const t = m.get(name); if (t) return t; } return null; };
    const place = (i) => {
      const f = dff.frames[i], r = f.rot, p = f.pos, m = new THREE.Matrix4().set(r[0], r[3], r[6], p[0], r[1], r[4], r[7], p[1], r[2], r[5], r[8], p[2], 0, 0, 0, 1);
      return f.parent >= 0 && f.parent !== i && f.parent < dff.frames.length ? place(f.parent).multiply(m) : m;
    };
    for (const a of dff.atomics) {
      const name = (dff.frames[a.frame]?.name || '').toLowerCase(), g = dff.geometries[a.geometry];
      if (!/_dam$/.test(name) || !g?.positions) continue;
      const mesh = this.buildMesh(g, def, findTex, true, dff.uvAnims);
      if (!mesh) continue;
      mesh.name = mesh.userData.frameName = name;
      mesh.applyMatrix4(place(a.frame));
      out.add(mesh);
    }
    return out;
  }

  // A model placed in the interiors of the game (the list is made once)
  isInteriorModel(id) {
    if (!this._interiorIds) this._interiorIds = new Set((this.gd?.instances || []).filter(i => i.interior > 0 && i.interior !== 13).map(i => i.id));
    return this._interiorIds.has(id);
  }

  buildMesh(g, def, findTex, isVehicle, uvAnims = null) {
    if (!g.groups.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    const samp = /samp/i.test(def.source || '');
    if (g.normals && !samp) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
    if (g.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
    // The objects that SA-MP adds (SAMP.ide: the panels of the kit, the stunt pieces...) have colors painted in their vertices (a dark half) and normals that
    // shade a panel in a diagonal wedge, but in the game they are one color: the colors and the normals are not used for them (every face is shaded flat).
    // The ones with the same color in all the vertices (the walls of wall001, the blocks of concrete) are lit by it, as the models of the game
    const prelit = !!g.colors && (!samp || oneColor(g.colors));
    if (prelit) {
      // the light painted by day and by night (world/gameLight.js mixes them); a model with no night colors keeps the ones of the day, as in the game
      geo.setAttribute('color', new THREE.BufferAttribute(g.colors, 4, true));
      geo.setAttribute('saNight', g.night ? new THREE.BufferAttribute(g.night, 4, true) : geo.attributes.color);
    }
    geo.setIndex(new THREE.BufferAttribute(g.index, 1));
    const modulate = (g.flags & 0x40) !== 0 || isVehicle || !prelit;
    const mats = [];
    const slots = [];
    for (const gr of g.groups) {
      const mat = g.materials[gr.material] || { color: [255, 255, 255, 255], texture: null };
      const tex = mat.texture ? findTex(mat.texture) : null;
      geo.addGroup(gr.start, gr.count, mats.length);
      slots.push(gr.material);
      const color = modulate ? mat.color : [255, 255, 255, mat.color[3]];
      const anim = (tex && mat.uvAnim && uvAnims?.find(u => u.name === mat.uvAnim)) || null;
      // The polished floors of the interiors (houses, safehouses, the lounge of CJ) are see-through (40% to 90%): the game draws the
      // room mirrored under them and the floor over it, or only the dark void of the interior. Here the map is under the interiors,
      // so such a floor is drawn whole (the parts facing up of a model of the interiors, not glass, not drawn last)
      const solid = mat.color[3] < 255 && !(def.flags & (FLAG_ALPHA1 | FLAG_ALPHA2)) && this.isInteriorModel(def.id) && upShare(g, gr) >= 0.9;
      mats.push(this.material(tex, color, def.flags, prelit, isVehicle, samp, anim, anim ? def.model + '/' + anim.name : '', solid, prelit && def.source === 'samsp-custom' && fadesIn(g, gr)));
    }
    // Without precomputed light the material uses lighting, which needs normals
    if (!g.normals && !prelit && !samp) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, mats);
    mesh.userData.slots = slots;
    mesh.userData.textures = slots.map(s => (g.materials[s]?.texture || '').toLowerCase());
    // The order of the game: the models marked to be drawn last (flags 4 and 8 of the IDE: shadows and stains laid on the floors,
    // glass, lights) come after everything else, the water included; other models with a see-through part come before them.
    // Drawn among the others, a shadow laid on a see-through floor could come first and keep the floor from being drawn under it
    mesh.renderOrder = (def.flags & (FLAG_ALPHA1 | FLAG_ALPHA2)) ? DRAW_LAST : mats.some(m => m.transparent) ? 1 : 0;
    return mesh;
  }

  addWheels(dff, group, def, findTex, frameMatrix) {
    const wheelAtomic = dff.atomics.find(a => /^wheel$/.test(dff.frames[a.frame]?.name || ''))
      || dff.atomics.find(a => /wheel/.test(dff.frames[a.frame]?.name || '') && !/dummy/.test(dff.frames[a.frame]?.name || ''));
    const dummies = dff.frames.map((f, i) => ({ f, i })).filter(x => /^wheel_[lr][fbm]_dummy$/.test(x.f.name));
    if (!dummies.length || !wheelAtomic) return;
    const wheelMesh = this.buildMesh(dff.geometries[wheelAtomic.geometry], def, findTex, true);
    if (!wheelMesh) return;
    for (const d of dummies) {
      if (dff.atomics.some(a => a.frame === d.i)) continue;
      const w = wheelMesh.clone();
      w.name = d.f.name.toLowerCase();
      w.userData = { ...wheelMesh.userData, frameName: d.f.name.toLowerCase(), isStockWheel: true };
      w.applyMatrix4(frameMatrix(d.i));
      if (/_l/.test(d.f.name)) { w.scale.x *= -1; w.updateMatrix(); }
      group.add(w);
    }
  }

  // Forgets every model and texture: the files of the game are other ones now (the mods of the Modloader that are shown changed)
  age = 0;
  reset() {
    this.age++;
    for (const t of this.ready.values()) freeModelParts(t);
    for (const m of [this.models, this.ready, this.sizes, this.clips, this.lights, this.effects, this.flashes, this.ifps]) m.clear();
    const pinned = this.pinnedTxds;
    this.pinnedTxds = null;
    this.releaseTxds(true);
    this.pinnedTxds = pinned;
  }

  // What is on the map now (scenes: given by app.js): the ids of the models, the geometries and the textures. A model or a texture freed while
  // it is drawn goes back to the graphics card at the next frame, and from there nothing would take it away anymore
  scenes = () => [];
  shownNow() {
    const ids = new Set(), geos = new Set(), maps = new Set();
    for (const s of this.scenes()) s?.traverse((o) => {
      const id = o.userData.def?.id ?? o.userData.pedRig?.model;
      if (id !== undefined) ids.add(id);
      if (!o.material) return;
      geos.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.map) maps.add(m.map);
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k].value; if (v?.isTexture) maps.add(v); }
      }
    });
    return { ids, geos, maps };
  }

  // Releases the least recently used models when over the limit (optimized for low RAM use). The ones just asked for stay, whoever waits for them
  // did not put them on the map yet; so do the ones something holds on purpose (held: the person of Test in editor)
  held = new Set();
  // The ones a command of an AI works with (ai/commands.js: loadModels) stay for a minute: the pictures of the catalog, made in between, do not free them. id -> until when
  asked = new Map();
  keepFor(ids, ms = 60000) { const now = performance.now(); for (const [id, end] of this.asked) if (end < now) this.asked.delete(id); for (const id of ids) this.asked.set(id, now + ms); }
  isAsked(id) { return this.asked.get(id) > performance.now(); }
  evict(keep, budget = 250) {
    const now = performance.now();
    const loaded = [...this.ready.entries()].filter(([, t]) => t);
    let removed = 0, shown = null;
    this.waiting = 0;                                                // the ones that stay only because they were used a moment ago
    const drawn = (id, t) => {
      shown ||= this.shownNow();
      if (shown.ids.has(id)) return true;
      let yes = false;
      t.traverse((o) => { if (o.geometry && shown.geos.has(o.geometry)) yes = true; });
      return yes;
    };
    if (loaded.length > budget) {
      loaded.sort((a, b) => a[1].userData.lastUsed - b[1].userData.lastUsed);
      for (const [id, t] of loaded) {
        if (loaded.length - removed <= budget * 0.85) break;
        if (keep.has(id) || this.held.has(id) || this.isAsked(id)) continue;
        if (now - t.userData.lastUsed < 5000) { this.waiting++; continue; }
        if (drawn(id, t)) continue;
        freeModelParts(t);
        for (const m of [this.ready, this.models, this.clips, this.lights, this.effects, this.flashes]) m.delete(id);
        removed++;
      }
    }
    this.releaseTxds(false, shown);
    return removed;
  }

  // Removes from memory (and the graphics card) the TXDs that no loaded model uses anymore, nor one that is still being made, nor something on
  // the map (the clothes of CJ, the paintjob of a car, the textures of another open project). all: these too (the files are other ones now)
  releaseTxds(all = false, shown = null) {
    const usedTxd = new Set(this.pinnedTxds ? this.pinnedTxds() : []);
    let cj = false;
    usedTxd.add('*vehicle');
    for (const t of this.ready.values()) if (t) for (const n of t.userData.txds || []) usedTxd.add(n);
    for (const id of this.models.keys()) {
      if (this.ready.has(id)) continue;
      const def = this.gd.models.get(id);
      for (const n of this.chainNames(def?.txd)) usedTxd.add(n);
      if (this.gd.cjParts && String(def?.model).toLowerCase() === 'cj') cj = true;
    }
    const onMap = (map) => {
      shown ||= this.shownNow();
      for (const info of map.values()) if (shown.maps.has(info.texture) || (info.sliding || []).some(k => shown.maps.has(this.sliding.get(k)?.texture))) return true;
      return false;
    };
    const gone = [];
    for (const [name, p] of this.txds) {
      if (usedTxd.has(name) || (cj && name.startsWith('cj:'))) continue;
      if (!all && (!p.map || onMap(p.map))) continue;                // (no map: still being read, and whoever asked for it is waiting)
      gone.push(name);
    }
    this.dropTxds(gone);
    this.trimTexts();                                                // (the texts of a project that was closed)
    return gone.length;
  }
  // TXDs taken out of memory, with the materials made with them
  gone = new WeakSet();             // the textures released
  dropTxds(names) {
    const dead = new Set();
    const drop = (map) => {
      for (const info of map.values()) {
        info.texture.dispose();
        dead.add(info.texture); this.gone.add(info.texture);
        for (const key of info.sliding || []) { const t = this.sliding.get(key)?.texture; this.sliding.delete(key); if (t) { t.dispose(); dead.add(t); } }
      }
    };
    const sweep = () => {
      if (!dead.size) return;
      for (const list of [this.materials, this.overrides]) for (const [key, m] of list) if (m.map && dead.has(m.map)) { m.dispose(); list.delete(key); }
      this.uploads = this.uploads.filter(t => !dead.has(t));
      dead.clear();
    };
    for (const name of names) {
      const p = this.txds.get(name);
      if (!p) continue;
      this.txds.delete(name);
      if (p.map) drop(p.map); else p.then((map) => { drop(map); sweep(); });
    }
    sweep();
  }

  // Marker for a model that does not exist in the game: dashed outline + clickable invisible box
  missingMarker() {
    const g = new THREE.Group();
    const lines = new THREE.LineSegments(this.missingEdges, this.missingMat);
    lines.computeLineDistances();
    g.add(lines);
    if (!this.pickMat) this.pickMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    g.add(new THREE.Mesh(this.placeholderGeo, this.pickMat));
    g.userData.missing = true;
    return g;
  }

  // The size of a loaded model in meters, [width (X), length (Y), height (Z)], from the box of its drawn parts (people
  // standing as in the map); null when it is not loaded yet or has nothing drawn (effects and other markers)
  sizeOf(id) {
    const t = this.ready.get(id);
    if (t && !this.sizes.has(id)) this.sizes.set(id, this.measure(id, t));
    return this.sizes.get(id) || null;
  }
  measure(id, t) {
    const box = t.userData.box;
    if (!box || box.isEmpty() || t.userData.noSize) return null;
    const s = box.getSize(new THREE.Vector3());
    let [x, y, z] = [s.x, s.y, s.z];
    if (this.gd.models.get(id)?.type === 'peds') {
      if (x > y && x > z) [x, z] = [z, x];
      else if (y > x && y > z) [y, z] = [z, y];
    }
    return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
  }

  // Light copy of the model (shares geometry and materials); still: without the animation of its parts
  instantiate(id, still = false) {
    const t = this.ready.get(id);
    if (!t) return null;
    t.userData.lastUsed = performance.now();
    const o = copyOf(t);
    const clip = still ? null : this.clips.get(id);
    if (clip) for (const m of o.children) if (m.userData.moves !== undefined) clip.follow(m, m.userData.moves);
    const def = this.gd.models.get(id);
    if (def?.type === 'peds') {
      const rawBox = t.userData.box;
      const sx = rawBox ? (rawBox.max.x - rawBox.min.x) : 0;
      const sy = rawBox ? (rawBox.max.y - rawBox.min.y) : 0;
      const sz = rawBox ? (rawBox.max.z - rawBox.min.z) : 0;

      if (sx > sy && sx > sz) {
        // Models whose original height is on the X axis (e.g. skins 163-166, 300-311)
        o.rotation.set(0, -Math.PI / 2, 0);
      } else if (sy > sx && sy > sz) {
        // Standard models whose original height is on the Y axis
        o.rotation.set(Math.PI / 2, Math.PI, 0);
      }
      o.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o);
      o.userData.box = b;
      o.userData.radius = b.getBoundingSphere(new THREE.Sphere()).radius || 1;
    }
    return o;
  }

  // A model's material indices and original textures (loads if needed)
  async slots(id) {
    const t = this.ready.get(id) || await this.getModel(id);
    return t?.userData.slotInfo || [];
  }

  // ---------- SA-MP material swaps ----------
  async overrideMaterial(orig, raw) {
    const ov = normalizeMaterial(raw);
    const sp = !!this.isSp?.(), key = orig.uuid + (sp ? '|sp|' : '|') + JSON.stringify(ov);
    if (this.overrides.has(key)) return this.overrides.get(key);
    const m = orig.clone();
    m.userData = { override: true };
    if (isText(ov)) {
      // The game only swaps the texture: the material color and the model light still apply
      // (on SA-MP signs the material color is 127,127,127 and the text looks grayish)
      m.map = materialTextTexture(ov);
      const bc = parseColor(ov.backColor);
      const isOpaque = ((bc >>> 24) & 255) === 255;
      m.transparent = !isOpaque;
      m.depthWrite = isOpaque;
      m.alphaTest = isOpaque ? 0 : 0.01;
      m.side = THREE.DoubleSide;
    } else if (isNoneTexture(ov)) {
      m.visible = false;
      m.transparent = true;
      m.opacity = 0;
      m.depthWrite = false;
      m.color.setRGB(0, 0, 0);
    } else {
      // The game swaps only the texture: the color of the material and the light painted on the model stay (measured in both modes)
      if (!keepsTexture(ov)) {
        const name = String(ov.texture).toLowerCase();
        let info = (await this.loadTxd(ov.txd)).get(name);
        if (!info) {
          const def = this.gd.models.get(ov.model);
          if (def) for (const map of await this.txdChain(def.txd)) { info = map.get(name); if (info) break; }
        }
        if (info) {
          m.map = orig.userData.sliding ? this.slidingOf(info, orig.userData.sliding.anim, orig.userData.sliding.animKey) : info.texture;
          m.alphaTest = info.alpha ? 0.5 : 0;
        } else {
          m.map = null; // texture that does not exist: the game shows the face without a texture
        }
      }
      const c = parseColor(ov.color);
      if (c !== 0) {
        // The color multiplies the texture and the alpha controls transparency. In SA-MP it takes the place of the color of the material, and the light painted on
        // the model goes away: the light of the loose objects takes its place (SA_LOOSE: world/gameLight.js). In the Singleplayer the texture itself is tinted
        const p = argbParts(c);
        if (sp) m.color.multiply(new THREE.Color(p.r / 255, p.g / 255, p.b / 255));
        else {
          m.color.setRGB(p.r / 255, p.g / 255, p.b / 255);
          if (m.vertexColors) { m.vertexColors = false; m.defines = { SA_LOOSE: 1 }; }
        }
        if (p.a < 255) { m.transparent = true; m.opacity = p.a / 255; m.depthWrite = p.a > 200; }
      }
      if (m.alphaTest && m.opacity < 1) m.alphaTest = Math.max(0.004, m.alphaTest * m.opacity);   // (the test is made on the alpha already multiplied by the opacity)
    }
    m.needsUpdate = true;
    this.overrides.set(key, m);
    if (this.overrides.size > 4000) for (const [k, old] of this.overrides) if (!old.userData.text) { this.overrides.delete(k); break; }
    if (isText(ov)) { m.userData.text = true; this.textKeys.push(key); this.trimTexts(); }
    return m;
  }
  // Each version of a text being typed has a picture of its own: the oldest ones are freed when they take too much, but not the ones on the map
  trimTexts() {
    const size = (k) => { const c = this.overrides.get(k)?.map?.image; return c ? c.width * c.height * 4 : 0; };
    let sum = 0;
    for (const k of this.textKeys) sum += size(k);
    const now = performance.now();
    if ((sum <= TEXT_BYTES && this.textKeys.length <= 300) || now - (this.textTrim || -1e9) < 3000) return;
    this.textTrim = now;
    const { maps } = this.shownNow(), last = this.textKeys.at(-1);     // (the last one is about to go on the map)
    let left = this.textKeys.length;
    this.textKeys = this.textKeys.filter((k) => {
      const old = this.overrides.get(k);
      if (!old) { left--; return false; }
      if (k === last || (sum <= TEXT_BYTES * 0.7 && left <= 200) || maps.has(old.map)) return true;
      sum -= size(k); left--;
      this.overrides.delete(k);
      old.map?.dispose();
      old.dispose();
      return false;
    });
  }

  // Applies the swaps to an already instantiated object
  async applyMaterials(obj, materials) {
    if (!materials || !materials.length) return;
    const byIndex = new Map();
    for (const ov of materials) byIndex.set(ov.index, ov);
    const meshes = [];
    obj.traverse(o => { if (o.isMesh && o.userData.slots) meshes.push(o); });
    for (const mesh of meshes) {
      const list = Array.isArray(mesh.material) ? [...mesh.material] : [mesh.material];
      let changed = false;
      for (let k = 0; k < list.length; k++) {
        const ov = byIndex.get(mesh.userData.slots[k]);
        if (!ov) continue;
        list[k] = await this.overrideMaterial(list[k], ov);
        changed = true;
      }
      if (!changed) continue;
      mesh.material = list;
      if (list.some(m => m.transparent && !m.depthWrite)) mesh.renderOrder = Math.max(mesh.renderOrder, DRAW_LAST);   // (the water would cover it)
    }
  }
}

// ---------------------------------------------------------------------------
// SetObjectMaterialText: draws the text on a texture of the chosen size
// (OBJECT_MATERIAL_SIZE_*), with background, bold, alignment and {RRGGBB} colors.
// Same as the SA-MP client: the font is created with D3DXCreateFont(height = fontsize), which is the
// line height (ascent + descent) and not the letter size. Center uses
// DT_CENTER | DT_VCENTER; left and right sit at the top of the texture. The measurements (height,
// ascent and width of each letter) come from Windows itself, with the same rounding as the game.
// ---------------------------------------------------------------------------
const gdiFonts = new Map();   // font -> measurements | false (no measurements) | Promise (requesting)
const gdiWaiters = new Map(); // font -> functions called when the measurements arrive
function gdiFont(font, size, bold, onReady) {
  const key = `${String(font).toLowerCase()}|${size}|${bold ? 1 : 0}`;
  const cur = gdiFonts.get(key);
  if (cur !== undefined && !(cur instanceof Promise)) return cur;
  if (onReady) {
    if (!gdiWaiters.has(key)) gdiWaiters.set(key, new Set());
    gdiWaiters.get(key).add(onReady);
  }
  if (!cur) {
    const q = `/api/gdifont?face=${encodeURIComponent(font)}&size=${size}&bold=${bold ? 1 : 0}`;
    gdiFonts.set(key, fetch(q).then(r => r.json()).catch(() => null).then(d => {
      gdiFonts.set(key, d && d.ok ? d : false);
      const cbs = gdiWaiters.get(key);
      gdiWaiters.delete(key);
      if (cbs) for (const cb of cbs) { try { cb(); } catch { /* texture already discarded */ } }
    }));
  }
  return null;
}

// Without the Windows measurements: approximates from the line height the browser reports
const cellMetrics = new Map();
function browserCell(ctx, font, bold, size) {
  const key = (bold ? 'b|' : 'n|') + font;
  let m = cellMetrics.get(key);
  if (!m) {
    ctx.font = `${bold ? 'bold ' : ''}100px "${font}", Arial, sans-serif`;
    const r = ctx.measureText('Hg');
    const asc = r.fontBoundingBoxAscent, desc = r.fontBoundingBoxDescent;
    m = asc > 0 && desc >= 0 ? { em: 100 / (asc + desc), asc: asc / (asc + desc) } : { em: 1 / 1.15, asc: 0.8 };
    cellMetrics.set(key, m);
  }
  return { face: font, height: size, ascent: m.asc * size, ppem: m.em * size, widths: null };
}

// onReady: called if the exact measurements had not arrived yet (to redraw)
export function drawMaterialText(ctx, t, w, h, onReady) {
  ctx.clearRect(0, 0, w, h);
  if (parseColor(t.backColor)) { ctx.fillStyle = cssColor(t.backColor); ctx.fillRect(0, 0, w, h); }
  const fontColor = parseColor(t.fontColor) ? cssColor(t.fontColor) : 'rgba(0,0,0,0)';
  const size = Math.max(1, Math.min(255, t.fontSize | 0));
  const fm = gdiFont(t.font, size, t.bold, onReady) || browserCell(ctx, t.font, t.bold, size);
  ctx.font = `${t.bold ? 'bold ' : ''}${fm.ppem}px "${fm.face}", "${t.font}", Arial, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const adv = (ch) => fm.widths?.[ch] ?? ctx.measureText(ch).width;
  // A line break at the very end does not count as one more line (DrawText of the game, with or without a color code after it)
  const lines = String(t.text).replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 1 && !lines[lines.length - 1].replace(/\{[0-9a-fA-F]{6}\}/g, '')) lines.pop();
  const top = t.align === 1 ? Math.floor((h - lines.length * fm.height) / 2) : 0;
  lines.forEach((line, li) => {
    const segs = colorSegments(line, fontColor);
    let width = 0;
    for (const sg of segs) for (const ch of sg.text) width += adv(ch);
    let x = t.align === 1 ? Math.floor((w - width) / 2) : t.align === 2 ? w - width : 0;
    const y = top + li * fm.height + fm.ascent;
    for (const sg of segs) {
      ctx.fillStyle = sg.color;
      for (const ch of sg.text) {
        if (ch !== ' ') ctx.fillText(ch, x, y);
        x += adv(ch);
      }
    }
  });
}

export function materialTextTexture(ov) {
  const t = normalizeMaterial(ov);
  const [w, h] = SIZE_PIXELS[t.size] || [256, 128];
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  drawMaterialText(ctx, t, w, h, () => { drawMaterialText(ctx, t, w, h); tex.needsUpdate = true; });
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = false;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// The SA-MP planes made for writing (19475-19483) have a fully see-through picture, so they cannot be seen in the map or
// in the thumbnails. While nothing is written or painted on them they are drawn as a light blue see-through shape, the
// one of the pieces shown while a build is being set up. Only the meshes of the item itself change (not the ones of
// items attached to it); off gives each mesh its own material back.
const WRITING_GHOST = new THREE.MeshBasicMaterial({ color: 0x5fb3ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
WRITING_GHOST.userData.shared = true;
const ghostOf = new WeakMap();
export function writingGhost(obj, on) {
  const uid = obj?.userData?.uid;
  obj?.traverse(m => {
    if (!m.isMesh || m.userData.selOverlay || m.userData.slotOverlay || m.userData.noPick) return;
    if (uid !== undefined && m.userData.uid !== undefined && m.userData.uid !== uid) return;
    if (on) {
      if (!ghostOf.has(m)) ghostOf.set(m, m.material);
      m.renderOrder = Math.max(m.renderOrder, DRAW_LAST);            // (the water would cover it)
      m.material = Array.isArray(m.material) ? m.material.map(() => WRITING_GHOST) : WRITING_GHOST;
    } else if (ghostOf.has(m)) { m.material = ghostOf.get(m); ghostOf.delete(m); }
  });
}

// ---------------------------------------------------------------------------
// Invisible objects, dummies and particle emitters:
// Creates a visible 3D geometric marker to allow display, click,
// gizmo and the standard red highlight when selected.
// ---------------------------------------------------------------------------
export function createInvisibleMarkerMesh(id, def, fx = null) {
  // Particle emitters: a small box on the point where the effect starts, out of the way of the effect
  if (fx || particleKind(def?.model)) { const pm = particleMarker(fx); pm.userData.isInvisibleMarker = true; pm.userData.isParticle = true; return pm; }
  const g = new THREE.Group();
  g.userData.isInvisibleMarker = true;

  // Stylized octahedral marker
  const geo = new THREE.OctahedronGeometry(0.55, 0);
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    color: 0xff7700,
    transparent: true,
    opacity: 0.70,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'invisible_marker';
  mesh.userData.slots = [0]; // Allows normal red highlighting and selection
  g.add(mesh);

  // Contorno aramado
  const wireGeo = new THREE.WireframeGeometry(geo);
  const wireMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
  const wire = new THREE.LineSegments(wireGeo, wireMat);
  wire.userData.noPick = true;
  g.add(wire);

  // Central core
  const coreGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.userData.noPick = true;
  g.add(core);

  for (const part of [mesh, wire, core]) part.userData.modelGpu = true;   // made for this model alone (see freeModelParts)
  return g;
}

// A model leaves memory: its geometry goes and, of the parts made for it alone (userData.modelGpu: the markers of the
// effects and of the invisible models), also their materials and pictures. The materials of the cache, shared with other
// models, and the pictures marked shared stay
// A copy of a model on the map: the geometry, the materials and the data of its parts are the ones of the model (three.js copies the data of each
// part through text: the weights of a person would be hundreds of KB a copy)
function copyOf(t) {
  const datas = [];
  t.traverse((o) => { datas.push(o.userData); o.userData = {}; });
  try {
    const c = t.clone(true);
    let n = 0;
    c.traverse((o) => { o.userData = { ...datas[n++] }; });
    return c;
  } finally {
    let n = 0;
    t.traverse((o) => { o.userData = datas[n++]; });
  }
}

export function freeModelParts(t) {
  if (t) freePedSpec(t);
  t?.traverse(o => {
    if (o.isMesh && o.geometry) o.geometry.dispose();
    if (!o.userData.modelGpu) return;
    if (!o.isSprite) o.geometry?.dispose();                         // (every THREE.Sprite shares one geometry)
    for (const m of [].concat(o.material || [])) {
      if (m.map && !m.map.userData?.shared) m.map.dispose();
      m.dispose();                                                   // (a name tag leaves the list of particlePreview.js)
    }
  });
}

// IPL quaternion (SA stores the conjugate) -> THREE.Quaternion
export function iplQuaternion(inst, out = new THREE.Quaternion()) {
  return out.set(-inst.qx, -inst.qy, -inst.qz, inst.qw);
}
