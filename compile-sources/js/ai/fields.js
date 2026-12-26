// SPDX-License-Identifier: MPL-2.0
// How the AI says the fields of an item. Each argument has the two ways: to put in the item what was said, and to say what the item has (get), so that the list of
// an item uses the same words as the command that changes it. A value the editor would cut to its limits is refused with the limits, never cut in silence.
import { ALL_ANIMATIONS, POPULAR_ANIMATIONS } from '../world/actors.js';
import { app } from '../ui/common.js';
import { WEAPON_NAMES } from '../editor/ompNpc.js';
import { GATE_MP_KEYS, readSpKey, spKeyName } from '../editor/gates.js';
import { WEAPONS } from '../world/spWeapons.js';
import { vehicleName } from '../world/vehicleNames.js';
import { CAR_COLORS } from '../world/vehicleMods.js';
import { AiError } from './link.js';
import { elsewhere } from './draft.js';
import { checkArgs } from './commands.js';
import { num } from './query.js';

export const isSp = () => app.project?.mode === 'sp';
export const modeNow = () => (isSp() ? 'sp' : 'mp');
export const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

// ---------------------------------------------------------------------------------------------- values
export const between = (v, lo, hi, what) => { if (v !== undefined && !(v >= lo && v <= hi)) throw new AiError(`${what} goes from ${lo} to ${hi}.`); return v; };
export const whole = (v, lo, hi, what) => { if (v !== undefined && !(Number.isInteger(v) && v >= lo && v <= hi)) throw new AiError(`${what} is a whole number from ${lo} to ${hi}.`); return v; };

