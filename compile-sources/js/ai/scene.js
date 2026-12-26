// SPDX-License-Identifier: MPL-2.0
// The scene of a draft for what asks the editor where things are (the diagnosis, the tools that separate faces and align): the items the draft did not touch are the
// ones on the map, and each one it changed or made is a box of its model in the place it would have.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { getLocalBox } from '../editor/editor.js';
import { sidesOf } from '../editor/editTools.js';
import { matrixOf } from './land.js';
import { liveOf } from './draft.js';

const same = (a, b) => a.model === b.model && a.x === b.x && a.y === b.y && a.z === b.z && a.rx === b.rx && a.ry === b.ry && a.rz === b.rz;

// project: where what those tools change goes, when it is not the draft; own: the axes are the ones of the first picked item
export function sceneOf(p, picked = [], { project = p, own = false } = {}) {
  const ed = app.editor, live = liveOf(p);
  if (p === live) return ed;
  const nodes = new Map(), root = new THREE.Group();                    // (what is on the map has a parent)
  for (const o of p.objects) {
    const was = live.find(o.uid), node = ed.nodes.get(o.uid);
    if (was && node && same(was, o)) { nodes.set(o.uid, node); continue; }
    const top = app.models.ready.get(o.model);
    if (!top) continue;                                                 // (still being read: as an item of the project whose model did not come)
    const box = new THREE.Object3D();
    box.userData.box = getLocalBox(top);
    box.userData.sides = sidesOf(top); box.userData.model = o.model;
    if (top.userData.noSize) box.userData.noSize = true;                // (an effect: fire, smoke, water)
    // (an own model has no collision in the files of the game: its shape is the ground of what is over it)
    if (app.gd.models.get(o.model)?.source === 'samsp-custom') box.add(top.clone());
    matrixOf(o).decompose(box.position, box.quaternion, box.scale);
    root.add(box);
    nodes.set(o.uid, box);
  }
  for (const k of ['vehicles', 'actors', 'pickups']) for (const o of p[k] || []) {
    const n = ed.nodes.get(o.uid), was = live.find(o.uid), top = app.models.ready.get(o.skin ?? o.model);
    if (n && was && same(was, o)) { nodes.set(o.uid, n); continue; }
    if (!top) continue;
    const box = new THREE.Object3D();
    box.userData.box = getLocalBox(top);
    matrixOf({ x: o.x, y: o.y, z: o.z, rz: o.rz }).decompose(box.position, box.quaternion, box.scale);
    root.add(box);
    nodes.set(o.uid, box);
  }
  return Object.create(ed, {
    nodes: { value: nodes },
    kindOf: { value: (uid) => p.kindOf(uid) },
    findProjectOf: { value: () => p },
    selectedItems: { value: () => picked.map(uid => ({ uid, kind: p.kindOf(uid), item: p.find(uid), project })) },
    space: { value: own ? 'local' : 'world' }, isProjectReadonly: { value: () => false }, attachGizmo: { value: () => {} }, refreshSelectionBoxes: { value: () => {} },
  });
}
