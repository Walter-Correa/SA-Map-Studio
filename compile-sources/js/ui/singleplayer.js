// SPDX-License-Identifier: MPL-2.0
// Singleplayer mode: the project becomes a Modloader mod (a folder of loose files), so the original game files are never changed.
//  - new objects and vehicles -> <project>.ipl (inst + cars sections)
//  - removed buildings        -> a copy of the IPL that holds each one, with that instance buried (Z = BURIED_Z)
// Burying keeps every index of the IPL files intact (LOD links between text and streamed IPLs point to positions),
// which is what makes it safe to patch the files in place.
import * as THREE from 'three';
import { app, $, esc, store, toast, postJSON, showConfirm, showAlert, plural } from './common.js';
import { t, getLanguage } from './i18n.js';
import { quatOfItem } from '../editor/editor.js';
import { lodPose } from '../editor/lodLink.js';
import { Project, MOD_ID_RE, newModId, MENU_TEXT_MAX, npcLimit, NPC_LIMIT_ENEMIES, NPC_LIMIT_GUARDS, NPC_LIMIT_NEUTRAL, racePrizeEmpty, doorReady, doorRooms, makeAction, itemActions } from '../editor/project.js';
import { isText, isNoneTexture, keepsTexture, parseColor } from '../editor/materials.js';
import { splitTxd, renameNative, recolorNative, buildTxd, listColBlocks, cloneColBlock } from '../formats/rwwrite.js';
import { saveNow, saveToLeave, listProjects } from './projects.js';
import { initDoorDialog, refreshDoorMarkers } from './doorDialog.js';
import { initRaceDialog } from './raceDialog.js';
import { raceGround } from '../editor/raceAuto.js';
import { raceList } from '../editor/gameScripts.js';
import { raceGrid, startGrid, pointAir } from '../world/checkpoints.js';
import { raceCleoScript } from '../formats/cleoRace.js';
import { seqScript } from '../formats/cleoSeq.js';
import { seqActionOk, usesArea, stepPlace, stepLimit, leaveOk } from '../editor/sequences.js';
import { raceRecords, raceName } from '../formats/cleoRaceStats.js';
import { prizeText, racePrizes } from '../editor/racePawn.js';
import { initWorldDialog } from './worldDialog.js';
import { skyBase } from './skyState.js';
import { skyCount, skyTable } from '../editor/sky.js';
import { writeTimecycFile } from '../formats/timecyc.js';
import { initCustomModels, customName, heldFiles } from './customModels.js';
import { GLASS, flagsOf, addIdeLine, hasHours, paneOf, paneCol, paneLine } from '../editor/ideFlags.js';
import { dffShape } from './modelBuild.js';
import { signAgain } from './modelBuild.js';
import { dffWithoutCollision } from '../formats/rwbuild.js';
import { initDataDialog } from './dataDialog.js';
import { startSpWords } from './spWords.js';
import { onGround } from './spawnPoint.js';
import { aiGame, gameWay, giveWay, tellTest, testMap } from './gameTest.js';
import { liveBase, startLive, stopLive, liveOptions, setupLive, openLiveDialog, liveStatus } from './spLive.js';
import { actionName, gameText } from './spInspector.js';
import { ATTACH_MAX, usesMenuOrAction, vehiclesScript, pickupsScript, actorsScript, checkpointsScript, blipsScript, taskGuardScript, worldScript, chunkByVars, ACTORS_BUDGET, npcVars, npcTravels, npcHealth, npcSkinOk, npcAnimOk, modSlots, tagSlots, giveVehicleOk, setModNumber, LIVE_CATEGORIES } from '../formats/cleo.js';
import { gatesScript, GATE_VARS } from '../formats/cleoGates.js';
import { routesScript, ROUTE_VARS, ROUTE_KIDS_MAX } from '../formats/cleoRoutes.js';
import { isRoute, routeTrack, groupAttachments } from '../editor/moveRoute.js';
import { areasScript, areaVars, AREAS_BUDGET } from '../formats/cleoAreas.js';
import { streamerShape, areaMiddle, actionInMode, endsOnLeave } from '../editor/areas.js';
import { waterScript } from '../formats/cleoWater.js';
import { smallTilt, tiltsScript } from '../formats/cleoTilts.js';
import { roadblockScript } from '../formats/cleoRoadblocks.js';
import { parseWater, writeWater, overLimits, EXTENDED } from '../editor/waterModel.js';
import { isGate, gateOpenRot, spKeyName } from '../editor/gates.js';
import { colIndex } from '../world/colIndex.js';
import { fileName, filesAt, installOrder, modIds, readOrder, scanGameMods, normPath } from '../world/gameMods.js';
import { zoneModFiles, zoneGameFiles } from './gameZoneMod.js';
import { zonesCount } from '../editor/gameZones.js';
import { radarFiles, radarOn, inputsNow, tilesToMake, tileMod } from './radarState.js';
import { radarUsed } from '../editor/radar.js';
import { TILES, tileFile } from '../formats/radarTiles.js';
import { iplQuaternion } from '../world/models.js';
import { modScan, readEditorMods } from './gameMods.js';
import { vegSurfaceSwaps, patchColFaces } from '../world/vegetation.js';
import { loadNet, roadblockFile, trafficCount, trafficFiles } from '../editor/trafficNet.js';
import { TRAIN_TYPES, TRAIN_CARS, isCarriage, trainPlan } from '../editor/trains.js';

const BURIED_Z = -5000;
const NOT_OBJECTS = new Set(['cars', 'peds', 'weap', 'hier']);

// ---------------------------------------------------------------------------  mode choice at startup
// (the page loaded again to go to the other mode: ai/desk.js. Once)
const NEXT = 'samap.nextMode';
export async function goToMode(mode) {
  if (!await saveToLeave()) return false;
  sessionStorage.setItem(NEXT, mode);
  setTimeout(() => location.reload(), 900);          // (the answer to the AI goes first)
  return true;
}
export function chooseMode() {
  const box = $('#modeSelect');
  const last = store.get('lastMode', 'mp'), next = sessionStorage.getItem(NEXT);
  sessionStorage.removeItem(NEXT);
  if (next === 'mp' || next === 'sp') { store.set('lastMode', next); return Promise.resolve(next); }
  box.hidden = false;
  return new Promise((resolve) => {
    const done = (mode) => {
      box.hidden = true;
      for (const b of box.querySelectorAll('[data-mode]')) b.onclick = null;
      $('#modeChangeFolder').onclick = null;
      resolve(mode);
    };
    for (const b of box.querySelectorAll('[data-mode]')) {
      b.onclick = () => { store.set('lastMode', b.dataset.mode); done(b.dataset.mode); };
    }
    $('#modeChangeFolder').onclick = () => done(null);
    (box.querySelector(`[data-mode="${last}"]`) || box.querySelector('[data-mode]')).focus();
  });
}

export function setupMode() {
  const sp = Project.defaultMode === 'sp';
  $('#app').classList.toggle('mode-sp', sp);
  $('#modeChipLabel').textContent = sp ? 'Singleplayer' : 'Multiplayer';
  $('#btnMode use').setAttribute('href', sp ? '#i-gamepad' : '#i-users');
  $('#btnMode').onclick = async () => {
    if (await saveToLeave()) location.reload();
  };
  if (sp) $('#btnCheckpoints').title = 'Criar Checkpoint'; // Singleplayer has no race checkpoint
  // Doors and races serve both modes (in Multiplayer the doors run as Pawn, in Singleplayer they go into the IPL)
  initDoorDialog();
  initRaceDialog();
  // Undo and redo of the doors and other settings: the markers on the map follow
  const hookDoors = () => app.project.on((c) => { if (c.type === 'extras') refreshDoorMarkers(); });
  hookDoors();
  app.on('project', hookDoors);
  if (sp) { setupSingleplayer(); startSpWords(); }
  else initCustomModels();              // the own models also serve Multiplayer (AddSimpleModel)
}

// ---------------------------------------------------------------------------  import
// What an imported map brings that a Singleplayer mod can use: objects, texture swaps and removed buildings
export function toSingleplayerImport(p) {
  const ignored = [];
  const add = (list, one, many) => { if (list?.length) ignored.push(plural(list.length, one, many)); };
  const cars = (p.vehicles || []).filter(v => app.gd.models.get(v.model)?.type === 'cars');
  add((p.vehicles || []).filter(v => !cars.includes(v)), 'veículo', 'veículos'); add(p.labels, 'texto 3D', 'textos 3D');
  add(p.gangZones, 'gangzone', 'gangzones'); add(p.textDraws, 'textdraw', 'textdraws');
  const cams = [...(p.cameras?.shots || []), ...(p.cameras?.paths || [])];
  add(cams, 'câmera', 'câmeras');
  // (there are no cameras of the project here: an action that uses one gets its place, a scene of a sequence gets such an action)
  const camAt = (id) => { const s = cams.find(c => c.id === id), k = s?.keys ? s.keys[0] : s; return k?.pos && k.look ? { cam: '', x: k.pos.x, y: k.pos.y, z: k.pos.z, lx: k.look.x, ly: k.look.y, lz: k.look.z } : null; };
  const areas = JSON.parse(JSON.stringify(p.areas || [])), sequences = JSON.parse(JSON.stringify(p.sequences || []));
  for (const it of [...areas, ...sequences]) {
    for (const st of it.steps || []) {
      const at = st.type === 'wait' && st.cam && camAt(st.cam);
      if (at) st.onStart = [{ type: 'camera', ...at, time: Math.round((+st.seconds || 0) * 1000) }, ...(st.onStart || [])];
      st.cam = '';
    }
    for (const a of itemActions(it)) if (a.cam) Object.assign(a, camAt(a.cam) || { cam: '' });
  }
  const objects = [];
  let unknown = 0, texts = 0;
  // (an own model of that project: it comes with its files when the editor has them, and waits for them when it does not)
  const own = new Set((p.customModels || []).map(m => m.id));
  for (const o of p.objects || []) {
    if (!own.has(o.model) && !isMapObject(o)) { unknown++; continue; }
    texts += (o.materials || []).filter(isText).length;
    objects.push({ ...o, materials: (o.materials || []).filter(m => !isText(m)) });
  }
  if (texts) ignored.push(plural(texts, 'texto em objeto', 'textos em objetos'));
  const vehicles = cars.map(v => ({ ...v, attach: null }));
  const over = spAttach(objects, vehicles);
  if (over) ignored.push(plural(over, 'acoplamento além do limite', 'acoplamentos além do limite'));
  return {
    ...p, objects, vehicles, areas, sequences, labels: [], gangZones: [], textDraws: [],
    cameras: null, pwnHeader: '', rawPawn: '', preservedHeader: '', ignored, unknownModels: unknown,
  };
}

// Attached objects stay attached when what they are attached to comes too (else they stay where they are, on their own). In Singleplayer an object
// is attached to the car or the object itself, not to another attached object (the game would not keep such a chain together), its angle always
// follows (SA-MP can keep it apart) and each car or object takes up to ATTACH_MAX (the rest stays where it is). Returns how many were left apart that way.
function spAttach(objects, cars) {
  const byUid = new Map([...objects, ...cars].map(i => [i.uid, i]));
  const isCar = new Set(cars.map(v => v.uid));
  const roots = objects.map(o => {
    let to = o.attach?.to;
    const seen = new Set([o.uid]);
    while (to && !isCar.has(to) && byUid.get(to)?.attach?.to && !seen.has(to)) { seen.add(to); to = byUid.get(to).attach.to; }
    const root = to && byUid.get(to);
    return root && root !== o && (isCar.has(to) || !root.attach?.to) ? root : null;
  });
  const count = new Map();
  let over = 0;
  objects.forEach((o, k) => {
    const root = roots[k];
    if (!root) { o.attach = null; return; }
    const n = count.get(root) || 0;
    if (n >= ATTACH_MAX) { o.attach = null; over++; return; }
    count.set(root, n + 1);
    const car = isCar.has(root.uid), a = o.attach;
    const same = a.to === root.uid && (car || a.syncRot !== 0);
    o.attach = { ...a, to: root.uid, type: car ? 'vehicle' : 'object', syncRot: 1, ...(same ? {} : offsetsOn(o, root, car)) };
  });
  return over;
}

// The offsets that keep an attached object where it is, on what it goes with (`car`: a vehicle, which turns only around Z)
const R2D = 180 / Math.PI;
const round4 = (v) => Math.round(v * 1e4) / 1e4;
function offsetsOn(o, host, car) {
  const inv = quatOfItem(host, car ? 'vehicles' : 'objects').invert();
  const p = new THREE.Vector3(o.x - host.x, o.y - host.y, o.z - host.z).applyQuaternion(inv);
  const e = new THREE.Euler().setFromQuaternion(inv.multiply(quatOfItem(o)), 'ZXY');
  return { ox: round4(p.x), oy: round4(p.y), oz: round4(p.z), rx: round4(e.x * R2D), ry: round4(e.y * R2D), rz: round4(e.z * R2D) };
}

// What the scripts make attached: the objects attached to a car or to an object that moves (or a gate). The ones attached to an object that stays
// are plain objects of the map, where the editor shows them. `lost`: objects that cannot go into the mod.
// Returns { byHost: Map(uid of the car or object -> its objects, at most ATTACH_MAX), kids: Set of those objects }
export function attachPlan(project, lost = new Set()) {
  const hosts = new Map();
  for (const v of project.vehicles) if (app.gd.models.get(v.model)?.type === 'cars') hosts.set(v.uid, { item: v, car: true });
  for (const o of project.objects) if (isMover(o) && isMapObject(o) && !lost.has(o)) hosts.set(o.uid, { item: o, car: false });
  const byHost = new Map(), kids = new Set();
  // (the objects of a group that goes with a route are attached to it: see moveRoute.js groupAttachments)
  const groupAtt = groupAttachments(project);
  for (const o of project.objects) {
    const at = o.attach || groupAtt.get(o.uid);
    const h = hosts.get(at?.to);
    if (!h || !isMapObject(o) || lost.has(o)) continue;
    const list = byHost.get(at.to) || [];
    // (the editor takes no more: the rest stays where it is; a route keeps fewer, see cleoRoutes.js)
    if (list.length >= (h.car || h.item.gate ? ATTACH_MAX : ROUTE_KIDS_MAX)) continue;
    list.push(o.attach ? o : { ...o, attach: at });
    byHost.set(at.to, list);
    kids.add(o);
  }
  return { byHost, kids };
}
// The objects attached to one car or object, for its script (see attachKids); `clones`: the ids an object takes in the mod
function kidsFor(plan, host, car, clones) {
  return (plan.byHost.get(host.uid) || []).map(o => {
    const c = clones.get(o.uid), a = o.attach;
    const at = car || a.syncRot !== 0 ? a : { ...a, ...offsetsOn(o, host, car) };
    return { model: c ? c.id : o.model, x: o.x, y: o.y, z: o.z, ox: at.ox || 0, oy: at.oy || 0, oz: at.oz || 0, rx: at.rx || 0, ry: at.ry || 0, rz: at.rz || 0 };
  });
}

// ---------------------------------------------------------------------------  IPL building
const num = (v, d = 6) => (+v || 0).toFixed(d);

function modelName(id) { return app.gd.models.get(id)?.model || 'unknown'; }

function isMapObject(o) {
  const def = app.gd.models.get(o.model);
  return !!def && !NOT_OBJECTS.has(def.type) && !isGone(o.model, def);
}
// A model of a mod that is not in the game any more (its id shows the model of SA-MP with the same id, if there is one): the game closes while
// loading when an IPL has an id no IDE has, so its objects are left out
const isGone = (id, def) => {
  const was = app.project.modModels[id];
  return !!was && was.mod !== 'SA-MP' && def.model !== was.model && !def.mod && !modScan()?.mods.some(m => !m.off && m.folder === was.mod);
};
// The other mods whose models the project uses: they are needed with the one of the project
export const neededMods = (project) => [...new Set([...project.objects, ...project.vehicles, ...(project.pickups || []), ...(project.actors || [])]
  .map(o => o.skin ?? o.model).filter(id => !isGone(id, app.gd.models.get(id) || {})).map(id => project.modModels[id]?.mod || app.gd.models.get(id)?.mod).filter(m => m && m !== 'SA-MP'))].sort();

