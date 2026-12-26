// SPDX-License-Identifier: MPL-2.0
// Procedural ground vegetation renderer (GTA SA plants.dat grass + procobj.dat bushes/cacti/rocks).
// Reads COL collision triangles on demand for nearby terrain instances, matching the surface material IDs
// from data/surfinfo.dat against data/plants.dat and data/procobj.dat.
import * as THREE from 'three';
import { iplQuaternion } from './models.js';
import { listColBlocks, colFaces } from '../formats/rwwrite.js';
import { colIndex } from './colIndex.js';

const GRASS_RADIUS = 95;
const PROCOBJ_RADIUS = 120;
const MAX_GRASS_TOTAL = 18000;
const MAX_GRASS_PER_TRI = 96;
const MAX_PROCOBJ_TOTAL = 360;
const MAX_PROCOBJ_PER_TRI = 12;
const REBUILD_MOVE_SQ = 36; // 6 m camera move before rebuilding
const R2D = 180 / Math.PI;

const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const normDeg = (a) => { let v = ((a % 360) + 360) % 360; if (v > 359.99995) v = 0; return round(v, 4); };

export const vegTriKey = (modelName, faceIndex) => `${String(modelName || '').toLowerCase()}:${faceIndex | 0}`;

// A surfinfo.dat line: name, adhesion group, tyre grip, wet grip, skidmark, friction effect, 29 flags, bullet effect and audio name.
// The flags 27 and 28 say whether the surface creates plants and objects; the game also needs the surface in plants.dat or procobj.dat.
const PROC_PLANT = 32, PROC_OBJ = 33, LAST_COMPARED = 35;

function parseSurfInfo(text) {
  const byName = new Map();
  const byId = new Map();
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim();
    if (!s || s.startsWith(';') || s.startsWith('#')) continue;
    const cols = s.split(/\s+/);
    const name = cols[0].toUpperCase();
    byName.set(name, rows.length);
    byId.set(rows.length, name);
    rows.push(cols);
  }
  return { byName, byId, rows };
}

