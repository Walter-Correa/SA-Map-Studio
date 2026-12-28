// SPDX-License-Identifier: MPL-2.0
// The entrances and exits of the project in "Test in editor" (ui/walkTest.js): stepping on the marker of a side takes the person to the other
// side as the game does with what the project exports. Multiplayer (editor/gameScripts.js doorPart): the reach of the pickup or of the
// checkpoint, the dark screen when the door has it, landing out of the reach of the marker there, and each side only for who is in its
// interior and virtual world; a driver goes through with his vehicle when the door lets it. Singleplayer (the enex lines of ui/singleplayer.js): the area of the marker, the opening hours, always with the
// dark screen, landing 1.1 m in front of the marker.
import { t } from './i18n.js';
import { DoorCones } from './walkDoorCones.js';
import { doorReady, doorRooms, doorSideSet, doorLanding, doorCpSize, DOOR_PICKUP_REACH, DOOR_PICKUP_Z, DOOR_CAR_R, DOOR_CP_Z } from '../editor/project.js';

const D2R = Math.PI / 180;
const DARK = 0.35, LIGHT = 0.35;        // s to darken and to light up again
const LOAD_MOST = 12;                   // s in the dark at most waiting for the collision of the other side
const SP_FRONT = 1.1, SP_HIGH = 1.5;    // m: where the enex puts the person, and how far in height its marker reaches
const PICK_HIGH = 1.6;                  // m between the middle of the body and the pickup, in height

// project; hooks: { place(x, y, z, heading): puts the person there, log(text), hour(): the hour on the map, waiting(): the collision
// there is still being read, light(0..1): how dark the screen is, car(): he drives a vehicle, at(): where he is }
export class WalkDoors {
  constructor(project, hooks) {
    this.project = project; this.hooks = hooks;
    this.at = null;                      // { interior, world } he is in (null: not known yet, any side works)
    this.on = new Set();                 // the sides he is standing on: each one works again only after he leaves it
    this.via = null;                     // the entrance he came in by: entrances of the same room take him back to his own (doorRooms)
    this.trip = null;                    // the change going on: { to, from (s), done (moved), clear (the moment it started to light up) }
    this.t = 0;
    // (Multiplayer: the pickup, the checkpoint and the text of each side are the markers the editor draws, world/doors.js)
    this.cones = project.mode === 'sp' ? new DoorCones({ sides: () => this.sides(), open: (d, s) => doorReady(d) && (s === 'in' || this.open(d)), at: hooks.at }) : null;
  }
  dispose() { this.cones?.dispose(); }

  get busy() { return !!this.trip; }

  // A teleport of an area took him to another interior and world
  moved(interior = null, world = null) { this.at = interior === null ? null : { interior: interior | 0, world: world | 0 }; this.on.clear(); this.via = null; }

  sides() {
    const sp = this.project.mode === 'sp', out = [];
    for (const d of this.project.doors || []) for (const s of ['out', 'in']) {
      if (!doorSideSet(d, s)) continue;
      const m = d.mp || {}, inside = s === 'in';
      out.push({ d, s, p: d[s], key: d.uid + s, interior: inside ? d.interior | 0 : sp ? 0 : m.outInterior | 0, world: sp ? 0 : (inside ? m.inWorld : m.outWorld) | 0 });
    }
    return out;
  }

  // Whether a person with the feet there steps on a side
  touches({ d, p }, x, y, z) {
    const dx = x - p.x, dy = y - p.y, m = d.mp || {}, car = this.hooks.car?.();
    if (car && (this.project.mode === 'sp' || m.onFoot)) return false;
    if (car && m.marker !== 'checkpoint') return Math.hypot(dx, dy, z + 1 - p.z) <= DOOR_CAR_R;
    if (this.project.mode === 'sp') { const r = Math.max(0.5, +d.size || 1.5) / 2; return Math.abs(dx) <= r && Math.abs(dy) <= r && Math.abs(z - p.z) <= SP_HIGH; }
    if (m.marker === 'checkpoint') return Math.hypot(dx, dy, z + 1 - (p.z + DOOR_CP_Z)) <= doorCpSize(m.cpSize);
    return Math.hypot(dx, dy) <= DOOR_PICKUP_REACH - 0.1 && Math.abs(z + 1 - (p.z + DOOR_PICKUP_Z + (+m.pickupZ || 0))) <= PICK_HIGH;
  }

