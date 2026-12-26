// SPDX-License-Identifier: MPL-2.0
// Test in editor (both modes): a person walks the map where the camera looks, with the camera behind him, against the real collision of the game
// and of the project (world/walkCol.js, world/walker.js), and drives its vehicles (ui/walkCars.js). Started by the button of the Test window or by its key, from where the camera looks;
// the Exit button of its bar puts the camera back where it was. While he walks, what the editor can show of the game comes along: the areas fire their triggers (their
// texts on the screen, the gates, the camera, the teleport, the skin, the time and the weather; the rest is written in a line), the entrances
// and exits take him to the other side (ui/walkDoors.js), the name of the
// zone of the game appears in the corner as in the game (Singleplayer), the gates and the areas answer to their keys (ui/walkKeys.js), the moving
// objects move as they do when the map loads, the pickups, the checkpoints and their menus work (ui/walkItems.js), the NPCs of open.mp go their way
// (ui/walkNpcs.js), the health, the money, the radar and the TextDraws are on the screen (ui/walkHud.js), and a race (ui/walkRace.js) or a sequence of
// objectives (ui/seqRun.js) can be played. What the test leaves out is written in docs/both-modes/test-in-editor.md. When he leaves, a list says where he got caught, fell into a gap or went through a thin wall, each place one click away;
// the way he walked can become the route of an open.mp NPC or the points of a race. Nothing of the project changes unless asked.
// The rest of the editor is locked until he leaves the test (ui/editorLock.js); what the test itself offers (the options, Go to, the free camera, a vehicle,
// the time and the weather, the list of the problems, photo and video) is in its bar (ui/walkTools.js). The mouse is held by the game (ui/walkMouse.js).
import * as THREE from 'three';
import { app, $, esc, store, toast, plural } from './common.js';
import { t, onLanguageChange, getLanguage } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { WalkCol } from '../world/walkCol.js';
import { Walker, LIMITS, CLIMB } from '../world/walker.js';
import { SWIM } from '../world/swim.js';
import { makePed, loadPedAnims, pedPlay, moveAction, cycleSpeed, rigOf } from '../world/pedAnim.js';
import { modalOpen } from '../editor/viewport.js';
import { lockEditor, unlockEditor } from './editorLock.js';
import { openSkinPicker } from './skinPicker.js';
import { closeVehiclePicker } from './vehiclePicker.js';
import { WalkTools, walkOpt } from './walkTools.js';
import { WalkMouse } from './walkMouse.js';
import { makeIssue, itemName, issueRow, issueSpot, showMark, hideMark } from './walkIssues.js';
import { pointInArea, areaMiddle, endsOnLeave } from '../editor/areas.js';
import { isGate, gateKeyValues, gatePose, spKeyName, GATE_MP_KEYS } from '../editor/gates.js';
import { RouteRunner, routeStops } from '../editor/moveRoute.js';
import { previewPose, groupOffsets } from './routeView.js';
import { actionName } from './spInspector.js';
import { drawTextDraw, loadGtaFonts } from '../editor/tdrender.js';
import { zonesBase, zonesBaseNow, zonesNow, projectZones } from './gameZoneState.js';
import { navAt, nameOf } from '../editor/gameZones.js';
import { makeRace, makeCheckpoint } from '../editor/project.js';
import { newNpc, isOmpNpc } from '../editor/ompNpc.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { matches as keyIs, keysOf, showKey } from './keymap.js';
import { ROOMS_FROM } from '../world/timecyc.js';
import { openMedia, quickPhoto, mediaKey } from './media.js';
import { feetOver } from './spawnPoint.js';
import { WalkDoors } from './walkDoors.js';
import { WalkKeys, pressedNow, mpKeyValue } from './walkKeys.js';
import { WalkCars } from './walkCars.js';
import { WalkItems } from './walkItems.js';
import { WalkRace } from './walkRace.js';
import { WalkNpcs } from './walkNpcs.js';
import { WalkShots } from './walkShots.js';
import { WalkFight } from './walkFight.js';
import { armed } from './walkCarGuns.js';
import { hasArm, hasGear } from './walkCarParts.js';
import { WalkVision } from './walkVision.js';
import { readCombat } from '../world/combat.js';
import { WalkHud, onScreen } from './walkHud.js';
import { TEST_KINDS } from './gameOnly.js';
import { WalkScreen, FOV } from './walkScreen.js';
import { WalkCamera } from './walkCamera.js';
import { WalkLive } from './walkLive.js';
import { WalkMoves, fallHurt } from './walkMoves.js';
import { plainLetters } from '../formats/cleo.js';
import { weaponName } from '../world/spWeapons.js';
import { playSound, stopSound, stopSounds } from './gateInspector.js';
import { vehicleName } from '../world/vehicleNames.js';
import { seqWalkStart, seqWalkStop, seqWalkTick, seqWalkClock, seqWalkBar, seqWalkInput, seqWalkDied, seqWalkCancel, seqWalkKey, seqWalkMarks } from './seqRun.js';

const D2R = Math.PI / 180;
const REFRESH = 0.4;                    // s between two looks at the objects of the project near him
const NEAR_SAME = 2.5;                  // m: a problem this near another one of the same kind is the same problem
const STUCK_TIME = 1.2;                 // s pressing a direction without leaving the place
const LOST_FALL = 8;                    // s falling: he fell out of the map
const GAP_MAX = 3;                      // m: wider than this the ground that ends is an edge, not a gap
const RECORD_STEP = 1;                  // m between two points of the way recorded
const GAME_LANGS = ['en', 'fr', 'de', 'it', 'es'];
const HOLD_AGAIN = 0.6;                 // s: a key of Singleplayer held fires again (the scripts look at it all the time)
const HEAR = 60;                        // m: how far a gate is heard
const LEAVE_TAP = 0.19;                  // s a touch of the key to get out brakes for (the time the game needs to see it let go)
const DEAD = { dark: 2, back: 2.6, light: 3.1 };       // s after he dies: the screen gets dark, he comes back, it lights up
const SND_GATE = 1153, SND_GATE_END = 1154;

let W = null;                           // the test running (see startWalk)
let report = null;                      // the list of the last test (a bar over the map)
let projectChanged = false;
let ready = false;

export const walking = () => !!W;
// The hour and the weather the map had before the test changed them: what the editor keeps, also when it is closed in the middle of a test
export const viewBeforeTest = () => W?.view || null;
// In a room of the game (a test that starts in one has not gone through its door: the height tells, as for the light of the rooms)
const inRoom = (w) => (w.doors?.at ? (w.doors.at.interior | 0) > 0 : !w.cars?.on && w.walker.z > ROOMS_FROM);
export const walkNow = () => W;        // (what the test running is: the tests in the browser read it)

// ---------------------------------------------------------------------------  start and stop
// opts: { start: { x, y, z (the feet), rz (degrees, the game's heading) }, skin, onSkin(id) (another skin was chosen in the bar),
// env: { hour, minute, weather } (null: the ones of the map now), by: the AI program that started it (ai/playTest.js), and then the game does not take the mouse of
// the user until they click on it }
export async function startWalk(opts) {
  if (W || !app.project || !app.gd) return;
  closeReport();
  stopMeasure(); closeBuilder();
  app.emit('map-tool', 'walk');                     // (the brush, the areas, the door, the water, the traffic give way)
  const vp = app.vp, cam = vp.camera, fly = vp.fly;
  readCamFlags();
  const col = new WalkCol(app), walker = new Walker(col);
  walker.water = (x, y, z) => (app.vp.water?.visible !== false ? app.vp.water?.levelUnder(x, y, z) ?? null : null);
  const s = opts.start;
  walker.place(s.x, s.y, s.z + 0.05, (s.rz || 0) * D2R);
  W = {
    col, walker, t: 0, opts, farStart: s.far ? { x: s.x, y: s.y, z: s.z } : null,
    saved: { pos: cam.position.clone(), yaw: fly.yaw, pitch: fly.pitch, enabled: fly.enabled },
    keys: new WalkKeys(), hot: [], hotKey: '', spot: null, spotAt: 0, held: false, dead: null, jump: false, drop: false, drag: null,
    issues: [], path: [], recording: false, lastSafe: null, airFor: 0, pressFor: 0, pressFrom: null, insideFor: 0,
    areas: new Map(), jobs: [], log: [], msgs: [], zone: null, zoneLabel: '', camShot: null, bounds: null,
    gates: new Map(), routes: new Map(), moved: new Set(), hidden: new Map(), picks: new Map(), view: null, refreshAt: 0, anim: '', animAt: 0, skin: opts.skin | 0,
    ghosts: new Set(), status: '', told: [], handAt: -1,                  // (told: what was said on the screen, for the AI; handAt: when the user last used a key or the mouse)
  };
  app.emit('walk', true);
  fly.enabled = false;
  fly.keys.clear(); fly.looking = false; fly.panning = false;
  app.editor.clearSelection?.();
  const w = W;
  w.api = makeApi(w);
  buildLayer();
  w.mouse.quiet = !!opts.by;
  w.cam = new WalkCamera(w.scr, walker.heading);
  w.tools = new WalkTools({ w, landAt, leaveCar, enterCar, setEnvKeep, render: renderBar, log: logLine });
  buildBar();
  lockEditor({ key: onKey, refused: () => toast(t('Saia do teste para usar o editor'), 'warn', 2500) });
  window.addEventListener('blur', onBlur);
  try {
    setEnv(opts.env);
    w.mouse.grab();                                  // (the click or the key that started the test lets the browser do it)
    await Promise.all([makeBody(W.skin), readCombat().catch(() => { })]);
    if (W === w) begin(w);
  } catch (e) {
    if (W === w) stopWalk();                         // (the editor never stays locked behind a test that did not start)
    throw e;
  }
}
function begin({ col, walker }) {
  const w = W, api = w.api;
  W.off = app.project.on(() => { projectChanged = true; });
  w.gateList = app.project.objects.filter(isGate);
  startMoves();
  startBounds();
  w.cars = api.cars = new WalkCars({ col, water: (x, y, z) => app.vp.water?.surfaceAt(x, y, z) ?? null, driven: (uid) => !!w.npcs?.drives(uid), lost: (c) => { w.live?.carFx.repair(c); w.live?.parts.forget(c.uid); }, removed: (uid) => w.tools.gone(uid) });
  w.live = api.live = new WalkLive({
    cars: w.cars, col, cam: w.cam, body: () => w, at: () => w.walker, inside: () => inRoom(w), hurt, dead: () => { hurt(1000); },
    thrown: (c, by, b) => fallOff(c, by, b), others: () => w.npcs?.driven() || [],
    safe: (c) => walkOpt('walkGodCar') && c === w.cars.on, back: (c) => { logLine(t('{0} voltou ao lugar, inteiro', c.name)); for (const p of w.npcs?.all || []) p.mind?.carBack?.(c.uid); },
  });
  w.moves = new WalkMoves({ col, walker, body: () => w, sound: (...a) => w.live.sound.play(...a), hurt, landed: moved, shows: (c) => w.cars.show(c, 0), taken: (uid, seat) => !!w.npcs?.seated(uid, seat) });
  w.hud = api.hud = new WalkHud(api, w.scr);
  w.items = new WalkItems(api);
  w.race = new WalkRace(api);
  const water = (x, y, z) => app.vp.water?.surfaceAt(x, y, z) ?? null, all = [];
  w.shots = new WalkShots({ live: w.live, cars: w.cars, col, water, me: null, now: api.now, grip: () => w.live.grip, people: () => all });
  w.fight = w.shots.me = new WalkFight(w, w.shots, { hurt, isInside: () => inRoom(w), changed: () => renderBar() });
  w.npcs = new WalkNpcs(api, { me: w.fight, shots: w.shots, live: w.live, cars: w.cars, col, water });
  all.push(w.fight, ...w.npcs.all);
  w.vision = new WalkVision(w.layer, () => all.map(p => ({ ped: p.ped, dead: p.dead, diedFor: p.dead ? (p.now ?? 0) - (p.diedAt ?? p.now ?? 0) : 0 })));
  W.doors = new WalkDoors(app.project, {
    place: (x, y, z, heading) => landAt(x, y, z, heading), log: logLine, hour: viewHour, waiting: api.waiting, car: () => !!w.cars.on && w.cars.on.seat === 0, at: () => w.walker,
    light: (v) => { W.dark.style.opacity = v; },
  });
  seqWalkStart(api);
  renderBar();
  col.refresh(walker.x, walker.y, walker.z);
  if (app.project.mode === 'sp') zonesBase().catch(() => {});
  loadGtaFonts(() => { if (W) W.drawn = ''; });
  app.vp.requestRender();
}

// What the parts of the test need of it (ui/walkItems.js, ui/walkRace.js, ui/walkNpcs.js, ui/walkHud.js, ui/seqRun.js)
function makeApi(w) {
  const k = w.walker;
  return {
    sp: app.project.mode === 'sp',
    now: () => w.t, at: () => ({ x: k.x, y: k.y, z: k.z, heading: k.heading }),
    car: () => (w.cars?.on ? { uid: w.cars.on.uid, model: w.cars.on.item.model } : null),
    place: () => w.doors?.at || null,                                          // the interior and the world he is in, null when not known
    waiting: () => (w.cars?.on ? w.cars.on.drv.waiting : k.waiting),
    busy: () => !!(!w.doors || w.doors.busy || w.held || w.dead || w.tools?.held || modalOpen()),
    inArea: (a) => { const area = typeof a === 'string' ? app.project.find(a) : a, at = area && anchorOf(area); return !!at && pointInArea(area, k.x, k.y, k.z + 1, at); },
    spot: (uid) => { const n = w.cars?.node(uid) || app.editor.nodes.get(uid); return n ? { x: n.position.x, y: n.position.y, z: n.position.z } : null; },
    name: itemName, log: logLine, act: doAct,
    say: (words, style, secs) => { const text = plainLetters(words); keepWords(w, text); w.msgs = w.msgs.filter(m => m.style !== style); w.msgs.push({ text, style, until: w.t + secs, from: w.t }); },
    run: (owner, actions) => run(owner, { actions }), camOff: () => { w.camShot = null; },
    hide, shown: (uid) => { const n = app.editor.nodes.get(uid), h = w.hidden.get(uid); return h ? h.base && !h.why.size : !!n && seenNode(n); },
    picked: (uid) => w.picks.set(uid, w.t), wasPicked: (uid, since) => (w.picks.get(uid) ?? -1) >= since,
    sound: (id) => { playSound(id | 0, false); },
    hold: (on) => { w.held = on; }, goTo: landAt, leaveCar, enter: enterCar,
  };
}
// Of the items the test does not draw (the icons of the map, which are on the radar), only the map list says which are hidden
const seenNode = (n) => n.visible || (!TEST_KINDS.has(n.userData.kind) && !app.editor.isItemHidden(n.userData.uid));
// An item is hidden for a reason (its world, taken, an action) and shows again when none is left; put back as it was at the end. Its collision too
function hide(uid, why, off) {
  const w = W, n = w && app.editor.nodes.get(uid);
  if (!n) return;
  let h = w.hidden.get(uid);
  if (!h) { if (!off) return; const on = seenNode(n) || !!n.userData.walkGone; w.hidden.set(uid, h = { was: on, base: on, why: new Set() }); }
  if (off) h.why.add(why); else h.why.delete(why);
  const v = h.base && !h.why.size;
  if (n.userData.walkGone) { n.userData.walkGone.show = v; w.refreshAt = 0; return; }   // (broken, or knocked down: ui/walkStreet.js has it out of sight, and puts it back)
  if (n.visible !== v) { n.visible = v; w.scr?.marks?.pass(); w.refreshAt = 0; app.vp.requestRender(); }
}

