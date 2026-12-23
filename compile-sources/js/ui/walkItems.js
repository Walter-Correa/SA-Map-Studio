// SPDX-License-Identifier: MPL-2.0
// The items of the project the player uses or sees from where he is, in "Test in editor" (ui/walkTest.js): the pickups (what each type does when it is
// taken) and the checkpoints, with their action and their menu in Singleplayer (the scripts of formats/cleo.js), and what only shows in a virtual world, an
// interior or an area (Multiplayer), or from near (the 3D texts).
import { app } from './common.js';
import { t } from './i18n.js';
import { onScreen } from './walkHud.js';
import { drawTextDraw, TD_SCREEN, TD_WIDTH, TD_HEIGHT } from '../editor/tdrender.js';
import { DOOR_PICKUP_REACH, MENU_TEXT_MAX } from '../editor/project.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { actionName } from './spInspector.js';

const LOOK = 0.25;                      // s between two looks at what is shown (the scripts look as often)
const REACH_Z = 1.8;                    // m between the middle of the body and a pickup, in height
const BACK = 10;                        // s: a pickup with an action comes back (40 turns of 250 ms)
const MENU_FAR = 3;                     // m: one with a menu, only after he goes this far
const LEAVES = new Set(['teleport', 'vehicle', 'save', 'jetpack']);             // the options that close the menu
const HEALTH = 1240, ARMOUR = 1242;
// What each type of pickup does once taken: s to come back, 'dead' (when the player dies) or 'never'; the ones left out stay where they are
const AFTER = { 2: 30, 3: 'dead', 4: 'dead', 5: 'dead', 8: 'never', 14: 'never', 15: 720, 19: 'never', 22: 'dead' };
const NEVER_TAKEN = new Set([0, 13]);
const STILL = new Set([1, 18, 20, 23]);           // only for scripts: the game gives nothing for them
// The ammunition of the weapons found on the street
const AMMO = { 16: 8, 17: 8, 18: 8, 22: 30, 23: 10, 24: 10, 25: 15, 26: 10, 27: 10, 28: 60, 29: 60, 30: 80, 31: 80, 32: 60, 33: 20, 34: 10, 35: 4, 36: 3, 37: 100, 38: 500, 39: 5, 41: 500, 42: 500, 43: 36 };

export class WalkItems {
  // api: see ui/walkTest.js
  constructor(api) {
    this.api = api;
    this.taken = new Map();              // uid of a pickup -> { back (s, 'dead' or 'never'), menu: only once he is away }
    this.on = new Set();                 // the pickups and checkpoints he is on: each one works again after he leaves it
    this.menu = null;                    // { item, title, rows: [{ text, act }], i }
    this.lookAt = -1; this.version = 0;
    this.projectChanged();
  }
  projectChanged() {
    const p = app.project, sp = this.api.sp, out = [];
    if (!sp) for (const kind of ['objects', 'pickups', 'checkpoints', 'mapIcons', 'labels', 'actors']) for (const o of p[kind] || []) {
      if ((o.world ?? -1) !== -1 || (o.interior ?? -1) !== -1 || o.areas?.length || kind === 'labels') out.push({ o, label: kind === 'labels' });
    }
    this.limited = out;
    this.lookAt = -1;
  }

  // Whether an item shows for who is there (its world, its interior and its areas). Until an entrance or a teleport says where he is, any world does
  here(o) {
    const at = this.api.place();
    if (at && (((o.world ?? -1) !== -1 && o.world !== at.world) || ((o.interior ?? -1) !== -1 && o.interior !== at.interior))) return false;
    return !o.areas?.length || o.areas.some(uid => this.api.inArea(uid));
  }

