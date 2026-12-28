// SPDX-License-Identifier: MPL-2.0
// The AI in "Test in editor" (ui/walkTest.js): it plays the test as the user would, with the keys of the game, and is told what happens there; the same options the
// user has in the bar of the test. The first touch of the user on a key or on the mouse gives the player back to them, and what the AI holds down is always let go.
import * as THREE from 'three';
import { $, app, store } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { walkKey, walkNow, walkSkin } from '../ui/walkTest.js';
import { walkOpt } from '../ui/walkTools.js';
import { setSoundLevel, soundLevel } from '../ui/walkSound.js';
import { issuesText } from '../ui/walkIssues.js';
import { canDrive } from '../ui/walkCars.js';
import { vehicleName } from '../world/vehicleNames.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { weatherParts } from '../ui/weather.js';
import { spSkinOk } from '../editor/project.js';
import { blockAround, streetRoute } from '../editor/npcRoute.js';
import { Land } from './land.js';
import { AiError, link } from './link.js';
import { ACTIONS } from './list.js';
import { checkArgs } from './commands.js';
import { hourOf, plainSet, weatherOf, weathersText } from './controls.js';
import { jpeg } from './picture.js';
import { num, placeName } from './query.js';

const R2D = 180 / Math.PI, MOST = 50000, STEPS = 40;       // ms one use may take (many programs give a tool up after 60 s); steps in it
const ASLEEP = 4000;                                       // ms without a frame of the test: the window of the editor is out of sight
const wait = (ms) => new Promise(done => setTimeout(done, ms));
const turn = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };
const sp = () => app.project.mode === 'sp';
const clean = (s) => String(s).replace(/~n~/g, ' ').replace(/~[a-z]~/gi, '').trim();

// ---------------------------------------------------------------------------  the keys, by the names the bar of the test and the AI use
const KEYS = {
  SPACE: 'Space', ENTER: 'Enter', SHIFT: 'ShiftLeft', ALT: 'AltLeft', CTRL: 'ControlLeft', TAB: 'Tab', CAPSLOCK: 'CapsLock', UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight',
  LMB: 'Mouse0', RMB: 'Mouse2', MMB: 'Mouse1', 'NUM+': 'NumpadAdd', ALTGR: 'AltRight', BACKSPACE: 'Backspace', ESC: 'Escape',
};
// The same keys by what they do in the game
const DOES_KEY = { FORWARD: 'KeyW', BACK: 'KeyS', RUN: 'Space', SPRINT: 'Space', JUMP: 'ShiftLeft', CLIMB: 'ShiftLeft', WALK: 'AltLeft', CROUCH: 'KeyC', SHOOT: 'Mouse0', AIM: 'Mouse2', HANDBRAKE: 'Space', HORN: 'KeyH' };
export function keyCodes(v, where) {
  const l = (Array.isArray(v) ? v : String(v ?? '').split(/\s*\+\s*(?!$)|\s*,\s*|\s+/)).map(s => String(s).trim()).filter(Boolean);
  if (!l.length || l.length > 6) throw new AiError(`${where}: say up to 6 keys, as "W" or "W+Space".`);
  return l.map(k => {
    const u = k.toUpperCase(), code = KEYS[u] || DOES_KEY[u] || (/^[A-Z]$/.test(u) ? 'Key' + u : /^\d$/.test(u) ? 'Digit' + u : /^NUM\d$/.test(u) ? 'Numpad' + u[3] : '');
    if (!code) throw new AiError(`${where}: there is no key ${JSON.stringify(k)}. They are the letters, the numbers, Num0 to Num9, ${Object.keys(KEYS).map(n => n[0] + n.slice(1).toLowerCase()).join(', ')} (LMB and RMB: the buttons of the mouse); or by what they do: ${Object.keys(DOES_KEY).join(', ').toLowerCase()}.`);
    return code;
  });
}

