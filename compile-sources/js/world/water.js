// SPDX-License-Identifier: MPL-2.0
// The water of the map 3D (the sea, the rivers and the lakes of data/water.dat), drawn as the game draws it: two layers of the game's
// own water picture (waterclear256 of particle.txd) one over the other, one twice as big as the other, that go round in a small
// circle (wider in the windy weathers); the color of the water of timecyc.dat at the hour and the weather of the View menu, darkened by
// the picture as the game does, and almost opaque; and, around the camera, the waves of the game (three waves that go up and down, as
// high as water.dat says for each place and as the wind of the weather makes them). The motion (the waves and the pictures going round)
// can be turned off in the View menu. Compared with the game (Sem Mods, SA-MP) in the same places, at noon, midnight and 19:00.
//
// The mesh made here (named 'agua') stays flat: the races on the water, the camera that lands on it and the point picked on it take
// the level of the water from it (editor/raceAuto.js, app.js). The waves are on a second mesh, inside it, that only draws, and so is
// the water of the interiors (the pool of Madd Dogg's mansion): it is not the level of the open world under it.
import * as THREE from 'three';
import { parseWater, resolveWater } from '../editor/waterModel.js';
import { readTimecyc } from './timecyc.js';
import { watchSight } from './inSight.js';

const NEAR = 48;            // m around the camera where the water has waves (the rest of it is flat, as in the game)
const FADE = 16;            // m at the end of those where the waves go down to nothing
const CELL = 2;             // m: the size of the squares the water with waves is made of
const MARGIN = 8;           // m the camera goes before the water with waves is made again around it
const HALF = NEAR + MARGIN; // half of the side of the square of water with waves
const HIGH = 150;           // m above the water from where the waves are no longer drawn
const EDGE = 3000;          // the edges of the map, where water.dat ends
// m: the water this high is in an interior of the game (the interiors are high above the map; the open world has no water up there).
// It appears as the structures of the interiors do: only within the view distance of the View menu
const INSIDE = 500;

// The hours of the rows of timecyc.dat and the wind of each weather of the game (the waves grow with it)
const HOURS = [0, 5, 6, 7, 12, 19, 20, 22];
const WIND = [0, 0.25, 0, 0.2, 0.7, 0.25, 0, 0.7, 1, 0, 0.2, 0, 0.4, 0, 0.3, 0.7, 1, 0, 0.3, 1.5, 0, 0, 0];
const SWELL = 1.18 * 1.18;                             // the most the shader below raises a wave
// The color of timecyc.dat on the screen (the game takes 0.577 of it and multiplies it by the picture), how much each layer covers
// what is below it (both together, 0.94: the alpha 240 of timecyc.dat) and the circle the pictures go round (measured in the game: one
// turn in about 4 s, clockwise seen from above, 0.9 m of radius for each 1 of the waviness of the weather)
const GAIN = 0.577 / 255;
const COVER = [0.8, 0.7];
const TURN = 4100;
const ROUND = 0.9;
const STEPS = 8, LEAST = 0.5;                          // of that turn, how many places are looked at to know if a point of the far water changes, and the smallest change that counts (of the 255 steps of a color)

// A piece of water (editor/waterModel.js) as it is drawn here: v = its corners, c = the ones of a rectangle in order ((x0, y0), (x1, y0),
// (x0, y1), (x1, y1)), its box, its middle level and the heights it is between, with its waves
function polyOf({ v }) {
  const xs = v.map(p => p.x), ys = v.map(p => p.y), zs = v.map(p => p.z), swell = 1 + SWELL * Math.max(...v.map(p => (p.big || 0) * 2 + (p.small || 0) * 1.5));
  return { v, c: v.length === 4 ? v : null, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), z: v.reduce((t, q) => t + q.z, 0) / v.length, z0: Math.min(...zs) - swell, z1: Math.max(...zs) + swell };
}

// The water colors of timecyc.dat: for each weather, the 8 rows of the day with red, green, blue and alpha
// (read as the game reads it: formats/timecyc.js)
export function readTimecycWater(text) {
  const table = readTimecyc(text);
  return table && waterOf(table);
}
export const waterOf = (table) => table.map(w => w.map(c => c.water));

