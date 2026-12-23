// SPDX-License-Identifier: MPL-2.0
// One person of the project in "Test in editor" (an actor, a NPC of open.mp, a character of Singleplayer): where he is, how he walks, sits in a vehicle, is
// hurt, falls, dies and comes back, with the animations of the game. What he wants to do is in ui/walkBrain.js (open.mp) and ui/walkRoles.js (Singleplayer),
// his weapons in ui/walkArms.js.
import * as THREE from 'three';
import { app } from './common.js';
import { Walker, LIMITS } from '../world/walker.js';
import { COP, deathOf, FACE_DOWN, FALL_PUSH, hurtFrom, LAYS, shotFelt, SKIDS } from '../world/combat.js';
import { pedBone, pedCalm, pedFlinch, pedPlay, pedMove, moveAction, cycleSpeed, rigOf } from '../world/pedAnim.js';
import { seatOf } from '../editor/npcOverlay.js';
import { MOVE_MPS } from '../editor/ompNpc.js';
import { ridePose } from './walkRider.js';
import { Arms, Fists } from './walkArms.js';
import { WayAround } from '../world/wayAround.js';

const NEAR = 75;                        // m from the player: the ones farther away go straight over the ground, without the walls (cheap, and nobody sees it)
const POOLS = 2.7, POOL_GROWS = 5, POOL_LIFE = 45;    // s after he dies his blood is seen on the ground, until it is whole, and until it is gone
const LIES = 1.6, UP = 1.37;            // s on the ground after a fall, and getting up
const STUN = 0.5, CWR = 0.42;            // s a blow stops him, and one turn of the coughing
// The weapons of each level of skill of SetPlayerSkillLevel (the Tec-9 goes with the Micro SMG), and the skins of the policemen of the game
const CLASSES = [22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 34], POLICE = new Set([280, 281, 282, 283, 284, 285, 286, 287, 288]);
const BURNS = 7;                        // s he burns after the last flame that touched him
const SKILL = 500;                      // how well the characters of the game handle every weapon (the middle one of the three levels)
const PAST = 1.3;                       // how much to the side he goes past a post, for each metre ahead
const STEP = 1.85;                      // m/s of the steps of who aims, at the pace of their animation
const V = new THREE.Vector3(), Q = new THREE.Quaternion();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), rnd = (a, b) => a + Math.random() * (b - a);

