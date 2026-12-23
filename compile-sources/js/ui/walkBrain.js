// SPDX-License-Identifier: MPL-2.0
// What a NPC of open.mp does in "Test in editor", by the same rules as the script the project exports (editor/ompNpc.js): its path, its recording, the
// streets, guarding, following the player, fighting or fleeing when it is hurt, going back to what it did, and every action of the points of a path.
import { app } from './common.js';
import { npcRun } from '../editor/npcOverlay.js';
import { npcSpeed, MOVE_MPS } from '../editor/ompNpc.js';
import { streetGraph, npcDrives } from '../editor/npcRoute.js';
import { pedMove } from '../world/pedAnim.js';
import { Mind, Ride } from './walkMind.js';

const D2R = Math.PI / 180;
const FREE = 450;                       // m: the streets read around a NPC that walks them with no limit
const AIM = { body: 0, head: 0.5, legs: -0.6 };
const PACE = { walk: 'walk', jog: 'run', sprint: 'sprint', drive: 'run', auto: 'run' };
const SPECIAL = {
  1: ['ped', 'WEAPON_crouch', 0], 5: ['dancing', 'dnce_M_a', 1], 6: ['dancing', 'dnce_M_b', 1], 7: ['dancing', 'dnce_M_c', 1], 8: ['dancing', 'dnce_M_d', 1], 10: ['ped', 'handsup', 0],
  11: ['ped', 'phone_talk', 1], 12: ['ped', 'SEAT_idle', 1], 13: ['ped', 'phone_out', 0], 20: ['BAR', 'dnk_stndM_loop', 1], 21: ['SMOKING', 'M_smk_loop', 1], 22: ['BAR', 'dnk_stndM_loop', 1], 23: ['BAR', 'dnk_stndM_loop', 1],
  24: ['ped', 'IDLE_tired', 1], 25: ['CARRY', 'crry_prtial', 0], 68: ['PAULNMAC', 'Piss_loop', 1],
};

export class Brain extends Mind {
  constructor(p, crowd) { super(p, crowd); this.n = p.n; this.jobs = []; this.start(); }
  get drives() { return npcDrives(this.p.a); }

  // From its place, as after it spawns
  start() {
    const { p, n } = this;
    this.stopRun();
    this.forget();
    Object.assign(this, { state: '', mode: n.mode, order: null, target: null, left: null, spared: false, untilAt: 0, waits: 0, clock: 0, began: n.startWhen === 'create' });
    this.jobs.length = 0;
    this.ride?.stop(); this.ride = null;
    if (n.vehicle) {
      const rec = this.crowd.rec(n.vehicle.uid);
      if (rec) { p.sit(rec, n.vehicle.seat); if (this.drives) this.ride = new Ride(this.crowd, p, n.vehicle.uid); }
      this.crowd.siren(n.vehicle.uid, !!n.vehicle.siren && this.drives);
    }
    if (n.surf?.uid) this.surf = n.surf;
    this.runs();
    if (this.mode === 'wander') this.streets();
    if (n.special) this.act({ t: 'special', id: n.special });
  }
  // Along its path or its recording, from the beginning
  runs() { const { p } = this; this.clock = 0; this.run = this.mode === 'path' || this.mode === 'playback' ? npcRun(p.uid, { onActs: (acts) => this.acts(acts), ped: () => p.ped }) : null; }
  stopRun() { this.run = null; this.runAt = null; }
  // Its vehicle blew up and is back in its place, as good as new, with him still in it: he drives it again
  carBack(uid) { if (this.ride?.uid !== uid || this.p.dead || !this.p.car) return; this.ride.take(); this.ride.v = 0; if (!this.state) { this.runs(); this.way = null; } }
  died() { this.jobs.length = 0; this.order = null; this.ride?.stop(); }

