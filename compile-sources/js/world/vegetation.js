// SPDX-License-Identifier: MPL-2.0
// Procedural ground vegetation renderer (GTA SA plants.dat grass + procobj.dat bushes/cacti/rocks).
// Reads COL collision triangles on demand for nearby terrain instances, matching the surface material IDs
// from data/surfinfo.dat against data/plants.dat and data/procobj.dat.
import * as THREE from 'three';
import { iplQuaternion } from './models.js';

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

// Maps a procedural surface name (surfinfo.dat) to a clean non-procedural surface ID with matching physics/sound.
// Verified against vanilla data/surfinfo.dat, plants.dat and procobj.dat (PROC_PLANT=0, PROC_OBJ=0).
export function cleanSurfaceFor(surfName) {
  const s = String(surfName || '').toUpperCase();
  if (s.includes('SANDBEACH')) return 33; // SAND_BEACH
  if (s.includes('UNDERWATER') || s.includes('RIVER') || s.includes('SEAWEED')) return 38; // WATER_RIVERBED
  if (s.includes('ROCK') || s.includes('MOUNTAIN')) return 35; // ROCK_DRY
  if (s.includes('GRASS') || s.includes('BUSH') || s.includes('FLOWER') || s.includes('WOOD') || s.includes('FOREST') || s.includes('CORN') || s.includes('MARSH')) return 15; // GOLFGRASS_ROUGH
  if (s.includes('TARMAC') || s.includes('CONCRETE') || s.includes('FLOOR') || s.includes('AIRPORT') || s.includes('INDUSTRIAL') || s.includes('DOCK') || s.includes('POOL')) return 4; // PAVEMENT
  return 26; // DIRT
}

