// SPDX-License-Identifier: MPL-2.0
// The sky and the light of the game in the 3D map, with the colors of its own timecyc.dat (world/timecyc.js) at the weather and the hour of
// the View menu. As the game does it:
//   - the buildings are lit by the colors painted in their vertices (one set for the day and one for the night) plus the ambient light;
//   - everything that moves (vehicles, people, objects without painted light) takes the ambient light of its own and one directional light;
//   - the picture then goes through a filter that adds two colors of timecyc.dat to what is already there (out = c + c * a + c * b): it is
//     what gives each weather and hour its look. Here it is in the materials, not over the screen, so the marks of the editor keep their colors;
//   - the sky goes from one color at the horizon to another at 23 degrees and the fog has the color of the horizon.
// Compared with the game in Los Santos at noon, sunset and night, in the clear, cloudy, rainy, foggy and sandstorm weathers.
//
// The light of the map is on only while the map itself is drawn: thumbnails and previews use the same materials and keep a neutral daylight.
import * as THREE from 'three';
import { readTimecyc, readTimecycBoxes, readRoomLights, ROOMS_FROM, colorsAt, withBoxes, withRoom, nightAt, sunAt } from './timecyc.js';

// ---------------------------------------------------------------------------  the painted light in the materials
// Plain objects (not three.js vectors) on purpose: the materials share them instead of keeping a copy each
const light = { x: 0, y: 0, z: 0, w: 0 };       // ambient light; w: how much of the night colors
const gain = { x: 1, y: 1, z: 1, w: 1 };        // the filter; w: scale of the painted light
const flat = { x: 1, y: 1, z: 1 };              // the light of a face whose painted light was taken away by a new texture (defines SA_FLAT)

function neutral() {
  light.x = light.y = light.z = 56 / 255; light.w = 0;
  gain.x = gain.y = gain.z = 1; gain.w = 1.05;
  flat.x = flat.y = flat.z = 1;
}
neutral();

// Only the models of the game have vertex colors with four numbers (USE_COLOR_ALPHA): nothing else of the editor is touched
const basic = THREE.ShaderLib.basic;
basic.uniforms.saLight = { value: light };
basic.uniforms.saGain = { value: gain };
basic.uniforms.saFlat = { value: flat };
basic.vertexShader = '#ifdef USE_COLOR_ALPHA\nattribute vec4 saNight;\nuniform vec4 saLight;\nuniform vec4 saGain;\n#endif\n' + basic.vertexShader.replace('#include <color_vertex>',
  '#include <color_vertex>\n#ifdef USE_COLOR_ALPHA\nvColor.rgb = min( vec3( 1.0 ), mix( vColor.rgb, saNight.rgb, saLight.w ) * saGain.w + saLight.rgb );\n#endif');
basic.fragmentShader = '#if defined( USE_COLOR_ALPHA ) || defined( SA_FLAT )\nuniform vec4 saGain;\nuniform vec3 saFlat;\n#endif\n' + basic.fragmentShader.replace('#include <opaque_fragment>',
  '#include <opaque_fragment>\n#ifdef SA_FLAT\ngl_FragColor.rgb *= saFlat;\n#endif\n#if defined( USE_COLOR_ALPHA ) || defined( SA_FLAT )\ngl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 1.0 ) ) * saGain.rgb;\n#endif');