// '#rrggbb' or '#rrggbbaa' as [r, g, b, a]
function rgba(v, alpha = 255) {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(v).trim());
  if (!m) throw new AiError(`${JSON.stringify(v)} is not a color: write it as "#rrggbb", or "#rrggbbaa" for one that is see-through.`);
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : alpha];
}
// The color of a vehicle is a number of the table of the game, which nobody knows by heart: a name or "#rrggbb" gives the nearest one. [name in English,
// in Portuguese, in the Singleplayer (its table goes to 126), in the Multiplayer], each one looked up in the table
const CAR_NAMES = [
  ['black', 'preto', 0, 0], ['white', 'branco', 1, 1], ['gray', 'cinza', 76, 76], ['silver', 'prata', 8, 8], ['red', 'vermelho', 3, 252], ['wine', 'vinho', 47, 47], ['blue', 'azul', 7, 152], ['green', 'verde', 16, 128],
  ['yellow', 'amarelo', 6, 235], ['orange', 'laranja', 6, 246], ['purple', 'roxo', 5, 167], ['pink', 'rosa', 5, 173], ['brown', 'marrom', 49, 49], ['beige', 'bege', 89, 89], ['gold', 'dourado', 6, 236], ['cyan', 'ciano', 2, 155],
  ['light blue', 'azul claro', 7, 194], ['dark blue', 'azul escuro', 62, 62], ['light green', 'verde claro', 16, 210], ['dark green', 'verde escuro', 74, 213], ['dark gray', 'cinza escuro', 23, 23], ['dark red', 'vermelho escuro', 17, 17],
];
export const CAR_COLOR = 'blue, dark green, silver...; or "#rrggbb"; or its number in the game';
export function carColor(v, what) {
  const most = isSp() ? 126 : 255, s = String(v).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_-]+(?=[a-z])/g, ' ').replace('grey', 'gray');
  if (/^-?\d+$/.test(s)) return whole(Number(s), -1, most, what);
  const known = CAR_NAMES.find(n => n[0] === s || n[1] === s || n[1].replace(/o\b/g, 'a') === s);
  if (known) return known[isSp() ? 2 : 3];
  if (!/^#[0-9a-f]{6}/.test(s)) throw new AiError(`${what}: ${JSON.stringify(v)} is not a color. Say a name (${CAR_NAMES.map(n => n[0]).join(', ')}), "#rrggbb", or its number in the game, 0 to ${most}.`);
  // (a color with no tint does not stand for one that has it)
  const tint = ([r, g, b]) => [r - g, g - b, b - r], want = rgba(s), a = tint(want), size = (t) => Math.hypot(...t);
  const far = (k) => { const b = tint(k); return Math.hypot(k[0] - want[0], k[1] - want[1], k[2] - want[2]) + (size(a) > 40 ? 90 * (1 - (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / ((size(a) * size(b)) || Infinity)) : size(b)); };
  let best = 0;
  for (let i = 1; i <= most; i++) if (far(CAR_COLORS[i]) < far(CAR_COLORS[best])) best = i;
  return best;
}
const hex = (n, d) => (n >>> 0).toString(16).padStart(d, '0');
export const RGBA = (v, alpha) => { const [r, g, b, a] = rgba(v, alpha); return ((r << 24) | (g << 16) | (b << 8) | a) | 0; };
export const RGB = (v) => { const [r, g, b] = rgba(v); return (r << 16) | (g << 8) | b; };
export const ARGB = (v) => { const [r, g, b, a] = rgba(v); return '0x' + [a, r, g, b].map(k => hex(k, 2)).join('').toUpperCase(); };
export const sayRGBA = (n) => { const h = hex(n, 8); return '#' + (h.endsWith('ff') ? h.slice(0, 6) : h); };

const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// The number of a vehicle, from its number or its name
export function vehicleOf(v, where) {
  if (Number.isInteger(v) && v >= 400 && v <= 611) return v;
  const want = plain(v), all = Array.from({ length: 212 }, (_, i) => i + 400), id = all.find(i => plain(vehicleName(i)) === want) ?? all.find(i => want.length > 2 && plain(vehicleName(i)).includes(want));
  if (id === undefined) throw new AiError(`${where}: ${JSON.stringify(v)} is not a vehicle. Use its number (400 to 611) or its name (Infernus, Bus, Maverick).`);
  return id;
}
// The number of a weapon, from its number or its name in English or as the editor writes it
const GUNS = Object.entries(WEAPON_NAMES).map(([k, id]) => [plain(k.slice(7)), id]).concat(WEAPONS.map(w => [plain(w.name.normalize('NFD').replace(/[̀-ͯ]/g, '')), w.id]), [['pistol', 22], ['9mm', 22], ['deserteagle', 24], ['molotov', 18], ['bat', 5], ['parachute', 46], ['camera', 43], ['spraycan', 41], ['fireextinguisher', 42], ['microsmg', 28], ['rocketlauncher', 35], ['combatshotgun', 27]]);
export function weaponOf(v, where, ids = WEAPONS.map(w => w.id)) {
  const id = Number.isInteger(v) ? v : v === 'none' ? 0 : GUNS.find(g => g[0] === plain(v))?.[1];
  if (id !== 0 && !ids.includes(id)) throw new AiError(`${where}: ${JSON.stringify(v)} is not a weapon it can have. They are: ${ids.map(i => `${i} ${gunName(i)}`).join(', ')}.`);
  return id;
}
const gunName = (id) => (Object.entries(WEAPON_NAMES).find(e => e[1] === id)?.[0].slice(7) || { 10: 'DILDO', 11: 'DILDO2', 12: 'VIBRATOR', 13: 'VIBRATOR2', 14: 'FLOWERS', 15: 'CANE', 36: 'HEATSEEKER', 41: 'SPRAYCAN', 42: 'FIREEXTINGUISHER', 43: 'CAMERA', 46: 'PARACHUTE' }[id] || '').toLowerCase();
const LISTED = new Map(), listed = () => { if (!LISTED.size) for (const a of [...ALL_ANIMATIONS, ...POPULAR_ANIMATIONS]) if (!LISTED.has(`${a.lib}/${a.name}`.toLowerCase())) LISTED.set(`${a.lib}/${a.name}`.toLowerCase(), a); return LISTED; };
const animNamed = (lib, name) => listed().get(`${lib}/${name}`.toLowerCase());
// The animations of the game that have all the words (or, when none has, the most of them) in their name or in what they show
export function animsLike(text) {
  // ("smoke" is also "smoking", and "sitting", "sit"; "Big Smoke" and "Sweet" are people)
  const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|e|s)$/, '').replace(/([^aeiouls])\1$/, '$1') : w), words = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1).map(stem), all = [...listed().values()];
  const of = all.map(a => { const s = `${a.lib} ${a.name} ${a.desc || a.label || ''}`.toLowerCase().replace(/\bbig smoke\b/, /big/.test(text) ? '$&' : ''); return [a, words.filter(w => s.includes(w)).length]; }).filter(x => x[1]), top = Math.max(0, ...of.map(x => x[1]));
  return of.filter(x => x[1] === top).map(x => x[0]);
}
export function animOf(v, where) {
  if (v === null || v === 'none' || v === false) return null;
  const a = typeof v === 'object' ? { ...v } : { lib: String(v).split('/')[0], name: String(v).split('/')[1] };
  if (String(a.name || '').includes('/') && !a.lib) [a.lib, a.name] = a.name.split('/');
  if (!a.lib || !a.name) throw new AiError(`${where}: say "LIBRARY/name", as "PED/IDLE_chat", "BEACH/ParkSit_M_loop" or "DANCING/dnce_M_b", or { "lib", "name", "loop": true, "freeze": false, "lock_x", "lock_y", "delta": 4.1, "seconds": 0 }.`);
  const known = animNamed(a.lib, a.name);
  if (!known) throw new AiError(`${where}: the game has no animation ${a.lib}/${a.name}.${animsLike(`${a.lib} ${a.name}`).length ? ` Alike: ${animsLike(`${a.lib} ${a.name}`).slice(0, 8).map(x => `${x.lib}/${x.name}`).join(', ')}.` : ''} editor_action animations finds them by what they show.`);
  Object.assign(a, { lib: known.lib, name: known.name });
  const { lib, name, loop = true, freeze = false, lock_x = false, lock_y = false, delta = 4.1, seconds = 0, ...more } = a;
  if (Object.keys(more).length) throw new AiError(`${where}: an animation has lib, name, loop, freeze, lock_x, lock_y, delta and seconds.`);
  return { lib, name, delta, loop: +!!loop, lockx: +!!lock_x, locky: +!!lock_y, freeze: +!!freeze, time: Math.round(seconds * 1000) };
}
const sayAnim = (a) => (!a ? undefined : a.loop && !a.freeze && !a.lockx && !a.locky && !a.time && a.delta === 4.1 ? `${a.lib}/${a.name}` : { lib: a.lib, name: a.name, loop: !!a.loop, freeze: !!a.freeze, lock_x: !!a.lockx, lock_y: !!a.locky, delta: a.delta, seconds: a.time / 1000 });

