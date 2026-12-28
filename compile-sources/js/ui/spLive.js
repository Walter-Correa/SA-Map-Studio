// SPDX-License-Identifier: MPL-2.0
// "Test in game" of the Singleplayer: where the test starts, and the link with the game it opened. While that game is open, what changes in the project
// is sent to it: this module compares the project with what it was when the mod was installed (liveMap of singleplayer.js) and writes the difference in
// the block of memory the script of the test reads (formats/cleoLive.js; the server, serve.py, keeps the block). Nothing of this goes into the mod.
import { app, $, esc, store, postJSON, weatherOf, plural } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { cameraStart, onGround, selectionStart, spawnItem } from './spawnPoint.js';
import { walkFrom, spTestSkin, showTestSkin } from './testCommon.js';
import { groundUnder } from '../world/spawn.js';
import { liveMap, liveScripts, instancePlace, restSigns } from './singleplayer.js';
import { gameTest, gameWay, setArrived, testMap, testStart } from './gameTest.js';
import { LIVE, LIVE_STATE, liveScript } from '../formats/cleoLive.js';
import { liveCopy, LIVE_CATEGORIES } from '../formats/cleo.js';

const OBJECTS = 120;        // objects in the game at a time (the nearest to the player): it has room for 350, its own included
const HIDES = LIVE.hideMax;
const MOVED = 60;           // how far the player goes (m) before the nearest ones are chosen again
const SAME = 0.3;           // a building of the game is found by its model and its place, this close (m)

let game = null;            // the game this page opened: see startLive()
let bar = null, timer = 0, later = 0, working = null, askAgain = null, begin = null;

const base64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const i = (v) => ['i', v], f = (v) => ['f', v];
const put = (at, fields) => {
  const dv = new DataView(new ArrayBuffer(fields.length * 4));
  fields.forEach(([kind, v], k) => (kind === 'f' ? dv.setFloat32(k * 4, v, true) : dv.setInt32(k * 4, v, true)));
  return [at, base64(new Uint8Array(dv.buffer))];
};
const sign = (p) => (p ? [p.model, p.interior, ...[p.x, p.y, p.z].map(v => v.toFixed(3)), ...[p.rx, p.ry, p.rz].map(v => v.toFixed(2))].join(' ') : '');
const sky = () => {
  const [h, m] = ($('#viewTime').value || '12:00').split(':').map(Number);
  return { hour: h | 0, minute: m | 0, weather: weatherOf($('#viewWeather').value) };
};

// What the project was when its mod was made, to know later what changed since then
export const liveBase = (project, made) => ({ project: project.modId, name: project.name, made, map: liveMap(project, made), rest: restSigns(project) });