// ---------------------------------------------------------------------------  the options of the test
const STORED = { god: ['walkGod', true], vehicle_god: ['walkGodCar', true], flip: ['walkFlip', true], speedometer: ['walkSpeed', true], endless_ammo: ['walkAmmo', true], hold_mouse: ['walkMouse', true], invert_mouse: ['walkFlipY', false] };
const RATES = [0.25, 0.5, 1, 2];
const SET = {
  time: ['text', '"22:00", during the test'], weather: ['any', '0 to 45, or "rain", "fog", "sunny"..., during the test'], clock: ['yes', 'the time goes on, a minute each second'],
  skin: ['whole', 'who walks'], vehicle: ['any', 'a vehicle of the test, with the player at its wheel: 411, "Infernus"; "none" takes it away'], weapon: ['any', '"m4", 31; "none": no weapons'], ammo: ['whole', 'of this weapon (500)'],
  health: ['whole', '1 to 100'], armour: ['whole', '0 to 100'], stars: ['whole', '0 to 6'], rate: ['number', 'how fast the test goes: 0.25, 0.5, 1 or 2'], hud: ['yes', 'the screen of the game: health, money, radar, TextDraws'],
  record: ['yes', 'keeps the way walked, to make the route of an NPC or a race of it at the end'],
  god: ['yes', 'nothing hurts the player'], vehicle_god: ['yes', 'the vehicle takes no damage'], flip: ['yes', 'an upturned vehicle gets back on its wheels'], speedometer: ['yes', ''], endless_ammo: ['yes', ''], hold_mouse: ['yes', ''], invert_mouse: ['yes', ''],
  sound: ['whole', '0 to 100'], editor_marks: ['yes', 'the marks of the editor are seen in the test'],
};
const ANY_TIME = new Set([...Object.keys(STORED), 'sound', 'editor_marks']);        // (kept for the next tests too)
const range = (v, lo, hi, k) => { if (!(v >= lo && v <= hi)) throw new AiError(`play_test: ${k} is ${lo} to ${hi}.`); return v; };
export function weaponOf(v, who = 'play_test') {
  const q = String(v).trim().toLowerCase().replace(/[^a-z0-9]/g, ''), all = ALL_WEAPONS.filter(g => g.weaponId > 0), plain = (g) => g.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const g = all.find(x => String(x.weaponId) === q) || all.find(x => plain(x) === q || t(x.name).toLowerCase().replace(/[^a-z0-9]/g, '') === q) || all.find(x => plain(x).includes(q));
  if (!g || !q) throw new AiError(`${who}: there is no weapon ${JSON.stringify(v)}. They are: ${[...new Map(all.map(x => [x.weaponId, x.name])).entries()].map(([i, n]) => `${i} ${n}`).join(', ')}.`);
  return g;
}
export function carOf(v, who = 'play_test') {
  const all = [...app.gd.models.values()].filter(d => d.type === 'cars'), q = String(v).trim().toLowerCase();
  const d = all.find(x => String(x.id) === q) || all.find(x => vehicleName(x.id).toLowerCase() === q) || all.find(x => vehicleName(x.id).toLowerCase().includes(q));
  if (!d || !q || !canDrive(d.id)) throw new AiError(`${who}: ${JSON.stringify(v)} is not a vehicle one drives in the test. Say its number (400 to 611) or its name, as "Infernus".`);
  return d.id;
}
// The vehicle of the test with this id, or the nearest one with this name
const farFrom = (w, r) => Math.hypot(r.node.position.x - w.walker.x, r.node.position.y - w.walker.y);
const carsNear = (w) => [...w.cars.list()].sort((a, b) => farFrom(w, a) - farFrom(w, b));
function carNamed(w, v) {
  const all = carsNear(w), q = String(v).trim().toLowerCase(), called = (r) => vehicleName(r.item.model).toLowerCase();
  return all.find(r => r.uid === v) || all.find(r => called(r) === q) || (q && all.find(r => called(r).includes(q))) || null;
}
function carsIn(w) {
  const all = carsNear(w);
  return all.length ? `It has: ${all.slice(0, 12).map(r => `${vehicleName(r.item.model)} (${r.uid}, ${Math.round(farFrom(w, r))} m)`).join(', ')}${all.length > 12 ? ` and ${all.length - 12} more` : ''}.` : 'It has none: set { "vehicle": "Infernus" } makes one.';
}
const click = (w, sel) => w.bar?.querySelector(sel)?.click();
async function setTest(set, job) {
  checkArgs('play_test, set', SET, set);
  const w = walkNow(), out = [], late = Object.keys(set).filter(k => !ANY_TIME.has(k));
  if (!w && late.length) throw new AiError(`play_test: no test is running, and ${late.join(', ')} only work in one. Start it with test_map "editor".${late.some(k => k === 'time' || k === 'weather') ? ' For the hour and the weather of the map in the editor, use view.' : ''}`);
  const done = (k, v) => out.push(`${k}: ${v}`), yes = (v) => (v ? 'on' : 'off');
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined || v === null) continue;
    if (STORED[k]) { store.set(STORED[k][0], v); if (w && k === 'hold_mouse' && !v) w.mouse.release(); if (w) w.drawn = ''; done(k, yes(v)); }
    else if (k === 'sound') { setSoundLevel(range(v, 0, 100, k)); done(k, `${soundLevel()}%`); }
    else if (k === 'editor_marks') { if (w) w.scr.input({ target: { dataset: { walkScreen: 'marks' }, checked: v } }); else store.set('walkMarks', v); done(k, yes(v)); }
    else if (k === 'time') { const at = hourOf(v, 'play_test'); w.tools.setTime(at); done(k, at); }
    else if (k === 'weather') { const n = weatherOf(v, 'play_test'); w.tools.setEnvKeep(null, n); done(k, `${n} ${weatherParts(n).filter(Boolean).join(', ')}`); }
    else if (k === 'clock') { w.tools.runClock(v); done(k, yes(v)); }
    else if (k === 'skin') { range(v, 0, 32767, k); if (sp() && !spSkinOk(v)) throw new AiError(`play_test: the player of the Singleplayer cannot wear the skin ${v}.`); if (!await walkSkin(v)) throw new AiError(`play_test: the skin ${v} could not be read.`); done(k, v); }
    else if (k === 'vehicle') { if (v === 'none') w.tools.dropCar(); else { const id = carOf(v); await w.tools.makeCar(id); if (walkNow() === w && w.cars.on?.item.model !== id) throw new AiError(`play_test: the ${vehicleName(id)} could not be given here.`); } done(k, v === 'none' ? 'none' : vehicleName(carOf(v))); }
    else if (k === 'weapon') { if (v === 'none') { w.hud.guns.clear(); w.hud.gun = 0; done(k, 'none'); } else { const g = weaponOf(v), n = range(set.ammo ?? 500, 1, 9999, 'ammo'); if (w.hud.guns.has(g.weaponId)) { w.hud.guns.set(g.weaponId, n); w.hud.gun = g.weaponId; } else w.hud.give(g.weaponId, n); done(k, `${g.name}, ${n}`); } }
    else if (k === 'ammo') { if (set.weapon === undefined) { if (!w.hud.guns.has(w.hud.gun)) throw new AiError('play_test: the player has no weapon in the hand.'); w.hud.guns.set(w.hud.gun, range(v, 1, 9999, k)); done(k, v); } }
    else if (k === 'health') { w.hud.health = range(v, 1, 100, k); done(k, v); }
    else if (k === 'armour') { w.hud.setArmour(range(v, 0, 100, k)); done(k, v); }
    else if (k === 'stars') { w.hud.wanted('set', range(v, 0, 6, k)); done(k, w.hud.stars); }
    else if (k === 'rate') { if (!RATES.includes(v)) throw new AiError(`play_test: rate is ${RATES.join(', ')}.`); w.tools.rate = v; done(k, v); }
    else if (k === 'hud') { if (w.hud.on !== v) { w.hud.show(v); w.layer.classList.toggle('no-screen', !v); w.drawn = ''; } done(k, yes(v)); }
    else if (k === 'record') { if (w.recording !== v) { w.recording = v; if (v) w.path.length = 0; } done(k, v ? 'on' : `off, ${w.path.length} points kept; the bar after the test makes a route or a race of them`); }
    job.check();
    if (w && walkNow() !== w) throw new AiError('play_test: the test ended.');
  }
  if (w) { if (w.tools.panel) w.tools.fill(); w.tools.render(); }
  return out;
}
// What the user finds in the options, for who asks how they are
export const testOptions = () => `${Object.entries(STORED).map(([k, [n, usual]]) => `${k} ${walkOpt(n, usual) ? 'on' : 'off'}`).join(', ')}, sound ${soundLevel()}%, editor_marks ${store.get('walkMarks', false) ? 'on' : 'off'}`;

