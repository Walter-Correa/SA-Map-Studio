// SPDX-License-Identifier: MPL-2.0
// The test of the map in the GTA by the AI, out of sight of the user (ui/gameTest.js, and game_window.py in the server): the user allows it once, for the whole
// test, and goes on using the computer. The action that opens it is test_map (desk.js); here is the question, how the game opens, what the AI is told of it, and
// what the AI sees in it (look_game): the state of the player and the problems, as data, and pictures of what he sees or of a place, also beside the editor.
import * as THREE from 'three';
import { app, esc, postJSON } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { aiGame, beginGameTest, endGameTest, gameReady, gameTest, giveBack, lentGame, onGiven, outOfSight, setTestStart, testNotes } from '../ui/gameTest.js';
import { interiorAt } from '../ui/spawnPoint.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { vehicleName } from '../world/vehicleNames.js';
import { AiError, link, onLink } from './link.js';
import { askUser } from './ask.js';
import { tellAi } from './around.js';
import { ACTIONS } from './list.js';
import { Land } from './land.js';
import { cameraOf, jpeg, placeOf, sameView } from './picture.js';
import { liveNow, liveSend } from '../ui/spLive.js';
import { draftNow } from './draft.js';
import { besideTest, gameMap, leftOut, mapOld, mapOpened, userChanged } from './gameMap.js';

const READY = 45000;                              // ms a use of the tool waits for the game (many programs give a tool up after 60 s)
const sp = () => app.project.mode === 'sp';
// Is the test that is going on the one of this AI?
export const ownGame = (job) => !!gameTest() && gameTest().by === job.session;

export function gameTestText() {
  const g = gameTest();
  if (!g) return '';
  const left = Math.max(0, Math.round((g.end - performance.now()) / 60000));
  return `Your test in the game, out of sight of the user${g.version && g.open ? `, with the SA-MP ${g.version}` : ''}: ${g.phase === 'playing' ? 'the player is on the map' : g.phase === 'joining' ? 'the player is going into the test server' : g.open ? 'the game is opening' : 'the game is closed'}. ${left < 1 ? 'Less than a minute' : `About ${left} min`} left, and the game may open ${g.openings} more times.`;
}

// The user took the game over, and may give it back
export const TAKEN = 'The user took the game of your test over: it is on their screen now, and you do not control it. When they ask you to go on with the test, or to take the game back, test_map "game" with behind takes this same game back, as it is, with one question to them: do not ask them to close it. Until then leave it to them.';
export const noGame = (tool) => new AiError(`${tool}: ${lentGame() ? TAKEN : 'no game of yours is open. test_map "game" with behind opens it, when the user asks you to test in the game.'}`);
const p = (s, bold) => `<p style="margin:0 0 8px;">${bold ? `<b>${esc(s)}</b>` : esc(s)}</p>`;

// The question to the user, once for each test. 'back': the game they had taken over came back to the AI
async function allowed(job) {
  const g = gameTest();
  if (g) {
    if (g.by !== job.session) throw new AiError('test_map: another AI program is testing in the game now, and only one does at a time.');
    return;
  }
  const c = await postJSON('/api/game/check', { mode: app.project.mode });
  if (lentGame() && c.lent === lentGame().id) {
    const what = t('A IA quer de volta o jogo do teste, para continuar testando.'), how = t('Ele sai da sua tela e continua de onde está, atrás das suas janelas e sem som. Limite: {0} minutos.', aiGame.minutes);
    if (!await askUser('test_map', p(what, true) + p(how), job, { html: true }, what)) throw new AiError('The user did not allow it: the game stays with them. Do not ask for it again unless they want it.');
    job.check();
    try { await giveBack(job.session); } catch (err) { throw new AiError(`test_map: ${err.message}`); }
    return 'back';
  }
  if (c.game) throw new AiError('test_map: the user has the GTA open. Ask them to close it, or test with "editor".');
  if (!c.exe) throw new AiError('test_map: a test out of sight needs the gta_sa.exe 1.0 US, and the folder of the game does not have it. Tell the user, and test with "editor" and play_test.');
  const what = t('A IA quer testar este mapa no GTA, em segundo plano.'), how = t('O jogo abre atrás das suas janelas, sem som. Você pode continuar usando o PC. Limite: {0} minutos.', aiGame.minutes);
  const html = p(what, true) + p(how) + (c.low ? p(t('O computador tem só {0} MB de memória livre, e pode ficar mais lento durante o teste.', c.low)) : '');
  if (!await askUser('test_map', html, job, { html: true }, what)) throw new AiError('The user did not allow it. Do not ask for it again unless they want it.');
  job.check();
  try { await beginGameTest(job.session); } catch (err) { throw new AiError(`test_map: ${err.message}`); }
}

