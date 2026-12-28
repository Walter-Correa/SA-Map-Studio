// SPDX-License-Identifier: MPL-2.0
// The AI in the GTA of its test (ai/gameTest.js), out of sight of the user: the same steps as in "Test in editor" (playTest.js), done in the real game with its
// buttons and keys (game_hands.py, in the server). What the buttons cannot do is a jump to the place (move_to) or an option (set), and the answer says that nobody
// walked there, for the AI not to tell the user that it tested the way.
import { app, postJSON } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { liveNow, liveSet } from '../ui/spLive.js';
import { interiorAt } from '../ui/spawnPoint.js';
import { raceGround } from '../editor/raceAuto.js';
import { raceList } from '../editor/racePawn.js';
import { racePoints, startGrid } from '../world/checkpoints.js';
import { vehicleName } from '../world/vehicleNames.js';
import { spSkinOk } from '../editor/project.js';
import { weatherParts } from '../ui/weather.js';
import { AiError } from './link.js';
import { ACTIONS } from './list.js';
import { checkArgs } from './commands.js';
import { hourOf, plainSet, weatherOf, weathersText } from './controls.js';
import { gameTest, lentGame } from '../ui/gameTest.js';
import { gameSeen, mapNews, noGame, ownGame, screenOf, TAKEN } from './gameTest.js';
import { gameMap } from './gameMap.js';
import { Land } from './land.js';
import { num } from './query.js';
import { blockWay, carOf, DOES, inTheWay, keyCodes, playOf, STEP, stepOf, streetWay, weaponOf } from './playTest.js';

export const MOST = 50000;
const STEPS = 40, NEAR = 60;       // ms one use may take (many programs give a tool up after 60 s); steps in it; m one walks to a start instead of being taken there
const sp = () => app.project.mode === 'sp', rad = (d) => d * Math.PI / 180;
const BODY = new Set(['go', 'lap', 'hold', 'enter', 'leave', 'shoot', 'race', 'sequence']);       // what a dialog of the SA-MP does not let one do
// (its vehicle came, or it is counting)
function RACE_ON(l) { return this.seen.how === 'vehicle' || l.some(x => /^[1-9]$/.test(x)); }
export class Over extends Error {}

// ---------------------------------------------------------------------------  the options
const SET = {
  time: ['text', '"22:00"'], weather: ['any', '0 to 45, or "rain", "fog", "sunny"...'], skin: ['whole', 'who walks'], vehicle: ['any', 'a new vehicle, with the player at its wheel: 411, "Infernus"'],
  weapon: ['any', '"m4", 31'], ammo: ['whole', 'of this weapon (500)'], health: ['whole', '1 to 100'], armour: ['whole', '0 to 100'], stars: ['whole', 'Singleplayer: 0 to 6'],
  god: ['yes', 'nothing hurts the player'], hud: ['yes', 'what the game writes over the map: health, money, radar, texts'],
};
const range = (v, lo, hi, k) => { if (!(v >= lo && v <= hi)) throw new AiError(`play_game: ${k} is ${lo} to ${hi}.`); return v; };

export class Game {
  constructor(job, end) { this.job = job; this.end = end; this.said = []; this.hurt = null; this.dialog = null; this.taken = []; this.lost = ''; }
  // One thing done by the hands in the game. How it ended comes back, but for what ends everything
  async do(step) {
    const { job } = this, left = (this.end - performance.now()) / 1000;
    job.check();
    if (left < 0.5) throw new Over('The time of one use is over; call play_game again to go on.');
    const off = job.onStop(() => postJSON('/api/game/let', {}));
    let r;
    try { r = await postJSON('/api/game/play', { step, seconds: left }); } finally { off?.(); }
    job.check();
    if (!r.ok) throw new AiError(`play_game: ${r.error}`);
    if (r.said) this.said.push(...r.said);
    if (r.hurt !== null && r.hurt !== undefined) this.hurt = this.hurt === null ? r.hurt : Math.min(this.hurt, r.hurt);
    if (r.pos) { this.pos = r.pos; this.way = r.way; }
    if (r.how === 'dead' || r.how === 'fell') this.lost = r.how;                 // (ai/gameReport.js: that is a failure of what was being checked)
    this.dialog = r.dialog || null;
    const over = { gone: gameTest() ? 'The game closed: test_map "status" tells how.' : 'The test is over, and the game is closed.', taken: TAKEN, away: 'The player is not on the map now. See test_map "status".',
      late: 'The time of one use is over; call play_game again to go on.', stopped: gameTest() ? 'The step was stopped.' : 'The step was cut.', busy: 'The player is still doing another step.' }[r.how];
    if (over) throw new Over(over);
    return r;
  }
  check() { this.job.check(); }
  // The player as the editor knows places: his feet, and where he looks
  get feet() { return { x: this.pos[0], y: this.pos[1], z: this.pos[2] - 1, heading: rad(this.way) }; }
  async see() {
    const r = await postJSON('/api/game/see');
    if (!r.open) throw new Over('The game is closed: test_map "status" tells how it ended.');
    if (!r.seen?.pos) throw new Over('The player is not on the map. See test_map "status".');
    this.pos = r.seen.pos; this.way = r.seen.heading; this.seen = r.seen; this.dialog = r.dialog || null;
    return r.seen;
  }