// The water color at an hour (0 to 24) of a weather. The weathers above the game's last one (the SA-MP ones up to 45) are read where the
// game reads them: in its tables they fall on the row of the next hour of the weather 23 places before
function waterColorAt(table, weather, time) {
  const n = table.length;
  let w = weather, shift = 0;
  while (w >= n) { w -= n; shift++; }
  let i = HOURS.length - 1;
  while (i > 0 && time < HOURS[i]) i--;
  const next = HOURS[i + 1] ?? 24;
  const f = Math.max(0, Math.min(1, (time - HOURS[i]) / (next - HOURS[i])));
  const a = table[w][(i + shift) % 8], b = table[w][(i + 1 + shift) % 8];
  return a.map((v, k) => v + (b[k] - v) * f);
}

const VERT = /* glsl */`
  attribute vec2 amp;
  uniform vec3 phase;
  uniform vec3 eye;
  uniform float wavy;
  varying vec2 vXY;
  ${THREE.ShaderChunk.fog_pars_vertex}
  // the waves are a little higher or lower every 2 m, as in the game (so the sea is not too even)
  float mul(float v) {
    float i = mod(floor(abs(v) / 2.0), 8.0);
    return 0.82 + 0.36 * fract(sin(i * 12.9898 + 4.1) * 43758.5453);
  }
  void main() {
    vec3 p = position;
    #ifdef WAVES
      float d = length(p.xy - eye.xy);
      float m = mul(p.x) * mul(p.y) * wavy * clamp((${NEAR.toFixed(1)} - d) / ${FADE.toFixed(1)}, 0.0, 1.0);
      vec2 a = abs(p.xy);
      const float TAU = 6.2831853;
      float s1 = phase.x + (a.x + a.y) * TAU / 64.0;
      float s2 = phase.y + a.x * TAU / 26.0 + a.y * TAU / 52.0;
      float s3 = phase.z + a.y * TAU / 20.0;
      float big = amp.x * 2.0 * m, small = amp.y * m;
      p.z += sin(s1) * big + sin(s2) * small + sin(s3) * small * 0.5;
    #endif
    vXY = p.xy;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    ${THREE.ShaderChunk.fog_vertex}
  }`;

const FRAG = /* glsl */`
  uniform sampler2D map;
  uniform vec3 color;
  uniform vec2 cover;
  uniform vec4 shift;
  uniform vec4 hole;
  varying vec2 vXY;
  ${THREE.ShaderChunk.fog_pars_fragment}
  void main() {
    if (all(greaterThan(vXY, hole.xy + 1.5)) && all(lessThan(vXY, hole.zw - 1.5))) discard;   // there the water with waves is drawn (the two overlap a little: with no overlap a dashed line of sky showed between them)
    float t0 = texture2D(map, vXY / 25.0 + shift.xy).g;
    float t1 = texture2D(map, vXY / 12.5 + shift.zw).g;
    // the first layer and the second one over it, as two pictures drawn one after the other
    float a = 1.0 - (1.0 - cover.x) * (1.0 - cover.y);
    vec3 c = color * (t0 * cover.x * (1.0 - cover.y) + t1 * cover.y) / a;
    gl_FragColor = vec4(c, a);
    ${THREE.ShaderChunk.fog_fragment}
  }`;

// Only the points of the water whose color changes while the pictures go round (world/inSight.js). From far away, or in the fog, a point of the
// screen takes in more water than the pictures move, and the sea there stands still: it is not drawn again and again for nothing
const CHANGES = /* glsl */`
  uniform sampler2D map;
  uniform vec3 color;
  uniform vec2 cover;
  uniform vec4 shift;
  uniform vec4 hole;
  uniform float wavy;
  varying vec2 vXY;
  ${THREE.ShaderChunk.fog_pars_fragment}
  vec2 at(vec4 s) { return vec2(texture2D(map, vXY / 25.0 + s.xy).g, texture2D(map, vXY / 12.5 + s.zw).g); }
  void main() {
    if (all(greaterThan(vXY, hole.xy + 1.5)) && all(lessThan(vXY, hole.zw - 1.5))) discard;
    vec2 now = at(shift), layers = vec2(cover.x * (1.0 - cover.y), cover.y);
    float most = 0.0, seen = max(color.r, max(color.g, color.b)) * 255.0;
    for (int i = 0; i < ${STEPS}; i++) {
      float a = 6.2831853 * float(i) / ${STEPS.toFixed(1)};
      vec2 p = vec2(cos(a), sin(a)) * ${ROUND} * wavy;
      most = max(most, abs(dot(at(vec4(p / 25.0, p / 12.5)) - now, layers)));
    }
    #ifdef USE_FOG
      seen *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    if (most * seen < ${LEAST.toFixed(2)}) discard;
    gl_FragColor = vec4(1.0);
  }`;
