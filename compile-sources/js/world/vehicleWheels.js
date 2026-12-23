// SPDX-License-Identifier: MPL-2.0
// The wheels of a vehicle model, for the previews that run vehicles on the ground (the race and the traffic)
import * as THREE from 'three';

// The middle of the wheels as the game holds them (front left, front right, rear left, rear right; a bike: front and rear), with their radius: from the
// model, and from what vehicles.ide says of their size. { x, y, z, r }; a model without wheels stands on the corners of its box
export function wheelPlaces(m, box, def, two) {
  m.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(m.matrixWorld).invert(), v = new THREE.Vector3(), named = new Map();
  m.traverse((o) => { const n = String(o.userData.frameName || o.name || '').toLowerCase(); if (/^wheel_/.test(n) && !named.has(n)) named.set(n, o); });
  const at = (n, size) => { const o = named.get(n); if (!o) return null; v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv); return { x: v.x, y: v.y, z: v.z, r: Math.max(0.12, (size || 0.7) / 2) }; };
  const found = two ? [at('wheel_front', def?.wheelF), at('wheel_rear', def?.wheelR)] : [at('wheel_lf_dummy', def?.wheelF), at('wheel_rf_dummy', def?.wheelF), at('wheel_lb_dummy', def?.wheelR), at('wheel_rb_dummy', def?.wheelR)];
  if (found.every(Boolean)) return found;
  const all = wheelsOf(m, box);
  return (two ? [{ x: 0, y: all[0].y }, { x: 0, y: all[2].y }] : all).map(w => ({ x: w.x, y: w.y, z: box.min.z + 0.3, r: 0.3 }));
}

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