  // ------------------------------------------------------------- every frame
  tick(dt) {
    const { p, crowd, n } = this, me = crowd.me;
    if (this.jobs.length) this.jobs = this.jobs.filter((j) => { if (j.at > this.now) return true; this.act(j.x); return false; });
    if (!this.began) { if (!crowd.close(p, 150)) return; this.began = true; }
    this.forgive(me, n.range * 1.2);
    if (this.surf && !this.state) { this.onTop(); if (!p.car) return; }
    if (this.going) { this.toCar(dt); return; }
    if (this.order && !this.state) { this.obey(dt); return; }
    switch (this.state) {
      case 'fight': this.hits(dt, me); return;
      case 'flee': this.flees(dt, me); return;
      case 'alert':
        this.idle(dt);
        if (p.far(me) < n.fleeDist * 0.5) this.flee(me); else if (this.now >= this.untilAt) this.set('wait', n.fleeWait);
        return;
      case 'wait': this.idle(dt); if (this.now >= this.untilAt) this.back(); return;
      case 'back': this.returns(dt); return;
      default: this.usual(dt, me);
    }
  }
  set(state, secs = 0) { this.state = state; this.untilAt = this.now + secs; this.forget(); }
  idle(dt) { if (this.p.car) { if (this.ride) this.ride.go(dt, [], 0); } else this.p.stand(dt); }
  // What it does when nothing bothers it
  usual(dt, me) {
    const { p, n } = this, sees = !me.dead && !me.away;
    if (this.run) {
      // (off his path, by a door or a blow: he walks back to it first)
      const at = this.runAt;
      if (at && !p.car && Math.hypot(at.x - p.x, at.y - p.y) > 0.35) { p.go(dt, at.x, at.y, 'walk', 0.3); if (Math.hypot(at.x - p.x, at.y - p.y) <= 0.35) p.anim = 'run'; return; }
      this.clock += dt;
      if (this.ride?.wrecked) { this.run = null; return; }
      if (!this.run.step(this.clock * 1000)) { this.run = null; if (!p.car) { pedMove(p.ped, 'idle'); p.post = { x: p.x, y: p.y, z: p.z + 1, rz: p.heading }; } }
      if (!p.car) { p.read(); this.runAt = { x: p.x, y: p.y }; } else this.runAt = null;
      if (this.ride) this.ride.follow(dt);
      if (p.car) p.rideOn();
      return;
    }
    if (this.mode === 'wander') { this.wanders(dt); return; }
    if (this.mode === 'guard') { if (sees && !this.spared && p.far(me) < n.range) { this.fight(me); return; } if (p.settle(dt, PACE[n.returnMove])) p.stand(dt); return; }
    if (this.mode === 'follow') { this.follows(dt, me, sees); return; }
    if (!p.car && !p.settle(dt, PACE[n.returnMove])) return;
    this.idle(dt);
    if (n.look && !p.car) {
      if (sees && p.far(me) < n.range) { this.looked = true; p.face(me.x, me.y, dt, 5); } else if (this.looked) { this.looked = false; p.heading = p.home.rz; p.moved = true; }
    }
  }

  // ------------------------------------------------------------- the streets
  streets() {
    const { p, n } = this, had = n.wanderLimit !== 'free' && n.streets?.nodes?.length ? n.streets : null;
    this.graph = had; this.node = -1;
    if (had) return;
    const a = { ...p.a, npc: { ...n, wanderLimit: 'radius', wanderRadius: FREE } };
    streetGraph(a, app.project).then((g) => { if (!this.crowd.gone && g.nodes.length) this.graph = g; }).catch(() => { });
  }
  wanders(dt) {
    const { p, n } = this, g = this.graph, car = !!this.ride;
    if (!g?.nodes.length) { this.idle(dt); return; }
    const way = this.way ||= [];
    while (way.length < (car ? 4 : 2)) {
      if (this.node < 0) {
        let best = 0, bd = Infinity;
        g.nodes.forEach(([x, y, z], i) => { const d = Math.hypot(x - p.x, y - p.y, (z - 1 - p.z) * 2); if (d < bd) { bd = d; best = i; } });
        this.node = best; this.from = -1;
        way.push(at(g.nodes[best]));
      }
      const out = g.adj[this.node] || [], on = out.filter(([j]) => j !== this.from), pick = (on.length ? on : out)[Math.floor(Math.random() * (on.length || out.length))];
      if (!pick) { this.node = -1; if (way.length) break; this.idle(dt); return; }
      const [j, ox, oy] = pick, q = at(g.nodes[j]), here = at(g.nodes[this.node]);
      if (ox || oy) way.push({ x: here.x + ox, y: here.y + oy, z: here.z });
      way.push({ x: q.x + ox, y: q.y + oy, z: q.z });
      this.from = this.node; this.node = j;
    }
    if (car) { if (this.ride.wrecked) return; this.ride.go(dt, way, npcSpeed(n, true)); p.rideOn(); } else if (!p.car && p.glide(dt, way[0], npcSpeed(n, false))) way.shift();
  }