function changesOf(m) {
  const u = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) };
  for (const k of ['map', 'color', 'cover', 'shift', 'wavy', 'hole']) u[k] = m.uniforms[k];
  // (it adds nothing to the picture; with its color turned off the card would not run the shader, and would count every point)
  return new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: CHANGES, fog: true, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor });
}

function material(waves, shared) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, color: { value: new THREE.Color(0.08, 0.15, 0.15) }, cover: { value: new THREE.Vector2(...COVER) },
      shift: { value: new THREE.Vector4() }, hole: { value: new THREE.Vector4(1, 1, -1, -1) },
      phase: { value: new THREE.Vector3() }, eye: { value: new THREE.Vector3() }, wavy: { value: 0.3 },
    }]),
    vertexShader: VERT, fragmentShader: FRAG, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    defines: waves ? { WAVES: '' } : {},
  });
  // without the picture of the game (a changed particle.txd) the water is of one color, not black
  if (!shared) {
    const plain = new THREE.DataTexture(new Uint8Array([200, 205, 205, 255]), 1, 1);
    plain.needsUpdate = true;
    m.uniforms.map.value = plain;
  }
  // the two meshes share the values that are not their own (the hole is only for the flat one)
  if (shared) for (const k of ['map', 'color', 'cover', 'shift', 'phase', 'eye', 'wavy']) m.uniforms[k] = shared.uniforms[k];
  return m;
}

// Where the triangle p covers the square (x0, y0)-(x1, y1): the corners of that piece, or null
function clipCell(p, x0, y0, x1, y1) {
  let pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const [A, B, C] = p.v;
  const turn = Math.sign((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x)) || 1;
  for (const [P, Q] of [[A, B], [B, C], [C, A]]) {
    const side = (q) => turn * ((Q.x - P.x) * (q[1] - P.y) - (Q.y - P.y) * (q[0] - P.x));
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const s = pts[i], e = pts[(i + 1) % pts.length], ds = side(s), de = side(e);
      if (ds >= 0) out.push(s);
      if ((ds >= 0) !== (de >= 0)) { const t = ds / (ds - de); out.push([s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t]); }
    }
    pts = out;
    if (pts.length < 3) return null;
  }
  return pts;
}

// The level of the water and the heights of its waves at (x, y) inside the polygon p, written in out (z, big, small)
function valuesAt(p, x, y, out) {
  if (p.c) {
    const [c00, c10, c01, c11] = p.c;
    const u = p.x1 > p.x0 ? (x - p.x0) / (p.x1 - p.x0) : 0, w = p.y1 > p.y0 ? (y - p.y0) / (p.y1 - p.y0) : 0;
    const a = (1 - u) * (1 - w), b = u * (1 - w), c = (1 - u) * w, d = u * w;
    out[0] = c00.z * a + c10.z * b + c01.z * c + c11.z * d;
    out[1] = c00.big * a + c10.big * b + c01.big * c + c11.big * d;
    out[2] = c00.small * a + c10.small * b + c01.small * c + c11.small * d;
    return out;
  }
  const [A, B, C] = p.v;
  const d = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y) || 1;
  const a = ((B.y - C.y) * (x - C.x) + (C.x - B.x) * (y - C.y)) / d;
  const b = ((C.y - A.y) * (x - C.x) + (A.x - C.x) * (y - C.y)) / d;
  const c = 1 - a - b;
  out[0] = A.z * a + B.z * b + C.z * c;
  out[1] = A.big * a + B.big * b + C.big * c;
  out[2] = A.small * a + B.small * b + C.small * c;
  return out;
}

