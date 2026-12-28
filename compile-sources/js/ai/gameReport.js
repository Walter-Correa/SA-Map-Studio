// SPDX-License-Identifier: MPL-2.0
// The record of the tests of the AI in the GTA (ai/gameTest.js): what was checked, how each check ended at each try, with a picture of what failed, before and after
// it was corrected. The checks are the ones of ai/gameChecks.js, done by the editor itself (check_game), and what the AI finds by itself (note). The user reads it
// in the panel of the AI (ui/gameReport.js). It stays in memory only, until the user closes it, turns the AI off or changes the mode.
import { app, postJSON } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { gameTest, lentGame, setDoing } from '../ui/gameTest.js';
import { regionOf } from '../editor/places.js';
import { racePoints } from '../world/checkpoints.js';
import { AiError } from './link.js';
import { ACTIONS } from './list.js';
import { besideTest, gameMap, leftOut, userChanged } from './gameMap.js';
import { draftNow } from './draft.js';
import { gameLook, mapNews, noGame, ownGame, TAKEN } from './gameTest.js';
import { Game, MOST, Over } from './playGame.js';
import { LOOK, noRace, SCRIPTS, checksOf, scriptHere } from './gameChecks.js';

const KEPT = 3, PICTURES = 40, SAME = 3;          // reports kept; pictures in each; times the same thing fails until the AI stops trying
export const reports = [];                        // the last one at the end: { id: of the test, name, mode, began, ended, why, openings, samp, god, list: Map id -> entry }
let told = () => {};
export const onReport = (fn) => { told = fn; };
export const reportNow = () => reports.at(-1) || null;
export function clearReports() { if (reports.length) { reports.length = 0; told(); } }

// entry: { id, script, name, at, uids, tries: [{ ok, why, when: s since the test began, picture, look, change: what the AI changed since the try before }] }
// 'left': not checked yet; 'passed'; 'failed'; 'fixed': it failed, and passes now; 'cant': it cannot be checked; 'look': the AI did not say what it saw yet
export function stateOf(e) {
  const l = e.tries, last = l.at(-1);
  if (!last) return 'left';
  if (last.ok === LOOK) return 'look';
  if (last.ok === null) return 'cant';
  return !last.ok ? 'failed' : l.some(x => x.ok === false) ? 'fixed' : 'passed';
}
export function countsOf(r) { const n = { passed: 0, failed: 0, fixed: 0, cant: 0, look: 0, left: 0 }; for (const e of r.list.values()) n[stateOf(e)]++; return n; }

function report() {
  const g = gameTest();
  if (!g) return null;
  let r = reportNow();
  if (r?.id !== g.id) {
    r = { id: g.id, minutes: g.minutes, name: app.project.name, mode: app.project.mode, began: Date.now(), ended: 0, why: '', openings: 0, list: new Map() };
    reports.push(r);
    if (reports.length > KEPT) reports.shift();
  }
  r.openings = g.all - g.openings;
  r.samp = g.version || '';
  r.edited = userChanged() || r.edited || '';
  return r;
}
const pictures = (r) => [...r.list.values()].reduce((n, e) => n + e.tries.filter(x => x.picture).length, 0);
// The checks of the map as it is now go into the record; the ones of what is not on the map any more leave it, unless they were done
function refresh(r) {
  const now = checksOf(), ids = new Set(now.map(c => c.id));
  for (const [id, e] of r.list) {
    if (ids.has(id)) { if (e.tries.at(-1)?.gone) e.tries.pop(); continue; }
    if (e.own) continue;
    if (!e.tries.length) r.list.delete(id);
    else if (e.tries.at(-1).ok === false && !leftOut()) {
      // (the objects are put together by who is near: the same ones may be of another check now. What was taken out of the map does not fail any more)
      const heir = now.find(c => c.script === e.script && c.uids.some(u => e.uids.includes(u)));
      if (heir) { r.list.delete(id); if (!r.list.has(heir.id)) { e.id = heir.id; r.list.set(e.id, e); } } else put(r, e, { ok: true, why: t('não está mais no projeto'), gone: true });
    }
  }
  for (const c of now) { const e = r.list.get(c.id); if (e) { e.name = c.name; if (!e.tries.some(x => x.ok === false)) Object.assign(e, { at: c.at, uids: c.uids }); } else r.list.set(c.id, { id: c.id, script: c.script, name: c.name, at: c.at, uids: c.uids, tries: [], work: null, cut: 0 }); }
  return now;
}
// What a check looks at, as it is in the map: another one means that it is checked again
function signOf(c) {
  const p = gameMap(), l = c.uids.map(u => p.find(u) || (p.doors || []).find(d => d.uid === u) || null);
  if (c.script === 'races') l.push(racePoints(p.checkpoints, l[0]));
  if (c.script === 'sequences') l.push((l[0]?.steps || []).map(x => [x.area, x.vehicle, x.pickup].map(u => (u ? p.find(u) : 0))));
  if (c.script === 'textdraws') l.push(p.textDraws);
  if (c.script === 'world' && !c.uids.length) l.push(c.id === 'world:sky' ? p.timecyc : c.id === 'world:traffic' ? p.traffic : p.gameZones);
  if (gameTest()?.version) l.push(gameTest().version);                 // (another SA-MP may not have a model that this one had)
  let h = 5381;
  for (const x of l) { const s = JSON.stringify(x ?? null); for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) | 0; }
  return h || 1;
}
const steps = () => (besideTest() ? [] : (draftNow()?.steps || []).map(s => s.title));

