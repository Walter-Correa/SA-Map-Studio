// SPDX-License-Identifier: MPL-2.0
// Many buildings of the map at once: the ones inside a loop or a box drawn on the screen, around a place, of one model or of one file of the map.
// They come from the list of instances of the game and not from what is drawn, so a lamp too far away to be drawn goes with the street that was
// circled. What stands behind something else (the other side of a hill, the houses behind a wall) is left out: a small picture of the distances of
// what is on the screen says it. Used by ui/demolish.js, by the loop of the selection and by the inspector.
import * as THREE from 'three';
import { iplQuaternion } from '../world/models.js';
import { sharedGround } from '../world/groundCol.js';
import { isGroundModel } from '../world/groundModels.js';
import { objectCategory } from '../world/categories.js';
import { inPolygon } from './editTools.js';

const FAR = 3000;                                 // m: as far as the far versions of the map are drawn
const SMALL = 4;                                  // the picture of the distances has a quarter of the size of the screen
const UNKNOWN = 150;                              // m: half of the size of a piece of the map whose model was not read yet
const BEHIND = 10;                                // m: how much deeper than what is seen a building may stand (under a tree, behind a sign)

// Can the building be taken: a detailed one, still there, of a file of the map that is shown
const there = (st, inst) => !inst.isLod && !st.hidden.has(inst.index) && !st.hiddenIpls.has(inst.ipl);

// The box of a model, [min x, y, z, max x, y, z]: of its loaded model or of its collision; null while there is neither (read: the collision starts
// being read). inst: a building of the map, or an object of the project as { id, node: what is on the screen }
export const hasBox = (ed, inst) => !!boxOf(ed, inst);
function boxOf(ed, inst, read = false) {
  const box = ed.models.ready.get(inst.id)?.userData.box;
  if (box && !box.isEmpty()) return [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z];
  if (!inst.def) return null;
  const ground = sharedGround(ed.gd, ed.streamer);
  return (read ? ground.col(inst.def.model) : ground.cols.get(inst.def.model.toLowerCase()))?.bounds || null;
}

// Middle of a model and half of its size (the place of the instance while its box is not known)
const NOTHING = { x: 0, y: 0, z: 0, r: 0 };
function middle(ed, inst, read) {
  const b = boxOf(ed, inst, read);
  return b ? { x: (b[0] + b[3]) / 2, y: (b[1] + b[4]) / 2, z: (b[2] + b[5]) / 2, r: Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 } : NOTHING;
}

// The boxes of many buildings in one drawing, also of the ones that are not loaded (24 points for each)
const EDGES = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7], RED = new THREE.LineBasicMaterial({ color: 0xff5555 }), DOT = [-0.5, -0.5, 0, 0.5, 0.5, 1];
export function boxLines(ed, insts) {
  const pos = new Float32Array(insts.length * EDGES.length * 3), q = new THREE.Quaternion(), corner = Array.from({ length: 8 }, () => new THREE.Vector3());
  let n = 0;
  for (const inst of insts) {
    const b = boxOf(ed, inst) || DOT;
    if (!inst.node) iplQuaternion(inst, q);
    corner.forEach((c, i) => { c.set(b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]); if (inst.node) c.applyMatrix4(inst.node.matrixWorld); else c.applyQuaternion(q).add(inst); });
    for (const i of EDGES) { pos[n++] = corner[i].x; pos[n++] = corner[i].y; pos[n++] = corner[i].z; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, RED);
  lines.userData.noPick = lines.userData.ownsGeo = true;        // (editor.js refreshSelectionBoxes lets go of it)
  lines.raycast = () => {};
  lines.frustumCulled = false;
  return lines;
}

// Runs fn(inst, place of its middle, half of its size) for each building within `reach` m of x, y
function around(ed, x, y, reach, fn, read) {
  const st = ed.streamer, q = new THREE.Quaternion(), at = new THREE.Vector3(), mids = new Map();
  st.eachNear(x, y, reach, (inst) => {
    if (!there(st, inst)) return;
    let m = mids.get(inst.id);
    if (!m) mids.set(inst.id, m = middle(ed, inst, read));
    at.set(m.x, m.y, m.z).applyQuaternion(iplQuaternion(inst, q));
    at.x += inst.x; at.y += inst.y; at.z += inst.z;
    fn(inst, at, m.r);
  });
}