// ---------------------------------------------------------------------------  opening the game
// base: see liveBase. st: what the server says of the game folder. mod: the number of the mod. start: where the player starts ({ x, y, z, rz,
// interior }; null = where the game says). own: that is the spawn point of the project, and the script of the mod for it goes on working (it is also
// where the player comes back when he dies). env: the time and the weather of the View menu. skip: goes into the map by itself. skin: the player's
// (0: CJ; only one of spSkinOk)
export async function startLive({ base, st, mod, start, own = false, env, skip, skin = 0 }) {
  const taken = !!st.hasCleo5;
  const test = 'Local\\SAMapStudio-' + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const g = {
    test, base, of: app.project, taken, env, skip, start, own, skin, seq: 0, go: 0, pos: start ? [start.x, start.y, start.z, start.rz, start.interior] : null, near: null,
    slots: new Map(), hides: new Map(), slotCount: 0, hideCount: 0, files: new Map(), runs: 0, gens: LIVE_CATEGORIES.map(() => 1), copies: new Map(),
    behind: gameWay().behind || '',                                       // the test of the AI it is for, out of sight ('': the user sees it)
    need: [], far: 0, state: LIVE_STATE.none, tick: -1, tickAt: 0, went: -1, wentAt: 0, rev: 0, done: 0, failed: 0, sky: '', clock: false,
  };
  const p = testMap(!!g.behind), w = p.world || {}, world = !!(env || (start && !own)); // the test does the work of the script of the spawn point
  const now = env ? sky() : { hour: world && w.hour >= 0 ? w.hour : -1, minute: w.minute || 0, weather: world && w.weather >= 0 ? w.weather : -1 };
  g.sky = JSON.stringify(now);
  g.clock = !env && now.hour >= 0;                                    // the hour the map starts with: given once, then the clock of the game goes on
  const puts = [put(LIVE.hour, [i(now.hour), i(now.minute), i(now.weather), i(skin > 0 ? skin : 0)]), put(LIVE.gens, g.gens.map(i))], runs = [];
  if (start) puts.push(goTo(g, start));
  if (taken) for (const [c, list] of await liveScripts(p, base.map.scripts)) copies(g, c, list, runs);
  const r = await postJSON('/api/sp/live_start', { ...gameWay(), name: p.name, test, puts, runs, skip, script: base64(liveScript({ name: test, mod, world, taken, plus: !!st.hasCleoPlus })) });
  if (!r.ok) throw new Error(r.error || 'erro');
  game = g;
  clearTimeout(timer);
  timer = setTimeout(look, 500);
  render();
}

const goTo = (g, p) => { g.go++; return put(LIVE.go, [i(g.go), f(p.x), f(p.y), f(p.z), f(p.rz), i(p.interior)]); };

// The scripts of one category as they are now: when they are other ones, new copies of them (into `runs`); returns the numbers of the ones they replace
function copies(g, c, makers, runs) {
  const at = LIVE_CATEGORIES.indexOf(c), now = makers.map(make => base64(liveCopy(c, 0, make))).join();
  if (g.copies.get(c) === now) return [];
  if (g.copies.has(c)) g.gens[at]++;
  g.copies.set(c, now);
  const old = g.files.get(c) || [];
  g.files.set(c, makers.map((make) => { runs.push(base64(liveCopy(c, g.gens[at], make))); return ++g.runs; }));
  return old;
}

// ---------------------------------------------------------------------------  the changes
const homes = new WeakMap();
const homeOf = (inst) => { let p = homes.get(inst); if (!p) homes.set(inst, p = instancePlace(inst)); return p; };

// Between the map of the mod in the game and the one of the project now: what is missing there (objects to make) and what is too much (to hide)
function difference(was, now) {
  const make = [], hide = [];
  let lod = false;
  const add = (key, b, c, far) => {
    if (b) hide.push({ key, ...b, far });
    if (c) make.push({ key, ...c });
  };
  for (const uid of new Set([...was.objs.keys(), ...now.objs.keys()])) {
    const b = was.objs.get(uid), c = now.objs.get(uid);
    if (sign(b) !== sign(c)) add(uid, b, c, 1);
  }
  const stateOf = (map, inst) => map.moved.get(inst) || (map.buried.has(inst) ? null : homeOf(inst));
  const touched = new Set([...was.moved.keys(), ...was.buried, ...now.moved.keys(), ...now.buried]);
  for (const inst of touched) {
    const b = stateOf(was, inst), c = stateOf(now, inst);
    if (sign(b) === sign(c)) continue;
    if (inst.children?.length) { if (!inst.children.some(k => touched.has(k))) lod = true; continue; }           // a LOD: it goes with its buildings
    // its LOD goes too, when no other building of it is still in its place
    add(inst, b, c, inst.lodRef?.children?.every(k => k === inst || stateOf(now, k) !== homeOf(k)) ? 1 : 0);
  }
  return { make, hide, lod };
}

