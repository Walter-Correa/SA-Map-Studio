// SPDX-License-Identifier: MPL-2.0
// Collision view (View menu): over the models near the camera, and over the selected item wherever it is, what the player, the vehicles and the
// shots really touch: faces, boxes and spheres, with the color of what each one is made of. The models without any collision get stripes: the
// player goes through them. A click on the map says the surface of that point. Nothing of the project is changed.
import * as THREE from 'three';
import { app, $, esc } from '../ui/common.js';
import { t, onLanguageChange } from '../ui/i18n.js';
import { addMapBar } from '../ui/mapBars.js';
import { iplQuaternion } from '../world/models.js';
import { modelCol, colParts, hasParts, colGeometry } from '../world/collision.js';
import { colIndex } from '../world/colIndex.js';
import { SURFACE_GROUPS, surfaceGroup, readSurfaces } from '../data/surfaces.js';
import { customName } from './ownModels.js';

const NEAR = 220, MOST = 600, AT_ONCE = 6;          // m around the camera; instances drawn at the same time (the nearest ones); models read at the same time
const KEEP = 500;                                   // geometries of collisions kept for the next places

// Over the models: each point is drawn a little nearer to the camera than it is, so the collision that is at the very surface of its model shows in front of it
const VERTEX = /* glsl */`
attribute vec3 color; attribute vec3 edge;
varying vec3 vColor; varying vec3 vEdge; varying vec3 vView;
void main() {
  vColor = color; vEdge = edge;
  vec4 p = modelViewMatrix * vec4( position, 1.0 );
  vView = p.xyz;
  p.xyz *= 0.996;
  gl_Position = projectionMatrix * p;
}`;
const solid = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, vertexShader: VERTEX, fragmentShader: /* glsl */`
varying vec3 vColor; varying vec3 vEdge; varying vec3 vView;
void main() {
  vec3 n = normalize( cross( dFdx( vView ), dFdy( vView ) ) );
  vec3 w = fwidth( vEdge ) + 1e-5;
  vec3 k = smoothstep( vec3( 0.0 ), w * 1.4, vEdge );
  float line = 1.0 - min( k.x, min( k.y, k.z ) );
  line *= 1.0 - smoothstep( 0.25, 0.7, max( w.x, max( w.y, w.z ) ) );
  gl_FragColor = vec4( vColor * ( 0.62 + 0.38 * abs( n.z ) ) * ( 1.0 - line * 0.65 ), 0.66 + line * 0.3 );
}` });
// The stripes of a model without collision, only where its texture is not see-through: one material for each material of the models
// (all freed when nothing with stripes is drawn anymore: three.js keeps each material of its own shader until then)
const stripes = new Map(), blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
blank.needsUpdate = true;
function stripesOf(m) {
  if (!stripes.has(m)) stripes.set(m, new THREE.ShaderMaterial({ uniforms: { map: { value: m.map || blank } }, side: THREE.DoubleSide, transparent: true, depthWrite: false, vertexShader: /* glsl */`
varying vec2 vAt;
void main() { vAt = uv; vec4 p = modelViewMatrix * vec4( position, 1.0 ); p.xyz *= 0.996; gl_Position = projectionMatrix * p; }`, fragmentShader: /* glsl */`
uniform sampler2D map; varying vec2 vAt;
void main() {
  if ( texture2D( map, vAt ).a < 0.3 ) discard;
  gl_FragColor = vec4( 1.0, 0.12, 0.32, mix( 0.16, 0.72, step( 0.5, fract( ( gl_FragCoord.x + gl_FragCoord.y ) / 14.0 ) ) ) );
}` }));
  return stripes.get(m);
}
function freeStripes() { for (const s of stripes.values()) s.dispose(); stripes.clear(); }

const root = new THREE.Group(), drawn = new Map();  // what is drawn: key -> { mesh or group, key of the model, uid }
const parts = new Map();                            // model -> geometry, null (no collision) or undefined while it is read
const reading = new Set();
let on = false, bar = null, dirty = true, lastAt = 0, told = '', generation = 0;
const from = new THREE.Vector3(1e9, 0, 0), q = new THREE.Quaternion(), v = new THREE.Vector3();

const defOf = (id) => app.gd.models.get(id);
// Own models are kept by their files: one that is changed is read again
const keyOf = (def) => (def.source === 'samsp-custom' ? `${def.id}|${app.gd.entries.get(customName(def.id) + '.dff')?.img || ''}` : String(def.model).toLowerCase());

