// SPDX-License-Identifier: MPL-2.0
// What is not an object of the map, and what an object does, for the AI: vehicles, people, pickups, texts, checkpoints, icons, zones, areas, races, water; the
// look of an object, gates, movements, attachments and the sets the user saved. Each thing goes through the same maker the panels of the editor use, which
// holds it to what the game takes. How each field is said is in fields.js, and the actions of the areas and of the pickups in acts.js.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import * as P from '../editor/project.js';
import { areaAroundBoxes, areaCrosses, areaFromDoor, areaFromGangZone, areaFromRace, nextAreaColor, nextAreaName, reshape, templatesFor, templateTriggers } from '../editor/areas.js';
import { GATE_DEFAULTS, GATE_MP_KEYS, newGate, normalizeGate, readSpKey, setGateKey, setGateTrigger } from '../editor/gates.js';
import { MAX_STOPS, normalizeRoute, offsetsFrom, placeFrom, REPEATS, toRoute } from '../editor/moveRoute.js';
import { ROUTE_TEMPLATES, routeTemplate } from '../editor/routeTemplates.js';
import { isNoneTexture, keepsTexture, normalizeMaterial, FONTS, SIZE_BY_NAME } from '../editor/materials.js';
import { racePath } from '../editor/raceAuto.js';
import { nearestStreet } from '../editor/npcRoute.js';
import { NPC_HEALTH_MAX } from '../formats/cleo.js';
import { AIR_HEIGHT, racePoints } from '../world/checkpoints.js';
import { MAP_ICONS } from '../world/mapicons.js';
import { NPC_WEAPONS, WEAPONS } from '../world/spWeapons.js';
import { getCompatiblePaintjobs, isModValidForVehicle, isVehicleValidForColor, VEHICLE_COMPONENTS } from '../world/vehicleMods.js';
import { boatFloat, isBoat, raceVehicles, vehicleName } from '../world/vehicleNames.js';
import { listPrefabs, prefabItems } from '../ui/prefabs.js';
import { AiError, rest, until } from './link.js';
import { boxOf, boxOfItems, checkArgs, COMMANDS, fitArg, loadItems, loadModels, MOST_ROWS, whereOf } from './commands.js';
import { mustBeFree } from './draft.js';
import { actionOf, actionsText, menuOf, sayAction, sayMenu, sayTrigger, TRIGGER, triggersOf } from './acts.js';
import { anim, ARGB, asJson, between, CAR_COLOR, carColor, color, colorA, fieldsOf, hereOf, intList, ints, isSp as sp, many, modeNow, nums, put, ref, round, sayFields, sayOf, spot, two, vehicle, weapon, words } from './fields.js';
import { matrixOf } from './land.js';
import { num, quoted } from './query.js';
import { along, streetNear } from './street.js';
import { blockAround, streetPieces } from '../editor/npcRoute.js';
import { pathOf } from './guide.js';
import { FILE_ABOUT, nameOf, userFiles } from './files.js';
import { ART_FONTS, drawArt } from '../ui/radarDrawing.js';
import { MAX_GANG_ZONES } from '../world/zoneArt.js';
import { pictureAsTexture } from './held.js';
import { customName } from '../editor/ownModels.js';

export { ARGB };
const PED_UP = 1, MARK_UP = 0.98;                 // m over the ground: a person, a pickup and a 3D text (as the editor puts them)

// Objects and vehicles as triangles seen from above: { tris: [x, y, ...], box }
function trisOf(items) {
  const tris = [], box = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity }, v = new THREE.Vector3(), m = new THREE.Matrix4();
  for (const o of items) {
    const top = app.models.ready.get(o.model), at = matrixOf(o);
    top?.updateMatrixWorld(true);
    top?.traverse((q) => {
      const pos = q.isMesh && q.visible && !q.userData.noPick && q.geometry?.attributes.position, idx = q.geometry?.index;
      if (!pos) return;
      m.multiplyMatrices(at, q.matrixWorld);
      for (let k = 0, n = idx ? idx.count : pos.count; k < n - n % 3; k++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(k) : k).applyMatrix4(m);
        tris.push(v.x, v.y);
        box.minx = Math.min(box.minx, v.x); box.maxx = Math.max(box.maxx, v.x); box.miny = Math.min(box.miny, v.y); box.maxy = Math.max(box.maxy, v.y);
      }
    });
  }
  return { tris, box };
}

// ---------------------------------------------------------------------------------------------- what things have
const RZ = ['number', 'the way it faces, 0 north, 90 west', two((v) => ({ rz: ((v % 360) + 360) % 360 }), (o) => o.rz || undefined)];
const NOTE = ['text', 'a note, only seen in the editor and in the code', put('comment')];
const WORLD = ['whole', 'its virtual world (-1: all)', ints('world', -1, 2147483647), 'mp'];
const INSIDE = ['any', 'only who is in these areas sees it: their names, or none (it needs the Streamer)', many('areas', 'areas'), 'mp'];
const ACTS = ['any', 'what it does to who takes it or enters it: { "type": "money", "amount": 500 }, or none', two(async (v, w, c) => ({ action: v === 'none' ? null : await actionOf(v, w, c, 'item') }), (o) => (o.action && o.action.type !== 'none' ? sayAction(o.action, 'item') : undefined)), 'sp'];
const MENU = ['any', 'or a menu of the game: { "title": "Shop", "options": [{ "label": "Armour", "type": "armour", "price": 200 }] }, or none', two(async (v, w, c) => ({ menu: await menuOf(v, w, c) }), (o) => sayMenu(o.menu)), 'sp'];
const paint1 = (k) => two((v, w) => ({ [k]: carColor(v, w) }), (o) => o[k]);