// ---------------------------------------------------------------------------  how it goes
const heard = new WeakMap();                              // the test -> how many of its messages and problems the AI was told
export function testState(fresh = false) {
  const w = walkNow();
  if (!w) return 'No test is running in the editor.';
  if (!w.doors) return 'The test is starting.';
  const k = w.walker, c = w.cars?.on, h = w.hud, gun = h.gun && ALL_WEAPONS.find(g => g.weaponId === h.gun), weather = parseInt($('#viewWeather')?.value, 10) || 0;
  const now = app.clock ? `${String(app.clock.hour).padStart(2, '0')}:${String(app.clock.minute).padStart(2, '0')}` : $('#viewTime')?.value;
  const how = w.dead ? 'dead, and comes back in a moment' : w.tools.free ? 'waiting: the camera is free' : c ? `in the ${c.name} (${c.uid})${c.seat ? ', as a passenger' : ', driving'}, ${Math.round(c.drv.speed * 3.6)} km/h${c.wear && c.wear.health < 1000 ? `, vehicle health ${Math.round(c.wear.health)}` : ''}`
    : w.moves?.busy ? 'moving by an animation' : { ground: 'on foot', air: 'in the air', water: 'swimming', climb: 'climbing or hanging' }[k.mode] || k.mode;
  const seen = heard.get(w) || { at: -1, issues: 0 }, told = w.told.filter(m => m.at > seen.at), issues = w.issues.slice(fresh ? Math.min(seen.issues, w.issues.length) : 0);
  heard.set(w, { at: w.told.at(-1)?.at ?? seen.at, issues: w.issues.length });
  return [
    `The player (skin ${w.skin}) is ${how}, at ${num(k.x)}, ${num(k.y)}, ${num(k.z)} (the feet), facing ${Math.round(((k.heading * R2D) % 360 + 360) % 360)} degrees (0 north, 90 west). Health ${Math.round(h.health)}, armour ${Math.round(h.armour)}, $${h.money}, stars ${h.stars}${gun ? `, ${gun.name} in the hand` : ''}. It is ${now}, weather ${weather} ${weatherParts(weather).filter(Boolean).join(', ')}.`,
    w.zone?.name && `Zone: ${w.zone.name}.`,
    w.hot.length && `Keys that do something here: ${w.hot.map(x => `${x.keys} (${x.name})`).join(', ')}.`,
    w.items?.menu && `A menu is open: ${w.items.menu.title}: ${w.items.menu.rows.map((r, i) => (i === w.items.menu.i ? '> ' : '') + r.text).join('; ')}. W and S choose, Space takes, F leaves.`,
    w.race?.run && `Race: ${clean(w.race.text()).replace(/\s+/g, ' ') || w.race.run.state}.`,
    w.status && `The bar says: ${w.status}.`,
    told.length && `Said on the screen${fresh ? ' since then' : ''}: ${told.slice(-20).map(m => JSON.stringify(clean(m.text))).join(', ')}.`,
    issues.length && `${fresh ? 'New problems' : 'Problems'} found on the way:\n${issuesText(issues.slice(0, 20))}`,
  ].filter(Boolean).join('\n');
}