// The nearest ones to the player, each in a place of the table that it keeps while it is there. Returns the writes and how many places are in use
function table(g, list, places, max, at, size, fields) {
  const p = g.pos || [0, 0, 0];
  const d = (o) => (o.x - p[0]) ** 2 + (o.y - p[1]) ** 2 + (o.z - p[2]) ** 2;
  const near = list.length > max ? [...list].sort((a, b) => d(a) - d(b)).slice(0, max) : list;
  const keep = new Set(near.map(o => o.key)), used = new Set(), writes = new Map();                              // place of the table -> what it has now
  for (const [key, e] of places) if (keep.has(key)) used.add(e.k); else { places.delete(key); writes.set(e.k, null); }
  const free = [...writes.keys()];
  let next = 0;
  for (const o of near) {
    const now = sign(o) + (o.far ?? '');
    let e = places.get(o.key);
    if (e?.sign === now) continue;
    if (!e) {
      let k = free.pop();
      if (k === undefined) { while (used.has(next)) next++; k = next; }
      used.add(k);
      places.set(o.key, e = { k });
    }
    e.sign = now;
    writes.set(e.k, o);
  }
  return { count: Math.max(0, ...[...writes.keys()].map(k => k + 1)), puts: [...writes].map(([k, o]) => put(at + k * size, [i(++g.seq), ...(o ? fields(o) : [i(0)])])) };
}

// Compares and sends, one at a time (a change that comes meanwhile is sent in the next one). extra: other writes
async function send(extra = []) {
  while (working) await working;
  const g = game;
  if (!g) return;
  working = change(g, extra).catch(err => console.warn('Live test:', err));
  await working;
  working = null;
  render();
}
async function change(g, extra) {
  const puts = [...extra], runs = [], retired = [];
  if (isMine(g)) {
    const p = testMap(!!g.behind), now = liveMap(p, g.base.made), { make, hide, lod } = difference(g.base.map, now);
    const a = table(g, make, g.slots, OBJECTS, LIVE.slot, LIVE.slotSize, o => [i(o.model), f(o.x), f(o.y), f(o.z), f(o.rx), f(o.ry), f(o.rz), i(o.interior)]);
    const b = table(g, hide, g.hides, HIDES, LIVE.hide, LIVE.hideSize, o => [i(o.model), f(o.x), f(o.y), f(o.z), f(SAME), i(o.far)]);
    g.slotCount = Math.max(g.slotCount, a.count);
    g.hideCount = Math.max(g.hideCount, b.count);
    if (a.puts.length || b.puts.length) puts.push(...a.puts, ...b.puts, put(LIVE.slots, [i(g.slotCount), i(g.hideCount)]));
    g.far = Math.max(make.length - OBJECTS, hide.length - HIDES, 0);
    g.near = g.pos;
    if (g.taken) {
      for (const [c, list] of await liveScripts(p, now.scripts)) retired.push(...copies(g, c, list, runs));
      if (runs.length || retired.length) puts.push(put(LIVE.gens, g.gens.map(i)));
    }
    g.need = needs(g, p, now, lod);
  }
  if (!puts.length && !runs.length) return;
  const r = await postJSON('/api/sp/live_put', { test: g.test, puts, runs, retired });
  if (game === g) take(g, r);
}

// What changed that this game cannot take: it comes in when the game is opened again
const PARTS = {
  retex: () => t('Texturas trocadas no mapa'), doors: () => t('Entradas e saídas'), races: () => t('Corridas'), sequences: () => t('Sequências'), waters: () => t('Água'), traffic: () => t('Trânsito'),
  vegetation: () => t('Vegetação'), handling: () => t('Handling e armas'), drawDist: () => t('Distâncias de visão'), sky: () => t('Céu e clima'), zones: () => t('Zonas do jogo'), radar: () => t('Radar e mapa do menu'), start: () => t('Local de spawn e mundo'),
  scripts: () => t('Veículos, NPCs, pickups e outros itens'),
};
function needs(g, p, now, lod) {
  const was = g.base.rest, rest = restSigns(p), old = new Set(g.base.map.need), out = [];
  if (now.need.some(uid => !old.has(uid)) || rest.models !== was.models) out.push(t('Modelos e texturas novas'));
  if (lod) out.push(t('Modelos vistos de longe (LOD)'));
  for (const [k, text] of Object.entries(PARTS)) if (rest[k] !== was[k] && (k !== 'scripts' || !g.taken)) out.push(text());
  return out;
}