// open(): opens the game, as the button of the user does, and gives what the editor said
// The player is born where the camera looks, as the window of the test says; when that is far from the whole map (over the sea, in another
// city), beside what is in the middle of it. null: as the window says
const AWAY = 200;
async function startNear(job) {
  const p = gameMap(), all = [p.objects, p.vehicles, p.actors, p.pickups, p.checkpoints].flatMap(l => l || []);
  if (!all.length || document.querySelector(`input[name="${sp() ? 'spWhere' : 'testSpawn'}"]:checked`)?.value !== 'camera') return null;
  const [{ spawnPoint }, { projectCenter }, { freeSpot }] = await Promise.all([import('../ui/dialogs.js'), import('../editor/pwn.js'), import('./gameChecks.js')]), at = spawnPoint('camera');
  if (all.some(o => Math.hypot(o.x - at.x, o.y - at.y) < AWAY)) return null;
  const c = projectCenter(p), o = all.reduce((a, b) => (Math.hypot(b.x - c.x, b.y - c.y) < Math.hypot(a.x - c.x, a.y - c.y) ? b : a)), s = await freeSpot(Land.of(p), [o.x, o.y, o.z], 30, job, 4);
  return s && { x: s[0], y: s[1], z: s[2], interior: interiorAt(s[0], s[1], s[2]) };
}
// again: the game has to be opened again, or its server started again, with something other than what is in it
export async function openOutOfSight(open, job, again = false) {
  const back = await allowed(job) === 'back';
  if (back && !again) {
    await gameReady(READY, () => job.check());
    if (sp()) await liveSend();
    if (await upToDate()) return [BACK, gameTestText()].filter(Boolean).join('\n');
  }
  let told;
  mapOpened();
  gameTest().starts = (gameTest().starts || 0) + 1;
  setTestStart(await startNear(job).catch(err => { if (job.stopped) throw err; return null; }));
  const begin = async () => {
    try { told = await outOfSight(open); } catch (err) { if (err instanceof AiError || job.stopped) throw err; throw new AiError(`test_map: the game was not opened: ${err.message}`); }
    return gameReady(READY, () => job.check());
  };
  let how = await begin();
  // (it closed before it began, and nothing in the map does that: once more, without a word to the AI)
  if (how === 'closed' && (await postJSON('/api/game/see')).last?.how === 'early') { await new Promise(done => setTimeout(done, 4000)); job.check(); how = await begin(); }
  const said = { playing: 'The game is open, out of sight of the user, and the player is on the map. check_game checks this map there and keeps the record that the user reads: begin with it, without run, to see what it has to check.', opening: 'The game is still opening: see "status" in a few seconds.', joining: 'The game is open, and the player is still going into the test server: see "status" in a few seconds.', closed: `The game is not open. ${await gameSeen(true)}`, over: 'The test is over.' }[how];
  const left = testNotes();
  return [told, left.length && `What did not go into the game: ${left.join(' ')}`, said, gameTestText()].filter(Boolean).join('\n');
}
// Said with each change the AI makes while its test is open
export async function changeNews(job) {
  if (!gameTest()?.open || !ownGame(job)) return '';
  if (sp()) await liveSend();
  const news = mapNews();
  return news ? `The game of your test: ${news}` : sp() ? 'The game of your test has it now.' : '';
}
// What the map in the game does not have, for the AI not to look for it there
export function mapNews() {
  const live = sp() ? liveNow() : null, need = live?.need || [];
  return [besideTest() && 'Your draft is of a project beside the open one, and the game shows only the open one: what you make now is not in it.',
    !sp() && mapOld() && 'Your draft changed since the server of the test started, and the game still shows the map from before: test_map "game" with behind puts the new one in (some 25 s; the game stays open).',
    need.length && `Your draft has what this game only takes when it is opened again (test_map "again"): ${need.join(', ')}.`,
    live?.far && `${live.far} objects of your draft are too many for the open game at once: the nearest to the player are in it.`,
    leftOut() && `${leftOut()} items were left out of this opening, as you asked: test_map "game" with behind, without the argument without, puts them back.`,
    userChanged() === 'old' && 'The user changed the map since the test began. The game goes on with the map of when it began, with what you made in it: say so when you tell them the result.',
    userChanged() === 'new' && 'The user changed the map since the test began, and chose that their changes go into the game: what you checked before may be another thing now.'].filter(Boolean).join('\n');
}
export async function endOwnGame() {
  await endGameTest('ai');
  const { reportText } = await import('./gameReport.js'), text = reportText();
  return `The game is closed, and the test is over.${text ? `\n${text}\nThe user has the report in the panel of the AI, with the pictures: tell them the result in a few plain words, what failed and what you corrected.` : ''}`;
}

