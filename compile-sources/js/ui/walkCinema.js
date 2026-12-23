// SPDX-License-Identifier: MPL-2.0
// The cinematic view of the vehicles in "Test in editor" (the last one of V), as in the game: a fixed list of shots for each kind of vehicle, walked in
// order; one that cannot be done there is left out, and one ends when something of the map is in its way, when the vehicle goes too far from it or comes too
// near, or when its time is over. In all of them the vehicle is in the middle of the picture. Places, times and distances were measured in the game.
import { FOV } from './walkScreen.js';

const CAR = ['heli', 'bird', 'high', 'bird', 'front', 'street', 'low', 'bird', 'side'];
const LISTS = { car: CAR, bike: CAR, boat: ['heli', 'high', 'water'], heli: ['spotter', 'heli', 'bird', 'spotter'], plane: ['heli', 'bird', 'spotter'] };
// ahead, aside, up: m from the vehicle (ground: over the ground there); far: m from which it is left when the vehicle goes away; close: m, nearer than that it is left; time: s
const SHOTS = {
  high: { ahead: 30, aside: 8, up: 16, far: 48, close: 0, time: 15 }, front: { ahead: 20, aside: 3, up: 1.5, ground: true, far: 40, close: 4.5, time: 15 },
  low: { ahead: 16, aside: 2.5, up: 0.5, ground: true, far: 29, close: 2, time: 15 }, side: { ahead: 30, aside: -6, up: 3.5, ground: true, far: 38, close: 0, time: 15 },
  water: { far: 57, close: 1, time: 15 }, heli: { far: 185, close: 3, time: 20 }, street: { far: 100, close: 3, time: 10 }, bird: { far: 100, close: 1, time: 5 }, spotter: { far: 100, close: 3, time: 10 },
};
const POSTS = 50;                                    // m: how far around the place ahead a thing is looked for, to stand beside it
const rnd = (a, b) => a + Math.random() * (b - a), side = () => (Math.random() < 0.5 ? 1 : -1);
const smooth = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

export class Cinema {
  constructor() { this.at = -1; this.shot = null; this.kind = ''; this.none = 0; }
  // It starts again with the first one
  reset() { this.at = -1; this.shot = null; this.none = 0; }

  // d: the driver of the vehicle; kind: 'car' | 'bike' | 'boat' | 'plane' | 'heli'; ask: { ray(x, y, z, dx, dy, dz, length) (m to the first thing of the map, or null),
  // floor(x, y, z) (the ground under a place, or null), posts(x, y, z, r) (the narrow things around: [[x, y, z]]) }.
  // Gives { x, y, z, fov }, or null: no shot can be done there
  tick(dt, d, kind, ask) {
    if (kind !== this.kind) { this.reset(); this.kind = kind; }
    const s = this.shot;
    if (s) { s.t += dt; this.move(s, d); if (this.holds(s, d, ask)) return this.see(s, d); }
    this.shot = null;
    if (this.none > 0) { this.none -= dt; return null; }
    const list = LISTS[kind] || CAR;
    for (let k = 0; k < list.length; k++) {
      this.at = (this.at + 1) % list.length;
      const made = this.make(list[this.at], d, ask);
      if (made && this.holds(made, d, ask)) { this.shot = made; return this.see(made, d); }
    }
    this.none = 0.5;                                 // (under a roof: asked again in a moment)
    return null;
  }

