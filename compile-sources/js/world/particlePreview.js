// SPDX-License-Identifier: MPL-2.0
// Particle emitters (fire, smoke, water, sparks...) have no visible mesh, so the editor shows them as a small box whose
// bottom face is the point where the game starts the effect (the particle entry of the model's 2D effects, read from
// the DFF). This module adds the model name under that point (only in the 3D map: parts marked mapOnly are hidden in
// the thumbnails), a small moving cloud of points that hints at the effect and, for the thumbnails only (thumbOnly),
// a still picture of the same cloud. In the map, the effects that the game's file describes are shown as they are in
// the game (objectEffects.js) and the cloud of points is hidden.
// The points move in the vertex shader, driven by one time value shared by every emitter (tickParticles).
import * as THREE from 'three';

const shared = { uTime: { value: 0 }, uViewH: { value: 900 } };
const BOX = 0.18;                                                   // side of the marker box (m)
// The parts made here belong to the model they were made for: userData.modelGpu says that their geometry, material and
// picture are freed when the model leaves memory (freeModelParts in models.js). Not ownsGpu: the copies of a model in the
// map share these parts with it, and ownsGpu frees them when one copy leaves the map
const own = (o) => { o.userData.modelGpu = true; return o; };

// The kind of effect, from the model or effect name (null when it is not an effect)
export function particleKind(name) {
  const n = String(name || '').toLowerCase();
  if (/fire|flame|molotov|torch|burn/.test(n)) return 'fire';
  if (/smoke|steam|cloud|dust|exhaust|exhale|vent|puff|overheat|riot/.test(n)) return 'smoke';
  if (/water|fountain|splash|spray|wave|wake|drip|sprinkler|hydrant|puke|bubble|ripple|swim|extinguisher|foam/.test(n)) return 'water';
  if (/spark|explosion|explode|shoot|gunflash|flash|teargas|cement|blood|debris|glass|gunshell|wallbust|tree_hit|sand|dirt|nitro|thrust/.test(n)) return 'burst';
  if (/(^|_)(fx|particle|prt)(_|\d|$)|insects|jetpack|boat_prop|petrolcan|coke_/.test(n)) return 'generic';
  return null;
}

// Where the game starts the effect of a model: the first particle entry of its 2D effects (the 2dfx extension,
// 0x253F2F8, inside a geometry of the DFF). The point is relative to the object, so it moves and turns with it; the
// emitters of SA-MP have it 1.61 m above their origin. Returns { name, x, y, z } or null.
export function particleEffect(buffer) {
  if (!buffer) return null;
  const dv = ArrayBuffer.isView(buffer) ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength) : new DataView(buffer);
  const containers = new Set([0x10, 0x1a, 0x0f, 0x03]);           // clump, geometry list, geometry, extension
  const walk = (pos, end, depth) => {
    while (pos + 12 <= end) {
      const type = dv.getUint32(pos, true), size = dv.getUint32(pos + 4, true);
      const start = pos + 12, stop = Math.min(start + size, end);
      if (type === 0x253f2f8 && start + 4 <= stop) {
        const n = dv.getUint32(start, true);
        let p = start + 4;
        for (let i = 0; i < n && p + 20 <= stop; i++) {
          const x = dv.getFloat32(p, true), y = dv.getFloat32(p + 4, true), z = dv.getFloat32(p + 8, true);
          const kind = dv.getUint32(p + 12, true), len = dv.getUint32(p + 16, true);
          p += 20;
          if (kind === 1 && p + 24 <= stop && [x, y, z].every(Number.isFinite)) {
            let name = '';
            for (let k = 0; k < 24; k++) { const c = dv.getUint8(p + k); if (!c) break; name += String.fromCharCode(c); }
            return { name, x, y, z };
          }
          p += len;
        }
      } else if (containers.has(type) && depth < 6) {
        const r = walk(start, stop, depth + 1);
        if (r) return r;
      }
      pos = stop;
    }
    return null;
  };
  try { return walk(0, dv.byteLength, 0); } catch { return null; }
}

// rise (m/s), spread (m), size (px), lifetime (s), colors at birth and death, gravity
const LOOK = {
  fire: { rise: 1.6, spread: 0.35, size: 26, life: 0.9, c0: [1.0, 0.85, 0.3], c1: [0.9, 0.15, 0.02], g: 0 },
  smoke: { rise: 0.9, spread: 0.9, size: 40, life: 2.6, c0: [0.75, 0.75, 0.75], c1: [0.35, 0.35, 0.38], g: 0 },
  water: { rise: 4.2, spread: 0.7, size: 14, life: 1.1, c0: [0.75, 0.9, 1.0], c1: [0.3, 0.55, 0.95], g: 7.5 },
  burst: { rise: 2.6, spread: 2.2, size: 12, life: 0.7, c0: [1.0, 1.0, 0.7], c1: [1.0, 0.5, 0.1], g: 3 },
  generic: { rise: 0.8, spread: 0.5, size: 14, life: 1.5, c0: [1.0, 1.0, 1.0], c1: [0.6, 0.8, 1.0], g: 0 },
};

