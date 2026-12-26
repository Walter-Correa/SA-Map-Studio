// SPDX-License-Identifier: MPL-2.0
// What goes with the items of a project when all of them move together ("Mover todo o projeto" of the editor, and the AI): the doors (the inside too when it is
// among the objects of the project, not in an interior of the game), the camera points, the gang zones, where the gates open to and the moving objects go to, the
// points of the NPC paths with the places in their actions, the ones in the actions of areas, checkpoints and pickups (where they take the player only when it is
// among the objects) and the sequences.
import * as THREE from 'three';
import { movePlaces } from './project.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const round = (v) => Math.round(v * 1e4) / 1e4, clone = (v) => JSON.parse(JSON.stringify(v));

// All of it as it is now. uids: the items that move
export function restOf(p, uids) {
  const mine = new Set(uids), objs = p.objects.filter(o => !o.attach?.to);
  const near = (q) => objs.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 30 && Math.abs(o.z - q.z) < 30);
  return {
    targets: p.objects.filter(o => (o.move || o.gate) && mine.has(o.uid)).map(o => ({ uid: o.uid, move: clone(o.move), gate: clone(o.gate) })),
    doors: clone(p.doors).map(d => ({ ...d, moveIn: !!d.in && near(d.in) })), // (a side still to be set is null)
    cameras: clone(p.cameras),
    zones: (p.gangZones || []).map(z => ({ uid: z.uid, minx: z.minx, miny: z.miny, maxx: z.maxx, maxy: z.maxy, snap: p.snapshot(z.uid) })),
    npcs: (p.actors || []).filter(a => a.npc?.points?.length && mine.has(a.uid)).map(a => ({ uid: a.uid, points: clone(a.npc.points) })),
    places: placesOf(p, near),
  };
}
// The items with places of their own besides where they are (movePlaces), and the world bounds (their sides swap in a quarter of a turn).
// stay: the places the player is taken to that are away from the project
function placesOf(p, near) {
  const out = [], stay = new Set();
  for (const k of ['areas', 'sequences', 'checkpoints', 'pickups']) for (const o of p[k] || []) {
    let some = false;
    movePlaces(o, (q, far) => { some = true; if (far && !near(q)) stay.add(`${q.x} ${q.y} ${q.z}`); return null; });
    if (some) out.push({ uid: o.uid, was: clone(o), snap: p.snapshot(o.uid) });
  }
  return { list: out, stay, bounds: (p.bounds || []).map(b => ({ uid: b.uid, sx: b.sx, sy: b.sy })) };
}

const yawOf = (T) => new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromRotationMatrix(T), 'ZXY').z * R2D;
// Turned near 90 or 270 degrees: what always goes along the axes swaps its sides
export const quarterOf = (T) => Math.abs(Math.sin(yawOf(T) * D2R)) > 0.7071;
// The sides of a gang zone (always along the axes) where the move T takes it
export function zoneMoved(z, T) {
  const m = new THREE.Vector3((z.minx + z.maxx) / 2, (z.miny + z.maxy) / 2, 0).applyMatrix4(T), quarter = quarterOf(T);
  const hw = (quarter ? z.maxy - z.miny : z.maxx - z.minx) / 2, hh = (quarter ? z.maxx - z.minx : z.maxy - z.miny) / 2;
  return { minx: round(m.x - hw), maxx: round(m.x + hw), miny: round(m.y - hh), maxy: round(m.y + hh) };
}

// Puts it where the move T (a matrix of the map) takes it. was: what restOf gave before the move
export function moveRest(p, was, T) {
  const yaw = yawOf(T);
  const at = (q) => { const v = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(T); return { x: round(v.x), y: round(v.y), z: round(v.z) }; };
  const turn = (deg) => round(((deg + yaw) % 360 + 360) % 360);
  p.doors.forEach((d, i) => {
    const b = was.doors.find(x => x.uid === d.uid);
    if (!b) return;
    p.doors[i] = { ...d, out: b.out ? { ...at(b.out), rot: turn(b.out.rot) } : null, in: b.moveIn ? { ...at(b.in), rot: turn(b.in.rot) } : d.in };
  });
  const cam = (k) => ({ ...k, pos: at(k.pos), look: at(k.look) });
  p.cameras = { shots: was.cameras.shots.map(cam), paths: was.cameras.paths.map(path => ({ ...path, keys: path.keys.map(cam) })) };
  const quarter = quarterOf(T);
  for (const b of was.zones) {
    const z = p.find(b.uid);
    if (z) Object.assign(z, zoneMoved(b, T));
  }
  for (const b of was.places.bounds) { const o = p.find(b.uid); if (o) [o.sx, o.sy] = quarter ? [b.sy, b.sx] : [b.sx, b.sy]; }
  for (const b of was.places.list) {
    const o = p.find(b.uid);
    if (!o) continue;
    const n = movePlaces(clone(b.was), (q, far) => (far && was.places.stay.has(`${q.x} ${q.y} ${q.z}`) ? null : { ...at(q), turn: yaw }));
    for (const k of ['triggers', 'action', 'menu', 'steps', 'start', 'prize']) if (b.was[k]) o[k] = n[k];
  }
  for (const b of was.npcs) {
    const a = p.find(b.uid);
    if (a?.npc?.points?.length !== b.points.length) continue;
    a.npc.points.forEach((q, i) => {
      Object.assign(q, at(b.points[i]));
      (q.acts || []).forEach((act, k) => {
        const old = b.points[i].acts?.[k];
        if (old?.t !== act.t) return;
        if (['lookAt', 'aim', 'shoot', 'teleport'].includes(act.t)) Object.assign(act, at(old));
        else if (act.t === 'face') act.angle = turn(old.angle);
      });
    });
  }
  for (const b of was.targets) {
    const o = p.find(b.uid);
    if (o?.move?.stops && b.move?.stops?.length === o.move.stops.length) {
      // the stops of an object that moves by stages go with it (the first one is the object itself)
      o.move.stops.forEach((q, i) => {
        if (!i) return;
        Object.assign(q, at(b.move.stops[i]));
        if (yaw) q.rz = turn(b.move.stops[i].rz);
      });
    } else if (o?.move && b.move && !b.move.stops) {
      const m = at({ x: b.move.targetX, y: b.move.targetY, z: b.move.targetZ });
      Object.assign(o.move, { targetX: m.x, targetY: m.y, targetZ: m.z });
      if (yaw && Number.isFinite(b.move.targetRz) && b.move.targetRz !== -1000) o.move.targetRz = turn(b.move.targetRz);
    }
    if (o?.gate && b.gate) {
      const g = at({ x: b.gate.ox, y: b.gate.oy, z: b.gate.oz });
      Object.assign(o.gate, { ox: g.x, oy: g.y, oz: g.z });
      if (yaw && Number.isFinite(b.gate.orz)) o.gate.orz = turn(b.gate.orz);
    }
  }
}