  // Singleplayer: the hours the door is open. They are of the marker outside: who is inside always gets out, as in the game
  open(d) {
    if (this.project.mode !== 'sp') return true;
    const a = d.timeOn | 0, b = d.timeOff | 0, h = Math.floor(this.hooks.hour());
    return a === b || (a < b ? h >= a && h < b : h >= a || h < b);
  }

  tick(dt, x, y, z) {
    this.t += dt;
    if (this.trip) { this.go(); return; }
    let pick = null;
    for (const sd of this.sides()) {
      const here = !this.at || (this.at.interior === sd.interior && this.at.world === sd.world);
      if (!here || !this.touches(sd, x, y, z)) { this.on.delete(sd.key); continue; }
      if (this.on.has(sd.key)) continue;
      this.on.add(sd.key);
      if (!pick) pick = sd;
    }
    if (!pick) return;
    const s = pick.s, d = s === 'in' ? this.back(pick.d) : pick.d, name = d.name;
    if (!doorReady(d)) { this.hooks.log(`${name} · ${t('o outro lado desta entrada ainda não foi definido')}`); return; }
    if (s === 'out' && !this.open(d)) { this.hooks.log(`${name} · ${t('fechada a esta hora')}`); return; }
    this.trip = { d, to: s === 'out' ? 'in' : 'out', from: this.t, done: false, clear: 0, dark: this.project.mode === 'sp' || d.mp?.fade !== false };
    this.go();
  }

  // The entrance whose way out this is, for who came in by one of those that share the room
  back(d) {
    const l = (this.project.doors || []).filter(doorReady), rooms = doorRooms(l, this.project.mode === 'sp'), a = l.indexOf(d), b = l.indexOf(this.via);
    return a >= 0 && b >= 0 && rooms[a] === rooms[b] ? this.via : a >= 0 ? l[rooms[a]] : d;
  }

  go() {
    const c = this.trip, u = this.t - c.from;
    if (!c.done) {
      if (c.dark && u < DARK) { this.hooks.light(u / DARK); return; }
      this.hooks.light(c.dark ? 1 : 0);
      this.land(c.d, c.to);
      c.done = true; c.movedAt = this.t;
      if (!c.dark) this.trip = null;
      return;
    }
    if (!c.clear) {
      if (this.t - c.movedAt < 0.15 || (this.hooks.waiting() && this.t - c.movedAt < LOAD_MOST)) return;
      c.clear = this.t;
    }
    const v = (this.t - c.clear) / LIGHT;
    this.hooks.light(Math.max(0, 1 - v));
    if (v >= 1) this.trip = null;
  }

  land(d, s) {
    const p = d[s], sp = this.project.mode === 'sp', gap = sp ? SP_FRONT : doorLanding(d)[this.hooks.car?.() ? 'car' : 'foot'], a = (p.rot || 0) * D2R;
    const x = p.x - gap * Math.sin(a), y = p.y + gap * Math.cos(a), m = d.mp || {};
    this.hooks.place(x, y, p.z, a);
    this.via = s === 'in' ? d : null;
    this.at = { interior: s === 'in' ? d.interior | 0 : sp ? 0 : m.outInterior | 0, world: sp ? 0 : (s === 'in' ? m.inWorld : m.outWorld) | 0 };
    // (a marker he lands on, in Singleplayer, works after he steps out of it, as in the game)
    this.on.clear();
    for (const sd of this.sides()) if (this.at.interior === sd.interior && this.at.world === sd.world && this.touches(sd, x, y, p.z)) this.on.add(sd.key);
    this.hooks.log(`${d.name} · ${s === 'in' ? t('entrou') : t('saiu')}`);
  }
}
