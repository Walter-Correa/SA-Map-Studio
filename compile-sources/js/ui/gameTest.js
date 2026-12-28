// SPDX-License-Identifier: MPL-2.0
// How the GTA of a test opens: as always, in a window ("Open in a window", a choice of the user), or out of sight, for the AI alone: behind everything, with no
// sound, and with the mouse and the keyboard left to the user (game_window.py, in the server). For the last one, here is the test the user allowed and its bar
// over the map: how it goes, and the buttons that take the game over or end it. What the AI does with it is in js/ai/gameTest.js.
import { $, app, esc, postJSON, showConfirm, store, toast } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { closePeek, openPeek, peeking, setupPeek } from './gamePeek.js';
import { paused, setPause, when } from '../ai/around.js';
import { link } from '../ai/link.js';

export const MINUTES = [5, 10, 15, 20, 30, 45, 60];
// minutes: how long a test of the AI may take; mods: with the mods the user has in the Modloader?
export const aiGame = { minutes: 15, mods: 'out', peek: 'on' };
export function setAiGame(given) {
  if (MINUTES.includes(+given?.minutes)) aiGame.minutes = +given.minutes;
  if (['out', 'in'].includes(given?.mods)) aiGame.mods = given.mods;
  if (['on', 'off'].includes(given?.peek)) aiGame.peek = given.peek;
  store.set('aiGame', aiGame);
}

const QUIET = 5 * 60000;                          // ms without a sign of the AI until its game closes: the same time as for the rest of its work
let test = null;                                  // { id, by: the session of the AI, minutes, end, open, phase: 'opening' | 'joining' | 'playing' | '', openings, away: another game has the screen, slept,
                                                  // samp: the SA-MP version the user asked for, version: the one of the game that is open, peeked: was the panel of Peek opened by itself?,
                                                  // starts: how many times the map was put in the game, other: the user started the test server again while the game was theirs }
let lent = null;                                  // the test whose game the user took over, while that game is open: they can give it back, and it goes on
let hidden = false, bar = null, timer = 0, arrived = () => true, doing = '';
// fn: did the player get to the place of the test? (in the Singleplayer the game first goes through its menu and the intro: spLive.js)
export function setArrived(fn) { arrived = fn; }
export const gameTest = () => test;
// What is being checked in the game now (ai/gameReport.js), for the bar over the map
export function setDoing(text) { doing = text; render(); }

// What goes along when the server is asked to open the game: nothing, { window } or { behind, mods }
export const gameWay = () => (hidden && test ? { behind: test.id, mods: aiGame.mods === 'in', samp: test.samp || '' } : store.get('testWindow', false) ? { window: true } : {});
// The game that fn opens is the one of the AI
export async function outOfSight(fn) { hidden = true; notes.length = 0; try { return await fn(); } finally { hidden = false; } }
// The map that goes into the game that opens now: the project, or for the AI a copy of it with what it makes (ai/gameMap.js gives it)
let mapOfAi = () => app.project;
export function setTestMap(fn) { mapOfAi = fn; }
export const testMap = (behind = hidden && !!test) => (behind ? mapOfAi() : app.project);
// Where the player of the AI is born, when the camera is far from the map (null: where the window of the test says)
let startOfAi = null;
export function setTestStart(at) { startOfAi = at; }
export const testStart = () => (hidden && test ? startOfAi : null);
// What the editor has to say of the map that goes into the game of the AI: to the AI, and not to the user
const notes = [];
export const tellTest = (text) => notes.push(text);
export const testNotes = () => notes.splice(0);