// ------------------------------------------------------------------------------------------------ on the screen

// (the distance from the camera in the four bytes of a pixel; nothing drawn there: all of them full)
const DISTANCE = {
  vertexShader: 'varying float d; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); d = length(p.xyz); gl_Position = projectionMatrix * p; }',
  fragmentShader: 'varying float d; const float REACH = ' + (FAR * 2).toFixed(1) + '; void main() { float v = clamp(d / REACH, 0.0, 0.999); '
    + 'vec3 parts = fract(v * vec3(1.0, 255.0, 65025.0)); parts.xy -= parts.yz / 255.0; gl_FragColor = vec4(parts, 0.0); }',
};

// How far what is drawn of the map is at each place of the screen: (x, y in px) => m, Infinity where there is nothing
function distances(vp, root) {
  const dom = vp.renderer.domElement, w = Math.max(8, Math.round(dom.clientWidth / SMALL)), h = Math.max(8, Math.round(dom.clientHeight / SMALL));
  const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true }), mat = new THREE.ShaderMaterial({ ...DISTANCE, side: THREE.DoubleSide, blending: THREE.NoBlending });
  const scene = new THREE.Scene(), px = new Uint8Array(w * h * 4), r = vp.renderer, was = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
  scene.matrixWorldAutoUpdate = false;
  scene.overrideMaterial = mat;
  scene.children.push(root);                      // (drawn from here once; it stays where it is in the scene of the map)
  try {
    r.setRenderTarget(target);
    r.setClearColor(0xffffff, 1);
    r.clear();
    r.render(scene, vp.camera);
    r.readRenderTargetPixels(target, 0, 0, w, h, px);
  } finally {
    r.setRenderTarget(null);
    r.setClearColor(was, alpha);
    scene.children.length = 0;
    target.dispose(); mat.dispose();
  }
  // (the farthest of the places around it: a wire or a leaf in front does not hide what is behind)
  return (x, y) => {
    const cx = Math.floor(x / SMALL), cy = h - 1 - Math.floor(y / SMALL);
    let far = 0;
    for (let i = Math.max(0, cx - 1); i <= Math.min(w - 1, cx + 1); i++) for (let j = Math.max(0, cy - 1); j <= Math.min(h - 1, cy + 1); j++) {
      const k = (j * w + i) * 4;
      if (px[k + 3]) return Infinity;
      far = Math.max(far, (px[k] / 255 + px[k + 1] / 65025 + px[k + 2] / 16581375) * FAR * 2);
    }
    return far;
  };
}

// What a loop drawn on the screen (points in px of the map view) has inside, as the camera is now:
//   near(at, r): may something of this half size around a place be inside; has(at, size, known): is the place inside, with nothing in front of it
//   (known: nothing is drawn there because the map is far away, and not because it is not there)
function loopView(ed, poly) {
  const cam = ed.vp.camera, dom = ed.vp.renderer.domElement, w = dom.clientWidth, h = dom.clientHeight, st = ed.streamer;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  cam.updateMatrixWorld();
  const look = cam.matrixWorldInverse.clone(), m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, look), p = new THREE.Vector3(), eye = cam.position.clone();
  const focal = cam.projectionMatrix.elements[5] * h / 2;
  let far = null;
  const seen = () => (far ||= distances(ed.vp, st.root));
  return {
    eye, seen,
    near(at, r) {
      const ahead = -p.copy(at).applyMatrix4(look).z;
      if (ahead < -r) return false;
      if (ahead < r * 1.5) return true;
      const px = r / (ahead - r) * focal;
      p.copy(at).applyMatrix4(m);
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
      return x + px >= x0 && x - px <= x1 && y + px >= y0 && y - px <= y1;
    },
    has(at, size, known) {
      const d = at.distanceTo(eye);
      if (d > FAR) return false;
      p.copy(at).applyMatrix4(m);
      if (p.z < -1 || p.z > 1) return false;
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
      if (x < x0 || x > x1 || y < y0 || y > y1 || !inPolygon(x, y, poly)) return false;
      const there = seen()(x, y);
      return there === Infinity ? known() : d <= there + size + BEHIND + d * 0.01;
    },
  };
}