  // ------------------------------------------------------------- after the player
  follows(dt, me, sees) {
    const { p, n } = this, d = p.far(me), car = !!this.ride, stop = car ? Math.max(6.5, n.followDist + 4) : n.followDist + 0.6;
    if (!sees || d > n.followRange) { this.forget(); this.idle(dt); return; }
    // (it stops near him, and starts again when he is some way off)
    if (d < stop || (this.stays && d < stop + 1.5)) { this.stays = true; this.forget(); this.idle(dt); if (!p.car) p.face(me.x, me.y, dt, 4); return; }
    this.stays = false;
    if (car) {
      if (this.ride.wrecked) return;
      if (!this.way || this.now > (this.againAt || 0)) { this.againAt = this.now + 4; this.asked = ''; this.ask(me, true, n.lane); }
      const way = this.way?.length ? this.way : d < 60 ? [{ x: me.x, y: me.y, z: null }] : [];
      this.ride.go(dt, way, Math.max(npcSpeed(n, true), me.car ? Math.min(40, me.car.drv?.speed || 0) : 0));
      p.rideOn();
      return;
    }
    if (p.car) return;
    const type = n.moveType === 'auto' || n.moveType === 'drive' ? d > 18 ? 'sprint' : d > 5 ? 'jog' : 'walk' : n.moveType, mps = n.speed > 0 ? n.speed : MOVE_MPS[type];
    if (d > 45) {
      if (this.now > (this.againAt || 0)) { this.againAt = this.now + 5; this.asked = ''; this.ask(me); }
      if (this.way?.length) { this.along(dt, mps); return; }
    } else if (this.way) this.forget();
    p.go(dt, me.x, me.y, PACE[type], stop * 0.8);
  }

  // ------------------------------------------------------------- the fight
  fight(me) {
    if (me.away) return;
    if (this.state !== 'fight') { this.leave(); this.set('fight'); this.from0 = { x: this.p.x, y: this.p.y, z: this.p.z }; }
    this.order = null;
    this.target = me;
  }
  // What it leaves for later: where it is
  leave() { const { p } = this; if (!this.state || !this.left) this.left = { x: p.x, y: p.y, z: p.z + 1, h: p.heading, car: p.car && { uid: p.car.uid, seat: p.seat } }; }
  hits(dt, me) {
    const { p, n } = this, d = p.far(me);
    // (out of its vehicle first)
    if (p.car) { this.ride?.stop(); this.ride = null; p.getOut(); }
    const gone = n.leash > 0 && Math.hypot(p.x - this.from0.x, p.y - this.from0.y, p.z - this.from0.z) > n.leash, gun = p.arms.fires && !p.arms.empty, reach = gun ? n.shootDist : n.meleeReach + 0.3;
    if (me.dead) this.spare();
    if (me.dead || me.away || (gone && d > reach) || d > (n.giveUp > 0 ? n.giveUp : n.mode === 'guard' ? n.range * 1.5 : 60)) { this.back(); return; }
    if (p.arms.empty && p.arms.fires && !p.arms.loading) {
      if (n.noAmmo === 'flee') { this.flee(me); return; }
      if (n.noAmmo === 'stay') { p.stand(dt); p.face(me.x, me.y, dt, 6); return; }
      p.give(0, 0);
    }
    this.fightStep(dt, me, {
      range: n.shootDist, walk: n.aimMove === 'walk', pace: PACE[n.chaseMove], reach: n.meleeReach, goes: n.chase && !gone, kind: n.meleeKind, every: n.meleeTime > 0 ? n.meleeTime / 1000 : 0,
      good: n.accuracy >= 0 ? n.accuracy : 0.85, aimZ: AIM[n.aimAt] || 0,
    });
  }
  fightStep(dt, t, o) { super.fight(dt, t, o); }
  attacked(by, how) {
    const { p, n } = this, me = this.crowd.me;
    if (how?.kind === 'blow') p.arms.drop();
    if (by === me) this.spared = false;
    if (by !== me || this.state === 'fight' || this.state === 'flee') return;
    if (n.onDamage === 'fight' || n.mode === 'guard') this.fight(me); else if (n.onDamage === 'flee') this.flee(me);
  }

