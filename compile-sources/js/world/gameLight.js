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
import { startNightSky } from './nightSky.js';
import { readTimecyc, readTimecycBoxes, readRoomLights, ROOMS_FROM, colorsAt, withBoxes, withRoom, nightAt, sunAt } from './timecyc.js';

// ---------------------------------------------------------------------------  the painted light in the materials
// Plain objects (not three.js vectors) on purpose: the materials share them instead of keeping a copy each
const light = { x: 0, y: 0, z: 0, w: 0 };       // ambient light; w: how much of the night colors
const gain = { x: 1, y: 1, z: 1, w: 1 };        // the filter; w: scale of the painted light
const loose = { x: 1, y: 1, z: 1 };             // the light of a face whose painted light was taken away by a color of SA-MP (defines SA_LOOSE): the one of the loose objects

function neutral() {
  light.x = light.y = light.z = 56 / 255; light.w = 0;
  gain.x = gain.y = gain.z = 1; gain.w = 1.05;
  loose.x = loose.y = loose.z = 1;
}
neutral();
// (for a material of its own that is drawn as a model of the game: the preview of the terrain, ui/terrainBuilder.js)
export const lightUniforms = { saLight: { value: light }, saGain: { value: gain } };

// Only the models of the game have vertex colors with four numbers (USE_COLOR_ALPHA): nothing else of the editor is touched
const basic = THREE.ShaderLib.basic;
Object.assign(basic.uniforms, lightUniforms);
basic.uniforms.saLoose = { value: loose };
basic.vertexShader = '#ifdef USE_COLOR_ALPHA\nattribute vec4 saNight;\nuniform vec4 saLight;\nuniform vec4 saGain;\n#endif\n' + basic.vertexShader.replace('#include <color_vertex>',
  '#include <color_vertex>\n#ifdef USE_COLOR_ALPHA\nvColor.rgb = min( vec3( 1.0 ), mix( vColor.rgb, saNight.rgb, saLight.w ) * saGain.w + saLight.rgb );\n#endif');
basic.fragmentShader = '#if defined( USE_COLOR_ALPHA ) || defined( SA_LOOSE )\nuniform vec4 saGain;\nuniform vec3 saLoose;\n#endif\n' + basic.fragmentShader.replace('#include <opaque_fragment>',
  '#include <opaque_fragment>\n#ifdef SA_LOOSE\ngl_FragColor.rgb *= saLoose;\n#endif\n#if defined( USE_COLOR_ALPHA ) || defined( SA_LOOSE )\ngl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 1.0 ) ) * saGain.rgb;\n#endif');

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
const UNDER = 20, DARK = 90;                 // the weather of timecyc.dat for who is under the water, and the depth where nothing is seen (m)
const DENSEST = 250;                // m: the thickest fog of the map (the sandstorm of the game hides everything at 150 m, too close to edit in)
const SKY = 0.94;                   // the sky of the captures is a little darker than its numbers
const CLEAR_FAR = [650, 800];       // m: from a far clip of the game this far on, the weather has no fog of its own and the view distance of the editor decides
// How much light the ground gives to what stands on it (the game reads it from the collision under each one): by day and by night
const GROUND = [0.45, 0.2];
// The same, for an object with a color of SA-MP: it does not follow the ground (measured in the game, at noon and at midnight)
const OBJECT = [0.345, 0.225];
// "Brighten the night": light added to the buildings and the light of the ground there
const READABLE = 0.11, READABLE_GROUND = 0.28;

// A lightning: the light of the map, the top of its sky (near the horizon it is white) and how much brighter the map gets (measured in the game)
const WHITE = [255, 255, 255], FLASH = [160, 160, 160], LIT = 1.2;
// Through the goggles of the game (ui/walkVision.js): the light of everything, and the color of the glass over it
const VISION = { night: { amb: [150, 150, 150], glass: [0.125, 1, 0.125] }, heat: { amb: [20, 10, 110], glass: [0.9, 0.35, 1.3] } };

export class GameLight {
  constructor(viewport, table) {
    this.vp = viewport; this.table = table; this.boxes = []; this.rooms = [];
    this.own = null;                          // the boxes with the light zones of the project (Game zones: ui/gameZoneState.js)
    this.override = null;                     // the table of the project (the Sky and weather of the World window: ui/skyState.js)
    this.weather = 10; this.time = 10;
    this.stand = null;                        // the light of the ground under who plays (0 to 0.5: ui/walkSky.js), or null: about the usual one
    this.flash = false;                       // a lightning, now
    this.vision = null; this.boost = 0;       // 'night' or 'heat' (VISION), and how much brighter it is while it warms up (0 to 1)
    this.depth = 0;                           // m of water over the camera of who plays: it sees the colors of the water, darker the deeper
    this.readable = true;                     // the night is brighter than in the game (View menu)
    this.sky = skyMesh();
    viewport.scene.add(this.sky);
    this.sky.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
    this.now = { light: { ...light }, gain: { ...gain }, loose: { ...loose } };
    this.key = '';
  }

  set(weather, time) {
    this.weather = Math.max(0, Math.min(45, weather | 0)); this.time = time;
    this.key = '';
  }