async function read(def, key) {
  reading.add(key);
  const asked = generation;
  let g = null;
  try {
    const col = await modelCol(app.gd, def), c = col && colParts(col.buffer, col.block);
    if (hasParts(c)) g = colGeometry(c);
  } catch { /* a collision that cannot be read counts as none */ }
  reading.delete(key);
  if (asked !== generation) { g?.dispose(); return; }
  parts.set(key, g);
  dirty = true;
}

// Every model instance to draw, nearest first: those of the map and the objects of the project, and the selected vehicle or object
function wanted(cam) {
  const out = [], st = app.streamer, ed = app.editor;
  for (const [index, obj] of st.shown) {
    const inst = obj.userData.instance;
    // (a distant version that the map does not link to its model has no collision either, and is not a hole in the map)
    if (inst.isLod || /^lod|lod$/i.test(inst.def.model) && inst.def.drawDist >= 300) continue;
    const d = v.set(inst.x, inst.y, inst.z).distanceTo(cam);
    if (d < NEAR * 2.2) out.push({ key: 'm' + index, def: inst.def, obj, inst, d });
  }
  const picked = new Set(ed.selection);
  for (const [uid, node] of ed.nodes) {
    const kind = node.userData.kind, sel = picked.has(uid);
    if (!node.visible || !(kind === 'objects' || (sel && kind === 'vehicles'))) continue;
    const def = defOf(node.userData.model ?? ed.project.find(uid)?.model);
    if (!def) continue;
    const d = node.getWorldPosition(v).distanceTo(cam);
    if (sel || d < NEAR * 1.5) out.push({ key: 'o' + uid, def, obj: node, uid, d: sel ? -1 : d });
  }
  return out.sort((a, b) => a.d - b.d);
}

// A model of the map that only lies on the ground (a stain, a shadow, the paint of the road): that it has no collision says nothing
const box = new THREE.Box3();
const flat = (obj) => (obj.userData.lies ??= box.setFromObject(obj).getSize(v).z < 0.35);

// The parts of a model without collision, drawn with stripes over the model itself (its own geometries)
function striped(obj) {
  const g = new THREE.Group();
  obj.updateWorldMatrix(true, true);
  const back = obj.matrixWorld.clone().invert();
  obj.traverse((m) => {
    if (!m.isMesh || m.isSkinnedMesh || !m.visible || m.userData.noPick || m.userData.isLabel || !m.geometry?.getAttribute('position')) return;
    const c = new THREE.Mesh(m.geometry, Array.isArray(m.material) ? m.material.map(stripesOf) : stripesOf(m.material));
    c.matrixAutoUpdate = false;
    c.matrix.multiplyMatrices(back, m.matrixWorld);
    g.add(c);
  });
  return g;
}

function refresh() {
  const cam = app.vp.camera.position;
  dirty = false; lastAt = performance.now(); from.copy(cam);
  const keep = new Set();
  let n = 0;
  for (const w of wanted(cam)) {
    const key = keyOf(w.def);
    if (!parts.has(key)) {
      if (reading.size < AT_ONCE && !reading.has(key)) read(w.def, key);
      dirty ||= !reading.has(key);
      continue;
    }
    const g = parts.get(key);
    if (w.d > NEAR + (g?.boundingSphere.radius || 0) || n >= MOST) continue;
    if (!g && w.inst && flat(w.obj)) continue;
    n++;
    keep.add(w.key);
    let e = drawn.get(w.key);
    if (e && (e.g !== g || e.obj !== w.obj)) { root.remove(e.mesh); e = null; }
    if (!e) {
      const mesh = g ? new THREE.Mesh(g, solid) : striped(w.obj);
      mesh.renderOrder = 5;
      mesh.matrixAutoUpdate = false;
      mesh.userData.col = { def: w.def, none: !g };
      e = { mesh, g, obj: w.obj, inst: w.inst };
      drawn.set(w.key, e);
      root.add(mesh);
      if (w.inst) { mesh.matrix.compose(v.set(w.inst.x, w.inst.y, w.inst.z), iplQuaternion(w.inst, q), ONE); mesh.updateMatrixWorld(true); }
    }
  }
  for (const [key, e] of drawn) if (!keep.has(key)) { root.remove(e.mesh); drawn.delete(key); }
  if (stripes.size > 200) {                         // (the ones of what stayed behind)
    const used = new Set();
    root.traverse(o => { for (const m of [o.material || []].flat()) used.add(m); });
    for (const [m, s] of stripes) if (!used.has(s)) { s.dispose(); stripes.delete(m); }
  }
  if (parts.size > KEEP) {
    const used = new Set([...drawn.values()].map(e => e.g));
    for (const [key, g] of parts) { if (parts.size <= KEEP) break; if (!used.has(g)) { g?.dispose(); parts.delete(key); } }
  }
}
const ONE = new THREE.Vector3(1, 1, 1);