export class Person {
  // crowd: ui/walkNpcs.js; a: the actor of the project; node: the one of the map
  constructor(crowd, a, node) {
    Object.assign(this, { crowd, a, node, ped: node, uid: a.uid, rules: { mp: !crowd.sp }, dead: false, down: false, away: false, car: null, seat: 0, anim: '', k: null });
    const n = a.npc, sp = crowd.sp;
    this.n = n || null;
    this.role = sp ? a.role || 'neutral' : n ? 'npc' : 'actor';
    this.full = Math.max(1, +a.health || 100); this.mult = n?.dmgMult || 1;
    this.proof = a.invulnerable !== false && a.invulnerable !== 0;
    this.home = { x: node.position.x, y: node.position.y, z: node.position.z, rz: node.rotation.z };
    this.wait = sp ? +a.respawn || 0 : n ? +n.respawn || 0 : 0;                     // s until he comes back (0: he stays dead)
    this.name = n?.name || a.name || a.comment || '';
    this.voice = WOMEN.has(a.skin ?? a.model) ? 'female' : 'male';
    // (the speed of the running of a character of Singleplayer; the ones of open.mp go at the speeds of its NPCs)
    const f = sp ? Math.max(1, (+a.speedPct || 100) / 100) : 1;
    this.L = sp ? { ...LIMITS, walk: LIMITS.walk * f, run: LIMITS.run * f, sprint: LIMITS.sprint * f } : { ...LIMITS, walk: MOVE_MPS.walk, run: MOVE_MPS.jog, sprint: MOVE_MPS.sprint };
    this.arms = new Arms(this, crowd.shots); this.fists = new Fists(this, crowd.shots);
    this.reborn();
  }
  // As he was at the start of the test
  reborn() {
    const { home: h, a, n } = this, sp = this.crowd.sp;
    Object.assign(this, { x: h.x, y: h.y, z: h.z - 1, heading: h.rz, health: this.full, armour: n?.armour || 0, near: null, detour: null, dead: false, down: false, fall: null, stunFor: 0, burning: 0, chokes: 0, speed: 0, anim: '', moved: true, fresh: true, strays: false, post: null });
    if (sp) this.give(a.weapon | 0, a.ammoInfinite === false ? Math.max(1, a.ammo | 0 || 100) : Infinity);
    else if (n) {
      this.give(n.weapon | 0, n.infiniteAmmo ? Infinity : n.ammo | 0, {
        clip: n.clip, size: n.clipSize, every: n.shootTime > 0 ? n.shootTime / 1000 : 0, loads: n.reload === false ? false : n.reloadTime > 0 ? n.reloadTime / 1000 : 0,
      });
      this.fists.style = n.fightStyle || 4;
    }
    this.k = null;
  }
  // How well he uses a weapon: as the project says, a policeman of the game with his pistol in both hands, else as anybody of that mode
  skillOf(id) {
    if (this.crowd.sp) return id === 22 && POLICE.has((this.skin ?? this.a.skin ?? this.a.model) | 0) ? COP : SKILL;
    const skill = this.n?.skills?.[CLASSES.indexOf(id === 32 ? 28 : id)];
    return skill >= 0 ? skill : 999;
  }
  give(id, ammo, more = (id | 0) === this.weapon && this.arms.more || {}) {
    this.weapon = id | 0;
    this.arms.drop();
    this.arms.hold(this.weapon, ammo, this.skillOf(this.weapon), more);
    const rig = rigOf(this.ped);
    rig?.setWeapon(this.weapon); rig?.setTwin(this.arms.gun?.twin);
    this.anim = '';
  }
  get now() { return this.crowd.now(); }
  far(p) { return Math.hypot(p.x - this.x, p.y - this.y, (p.z - this.z) * 0.7); }
  face(x, y, dt = 1, speed = 9) {
    const to = Math.atan2(-(x - this.x), y - this.y), d = wrap(to - this.heading), s = speed * dt;
    this.heading += Math.max(-s, Math.min(s, d));
    this.moved = true;
    return Math.abs(d) < 0.35;
  }

