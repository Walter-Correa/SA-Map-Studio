// SPDX-License-Identifier: MPL-2.0
// Project: created objects, vehicles and removed buildings, with undo/redo.
import { modelsOfItems, modelRef, linkModels, followModels, followRetex, retexModel } from './ownModels.js';
import { isVehicleModel } from './pwn.js';
import { normalizeMaterial, encodePawnString } from './materials.js';
import { updateRaceCheckpointsChain } from '../world/checkpoints.js';
import { t as tr } from '../ui/i18n.js';
import { makeFx, tdfxPawn } from './tdfx.js';
import { normalizeGate } from './gates.js';
import { normalizeRoute, ROUTE_OPS, MAX_STOPS } from './moveRoute.js';
import { normalizeNpc } from './ompNpc.js';
import { idMemory } from './idChange.js';
import { ListState } from './mapList.js';
import { normalizeLod } from './lodLink.js';
import { emptyTraffic, makeTraffic, trafficCount } from './trafficNet.js';
import { makeTimecyc, skyCount } from './sky.js';
import { makeGameZones, zonesCount, zonesJSON } from './gameZones.js';
import { makeRadar, radarUsed, takePics, picsOf } from './radar.js';
import { makeRefImages, takeRefPics, refPicsOf } from './refImages.js';
import { makeWaterItem, waterItemOk } from './waterModel.js';
import { shadeOptions } from '../formats/shade.js';
import { plainLetters } from '../formats/cleo.js';

let uidCounter = 1;
let _globalOpSeq = 0;
// The number of the last step of any project (next: takes a new one, for a step a tool keeps itself: editor/undoScope.js)
export const opSeq = (next = false) => (next ? ++_globalOpSeq : _globalOpSeq);
const newUid = () => 'o' + (Date.now().toString(36)) + (uidCounter++).toString(36);
export const newGroupId = () => 'g' + (Date.now().toString(36)) + (uidCounter++).toString(36);

// A copy of plain data, as JSON.parse(JSON.stringify(v)) gives it, but with the same texts: the heights of a terrain or the code of a script are
// hundreds of KB, and every step of the undo history would have its own
export function copyData(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v + 0 : null;
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toJSON === 'function') return copyData(v.toJSON());
  if (Array.isArray(v)) return Array.from(v, (x) => (x === undefined || typeof x === 'function' ? null : copyData(x)));
  const out = {};
  for (const k of Object.keys(v)) { const x = v[k]; if (x !== undefined && typeof x !== 'function') out[k] = copyData(x); }
  return out;
}
// About how many bytes something keeps in memory
function weigh(v) {
  if (typeof v === 'string') return v.length + 16;
  if (v === null || typeof v !== 'object') return 8;
  let n = 32;
  for (const k of Object.keys(v)) n += 8 + weigh(v[k]);
  return n;
}
// The undo history keeps at most 200 steps and about 192 MB of them (the last 10 always stay)
const UNDO_STEPS = 200, UNDO_BYTES = 192 * 1024 * 1024, UNDO_KEPT = 10;

// The group an object belongs to: a name, and for a repetition made by the editor (editor/builder.js) its kind and settings,
// which piece of the base it copies (src) and which copy it is (n; 0 = the base piece itself). part: the room of the room builder a piece of
// furniture is for; k, l: the place and the look the piece of a construction was made with (editor/roomPieces.js); own: a piece the user added to a construction
export function normalizeGroup(g) {
  if (!g || typeof g.id !== 'string' || !/^[\w-]{1,40}$/.test(g.id)) return null;
  const out = { id: g.id, name: String(g.name || '').slice(0, 60) };
  if (typeof g.part === 'string' && /^\w{1,12}$/.test(g.part)) out.part = g.part;
  if (typeof g.k === 'string' && /^[\w|.,-]{1,120}$/.test(g.k)) out.k = g.k;
  if (typeof g.l === 'string' && /^\w{1,16}$/.test(g.l)) out.l = g.l;
  if (g.own) out.own = true;
  if (g.gen && typeof g.gen.type === 'string') {
    out.gen = { type: g.gen.type.slice(0, 20), params: g.gen.params && typeof g.gen.params === 'object' ? copyData(g.gen.params) : {} };
    out.src = Math.max(0, g.src | 0);
    out.n = Math.max(0, g.n | 0);
  }
  return out;
}

// Attachments in old projects that point to a parent that no longer exists (uid changed in an earlier
// import): the parent is found again by position, since the attached object is stored where the offset
// from the parent places it. Only swaps when all attachments of that parent match the same item.
export function repairAttachments(objects, vehicles) {
  const known = new Set([...objects, ...vehicles].map(o => o.uid).filter(Boolean));
  const groups = new Map();
  for (const o of objects) {
    const to = o.attach?.to;
    if (!to || known.has(to)) continue;
    const key = (o.attach.type === 'vehicle' ? 'v:' : 'o:') + to;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  let fixed = 0;
  for (const [key, kids] of groups) {
    const cands = key.startsWith('v:') ? vehicles : objects.filter(o => !kids.includes(o));
    const fits = (p, c) => {
      const a = (+p.rz || 0) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
      const ox = +c.attach.ox || 0, oy = +c.attach.oy || 0, oz = +c.attach.oz || 0;
      return Math.abs(p.x + ox * cos - oy * sin - c.x) < 0.05 && Math.abs(p.y + ox * sin + oy * cos - c.y) < 0.05 && Math.abs(p.z + oz - c.z) < 0.05;
    };
    const parent = cands.find(p => !(+p.rx) && !(+p.ry) && kids.every(c => fits(p, c)));
    if (!parent) continue;
    if (!parent.uid) parent.uid = newUid();
    for (const c of kids) c.attach.to = parent.uid;
    fixed += kids.length;
  }
  return fixed;
}

// Items entering the project (import, merge): each gets a new uid and the attachments are
// pointed to the copy of the parent that came along, so merging the same project does not join everything under one parent.
export function prepareImportItems(items) {
  repairAttachments(items.filter(i => i.kind === 'objects'), items.filter(i => i.kind === 'vehicles'));
  return relinkItems(items);
}

// The actions an item runs: an area's, a pickup's or a checkpoint's, the options of its menu
export const itemActions = (it) => [...(it?.triggers || []).flatMap(t => t.actions || []), ...(it?.action ? [it.action] : []), ...(it?.menu?.options || []),
  ...(it?.steps || []).flatMap(s => [...(s.onStart || []), ...(s.onEnd || [])])];
// The places an item keeps besides its own: where its actions take the player, put a vehicle or a camera, and the points of a sequence.
// go(place, far) gives the new place ({ x, y, z, turn: degrees }) or null when it stays; far: a place the player is taken to, which may be
// in an interior of the game, away from the map of the project
export function movePlaces(it, go) {
  const to = (o, far, keys = ['x', 'y', 'z'], rot = '') => {
    const n = go({ x: o[keys[0]], y: o[keys[1]], z: o[keys[2]] }, far);
    if (!n) return;
    [o[keys[0]], o[keys[1]], o[keys[2]]] = [n.x, n.y, n.z];
    if (rot && n.turn) o[rot] = (((o[rot] + n.turn) % 360) + 360) % 360;
  };
  for (const a of itemActions(it)) {
    if (a.type === 'teleport' || (a.type === 'vehicle' && (a.x || a.y || a.z))) to(a, true, undefined, 'rot');
    else if (a.type === 'camera' && !a.cam) { to(a); to(a, false, ['lx', 'ly', 'lz']); }
  }
  if (!Array.isArray(it?.steps)) return it;
  if (it.start) to(it.start);
  if (it.prize?.teleport) to(it.prize, true, undefined, 'rot');
  for (const s of it.steps) if (s.type === 'reach' || (s.type === 'goto' && s.target === 'point')) to(s);
  return it;
}
// What the steps of a sequence use: its area, vehicle or pickup
const stepLinks = (it) => (it?.steps || []).flatMap(s => [s.area, s.vehicle, s.pickup]);
// What an item points to through the areas: the areas it is shown in, what its actions change (a gate, items, a limit of the world), what a sequence uses
export const areaLinks = (it) => [...(it?.areas || []), ...itemActions(it).flatMap(a => [a.target, a.bound, ...(a.items || [])]), ...stepLinks(it)].filter(Boolean);
// The links of those that has(uid) does not know go away (pasted in another project, saved in a set without them)
export function dropLostLinks(it, has) {
  if (it.areas?.length) it.areas = it.areas.filter(has);
  for (const a of itemActions(it)) {
    if (a.target && !has(a.target)) a.target = '';
    if (a.bound && !has(a.bound)) a.bound = '';
    if (a.items?.length) a.items = a.items.filter(has);
  }
  for (const st of it.steps || []) for (const k of ['area', 'vehicle', 'pickup']) if (st[k] && !has(st[k])) st[k] = '';
  return it;
}

// Each item gets a new uid and the links among them follow (what is attached, the vehicles of an open.mp NPC); links to
// items that are not among them stay as they are
export function relinkItems(items) {
  const map = new Map(), groups = new Map();
  for (const it of items) {
    const fresh = newUid();
    if (it.uid) map.set(it.uid, fresh);
    it.uid = fresh;
    // the groups that come along form groups of their own (merging the same project twice must not join both copies in one group)
    if (it.group?.id) {
      if (!groups.has(it.group.id)) groups.set(it.group.id, newGroupId());
      it.group = { ...it.group, id: groups.get(it.group.id) };
    }
  }
  for (const it of items) {
    // a construction of the room builder points to the group of its furniture
    const furn = it.group?.gen?.type === 'rooms' ? it.group.gen.params?.plan?.furn : null;
    // (copied without it, the copy has no furniture: the one of the original is not its own)
    if (furn) it.group = { ...it.group, gen: { ...it.group.gen, params: { ...it.group.gen.params, plan: { ...it.group.gen.params.plan, furn: groups.get(furn) || null } } } };
    if (it.attach?.to && map.has(it.attach.to)) it.attach = { ...it.attach, to: map.get(it.attach.to) };
    if (it.route && map.has(it.route)) it.route = map.get(it.route); // a race point that comes with its race
    // the areas an item is shown in, and what the actions of an area, a pickup or a checkpoint point to
    const to = (u) => map.get(u) || u;
    if (it.areas?.length) it.areas = it.areas.map(to);
    for (const a of itemActions(it)) {
      if (a.target) a.target = to(a.target);
      if (a.bound) a.bound = to(a.bound);
      if (a.items?.length) a.items = a.items.map(to);
    }
    for (const st of it.steps || []) for (const k of ['area', 'vehicle', 'pickup']) if (st[k]) st[k] = to(st[k]);
    // open.mp NPC: its vehicle, what it surfs on and the vehicles of its actions
    const n = it.npc;
    if (n) {
      if (n.vehicle?.uid && map.has(n.vehicle.uid)) n.vehicle = { ...n.vehicle, uid: map.get(n.vehicle.uid) };
      if (n.surf?.uid && map.has(n.surf.uid)) n.surf = { ...n.surf, uid: map.get(n.surf.uid) };
      for (const p of n.points || []) for (const a of p.acts || []) if (a.veh && map.has(a.veh)) a.veh = map.get(a.veh);
    }
  }
  return items;
}

// { up, rx, ry }: the direction of the object that was up before it leaned with a slope, and the angles it got there (other angles: turned by hand since)
function normalizeLean(l) {
  const up = Array.isArray(l?.up) ? l.up.slice(0, 3).map(Number) : [];
  return up.length === 3 && up.every(Number.isFinite) && Math.abs(Math.hypot(...up) - 1) < 0.01 ? { up, rx: +l.rx || 0, ry: +l.ry || 0 } : null;
}

// The areas (uids) an item is shown in: only a player inside one of them sees it (Multiplayer with the Streamer: the areaid / areas[] of
// CreateDynamic*). Empty: everywhere
export const areaList = (a) => (Array.isArray(a) ? [...new Set(a.filter(u => typeof u === 'string' && okId(u)))].slice(0, 64) : []);

export function makeObject(data) {
  return {
    uid: data.uid || newUid(),
    model: data.model | 0,
    // what an item keeps when its id is changed: the id and the look from before, and what the present id cannot take (see idChange.js)
    ...idMemory('objects', data),
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
    rx: +data.rx || 0, ry: +data.ry || 0, rz: +data.rz || 0,
    world: data.world ?? -1, interior: data.interior ?? -1,
    streamDist: +data.streamDist || 0, drawDist: +data.drawDist || 0,
    areas: areaList(data.areas),
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
    // Singleplayer: the game's own object this one came from (IPL file and position in it, where it was), so the mod can move it there
    origin: data.origin && typeof data.origin.file === 'string' ? { file: data.origin.file, idx: data.origin.idx | 0, x: +data.origin.x || 0, y: +data.origin.y || 0, z: +data.origin.z || 0 } : null,
    materials: (data.materials || []).map(normalizeMaterial).filter(Boolean)
      .filter((m, i, all) => all.findLastIndex(x => x.index === m.index) === i) // one per index (the last one wins)
      .sort((a, b) => a.index - b.index),
    // the old movement (one MoveObject to a target) or a route of stops (see moveRoute.js)
    move: data.move && Array.isArray(data.move.stops) ? normalizeRoute(data.move) : data.move ? {
      targetX: +data.move.targetX || 0,
      targetY: +data.move.targetY || 0,
      targetZ: +data.move.targetZ || 0,
      speed: Math.max(0.01, +data.move.speed || 3.0),
      targetRx: data.move.targetRx !== undefined ? +data.move.targetRx : -1000,
      targetRy: data.move.targetRy !== undefined ? +data.move.targetRy : -1000,
      targetRz: data.move.targetRz !== undefined ? +data.move.targetRz : -1000,
    } : null,
    gate: data.gate ? normalizeGate(data.gate, data) : null,
    lean: normalizeLean(data.lean),                                // how it stood before it leaned with the ground (see groundFollow.js)
    brush: !!data.brush,                                           // painted with the object brush: its eraser takes it away
    lod: normalizeLod(data.lod),                                   // the far version of a building that was the game's (see lodLink.js)
    group: normalizeGroup(data.group),
    attach: data.attach ? {
      to: data.attach.to || '',
      type: data.attach.type || 'object',
      ox: +data.attach.ox || 0, oy: +data.attach.oy || 0, oz: +data.attach.oz || 0,
      rx: +data.attach.rx || 0, ry: +data.attach.ry || 0, rz: +data.attach.rz || 0,
      syncRot: data.attach.syncRot ?? 1,
      comment: data.attach.comment ? String(data.attach.comment) : '',
    } : null,
  };
}

export function makeVehicle(data) {
  return {
    uid: data.uid || newUid(),
    model: data.model | 0,
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0, rz: +data.rz || 0,
    color1: data.color1 ?? -1, color2: data.color2 ?? -1, respawn: data.respawn ?? -1,
    paintjob: data.paintjob ?? -1,
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
    components: Array.isArray(data.components) ? [...data.components] : [],
    ...idMemory('vehicles', data),
    // Singleplayer (they need the CLEO in the game): cannot be destroyed / only the player can get in
    indestructible: !!data.indestructible, npcLock: !!data.npcLock,
    spRespawn: Math.max(1, Math.min(3600, +data.spRespawn || 30)), // seconds to come back at its place after being destroyed
  };
}

// Singleplayer NPC limits measured in the game: NPCs are never removed, so they pile up against the 140 peds of the game,
// and with enemies fighting the game crashed from about 60 peds on (the same limits hold for all the installed mods together)
export const NPC_LIMIT_ENEMIES = 40, NPC_LIMIT_GUARDS = 80, NPC_LIMIT_NEUTRAL = 90;
export const npcLimit = (roles) => roles.includes('enemy') ? NPC_LIMIT_ENEMIES : roles.includes('guard') ? NPC_LIMIT_GUARDS : NPC_LIMIT_NEUTRAL;
export const npcRole = (a) => (['guard', 'enemy'].includes(a?.role) ? a.role : 'neutral');

export function makeActor(data) {
  return {
    uid: data.uid || newUid(),
    skin: data.skin !== undefined ? (data.skin | 0) : (data.model | 0 || 0),
    ...idMemory('actors', data),
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0, rz: +data.rz || 0,
    world: data.world ?? -1,
    invulnerable: data.invulnerable ?? true,
    health: data.health !== undefined ? +data.health : 100,
    // Singleplayer: the weapon it carries (0 = none; with one, no animation), what it is (neutral, guard of the player or enemy)
    // and whether it follows the player (a guard) or chases him (an enemy) instead of staying where it appeared
    weapon: data.weapon | 0,
    role: ['guard', 'enemy'].includes(data.role) ? data.role : 'neutral',
    follow: !!data.follow,
    ammoInfinite: data.ammoInfinite !== false, // infinite ammunition (the default) or the amount in `ammo`; when it runs out the weapon is thrown away
    ammo: Math.max(1, Math.min(9999, Math.round(+data.ammo || 100))),
    speedPct: Math.max(100, Math.min(200, Math.round(+data.speedPct || 100))), // speed of movement: 100% (normal) up to 200%
    runFast: data.runFast !== false, // how it runs to the player: fast (sprint) or normal (not for the neutral ones)
    respawn: Math.max(0, Math.min(36000, +data.respawn || 0)), // when it is not invulnerable and dies: seconds to come back (0 = stays dead)
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
    anim: data.anim && !(data.weapon | 0) ? {
      lib: String(data.anim.lib || 'PED'),
      name: String(data.anim.name || 'IDLE_chat'),
      delta: +data.anim.delta || 4.1,
      loop: data.anim.loop ?? 1,
      lockx: data.anim.lockx ?? 0,
      locky: data.anim.locky ?? 0,
      freeze: data.anim.freeze ?? 0,
      time: +data.anim.time || 0,
    } : null,
    // Multiplayer for open.mp: a NPC controlled by the server instead of an actor (see ompNpc.js)
    npc: data.npc ? normalizeNpc(data.npc) : null,
    areas: areaList(data.areas),
  };
}

// Singleplayer door (enex): an outside marker and an inside marker joined by the name. "rot" is the way the player faces after coming through (degrees, 0 = north)
export function newDoorName(doors, wanted = '') {
  const clean = String(wanted).toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 8);
  const used = new Set(doors.map(d => d.name));
  if (clean && !used.has(clean)) return clean;
  for (let i = 1; ; i++) { const n = 'ENT_' + String(i).padStart(2, '0'); if (!used.has(n)) return n; }
}

