// SPDX-License-Identifier: MPL-2.0
// The people the server moves (the NPCs of the open.mp), for the AI: a person of the map becomes one, and walks, drives, follows, guards, fights, talks. The data is
// the one of the panel (normalizeNpc in editor/ompNpc.js), with every field it has; the way by the streets is the one of the panel too (editor/npcRoute.js).
import { WEAPONS } from '../world/spWeapons.js';
import { cleanNpcName, FIGHT_STYLES, newNpc, normalizeAction, normalizeNpc, NPC_ACTIONS, NPC_DAMAGE, NPC_LOOPS, NPC_MODES, NPC_MOVE_TYPES, projectNpcs, SPECIAL_ACTIONS } from '../editor/ompNpc.js';
import { streetRoute } from '../editor/npcRoute.js';
import { AiError } from './link.js';
import { COMMANDS, fitArg } from './commands.js';
import { FILE_ABOUT, userFiles } from './files.js';
import { fileText, recordingName } from '../ui/ompNpcInspector.js';
import { asJson, between, colorA, fieldsOf, ints, nums, one, put, ref, round, sayOf, spotOf, two, weapon, words, sayFields } from './fields.js';

const MOVES = ['walk', 'jog', 'sprint'], GUN_IDS = [0, 10, 11, 12, 13, 14, 15, ...WEAPONS.filter(w => ![43, 46].includes(w.id)).map(w => w.id)];     // (as the panel: no camera and no parachute)
const STYLES = { normal: 4, boxing: 5, kungfu: 6, kneehead: 7, grabkick: 15, elbow: 16 };
const POSES = { none: 0, crouch: 1, jetpack: 2, dance1: 5, dance2: 6, dance3: 7, dance4: 8, hands_up: 10, phone: 11, sit: 12, stop_phone: 13, beer: 20, smoke: 21, wine: 22, sprunk: 23, cuffed: 24, carry: 25, pee: 68 };
const SKILLS = ['pistol', 'silenced', 'deagle', 'shotgun', 'sawnoff', 'combat_shotgun', 'micro_smg', 'mp5', 'ak47', 'm4', 'sniper'];
const listed = (map, known) => Object.entries(map).filter(([, id]) => known.some(k => k[0] === id));
// One of the names of a list, or its number
const named = (key, map, known) => two((v, w) => {
  const l = listed(map, known), hit = l.find(([k, id]) => k === String(v).toLowerCase() || id === v);
  if (!hit) throw new AiError(`${w}: one of ${l.map(e => e[0]).join(', ')}.`);
  return { [key]: hit[1] };
}, (o) => listed(map, known).find(e => e[1] === o[key])?.[0]);
// A number the game may choose by itself: "game" is -1 in the data
const orGame = (key, lo, hi) => two((v, w) => (v === 'game' || v === -1 ? { [key]: -1 } : { [key]: between(v, lo, hi, w) }), (o) => (o[key] < 0 ? undefined : o[key]));
const rec = (key) => two(async (v, w, c) => {
  if (v === 'none') return { [key]: '' };
  if (/^[a-z]:[\\/]/i.test(v)) {                    // (a file of the user: it goes into the project, as in the panel)
    const [f] = await userFiles(w, [{ path: v, kind: 'recording' }], c.job), name = recordingName(f.name);
    c.p.recordings[name] = await fileText(f);
    return { [key]: name };
  }
  const all = Object.keys(c.p.recordings || {}), made = all.includes(v) ? [] : (await fetch('/api/npc/recordings').then(r => r.json()).catch(() => ({}))).recordings || [], one = made.find(r => r.name === v);
  if (one) { c.p.recordings[v] = one.data; return { [key]: v }; }
  if (!all.includes(v)) throw new AiError(`${w}: there is no recording ${JSON.stringify(v)}. ${all.length ? 'There are: ' + all.join(', ') : 'The project has none'}.${made.length ? ` In the test server, made with /gravar: ${made.map(r => r.name).join(', ')}.` : ''} The path of a .rec file of the user works too.`);
  return { [key]: v };
}, (o) => o[key] || undefined);
const say3 = (o, keys) => keys.map(k => round(o[k] || 0, 2));

