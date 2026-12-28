// SPDX-License-Identifier: MPL-2.0
// What happens in the game, for the AI: entrances, sequences of objectives, the limits of the world, cameras and camera paths, the points of the races; and the
// look-ups that say what a thing has in the same words the commands use (describe, vehicle_parts). The people the server moves are in npc.js.
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import * as P from '../editor/project.js';
import { cmdClash, freeCmd, leaveOk, nextSeqName, RESERVED_CMDS, STEP_TEXTS } from '../editor/sequences.js';
import { nextAreaName } from '../editor/areas.js';
import { INTERIOR_PLACES, interiorSide } from '../editor/places.js';
import { isGate, spKeyName } from '../editor/gates.js';
import { isRoute, routeStops } from '../editor/moveRoute.js';
import { AIR_HEIGHT, pointKind, racePoints } from '../world/checkpoints.js';
import { COMPONENT_TYPES, getCompatiblePaintjobs, isModValidForVehicle, isVehicleValidForColor, VEHICLE_COMPONENTS } from '../world/vehicleMods.js';
import { vehicleName } from '../world/vehicleNames.js';
import { AiError } from './link.js';
import { COMMANDS, fitArg } from './commands.js';
import { ACTIONS } from './actions.js';
import { draftNow, holderOf, ofProject, otherOf, others, seen } from './draft.js';
import { actionsOf, actionsText, cameraField, sayAction } from './acts.js';
import { asJson, between, fieldsOf, ints, isSp, key, modeNow, nums, one, put, ref, round, sayFields, sayOf, secs, spotOf, two, vehicleList, vehicleOf, weapon, words, hereOf } from './fields.js';
import { takeLook } from './picture.js';
import { itemLine, num, quoted } from './query.js';
import { makePoints, sayItem, wayOf } from './things.js';
import { sayNpc } from './npc.js';
import { sayTd } from './screen.js';

const JSONS = (v) => JSON.stringify(v), deg = (v) => round(((v % 360) + 360) % 360, 2);
const at3 = (o) => [round(o.x, 2), round(o.y, 2), round(o.z, 2)];
// One of a list by its name (or its id): entrances and cameras are not items of the map
const byName = (list, v) => list.find(o => o.uid === v || o.id === v) || list.find(o => o.name === v) || list.find(o => o.name.toLowerCase() === String(v).toLowerCase());
const names = (list) => (list.length ? `There are: ${list.slice(0, 30).map(o => o.name).join(', ')}${list.length > 30 ? ', ...' : ''}.` : 'The project has none.');

// ---------------------------------------------------------------------------------------------- entrances
// The rooms of the game with this name: the one, or an error that lists the near ones
function interiorOf(v, where) {
  const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(), want = plain(v), of = (p) => [plain(p.name), plain(t(p.name))];
  const exact = INTERIOR_PLACES.filter(p => of(p).includes(want)), l = exact.length ? exact : INTERIOR_PLACES.filter(p => of(p).some(n => want.length > 2 && n.includes(want)));
  if (l.length === 1) return l[0];
  throw new AiError(`${where}: ${l.length ? `${JSONS(v)} may be ${l.slice(0, 12).map(p => JSONS(p.name)).join(', ')}. Say one of them` : `there is no room of the game called ${JSONS(v)}. query_map interiors lists them`}.`);
}
// A side: { at, rz }, or (inside) the name of a room of the game
const sideOf = (side) => two(async (v, w, c) => {
  if (typeof v === 'string' && side === 'in') { const p = interiorOf(v, w); if (![p.name, t(p.name)].includes(v)) c.note(`${JSONS(v)} is the room ${JSONS(p.name)}`); return { in: interiorSide(p), interior: Math.max(isSp() ? 1 : 0, p.interior) }; }
  const q = await fieldsOf({ at: ['xy', '', two((x) => ({ at: x }))], rz: ['number', '', two((x) => ({ rz: x }))], interior: ['whole', '', two((x, n) => ints('interior', 0, 255)(x, n))], world: ['whole', '', two((x, n) => ints('world', 0, 2147483647)(x, n))] }, typeof v === 'object' && !Array.isArray(v) ? { ...v } : { at: v }, w, c), was = c.doorWas?.[side];
  if (!was && (!q.at || q.rz === undefined)) throw new AiError(`${w}: { "at": [x, y, z], "rz": the way they face when they come out of it }.`);
  const s = q.at ? await spotOf(c, q.at, w) : was;
  // (its interior and its world, said with the place, are the ones of the entrance)
  const more = { ...(q.interior === undefined ? {} : { [side === 'in' ? 'interior' : 'outInterior']: q.interior }), ...(q.world === undefined || isSp() ? {} : { [side === 'in' ? 'inWorld' : 'outWorld']: q.world }) };
  return { [side]: { x: round(s.x, 2), y: round(s.y, 2), z: round(s.z, 2), rot: q.rz === undefined ? was.rot : deg(q.rz) }, ...more };
}, (o) => (o[side] ? { at: at3(o[side]), rz: round(o[side].rot, 2) } : undefined));
const MP_DOOR = Object.keys(P.makeDoorMp({}));
const DOOR = {
  out: ['any', 'outside: { "at": [x, y], "rz": 180 }. at: where the feet are, on the ground without z; rz: the way who comes out faces, 0 north, 90 west: away from the wall, never into it', sideOf('out')],
  in: ['any', 'inside: the name of a room of the game ("Burger Shot", as query_map interiors gives it), or { "at": [x, y, z], "rz": 0 } with interior', sideOf('in')],
  interior: ['whole', 'the interior number of the inside, up to 255 (the one of the room, or 1)', two((v, w) => ints('interior', isSp() ? 1 : 0, 255)(v, w), (o) => o.interior)],
  marker: ['pickup|checkpoint', '(pickup)', put('marker'), 'mp'], model: ['whole', `of the pickup (${P.DOOR_PICKUP_MODEL}, the yellow arrow)`, ints('model', 1, 30000), 'mp'], pickup_up: ['number', 'meters higher or lower, -10 to 10 (0)', nums('pickupZ', -10, 10), 'mp'], checkpoint_size: ['number', '1 to 20 (1)', nums('cpSize', 1, 20), 'mp'],
  on_foot: ['yes', 'false: vehicles go through too (true)', put('onFoot'), 'mp'], fade: ['yes', 'a dark screen in the change (true)', put('fade'), 'mp'], text_out: ['text', 'a 3D text at the outside, up to 64 letters', words('labelOut', 64), 'mp'], text_in: ['text', 'and at the inside', words('labelIn', 64), 'mp'], text_up: ['number', 'meters higher or lower, -10 to 10 (0)', nums('labelZ', -10, 10), 'mp'],
  out_interior: ['whole', 'when the outside is in an interior too (0)', ints('outInterior', 0, 255), 'mp'], out_world: ['whole', 'virtual world of the outside (0)', ints('outWorld', 0, 2147483647), 'mp'], in_world: ['whole', 'virtual world of the inside (0)', ints('inWorld', 0, 2147483647), 'mp'],
  size: ['number', 'meters of the place that takes them through, 0.5 or more (1.5)', nums('size', 0.5, 50), 'sp'], opens: ['whole', 'hour of the game (0)', ints('timeOn', 0, 24), 'sp'], closes: ['whole', '(24: open all day)', ints('timeOff', 0, 24), 'sp'], people: ['whole', 'people of the game inside: 0, 2, 4, 8 or 12 (2)', ints('peds', 0, 30), 'sp'],
  flags_out: ['whole', 'numbers of the enex line of the game (4)', ints('flagsOut', 0, 65535), 'sp'], flags_in: ['whole', '(0)', ints('flagsIn', 0, 65535), 'sp'], sky_out: ['whole', '(0)', ints('skyOut', 0, 255), 'sp'], sky_in: ['whole', '(4)', ints('skyIn', 0, 255), 'sp'],
};
const flat = (d) => ({ ...d.mp, ...d });
const sayDoor = (d) => ({ name: d.name, ...sayFields(DOOR, flat(d), flat(P.makeDoor({ interior: -1, out: null, in: null }))), interior: d.interior });
const removeArg = { delete: ['yes', 'takes it away'], rename: ['text', 'its new name'] };

