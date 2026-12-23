// SPDX-License-Identifier: MPL-2.0
// How the weapons and the blows of the game work, from its own files (data/weapon.dat and data/melee.dat), for the fights of "Test in editor"
// (ui/walkFight.js): how far each one reaches, how much it hurts, how fast it shoots, what is in its clip, the animations and the sounds of each.
const FRAME = 1 / 30;                   // s: the times of both files are in frames of the animations
const text = (u) => fetch(u).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });
const lines = (s) => s.split(/\r?\n/).map(l => l.trim()).filter(l => l && l[0] !== '#');

const NAMES = {
  0: 'UNARMED', 1: 'BRASSKNUCKLE', 2: 'GOLFCLUB', 3: 'NIGHTSTICK', 4: 'KNIFE', 5: 'BASEBALLBAT', 6: 'SHOVEL', 7: 'POOLCUE', 8: 'KATANA', 9: 'CHAINSAW', 10: 'DILDO1', 11: 'DILDO2',
  12: 'VIBE1', 13: 'VIBE2', 14: 'FLOWERS', 15: 'CANE', 16: 'GRENADE', 17: 'TEARGAS', 18: 'MOLOTOV', 22: 'PISTOL', 23: 'PISTOL_SILENCED', 24: 'DESERT_EAGLE', 25: 'SHOTGUN', 26: 'SAWNOFF',
  27: 'SPAS12', 28: 'MICRO_UZI', 29: 'MP5', 30: 'AK47', 31: 'M4', 32: 'TEC9', 33: 'COUNTRYRIFLE', 34: 'SNIPERRIFLE', 35: 'RLAUNCHER', 36: 'RLAUNCHER_HS', 37: 'FTHROWER', 38: 'MINIGUN',
  39: 'SATCHEL_CHARGE', 40: 'DETONATOR', 41: 'SPRAYCAN', 42: 'EXTINGUISHER', 43: 'CAMERA', 44: 'NIGHTVISION', 45: 'INFRARED',
};
// The animations of each group of weapon.dat: [library, shooting, loading, and both of them crouched]
const LOW = ['colt45_crouchfire', 'colt45_crouchreload'];
const GROUPS = {
  colt45: ['colt45', 'colt45_fire', 'colt45_reload', ...LOW], colt_cop: ['colt45', 'colt45_fire_2hands', 'colt45_reload', ...LOW], colt45pro: ['colt45', 'colt45_fire', 'colt45_reload', '2guns_crouchfire', LOW[1]],
  sawnoff: ['colt45', 'colt45_fire', 'sawnoff_reload', ...LOW], sawnoffpro: ['colt45', 'colt45_fire', 'sawnoff_reload', '2guns_crouchfire', LOW[1]], silenced: ['silenced', 'Silence_fire', 'Silence_reload', 'SilenceCrouchfire', 'CrouchReload'],
  python: ['python', 'python_fire', 'python_reload', 'python_crouchfire', 'python_crouchreload'], pythonbad: ['python', 'python_fire_poor', 'python_reload', 'python_crouchfire', 'python_crouchreload'],
  shotgun: ['shotgun', 'shotgun_fire', '', 'shotgun_crouchfire', ''], shotgunbad: ['shotgun', 'shotgun_fire_poor', '', 'shotgun_crouchfire', ''],
  buddy: ['buddy', 'buddy_fire', 'buddy_reload', 'buddy_crouchfire', 'buddy_crouchreload'], buddybad: ['buddy', 'buddy_fire_poor', 'buddy_reload', 'buddy_crouchfire', 'buddy_crouchreload'],
  uzi: ['uzi', 'UZI_fire', 'UZI_reload', 'UZI_crouchfire', 'UZI_crouchreload'], uzibad: ['uzi', 'UZI_fire_poor', 'UZI_reload', 'UZI_crouchfire', 'UZI_crouchreload'],
  rifle: ['rifle', 'RIFLE_fire', 'RIFLE_load', 'RIFLE_crouchfire', 'RIFLE_crouchload'], riflebad: ['rifle', 'RIFLE_fire_poor', 'RIFLE_load', 'RIFLE_crouchfire', 'RIFLE_crouchload'],
  sniper: ['rifle', 'RIFLE_fire', '', 'RIFLE_crouchfire', ''], rocket: ['rocket', 'RocketFire', ''],
  flame: ['flame', 'FLAME_fire', ''], spraycan: ['spraycan', 'spraycan_fire', ''], grenade: ['grenade', 'WEAPON_throw', ''],
};
// The sounds of a shot in the bank of the weapons: [left, right, its tail, the low part, empty, pitch, louder or lower (dB)], and the two of loading
const EAGLE = [6, 7, 8, 53, 52], UZI = [0, 1, 2, 30, 29], PUMP = [21, 22, 23, 74, 73];
const SOUNDS = {
  22: [...EAGLE, 1.414, 0, 55, 66], 23: [24, 24, -1, 77, 76, 1, -7, 55, 66], 24: [...EAGLE, 0.944, 0, 55, 51], 25: [...PUMP, 1, 0, 72, 71], 26: [...PUMP, 0.93, 0, 70, 69], 27: [...PUMP, 1, 0, 72, 71],
  28: [...UZI, 1, 0, 85, 84], 29: [17, 18, 2, 30, 29, 1, 0, 85, 84], 30: [3, 4, 5, 53, 33, 1, 0, 32, 31], 31: [3, 4, 5, 53, 33, 1, 0, 32, 31], 32: [...UZI, 1.26, 0, 85, 84],
  33: [26, 27, 23, 53, 52, 0.89, 0, 32, -1], 34: [26, 27, 23, 53, 52, 1, 0, 55, 32], 38: [11, 12, 13, 16, 14, 1, -2, -1, -1],
};
export const PELLETS = { 25: 15, 26: 15, 27: 4 };
const PHOTO = 1.1;                       // s from one photo to the next one
const THROWN = new Set([16, 17, 18, 39]);
const NEED = { 1: 40, 2: 999 };        // the points a level of skill asks for, when the file does not say

