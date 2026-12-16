// SPDX-License-Identifier: MPL-2.0
// The 3D marker of the spawn point (Singleplayer): a green tube on the ground and an arrow for the way the player faces (0 degrees = north).
// The doors (world/doors.js) use the same base: the tube, the ring on the ground with its arrow and an X in the middle.
import * as THREE from 'three';

export const MARKER_R = 0.675; // radius of the tube of the spawn point and of the doors
// The markers are drawn after every see-through piece of the map (renderOrder up to 2.5, world/models.js). Drawn before them, as they write no depth, a wall or floor behind a marker was painted over it:
// inside the interiors (see-through walls and floors) the tube showed only through the doorway behind it
export const MARKER_ORDER = 1000;

// The arrow: a flat point of the ring, as thin as it, toward the way the player faces (+Y; 0 degrees = north). Its two back corners are on
// the outer edge of the ring, so its base lies on the band and the two read as one piece
function arrowGeometry(r) {
  const w = r * 0.5, y0 = Math.sqrt(r * r - w * w);
  const s = new THREE.Shape();
  s.moveTo(-w, y0);
  s.lineTo(w, y0);
  s.lineTo(0, r * 1.9);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

// The tube, the ring on the ground with its arrow and the X on the center. The ring, the arrow and the X are drawn after the solid things
// and after the tube (transparent pass, MARKER_ORDER), right on the surface, pulled in front of it by the polygon offset only (no gap
// between the ring and the ground: the ring is the soles of the player's feet). As solid pieces that do not write depth they were
// painted over by the ground drawn after them, and so they came and went as the map loaded new materials.
export const RING_Z = 0.01;
export function markerBase(hex, r = MARKER_R) {
  const flat = () => new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2.2, 28, 1, true),
    new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  tube.rotation.x = Math.PI / 2; // the scene's up is Z
  tube.position.z = 1.1;
  tube.renderOrder = MARKER_ORDER;
  const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.83, r, 28), flat());
  ring.position.z = RING_Z;
  ring.renderOrder = MARKER_ORDER + 1;
  const arrow = new THREE.Mesh(arrowGeometry(r), flat());
  arrow.position.z = RING_Z;
  arrow.renderOrder = MARKER_ORDER + 1;
  const parts = [tube, ring, arrow];
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.7, r * 0.1), flat());
    bar.rotation.z = a;
    bar.position.z = RING_Z;
    bar.renderOrder = MARKER_ORDER + 1;
    parts.push(bar);
  }
  return parts;
}

// Where the camera goes to look at a marker from its front (the side the arrow points to), never from behind it
export function frontView(x, y, z, rot, dist = 9, up = 5) {
  const a = (+rot || 0) * Math.PI / 180;
  return { pos: new THREE.Vector3(x - Math.sin(a) * dist, y + Math.cos(a) * dist, z + up), at: new THREE.Vector3(x, y, z + 1) };
}
// Inside an interior (small rooms, low ceilings) the camera stands lower and nearer: a little above the player's eyes, 3 m in front
export const INSIDE_VIEW = { dist: 3, up: 1.8 };

// The surfaces of the map a ray from a marker meets (not the markers, labels and pickups drawn over them), the water too (world/water.js)
function surfaceHits(editor, rc, skip = null) {
  const inSkip = (o) => { for (; o; o = o.parent) if (o === skip) return true; return false; };
  const hits = rc.intersectObjects(editor.pickTargets(), true).filter((h) => {
    const o = h.object, u = o.userData || {};
    return !(u.noPick || o.isSprite || u.isLabel || u.isPickup || u.isCheckpoint || u.isMapIcon || u.isSpawn || (skip && inSkip(o)));
  });
  const water = editor.vp?.water?.hit(rc);
  if (water) { hits.push({ ...water, object: { userData: {} } }); hits.sort((a, b) => a.distance - b.distance); }
  return hits;
}

// A front view (frontView) whose camera stays on this side of a wall, a ceiling or a piece of furniture that stands between it and
// the marker: a bit before what it meets, never nearer than `min`. The camera's position (a new vector)
export function clearView(editor, v, min = 0.8) {
  if (!editor?.pickTargets) return v.pos.clone();
  const dir = v.pos.clone().sub(v.at), len = dir.length();
  dir.normalize();
  const rc = new THREE.Raycaster(v.at.clone(), dir, 0, len);
  rc.camera = editor.vp?.camera;
  const hit = surfaceHits(editor, rc)[0];
  return hit ? v.at.clone().addScaledVector(dir, Math.max(min, hit.distance - 0.3)) : v.pos.clone();
}

