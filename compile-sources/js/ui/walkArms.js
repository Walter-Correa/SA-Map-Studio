// SPDX-License-Identifier: MPL-2.0
// The weapons in the hands of anybody of "Test in editor", the player and the people of the project alike: how the arms go up to aim, shoot and load
// (Arms), and the blows of the fists and of what is swung (Fists). The times, the animations and the damage are the ones of the game (world/combat.js);
// what a shot or a blow does to what it finds is in ui/walkShots.js.
// Who holds them: { x, y, z (the feet), heading, ped (the node of the model), dead, down (lying on the ground), rules: { mp } }
import * as THREE from 'three';
import { weaponOf, comboOf, stanceOf, blowClip, oneBlow, swingSound, whipCombo } from '../world/combat.js';
import { pedPlay, pedArms, pedClip, pedRootAt, rigOf } from '../world/pedAnim.js';

const V = new THREE.Vector3();
const ASKED = 0.5;                      // s a click waits for the arms to be up
const HANDS_UP = 8, HANDS_DOWN = [6, 4];   // 1/s: how fast the arms go to the pose of the weapon and come back (of two hands, of one)
const POINTS = { right: [5, 8], left: [2.2, 3.3], down: 4 };   // 1/s: how fast each arm goes to where he aims (aiming, only shooting), and leaves it
const BENT = [0.2, 0.03];               // rad: how much the elbows of who aims stay bent, standing and on the way
const KICKS = 0.13;                     // s the shot is felt in the arms
const REACH = [2.007, 2.269];           // rad to the left and to the right: farther he does not point the weapon there
const EMPTY = 0.35;                     // s between two clicks of an empty weapon
const SPIN = 0.37;                      // s the barrels of the minigun turn before the first shot
// What is thrown: s his arm goes back, s of the throw from above and of the short one from below, s of holding the button for the strongest one, from how far somebody of
// the project throws harder (m), and 1/s his body goes to that pose
const BACK = 0.2, THROWS = 0.867, SHORT = 0.667, STRONG = 0.533, NEARER = 10, THROW_UP = 16;
const JETS = 30;                        // 1/s: how many shots of what comes out in a stream (the game: one in each frame)
// The chainsaw held ahead while he walks or runs: between which times of its animation it trembles (s), 1/s it goes there, and s between two cuts
const SAW = { from: 0.0233, to: 0.0567, up: 8, every: 1 / 15 };
const COVER = 0.2;                      // s of the animation of who covers himself where he stays
const LOADS = 0.93;                     // s of loading when its animation is not known
const READY = 2;                        // s his fists stay up after a blow
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lasts = new Map();
const lengthOf = (lib, name) => { const k = `${lib}|${name}`; if (!lasts.has(k)) { lasts.set(k, 0); pedClip(lib, name).then((c) => { if (c) lasts.set(k, c.duration); }); } return lasts.get(k); };

export class Arms {
  // shots: ui/walkShots.js; spent(): one bullet less
  constructor(who, shots) { this.who = who; this.shots = shots; this.gun = null; this.ammo = 0; this.clip = 0; this.t = 0; this.w = 0; this.phase = ''; this.cool = 0; this.pose = null; this.k = [0, 0]; this.felt = 9; this.loads = true; }

  // The weapon in the hands. ammo: Infinity for no end; skill 0 to 999; more: { clip (bullets in it now), size (of the clip), every (s between two shots), loads (s; false: never), accuracy }
  hold(id, ammo = Infinity, skill = 999, more = {}) {
    const gun = weaponOf(id, skill);
    this.id = id | 0; this.gun = gun; this.ammo = ammo; this.more = more;
    this.size = gun ? more.size > 0 ? more.size : gun.clip || 1 : 0;
    this.clip = Math.min(ammo, more.clip >= 0 ? more.clip : this.size);
    if (this.phase === 'throw' && this.shot) { this.tail = { lib: 'grenade', name: this.short ? 'WEAPON_throwu' : 'WEAPON_throw', t: this.t, w: 1, long: this.short ? SHORT : THROWS }; this.w = this.t = 0; }
    this.phase = ''; this.cool = 0;
    if (gun?.lib) for (const name of [gun.shoot, gun.load, gun.loadLow]) if (name) lengthOf(gun.lib, name);
  }
  get fires() { return !!this.gun && !this.gun.melee && this.gun.fire !== 'USE'; }
  // One of them in each hand, both of them there
  get both() { return !!this.gun?.twin && !!rigOf(this.who.ped)?.twin; }
  get empty() { return this.fires && !(this.ammo > 0); }
  get loading() { return this.phase === 'load'; }
  // Busy with it: the body does not go back to what it did
  get up() { return this.w > 0.02 || this.k[0] > 0.02 || !!this.phase || !!this.tail; }
  // In the middle of a throw
  get throws() { return this.phase === 'back' || this.phase === 'throw' || (this.tail && this.tail.t < this.tail.long); }