  // The player died or fell out of the map: alive again, and back at the last place that was good (none: where he was born). Gives whether he is
  async back(at) {
    // (no step is done with him dead, not even a wait: the time passes here)
    for (let i = 0; i < 50; i++) {
      const s = await this.see().catch(err => { if (/^The game is closed/.test(err.message)) throw err; return null; });
      if (s && s.how !== 'dead') break;
      await new Promise(done => setTimeout(done, 400));
      this.job.check();
    }
    // (the script of the mod, or the server, takes him to where he is born right after he lives again: this comes after it)
    for (let i = 0; i < 3; i++) {
      await this.do({ do: 'wait', seconds: 1.5 });
      if (!at) break;
      const [x, y, z] = at;
      const r = await this.do({ do: 'put', pos: [x, y, z + 0.3], interior: interiorAt(x, y, z) });
      if (r.how === 'done' && Math.hypot(this.pos[0] - x, this.pos[1] - y) < 4) { this.lost = ''; return true; }
    }
    this.lost = '';
    return !at;
  }
  // A line in the chat of the test server
  async chat(text) {
    const r = await this.do({ do: 'chat', text });
    if (r.how === 'dialog') throw new AiError('play_game: a dialog is open, and the chat does not open over it. Answer it first (answer).');
  }
  async set(set) {
    checkArgs('play_game, set', SET, set);
    const out = [], yes = (v) => (v ? 'on' : 'off');
    for (const [k, v] of Object.entries(set).sort(([a], [b]) => (b === 'god') - (a === 'god'))) {                // (first the god mode: with it there is no health to set)
      if (v === undefined || v === null || (k === 'ammo' && set.weapon !== undefined)) continue;
      if (k === 'time') { const at = hourOf(v, 'play_game'), [hour, minute] = at.split(':').map(Number); if (sp()) { liveSet({ hour, minute }); await this.do({ do: 'hour', hour, minute }); } else await this.chat(`/t ${hour}:${minute}`); out.push(`time: ${at}`); }
      else if (k === 'weather') { const n = weatherOf(v, 'play_game'); if (sp()) { liveSet({ weather: n }); await this.do({ do: 'weather', n }); } else await this.chat(`/w ${n}`); out.push(`weather: ${n} ${weatherParts(n).filter(Boolean).join(', ')}`); }
      else if (k === 'skin') {
        if (!sp()) { range(v, 0, 311, k); await this.chat(`/skin ${v}`); }
        else { if (!spSkinOk(v) || !v) throw new AiError(`play_game: the player of the Singleplayer cannot wear the skin ${v} here.${v ? '' : ' To be CJ again, open the game again.'}`); if (!liveSet({ skin: v })) throw new AiError('play_game: the skin needs the CLEO 5 in the folder of the game.'); }
        await this.do({ do: 'wait', seconds: 1.5 });
        if ((await this.see()).skin !== v) throw new AiError(`play_game: the skin ${v} did not come in the game${this.seen.how === 'vehicle' ? ': get out of the vehicle first' : ''}.`);
        out.push(`skin: ${v}`);
      } else if (k === 'vehicle') {
        const model = carOf(v, 'play_game');
        if (sp()) { const r = await this.do({ do: 'vehicle', model }); if (r.how !== 'in') throw new AiError(`play_game: the ${vehicleName(model)} could not be given here: is there room for it?`); }
        else { await this.chat(`/v ${model}`); await this.do({ do: 'wait', seconds: 1 }); if ((await this.see()).car?.model !== model) throw new AiError(`play_game: the ${vehicleName(model)} could not be given here.`); }
        out.push(`vehicle: ${vehicleName(model)}`);
      } else if (k === 'weapon') {
        const g = weaponOf(v, 'play_game'), ammo = range(set.ammo ?? 500, 1, 9999, 'ammo');
        if (sp()) await this.do({ do: 'weapon', n: g.weaponId, ammo }); else { await this.chat(`/weapon ${g.weaponId} ${ammo}`); await this.do({ do: 'wait', seconds: 0.7 }); }
        if ((await this.see()).gun !== g.weaponId) throw new AiError(`play_game: the ${g.name} is not in the hand of the player.${this.seen.how === 'vehicle' ? ' Get out of the vehicle first.' : ''}`);
        out.push(`weapon: ${g.name}, ${ammo}`);
      } else if (k === 'ammo') throw new AiError('play_game: say weapon with ammo.');
      else if (k === 'health' && !sp() && (await this.see()).health === null) throw new AiError('play_game: nothing hurts the player now (god mode), and the health is not seen. With set { "god": false } it is.');
      else if (k === 'health' || k === 'armour') { await this.do({ do: k, n: range(v, k === 'health' ? 1 : 0, 100, k) }); if (k === 'health') { this.hurt = null; this.seen.health = v; } out.push(`${k}: ${v}`); }
      else if (k === 'stars') { if (!sp()) throw new AiError('play_game: only the Singleplayer has the stars of the police.'); await this.do({ do: 'stars', n: range(v, 0, 6, k) }); out.push(`stars: ${v}`); }
      else if (k === 'god') { if (sp()) await this.do({ do: 'god', on: v }); else if (((await this.see()).health === null) !== v) await this.chat('/god'); out.push(`god: ${yes(v)}`); }
      else if (k === 'hud') { await this.do({ do: 'hud', on: v }); out.push(`hud: ${yes(v)}`); }
    }
    return out;
  }