const BACK = 'The game that the user had taken over is yours again: the same game, out of their sight, as they left it (see where the player is). The record of your test goes on: check_game with run "all" does what is left of it.';
// (Multiplayer: the server reads the map when it starts, and the user may have stopped it, or started it with another one)
const upToDate = async () => (sp() ? !!liveNow() : !mapOld() && (await (await fetch('/api/test/info')).json()).running);
onGiven(async (by) => tellAi(by, 'The user gave the game of your test back to you. ' + BACK + (await upToDate() ? '' : ' The map in it is not the one of now: test_map "game" with behind puts it in.') + ' Go on with what they had asked for.', true));

// What happens to the game while the AI does something else
const NEWS = {
  user: 'The user ended your test in the game: it is closed. Do not open it again unless they ask for it.',
  taken: TAKEN,
  time: 'The time of your test in the game is over, and it was closed. Tell the user what you found.',
  stuck: 'The game stopped answering for 30 seconds and was closed. Your test goes on: test_map "status" tells where the player was and what the logs say. Open it again at most once with the same map; something in it may be the reason.',
  crash: 'The game of your test crashed. The test goes on: test_map "status" tells where the player was, the error and what the logs say. Open it again at most once with the same map; something in it may be the reason.',
  front: 'A mod in the folder of the game brought it to the front, so it was closed and the test is over. Tell the user, and test with "editor" and play_test.',
  early: 'The game of your test closed as soon as it opened, before showing anything. Nothing in the map does that. Wait half a minute and open it again (test_map "game" with behind); when it closes again, tell the user: another GTA may be open, or the screen of the computer locked.',
  closed: 'The game of your test closed by itself, without an error. The test goes on: test_map "status" tells what is known. Open it again at most once with the same map; something in it may be the reason.',
  play: 'The user wants to play the GTA, and ended your test in the game: it is closed. Do not open it again unless they ask for it.',
  quiet: 'You did nothing for 5 minutes, and the game of your test was closed. What you found is in the report of the user.',
  slept: 'The computer slept for a while in the middle of your test. The time of the test did not go by. See test_map "status": when the player is not on the map any more, open the game again (test_map "game" with behind), and check again what you were in the middle of.',
};
// The second time it closes with the map: what does it is looked for by halves
const HALVES = ' It is the second time. Find what in the map does it: open it with half of the map left out (test_map "game" with behind, and without: the items, as ids or groups; what is new, custom or in great number first), see in which half it closes, and go on with that one. Then correct it, or tell the user what it is.';
let falls = 0;
app.on('game-test', ({ what, by }) => {
  const fell = ['stuck', 'crash', 'closed'].includes(what);
  falls = fell ? falls + 1 : gameTest() ? falls : 0;
  if (NEWS[what] && link.programs.has(by)) tellAi(by, NEWS[what].replace(falls > 1 && fell ? / Open it again at most once.*$/ : /$^/, HALVES), true);
});
// (the AI left, or the user turned the control by AI off)
onLink((what, session) => { if (gameTest() && what === 'bye' && gameTest().by === session) endGameTest('ai'); else if (gameTest() && what === 'state' && !link.on) endGameTest('user'); });

