// SPDX-License-Identifier: MPL-2.0
// What happens to the player, as the AI says it: the actions of the areas, of the sequences and, in the Singleplayer, of the pickups and checkpoints and of their
// menus, and the triggers of the areas. The data is the one of the panels (makeAction, makeTrigger, makeMenu); what an action points to (a gate, a camera, an area)
// is looked for in the draft, so an action never points to nothing.
import * as P from '../editor/project.js';
import { ACTION_MODES, AREA_ONLY, LASTING, actionInMode, areaActionOk } from '../editor/areas.js';
import { isGate } from '../editor/gates.js';
import { isRoute, routeStops, ROUTE_OPS } from '../editor/moveRoute.js';
import { seqActionOk } from '../editor/sequences.js';
import { AiError } from './link.js';
import { fitArg } from './commands.js';
import { asJson, fieldsOf, hereOf, intList, ints, isSp, key, many, modeNow, nums, one, put, ref, RGBA, round, sayOf, sayRGBA, secs, spot, two, vehicle, vehicleList, weapon, words, sayFields } from './fields.js';

const stat = (lo) => ({ value: ['whole', `${lo} to 1000 (1000)`, ints('statValue', lo, 1000)] });
const BLASTS = { grenade: 0, molotov: 1, rocket: 2, car: 4 };
const VISIBLE = ['objects', 'pickups', 'labels', 'mapIcons', 'actors', 'vehicles'];         // (what the action "items" shows and hides)
const mover = (v, w, c) => {
  const u = ref(c, v, 'objects', w), o = c.p.find(u);
  if (!isGate(o) && (isSp() || !o.move)) throw new AiError(`${w}: ${u} is not a gate. Make it one first with the command gate.`);
  return { target: u };
};
const router = (v, w, c) => {
  const u = ref(c, v, 'objects', w), o = c.p.find(u);
  if (!isRoute(o) || isGate(o) || o.attach) throw new AiError(`${w}: ${u} does not move along stops. Make it move first with move_along.`);
  return { target: u };
};
export function cameraOf(v, w, c) {
  const { shots, paths } = c.p.cameras, all = [...shots, ...paths], k = all.find(x => x.id === v) || all.find(x => x.name === v);
  if (!k) throw new AiError(`${w}: there is no camera ${JSON.stringify(v)}. ${all.length ? 'There are: ' + all.map(x => x.name).join(', ') : 'Make it first with the command cameras'}.`);
  return k.id;
}
export const cameraField = (field) => two((v, w, c) => ({ [field]: v === 'none' ? '' : cameraOf(v, w, c) }), (o) => o[field] || undefined);

