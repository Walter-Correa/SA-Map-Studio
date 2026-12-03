// SPDX-License-Identifier: MPL-2.0
// Converts DFF + TXD into Three.js objects, with a cache of models, textures and materials.
// File reading runs in a worker group (loader.worker.js); here only
// mesh assembly and sending textures to the graphics card remain.
import * as THREE from 'three';
import { particleEffect, particleExtras, particleKind, particleMarker, particleThumbBox } from './particlePreview.js';
import { prepDff, prepTxd } from './prep.js';
import { birthCenter, effectFiles } from './objectEffects.js';
import { ObjectClip, parseIfp, slidingTexture } from './objectAnim.js';
import { normalizeMaterial, isText, keepsTexture, isNoneTexture, parseColor, argbParts, SIZE_PIXELS, colorSegments, cssColor } from '../editor/materials.js';

const FLAG_ALPHA1 = 4, FLAG_ALPHA2 = 8, FLAG_NO_ZWRITE = 64, FLAG_NO_CULL = 2097152;
const GENERIC_TXD = { img: 'models/generic/vehicle.txd', offset: 0, size: 0 };

// Special vehicle paint colors -> neutral display colors
const PAINT_COLORS = {
  '60,255,0': [235, 235, 235], '255,0,175': [110, 110, 120], '0,255,255': [235, 235, 235],
  '255,0,255': [110, 110, 120], '255,175,0': [255, 140, 0], '0,255,200': [255, 140, 0],
  '185,255,0': [200, 0, 0], '255,60,0': [200, 0, 0],
};