// The waves the shader above draws at a corner of the water with waves (the same sum, for what floats on it)
const mulAt = (v) => { const s = Math.sin((Math.floor(Math.abs(v) / 2) % 8) * 12.9898 + 4.1) * 43758.5453; return 0.82 + 0.36 * (s - Math.floor(s)); };
function waveAt(x, y, phase, eye, wavy, big, small) {
  const far = Math.min(1, Math.max(0, (NEAR - Math.hypot(x - eye.x, y - eye.y)) / FADE));
  if (!far) return 0;
  const m = mulAt(x) * mulAt(y) * wavy * far, a = Math.abs(x), b = Math.abs(y), TAU = Math.PI * 2;
  return (Math.sin(phase.x + (a + b) * TAU / 64) * big * 2 + Math.sin(phase.y + a * TAU / 26 + b * TAU / 52) * small + Math.sin(phase.z + b * TAU / 20) * small * 0.5) * m;
}
const inside = (p, x, y) => {
  if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) return false;
  if (p.c) return true;
  const [A, B, C] = p.v, s = (P, Q) => (Q.x - P.x) * (y - P.y) - (Q.y - P.y) * (x - P.x), a = s(A, B), b = s(B, C), c = s(C, A);
  return (a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0);
};
const AT = [0, 0, 0], SPAN = new THREE.Box3(), SPAN_A = new THREE.Vector3(), SPAN_B = new THREE.Vector3();