// Patches 1-byte face surface material IDs in place inside a COL1/COL2/COL3/COL4 archive buffer.
// patchesByModel: Map(modelNameLower -> Map(faceIndex -> newMatId)).
// Returns { bytes: Uint8Array, patchedFaces: number }.
export function patchColArchive(buf, patchesByModel) {
  const out = new Uint8Array(buf.slice(0));
  const dv = new DataView(out.buffer);
  const len = out.length;
  let p = 0;
  let patchedFaces = 0;

  while (p + 8 <= len) {
    const c0 = out[p], c1 = out[p + 1], c2 = out[p + 2], c3 = out[p + 3];
    if (c0 !== 0x43 || c1 !== 0x4F || c2 !== 0x4C) break; // "COL"
    const ver = c3; // 'L'=0x4C, '2'=0x32, '3'=0x33, '4'=0x34
    if (ver !== 0x4C && ver !== 0x32 && ver !== 0x33 && ver !== 0x34) break;
    const blockSize = dv.getUint32(p + 4, true);
    const blockEnd = p + 8 + blockSize;
    if (blockEnd > len || blockSize < 64) break;

    let nameEnd = p + 8;
    while (nameEnd < p + 30 && out[nameEnd] !== 0) nameEnd++;
    let name = '';
    for (let i = p + 8; i < nameEnd; i++) name += String.fromCharCode(out[i]);
    name = name.trim().toLowerCase();

    const faceMap = patchesByModel.get(name);
    if (faceMap && faceMap.size) {
      if (ver === 0x4C) {
        let q = p + 72;
        if (q + 4 <= blockEnd) {
          const nSph = dv.getUint32(q, true); q += 4 + nSph * 20;
          if (q + 4 <= blockEnd) { dv.getUint32(q, true); q += 4; }
          const nBox = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4 + nBox * 28;
          const nVert = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4 + nVert * 12;
          const nFace = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4;
          const fStart = q;
          if (nFace > 0 && fStart + nFace * 16 <= blockEnd) {
            for (const [fi, newMat] of faceMap) {
              if (fi >= 0 && fi < nFace) {
                out[fStart + fi * 16 + 12] = newMat & 0xff;
                patchedFaces++;
              }
            }
          }
        }
      } else if (p + 108 <= blockEnd) {
        const nFaces = dv.getUint16(p + 76, true);
        const offFaces = dv.getUint32(p + 100, true);
        if (nFaces > 0 && offFaces > 0) {
          const fBase = p + 4 + offFaces;
          if (fBase + nFaces * 8 <= blockEnd) {
            for (const [fi, newMat] of faceMap) {
              if (fi >= 0 && fi < nFaces) {
                out[fBase + fi * 8 + 6] = newMat & 0xff;
                patchedFaces++;
              }
            }
          }
        }
      }
    }
    p = blockEnd;
  }

  return { bytes: out, patchedFaces };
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

function parseSurfInfo(text) {
  const byName = new Map();
  const byId = new Map();
  let id = 0;
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim();
    if (!s || s.startsWith(';') || s.startsWith('#')) continue;
    const name = s.split(/\s+/)[0].toUpperCase();
    byName.set(name, id);
    byId.set(id, name);
    id++;
  }
  return { byName, byId };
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

// Extracts only collision triangles whose surface material ID is in wantedSurfaces.
// Returns Map(modelNameLower -> { colFile, verts: Float32Array, tris: Uint32Array(5 per tri: a,b,c,mat,origFaceIndex), bounds }).
function parseColArchive(buf, wantedSurfaces, colFile) {
  const out = new Map();
  const dv = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const len = bytes.length;
  let p = 0;

  while (p + 8 <= len) {
    const c0 = bytes[p], c1 = bytes[p + 1], c2 = bytes[p + 2], c3 = bytes[p + 3];
    if (c0 !== 0x43 || c1 !== 0x4F || c2 !== 0x4C) break; // "COL"
    const ver = c3; // 'L'=0x4C, '2'=0x32, '3'=0x33, '4'=0x34
    if (ver !== 0x4C && ver !== 0x32 && ver !== 0x33 && ver !== 0x34) break;
    const blockSize = dv.getUint32(p + 4, true);
    const blockEnd = p + 8 + blockSize;
    if (blockEnd > len || blockSize < 64) break;

    // Model name: 22 bytes null-terminated at p + 8
    let nameEnd = p + 8;
    while (nameEnd < p + 30 && bytes[nameEnd] !== 0) nameEnd++;
    let name = '';
    for (let i = p + 8; i < nameEnd; i++) name += String.fromCharCode(bytes[i]);
    name = name.trim().toLowerCase();

    if (ver === 0x4C) {
      // COL1 (COLL): radius(4) center(12) min(12) max(12) at p+32..p+71
      const minX = dv.getFloat32(p + 48, true), minY = dv.getFloat32(p + 52, true), minZ = dv.getFloat32(p + 56, true);
      const maxX = dv.getFloat32(p + 60, true), maxY = dv.getFloat32(p + 64, true), maxZ = dv.getFloat32(p + 68, true);
      let q = p + 72;
      if (q + 4 <= blockEnd) {
        const nSph = dv.getUint32(q, true); q += 4 + nSph * 20;
        const nUnk = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4 + nUnk * 0;
        const nBox = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4 + nBox * 28;
        const nVert = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4;
        const vStart = q; q += nVert * 12;
        const nFace = q + 4 <= blockEnd ? dv.getUint32(q, true) : 0; q += 4;
        const fStart = q;
        if (nVert > 0 && nFace > 0 && fStart + nFace * 16 <= blockEnd) {
          const kept = [];
          for (let fi = 0; fi < nFace; fi++) {
            const fo = fStart + fi * 16;
            const mat = bytes[fo + 12];
            if (!wantedSurfaces.has(mat)) continue;
            const a = dv.getUint32(fo, true), b = dv.getUint32(fo + 4, true), c = dv.getUint32(fo + 8, true);
            if (a < nVert && b < nVert && c < nVert) kept.push(a, b, c, mat, fi);
          }
          if (kept.length) {
            const verts = new Float32Array(nVert * 3);
            for (let vi = 0; vi < nVert; vi++) {
              verts[vi * 3] = dv.getFloat32(vStart + vi * 12, true);
              verts[vi * 3 + 1] = dv.getFloat32(vStart + vi * 12 + 4, true);
              verts[vi * 3 + 2] = dv.getFloat32(vStart + vi * 12 + 8, true);
            }
            out.set(name, { colFile, verts, tris: new Uint32Array(kept), bounds: [minX, minY, minZ, maxX, maxY, maxZ] });
          }
        }
      }
    } else if (p + 108 <= blockEnd) {
      // COL2 / COL3 / COL4: min(12) max(12) center(12) radius(4) at p+32..p+71
      const minX = dv.getFloat32(p + 32, true), minY = dv.getFloat32(p + 36, true), minZ = dv.getFloat32(p + 40, true);
      const maxX = dv.getFloat32(p + 44, true), maxY = dv.getFloat32(p + 48, true), maxZ = dv.getFloat32(p + 52, true);
      const nFaces = dv.getUint16(p + 76, true);
      const offVerts = dv.getUint32(p + 96, true);
      const offFaces = dv.getUint32(p + 100, true);
      if (nFaces > 0 && offVerts > 0 && offFaces > 0) {
        const vBase = p + 4 + offVerts;
        const fBase = p + 4 + offFaces;
        if (fBase + nFaces * 8 <= blockEnd && vBase < blockEnd) {
          const kept = [];
          let maxVi = -1;
          for (let fi = 0; fi < nFaces; fi++) {
            const fo = fBase + fi * 8;
            const mat = bytes[fo + 6];
            if (!wantedSurfaces.has(mat)) continue;
            const a = dv.getUint16(fo, true), b = dv.getUint16(fo + 2, true), c = dv.getUint16(fo + 4, true);
            if (a > maxVi) maxVi = a;
            if (b > maxVi) maxVi = b;
            if (c > maxVi) maxVi = c;
            kept.push(a, b, c, mat, fi);
          }
          if (kept.length && maxVi >= 0 && vBase + (maxVi + 1) * 6 <= blockEnd) {
            const nVert = maxVi + 1;
            const verts = new Float32Array(nVert * 3);
            for (let vi = 0; vi < nVert; vi++) {
              const vo = vBase + vi * 6;
              verts[vi * 3] = dv.getInt16(vo, true) / 128;
              verts[vi * 3 + 1] = dv.getInt16(vo + 2, true) / 128;
              verts[vi * 3 + 2] = dv.getInt16(vo + 4, true) / 128;
            }
            out.set(name, { colFile, verts, tris: new Uint32Array(kept), bounds: [minX, minY, minZ, maxX, maxY, maxZ] });
          }
        }
      }
    }
    p = blockEnd;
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
    this.onRebuild = null;

    // Grass templates: key "slot_modelId" -> BufferGeometry; textures: key "slot_uvOff" -> Texture
    this.grassGeos = new Map();
    this.grassMats = new Map();
    this.grassTextures = [];

    // Lazy COL archive loading grouped by IPL prefix (e.g. "countn2" -> ["countn2_1.col", ...])
    this.colArchivesByPrefix = new Map();
    this.loadedPrefixes = new Set();
    this.loadingPrefixes = new Set();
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

  pickables() {
    if (!this.enabled || !this.ready) return [];
    return [...this.procGroup.children, ...this.grassGroup.children];
  }

  findLiveProcNode(selId) {
    if (!selId) return null;
    for (const child of this.procGroup.children) {
      if (child.userData?.vegItem?.selId === selId) return child;
    }
    return null;
  }

  setCleared(vegRemovedList) {
    const next = new Set();
    for (const r of (vegRemovedList || [])) {
      if (r && r.modelName) next.add(vegTriKey(r.modelName, r.faceIndex));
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

  // Returns all un-cleared procedural COL triangles intersecting a sphere centered at (x, y, z) with given radius.
  findTrisInRadius(x, y, z, radius) {
    const r = Math.max(0.5, +radius || 10);
    const rSq = r * r;
    const center = new THREE.Vector3(x, y, z);
    const nearby = this.streamer.instancesNear(x, y, z, r + 260);
    const found = new Map();

    for (const inst of nearby) {
      if (inst.isLod) continue;
      if (!this.streamer.instanceVisibleByFilter(inst)) continue;
      const modelName = inst.def.model;
      const col = this.colByModel.get(modelName);
      if (!col) continue;

      const q = iplQuaternion(inst, this._q);
      const { verts, tris } = col;
      const triCount = (tris.length / 5) | 0;

      // Coarse bounding sphere cull
      const b = col.bounds;
      const bCx = (b[0] + b[3]) * 0.5, bCy = (b[1] + b[4]) * 0.5, bCz = (b[2] + b[5]) * 0.5;
      const bRx = (b[3] - b[0]) * 0.5, bRy = (b[4] - b[1]) * 0.5, bRz = (b[5] - b[2]) * 0.5;
      const bRad = Math.sqrt(bRx * bRx + bRy * bRy + bRz * bRz) + r;
      this._vA.set(bCx, bCy, bCz).applyQuaternion(q);
      const cdx = inst.x + this._vA.x - x, cdy = inst.y + this._vA.y - y, cdz = inst.z + this._vA.z - z;
      if (cdx * cdx + cdy * cdy + cdz * cdz > bRad * bRad) continue;

      for (let ti = 0; ti < triCount; ti++) {
        const t5 = ti * 5;
        const faceIndex = tris[t5 + 4];
        const key = vegTriKey(modelName, faceIndex);
        if (this.clearedKeys.has(key) || found.has(key)) continue;

        const ia = tris[t5] * 3, ib = tris[t5 + 1] * 3, ic = tris[t5 + 2] * 3;
        const mat = tris[t5 + 3];
        this._vA.set(verts[ia], verts[ia + 1], verts[ia + 2]).applyQuaternion(q).add(inst);
        this._vB.set(verts[ib], verts[ib + 1], verts[ib + 2]).applyQuaternion(q).add(inst);
        this._vC.set(verts[ic], verts[ic + 1], verts[ic + 2]).applyQuaternion(q).add(inst);

        this._e1.subVectors(this._vB, this._vA);
        this._e2.subVectors(this._vC, this._vA);
        this._norm.crossVectors(this._e1, this._e2);
        const crossLen = this._norm.length();
        if (crossLen < 0.05) continue;
        this._norm.divideScalar(crossLen);
        if (this._norm.z < 0) this._norm.negate();
        if (this._norm.z < 0.35) continue;

        this._tri.set(this._vA, this._vB, this._vC);
        this._tri.closestPointToPoint(center, this._closest);
        if (this._closest.distanceToSquared(center) <= rSq) {
          found.set(key, {
            colFile: col.colFile,
            modelName,
            faceIndex,
            surfId: mat,
            surfName: this.surfNameById.get(mat) || `SURF_${mat}`,
            x: round((this._vA.x + this._vB.x + this._vC.x) / 3, 3),
            y: round((this._vA.y + this._vB.y + this._vC.y) / 3, 3),
            z: round((this._vA.z + this._vB.z + this._vC.z) / 3, 3),
          });
        }
      }
    }
    return [...found.values()];
  }

  // Counts un-cleared upward-facing procedural triangles matching a terrain modelName or colFile.
  countGroupTris({ modelName = null, colFile = null } = {}) {
    const targetModel = modelName ? String(modelName).toLowerCase() : null;
    const targetCol = colFile ? String(colFile).toLowerCase() : null;
    let count = 0;
    for (const [mName, col] of this.colByModel) {
      if (targetModel && mName !== targetModel) continue;
      if (targetCol && col.colFile !== targetCol) continue;
      const { verts, tris } = col;
      const triCount = (tris.length / 5) | 0;
      for (let ti = 0; ti < triCount; ti++) {
        const t5 = ti * 5;
        if (this.clearedKeys.has(vegTriKey(mName, tris[t5 + 4]))) continue;
        const ia = tris[t5] * 3, ib = tris[t5 + 1] * 3, ic = tris[t5 + 2] * 3;
        this._vA.set(verts[ia], verts[ia + 1], verts[ia + 2]);
        this._vB.set(verts[ib], verts[ib + 1], verts[ib + 2]);
        this._vC.set(verts[ic], verts[ic + 1], verts[ic + 2]);
        this._e1.subVectors(this._vB, this._vA);
        this._e2.subVectors(this._vC, this._vA);
        this._norm.crossVectors(this._e1, this._e2);
        const crossLen = this._norm.length();
        if (crossLen < 0.05) continue;
        if (Math.abs(this._norm.z) / crossLen < 0.35) continue;
        count++;
      }
    }
    return count;
  }

  // Returns selectable procedural vegetation entries for all un-cleared triangles of a terrain model or COL archive.
  findTrisByGroup({ modelName = null, colFile = null } = {}) {
    const targetModel = modelName ? String(modelName).toLowerCase() : null;
    const targetCol = colFile ? String(colFile).toLowerCase() : null;
    const wanted = new Map();
    for (const [mName, col] of this.colByModel) {
      if (targetModel && mName !== targetModel) continue;
      if (targetCol && col.colFile !== targetCol) continue;
      wanted.set(mName, col);
    }
    if (!wanted.size) return [];

    // Locate a non-LOD world instance for each matching model to project COL triangles into world space
    const instByModel = new Map();
    for (const inst of this.gd.instances || []) {
      if (inst.isLod) continue;
      const mName = inst.def?.model;
      if (mName && wanted.has(mName) && !instByModel.has(mName)) {
        instByModel.set(mName, inst);
        if (instByModel.size === wanted.size) break;
      }
    }

    const items = [];
    for (const [mName, col] of wanted) {
      const inst = instByModel.get(mName) || null;
      const q = inst ? iplQuaternion(inst, this._q) : null;
      const { verts, tris } = col;
      const triCount = (tris.length / 5) | 0;
      for (let ti = 0; ti < triCount; ti++) {
        const t5 = ti * 5;
        const faceIndex = tris[t5 + 4];
        const triKey = vegTriKey(mName, faceIndex);
        if (this.clearedKeys.has(triKey)) continue;

        const ia = tris[t5] * 3, ib = tris[t5 + 1] * 3, ic = tris[t5 + 2] * 3;
        const mat = tris[t5 + 3];
        this._vA.set(verts[ia], verts[ia + 1], verts[ia + 2]);
        this._vB.set(verts[ib], verts[ib + 1], verts[ib + 2]);
        this._vC.set(verts[ic], verts[ic + 1], verts[ic + 2]);
        if (inst && q) {
          this._vA.applyQuaternion(q).add(inst);
          this._vB.applyQuaternion(q).add(inst);
          this._vC.applyQuaternion(q).add(inst);
        }

        this._e1.subVectors(this._vB, this._vA);
        this._e2.subVectors(this._vC, this._vA);
        this._norm.crossVectors(this._e1, this._e2);
        const crossLen = this._norm.length();
        if (crossLen < 0.05) continue;
        this._norm.divideScalar(crossLen);
        if (this._norm.z < 0) this._norm.negate();
        if (this._norm.z < 0.35) continue;

        items.push({
          kind: 'grass',
          selId: `grass:${triKey}`,
          triKey,
          colFile: col.colFile,
          modelName: mName,
          faceIndex,
          surfId: mat,
          surfName: this.surfNameById.get(mat) || `SURF_${mat}`,
          x: round((this._vA.x + this._vB.x + this._vC.x) / 3, 3),
          y: round((this._vA.y + this._vB.y + this._vC.y) / 3, 3),
          z: round((this._vA.z + this._vB.z + this._vC.z) / 3, 3),
          triVerts: inst ? [
            this._vA.x, this._vA.y, this._vA.z,
            this._vB.x, this._vB.y, this._vB.z,
            this._vC.x, this._vC.y, this._vC.z,
          ] : null,
        });
      }
    }
    return items;
  }

  setEnabled(on) {
    const next = !!on;
    if (this.enabled === next) return;
    this.enabled = next;
    this.root.visible = next;
    if (next) {
      this.dirty = true;
      this.lastUpdate = -1000;
      this.ensureInit();
    } else {
      this.clearMeshes();
    }
  }

  invalidate() {
    this.dirty = true;
    this.lastUpdate = -1000;
  }

  ensureInit() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._init().catch(() => { this.ready = false; });
    return this.initPromise;
  }

  async _init() {
    const fs = this.gd.fs;
    const [surfText, plantsText, procText] = await Promise.all([
      fs.tryText('data/surfinfo.dat'),
      fs.tryText('data/plants.dat'),
      fs.tryText('data/procobj.dat'),
    ]);
    if (!surfText) return;
    const { byName: surfMap, byId } = parseSurfInfo(surfText);
    this.surfNameById = byId;
    if (plantsText) this.plantsBySurf = parsePlantsDat(plantsText, surfMap);
    if (procText) this.procBySurf = parseProcObjDat(procText, surfMap, this.gd);

    for (const s of this.plantsBySurf.keys()) this.wantedSurfaces.add(s);
    for (const s of this.procBySurf.keys()) this.wantedSurfaces.add(s);

    // Index all .col entries from the already-indexed IMG directories by IPL prefix
    for (const name of this.gd.entries.keys()) {
      if (!name.endsWith('.col')) continue;
      const prefix = name.replace(/(_\d+)?\.col$/i, '');
      let list = this.colArchivesByPrefix.get(prefix);
      if (!list) this.colArchivesByPrefix.set(prefix, (list = []));
      list.push(name);
    }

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
        const dff = await this.models.pool.run('dff', { img: path, offset: 0, size: 0 }, { ambient: 128 });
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

  async _loadColPrefix(prefix) {
    if (this.loadedPrefixes.has(prefix) || this.loadingPrefixes.has(prefix)) return;
    const extraAliases = {
      countrys: ['cuntysouth', 'counxref'],
      countryn: ['counxref'],
      countrye: ['counxref'],
      countryw: ['counxref'],
      countn2: ['cuntdesxref'],
    };
    const keys = [prefix, ...(extraAliases[prefix] || [])];
    const files = [];
    for (const k of keys) {
      const list = this.colArchivesByPrefix.get(k);
      if (list) files.push(...list);
    }
    if (!files.length) {
      this.loadedPrefixes.add(prefix);
      return;
    }
    this.loadingPrefixes.add(prefix);
    try {
      await Promise.all(files.map(async (name) => {
        try {
          const buf = await this.gd.readEntry(name);
          if (!buf) return;
          const parsed = parseColArchive(buf, this.wantedSurfaces, name);
          for (const [modelName, col] of parsed) {
            if (!this.colByModel.has(modelName)) this.colByModel.set(modelName, col);
          }
        } catch { /* ignore unreadable col */ }
      }));
      this.loadedPrefixes.add(prefix);
      this.dirty = true;
    } finally {
      this.loadingPrefixes.delete(prefix);
    }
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
    if (!this.dirty &&
        camPos.distanceToSquared(this.lastPos) < REBUILD_MOVE_SQ &&
        shownCount === this.lastShownCount &&
        hiddenSize === this.lastHiddenSize) {
      return;
    }
    if (now - this.lastUpdate < 180) return;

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
    const prefixesNeeded = new Set();
    const candidates = [];

    for (const inst of nearby) {
      if (inst.isLod) continue;
      if (!this.streamer.instanceVisibleByFilter(inst)) continue;
      if (inst.ipl) prefixesNeeded.add(inst.ipl.toLowerCase());
      const col = this.colByModel.get(inst.def.model);
      if (col) candidates.push({ inst, col });
    }

    // Trigger lazy loading of any COL archives needed for the current map region
    for (const pref of prefixesNeeded) {
      if (!this.loadedPrefixes.has(pref) && !this.loadingPrefixes.has(pref)) {
        this._loadColPrefix(pref);
      }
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
        if (this.clearedKeys.has(triKey)) continue;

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