export function stopWalk() {
  if (!W) return;
  const w = W, vp = app.vp, fly = vp.fly;
  W = null;
  w.gone = true;
  if (w.unseen) unseen(w, null);
  app.vp.camera.near = 0.3; app.vp.camera.updateProjectionMatrix();
  w.tools?.dispose(); w.mouse?.dispose();
  unlockEditor();
  for (const id of ['#dlgSkinPicker', '#dlgGotoMap']) if ($(id)?.open) $(id).close();
  closeVehiclePicker();
  seqWalkStop();
  lastSkin = w.skin;
  app.editor.models.held.delete(w.skin);
  window.removeEventListener('blur', onBlur);
  w.off?.();
  stopSounds();
  if (w.audio) { w.audio.pause(); w.audio.removeAttribute('src'); }
  w.moves?.dispose(); w.live?.dispose();
  w.race?.dispose(); w.fight?.dispose(); w.npcs?.dispose(); w.shots?.dispose(); w.vision?.dispose(); w.hud?.dispose();
  const driven = w.cars?.dispose();
  if (w.holder) { pedPlay(w.ped, null); w.holder.parent?.remove(w.holder); }
  w.layer?.remove();
  $('#viewport').classList.remove('walking');
  w.bar?.remove();
  for (const uid of new Set([...w.moved, ...w.gates.keys()])) app.editor.resetMoveObject(uid);
  if (driven) app.editor.updateAttachedChildren();
  for (const [uid, h] of w.hidden) { const n = app.editor.nodes.get(uid); if (n) n.visible = h.was; }   // (as before the walk: an item hidden in the map list stays hidden)
  if (w.view) setView(w.view.time, w.view.weather);
  w.doors?.dispose();
  w.scr.dispose();
  fly.setPose(w.saved.pos, w.saved.yaw, w.saved.pitch);
  fly.enabled = w.saved.enabled;
  app.streamer.invalidate();
  vp.requestRender();
  app.emit('walk', false);
  showReport(w);
}

// Another place at once (an entrance, the teleport of an area), with the camera behind him: the path being recorded ends there. Driving, the
// vehicle goes with him
function landAt(x, y, z, heading) {
  const w = W, k = w.walker, c = w.cars?.on;
  w.moves?.cancel(); w.anim = '';
  if (w.recording && w.path.length) { w.recording = false; logLine(t('Gravação do caminho parada: ele mudou de lugar')); }
  if (c && c.seat === 0) { c.drv.place(x, y, z - c.box.min.z + 0.1, heading); w.cars.tick(0, {}); }
  k.place(x, y, z + 0.05, heading);
  w.cam.behind(k.heading);
  w.lastSafe = null; w.pressFrom = null; w.airFor = 0; w.refreshAt = 0;
}

// The time and the weather of the View menu (the editor draws the sky and the light with them)
function setView(time, weather) {
  const tm = $('#viewTime'), we = $('#viewWeather');
  if (app.clock && time != null) { const [h, m] = time.split(':').map(Number); Object.assign(app.clock, { hour: h | 0, minute: m | 0, part: 0 }); app.applyEnv(); }
  if (tm && time != null && tm.value !== time) { tm.value = time; tm.dispatchEvent(new Event('change')); }
  if (we && weather != null && String(we.value) !== String(weather)) { we.value = weather; we.dispatchEvent(new Event('change')); }
}
function setEnv(env) {
  if (!env) return;
  const time = `${String(env.hour | 0).padStart(2, '0')}:${String(env.minute | 0).padStart(2, '0')}`;
  const was = { time: $('#viewTime')?.value, weather: $('#viewWeather')?.value };
  if (was.time === time && String(was.weather) === String(env.weather)) return;
  W.view = was;
  setView(time, env.weather);
}
const viewHour = () => { if (app.clock) return app.clock.hour + app.clock.minute / 60; const [h, m] = ($('#viewTime')?.value || '12:00').split(':').map(Number); return (h | 0) + (m | 0) / 60; };

// ---------------------------------------------------------------------------  the person
// The person of a skin, or null when its files cannot be read (tried a few times: a model may fail to come once)
async function person(skin) {
  const models = app.editor.models;
  await loadPedAnims(app.gd).catch(() => null);
  for (let i = 0; i < 4; i++) {
    const got = await models.getModel(skin).catch(() => null);
    const node = got && (makePed(models, skin, { player: true }) || models.instantiate(skin));
    if (node) return node;
    if (!app.gd.models.get(skin)) return null;
    await new Promise(r => setTimeout(r, 300 + 700 * i));
  }
  return null;
}
async function makeBody(skin) {
  const models = app.editor.models, w = W, turn = w.bodyTurn = (w.bodyTurn || 0) + 1;
  models.held.add(skin);
  let node = await person(skin);
  // (stopped meanwhile, or another skin was asked for after this one)
  if (W !== w || turn !== w.bodyTurn) { if (skin !== W?.skin) models.held.delete(skin); return; }
  if (!node) {
    models.held.delete(skin);
    toast(t('Não deu para carregar a skin {0}: o teste segue com outra', skin), 'warn', 5000);
    if (w.holder) return;                                                       // (the one he has stays)
    models.held.add(skin = 0);
    node = await person(0) || fallbackBody();
    if (W !== w || turn !== w.bodyTurn) { if (W?.skin !== 0) models.held.delete(0); return; }
  }
  if (w.skin !== skin) models.held.delete(w.skin);
  if (W.holder) { pedPlay(W.ped, null); W.holder.parent?.remove(W.holder); }
  const holder = new THREE.Group();
  holder.name = 'walker';
  holder.add(node);
  holder.traverse(o => { o.raycast = () => {}; o.userData.noPick = true; o.userData.walkSkip = true; });
  app.vp.scene.add(holder);
  holder.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
  W.holder = holder; W.ped = node; W.skin = skin; W.anim = ''; W.gunAt = -1; W.fight?.dressed();
}
// (no person of the game at all can be read)
function fallbackBody() {
  const g = new THREE.Mesh(new THREE.CapsuleGeometry(LIMITS.radius, LIMITS.height - LIMITS.radius * 2, 4, 12), new THREE.MeshLambertMaterial({ color: 0xf0a630 }));
  g.rotation.x = Math.PI / 2;
  g.position.z = LIMITS.height / 2 - 1;
  return g;
}

// The animation of the game for what he does now
function animate(dt) {
  const w = W, k = w.walker, L = LIMITS;
  let want, rate = 1, play = null, root = false, legs = null;
  const dead = w.dead && !w.dead.back;
  if (dead && w.dead.lies) return;                                  // (he fell and did not get up)
  if (dead) { want = 'dead'; play = { lib: 'ped', name: 'KO_shot_front', loop: 0, freeze: 1, delta: 8 }; }
  else if (k.mode === 'climb') {
    // (the place stands still and the animation takes the body up: its root is not held. Before he gets to the ledge, its first pose)
    const l = k.climb;
    root = true;
    // (out of the water: he hangs until a key is pressed, then pulls himself up)
    if (l.held && l.hang && !l.pulling && (l.grab || 0) < CLIMB.grab) { want = 'climb:grab'; play = { lib: 'ped', name: 'CLIMB_jump', loop: 0, freeze: 1, delta: 12 }; }
    else if (l.held && l.hang) { want = l.pulling ? 'climb:pull' : 'climb:hang'; play = { lib: 'ped', name: l.pulling ? 'CLIMB_Pull' : 'CLIMB_idle', loop: l.pulling ? 0 : 1, freeze: 1, delta: 12 }; }
    else if (l.held && l.over) { want = 'climb:over'; play = { lib: 'ped', name: 'CLIMB_jump_B', loop: 0, freeze: 1, delta: 16 }; }
    else { want = l.held ? 'climb:up' : 'climb:reach'; play = { lib: 'ped', name: 'CLIMB_Stand', loop: 0, freeze: 1, delta: 12, rate: l.held ? 1 : 0.001 }; }
  } else if (w.climbed === 'over') {
    // (the place went to where the animation had taken the body: from one pose to the other at once)
    want = 'climb:fall'; play = { lib: 'ped', name: 'CLIMB_jump2fall', loop: 0, freeze: 1, delta: 1000 };
    if (w.t > w.climbedAt + 0.05) w.climbed = null;
  } else if (w.climbed === 'stand') {
    want = 'climb:finish'; play = { lib: 'ped', name: 'CLIMB_Stand_finish', loop: 0, freeze: 1, delta: 1000 };
    if (w.t > w.climbedAt + 0.2 || k.speed > 0.15 || k.mode !== 'ground') w.climbed = null;
  } else if (k.mode === 'water') {
    const c = k.swim.clip;
    want = `swim:${c.name}:${c.rate}`; play = { lib: 'swim', freeze: 1, ...c };
  } else if (k.takeoff > 0) {
    want = 'jump:launch'; play = { lib: 'ped', name: 'JUMP_launch', loop: 0, freeze: 1, delta: 10 };
  } else if (k.mode === 'air' && k.straight) {
    want = 'jump:wall'; play = { lib: 'ped', name: 'CLIMB_jump', loop: 0, freeze: 1, delta: 10 };
  } else if (k.mode === 'air') {
    const long = w.airFor > 0.45;
    if (w.blown) { want = 'blown'; play = { lib: 'ped', name: 'FALL_glide', loop: 0, freeze: 1, delta: 4 }; }
    else if (k.jumped) { want = 'jump:glide'; play = { lib: 'ped', name: 'JUMP_glide', loop: 1, freeze: 1, delta: 8 }; }
    else if (long) { want = 'fall'; play = { lib: 'ped', name: 'FALL_fall', loop: 1, delta: 6 }; }
    else want = w.anim;
  } else if ((legs = w.fight?.legs(w.how))) {
    ({ want, play } = legs); rate = play?.rate || 1;
    if (!play) return;
  } else if (w.t < w.lowUntil) {
    want = 'collapse'; play = { lib: 'ped', name: w.lowAs, loop: 0, freeze: 1, delta: 14 };
  } else if (w.t - w.landAt < 0.22 && w.landHard) {
    want = 'land'; play = { lib: 'ped', name: 'JUMP_land', loop: 0, freeze: 1, delta: 12 };
  } else if (k.speed < 0.15) {
    want = 'idle:' + w.hud.gun; play = rigOf(w.ped)?.idle() || { lib: 'ped', name: 'IDLE_stance', loop: 1, delta: 6 };
  } else {
    const type = k.speed < (L.walk + L.run) / 2 ? 'walk' : k.speed < (L.run + L.sprint) / 2 ? 'jog' : 'sprint';
    const a = moveAction(type, w.hud.gun);
    rate = Math.max(0.4, Math.min(1.8, k.speed / (cycleSpeed(a.name) || (type === 'walk' ? L.walk : type === 'jog' ? L.run : L.sprint))));
    want = `move:${type}:${w.hud.gun}`; play = { ...a, rate };
  }
  if (want === w.anim && !(want?.startsWith('move:'))) return;
  if (play) pedPlay(w.ped, { ...play, inPlace: !root });              // (the walker moves the body: the animations stay where he is)
  w.anim = want;
}