let guns = null;
function parseGuns(s) {
  const out = new Map();
  for (const l of lines(s)) {
    const v = l.split(/\s+/);
    if (v[0] === '$' && v.length > 20) {
      const n = v.slice(2).map(x => +x), name = v[1], at = (i) => n[i] || 0;
      const one = {
        name, fire: v[2], reach: at(1), range: at(2), anim: v[8].toLowerCase(), clip: at(7), damage: at(8), off: [at(9), at(10), at(11)], level: at(12), need: at(13), accuracy: at(14) || 1, move: at(15) || 1,
        loop: [at(16), at(17), at(18)].map(f => f * FRAME), duck: [at(19), at(20), at(21)].map(f => f * FRAME), flags: parseInt(v[25] || '0', 16) || 0,
      };
      if (!out.has(name)) out.set(name, []);
      if (name === 'CAMERA') one.loop[1] = one.loop[0] + PHOTO;
      if (one.level < 3) out.get(name).push(one); else out.get(name).cop = one;
    } else if (v[2] === 'MELEE') out.set(v[1], [{ name: v[1], fire: 'MELEE', reach: +v[4] || 1.6, range: +v[4] || 1.6, combo: v[8], combos: +v[9] || 1, flags: parseInt(v[10] || '0', 16) || 0 }]);
    else if (v[0] === '%') loads.set(v[1].toLowerCase(), [(+v[6] || 0) / 1000, (+v[7] || 0) / 1000]);
  }
  return out;
}
const loads = new Map();                // group -> when the two sounds of loading are heard (s)

