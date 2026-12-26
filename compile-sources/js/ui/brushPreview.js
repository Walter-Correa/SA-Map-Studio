// SPDX-License-Identifier: MPL-2.0
// The objects a click of the brush would paint where the mouse is, on the map before the click (ui/brush.js): the models themselves, with a faint color
// over them that says they are not there yet. When the click comes the same objects become the ones of the stroke, so nothing changes place.
import * as THREE from 'three';
import { app } from './common.js';
import { redOver } from '../editor/redMarks.js';

const SPARE = 40;                                 // models kept hidden for the next place, of each kind

// The faint color over what is not in the project yet
export function faintMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0xf0a630, transparent: true, opacity: 0.07, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.userData.asUnder = true;                      // (editor/redMarks.js)
  return m;
}

export class PaintPreview {
  constructor() {
    this.group = null; this.kinds = new Map();      // model -> its copies in the group: [{ o, faint: the color over it }]
    this.faint = faintMaterial();
  }

  // items: the ones of a stroke (editor/scatter.js)
  show(items) {
    if (!this.group) { this.group = new THREE.Group(); this.group.name = 'brushPreview'; this.group.userData.noPick = true; app.vp.scene.add(this.group); }
    const used = new Map();
    for (const it of items) {
      let kind = this.kinds.get(it.model);
      if (!kind) this.kinds.set(it.model, kind = []);
      const n = used.get(it.model) || 0;
      used.set(it.model, n + 1);
      if (!kind[n]) {
        const o = ghostOf(it.model);
        if (!o) { used.set(it.model, n); continue; }
        this.group.add(o);
        kind.push({ o, faint: redOver(o, this.faint) });
      }
      placeAt(kind[n].o, it);
    }
    for (const [model, kind] of this.kinds) {
      const n = used.get(model) || 0;
      for (const { o } of kind.splice(n + SPARE)) this.group.remove(o);
      kind.forEach(({ o }, i) => { o.visible = i < n; });
    }
    app.vp.requestRender();
  }

  hide() { if (this.group) { app.vp.scene.remove(this.group); this.group = null; this.kinds.clear(); app.vp.requestRender(); } }

  // The click came: the objects without the color, in their group, which now belongs to the stroke
  take() {
    const g = this.group || new THREE.Group();
    g.name = '';
    for (const kind of this.kinds.values()) for (const { o, faint } of kind) { if (!o.visible) g.remove(o); else for (const ov of faint) ov.parent?.remove(ov); }
    g.userData.noPick = true;
    if (!g.parent) app.vp.scene.add(g);
    this.group = null; this.kinds.clear();
    return g;
  }
}

export function ghostOf(model) {
  const o = app.models.instantiate(model);
  o?.traverse(m => { m.raycast = () => {}; });
  return o;
}

export function placeAt(o, it) {
  o.position.set(it.x, it.y, it.z);
  o.rotation.set(it.rx * Math.PI / 180, it.ry * Math.PI / 180, it.rz * Math.PI / 180, 'ZXY');
}
