// SPDX-License-Identifier: MPL-2.0
// The races of the project in "Test in editor" (ui/walkTest.js), run alone: chosen in the bar (the /race command of Multiplayer) or, in Singleplayer,
// by going into the red marker of the start. The player goes to the first place of the grid, in the vehicle of the race when it has one, waits for the
// countdown and goes through the points one at a time, with the laps, the time, its limit and the prize of the first place (the scripts:
// editor/racePawn.js and formats/cleoRace.js). The rivals and the opening shots are left out.
import { app, esc } from './common.js';
import { t } from './i18n.js';
import { onScreen } from './walkHud.js';
import { racePoints, raceGrid, pointAir } from '../world/checkpoints.js';
import { RACE_DEFAULT_VEHICLE } from '../world/vehicleNames.js';
import { raceGround } from '../editor/raceAuto.js';
import { marker } from './seqRun.js';

const START_R = 3;                      // m: the start marker (Singleplayer)
const RESULT = 4;                       // s the result stays before the player goes back
const LOAD_MOST = 12;                   // s waiting for the collision of the start
const D2R = Math.PI / 180;
const timeText = (s) => { const d = Math.max(0, Math.floor(s * 10)); return `${Math.floor(d / 600)}:${String(Math.floor(d / 10) % 60).padStart(2, '0')}.${d % 10}`; };

export class WalkRace {
  // api: see ui/walkTest.js
  constructor(api) {
    this.api = api;
    this.run = null;                     // { race, pts, n, loop, total, done, state: 'load' | 'count' | 'go' | 'end', at, beat, start, lapAt, best, car, back }
    this.chosen = ''; this.starts = []; this.ready = false; this.busy = false;
    this.projectChanged();
  }
  projectChanged() {
    const p = app.project;
    this.races = (p.races || []).filter(r => racePoints(p.checkpoints, r).length > 1);
    if (!this.races.some(r => r.uid === this.chosen)) this.chosen = this.races[0]?.uid || '';
    this.show();
    this.placeStarts();
  }
  // Only the point he goes to is on the map, as in the game
  show() {
    this.hideLines();
    const r = this.run, now = r?.state === 'go' ? r.pts[this.index()]?.uid : '';
    for (const c of app.project.checkpoints || []) if (c.route) this.api.hide(c.uid, 'race', c.uid !== now);
  }
  // (the route and the places of the grid that the editor draws are not in the game)
  hideLines() {
    if (!this.races.length || this.lines?.parent) return;
    this.lines = app.vp.scene.getObjectByName('raceRoutes');
    if (this.lines) this.lines.visible = false;
  }
  index() { const r = this.run; return r.loop ? (r.done % r.n + 1) % r.n : r.done + 1; }

  // Singleplayer: the red marker of each race, at the first place of the grid
  async placeStarts() {
    if (!this.api.sp || !this.races.length) return;
    const gz = await raceGround(app.project).catch(() => null);
    if (this.gone) return;
    this.clearStarts();
    for (const race of this.races) {
      const g = raceGrid({ ...race, gridCount: 1, gridCols: 1 }, racePoints(app.project.checkpoints, race), gz)[0];
      if (!g) continue;
      const m = marker(g.x, g.y, g.z, START_R);
      m.userData.inGame = true;
      app.vp.scene.add(m);
      this.starts.push({ race, g, m });
    }
    this.ready = false;
  }
  clearStarts() { for (const s of this.starts) { s.m.removeFromParent(); s.m.geometry.dispose(); s.m.material.dispose(); } this.starts = []; }

