// SPDX-License-Identifier: MPL-2.0
// The weather chosen in the View menu, in action over the map while it is edited: the rain with its splashes, haze and grain, the lightning, the sandstorm
// and the flares of the sun, by the same code as "Test in editor" (ui/walkSky.js), around the camera. It exists only while the weather has something to
// show, and gives way to the test, which has its own.
import { app } from './common.js';
import { GameFx } from '../world/gameFx.js';
import { WalkCol } from '../world/walkCol.js';
import { ROOMS_FROM } from '../world/timecyc.js';
import { WalkSky, SANDY } from './walkSky.js';
import { WalkSound } from './walkSound.js';
import { RAINY } from './walkLive.js';
import { walking } from './walkTest.js';

const COMES = 0.4;                      // 1/s: how fast the rain comes and goes, as in the test
const LOOK = 0.6;                       // s between two looks at the objects around the camera
const REST = 4;                         // s after the last drop until what drew it is put away

export class MapWeather {
  constructor() { this.on = true; this.loud = false; this.sky = null; this.wet = 0; this.idle = 0; }
  // Something of it to see now: 'rain', 'sand', 'sun' or ''
  kind() {
    const g = app.vp.gameLight;
    if (!this.on || !g || walking() || document.hidden) return '';
    if (RAINY.has(g.weather)) return 'rain';
    if (SANDY.has(g.weather)) return 'sand';
    return g.colors?.sunSize > 0.5 && g.sky?.material.uniforms.sun.value.z > 0 ? 'sun' : '';
  }
  start() {
    const { vp } = app, cam = vp.camera, at = () => cam.position;
    this.col = new WalkCol(app); this.colAt = -9; this.t = 0;
    this.fx = new GameFx(vp, app.editor.models);
    // (the collision around the camera is read only when something asks for it, and the ground only from near it)
    const ready = () => { if (this.t - this.colAt > LOOK) { this.colAt = this.t; this.col.refresh(cam.position.x, cam.position.y, cam.position.z); } };
    this.sky = new WalkSky({
      fx: this.fx, sound: { play: (...a) => { if (this.loud) this.sound?.play(...a); } }, at, inside: () => cam.position.z > ROOMS_FROM, map: true,
      floor: (x, y, z, up = 0.5, down = 12) => { ready(); this.col.near(x, y, z, 2); return this.col.floor(x, y, z + up, z - down); },
      ray: (x, y, z, dx, dy, dz, l) => { ready(); this.col.near(x, y, z, l); return this.col.ray(x, y, z, dx, dy, dz, l)?.t ?? null; },
    });
    vp.weatherLayers = this.sky.layers;
  }
  stop() {
    this.sky?.dispose(); this.fx?.dispose(); this.sound?.dispose();
    this.sky = this.fx = this.col = this.sound = null; this.wet = 0; this.idle = 0;
    app.vp.weatherLayers = null;
  }
  tick(dt) {
    const kind = this.kind(), rain = kind === 'rain' ? 1 : 0;
    if (!kind) { this.idle += dt; if (this.sky && (walking() || !this.on || (this.wet <= 0 && this.idle > REST))) this.stop(); if (!this.sky) return; } else this.idle = 0;
    if (!this.sky) this.start();
    this.t += dt;
    this.wet += Math.max(-dt * COMES, Math.min(dt * COMES, rain - this.wet));
    this.sky.tick(dt, { wet: this.wet, paused: false });
    this.fx.tick(dt);
    if (this.loud && this.wet > 0.05) this.sound ||= new WalkSound();
    this.sound?.tick(dt, { c: null, others: [], rain: this.loud ? this.wet : 0, paused: false });
  }
}