function flatGeo(list) {
  const pos = [];
  for (const { v } of list) for (const p of v.length === 4 ? [v[0], v[1], v[2], v[1], v[3], v[2]] : v) pos.push(p.x, p.y, p.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

// The water: the flat mesh of every polygon of water.dat and, inside it, the water with waves around the camera
export class GameWater extends THREE.Mesh {
  constructor(text) {
    const flat = material(false);
    super(new THREE.BufferGeometry(), flat);
    this.file = parseWater(text);           // the water.dat of the game, the one the changes of a project are put on
    this.name = 'agua';
    this.renderOrder = 2;
    this.userData.noPick = true;
    this.polys = [];
    this.motion = true;
    this.table = null;
    this.clock = 0;
    // the water with waves around the camera (made again when the camera goes far from where it was made)
    const nearGeo = new THREE.BufferGeometry();
    this.nearPos = new Float32Array(0);
    this.nearAmp = new Float32Array(0);
    nearGeo.setAttribute('position', new THREE.BufferAttribute(this.nearPos, 3));
    nearGeo.setAttribute('amp', new THREE.BufferAttribute(this.nearAmp, 2));
    this.near = new THREE.Mesh(nearGeo, material(true, flat));
    this.near.name = 'agua-ondas';
    this.near.renderOrder = 2;
    this.near.frustumCulled = false;
    this.near.userData.noPick = true;
    this.near.raycast = () => {};
    this.near.visible = false;
    this.add(this.near);
    // the sea beyond the edges of the map (water.dat ends at them; the game goes on drawing the sea, at its level, up to the horizon)
    const outGeo = new THREE.BufferGeometry();
    const E = EDGE, F = EDGE * 4;
    const ring = [[-F, -F, F, -E], [-F, E, F, F], [-F, -E, -E, E], [E, -E, F, E]];
    outGeo.setAttribute('position', new THREE.Float32BufferAttribute(ring.flatMap(([a, b, c, d]) => [a, b, 0, c, b, 0, a, d, 0, c, b, 0, c, d, 0, a, d, 0]), 3));
    this.outside = new THREE.Mesh(outGeo, material(false, flat));
    this.outside.name = 'agua-fora';
    this.outside.renderOrder = 2;
    this.outside.userData.noPick = true;
    this.outside.raycast = () => {};
    this.add(this.outside);
    // the water of the interiors, shown only near them (each in order with the see-through things by its own middle)
    this.reach = 500;
    this.rooms = [];
    // (editor/stillPicture.js) with no water in front of the camera, or only past the fog, or so far that its colors do not change, its waves change
    // nothing in the picture. The answer about the colors is of the water as it was then
    const ahead = (frustum) => this.polys.some(p => !p.room && frustum.intersectsBox(SPAN.set(SPAN_A.set(p.x0, p.y0, p.z0), SPAN_B.set(p.x1, p.y1, p.z1))));
    const aheadOut = (frustum) => ring.some(([a, b, c, d]) => frustum.intersectsBox(SPAN.set(SPAN_A.set(a, b, -5), SPAN_B.set(c, d, 5))));
    for (const [m, any, probe] of [[this, ahead, changesOf(this.material)], [this.near, ahead], [this.outside, aheadOut, changesOf(this.outside.material)]]) {
      const hidden = watchSight(m, probe);
      let was = '';
      m.unseen = (frustum, clear) => {
        const { color, cover, wavy, map } = this.material.uniforms, c = color.value, now = probe ? [c.r, c.g, c.b, ...cover.value, wavy.value, map.value?.id, m.geometry.id].join() : '';
        const same = now === was;
        was = now;
        return (hidden() && same) || !any(clear);
      };
    }
    this.outside.frustumCulled = false;
    this.setWaters([]);
    this.setEnvironment(10, 10, 0);
  }

  // Another water.dat (a mod of the game turned on or off)
  setFile(text) { this.file = parseWater(text); this.setWaters(this.waters); }

  // The water of the game with the changes of a project (its `waters`): what is drawn and what is a surface for the items. The pieces that
  // are not seen in the game are neither. Called again while a piece is dragged
  setWaters(waters) {
    this.waters = waters;
    this.resolved = resolveWater(this.file, waters);
    const polys = this.resolved.pieces.filter(p => p.visible).map(polyOf), shown = new Set(this.rooms.filter(r => r.mesh.visible).map(r => r.key)), rooms = [];
    for (const r of this.rooms) { this.remove(r.mesh); r.mesh.geometry.dispose(); r.mesh.material.dispose(); }
    // the water of each interior together (the polygons of one pool, near one another)
    for (const p of polys) {
      if (p.z < INSIDE) continue;
      let r = rooms.find(o => p.x0 < o.x1 + 30 && p.x1 > o.x0 - 30 && p.y0 < o.y1 + 30 && p.y1 > o.y0 - 30 && Math.abs(p.z - o.z) < 30);
      if (!r) rooms.push(r = { polys: [], x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, z: p.z, key: rooms.length });
      r.polys.push(p);
      r.x0 = Math.min(r.x0, p.x0); r.y0 = Math.min(r.y0, p.y0); r.x1 = Math.max(r.x1, p.x1); r.y1 = Math.max(r.y1, p.y1);
      p.room = r;
    }
    for (const r of rooms) {
      const m = new THREE.Mesh(flatGeo(r.polys), material(false, this.material));
      m.material.uniforms.hole = this.material.uniforms.hole;
      m.name = 'agua-interior';
      m.renderOrder = 2;
      m.userData.noPick = true;
      m.raycast = () => {};
      m.visible = shown.has(r.key);
      r.mesh = m;
      this.add(m);
    }
    this.polys = polys;
    this.rooms = rooms;
    this.geometry.dispose();
    this.geometry = flatGeo(polys.filter(p => !p.room));
    // the meshes are put in order with the other see-through things of the map by the middle of the whole water, as the flat one always was
    this.geometry.computeBoundingSphere();
    this.near.geometry.boundingSphere = this.outside.geometry.boundingSphere = this.geometry.boundingSphere;
    this.nearAt = null;
  }

  // The game's water picture and the water colors of its timecyc.dat
  async load(models, gd) {
    try {
      const list = await models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 });
      const t = list.find(x => x.name === 'waterclear256');
      if (t) { const old = this.material.uniforms.map.value; this.material.uniforms.map.value = models.makeTexture(t).texture; old?.dispose(); }
    } catch { /* the water stays without its picture */ }
    try { this.table = readTimecycWater(await gd.fs.text('data/timecyc.dat')); } catch { this.table = null; }
    this.setEnvironment(this.env.weather, this.env.hour, this.env.minute);
  }

  // The color, the see-through and the waves of the water at the weather and the hour of the View menu
  setEnvironment(weather = 10, hour = 10, minute = 0) {
    this.env = { weather, hour, minute };
    const u = this.material.uniforms;
    const time = hour + minute / 60;
    const w = Math.max(0, Math.min(45, weather | 0));
    const base = w % 23;
    let rgba = [90, 170, 170, 240];
    const table = this.override || this.table;              // (override: the water colors of the sky of the project, ui/skyState.js)
    if (table) rgba = waterColorAt(table, w, time);
    u.color.value.setRGB(rgba[0] * GAIN, rgba[1] * GAIN, rgba[2] * GAIN);
    const cover = rgba[3] / 240;
    u.cover.value.set(Math.min(1, COVER[0] * cover), Math.min(1, COVER[1] * cover));
    u.wavy.value = Math.min(1, Math.min(1, WIND[base]) + 0.3);
  }

  // Each frame: the waves and the pictures go on (when the motion is on) and the water with waves follows the camera
  update(dt, camera) {
    const u = this.material.uniforms;
    if (this.motion) {
      this.clock += dt * 1000;
      const t = this.clock, TAU = Math.PI * 2;
      u.phase.value.set((t % 5000) / 5000 * TAU, (t % 3500) / 3500 * TAU, (t % 3000) / 3000 * TAU);
      // the pictures go round, clockwise seen from above, the same width on the ground for both layers
      const turn = -(t % TURN) / TURN * TAU, r = ROUND * u.wavy.value;
      const x = Math.cos(turn) * r, y = Math.sin(turn) * r;
      u.shift.value.set(x / 25, y / 25, x / 12.5, y / 12.5);
    }
    const eye = camera.getWorldPosition(u.eye.value);
    // the water of an interior: within the view distance of the camera, as the structures of the interiors
    for (const r of this.rooms) {
      const dx = Math.max(r.x0 - eye.x, 0, eye.x - r.x1), dy = Math.max(r.y0 - eye.y, 0, eye.y - r.y1), dz = eye.z - r.z;
      r.mesh.visible = dx * dx + dy * dy + dz * dz <= this.reach * this.reach;
    }
    const show = this.visible && this.motion && this.buildNear(eye);
    this.near.visible = show;
    const h = this.material.uniforms.hole.value;
    if (show) h.set(this.nearAt.x0, this.nearAt.y0, this.nearAt.x1, this.nearAt.y1);
    else h.set(1, 1, -1, -1);
  }

  // Where a ray first meets the water, as it is on the screen: { point, distance }, or null. Only a ray that goes down, from above the
  // water: from under it the water is no surface (an item can still be put on the floor of the sea). Water turned off in the View menu,
  // or of an interior that is not shown, is not there. (The level is the one without the waves.)
  hit(rc) {
    const { origin, direction } = rc.ray;
    if (!this.visible || direction.z >= 0) return null;
    const hits = [];
    for (const m of [this, ...this.rooms.map(r => r.mesh)]) if (m.visible) THREE.Mesh.prototype.raycast.call(m, rc, hits);
    let best = null;
    for (const h of hits) if (!best || h.distance < best.distance) best = h;
    // the sea beyond the edges of the map, at level 0
    const d = -origin.z / direction.z;
    if (d >= rc.near && d <= rc.far && (!best || d < best.distance)) {
      const point = rc.ray.at(d, new THREE.Vector3());
      if (Math.max(Math.abs(point.x), Math.abs(point.y)) > EDGE) best = { point, distance: d };
    }
    return best && { point: best.point, distance: best.distance };
  }

  // The level of the water at (x, y) that is at z or under it, or null where there is none
  levelUnder(x, y, z) {
    return this.hit(new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 0, -1), 0, 2000))?.point.z ?? null;
  }

  // The same with the waves as they are drawn there at this moment, without a ray (a test in the editor asks for it many times per frame)
  surfaceAt(x, y, z) {
    if (!this.visible) return null;
    let best = null, big = 0, small = 0;
    for (const p of this.polys) {
      if (!inside(p, x, y) || (p.room && !p.room.mesh.visible)) continue;
      valuesAt(p, x, y, AT);
      if (AT[0] <= z && (best === null || AT[0] > best)) { best = AT[0]; big = AT[1]; small = AT[2]; }
    }
    if (best === null) return z >= 0 && Math.max(Math.abs(x), Math.abs(y)) > EDGE ? 0 : null;
    if (!this.near.visible || (!big && !small)) return best;
    const { phase, eye, wavy } = this.material.uniforms, gx = Math.floor(x / CELL) * CELL, gy = Math.floor(y / CELL) * CELL, u = (x - gx) / CELL, w = (y - gy) / CELL;
    const at = (a, b) => waveAt(a, b, phase.value, eye.value, wavy.value, big, small);
    return best + (at(gx, gy) * (1 - u) + at(gx + CELL, gy) * u) * (1 - w) + (at(gx, gy + CELL) * (1 - u) + at(gx + CELL, gy + CELL) * u) * w;
  }
  // The water with waves in the square around the camera; false when there is none (no water there, or the camera is high above it,
  // as in the interiors). The square is made again only when the camera goes more than MARGIN away from where it was made
  buildNear(eye) {
    let at = this.nearAt;
    if (!at || Math.abs(eye.x - at.cx) > MARGIN || Math.abs(eye.y - at.cy) > MARGIN) {
      const cx = Math.round(eye.x / CELL) * CELL, cy = Math.round(eye.y / CELL) * CELL;
      const x0 = cx - HALF, x1 = cx + HALF, y0 = cy - HALF, y1 = cy + HALF;
      const list = this.polys.filter(p => p.x1 > x0 && p.x0 < x1 && p.y1 > y0 && p.y0 < y1);
      at = this.nearAt = { cx, cy, x0, y0, x1, y1, list, use: list, built: false, count: 0 };
    }
    // the water of an interior that is not shown has no waves either
    const use = at.list.filter(p => !p.room || p.room.mesh.visible);
    if (use.length !== at.use.length) { at.use = use; at.built = false; }
    if (!at.use.some(p => Math.abs(eye.z - p.z) < HIGH)) return false;
    if (!at.built) this.fillNear(at);
    return at.count > 0;
  }

  fillNear(at) {
    let n = 0;
    const val = [0, 0, 0];
    const put = (x, y) => {
      if (n * 3 + 3 > this.nearPos.length) {
        const pos = new Float32Array(Math.max(4096, this.nearPos.length * 2)), amp = new Float32Array(pos.length / 3 * 2);
        pos.set(this.nearPos); amp.set(this.nearAmp);
        this.nearPos = pos; this.nearAmp = amp;
      }
      valuesAt(cur, x, y, val);
      this.nearPos[n * 3] = x; this.nearPos[n * 3 + 1] = y; this.nearPos[n * 3 + 2] = val[0];
      this.nearAmp[n * 2] = val[1]; this.nearAmp[n * 2 + 1] = val[2];
      n++;
    };
    let cur = null;
    for (const p of at.use) {
      cur = p;
      const gx0 = Math.max(at.x0, Math.floor(p.x0 / CELL) * CELL), gx1 = Math.min(at.x1, Math.ceil(p.x1 / CELL) * CELL);
      const gy0 = Math.max(at.y0, Math.floor(p.y0 / CELL) * CELL), gy1 = Math.min(at.y1, Math.ceil(p.y1 / CELL) * CELL);
      for (let gx = gx0; gx < gx1; gx += CELL) {
        for (let gy = gy0; gy < gy1; gy += CELL) {
          if (p.c) {
            const ax = Math.max(gx, p.x0), bx = Math.min(gx + CELL, p.x1), ay = Math.max(gy, p.y0), by = Math.min(gy + CELL, p.y1);
            if (bx - ax < 1e-4 || by - ay < 1e-4) continue;
            put(ax, ay); put(bx, ay); put(ax, by); put(bx, ay); put(bx, by); put(ax, by);
          } else {
            const pts = clipCell(p, gx, gy, gx + CELL, gy + CELL);
            if (!pts) continue;
            for (let i = 1; i + 1 < pts.length; i++) { put(pts[0][0], pts[0][1]); put(pts[i][0], pts[i][1]); put(pts[i + 1][0], pts[i + 1][1]); }
          }
        }
      }
    }
    const geo = this.near.geometry;
    if (geo.attributes.position.array !== this.nearPos) {
      geo.setAttribute('position', new THREE.BufferAttribute(this.nearPos, 3));
      geo.setAttribute('amp', new THREE.BufferAttribute(this.nearAmp, 2));
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.amp.needsUpdate = true;
    geo.setDrawRange(0, n);
    at.count = n;
    at.built = true;
  }
}