  // ------------------------------------------------------------- away from him
  flee(me) {
    const { p, n } = this;
    this.leave();
    this.order = null;
    if (p.car && !this.ride) p.getOut();
    this.set('flee');
    const dx = p.x - me.x, dy = p.y - me.y, l = Math.hypot(dx, dy) || 1, far = n.fleeDist * 1.4 + 10;
    this.goal = { x: p.x + dx / l * far, y: p.y + dy / l * far, z: p.z };
    this.ask(this.goal, !!this.ride, n.lane);
    this.fledAt = this.now;
  }
  flees(dt, me) {
    const { p, n } = this, mps = MOVE_MPS[n.fleeMove] || MOVE_MPS.sprint;
    if (p.far(me) > n.fleeDist || this.now - this.fledAt > 40) { this.set('alert', n.fleeAlert); return; }
    if (this.ride) { if (!this.ride.wrecked && this.way?.length) this.ride.go(dt, this.way, Math.max(16, npcSpeed(n, true))); p.rideOn(); return; }
    // (a way that starts towards him is no way out)
    const w = this.way?.[0], bad = w && Math.hypot(w.x - me.x, w.y - me.y) < p.far(me) - 1 && Math.hypot(w.x - p.x, w.y - p.y) > 2;
    if (this.way?.length && !bad) { if (this.along(dt, mps)) this.flee(me); return; }
    if (p.go(dt, this.goal.x, this.goal.y, PACE[n.fleeMove], 1)) this.flee(me);
  }

  // ------------------------------------------------------------- back to what it did
  back() {
    const { p } = this, left = this.left;
    this.target = null; this.aims = false;
    if (!left) { this.state = ''; return; }
    this.set('back');
    if (left.car && !p.car) { this.going = { uid: left.car.uid, seat: left.car.seat, back: true }; this.state = ''; this.left = null; return; }
    const place = p.post || p.home, home = this.mode === 'guard' || this.mode === 'idle' ? { ...place, h: place.rz } : left;
    this.goal = home;
    if (Math.hypot(home.x - p.x, home.y - p.y) > 45) this.ask(home, false);
  }
  returns(dt) {
    const { p, n, crowd } = this, g = this.goal, mps = MOVE_MPS[n.returnMove] || MOVE_MPS.walk;
    if (this.mode === 'guard' && !this.spared && !crowd.me.dead && p.far(crowd.me) < n.range && !(n.leash > 0 && Math.hypot(p.x - g.x, p.y - g.y) > n.leash * 0.5)) { this.fight(crowd.me); return; }
    if (this.ride) { this.state = ''; this.left = null; return; }
    if (this.mode === 'follow' || this.mode === 'wander') { this.state = ''; this.left = null; this.node = -1; this.forget(); return; }
    if (this.way?.length && Math.hypot(g.x - p.x, g.y - p.y) > 12) { this.along(dt, mps); return; }
    if (!p.go(dt, g.x, g.y, PACE[n.returnMove], 0.25)) return;
    p.x = g.x; p.y = g.y; p.z = g.z - 1; p.heading = g.h; p.k = null; p.moved = true; p.put();
    if (g.rz !== undefined) { p.fresh = true; p.strays = false; p.anim = ''; p.stand(0); if (n.special) this.act({ t: 'special', id: n.special }); }
    this.state = ''; this.left = null; this.forget();
    if (this.run) p.anim = 'run';
  }

