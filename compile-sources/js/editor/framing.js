// SPDX-License-Identifier: MPL-2.0
// Where the camera stands to show an item (the Focus command and every "show on the map"): just far enough for the whole item to fit in the
// view, whatever its size, and on a side from which it is really seen. The current direction is kept when the item is visible from it; when a
// wall, a roof or the item's own back is in the way, the nearest direction that shows it is taken, and inside a small room the camera comes
// closer, to this side of the wall.
import * as THREE from 'three';
import { isShown } from './viewport.js';

const DEG = Math.PI / 180;
const MARGIN = 1.35;                 // the item takes about 3/4 of the view
const NEAREST = 0.75;                // metres from the middle of the smallest items (the near plane of the camera is 0.3)
const SAMPLES = 14;                  // triangles of the item looked for from each direction
const APART = 0.55;                  // metres from the camera to a wall or a ceiling, in a small room
const GOOD = 0.5;                    // share of the best view of the item that makes a direction good enough
const BUDGET = 160;                  // ms: past this, the best direction found so far
const YAWS = [0, 25, -25, 50, -50, 75, -75, 105, -105, 135, -135, 160, 180];
const PITCHES = [-14, -30, -48, -68, -84, 0, 22, 50, 80];
const EYES = -14, LOW = [-14, -6, -22, -32, -45, -62, -84, 8, 30];    // degrees, for things shown one after the other (things): as somebody who stands there sees them, and higher only when they are not seen like that
const MANY = 18, EACH = 24;          // things looked for, at most; points of all of them

// What only marks something over the map (names, icons, guides) neither hides an item nor is measured
const isMark = (o) => o.isSprite || o.userData.noPick || o.userData.isLabel || o.userData.selOverlay || o.userData.slotOverlay;
const seeThrough = (m) => !m || m.visible === false || (m.transparent && (m.opacity ?? 1) < 0.6);

// The meshes of an item that are drawn (all: its marks too, for an item that is nothing else)
function meshesOf(node, all = false) {
  const out = [];
  const walk = (o) => {
    if ((o.visible === false && o !== node) || o.userData.selOverlay || o.userData.slotOverlay) return;
    if (o.userData.noPick && !o.userData.isVehicleComp && !all) return;
    if (o.isMesh && o.geometry?.getAttribute('position') && (all || !o.userData.isLabel)) out.push(o);
    for (const c of o.children) walk(c);
  };
  walk(node);
  return out;
}

// The corners of the box of each part, turned with it (tighter than the box of the whole item in the axes of the world)
function cornersOf(meshes) {
  const out = [], v = new THREE.Vector3();
  for (const m of meshes) {
    // (a person: the box of the pose, not the one of the model with open arms)
    if (m.isSkinnedMesh) m.computeBoundingBox(); else if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const b = m.isSkinnedMesh ? m.boundingBox : m.geometry.boundingBox;
    if (!b || b.isEmpty() || !Number.isFinite(b.min.x + b.max.x)) continue;
    for (let i = 0; i < 8; i++) out.push(v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).clone());
  }
  return out;
}

// Triangles spread over the surface of the item, each one with its middle, the way it faces and its share of the area
function samplesOf(meshes, many = SAMPLES) {
  const tris = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const count = meshes.reduce((s, m) => s + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);
  const step = Math.max(1, Math.floor(count / 4000));
  let total = 0, at = 0;
  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position'), idx = m.geometry.index, n3 = Math.floor((idx?.count ?? pos.count) / 3);
    const mats = Array.isArray(m.material) ? m.material : [m.material], both = mats.some(x => x?.side === THREE.DoubleSide);
    for (let i = at % step; i < n3; i += step) {
      const k = (j) => (idx ? idx.getX(i * 3 + j) : i * 3 + j);
      [a, b, c].forEach((q, j) => m.getVertexPosition(k(j), q).applyMatrix4(m.matrixWorld));
      n.subVectors(b, a).cross(c.clone().sub(a));
      const area = n.length() / 2;
      if (!(area > 1e-8)) continue;
      total += area;
      tris.push({ p: new THREE.Vector3().addVectors(a, b).add(c).divideScalar(3), n: n.clone().normalize(), area, both });
    }
    at += n3;
  }
  if (!tris.length) return [];
  // an even walk over the area: the big faces get more points than the small ones
  const out = [], each = total / many;
  let sum = 0, next = each / 2;
  for (const t of tris) {
    sum += t.area;
    if (sum < next) continue;
    out.push({ ...t, area: each * (Math.floor((sum - next) / each) + 1) });
    while (next <= sum) next += each;
  }
  return out;
}