function put(r, e, { ok, why = '', more = '', at, uids, picture = null, sign = 0, noted = false, gone = false }) {
  const was = e.tries.at(-1), made = steps(), x = { ok, why: String(why || more || '').slice(0, 400), when: Math.round((Date.now() - r.began) / 1000), picture, sign, steps: made.length, turn: r.turn, start: gameTest()?.starts, gone };
  if (was && was.ok === LOOK) { e.tries.pop(); x.picture ||= was.picture; x.sign ||= was.sign; }
  // (the AI says again what it said, with nothing changed since: it is the same try)
  if (noted && was && was.ok === ok && was.sign === sign && was.steps === x.steps) { e.tries.pop(); x.picture ||= was.picture; }
  const past = e.tries.at(-1);
  if (past) x.change = [...new Set(made.slice(past.steps > made.length ? 0 : past.steps))];
  if (at) e.at = at;
  if (uids?.length) e.uids = uids;
  e.tries.push(x);
  if (e.tries.length > 8) e.tries.splice(1, 1);
  e.work = null; e.cut = 0;
  if (r === reportNow()) told();
  return x;
}

// ---------------------------------------------------------------------------  what happens to the game goes in the record too
app.on('game-test', ({ what }) => {
  const r = reportNow();
  // (the user gave the game back: its record goes on)
  if (what === 'back' && r?.id === gameTest()?.id) { Object.assign(r, { ended: 0, why: '', god: null, minutes: gameTest().minutes }); told(); return; }
  if (!r || r.ended) return;
  report();
  if (['crash', 'stuck', 'closed'].includes(what)) {
    const e = r.list.get('open:open') || { id: 'open:open', script: 'open', name: t('O jogo abriu e chegou ao mapa'), at: null, uids: [], tries: [], work: null, cut: 0 }, p = r.pos;
    r.list.set(e.id, e);
    for (const q of r.list.values()) q.work = null;                     // (what was in the middle begins again)
    put(r, e, { ok: false, why: `${what === 'stuck' ? t('o jogo parou de responder') : t('o jogo fechou sozinho')}${p ? ` (${t('perto de {0}, {1}', Math.round(p[0]), Math.round(p[1]))})` : ''}`, at: p ? [p[0], p[1], p[2] - 1] : null });
  }
  if (what === 'slept') for (const e of r.list.values()) e.work = null;
  if (gameTest()) return;
  r.ended = Date.now(); r.why = what;
  for (const e of r.list.values()) { e.work = null; if (e.tries.at(-1)?.ok === LOOK) e.tries.pop(); }
  told(true);
});