  // ------------------------------------------------------------- how he goes
  // Towards a place, on foot, with the walls and the ground of the game; true when he is there. pace: walk | run | sprint
  go(dt, x, y, pace = 'run', stop = 0.35) {
    const dx = x - this.x, dy = y - this.y, l = Math.hypot(dx, dy);
    if (l <= stop) { this.stand(dt); return true; }
    if (!this.crowd.close(this, NEAR)) { this.glide(dt, { x, y, z: null }, this.L[pace]); return false; }
    const k = this.feet(), to = this.ahead(x, y);
    if (!to) { this.stand(dt); return false; }                                  // (he looks for the way)
    const tx = to.x - this.x, ty = to.y - this.y, tl = Math.hypot(tx, ty) || 1, s = this.past(dt, k, tx / tl, ty / tl, pace) * PAST, l1 = Math.hypot(1, s) * tl;
    k.update(dt, { dx: (tx - ty * s) / l1, dy: (ty + tx * s) / l1, pace, jump: this.leap });
    this.leap = false;
    // (against something: he jumps it once when it is low, looks for the way round it, and with none goes through it, as the server moves him)
    const n = this.nears(to), at = Math.hypot(to.x - k.x, to.y - k.y);
    if (at < n.least - 0.15) { n.least = at; n.for = 0; if (n.from - at > 1.2) { n.leapt = false; n.from = at; } } else if (!k.climb && !(n.follows && ((k.x - this.x) * tx + (k.y - this.y) * ty) / tl > this.L[pace] * dt * 0.3)) n.for += dt;      // (who he goes after may be faster: he is stuck when he does not move)
    this.stuck = n.for;
    if (n.for > 0.5 && !n.leapt && k.mode === 'ground') { n.leapt = true; this.leap = !this.aiming && this.jumps(k, tx / tl, ty / tl); }
    if (n.for > 1.3 && !this.detour && k.mode === 'ground') this.detour = { x, y, way: new WayAround(this.crowd.col, { x: k.x, y: k.y, z: k.z }, { x, y }) };
    else if (n.for > 2.6 && k.mode !== 'climb') { n.for = 0; this.detour = null; const m = Math.min(at, 1.5); k.place(k.x + (to.x - k.x) / at * m, k.y + (to.y - k.y) / at * m, k.z + 0.3, k.heading); k.mode = 'ground'; }
    if (k.z < -90) k.place(this.home.x, this.home.y, this.home.z - 1, this.home.rz);
    Object.assign(this, { x: k.x, y: k.y, z: k.z, heading: k.heading, speed: k.speed, moved: true });
    this.stride(k.speed, k.mode);
    return false;
  }
  // A post, a tree or another narrow thing right in front of him: he goes past it by a free side, as in the game. 1: his left, -1: his right, 0: straight on
  past(dt, k, dx, dy, pace) {
    const { now } = this, on = this.side;
    if (on && (on.left -= dt * this.L[pace]) > 0) return on.s;
    this.side = null;
    if (!(this.stuck > 0.15) || k.mode !== 'ground' || now < (this.sideAt || 0)) return 0;
    this.sideAt = now + 0.5;
    const { col } = this.crowd, free = (s) => {
      const x = k.x - dy * s * 0.7, y = k.y + dx * s * 0.7;
      return [0.4, 1.1].every(up => !col.ray(k.x, k.y, k.z + up, -dy * s, dx * s, 0, 0.95) && !col.ray(x, y, k.z + up, dx, dy, 0, 1.4)) && !!this.crowd.floor(x, y, k.z, 1, 1);
    };
    const s = [1, -1].find(free);
    if (s) this.side = { s, left: 0.95 };
    return s || 0;
  }
  // Whether what stops him can be jumped, as in the game: nothing at the height of his chest, and ground behind it
  jumps(k, dx, dy) {
    const { col } = this.crowd, clear = (up, far) => !col.ray(k.x, k.y, k.z + up, dx, dy, 0, far);
    if (clear(0.4, 1.1) || !clear(1.15, 1.6)) return false;
    const g = this.crowd.floor(k.x + dx * 3, k.y + dy * 3, k.z, 1, 2);
    return !!g;
  }
  // Where he goes now on his way to a place: the next point of the way round something, or the place itself; null while he looks for that way
  ahead(x, y) {
    const d = this.detour;
    if (!d) return { x, y };
    if (Math.hypot(d.x - x, d.y - y) > 4) { this.detour = null; return { x, y }; }
    if (!d.way.done && !d.way.step()) return null;
    const path = d.way.path || [];
    while (path.length && Math.hypot(path[0].x - this.x, path[0].y - this.y) < 0.3) path.shift();
    if (path.length) return path[0];
    if (d.way.path) this.detour = null;                                         // (with no way round, it is kept: he does not look again)
    return { x, y };
  }
  // How near he got to where he goes, and for how long he has not got nearer
  nears(to) {
    const n = this.near;
    if (n && Math.hypot(n.x - to.x, n.y - to.y) < 0.5) return n;
    const at = Math.hypot(to.x - this.x, to.y - this.y);
    const same = n && Math.hypot(n.x - to.x, n.y - to.y) < 3;                    // (who he goes after walks)
    return (this.near = { x: to.x, y: to.y, least: at, from: at, for: same ? n.for : 0, leapt: same && n.leapt, follows: !!same });
  }
  // Back to his place on foot when something took him away from it (farther than near), turned as he was put there and with his animation again. True when he is there
  settle(dt, pace = 'walk', near = 0.5) {
    const h = this.post || this.home, l = Math.hypot(h.x - this.x, h.y - this.y);
    if (!this.strays && l < near) return true;
    this.strays = true;
    if (l > 0.3) { this.go(dt, h.x, h.y, pace, 0.25); return false; }
    this.stand(dt);
    const d = wrap(h.rz - this.heading), s = 5 * dt;
    this.heading += Math.max(-s, Math.min(s, d)); this.moved = true;
    if (Math.abs(d) > s) return false;
    this.strays = false; this.fresh = true; this.anim = '';
    this.stand(0);
    return true;
  }
  // Straight to a place of a route ({ x, y, z: of the middle of a person, or null }), over the ground; true when he is there
  glide(dt, p, mps) {
    const dx = p.x - this.x, dy = p.y - this.y, l = Math.hypot(dx, dy), step = mps * dt;
    this.k = null;
    if (l > 0.02) { const to = Math.atan2(-dx, dy); this.heading += wrap(to - this.heading) * Math.min(1, dt * 10); }
    const u = l > step ? step / l : 1;
    this.x += dx * u; this.y += dy * u;
    if (p.z !== null && p.z !== undefined) this.z += (p.z - 1 - this.z) * u;
    this.speed = mps; this.moved = true;
    this.ground(p.z === null || p.z === undefined);
    this.stride(mps, 'ground');
    return l <= step + 0.02;
  }
  // His feet on what is under them (near the player; looked at a few times a second)
  ground(always = false) {
    const c = this.crowd;
    if (!c.close(this, always ? 140 : NEAR) || this.now < (this.groundAt || 0)) { if (this.level !== undefined && this.now < this.groundAt + 1) this.z += (this.level - this.z) * 0.3; return; }
    this.groundAt = this.now + 0.12;
    const g = c.floor(this.x, this.y, this.z, 0.9, 2.5);
    this.level = g ? g.z : undefined;
    if (g) this.z += (g.z - this.z) * 0.5;
  }
  feet() {
    if (!this.k) { this.k = new Walker(this.crowd.col, this.L); this.k.water = this.crowd.waterAt; this.k.place(this.x, this.y, this.z + 0.02, this.heading); this.k.mode = 'ground'; }
    return this.k;
  }
  // Aiming with the two hands on the weapon, in this frame: he stands and steps as who aims does. low: crouched
  hold(low = false) { const g = this.arms.gun; this.low = low; this.aiming = low || !g.arm; }
  // The legs of that. speed: m/s ahead
  steady(speed) {
    const dt = this.dt || 0, l = (this.steps ||= [{ name: 'GunMove_FWD', t: 0, w: 0 }])[0], m = 8 * dt, on = speed > 0.15 && !this.low;
    l.w += Math.max(-m, Math.min(m, (on ? 1 : 0) - l.w));
    if (on) l.t += dt * speed / STEP; else if (l.w <= 0) l.t = 0;
    this.fresh = false;
    this.pose(this.low ? 'gun:low' : 'gun', () => pedPlay(this.ped, this.low ? { lib: 'ped', name: 'WEAPON_crouch', loop: 0, freeze: 1, delta: 6, inPlace: true } : { lib: 'ped', name: 'Gun_stand', loop: 1, delta: 8, inPlace: true, layers: this.steps }));
  }
  stand(dt) {
    if (this.k && this.k.mode !== 'ground') { this.k.update(dt, { dx: 0, dy: 0, pace: 'run' }); Object.assign(this, { x: this.k.x, y: this.k.y, z: this.k.z, moved: true }); } else if (this.k) this.k.speed = 0;
    this.speed = 0;
    this.stuck = 0;
    if (this.aiming) { this.steady(0); return; }
    // (what he was told to do goes on; undisturbed, he keeps the animation the project gave him)
    if (!this.fists.busy && !(this.stunFor > 0) && !this.anim.startsWith('play:')) this.pose('stand', () => pedMove(this.ped, this.fresh ? null : 'idle'));
  }
  stride(speed, mode) {
    this.fresh = false;
    if (mode === 'air') { this.pose('air', () => pedPlay(this.ped, { lib: 'ped', name: 'JUMP_glide', loop: 1, freeze: 1, delta: 8, inPlace: true })); return; }
    if (mode === 'water') {
      const c = this.k?.swim?.clip;
      if (c) this.pose(`swim:${c.name}`, () => pedPlay(this.ped, { lib: c.lib || 'swim', name: c.name, loop: c.loop ? 1 : 0, freeze: 1, rate: c.rate, delta: c.delta || 6, inPlace: true }));
      return;
    }
    if (this.aiming) { this.steady(speed); return; }
    if (speed < 0.15) { this.pose('stand', () => pedMove(this.ped, 'idle')); return; }
    const { L } = this, type = speed < (L.walk + L.run) / 2 ? 'walk' : speed < (L.run + L.sprint) / 2 ? 'jog' : 'sprint';
    const own = cycleSpeed(moveAction(type, this.weapon).name) || L[type === 'jog' ? 'run' : type];
    pedMove(this.ped, type, Math.max(0.4, Math.min(2.2, speed / own)));
    this.anim = 'move';
  }
  // key: what he does now (the same one again changes nothing)
  pose(key, start) { if (this.anim === key) return; this.anim = key; start(); }
  play(lib, name, { loop = false, freeze = true, delta = 10, time = 0 } = {}) { const r = rigOf(this.ped); if (r) r.want = null; pedPlay(this.ped, { lib, name, loop: loop ? 1 : 0, freeze: freeze ? 1 : 0, delta, time, inPlace: true }); this.anim = `play:${name}`; }