// For each kind: make: its maker; up: how high it stands over the ground; spec: what it takes besides its place, { name: [type, about, its two ways (fields.js), 'sp' | 'mp'
// (the mode it is only in)] }; from(o, was, where, c): what the item begins as, when it is not a new one or the one it was; check(it, o, where, c): what the parts
// have to do with each other, with the item already in its place
const KINDS = {
  vehicles: {
    make: P.makeVehicle, word: 'vehicle', spec: {
      model: ['any', 'its number, 400 to 611, or its name: "Infernus"', vehicle('model')], rz: RZ, color1: ['any', `${CAR_COLOR} (0 to 255, Singleplayer 126); -1: by chance`, paint1('color1')], color2: ['any', 'the same, of its second part', paint1('color2')],
      paintjob: ['whole', '0 to 2, in the few vehicles that have them (editor_action vehicle_parts); -1: none', ints('paintjob', -1, 2)], parts: ['any', 'tuning: the numbers of the parts, [1010, 1074], as vehicle_parts gives them; [] for none', intList('components', 1000, 1193, 16)],
      respawn: ['whole', 'seconds without use until it goes back to its place (-1: never)', ints('respawn', -1, 86400), 'mp'], respawn_after: ['whole', 'seconds until it is back after being destroyed, 1 to 3600 (30)', ints('spRespawn', 1, 3600), 'sp'],
      indestructible: ['yes', '', put('indestructible'), 'sp'], player_only: ['yes', 'the people of the map do not get in', put('npcLock'), 'sp'], comment: NOTE,
    },
    check(it, o, where) {
      if (!it.model) throw new AiError(`${where}: say its model.`);
      const name = `${vehicleName(it.model)} (${it.model})`, jobs = getCompatiblePaintjobs(it.model), bad = (it.components || []).filter(k => !isModValidForVehicle(k, it.model)), type = (k) => VEHICLE_COMPONENTS[k]?.type;
      if (o.paintjob >= 0 && !jobs.includes(o.paintjob)) throw new AiError(`${where}: the ${name} has ${jobs.length ? `the paintjobs ${jobs.join(', ')}` : 'no paintjob'}.`);
      if (o.parts !== undefined && bad.length) throw new AiError(`${where}: the ${name} does not take the parts ${bad.join(', ')}. See them with editor_action vehicle_parts.`);
      if (o.model !== undefined) { if (bad.length) it.components = it.components.filter(k => !bad.includes(k)); if (!jobs.includes(it.paintjob)) it.paintjob = -1; }        // (what the new model cannot have goes)
      // one part of each type, the last one said, as in the game
      it.components = (it.components || []).filter((k, i, l) => !l.slice(i + 1).some(x => type(x) === type(k)));
      if ((o.color1 !== undefined || o.color2 !== undefined) && !isVehicleValidForColor(it.model)) throw new AiError(`${where}: the ${name} has no colors to choose.`);
    },
  },
  actors: {
    make: P.makeActor, word: 'person', spec: {
      skin: ['whole', '0 to 311', ints('skin', 0, 311)], rz: RZ, anim: ['any', '"LIBRARY/name", as "PED/IDLE_chat"; { lib, name, loop, freeze, lock_x, lock_y, delta, seconds } for more; none', anim('anim')],
      invulnerable: ['yes', '(true)', put('invulnerable')], health: ['whole', `when not invulnerable: Multiplayer 0 to 1000, Singleplayer 1 to ${NPC_HEALTH_MAX} (100)`, two((v, w) => ints('health', sp() ? 1 : 0, sp() ? NPC_HEALTH_MAX : 1000)(v, w), (o) => o.health)],
      weapon: ['any', 'number or name: "ak47", "bat", none (with one there is no anim)', weapon('weapon', NPC_WEAPONS.map(w => w.id)), 'sp'], ammo: ['any', '1 to 9999, or "infinite"; without it left, the weapon goes (infinite)', two((v, w) => (v === 'infinite' ? { ammoInfinite: true } : { ammoInfinite: false, ...ints('ammo', 1, 9999)(v, w) }), (o) => (o.ammoInfinite === false ? o.ammo : undefined)), 'sp'],
      role: ['neutral|guard|enemy', 'neutral: only stands there; guard: defends the player; enemy: attacks them (neutral)', put('role'), 'sp'], follow: ['yes', 'a guard goes with the player, an enemy goes after them', put('follow'), 'sp'],
      run: ['fast|normal', 'how they run to the player (fast)', two((v) => ({ runFast: v === 'fast' }), (o) => (o.runFast === false ? 'normal' : 'fast')), 'sp'], speed: ['whole', 'percent, 100 to 200 (100)', ints('speedPct', 100, 200), 'sp'],
      respawn: ['whole', 'when not invulnerable: seconds until they are back after dying, 0 to 36000 (0: they stay dead)', ints('respawn', 0, 36000), 'sp'], world: WORLD, only_inside: INSIDE, comment: NOTE,
    },
    check(it, o, where) {
      if (it.npc && (o.anim !== undefined || o.only_inside !== undefined)) throw new AiError(`${where}: this person is a NPC of the open.mp, without anim and only_inside. What it does is in the command npc.`);
      const gun = it.weapon && !WEAPONS.find(w => w.id === it.weapon)?.melee;
      if (it.weapon && o.anim !== undefined && o.anim !== 'none') throw new AiError(`${where}: with a weapon in the hand there is no anim. Say one of them.`);
      if (it.weapon) it.anim = null;
      if (o.ammo !== undefined && !gun) throw new AiError(`${where}: ammo is for a weapon that shoots.`);
      if ((it.role || 'neutral') === 'neutral') { if (o.follow || o.speed || o.run) throw new AiError(`${where}: follow, run and speed are for a guard or an enemy: say role too.`); it.follow = false; }
      if (it.invulnerable !== false && (o.health !== undefined || o.respawn)) { if (o.invulnerable) throw new AiError(`${where}: who is invulnerable has no health and never dies.`); it.invulnerable = false; }
    },
    // (guards and enemies lower how many people a mod takes: the game crashes over it)
    all(p) { if (!sp()) return; const roles = p.actors.map(P.npcRole), most = P.npcLimit(roles); if (roles.length > most) throw new AiError(`The game takes up to ${most} people in the mod with these roles (enemies ${P.NPC_LIMIT_ENEMIES}, guards ${P.NPC_LIMIT_GUARDS}, neutral ${P.NPC_LIMIT_NEUTRAL}), and there would be ${roles.length}.`); },
  },
  pickups: {
    make: P.makePickup, word: 'pickup', up: MARK_UP, spec: {
      model: ['whole', '1240 heart (health), 1242 armour, 1274 money, 1239 information, 1273 house, 1272 blue house, 1277 disk, 1318 arrow, or a weapon', put('model')],
      type: ['whole', 'as in CreatePickup: 1 always there, 2 comes back after 30 s, 3 once, 14 taken in a vehicle, 19 only seen (1)', ints('type', 0, 23), 'mp'], action: ACTS, menu: MENU, world: WORLD, only_inside: INSIDE, comment: NOTE,
    },
  },
  labels: {
    make: P.makeLabel, word: '3D text', only: 'mp', up: MARK_UP, spec: {
      text: ['text', 'up to 1024 letters; it may have {RRGGBB} colors and new lines', two((v, w) => { if (v.replace(/\{[0-9a-f]{6}\}/gi, '').length > 1024) throw new AiError(`${w} has up to 1024 letters.`); return { text: v }; }, (o) => o.text)], color: ['text', '"#rrggbb" (white)', colorA('color')], seen: ['number', 'meters it is seen from, 1 to 500 (40)', nums('drawDist', 1, 500)],
      size: ['number', 'its size in the picture of the editor, 0.2 to 3 (1); the game always draws it the same', nums('scale', 0.2, 3)], through_walls: ['yes', '(true)', two((v) => ({ testLOS: v ? 0 : 1 }), (o) => !o.testLOS)], world: ['whole', 'its virtual world (0)', ints('world', -1, 2147483647)], only_inside: INSIDE, comment: NOTE,
    },
  },
  checkpoints: {
    make: P.makeCheckpoint, word: 'checkpoint', spec: {
      size: ['number', 'meters, 1 to 100 (4)', nums('size', 1, 100)], race: ['arrow|finish|plain|air|air_finish|none', 'a race checkpoint: with an arrow, the flag of the finish, without arrow, a ring in the air, the last ring; none: a normal one (for a whole race: add_race)', two((v) => (v === 'none' ? { isRace: false, cpKind: 'normal' } : { isRace: true, cpKind: 'race', type: RACE_CP.indexOf(v) }), (o) => (o.isRace ? RACE_CP[o.type] : undefined)), 'mp'],
      next: ['xy', 'where the arrow of a race checkpoint points, [x, y, z]', spot(['nextx', 'nexty', 'nextz']), 'mp'], action: ACTS, menu: MENU, on_radar: ['yes', 'its icon on the radar', put('radarIcon'), 'sp'], world: WORLD, only_inside: INSIDE, comment: NOTE,
    },
    check(it, o, where) { if (it.route && Object.keys(o).some(k => !['size', 'comment'].includes(k))) throw new AiError(`${where}: this is a point of a race: here only its size and comment change. The rest is in the command race_points.`); if (o.next && !it.isRace) throw new AiError(`${where}: next is for a race checkpoint: say race too.`); },
  },
  mapIcons: {
    make: P.makeMapIcon, word: 'map icon', spec: {
      icon: ['whole', `the numbers of the game: 0 a square of the color, ${MAP_ICONS.filter(i => i.id && !i.warn).map(i => `${i.id} ${i.en}`).join(', ')}. For a shop with no icon of its own: 52`, ints('type', 0, 63)],
      color: ['text', '"#rrggbb", for icon 0', colorA('color')], style: ['whole', '0 near only, 1 always at the border of the radar, 2 and 3 the same with a checkpoint (0)', ints('style', 0, 3), 'mp'], seen: ['number', 'meters from where it shows, 10 or more (200)', nums('streamDist', 10, 20000), 'mp'], name: ['text', '', words('name', 60)], world: WORLD, only_inside: INSIDE, comment: NOTE,
    },
    check(it) { delete it.markertype; },
  },
  areas: {
    make: P.makeArea, word: 'area', spec: {
      name: ['text', 'up to 60 letters', words('name', 60)], shape: [P.AREA_SHAPES.join('|'), 'circle, rectangle and polygon go from the ground to the sky (cuboid)', put('shape')], radius: ['number', 'circle, cylinder, sphere (10)', two(nums('r', 0.5, 20000), (o) => (['circle', 'cylinder', 'sphere'].includes(o.shape) ? o.r : undefined))], size: ['xy', '[x, y] of a rectangle or cuboid, meters (20, 20)', two((v, w) => ({ sx: between(v[0], 0.5, 40000, w), sy: between(v[1], 0.5, 40000, w) }), (o) => (['rectangle', 'cuboid'].includes(o.shape) ? [o.sx, o.sy] : undefined))],
      height: ['any', 'meters: cylinder, cuboid (10); a polygon with it has a floor and a ceiling, "none" takes them away', two((v, w) => (v === 'none' ? { limited: false } : { h: between(v, 0.1, 10000, w), limited: true }), (o) => (['cylinder', 'cuboid'].includes(o.shape) || o.limited ? o.h : undefined))], points: ['area', 'the corners of a polygon, on the map', two((v) => ({ corners: v, shape: 'polygon' }), (o) => (o.shape === 'polygon' ? o.points.map(([x, y]) => [round(o.x + x, 2), round(o.y + y, 2)]) : undefined))],
      rz: ['number', 'its turn', two((v) => ({ rz: ((v % 360) + 360) % 360 }), (o) => o.rz || undefined)], color: ['text', '"#rrggbb"', color('color')], template: ['any', () => `ready: ${templatesFor(modeNow()).map(x => `${x.id} (${x.name})`).join(', ')}. It fills name, color and triggers`],
      triggers: ['any', '[{ "when": "enter", "actions": [{ "type": "message", "text": "Hi" }], "once": true }], up to 16', two(async (v, w, c) => ({ triggers: await triggersOf(v, w, c) }), (o) => o.triggers.map(sayTrigger))],
      around: ['any', 'wraps this: items (their ids or name), or the name of an entrance, a race or a gang zone; then no at, shape or size'], margin: ['number', 'around: meters more (1; a race 15)'],
      follows: ['text', 'the object or vehicle it goes with, or none', two((v, w, c) => ({ attach: v === 'none' ? null : { to: ref(c, v, ['objects', 'vehicles'], w) } }), (o) => o.attach?.to), 'mp'], priority: ['whole', 'which one counts first where areas meet, -1000 to 1000 (0)', ints('priority', -1000, 1000), 'mp'],
      worlds: ['any', 'only in these virtual worlds: [0, 5]', intList('worlds', -1, 2147483647), 'mp'], interiors: ['any', 'only in these interiors', intList('interiors', -1, 255), 'mp'], players: ['any', 'only for these ids of players', intList('players', 0, 999), 'mp'], spectators: ['yes', 'also counts who watches (true)', put('spectate'), 'mp'], comment: NOTE,
    },
    async from(o, was, where, c) {
      let base = was;
      if (o.template !== undefined) {
        const list = templatesFor(modeNow()), k = list.find(x => x.id === o.template);
        if (!k) throw new AiError(`${where}: template is one of ${list.map(x => x.id).join(', ')}.`);
        base = { ...(was || {}), color: k.color, triggers: templateTriggers(k, modeNow(), t), ...(was && was.name.replace(/ \d+$/, '') !== t('Área') ? {} : { name: c.p.areas.some(a => a.name === t(k.name)) ? nextAreaName(c.p.areas, t(k.name)) : t(k.name) }) };
      }
      if (!was) base = { name: nextAreaName(c.p.areas, t('Área')), color: nextAreaColor(c.p.areas), ...base };
      if (o.around !== undefined) {
        const got = await wrap(o.around, o.margin, where, c);
        return { ...base, ...(o.shape && o.shape !== got.shape ? shapeOf(reshape(P.makeArea(got), o.shape)) : got), name: o.template === undefined && !was ? got.name || base.name : base.name };
      }
      if (o.margin !== undefined) throw new AiError(`${where}: margin goes with around.`);
      return was && o.shape && o.shape !== was.shape ? reshape(base, o.shape) : base;
    },
    check(it, o, where, c) {
      const shape = it.shape || 'cuboid', only = { radius: ['circle', 'cylinder', 'sphere'], size: ['rectangle', 'cuboid'], height: ['cylinder', 'cuboid', 'polygon'], points: ['polygon'], rz: ['rectangle', 'cuboid', 'polygon'] };
      for (const [k, l] of Object.entries(only)) if (o[k] !== undefined && !l.includes(shape)) throw new AiError(`${where}: "${k}" is for ${l.join(', ')}, and this one is a ${shape}.`);
      if (shape === 'polygon' && !it.points) throw new AiError(`${where}: say the points of the polygon.`);
      if (areaCrosses({ ...it, shape })) throw new AiError(`${where}: the sides of this polygon cross. Give its corners in order around it.`);
      if (it.attach) it.attach = { to: it.attach.to, ...offsetsFrom(c.p.find(it.attach.to), { rx: 0, ry: 0, rz: 0, ...it }) };
    },
  },
  gangZones: {
    make: P.makeGangZone, word: 'gang zone', only: 'mp', flat: true, spec: {
      name: ['text', '', words('name', 60)], from: ['xy', 'a corner', two((v) => ({ minx: v[0], miny: v[1] }), (o) => [o.minx, o.miny])], to: ['xy', 'the corner across', two((v) => ({ maxx: v[0], maxy: v[1] }), (o) => [o.maxx, o.maxy])], color: ['text', '"#rrggbbaa" (aa 80: see-through)', colorA('color', 0x80)],
    },
    check(it, o, where) {
      if (it.minx === undefined || it.maxx === undefined) throw new AiError(`${where}: say from [x, y] and to [x, y].`);
      Object.assign(it, { minx: Math.min(it.minx, it.maxx), maxx: Math.max(it.minx, it.maxx), miny: Math.min(it.miny, it.maxy), maxy: Math.max(it.miny, it.maxy) });
    },
  },
  objects: {
    make: P.makeObject, word: 'object', change: true, spec: {
      seen: ['number', 'meters it is seen from (0: by itself)', two((v, w) => { between(v, 0, 20000, w); return { drawDist: v, streamDist: v }; }, (o) => o.drawDist)], stream: ['number', 'meters it is loaded from by the Streamer, when not the same as seen', nums('streamDist', 0, 20000), 'mp'], world: WORLD, interior: ['whole', 'the interior it is in (-1: all)', ints('interior', -1, 255)], only_inside: INSIDE, comment: NOTE,
    },
  },
  races: {
    make: P.makeRace, word: 'race', change: true, spec: {
      name: ['text', 'up to 40 letters', words('name', 40)], laps: ['whole', '1 to 99; more than 1: the race goes around', two((v, w) => ({ laps: ints('laps', 1, 99)(v, w).laps, ...(v > 1 ? { mode: 'circuit' } : {}) }), (o) => (o.mode === 'circuit' ? o.laps : undefined))], round: ['yes', 'goes around: the start is also the finish (true with laps)', two((v) => ({ mode: v ? 'circuit' : 'sprint' }), (o) => o.mode === 'circuit')],
      vehicle: ['any', 'the one each racer gets: its number or its name; 0: their own', two((v, w) => ({ gridModel: v === 0 || v === 'none' ? 0 : vehicle('gridModel')(v, w).gridModel }), (o) => o.gridModel)], racers: ['whole', `places in the starting grid, 1 to ${P.RACE_MAX_GRID} (8)`, ints('gridCount', 1, P.RACE_MAX_GRID)], columns: ['whole', 'how many side by side in the grid, 1 to 4 (2)', ints('gridCols', 1, 4)], row_gap: ['number', 'meters between the rows, 3 to 30 (8)', nums('gridGap', 3, 30)],
      rivals: ['whole', `racers of the game, 0 to ${P.RACE_MAX_GRID - 1} (0)`, ints('npcs', 0, P.RACE_MAX_GRID - 1), 'sp'], rival_level: ['whole', '1 easy to 5 very hard (3)', ints('npcLevel', 1, 5), 'sp'], nitro: ['yes', 'on land: vehicles with nitro', put('nitro')],
      wait: ['whole', 'seconds the players have to come in before the start, 0 to 600 (30)', ints('startWait', 0, 600), 'mp'], time_limit: ['whole', 'seconds, 0 to 5999 (0: none)', ints('timeLimit', 0, 5999)], stall: ['whole', 'seconds without going forward until it is cancelled, 0 to 600 (60; 0: never)', ints('stall', 0, 600), 'sp'],
      end_after: ['whole', 'after this many finish, the others have end_time left (1)', ints('endAfter', 1, P.RACE_MAX_GRID), 'mp'], end_time: ['whole', 'seconds, 0 to 5999 (60; 0: it ends there)', ints('endTime', 0, 5999), 'mp'], no_crash: ['any', 'the racers go through each other: seconds after the start, 0 to 60, or "always" (0)', two((v, w) => (v === 'always' ? { ghostAll: true } : { ghostAll: false, ...ints('ghostStart', 0, 60)(v, w) }), (o) => (o.ghostAll ? 'always' : o.ghostStart)), 'mp'],
      intro: ['yes', 'a camera goes by the vehicles before the countdown (true)', put('intro')], god: ['yes', 'no damage in the race (false)', put('god')], traffic: ['yes', 'the cars of the game are on the streets (true)', two((v) => ({ traffic: v ? 'normal' : 'none' }), (o) => o.traffic !== 'none'), 'sp'], wanted: ['whole', 'stars of the police in the race, 0 to 6 (0)', ints('wanted', 0, 6), 'sp'],
      back_to_start: ['yes', 'at the end they go back to the start (true)', put('backToStart')], world: ['whole', 'its virtual world (0)', ints('world', 0, 2147483647), 'mp'], prizes: ['any', 'by place: [{ "money": 5000, "weapon": "m4", "ammo": 200 }, { "money": 2000 }]; also health, armour (up to 100) and, in the Multiplayer, score', two((v, w) => ({ prizes: prizesOf(v, w) }), (o) => o.prizes.map(z => Object.fromEntries(Object.entries(z).filter(e => e[1]))))],
      size: ['number', 'of its new points, 1 to 100 m (8; in the air 10)', nums('pointSize', 1, 100)], gap: ['whole', 'meters at most between the points made by themselves, 20 to 500 (80)', ints('streetGap', 20, 500)],
    },
    check(it, o, where) {
      const ids = raceVehicles(it.category || 'land').map(v => v.id);
      if (it.gridModel && !ids.includes(it.gridModel)) throw new AiError(`${where}: the ${vehicleName(it.gridModel)} is not a vehicle for a race on ${{ land: 'land', air: 'the air', sea: 'the water' }[it.category || 'land']}.`);
      if (o.nitro && (it.category || 'land') !== 'land') throw new AiError(`${where}: nitro is for races on land.`);
      if (o.rivals !== undefined && (it.gridCount ?? 8) < o.rivals + 1) it.gridCount = o.rivals + 1;                                   // (each one has a place in the grid)
      if (o.end_after > (it.gridCount ?? 8)) throw new AiError(`${where}: end_after goes up to the ${it.gridCount ?? 8} racers.`);
      const most = Math.min(it.gridCount ?? 8, sp() ? (it.npcs || 0) + 1 : P.RACE_MAX_GRID);
      if (o.prizes && it.prizes.length > most) throw new AiError(`${where}: there are prizes for ${most} place${most > 1 ? 's' : ''} here (${sp() ? 'the player and the rivals' : 'the racers'}), and ${it.prizes.length} were said.`);
    },
  },
};
const RACE_CP = ['arrow', 'finish', 'plain', 'air', 'air_finish'];
const PRIZE = { money: ['whole', '', ints('money', 0, 99999999)], score: ['whole', '', ints('score', 0, 999999), 'mp'], health: ['whole', '', ints('health', 0, 100)], armour: ['whole', '', ints('armour', 0, 100)], weapon: ['any', '', weapon('weapon')], ammo: ['whole', '', ints('ammo', 1, 9999)] };
function prizesOf(v, where) {
  const l = v === 'none' ? [] : [].concat(typeof v === 'string' ? fitArg('list', v) : v);
  return l.map((z, i) => {
    const out = {}, w = `${where}: place ${i + 1}`, spec = Object.fromEntries(Object.entries(PRIZE).filter(([, s]) => !s[3] || s[3] === modeNow()));
    if (!z || typeof z !== 'object') throw new AiError(`${w}: write it as { "money": 5000 }.`);
    checkArgs(w, spec, z);
    for (const [k, x] of Object.entries(z)) if (x !== null && x !== undefined) Object.assign(out, spec[k][2](x, `${w}: ${k}`));
    return P.makeRacePrize(out);
  });
}
// An area around items, an entrance, a race or a gang zone, as the Areas tool makes it
async function wrap(v, margin, where, c) {
  const { p } = c, door = p.doors.find(d => d.name === v || d.uid === v), names = c.draft.names.get(v) || [];
  const race = p.races.find(r => r.uid === v || r.name === v || names.includes(r.uid)), gz = p.gangZones.find(z => z.uid === v || z.name === v || names.includes(z.uid));
  let got;
  if (door) got = areaFromDoor(door);
  else if (race) got = areaFromRace(race, racePoints(p.checkpoints, race), margin ?? 15);
  else if (gz) { const q = [(gz.minx + gz.maxx) / 2, (gz.miny + gz.maxy) / 2]; await c.land.load([q], 3, c.job); got = areaFromGangZone(gz, c.land.at(...q)?.z ?? 0); } else {
    const uids = c.pick(v, { attached: true }).filter(u => !['areas', 'bounds'].includes(p.kindOf(u)));
    await loadModels(uids.filter(u => p.kindOf(u) === 'objects').map(u => p.find(u).model), c.job);
    const boxes = uids.map(u => boxOfItems(p, [u])).filter(b => !b.isEmpty()).map(b => ({ minx: b.min.x, miny: b.min.y, minz: b.min.z, maxx: b.max.x, maxy: b.max.y, maxz: b.max.z }));
    got = areaAroundBoxes(boxes, { margin: margin ?? 1, name: '' });
    if (got) got.name = '';
  }
  if (!got) throw new AiError(`${where}: ${JSON.stringify(v)} has no place on the map yet.`);
  return shapeOf(got);
}
const shapeOf = (a) => Object.fromEntries(['name', 'shape', 'x', 'y', 'z', 'rz', 'r', 'sx', 'sy', 'h', 'limited', 'points'].map(k => [k, a[k]]));

