// SPDX-License-Identifier: MPL-2.0
// The player who fights in "Test in editor" (ui/walkTest.js), with the controls of the game: the left button hits or shoots, the right one aims over his
// shoulder (only with a weapon that is aimed), the wheel, Q and E change the weapon, F with the right button is the special blow, C crouches. With a weapon
// of one hand he aims while he walks and runs any way; with one of two he faces where he aims and steps to the sides, ahead and back; crouched he steps
// ahead and back and rolls to the sides. After a blow his fists stay up for a while. From a vehicle he shoots to the side he looks at, and the armed ones
// have their weapons. He is also one of the people everybody else can hit (see ui/walkPerson.js for what they are asked for).
import * as THREE from 'three';
import { app } from './common.js';
import { walkOpt } from './walkTools.js';
import { blowClip, hurtFrom, shotFelt, slotOf as slot, stanceOf, weaponOf } from '../world/combat.js';
import { canSprint, pedFlinch, pedPlay, pedRootAt, rigOf } from '../world/pedAnim.js';
import { Arms, Fists } from './walkArms.js';
import { armed, CarGuns } from './walkCarGuns.js';
import { quickPhoto } from './media.js';
import { Sight, SIGHT } from './walkSight.js';

const FOV = { 30: 50, 31: 50, 33: 50 };  // how wide he sees aiming (70 with the other weapons)
const ZOOM = { 34: 15 / 70, 43: 3 / 70 };   // how near a scope and the camera get, at the most
const FAR = 220;                        // m: how far the sight looks for what it points at
const LOCK = 35;                        // m: who he shoots at from a vehicle
const BURNS = 5;                        // s he burns, at the most
const CHOKES = [1, 2];                  // s he goes on coughing after the last breath of gas
const BEHIND = 1.1;                     // m: how near he has to be behind who he kills with the knife without a sound
// How he goes with a weapon up, measured in the game (m/s): the steps to a side and ahead or back (for a weapon with no speed of its own), crouched, and
// with his fists up; how fast one step turns into another (1/s); his body is a little to the right of where he aims (rad)
const STEP = { side: 1.8, ahead: 1.85 }, LOW = { ahead: 3.74, back: 1.87 }, GUARD = { side: 2.7, ahead: 2.77 }, STICK = 3.5, LEAN = 0.08;
const ROLL = 0.933;                     // s of a roll to a side
const WHIP = 1;                         // m: nearer than this he hits with the weapon instead of shooting
const SEAT_GUNS = new Set([22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33]), WHEEL_GUNS = new Set([28, 29, 32]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const V = new THREE.Vector3(), D = new THREE.Vector3();

export class WalkFight {
  uid = 'player'; player = true; voice = 'player'; name = '';
  // w: the test; hooks: { hurt(points), isInside(), changed() (another weapon) }
  constructor(w, shots, hooks) {
    Object.assign(this, hooks);
    this.w = w; this.shots = shots; this.rules = { mp: app.project.mode !== 'sp' };
    this.arms = new Arms(this, shots); this.fists = new Fists(this, shots);
    this.arms.used = (n) => { if (n) this.sight.shot(this.arms.id); this.spent(n); };
    shots.click = (who) => { if (who === this) quickPhoto(); };
    this.held = 0; this.stun = 0; this.low = false; this.aiming = false; this.drive = false; this.zoom = 1; this.shyAt = 0; this.shotAt = -9;
    this.sight = new Sight(w.scr.canvas('walk-sight')); this.guns = new CarGuns(this);
  }
  get x() { return this.w.walker.x; } get y() { return this.w.walker.y; } get z() { return this.w.walker.z; }
  get heading() { return this.w.walker.heading; } set heading(v) { this.w.walker.heading = v; }
  get ped() { return this.w.ped; }
  get node() { return this.w.holder; }
  get weapon() { return this.w.hud?.gun || 0; }
  get dead() { return !!this.w.dead; }
  get health() { return this.w.hud?.health ?? 100; }
  get down() { return this.w.moves?.now?.kind === 'fall'; }
  get away() { return !!(this.w.tools.free || this.w.doors?.busy || this.w.held); }     // (nobody fights who is not there)
  get car() { return this.w.cars?.on || null; }
  get flying() { return !!this.car?.drv.flies; }
  get inside() { return this.isInside(); }
  get now() { return this.w.t; }

  // ------------------------------------------------------------- what he has in his hands
  // n: the bullets that left (none: he loaded the weapon)
  spent(n) {
    const { hud } = this.w, { arms } = this;
    if (!hud || arms.id !== hud.gun) return;
    if (n && walkOpt('walkAmmo') && arms.id !== 39) arms.ammo += n;
    if (arms.id === 39) hud.guns.set(40, 1);                     // (with one out there he has what sets it off)
    if (arms.ammo > 0) { hud.guns.set(arms.id, arms.ammo); hud.clip = arms.clip; return; }
    hud.guns.delete(arms.id); hud.clip = 0;
    // (nothing left: what sets off the satchels, or the one before it in the order of the game)
    hud.gun = arms.id === 39 ? 40 : this.under(arms.id);
  }
  // The nearest weapon he has before that one, with something to shoot, or his fists
  under(id) {
    const to = slot(id);
    let best = 0, at = -1;
    for (const [g, n] of this.w.hud.guns) { const s = slot(g); if (s < to && s > at && (n > 0 || weaponOf(g)?.melee)) { best = g; at = s; } }
    return best;
  }
  sync() {
    const { hud } = this.w, id = hud.gun, ammo = hud.guns.get(id) || 0, { arms } = this;
    if (id !== arms.id) { if (arms.phase !== 'throw' || !arms.shot) arms.drop(); arms.hold(id, ammo > 0 ? ammo : id > 15 ? 0 : 1); this.fists.stop(); this.zoom = 1; this.changed(); } else if (id > 15 && ammo !== arms.ammo) { const more = ammo > arms.ammo; arms.ammo = ammo; arms.clip = more && arms.clip <= 0 ? Math.min(arms.size, ammo) : Math.min(arms.clip, ammo); }
    hud.clip = arms.clip;
  }
  // The next one he has, in the order of the game
  change(by) {
    const { hud } = this.w, have = [0, ...hud.guns.keys()].filter((id, i, a) => a.indexOf(id) === i).sort((a, b) => slot(a) - slot(b) || a - b);
    if (have.length < 2 || this.dead) return false;
    if (this.fists.busy || this.arms.phase === 'shoot' || this.arms.phase === 'load' || this.arms.throws) return true;
    hud.gun = have[(have.indexOf(hud.gun) + by + have.length) % have.length];
    this.shots.gunSound(this, 48, -14);
    return true;
  }
  // The wheel: the zoom of a scope, or the next weapon; false: it is of the camera
  wheel(down) {
    const g = this.arms.gun;
    if (this.aiming && (g?.id === 34 || g?.id === 43)) { this.zoom = Math.max(ZOOM[g.id], Math.min(1, this.zoom * (down ? 1.2 : 1 / 1.2))); return true; }
    return !this.car && this.change(down ? 1 : -1);
  }
  // F or Enter with the aim up: the special blow of how he fights
  special() {
    if (this.car || !this.aims() || this.arms.fires || !this.free) return false;
    this.low = false;
    return this.hit(true);
  }
  hit(special = false) {
    // (with the saw in his hands who already goes somewhere, walking or running, only holds it ahead of him)
    const target = this.nearest(2.6, -0.2), k = this.w.walker, runs = k.speed > (this.weapon === 9 ? 1 : 4);
    if (target && !this.fists.busy && !(runs && this.weapon === 9)) { this.heading += wrap(Math.atan2(-(target.x - k.x), target.y - k.y) - this.heading); }
    return this.fists.hit({ special, moving: runs, target, held: this.weapon === 9 && this.pulled });
  }
  // Crouched or up again. Not while he runs, nor with what he cannot use crouched (a rocket launcher, the minigun, a grenade)
  get ducks() { const g = this.arms.gun; return !this.arms.fires || g.low || g.id === 41; }
  crouch() { const k = this.w.walker; if (this.low) this.low = false; else if (!this.car && k.mode === 'ground' && !this.w.moves.busy && !this.fists.busy && this.ducks && k.speed < 3.7) { this.low = true; this.stick = [0, 0]; } }
  aims() { const { keys } = this.w; return keys.has('Mouse2'); }
  pulls() { const { keys } = this.w; return keys.has('Mouse0') && (this.w.mouse.held || this.clicked) || keys.has('ControlLeft') || keys.has('ControlRight'); }
  // Whether his hands and his feet are his: not in the water, climbing, on the ground or getting into a vehicle
  get free() { const { w } = this; return !w.dead && !w.moves.busy && w.walker.mode === 'ground' && !w.walker.climb && !w.api.busy() && !w.tools.free && !w.going && !w.items?.menu; }

  // ------------------------------------------------------------- who he shoots at
  nearest(far, cone, yaw = this.car || this.aiming ? this.w.cam.yaw : this.w.walker.heading + Math.PI / 2) {
    const k = this.w.walker, fx = Math.cos(yaw), fy = Math.sin(yaw);
    let best = null, score = Infinity;
    for (const p of this.w.npcs?.all || []) {
      if (p.dead || p.away || (far < 5 && p.car) || (p.role === 'neutral' && p.proof && far > 5)) continue;
      const x = p.x - k.x, y = p.y - k.y, d = Math.hypot(x, y);
      if (d > far || Math.abs(p.z - k.z) > Math.max(1.5, far * 0.4)) continue;
      const c = (x * fx + y * fy) / (d || 1);
      if (c < cone && d > 0.6) continue;
      const s = d * (2 - c);
      if (s < score && (far < 5 || this.shots.sees(this, p, far + 5))) { score = s; best = p; }
    }
    return best;
  }
  // What the sight is over: a point of the map or somebody
  over() {
    const cam = app.vp.camera, first = this.w.cam.aim?.first;
    V.set(first ? 0 : SIGHT.x * 2 - 1, first ? 0 : 1 - SIGHT.y * 2, 0.5).unproject(cam);
    D.copy(V).sub(cam.position).normalize();
    // (from beside him on: what is between the camera and him is not aimed at)
    const k = this.w.walker, skip = first ? 0 : Math.max(0, (k.x - cam.position.x) * D.x + (k.y - cam.position.y) * D.y + (k.z + 1.4 - cam.position.z) * D.z);
    const ox = cam.position.x + D.x * skip, oy = cam.position.y + D.y * skip, oz = cam.position.z + D.z * skip, h = this.shots.trace(ox, oy, oz, D.x, D.y, D.z, FAR, this);
    this.on = h?.who || null;
    return h ? { x: h.x, y: h.y, z: h.z } : { x: ox + D.x * FAR, y: oy + D.y * FAR, z: oz + D.z * FAR };
  }

  // Where he shoots without aiming: straight ahead of heading h, only as high or as low as who is there
  ahead(h) {
    const k = this.w.walker, g = this.arms.gun, far = 60, x = -Math.sin(h), y = Math.cos(h), z = k.z + (this.low ? 0.75 : 1.4), p = g.thrown ? null : this.nearest(Math.min(far, g.range), 0.985, h + Math.PI / 2);
    const up = p ? (p.z + (p.down ? 0.3 : p.car ? 1.05 : 1.15) - z) / Math.max(1, Math.hypot(p.x - k.x, p.y - k.y)) : 0;
    return { x: k.x + x * far, y: k.y + y * far, z: z + Math.max(-0.7, Math.min(0.7, up)) * far };
  }

  // ------------------------------------------------------------- before he moves
  // keys: { f, r (1, 0 or -1: ahead and to the right), sprint, jump }. Returns { still (he does not walk), pace (no faster than this), slide (the way he goes
  // whatever the keys: { vx, vy, face }), steps (how his legs go: 'gun' | 'fists' | 'low'), nojump }, or null when he only walks
  before(dt, { f = 0, r = 0, sprint = false, jump = false } = {}) {
    const { w } = this, { hud, walker: k, cam } = w;
    if (!hud) return null;
    this.sync();
    if (this.burning) this.burn();
    const { arms, fists } = this, g = arms.gun, guns = arms.fires, goes = !!(f || r), was = this.pulled, pulled = this.pulled = this.pulls(), used = this.uses;
    this.clicked = false; this.uses = false;
    if (this.stun > 0) this.stun -= dt;
    if (this.low && (k.mode !== 'ground' || w.moves.busy || this.car || w.dead || !this.ducks)) this.low = false;
    if (!this.low) this.rolls = null;
    if (this.car) { this.aimOff(); this.fromCar(dt, pulled); return null; }
    this.drive = false;
    if (this.choking) this.choke(dt);
    if (!this.free) { this.aimOff(); arms.tick(dt, {}); if (!w.dead && !w.moves.busy) fists.tick(dt); else fists.stop(); return k.mode === 'water' ? { dive: pulled && !was } : null; }
    if (this.stun > 0) { this.aimOff(); arms.tick(dt, {}); return { still: true }; }
    // (up again with the key to jump or to sprint, and only that)
    if (this.low && (jump || (sprint && goes))) { this.low = false; return { pace: 'run', nojump: true }; }
    const fast = canSprint(this.weapon) && !g?.heavy, limit = fast ? null : { pace: 'run', nojump: !!g?.heavy };
    if (this.weapon === 40) {
      const busy = arms.throws;
      arms.tick(dt, {});
      if (pulled && !was && !busy) { this.shots.detonate(this); hud.guns.delete(40); hud.gun = hud.guns.get(39) > 0 ? 39 : this.under(40); }
      return busy ? this.stays() : null;
    }
    if (fists.busy) return this.strike(dt, guns, was);
    if (guns && g.thrown) return this.lob(dt, pulled, pulled && !was && !(sprint && goes), limit);
    if (arms.tail && arms.throws) { this.aimOff(); arms.tick(dt, {}); return this.stays(); }
    if (guns) {
      // (sprinting he neither aims nor shoots; with a weapon of two hands already up there is no sprint)
      const over = sprint && goes && fast && !(used && !g.arm), aim = this.aims() && !arms.empty && !over, fire = pulled && !over && (aim || !g.first);        // (what is aimed from his eyes does not shoot without that)
      if (aim) { cam.aim = { fov: (FOV[g.id] || 70) * (g.id === 34 || g.id === 43 ? this.zoom : 1), first: g.first || g.id === 43, low: this.low ? 0.55 : 0 }; this.aiming = true; } else this.aimOff();
      if (fire && arms.phase !== 'shoot' && g.id !== 43) { const near = this.nearest(WHIP, 0, k.heading + Math.PI / 2); if (near && !near.down) { arms.drop(); this.aimOff(); fists.hit({ whip: true, target: near, low: this.low }); return this.strike(dt, true, was); } }
      const uses = aim || fire || arms.phase === 'shoot' || arms.asked > 0, whole = !g.arm || this.low, body = cam.yaw - Math.PI / 2 - (aim && !g.first ? LEAN : 0);
      if (uses) this.shotAt = w.t;
      const to = aim ? this.over() : uses ? this.ahead(whole ? body : k.heading) : null;
      const how = uses && whole ? this.steps(dt, f, r, body, { fires: fire && !arms.loading, eyes: g.eyes && !cam.aim?.first }) : this.low ? this.sneak(dt, f, r) : null;
      arms.tick(dt, { aim: uses, fire, to, low: this.low, legs: this.low && (k.speed > 0.15 || !!this.rolls), moves: k.speed > 0.3, at: () => (arms.behind ? this.ahead(k.heading) : to) });
      if (how) { if (uses && !this.low) { this.uses = true; this.usedAt = w.t; } return how; }
      this.still();
      return uses ? { pace: 'run', nojump: aim } : limit;
    }
    // his fists, and what he swings with them
    this.aimOff();
    if (pulled && !was && w.vision?.use(this.weapon, this)) return { still: true };
    if (this.sneaks(dt, pulled && !was)) return { ...limit, nojump: true };
    arms.tick(dt, {});
    if (pulled && (!was || this.weapon === 9)) { this.low = false; this.hit(false); if (fists.busy) return this.strike(dt, false, true); }
    if (this.low) { fists.ready = 0; return this.sneak(dt, f, r); }
    fists.tick(dt);
    if (fists.ready > 0) { const how = this.guard(dt, f, r, sprint, jump || w.keys.has('ShiftLeft')); if (how) return how; }
    this.still();
    return this.aims() ? { ...limit, nojump: true } : limit;
  }
  still() { this.stick = [0, 0]; }
  // While a blow goes on: it takes him ahead, up to who is there; the next one of the combo is asked for with the button again
  strike(dt, armed, was) {
    const { fists, w } = this, k = w.walker, h = k.heading;
    // (each blow of the combo is a press of the button; with the saw it is enough to hold it)
    if (!armed && this.pulled && (!was || this.weapon === 9)) this.hit(false);
    if (fists.saws) fists.on.held = this.pulled;
    this.arms.tick(dt, {});
    if (!fists.tick(dt)) { if (w.anim === 'blow') w.anim = ''; return { slide: { vx: 0, vy: 0, face: h }, nojump: true }; }
    if (fists.runs) return { pace: 'run', nojump: true };
    w.anim = 'blow';
    const v = this.nearest(0.85, 0.5, h + Math.PI / 2) ? 0 : fists.lunge(dt) / Math.max(dt, 0.001);
    return { slide: { vx: -Math.sin(h) * v, vy: Math.cos(h) * v, face: h }, nojump: true };
  }
  // A grenade: a press throws it ahead of him, standing where he is, and the longer the button is held the farther it goes (ui/walkArms.js)
  lob(dt, pulled, starts, limit) {
    const { arms } = this;
    this.aimOff();
    arms.tick(dt, { fire: pulled, starts });
    return arms.throws ? this.stays() : limit;
  }
  stays() { return { slide: { vx: 0, vy: 0, face: this.wayOf(this.w.walker.heading) }, nojump: true }; }
  // The knife behind somebody who has not noticed him: held up with the aim, and one press of the button kills
  sneaks(dt, press) {
    const { w, arms, fists } = this, k = w.walker, p = this.weapon === 4 && this.aims() && !fists.on && fists.ready <= 0 ? this.nearest(BEHIND, 0.6, k.heading + Math.PI / 2) : null;
    const on = !!p && !p.down && !p.dead && !p.proof && !p.arms.up && Math.cos(p.heading - k.heading) > 0.5;
    this.knife = on ? Math.min(1, (this.knife || 0) + 8 * dt) : 0;
    if (on && press && this.knife > 0.5) {
      // (both of them where the two animations meet)
      const h = k.heading;
      this.knife = 0; arms.drop(); this.low = false;
      p.heading = h; p.x = k.x - Math.sin(h) * 0.62; p.y = k.y + Math.cos(h) * 0.62; p.moved = true;
      p.take(1e4, { by: this, weapon: 4, kind: 'stab', dx: -Math.sin(h), dy: Math.cos(h), lib: 'knife', name: 'KILL_Knife_Ped_Die' });
      this.gesture('knife', 'KILL_Knife_Player', 2.6);
      return true;
    }
    if (on) arms.top('knife', 'KILL_Partial', 0, this.knife);
    return on;
  }
  // Where the keys take him, from where the camera looks (h: none pressed)
  wayOf(h) { const { f, r } = this.w.axis || {}; return f || r ? this.w.cam.yaw - Math.PI / 2 - Math.atan2(r, f) : h; }
  // The keys as the stick of the game: it takes a moment to get to where they are
  push(dt, x, y) { const s = this.stick ||= [0, 0], n = Math.hypot(x, y) || 1, m = STICK * dt, go = (a, b) => a + Math.max(-m, Math.min(m, b - a)); s[0] = go(s[0], x / Math.max(1, n)); s[1] = go(s[1], y / Math.max(1, n)); return s; }

  // The steps of who faces where he aims: ahead, back and to the sides, one into the other
  steps(dt, f, r, face, { fires, eyes }) {
    const g = this.arms.gun;
    if (this.low) return this.crawl(dt, f, r, face, fires);
    if (!g.moveAim || (fires && !g.moveFire) || eyes) { this.still(); return { slide: { vx: 0, vy: 0, face }, steps: 'gun', nojump: true }; }
    const [x, y] = this.push(dt, r, f), sum = Math.abs(x) + Math.abs(y), rate = sum > 0.05 ? g.move * Math.hypot(x, y) : 0, side = sum > 0.05 ? x / sum : 0, on = sum > 0.05 ? y / sum : 0;
    this.layer(dt, GUN_STEPS, [on > 0 ? on : 0, on < 0 ? -on : 0, side < 0 ? -side : 0, side > 0 ? side : 0], rate, true);
    const v = rate * Math.min(1, this.layers.reduce((n, l) => n + l.w, 0));
    return { slide: this.way(face, side * STEP.side * v, on * STEP.ahead * v), steps: 'gun', nojump: true };
  }
  // Crouched with the aim up: ahead and back, and a roll to a side, that goes on to its end
  crawl(dt, f, r, face, fires) {
    const roll = this.rolls;
    if (roll) {
      roll.t += dt;
      const name = roll.to < 0 ? 'Crouch_Roll_L' : 'Crouch_Roll_R', a = pedRootAt('ped', name, roll.t - dt, A), b = a && pedRootAt('ped', name, Math.min(ROLL, roll.t), B), v = b ? (b.x - a.x) / Math.max(dt, 0.001) : roll.to * 3;
      if (roll.t >= ROLL) this.rolls = null;
      return { slide: this.way(roll.face, v, 0), steps: 'low', nojump: true };
    }
    const [x, y] = fires ? this.push(dt, 0, 0) : this.push(dt, r, f);
    if (!fires && Math.abs(x) >= 0.9 && Math.abs(y) < 0.1) { this.rolls = { to: Math.sign(x), t: 0, face }; this.still(); return { slide: { vx: 0, vy: 0, face }, steps: 'low', nojump: true }; }
    return this.creep(dt, y, face);
  }
  // Crouched with nothing to aim at: ahead, where the keys take him
  sneak(dt, f, r) { const [, y] = this.push(dt, 0, f || r ? 1 : 0); this.rolls = null; return this.creep(dt, y, this.wayOf(this.w.walker.heading)); }
  creep(dt, y, face) {
    const on = Math.abs(y) > 0.1, rate = on ? Math.max(0.6, Math.abs(y)) : 0;
    this.layer(dt, LOW_STEPS, [y > 0.1 ? 1 : 0, y < -0.1 ? 1 : 0], rate);
    return { slide: this.way(face, 0, on ? Math.sign(y) * rate * (y > 0 ? LOW.ahead : LOW.back) : 0), steps: 'low', nojump: true };
  }
  // His fists up after a blow: with the right button he goes round who is in front of him, without it he only goes ahead for a while. null: he puts them down
  // (and with the key to jump too he covers himself from the blows)
  guard(dt, f, r, sprint, covers) {
    const { fists, w } = this, c = stanceOf(this.weapon, fists.style), goes = !!(f || r), locks = this.aims();
    if (!c?.ready || (sprint && goes) || (!locks && f < 0)) { fists.ready = 0; return null; }
    if (locks && goes) fists.ready = Math.max(fists.ready, 1);
    if (locks && covers && fists.cover(dt)) { this.layer(dt, FIST_STEPS, [0, 0, 0, 0], 0); return { slide: { vx: 0, vy: 0, face: w.cam.yaw - Math.PI / 2 }, steps: 'fists', stance: c, nojump: true }; }
    const [x, y] = locks ? this.push(dt, r, f) : this.push(dt, 0, goes ? 1 : 0), ahead = Math.abs(y) >= Math.abs(x), n = Math.max(Math.abs(x), Math.abs(y)), on = n > 0.05 ? 1 : 0;
    this.layer(dt, FIST_STEPS, [ahead && y > 0 ? on : 0, ahead && y < 0 ? on : 0, !ahead && x < 0 ? on : 0, !ahead && x > 0 ? on : 0], n);
    return { slide: this.way(locks ? w.cam.yaw - Math.PI / 2 : this.wayOf(w.walker.heading), ahead ? 0 : Math.sign(x) * GUARD.side * n * on, ahead ? Math.sign(y) * GUARD.ahead * n * on : 0), steps: 'fists', stance: c, nojump: locks };
  }
  way(face, side, ahead) { const s = Math.sin(face), c = Math.cos(face); return { vx: c * side - s * ahead, vy: s * side + c * ahead, face }; }
  // How much of each step of a set there is now (want), on their way there; exact: they go as the stick does
  layer(dt, set, want, rate, exact = false) {
    if (this.set !== set) { this.set = set; this.layers = set.map(name => ({ name, t: 0, w: 0 })); }
    const m = 8 * dt;
    this.layers.forEach((l, i) => { l.w = exact && want[i] > 0 && this.layers.reduce((n, q) => n + q.w, 0) > 0.95 ? want[i] : l.w + Math.max(-m, Math.min(m, want[i] - l.w)); if (want[i] > 0) l.t += dt * rate; else if (l.w <= 0) l.t = 0; });
    const sum = this.layers.reduce((n, l) => n + l.w, 0);
    if (sum > 1) for (const l of this.layers) l.w /= sum;
  }
  // On his feet again after he died: nothing up, nothing left of what he was doing
  rise() { this.arms.drop(); this.fists.stop(); this.low = false; this.rolls = null; this.stun = 0; this.burning = 0; this.choking = null; this.usedAt = this.downAt = undefined; this.aimOff(); }
  aimOff() { if (this.aiming) { this.aiming = false; this.on = null; } this.w.cam.aim = null; }
  gesture(lib, name, secs) { const r = rigOf(this.ped); if (r) r.want = null; pedPlay(this.ped, { lib, name, loop: 0, freeze: 1, delta: 12, inPlace: true }); this.stun = secs; this.w.anim = 'gesture'; }
  // The animation of his body for how he goes (what before() gave): { want, play }, or null: the one of who walks
  legs(how) {
    const { fists, w } = this, k = w.walker;
    if (this.stun > 0) return { want: w.anim, play: null };
    if (fists.busy) return fists.runs ? null : { want: 'blow', play: null };
    if (this.low) {
      if (this.rolls) return { want: `roll:${this.rolls.to}`, play: { lib: 'ped', name: this.rolls.to < 0 ? 'Crouch_Roll_L' : 'Crouch_Roll_R', loop: 0, freeze: 1, delta: 8 } };
      if (this.set !== LOW_STEPS) this.layer(0, LOW_STEPS, [0, 0], 0);
      return { want: 'crouch', play: { lib: 'ped', name: 'WEAPON_crouch', loop: 0, freeze: 1, delta: 6, layers: this.layers } };
    }
    if (how?.steps === 'gun') { if (this.set !== GUN_STEPS) this.layer(0, GUN_STEPS, [0, 0, 0, 0], 0); return { want: 'gun', play: { lib: 'ped', name: 'Gun_stand', loop: 1, delta: 8, layers: this.layers } }; }
    if (how?.steps === 'fists') { const [lib, name] = blowClip(how.stance, how.stance.ready); return { want: `guard:${name}`, play: { lib, name, loop: 1, delta: 8, layers: this.layers } }; }
    this.set = null;
    // (the weapon goes down, and so do his fists)
    if (k.speed < 0.15 && w.t - (this.usedAt ?? -9) < 0.27 && this.arms.fires) return { want: 'gun:down', play: { lib: 'ped', name: 'Gun_2_IDLE', loop: 0, freeze: 1, delta: 8 } };
    if (k.speed < 0.15 && /^guard:FIGHT/i.test(w.anim)) this.downAt = w.t;
    if (k.speed < 0.15 && w.t - (this.downAt ?? -9) < 0.33) return { want: 'fists:down', play: { lib: 'ped', name: 'Fight2Idle', loop: 0, freeze: 1, delta: 8 } };
    return null;
  }

  // ------------------------------------------------------------- from a vehicle
  fromCar(dt, pulled) {
    const { w, arms } = this, c = w.cars.on, { keys, cam } = w, list = c.seat === 0 && armed(c.item.model);
    this.fists.stop();
    if (w.api.busy() || w.tools.held || w.dead) { arms.tick(dt, {}); return; }
    if (list) {
      if (this.drive) { arms.drop(); this.drive = false; }
      this.guns.tick(dt, c, (keys.has('Mouse0') && (w.mouse.held || this.clicked)) || keys.has('AltLeft') || keys.has('ControlRight'), keys.has('ControlLeft') || keys.has('Numpad0'), keys.has('Space'));
      this.gunned = true;
      return;
    }
    const gun = arms.gun, side = c.seat === 0 ? (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0) : 0, both = keys.has('KeyQ') && keys.has('KeyE');
    const can = gun && !arms.empty && !c.drv.flies && (c.seat === 0 ? WHEEL_GUNS.has(gun.id) && side && !both : SEAT_GUNS.has(gun.id));
    this.drive = !!can && (c.seat !== 0 || pulled || this.w.t - this.shotAt < 1.2);
    if (!can || !(pulled || arms.up)) { arms.tick(dt, {}); return; }
    if (pulled) this.shotAt = w.t;
    // (beside him, where the camera looks)
    const yaw = cam.yaw + (c.seat === 0 ? side * Math.PI / 2 : 0), target = this.nearest(LOCK, 0.6), p = target ? { x: target.x, y: target.y, z: target.z + 1.1 } : { x: this.x + Math.cos(yaw) * 50, y: this.y + Math.sin(yaw) * 50, z: this.z + 1.2 + Math.sin(cam.pitch + 0.1) * 50 };
    arms.tick(dt, { aim: pulled, fire: pulled, to: p, seated: true, legs: true, at: () => p });
  }

  // ------------------------------------------------------------- what is done to him
  take(n, how = {}) {
    const { w } = this;
    if (w.dead || this.away || how.by?.role === 'guard') return;                     // (a protector never hurts him, as in the mod)
    if (how.by && !how.by.player) w.npcs?.hate(how.by);
    // (covering himself, the blows from ahead do nothing to him)
    if (how.kind === 'blow' && this.fists.covered && hurtFrom(this.heading, how.dx, how.dy) === 0) return;
    if (how.kind === 'bullet') this.feels(how);
    else if (how.kind === 'car') { if (!this.car) w.moves.throw({ x: this.x, y: this.y, z: this.z, vx: how.vx, vy: how.vy, vz: how.vz, heading: this.heading }); this.fists.stop(); } else if (how.kind === 'blow' && !this.car && this.free && w.t >= this.shyAt) {
      this.shyAt = w.t + (how.strong ? 2.5 : 1.1);
      this.fists.stop(); this.arms.drop();
      if (how.strong && how.name) w.moves.throw({ x: this.x, y: this.y, z: this.z, vx: how.dx * 2.2, vy: how.dy * 2.2, vz: 1, heading: this.heading }); else if (how.name) this.gesture(how.lib, how.name, 0.4);
    }
    if (this.hurt(n)) return;
    if (how.kind !== 'gas') this.shots.cry(this);
  }
  // A shot only bends him, and he goes on with what he does; not every one of them is felt
  feels(how) {
    const { w } = this, k = w.walker;
    if (how.first === false || this.car || w.moves.busy || w.t < this.shyAt || k.mode === 'climb') return;
    const stands = how.strong && k.mode === 'ground' && k.speed < 0.3 && !this.low && !this.aiming;
    this.shyAt = w.t + (stands || how.weapon === 31 ? 2.5 : 1.5);
    pedFlinch(this.ped, this.felt = shotFelt(how.part, hurtFrom(this.heading, how.dx, how.dy), stands, this.felt));
  }
  // An explosion throws him through the air: he lands on his feet, or lies there when he dies of it
  thrown(vx, vy, vz) {
    const { w } = this, k = w.walker;
    if (w.dead || w.moves.busy || this.away || this.car || k.mode === 'water') return;
    this.fists.stop(); this.arms.drop();
    k.blow(vx, vy, vz); w.blown = w.t;
  }
  alight(by) {
    const { w } = this;
    if (w.dead || this.away || this.car) return;
    if (!(this.burning > w.t)) this.flame = this.shots.fx.play('fire_med', [0, 0, -0.1], { node: w.holder, seconds: BURNS + 0.4 });
    this.burning = w.t + BURNS; this.burnBy = by;
  }
  burn() { const { w } = this; if (w.t >= this.burning || w.dead || w.walker.mode === 'water') { this.out(); return; } if (w.t >= (this.burnAt || 0)) { this.burnAt = w.t + 0.4; this.hurt(3.3); } }
  out() { this.burning = 0; if (this.flame) { this.shots.fx.stop(this.flame); this.flame = null; } }
  // The gas: he coughs until a while after the last breath of it, and stands out of breath for as long as he coughed
  cough(by, n = 1) {
    const { w } = this;
    if (w.dead || this.away || this.car) return;
    this.hurt(n);
    const c = this.choking ||= { from: w.t, tired: 0 };
    if (c.tired) { c.tired = 0; c.from = w.t; c.pose = ''; }
    c.until = w.t + CHOKES[0] + Math.random() * (CHOKES[1] - CHOKES[0]);
  }
  choke(dt) {
    const c = this.choking, { w } = this;
    if (!this.free || this.car) { this.choking = null; return; }
    if (w.t < c.until) {
      if (c.pose !== 'cough') { c.pose = 'cough'; this.fists.stop(); this.arms.drop(); const r = rigOf(this.ped); if (r) r.want = null; pedPlay(this.ped, { lib: 'ped', name: 'gas_cwr', loop: 1, delta: 4, rate: 0.75 + Math.random() * 0.25, inPlace: true }); w.anim = 'gesture'; }
      this.stun = Math.max(this.stun, 0.1);
      return;
    }
    if (!c.tired) c.tired = w.t + Math.min(10, w.t - c.from);
    const { f, r } = w.axis || {};
    if (w.t >= c.tired || f || r || this.pulls() || this.aims()) { this.choking = null; if (w.anim === 'gesture') w.anim = ''; return; }
    if (c.pose !== 'tired') { c.pose = 'tired'; pedPlay(this.ped, { lib: 'ped', name: 'IDLE_tired', loop: 1, delta: 4, inPlace: true }); w.anim = 'gesture'; }
    this.stun = Math.max(this.stun, 0.1);
  }

  // ------------------------------------------------------------- the sight, over the screen
  // (running towards the camera with one weapon in each hand he does not aim: there is none)
  draw(dt = 0) {
    const { arms } = this, g = arms.gun, on = this.aiming && !this.w.filming && !arms.behind, cam = app.vp.camera;
    if (!this.gunned) this.guns.idle(dt, on && g?.id === 36 && !arms.empty && this.w.cam.aim?.first ? { from: cam.position, dir: cam.getWorldDirection(D).toArray() } : null);
    this.gunned = false;
    this.sight.draw(dt, on ? g : null, { low: this.low, first: !!this.w.cam.aim?.first, over: this.on });
  }
  // The vehicle a rocket of his would follow now
  locked() { return this.guns.locked ? this.guns.target : null; }
  // Another body (another skin): the arms start again
  dressed() { this.arms.pose = null; this.arms.w = 0; this.fists.stop(); }
  dispose() { this.arms.drop(); this.fists.stop(); this.out(); this.guns.dispose(); this.sight.dispose(); }
}
const GUN_STEPS = ['GunMove_FWD', 'GunMove_BWD', 'GunMove_L', 'GunMove_R'], FIST_STEPS = ['FightSh_FWD', 'FightSh_BWD', 'FightSh_Left', 'FightSh_Right'], LOW_STEPS = ['GunCrouchFwd', 'GunCrouchBwd'];
const A = {}, B = {};