  // ------------------------------------------------------------- the vehicles
  sit(rec, seat = 0) {
    this.car = rec; this.seat = seat; this.k = null; this.arms.drop(); this.fists.stop();
    rigOf(this.ped)?.setWeapon(0);
    this.anim = '';
    this.rideOn();
  }
  rideOn() {
    const n = this.crowd.carNode(this.car.uid);
    if (!n?.parent) { this.getOut(); return; }
    const at = seatOf(n, this.seat) || V.set(this.seat ? 0.45 : -0.45, 0, 0.1);
    V.copy(at).applyMatrix4(n.matrixWorld);
    this.x = V.x; this.y = V.y; this.z = V.z - 1; this.heading = n.rotation.z;
    this.node.position.copy(V); this.node.quaternion.copy(n.quaternion); this.node.updateMatrixWorld(true);
    if (!this.dead) this.pose(`seat:${this.car.uid}`, () => pedPlay(this.ped, ridePose(app.gd.models.get(this.car.item.model), this.seat)));
  }
  // Beside the door
  getOut() {
    const rec = this.car, n = rec && this.crowd.carNode(rec.uid);
    this.car = null;
    if (n) {
      const box = this.crowd.cars.box({ ...rec, node: n }), wide = Math.min(box?.max.x || 1, 1.7) + 0.6;
      V.set(this.seat % 2 ? wide : -wide, 0, 0).applyMatrix4(n.matrixWorld);
      this.x = V.x; this.y = V.y; this.heading = n.rotation.z;
      const g = this.crowd.floor(this.x, this.y, V.z, 1.5, 4);
      this.z = g ? g.z : V.z - 0.8;
    }
    this.anim = ''; this.moved = true;
    rigOf(this.ped)?.setWeapon(this.weapon);
    if (!this.dead) this.stand(0);
  }

