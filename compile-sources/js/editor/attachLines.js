// SPDX-License-Identifier: MPL-2.0
// Lines that join an attached object to the vehicle or object it is attached to, while one of the two is selected and the camera is near. They are as long
// as the distance between the two, go with them, show through everything and are see-through, so as not to call more attention than the items. A dot marks
// the attached object and a diamond what it is attached to.
import * as THREE from 'three';
import { getLocalBox } from './editor.js';

const COLOR = 0x2ee6c8, OPACITY = 0.42, NEAR = 25, FAR = 40;                // (they fade away from NEAR to FAR meters from the camera)
const THICK = 0.002;                                                       // thickness of a line, per meter of distance to the camera: the same on the screen
const rod = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), ball = new THREE.SphereGeometry(1, 12, 8), gem = new THREE.OctahedronGeometry(1);
const look = () => new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, depthTest: false, depthWrite: false, fog: false });
const UP = new THREE.Vector3(0, 1, 0);
const a = new THREE.Vector3(), b = new THREE.Vector3(), dir = new THREE.Vector3();

// The middle of what is drawn of an item (its origin can be far from it)
function middle(node, out) {
  const box = getLocalBox(node);
  if (!box || box.isEmpty()) return out.copy(node.position);
  return node.localToWorld(box.getCenter(out));
}

export function startAttachLines(editor, viewport) {
  const group = new THREE.Group();
  group.name = 'attached';
  viewport.scene.add(group);
  const links = [];                                                        // the parts of each line, used again from frame to frame
  const part = (geo, order, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order; m.userData.noPick = true; m.raycast = () => {};
    group.add(m);
    return m;
  };
  const state = { on: true };
  viewport.onFrame(() => {
    let n = 0;
    if (state.on && editor.project && editor.selection.length) {
      const cam = viewport.camera.position, picked = new Set(editor.selection);
      for (const [to, children] of editor.attachedMap()) {
        const parent = editor.nodes.get(to);
        if (!parent || !parent.visible || !(picked.has(to) || children.some(c => picked.has(c.userData.uid)))) continue;
        middle(parent, b);
        for (const old of children) {
          const child = editor.nodes.get(old.userData.uid) || old;
          if (!child.visible || !(picked.has(to) || picked.has(child.userData.uid))) continue;
          middle(child, a);
          const len = a.distanceTo(b), away = Math.min(a.distanceTo(cam), b.distanceTo(cam));
          if (len < 0.02 || away >= FAR) continue;
          if (!links[n]) { const mat = look(); links[n] = { rod: part(rod, 1001, mat), ball: part(ball, 1002, mat), gem: part(gem, 1002, mat) }; }
          const k = links[n++];
          k.rod.material.opacity = OPACITY * Math.min(1, (FAR - away) / (FAR - NEAR));
          k.rod.position.copy(a).add(b).multiplyScalar(0.5);
          k.rod.quaternion.setFromUnitVectors(UP, dir.copy(b).sub(a).normalize());
          const r = THICK * k.rod.position.distanceTo(cam) * 0.5;
          k.rod.scale.set(r, len, r);
          k.ball.position.copy(a); k.ball.scale.setScalar(THICK * a.distanceTo(cam) * 1.9);
          k.gem.position.copy(b); k.gem.scale.setScalar(THICK * b.distanceTo(cam) * 3);
          for (const m of [k.rod, k.ball, k.gem]) m.visible = true;
        }
      }
    }
    for (let i = n; i < links.length; i++) for (const m of Object.values(links[i])) m.visible = false;
  });
  return state;
}
