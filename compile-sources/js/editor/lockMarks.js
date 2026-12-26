// SPDX-License-Identifier: MPL-2.0
// The padlocks drawn over the items that the map list locks (ui/mapList.js): one over each item, always in front and of the same size on
// the screen, only near the camera (a locked category of many objects does not cover the whole map). A click on a padlock unlocks
// the item (Editor.unlockItem). An attached object locked with the item it hangs on has no padlock of its own: the parent has it.
import * as THREE from 'three';
import { MAP_KINDS, categoryOf } from './mapList.js';
import { isShown } from './viewport.js';

const SIZE = 26;          // px on the screen
const NEAR = 220;         // m from the camera
const AGAIN_MS = 1500;    // measured again now and then (a model that came in later changes the box)

function lockTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(22, 24, 30, 0.88)';
  g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  g.lineWidth = 3; g.strokeStyle = '#f0a630'; g.stroke();
  g.lineWidth = 5.5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(23.5, 31); g.lineTo(23.5, 24); g.arc(32, 24, 8.5, Math.PI, 0); g.lineTo(40.5, 31); g.stroke();
  g.fillStyle = '#f0a630';
  g.beginPath(); g.roundRect(17, 29, 30, 21, 4); g.fill();
  g.fillStyle = 'rgba(22, 24, 30, 0.95)';
  g.beginPath(); g.arc(32, 37.5, 3.4, 0, Math.PI * 2); g.fill();
  g.fillRect(30.7, 38, 2.6, 7);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LockMarks {
  constructor(editor) {
    this.ed = editor;
    this.items = [];                 // { uid, pos } of the padlocks drawn
    this.sig = '';
    this.measuredAt = 0;
    this.camAt = new THREE.Vector3(Infinity, 0, 0);
    this.geo = new THREE.BufferGeometry();
    this.mat = new THREE.PointsMaterial({ map: lockTexture(), size: SIZE, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, alphaTest: 0.05 });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.renderOrder = 998;
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.userData.noPick = true;
    this.points.raycast = () => {};
    editor.vp.scene.add(this.points);
  }

  projects() {
    const ed = this.ed;
    return [ed.project, ...(ed.extraProjects ? [...ed.extraProjects.values()].map(e => e.project) : [])].filter(Boolean);
  }

  // force: the list changed (ui/mapList.js)
  update(force = false) {
    const ed = this.ed, cam = ed.vp.camera.position;
    const projects = this.projects();
    const sig = projects.map(p => `${p.name}:${p.version}`).join('|') + `|${ed.nodes.size}`;
    const now = performance.now();
    const moved = cam.distanceTo(this.camAt) > 20;
    if (!force && sig === this.sig && !moved && !(this.items.length && now - this.measuredAt > AGAIN_MS)) return;
    this.sig = sig; this.measuredAt = now; this.camAt.copy(cam);
    const items = [];
    for (const p of projects) {
      const L = p.list;
      if (!L?.anyLocked) continue;
      for (const kind of MAP_KINDS) {
        for (const o of p[kind] || []) {
          if (!L.isLocked(o.uid, categoryOf(kind, o))) continue;
          if (Math.hypot(o.x - cam.x, o.y - cam.y) > NEAR) continue;
          const node = ed.nodes.get(o.uid);
          if (!node || !isShown(node)) continue;          // hidden: no padlock
          const box = ed.boxOfNode(node);
          const c = box.getCenter(new THREE.Vector3());
          items.push({ uid: o.uid, pos: new THREE.Vector3(c.x, c.y, box.max.z + 0.3) });
        }
      }
    }
    this.items = items;
    const arr = new Float32Array(items.length * 3), was = this.geo.getAttribute('position')?.array;
    items.forEach((it, i) => it.pos.toArray(arr, i * 3));
    if (was && was.length === arr.length && arr.every((v, i) => v === was[i])) return;      // (measured again, and nothing moved)
    this.geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.geo.computeBoundingSphere();
    this.points.visible = items.length > 0;
    ed.vp.requestRender?.();
  }

  // The padlock under the mouse (its uid), or null
  at(e) {
    if (!this.items.length || !this.points.visible) return null;
    const vp = this.ed.vp, r = vp.renderer.domElement.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bestD = SIZE / 2 + 3;
    const v = new THREE.Vector3();
    for (const it of this.items) {
      v.copy(it.pos).project(vp.camera);
      if (v.z > 1 || v.z < -1) continue;                        // behind the camera
      const d = Math.hypot((v.x + 1) / 2 * r.width - x, (1 - v.y) / 2 * r.height - y);
      if (d < bestD) { bestD = d; best = it.uid; }
    }
    return best;
  }
}