// ---------------------------------------------------------------------------  the hands of the AI
// By the streets, as the traffic goes (on foot, by the sidewalks), from a place through these ones: the points, or null
export async function streetWay({ x, y, z }, places, car, check) {
  const way = [];
  let at = { x, y, z };
  for (const q of places) {
    const to = { x: q[0], y: q[1], z: q[2] ?? at.z }, part = await streetRoute(at, to, car, 1, car).catch(() => null);
    check();
    if (!part?.length) return null;
    way.push(...part.map(o => [o.x, o.y]));
    at = { ...part.at(-1) };
  }
  return way;
}
// Around the block of streets of a place: from its side of the block, first to the corner he looks at (heading: 0 north, in radians), and back to it
export async function blockWay(k, check) {
  const block = await blockAround(k.x, k.y);
  check();
  let side = null;
  block?.forEach((a, i) => {
    const b = block[(i + 1) % block.length], dx = b.x - a.x, dy = b.y - a.y, f = Math.max(0, Math.min(1, ((k.x - a.x) * dx + (k.y - a.y) * dy) / (dx * dx + dy * dy || 1))), at = [a.x + dx * f, a.y + dy * f, a.z + (b.z - a.z) * f], d = Math.hypot(at[0] - k.x, at[1] - k.y);
    if (!side || d < side.d) side = { d, i, at, on: dy * Math.cos(k.heading) - dx * Math.sin(k.heading) >= 0 };
  });
  const turned = block && [...block.slice(side.i + 1), ...block.slice(0, side.i + 1)];
  return block && streetWay(k, [...(side.on ? turned : turned.reverse()).map(o => [o.x, o.y, o.z]), side.at], true, check);
}
// What is right in front of a player with his feet at that place, by its name
export async function inTheWay(k, driving, job, map = app.project) {
  const land = Land.of(map), far = driving ? 6 : 1.6, half = driving ? 1.2 : 0.4;
  await land.load([[k.x, k.y]], 10, job);
  const at = new THREE.Matrix4().makeRotationZ(k.heading).setPosition(k.x, k.y, k.z), ahead = land.touching([-half, 0, 0.4, half, far, 1.4], at, null);
  // (nothing in front: what of the project it is on or against, such as a ramp)
  const hit = (ahead.length ? ahead : land.touching([-half * 1.6, -far / 2, -0.5, half * 1.6, far, 1.4], at, null).filter(h => h.item)).slice(0, 3);
  const said = [...new Set(hit.map(h => (h.item ? `${h.item.comment || h.item.name ? `${JSON.stringify(h.item.comment || h.item.name)}, ` : ''}${placeName(h.item.model)} (${h.item.uid}) of the project${h.item.gate ? ', a gate' : ''}` : `${placeName(h.inst.id)} of the map`)))];
  return said.length ? `in the way: ${said.join('; ')};` : '';
}
class Player {
  constructor(w, job, end) { this.w = w; this.job = job; this.end = end; this.from = performance.now(); this.down = new Set(); this.log = []; this.t = w.t; this.alive = performance.now(); }
  // Ends what is being done when it must: the test ended, the user took the player, the AI was stopped, the time is over
  check() {
    const { w, job } = this, now = performance.now();
    if (job.stopped) throw new AiError(job.stopped);
    if (walkNow() !== w) throw new Over('The test ended.');
    if (w.handAt > this.from) throw new Over('The user took the player with the keys or the mouse: leave it to them, unless they ask you to go on.');
    if (w.t !== this.t) { this.t = w.t; this.alive = now; } else if (now - this.alive > ASLEEP) throw new Over(document.hidden ? 'The window of the editor is minimized, and the test stands still. Ask the user to bring it back.' : 'The test stands still: the window of the editor is out of sight, or a window is open over it. Ask the user to look.');
    if (now > this.end) throw new Over('The time of one use is over; call play_test again to go on.');
  }
  hold(codes) { for (const c of codes) if (!this.w.keys.has(c)) { walkKey(c, true); this.down.add(c); } }
  let(codes) { for (const c of codes) if (this.down.delete(c)) walkKey(c, false); }
  letAll() { this.let([...this.down]); }
  // Seconds of the test, with these keys held
  async spend(s, codes = []) {
    const until = this.w.t + s * (this.w.tools.rate || 1);
    while (this.w.t < until) { this.check(); this.hold(codes); await wait(25); }
  }
  async until(is, s) { const until = this.w.t + s; while (!is()) { this.check(); if (this.w.t > until) return false; await wait(25); } return true; }
  async tap(codes) { this.hold(codes); try { await this.spend(0.12); } finally { this.let(codes); } }
  byStreets(places) { return streetWay(this.w.walker, places, !!this.w.cars.on, () => this.check()); }
  // Around the block of streets he is in. One that was cut goes on from where it was
  async lap() {
    const { w } = this, k = w.walker;
    if (!w.cars.on) throw new AiError('play_test: lap is for who drives. Get into a vehicle first (enter, or set { "vehicle": "Infernus" }).');
    let left = w.lapLeft;
    if (!left) {
      const way = await blockWay(k, () => this.check());
      if (!way) return 'there is no block of streets around here: go with street: true to a place in a street';
      left = way;
    }
    w.lapLeft = left;
    const how = await this.go(left.at(-1), { way: left, onPass: (i) => { w.lapLeft = left.slice(i); } });
    w.lapLeft = null;
    return how.startsWith('there') ? 'drove around the block, back where the lap began' : how;
  }
  // On foot he goes straight to the place; driving, he steers to it and brakes near it. way: the points up to there, one after the other. Gives how it ended
  async go([x, y], { pace = 'run', within = 0, seconds = 0, street = false, way = null, onPass = null }) {
    const { w } = this, k = w.walker, driving = !!w.cars.on, end = [x, y];
    if (street && !way) {
      way = await this.byStreets([end]);
      if (!way) return 'there is no way by the streets from here to there: go without street';
    }
    // (the last point is of the street: from there, straight to the place, when it is near)
    const path = way ? (Math.hypot(way.at(-1)[0] - x, way.at(-1)[1] - y) < 40 && !driving ? [...way, end] : [...way]) : [end];
    const long = path.reduce((s, q, i) => s + Math.hypot(q[0] - (i ? path[i - 1][0] : k.x), q[1] - (i ? path[i - 1][1] : k.y)), 0);
    if (w.cars.on?.seat) throw new AiError('play_test: the player is a passenger; another one drives.');
    if (driving && w.cars.on.drv.flies) throw new AiError('play_test: go does not fly. Use hold with the keys of the bar (W and S up and down, the arrows, A and D).');
    const near = within || (driving ? 2 : 0.6), most = Math.min(seconds || Infinity, driving ? long / 4 + 12 : long / 2.2 + 6), start = w.t;
    let best = Infinity, at = w.t, jumped = 0, i = 0, passed = 0, caught = null, back = null;
    try {
      for (;;) {
        this.check();
        const c = w.cars.on, [tx, ty] = path[i], next = path[i + 1], dx = tx - k.x, dy = ty - k.y, d = Math.hypot(dx, dy);
        if (!!c !== driving) return `stopped ${num(d)} m from there: the player ${c ? 'is in a vehicle' : 'is out of the vehicle'} now`;
        if (w.dead) return `the player died ${num(d)} m from there`;
        // (a point on the way is passed near it, or when the next one is nearer than it is from this one)
        if (next && !back && (d <= (path[i][2] || (driving ? 7 : 1.5)) || (!path[i][2] && d < 20 && Math.hypot(next[0] - k.x, next[1] - k.y) < Math.hypot(next[0] - tx, next[1] - ty)))) { if (!path[i][2]) onPass?.(++passed); i++; best = Infinity; at = w.t; continue; }
        // (a car that goes past the place, near it, is there: it would go around it for ever)
        if (!next && (d <= near || (driving && !within && !back && best < 5 && d > best + 0.5))) return `there (${num(Math.hypot(end[0] - k.x, end[1] - k.y))} m from it)`;
        if (d < best - 0.25) { best = d; at = w.t; }
        const idle = w.t - at;
        // (caught: a little back, and past what is there by its left side, then by its right one; in a turn it only goes back, turning, as one
        // does in a narrow street. There again and again, it is over)
        if (driving && !back && idle > 2) {
          caught = caught && Math.hypot(caught.x - k.x, caught.y - k.y) < 15 ? { ...caught, n: caught.n + 1 } : { x: k.x, y: k.y, n: 1 };
          back = { x: k.x, y: k.y, until: w.t + 2.5, side: caught.n % 2 ? -1 : 1, h: k.heading, turns: Math.abs(turn(Math.atan2(dy, dx) - Math.PI / 2 - k.heading)) > 0.7 };
        }
        if (back && (w.t > back.until || Math.hypot(back.x - k.x, back.y - k.y) > 6)) {
          const cos = Math.cos(back.h), sin = Math.sin(back.h), beside = (on, out) => [back.x - sin * on + cos * out * back.side, back.y + cos * on + sin * out * back.side, 3.5];
          if (!back.turns) path.splice(i, path[i][2] ? 1 : 0, beside(3, 5)); else if (path[i][2]) path.splice(i, 1);
          back = null; best = Infinity; at = w.t; continue;
        }
        if (!next && idle > 2 && d < (driving ? 5 : 1.6)) return `there (${num(d)} m from it, against something)`;
        if (driving ? caught?.n > (way ? 4 : 2) : idle > 3) return `stopped ${num(d)} m from there: ${await this.ahead(driving) || 'something is in the way'} at ${num(k.x)}, ${num(k.y)}, ${num(k.z)}, or it is on another level. ${driving && !way ? 'street: true goes there by the streets, or say points around it' : 'Say points around it'}`;
        if (w.t - start > most) return `still ${num(d)} m from there after ${Math.round(w.t - start)} s`;
        const to = Math.atan2(dy, dx);
        if (driving) {
          const off = turn(to - Math.PI / 2 - k.heading), sharp = Math.abs(off), fast = c.drv.speed;
          // (in a tight curve, and near the place, slower)
          const want = Math.min(way ? bendsAhead(path, i, d, to) : d < 6 ? 3 : d < 12 ? 5 : d < 30 ? 10 : 24, sharp > 1 ? 5 : sharp > 0.4 ? 10 : 24);
          this.turn(back ? [fast < 5 ? 'KeyS' : '', back.turns ? (off > 0 ? 'KeyD' : 'KeyA') : ''].filter(Boolean) : [fast < want ? 'KeyW' : fast > want + 4 ? 'KeyS' : '', sharp > 0.06 ? (off > 0 ? 'KeyA' : 'KeyD') : ''].filter(Boolean));
        } else {
          w.cam.yaw = to; w.cam.mouseAt = w.t;
          this.turn(['KeyW', ...(pace === 'walk' ? ['AltLeft'] : pace === 'sprint' && d > 4 ? ['Space'] : [])]);
          // (something low in the way: over it, once in a while)
          if (idle > 0.7 && w.t - jumped > 1.2 && k.mode === 'ground') { jumped = w.t; await this.tap(['ShiftLeft']); }
        }
        await wait(25);
      }
    } finally { this.letAll(); if (driving && w.cars?.on && walkNow() === w && !this.job.stopped) await this.brake(); }
  }
  ahead(driving) { return inTheWay(this.w.walker, driving, this.job); }
  turn(codes) { this.let([...this.down].filter(c => !codes.includes(c))); this.hold(codes); }
  async brake() { try { for (let i = 0; i < 80 && this.w.cars.on && this.w.cars.on.drv.speed > 1; i++) { this.check(); this.turn(['Space']); await wait(25); } } catch (err) { if (!(err instanceof Over)) throw err; } finally { this.letAll(); } }
}
class Over extends Error {}
// How fast one drives with these streets ahead (m/s): how much the way turns in the next meters, and where it ends. d, to: how far the next point is, and which way
function bendsAhead(path, i, d, to) {
  let far = d, was = to, turned = 0;
  for (let j = i + 1; j < path.length && far < 28; j++) {
    const [ax, ay] = path[j - 1], [bx, by] = path[j], next = Math.atan2(by - ay, bx - ax);
    turned += Math.abs(turn(next - was)) * (far < 14 ? 1 : 0.6);
    far += Math.hypot(bx - ax, by - ay); was = next;
  }
  const end = far < 6 ? 3 : far < 12 ? 5 : far < 28 ? 10 : 17;
  return Math.min(end, turned > 1.2 ? 5 : turned > 0.6 ? 7 : turned > 0.25 ? 11 : 17);
}

