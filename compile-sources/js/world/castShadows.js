// SPDX-License-Identifier: MPL-2.0
// The shadows that the sun throws in the 3D map, as the game does it: the trees, the wires, the signs and the bridges that have a mesh for it in their
// collision (578 models of the game), the objects of the project that use them and the vehicles. The body of the shadow is made here from that mesh and
// the place of the sun, and the graphics card finds what is inside it (its stencil), so the shadow falls right on slopes, stairs, walls and people.
// Two draws and one plain rectangle, whatever the number of shadows. Nothing is made while there is none around.
import * as THREE from 'three';
import { modelCol } from './collision.js';
import { colShadow } from '../formats/rwwrite.js';
import { iplQuaternion } from './models.js';
import { sunAt } from './timecyc.js';

const REACH = 90;                       // m: from the camera (the game stops at 50, where they are seen to appear)
const LONG = 60, SHORT = 5, FLYING = 40;// m: how far a shadow goes: of an object, a vehicle, a vehicle that flies
const MAX = 240000;                     // points of all of them together
const LOOK = 400;                       // ms between two looks at what is around
const MOST = 5;                         // shadows made again in one frame (the sun moved)
const TURN = 0.006;                     // how much the sun moves before they are made again

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);

// Where the light goes (a direction down): the one of the game, which never lets the sun lie down
export function shadowDir(time, out = new THREE.Vector3()) {
  const s = sunAt(time), l = Math.hypot(...s), x = s[0] / l, y = s[1] / l, d = Math.hypot(x, y) || 1e-6, k = (d + 1) / d;
  return out.set(-x * k, -y * k, -1.5).normalize();
}

