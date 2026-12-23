// SPDX-License-Identifier: MPL-2.0
// What the people of "Test in editor" who fight and drive have in common (ui/walkBrain.js: open.mp, ui/walkRoles.js: Singleplayer): going after somebody
// and hitting or shooting him, a way through the streets, and driving a vehicle along it.
import * as THREE from 'three';
import { streetRoute } from '../editor/npcRoute.js';

const LOOK = 0.25;                      // s between two looks at whether the way of the bullets is free
const BURST = 2.25;                     // s between two bursts of a character of the game, at the slowest
const FIRST = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2];   // which blow of the combo he begins with, by chance
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), rnd = (a, b) => a + Math.random() * (b - a);
const Q = new THREE.Quaternion(), E = new THREE.Euler();

// A vehicle driven along a way ({ x, y, z } of the middle of a person, as the streets and the paths have them), on the ground. Something that hits it hard
// has it for a while; then it goes on from where it is
export class Ride {
  constructor(crowd, p, uid) {
    this.crowd = crowd; this.p = p; this.uid = uid; this.v = 0; this.at = 0; this.tilt = 0; this.sat = null;
    const rec = crowd.cars.list().find(r => r.uid === uid) || (crowd.carNode(uid) && { uid, node: crowd.carNode(uid), item: crowd.cars.item(uid) });
    this.rec = rec;
    this.take();
  }
  // (its files may take a while: meanwhile he may have got out, or died)
  take() { if (this.rec) this.crowd.cars.ready(this.rec).then((c) => { if (c && !this.crowd.gone && !this.over) { c.pilot = this.p; this.crowd.cars.take(c); } }); }
  get c() { const { cars } = this.crowd; return cars.on?.uid === this.uid ? cars.on : cars.loose.get(this.uid) || null; }
  get wrecked() { return !!this.c?.wear?.wreck; }
  // way: the points left (the ones it gets to are taken out); true at its end
  go(dt, way, mps, smooth = 1) {
    const c = this.c, d = c?.drv;
    if (!c || c.wear?.wreck) return false;
    if (d.awake) { d.awake = 0; c.rest = 1.4; }
    if (c.rest > 0) { this.v = 0; if (c !== this.crowd.cars.on) return false; c.rest -= dt; }
    let end = !way.length;
    const turn = end ? 0 : Math.abs(wrap(Math.atan2(-(way[0].x - d.x), way[0].y - d.y) - d.yaw));
    const want = end ? 0 : mps * (turn > 0.35 ? Math.max(0.35, 1 - turn * 0.5) : 1);
    this.v += Math.max(-14 * dt, Math.min(6 * dt * smooth, want - this.v));
    let left = this.v * dt, { x, y } = d, dz = null;
    while (left > 1e-5 && way.length) {
      const p = way[0], ax = p.x - x, ay = p.y - y, l = Math.hypot(ax, ay);
      if (l <= left + 0.05) { x = p.x; y = p.y; left -= l; dz = p.z; way.shift(); continue; }
      x += ax / l * left; y += ay / l * left; dz = p.z; left = 0;
    }
    if (!way.length) end = true;
    const mx = x - d.x, my = y - d.y, l = Math.hypot(mx, my), box = c.box;
    let yaw = d.yaw;
    if (l > 1e-4) yaw += wrap(Math.atan2(-mx, my) - yaw) * Math.min(1, dt * 7);
    this.put(c, x, y, this.ground(dt, c, x, y, yaw, dz), yaw, this.tilt, l / dt, dt);
    return end;
  }
  // How high it goes there, on the ground under its nose and its tail (dz: the height of the way, where nothing is read yet)
  ground(dt, c, x, y, yaw, dz) {
    const { crowd } = this, d = c.drv, { box } = c;
    this.at -= dt;
    if (this.at <= 0 && crowd.close({ x, y }, 170)) {
      this.at = 0.08;
      const fx = -Math.sin(yaw), fy = Math.cos(yaw), a = box.max.y * 0.65, b = -box.min.y * 0.65, z = d.z;
      const g = crowd.floor(x + fx * a, y + fy * a, z, 1.4, 5), h = crowd.floor(x - fx * b, y - fy * b, z, 1.4, 5);
      if (g && h) { this.level = (g.z * b + h.z * a) / (a + b); this.slope = Math.atan2(g.z - h.z, a + b); } else this.level = undefined;
    }
    const over = this.high ??= -box.min.z, to = this.level !== undefined && crowd.close({ x, y }, 180) ? this.level + over : dz !== null ? dz - 1 + over : d.z, k = Math.min(1, dt * 12);
    this.tilt += ((this.slope || 0) - this.tilt) * k;
    return d.z + (to - d.z) * k;
  }
  // Its record where it is, with the wheels turning as much as it went
  put(c, x, y, z, yaw, tilt, v, dt) {
    const d = c.drv;
    Q.setFromEuler(E.set(tilt, 0, yaw, 'ZXY'));
    const vx = (x - d.x) / dt, vy = (y - d.y) / dt, vz = (z - d.z) / dt;
    d.x = x; d.y = y; d.z = z;
    d.q = [Q.x, Q.y, Q.z, Q.w];
    d.turn();
    if (Math.abs(vx) + Math.abs(vy) < 90) { d.vx = vx; d.vy = vy; d.vz = vz; }
    d.gas = v > 0.5 ? 0.4 : 0;
    for (const w of d.wheels) if (w.r > 0) w.spin += v * dt / w.r;
    this.crowd.cars.show(c, dt);
    const q = this.crowd.col.byUid.get(c.uid);
    if (q) this.crowd.col.placeOf(q);
  }
  // Where somebody else moved it to in this frame (a path of the project)
  follow(dt) {
    const c = this.c, n = this.crowd.carNode(this.uid);
    if (!c || !n || c.wear?.wreck) return;
    const { x, y, z } = n.position, l = Math.hypot(x - c.drv.x, y - c.drv.y), yaw = n.rotation.z, s = Math.max(dt, 0.001);
    // (one that flies, and one on the water, goes as high as its path)
    const onRoad = c.kind === 'car' || c.kind === 'bike';
    this.put(c, x, y, onRoad ? this.ground(s, c, x, y, yaw, z) : z, yaw, onRoad ? this.tilt : 0, l / s, s);
    c.rest = 0;
  }
  stop() { this.over = true; const c = this.c; if (c && c.pilot === this.p) { c.pilot = null; if (c.drv) c.rest = 1; } }
}