// ---------------------------------------------------------------------------------------------- what things point to
const WORD = { objects: 'object', vehicles: 'vehicle', actors: 'person', pickups: 'pickup', labels: '3D text', checkpoints: 'checkpoint', mapIcons: 'map icon', areas: 'area', bounds: 'limit of the world', races: 'race', sequences: 'sequence', gangZones: 'gang zone', textDraws: 'TextDraw' };
export const wordOf = (kinds) => [].concat(kinds).map(k => WORD[k] || k).join(' or ');
// A list or an object that some programs send as its text
export function asJson(v, where) {
  if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return v;
  try { return JSON.parse(v); } catch { throw new AiError(`${where}: ${JSON.stringify(v.slice(0, 60))} is not written as JSON.`); }
}
// The items another thing points to: their ids, a name given with "as", or the name they have in the editor
export function refs(c, v, kinds, where) {
  const { p } = c, out = new Set(), of = [].concat(kinds), is = (u) => of.includes(p.kindOf(u));
  for (const one of [].concat(asJson(v, where))) {
    const got = c.draft?.names.has(one) ? c.draft.names.get(one).filter(is) : is(one) ? [one] : of.flatMap(k => p[k]).filter(o => o.name === one).map(o => o.uid);
    if (!got.length) {
      const far = elsewhere(p, [one]);
      if (far) throw far;
      const all = of.flatMap(k => p[k]);
      throw new AiError(`${where}: there is no ${wordOf(of)} ${JSON.stringify(one)}. ${all.length ? `There are: ${all.slice(0, 12).map(o => (o.name ? `${JSON.stringify(o.name)} (${o.uid})` : o.uid)).join(', ')}${all.length > 12 ? ', ...' : ''}` : 'The project has none: make it first'}. A name given with "as" also works.`);
    }
    for (const u of got) out.add(u);
  }
  return [...out];
}
export function ref(c, v, kinds, where) {
  const l = refs(c, v, kinds, where);
  if (l.length !== 1) throw new AiError(`${where}: say one ${wordOf(kinds)}; ${JSON.stringify(v)} are ${l.length}.`);
  return l[0];
}
// The place where something stands: on the ground (up: so many meters over it), or exactly there when it has a z
export async function spotOf(c, v, where, up = 0) {
  if (v.length > 2) return { x: v[0], y: v[1], z: v[2] };
  await c.land.load([v], 3, c.job);
  const g = c.land.at(v[0], v[1]);
  if (!g) throw new AiError(`${where}: there is no ground at ${num(v[0])}, ${num(v[1])}. Say z too.`);
  // (over a bridge or in a building with floors, the other ground is told)
  const low = c.land.surfaces(v[0], v[1]).filter(s => !s.tree && s.land && s.z < g.z - 2.5).pop();
  if (low) c.note(`${where}: at ${num(v[0])}, ${num(v[1])} there are two grounds, one over the other: it went to z ${num(g.z)}, and the one under it is at z ${num(low.z)}. Say z for the other`);
  return { x: v[0], y: v[1], z: round(g.z + up) };
}

