// SPDX-License-Identifier: MPL-2.0
// The sequences of objectives in Test in editor (ui/walkTest.js): one at a time, started from the bar (as its command starts it in Multiplayer)
// or, in Singleplayer, by walking into its red start marker. The objective of each step shows as in the game, its place gets a marker
// (a red cylinder on a point, like the game's, or a yellow beam over an area or a pickup), the time left shows on the right, and the actions run as the areas' do. A step
// fails as in the game: its time, the player who dies or, when it says so, who leaves the vehicle. In Singleplayer the cancel key of the sequence works.
import * as THREE from 'three';
import { app, esc } from './common.js';
import { t } from './i18n.js';
import { onScreen } from './walkHud.js';
import { usesArea, usesPoint, stepPlace, stepLimit, seqActionOk, leaveOk } from '../editor/sequences.js';

const START_R = 1.2;            // m: the start marker (Singleplayer), as in the game
const PICK_R = 1.5;             // m: a pickup is taken this close
let R = null;                   // { api, chosen, run: { s, i, from, limit, inSince }, marks, start, starting }

// api: { now () (s), at () { x, y, z } (the feet), inArea (area), run (owner, actions), say (text, style, seconds), log (text), camOff (),
// car () { uid, model } or null, spot (uid): where an item is now, wasPicked (uid, since): a pickup taken since then }
export function seqWalkStart(api) {
  seqWalkStop();
  const list = app.project.sequences || [];
  R = { api, chosen: list[0]?.uid || '', run: null, marks: new THREE.Group(), start: null, ready: false };
  R.marks.userData.noPick = R.marks.userData.inGame = true;
  app.vp.scene.add(R.marks);
}
export function seqWalkStop() {
  if (!R) return;
  R.marks.parent?.remove(R.marks);
  R.marks.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  R = null;
}

// A marker of the game: a red cylinder (r: its radius), the color of the markers of the game's missions, or a beam over the place
export function marker(x, y, z, r, beam = false, color = beam ? 0xffd84a : 0xe8322e) {
  const h = beam ? 60 : 2.2;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: beam ? 0.35 : 0.5, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z + h / 2);
  m.renderOrder = 998;
  m.raycast = () => {};
  m.userData.noPick = true;
  return m;
}
function clearMarks() { R.marks.children.slice().forEach(o => { R.marks.remove(o); o.geometry?.dispose(); o.material?.dispose(); }); R.start = null; }

const seqOf = (uid) => (app.project.sequences || []).find(s => s.uid === uid);
const words = (s) => String(s || '').replace(/\{player\}/g, onScreen('Jogador')).replace(/[{}]/g, '');
const sp = () => app.project.mode === 'sp';
const acts = (list) => list.filter(a => seqActionOk(a.type, app.project.mode));

function begin(s) {
  if (!R || R.run) return;
  R.run = { s, i: -1 };
  if (!s.steps.length) { win(); return; }
  step(0);
}
function step(i) {
  const run = R.run, s = run.s, st = s.steps[i], api = R.api;
  clearMarks();
  Object.assign(run, { i, from: api.now(), limit: stepLimit(st), inSince: -1, drove: !!api.car() });
  if (st.text) api.say(words(st.text), sp() ? 'text' : 3, st.textTime / 1000);
  const p = stepPlace(app.project, st);
  if (st.marker && p) R.marks.add(usesPoint(st) ? marker(p.x, p.y, p.z, Math.max(1, st.size / 2)) : marker(p.x, p.y, p.z, 0.4, true));
  if (st.type === 'wait' && st.cam) api.run(s, [{ type: 'camera', cam: st.cam, time: Math.round(st.seconds * 1000) }]);
  api.run(s, acts(st.onStart));
  app.vp.requestRender();
}
// The step is done: its scene ends, its last actions run, and the next step comes after them (their waits too)
function pass() {
  const run = R.run, s = run.s, st = s.steps[run.i], list = acts(st.onEnd), wait = list.reduce((n, a) => n + (a.wait || 0), 0) / 1000;
  clearMarks();
  if (st.type === 'wait' && st.cam) R.api.camOff();
  R.api.run(s, list);
  if (wait) run.next = R.api.now() + wait; else next();
}
function next() { const run = R.run; run.next = 0; if (run.i + 1 < run.s.steps.length) step(run.i + 1); else win(); }
function stop(text, style) {
  R.run = null;
  R.ready = false;
  clearMarks();
  R.api.camOff();
  if (text) R.api.say(text, style, 5);
  app.vp.requestRender();
}
function win() {
  const s = R.run.s, pz = s.prize, list = [];
  stop(s.endText ? '~y~' + words(s.endText) : '', 0);
  if (pz.money) list.push({ type: 'money', amount: pz.money });
  if (pz.weapon) list.push({ type: 'weapon', weapon: pz.weapon, ammo: pz.ammo });
  if (pz.teleport) list.push({ type: 'teleport', x: pz.x, y: pz.y, z: pz.z, rot: pz.rot });
  R.api.run(s, list);
}
// (called when he dies)
export function seqWalkDied() { const run = R?.run; if (run && !run.next) { if (run.s.steps[run.i].failDeath) fail(); else R.api.camOff(); } }
export function seqWalkCancel() { if (R?.run) stop(onScreen('Sequência cancelada.'), sp() ? 'text' : 3); }
// The key that cancels the one on (Singleplayer), 0 when there is none
export const seqWalkKey = () => (R?.run && sp() ? R.run.s.cancelKey : 0);
// Where it leads, for the radar
export function seqWalkMarks() {
  if (!R) return [];
  const st = R.run?.s.steps[R.run.i], p = st ? stepPlace(app.project, st) : sp() && R.start ? seqOf(R.chosen)?.start : null, at = p && st?.type === 'vehicle' ? R.api.spot(st.vehicle) || p : p;
  return at && (!st || st.marker) ? [{ x: at.x, y: at.y, color: '#ffd84a', edge: true }] : [];
}
function fail() { const s = R.run.s; stop(s.failText ? '~r~' + words(s.failText) : '', 0); }

