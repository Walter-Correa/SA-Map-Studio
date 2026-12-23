// SPDX-License-Identifier: MPL-2.0
// The weather around who plays in "Test in editor", as in the game: the distance the game draws and its night, the light of the ground on people and vehicles,
// the clock (in Singleplayer), the rain (drops in the air, splashes on the ground, haze and grain of the picture), the lightning with its thunder, the
// sandstorm and the flares of the sun. Made when the test starts and gone with it.
import * as THREE from 'three';
import { app } from './common.js';
import { nightAt } from '../world/timecyc.js';

const DROPS = 32;                      // lines of rain in the air
const FRAME = 1 / 30;                  // s: what the game does once a frame
const SPOTS = 5, SPLASHES = 17, SPOT_REACH = 20, SPOT_WIDE = 15;
export const SANDY = new Set([19]);
const SUN_REACH = 180;                 // m: how far something hides the sun
const FLASH = { every: 0.006, end: 0.094, blink: 0.05 };
// The flares of the sun: where on the line from the middle of the picture to the sun (1: on it), the size (px of a picture 760 high) and the color
const FLARES = [
  [4, 32, 36, 30, 24], [3, 45, 24, 18, 15], [2, 32, 24, 12, 12], [1.5, 38, 54, 54, 48], [1.25, 32, 24, 24, 18], [0.8, 90, 36, 30, 24], [0.6, 26, 24, 15, 12], [0.25, 64, 36, 30, 30],
  [0.1, 38, 18, 18, 18], [0.05, 90, 36, 30, 24], [-0.03, 19, 18, 18, 18], [-0.1, 38, 42, 42, 42], [-0.3, 32, 18, 6, 6], [-0.4, 384, 18, 12, 9], [-0.55, 26, 18, 18, 12], [-0.75, 90, 42, 24, 18],
  [-0.9, 33, 21, 12, 18], [-1, 70, 42, 13, 18], [-1.2, 22, 21, 12, 12], [-1.35, 58, 42, 42, 24], [-1.7, 347, 21, 15, 15], [-2, 32, 48, 30, 30], [-2.5, 29, 21, 15, 12], [-3, 90, 42, 30, 24],
];
const C = new THREE.Vector3(), F = new THREE.Vector3(), S = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