  make(name, d, ask) {
    // (ahead is where it goes when the shot begins)
    const flat = Math.hypot(d.vx, d.vy), fx = flat > 1 ? d.vx / flat : d.m[1], fy = flat > 1 ? d.vy / flat : d.m[4], q = SHOTS[name], s = { name, t: 0, q, was: Infinity };
    const put = (ahead, aside, z) => { s.x = d.x + fx * ahead + fy * aside; s.y = d.y + fy * ahead - fx * aside; s.z = d.z + z; return s; };
    if (name === 'heli') {
      put(-rnd(15, 30), side() * rnd(25, 50), rnd(28, 55));
      const v = rnd(1.6, 6), a = Math.atan2(fy, fx) + rnd(-0.4, 0.4), n = Math.random();
      s.vx = Math.cos(a) * v; s.vy = Math.sin(a) * v; s.zoom = n < 0.5 ? '' : n < 0.75 ? 'in' : 'near';
      return s;
    }
    if (name === 'water') { const a = Math.atan2(fy, fx) + side() * rnd(0.3, 0.9); s.x = d.x + Math.cos(a) * 15; s.y = d.y + Math.sin(a) * 15; s.z = Math.max(d.sea ?? -1e9, d.z) + 2.3; return s; }
    if (name === 'spotter') {
      const x = d.x + fx * (flat * 1.5 + 20) + rnd(-50, 50), y = d.y + fy * (flat * 1.5 + 20) + rnd(-50, 50), z = ask.floor(x, y, d.z + 5);
      if (z === null) return null;
      Object.assign(s, { x, y, z: z + 2, zoom: Math.random() < 0.5 ? 'far' : '' });
      return s;
    }
    if (name === 'street' || name === 'bird') {
      const ahead = name === 'street' ? 50 : Math.min(40, flat), cx = d.x + fx * ahead, cy = d.y + fy * ahead, found = ask.posts(cx, cy, d.z, POSTS);
      // beside it, on the side of the vehicle
      const beside = (p) => { const ux = d.x - p[0], uy = d.y - p[1], l = Math.hypot(ux, uy) || 1, off = (p[3] || 0.5) + 0.8; return [p[0] + ux / l * off, p[1] + uy / l * off]; };
      const pick = () => found.splice(Math.floor(Math.random() * found.length), 1)[0];
      if (found.length < (name === 'street' ? 1 : 2)) return null;
      const a = beside(pick());
      Object.assign(s, { x: a[0], y: a[1], z: d.z + (name === 'street' ? rnd(-0.3, 0.9) : 1.6) });
      if (name === 'bird') { const b = beside(pick()); s.from = [s.x, s.y, 1.6]; s.to = [b[0], b[1], 3.6]; } else { const u = ask.floor(s.x, s.y, d.z + 3); if (u !== null) s.z = Math.max(s.z, u + 0.4); }
      return s;
    }
    // a fixed one: to its side, or to the other one when there is no room
    for (const other of [1, -1]) {
      put(q.ahead, q.aside * other, q.up);
      if (q.ground) { const z = ask.floor(s.x, s.y, d.z + 4); if (z === null) continue; s.z = z + q.up; }
      if (this.free(s, d, ask)) return s;
    }
    return null;
  }
  move(s, d) {
    if (s.name === 'heli') { const dt = s.t - (s.at || 0); s.at = s.t; s.x += s.vx * dt; s.y += s.vy * dt; }
    if (s.to) { const u = smooth(s.t / s.q.time); s.x = s.from[0] + (s.to[0] - s.from[0]) * u; s.y = s.from[1] + (s.to[1] - s.from[1]) * u; s.z = d.z + s.from[2] + (s.to[2] - s.from[2]) * u; }
  }
  free(s, d, ask) {
    const dx = s.x - d.x, dy = s.y - d.y, dz = s.z - d.z - 0.5, far = Math.hypot(dx, dy, dz) || 1;
    return ask.ray(d.x, d.y, d.z + 0.5, dx / far, dy / far, dz / far, far) === null;
  }
  holds(s, d, ask) {
    const far = Math.hypot(s.x - d.x, s.y - d.y, s.z - d.z), away = far > s.was;
    s.was = far;
    if (s.t > s.q.time || far < s.q.close || (far > s.q.far && (away || s.t === 0))) return false;
    if (d.sea !== null && d.sea !== undefined && s.z < d.sea + 0.3) return false;
    return this.free(s, d, ask);
  }
  see(s, d) {
    const far = Math.hypot(s.x - d.x, s.y - d.y, s.z - d.z);
    let fov = FOV;
    if (s.zoom === 'in' || s.zoom === 'near') {
      fov = s.zoom === 'in' ? FOV - (FOV - 22) * smooth(s.t / 1.05) : 22;
      s.tele = Math.max(0, Math.min(1, (s.tele || 0) + (far > 100 ? 1 : -1) * (s.t - (s.seen || 0)) / 0.4));
      if (s.tele) fov = Math.min(fov, 22 - 10 * smooth(s.tele));
    } else if (s.zoom === 'far') fov = FOV - (FOV - 12) * smooth((far - 40) / 60) ** 0.7;
    else if (s.name === 'street') fov = FOV - (FOV - 15) * smooth(s.t) * Math.max(0, Math.min(1, (far - 5) / 25)) ** 0.6;
    s.seen = s.t;
    return { x: s.x, y: s.y, z: s.z, fov };
  }
}