// The game has car colors 0 to 126 (-1 is a random one)
const carColor = (c) => (Number.isInteger(c) && c >= 0 && c <= 126 ? c : -1);

// Doors: two enex lines with the same name. Each one has its marker and the exit point (where the player appears when leaving
// through the other one), a little in front of the marker, in the way it faces. The angle of the marker itself is in radians, the exit one in degrees.
// The entrances of one room (doorRooms) have the same name and one line inside: the game takes who leaves back to the one they came in by.
// A door with a side still to be set stays out of the mod (doorReady).
function enexLines(project) {
  const out = [], used = new Set(), ready = (project.doors || []).filter(doorReady), rooms = doorRooms(ready, true), names = [];
  ready.forEach((d, i) => {
    let name = String(d.name || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 8) || 'ENT_' + String(i + 1).padStart(2, '0');
    for (let n = 1; used.has(name); n++) name = ('ENT_' + String(i + 1).padStart(2, '0') + n).slice(0, 8);
    const first = rooms[i];
    if (first < i) name = names[first]; else used.add(name);
    names.push(name);
    const side = (x, y, z, rot, interior, flags, sky) => {
      const a = rot * Math.PI / 180;
      return [num(x, 4), num(y, 4), num(z, 4), 0, num(d.size, 2), num(d.size, 2), 8, num(x - Math.sin(a) * 1.1, 4), num(y + Math.cos(a) * 1.1, 4), num(z, 4),
        num(rot, 2), interior, flags, '"' + name + '"', sky, d.peds, d.timeOn, d.timeOff].join(', ');
    };
    out.push(side(d.out.x, d.out.y, d.out.z, d.out.rot, 0, d.flagsOut, d.skyOut));
    if (first === i) out.push(side(d.in.x, d.in.y, d.in.z, d.in.rot, d.interior, d.flagsIn, d.skyIn));
  });
  return out;
}

// A car needs the CLEO script (and so the CLEO in the game) only when something was asked for it: tuning, paintjob,
// indestructible or doors only for the player. A plain car is just a car generator of the game, which has its colors already.
const needsScript = (v) => (v.components?.length > 0) || (v.paintjob ?? -1) >= 0 || !!v.indestructible || !!v.npcLock;
// Objects that move (and gates) are created by the script too (an IPL object cannot move)
export const isMover = (o) => (!!o.move || !!o.gate) && !o.attach;
export const worldSettings = (project) => { const w = project.world || {}; return !!(project.spawns?.length || w.weather >= 0 || w.hour >= 0); };
// The scripts of the areas (those with an action of the Singleplayer, formats/cleoAreas.js) and of the game zones (only the names, the gangs and
// the dealers, formats/cleoZones.js: the other files of the zones are data of the game, which needs no CLEO)
const areaScripts = (project) => (project.areas || []).some(a => a.triggers.some(tg => tg.actions.some(ac => actionInMode(ac.type, 'sp'))));
const zoneScript = (project) => { const z = project.gameZones || {}; return Object.keys(z.texts || {}).length + Object.keys(z.pop || {}).length > 0; };
export const usesCleo = (project) => project.vehicles.some(v => app.gd.models.get(v.model)?.type === 'cars')
  || project.pickups?.length > 0 || project.actors?.length > 0 || project.mapIcons?.length > 0 || project.checkpoints?.length > 0
  || project.objects.some(isMover) || worldSettings(project) || waterNeedsScript(project)
  || Object.values(project.traffic?.nodes || {}).some(n => n && 'police' in n) // (formats/cleoRoadblocks.js)
  || areaScripts(project) || (project.sequences || []).length > 0 || zoneScript(project) || leansALittle(project);
// An object that leans a little (formats/cleoTilts.js)
const leansALittle = (project) => project.objects.some(o => !o.attach && smallTilt(quatOfItem(o)));
// The water the game has no room for is put by a script (formats/cleoWater.js)
const waterNeedsScript = (project) => { const file = project.waters?.length && app.vp?.water?.file; return !!file && ((w) => w.first.length + w.rest.length > 0)(writeWater(file, project.waters)); };
// What stays in the world (objects, pickups, radar icons) is taken away by CLEO+ just before the game is saved: the saved games have nothing of the mod.
// Any NPC needs it too: the script that watches the game for them (taskGuardScript) uses its events; so do the sequences (their texts, and
// $ONMISSION given back just before a save: formats/cleoSeq.js), and what a saved game keeps of the world: the fixed weather, the restart at the
// spawn point, the population of the zones
export const usesCleoPlus = (project) => project.pickups?.length > 0 || project.mapIcons?.length > 0 || project.checkpoints?.length > 0 || project.objects.some(isMover) || (project.actors || []).length > 0
  || attachPlan(project).kids.size > 0 || (project.sequences || []).length > 0
  || project.spawns?.length > 0 || project.world?.weather >= 0 || Object.keys(project.gameZones?.pop || {}).length > 0;

// The version of what the editor writes into a mod: it goes up when the scripts or files made from the same project change, so the mods
// installed by an older version show as out of date
const MOD_FORMAT = 7;
// A short fingerprint of what goes into the mod: the installed mod remembers it, to tell whether it is up to date
// (what only the editor uses is left out: the groups and what an item keeps when its id changes do not go into the mod)
const EDITOR_ONLY = new Set(['group', 'firstModel', 'firstLook', 'spare']);
export function projectHash(project) {
  // the ids of the own models are only the editor's, and may be others another day: their codes take their place
  const used = project.usedModels(), codes = new Map(used.map(m => [m.id, m.asset]));
  const own = used.map(({ asset, dff, txd, col, drawDist, flags, timeOn, timeOff }) => ({ asset, dff, txd, col, drawDist, flags, timeOn, timeOff }));
  const dist = Object.fromEntries(Object.entries(project.drawDist || {}).map(([k, v]) => [codes.get(+k) ?? k, v]));
  const byCode = (v) => { const m = typeof v === 'string' && codes.size ? /^samsp_c(\d+)$/i.exec(v) : null; return (m && codes.get(+m[1])) || v; };
  let text = 'v' + MOD_FORMAT + JSON.stringify([project.objects, project.vehicles, project.removed, project.vegRemoved || [], project.doors || [], project.actors, project.pickups, project.mapIcons, project.checkpoints, project.world, own, project.retex, project.handling, project.drawDist && dist, project.weapons, project.spawns, project.races || []],
    (k, v) => (EDITOR_ONLY.has(k) ? undefined : k === 'model' && codes.has(v) ? codes.get(v) : byCode(v)));
  const items = [...(project.pickups || []), ...(project.checkpoints || [])];
  const menus = items.some(i => i.menu?.on);
  // the texts of the menus, the "not enough money" and "can't save now" messages and the texts of the races are in the language of the editor
  const priced = items.some(i => i.action?.price > 0 || i.menu?.options?.some(o => o.price > 0));
  const saves = items.some(i => i.action?.type === 'save');
  if (menus || priced || saves || project.races?.length) text += getLanguage();
  if (project.areas?.length || project.sequences?.length) text += JSON.stringify([project.areas, project.sequences, project.cameras], (k, v) => (EDITOR_ONLY.has(k) ? undefined : v)) + getLanguage();
  if (trafficCount(project.traffic)) text += JSON.stringify(project.traffic);
  if (project.waters?.length) text += JSON.stringify(project.waters, (k, v) => (k === 'name' || k === 'uid' || k === 'seed' ? undefined : v));
  if (skyCount(project.timecyc)) text += JSON.stringify(project.timecyc);
  if (zonesCount(project.gameZones)) text += JSON.stringify(project.gameZones);
  if (radarUsed(project.radar)) text += JSON.stringify(project.radar) + radarSources();
  if (leansALittle(project)) text += 'tilts';
  text += modSources(project);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0') + '-' + text.length.toString(16);
}
// The hash an installed mod remembers carries, after a +, where its guards and enemies are in the shared lists (see slotsOf): only the part
// before it is the fingerprint of the project
const hashPart = (h) => String(h || '').split('+')[0];
// The folder name the server gives to a mod (same rule as its safe_name)
export const modFolder = (name) => (String(name).replace(/[^\p{L}\p{N}_\-. ()]+/gu, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'sem_nome');

// clones: object uid -> { id, name } of the textured copy of its model
// own: the own models of the mod (mod.custom: the id of the project -> { id, name }), for the ones that are the far version of a piece
export function buildNewIpl(project, clones = new Map(), skip = new Set(), carsDone = new Set(), own = new Map()) {
  const lines = ['# Generated by SA Map Studio'];
  const inst = [], tilts = [];
  let objects = 0, skipped = 0;
  for (const o of project.objects) {
    if (skip.has(o)) continue;
    if (!isMapObject(o)) { skipped++; continue; }
    const q = quatOfItem(o);
    const interior = o.interior > 0 ? o.interior : 0;
    const c = clones.get(o.uid);
    const line = (id, name, p, r, lod) => {
      inst.push([id, name, interior, num(p.x), num(p.y), num(p.z), num(-r.x, 8), num(-r.y, 8), num(-r.z, 8), num(r.w, 8), lod].join(', '));
      if (smallTilt(r)) tilts.push({ model: id, x: p.x, y: p.y, z: p.z, q: { x: r.x, y: r.y, z: r.z, w: r.w } });
    };
    const l = lodPose(o, q), def = l && app.gd.models.get(l.model), mine = def?.source === 'samsp-custom' ? own.get(l.model) : null;
    const far = def && (def.source !== 'samsp-custom' || mine) ? (mine || { id: l.model, name: def.model }) : null;
    // (its LOD, if it has one, is the next line: the game links the two by the number of the line)
    line(c ? c.id : o.model, c ? c.name : modelName(o.model), o, q, far ? inst.length + 1 : -1);
    if (far) line(far.id, far.name, l, l.q, -1);
    objects++;
  }
  if (inst.length) lines.push('inst', ...inst, 'end');
  let vehicles = 0;
  const cars = [];
  for (const v of project.vehicles) {
    if (carsDone.has(v)) continue;
    if (app.gd.models.get(v.model)?.type !== 'cars') { skipped++; continue; }
    cars.push([num(v.x), num(v.y), num(v.z), num(v.rz, 4), v.model, carColor(v.color1), carColor(v.color2), 1, 0, 0, -1, -1].join(', ')); // force spawn on, no alarm, unlocked, default delays (-1, as the game's own)
    vehicles++;
  }
  if (cars.length) lines.push('cars', ...cars, 'end');
  const enex = enexLines(project);
  if (enex.length) lines.push('enex', ...enex, 'end');
  return { text: lines.join('\r\n') + '\r\n', objects, vehicles, skipped, doors: (project.doors || []).filter(doorReady).length, tilts };
}

// Text IPL: puts the Z of the chosen "inst" lines (by position among the inst lines) at BURIED_Z, and moves the others
// (moves: position in the file -> { x, y, z, q: [qx, qy, qz, qw], lod }; the LOD link is cut, as the LOD of a moved model would stay behind, but for
// lod: true, whose LOD is moved too)
export function buryInTextIpl(text, wanted, moves = new Map()) {
  const lines = text.split('\n');
  let section = null, n = 0;
  for (let i = 0; i < lines.length; i++) {
    const cr = lines[i].endsWith('\r');
    const body = cr ? lines[i].slice(0, -1) : lines[i];
    const c = body.indexOf('#');
    const clean = (c >= 0 ? body.slice(0, c) : body).trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (low === 'end') { section = null; continue; }
    if (!section && /^[a-z]+$/.test(low)) { section = low; continue; }
    if (section !== 'inst') continue;
    const f = clean.split(',').map(s => s.trim());
    if (f.length < 10) continue;
    const o = f.length >= 11 ? 1 : 0;
    if (wanted.has(n)) {
      f[4 + o] = String(BURIED_Z);
      lines[i] = f.join(', ') + (cr ? '\r' : '');
    } else if (moves.has(n)) {
      const m = moves.get(n);
      [m.x, m.y, m.z].forEach((v, k) => { f[2 + o + k] = num(v); });
      m.q.forEach((v, k) => { f[5 + o + k] = num(v, 8); });
      if (o && !m.lod) f[10] = '-1';
      lines[i] = f.join(', ') + (cr ? '\r' : '');
    }
    n++;
  }
  return lines.join('\n');
}

// Parked cars (car generators). The game's own are only in the binary IPLs of the streaming (none in a text IPL), so the new ones
// are appended to the one that holds the area. Each record has 48 bytes: x, y, z, angle (radians), model, color 1, color 2,
// force spawn, alarm chance, door lock chance, min delay, max delay (-1 is the default); they come after the objects.
export function addCarGens(buffer, cars) {
  const len = buffer.byteLength;
  const dv = new DataView(buffer);
  if (len < 76 || dv.getUint32(0, true) !== 0x79726e62) return null;
  const numInst = dv.getInt32(4, true), instOffset = dv.getInt32(0x1c, true);
  const numCars = dv.getInt32(0x14, true), carsOffset = dv.getInt32(0x3c, true);
  // The file is padded with zeros to a multiple of 2048 bytes; the data ends where the cars (or, with none, the objects) end
  const dataEnd = numCars > 0 ? carsOffset + numCars * 48 : instOffset + numInst * 40;
  if (dataEnd > len || (numCars > 0 && carsOffset < instOffset + numInst * 40)) return null;
  const bytes = new Uint8Array(buffer);
  for (let i = dataEnd; i < len; i++) if (bytes[i] !== 0) return null; // something comes after: not touched
  const total = Math.ceil((dataEnd + cars.length * 48) / 2048) * 2048;
  const out = new Uint8Array(Math.max(total, len));
  out.set(bytes.subarray(0, dataEnd));
  const o = new DataView(out.buffer);
  cars.forEach((v, i) => {
    const a = dataEnd + i * 48;
    let rad = (+v.rz || 0) * Math.PI / 180;
    rad = Math.atan2(Math.sin(rad), Math.cos(rad));
    [v.x, v.y, v.z, rad].forEach((f, k) => o.setFloat32(a + k * 4, f, true));
    [v.model, carColor(v.color1), carColor(v.color2), 1, 0, 0, -1, -1].forEach((n, k) => o.setInt32(a + 16 + k * 4, n, true));
  });
  o.setInt32(0x14, numCars + cars.length, true);
  if (numCars === 0) o.setInt32(0x3c, dataEnd, true);
  return out;
}

// For each new car, the streaming IPL that holds its area (the one whose objects surround it, or the nearest)
function planCars(project) {
  const boxes = new Map();
  for (const inst of app.gd.instances) {
    if (!inst.src?.bin || inst.interior > 0) continue;
    let b = boxes.get(inst.src.file);
    if (!b) boxes.set(inst.src.file, b = { minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9 });
    b.minX = Math.min(b.minX, inst.x); b.maxX = Math.max(b.maxX, inst.x);
    b.minY = Math.min(b.minY, inst.y); b.maxY = Math.max(b.maxY, inst.y);
  }
  const plan = new Map();
  for (const v of project.vehicles) {
    if (app.gd.models.get(v.model)?.type !== 'cars') continue;
    let best = null, bestScore = Infinity;
    for (const [file, b] of boxes) {
      const dx = Math.max(b.minX - v.x, 0, v.x - b.maxX), dy = Math.max(b.minY - v.y, 0, v.y - b.maxY);
      // inside: the smallest box wins; outside: the closest
      const score = dx || dy ? Math.hypot(dx, dy) + 1e7 : (b.maxX - b.minX) * (b.maxY - b.minY) / 1e6;
      if (score < bestScore) { bestScore = score; best = file; }
    }
    if (!best) continue;
    if (!plan.has(best)) plan.set(best, []);
    plan.get(best).push(v);
  }
  return plan;
}

// Binary IPL ("bnry"): each instance has 40 bytes, Z is the third float
export function buryInBinaryIpl(buffer, wanted, moves = new Map()) {
  const out = buffer.slice(0);
  const dv = new DataView(out);
  if (dv.getUint32(0, true) !== 0x79726e62) throw new Error('bnry'); // "bnry"
  const count = dv.getInt32(4, true), offset = dv.getInt32(0x1c, true);
  let done = 0;
  for (const idx of wanted) {
    const at = offset + idx * 40 + 8;
    if (idx < 0 || idx >= count || at + 4 > out.byteLength) continue;
    dv.setFloat32(at, BURIED_Z, true);
    done++;
  }
  for (const [idx, m] of moves) {
    const at = offset + idx * 40;
    if (idx < 0 || idx >= count || at + 40 > out.byteLength) continue;
    [m.x, m.y, m.z, ...m.q].forEach((v, k) => dv.setFloat32(at + k * 4, v, true));
    if (!m.lod) dv.setInt32(at + 36, -1, true); // no LOD
    done++;
  }
  return { buffer: out, done };
}

const latin1 = (buf) => new TextDecoder('windows-1252').decode(buf);
function fromLatin1(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

// Which instance of which file each removed building is
// Objects made editable from the game's own that were only moved or turned (no other texture): the mod changes them in
// place in the IPL, so they keep their place in the game's files. Returns Map(game instance -> project object).
// (`kids`: the objects the scripts make attached, see attachPlan)
function movedOriginals(project, kids) {
  const byKey = new Map();
  for (const inst of app.gd.instances) if (inst.src) byKey.set(inst.src.file + '|' + inst.src.idx, inst);
  const moved = new Map();
  for (const o of project.objects) {
    const g = o.origin;
    if (!g || swapsOf(o).length || isMover(o) || kids.has(o)) continue;
    const inst = byKey.get(g.file + '|' + g.idx);
    if (!inst || inst.id !== o.model || moved.has(inst)) continue;
    if (Math.hypot(inst.x - g.x, inst.y - g.y, inst.z - g.z) > 0.5) continue; // the game's files are not the ones it was made from
    if (smallTilt(quatOfItem(o))) continue;                          // (the game would put it straight: it goes in the file of the mod, for its script)
    moved.set(inst, o);
  }
  return moved;
}

function removedTargets(project, kids = attachPlan(project).kids) {
  const byFile = new Map();
  const gone = new Set(), down = new Set();
  let total = 0;
  const entry = (inst) => {
    let e = byFile.get(inst.src.file);
    if (!e) byFile.set(inst.src.file, e = { bin: inst.src.bin, idx: new Set(), moves: new Map() });
    return e;
  };
  const bury = (inst) => {
    if (!inst.src || gone.has(inst)) return;
    gone.add(inst);
    down.add(inst);
    entry(inst).idx.add(inst.src.idx);
    total++;
  };
  const moved = movedOriginals(project, kids);
  const buried = new Set();
  for (const r of project.removed) for (const inst of app.streamer.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.01), r.model)) buried.add(inst);
  const lodsMoved = new Set();
  for (const [inst, o] of moved) {
    const q = quatOfItem(o), l = lodPose(o, q), lod = inst.lodRef, m = { x: o.x, y: o.y, z: o.z, q: [-q.x, -q.y, -q.z, q.w], lod: false };
    // the LOD goes with its building, but not away from another one that is still there and needs it
    if (l && lod?.src && lod.id === l.model && !lodsMoved.has(lod) && lod.children.every(c => c === inst || moved.has(c) || buried.has(c))) {
      entry(lod).moves.set(lod.src.idx, { x: l.x, y: l.y, z: l.z, q: [-l.q.x, -l.q.y, -l.q.z, l.q.w], lod: true });
      lodsMoved.add(lod);
      m.lod = true;
    }
    entry(inst).moves.set(inst.src.idx, m);
  }
  for (const inst of buried) if (!moved.has(inst) && !lodsMoved.has(inst)) bury(inst);
  for (const inst of moved.keys()) gone.add(inst); // for the LOD below: a moved model does not stand in the old place any more
  // A LOD whose detailed models are all gone would stay visible in the distance, like a ghost of the building
  const lods = new Set();
  for (const inst of gone) if (inst.lodRef) lods.add(inst.lodRef);
  for (const lod of lods) if (!lodsMoved.has(lod) && lod.children?.every(c => gone.has(c))) bury(lod);
  return { byFile, total, moved: moved.size, movedObjects: new Set(moved.values()), insts: { moved, buried: down } };
}