  // ------------------------------------------------------------- the actions of the points
  // Each one after the waits before it
  acts(list) {
    let at = this.now + 0.01;
    for (const x of list) { if (x.t === 'wait') at += x.ms / 1000; else this.jobs.push({ at, x }); }
  }
  act(x) {
    const { p, crowd } = this, { x: X, y: Y, z: Z } = x;
    switch (x.t) {
      case 'anim': p.play(String(x.lib).toLowerCase(), x.name, { loop: !!x.loop, freeze: !!x.freeze, delta: x.delta, time: x.time }); break;
      case 'clearAnim': p.anim = ''; pedMove(p.ped, 'idle'); break;
      case 'special': { const s = SPECIAL[x.id]; if (s) p.play(s[0].toLowerCase(), s[1], { loop: !!s[2] }); else { p.anim = ''; pedMove(p.ped, 'idle'); } break; }
      case 'face': p.heading = x.angle * D2R; p.moved = true; p.put(); break;
      case 'rotate': p.heading = x.rz * D2R; p.moved = true; p.put(); break;
      case 'lookAt': p.face(X, Y); p.put(); break;
      case 'aim': this.order = { kind: 'aim', x: X, y: Y, z: Z, shoot: !!x.shoot }; break;
      case 'shoot': this.order = { kind: 'aim', x: X, y: Y, z: Z, shoot: true, once: p.arms.ammo, until: this.now + 1.5 }; break;
      case 'stopAim': this.order = null; break;
      case 'melee': this.order = { kind: 'melee', special: !!x.secondary, until: x.time > 0 ? this.now + x.time / 1000 : 0, once: !(x.time > 0) }; break;
      case 'stopMelee': this.order = null; p.fists.stop(); break;
      case 'enterVeh': if (!p.car) this.going = { uid: x.veh, seat: x.seat | 0, move: x.move }; break;
      case 'putInVeh': this.getIn(x.veh, x.seat | 0); break;
      case 'exitVeh': case 'removeVeh': if (p.car) { this.ride?.stop(); this.ride = null; p.getOut(); this.run?.board(null, { x: p.x, y: p.y, z: p.z + 1 }); this.runAt = null; } break;
      case 'siren': if (p.car) crowd.siren(p.car.uid, !!x.on); break;
      case 'vehHealth': { const c = p.car && crowd.shots.car(p.car.uid); if (c) crowd.live.carFx.wear(c).health = Math.max(1, x.health); break; }
      case 'weapon': p.give(x.id, x.ammo > 0 ? x.ammo : 0); break;
      case 'weaponState': if (x.state === 0) p.arms.clip = 0; break;
      case 'keys': if (x.keys & 32) this.jumps(); if (x.keys & 4) this.order = { kind: p.arms.fires ? 'aim' : 'melee', ahead: true, shoot: true, until: this.now + 0.8 }; if (x.keys & 2) this.act({ t: 'special', id: 1 }); break;
      case 'velocity': p.fall = { t: 0, vx: X ?? x.vx * 50, vy: x.vy * 50, vz: x.vz * 50, up: 0, face: false }; p.fall.vx = x.vx * 50; p.down = false; break;
      case 'teleport': Object.assign(p, { x: X, y: Y, z: Z - 1, k: null, moved: true }); p.put(); break;
      case 'interior': p.place = { ...p.place, interior: x.id }; break;
      case 'world': p.place = { ...p.place, world: x.id }; break;
      case 'health': p.health = Math.max(0, x.value); if (!p.health) p.die(); break;
      case 'armour': p.armour = Math.max(0, x.value); break;
      case 'skin': crowd.reskin(p, x.id); break;
      case 'playback': this.replay(x.rec, x.fromNpc); break;
      case 'wander': this.stopRun(); this.mode = 'wander'; this.streets(); break;
      case 'surf': this.surf = { uid: x.veh, ox: x.ox, oy: x.oy, oz: x.oz }; break;
      case 'stopSurf': this.surf = null; break;
      case 'kill': p.die(); break;
      case 'say': crowd.log(`${p.name}: ${x.text}`); break;
      case 'stop': this.stopRun(); this.mode = 'idle'; if (!p.car) { p.anim = ''; p.stand(0); p.post = { x: p.x, y: p.y, z: p.z + 1, rz: p.heading }; } break;
    }
    app.vp.requestRender();
  }
  jumps() { const { p } = this; if (p.car) return; const k = p.feet(); k.update(0.016, { dx: 0, dy: 0, pace: 'run', jump: true }); }
  replay(rec, fromNpc) {
    const { p } = this, a = { ...p.a, x: p.x, y: p.y, z: p.z + 1, npc: { ...p.n, mode: 'playback', rec, recFromNpc: !!fromNpc, recLoop: false } };
    this.run = npcRun(p.uid, { onActs: (acts) => this.acts(acts), as: a, ped: () => p.ped });
    this.clock = 0;
  }
  // An order goes on until another one, or until its time ends
  obey(dt) {
    const { p } = this, o = this.order;
    if ((o.until && this.now > o.until) || (o.once !== undefined && o.once !== true && o.once !== false && p.arms.ammo < o.once)) { this.order = null; p.want = null; return; }
    const walks = !!this.run && !this.run.waiting && !p.car;
    if (walks) this.usual(dt, this.crowd.me);
    if (o.kind === 'melee') {
      if (o.once && o.did && !p.fists.busy) { this.order = null; return; }
      if (!p.fists.busy || p.fists.on.t > 0.2) o.did = p.fists.hit({ special: o.special }) || o.did;
      return;
    }
    const t = o.ahead ? { x: p.x - Math.sin(p.heading) * 20, y: p.y + Math.cos(p.heading) * 20, z: p.z + 1.4 } : o;
    if (!o.ahead) p.face(t.x, t.y, dt, 8);
    if (!walks && !p.car && p.arms.fires) { p.hold(); p.stand(dt); }
    p.want = { aim: true, fire: o.shoot, to: { x: t.x, y: t.y, z: t.z }, legs: walks, seated: !!p.car, at: () => ({ x: t.x, y: t.y, z: t.z }) };
  }