const VERT = `
  uniform float uTime, uRise, uSpread, uSize, uLife, uG, uViewH;
  attribute vec3 aSeed;
  varying float vAge;
  void main() {
    float age = fract(uTime / uLife + aSeed.z);
    vAge = age;
    float t = age * uLife;
    vec3 dir = normalize(vec3(aSeed.x - 0.5, aSeed.y - 0.5, 0.0) + 0.0001);
    vec3 p = vec3(dir.xy * uSpread * age * (0.4 + aSeed.x), uRise * t - 0.5 * uG * t * t);
    // each point is raised by half of its height on the screen, so its bottom edge (not its middle) starts at the base:
    // the effect never shows below the bottom of the box
    float px = uSize * (0.6 + age) * 6.0;
    p.z += px / (projectionMatrix[1][1] * uViewH);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = px / max(1.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  uniform vec3 uC0, uC1;
  varying float vAge;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float a = (1.0 - vAge) * (1.0 - r * 4.0);
    gl_FragColor = vec4(mix(uC0, uC1, vAge), a * 0.85);
  }`;

function cloud(kind) {
  const look = LOOK[kind];
  const n = kind === 'smoke' ? 26 : 40;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  const seed = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) seed[i] = Math.random();
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, look.rise), Math.max(2, look.rise * 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime, uViewH: shared.uViewH, uRise: { value: look.rise }, uSpread: { value: look.spread }, uSize: { value: look.size },
      uLife: { value: look.life }, uG: { value: look.g }, uC0: { value: new THREE.Color(...look.c0) }, uC1: { value: new THREE.Color(...look.c1) },
    },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    blending: kind === 'smoke' ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  const pts = own(new THREE.Points(geo, mat));
  pts.userData.noPick = true;
  pts.raycast = () => {};
  pts.frustumCulled = false;
  return pts;
}

// A still picture of the cloud for the thumbnails: soft sprites along the same paths as the moving points, at fixed
// ages (always the same picture for the same kind)
let softTex = null;
function softDot() {
  if (softTex) return softTex;
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  softTex.colorSpace = THREE.SRGBColorSpace;
  softTex.userData.shared = true;                                 // one picture for every still cloud: it stays
  return softTex;
}
const WORLD_SIZE = { fire: 0.42, smoke: 0.75, water: 0.16, burst: 0.16, generic: 0.2 };
function stillCloud(kind) {
  const look = LOOK[kind];
  const g = new THREE.Group();
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const n = kind === 'smoke' ? 14 : 22;
  const c0 = new THREE.Color(...look.c0), c1 = new THREE.Color(...look.c1);
  for (let i = 0; i < n; i++) {
    const sx = rnd(), sy = rnd(), age = (i + 0.5) / n * 0.85;
    const t = age * look.life;
    const dir = new THREE.Vector2(sx - 0.5, sy - 0.5 + 0.0001).normalize();
    const r = look.spread * age * (0.4 + sx);
    const sp = own(new THREE.Sprite(new THREE.SpriteMaterial({
      map: softDot(), color: c0.clone().lerp(c1, age), transparent: true, opacity: (1 - age) * 0.9, depthWrite: false,
    })));
    const size = WORLD_SIZE[kind] * (0.6 + age);
    sp.position.set(dir.x * r, dir.y * r, look.rise * t - 0.5 * look.g * t * t + size / 2);   // its bottom edge on the path
    sp.scale.set(size, size, 1);
    sp.renderOrder = 2;
    sp.userData.noPick = true;
    sp.raycast = () => {};
    g.add(sp);
  }
  g.userData.thumbOnly = true;
  g.userData.noPick = true;
  g.visible = false;                                              // shown only by the thumbnails
  return g;
}

// The names under the emitters are shown or hidden together (View menu). The copies of a marker share its material.
const tagMats = new Set();
let tagsOn = true;
export function showEffectNames(on) { tagsOn = !!on; seen(); }
// All that marks an emitter in the editor (its box, its line, its name): out of a picture and of the test in the editor, where only the effect shows
const markMats = new Set();
let marksOn = true;
export function showEffectMarks(on) { marksOn = !!on; seen(); }
function seen() { for (const m of tagMats) m.visible = tagsOn && marksOn; for (const m of markMats) m.visible = marksOn; }
const mark = (o) => { const m = o.material; m.visible = marksOn; markMats.add(m); m.addEventListener('dispose', () => markMats.delete(m)); return own(o); };