// The weapon of an id with this much skill (0 to 999; none: the most; COP: a policeman of the game with a pistol, held in his two hands): { id, fire: how it hurts (MELEE, INSTANT_HIT, PROJECTILE, AREA_EFFECT, USE, CAMERA), range (m), damage,
// clip, jet: it comes out in a stream, off: the end of the barrel from the hand, loop: [from, to, the shot] (s) of the animation (duck: crouched), every: s between two shots, accuracy, move: how fast he steps while
// he aims, lib, shoot, load, shootLow, loadLow (crouched), loadAt, sounds, pellets, thrown, twin: one in each hand, arm: only the arm aims and he walks any way, moveAim and moveFire:
// he steps while he aims and while he shoots, heavy: no sprint and no jump, low: he shoots crouched, eyes: aimed from his eyes }
const made = new Map();
export const COP = -1;
export function weaponOf(id, skill = 999) {
  id = id | 0;
  const list = guns?.get(NAMES[id]);
  if (!list) return id ? weaponOf(0) : null;
  const pts = skill === COP ? 500 : skill, w = skill === COP && list.cop || list.filter(q => !q.need || (q.need ?? NEED[q.level]) <= pts || q === list[0]).at(-1), key = `${id}:${w.level || 0}`;
  let one = made.get(key);
  if (!one) {
    const g = GROUPS[w.anim] || [];
    made.set(key, one = {
      ...w, id, melee: w.fire === 'MELEE', every: w.loop ? Math.max(FRAME, w.loop[1] - w.loop[0]) : 0, lib: g[0] || '', shoot: g[1] || '', load: g[2] || '', shootLow: g[3] || '', loadLow: g[4] || '', loadAt: loads.get(w.anim) || [0.25, 0.63],
      // (one bullet at a time: it takes a second to have the next one ready)
      wait: w.clip === 1 && (w.fire === 'INSTANT_HIT' || w.fire === 'PROJECTILE') && !THROWN.has(id) ? 1 : 0,
      sounds: SOUNDS[id] || null, pellets: PELLETS[id] || 1, thrown: THROWN.has(id), twin: !!(w.flags & 0x800), first: id === 34 || id === 35 || id === 36,
      jet: w.fire === 'AREA_EFFECT', arm: !!(w.flags & 0x2), moveAim: !!(w.flags & 0x10), moveFire: !!(w.flags & 0x20), heavy: !!(w.flags & 0x200), low: !!(w.flags & 0x2000), eyes: !!(w.flags & 0x4),
    });
  }
  return one;
}

// ------------------------------------------------------------- the blows
// The animations of each group: [library, the three of the combo, on who lies, running, guard, standing ready], and how who is hit takes each one (one of another library: 'library/name')
const three = (a) => [1, 2, 3].map(n => a + n);
const MOVES = {
  melee_1: ['ped', three('FightA_'), 'FightA_G', 'FightA_M', 'FightA_block', 'FIGHTIDLE', three('HitA_')],
  melee_2: ['fight_b', three('FightB_'), 'FightB_G', 'FightB_M', 'FightB_block', 'FightB_IDLE', three('HitB_')],
  melee_3: ['fight_c', three('FightC_'), 'FightC_G', 'FightC_M', 'FightC_block', 'FightC_IDLE', three('HitC_')],
  melee_4: ['fight_d', three('FightD_'), 'FightD_G', 'FightD_M', 'FightD_block', 'FightD_IDLE', three('HitD_')],
  bbbat_1: ['baseball', three('Bat_'), 'Bat_4', 'BAT_PART', 'Bat_block', 'Bat_IDLE', three('Bat_Hit_')],
  knife_1: ['knife', three('knife_'), 'knife_G', 'knife_part', 'knife_Block', 'WEAPON_knifeidle', three('knife_hit_')],
  sword_1: ['sword', three('sword_'), 'sword_4', 'sword_part', 'sword_block', 'sword_IDLE', three('Sword_Hit_')],
  csaw_1: ['chainsaw', three('CSAW_'), 'CSAW_G', 'CSAW_part', '', 'IDLE_csaw', three('CSAW_Hit_')],
  dildo_1: ['dildo', three('DILDO_'), 'DILDO_G', 'ped/FightA_M', 'DILDO_block', 'DILDO_IDLE', three('DILDO_Hit_')],
  flowers_1: ['flowers', ['Flower_attack', 'Flower_attack', 'Flower_attack'], 'ped/FightA_G', 'ped/FightA_M', 'ped/FightA_block', 'ped/FIGHTIDLE', ['Flower_Hit', 'Flower_Hit', 'Flower_Hit']],
  pistlwhp: ['ped', ['GUN_BUTT', 'GUN_BUTT_crouch', 'GUN_BUTT'], 'GUN_BUTT', 'GUN_BUTT', '', '', ['HIT_GUN_BUTT', 'HIT_GUN_BUTT', 'HIT_GUN_BUTT']],
  kick_std: ['fight_e', ['FightKick', 'FightKick_B', 'FightKick_B'], 'FightKick', 'FightKick', '', '', ['Hit_fightkick', 'Hit_fightkick_B', 'Hit_fightkick_B']],
};
// The library and the name of an animation of a combo
// The kind of a weapon (its slot): who has one of a kind lets go of the other he had
const SLOTS = [[0, 1], [2, 3, 4, 5, 6, 7, 8, 9], [22, 23, 24], [25, 26, 27], [28, 29, 32], [30, 31], [33, 34], [35, 36, 37, 38], [16, 17, 18, 39], [41, 42, 43], [10, 11, 12, 13, 14, 15], [44, 45, 46], [40]];
export const slotOf = (id) => { const i = SLOTS.findIndex(s => s.includes(id)); return i < 0 ? 99 : i; };
export const blowClip = (c, name) => { const i = name.indexOf('/'); return i < 0 ? [c.lib, name] : [name.slice(0, i), name.slice(i + 1)]; };
const FISTS = [36, 37, 38, 39, 40, 41, 42, 43];
const STRUCK = { 1: [44], 2: [48], 3: [35], 4: [57, 81], 5: [34, 35], 6: [75], 7: [67], 8: [56, 81], 9: [81], 10: [50], 11: [50], 12: [50], 13: [50], 14: [54], 15: [46] };
export const struckSound = (weapon, foot) => (weapon ? STRUCK[weapon] : foot ? [59, 60, 61, 62] : FISTS);
export const swingSound = (weapon) => (weapon === 4 || weapon === 8 || weapon === 9 ? 88 : weapon ? 86 : 87);