// ---------------------------------------------------------------- worker group
class LoaderPool {
  constructor(gd, s3tc) {
    this.gd = gd;
    this.s3tc = s3tc;
    this.jobs = new Map();
    this.nextId = 1;
    this.workers = [];
    if (typeof Worker === 'undefined' || typeof location === 'undefined') return;
    const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(new URL('./loader.worker.js', import.meta.url), { type: 'module' });
        w.busy = 0;
        w.onmessage = (ev) => {
          const job = this.jobs.get(ev.data.id);
          if (!job) return;
          this.jobs.delete(ev.data.id);
          w.busy--;
          ev.data.ok ? job.resolve(ev.data.data) : job.reject(new Error(ev.data.error));
        };
        w.postMessage({ type: 'config', base: location.origin + gd.fs.base, s3tc });
        this.workers.push(w);
      } catch { /* no workers: everything runs on the main thread */ }
    }
  }

  async run(type, entry, extra = {}) {
    if (!this.workers.length) {
      // No worker (Node tests): same work, on the main thread
      const buf = await this.gd.fs.read(entry.img, entry.size ? entry.offset : undefined, entry.size || undefined);
      return type === 'dff' ? prepDff(buf, extra.ambient ?? 56).data : prepTxd(buf, this.s3tc).data;
    }
    let w = this.workers[0];
    for (const x of this.workers) if (x.busy < w.busy) w = x;
    w.busy++;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      w.postMessage({ id, type, entry, ...extra });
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
    this.sliding = new Map();   // key of a material whose picture slides -> { texture, anim } (see objectAnim.js)
    this.clips = new Map();     // id -> ObjectClip of the models with parts that move
    this.lights = new Map();    // id -> lights of the model, in its own coordinates (see objectLights.js)
    this.effects = new Map();   // id -> particle effects of the model ({ name, at }), in its own coordinates (see objectEffects.js)
    this.ifps = new Map();      // animation file -> Promise<Map(animation -> parts)>
    this.genericTxd = null;
    this.ambient = 56;
    this.uploads = [];          // textures waiting to be sent to the graphics card
    this.placeholderGeo = new THREE.BoxGeometry(1, 1, 1);
    this.missingEdges = new THREE.EdgesGeometry(this.placeholderGeo);
    this.missingMat = new THREE.LineDashedMaterial({ color: 0xd9534f, dashSize: 0.12, gapSize: 0.08 });
    this.anisotropy = Math.min(4, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  }

  // ---------- Texturas ----------
  makeTexture(t) {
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
    this.uploads.push(tex);
    return { texture: tex, alpha: t.alpha };
  }

  loadTxdEntry(key, entry) {
    let p = this.txds.get(key);
    if (!p) {
      p = (entry ? this.pool.run('txd', entry) : Promise.resolve([])).then(list => {
        const map = new Map();
        for (const t of list) {
          try { const info = this.makeTexture(t); info.txd = key; info.name = t.name; map.set(t.name, info); } catch { /* ignora */ }
        }
        return map;
      }).catch(() => new Map());
      this.txds.set(key, p);
    }
    return p;
  }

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
  // anim, animKey: how its picture slides, when it does
  material(texInfo, color, flags, prelit, isVehicle, flat, anim = null, animKey = '') {
    let c = color;
    let carColor = 0;
    if (isVehicle) {
      if (c[0] === 60 && c[1] === 255 && c[2] === 0) carColor = 1;
      else if (c[0] === 255 && c[1] === 0 && c[2] === 175) carColor = 2;
      const pc = PAINT_COLORS[c[0] + ',' + c[1] + ',' + c[2]];
      if (pc) c = [...pc, c[3]];
    }
    const key = (texInfo ? texInfo.texture.uuid : '-') + '|' + c.join(',') + '|' + flags + '|' + (prelit ? 1 : 0) + '|' + (flat ? 1 : 0) + '|' + carColor + (anim ? '|' + animKey : '');
    let m = this.materials.get(key);
    if (m) return m;
    const params = {
      color: new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255),
      map: !texInfo ? null : anim ? this.slidingOf(texInfo, anim, animKey) : texInfo.texture,
      side: (flags & FLAG_NO_CULL) ? THREE.DoubleSide : THREE.FrontSide,
    };
    const transparentMat = c[3] < 255 || (flags & (FLAG_ALPHA1 | FLAG_ALPHA2));
    if (texInfo?.alpha || transparentMat) {
      params.alphaTest = (flags & (FLAG_ALPHA1 | FLAG_ALPHA2)) ? 0.02 : 0.5;
      if (transparentMat) { params.transparent = true; params.opacity = c[3] / 255; params.depthWrite = !(flags & FLAG_NO_ZWRITE); }
      if (flags & FLAG_ALPHA2) params.blending = THREE.AdditiveBlending;
    }
    if (prelit) {
      params.vertexColors = true;
      m = new THREE.MeshBasicMaterial(params);
    } else {
      if (flat) params.flatShading = true;
      m = new THREE.MeshLambertMaterial(params);
    }
    m.userData.shared = true;
    m.userData.carColor = carColor;
    if (anim) m.userData.sliding = { anim, animKey };      // (a texture put in its place slides too)
    this.materials.set(key, m);
    return m;
  }

  // ---------- Modelos ----------
  getModel(id) {
    let p = this.models.get(id);
    if (!p) {
      p = this.buildModel(id).then(t => { this.ready.set(id, t); if (t) this.sizes.set(id, this.measure(id, t)); return t; })
        .catch(err => { console.warn('Modelo', id, err); this.ready.set(id, null); return null; });
      this.models.set(id, p);
    }
    return p;
  }

  // Carl Johnson, built from the game's own clothes (player.img): [dff, txd, texture of each material]
  static CJ_LOOK = [
    ['head', 'player_face', ['face', 'face']],
    ['vest', 'vest', ['vest']],
    ['torso', 'hands', ['torso8bit']],
    ['hands', 'hands', ['torso8bit']],
    ['jeans', 'jeansdenim', ['legs']],
    ['sneaker', 'sneakerbincblk', ['sneakerbincblk']],
  ];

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

  async buildCj(id, def) {
    const parts = this.gd.cjParts;
    const group = new THREE.Group();
    group.name = def.model;
    for (const [dffName, txdName, texNames] of ModelCache.CJ_LOOK) {
      const [dff, texMap] = await Promise.all([
        this.pool.run('dff', parts.get(dffName + '.dff'), { ambient: this.ambient }),
        this.loadTxdEntry('cj:' + txdName, parts.get(txdName + '.txd')),
      ]);
      const world = dff.frames.map(() => null);
      const frameMatrix = (i) => {
        if (world[i]) return world[i];
        const f = dff.frames[i];
        const m = new THREE.Matrix4().set(
          f.rot[0], f.rot[3], f.rot[6], f.pos[0],
          f.rot[1], f.rot[4], f.rot[7], f.pos[1],
          f.rot[2], f.rot[5], f.rot[8], f.pos[2],
          0, 0, 0, 1);
        world[i] = (f.parent >= 0 && f.parent !== i && f.parent < dff.frames.length) ? frameMatrix(f.parent).clone().multiply(m) : m;
        return world[i];
      };
      for (const a of dff.atomics) {
        const g = dff.geometries[a.geometry];
        if (!g || !g.positions) continue;
        g.materials.forEach((mt, i) => { mt.texture = texNames[i] || texNames[0]; });
        const mesh = this.buildMesh(g, def, (n) => texMap.get(n) || null, false);
        if (!mesh) continue;
        mesh.name = (dff.frames[a.frame]?.name || '').toLowerCase();
        if (g.skin) { mesh.userData.skin = g.skin; group.userData.frames = dff.frames; }
        mesh.userData.frameName = mesh.name;
        const fm = frameMatrix(a.frame);
        mesh.userData.frameMatrix = fm.clone();
        // The clothes are skinned: each vertex goes through the bones of the skeleton in the file (its own rest pose)
        const root = dff.frames.find(f => f.hanim);
        if (g.skin && root) this.skinInPlace(mesh, g.skin, dff.frames, root, frameMatrix);
        else mesh.applyMatrix4(fm);
        // The clothes sit over the skin of the same body part: they win the depth test where both are at the same place
        if (dffName === 'vest' || dffName === 'sneaker') {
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
    const [dff, chain] = await Promise.all([this.pool.run('dff', entry, { ambient: this.ambient }), this.txdChain(def.txd)]);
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

  buildMesh(g, def, findTex, isVehicle, uvAnims = null) {
    if (!g.groups.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    const samp = /samp/i.test(def.source || '');
    if (g.normals && !samp) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
    if (g.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
    // The objects that SA-MP adds (SAMP.ide: the panels of the kit, the stunt pieces...) have colors painted in their vertices (a dark half) and normals that
    // shade a panel in a diagonal wedge, but in the game they are one color: the colors and the normals are not used for them (every face is shaded flat)
    const prelit = !!g.colors && !samp;
    if (prelit) geo.setAttribute('color', new THREE.BufferAttribute(g.colors, 4, true));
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
      mats.push(this.material(tex, color, def.flags, prelit, isVehicle, samp, anim, anim ? def.model + '/' + anim.name : ''));
    }
    // Without precomputed light the material uses lighting, which needs normals
    if (!g.normals && !prelit && !samp) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, mats);
    mesh.userData.slots = slots;
    if (mats.some(m => m.transparent)) mesh.renderOrder = 1;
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

  // Releases the least recently used models when over the limit (optimized for low RAM use).
  evict(keep, budget = 250) {
    const loaded = [...this.ready.entries()].filter(([, t]) => t);
    let removed = 0;
    if (loaded.length > budget) {
      loaded.sort((a, b) => a[1].userData.lastUsed - b[1].userData.lastUsed);
      for (const [id, t] of loaded) {
        if (loaded.length - removed <= budget * 0.85) break;
        if (keep.has(id)) continue;
        freeModelParts(t);
        this.ready.delete(id);
        this.models.delete(id);
        removed++;
      }
    }
    this.releaseTxds();
    return removed;
  }

  // Removes from memory (and the graphics card) the TXDs that no loaded model uses anymore
  releaseTxds() {
    const usedTxd = new Set(this.pinnedTxds ? this.pinnedTxds() : []);
    usedTxd.add('*vehicle');
    for (const t of this.ready.values()) if (t) for (const n of t.userData.txds || []) usedTxd.add(n);
    let freed = 0;
    for (const [name, p] of this.txds) {
      if (usedTxd.has(name)) continue;
      this.txds.delete(name);
      freed++;
      p.then(map => {
        const dead = new Set();
        for (const info of map.values()) {
          info.texture.dispose();
          dead.add(info.texture.uuid);
          for (const key of info.sliding || []) { const t = this.sliding.get(key)?.texture; this.sliding.delete(key); if (t) { t.dispose(); dead.add(t.uuid); } }
        }
        for (const [key, m] of this.materials) {
          if (m.map && dead.has(m.map.uuid)) {
            m.dispose();
            this.materials.delete(key);
          }
        }
        for (const [key, m] of this.overrides) {
          if (m.map && dead.has(m.map.uuid)) {
            m.dispose();
            this.overrides.delete(key);
          }
        }
      }).catch(() => {});
    }
    return freed;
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
    const o = t.clone(true);
    o.userData = { ...t.userData };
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
    const key = orig.uuid + '|' + JSON.stringify(ov);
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
      if (!keepsTexture(ov)) {
        const name = String(ov.texture).toLowerCase();
        let info = (await this.loadTxd(ov.txd)).get(name);
        if (!info) {
          const def = this.gd.models.get(ov.model);
          if (def) for (const map of await this.txdChain(def.txd)) { info = map.get(name); if (info) break; }
        }
        if (info) {
          m.map = orig.userData.sliding ? this.slidingOf(info, orig.userData.sliding.anim, orig.userData.sliding.animKey) : info.texture;
          m.color.setRGB(1, 1, 1);
          m.alphaTest = info.alpha ? 0.5 : 0;
        } else {
          m.map = null; // texture that does not exist: the game shows the face without a texture
        }
        // The new texture covers the whole piece evenly: without the shadows/colors painted into the
        // original model (precomputed light), which darkened parts of the object
        if (m.vertexColors) { m.vertexColors = false; m.color.setRGB(0.92, 0.92, 0.92); }
      }
      const c = parseColor(ov.color);
      if (c !== 0) {
        // In SA-MP the color multiplies the texture and the alpha controls transparency
        const p = argbParts(c);
        m.color.setRGB(p.r / 255, p.g / 255, p.b / 255);
        if (p.a < 255) { m.transparent = true; m.opacity = p.a / 255; m.depthWrite = p.a > 200; }
      }
    }
    m.needsUpdate = true;
    this.overrides.set(key, m);
    if (this.overrides.size > 4000) this.overrides.delete(this.overrides.keys().next().value);
    return m;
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
      if (changed) mesh.material = list;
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
export function freeModelParts(t) {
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