// (a project gets the number of its mod when the user makes it: the one that the AI tested may have none yet, and the user can take its game over)
const isMine = (g) => app.project?.mode === 'sp' && (testMap(!!g.behind).modId === g.base.project || g.of === app.project);

// ---------------------------------------------------------------------------  the state of the game
function take(g, r) {
  if (!r?.ok) return;
  if (!r.open || !r.linked) { closed(g); return; }
  if (r.tick !== g.tick) { g.tick = r.tick; g.tickAt = Date.now(); }
  Object.assign(g, { state: r.state, rev: r.rev, done: r.done, failed: r.failed });
  if (r.went !== g.went) { g.went = r.went; g.wentAt = Date.now(); }
  // (the script writes the place four times a second: just after a jump it still is the one from before it)
  if (r.state === LIVE_STATE.playing && r.went === g.go && Date.now() - g.wentAt > 300) g.pos = r.pos;
}

function closed(g) {
  if (game !== g) return;
  game = null;
  clearTimeout(timer);
  render();
}

async function look() {
  const g = game;
  if (!g) return;
  try { take(g, await postJSON('/api/sp/live_state', { test: g.test })); } catch { /* the server did not answer: again at the next turn */ }
  if (game !== g) return;
  if (g.state === LIVE_STATE.playing && !working) {
    const extra = [];
    if (g.clock) {
      g.clock = false;
      setTimeout(() => { if (game === g) send([put(LIVE.hour, [i(-1)])]); }, 1500);
    } else if (g.env && g.sky !== JSON.stringify(sky())) {
      const now = sky();
      g.sky = JSON.stringify(now);
      extra.push(put(LIVE.hour, [i(now.hour), i(now.minute), i(now.weather)]));
    }
    const far = g.far && g.pos && g.near && Math.hypot(g.pos[0] - g.near[0], g.pos[1] - g.near[1]) > MOVED;
    if (extra.length || far) send(extra);
  }
  render();
  timer = setTimeout(look, g.state === LIVE_STATE.playing ? 700 : 400);
}

// ---------------------------------------------------------------------------  the bar over the map
function stateText(g) {
  if (!isMine(g)) return ['off', t('O jogo aberto é do projeto "{0}"', g.base.name)];
  if (g.state === LIVE_STATE.none || g.state === LIVE_STATE.opening) return ['wait', g.skip ? t('Abrindo o jogo…') : t('Jogo aberto: escolha um jogo no menu dele')];
  if (g.state === LIVE_STATE.intro) return ['wait', g.skip ? t('Passando a introdução do jogo…') : t('Esperando a introdução do jogo terminar')];
  if (Date.now() - g.tickAt > 2500) return ['off', t('Jogo pausado: as mudanças entram quando ele continuar')];
  if (working || g.rev !== g.done) return ['wait', t('Enviando as mudanças para o jogo…')];
  return ['ok', t('Ligado ao jogo: tudo atualizado')];
}

