// SPDX-License-Identifier: MPL-2.0
// What the weapons of "Test in editor" do to the world, whoever uses them (ui/walkArms.js): the way of a bullet through the walls, the vehicles and the
// people (what is seen of it: world/shotFx.js); what flies (rockets, grenades, satchels) and blows up; the fire of a molotov, the
// tear gas, the flame thrower, the extinguisher and the spray can; and the vehicles that run people over.
import * as THREE from 'three';
import { app } from './common.js';
import { struckSound } from '../world/combat.js';
import { ShotFx } from '../world/shotFx.js';
import { rigOf } from '../world/pedAnim.js';
import { BLAST_HURTS, FOLK_HURTS, blastAt } from './walkCarFx.js';

const GUNS = 143, HITS = 27, VOICE = { player: 144, female: 145, male: 146 };
const SEG = 26;                         // m: a long line is looked at in pieces of this length
const BODY = [[0.3, 0.2], [0.7, 0.24], [1.08, 0.26], [1.38, 0.25]], HEAD = [1.68, 0.16];   // the spheres of who stands: [height over the feet, radius]
const THROWS = [21, 6.4];               // m/s: how fast an explosion throws who is near it, away and upwards
const LESS = 0.33;                      // how much of the damage of a weapon a player feels (the people of Multiplayer are players)
// What flies: s until it blows up (or is over) by itself, how much of its speed is left when it bounces, m/s² it falls, how far over the ground its middle lies (m), and
// under which speed it does not bounce any more
const FUSE = { 16: 2, 17: 20, 18: 2, 39: Infinity, rocket: 3, heat: 10, flare: 10 }, BOUNCE = { 16: 0.5, 17: 0.5, 18: 0.75, 39: 0.03, flare: 0.3 }, FALLS = 20, LIES = 0.2, CALM = 2.5;
const ROLLS = 0.2;                      // m/s: what is left of its way along the ground once it touched it
const ROCKET = 20, HEAT = 10;           // m/s a rocket leaves with (and m/s² it gains), and the one that follows a vehicle
const NEAR_HIM = 1.41;                  // m: nearer than this to who threw it a molotov does not break
// The fire of a molotov: s it burns who comes near, how near (m; who threw it), and the fires it and the rockets leave: how far (m), s they last, how wide, how fast each one
// grows (1/s) and up to where, and how many times one lights another one (s until then, how far, s that one lasts)
const MOLOTOV = { lasts: 3, wide: 3.5, own: 3 }, SMALL = { far: 2.5, lasts: [5, 9], wide: 1.1, from: 0.8, grows: 0.1, most: [2, 3] }, MORE = { times: 3, after: [0.4, 6], far: 5, lasts: [20, 25] }, FIRES = 24;
const GAS = { from: 2.5, wide: 6, high: 5, often: 3 };       // the gas: s until it is felt, how far it goes (m), and how many times in a second somebody in it coughs
// What comes out in a stream: m/s of what comes out, how much of that is left after each 1/50 s, and how near somebody is to be touched (m). It flies for a second
const JET = { 37: { v: 25, slow: 0.96, near: 1.1 }, 42: { v: 5, slow: 1, near: 1 }, 41: { v: 2.5, slow: 1, near: 1 } }, DROPS = 30;
const FELL = { from: 3.4, often: 1.3, lasts: 20 };           // the fires the flame thrower leaves on the ground: from how far (m), how many in a second, s each one burns
const LIT = { near: 4, lasts: 7, hurts: 60 };                // a vehicle the flames came near to: how near (m), s it burns and what it loses in a second
const MODEL = { 16: 342, 17: 343, 18: 344, 39: 363, rocket: 345, heat: 345, flare: 354 };
const FLYING = 32;                      // what flies at the same time, at the most
const HEAVY = new Set([24, 25, 26, 27, 33]);   // the weapons that throw who they hit off his feet
const CUTS = new Set([4, 8, 9]);         // the weapons that leave who they hit bleeding
const SAW = 36;                         // the sounds of the chainsaw
const TORCH = [0, 0, 0.16];             // where the rag of a molotov burns, on its model
// m/s of a vehicle that meets somebody: from the first one on it knocks down who is there, from the last one on it kills a person of the city (the player, and
// everybody in Multiplayer, only fall, from the one in the middle on); slower than that it pushes them along
const RUN_OVER = 4.1, RUN_DOWN = 6.8, RUN_DEAD = 8.2, HIT_HURTS = 30, TRAIN_HURTS = 150;
const rnd = (a, b) => a + Math.random() * (b - a), pick = (l) => l[Math.floor(Math.random() * l.length)];
const M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), INV = new THREE.Matrix4();
const ID = new THREE.Matrix4();

