// SPDX-License-Identifier: MPL-2.0
// The red of what is about to go: over a whole model (redOver) and over the patches of vegetation of the ground (vegMarks). The selection is drawn with
// them, and so is what a brush would take where the mouse is (RedMarks: the demolition and the eraser of the object brush), so all of them look the same.
import * as THREE from 'three';
import { overlayMesh } from '../world/pedAnim.js';
import { boxLines, hasBox } from './mapArea.js';

export const MAX_RED = 600;                       // models in red at once (each one is drawn again for it); the others have only their box
const MAX_CUT = 150;                              // with more models than this at once, the leaves are not cut (it is one more drawing for each material)

// A color over a picture with holes (the leaves of a tree, a fence) has the same holes: else it would be a sheet of color around it
const cuts = new WeakMap();                       // the color -> WeakMap(picture -> the color with its holes)
function cutOut(color, under) {
  const map = under?.map;
  if (color.userData.asUnder && under) return sameAs(color, under);
  if (!map || !(under.alphaTest > 0)) return color;
  let byMap = cuts.get(color);
  if (!byMap) cuts.set(color, byMap = new WeakMap());
  let m = byMap.get(map);
  if (!m) {
    const least = under.alphaTest >= 0.3 ? '0.5' : '0.1';                              // (glass and smoke are drawn from very little on: world/models.js)
    byMap.set(map, m = Object.assign(color.clone(), { map }));
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `if (texture2D(map, vMapUv).a < ${least}) discard;`); };
    m.customProgramCacheKey = () => 'cut' + least;
  }
  return m;
}

// A faint color changes nothing of how the model looks: only the sides that are drawn have it, and what is half transparent has half of it
const sames = new WeakMap();                      // the color -> WeakMap(material -> the color as it needs it)
function sameAs(color, under) {
  let by = sames.get(color);
  if (!by) sames.set(color, by = new WeakMap());
  let m = by.get(under);
  if (!m) {
    by.set(under, m = Object.assign(color.clone(), { map: under.map, side: under.side }));
    if (!under.map) return m;
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'if (texture2D(map, vMapUv).a < 0.02) discard; diffuseColor.a *= texture2D(map, vMapUv).a;'); };
    m.customProgramCacheKey = () => 'asUnder';
  }
  return m;
}

// Puts a color over each mesh of a model, as a child of it (it goes with the model, and leaves the screen with it). Returns what was made
export function redOver(root, material, cut = true) {
  const made = [];
  root?.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry || mesh.userData.selOverlay || mesh.userData.slotOverlay) return;
    const ov = overlayMesh(mesh, material);         // (a person: bent by the same skeleton)
    if (cut) {
      const color = ov.material, own = Array.isArray(mesh.material) ? mesh.material.map(m => cutOut(color, m)) : cutOut(color, mesh.material);
      if (!Array.isArray(own) || own.some(m => m !== color)) ov.material = own;
    }
    ov.userData.noPick = true;
    ov.userData.selOverlay = true;
    ov.raycast = () => {};
    ov.layers.mask = mesh.layers.mask;              // (what is out of sight, in a proposal of the AI, has its red out of sight too)
    ov.renderOrder = 1000;                          // after everything else, so that a surface that is transparent (a road) does not cover the red
    mesh.add(ov);
    made.push(ov);
  });
  return made;
}

// The patches of vegetation, all in one mesh and one set of lines: many of them do not weigh. [] when none of them has its triangle
export function vegMarks(items, material, lineMaterial) {
  const drawn = new Set(), tri = [], line = [];
  for (const v of items) {
    if (!v.triVerts || drawn.has(v.triKey)) continue;
    drawn.add(v.triKey);
    const tv = v.triVerts;
    for (let i = 0; i + 8 < tv.length; i += 9) {    // the triangle of each placed copy of the model
      const ax = tv[i], ay = tv[i + 1], az = tv[i + 2] + 0.05;
      const bx = tv[i + 3], by = tv[i + 4], bz = tv[i + 5] + 0.05;
      const cx = tv[i + 6], cy = tv[i + 7], cz = tv[i + 8] + 0.05;
      tri.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      line.push(ax, ay, az, bx, by, bz, bx, by, bz, cx, cy, cz, cx, cy, cz, ax, ay, az);
    }
  }
  if (!tri.length) return [];
  const make = (Kind, points, mat, order) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const o = new Kind(geo, mat);
    o.userData.noPick = o.userData.ownsGeo = true;
    o.raycast = () => {};
    o.renderOrder = order;
    return o;
  };
  return [make(THREE.Mesh, tri, material, 999), make(THREE.LineSegments, line, lineMaterial, 1001)];
}

// The selection: the same, for however many things are in it
export const cutFor = (n) => n <= MAX_CUT;

export class RedMarks {
  constructor(ed) {
    this.ed = ed;
    this.over = new Map();                          // key -> { obj, parts }
    this.group = new THREE.Group();                 // the boxes and the vegetation
    this.group.userData.noPick = true;
    this.sig = '';
    ed.vp.scene.add(this.group);
  }

  // things: [{ key, obj: its model on the screen (null: it is not there), of: what its box is made of (editor/mapArea.js boxLines) }]; veg: patches of
  // vegetation. Only what changed since the last time is made again: this runs at each move of the mouse. Returns false when a model has nothing to put
  // the red on yet (it is still being read)
  show(things, veg = []) {
    const ed = this.ed, eye = ed.vp.camera.position;
    let red = things.filter(it => it.obj), boxed = ed.showSelectionBox ? things : things.filter(it => !it.obj);
    if (red.length > MAX_RED) {
      red = red.sort((a, b) => eye.distanceToSquared(a.obj.position) - eye.distanceToSquared(b.obj.position));
      if (!ed.showSelectionBox) boxed = [...boxed, ...red.slice(MAX_RED)];
      red.length = MAX_RED;
    }
    const now = new Map();
    let changed = false;
    for (const it of red) {
      const was = this.over.get(it.key);
      if (was?.obj === it.obj && was.parts.length) { this.over.delete(it.key); now.set(it.key, was); } else { now.set(it.key, { obj: it.obj, parts: redOver(it.obj, ed.selOverlayMat, red.length <= MAX_CUT) }); changed = true; }
    }
    for (const { parts } of this.over.values()) { for (const ov of parts) ov.parent?.remove(ov); changed = true; }
    this.over = now;
    const sig = boxed.map(it => it.key + (hasBox(ed, it.of) ? '' : '?')).join() + '|' + veg.map(v => v.triKey).join();
    if (sig !== this.sig) {
      this.sig = sig; changed = true;
      for (const o of this.group.children) o.geometry.dispose();
      this.group.clear();
      if (boxed.length) this.group.add(boxLines(ed, boxed.map(it => it.of)));
      if (veg.length) this.group.add(...vegMarks(veg, ed.selOverlayMat, ed.vegOverlayLineMat));
    }
    if (changed) ed.vp.requestRender();
    return red.every(it => now.get(it.key).parts.length);
  }

  hide() { if (this.over.size || this.group.children.length) this.show([]); }

  // Everything it drew (a photo without the signs of the editor hides them)
  drawn() { return [...[...this.over.values()].flatMap(o => o.parts), this.group]; }
}