function render() {
  if (!game || game.behind) { if (bar) bar.hidden = true; return; }
  const g = game, [kind, text] = stateText(g), mine = isMine(g), notes = [];
  if (mine && g.need.length) notes.push(t('Só aparece ao abrir o jogo de novo: {0}', g.need.join(', ')));
  if (mine && g.far) notes.push(t('São muitas mudanças: o jogo mostra as mais próximas do jogador'));
  if (g.failed) notes.push(plural(g.failed, 'modelo não abriu no jogo', 'modelos não abriram no jogo'));
  const button = (act, icon, label, title, cls = '', off = false) => `<button type="button" class="btn small${cls}" data-live="${act}"${off ? ' disabled' : ''} title="${esc(title)}"><svg><use href="#${icon}"/></svg>${esc(label)}</button>`;
  const html = `<span class="live-state ${kind}"><i aria-hidden="true"></i>${esc(text)}</span>`
    + (notes.length ? `<span class="live-note">${notes.map(esc).join('<br>')}</span>` : '')
    + `<span class="live-acts">${mine ? button('bring', 'i-pin', t('Trazer o jogador até aqui'), t('Leva o jogador, no jogo, para a superfície onde a câmera do editor está olhando'), '', g.state !== LIVE_STATE.playing) : ''}`
    + button('again', 'i-redo', t('Abrir de novo'), t('Fecha o jogo, instala o mod com tudo o que mudou e abre de novo no mesmo lugar'), mine && g.need.length ? ' primary' : '') + '</span>';
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar live-bar';
    bar.setAttribute('translate', 'no');
    bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => {
      const act = e.target.closest('[data-live]')?.dataset.live;
      if (act === 'again') askAgain();
      else if (act === 'bring') liveBring();
    });
  }
  bar.hidden = false;
  if (bar.dataset.html !== html) { bar.dataset.html = html; bar.innerHTML = html; }       // (a click in the middle of a new drawing would be lost)
}

// The player of the open game comes to where the camera of the editor looks. false: he cannot now
export function liveBring() {
  if (!game || !isMine(game) || game.state !== LIVE_STATE.playing) return false;
  const g = game;
  onGround(cameraStart()).then((p) => {
    if (game !== g || g.state !== LIVE_STATE.playing) return;
    g.pos = [p.x, p.y, p.z, p.rz, p.interior];
    send([goTo(g, p)]);
  });
  return true;
}
// The user took over the game of the AI: it is as one they opened
app.on('game-test', ({ what }) => { if (what === 'taken' && game) { game.behind = ''; render(); } });
// (and gives it back: what the AI makes goes into it again)
app.on('game-test', ({ what }) => { if (what === 'back' && game && gameTest()) { game.behind = gameTest().id; render(); liveChanged(); } });
// The button "Open again" of the bar
export const liveAgain = () => askAgain();
// Opens the game with the options of the window, without showing it; it goes into the map by itself
export const liveBegin = () => begin({ skip: true });
// The hour, the weather and the skin of the player in the open game, for its test by the AI (ai/playGame.js): in the block, or the script of the test would put
// its own back. false: there is no script to ask
export function liveSet({ hour, minute = 0, weather, skin }) {
  if (!game || !isMine(game) || game.state !== LIVE_STATE.playing) return false;
  const g = game, puts = [];
  if (hour !== undefined) {
    puts.push(put(LIVE.hour, [i(hour), i(minute)]));
    if (!g.env) setTimeout(() => { if (game === g) send([put(LIVE.hour, [i(-1)])]); }, 1500);                    // (and then the clock of the game goes on)
  }
  if (weather !== undefined) puts.push(put(LIVE.weather, [i(weather)]));
  if (skin) puts.push(put(LIVE.skin, [i(skin)]));
  send(puts);
  return true;
}
// How the open game goes, for the control by AI (ai/desk.js); null with none
export const liveNow = () => (game ? { text: stateText(game)[1], playing: game.state === LIVE_STATE.playing, pos: game.pos, need: isMine(game) ? game.need : [], far: game.far, failed: game.failed } : null);