// The buildings of the game the project takes away (buried) or puts elsewhere (moved: instance -> object), for the radar (ui/radarState.js)
export function radarRemovals(project) {
  const r = removedTargets(project);
  return { buried: r.insts.buried, moved: r.insts.moved };
}

// The files of the game (names in lower case) this project puts in its mod with changes: the map files of the buildings it removes or
// moves, the collisions with vegetation removed and the textures replaced
export function gameFilesOf(project) {
  const out = new Set();
  if (project.removed.length || project.objects.some(o => o.origin)) for (const f of removedTargets(project).byFile.keys()) out.add(fileBase(f).toLowerCase());
  for (const r of project.vegRemoved || []) if (r.colFile) out.add(String(r.colFile).toLowerCase());
  for (const r of project.retex || []) out.add(String(r.txd).toLowerCase() + '.txd');
  if (project.waters?.length) out.add('water.dat');
  if (skyCount(project.timecyc)) out.add('timecyc.dat');
  for (const f of zoneGameFiles(project)) out.add(f);
  for (const f of trafficFiles(project.traffic)) out.add(f);
  for (const n of radarTilesNow(project)) out.add(tileFile(n));
  return out;
}
// The squares of the radar the mod makes again, as far as they are known now (the search runs in the background: see ui/radarState.js)
function radarTilesNow(project) {
  if (project.mode !== 'sp' || !radarUsed(project.radar)) return [];
  return tilesToMake(project, radarOn(project) ? inputsNow(project) : null);
}
// The radar mods of the game, for the fingerprint: the picture the project draws over is theirs (every square, so it does not depend on the search)
function radarSources() {
  const out = [];
  for (let n = 0; n < TILES; n++) { const e = tileMod(n) && app.gd.entry(tileFile(n)); if (e) out.push(`${n}:${e.img}|${e.size}|${e.time}`); }
  return out.join(';');
}
// The versions of other mods among them, for the fingerprint: when one changes, the mod is out of date
function modSources(project) {
  const gd = app.gd;
  if (!gd.layer || gd.layer.empty) return '';
  return [...gameFilesOf(project)].filter(f => !/^radar\d+\.txd$/.test(f)).sort().map((f) => {
    const e = gd.entries.get(f), text = [...gd.fs.over].find(([p, o]) => o.path && p.endsWith('/' + f))?.[1];
    return e?.mod ? `${e.img}|${e.size}|${e.time}` : text ? `${text.path}|${text.sign}` : '';
  }).filter(Boolean).join(';');
}

// ---------------------------------------------------------------------------  textured copies of models
// A texture swap only exists per object in SA-MP. In the game it belongs to the model, so each distinct texturing becomes
// a copy of the model with its own id, DFF, TXD (only the swapped textures; the original TXD is its parent) and collision.
const colArchives = new Map(); // COL archive -> its bytes, read once for a mod being made
let colsLater = 0;
app.on('game-data', () => colArchives.clear());
let colsSaid = false;

async function findCollision(name, say) {
  if (!colsSaid) { colsSaid = true; say('Procurando as colisões…'); }
  const hit = (await colIndex(app.gd)).get(name.toLowerCase());
  if (!hit) return null;
  if (!colArchives.has(hit.file)) colArchives.set(hit.file, await app.gd.readEntry(hit.file));
  clearTimeout(colsLater); colsLater = setTimeout(() => colArchives.clear(), 30000);          // (the mod is made)
  const buffer = colArchives.get(hit.file);
  return buffer ? { buffer, block: hit.block, file: hit.file } : null;
}

// What each material of an object does to the model's texture: another texture (txd + texture) and/or a tint (color).
// A color alone (txd null) tints the texture the model already has. The "none" swap (invisible part) has no equivalent.
function swapsOf(o) {
  const out = [];
  for (const m of o.materials || []) {
    if (isText(m) || !(m.index >= 0)) continue;
    // An invisible texture: the texture of that slot made fully transparent
    if (isNoneTexture(m)) { out.push({ index: m.index | 0, txd: null, texture: null, color: 0x00ffffff }); continue; }
    const color = parseColor(m.color);
    if (keepsTexture(m)) { if (color) out.push({ index: m.index | 0, txd: null, texture: null, color }); continue; }
    if (m.texture && m.txd) out.push({ index: m.index | 0, txd: String(m.txd).toLowerCase(), texture: String(m.texture).toLowerCase(), color });
  }
  return out;
}

// Objects of the same model with the same swaps share one textured copy
const lookKey = (o) => o.model + '|' + swapsOf(o).map(w => `${w.index}:${w.txd}:${w.texture}:${w.color}`).sort().join(',');
function texturedGroups(project) {
  const groups = new Map();
  for (const o of project.objects) {
    const def = app.gd.models.get(o.model);
    const swaps = swapsOf(o);
    if (!def || !swaps.length || !['objs', 'tobj'].includes(def.type)) continue;
    const key = lookKey(o);
    if (!groups.has(key)) groups.set(key, { model: o.model, def, swaps, objects: [] });
    groups.get(key).objects.push(o);
  }
  return groups;
}

async function buildClones(project, files, info, say, mod, customCols = new Map(), veg = null) {
  const clones = new Map(); // object uid -> { id, name }
  const groups = texturedGroups(project);
  if (!groups.size) return clones;
  const txdCache = new Map();
  const sourceTxd = async (name) => {
    if (!txdCache.has(name)) {
      const buf = await app.gd.readEntry(name + '.txd');
      txdCache.set(name, buf ? splitTxd(buf) : null);
    }
    return txdCache.get(name);
  };
  const ideParents = info.ideParents;
  for (const g of groups.values()) {
    const slots = await app.models.slots(g.model);
    const chunks = new Map(); // texture name of the model -> new texture chunk
    let version = 0;
    for (const w of g.swaps) {
      const slot = slots[w.index];
      const target = slot?.texture;
      // The texture to use: the chosen one, or (color only) the one the model already has in that slot
      const src = await sourceTxd(w.txd || String(slot?.txd || '').toLowerCase());
      const chunk = src?.natives.get(w.txd ? w.texture : String(target || '').toLowerCase());
      if (!target || !chunk) { info.texMissing++; continue; }
      version = version || src.version;
      const made = w.color ? recolorNative(chunk, w.color, target) : null;
      if (w.color && !made) info.texMissing++; // a texture format that cannot be tinted: it goes without the color
      chunks.set(target.toLowerCase(), made || renameNative(chunk, target));
    }
    if (!chunks.size) continue;
    const id = mod.alloc();
    if (!id) { info.texMissing += g.objects.length; continue; }
    const name = mod.name('_', id);
    const dff = await app.gd.readEntry(g.def.model.toLowerCase() + '.dff');
    if (!dff) { info.texMissing += g.objects.length; continue; }
    files.set(name + '.dff', new Uint8Array(dff));
    files.set(name + '.txd', buildTxd([...chunks.values()], version));
    const col = customCols.get(g.def.model) || await findCollision(g.def.model, say);
    if (col) files.set(name + '.col', vegPatched(cloneColBlock(col.buffer, col.block, name, id), g.def.model, name, veg)); else info.noCol++;
    addIdeLine(info, [id, name, name, g.def.drawDist, g.def.flags | 0], g.def);
    if (info.panes.has(mod.custom.get(g.model)?.name)) info.panes.add(name);
    ideParents.push([name, mod.renamed.get(g.def.txd) || g.def.txd].join(', ')); // an imported model has another name in the mod
    for (const o of g.objects) clones.set(o.uid, { id, name });
    info.cloned++;
  }
  return clones;
}

// The objects of SA-MP that the project uses (their definitions come from SAMP/SAMP.ide): the mod brings the model, the texture and the collision with
// the names SA-MP gives them, and a model line for each, so they are mod objects like the ones imported from files
export const isSampModel = (def) => !!def && /^samp[\/]/i.test(def.source || '');
// An id the project took from a mod that is hidden in the editor now shows the model of SA-MP with the same id: in the game it is still the one of the mod
const fromSamp = (project, id) => isSampModel(app.gd.models.get(id)) && (project.modModels[id]?.mod || 'SA-MP') === 'SA-MP';
// (the pickups too: a pickup of a model the game does not have waited for it for ever). info.sampIds: the ones that went into the mod
async function addSampModels(project, files, info, say) {
  const ids = new Set();
  info.sampIds = new Set();
  for (const o of [...project.objects, ...(project.pickups || [])]) if (fromSamp(project, o.model)) ids.add(o.model);
  for (const id of ids) {
    const def = app.gd.models.get(id);
    const model = def.model.toLowerCase(), txd = String(def.txd || '').toLowerCase();
    const dff = await app.gd.readEntry(model + '.dff');
    if (!dff) { info.failed++; continue; }
    files.set(model + '.dff', new Uint8Array(dff));
    if (txd && !files.has(txd + '.txd')) {
      const buf = await app.gd.readEntry(txd + '.txd');
      if (buf) files.set(txd + '.txd', new Uint8Array(buf));
    }
    const col = await findCollision(model, say);
    if (col) files.set(model + '.col', cloneColBlock(col.buffer, col.block, model, id)); else info.noCol++;
    addIdeLine(info, [id, model, txd || 'generic', def.drawDist, def.flags | 0], def);
    info.sampObjects = (info.sampObjects || 0) + 1;
    info.sampIds.add(id);
  }
}

// The models imported from files that an object (or a pickup) of the project uses: their files go into the mod, and a model line for each. In the mod
// each one has an id and a name of the mod (see modModels): mod.custom maps the id of the project to { id, name }
// The models the objects and pickups use, with the own models that are the far version of one (a piece of a sculpted terrain)
const modelsUsed = (project) => new Set([...project.objects, ...(project.pickups || [])].flatMap(o => (o.lod && o.lod.of === o.model ? [o.model, o.lod.model] : [o.model])));

async function addCustomModels(project, files, info, mod) {
  const cols = new Map();
  const used = modelsUsed(project);
  for (const m of project.customModels || []) {
    if (!used.has(m.id)) continue;
    if (m.missing) { info.failed++; continue; }
    const id = mod.alloc();
    if (!id) { info.failed++; continue; }
    const name = mod.name('c', id);
    const get = async (file) => {
      const mine = heldFiles(m.asset)?.[file.split('.').pop()];              // (of a draft of the AI: in memory)
      if (mine) return new Uint8Array(mine).slice();
      const r = await fetch(`/gta/__sp/${m.asset}/${encodeURIComponent(file)}`);
      if (!r.ok) throw new Error(file);
      return new Uint8Array(await r.arrayBuffer());
    };
    try {
      // a sign follows its Multiplayer base model, which may draw it from both sides: here the sign itself has the two
      const dff = await get(m.dff);
      files.set(name + '.dff', dffWithoutCollision(m.kind === 'picture' ? signAgain(dff, name, true) : dff));
      if (m.txd) files.set(name + '.txd', await get(m.txd));
      let hasCol = false;
      if (m.col) {
        const raw = await get(m.col);
        const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
        const blocks = listColBlocks(buf);
        if (blocks.length) {
          // (a glass that breaks has the two triangles the game looks for)
          const pane = flagsOf(m) & GLASS ? paneOf(dffShape(dff)) : null, made = pane && paneCol(name, pane);
          if (pane) info.panes.add(name);
          const out = made ? cloneColBlock(made.buffer, listColBlocks(made.buffer)[0], name, id) : cloneColBlock(buf, blocks[0], name, id);
          files.set(name + '.col', out);
          cols.set(customName(m.id), { buffer: out.buffer.slice(0), block: { pos: 0, size: out.length } }); // by the name the editor gives it
          hasCol = true;
        }
      }
      if (!hasCol) info.noCol++;
      addIdeLine(info, [id, name, m.txd ? name : 'generic', project.drawDist?.[m.id] ?? m.drawDist, flagsOf(m)], m);
      mod.custom.set(m.id, { id, name });
      if (m.txd) mod.renamed.set(customName(m.id), name);
      info.custom++;
    } catch (err) {
      info.failed++;
      console.warn(m.label, err);
    }
  }
  return cols;
}