function take(r) {
  if (!test || !r?.ok) return;
  if (r.id !== test.id) { over(r.why); return; }
  const was = test.open;
  if (was && !r.open && !r.fell && r.phase) r.open = true;          // (it closed just now, and the server is still finding out why)
  if (r.away !== test.away) setPause('full', r.away);
  if (r.slept > test.slept) app.emit('game-test', { what: 'slept', by: test.by });
  Object.assign(test, { away: r.away, slept: r.slept, open: r.open, phase: r.phase === 'playing' && !arrived() ? 'opening' : r.phase, openings: r.openings, end: performance.now() + r.left * 1000 });
  // (once in a test: closed by the user, it does not come back when the game opens again)
  if (test.open && !test.peeked) { test.peeked = true; if (aiGame.peek === 'on') openPeek(); }
  if (was && !r.open && r.fell) { if (FELL[r.fell]) toast(FELL[r.fell](), 'warn', 9000); app.emit('game-test', { what: r.fell, by: test.by }); }
}
// A game that closed without being asked: 'stuck', 'crash' or 'closed' (game_test_fell, in serve.py). The test goes on, and the AI may open it again
const FELL = { stuck: () => t('O jogo do teste da IA parou de responder e foi fechado.'), crash: () => t('O jogo do teste da IA fechou sozinho, com um erro.') };
// why: 'ai', 'user', 'time', 'front', 'taken', 'play', 'quiet' or 'project' (game_test_over, in serve.py)
const ENDED = {
  time: () => t('O tempo do teste da IA no jogo acabou, e o jogo foi fechado.'),
  front: () => t('Um mod da pasta do jogo trouxe o jogo para a frente, e o teste da IA foi encerrado.'),
  project: () => t('O teste da IA no jogo terminou, porque o projeto fechou.'),
  quiet: () => t('A IA ficou 5 minutos sem dar sinal, e o jogo do teste dela foi fechado.'),
};
function over(why) {
  const { by } = test, was = test;
  test = null; doing = '';
  setPause('full', false);
  clearTimeout(timer);
  if (why === 'taken') { lent = { ...was, peeked: !peeking() }; timer = setTimeout(lookLent, 2000); }
  closePeek();
  render();
  if (ENDED[why]) toast(ENDED[why](), 'warn', 9000);
  app.emit('game-test', { what: why, by });
}

// How long the AI of the test does nothing. Counted turn by turn: the time the computer sleeps is none of hers
let idle = 0, turnAt = 0;
function quiet() {
  const now = performance.now(), gone = Math.min(now - turnAt, 90000);
  turnAt = now;
  if (paused() || [...link.jobs.values()].some(j => j.session === test.by) || now - (link.used.get(test.by) ?? 0) < gone + 100) idle = 0; else idle += gone;
  return idle > QUIET;
}
async function look() {
  const now = test;
  if (quiet()) await endGameTest('quiet').catch(() => { /* the server did not answer: again at the next turn */ });
  if (test !== now || !test) return;
  try { const r = await postJSON('/api/game/state'); if (test === now) take(r); } catch { /* the server did not answer: again at the next turn */ }
  if (test !== now || !test) return;
  render();
  timer = setTimeout(look, 1000);
}

// The game that the user took over: is it still open? Every 2 s, only while it is
async function lookLent() {
  const now = lent;
  if (!now) return;
  try { const r = await postJSON('/api/game/state'); if (lent === now && r.ok && r.lent !== now.id) dropLent(); } catch { /* the server did not answer: again at the next turn */ }
  if (lent !== now || !now) return;
  render();
  timer = setTimeout(lookLent, 2000);
}
function dropLent() {
  if (!lent) return;
  lent = null;
  clearTimeout(timer);
  render();
  app.emit('game-test', { what: 'gone', by: '' });
}
export const lentGame = () => lent;
// The user starts their own test in the Multiplayer: the open game goes into it by itself, with another map
export function lentToOther() { if (lent) lent.other = true; }
// The game that the user took over goes back to the AI, out of sight and as it is, and its test goes on. by: the session of the AI
export async function giveBack(by) {
  if (!lent) throw new Error(t('O jogo do teste já fechou.'));
  const r = await postJSON('/api/game/back', allowance());
  if (!r.ok) throw new Error(r.error || 'erro');
  if (!lent) return;
  clearTimeout(timer);
  test = { ...lent, by, minutes: aiGame.minutes, open: true, away: false, slept: 0, phase: r.phase, openings: r.openings, end: performance.now() + r.left * 1000 };
  lent = null;
  idle = 0; turnAt = performance.now();
  timer = setTimeout(look, 500);
  app.emit('game-test', { what: 'back', by });
  take(r);
  render();
}