  // ------------------------------------------------------------- getting in, and standing on one
  toCar(dt) {
    const { p, crowd } = this, g = this.going, n = crowd.carNode(g.uid), rec = crowd.rec(g.uid);
    if (!n || !rec || crowd.shots.car(g.uid)?.wear?.wreck) { this.going = null; return; }
    const box = crowd.cars.box({ ...rec, node: n }), h = n.rotation.z, s = (g.seat % 2 ? 1 : -1) * ((box?.max.x || 1) + 0.5), x = n.position.x + Math.cos(h) * s, y = n.position.y + Math.sin(h) * s;
    if (!p.go(dt, x, y, PACE[g.move] || 'run', 0.8) && !(p.stuck > 2)) return;
    this.going = null;
    this.getIn(g.uid, g.seat);
    if (g.back) { this.state = ''; this.forget(); this.node = -1; }
  }
  getIn(uid, seat) {
    const { p, crowd } = this, rec = crowd.rec(uid);
    if (!rec || crowd.seated(uid, seat)) return;
    crowd.live.sound.play('door', p.x, p.y, p.z, 1, { model: rec.item.model });
    this.ride?.stop(); this.ride = null;
    p.sit(rec, seat);
    if (seat === 0) this.ride = new Ride(crowd, p, uid);
    const { x, y, z } = rec.node.position;
    this.run?.board({ uid, seat }, { x, y, z });
    this.runAt = null;
  }
  onTop() {
    const { p, crowd } = this, s = this.surf, n = crowd.carNode(s.uid);
    if (!n?.parent) { this.surf = null; return; }
    const h = n.rotation.z, c = Math.cos(h), q = Math.sin(h);
    Object.assign(p, { x: n.position.x + s.ox * c - s.oy * q, y: n.position.y + s.ox * q + s.oy * c, z: n.position.z + s.oz - 1, heading: h, k: null, moved: true });
    p.stand(0);
  }
  dispose() { this.ride?.stop(); this.run?.stop(); }
}
const at = ([x, y, z]) => ({ x, y, z });