const told = (kind) => Object.fromEntries(Object.entries(KINDS[kind].spec).map(([k, s]) => [k, typeof s[1] === 'function' ? [s[0], s[1](), ...s.slice(2)] : s])), specHere = (kind) => hereOf(told(kind));
// An item of a kind, from what was said about it (o) over what it was, still without its place
async function itemOf(kind, o, where, c, was = null) {
  const K = KINDS[kind], f = await fieldsOf(told(kind), o, where, c);
  return { ...(await K.from?.(o, was, where, c) || was || {}), kind, ...f };
}
// What an item has, in the words of the commands (uid of an item of a kind of this list, or null)
export function sayItem(p, uid) {
  const kind = p.kindOf(uid), K = KINDS[kind], o = p.find(uid);
  return K ? sayFields(K.spec, o, K.make({})) : null;
}

// ---------------------------------------------------------------------------------------------- putting them on the map
// The height where a thing of this kind stands over a place
async function zOf(c, kind, o, x, y, a) {
  const g = c.land.at(x, y, a.floor ?? null);
  if (!g) throw new AiError(`There is no ground at ${num(x)}, ${num(y)}.`);
  if (kind === 'actors') return g.z + PED_UP;
  if (kind !== 'vehicles') return g.z + (KINDS[kind].up || 0);
  const low = boxOf(o.model).min.z;
  if (g.water !== undefined && isBoat(o.model)) return g.water + boatFloat(low);
  return g.z - low;
}
const HEAD = { at: ['xy', 'place'], up: ['number', ''] };
function adder(kind, about, sample, more) {
  const K = KINDS[kind];
  return {
    about, only: K.only, more,
    get args() {
      return {
        list: ['list!', `[${sample}, ...], up to 200. ${K.flat ? '' : 'at [x, y]: on the ground; with z: exactly there (the origin of the thing); up: meters over the ground. '}Each one takes: ${sayOf(specHere(kind))}`],
        ...(K.flat ? {} : { floor: ['number', 'stand on the surface at this height or under it: for rooms, roofs and under bridges. Without it: the ground'] }),
      };
    },
    async run(c, a) {
      if (a.list.length > 200) throw new AiError('Up to 200 in one command.');
      const items = [];
      for (const [i, said] of a.list.entries()) {
        const where = `${K.word} ${i + 1}`, { at: _at, up: _up, ...rest } = said, o = K.flat ? { ...said } : rest, place0 = K.flat ? {} : { at: _at, up: _up };
        checkArgs(where, HEAD, place0);
        const it = await itemOf(kind, o, where, c), put = !K.flat && !(kind === 'areas' && o.around !== undefined);
        const place = it.corners ? middleOf(it) : place0.at;
        // (the names given in one command differ from each other)
        if (kind === 'areas' && o.name === undefined && items.some(([k]) => k.name === it.name)) it.name = nextAreaName([...c.p.areas, ...items.map(([k]) => k)], it.name.replace(/ \d+$/, ''));
        items.push([it, { at: place, up: place0.up }, where, put, o]);
      }
      if (kind === 'vehicles') for (const [it, , where] of items) if (!it.model) throw new AiError(`${where}: say its model.`);
      if (kind === 'vehicles' || kind === 'actors') await loadModels(items.map(([it]) => it.model ?? it.skin ?? 0), c.job, true);
      const on = items.filter(([, , , put]) => put);
      for (const [, o] of on) if (!o.at) { const m = whereOf({}, K.word); o.at = [m.x, m.y]; }
      if (on.length) await c.land.load(on.map(([, o]) => o.at), 3, c.job);
      for (const [it, o] of on) Object.assign(it, { x: o.at[0], y: o.at[1], z: o.at.length > 2 ? o.at[2] : await zOf(c, kind, it, o.at[0], o.at[1], a) + (o.up || 0) });
      for (const [it, , where, , o] of items) await K.check?.(it, o, where, c);
      const out = c.add(items.map(([it]) => ({ ...K.make(it), kind, uid: undefined })));
      K.all?.(c.p);
      return out;
    },
  };
}
// A polygon drawn on the map: its corners around its middle, which is its place
function middleOf(it) {
  const xs = it.corners.map(q => q[0]), ys = it.corners.map(q => q[1]), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2, z = it.corners[0][2];
  it.points = it.corners.map(q => [q[0] - x, q[1] - y]);
  delete it.corners;
  return z === undefined ? [x, y] : [x, y, z];
}