// ---------------------------------------------------------------------------  every frame
const RIDE_FROM = new THREE.Matrix4(), RIDE = new THREE.Matrix4(), RIDE_AT = new THREE.Vector3();
// The person carried by the object under him: where it went and how much it turned in this frame (RIDE_FROM: its place before, inverted)
function ride(node) {
  const w = W, k = w.walker, d = w.cars?.on?.drv;
  node.updateWorldMatrix(true, false);
  RIDE.multiplyMatrices(node.matrixWorld, RIDE_FROM);
  if (d) {
    RIDE_AT.set(d.x, d.y, d.z).applyMatrix4(RIDE);
    const up = RIDE_AT.z - d.z, turn = Math.atan2(RIDE.elements[1], RIDE.elements[0]);
    d.carry(RIDE_AT.x, RIDE_AT.y, d.z + up, turn); w.cam.yaw += turn;
    return;
  }
  RIDE_AT.set(k.x, k.y, k.z).applyMatrix4(RIDE);
  const turn = Math.atan2(RIDE.elements[1], RIDE.elements[0]);
  if (Math.abs(RIDE_AT.x - k.x) + Math.abs(RIDE_AT.y - k.y) + Math.abs(RIDE_AT.z - k.z) + Math.abs(turn) < 1e-6) return;
  k.x = RIDE_AT.x; k.y = RIDE_AT.y; k.z = RIDE_AT.z;
  k.moveClimb((x, y, z) => { RIDE_AT.set(x, y, z).applyMatrix4(RIDE); return { x: RIDE_AT.x, y: RIDE_AT.y, z: RIDE_AT.z }; }, turn);
  k.heading += turn; w.cam.yaw += turn;
}
// What goes to another place in this frame: the gates, the objects with a route (and their group) and what is attached to any of them. Their
// collision goes with them (left for the next reading, a lift went up and he stayed below)
function movingNow() {
  const w = W, set = new Set([...(app.editor.activeMoveAnims?.keys() || []), ...w.moved, ...w.gates.keys(), ...(w.npcs?.uids || [])]);
  if (set.size) for (const o of app.project.objects) if (o.attach?.to && set.has(o.attach.to)) set.add(o.uid);
  return set;
}
function frame(dt) {
  const w = W;
  if (!w) return;
  if (w.tools.rate !== 1) dt = Math.min(0.1, dt * w.tools.rate);
  w.t += dt;
  const waits = w.tools.tick(dt);                       // (he waits: another place is being read, or the camera is free)
  const blocked = w.api.busy() || !!w.items?.menu;
  const k = w.walker, col = w.col, car = w.cars?.on;
  if (projectChanged) { w.gateList = app.project.objects.filter(isGate); w.items?.projectChanged(); w.race?.projectChanged(); w.hud?.projectChanged(); }
  if (projectChanged || w.t >= w.refreshAt) { col.refresh(k.x, k.y, k.z); w.refreshAt = w.t + REFRESH; projectChanged = false; }
  // what he stands on before the objects move: one that moves (a ferry, a lift, a gate) takes him with it, and turns him as it turns
  const on = car ? car.drv.floorC : k.mode === 'ground' ? k.floorC : k.climb?.c, under = on?.node && movingNow().has(on.uid) ? on.node : null;
  if (under) { under.updateWorldMatrix(true, false); RIDE_FROM.copy(under.matrixWorld).invert(); }
  tickGates(dt);
  tickRoutes(dt);
  if (!waits || w.tools.free) w.npcs?.tick(dt);
  if (W !== w) return;
  col.follow(movingNow());
  if (under) ride(under);
  if (app.project.mode === 'sp') for (const h of hotKeys()) if (w.keys.held(h.need)) h.go();
  w.keys.endFrame();
  if (W !== w) return;

  // where he goes: the keys, from where the camera looks
  const held = (...codes) => codes.some(c => w.keys.has(c));
  const f = blocked ? 0 : (held('KeyW', 'ArrowUp') ? 1 : 0) - (held('KeyS', 'ArrowDown') ? 1 : 0);
  const r = blocked ? 0 : (held('KeyD', 'ArrowRight') ? 1 : 0) - (held('KeyA', 'ArrowLeft') ? 1 : 0);
  const cy = Math.cos(w.cam.yaw), sy = Math.sin(w.cam.yaw);
  let dx = cy * f + sy * r, dy = sy * f - cy * r;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  let pace = held('AltLeft', 'AltRight') ? 'walk' : held('Space') ? 'sprint' : 'run';
  // his hands: with the aim up he looks at it and walks any way, and he stands still while he strikes (ui/walkFight.js)
  w.axis = { f, r };
  const how = w.fight?.before(dt, { f, r, sprint: pace === 'sprint', jump: w.jump && !blocked }) || null;
  if (W !== w) return;
  if (how?.pace === 'walk' || (how?.pace && pace === 'sprint')) pace = how.pace;
  if (how?.still) dx = dy = 0;
  const was = { x: k.x, y: k.y, z: k.z, mode: k.mode };
  const input = car ? drive(dt, blocked || w.moves?.busy, held) : null;
  w.cars?.roll(dt);
  // (a hard landing keeps him in the place for a moment)
  const low = w.t < w.lowUntil, busy = w.moves?.busy, events = car || busy || waits ? [] : k.update(dt, { dx: low ? 0 : dx, dy: low ? 0 : dy, pace, jump: w.jump && !blocked && !low && !how?.still && !how?.nojump, up: !blocked && (w.keys.has('ShiftLeft') || w.keys.has('ShiftRight')), drop: w.drop && !blocked, slide: low ? null : how?.slide,
    swim: { yaw: w.cam.yaw, pitch: w.cam.pitch, f, sprint: !blocked && held('Space'), dive: !blocked && !!how?.dive } });
  w.how = how;
  if (w.hud) w.hud.air = k.mode === 'water' || k.swim.breath < 1 ? k.swim.breath * 100 : null;
  w.jump = w.drop = false;
  lookAround();
  if (w.api.waiting()) setStatus(t('Lendo a colisão do mapa…'));
  else setStatus(w.items?.menu ? t('Menu aberto: W e S escolhem, Espaço confirma, F sai') :k.climb?.hang && k.climb.held && !k.climb.pulling ? t('Pendurado na borda: Shift sobe, F solta') : '');

  for (const e of events) onEvent(e);
  if (busy) moveOn(dt, (f || r) && !blocked);
  if (W !== w) return;
  if (!w.cars?.on && !w.moves?.busy && !waits) watch(dt, len > 0.3 && !blocked && !low, was);
  if (!car && !w.moves?.busy && !w.dead) w.npcs?.apart(k);
  keepBounds();
  if (w.recording) record();

  // the person
  hold();
  if (w.holder && w.moves?.busy) { /* (ui/walkMoves.js has him) */ } else if (w.holder && w.cars?.on) w.cars.sit(w.holder, w.ped);
  else if (w.holder) {
    w.holder.position.set(k.x, k.y, k.z + 1);
    if (k.mode === 'water') w.holder.rotation.set(k.swim.pitch, k.swim.roll, k.heading, 'ZXY'); else w.holder.rotation.set(0, 0, k.heading);
    w.ped.visible = !w.cam.aim?.first;                              // (from his eyes he does not see himself)
    w.holder.updateMatrixWorld(true);
    animate(dt);
  }
  // (what the areas do needs the vehicles, the screen and the rest of the test: a start inside one waits for them)
  if (w.doors) areas(dt);
  w.doors?.cones?.tick(dt);
  if (!modalOpen() && !w.dead && !w.held && !waits) w.doors?.tick(dt, k.x, k.y, k.z);
  w.items?.tick();
  w.race?.tick();
  if (!w.dead) seqWalkTick();
  runJobs();
  tickDead();
  w.shots?.tick(dt);
  w.vision?.tick(dt);
  if (W !== w) return;
  w.live?.tick(dt, { driving: w.cars?.on || null, input, horn: !!w.cars?.on && !blocked && held('KeyH'), busy: w.moves?.busy, paused: modalOpen() });
  if (W !== w) return;
  if (w.audio && w.audioAt) w.audio.volume = Math.hypot(k.x - w.audioAt.x, k.y - w.audioAt.y, k.z - w.audioAt.z) <= w.audioAt.dist ? 0.8 : 0;
  if (app.project.mode === 'sp') zoneName();
  camera(dt, len > 0.3, blocked ? 0 : (held('KeyQ') ? 1 : 0) - (held('KeyE') ? 1 : 0));
  w.fight?.draw(dt);
  w.scr.tick(w.t);
  const c = w.cars?.on, air = c && (c.kind === 'plane' || c.kind === 'heli');
  w.hud?.tick({
    x: k.x, y: k.y, z: k.z, yaw: w.cam.yaw, heading: k.heading, speed: k.speed, inside: inRoom(w), car: !!c, high: !!air, plane: c?.kind === 'plane' ? c.drv.roll : null,
  }, () => [...(w.items?.marks() || []), ...(w.race?.marks() || []), ...seqWalkMarks()]);
  draw();
  app.vp.requestRender();
}

// ---------------------------------------------------------------------------  the vehicles (ui/walkCars.js)
// He drives: the keys of the game for each kind. The place of the person is the one of the vehicle, so the gates, the areas and the entrances see him there
function drive(dt, blocked, held) {
  const w = W, k = w.walker, c = w.cars.on, d = c.drv, axis = (a, b) => (a ? 1 : 0) - (b ? 1 : 0);
  // (Num 8 and Num 2 move the part of the vehicles that have one: ui/walkCarParts.js)
  const parts = hasArm(c.item.model), nose = axis(held('ArrowUp') || (!parts && held('Numpad8')), held('ArrowDown') || (!parts && held('Numpad2')));
  const input = blocked ? { hand: true } : d.flies ? {
    gas: axis(held('KeyW'), held('KeyS')), steer: axis(held('KeyA', 'ArrowLeft', 'Numpad4'), held('KeyD', 'ArrowRight', 'Numpad6')),
    nose, rudder: axis(held('KeyQ'), held('KeyE')),
  } : {
    // (on a bike the arrows and the 8 and 2 of the numeric pad move his weight: a wheel up, the nose in a jump. The nose of a car too, in the air)
    gas: d.two || !d.contacts ? axis(held('KeyW'), held('KeyS')) : axis(held('KeyW', 'ArrowUp'), held('KeyS', 'ArrowDown')), steer: axis(held('KeyA', 'ArrowLeft', 'Numpad4'), held('KeyD', 'ArrowRight', 'Numpad6')),
    nose, burn: held('KeyW') && held('KeyS'),
    hand: held('Space'), boost: held('AltLeft', 'ControlLeft', 'Mouse0'),
  };
  if (!blocked) { input.gear = held('Digit2', 'NumpadAdd'); if (parts) input.arm = axis(held('Numpad2'), held('Numpad8')); }
  if (w.leaving) leaving(dt, c, held, input);
  if (W !== w || w.cars.on !== c) return input;
  const still = w.held || w.tools.held;
  if (still) { d.vx = d.vy = 0; if (d.flies) d.vz = 0; }                                    // (still until the race starts, or while the camera is free)
  if (!(still && d.flies)) w.cars.tick(dt, input);
  if (!d.waiting && d.grounded) w.carSafe = { x: d.x, y: d.y, z: d.z, yaw: d.yaw };
  if (d.z < -120 && w.carSafe) d.place(w.carSafe.x, w.carSafe.y, w.carSafe.z + 0.2, w.carSafe.yaw);
  Object.assign(k, { x: d.x, y: d.y, z: d.z - 1, heading: d.yaw, speed: d.speed, vx: d.vx, vy: d.vy, vz: d.vz, mode: 'ground', climb: null });
  // one that does not float goes down with him inside: his breath runs out there until he gets out. A bike or a quad with no wheel on the bottom throws him off at once
  const under = d.sunk && c.kind !== 'boat' && !d.hover;
  if (under && !d.contacts && (c.kind === 'bike' || c.def.vehicleType === 'quad')) { leaveCar(); return input; }
  if (under) {
    k.swim.breath = Math.max(0, k.swim.breath - dt / SWIM.breath);
    if (!k.swim.breath) hurt(SWIM.drown * dt);
  } else k.swim.rest(dt);
  return input;
}
async function enterCar(rec, seat = 0) {
  const w = W;
  // (with a NPC at the wheel he goes along, if there is a seat)
  if (rec && w.npcs?.drives(rec.uid) && !seat) seat = w.npcs.freeSeat(rec.uid);
  if (!rec || w.cars.on || (w.npcs?.drives(rec.uid) && (!seat || w.npcs.seated(rec.uid, seat)))) return false;
  w.moves?.cancel();
  if (!await w.cars.enter(rec, seat) || W !== w) return false;
  const c = w.cars.on;
  if (w.recording && w.path.length) { w.recording = false; logLine(t('Gravação do caminho parada: ele mudou de lugar')); }
  w.cam.ride(c);
  w.walker.climb = null; w.walker.mode = 'ground'; w.climbed = null;
  w.carSafe = null; w.carName = { text: c.name, from: w.t }; w.refreshAt = 0; w.spotAt = 0;
  return true;
}
// at: where he is left, when something else already chose it (the door he went out by, a fall)
function leaveCar(at = null) {
  const w = W, c = w.cars?.on, high = c && !at && c.drv.flies && !c.drv.grounded && c.drv.airFor > 0.4 ? { vx: c.drv.vx, vy: c.drv.vy, vz: c.drv.vz } : null;
  const breath = w.walker.swim.breath;
  if (!at) w.moves?.cancel();
  const door = w.cars?.leave(!at?.thrown), out = door && (at || door);
  if (!out) return;
  if (w.recording && w.path.length) { w.recording = false; logLine(t('Gravação do caminho parada: ele mudou de lugar')); }
  w.walker.place(out.x, out.y, out.z + 0.03, out.heading);
  w.walker.speed = 0;
  // (out of one that is under the water: he goes on under it, with the breath he has left)
  w.walker.swim.breath = breath;
  const level = c.drv.sunk ? c.drv.sea : null;
  if (level !== null && level - out.z > 2.4) { w.walker.mode = 'water'; w.walker.swim.start(level); w.walker.swim.to('under'); }
  if (high) Object.assign(w.walker, high);                       // (out of one that flies he goes on as fast as it went)
  w.cam.ride(null); w.leaving = null;
  w.anim = ''; w.lastSafe = null; w.pressFrom = null; w.airFor = 0; w.refreshAt = 0; w.spotAt = 0; w.carName = null;
}
// F or Enter: out of the vehicle, or into the nearest one (G: as a passenger, in Multiplayer)
function useCar(seat) {
  const w = W;
  if (w.api.busy() || !w.cars) return false;
  if (w.moves.busy || w.going) return true;
  if (w.cars.on) { w.leaving ||= { t: 0 }; return true; }
  const k = w.walker, rec = k.mode === 'climb' ? null : w.cars.near(k.x, k.y, k.z, w.wanted);          // (wanted: the one the AI goes into, among others)
  if (!rec) return false;
  if (w.npcs?.drives(rec.uid)) {
    seat = w.npcs.freeSeat(rec.uid);
    if (!seat) { logLine(t('{0}: um NPC dirige este veículo', vehicleName(rec.item.model))); return true; }
  }
  goIn(rec, seat);
  return true;
}
// He walks to the door and gets in, and gets out by it (ui/walkMoves.js); at once when there is no room for that
async function goIn(rec, seat) {
  const w = W, k = w.walker;
  w.going = true;
  const c = k.mode === 'ground' ? await w.cars.ready(rec) : null, ok = c && !w.dead && await w.moves.enter(c, seat, { x: k.x, y: k.y, z: k.z, heading: k.heading }).catch(() => false);
  w.going = false;
  if (W === w && !ok && !w.dead) enterCar(rec, seat);
}
// The key to get out, held: the vehicle brakes until he can use the door; fast enough, he jumps out. Let go before that, he stays in
function leaving(dt, c, held, input) {
  const w = W, s = w.leaving, how = w.moves.leaves(c, s);
  if (w.moves.busy || w.going) { w.leaving = null; return; }
  if (how) { w.leaving = null; goOut(how === 'jump'); return; }
  s.t += dt;
  if (s.t > LEAVE_TAP && !held('KeyF', 'Enter')) { w.leaving = null; return; }
  Object.assign(input, { gas: 0, hand: false, burn: false, boost: false });
  // (one that a NPC drives stops for him)
  w.moves.slow(c, dt);
}
async function goOut(jump) {
  const w = W, c = w.cars.on;
  w.going = true;
  const ok = !(c.drv.sunk && c.kind !== 'boat') && await w.moves.exit(c, c.seat, (at) => leaveCar(at), jump).catch(() => false);              // (under the water he swims out of it)
  w.going = false;
  if (W === w && !ok && w.cars.on === c) leaveCar();
}
// One frame of what holds him: the place of who walks goes with him
function moveOn(dt, keys) {
  const w = W, k = w.walker;
  w.moves.tick(dt, keys);
  const s = w.moves.now;
  if (W !== w || !s || s.kind === 'fall' || w.cars.on) return;
  const p = w.holder.position;
  Object.assign(k, { x: p.x, y: p.y, z: p.z - 1, speed: 0, vx: 0, vy: 0, vz: 0, heading: Math.atan2(-w.holder.matrixWorld.elements[4], w.holder.matrixWorld.elements[5]) });
}
// It ended (what ended, or null when he gave up): in the seat, or on his feet
function moved(s) {
  const w = W, k = w.walker;
  w.anim = ''; w.lastSafe = null; w.pressFrom = null; w.airFor = 0;
  if (s?.kind === 'in') enterCar(s.c, s.seat);
  else if (!s && !w.cars.on) k.place(k.x, k.y, k.z + 0.03, k.heading);
}
// Off a bike that hit something: he goes on as fast as the bike is left, and on into what it hit, as the game does; how he falls depends on where it was hit
function fallOff(c, by, b) {
  const w = W, d = c.drv, m = d.m, n = b || { nx: 0, ny: 0, nz: 0, force: 0 }, k = n.force / d.mass * 50 * 0.3, at = w.holder.position, x = at.x, y = at.y, z = Math.max(d.low + 0.05, at.z - 0.5), heading = d.yaw;
  const ahead = -(n.nx * m[1] + n.ny * m[4] + n.nz * m[7]), right = -(n.nx * m[0] + n.ny * m[3] + n.nz * m[6]);
  if (w.cars.on !== c || w.moves.busy) return;
  const vx = d.vx - n.nx * k, vy = d.vy - n.ny * k, vz = d.vz + 2.1 + Math.random() * 1.5;
  leaveCar({ x, y, z, heading, thrown: true });
  w.moves.throw({ x, y, z, vx, vy, vz, heading, hits: by / 60, own: c.uid, falls: b && Math.abs(ahead) >= Math.abs(right) ? (ahead >= 0 ? 'KO_skid_back' : 'KO_skid_front') : right > 0 ? 'KD_left' : 'KD_right' });
}
// Hurt: true when he dies of it
function hurt(points) {
  const w = W;
  if (!w || w.dead || walkOpt('walkGod') || w.t < w.hurtFree || !(points > 0) || !w.hud.hurt(points)) return false;
  die();
  return true;
}
// The weapon in his hand (none in a vehicle, in the water or while he climbs)
function hold() {
  const w = W, k = w.walker, gun = w.cars?.on || w.moves?.busy || k.mode === 'water' || k.mode === 'climb' ? w.fight?.drive ? w.hud.gun : 0 : w.hud?.gun || 0;
  const two = !!w.fight?.arms.gun?.twin && gun === w.fight.arms.id, rig = w.ped && rigOf(w.ped);
  if (!rig || (gun === w.gunAt && two === w.twoAt)) return;
  w.gunAt = gun; w.twoAt = two;
  rig.setWeapon(gun);
  rig.setTwin(two);
}