// What each action takes besides its type. The last word, run: only where actions run one after the other (areas and sequences)
const TEXT = 'up to 200 letters. Colors ~r~ ~g~ ~b~ ~y~ ~p~ ~w~, back to normal ~s~, new line ~n~';
const TAKES = {
  message: { text: ['text!', `${TEXT}. {speed}: their speed, {area}: the name of the area; in the Multiplayer {player}: their name`, words('text', 200)], seconds: ['number', 'on the screen, 0.1 to 600 (3)', secs('time', 0.1, 600), null, 'run'], style: ['whole', 'the style of the GameText, 0 to 6 (3)', ints('gtStyle', 0, 6), 'mp', 'run'], box: ['yes', 'in the black help box of the game', two((v) => ({ msgStyle: v ? 'box' : 'text' }), (o) => o.msgStyle === 'box'), 'sp'] },
  chat: { text: ['text!', 'a line of the chat, up to 144 letters', words('text', 144)], color: ['text', '"#rrggbb" (white)', two((v) => ({ color: RGBA(v) >>> 0 }), (o) => sayRGBA(o.color))] },
  health: { amount: ['whole', 'to add, 1 to 1000; 0 fills it (0)', ints('heal', 0, 1000), null, 'run'] },
  armour: { amount: ['whole', '1 to 250 (100)', ints('amount', 1, 250)] },
  money: { amount: ['whole!', 'dollars', ints('amount', 1, 99999999)] },
  weapon: { weapon: ['any!', 'its number or name: "m4", "deagle", "knife"', weapon('weapon')], ammo: ['whole', '1 to 99999 (200)', ints('ammo', 1, 99999)] },
  wanted: { stars: ['whole', '0 to 6 (0: none)', ints('stars', 0, 6)], how: ['set|add|sub|max', 'set this level, give stars, take stars, or never over this level (set)', put('wantedOp')] },
  teleport: { to: ['xy!', '[x, y, z], z 1 m over the floor; without z, on the ground', spot(undefined, 1)], rz: ['number', 'the way they face, 0 north, 90 west', put('rot')], interior: ['whole', 'the interior number, 0 outside (query_map interiors gives it) (0)', ints('interior', 0, 255)], world: ['whole', 'virtual world (0)', ints('world', 0, 2147483647), 'mp'] },
  vehicle: { model: ['any!', 'number or name; it appears with the player in it', vehicle('model')] },
  skin: { skin: ['whole!', '0 to 311', two((v, w) => { if (isSp() && !P.spSkinOk(v)) throw new AiError(`${w}: the player cannot wear skin ${v} in the Singleplayer (the game crashes): not 1 to 6, 8, 42, 65, 74, 86, 119, 149, 208, 265 to 273, and none over 288.`); return ints('skin', 0, 311)(v, w); }, (o) => o.skin)] },
  weather: { weather: ['whole!', '0 to 45', ints('weather', 0, 45)] },
  time: { hour: ['whole!', '0 to 23', ints('hour', 0, 23)], minute: ['whole', '0 to 59 (0)', ints('minute', 0, 59)] },
  explosion: { of: [Object.keys(BLASTS).join('|'), '(grenade)', two((v) => ({ explosion: BLASTS[v] }), (o) => Object.keys(BLASTS).find(k => BLASTS[k] === o.explosion))] },
  statFat: stat(0), statMuscle: stat(0), statStamina: stat(0), statLung: stat(0), statMaxHealth: stat(569), statRespect: stat(0), statSex: stat(0),
  proof: { on: ['yes', 'false: takes damage again (true)', put('on')] },
  speed: { max: ['whole!', 'km/h, 0 to 400 (0: no limit)', ints('speed', 0, 400)] },
  sound: { sound: ['whole!', 'the number of a sound of the game', ints('sound', 0, 99999)] },
  audio: { url: ['text!', 'http:// or https:// of a music or a radio', two((v, w) => { if (!/^https?:\/\/\S+$/i.test(v)) throw new AiError(`${w} begins with http:// or https://.`); return words('url', 250)(v, w); }, (o) => o.url)], distance: ['number', 'meters it is heard from; 0: everywhere (0)', nums('dist', 0, 10000)] },
  gate: { target: ['text!', 'the gate: its id, or a name given with "as"', two(mover, (o) => o.target || undefined)], how: [P.GATE_OPS.join('|'), '(open)', put('gateOp')] },
  route: { target: ['text!', 'an object that moves along stops (move_along)', two(router, (o) => o.target || undefined)], how: [ROUTE_OPS.join('|'), 'start or go back, stop at the next stop, go to the next stop, go to stop (start)', put('routeOp')], stop: ['whole', 'with how "goto": 1 is where the object stands, 2 the first of its stops', two((v, w) => ({ stop: ints('n', 1, 32)(v, w).n - 1 }), (o) => o.stop + 1)] },
  camera: { camera: ['text', 'the name of a camera or of a camera path of the project (command cameras)', cameraField('cam'), 'mp'], at: ['xy', 'or [x, y, z] of the camera', spot(undefined, 2)], look: ['xy', 'and [x, y, z] it looks at', spot(['lx', 'ly', 'lz'])], seconds: ['number', 'then it goes back to the player, 0.1 to 600 (3)', secs('time', 0.1, 600)] },
  density: { cars: ['number', '0 to 5, 1: normal (0.2)', nums('cars', 0, 5)], people: ['number', '0 to 5, 1: normal (0.2)', nums('peds', 0, 5)] },
  items: { items: ['items!', 'what to show or hide', many('items', VISIBLE)], show: ['yes', 'false: hides them (true)', put('on')] },
  boundsSet: { limits: ['text!', 'the name of limits of the world (command world_limits)', one('bound', 'bounds')] },
};
const MORE = { wait: ['number', 'seconds before it, 0 to 600 (0)', secs('wait', 0, 600)] };
const PRICE = { price: ['whole', 'what the player pays for it (0)', ints('price', 0, 99999999)], text: ['text', `a message with it, ${TEXT}`, words('text', 200)], box: TAKES.message.box };