// ---------------------------------------------------------------------------  how the game goes, as data
const num = (v) => Math.round(v * 10) / 10, two = (v) => String(v).padStart(2, '0');
const HOW = { dead: 'dead', water: 'in the water', ground: 'on foot', air: 'in the air' };
function playerText(s) {
  const gun = ALL_WEAPONS.find(g => g.weaponId === s.gun), life = s.health === null ? 'Nothing hurts them (god mode)' : `Health ${s.health}`;
  return `The player (skin ${s.skin}) is ${s.car ? `in the vehicle ${vehicleName(s.car.model)} (model ${s.car.model}, vehicle health ${s.car.health})` : HOW[s.how]}, at ${s.pos.map(num).join(', ')} (the middle of the body), facing ${Math.round(s.heading)} degrees (0 north, 90 west), `
    + `${s.speed < 0.2 ? 'standing still' : `at ${num(s.speed)} m/s`}${s.interior ? `, in the interior ${s.interior}` : ''}. ${life}, armour ${s.armour}, $${s.money}, stars ${s.stars}${s.gun && gun ? `, ${gun.name} in the hand (${s.ammo} shots)` : ''}. It is ${two(s.hour)}:${two(s.minute)}, weather ${s.weather}.`
    + (s.paused ? ' The game is paused.' : '') + (s.loading ? ` ${s.loading} models are still being loaded.` : '');
}
const said = (l) => (l?.length ? `In boxes, which the editor answered for you: ${l.map(x => JSON.stringify(x)).join('; ')}.` : '');
const logs = (l) => (l?.length ? `Problems in the logs of the folder of the game (also of the mods of the user, which may have nothing to do with the map):\n${l.map(([f, lines]) => `${f}:\n${lines.map(x => '  ' + x).join('\n')}`).join('\n')}` : '');
// The dialog of the SA-MP on the screen, which waits for an answer
function dialogText(d) {
  if (!d) return '';
  const rows = d.text.split('\n').map(l => l.replace(/\t/g, ' | ').trim()).filter(Boolean), list = d.kind === 'list', head = d.head ? rows.shift() : '';
  return `A dialog is open, ${JSON.stringify(d.title)}${list ? '' : d.kind === 'message' ? '' : ', which asks for words'}${head ? ` (its columns: ${head})` : ''}: ${rows.slice(0, 40).map((l, i) => (list ? `${i + 1} ${l}` : l)).join('; ')}. The step answer of play_game answers it.`;
}
// What the open game of the test shows, or how the last one ended
// brief: the problems of the logs only when they are other ones than the last time
let toldLogs = '';
export async function gameSeen(brief = false) {
  const r = await postJSON('/api/game/see'), s = r.seen, e = r.last, wrote = logs(r.logs), news = wrote !== toldLogs;
  toldLogs = wrote;
  if (r.open) return [s?.pos ? playerText(s) : '', dialogText(r.dialog), s?.screen?.length && `On the screen: ${s.screen.map(x => JSON.stringify(x)).join('; ')}.`, said(r.said), !brief ? wrote || 'Nothing of problems in the logs of the game.' : news && wrote].filter(Boolean).join('\n');
  if (!e) return '';
  return [{ stuck: 'The last game stopped answering, and was closed.', crash: `The last game crashed: error ${e.code}${e.at ? ` at ${e.at}, reaching for ${e.on}` : ''}.`, closed: 'The last game closed by itself, without an error.', early: NEWS.early }[e.how], e.seen?.pos && `A moment before: ${playerText(e.seen)}`, said(e.said), logs(e.logs)].filter(Boolean).join('\n');
}

// ---------------------------------------------------------------------------  its pictures
const SIDE = [640, 360], NEAR = 80, TALL = 1;      // px of each picture beside the other; m from the player where the map is still there; m from the feet to the middle of the body
const STEEP = 62 * Math.PI / 180;                  // how far down it looks at most: over some 68 degrees the game takes the ground out of what it draws
async function bitmap(data) {
  const s = atob(data), b = new Uint8Array(s.length);
  for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
  return createImageBitmap(new Blob([b], { type: 'image/bmp' }));
}

// The camera for a place, as in the pictures of the map (look), and where the player waits meanwhile
async function viewOf(a, player, job) {
  if (a.eye && !a.at) throw new AiError('look_game: eye goes with at, the place it looks at.');
  if (a.eye && a.eye.length < 3) throw new AiError('look_game: eye is [x, y, z].');
  const land = Land.of(gameMap()), spot = await placeOf(a, [], land, job), from = a.eye ? 'eye' : a.from || 'south', width = a.width || spot.width || 60, dir = new THREE.Vector3();
  let eye;
  if (from === 'top') { dir.set(0, Math.cos(STEEP), -Math.sin(STEEP)); eye = new THREE.Vector3(spot.x, spot.y, spot.z).addScaledVector(dir, -width / 1.4); }
  else { const cam = cameraOf(from, spot, width, { ...a, at: [spot.x, spot.y, spot.z] }, false, land); eye = cam.position; cam.getWorldDirection(dir); }
  if (dir.z < -Math.sin(STEEP) - 0.01) throw new AiError('look_game: the game does not draw the ground when it is seen from right above. Put the eye farther to the side: at least half of its height away from at.');
  const p = player.pos, far = Math.hypot(p[0] - spot.x, p[1] - spot.y, p[2] - spot.z) > NEAR, back = from === 'player' ? 2 : 0, flat = Math.hypot(dir.x, dir.y) || 1;
  return { eye: eye.toArray(), at: eye.clone().addScaledVector(dir, 10).toArray(), interior: interiorAt(spot.x, spot.y, spot.z), stand: far ? [spot.x - dir.x / flat * back, spot.y - dir.y / flat * back, spot.z + TALL] : null, spot, from, width };
}