// ---------------------------------------------------------------------------  death, explosions
function die() {
  const w = W;
  if (w.dead) return;
  // (dead in the air of an explosion: he falls as he is, and lies)
  const k = w.walker;
  if (w.blown && k.mode === 'air' && !w.moves.busy) { w.moves.throw({ x: k.x, y: k.y, z: k.z, vx: k.vx, vy: k.vy, vz: k.vz, heading: k.heading }); w.moves.now.dies = true; }
  const lies = w.moves?.now?.kind === 'fall';
  leaveCar();
  w.dead = { from: w.t, back: false, lies };
  w.hud.health = 0;
  w.jobs.length = 0;
  w.api.say(`~r~${onScreen('Você morreu')}`, 0, 2);
  seqWalkDied();
  w.race.cancel();
}
// He comes back where the test began, as at the start
function tickDead() {
  const w = W, d = w.dead;
  if (!d) return;
  const u = w.t - d.from;
  if (!d.back) {
    w.dark.style.opacity = Math.max(0, Math.min(1, (u - DEAD.dark) / 0.5));
    if (u < DEAD.back) return;
    d.back = true;
    const s = w.opts.start;
    w.hud.reborn(); w.items.died();
    w.doors?.moved();
    landAt(s.x, s.y, s.z, (s.rz || 0) * D2R);
    // (standing at once, with nothing left of how he fell)
    w.fight?.rise(); w.lowUntil = 0; w.blown = 0; w.landAt = -9; w.climbed = null;
    pedPlay(w.ped, { ...(rigOf(w.ped)?.idle() || { lib: 'ped', name: 'IDLE_stance', loop: 1 }), delta: 1000, inPlace: true }); w.anim = 'idle:' + w.hud.gun;
    return;
  }
  const v = Math.max(0, 1 - (u - DEAD.back) / (DEAD.light - DEAD.back));
  w.dark.style.opacity = v;
  if (!v) w.dead = null;
}

function onEvent(e) {
  const w = W, k = w.walker;
  if (e.type === 'land') {
    const by = fallHurt(e.speed), fell = w.anim === 'fall';
    w.landAt = w.t; w.landHard = e.jumped || e.speed > 6;
    if (e.speed > 2.5) w.live?.sound.play('feet', e.x, e.y, e.z, e.speed > 9 ? 1 : 0.3);
    // (a long fall: he goes down and gets up; from less high he bends his knees)
    if (e.speed > 20) w.moves.throw({ x: e.x, y: e.y, z: e.z, vx: k.vx, vy: k.vy, vz: 0, heading: k.heading });
    else if (fell || w.blown) { w.lowUntil = w.t + (w.blown ? 0.6 : 0.75); w.lowAs = w.blown ? 'FALL_land' : 'FALL_collapse'; }
    w.blown = 0;
    if (by && hurt(by)) return;
    if (e.from && e.drop > LIMITS.stepDown + 0.2) gapCheck(e.from, e);
  } else if (e.type === 'climbed' || e.type === 'over') { w.climbed = e.type === 'over' ? 'over' : 'stand'; w.climbedAt = w.t; }
  else if (e.type === 'cross') addIssue('thin', e.x, e.y, e.z, e.c);
  else if (e.type === 'jump') w.airFor = 0;
  else if (e.type === 'drown') { if (hurt(e.by)) return; }
  if (e.type === 'water' || e.type === 'swim') { w.live?.water(e); w.blown = 0; }
  if (k.mode !== 'air') w.airFor = 0;
}

// Caught, lost, inside something; a safe place to go back to
function watch(dt, pressing, was) {
  const w = W, k = w.walker;
  if (k.waiting) return;
  // (the start was seen from far: his feet go to the ground of the collision)
  if (w.farStart) {
    const s = w.farStart, z = feetOver(s);
    if (z !== null) w.farStart = null;
    if (z !== null && z > s.z) { k.place(s.x, s.y, z + 0.05, k.heading); w.airFor = 0; return; }
  }
  if (k.mode === 'air') w.airFor += dt; else w.airFor = 0;
  if (k.mode === 'ground' && k.inside < 0.05) w.lastSafe = { x: k.x, y: k.y, z: k.z, heading: k.heading };
  // fell out of the map: back to the last place he stood
  if (w.airFor > LOST_FALL || k.z < -120) {
    const from = k.fellFrom || w.lastSafe;
    if (from) addIssue('gap', from.x, from.y, from.z, null, () => t('Caiu para fora do mapa'));
    const s = w.lastSafe;
    if (s) { k.place(s.x, s.y, s.z + 0.05, s.heading); w.refreshAt = 0; }
    w.airFor = 0;
    return;
  }
  // inside a surface that does not let him out
  if (k.inside > 0.12) { w.insideFor += dt; if (w.insideFor > 0.6) { addIssue('stuck', k.x, k.y, k.z, null, () => t('Dentro de uma colisão')); w.insideFor = -3; } }
  else if (w.insideFor > 0) w.insideFor = 0; else w.insideFor = Math.min(0, w.insideFor + dt);
  // pressing a way and not leaving the place: caught when there is no room to any side (a wall in front is not being caught)
  if (!pressing || k.mode === 'air' || k.mode === 'climb') { w.pressFor = 0; w.pressFrom = null; return; }
  if (!w.pressFrom) { w.pressFrom = { x: k.x, y: k.y, z: k.z }; w.pressFor = 0; }
  w.pressFor += dt;
  if (Math.hypot(k.x - w.pressFrom.x, k.y - w.pressFrom.y, k.z - w.pressFrom.z) > 0.3) { w.pressFrom = { x: k.x, y: k.y, z: k.z }; w.pressFor = 0; return; }
  if (w.pressFor < STUCK_TIME) return;
  w.pressFor = 0;
  let room = 0;
  for (let a = 0; a < 8; a++) room = Math.max(room, k.room(Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)));
  if (room < 0.5) addIssue('stuck', k.x, k.y, k.z);
}

// He fell where the ground ended: a gap when there is ground again at the same height a little farther (or all around: a hole)
function gapCheck(from, land) {
  const k = W.walker, col = W.col;
  col.near(from.x, from.y, from.z, GAP_MAX + 1);
  // (one line, not the ring of his feet: the edges where they are, so the gap is its real width)
  const at = (x, y) => { const g = col.floor(x, y, from.z + 0.5, from.z - 0.5); return g && g.nz >= k.cosSlope && Math.abs(g.z - from.z) < 0.45 ? g : null; };
  const sp = Math.hypot(from.dx, from.dy);
  const dirs = sp > 0.3 ? [[from.dx / sp, from.dy / sp]] : Array.from({ length: 8 }, (_, a) => [Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)]);
  for (const [ux, uy] of dirs) {
    let end = null;
    for (let d = 0.02; d <= GAP_MAX + 0.5; d += 0.02) {
      const g = at(from.x + ux * d, from.y + uy * d);
      if (!g && end === null) end = d;
      else if (g && end !== null) {
        const wide = d - end, mx = from.x + ux * (end + wide / 2), my = from.y + uy * (end + wide / 2);
        addIssue('gap', mx, my, from.z, null, () => t('Vão de {0} m, {1} m de queda', fmt(wide, 2), fmt(land.drop, 1)));
        return;
      }
    }
  }
  // a hole: ground at the same height on most sides of where he fell
  let around = 0;
  for (let a = 0; a < 8; a++) if (at(land.x + Math.cos(a * Math.PI / 4) * 1.6, land.y + Math.sin(a * Math.PI / 4) * 1.6) || at(from.x + Math.cos(a * Math.PI / 4) * 1.6, from.y + Math.sin(a * Math.PI / 4) * 1.6)) around++;
  if (around >= 6) addIssue('gap', land.x, land.y, from.z, null, () => t('Buraco no chão, {0} m de queda', fmt(land.drop, 1)));
}
const fmt = (v, d) => (+v).toLocaleString(getLanguage(), { minimumFractionDigits: d, maximumFractionDigits: d });

// The objects of the project with no collision he walks through (the collision view draws them with stripes): only the ones as tall as a wall
const box = new THREE.Box3();
function ghosts() {
  const w = W, k = w.walker;
  if (w.t < (w.ghostAt || 0)) return;            // (four times a second: the box of each one is measured again)
  w.ghostAt = w.t + 0.25;
  const cx = k.x, cy = k.y, cz = k.z + 1;
  for (const [uid, c] of w.col.byUid) {
    if (c.shape || c.kind !== 'objects' || w.ghosts.has(uid)) continue;
    box.setFromObject(c.node);
    if (box.isEmpty() || box.max.z - box.min.z < 1 || Math.max(box.max.x - box.min.x, box.max.y - box.min.y) < 0.3) continue;
    if (cx > box.min.x + 0.05 && cx < box.max.x - 0.05 && cy > box.min.y + 0.05 && cy < box.max.y - 0.05 && cz > box.min.z && cz < box.max.z) {
      w.ghosts.add(uid);
      addIssue('ghost', cx, cy, k.z, c);
    }
  }
}

// detail: a function that says more of it (called again when the language changes)
function addIssue(kind, x, y, z, c = null, detail = null) {
  const w = W;
  if (w.issues.some(i => i.kind === kind && Math.hypot(i.x - x, i.y - y, i.z - z) < NEAR_SAME)) return;
  w.issues.push(makeIssue(kind, x, y, z, c, detail, w.t));
  if (w.tools.panel === 'issues' && !w.tools.look) w.tools.fill();
  setStatus('');
}

