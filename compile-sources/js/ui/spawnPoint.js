// SPDX-License-Identifier: MPL-2.0
// The project's spawn point (Singleplayer) is an item like the others (kind "spawns", at most one): it is selected, moved, turned,
// copied into the undo history and deleted with the editor's own tools. This only creates it and takes the camera to it.
import { app } from './common.js';
import { frontView, groundAhead, groundUnder, roomAt } from '../world/spawn.js';
import { sharedGround } from '../world/groundCol.js';

const r2 = (v) => Math.round(v * 100) / 100;
const heading = (dir) => ((Math.atan2(-dir.x, dir.y) * 180 / Math.PI) % 360 + 360) % 360;

export const spawnItem = () => (app.project?.mode === 'sp' ? app.project.spawns?.[0] || null : null);

// In front of the camera, on the ground where it looks (groundAhead), facing the way it looks
export function cameraSpot() {
  const cam = app.vp.camera;
  const dir = cam.getWorldDirection(new cam.position.constructor());
  const p = groundAhead(app.editor, cam);
  return { x: r2(p.x), y: r2(p.y), z: r2(p.z), rz: r2(heading(dir)) };
}

// ---------------------------------------------------------------------------  where the test in the game starts (spLive.js); the project is not changed
// The interior of the game a place is in: the one of the pieces of map and of the project nearest to it (0 = the open world)
export function interiorAt(x, y, z) {
  const near = [...app.streamer.instancesNear(x, y, z, 40), ...app.project.objects]
    .map(o => ({ n: o.interior > 0 && o.interior !== 13 ? o.interior : 0, d: Math.hypot(o.x - x, o.y - y, o.z - z) })).filter(o => o.d <= 40).sort((a, b) => a.d - b.d).slice(0, 9);
  const votes = new Map();
  for (const o of near) votes.set(o.n, (votes.get(o.n) || 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
}

// Seen from far, the ground on the screen is the far model of the map, up to some meters off its collision: a test that begins there would leave the
// player inside the ground. far(s): may it be so? feetOver(s): the height where his feet go (null while the collision there is being read)
const FAR = 100, OVER = 3, LEVEL = 0.3, BODY = 1.8; // m from the camera; how far up the ground is looked for; what is the same ground; the room he takes
const far = (s) => Math.hypot(...['x', 'y', 'z'].map(k => app.vp.camera.position[k] - s[k])) > FAR;
export const markFar = (s) => (s && far(s) ? { ...s, far: true } : s);
export function feetOver(s) {
  const zs = sharedGround(app.gd, app.streamer).surfacesAt(s.x, s.y, s.z + OVER, s.z - LEVEL);
  if (!zs) return null;
  if (!zs.length || zs.some(z => z < s.z + LEVEL)) return s.z;
  return zs.sort((a, b) => a - b).reduce((at, z) => (z - at < BODY ? z : at));                // (a step or a slab over the ground: on top of it)
}
// The start of a test in the game, with the feet on the ground. up: how much over the feet its z is
export async function onGround(s, up = 0) {
  if (!s?.far) return s;
  const { far: _, ...at } = s, feet = { ...at, z: at.z - up };
  let z = null;
  for (const end = performance.now() + 4000; (z = feetOver(feet)) === null && performance.now() < end;) await new Promise(r => setTimeout(r, 50));
  return { ...at, z: (z ?? feet.z) + up };
}

// Where the camera looks, on the ground; where the player would be inside something, some steps back toward the camera
export function cameraStart() {
  const s = cameraSpot(), a = s.rz * Math.PI / 180;
  let best = s;
  for (let k = 0; k <= 12; k++) {
    const x = s.x + Math.sin(a) * k * 0.75, y = s.y - Math.cos(a) * k * 0.75;
    const z = k ? groundUnder(app.editor, x, y, s.z + 1.2) : s.z;
    if (z === null || !roomAt(app.editor, x, y, z)) continue;
    best = { x, y, z, rz: s.rz };
    break;
  }
  return markFar({ ...best, interior: interiorAt(best.x, best.y, best.z) });
}

// On top of what is selected (an item of the project or an object of the game); null with nothing selected
export function selectionStart() {
  const ed = app.editor, s = ed.selectedItems()[0], o = s?.item || ed.worldSel;
  if (!o || typeof o.x !== 'number') return null;
  const node = s ? ed.nodes.get(s.uid) : app.streamer.shown.get(o.index), box = node && ed.boxOfNode(node);
  const top = box && !box.isEmpty() ? box.max.z + 0.3 : o.z + 1;
  const z = groundUnder(ed, o.x, o.y, top) ?? o.z;
  return markFar({ x: o.x, y: o.y, z, rz: cameraSpot().rz, interior: o.interior > 0 && o.interior !== 13 ? o.interior : interiorAt(o.x, o.y, z) });
}

export function createSpawn() {
  if (spawnItem()) return spawnItem();
  const created = app.project.add('spawns', cameraSpot(), 'Criar o local de spawn');
  app.editor.syncAll();
  return created;
}

// The camera goes to the front of the spawn point (where its arrow points) and it is selected (the gizmo appears)
export function focusSpawn() {
  const s = spawnItem();
  if (!s) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  app.editor.syncAll();
  app.editor.select([s.uid]);
  const v = frontView(s.x, s.y, s.z, s.rz);
  app.vp.camera.position.copy(v.pos);
  app.vp.fly.lookAt(v.at);
}