  // -------------------------------------------------------------------------  the steps
  async go(points, { pace = 'run', within = 0, seconds = 0, street = false, way = null }) {
    await this.see();
    const driving = this.seen.how === 'vehicle', end = points.at(-1);
    if (street && !way) {
      way = await streetWay(this.feet, points, driving, () => this.check());
      if (!way) return 'there is no way by the streets from here to there: go without street';
    }
    const path = way ? (Math.hypot(way.at(-1)[0] - end[0], way.at(-1)[1] - end[1]) < 40 && !driving ? [...way, end] : way) : points;
    const r = await this.do({ do: 'go', path: path.map(q => (q.near ? [q[0], q[1], q.near] : [q[0], q[1]])), pace, within, seconds, street: !!way || path.length > 1 });
    this.passed = r.passed;
    if (way && r.pos && r.far !== undefined) r.far = Math.hypot(end[0] - r.pos[0], end[1] - r.pos[1]);       // (the last point of the way is of the street: how far the place itself is)
    const said = await this.wentText(r, driving);
    return !way && points.length > 1 && !said.startsWith('there') ? `to the point ${r.passed + 1} of ${points.length}: ${said}` : said;
  }
  async wentText(r, driving) {
    const far = num(r.far ?? 0);
    switch (r.how) {
      case 'there': return `there (${far} m from it)`;
      case 'against': return `there (${far} m from it, against something)`;
      case 'passenger': return 'the player is a passenger; another one drives';
      case 'flies': return 'go does not fly: use hold with the keys of the aircraft';
      case 'car': case 'foot': return `stopped ${far} m from there: the player ${r.how === 'car' ? 'is in a vehicle' : 'is out of the vehicle'} now`;
      case 'dead': return r.far === undefined ? 'the player is dead, and comes back in a moment' : `the player died ${far} m from there`;
      case 'fell': return `the player fell out of the map near ${this.pos.slice(0, 2).map(num).join(', ')}: there is no ground there`;
      case 'moved': return `something took the player to ${this.pos.map(num).join(', ')}, ${far} m from there: an entrance, a teleport or a script`;
      case 'slow': return `still ${far} m from there when the time for it was over`;
      default: return `stopped ${far} m from there: ${await inTheWay(this.feet, driving, this.job, gameMap()) || 'something is in the way'} at ${this.pos.map(num).join(', ')}, or it is on another level. ${driving ? 'street: true goes there by the streets, or say points around it' : 'Say points around it: [[x, y], [x, y]]'}`;
    }
  }
  async lap() {
    const g = gameTest();
    if ((await this.see()).how !== 'vehicle') throw new AiError('play_game: lap is for who drives. Get into a vehicle first (enter, or set { "vehicle": "Infernus" }).');
    const left = g.lapLeft || await blockWay(this.feet, () => this.check());
    if (!left) return 'there is no block of streets around here: go with street: true to a place in a street';
    this.passed = 0;
    g.lapLeft = left;
    const how = await this.go([left.at(-1)], { way: left }).catch((err) => { g.lapLeft = this.pos ? near(left, this.pos) : left; throw err; });
    g.lapLeft = null;
    return how.startsWith('there') ? 'drove around the block, back where the lap began' : how;
  }
  // To the start of something: on foot when it is near, and else he is taken to some steps from it
  async toStart(x, y, z, n) {
    const p = (await this.see()).pos;
    if (Math.hypot(p[0] - x, p[1] - y) > NEAR || Math.abs(p[2] - z) > 6 || this.seen.interior) {
      let to = null;
      for (let i = 0; i < 8 && !to; i++) { const q = [x - 6 * Math.cos(i * Math.PI / 4), y - 6 * Math.sin(i * Math.PI / 4)], g = await floorAt(...q, z, this.job); if (g !== undefined && Math.abs(g - z) < 0.8) to = [...q, g]; }
      await this.jump(to || [x - 6, y, z], n);
      this.away = true;
    }
    // (who already stands at the start goes away from it first: the marker of a race comes when he is over 10 m from it)
    if (Math.hypot(this.pos[0] - x, this.pos[1] - y) < 10.5) for (const [dx, dy] of [[-13, 0], [13, 0], [0, -13], [0, 13]]) if ((await this.go([[x + dx, y + dy]], { within: 1 })).startsWith('there')) break;
    this.heard = this.said.length;
    for (const [pace, within] of [['run', 5], ['walk', 0.5]]) {
      const how = await this.go([[x, y]], { pace, within });
      if (!how.startsWith('there')) return /is in a vehicle now|^something took the player/.test(how) ? '' : how;                   // (it began, and gave him one, or took him to its place)
    }
    return '';
  }
  // Did it begin? Some seconds to see it: yes(what was said since) tells
  async begun(yes, what) {
    for (let i = 0; i < 10; i++) {
      await this.see();
      if (yes(this.said.slice(this.heard))) return '';
      await this.do({ do: 'wait', seconds: 0.5 });
    }
    return `it did not begin${sp() ? `, with the player ${num(Math.hypot(this.pos[0] - what.x, this.pos[1] - what.y))} m from the middle of its start${liveNow()?.need.length ? ` (the game was opened before your last changes: ${liveNow().need.join(', ')})` : ''}` : ''}`;
  }
  async jump([x, y, z], n) {
    if (z === undefined) z = await floorAt(x, y, this.pos[2] - 1, this.job);
    const r = await this.do({ do: 'put', pos: [x, y, (z ?? this.pos[2] - 1) + 1], interior: interiorAt(x, y, z ?? 0) });
    this.taken.push(n + 1);
    return r.loaded === false ? ', and the map there was still loading' : '';
  }
  async step(s, n, what) {
    const at = `play_game, step ${n + 1}`, secs = Math.max(0.05, Math.min(30, +(s.seconds ?? (what === 'shoot' ? 4 : 1)) || 1));
    if (what !== 'lap' && gameTest()) gameTest().lapLeft = null;
    if (this.dialog && BODY.has(what)) throw new AiError(`${at}: the dialog ${JSON.stringify(this.dialog.title)} is open, and nobody moves with it on the screen. Answer it first (answer).`);
    if (what === 'lap') return this.lap();
    if (what === 'go') return this.go(Array.isArray(s.go[0]) ? s.go : [s.go], s);
    if (what === 'hold') { const r = await this.do({ do: 'hold', keys: keyCodes(s.hold, at), seconds: secs }); return r.how === 'dead' ? this.wentText(r) : `held ${secs} s`; }
    if (what === 'press') { await this.do({ do: 'press', keys: keyCodes(s.press, at) }); return 'pressed'; }
    if (what === 'wait') { await this.do({ do: 'wait', seconds: Math.max(0, Math.min(30, s.wait)) }); return 'waited'; }
    if (what === 'look') { await this.do({ do: 'look', yaw: rad(s.look + 90), ...(s.pitch !== undefined ? { pitch: rad(Math.max(-60, Math.min(45, s.pitch))) } : {}) }); return 'turned'; }
    if (what === 'move_to') { await this.see(); const late = await this.jump(s.move_to, n); return `taken to ${this.pos.map(num).join(', ')}, without walking${late}`; }
    if (what === 'enter') {
      const named = typeof s.enter === 'string' && !['nearest', 'true', ''].includes(s.enter), q = named ? s.enter.trim().toLowerCase() : '', item = named && (gameMap().vehicles || []).find(v => v.uid === s.enter);
      const models = item ? [item.model] : named ? [...app.gd.models.values()].filter(d => d.type === 'cars' && (String(d.id) === q || vehicleName(d.id).toLowerCase().includes(q))).map(d => d.id) : [];
      if (named && !models.length) throw new AiError(`${at}: there is no vehicle ${JSON.stringify(s.enter)} in the game.`);
      const r = await this.do({ do: 'enter', models, at: item ? [item.x, item.y, item.z] : null }), name = r.model ? vehicleName(r.model) : '';
      if (r.how === 'none') throw new AiError(`${at}: ${named ? `no ${item ? `${vehicleName(item.model)} is at its place` : JSON.stringify(s.enter) + ' is near enough to be in the game'}` : 'no vehicle is near enough'}. Go to one first, or use set { "vehicle": "Infernus" }.`);
      return r.to ? `on the way to the ${name}: ${await this.wentText(r, false)}` : r.how === 'in' ? `in the ${name}` : r.how === 'dead' ? this.wentText(r) : `did not get into the ${name}: is its door against something, or locked?`;
    }
    if (what === 'leave') { const r = await this.do({ do: 'leave' }); return r.how === 'foot' ? 'was on foot already' : r.how === 'out' ? 'got out' : r.how === 'dead' ? this.wentText(r) : 'did not get out'; }
    if (what === 'shoot') {
      const place = Array.isArray(s.shoot) ? s.shoot : null;
      if (!place && s.shoot !== true && s.shoot !== 'person') throw new AiError(`${at}: shoot is [x, y, z], or "person": the nearest one.`);
      if (place && place.length < 3) throw new AiError(`${at}: shoot is [x, y, z], with the height.`);
      const r = await this.do({ do: 'shoot', at: place, seconds: secs });
      const no = { unarmed: 'the player has no gun in the hand: set { "weapon": "m4" } gives one', nobody: 'nobody is near', vehicle: 'the player is in a vehicle: leave it first' }[r.how];
      return no || (r.how === 'dead' ? this.wentText(r) : `${r.shots} shots${r.life ? `, at the person of the skin ${r.model}: health ${r.life[0]} before, ${r.life[1] || '0 (dead)'} after` : ', at that place'}`);
    }
    if (what === 'chat') { await this.chat(String(s.chat).slice(0, 128)); return 'written'; }
    if (what === 'answer') {
      const v = s.answer, r = await this.do({ do: 'answer', ...(v === false ? { no: true } : typeof v === 'number' ? { row: Math.max(1, Math.min(100, Math.round(v))) } : typeof v === 'string' ? { text: v } : {}) });
      if (r.how === 'none') throw new AiError(`${at}: no dialog is on the screen.`);
      return `answered ${JSON.stringify(r.was)}`;
    }
    const race = what === 'race', o = playOf(race, s[what], at, gameMap());
    this.away = false;
    const how = race ? await this.race(o, n) : await this.sequence(o, n);
    return how || `started${this.away ? ' (the player was taken near its start)' : ''}`;
  }
  // A race begins as for who plays: in the Singleplayer, in its marker; in the Multiplayer, in the menu of /race
  // Out of the race of the server one is still in: nobody begins another one, or a sequence, from it. Was he in one?
  async leaveRace() {
    const list = raceList(gameMap()), close = async () => { for (let i = 0; i < 3 && this.dialog; i++) await this.do({ do: 'answer', no: true }); };
    for (let i = 0; i < Math.min(list.length, 12); i++) {
      await this.chat('/race');
      if ((await this.do({ do: 'menu' })).how !== 'done') return false;
      if (list.length > 1) await this.do({ do: 'answer', row: i + 1 });
      if (this.dialog?.text.split('\n')[0].trim().startsWith(t('Sair da corrida'))) { await this.do({ do: 'answer', row: 1 }); await close(); await this.do({ do: 'wait', seconds: 0.5 }); return true; }
      await close();
    }
    return false;
  }
  // Begins it, and once more when it did not because the player was still in a race
  async outOfRace(fn) { const from = this.said.length, no = await fn(), left = () => this.said.slice(from).some(s => s.startsWith(t('Você saiu da corrida.'))); return no && !sp() && raceList(gameMap()).length && (left() || await this.leaveRace()) ? fn() : no; }
  race(o, n) { return this.outOfRace(() => this.toRace(o, n)); }
  sequence(o, n) { return this.outOfRace(() => this.toSequence(o, n)); }
  async toRace(o, n) {
    if (sp()) {
      const pts = racePoints(gameMap().checkpoints, o);
      if (pts.length < 2) throw new AiError(`play_game: the race ${JSON.stringify(o.name)} has less than 2 points.`);
      const s = startGrid(o, pts, await raceGround(gameMap()).catch(() => null))[0], how = await this.toStart(s.x, s.y, s.z, n);
      return how || this.begun(RACE_ON.bind(this), s);
    }
    const list = raceList(gameMap()).map(e => e.race), i = list.indexOf(o);
    if (i < 0) throw new AiError(`play_game: the race ${JSON.stringify(o.name)} has less than 2 points.`);
    await this.chat('/race');
    if ((await this.do({ do: 'menu' })).how !== 'done') return 'the menu of the races did not open';
    this.heard = this.said.length;
    if (list.length > 1) await this.do({ do: 'answer', row: i + 1 });
    await this.do({ do: 'answer', row: 1 });                              // "Start it and join"
    if (this.dialog?.kind === 'input') await this.do({ do: 'answer', text: '3' });          // (seconds until it goes)
    await this.do({ do: 'wait', seconds: 1 });
    return this.dialog ? 'its menu is still open' : this.begun(RACE_ON.bind(this));
  }
  async toSequence(o, n) {
    if (sp()) { if (!o.start) return 'it has no start'; return await this.toStart(o.start.x, o.start.y, o.start.z, n) || this.begun((l) => l.length > 0, o.start); }
    this.heard = this.said.length;
    await this.chat('/' + o.cmd);
    const busy = t('Você já está na corrida "%s". Para sair dela, digite /race.').split('%s')[0];      // (outOfRace leaves it, and tries again)
    return this.begun((l) => l.length > 0 && !l.some(x => /unknown command/i.test(x) || x.startsWith(busy)));
  }
}
// What is left of a way for who is at that place
function near(way, [x, y]) {
  let best = 0, d = Infinity;
  way.forEach((q, i) => { const e = Math.hypot(q[0] - x, q[1] - y); if (e < d) { d = e; best = i; } });
  return way.slice(Math.min(best + 1, way.length - 1));
}
// The ground of a place, near the level he is on where there are two (not what is over it)
async function floorAt(x, y, z, job) {
  const land = Land.of(gameMap());
  await land.load([[x, y]], 2, job);
  const all = land.surfaces(x, y).filter(q => q.land && !q.tree);
  return all.length > 1 ? all.reduce((m, q) => (Math.abs(q.z - z) < Math.abs(m.z - z) ? q : m)).z : land.at(x, y)?.z;
}