  // The end of the barrel (or the hand, or the chest when the model is not there): V. The one of the left hand after a shot of it
  barrel(out = V) {
    const rig = rigOf(this.who.ped), g = this.gun, gun = (this.left && rig?.twin) || rig?.weapon;
    // (the one of the left hand is turned over in it: the shot leaves from the hand)
    const from = gun && gun === rig?.twin ? gun.parent : gun;
    // (what is thrown leaves from the hand itself)
    if (g?.thrown && gun?.parent) { gun.parent.updateWorldMatrix(true, false); return out.setFromMatrixPosition(gun.parent.matrixWorld); }
    if (from && g?.off) { from.updateWorldMatrix(true, false); return out.set(...g.off).applyMatrix4(from.matrixWorld); }
    const h = this.who.heading;
    return out.set(this.who.x - Math.sin(h) * 0.5, this.who.y + Math.cos(h) * 0.5, this.who.z + 1.4);
  }

  // now: { aim, fire (the trigger is held), to: { x, y, z } he points at (none: ahead), low (crouched), legs (he walks: only the arms move), seated, moves (he goes somewhere),
  // at (() => where this shot goes: { x, y, z }), starts (what is thrown: a throw may begin now) }
  tick(dt, { aim = false, fire = false, to = null, low = false, legs = false, seated = false, moves = false, at = null, starts = fire } = {}) {
    const g = this.gun, { who } = this;
    if (this.tail && this.follow(dt, aim || fire)) return;
    this.cool = Math.max(0, this.cool - dt); this.felt += dt; this.moves = moves; this.step = dt; this.aims = aim && !fire;
    if (!g || g.melee || g.fire === 'USE' || who.dead || who.down) { this.lower(dt); return; }
    if (g.thrown) { this.toss(dt, fire, starts, to); return; }
    this.low = low = low && g.low;
    this.point(dt, to, seated);
    if (this.phase === 'load') { this.reload(dt, legs); return; }
    // (a click while the arms are still going up counts: the shot goes when they are there)
    this.asked = this.phase === 'shoot' || !(this.ammo > 0) ? 0 : fire ? ASKED : Math.max(0, (this.asked || 0) - dt);
    const wants = (fire || this.asked > 0) && this.ammo > 0;
    if (g.clip > 1 && this.clip <= 0 && this.ammo > 0 && this.more.loads !== false && g.load) { this.phase = 'load'; this.t = 0; this.heard = 0; this.loadFor = this.more.loads || (lengthOf(g.lib, low ? g.loadLow : g.load) || LOADS) * (g.twin ? 2 : 1); return; }
    if (this.clip <= 0 && this.ammo > 0) this.clip = Math.min(this.size, this.ammo);
    if (fire && !(this.ammo > 0) && this.cool <= 0) { this.cool = EMPTY; if (g.sounds) this.shots.gunSound(who, g.sounds[4], -4); }
    const [from, to_, shot] = low ? g.duck : g.loop, up = aim || wants || !!this.phase, name = low ? g.shootLow : g.shoot;
    if (!up) { this.spun = 0; this.shots.quiet?.(who); this.lower(dt); return; }
    const two = this.both;
    this.w = Math.min(1, this.w + dt * HANDS_UP);
    // (he did not aim: after the last shot the animation goes on to its end, and only then his arms come down)
    if (this.phase === 'rest') {
      this.t += dt;
      if (wants && this.clip > 0 && this.cool <= 0) { this.phase = 'shoot'; this.shot = 0; this.t = from; } else if (aim || this.t >= Math.min(lengthOf(g.lib, name) || 0, to_ + 0.6)) { this.phase = ''; this.t = from; } else { this.put(name, legs); return; }
    }
    const long = Math.max(1 / 30, to_ - from), every = this.more.every > 0 ? this.more.every : long, pace = long / every;
    if (this.phase !== 'shoot') {
      // (the arms are up before the first shot, and stay there while he aims)
      this.t = this.t > from ? Math.max(from, this.t - dt * 4) : Math.min(from, this.t + dt);
      if (g.id === 38) { this.spun = wants ? (this.spun || 0) + dt : 0; if (wants && this.spun < SPIN) { this.shots.gunLoop?.(who, 16, -8, this.spun / SPIN); this.put(name, legs); return; } }
      if (wants && this.w > 0.85 && this.t >= from - 0.02 && this.cool <= 0) { this.phase = 'shoot'; this.shot = 0; this.jets = 1; }
    } else if (g.jet) {
      // (the stream goes on while the trigger is held, whatever turn its animation is in)
      this.t += dt;
      if (this.t >= to_) this.t = from + (this.t - to_) % long;
      if (wants) { this.jets += dt * JETS; this.felt = 0; this.pull(at, Math.min(Math.floor(this.jets), this.clip)); this.jets %= 1; }
      if (!wants || this.clip <= 0) this.phase = '';
    } else {
      this.t += dt * pace;
      // (with one in each hand the left one shoots in the middle of the turn of the right one)
      if (!this.shot && this.t >= Math.min(shot, to_)) { this.shot = 1; this.felt = 0; this.pull(at); }
      if (two && this.shot === 1 && this.t >= Math.min(shot + long / 2, to_)) { this.shot = 2; if (wants && this.clip > 0) { this.left = true; this.pull(at); this.left = false; } }
      if (this.t >= to_) {
        this.t = from + Math.min(this.t - to_, long);
        // (more than one shot in a frame is never asked for: the fastest one goes at the pace of the frames)
        if (wants && this.clip > 0 && this.cool <= 0) this.shot = 0; else { this.phase = aim ? '' : 'rest'; this.t = aim ? from : to_; }
      }
    }
    this.put(name, legs);
  }
  // Where the arms point: how far to a side of where he looks and how high, with the arm gone there as fast as in the game
  point(dt, to, seated) {
    const { who, gun: g } = this, only = g.arm && !this.low;
    let turn = 0, pitch = 0;
    if (to) {
      const x = to.x - who.x, y = to.y - who.y, d = Math.hypot(x, y);
      turn = d > 0.3 ? wrap(Math.atan2(-x, y) - who.heading) : 0;
      pitch = Math.atan2(to.z - who.z - (this.low ? 0.75 : 1.4), Math.max(0.5, d));
      // (what is behind him he does not point at: the weapon stays ahead)
      this.behind = turn > REACH[0] || turn < -REACH[1];
      if (this.behind && !seated) turn = pitch = 0;
      const most = only || seated ? Math.PI : 0.87;
      turn = Math.max(-most, Math.min(most, turn)); pitch = Math.max(-1.05, Math.min(1.05, pitch));
    } else this.behind = false;
    const s = dt * 14, near = (a, b) => a + Math.max(-s, Math.min(s, b - a));
    if (this.w <= 0 || (g.arm && this.k[0] <= 0)) { this.turn = turn; this.pitch = pitch; } else { this.turn = near(this.turn || 0, turn); this.pitch = near(this.pitch || 0, pitch); }
  }
  // n: how many bullets that takes
  pull(at, n = 1) {
    const g = this.gun;
    this.clip -= n; this.ammo -= n; this.fired = (this.fired || 0) + n;
    this.shots.fire(this.who, this, at?.() || null);
    if (g.wait) this.cool = this.more.every > 0 ? this.more.every : g.wait;
    if (n) this.used?.(n);
    if (g.sounds && !(this.ammo > 0)) this.cool = EMPTY;
  }
  // What is thrown: a press takes his arm back and the throw follows by itself, nothing holds it there: from above while the button is still held, else (and always a
  // satchel) a short one from below; the longer it is held until it leaves his hand, the farther it goes. The whole body does it, standing where he is
  toss(dt, fire, starts, to) {
    const g = this.gun, { who } = this;
    if (!this.phase) {
      if (!starts || !(this.ammo > 0)) { this.lower(dt); return; }
      this.phase = 'back'; this.t = 0; this.shot = 0; this.held = 0; this.holds = true;
      this.far = who.player ? null : to ? Math.min(1, Math.max(0.2, (Math.hypot(to.x - who.x, to.y - who.y) - NEARER) / NEARER)) : 0.3;
    }
    this.t += dt; this.w = Math.min(1, this.w + dt * THROW_UP); this.turn = this.pitch = 0;
    if (this.holds && fire) this.held += dt; else this.holds = false;
    if (this.phase === 'back' && this.t >= BACK) { this.phase = 'throw'; this.t -= BACK; this.w = 1; this.short = g.id === 39 || (who.player && !this.holds); }
    if (this.phase === 'throw' && !this.shot && this.t >= (this.short ? g.loop[2] : g.duck[2])) { this.shot = 1; this.strong = this.far ?? Math.min(1, this.held / STRONG); this.pull(null); }
    if (this.phase === 'throw' && this.t >= (this.short ? SHORT : THROWS)) { this.phase = ''; this.lower(dt); return; }
    this.whole(g.lib, this.phase === 'back' ? 'WEAPON_start_throw' : this.short ? 'WEAPON_throwu' : 'WEAPON_throw', this.t, this.w);
  }
  // The whole body in a place of an animation
  whole(lib, name, t, w) {
    const p = this.pose ||= {};
    Object.assign(p, { lib, name, t, w, top: false, arm: false, twin: false, turn: 0, pitch: 0, k: null, kick: 0 });
    pedArms(this.who.ped, p);
  }
  // Only the arms and the chest in a place of an animation
  top(lib, name, t, w) { this.w = w; this.whole(lib, name, t, w); this.pose.top = true; }
  // The last one left his hand and another weapon is there: the throw goes on to its end. false: it is over
  follow(dt, uses) {
    const l = this.tail;
    l.t += dt; l.w = l.t < l.long ? 1 : l.w - dt * 4;
    if (uses || l.w <= 0 || this.who.dead || this.who.down) { this.tail = null; if (this.pose) { this.pose = null; pedArms(this.who.ped, null); } return false; }
    this.whole(l.lib, l.name, Math.min(l.t, l.long), l.w);
    return true;
  }
  reload(dt, legs) {
    const g = this.gun, name = this.low ? g.loadLow || g.load : g.load, long = lengthOf(g.lib, name) || LOADS;
    this.w = Math.min(1, this.w + dt * HANDS_UP);
    this.t += dt;
    // (with one in each hand he loads one and then the other)
    const times = g.twin ? 2 : 1, one = this.loadFor / times, i = this.heard;
    if (i < times * 2 && this.t >= (i >> 1) * one + g.loadAt[i % 2] * one / long) { this.heard++; const s = g.sounds?.[7 + i % 2]; if (s >= 0) this.shots.gunSound(this.who, s, -8); }
    this.turn = 0; this.pitch = 0;
    this.put(name, legs || g.arm, long / one, one);
    if (this.t < this.loadFor) return;
    this.phase = ''; this.t = 0; this.clip = Math.min(this.size, this.ammo);
    this.used?.(0);
  }
  // rate: how fast its time goes; one: it starts again after this long (s)
  put(name, legs, rate = 1, one = Infinity) {
    const p = this.pose ||= {}, g = this.gun, loads = this.phase === 'load';
    p.lib = g.lib; p.name = name; p.t = (this.t >= one ? this.t - one : this.t) * rate; p.w = this.w; p.top = legs;
    p.arm = g.arm && !this.low && !loads; p.twin = this.both;
    this.reach(p, p.arm && !this.behind ? this.t >= g.loop[0] - 0.03 : false, p.arm && !this.behind && this.t > 0.03);
    p.turn = p.arm ? this.turn : this.turn * this.w; p.pitch = p.arm ? this.pitch : this.pitch * this.w;
    pedArms(this.who.ped, p);
  }
  // How much of each arm points at where he aims, on its way there or back
  reach(p, right, left) {
    const { k } = this, dt = this.step, to = (i, on, up) => { k[i] = on ? Math.min(1, k[i] + dt * up[this.aims ? 0 : 1]) : Math.max(0, k[i] - dt * POINTS.down); };
    to(0, right, POINTS.right); to(1, left && this.both, POINTS.left);
    p.k = k; p.bend = BENT[this.moves ? 1 : 0];
    p.kick = this.felt < KICKS ? Math.min(1, this.felt / 0.02, (KICKS - this.felt) / 0.06) : 0;
  }
  lower(dt) {
    if (!this.pose) return;
    this.phase = '';
    this.w = Math.max(0, this.w - dt * HANDS_DOWN[this.pose.arm ? 1 : 0]);
    this.pose.w = this.w; this.step = dt;
    this.reach(this.pose, false, false);
    if (!this.pose.arm) { this.pose.pitch = (this.pose.pitch || 0) * 0.8; this.pose.turn = (this.pose.turn || 0) * 0.8; }
    if (this.w <= 0 && this.k[0] <= 0 && this.k[1] <= 0) this.drop();
  }
  // The arms at rest at once
  drop() { this.tail = null; if (this.pose) { pedArms(this.who.ped, null); this.pose = null; } this.w = 0; this.k[0] = this.k[1] = 0; this.t = 0; this.phase = ''; this.asked = 0; this.turn = this.pitch = 0; }
}