// The user said yes: the test begins. The server says what is wrong when it cannot
export async function beginGameTest(by) {
  const r = await postJSON('/api/game/allow', allowance());
  if (!r.ok) throw new Error(r.error || 'erro');
  lent = null;
  idle = 0; turnAt = performance.now();
  test = { id: r.id, by, minutes: aiGame.minutes, open: false, away: false, slept: 0, phase: '', openings: r.openings, all: r.openings, end: performance.now() + r.left * 1000 };
  clearTimeout(timer);
  timer = setTimeout(look, 500);
  render();
}
// What the user allows, as they chose in the panel
const allowance = () => (
  { minutes: aiGame.minutes, play: when.play, full: when.full, texts: {
    title: 'SA Map Studio', ended: t('O teste da IA no jogo foi encerrado. Agora você pode abrir o GTA.'),
    ask: `${t('A IA está testando o seu mapa no GTA, e só um GTA abre de cada vez.')}\n\n${t('Sim: assumir este jogo, do jeito que ele está.')}\n${t('Não: encerrar o teste da IA. Depois, abra o seu jogo de novo.')}\n${t('Cancelar: a IA continua testando.')}`,
  } });
// Waits until the player is on the map, or the game closes, or ms go by; 'playing', 'closed', 'over', or the phase it is still in
export async function gameReady(ms, check = () => {}) {
  const id = test?.id;
  for (const end = performance.now() + ms; ;) {
    if (!test || test.id !== id) return 'over';
    take(await postJSON('/api/game/state'));
    if (test?.id !== id) return 'over';
    if (test.phase === 'playing') return 'playing';
    if (!test.open && !test.phase) return 'closed';                    // (with a phase, the server is still finding out why)
    if (performance.now() > end) return test.phase;
    await new Promise(done => setTimeout(done, 400));
    check();
  }
}
export async function endGameTest(by = 'user') {
  if (!test) return;
  const id = test.id;
  if (bar) for (const b of bar.querySelectorAll('button')) b.disabled = true;
  const r = await postJSON('/api/game/end', { test: id, by });
  if (test?.id === id) take(r);
}
// The user chose another way in the panel; or, for this test only (go), the AI goes on whatever is on their screen
export function tellWays(go = false) { if (test) postJSON('/api/game/ways', { play: when.play, full: go ? 'go' : when.full }).catch(() => { /* the test ended */ }); }
// The user opens the game with the map while the AI tests in it: may it open? As they chose in the panel, or as they say now
export async function giveWay() {
  if (!test) return true;
  const own = !test.open || when.play === 'end' ? true : await showConfirm(t('A IA está testando o seu mapa no GTA, e só um GTA abre de cada vez.'), { confirmText: t('Encerrar o teste e abrir'), cancelText: t('Assumir o jogo da IA') });
  if (own) await endGameTest(); else if (own === false && test?.open) await takeOver();
  return !!own;
}
async function takeOver() {
  const r = await postJSON('/api/game/take');
  if (!r.ok) { toast(r.error, 'warn', 6000); return; }
  toast('O jogo agora é seu.', 'ok', 4000);
  take(r);
}