// ---------------------------------------------------------------------------------------------- races
// The street meant by a place without height where one goes over another (a bridge): the one nearest in height to the place before it; the first place, the lowest
async function onStreets(land, places) {
  const out = [];
  for (const q of places) {
    const before = out.at(-1)?.[2], all = [];
    if (q.length < 3) for (const s of land.surfaces(q[0], q[1])) { const n = s.tree ? null : await nearestStreet(q[0], q[1], s.z); if (n && n.d < 15 && Math.abs(n.z - s.z) < 3) all.push(s.z); }
    out.push(all.length ? [q[0], q[1], before === undefined ? Math.min(...all) : all.reduce((m, z) => (Math.abs(z - before) < Math.abs(m - before) ? z : m))] : q);
  }
  return out;
}
// The points of a race between places, as [{ x, y, z }]: straight from one to the next, or (auto) by the way the editor finds: along the streets, over the water, or in the
// air clear of what stands there
export async function wayOf(c, race, places, auto, name) {
  const round = race.mode === 'circuit', air = race.category === 'air', sea = race.category === 'sea';
  await c.land.load(places, 3, c.job);
  if (!air && !sea) places = await onStreets(c.land, places);
  const said = places.map((q) => { const g = c.land.at(q[0], q[1]); if (!g) throw new AiError(`${name}: there is no ground at ${num(q[0])}, ${num(q[1])}.`); return { x: q[0], y: q[1], z: q.length > 2 ? q[2] : sea ? g.water ?? g.z : air ? (g.water ?? g.z) + 25 : g.water !== undefined ? g.water : g.z }; });
  if (!auto) return said;
  const pts = [];
  for (const [i, to] of [...said.slice(1), ...(round ? [said[0]] : [])].entries()) {
    c.job.check();
    const way = await racePath({ ...race, mode: 'sprint' }, i ? pts.at(-1) : said[0], to);
    if (!way.list) throw new AiError(`${name}: there is no way from place ${i + 1} to the next one (${JSON.stringify(way.error)}). ${air ? 'Choose places farther from each other' : sea ? 'Choose places on the water' : 'Choose places on streets'}, or use auto false: straight from one to the next.`);
    pts.push(...(i ? way.list.slice(1) : way.list));
  }
  if (round) pts.pop();
  return pts;
}
// The race points of these places (what each one stands on is worked out by the editor again when it is on the map)
export async function makePoints(c, race, places, from = 0) {
  await c.land.load(places.map(q => [q.x, q.y]), 1, c.job);
  return places.map((q, i) => {
    const g = c.land.at(q.x, q.y, q.z + 0.5), base = g ? g.water ?? g.z : q.z, air = q.z - base > AIR_HEIGHT;
    return P.makeCheckpoint({ isRace: true, cpKind: 'race', x: round(q.x, 2), y: round(q.y, 2), z: round(q.z, 2), size: race.pointSize, route: race.uid, routeIdx: from + i, airMode: race.category === 'air' ? 'air' : 'auto', airAuto: air, waterAuto: !air && g?.water !== undefined, world: -1 });
  });
}

const HINTS = { textDraws: 'change_textdraws', sequences: 'sequence', bounds: 'world_limits', waters: 'change_water', removed: 'restore_buildings', spawns: 'set_start' };
const areaMore = async () => `A trigger takes: ${sayOf(TRIGGER)}.\n  ${actionsText('area')}`;
const itemMore = async () => (sp() ? actionsText('item') + `\n  An option of a menu takes the same, with label and without once. Up to ${P.MENU_MAX} options.` : '');