// ---------------------------------------------------------------------------------------------- sequences of objectives
const PLACE = 'goto, reach', STEP = {
  type: [P.SEQ_STEPS.join('|') + '!', 'go to a place; get in a vehicle; get to a place in time; take a pickup; stay in an area; wait (a scene)', put('type')], text: ['text', 'the objective on the screen, up to 200 letters, with ~y~ ~b~ ~g~ ~r~ and ~s~ (one of its type)', words('text', 200)], text_seconds: ['number', '0.5 to 60 (6)', secs('textTime', 0.5, 60)],
  at: ['xy', `${PLACE}: [x, y], on the ground without z`, two(async (v, w, c) => ({ ...await spotOf(c, v, w), target: 'point' }), (o) => (o.type === 'reach' || (o.type === 'goto' && o.target === 'point') ? at3(o) : undefined))], size: ['number', `${PLACE}: of its checkpoint, 1 to 50 (3)`, nums('size', 1, 50)],
  area: ['text', 'goto (instead of at), stay: an area of the project, its name or id', two((v, w, c) => ({ area: ref(c, v, 'areas', w), target: 'area' }), (o) => (o.type === 'stay' || (o.type === 'goto' && o.target === 'area') ? o.area : undefined))],
  vehicle: ['text', 'vehicle: the one of the project', one('vehicle', 'vehicles')], models: ['any', 'vehicle: or any of these models, [411, "Bus"]; none of the two: any vehicle', vehicleList('models', 16)], pickup: ['text', 'pickup: the one of the project', one('pickup', 'pickups')],
  seconds: ['number', 'reach: to get there (60); stay: inside (10); wait: how long (4)', two(nums('seconds', 0.5, 3600), (o) => (['reach', 'stay', 'wait'].includes(o.type) ? o.seconds : undefined))], camera: ['text', 'wait: a camera or a camera path of the project (command cameras)', cameraField('cam'), 'mp'],
  marker: ['yes', 'on the map and on the radar (true)', put('marker')], fail_time: ['number', 'fails after these seconds, 0 to 3600 (0: never)', nums('failTime', 0, 3600)], fail_death: ['yes', 'fails when they die (true)', put('failDeath')], fail_leave: ['yes', 'fails when they leave the vehicle (false)', put('failVehicle')],
  on_start: ['any', 'actions when it begins: [{ "type": "message", "text": "Run!" }]', two(async (v, w, c) => ({ onStart: await actionsOf(v, w, c, 'seq', P.SEQ_MAX_ACTIONS) }), (o) => o.onStart.map(a => sayAction(a, 'seq')))], on_end: ['any', 'actions when it is done', two(async (v, w, c) => ({ onEnd: await actionsOf(v, w, c, 'seq', P.SEQ_MAX_ACTIONS) }), (o) => o.onEnd.map(a => sayAction(a, 'seq')))],
};
const ONLY = { at: ['goto', 'reach'], size: ['goto', 'reach'], area: ['goto', 'stay'], vehicle: ['vehicle'], models: ['vehicle'], pickup: ['pickup'], seconds: ['reach', 'stay', 'wait'], camera: ['wait'] };
async function stepsOf(v, at, c) {
  if (v.length > P.SEQ_MAX_STEPS) throw new AiError(`${at}: up to ${P.SEQ_MAX_STEPS} steps.`);
  const out = [];
  for (const [i, s] of v.entries()) {
    const w = `${at}, step ${i + 1}`, f = await fieldsOf(STEP, s, w, c);
    for (const [k, l] of Object.entries(ONLY)) if (s[k] !== undefined && s[k] !== null && !l.includes(f.type)) throw new AiError(`${w}: "${k}" is for ${l.join(', ')}, and this one is ${f.type}.`);
    if (f.type === 'goto' && !f.target) throw new AiError(`${w}: goto needs at or area.`);
    if (s.at && s.area) throw new AiError(`${w}: say at or area.`);
    if (f.type === 'reach' && !f.target) throw new AiError(`${w}: reach needs at.`);
    if (f.type === 'stay' && !f.area) throw new AiError(`${w}: stay needs area.`);
    if (f.type === 'pickup' && !f.pickup) throw new AiError(`${w}: pickup needs pickup, one of the project.`);
    if (f.type === 'reach' && f.failTime) throw new AiError(`${w}: the time of a reach is seconds, not fail_time.`);
    if (f.failVehicle && !leaveOk(f)) throw new AiError(`${w}: fail_leave is not for ${f.type}.`);
    out.push(P.makeSeqStep({ text: t(STEP_TEXTS[f.type]), seconds: { reach: 60, wait: 4 }[f.type] ?? 10, ...f }));
  }
  return out;
}
const sayStep = (s) => ({ type: s.type, ...sayFields(Object.fromEntries(Object.entries(STEP).filter(([k]) => k !== 'type')), s, P.makeSeqStep({ type: s.type, target: '', seconds: -1 })) });
const PRIZE = {
  money: ['whole', '', ints('money', 0, 99999999)], weapon: ['any', '', weapon('weapon')], ammo: ['whole', '1 to 9999 (100)', ints('ammo', 1, 9999)], to: ['xy', 'takes them to this place', two(async (v, w, c) => ({ teleport: true, ...await spotOf(c, v, w, 1) }), (o) => (o.teleport ? at3(o) : undefined))],
  rz: ['number', '', two((v) => ({ rot: deg(v) }), (o) => (o.teleport ? o.rot : undefined))], interior: ['whole', '', ints('interior', 0, 255)], world: ['whole', '', ints('world', 0, 2147483647), 'mp'],
};
const command = (k) => two((v, w) => { const s = v.replace(/^\/+/, ''); if (!/^[A-Za-z0-9_]{1,24}$/.test(s)) throw new AiError(`${w}: up to 24 letters, numbers and _, without spaces.`); return { [k]: s }; }, (o) => o[k]);
const SEQ = {
  start: ['any', 'the place of the marker that begins it, [x, y] or [x, y, z]', two(async (v, w, c) => { const q = await fieldsOf({ at: ['xy!', '', two((x) => ({ at: x }))] }, { at: v }, w, c); return { startAt: await spotOf(c, q.at, w) }; }, (o) => at3(o.start)), 'sp'], icon: ['whole', 'on the radar, 5 to 63, the numbers of the map icons (15)', two((v, w) => ({ startIcon: ints('i', 5, 63)(v, w).i }), (o) => o.start.icon), 'sp'],
  cancel_key: ['any', 'the key that cancels it (Backspace)', two((v, w) => ({ cancelKey: key('', 'k')(v, w).k }), (o) => spKeyName(o.cancelKey)), 'sp'], command: ['text', 'what the player writes to begin it, without / (missao)', command('cmd'), 'mp'], cancel_command: ['text', 'and to cancel it (cancelar)', command('cancelCmd'), 'mp'],
  end_text: ['text', 'when it is done', words('endText', 200)], fail_text: ['text', 'when it fails', words('failText', 200)], prize: ['any', `at the end: { "money": 5000, "weapon": "m4", "ammo": 200, "to": [x, y, z], "rz": 90, "interior": 0 }; none`, two(async (v, w, c) => ({ prize: v === 'none' ? {} : { ammo: 100, ...await fieldsOf(PRIZE, { ...v }, w, c) } }), (o) => { const z = sayFields(PRIZE, o.prize, P.makeSequence({}).prize); return Object.keys(z).length ? z : undefined; })],
  steps: ['list', `its steps in order, up to ${P.SEQ_MAX_STEPS}, instead of the ones it has: [{ "type": "goto", "at": [x, y], "text": "Go to the ~y~bank~s~." }, ...]. Ask find_commands for what a step takes`, two(async (v, w, c) => ({ steps: await stepsOf(v, w, c) }), (o) => o.steps.map(sayStep))],
};