// The buildings whose middle is inside the loop and which nothing hides
export function inLoop(ed, poly) {
  const view = loopView(ed, poly), out = [];
  around(ed, view.eye.x, view.eye.y, FAR, (inst, at, size) => { if (view.has(at, size, () => ed.streamer.shown.has(inst.index))) out.push(inst); });
  return out;
}

// The patches of vegetation of the ground whose middle is inside the loop, with the camera of the moment it was drawn (they may have to be read first)
export async function vegInLoop(ed, poly) {
  const veg = ed.vegetation, view = loopView(ed, poly), pieces = [], mid = new THREE.Vector3();
  view.seen();
  around(ed, view.eye.x, view.eye.y, FAR, (inst, at, size) => { if (ed.streamer.instanceVisibleByFilter(inst) && view.near(at, size || UNKNOWN)) pieces.push(inst); });
  await veg.read(pieces);
  return veg.trisOf(pieces, (a, b, c) => view.has(mid.copy(a).add(b).add(c).divideScalar(3), 0, () => false), (at, r) => view.near(at, r));
}

// ------------------------------------------------------------------------------------------------ around a place, by model, by file

// The buildings whose middle is within `radius` m of the place, and which are not far above or below it (an interior in the sky)
export function inCircle(ed, place, radius) {
  const out = [], tall = radius * 1.5 + 20;
  around(ed, place.x, place.y, radius + 260, (inst, at, size) => {
    if (Math.hypot(at.x - place.x, at.y - place.y) <= radius && Math.abs(at.z - place.z) <= tall + size) out.push(inst);
  }, true);
  return out;
}

// The building seen at a place of the map: from far away what is there is its LOD, and one LOD may stand for many (the one nearest to the place)
export function buildingAt(ed, inst, p) {
  if (!inst?.isLod) return inst || null;
  let best = null, least = Infinity;
  const q = new THREE.Quaternion(), at = new THREE.Vector3();
  for (const c of inst.children || []) {
    if (!there(ed.streamer, c)) continue;
    const m = middle(ed, c), d = at.set(m.x, m.y, m.z).applyQuaternion(iplQuaternion(c, q)).add(c).distanceToSquared(p);
    if (d < least) { least = d; best = c; }
  }
  return best;
}

// The buildings of the same model as this one: all of them, or up to `radius` m from it
export const sameModel = (ed, inst, radius = Infinity) => ed.streamer.ofModel(inst.id).filter(i => there(ed.streamer, i) && (radius === Infinity || Math.hypot(i.x - inst.x, i.y - inst.y, i.z - inst.z) <= radius));

// The buildings of a file of the map (.ipl), with the ones of its binary parts
export const sameFile = (ed, ipl) => ed.gd.instances.filter(i => i.ipl === ipl && there(ed.streamer, i));

// ------------------------------------------------------------------------------------------------ the terrain

// Is the building a piece of the ground? undefined while its collision is being read (the reading starts)
export const isGroundInst = (ed, inst) => isGroundModel(inst.def, sharedGround(ed.gd, ed.streamer).col(inst.def.model));

// Splits buildings into { rest, ground }, once the collisions of their models are read
export async function splitGround(ed, insts) {
  const models = new Map();
  for (const i of insts) if (!models.has(i.id)) models.set(i.id, i);
  let left = [...models.values()];
  while ((left = left.filter(i => isGroundInst(ed, i) === undefined)).length) await new Promise(done => setTimeout(done, 25));
  const rest = [], ground = [];
  for (const i of insts) (isGroundInst(ed, i) ? ground : rest).push(i);
  return { rest, ground };
}

// Categories of buildings, the most numerous first: [[category, how many]]
export function countCategories(insts) {
  const n = new Map(), of = new Map();
  for (const i of insts) {
    let c = of.get(i.id);
    if (!c) of.set(i.id, c = objectCategory(i.def));
    n.set(c, (n.get(c) || 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]);
}
export const ofCategory = (insts, cat) => insts.filter(i => objectCategory(i.def) === cat);