// (the user took something of the draft: that is no change of theirs, and the map of the test hears of it right after this)
let later = 0;
app.on('project-change', () => { const r = reportNow(); if (r && !r.ended && !r.edited) { clearTimeout(later); later = setTimeout(() => { if (gameTest() && r === reportNow()) report(); if (r.edited) told(); }, 600); } });

// ---------------------------------------------------------------------------  for the AI
const nameOf = (e) => `${e.id} ${JSON.stringify(e.name)}`;
const STATE = { passed: 'PASSED', failed: 'FAILED', fixed: 'PASSED, after the correction', cant: 'COULD NOT BE CHECKED', look: 'WAITS FOR WHAT YOU SEE IN ITS PICTURE', left: 'not checked yet' };
function lineOf(e) {
  const s = stateOf(e), x = e.tries.at(-1), fails = e.tries.filter(k => k.ok === false).length;
  return `${STATE[s]}: ${nameOf(e)}${x?.why ? ` (${x.why})` : ''}${s === 'failed' && e.uids.length ? ` items: ${e.uids.slice(0, 12).join(' ')}${e.uids.length > 12 ? '...' : ''}` : ''}${s === 'failed' && e.at ? ` at ${e.at.map(v => Math.round(v * 10) / 10).join(', ')}` : ''}`
    + (s === 'failed' && fails >= SAME ? ` It failed ${fails} times: do not try again. Leave it as it was or as you think best, and tell the user why it does not work.` : '') + (s === 'look' ? '. Say it with note; run with its id shows the picture again.' : '');
}
export function reportText(full = false) {
  const r = reportNow();
  if (!r) return '';
  const n = countsOf(r), l = [...r.list.values()];
  const out = [`The record of the test: ${n.passed} passed, ${n.fixed} failed and were corrected, ${n.failed} failed, ${n.cant} could not be checked, ${n.look + n.left} not checked.`];
  if (full) for (const k of Object.keys(SCRIPTS)) {
    const mine = l.filter(e => e.script === k), left = mine.filter(e => stateOf(e) === 'left');
    if (mine.length) out.push(`${k} (${SCRIPTS[k].about}): ${mine.length} checks${left.length ? `, ${left.length} not done: ${left.slice(0, 12).map(nameOf).join('; ')}${left.length > 12 ? '; ...' : ''}` : ', all done'}`);
  }
  out.push(...l.filter(e => ['failed', 'look'].includes(stateOf(e)) || (full && ['cant', 'fixed'].includes(stateOf(e)))).slice(0, 40).map(lineOf));
  return out.join('\n');
}

// "failed" does each one once, over all the calls it takes: a new turn of them begins when that one ended, and when the map or the game is another one
function newTurn(r) {
  const now = `${steps().length} ${gameTest()?.openings}`;
  if (!r.going || r.going !== now) r.turn = (r.turn || 0) + 1;
  r.going = now;
}

// What only eyes can tell: "all" ends with it, up to EYES pictures (a big map has many more, and each one is read by the AI)
const EYES = 12;
const notSeen = (r) => { const n = [...r.list.values()].filter(e => e.script === 'views' && stateOf(e) === 'left').length; return n ? [`${n} pictures of the map were not seen yet: a wrong texture, or something missing, is only seen there. Before you say that the map is all right, call check_game with run "views" and compare them.`] : []; };