// ---------------------------------------------------------------------------------------------- cameras
const HOW = ['cut|move', 'cut: there at once; move: goes there smoothly', put('cut')];
const VIEW = { at: ['xy', 'where the camera is, [x, y, z]; without z, 2 m over the ground', two(async (v, w, c) => ({ pos: await spotOf(c, v, w, 2) }), (o) => at3(o.pos))], look: ['xy', 'the place it looks at, [x, y, z]; without z, 1 m over the ground', two(async (v, w, c) => ({ look: await spotOf(c, v, w, 1) }), (o) => at3(o.look))] };
const SHOT = { ...VIEW, how: HOW };
const KEY = { name: ['text', '', words('name', 60)], ...VIEW, seconds: ['number', 'to get here from the one before, 0.001 to 3600 (3)', secs('time', 0.001, 3600)], hold: ['number', 'it stays here, 0 to 3600 (0)', secs('hold', 0, 3600)], how: HOW };
const camId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sayCamera = (k) => (k.keys ? { name: k.name, path: k.keys.map((q, i) => { const s = sayFields(KEY, q, null); if (!i) for (const x of ['seconds', 'hold', 'how']) delete s[x]; else if (!s.hold) delete s.hold; return s; }), end: k.end } : { name: k.name, ...sayFields(SHOT, k, null) });