// Game data of the mod: textures replaced in the whole map (the TXD of the model, rebuilt), handling lines and view distances
async function addGameData(project, files, info) {
  const byTxd = new Map();
  for (const r of project.retex || []) {
    if (!byTxd.has(r.txd)) byTxd.set(r.txd, []);
    byTxd.get(r.txd).push(r);
  }
  const cache = new Map();
  const load = async (name) => {
    if (!cache.has(name)) {
      const buf = await app.gd.readEntry(name + '.txd');
      cache.set(name, buf ? splitTxd(buf) : null);
    }
    return cache.get(name);
  };
  for (const [txd, list] of byTxd) {
    const base = await load(txd);
    if (!base) { info.texMissing += list.length; continue; }
    const natives = new Map(base.natives);
    for (const r of list) {
      const src = await load(r.srcTxd);
      const chunk = src?.natives.get(r.srcName);
      if (!chunk || !natives.has(r.name)) { info.texMissing++; continue; }
      natives.set(r.name, renameNative(chunk, r.name));
      info.retexed++;
    }
    files.set(txd + '.txd', buildTxd([...natives.values()], base.version));
  }
  // The game's own file with the changed lines in it (a file in the mod replaces the game's: a lone line would leave every other vehicle without handling)
  const changed = Object.entries(project.handling || {});
  if (changed.length) {
    const r = await fetch('/gta/data/handling.cfg');
    if (!r.ok) throw new Error('handling.cfg');
    const wanted = new Map(changed.map(([name, v]) => [name.toUpperCase(), [name.toUpperCase(), ...v].join(' ')]));
    const out = (await r.text()).split(/\r?\n/).map((line) => {
      const parts = line.trim().split(/\s+/);
      return parts.length === 36 && wanted.has(parts[0].toUpperCase()) ? wanted.get(parts[0].toUpperCase()) : line;
    });
    files.set('handling.cfg', fromLatin1(out.join('\r\n')));
    info.handling = changed.length;
  }
  // weapon.dat: the game's own file (a file in the mod replaces the game's) with the changed lines in it; read and written byte by byte
  const wchanged = Object.entries(project.weapons || {});
  if (wchanged.length) {
    const r = await fetch('/gta/data/weapon.dat');
    if (!r.ok) throw new Error('weapon.dat');
    const bytes = new Uint8Array(await r.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const wanted = new Map(wchanged);
    const seen = new Map();
    const out = text.split(/\r?\n/).map((line) => {
      const t = line.trim();
      if (!t || t[0] === '#') return line;
      const parts = t.slice(1).trim().split(/\s+/);
      const skill = t[0] === '$' ? parts[13] : '0';
      const key = `${t[0]}|${parts[0]}|${skill}`;
      return wanted.has(key) ? t[0] + ' ' + wanted.get(key).join('\t') : line;
    });
    files.set('weapon.dat', fromLatin1(out.join('\r\n')));
    info.weapons = wchanged.length;
  }
  // A model that the game already has, defined again with another distance (the last definition wins)
  for (const [id, dist] of Object.entries(project.drawDist || {})) {
    const def = app.gd.models.get(+id);
    if (!def || def.type !== 'objs' || def.source === 'samsp-custom') continue;       // (the own ones: addCustomModels)
    info.ideObjs.push([id, def.model, def.txd, dist, def.flags | 0].join(', '));
  }
  // The panes of glass that break, with the windows of the game: its own file with a line more for each one, before the first line with a star
  // (the game stops reading there)
  if (info.panes.size) {
    const text = latin1(await app.gd.fs.read('data/object.dat')), at = text.search(/^\*/m), lines = [...info.panes].map(paneLine).join('\r\n') + '\r\n';
    files.set('object.dat', fromLatin1(at < 0 ? text.trimEnd() + '\r\n' + lines : text.slice(0, at) + lines + text.slice(at)));
  }
}

// The water of the map: the game's own water.dat with the changes of the project, and the script that puts what the game has no room for
async function addWater(project, files, info) {
  if (!project.waters?.length) return;
  const w = writeWater(parseWater(latin1(await app.gd.fs.read('data/water.dat'))), project.waters);
  if (overLimits(w.used, EXTENDED).length) throw new Error(t('Água demais no projeto: nem o script do mod consegue colocar tudo no jogo. Apague ou simplifique alguns lagos.'));
  files.set('water.dat', fromLatin1(w.text));
  info.waters = project.waters.length;
  if (w.first.length + w.rest.length) files.set(`samsp_${modBase(project)}_water.cs`, waterScript({ first: w.first, rest: w.rest, list: w.used.list }));
}

// The sky and weather: the timecyc.dat the game reads (its own, or the one of the mod shown that wins) with the changes of the project; the
// rest of the file (comments, spaces, the numbers as they are written) stays as it is
async function addSky(project, files, info) {
  if (!skyCount(project.timecyc)) return;
  const base = await skyBase();
  if (!base.file.ok) throw new Error(t('Não deu para ler o timecyc.dat do jogo, e o projeto muda o céu e o clima.'));
  let text;
  try { text = writeTimecycFile(base.file, skyTable(base.file.table, project.timecyc)); }
  catch { throw new Error(t('Não deu para escrever o timecyc.dat com as mudanças do céu e do clima.')); }
  files.set('timecyc.dat', fromLatin1(text));
}

// The radar and the map of the pause menu (ui/radarState.js): the TXD of each square the project changes, drawn again
async function addRadar(project, files, info, say) {
  if (!radarUsed(project.radar)) return;
  const r = await radarFiles(project, say);
  for (const [name, bytes] of r.files) files.set(name, bytes);
}

// The game zones (ui/gameZoneMod.js): the files of the game with the changed zones (the map IPLs among them are written with the buried
// objects, below), the IPL of the new zones, popcycle.dat and the script of the names and the population
const zoneNames = new Set();
async function addZones(project, files, info) {
  zoneNames.clear();
  const zm = await zoneModFiles(project);
  if (!zm) return;
  info.zoneTexts = new Map([...zm.texts].map(([path, text]) => [normPath(path), { path, text }]));
  for (const { path } of info.zoneTexts.values()) zoneNames.add(fileBase(path).toLowerCase());
  if (zm.newIpl) {
    const name = `samsp_${modBase(project)}_zones.ipl`;
    files.set('data/maps/' + name, fromLatin1(zm.newIpl));
    info.dataLines.push(dataLine('IPL', name));
  }
  if (zm.popcycle) files.set('popcycle.dat', fromLatin1(zm.popcycle));
  if (zm.script) files.set(`samsp_${modBase(project)}_zones.cs`, zm.script);
  if (zm.lost) info.zonesLost = zm.lost;
}

// One IDE with the model lines of the textured copies and of the imported models
function writeIde(project, files, info) {
  if (!info.ideObjs.length && !info.ideTimes?.length) return;
  const ide = ['# Generated by SA Map Studio', 'objs', ...info.ideObjs, 'end'];
  if (info.ideTimes?.length) ide.push('tobj', ...info.ideTimes, 'end');
  if (info.ideParents.length) ide.push('txdp', ...info.ideParents, 'end');
  const ideName = 'samsp_' + modBase(project) + '.ide';
  files.set('data/maps/' + ideName, fromLatin1(ide.join('\r\n') + '\r\n'));
  info.dataLines.unshift(dataLine('IDE', ideName));
}

// A line for the game's data files, as the Modloader merges them into gta.dat
const dataLine = (kind, file) => [kind, 'DATA\\MAPS\\' + file.toUpperCase()].join(' ');
const fileBase = (f) => f.split('/').pop();

// The mod's folder is kept by what each file does: modloader/SA Map Studio/<project>/<category>/. The Modloader finds the files by name in any folder
// (and the readme with the IDE and IPL lines stays at the top, with the editor's marker)
function categoryOf(path, races) {
  if (races.has(path)) return 'races'; // (their files have the names of the races, which may be anything)
  const name = path.split('/').pop().toLowerCase();
  if (name === 'readme.txt') return '';
  if (zoneNames.has(name) || /^(info|map)\.zon$|^(cull|tunnels|audiozon)\.ipl$|^popcycle\.dat$|_zones\.(ipl|cs)$/.test(name)) return 'zones';
  if (name.endsWith('.cs')) {
    if (/_(npcs|followers)\d+\.cs$/.test(name)) return 'npcs';
    if (/_pickups\d+\.cs$/.test(name)) return 'pickups';
    if (/_checkpoints\d+\.cs$/.test(name)) return 'checkpoints';
    if (/_icons\d+\.cs$/.test(name)) return 'mapicons';
    if (/_world\.cs$/.test(name)) return 'world';
    if (/_(movers|routes|gates)\d+\.cs$|_tilts\.cs$/.test(name)) return 'objects';
    if (/_water\.cs$/.test(name)) return 'water';
    if (/_roadblocks\.cs$/.test(name)) return 'traffic';
    if (/_areas\d+\.cs$/.test(name)) return 'areas';
    if (/_seq\d+\.cs$/.test(name)) return 'sequences';
    return 'vehicles'; // the parked cars (tuning, paintjob, doors)
  }
  if (name === 'handling.cfg') return 'vehicles';
  if (name === 'object.dat') return 'objects';
  if (name === 'weapon.dat') return 'weapons';
  if (name === 'water.dat') return 'water';
  if (name === 'timecyc.dat') return 'world';
  if (/^radar\d+\.txd$/.test(name)) return 'radar';     // (the Modloader takes a TXD of gta3.img by its name, in any folder)
  if (/^nodes\d+\.dat$/.test(name)) return 'traffic/gta3.img'; // (the Modloader takes the paths only inside a folder that stands for an IMG)
  if (name === 'roadblox.dat') return 'traffic';
  if (name.endsWith('.txd') && !name.startsWith('samsp_')) return 'textures'; // a game texture file with textures replaced
  return 'objects'; // models, collisions, IDE, IPL (new and the game's own that were changed)
}

// races: the scripts of the races among them
function organize(files, races) {
  const out = new Map();
  for (const [path, bytes] of files) {
    const dir = categoryOf(path, races);
    out.set(dir ? `${dir}/${path.split('/').pop()}` : path, bytes);
  }
  return out;
}

// Of two mods with the same IPL of the game, the Modloader uses the last one of its own table, and where a file goes in it depends on its
// path (readOrder): when another mod has one of the files of this one, they go to a folder where this one is the last
async function winningFolder(project, files) {
  const mine = [...files.keys()].filter(f => /\.(ipl|zon)$|(^|\/)popcycle\.dat$/i.test(f) && app.gd.layer?.paths.has(fileName(f).toLowerCase()));
  if (!mine.length) return files;
  const scan = await scanGameMods().catch(() => null);
  const others = (scan?.mods || []).filter(m => !m.off && m.files.some(([rel, , , flag]) => !flag && mine.some(f => fileName(f).toLowerCase() === fileName(rel).toLowerCase())));
  if (!others.length) return files;
  for (let n = 1; n <= 500; n++) {
    const dir = n === 1 ? '' : `${n}/`, out = new Map([...files].map(([f, bytes]) => [mine.includes(f) ? f.replace(/[^/]+$/, dir + '$&') : f, bytes]));
    if (mine.every(f => sceneWinner(scan, project, fileName(f), [...out.keys()]) === EDITOR)) return out;
  }
  return files;
}
// The folder of the mod whose IPL of that name the game uses (the one of this editor: EDITOR), with these files in the mod of the project,
// or with the ones that are installed. '': the file is not one of the game, or no mod has it
const EDITOR = 'SA Map Studio';
export function sceneWinner(scan, project, name, files = null) {
  const folders = [project.name, project.installedAs || project.name].map(n => modFolder(n) + '/');
  const group = { folder: EDITOR, priority: scan.group.priority, files: !files ? scan.group.files
    : scan.group.files.filter(([rel]) => !folders.some(f => rel.startsWith(f))).concat(files.map(f => [folders[0] + f, 0, 0, /_stream\d+\.ipl$/i.test(f) ? 1 : 0])) };
  const path = app.gd.layer?.paths.get(name.toLowerCase());
  return (path && filesAt(readOrder([...scan.mods.filter(m => !m.off), group].sort(installOrder)), path).pop()?.mod.folder) || '';
}
// Whether the mod of the project that is in the game has that file
export const hasInstalled = (scan, project, name) => scan.group.files.some(([rel]) => [project.name, project.installedAs || project.name].some(n => rel.startsWith(modFolder(n) + '/')) && fileName(rel).toLowerCase() === name);

// The mod's own tag, from the permanent id of the project: `num` (a number that is not 0) for its shared variables, `str` (4 letters) for the names of its
// files and models. Two mods never share a file name (the Modloader finds the files by name in every mod: "Minha casa" and "Minha_casa" had the same ones)
export function modTag(project) {
  let id = project.modId;
  if (!MOD_ID_RE.test(id || '')) {
    let h = 0x811c9dc5;
    for (const ch of String(project.name || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    id = h.toString(16).padStart(8, '0').repeat(2);
  }
  return { num: parseInt(id.slice(0, 7), 16) || 1, str: (parseInt(id.slice(7, 15), 16) % 1679616).toString(36).padStart(4, '0') };
}
const modBase = (project) => sanitize(project.name) + '_' + modTag(project).str;

// The files of the races (without the extension): samsp_<name of the race>_<tag of the mod>, as the mod's folder already has the name of the project. A name
// loses its accents, and one without a letter left is race<its place>; a name that is taken gets a number
export function raceFiles(project, races) {
  const used = new Set();
  return races.map(({ race }, k) => {
    const name = String(race.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').slice(0, 40).replace(/^[_-]+|[_-]+$/g, '') || `race${k + 1}`;
    let free = name;
    for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name}_${n}`;
    used.add(free.toLowerCase());
    return `samsp_${free}_${modTag(project).str}`;
  });
}

// The ids of the models the mod brings (textured copies and imported models) are ids that no model of the game uses, and those are the same for every mod:
// two mods with the same id swapped their models or brought the game down. Each mod starts at a place of its own among them (from its tag) and skips the
// ids that the other mods of this editor installed in the game use (read from their IDE files)
// and the ones of every other mod in the Modloader folder, on or off (read with the game data: see world/gameMods.js)
async function otherModsIds(project) {
  const taken = new Set();
  try { for (const id of (await modIds(await scanGameMods(), app.gd.fs)).keys()) taken.add(id); } catch { for (const id of app.gd.modIds.keys()) taken.add(id); }
  for (const [m, ids] of await editorModsIds()) if (!isModOf(project, m)) for (const id of ids) taken.add(id);
  return taken;
}
const isModOf = (project, m) => (m.id ? m.id === project.modId : [modFolder(project.name), modFolder(project.installedAs || project.name)].includes(m.folder));

// The new models a mod takes to the game. gta_sa.exe keeps the common models in a list of 14000 places and its own ones use 13984; of the ones that
// show at some hours it has 169 and uses 160. Each line of an IDE takes one more, the ones that define a model of the game again too, and past the
// end the game writes over other data: with 25 it closes while loading, with 16 it opens. A limit adjuster takes the limit away
export const MODEL_ROOM = { common: 16, timed: 9 };
// alone: in a game without the other mods
export function newModels(project, alone = false) {
  const n = { common: 0, timed: 0, parts: { own: 0, samp: 0, look: 0, dist: 0, mods: 0 } };
  const add = (part, hours) => { n[hours ? 'timed' : 'common']++; n.parts[part]++; };
  const used = modelsUsed(project);
  for (const m of project.customModels || []) if (used.has(m.id) && !m.missing) add('own', hasHours(m));
  for (const id of used) if (fromSamp(project, id)) add('samp', hasHours(app.gd.models.get(id)));
  for (const g of texturedGroups(project).values()) add('look', hasHours(g.def));
  for (const id of Object.keys(project.drawDist || {})) { const def = app.gd.models.get(+id); if (def?.type === 'objs' && def.source !== 'samsp-custom') add('dist', false); }
  n.mine = n.over = n.common > MODEL_ROOM.common || n.timed > MODEL_ROOM.timed;         // too many with this project alone
  if (alone) return n;
  for (const d of app.gd.models.values()) if (d.mod && d.mod !== 'SA-MP' && (d.type === 'objs' || d.type === 'tobj')) add('mods', d.type === 'tobj');
  for (const [m, ids] of idsInGame) if (!isModOf(project, m)) for (const id of ids) add('mods', ids.timed?.has(id));
  n.over = n.common > MODEL_ROOM.common || n.timed > MODEL_ROOM.timed;
  return n;
}
export const LIMITS_URL = 'https://github.com/GTAmodding/III.VC.SA.LimitAdjuster';
export const LIMITS_NAME = 'Open Limit Adjuster';
// The limits of the original game the project goes past (each one: what, how many, room), for the warnings. Open Limit Adjuster takes them
// away (its AtomicModels and TimeModels): the water has its own script (formats/cleoWater.js)
export const limitsHit = (n) => [
  n.common > MODEL_ROOM.common && t('modelos novos: {0} (cabem {1})', n.common, MODEL_ROOM.common),
  n.timed > MODEL_ROOM.timed && t('modelos que aparecem só em certas horas: {0} (cabem {1})', n.timed, MODEL_ROOM.timed),
].filter(Boolean);

// The ids the mods of this editor that are in the game use: [[mod, ids]]
let idsInGame = [];
export const installedIds = (project) => idsInGame.filter(([m]) => isModOf(project, m)).flatMap(([, ids]) => [...ids]);
export const readInstalledIds = () => editorModsIds().then((list) => { idsInGame = list; });
async function editorModsIds() {
  const out = [];
  let mods = [];
  try { mods = (await postJSON('/api/sp/list', {})).mods || []; } catch { return out; }
  for (const m of mods) {
    const taken = new Set();
    out.push([m, taken]);
    for (const root of ['modloader/SA Map Studio/' + m.folder, 'modloader/' + m.folder]) {
      const get = async (path) => {
        try {
          const r = await fetch('/gta/' + [...root.split('/'), ...path.split('/')].map(encodeURIComponent).join('/'), { cache: 'no-store' });
          return r.ok ? await r.text() : null;
        } catch { return null; }
      };
      const readme = await get('README.txt');
      if (readme == null) continue;
      for (const [, file] of readme.matchAll(/^IDE DATA\\MAPS\\(\S+)\s*$/gim)) {
        const ide = (await get('objects/' + file)) ?? (await get('data/maps/' + file));
        let objs = false;                                             // (the models with hours are in their own list)
        for (const line of (ide || '').split(/\r?\n/)) {
          const l = line.trim().toLowerCase();
          if (l === 'objs' || l === 'tobj') objs = l;
          else if (l === 'end') objs = false;
          else if (objs && parseInt(l, 10) > 0) { taken.add(parseInt(l, 10)); if (objs === 'tobj') (taken.timed ||= new Set()).add(parseInt(l, 10)); }
        }
      }
      break;
    }
  }
  return out;
}
// Where the guards and the enemies of the other mods installed in the game are in the shared lists of the game (see modSlots): what each one
// wrote after its hash when it was built (base.count of the guards, then of the enemies), or (built before that) the place of its tag
async function otherModsSlots(project) {
  const taken = { g: [], e: [] };
  let mods = [];
  try { mods = (await postJSON('/api/sp/list', {})).mods || []; } catch { return taken; }
  const mine = new Set([modFolder(project.name), modFolder(project.installedAs || project.name)]);
  for (const m of mods) {
    if ((project.modId && m.id === project.modId) || (!m.id && mine.has(m.folder))) continue; // this project's own mod
    const at = /\+(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(m.hash || '');
    if (at) {
      if (+at[2]) taken.g.push([+at[1], +at[2]]);
      if (+at[4]) taken.e.push([+at[3], +at[4]]);
      continue;
    }
    const g = Math.min(300, m.guards | 0), e = Math.min(300, m.enemies | 0);
    if (!g && !e) continue;
    const s = tagSlots(modTag({ modId: m.id, name: m.name }).num, g, e);
    if (g) taken.g.push([s.gbase, g]);
    if (e) taken.e.push([s.ebase, e]);
  }
  return taken;
}
// What this mod writes after its hash (see hashPart): where its guards and enemies are, for the mods built after it
const slotsOf = (info) => (info?.slots && (info.slots.guards || info.slots.enemies) ? `+${info.slots.gbase}.${info.slots.guards}.${info.slots.ebase}.${info.slots.enemies}` : '');
async function modModels(project) {
  const tag = modTag(project);
  const taken = await otherModsIds(project), others = taken.size;
  const pool = [];
  for (let id = 18631; id <= 19999; id++) pool.push(id);
  for (let id = 18630; id >= 12000; id--) pool.push(id);
  // free: no model of the game (the imported models of the project have ids of the editor only)
  const free = pool.filter(id => { const def = app.gd.models.get(id); return !def || def.source === 'samsp-custom'; });
  let k = free.length ? tag.num % free.length : 0, left = free.length;
  return {
    custom: new Map(), renamed: new Map(), others, // (how many models the other mods add)
    alloc() {
      while (left-- > 0) {
        const id = free[k];
        k = (k + 1) % free.length;
        if (!taken.has(id)) { taken.add(id); return id; }
      }
      return 0;
    },
    name: (kind, id) => 'samsp_' + tag.str + kind + id,
  };
}

// The removed ground vegetation: the faces of each terrain model, by the COL archive the game reads the model from, and the surface
// each vegetation surface becomes (chosen from the game's own surfinfo.dat, plants.dat and procobj.dat). null when nothing was removed.
async function vegPlan(project) {
  const byModel = new Map(), byCol = new Map();
  for (const r of project.vegRemoved || []) {
    if (!r.model || !r.faces?.length) continue;
    if (!byModel.has(r.model)) byModel.set(r.model, { colFile: r.colFile, faces: new Set() });
    r.faces.forEach(f => byModel.get(r.model).faces.add(f));
  }
  if (!byModel.size) return null;
  const index = await colIndex(app.gd);
  for (const [model, { colFile, faces }] of byModel) {
    const file = index.get(model)?.file || colFile;
    if (!byCol.has(file)) byCol.set(file, new Map());
    byCol.get(file).set(model, faces);
  }
  return { byModel, byCol, swaps: await vegSurfaceSwaps(app.gd.fs) };
}

// A textured copy of a terrain model keeps the vegetation removed from the model
function vegPatched(bytes, model, name, veg) {
  const faces = veg?.byModel.get(String(model).toLowerCase())?.faces;
  return faces ? patchColFaces(bytes, new Map([[name.toLowerCase(), faces]]), veg.swaps).bytes : bytes;
}

// The collisions of the models of the mod in one file, as the archives of the game. The game has 255 places for such files and uses 252: with a file
// for each model it closed while loading from the fourth model on (seen in the game: its list of collisions was full)
function joinCols(files, name) {
  const cols = [...files].filter(([f]) => f.endsWith('.col'));
  if (!cols.length) return;
  const out = new Uint8Array(cols.reduce((n, [, b]) => n + b.length, 0));
  let at = 0;
  for (const [f, b] of cols) { out.set(b, at); at += b.length; files.delete(f); }
  files.set(name + '.col', out);
}

// Room for the collisions of the mod: while it loads, the game fills 10145 of its 10150 places with the ones of its own map, and only then gives
// back the ones of the far versions of the buildings (LODs), which take the collision of the near one (191 models, the same ones this finds:
// read in the memory of the game). So the archives with most of them go into the mod without these collisions nobody uses.
// need: the new models of this mod and of the other ones
async function trimLodCols(files, need) {
  const index = await colIndex(app.gd), far = new Set(), byFile = new Map();
  for (const cell of app.streamer.grid.values()) for (const i of cell) if (i.lodRef) far.add(i.lodRef.def.model.toLowerCase());
  for (const name of far) {
    const file = index.get(name)?.file;
    if (file) byFile.set(file, (byFile.get(file) || 0) + 1);
  }
  for (const [file] of [...byFile].sort((a, b) => b[1] - a[1])) {
    if (need <= 0) break;
    const made = files.get(fileBase(file)), raw = made ? made.slice().buffer : await app.gd.readEntry(file);
    if (!raw) continue;
    const all = listColBlocks(raw), keep = all.filter(b => !far.has(b.name));
    const out = new Uint8Array(keep.reduce((n, b) => n + b.size, 0));
    let at = 0;
    for (const b of keep) { out.set(new Uint8Array(raw, b.pos, b.size), at); at += b.size; }
    files.set(fileBase(file), out);
    need -= all.length - keep.length;
  }
}

// The COL archives of the terrain models whose vegetation was removed go into the mod with another surface on those faces
async function patchVegetationCols(files, info, veg) {
  if (!veg) return;
  for (const [colFile, models] of veg.byCol) {
    try {
      const buf = await app.gd.readEntry(colFile);
      if (!buf) { info.failed++; continue; }
      const res = patchColFaces(buf, models, veg.swaps);
      if (res.patched > 0) {
        files.set(fileBase(colFile), res.bytes);
        info.vegCols++;
        info.vegFaces += res.patched;
      }
    } catch (err) {
      info.failed++;
      console.warn(colFile, err);
    }
  }
}

// The streets of the game with the ones of the project: only the NODES files that change, and the list of the road blocks of the police
async function addTraffic(project, files, info) {
  if (!trafficCount(project.traffic)) return;
  const net = await loadNet(app.gd);
  if (!net || (project.traffic.base && project.traffic.base !== net.print)) throw new Error(t('As ruas deste projeto foram feitas sobre outros arquivos de trânsito (de outro mod). Elas não podem ser mudadas nem exportadas aqui.'));
  net.setDiff(project.traffic);
  const made = net.compile(await roadblockFile(app.gd));
  if (made.full.length) throw new Error(t('Uma região do mapa tem mais trechos de rua do que o jogo aceita. Tire ruas dela na ferramenta Trânsito.'));
  for (const [area, bytes] of made.files) files.set(`nodes${area}.dat`, bytes);
  if (made.roadblocks) {
    files.set('roadblox.dat', made.roadblocks);
    files.set(`samsp_${modBase(project)}_roadblocks.cs`, roadblockScript(made.roadblocks));
  }
  info.traffic = trafficCount(project.traffic);
}

export async function buildFiles(project, say = () => {}) {
  const files = new Map(); // path inside the mod -> Uint8Array
  const info = { limits: newModels(project).mine, objects: 0, vehicles: 0, skipped: 0, buried: 0, patched: 0, failed: 0, moved: 0, dataLines: [], ideObjs: [], ideParents: [], panes: new Set(), custom: 0, cloned: 0, retexed: 0, handling: 0, weapons: 0, noCol: 0, texMissing: 0, vegCols: 0, vegFaces: 0 };
  const mod = await modModels(project);
  const customCols = await addCustomModels(project, files, info, mod);
  await addSampModels(project, files, info, say);
  const veg = await vegPlan(project);
  const clones = await buildClones(project, files, info, say, mod, customCols, veg);
  joinCols(files, mod.name('col', ''));
  // The objects of an imported model take its id and name in the mod; one whose model could not go into the mod is left out (the game has no such model)
  const lost = new Set(), own = new Set(project.customModels.map(m => m.id));
  for (const o of project.objects) {
    if (!own.has(o.model) || clones.has(o.uid)) continue;
    if (mod.custom.has(o.model)) clones.set(o.uid, mod.custom.get(o.model)); else lost.add(o);
  }
  await addGameData(project, files, info);
  await patchVegetationCols(files, info, veg);
  if (files.has(mod.name('col', '') + '.col')) await trimLodCols(files, info.ideObjs.length + (info.ideTimes?.length || 0) + mod.others);
  await addWater(project, files, info);
  await addSky(project, files, info);
  await addZones(project, files, info);
  await addTraffic(project, files, info);
  await addRadar(project, files, info, say);
  writeIde(project, files, info);
  const plan = attachPlan(project, lost);
  const { byFile, moved, movedObjects } = removedTargets(project, plan.kids);
  info.moved = moved;
  const carPlan = new Map(); // no car generators: the cars are made by a script (unique, and back at their place when destroyed)
  const carsDone = new Set(project.vehicles.filter(v => app.gd.models.get(v.model)?.type === 'cars')); // so the IPL does not list them
  for (const [file, e] of byFile) {
    try {
      if (e.bin) {
        const buf = await app.gd.readEntry(file);
        if (!buf) throw new Error('missing');
        const r = buryInBinaryIpl(buf, e.idx, e.moves);
        let out = new Uint8Array(r.buffer);
        const gens = carPlan.get(file);
        if (gens) {
          carPlan.delete(file);
          const withCars = addCarGens(r.buffer, gens);
          if (withCars) { out = withCars; gens.forEach(v => carsDone.add(v)); }
        }
        files.set(fileBase(file), out);
        info.buried += r.done;
      } else {
        const zoned = info.zoneTexts?.get(normPath(file));
        if (zoned) info.zoneTexts.delete(normPath(file));
        const text = zoned ? zoned.text : latin1(await app.gd.fs.read(file));
        files.set(file.replace(/^\/+/, ''), fromLatin1(buryInTextIpl(text, e.idx, e.moves)));
        info.buried += e.idx.size;
      }
      info.patched++;
    } catch (err) {
      info.failed++;
      console.warn(file, err);
    }
  }
  // the files of the zones that had no buried objects
  for (const { path, text } of info.zoneTexts?.values() || []) files.set(path.replace(/^\/+/, ''), fromLatin1(text));
  // The cars in areas where no other change was made
  for (const [file, gens] of carPlan) {
    try {
      const buf = await app.gd.readEntry(file);
      const out = buf && addCarGens(buf, gens);
      if (!out) continue;
      files.set(fileBase(file), out);
      gens.forEach(v => carsDone.add(v));
      info.patched++;
    } catch (err) { console.warn(file, err); }
  }
  setModNumber(modTag(project).num);
  const { movers, gates } = await addScripts(project, files, info, { mod, clones, lost, plan });
  const created = buildNewIpl(project, clones, new Set([...movedObjects, ...movers, ...gates, ...lost, ...plan.kids]), carsDone, mod.custom);
  Object.assign(info, { objects: created.objects, vehicles: created.vehicles + carsDone.size, skipped: created.skipped });
  if (created.objects || created.vehicles || created.doors) {
    // The Modloader only loads an IPL that has a matching gta.dat line. A gta.dat file in the mod would REPLACE the game's own
    // (the game then loads no models), so the line goes into the mod's readme, which the Modloader reads and merges
    files.set('data/maps/' + newIplName(project), fromLatin1(created.text));
    info.dataLines.push(dataLine('IPL', newIplName(project)));
    if (created.tilts.length) files.set(`samsp_${modBase(project)}_tilts.cs`, tiltsScript(created.tilts));
  }
  // what the live test needs to know of this mod (see liveMap)
  const looks = new Map([...texturedGroups(project)].map(([key, g]) => [key, clones.get(g.objects[0].uid)]).filter(([, c]) => c));
  info.needs = neededMods(project);
  return { files: await winningFolder(project, organize(files, new Set(info.races.map(r => r.file + '.cs')))), info, made: { mod, looks, sampIds: info.sampIds } };
}

// Objects that move, pickups, characters, radar icons, checkpoints and the world settings: scripts of the same mod.
// live(category, make): the copies of them for the live test (see liveScripts), without the races and the world settings
async function addScripts(project, files, info, { mod, clones, lost, plan, live = null }) {
  const base = modBase(project);
  const movers = project.objects.filter(o => isMover(o) && isMapObject(o) && !o.gate && !lost.has(o));
  const routes = movers.filter(o => isRoute(o));
  const gates = project.objects.filter(o => isGate(o) && isMapObject(o) && !lost.has(o));
  const putScripts = (name, list, varsOf, make, budget, file = name) => {
    chunkByVars(list, varsOf, budget).forEach((part, k) => files.set(`samsp_${base}_${file}${k + 1}.cs`, live ? live(name, () => make(part)) : make(part)));
  };
  // The vehicles of the project: a script makes each one (unique; it comes back at its place when destroyed)
  // (the objects attached to a vehicle or to an object that moves go with it, made by the same script: see attachPlan)
  // (a train is made by the game with its carriages, on the rail of the editor, facing the way the editor shows it: see trainPlan; the
  // game never makes a carriage alone, so one is left out)
  const trainDir = new Map();
  for (const v of project.vehicles) if (TRAIN_TYPES[v.model] !== undefined) trainDir.set(v.uid, (await trainPlan(v)) || { dir: 1 });
  putScripts('vehicles', project.vehicles.filter(v => app.gd.models.get(v.model)?.type === 'cars' && !isCarriage(v.model)).map(v => ({
    model: v.model, x: v.x, y: v.y, z: v.z, rz: v.rz, color1: v.color1 ?? -1, color2: v.color2 ?? -1, comps: v.components || [], paintjob: v.paintjob ?? -1,
    indestructible: !!v.indestructible, npcLock: !!v.npcLock, respawn: Math.max(1, +v.spRespawn || 30), kids: kidsFor(plan, v, true, clones),
    train: trainDir.has(v.uid) ? { type: TRAIN_TYPES[v.model], cars: TRAIN_CARS[v.model], ...trainDir.get(v.uid) } : null,
  })), (e) => 4 + e.kids.length, vehiclesScript);
  // (an old movement of two points follows a route too: there and back, from the start; the actions ask only for the ones of `routes`, the first ones)
  putScripts('movers', [...routes, ...movers.filter(o => !isRoute(o))].map((o, rid) => {
    const c = clones.get(o.uid), tr = routeTrack(o, 'sp');
    return { rid, model: c ? c.id : o.model, pts: tr.pts.map(p => ({ pose: { x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz }, stop: p.stop, wait: p.wait, time: p.time })), repeat: tr.repeat,
      auto: tr.start === 'load', kids: kidsFor(plan, o, false, clones) };
  }), () => ROUTE_VARS, routesScript, undefined, 'routes');
  // The menus of pickups and checkpoints: their texts go into the game's text table under keys of this mod
  let menuKeys = 0;
  const tag = (parseInt(String(project.modId || '').slice(0, 8), 16) || 0) % 46656;
  const key = () => ('Z' + tag.toString(36).padStart(3, '0') + (menuKeys++).toString(36).padStart(3, '0')).toUpperCase();
  const hint = gameText(t('Escolher: ~k~~PED_SPRINT~ Sair: ~k~~VEHICLE_ENTER_EXIT~'), true);
  // An action: the messages when the player cannot pay or save (in the language of the editor), and whether the vehicle it gives is one the game has (one that
  // is not is left out of the action: see giveVehicleOk)
  const poorText = gameText(t('Dinheiro insuficiente'), true), noSaveText = gameText(t('Não é possível salvar agora'), true);
  info.badVehicles = 0;
  const cams = project.cameras || {};
  const prep = (act, areaName = '') => {
    if (!act) return act;
    const out = { ...act, poorText, noSaveText };
    if (act.type === 'vehicle') {
      out.carOk = app.gd.models.get(act.model)?.type === 'cars';
      if (!giveVehicleOk(act.model, out.carOk)) info.badVehicles++;
    }
    // a gate of the mod: its place among the gates (cleoGates.js takes the request)
    if (act.type === 'gate') out.gateId = gates.findIndex(o => o.uid === act.target);
    // an object of the mod that moves by stages: its place among them (cleoRoutes.js takes the request)
    if (act.type === 'route') out.routeId = routes.findIndex(o => o.uid === act.target);
    // the camera: a shot or a movement of the project (the first and last points of a movement), or the action's own place
    if (act.type === 'camera') {
      const shot = (cams.shots || []).find(c => c.id === act.cam), path = (cams.paths || []).find(c => c.id === act.cam);
      const v = (p) => [p.x, p.y, p.z];
      if (shot) out.shot = { pos: v(shot.pos), look: v(shot.look) };
      else if (path?.keys?.length) {
        const k0 = path.keys[0], k1 = path.keys[path.keys.length - 1];
        out.shot = { pos: v(k0.pos), look: v(k0.look), to: v(k1.pos), toLook: v(k1.look), time: Math.max(1, path.keys.slice(1).reduce((n, kk) => n + (kk.time | 0), 0)) };
      } else out.shot = { pos: [act.x, act.y, act.z], look: [act.lx, act.ly, act.lz] };
    }
    // the words of the texts: the area's name; the player is CJ ({speed} is filled in the game)
    if (out.text) out.text = out.text.split('{area}').join(areaName).split('{player}').join('CJ');
    return out;
  };
  const menuOf = (item) => {
    const m = item.menu;
    if (!m || !m.on || !m.options?.length) return null;
    return {
      title: (m.title || gameText(t('Escolha'))).slice(0, MENU_TEXT_MAX), titleKey: key(), hint,
      options: m.options.slice(0, 12).map(o => ({ ...prep(o), key: key(), row: ((o.label || '').trim() || gameText(t(actionName(o.type))) || o.type).slice(0, MENU_TEXT_MAX) + (o.price > 0 ? ` $${o.price}` : '') })),
    };
  };
  putScripts('gates', gates.map((o, gid) => {
    const c = clones.get(o.uid), g = o.gate, r = gateOpenRot(o);
    return { gid,
      model: c ? c.id : o.model, x: o.x, y: o.y, z: o.z, rx: o.rx || 0, ry: o.ry || 0, rz: o.rz || 0, ox: g.ox, oy: g.oy, oz: g.oz, orx: r.rx, ory: r.ry, orz: r.rz,
      time: g.time, closeDelay: g.closeDelay, trigger: g.trigger, vk: g.spKey, range: g.range, sound: g.sound, kids: kidsFor(plan, o, false, clones),
    };
  }), (e) => GATE_VARS + e.kids.length, gatesScript);
  // A pickup's model in the game: an imported model takes its id in the mod, a model of SA-MP must have gone into the mod; with none the script would wait
  // for the model for ever (0: left out)
  const pickupModel = (m) => {
    const def = app.gd.models.get(m);
    if (!def) return 0;
    if (def.source === 'samsp-custom') return mod.custom.get(m)?.id || 0;
    return fromSamp(project, m) && !info.sampIds.has(m) ? 0 : m;
  };
  const pickups = (project.pickups || []).filter(p => pickupModel(p.model));
  info.badPickups = (project.pickups || []).length - pickups.length;
  putScripts('pickups', pickups.map(p => ({
    model: pickupModel(p.model), type: p.type === 3 || p.model === 1212 ? 3 : 2, x: p.x, y: p.y, z: p.z, action: prep(p.action), menu: menuOf(p),
  })), (p) => (usesMenuOrAction(p) ? 3 : 2), pickupsScript, 22);
  // As many scripts as needed: the NPCs that follow or chase (they share the door logic) go apart from the others, which fit more per script
  const allNpcs = (project.actors || []).map(a => ({
    skin: a.skin, x: a.x, y: a.y, z: a.z, rz: a.rz, invulnerable: !!a.invulnerable, health: npcHealth(a.health), anim: a.weapon ? null : a.anim,
    weapon: a.weapon | 0, role: a.role || 'neutral', follow: !!a.follow, speedPct: Math.max(100, Math.min(200, Math.round(+a.speedPct || 100))), ammoInfinite: a.ammoInfinite !== false, ammo: Math.max(1, Math.round(+a.ammo || 100)), runFast: a.runFast !== false, respawn: a.invulnerable ? 0 : Math.max(0, +a.respawn || 0),
  }));
  // A skin the singleplayer game does not have brought the game down: those NPCs are left out. An animation with a name too long for the game is not played
  const npcs = allNpcs.filter(npcSkinOk);
  info.badSkins = allNpcs.length - npcs.length;
  info.longAnims = npcs.filter(n => !npcAnimOk(n.anim)).length;
  let guardCount = 0;
  for (const n of npcs) n.gid = n.role === 'guard' && guardCount < 300 ? guardCount++ : -1;
  for (const n of npcs) n.guardTotal = guardCount;
  // the enemies are numbered too: the protectors find them through shared variables
  let enemyCount = 0;
  for (const n of npcs) n.eid = n.role === 'enemy' && enemyCount < 300 ? enemyCount++ : -1;
  for (const n of npcs) n.enemyTotal = enemyCount;
  // where this mod's guards and enemies start in the shared lists of the game (see modSlots)
  // (away from the places the other mods installed in the game use)
  const slots = modSlots(modTag(project).num, guardCount, enemyCount, guardCount || enemyCount ? await otherModsSlots(project) : {});
  info.slots = { ...slots, guards: guardCount, enemies: enemyCount };
  for (const n of npcs) Object.assign(n, slots);
  putScripts('npcs', npcs.filter(n => !npcTravels(n)), npcVars, actorsScript, ACTORS_BUDGET);
  putScripts('followers', npcs.filter(npcTravels), npcVars, actorsScript, ACTORS_BUDGET);
  // The game keeps a table of 128 places for the tasks scripts give to characters and fails when it is full: this script watches it (see taskGuardScript)
  const guard = () => taskGuardScript(modTag(project).num);
  if (npcs.length) files.set(`samsp_${base}_npcs0.cs`, live ? live('npcs', guard) : guard());
  // The races: one script each (start, countdown, laps and time); their points are not ordinary checkpoints
  const raceText = (key) => gameText(t(key), true).replace(/%/g, '');
  const races = live ? [] : raceList(project), raceFile = raceFiles(project, races);
  info.races = races.map(({ race }, k) => ({ uid: race.uid, file: raceFile[k], name: raceName(race, k) })); // the server keeps their records when the mod is installed again
  const gridZ = races.length ? await raceGround(project) : null;
  races.forEach(({ race, pts }, k) => {
    // Alone, the player starts at the pole position, in the middle; with rivals (race.npcs) the player takes the first place of the grid and
    // they take the next ones. The vehicle the player came in waits behind the grid, with an empty row between, when the race gives a new one
    const rivals = Math.max(0, Math.min((race.gridCount | 0) - 1, race.npcs | 0));
    const spot = (g) => ({ x: g.x, y: g.y, z: g.z, a: g.angle });
    const grid = startGrid(race, pts, gridZ, rivals).map(spot);
    const rows = Math.ceil((rivals + 1) / Math.max(1, race.gridCols | 0));
    const park = spot(raceGrid({ ...race, gridCount: rows + 2, gridCols: 1 }, pts, gridZ)[rows + 1]);
    // at the end the player goes back to the start, out of its marker: to the slot right behind the one the player started in (the rivals
    // are gone by then)
    const model = giveVehicleOk(race.gridModel) ? race.gridModel : 0;
    const cols = Math.max(1, race.gridCols | 0);
    const back = race.backToStart === false ? null
      : spot(rivals ? raceGrid({ ...race, gridCount: cols + 1 }, pts, gridZ)[cols] : raceGrid({ ...race, gridCount: 2, gridCols: 1 }, pts, gridZ)[1]);
    // the prize of each place the player can finish in (no score in Singleplayer)
    const prizes = Array.from({ length: rivals + 1 }, (_, i) => racePrizes(race, rivals + 1)[i]).map(p => (p && !racePrizeEmpty({ ...p, score: 0 }) ? { ...p, score: 0 } : null));
    files.set(`${raceFile[k]}.cs`, raceCleoScript({
      pts: pts.map(c => ({ x: c.x, y: c.y, z: c.z, r: c.size, air: pointAir(c) })), loop: race.mode === 'circuit', laps: race.laps,
      slot: grid[0], rivals: grid.slice(1), park, back, category: race.category || 'land',
      model, limit: race.timeLimit, nitro: !!race.nitro && (race.category || 'land') === 'land',
      prizes, level: race.npcLevel, intro: race.intro !== false, god: !!race.god, traffic: race.traffic, wanted: race.wanted, stall: race.stall,
      text: {
        pos: raceText('Posição'), lap: raceText('Volta'), point: raceText('Ponto'), time: raceText('Tempo'), best: raceText('Melhor volta'), progress: raceText('Progresso'),
        left: raceText('Restam'), go: raceText('Vai!'), done: raceText('Fim da corrida!'), timeout: raceText('Fim do tempo'),
        stall: raceText('Corrida cancelada'), stallWhy: gameText(t('Você ficou {0} segundos sem avançar na corrida.', race.stall), true).replace(/%/g, ''),
        prizes: prizes.map(p => (p ? gameText(t('Prêmio: %s'), true).replace('%s', prizeText(p, (key, ...a) => gameText(t(key, ...a), true))).replace(/%/g, '') : '')),
        record: raceText('Melhor tempo'), newRecord: raceText('Novo recorde!'), oldRecord: raceText('Recorde anterior'), lapRecord: raceText('Volta recorde'), oldLapRecord: raceText('Volta recorde anterior'),
      },
      stats: raceRecords(race, k, { file: raceFile[k], points: pts.length, rivals, prizes }),
    }));
  });
  // The sequences of objectives: one script each (its start marker, its steps in order, the game's $ONMISSION while it runs). The vehicles and
  // pickups of the project are made by their own scripts: a step takes any vehicle of its vehicle's model and its pickup by the place
  const camHas = (id) => [...(cams.shots || []), ...(cams.paths || [])].some(c => c.id === id && (c.pos || c.keys?.length));
  (live ? [] : project.sequences || []).forEach((s, k) => {
    const acts = (list) => list.filter(ac => seqActionOk(ac.type, 'sp')).map(ac => prep(ac, s.name));
    const steps = s.steps.map(st => {
      const area = usesArea(st) && project.kindOf(st.area) === 'areas' ? project.find(st.area) : null;
      const place = stepPlace(project, st), veh = st.type === 'vehicle' && st.vehicle && project.kindOf(st.vehicle) === 'vehicles' ? project.find(st.vehicle) : null;
      const ms = Math.round(st.seconds * 1000);
      return {
        type: st.type, text: st.text.split('{player}').join('CJ').replace(/[{}]/g, ''), textTime: st.textTime, place, r: Math.max(1, st.size / 2),
        shape: area ? streamerShape(area, area, { x: 0, y: 0, z: 0 }) : null, models: st.type === 'vehicle' ? (veh ? [veh.model] : st.vehicle ? [] : st.models) : [],
        ms, failMs: Math.round(stepLimit(st) * 1000), failDeath: st.failDeath, failVehicle: st.failVehicle && leaveOk(st), marker: st.marker,
        color: st.type === 'vehicle' ? 'blue' : 'yellow', scene: st.type === 'wait' && st.cam && camHas(st.cam) ? prep(makeAction({ type: 'camera', cam: st.cam, time: ms })) : null,
        onStart: acts(st.onStart), onEnd: acts(st.onEnd), at: place || s.start,
      };
    });
    const pz = s.prize, prize = [];
    if (pz.money) prize.push(makeAction({ type: 'money', amount: pz.money }));
    if (pz.weapon) prize.push(makeAction({ type: 'weapon', weapon: pz.weapon, ammo: pz.ammo }));
    if (pz.teleport) prize.push(makeAction({ type: 'teleport', x: pz.x, y: pz.y, z: pz.z, rot: pz.rot }));
    files.set(`samsp_${base}_seq${k}.cs`, seqScript({
      name: s.name, start: s.start, key: s.cancelKey, steps, endText: s.endText.split('{player}').join('CJ'), failText: s.failText.split('{player}').join('CJ'), prize: prize.map(ac => prep(ac)),
      hint: gameText(t('{0}: para cancelar, aperte {1}.', s.name, spKeyName(s.cancelKey)), true),
      text: { time: gameText(t('Tempo'), true).replace(/%/g, ''), cancelled: gameText(t('Sequência cancelada.'), true) },
    }));
  });
  const raceUids = new Set((project.races || []).map(r => r.uid));
  putScripts('checkpoints', (project.checkpoints || []).filter(c => !raceUids.has(c.route)).map(c => ({ x: c.x, y: c.y, z: c.z, radius: c.size, action: prep(c.action), menu: menuOf(c), blip: !!c.radarIcon })), () => 3, checkpointsScript, 21);
  const w = project.world || {};
  putScripts('icons', (project.mapIcons || []).map(m => ({ sprite: m.type, x: m.x, y: m.y, z: m.z })), () => 1, blipsScript);
  // The areas: the shape in the world (they stay where they are: what they follow is Multiplayer only), the triggers with the actions of the
  // Singleplayer (up to 20 a area: the variables of a script)
  // (the greater priority first: when two areas cover the same place, its actions come before)
  putScripts('areas', (project.areas || []).slice().sort((x, y) => y.priority - x.priority).map(a => {
    const triggers = a.triggers.slice(0, 20).map(tg => ({
      when: tg.when, ms: Math.round(tg.seconds * 1000), vk: tg.spKey, on: tg.on, seat: tg.seat, models: tg.models, minSpeed: tg.minSpeed,
      hourFrom: tg.hourFrom, hourTo: tg.hourTo, skins: tg.skins, once: tg.once, cooldown: Math.round(tg.cooldown * 1000),
      actions: tg.actions.filter(ac => actionInMode(ac.type, 'sp')).map(ac => ({ ...prep(ac, a.name), untilLeave: endsOnLeave(tg, ac), holdCamera: ac.type === 'camera' && endsOnLeave(tg, ac) })),
    })).filter(tg => tg.actions.length);
    const acts = triggers.flatMap(tg => tg.actions), lasts = (type) => acts.some(x => x.type === type && x.untilLeave);
    return { name: a.name, shape: streamerShape(a, a, { x: 0, y: 0, z: 0 }), mid: areaMiddle(a), triggers, speedVar: acts.some(x => x.type === 'speed'),
      lasting: { proof: lasts('proof'), density: lasts('density'), camera: lasts('camera') } };
  }).filter(e => e.triggers.length), areaVars, areasScript, AREAS_BUDGET);
  if (worldSettings(project) && !live) {
    files.set(`samsp_${base}_world.cs`, worldScript({
      spawn: project.spawns?.[0] ? { x: project.spawns[0].x, y: project.spawns[0].y, z: project.spawns[0].z, rot: project.spawns[0].rz } : null, weather: w.weather ?? -1, hour: w.hour ?? -1, minute: w.minute ?? 0,
    }));
  }
  return { movers, gates };
}

// ---------------------------------------------------------------------------  the live test (spLive.js)
// The model an object has in the game that is open: 0 when that game does not have it (a model or a texturing that came after it was opened)
function liveModel(o, { mod, looks, sampIds }, plain = false) {
  const def = app.gd.models.get(o.model), look = def && !plain && ['objs', 'tobj'].includes(def.type) && swapsOf(o).length ? lookKey(o) : '';
  if (look) return looks.get(look)?.id || 0;
  if (def?.source === 'samsp-custom') return mod.custom.get(o.model)?.id || 0;
  return def && (!fromSamp(app.project, o.model) || sampIds.has(o.model)) ? o.model : 0;
}
const placeOf = (model, p, q, interior) => {
  const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
  return { model, x: p.x, y: p.y, z: p.z, rx: e.x * R2D, ry: e.y * R2D, rz: e.z * R2D, interior: interior > 0 ? interior : 0 };
};
export const instancePlace = (inst) => placeOf(inst.id, inst, iplQuaternion(inst), inst.interior);

// What the mod of the project has in the map, for the live test to compare two moments of it: `objs` (uid -> place of each new object), `moved` (object
// of the game -> place), `buried` (objects of the game) and `need` (the objects that only come in when the game is opened again).
// made: what buildFiles says of the mod that is in the game
export function liveMap(project, made) {
  const clones = new Map(), lost = new Set(), need = [];
  for (const o of project.objects) {
    if (!isMapObject(o)) { lost.add(o); continue; }
    let id = liveModel(o, made);
    if (!id) { need.push(o.uid); id = liveModel(o, made, true); }        // without the new texture, till the game is opened again
    if (!id) lost.add(o); else if (id !== o.model) clones.set(o.uid, { id });
  }
  const plan = attachPlan(project, lost);
  const { moved, buried } = removedTargets(project, plan.kids).insts;
  const own = new Set(moved.values()), objs = new Map();
  const place = (o) => placeOf(clones.get(o.uid)?.id || o.model, o, quatOfItem(o), o.interior);
  for (const o of project.objects) if (!own.has(o) && !lost.has(o) && !plan.kids.has(o) && !isMover(o)) objs.set(o.uid, place(o));
  return { objs, moved: new Map([...moved].map(([inst, o]) => [inst, place(o)])), buried, need, scripts: { mod: made.mod, sampIds: made.sampIds, clones, lost, plan } };
}

// The scripts of the mod (vehicles, NPCs, pickups, checkpoints, radar icons, moving objects and gates) for the test to start copies of them:
// category -> functions that make each one (see liveCopy in cleo.js)
export async function liveScripts(project, { sampIds, ...parts }) {
  const out = new Map(LIVE_CATEGORIES.map(c => [c, []]));
  const live = (name, make) => { out.get(name === 'followers' ? 'npcs' : name).push(make); return null; };
  setModNumber(modTag(project).num);
  await addScripts(project, new Map(), { sampIds }, { ...parts, live });
  return out;
}

// The parts of the project that only come into the game when it is opened again, each as a text to compare (scripts: only without CLEO 5)
// What a sequence's script takes from the rest of the project when it is made (addScripts): the gates and the routes by their place among them
// (gateId, routeId), the shapes of its areas, the models of its vehicles and the camera shots of its scenes. The script stays as it was installed,
// so a change there needs the game opened again too, even where the live test takes the gates, the routes and the areas themselves
function seqUses(project) {
  const seqs = project.sequences || [];
  if (!seqs.length) return [];
  const steps = seqs.flatMap(s => s.steps), acts = steps.flatMap(st => [...(st.onStart || []), ...(st.onEnd || [])]);
  const has = (type) => acts.some(ac => ac.type === type), items = (uids) => uids.map(u => project.find(u)).filter(Boolean);
  return [
    has('gate') ? project.objects.filter(o => isGate(o) && isMapObject(o)).map(o => o.uid) : 0,
    has('route') ? project.objects.filter(o => isMover(o) && isMapObject(o) && !o.gate && isRoute(o)).map(o => o.uid) : 0,
    items(steps.filter(usesArea).map(st => st.area)),
    items(steps.filter(st => st.type === 'vehicle' && st.vehicle).map(st => st.vehicle)).map(v => v.model),
    has('camera') || steps.some(st => st.cam) ? project.cameras : 0,
  ];
}

export function restSigns(project) {
  const text = (...v) => JSON.stringify(v, (k, x) => (EDITOR_ONLY.has(k) ? undefined : x));
  const races = new Set((project.races || []).map(r => r.uid));
  return {
    models: text(project.usedModels().map(({ asset, dff, txd, col, drawDist }) => [asset, dff, txd, col, drawDist]).sort()),
    retex: text(project.retex), doors: text(project.doors), races: text(project.races, (project.checkpoints || []).filter(c => races.has(c.route))), sequences: text(project.sequences, seqUses(project)),
    waters: text(project.waters), traffic: text(project.traffic), vegetation: text(project.vegRemoved), handling: text(project.handling, project.weapons), drawDist: text(project.drawDist),
    sky: text(project.timecyc), zones: text(project.gameZones), radar: text(project.radar),
    start: text(project.spawns, project.world), scripts: text(project.vehicles, project.actors, project.pickups, project.checkpoints, project.mapIcons, project.objects.filter(isMover), project.areas),
  };
}

// The prefix keeps it from ever having the name of one of the game's own IPL files
export const newIplName = (project) => 'samsp_' + modBase(project) + '.ipl';
const sanitize = (name) => String(name || 'map').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'map';

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------------------------------------------------------------------  dialog
// What the game folder lacks to install and run a mod (the server says it with codes). Warns the user and returns true when something is missing.
export async function warnMissing(st, needCleo = false, needPlus = false) {
  // name, what it is for, and where to get it (a link opens in the browser)
  const tools = {
    game: { name: 'GTA San Andreas (gta_sa.exe)', use: t('O executável do jogo') },
    cleo: { name: 'CLEO Library', use: t('Carregar NPCs, veículos, checkpoints, pickups'), url: 'https://github.com/cleolibrary/CLEO5/releases' },
    asi: { name: 'ASI Loader', use: t('Permitir carregamento de arquivos .asi'), url: 'https://github.com/ThirteenAG/Ultimate-ASI-Loader/releases' },
    cleoplus: { name: 'CLEO+', use: t('Manter o save do jogo sem nada do mod'), url: 'https://github.com/JuniorDjjr/CLEOPlus/releases' },
    modloader: { name: 'ModLoader', use: t('Carregar modificações sem alterar o jogo'), url: 'https://www.mixmods.com.br/2026/05/modloader/' },
  };
  const lacking = new Set([...(st?.missing || []), ...(needCleo && st && !st.hasCleo ? ['cleo'] : []), ...(needPlus && st && st.hasCleo && !st.hasCleoPlus ? ['cleoplus'] : [])]);
  const missing = Object.keys(tools).filter(k => lacking.has(k)); // in the order of the list above
  if (!missing.length) {
    // Nothing is missing: SAMPFUNCS.asi in the game folder stops the scripts of the story of the game (the missions and the saving pickups do not work)
    if (!st?.sampfuncs) return false;
    const asking = showConfirm(t('{0} está na pasta do jogo, ele é focado no multiplayer e causa conflito com o singleplayer, prejudica missões e outros mods! Deseja continuar mesmo assim ou pretende desinstalar?', '<b style="color:#f5c518">SAMPFUNCS.asi</b>'),
      { title: t('SAMPFUNCS encontrado'), confirmText: t('Vou continuar'), cancelText: t('Vou desinstalar'), html: true });
    // The text of Continue in red and of Uninstall in yellow (the colors go back when the dialog closes: the dialog is shared)
    const okBtn = $('#confirmOkBtn'), noBtn = $('#confirmCancelBtn');
    const okClass = okBtn?.className;
    // Uninstall is the one marked (the highlighted button and the one with the focus), Continue is a plain button
    if (okBtn) { okBtn.className = 'btn'; okBtn.style.color = '#ff4d4d'; okBtn.style.background = '#262b34'; okBtn.style.borderColor = '#6b3030'; okBtn.style.order = '1'; }
    if (noBtn) { noBtn.style.color = '#f5c518'; noBtn.style.background = '#262b34'; noBtn.style.borderColor = '#f5c518'; noBtn.style.order = '2'; setTimeout(() => { okBtn?.blur(); noBtn.focus(); }, 60); }
    const go = await asking;
    for (const b of [okBtn, noBtn]) if (b) { b.style.color = ''; b.style.background = ''; b.style.borderColor = ''; b.style.order = ''; }
    if (okBtn && okClass) okBtn.className = okClass;
    if (!go) return true;
    await postJSON('/api/sp/sampfuncs_continue', {});
    return false;
  }
  const rows = missing.map((k) => {
    const x = tools[k];
    const name = x.url ? `<a href="${x.url}" data-open-url="${x.url}" style="color:#f5a623; font-weight:700;">${x.name}</a>` : `<b>${x.name}</b>`;
    return `<li style="margin: 6px 0;">${name} - (${esc(x.use)})</li>`;
  }).join('');
  const promise = showAlert(`<p style="margin:0 0 8px;">${esc(t('Ferramentas que faltam ser instaladas na pasta do jogo:'))}</p><ul style="margin:0; padding-left:18px;">${rows}</ul>`,
    { title: t('Falta algo no jogo'), html: true });
  openLinks();
  await promise;
  return true;
}
// The links of a message open in the browser of the computer (the window of the program has none)
function openLinks() {
  $('#confirmMsg')?.querySelectorAll('[data-open-url]').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); postJSON('/api/open_url', { url: a.dataset.openUrl }).catch(() => window.open(a.href, '_blank', 'noopener')); };
  });
}

function setupSingleplayer() {
  const dlg = $('#dlgSp');
  const status = $('#spStatus');
  const say = (msg, kind = '') => { status.textContent = msg; status.className = 'sp-status ' + kind; };
  const name = () => app.project.name;
  let busy = false;
  Project.onNpcLimit = (dropped, limit) => toast(t(dropped === 1 ? 'Limite de {0} NPCs atingido: {1} NPC ficou de fora. Com inimigos o limite é {2}; com protetores, {3}; só com neutros, {4}.'
    : 'Limite de {0} NPCs atingido: {1} NPCs ficaram de fora. Com inimigos o limite é {2}; com protetores, {3}; só com neutros, {4}.', limit, dropped, NPC_LIMIT_ENEMIES, NPC_LIMIT_GUARDS, NPC_LIMIT_NEUTRAL), 'warn', 8000);

  // The mods this editor installed in the game, against the projects it has: up to date, out of date or without a project
  const renderMods = async () => {
    const ul = $('#spMods');
    let mods = [];
    try { mods = (await postJSON('/api/sp/list', {})).mods || []; } catch { /* the server did not answer */ }
    const projects = (await listProjects()).projects || [];
    const rows = [];
    for (const m of mods) {
      // the permanent id links a mod to its project even after a rename; mods without one go by the folder name
      const proj = (m.id && projects.find(p => p.modId === m.id)) || projects.find(p => modFolder(p.name) === m.folder && (!m.id || !p.modId));
      let state = 'none';
      if (proj) {
        let hash = '';
        if (app.project.name === proj.name) hash = projectHash(app.project);
        else {
          try { hash = projectHash(Project.fromJSON(await (await fetch('/api/projects/' + encodeURIComponent(proj.name) + '?mode=sp')).json())); } catch { /* unreadable project */ }
        }
        state = m.hash && hashPart(m.hash) === hash ? 'ok' : 'old';
      }
      const li = document.createElement('li');
      const nameEl = document.createElement('span');
      nameEl.className = 'sp-mod-name';
      nameEl.textContent = m.name;
      const stateEl = document.createElement('span');
      stateEl.classList.add('sp-mod-state', state);
      stateEl.textContent = { ok: 'Atualizado', old: 'Desatualizado', none: 'Sem projeto' }[state];
      const del = document.createElement('button');
      del.type = 'button';
      del.classList.add('btn', 'small', 'danger');
      del.dataset.spUn = m.folder;
      del.innerHTML = '<svg><use href="#i-trash"/></svg>';
      del.append('Desinstalar');
      li.append(nameEl, stateEl, del);
      rows.push(li);
    }
    ul.replaceChildren(...rows);
    if (!rows.length) ul.innerHTML = '<li class="ol-empty">Nenhum mod instalado por este editor.</li>';
  };

  const refresh = async (showStatus = true) => {
    const p = app.project;
    const { byFile, total, moved } = removedTargets(p);
    const stat = (label, n) => `<span><span>${label}</span> <b>${n}</b></span>`;
    $('#spStats').innerHTML = stat('Objetos novos', p.objects.length - moved)
      + stat('Veículos parados', p.vehicles.filter(v => app.gd.models.get(v.model)?.type === 'cars').length) + stat('Entradas e saídas', (p.doors || []).length)
      + (p.actors?.length ? stat('NPCs fixos', p.actors.length) : '') + (p.pickups?.length ? stat('Pickups', p.pickups.length) : '')
      + (p.mapIcons?.length ? stat('Ícones no radar', p.mapIcons.length) : '') + (p.checkpoints?.length ? stat('Checkpoints', p.checkpoints.length) : '')
      + (p.races?.length ? stat('Corridas', p.races.length) : '') + (p.sequences?.length ? stat('Sequências', p.sequences.length) : '')
      + (p.retex?.length ? stat('Texturas trocadas no mapa', p.retex.length) : '') + (Object.keys(p.handling || {}).length ? stat('Handlings alterados', Object.keys(p.handling).length) : '') + (Object.keys(p.drawDist || {}).length ? stat('Distâncias de visão', Object.keys(p.drawDist).length) : '') + (Object.keys(p.weapons || {}).length ? stat('Armas alteradas', Object.keys(p.weapons).length) : '')
      + (p.objects.filter(isMover).length ? stat('Objetos em movimento', p.objects.filter(isMover).length) : '')
      + (p.objects.some(o => o.attach?.to) ? stat('Objetos acoplados', p.objects.filter(o => o.attach?.to).length) : '') + stat('Modelos com textura nova', texturedGroups(p).size) + stat('Objetos originais movidos', moved) + stat('Objetos originais removidos', total) + stat('Arquivos IPL alterados', byFile.size)
      + (p.vegRemoved?.length ? stat('Trechos de vegetação removidos', p.vegRemoved.reduce((n, r) => n + r.faces.length, 0)) + stat('Arquivos COL alterados', new Set(p.vegRemoved.map(r => r.colFile)).size) : '')
      + (p.waters?.length ? stat('Mudanças na água', p.waters.length) : '') + (trafficCount(p.traffic) ? stat('Mudanças no trânsito', trafficCount(p.traffic)) : '')
      + (skyCount(p.timecyc) ? stat('Horários do céu mudados', skyCount(p.timecyc)) : '') + (zonesCount(p.gameZones) ? stat('Mudanças nas zonas do jogo', zonesCount(p.gameZones)) : '') + (radarTilesNow(p).length ? stat(t('Quadrados do radar refeitos'), radarTilesNow(p).length) : '');
    let st;
    try { st = await postJSON('/api/sp/status', { name: name(), was: app.project.installedAs || '', id: app.project.modId }); } catch { st = null; }
    $('#spOpen').disabled = !st?.built;
    $('#spInstall').disabled = busy;
    const list = renderMods();
    if (showStatus) tell(st);
    await list;
  };
  const tell = (st) => {
    if (!st?.ok) return say('Não consegui falar com o servidor.', 'bad');
    if (st.gameRunning) say('O jogo já está em execução. Feche-o antes de testar.', 'warn');
    else if (st.installed && st.renamed) say('Mod instalado com o nome antigo do projeto. Instale de novo para atualizar (a pasta antiga será removida).', 'warn');
    else if (st.installed) say(st.installedHash && hashPart(st.installedHash) === projectHash(app.project) ? 'Mod instalado e atualizado.' : 'Mod instalado, mas desatualizado. Instale de novo para atualizar.', hashPart(st.installedHash) === projectHash(app.project) ? '' : 'warn');
    else say(st.built ? 'Mod gerado. Falta instalar no jogo.' : '');
  };

  // The mod of the project, or the one of the test of the AI (p: its map, a copy of the project), which goes apart and says nothing to the user
  const build = async (p = app.project) => {
    const own = p === app.project, tell = own ? say : () => {};
    if (own && !MOD_ID_RE.test(p.modId || '')) { p.modId = newModId(); p.touch('installed'); } // older projects get their id now
    if (own) await saveNow();
    tell('Gerando os arquivos…');
    const { files, info, made } = await buildFiles(p, tell);
    const base = liveBase(p, made);
    const payload = {};
    for (const [path, bytes] of files) payload[path] = toBase64(bytes);
    const r = await postJSON('/api/sp/build', { name: p.name, test: !own, files: payload, info, meta: { hash: projectHash(p) + slotsOf(info), id: p.modId, npcs: (p.actors || []).length, guards: (p.actors || []).filter(a => a.role === 'guard').length, enemies: (p.actors || []).filter(a => a.role === 'enemy').length, races: info.races } });
    if (!r.ok) throw new Error(r.error || 'erro');
    if (own) $('#spFiles').innerHTML = [...files].map(([p, b]) => `<li>${p.replace(/[<>&]/g, '')} · ${(b.length / 1024).toFixed(1)} KB</li>`).join('');
    // What the game could not take and was left out of the mod (each one brought the game down or stopped a script)
    const left = [
      info.badSkins && t(info.badSkins === 1 ? '{0} NPC com skin que não existe no singleplayer ficou de fora do mod.'
        : '{0} NPCs com skin que não existe no singleplayer ficaram de fora do mod.', info.badSkins),
      info.badVehicles && t(info.badVehicles === 1 ? '{0} ação "Dar um veículo" com um modelo que não é um carro do jogo foi ignorada.'
        : '{0} ações "Dar um veículo" com um modelo que não é um carro do jogo foram ignoradas.', info.badVehicles),
      info.badPickups && t(info.badPickups === 1 ? '{0} pickup com modelo que o jogo não tem ficou de fora do mod.'
        : '{0} pickups com modelo que o jogo não tem ficaram de fora do mod.', info.badPickups),
      info.limits && t('O mod leva mais modelos novos do que cabem no jogo original: quem instalar precisa de um ampliador de limites, como o {0}, senão o jogo fecha ao carregar.', LIMITS_NAME),
      info.longAnims && t(info.longAnims === 1 ? '{0} NPC ficou sem animação: o nome dela passa de 15 letras e o jogo não a aceita.'
        : '{0} NPCs ficaram sem animação: o nome dela passa de 15 letras e o jogo não a aceita.', info.longAnims),
      info.zonesLost && t(info.zonesLost === 1 ? '{0} zona do jogo mudada no projeto não está nos arquivos deste jogo (outra versão deles) e ficou de fora do mod.'
        : '{0} zonas do jogo mudadas no projeto não estão nos arquivos deste jogo (outra versão deles) e ficaram de fora do mod.', info.zonesLost),
    ].filter(Boolean);
    const end = own ? say : (text, kind) => { if (kind) tellTest(text); };
    if (left.length) end(left.join(' '), 'warn');
    else if (info.noCol) end(plural(info.noCol, 'modelo com textura nova ficou sem colisão.', 'modelos com textura nova ficaram sem colisão.'), 'warn');
    else if (info.texMissing) end(plural(info.texMissing, 'troca de textura não pôde ser aplicada.', 'trocas de textura não puderam ser aplicadas.'), 'warn');
    else if (info.failed) end(plural(info.failed, 'arquivo do jogo não pôde ser lido; as remoções dele ficaram de fora.', 'arquivos do jogo não puderam ser lidos; as remoções deles ficaram de fora.'), 'warn');
    else if (info.skipped) end(`Mod gerado. Itens sem equivalente no jogo original ficaram de fora: ${info.skipped}.`, 'warn');
    else end('Mod gerado.');
    return base;
  };

  const run = async (fn) => {
    if (busy) return;
    busy = true; $('#spInstall').disabled = true; $('#spBuild').disabled = true;
    try { await fn(); } catch (err) { say(String(err.message || err), 'bad'); }
    busy = false; $('#spBuild').disabled = false;
    await refresh(false);
  };

  initWorldDialog();
  initCustomModels();
  initDataDialog();
  $('#btnExport').onclick = () => { $('#spFiles').innerHTML = ''; dlg.showModal(); return refresh(); };
  $('#spClose').onclick = () => dlg.close();
  $('#spBuild').onclick = () => run(build);
  $('#spOpen').onclick = () => postJSON('/api/sp/open', { name: name() });
  // One .zip with the whole mod (every script and file in it), to share: its folder goes inside the game's modloader folder
  $('#spZip').onclick = () => run(async () => {
    await build();
    const r = await postJSON('/api/sp/zip', { name: name() });
    if (!r.ok) throw new Error(r.error || 'erro');
    say(`ZIP gerado: ${r.path}`);
    toast('ZIP gerado', 'ok', 4000);
  });
  // The NPCs of all the installed mods pile up in the game: warns, listing each mod, and returns true when with this one they pass the limit
  const npcsOver = async () => {
    const count = (actors) => ({ npcs: actors.length, guards: actors.filter(a => a.role === 'guard').length, enemies: actors.filter(a => a.role === 'enemy').length });
    const mine = { name: name(), ...count(app.project.actors || []) };
    if (!mine.npcs) return false;
    let mods = [];
    try { mods = (await postJSON('/api/sp/list', {})).mods || []; } catch { return false; }
    const skip = new Set([modFolder(name()), modFolder(app.project.installedAs || name())]);
    const rows = [mine], unknown = [];
    let projects = null;
    for (const m of mods) {
      if (skip.has(m.folder) || (app.project.modId && m.id === app.project.modId)) continue; // this project's own mod, even under an old folder name
      if (typeof m.npcs === 'number') { if (m.npcs) rows.push({ name: m.name, npcs: m.npcs, guards: m.guards | 0, enemies: m.enemies | 0 }); continue; }
      if (!m.npcScripts) continue;
      // Installed before the mods told their NPCs: its project says, when there is one
      projects ??= (await listProjects()).projects || [];
      const proj = projects.find(p => modFolder(p.name) === m.folder);
      let row = null;
      if (proj) {
        try { row = { name: m.name, ...count((await (await fetch('/api/projects/' + encodeURIComponent(proj.name) + '?mode=sp')).json()).actors || []) }; } catch { /* unreadable project */ }
      }
      if (row) rows.push(row); else unknown.push(m.name);
    }
    const total = rows.reduce((n, r) => n + r.npcs, 0);
    const limit = npcLimit(rows.flatMap(r => [...(r.enemies ? ['enemy'] : []), ...(r.guards ? ['guard'] : [])]));
    if (total <= limit && !unknown.length) return false;
    const li = (txt) => `<li style="margin: 4px 0;">${esc(txt)}</li>`;
    const list = rows.map((r, k) => li(t('{0}: {1} NPCs ({2} protetores, {3} inimigos)', k ? r.name : t('{0} (este mod)', r.name), r.npcs, r.guards, r.enemies))).join('');
    const html = unknown.length
      ? `<p style="margin:0 0 8px;">${esc(t('Estes mods foram instalados por uma versão antiga do editor e não informam quantos NPCs têm. Instale-os de novo pelo projeto deles ou desinstale-os antes:'))}</p><ul style="margin:0; padding-left:18px;">${unknown.map(li).join('')}</ul>`
      : `<p style="margin:0 0 8px;">${esc(t('Juntos, os mods passam do limite de NPCs do jogo: {0} no total, e o limite é {1}.', total, limit))}</p><ul style="margin:0 0 8px; padding-left:18px;">${list}</ul>`
        + `<p style="margin:0;">${esc(t('Com inimigos o limite é {0}; com protetores, {1}; só com neutros, {2}. Desinstale um mod ou remova NPCs antes.', NPC_LIMIT_ENEMIES, NPC_LIMIT_GUARDS, NPC_LIMIT_NEUTRAL))}</p>`;
    await showAlert(html, { title: t('Limite de NPCs'), html: true });
    return true;
  };
  // More new models than the game has room for, and no limit adjuster in its folder: the game would close while loading. Says what takes the places
  const modelsOver = async (st) => {
    if (st.hasLimits) return false;
    await readInstalledIds();
    const n = newModels(app.project);
    if (!n.over) return false;
    const li = (txt, k) => (k ? `<li style="margin: 4px 0;">${esc(txt)}: <b>${k}</b></li>` : '');
    const done = showAlert(`<p style="margin:0 0 6px;">${esc(t('O mod passa destes limites do jogo original, e sem um ampliador de limites o jogo fecha ao carregar:'))}</p>`
      + `<ul style="margin:0 0 8px; padding-left:18px;">${limitsHit(n).map(x => `<li style="margin: 4px 0;"><b>${esc(x[0].toUpperCase() + x.slice(1))}</b></li>`).join('')}</ul>`
      + `<p style="margin:0 0 8px;">${esc(t('O que conta nesses limites:'))}</p>`
      + `<ul style="margin:0 0 8px; padding-left:18px;">${li(t('Modelos próprios'), n.parts.own)}${li(t('Objetos do SA-MP'), n.parts.samp)}${li(t('Objetos com textura ou cor trocada (um por combinação)'), n.parts.look)}`
      + `${li(t('Distâncias de visão alteradas'), n.parts.dist)}${li(t('Modelos dos outros mods instalados'), n.parts.mods)}</ul>`
      + `<p style="margin:0 0 8px;">${esc(t('Para usar todos, coloque um ampliador de limites na pasta do jogo (na pasta principal ou em "scripts") e tente de novo:'))}</p>`
      + `<ul style="margin:0 0 8px; padding-left:18px;"><li><a href="${LIMITS_URL}" data-open-url="${LIMITS_URL}" style="color:#f5a623; font-weight:700;">${LIMITS_NAME}</a></li></ul>`
      + `<p style="margin:0;">${esc(t('Sem ele, use menos modelos novos: objetos com a mesma textura trocada contam como um só.'))}</p>`,
    { title: t('Limite de modelos novos'), html: true });
    openLinks();
    await done;
    return true;
  };
  // Builds and copies the mod into modloader/ (asks first when it was not there yet); false when the user said no
  const installedAt = new Map(); // project name -> project.version of the last install (to know when it is out of date)
  const install = async (installed, ask = true) => {
    if (!installed && ask) {
      const ok = await showConfirm(`Vai criar a pasta "modloader/SA Map Studio/${name()}" dentro da pasta do GTA. Nada do jogo original é alterado e dá para remover depois.`, { confirmText: 'Instalar' });
      if (!ok) return false;
    }
    const base = await build();
    const r = await postJSON('/api/sp/install', { name: name(), was: app.project.installedAs || '', id: app.project.modId });
    if (!r.ok) throw new Error(r.error || 'erro');
    app.project.installedAs = name();
    app.project.touch('installed');
    installedAt.set(name(), app.project.version);
    readEditorMods();
    return base;
  };
  $('#spInstall').onclick = () => run(async () => {
    const st = await postJSON('/api/sp/status', { name: name(), was: app.project.installedAs || '', id: app.project.modId });
    if (await warnMissing(st, usesCleo(app.project), usesCleoPlus(app.project))) return;
    if (await npcsOver() || await modelsOver(st)) return;
    if (!await install(st.installed)) return;
    toast('Mod instalado no jogo', 'ok', 4000);
    say('Mod instalado no jogo.');
  });
  // Test in the game (the Test window): the mod is installed and the game opens, linked to the editor (spLive.js). Without CLEO in the game, it only opens
  const test = async (what) => {
    if (busy) return;
    busy = true; $('#spTestGo').disabled = true;          // (the control by AI waits for it: ai/desk.js)
    try {
      const st = await postJSON('/api/sp/status', { name: name(), was: app.project.installedAs || '', id: app.project.modId });
      if (!gameWay().behind && await warnMissing(st, usesCleo(app.project), usesCleoPlus(app.project))) return;
      if (st.gameRunning && !st.testOpen) { toast('O jogo já está em execução. Feche-o antes de testar.', 'warn', 6000); return; }
      await what(st);
    } catch (err) {
      if (gameWay().behind) throw err;                    // (the AI is told, and not the user)
      toast(String(err.message || err), 'error', 7000);
    } finally { busy = false; $('#spTestGo').disabled = false; }
  };
  // The map of the test of the AI, against the limits of the game: what is too much goes to the AI, with no window before the user
  const fits = (map, st) => {
    const people = map.actors || [], limit = npcLimit(people.map(a => a.role));
    if (people.length > limit) throw new Error(t('Juntos, os mods passam do limite de NPCs do jogo: {0} no total, e o limite é {1}.', people.length, limit));
    const n = newModels(map, aiGame.mods !== 'in');
    if (n.over && !st.hasLimits) throw new Error(`${t('O mod passa destes limites do jogo original, e sem um ampliador de limites o jogo fecha ao carregar:')} ${limitsHit(n).join('; ')}`);
  };
  const play = async (st, options) => {
    const { behind } = gameWay(), map = testMap();        // (the test of the AI has a mod of its own: the one of the project, made or installed, stays as it is)
    if (behind) fits(map, st);
    else if (await npcsOver() || await modelsOver(st)) return;
    if (behind && !st.hasCleo) throw new Error(t('O teste da IA no jogo precisa do CLEO na pasta do jogo.'));
    if (!behind && !await giveWay()) return;             // (one game at a time: the one of the AI, or the one of the user)
    if (st.testOpen) await stopLive();
    if (!behind) toast('Instalando o mod…', 'ok', 2500);
    const base = behind ? await build(map) : await install(st.installed, false);
    if (st.hasCleo) await startLive({ ...options, base, st, mod: modTag(map).num });
    else {
      const r = await postJSON('/api/sp/launch', { name: name(), ...gameWay() });
      if (!r.ok) throw new Error(r.error || 'erro');
    }
    if (!behind) toast('Jogo iniciado.', 'ok', 3000);
  };
  // The window opens whatever the game folder says: Test in editor needs no game. What the game needs is checked when it is the one asked for
  // (at once: asking the server takes a second or two, and the part of the game is filled when it answers)
  $('#btnSpTest').onclick = async () => {
    openLiveDialog(null);
    let st = {};
    try { st = await postJSON('/api/sp/status', { name: name(), was: app.project.installedAs || '', id: app.project.modId }); } catch { /* the server did not answer: the window says no CLEO */ }
    liveStatus(st || {});
  };
  setupLive({ go: (options) => test(async (st) => play(st, { ...options, start: await onGround(options.start) })), again: () => test(st => play(st, liveOptions() || { start: null, env: false, skip: true })) });
  $('#spMods').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sp-un]');
    if (!b) return;
    run(async () => {
      const folder = b.dataset.spUn;
      // the records the player made in its races leave with it
      let records = 0;
      try { records = ((await postJSON('/api/sp/list', {})).mods || []).find(m => m.folder === folder)?.raceRecords || 0; } catch { /* the server did not answer */ }
      const note = records ? ' ' + t('As estatísticas das corridas dele ({0}) vão para a Lixeira do Windows.', records) : '';
      if (!await showConfirm(t('Desinstalar o mod "{0}" do jogo?', folder) + note, { confirmText: 'Desinstalar', danger: true })) return;
      const r = await postJSON('/api/sp/uninstall', { name: folder });
      if (!r.ok) throw new Error(r.error || 'erro');
      if (app.project.installedAs && modFolder(app.project.installedAs) === folder) { app.project.installedAs = ''; app.project.touch('installed'); }
      say('');                                                  // (it said that the mod was installed)
      readEditorMods();
      toast('Mod removido do jogo', 'ok', 4000);
    });
  });
}
