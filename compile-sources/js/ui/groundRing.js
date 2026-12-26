// SPDX-License-Identifier: MPL-2.0
// The circle of a brush, lying on the ground around the mouse (the object brush and the demolition), and what says that the camera moved under a mouse
// that stayed still.
import * as THREE from 'three';
import { app } from './common.js';
import { groundUnder } from '../editor/groundFollow.js';

const POINTS = 40;

const AGAIN = 120;                                // ms

// Calls again() when the camera flew, or the map around it came to the screen, with the mouse still: the place under it is another one. ready(): is
// there a brush waiting over the map
export function onViewMoved(ready, again) {
  const pos = new THREE.Vector3(), turn = new THREE.Quaternion();
  let shown = -1, at = 0;
  app.vp.onFrame(() => {
    if (!ready()) return;
    const { camera: cam, fly } = app.vp, now = performance.now(), n = app.streamer.shown.size;
    if (fly.looking || fly.panning || now - at < AGAIN || (n === shown && cam.position.equals(pos) && cam.quaternion.equals(turn))) return;
    pos.copy(cam.position); turn.copy(cam.quaternion); shown = n; at = now;
    again();
  });
}

export class GroundRing {
  hide() { if (this.line?.visible) { this.line.visible = false; app.vp.requestRender(); } }

  // at: its middle { x, y, z }; skip: what is not ground for it (editor/groundFollow.js)
  // piece: the ground that is ready there (editor/groundPatch.js)
  show(at, radius, color, skip = null, piece = null) {
    const line = this.line ||= this.make(), pos = line.geometry.attributes.position;
    line.visible = true;
    line.material.color.set(color);
    let last = at.z;
    for (let i = 0; i < POINTS; i++) {
      const a = i / POINTS * 2 * Math.PI, x = at.x + Math.cos(a) * radius, y = at.y + Math.sin(a) * radius;
      last = groundUnder(app.editor, x, y, at.z + radius * 1.5 + 2, skip, false, piece)?.z ?? last;
      pos.setXYZ(i, x, y, last + 0.08);
    }
    pos.needsUpdate = true;
    app.vp.requestRender();
  }

  make() {
    const line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 }));
    line.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3));
    line.renderOrder = 998; line.frustumCulled = false; line.userData.noPick = true; line.raycast = () => {};
    app.vp.scene.add(line);
    return line;
  }
}