// where: 'area', 'seq' (a sequence), 'item' (a pickup or a checkpoint of the Singleplayer) or 'menu' (an option of its menu)
const runs = (where) => where === 'area' || where === 'seq';
export const typesIn = (where) => Object.keys(ACTION_MODES).filter(k => (where === 'area' ? areaActionOk(k, modeNow()) : where === 'seq' ? seqActionOk(k, modeNow()) : k !== 'none' && actionInMode(k, 'sp') && !AREA_ONLY.has(k)));
function takes(type, where) {
  const own = Object.fromEntries(Object.entries(TAKES[type] || {}).filter(([, s]) => runs(where) || s[4] !== 'run'));
  return {
    ...(runs(where) ? {} : PRICE), ...(where === 'item' ? { once: ['yes', 'only one time', put('once')] } : {}), ...(where === 'menu' ? { label: ['text!', `its name in the menu, up to ${P.MENU_TEXT_MAX} plain letters`, words('label', P.MENU_TEXT_MAX)] } : {}),
    ...own, ...(runs(where) ? MORE : {}), ...(where === 'area' && LASTING.has(type) ? { until_leave: ['yes', 'ends when they leave the area (true)', put('untilLeave')] } : {}),
  };
}
const HINT = { disarm: 'no weapon in the hand', ammo: 'fills the ammunition', skills: 'all weapon skills', repair: 'the vehicle', flip: 'the vehicle back on its wheels', nitro: 'in the vehicle', push: 'out of the area', save: 'the window to save the game', audioStop: 'stops the music', boundsClear: 'no limits of the world', hungerOff: 'never hungry' };
// What an AI reads to write one (find_commands)
export const actionsText = (where) => `The types of an action, as { "type": "money", "amount": 500 }${runs(where) ? '. All of them also take wait (seconds before it)' : `. All of them also take price, text (a message with it), box${where === 'item' ? ', once' : ' and label (needed)'}`}:\n`
  + typesIn(where).map(k => { const s = takes(k, where); for (const m of [...Object.keys(MORE), ...(k === 'message' ? [] : runs(where) ? [] : Object.keys(PRICE)), 'once', 'label']) delete s[m]; return `  ${k}${HINT[k] ? ` (${HINT[k]})` : ''}${Object.keys(hereOf(s)).length ? ': ' + sayOf(s) : ''}`; }).join('\n');

export async function actionOf(v, at, c, where) {
  const { type: said, ...args } = typeof v === 'string' ? { type: v } : v && typeof v === 'object' && !Array.isArray(v) ? v : {}, types = typesIn(where), type = types.find(k => k.toLowerCase() === String(said).trim().toLowerCase());
  if (!type) throw new AiError(`${at}: the type of an action here is one of ${types.join(', ')}.`);
  const f = await fieldsOf(takes(type, where), args, `${at} (${type})`, c), act = P.makeAction({ type, ...f });
  if (type === 'camera' && !act.cam && (args.at === undefined || args.look === undefined)) throw new AiError(`${at} (camera): say ${isSp() ? '' : 'camera, or '}at and look.`);
  if (type === 'route' && args.stop !== undefined) { const n = routeStops(c.p.find(act.target), modeNow()).length; if (act.stop >= n) throw new AiError(`${at} (route): this object has the stops 1 to ${n}.`); }
  if (type === 'items' && isSp() && act.items.some(u => c.p.kindOf(u) !== 'objects')) throw new AiError(`${at} (items): in the Singleplayer only objects are shown and hidden.`);
  return where === 'menu' ? { ...act, label: f.label } : act;
}
export async function actionsOf(v, at, c, where, most = 32) {
  const l = v === undefined || v === null || v === 'none' ? [] : [].concat(asJson(v, at)), out = [];
  if (l.length > most) throw new AiError(`${at}: up to ${most} actions.`);
  for (const [i, a] of l.entries()) out.push(await actionOf(a, `${at}, action ${i + 1}`, c, where));
  return out;
}
export const sayAction = (a, where) => ({ type: a.type, ...sayFields(takes(a.type, where), a, P.makeAction({ type: a.type })) });