// ---------------------------------------------------------------------------------------------- the two ways of each kind of field
export const two = (set, get) => Object.assign(set, { get });
export const put = (key) => two((v) => ({ [key]: v }), (o) => o[key]);
export const nums = (key, lo, hi) => two((v, w) => ({ [key]: between(v, lo, hi, w) }), (o) => o[key]);
export const ints = (key, lo, hi) => two((v, w) => ({ [key]: whole(v, lo, hi, w) }), (o) => o[key]);
export const secs = (key, lo, hi) => two((v, w) => ({ [key]: Math.round(between(v, lo, hi, w) * 1000) }), (o) => (o[key] ?? 0) / 1000);       // (seconds for the AI, ms in the item)
export const words = (key, most) => two((v, w) => { if (v.length > most) throw new AiError(`${w} has up to ${most} letters, and this one has ${v.length}.`); return { [key]: v }; }, (o) => o[key]);
export const colorA = (key, alpha) => two((v) => ({ [key]: RGBA(v, alpha) }), (o) => (Number.isFinite(o[key]) ? sayRGBA(o[key]) : undefined));
export const color = (key) => two((v) => ({ [key]: RGB(v) }), (o) => (Number.isFinite(o[key]) ? '#' + hex(o[key] & 0xFFFFFF, 6) : undefined));
export const vehicle = (key) => two((v, w) => ({ [key]: vehicleOf(v, w) }), (o) => o[key]);
export const vehicleList = (key, most) => two((v, w) => { const l = [].concat(v); if (l.length > most) throw new AiError(`${w}: up to ${most}.`); return { [key]: l.map(x => vehicleOf(x, w)) }; }, (o) => o[key]);
export const intList = (key, lo, hi, most = 64) => two((v, w) => { const l = [].concat(v); if (l.length > most) throw new AiError(`${w}: up to ${most}.`); for (const x of l) whole(x, lo, hi, w); return { [key]: l }; }, (o) => o[key]);
export const weapon = (key, ids) => two((v, w) => ({ [key]: weaponOf(v, w, ids) }), (o) => o[key]);
export const anim = (key) => two((v, w) => ({ [key]: animOf(v, w) }), (o) => sayAnim(o[key]));
export const one = (key, kinds) => two((v, w, c) => ({ [key]: v === 'none' ? '' : ref(c, v, kinds, w) }), (o) => o[key] || undefined);
export const many = (key, kinds) => two((v, w, c) => ({ [key]: v === 'none' ? [] : refs(c, v, kinds, w) }), (o) => o[key]);
export const spot = (keys = ['x', 'y', 'z'], up = 0) => two(async (v, w, c) => { const q = await spotOf(c, v, w, up); return { [keys[0]]: q.x, [keys[1]]: q.y, [keys[2]]: q.z }; }, (o) => keys.map(k => round(o[k] || 0)));
// A key of the player, by its name on the keyboard of the PC: the one of the game (Singleplayer) or the one the server reads (Multiplayer)
export const key = (mpKey, spKey) => two((v, w) => {
  if (isSp()) { const k = readSpKey(String(v)); if (!k) throw new AiError(`${w}: ${JSON.stringify(v)} is not a key: "Y", "Enter", "Num5", "F6" or its code.`); return { [spKey]: k }; }
  const want = plain(v), k = GATE_MP_KEYS.find(x => plain(x[0]) === want || plain(x[0].slice(4)) === want || x[1] === v) || GATE_MP_KEYS.find(x => [x[2], x[3]].some(l => l.split(' / ').some(n => n.toLowerCase() === String(v).trim().toLowerCase())));
  if (!k) throw new AiError(`${w}: the server reads only these keys: ${GATE_MP_KEYS.map(x => `${x[0]}${x[2] ? ` (${x[2]})` : ''}`).join(', ')}.`);
  return { [mpKey]: k[0] };
}, (o) => (isSp() ? spKeyName(o[spKey]) : o[mpKey]));