// ---------------------------------------------------------------------------------------------- what they do at a point of their way
const ENGLISH = {
  ms: 'milliseconds', time: 'milliseconds; 0: until it ends', lib: 'the library', name: 'its name', id: 'its number', delta: 'speed', angle: '0 north, 90 west', shoot: 'shoots too', delay: 'milliseconds between shots, -1: of the weapon', hit: 'hits what is in the way',
  secondary: 'the second strike', seat: '0 drives', state: '0 empty, 1 last bullet, 2 loaded, 3 reloading', dir: '0 to 5000', speed: '', keys: 'the KEY_ numbers added up', ud: 'up and down', lr: 'left and right', dist: 'meters', text: 'up to 120 letters', fromNpc: 'begins where the NPC is', reset: 'back to the usual pose', on: '', loop: '', freeze: '', lockx: '', locky: '',
};
function actSpec(type) {
  const fields = NPC_ACTIONS.find(a => a[0] === type)[2], keys = fields.map(f => f[0]), spec = {};
  if (keys.includes('x')) spec.at = ['xy!', '[x, y, z]; without z, 0.5 m over the ground', two(async (v, w, c) => { const q = await spotOf(c, v, w, 0.5); return { x: q.x, y: q.y, z: q.z }; }, (o) => say3(o, ['x', 'y', 'z']))];
  for (const [k, kind, def] of fields) {
    if ('xyz'.includes(k)) continue;
    const need = kind === 'veh' || kind === 'rec' ? '!' : '', about = type === 'melee' && k === 'time' ? 'milliseconds; -1: one strike' : ENGLISH[k] || '', std = need ? '' : `${about ? ' ' : ''}(${kind === 'b' ? !!def : def})`;
    spec[k] = kind === 'veh' ? ['text!', 'a vehicle of the project', one(k, 'vehicles')] : kind === 'rec' ? ['text!', 'the name of a recording', rec(k)] : kind === 'weapon' ? ['any', 'number or name' + std, weapon(k, GUN_IDS)] : kind === 'skin' ? ['whole', '0 to 311' + std, ints(k, 0, 311)]
      : kind === 'special' ? ['any', listed(POSES, SPECIAL_ACTIONS).map(e => e[0]).join(', '), named(k, POSES, SPECIAL_ACTIONS)] : kind === 'move' ? [NPC_MOVE_TYPES.join('|'), '(auto)', put(k)] : kind === 'wstate' ? ['whole', about + std, ints(k, 0, 3)] : kind === 'gear' ? ['down|up', '(down)', two((v) => ({ [k]: +(v === 'up') }), (o) => (o[k] ? 'up' : 'down'))]
        : kind === 'b' ? ['yes', about + std, two((v) => ({ [k]: v ? 1 : 0 }), (o) => !!o[k])] : kind === 's' ? ['text', about + (type === 'anim' ? std : ''), words(k, 120)] : kind === 'i' ? ['whole', about + std, put(k)] : ['number', about + std, put(k)];
  }
  return spec;
}
async function actsOf(v, at, c) {
  const l = v === 'none' || v === undefined || v === null ? [] : [].concat(asJson(v, at)), out = [];
  if (l.length > 32) throw new AiError(`${at}: up to 32 actions at a point.`);
  for (const [i, a] of l.entries()) {
    const { do: said, ...args } = typeof a === 'string' ? { do: a } : a || {}, type = NPC_ACTIONS.find(k => k[0].toLowerCase() === String(said).toLowerCase())?.[0], w = `${at}, action ${i + 1}`;
    if (!type) throw new AiError(`${w}: "do" is one of ${NPC_ACTIONS.map(k => k[0]).join(', ')}.`);
    const f = await fieldsOf(actSpec(type), args, `${w} (${type})`, c);
    out.push(normalizeAction({ t: type, ...f }));
  }
  return out;
}
const sayAct = (a) => ({ do: a.t, ...sayFields(actSpec(a.t), a, normalizeAction({ t: a.t })) });
const POINT = { at: ['xy!', ''], stop: ['number', 'how near counts as there, meters, 0.05 to 50 (0.2; a driver 2)', nums('stop', 0.05, 50)], acts: ['any', 'what they do there, one after the other: [{ "do": "wait", "ms": 2000 }]', two(async (v, w, c) => ({ acts: await actsOf(v, w, c) }), (o) => o.acts.map(sayAct))] };
async function pointsOf(v, where, c, car) {
  const out = [];
  for (const [i, q] of v.entries()) {
    const { at, ...o } = Array.isArray(q) ? { at: q } : q, w = `${where}, point ${i + 1}`;
    if (at === undefined) throw new AiError(`${w}: say at.`);
    const s = await spotOf(c, fitArg('xy', at) || [], w, 1), f = await fieldsOf({ stop: POINT.stop, acts: POINT.acts }, o, w, c);
    out.push({ x: s.x, y: s.y, z: s.z, stop: car ? 2 : 0.2, acts: [], ...f });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- everything the panel of a NPC has
const METERS = (key, lo, hi, about) => ['number', `meters, ${lo} to ${hi}${about}`, nums(key, lo, hi)];
const HOW = (key, about) => [MOVES.join('|'), about, put(key)];
const SPEC = {
  name: ['text', 'its name in the server, 3 to 24 letters and numbers, for one person', two((v, w) => { if (cleanNpcName(v) !== v || v.length < 3) throw new AiError(`${w} has 3 to 24 letters, numbers and []()$@._=, with no space.`); return { name: v }; }, (o) => o.name)],
  mode: [NPC_MODES.join('|'), 'idle: stands there; path: goes along points; wander: walks or drives along the streets; guard: stands and attacks who comes near; follow: goes after a player; playback: plays a recording (idle)', put('mode')],
  move: [NPC_MOVE_TYPES.join('|'), '(auto: walks, or drives in a vehicle)', put('moveType')], speed: ['number', 'meters per second, 0 to 100 (0: of the way it moves)', nums('speed', 0, 100)], loop: [NPC_LOOPS.join('|'), 'path: back to the first point, there and back, or one time (loop)', put('loop')], smooth: METERS('smooth', 0, 20, ': rounds the corners of the way (0)'),
  start: ['seen|create', 'begins when a player sees it, or at once (seen)', put('startWhen')], vehicle: ['any', 'the vehicle of the project it is in: its id or name, or { "to": it, "seat": 0, "siren": false, "health": 1000 }; none. Seat 0 drives. For path, wander, follow and playback', two((v, w, c) => {
    if (v === 'none') return { vehicle: null };
    const { to, seat = 0, siren = false, health = 1000, ...more } = typeof v === 'object' ? v : { to: v };
    if (Object.keys(more).length || !to) throw new AiError(`${w}: { "to": the vehicle, "seat": 0 to 10, "siren": true, "health": 1000 }.`);
    return { vehicle: { uid: ref(c, to, 'vehicles', w), seat: ints('seat', 0, 10)(seat, `${w}, seat`).seat, siren: !!siren, health: between(health, 0, 100000, `${w}, health`) } };
  }, (o) => (o.vehicle ? { to: o.vehicle.uid, seat: o.vehicle.seat, siren: o.vehicle.siren, health: o.vehicle.health } : undefined))],
  on: ['any', 'stands on a vehicle or an object that moves, and goes with it: { "to": it, "offset": [0, 0, 1] }; none', two((v, w, c) => {
    if (v === 'none') return { surf: null };
    const { to, offset = [0, 0, 1], ...more } = typeof v === 'object' ? v : { to: v };
    if (Object.keys(more).length || !to || !Array.isArray(offset) || offset.length !== 3) throw new AiError(`${w}: { "to": the vehicle or object, "offset": [x, y, z] }.`);
    const uid = ref(c, to, ['vehicles', 'objects'], w);
    return { surf: { type: c.p.kindOf(uid) === 'objects' ? 'object' : 'vehicle', uid, ox: offset[0], oy: offset[1], oz: offset[2] } };
  }, (o) => (o.surf ? { to: o.surf.uid, offset: say3(o.surf, ['ox', 'oy', 'oz']) } : undefined))],
  limit: ['free|radius|area', 'wander: how far it goes (free)', put('wanderLimit')], radius: ['number', 'wander, limit radius: meters, 10 to 6000 (100)', nums('wanderRadius', 10, 6000)],
  area: ['any', 'wander, limit area: two corners across, [[x, y], [x, y]]', two((v, w) => {
    if (!Array.isArray(v) || v.length !== 2 || !v.flat().every(Number.isFinite)) throw new AiError(`${w}: [[x, y], [x, y]].`);
    return { area: { x1: Math.min(v[0][0], v[1][0]), y1: Math.min(v[0][1], v[1][1]), x2: Math.max(v[0][0], v[1][0]), y2: Math.max(v[0][1], v[1][1]) }, wanderLimit: 'area' };
  }, (o) => (o.area ? [[o.area.x1, o.area.y1], [o.area.x2, o.area.y2]] : undefined))], lane: METERS('lane', 0, 10, ' to the right of the middle of the road, for who drives (2.5)'),
  recording: ['text', `playback: the name of a recording of the project or of the test server (made there with /gravar), or a file .rec of the user. ${FILE_ABOUT.replace('C:/maps/tower.glb', 'C:/server/walk.rec')}`, rec('rec')], recording_here: ['yes', 'it begins where the NPC is (true)', put('recFromNpc')], recording_loop: ['yes', '(true)', put('recLoop')], recording_preload: ['yes', 'read when the server starts (false)', put('recPreload')],
  look: ['yes', 'turns to who comes near (false)', put('look')], range: METERS('range', 1, 300, ' from which it sees a player (20)'), follow_dist: METERS('followDist', 0.5, 50, ' it keeps from who it follows (2)'), follow_range: METERS('followRange', 5, 1000, ' it looks for a player to follow in (150)'),
  weapon: ['any', 'number or name, or none', weapon('weapon', GUN_IDS)], ammo: ['any', '0 to 99999, or "infinite" (infinite)', two((v, w) => (v === 'infinite' ? { infiniteAmmo: true } : { infiniteAmmo: false, ...ints('ammo', 0, 99999)(v, w) }), (o) => (o.infiniteAmmo ? 'infinite' : o.ammo))], clip: ['any', 'bullets in the weapon now, or "game" (game)', orGame('clip', 0, 9999)], clip_size: ['any', 'bullets that fit in it, or "game"', orGame('clipSize', 0, 9999)],
  reload: ['yes', '(true)', put('reload')], reload_ms: ['any', 'to reload, 0 to 60000, or "game"', orGame('reloadTime', 0, 60000)], shoot_ms: ['any', 'between shots, 0 to 60000, or "game"', orGame('shootTime', 0, 60000)], accuracy: ['any', '0 to 1, or "game"', orGame('accuracy', 0, 1)],
  skills: ['any', `of each weapon, 0 to 999: { "ak47": 999 }. They are ${SKILLS.join(', ')}`, two((v, w) => {
    const no = typeof v === 'object' && v ? Object.keys(v).find(k => !SKILLS.includes(k)) : '';
    if (no !== undefined) throw new AiError(`${w}: { "ak47": 999 }, with ${SKILLS.join(', ')}.`);
    return { skills: SKILLS.map(k => (v[k] === undefined ? -1 : ints('s', -1, 999)(v[k], `${w}, ${k}`).s)) };
  }, (o) => { const l = SKILLS.map((k, i) => [k, o.skills[i]]).filter(e => e[1] >= 0); return l.length ? Object.fromEntries(l) : undefined; })],
  on_damage: [NPC_DAMAGE.join('|'), 'when someone shoots it: nothing, attacks them, runs away (none)', put('onDamage')], damage: ['number', 'the damage it takes is multiplied by this, 0.05 to 100 (1)', nums('dmgMult', 0.05, 100)], armour: ['number', '0 to 100 (0)', nums('armour', 0, 100)], respawn: ['whole', 'seconds until it is back after dying, 0 to 3600 (10; 0: stays dead)', ints('respawn', 0, 3600)],
  chase: ['yes', 'goes after who it fights (true)', put('chase')], chase_move: HOW('chaseMove', '(jog)'), chase_ms: ['whole', 'how often it looks where they are, 100 to 5000 (500)', ints('chaseUpdate', 100, 5000)], give_up: METERS('giveUp', 0, 1000, ' from them it stops the chase at (0: by itself)'), leash: METERS('leash', 0, 1000, ' it goes from where the fight began (0: no limit)'), return_move: HOW('returnMove', 'back to its place (walk)'),
  shoot_dist: METERS('shootDist', 1, 100, ' it shoots from (8)'), shoot_walking: ['yes', 'shoots while walking (false)', two((v) => ({ aimMove: v ? 'walk' : 'stop' }), (o) => o.aimMove === 'walk')], shoot_delay: ['any', 'milliseconds between its shots in a fight, 0 to 10000, or "game"', orGame('shootDelay', 0, 10000)], aim_at: ['body|head|legs', '(body)', put('aimAt')], no_ammo: ['melee|flee|stay', 'with no bullets left (melee)', put('noAmmo')],
  fight_style: ['any', `${listed(STYLES, FIGHT_STYLES).map(e => e[0]).join(', ')} (normal)`, named('fightStyle', STYLES, FIGHT_STYLES)], melee: ['normal|special|mix', 'its strikes (mix)', put('meleeKind')], melee_ms: ['any', 'between strikes, 0 to 10000, or "game"', orGame('meleeTime', 0, 10000)], melee_reach: METERS('meleeReach', 0.8, 3, ' (1.3)'),
  flee_move: HOW('fleeMove', '(sprint)'), flee_dist: METERS('fleeDist', 3, 300, ' it runs away (25)'), flee_alert: ['number', 'seconds on the alert after it, 0 to 600 (0)', nums('fleeAlert', 0, 600)], flee_wait: ['number', 'seconds until it goes back to what it did, 0 to 600', nums('fleeWait', 0, 600)],
  pose: ['any', `a special action: ${listed(POSES, SPECIAL_ACTIONS).map(e => e[0]).join(', ')} (none)`, named('special', POSES, SPECIAL_ACTIONS)], bubble: ['text', 'what stands over its head, up to 120 letters', words('bubble', 120)], bubble_color: ['text', '"#rrggbb"', colorA('bubbleColor')], bubble_dist: METERS('bubbleDist', 1, 200, ' it is read from (20)'),
  marker: ['yes', 'on the radar (false)', put('marker')], color: ['text', '"#rrggbb" on the radar', colorA('color')], interior: ['whole', '0 to 255 (0)', ints('interior', 0, 255)],
};
export const sayNpc = (n) => ({ ...sayFields(SPEC, n, { ...normalizeNpc({}), name: '' }), ...(n.points.length ? { points: n.points.map(q => ({ at: say3(q, ['x', 'y', 'z']), ...sayFields({ stop: POINT.stop, acts: POINT.acts }, q, { stop: 0.2, acts: [] }) })) } : {}) });
const WAYS = {
  points: ['list', '[{ "at": [x, y], "acts": [{ "do": "wait", "ms": 2000 }] }, [x, y], ...]: its way, instead of the one it has; it begins at the first one. Up to 2000', null], more_points: ['list', 'the same, at the end of the way it has', null], streets_to: ['any', 'at the end of its way: by the streets of the game (or their sidewalks, on foot) to this place, [x, y], or to each of these, [[x, y], ...]', null],
};

COMMANDS.npc = {
  about: 'makes people of the map walk, drive, shoot, follow, guard or talk (NPCs of the open.mp server; in a SA-MP server they only stand there)', only: 'mp',
  args: { items: ['items!', 'people (add_people)'], ...SPEC, ...WAYS, off: ['yes', 'they only stand there again'] },
  more: async () => `A point of the way takes: ${sayOf(POINT)}.\n  What they do at a point:\n` + NPC_ACTIONS.map(a => `  ${a[0]}${Object.keys(actSpec(a[0])).length ? ': ' + sayOf(actSpec(a[0])) : ''}`).join('\n') + '\n  Skin, place, health, world and the anim of who stands there are of the person: change.',
  async run(c, a) {
    const { items, off, points, more_points, streets_to, ...said } = a, uids = c.pick(items), bad = uids.find(u => c.p.kindOf(u) !== 'actors');
    if (bad) throw new AiError(`npc: ${bad} is not a person. Put people with add_people first.`);
    if (off) { c.p.updateItems('npc', uids, (o) => { o.npc = null; }); return uids; }
    const places = !streets_to ? [] : fitArg('area', Array.isArray(streets_to) && !Array.isArray(streets_to[0]) && typeof streets_to[0] !== 'object' ? [streets_to] : streets_to);
    if (!Array.isArray(places) || !places.every(q => Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite))) throw new AiError('npc: streets_to is [x, y], or a list of them.');
    if (said.name && uids.length > 1) throw new AiError('npc: a name is for one person.');
    const f = await fieldsOf(SPEC, said, 'npc', c), used = new Set(projectNpcs(c.p).filter(o => !uids.includes(o.uid)).map(o => o.npc.name.toLowerCase())), next = new Map();
    if (f.name && used.has(f.name.toLowerCase())) throw new AiError(`npc: there is another NPC called ${f.name}.`);
    if (f.wanderLimit === undefined && f.wanderRadius) f.wanderLimit = 'radius';
    for (const [i, u] of uids.entries()) {
      const o = c.p.find(u), was = o.npc || newNpc(o, used), n = { ...JSON.parse(JSON.stringify(was)), ...f }, where = uids.length > 1 ? `npc, person ${i + 1}` : 'npc';
      used.add(n.name.toLowerCase());
      if ((points || more_points || streets_to) && f.mode === undefined && n.mode !== 'path') n.mode = 'path';
      const car = n.vehicle?.seat === 0;
      if (n.vehicle && ['idle', 'guard'].includes(n.mode)) { if (f.vehicle) throw new AiError(`${where}: in a vehicle its mode is path, wander, follow or playback.`); n.vehicle = null; }
      if (points) n.points = await pointsOf(points, where, c, car);
      if (more_points) n.points = [...n.points, ...await pointsOf(more_points, where, c, car)];
      for (const to of places) {
        const v = car ? c.p.find(n.vehicle.uid) : null, from = n.points.at(-1) || (v ? { x: v.x, y: v.y, z: v.z } : { x: o.x, y: o.y, z: o.z }), way = await streetRoute(from, await spotOf(c, to, where, 1), car, n.lane).catch(() => null);
        c.job.check();
        if (!way?.length) throw new AiError(`${where}: there is no way by the streets to ${to.slice(0, 2).join(', ')}.`);
        n.points.push(...way.map(q => ({ x: q.x, y: q.y, z: q.z, stop: car ? 2 : 0.4, acts: [] })));
      }
      if (n.points.length > 2000) throw new AiError(`${where}: its way would have ${n.points.length} points, and it takes up to 2000.`);
      if (n.mode === 'path' && !n.points.length) throw new AiError(`${where}: a path needs points or streets_to.`);
      if (n.mode === 'playback' && !n.rec) throw new AiError(`${where}: playback needs a recording.`);
      if (n.wanderLimit === 'radius' && !(n.wanderRadius > 0)) n.wanderRadius = 100;
      if (n.wanderLimit === 'area' && !n.area) throw new AiError(`${where}: limit area needs area.`);
      next.set(u, normalizeNpc(n));
    }
    c.p.updateItems('npc', uids, (o) => { o.npc = next.get(o.uid); });
    const all = projectNpcs(c.p).length;
    if (all > 900) c.note(`the project has now ${all} NPCs, and each one takes the place of a player in the server (1000 at most)`);
    if (c.p.server === 'samp') c.note('this project is for a SA-MP server, where NPCs only stand there; they move in an open.mp server');
    return uids;
  },
};