// The checks asked for: the names of scripts, ids of checks, "all" and "failed" (also what was changed since it passed)
function chosen(ask, now, r) {
  const out = [], again = new Set(), add = (c) => { if (!out.includes(c)) out.push(c); };
  for (const q of ask) {
    if (q === 'all') {
      now.filter(c => c.script !== 'views').forEach(add);
      const eyes = now.filter(c => c.script === 'views');
      eyes.filter(c => stateOf(r.list.get(c.id)) === 'left').slice(0, Math.max(0, EYES - eyes.filter(c => r.list.get(c.id).tries.length).length)).forEach(add);
    }
    else if (q === 'failed') for (const c of now) { const e = r.list.get(c.id), x = e.tries.at(-1); if (x && (e.work || x.sign !== signOf(c) ? x.ok === false || x.sign : x.ok === false && x.turn !== r.turn)) { add(c); again.add(c.id); } }
    else if (Object.hasOwn(SCRIPTS, q)) { if (!scriptHere(q)) throw new AiError(`check_game: ${q} does not exist in this mode of the game.`); now.filter(c => c.script === q).forEach(add); }
    else { const c = now.find(k => k.id === q || k.key === q); if (!c) throw new AiError(`check_game: there is no check ${JSON.stringify(q)}. The scripts: ${Object.keys(SCRIPTS).filter(scriptHere).join(', ')}, "all" and "failed"; the checks have the ids the plan says.`); add(c); again.add(c.id); }
  }
  // (what passed with things as they are now is not done again; what failed is, when it was asked for as such or its things changed)
  const rank = (c) => (r.list.get(c.id).tries.at(-1)?.ok === false ? 0 : c.script === 'views' ? 2 : 1);
  if (ask.includes('failed')) out.sort((a, b) => rank(a) - rank(b));
  // (a picture that waits for what the AI sees is not taken again, unless it is asked for by its id or its things changed)
  return out.filter(c => { const e = r.list.get(c.id), x = e.tries.at(-1); if (!x || e.work) return true; if (e.tries.filter(k => k.ok === false).length >= SAME && x.ok === false && !ask.includes(c.id)) return false; return again.has(c.id) || (x.sign && x.sign !== signOf(c)); });
}

const small = async (canvas) => {
  const w = Math.min(560, canvas.width), cv = new OffscreenCanvas(w, Math.round(canvas.height * w / canvas.width));
  cv.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0, cv.width, cv.height);
  const b = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
  return new Promise(done => { const f = new FileReader(); f.onload = () => done(f.result); f.onerror = () => done(null); f.readAsDataURL(b); });
};
async function photo(r, e, job) {
  if (!e.at || pictures(r) >= PICTURES) return null;
  try { return await small((await gameLook({ at: e.at, width: e.script === 'tour' ? 25 : 14, from: 'southeast' }, job)).canvas); } catch (err) { if (job.stopped) throw err; return null; }
}