Object.assign(COMMANDS, {
  add_vehicles: adder('vehicles', 'puts vehicles on the map, parked, with their colors, paintjob and tuning', '{ "model": "Infernus", "at": [x, y], "rz": 90 }'),
  park_vehicles: {
    about: 'parks vehicles along the kerb of a street, the way the traffic goes: cars in front of the houses, police cars, a row of taxis. It keeps out of the crossings, the entrances and what is in the way',
    args: { models: ['any!', 'one vehicle, or a list used in turn: numbers (400 to 611) or names, "Infernus"'], count: ['whole', 'how many (3)'], at: ['xy', 'a place near the street: the first one goes the nearest to it; without it, the marked place, or the one the user looks at'],
      side: ['left|right|both', 'as query_map street gives them; without it, the side at is on'], gap: ['number', 'meters between one and the next (3)'], color1: ['any', `for all of them (by chance): ${CAR_COLOR}`], color2: ['any', ''] },
    async run(c, a) {
      const at = whereOf(a, 'park_vehicles'), n = a.count ?? 3, gap = a.gap ?? 3, list = [].concat(a.models);
      if (!(n >= 1 && n <= 60)) throw new AiError('park_vehicles: count goes from 1 to 60.');
      if (!(gap >= 0.5 && gap <= 50)) throw new AiError('park_vehicles: gap goes from 0.5 to 50 meters.');
      if (!list.length || list.length > 20) throw new AiError('park_vehicles: models has from 1 to 20 vehicles.');
      const kinds = [];
      for (const [i, model] of list.entries()) { const o = { model, ...(a.color1 !== undefined && { color1: a.color1 }), ...(a.color2 !== undefined && { color2: a.color2 }) }, where = `vehicle ${i + 1}`, it = await itemOf('vehicles', o, where, c); KINDS.vehicles.check(it, o, where); kinds.push(it); }
      const odd = kinds.find(k => isBoat(k.model));
      if (odd) throw new AiError(`park_vehicles: the ${vehicleName(odd.model)} is a boat. Put it on the water with add_vehicles.`);
      await loadModels(kinds.map(k => k.model), c.job, true);
      const long = Math.max(...kinds.map(k => { const b = boxOf(k.model); return b.max.y - b.min.y; })) + gap, reach = Math.min(300, n * long + 40);
      // (when they do not all fit at the nearest kerb: the other side of the street, and then the other streets around)
      const seen = new Set(), sideOf = (q) => (Math.cos(q.dir) * (at.y - q.y) - Math.sin(q.dir) * (at.x - q.x) >= 0 ? 1 : -1);
      let best = [], away = '';
      // (a place on another street, where this one meets it, is a crossing also when its nodes are farther on)
      const pieces = await streetPieces(at.x, at.y, reach + 60).catch(() => []);
      const crossed = (x, y, z, dir) => pieces.some(w => { const f = Math.max(0, Math.min(1, ((x - w.x) * w.dx + (y - w.y) * w.dy) / (w.len * w.len || 1))); return w.len > 1 && Math.abs(Math.cos(dir) * w.dy - Math.sin(dir) * w.dx) / w.len > 0.6 && Math.abs(w.z + w.dz * f - z) < 3 && Math.hypot(w.x + w.dx * f - x, w.y + w.dy * f - y) < w.half + 3.5; });
      for (const [k, [dx, dy]] of [[0, 0], [0, 25], [25, 0], [0, -25], [-25, 0], [0, 50], [50, 0], [0, -50], [-50, 0]].entries()) {
        if (best.length >= n || (k && seen.size > 3)) break;
        const st = await streetNear(c.land, at.x + dx, at.y + dy, at.z, reach, 2, c.job), id = st && [st.points[0], st.points[st.points.length - 1]].map(q => [q.x, q.y].map(Math.round)).sort().join();
        if (!st || seen.has(id)) continue;
        seen.add(id);
        const q0 = st.points.reduce((m, q) => (Math.hypot(q.x - at.x, q.y - at.y) < Math.hypot(m.x - at.x, m.y - at.y) ? q : m)), here = sideOf(q0);
        await c.land.load(st.points.map(q => [q.x, q.y]), 20, c.job);
        for (const sides of a.side === 'both' ? [[here, -here]] : a.side ? [[a.side === 'left' ? 1 : -1]] : [[here], [-here]]) {
          if (best.length >= n) break;
          const row = await rowAt(st, q0, sides);
          if (row.length > best.length) { best = row; away = k ? 'in another street near there' : !a.side && sides[0] !== here ? 'on the other side of the street' : ''; }
        }
      }
      if (!seen.size) throw new AiError('park_vehicles: the game has no street near this place. Use add_vehicles, with places.');
      if (!best.length) throw new AiError('park_vehicles: no free place at the kerbs around there. Try another place.');
      if (away) c.note(`they did not all fit at the nearest kerb: they are ${away}`);
      if (best.length < n) c.note(`only ${best.length} of ${n} fit there`);
      return c.add(best.map(it => ({ ...P.makeVehicle(it), kind: 'vehicles', uid: undefined })));
      async function rowAt(st, q0, sides) {
        const out = [], fits = async (s, side, k) => {
          const q = s >= 0 && s <= st.length ? along(st, s) : null, kerb = q && (side > 0 ? q.left : q.right);
          if (!q || !kerb || q.cross || (side > 0 ? q.openleft : q.openright)) return null;
          const b = boxOf(k.model), p = along(st, s, side * Math.max(0, kerb - (b.max.x - b.min.x) / 2 - 0.3)), g = c.land.at(p.x, p.y, q.z + 1.5);
          await rest(c.job);
          if (!g || crossed(p.x, p.y, q.z, q.dir)) return null;
          const it = { ...k, x: p.x, y: p.y, z: g.z - b.min.z, rz: ((q.dir * 180 / Math.PI + (side > 0 ? 90 : -90)) % 360 + 360) % 360 };
          return !c.land.touching([b.min.x, b.min.y, b.min.z + 0.45, b.max.x, b.max.y, b.max.z], matrixOf(it)).length ? it : null;
        };
        // (one side: the places where they stand the closest to each other, near the place asked for)
        if (sides.length === 1) {
          const big = kinds.reduce((m, k) => (boxOf(k.model).max.y > boxOf(m.model).max.y ? k : m)), good = [];
          for (let s = Math.max(0, q0.s - reach); s <= Math.min(st.length, q0.s + reach); s += 1) if (await fits(s, sides[0], big)) good.push(s);
          let best = null;
          for (const from of good) {
            const row = [from];
            for (const s of good) if (row.length < n && s - row[row.length - 1] >= long) row.push(s);
            const mid = (row[0] + row[row.length - 1]) / 2, bad = (n - row.length) * 1000 + (row[row.length - 1] - row[0]) + Math.abs(mid - q0.s);
            if (!best || bad < best.bad) best = { row, bad };
          }
          for (const s of best?.row || []) { const it = await fits(s, sides[0], kinds[out.length % kinds.length]); if (it) out.push(it); }
          return out;
        }
        // (from the place outwards: near, a bit to one way, a bit to the other)
        const used = new Map(sides.map(s => [s, []]));
        for (let d = 0; d <= reach && out.length < n; d += 1) for (const way of d ? [1, -1] : [1]) for (const side of sides) {
          if (out.length >= n) break;
          const s = q0.s + d * way, it = used.get(side).some(u => Math.abs(u - s) < long) ? null : await fits(s, side, kinds[out.length % kinds.length]);
          if (it) { used.get(side).push(s); out.push(it); }
        }
        return out;
      }
    },
  },
  add_people: adder('actors', 'puts people that stand there (actors; in the Singleplayer they may also have weapons and be guards or enemies; in the Multiplayer the command npc makes them walk, drive and shoot)', '{ "skin": 23, "at": [x, y], "rz": 90, "anim": "PED/IDLE_chat" }'),
  add_pickups: adder('pickups', 'puts pickups: health, armour, money, information; in the Singleplayer with an action or a menu', '{ "model": 1240, "at": [x, y] }', itemMore),
  add_3d_texts: adder('labels', 'puts texts floating on the map', '{ "text": "Shop", "at": [x, y], "up": 2, "color": "#ffcc00" }'),
  add_checkpoints: adder('checkpoints', 'puts checkpoints, places the player has to reach; in the Singleplayer with an action or a menu', '{ "at": [x, y], "size": 3 }', itemMore),
  add_map_icons: adder('mapIcons', 'puts icons on the radar and on the map of the game', '{ "icon": 52, "at": [x, y] }'),
  draw_gang_zones: {
    about: 'a drawing on the radar, made of gang zones: a text, a picture of the user, or items as they are seen from above. One group; the script shows it as the other zones', only: 'mp',
    args: { text: ['text', 'the text; \\n begins another line'], font: ['text', `of the text: ${ART_FONTS.join(', ')} (sans); the ones with gta are of the game: gta3 Pricedown, gta0 Gothic, gta2 Bank Gothic, gta1 Chalet`], file: ['text', `or a picture, png or jpg: ${FILE_ABOUT}`], items: ['items', 'or objects and vehicles, by their ids'],
      at: ['xy', 'its middle (items: where they are; without it, the marked place or where the user looks)'], width: ['number', 'm, 10 to 6000 (800; items: as they are)'], color: ['text', '"#rrggbb" of a text or of the items (#ff3030)'], opacity: ['number', '0.05 to 1 (0.7)'],
      colors: ['whole', 'a picture: how many colors, 1 to 16 (6)'], background: ['yes', 'a picture: keeps what is around the drawing (false)'], detail: ['whole', 'squares on its longer side, 4 to 200 (64); a text: for each line, 4 to 60 (16)'], most: ['whole', 'zones at most: the detail goes down until it fits (200)'], replace: ['items', 'a drawing this one takes the place of'] },
    async run(c, a) {
      const old = a.replace ? c.pick(a.replace, { hidden: true }) : [], zone = c.p.find(old[0]);
      if (old.some(u => c.p.kindOf(u) !== 'gangZones')) throw new AiError('draw_gang_zones: replace takes gang zones.');
      if (zone && !a.at && !a.items) { const all = old.map(u => c.p.find(u)), mid = (lo, hi) => (Math.min(...all.map(z => z[lo])) + Math.max(...all.map(z => z[hi]))) / 2; a.at = [mid('minx', 'maxx'), mid('miny', 'maxy')]; }
      if (old.length) c.p.deleteItems('draw_gang_zones', old);
      const W = 'draw_gang_zones', kinds = ['text', 'file', 'items'].filter(k => a[k] !== undefined), free = Math.min(MOST_ROWS, MAX_GANG_ZONES - c.p.gangZones.length), most = Math.min(free, a.most ?? 200);
      if (kinds.length !== 1) throw new AiError(`${W}: say one of text, file and items.`);
      if (!(most >= 1)) throw new AiError(free < 1 ? `${W}: the project has ${MAX_GANG_ZONES} gang zones already, all the server takes.` : `${W}: most is 1 or more.`);
      for (const [k, lo, hi] of [['width', 10, 6000], ['opacity', 0.05, 1], ['colors', 1, 16], ['detail', 4, 200]]) if (a[k] !== undefined) between(a[k], lo, hi, `${W}, ${k}`);
      const o = { font: a.font || 'sans', width: a.width || 0, color: a.color || '#FF3030', alpha: (a.opacity ?? 0.7) * 100, colors: a.colors || 6, detail: a.detail || 0, most }, w = a.items && !a.at ? null : whereOf(a, W);
      if (!ART_FONTS.includes(o.font)) throw new AiError(`${W}: font is one of ${ART_FONTS.join(', ')}.`);
      if (!/^#[0-9a-f]{6}$/i.test(o.color)) throw new AiError(`${W}: color is "#rrggbb".`);
      if (w) o.at = { x: w.x, y: w.y };
      let label = '';
      if (a.text !== undefined) { o.text = a.text.replace(/\\n/g, '\n'); label = a.text.replace(/\\n|\s+/g, ' ').trim().slice(0, 24); if (!label) throw new AiError(`${W}: the text is empty.`); }
      if (a.file) {
        const [f] = await userFiles(W, [{ path: a.file, kind: 'picture' }], c.job), url = URL.createObjectURL(f), img = o.img = new Image();
        img.src = url;
        await img.decode().catch(() => { throw new AiError(`${W}: this picture could not be read.`); }).finally(() => URL.revokeObjectURL(url));
        o.dropBg = !a.background;
        label = nameOf(a.file).replace(/\.[^.]+$/, '').slice(0, 40);
      }
      if (a.items) {
        const uids = c.pick(a.items, { attached: true, hidden: true }).filter(u => ['objects', 'vehicles'].includes(c.p.kindOf(u)));
        if (!uids.length) throw new AiError(`${W}: items takes objects and vehicles.`);
        await loadItems(uids.map(u => c.p.find(u).model), c.job);
        Object.assign(o, trisOf(uids.map(u => c.p.find(u))));
        label = t('Objetos');
      }
      const got = await drawArt(o).catch(() => { throw new AiError(`${W}: the fonts of the game could not be read (models/fonts.txd). Use another font.`); });
      if (!got) throw new AiError(`${W}: nothing to draw came out of it.`);
      const had = c.p.gangZones.map(z => z.group?.name || ''), base = Array.from({ length: had.length + 1 }, (_, k) => t('Desenho {0}', k + 1)).find(n => !had.some(g => g === n || g.startsWith(n + ':'))), group = { id: P.newGroupId(), name: `${base}: ${label}`.slice(0, 60) };
      c.note(`${got.zones.length} zones, ${got.cols} x ${got.rows} squares of ${num(got.cell)} m${got.cell < 6 ? '. Squares of less than 6 m almost vanish on the radar: they are seen on the map of the menu' : ''}`);
      return c.add(got.zones.map((z, k) => ({ kind: 'gangZones', name: `${base} #${k + 1}`, minx: round(z.minx, 2), miny: round(z.miny, 2), maxx: round(z.maxx, 2), maxy: round(z.maxy, 2), color: z.color, group }))).concat(old);
    },
  },

  add_gang_zones: adder('gangZones', 'puts colored rectangles on the map of the radar', '{ "name": "Grove", "from": [x, y], "to": [x, y], "color": "#00ff0080" }'),
  add_areas: adder('areas', 'puts areas that do something when the player enters, leaves, stays or presses a key: a message, money, health, a teleport, a gate that opens', '{ "name": "Garage", "shape": "sphere", "at": [x, y], "radius": 5, "triggers": [{ "when": "enter", "actions": [{ "type": "message", "text": "Welcome" }] }] }', areaMore),

  set_start: {
    about: 'sets where the player appears when the game starts', only: 'sp', args: { at: ['xy!', 'place'], rz: ['number', 'the way they face, 0 north, 90 west'], floor: ['number', 'on the surface at this height or under it'] },
    async run(c, a) {
      await c.land.load([a.at], 3, c.job);
      const g = a.at.length > 2 ? { z: a.at[2] } : c.land.at(a.at[0], a.at[1], a.floor ?? null);
      if (!g) throw new AiError('set_start: there is no ground there.');
      const old = c.p.spawns.map(o => o.uid);
      mustBeFree(c.draft.live, old);
      if (old.length) c.p.deleteItems('set_start', old);
      return [...old, ...c.add([{ ...P.makeSpawn({ x: a.at[0], y: a.at[1], z: g.z, rz: a.rz || 0 }), kind: 'spawns', uid: undefined }])];
    },
  },

  add_race: {
    about: 'makes a race: its points in order, along the streets, over the water or in the air, laps, starting grid, vehicle, rivals, prizes and rules',
    get args() { return { points: ['points', 'the start, the places it goes through and the finish (when it goes around, the start is also the finish)'], block: ['xy', 'or a place inside a block or in a street beside it: the race goes around that block, by its streets'], auto: ['yes', 'makes the points between these places by itself: along the streets of the game with one at each bend, over the water, or in the air clear of what stands there (true). false: only these places'], category: ['land|air|sea', '(land)'], ...specHere('races') }; },
    async run(c, a) {
      const { block, auto = true, category = 'land', ...said } = a;
      if (!said.points === !block) throw new AiError('add_race: say points or block (one of them).');
      let { points } = said;
      delete said.points;
      if (block) {
        if (category !== 'land' || !auto) throw new AiError('add_race: block is for a race on land, with auto.');
        const way = await blockAround(block[0], block[1]);
        if (!way) throw new AiError('add_race: no streets go around this place. Say the points.');
        points = way.map(q => [q.x, q.y, q.z].map(v => round(v, 2)));
        said.round = true;
      }
      const it = { category, ...await itemOf('races', said, 'add_race', c) };
      KINDS.races.check(it, said, 'add_race');
      const race = P.makeRace({ ...it, name: it.name || t('Corrida'), followStreets: auto, projectId: c.p.name });
      const pts = await wayOf(c, race, points, auto, 'add_race');
      if (pts.length > 200) throw new AiError(`add_race: that would be ${pts.length} points, and one command makes up to 200. Use a bigger gap.`);
      if (race.mode === 'circuit' && pts.length < 3) throw new AiError('add_race: a race that goes around needs 3 places or more.');
      const cps = await makePoints(c, race, pts);
      c.p.transact('add_race', [], () => { c.p.races.push(race); c.p.checkpoints.push(...cps); return [race.uid, ...cps.map(o => o.uid)]; });
      c.note(`${cps.length} points. race_points changes them, and change the rest. The user sees it, tests it and changes it in ${pathOf({ tool: 'btnRaces' })}.`);
      return [race.uid, ...cps.map(o => o.uid)];
    },
  },

  change: {
    about: 'changes what items have: the color or the parts of a vehicle, the skin of a person, a text, the triggers of an area, the prizes of a race, from how far a thing is seen, its virtual world',
    get args() { return { items: ['items!', ''], set: ['any!', '{ ... } with what changes. ' + Object.keys(KINDS).filter(k => !KINDS[k].only || KINDS[k].only === modeNow()).map(k => `${KINDS[k].word}: ${Object.keys(specHere(k)).join(', ')}`).join('. ') + '. Their meaning is in the command that adds each one; what an item has now: editor_action describe'] }; },
    async run(c, a) {
      const uids = c.pick(a.items, { attached: true }), set = typeof a.set === 'string' ? fitArg('area', a.set) : a.set;
      if (!set || typeof set !== 'object' || Array.isArray(set) || !Object.keys(set).length) throw new AiError('change: set is { "color1": "blue" }, for example.');
      // (a race comes with its points: what is said is for the race)
      const races = new Set(uids.filter(u => c.p.kindOf(u) === 'races')), mine = uids.filter(u => !races.has(c.p.find(u).route)), fresh = new Map();
      for (const u of mine) {
        const k = c.p.kindOf(u), K = KINDS[k], where = `change, ${K?.word}`;
        if (!K) throw new AiError(`change: ${u} is not a kind of item that is changed here${HINTS[k] ? ` (${HINTS[k]})` : ''}.`);
        const said = JSON.parse(JSON.stringify(set)), it = await itemOf(k, said, where, c, P.copyData(c.p.find(u)));
        if (it.corners) { const [x, y, z] = middleOf(it); Object.assign(it, { x, y, ...(z === undefined ? {} : { z }) }); }
        await K.check?.(it, said, where, c);
        fresh.set(u, { ...K.make(it), uid: u });
      }
      const models = [...fresh.values()].flatMap(o => (o.skin ?? (o.color1 !== undefined ? o.model : undefined)) ?? []);
      if (models.length) await loadModels(models, c.job, true);
      c.p.updateItems('change', mine, (o) => Object.assign(o, fresh.get(o.uid)));
      if (mine.some(u => c.p.kindOf(u) === 'actors')) KINDS.actors.all(c.p);
      return mine;
    },
  },

  paint: {
    get about() { return `changes the look of objects: a texture of the game, a picture of the user, a color${sp() ? '' : ' or a text'} on one of their parts, as signs, walls and floors; or the look of another object`; },
    get args() { return {
      items: ['items!', 'objects'], slot: ['any', 'the part, 0 to 15 (find_textures with model lists the parts of a model), or "all" (0)'], texture: ['text', '"txd/name", as find_textures gives'], color: ['text', `"#rrggbb", or "#rrggbbaa" to see through it, over the texture; "none": as the texture is${sp() ? '' : '. Any color, white too, takes away the light painted on the model and makes it darker: for another texture only, leave it out'}`],
      file: ['text', `or a picture: ${FILE_ABOUT}`], texture_size: ['whole', 'file: its biggest side, 32 to 2048 (512)'], full_colors: ['yes', 'file: without compression'],
      like: ['text', 'or the id of an object: its whole look, all the parts, goes to the items'], invisible: ['yes', 'or true: the part is not seen'],
      ...(sp() ? {} : { text: ['text', 'writes this on the part, in the place of its texture'], font: ['text', `(Arial) ${FONTS.slice(0, 12).join(', ')}, ...`], font_size: ['whole', '(24)'], bold: ['yes', '(true)'], text_color: ['text', '"#rrggbb" (white)'], back_color: ['text', '"#rrggbbaa" (none)'], align: ['left|center|right', '(center)'], board: ['text', 'the size of the drawing, as "256x128" (256x128)'] }),
      clear: ['yes', 'back to how the model is'],
    }; },
    async run(c, a) {
      const uids = c.pick(a.items, { attached: true }).filter(u => c.p.kindOf(u) === 'objects');
      if (!uids.length) throw new AiError('paint: only objects have a texture to change. For vehicles use change.');
      const ways = ['texture', 'file', 'text', 'like', 'invisible', 'clear'].filter(k => a[k] !== undefined && a[k] !== false);
      if (!ways.length && a.color === undefined) throw new AiError(`paint: say texture, file, color, ${sp() ? '' : 'text, '}like, invisible or clear.`);
      if (ways.length > 1) throw new AiError(`paint: ${ways.join(' and ')} do not go together: say one of them.`);
      if (a.color !== undefined && ways[0] && !['texture', 'file'].includes(ways[0])) throw new AiError(`paint: color goes with texture, with file, or alone${ways[0] === 'text' ? ' (a text has text_color and back_color)' : ''}.`);
      if (a.like !== undefined) {
        const from = c.p.find(a.like) || c.p.find((c.draft.names.get(a.like) || [])[0]);
        if (!from || c.p.kindOf(from.uid) !== 'objects') throw new AiError(`paint: like is the id of an object of the project; ${JSON.stringify(a.like)} is not one.`);
        if (!from.materials?.length) throw new AiError(`paint: ${from.uid} has the look of its model: there is nothing to copy. clear gives the items theirs back.`);
        const most = Math.max(...from.materials.map(m => m.index)), few = [...new Set(uids.map(u => c.p.find(u).model))].filter(id => id !== from.model);
        for (const id of few) { const n = (await app.models.slots(id).catch(() => [])).length; if (n && most >= n) c.note(`model ${id} has only the parts 0 to ${n - 1}: what ${from.uid} has beyond them is not seen on it`); }
        c.p.updateItems('paint', uids, (o) => { o.materials = structuredClone(from.materials); });
        return uids;
      }
      const all = a.slot === 'all', slot = all ? 0 : a.slot ?? 0;
      if (!all && !(Number.isInteger(slot) && slot >= 0 && slot <= 15)) throw new AiError('paint: slot goes from 0 to 15, or is "all".');
      let made = null;
      if (a.text !== undefined) {
        between(a.font_size, 1, 255, 'paint: font_size');
        const board = a.board ? SIZE_BY_NAME['OBJECT_MATERIAL_SIZE_' + a.board.toUpperCase()] : 90;
        if (!board) throw new AiError('paint: board is one of ' + Object.keys(SIZE_BY_NAME).map(k => k.slice(21).toLowerCase()).join(', ') + '.');
        made = { kind: 'text', text: a.text, size: board, font: a.font || 'Arial', fontSize: a.font_size ?? 24, bold: a.bold === false ? 0 : 1, fontColor: ARGB(a.text_color || '#ffffff'), backColor: a.back_color ? ARGB(a.back_color) : '0', align: ['left', 'center', 'right'].indexOf(a.align || 'center') };
      } else if (a.invisible) made = { model: 0, txd: 'none', texture: 'none', color: '0' };
      else if (!a.clear) {
        const [txd, name] = String(a.texture || '').split('/'), tex = a.file !== undefined ? await pictureAsTexture('paint', a.file, { size: a.texture_size, full: a.full_colors }, c.job) : a.texture ? (await texturesReady(c.job)).find(txd, name) : null;
        if (a.texture && !tex) throw new AiError(`paint: there is no texture ${JSON.stringify(a.texture)}. Take one from find_textures, as "txd/name".`);
        made = { model: tex ? tex.model : -1, txd: tex ? tex.txd : 'none', texture: tex ? tex.name : 'none', color: a.color && a.color !== 'none' ? ARGB(a.color) : '0' };
        if (a.file !== undefined) c.note(`the picture is the texture ${tex.txd}/${tex.name}, for the other commands`);
      }
      const slots = new Map();
      for (const id of new Set(uids.map(u => c.p.find(u).model))) {
        const n = (await app.models.slots(id).catch(() => [])).length;
        if (!all && !a.clear && n && slot >= n) throw new AiError(`paint: model ${id} has the parts 0 to ${n - 1}.`);
        slots.set(id, Math.max(1, Math.min(16, n)));
      }
      c.p.updateItems('paint', uids, (o) => {
        if (all && a.clear) { o.materials = []; return; }
        const on = all ? Array.from({ length: slots.get(o.model) }, (_, i) => i) : [slot], left = (o.materials || []).filter(m => !on.includes(m.index));
        // (a color alone keeps the texture it had)
        const put = on.map(i => {
          const was = (o.materials || []).find(m => m.index === i);
          if (!made || (!ways.length && made.color === '0' && (!was || keepsTexture(was)))) return null;                // (no color on the texture of the model: nothing is changed there)
          return normalizeMaterial({ ...(!ways.length && was && !isNoneTexture(was) ? { ...was, ...(was.kind === 'text' ? {} : { color: made.color }) } : made), index: i });
        }).filter(Boolean);
        o.materials = [...left, ...put].sort((m, n) => m.index - n.index);
      });
      return uids;
    },
  },

  gate: {
    about: 'makes a gate or a door of an object: it opens for the player and closes by itself',
    get args() {
      return {
        items: ['items!', 'the objects, closed as they are now'], slide: ['any', 'opens by going [dx, dy, dz] meters on the map; or a number: meters along its own side (5)'], to: ['xy', 'or opens to this place exactly, [x, y, z]'], turn: ['number', 'opens by turning these degrees around its origin'], tilt: ['any', 'or by leaning [rx, ry] degrees, as a barrier: [0, -80]'],
        by: ['key|foot|vehicle', `a key, on foot or in a vehicle; or only on foot; or only in a vehicle, with their key (${GATE_DEFAULTS.trigger})`], key: ['text', sp() ? 'the key, as on the keyboard: "Y", "F6" (Y)' : `the key, one the server reads: ${GATE_MP_KEYS.map(k => k[0].slice(4) + (k[2] ? ` = ${k[2].split(' / ')[0]}` : '')).join(', ')} (Y)`], ...(sp() ? {} : { car_key: ['text', 'another key for who is in a vehicle, as "CROUCH", the horn'] }),
        range: ['number', `meters, 1 to 100 (${GATE_DEFAULTS.range})`], seconds: ['number', `to open, 0.1 to 60 (${GATE_DEFAULTS.time / 1000})`], stay: ['number', `seconds open, 0 to 600; 0: until it is closed (${GATE_DEFAULTS.closeDelay / 1000})`], sound: ['yes', '(true)'], off: ['yes', 'it is no longer a gate'],
      };
    },
    run(c, a) {
      const uids = objectsOf(c, a.items, 'gate'), by = typeof a.slide === 'string' ? fitArg('xy', a.slide) : a.slide, tilt = typeof a.tilt === 'string' ? fitArg('xy', a.tilt) : a.tilt;
      if (by !== undefined && typeof by !== 'number' && !(Array.isArray(by) && by.length >= 2 && by.every(Number.isFinite))) throw new AiError('gate: slide is [dx, dy, dz] or a number of meters.');
      if (tilt !== undefined && !(Array.isArray(tilt) && tilt.length === 2 && tilt.every(Number.isFinite))) throw new AiError('gate: tilt is [rx, ry] in degrees.');
      if (by !== undefined && a.to) throw new AiError('gate: say slide or to.');
      between(a.range, 1, 100, 'gate: range'); between(a.seconds, 0.1, 60, 'gate: seconds'); between(a.stay, 0, 600, 'gate: stay');
      const hung = uids.find(u => c.p.find(u).attach?.to);
      if (!a.off && hung) throw new AiError(`gate: ${hung} is attached to another object, and what is attached cannot be a gate. Take it off first (attach with off).`);
      c.p.updateItems('gate', uids, (o) => {
        if (a.off) { o.gate = null; return; }
        const g = o.gate ? { ...o.gate } : newGate(o), r = (o.rz || 0) * Math.PI / 180, d = by === undefined ? null : typeof by === 'number' ? [Math.cos(r) * by, Math.sin(r) * by, 0] : by, turns = a.turn !== undefined || tilt;
        if (d) Object.assign(g, { ox: o.x + d[0], oy: o.y + d[1], oz: o.z + (d[2] || 0) }); else if (a.to) Object.assign(g, { ox: a.to[0], oy: a.to[1], oz: a.to[2] ?? o.z }); else if (turns) Object.assign(g, { ox: o.x, oy: o.y, oz: o.z });
        if (turns) Object.assign(g, { orx: (o.rx || 0) + (tilt?.[0] || 0), ory: (o.ry || 0) + (tilt?.[1] || 0), orz: (o.rz || 0) + (a.turn || 0) });
        if (a.by) setGateTrigger(g, a.by);
        if (a.key) keyOf(g, a.key, a.car_key ? 'foot' : undefined);
        if (a.car_key) keyOf(g, a.car_key, 'car');
        o.move = null;
        o.gate = normalizeGate({ ...g, ...(a.range ? { range: a.range } : {}), ...(a.seconds ? { time: a.seconds * 1000 } : {}), ...(a.stay !== undefined ? { closeDelay: a.stay * 1000 } : {}), ...(a.sound !== undefined ? { sound: a.sound } : {}) }, o);
      });
      return uids;
    },
  },

  move_along: {
    about: 'makes an object move by itself between places: a lift, a platform, a wheel that turns, a boat on its way; by itself or when an area calls it',
    get args() {
      return {
        items: ['items!', 'the objects; each one starts where it is'], template: [ROUTE_TEMPLATES.map(k => k[0]).join('|'), 'ready, for one object: lift of 3 floors (with the areas that call it), big wheel, carousel, boat or platform on a round, garage door in two stages (with its area). Without stops'],
        stops: ['list', `[{ "by": [dx, dy, dz], "speed": 3, "wait": 2 }, ...] up to ${MAX_STOPS - 1}: from the first place, in meters of the map (or at [x, y, z]); rx, ry, rz: its turn there, in degrees; speed in m/s, 0 to 200 (3); turn: degrees per second where it only turns (45); wait: seconds stopped there, 0 to 600 (0)`],
        first: ['any', 'the same for its first place: { "wait": 5, "speed": 3 }, the speed of the way back to it'], repeat: [REPEATS.join('|'), 'around and around, there and back, or one time for each call (pingpong)'], start: ['load|trigger', 'by itself, or only when the action "route" of an area calls it (load)'], group: ['yes', 'the other objects of its group go with it'], off: ['yes', 'it no longer moves'],
      };
    },
    run(c, a) {
      const uids = objectsOf(c, a.items, 'move_along'), mode = modeNow(), FIRST = { speed: ['number', ''], turn: ['number', ''], wait: ['number', ''] }, STOP = { by: ['xy', ''], at: ['xy', ''], rx: ['number', ''], ry: ['number', ''], rz: ['number', ''], ...FIRST };
      const ok = (s, w) => { between(s.speed, 0, 200, `${w}: speed`); between(s.turn, 0, 3600, `${w}: turn`); between(s.wait, 0, 600, `${w}: wait`); };
      for (const [i, s] of (a.stops || []).entries()) { checkArgs(`move_along, stop ${i + 1}`, STOP, s); if (s.by && s.at) throw new AiError(`move_along, stop ${i + 1}: say by or at.`); ok(s, `move_along, stop ${i + 1}`); }
      const first = asJson(a.first, 'move_along, first');
      if (first) { checkArgs('move_along, first', FIRST, first); ok(first, 'move_along, first'); }
      if (a.stops?.length >= MAX_STOPS) throw new AiError(`move_along: up to ${MAX_STOPS - 1} stops.`);
      if (a.template && a.stops) throw new AiError('move_along: say template or stops.');
      if (a.template && uids.length > 1) throw new AiError('move_along: a template is for one object. For more of them put them in a group and say group: true.');
      if (!a.off && !a.template && !a.stops && uids.some(u => !c.p.find(u).move)) throw new AiError('move_along: say stops, or a template.');
      if (a.group && uids.some(u => !c.p.find(u).group)) throw new AiError('move_along: group is for an object that is in a group (command group).');
      const extra = [];
      const put = (s) => ({ ...(s.speed !== undefined ? { speed: s.speed } : {}), ...(s.turn !== undefined ? { turn: s.turn } : {}), ...(s.wait !== undefined ? { wait: s.wait * 1000 } : {}) });
      c.p.updateItems('move_along', uids, (o) => {
        if (a.off) { o.move = null; return; }
        const made = a.template ? routeTemplate(a.template, o, { mode, text: t }) : null, was = made?.move || (o.move ? toRoute(o, mode) : { stops: [{ speed: 3 }], repeat: 'pingpong', start: 'load' });
        if (made) extra.push(...made.areas);
        const stops = a.stops ? [was.stops[0], ...a.stops.map(s => ({
          x: s.at ? s.at[0] : o.x + (s.by?.[0] || 0), y: s.at ? s.at[1] : o.y + (s.by?.[1] || 0), z: s.at ? s.at[2] ?? o.z : o.z + (s.by?.[2] || 0), rx: s.rx ?? o.rx, ry: s.ry ?? o.ry, rz: s.rz ?? o.rz, ...put(s),
        }))] : was.stops;
        o.gate = null;
        o.move = normalizeRoute({ ...was, stops: [{ ...stops[0], ...(a.stops && !o.move ? { speed: a.stops[0].speed } : {}), ...put(first || {}) }, ...stops.slice(1)], ...(a.repeat ? { repeat: a.repeat } : {}), ...(a.start ? { start: a.start } : {}), ...(a.group !== undefined ? { group: a.group } : {}) });
      });
      return extra.length ? [...uids, ...c.add(extra.map(k => ({ ...P.makeArea(k), kind: 'areas', uid: undefined })))] : uids;
    },
  },

  attach: {
    about: 'joins objects to an object or a vehicle, as they stand now, so that they go with it',
    args: { items: ['items!', 'the objects that go with it'], to: ['text', 'the object or vehicle: its uid, or a name given with "as"'], offset: ['any', 'where it goes, [right, forward, up] in meters from the middle of the other (as it stands now)'], rot: ['any', 'its turns [rx, ry, rz] over the ones of the other'],
      turns: ['yes', 'Multiplayer, an object on an object: it turns with it (true)'], off: ['yes', 'they stay by themselves again'] },
    run(c, a) {
      if (a.off) { const uids = c.pick(a.items, { attached: true }); c.p.updateItems('attach', uids, (o) => { if (o.attach) o.attach = null; }); return uids; }
      if (!a.to) throw new AiError('attach: say to.');
      for (const k of ['offset', 'rot']) if (a[k] !== undefined && !(Array.isArray(a[k] = asJson(a[k])) && a[k].length === 3 && a[k].every(Number.isFinite))) throw new AiError(`attach: ${k} is a list of 3 numbers.`);
      if (a.turns === false && sp()) throw new AiError('attach: in the Singleplayer it always turns with it.');
      const to = c.pick(a.to), root = c.p.find(to[0]), kind = c.p.kindOf(to[0]), uids = objectsOf(c, a.items, 'attach').filter(u => u !== to[0]);
      if (to.length !== 1 || !['objects', 'vehicles'].includes(kind)) throw new AiError('attach: to must be one object or vehicle.');
      if (root.attach?.to) throw new AiError(`attach: ${to[0]} is itself attached to ${root.attach.to}.`);
      if (!uids.length) throw new AiError('attach: no other object was said.');
      if (c.p.objects.some(o => uids.includes(o.attach?.to))) throw new AiError('attach: one of these objects has others attached to it.');
      c.p.updateItems('attach', uids, (o) => { o.gate = null; o.move = null; o.attach = { to: to[0], type: kind === 'vehicles' ? 'vehicle' : 'object', ...offsetsFrom(root, o), syncRot: a.turns === false && kind === 'objects' ? 0 : 1, comment: '' };
        if (a.offset) [o.attach.ox, o.attach.oy, o.attach.oz] = a.offset;
        if (a.rot) [o.attach.rx, o.attach.ry, o.attach.rz] = a.rot;
        if (a.offset || a.rot) Object.assign(o, placeFrom(root, o.attach)); });
      return uids;
    },
  },

  place_set: {
    about: 'puts on the map a set (prefab) the user saved',
    args: { name: ['text!', 'the name of the set'], at: ['xy', 'its middle, on the ground; with z, its base is there. Without it: the marked place, or where the user looks'], rz: ['number', 'its turn'], floor: ['number', 'on the surface at this height or under it'] },
    more: async () => { const l = await listPrefabs(true); return l.length ? 'The sets of the user: ' + l.slice(0, 60).map(s => `${quoted(s.name, 60)} (${s.items?.length || 0} items)`).join(', ') + (l.length > 60 ? ', ...' : '') : 'The user saved no set yet.'; },
    async run(c, a) {
      const all = await listPrefabs(true), want = a.name.trim().toLowerCase(), set = all.find(s => s.name === a.name) || all.find(s => s.name.toLowerCase() === want);
      if (!set) throw new AiError(`place_set: there is no set ${JSON.stringify(a.name)}. There are: ${all.slice(0, 40).map(s => s.name).join(', ') || 'none'}.`);
      const at = whereOf(a, 'place_set');
      await c.land.load([[at.x, at.y]], 5, c.job);
      const g = a.at?.length > 2 ? { z: a.at[2] } : c.land.at(at.x, at.y, a.floor ?? null);
      if (!g) throw new AiError('place_set: there is no ground there.');
      const items = await prefabItems(set, a.rz || 0, { x: at.x, y: at.y, z: g.z }, c.p);
      if (!items.length) throw new AiError('place_set: nothing of this set exists in this mode.');
      const out = c.add(items);
      c.trust(out);
      return out;
    },
  },
});

// A key of a gate, by its name on the keyboard or the one the server gives it (KEY_YES)
function keyOf(g, v, side) {
  if (sp()) { const k = readSpKey(v); if (!k) throw new AiError(`gate: ${JSON.stringify(v)} is not a key: "Y", "Enter", "Num5", "F6" or its code.`); g.spKey = k; return; }
  const want = String(v).trim().toUpperCase().replace(/^KEY_/, ''), known = GATE_MP_KEYS.find(k => k[0] === 'KEY_' + want), no = setGateKey(g, { ...(known ? { value: known[0] } : { name: [...new Set(GATE_MP_KEYS.flatMap(k => [k[2], k[3]].flatMap(l => l.split(' / '))))].find(n => n && n.toUpperCase() === want) || v }), side });
  if (no) throw new AiError(`gate: ${JSON.stringify(v)} ${no === 'unknown' ? `is not a key the server reads. They are ${GATE_MP_KEYS.map(k => k[0].slice(4)).join(', ')}` : no === 'foot' ? 'only exists on foot: say by "foot", or also car_key' : 'only exists in a vehicle: say by "vehicle", or as car_key'}.`);
}
function objectsOf(c, v, name) {
  const uids = c.pick(v).filter(u => c.p.kindOf(u) === 'objects');
  if (!uids.length) throw new AiError(`${name}: only objects can have it.`);
  return uids;
}

// ---------------------------------------------------------------------------------------------- textures
// The list of the textures of the game, read when it is not there yet
export async function texturesReady(job) {
  const lib = app.texlib;
  if (lib.state !== 'ready' && !await lib.tryCache()) {
    if (lib.state !== 'loading') lib.startIndex();
    await until(() => lib.state === 'ready' || lib.state === 'error', job, 90000);
  }
  if (lib.state !== 'ready') throw new AiError('The textures of the game could not be read.');
  // the ones of the models of the draft too, which are in no list of the user yet
  const mine = P.modelLibrary.models.filter(m => m.place === 'h').flatMap(m => (m.textures || []).map(name => ({ key: `${customName(m.id)}/${name}`.toLowerCase(), txd: customName(m.id), name, w: 0, h: 0, model: m.id, category: 'Minhas imagens', label: m.label })));
  return { items: [...mine, ...lib.items], find: (txd, name) => { const key = `${txd || ''}/${name || ''}`.toLowerCase(); return mine.find(i => i.key === key) || lib.find(txd, name); } };
}
export async function findTextures(a, job) {
  const lib = await texturesReady(job), out = [];
  if (a.model !== undefined) {
    const slots = await app.models.slots(a.model).catch(() => []);
    if (!slots.length) throw new AiError(`Model ${a.model} could not be read.`);
    out.push(`The parts of ${a.model}, for paint:`, ...slots.slice(0, 16).map((s, i) => `  slot ${i}: ${s?.texture ? `${s.txd}/${s.texture}` : 'no texture'}`));
    if (!a.query && !a.category) return out.join('\n');
  }
  if (!a.query && !a.category) {
    const n = new Map();
    for (const i of lib.items) n.set(i.category, (n.get(i.category) || 0) + 1);
    return `${lib.items.length} textures. Say a query (the names of the files are short and in English: brick, wood, grass, metal, sign) or a category:\n` + [...n].map(([k, v]) => `${k}: ${v}`).join('\n');
  }
  const words = (a.query || '').toLowerCase().split('|').map(s => s.trim().split(/\s+/).filter(Boolean)).filter(w => w.length), cat = a.category?.toLowerCase();
  const found = lib.items.filter(i => (!cat || i.category.toLowerCase() === cat || t(i.category).toLowerCase() === cat) && (!words.length || words.some(w => w.every(k => i.name.toLowerCase().includes(k) || i.txd.toLowerCase().includes(k) || i.label?.toLowerCase().includes(k)))));
  const seen = new Set(), one = found.filter(i => !seen.has(i.name.toLowerCase()) && seen.add(i.name.toLowerCase())), most = Math.min(a.limit || 40, 100);
  if (!one.length) return [...out, 'No texture found. Try other words.'].join('\n');
  return [...out, `${one.length} found${one.length > most ? `, the first ${most}` : ''}:`, ...one.slice(0, most).map(i => `${i.txd}/${i.name}${i.w ? ` ${i.w}x${i.h}` : ''}${i.label ? ` (of the own model ${JSON.stringify(i.label)})` : ''}${i.alpha ? ' see-through parts' : ''}, ${i.category}`)].join('\n');
}