// The surfaces named on the lines of plants.dat (with a density) or procobj.dat
function surfacesIn(text, minCols, densityCol, surfMap) {
  const out = new Set();
  for (const raw of (text || '').split(/\r?\n/)) {
    const p = raw.split(/[;#]/)[0].trim().split(/\s+/);
    if (p.length < minCols) continue;
    if (densityCol >= 0 && !(parseFloat(p[densityCol]) > 0)) continue;
    const id = surfMap.get(p[0].toUpperCase());
    if (id !== undefined) out.add(id);
  }
  return out;
}

const flagOn = (cols, at) => cols.length > at && cols[at] !== '0';

// What each surface does about vegetation in the user's own data files: makesPlants/makesObjects (what the game draws)
// and clean (a surface that can never make any)
function vegSurfaceInfo(surfText, plantsText, procText) {
  const surf = parseSurfInfo(surfText);
  const inPlants = surfacesIn(plantsText, 18, 17, surf.byName), inProc = surfacesIn(procText, 14, -1, surf.byName);
  const makesPlants = new Set(), makesObjects = new Set(), clean = [];
  surf.rows.forEach((cols, id) => {
    const flagged = cols.length > PROC_OBJ;
    if (inPlants.has(id) && (!flagged || flagOn(cols, PROC_PLANT))) makesPlants.add(id);
    if (inProc.has(id) && (!flagged || flagOn(cols, PROC_OBJ))) makesObjects.add(id);
    if (!inPlants.has(id) && !inProc.has(id) && !flagOn(cols, PROC_PLANT) && !flagOn(cols, PROC_OBJ)) clean.push(id);
  });
  return { surf, inPlants, inProc, makesPlants, makesObjects, clean };
}

// The surface each vegetation surface becomes in a patched collision: one that makes no vegetation, of the same adhesion group
// (the grip of the tyres and of the feet), with as many of the other properties equal as possible. Map(surface id -> new id).
export async function vegSurfaceSwaps(fs) {
  const [surfText, plantsText, procText] = await Promise.all(['surfinfo', 'plants', 'procobj'].map(n => fs.tryText(`data/${n}.dat`)));
  if (!surfText) return new Map();
  const { surf, makesPlants, makesObjects, clean } = vegSurfaceInfo(surfText, plantsText, procText);
  const out = new Map();
  for (const id of new Set([...makesPlants, ...makesObjects])) {
    const cols = surf.rows[id];
    let best = -1, bestScore = -1;
    for (const c of clean) {
      const other = surf.rows[c];
      let score = other[1] === cols[1] ? 1000 : 0;
      for (let k = 2; k <= LAST_COMPARED; k++) if (k !== PROC_PLANT && k !== PROC_OBJ && other[k] === cols[k]) score++;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best >= 0) out.set(id, best);
  }
  return out;
}

// A copy of a COL archive (or of one block of it) where the chosen faces of the chosen models get another surface.
// facesByModel: Map(lowercase model name -> Set of face indexes); swaps: Map(surface id -> new id). Returns { bytes, patched }.
export function patchColFaces(buffer, facesByModel, swaps) {
  const bytes = new Uint8Array(buffer.slice(0));
  let patched = 0;
  for (const block of listColBlocks(bytes.buffer)) {
    const faces = facesByModel.get(block.name);
    if (!faces?.size) continue;
    const col = colFaces(bytes.buffer, block);
    if (!col) continue;
    for (const fi of faces) {
      if (fi < 0 || fi >= col.matAt.length) continue;
      const to = swaps.get(bytes[col.matAt[fi]]);
      if (to === undefined) continue;
      bytes[col.matAt[fi]] = to;
      patched++;
    }
  }
  return { bytes, patched };
}

// Fast deterministic PRNG (Mulberry32) so vegetation stays fixed in world space
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function parsePlantsDat(text, surfMap) {
  // Map surfaceId -> Map(pcdId -> def), matching GTA SA where duplicate (surface, pcdId) overwrites
  const bySurf = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split(/[;#]/)[0].trim();
    if (!line) continue;
    const p = line.split(/\s+/);
    if (p.length < 18) continue;
    const surfId = surfMap.get(p[0].toUpperCase());
    if (surfId === undefined) continue;
    const density = parseFloat(p[17]);
    if (!Number.isFinite(density) || density <= 0) continue;
    const pcdId = parseInt(p[1], 10) || 0;
    const slot = parseInt(p[2], 10) || 0;
    const modelId = parseInt(p[3], 10) || 0;
    const uvOff = parseInt(p[4], 10) || 0;
    const r = Math.min(255, Math.max(0, parseInt(p[5], 10) || 255));
    const g = Math.min(255, Math.max(0, parseInt(p[6], 10) || 255));
    const b = Math.min(255, Math.max(0, parseInt(p[7], 10) || 255));
    const intensity = Math.min(255, Math.max(0, parseInt(p[8], 10) || 255));
    const varI = Math.max(0, parseInt(p[9], 10) || 0);
    const alpha = Math.min(255, Math.max(0, parseInt(p[10], 10) || 128));
    const sclXY = parseFloat(p[11]) || 1.0;
    const sclZ = parseFloat(p[12]) || 1.0;
    const sclVarXY = Math.max(0, parseFloat(p[13]) || 0);
    const sclVarZ = Math.max(0, parseFloat(p[14]) || 0);
    let slots = bySurf.get(surfId);
    if (!slots) bySurf.set(surfId, (slots = new Map()));
    slots.set(pcdId, {
      pcdId, slot, modelId, uvOff,
      r, g, b, intensity, varI, alpha,
      sclXY, sclZ, sclVarXY, sclVarZ, density,
    });
  }
  const out = new Map();
  for (const [surfId, slots] of bySurf) out.set(surfId, [...slots.values()]);
  return out;
}

function parseProcObjDat(text, surfMap, gd) {
  const out = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split(/[;#]/)[0].trim();
    if (!line) continue;
    const p = line.split(/\s+/);
    if (p.length < 14) continue;
    const surfId = surfMap.get(p[0].toUpperCase());
    if (surfId === undefined) continue;
    const modelName = p[1].toLowerCase();
    const def = gd.modelByName.get(modelName);
    if (!def || !gd.entries.has(def.model + '.dff')) continue;
    const spacing = parseFloat(p[2]);
    if (!Number.isFinite(spacing) || spacing <= 0.1) continue;
    const entry = {
      modelId: def.id,
      modelName,
      spacing,
      minDist: parseFloat(p[3]) || 50,
      minRot: parseFloat(p[4]) || 0,
      maxRot: parseFloat(p[5]) || 360,
      minScl: parseFloat(p[6]) || 1,
      maxScl: parseFloat(p[7]) || 1,
      minSclZ: parseFloat(p[8]) || 1,
      maxSclZ: parseFloat(p[9]) || 1,
      zOffMin: parseFloat(p[10]) || 0,
      zOffMax: parseFloat(p[11]) || 0,
      align: parseInt(p[12], 10) !== 0,
      useGrid: parseInt(p[13], 10) !== 0,
    };
    let list = out.get(surfId);
    if (!list) out.set(surfId, (list = []));
    list.push(entry);
  }
  return out;
}

// The faces of the models of one COL archive whose surface makes vegetation (only the models `want` accepts).
// Returns Map(lowercase model name -> { colFile, verts, tris: Uint32Array(5 per face: a, b, c, surface, face index), bounds }).
function vegFacesOf(buf, wantedSurfaces, colFile, want) {
  const out = new Map();
  const bytes = new Uint8Array(buf);
  for (const block of listColBlocks(buf)) {
    if (!want(block.name)) continue;
    const col = colFaces(buf, block);
    if (!col) continue;
    const kept = [];
    const nVerts = col.verts.length / 3;
    for (let fi = 0; fi < col.matAt.length; fi++) {
      const mat = bytes[col.matAt[fi]];
      if (!wantedSurfaces.has(mat)) continue;
      const a = col.faces[fi * 3], b = col.faces[fi * 3 + 1], c = col.faces[fi * 3 + 2];
      if (a < nVerts && b < nVerts && c < nVerts) kept.push(a, b, c, mat, fi);
    }
    if (kept.length) out.set(block.name, { colFile, verts: col.verts, tris: new Uint32Array(kept), bounds: col.bounds });
  }
  return out;
}

export class ProceduralVegetation {
  constructor(gamedata, models, streamer, scene) {
    this.gd = gamedata;
    this.models = models;
    this.streamer = streamer;
    this.root = new THREE.Group();
    this.root.name = 'vegetacao_procedural';
    this.root.visible = false;
    scene.add(this.root);
    this.root.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)

    this.grassGroup = new THREE.Group();
    this.procGroup = new THREE.Group();
    this.root.add(this.grassGroup, this.procGroup);

    this.enabled = false;
    this.initPromise = null;
    this.ready = false;

    this.surfNameById = new Map();
    this.plantsBySurf = new Map();
    this.procBySurf = new Map();
    this.wantedSurfaces = new Set();

    // Set of cleared COL triangle keys ("modelName:faceIndex") synced from active project
    this.clearedKeys = new Set();
    this.strokeKeys = null;        // the ones a brush is taking away now, before they go into the project (ui/demolish.js)
    this.onRebuild = null;

    // Grass templates: key "slot_modelId" -> BufferGeometry; textures: key "slot_uvOff" -> Texture
    this.grassGeos = new Map();
    this.grassMats = new Map();
    this.grassTextures = [];

    // The COL archive of each model (shared index); an archive is read when a model of it is first near the camera
    this.colIndex = null;
    this.loadedCols = new Set();
    this.loadingCols = new Map();  // archive -> the reading of it
    this.colByModel = new Map(); // modelNameLower -> { colFile, verts, tris, bounds }

    // Active procobj model IDs (kept pinned in ModelCache while visible)
    this.activeProcModelIds = new Set();
    this.pendingProcModels = new Set();

    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.lastShownCount = -1;
    this.lastHiddenSize = -1;
    this.lastUpdate = -1000;
    this.dirty = true;

    // Reusable math scratch objects
    this._q = new THREE.Quaternion();
    this._qAlign = new THREE.Quaternion();
    this._qYaw = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'ZXY');
    this._m4 = new THREE.Matrix4();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._e1 = new THREE.Vector3();
    this._e2 = new THREE.Vector3();
    this._norm = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 0, 1);
    this._pos = new THREE.Vector3();
    this._scl = new THREE.Vector3();
    this._col = new THREE.Color();
    this._tri = new THREE.Triangle();
    this._closest = new THREE.Vector3();
  }

  keepModelIds() {
    return this.enabled ? [...this.activeProcModelIds] : [];
  }

  // The bushes and rocks can always be clicked; the grass (which lies over the ground) only when asked for
  pickables(withGrass = false) {
    if (!this.enabled || !this.ready) return [];
    return withGrass ? [...this.procGroup.children, ...this.grassGroup.children] : [...this.procGroup.children];
  }

  findLiveProcNode(selId) {
    if (!selId) return null;
    for (const child of this.procGroup.children) {
      if (child.userData?.vegItem?.selId === selId) return child;
    }
    return null;
  }

  // The removals of the project: one entry per terrain model, with the faces whose vegetation was removed
  setCleared(vegRemovedList) {
    const next = new Set();
    for (const r of (vegRemovedList || [])) {
      if (r?.model) for (const f of r.faces || []) next.add(vegTriKey(r.model, f));
    }
    let same = next.size === this.clearedKeys.size;
    if (same) {
      for (const k of next) if (!this.clearedKeys.has(k)) { same = false; break; }
    }
    if (same) return;
    this.clearedKeys = next;
    this.dirty = true;
    this.lastUpdate = -1000;
  }

  // What fn() finds, with the removals of another list (the draft of the AI) in place of the ones of the project
  withRemovals(list, fn) {
    const was = this.clearedKeys;
    this.clearedKeys = new Set((list || []).flatMap(r => (r.faces || []).map(f => vegTriKey(r.model, f))));
    try { return fn(); } finally { this.clearedKeys = was; }
  }

  // The faces a brush took in this stroke (whatever has has(key)); null: the stroke is over
  setStroke(keys) {
    if (!keys && !this.strokeKeys) return;
    this.strokeKeys = keys;
    this.dirty = true;
  }

  // Are the vegetation faces of these pieces of the map in memory? What is missing starts being read, also with the vegetation hidden in the View menu
  fetch(insts) {
    if (!this.ready) { this.ensureInit(); return this.tried; }                       // (it could not be read: there is nothing to wait for)
    let all = true;
    for (const inst of insts) {
      const file = this.colIndex.get(String(inst.def.model).toLowerCase())?.file;
      if (file && !this.loadedCols.has(file)) { all = false; this._loadColFile(file); }
    }
    return all;
  }

  // The same, waiting for them
  async read(insts) {
    await this.ensureInit();
    while (!this.fetch(insts) && this.loadingCols.size) await Promise.all(this.loadingCols.values());
  }

  // The pieces of the map there may be vegetation on around a place
  piecesNear(x, y, z, radius) { return this.streamer.instancesNear(x, y, z, radius + 260).filter(i => !i.isLod && this.streamer.instanceVisibleByFilter(i)); }

  // The vegetation inside a circle on the map, up to `tall` m above and below the place: { list, wait: some of it is still being read }
  inCircle(x, y, z, radius, tall) {
    const insts = this.piecesNear(x, y, z, radius), wait = !this.fetch(insts), tri = this._tri, near = this._closest, mid = this._mid ||= new THREE.Vector3();
    mid.set(x, y, 0);
    const list = this.trisOf(insts, (a, b, c) => {
      if (Math.min(a.z, b.z, c.z) > z + tall || Math.max(a.z, b.z, c.z) < z - tall) return false;
      tri.a.set(a.x, a.y, 0); tri.b.set(b.x, b.y, 0); tri.c.set(c.x, c.y, 0);
      return tri.closestPointToPoint(mid, near).distanceToSquared(mid) <= radius * radius;
    }, (at, r) => Math.hypot(at.x - x, at.y - y) <= radius + r);
    return { list, wait };
  }

  // The un-cleared faces of these pieces of the map that `ok(a, b, c)` accepts (their corners in the world), as entries that can be selected. A face
  // belongs to the model: with two copies of it there, the entry has the triangle of both. of: the index of each piece. near(middle, half of the
  // size): may the piece have any
  trisOf(insts, ok, near = null) {
    const found = new Map(), a = this._vA, b = this._vB, c = this._vC, at = new THREE.Vector3();
    for (const inst of insts) {
      const modelName = inst.def.model, col = this.colByModel.get(modelName);
      if (!col) continue;
      const q = iplQuaternion(inst, this._q), { verts, tris, bounds: box } = col;
      if (near && !near(at.set((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2).applyQuaternion(q).add(inst), Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2)) continue;
      for (let i = 0; i < tris.length; i += 5) {
        const corner = (v, k) => v.set(verts[tris[i + k] * 3], verts[tris[i + k] * 3 + 1], verts[tris[i + k] * 3 + 2]).applyQuaternion(q).add(inst);
        corner(a, 0); corner(b, 1); corner(c, 2);
        // (a wall or a ceiling has none)
        const size = this._norm.crossVectors(this._e1.subVectors(b, a), this._e2.subVectors(c, a)).length();
        if (size < 0.05 || Math.abs(this._norm.z) / size < 0.35 || !ok(a, b, c)) continue;
        const triKey = vegTriKey(modelName, tris[i + 4]);
        if (this.isGone(triKey)) continue;
        const was = found.get(triKey), triVerts = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
        if (was) { was.triVerts.push(...triVerts); was.of.push(inst.index); continue; }
        found.set(triKey, {
          kind: 'grass', selId: `grass:${triKey}`, triKey, colFile: col.colFile, modelName, faceIndex: tris[i + 4],
          surfId: tris[i + 3], surfName: this.surfNameById.get(tris[i + 3]) || `SURF_${tris[i + 3]}`, area: round(size / 2, 1),
          x: round((a.x + b.x + c.x) / 3, 3), y: round((a.y + b.y + c.y) / 3, 3), z: round((a.z + b.z + c.z) / 3, 3), triVerts, of: [inst.index],
        });
      }
    }
    return [...found.values()];
  }

  isGone(key) { return this.clearedKeys.has(key) || !!this.strokeKeys?.has(key); }

  // Returns all un-cleared procedural COL triangles intersecting a sphere centered at (x, y, z) with given radius.
  findTrisInRadius(x, y, z, radius) {
    const r = Math.max(0.5, +radius || 10), mid = new THREE.Vector3(x, y, z);
    return this.trisOf(this.piecesNear(x, y, z, r), (a, b, c) => this._tri.set(a, b, c).closestPointToPoint(mid, this._closest).distanceToSquared(mid) <= r * r, (at, half) => at.distanceTo(mid) <= half + r);
  }

  // Counts the un-cleared upward-facing vegetation triangles of a terrain model or COL archive
  countGroupTris(target = {}) { return this.findTrisByGroup(target, true); }

  // Selectable vegetation entries for all un-cleared triangles of a terrain model or COL archive. A triangle belongs to the model,
  // so its entry carries the triangle of every placed copy of the model (triVerts: 9 numbers per copy). count: only how many.
  findTrisByGroup({ modelName = null, colFile = null } = {}, count = false) {
    const targetModel = modelName ? String(modelName).toLowerCase() : null;
    const targetCol = colFile ? String(colFile).toLowerCase() : null;
    const wanted = new Map();
    for (const [mName, col] of this.colByModel) {
      if (targetModel && mName !== targetModel) continue;
      if (targetCol && col.colFile !== targetCol) continue;
      wanted.set(mName, col);
    }
    if (!wanted.size) return count ? 0 : [];

    // every placed (non-LOD) copy of each model, to put its triangles in world space
    const instByModel = new Map();
    for (const inst of this.gd.instances || []) {
      if (inst.isLod) continue;
      const mName = inst.def?.model;
      if (!mName || !wanted.has(mName)) continue;
      if (!instByModel.has(mName)) instByModel.set(mName, []);
      instByModel.get(mName).push({ inst, q: iplQuaternion(inst, new THREE.Quaternion()) });
    }

    const items = [];
    let found = 0;
    for (const [mName, col] of wanted) {
      const places = instByModel.get(mName) || [null];
      const { verts, tris } = col;
      const triCount = (tris.length / 5) | 0;
      for (let ti = 0; ti < triCount; ti++) {
        const t5 = ti * 5;
        const faceIndex = tris[t5 + 4];
        const triKey = vegTriKey(mName, faceIndex);
        if (this.clearedKeys.has(triKey)) continue;
        const ia = tris[t5] * 3, ib = tris[t5 + 1] * 3, ic = tris[t5 + 2] * 3;
        const triVerts = [];
        let center = null;
        for (const place of places) {
          this._vA.set(verts[ia], verts[ia + 1], verts[ia + 2]);
          this._vB.set(verts[ib], verts[ib + 1], verts[ib + 2]);
          this._vC.set(verts[ic], verts[ic + 1], verts[ic + 2]);
          if (place) {
            this._vA.applyQuaternion(place.q).add(place.inst);
            this._vB.applyQuaternion(place.q).add(place.inst);
            this._vC.applyQuaternion(place.q).add(place.inst);
          }
          this._e1.subVectors(this._vB, this._vA);
          this._e2.subVectors(this._vC, this._vA);
          this._norm.crossVectors(this._e1, this._e2);
          const crossLen = this._norm.length();
          if (crossLen < 0.05 || Math.abs(this._norm.z) / crossLen < 0.35) continue;
          if (count) { center = true; break; }
          if (!center) center = [(this._vA.x + this._vB.x + this._vC.x) / 3, (this._vA.y + this._vB.y + this._vC.y) / 3, (this._vA.z + this._vB.z + this._vC.z) / 3];
          if (place) triVerts.push(this._vA.x, this._vA.y, this._vA.z, this._vB.x, this._vB.y, this._vB.z, this._vC.x, this._vC.y, this._vC.z);
        }
        if (!center) continue;
        found++;
        if (count) continue;
        const mat = tris[t5 + 3];
        items.push({
          kind: 'grass',
          selId: `grass:${triKey}`,
          triKey,
          colFile: col.colFile,
          modelName: mName,
          faceIndex,
          surfId: mat,
          surfName: this.surfNameById.get(mat) || `SURF_${mat}`,
          x: round(center[0], 3), y: round(center[1], 3), z: round(center[2], 3),
          triVerts: triVerts.length ? triVerts : null,
        });
      }
    }
    return count ? found : items;
  }

  setEnabled(on) {
    const next = !!on;
    if (this.enabled === next) return;
    this.enabled = next;
    this.root.visible = next;
    clearTimeout(this.offTimer);
    if (next) {
      this.dirty = true;
      this.lastUpdate = -1000;
      this.ensureInit();
    } else {
      this.clearMeshes();
      this.letGo();
    }
  }

  // With the vegetation hidden, the faces of the ground it was made from leave too, unless it comes back soon: they are read again when they are needed
  letGo() {
    clearTimeout(this.offTimer);
    if (!this.enabled) this.offTimer = setTimeout(() => { if (!this.enabled && !this.loadingCols.size) { this.colByModel.clear(); this.loadedCols.clear(); } }, 60000);
  }

  invalidate() {
    this.dirty = true;
    this.lastUpdate = -1000;
  }

  ensureInit() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._init().catch(() => { this.ready = false; }).finally(() => { this.tried = true; });
    return this.initPromise;
  }

  // The files of the game are other ones now (the mods of the Modloader that are shown changed): everything is read again
  reset() {
    const before = this.initPromise;
    this.initPromise = null;
    this.ready = this.tried = false;
    this.clearMeshes();
    if (!before) return;
    this.initPromise = before.then(() => {
      this.ready = false;
      this.clearMeshes();
      for (const m of [...this.grassGeos.values(), ...this.grassMats.values(), ...this.grassTextures]) m.dispose();
      this.grassTextures = [];
      for (const m of [this.grassGeos, this.grassMats, this.plantsBySurf, this.procBySurf, this.wantedSurfaces, this.loadedCols, this.loadingCols, this.colByModel, this.pendingProcModels]) m.clear();
      return this._init();
    }).catch(() => { this.ready = false; }).finally(() => { this.tried = true; });
  }

  async _init() {
    const fs = this.gd.fs;
    const [surfText, plantsText, procText] = await Promise.all([
      fs.tryText('data/surfinfo.dat'),
      fs.tryText('data/plants.dat'),
      fs.tryText('data/procobj.dat'),
    ]);
    if (!surfText) return;
    const { surf, makesPlants, makesObjects } = vegSurfaceInfo(surfText, plantsText, procText);
    const surfMap = surf.byName;
    this.surfNameById = surf.byId;
    if (plantsText) this.plantsBySurf = parsePlantsDat(plantsText, surfMap);
    if (procText) this.procBySurf = parseProcObjDat(procText, surfMap, this.gd);
    for (const id of this.plantsBySurf.keys()) if (!makesPlants.has(id)) this.plantsBySurf.delete(id);
    for (const id of this.procBySurf.keys()) if (!makesObjects.has(id)) this.procBySurf.delete(id);

    for (const s of this.plantsBySurf.keys()) this.wantedSurfaces.add(s);
    for (const s of this.procBySurf.keys()) this.wantedSurfaces.add(s);

    this.colIndex = await colIndex(this.gd);

    // Load grass TXD (models/grass/plant1.txd)
    const txdMap = new Map();
    try {
      const list = await this.models.pool.run('txd', { img: 'models/grass/plant1.txd', offset: 0, size: 0 });
      for (const t of list) {
        const info = this.models.makeTexture(t);
        this.grassTextures.push(info.texture);
        txdMap.set(t.name.toLowerCase(), info);
      }
    } catch { /* missing plant1.txd */ }

    // Collect unique (slot, modelId) DFFs referenced by plants.dat
    const needDffs = new Set();
    for (const defs of this.plantsBySurf.values()) {
      for (const d of defs) needDffs.add(`${d.slot}_${d.modelId}`);
    }
    const fallbackTex = txdMap.get('gras07si') || txdMap.get('txgrass0_0') || null;
    await Promise.all([...needDffs].map(async (key) => {
      const [slot, modelId] = key.split('_').map(Number);
      const path = `models/grass/grass${slot}_${modelId + 1}.dff`;
      try {
        const dff = await this.models.pool.run('dff', { img: path, offset: 0, size: 0 });
        const g = dff?.geometries?.[0];
        if (!g || !g.positions || !g.index) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
        if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
        if (g.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
        geo.setIndex(new THREE.BufferAttribute(g.index, 1));
        if (!g.normals) geo.computeVertexNormals();
        this.grassGeos.set(key, geo);
      } catch { /* ignore missing grass dff */ }
    }));

    // Build shared materials per (slot, uvOff, alphaBucket) so instancing batches cleanly
    for (const defs of this.plantsBySurf.values()) {
      for (const d of defs) {
        const mKey = `${d.slot}_${d.uvOff}_${Math.round(d.alpha / 32)}`;
        if (this.grassMats.has(mKey)) continue;
        const texInfo = txdMap.get(`txgrass${d.slot}_${d.uvOff}`) || txdMap.get(`txgrass${d.slot}_0`) || fallbackTex;
        // GTA SA CPlantMgr blends grass blades softly; plants.dat alpha values are 20..200
        const opacity = Math.min(0.95, Math.max(0.55, 0.50 + (d.alpha / 255) * 0.50));
        const mat = new THREE.MeshLambertMaterial({
          color: 0xffffff,
          map: texInfo ? texInfo.texture : null,
          side: THREE.DoubleSide,
          transparent: true,
          opacity,
          alphaTest: 0.05,
          depthWrite: false,
        });
        this.grassMats.set(mKey, mat);
      }
    }

    this.ready = true;
    this.dirty = true;
  }

  // Reads the vegetation faces of the models whose collision is in this archive
  _loadColFile(file) {
    if (this.loadedCols.has(file) || this.loadingCols.has(file)) return;
    this.loadingCols.set(file, this._readColFile(file));
  }

  async _readColFile(file) {
    const index = this.colIndex;
    try {
      const buf = await this.gd.readEntry(file);
      if (index !== this.colIndex) return;                 // (of the files of before: see reset)
      if (buf) {
        const mine = (name) => this.colIndex.get(name)?.file === file;
        for (const [modelName, col] of vegFacesOf(buf, this.wantedSurfaces, file, mine)) this.colByModel.set(modelName, col);
      }
    } catch { /* an archive that cannot be read is skipped */ }
    this.loadingCols.delete(file);
    this.loadedCols.add(file);
    this.dirty = true;
  }

  clearMeshes() {
    while (this.grassGroup.children.length) {
      const m = this.grassGroup.children.pop();
      m.dispose?.();
    }
    while (this.procGroup.children.length) {
      this.procGroup.remove(this.procGroup.children[this.procGroup.children.length - 1]);
    }
    this.activeProcModelIds.clear();
  }

  update(camera) {
    if (!this.enabled) return;
    if (!this.ready) {
      this.ensureInit();
      return;
    }
    const now = performance.now();
    const camPos = camera.position;
    const hiddenSize = this.streamer.hidden.size;
    const shownCount = this.streamer.shown.size;
    const moved = this.dirty || camPos.distanceToSquared(this.lastPos) >= REBUILD_MOVE_SQ || hiddenSize !== this.lastHiddenSize;
    if (!moved && shownCount === this.lastShownCount) return;
    if (now - this.lastUpdate < (moved ? 180 : 700)) return;         // (models still coming in: one time for many of them)

    this.lastUpdate = now;
    this.lastPos.copy(camPos);
    this.lastShownCount = shownCount;
    this.lastHiddenSize = hiddenSize;
    this.dirty = false;

    this._rebuild(camPos);
  }

  _rebuild(camPos) {
    // Find nearby visible non-LOD world instances from the streamer's spatial grid
    const nearby = this.streamer.instancesNear(camPos.x, camPos.y, camPos.z, PROCOBJ_RADIUS + 260);
    const candidates = [];

    for (const inst of nearby) {
      if (inst.isLod) continue;
      if (!this.streamer.instanceVisibleByFilter(inst)) continue;
      const col = this.colByModel.get(inst.def.model);
      if (col) { candidates.push({ inst, col }); continue; }
      // the archives of the models near the camera are read in the background
      const file = this.colIndex.get(String(inst.def.model).toLowerCase())?.file;
      if (file && !this.loadedCols.has(file)) this._loadColFile(file);
    }

    // Collect grass instances grouped by "geoKey|matKey"
    const grassBuckets = new Map();
    const procPlacements = [];
    const grassRadSq = GRASS_RADIUS * GRASS_RADIUS;
    const procRadSq = PROCOBJ_RADIUS * PROCOBJ_RADIUS;
    let totalGrass = 0;

    for (const { inst, col } of candidates) {
      const modelName = inst.def.model;
      const q = iplQuaternion(inst, this._q);
      const { verts, tris } = col;
      const triCount = (tris.length / 5) | 0;

      // Coarse sphere cull using COL bounding box center/radius in world space
      const b = col.bounds;
      const bCx = (b[0] + b[3]) * 0.5, bCy = (b[1] + b[4]) * 0.5, bCz = (b[2] + b[5]) * 0.5;
      const bRx = (b[3] - b[0]) * 0.5, bRy = (b[4] - b[1]) * 0.5, bRz = (b[5] - b[2]) * 0.5;
      const bRad = Math.sqrt(bRx * bRx + bRy * bRy + bRz * bRz) + PROCOBJ_RADIUS;
      this._vA.set(bCx, bCy, bCz).applyQuaternion(q);
      const cdx = inst.x + this._vA.x - camPos.x;
      const cdy = inst.y + this._vA.y - camPos.y;
      const cdz = inst.z + this._vA.z - camPos.z;
      if (cdx * cdx + cdy * cdy + cdz * cdz > bRad * bRad) continue;

      for (let ti = 0; ti < triCount; ti++) {
        const t5 = ti * 5;
        const faceIndex = tris[t5 + 4];
        const triKey = vegTriKey(modelName, faceIndex);
        if (this.isGone(triKey)) continue;

        const ia = tris[t5] * 3, ib = tris[t5 + 1] * 3, ic = tris[t5 + 2] * 3;
        const mat = tris[t5 + 3];

        this._vA.set(verts[ia], verts[ia + 1], verts[ia + 2]).applyQuaternion(q).add(inst);
        this._vB.set(verts[ib], verts[ib + 1], verts[ib + 2]).applyQuaternion(q).add(inst);
        this._vC.set(verts[ic], verts[ic + 1], verts[ic + 2]).applyQuaternion(q).add(inst);

        // Skip vertical walls / ceilings
        this._e1.subVectors(this._vB, this._vA);
        this._e2.subVectors(this._vC, this._vA);
        this._norm.crossVectors(this._e1, this._e2);
        const crossLen = this._norm.length();
        if (crossLen < 0.05) continue;
        const area = crossLen * 0.5;
        this._norm.divideScalar(crossLen);
        // GTA SA COL faces use clockwise winding so the cross product often points downward (-Z)
        if (this._norm.z < 0) this._norm.negate();
        if (this._norm.z < 0.35) continue;

        // Triangle centroid distance check
        const cx = (this._vA.x + this._vB.x + this._vC.x) / 3;
        const cy = (this._vA.y + this._vB.y + this._vC.y) / 3;
        const cz = (this._vA.z + this._vB.z + this._vC.z) / 3;
        const tmx = cx - camPos.x, tmy = cy - camPos.y, tmz = cz - camPos.z;
        const triRad = Math.max(this._e1.length(), this._e2.length()) * 0.7;
        const tDist = Math.sqrt(tmx * tmx + tmy * tmy + tmz * tmz) - triRad;

        let triMeta = null;
        const getTriMeta = () => {
          if (!triMeta) {
            const surfName = this.surfNameById.get(mat) || `SURF_${mat}`;
            triMeta = {
              kind: 'grass',
              selId: `grass:${triKey}`,
              triKey,
              colFile: col.colFile,
              modelName,
              faceIndex,
              surfId: mat,
              surfName,
              area: round(area, 1),
              x: round(cx, 3), y: round(cy, 3), z: round(cz, 3),
              triVerts: [
                this._vA.x, this._vA.y, this._vA.z,
                this._vB.x, this._vB.y, this._vB.z,
                this._vC.x, this._vC.y, this._vC.z,
              ],
            };
          }
          return triMeta;
        };

        // 1. Grass tufts (plants.dat)
        const plantDefs = this.plantsBySurf.get(mat);
        if (plantDefs && totalGrass < MAX_GRASS_TOTAL && tDist <= GRASS_RADIUS) {
          for (let di = 0; di < plantDefs.length; di++) {
            const def = plantDefs[di];
            const geoKey = `${def.slot}_${def.modelId}`;
            if (!this.grassGeos.has(geoKey)) continue;
            const matKey = `${def.slot}_${def.uvOff}_${Math.round(def.alpha / 32)}`;
            if (!this.grassMats.has(matKey)) continue;

            const rng = makeRng(hash3(inst.index, ti, di + 1));
            const rawCount = area * def.density;
            let count = Math.floor(rawCount) + (rng() < (rawCount - Math.floor(rawCount)) ? 1 : 0);
            if (count > MAX_GRASS_PER_TRI) count = MAX_GRASS_PER_TRI;
            if (!count) continue;

            const bKey = geoKey + '|' + matKey;
            let bucket = grassBuckets.get(bKey);
            if (!bucket) grassBuckets.set(bKey, (bucket = { geoKey, matKey, matrices: [], colors: [], meta: [] }));

            this._qAlign.setFromUnitVectors(this._up, this._norm);
            const gMeta = getTriMeta();
            for (let k = 0; k < count && totalGrass < MAX_GRASS_TOTAL; k++) {
              let u = rng(), v = rng();
              if (u + v > 1) { u = 1 - u; v = 1 - v; }
              const w = 1 - u - v;
              const px = this._vA.x * w + this._vB.x * u + this._vC.x * v;
              const py = this._vA.y * w + this._vB.y * u + this._vC.y * v;
              const pz = this._vA.z * w + this._vB.z * u + this._vC.z * v;
              const dx = px - camPos.x, dy = py - camPos.y, dz = pz - camPos.z;
              if (dx * dx + dy * dy + dz * dz > grassRadSq) continue;

              const yaw = rng() * Math.PI * 2;
              const sxy = def.sclXY + def.sclVarXY * rng();
              const sz = def.sclZ + def.sclVarZ * rng();
              const intens = Math.min(255, def.intensity + def.varI * rng()) / 255;

              this._qYaw.setFromAxisAngle(this._up, yaw);
              this._qYaw.premultiply(this._qAlign);
              this._pos.set(px, py, pz);
              this._scl.set(sxy, sxy, sz);
              this._m4.compose(this._pos, this._qYaw, this._scl);

              const e = this._m4.elements;
              for (let m = 0; m < 16; m++) bucket.matrices.push(e[m]);
              bucket.colors.push((def.r / 255) * intens, (def.g / 255) * intens, (def.b / 255) * intens);
              bucket.meta.push(gMeta);
              totalGrass++;
            }
          }
        }

        // 2. Procedural 3D vegetation & rocks (procobj.dat)
        const procDefs = this.procBySurf.get(mat);
        if (procDefs && procPlacements.length < MAX_PROCOBJ_TOTAL && tDist <= PROCOBJ_RADIUS) {
          for (let di = 0; di < procDefs.length; di++) {
            const def = procDefs[di];
            const rng = makeRng(hash3(inst.index, ti, di + 1001));
            const rawCount = area / (def.spacing * def.spacing);
            let count = Math.floor(rawCount) + (rng() < (rawCount - Math.floor(rawCount)) ? 1 : 0);
            if (count > MAX_PROCOBJ_PER_TRI) count = MAX_PROCOBJ_PER_TRI;
            if (!count) continue;

            const baseMeta = getTriMeta();
            for (let k = 0; k < count && procPlacements.length < MAX_PROCOBJ_TOTAL; k++) {
              let u = rng(), v = rng();
              if (u + v > 1) { u = 1 - u; v = 1 - v; }
              const w = 1 - u - v;
              const px = this._vA.x * w + this._vB.x * u + this._vC.x * v;
              const py = this._vA.y * w + this._vB.y * u + this._vC.y * v;
              const pz = this._vA.z * w + this._vB.z * u + this._vC.z * v;
              const dx = px - camPos.x, dy = py - camPos.y, dz = pz - camPos.z;
              if (dx * dx + dy * dy + dz * dz > procRadSq) continue;

              const yaw = (def.minRot + (def.maxRot - def.minRot) * rng()) * (Math.PI / 180);
              const sxy = def.minScl + (def.maxScl - def.minScl) * rng();
              const sz = def.minSclZ + (def.maxSclZ - def.minSclZ) * rng();
              const zOff = def.zOffMin + (def.zOffMax - def.zOffMin) * rng();
              procPlacements.push({
                selId: `proc:${triKey}:${di}:${k}`,
                triKey,
                colFile: baseMeta.colFile,
                modelName: baseMeta.modelName,
                faceIndex: baseMeta.faceIndex,
                surfId: baseMeta.surfId,
                surfName: baseMeta.surfName,
                area: baseMeta.area,
                triVerts: baseMeta.triVerts,
                modelId: def.modelId,
                procModelName: def.modelName,
                x: px, y: py, z: pz + zOff,
                nx: this._norm.x, ny: this._norm.y, nz: this._norm.z,
                align: def.align, yaw, sxy, sz,
              });
            }
          }
        }
      }
    }

    // Rebuild Three.js grass InstancedMeshes and procobj nodes
    this.clearMeshes();

    for (const bucket of grassBuckets.values()) {
      const count = bucket.colors.length / 3;
      if (!count) continue;
      const geo = this.grassGeos.get(bucket.geoKey);
      const mat = this.grassMats.get(bucket.matKey);
      if (!geo || !mat) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.userData.isVeg = true;
      mesh.userData.vegMeta = bucket.meta;
      for (let i = 0; i < count; i++) {
        this._m4.fromArray(bucket.matrices, i * 16);
        mesh.setMatrixAt(i, this._m4);
        this._col.setRGB(bucket.colors[i * 3], bucket.colors[i * 3 + 1], bucket.colors[i * 3 + 2]);
        mesh.setColorAt(i, this._col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.grassGroup.add(mesh);
    }

    // Instantiate ready procobj models and request missing ones asynchronously
    for (const p of procPlacements) {
      this.activeProcModelIds.add(p.modelId);
      if (this.models.ready.has(p.modelId)) {
        const obj = this.models.instantiate(p.modelId);
        if (!obj) continue;
        obj.position.set(p.x, p.y, p.z);
        this._qYaw.setFromAxisAngle(this._up, p.yaw);
        if (p.align) {
          this._norm.set(p.nx, p.ny, p.nz);
          this._qAlign.setFromUnitVectors(this._up, this._norm);
          this._qYaw.premultiply(this._qAlign);
        }
        obj.quaternion.copy(this._qYaw);
        obj.scale.set(p.sxy, p.sxy, p.sz);
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
        obj.updateMatrixWorld(true);

        this._euler.setFromQuaternion(this._qYaw, 'ZXY');
        const vegItem = {
          kind: 'procobj',
          selId: p.selId,
          triKey: p.triKey,
          colFile: p.colFile,
          modelName: p.modelName,
          faceIndex: p.faceIndex,
          surfId: p.surfId,
          surfName: p.surfName,
          area: p.area,
          triVerts: p.triVerts,
          modelId: p.modelId,
          procModelName: p.procModelName,
          x: round(p.x, 4), y: round(p.y, 4), z: round(p.z, 4),
          rx: normDeg(this._euler.x * R2D),
          ry: normDeg(this._euler.y * R2D),
          rz: normDeg(this._euler.z * R2D),
          sxy: round(p.sxy, 3), sz: round(p.sz, 3),
        };
        obj.userData.isVeg = true;
        obj.userData.vegItem = vegItem;
        obj.traverse(o => {
          o.userData.isVeg = true;
          o.userData.vegItem = vegItem;
        });
        this.procGroup.add(obj);
      } else if (!this.pendingProcModels.has(p.modelId)) {
        this.pendingProcModels.add(p.modelId);
        this.models.getModel(p.modelId).finally(() => {
          this.pendingProcModels.delete(p.modelId);
          if (this.enabled) this.dirty = true;
        });
      }
    }

    this.onRebuild?.();
  }
}
