// SPDX-License-Identifier: MPL-2.0
// Everybody of the project in "Test in editor" (ui/walkTest.js): the actors, the NPCs of open.mp and the characters of Singleplayer, who can all be hit and
// shot as in the game, and what they do meanwhile (ui/walkBrain.js, ui/walkRoles.js). It keeps them, tells them where everybody is and puts them back at the end.
import { app } from './common.js';
import { t } from './i18n.js';
import { isOmpNpc } from '../editor/ompNpc.js';
import { makePed } from '../world/pedAnim.js';
import { Person } from './walkPerson.js';
import { Brain } from './walkBrain.js';
import { Role } from './walkRoles.js';

const ROOM = 0.7;                       // m between two people, at the least

export class WalkNpcs {
  // api: see ui/walkTest.js; hooks: { me (the player, ui/walkFight.js), shots, live, cars, col, water(x, y, z) }
  constructor(api, hooks) {
    Object.assign(this, hooks);
    this.api = api; this.sp = api.sp; this.all = []; this.hated = new Set(); this.horned = false; this.sirens = new Set();
    this.waterAt = hooks.water;
    let i = 0;
    for (const a of app.project.actors || []) {
      const node = app.editor.nodes.get(a.uid);
      if (!node) continue;
      const p = new Person(this, a, node);
      if (this.sp) p.mind = new Role(p, this, i++); else if (isOmpNpc(a, app.project, app.project.server)) p.mind = new Brain(p, this);
      this.all.push(p);
    }
  }
  now() { return this.api.now(); }
  log(text) { this.api.log(text); }
  // Whether something is within that far of the player
  close(p, far) { const { me } = this; return Math.abs(p.x - me.x) < far && Math.abs(p.y - me.y) < far; }
  floor(x, y, z, up = 0.5, down = 12) {
    this.col.near(x, y, z, 2);
    return this.col.floor(x, y, z + up, z - down, this.col.list.filter(c => c.kind !== 'vehicles'));
  }

  // ------------------------------------------------------------- the vehicles
  carNode(uid) { return this.cars.node(uid); }
  rec(uid) { const node = this.carNode(uid), item = this.cars.item(uid); return node && item ? { uid, node, item } : null; }
  // Who sits there, alive
  seated(uid, seat) { return this.all.find(p => p.car?.uid === uid && p.seat === seat && !p.dead) || (this.me.car?.uid === uid && this.me.car.seat === seat ? this.me : null); }
  // The first free place of a passenger, 0 when there is none (the back seats only of the vehicles that have them)
  freeSeat(uid) {
    const node = this.carNode(uid), had = node?.children[0]?.userData.dummies || {}, has = (name) => Object.keys(had).some(k => k.toLowerCase().includes(name));
    const type = app.gd.models.get(this.cars.item(uid)?.model)?.vehicleType, most = type === 'bike' || type === 'quad' ? 1 : !has('frontseat') ? 0 : has('backseat') ? 3 : 1;
    for (let s = 1; s <= most; s++) if (!this.seated(uid, s)) return s;
    return 0;
  }
  // The one who drives a vehicle
  driver(uid) { return this.all.find(p => p.car?.uid === uid && p.seat === 0 && !p.dead) || null; }
  drives(uid) { return !!this.driver(uid); }
  driven() { const out = []; for (const p of this.all) if (p.car && p.seat === 0 && !p.dead) { const c = this.shots.car(p.car.uid); out.push({ uid: p.car.uid, node: this.carNode(p.car.uid), item: p.car.item, brake: !!c && c.drv.gas <= 0 && c.drv.speed > 0.5, wreck: !!c?.wear?.wreck }); } return out; }
  // (the vehicles they move: their collision goes with them)
  get uids() { const out = []; for (const p of this.all) if (p.car) out.push(p.car.uid); return out; }
  siren(uid, on) { if (on) this.sirens.add(uid); else this.sirens.delete(uid); }
  // The horn of the player calls the protectors in, and out
  horn() { if (this.me.car) this.horned = !this.horned; }

  hate(who) { this.hated.add(who); }
  died(p, how) {
    this.hated.delete(p);
    if (p.name || p.role === 'npc') this.log(t(how.by?.player ? 'Você matou {0}' : '{0} morreu', p.name || t('Ator')));
  }
  async reskin(p, id) {
    const { models } = app.editor;
    if (!await models.getModel(id).catch(() => null) || this.gone) return;
    const node = makePed(models, id, {}) || models.instantiate(id);
    if (!node) return;
    if (p.ped !== p.node) p.ped.removeFromParent(); else for (const c of p.node.children) c.visible = false;
    p.node.add(node); p.ped = node; p.anim = ''; p.skin = id;
    p.give(p.weapon, p.arms.ammo);
    p.stand(0);
  }

  // Before the player moves
  tick(dt) {
    if (!this.me.car) this.horned = false;
    const at = this.api.place();
    for (const p of this.all) {
      // (in another interior or another world he is not there for the player)
      if (p.place) { const here = !at || ((p.place.interior ?? at.interior) === at.interior && (p.place.world ?? at.world) === at.world); p.away = !here; p.node.visible = here; p.hidden = true; }
      p.tick(dt);
    }
  }
  // Nobody stands inside anybody: two of them too near are moved apart, as the bodies of the game do. k: the walker of the player (null: he is not on foot);
  // who nothing moves stays where he is
  apart(k) {
    const all = this.all.filter(p => !p.away && !p.dead && !p.down && !p.car);
    const gap = (a, b) => {
      const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
      return d < ROOM && Math.abs(a.z - b.z) < 1.5 ? [d > 0.01 ? dx / d : 1, d > 0.01 ? dy / d : 0, Math.min(ROOM - d, 0.3)] : null;
    };
    const move = (p, x, y) => { p.x += x; p.y += y; if (p.k) { p.k.x += x; p.k.y += y; } p.moved = true; };
    for (const [i, p] of all.entries()) {
      const firm = !this.sp || (p.role === 'neutral' && p.proof), g = k && (k.mode === 'ground' || k.mode === 'air') ? gap(k, p) : null;
      if (g) { const n = g[2] * (firm ? 1 : 0.5); k.x += g[0] * n; k.y += g[1] * n; if (!firm) move(p, -g[0] * n, -g[1] * n); }
      if (!this.sp) continue;
      for (let j = i + 1; j < all.length; j++) { const q = gap(p, all[j]); if (q) { if (!firm) move(p, q[0] * q[2] / 2, q[1] * q[2] / 2); if (!(all[j].role === 'neutral' && all[j].proof)) move(all[j], -q[0] * q[2] / 2, -q[1] * q[2] / 2); } }
    }
  }
  dispose() {
    this.gone = true;
    // (a path moves the vehicle of its NPC in any seat: it goes back with the others, ui/walkCars.js)
    for (const p of this.all) { for (const uid of [p.n?.vehicle?.uid, p.car?.uid]) if (uid && !this.cars.made.has(uid)) this.cars.used.add(uid); p.mind?.dispose(); p.dispose(); }
    const uids = this.all.map(p => p.uid).filter(u => app.project.find(u));
    if (uids.length) app.editor.syncSome(uids);
  }
}