// ---------------------------------------------------------------------------------------------- the points of a race
const KIND = ['auto', 'ground', 'water', 'air'];
// The height a point goes to when its kind is chosen, as in the window of the races: on the water; on the ground there; up when it is too low for a ring; a low ring comes down
function kindZ(c, race, o, kind, where) {
  const g = c.land.at(o.x, o.y, o.z + 0.5) || c.land.at(o.x, o.y);
  if (!g) return o.z;
  const base = g.water ?? g.z, up = race.category === 'air' ? 25 : o.size / 2 + 0.5;
  if (kind === 'water') { if (g.water === undefined) throw new AiError(`${where}: there is no water at ${num(o.x)}, ${num(o.y)}.`); return g.water; }
  if (kind === 'ground') { if (g.water !== undefined && g.z < g.water - 0.5) throw new AiError(`${where}: there is only water at ${num(o.x)}, ${num(o.y)}.`); return g.z; }
  if (kind === 'air') return o.z - base < (race.category === 'air' ? AIR_HEIGHT : up) ? base + up : o.z;
  return o.airMode === 'air' && o.z - base <= AIR_HEIGHT ? base : o.z;
}
const raceOf = (c, v, where) => c.p.find(ref(c, v, 'races', where));

Object.assign(COMMANDS, {
  entrance: {
    about: 'makes, changes or takes away an entrance: two markers that take the player into an interior and back. The game has over 100 interiors ready (query_map "interiors": 24/7, weapon shops, clubs, houses...): for "a door into a shop" use one of them, with no room to build',
    get args() { return { name: ['text!', 'up to 8 capital letters, numbers and _: a new name makes it, the name of one there is changes it'], ...hereOf(DOOR), ...removeArg }; },
    async run(c, a) {
      const { name, rename, delete: gone, ...said } = a, was = byName(c.p.doors, name), clean = (v, w) => { if (!/^[A-Z0-9_]{1,8}$/i.test(v)) throw new AiError(`entrance: ${w} has up to 8 letters, numbers and _, without spaces: "SHOP_01".`); return v.toUpperCase(); };
      if (gone) { if (!was) throw new AiError(`entrance: there is no entrance ${JSONS(name)}. ${names(c.p.doors)}`); c.p.doors = c.p.doors.filter(d => d !== was); c.note(`${was.name} taken away`); return []; }
      if (!was && !said.out && !said.in) throw new AiError(`entrance: there is no entrance ${JSONS(name)}. ${names(c.p.doors)} To make it, say out and in.`);
      const to = was ? (rename ? clean(rename, 'rename') : was.name) : clean(rename || name, 'name');
      if (c.p.doors.some(d => d !== was && d.name === to)) throw new AiError(`entrance: there is another one called ${to}.`);
      c.doorWas = was;
      const f = await fieldsOf(DOOR, said, 'entrance', c), mp = { ...was?.mp }, own = {};
      for (const [k, v] of Object.entries(f)) (MP_DOOR.includes(k) ? mp : own)[k] = v;
      if (f.model !== undefined && mp.marker === 'checkpoint') throw new AiError('entrance: model is for a pickup.');
      if (f.labelOut || f.labelIn) mp.label = true;
      if (mp.label && !mp.labelOut && !mp.labelIn) mp.label = false;
      if (said.interior !== undefined) own.interior = said.interior;                                             // (over the one of the room)
      const d = P.makeDoor({ ...(was || { out: null, in: null }), ...own, mp, name: to }), left = ['out', 'in'].filter(s => !P.doorSideSet(d, s));
      c.p.doors = was ? c.p.doors.map(x => (x === was ? d : x)) : [...c.p.doors, d];
      c.note(`${d.name}: ${JSONS(sayDoor(d))}${left.length ? `. Its side "${left[0]}" has no place yet: until then it does not go to the game` : ''}`);
      return [];
    },
  },

  sequence: {
    about: 'makes, changes or takes away a sequence of objectives: a tutorial or a simple mission, in steps (go there, get in the car, get there in time), with actions, failures and a prize',
    get args() { return { name: ['text!', 'a new name makes it, the name of one there is changes it'], ...hereOf(SEQ), ...removeArg }; },
    more: async () => `A step takes: ${sayOf(STEP)}.\n  ${actionsText('seq')}`,
    async run(c, a) {
      const { name, rename, delete: gone, ...said } = a, list = c.p.sequences, was = byName(list, name) || list.find(s => c.draft.names.get(name)?.includes(s.uid));
      if (gone) { if (!was) throw new AiError(`sequence: there is no sequence ${JSONS(name)}. ${names(list)}`); c.p.deleteItems('sequence', [was.uid]); return [was.uid]; }
      if (!was && !said.steps?.length) throw new AiError(`sequence: there is no sequence ${JSONS(name)}. ${names(list)} To make it, say its steps.`);
      const to = words('name', 60)(rename || was?.name || name, 'sequence: name').name;
      if (list.some(s => s !== was && s.name === to)) throw new AiError(`sequence: there is another one called ${JSONS(to)}.`);
      if (!was && isSp() && !said.start) throw new AiError('sequence: say start, the place of the marker that begins it.');
      const { startAt, startIcon, ...f } = await fieldsOf(SEQ, said, 'sequence', c), base = was ? P.copyData(was) : { cmd: freeCmd(list, 'missao'), endText: t('Missão completa!'), failText: t('Missão falhou.') };
      const s = P.makeSequence({ ...base, ...f, name: to || nextSeqName(list, t('Sequência')), start: { ...base.start, ...startAt, ...(startIcon ? { icon: startIcon } : {}) }, uid: was?.uid });
      if (!isSp() && cmdClash([...list.filter(x => x !== was), s]).has(s.uid)) throw new AiError(`sequence: the command /${s.cmd} or /${s.cancelCmd} is already used by ${[s.cmd, s.cancelCmd].some(k => RESERVED_CMDS.has(k.toLowerCase())) ? 'the scripts of the map' : 'another sequence'}. Say another one.`);
      c.note(isSp() ? `it begins at the marker at ${num(s.start.x)}, ${num(s.start.y)}` : `the player begins it with /${s.cmd} and cancels it with /${s.cancelCmd}`);
      if (!was) return c.add([{ ...s, kind: 'sequences', uid: undefined }]);
      c.p.updateItems('sequence', [was.uid], (o) => Object.assign(o, s));
      return [was.uid];
    },
  },

  world_limits: {
    about: 'makes, changes or takes away limits of the world: a rectangle the player cannot leave', only: 'mp',
    args: { name: ['text', 'a new name makes it, the name of one there is changes it'], from: ['xy', 'a corner'], to: ['xy', 'the corner across'], on_spawn: ['yes', 'from when the player spawns; without it, only the action boundsSet of an area puts it (true for a new one)'], ...removeArg },
    async run(c, a) {
      const list = c.p.bounds, was = a.name === undefined ? null : byName(list, a.name);
      if (a.delete) { if (!was) throw new AiError(`world_limits: there is none called ${JSONS(a.name ?? '')}. ${names(list)}`); c.p.deleteItems('world_limits', [was.uid]); return [was.uid]; }
      if (Boolean(a.from) !== Boolean(a.to) || (!was && !a.from)) throw new AiError('world_limits: say from and to, two corners across.');
      const name = words('name', 60)(a.rename ?? was?.name ?? a.name ?? nextAreaName(list, t('Limite')), 'world_limits: name').name;
      if (list.some(b => b !== was && b.name === name)) throw new AiError(`world_limits: there is another one called ${JSONS(name)}.`);
      const f = { name };
      if (a.from) {
        const sx = Math.abs(a.from[0] - a.to[0]), sy = Math.abs(a.from[1] - a.to[1]);
        between(sx, 1, 40000, 'world_limits: its width'); between(sy, 1, 40000, 'world_limits: its height');
        const q = await spotOf(c, [(a.from[0] + a.to[0]) / 2, (a.from[1] + a.to[1]) / 2], 'world_limits').catch(() => ({ x: (a.from[0] + a.to[0]) / 2, y: (a.from[1] + a.to[1]) / 2, z: 0 }));
        Object.assign(f, q, { sx, sy });
      }
      f.onSpawn = a.on_spawn ?? was?.onSpawn ?? true;
      const b = P.makeBound({ ...(was || {}), ...f });
      if (b.onSpawn && list.some(k => k !== was && k.onSpawn)) c.note('another one also begins when the player spawns: only one of them holds at a time');
      if (!was) return c.add([{ ...b, kind: 'bounds', uid: undefined }]);
      c.p.updateItems('world_limits', [was.uid], (o) => Object.assign(o, b, { uid: o.uid }));
      return [was.uid];
    },
  },

  cameras: {
    about: 'makes, changes or takes away a camera of the project: one that stays in a place, or a path the camera goes along (an intro, a tour). The code of each goes with the map, and the actions of areas and sequences use them', only: 'mp',
    args: {
      name: ['text!', 'a new name makes it, the name of one there is changes it'], ...SHOT, path: ['list', '[{ "at": [x, y, z], "look": [x, y, z] }, { "at": ..., "look": ..., "seconds": 4, "hold": 1, "how": "move" }, ...]: a path, 2 views or more, instead of the ones it has. seconds: to get there from the one before; hold: seconds it stays there; name'],
      end: ['behind|keep|loop', 'of a path: back behind the player, stays in the last view, or again and again (behind)'], ...removeArg,
    },
    async run(c, a) {
      const cams = c.p.cameras, all = [...cams.shots, ...cams.paths], was = byName(all, a.name), { name, rename, delete: gone, path, end, ...view } = a;
      const drop = () => { cams.shots = cams.shots.filter(k => k !== was); cams.paths = cams.paths.filter(k => k !== was); };
      if (gone) {
        if (!was) throw new AiError(`cameras: there is no camera ${JSONS(name)}. ${names(all)}`);
        const used = [...c.p.areas.flatMap(o => o.triggers.flatMap(r => r.actions).map(k => [k.cam, o.name])), ...c.p.sequences.flatMap(s => s.steps.flatMap(q => [[q.cam, s.name], ...[...q.onStart, ...q.onEnd].map(k => [k.cam, s.name])]))].filter(e => e[0] === was.id);
        if (used.length) throw new AiError(`cameras: ${[...new Set(used.map(e => JSONS(e[1])))].join(', ')} use${used.length > 1 ? '' : 's'} this camera. Change that first.`);
        drop(); c.note(`${was.name} taken away`);
        return [];
      }
      const to = words('name', 60)(rename || was?.name || name, 'cameras: name').name;
      if (all.some(k => k !== was && k.name === to)) throw new AiError(`cameras: there is another one called ${JSONS(to)}.`);
      if (path && Object.keys(view).length) throw new AiError('cameras: say path, or at and look.');
      if (!was && !path && !(view.at && view.look)) throw new AiError(`cameras: there is no camera ${JSONS(name)}. ${names(all)} To make it, say at and look, or path.`);
      if (was && ((was.keys && Object.keys(view).length) || (!was.keys && (path || end)))) throw new AiError(`cameras: ${JSONS(was.name)} is ${was.keys ? 'a path: change it with path and end' : 'one that stays in a place: change it with at, look and how'}.`);
      if (end && !path && !was) throw new AiError('cameras: end is for a path.');
      let k;
      if (path || was?.keys) {
        const keys = [];
        if (path && (path.length < 2 || path.length > 100)) throw new AiError('cameras: a path has 2 to 100 views.');
        for (const [i, q] of (path || []).entries()) {
          const w = `cameras, view ${i + 1}`, f = await fieldsOf(KEY, q, w, c);
          if (!f.pos || !f.look) throw new AiError(`${w}: say at and look.`);
          if (!i && (f.time || f.hold)) throw new AiError(`${w}: the path begins here: no seconds and no hold.`);
          keys.push({ name: i ? t('Câmera {0}', i) : t('Início'), time: i ? 3000 : 0, hold: 0, cut: i ? 'move' : 'cut', ...f });
        }
        k = { ...(was || { id: camId('p'), end: 'behind' }), name: to, ...(path ? { keys } : {}), ...(end ? { end } : {}) };
        if (was) cams.paths = cams.paths.map(x => (x === was ? k : x)); else cams.paths = [...cams.paths, k];
      } else {
        k = { ...(was || { id: camId('c'), cut: 'cut' }), name: to, ...await fieldsOf(SHOT, view, 'cameras', c) };
        if (was) cams.shots = cams.shots.map(x => (x === was ? k : x)); else cams.shots = [...cams.shots, k];
      }
      c.p.cameras = P.normalizeCameras(cams);
      c.note(`${JSONS(sayCamera(k))}. editor_action look_camera shows what it sees`);
      return [];
    },
  },

  race_points: {
    about: 'changes the points of a race: adds, moves, takes away, puts in another order, or makes them again. describe gives their numbers (0 is the start)',
    args: {
      race: ['text!', 'its name or id'], add: ['any', 'new points in these places: [x, y], or [[x, y], ...]'], after: ['whole', 'add: after the point of this number (at the end)'], auto: ['yes', 'add, again: makes the points between the places by itself (false in add, true in again)'],
      again: ['points', 'makes the whole race again through these places'], remove: ['any', 'the numbers of points to take away, [3, 4]'], order: ['any', 'the numbers of all the points in the order they go, [0, 2, 1, 3]'],
      points: ['any', 'the numbers of the points that change, [2], or "all"'], at: ['xy', 'points: the new place of one'], size: ['number', 'points: 1 to 100 m', nums('size', 1, 100)], kind: [KIND.join('|'), 'points: what it stands on; air: a ring (auto)'],
    },
    async run(c, a) {
      const race = raceOf(c, a.race, 'race_points: race'), list = racePoints(c.p.checkpoints, race), ways = ['add', 'again', 'remove', 'order', 'points'].filter(k => a[k] !== undefined && a[k] !== null);
      if (ways.length !== 1) throw new AiError('race_points: say one of add, again, remove, order or points.');
      if (a.add) a.add = fitArg('area', a.add.length && !Array.isArray(a.add[0]) && typeof a.add !== 'string' ? [a.add] : a.add);
      if (a.add && !(Array.isArray(a.add) && a.add.every(q => Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite)))) throw new AiError('race_points: add is [x, y], or a list of them.');
      const numbers = (v, what) => { const l = [].concat(asJson(v, `race_points: ${what}`)).map(Number); const no = l.find(i => !Number.isInteger(i) || i < 0 || i >= list.length); if (no !== undefined) throw new AiError(`race_points: ${what}: this race has the points 0 to ${list.length - 1}.`); if (new Set(l).size !== l.length) throw new AiError(`race_points: ${what}: a number is there twice.`); return l; };
      // the points in their new order: the ones in `gone` leave, the new ones come in, and all of them are numbered again
      const put = (now, fresh = [], gone = []) => {
        const least = race.mode === 'circuit' ? 3 : 2, old = new Set(gone.map(o => o.uid));
        if (now.length < least) throw new AiError(`race_points: this race needs ${least} points or more. To take all of it away: delete.`);
        c.p.transact('race_points', list.map(o => o.uid), () => {
          if (old.size) c.p.checkpoints = c.p.checkpoints.filter(o => !old.has(o.uid));
          c.p.checkpoints.push(...fresh);
          now.forEach((o, i) => { (c.p.find(o.uid) || o).routeIdx = i; });
          return fresh.map(o => o.uid);
        });
        c.note(`${race.name} has now ${now.length} points`);
        return [...old, ...now.map(o => o.uid)];
      };
      if (a.add || a.again) {
        const at = a.add ? a.after ?? list.length - 1 : -1;
        if (a.add) numbers(at, 'after');
        const from = a.add && a.auto && list[at] ? [[list[at].x, list[at].y, list[at].z]] : [], places = [...from, ...(a.add || a.again)];
        if (a.again && places.length < 2) throw new AiError('race_points: again needs 2 places or more.');
        const way = await wayOf(c, a.add ? { ...race, mode: 'sprint' } : race, places, a.auto ?? Boolean(a.again), 'race_points');
        if (way.length + (a.add ? list.length : 0) > 500) throw new AiError(`race_points: that would be ${way.length} points. Use a bigger gap (change).`);
        const fresh = await makePoints(c, race, way.slice(from.length));
        return a.again ? put(fresh, fresh, list) : put([...list.slice(0, at + 1), ...fresh, ...list.slice(at + 1)], fresh);
      }
      if (a.remove !== undefined) { const out = numbers(a.remove, 'remove').map(i => list[i]); return put(list.filter(o => !out.includes(o)), [], out); }
      if (a.order !== undefined) { const l = numbers(a.order, 'order'); if (l.length !== list.length) throw new AiError(`race_points: order has the numbers of all the ${list.length} points.`); return put(l.map(i => list[i])); }
      const those = (a.points === 'all' ? list : numbers(a.points, 'points').map(i => list[i]));
      if (a.at && those.length !== 1) throw new AiError('race_points: at is for one point.');
      if (!a.at && a.size === undefined && !a.kind) throw new AiError('race_points: say at, size or kind.');
      between(a.size, 1, 100, 'race_points: size');
      if (a.kind === 'ground' && race.category === 'sea') throw new AiError('race_points: a race on the water has no points on the ground.');
      const [moved] = a.at ? await wayOf(c, race, [a.at], false, 'race_points') : [];
      await c.land.load(those.map(o => [moved?.x ?? o.x, moved?.y ?? o.y]), 1, c.job);
      const next = new Map(those.map((o) => { const n = { ...o, ...(moved ? { x: round(moved.x, 2), y: round(moved.y, 2), z: round(moved.z, 2) } : {}), ...(a.size ? { size: a.size } : {}) }; if (a.kind) { n.z = round(kindZ(c, race, n, a.kind, 'race_points'), 2); n.airMode = a.kind; } return [o.uid, n]; }));
      c.p.updateItems('race_points', [...next.keys()], (o) => { const n = next.get(o.uid); Object.assign(o, { x: n.x, y: n.y, z: n.z, size: n.size, airMode: n.airMode }); });
      return [...next.keys()];
    },
  },
});