  // Each frame: the colors depend a little on where the camera is (above the smog, inside one of the boxes of the map)
  update(camera) {
    const p = camera.position, key = [Math.round(p.x), Math.round(p.y), Math.round(p.z), this.vp._baseFogFar, !!this.vp.exactSky, this.flash, this.depth && this.depth.toFixed(1), this.stand === null ? '' : Math.round(this.stand * 100)].join(',');
    if (key === this.key) return;
    this.key = key;
    const table = this.override || this.table, at = [p.x, p.y, p.z], inside = p.z > ROOMS_FROM, wet = this.depth > 0 && table[UNDER], c = colorsAt(table, wet ? UNDER : this.weather, this.time, p.z);
    this.colors = wet ? c : inside ? withRoom(table, this.rooms, c, at) : withBoxes(table, this.own || this.boxes, c, at);
    this.night?.(this.time, this.weather, inside);
    this.apply(this.flash && !inside && !wet ? { ...this.colors, amb: WHITE, before: this.colors.amb, ambObj: WHITE, skyTop: FLASH, skyBottom: WHITE, cloudAlpha: this.colors.cloudAlpha * 0.2 } : this.colors, inside, !!wet);
  }

  apply(c, inside = false, wet = false) {
    const see = VISION[this.vision];
    if (see) c = { ...c, amb: c.amb.map((v, k) => Math.max(v, see.amb[k])), ambObj: c.ambObj.map((v, k) => Math.max(v, see.amb[k])) };
    const night = nightAt(this.time), keep = this.readable && !wet ? (inside ? 1 : night) : 0;
    // the filter is weaker where the player stands in the dark
    const f = 1 - 0.32 * night * (this.readable ? 0 : 1);
    // (the strength of each filter is kept halved: 127 is the 255 of the file of the PC, and the game draws it doubled)
    const a1 = (c.alpha1 ?? 127) * 2 / 255, a2 = (c.alpha2 ?? 127) * 2 / 255;
    const g = [0, 1, 2].map(k => 1 + (c.filter1[k] * a1 + c.filter2[k] * a2) / 255 * f).map((v, k) => (wet ? v * (1 - Math.min(this.depth, DARK) / DARK) : v) * (see ? see.glass[k] * (1 + this.boost * 1.5) : 1));
    const add = READABLE * keep, n = this.now;
    Object.assign(n.light, { x: c.amb[0] / 255 + add, y: c.amb[1] / 255 + add, z: c.amb[2] / 255 + add, w: night });
    const lit = c.before ? LIT : 1;
    Object.assign(n.gain, { x: g[0] * lit, y: g[1] * lit, z: g[2] * lit, w: 1 });

    const from = c.before || c.amb;                      // (a lightning lights the map more than who stands on it)
    const ground = this.stand === null ? GROUND[0] + (GROUND[1] - GROUND[0]) * night : ((from[0] + from[1] + from[2]) / 765 + this.stand) * 0.95 + 0.05;
    const m = ground + Math.max(0, READABLE_GROUND - ground) * keep;
    const o = OBJECT[0] + (OBJECT[1] - OBJECT[0]) * night, l = o + Math.max(0, READABLE_GROUND - o) * keep;
    Object.assign(n.loose, { x: c.ambObj[0] / 255 * l, y: c.ambObj[1] / 255 * l, z: c.ambObj[2] / 255 * l });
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
    fog.color.setRGB(...c.skyBottom.map((v, k) => Math.min(1, v / 255 * g[k] * SKY)));
    // The Sky and weather tab (vp.exactSky): the distances of the game itself, nothing drawn past its far clip (the viewport cuts there, as the
    // game does); elsewhere the editor keeps its own view distance in clear weather, and a fog of the game never closer than DENSEST
    this.clip = wet || (vp.exactSky && !keep) ? Math.max(10, c.farClip) : 0;
    if (this.clip) {
      fog.near = Math.min(c.fogStart, this.clip - 1);          // (below 0 in a sandstorm: what is beside the camera is in it too)
      fog.far = this.clip;
      return;
    }
    const near = Math.max(c.farClip, DENSEST), clip = keep ? near + (Math.max(near, CLEAR_FAR[1]) - near) * keep : near;
    const clear = Math.max(0, Math.min(1, (clip - CLEAR_FAR[0]) / (CLEAR_FAR[1] - CLEAR_FAR[0])));
    fog.near = c.fogStart + (base * 0.35 - c.fogStart) * clear;
    fog.far = Math.max(fog.near + 50, clip + (base - clip) * clear);
  }

  // Around the drawing of the map
  begin() { Object.assign(light, this.now.light); Object.assign(gain, this.now.gain); Object.assign(loose, this.now.loose); }
  end() { neutral(); }
}

// The light of the game for the map, or null when its timecyc.dat is missing or is not one of San Andreas (the map keeps the plain light)
export async function loadGameLight(viewport, gd) {
  let table = null;
  try { table = readTimecyc(await gd.fs.text('data/timecyc.dat')); } catch { /* no file */ }
  if (!table) return null;
  const l = new GameLight(viewport, table);
  l.nightSky = (models) => { l.night = startNightSky(viewport, models, l.now.gain); l.key = ''; };
  readTimecycBoxes(gd).then(b => { l.boxes = b; l.key = ''; }).catch(() => {});
  // (on a server the player gets into a room without going through a door of the game: the weather stays)
  if (gd.singleplayer) readRoomLights(gd).then(r => { l.rooms = r; l.key = ''; }).catch(() => {});
  return l;
}
