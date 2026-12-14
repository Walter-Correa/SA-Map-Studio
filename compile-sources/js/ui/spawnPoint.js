// SPDX-License-Identifier: MPL-2.0
// The project's spawn point (Singleplayer) is an item like the others (kind "spawns", at most one): it is selected, moved, turned,
// copied into the undo history and deleted with the editor's own tools. This only creates it and takes the camera to it.
import { app } from './common.js';
import { frontView, groundAhead } from '../world/spawn.js';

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