// ---------------------------------------------------------------------------------------------- the triggers of an area
const hours = (key) => two((v, w) => ints(key, 0, 23)(v, w), (o) => (o[key] < 0 ? undefined : o[key]));
export const TRIGGER = {
  when: [P.AREA_WHEN.join('|'), 'enter, leave, stay some time, press a key inside, or again and again while inside (enter)', put('when')], seconds: ['number', 'stay: how long; while: how often; 0.5 to 3600 (5)', nums('seconds', 0.5, 3600)],
  key: ['any', 'with when "key": its name on the keyboard (Y)', key('key', 'spKey')], on: ['any|foot|vehicle', '(any)', put('on')], vehicles: ['any', 'only in these: [411, "Bus"]', vehicleList('models', 64)], seat: ['any|driver|passenger', '(any)', put('seat')],
  from_hour: ['whole', 'only from this hour', hours('hourFrom')], to_hour: ['whole', 'to this hour', hours('hourTo')], skins: ['any', 'only with these skins: [105, 106]', intList('skins', 0, 311)], min_speed: ['whole', 'only over these km/h', ints('minSpeed', 0, 400)],
  once: ['yes', 'one time for each player', put('once')], cooldown: ['number', 'seconds until it works again (0)', nums('cooldown', 0, 86400)], actions: ['any!', 'a list of actions, one after the other', two(() => ({}), (o) => o.actions.map(a => sayAction(a, 'area')))],
};
export async function triggersOf(v, at, c) {
  v = typeof v === 'string' ? fitArg('list', v) : v;
  const l = v === 'none' ? [] : [].concat(v ?? []), out = [];
  if (l.length > 16) throw new AiError(`${at}: up to 16 triggers in an area.`);
  for (const [i, r] of l.entries()) {
    const w = `${at}, trigger ${i + 1}`;
    if (!r || typeof r !== 'object') throw new AiError(`${w}: write it as { "when": "enter", "actions": [...] }.`);
    const f = await fieldsOf(TRIGGER, { ...r }, w, c);
    if ((r.from_hour === undefined) !== (r.to_hour === undefined)) throw new AiError(`${w}: say from_hour and to_hour.`);
    if (f.on === undefined && (f.models?.length || (f.seat && f.seat !== 'any'))) f.on = 'vehicle';
    out.push(P.makeTrigger({ ...f, actions: await actionsOf(r.actions, w, c, 'area') }));
  }
  return out;
}
export const sayTrigger = (r) => ({ when: r.when, ...(['stay', 'while'].includes(r.when) ? { seconds: round(r.seconds) } : {}), ...(r.when === 'key' ? { key: TRIGGER.key[2].get(r) } : {}), ...sayFields(Object.fromEntries(Object.entries(TRIGGER).filter(([k]) => !['when', 'seconds', 'key'].includes(k))), r, P.makeTrigger({})) });

// ---------------------------------------------------------------------------------------------- the menu of a pickup or a checkpoint (Singleplayer)
export async function menuOf(v, at, c) {
  if (v === 'none' || v === false) return null;
  const m = typeof v === 'string' ? fitArg('list', v)[0] : v;
  if (!m || typeof m !== 'object' || !Array.isArray(m.options) || !m.options.length) throw new AiError(`${at}: write it as { "title": "Shop", "options": [{ "label": "Armour", "type": "armour", "price": 200 }] }.`);
  for (const k of Object.keys(m)) if (!['title', 'options'].includes(k)) throw new AiError(`${at}: a menu has title and options, not "${k}".`);
  if (m.options.length > P.MENU_MAX) throw new AiError(`${at}: up to ${P.MENU_MAX} options.`);
  const menu = P.makeMenu({ on: true, title: words('title', P.MENU_TEXT_MAX)(String(m.title || ''), `${at}: title`).title, options: await actionsOf(m.options, at, c, 'menu', P.MENU_MAX) });
  const lost = [m.title, ...m.options.map(o => o.label)].filter(s => s && P.menuText(s) !== String(s));
  if (lost.length) c.note(`the menus of the game have only plain letters: ${lost.slice(0, 3).map(s => `${JSON.stringify(s)} became ${JSON.stringify(P.menuText(s))}`).join(', ')}`);
  return menu;
}
export const sayMenu = (m) => (m?.on ? { title: m.title, options: m.options.map(o => ({ label: o.label, ...sayAction(o, 'menu') })) } : undefined);