// A side still to be set (a door made inside an interior has no outside yet, one made outside has no inside yet) is null in the data
// The ids of a project file go into the page (data-uid="..."): one written by hand that is not made of letters, numbers, _ and - takes a new one
const okId = (v) => /^[\w-]{1,64}$/.test(String(v));
function safeIds(data) {
  const bad = new Map();
  const look = (list, key) => { for (const o of Array.isArray(list) ? list : []) if (o && o[key] && !okId(o[key])) bad.set(o[key], newUid()); };
  for (const k of [...KINDS, 'doors']) look(data[k], 'uid');
  if (!bad.size) return data;
  const walk = (v) => (Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [bad.get(k) ?? k, walk(x)])) : bad.get(v) ?? v);
  return walk(data);
}

export function makeDoor(data) {
  const n = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
  const side = (s) => (s === null ? null : { x: n(s?.x), y: n(s?.y), z: n(s?.z), rot: n(s?.rot) });
  return {
    uid: data.uid && okId(data.uid) ? data.uid : newUid(),
    name: String(data.name || 'ENT_01').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 8) || 'ENT_01',
    out: side(data.out),
    in: side(data.in),
    interior: Math.max(0, Math.min(255, n(data.interior, 1) | 0)), // Singleplayer: 1 at least (the dialog keeps it)
    size: Math.max(0.5, n(data.size, 1.5)),
    flagsOut: n(data.flagsOut, 4) | 0, flagsIn: n(data.flagsIn, 0) | 0,
    skyOut: n(data.skyOut, 0) | 0, skyIn: n(data.skyIn, 4) | 0, peds: n(data.peds, 2) | 0,
    timeOn: n(data.timeOn, 0) | 0, timeOff: n(data.timeOff, 24) | 0,
    mp: makeDoorMp(data.mp),
  };
}

// Whether a side of a door ('out' or 'in') has its point; a door with a side still to be set stays in the project but is not exported
// (Multiplayer and Singleplayer) nor loaded on the test server
export const doorSideSet = (door, side) => {
  const s = door?.[side];
  return !!s && Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z);
};
export const doorReady = (door) => doorSideSet(door, 'out') && doorSideSet(door, 'in');
// Entrances that lead to the same place of the same room (many shops, one inside) share the marker that takes the player out: who leaves goes
// back to the entrance they came in by, as in the shops of the game. For each entrance, the number of the first one of its room (its own: no other)
export function doorRooms(doors, sp) {
  const same = (a, b) => (a.interior | 0) === (b.interior | 0) && (sp || (a.mp?.inWorld | 0) === (b.mp?.inWorld | 0)) && Math.hypot(a.in.x - b.in.x, a.in.y - b.in.y) < 1 && Math.abs(a.in.z - b.in.z) < 1.5;
  return doors.map((d, i) => { const k = d.in ? doors.findIndex(e => e.in && same(e, d)) : -1; return k < 0 ? i : k; });
}

// Multiplayer side of a door: what marks it (a pickup of `model` or a checkpoint), the interior and virtual world of the outside side, the
// virtual world of the inside side, only on foot, the dark screen while changing places and the 3D texts at the two sides
export const DOOR_PICKUP_MODEL = 19902;
export function makeDoorMp(data) {
  const d = data || {};
  const n = (v, f) => (Number.isFinite(+v) ? +v : f);
  return {
    marker: d.marker === 'checkpoint' ? 'checkpoint' : 'pickup',
    model: Math.max(0, n(d.model, DOOR_PICKUP_MODEL) | 0) || DOOR_PICKUP_MODEL,
    outInterior: Math.max(0, Math.min(255, n(d.outInterior, 0) | 0)),
    outWorld: Math.max(0, n(d.outWorld, 0) | 0),
    inWorld: Math.max(0, n(d.inWorld, 0) | 0),
    onFoot: d.onFoot !== false,
    fade: d.fade !== false,
    label: Boolean(d.label),
    labelOut: String(d.labelOut ?? '').slice(0, 64),
    labelIn: String(d.labelIn ?? '').slice(0, 64),
    // Heights added to the default ones: the pickup at the feet + 0.5 + pickupZ, the 3D texts at the feet + 1.3 + labelZ
    pickupZ: doorHeight(d.pickupZ),
    labelZ: doorHeight(d.labelZ),
    // With the checkpoint: its size in the game (SetPlayerCheckpoint / CreateDynamicCP). The size of Advanced (door.size) is the
    // area of the Singleplayer doors
    cpSize: doorCpSize(d.cpSize),
  };
}
export const doorHeight = (v) => (Number.isFinite(+v) ? Math.round(Math.max(-10, Math.min(10, +v)) * 100) / 100 : 0);
export const doorCpSize = (v) => (Number.isFinite(+v) && +v > 0 ? Math.round(Math.max(1, Math.min(20, +v)) * 100) / 100 : 1);
export const DOOR_PICKUP_Z = 0.5, DOOR_LABEL_Z = 1.3;

// Multiplayer: how far in front of the other side's marker (along its arrow) the player lands. Out of the reach of what sets that
// marker off, so nothing takes him back by itself and he goes in again as soon as he steps on it (no waiting). Measured in the game
// (SA-MP 0.3.7 client): the pickup is taken up to about 1.3 m across from its point (DOOR_PICKUP_REACH with a margin); the checkpoint
// fires when the player's position (the middle of the body, 1 m above the feet) is within its size of its point, a sphere, so the
// scripts put that point 1 m above the floor (DOOR_CP_Z) and the size is the reach across; a driver, the area of the drivers
// (DOOR_CAR_R, the doors with a pickup) or the checkpoint. foot / car in meters
export const DOOR_PICKUP_REACH = 1.4, DOOR_CAR_R = 3.5, DOOR_CP_Z = 1.0;
export function doorLanding(door) {
  const m = door?.mp || {}, cp = m.marker === 'checkpoint';
  const reach = cp ? doorCpSize(m.cpSize) : DOOR_PICKUP_REACH;
  const r = (v) => Math.round(v * 10) / 10;
  return { foot: r(reach + 0.6), car: r((cp ? reach : DOOR_CAR_R) + 1.5) };
}

// Singleplayer world settings: where the player appears whatever the saved game (null = where the save was), fixed weather and time (-1 = free)
export function makeWorld(data) {
  const d = data || {};
  const n = (v, f) => (Number.isFinite(+v) ? +v : f);
  return { spawn: null, weather: Math.max(-1, Math.min(45, n(d.weather, -1) | 0)), hour: Math.max(-1, Math.min(23, n(d.hour, -1) | 0)), minute: Math.max(0, Math.min(59, n(d.minute, 0) | 0)) };
}

// The name of a Multiplayer model's files on the server (letters, digits and _, with its AddSimpleModel id)
export const mpFileName = (m) => `${String(m.label || 'model').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 16) || 'model'}_${Math.abs(m.mpId)}`;
// The base model of a new Multiplayer model: a SA-MP plane made for writing, see-through for whoever does not load the model
export const DEFAULT_BASE_ID = 19477;
// (on the server each model has a folder with its name)
export const addSimpleModelLine = (m) => { const n = mpFileName(m); return `AddSimpleModel(${m.world ?? -1}, ${m.baseId || DEFAULT_BASE_ID}, ${m.mpId}, "${n}/${n}.dff", "${n}/${n}.txd");`; };
// The own models the editor knows: the catalog (projects/models) and, one for each code, every model of the open projects, of the
// catalog and of the prefabs. ui/customModels.js keeps the lists as the folders are and says which ids nothing else uses.
export const modelLibrary = {
  models: [], catalog: [],
  freeId: (taken) => { let id = 18630; while (taken.has(id)) id--; return id; },
  freeMpId: (taken) => { let id = -1000; while (taken.has(id)) id--; return id; },
};
// The id an own model has in the game: a removed one has no files to send, so its base model takes its place
export const mpModelId = (m) => (m.missing ? m.baseId : m.mpId);
// The own models that an object, a pickup, a texture or a TextDraw ("mdl-<id>:<texture>") of a Multiplayer project uses
export function mpModelsInUse(project) {
  const used = new Set(), sprites = new Set();
  for (const o of project.objects || []) { used.add(o.model); for (const mt of o.materials || []) used.add(mt.model); }
  for (const o of project.pickups || []) used.add(o.model);
  for (const td of project.textDraws || []) { const s = /^mdl-(\d+):/i.exec(String(td.text || '')); if (s) sprites.add(-s[1]); }
  return (project.customModels || []).filter(m => m.mpId && !m.missing && (used.has(m.id) || sprites.has(m.mpId)));
}

// An own model as the editor uses it: its id in the game's range, its code (asset) and the files it has, named by what is in
// them (so a changed file is read again). place: where this one is ("p" the project, "c" the catalog, "f" the prefabs); family: the
// model it is a version of; missing: the project uses it and it is nowhere anymore
export function makeCustomModel(data) {
  return {
    uid: data.uid || newUid(),
    id: data.id | 0, asset: String(data.asset || ''), label: String(data.label || 'Modelo'),
    dff: String(data.dff || ''), txd: String(data.txd || ''), col: String(data.col || ''),
    drawDist: Math.max(20, +data.drawDist || 300),
    // Multiplayer (AddSimpleModel): its id (-1000 down), the model shown to whoever does not load it, the virtual world
    mpId: Math.min(0, data.mpId | 0), baseId: Math.max(0, data.baseId | 0) || DEFAULT_BASE_ID, world: Number.isFinite(+data.world) ? Math.max(-1, data.world | 0) : -1,
    kind: data.kind === 'picture' ? 'picture' : 'model',
    textures: Array.isArray(data.textures) ? data.textures.map(s => String(s).slice(0, 31)).slice(0, 64) : [],
    // Singleplayer: how the mod shows it (editor/ideFlags.js) and the hours of the day when it is there
    ...(data.flags > 0 ? { flags: data.flags | 0 } : {}), ...(data.timeOn >= 0 && data.timeOff >= 0 && data.timeOn !== data.timeOff ? { timeOn: data.timeOn | 0, timeOff: data.timeOff | 0 } : {}),
    family: String(data.family || data.asset || ''), place: data.place || '',
    // shaded (ui/modelShade.js): the options, and the file with the DFF of before
    ...(data.shade ? { shade: { ...shadeOptions(data.shade), split: data.shade.split === true } } : {}), ...(data.original ? { original: String(data.original) } : {}),
    ...(data.missing ? { missing: true } : {}),
  };
}

export function makeRemoved(data) {
  return {
    uid: data.uid || newUid(),
    model: data.model | 0, x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
    radius: data.radius ?? 0.25, name: data.name || '',
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
  };
}

// Removed ground vegetation (Singleplayer): one entry per terrain model, with the collision faces whose vegetation was removed
// and a point of the first removal (to go to it from the item list)
export function makeVegRemoved(data) {
  const faces = Array.isArray(data.faces) ? data.faces : data.faceIndex !== undefined ? [data.faceIndex] : [];
  return {
    uid: data.uid || newUid(),
    colFile: String(data.colFile || '').toLowerCase(),
    model: String(data.model || data.modelName || '').toLowerCase(),
    faces: [...new Set(faces.map(f => f | 0).filter(f => f >= 0))].sort((a, b) => a - b),
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
  };
}

// The water of the map the project changed, deleted or made (Singleplayer): see editor/waterModel.js
export const makeWater = (data) => makeWaterItem(data, data.uid || newUid());

// The first format kept one entry per face: those become one entry per model
function groupVegRemoved(list) {
  const out = [], byModel = new Map();
  for (const r of list || []) {
    if (!r) continue;
    const model = String(r.model || r.modelName || '').toLowerCase(), key = model + '|' + String(r.colFile || '').toLowerCase();
    const faces = Array.isArray(r.faces) ? r.faces : r.faceIndex !== undefined ? [r.faceIndex] : [];
    const same = byModel.get(key);
    if (same) { same.faces.push(...faces); continue; }
    const entry = { ...r, faces: [...faces] };
    byModel.set(key, entry);
    out.push(entry);
  }
  return out;
}

export function makeLabel(data) {
  return {
    uid: data.uid || newUid(),
    text: data.text !== undefined ? String(data.text) : 'Texto 3D',
    color: data.color !== undefined ? (data.color | 0) : (0xFFFFFFFF | 0),          // (as a saved project reads it back: -1)
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
    drawDist: data.drawDist !== undefined ? +data.drawDist : 40.0,
    scale: data.scale !== undefined ? +data.scale : 1.0,
    world: data.world !== undefined ? (data.world | 0) : 0,
    interior: data.interior !== undefined ? (data.interior | 0) : -1,
    testLOS: data.testLOS ? 1 : 0,
    areas: areaList(data.areas),
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
  };
}

// What happens when the player enters a checkpoint or takes a pickup (Singleplayer), or when an area fires (both modes): a type and its
// settings, a price and a message. One list for all of them: the names and the mode each type works in are in ui/spInspector.js (TYPES)
export const ACTION_TYPES = ['none', 'message', 'health', 'armour', 'money', 'weapon', 'ammo', 'skills', 'wanted', 'teleport', 'vehicle', 'repair', 'nitro', 'jetpack', 'save', 'skin', 'weather', 'time', 'explosion',
  'statFat', 'statMuscle', 'statStamina', 'statLung', 'statMaxHealth', 'statRespect', 'statSex', 'hungerOff',
  'chat', 'disarm', 'proof', 'push', 'flip', 'speed', 'sound', 'audio', 'audioStop', 'gate', 'camera', 'density', 'items', 'boundsSet', 'boundsClear', 'route'];