  async start(uid) {
    const { api } = this, race = this.races.find(r => r.uid === uid);
    if (!race || this.run || this.busy || api.busy()) return;            // (not while he is dead, in a door or in a window)
    this.busy = true;
    const pts = racePoints(app.project.checkpoints, race), gz = await raceGround(app.project).catch(() => null);
    const slot = !this.gone && raceGrid(api.sp ? { ...race, gridCount: 1, gridCols: 1 } : race, pts, gz)[0];
    this.busy = false;
    if (!slot) return;
    const loop = race.mode === 'circuit' && pts.length > 2, n = pts.length, at = api.at(), model = race.gridModel || RACE_DEFAULT_VEHICLE[race.category] || 0;
    const run = this.run = { race, pts, n, loop, total: loop ? n * race.laps : n - 1, done: 0, state: 'load', at: api.now(), best: 0, car: null, back: { ...at } };
    for (const s of this.starts) s.m.visible = false;
    this.show();
    api.hold(true);
    const heading = slot.angle * D2R;
    if (model) {
      api.leaveCar();
      api.goTo(slot.x, slot.y, slot.z, heading);
      const rec = await api.cars.give(model, slot.x, slot.y, slot.z, heading, { nitro: race.nitro });
      if (this.gone || this.run !== run) { if (rec && !this.gone) api.cars.remove(rec.uid); return; }
      run.car = rec?.uid || null;
      if (rec) await api.enter(rec);
    } else api.goTo(slot.x, slot.y, slot.z, heading);
  }

  tick() {
    const { api, run } = this, now = api.now();
    this.hideLines();
    if (!run) {
      if (!this.starts.length || this.busy || api.busy()) return;
      const at = api.at(), s = this.starts.find(q => Math.hypot(at.x - q.g.x, at.y - q.g.y) <= START_R && Math.abs(at.z - q.g.z) < 3);
      if (s && this.ready) this.start(s.race.uid); else if (!s) this.ready = true;
      return;
    }
    const race = run.race;
    if (run.state === 'load') {
      if ((api.waiting() || (run.car && !api.car()) || now - run.at < 0.6) && now - run.at < LOAD_MOST) return;
      if (race.god) api.hud.proof = true;
      Object.assign(run, { state: 'count', beat: 3, at: now });
    }
    if (run.state === 'count') {
      if (now < run.at) return;
      api.say(run.beat ? `~y~${run.beat}` : `~g~${onScreen('Vai!')}`, 3, 1);
      api.sound(run.beat ? 1056 : 1057);
      if (run.beat--) { run.at = now + 1; return; }
      api.hold(false);
      Object.assign(run, { state: 'go', start: now, lapAt: now, near: Infinity, nearAt: now });
      this.show();
      return;
    }
    if (run.state === 'end') { if (now >= run.at) this.finish(); return; }
    // on the way
    const at = api.at(), p = run.pts[this.index()], air = pointAir(p), car = api.car(), z = car ? at.z + 1 : at.z, r = p.size / 2 + (car ? 1.5 : 0.5), flat = Math.hypot(at.x - p.x, at.y - p.y), far = Math.hypot(flat, z - p.z);
    if (air ? far <= Math.max(3, r) : flat <= r && Math.abs(at.z - p.z) < Math.max(6, r)) { this.pass(now); return; }
    if (race.timeLimit && now - run.start >= race.timeLimit) { this.over(`~r~${onScreen('Fim do tempo')}`); return; }
    if (far < run.near - 2) { run.near = far; run.nearAt = now; }
    else if (api.sp && race.stall && now - run.nearAt >= race.stall) this.over(`~r~${onScreen('Corrida cancelada')}`, t('Você ficou {0} segundos sem avançar na corrida.', race.stall));
  }
  pass(now) {
    const { api, run } = this, { race } = run;
    run.done++;
    run.near = Infinity; run.nearAt = now;
    if (run.loop && run.done % run.n === 0) {
      const lap = now - run.lapAt;
      if (!run.best || lap < run.best) run.best = lap;
      run.lapAt = now;
      if (run.done < run.total) api.say(`~w~${onScreen('Volta')} ~y~${run.done / run.n + 1}/${race.laps}`, 3, 1.5);
    }
    if (run.done < run.total) { api.sound(1138); this.show(); return; }
    run.time = now - run.start;
    api.sound(1058);
    const pz = race.prizes[0];
    if (pz) {
      if (pz.money) api.hud.money += pz.money;
      if (pz.health) api.hud.heal(pz.health);
      if (pz.armour) api.hud.setArmour(pz.armour);
      if (pz.weapon) api.hud.give(pz.weapon, pz.ammo);
    }
    this.over(`~y~1~n~~w~${timeText(run.time)}`);
  }
  // The race is over: the text, then the player goes back
  over(text, more = '') {
    const { api, run } = this;
    api.say(text, 3, RESULT);
    if (more) api.log(more);
    api.hold(false);
    Object.assign(run, { state: 'end', at: api.now() + RESULT });
    this.show();
  }
  finish() {
    const { api, run } = this;
    if (!run) return;
    this.run = null;
    api.hold(false);
    if (run.race.god) api.hud.proof = false;
    if (run.car) { api.leaveCar(); api.cars.remove(run.car); }
    if (run.race.backToStart) api.goTo(run.back.x, run.back.y, run.back.z, run.back.heading);
    for (const s of this.starts) s.m.visible = true;
    this.ready = false;
    this.show();
  }
  cancel() { if (this.run) { this.api.say(onScreen('Corrida cancelada'), 3, 2); this.finish(); } }