export class WalkShots {
  // hooks: { live (ui/walkLive.js), cars, col, people() (everybody that can be hit, the player too), water(x, y, z), grip() (the surfaces of the game), me (the player), now() }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.flying = []; this.fires = []; this.streams = new Map();
    this.looks = new ShotFx({ scene: app.vp.scene, camera: app.vp.camera, models: app.editor.models, fx: this.live.fx, floor: this.live.tris });
    this.lit = new Map(); this.held = new Map();
    this.live.carFx.people = (x, y, z, wide) => this.blastPeople(x, y, z, this.by, wide);
  }
  get fx() { return this.live.fx; }
  gunSound(who, id, volume = 0, more = {}) { if (id >= 0) this.live.sound.shot(GUNS, id, volume - 3, { x: who.x, y: who.y, z: who.z + 1.4 }, { roll: 1.4, ...more }); }
  gunLoop(who, id, volume, pitch = 1) { this.live.sound.loop(`gun:${who.uid}`, GUNS, id, volume, pitch, { x: who.x, y: who.y, z: who.z + 1.4 }, 1.5); }
  cry(who, dead) {
    if (this.t < (who.criedAt || 0)) return;
    who.criedAt = this.t + rnd(0.7, 1.6);
    this.live.sound.shot(VOICE[who.voice] || VOICE.male, Math.floor(rnd(0, dead ? 8 : 18)), -4, { x: who.x, y: who.y, z: who.z + 1.6 }, { roll: 1.6 });
  }
  t = 0;

  // ------------------------------------------------------------- the way of a bullet
  // What the line meets first: { t, x, y, z, nx, ny, nz, who | c | null, head }, or null. but: who shoots
  trace(ox, oy, oz, dx, dy, dz, range, but = null, { people = true } = {}) {
    let best = null, end = range;
    if (people) for (const p of this.people()) {
      if (p === but || p.away || (p.dead && !p.down)) continue;
      const cx = p.x - ox, cy = p.y - oy, cz = p.z + 0.9 - oz, along = cx * dx + cy * dy + cz * dz;
      if (along < -1.2 || along > end + 1.2 || cx * cx + cy * cy + cz * cz - along * along > 1.7) continue;
      const ball = (h, r, head, x = p.x, y = p.y) => {
        const bx = x - ox, by = y - oy, bz = p.z + h - oz, b = bx * dx + by * dy + bz * dz, c = bx * bx + by * by + bz * bz - r * r, q = b * b - c;
        if (q < 0 || b < 0) return;
        const t = Math.max(0, b - Math.sqrt(q));
        if (t < end) { end = t; best = { t, who: p, head }; }
      };
      if (p.down) { const h = p.heading; for (const s of [-0.6, -0.1, 0.4]) ball(0.18, 0.26, false, p.x + Math.sin(h) * s, p.y - Math.cos(h) * s); } else if (p.car) { ball(0.75, 0.3, false); ball(1.15, 0.2, true); } else { const k = p.low ? 0.6 : 1; for (const [h, r] of BODY) ball(h * k, r, false); ball(HEAD[0] * k, HEAD[1], true); }
    }
    const own = but?.car?.uid, skip = own ? (c) => c.uid === own || c.uid === but.uid : (c) => but && c.uid === but.uid;
    for (let from = 0; from < end; from += SEG) {
      const long = Math.min(SEG, end - from), sx = ox + dx * from, sy = oy + dy * from, sz = oz + dz * from;
      this.col.near(sx + dx * long / 2, sy + dy * long / 2, sz + dz * long / 2, long / 2 + 0.5);
      const h = this.col.ray(sx, sy, sz, dx, dy, dz, long, { skip });
      if (h) { end = from + h.t; best = { t: end, nx: h.nx, ny: h.ny, nz: h.nz, surf: h.surf, c: h.c }; break; }
    }
    if (best) Object.assign(best, { x: ox + dx * end, y: oy + dy * end, z: oz + dz * end });
    return best;
  }
  // Whether one can see the other (a line from head to head, through nothing)
  sees(a, b, far = 60) {
    const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.hypot(x, y, z);
    if (l > far) return false;
    if (l < 0.6) return true;
    const h = this.trace(a.x, a.y, a.z + 1.6, x / l, y / l, z / l, l, a, { people: false });
    return !h || h.c?.uid === b.uid || (!!b.car && h.c?.uid === b.car.uid);
  }

  // ------------------------------------------------------------- a shot
  // arms: ui/walkArms.js, with the weapon; at: { x, y, z } where he shoots at, or null for straight ahead
  fire(who, arms, at) {
    const g = arms.gun, muzzle = arms.barrel(V).clone();
    let dx, dy, dz;
    if (at) { dx = at.x - muzzle.x; dy = at.y - muzzle.y; dz = at.z - muzzle.z; } else { dx = -Math.sin(who.heading); dy = Math.cos(who.heading); dz = 0; }
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    if (g.thrown) { this.throwIt(who, g.id, muzzle, arms.strong ?? 1); return; }
    if (g.fire === 'PROJECTILE') { const to = g.id !== 36 ? null : who.player ? who.locked() : this.heatOf(muzzle, dx, dy, dz); this.launch(who, muzzle, [dx, dy, dz], !!to, to); this.launchSound(who); return; }
    if (g.fire === 'AREA_EFFECT') { this.stream(who, g, muzzle, dx, dy, dz); return; }
    if (g.fire === 'CAMERA') { this.gunSound(who, 45, 0); this.click?.(who); return; }
    this.sound(who, g);
    const rig = rigOf(who.ped), h = who.heading;
    this.looks.shot((arms.left && rig?.twin) || rig?.weapon, g.id, muzzle, [dx, dy, dz], [Math.cos(h), Math.sin(h)], who.ped);
    // (the bullet leaves from the eyes' line when the barrel is through a wall, or through who is right in front of him)
    const start = this.through(who, muzzle) ? { x: who.x, y: who.y, z: who.z + 1.45 } : muzzle;
    const loose = arms.spread ?? 0.012 / Math.max(0.4, g.accuracy), many = g.pellets || 1;
    const seen = new Set();
    for (let i = 0; i < many; i++) {
      const s = many > 1 ? 0.055 : loose, ax = dx + rnd(-s, s), ay = dy + rnd(-s, s), az = dz + rnd(-s, s), n = Math.hypot(ax, ay, az);
      this.bullet(who, g, start, ax / n, ay / n, az / n, i === 0 || (many > 1 && i % 4 === 0), seen, many > 1);
    }
    // (of a shotgun that finds nothing, one trace is seen)
    if (many > 1 && !seen.size) this.looks.trace(start.x, start.y, start.z, dx, dy, dz, g.range);
  }
  through(who, m) { const x = m.x - who.x, y = m.y - who.y, z = m.z - who.z - 1.4, l = Math.hypot(x, y, z) || 1, h = l > 0.2 && this.trace(who.x, who.y, who.z + 1.4, x / l, y / l, z / l, l, who); return !!h; }
  // show: it is heard where it lands; seen: what this shot has hit until now; pellet: one of the many of a shotgun
  bullet(who, g, m, dx, dy, dz, show, seen, pellet = false) {
    const h = this.trace(m.x, m.y, m.z, dx, dy, dz, g.range || 60, who), tyre = this.wheelAt(m, dx, dy, dz, h ? h.t + 0.15 : g.range || 60);
    if (tyre) this.live.carFx.burst(tyre.c, tyre.i);
    const wet = this.water?.(m.x + dx * 6, m.y + dy * 6, m.z);
    if (wet !== null && wet !== undefined && dz < -0.01 && m.z > wet) {
      const t = (wet - m.z) / dz;
      if (t < (h ? h.t : g.range)) { this.looks.trace(m.x, m.y, m.z, dx, dy, dz, t); seen.add('water'); if (show) { this.looks.splash(m.x + dx * t, m.y + dy * t, wet); this.live.sound.shot(HITS, Math.floor(rnd(16, 19)), -4, { x: m.x + dx * t, y: m.y + dy * t, z: wet }); } return; }
    }
    if (h || !pellet) this.looks.trace(m.x, m.y, m.z, dx, dy, dz, h ? h.t : g.range || 60);
    if (!h) return;
    if (h.who) {
      const first = !seen.has(h.who);
      this.looks.blood(h, -dx, -dy, -dz, pellet ? 4 : h.head ? 16 : 8);
      seen.add(h.who);
      if (first) this.live.sound.shot(HITS, Math.floor(rnd(7, 10)), -4, h);
      h.who.take(g.damage * this.felt(h.who), { by: who, weapon: g.id, kind: 'bullet', dx, dy, part: this.partOf(h), first, head: h.head, x: h.x, y: h.y, z: h.z, strong: HEAVY.has(g.id) });
      return;
    }
    seen.add('wall');
    const metal = h.c?.kind === 'vehicles', step = this.surface(h.surf);
    this.looks.lands(h, metal ? 'SPARKS' : this.grip()?.[h.surf]?.shot || 'SPARKS', pellet);
    if (show) {
      const id = metal || step === 'metal' ? pick([4, 5, 6, 10, 11, 12]) : step === 'wood' ? pick([19, 20, 21]) : step === 'grass' || step === 'sand' ? pick([1, 2, 3]) : pick([13, 14, 15]);
      this.live.sound.shot(HITS, id, -6, h, { roll: 1.5, spread: 0.02 });
    }
    if (!metal) this.live.street?.shot(h, dx, dy, dz, pellet);
    if (metal) this.hurtCar(h.c.uid, g.damage, h, 0, pellet ? 4 / 15 : g.id === 24 || g.id === 38 ? 20 : 10);
  }
  // The wheel of a vehicle a bullet goes through before `most` m: { c, i }, or null
  wheelAt(m, dx, dy, dz, most) {
    let best = null;
    for (const c of [this.cars.on, ...this.cars.loose.values()]) {
      const d = c?.drv;
      if (!d || c.kind === 'boat') continue;
      const ox = d.x - m.x, oy = d.y - m.y, oz = d.z - m.z, a = ox * dx + oy * dy + oz * dz, long = Math.max(4, c.box.max.y - c.box.min.y);
      if (a < -long || a > most + long || ox * ox + oy * oy + oz * oz - a * a > long * long) continue;
      const e = d.m;
      d.wheels.forEach((q, i) => {
        // (a disc: where the line crosses the plane of the wheel)
        const x = ox + e[0] * q.x + e[1] * q.y + e[2] * q.at, y = oy + e[3] * q.x + e[4] * q.y + e[5] * q.at, z = oz + e[6] * q.x + e[7] * q.y + e[8] * q.at;
        const side = e[0] * dx + e[3] * dy + e[6] * dz, flat = Math.abs(side) > 0.12, t = flat ? (e[0] * x + e[3] * y + e[6] * z) / side : x * dx + y * dy + z * dz;
        if (t <= 0 || t > (best?.t ?? most) || Math.hypot(dx * t - x, dy * t - y, dz * t - z) > q.r) return;
        best = { c, i, t };
      });
    }
    return best;
  }
  // Where in the body a bullet went in: head, armR, armL, legR, legL or torso
  partOf({ who: p, head, x, y, z }) {
    if (head) return 'head';
    if (p.down || p.car) return 'torso';
    const h = p.heading, to = (x - p.x) * Math.cos(h) + (y - p.y) * Math.sin(h), up = (z - p.z) / (p.low ? 0.6 : 1), side = to > 0 ? 'R' : 'L';
    return up < 0.82 ? `leg${side}` : Math.abs(to) > 0.17 ? `arm${side}` : 'torso';
  }
  felt(p) { return p.rules?.mp || p.player ? LESS : 1; }
  surface(surf) { return this.grip()?.[surf]?.step || 'hard'; }
  sound(who, g) {
    const s = g.sounds;
    if (!s) return;
    const [l, r, tail, low, , pitch, more] = s, at = { x: who.x, y: who.y, z: who.z + 1.4 }, snd = this.live.sound;
    snd.shot(GUNS, Math.random() < 0.5 ? l : r, more, at, { roll: 1, pitch, spread: 0.03 });
    if (low >= 0) snd.shot(GUNS, low, more - 5, at, { roll: 1.2, pitch, spread: 0.02 });
    if (tail >= 0 && this.t - (this.tailAt || 0) > 0.12) { this.tailAt = this.t; snd.shot(GUNS, tail, more - 9, at, { roll: 0.6, pitch, spread: 0.02 }); }
  }
  launchSound(who) { this.gunSound(who, 68, 4, { roll: 1 }); }
  // A place turned as a direction: its Y goes along it (the effects of the weapons come out along their Y)
  along(x, y, z, dx, dy, dz, out = new THREE.Matrix4()) {
    Y.set(dx, dy, dz); X.set(dy, -dx, 0);
    if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
    X.normalize(); Z.crossVectors(X, Y);
    return out.makeBasis(X, Y, Z).setPosition(x, y, z);
  }
  // What a gun of a vehicle shows
  flash(m, dx, dy, dz) {
    this.fx.play('gunflash', [0, 0, 0], { turn: this.along(m.x, m.y, m.z, dx, dy, dz), seconds: 0.04 });
    this.fx.emit('prt_gunshell', m.x, m.y, m.z, dy, -dx, rnd(0.5, 1.5), { size: 0.25, r: 0.5, g: 0.5, b: 0.5 });
  }

  // ------------------------------------------------------------- a blow
  // k: which one of the combo c; saw: one of the many cuts of the saw that runs ahead of him.
  // It reaches who is in a ball ahead of him, at the height of the blow, and, when it is not to the head, in another one farther
  blow(who, b, c, k, target, saw = false) {
    const h = who.heading, fx = -Math.sin(h), fy = Math.cos(h), low = b.level[0] === 'G', foot = b.level[0] === 'L', near = b.near + 0.35, tries = b.level === 'H' && !saw ? [0.7] : [0.7, 0.7 + b.near * 1.5];
    let done = false;
    for (const p of this.people()) {
      if (p === who || p.away || p.car || (p.dead && !low) || (p.down && !low && p !== target)) continue;
      const x = p.x - who.x, y = p.y - who.y, d = Math.hypot(x, y);
      // (who lies there is as long as he is tall)
      const [ax, ay] = p.down ? [Math.sin(p.heading) * 0.6, -Math.cos(p.heading) * 0.6] : [0, 0];
      if (Math.abs(p.z - who.z) > 1.3 || !tries.some(t => [0, 1, -1].some(q => Math.hypot(x + ax * q - fx * t, y + ay * q - fy * t) < near))) continue;
      const damage = b.damage * this.felt(p), arm = who.weapon | 0, wounds = arm > 1 && arm < 10 || arm === 15, at = { x: p.x - x / (d || 1) * 0.2, y: p.y - y / (d || 1) * 0.2, z: p.z + (low ? 0.25 : foot ? 1.1 : 1.5) };
      const s = struckSound(arm, foot || low), heard = !saw || this.t > (p.cutAt || 0);
      if (s && heard) { p.cutAt = this.t + 0.3; this.gunSound(p, pick(s), -2); }
      const dead = p.dead, sx = -x / (d || 1), sy = -y / (d || 1);
      p.take(damage, { by: who, weapon: arm, kind: 'blow', dx: x / (d || 1), dy: y / (d || 1), lib: saw ? 'ped' : c.lib, name: saw ? 'HIT_walk' : c.hits?.[k], strong: !saw && (k === 2 || b.damage >= 20 && arm !== 9), ...at });
      // (the fists draw blood by chance: the less health he has left, the more often)
      if (wounds) this.looks.blood(at, dead ? 0 : sx * 1.5, dead ? 0 : sy * 1.5, dead ? 2 : 0, saw ? 8 : 16);
      else if (Math.random() * 100 < 100 - p.health) this.looks.blood(at, sx, sy, 0, 8);
      if (CUTS.has(arm) && !dead) this.looks.bleeds(p);
      if (arm === 9) who.cutAt = this.t;
      done = true;
    }
    if (done) return;
    // nobody there: what he hits is a vehicle or a wall
    const hit = this.trace(who.x, who.y, who.z + (low ? 0.4 : 1), fx, fy, 0, 0.7 + b.near, who, { people: false });
    if (!hit) return;
    const heard = !saw || this.t > (this.cutAt || 0);
    if (who.weapon === 9) who.cutAt = this.t;
    if (heard) this.cutAt = this.t + 0.3;
    if (hit.c?.kind === 'vehicles') {
      if (heard) this.live.sound.play('part', hit.x, hit.y, hit.z, 0.5);
      this.looks.punch(hit, who.weapon === 9);
      // (the saw takes parts off it, and hardly hurts it)
      this.hurtCar(hit.c.uid, saw ? 0.1 : b.damage * 0.8, hit, who.weapon && heard ? b.damage * 28 : 0);
    } else { if (who.weapon && heard) this.live.sound.shot(HITS, pick([13, 14, 15]), -10, hit); this.looks.punch(hit); this.live.street?.hitBy(hit, fx, fy, saw ? 0.1 : Math.min(1, b.damage / 20)); }
  }
  // What is heard and seen of a weapon while it is in the hands: the saw that turns, the gas of the flame thrower, the burning rag of a molotov
  hands() {
    for (const p of this.people()) {
      const id = p.weapon | 0, on = (id === 9 || id === 37 || id === 18) && !p.dead && !p.away && !p.car && p.arms?.id === id;
      let q = this.held.get(p);
      if (q && (!on || q.id !== id)) { if (q.flame) this.fx.stop(q.flame); this.held.delete(p); q = null; }
      if (!on) continue;
      if (!q) this.held.set(p, q = { id, off: -9, pitch: 1 });
      const at = { x: p.x, y: p.y, z: p.z + 1.2 };
      if (id === 37) { if (!this.streams.has(p)) this.live.sound.loop(`gas:${p.uid}`, GUNS, 10, -16, 1, at, 1.2); continue; }
      if (id === 18) { const gun = rigOf(p.ped)?.weapon; if (gun?.parent && q.node !== gun) { if (q.flame) this.fx.stop(q.flame); q.node = gun; q.flame = this.fx.play('molotov_flame', TORCH, { node: gun }); } continue; }
      // (the saw: louder while he strikes, lower while it cuts, and still for a moment after)
      const since = this.t - (p.cutAt ?? -9);
      q.pitch = since < 0.4 ? Math.max(0.85, q.pitch - 0.075) : Math.min(1, q.pitch + 0.015);
      if (p.fists?.on) { q.on = true; this.live.sound.loop(`saw:${p.uid}`, SAW, 0, 0, q.pitch, at, 1.25); } else {
        if (q.on) { q.on = false; q.off = this.t; }
        const t = this.t - q.off;
        if (t < 0.3) this.live.sound.loop(`saw:${p.uid}`, SAW, 0, 0, q.pitch, at, 1.25); else if (t > 1.3) { q.shut = false; this.live.sound.loop(`saw:${p.uid}`, SAW, 1, 0, 1, at, 0.667); } else if (!q.shut) { q.shut = true; this.live.sound.shot(SAW, 2, 0, at, { roll: 0.667, spread: 0 }); }
      }
    }
  }

  // ------------------------------------------------------------- the vehicles
  car(uid) { const { cars } = this; return cars.on?.uid === uid ? cars.on : cars.loose.get(uid) || null; }
  // push: how hard it was struck (0: nothing bends); kick: how much a bullet moves it
  hurtCar(uid, n, at, push = 0, kick = 0) {
    const fx = this.live.carFx, go = (c) => {
      if (!c || !c.node.parent) return;
      const w = fx.wear(c);
      fx.hurt(c, w, n);
      if (c !== this.cars.on && !c.pilot) c.rest = Math.max(c.rest || 0, 0.6);
      if (kick && c.drv && at?.nx !== undefined) { const v = kick * Math.min(1, c.drv.mass / 1000) / c.drv.mass * 50; c.drv.vx -= at.nx * v; c.drv.vy -= at.ny * v; c.drv.awake = 0; }
      if (push && c.kind === 'car' && !fx.safe?.(c)) fx.break(c, w, at, push);
      else if (at && c.kind === 'car' && !fx.safe?.(c) && Math.random() < 0.1) fx.break(c, w, at, c.drv.mass * 0.05);
    };
    const c = this.car(uid);
    if (c) { go(c); return; }
    const rec = this.cars.list().find(r => r.uid === uid);
    if (rec) this.cars.ready(rec).then(go);
  }
  // The people in the way of a vehicle that goes
  runOver(dt) {
    const all = this.people();
    for (const c of [this.cars.on, ...this.cars.loose.values()]) {
      const d = c?.drv;
      if (!d || d.speed < 0.3 || !(c === this.cars.on || c.rest > 0 || c.pilot)) continue;
      const { min, max } = c.box;
      for (const p of all) {
        if (p.dead || p.away || p.car || p.down || (p.bumpedAt || 0) > this.t) continue;
        const x = p.x - d.x, y = p.y - d.y;
        if (Math.hypot(x, y) > max.y + 2 || Math.abs(p.z + 0.9 - d.z) > 2.4) continue;
        const m = d.m, lx = x * m[0] + y * m[3], ly = x * m[1] + y * m[4];
        if (Math.abs(lx) > max.x + 0.3 || ly > max.y + 0.35 || ly < min.y - 0.3) continue;
        // (only the ones it goes towards)
        if (x * d.vx + y * d.vy < 0) continue;
        const v = d.speed, s = Math.hypot(d.vx, d.vy) || 1, tough = p.player || p.rules?.mp;
        if (v < (tough ? RUN_DOWN : RUN_OVER) || p.proof) {
          // (out of its way: ahead of it and little by little to the side, or straight to the nearer side; who nothing hurts too)
          if (p.player) continue;
          const ahead = d.vx * m[1] + d.vy * m[4] >= 0, side = max.x + 0.3 - Math.abs(lx), front = ahead ? max.y + 0.35 - ly : ly - min.y + 0.3, k = Math.min(side, front, v * dt * 1.5 + 0.02), a = side < front ? 0 : 1, w = side < front ? Math.sign(lx) || 1 : ahead ? 1 : -1;
          const aside = a ? (Math.sign(lx) || 1) * v * dt * 0.3 : 0;
          p.x += m[a] * w * k + m[0] * aside; p.y += m[3 + a] * w * k + m[3] * aside; p.k = null; p.moved = true;
          continue;
        }
        p.bumpedAt = this.t + 1.2;
        this.live.sound.play('part', p.x, p.y, p.z + 1, Math.min(1, v / 20));
        p.take(tough ? c.kind === 'train' ? TRAIN_HURTS : HIT_HURTS : v > RUN_DEAD ? 1000 : HIT_HURTS, { by: c.pilot || (c === this.cars.on ? this.me : null), kind: 'car', dx: d.vx / s, dy: d.vy / s, strong: true, vx: d.vx * 0.75, vy: d.vy * 0.75, vz: Math.min(6, 1 + v * 0.16) });
      }
    }
  }

  // ------------------------------------------------------------- what flies
  // Something of what flies, and the model of it as soon as it is read
  sends(one) {
    if (this.flying.length >= FLYING) return null;
    this.flying.push(one);
    const model = MODEL[one.kind], { models } = app.editor;
    models.getModel(model).then((ok) => {
      const n = ok && !one.over && !this.gone && models.instantiate(model);
      if (!n) return;
      one.node = new THREE.Group(); one.node.add(n);
      one.node.traverse(o => { o.userData.noPick = true; o.raycast = () => { }; });
      one.node.userData.inGame = true;
      one.node.rotation.set(0, 0, one.turn || 0);
      app.vp.scene.add(one.node);
    }).catch(() => { });
    return one;
  }
  // A grenade, the gas, a molotov or a satchel leaves his hand, ahead of him and upwards. strong: 0 to 1, how long he held it
  throwIt(who, kind, from, strong = 1) {
    const h = who.heading, fx = -Math.sin(h), fy = Math.cos(h), v = kind === 39 ? (7.5 + 11 * strong) / 2 : Math.max(kind === 18 ? 10 : 0, 7.5 + 11 * strong), up = v * (kind === 18 ? 0.4 + 0.2 * strong : 0.4 * (1 + strong));
    let x = from.x, y = from.y, z = from.z;
    // (never from behind him, nor from the other side of a wall)
    const ahead = (x - who.x) * fx + (y - who.y) * fy;
    if (ahead < 0.3) { x += fx * (0.3 - ahead); y += fy * (0.3 - ahead); }
    if (this.through(who, V.set(x, y, z))) { x = who.x - fx * 0.2; y = who.y - fy * 0.2; }
    const one = this.sends({ kind, who, x, y, z, t: 0, vx: fx * v, vy: fy * v, vz: up, node: null, turn: h, rolls: 0 });
    if (!one) return;
    if (kind === 17) one.fx = this.fx.play(this.fx.has('teargasAD') ? 'teargasAD' : 'teargas', one.fxAt = [x, y, z]);
    if (kind === 18) one.fx = this.fx.play('molotov_flame', one.fxAt = [x, y, z + 0.1]);
  }
  // A rocket. heat: it follows the vehicle to, when there is one
  launch(who, from, dir, heat = false, to = null) {
    const v = heat ? HEAT : ROCKET;
    return this.sends({ kind: heat ? 'heat' : 'rocket', rocket: true, who, x: from.x, y: from.y, z: from.z, t: 0, to, node: null, vx: dir[0] * v, vy: dir[1] * v, vz: dir[2] * v, smoke: 0 });
  }
  // The nearest vehicle in front of who holds the launcher that looks for them
  heatOf(m, dx, dy, dz) {
    let best = null, near = 0.94;
    for (const r of this.cars.list()) {
      const p = r.node.position, x = p.x - m.x, y = p.y - m.y, z = p.z - m.z, l = Math.hypot(x, y, z);
      if (l < 4 || l > 160 || r.uid === this.cars.on?.uid) continue;
      const k = (x * dx + y * dy + z * dz) / l;
      if (k > near) { near = k; best = r; }
    }
    return best;
  }
  tickFlying(dt) {
    for (const f of this.flying) {
      f.t += dt;
      if (f.still) { if (f.on?.parent) { V.copy(f.at).applyMatrix4(f.on.matrixWorld); f.x = V.x; f.y = V.y; f.z = V.z; } } else {
        if (f.rocket) {
          const v = Math.hypot(f.vx, f.vy, f.vz) || 1, to = (v + dt * ROCKET) / v;
          if (f.to?.node.parent) {
            const p = f.to.node.position, x = p.x - f.x, y = p.y - f.y, z = p.z - f.z, l = Math.hypot(x, y, z) || 1, k = 1 - Math.exp(-dt * 3.2);
            f.vx += (x / l * v - f.vx) * k; f.vy += (y / l * v - f.vy) * k; f.vz += (z / l * v - f.vz) * k;
          }
          f.vx *= to; f.vy *= to; f.vz *= to;
          for (f.smoke += dt * 45; f.smoke >= 1; f.smoke--) this.fx.emit('prt_smokeii_3_expand', f.x - f.vx * dt * Math.random(), f.y - f.vy * dt * Math.random(), f.z - f.vz * dt * Math.random(), rnd(-0.3, 0.3), rnd(-0.3, 0.3), rnd(0, 0.4), { r: 0.9, g: 0.9, b: 0.9, a: 0.5, size: 0.35, life: 0.6 });
          this.live.sound.loop('fly:rocket', GUNS, 10, -6, 1.2, f, 2);
        } else f.vz -= (f.wet ? 3 : FALLS) * dt;
        if (f.wet) { const k = Math.exp(-dt * 2); f.vx *= k; f.vy *= k; f.vz *= k; }
        this.goes(f, dt);
        const w = this.water?.(f.x, f.y, f.z + 1), under = w !== null && w !== undefined && f.z < w;
        if (under && !f.wet && !f.rocket) { f.wet = true; f.vx *= 0.3; f.vy *= 0.3; f.vz *= 0.3; this.live.sound.play('splash', f.x, f.y, w, 0.2); this.looks.splash(f.x, f.y, w); if (f.fx) { this.fx.stop(f.fx); f.fx = null; } }
      }
      if (f.fx) { f.fxAt[0] = f.x; f.fxAt[1] = f.y; f.fxAt[2] = f.z + (f.kind === 18 ? 0.1 : 0); }
      if (f.node) {
        f.node.position.set(f.x, f.y, f.z);
        // (it flies as it left the hand, and turns over only while it rolls)
        if (f.rocket) f.node.setRotationFromMatrix(this.along(0, 0, 0, ...this.unit(f), M)); else if (f.rolls && !f.still) f.node.rotateX(-f.rolls * dt);
        f.node.updateMatrixWorld(true);
      }
      if (f.kind === 17 && f.t > GAS.from && !f.wet && Math.random() < GAS.often * dt) this.gas(f);
      if (f.t >= FUSE[f.kind] && !f.over) this.burst(f);
    }
    if (this.flying.some(f => f.over)) this.flying = this.flying.filter(f => !f.over);
  }
  // One step of its way, and what it does when it touches something
  goes(f, dt) {
    const v = Math.hypot(f.vx, f.vy, f.vz), fat = f.rocket ? 0.1 : LIES, h = v > 0.02 ? this.trace(f.x, f.y, f.z, f.vx / v, f.vy / v, f.vz / v, v * dt + fat, f.t < 0.35 || f.rocket ? f.who : null) : null;
    if (!h || (h.who && h.who === f.who)) { f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; return; }
    const nx = h.nx ?? -f.vx / v, ny = h.ny ?? -f.vy / v, nz = h.nz ?? (h.who ? 0 : 1);
    if (f.rocket || (f.kind === 18 && Math.hypot(f.x - f.who.x, f.y - f.who.y, f.z - f.who.z - 1) > NEAR_HIM)) { f.x = h.x + nx * 0.1; f.y = h.y + ny * 0.1; f.z = h.z + nz * 0.1; this.burst(f); return; }
    if (f.kind === 39) {
      // (a satchel stays on whatever it touches, and goes with it)
      const on = h.who ? h.who.node : h.c?.node || null;
      const off = nz > 0.5 ? LIES : 0.06;
      f.still = true; f.x = h.x + nx * off; f.y = h.y + ny * off; f.z = h.z + nz * off;
      if (on) { f.on = on; on.updateWorldMatrix(true, false); f.at = new THREE.Vector3(f.x, f.y, f.z).applyMatrix4(INV.copy(on.matrixWorld).invert()); }
      return;
    }
    // (it bounces with a part of its speed, and hardly goes on along what it touched)
    const into = f.vx * nx + f.vy * ny + f.vz * nz, sx = f.vx - into * nx, sy = f.vy - into * ny, sz = f.vz - into * nz, side = Math.hypot(sx, sy, sz), left = side > 0.01 ? Math.min(1, ROLLS / side) : 0;
    const back = Math.abs(into) < CALM ? 0.03 : BOUNCE[f.kind];
    if (v > CALM && !f.wet) {
      this.live.sound.play('scrape', f.x, f.y, f.z, 0.2);
      const step = this.surface(h.surf);
      if (!h.who && (step === 'hard' || step === 'metal')) for (let i = 0; i < 8; i++) this.fx.emit('prt_spark_2', h.x, h.y, h.z, sx * 0.25 + rnd(-0.1, 0.1), sy * 0.25 + rnd(-0.1, 0.1), rnd(0.1, 0.3), { size: 1, life: 0.8 });
    }
    f.vx = sx * left - into * back * nx; f.vy = sy * left - into * back * ny; f.vz = sz * left - into * back * nz;
    if (side > 1 && nz > 0.5) f.rolls = 0.6 + side * 0.084;
    f.x = h.x + nx * fat; f.y = h.y + ny * fat; f.z = h.z + nz * fat;
  }
  unit(f) { const l = Math.hypot(f.vx, f.vy, f.vz) || 1; return [f.vx / l, f.vy / l, f.vz / l]; }
  burst(f) {
    f.over = true;
    f.node?.removeFromParent();
    if (f.fx) { this.fx.stop(f.fx); f.fx = null; }
    if (f.kind === 17 || f.kind === 'flare') return;
    if (f.kind !== 18) { this.boom(f.x, f.y, f.z, f.who, f.rocket ? 'rocket' : 'grenade'); return; }
    this.live.sound.play('glass', f.x, f.y, f.z, 0.8);
    if (f.wet) return;
    const g = this.live.floor(f.x, f.y, f.z, 1.5, 4)?.z ?? f.z;
    this.fx.play('explosion_molotov', [f.x, f.y, g + 0.1]);
    this.live.carFx.scar?.(f.x, f.y, g);
    this.fires.push({ x: f.x, y: f.y, z: g, wide: MOLOTOV.wide, own: MOLOTOV.own, by: f.who, until: this.t + MOLOTOV.lasts, fx: [], at: 0 });
    this.scatter(f.x, f.y, g, f.who, 1);
  }
  // The fires around what blew up, up to three
  scatter(x, y, z, by, least = 0) { for (let n = Math.floor(rnd(least, 4)), i = 0; i < n; i++) { const far = i || !least ? SMALL.far : 0; this.burn(x + rnd(-far, far), y + rnd(-far, far), z, by, { more: MORE.times }); } }
  // The satchels of somebody, all at once
  detonate(who) { const mine = this.flying.filter(f => f.kind === 39 && f.who === who); this.gunSound(who, 49, -2); for (const f of mine) this.burst(f); return mine.length; }
  // kind: of what (ui/walkCarFx.js)
  boom(x, y, z, by = null, kind = 'grenade') { this.by = by; this.live.carFx.blast(x, y, z, { kind }); this.by = null; if (kind === 'rocket') this.scatter(x, y, z, by); }
  // (ui/walkCarFx.js hurts the player and the vehicles)
  blastPeople(x, y, z, by, wide) {
    for (const p of this.people()) {
      if (p.away || p.dead) continue;
      const dx = p.x - x, dy = p.y - y, l = Math.hypot(dx, dy, p.z + 0.9 - z);
      if (l > wide) continue;
      const k = blastAt(l, wide), d = Math.hypot(dx, dy) || 1, go = { vx: dx / d * k * THROWS[0], vy: dy / d * k * THROWS[0], vz: k * THROWS[1] };
      if (p.player) { if (!p.car) p.thrown(go.vx, go.vy, go.vz); continue; }
      p.take((p.rules?.mp ? BLAST_HURTS : FOLK_HURTS) * k, { by, kind: 'blast', dx: dx / d, dy: dy / d, strong: true, ...go });
    }
  }

  // ------------------------------------------------------------- the fire, the gas and what comes out in a stream
  // A fire on the ground there. more: how many times it lights another one near it
  burn(x, y, z, by, { lasts = rnd(...SMALL.lasts), more = 0 } = {}) {
    const g = this.live.floor(x, y, z, 1.5, 4)?.z, w = this.water?.(x, y, z + 1);
    if (g === undefined || g === null || (w !== null && w !== undefined && g < w)) return;
    if (this.fires.length >= FIRES) this.quench(this.fires.shift());
    this.fires.push({ x, y, z: g, wide: SMALL.wide, by, from: this.t, until: this.t + lasts, most: rnd(...SMALL.most), size: '', fx: [], at: 0, more, moreAt: this.t + Math.min(lasts, rnd(...MORE.after)) });
  }
  quench(f) { f.until = this.t; for (const o of f.fx) this.fx.stop(o); }
  // Everybody near the canister coughs, but who threw it (and the characters of a mission of the game, who never do)
  gas(f) { for (const p of this.people()) if (p !== f.who && (p.player || p.rules?.mp) && !p.dead && !p.away && !p.car && !(p.burning > 0) && Math.abs(p.x - f.x) < GAS.wide && Math.abs(p.y - f.y) < GAS.wide && Math.abs(p.z + 1 - f.z) < GAS.high) p.cough(f.who, 1); }
  tickAreas(dt) {
    this.fires.forEach((f, i) => {
      if (f.most) {
        // (it grows, and lights another one)
        const strong = Math.min(f.most, SMALL.from + (this.t - f.from) * SMALL.grows), size = strong > 2 ? 'fire_large' : strong > 1 ? 'fire_med' : 'fire';
        if (size !== f.size) { for (const o of f.fx) this.fx.stop(o); f.size = size; f.wide = SMALL.wide * Math.max(1, strong * 0.8); f.fx = [this.fx.play(size, [f.x, f.y, f.z + 0.05], { seconds: f.until - this.t })]; }
        if (f.more > 0 && this.t >= f.moreAt) { const more = f.more - 1; f.more = 0; if (this.t < f.until) this.burn(f.x + rnd(-1, 1) * MORE.far * 0.7, f.y + rnd(-1, 1) * MORE.far * 0.7, f.z, f.by, { lasts: rnd(...MORE.lasts), more }); }
      }
      if (f.fx.length) this.live.sound.loop(`burn:${i}`, 52, 0, -6, 1, f, 3);
      if (this.t < f.at) return;
      f.at = this.t + 0.2;
      for (const p of this.people()) if (!p.dead && !p.away && !p.car && Math.hypot(p.x - f.x, p.y - f.y) < (f.own && p === f.by ? f.own : f.wide) && Math.abs(p.z - f.z) < 2.5) p.alight(f.by);
      for (const c of [this.cars.on, ...this.cars.loose.values()]) if (c && Math.hypot(c.drv.x - f.x, c.drv.y - f.y) < f.wide + 1.2 && Math.abs(c.drv.z - f.z) < 2) this.live.carFx.hurt(c, this.live.carFx.wear(c), LIT.hurts * 0.2);
    });
    if (this.fires.some(f => this.t >= f.until)) this.fires = this.fires.filter(f => this.t < f.until);
    // the vehicles the flames came to
    for (const [uid, l] of this.lit) {
      const c = this.car(uid);
      if (this.t > l.until || !c || c.wear?.wreck) { this.fx.stop(l.fx); this.lit.delete(uid); continue; }
      this.live.carFx.hurt(c, this.live.carFx.wear(c), LIT.hurts * dt);
    }
  }
  light(uid) {
    const l = this.lit.get(uid);
    if (l) { l.until = this.t + LIT.lasts; return; }
    const go = (c) => { if (c?.node.parent && !this.live.carFx.wear(c).wreck && !this.lit.has(uid)) this.lit.set(uid, { until: this.t + LIT.lasts, fx: this.fx.play('fire_large', [0, c.box.max.y * 0.5, c.box.max.z * 0.4], { node: c.node, seconds: LIT.lasts + 4 }) }); };
    const c = this.car(uid), rec = !c && this.cars.list().find(r => r.uid === uid);
    if (c) go(c); else if (rec) this.cars.ready(rec).then(go);
  }
  // The flame thrower, the extinguisher and the spray can: called in every frame the trigger is held
  stream(who, g, m, dx, dy, dz) {
    const name = g.id === 37 ? 'flamethrower' : g.id === 42 ? 'extinguisher' : 'spraycan';
    let s = this.streams.get(who);
    if (!s || s.name !== name || s.over) { this.stop(who); s = { name, id: g.id, turn: new THREE.Matrix4(), one: null, next: 0, drops: [] }; this.along(m.x, m.y, m.z, dx, dy, dz, s.turn); s.one = this.fx.play(name, [0, 0, 0], { turn: s.turn }); if (s.one) s.one.fx.held = 1; this.streams.set(who, s); }
    s.until = this.t + 0.12; s.from = m; s.dir = [dx, dy, dz];
    this.along(m.x, m.y, m.z, dx, dy, dz, s.turn);
    if (this.t < s.next) return;
    s.next = this.t + 1 / DROPS;
    // (what comes out flies ahead for a second, as far as the first wall)
    const j = JET[g.id] || JET[42], v = j.v, far = j.slow < 1 ? v / 50 / (1 - j.slow) * (1 - j.slow ** 50) : v, h = this.trace(m.x, m.y, m.z, dx, dy, dz, far, who, { people: false });
    s.drops.push({ x: m.x, y: m.y, z: m.z, vx: dx * v, vy: dy * v, vz: dz * v, t: 0, gone: 0, end: h ? h.t : far, hit: h, met: new Set(), slow: j.slow, near: j.near });
  }
  tickStream(who, s, dt) {
    const c = s.id === 37 ? [this.cars.on, ...this.cars.loose.values()] : null;
    for (const d of s.drops) {
      const k = d.slow ** (dt * 50), v = Math.hypot(d.vx, d.vy, d.vz);
      d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vx *= k; d.vy *= k; d.vz *= k; d.gone += v * dt;
      if (d.t > 1 || d.gone >= d.end) { d.over = true; this.lands(who, s, d); }
      for (const p of this.people()) {
        if (p === who || p.dead || p.away || p.car || d.met.has(p) || Math.hypot(p.x - d.x, p.y - d.y) > d.near || d.z < p.z - 0.5 || d.z > p.z + 2.4) continue;
        d.met.add(p);
        if (s.id === 37) p.alight(who, true); else { p.out?.(); p.cough(who, 1); }
      }
      if (s.id === 37) {
        if (Math.random() < 0.25) for (const one of c) if (one && one !== this.cars.on && Math.hypot(one.drv.x - d.x, one.drv.y - d.y, one.drv.z - d.z) < LIT.near) this.light(one.uid);
        // (some of it falls and burns on the ground)
        if (d.gone > FELL.from && this.t >= (s.fellAt ??= this.t + 0.1)) { s.fellAt = this.t + rnd(0.5, 1.5) / FELL.often; this.burn(d.x, d.y, d.z, who, { lasts: FELL.lasts }); }
      } else if (s.id === 42) for (const f of this.fires) if (this.t < f.until && Math.hypot(f.x - d.x, f.y - d.y) < 2 && Math.abs(f.z - d.z) < 2.5) this.quench(f);
    }
    if (s.drops.some(d => d.over)) s.drops = s.drops.filter(d => !d.over);
  }
  // A drop of it that met a wall or a vehicle
  lands(who, s, d) {
    const h = d.gone >= d.end ? d.hit : null;
    if (!h) return;
    if (h.c?.kind !== 'vehicles') { if (s.id === 37 && h.nz > 0.5 && d.gone > 1 && this.t >= (s.fellAt || 0)) { s.fellAt = this.t + rnd(0.5, 1.5) / FELL.often; this.burn(h.x, h.y, h.z, who, { lasts: FELL.lasts }); } return; }
    if (s.id === 37) { this.light(h.c.uid); return; }
    if (s.id !== 42) return;
    this.douse(h.c.uid);
  }
  // The fire of a vehicle goes out
  douse(uid) {
    const c = this.car(uid), w = c && this.live.carFx.wear(c), l = this.lit.get(uid);
    if (l) { this.fx.stop(l.fx); this.lit.delete(uid); }
    if (w && !w.wreck && w.health < 260) { w.health = 300; w.burn = 0; if (w.fire) { this.fx.stop(w.fire); w.fire = null; } }
  }
  quiet(who) { this.stop(who); }
  // (what already came out flies on)
  stop(who) { const s = this.streams.get(who); if (s) { this.fx.stop(s.one); s.one = null; s.over = true; if (!s.drops.length) this.streams.delete(who); } }

  tick(dt) {
    this.t += dt;
    this.looks.tick(dt);
    if (this.flying.length) this.tickFlying(dt);
    if (this.fires.length || this.lit.size) this.tickAreas(dt);
    this.hands();
    for (const [who, s] of this.streams) {
      if (!s.over && (this.t > s.until || who.dead)) { this.fx.stop(s.one); s.one = null; s.over = true; }
      if (!s.over || (s.id === 41 && this.t < s.until + 0.2)) this.live.sound.loop(`stream:${who.uid}`, GUNS, s.id === 37 ? 10 : s.id === 42 ? 9 : 28, -8, 1, s.from, 1.6);
      this.tickStream(who, s, dt);
      if (s.over && !s.drops.length && this.t > s.until + 0.2) this.streams.delete(who);
    }
    this.runOver(dt);
  }
  // What flew, the fires and the gas are gone (the end of the test)
  dispose() {
    this.gone = true;
    this.looks.dispose();
    for (const f of this.flying) { f.over = true; f.node?.removeFromParent(); }
    this.flying.length = this.fires.length = 0;
    this.streams.clear(); this.lit.clear(); this.held.clear();
  }
}