export class Fists {
  constructor(who, shots) { this.who = who; this.shots = shots; this.on = null; this.style = 4; this.next = 0; this.again = 0; this.ready = 0; }
  get busy() { return !!this.on; }
  // Striking while he runs: his legs go on, only his arms strike
  get runs() { return !!this.on?.runs; }
  // The saw running ahead of him
  get saws() { return !!this.on?.saw; }

  // One blow: in the middle of another one it is the next of the combo, asked for once that one has hit. how: { special, moving (he runs), target, whip (with the
  // weapon in his hand), low (crouched), first (which one of the combo it begins with), held (the button is held: the saw goes on) }
  hit({ special = false, moving = false, target = null, whip = false, low = false, first = 0, held = false } = {}) {
    const s = this.on;
    if (s) { if (s.saw) s.held = held; else if (s.done) { if (held && s.lies && s.blow.again) s.back = true; else if (!s.last) s.more = { special, target }; } return true; }
    if (performance.now() < this.again || this.who.dead || this.who.down) return false;
    const c = whip ? whipCombo() : comboOf(this.who.weapon | 0, this.style, special);
    if (!c) return false;
    if (whip) { const k = low ? 1 : 0; this.go(c, k, c.blows[k] || c.blows[0], c.names[k], target, true); return true; }
    const lies = !!target?.down, runs = moving && !lies && c.moving?.damage > 0, k = lies || runs || oneBlow(c) ? 0 : first;
    if (runs && held && c.name === 'CHAINSAW') { this.saw(c); return true; }
    this.go(c, k, lies ? c.ground : runs ? c.moving : c.blows[k] || c.blows[0], lies ? c.lie : runs ? c.move : c.names[k], target, lies || runs || oneBlow(c), runs);
    if (lies) this.on.lies = true;
    return true;
  }
  // The saw stays ahead of him while the button is held, and he runs where he wants
  saw(c) {
    const [lib, name] = blowClip(c, c.move);
    this.on = { c, k: 0, blow: c.moving, lib, name, runs: true, saw: true, held: true, last: true, t: 0, w: 0, next: 0 };
    pedArms(this.who.ped, this.pose = { lib, name, t: 0, w: 0, top: true });
  }
  sawing(dt) {
    const s = this.on;
    s.t += dt; s.w = Math.min(1, s.w + dt * SAW.up);
    if (s.held) {
      if (s.t >= SAW.to) s.t = SAW.from + (s.t - SAW.to) % (SAW.to - SAW.from);
      if (s.w > 0.9 && (s.next -= dt) <= 0) { s.next = Math.max(0, s.next + SAW.every); this.shots.blow(this.who, s.blow, s.c, 0, null, true); }
    } else { s.w = Math.min(s.w, Math.max(0, 1 - (s.t - SAW.to) * SAW.up)); if (s.w <= 0) { this.stop(); return false; } }
    this.pose.t = s.t; this.pose.w = s.w;
    return true;
  }
  // Covering himself from the blows: his arms up while it is asked for in every frame
  cover(dt) {
    const c = stanceOf(this.who.weapon | 0, this.style);
    if (!c?.guard || this.on) return false;
    const [lib, name] = blowClip(c, c.guard), q = this.covers ||= { t: 0, w: 0 };
    q.on = true; q.t = Math.min(COVER, q.t + dt); q.w = Math.min(1, q.w + dt * 8);
    if (this.pose?.name !== name) this.pose = { lib, name, top: true };
    this.pose.t = q.t; this.pose.w = q.w;
    pedArms(this.who.ped, this.pose);
    this.ready = Math.max(this.ready, 0.5);
    return true;
  }
  uncover(dt) {
    const q = this.covers;
    if (!q) return;
    if (q.on) { q.on = false; return; }
    q.w -= dt * 8;
    if (q.w > 0 && this.pose && !this.on) { this.pose.w = q.w; return; }
    this.covers = null;
    if (!this.on && this.pose) { pedArms(this.who.ped, null); this.pose = null; }
  }
  get covered() { return !!this.covers && this.covers.w > 0.6; }
  go(c, k, blow, clip, target, last, runs = false) {
    const { who } = this, rig = rigOf(who.ped), [lib, name] = blowClip(c, clip);
    if (this.covers) { this.covers = null; pedArms(who.ped, null); this.pose = null; }
    this.on = { c, k, blow, lib, name, target, last, runs, t: 0, done: false, more: null, special: c !== comboOf(who.weapon | 0, this.style) };
    if (runs) pedArms(who.ped, this.pose = { lib, name, t: 0, w: 0, top: true });
    else {
      if (rig) rig.want = null;                                  // (the same blow twice in a row starts again)
      pedPlay(who.ped, { lib, name, loop: 0, freeze: 1, delta: 8, inPlace: true });
    }
    if (c.name !== 'CHAINSAW') this.shots.gunSound(who, swingSound(who.weapon | 0), -10);
  }
  // true while a blow goes on
  tick(dt) {
    const s = this.on, { who } = this;
    this.uncover(dt);
    if (!s) { this.ready = Math.max(0, this.ready - dt); return false; }
    if (who.dead || who.down) { this.stop(); return false; }
    if (s.saw) return this.sawing(dt);
    s.t += dt;
    const long = lengthOf(s.lib, s.name) || 0.8;
    if (s.runs && this.pose) { this.pose.t = s.t; this.pose.w = Math.min(1, s.t * 8, Math.max(0, (long - s.t) * 8)); }
    if (!s.done && s.t >= Math.min(s.blow.hit, long * 0.9)) { s.done = true; this.shots.blow(who, s.blow, s.c, s.k, s.target); }
    // (held at who lies there it goes back and hits again: the saw)
    if (s.back && s.t >= s.blow.chain) { s.back = false; if ((s.cuts = (s.cuts || 0) + 1) < 4) { s.t = s.blow.again; s.done = false; } }
    if (s.more && s.done && s.t >= Math.min(s.blow.chain, long)) {
      const k = s.k + 1, blow = s.c.blows[k];
      if (blow?.damage && s.more.special === s.special) { this.go(s.c, k, blow, s.c.names[k], s.more.target || s.target, k > 1); return true; }
    }
    if (s.t >= long) { const ready = !s.runs, more = s.more && s.c.name === 'CHAINSAW'; this.stop(); this.ready = ready ? READY : 0; this.again = more ? 0 : performance.now() + 60; return false; }
    return true;
  }
  // How far the blow takes his body ahead in this step (m), as its animation does
  lunge(dt) {
    const s = this.on;
    if (!s || s.runs) return 0;
    const a = pedRootAt(s.lib, s.name, Math.max(0, s.t - dt), FROM), b = a && pedRootAt(s.lib, s.name, s.t, TO);
    return b ? b.y - a.y : 0;
  }
  stop() { if (this.pose) { pedArms(this.who.ped, null); this.pose = null; } this.on = null; this.covers = null; this.ready = 0; }
}
const FROM = {}, TO = {};