export const WANTED_OPS = ['set', 'add', 'sub', 'max'];
export const GATE_OPS = ['open', 'close', 'toggle'];
// Permanent id of a Singleplayer project (16 hex digits): links the project to its installed mod even after a rename
export const MOD_ID_RE = /^[0-9a-f]{16}$/;
export function newModId() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
// Singleplayer menu of a pickup or checkpoint: options chosen from the actions, shown by the game's own menu panel.
// The game's menu takes up to 12 rows, and its font only draws plain letters and a few signs
export const MENU_MAX = 12;
export const MENU_TEXT_MAX = 30;
export const MENU_BAD_CHARS = /[^A-Za-z0-9 .,!?'()\-+/:$]/g;
// (an accent only leaves its letter, as in the panel: a name put by Find and replace or that came with a file lost the whole letter)
export const menuText = (s) => plainLetters(String(s || '')).replace(MENU_BAD_CHARS, '').replace(/\s+/g, ' ').slice(0, MENU_TEXT_MAX);
export function makeMenu(d) {
  if (!d || typeof d !== 'object') return null;
  const options = (Array.isArray(d.options) ? d.options : []).slice(0, MENU_MAX).map(o => ({ ...makeAction(o), once: false, label: menuText(o && o.label) }))
    .filter(o => o.type !== 'none');
  return { on: !!d.on, title: menuText(d.title), options };
}
// Skins the player cannot wear in the singleplayer game: the story characters (special models, loaded by the missions in the slots 290 to 299,
// which are empty otherwise), those slots, and 300 to 311, which only SA-MP has. The game crashes when the player takes one of them
const SP_SKIN_MISSING = new Set([1, 2, 3, 4, 5, 6, 8, 42, 65, 74, 86, 119, 149, 208, 265, 266, 267, 268, 269, 270, 271, 272, 273, 289]);
export const spSkinOk = (id) => Number.isInteger(id) && id >= 0 && id < 290 && !SP_SKIN_MISSING.has(id);
export const STAT_RANGE ={ statMaxHealth: [569, 1000] }; // the least and the most of the stats an action changes (0 to 1000 for the others)
export function makeAction(data) {
  const d = data || {};
  const n = (v, f) => (Number.isFinite(+v) ? +v : f);
  // The old actions Maximum/Minimum of a stat are now one action that changes it, with the value chosen (the armour ones are gone)
  const OLD = { strengthMax: ['statMaxHealth', 1000], strengthMin: ['statMaxHealth', 569], healthMax: ['statMaxHealth', 1000], healthMin: ['statMaxHealth', 569] };
  Object.assign(OLD, {
    fatMax: ['statFat', 1000], fatMin: ['statFat', 0], muscleMax: ['statMuscle', 1000], muscleMin: ['statMuscle', 0],
    staminaMax: ['statStamina', 1000], staminaMin: ['statStamina', 0], lungMax: ['statLung', 1000], lungMin: ['statLung', 0],
    respectMax: ['statRespect', 1000], respectMin: ['statRespect', 0], sexMax: ['statSex', 1000], sexMin: ['statSex', 0],
  });
  const old = OLD[d.type];
  const kind = old ? old[0] : d.type;
  const [lo, hi] = STAT_RANGE[kind] || [0, 1000];
  return {
    type: ACTION_TYPES.includes(kind) ? kind : 'none',
    statValue: Math.max(lo, Math.min(hi, n(old ? old[1] : d.statValue, 1000) | 0)), // the value of a stat action (the most by default)
    price: Math.max(0, Math.min(99999999, n(d.price, 0) | 0)),
    once: !!d.once,
    text: String(d.text || '').slice(0, 200),
    msgStyle: d.msgStyle === 'box' ? 'box' : 'text', // on the screen, or in the game's black help box
    amount: Math.max(0, Math.min(99999999, n(d.amount, 100) | 0)),
    weapon: n(d.weapon, 22) | 0, ammo: Math.max(1, Math.min(99999, n(d.ammo, 200) | 0)),
    stars: Math.max(0, Math.min(6, n(d.stars, 0) | 0)),
    x: n(d.x, 0), y: n(d.y, 0), z: n(d.z, 0), rot: n(d.rot, 0),
    model: Math.max(400, Math.min(611, n(d.model, 411) | 0)), // only vehicle models (400 to 611): any other one crashes the game
    // its own field (the vehicle one is 400 to 611); the actions saved before took the vehicle's
    skin: ((v) => (v >= 0 && v <= 311 ? v : 0))(n(d.skin !== undefined ? d.skin : (d.type === 'skin' ? d.model : 0), 0) | 0),
    weather: Math.max(0, Math.min(45, n(d.weather, 0) | 0)),
    hour: Math.max(0, Math.min(23, n(d.hour, 12) | 0)), minute: Math.max(0, Math.min(59, n(d.minute, 0) | 0)),
    explosion: [0, 1, 2, 4].includes(n(d.explosion, 0) | 0) ? n(d.explosion, 0) | 0 : 0,
    // what the actions of the areas added (older actions get the defaults)
    wait: Math.max(0, Math.min(600000, n(d.wait, 0) | 0)),             // ms before it runs (the actions of an area run one after the other)
    heal: Math.max(0, Math.min(1000, n(d.heal, 0) | 0)),               // health: 0 fills it up, more adds that much
    interior: Math.max(0, Math.min(255, n(d.interior, 0) | 0)), world: Math.max(0, Math.min(2147483647, n(d.world, 0) | 0)), // teleport
    color: (n(d.color, 0xFFFFFFFF) >>> 0),                              // chat
    gtStyle: Math.max(0, Math.min(6, n(d.gtStyle, 3) | 0)),             // GameText (Multiplayer)
    time: Math.max(100, Math.min(600000, n(d.time, 3000) | 0)),         // ms a text or a camera lasts
    wantedOp: WANTED_OPS.includes(d.wantedOp) ? d.wantedOp : 'set',
    sound: Math.max(0, Math.min(99999, n(d.sound, 1058) | 0)),
    url: String(d.url || '').replace(/[\r\n"]/g, '').slice(0, 250), dist: Math.max(0, Math.min(10000, n(d.dist, 0))), // audio
    target: typeof d.target === 'string' && okId(d.target) ? d.target : '', gateOp: GATE_OPS.includes(d.gateOp) ? d.gateOp : 'open',
    routeOp: ROUTE_OPS.includes(d.routeOp) ? d.routeOp : 'start', stop: Math.max(0, Math.min(MAX_STOPS - 1, n(d.stop, 0) | 0)), // route: what it does, the stop (goto)
    speed: Math.max(0, Math.min(400, n(d.speed, 60) | 0)),              // km/h
    cam: typeof d.cam === 'string' && okId(d.cam) ? d.cam : '',         // a camera of the project ('' = the position of the action)
    lx: n(d.lx, 0), ly: n(d.ly, 0), lz: n(d.lz, 0),                      // where the camera looks
    cars: Math.max(0, Math.min(5, n(d.cars, 0.2))), peds: Math.max(0, Math.min(5, n(d.peds, 0.2))), // density (Singleplayer)
    items: areaList(d.items), on: d.on !== false,                       // show (true) or hide the items; proof on or off
    bound: typeof d.bound === 'string' && okId(d.bound) ? d.bound : '',
    untilLeave: d.untilLeave !== false,                                 // what lasts (speed, proof, density, bounds, camera) ends when the player leaves the area
  };
}

export function makePickup(data) {
  return {
    uid: data.uid || newUid(),
    model: data.model !== undefined ? (data.model | 0) : 1240,
    ...idMemory('pickups', data),
    type: data.type !== undefined ? (data.type | 0) : 1,
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
    world: data.world !== undefined ? (data.world | 0) : 0,
    interior: data.interior !== undefined ? (data.interior | 0) : -1,
    action: data.action ? makeAction(data.action) : null,
    menu: data.menu ? makeMenu(data.menu) : null,
    areas: areaList(data.areas),
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
  };
}

// The player's spawn point (Singleplayer): at most one. Wherever the saved game was, the player appears here facing rz
export function makeSpawn(data) {
  return {
    uid: data.uid || newUid(),
    kind: 'spawns',
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0, rz: +data.rz || 0,
    comment: '', preComment: '', blankLinesBefore: 0, projectId: data.projectId || '', raw: null,
  };
}

export function makeGangZone(data) {
  const rawName = data.name ? String(data.name).trim() : (data.comment ? String(data.comment).replace(/^\/\/\s*/, '').trim() : '');
  const gzName = rawName || 'GangZone';
  return {
    uid: data.uid || newUid(),
    name: gzName,
    minx: Number(data.minx !== undefined ? data.minx : data.minX) || 0,
    miny: Number(data.miny !== undefined ? data.miny : data.minY) || 0,
    maxx: Number(data.maxx !== undefined ? data.maxx : data.maxX) || 0,
    maxy: Number(data.maxy !== undefined ? data.maxy : data.maxY) || 0,
    color: data.color !== undefined ? (data.color | 0) : (0xFF000080 | 0),
    // zones made together (a radar drawing): listed, selected and deleted as one
    group: normalizeGroup(data.group),
    comment: gzName,
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
  };
}

// ---------------------------------------------------------------------------  areas (editor/areas.js)
// An area: a shape on the map with optional triggers. x, y, z: its anchor (the middle; the bottom of a cylinder, a cuboid and a polygon with
// heights; where it is drawn for a circle, a rectangle and a polygon without heights, which have no height); rz: its turn (a turned rectangle
// or cuboid is exported as a polygon); r: the radius; sx, sy: the size of a rectangle or cuboid; h: the height; points: the corners of a polygon
// around the anchor. attach: the object or vehicle it goes with (offsets from it). worlds, interiors, players: Multiplayer lists (empty = all)
export const AREA_SHAPES = ['circle', 'cylinder', 'sphere', 'rectangle', 'cuboid', 'polygon'];
export const AREA_WHEN = ['enter', 'leave', 'stay', 'key', 'while'];
export const AREA_COLORS = [0x3FB950, 0x4D8CF5, 0xF2CF3B, 0xE0383E, 0xB57EDC, 0x22C1C3, 0xF0A630, 0xFF66AA];
const fnum = (v, d, lo, hi) => { const x = +v; return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
const r3 = (v) => Math.round(v * 1000) / 1000;
const intList = (a, lo, hi, max = 64) => (Array.isArray(a) ? [...new Set(a.map(v => Math.trunc(+v)).filter(v => Number.isFinite(v) && v >= lo && v <= hi))].slice(0, max) : []);
const AREA_KEY_RE = /^KEY_[A-Z_]{1,24}$/;
export function makeTrigger(d) {
  d = d && typeof d === 'object' ? d : {};
  const hour = (v) => (Number.isInteger(+v) && +v >= 0 && +v <= 23 ? +v : -1);
  return {
    when: AREA_WHEN.includes(d.when) ? d.when : 'enter',
    seconds: r3(fnum(d.seconds, 5, 0.5, 3600)),                         // stay: how long inside; while: how often
    key: AREA_KEY_RE.test(d.key || '') ? d.key : 'KEY_YES',             // Multiplayer key
    spKey: Math.max(1, Math.min(255, Math.trunc(+d.spKey) || 89)),       // Singleplayer key (89 = Y)
    on: ['any', 'foot', 'vehicle'].includes(d.on) ? d.on : 'any',
    models: intList(d.models, 400, 611), seat: ['any', 'driver', 'passenger'].includes(d.seat) ? d.seat : 'any',
    hourFrom: hour(d.hourFrom), hourTo: hour(d.hourTo), skins: intList(d.skins, 0, 311),
    minSpeed: Math.round(fnum(d.minSpeed, 0, 0, 400)),                   // km/h (0: any speed)
    once: !!d.once, cooldown: r3(fnum(d.cooldown, 0, 0, 86400)),
    actions: (Array.isArray(d.actions) ? d.actions : []).slice(0, 32).map(makeAction).filter(a => a.type !== 'none'),
  };
}
export function makeArea(data) {
  const d = data || {};
  const shape = AREA_SHAPES.includes(d.shape) ? d.shape : 'cuboid';
  let points = (Array.isArray(d.points) ? d.points : []).map(p => [+p?.[0], +p?.[1]]).filter(p => p.every(Number.isFinite)).slice(0, 200).map(p => p.map(r3));
  if (points.length < 3) points = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  const att = d.attach && typeof d.attach.to === 'string' && okId(d.attach.to) ? { to: d.attach.to, ox: r3(+d.attach.ox || 0), oy: r3(+d.attach.oy || 0), oz: r3(+d.attach.oz || 0) } : null;
  return {
    uid: data?.uid || newUid(),
    name: String(d.name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || 'Área',
    shape,
    x: +d.x || 0, y: +d.y || 0, z: +d.z || 0, rz: ((+d.rz || 0) % 360 + 360) % 360,
    r: r3(fnum(d.r, 10, 0.5, 20000)), sx: r3(fnum(d.sx, 20, 0.5, 40000)), sy: r3(fnum(d.sy, 20, 0.5, 40000)), h: r3(fnum(d.h, 10, 0.1, 10000)),
    limited: !!d.limited, points,
    color: Number.isInteger(+d.color) ? (+d.color & 0xFFFFFF) : AREA_COLORS[0],
    priority: Math.round(fnum(d.priority, 0, -1000, 1000)),
    attach: att,
    worlds: intList(d.worlds, -1, 2147483647), interiors: intList(d.interiors, -1, 255), players: intList(d.players, 0, 999),
    spectate: d.spectate !== false,
    triggers: (Array.isArray(d.triggers) ? d.triggers : []).slice(0, 16).map(makeTrigger),
    group: normalizeGroup(d.group),
    comment: d.comment ? String(d.comment) : '',
    preComment: d.preComment ? String(d.preComment) : '',
    blankLinesBefore: +d.blankLinesBefore || 0,
    projectId: d.projectId || '',
    raw: null,
  };
}
// World bounds (Multiplayer, SetPlayerWorldBounds): a rectangle of the map the player cannot leave. x, y: its middle; sx, sy: its size; z: where its
// walls start on the map. onSpawn: applied when the player spawns (otherwise only by an action of an area)
export function makeBound(data) {
  const d = data || {};
  return {
    uid: data?.uid || newUid(),
    name: String(d.name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || 'Limite',
    x: +d.x || 0, y: +d.y || 0, z: +d.z || 0,
    sx: r3(fnum(d.sx, 200, 1, 40000)), sy: r3(fnum(d.sy, 200, 1, 40000)),
    onSpawn: !!d.onSpawn,
    comment: d.comment ? String(d.comment) : '',
    preComment: d.preComment ? String(d.preComment) : '',
    blankLinesBefore: +d.blankLinesBefore || 0,
    projectId: d.projectId || '',
    raw: null,
  };
}

// ---------------------------------------------------------------------------  sequences of objectives (editor/sequences.js)
// A sequence: a tutorial or a simple mission made of steps in order (both modes). Each step has a kind (SEQ_STEPS), the text of its objective, a
// marker on the map and the radar, actions when it starts and when it ends (the list of the areas) and may fail by time, by dying or by leaving
// the vehicle. At the end: a prize (money, a weapon, a teleport) and a message. Multiplayer: commands start and cancel it (cmd, cancelCmd), each
// player at his own step; Singleplayer: a marker on the map starts it (start), like the side missions of the game.
// A step: goto (an area or a point), vehicle (a vehicle of the project, or any vehicle of the models), reach (a point in `seconds`), pickup (a
// pickup of the project), stay (in an area for `seconds`), wait (`seconds`, with a camera of the project or none)
export const SEQ_STEPS = ['goto', 'vehicle', 'reach', 'pickup', 'stay', 'wait'];
export const SEQ_MAX_STEPS = 32;
export const SEQ_MAX_ACTIONS = 16;
const cmdWord = (v, d) => String(v ?? '').replace(/^\/+/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 24) || d;
const seqText = (v, max = 200) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max);
const seqActions = (a) => (Array.isArray(a) ? a : []).slice(0, SEQ_MAX_ACTIONS).map(makeAction).filter(x => x.type !== 'none');
export function makeSeqStep(d) {
  d = d && typeof d === 'object' ? d : {};
  const ref = (v) => (typeof v === 'string' && okId(v) ? v : '');
  return {
    type: SEQ_STEPS.includes(d.type) ? d.type : 'goto',
    text: seqText(d.text),                                             // the objective, on the screen when the step starts
    textTime: Math.round(fnum(d.textTime, 6000, 500, 60000)),          // ms
    target: d.target === 'area' ? 'area' : 'point',                    // goto: an area or a point
    area: ref(d.area),                                                 // goto (area), stay
    x: r3(+d.x || 0), y: r3(+d.y || 0), z: r3(+d.z || 0), size: r3(fnum(d.size, 3, 1, 50)), // goto (point), reach: the checkpoint and its size
    vehicle: ref(d.vehicle), models: intList(d.models, 400, 611, 16), // vehicle: one of the project, or any of the models (none: any vehicle)
    pickup: ref(d.pickup),
    seconds: r3(fnum(d.seconds, 10, 0.5, 3600)),                      // reach: the time to get there; stay: the time inside; wait: how long
    cam: ref(d.cam),                                                   // wait: a camera of the project ('' = none)
    marker: d.marker !== false,                                        // on the map and the radar
    failTime: r3(fnum(d.failTime, 0, 0, 3600)),                        // s (0 = no limit; reach has its own)
    failDeath: d.failDeath !== false, failVehicle: !!d.failVehicle,
    onStart: seqActions(d.onStart), onEnd: seqActions(d.onEnd),
  };
}
export function makeSequence(data) {
  const d = data || {}, pz = d.prize && typeof d.prize === 'object' ? d.prize : {}, st = d.start && typeof d.start === 'object' ? d.start : {};
  const weapon = Math.max(0, Math.min(46, Math.round(+pz.weapon) || 0));
  return {
    uid: data?.uid || newUid(),
    kind: 'sequences',
    name: seqText(d.name, 60).trim() || 'Sequência',
    cmd: cmdWord(d.cmd, 'missao'), cancelCmd: cmdWord(d.cancelCmd, 'cancelar'),     // Multiplayer, without the /
    // Singleplayer: the marker that starts it and its icon on the radar (a map icon of the game; 15, CJ, like the game's own missions)
    start: { x: r3(+st.x || 0), y: r3(+st.y || 0), z: r3(+st.z || 0), icon: Number.isInteger(+st.icon) && +st.icon >= 5 && +st.icon <= 63 ? +st.icon : 15 },
    cancelKey: Math.max(1, Math.min(255, Math.trunc(+d.cancelKey) || 8)),          // Singleplayer: the key that cancels it (8 = Backspace)
    endText: seqText(d.endText), failText: seqText(d.failText),
    prize: {
      money: Math.max(0, Math.min(99999999, Math.round(+pz.money) || 0)), weapon, ammo: Math.max(1, Math.min(9999, Math.round(+pz.ammo) || 100)),
      teleport: !!pz.teleport, x: r3(+pz.x || 0), y: r3(+pz.y || 0), z: r3(+pz.z || 0), rot: r3(+pz.rot || 0),
      interior: Math.max(0, Math.min(255, Math.round(+pz.interior) || 0)), world: Math.max(0, Math.min(2147483647, Math.round(+pz.world) || 0)),
    },
    steps: (Array.isArray(d.steps) ? d.steps : []).slice(0, SEQ_MAX_STEPS).map(makeSeqStep),
    comment: d.comment ? String(d.comment) : '',
    preComment: d.preComment ? String(d.preComment) : '',
    blankLinesBefore: +d.blankLinesBefore || 0,
    projectId: d.projectId || '',
    raw: null,
  };
}

// Layout aids of the TextDraw editor kept with the project: guides (x: vertical lines, y: horizontal lines,
// in 640x448 units) and the margin of the screen. Nothing of it is exported.
export function makeTdLayout(data) {
  const list = (a, max) => (Array.isArray(a) ? a : []).map(Number).filter(v => Number.isFinite(v) && v >= 0 && v <= max)
    .map(v => Math.round(v * 100) / 100).slice(0, 200);
  const m = Number(data?.margin);
  return { x: list(data?.x, 640), y: list(data?.y, 448), margin: Number.isFinite(m) ? Math.max(0, Math.min(200, m)) : 20 };
}

// Version 2: the fields store exactly the SA-MP parameters (TextDrawLetterSize, TextDrawTextSize...).
// Old projects stored the editor's width/height and were converted only on export.
const TD_VERSION = 2;

function migrateLegacyTextDraw(data) {
  const d = { ...data };
  const font = d.font !== undefined ? (d.font | 0) : 1;
  if (font === 4 || font === 5) return d;
  const align = d.align ?? d.alignment ?? 1;
  const x = +d.x || 0;
  const sizeX = +d.textSizeX || 0, sizeY = +d.textSizeY || 0;
  const isBoxPure = d.isBox || d.text === '_' || !d.text || String(d.text).trim() === '';
  if (d.useBox) {
    let w;
    if (align === 1) w = sizeX > x ? sizeX - x : Math.max(20, sizeX || 100);
    else if (align === 3) w = sizeX < x && sizeX > 0 ? x - sizeX : Math.max(20, sizeX || 100);
    else w = Math.max(20, sizeX || 100);
    const h = sizeY > 0 ? sizeY : (isBoxPure ? 20 : 23);
    if (align === 2) { d.textSizeX = h; d.textSizeY = w; }
    else { d.textSizeX = align === 3 ? x - w : x + w; d.textSizeY = h; }
    if (isBoxPure) { d.letterSizeX = 0; d.letterSizeY = +(h / 22).toFixed(4); }
  } else {
    d.textSizeX = align === 3 ? 0 : 640;
    d.textSizeY = align === 2 ? 640 : 480;
  }
  return d;
}

// Sprite name as the game finds it (library and texture)
function normalizeSpriteName(text) {
  const colon = text.indexOf(':');
  if (colon === -1) return text;
  const lib = text.slice(0, colon).toLowerCase();
  const tex = text.slice(colon + 1);
  const tLow = tex.toLowerCase();
  if (lib === 'loadscs' || lib === 'loadsuk') return 'LOADSUK:' + (tLow === 'loadsc0' ? 'loadscuk' : tLow);
  if (lib.startsWith('loadsc')) return lib + ':' + tLow;
  if (lib === 'hud') return 'hud:' + (tLow === 'radar_ring' || tLow === 'radarringplane' ? 'radarRingPlane' : tex);
  if (lib.startsWith('ld_')) return lib.toUpperCase() + ':' + tLow;
  return text;
}

// Progress bar (Progress Bar Plus, ProgressBar.inc): calls to create, set the value and show to the player
export const PB_INCLUDE = '#include <ProgressBar>//https://github.com/Walter-Correa/Progress-Bar-Plus';
export const PB_DIRECTIONS = ['PB_DIR_RIGHT', 'PB_DIR_LEFT', 'PB_DIR_UP', 'PB_DIR_DOWN'];

// ProgressBar.inc limits (the same PB_BORDER_MIN/MAX and PB_BLINK_MIN/MAX as the include); a border of 0 (PB_BORDER_NONE) has no border
export const PB_LIMITS = { borderMin: 0.5, borderMax: 5, borderDefault: 1, borderYRatio: 1.25, minInner: 1, blinkMin: 50, blinkMax: 60000, blinkDefault: 250 };
const clampNum = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
export const clampPbBorder = (v) => { const n = Number(v); return Number.isFinite(n) && n <= 0 ? 0 : clampNum(v, PB_LIMITS.borderMin, PB_LIMITS.borderMax, PB_LIMITS.borderDefault); };
// Largest border that fits in the bar (like PB_FitBorder in the include): leaves PB_MIN_INNER of interior,
// remembering that the top and bottom border is 1.25 times the sides. Every bar has at least the minimum.
export function maxPbBorder(width, height) {
  const w = Number(width) || 0, h = Number(height) || 0;
  const limit = Math.min(PB_LIMITS.borderMax, (w - PB_LIMITS.minInner) / 2, (h - PB_LIMITS.minInner) / (2 * PB_LIMITS.borderYRatio));
  return Math.max(PB_LIMITS.borderMin, Math.floor(limit * 100) / 100);
}
export const fitPbBorder = (v, width, height) => Math.min(clampPbBorder(v), maxPbBorder(width, height));
// Smallest bar of each style, in PB_STYLE_* order (PB_BAR/RING/CIRCLE_MIN_WIDTH and _HEIGHT in the include):
// CreatePlayerProgressBar and the size setters raise anything smaller to these values
export const PB_MIN_SIZE = [{ w: 3, h: 3 }, { w: 16, h: 16 }, { w: 8, h: 8 }];
export const pbMinSize = (style) => PB_MIN_SIZE[clampPbStyle(style)];
export const clampPbBlinkInterval = (v) => Math.round(clampNum(v, PB_LIMITS.blinkMin, PB_LIMITS.blinkMax, PB_LIMITS.blinkDefault));
export const clampPbBlinkDuration = (v) => Math.round(clampNum(v, 0, 86400000, 0));
// Bar styles (the same PB_STYLE_* as the include) and ring segments (PB_RING_MIN to PB_RING_MAX)
export const PB_STYLE_NAMES = ['PB_STYLE_BAR', 'PB_STYLE_RING', 'PB_STYLE_CIRCLE'];
export const clampPbStyle = (v) => { const n = Number(v) | 0; return n >= 0 && n <= 2 ? n : 0; };
export const clampPbSegments = (v) => Math.round(clampNum(v, 4, 60, 24));
// Size of each ring segment, 1 = the default (SetPlayerProgressBarRingScale in the include)
export const clampPbSegmentScale = (v) => Math.round(clampNum(v, 0.1, 3, 1) * 100) / 100;
// Auto fill (AutoFillPlayerProgressBar): how far it fills, from 0 to the bar's maximum value
export const clampPbAutoFillMax = (v, max) => clampNum(v, 0, Math.max(0, Number(max) || 0), Math.max(0, Number(max) || 0));
// Cycle time, same as PB_AUTOFILL_RISE / HOLD_TOP / FALL / HOLD_BASE in the include
export const PB_AUTOFILL_TIMING = { rise: 1000, holdTop: 400, fall: 1000, holdBase: 300 };
export function pbAutoFillValue(td, elapsed) {
  const { rise, holdTop, fall, holdBase } = PB_AUTOFILL_TIMING;
  const max = Number(td.pbMax) || 0;
  const value = Math.max(0, Math.min(max, Number(td.pbValue) || 0));
  const target = clampPbAutoFillMax(td.pbAutoFillMax ?? max, max);
  const t = ((elapsed % (rise + holdTop + fall + holdBase)) + (rise + holdTop + fall + holdBase)) % (rise + holdTop + fall + holdBase);
  let f;
  if (t < rise) f = t / rise;
  else if (t < rise + holdTop) f = 1;
  else if (t < rise + holdTop + fall) f = 1 - (t - rise - holdTop) / fall;
  else f = 0;
  return value + (target - value) * f;
}

// Lower limit of the bar (SetPlayerProgressBarMinValue): the fill goes from the minimum to the maximum
export const pbMinOf = (td) => Math.min(Number(td.pbMin) || 0, Number(td.pbMax) || 0);
export const pbRatio = (td, value) => {
  const min = pbMinOf(td), range = (Number(td.pbMax) || 0) - min;
  return range > 0 ? Math.max(0, Math.min(1, ((Number(value) || 0) - min) / range)) : 0;
};

// Gradient (SetPlayerProgressBarGradient): colour from empty to full, through the middle one when it is not 0
export const PB_GRADIENT_DEFAULT = { empty: 0xE74C3CFF, full: 0x2ECC71FF, mid: 0xF1C40FFF };
function lerpRgba(c1, c2, f) {
  if (f <= 0) return c1 >>> 0;
  if (f >= 1) return c2 >>> 0;
  const ch = (c, s) => (c >>> s) & 0xFF;
  const m = (s) => (ch(c1, s) + Math.round((ch(c2, s) - ch(c1, s)) * f)) & 0xFF;
  return ((m(24) << 24) | (m(16) << 16) | (m(8) << 8) | m(0)) >>> 0;
}
// Colour of the fill with this value (the bar colour without a gradient), like PB_GetCurrentColour
export function pbCurrentColour(td, value) {
  if (!td.pbGradient) return Number(td.color ?? 0xE74C3CFF) >>> 0;
  let part = pbRatio(td, value);
  if (td.pbGradInverted) part = 1 - part;
  const empty = Number(td.pbGradEmpty ?? PB_GRADIENT_DEFAULT.empty) >>> 0, full = Number(td.pbGradFull ?? PB_GRADIENT_DEFAULT.full) >>> 0;
  const mid = Number(td.pbGradMid ?? 0) >>> 0;
  if (mid) return part < 0.5 ? lerpRgba(empty, mid, part * 2) : lerpRgba(mid, full, (part - 0.5) * 2);
  return lerpRgba(empty, full, part);
}

// Smooth change of the value when the bar appears (InterpolatePlayerProgressBarValue): from pbLerpFrom to the value
export const clampPbLerpMs = (v) => Math.round(clampNum(v, 0, 600000, 500));
export function pbLerpValue(td, elapsed) {
  const to = Number(td.pbValue) || 0, from = Math.max(pbMinOf(td), Math.min(Number(td.pbMax) || 0, Number(td.pbLerpFrom) || 0));
  const ms = clampPbLerpMs(td.pbLerpMs);
  if (ms <= 0 || elapsed >= ms) return to;
  const t = Math.max(0, elapsed) / ms;
  return from + (to - from) * t * (2 - t);
}

// Label of the bar (SetPlayerProgressBarLabel): text with {PERCENT}, {VALUE}, {MAX} and {MIN}, drawn as a TextDraw
export const PB_LABEL_DEFAULT = '{PERCENT}%';
export const PB_LABEL_ORIENTS = ['PB_LABEL_ORIENT_AUTO', 'PB_LABEL_ORIENT_HORIZONTAL', 'PB_LABEL_ORIENT_VERTICAL'];
export const clampPbLabelText = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').slice(0, 31);
const PB_TOKENS = [['{PERCENT}', 'p'], ['{PCT}', 'p'], ['{VALUE}', 'v'], ['{VAL}', 'v'], ['{MAX}', 'x'], ['{MIN}', 'n']];
function pbLabelVisibleLen(tmpl) {
  let n = 0;
  for (let i = 0; i < tmpl.length;) {
    if (tmpl[i] === '{') {
      const tok = PB_TOKENS.find(([k]) => tmpl.startsWith(k, i));
      if (tok) { n += 3; i += tok[0].length; continue; }
      const close = tmpl.indexOf('}', i + 1);
      if (close !== -1 && close - i <= 10) { i = close + 1; continue; }
    }
    n++; i++;
  }
  return Math.max(1, n);
}
function pbLabelVertical(td, tmpl) {
  if ((td.pbStyle | 0) !== 0) return false;
  const o = td.pbLabelOrient | 0;
  if (o === 1) return false;
  if (o === 2) return true;
  const w = +td.pbWidth || 0, h = +td.pbHeight || 0;
  if (h <= w) return false;
  const len = pbLabelVisibleLen(tmpl), border = clampPbBorder(td.pbBorder);
  const needW = Math.max(16, len * 4.2 + border * 2 + 4), needH = (len - 1) * 7.5 + 8 + border * 2;
  return w < needW && h >= needH;
}
function pbVerticalText(src) {
  let out = '', first = true;
  for (let i = 0; i < src.length;) {
    if (src[i] === '{') {
      const close = src.indexOf('}', i + 1);
      if (close !== -1 && close - i <= 10) { out += src.slice(i, close + 1); i = close + 1; continue; }
    }
    if (src[i] === '~' && /^~[nN]~/.test(src.slice(i, i + 3))) { out += '~n~'; i += 3; first = true; continue; }
    if (src[i] !== ' ') { if (!first) out += '~n~'; first = false; }
    out += src[i++];
  }
  return out;
}
// The label TextDraw of the bar for this value and fill colour, or null (same position, size and colour as the include)
export function pbLabelTextDraw(td, value, colour) {
  if (!td.pbLabel) return null;
  const tmpl = clampPbLabelText(td.pbLabelText) || PB_LABEL_DEFAULT;
  const min = pbMinOf(td), max = Number(td.pbMax) || 0;
  const pct = Math.round(pbRatio(td, value) * 100);
  let text = '';
  for (let i = 0; i < tmpl.length;) {
    const tok = tmpl[i] === '{' && PB_TOKENS.find(([k]) => tmpl.startsWith(k, i));
    if (tok) {
      text += String(tok[1] === 'p' ? pct : Math.round(tok[1] === 'v' ? value : tok[1] === 'x' ? max : min));
      i += tok[0].length;
    } else text += tmpl[i++];
  }
  const vert = pbLabelVertical(td, tmpl);
  if (vert) text = pbVerticalText(text);
  const lines = text.split(/~[nN]~/).length;
  const w = +td.pbWidth || 0, h = +td.pbHeight || 0, border = clampPbBorder(td.pbBorder), style = td.pbStyle | 0;
  let sx = +td.pbLabelScaleX || 0, sy = +td.pbLabelScaleY || 0;
  if (sx <= 0 || sy <= 0) {
    // PB_CalculateLabelScale
    if (style !== 0) {
      sy = Math.max(0.2, Math.min(1.2, w * 0.024)); sx = sy * 0.26;
      const aw = text.length * sx * 22, mw = w * 0.65;
      if (text.length && w > 8 && aw > mw) { const r = mw / aw; sx = Math.max(0.08, sx * r); sy = Math.max(0.18, sy * r); }
    } else if (vert) {
      let iw = w - border * 2; if (iw < 2) iw = w * 0.75;
      let ih = h - border * 2; if (ih < 4) ih = h * 0.85;
      const aw = iw * 0.85, ah = ih * 0.9;
      const mxw = Math.max(0.05, aw > 1.8 ? (aw - 1.8) / 26 : aw / 30);
      const lf = Math.max(8.5, (lines - 1) * 16 + 8.5);
      const myh = ah > 1.5 ? (ah - 1.5) / lf : ah / lf;
      sy = Math.max(0.18, Math.min(1.1, Math.min(mxw / 0.27, myh)));
      sx = Math.max(0.05, Math.min(0.28, sy * 0.27));
    } else {
      let ih = h - border * 2; if (ih < 2) ih = h * 0.8;
      let iw = w - border * 2; if (iw < 2) iw = w * 0.85;
      const ah = ih * 0.82, aw = iw * 0.88;
      if (w >= h) sy = Math.max(0.18, Math.min(1.15, ah * 0.1));
      else { sy = 0.75; if (sy * 8.5 > ah) sy = ah / 8.5; sy = Math.max(0.18, sy); }
      sx = sy * 0.27;
      const aw2 = text.length * sx * 22 + text.length * 1.5;
      if (text.length && aw2 > aw) { const r = aw / aw2; sx = Math.max(0.06, sx * r); sy = Math.max(0.16, sy * r); }
    }
  }
  const align = [1, 2, 3].includes(td.pbLabelAlign | 0) ? (td.pbLabelAlign | 0) : 2;
  const ox = +td.pbLabelOffX || 0, oy = +td.pbLabelOffY || 0, bx = +td.x || 0, by = +td.y || 0;
  const pad = vert ? 1.5 : 2.5;
  const y = vert ? by + (h - ((lines - 1) * 16 + 8.5) * sy) / 2 + oy : by + (h - sy * 8.5) / 2 + oy;
  const x = (align === 1 ? bx + pad : align === 3 ? bx + w - pad : bx + w / 2) + ox;
  let col = Number(td.pbLabelColor ?? 0xFFFFFFFF) >>> 0;
  if (td.pbLabelFollow) { col = Number(colour) >>> 0; if ((col & 0xFF) === 0) col = (col | 0xFF) >>> 0; }
  return { x, y, text, font: Math.max(0, Math.min(3, td.pbLabelFont ?? 1)), align, alignment: align, letterSizeX: sx, letterSizeY: sy, color: col,
    outline: 1, shadow: 0, backgroundColor: 0x000000AA, useBox: 0, proportional: 1, textSizeX: 1280, textSizeY: 1280 };
}

// Bar variable in the code: progress_0, progress_1... in the order of the project's bars
export function progressBarVar(td, all = []) {
  const n = all.filter(t => t.type === 'progress').indexOf(td);
  return `progress_${n < 0 ? 0 : n}`;
}

// TextDraw variable in the code: textdraw_0, textdraw_1... in the order of the TextDraws (not counting the bars)
export function textDrawVar(td, all = []) {
  const n = all.filter(t => t.type !== 'progress').indexOf(td);
  return `textdraw_${n < 0 ? 0 : n}`;
}

export function progressBarPawn(td, varName, fmt) {
  const f = fmt || ((v) => { const t = String(+(+v || 0).toFixed(4)); return t.includes('.') ? t : t + '.0'; });
  const hexOf = (v) => '0x' + (Number(v) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const hex = hexOf(td.color ?? 0xFF1C1CFF);
  const borderCol = Number(td.pbBorderColor || 0) >>> 0;
  const style = clampPbStyle(td.pbStyle);
  // Include order: ..., direction, border, bordercolour, style, segments, segmentscale (everything is written, the border
  // included, because the server may change PB_BORDER_DEFAULT)
  const segs = style === 1 ? clampPbSegments(td.pbSegments) : 'PB_RING_SEGMENTS';
  const segScale = style === 1 ? f(clampPbSegmentScale(td.pbSegmentScale)) : 'PB_RING_SEGMENT_SCALE';
  const lines = [
    `new ${varName} = CreatePlayerProgressBar(playerid, ${f(td.x)}, ${f(td.y)}, ${f(td.pbWidth)}, ${f(td.pbHeight)}, ${hex}, ${f(td.pbMax)}, ${PB_DIRECTIONS[td.pbDir | 0] || PB_DIRECTIONS[0]}, ${fitPbBorder(td.pbBorder, td.pbWidth, td.pbHeight) > 0 ? f(fitPbBorder(td.pbBorder, td.pbWidth, td.pbHeight)) : 'PB_BORDER_NONE'}, ${borderCol ? hexOf(borderCol) : '0'}, ${PB_STYLE_NAMES[style]}, ${segs}, ${segScale});${td.name ? ` // ${String(td.name).replace(/[\r\n]+/g, ' ').trim()}` : ''}`,
  ];
  if (pbMinOf(td) !== 0) lines.push(`SetPlayerProgressBarMinValue(playerid, ${varName}, ${f(pbMinOf(td))});`);
  if (td.pbGradient) {
    const mid = Number(td.pbGradMid ?? 0) >>> 0;
    lines.push(`SetPlayerProgressBarGradient(playerid, ${varName}, true, ${hexOf(td.pbGradEmpty ?? PB_GRADIENT_DEFAULT.empty)}, ${hexOf(td.pbGradFull ?? PB_GRADIENT_DEFAULT.full)}, ${mid ? hexOf(mid) : '0'}, ${td.pbGradInverted ? 'true' : 'false'});`);
  }
  if (td.pbLabel) {
    const auto = !(+td.pbLabelScaleX > 0 && +td.pbLabelScaleY > 0);
    lines.push(`SetPlayerProgressBarLabel(playerid, ${varName}, true, ${encodePawnString(clampPbLabelText(td.pbLabelText) || PB_LABEL_DEFAULT)}, ${hexOf(td.pbLabelColor ?? 0xFFFFFFFF)}, ${[1, 2, 3].includes(td.pbLabelAlign | 0) ? td.pbLabelAlign | 0 : 2}, ${Math.max(0, Math.min(3, td.pbLabelFont ?? 1))}, ${auto ? '0.0' : f(td.pbLabelScaleX)}, ${auto ? '0.0' : f(td.pbLabelScaleY)}, ${f(td.pbLabelOffX || 0)}, ${f(td.pbLabelOffY || 0)}, ${td.pbLabelFollow ? 'true' : 'false'}, ${PB_LABEL_ORIENTS[td.pbLabelOrient | 0] || PB_LABEL_ORIENTS[0]});`);
  }
  // The smooth change starts from pbLerpFrom; the auto fill would stop it, so it is only written without the auto fill
  const lerp = td.pbLerp && !td.pbAutoFill;
  lines.push(`SetPlayerProgressBarValue(playerid, ${varName}, ${f(lerp ? Math.max(pbMinOf(td), Math.min(td.pbMax, Number(td.pbLerpFrom) || 0)) : td.pbValue)});`);
  lines.push(`ShowPlayerProgressBar(playerid, ${varName});`);
  if (lerp) lines.push(`InterpolatePlayerProgressBarValue(playerid, ${varName}, ${f(td.pbValue)}, ${clampPbLerpMs(td.pbLerpMs)});`);
  if (td.pbAutoFill) lines.push(`AutoFillPlayerProgressBar(playerid, ${varName}, ${f(clampPbAutoFillMax(td.pbAutoFillMax ?? td.pbMax, td.pbMax))});`);
  if (td.pbBlink) {
    const col = Number(td.pbBlinkColor || 0) >>> 0;
    const bcol = Number(td.pbBlinkBorderColor || 0) >>> 0;
    const extra = bcol ? `, ${col ? hexOf(col) : 0}, ${hexOf(bcol)}` : (col ? ', ' + hexOf(col) : '');
    lines.push(`BlinkPlayerProgressBar(playerid, ${varName}, ${clampPbBlinkInterval(td.pbBlinkInterval)}, ${clampPbBlinkDuration(td.pbBlinkDuration)}${extra});`);
  }
  return lines;
}

// Final parameters of the TextDraw* functions, used in the Pawn export and the test server
export function textDrawNative(td) {
  const font = td.font ?? 1;
  const special = font === 4 || font === 5;
  let text = String(td.text ?? '').replace(/\r?\n/g, '~n~').trim().replace(/^"|"$/g, '');
  if (!text) text = font === 4 ? 'hud:radardisc' : '_';
  if (font === 4) text = normalizeSpriteName(text);
  let color = td.color ?? 0xFFFFFFFF;
  if (font === 4 && (color === 0 || color === 0xFF || (color & 0xFF) === 0)) color = 0xFFFFFFFF;
  const defSize = font === 4 ? 64 : 80;
  return {
    text, font,
    align: special ? 1 : (td.align ?? td.alignment ?? 1),
    letterSizeX: font === 4 ? (td.letterSizeX || 0.5) : (td.letterSizeX ?? 0.35),
    letterSizeY: font === 4 ? (td.letterSizeY || 1.0) : (td.letterSizeY ?? 1.4),
    textSizeX: special ? (td.textSizeX > 0 ? td.textSizeX : defSize) : (td.textSizeX ?? 640),
    textSizeY: special ? (td.textSizeY > 0 ? td.textSizeY : defSize) : (td.textSizeY ?? 480),
    color,
    useBox: special ? 0 : (td.useBox ? 1 : 0),
    boxColor: td.boxColor ?? 0x00000080,
    backgroundColor: font === 5 ? (td.useBox ? (td.boxColor ?? 0x00000060) : 0) : (td.backgroundColor ?? 0x000000FF),
    outline: special ? 0 : (td.outline > 0 ? 1 : 0),
    shadow: special ? 0 : (td.shadow > 0 ? 1 : 0),
    proportional: td.proportional ?? 1,
  };
}

// Effect of a TextDraw (TextDrawFX include, editor/tdfx.js): td.fx = { type, ...parameters of the function }
export { tdfxActive, tdfxInCode, TDFX_INCLUDE } from './tdfx.js';

// The lines that create and style a TextDraw (PlayerTextDraw* with playerid for the ones of a player, TextDraw* for the global ones),
// and its TextDrawFX effect. refVar(uid) = variable of another TextDraw (the bottom bar of the letterbox); server: the server of the
// export ('omp' or 'samp': the effects that move the TextDraw stay out of a SA-MP script, see tdfx.js tdfxInCode).
export function textDrawPawn(td, varName, fmt, createText, comment = '', refVar = () => null, server = 'omp') {
  const n = textDrawNative(td);
  const hex = (v) => '0x' + (Number(v) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const player = Boolean(td.isPlayer);
  const prefix = player ? 'PlayerText:' : 'Text:';
  const call = (name, ...args) => `${player ? 'PlayerTextDraw' : 'TextDraw'}${name[0].toUpperCase()}${name.slice(1)}(${player ? 'playerid, ' : ''}${varName}${args.length ? ', ' + args.join(', ') : ''});`;
  const lines = [`new ${prefix}${varName} = ${player ? 'CreatePlayerTextDraw(playerid, ' : 'TextDrawCreate('}${fmt(td.x)}, ${fmt(td.y)}, ${encodePawnString(createText ?? n.text)});${comment}`];
  lines.push(call('font', n.font));
  lines.push(call('letterSize', fmt(n.letterSizeX), fmt(n.letterSizeY)));
  lines.push(call('alignment', n.align));
  lines.push(call('color', hex(n.color)));
  lines.push(call('setOutline', n.outline));
  lines.push(call('setShadow', n.shadow));
  lines.push(call('setProportional', n.proportional));
  if (n.useBox) {
    lines.push(call('useBox', 1));
    lines.push(call('boxColor', hex(n.boxColor)));
  }
  lines.push(call('textSize', fmt(n.textSizeX), fmt(n.textSizeY)));
  lines.push(call('backgroundColor', hex(n.backgroundColor)));
  if (td.selectable) lines.push(call('setSelectable', 1));
  if (n.font === 5 && td.previewModel) {
    lines.push(call('setPreviewModel', td.previewModel));
    lines.push(call('setPreviewRot', fmt(td.previewRotX ?? -16), fmt(td.previewRotY ?? 0), fmt(td.previewRotZ ?? -55), fmt(td.previewZoom || 1)));
    lines.push(call('setPreviewVehCol', td.previewColor1 ?? 1, td.previewColor2 ?? 1));
  }
  if (player) lines.push(`PlayerTextDrawShow(playerid, ${varName});`);
  const fx = tdfxPawn(td, varName, n.text, refVar, server);
  if (fx) lines.push(fx);
  return lines;
}

export function makeTextDraw(data) {
  if (data.tdv === undefined && data.uid) data = migrateLegacyTextDraw(data);
  // Size of a bar as the include draws it (defaults 60 x 8, like CreatePlayerProgressBar)
  const pbMin = pbMinSize(data.pbStyle ?? 0);
  const pbW = Math.max(pbMin.w, data.pbWidth !== undefined ? +data.pbWidth : 60);
  const pbH = Math.max(pbMin.h, data.pbHeight !== undefined ? +data.pbHeight : 8);
  const alignVal = data.align !== undefined ? (data.align | 0) : (data.alignment !== undefined ? (data.alignment | 0) : 1);
  return {
    tdv: TD_VERSION,
    uid: data.uid || newUid(),
    name: data.name ? String(data.name) : 'Textdraw0',
    isPlayer: data.isPlayer !== undefined ? Boolean(data.isPlayer) : true, // a new TextDraw is a PlayerTextDraw
    text: data.text !== undefined ? String(data.text) : 'SA Map Studio',
    x: data.x !== undefined ? +data.x : 320.0,
    y: data.y !== undefined ? +data.y : 240.0,
    font: data.font !== undefined ? (data.font | 0) : 1,
    letterSizeX: data.letterSizeX !== undefined ? +data.letterSizeX : 0.35,
    letterSizeY: data.letterSizeY !== undefined ? +data.letterSizeY : 1.4,
    textSizeX: data.textSizeX !== undefined ? +data.textSizeX : 640.0,
    textSizeY: data.textSizeY !== undefined ? +data.textSizeY : 100.0,
    color: data.color !== undefined ? (data.color | 0) : (0xFFFFFFFF | 0),
    useBox: data.useBox ? 1 : 0,
    boxColor: data.boxColor !== undefined ? (data.boxColor | 0) : 0x00000080,
    shadow: (data.shadow | 0) > 0 ? 1 : 0,
    outline: (data.outline | 0) > 0 ? 1 : 0,
    align: alignVal,
    alignment: alignVal,
    backgroundColor: data.backgroundColor !== undefined ? (data.backgroundColor | 0) : 0x000000FF,
    proportional: data.proportional !== undefined ? (data.proportional ? 1 : 0) : 1,
    selectable: data.selectable ? 1 : 0,
    previewModel: data.previewModel !== undefined ? (data.previewModel | 0) : 411,
    previewRotX: data.previewRotX !== undefined ? +data.previewRotX : -16.0,
    previewRotY: data.previewRotY !== undefined ? +data.previewRotY : 0.0,
    previewRotZ: data.previewRotZ !== undefined ? +data.previewRotZ : -55.0,
    previewZoom: data.previewZoom !== undefined ? +data.previewZoom : 1.0,
    previewColor1: data.previewColor1 !== undefined ? (data.previewColor1 | 0) : 1,
    previewColor2: data.previewColor2 !== undefined ? (data.previewColor2 | 0) : 1,
    // TextDrawFX effect (null = none)
    fx: data.type === 'progress' ? null : makeFx(data.fx, data),
    // only for the editor: a locked item cannot be picked or moved on the screen; items of a group move together
    locked: Boolean(data.locked),
    group: /^[\w-]{1,40}$/.test(data.group || '') ? data.group : '',
    comment: data.comment ? String(data.comment) : '',
    ...(data.type === 'progress' ? {
      type: 'progress', isPlayer: true,
      name: data.name && data.name !== 'Textdraw0' ? String(data.name) : '',
      pbWidth: pbW,
      pbHeight: pbH,
      pbMax: data.pbMax !== undefined ? +data.pbMax : 100,
      pbValue: data.pbValue !== undefined ? +data.pbValue : 50,
      pbDir: data.pbDir !== undefined ? (data.pbDir | 0) : 0,
      pbBorder: fitPbBorder(data.pbBorder ?? PB_LIMITS.borderDefault, pbW, pbH),
      pbBlink: Boolean(data.pbBlink),
      pbBlinkInterval: clampPbBlinkInterval(data.pbBlinkInterval ?? PB_LIMITS.blinkDefault),
      pbBlinkDuration: clampPbBlinkDuration(data.pbBlinkDuration ?? 0),
      pbBlinkColor: Number(data.pbBlinkColor || 0) >>> 0,
      pbBorderColor: Number(data.pbBorderColor || 0) >>> 0,
      pbStyle: clampPbStyle(data.pbStyle ?? 0),
      pbAutoFill: Boolean(data.pbAutoFill),
      pbAutoFillMax: clampPbAutoFillMax(data.pbAutoFillMax ?? (data.pbMax ?? 100), data.pbMax ?? 100),
      pbSegments: clampPbSegments(data.pbSegments ?? 24),
      pbSegmentScale: clampPbSegmentScale(data.pbSegmentScale ?? 1),
      pbBlinkBorderColor: Number(data.pbBlinkBorderColor || 0) >>> 0,
      pbMin: data.pbMin !== undefined ? +data.pbMin || 0 : 0,
      pbGradient: Boolean(data.pbGradient),
      pbGradEmpty: data.pbGradEmpty !== undefined ? Number(data.pbGradEmpty) >>> 0 : PB_GRADIENT_DEFAULT.empty,
      pbGradMid: data.pbGradMid !== undefined ? Number(data.pbGradMid) >>> 0 : PB_GRADIENT_DEFAULT.mid,
      pbGradFull: data.pbGradFull !== undefined ? Number(data.pbGradFull) >>> 0 : PB_GRADIENT_DEFAULT.full,
      pbGradInverted: Boolean(data.pbGradInverted),
      pbLabel: Boolean(data.pbLabel),
      pbLabelText: data.pbLabelText !== undefined ? clampPbLabelText(data.pbLabelText) : PB_LABEL_DEFAULT,
      pbLabelColor: data.pbLabelColor !== undefined ? Number(data.pbLabelColor) >>> 0 : 0xFFFFFFFF,
      pbLabelFollow: Boolean(data.pbLabelFollow),
      pbLabelAlign: [1, 2, 3].includes(data.pbLabelAlign | 0) ? data.pbLabelAlign | 0 : 2,
      pbLabelFont: data.pbLabelFont !== undefined ? Math.max(0, Math.min(3, data.pbLabelFont | 0)) : 1,
      pbLabelScaleX: Math.max(0, +data.pbLabelScaleX || 0),
      pbLabelScaleY: Math.max(0, +data.pbLabelScaleY || 0),
      pbLabelOffX: +data.pbLabelOffX || 0,
      pbLabelOffY: +data.pbLabelOffY || 0,
      pbLabelOrient: Math.max(0, Math.min(2, data.pbLabelOrient | 0)),
      pbLerp: Boolean(data.pbLerp),
      pbLerpFrom: +data.pbLerpFrom || 0,
      pbLerpMs: clampPbLerpMs(data.pbLerpMs ?? 500),
    } : {}),
  };
}

export function makeCheckpoint(data) {
  const isRace = Boolean(data.isRace || data.cpKind === 'race');
  const x = +data.x || 0, y = +data.y || 0, z = +data.z || 0;
  return {
    uid: data.uid || newUid(),
    kind: 'checkpoints',
    cpKind: isRace ? 'race' : 'normal',
    isRace,
    type: Math.max(0, Math.min(4, data.type !== undefined ? (data.type | 0) : 0)),
    x, y, z,
    nextx: data.nextx !== undefined ? +data.nextx : (x + 15.0),
    nexty: data.nexty !== undefined ? +data.nexty : y,
    nextz: data.nextz !== undefined ? +data.nextz : z,
    size: Math.max(1, +data.size || (isRace ? 6.0 : 4.0)), // the game has no checkpoint smaller than 1.0
    action: data.action ? makeAction(data.action) : null,
    menu: data.menu ? makeMenu(data.menu) : null,
    radarIcon: Boolean(data.radarIcon),
    world: data.world ?? -1,
    interior: data.interior ?? -1,
    streamDist: +data.streamDist || 200.0,
    // A point of a race route (see makeRace): the race, its place in the route, and what it stands on: 'ground', 'air', 'water' or
    // 'auto' (worked out by the editor from what is under the point into airAuto and waterAuto; see pointKind in world/checkpoints.js)
    route: isRace && data.route ? String(data.route) : '',
    routeIdx: Number.isFinite(+data.routeIdx) ? +data.routeIdx : 0,
    airMode: ['ground', 'air', 'water'].includes(data.airMode) ? data.airMode : 'auto',
    airAuto: Boolean(data.airAuto),
    waterAuto: Boolean(data.waterAuto),
    areas: areaList(data.areas),
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
  };
}

// A race: its points are the race checkpoints whose `route` is its uid, in the order of their routeIdx. 'sprint' goes from the first point
// (the start) to the last (the finish); 'circuit' goes around `laps` times, and the first point is the start and finish line. The starting
// grid is `gridCount` places behind the start, `gridCols` side by side, `gridGap` meters apart; gridModel (400 to 611, 0 = none) is the
// vehicle each racer gets (no train: the race script makes it with CreateVehicle, which makes none, and the mod gives none). category:
// 'land' (the editor makes the points along the streets and the preview follows them), 'air' or 'sea'. The game's menu is always /race
// (the old per-race command is dropped). startWait: seconds between someone starting the race with /race and the start (Multiplayer).
// npcs: rivals the mod puts on the grid (Singleplayer; 0 = alone, up to gridCount - 1). timeLimit: seconds the race lasts (0 = no
// limit); endAfter / endTime: once that many racers finish, the others have endTime seconds left (Multiplayer). prizes[k]: what the
// racer in place k + 1 gets (Singleplayer: by the player's place among the rivals). streetGap: meters between the points the editor
// makes (along the streets on land, in the air, on the water). pointSize: the size of the points made from now on (each point keeps
// its own size). ghostStart: seconds with no collision between the vehicles after the start (0 = none); ghostAll: no collision in the
// whole race (Multiplayer, DisableRemoteVehicleCollisions). npcLevel: how hard the rivals race, 1 to 5 (Singleplayer; names in
// raceLevelName). backToStart: once the race ends, the racers go back to the start (Multiplayer: each to the start, or to his place
// on the grid; Singleplayer: the player near the start, out of the marker that starts the race). nitro: the race vehicles have nitro
// (land races only; Multiplayer: component 1010 on each racer's vehicle; Singleplayer: the player's vehicle, and the rivals use it by
// their level). The category never changes once the race is made. intro: before the countdown, 7 seconds of a camera going round
// the grid and ending behind the player's vehicle (Multiplayer and Singleplayer; off: the countdown at once). god: the player and his
// vehicle take no damage in the race (Singleplayer: the rivals and their vehicles neither). traffic: the vehicles of the traffic in
// the race, 'normal' or 'none' (Singleplayer; back to normal at the end). stall: the race is cancelled once the player goes that many
// seconds without getting nearer to the next point (Singleplayer; 0 = never). wanted: the wanted level during the race, 0 to 6 stars
// (Singleplayer; gone at the end). followStreets: in the editor, a point added by clicking on the map of a land race comes
// along the streets from the last one (on by default).
export const RACE_MAX_GRID = 20;
const RACE_PRIZE_MAX = { money: 99999999, score: 999999, health: 100, armour: 100, ammo: 9999 };
export function makeRacePrize(p = {}) {
  const n = (v, max) => Math.max(0, Math.min(max, Math.round(+v) || 0));
  const weapon = Math.max(0, Math.min(46, Math.round(+p.weapon) || 0));
  return {
    money: n(p.money, RACE_PRIZE_MAX.money), score: n(p.score, RACE_PRIZE_MAX.score), health: n(p.health, RACE_PRIZE_MAX.health),
    armour: n(p.armour, RACE_PRIZE_MAX.armour), weapon, ammo: weapon ? (+p.ammo > 0 ? Math.max(1, n(p.ammo, RACE_PRIZE_MAX.ammo)) : 100) : 0,
  };
}
export const racePrizeEmpty = (p) => !p || !(p.money || p.score || p.health || p.armour || p.weapon);
// The trains (449, 537, 538) and their carriages (569, 570, 590; editor/trains.js). A carriage is made by the game only behind its train
// (open.mp and the SA-MP client with AddStaticVehicleEx, the mod with the game's train table), so it never goes into a project
const RAIL_MODELS = new Set([449, 537, 538, 569, 570, 590]);
const LOOSE_CARRIAGES = new Set([569, 570, 590]);
const looseCarriage = (it, kind) => (it?.kind || kind) === 'vehicles' && LOOSE_CARRIAGES.has(+it?.model);
export const RACE_CATEGORIES = ['land', 'air', 'sea'];
export const RACE_TRAFFIC = ['normal', 'none']; // race.traffic (Singleplayer)
export function makeRace(data) {
  const n = (v, d) => (Number.isFinite(+v) ? +v : d);
  const model = n(data.gridModel, 0) | 0;
  const gridCount = Math.max(1, Math.min(RACE_MAX_GRID, n(data.gridCount, 8) | 0));
  return {
    uid: data.uid || newUid(),
    kind: 'races',
    name: String(data.name ?? '').trim().slice(0, 40) || 'Corrida',
    mode: data.mode === 'circuit' ? 'circuit' : 'sprint',
    laps: Math.max(1, Math.min(99, n(data.laps, 3) | 0)),
    category: RACE_CATEGORIES.includes(data.category) ? data.category : 'land',
    gridCount,
    gridCols: Math.max(1, Math.min(4, n(data.gridCols, 2) | 0)),
    gridGap: Math.max(3, Math.min(30, n(data.gridGap, 8))),
    gridModel: model >= 400 && model <= 611 && !RAIL_MODELS.has(model) ? model : 0,
    startWait: Math.max(0, Math.min(600, n(data.startWait, 30) | 0)),
    npcs: Math.max(0, Math.min(gridCount - 1, n(data.npcs, 0) | 0)),
    world: Math.max(0, n(data.world, 0) | 0),
    timeLimit: Math.max(0, Math.min(5999, n(data.timeLimit, 0) | 0)),
    endAfter: Math.max(1, Math.min(RACE_MAX_GRID, n(data.endAfter, 1) | 0)),
    endTime: Math.max(0, Math.min(5999, n(data.endTime, 60) | 0)),
    prizes: (Array.isArray(data.prizes) ? data.prizes : []).slice(0, RACE_MAX_GRID).map(makeRacePrize),
    streetGap: Math.max(20, Math.min(500, n(data.streetGap, 80) | 0)),
    pointSize: Math.max(1, Math.min(100, Math.round(n(data.pointSize, data.category === 'air' ? 10 : 8) * 10) / 10)),
    ghostStart: Math.max(0, Math.min(60, n(data.ghostStart, 0) | 0)),
    ghostAll: data.ghostAll === true || data.ghostAll === 'true',
    npcLevel: Math.max(1, Math.min(5, n(data.npcLevel, 3) | 0)),
    backToStart: data.backToStart !== false && data.backToStart !== 'false',
    nitro: (RACE_CATEGORIES.includes(data.category) ? data.category : 'land') === 'land' && (data.nitro === true || data.nitro === 'true'),
    intro: data.intro !== false && data.intro !== 'false',
    god: data.god === true || data.god === 'true',
    traffic: RACE_TRAFFIC.includes(data.traffic) ? data.traffic : 'normal',
    stall: Math.max(0, Math.min(600, n(data.stall, 60) | 0)),
    wanted: Math.max(0, Math.min(6, n(data.wanted, 0) | 0)),
    followStreets: data.followStreets !== false && data.followStreets !== 'false',
    projectId: data.projectId || '',
  };
}
// The names of the rivals' levels (race.npcLevel 1 to 5), in the editor's language: raceLevelName(3) gives 'Habilidoso',
// raceLevelLabel(3) gives '3 - Habilidoso'
export const RACE_LEVEL_NAMES = ['Amador', 'Intermediário', 'Habilidoso', 'Experiente', 'Profissional'];
export const raceLevelName = (lv) => tr(RACE_LEVEL_NAMES[Math.max(1, Math.min(5, lv | 0)) - 1]);
export const raceLevelLabel = (lv) => `${Math.max(1, Math.min(5, lv | 0))} - ${raceLevelName(lv)}`;

// Singleplayer has no race checkpoint of its own: one that comes from Multiplayer (a prefab, an import, a copy) becomes a normal one there.
// The points of a race stay race checkpoints (the mod runs the race, see formats/cleoRace.js)
function spCheckpoint(p, o) {
  if (p.mode === 'sp' && o?.isRace && !o.route) { o.cpKind = 'normal'; o.isRace = false; }
  return o;
}

// Map icon slots (SetPlayerMapIcon takes 0 to 99 per player, and an icon in a used slot replaces the other one): each icon
// gets its own. keep: the icons whose slot stays as it is (those already in the project); without it, the first icon of each
// slot keeps it. The others keep theirs when it is free, or take the first free one. Past 100 icons the slots repeat
// (mapIconOverflow says which icons those are).
export function mapIconSlots(icons, keep = null) {
  return iconSlotPlan(icons, keep).out;
}
// The indices of the icons past the 100 slots: their slot repeats one already taken, so SetPlayerMapIcon would replace that icon
export const mapIconOverflow = (icons) => iconSlotPlan(icons).extra;
function iconSlotPlan(icons, keep) {
  const used = new Set(), out = new Array(icons.length), extra = new Set();
  const valid = (s) => Number.isInteger(s) && s >= 0 && s < 100;
  icons.forEach((m, i) => {
    const s = m.iconid;
    if (keep ? keep.has(m) : valid(s) && !used.has(s)) { out[i] = valid(s) ? s : 0; used.add(out[i]); }
  });
  let next = 0;
  icons.forEach((m, i) => {
    if (out[i] !== undefined) return;
    if (valid(m.iconid) && !used.has(m.iconid)) { out[i] = m.iconid; used.add(m.iconid); return; }
    while (next < 100 && used.has(next)) next++;
    if (next < 100) out[i] = next;
    else { out[i] = i % 100; extra.add(i); }
    used.add(out[i]);
  });
  return { out, extra };
}
export function fixMapIconSlots(icons, keep = null) {
  const slots = mapIconSlots(icons, keep);
  icons.forEach((m, i) => { m.iconid = slots[i]; });
}
// The first free slot for a new icon
export const nextMapIconSlot = (icons) => mapIconSlots([...icons, {}], new Set(icons)).pop();

export function makeMapIcon(data) {
  const mtype = (data.type ?? data.markertype ?? 0) | 0;      // (markertype: the same number, in the projects of older versions)
  return {
    uid: data.uid || newUid(),
    kind: 'mapIcons',
    name: data.name ? String(data.name) : '',
    iconid: Math.max(0, Math.min(99, data.iconid !== undefined ? (data.iconid | 0) : 0)),
    markertype: Math.max(0, Math.min(63, mtype)),
    type: Math.max(0, Math.min(63, mtype)),
    x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
    color: data.color !== undefined ? (data.color | 0) : (0xFF0000FF | 0),
    style: Math.max(0, Math.min(3, data.style !== undefined ? (data.style | 0) : 0)),
    world: data.world ?? -1,
    interior: data.interior ?? -1,
    streamDist: +data.streamDist || 200.0,
    areas: areaList(data.areas),
    comment: data.comment ? String(data.comment) : '',
    preComment: data.preComment ? String(data.preComment) : '',
    blankLinesBefore: +data.blankLinesBefore || 0,
    projectId: data.projectId || '',
    raw: data.raw ? { ...data.raw } : null,
  };
}

// The map diagnosis of a project (ui/diagnosis.js): off = { kind: its text when turned off }, ok = { kind: { uids: items marked as
// ok, sig: an issue without items marked as ok, text } }
function makeDiag(d) {
  const out = { off: {}, ok: {} }, str = (v) => String(v ?? '').slice(0, 400), key = (k) => /^[\w:.-]{1,80}$/.test(k);
  for (const [k, v] of Object.entries(d?.off || {})) if (key(k)) out.off[k] = str(v);
  for (const [k, v] of Object.entries(d?.ok || {})) {
    if (!key(k) || !v) continue;
    const uids = Array.isArray(v.uids) ? v.uids.filter(u => typeof u === 'string').slice(0, 20000) : [];
    if (uids.length || v.sig) out.ok[k] = { uids, sig: str(v.sig), text: str(v.text) };
  }
  return out;
}

// The models of other mods the map uses (Singleplayer): id -> { model, mod }
function makeModModels(d) {
  const out = {};
  for (const [id, v] of Object.entries(d || {})) if (+id > 0 && v?.model && v.mod) out[+id] = { model: String(v.model).slice(0, 40), mod: String(v.mod).slice(0, 260) };
  return out;
}

const EXTRAS = ['doors', 'world', 'retex', 'handling', 'weapons', 'drawDist', 'traffic', 'timecyc', 'gameZones', 'radar'];
const EXTRA_LABELS = {
  doors: 'Alterar entradas e saídas', world: 'Alterar o mundo', retex: 'Alterar texturas trocadas', handling: 'Alterar o handling',
  weapons: 'Alterar armas', drawDist: 'Alterar distância de visão', traffic: 'Alterar o trânsito', timecyc: 'Alterar o céu e o clima', gameZones: 'Alterar as zonas do jogo', radar: 'Alterar o radar e o mapa do menu',
};
// What else a touch() makes a step of: the camera shots and paths, the server, the map list (hidden, locked, names, layers), the
// recordings of the NPCs and the marks of the diagnosis. Each one is kept as it was at the last change of the project (_states, taken
// again at every emit) and compared at its touch
const STATES = {
  cameras: { label: 'Alterar câmeras', get: (p) => copyData(p.cameras), set: (p, v) => { p.cameras = normalizeCameras(v); } },
  joinRemovals: { label: 'Alterar as linhas de remoção', get: (p) => p.joinRemovals, set: (p, v) => { p.joinRemovals = v !== false; } },
  server: { label: 'Alterar o servidor', get: (p) => p.server, set: (p, v) => { p.server = v === 'samp' ? 'samp' : 'omp'; } },
  list: { label: 'Alterar a lista do mapa', get: (p) => p.list.toJSON(), set: (p, v) => { p.list = new ListState(v); } },
  recordings: { label: 'Alterar gravações dos NPCs', get: (p) => ({ ...p.recordings }), set: (p, v) => { p.recordings = { ...v }; } },
  diagnosis: { label: 'Alterar o diagnóstico', get: (p) => copyData(p.diag), set: (p, v) => { p.diag = makeDiag(v); } },
  refImages: { label: 'Alterar as imagens de referência', get: (p) => copyData(p.refImages), set: (p, v) => { p.refImages = makeRefImages(v); } },
  media: { label: 'Alterar os caminhos do vídeo', get: (p) => copyData(p.media), set: (p, v) => { p.media = normalizeMedia(v); } },
};
// All that is not an item of the lists, by its name: the settings of the game (EXTRAS) and the STATES. The draft of the AI has its own copy of them (ai/draft.js)
export const SETTINGS = [...EXTRAS, ...Object.keys(STATES)];
export const settingLabel = (k) => EXTRA_LABELS[k] || STATES[k]?.label || k;
export const settingOf = (p, k) => (STATES[k] ? STATES[k].get(p) : copyData(p[k]));
export const isExtra = (k) => EXTRAS.includes(k);
const KINDS = ['objects', 'vehicles', 'actors', 'removed', 'vegRemoved', 'labels', 'pickups', 'gangZones', 'textDraws', 'checkpoints', 'mapIcons', 'spawns', 'races', 'waters', 'areas', 'bounds', 'sequences'];
const MAKERS = {
  objects: makeObject,
  vehicles: makeVehicle,
  actors: makeActor,
  removed: makeRemoved,
  vegRemoved: makeVegRemoved,
  labels: makeLabel,
  pickups: makePickup,
  gangZones: makeGangZone,
  textDraws: makeTextDraw,
  checkpoints: makeCheckpoint,
  mapIcons: makeMapIcon,
  spawns: makeSpawn,
  races: makeRace,
  waters: makeWater,
  areas: makeArea,
  bounds: makeBound,
  sequences: makeSequence,
};

export class Project {
  // 'mp' (SA-MP / open.mp) or 'sp' (Singleplayer, exported as a Modloader folder); new projects follow the mode chosen at startup
  static defaultMode = 'mp';
  constructor(name = 'Meu mapa') {
    this.name = name;
    this.mode = Project.defaultMode;
    this.joinRemovals = true;  // Multiplayer: the removed buildings of the same model in one line, with a radius (editor/removals.js)
    this.server = 'omp'; // Multiplayer: 'omp' (open.mp) or 'samp' (SA-MP); the open.mp NPCs need open.mp
    this.recordings = {}; // open.mp NPC recordings (.rec), name -> file in base64
    this.objects = [];
    this.vehicles = [];
    this.actors = [];
    this.removed = [];
    this.vegRemoved = [];
    this.labels = [];
    this.pickups = [];
    this.gangZones = [];
    this.textDraws = [];
    this.tdLayout = makeTdLayout();
    this.checkpoints = [];
    this.mapIcons = [];
    this.spawns = [];
    this.races = [];
    this.waters = [];
    this.areas = [];
    this.bounds = [];  // world bounds (Multiplayer)
    this.sequences = [];  // sequences of objectives (editor/sequences.js)
    this.doors = [];
    this.world = makeWorld(null);
    this.ownModels = [];  // the project's copies of the own models its map uses (projects/<mode>/models/<project>)
    this.lostModels = []; // own models the project uses that are nowhere anymore
    this.retex = [];     // textures replaced in the whole map (Singleplayer)
    this.handling = {};  // vehicle name -> its changed handling values
    this.drawDist = {};  // model id -> view distance
    this.weapons = {};   // weapon.dat line key -> its changed values
    this.traffic = emptyTraffic(); // Singleplayer: what changed in the streets of the game (editor/trafficNet.js)
    this.timecyc = {};   // Singleplayer: what changed in the day cycle of the game, the sky and the weather (editor/sky.js)
    this.gameZones = makeGameZones(null);   // Singleplayer: what changed in the zones of the game (editor/gameZones.js)
    this.radar = makeRadar(null);   // Singleplayer: the squares of the radar and the map of the menu the mod makes again (editor/radar.js)
    this.installedAs = ''; // Singleplayer: the name the mod was last installed with (the project may have been renamed since)
    this.modId = newModId(); // Singleplayer: permanent id of the project, written in its installed mod (survives renames)
    this.pwnHeader = '';
    this.rawPawn = '';
    this.camera = null;
    this.lastSelection = [];   // items selected at the last save (to resume where it left off)
    this.cameras = emptyCameras();
    this.list = new ListState(); // the map list: hidden and locked items, layers and names (editor only)
    this.modModels = {}; // Singleplayer: models of other mods the map uses, id -> { model, mod } (kept by ui/gameMods.js)
    this.diag = makeDiag(null);  // the map diagnosis: kinds of issue turned off in this project and items marked as ok (editor only)
    this.refImages = [];  // pictures shown on the ground or on the screen to build from (editor only: editor/refImages.js)
    this.media = emptyMedia();   // the camera paths of the videos of the map (editor only: ui/media.js)
    this.fileRev = '';    // the version of its file the editor knows, and what went into it (ui/projects.js)
    this.savedText = '';
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.version = 0;
    this._extras = this.snapshotExtras();
    this._states = this.snapshotStates();
  }

  static fromJSON(data, ownModels = []) {
    data = safeIds(data);
    const p = new Project(data.name || 'Meu mapa');
    p.ownModels = ownModels;
    p.mode = data.mode === 'sp' ? 'sp' : 'mp';
    p.server = data.server === 'samp' ? 'samp' : 'omp';
    p.joinRemovals = data.joinRemovals !== false;
    p.recordings = {};
    for (const [k, v] of Object.entries(data.recordings || {})) if (/^[\w\-.]{1,31}$/.test(k) && typeof v === 'string') p.recordings[k] = v;
    p.doors = (data.doors || []).map(makeDoor);
    p.world = makeWorld(data.world);
    p.retex = (data.retex || []).filter(r => r && r.txd && r.name && r.srcTxd && r.srcName).map(r => ({ txd: String(r.txd), name: String(r.name), srcTxd: String(r.srcTxd), srcName: String(r.srcName) }));
    p.handling = {};
    for (const [k, v] of Object.entries(data.handling || {})) if (Array.isArray(v) && v.length === 35) p.handling[k] = v.map(String);
    p.installedAs = String(data.installedAs || '');
    p.example = String(data.example || '');     // the id of the example project of its mode (see update_examples in serve.py)
    p.modId = MOD_ID_RE.test(data.modId || '') ? data.modId : ''; // old projects get one at the next install
    p.weapons = {};
    for (const [k, v] of Object.entries(data.weapons || {})) if (Array.isArray(v) && v.length >= 8) p.weapons[k] = v.map(String);
    p.traffic = makeTraffic(data.traffic);
    p.timecyc = makeTimecyc(data.timecyc);
    p.gameZones = makeGameZones(data.gameZones);
    takePics(data.radarPics);
    p.radar = makeRadar(data.radar);
    p.tdLayout = makeTdLayout(data.tdLayout);
    p.drawDist = {};
    for (const [k, v] of Object.entries(data.drawDist || {})) if (Number.isFinite(+v) && +v >= 20) p.drawDist[k] = +v;
    for (const k of KINDS) p[k] = (k === 'vegRemoved' ? groupVegRemoved(data[k]) : data[k] || []).map(MAKERS[k]);
    p.waters = p.waters.filter(waterItemOk);
    p.vehicles = p.vehicles.filter(v => !LOOSE_CARRIAGES.has(v.model));   // old projects could have one (it was never made)
    for (const cp of p.checkpoints) spCheckpoint(p, cp);
    repairAttachments(p.objects, p.vehicles);
    fixMapIconSlots(p.mapIcons); // old projects: every icon was in slot 0
    // The spawn point used to be a setting of the world
    const old = data.world && (data.world.spawn || data.world.start);
    if (old && Number.isFinite(+old.x) && !p.spawns.length) p.spawns.push(makeSpawn({ x: old.x, y: old.y, z: old.z, rz: old.rot || 0 }));
    p.world.spawn = null;
    p.camera = data.camera || null;
    p.lastSelection = Array.isArray(data.lastSelection) ? data.lastSelection.filter(u => typeof u === 'string') : [];
    p.cameras = normalizeCameras(data.cameras);
    p.list = new ListState(data.list);
    p.diag = makeDiag(data.diag);
    takeRefPics(data.refPics);
    p.refImages = makeRefImages(data.refImages);
    p.media = normalizeMedia(data.media);
    p.modModels = makeModModels(data.modModels);
    p.pwnHeader = data.pwnHeader || '';
    p.rawPawn = data.rawPawn || '';
    p.linkModels(data.customModels);
    p._states = p.snapshotStates();
    return p;
  }

  // The own models there are for this project: its copies come before the same model in other places
  get knownModels() {
    if (!this.ownModels.length) return modelLibrary.models;
    const own = new Set(this.ownModels.map(m => m.asset));
    return [...this.ownModels, ...modelLibrary.models.filter(m => !own.has(m.asset))];
  }
  // ...and the ones it uses that are nowhere anymore
  get customModels() { return this.lostModels.length ? [...this.knownModels, ...this.lostModels] : this.knownModels; }

  // The own models the project uses (what is saved of them with it)
  usedModels() {
    return modelsOfItems(this.customModels, [...this.objects, ...this.pickups, ...this.textDraws, ...this.retex.map(r => ({ model: retexModel(r) })), ...Object.keys(this.drawDist).map(k => ({ model: +k }))]);
  }
  // ...and the ones the steps of its undo and redo name (they stay while a step may bring them back)
  undoModels() {
    const kinds = ['objects', 'pickups', 'textDraws'], items = [];
    for (const op of [...this.undoStack, ...this.redoStack]) {
      for (const s of [...op.before, ...op.after]) if (s.data && kinds.includes(s.kind)) items.push(s.data);
      for (const k of op.extras ? ['before', 'after'] : []) {
        if (!/"(retex|drawDist)":/.test(op.extras[k])) continue;
        const d = JSON.parse(op.extras[k]);
        items.push(...(d.retex || []).map(r => ({ model: retexModel(r) })), ...Object.keys(d.drawDist || {}).map(id => ({ model: +id })));
      }
    }
    return modelsOfItems(this.customModels, items);
  }

  // The own models got other ids (a copy that is changed is another model): the items, the undo history and what is kept by the id
  // of a model follow them. This is not a step of the history
  remapModels(ids, mps = new Map()) {
    const res = { ids, mps }, kinds = ['objects', 'pickups', 'textDraws'];
    const dist = (d) => Object.fromEntries(Object.entries(d || {}).map(([k, v]) => [ids.get(+k) ?? k, v]));
    followModels(kinds.flatMap(k => this[k]), res);
    followRetex(this.retex, res);
    this.drawDist = dist(this.drawDist);
    for (const op of [...this.undoStack, ...this.redoStack]) {
      followModels([...op.before, ...op.after].filter(s => s.data && kinds.includes(s.kind)).map(s => s.data), res);
      for (const k of op.extras ? ['before', 'after'] : []) {
        if (!/"(retex|drawDist)":/.test(op.extras[k])) continue;
        const d = JSON.parse(op.extras[k]);
        followRetex(d.retex, res);
        op.extras[k] = JSON.stringify({ ...d, ...(d.drawDist ? { drawDist: dist(d.drawDist) } : {}) });
      }
    }
    this._extras = this.snapshotExtras();
    this.emit({ type: 'models', uids: [] });
  }

  // Looks for the models the project names; its items take the ids they have here
  linkModels(refs) {
    const here = this.knownModels, res = linkModels(refs, this.lostModels, here);
    this.lostModels = res.lost.filter(m => !here.some(x => x.asset === m.asset));
    if ([...res.ids, ...res.mps].some(([a, b]) => a !== b)) {
      followModels([...this.objects, ...this.pickups, ...this.textDraws], res);
      followRetex(this.retex, res);
      this.drawDist = Object.fromEntries(Object.entries(this.drawDist).map(([k, v]) => [res.ids.get(+k) ?? k, v]));
    }
    this._extras = this.snapshotExtras();
  }

  toJSON() {
    return {
      app: 'SA Map Studio', format: 1, name: this.name, mode: this.mode, server: this.server, recordings: this.recordings, savedAt: new Date().toISOString(),
      pwnHeader: this.pwnHeader || '', rawPawn: this.rawPawn || '',
      camera: this.camera, lastSelection: this.lastSelection || [], cameras: this.cameras,
      objects: this.objects, vehicles: this.vehicles, actors: this.actors, removed: this.removed, vegRemoved: this.vegRemoved,
      labels: this.labels, pickups: this.pickups, gangZones: this.gangZones, textDraws: this.textDraws, tdLayout: this.tdLayout,
      checkpoints: this.checkpoints, mapIcons: this.mapIcons, spawns: this.spawns, races: this.races, waters: this.waters, areas: this.areas, bounds: this.bounds, sequences: this.sequences, doors: this.doors, world: this.world, customModels: this.usedModels().map(modelRef),
      retex: this.retex, handling: this.handling, drawDist: this.drawDist, weapons: this.weapons, ...(trafficCount(this.traffic) ? { traffic: this.traffic } : {}), ...(skyCount(this.timecyc) ? { timecyc: this.timecyc } : {}), ...(zonesCount(this.gameZones) ? { gameZones: zonesJSON(this.gameZones) } : {}), ...(radarUsed(this.radar) ? { radar: this.radar, radarPics: picsOf(this.radar) } : {}), installedAs: this.installedAs, modId: this.modId, ...(this.example ? { example: this.example } : {}),
      list: this.list.toJSON(this._index ? new Set(this._index().keys()) : null),
      ...(Object.keys(this.modModels).length ? { modModels: this.modModels } : {}),
      ...(Object.keys(this.diag.off).length || Object.keys(this.diag.ok).length ? { diag: this.diag } : {}),
      ...(this.joinRemovals ? {} : { joinRemovals: false }),
      ...(this.refImages.length ? { refImages: this.refImages, refPics: refPicsOf(this.refImages) } : {}),
      ...(this.media.paths.length ? { media: this.media } : {})
    };
  }

  // A change outside the items. The Singleplayer settings (doors, world, textures, handling...) and the STATES (cameras, server, map
  // list...) go into the undo history here: what was kept at the last change is compared with what is there now. label: a gesture on
  // the map (a door moved or turned), always a step of its own with that name
  touch(what = 'cameras', label = null) {
    if (EXTRAS.includes(what)) this.recordExtras(what, label);
    else if (STATES[what]) this.recordState(what);
    this.emit({ type: what, uids: [] });
  }

  // Puts these settings (EXTRAS and STATES) in the project, without a step in the history
  applySettings(values) {
    const extras = Object.fromEntries(Object.entries(values).filter(([k]) => EXTRAS.includes(k)));
    for (const [k, v] of Object.entries(values)) if (STATES[k]) STATES[k].set(this, copyData(v));
    if (Object.keys(extras).length) this.applyExtras(JSON.stringify(extras));
  }

  // The states with these keys, as they are now
  statesNow(keys) { return Object.fromEntries(keys.map(k => [k, STATES[k].get(this)])); }

  // Takes items, settings (extras) and states to how they were in another state of the project, as one step of undo (see versions.js)
  restoreStep(label, items, extras = {}, states = {}) {
    const uids = items.map(s => s.uid), before = uids.map(u => this.snapshot(u)), was = this.snapshotExtras();
    const st = Object.keys(states).map(key => ({ key, before: STATES[key].get(this), after: states[key], at: 0 }));
    this.applyStates(items);
    const op = { label, before, after: uids.map(u => this.snapshot(u)), _seq: ++_globalOpSeq };
    if (Object.keys(extras).length) {
      this.applyExtras(JSON.stringify(extras));
      op.extras = this.extrasStep('restore', was, this._extras);
    }
    for (const s of st) this.applyState(s, 'after');
    if (st.length) op.states = st;
    this.pushStep(op);
    this.emit({ type: 'transact', label, uids, ...(st.length ? { states: st[0].key } : {}) });
  }

  // A step goes into the history: what was undone is gone, and so are the oldest steps when there are too many or they take too much. (The last
  // one is weighed when the next one comes: until then it may still grow)
  pushStep(op) {
    let bytes = 0;
    for (const o of this.undoStack) bytes += (o._bytes ??= weigh(o));
    this.undoStack.push(op);
    while (this.undoStack.length > UNDO_STEPS || (bytes > UNDO_BYTES && this.undoStack.length > UNDO_KEPT)) bytes -= this.undoStack.shift()._bytes || 0;
    this.redoStack.length = 0;
  }

  snapshotStates() { return Object.fromEntries(Object.entries(STATES).map(([k, s]) => [k, s.get(this)])); }

  recordState(key) {
    const before = this._states?.[key], now = STATES[key].get(this);
    if (before === undefined || JSON.stringify(before) === JSON.stringify(now)) return;
    const t = performance.now();
    const last = this.undoStack[this.undoStack.length - 1];
    if (last?.states && last.states.key === key && !this.redoStack.length && t - last.states.at < 900) {
      last.states.after = now; last.states.at = t;        // typing in a field: one step
      return;
    }
    this.pushStep({ label: STATES[key].label, before: [], after: [], states: { key, before, after: now, at: t }, _seq: ++_globalOpSeq });
  }

  applyState(st, which) {
    STATES[st.key].set(this, copyData(st[which]));
  }

  snapshotExtras() { return JSON.stringify(Object.fromEntries(EXTRAS.map(k => [k, this[k]]))); }

  recordExtras(key, label = null) {
    const now = this.snapshotExtras();
    if (now === this._extras) return;
    const t = performance.now();
    const last = this.undoStack[this.undoStack.length - 1];
    if (!label && !last?.gesture && last?.extras && last.extras.key === key && !this.redoStack.length && t - last.extras.at < 900) {
      const more = this.extrasStep(key, this._extras, now), join = (a, b) => JSON.stringify({ ...JSON.parse(a), ...JSON.parse(b) });
      last.extras.before = join(more.before, last.extras.before); last.extras.after = join(last.extras.after, more.after);
      last.extras.at = t; // typing in a field: one step
    } else {
      this.pushStep({ label: label || EXTRA_LABELS[key] || 'Alterar', ...(label ? { gesture: true } : {}), before: [], after: [], extras: { ...this.extrasStep(key, this._extras, now), at: t }, _seq: ++_globalOpSeq });
    }
    this._extras = now;
  }
  // The part of a step with these settings: only the ones that changed between the two states (JSON of snapshotExtras), as JSON
  extrasStep(key, before, after) {
    const b = JSON.parse(before), a = JSON.parse(after), was = {}, now = {};
    for (const k of EXTRAS) if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) { was[k] = b[k] ?? null; now[k] = a[k] ?? null; }
    return { key, before: JSON.stringify(was), after: JSON.stringify(now), at: 0 };
  }

  // The settings in the JSON are put in the project; the ones it does not have stay as they are
  applyExtras(json) {
    const d = JSON.parse(json), has = (k) => k in d;
    if (has('doors')) this.doors = (d.doors || []).map(makeDoor);
    if (has('world')) this.world = makeWorld(d.world);
    if (has('retex')) this.retex = d.retex || [];
    if (has('handling')) this.handling = d.handling || {};
    if (has('drawDist')) this.drawDist = d.drawDist || {};
    if (has('weapons')) this.weapons = d.weapons || {};
    if (has('traffic')) this.traffic = makeTraffic(d.traffic);
    if (has('timecyc')) this.timecyc = makeTimecyc(d.timecyc);
    if (has('gameZones')) this.gameZones = makeGameZones(d.gameZones);
    if (has('radar')) this.radar = makeRadar(d.radar);
    this._extras = this.snapshotExtras();
    this.emit({ type: 'extras', uids: [] });
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(change) {
    this.version++;
    this._states = this.snapshotStates();
    // the race points are chained again before anyone looks at them (the one before a deleted point leads to the next one)
    if (this.checkpoints?.length) updateRaceCheckpointsChain(this.checkpoints, this.races);
    for (const fn of this.listeners) fn(change);
  }

  // uid -> [kind, item]: the lookups by uid are everywhere (every selected item, every frame...) and scanning the lists made a project with some
  // hundreds of objects freeze; the index is made again when the project changes (its version), when a list is swapped for another or when it
  // changes its size. Each list is compared on its own: one number made of all the sizes lost the small lists (MapIcons, spawns, races) when
  // there were many objects, and an item deleted went on being found, so the deletion was taken for no change and left it in the map
  _index() {
    const lists = this._idxLists, sizes = this._idxSizes;
    let fresh = !!this._idx && this._idxVersion === this.version;
    for (let i = 0; fresh && i < KINDS.length; i++) { const a = this[KINDS[i]]; fresh = a === lists[i] && a.length === sizes[i]; }
    if (fresh) return this._idx;
    const m = new Map();
    for (const k of KINDS) for (const o of this[k]) if (!m.has(o.uid)) m.set(o.uid, [k, o]);
    this._idx = m; this._idxVersion = this.version;
    this._idxLists = KINDS.map(k => this[k]); this._idxSizes = this._idxLists.map(a => a.length);
    return m;
  }
  kindOf(uid) {
    const e = this._index().get(uid);
    return e ? e[0] : null;
  }
  find(uid) {
    const e = this._index().get(uid);
    return e ? e[1] : null;
  }
  // (at: its place in its list, so that undoing a deletion puts it back where it was and not at the end)
  snapshot(uid) {
    const k = this.kindOf(uid);
    if (!k) return { uid, kind: null, data: null };
    const o = this.find(uid);
    return { uid, kind: k, data: copyData(o), at: this[k].indexOf(o) };
  }

  // Applies states (creates, updates or deletes) without touching the history
  applyStates(states) {
    const changed = [], place = [];
    for (const s of states) {
      for (const k of KINDS) {
        const i = this[k].findIndex(o => o.uid === s.uid);
        if (i >= 0 && (!s.data || s.kind !== k)) { this[k].splice(i, 1); changed.push({ type: 'remove', uid: s.uid, kind: k }); }
      }
      if (s.data) {
        const list = this[s.kind];
        const i = list.findIndex(o => o.uid === s.uid);
        const obj = MAKERS[s.kind]({ ...s.data, uid: s.uid });
        if (i >= 0) { list[i] = obj; changed.push({ type: 'update', uid: s.uid, kind: s.kind }); if (Number.isInteger(s.at) && s.at !== i) place.push([s, obj]); }
        else { list.push(obj); changed.push({ type: 'add', uid: s.uid, kind: s.kind }); place.push([s, obj]); }
      }
    }
    // The items that came back or changed place go to their place in the list (the order of the TextDraws is the order they are
    // drawn in; the one of the objects, the order of the exported code): all of them leave the list first, then go in from the first place
    if (place.some(([s]) => Number.isInteger(s.at))) {
      for (const [s, obj] of place) { const list = this[s.kind]; list.splice(list.indexOf(obj), 1); }
      place.sort((a, b) => (Number.isInteger(a[0].at) ? a[0].at : Infinity) - (Number.isInteger(b[0].at) ? b[0].at : Infinity));
      for (const [s, obj] of place) { const list = this[s.kind]; list.splice(Number.isInteger(s.at) && s.at >= 0 ? Math.min(s.at, list.length) : list.length, 0, obj); }
    }
    this._idx = null;                          // (an item updated is a new one in the same place of its list)
    return changed;
  }

  // Runs a change recording undo/redo.
  // fn() makes the changes directly; uids says who may change.
  transact(label, uids, fn) {
    const before = uids.map(u => this.snapshot(u));
    const createdUids = fn() || [];
    this._idx = null;                          // fn may have put another item in the place of one, keeping the size of the list
    const all =[...new Set([...uids, ...createdUids])];
    const beforeAll = [...before, ...createdUids.filter(u => !uids.includes(u)).map(u => ({ uid: u, kind: null, data: null }))];
    const after = all.map(u => this.snapshot(u));
    if (JSON.stringify(beforeAll) === JSON.stringify(after)) return;
    const op = { label, before: beforeAll, after, _seq: ++_globalOpSeq };
    this.pushStep(op);
    Project.afterRecord?.(this, op);          // (the editor adds what went with the items: see Editor.carryRecord)
    this.emit({ type: 'transact', label, uids: all });
  }

  // Records a change already made (e.g. dragging with the gizmo)
  record(label, before, after) {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const op = { label, before, after, _seq: ++_globalOpSeq };
    this.pushStep(op);
    Project.afterRecord?.(this, op);          // (the editor adds what went with the items: see Editor.carryRecord)
    this.emit({ type: 'transact', label, uids: op.after.map(s => s.uid) });
  }

  // A window that changes a list of the project by itself (the MapIcon editor) turns what changed since `before` (the list as it was,
  // or its JSON) into a step of the history: it is undone on the map too, and the map, the lists and the panels follow it. A step that only
  // deletes or only adds is called so; the other ones take `label`. The step made, or null when nothing changed
  recordList(kind, before, label) {
    const old = typeof before === 'string' ? JSON.parse(before) : (before || []);
    const now = this[kind] || [];
    const was = new Map(old.map((o, i) => [o.uid, [o, i]])), is = new Map(now.map((o, i) => [o.uid, [o, i]]));
    const b = [], a = [];
    let added = 0, gone = 0;
    for (const uid of new Set([...was.keys(), ...is.keys()])) {
      const o = was.get(uid), n = is.get(uid);
      const so = o && { uid, kind, data: copyData(o[0]), at: o[1] };
      const sn = n && { uid, kind, data: copyData(n[0]), at: n[1] };
      if (so && sn && JSON.stringify(so.data) === JSON.stringify(sn.data)) continue;    // (one that only moved up after a deletion is not a change)
      if (!so) added++;
      if (!sn) gone++;
      b.push(so || { uid, kind: null, data: null });
      a.push(sn || { uid, kind: null, data: null });
    }
    if (!a.length) return null;
    if (gone === a.length) label = gone > 1 ? `Apagar ${gone} itens` : 'Apagar';
    else if (added === a.length) label = 'Adicionar';
    this.record(label, b, a);
    return this.undoStack[this.undoStack.length - 1];
  }

  // Import in a single undo step: removes the items (replace), adds the new ones and swaps the header,
  // original code and project cameras
  // Singleplayer: drops the new NPCs that would go past the limit (tells Project.onNpcLimit how many were left out)
  fitNpcs(items, removeUids = [], kind = null) {
    if (this.mode !== 'sp') return items;
    const isNpc = (it) => (it?.kind || kind) === 'actors';
    if (!items.some(isNpc)) return items;
    const rm = new Set(removeUids);
    const roles = this.actors.filter(a => !rm.has(a.uid)).map(npcRole);
    let dropped = 0;
    const out = items.filter(it => {
      if (!isNpc(it)) return true;
      const r = npcRole(it);
      if (roles.length + 1 > npcLimit([...roles, r])) { dropped++; return false; }
      roles.push(r);
      return true;
    });
    if (dropped) Project.onNpcLimit?.(dropped, npcLimit(roles));
    return out;
  }

  importItems(label, removeUids, items, meta = null) {
    items = this.fitNpcs(items.filter(it => !looseCarriage(it)), removeUids);
    const fields = () => this.metaFields();
    const metaBefore = fields();
    // the entrances (and, in Singleplayer, the world, textures and view distances) that came go into the same step
    const extrasBefore = this.snapshotExtras(), top = this.undoStack[this.undoStack.length - 1];
    const uids = [];
    this.transact(label, removeUids, () => {
      if (removeUids.length) { const rm = new Set(removeUids); for (const k of KINDS) this[k] = this[k].filter(o => !rm.has(o.uid)); }
      const icons = new Set(this.mapIcons);
      for (const it of items) {
        const k = MAKERS[it.kind] ? it.kind : 'objects';
        const obj = spCheckpoint(this, MAKERS[k](it));
        this[k].push(obj);
        uids.push(obj.uid);
      }
      fixMapIconSlots(this.mapIcons, icons);
      meta?.(this);
      return uids;
    });
    const metaAfter = fields(), extrasAfter = this.snapshotExtras();
    const op = this.undoStack[this.undoStack.length - 1];
    const metaOp = this.metaStep(metaBefore, metaAfter);
    const extrasOp = extrasBefore !== extrasAfter ? this.extrasStep('doors', extrasBefore, extrasAfter) : null;
    if (metaOp || extrasOp) {
      const mine = op && op !== top ? op : null;                       // the step of the items, when they changed
      const step = mine || { label, before: [], after: [], _seq: ++_globalOpSeq };
      if (metaOp) step.meta = metaOp;
      if (extrasOp) step.extras = extrasOp;
      if (!mine) this.pushStep(step);
    }
    this._extras = extrasAfter;      // (a touch of the doors or the world after it finds them kept: no second step)
    if (this.checkpoints?.length) updateRaceCheckpointsChain(this.checkpoints, this.races);
    this._states = this.snapshotStates();      // (the cameras that came are in the step: a touch after it finds them kept)
    return uids;
  }

  applyMeta(m) {
    if (!m) return;
    if ('pwnHeader' in m) this.pwnHeader = m.pwnHeader;              // (a step has only what it changed)
    if ('rawPawn' in m) this.rawPawn = m.rawPawn;
    if ('cameras' in m) this.cameras = normalizeCameras(m.cameras);
    if (m.refImages) this.refImages = makeRefImages(m.refImages);      // (a step made before the reference images had none)
    if (m.media) this.media = normalizeMedia(m.media);
    this.emit({ type: 'cameras', uids: [] });
  }

  // What applyMeta puts back
  metaFields() {
    return copyData({ pwnHeader: this.pwnHeader || '', rawPawn: this.rawPawn || '', cameras: this.cameras, refImages: this.refImages, media: this.media });
  }
  // The part of a step with what changed between two of them; null when nothing did
  metaStep(before, after) {
    const keys = Object.keys(after).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    return keys.length ? { before: Object.fromEntries(keys.map(k => [k, before[k]])), after: Object.fromEntries(keys.map(k => [k, after[k]])) } : null;
  }

  // Undo step for an edit made outside the items too: the doors and streets (extras) and the saved cameras and Pawn texts (meta) as they
  // were (extrasBefore, metaBefore) go into the same step as the items
  recordWhole(label, before, after, extrasBefore, metaBefore) {
    const extrasAfter = this.snapshotExtras(), metaAfter = this.metaFields();
    const op = { label, before, after, _seq: ++_globalOpSeq };
    if (extrasBefore !== extrasAfter) op.extras = this.extrasStep('doors', extrasBefore, extrasAfter);
    const meta = this.metaStep(metaBefore, metaAfter);
    if (meta) op.meta = meta;
    this._extras = extrasAfter;
    if (!op.extras && !op.meta && JSON.stringify(before) === JSON.stringify(after)) return;
    this.pushStep(op);
    this.emit({ type: 'transact', label, uids: after.map(s => s.uid) });
    if (op.extras) this.emit({ type: 'extras', uids: [] });
    if (op.meta) this.emit({ type: 'cameras', uids: [] });
  }

  // "Apagar tudo": every item and what has a place on the map without being an item (the doors and the camera points), in one
  // undo step. keep: kinds that stay (the ones of the other mode)
  clearEverything(label, keep = []) {
    const before = this.snapshotAll().filter(s => !keep.includes(s.kind));
    const extrasBefore = this.snapshotExtras(), metaBefore = this.metaFields();
    for (const k of KINDS) if (!keep.includes(k)) this[k].length = 0;
    this.doors = [];
    if (!keep.includes('traffic')) this.traffic = emptyTraffic();
    if (!keep.includes('cameras')) this.cameras = emptyCameras();
    this.recordWhole(label, before, before.map(s => ({ uid: s.uid, kind: null, data: null })), extrasBefore, metaBefore);
    this.emit({ type: 'clear', uids: [] });
  }

  // How many things clearEverything takes, by kind (only what the project has)
  everythingCount() {
    const n = {};
    for (const k of KINDS) n[k] = k === 'vegRemoved' ? this.vegRemoved.reduce((s, r) => s + (r.faces?.length || 1), 0) : this[k].length;
    n.npcs = this.actors.filter(a => a.npc).length;
    n.actors -= n.npcs;
    n.doors = this.doors.length;
    n.traffic = trafficCount(this.traffic);
    n.cameras = this.cameras.shots.length + this.cameras.paths.length;
    return n;
  }

  undo() {
    const op = this.undoStack.pop();
    if (!op) return null;
    this.applyStates(op.before);
    this.applyMeta(op.meta?.before);
    if (op.extras) this.applyExtras(op.extras.before);
    for (const s of [op.states || []].flat()) this.applyState(s, 'before');
    if (this.checkpoints && this.checkpoints.length) {
      updateRaceCheckpointsChain(this.checkpoints, this.races);
    }
    op._redoSeq = ++_globalOpSeq;
    this.redoStack.push(op);
    this.emit({ type: 'undo', label: op.label, uids: op.before.map(s => s.uid), ...(op.states ? { states: [op.states].flat()[0].key } : {}) });
    return op.label;
  }

  redo() {
    const op = this.redoStack.pop();
    if (!op) return null;
    this.applyStates(op.after);
    this.applyMeta(op.meta?.after);
    if (op.extras) this.applyExtras(op.extras.after);
    for (const s of [op.states || []].flat()) this.applyState(s, 'after');
    if (this.checkpoints && this.checkpoints.length) {
      updateRaceCheckpointsChain(this.checkpoints, this.races);
    }
    op._seq = ++_globalOpSeq;
    this.undoStack.push(op);
    this.emit({ type: 'redo', label: op.label, uids: op.after.map(s => s.uid), ...(op.states ? { states: [op.states].flat()[0].key } : {}) });
    return op.label;
  }

  clearHistory() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.emit({ type: 'clearHistory', uids: [] });
  }

  // Adds an item of any supported type with undo/redo recording
  add(kind, data, label = 'Adicionar') {
    let created = null;
    if (looseCarriage(data, kind) || !this.fitNpcs([data || {}], [], kind).length) return null;
    this.transact(label, [], () => {
      const maker = MAKERS[kind] || makeObject;
      created = spCheckpoint(this, maker(data || {}));
      if (!this[kind]) this[kind] = [];
      const icons = new Set(this.mapIcons);
      this[kind].push(created);
      if (kind === 'mapIcons') fixMapIconSlots(this.mapIcons, icons);
      return [created.uid];
    });
    return created;
  }

  // ---- high-level operations ----
  addItems(label, a, b) {
    let kind = null;
    let items = null;
    if (typeof a === 'string' && Array.isArray(b)) {
      kind = a;
      items = b;
    } else if (Array.isArray(a)) {
      items = a;
      kind = typeof b === 'string' ? b : null;
    } else if (Array.isArray(b)) {
      items = b;
    } else {
      items = [];
    }

    items = this.fitNpcs(items.filter(it => !looseCarriage(it, kind)), [], kind);
    if (!items.length) return [];
    const uids = [];
    this.transact(label, [], () => {
      const icons = new Set(this.mapIcons);
      for (const it of items) {
        if (!it) continue;
        const k = it.kind || kind;
        if (k && MAKERS[k]) {
          const obj = spCheckpoint(this, MAKERS[k](it));
          if (!this[k]) this[k] = [];
          this[k].push(obj);
          uids.push(obj.uid);
        } else if (k === 'removed' || it.kind === 'removed') {
          const r = makeRemoved(it); this.removed.push(r); uids.push(r.uid);
        } else if (k === 'actors' || it.kind === 'actors') {
          const a = makeActor(it); this.actors.push(a); uids.push(a.uid);
        } else if (k === 'vehicles' || it.kind === 'vehicles' || (it.model && isVehicleModel(it.model))) {
          const v = makeVehicle(it); this.vehicles.push(v); uids.push(v.uid);
        } else {
          const o = makeObject(it); this.objects.push(o); uids.push(o.uid);
        }
      }
      fixMapIconSlots(this.mapIcons, icons);
      return uids;
    });
    return uids;
  }

  // An item goes with the objects attached to it (and the ones attached to those), in the same step: they stayed where it was, floating
  // and attached to nothing
  deleteItems(label, uids) {
    const gone = new Set(uids);
    for (let grew = true; grew;) {
      grew = false;
      for (const o of this.objects) if (o.attach?.to && gone.has(o.attach.to) && !gone.has(o.uid)) { gone.add(o.uid); grew = true; }
    }
    uids = [...gone];
    this.transact(label, uids, () => {
      for (const k of KINDS) this[k] = this[k].filter(o => !gone.has(o.uid));
    });
  }

  removeItems(label, uids) {
    return this.deleteItems(label, uids);
  }

  updateItems(label, uids, mutate) {
    this.transact(label, uids, () => {
      for (const u of uids) { const o = this.find(u); if (o) mutate(o); }
    });
  }

  snapshotAll() {
    const list = [];
    for (const k of KINDS) {
      for (const item of this[k]) {
        list.push({ uid: item.uid, kind: k, data: copyData(item) });
      }
    }
    return list;
  }

  clearAll() {
    for (const k of KINDS) {
      this[k].length = 0;
    }
    this.emit({ type: 'clear', uids: [] });
  }

  // extras(p): brings what is not an item (the entrances, the game data of Singleplayer), in the same step
  mergeProject(otherProject, extras = null) {
    const itemsToAdd = [];
    for (const k of KINDS) {
      if (k === 'spawns' && this.spawns.length) continue;             // (a project has one spawn point: the one here stays)
      for (const it of (otherProject[k] || [])) {
        const copy = JSON.parse(JSON.stringify(it));
        copy.kind = k;
        copy.projectId = this.name;
        itemsToAdd.push(copy);
      }
    }
    const items = prepareImportItems(itemsToAdd), recs = fitRecordings(this.recordings, otherProject.recordings, items);
    const cams = normalizeCameras(otherProject.cameras);
    renameCameras(this, cams, items);
    return this.importItems(`Mesclar projeto "${otherProject.name}"`, [], items, (p) => {
      Object.assign(p.recordings, recs);
      addCameras(p, cams);
      extras?.(p);
    });
  }
}

// ---------------------------------------------------------------- cameras
// shots: fixed points (SetPlayerCameraPos + SetPlayerCameraLookAt)
// paths: sequences of InterpolateCameraPos/LookAt. Each step goes from the previous point to this one.
export function emptyCameras() { return { shots: [], paths: [] }; }

// The camera paths of the videos (ui/media.js), both modes: { paths: [{ id, name, keys: [{ pos, look, time (ms from the point before) }] }] }
export function emptyMedia() { return { paths: [] }; }
export function normalizeMedia(m) {
  const out = emptyMedia();
  for (const [i, p] of (Array.isArray(m?.paths) ? m.paths : []).entries()) {
    const keys = (Array.isArray(p?.keys) ? p.keys : []).slice(0, 200)
      .map(k => ({ pos: vec(k.pos), look: vec(k.look), time: Math.max(0, Math.min(600000, Math.round(+k.time || 0))) }));
    out.paths.push({ id: p.id && okId(p.id) ? p.id : 'v' + Date.now().toString(36) + i, name: String(p.name || tr('Caminho {0}', i + 1)).slice(0, 60), keys });
  }
  return out;
}
// The cameras of another project added to this one (with ids of their own: the same project can come twice)
export function addCameras(p, cams) {
  for (const k of ['shots', 'paths']) for (const c of cams[k]) p.cameras[k].push(p.cameras[k].some(x => x.id === c.id) ? { ...c, id: newUid() } : c);
}
// Before cams and items come into p: a camera whose id p already has gets a new one, and the actions and the steps of those items that
// use it follow (else they would show the other camera of p)
export function renameCameras(p, cams, items) {
  const ren = new Map();
  for (const k of ['shots', 'paths']) for (const c of cams?.[k] || []) {
    if (!['shots', 'paths'].some(l => (p.cameras?.[l] || []).some(x => x.id === c.id))) continue;
    const id = newUid();
    ren.set(c.id, id);
    c.id = id;
  }
  if (ren.size) for (const it of items) {
    for (const a of itemActions(it)) if (a.cam && ren.has(a.cam)) a.cam = ren.get(a.cam);
    for (const st of it.steps || []) if (st.cam && ren.has(st.cam)) st.cam = ren.get(st.cam);
  }
}
// The cameras used by the actions and the steps of an item that p does not have go away (an item pasted in another project)
export function dropLostCameras(it, p) {
  const has = (id) => ['shots', 'paths'].some(l => (p.cameras?.[l] || []).some(x => x.id === id));
  for (const a of itemActions(it)) if (a.cam && !has(a.cam)) a.cam = '';
  for (const st of it.steps || []) if (st.cam && !has(st.cam)) st.cam = '';
  return it;
}
// The NPC recordings that come with `items`: the ones to add, with another name when the project has a different one under the same name
export function fitRecordings(here, recs, items) {
  const add = {}, names = new Map();
  for (const [name, data] of Object.entries(recs || {})) {
    if (here[name] === data) continue;
    let n = name;
    for (let i = 2; here[n] !== undefined || add[n] !== undefined; i++) n = `${name.slice(0, 28)}_${i}`;
    add[n] = data;
    if (n !== name) names.set(name, n);
  }
  const follow = (o) => { if (o?.rec && names.has(o.rec)) o.rec = names.get(o.rec); };
  if (names.size) for (const it of items) if (it.npc) { follow(it.npc); for (const q of it.npc.points || []) for (const a of q.acts || []) follow(a); }
  return add;
}

const vec = (v) => ({ x: +v?.x || 0, y: +v?.y || 0, z: +v?.z || 0 });

export function normalizeCameras(c) {
  const out = emptyCameras();
  if (!c) return out;
  out.shots = (c.shots || []).map((s, i) => ({ id: s.id && okId(s.id) ? s.id : 'c' + Date.now().toString(36) + i, name: String(s.name || tr('Câmera {0}', i + 1)), pos: vec(s.pos), look: vec(s.look), cut: s.cut === 'move' ? 'move' : 'cut' }));
  out.paths = (c.paths || []).map((p, i) => ({
    id: p.id && okId(p.id) ? p.id : 'p' + Date.now().toString(36) + i,
    name: String(p.name || tr('Movimento {0}', i + 1)),
    end: ['behind', 'keep', 'loop'].includes(p.end) ? p.end : 'behind',
    keys: (p.keys || []).map(k => ({ name: k.name ? String(k.name) : '', pos: vec(k.pos), look: vec(k.look), time: Math.max(0, Math.round(+k.time || 0)), hold: Math.max(0, Math.round(+k.hold || 0)), cut: k.cut === 'cut' ? 'cut' : 'move' })),
  }));
  return out;
}