// ---------------------------------------------------------------------------------------------- the look-ups
const keyText = (g) => (isSp() ? { key: spKeyName(g.spKey) } : { key: g.key, ...(g.trigger === 'key' ? { car_key: g.carKey } : {}) });
const sayGate = (o) => { const g = o.gate; return { to: [round(g.ox, 2), round(g.oy, 2), round(g.oz, 2)], turned_to: [g.orx, g.ory, g.orz].map(v => round(v, 2)), by: g.trigger, ...keyText(g), range: g.range, seconds: g.time / 1000, stay: g.closeDelay / 1000, sound: g.sound }; };
const sayRoute = (o) => { const m = o.move, l = routeStops(o, modeNow()); return { stops: l.slice(1).map(s => ({ at: at3(s), rx: round(s.rx, 2), ry: round(s.ry, 2), rz: round(s.rz, 2), speed: s.speed, turn: s.turn, wait: (s.wait || 0) / 1000 })), first: { speed: l[0].speed, turn: l[0].turn, wait: (l[0].wait || 0) / 1000 }, repeat: m.repeat, start: m.start, ...(m.group ? { group: true } : {}) }; };
function raceText(p, r) {
  const l = racePoints(p.checkpoints, r);
  return `  points: ${l.map((o, i) => `${i} ${pointKind(o, r)} [${at3(o).join(', ')}] size ${num(o.size)}`).join('; ') || 'none'}`;
}
const boundText = (b) => ({ name: b.name, from: [round(b.x - b.sx / 2, 2), round(b.y - b.sy / 2, 2)], to: [round(b.x + b.sx / 2, 2), round(b.y + b.sy / 2, 2)], on_spawn: b.onSpawn });
function itemText(seenIn, uid) {
  const p = holderOf(seenIn, uid), kind = p.kindOf(uid), o = p.find(uid), out = [itemLine(p, uid) + (p === seenIn ? '' : ` (${ofProject(otherOf(seenIn, uid))})`)];
  if (kind === 'sequences') out.push('  sequence ' + JSONS({ name: o.name, ...sayFields(SEQ, o, null) }));
  else if (kind === 'textDraws') out.push('  add_textdraws ' + JSONS(sayTd(o)));
  else if (kind === 'bounds') out.push('  world_limits ' + JSONS(boundText(o)));
  else { const f = sayItem(p, uid); if (f && Object.keys(f).length) out.push('  ' + JSONS(f)); }
  if (kind === 'races') out.push(raceText(p, o));
  if (o.npc) out.push('  npc ' + JSONS(sayNpc(o.npc)));
  if (kind === 'objects') {
    if (isGate(o)) out.push('  gate ' + JSONS(sayGate(o)));
    else if (isRoute(o) || o.move) out.push('  move_along ' + JSONS(sayRoute(o)));
    if (o.materials?.length) out.push('  paint ' + JSONS(o.materials.map(m => (m.kind === 'text' ? { slot: m.index, text: m.text, font: m.font, font_size: m.fontSize, text_color: m.fontColor, back_color: m.backColor } : { slot: m.index, model: m.model, txd: m.txd, texture: m.texture, color: m.color }))));
  }
  return out.join('\n');
}
const LISTS = { races: 'races', areas: 'areas', sequences: 'sequences', limits: 'bounds', vehicles: 'vehicles', people: 'actors', pickups: 'pickups', texts: 'labels', checkpoints: 'checkpoints', icons: 'mapIcons', gang_zones: 'gangZones', textdraws: 'textDraws' };
const NOT_THERE = ['sequences', 'gang_zones', 'textdraws'];      // (what a project beside the open one does not show on the map)
const ONLY_MP = ['cameras', 'npcs', 'limits', 'texts', 'gang_zones', 'textdraws'];
const whatHere = () => ['entrances', 'cameras', 'npcs', 'gates', 'movers', ...Object.keys(LISTS)].filter(k => !isSp() || !ONLY_MP.includes(k));