// "Give back to the AI" of the bar: the AI is told to go on (ai/gameTest.js)
let given = () => {};
export const onGiven = (fn) => { given = fn; };
async function backByUser() {
  const by = lentTo();
  if (!by) return;
  await giveBack(by);
  toast('O jogo voltou para a IA.', 'ok', 4000);
  given(by);
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// How it goes: [the kind of its light, the words]
const howNow = () => (test.away ? ['wait', t('Esperando você fechar o outro jogo')] : test.phase === 'playing' ? ['ok', doing || t('No mapa')] : test.phase === 'joining' ? ['wait', t('Entrando no servidor…')] : test.open ? ['wait', t('Abrindo o jogo…')] : ['off', t('Jogo fechado')]);
// (with nobody to give it back to, there is no bar)
const lentTo = () => (lent && link.on && (link.programs.has(lent.by) ? lent.by : [...link.programs.keys()].at(-1))) || '';
function render() {
  if (!test && !lentTo()) { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar live-bar'; bar.id = 'gameTestBar';
    bar.translate = false;
    bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-game]');
      if (b?.dataset.game === 'peek') { if (peeking()) closePeek(); else openPeek(); render(); return; }
      if (b?.dataset.game === 'back') b.disabled = true;
      if (b) (b.dataset.game === 'take' ? takeOver() : b.dataset.game === 'back' ? backByUser() : endGameTest()).catch(err => toast(t(String(err.message || err)), 'error', 6000)).finally(render);
    });
  }
  const button = (act, icon, label, title, off = false, more = '') => `<button type="button" class="btn small" data-game="${act}"${off ? ' disabled' : ''}${more} title="${esc(title)}"><svg><use href="#${icon}"/></svg>${esc(label)}</button>`;
  const draw = (html) => { bar.hidden = false; if (bar.dataset.html !== html) { bar.dataset.html = html; bar.innerHTML = html; } };                                 // (a click in the middle of a new drawing would be lost)
  if (!test) { draw(`<span class="live-state ok"><i aria-hidden="true"></i>${esc(t('O jogo do teste está com você'))}</span><span class="live-acts">${button('back', 'i-gamepad', t('Devolver à IA'), t('O jogo sai da sua tela, e a IA continua o teste de onde ele está'))}</span>`); return; }
  const how = howNow(), left = Math.max(0, (test.end - performance.now()) / 1000);
  const html = `<span class="live-state ${how[0]}"><i aria-hidden="true"></i>${esc(t('IA testando no jogo'))}</span><span>${esc(how[1])}</span><span data-time title="${esc(t('Limite: {0} minutos', test.minutes))}"></span>`
    + `<span class="live-acts">${button('peek', 'i-eye', t('Espiar'), t('Mostra num painel sobre o mapa o que acontece no jogo, sem trazê-lo para a frente'), !test.open && !peeking(), ` aria-pressed="${peeking()}"`)}${button('take', 'i-gamepad', t('Assumir'), t('Traz o jogo para a sua tela, com som, mouse e teclado, de onde ele está. A IA deixa de controlá-lo'), !test.open || test.phase !== 'playing')}`
    + button('stop', 'i-stop', t('Parar'), t('Fecha o jogo e encerra o teste da IA')) + '</span>';
  draw(html);
  $('[data-time]', bar).textContent = clock(test.minutes * 60 - left);
}

export function setupGameTest() {
  setupPeek({ open: () => !!test?.open && !test.away, closed: render, says: () => (test ? howNow()[1] : '') });
  setAiGame(store.get('aiGame', null));
  // The choice of the user, in the test window of each mode
  for (const el of [$('#testWindow'), $('#spTestWindow')]) {
    if (!el) continue;
    el.checked = store.get('testWindow', false);
    el.onchange = () => { store.set('testWindow', el.checked); for (const id of ['#testWindow', '#spTestWindow']) if ($(id)) $(id).checked = el.checked; };
  }
  app.on('project-closing', () => { if (test) endGameTest('project'); dropLent(); });
  onLanguageChange(render);
  // (the page was loaded again in the middle of a test: nobody follows it any more)
  postJSON('/api/game/state').then(r => { if (r.id && !test) postJSON('/api/game/end', { test: r.id, by: 'user' }); }).catch(() => {});
}