// How the open game was started and where the player is, to open it again there; null with none
export function liveOptions() {
  if (!game) return null;
  const { env, skip, start, own, state, pos, skin } = game;
  const here = state === LIVE_STATE.playing && pos && isMine(game);
  return { env, skip, skin, own: own && !here, start: here ? { x: pos[0], y: pos[1], z: pos[2] - 1, rz: pos[3], interior: pos[4] } : start };      // (the game says the middle of his body)
}
// Closes the game the test opened (this page or the one before it)
export async function stopLive() {
  const test = game?.test || '';
  game = null;
  clearTimeout(timer);
  render();
  await postJSON('/api/sp/live_stop', { test });
}

// ---------------------------------------------------------------------------  the window of the test
const GAME_START = { x: 2495.3, y: -1687.4, z: 13.5, rz: 0 };      // where a new game leaves CJ, in Grove Street
// The map in the game changed: what is new goes into it
export function liveChanged() {
  if (!game) return;
  clearTimeout(later);
  later = setTimeout(() => { if (game) send(); }, 250);
}
// Now, for who waits for it
export async function liveSend() { if (game) { clearTimeout(later); await send(); } }

// go(options): opens the game. again(): closes it, installs the mod and opens it in the same place
export function setupLive({ go, again }) {
  const dlg = $('#dlgSpTest'), env = $('#spTestEnv'), skip = $('#spTestSkip');
  askAgain = again;
  setArrived(() => !game?.behind || game.state === LIVE_STATE.playing);
  env.checked = store.get('spTestEnv', false);
  skip.checked = store.get('spTestSkip', true);
  env.onchange = () => store.set('spTestEnv', env.checked);
  skip.onchange = () => store.set('spTestSkip', skip.checked);
  const where = () => dlg.querySelector('[name="spWhere"]:checked').value;
  const startOf = (w) => {
    const spawn = testMap().spawns?.[0];
    const atSpawn = spawn ? { x: spawn.x, y: spawn.y, z: spawn.z, rz: spawn.rz, interior: 0 } : null;
    return w === 'camera' ? cameraStart() : w === 'selection' ? selectionStart() : atSpawn;
  };
  begin = (more) => { const own = testStart(), w = own ? 'camera' : where(); return go({ start: own ? { ...own, rz: 0 } : startOf(w), own: w === 'map', env: env.checked, skip: skip.checked, skin: spTestSkin(), ...more }); };
  $('#spTestGo').onclick = () => { begin(); dlg.close(); };
  // Test in editor (ui/walkTest.js) from the same place; where the game starts is Grove Street, before the house of CJ
  $('#spTestWalk').onclick = () => {
    const w = where();
    const start = startOf(w) || (w === 'map' ? { ...GAME_START, z: groundUnder(app.editor, GAME_START.x, GAME_START.y, GAME_START.z + 3) ?? GAME_START.z } : null);
    walkFrom(start);
  };
  app.on('project-change', () => { if (!game?.behind) liveChanged(); });
  app.editor.on('selection', () => { if (game) render(); });             // (another project opened only tells the selection)
  onLanguageChange(render);
}

// st: what the server says of the game folder (null: not known yet; the part of the game stays as it was until liveStatus() tells it)
export function openLiveDialog(st) {
  const dlg = $('#dlgSpTest'), radio = (v) => dlg.querySelector(`[name="spWhere"][value="${v}"]`);
  const selected = !!(app.editor.selection.length || app.editor.worldSel);
  if (st) liveStatus(st);
  radio('selection').closest('label').hidden = !selected;
  $('#spWhereSpawn').hidden = !spawnItem();
  $('#spWhereGame').hidden = !!spawnItem();
  if (radio('selection').checked && !selected) radio('camera').checked = true;
  showTestSkin();
  dlg.showModal();
}
// What the window says of the game: with the CLEO, what it does live; without it, that the game only opens; a game of the last test open
export function liveStatus(st) {
  const linked = !!st.hasCleo;
  for (const el of $('#dlgSpTest').querySelectorAll('[data-linked]')) el.hidden = !linked;
  $('#spTestNoCleo').hidden = linked;
  $('#spTestOpen').hidden = !st.testOpen;
}