// The screen of the player now
export async function screenOf() {
  const r = await postJSON('/api/game/picture', { width: 800 });
  if (!r.ok) throw new AiError(r.error);
  const pic = await bitmap(r.image), cv = new OffscreenCanvas(pic.width, pic.height);
  cv.getContext('2d', { alpha: false }).drawImage(pic, 0, 0);
  pic.close();
  return jpeg(cv);
}

ACTIONS.look_game = {
  about: 'a picture of the game of your test, the one test_map "game" with behind opened. With nothing: the screen of the player now. With at, from or eye: a place of the map, as the game shows it (the player goes there for it, and back). '
    + 'compare: the same view in the editor beside it, with the same camera, hour and weather, to find what is missing, sunk or has another texture. The words and the state of the player are in test_map "status", without a picture. To say how the whole map looks, use check_game with run "views" instead: it goes over all of it',
  look: true, test: true,
  args: { at: ['xy', 'the place'], from: ['north|northeast|east|southeast|south|southwest|west|northwest|top|player', 'from where it is seen (south); top: from high above, a little from the south (the game draws nothing seen from right above); player: standing there'], width: ['number', 'how many m it shows across (60)'],
    heading: ['number', 'player: where they look: 0 north, 90 west'], eye: ['xy', 'the camera there [x, y, z], looking at at'], compare: ['yes', 'with the editor beside it'] },
  async run(a, job) {
    if (!gameTest()) throw noGame('look_game');
    if (!ownGame(job)) throw new AiError('look_game: that game is of another AI program.');
    const { text, images } = await gameLook(a, job);
    return { text, images };
  },
};
// The picture of look_game: { text, images, canvas }
export async function gameLook(a, job) {
  const now = await postJSON('/api/game/see');
  if (!now.open) throw new AiError('look_game: the game is closed. test_map "status" tells how it ended.');
  if (!now.seen?.pos) throw new AiError('look_game: the player is not on the map. See test_map "status".');
  job.say(t('olhando o jogo'));
  const view = a.at || a.from || a.eye ? await viewOf(a, now.seen, job) : null;
  job.check();
  const r = await postJSON('/api/game/picture', { width: a.compare ? SIDE[0] : 800, view });
  if (!r.ok) throw new AiError(`look_game: ${r.error}`);
  const pic = await bitmap(r.image), text = [view ? `The game, ${view.from === 'eye' ? `from ${a.eye.map(num).join(', ')}` : view.from === 'player' ? 'seen by a person standing' : view.from === 'top' ? 'from high above, from the south,' : `from the ${view.from}, looking down`} at ${[view.spot.x, view.spot.y, view.spot.z].map(num).join(', ')}.` : 'The screen of the player now.'];
  if (view?.stand) text.push('The player went there for the picture, and may be in it; he is back where he was.');
  if (!r.done) text.push('Not all of the map had come in when it was taken: take it again before you say that something is missing.');
  let cv = new OffscreenCanvas(pic.width, pic.height);
  if (a.compare) {
    const { canvas, late } = await sameView(r.lens, r.seen, gameMap(), besideTest() ? null : draftNow(), job);
    cv = new OffscreenCanvas(SIDE[0] * 2 + 4, SIDE[1]);
    const c = cv.getContext('2d', { alpha: false });
    c.drawImage(pic, 0, 0, ...SIDE); c.drawImage(canvas, SIDE[0] + 4, 0, ...SIDE);                                // (drawn in another shape, with the lens of the game: here it gets its own)
    [['GAME', 0], ['EDITOR', SIDE[0] + 4]].forEach(([name, x]) => { c.font = 'bold 14px sans-serif'; c.fillStyle = 'rgba(0,0,0,.72)'; c.fillRect(x, SIDE[1] - 22, c.measureText(name).width + 14, 22); c.fillStyle = '#fff'; c.fillText(name, x + 7, SIDE[1] - 7); });
    text.push('Left: the game. Right: the editor, from the same camera, at the same hour and weather. Only in the game: its people and traffic, the player, the bushes and the grass that grow by themselves on the ground, the chat and what the mods of the user write on the screen. The markers of races, sequences and entrances are not alike either: the game shows only the next one of a race or a sequence, as a tall column. A small difference of light is normal.');
    if (late) text.push(`${late} models could not be loaded in time in the editor and are missing in its picture.`);
    if (mapNews()) text.push(mapNews());
  } else cv.getContext('2d', { alpha: false }).drawImage(pic, 0, 0);
  pic.close();
  return { text: text.join('\n'), images: [await jpeg(cv)], canvas: cv };
}