// A see-through surface (the shadows and dirt drawn over the ground, such as hub_grnd_alpha: transparent or cut-out materials)
// floats a little over the ground and the player does not stand on it
function seeThrough(h) {
  const mat = h.object.material, m = Array.isArray(mat) ? mat[h.face?.materialIndex ?? 0] : mat;
  return !!m && (m.transparent || m.alphaTest > 0);
}

// The ring of a marker (the spawn point, a side of a door) is where the player's feet are. A weak magnet: when a move leaves it this
// close to a surface (above or below), it sticks to that surface; further away it moves freely. A solid surface in reach wins over a
// see-through one (else the ring stayed over the ground, on the shadows drawn over it). The height of that surface, or null.
export const SURFACE_STICK = 0.3;
export function stickToSurface(editor, x, y, z, skip = null) {
  if (!editor?.pickTargets) return null;
  const rc = new THREE.Raycaster(new THREE.Vector3(x, y, z + SURFACE_STICK), new THREE.Vector3(0, 0, -1), 0, SURFACE_STICK * 2);
  rc.camera = editor.vp?.camera;
  let best = null, bestSolid = false;
  for (const h of surfaceHits(editor, rc, skip)) {
    const solid = !seeThrough(h);
    if (best === null || (solid && !bestSolid) || (solid === bestSolid && Math.abs(h.point.z - z) < Math.abs(best - z))) { best = h.point.z; bestSolid = solid; }
  }
  return best === null ? null : Math.round(best * 100) / 100;
}

// Where the player stands when the camera places him (the spawn point): on the surface in the middle of the screen (8 m ahead when
// there is none), as a new entrance, and not up at the camera itself. On a wall or anything steep (or in the air), a step back
// toward the camera and down to the ground below
export function groundAhead(editor, cam) {
  const dir = cam.getWorldDirection(new THREE.Vector3());
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(0, 0), cam);
  rc.far = 400;
  // (a see-through piece lying on the ground, as the shadows and dirt drawn over it, is passed by; a see-through fence is a wall)
  const up = (h) => (h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).z : 1);
  const hits = surfaceHits(editor, rc), hit = hits.find(h => !seeThrough(h) || up(h) < 0.7) || hits[0];
  const p = hit ? hit.point.clone() : cam.position.clone().addScaledVector(dir, 8);
  const n = hit?.face ? { z: up(hit) } : null;
  if (!n || n.z < 0.7) {
    const flat = new THREE.Vector3(dir.x, dir.y, 0);
    if (flat.lengthSq() > 1e-6) p.addScaledVector(flat.normalize(), -MARKER_R);
    const down = new THREE.Raycaster(new THREE.Vector3(p.x, p.y, p.z + SURFACE_STICK), new THREE.Vector3(0, 0, -1), 0, 500);
    down.camera = cam;
    const below = surfaceHits(editor, down), g = below.find(h => !seeThrough(h)) || below[0];
    if (g) p.z = g.point.z;
  }
  return p;
}

// The ground right below a point (the water too), seen from it: for the player to stand on something chosen
export function groundUnder(editor, x, y, top) {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, y, top), new THREE.Vector3(0, 0, -1), 0, 500);
  rc.camera = editor.vp?.camera;
  const hits = surfaceHits(editor, rc);
  return (hits.find(h => !seeThrough(h)) || hits[0])?.point.z ?? null;
}

// Is there room for the player standing at a point: nothing above him, nor beside him at the height of his knees and of his chest?
export function roomAt(editor, x, y, z) {
  const rc = new THREE.Raycaster();
  rc.camera = editor.vp?.camera;
  const free = (h, dx, dy, dz, far) => {
    rc.set(new THREE.Vector3(x, y, z + h), new THREE.Vector3(dx, dy, dz));
    rc.far = far;
    return !surfaceHits(editor, rc).some(hit => !seeThrough(hit));
  };
  if (!free(0.5, 0, 0, 1, 1.4)) return false;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    if (!free(0.6, Math.cos(a), Math.sin(a), 0, 0.5) || !free(1.3, Math.cos(a), Math.sin(a), 0, 0.5)) return false;
  }
  return true;
}

export function createSpawnNode(o) {
  const hex = 0x7bff6b;
  const r = MARKER_R;
  const g = new THREE.Group();
  g.rotation.order = 'ZXY';
  g.userData = { uid: o.uid, kind: 'spawns', isSpawn: true };
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 8, 256, 48);
  ctx.fillStyle = '#7bff6b'; ctx.fillText('SPAWN', 128, 44);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  label.scale.set(4, 1, 1); label.position.z = 3.2; label.renderOrder = MARKER_ORDER + 10;
  g.add(...markerBase(hex, r), label);
  return g;
}