async function check(list, job, r) {
  const g = new Game(job, performance.now() + MOST), out = [], images = [];
  let ends = '', done = 0;
  for (const [n, c] of list.entries()) {
    const e = r.list.get(c.id), left = g.end - performance.now();
    if (done && (left < Math.min(c.ms, 28000) || images.length >= 2)) break;
    const kept = e.work || {}, script = SCRIPTS[c.script].name(), title = c.name === script ? c.name : `${script} · ${c.name}`;
    g.say = (text) => setDoing(`${c.name}, ${text}`);
    setDoing(list.length > 1 ? `${title} (${n + 1}/${list.length})` : title);
    job.say(title);
    const it = { ...c, state: kept.state, tries: e.tries, uids: c.uids };
    try {
      // (dead since before: that is no failure of this one)
      if (await noRace(g, it)) r.god = false;
      g.said = [...kept.said || []];                                    // (what another one said is not of this one: the end of the race before)
      // (he stays where he was born: put at the start of a sequence, it would begin before its check)
      if ((await g.see()).how === 'dead') { await g.back(); r.god = false; }
      const good = g.pos;
      g.lost = '';
      if (r.god !== gameTest()?.starts && app.project.mode === 'sp') { await g.do({ do: 'god', on: true }); r.god = gameTest()?.starts; }      // (once in each game that opens)
      let res = await c.run(g, it);
      if (res.again) res = await c.run(g, it);
      if (res.again) res = { ok: null, why: t('não terminou a tempo') };
      if (c.script === 'races') r.god = false;                          // (the script of a race takes it off at its end)
      if (g.lost && !c.falls) {
        const why = g.lost === 'dead' ? t('o jogador morreu no meio') : t('o jogador caiu para fora do mapa'), at = [g.pos[0], g.pos[1], Math.max(g.pos[2], good[2]) - 1];
        res = { ...res, ok: false, why: res.ok === false && res.why ? `${why}; ${res.why}` : why, at: res.at || at };
        await g.back(good);
        r.god = false;                                                   // (another life, without it)
      }
      r.pos = g.pos;
      if (res.ok === LOOK) {
        const pic = await gameLook(res.view || {}, job), beside = res.screen === true && c.script === 'textdraws' ? await besideScreen(pic.canvas, job) : pic;
        images.push(...beside.images);
        put(r, e, { ok: LOOK, picture: await small(beside.canvas), sign: signOf(c) });
        out.push(`${nameOf(e)}: picture ${images.length}. ${beside.text}\nSay what you see with note: { id: ${JSON.stringify(e.id)}, ok, why }.${c.script === 'views' ? ' Not only whether both sides are the same: also what is wrong in both, as one thing with a texture unlike the ones of its equals beside it, something out of its line, cut or inside another. Such a thing is ok: false.' : ''}${res.hint ? `\n${res.hint}` : ''}`);
      } else {
        if (res.at) e.at = res.at;
        const x = put(r, e, { ...res, sign: signOf(c) }), shown = x.ok === false || stateOf(e) === 'fixed' ? await photo(r, e, job) : null;
        if (shown) { x.picture = shown; told(); }
        out.push(lineOf(e) + (!res.ok && res.more ? ` ${res.more}` : ''));
      }
      done++;
    } catch (err) {
      if (!(err instanceof Over)) { if (job.stopped || !gameTest()) throw err; put(r, e, { ok: null, why: t('não deu para conferir no jogo'), sign: signOf(c) }); out.push(`${lineOf(e)} ${err.message}`); done++; continue; }
      const late = /^The time of one use/.test(err.message);
      if (late && ++e.cut < (it.state ? 14 : 2)) { e.work = { state: it.state, said: g.said.slice(-60) }; out.push(`In the middle of ${nameOf(e)}: call check_game with the same run to go on.`); }
      else if (late) { put(r, e, { ok: null, why: t('não terminou a tempo'), sign: signOf(c) }); out.push(lineOf(e)); }
      else ends = err.message;
      break;
    }
  }
  setDoing('');
  if (ends) out.push(ends);
  return { out, images, left: list.length - done };
}
// The screen of the game with the TextDraws beside the one of the editor
async function besideScreen(game, job) {
  const { paintTds, gameScreen } = await import('../ui/textdrawEditor.js'), { gtaFontsReady, loadGtaFonts } = await import('../editor/tdrender.js'), { until } = await import('./link.js'), { jpeg } = await import('./picture.js');
  loadGtaFonts();
  const back = gameScreen(), W = 640, H = 360, cv = new OffscreenCanvas(W * 2 + 4, H), c = cv.getContext('2d', { alpha: false }), ed = new OffscreenCanvas(1920, 1080), e = ed.getContext('2d');
  await until(() => gtaFontsReady() && back.complete, job, 10000);
  const tds = (gameMap().textDraws || []).filter(x => x.visible !== false);
  for (let i = 0; i < 20; i++) { if (back.naturalWidth) e.drawImage(back, 0, 0, 1920, 1080); if (!paintTds(e, tds, { still: true }).waiting) break; await new Promise(done => setTimeout(done, 250)); job.check(); }
  c.drawImage(game, 0, 0, W, H); c.drawImage(ed, W + 4, 0, W, H);
  return { canvas: cv, images: [await jpeg(cv)], text: 'Left: the game. Right: the editor, over a picture of the game. The place behind and the radar are other ones; compare only the TextDraws: where they are, their size, color, letters and words.' };
}