let combos = null;
function parseCombos(s) {
  const out = new Map();
  let c = null;
  for (const l of lines(s)) {
    const v = l.split(/\s+/), n = v.slice(1).map(x => +x), blow = () => ({ hit: n[0] * FRAME, chain: n[1] * FRAME, near: n[2] || 0.4, level: v[4] || 'H', damage: +v[5] || 0, again: (+v[8] || 0) * FRAME });
    if (v[0] === 'START_COMBO') { c = { name: v[1], blows: [] }; out.set(v[1], c); } else if (!c) continue;
    else if (v[0] === 'ANIMGROUP') { const m = MOVES[v[1].toLowerCase()] || MOVES.melee_1; Object.assign(c, { lib: m[0], names: m[1], lie: m[2], move: m[3], guard: m[4], ready: m[5], hits: m[6] }); } else if (v[0] === 'RANGES') c.reach = n[0];
    else if (/^ATTACK/.test(v[0])) c.blows.push(blow());
    else if (v[0] === 'AGROUND') c.ground = blow();
    else if (v[0] === 'AMOVING') c.moving = blow();
    else if (v[0] === 'END_COMBO') c = null;
  }
  return out;
}
// again: held down, the blow at who lies goes back to there (s).
// The blows of a weapon (or of the fists): the ones of always, and the special ones of a fighting style (4 normal, 5 boxing, 6 kung fu, 7 knee, 15 and 16: the kicks)
const STYLE = { 4: 'KICK_STD', 5: 'UNARMED_2', 6: 'UNARMED_3', 7: 'UNARMED_4', 15: 'KICK_STD', 16: 'KICK_STD' };
// How he stands ready and covers himself: as his fighting style does with his fists, else as the weapon
export const stanceOf = (id, style = 4) => comboOf(id, style, style > 4 && style < 8);
export function comboOf(id, style = 4, special = false) {
  const w = weaponOf(id);
  if (!combos || !w?.melee) return combos?.get('UNARMED_1') || null;
  if (w.combo === 'UNARMED') return combos.get(special ? STYLE[style] || 'KICK_STD' : 'UNARMED_1') || combos.get('UNARMED_1') || null;
  return combos.get(w.combo) || null;
}
// Only one blow, whatever follows (the flowers)
export const oneBlow = (c) => c?.name === 'FLOWERS';