// The name of the model in a small tag under the base of the emitter
function nameTag(text) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '600 28px Barlow, "Segoe UI", sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w; c.height = 44;
  ctx.font = font;
  ctx.fillStyle = 'rgba(18, 22, 30, 0.42)';
  ctx.beginPath(); ctx.roundRect(0, 0, w, 44, 10); ctx.fill();
  ctx.fillStyle = '#ffb35c';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, 23);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  mat.visible = tagsOn && marksOn;
  tagMats.add(mat);
  mat.addEventListener('dispose', () => tagMats.delete(mat));
  const sp = own(new THREE.Sprite(mat));                         // (freeing its material takes it out of tagMats too)
  sp.scale.set(w / 44 * 0.32, 0.32, 1);
  sp.center.set(0.5, 1);                                       // hangs from its top edge, under the base
  sp.position.set(0, 0, -0.12);
  sp.renderOrder = 997;
  sp.userData.noPick = true;
  sp.userData.mapOnly = true;
  sp.raycast = () => {};
  return sp;
}

// The marker of an emitter: a small see-through orange box with light edges, which can be clicked. Its bottom face is
// the point where the game starts the effect (fx from particleEffect; the origin when unknown), so putting the bottom
// of the box on the ground puts the effect on the ground in the game too.
export function particleMarker(fx) {
  const g = new THREE.Group();
  const base = new THREE.Vector3(fx?.x || 0, fx?.y || 0, fx?.z || 0);
  const geo = new THREE.BoxGeometry(BOX, BOX, BOX);
  geo.translate(base.x, base.y, base.z + BOX / 2);
  const box = mark(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.45, depthWrite: false })));
  box.name = 'invisible_marker';
  box.userData.slots = [0];                                       // normal selection and red highlight
  box.userData.mapOnly = true;
  g.add(box);
  const edges = mark(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xffd2a8, transparent: true, opacity: 0.8 })));
  edges.userData.noPick = true;
  edges.userData.mapOnly = true;
  edges.raycast = () => {};
  g.add(edges);
  return g;
}

// The extras of an emitter's marker (empty group when the model is not an effect): they start at the effect's point.
// When that point is away from the object's origin, a faint dashed line joins them (outside the box of the model).
export function particleExtras(def, fx) {
  const g = new THREE.Group();
  const kind = particleKind(fx?.name) || particleKind(def?.model) || (fx ? 'generic' : null);
  if (!kind) return g;
  const base = new THREE.Vector3(fx?.x || 0, fx?.y || 0, fx?.z || 0);
  g.position.copy(base);
  if (base.length() > 0.05) {
    const lg = new THREE.BufferGeometry().setFromPoints([base.clone().negate(), new THREE.Vector3(0, 0, 0)]);
    const line = mark(new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xffd2a8, transparent: true, opacity: 0.35, dashSize: 0.08, gapSize: 0.06 })));
    line.computeLineDistances();
    line.userData.noPick = true;
    line.userData.mapOnly = true;
    line.raycast = () => {};
    g.add(line);
  }
  g.add(nameTag(def?.label || def?.model || fx?.name || ''));                // (label: the name the user gave to an own model)
  const plain = cloud(kind);
  plain.userData.plainCloud = String(fx?.name || '').toLowerCase();    // hidden in the map where objectEffects.js shows the effect itself
  g.add(plain);
  g.add(stillCloud(kind));
  g.userData.noPick = true;
  return g;
}

// The part of the picture that the thumbnails frame: the effect's point and its still cloud
export function particleThumbBox(fx, kind) {
  const look = LOOK[kind] || LOOK.generic;
  const b = new THREE.Vector3(fx?.x || 0, fx?.y || 0, fx?.z || 0);
  const t = Math.min(look.life * 0.85, look.g > 0 ? look.rise / look.g : Infinity);   // highest point of the paths
  const top = Math.max(0.3, look.rise * t - 0.5 * look.g * t * t + (WORLD_SIZE[kind] || 0.2));
  const r = Math.max(0.2, look.spread * 0.85 * 1.4);
  return new THREE.Box3(new THREE.Vector3(b.x - r, b.y - r, b.z - 0.1), new THREE.Vector3(b.x + r, b.y + r, b.z + top));
}

// Moves every particle cloud (call once per frame with the height of the picture in pixels)
export function tickParticles(seconds, viewH) { shared.uTime.value = seconds; if (viewH > 0) shared.uViewH.value = viewH; }
