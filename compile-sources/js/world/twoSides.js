// SPDX-License-Identifier: MPL-2.0
// See-through surfaces with two sides (leaves, fences, glass) are drawn twice, the back and then the front, so that what is behind is seen through
// what is in front. three.js does it by turning the material around twice for each object of each picture, and each turn makes it work out the
// program of the material again: with the trees of a street that was a fifth of the time of a picture, and MB of garbage a second. Here the back is a
// material of its own, which takes everything from the first one: the same picture, point by point, with nothing worked out again.
import * as THREE from 'three';

const backs = new WeakMap(), turned = new Set();

function backOf(m) {
  let b = backs.get(m);
  if (b) return b;
  // (what it does not have it reads from m, so a new color or picture of m is its own at once; its number and its listeners cannot be the ones of m)
  b = Object.create(m, { side: { value: THREE.BackSide }, id: { value: new THREE.Material().id }, _listeners: { value: undefined, writable: true } });
  backs.set(m, b);
  m.addEventListener('dispose', () => b.dispatchEvent({ type: 'dispose' }));
  return b;
}

// Called by the renderer right before an object is drawn with a material
THREE.Material.prototype.onBeforeRender = function (renderer, scene, camera, geometry, object, group) {
  if (!turned.has(this)) {
    if (this.side !== THREE.DoubleSide || !this.transparent || this.forceSinglePass || !scene.isScene) return;
    turned.add(this);
    this.side = THREE.FrontSide;                       // (until the end of this picture: with one side, the renderer draws it once)
  }
  renderer.renderBufferDirect(camera, scene, geometry, backOf(this), object, group);
};
THREE.Scene.prototype.onAfterRender = function () {
  for (const m of turned) m.side = THREE.DoubleSide;
  turned.clear();
};