// ------------------------------------------------------------- how who is hit takes it
// Where it came from, the way it goes being dx, dy: 0 ahead of him, 1 from his left, 2 from behind, 3 from his right
export const hurtFrom = (heading, dx, dy) => (Math.round(Math.atan2(dx, -dy) / (Math.PI / 2) - heading / (Math.PI / 2)) % 4 + 4) % 4;
const FROM = ['FT', 'LT', 'BK', 'RT'], SIDES = { torso: [0, 1, 2, 3], armL: [0, 1, 2], armR: [0, 2, 3], legL: [0, 1, 2], legR: [0, 2, 3] };
const PARTS = { torso: 'stomach', armL: 'armL', armR: 'armR', legL: 'LegL', legR: 'LegR' };
// The animation of a shot that does not take him down: standing by the part of the body, else only a jolt of the chest. last: the one before, not played twice in a row
export function shotFelt(part, side, stands, last = '') {
  if (!stands) return ['shot_partial', 'shot_leftP', 'shot_partial_B', 'shot_rightP'][side];
  if (part === 'head') return ['HIT_front', 'HIT_L', 'HIT_back', 'HIT_R'][side];
  const list = SIDES[part] || SIDES.torso, name = (s) => `DAM_${PARTS[part] || PARTS.torso}_frm${FROM[s]}`, one = name(list.includes(side) ? side : 0);
  return one === last ? name(list.filter(s => name(s) !== last)[Math.floor(Math.random() * (list.length - 1))]) : one;
}
// Off his feet, by where it came from
export const SKIDS = ['KO_skid_front', 'KO_spin_R', 'KO_skid_back', 'KO_spin_L'];
export const FALL_PUSH = 3.57;          // m/s: how fast the game throws who is hit by a push of 1, and how fast upwards
// How much each weapon throws who it kills
const PUSH = { 0: 0.5, 1: 0.5, 2: 1.5, 3: 0.5, 5: 1.5, 6: 1.5, 7: 1.5, 8: 1.5, 9: 0.5, 10: 1.5, 24: 1, 25: 2, 26: 2, 27: 2, 30: 0.5, 31: 0.5, 38: 2 };
// The blows that lay him down by themselves (on his back), and the falls that leave him on his face
export const LAYS = /^(Hit[BCD]_3|Bat_Hit_3|Sword_Hit_3|KNIFE_hit_3|Hit_fightkick_B)$/i;
export const FACE_DOWN = new Set(['KO_skid_back', 'KO_shot_front', 'KO_shot_stom']);
// How he dies: { lib, name, push }. how: { kind: bullet | blow | stab (the knife from behind) | blast | car | fire | gas, weapon, head, lib, name }
export function deathOf(how, side) { if (how.kind === 'stab') return { lib: how.lib, name: how.name, push: 0 }; const d = deathBy(how, side); return how.kind === 'blow' && side === 0 && LAYS.test(how.name || '') ? { ...d, lib: how.lib, name: how.name } : { lib: 'ped', ...d }; }
function deathBy({ kind, weapon = 0, head }, side) {
  if (kind === 'car') return { name: ['KO_skid_back', 'KO_spin_R', 'KO_skid_front', 'KO_spin_L'][side], push: 0 };
  if (kind === 'blast') return { name: SKIDS[side], push: 0 };
  const push = PUSH[weapon] || 0;
  if (kind === 'blow') return { name: SKIDS[side], push };
  return kind === 'bullet' && push && !head ? { name: SKIDS[side], push } : { name: 'KO_shot_front', push: 0 };
}

// The blow with the weapon itself, at who is too near to be shot at
export const whipCombo = () => combos?.get('PISTOL_WHIP') || null;

let reading = null;
export const readCombat = () => reading ||= Promise.all([text('/gta/data/weapon.dat'), text('/gta/data/melee.dat')]).then(([a, b]) => { guns = parseGuns(a); combos = parseCombos(b); return true; })
  .catch((err) => { reading = null; console.warn('weapons of the game', err); return false; });
