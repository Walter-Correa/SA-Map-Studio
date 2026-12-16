// SPDX-License-Identifier: MPL-2.0
// The wheels of a vehicle model, for the previews that run vehicles on the ground (the race and the traffic)
import * as THREE from 'three';

// Where the four wheels of the model touch the ground, in its own place (x to the right, y ahead): from its wheels when it has them,
// else near the corners of its box
export function wheelsOf(m, box) {
  m.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(m.matrixWorld).invert();
  const found = ['wheel_lf_dummy', 'wheel_rf_dummy', 'wheel_lb_dummy', 'wheel_rb_dummy'].map(n => m.getObjectByName(n))
    .map(o => o && new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv));
  const size = box.getSize(new THREE.Vector3());
  if (found.every(Boolean) && found[0].y - found[2].y > 0.5 && found[1].x - found[0].x > 0.3) return found.map(v => new THREE.Vector3(v.x, v.y, box.min.z));
  const x = size.x * 0.4, yf = box.max.y - size.y * 0.2, yr = box.min.y + size.y * 0.2;
  return [[-x, yf], [x, yf], [-x, yr], [x, yr]].map(([wx, wy]) => new THREE.Vector3(wx, wy, box.min.z));
}