export class Mind {
  constructor(p, crowd) { this.p = p; this.crowd = crowd; this.way = null; this.asked = ''; }
  get now() { return this.crowd.now(); }
  // Who it killed it lets be, until he stays farther than so many meters for 5 s (it may not be thinking meanwhile) and comes back, or attacks it
  spare() { this.spared = true; this.closeAt = this.now; }
  forgive(me, far) {
    if (!this.spared) return;
    if (this.now - this.closeAt > 5) this.spared = false; else if (me.dead || this.p.far(me) <= far) this.closeAt = this.now;
  }

  // ------------------------------------------------------------- a way through the streets
  // Asks for the way there; `way` has it when it comes (an empty one when there is none). car: along the roads
  ask(to, car = false, lane = 0) {
    const { p } = this, key = `${Math.round(to.x / 6)},${Math.round(to.y / 6)},${car}`;
    if (this.asked === key || this.asking) return;
    this.asked = key; this.asking = true;
    const from = { x: p.x, y: p.y, z: p.z + 1 }, turn = this.turn = (this.turn || 0) + 1;
    streetRoute(from, { x: to.x, y: to.y, z: to.z + 1 }, car, lane, car).then((way) => { if (this.turn === turn && !this.crowd.gone) this.way = (way || []).map(q => ({ ...q })); }).catch(() => { if (this.turn === turn) this.way = []; }).finally(() => { this.asking = false; });
  }
  forget() { this.way = null; this.asked = ''; this.turn = (this.turn || 0) + 1; }
  // Along it on foot; true at its end
  along(dt, mps) {
    const { p, way } = this;
    if (!way) { p.stand(dt); return false; }
    if (!way.length) return true;
    if (p.glide(dt, way[0], mps)) way.shift();
    return !way.length;
  }