  tick() {
    const { api } = this, now = api.now(), at = api.at();
    if (now >= this.lookAt) {
      this.lookAt = now + LOOK;
      for (const { o, label } of this.limited) api.hide(o.uid, 'place', !this.here(o) || (label && Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z - 1) > o.drawDist));
      for (const [uid, c] of this.taken) {
        const o = app.project.find(uid);
        if (!o || (typeof c.back === 'number' && now >= c.back && Math.hypot(o.x - at.x, o.y - at.y) > c.away)) { this.taken.delete(uid); api.hide(uid, 'taken', false); }
      }
    }
    if (this.menu || api.busy()) return;
    const car = !!api.car();
    for (const o of app.project.pickups || []) {
      const near = Math.hypot(o.x - at.x, o.y - at.y) <= DOOR_PICKUP_REACH - 0.1 + (car ? 1 : 0) && Math.abs(o.z - at.z - 1) <= REACH_Z;
      if (!near) { this.on.delete(o.uid); continue; }
      if (this.on.has(o.uid) || this.taken.has(o.uid) || !api.shown(o.uid) || !this.here(o)) continue;
      const own = api.sp && (this.hasAction(o) || this.hasMenu(o));
      if (NEVER_TAKEN.has(o.type) || (o.type === 14) !== car) continue;
      this.on.add(o.uid);
      if (own) this.use(o); else this.pick(o);
    }
    for (const o of app.project.checkpoints || []) {
      if (o.route) continue;                                                                              // (a point of a race: ui/walkRace.js)
      // (Singleplayer: the box the script looks at, as wide as the size to each side; Multiplayer: the red ring)
      const r = Math.max(1, api.sp ? o.size : o.size / 2), dx = Math.abs(o.x - at.x), dy = Math.abs(o.y - at.y);
      const near = (api.sp ? Math.max(dx, dy) : Math.hypot(dx, dy)) <= r && Math.abs(o.z - at.z) <= Math.max(r, 3);
      if (!near) { this.on.delete(o.uid); continue; }
      if (this.on.has(o.uid) || this.taken.has(o.uid) || !api.shown(o.uid) || !this.here(o)) continue;
      this.on.add(o.uid);
      if (api.sp) this.use(o); else api.log(`${api.name(o.uid) || t('Checkpoint')} · ${t('entrou')}`);
    }
  }

  hasAction(o) { return !!o.action && o.action.type !== 'none'; }
  hasMenu(o) { return !!(o.menu?.on && o.menu.options.length); }

  // The game's own pickup: a weapon, a heart or a vest gives what it is
  pick(o) {
    const { api } = this, gun = ALL_WEAPONS.find(w => w.id === o.model);
    api.picked(o.uid);
    api.log(`${api.name(o.uid)} · ${t('pego')}`);
    if (!STILL.has(o.type)) {
      if (gun) api.hud.give(gun.weaponId, AMMO[gun.weaponId] || 1);
      else if (o.model === HEALTH) api.hud.heal(0);
      else if (o.model === ARMOUR) api.hud.setArmour(100);
    }
    const back = AFTER[o.type];
    if (back) this.take(o, back, back === 30 ? 15 : 0);
  }
  take(o, back, away) { this.taken.set(o.uid, { back: typeof back === 'number' ? this.api.now() + back : back, away }); this.api.hide(o.uid, 'taken', true); }

  // Singleplayer: the action, then the menu. One he cannot pay leaves everything as it is
  use(o) {
    const { api } = this, pickup = app.project.kindOf(o.uid) === 'pickups', act = this.hasAction(o) ? o.action : null;
    if (!act && !this.hasMenu(o)) return;
    if (act && !api.act({ name: api.name(o.uid) || t(pickup ? 'Pickup' : 'Checkpoint'), ...at(o) }, act)) return;
    if (pickup) { api.picked(o.uid); this.take(o, act?.once ? 'never' : BACK, this.hasMenu(o) ? MENU_FAR : 0); }
    else if (act?.once) this.take(o, 'never', 0);
    if (this.hasMenu(o)) {
      const rows = o.menu.options.slice(0, 12).map(a => ({ act: a, text: (a.label?.trim() || onScreen(actionName(a.type))).slice(0, MENU_TEXT_MAX) + (a.price > 0 ? ` $${a.price}` : '') }));
      this.menu = { item: o, title: o.menu.title || onScreen('Escolha'), rows, i: 0 };
      this.version++;
      api.say(onScreen('Escolher: Espaço. Sair: F ou Enter.'), 'box', 6);
    }
  }
  // A key while the menu is open: the player stands still
  key(code) {
    const m = this.menu;
    if (!m) return false;
    if (code === 'KeyW' || code === 'ArrowUp') m.i = (m.i + m.rows.length - 1) % m.rows.length;
    else if (code === 'KeyS' || code === 'ArrowDown') m.i = (m.i + 1) % m.rows.length;
    else if (code === 'KeyF' || code === 'Enter') this.menu = null;
    else if (code === 'Space') {
      const { act } = m.rows[m.i];
      if (LEAVES.has(act.type)) this.menu = null;
      this.api.act({ name: this.api.name(m.item.uid) || m.title, ...at(m.item) }, act);
    } else return false;
    this.version++;
    return true;
  }
  drawMenu(ctx) {
    const m = this.menu;
    if (!m) return;
    const ux = TD_SCREEN.w / TD_WIDTH, uy = TD_SCREEN.h / TD_HEIGHT, x = 29, y = 150, w = Math.min(400, Math.max(160, Math.max(m.title.length, ...m.rows.map(r => r.text.length)) * 9 + 24)), row = 16;
    ctx.fillStyle = 'rgba(0, 0, 0, .72)';
    ctx.fillRect(x * ux, y * uy, w * ux, (34 + m.rows.length * row) * uy);
    const put = (text, ty, font, lx, ly, color) => drawTextDraw(ctx, { text, x: x + 10, y: ty, font, letterSizeX: lx, letterSizeY: ly, color, align: 1, outline: 1, proportional: 1, backgroundColor: 0x000000FF, textSizeX: 640, textSizeY: 640 });
    put(m.title, y + 4, 0, 0.7, 2, 0xE1E1E1FF);
    m.rows.forEach((r, i) => {
      if (i === m.i) { ctx.fillStyle = 'rgba(172, 203, 241, .22)'; ctx.fillRect(x * ux, (y + 28 + i * row) * uy, w * ux, row * uy); }
      put(r.text, y + 29 + i * row, 1, 0.34, 1.35, i === m.i ? 0xFFFFFFFF : 0x9FB9DCFF);
    });
  }

  // He died: what comes back after a death
  died() {
    this.menu = null; this.version++;
    for (const [uid, c] of this.taken) if (c.back === 'dead') { this.taken.delete(uid); this.api.hide(uid, 'taken', false); }
  }
  // The spots on the radar: the icons of the map and, in Singleplayer, the checkpoints with one
  marks() {
    const out = [];
    for (const m of app.project.mapIcons || []) if (this.api.shown(m.uid)) out.push({ x: m.x, y: m.y, icon: m.type, edge: this.api.sp || m.style === 1 || m.style === 3 });
    if (this.api.sp) for (const c of app.project.checkpoints || []) if (c.radarIcon && !c.route && !this.taken.has(c.uid)) out.push({ x: c.x, y: c.y, color: '#e8322e', edge: true });
    return out;
  }
}
const at = (o) => ({ x: o.x, y: o.y, z: o.z });
