// SPDX-License-Identifier: MPL-2.0
// The far version of a building (its LOD) goes with the building: when one of the game's buildings becomes an object of the project, the object keeps
// which model is its LOD and where that stands from it. In Singleplayer the mod puts the LOD there (moved in the game's own files, or beside a copy of the
// building); in Multiplayer there is no LOD for an object, so the building itself is drawn from as far as its LOD was.
import * as THREE from 'three';

const MP_FAR = 1500;                              // how far an object of a server is drawn instead of its LOD, at most (m)
const V = (p) => new THREE.Vector3(p.x, p.y, p.z);
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3;
const worldQuat = (inst) => new THREE.Quaternion(-inst.qx, -inst.qy, -inst.qz, inst.qw);      // (the files keep the inverse)

// { of, model, p: [x, y, z], q: [x, y, z, w], origin }: the LOD from the object, for as long as the object is the model `of`
export function normalizeLod(l) {
  const list = (v, n) => (Array.isArray(v) && v.length === n && v.every(Number.isFinite) ? v.slice() : null);
  const p = list(l?.p, 3), q = list(l?.q, 4);
  if (!(l?.model > 0) || !(l.of > 0) || !p || !q) return null;
  const g = l.origin;
  return { of: l.of | 0, model: l.model | 0, p, q, origin: g && typeof g.file === 'string' ? { file: g.file, idx: g.idx | 0, x: +g.x || 0, y: +g.y || 0, z: +g.z || 0 } : null };
}

// The other buildings that have the same LOD and stay: while there is one the LOD cannot go
export function othersOfLod(inst, taken, removed) {
  return (inst.lodRef?.children || []).filter(c => c !== inst && !taken.has(c) && !removed.some(r => r.model === c.id && near(r, c)));
}

// The LOD of a game's building as the object that takes its place keeps it
export function lodFrom(inst) {
  const l = inst.lodRef, back = worldQuat(inst).invert(), r = (v) => Math.round(v * 1e6) / 1e6;
  return normalizeLod({
    of: inst.id, model: l.id, p: V(l).sub(V(inst)).applyQuaternion(back).toArray().map(r), q: back.multiply(worldQuat(l)).toArray().map(r),
    origin: l.src ? { file: l.src.file, idx: l.src.idx, x: l.x, y: l.y, z: l.z } : null,
  });
}

// Where the LOD of an object stands (q: in the world, as the objects have it), or null when it has none. quat: the rotation of the object
export function lodPose(o, quat) {
  if (!o.lod || o.lod.of !== o.model) return null;
  const pos = new THREE.Vector3(...o.lod.p).applyQuaternion(quat);
  return { model: o.lod.model, origin: o.lod.origin, x: o.x + pos.x, y: o.y + pos.y, z: o.z + pos.z, q: quat.clone().multiply(new THREE.Quaternion(...o.lod.q)) };
}

// How far the object that takes the place of a building is drawn in a server
export const mpFar = (inst) => (inst.lodRef ? Math.min(MP_FAR, Math.max(300, inst.lodRef.def.drawDist || 0)) : 0);