export const STEP = {
  go: ['way', '[x, y]: walks (or drives) there in a straight line. A list of them, [[x, y], ...], goes by each one, around what is in the way'], pace: ['walk|run|sprint', 'with go (run)'], within: ['number', 'with go: near enough, in m'], street: ['yes', 'with go: by the streets, turning at the corners as the traffic does (on foot, by the sidewalks). For any place beyond this street'],
  lap: ['yes', 'driving: once around this block, by the streets ("take a drive", "try the car"). Cut by the time, the same step goes on from there'],
  hold: ['any', 'keys held for some seconds: "W", "W+Space", "RMB+LMB"'], press: ['any', 'a key pressed once: "F", "Y", "Shift"'], seconds: ['number', 'with hold and wait, up to 30'],
  look: ['number', 'the camera turns to these degrees: 0 north, 90 west'], pitch: ['number', 'with look: up (30) or down (-30)'], wait: ['number', 'seconds'],
  move_to: ['xy', 'the player is there at once, without walking; with z, on the floor of that height'], enter: ['any', 'gets into the nearest vehicle (true), or into the one with this id or name ("Infernus")'], leave: ['yes', 'gets out'],
  race: ['text', 'starts this race of the project'], sequence: ['text', 'starts this objective sequence'],
};
export const DOES = ['go', 'lap', 'hold', 'press', 'look', 'wait', 'move_to', 'enter', 'leave', 'race', 'sequence'];
// What a step does; a wrong one is told before the player moves
export function stepOf(s, n, who = 'play_test', STEPS_OF = STEP, does_of = DOES) {
  const at = `${who}, step ${n + 1}`;
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new AiError(`${at}: write it as { "go": [x, y] }, { "press": "F" }, { "hold": "W", "seconds": 2 }...`);
  checkArgs(at, STEPS_OF, s);
  const does = does_of.filter(k => s[k] !== undefined && s[k] !== null && !(k === 'wait' && s.hold !== undefined));
  if (does.length !== 1) throw new AiError(`${at}: one of ${does_of.join(', ')} in each step.`);
  if (does[0] === 'hold' || does[0] === 'press') keyCodes(s[does[0]], at);
  return does[0];
}
// The race or the sequence of the project with this name (or id)
export function playOf(race, v, at, map = app.project) {
  const list = map[race ? 'races' : 'sequences'] || [], q = String(v).trim().toLowerCase(), o = list.find(r => r.uid === v || r.name.toLowerCase() === q);
  if (!o) throw new AiError(`${at}: there is no ${race ? 'race' : 'sequence'} ${JSON.stringify(v)}. ${list.length ? 'They are: ' + list.map(r => r.name).join(', ') : 'The map has none'}.${map === app.project ? ' What is only in your draft is not in the test.' : ''}`);
  return o;
}
async function step(p, s, n, what) {
  const { w } = p, at = `play_test, step ${n + 1}`, secs = Math.max(0.05, Math.min(30, +(s.seconds ?? 1) || 1));
  if (what !== 'lap') w.lapLeft = null;
  if (what === 'lap') return p.lap();
  if (what === 'go') { let said; const l = Array.isArray(s.go[0]) ? s.go : [s.go]; for (const [i, at] of l.entries()) { said = await p.go(at, s); if (!said.startsWith('there')) return l.length > 1 ? `to the point ${i + 1} of ${l.length}: ${said}` : said; } return said; }
  if (what === 'hold') { const codes = keyCodes(s.hold, at); try { await p.spend(secs, codes); } finally { p.letAll(); } return `held ${secs} s`; }
  if (what === 'press') { await p.tap(keyCodes(s.press, at)); await p.spend(0.25); return 'pressed'; }
  if (what === 'wait') { await p.spend(Math.max(0, Math.min(30, s.wait))); return 'waited'; }
  if (what === 'look') {
    w.cam.yaw = (s.look + 90) / R2D; if (s.pitch !== undefined) w.cam.pitch = Math.max(-1.5, Math.min(0.95, s.pitch / R2D)); w.cam.mouseAt = w.t;
    if (!w.cars.on && w.walker.mode === 'ground') w.walker.heading = s.look / R2D;
    await p.spend(0.2); return 'turned';
  }
  if (what === 'move_to') {
    let [x, y, z] = s.move_to;
    // (without a height: the ground, not what is over it, and near the level he is on where there are two)
    if (z === undefined) { const land = Land.of(app.project); await land.load([[x, y]], 2, p.job); const all = land.surfaces(x, y).filter(q => q.land && !q.tree); z = all.length > 1 ? all.reduce((m, q) => (Math.abs(q.z - w.walker.z) < Math.abs(m.z - w.walker.z) ? q : m)).z : land.at(x, y)?.z; }
    w.tools.goTo({ x, y, z: z ?? null, feet: z !== undefined });
    if (!await p.until(() => !w.tools.trip && !w.api.waiting(), 20)) return 'the map there is still being read';
    return `at ${num(w.walker.x)}, ${num(w.walker.y)}, ${num(w.walker.z)}`;
  }
  if (what === 'enter') {
    if (w.cars.on) return `already in the ${w.cars.on.name}`;
    const k = w.walker, named = typeof s.enter === 'string' && !['nearest', 'true', ''].includes(s.enter), rec = named ? carNamed(w, s.enter) : w.cars.near(k.x, k.y, k.z);
    if (!rec) throw new AiError(named ? `${at}: there is no vehicle ${JSON.stringify(s.enter)} in the test. ${carsIn(w)}` : `${at}: no vehicle is near enough. Go to one first, or use set { "vehicle": "Infernus" }.`);
    // (as near as its door, among other vehicles too)
    const beside = () => !!w.cars.near(k.x, k.y, k.z, rec.uid);
    for (const within of [4, 2.2]) if (!beside()) { const how = await p.go([rec.node.position.x, rec.node.position.y], { within }); if (within < 4 && !beside()) return how.startsWith('there') ? 'beside it, but its door is out of reach: go around it' : how; }
    w.wanted = rec.uid;
    try { await p.tap(['KeyF']); return await p.until(() => w.cars.on && !w.moves?.busy, 10) ? `in the ${w.cars.on.name}` : 'did not get in'; } finally { w.wanted = null; }
  }
  if (what === 'leave') {
    if (!w.cars.on) return 'was on foot already';
    p.hold(['KeyF']);
    try { return await p.until(() => !w.cars.on && !w.moves?.busy && !w.going, 12) ? 'got out' : 'did not get out'; } finally { p.letAll(); if (walkNow() === w && !w.cars.on) await p.until(() => w.walker.mode !== 'air', 1); }
  }
  // (a race or a sequence, with the button of the bar the user has)
  const race = what === 'race', o = playOf(race, s[what], at);
  if (store.get('walkFold', false)) click(w, '[data-walk="fold"]');
  const sel = w.bar.querySelector(race ? '[data-walk-race]' : '[data-walk-seq]');
  if (!sel) throw new AiError(`${at}: ${race ? 'a race' : 'a sequence'} is on already, or it cannot begin now.`);
  sel.value = o.uid; sel.dispatchEvent(new Event('change', { bubbles: true }));
  click(w, race ? '[data-walk="raceGo"]' : '[data-walk="seqGo"]');
  await p.spend(0.5);
  return 'started';
}