Object.assign(ACTIONS, {
  describe: {
    about: 'says all that a thing has (the triggers of an area, the steps of a sequence, the way of a NPC, the points of a race, a gate, an entrance, a camera), in the words of the command that changes it', look: true,
    get args() { return { items: ['any', 'ids, a name given with "as", "selected" or "draft"'], what: [whatHere().join('|'), 'or all of a kind'], name: ['text', 'with what: only the ones with this in the name'], limit: ['whole', '(20, up to 100)'] }; },
    run(a) {
      const p = seen(), most = between(a.limit ?? 20, 1, 100, 'describe: limit'), want = a.name?.toLowerCase(), like = (o) => !want || [o.name, o.npc?.name, o.comment, o.tdv ? `${o.text} ${o.group}` : ''].join(' ').toLowerCase().includes(want);
      if (a.what === 'entrances' || a.what === 'cameras') {
        const l = (a.what === 'entrances' ? p.doors : [...p.cameras.shots, ...p.cameras.paths]).filter(like);
        return l.length ? `${l.length} ${a.what}:\n` + l.slice(0, most).map(o => `${a.what === 'entrances' ? 'entrance ' + JSONS(sayDoor(o)) : 'cameras ' + JSONS(sayCamera(o))}`).join('\n') : `There are no ${a.what}${want ? ` with ${quoted(a.name)} in the name` : ''}.`;
      }
      let uids, aside = [];
      const all = [p, ...(NOT_THERE.includes(a.what) ? [] : others(p).map(e => e.project))], kindOf = (u) => holderOf(p, u)?.kindOf(u);
      if (a.what) uids = all.flatMap(q => (a.what === 'npcs' ? q.actors.filter(o => o.npc) : a.what === 'gates' ? q.objects.filter(isGate) : a.what === 'movers' ? q.objects.filter(o => o.move && !isGate(o)) : q[LISTS[a.what]])).filter(like).map(o => o.uid);
      else {
        if (a.items === undefined) throw new AiError(`describe: say items, or what: ${whatHere().join(', ')}.`);
        const d = draftNow(), v = asJson(a.items, 'describe: items');
        // (an entrance and a camera are no items of the map: they are told by their id or their name)
        const own = (l) => l.filter(o => [].concat(v).some(u => u === o.uid || u === o.name));
        aside = [...own(p.doors || []).map(o => 'entrance ' + JSONS(sayDoor(o))), ...own([...p.cameras?.shots || [], ...p.cameras?.paths || []]).map(o => 'cameras ' + JSONS(sayCamera(o)))];
        uids = [].concat(v).flatMap(u => (u === 'selected' ? app.editor.selection : u === 'draft' ? [...(d?.rows().values() || [])].filter(r => r.after.data).map(r => r.uid) : d?.names.get(u) || (kindOf(u) ? [u] : all.flatMap(q => Object.values(LISTS).flatMap(k => q[k])).filter(o => o.name === u).map(o => o.uid)))).filter(kindOf);
        // (a race stands for its points)
        const races = new Set(uids.filter(u => kindOf(u) === 'races'));
        uids = [...new Set(uids)].filter(u => !races.has(holderOf(p, u).find(u).route));
      }
      if (aside.length && !uids.length) return aside.slice(0, most).join('\n');
      return uids.length ? (aside.length ? aside.slice(0, most).join('\n') + '\n' : '') + `${uids.length} item${uids.length > 1 ? 's' : ''}${uids.length > most ? `, the first ${most}` : ''}:\n` + uids.slice(0, most).map(u => itemText(p, u)).join('\n') : 'There is nothing like that in the project or in the draft.';
    },
  },
  look_camera: {
    about: 'a picture of what a camera of the project sees, or each view of a camera path', only: 'mp', look: true, args: { name: ['text!', ''], view: ['whole', 'of a path: only this view, 1 is the first (the first 4)'] },
    async run(a, job) {
      const { shots, paths } = seen().cameras, k = byName([...shots, ...paths], a.name);
      if (!k) throw new AiError(`look_camera: there is no camera ${JSONS(a.name)}. ${names([...shots, ...paths])}`);
      if (k.keys && a.view !== undefined && !k.keys[a.view - 1]) throw new AiError(`look_camera: this path has the views 1 to ${k.keys.length}.`);
      const text = [], images = [], at = (o) => [o.x, o.y, o.z];
      for (const [i, q] of (k.keys ? (a.view ? [k.keys[a.view - 1]] : k.keys.slice(0, 4)) : [k]).entries()) {
        const got = await takeLook({ eye: at(q.pos), at: at(q.look) }, job);
        text.push(`${k.keys ? `View ${a.view || i + 1}: ` : ''}${got.text}`); images.push(...got.images);
      }
      return { text: text.join('\n'), images };
    },
  },
  vehicle_parts: {
    about: 'lists the tuning parts, the paintjobs and the colors a vehicle takes, for add_vehicles and change', look: true, args: { model: ['any!', 'its number or its name'] },
    run(a) {
      const id = vehicleOf(a.model, 'vehicle_parts'), of = {}, jobs = getCompatiblePaintjobs(id);
      for (const [k, v] of Object.entries(VEHICLE_COMPONENTS)) if (isModValidForVehicle(+k, id)) (of[v.type] ||= []).push(`${k} ${t(v.name)}`);
      return `${vehicleName(id)} (${id}). Paintjobs: ${jobs.length ? jobs.join(', ') : 'none'}. Colors to choose: ${isVehicleValidForColor(id) ? 'yes' : 'no'}.\n${Object.keys(of).length ? 'Parts, one of each kind:\n' + Object.entries(of).map(([k, l]) => `${t(COMPONENT_TYPES[k])}: ${l.join(', ')}`).join('\n') : 'It takes no tuning parts.'}`;
    },
  },
});
