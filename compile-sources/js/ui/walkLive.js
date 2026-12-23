// SPDX-License-Identifier: MPL-2.0
// What makes "Test in editor" (ui/walkTest.js) seen and heard as the game: the effects (world/gameFx.js), what happens to the vehicles (ui/walkCarFx.js),
// the sounds (ui/walkSound.js), the steps and the poses of who drives. All of it is made when the test starts and let go at its end.
import * as THREE from 'three';
import { app } from './common.js';
import { GameFx } from '../world/gameFx.js';
import { gripOf, readGrip } from '../world/vehicleData.js';
import { moveAction, cycleSpeed, pedClip, pedBone } from '../world/pedAnim.js';
import { LIMITS } from '../world/walker.js';
import { WalkStreet } from './walkStreet.js';
import { WalkCarFx } from './walkCarFx.js';
import { WalkSound } from './walkSound.js';
import { WalkLights } from './walkLights.js';
import { WalkShadow } from './walkShadow.js';
import { WalkSky } from './walkSky.js';
import { Rider } from './walkRider.js';
import { CarParts } from './walkCarParts.js';
import { FloorTris, Decal } from '../world/groundDecal.js';
import { sharedGround } from '../world/groundCol.js';

export const RAINY = new Set([8, 16]);         // the weathers of the game with rain
const SCAR_TIME = 30, SCARS = 6, SCAR_WIDE = 3.4;   // s a burnt mark stays, how many at the same time and half of its size (m)
const PEOPLE = new Set(['actors', 'npcs']), P = new THREE.Vector3();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class WalkLive {
  // hooks: { cars, col, cam (ui/walkCamera.js), body() ({ holder, ped }), at() (the person: { x, y, z, speed, mode, floorSurf }), inside() (in a room), hurt(points),
  // thrown(vehicle, how much), dead() (he was in the vehicle that blew up), others() (the vehicles the NPCs drive: [{ uid, node, item, brake }]) }
  constructor(hooks) {
    Object.assign(this, hooks);
    const { cars } = this;
    this.t = 0; this.wet = 0; this.phase = 0; this.rider = null; this.scars = [];
    const fx = this.fx = new GameFx(app.vp, app.editor.models);
    const sound = this.sound = new WalkSound();
    this.carFx = new WalkCarFx({
      fx, cars, water: (x, y, z) => cars.water(x, y, z), floor: (x, y, z) => this.floor(x, y, z)?.z ?? null, wet: () => this.wet, at: () => this.at(), hurtHim: (n) => this.hurt(n),
      thrown: (c, by, b) => this.thrown(c, by, b), dead: () => this.dead(), shake: (v) => this.cam.jolt(v), sound: (...a) => sound.play(...a), scar: (x, y, z) => this.scar(x, y, z),
      unlit: (uid) => this.lights.off(uid),
    });
    readGrip().then((g) => { this.grip = g; });
    this.street = this.carFx.street = new WalkStreet({ col: this.col, fx, sound, blast: (x, y, z, kind) => this.carFx.blast(x, y, z, { kind }), water: (x, y, z) => cars.water(x, y, z), at: () => this.at(), grip: () => this.grip });
    const floor = this.tris = new FloorTris({ ground: () => sharedGround(app.gd, app.streamer), ed: app.editor, gd: app.gd });
    this.lights = new WalkLights({ cars, floor, others: () => this.others(), siren: (c) => sound.car === c && sound.eng?.siren });
    this.parts = new CarParts({ cars, fx, sound });
    this.shadow = new WalkShadow({ vp: app.vp, floor, people: () => this.people() });
    const { models } = app.editor;
    models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((l) => { const p = l.find(x => x.name.toLowerCase() === 'shad_exp'); if (p && !this.gone) this.burnt = models.makeTexture(p).texture; }).catch(() => { });
    this.sky = new WalkSky({
      fx, sound, at: () => this.at(), inside: () => this.inside(), floor: (...a) => this.floor(...a),
      ray: (x, y, z, dx, dy, dz, l) => { this.col.near(x, y, z, l); return this.col.ray(x, y, z, dx, dy, dz, l)?.t ?? null; },
    });
    // (the vehicles of the test are not in the project: their shadows are asked for here)
    if (app.castShadows) app.castShadows.more = (add) => { for (const r of cars.made.values()) { const d = app.gd.models.get(r.item.model); add(r.uid, r.node, d, /plane|heli/.test(d?.vehicleType || '')); } };
  }
  // The ground under a place (the vehicles do not count), or null
  floor(x, y, z, up = 0.5, down = 12) {
    this.col.near(x, y, z, 2);
    return this.col.floor(x, y, z + up, z - down, this.col.list.filter(c => c.kind !== 'vehicles'));
  }
  // A burnt mark on the ground, that goes out in the end; the oldest one goes when there are too many
  scar(x, y, z) {
    if (!this.burnt) return;
    const old = this.scars.length >= SCARS ? this.scars.shift() : null, turn = Math.random() * 6.3;
    const mat = old?.decal.mat || new THREE.ShaderMaterial({
      uniforms: { map: { value: this.burnt }, strong: { value: 0 } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D map; uniform float strong; varying vec2 vAt; void main() { gl_FragColor = vec4( 0.0, 0.0, 0.0, texture2D( map, vAt ).r * strong ); }',
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    old?.decal.hide();
    this.scars.push({ x, y, z, turn, until: this.t + SCAR_TIME, done: false, decal: old?.decal || new Decal(app.vp.scene, null, { material: mat, order: 1 }) });
  }
  tickScars() {
    for (const s of this.scars) {
      if (!s.done) {
        const tris = this.tris.around(s.x, s.y, s.z - 2.5, s.z + 1.5, SCAR_WIDE * 1.5), c = Math.cos(s.turn) * SCAR_WIDE, n = Math.sin(s.turn) * SCAR_WIDE;
        if (!tris) continue;
        s.done = true;
        s.decal.put(tris, { x: s.x, y: s.y, ax: c, ay: n, bx: -n, by: c }, 1);
      }
      s.decal.mat.uniforms.strong.value = clamp((s.until - this.t) / 5, 0, 1) * 0.85;
      if (this.t > s.until) s.decal.hide();
    }
  }

  // Who has a shadow of his own on the ground: the player (not inside a closed vehicle) and the people of the project
  people() {
    const out = [], { ped } = this.body(), me = this.at(), c = this.cars.on;
    if (ped?.visible && ped.parent && (!c || c.kind === 'bike' || c.def.vehicleType === 'quad')) out.push({ node: ped, x: me.x, y: me.y, z: c ? me.z + 0.1 : me.z });
    for (const n of app.editor.nodes.values()) if (PEOPLE.has(n.userData.kind) && n.visible && n.parent) { P.setFromMatrixPosition(n.matrixWorld); out.push({ node: n, x: P.x, y: P.y, z: P.z - 1 }); }
    return out;
  }

  // now: { input (the keys of the vehicle), horn, driving (he is in one: its record), busy (something else holds him), paused }
  tick(dt, now) {
    this.t += dt;
    const me = this.at(), rain = RAINY.has(app.vp.gameLight?.weather ?? -1) && !this.inside() ? 1 : 0;
    this.wet += clamp(rain - this.wet, -dt * 0.4, dt * 0.4);
    this.street.tick(dt, !now.driving && !now.busy);
    this.carFx.tick(dt);
    this.steps(dt, me, now);
    if (now.driving) this.drive(now.driving, now.input || {}, dt); else this.sits();
    this.parts.tick(dt, now.driving, now.input || {}, this.lights.dark());
    this.sky.tick(dt, { wet: this.wet, paused: now.paused });
    this.lights.tick(dt);
    this.shadow.tick();
    this.tickScars();
    this.fx.tick(dt);
    this.sound.tick(dt, { c: now.driving, input: now.input, horn: now.horn, others: this.cars.loose.values(), rain: this.wet, grip: this.grip, paused: now.paused });
  }

  // ---- his steps: each half of the walking cycle is one foot on the ground
  steps(dt, me, now) {
    const water = me.mode === 'water' && !now.driving && !now.busy;
    this.swims(dt, water ? me : null);
    if (water || now.driving || now.busy || me.mode !== 'ground' || me.speed < 0.3) { this.phase = 0.3; return; }
    const L = LIMITS, type = me.speed < (L.walk + L.run) / 2 ? 'walk' : me.speed < (L.run + L.sprint) / 2 ? 'jog' : 'sprint';
    if (this.gait !== type) { this.gait = type; const a = moveAction(type); pedClip(a.lib, a.name).then((c) => { if (this.gait === type) this.cycle = { long: c?.duration || 0.8, own: cycleSpeed(a.name) || me.speed }; }); }
    const k = this.cycle;
    if (!k) return;
    this.phase += dt * clamp(me.speed / k.own, 0.4, 1.8) / k.long * 2;
    if (this.phase < 1) return;
    this.phase %= 1;
    const s = gripOf(this.grip, me.floorSurf);
    this.sound.play('step', me.x, me.y, me.z, 1, { surf: s.step, volume: type === 'walk' ? -6 : type === 'jog' ? 0 : 3, pitch: type === 'walk' ? 0.95 : 1.05 });
    // (running on what is loose, or in the rain, he throws a little of it)
    if (type !== 'walk' && (s.dust === 'dust' || s.dust === 'sand')) this.fx.emit('prt_smokeii_3_expand', me.x, me.y, me.z + 0.05, 0, 0, 0.3, { r: 1.1, g: 1, b: 0.8, a: 0.12, size: 0.12, life: 0.12 });
    else if (this.wet > 0.4) this.fx.emit('prt_watersplash', me.x, me.y, me.z + 0.04, 0, 0, 0.8, { a: 0.25, size: 0.06, life: 0.05 });
  }

  // ---- in the water, as the game does it: rings around who stands still in it, foam behind who swims and drops where his hands and feet hit the water
  // (swimming fast), bubbles from the mouth of who is under it. me: where he is, or null out of it
  swims(dt, me) {
    const s = me?.swim, level = s ? s.level + 0.02 : 0, fx = me ? -Math.sin(me.heading) : 0, fy = me ? Math.cos(me.heading) : 0;
    if (s?.state === 'tread') {
      const at = [me.x + fx * 0.4, me.y + fy * 0.4, level];
      if (!this.rings) this.rings = this.fx.play('water_ripples', at); else this.rings.at = at;
    } else if (this.rings) { this.fx.kill(this.rings); this.rings = null; }
    if (!s) return;
    this.foamAt = (this.foamAt || 0) - dt; this.strokeAt = (this.strokeAt || 0) - dt;
    if (s.state === 'breast' || s.state === 'crawl') {
      if (this.foamAt <= 0) { this.foamAt = 1 / 30; this.fx.emit('prt_wake', me.x + fx * 0.4, me.y + fy * 0.4, level, 0, 0, 0, { a: 0.2, size: 0.4, life: 0.5, turn: me.heading, float: level }); }
      if (this.strokeAt <= 0) { this.strokeAt = s.state === 'crawl' ? 0.45 : 1.3; this.sound.play('swim', me.x, me.y, level, Math.min(1, me.speed / 4)); }
      if (s.state === 'crawl') this.limbs(me, level);
    } else if (s.state === 'under' && this.foamAt <= 0) {
      this.foamAt = 1 / 30;
      const p = Math.random() < 0.05 + 0.3 * (1 - s.breath) && this.bone(8);
      if (p) this.fx.emit('prt_bubble', p.x, p.y, p.z, 0, 0, 2, { a: 0.25, size: 0.3, life: 0.5 });
    }
  }
  limbs(me, level) {
    this.wetLimbs ||= new Map();
    for (const id of [24, 34, 43, 53]) {
      const p = this.bone(id), near = p && Math.abs(p.z - level) < 0.07, was = this.wetLimbs.get(id) || 0;
      if (near && this.t > was) { this.wetLimbs.set(id, this.t + 0.12); this.fx.play('water_swim', [p.x, p.y, level]); }
    }
  }
  bone(id) { const { ped } = this.body(), b = ped && pedBone(ped, id); return b ? P.setFromMatrixPosition(b.matrixWorld) : null; }
  // He goes into the water (e.speed: how fast he fell), dives or jumps out of it
  water(e) {
    if (e.type === 'water' ? e.speed < 3 : e.state !== 'dive' && e.state !== 'out') return;
    this.fx.play('water_splash_big', [e.x, e.y, e.z + 0.02]);
    this.sound.play('splash', e.x, e.y, e.z, e.type === 'water' ? Math.min(1, e.speed / 20) : 0.25);
  }

  // How who drives sits (ui/walkRider.js). He does not sit any more (he got out, he was thrown off): nothing of it stays in his body
  sits() { this.rider?.stop(); this.rider = null; }
  drive(c, input, dt) {
    const { ped } = this.body();
    if (!ped || c.ped !== ped || c.seat || c.drv.flies) { this.sits(); return; }
    if (this.rider?.uid !== c.uid || this.rider.ped !== ped) { this.sits(); this.rider = new Rider(c, ped); }
    this.rider.tick(dt, input);
  }

  dispose() {
    this.street.dispose();
    this.sits();
    this.sky.dispose();
    for (const s of this.scars) s.decal.dispose();
    this.burnt?.dispose(); this.gone = true;
    if (app.vp.gameLight) app.vp.gameLight.depth = 0;
    this.lights.dispose();
    this.shadow.dispose();
    if (app.castShadows) app.castShadows.more = null;
    this.parts.dispose();
    this.carFx.dispose();
    this.sound.dispose();
    this.fx.dispose();
  }
}