// At each frame: the start marker (Singleplayer), then the step of now
export function seqWalkTick() {
  if (!R) return;
  const api = R.api, k = api.at(), now = api.now();
  if (!R.run) {
    const s = sp() ? seqOf(R.chosen) : null;
    if (!s) { if (R.start) clearMarks(); return; }
    if (!R.start) { R.start = marker(s.start.x, s.start.y, s.start.z, START_R); R.marks.add(R.start); app.vp.requestRender(); }
    const inside = Math.hypot(k.x - s.start.x, k.y - s.start.y) <= START_R && Math.abs(k.z - s.start.z) < 2.5;
    if (inside && R.ready) begin(s);
    else if (!inside) R.ready = true;
    return;
  }
  const run = R.run, s = run.s, st = s.steps[run.i];
  if (run.next) { if (now >= run.next) next(); return; }
  if (run.limit > 0 && now - run.from >= run.limit) { fail(); return; }
  const car = api.car();
  if (car) run.drove = true;
  else if (run.drove && st.failVehicle && leaveOk(st)) { fail(); return; }
  const p = stepPlace(app.project, st), area = usesArea(st) ? app.project.find(st.area) : null;
  let ok = false;
  switch (st.type) {
    case 'goto':
    case 'reach':
      ok = area ? api.inArea(area) : p ? Math.hypot(k.x - p.x, k.y - p.y) <= Math.max(1, st.size / 2) + 1 && Math.abs(k.z - p.z) < 3 : true;
      break;
    case 'vehicle':
      // (the vehicle of the step was deleted: any one, as in the exported script)
      ok = !!car && (st.vehicle ? !app.project.find(st.vehicle) || car.uid === st.vehicle : !st.models?.length || st.models.includes(car.model));
      if (st.vehicle && R.marks.children[0]) { const v = api.spot(st.vehicle); if (v) { R.marks.children[0].position.x = v.x; R.marks.children[0].position.y = v.y; } }
      break;
    case 'pickup': ok = !p || api.wasPicked(st.pickup, run.from) || (Math.hypot(k.x - p.x, k.y - p.y) <= PICK_R && Math.abs(k.z - p.z) < 2); break;
    case 'stay':
      if (!area) ok = true;
      else if (api.inArea(area)) { if (run.inSince < 0) run.inSince = now; ok = now - run.inSince >= st.seconds; }
      else run.inSince = -1;
      break;
    default: ok = now - run.from >= st.seconds;
  }
  if (ok) pass();
}

// The time left of the step (on the right, as in the game), '' when it has none
export function seqWalkClock() {
  const run = R?.run;
  if (!run || run.next) return '';
  const st = run.s.steps[run.i], now = R.api.now();
  const left = run.limit > 0 ? run.limit - (now - run.from) : st.type === 'stay' && run.inSince >= 0 ? st.seconds - (now - run.inSince) : -1;
  if (left < 0) return '';
  const sec = Math.ceil(left);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// The piece of the bar: the sequence to start (and how), or the one on and its step
export function seqWalkBar() {
  const list = app.project.sequences || [];
  if (!R || !list.length) return '';
  if (R.run) {
    const s = R.run.s;
    return `<span class="walk-seq"><b>${esc(s.name)}</b> ${esc(t('Passo {0} de {1}', R.run.i + 1, s.steps.length))}`
      + `<button type="button" class="btn small" data-walk="seqStop"><svg><use href="#i-x"/></svg>${esc(t('Cancelar'))}</button></span>`;
  }
  const opts = list.map(s => `<option value="${esc(s.uid)}" ${s.uid === R.chosen ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<span class="walk-seq"><select data-walk-seq aria-label="${esc(t('Sequência'))}">${opts}</select>`
    + `<button type="button" class="btn small" data-walk="seqGo" title="${esc(sp() ? t('Ou entre no marcador vermelho do início') : t('Como o comando /{0}', seqOf(R.chosen)?.cmd || ''))}"><svg><use href="#i-flag"/></svg>${esc(t('Começar'))}</button></span>`;
}
// A click or a choice in that piece: true when it was one
export function seqWalkInput(e) {
  if (!R) return false;
  const sel = e.target.closest?.('[data-walk-seq]');
  if (sel && e.type === 'change') { R.chosen = sel.value; clearMarks(); R.ready = false; return true; }
  const act = e.type === 'click' ? e.target.closest('[data-walk]')?.dataset.walk : '';
  if (act === 'seqGo') { const s = seqOf(R.chosen); if (s) begin(s); return true; }
  if (act === 'seqStop' && R.run) { seqWalkCancel(); return true; }
  return false;
}