  // ------------------------------------------------------------- a fight
  // One step against t ({ x, y, z, car, down, dead }). o: { range (from how far it shoots), walk (walks while it shoots), pace, reach (of the blows), goes (goes after it), kind
  // (normal | special | mix), good (0 to 1: how many shots go where they should; none: as the weapon), rate (the characters of the game: how often they shoot, 40 to 100; none: all the
  // time), near (how near it goes to shoot for the first time; none: a bit less than range), ducks (it crouches now and then), aimZ }
  fight(dt, t, o) {
    const { p, crowd } = this, a = p.arms, d = Math.hypot(t.x - p.x, t.y - p.y), { now } = this;
    if (a.throws) { if (!p.car) p.stand(dt); return; }
    if (a.fires && !a.empty && (!p.car || o.drive)) {
      if (now >= (this.lookAt || 0)) { this.lookAt = now + LOOK; this.sees = crowd.shots.sees(p, t, o.range + 8); }
      const from = o.near && !this.aims && !(now - (this.shotAt ?? -99) > 2 && this.shotAt !== undefined && d < o.range / 2) ? o.near : o.range + (this.aims ? 2 : 0);
      const near = d <= from && this.sees && Math.abs(t.z - p.z) < o.range;
      if (near || !o.goes) {
        this.aims = near;
        const legs = !p.car && o.goes && o.walk && d > 3 && !a.gun.thrown;
        if (near && !p.car) p.hold(o.ducks && !legs && this.ducks(d));
        if (legs) p.go(dt, t.x, t.y, 'walk', 3); else if (!p.car) p.stand(dt);
        const faces = p.car || p.face(t.x, t.y, dt, 10), z = this.aimZ(t, o);
        const fire = near && faces && (!o.rate || this.bursts(o.rate));
        if (fire) this.shotAt = now;
        if (near) p.want = { aim: true, fire, to: { x: t.x, y: t.y, z }, low: p.low, legs, seated: !!p.car, at: () => this.spot(t, z, d, o) };
        return;
      }
      this.aims = false;
      // (near enough, but something is between them: it goes on until it sees him)
      const stop = Math.max(1, (o.near || o.range * 0.7) - 0.3);
      p.go(dt, t.x, t.y, o.pace, d <= stop + 0.5 && !this.sees ? 1.5 : stop);
      return;
    }
    if (p.car) return;
    // hand to hand: after it until it is right next to it, and only strikes what it reaches
    const busy = p.fists.busy, reach = o.reach + (busy ? 0.3 : 0);
    if (d <= reach && Math.abs(t.z - p.z) < 1.5) {
      p.face(t.x, t.y, dt, 8);
      if (!busy) p.stand(dt);
      if (now >= (this.kindAt || 0)) { this.kindAt = now + 1.2; this.special = o.kind === 'special' || (o.kind === 'mix' && !this.special); }
      if (!busy ? now >= (this.hitAt || 0) : p.fists.on.t > 0.2) { if (p.fists.hit({ special: !!this.special, target: t, first: busy ? 0 : FIRST[Math.floor(Math.random() * 10)] }) && !busy) this.hitAt = now + (o.every || 0.15); }
    } else if (!busy) { if (o.goes) p.go(dt, t.x, t.y, o.pace, 0.75); else { p.stand(dt); p.face(t.x, t.y, dt, 6); } }
  }
  // Whether it shoots now: so many shots, and a pause, both by how often it shoots
  bursts(rate) {
    const { arms } = this.p, { clip, fire } = arms.gun;
    if (this.now < (this.burstAt || 0)) return false;
    if (!this.burst) { this.burst = 1; this.upTo = (arms.fired || 0) + (clip > 1 && rate < 100 ? Math.max(1, Math.min(Math.floor(4 * rate / 30), clip) - (Math.random() < 0.5 ? 1 : 0)) : Math.max(1, clip)); }
    if ((arms.fired || 0) < this.upTo) return true;
    this.burst = 0; this.burstAt = this.now + BURST * (fire === 'PROJECTILE' ? 2 : 1) * rnd(0.75, 1.25) / (rate * 0.04);
    return false;
  }
  // Whether it is crouched now: some seconds, now and then
  ducks(d) {
    const { now } = this;
    if (!this.p.arms.gun.low || d > 20) return false;
    if (now >= (this.duckAt ??= now + rnd(4, 7))) { this.duckAt = now + rnd(5, 8); if (Math.random() < 0.4) this.duckTo = now + rnd(2, 4); }
    return now < (this.duckTo || 0);
  }
  aimZ(t, o) { return t.z + (t.down ? 0.3 : t.low ? 0.6 : t.car ? 1.05 : 1.15) + (o.aimZ || 0); }
  // Where this shot goes: at it, or beside it when it misses
  spot(t, z, d, o) {
    const good = o.good ?? 0.9;
    if (Math.random() < good) return { x: t.x + rnd(-0.08, 0.08), y: t.y + rnd(-0.08, 0.08), z: z + rnd(-0.1, 0.1) };
    const s = (Math.random() < 0.5 ? -1 : 1) * rnd(0.5, 1.1), k = Math.max(1, d);
    return { x: t.x + (t.y - this.p.y) / k * s, y: t.y - (t.x - this.p.x) / k * s, z: z + rnd(-0.2, 0.7) };
  }
  start() { }
  tick() { }
  attacked() { }
}