// ---------------------------------------------------------------------------  the camera behind him (ui/walkCamera.js), or the one of an action
// look: to the left (1) or to the right (-1) of the vehicle, both keys: behind
// What the camera minds of what is between it and him, as in the game: the map, the vehicles that do not go by too fast, and of the things of the street (data/object.dat) only
// the ones the game says, in a vehicle only when it goes slowly
let camFlags = null;
function camCounts(car) {
  const on = car?.drv, kmh = on ? on.speed * 3.6 : 0, own = car?.uid, tows = car?.trailer?.uid ?? on?.trailer?.uid;
  return (c) => {
    if (c.kind === 'vehicles') {
      if (!car || c.uid === own || c.uid === tows) return false;
      const b = c.body, fast = Math.hypot(on.vx - (b?.vx || 0), on.vy - (b?.vy || 0), on.vz - (b?.vz || 0));
      return fast < (kmh < 36 ? 15.8 : 50);
    }
    const flag = camFlags?.get(String(c.inst?.def?.model ?? c.node?.userData.modelName ?? app.gd.models.get(c.node?.userData.model)?.model ?? '').toLowerCase());
    return flag === undefined || (car ? flag >= 2 && kmh < 36 : flag === 1 || flag === 2);
  };
}
async function readCamFlags() {
  if (camFlags) return;
  const flags = new Map();
  for (const line of ((await app.gd.fs.tryText('data/object.dat').catch(() => '')) || '').split(/\r?\n/)) {
    const a = /^\s*(;|\*|$)/.test(line) ? [] : line.trim().split(/[\s,]+/);
    if (a.length >= 12 && Number.isFinite(+a[10])) flags.set(a[0].toLowerCase(), +a[10]);
  }
  camFlags = flags;
}
// The vehicle he sees from inside is not drawn, nor who is in it (it stays there for the shadows and for what touches it)
const UNSEEN = 7;
function unseen(w, car) {
  if (car && w.unseen?.car === car && w.unseen.at > w.t - 0.5) return;
  for (const [o, mask] of w.unseen?.list || []) o.layers.mask = mask;
  if (!car) { w.unseen = null; return; }
  const list = w.unseen?.list?.length && w.unseen.car === car ? new Map(w.unseen.list) : new Map();
  for (const n of [car.node, w.holder, ...(w.npcs?.all || []).filter(p => p.car?.uid === car.uid).map(p => p.node)]) n?.traverse((o) => { if (!list.has(o)) list.set(o, o.layers.mask); });
  for (const o of list.keys()) o.layers.set(UNSEEN);
  w.unseen = { car, list: [...list], at: w.t };
}
function camera(dt, moving, side) {
  const w = W, k = w.walker, cam = app.vp.camera, car = w.cars?.on;
  if (w.unseen && (w.filming || w.camShot || w.cam.car === null)) unseen(w, null);
  if (w.filming || w.tools.camera()) { if (w.unseen) unseen(w, null); return; }                       // (a video has its own camera: ui/media.js)
  if (w.camShot) {
    const s = w.camShot;
    if (w.t > s.until && !s.untilLeave) w.camShot = null;
    else {
      const u = s.path ? Math.min(1, (w.t - s.from) / Math.max(0.1, s.way)) : 0;
      cam.position.set(s.pos.x + (s.pos2 ? (s.pos2.x - s.pos.x) * u : 0), s.pos.y + (s.pos2 ? (s.pos2.y - s.pos.y) * u : 0), s.pos.z + (s.pos2 ? (s.pos2.z - s.pos.z) * u : 0));
      cam.up.set(0, 0, 1);
      cam.lookAt(s.look.x + (s.look2 ? (s.look2.x - s.look.x) * u : 0), s.look.y + (s.look2 ? (s.look2.y - s.look.y) * u : 0), s.look.z + (s.look2 ? (s.look2.z - s.look.z) * u : 0));
      cam.updateMatrixWorld();
      w.scr.look(FOV);
      return;
    }
  }
  const back = w.keys.has('KeyQ') && w.keys.has('KeyE'), look = !car ? 0 : back ? Math.PI : car.drv.flies ? 0 : side * Math.PI / 2;
  // (the water where he is: the camera only goes under it when he does, or when the vehicle he is in sinks)
  const sea = (k.mode === 'water' ? k.swim.level : car ? car.drv.sea : app.vp.water?.surfaceAt(k.x, k.y, k.z + 2)) ?? null, waves = (x, y) => app.vp.water?.surfaceAt(x, y, sea + 4) ?? sea;
  const things = (x, y, z, r) => { w.col.near(x, y, z, r); return w.col.list.filter(c => c.kind !== 'vehicles'); };
  const ray = (x, y, z, dx, dy, dz, length, high = false) => { const t = w.col.ray(x, y, z, dx, dy, dz, length, { list: things(x, y, z, length + 1) })?.t ?? null; return high && t !== null ? z - t : t; };
  const posts = (x, y, z, r) => things(x, y, z, r).filter(c => c.rad > 1 && c.rad < 12 && Math.hypot(c.cx - x, c.cy - y) < r && c.cz + c.rad > z).map(c => [c.cx, c.cy, c.cz, Math.min(c.rad, 1.5)]);
  w.cam.tick(dt, {
    k, d: car?.drv, dry: sea !== null && !(car ? car.wet : k.swim.under) ? (x, y) => Math.max(sea, waves(x, y)) : null, t: w.t, moving, held: !!w.drag, look,
    cone: (x, y, z, dx, dy, dz, length, wide, least) => w.col.cone(x, y, z, dx, dy, dz, length, wide, camCounts(car), least),
    ray, ask: { ray, floor: (x, y, z) => ray(x, y, z, 0, 0, -1, 60, true), posts },   // (a vehicle between them does not bring it nearer)
  });
  unseen(w, w.cam.hides ? car : null);
  if (cam.near !== w.cam.cut) { cam.near = w.cam.cut; cam.updateProjectionMatrix(); }
  if (app.vp.gameLight) app.vp.gameLight.depth = sea === null ? 0 : Math.max(0, waves(cam.position.x, cam.position.y) - cam.position.z);
}

// ---------------------------------------------------------------------------  the way he walks, recorded
function record() {
  const w = W, k = w.walker, last = w.path[w.path.length - 1];
  if (k.mode === 'air' || k.mode === 'climb' || k.waiting) return;
  if (!last || Math.hypot(k.x - last.x, k.y - last.y, k.z - last.z) >= RECORD_STEP) w.path.push({ x: k.x, y: k.y, z: w.cars?.on ? w.cars.on.drv.low : k.z, pace: k.speed });
}
// Fewer points, keeping the shape: none farther than tol from the line of the points kept (and none more than `most` apart)
function simplify(pts, tol, most) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), A = pts[a], B = pts[b];
    let best = -1, far = 0;
    for (let i = a + 1; i < b; i++) {
      const p = pts[i], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, l2 = dx * dx + dy * dy + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy + (p.z - A.z) * dz) / l2));
      const d = Math.hypot(p.x - A.x - dx * u, p.y - A.y - dy * u, p.z - A.z - dz * u);
      if (d > far) { far = d; best = i; }
    }
    const long = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z) > most;
    if (best >= 0 && (far > tol || long)) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------------------  the areas and their triggers
// What each area does while he walks: { inside, since, fired: Set(trigger index of once), cool: Map(index -> time), lastWhile: Map, stayDone: Set }
function areas() {
  const w = W, k = w.walker, list = app.project.areas || [];
  if (!list.length) return;
  const x = k.x, y = k.y, z = k.z + 1, kmh = k.speed * 3.6, hour = viewHour(), away = !!w.dead;
  for (const a of list) {
    let st = w.areas.get(a.uid);
    if (!st) w.areas.set(a.uid, st = { inside: false, since: 0, once: new Set(), cool: new Map(), lastWhile: new Map(), stayDone: new Set() });
    const at = anchorOf(a);
    if (!at) continue;
    const inside = !away && placeOk(a) && pointInArea(a, x, y, z, at);
    const fire = (when, extra = () => true) => a.triggers.forEach((tr, i) => {
      if (tr.when !== when || !extra(tr, i) || !triggerOk(tr, st, i, kmh, hour)) return;
      if (tr.once) st.once.add(i);
      if (tr.cooldown) st.cool.set(i, w.t + tr.cooldown);
      run(a, tr);
    });
    if (inside && !st.inside) { st.inside = true; st.since = w.t; st.stayDone.clear(); st.lastWhile.clear(); fire('enter'); }
    else if (!inside && st.inside) { st.inside = false; endLasting(a); fire('leave'); }
    if (!inside) continue;
    fire('stay', (tr, i) => !st.stayDone.has(i) && w.t - st.since >= tr.seconds && (st.stayDone.add(i), true));
    fire('while', (tr, i) => { const last = st.lastWhile.get(i) ?? st.since; if (w.t - last < tr.seconds) return false; st.lastWhile.set(i, w.t); return true; });
  }
}
// Where an area is: an area that goes with an item follows its node
const AT = new THREE.Vector3();
function anchorOf(a) {
  if (!a.attach) return a;
  const node = app.editor.nodes.get(a.attach.to);
  if (!node) return null;
  // (its place turns around the item, as in the Streamer; the area itself does not turn)
  node.updateWorldMatrix(true, false);
  AT.set(a.attach.ox, a.attach.oy, a.attach.oz).applyMatrix4(node.matrixWorld);
  return { x: AT.x, y: AT.y, z: AT.z };
}
// Multiplayer: the worlds and the interiors of an area, when where he is is known
function placeOk(a) {
  const p = W.doors?.at;
  return !p || app.project.mode === 'sp' || ((!a.worlds?.length || a.worlds.includes(p.world)) && (!a.interiors?.length || a.interiors.includes(p.interior)));
}
// The conditions of a trigger, on foot or in a vehicle (Singleplayer: a least speed is of a vehicle). wait: also the one that waits to work again
function triggerOk(tr, st, i, kmh, hour, wait = false) {
  const car = W.cars?.on;
  if (tr.on === 'vehicle' ? !car : tr.on === 'foot' && car) return false;
  if (tr.models?.length && !(car && tr.models.includes(car.item.model))) return false;
  if (tr.on !== 'foot' && tr.seat && tr.seat !== 'any' && !(car && (tr.seat === 'driver') === (car.seat === 0))) return false;
  if (tr.minSpeed && !car && app.project.mode === 'sp') return false;
  if (tr.once && st.once.has(i)) return false;
  if (!wait && (st.cool.get(i) || 0) > W.t) return false;
  if (tr.minSpeed && kmh < tr.minSpeed) return false;
  if (tr.skins?.length && !tr.skins.includes(W.skin)) return false;
  if (tr.hourFrom >= 0 && tr.hourTo >= 0) {
    const h = Math.floor(hour), inRange = tr.hourFrom <= tr.hourTo ? h >= tr.hourFrom && h <= tr.hourTo : h >= tr.hourFrom || h <= tr.hourTo;
    if (!inRange) return false;
  }
  return true;
}
// What answers to a key where he is now: the gates in reach, the triggers "key" of the areas he is in and, in Singleplayer, the key that cancels the
// sequence. need: the sum of the keys of SA-MP (Multiplayer) or the Windows code (Singleplayer); name: what it is, for the bar
function hotKeys() {
  const w = W, k = w.walker, sp = app.project.mode === 'sp', car = !!w.cars?.on, out = [];
  if (w.dead) return out;
  for (const o of w.gateList || []) {
    const g = o.gate, need = sp ? (g.trigger === (car ? 'foot' : 'vehicle') ? 0 : g.spKey) : gateKeyValues(g)[car ? 'car' : 'foot'];
    if (need > 0 && Math.hypot(o.x - k.x, o.y - k.y, o.z - (k.z + 1)) <= g.range && w.api.shown(o.uid)) out.push({ need, name: t('Portão'), go: () => moveGate(o, 'key') });
  }
  for (const a of app.project.areas || []) {
    const st = w.areas.get(a.uid);
    if (st?.inside) a.triggers.forEach((tr, i) => {
      if (tr.when !== 'key' || !triggerOk(tr, st, i, k.speed * 3.6, viewHour(), true)) return;
      out.push({ need: sp ? tr.spKey : mpKeyValue(tr.key), name: a.name, go: () => {
        if (!triggerOk(tr, st, i, k.speed * 3.6, viewHour())) return;
        if (tr.once) st.once.add(i);
        const again = Math.max(tr.cooldown || 0, sp ? HOLD_AGAIN : 0);
        if (again) st.cool.set(i, w.t + again);
        run(a, tr);
      } });
    });
  }
  const cancel = seqWalkKey();
  if (cancel) out.push({ need: cancel, name: t('Cancelar a sequência'), go: seqWalkCancel });
  return out;
}
// The keys of the project that do something here, for the bar: [{ keys, name }]
const keyText = (need) => (app.project.mode === 'sp' ? spKeyName(need) : GATE_MP_KEYS.filter(k => need & k[1]).map(k => k[W.cars?.on ? 3 : 2].split(' / ')[0] || k[0]).join(' + '));
function lookAround() {
  const w = W, k = w.walker, list = hotKeys().map(h => ({ keys: keyText(h.need), name: h.name })), seen = new Set();
  if (w.t >= w.spotAt) { w.spotAt = w.t + 0.25; w.spot = w.cars && !w.cars.on && !w.moves?.busy && !w.going && !w.api.busy() && k.mode !== 'climb' ? w.cars.near(k.x, k.y, k.z) : null; }
  if (w.spot && !w.moves?.busy) list.unshift({ keys: 'F', name: t('Entrar: {0}', vehicleName(w.spot.item.model)) });
  w.hot = list.filter(h => { const id = h.keys + h.name; return !seen.has(id) && seen.add(id); }).slice(0, 5);
  w.hotKey = w.hot.map(h => h.keys + h.name).join('|') + (w.cars?.on ? w.cars.on.kind : '');
}

