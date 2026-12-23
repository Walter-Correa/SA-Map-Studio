// SPDX-License-Identifier: MPL-2.0
// What the characters of a Singleplayer project do in "Test in editor", as in its mod (formats/cleo.js): the neutral ones stay where they are, the
// protectors keep near the player (or their place), get into his vehicle when he sounds the horn and fight who is against him, the enemies attack him.
import { Mind } from './walkMind.js';

const SEE = { enemy: 35, lost: 60, chase: 100, guard: 60 };    // m (lost: where an enemy that keeps its place lets go of the player)
const RING = 5, FAR = 100, KILL_TIME = 15;              // m around the player, m to be brought back to him, s until a protector lets go of who it does not reach
const RATE = { enemy: 70, guard: 100 };                 // how often they shoot (the script tells the game the same)
const MOST = 2;                                         // protectors on the same enemy

export class Role extends Mind {
  constructor(p, crowd, i) { super(p, crowd); this.i = i; this.start(); }
  start() { Object.assign(this, { target: null, since: 0, nextAt: 0, spared: false, hates: this.hates || new Set() }); this.hates.clear(); }
  get follows() { return !!this.p.a.follow; }
  get pace() { return this.p.a.runFast === false ? 'run' : 'sprint'; }
  attacked(by) {
    if (!by || by === this.p) return;
    if (by.player) this.spared = false;
    if (this.p.role === 'enemy') { if (!by.player) this.target = by; } else if (this.p.role === 'guard' && !by.player) this.crowd.hate(by);
  }
  died() { this.target = null; }

  tick(dt) {
    const { p, crowd } = this, { me } = crowd;
    if (p.role === 'neutral') {
      // (nothing takes it from its place for long: it is put there again, once the player who pushed it is out of the way)
      const h = p.home, free = Math.hypot(h.x - me.x, h.y - me.y) > 1.5;
      if (free && Math.hypot(h.x - p.x, h.y - p.y) > 0.5) Object.assign(p, { x: h.x, y: h.y, z: h.z - 1, heading: h.rz, k: null, moved: true, fresh: true, anim: '' });
      p.stand(dt); return;
    }
    if (this.now >= this.nextAt) { this.nextAt = this.now + 0.4; this.choose(me); }
    const t = this.target;
    if (t && !t.dead && !t.away) {
      const far = p.arms.gun?.reach || 30;
      this.fight(dt, t, {
        range: far, near: Math.max(3, far / 2), pace: this.pace, reach: 1.3, goes: p.role === 'enemy' ? true : this.follows || p.far(p.home) < 40, kind: 'normal',
        good: p.role === 'guard' ? 1 : 0.8, rate: RATE[p.role], ducks: true, every: 0.25, drive: !!p.car, walk: false,
      });
      return;
    }
    if (p.role === 'guard' && this.follows) this.keeps(dt, me); else this.home(dt);
  }
  // Who it fights now
  choose(me) {
    const { p, crowd } = this, t = this.target;
    if (p.role === 'enemy') {
      if (t && !t.player && !t.dead && p.far(t) < 40) return;
      const d = p.far(me), chase = this.follows;
      if (me.dead && t === me) this.spare(); else this.forgive(me, SEE.enemy * 1.2);
      const open = !this.spared && !me.dead && !me.away && (d < (t === me ? SEE.lost : SEE.enemy) || (chase && d < SEE.chase && !me.inside));
      this.target = open ? me : null;
      return;
    }
    if (t && (t.dead || t.away || p.far(t) > SEE.guard + 15 || this.now - this.since > KILL_TIME)) { this.target = null; this.skip = t; this.skipFor = this.now + 6; }
    if (this.target) return;
    // the enemies of the player around it, the nearest first, spread among the protectors
    let best = null, near = SEE.guard;
    for (const q of crowd.all) {
      if (q === p || q.dead || q.away || (q === this.skip && this.now < this.skipFor)) continue;
      if (q.role !== 'enemy' && !crowd.hated.has(q)) continue;
      const d = Math.min(p.far(q), this.follows ? Math.hypot(q.x - me.x, q.y - me.y) + 5 : 1e9);
      if (d > near || crowd.all.filter(o => o !== p && o.mind?.target === q).length >= MOST) continue;
      if (p.arms.fires && !crowd.shots.sees(p, q, SEE.guard)) continue;
      near = d; best = q;
    }
    if (best) { this.target = best; this.since = this.now; }
  }
  // Its place around the player
  keeps(dt, me) {
    const { p, crowd } = this, ring = RING + 2 * Math.floor(this.i / 10), a = this.i * 0.6283;
    if (p.car) { if (!crowd.horned || p.car.uid !== me.car?.uid) { p.getOut(); } return; }
    if (crowd.horned && me.car) {
      const seat = crowd.freeSeat(me.car.uid);
      if (seat > 0) {
        const n = crowd.carNode(me.car.uid), h = n.rotation.z, s = (seat % 2 ? 1 : -1) * 1.5;
        if (p.go(dt, n.position.x + Math.cos(h) * s, n.position.y + Math.sin(h) * s, this.pace, 1)) { crowd.live.sound.play('door', p.x, p.y, p.z, 1, { model: me.car.item.model }); p.sit(me.car, seat); }
        return;
      }
    }
    const d = p.far(me);
    if (d > FAR && !me.flying) {
      const back = (200 + (this.i * 37) % 140) * Math.PI / 180, r = me.car ? 10 : 3, x = me.x + Math.cos(back) * r, y = me.y + Math.sin(back) * r, g = crowd.floor(x, y, me.z, 2, 6);
      if (g) { Object.assign(p, { x, y, z: g.z, k: null, moved: true }); p.stand(dt); return; }
    }
    const x = me.x + ring * Math.cos(a), y = me.y + ring * Math.sin(a), l = Math.hypot(x - p.x, y - p.y);
    if (l < 1.2 || (this.stays && l < 4)) { this.stays = true; p.stand(dt); return; }
    this.stays = false;
    p.go(dt, x, y, l > 9 ? this.pace : l > 3 ? 'run' : 'walk', 0.9);
  }
  home(dt) {
    const { p } = this;
    if (p.car) { p.getOut(); return; }
    if (p.settle(dt, 'walk', 1.2)) p.stand(dt);
  }
  dispose() { }
}