const MORE = {
  shoot: ['any', 'aims and shoots, for some seconds: "person", the nearest one, or [x, y, z] (whoever stands there)'],
  chat: ['text', 'Multiplayer: writes this in the chat, as "/race"'], answer: ['any', 'Multiplayer: answers the dialog on the screen: the row of its list (1: the first one), the words it asks for, true, or false for its other button'],
};
const stepsHere = () => ({ ...STEP, shoot: MORE.shoot, ...(sp() ? {} : { chat: MORE.chat, answer: MORE.answer }) });
const doesHere = () => [...DOES, 'shoot', ...(sp() ? [] : ['chat', 'answer'])];

ACTIONS.play_game = {
  about: 'plays the map in the game of your test, the one test_map "game" with behind opened, with the buttons of the game: walks, drives, gets into vehicles, presses keys, shoots, starts the races and the sequences, and tells what happens (texts of the screen and of the chat, health, how far he got). '
    + 'The steps are the ones of play_test. What says "taken" was not walked: never tell the user that you tested that way. Without steps and set, only tells how it goes',
  look: true, test: true,
  args: { set: ['any', `the options to change: { ${Object.entries(SET).map(([k, [, about]]) => `${k} (${about})`).join(', ')} }`],
    steps: ['list', `what the player does, in order, up to ${STEPS}, as in play_test (${DOES.join(', ')}). Also ${Object.entries(MORE).map(([k, [, about]]) => `{ ${k} } ${about}`).join('; ')}`],
    picture: ['yes', 'the screen of the player at the end'] },
  more: async () => `The steps: ${Object.entries(stepsHere()).map(([k, [, about]]) => `${k}: ${about}`).join('; ')}. The keys are the ones of the game: W A S D, Space runs, Shift jumps and climbs, F gets in and out of vehicles, LMB shoots, RMB aims, H the horn. ${weathersText()}`,
  async run(a, job) {
    const set = plainSet(a.set, 'play_game'), out = [];
    if (a.steps && a.steps.length > STEPS) throw new AiError(`play_game: up to ${STEPS} steps in one use.`);
    if (!gameTest()) throw noGame('play_game');
    if (!ownGame(job)) throw new AiError('play_game: that game is of another AI program.');
    const kinds = stepsHere(), names = doesHere(), does = (a.steps || []).map((s, i) => stepOf(s, i, 'play_game', kinds, names));
    const g = new Game(job, performance.now() + MOST);
    if (does.length || Object.keys(set).length) {
      job.say(t('jogando no GTA'));
      try {
        await g.see();
        if (Object.keys(set).length) out.push('Changed: ' + (await g.set(set)).join('; ') + '.');
        for (const [i, s] of (a.steps || []).entries()) out.push(`${i + 1}. ${await g.step(s, i, does[i])}`);
      } catch (err) {
        const n = out.filter(l => /^\d+\. /.test(l)).length;
        if (!(err instanceof Over) && (job.stopped || !(err instanceof AiError))) throw err;
        out.push(`${err.message}${n < does.length ? ` Steps done: ${n} of ${does.length}.` : ''}`);
      }
      if (g.taken.length) out.push(`Without walking there: step ${g.taken.join(', ')}. The way to that place was not tested.`);
      if (g.said.length) out.push(`On the screen${sp() ? '' : ' and in the chat'} meanwhile: ${[...new Set(g.said)].slice(-25).map(x => JSON.stringify(x)).join(', ')}.`);
      if (g.hurt !== null && g.seen && g.hurt < g.seen.health - 1) out.push(`The health of the player went down to ${g.hurt}.`);
    }
    const now = await gameSeen(true), news = gameTest() ? mapNews() : '';
    if (news) out.push(news);
    out.push(gameTest() ? now || 'The game is closed.' : lentGame() ? TAKEN : 'Your test in the game is over: the user ended it, or its time ended.');
    if (!a.picture) return out.join('\n');
    const img = await screenOf().catch(() => null);
    return img ? { text: out.join('\n') + '\nThe picture: the screen of the player now.', images: [img] } : out.join('\n');
  },
};