export class WalkSky {
  // hooks: { fx (world/gameFx.js), sound (ui/walkSound.js), at() (the person), inside() (in a room), floor(x, y, z, up, down) (the ground: { z, lit }),
  // ray(x, y, z, dx, dy, dz, length) (how far the first wall is, or null), map (over the map being edited: ui/mapWeather.js; the distances, the clock and
  // the light of the ground stay the ones of the editor) }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.t = 0; this.step = 0; this.stand = null; this.standAt = 0; this.haze = 0; this.sunSeen = 0; this.sunAt = 0; this.burst = null; this.thunders = [];
    if (!this.map) this.play();
    this.makeRain();
    this.makeFlares();
    this.layers = [this.lines, this.grain, this.flares];
  }
  play() {
    app.asInGame = true;                                       // (the distances and the night of the game itself: applyEnv in app.js)
    if (app.project.mode === 'sp') { const [h, m] = (document.getElementById('viewTime')?.value || '12:00').split(':').map(Number); app.clock = { hour: h | 0, minute: m | 0, part: 0 }; }
    app.applyView();
  }

  makeRain() {
    const mesh = (m, order) => { Object.assign(m, { frustumCulled: false, renderOrder: order, visible: false, raycast() { } }); m.userData.noPick = m.userData.inGame = true; app.vp.scene.add(m); return m; };
    this.drops = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, k: 0 }));
    const geo = new THREE.BufferGeometry();
    this.dPos = new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3); this.dA = new THREE.BufferAttribute(new Float32Array(DROPS * 2), 1);
    for (const [n, a] of [['position', this.dPos], ['alpha', this.dA]]) { a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); }
    this.lines = mesh(new THREE.LineSegments(geo, new THREE.ShaderMaterial({
      vertexShader: 'attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4( 0.824, 0.824, 0.902, vA ); }', transparent: true, depthWrite: false,
    })), 895);
    // the grain of the picture: a square of noise that is in another place in each picture
    const n = 256, data = new Uint8Array(n * n);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256;
    this.noise = new THREE.DataTexture(data, n, n, THREE.RedFormat);
    this.noise.wrapS = this.noise.wrapT = THREE.RepeatWrapping; this.noise.magFilter = this.noise.minFilter = THREE.LinearFilter; this.noise.needsUpdate = true;
    const all = new THREE.BufferGeometry();
    all.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.grain = mesh(new THREE.Mesh(all, new THREE.ShaderMaterial({
      uniforms: { noise: { value: this.noise }, at: { value: new THREE.Vector2() }, strong: { value: 0 }, dot: { value: 1 } },
      vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: 'uniform sampler2D noise; uniform vec2 at; uniform float strong, dot; void main() { float n = texture2D( noise, gl_FragCoord.xy * dot * 0.00234 + at ).r; gl_FragColor = vec4( vec3( n ), n * strong ); }',
      transparent: true, depthTest: false, depthWrite: false,
    })), 960);
  }

  makeFlares() {
    const n = FLARES.length, pos = new Float32Array(n * 12), at = new Float32Array(n * 8), tint = new Float32Array(n * 12), index = [];
    FLARES.forEach(([where, size, r, g, b], i) => {
      for (let k = 0; k < 4; k++) { pos.set([k & 1 ? 1 : -1, k & 2 ? 1 : -1, 0], (i * 4 + k) * 3); at.set([where, size / 760 * 2], (i * 4 + k) * 2); tint.set([r / 255, g / 255, b / 255], (i * 4 + k) * 3); }
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('at', new THREE.BufferAttribute(at, 2)); geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    geo.setIndex(index);
    this.flares = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, sun: { value: new THREE.Vector2() }, wide: { value: 1 }, light: { value: new THREE.Vector3() } },
      vertexShader: 'attribute vec2 at; attribute vec3 tint; uniform vec2 sun; uniform float wide; uniform vec3 light; varying vec2 vAt; varying vec3 vC; void main() { vAt = position.xy * 0.5 + 0.5; vC = tint * light; gl_Position = vec4( sun * at.x + position.xy * at.y * vec2( 1.0 / wide, 1.0 ), 0.0, 1.0 ); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vAt; varying vec3 vC; void main() { gl_FragColor = vec4( texture2D( map, vAt ).rgb * vC, 1.0 ); }', ...ADD, depthTest: false,
    }));
    Object.assign(this.flares, { frustumCulled: false, renderOrder: 955, visible: false, raycast() { } });
    this.flares.userData.noPick = this.flares.userData.inGame = true;
    app.vp.scene.add(this.flares);
    const { models } = app.editor;
    models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((l) => {
      const t = l.find(x => x.name.toLowerCase() === 'coronastar');
      if (t && !this.gone) this.star = this.flares.material.uniforms.map.value = models.makeTexture(t).texture;
    }).catch(() => { });
  }

  // wet: how much it rains (0 to 1), paused
  tick(dt, { wet, paused }) {
    this.t += dt;
    const g = app.vp.gameLight, me = this.at(), cam = app.vp.camera, out = !this.inside();
    if (!this.map && app.clock && !paused && (app.clock.part += dt) >= 1) {
      app.clock.part %= 1;
      const c = app.clock;
      if (++c.minute > 59) { c.minute = 0; c.hour = (c.hour + 1) % 24; }
      app.applyEnv();
    }
    if (!g) return;
    if (!this.map) this.light(dt, g, me);
    cam.getWorldPosition(C); cam.getWorldDirection(F);
    const steps = Math.min(3, Math.floor((this.step += dt) / FRAME));
    this.step = steps === 3 ? 0 : this.step - steps * FRAME;
    const rain = out && C.z < 900 ? wet : 0;
    for (let i = 0; i < steps; i++) this.weather(rain, g.weather);
    this.lines.visible = rain > 0.02;
    if (this.lines.visible && steps) this.fall(rain);
    const u = this.grain.material.uniforms;
    this.grain.visible = rain > 0.02;
    if (this.grain.visible) { u.strong.value = rain * 32 / 255; u.at.value.set(Math.random(), Math.random()); u.dot.value = 1 / app.vp.renderer.getPixelRatio(); }
    this.storm(out && rain > 0.6, g, steps);
    this.sun(dt, g, cam, out);
  }

  // The light of the ground under him, that lights people and vehicles
  light(dt, g, me) {
    if (this.t >= this.standAt) {
      this.standAt = this.t + 0.15;
      const f = this.floor(me.x, me.y, me.z);
      if (f && f.lit !== undefined) { const n = nightAt(g.time); this.standTo = ((f.lit & 15) * (1 - n) + (f.lit >> 4) * n) / 30; } else if (f) this.standTo = null;
    }
    if (this.standTo === null || this.standTo === undefined) this.stand = null;
    else this.stand = this.stand === null ? this.standTo : this.stand + (this.standTo - this.stand) * Math.min(1, dt * 6);
    g.stand = this.stand;
  }

  // What the game throws in each picture: the splashes on the ground, the haze and the sand
  weather(rain, kind) {
    const { fx } = this;
    if (rain > 0.05) for (let i = Math.floor(rain * SPOTS); i--;) {
      const a = Math.random() < 0.5 ? rnd(0, Math.PI * 2) : Math.atan2(F.y, F.x) + rnd(-0.8, 0.8), r = rnd(0, SPOT_REACH), x = C.x + Math.cos(a) * r, y = C.y + Math.sin(a) * r;
      const f = this.floor(x, y, this.at().z, 20, 20);
      if (f) for (let k = SPLASHES; k--;) fx.emit('prt_splash', x + rnd(-SPOT_WIDE, SPOT_WIDE), y + rnd(-SPOT_WIDE, SPOT_WIDE), f.z + 0.1, 0, 0, 0, { a: 0.25, size: 0.02, life: 0.03 });
    }
    this.haze += Math.max(-0.0025, Math.min(0.0025, rain * 0.2 - this.haze));
    const sand = (k) => fx.emit('prt_sand2', C.x + F.x * 10 + rnd(-20, 20), C.y + F.y * 10 + rnd(-20, 20), C.z + rnd(-2, 5), k.v, 0, 0, k);
    if (this.haze > 0.01) sand({ v: 15, r: 0.9, g: 0.9, b: 1, a: this.haze, life: 0.2 });
    if (SANDY.has(kind) && !this.inside()) sand({ v: 25, r: 0.67, g: 0.65, b: 0.55, a: 0.25, life: 0.2 });
  }

  // The drops in the air ahead of the camera
  fall(rain) {
    const p = this.dPos.array, a = this.dA.array, strong = rain * 110 * 0.6 / 255;
    this.drops.forEach((d, i) => {
      if (d.k <= 0 || Math.hypot(d.x - C.x, d.y - C.y, d.z - C.z) > 8) { d.x = C.x + F.x * 6 + rnd(-2.5, 2.5); d.y = C.y + F.y * 6 + rnd(-2.5, 2.5); d.z = C.z + F.z * 6 + rnd(-2.5, 2.5); d.k = strong * rnd(0.4, 1); }
      const x = d.x + rnd(-0.2, 0.2), y = d.y + rnd(-0.2, 0.2), z = d.z + rnd(-0.1, 0.1), slant = i % 2 ? 0.05 : 0.05 * rain;
      p.set([x, y, z, x - slant, y, z + rnd(0.1, 0.5)], i * 6);
      a[i * 2] = d.k; a[i * 2 + 1] = d.k / 2;
      d.k -= rnd(2, 5) / 255;
    });
    this.dPos.needsUpdate = this.dA.needsUpdate = true;
  }

  // The lightning: a few flashes in a row, and the thunder later (the shorter the lightning, the farther and the lower)
  storm(on, g, steps) {
    let b = this.burst;
    for (let i = 0; i < steps && on; i++) {
      if (!b) { if (Math.random() < FLASH.every) b = this.burst = { from: this.t, turn: this.t, lit: true }; }
      else if (Math.random() < FLASH.end) {
        const long = Math.min(20, (this.t - b.from) / FRAME);
        this.thunders.push({ at: this.t + (20 - long) * 0.15, long });
        b = this.burst = null;
      } else if (this.t - b.turn > FLASH.blink && Math.random() < 0.5) { b.lit = !b.lit; b.turn = this.t; }
    }
    if (!on) b = this.burst = null;
    g.flash = !!b?.lit;
    if (this.thunders.length && this.t >= this.thunders[0].at) this.sound.play('thunder', C.x, C.y, C.z, this.thunders.shift().long / 20);
  }

  // The flares, while the sun is in the picture and nothing hides it
  sun(dt, g, cam, out) {
    const c = g.colors, u = this.flares.material.uniforms, dir = g.sky.material.uniforms.sun.value;
    let to = 0;
    if (c && this.star && out && dir.z > 0 && c.sunSize > 0.5) {
      S.copy(C).addScaledVector(dir, 500).project(cam);
      if (Math.abs(S.x) < 1 && Math.abs(S.y) < 1 && S.z < 1.5 && F.dot(dir) > 0) {
        if (this.t >= this.sunAt) { this.sunAt = this.t + 0.12; this.sunFree = this.ray(C.x, C.y, C.z, dir.x, dir.y, dir.z, SUN_REACH) === null; }
        u.sun.value.set(S.x, S.y);
        if (this.sunFree) to = 1;
      }
    }
    this.sunSeen += Math.max(-dt * 5, Math.min(dt * 5, to - this.sunSeen));
    this.flares.visible = this.sunSeen > 0.01;
    if (!this.flares.visible) return;
    const k = this.sunSeen * rnd(0.8, 0.95) / 255;
    u.light.value.set(c.sunCorona[0] * k, c.sunCorona[1] * k, c.sunCorona[2] * k);
    u.wide.value = cam.aspect;
  }

  dispose() {
    this.gone = true;
    for (const m of [this.lines, this.grain, this.flares]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
    this.noise.dispose(); this.star?.dispose();
    const g = app.vp.gameLight;
    if (g) { g.stand = null; g.flash = false; }
    if (this.map) return;
    app.asInGame = false; app.clock = null;
    app.applyView();
  }
}