// The actions of a trigger, one after the other (each one waits its own time first)
function run(area, tr) {
  let at = W.t;
  for (const act of tr.actions) { at += (act.wait || 0) / 1000; W.jobs.push({ at, area, act }); }
  W.jobs.sort((a, b) => a.at - b.at);
}
function runJobs() {
  const w = W;
  while (w.jobs.length && w.jobs[0].at <= w.t) { const j = w.jobs.shift(); doAct(j.area, j.act); }
}
// An action with its price and its words (Singleplayer): false when he cannot pay it
function doAct(area, a) {
  const w = W, sp = app.project.mode === 'sp';
  if (sp && !w.hud.pay(a.price | 0)) { w.api.say(onScreen('Dinheiro insuficiente'), 'text', 3); return false; }
  act(area, a);
  if (W === w && sp && a.text && a.type !== 'message') w.api.say(wordsOf(area, a.text), a.msgStyle === 'box' ? 'box' : 'text', 4);
  return true;
}
// (on foot the speed is 0 in Singleplayer)
const wordsOf = (area, s) => String(s || '').replace(/\{speed\}/g, String(Math.round(W.walker.speed * 3.6 * (W.cars.on || app.project.mode !== 'sp' ? 1 : 0)))).replace(/\{area\}/g, area.name).replace(/\{player\}/g, onScreen('Jogador'));
// What the editor can show of an action; the rest goes in a line under the bar
function act(area, a) {
  const w = W, k = w.walker, sp = app.project.mode === 'sp', car = w.cars.on, hud = w.hud;
  const words = (s) => wordsOf(area, s);
  const line = (more = '') => logLine(`${area.name} · ${t(actionName(a.type))}${more ? `: ${more}` : ''}`);
  switch (a.type) {
    case 'message': w.api.say(words(a.text), sp ? (a.msgStyle === 'box' ? 'box' : 'text') : a.gtStyle, sp ? 4 : a.time / 1000); break;
    case 'chat': line(words(a.text)); break;
    case 'teleport': landAt(a.x, a.y, a.z - 1, (a.rot || 0) * D2R); w.doors?.moved(a.interior, sp ? 0 : a.world); line(); break;
    case 'push': {
      // (the speed the scripts give: 15 m/s and 7.5 up on foot, 20 and 5 up in a vehicle)
      const m = areaMiddle(area, anchorOf(area) || area), dx = k.x - m.x, dy = k.y - m.y, l = Math.hypot(dx, dy) || 1;
      if (car) { const d = car.drv; d.vx = dx / l * 20; d.vy = dy / l * 20; d.vz = 5; }
      else { k.mode = 'air'; k.climb = null; k.jumped = true; k.vx = dx / l * 15; k.vy = dy / l * 15; k.vz = 7.5; }
      line();
      break;
    }
    case 'skin': makeBody(a.skin | 0); line(String(a.skin)); break;
    case 'time': setEnvKeep(`${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`, null); line(`${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`); break;
    case 'weather': setEnvKeep(null, a.weather); line(String(a.weather)); break;
    case 'gate': {
      const g = app.project.find(a.target), r = w.routes.get(a.target);
      if (g && isGate(g)) moveGate(g, a.gateOp);
      // an object that moves (by stages): open goes to its last stop, close to its first, toggle to the next (as the export does)
      else if (r && app.project.mode !== 'sp') r.run.op(a.gateOp === 'toggle' ? 'next' : 'goto', a.gateOp === 'open' ? routeStops(r.o, 'mp').length - 1 : 0);
      line(g ? itemName(g.uid) : '');
      break;
    }
    case 'route': { const r = w.routes.get(a.target); if (r) r.run.op(a.routeOp, a.stop | 0); line(r ? itemName(a.target) : ''); break; }
    case 'camera': cameraShot(a); line(); break;
    case 'items': for (const uid of a.items) { hide(uid, 'act', true); if (a.on) { const h = w.hidden.get(uid); if (h) h.base = true; hide(uid, 'act', false); } } line(plural(a.items.length, 'item', 'itens')); break;
    case 'boundsSet': { const b = (app.project.bounds || []).find(x => x.uid === a.bound); if (b) w.bounds = b; line(b?.name || ''); break; }
    case 'boundsClear': w.bounds = null; line(); break;
    case 'wanted': hud.wanted(a.wantedOp, a.stars | 0); line(`${a.wantedOp === 'add' ? '+' : a.wantedOp === 'sub' ? '-' : ''}${a.stars}`); break;
    case 'health': hud.heal(a.heal | 0); line(a.heal ? `+${a.heal}` : ''); break;
    case 'money': hud.money += a.amount | 0; line(String(a.amount)); break;
    case 'armour': hud.setArmour(a.amount | 0); line(String(a.amount)); break;
    case 'weapon': hud.give(a.weapon | 0, a.ammo | 0); line(t(weaponName(a.weapon | 0)) || ''); break;
    case 'ammo': for (const id of hud.guns.keys()) if (id >= 16) hud.guns.set(id, 9999); line(); break;
    case 'disarm': hud.gun = 0; line(); break;
    case 'proof': hud.proof = !!a.on; line(t(a.on ? 'Ligado' : 'Desligado')); break;
    case 'explosion': { const p = car ? car.drv : k; line(); if (car) w.live.carFx.blowUp(car); else { w.live.carFx.blast(p.x, p.y, p.z + 1); hurt(1000); } break; }
    case 'sound': playSound(a.sound | 0, false); line(String(a.sound)); break;
    case 'audio': playLink(a); line(a.url); break;
    case 'audioStop': if (w.audio) w.audio.pause(); w.audio = null; line(); break;
    case 'vehicle': giveCar(a.model | 0); line(vehicleName(a.model | 0)); break;
    case 'repair': if (car) w.live.carFx.repair(car); line(car ? '' : t('só num veículo')); break;
    case 'flip': if (car) { const d = car.drv; if (d.m[8] < 0.7) d.place(d.x, d.y, d.z + 0.3, d.yaw); } line(car ? '' : t('só num veículo')); break;
    case 'nitro': if (car) w.cars.addNitro(car.uid); line(car ? '' : t('só num veículo')); break;
    case 'speed': w.cars.limit(a.speed | 0); line(`${a.speed} km/h`); break;
    default: line(); break;
  }
}
// A vehicle with him in it, where he is; the one he was in is gone (or back at its place, when the project has it)
async function giveCar(model) {
  const w = W, k = w.walker, at = w.cars.on ? { x: k.x, y: k.y, z: w.cars.on.drv.low } : { x: k.x, y: k.y, z: k.z }, heading = k.heading;
  if (w.cars.on) { w.cars.drop(); w.walker.place(at.x, at.y, at.z, heading); w.anim = ''; w.cam.ride(null); }
  const rec = await w.cars.give(model, at.x, at.y, at.z, heading);
  if (rec && W === w) await enterCar(rec);
}
// The music or the radio of a link (Multiplayer): with a distance, only heard from near where it started
function playLink(a) {
  const w = W, k = w.walker;
  w.audio?.pause();
  const p = w.audio = new Audio(a.url);
  p.volume = 0.8;
  w.audioAt = a.dist > 0 ? { x: k.x, y: k.y, z: k.z, dist: a.dist } : null;
  p.play().catch(() => { if (W === w && w.audio === p) logLine(t('Não deu para tocar este link: {0}', a.url)); });
}
// What lasts until he leaves the area (its camera, its world bounds, its top speed, no damage)
function endLasting(area) {
  const w = W;
  for (const tr of area.triggers) for (const a of tr.actions) if (endsOnLeave(tr, a)) {
    if (a.type === 'speed') w.cars.limit(0);
    else if (a.type === 'proof' && a.on) w.hud.proof = false;
  }
  if (w.camShot?.area === area.uid && w.camShot.untilLeave) w.camShot = null;
  for (const tr of area.triggers) for (const a of tr.actions) if (a.type === 'boundsSet' && endsOnLeave(tr, a) && w.bounds?.uid === a.bound) w.bounds = null;
}
function setEnvKeep(time, weather) {
  if (!W.view) W.view = { time: $('#viewTime')?.value, weather: $('#viewWeather')?.value };
  setView(time, weather);
}
function cameraShot(a) {
  const w = W, cams = app.project.cameras || {}, shot = (cams.shots || []).find(c => c.id === a.cam), path = (cams.paths || []).find(c => c.id === a.cam);
  let s;
  if (shot) s = { pos: shot.pos, look: shot.look };
  else if (path?.keys?.length) {
    const first = path.keys[0], last = path.keys[path.keys.length - 1];
    s = { pos: first.pos, look: first.look, pos2: last.pos, look2: last.look, path: true };
    // (the last point stays for the time of the action, as in both games)
    s.way = Math.max(1, path.keys.slice(1).reduce((n, kk) => n + (kk.time | 0), 0)) / 1000;
  } else s = { pos: { x: a.x, y: a.y, z: a.z }, look: { x: a.lx, y: a.ly, z: a.lz } };
  // (until he leaves the area: only of an area he is in. The one of a pickup, of a step or of the way out of the area gives the camera back after its time)
  const area = (app.project.areas || []).find(ar => ar.triggers.some(tr => tr.actions.includes(a)))?.uid || null;
  w.camShot = { ...s, from: w.t, until: w.t + (s.way || 0) + a.time / 1000, untilLeave: !!a.untilLeave && !!area && !!w.areas.get(area)?.inside, area };
}
// The world bounds of the Multiplayer (SetPlayerWorldBounds): he does not go out of the rectangle
function startBounds() {
  if (app.project.mode === 'sp') return;
  const b = (app.project.bounds || []).find(x => x.onSpawn);
  if (b) W.bounds = b;
}
function keepBounds() {
  const b = W.bounds, k = W.walker;
  if (!b || app.project.mode === 'sp') return;
  const x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, y0 = b.y - b.sy / 2, y1 = b.y + b.sy / 2;
  if (k.x < x0) k.x = x0; else if (k.x > x1) k.x = x1;
  if (k.y < y0) k.y = y0; else if (k.y > y1) k.y = y1;
  const d = W.cars?.on?.drv;
  if (d && (d.x !== k.x || d.y !== k.y)) { d.x = k.x; d.y = k.y; d.vx = d.vy = 0; }
}
const TOLD = 60;
function keepWords(w, text) { w.told.push({ text, at: w.t }); if (w.told.length > TOLD) w.told.shift(); }
function logLine(text) {
  keepWords(W, text);
  W.log.push({ text, until: W.t + 6 });
  if (W.log.length > 5) W.log.shift();
  renderLog();
}

// ---------------------------------------------------------------------------  gates and moving objects
// A gate opens (open, close, toggle, or by its key: open, wait and close as the game does)
function moveGate(o, op) {
  const w = W, g = o.gate;
  let s = w.gates.get(o.uid);
  if (!s) w.gates.set(o.uid, s = { t: 0, to: 0, holdUntil: 0, auto: false });
  if (op === 'close') { s.to = 0; s.auto = false; }
  else if (op === 'toggle') { s.to = s.to > 0.5 ? 0 : 1; s.auto = false; }
  else if (op === 'key') { if (s.to === 1 && s.t === 1) return; s.to = 1; s.auto = true; }
  else { s.to = 1; s.auto = false; }
  s.speed = 1000 / Math.max(100, g.time);
  s.close = g.closeDelay / 1000;
}
function tickGates(dt) {
  const w = W, ed = app.editor, k = w.walker;
  let any = false;
  for (const [uid, s] of w.gates) {
    const o = app.project.find(uid), node = ed.nodes.get(uid);
    if (!o?.gate || !node) continue;
    if (s.t !== s.to) {
      s.t = s.to > s.t ? Math.min(s.to, s.t + dt * s.speed) : Math.max(s.to, s.t - dt * s.speed);
      if (s.t === 1 && s.auto) s.holdUntil = w.t + s.close;
    } else if (s.auto && s.t === 1 && w.t >= s.holdUntil) { s.to = 0; s.auto = false; }
    if (s.t !== s.at) any = true;
    // (the sound of the gates of the game: one that repeats while it moves and one at the end)
    const moves = s.t !== s.to, near = Math.hypot(o.x - k.x, o.y - k.y, o.z - k.z) < HEAR;
    if (o.gate.sound && moves && !s.snd && near) s.snd = playSound(SND_GATE, true);
    if (s.snd && (!moves || !near)) { stopSound(s.snd); s.snd = null; if (!moves && near) playSound(SND_GATE_END, false); }
    s.at = s.t;
    const p = gatePose(o, s.t);
    node.position.set(p.x, p.y, p.z);
    node.quaternion.setFromEuler(new THREE.Euler(p.rx * D2R, p.ry * D2R, p.rz * D2R, 'ZXY'));
    node.updateMatrixWorld(true);
  }
  if (any) ed.updateAttachedChildren();
}
// The objects that move: each one follows its route as in the game (an old movement of two points too: once when the map loads in the
// Multiplayer, there and back in the Singleplayer), its group with it; the actions start, stop and send them
function startMoves() {
  const mode = app.project.mode;
  for (const o of app.project.objects) {
    if (!o.move || o.gate || o.attach || !app.editor.nodes.has(o.uid)) continue;
    const members = groupOffsets(app.project, o);
    W.routes.set(o.uid, { o, run: new RouteRunner(o, mode), members, was: true });
    W.moved.add(o.uid);
    for (const m of members) W.moved.add(m.uid);
  }
}
function tickRoutes(dt) {
  let any = false;
  for (const r of W.routes.values()) {
    r.run.tick(dt);
    const now = r.run.moving;
    if (!now && !r.was) continue;                                    // (still: where the last frame put it)
    previewPose(r.o, r.run.pose(), r.members, true);
    r.was = now;
    any = true;
  }
  if (any) app.editor.updateAttachedChildren();
}

// ---------------------------------------------------------------------------  the name of the zone (Singleplayer)
function zoneName() {
  const w = W, k = w.walker, zones = zonesNow();
  if (!zones.length) return;
  const e = navAt(zones, k.x, k.y, k.z);
  const label = e ? String(e.label).toUpperCase() : '';
  if (label === w.zoneLabel) return;
  w.zoneLabel = label;
  if (!label) return;
  const lang = GAME_LANGS.includes(getLanguage()) ? getLanguage() : 'en';
  const name = nameOf(zonesBaseNow(), projectZones(), label, lang);
  if (name) w.zone = { name, from: w.t };
}