// The body of the shadow of a mesh ({ verts, faces }) in a place of the world, thrown long m along dir: triangles, three numbers each point
function body(shape, matrix, dir, long) {
  const { verts, faces } = shape, n = verts.length / 3, w = new Float32Array(verts.length), e = matrix.elements, out = [], edges = new Map();
  for (let i = 0; i < n; i++) {
    const x = verts[i * 3], y = verts[i * 3 + 1], z = verts[i * 3 + 2];
    w[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; w[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; w[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const ox = dir.x * long, oy = dir.y * long, oz = dir.z * long;
  const near = (i) => out.push(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]), far = (i) => out.push(w[i * 3] + ox, w[i * 3 + 1] + oy, w[i * 3 + 2] + oz);
  const edge = (a, b) => { const back = b * 65536 + a; if (edges.has(back)) edges.delete(back); else edges.set(a * 65536 + b, 1); };
  for (let f = 0; f < faces.length; f += 3) {
    const a = faces[f], b = faces[f + 2], c = faces[f + 1];          // (the faces of a collision go round the other way)
    const ax = w[a * 3], ay = w[a * 3 + 1], az = w[a * 3 + 2], ux = w[b * 3] - ax, uy = w[b * 3 + 1] - ay, uz = w[b * 3 + 2] - az, vx = w[c * 3] - ax, vy = w[c * 3 + 1] - ay, vz = w[c * 3 + 2] - az;
    // (the ones that look to the sun close it above; their outline goes down to the end, where the same faces close it below)
    if ((uy * vz - uz * vy) * dir.x + (uz * vx - ux * vz) * dir.y + (ux * vy - uy * vx) * dir.z < 0) {
      near(a); near(b); near(c); far(a); far(c); far(b);
      edge(a, b); edge(b, c); edge(c, a);
    }
  }
  for (const k of edges.keys()) { const a = Math.floor(k / 65536), b = k % 65536; near(b); near(a); far(a); near(b); far(a); far(b); }
  return new Float32Array(out);
}

export function startCastShadows(vp, { streamer, ed, gd, ground }) {
  const geo = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(0), 3);
  let room = 0, attr = pos;
  geo.setAttribute('position', attr);
  geo.setDrawRange(0, 0);
  const side = (which, op) => new THREE.MeshBasicMaterial({
    side: which, colorWrite: false, depthWrite: false, fog: false, transparent: true, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilZFail: op,
  });
  const group = new THREE.Group(), add = (g, mat, order) => {
    const m = new THREE.Mesh(g, mat);
    Object.assign(m, { frustumCulled: false, renderOrder: order, raycast() { } });
    m.userData.noPick = true;
    group.add(m);
    return m;
  };
  // (what is in front of the back of the body and behind its front is inside it)
  add(geo, side(THREE.BackSide, THREE.IncrementWrapStencilOp), -900);
  add(geo, side(THREE.FrontSide, THREE.DecrementWrapStencilOp), -899);
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const dark = new THREE.ShaderMaterial({
    uniforms: { strong: { value: 0 } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: 'uniform float strong; void main() { gl_FragColor = vec4( 0.0, 0.0, 0.0, strong ); }',
    transparent: true, depthTest: false, depthWrite: false, stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 0, stencilFail: THREE.KeepStencilOp, stencilZPass: THREE.ZeroStencilOp,
  });
  add(all, dark, -898);
  group.name = 'sombras';
  group.visible = false;
  group.userData.inGame = true;                          // (the game draws them too: a photo without the marks of the editor keeps them, ui/media.js)
  vp.scene.add(group);
  vp.stencilled = group;                                 // (not drawn into a picture that has no stencil: editor/viewport.js)
  const has = !!vp.renderer.getContext().getContextAttributes()?.stencil;

  // on; more(add): what the test in the editor adds, its vehicles (add(node, def, flies))
  const state = { on: true, reach: REACH, more: null, count: 0, points: 0, dir: new THREE.Vector3(0, 0, -1) };
  const shapes = new Map(), parts = new Map(), cam = new THREE.Vector3(), now = new THREE.Vector3();
  let next = 0, dirty = false, round = 0;

  // The mesh of a model of the project: undefined while it is being read, null when it has none
  const shapeOf = (def) => {
    const key = `${def.source || ''}|${def.type}|${def.id}|${def.model}`, got = shapes.get(key);
    if (got !== undefined || shapes.has(key)) return got;
    shapes.set(key, undefined);
    modelCol(gd, def).then((c) => shapes.set(key, c ? colShadow(c.buffer, c.block) : null)).catch(() => shapes.set(key, null));
    return undefined;
  };
  const far = (x, y, z, r) => Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r > state.reach;
  const keep = (key, shape, long, place) => {
    let p = parts.get(key);
    if (!p || p.shape !== shape) { parts.set(key, p = { shape, long, m: new THREE.Matrix4().makeScale(0, 0, 0), dir: new THREE.Vector3(), tris: null, round }); dirty = true; }
    p.round = round; p.place = place; p.long = long;
  };
  const look = () => {
    round++;
    const col = ground();
    if (col) for (const [idx, o] of streamer.shown) {
      const inst = o.userData.instance;
      if (!inst || inst.isLod || far(inst.x, inst.y, inst.z, 60)) continue;
      const c = col.col(inst.def.model);
      if (!c?.shadow || far(inst.x, inst.y, inst.z, c.shadow.radius)) continue;
      keep(idx, c.shadow, LONG, inst);
    }
    const own = (key, node, def, long) => {
      if (!node.visible || !node.parent || !def) return;
      A.setFromMatrixPosition(node.matrixWorld);
      if (far(A.x, A.y, A.z, 40)) return;
      const s = shapeOf(def);
      if (s) keep(key, s, long, node);
    };
    for (const n of ed.nodes.values()) {
      const kind = n.userData.kind;
      if (kind === 'objects') own(n.userData.uid, n, gd.models.get(n.userData.model), LONG);
      else if (kind === 'vehicles') { const d = gd.models.get(n.userData.model); own(n.userData.uid, n, d, /plane|heli/.test(d?.vehicleType || '') ? FLYING : SHORT); }
    }
    state.more?.((key, node, def, flies) => own(key, node, def, flies ? FLYING : SHORT));
    for (const [k, p] of parts) if (p.round !== round) { parts.delete(k); dirty = true; }
  };

  // Every body in one list of points
  const join = () => {
    let n = 0;
    for (const p of parts.values()) if (p.tris) n += p.tris.length;
    n = Math.min(n, MAX * 3);
    if (n > room) { room = Math.min(MAX * 3, Math.ceil(n * 1.4 / 9) * 9); geo.dispose(); attr = new THREE.BufferAttribute(new Float32Array(room), 3); attr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('position', attr); }
    let at = 0;
    for (const p of parts.values()) { if (!p.tris || at + p.tris.length > n) continue; attr.array.set(p.tris, at); at += p.tris.length; }
    attr.clearUpdateRanges(); attr.addUpdateRange(0, at); attr.needsUpdate = true;
    geo.setDrawRange(0, at / 3);
    state.points = at / 3;
  };

  vp.onFrame(() => {
    const light = vp.gameLight, strong = light?.colors ? Math.floor(50 * light.colors.shadow / 256) / 255 : 0;
    if (!state.on || !has || strong <= 0) { if (group.visible) { group.visible = false; parts.clear(); dirty = true; } return; }
    vp.camera.getWorldPosition(cam);
    const t = performance.now();
    if (t >= next) { next = t + LOOK; look(); }
    shadowDir(light.time, now);
    let made = 0;
    for (const p of parts.values()) {
      const node = p.place.isObject3D ? p.place : null;
      if (node) M.copy(node.matrixWorld); else if (p.tris) M.copy(p.m); else M.compose(A.set(p.place.x, p.place.y, p.place.z), iplQuaternion(p.place, Q), ONE);
      const moved = !p.tris || !M.equals(p.m), turned = p.dir.distanceTo(now) > TURN;
      if (!moved && !(turned && made < MOST)) continue;
      if (!moved) made++;
      p.m.copy(M); p.dir.copy(now); p.tris = body(p.shape, M, now, p.long); dirty = true;
    }
    if (dirty) { dirty = false; join(); }
    state.count = parts.size; state.dir.copy(now);
    dark.uniforms.strong.value = strong;
    group.visible = state.points > 0;
  });
  return state;
}