// How much of the width of the map a panel over it hides, on the left and on the right (0 to 1), at the height where the item is going to be
function covered(dom) {
  const r = dom.getBoundingClientRect(), y = r.top + r.height * 0.45;
  let from = 0, best = [0, 0];                              // the widest stretch with only the map in it
  for (let i = 0; i <= 40; i++) if (i === 40 || document.elementFromPoint(r.left + r.width * (i + 0.5) / 40, y) !== dom) { if (i - from > best[1] - best[0]) best = [from, i]; from = i + 1; }
  return best[1] - best[0] < 14 ? [0, 0] : [best[0] / 40, 1 - best[1] / 40];           // (nothing of use left: as if nothing was over it)
}

// vp: the viewport. targets: what can hide the item (editor.pickTargets()). nodes: the 3D of the item (or items); box: a place without one. things, [{ nodes, box }]:
// several, each one worth the same, seen from the height of a person and, when they are in a room, from inside it: near enough to see them well is better than far
// enough for all of them. walls: more 3D that can hide them, out of the reach of the mouse (the other things of a proposal).
// Gives { pos, at, seen } (seen: the share of the item that is seen, 0 to 1), or null when there is nothing to show
export function frameView(vp, targets, { nodes = [], box = null, things = null, walls = [] }) {
  const cam = vp.camera;
  if (things) nodes = things.flatMap(t => t.nodes);
  for (const n of nodes) n.updateWorldMatrix(true, true);
  let meshes = nodes.flatMap(n => meshesOf(n));
  if (!meshes.length) meshes = nodes.flatMap(n => meshesOf(n, true));
  let corners = cornersOf(meshes);
  // (a name or an icon that always faces the camera: as wide from every side)
  const solid = nodes.some(n => meshesOf(n).length);
  for (const n of nodes) n.traverse((o) => {
    if (!o.isSprite || !o.visible || (solid && (o.userData.noPick || o.userData.isLabel))) return;
    const p = o.getWorldPosition(new THREE.Vector3()), s = o.getWorldScale(new THREE.Vector3()), w = s.x / 2, h = s.y / 2;
    for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(p.x + (i & 1 ? w : -w), p.y + (i & 2 ? w : -w), p.z + (i & 4 ? h : -h)));
  });
  if (!corners.length) {
    const b = new THREE.Box3();
    if (box) b.copy(box); else for (const n of nodes) b.expandByObject(n);
    if (b.isEmpty()) return null;
    corners = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
  }
  for (const t of things || []) if (!t.nodes.length && !t.box.isEmpty()) corners.push(t.box.min.clone(), t.box.max.clone());
  const all = new THREE.Box3().setFromPoints(corners), at = all.getCenter(new THREE.Vector3());
  let samples = [];
  if (things) {
    const list = things.length > MANY ? Array.from({ length: MANY }, (_, i) => things[Math.floor(i * things.length / MANY)]) : things, n = Math.max(1, Math.round(EACH / list.length));
    for (const t of list) {
      const own = samplesOf(t.nodes.flatMap(k => meshesOf(k, true)), n), sum = own.reduce((s, q) => s + q.area, 0), mid = t.box.getCenter(new THREE.Vector3());
      if (own.length) samples.push(...own.map(q => ({ ...q, area: q.area / sum })));
      else samples.push({ p: mid, n: null, area: 0.5, both: true }, { p: mid.clone().setZ(t.box.max.z), n: null, area: 0.5, both: true });
    }
  } else samples = samplesOf(meshes.length > 60 ? meshes.filter((_, i) => i % Math.ceil(meshes.length / 60) === 0) : meshes);
  // (a place with nothing drawn on it: its middle and its top)
  if (!samples.length) samples = [at, ...corners.filter((_, i) => i & 4)].map(p => ({ p: p.clone(), n: null, area: 1, both: true }));

  // the item goes in the middle of the part of the map with no panel over it
  const [hideL, hideR] = covered(vp.renderer.domElement);
  const tanV = Math.tan(cam.fov * DEG / 2), tanAll = tanV * (cam.aspect || 1), tanH = tanAll * (1 - hideL - hideR);
  const aside = (d, dist) => new THREE.Vector3().crossVectors(d, up0).normalize().multiplyScalar(dist * tanAll * (hideR - hideL));
  const standAt = (d, dist) => at.clone().addScaledVector(d, -dist).add(aside(d, dist));
  const up0 = new THREE.Vector3(0, 0, 1), right = new THREE.Vector3(), up = new THREE.Vector3(), v = new THREE.Vector3();
  const dirOf = (yaw, pitch) => new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch));
  // how far back the camera must be, looking this way, for every corner to be inside the view
  const fit = (d) => {
    right.crossVectors(d, up0);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0); else right.normalize();
    up.crossVectors(right, d);
    let far = 0;
    for (const c of corners) {
      v.subVectors(c, at);
      const depth = v.dot(d);
      far = Math.max(far, Math.abs(v.dot(right)) * MARGIN / tanH - depth, Math.abs(v.dot(up)) * MARGIN / tanV - depth);
    }
    return Math.max(NEAREST, far);
  };

  // what stands around the item and could hide it
  const own = new Set(), forced = new Set();                 // forced: the ones of walls, which the mouse goes through
  for (const n of nodes) n.traverse(o => own.add(o));
  const reach = Math.max(all.getSize(new THREE.Vector3()).length() * 2.4, 3), around = [], sphere = new THREE.Sphere(), middle = new THREE.Vector3();
  const collect = (o, all = false) => {
    if (o.visible === false || own.has(o) || (all ? o.userData.selOverlay : isMark(o))) return;
    if (o.isMesh && o.geometry?.getAttribute('position') && isShown(o) && o.layers.test(cam.layers)) {      // (what a proposal of the AI takes away hides nothing)
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some(m => !seeThrough(m))) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
        if (sphere.radius > 0 && middle.copy(sphere.center).distanceTo(at) < sphere.radius + reach) { around.push(o); if (all) forced.add(o); }
      }
    }
    for (const c of o.children) collect(c, all);
  };
  for (const t of targets) collect(t);
  for (const w of walls) { w.updateWorldMatrix(true, true); collect(w, true); }

  const rc = new THREE.Raycaster();
  rc.camera = cam;                                          // (the names and icons that face the camera ask for it)
  const matOf = (h) => (Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material);
  const hitsOf = (o) => { const list = []; if (forced.has(o)) Object.getPrototypeOf(o).raycast.call(o, rc, list); else o.raycast(rc, list); return list.filter(h => h.distance >= rc.near && h.distance <= rc.far && !seeThrough(matOf(h))); };
  // is there something between the camera and this point? (what hid the last one is tried first)
  // (things: a wall seen from its back is not drawn, and it still is a wall: the camera is on the side of it where the things are)
  let last = 0;
  const hidden = (pos, p) => between(pos, p) || (!!things && between(p, pos));
  const between = (pos, p) => {
    const d = v.subVectors(p, pos).length();
    if (d < 0.05) return false;
    rc.set(pos, v.divideScalar(d)); rc.near = Math.min(0.05, d * 0.05); rc.far = d - rc.near;
    for (let i = 0; i < around.length; i++) {
      const k = i === 0 ? last : i <= last ? i - 1 : i;
      if (around[k] && hitsOf(around[k]).length) { last = k; return true; }
    }
    return false;
  };
  // the farthest the camera can stand from the middle of the item, this way, with nothing between them
  const room = (d, dist) => {
    rc.set(at.clone().addScaledVector(d, -dist), d); rc.near = 0; rc.far = dist - 0.02;
    let free = dist;
    for (const o of around) for (const h of hitsOf(o)) free = Math.min(free, dist - h.distance);
    if (things) { rc.set(at.clone(), d.clone().negate()); for (const o of around) for (const h of hitsOf(o)) free = Math.min(free, h.distance); }
    return free;
  };
  // is the point in the view? (things: the camera may stand nearer than all of them ask for, and then only some are in the view)
  const inView = (pos, d, p) => {
    right.crossVectors(d, up0);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0); else right.normalize();
    up.crossVectors(right, d);
    v.subVectors(p, pos);
    const depth = v.dot(d), x = v.dot(right) / depth, y = v.dot(up) / depth;
    return depth > 0.4 && x > tanAll * (2 * hideL - 1) && x < tanAll * (1 - 2 * hideR) && Math.abs(y) < tanV;
  };
  // What is this near would be cut by the near plane of the camera (the ceiling over it would not be drawn): it stands a bit away
  const apart = (pos) => {
    for (const [x, y, z] of [[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
      rc.set(pos, new THREE.Vector3(x, y, z)); rc.near = 0; rc.far = APART;
      let near = APART;
      for (const o of around) for (const h of hitsOf(o)) near = Math.min(near, h.distance);
      pos.addScaledVector(rc.ray.direction, near - APART);
    }
    return pos;
  };
  // the area of the item turned to the camera, with (rays) or without what hides it; d: only what is in the view, looking this way; least: with less than this it
  // is of no use, and the rest is not looked at. (things: a ground seen from 20 degrees up is well seen)
  const seen = (pos, rays, d = null, least = 0) => {
    const list = [];
    let left = 0, sum = 0;
    for (const t of samples) {
      if (d && !inView(pos, d, t.p)) continue;
      const cos = t.n ? v.subVectors(pos, t.p).normalize().dot(t.n) : 1, face = t.both ? Math.abs(cos) : Math.max(0, cos), w = t.area * (things ? Math.min(1, face * 3) : face);
      if (w > 0) { list.push([t.p, w]); left += w; }
    }
    if (!rays) return left;
    for (const [p, w] of list) { if (sum + left < least) return 0; left -= w; if (!hidden(pos, p)) sum += w; }
    return sum;
  };

  // under the map: nothing below the camera, where the item has a ground (seen from there, the ground is not even drawn)
  const down = new THREE.Vector3(0, 0, -1);
  const overGround = (p) => { rc.set(p, down); rc.near = 0; rc.far = 600; return rc.intersectObjects(targets, true).some(h => !own.has(h.object) && !isMark(h.object) && isShown(h.object)); };
  let grounded = null;
  const buried = (pos) => { grounded ??= overGround(new THREE.Vector3(at.x, at.y, all.max.z + 0.5)); return grounded && !overGround(pos); };

  const now = vp.fly.aim(), yaw = Math.atan2(now.y, now.x), pitch = Math.max(-84 * DEG, Math.min(-12 * DEG, Math.asin(Math.max(-1, Math.min(1, now.z)))));
  const first = dirOf(yaw, pitch), ways = [];
  for (const y of YAWS) for (const p of things ? LOW : [pitch / DEG, ...PITCHES]) {
    const d = dirOf(yaw + y * DEG, p * DEG), dist = fit(d);
    // (things: another side costs little, another height a lot)
    const turn = things ? Math.abs(y) / 600 + Math.abs(p - EYES) / 20 + (p > -5 ? 0.35 : 0) : d.angleTo(first) / Math.PI + (p > -5 ? 0.35 : 0);
    ways.push({ d, dist, turn, open: seen(standAt(d, dist), false) });
  }
  const best = Math.max(...ways.map(w => w.open), 1e-9), started = performance.now();
  let pick = null;
  for (const w of ways.sort((x, y) => x.turn - y.turn)) {
    if (w.open / best < 0.12) continue;
    const tries = [w.dist], free = room(w.d, w.dist);
    if (free < w.dist) tries.push(free - Math.min(0.3, free * 0.15));       // on this side of the wall
    for (const dist of tries) {
      if (dist < 0.5) continue;
      const pos = things || dist < w.dist ? apart(standAt(w.d, dist)) : standAt(w.d, dist), near = Math.min(1, dist / w.dist), least = pick && things ? (pick.kept + w.turn * 0.25) * best : 0;
      const part = seen(pos, true, things ? w.d : null, least) / best;
      let score = part * (things?.length > 1 ? 0.8 + 0.2 * near : 0.25 + 0.75 * near), kept = score - w.turn * 0.25;
      if (score > 0 && (!pick || kept > pick.kept) && buried(pos)) { score *= 0.3; kept = score - w.turn * 0.25; }
      if (!pick || kept > pick.kept) pick = { pos, at: at.clone().add(aside(w.d, dist)), kept, score, seen: Math.min(1, part) };
    }
    if (pick.score >= (things ? 0.85 : GOOD) || (things && pick.kept >= 1 - w.turn * 0.25)) break;
    if (performance.now() - started > (things?.length > 1 ? BUDGET * 1.6 : BUDGET)) break;
  }
  if (!pick) { const w = ways.sort((x, y) => x.turn - y.turn)[0]; pick = { pos: standAt(w.d, w.dist), at: at.clone().add(aside(w.d, w.dist)), seen: 0 }; }
  return { pos: pick.pos, at: pick.at, seen: pick.seen };
}

// Is there nothing of the map between these two points?
export function clearBetween(targets, cam, from, to) {
  const d = new THREE.Vector3().subVectors(to, from), len = d.length();
  if (len < 0.1) return true;
  const rc = new THREE.Raycaster(from, d.divideScalar(len), 0, len - 0.3);
  rc.camera = cam;
  return !rc.intersectObjects(targets, true).some(h => isShown(h.object) && !isMark(h.object) && !seeThrough(Array.isArray(h.object.material) ? h.object.material[0] : h.object.material));
}