  // The lines at the right of the screen
  text() {
    const run = this.run;
    if (!run || (run.state !== 'go' && run.state !== 'end')) return '';
    const now = this.api.now(), { race } = run, lines = [], time = run.time ?? now - run.start;
    if (run.loop) lines.push(`~y~${onScreen('Volta')} ~w~${Math.min(race.laps, Math.floor(run.done / run.n) + 1)}/${race.laps}`);
    lines.push(`~y~${onScreen('Ponto')} ~w~${Math.min(run.total, run.done + 1)}/${run.total}`, `~y~${onScreen('Tempo')} ~w~${timeText(time)}`);
    if (run.best) lines.push(`~y~${onScreen('Melhor volta')} ~w~${timeText(run.best)}`);
    if (race.timeLimit && run.state === 'go') { const left = Math.max(0, Math.ceil(race.timeLimit - (now - run.start))); lines.push(`~y~${onScreen('Restam')} ~r~${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`); }
    return lines.join('~n~');
  }
  marks() {
    const run = this.run;
    if (run?.state === 'go') { const p = run.pts[this.index()]; return [{ x: p.x, y: p.y, color: '#e8322e', edge: true }]; }
    return run ? [] : this.starts.map(s => ({ x: s.g.x, y: s.g.y, icon: 53, edge: true }));
  }

  // The piece of the bar: the race to start, or the one on
  bar() {
    if (!this.races.length) return '';
    if (this.run) return `<span class="walk-seq"><b>${esc(this.run.race.name)}</b><button type="button" class="btn small" data-walk="raceStop"><svg><use href="#i-x"/></svg>${esc(t('Cancelar'))}</button></span>`;
    const opts = this.races.map(r => `<option value="${esc(r.uid)}" ${r.uid === this.chosen ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    return `<span class="walk-seq"><select data-walk-race aria-label="${esc(t('Corrida'))}">${opts}</select>`
      + `<button type="button" class="btn small" data-walk="raceGo" title="${esc(this.api.sp ? t('Ou entre no marcador vermelho da largada') : t('Como o comando /{0}', 'race'))}"><svg><use href="#i-flag"/></svg>${esc(t('Correr'))}</button></span>`;
  }
  // A click or a choice in that piece: true when it was one
  input(e) {
    const sel = e.target.closest?.('[data-walk-race]');
    if (sel && e.type === 'change') { this.chosen = sel.value; return true; }
    const act = e.type === 'click' ? e.target.closest('[data-walk]')?.dataset.walk : '';
    if (act === 'raceGo') { this.start(this.chosen); return true; }
    if (act === 'raceStop') { this.cancel(); return true; }
    return false;
  }
  dispose() { this.gone = true; this.run = null; this.clearStarts(); if (this.lines) this.lines.visible = true; }
}