ACTIONS.check_game = {
  about: 'the editor itself checks the map in the game of your test (the one test_map "game" with behind opened), script by script, and keeps the record that the user reads. With nothing: the scripts this map has, and how each check goes. '
    + 'run: does them; it stops before 60 seconds, and with the same run it goes on. What passed is not done again unless its things changed. After you correct what failed in your draft, run "failed". '
    + 'The checks measure; what only eyes can tell comes as a picture, and you say what you see with note. Take what play_game and look_game show you to the record with note too',
  look: true, test: true,
  args: { run: ['any', `a list: names of scripts, ids of checks, "all" (every script, the pictures of views last), or "failed". The scripts: ${Object.entries(SCRIPTS).map(([k, s]) => `${k}${s.only ? ` (${s.only === 'sp' ? 'Singleplayer' : 'Multiplayer'})` : ''}: ${s.about}`).join('; ')}`],
    note: ['list', 'what you saw: [{ id: of a check, ok: true, false or null (it cannot be told), why: short, in the language of the user }]. Without id, a check of your own: { name, ok, why, at: [x, y, z] }. With the id of a check that failed and ok true, you say that it is right as it is (the user wants it so), and why'] },
  async run(a, job) {
    if (gameTest() && !ownGame(job)) throw new AiError('check_game: that game is of another AI program.');
    const r = gameTest() ? report() : reportNow();
    if (!r) throw noGame('check_game');
    const now = gameTest() ? refresh(r) : [], out = [];
    for (const n of a.note || []) {
      if (!n || typeof n !== 'object' || ![true, false, null].includes(n.ok ?? null)) throw new AiError('check_game: a note is { id, ok, why }.');
      if (n.ok !== true && !n.why) throw new AiError('check_game: say why in the note.');
      let e = n.id && r.list.get(n.id);
      if (n.id && !e) throw new AiError(`check_game: there is no check ${JSON.stringify(n.id)}.`);
      if (!e) {
        if (!n.name) throw new AiError('check_game: a note has the id of a check, or the name of one of your own.');
        const id = `own:${String(n.name).slice(0, 80)}`;
        e = r.list.get(id) || { id, own: true, script: 'own', name: String(n.name).slice(0, 80), at: null, uids: [], tries: [], work: null, cut: 0 };
        r.list.set(id, e);
      }
      const at = Array.isArray(n.at) && n.at.length > 1 && n.at.every(Number.isFinite) ? [n.at[0], n.at[1], n.at[2] ?? 0] : null, x = put(r, e, { ok: n.ok ?? null, why: n.why || '', at, sign: signOf(e), noted: true });
      if (x.ok === false && !x.picture && gameTest()?.open) { x.picture = await photo(r, e, job); told(); }
      out.push(lineOf(e));
    }
    if (typeof a.run === 'string') a.run = a.run.split(/[\s,]+(?=[a-z]+(?::|\b))/).filter(Boolean);
    if (a.run !== undefined && !(Array.isArray(a.run) && a.run.every(q => typeof q === 'string'))) throw new AiError('check_game: run is a list of names, as ["tour", "doors"].');
    if (!a.run?.length) return [...out, reportText(!out.length), gameTest() ? '' : lentGame() ? TAKEN : 'The test is over.'].filter(Boolean).join('\n');
    if (!gameTest() && lentGame()) throw noGame('check_game');
    if (!gameTest()?.open) throw new AiError('check_game: the game is closed. test_map "status" tells how it ended, and "game" with behind opens it again.');
    if (a.run.includes('failed')) newTurn(r);
    const list = chosen(a.run, now, r);
    if (!list.length) return [...out, 'Nothing of that is left to check.', reportText(true)].join('\n');
    const g = gameTest(), seen = await postJSON('/api/game/see');
    if (!seen.seen?.pos) throw new AiError('check_game: the player is not on the map yet. See test_map "status".');
    if (g) g.lapLeft = null;
    const res = await check(list, job, r);
    if (a.run.includes('failed') && !res.left) r.going = '';
    if (gameTest()) refresh(r);
    out.push(...res.out);
    if (res.left && gameTest()) out.push(`${res.left} more to check: call check_game with the same run.`); else if (!res.images.length) out.push(reportText(), ...notSeen(r));
    const news = gameTest() ? mapNews() : '';
    if (news) out.push(news);
    if (gameTest()) out.push(`Left of the time of the test: ${Math.max(0, Math.round((gameTest().end - performance.now()) / 60000))} minutes.`);
    return res.images.length ? { text: out.join('\n'), images: res.images } : out.join('\n');
  },
};
// (the place of a check in words, for the panel)
export const placeOf = (e) => (e.at ? t(regionOf(...e.at)) : '');