// ---------------------------------------------------------------------------------------------- a list of arguments
// A list is { argument: [type, about, its two ways, 'sp' | 'mp' (the mode it is only in)] }
export const hereOf = (spec) => Object.fromEntries(Object.entries(spec).filter(([, s]) => !s[3] || s[3] === modeNow()));
export const sayOf = (spec) => Object.entries(hereOf(spec)).map(([k, [type, about]]) => `${k}${type.endsWith('!') ? ' (needed)' : ''}${type.includes('|') ? ' ' + type.replace('!', '') : ''}${about ? ` (${about.replace(/^\((.*)\)$/, '$1')})` : ''}`).join('; ');
// The fields of an item, from what was said about it
export async function fieldsOf(spec, o, where, c) {
  const have = hereOf(spec), out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new AiError(`${where}: write it as { "name": value }.`);
  for (const k of Object.keys(o)) if (spec[k] && !have[k]) throw new AiError(`${where}: "${k}" is only in the ${spec[k][3] === 'sp' ? 'Singleplayer' : 'Multiplayer'}.`);
  // (some programs send a list or an object as its text)
  for (const [k, v] of Object.entries(o)) if (have[k]?.[0].startsWith('any')) o[k] = asJson(v, `${where}: ${k}`);
  checkArgs(where, have, o);
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && have[k][2]) Object.assign(out, await have[k][2](v, `${where}: ${k}`, c));
  return out;
}
// What an item has that is not as a new one (base) comes, in the words of the command
export function sayFields(spec, o, base) {
  const out = {}, text = (v) => JSON.stringify(v, (_, x) => (typeof x === 'number' ? round(x) : x));
  for (const [k, s] of Object.entries(hereOf(spec))) {
    const v = s[2]?.get?.(o);
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (base && text(v) === text(s[2].get(base)))) continue;
    out[k] = typeof v === 'number' ? round(v) : v;
  }
  return out;
}