// ---------------------------------------------------------------------------  the sky
// A small picture of noise that repeats, for the clouds (the game has a few pictures of clouds over the sky, in the same colors)
function cloudTexture() {
  const n = 128, data = new Uint8Array(n * n * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sum = new Float32Array(n * n);
  for (const [cells, weight] of [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]]) {
    const g = Array.from({ length: cells * cells }, rnd), at = (x, y) => g[(y % cells) * cells + (x % cells)], s = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v), fu = s(u - i), fv = s(v - j);
      sum[y * n + x] += weight * ((at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv);
    }
  }
  for (let i = 0; i < n * n; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(sum[i] * 255); data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function skyMesh() {
  const v = () => ({ value: new THREE.Vector3() });
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, fog: false,
    uniforms: { top: v(), bottom: v(), gain: v(), cloud: v(), low: v(), core: v(), corona: v(), sun: v(), size: { value: 0 }, cover: { value: 0 }, noise: { value: cloudTexture() } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {                                     // one triangle over the whole screen; the direction of each point of it in the map
        vec4 p = vec4( position.xy, 1.0, 1.0 );
        vec4 d = inverse( projectionMatrix ) * p;
        vDir = transpose( mat3( viewMatrix ) ) * ( d.xyz / d.w );
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 top, bottom, gain, cloud, low, core, corona, sun;
      uniform float size, cover;
      uniform sampler2D noise;
      void main() {
        vec3 d = normalize( vDir );
        float up = d.z / max( length( d.xy ), 0.001 );
        vec3 c = mix( bottom, top, clamp( up * 2.4, 0.0, 1.0 ) );
        if ( d.z > 0.0 ) {
          vec2 p = d.xy / ( d.z + 0.12 );
          float n = texture2D( noise, p * 0.11 ).r * 0.65 + texture2D( noise, p * 0.31 + 0.37 ).r * 0.35;
          c = mix( c, cloud, cover * smoothstep( 0.44, 0.72, n ) * smoothstep( 0.0, 0.35, d.z ) );
          float strip = texture2D( noise, vec2( atan( d.y, d.x ) * 0.9549, up * 2.2 ) ).r;          // (the picture goes round 6 times)
          c += low * 0.2 * smoothstep( 0.5, 0.75, strip ) * smoothstep( 0.02, 0.1, up ) * ( 1.0 - smoothstep( 0.15, 0.4, up ) );
          if ( size > 0.0 ) {
            float a = acos( clamp( dot( d, sun ), -1.0, 1.0 ) ) / size;
            c += corona * exp( -a * a ) + core * 0.7 * exp( -a * a * 3.0 );
          }
        }
        gl_FragColor = vec4( min( c, vec3( 1.0 ) ) * gain, 1.0 );
      }`,
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.Mesh(geo, mat);
  m.name = 'ceu';
  m.frustumCulled = false;
  m.renderOrder = -1000;
  m.raycast = () => {};
  return m;
}

// ---------------------------------------------------------------------------  the light of the map
const COVERED = new Set([4, 7, 8, 9, 12, 15, 16, 19]);   // cloudy, rainy, foggy and sandstorm: no low clouds there
const DENSEST = 250;                // m: the thickest fog of the map (the sandstorm of the game hides everything at 150 m, too close to edit in)
const SKY = 0.94;                   // the sky of the captures is a little darker than its numbers
const CLEAR_FAR = [650, 800];       // m: from a far clip of the game this far on, the weather has no fog of its own and the view distance of the editor decides
// How much light the ground gives to what stands on it (the game reads it from the collision under each one): by day and by night
const GROUND = [0.45, 0.2];
// "Brighten the night": light added to the buildings and the light of the ground there
const READABLE = 0.11, READABLE_GROUND = 0.28;

export class GameLight {
  constructor(viewport, table) {
    this.vp = viewport; this.table = table; this.boxes = []; this.rooms = [];
    this.weather = 10; this.time = 10;
    this.readable = true;                     // the night is brighter than in the game (View menu)
    this.sky = skyMesh();
    viewport.scene.add(this.sky);
    this.now = { light: { ...light }, gain: { ...gain }, flat: { ...flat } };
    this.key = '';
  }

  set(weather, time) {
    this.weather = Math.max(0, Math.min(45, weather | 0)); this.time = time;
    this.key = '';
  }

  // Each frame: the colors depend a little on where the camera is (above the smog, inside one of the boxes of the map)
  update(camera) {
    const p = camera.position, key = [Math.round(p.x), Math.round(p.y), Math.round(p.z), this.vp._baseFogFar].join(',');
    if (key === this.key) return;
    this.key = key;
    const at = [p.x, p.y, p.z], inside = p.z > ROOMS_FROM, c = colorsAt(this.table, this.weather, this.time, p.z);
    this.colors = inside ? withRoom(this.table, this.rooms, c, at) : withBoxes(this.table, this.boxes, c, at);
    this.apply(this.colors, inside);
  }

  apply(c, inside = false) {
    const night = nightAt(this.time), keep = this.readable ? (inside ? 1 : night) : 0;
    // the filter is weaker where the player stands in the dark
    const f = 1 - 0.32 * night * (this.readable ? 0 : 1);
    const g = [0, 1, 2].map(k => 1 + (c.filter1[k] + c.filter2[k]) / 255 * f);
    const add = READABLE * keep, n = this.now;
    Object.assign(n.light, { x: c.amb[0] / 255 + add, y: c.amb[1] / 255 + add, z: c.amb[2] / 255 + add, w: night });
    Object.assign(n.gain, { x: g[0], y: g[1], z: g[2], w: 1 });
    const even = 0.52 - 0.32 * night + add;             // about the painted light of a wall by day and by night
    Object.assign(n.flat, { x: even, y: even, z: even });

    const ground = GROUND[0] + (GROUND[1] - GROUND[0]) * night, m = ground + Math.max(0, READABLE_GROUND - ground) * keep;
    const { vp } = this, unit = Math.PI;                 // (a light of intensity pi lights a surface turned to it with its own color)
    vp.hemiLight.intensity = 0;
    vp.ambientLight.color.setRGB(c.ambObj[0] / 255 * g[0], c.ambObj[1] / 255 * g[1], c.ambObj[2] / 255 * g[2]);
    vp.ambientLight.intensity = m * unit;
    vp.sun.color.setRGB(g[0], g[1], g[2]);
    vp.sun.intensity = m * unit;
    vp.sun.position.set(-50, -50, 70.7);                 // the directional light of the game does not follow the sun

    const set = (u, rgb) => u.value.set(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255), u = this.sky.material.uniforms;
    set(u.top, c.skyTop); set(u.bottom, c.skyBottom); set(u.cloud, c.fluffy); set(u.low, COVERED.has(this.weather % 23) ? [0, 0, 0] : c.clouds); set(u.core, c.sunCore); set(u.corona, c.sunCorona);
    u.gain.value.set(g[0], g[1], g[2]).multiplyScalar(SKY);
    u.cover.value = Math.min(1, c.cloudAlpha / 255);
    u.sun.value.set(...sunAt(this.time)).normalize();
    u.size.value = u.sun.value.z > 0.02 ? Math.max(0, c.sunSize) * 0.035 + (c.sunSize > 0.5 ? 0.03 : 0) : 0;

    const fog = vp.scene.fog, base = vp._baseFogFar || 2400;
    const near = Math.max(c.farClip, DENSEST), clip = keep ? near + (Math.max(near, CLEAR_FAR[1]) - near) * keep : near;
    const clear = Math.max(0, Math.min(1, (clip - CLEAR_FAR[0]) / (CLEAR_FAR[1] - CLEAR_FAR[0])));
    fog.color.setRGB(...c.skyBottom.map((v, k) => Math.min(1, v / 255 * g[k] * SKY)));
    fog.near = c.fogStart + (base * 0.35 - c.fogStart) * clear;
    fog.far = Math.max(fog.near + 50, clip + (base - clip) * clear);
  }

  // Around the drawing of the map
  begin() { Object.assign(light, this.now.light); Object.assign(gain, this.now.gain); Object.assign(flat, this.now.flat); }
  end() { neutral(); }
}

// The light of the game for the map, or null when its timecyc.dat is missing or is not one of San Andreas (the map keeps the plain light)
export async function loadGameLight(viewport, gd) {
  let table = null;
  try { table = readTimecyc(await gd.fs.text('data/timecyc.dat')); } catch { /* no file */ }
  if (!table) return null;
  const l = new GameLight(viewport, table);
  readTimecycBoxes(gd).then(b => { l.boxes = b; l.key = ''; }).catch(() => {});
  // (on a server the player gets into a room without going through a door of the game: the weather stays)
  if (gd.singleplayer) readRoomLights(gd).then(r => { l.rooms = r; l.key = ''; }).catch(() => {});
  return l;
}