  // ------------------------------------------------------------- what is done to him
  // n: the damage; how: { by, kind: 'bullet' | 'blow' | 'blast' | 'car' | 'fire' | 'gas', weapon, dx, dy (the way it came), head, strong, lib, name (how he takes the blow), vx, vy, vz }
  take(n, how = {}) {
    if (this.dead || this.away || this.crowd.gone || this.ally(how.by)) return;
    const still = this.role === 'neutral' && this.proof;                              // (nothing moves a neutral one that cannot be hurt)
    if (!this.proof) {
      n *= this.mult;
      const a = Math.min(this.armour, n);
      this.armour -= a; this.health -= n - a;
      if (how.head && this.crowd.sp && how.by?.player) this.health = 0;              // (a shot in the head kills)
      if (this.health <= 0) { this.die(how); return; }
      this.crowd.shots.cry(this);
    }
    if (!still && (this.role !== 'neutral' || how.kind === 'car' || how.kind === 'blast') || how.kind === 'blow' || how.kind === 'bullet') this.react(how, still);
    this.mind?.attacked?.(how.by, how);
  }
  // Whether somebody is on his side: in Singleplayer the enemies are one gang and the others are another, and in the game the ones of a gang do not hurt each other
  ally(by) { return this.crowd.sp && !!by?.role && by !== this && (by.role === 'enemy') === (this.role === 'enemy'); }
  react(how, still) {
    if (this.car || still) return;
    this.fresh = false;
    if (this.chokes && how.kind !== 'gas') { this.chokes = 0; this.anim = ''; this.arms.drop(); }
    if (this.fall) { if (how.kind === 'blow' && this.fall.vz === 0 && !this.fall.up) { this.play('ped', this.fall.face ? 'FLOOR_hit_f' : 'FLOOR_hit'); this.fall.t = 0; } return; }
    if (how.kind === 'bullet') {
      if (how.first === false) return;                                                // (the other pellets of the same shot)
      const side = hurtFrom(this.heading, how.dx, how.dy), { mp } = this.rules;
      // (a player of Multiplayer is not taken off his feet, and does not feel every shot)
      if (how.strong && how.part === 'torso' && !mp && !this.low) { this.knock({ ...how, vx: how.dx * FALL_PUSH, vy: how.dy * FALL_PUSH, vz: FALL_PUSH }); return; }
      if (mp && this.now < (this.shyAt || 0)) return;
      const stands = (!mp || how.strong) && this.speed < 0.3 && !this.low;
      this.shyAt = this.now + (stands || how.weapon === 31 ? 2.5 : 1.5);
      pedFlinch(this.ped, this.felt = shotFelt(how.part, side, stands, this.felt));
      return;
    }
    if (how.strong) { this.knock(how); return; }
    if (this.stunFor > 0 || this.now < (this.shyAt || 0)) return;
    this.shyAt = this.now + (how.kind === 'blow' ? 0.35 : 1.2);
    if (how.kind === 'blow' && how.name) { this.stunFor = STUN; this.fists.stop(); this.play(how.lib, how.name); this.slide = { x: how.dx * 0.9, y: how.dy * 0.9 }; }
  }
  // Off his feet
  knock(how) {
    const side = hurtFrom(this.heading, how.dx, how.dy), own = side === 0 && LAYS.test(how.name || ''), name = own ? how.name : SKIDS[side], back = FACE_DOWN.has(name);
    this.arms.drop(); this.fists.stop(); pedCalm(this.ped); this.stunFor = 0; this.k = null;
    this.play(own ? how.lib : 'ped', name, { delta: 12 });
    this.down = true;
    this.fall = { t: 0, face: back, vx: how.vx ?? how.dx * 2.4, vy: how.vy ?? how.dy * 2.4, vz: how.vz ?? 1.2, up: 0 };
  }
  die(how = {}) {
    if (this.dead) return;
    this.dead = true; this.chokes = 0; this.bled = false; this.health = 0; this.diedAt = this.now; this.burning = 0;
    this.arms.drop(); this.fists.stop(); this.crowd.shots.stop(this);
    this.crowd.shots.cry(this, true);
    if (this.car) this.play('ped', this.seat % 2 ? 'CAR_dead_RHS' : 'CAR_dead_LHS');
    else {
      const thrown = how.kind === 'blast' || how.kind === 'car', dx = how.dx || 0, dy = how.dy || 0, { lib, name, push } = deathOf(how, hurtFrom(this.heading, dx, dy)), v = push * FALL_PUSH;
      pedCalm(this.ped);
      if (this.down) this.play('ped', this.fall?.face ? 'FLOOR_hit_f' : 'FLOOR_hit'); else this.play(lib, name, { delta: 4 });
      if (how.kind === 'car') this.crowd.shots.looks.blood({ x: this.x + dx * 0.35, y: this.y + dy * 0.35, z: this.z + 1.6 }, 0, 0, 0, 16);
      this.k = null;
      this.fall = { t: 0, vx: thrown ? how.vx || 0 : dx * v, vy: thrown ? how.vy || 0 : dy * v, vz: thrown ? how.vz || 0 : push ? FALL_PUSH : 0, up: 0, face: this.down ? this.fall?.face : FACE_DOWN.has(name) };
    }
    this.mind?.died?.();
    this.crowd.died(this, how);
  }
  // wet: a flame is still on him (he stands there, and it hurts only when that ends)
  alight(by, wet = false) {
    if (this.dead || this.away) return;
    if (wet) this.burnAt = this.now + 0.25;
    if (!(this.burning > this.now)) this.flame = this.crowd.shots.fx.play('fire_med', [0, 0, -0.1], { node: this.node, seconds: BURNS + 0.4 });
    this.burning = this.now + BURNS; this.burnBy = by;
    if (this.chokes && this.crowd.sp && !this.proof) { this.chokes = 0; this.fresh = false; this.anim = ''; this.arms.drop(); }      // (the fire matters more than the gas: he runs)
  }
  out() { this.burning = 0; if (this.flame) { this.crowd.shots.fx.stop(this.flame); this.flame = null; } }
  // The gas: he coughs until a while after the last breath of it, and then stands out of breath for as long as that took
  cough(by, n = 1) {
    if (this.role === 'neutral' && this.proof) return;
    this.take(n, { by, kind: 'gas' });
    if (this.dead || this.fall || this.car || this.away || this.burning) return;
    if (this.chokes !== 1) { this.chokes = 1; this.chokedAt = this.now; this.coughAt = 0; this.stunFor = 0; this.slide = null; this.arms.drop(); this.fists.stop(); this.chokeBy = by; }
    this.chokeTo = this.now + 1 + Math.random();
  }
  // He goes slowly away from it coughing, and then stands there out of breath
  choke(dt) {
    if (this.chokes === 1) {
      this.coughAt = (this.coughAt + dt * 0.9) % CWR;
      const b = this.chokeBy, x = b ? this.x - b.x : -Math.sin(this.heading), y = b ? this.y - b.y : Math.cos(this.heading), l = Math.hypot(x, y) || 1;
      if (this.role !== 'actor') this.glide(dt, { x: this.x + x / l * 3, y: this.y + y / l * 3, z: null }, 0.7);
      if (this.now < this.chokeTo) return;
      this.arms.drop(); this.chokes = 2; this.chokeTo = this.now + Math.min(8 + Math.random() * 4, this.now - this.chokedAt);
      this.speed = 0; this.anim = ''; this.play('ped', 'IDLE_tired', { loop: true, delta: 4 });
    } else if (this.now >= this.chokeTo) { this.chokes = 0; this.fresh = false; this.anim = ''; this.stand(0); }
  }