// The screen of the player as the user sees it: the map, and over it the health, the radar and the TextDraws
async function screenNow(w) {
  const cv = app.vp.renderer.domElement, k = Math.min(1, 1024 / Math.max(cv.width, cv.height)), W = Math.max(1, Math.round(cv.width * k)), H = Math.max(1, Math.round(cv.height * k)), out = new OffscreenCanvas(W, H), ctx = out.getContext('2d', { alpha: false });
  app.vp.draw();                                          // (what was drawn is there only until the page draws again)
  ctx.drawImage(cv, 0, 0, W, H);
  w.scr.over(ctx, W, H);
  return jpeg(out);
}

// Did an AI start this test? The one of this program, or of one that closed and was not followed by the user
export const ownTest = (w, job) => !!w.opts.by && (w.opts.by === job.session || (w.handAt < 0 && !link.programs.has(w.opts.by)));

ACTIONS.play_test = {
  about: 'plays the test in the editor, which test_map "editor" starts: walks and drives the player, presses the keys of the game, changes the weather, the hour, the skin, the vehicle, the weapons and the options of the test, tells what happens (messages, health, the problems found) and takes a picture of the screen of the player. '
    + 'Without steps and set, only tells how it goes',
  test: true, look: (a) => !a.set && !a.steps,
  args: { set: ['any', `the options to change: { ${Object.entries(SET).map(([k, [, about]]) => k + (about ? ` (${about})` : '')).join(', ')} }`],
    steps: ['list', `what the player does, in order, up to ${STEPS}, each one of: ${DOES.map(k => `{ ${k} } ${STEP[k][1]}`).join('; ')}. Also ${Object.keys(STEP).filter(k => !DOES.includes(k)).map(k => `${k}: ${STEP[k][1]}`).join('; ')}`],
    picture: ['yes', 'the screen of the player at the end'], mine: ['yes', 'the user started the test and asked you to play it: without it, only the test you started has your steps'] },
  more: async () => `The options now: ${testOptions()}. The keys are the ones of the game: W A S D, Space runs, Shift jumps and climbs, F gets in and out of vehicles, LMB shoots, RMB aims, H the horn. ${weathersText()}`,
  async run(a, job) {
    const set = plainSet(a.set, 'play_test'), out = [];
    if (a.steps && a.steps.length > STEPS) throw new AiError(`play_test: up to ${STEPS} steps in one use.`);
    const does = (a.steps || []).map((s, i) => stepOf(s, i)), w = walkNow();
    if (!w && (a.steps?.length || a.picture)) throw new AiError('play_test: no test is running. Start it with test_map "editor".');
    if (w && !w.doors) { for (let i = 0; i < 200 && walkNow() === w && !w.doors; i++) { job.check(); await wait(50); } if (!w.doors) throw new AiError('play_test: the test did not start.'); }
    if (a.steps?.length && !a.mine && !ownTest(w, job)) throw new AiError('play_test: the user started this test and is playing it. Walk with their player only if they asked you to, with mine: true. The options (set) and the picture work without it.');
    const from = w?.t ?? 0;
    if (Object.keys(set).length) out.push('Changed: ' + (await setTest(set, job)).join('; ') + '.');
    if (a.steps?.length) {
      job.say(t('jogando o teste no editor'));
      if (w.tools.free) w.tools.endFree(true);
      const p = new Player(w, job, performance.now() + MOST);
      try {
        for (const [i, s] of a.steps.entries()) { p.check(); out.push(`${i + 1}. ${await step(p, s, i, does[i])}`); }
      } catch (err) {
        const n = out.filter(l => /^\d+\. /.test(l)).length;
        if (!(err instanceof Over) && (job.stopped || !(err instanceof AiError))) throw err;
        out.push(`${err.message}${n < a.steps.length ? ` Steps done: ${n} of ${a.steps.length}.` : ''}`);
      } finally { p.letAll(); }
    }
    if (!w) return out.join('\n') || testState();
    if (walkNow() !== w) return out.join('\n');
    out.push(testState(from > 0 && !!a.steps?.length));
    return a.picture ? { text: out.join('\n') + '\nThe picture: the screen of the player now.', images: [await screenNow(w)] } : out.join('\n');
  },
};