function frame() {
  if (!on) return;
  // the items of the project follow what is done to them
  for (const e of drawn.values()) if (!e.inst) { e.obj.updateWorldMatrix(true, false); e.mesh.matrix.copy(e.obj.matrixWorld); e.mesh.updateMatrixWorld(true); }
  const now = performance.now();
  if (now - lastAt > (dirty ? 100 : 600) && (dirty || now - lastAt > 1500 || from.distanceToSquared(app.vp.camera.position) > 36)) refresh();
}

// What a click touches: the nearest collision under the mouse (or the model without one)
async function tell(e) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const hits = rc.intersectObjects([root], true);
  // (a painting or a sheet of grass over the ground has no collision: what is right behind it counts)
  const h = hits[0] && (hits.find(x => x.object.material === solid && x.distance < hits[0].distance + 0.5) || hits[0]);
  if (!h) return;
  let o = h.object;
  while (!o.userData.col) o = o.parent;
  const { def, none: without } = o.userData.col, name = def.source === 'samsp-custom' ? def.name : def.model;
  if (without) told = t('{0} não tem colisão: o jogador passa por dentro.', `<b>${esc(name)}</b>`);
  else {
    const s = h.object.geometry.userData.surf[h.faceIndex], info = (await readSurfaces(app.gd))[s];
    const more = [info?.breaks && t('Quebra com tiros.'), info?.shootThrough && t('Os tiros atravessam.'), info?.steep && t('O jogador escorrega.')].filter(Boolean).join(' ');
    told = `${t('{0}: {1}', `<b>${esc(name)}</b>`, `<b>${esc(t(surfaceGroup(s).name))}</b>`)} <small>(${esc(info?.name || '')} ${s})</small> ${more}`;
  }
  if (on) show();
}

function show() {
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar col-bar'; bar.setAttribute('translate', 'no'); bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => { if (e.target.closest('button')) { $('#showCollision').checked = false; setCollisionView(false); } });
  }
  bar.hidden = !on;
  bar.innerHTML = `<div class="col-legend">${SURFACE_GROUPS.map(g => `<span><i style="background:#${g.color.toString(16).padStart(6, '0')}"></i>${esc(t(g.name))}</span>`).join('')}<span><i class="col-none"></i>${esc(t('Sem colisão'))}</span></div>`
    + `<div class="col-line"><span>${told || esc(t('Clique no mapa para saber de que é feito aquele ponto.'))}</span><button type="button" class="btn small">${esc(t('Esconder a colisão'))}</button></div>`;
}

export function setCollisionView(want) {
  if (on === want) return;
  on = want; told = ''; dirty = true;
  root.visible = on;
  if (!on) { for (const e of drawn.values()) root.remove(e.mesh); drawn.clear(); freeStripes(); }
  show();
}

export function setupCollisionView() {
  const box = $('#showCollision'), dom = app.vp.renderer.domElement;
  if (!box) return;
  root.name = 'colisao'; root.visible = false; root.userData.noPick = true;
  app.vp.scene.add(root);
  app.vp.onFrame(frame);
  box.checked = false;                              // (the browser may bring back the box of the last visit)
  box.addEventListener('change', () => { setCollisionView(box.checked); if (on) colIndex(app.gd); });
  const again = () => { dirty = true; };
  app.editor.on('change', again);
  app.editor.on('selection', again);
  window.addEventListener('samsp-custom-sprites', again);
  app.on('game-data', () => { generation++; for (const e of drawn.values()) root.remove(e.mesh); drawn.clear(); freeStripes(); for (const g of parts.values()) g?.dispose(); parts.clear(); reading.clear(); again(); });
  let down = null;
  dom.addEventListener('pointerdown', (e) => { down = on && e.button === 0 ? [e.clientX, e.clientY] : null; });
  dom.addEventListener('pointerup', (e) => { if (on && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4) tell(e); down = null; });
  onLanguageChange(() => { told = ''; if (bar) show(); });
}