  // ------------------------------------------------------------- every frame
  tick(dt) {
    if (this.burning) {
      if (this.now >= this.burning) this.out(); else if (this.now >= (this.burnAt || 0)) { this.burnAt = this.now + 0.4; this.take(this.rules.mp ? 3.3 : 10, { by: this.burnBy, kind: 'fire' }); }
    }
    if (this.dead) {
      if (this.car) this.rideOn(); else this.tumble(dt);
      if (this.now - this.diedAt > 0.7) this.down = !this.car;
      // (what he leaves on the ground)
      if (!this.bled && !this.car && this.now - this.diedAt > POOLS) { this.bled = true; const b = pedBone(this.ped, 2); if (b) { V.setFromMatrixPosition(b.matrixWorld); this.crowd.shots.looks.stain(V.x, V.y, this.z + 0.5, 0.75, POOL_LIFE, POOL_GROWS); } }
      if (this.wait > 0 && this.now - this.diedAt >= this.wait) { if (this.car) this.car = null; this.reborn(); this.stand(0); this.mind?.start(); }
      this.put();
      return;
    }
    if (this.fall) {
      this.tumble(dt);
      const f = this.fall;
      if (!f.up && f.t > LIES) { f.up = f.t; this.play('ped', f.face ? 'getup_front' : 'getup', { delta: 8 }); }
      if (f.up && f.t - f.up > UP) { this.fall = null; this.fresh = false; this.down = false; this.anim = ''; this.stand(0); }
      this.put();
      return;
    }
    if (this.stunFor > 0) {
      this.stunFor -= dt;
      if (this.slide) { this.x += this.slide.x * dt; this.y += this.slide.y * dt; this.k = null; this.moved = true; }
      if (this.stunFor <= 0) { this.stunFor = 0; this.fresh = false; this.slide = null; this.anim = ''; this.stand(0); }
      this.arms.tick(dt, {});
      this.put();
      return;
    }
    if (this.car) this.rideOn();
    this.want = null; this.aiming = this.low = false; this.dt = dt;
    if (this.chokes) { this.choke(dt); this.arms.tick(dt, {}); if (this.chokes === 1) this.arms.top('ped', 'gas_cwr', this.coughAt, Math.min(1, (this.now - this.chokedAt) * 4)); this.put(); return; }
    if (this.burning && this.crowd.sp && !this.car && !this.proof) this.panic(dt); else if (this.mind) this.mind.tick(dt); else this.settle(dt, 'walk');
    if (this.dead || this.crowd.gone) return;
    const busy = this.fists.tick(dt);
    if (busy) this.anim = 'blow'; else if (this.anim === 'blow') { this.anim = ''; if (!this.speed) this.stand(0); }
    this.arms.tick(dt, this.want ? { ...this.want, moves: this.speed > 0.3 } : {});
    if (!this.car) this.put();
  }
  // On fire he runs anywhere
  panic(dt) {
    if (this.now >= (this.panicAt || 0)) { this.panicAt = this.now + rnd(0.8, 1.8); const a = this.heading + rnd(-1.4, 1.4); this.panicTo = { x: this.x - Math.sin(a) * 14, y: this.y + Math.cos(a) * 14 }; }
    this.go(dt, this.panicTo.x, this.panicTo.y, 'run', 0.5);
  }
  // Through the air and over the ground until he lies still
  tumble(dt) {
    const f = this.fall;
    if (!f) return;
    f.t += dt;
    if (f.still && f.t > 1.5) return;
    this.x += f.vx * dt; this.y += f.vy * dt; this.z += f.vz * dt; f.vz -= 9.8 * dt;
    const g = this.crowd.close(this, 140) ? this.crowd.floor(this.x, this.y, this.z, 0.9, 40) : { z: this.home.z - 1 };
    if (!g || this.z <= g.z) { if (g) this.z = g.z; if (f.vz < -4) this.crowd.live.sound.play('fall', this.x, this.y, this.z, 0.5); f.vz = 0; const k = Math.exp(-dt * 5); f.vx *= k; f.vy *= k; f.still = Math.hypot(f.vx, f.vy) < 0.1; }
    this.moved = true;
  }
  put() {
    if (!this.moved) return;
    this.moved = false;
    const n = this.node;
    n.position.set(this.x, this.y, this.z + 1);
    n.rotation.set(0, 0, this.heading);
    n.updateMatrixWorld(true);
  }
  // From where the node was put by somebody else (a path, a recording)
  read() { const p = this.node.position; this.x = p.x; this.y = p.y; this.z = p.z - 1; this.heading = this.node.rotation.z; this.k = null; this.speed = 0; this.anim = 'run'; }
  dispose() {
    this.arms.drop(); this.out();
    const n = this.node, h = this.home, a = this.a;
    if (this.ped !== n) { this.ped.removeFromParent(); for (const c of n.children) c.visible = true; this.ped = n; }     // (another skin during the test: the weapon goes back to the first one)
    rigOf(n)?.setTwin(false); rigOf(n)?.setWeapon(this.crowd.sp ? a.weapon | 0 : this.n?.weapon | 0);
    if (this.hidden) n.visible = true;
    pedMove(n, null);
    n.position.set(h.x, h.y, h.z); n.rotation.set(0, 0, h.rz); n.updateMatrixWorld(true);
  }
}

// The skins of women (whose voices they have)
const WOMEN = new Set([9, 10, 11, 12, 13, 31, 38, 39, 40, 41, 53, 54, 55, 56, 63, 64, 65, 69, 75, 76, 77, 85, 87, 88, 89, 90, 91, 92, 93, 129, 130, 131, 138, 139, 140, 141, 145, 148, 150, 151, 152, 157, 169, 172, 178, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 201, 205, 207, 211, 214, 215, 216, 218, 219, 224, 225, 226, 231, 232, 233, 237, 238, 243, 244, 245, 246, 251, 256, 257, 263, 298, 304, 306, 307, 308, 309]);