// ---------------------------------------------------------------------------  the screen: the zone, the texts of the areas
// The styles of the texts as the game puts them (positions in the 640 x 448 of SA-MP)
const GT = {
  0: { x: 320, y: 214, font: 3, lx: 1.3, ly: 3.6, color: 0xE1E1E1FF, align: 2, outline: 2 },
  1: { x: 608, y: 344, font: 0, lx: 1.1, ly: 2.4, color: 0xACCBF1FF, align: 3, outline: 2 },
  2: { x: 320, y: 172, font: 0, lx: 1.6, ly: 4.2, color: 0xE1E1E1FF, align: 2, outline: 2 },
  3: { x: 320, y: 318, font: 2, lx: 0.6, ly: 2.2, color: 0xE1E1E1FF, align: 2, outline: 2 },
  4: { x: 320, y: 280, font: 2, lx: 0.6, ly: 2.2, color: 0xE1E1E1FF, align: 2, outline: 2 },
  5: { x: 320, y: 214, font: 2, lx: 0.6, ly: 2.2, color: 0xE1E1E1FF, align: 2, outline: 2 },
  6: { x: 320, y: 60, font: 3, lx: 1.0, ly: 3.0, color: 0xE1E1E1FF, align: 2, outline: 2 },
  text: { x: 320, y: 370, font: 1, lx: 0.58, ly: 1.4, color: 0xE1E1E1FF, align: 2, outline: 1 },
  // the time left of a step of a sequence (as the Multiplayer script draws it)
  clock: { x: 608, y: 104, font: 3, lx: 0.55, ly: 2.2, color: 0xE1E1E1FF, align: 3, outline: 2 },
  box: { x: 30, y: 28, font: 1, lx: 0.46, ly: 1.2, color: 0xE1E1E1FF, align: 1, outline: 0, box: true },
  race: { x: 608, y: 146, font: 2, lx: 0.26, ly: 1.3, color: 0xE1E1E1FF, align: 3, outline: 1 },
  speed: { x: 608, y: 426, font: 2, lx: 0.26, ly: 1.3, color: 0xE1E1E1FF, align: 3, outline: 1 },
  car: { x: 608, y: 344, font: 2, lx: 1, ly: 3, color: 0x36682CFF, align: 3, outline: 2 },
};
const ZONE = { x: 608, y: 385.8, font: 0, lx: 1.2, ly: 3.8, color: 0xACCBF1FF, align: 3, outline: 2 };
// The names of a zone and of a vehicle come and go in this time (s): how much of them is seen
const NAME = { come: 1, stay: 3, go: 1 };
const nameSeen = (from) => { const u = W.t - from, end = NAME.come + NAME.stay + NAME.go; return u < 0 || u > end ? 0 : Math.min(1, u / NAME.come, (end - u) / NAME.go); };
function draw() {
  const w = W, ctx = w.ctx;
  if (!ctx) return;
  w.msgs = w.msgs.filter(m => m.until > w.t);
  const zone = w.zone ? nameSeen(w.zone.from) : 0, carSeen = w.cars?.on && w.carName ? nameSeen(w.carName.from) : 0, clock = seqWalkClock();
  const race = w.race?.text() || '', speed = w.cars?.on && walkOpt('walkSpeed') ? `${Math.round(w.cars.on.drv.speed * 3.6)} km/h` : '', car = carSeen ? w.carName.text : '', menu = w.items?.menu ? w.items.version : '';
  const key = `${w.hud?.key()}#${race}#${speed}#${car}#${menu}#${w.msgs.map(m => m.text + m.style).join('|')}#${zone ? w.zone.name + Math.round(zone * 20) : ''}#${Math.round(carSeen * 20)}#${clock}#${w.drawn === '' ? Math.random() : ''}`;
  if (key === w.drawn) return;
  w.drawn = key;
  const cvs = w.screen;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cvs.width, cvs.height);
  w.scr.begin(ctx);
  const put = (s, text, alpha = 1) => {
    const a = Math.round(255 * alpha);
    drawTextDraw(ctx, {
      text, x: s.x, y: s.y, font: s.font, letterSizeX: s.lx, letterSizeY: s.ly, color: ((s.color >>> 8) << 8 | a) >>> 0, align: s.align,
      outline: s.outline, proportional: 1, backgroundColor: a, textSizeX: s.box ? 230 : 640, textSizeY: 640, useBox: !!s.box, boxColor: (0x000000 << 8 | Math.round(0xB4 * alpha)) >>> 0,
    });
  };
  w.hud?.draw(ctx, !!clock);
  if (race) put(GT.race, race);
  if (speed) put(GT.speed, speed);
  if (car) put(GT.car, car, carSeen);
  w.items?.drawMenu(ctx);
  for (const m of w.msgs) put(GT[m.style] || GT[3], m.text);
  if (clock) put(GT.clock, clock);
  if (zone) put(ZONE, w.zone.name, zone);
}

// ---------------------------------------------------------------------------  the layer over the map (the mouse) and the bar
function buildLayer() {
  const map = $('#viewport');
  const layer = document.createElement('div');
  layer.className = 'walk-layer';
  layer.setAttribute('translate', 'no');
  const log = document.createElement('div');
  log.className = 'walk-log';
  const dark = document.createElement('div');
  dark.className = 'walk-dark';                       // (the dark screen of the entrances)
  layer.append(dark);
  map.append(layer);
  const w = W, scr = w.scr = new WalkScreen(layer, () => { w.drawn = ''; w.hud?.resized(); if (w.bar && w.bar.clientWidth !== w.barWide) { w.barHtml = ''; renderBar(); } }), screen = scr.canvas('walk-screen');
  layer.append(log);
  map.classList.add('walking');                      // (the sign of the place gives way: the name of the zone is in the corner, as in the game)
  Object.assign(W, { layer, dark, screen, ctx: screen.getContext('2d'), logEl: log, drawn: '' });
  layer.addEventListener('contextmenu', (e) => e.preventDefault());
  const mouse = w.mouse = new WalkMouse(layer, () => { if (W === w) { w.drag = null; w.keys.mouse(0); renderBar(); } });
  // (the buttons of the mouse are keys of the scripts too, and the ones of the game with the mouse held)
  let taking = false;                                // (the click that takes the mouse is no shot, not even when the hand moves with it)
  const buttons = (e) => { if (taking && e.buttons) return; taking = false; if (W && !W.tools.free) press(() => W.keys.mouse(e.buttons)); };
  layer.addEventListener('pointerdown', (e) => {
    if (!W) return;
    e.preventDefault();
    W.handAt = performance.now(); mouse.quiet = false;
    if (W.tools.panel) W.tools.show('');
    if (mouse.wanted && !mouse.held) { taking = true; mouse.grab(); return; }
    buttons(e);
    if (!W || mouse.held) return;
    W.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    try { layer.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
    layer.classList.add('looking');
  });
  const end = (e) => { if (!e.buttons) taking = false; if (W && !taking) W.keys.mouse(e.type === 'pointercancel' ? 0 : e.buttons); if (W?.drag?.id === e.pointerId) { W.drag = null; layer.classList.remove('looking'); } };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);
  layer.addEventListener('pointermove', (e) => {
    buttons(e);                                      // (another button with one already held comes as a move)
    const w = W, by = w && mouse.move(e);
    if (by) { lookBy(by[0], by[1], 0.0025); return; }
    if (!w?.drag) return;
    const dx = e.clientX - w.drag.x, dy = e.clientY - w.drag.y;
    w.drag.x = e.clientX; w.drag.y = e.clientY;
    lookBy(dx, dy, 0.0045);
  });
  layer.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (W && !W.tools.freeWheel(e.deltaY, mouse.held || !!W.drag) && !W.fight?.wheel(e.deltaY > 0)) W.cam.wheel(e.deltaY < 0);
  }, { passive: false });
}
// The view turned by the mouse (px), k rad for each of them. Turned over in the options: down with the mouse looks up
function lookBy(dx, dy, k) {
  const y = walkOpt('walkFlipY', false) ? -dy : dy;
  if (!W.tools.freeMove(dx, y)) W.cam.turn(dx * k, y * k, W.t);
}
function renderLog() {
  const w = W;
  if (!w?.logEl) return;
  w.log = w.log.filter(l => l.until > w.t);
  w.logEl.innerHTML = w.log.map(l => `<div>${esc(l.text)}</div>`).join('');
  clearTimeout(w.logTimer);
  if (w.log.length) w.logTimer = setTimeout(renderLog, 1000);
}

const keysHelp = () => {
  const kind = W?.cars?.on?.kind, held = !!W?.mouse?.held, mouse = t(held ? 'Mouse' : 'Arrastar o mouse');
  if (W?.tools?.free) return [
    ['W A S D', t('Voar')], ['E Q', t('Subir e descer')], ['Shift', t('Mais rápido')], ['Alt', t('Devagar')], [mouse, t('Olhar')], [showKey(keysOf('test.free')[0] || ''), t('O jogador aparece aqui')], ...escHelp(held),
  ];
  return [...gameKeys(kind, mouse), ...escHelp(held)];
};
// With the mouse held Esc gives it back; else a click on the game takes it. Only the button of the bar ends the test
const escHelp = (held) => (!W?.mouse?.wanted ? [] : [held ? ['Esc', t('Soltar o mouse')] : [t('Clique'), t('Prender o mouse no jogo')]]);
// What the buttons of an armed vehicle do (ui/walkCarGuns.js)
const DOES = { shell: 'Atirar', boat: 'Atirar', guns: 'Atirar', water: 'Jato de água', rockets: 'Foguetes', flare: 'Sinalizador' };
const gunKeys = () => {
  const c = W?.cars?.on, a = c && c.seat === 0 && armed(c.item.model);
  return !a ? [] : [...(a.first ? [[W.mouse?.held ? t('Botão esquerdo') : 'Alt', t(DOES[a.first])]] : []), ...(a.second ? [['Ctrl', t(DOES[a.second])]] : []), ...(a.lock ? [[t('Espaço'), t('Mirar em um veículo')]] : [])];
};
const partKeys = () => {
  const c = W?.cars?.on, id = c && c.seat === 0 ? c.item.model : 0;
  return [...(hasArm(id) ? [['Num 8 Num 2', t(id === 520 ? 'Voar e pairar' : 'Mover a peça do veículo')]] : []), ...(hasGear(id) ? [['2', t('Trem de pouso')]] : [])];
};
const gameKeys = (kind, mouse) => {
  if (kind === 'heli' || kind === 'plane') return [
    ...gunKeys(),
    ['W S', t(kind === 'heli' ? 'Subir e descer' : 'Acelerar e frear')], ['A D', t('Inclinar')], ['↑ ↓', t(kind === 'heli' ? 'Ir para frente e para trás' : 'Descer e subir')], ['Q E', t('Leme')], ...partKeys(),
    ['F', t('Sair do veículo')], ['V', t('Trocar de câmera')], [mouse, t('Olhar')],
  ];
  if (kind) return [
    ...gunKeys(), ['W S', t('Acelerar e frear')], ['A D', t('Virar')], ...(kind === 'boat' ? [] : [[t('Espaço'), t('Freio de mão')]]), ['H', t('Buzina')], ...partKeys(), ['F', t('Sair do veículo')], ['V', t('Trocar de câmera')], ['Q E', t('Olhar para os lados')], [mouse, t('Olhar')],
  ];
  const gun = W?.fight?.arms.fires, more = (W?.hud?.guns.size || 0) > 0;
  return [
    ['W A S D', t('Caminhar')], [t('Espaço'), t('Correr')], ['Shift', t('Pular e escalar')], ['Alt', t('Devagar')], ['C', t('Agachar')], ['V', t('Trocar de câmera')], [mouse, t('Olhar')],
    [W?.mouse?.held ? t('Botão esquerdo') : 'Ctrl', t(gun ? 'Atirar' : 'Bater')], ...(gun && !W.fight.arms.gun.thrown ? [[t('Botão direito'), t('Mirar')]] : []), ...(more ? [['Q E', t('Trocar de arma')]] : []),
  ];
};
function buildBar() {
  const bar = addMapBar(document.createElement('div'));
  bar.className = 'gm-mapbar walk-bar';
  bar.setAttribute('role', 'status');
  const body = document.createElement('div'), opts = document.createElement('div');
  body.className = 'walk-body'; opts.className = 'walk-opts-box'; opts.hidden = true;
  bar.append(body, opts);
  Object.assign(W, { bar, barBody: body, optsBox: opts });
  bar.addEventListener('pointerdown', () => { if (W) { W.handAt = performance.now(); W.mouse.quiet = false; W.mouse.release(); } });      // (the game does not take the mouse while the bar is used)
  bar.addEventListener('input', (e) => W?.tools.input(e));
  bar.addEventListener('submit', (e) => W?.tools.submit(e));
  bar.addEventListener('change', (e) => { if (!W || W.tools.change(e)) return; if (seqWalkInput(e) || W?.race?.input(e)) renderBar(); e.target.blur?.(); });
  bar.addEventListener('click', (e) => {
    e.target.closest('button')?.blur();                 // (Space and Enter are keys of the game, not another click)
    if (W && !W.doors && !e.target.closest('[data-walk="stop"]')) return;      // (the test is still being made: it can only be left)
    if (W?.tools.click(e)) return;
    if (seqWalkInput(e) || W?.race?.input(e)) { if (W) renderBar(); return; }
    const act = e.target.closest('[data-walk]')?.dataset.walk;
    if (act === 'stop') stopWalk();
    else if (act === 'panel') W.tools.toggle(e.target.closest('[data-panel]').dataset.panel);
    else if (act === 'free') { W.tools.toggleFree(); W.mouse.grab(); }
    else if (act === 'car') W.tools.pickCar();
    else if (act === 'media') openMedia();
    else if (act === 'full') W.scr.toggleFull().then(() => renderBar());
    else if (act === 'skin') pickSkin();
    else if (act === 'fold') { store.set('walkFold', !store.get('walkFold', false)); W.tools.show(''); W.scr.fit(); }
    else if (act === 'screen' && W?.hud) { W.hud.show(!W.hud.on); W.drawn = ''; W.layer.classList.toggle('no-screen', !W.hud.on); renderBar(); }
    else if (act === 'record' && W) { W.recording = !W.recording; if (W.recording) W.path.length = 0; renderBar(); }
  });
  renderBar();
}
// Another skin for who walks, from the gallery (the map waits meanwhile): he goes on from where he is
function pickSkin() {
  const w = W;
  onBlur(); w.mouse.release();
  openSkinPicker({ currentSkin: w.skin, onSelect: (id) => { if (W === w) { makeBody(id); w.opts.onSkin?.(id); w.mouse.grab(); } } });
}
function renderBar() {
  const w = W;
  if (!w?.bar) return;
  const hot = w.hot.map(h => `<span class="walk-key hot"><kbd>${esc(h.keys)}</kbd> ${esc(h.name)}</span>`).join('');
  const keys = hot + keysHelp().map(([k, v]) => `<span class="walk-key"><kbd>${esc(k)}</kbd> ${esc(v)}</span>`).join('');
  const rec = w.recording ? t('Parar de gravar') : t('Gravar o caminho');
  const found = (w.issues.length ? `<button type="button" class="btn small walk-found${w.tools?.panel === 'issues' ? ' on' : ''}" data-walk="panel" data-panel="issues" title="${esc(t('Mostra a lista dos problemas, com o lugar e o item de cada um'))}"><svg><use href="#i-diagnosis"/></svg>${esc(plural(w.issues.length, 'problema achado', 'problemas achados'))}</button>` : '')
    + (w.recording ? `<span class="walk-rec">${esc(plural(w.path.length, 'ponto gravado', 'pontos gravados'))}</span>` : '');
  const small = !!store.get('walkFold', false), fold = `<button type="button" class="btn small walk-fold" data-walk="fold" aria-expanded="${!small}" title="${esc(t(small ? 'Mostrar a barra inteira' : 'Recolher a barra, para ver a tela inteira'))}" aria-label="${esc(t(small ? 'Mostrar a barra inteira' : 'Recolher a barra, para ver a tela inteira'))}"><svg><use href="#i-chevron"/></svg></button>`;
  const wide = w.scr.full, free = !!w.tools?.free, panel = w.tools?.panel;
  // (a button of the bar: what it does, its icon, its name, what it says about itself, whether it is on)
  const btn = (act, icon, name, title, on = false, more = '') => `<button type="button" class="btn small${on ? ' on' : ''}" data-walk="${act}"${more} aria-pressed="${on}" title="${esc(title)}"><svg><use href="#i-${icon}"/></svg>${esc(name)}</button>`;
  const open = (name, icon, text, title) => btn('panel', icon, text, title, panel === name, ` data-panel="${name}"`), key = (id) => (keysOf(id)[0] ? ` (${showKey(keysOf(id)[0])})` : '');
  const group = (...buttons) => `<span class="walk-group" role="group">${buttons.join('')}</span>`;
  // Together, what is about the same thing: the player, where he is, the world, what is kept of the test, how the test is seen
  const groups = [
    group(btn('skin', 'user', t('Trocar skin'), t('Escolher outra skin para quem anda no teste')),
      open('gear', 'actor', t('Armas e vida'), t('Armas, vida, colete, conserto do veículo e velocidade do teste')),
      btn('car', 'car', t('Veículo'), t('Escolhe um veículo temporário e já põe o jogador dirigindo'), !!w.tools?.temp)),
    group(open('go', 'pin', t('Ir para'), t('Leva o jogador para um lugar do mapa, um interior, um ponto de referência ou uma coordenada')),
      btn('free', 'globe', t('Câmera livre'), t('A câmera voa como no editor; ao sair, o jogador aparece onde ela está') + key('test.free'), free),
      open('world', 'weather', t('Clima e hora'), t('Muda a hora e o clima do jogo durante o teste'))),
    group(btn('media', 'camera', t('Foto e vídeo'), t('Foto grande e vídeo do teste, da câmera livre ou de uma volta') + key('media.photo')),
      `<button type="button" class="btn small${w.recording ? ' active' : ''}" data-walk="record" title="${esc(t('Guarda o caminho andado para criar a rota de um NPC ou os pontos de uma corrida ao sair'))}"><svg><use href="#i-${w.recording ? 'stop' : 'path'}"/></svg>${esc(rec)}</button>`),
    group(btn('screen', 'eye', t('HUD do jogo'), t('Mostra ou esconde o HUD do jogo: vida, dinheiro, radar e TextDraws'), w.hud?.on !== false),
      open('options', 'sliders', t('Opções'), t('God mode, velocímetro, resolução da tela do jogo, mouse e o que aparece no teste')),
      btn('full', 'expand', t('Tela cheia'), t('Usa o monitor inteiro para o teste') + key('test.full'), wide)),
  ].join('');
  const exit = `<button type="button" class="btn small primary" data-walk="stop"><svg><use href="#i-x"/></svg>${esc(t('Sair'))}</button>`, out = (more = '') => `<span class="walk-out">${more}${fold}${exit}</span>`;
  const title = `<b class="walk-title">${esc(t('Testar no editor'))}</b>`, now = (w.status ? `<span class="walk-status">${esc(w.status)}</span>` : '') + found;
  // (folded: the keys of the project that work here and the way out; else the buttons, and below them what is going on and the keys)
  const html = small ? `<div class="walk-row">${title}${now}<span class="walk-keys">${hot}</span>${out(free ? btn('free', 'globe', t('Sair da câmera livre'), '', true) : '')}</div>`
    : `<div class="walk-row">${title}<span class="walk-acts">${groups}</span>${out()}</div><div class="walk-row walk-under">${now}${w.race?.bar() || ''}${seqWalkBar()}<span class="walk-keys">${keys}</span></div>`;
  if (w.barHtml === html) return;
  w.barHtml = html; w.barBody.innerHTML = html;
  // (the line of the keys keeps the height of its longest text: the screen of the game does not change its size at each change of them)
  const under = w.barBody.querySelector('.walk-under'), across = w.bar.clientWidth;
  if (under) { if (w.barWide !== across) { w.barWide = across; w.underH = 0; } w.underH = Math.max(w.underH || 0, under.offsetHeight); under.style.minHeight = `${w.underH}px`; }
  w.tools?.place();
}
function setStatus(text) {
  const w = W;
  if (!w) return;
  const rec = w.recording ? w.path.length : -1, seq = seqWalkBar() + (w.race?.bar() || '') + w.hotKey;
  if (w.status === text && w.lastIssues === w.issues.length && w.lastRec === rec && w.lastSeq === seq) return;
  w.status = text; w.lastIssues = w.issues.length; w.lastRec = rec; w.lastSeq = seq;
  renderBar();
}

// ---------------------------------------------------------------------------  keys
// Every key while he walks (none reaches the editor: ui/editorLock.js)
function onKey(e) {
  const w = W;
  if (!w) return;
  if (e.isTrusted && e.type === 'keydown') w.handAt = performance.now();
  if (mediaKey(e)) return;
  if (e.type === 'keyup') { w.tools.freeKey(e); w.keys.delete(e.code); return; }
  // (Esc gives the mouse back or closes the panel: the test ends only with its button, never with a key pressed by accident)
  if (e.key === 'Escape') {
    if (e.repeat || w.mouse.justFreed) return;
    if (w.mouse.held) w.mouse.release(); else if (w.tools.panel) w.tools.show('');
    return;
  }
  if (e.repeat) return;
  if (!w.doors) { w.keys.add(e.code, e.keyCode); return; }      // (the test is still being made: a key held counts from then on)
  if (!keyTaken(e)) {
    if (keyIs('test.free', e)) { w.tools.toggleFree(); return; }
    if (keyIs('test.full', e)) { w.scr.toggleFull().then(() => renderBar()); return; }
    if (keyIs('media.photo', e)) { quickPhoto(); return; }
  }
  if (w.tools.free) { w.tools.freeKey(e); return; }
  press(() => w.keys.add(e.code, e.keyCode));
  if (W !== w || w.items?.key(e.code)) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') w.jump = true;
  if (e.code === 'KeyV') w.cam.next();
  if (e.code === 'KeyC') w.fight?.crouch();
  if (e.code === 'KeyH' && w.cars?.on) w.npcs?.horn();
  if (!w.cars?.on && (e.code === 'KeyQ' || e.code === 'KeyE')) w.fight?.change(e.code === 'KeyE' ? 1 : -1);
  if ((e.code === 'KeyF' || e.code === 'Enter') && w.fight?.special()) return;
  if (e.code === 'KeyF' || e.code === 'Enter') { if (!useCar(0)) w.drop = true; }
  else if (e.code === 'KeyG' && app.project.mode !== 'sp' && !w.cars?.on) useCar(1);
}
// For the control by AI (ai/playTest.js): a key goes down or up as if it were pressed, the buttons of the mouse too (Mouse0, Mouse2); another skin
export function walkKey(code, down) {
  if (!W) return;
  if (/^Mouse\d$/.test(code)) { if (code === 'Mouse0' && W.fight) W.fight.clicked = down; if (down !== W.keys.has(code)) press(() => { if (down) W.keys.add(code); else W.keys.delete(code); }); return; }
  onKey({ type: down ? 'keydown' : 'keyup', code, key: code.replace(/^(Key|Digit)/, ''), keyCode: 0, repeat: false });
}
export const walkSkin = async (id) => { const w = W; await makeBody(id); if (W === w && w.skin === id) w.opts.onSkin?.(id); return W === w && w.skin === id; };
// A key or a button that goes down (change: puts it among the held ones). Multiplayer: what is asked for is all the keys of the script held and not all
// of them before (OnPlayerKeyStateChange); Singleplayer looks at the ones held at each frame
function press(change) {
  const w = W, car = !!w.cars?.on, before = w.keys.mask(car);
  change();
  if (app.project.mode === 'sp' || !w.gateList) return;
  const now = w.keys.mask(car);
  if (now !== before) for (const h of hotKeys()) if (pressedNow(h.need, now, before)) h.go();
}
function keyTaken(e) {
  const sp = app.project.mode === 'sp', one = new WalkKeys();
  one.add(e.code, e.keyCode);
  const mask = one.mask(!!W.cars?.on);
  return hotKeys().some(h => (sp ? one.held(h.need) : (h.need & mask) !== 0));
}
function onBlur() { if (W) { W.keys.clear(); W.drag = null; if (W.tools.free) app.vp.fly.keys.clear(); if (W.mouse.soft) W.mouse.release(); } }

// ---------------------------------------------------------------------------  the list after the test
function showReport(w) {
  const issues = w.issues, path = w.path.length > 1 ? w.path : null;
  if (!issues.length && !path) { toast(t('Testar no editor: nenhum problema no caminho andado'), 'ok', 4000); return; }
  const bar = report = addMapBar(document.createElement('div'));
  bar.className = 'gm-mapbar walk-report';
  const mp = app.project.mode !== 'sp', npcOk = mp && isOmpNpc({ npc: {} }, app.project);
  const render = () => {
    const rows = issues.map((i, n) => issueRow(i, n, false)).join('');
    bar.innerHTML = `<div class="walk-report-head"><b>${esc(issues.length ? plural(issues.length, 'problema no caminho', 'problemas no caminho') : t('Nenhum problema no caminho'))}</b>`
      + `<button type="button" class="btn icon small" data-act="close" aria-label="${esc(t('Fechar'))}" title="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></div>`
      + (rows ? `<ol class="walk-issues">${rows}</ol>` : '')
      + (path ? `<div class="walk-path"><span>${esc(plural(path.length, 'ponto gravado', 'pontos gravados'))}</span>`
        + (npcOk ? `<button type="button" class="btn small" data-act="npc"><svg><use href="#i-plus"/></svg>${esc(t('Criar um NPC com esta rota'))}</button>` : '')
        + `<button type="button" class="btn small" data-act="race"><svg><use href="#i-plus"/></svg>${esc(t('Criar uma corrida com estes pontos'))}</button></div>` : '');
  };
  render();
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.issue) goTo(issues[+b.dataset.n], b.dataset.issue === 'seeItem');
    else if (b.dataset.act === 'close') closeReport();
    else if (b.dataset.act === 'npc') { makeNpc(path); b.disabled = true; }
    else if (b.dataset.act === 'race') { makeRacePoints(path); b.disabled = true; }
  });
  bar.dataset.lang = getLanguage();
  report.render = render;
}
function closeReport() { report?.remove(); report = null; hideMark(); }

// The camera at a place of the list (item: at the item of it), with a ring there for a few seconds
function goTo(i, item) {
  const at = item && issueSpot(i) || { x: i.x, y: i.y, z: i.z + 1, low: i.z, size: 3 }, size = Math.max(3, at.size);
  app.editor.focusBox(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(at.x, at.y, at.z), new THREE.Vector3(size, size, size)));
  showMark(at.x, at.y, at.low);
  if (i.uid && app.project.find(i.uid)) app.editor.select?.([i.uid]);
}

// The way walked as the route of a NPC of open.mp: a person at its first point that walks it (as fast as he went)
function makeNpc(path) {
  const pts = simplify(path, 0.5, 12);
  const pace = path.reduce((s, p) => s + p.pace, 0) / path.length;
  const moveType = pace < (LIMITS.walk + LIMITS.run) / 2 ? 'walk' : pace < (LIMITS.run + LIMITS.sprint) / 2 ? 'jog' : 'sprint';
  const used = new Set((app.project.actors || []).map(a => a.npc?.name).filter(Boolean));
  const first = pts[0], next = pts[1] || first;
  const rz = Math.atan2(-(next.x - first.x), next.y - first.y) / D2R;
  const npc = { ...newNpc({ comment: 'NPC' }, used), mode: 'path', moveType, loop: 'pingpong', points: pts.map(p => ({ x: r3(p.x), y: r3(p.y), z: r3(p.z + 1), stop: 0.2, acts: [] })) };
  const made = app.project.add('actors', { skin: lastSkin, x: r3(first.x), y: r3(first.y), z: r3(first.z + 1), rz: r3((rz + 360) % 360), npc, comment: npc.name }, t('Criar NPC pelo caminho andado'));
  app.editor.syncAll();
  if (made) { app.editor.select?.([made.uid]); toast(t('NPC criado com a rota do caminho andado'), 'ok'); }
}
// The way walked as the points of a race (on land), the race and its points in one step of the history
function makeRacePoints(path) {
  const pts = simplify(path, 3, 60), p = app.project;
  const race = makeRace({ name: t('Corrida do caminho andado'), category: 'land', projectId: p.name });
  const cps = pts.map((q, i) => makeCheckpoint({
    isRace: true, cpKind: 'race', x: r2(q.x), y: r2(q.y), z: r2(q.z), size: race.pointSize || 8, route: race.uid, routeIdx: i, airMode: 'auto', world: -1,
  }));
  p.transact(t('Criar corrida pelo caminho andado'), [], () => {
    p.races.push(race);
    p.checkpoints.push(...cps);
    return [race.uid, ...cps.map(c => c.uid)];
  });
  app.editor.syncAll();
  toast(t('Corrida criada com os pontos do caminho andado'), 'ok');
}
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
let lastSkin = 0;

// ---------------------------------------------------------------------------  setup
export function setupWalk() {
  if (ready) return;
  ready = true;
  app.vp.onFrame((dt) => { if (W) { frame(dt); if (W) { ghosts(); renderLogTick(); } } });
  app.on('project', () => { if (W) stopWalk(); closeReport(); });
  onLanguageChange(() => { if (W) { W.tools?.fill(); renderBar(); W.drawn = ''; } if (report?.render) report.render(); });
}
let logTick = 0;
function renderLogTick() { if (W && W.log.length && W.t - logTick > 0.5) { logTick = W.t; renderLog(); } }
