// SPDX-License-Identifier: MPL-2.0
// A tiny assembler for CLEO scripts (.cs): raw SCM bytecode, no header. It only knows what the Singleplayer mod's script needs.
// Every instruction is: opcode (2 bytes), then its arguments, each with a type byte (1 = int32, 6 = float32, 3 = local variable, 2 = a variable of the game's script).
// A jump goes to an absolute offset inside the file, written as a NEGATIVE int32 (that is how CLEO scripts tell it from the main script's).
import { WEAPONS, AMMO_WEAPONS, weaponModel } from '../world/spWeapons.js';
import { spSkinOk } from '../editor/project.js';

export const int = (v) => ({ t: 1, v });
export const flt = (v) => ({ t: 6, v });
export const lv = (i) => ({ t: 3, v: i });
// A variable of the game's own script (main.scm): its number (type 2, then its place in bytes)
export const gv = (i) => ({ t: 2, v: i });
// $ONMISSION of the game's script: 1 while a mission is on (no other mission starts, the game's save spots do not save)
export const ON_MISSION = 409;
// CLEO shared variable: the game's time (ms) when a race or a sequence of the mod last ran ($ONMISSION is theirs then). Within BUSY ms of it no other
// race starts, so the player can go through the start marker of another race while racing
export const BUSY_VAR = 1004, BUSY = 1500;
export const ref = (name) => ({ ref: name });
// A text: up to 7 letters is the game's 8-byte text (type 9); a longer one is CLEO's own text (type 14: length, then the letters)
export const str = (s) => ({ s: String(s) });
// A text for the game's own opcodes (animations): up to 7 letters is type 9 (8 bytes), up to 15 is type 15 (16 bytes). Type 14 is only understood by CLEO's opcodes
export const strn = (s) => ({ s: String(s), native: true });
// A text of the game's own letters (the accents of its font are codes from 0x80 up, as in its .gxt): every byte goes as it is
export const gstr = (s) => ({ s: String(s), full: true });

// ---------------------------------------------------------------------------  the scripts of the mod while "Test in game" is linked to the game
// The test starts its own copies of the scripts of the mod, so that it can change them with the game open (see cleoLive.js). The shared variables
// of CLEO (0 in a game that was not opened by the test, where nothing of this does anything):
// - LIVE_WORLD / LIVE_TAKEN: the number of the mod whose script of the spawn point, or whose other scripts, leave their work to the test: they end
//   as soon as there is a player
// - LIVE_GENS + category: the copy of the scripts of each category that is in charge. An older copy takes away what it made and ends
export const LIVE_WORLD = 1013, LIVE_TAKEN = 1014, LIVE_GENS = 1015;
export const LIVE_CATEGORIES = ['vehicles', 'npcs', 'pickups', 'checkpoints', 'icons', 'movers', 'gates', 'areas'];
// The last shared variable: an action (of an area, a checkpoint, a pickup or a menu) asks a gate of this mod to open, close or switch. The gate's
// script takes the request and clears it (cleoGates.js)
export const GATE_REQ = 1023;
// The request: the mod, the gate (its place among the gates of the mod) and what to do (1 open, 2 close, 3 switch)
export const gateRequest = (gid, op) => ((((modNumber & 0x7FFF) * 4096) + (gid & 4095) + 1) * 4) + (op & 3);
// An action asks an object of this mod that moves by stages to start (0), stop (1), go to its next stop (2) or to one stop (3): its script takes
// the request and clears it (cleoRoutes.js)
export const ROUTE_REQ = 1003;
// The request: the mod, the route (its place among the routes of the mod) and what to do (the stop, for 3), below 2^31
export const routeRequest = (rid, op, stop = 0) => ((((modNumber & 0x3FFF) * 1024) + (rid % 1023) + 1) * 128) + ((op & 3) * 32) + (op === 3 ? stop & 31 : 0);
let modNumber = 0, stopOf = null;
// The number of the mod whose scripts are made next (see modTag)
export const setModNumber = (n) => { modNumber = n | 0; };
// The scripts that `make` returns are copies for the test: `gen` of a category
export function liveCopy(category, gen, make) {
  stopOf = { slot: LIVE_GENS + LIVE_CATEGORIES.indexOf(category), gen };
  try { return make(); } finally { stopOf = null; }
}
// At each turn of the loop of the script: another copy in charge? Then the part 'stop' of the script (or the one that clears the world just before a
// save) takes away what it made, and it ends. The copy waits a little before it makes anything: the older one has to be gone
function withStop(a, { slot, gen }) {
  const at = (name) => a.items.findIndex(it => it.label === name);
  const head = new Asm();
  head.op(0x0AB4, int(slot), lv(32)).op(0x00D6, int(0)).op(0x0039, lv(32), int(gen)).op(0x004D, ref('stop'));
  a.items.splice(at('loop') + 2, 0, ...head.items);                                               // after the label and its wait
  a.items.splice(at('wp'), 0, { code: 0x0001, args: [int(700)] });
  if (at('stop') >= 0) return;
  a.label('stop');
  const from = at('sv');
  if (from >= 0) {
    const body = a.items.slice(from + 1, a.items.findIndex((it, i) => i > from && it.code === 0x0ED0));
    const own = new Set(body.filter(it => it.label).map(it => it.label));
    for (const it of body) a.items.push(it.label ? { label: 'stop_' + it.label } : { ...it, args: it.args.map(x => (own.has(x.ref) ? ref('stop_' + x.ref) : x)) });
  }
  a.op(0x004E);
}

export class Asm {
  constructor() { this.items = []; }
  op(code, ...args) { this.items.push({ code, args }); return this; }
  label(name) { this.items.push({ label: name }); return this; }
  jump(name) { return this.op(0x0002, ref(name)); }
  // Bytes that are data (read through a label, 0AC6), where the script never gets to run them
  raw(bytes) { this.items.push({ raw: bytes, args: [] }); return this; }

  build() {
    if (stopOf) withStop(this, stopOf);
    const size = (a) => (a.end ? 1 : a.ref ? 5 : a.s !== undefined ? (a.s.length <= 7 && !a.full ? 9 : a.native ? 17 : 2 + a.s.length) : a.t === 3 || a.t === 2 ? 3 : 5);
    const labels = new Map();
    let pos = 0;
    for (const it of this.items) {
      if (it.label) {
        if (labels.has(it.label)) throw new Error('dup_' + it.label); // a repeated name would send the jumps to the wrong place
        labels.set(it.label, pos);
        continue;
      }
      pos += it.raw ? it.raw.length : 2 + it.args.reduce((n, a) => n + size(a), 0);
    }
    const out = new Uint8Array(pos);
    const dv = new DataView(out.buffer);
    let at = 0;
    for (const it of this.items) {
      if (it.label) continue;
      if (it.raw) { out.set(it.raw, at); at += it.raw.length; continue; }
      dv.setUint16(at, it.code, true); at += 2;
      for (const a of it.args) {
        if (a.end) {
          out[at++] = 0;
        } else if (a.ref) {
          if (!labels.has(a.ref)) throw new Error('label ' + a.ref);
          out[at++] = 1; dv.setInt32(at, -labels.get(a.ref), true); at += 4;
        } else if (a.s !== undefined) {
          if (a.s.length <= 7 && !a.full) { out[at++] = 9; for (let k = 0; k < 8; k++) out[at + k] = a.s.charCodeAt(k) & 0x7f || 0; at += 8; }
          else if (a.native) { if (a.s.length > 15) throw new Error('text'); out[at++] = 15; for (let k = 0; k < 16; k++) out[at + k] = a.s.charCodeAt(k) & 0x7f || 0; at += 16; }
          else { if (a.s.length > TEXT_LIMIT) throw new Error('A text of the CLEO script has more than 255 letters: ' + a.s.slice(0, 40)); out[at++] = 14; out[at++] = a.s.length; for (let k = 0; k < a.s.length; k++) out[at++] = a.s.charCodeAt(k) & (a.full ? 0xff : 0x7f); }
        } else if (a.t === 3) {
          out[at++] = 3; dv.setUint16(at, a.v, true); at += 2;
        } else if (a.t === 2) {
          out[at++] = 2; dv.setUint16(at, a.v * 4, true); at += 2;
        } else if (a.t === 6) {
          out[at++] = 6; dv.setFloat32(at, a.v, true); at += 4;
        } else {
          out[at++] = 1; dv.setInt32(at, a.v, true); at += 4;
        }
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------  things that exist only near the player
// Pickups, characters and moving objects are created when the player comes close (far from the player the map has no ground
// yet, and what is created there falls through the world). Each one keeps a few local variables (the first is its state).
// A script has 32 local variables: the last ones are shared by everything in it, the first ones go to the items.
const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, T3 = 27, T4 = 26, T5 = 25, T6 = 24;
const T7 = 23, T8 = 22, T9 = 21, T10 = 20; // only the actors scripts use these (their NPCs keep the variables below 20)
export const LOCALS_BUDGET = 24;
// The objects attached to one car or to one object that moves: each keeps its handle in a variable of its own, next to the few of what
// it is attached to (a gate keeps 4), so they all fit one script
export const ATTACH_MAX = 20;
// What the scripts that keep things in the world need to leave a saved game clean (CLEO+, see saveGuard): T5 receives the slot of the save,
// T4 tells the loop that a save happened
const SLOT = 25, FLAG = 26;

// Splits the items into scripts that fit the variables (`varsOf(item)` is how many each one keeps)
export function chunkByVars(items, varsOf, budget = LOCALS_BUDGET) {
  const out = [];
  let cur = [], used = 0;
  for (const e of items) {
    const n = varsOf(e);
    if (cur.length && used + n > budget) { out.push(cur); cur = []; used = 0; }
    cur.push(e); used += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

// Skips (jumps to `skip`) when the table of tasks of the game has few free places left. `tag` makes the labels unique. Uses T10
function taskGate(a, tag, skip) {
  a.op(0x0AB4, int(TASK_FREE), lv(T10));
  a.op(0x00D6, int(0)).op(0x0019, lv(T10), int(0)).op(0x004D, ref('tk' + tag));
  a.op(0x00D6, int(0)).op(0x0019, lv(T10), int(TASK_MIN_FREE + 1)).op(0x004D, ref(skip));
  a.label('tk' + tag);
}

// What the watcher script tells the protectors, in shared variables of CLEO:
// - RED_PEDS: the characters the game marks as enemies of the player (a red radar marker on them, or on the vehicle they are in), up to 16
// - RED_CARS: the vehicles with a red marker, up to 4 (the protectors shoot at them when nobody is inside)
// - ATK_VARS: the last 8 characters that shot at the player or at his vehicle, or hurt them, whether the shot hit or did any damage or not
//   (an invulnerable player takes no damage, and the game then says nobody hurt him). ATK_TIME is when the last one came: after ATK_KEEP
//   without any, the list is cleared
// - BLUE_PEDS: the characters the game marks as friends of the player (a blue radar marker on them or on their vehicle), up to 16: never a target
// - IGN_VARS: the last 8 targets a protector gave up because it could not hurt them (an invulnerable one), with the time (IGN_TIME): nobody
//   takes them again for IGN_KEEP
const RED_PEDS = 0, RED_PEDS_N = 16, RED_CARS = 16, RED_CARS_N = 4, ATK_VARS = 20, ATK_N = 8, ATK_IDX = 28, ATK_TIME = 29, ATK_KEEP = 10000;
const BLUE_PEDS = 30, BLUE_PEDS_N = 16, IGN_VARS = 46, IGN_TIME = 54, IGN_N = 8, IGN_IDX = 62, IGN_KEEP = 30000;
// - RIDE_VAR: 1 while the protectors may ride in the player's vehicle. The player sounds the horn in it to turn it on, again to turn it off
//   (the ones inside get out); it is off whenever he is on foot. Off, no protector gets into his vehicle (it would take the seats of the
//   characters of a mission or of his gang)
const RIDE_VAR = 1009;
// The radar markers of the game (CRadar::ms_RadarTrace): 175 of 0x28 bytes. +0 colour, +4 the handle of what it is on, +0x25 flags (bit 1 in use,
// bit 3 friendly), +0x26 display (bits 0-1, 0 = hidden) and type (bits 2-5: 1 vehicle, 2 character)
// An address read from the game is used only above this (0 or a small number is no object; above 0x7FFFFFFF it reads as negative)
const PTR_MIN = 0x10000;
const RADAR_TRACES = 0xBA86F0, RADAR_TRACE_SIZE = 0x28, RADAR_TRACE_COUNT = 175;

// Counts the free places of the table of tasks of the game (a place is free when its three fields that matter are zero, as the game itself tests it)
// and leaves the number plus 1 in TASK_FREE, four times a second. Only for the game version of SA-MP (1.0 US).
// It also watches who is against the player for the protectors (see RED_PEDS and ATK_VARS above)
// Every mod with NPCs has this script, and what it does is for the whole game: only one of them works at a time, the owner (OWNER_VAR holds the tag
// of its mod, a number that is not 0, and OWNER_TIME the game's time of its last turn). The others wait while the owner's turns go on, and one of them
// takes its place when they stop for a second (or the time is ahead of now: from before a saved game was loaded). Two of them both working undid each
// other's horn (two turns on and off at each touch). A mod alone is always the owner. Uses 29 and 30
const OWNER_VAR = 1011, OWNER_TIME = 1012;
export function taskGuardScript(tag = 1) {
  tag = (tag | 0) || 1;
  const a = new Asm();
  scriptStart(a);
  waitPlayer(a);
  for (let k = 0; k <= IGN_IDX; k++) a.op(0x0AB3, int(k), int(0));
  // CLEO+ runs this piece when a bullet hits anything. Its events for a character hurt and a vehicle hit by a weapon brought the game down
  // in a fight of many NPCs (a crash inside CLEO+, found in the game): the bullets alone tell who shoots at the player or his vehicle
  a.op(0x0EE0, int(1), ref('evb'), lv(13), lv(14), lv(15), lv(16));
  // The horn is looked at every 50 ms (a short touch must not be missed); the rest four times a second (25 counts the turns, 26 is whether
  // the horn was down the last time)
  a.op(0x0AB3, int(RIDE_VAR), int(0)).op(0x0006, lv(25), int(0)).op(0x0006, lv(26), int(0));
  a.label('loop').op(0x0001, int(50));
  a.op(0x01BD, lv(29)).op(0x0AB4, int(OWNER_VAR), lv(30));
  a.op(0x00D6, int(0)).op(0x8039, lv(30), int(tag)).op(0x004D, ref('ow'));                       // this one is the owner
  a.op(0x00D6, int(0)).op(0x8039, lv(30), int(0)).op(0x004D, ref('ow'));                         // nobody is
  a.op(0x0AB4, int(OWNER_TIME), lv(30)).op(0x0A8F, lv(29), lv(30), lv(30));                       // 30 = how long since the owner's last turn
  a.op(0x00D6, int(0)).op(0x0019, lv(30), int(-1)).op(0x004D, ref('ow'));                        // ahead of now
  a.op(0x00D6, int(0)).op(0x0019, lv(30), int(1000)).op(0x004D, ref('loop'));                    // the owner is working: this one waits
  a.label('ow').op(0x0AB3, int(OWNER_VAR), int(tag)).op(0x0AB3, int(OWNER_TIME), lv(29));
  a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('hz'));
  a.op(0x00D6, int(0)).op(0x0122, int(0)).op(0x004D, ref('hu'));
  a.op(0x00D6, int(0)).op(0x0039, lv(26), int(0)).op(0x004D, ref('hk'));                         // held down: once per touch
  a.op(0x0006, lv(26), int(1));
  a.op(0x0AB4, int(RIDE_VAR), lv(27));
  a.op(0x0006, lv(28), int(1)).op(0x0062, lv(28), lv(27));                                         // 28 = 1 - 27
  a.op(0x0AB3, int(RIDE_VAR), lv(28));
  a.jump('hk');
  a.label('hu').op(0x0006, lv(26), int(0));
  a.jump('hk');
  a.label('hz').op(0x0AB3, int(RIDE_VAR), int(0)).op(0x0006, lv(26), int(0));                   // on foot: off
  a.label('hk');
  a.op(0x000A, lv(25), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(25), int(4)).op(0x004D, ref('loop'));
  a.op(0x0006, lv(25), int(0));
  a.op(0x0006, lv(0), int(0));                                   // free places
  a.op(0x0006, lv(1), int(TASK_TABLE));                          // address of the place being looked at
  a.op(0x0006, lv(2), int(0));                                   // places looked at
  a.label('next');
  [4, 8, 12].forEach((o) => {
    a.op(0x0A8E, lv(1), int(o), lv(4));                          // lv4 = lv1 + o (the result is the last parameter)
    a.op(0x0A8D, lv(4), int(4), int(0), lv(3));                  // the field
    a.op(0x00D6, int(0)).op(0x0039, lv(3), int(0)).op(0x004D, ref('used'));
  });
  a.op(0x000A, lv(0), int(1));
  a.label('used');
  a.op(0x0A8E, lv(1), int(0x14), lv(1));                         // the next place
  a.op(0x000A, lv(2), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(2), int(TASK_PLACES - 1)).op(0x004D, ref('next'));
  a.op(0x000A, lv(0), int(1));
  a.op(0x0AB3, int(TASK_FREE), lv(0));
  // jumps to `to` when the variable is (ifEq) or is not (ifNe) the value
  const ifEq = (v, c, to) => a.op(0x00D6, int(0)).op(0x8039, lv(v), typeof c === 'number' ? int(c) : c).op(0x004D, ref(to));
  const ifNe = (v, c, to) => a.op(0x00D6, int(0)).op(0x0039, lv(v), typeof c === 'number' ? int(c) : c).op(0x004D, ref(to));
  // The radar markers: 5 the address of the marker, 6 how many were looked at, 7 red characters found, 8 vehicles found, 23 blue characters found,
  // 24 the colour of the marker being looked at (0 red, 1 blue)
  a.op(0x0006, lv(5), int(RADAR_TRACES)).op(0x0006, lv(6), int(0)).op(0x0006, lv(7), int(0)).op(0x0006, lv(8), int(0)).op(0x0006, lv(23), int(0));
  a.label('bs');
  a.op(0x0A8E, lv(5), int(0x24), lv(9)).op(0x0A8D, lv(9), int(4), int(0), lv(9));               // 9: the sprite and the flags
  a.op(0x0B10, lv(9), int(0x200), lv(10));
  ifEq(10, 0, 'bn');                                                                               // not in use
  a.op(0x0B15, lv(9), int(16), lv(10)).op(0x0B10, lv(10), int(3), lv(10));
  ifEq(10, 0, 'bn');                                                                               // hidden
  // the colour: red (0, 5), blue (2, 6), or the threat colour (7), red when not friendly and blue when friendly
  a.op(0x0A8D, lv(5), int(4), int(0), lv(10)).op(0x0006, lv(24), int(0));
  ifEq(10, 0, 'br');
  ifEq(10, 5, 'br');
  ifEq(10, 2, 'bb');
  ifEq(10, 6, 'bb');
  ifNe(10, 7, 'bn');
  a.op(0x0B10, lv(9), int(0x800), lv(10));
  ifEq(10, 0, 'br');
  a.label('bb').op(0x0006, lv(24), int(1));
  a.label('br');
  a.op(0x0B15, lv(9), int(18), lv(10)).op(0x0B10, lv(10), int(15), lv(10));                      // 10: the type
  a.op(0x0A8E, lv(5), int(4), lv(9)).op(0x0A8D, lv(9), int(4), int(0), lv(9));                  // 9: the handle
  ifEq(10, 2, 'bp');
  ifNe(10, 1, 'bn');
  a.op(0x00D6, int(0)).op(0x056E, lv(9)).op(0x004D, ref('bn'));                                  // a vehicle: it and the ones inside
  ifEq(24, 1, 'bc');                                                                               // a blue one: only the ones inside
  a.op(0x00D6, int(0)).op(0x001B, int(RED_CARS_N), lv(8)).op(0x004D, ref('bc'));
  a.op(0x0A8E, int(RED_CARS), lv(8), lv(10)).op(0x0AB3, lv(10), lv(9)).op(0x000A, lv(8), int(1));
  a.label('bc');
  a.op(0x046C, lv(9), lv(12)).op(0x0050, ref('addped'));
  a.op(0x01EA, lv(9), lv(14)).op(0x0006, lv(15), int(0));
  a.label('bq');
  a.op(0x00D6, int(0)).op(0x001D, lv(14), lv(15)).op(0x004D, ref('bn'));
  a.op(0x00D6, int(0)).op(0x8431, lv(9), lv(15)).op(0x004D, ref('bq1'));                         // an empty seat has no character to ask for
  a.op(0x0432, lv(9), lv(15), lv(12)).op(0x0050, ref('addped'));
  a.label('bq1');
  a.op(0x000A, lv(15), int(1));
  a.jump('bq');
  a.label('bp');
  a.op(0x0085, lv(12), lv(9)).op(0x0050, ref('addped'));
  a.label('bn');
  a.op(0x0A8E, lv(5), int(RADAR_TRACE_SIZE), lv(5)).op(0x000A, lv(6), int(1));
  a.op(0x00D6, int(0)).op(0x001B, int(RADAR_TRACE_COUNT), lv(6)).op(0x004D, ref('bz'));
  a.jump('bs');
  a.label('bz');
  // the places left of the lists are cleared
  a.label('bf');
  a.op(0x00D6, int(0)).op(0x001B, int(RED_PEDS_N), lv(7)).op(0x004D, ref('bg'));
  a.op(0x0A8E, int(RED_PEDS), lv(7), lv(10)).op(0x0AB3, lv(10), int(0)).op(0x000A, lv(7), int(1));
  a.jump('bf');
  a.label('bg');
  a.op(0x00D6, int(0)).op(0x001B, int(RED_CARS_N), lv(8)).op(0x004D, ref('bh'));
  a.op(0x0A8E, int(RED_CARS), lv(8), lv(10)).op(0x0AB3, lv(10), int(0)).op(0x000A, lv(8), int(1));
  a.jump('bg');
  a.label('bh');
  a.op(0x00D6, int(0)).op(0x001B, int(BLUE_PEDS_N), lv(23)).op(0x004D, ref('bh2'));
  a.op(0x0A8E, int(BLUE_PEDS), lv(23), lv(10)).op(0x0AB3, lv(10), int(0)).op(0x000A, lv(23), int(1));
  a.jump('bh');
  a.label('bh2');
  // Whoever damaged the player's vehicle, with any weapon (a bat too) or by hitting it: the characters within 25 m are asked (21 the vehicle,
  // 22 how many were looked at). The vehicle forgets it afterwards, so the same hit is not taken again
  a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('dk'));
  a.op(0x03C0, lv(PLAYER), lv(21)).op(0x00A0, lv(PLAYER), lv(9), lv(10), lv(11)).op(0x0006, lv(22), int(0));
  a.label('dn');
  a.op(0x00D6, int(0)).op(0x001B, int(32), lv(22)).op(0x004D, ref('dc'));
  a.op(0x00D6, int(0)).op(0x0AE1, lv(9), lv(10), lv(11), flt(25), lv(22), int(1), lv(12)).op(0x004D, ref('dc'));
  a.op(0x00D6, int(0)).op(0x051C, lv(21), lv(12)).op(0x004D, ref('dm'));
  a.op(0x0050, ref('push'));
  a.label('dm').op(0x000A, lv(22), int(1));
  a.jump('dn');
  a.label('dc').op(0x054F, lv(21));
  a.label('dk');
  // nobody attacked the player for a while: the list of attackers is cleared
  a.op(0x01BD, lv(9)).op(0x0AB4, int(ATK_TIME), lv(10)).op(0x0A8F, lv(9), lv(10), lv(9));
  a.op(0x00D6, int(0)).op(0x0019, lv(9), int(ATK_KEEP)).op(0x004D, ref('loop'));
  for (let k = 0; k < ATK_N; k++) a.op(0x0AB3, int(ATK_VARS + k), int(0));
  a.jump('loop');

  // Adds the character in 12 to the red list (7 = how many it has), or to the blue one (23) when 24 is 1, when it exists and is not the
  // player. Uses 13
  a.label('addped');
  a.op(0x00D6, int(0)).op(0x056D, lv(12)).op(0x004D, ref('ap0'));
  ifEq(12, lv(PLAYER), 'ap0');
  ifEq(24, 0, 'ap1');
  a.op(0x00D6, int(0)).op(0x001B, int(BLUE_PEDS_N), lv(23)).op(0x004D, ref('ap0'));
  a.op(0x0A8E, int(BLUE_PEDS), lv(23), lv(13)).op(0x0AB3, lv(13), lv(12)).op(0x000A, lv(23), int(1));
  a.jump('ap0');
  a.label('ap1');
  a.op(0x00D6, int(0)).op(0x001B, int(RED_PEDS_N), lv(7)).op(0x004D, ref('ap0'));
  a.op(0x0A8E, int(RED_PEDS), lv(7), lv(13)).op(0x0AB3, lv(13), lv(12)).op(0x000A, lv(7), int(1));
  a.label('ap0').op(0x0051);

  // Adds the character in 12 to the attackers (once; the time of the last attack is renewed). Uses 13 and 14
  a.label('push');
  a.op(0x00D6, int(0)).op(0x056D, lv(12)).op(0x004D, ref('pr'));
  ifEq(12, lv(PLAYER), 'pr');
  a.op(0x0006, lv(13), int(0));
  a.label('pl');
  a.op(0x0A8E, int(ATK_VARS), lv(13), lv(14)).op(0x0AB4, lv(14), lv(14));
  ifEq(14, lv(12), 'pt');
  a.op(0x000A, lv(13), int(1));
  a.op(0x00D6, int(0)).op(0x001B, int(ATK_N), lv(13)).op(0x004D, ref('pa'));
  a.jump('pl');
  a.label('pa');
  a.op(0x0AB4, int(ATK_IDX), lv(13)).op(0x0A8E, int(ATK_VARS), lv(13), lv(14)).op(0x0AB3, lv(14), lv(12));
  a.op(0x000A, lv(13), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(13), int(ATK_N - 1)).op(0x004D, ref('pb'));
  a.op(0x0006, lv(13), int(0));
  a.label('pb').op(0x0AB3, int(ATK_IDX), lv(13));
  a.label('pt').op(0x01BD, lv(14)).op(0x0AB3, int(ATK_TIME), lv(14));
  a.label('pr').op(0x0051);

  // A bullet hit something: the one who fired it (13, a character) shot at the player when it hit him, his vehicle, or anything within 4 m of him
  a.label('evb');
  a.op(0x00D6, int(0)).op(0x0019, lv(13), int(PTR_MIN)).op(0x004D, ref('evr'));                    // no valid owner: never read
  a.op(0x0A8E, lv(13), int(0x36), lv(17)).op(0x0A8D, lv(17), int(1), int(0), lv(17)).op(0x0B10, lv(17), int(7), lv(17));
  ifNe(17, 3, 'evr');                                                                              // not a character
  a.op(0x0A96, lv(PLAYER), lv(17));
  ifEq(13, lv(17), 'evr');                                                                         // the player's own shot
  ifEq(14, lv(17), 'evh');
  a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('evp'));
  a.op(0x03C0, lv(PLAYER), lv(18)).op(0x0A97, lv(18), lv(18));
  ifEq(14, lv(18), 'evh');
  a.label('evp');
  a.op(0x00D6, int(0)).op(0x0019, lv(16), int(PTR_MIN)).op(0x004D, ref('evr'));
  a.op(0x0A8D, lv(16), int(4), int(0), lv(18));
  a.op(0x0A8E, lv(16), int(4), lv(19)).op(0x0A8D, lv(19), int(4), int(0), lv(19));
  a.op(0x0A8E, lv(16), int(8), lv(20)).op(0x0A8D, lv(20), int(4), int(0), lv(20));
  a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), lv(18), lv(19), lv(20), flt(4), flt(4), flt(4), int(0)).op(0x004D, ref('evr'));
  a.label('evh');
  a.op(0x0AEA, lv(13), lv(12)).op(0x0050, ref('push'));
  a.label('evr').op(0x0ED0);
  return a.build();
}

// A text for the game: its font only draws plain letters. Cyrillic is written in Latin letters, accents go away
const LATIN = { ł: 'l', Ł: 'L', ı: 'i', İ: 'I', đ: 'd', Đ: 'D', ß: 'ss', ø: 'o', Ø: 'O', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE' };
const CYR_MAP = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: '', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g', ы: 'y', э: 'e' };
export function plainLetters(text) {
  let out = '';
  for (const ch of String(text || '')) {
    const low = ch.toLowerCase();
    if (CYR_MAP[low] !== undefined) {
      const l = CYR_MAP[low];
      out += ch !== low && l ? l[0].toUpperCase() + l.slice(1) : l;
    } else out += LATIN[ch] ?? ch;
  }
  return out.normalize('NFD').replace(/[̀-ͯ]/g, '');
}
// Plain letters only: the game's text takes no accents here (what has no Latin letter becomes ?)
export const ascii = (s) => plainLetters(s).replace(/[^\x20-\x7e]/g, '?');
// The codes of a message (~r~, ~n~...): a ~ that does not open a code the game knows brought the game down (an odd number of them, a ~1~
// that waits for a number): only the colors, ~h~ and ~n~ stay, the other ~ go
export const gameCodes = (s) => String(s).replace(/~([rgbypwlshn])~|~/gi, (m, c) => (c ? '~' + c.toLowerCase() + '~' : ''));
// CLEO's own text (type 14) keeps its length in one byte: a longer one would break the whole script (Asm throws)
const TEXT_LIMIT = 255;
// The most letters a message of the game (help box, text on the screen) takes from a script: the box holds a few hundred, and the
// letters are counted after they were made plain (a Cyrillic letter becomes up to three)
export const MSG_MAX = 200;
// Cuts a text to `max` letters without splitting a code of the game (~r~, ~k~~PED_SPRINT~): half of one brought the game down
export function cutText(s, max = MSG_MAX) {
  s = String(s);
  if (s.length <= max) return s;
  let out = '';
  for (const p of s.match(/~k~~[^~]*~|~[^~]~|[^]/g)) { if (out.length + p.length > max) break; out += p; }
  return out;
}

// Every script of the mod starts here. The mod is for the Singleplayer, but CLEO also runs it inside SA-MP when the mod is in the folder of a
// multiplayer game: there the script went wrong and CLEO stopped it with an error window that pauses the game (seen when a race of the server
// put the player on the start of a race of the mod). So the script ends at once when samp.dll is loaded. GetModuleHandleA only looks for the
// library, it never loads it. Uses the variables 0 and 1 and gives them back as 0
export function scriptStart(a) {
  a.op(0x0000);
  a.op(0x0AA2, str('kernel32.dll'), lv(0));
  a.op(0x0AA4, str('GetModuleHandleA'), lv(0), lv(1));
  a.op(0x0AA7, lv(1), int(1), int(0), str('samp.dll'), lv(1), { end: true }); // (without the end, CLEO skips what comes after it up to a zero)
  a.op(0x0AA3, lv(0));
  a.op(0x00D6, int(0)).op(0x0039, lv(1), int(0)).op(0x004D, ref('samp_end'));
  a.jump('samp_no');
  a.label('samp_end').op(0x004E);
  a.label('samp_no').op(0x0006, lv(0), int(0)).op(0x0006, lv(1), int(0));
}

// Waits until the game has a player to talk about (before that its handle means nothing). In a game opened by the test the scripts of the mod end here:
// the test does their work (`given`: the shared variable that says it)
export function waitPlayer(a, given = LIVE_TAKEN) {
  a.label('wp').op(0x0001, int(250));
  a.op(0x00D6, int(0)).op(0x0256, int(0)).op(0x004D, ref('wp'));
  if (!stopOf && modNumber) {
    a.op(0x0AB4, int(given), lv(PLAYER));
    a.op(0x00D6, int(0)).op(0x0039, lv(PLAYER), int(modNumber)).op(0x004D, ref('wp_go'));
    a.op(0x004E).label('wp_go');
  }
  a.op(0x01F5, int(0), lv(PLAYER));
}

// A saved game keeps what the scripts leave in the world (objects, pickups, radar icons): a save made with the mod would carry things of the mod
// (models that only the mod has) and would not load without it. CLEO+ runs a piece of the script (the label 'sv') just before the game writes
// a save: it removes all of that, and the script makes it again afterwards, so the save has nothing from the mod.
function saveGuard(a) {
  a.op(0x0006, lv(FLAG), int(0));
  a.op(0x0ED1, int(1), ref('sv'), lv(SLOT));
}

// Waits (one tick at a time) until the model is in memory
export function loadModel(a, model, tag) {
  a.op(0x0247, int(model));
  a.label('lm' + tag).op(0x0001, int(0));
  a.op(0x00D6, int(0)).op(0x0248, int(model)).op(0x004D, ref('lm' + tag));
}

// The objects attached to what the script made (a car, an object that moves, a gate): each one is made where the editor shows it and attached
// at its offsets, with its handle in the variable `first` + its index. On a car they have no collision (a solid one would push the car around).
// kids: { model, x, y, z, ox, oy, oz, rx, ry, rz }. `tag` makes the labels unique. first: with a label (a text) in place of a variable, the
// handles stay there, in the script itself (4 bytes for each one, see Asm.raw), and T0 and T1 are used: for more objects than the variables hold
// loadKids comes before the thing that carries them is made: a script that waited for a model with half of them made would leave them in a game
// saved at that moment
export function loadKids(a, kids, tag) { [...new Set(kids.map(k => k.model))].forEach((m, j) => loadModel(a, m, `${tag}m${j}`)); }
const kidAt = (a, first, j) => a.op(0x0AC6, ref(first), lv(T1)).op(0x000A, lv(T1), int(4 * j));
export function attachKids(a, kids, host, car, first, tag) {
  const kept = typeof first === 'string';
  kids.forEach((k, j) => {
    const h = lv(kept ? T0 : first + j);
    a.op(0x029B, int(k.model), flt(k.x), flt(k.y), flt(k.z), h);                                // (0107 would put it half its height above)
    a.op(car ? 0x0681 : 0x069A, h, lv(host), flt(k.ox), flt(k.oy), flt(k.oz), flt(k.rx), flt(k.ry), flt(k.rz));
    if (car) a.op(0x0382, h, int(0));
    if (kept) kidAt(a, first, j).op(0x0A8C, lv(T1), int(4), h, int(0));
  });
  for (const m of new Set(kids.map(k => k.model))) a.op(0x0249, int(m));
}
// The speed of an object that a script moves by its position: the game takes who stands on something along by its speed (CPhysical: move speed at
// +0x44, turn speed at +0x50, for 1/50 s), so without it he stays in the air while a lift or a ferry leaves. from, to: the poses of the way, ms: its
// time; no way: it stands still. The turn counts only when it is a level one. tmp: a free variable
export function objectSpeed(a, obj, tmp, from = null, to = null, ms = 0) {
  const s = from && ms > 0 ? 20 / ms : 0, level = s && ![from.rx, from.ry, to.rx, to.ry].some(v => Math.abs(v) > 0.01);
  const v = s ? [to.x - from.x, to.y - from.y, to.z - from.z].map(d => d * s) : [0, 0, 0], w = [0, 0, level ? (to.rz - from.rz) * Math.PI / 180 * s : 0];
  a.op(0x0A98, obj, tmp).op(0x000A, tmp, int(0x44));
  [...v, ...w].forEach((n, k) => { if (k) a.op(0x000A, tmp, int(4)); a.op(0x0A8C, tmp, int(4), flt(n), int(0)); });
}
// Takes them away (the ones that still exist)
export function dropKids(a, kids, first, tag) {
  const kept = typeof first === 'string';
  kids.forEach((k, j) => {
    const h = lv(kept ? T0 : first + j);
    if (kept) kidAt(a, first, j).op(0x0A8D, lv(T1), int(4), int(0), h);
    a.op(0x00D6, int(0)).op(0x03CA, h).op(0x004D, ref(`${tag}_${j}`));
    a.op(0x0108, h);
    a.label(`${tag}_${j}`);
  });
}

// items: each one has x, y, z and `vars` (variables kept). spawn(a, e, i, base) creates it; manage(a, e, i, base) runs while it exists.
// spawn may jump to the label 'n' + i to make it at a later turn. subs(a) writes the subroutines of the script (after the loop).
// drop(a, e, i, base) takes it away for good (only in the copies of the test, see withStop; without it, save does it).
// away(a, e, i) runs while it is not made and the player is far: a request of an action to it (a gate, GATE_REQ) is dropped there, or it would
// run when the player comes back (and keep the box from the other requests). The routes of cleoRoutes.js (rid) drop theirs (ROUTE_REQ) here
export function nearScript(items, { radius, wait, spawn, manage, init, pre, save, subs, drop, away }) {
  const a = new Asm();
  scriptStart(a);
  waitPlayer(a);
  let next = 0;
  for (const e of items) { e.base = next; next += e.vars; for (let k = 0; k < e.vars; k++) a.op(0x0006, lv(e.base + k), int(0)); }
  init?.(a);
  if (save) saveGuard(a);
  a.label('loop');
  a.op(0x0001, int(wait));
  pre?.(a);
  items.forEach((e, i) => {
    const base = e.base;
    const far = away ? () => away(a, e, i) : Number.isInteger(e.rid) ? () => {
      const key = routeRequest(e.rid, 0, 0);
      a.op(0x0AB4, int(ROUTE_REQ), lv(T0));
      a.op(0x00D6, int(1)).op(0x0029, lv(T0), int(key)).op(0x001B, int(key + 128), lv(T0)).op(0x004D, ref('n' + i));
      a.op(0x0AB3, int(ROUTE_REQ), int(0));
    } : null;
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(0)).op(0x004D, ref('m' + i));                // not created yet?
    a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), flt(e.x), flt(e.y), flt(e.z), flt(radius), flt(radius), flt(radius), int(0)).op(0x004D, ref(far ? 'zf' + i : 'n' + i)); // near?
    spawn(a, e, i, base);
    a.op(0x0006, lv(base), int(1));
    a.jump('n' + i);
    if (far) {
      a.label('zf' + i);
      far();
      a.jump('n' + i);
    }
    a.label('m' + i);
    if (manage) manage(a, e, i, base);
    a.label('n' + i);
  });
  a.jump('loop');
  subs?.(a);
  if (save) {
    a.label('sv');
    items.forEach((e, i) => save(a, e, i, e.base));
    a.op(0x0ED0);
  }
  if (stopOf && drop) {
    a.label('stop');
    items.forEach((e, i) => drop(a, e, i, e.base));
    a.op(0x004E);
  }
  return a.build();
}

// ---------------------------------------------------------------------------  what happens when a checkpoint or a pickup is used
// The vehicle of the action "give a vehicle": a model of the game's vehicles (400 to 611), never a train (it needs its rails) nor a trailer (it has
// no seat for the player). `carOk` is false when the game data says the model is not a vehicle
const NOT_GIVEN = new Set([449, 537, 538, 569, 570, 590, 435, 450, 584, 591, 606, 607, 608, 610, 611]);
export const giveVehicleOk = (model, carOk = true) => Number.isInteger(model) && model >= 400 && model <= 611 && !NOT_GIVEN.has(model) && carOk !== false;
// act: the action (see makeAction in project.js); x, y, z: where the item is. `id` makes the labels of this copy unique.
// T6 is left at 1 when the action happened and at 0 when it did not (the player could not pay).
// A request to the script of a gate or of an object that moves by stages, through one shared variable (the box) that the script clears when it
// takes it. The box may still hold a request of another action of this same moment (two actions in a row): wait for the script to take that one
// first, at most half a second (a script that is not running, its object far away, never takes it)
export const ASK_WAITS = new Set(['gate', 'route']);
function askScript(a, box, value, u) {
  a.op(0x0006, lv(T1), int(0));
  a.label(u('ask'));
  a.op(0x0AB4, int(box), lv(T0));
  a.op(0x00D6, int(1)).op(0x8039, lv(T0), int(0)).op(0x001B, int(10), lv(T1)).op(0x004D, ref(u('put')));
  a.op(0x0001, int(50)).op(0x000A, lv(T1), int(1)).jump(u('ask'));
  a.label(u('put'));
  a.op(0x0AB3, int(box), int(value));
}

// May the game be saved now? Goes on when it may, or to the label 'nosave'. The game itself never saves in these moments, and the saved game would not open:
// - a mission of the game is on ($ONMISSION, which the races and the sequences of the mod also use: these leave it before a save): its script is
//   not in the file, and the game stops there when it is loaded;
// - the player is up in the air in an aircraft: he has to get out of it to be saved (see 'save')
function canSave(a, u) {
  a.op(0x00D6, int(0)).op(0x0038, gv(ON_MISSION), int(0)).op(0x004D, ref(u('sm')));
  a.jump(u('sn'));
  a.label(u('sm'));
  a.op(0x01BD, lv(T0)).op(0x0AB4, int(BUSY_VAR), lv(T1)).op(0x0062, lv(T0), lv(T1));
  a.op(0x00D6, int(1)).op(0x0029, lv(T0), int(0)).op(0x001B, int(BUSY), lv(T0)).op(0x004D, ref(u('nosave')));
  a.label(u('sn'));
  a.op(0x00D6, int(0)).op(0x04C8, lv(PLAYER)).op(0x004D, ref(u('sk')));
  a.op(0x03C0, lv(PLAYER), lv(T3)).op(0x00D6, int(0)).op(0x01F3, lv(T3)).op(0x004D, ref(u('sk')));
  a.op(0x00AA, lv(T3), lv(T0), lv(T1), lv(T2)).op(0x02CE, lv(T0), lv(T1), lv(T2), lv(T3)).op(0x0063, lv(T2), lv(T3));
  a.op(0x00D6, int(0)).op(0x0023, flt(5), lv(T2)).op(0x004D, ref(u('nosave')));
  a.label(u('sk'));
}

export function emitAction(a, act, x, y, z, id, dist = 3) {
  // A vehicle the game cannot make (not a car of the game: it fell at once) is not given, nor charged for: only the message stays
  if (act.type === 'vehicle' && !giveVehicleOk(act.model, act.carOk)) act = { ...act, type: 'none', price: 0 };
  const u = (n) => n + id;
  const price = act.price | 0;
  if (act.type === 'save') canSave(a, u);
  if (price > 0) {
    a.op(0x010B, int(0), lv(T0));                                                              // the player's money
    a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(price - 1)).op(0x004D, ref(u('poor')));
    a.op(0x0109, int(0), int(-price));
  }
  switch (act.type) {
    case 'health':
      if (act.heal > 0) {
        // some health, up to the player's max health now (below)
        a.op(0x0A8D, int(0xB7CEE7), int(1), int(0), lv(T0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(99)).op(0x004D, ref(u('hm')));
        a.jump(u('hn'));
        a.label(u('hm')).op(0x0006, lv(T0), int(100));
        a.label(u('hn')).op(0x0226, lv(PLAYER), lv(T1)).op(0x000A, lv(T1), int(act.heal | 0));
        a.op(0x00D6, int(0)).op(0x001D, lv(T1), lv(T0)).op(0x004D, ref(u('ho')));
        a.op(0x0085, lv(T1), lv(T0));
        a.label(u('ho')).op(0x0223, lv(PLAYER), lv(T1));
        break;
      }
      // up to the player's max health now (100 at the start, up to 176 with the Max Health stat): the byte the game keeps for it in
      // CPlayerInfo (0xB7CD98 + 0x14F), the one its health cheat uses
      a.op(0x0A8D, int(0xB7CEE7), int(1), int(0), lv(T0));
      a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(99)).op(0x004D, ref(u('hd')));
      a.op(0x0223, lv(PLAYER), lv(T0));
      a.jump(u('end'));
      a.label(u('hd')).op(0x0223, lv(PLAYER), int(100));                                          // never less than a full bar of a new game
      break;
    case 'armour': a.op(0x035F, lv(PLAYER), int(act.amount || 100)); break;
    case 'money': a.op(0x0109, int(0), int(act.amount | 0)); break;
    case 'weapon': {
      const model = weaponModel(act.weapon);
      if (model) loadModel(a, model, 'x' + id);
      a.op(0x01B2, lv(PLAYER), int(act.weapon), int(act.ammo));
      a.op(0x01B9, lv(PLAYER), int(act.weapon));
      if (model) a.op(0x0249, int(model));
      break;
    }
    case 'ammo':
      AMMO_WEAPONS.forEach((w, k) => {
        a.op(0x041A, lv(PLAYER), int(w), lv(T0));                                             // only what the player already has
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(0)).op(0x004D, ref(u('am' + k)));
        a.op(0x017B, lv(PLAYER), int(w), int(9999));                                          // SET (never add): 9999 for each weapon the player has
        a.label(u('am' + k));
      });
      break;
    case 'skills':
      for (let id = 69; id <= 79; id++) a.op(0x0629, int(id), int(999));                      // the skill of every weapon (stats 69 to 79) at the maximum level
      break;
    case 'wanted': {
      const op = act.wantedOp || 'set';
      if (op === 'max') {                                                                        // no more stars than this
        a.op(0x01C0, int(0), lv(T0)).op(0x00D6, int(0)).op(0x0019, lv(T0), int(act.stars | 0)).op(0x004D, ref(u('end')));
        if (act.stars > 0) a.op(0x010D, int(0), int(act.stars)); else a.op(0x0110, int(0));
        break;
      }
      if (op === 'set') { if (act.stars > 0) a.op(0x010D, int(0), int(act.stars)); else a.op(0x0110, int(0)); break; }
      // more or fewer stars than now, from 0 to 6
      a.op(0x01C0, int(0), lv(T0)).op(op === 'add' ? 0x000A : 0x000E, lv(T0), int(act.stars | 0));
      a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(6)).op(0x004D, ref(u('w1'))).op(0x0006, lv(T0), int(6));
      a.label(u('w1')).op(0x00D6, int(0)).op(0x001B, int(1), lv(T0)).op(0x004D, ref(u('w2')));
      a.op(0x0110, int(0));
      a.jump(u('end'));
      a.label(u('w2')).op(0x010D, int(0), lv(T0));
      break;
    }
    case 'disarm': a.op(0x01B9, lv(PLAYER), int(0)); break;                                     // the fists in the hand (the weapons stay)
    case 'flip':
      // the vehicle upright again, facing the way it was going
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('end')));
      a.op(0x03C0, lv(PLAYER), lv(T1)).op(0x0174, lv(T1), lv(T0)).op(0x0175, lv(T1), lv(T0));
      break;
    case 'sound':
      a.op(0x00A0, lv(PLAYER), lv(T0), lv(T1), lv(T2)).op(0x018C, lv(T0), lv(T1), lv(T2), int(act.sound | 0));
      break;
    case 'gate':
      // a gate of the mod (gateId: its place among the gates, see singleplayer.js): its script moves it
      if (Number.isInteger(act.gateId) && act.gateId >= 0) askScript(a, GATE_REQ, gateRequest(act.gateId, { open: 1, close: 2, toggle: 3 }[act.gateOp] || 3), u);
      break;
    case 'route':
      // an object of the mod that moves by stages (routeId: its place among them, see singleplayer.js): its script moves it
      if (Number.isInteger(act.routeId) && act.routeId >= 0) askScript(a, ROUTE_REQ, routeRequest(act.routeId, { start: 0, stop: 1, next: 2, goto: 3 }[act.routeOp] ?? 0, act.stop | 0), u);
      break;
    // only in the areas (cleoAreas.js): speedVar keeps the area's top speed, mid is the middle of the area
    case 'speed': if (act.speedVar >= 0) a.op(0x0006, lv(act.speedVar), int(act.speed | 0)); break;
    case 'push': {
      // away from the middle of the area, with the speed the script of Multiplayer gives (areaPawn.js), written in the game's memory: 15 m/s
      // and 7.5 up on foot, 20 and 5 up in a vehicle
      const m = act.mid || { x, y };
      a.op(0x00A0, lv(PLAYER), lv(T0), lv(T1), lv(T2)).op(0x0509, lv(T0), lv(T1), flt(m.x), flt(m.y), lv(T6));
      a.op(0x00D6, int(0)).op(0x0021, lv(T6), flt(0.1)).op(0x004D, ref(u('pm')));
      a.op(0x000F, lv(T0), flt(m.x)).op(0x0073, lv(T0), lv(T6)).op(0x000F, lv(T1), flt(m.y)).op(0x0073, lv(T1), lv(T6));
      a.jump(u('pd'));
      a.label(u('pm')).op(0x0007, lv(T0), flt(1)).op(0x0007, lv(T1), flt(0));
      a.label(u('pd')).op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('pf')));
      a.op(0x03C0, lv(PLAYER), lv(T3)).op(0x0A97, lv(T3), lv(T3));
      a.op(0x0013, lv(T0), flt(0.4)).op(0x0013, lv(T1), flt(0.4)).op(0x0007, lv(T2), flt(0.1));
      a.jump(u('pw'));
      // on foot the game puts the speed of the animation over this one: the two flags of standing go off first, as the client of SA-MP does
      a.label(u('pf')).op(0x0A96, lv(PLAYER), lv(T3)).op(0x000A, lv(T3), int(0x46C));
      a.op(0x0A8D, lv(T3), int(1), int(0), lv(T6)).op(0x0016, lv(T6), int(4)).op(0x0012, lv(T6), int(4)).op(0x0A8C, lv(T3), int(1), lv(T6), int(0));
      a.op(0x000E, lv(T3), int(0x46C));
      a.op(0x0013, lv(T0), flt(0.3)).op(0x0013, lv(T1), flt(0.3)).op(0x0007, lv(T2), flt(0.15));
      a.label(u('pw')).op(0x000A, lv(T3), int(0x44)).op(0x0A8C, lv(T3), int(4), lv(T0), int(0));
      a.op(0x000A, lv(T3), int(4)).op(0x0A8C, lv(T3), int(4), lv(T1), int(0)).op(0x000A, lv(T3), int(4)).op(0x0A8C, lv(T3), int(4), lv(T2), int(0));
      break;
    }
    case 'proof': { const v = act.on ? 1 : 0; a.op(0x02AB, lv(PLAYER), int(v), int(v), int(v), int(v), int(v)); break; }
    case 'density': a.op(0x03DE, flt(+act.peds || 0)).op(0x01EB, flt(+act.cars || 0)); break;
    case 'camera': {
      // shot: { pos, look, to, toLook, time } (singleplayer.js): still, or moving from one place to another; the game camera comes back after
      // act.time (an area that keeps it until the player leaves gives it back itself: holdCamera)
      const c = act.shot;
      if (!c) break;
      a.op(0x0925);                                                                          // (what a movement before it left)
      if (c.to && c.time > 0) {
        // (at the end of the movement the camera stays where it is: without these two the game takes it back at once)
        a.op(0x092F, int(1)).op(0x0930, int(1));
        a.op(0x0936, flt(c.pos[0]), flt(c.pos[1]), flt(c.pos[2]), flt(c.to[0]), flt(c.to[1]), flt(c.to[2]), int(c.time), int(1));
        a.op(0x0920, flt(c.look[0]), flt(c.look[1]), flt(c.look[2]), flt(c.toLook[0]), flt(c.toLook[1]), flt(c.toLook[2]), int(c.time), int(1));
      } else {
        a.op(0x015F, flt(c.pos[0]), flt(c.pos[1]), flt(c.pos[2]), flt(0), flt(0), flt(0));
        a.op(0x0160, flt(c.look[0]), flt(c.look[1]), flt(c.look[2]), int(2));
      }
      if (!act.holdCamera) a.op(0x0001, int(Math.max(500, (act.time | 0) + (c.time | 0))));
      if (!act.holdCamera) cameraBack(a);
      break;
    }
    case 'teleport':
      a.op(0x04E4, flt(act.x), flt(act.y));
      a.op(0x03CB, flt(act.x), flt(act.y), flt(act.z));
      a.op(0x00A1, lv(PLAYER), flt(act.x), flt(act.y), flt(act.z));
      a.op(0x0173, lv(PLAYER), flt(act.rot));
      a.op(0x04BB, int(0));
      a.op(0x0860, lv(PLAYER), int(0));
      break;
    case 'vehicle':
      loadModel(a, act.model, 'x' + id);
      a.op(0x00A5, int(act.model), flt(x), flt(y), flt(z + 1), lv(T1));
      a.op(0x036A, lv(PLAYER), lv(T1));
      a.op(0x01C3, lv(T1));
      a.op(0x0249, int(act.model));
      break;
    case 'repair':
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('end')));
      a.op(0x03C0, lv(PLAYER), lv(T1));
      a.op(0x0A30, lv(T1));
      break;
    case 'nitro':
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('end')));
      loadModel(a, 1010, 'x' + id);
      a.op(0x03C0, lv(PLAYER), lv(T1));
      a.op(0x06E7, lv(T1), int(1010), lv(T2));
      a.op(0x0249, int(1010));
      break;
    case 'jetpack': a.op(0x07A7, lv(PLAYER)); break;
    case 'save':
      // The game saves where the player is: he is moved `dist` meters back first (away from the item), so the saved game does not start with him
      // on the pickup or inside the checkpoint, which would open the save menu again
      a.op(0x04C4, lv(PLAYER), flt(0), flt(-dist), flt(0), lv(T0), lv(T1), lv(T2));
      a.op(0x04E4, lv(T0), lv(T1));
      a.op(0x03CB, lv(T0), lv(T1), lv(T2));
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('sf')));
      a.op(0x03C0, lv(PLAYER), lv(T3));
      a.op(0x00D6, int(0)).op(0x89AE, lv(PLAYER)).op(0x004D, ref(u('st')));                      // (a train stays on its rail)
      a.op(0x00AB, lv(T3), lv(T0), lv(T1), lv(T2)).op(0x04BA, lv(T3), flt(0));
      a.label(u('st'));
      // The game writes the player in the save only when he is on foot: a game saved inside a vehicle has no player and closes the game when it is
      // loaded. So he gets out first, by himself; when he cannot (locked in) he is put beside it
      a.op(0x0633, lv(PLAYER)).op(0x0006, lv(T2), int(0));
      a.label(u('sw')).op(0x0001, int(100)).op(0x000A, lv(T2), int(1));
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('sg')));
      a.op(0x00D6, int(0)).op(0x0019, lv(T2), int(35)).op(0x004D, ref(u('sw')));
      a.op(0x0407, lv(T3), flt(-2.5), flt(0), flt(0), lv(T0), lv(T1), lv(T2));
      a.op(0x0362, lv(PLAYER), lv(T0), lv(T1), lv(T2));
      a.jump(u('sg'));
      a.label(u('sf'));
      a.op(0x00A1, lv(PLAYER), lv(T0), lv(T1), lv(T2));
      a.label(u('sg'));
      a.op(0x03D8);
      break;
    case 'skin': {
      // Only a skin of the game's peds.ide (the story characters and the SA-MP ones are no ped there: the game crashes), and on foot.
      // CJ (0) is always loaded; his body and clothes are built again after
      const s = act.skin | 0;
      if (!spSkinOk(s)) break;
      a.op(0x00D6, int(0)).op(0x80DF, lv(PLAYER)).op(0x004D, ref(u('end')));
      if (s) loadModel(a, s, 'x' + id);
      a.op(0x09C7, int(0), int(s));
      if (s) a.op(0x0249, int(s)); else a.op(0x070D, int(0));
      break;
    }
    case 'weather':
      a.op(0x01B6, int(act.weather));
      a.op(0x01B7);
      break;
    case 'time': a.op(0x00C0, int(act.hour), int(act.minute)); break;
    case 'explosion':
      // atPlayer (the steps of a sequence, like Multiplayer): where the player is now, not at a place of the map
      if (act.atPlayer) a.op(0x00A0, lv(PLAYER), lv(T0), lv(T1), lv(T2)).op(0x020C, lv(T0), lv(T1), lv(T2), int(act.explosion));
      else a.op(0x020C, flt(x), flt(y), flt(z), int(act.explosion));
      break;
    default: {
      const st = STAT_ACTIONS[act.type];
      if (st) {
        // The value chosen (the most by default), between the least and the most the game allows for that stat
        const v = Math.max(st.min, Math.min(1000, Math.round(Number.isFinite(+act.statValue) ? +act.statValue : 1000)));
        for (const id of st.ids) {
          if (st.kind === 'f') a.op(0x062A, int(id), flt(v)); else a.op(0x0629, int(id), int(v));
        }
        if (st.flag) a.op(0x0A8C, int(st.flag), int(1), int(v >= 1000 ? 1 : 0), int(0));          // the flag of the cheat of the game (only at the most)
        // the body is built again with the new fat or muscle (the number of the player, not the character): only the one of CJ and on foot
        // (over another skin his bones come out broken)
        if (st.build) {
          a.op(0x0665, lv(PLAYER), lv(T0)).op(0x00D6, int(1)).op(0x0039, lv(T0), int(0)).op(0x80DF, lv(PLAYER)).op(0x004D, ref(u('end')));
          a.op(0x070D, int(0));
        }
      }
      break;                                                                                     // none, message: only the text
    }
  }
  a.label(u('end'));
  if (act.text) {
    // ~r~ ~g~ ~b~ ~y~ ~p~ ~w~ ~l~ ~s~ in the text change its color, as in SA-MP
    const msg = cutText(gameCodes(ascii(act.text)));
    if (msg.includes('{speed}')) {
      // the speed of the player's vehicle, in km/h (0 on foot), in the text (CLEO's formatted texts)
      const fmt = msg.replace(/%/g, '%%').replace('{speed}', '%d').replace(/\{speed\}/g, '');
      a.op(0x0006, lv(T0), int(0));
      a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(u('sp')));
      a.op(0x03C0, lv(PLAYER), lv(T1)).op(0x02E3, lv(T1), lv(T2)).op(0x0013, lv(T2), flt(3.6)).op(0x0092, lv(T0), lv(T2));
      a.label(u('sp'));
      if (act.msgStyle === 'box') a.op(0x0ACE, str(fmt), lv(T0), { end: true });
      else a.op(0x0AD1, str(fmt), int(4000), lv(T0), { end: true });
    } else if (act.msgStyle === 'box') a.op(0x0ACA, str(msg));
    else a.op(0x0ACD, str(msg), int(4000));
  }
  a.op(0x0006, lv(T6), int(1));
  if (act.type === 'save') {
    a.jump(u('saved'));
    a.label(u('nosave'));
    a.op(0x0ACD, str(cutText(gameCodes(ascii(act.noSaveText || 'Não é possível salvar agora')))), int(3000));       // noSaveText: in the language of the editor
    a.op(0x0006, lv(T6), int(0));
    a.label(u('saved'));
  }
  if (price > 0) {
    a.jump(u('paid'));
    a.label(u('poor'));
    a.op(0x0ACD, str(cutText(gameCodes(ascii(act.poorText || 'Dinheiro insuficiente')))), int(3000));                // poorText: in the language of the editor
    a.op(0x0006, lv(T6), int(0));
    a.label(u('paid'));
  }
}

// ---------------------------------------------------------------------------  the menu of a checkpoint or a pickup
// menu: { title, titleKey, hint, options: [{ ...action, key, row }] } (row: the text of its line). The texts become entries of the game's text table (CLEO's
// 0ADF, under keys of up to 7 letters) and the game's own menu panel shows them; the player picks a row with the sprint key or
// leaves with the enter/exit key. Uses the locals MENU_H and MENU_ROW, which the pickups and checkpoints scripts keep free.
export const MENU_H = 22, MENU_ROW = 23;
const MENU_VAR = 1010;                        // CLEO shared variable: the game's time when an open menu last ran
const MENU_LEAVES = new Set(['teleport', 'vehicle', 'save', 'jetpack']);
function emitMenu(a, menu, x, y, z, id, dist) {
  const u = (n) => n + id;
  // the texts as the game takes them (an older project or a long translation could pass what a script holds)
  const opts = menu.options.slice(0, 12).map(o => ({ ...o, row: cutText(ascii(o.row)) }));
  const title = cutText(ascii(menu.title)), hint = menu.hint ? cutText(ascii(menu.hint)) : '';
  if (!opts.length) return;
  a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(1)).op(0x004D, ref(u('ms')));                  // the player could not pay the action before it: no menu
  // One menu at a time (another script may have one open): the open one writes the game's time in MENU_VAR every frame, and a menu
  // only opens when that time is not from the last 300 ms (a time ahead of now is from before a saved game was loaded: free)
  const beat = () => a.op(0x01BD, lv(T0)).op(0x0AB3, int(MENU_VAR), lv(T0));
  const close = () => a.op(0x08DA, lv(MENU_H)).op(0x03E6).op(0x01B4, int(0), int(1)).op(0x0AB3, int(MENU_VAR), int(0));
  a.op(0x01BD, lv(T0)).op(0x0AB4, int(MENU_VAR), lv(T1)).op(0x0062, lv(T0), lv(T1));
  a.op(0x00D6, int(1)).op(0x0019, lv(T0), int(-1)).op(0x8019, lv(T0), int(300)).op(0x004D, ref(u('mf')));
  a.jump(u('ms'));
  a.label(u('mf'));
  beat();
  a.op(0x0ADF, str(menu.titleKey), str(title));
  opts.forEach(o => a.op(0x0ADF, str(o.key), str(o.row)));
  const longest = Math.max(title.length, ...opts.map(o => o.row.length));
  a.op(0x01B4, int(0), int(0));                                                                // the player stands still while it is open
  // the keys may still be down (the player came running): it waits until they are up, before the panel exists, or walking
  // forward would move its selection up to the last row
  a.label(u('mr')).op(0x0001, int(0));
  beat();
  a.op(0x00D6, int(22)).op(0x00E1, int(0), int(16)).op(0x00E1, int(0), int(15)).op(0x00E1, int(0), int(1)).op(0x004D, ref(u('mk')));
  a.jump(u('mr'));
  a.label(u('mk'));
  a.op(0x08D4, str(menu.titleKey), flt(29), flt(150), flt(Math.min(400, Math.max(160, longest * 9 + 24))), int(1), int(1), int(1), int(1), lv(MENU_H));
  const keys = opts.map(o => o.key);
  while (keys.length < 12) keys.push('DUMMY');
  a.op(0x08DB, lv(MENU_H), int(0), str('DUMMY'), ...keys.map(k => str(k)));
  a.op(0x090E, lv(MENU_H), int(0));                                                             // the first option starts selected
  if (hint) a.op(0x0ACA, str(hint));
  // the game takes the help box away when a pickup is taken: it is shown again half a second later, only when no help box is on the screen
  // (showing it again while it is there plays its sound once more). T1: done; 32@ is the timer of the script; the state of the box is at
  // 0xBAA474 (0: nothing shown)
  a.op(0x0006, lv(T1), int(0)).op(0x0006, lv(32), int(0));
  a.label(u('mw')).op(0x0001, int(0));
  beat();
  if (hint) {
    a.op(0x00D6, int(1)).op(0x0039, lv(T1), int(0)).op(0x0019, lv(32), int(500)).op(0x004D, ref(u('mh')));
    a.op(0x0006, lv(T1), int(1));
    a.op(0x0A8D, int(0xBAA474), int(4), int(0), lv(T0));
    a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(0)).op(0x004D, ref(u('mh')));
    a.op(0x0ACA, str(hint));
    a.label(u('mh'));
  }
  a.op(0x00D6, int(0)).op(0x0256, int(0)).op(0x004D, ref(u('mx')));                          // the player died or was arrested
  a.op(0x00D6, int(0)).op(0x00E1, int(0), int(15)).op(0x004D, ref(u('ma')));
  a.jump(u('mx'));                                                                              // leaves without choosing
  a.label(u('ma'));
  a.op(0x00D6, int(0)).op(0x00E1, int(0), int(16)).op(0x004D, ref(u('mw')));
  a.op(0x08D7, lv(MENU_H), lv(MENU_ROW));
  opts.forEach((o, k) => {
    a.op(0x00D6, int(0)).op(0x0039, lv(MENU_ROW), int(k)).op(0x004D, ref(u('mo' + k)));
    if (MENU_LEAVES.has(o.type)) {
      // it takes the player somewhere else or opens another screen: the menu closes first
      close();
      emitAction(a, o, x, y, z, id + 'o' + k, dist);
      a.jump(u('me'));
    } else {
      // the menu stays, on the same row, and the next choice waits until the key is up again
      // the hint comes back half a second later when no help box is on the screen (not while the action shows a message in it)
      emitAction(a, o, x, y, z, id + 'o' + k, dist);
      a.op(0x0006, lv(T1), int(0)).op(0x0006, lv(32), int(0));
      a.jump(u('mu'));
    }
    a.label(u('mo' + k));
  });
  a.label(u('mu')).op(0x0001, int(0));
  beat();
  a.op(0x00D6, int(0)).op(0x00E1, int(0), int(16)).op(0x004D, ref(u('mw')));
  a.jump(u('mu'));
  a.label(u('mx'));
  close();
  a.label(u('me'));
  a.op(0x0006, lv(T6), int(1));                                                                 // the item was used (whatever the option cost)
  a.label(u('ms'));
}
const hasAction = (e) => !!(e.action && e.action.type !== 'none');
const hasMenu = (e) => !!(e.menu && e.menu.options.length);
export const usesMenuOrAction = (e) => hasAction(e) || hasMenu(e);

// The stats of the player that an action can change: the id(s) of the stat, whether it is a float or an integer stat, the least value the game allows
// (and 1000 the most), whether the look of the player has to be built again and, for respect and sex appeal, the flag of the cheat of the game.
// Fat, stamina, muscle, lung capacity and max health are capped at 1000 by the game (it clamps them to 1000 when they grow); the least is 0, except the
// max health, which is 569 at the start of a new game (100 points of health; less than that would leave the player with less than the bar of a new game,
// and 0 would kill him). The respect and the sex appeal are not set by writing the stat only: the game computes both again all the time (the total
// respect from the respect, the girlfriend, clothes and fitness respect and the respect of the missions; the sex appeal from the clothes and the like)
// and the cheats for them (maximum respect, maximum sex appeal) work with a flag of the game that makes the computed value 1000 (read in the code of the
// game: the bytes at 0x96917F and 0x969180). The action puts the flag when the value is the most, and takes it away otherwise. The flags are not saved:
// after loading a game the natural value comes back
// Also: the hunger is the Energy stat (165, integer): the game keeps it from 0 to 1000 and what passes 1000 turns into fat, so it is put at exactly 1000
const STAT_ACTIONS = {
  statFat: { ids: [21], kind: 'f', min: 0, build: true }, statMuscle: { ids: [23], kind: 'f', min: 0, build: true },
  statStamina: { ids: [22], kind: 'f', min: 0 }, statLung: { ids: [225], kind: 'i', min: 0 }, statMaxHealth: { ids: [24], kind: 'f', min: 569 },
  statRespect: { ids: [68, 65, 66, 67], kind: 'f', min: 0, flag: 0x96917F }, statSex: { ids: [25], kind: 'f', min: 0, flag: 0x969180 },
  hungerOff: { ids: [165], kind: 'i', min: 1000 },
};

// pickups: { model, type, x, y, z, action }. One with an action keeps the pickup, and gives it back some seconds after it was taken
export function pickupsScript(items) {
  const list = items.map(e => ({ ...e, vars: usesMenuOrAction(e) ? 3 : 2 }));
  return nearScript(list, {
    radius: 150, wait: 250,
    save: (a, e, i, base) => {
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(1)).op(0x004D, ref('sk' + i));               // there is a pickup
      a.op(0x0215, lv(base + 1));
      a.op(0x0006, lv(base), int(0));                                                           // it is made again when the save is done
      a.label('sk' + i);
    },
    spawn: (a, e, i, base) => {
      loadModel(a, e.model, 'p' + i);
      a.op(0x0213, int(e.model), int(e.type), flt(e.x), flt(e.y), flt(e.z), lv(base + 1));
      a.op(0x0249, int(e.model));                                                              // the model is not kept in memory
    },
    manage: (a, e, i, base) => {
      if (e.vars === 2) return;
      // state 1: waiting to be taken; state 3: taken, counting to come back (state 2: taken for good)
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(1)).op(0x004D, ref('t' + i));
      a.op(0x00D6, int(0)).op(0x0214, lv(base + 1)).op(0x004D, ref('n' + i));
      if (hasAction(e)) emitAction(a, e.action, e.x, e.y, e.z, 'p' + i);
      else a.op(0x0006, lv(T6), int(1));
      if (hasMenu(e)) emitMenu(a, e.menu, e.x, e.y, e.z, 'p' + i, 3);
      a.op(0x0215, lv(base + 1));
      a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(0)).op(0x004D, ref('pk' + i));               // could not pay: the pickup stays
      if (hasMenu(e)) {
        // with a menu it comes back later instead (made again under the player, it would be taken and open the menu again)
        a.op(0x0006, lv(base), int(3)).op(0x0006, lv(base + 2), int(40));
        a.jump('n' + i);
      }
      loadModel(a, e.model, 'q' + i);
      a.op(0x0213, int(e.model), int(e.type), flt(e.x), flt(e.y), flt(e.z), lv(base + 1));
      a.op(0x0249, int(e.model));
      a.jump('n' + i);
      a.label('pk' + i);
      a.op(0x0006, lv(base), int(hasAction(e) && e.action.once ? 2 : 3)).op(0x0006, lv(base + 2), int(40));
      a.jump('n' + i);
      a.label('t' + i);
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(3)).op(0x004D, ref('n' + i));
      a.op(0x000E, lv(base + 2), int(1));
      a.op(0x00D6, int(0)).op(0x0019, lv(base + 2), int(0)).op(0x004D, ref('rb' + i));
      a.jump('n' + i);
      a.label('rb' + i);
      if (hasMenu(e)) {
        // with a menu, only once the player has left it (made again under him, it would open the menu he just closed)
        a.op(0x00D6, int(0)).op(0x00EC, lv(PLAYER), flt(e.x), flt(e.y), flt(3), flt(3), int(0)).op(0x004D, ref('ra' + i));
        a.jump('n' + i);
        a.label('ra' + i);
      }
      a.op(0x0006, lv(base), int(0));                                                           // near again: it appears again
    },
  });
}

// checkpoints: { x, y, z, radius, action }. The red cylinder of the missions of the game (a script sphere, the one the game draws for the
// places of its missions) with a point on the radar; with an action it happens when the player gets in.
// The game only draws 16 spheres at a time, so each one is made when the player is near (160 m) and removed when he goes away (220 m)
const SPHERES = 0xA91268, SPHERE_SIZE = 0x18, SPHERE_COUNT = 16, SPHERES_MAX = 12;
export function checkpointsScript(items) {
  const a = new Asm();
  scriptStart(a);
  waitPlayer(a);
  let next = 0;
  items.forEach((e) => {
    e.base = next; next += 3;
    a.op(0x0006, lv(e.base), int(0)).op(0x0006, lv(e.base + 2), int(0));
    if (e.blip) {
      a.op(0x018A, flt(e.x), flt(e.y), flt(e.z), lv(e.base + 1));                                  // the point on the radar (only when asked for)
      a.op(0x018B, lv(e.base + 1), int(2));
    }
  });
  const HID = items.length * 3;                                                                  // 1 while the radar points are away (the player is in an interior)
  a.op(0x0006, lv(HID), int(0));
  saveGuard(a);
  a.label('loop');
  a.op(0x0001, int(200));
  if (items.some(e => e.blip)) {
    // The icons of the game never show inside an interior: the points on the radar go when the player gets into one and come back when he is out
    a.op(0x09E8, lv(PLAYER), lv(T0));
    a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(0)).op(0x004D, ref('bi'));
    a.op(0x00D6, int(0)).op(0x0039, lv(HID), int(1)).op(0x004D, ref('bd'));
    items.forEach((e) => {
      if (!e.blip) return;
      a.op(0x00D6, int(0)).op(0x0039, lv(e.base), int(3)).op(0x004D, ref('bq' + e.base));
      a.jump('br' + e.base);
      a.label('bq' + e.base);
      a.op(0x018A, flt(e.x), flt(e.y), flt(e.z), lv(e.base + 1));
      a.op(0x018B, lv(e.base + 1), int(2));
      a.label('br' + e.base);
    });
    a.op(0x0006, lv(HID), int(0)).op(0x0006, lv(FLAG), int(0));
    a.jump('bd');
    a.label('bi');
    a.op(0x00D6, int(0)).op(0x0039, lv(HID), int(1)).op(0x004D, ref('bn'));
    a.jump('bh');
    a.label('bn');
    a.op(0x00D6, int(0)).op(0x0039, lv(FLAG), int(1)).op(0x004D, ref('bg'));
    a.jump('bh');
    a.label('bg');
    items.forEach((e) => {
      if (!e.blip) return;
      a.op(0x00D6, int(0)).op(0x0039, lv(e.base), int(3)).op(0x004D, ref('bs' + e.base));
      a.jump('bt' + e.base);
      a.label('bs' + e.base);
      a.op(0x0164, lv(e.base + 1));
      a.label('bt' + e.base);
    });
    a.label('bh');
    a.op(0x0006, lv(HID), int(1)).op(0x0006, lv(FLAG), int(0));
    a.label('bd');
  }
  // A save was made: the points on the radar come back (the ones of checkpoints used up for good stay away)
  a.op(0x00D6, int(0)).op(0x0039, lv(FLAG), int(1)).op(0x004D, ref('fl'));
  items.forEach((e) => {
    if (!e.blip) return;
    a.op(0x00D6, int(0)).op(0x0039, lv(e.base), int(3)).op(0x004D, ref('fb' + e.base));
    a.jump('fn' + e.base);
    a.label('fb' + e.base);
    a.op(0x018A, flt(e.x), flt(e.y), flt(e.z), lv(e.base + 1));
    a.op(0x018B, lv(e.base + 1), int(2));
    a.label('fn' + e.base);
  });
  a.op(0x0006, lv(FLAG), int(0));
  a.label('fl');
  // The game has 16 script spheres (CTheScripts::ScriptSphereArray, 0xA91268: 16 of 0x18 bytes, the first byte says it is in use) for its missions and
  // every script, and it does not check that one is free: a 17th writes over what comes after it. Before a sphere is made the ones in use are
  // counted, and it is made only while fewer than SPHERES_MAX are (the rest stay for the missions); otherwise it waits, at `wait`. Uses T0 to T3
  const sphereRoom = (wait) => a.op(0x0050, ref('sph')).op(0x00D6, int(0)).op(0x001B, int(SPHERES_MAX), lv(T1)).op(0x004D, ref(wait));
  items.forEach((e, i) => {
    const base = e.base;
    // state 0: no sphere; 1: waiting for the player; 2: the player is inside; 3: used up
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(3)).op(0x004D, ref('t' + i));
    a.jump('n' + i);
    a.label('t' + i);
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(0)).op(0x004D, ref('m' + i));
    a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), flt(e.x), flt(e.y), flt(e.z), flt(160), flt(160), flt(160), int(0)).op(0x004D, ref('n' + i));
    sphereRoom('n' + i);
    a.op(0x03BC, flt(e.x), flt(e.y), flt(e.z), flt(Math.max(0.5, e.radius)), lv(base + 2));
    a.op(0x0006, lv(base), int(1)).jump('n' + i);
    a.label('m' + i);
    // the sphere was taken away for the save while the player was inside: it comes back as it was (when there is room; it waits otherwise)
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(5)).op(0x004D, ref('m5' + i));
    sphereRoom('n' + i);
    a.op(0x03BC, flt(e.x), flt(e.y), flt(e.z), flt(Math.max(0.5, e.radius)), lv(base + 2));
    a.op(0x0006, lv(base), int(2)).jump('n' + i);
    a.label('m5' + i);
    // far away: the sphere goes
    a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), flt(e.x), flt(e.y), flt(e.z), flt(220), flt(220), flt(220), int(0)).op(0x004D, ref('r' + i));
    a.jump('k' + i);
    a.label('r' + i);
    a.op(0x03BD, lv(base + 2));
    a.op(0x0006, lv(base), int(0)).jump('n' + i);
    a.label('k' + i);
    if (usesMenuOrAction(e)) {
      const r = Math.max(1, e.radius);
      a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), flt(e.x), flt(e.y), flt(e.z), flt(r), flt(r), flt(Math.max(r, 3)), int(0)).op(0x004D, ref('o' + i));
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(1)).op(0x004D, ref('n' + i));              // already inside: nothing new
      if (hasAction(e)) emitAction(a, e.action, e.x, e.y, e.z, 'c' + i, Math.max(3, e.radius + 1));
      else a.op(0x0006, lv(T6), int(1));
      if (hasMenu(e)) emitMenu(a, e.menu, e.x, e.y, e.z, 'c' + i, Math.max(3, e.radius + 1));
      a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(0)).op(0x004D, ref('u' + i));
      if (hasMenu(e)) a.op(0x0006, lv(base), int(2));                                           // with a menu it opens again only when the player comes back in
      a.jump('n' + i);                                                                           // could not pay: it tries again when the player comes back in
      a.label('u' + i);
      if (hasAction(e) && e.action.once) {
        if (e.blip) a.op(0x0164, lv(base + 1));
        a.op(0x03BD, lv(base + 2));
        a.op(0x0006, lv(base), int(3));
      } else {
        a.op(0x0006, lv(base), int(2));
      }
      a.jump('n' + i);
      a.label('o' + i);
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(2)).op(0x004D, ref('n' + i));
      a.op(0x0006, lv(base), int(1));                                                           // went out: ready again
    }
    a.label('n' + i);
  });
  a.jump('loop');
  // How many script spheres of the game are in use: T1 (T0 the address, T2 the place, T3 its first byte)
  a.label('sph');
  a.op(0x0006, lv(T0), int(SPHERES)).op(0x0006, lv(T1), int(0)).op(0x0006, lv(T2), int(0));
  a.label('spl');
  a.op(0x0A8D, lv(T0), int(1), int(0), lv(T3));
  a.op(0x00D6, int(0)).op(0x0039, lv(T3), int(0)).op(0x004D, ref('spu'));
  a.jump('spn');
  a.label('spu').op(0x000A, lv(T1), int(1));
  a.label('spn');
  a.op(0x000A, lv(T0), int(SPHERE_SIZE)).op(0x000A, lv(T2), int(1));
  a.op(0x00D6, int(0)).op(0x001B, int(SPHERE_COUNT), lv(T2)).op(0x004D, ref('spx'));
  a.jump('spl');
  a.label('spx').op(0x0051);
  // Just before a save (see saveGuard): the points on the radar and the spheres go; the loop makes them again afterwards
  a.label('sv');
  items.forEach((e, i) => {
    const base = e.base;
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(3)).op(0x004D, ref('sa' + i));
    a.jump('sk' + i);                                                                            // used up for good: nothing is left
    a.label('sa' + i);
    if (e.blip) {
      a.op(0x00D6, int(0)).op(0x0039, lv(HID), int(1)).op(0x004D, ref('sh' + i));
      a.jump('sj' + i);                                                                          // already away
      a.label('sh' + i);
      a.op(0x0164, lv(base + 1));
      a.label('sj' + i);
    }
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(1)).op(0x004D, ref('sb' + i));
    a.op(0x03BD, lv(base + 2));
    a.op(0x0006, lv(base), int(0));
    a.jump('sk' + i);
    a.label('sb' + i);
    a.op(0x00D6, int(0)).op(0x0039, lv(base), int(2)).op(0x004D, ref('sk' + i));
    a.op(0x03BD, lv(base + 2));
    a.op(0x0006, lv(base), int(5));                                                              // the player is inside: the sphere comes back as it was
    a.label('sk' + i);
  });
  a.op(0x0006, lv(FLAG), int(1));
  a.op(0x0ED0);
  return a.build();
}

// The radar icons of the project: the script keeps the icons while the game runs and takes them away just before a save (see saveGuard)
// items: { sprite, x, y, z }. One variable each (the icon)
export function blipsScript(items) {
  const a = new Asm();
  scriptStart(a);
  waitPlayer(a);
  const make = () => items.forEach((b, i) => a.op(0x02A8, flt(b.x), flt(b.y), flt(b.z), int(b.sprite), lv(i)));
  make();
  a.op(0x0006, lv(T1), int(0));                                                                  // 1 while the icons are away because the player is in an interior
  saveGuard(a);
  // The icons of the game never show inside an interior: they go when the player gets into one (area other than 0) and come back when he is out
  a.label('loop').op(0x0001, int(500));
  a.op(0x09E8, lv(PLAYER), lv(T0));
  a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(0)).op(0x004D, ref('in'));
  a.op(0x00D6, int(0)).op(0x0039, lv(FLAG), int(1)).op(0x004D, ref('o1'));
  a.jump('mk');
  a.label('o1');
  a.op(0x00D6, int(0)).op(0x0039, lv(T1), int(1)).op(0x004D, ref('loop'));
  a.label('mk');
  make();
  a.op(0x0006, lv(T1), int(0)).op(0x0006, lv(FLAG), int(0));
  a.jump('loop');
  a.label('in');
  a.op(0x00D6, int(0)).op(0x0039, lv(T1), int(1)).op(0x004D, ref('i1'));
  a.jump('i2');
  a.label('i1');
  a.op(0x00D6, int(0)).op(0x0039, lv(FLAG), int(1)).op(0x004D, ref('i3'));
  a.jump('i2');
  a.label('i3');
  items.forEach((b, i) => a.op(0x0164, lv(i)));                                                  // (a save already took them away when the flag is 1)
  a.label('i2');
  a.op(0x0006, lv(T1), int(1)).op(0x0006, lv(FLAG), int(0));
  a.jump('loop');
  a.label('sv');
  a.op(0x00D6, int(0)).op(0x0039, lv(T1), int(1)).op(0x004D, ref('sw'));
  a.jump('sx');
  a.label('sw');
  items.forEach((b, i) => a.op(0x0164, lv(i)));
  a.label('sx');
  a.op(0x0006, lv(FLAG), int(1));
  a.op(0x0ED0);
  return a.build();
}

// actors: { skin, x, y, z, rz, invulnerable, weapon, role ('neutral', 'guard', 'enemy'), follow, respawn (seconds, 0 = stays dead), anim }
// variables: 0 state (1 there, 2 attacking, 3 going to the door the player used, 4 walking back to its place), 1 the character, 2 a counter,
// 3 who it is fighting (only for those that fight or follow)
const ENEMY_VARS = 100; // the shared variables (100 + enemy) where each enemy NPC of the mod leaves its character, so the protectors always know them
const TARGET_VARS = 400; // the shared variables (400 + guard) where each guard leaves who it is fighting: no more than two guards fight the same one
const PH_HEALTH = 1001, PH_ARMOUR = 1002, CHAOS_VAR = 1005, CHAOS_TIME = 1006; // the health and the armour the player had a moment ago
const GUARD_VARS = 700; // the shared variables of CLEO (0 to 1023) where the guards leave their characters
// The shared variables are the same for every mod in the game: each mod keeps its guards (and their targets) and its enemies from a place of its own
// in those lists of 300, chosen by its tag (from the permanent id of the project), so the NPCs of two mods do not write over each other. A mod alone
// works the same wherever its place is. `guards` and `enemies`: how many it numbers (up to 300 each). `taken`: the places the other mods installed
// in the game use ({ g: [[base, count]...], e: [...] }): when the place of the tag falls on one of them, the next free one is taken (the place of
// the tag stays when no place is free)
const LIST_SLOTS = 300;
export const tagSlots = (tag, guards, enemies) => ({ gbase: (tag >>> 0) % (LIST_SLOTS - guards + 1), ebase: Math.floor((tag >>> 0) / 7) % (LIST_SLOTS - enemies + 1) });
function freeSlot(first, count, taken) {
  if (!count || !taken?.length) return first;
  const last = LIST_SLOTS - count;
  for (let k = 0; k <= last; k++) {
    const b = (first + k) % (last + 1);
    if (!taken.some(([tb, tn]) => tn > 0 && b < tb + tn && tb < b + count)) return b;
  }
  return first;
}
export function modSlots(tag, guards, enemies, taken = {}) {
  const s = tagSlots(tag, guards, enemies);
  return { gbase: freeSlot(s.gbase, guards, taken.g), ebase: freeSlot(s.ebase, enemies, taken.e) };
}
export const ACTORS_BUDGET = 20;
const DM_EMPTY = 65542; // the empty decision maker template of the game (m_empty.ped): no response to any event
// The health of a NPC: 100 by default, 1 the least. The game keeps it as a float, and the higher it is the bigger the damages lost in the
// rounding (at 100000 only those under 0.004 point; at 16.7 million everything under 1 point, and the NPC no longer dies of small damages):
// 100000 is the most that still takes every damage the game deals
export const NPC_HEALTH_MAX = 100000;
export const npcHealth = (v) => { const n = Math.round(+v); return Number.isFinite(n) && v !== '' && v != null ? Math.max(1, Math.min(NPC_HEALTH_MAX, n)) : 100; };

// A NPC that fights or follows keeps one more variable (who it is fighting). The ones that follow or chase also share variables with the door logic, so fewer fit in a script
// An invulnerable one that follows or chases keeps one more, the last: the vehicle it made invulnerable (it is made normal again when the NPC leaves it)
export const npcVars = (e) => (e.role === 'guard' ? (e.follow ? 8 : 6) : e.role !== 'neutral' && e.follow ? 4 : 3) + (e.invulnerable && npcTravels(e) ? 1 : 0);
// The kind of character the NPCs are (a gang member): the game does not count a crime against gang members, so running one over or hurting one
// brings no stars (the civilians, type 4, do)
const NPC_TYPE = 16;
// The enemies of the mod are members of another gang no gang of the game uses (GANG9): members of the same gang take no damage from each
// other, so with the protectors' ped type they could never be hurt by them (the protectors gave them up and stood still beside them)
const ENEMY_TYPE = 15;
// The game keeps a record of every task a script gives to a character (05D3, 05CA, ...) in a table of 128 places, and it does not check that the
// table has room: when it is full the next task goes to the place before the table, the character is not given the task (it stands there) and the
// game fails soon after (found in a crash dump: 128 of 128 places taken, 103 of them by 05D3 and 24 by 05CA). The script taskguard counts the free
// places (the shared variable TASK_FREE holds that number plus 1, 0 = not measured) and the NPCs give no new task of those while few are left
const TASK_FREE = 1008, TASK_TABLE = 0xC0B1E8, TASK_PLACES = 128, TASK_MIN_FREE = 12;
const TARGET_LIMIT = 8000; // a protector that has not hurt its target in this time (ms) gives it up (see IGN_VARS) and looks for another
const COVER_KEEP = 5000;   // how long (ms) a target that was not hurt but is not proof (behind cover) stays given up
// The proofs of a character (02AB) in the flags of its physical part (dword at +0x40): against bullets and against melee
const PROOF_BULLET = 0x40000, PROOF_MELEE = 0x200000;
// The same flags of a vehicle that 02AC sets (bullets, fire, collisions, melee, explosions), and how the vehicle of an invulnerable NPC keeps them
// beside its handle (a handle is below 2^24): shifted up by CV_SHIFT, above CV_HANDLE
const CV_PROOFS = 0xBC0000, CV_SHIFT = 6, CV_HANDLE = 0xFFFFFF;
// What a protector saw of its target meanwhile, kept above the health in the same variable (thp: the low 16 bits are the health it had):
// this protector hurt it (it was the last one who hurt it at some check), and this protector shot
const SEEN_HIT = 0x10000, SEEN_SHOT = 0x20000, SEEN_HP = 0xFFFF;
// The game does no damage with the shots of a character at a target that is not on the screen (tested: the same shooters killed an enemy
// in front of the camera in two seconds and never hurt it beside or behind the player). In a mission the camera often stays on the player
// (Green Sabre: kneeling beside Sweet) and the protectors shot at the enemies round him for ever. So while a protector shoots at a target
// off the screen with nothing in between, the script takes the damage of one shot of its weapon (weapon.dat) off it at each turn
const GUN_DAMAGE = { 22: 25, 23: 40, 24: 70, 25: 30, 26: 30, 27: 30, 28: 20, 29: 25, 30: 30, 31: 30, 32: 20, 33: 75, 34: 125, 35: 75, 36: 75, 37: 25, 38: 140 };
// The slot of a weapon in the ped (the weapons of the ped are in an array by slot)
const weaponSlot = (w) => (w >= 22 && w <= 24 ? 2 : w >= 25 && w <= 27 ? 3 : w === 28 || w === 29 || w === 32 ? 4 : w === 30 || w === 31 ? 5 : w === 33 || w === 34 ? 6 : w >= 35 && w <= 38 ? 7 : 8);
export const npcTravels = (e) => e.role !== 'neutral' && !!e.follow;

// Plays the animation of the NPC (asking for it first and waiting until it is there, then letting go of it). The PED library is never asked
// for nor let go of: the game loads it at the start and keeps it (it holds the walking and standing of every character); letting go of it
// took it out of memory and the game froze at the next model it loaded (found in the game: protectors with a neutral NPC playing IDLE_chat)
function playAnim(a, e, h, tag) {
  const permanent = String(e.anim.lib).toUpperCase() === 'PED';
  if (!permanent) {
    a.op(0x04ED, strn(e.anim.lib));
    a.label('aw' + tag).op(0x0001, int(0));
    a.op(0x00D6, int(0)).op(0x04EE, strn(e.anim.lib)).op(0x004D, ref('aw' + tag));
  }
  a.op(0x0605, lv(h), strn(e.anim.name), strn(e.anim.lib), flt(e.anim.delta), int(e.anim.loop ? 1 : 0), int(e.anim.lockx ? 1 : 0), int(e.anim.locky ? 1 : 0), int(e.anim.freeze ? 1 : 0), int(e.anim.time | 0));
  if (!permanent) a.op(0x04EF, strn(e.anim.lib));
}

// ---------------------------------------------------------------------------  the story characters as NPCs
// The story characters (Sweet, Big Smoke, The Truth...) are no ped of the game's peds.ide: asking for their number as a model waited for ever, or
// the game fell. The missions load them into the special slots (LOAD_SPECIAL_CHARACTER, 023C: slot 1 to 10 = the models 290 to 299) and make the
// character with the model of the slot. The editor numbers them as SA-MP does: here each one has the name of its model in gta3.img
export const STORY_SKINS = {
  1: 'truth', 2: 'maccer', 3: 'andre', 4: 'bbthin', 5: 'bb', 6: 'emmet', 8: 'janitor', 42: 'jethro', 65: 'kendl', 74: 'dwayne', 86: 'ryder2',
  119: 'sindaco', 149: 'smokev', 208: 'suzie', 265: 'tenpen', 266: 'pulaski', 267: 'hern', 268: 'dwayne', 269: 'smoke', 270: 'sweet', 271: 'ryder',
  272: 'forelli', 273: 'tbone', 289: 'zero', 290: 'rose', 291: 'paul', 292: 'cesar', 293: 'ogloc', 294: 'wuzimu', 295: 'torino', 296: 'jizzy',
  297: 'maddogg', 298: 'cat', 299: 'claude',
};
export const storySkin = (id) => (Object.hasOwn(STORY_SKINS, id) ? STORY_SKINS[id] : null);
// The mod takes only the slots the story never uses (the missions of main.scm load characters only in 1 to 5 and in 10): 6 to 9. A slot that
// already has the character is shared (any number of NPCs of the same character); otherwise one that no character in the world uses takes it
// (the game counts the characters made with each model). With 4 different characters near at once, the next one waits until a slot is free
const STORY_SLOTS = [9, 8, 7, 6], SLOT_MODEL = 289;   // the model of a slot: 289 + the slot
// CModelInfo::ms_modelInfoPtrs: the info of each model, with the key of its name at +4 and how many entities use it at +8 (16 bits)
const MODEL_INFOS = 0xA9B0C8, MI_KEY = 4, MI_REFS = 8;
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
// The key the game keeps for the name of a model (CKeyGen::GetUppercaseKey: the CRC-32 of the name in capitals, without the last inversion)
export function modelKey(name) {
  let k = 0xFFFFFFFF;
  for (const ch of String(name).toUpperCase()) k = (CRC_TABLE[(k ^ ch.charCodeAt(0)) & 0xFF] ^ (k >>> 8)) >>> 0;
  return k | 0;
}
// The subroutine 'stk' (once in a script that makes story characters): finds the slot for the character whose key is in `v.key` and leaves it in
// `v.slot` (0 when every slot has another character in use). `v`: the local variables of loadStory (`tmp` and `model` are only work here)
export function storySlotSub(a, v) {
  a.label('stk');
  STORY_SLOTS.forEach((k) => {
    a.op(0x0A8D, int(MODEL_INFOS + 4 * (SLOT_MODEL + k)), int(4), int(0), lv(v.tmp));
    a.op(0x00D6, int(0)).op(0x0019, lv(v.tmp), int(0xFFFF)).op(0x004D, ref('stk' + k));       // (an address is read only when it is one)
    a.op(0x000A, lv(v.tmp), int(MI_KEY)).op(0x0A8D, lv(v.tmp), int(4), int(0), lv(v.model));
    a.op(0x00D6, int(0)).op(0x003B, lv(v.model), lv(v.key)).op(0x004D, ref('stk' + k));
    a.op(0x0006, lv(v.slot), int(k)).op(0x0051);
    a.label('stk' + k);
  });
  STORY_SLOTS.forEach((k) => {
    a.op(0x0A8D, int(MODEL_INFOS + 4 * (SLOT_MODEL + k)), int(4), int(0), lv(v.tmp));
    a.op(0x00D6, int(0)).op(0x0019, lv(v.tmp), int(0xFFFF)).op(0x004D, ref('stf' + k));
    a.op(0x000A, lv(v.tmp), int(MI_REFS)).op(0x0A8D, lv(v.tmp), int(2), int(0), lv(v.model));
    a.op(0x00D6, int(0)).op(0x0039, lv(v.model), int(0)).op(0x004D, ref('stf' + k));
    a.op(0x0006, lv(v.slot), int(k)).op(0x0051);
    a.label('stf' + k);
  });
  a.op(0x0006, lv(v.slot), int(0)).op(0x0051);
}
// Loads the story character `name` into its slot (see storySlotSub, which must be in the same script) and leaves its model in `v.model`, to make
// the character with it; then a.op(0x0296, lv(v.slot)) lets the model go, as the missions do (the character holds it while it lives). Jumps to `fail`
// when no slot is free now, when the model did not load in about 5 seconds, or when another character took the slot meanwhile (try again later).
// `v`: local variables { slot, model, key, tmp }; `tag` makes the labels unique
export function loadStory(a, name, v, tag, fail) {
  a.op(0x0006, lv(v.key), int(modelKey(name)));
  a.op(0x0050, ref('stk'));
  a.op(0x00D6, int(0)).op(0x0039, lv(v.slot), int(0)).op(0x004D, ref('sl' + tag));
  a.jump(fail);
  a.label('sl' + tag);
  a.op(0x023C, lv(v.slot), str(name));
  a.op(0x0006, lv(v.tmp), int(0));
  a.label('sw' + tag).op(0x0001, int(0));
  a.op(0x00D6, int(0)).op(0x023D, lv(v.slot)).op(0x004D, ref('sn' + tag));
  a.jump('sk' + tag);
  a.label('sn' + tag);
  a.op(0x000A, lv(v.tmp), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(v.tmp), int(300)).op(0x004D, ref('sw' + tag));
  a.op(0x0296, lv(v.slot));
  a.jump(fail);
  // the slot still has this character (another mod or script may have put another one in it while it loaded)
  a.label('sk' + tag);
  a.op(0x0085, lv(v.model), lv(v.slot)).op(0x000A, lv(v.model), int(SLOT_MODEL));
  a.op(0x0085, lv(v.tmp), lv(v.model)).op(0x0012, lv(v.tmp), int(4)).op(0x000A, lv(v.tmp), int(MODEL_INFOS));
  a.op(0x0A8D, lv(v.tmp), int(4), int(0), lv(v.tmp));
  a.op(0x00D6, int(0)).op(0x0019, lv(v.tmp), int(0xFFFF)).op(0x004D, ref(fail));
  a.op(0x000A, lv(v.tmp), int(MI_KEY)).op(0x0A8D, lv(v.tmp), int(4), int(0), lv(v.tmp));
  a.op(0x00D6, int(0)).op(0x003B, lv(v.tmp), lv(v.key)).op(0x004D, ref(fail));
}

// A skin the singleplayer game has as a ped or as a story character (the SA-MP-only ones, 300 to 311, are not in the game), and an animation
// whose names fit the game's own text (15 letters: a longer one cannot be written for 0605)
export const npcSkinOk = (e) => spSkinOk(e.skin) || !!storySkin(e.skin);
// the variables of the actors scripts for loadStory (only while a NPC is made)
const STORY_VARS = { slot: T7, model: T8, key: T9, tmp: T10 };
export const npcAnimOk = (anim) => !anim || (String(anim.lib || '').length <= 15 && String(anim.name || '').length <= 15);

export function actorsScript(items) {
  const list = items.filter(npcSkinOk).map(e => ({ ...e, anim: npcAnimOk(e.anim) ? e.anim : null, vars: npcVars(e) }));
  // The NPCs keep the variables below 20 (ACTORS_BUDGET): 20 to 23 are T10 to T7. A script of 24 that mixed protectors with other NPCs had their
  // characters written over by the protectors' work and the game fell at the next order given to them (found in the game: a crash at 0x40491E)
  if (list.reduce((n, e) => n + e.vars, 0) > ACTORS_BUDGET) throw new Error('actors_budget');
  const guards = list.filter(e => e.role === 'guard');
  return nearScript(list, {
    radius: 120, wait: 125,
    drop: (a, e, i, base) => {
      a.op(0x00D6, int(0)).op(0x8039, lv(base), int(0)).op(0x004D, ref('dn' + i));
      a.op(0x00D6, int(0)).op(0x056D, lv(base + 1)).op(0x004D, ref('dn' + i));
      a.op(0x009B, lv(base + 1));
      a.label('dn' + i);
    },
    subs: list.some(e => storySkin(e.skin)) ? (a) => storySlotSub(a, STORY_VARS) : null,
    // CJ NPCs come out see-through when they are made while a new game is still starting (the clothes of the player are not built yet): the script
    // that has them waits a few seconds before it makes any NPC
    init: (a) => { if (list.some(e => e.skin === 0)) a.op(0x0001, int(3000)); },
    // the player's coordinates
    pre: (a) => {
      a.op(0x00A0, lv(PLAYER), lv(T1), lv(T2), lv(T3));
    },
    spawn: (a, e, i, base) => {
      const h = base + 1, gb = e.gbase | 0, eb = e.ebase | 0;
      // CJ (skin 0) is the player's own model: it is always in memory (asking for it and letting it go would take it away from the player)
      // (BUILD_PLAYER_MODEL takes the number of the player, 0, not the handle of his character: with the handle it took the game down)
      const story = storySkin(e.skin);
      if (story) {
        // a story character: its model is loaded into a special slot (see loadStory); with no slot free now it is made at a later turn
        loadStory(a, story, STORY_VARS, 'st' + i, 'n' + i);
        a.op(0x009A, int(e.role === 'enemy' ? ENEMY_TYPE : NPC_TYPE), lv(STORY_VARS.model), flt(e.x), flt(e.y), flt(e.z), lv(h));
        a.op(0x0296, lv(STORY_VARS.slot));
      } else {
        if (e.skin !== 0) loadModel(a, e.skin, 'a' + i);
        a.op(0x009A, int(e.role === 'enemy' ? ENEMY_TYPE : NPC_TYPE), int(e.skin), flt(e.x), flt(e.y), flt(e.z), lv(h));   // a gang member of that skin
        if (e.skin !== 0) a.op(0x0249, int(e.skin));                                            // the model is not kept in memory (the NPC holds it while it lives)
      }
      a.op(0x0173, lv(h), flt(e.rz));
      if (e.invulnerable) a.op(0x02AB, lv(h), int(1), int(1), int(1), int(1), int(1));
      else a.op(0x02AB, lv(h), int(0), int(0), int(0), int(1), int(0));                        // a car does not hurt it: running it over is not a crime
      // Its health (invulnerability comes first): the most goes up too, so the game keeps the value
      const hp = npcHealth(e.health);
      if (!e.invulnerable && hp !== 100) {
        if (hp > 100) a.op(0x08AF, lv(h), int(hp));
        a.op(0x0223, lv(h), int(hp));
      }
      if (e.weapon) {
        const model = weaponModel(e.weapon);
        if (model) loadModel(a, model, 'w' + i);
        a.op(0x01B2, lv(h), int(e.weapon), int(e.ammoInfinite === false ? Math.max(1, e.ammo | 0 || 100) : 3000));
        a.op(0x01B9, lv(h), int(e.weapon));
        if (model) a.op(0x0249, int(model));
      }
      if (e.role === 'neutral') {
        // It reacts to nothing: the empty decision maker of the game has no answer to any event (the player talking to it or aiming at it, being
        // hit, pushed or shot, other characters, cars), it does not look for threats, stays in its place and plays no animation of being hurt
        // (its position is also frozen once it stands on the ground, see holdPlace)
        a.op(0x060B, lv(h), int(DM_EMPTY));
        a.op(0x0350, lv(h), int(1));
        a.op(0x0688, lv(h), int(0), int(0), int(0));
        a.op(0x0946, lv(h), int(1));
        a.op(0x0ED9, lv(h), int(1));
      } else {
        a.op(0x02E2, lv(h), int(e.role === 'guard' ? 100 : 80));                                // aim (the protectors never miss on purpose)
        a.op(0x07DD, lv(h), int(e.role === 'guard' ? 100 : 70));                                // how often it shoots
      }
      if (e.role !== 'neutral') a.op(0x04D8, lv(h), int(0));                                    // it does not drown in the water: it swims
      if (e.role !== 'neutral' && e.follow) a.op(0x0588, lv(h), int(1));                        // the ground stays loaded around it, wherever it walks
      if (e.role === 'guard' && e.gid >= 0) a.op(0x0AB3, int(GUARD_VARS + gb + e.gid), lv(h));        // so the other guards know it is an ally
      if (e.role === 'guard' && e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
      if (e.role === 'enemy' && e.eid >= 0) a.op(0x0AB3, int(ENEMY_VARS + eb + e.eid), lv(h));
      if (!e.weapon && e.anim) playAnim(a, e, h, 's' + i);
    },
    manage: (a, e, i, base) => {
      const st = base, h = base + 1, cnt = base + 2, tgt = base + 3, tt = base + 4, pd = base + 5, done = 'n' + i;
      const gb = e.gbase | 0, eb = e.ebase | 0;   // where the guards and the enemies of this mod start in the shared lists (see modSlots)
      const thp = base + (e.follow ? 7 : 5);   // a protector: the health its target had when it took it (or when it last saw it hurt)
      // That health is kept below the bits of what it saw (SEEN_HP): a target with 65536 or more ran into them, and the protector never let it go
      const hpCap = (v, tag) => {
        a.op(0x00D6, int(0)).op(0x0019, lv(v), int(SEEN_HP)).op(0x004D, ref(L(tag)));
        a.op(0x0006, lv(v), int(SEEN_HP));
        a.label(L(tag));
      };
      const travel = e.role === 'guard' && !!e.follow;
      // the vehicle an invulnerable NPC that follows or chases made invulnerable (see npcVars), and how it is given back as it was (when it still exists).
      // The variable keeps its handle (CV_HANDLE) and, above it, the proofs it had before (CV_PROOFS shifted by CV_SHIFT): a vehicle that had none
      // becomes normal again; one that already had some (a vehicle of the project made indestructible, one of a mission) gets exactly those back and
      // stays undamageable, as it was. Uses T5..T7
      const cv = e.invulnerable && npcTravels(e) ? base + npcVars(e) - 1 : -1;
      const carBack = (tag) => {
        a.op(0x00D6, int(0)).op(0x8039, lv(cv), int(0)).op(0x004D, ref(L('cb' + tag)));
        a.op(0x0B10, lv(cv), int(CV_HANDLE), lv(T7));
        a.op(0x00D6, int(0)).op(0x056E, lv(T7)).op(0x004D, ref(L('cc' + tag)));
        a.op(0x0B15, lv(cv), int(CV_SHIFT), lv(T6)).op(0x0B10, lv(T6), int(CV_PROOFS), lv(T6));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(0)).op(0x004D, ref(L('cp' + tag)));
        a.op(0x02AC, lv(T7), int(0), int(0), int(0), int(0), int(0));
        a.op(0x03F5, lv(T7), int(1));
        a.op(0x053F, lv(T7), int(1));
        a.jump(L('cc' + tag));
        a.label(L('cp' + tag));
        a.op(0x0A97, lv(T7), lv(T7)).op(0x0A8E, lv(T7), int(0x40), lv(T7));
        a.op(0x0A8D, lv(T7), int(4), int(0), lv(T5));
        a.op(0x0B10, lv(T5), int(~CV_PROOFS), lv(T5)).op(0x0B11, lv(T5), lv(T6), lv(T5));
        a.op(0x0A8C, lv(T7), int(4), lv(T5), int(0));
        a.label(L('cc' + tag)).op(0x0006, lv(cv), int(0));
        a.label(L('cb' + tag));
      };
      // goes to where the player is, running (6) or sprinting (7): TASK_GOTO_CHAR has no speed, so this one is used (the player's coordinates are in T1..T3)
      // Each protector has its own place around the player (a ring of 5 m or more, by its number), so they never pile up on the same point
      // (more than 300 protectors have no number of their own: the one in the list of the script is used, so two never share the same place)
      const gnum = e.gid >= 0 ? e.gid : 300 + i, ring = 5 + 2 * Math.floor(gnum / 10), ang = gnum * 0.6283;
      const sdx = +(ring * Math.cos(ang)).toFixed(2), sdy = +(ring * Math.sin(ang)).toFixed(2);
      const slot = () => a.op(0x04C4, lv(PLAYER), flt(sdx), flt(sdy), flt(0), lv(T4), lv(T5), lv(T6));
      // When they are taken to the player, each one goes to a place of its own on a ring around him (6 m on foot, 12 m in a vehicle, more rings
      // when there are many of them), never piled up behind him. The game hides the characters that are close to the camera and keeps them in a
      // list of 15, with no limit check: more than 15 near the camera (all of them behind the player, where the camera is) write over what comes
      // next in memory and the game fails (found in a crash dump of the game). Around him, few of them are near the camera at the same time
      // Never in front of him (a car at speed would run into them): the places go from the front-left side, round the back, to the front-right
      // side (220 degrees, from 160 to 380: the front is 90)
      const tr = 6 + 2 * Math.floor(gnum / 10), ta = (160 + 22 * (gnum % 10) + 5 * Math.floor(gnum / 10)) * Math.PI / 180;
      const tx = +(tr * Math.cos(ta)).toFixed(2), ty = +(tr * Math.sin(ta)).toFixed(2);
      // In a vehicle the arc is further away (16 m or more from the player: a car is long and they were landing against it); when that place can not be
      // seen it tries a nearer place of the same arc (60% of the distance) before the place close behind
      const vx = +((tr + 10) * Math.cos(ta)).toFixed(2), vy = +((tr + 10) * Math.sin(ta)).toFixed(2);
      const wx = +((tr + 10) * 0.6 * Math.cos(ta)).toFixed(2), wy = +((tr + 10) * 0.6 * Math.sin(ta)).toFixed(2);
      const ux = +(tr * 0.6 * Math.cos(ta)).toFixed(2), uy = +(tr * 0.6 * Math.sin(ta)).toFixed(2);
      // When the ring place can not be seen from the player (a wall, a small room) it goes close behind him, still on a place of its own: the angle
      // and the distance change with the number, never the same point for two of them (characters piled up on one point bring the game down)
      const fd = (200 + (gnum * 37) % 140) * Math.PI / 180, fr = 1.5 + 0.7 * (Math.floor(gnum / 4) % 6);
      const fx = +(fr * Math.cos(fd)).toFixed(2), fy = +(fr * Math.sin(fd)).toFixed(2);
      const gx = +((fr + 5) * Math.cos(fd)).toFixed(2), gy = +((fr + 5) * Math.sin(fd)).toFixed(2);                  // the same, in a vehicle: further from it
      const speed = int(e.runFast === false ? 6 : 7);
      // A target that other protectors are already on (more than `limit` of them) goes to blocked; the candidate is in T4. The scan counter T5 is kept in cnt meanwhile
      const capCheck = (pre, blocked, limit) => {
        if (limit < 0 || !(e.gid >= 0 && e.guardTotal > 1)) return;
        a.op(0x0085, lv(cnt), lv(T5));
        a.op(0x0006, lv(T0), int(0)).op(0x0006, lv(T6), int(0));
        a.label(L(pre + 'cl'));
        a.op(0x00D6, int(0)).op(0x001B, int(e.guardTotal), lv(T6)).op(0x004D, ref(L(pre + 'cm')));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(e.gid)).op(0x004D, ref(L(pre + 'cj')));
        a.jump(L(pre + 'cx'));
        a.label(L(pre + 'cj'));
        a.op(0x0A8E, int(TARGET_VARS + gb), lv(T6), lv(T5));
        a.op(0x0AB4, lv(T5), lv(T5));
        a.op(0x00D6, int(0)).op(0x0039, lv(T5), lv(T4)).op(0x004D, ref(L(pre + 'cx')));
        a.op(0x000A, lv(T0), int(1));
        a.label(L(pre + 'cx'));
        a.op(0x000A, lv(T6), int(1));
        a.jump(L(pre + 'cl'));
        a.label(L(pre + 'cm'));
        a.op(0x0085, lv(T5), lv(cnt));
        a.op(0x0006, lv(cnt), int(0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(limit)).op(0x004D, ref(L(pre + 'ck')));
        a.jump(blocked);
        a.label(L(pre + 'ck'));
      };
      // The protector only goes for what it can hit: the line between it and the candidate in T4 (buildings and objects, not cars or peds)
      // must be clear, or it goes to `blocked`. Uses T0, T6 and T7 to T10
      // Line of sight to a target: buildings only. Objects (lamp posts, fences, signs, trees) do not count: they are everywhere in the streets,
      // and with them the script would never take a target the game itself can see and shoot (the protectors stood there turning their heads)
      const losCheck = (blocked) => {
        a.op(0x00A0, lv(h), lv(T0), lv(T6), lv(T7));
        a.op(0x00A0, lv(T4), lv(T8), lv(T9), lv(T10));
        a.op(0x00D6, int(0)).op(0x06BD, lv(T0), lv(T6), lv(T7), lv(T8), lv(T9), lv(T10), int(1), int(0), int(0), int(0), int(0)).op(0x004D, ref(blocked));
      };
      // Jumps to `skip` when the candidate in T4 is a protector of the mod (each one, in any script, wrote its character in the shared variables
      // of CLEO). Uses T6 and T0
      const allyCheck = (pre, skip) => {
        // one of the player's group (his friends, the gang he recruited)
        a.op(0x07AF, int(0), lv(T6));
        a.op(0x00D6, int(0)).op(0x06EE, lv(T4), lv(T6)).op(0x004D, ref(L(pre + 'gp')));
        a.jump(skip);
        a.label(L(pre + 'gp'));
        // a friend the game marks blue (on him or on his vehicle)
        a.op(0x0006, lv(T6), int(0));
        a.label(L(pre + 'bl'));
        a.op(0x00D6, int(0)).op(0x001B, int(BLUE_PEDS_N), lv(T6)).op(0x004D, ref(L(pre + 'bk')));
        a.op(0x0A8E, int(BLUE_PEDS), lv(T6), lv(T0)).op(0x0AB4, lv(T0), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T4), lv(T0)).op(0x004D, ref(skip));
        a.op(0x000A, lv(T6), int(1));
        a.jump(L(pre + 'bl'));
        a.label(L(pre + 'bk'));
        // an NPC of the mod (they all have its ped type) that is not one of its enemies: a neutral one or another protector
        a.op(0x089F, lv(T4), lv(T6));
        a.op(0x00D6, int(0)).op(0x8039, lv(T6), int(NPC_TYPE)).op(0x004D, ref(L(pre + 'mn')));
        a.jump(L(pre + 'mk'));
        a.label(L(pre + 'mn'));
        if (e.enemyTotal > 0) {
          a.op(0x0006, lv(T6), int(0));
          a.label(L(pre + 'me'));
          a.op(0x00D6, int(0)).op(0x001B, int(e.enemyTotal), lv(T6)).op(0x004D, ref(skip));
          a.op(0x0A8E, int(ENEMY_VARS + eb), lv(T6), lv(T0)).op(0x0AB4, lv(T0), lv(T0));
          a.op(0x00D6, int(0)).op(0x8039, lv(T4), lv(T0)).op(0x004D, ref(L(pre + 'mk')));
          a.op(0x000A, lv(T6), int(1));
          a.jump(L(pre + 'me'));
        } else a.jump(skip);
        a.label(L(pre + 'mk'));
        if (!(e.guardTotal > 0)) return;
        a.op(0x0006, lv(T6), int(0));
        a.label(L(pre + 'ga'));
        a.op(0x00D6, int(0)).op(0x001B, int(e.guardTotal), lv(T6)).op(0x004D, ref(L(pre + 'gk')));
        a.op(0x0A8E, int(GUARD_VARS + gb), lv(T6), lv(T0));
        a.op(0x0AB4, lv(T0), lv(T0));
        a.op(0x00D6, int(0)).op(0x0039, lv(T4), lv(T0)).op(0x004D, ref(L(pre + 'gb')));
        a.jump(skip);
        a.label(L(pre + 'gb'));
        a.op(0x000A, lv(T6), int(1));
        a.jump(L(pre + 'ga'));
        a.label(L(pre + 'gk'));
      };
      // Jumps to `yes` when the character in `v` attacks the player, whether it hurts him or not (an invulnerable player takes no damage): the
      // player is the kill target of its tasks (CLEO+), or the target of the gun it is aiming or shooting (the task of using a gun, 1017, keeps
      // it at +0x1C), the player or his vehicle. Uses T0 and T6
      const aimsAtPlayer = (v, pre, yes) => {
        a.op(0x0E44, lv(v), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T0), lv(PLAYER)).op(0x004D, ref(yes));
        a.op(0x00D6, int(0)).op(0x0E42, lv(v), int(1017)).op(0x004D, ref(L(pre + 'n')));
        a.op(0x0E43, lv(v), int(1017), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(PTR_MIN)).op(0x004D, ref(L(pre + 'n')));                // no task (or not a valid address): never read
        a.op(0x0A8E, lv(T6), int(0x1C), lv(T6)).op(0x0A8D, lv(T6), int(4), int(0), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(PTR_MIN)).op(0x004D, ref(L(pre + 'n')));
        a.op(0x0A96, lv(PLAYER), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T6), lv(T0)).op(0x004D, ref(yes));
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L(pre + 'n')));
        a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0A97, lv(T0), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T6), lv(T0)).op(0x004D, ref(yes));
        a.label(L(pre + 'n'));
        // The player sits in a vehicle and it fights or shoots right next to him (within 4 m): it is hitting his vehicle (a bat on it does not
        // even lower its health, so there is no damage to tell it). Not someone inside a vehicle (a friend of a mission shooting from his car).
        // Uses T7 too
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L(pre + 'm')));
        a.op(0x00D6, int(0)).op(0x00DF, lv(v)).op(0x004D, ref(L(pre + 'm1')));
        a.jump(L(pre + 'm'));
        a.label(L(pre + 'm1'));
        a.op(0x00A0, lv(PLAYER), lv(T0), lv(T6), lv(T7));
        a.op(0x00D6, int(0)).op(0x00FE, lv(v), lv(T0), lv(T6), lv(T7), flt(4), flt(4), flt(3), int(0)).op(0x004D, ref(L(pre + 'm')));
        a.op(0x00D6, int(0)).op(0x0E47, lv(v)).op(0x004D, ref(L(pre + 'm2')));
        a.jump(yes);
        a.label(L(pre + 'm2'));
        a.op(0x00D6, int(0)).op(0x82E0, lv(v)).op(0x004D, ref(yes));
        a.label(L(pre + 'm'));
      };
      // Jumps to `notStory` when the character in `v` is not one of the story (the ped types of the characters of the missions, 23 to 31) nor
      // of the player's gang (Grove, 8: his friends). Uses T6
      let storyN = 0;
      const storyCheck = (v, notStory) => {
        const k = storyN++;
        a.op(0x089F, lv(v), lv(T6));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(8)).op(0x004D, ref(L('sty' + k)));
        a.jump(L('stz' + k));
        a.label(L('sty' + k));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(22)).op(0x004D, ref(notStory));
        a.label(L('stz' + k));
      };
      // Jumps to `skip` when the candidate in `v` was given up lately by a protector because it could not hurt it (see IGN_VARS). Uses T0, T6, T7
      let ignN = 0;
      const ignoreCheck = (v, skip) => {
        const k = ignN++;
        a.op(0x0006, lv(T7), int(0));
        a.label(L('ig' + k));
        a.op(0x00D6, int(0)).op(0x001B, int(IGN_N), lv(T7)).op(0x004D, ref(L('igx' + k)));
        a.op(0x0A8E, int(IGN_VARS), lv(T7), lv(T6)).op(0x0AB4, lv(T6), lv(T6));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), lv(v)).op(0x004D, ref(L('ign' + k)));
        a.op(0x0A8E, int(IGN_TIME), lv(T7), lv(T6)).op(0x0AB4, lv(T6), lv(T6));
        a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(T6), lv(T0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(IGN_KEEP)).op(0x004D, ref(skip));
        a.label(L('ign' + k));
        a.op(0x000A, lv(T7), int(1));
        a.jump(L('ig' + k));
        a.label(L('igx' + k));
      };
      // Jumps to `yes` when the character in `v` is in the red list of the watcher script. Uses T6 and T7
      const redCheck = (v, pre, yes) => {
        a.op(0x0006, lv(T6), int(0));
        a.label(L(pre + 'rl'));
        a.op(0x00D6, int(0)).op(0x001B, int(RED_PEDS_N), lv(T6)).op(0x004D, ref(L(pre + 'rx')));
        a.op(0x0A8E, int(RED_PEDS), lv(T6), lv(T7));
        a.op(0x0AB4, lv(T7), lv(T7));
        a.op(0x00D6, int(0)).op(0x8039, lv(v), lv(T7)).op(0x004D, ref(yes));
        a.op(0x000A, lv(T6), int(1));
        a.jump(L(pre + 'rl'));
        a.label(L(pre + 'rx'));
      };
      // A target inside a vehicle is only attacked with a weapon that shoots and still has ammunition, never when the vehicle is already destroyed
      // (nothing to hit) and never when it is a tank (Rhino) unless the weapon is a rocket launcher; otherwise it is ignored and another one is looked for
      const weaponInfo = WEAPONS.find(w => w.id === e.weapon);
      const ranged = !!e.weapon && !!weaponInfo && !weaponInfo.melee;
      const antiTank = e.weapon === 35 || e.weapon === 36;
      const wreckCheck = (v, pre, blocked) => {
        a.op(0x00D6, int(0)).op(0x00DF, lv(v)).op(0x004D, ref(L(pre)));
        if (!ranged) {
          a.jump(blocked);
          a.label(L(pre));
          return;
        }
        a.op(0x03C0, lv(v), lv(T0));
        a.op(0x00D6, int(0)).op(0x0119, lv(T0)).op(0x004D, ref(L(pre + 'a')));
        a.jump(blocked);
        a.label(L(pre + 'a'));
        a.op(0x041A, lv(h), int(e.weapon), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(0)).op(0x004D, ref(blocked));
        if (!antiTank) {
          a.op(0x00D6, int(0)).op(0x0137, lv(T0), int(432)).op(0x004D, ref(L(pre)));
          a.jump(blocked);
        }
        a.label(L(pre));
      };
      // Weapons that can be fired from inside a vehicle (drive by): every firearm that shoots bullets (pistols, shotguns, submachine guns, rifles,
      // sniper rifles and the minigun); not the thrown ones, the rocket launchers or the flamethrower, which would hit the car itself
      const driveWeapon = (e.weapon >= 22 && e.weapon <= 34) || e.weapon === 38;
      // The order to attack the target in `v`. Sitting in a vehicle (a passenger): a drive by, only with a weapon that can do it and with ammunition,
      // and nothing otherwise (it stays in the car). On foot: kill it, or shoot at it when it is in a vehicle
      const attackTask = (v, pre) => {
        // The missions make their enemies (and their vehicles) take damage only from the player: that is lifted, or the protectors could not hurt them
        a.op(0x02A9, lv(v), int(0));
        a.op(0x00D6, int(0)).op(0x00DF, lv(v)).op(0x004D, ref(L(pre + 'nc')));
        a.op(0x03C0, lv(v), lv(T6)).op(0x02AA, lv(T6), int(0));
        a.label(L(pre + 'nc'));
        a.op(0x00D6, int(0)).op(0x0449, lv(h)).op(0x004D, ref(L(pre + 'f')));
        // Sitting in a vehicle (the player's, following him): once it has (nearly) stopped it gets out to fight (from inside, the game does not
        // shoot with most weapons, nor at someone hitting the vehicle); while it moves, it shoots from the window when the weapon allows it
        a.op(0x03C0, lv(h), lv(T6)).op(0x02E3, lv(T6), lv(T7));
        a.op(0x00D6, int(0)).op(0x0021, lv(T7), flt(3)).op(0x004D, ref(L(pre + 'xo')));
        if (driveWeapon) {
          a.op(0x041A, lv(h), int(e.weapon), lv(T6));
          a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(0)).op(0x004D, ref(L(pre + 'e')));
          a.op(0x0713, lv(h), lv(v), int(-1), flt(0), flt(0), flt(0), flt(60), int(8), int(0), int(100));
        }
        a.jump(L(pre + 'e'));
        a.label(L(pre + 'xo'));
        a.op(0x0633, lv(h));
        a.jump(L(pre + 'e'));
        a.label(L(pre + 'f'));
        a.op(0x00D6, int(0)).op(0x00DF, lv(v)).op(0x004D, ref(L(pre + 'k')));
        a.op(0x074D, lv(h), lv(v), int(1500));
        a.jump(L(pre + 'e'));
        a.label(L(pre + 'k'));
        a.op(0x05E2, lv(h), lv(v));
        a.label(L(pre + 'e'));
      };
      let runCount = 0;
      const runTo = (ms = 4000) => {
        const n = runCount++;
        if (e.role === 'guard') slot();
        const [x, y, z] = e.role === 'guard' ? [T4, T5, T6] : [T1, T2, T3];
        a.op(0x00D6, int(0)).op(0x04AD, lv(h)).op(0x004D, ref(L('rw' + n)));
        a.op(0x07E1, lv(h), lv(x), lv(y), lv(z));                                                  // in the water: it swims
        a.jump(L('rx' + n));
        a.label(L('rw' + n));
        taskGate(a, 'r' + n + '_' + i, done);
        a.op(0x05D3, lv(h), lv(x), lv(y), lv(z), speed, int(ms));
        a.label(L('rx' + n));
      };
      const L = (n) => n + i;
      // The game removes characters by itself (a dead body after a while, in a cutscene, in the water): the handle then means nothing, and an order
      // given to it (deleting it, for one) takes the game down. A character that is gone is made again when the player is near, unless it had
      // died and was to stay dead (state 9)
      a.op(0x00D6, int(0)).op(0x0039, lv(st), int(9)).op(0x004D, ref(L('sx')));
      a.jump(done);
      a.label(L('sx'));
      a.op(0x00D6, int(0)).op(0x056D, lv(h)).op(0x004D, ref(L('sy')));
      a.jump(L('sz'));
      a.label(L('sy'));
      a.op(0x0006, lv(st), int(0)).op(0x0006, lv(cnt), int(0));
      if (npcVars(e) >= 4) a.op(0x0006, lv(tgt), int(0));
      if (e.role === 'guard') a.op(0x0006, lv(tt), int(0));
      if (e.role === 'guard' && e.gid >= 0) a.op(0x0AB3, int(GUARD_VARS + gb + e.gid), int(0)).op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
      if (e.role === 'enemy' && e.eid >= 0) a.op(0x0AB3, int(ENEMY_VARS + eb + e.eid), int(0));
      a.jump(done);
      a.label(L('sz'));
      // dead: it stays dead, or comes back after the time asked for
      a.op(0x00D6, int(0)).op(0x0118, lv(h)).op(0x004D, ref(L('av')));
      if (e.role === 'guard' && e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
      if (e.respawn > 0 && !e.invulnerable) {
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(Math.round(e.respawn * 8))).op(0x004D, ref(done));
        a.op(0x009B, lv(h));
        a.op(0x0006, lv(st), int(0)).op(0x0006, lv(cnt), int(0));
        if (npcVars(e) >= 4) a.op(0x0006, lv(tgt), int(0));
        if (e.role === 'guard') a.op(0x0006, lv(tt), int(0));
      } else {
        if (cv >= 0) carBack('n3');
        a.op(0x0006, lv(st), int(9));                                                          // dead for good
      }
      a.jump(done);
      a.label(L('av'));
      // A cutscene or a scripted scene (the player has no control): nothing is asked of the NPC (no task, no scan, no teleport). The game
      // takes charge of every character then, and orders given in the middle of a cutscene crashed it
      a.op(0x00D6, int(0)).op(0x09E7, int(0)).op(0x004D, ref(done));
      // The table of tasks of the game is nearly full (see taskGuardScript): nothing is asked of the NPC, and its orders are cleared (the events of the
      // orders it has not carried out are what keep the places taken). A character in a vehicle is left alone
      a.op(0x0AB4, int(TASK_FREE), lv(T10));
      a.op(0x00D6, int(0)).op(0x0019, lv(T10), int(0)).op(0x004D, ref(L('tg0')));
      a.op(0x00D6, int(0)).op(0x0019, lv(T10), int(TASK_MIN_FREE + 1)).op(0x004D, ref(L('tg1')));
      a.jump(L('tg0'));
      a.label(L('tg1'));
      a.op(0x00D6, int(0)).op(0x80DF, lv(h)).op(0x004D, ref(done));
      a.op(0x0687, lv(h));
      a.jump(done);
      a.label(L('tg0'));
      if (e.role !== 'neutral') {
        // Out of the water but still swimming (or with a swimming animation, arms out, as after the water): the tasks are cleared at once, that
        // resets the animation, and the NPC walks again
        a.op(0x00D6, int(0)).op(0x04AD, lv(h)).op(0x004D, ref(L('swa')));
        a.jump(L('sw0'));
        a.label(L('swa'));
        a.op(0x00D6, int(0)).op(0x0965, lv(h)).op(0x004D, ref(L('swb')));
        a.jump(L('sw1'));
        a.label(L('swb'));
        ['swim_tread', 'swim_crawl', 'swim_breast', 'swim_glide'].forEach((n, k) => {
          a.op(0x00D6, int(0)).op(0x0611, lv(h), strn(n)).op(0x004D, ref(L('swn' + k)));
          a.jump(L('sw1'));
          a.label(L('swn' + k));
        });
        a.jump(L('sw0'));
        a.label(L('sw1'));
        a.op(0x0792, lv(h));
        a.jump(done);
        a.label(L('sw0'));
      }
      if (e.role !== 'neutral' && e.speedPct > 100) {
        // The speed of movement chosen for this NPC (100% to 200%): the speed of its running and walking animations (it is set again at every cycle, the
        // game puts the normal speed back when an animation starts again)
        ['run_civi', 'sprint_civi', 'walk_civi', 'run_player', 'sprint_panic', 'run_gang1', 'walk_gang1', 'run_old', 'run_fat', 'run_fatold', 'run_wuzi', 'woman_run', 'woman_runfast'].forEach((n) => {
          a.op(0x0393, lv(h), strn(n), flt(e.speedPct / 100));
        });
      }
      if (e.role === 'guard') {
        // The chaos counter (what the protectors did) goes down 8 every 5 seconds, and goes back to zero when the game has cleared the stars
        a.op(0x01BD, lv(T4));
        a.op(0x0AB4, int(CHAOS_TIME), lv(T5));
        a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(0)).op(0x004D, ref(L('ct')));
        a.op(0x0A8F, lv(T4), lv(T5), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(4999)).op(0x004D, ref(L('cu')));
        a.op(0x0AB4, int(CHAOS_VAR), lv(T6));
        a.op(0x0A8F, lv(T6), int(8), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(-1)).op(0x004D, ref(L('cz')));
        a.jump(L('cy'));
        a.label(L('cz'));
        a.op(0x0006, lv(T6), int(0));
        a.label(L('cy'));
        a.op(0x01C0, int(0), lv(T5));
        a.op(0x00D6, int(0)).op(0x0039, lv(T5), int(0)).op(0x004D, ref(L('cx')));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(49)).op(0x004D, ref(L('cx')));
        a.op(0x0006, lv(T6), int(0));
        a.label(L('cx'));
        a.op(0x0AB3, int(CHAOS_VAR), lv(T6));
        a.label(L('ct'));
        a.op(0x0AB3, int(CHAOS_TIME), lv(T4));
        a.label(L('cu'));
        // The player is never hurt by a protector: what it did to him is undone (health and armour as they were a moment ago)
        a.op(0x0226, lv(PLAYER), lv(T0));
        a.op(0x04DD, lv(PLAYER), lv(T6));
        a.op(0x00D6, int(0)).op(0x051A, lv(PLAYER), lv(h)).op(0x004D, ref(L('ps')));
        a.op(0x0AB4, int(PH_HEALTH), lv(T4));
        a.op(0x0AB4, int(PH_ARMOUR), lv(T5));
        a.op(0x00D6, int(0)).op(0x0019, lv(T4), int(0)).op(0x004D, ref(L('pa')));
        a.op(0x0223, lv(PLAYER), lv(T4));
        a.op(0x0085, lv(T0), lv(T4));
        a.label(L('pa'));
        a.op(0x00D6, int(0)).op(0x001D, lv(T5), lv(T6)).op(0x004D, ref(L('pc')));
        a.op(0x0085, lv(T4), lv(T6));
        a.op(0x0085, lv(T6), lv(T5));
        a.op(0x0A8F, lv(T5), lv(T4), lv(T5));
        a.op(0x035F, lv(PLAYER), lv(T5));
        a.label(L('pc'));
        a.op(0x054E, lv(PLAYER));
        a.label(L('ps'));
        a.op(0x0AB3, int(PH_HEALTH), lv(T0));
        a.op(0x0AB3, int(PH_ARMOUR), lv(T6));
        // The player's car does not go through the protectors (taking away their collision does not work: the game gives it back to a character
        // that stands still). A protector on foot within 15 m of the player, in the way of his car (a corridor 9 m wide, 3 to 15 m ahead of it or behind it), while
        // the car is (moving or not), steps aside to the side it is on. It is not asked anything else while it does
        a.op(0x00D6, int(0)).op(0x80DF, lv(h)).op(0x004D, ref(L('wr')));
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('wr')));
        a.op(0x00D6, int(0)).op(0x84AD, lv(h)).op(0x004D, ref(L('wr')));
        a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T1), lv(T2), lv(T3), flt(15), flt(15), flt(15), int(0)).op(0x004D, ref(L('wr')));
        a.op(0x06AC, lv(h), lv(T6));
        a.op(0x00D6, int(0)).op(0x0021, lv(T6), flt(1.5)).op(0x004D, ref(L('wk')));
        a.jump(L('wr'));                                                                         // already moving: not told again (it would fill the table of tasks)
        a.label(L('wk'));
        taskGate(a, 'w' + i, L('wr'));
        a.op(0x03C0, lv(PLAYER), lv(T0));
        a.op(0x02E3, lv(T0), lv(T9));
        // [side (+1 right, -1 left), ahead (negative: behind), radius] of the places where a character is in the way, in front of the car and behind it
        [[1, 4, 4.5], [-1, 4, 4.5], [1, 10, 5], [-1, 10, 5], [1, -4, 4.5], [-1, -4, 4.5], [1, -10, 5], [-1, -10, 5]].forEach(([side, ahead, radius], k) => {
          // the places close to the car (where its door is) only count when the car moves: a character that goes to get in is not sent away
          if (Math.abs(ahead) <= 4) a.op(0x00D6, int(0)).op(0x0021, lv(T9), flt(3)).op(0x004D, ref(L('wt' + k)));
          a.op(0x0407, lv(T0), flt(3 * side), flt(ahead), flt(0), lv(T4), lv(T5), lv(T6));
          a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T4), lv(T5), lv(T6), flt(radius), flt(radius), flt(radius), int(0)).op(0x004D, ref(L('wt' + k)));
          a.op(0x0407, lv(T0), flt(9 * side), flt(ahead + (ahead > 0 ? 4 : -4)), flt(0), lv(T4), lv(T5), lv(T6));
          a.jump(L('wm'));
          a.label(L('wt' + k));
        });
        a.jump(L('wr'));
        a.label(L('wm'));
        a.op(0x05D3, lv(h), lv(T4), lv(T5), lv(T6), int(7), int(1500));
        a.jump(done);
        a.label(L('wr'));
        a.label(L('wv'));
        a.label(L('wd'));
      }
      if (e.weapon && e.ammoInfinite === false && !WEAPONS.find(w => w.id === e.weapon)?.melee) {
        // finite ammunition: when it runs out the weapon is thrown away and the NPC fights with its hands
        a.op(0x041A, lv(h), int(e.weapon), lv(T0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(0)).op(0x004D, ref(L('am1')));
        a.jump(L('am2'));
        a.label(L('am1'));
        a.op(0x0555, lv(h), int(e.weapon));
        a.label(L('am2'));
      }
      // an endless supply of ammunition
      if (e.weapon && e.ammoInfinite !== false && !WEAPONS.find(w => w.id === e.weapon)?.melee) {
        a.op(0x041A, lv(h), int(e.weapon), lv(T0));
        a.op(0x00D6, int(0)).op(0x8019, lv(T0), int(300)).op(0x004D, ref(L('ok')));
        a.op(0x0114, lv(h), int(e.weapon), int(3000));
        a.label(L('ok'));
        // and the magazine never runs out: it is filled again in the memory of the ped (no reloading)
        a.op(0x0A96, lv(h), lv(T0));
        a.op(0x0A8E, lv(T0), int(0x5A0 + weaponSlot(e.weapon) * 28 + 8), lv(T0));
        a.op(0x0A8C, lv(T0), int(4), int(99), int(0));
      }
      // an invulnerable NPC makes the car it is in invulnerable too. One that follows or chases (the only ones that get into vehicles) keeps that
      // vehicle (cv) and makes it normal again once it is out of it (it was invulnerable for ever, the player's car too)
      if (e.invulnerable && cv >= 0) {
        a.op(0x00D6, int(0)).op(0x00DF, lv(h)).op(0x004D, ref(L('nj')));
        a.op(0x03C0, lv(h), lv(T0));
        a.op(0x0B10, lv(cv), int(CV_HANDLE), lv(T7));
        a.op(0x00D6, int(0)).op(0x0039, lv(T7), lv(T0)).op(0x004D, ref(L('nk')));
        a.jump(L('nm'));
        a.label(L('nk'));
        carBack('n1');                                                                            // it went into another one
        // the proofs this one has now (before the NPC adds its own) go above its handle
        a.op(0x0A97, lv(T0), lv(T6)).op(0x0A8E, lv(T6), int(0x40), lv(T6)).op(0x0A8D, lv(T6), int(4), int(0), lv(T6));
        a.op(0x0B10, lv(T6), int(CV_PROOFS), lv(T6)).op(0x0B16, lv(T6), int(CV_SHIFT), lv(T6));
        a.op(0x0B11, lv(T6), lv(T0), lv(cv));
        a.label(L('nm'));
        a.op(0x02AC, lv(T0), int(1), int(1), int(1), int(1), int(1));
        a.op(0x03F5, lv(T0), int(0));
        a.op(0x053F, lv(T0), int(0));
        a.op(0x0224, lv(T0), int(1000));
        a.jump(L('ni'));
        a.label(L('nj'));
        carBack('n2');
        a.label(L('ni'));
      } else if (e.invulnerable) {
        a.op(0x00D6, int(0)).op(0x00DF, lv(h)).op(0x004D, ref(L('ni')));
        a.op(0x03C0, lv(h), lv(T0));
        a.op(0x02AC, lv(T0), int(1), int(1), int(1), int(1), int(1));
        a.op(0x03F5, lv(T0), int(0));
        a.op(0x053F, lv(T0), int(0));
        a.op(0x0224, lv(T0), int(1000));
        a.label(L('ni'));
      }
      if (travel) {
        // Getting into a vehicle comes first: while it is getting in, and for five seconds after it was last seen getting in, nothing else is done with
        // it (no teleport, no order, no target): any of those would take it out of the vehicle. After that it is checked again as usual
        const ei = base + 6;
        a.op(0x00D6, int(0)).op(0x0039, lv(ei), int(0)).op(0x004D, ref(L('ei1')));
        a.jump(L('ei2'));
        a.label(L('ei1'));
        a.op(0x01BD, lv(T4));
        a.op(0x0A8F, lv(T4), lv(ei), lv(T5));
        a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(5000)).op(0x004D, ref(done));                 // not yet five seconds: left alone
        a.op(0x0006, lv(ei), int(0));
        a.label(L('ei2'));
        a.op(0x00D6, int(0)).op(0x09DE, lv(h)).op(0x004D, ref(L('ei3')));
        a.op(0x01BD, lv(ei));
        a.jump(done);
        a.label(L('ei3'));
        // Only the protectors: beyond 100 m from the player (3 seconds), more than 20 m (8 seconds: it is stuck behind something) or in another area of
        // the game (he went into an interior, or came out): it appears next to him
        // Not during a cutscene or a scripted scene (the player has no control) nor while the screen fades: nobody is taken anywhere
        a.op(0x00D6, int(0)).op(0x09E7, int(0)).op(0x004D, ref(L('fn')));
        a.op(0x00D6, int(0)).op(0x016B).op(0x004D, ref(L('fz')));
        a.jump(L('fn'));
        a.label(L('fz'));
        // nor while the player is in a flying vehicle (a helicopter or a plane)
        a.op(0x00D6, int(0)).op(0x04C8, lv(PLAYER)).op(0x004D, ref(L('fy')));
        a.jump(L('fn'));
        a.label(L('fy'));
        // nor while he is in the air (jumping, falling, or in a vehicle that is in the air)
        a.op(0x00D6, int(0)).op(0x0818, lv(PLAYER)).op(0x004D, ref(L('fj')));
        a.jump(L('fn'));
        a.label(L('fj'));
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('fh')));
        a.op(0x03C0, lv(PLAYER), lv(T0));
        a.op(0x00D6, int(0)).op(0x01F3, lv(T0)).op(0x004D, ref(L('fh')));
        a.jump(L('fn'));
        a.label(L('fh'));
        a.op(0x09E8, lv(PLAYER), lv(T0));
        a.op(0x09E8, lv(h), lv(T6));
        // Fighting (and in the same area as the player): it keeps fighting wherever the fight goes; it is not taken to the player until it is free
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), lv(T6)).op(0x004D, ref(L('fq')));
        a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(L('fn')));
        a.label(L('fq'));
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), lv(T6)).op(0x004D, ref(L('fa')));
        a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T1), lv(T2), lv(T3), flt(20), flt(20), flt(20), int(0)).op(0x004D, ref(L('fa')));
        a.op(0x00D6, int(0)).op(0x0039, lv(st), int(3)).op(0x004D, ref(L('fn')));                // near, and was not waiting: nothing to do
        a.op(0x0006, lv(st), int(1)).op(0x0006, lv(cnt), int(0));                                // it got near by itself
        a.jump(L('fn'));
        a.label(L('fa'));
        if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
        a.op(0x00D6, int(0)).op(0x0039, lv(st), int(3)).op(0x004D, ref(L('fs')));
        // Checked every five seconds. In another area of the game (an interior): taken at once. In the same area: only when it is not getting closer
        // (more than 1 m closer than at the last check): stuck, or left behind. One that is running toward the player is left alone
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(39)).op(0x004D, ref(done));
        a.op(0x0006, lv(cnt), int(0));
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), lv(T6)).op(0x004D, ref(L('fv')));
        a.op(0x00A0, lv(h), lv(T4), lv(T5), lv(T6));
        a.op(0x050A, lv(T1), lv(T2), lv(T3), lv(T4), lv(T5), lv(T6), lv(T7));
        a.op(0x0086, lv(T8), lv(pd));
        a.op(0x0063, lv(T8), lv(T7));
        a.op(0x0086, lv(pd), lv(T7));
        a.op(0x00D6, int(0)).op(0x0021, lv(T8), flt(1)).op(0x004D, ref(L('fu')));
        a.jump(done);
        a.label(L('fu'));
        a.jump(L('fc'));
        a.label(L('fv'));
        a.label(L('fc'));
        // each one on its own place of a ring around the player: 6 m when he is on foot, 12 m when he is in a vehicle
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('fo')));
        a.op(0x04C4, lv(PLAYER), flt(vx), flt(vy), flt(0), lv(T4), lv(T5), lv(T6));
        a.jump(L('fp'));
        a.label(L('fo'));
        a.op(0x04C4, lv(PLAYER), flt(tx), flt(ty), flt(0), lv(T4), lv(T5), lv(T6));
        a.label(L('fp'));
        // Not inside a wall, a building or an object: if the place can not be seen from the player (chest to chest), it goes 1.5 m behind him
        a.op(0x0086, lv(T7), lv(T3));
        a.op(0x000B, lv(T7), flt(0.8));
        a.op(0x0086, lv(T8), lv(T6));
        a.op(0x000B, lv(T8), flt(0.8));
        a.op(0x00D6, int(0)).op(0x06BD, lv(T1), lv(T2), lv(T7), lv(T4), lv(T5), lv(T8), int(1), int(0), int(0), int(1), int(0)).op(0x004D, ref(L('fl1')));
        a.jump(L('fl2'));
        a.label(L('fl1'));
        // second try: the same angle, nearer
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('fm1')));
        a.op(0x04C4, lv(PLAYER), flt(wx), flt(wy), flt(0), lv(T4), lv(T5), lv(T6));
        a.jump(L('fm2'));
        a.label(L('fm1'));
        a.op(0x04C4, lv(PLAYER), flt(ux), flt(uy), flt(0), lv(T4), lv(T5), lv(T6));
        a.label(L('fm2'));
        a.op(0x0086, lv(T8), lv(T6));
        a.op(0x000B, lv(T8), flt(0.8));
        a.op(0x00D6, int(0)).op(0x06BD, lv(T1), lv(T2), lv(T7), lv(T4), lv(T5), lv(T8), int(1), int(0), int(0), int(1), int(0)).op(0x004D, ref(L('fl3')));
        a.jump(L('fl2'));
        a.label(L('fl3'));
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('fm3')));
        a.op(0x04C4, lv(PLAYER), flt(gx), flt(gy), flt(0), lv(T4), lv(T5), lv(T6));
        a.jump(L('fl2'));
        a.label(L('fm3'));
        a.op(0x04C4, lv(PLAYER), flt(fx), flt(fy), flt(0), lv(T4), lv(T5), lv(T6));
        a.label(L('fl2'));
        a.op(0x09E8, lv(PLAYER), lv(T0));
        a.op(0x0792, lv(h));                                                                     // tasks and animations reset before it is moved (a swimming animation stayed)
        a.op(0x0575, lv(h), int(0));                                                             // not held and with its collision back before it is moved
        a.op(0x0619, lv(h), int(1));
        a.op(0x0860, lv(h), lv(T0));
        a.op(0x00A1, lv(h), lv(T4), lv(T5), lv(T6));
        a.op(0x00D6, int(0)).op(0x84AD, lv(h)).op(0x004D, ref(L('fk')));
        a.op(0x0792, lv(h));
        a.label(L('fk'));
        a.op(0x0006, lv(st), int(1)).op(0x0006, lv(cnt), int(0));
        if (npcVars(e) >= 4) a.op(0x0006, lv(tgt), int(0));
        if (e.role === 'guard') {
          a.op(0x0006, lv(tt), int(0));                                                          // the teleport is a reset: no target, no mark
          if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
        }
        a.jump(done);
        a.label(L('fs'));
        a.op(0x0006, lv(st), int(3)).op(0x0006, lv(cnt), int(0));                                // starts waiting; meanwhile it goes to the player
        a.op(0x00A0, lv(h), lv(T4), lv(T5), lv(T6));
        a.op(0x050A, lv(T1), lv(T2), lv(T3), lv(T4), lv(T5), lv(T6), lv(pd));                    // how far it is now: the first check measures from here
        runTo(9000);
        a.jump(done);
        a.label(L('fn'));
      }
      if (e.role !== 'neutral') {
        // In the water it only swims toward the player (once a second): nothing else is asked of it there, the game does not expect it
        a.op(0x00D6, int(0)).op(0x04AD, lv(h)).op(0x004D, ref(L('nw')));
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(8)).op(0x004D, ref(done));
        a.op(0x0006, lv(cnt), int(0));
        a.op(0x00A0, lv(PLAYER), lv(T0), lv(T6), lv(T7));
        a.op(0x07E1, lv(h), lv(T0), lv(T6), lv(T7));
        a.jump(done);
        a.label(L('nw'));
      }
      if (e.role === 'guard') {
        // A protector never attacks the player, his vehicle or his group, whatever the game does to the relationships (a gang war makes the gangs
        // hate the player, and the protectors are gang members). Every cycle it respects the player again (its own relationships and those of its
        // ped type), and an attack the game gave it against him (its kill target, or the target of the gun it aims: the player, his vehicle, one
        // of his group) is cancelled
        [0, 1, 8].forEach((pt) => { a.op(0x077B, lv(h), int(4), int(pt)).op(0x077B, lv(h), int(3), int(pt)); a.op(0x0747, int(4), int(NPC_TYPE), int(pt)).op(0x0747, int(3), int(NPC_TYPE), int(pt)); });
        a.op(0x077A, lv(h), int(0), int(0));
        // Nor do the player's friends attack it: Grove (his gang) loses any hate for its ped type, and each one of his group (the gang he
        // recruited) loses it too; one of them attacking this protector has that attack cancelled
        a.op(0x0747, int(4), int(8), int(NPC_TYPE)).op(0x0747, int(3), int(8), int(NPC_TYPE)).op(0x0746, int(0), int(8), int(NPC_TYPE));
        a.op(0x07AF, int(0), lv(T6)).op(0x0006, lv(T5), int(0));
        a.label(L('rg'));
        a.op(0x00D6, int(0)).op(0x001B, int(7), lv(T5)).op(0x004D, ref(L('rgx')));                // the 7 places of a group
        a.op(0x092B, lv(T6), lv(T5), lv(T0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(0)).op(0x004D, ref(L('rgn')));
        a.op(0x00D6, int(0)).op(0x056D, lv(T0)).op(0x004D, ref(L('rgn')));
        a.op(0x077B, lv(T0), int(4), int(NPC_TYPE)).op(0x077B, lv(T0), int(3), int(NPC_TYPE));
        a.op(0x0E44, lv(T0), lv(T7));
        a.op(0x00D6, int(0)).op(0x0039, lv(T7), lv(h)).op(0x004D, ref(L('rgn')));
        a.op(0x0687, lv(T0));
        a.label(L('rgn'));
        a.op(0x000A, lv(T5), int(1));
        a.jump(L('rg'));
        a.label(L('rgx'));
        a.op(0x0E44, lv(h), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T0), lv(PLAYER)).op(0x004D, ref(L('pz')));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(0)).op(0x004D, ref(L('pg')));
        a.op(0x00D6, int(0)).op(0x056D, lv(T0)).op(0x004D, ref(L('pg')));
        a.op(0x07AF, int(0), lv(T6));
        a.op(0x00D6, int(0)).op(0x06EE, lv(T0), lv(T6)).op(0x004D, ref(L('pg')));
        a.jump(L('pz'));
        a.label(L('pg'));
        a.op(0x00D6, int(0)).op(0x0E42, lv(h), int(1017)).op(0x004D, ref(L('pk')));
        a.op(0x0E43, lv(h), int(1017), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(PTR_MIN)).op(0x004D, ref(L('pk')));
        a.op(0x0A8E, lv(T6), int(0x1C), lv(T6)).op(0x0A8D, lv(T6), int(4), int(0), lv(T6));
        a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(PTR_MIN)).op(0x004D, ref(L('pk')));
        a.op(0x0A96, lv(PLAYER), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T6), lv(T0)).op(0x004D, ref(L('pz')));
        a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('pk')));
        a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0A97, lv(T0), lv(T0));
        a.op(0x00D6, int(0)).op(0x8039, lv(T6), lv(T0)).op(0x004D, ref(L('pz')));
        a.jump(L('pk'));
        a.label(L('pz'));
        a.op(0x0687, lv(h));
        a.op(0x0006, lv(tgt), int(0)).op(0x0006, lv(tt), int(0)).op(0x0006, lv(cnt), int(0));
        if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
        a.jump(done);
        a.label(L('pk'));
        // A protector never fights a character of the story on its own either (the game makes it hit back when one of them hurts it or shoots
        // at it): when what it is attacking is one of them, is not marked red and does not attack the player, its tasks are cleared. Not in a
        // vehicle (it would be taken out)
        a.op(0x0E44, lv(h), lv(T0));
        a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(0)).op(0x004D, ref(L('sk')));
        a.op(0x00D6, int(0)).op(0x056D, lv(T0)).op(0x004D, ref(L('sk')));
        // a dead one (the game keeps the order on the body of the enemy it killed): nothing to cancel, it looks for the next one below
        a.op(0x00D6, int(0)).op(0x0118, lv(T0)).op(0x004D, ref(L('sd')));
        a.jump(L('sk'));
        a.label(L('sd'));
        a.op(0x00D6, int(0)).op(0x8039, lv(T0), lv(tgt)).op(0x004D, ref(L('sk')));             // the script chose it (it attacked the player): it stays
        // Nor anyone the protectors never fight (one of the player's group, a friend marked blue, an NPC of the mod that is not an enemy)
        // (or a target given up because it could not be hurt: the game itself would keep it attacking)
        a.op(0x0085, lv(T4), lv(T0));
        ignoreCheck(T4, L('spx'));
        allyCheck('spa', L('spx'));
        a.op(0x0085, lv(T0), lv(T4));
        storyCheck(T0, L('sk'));
        redCheck(T0, 'sr', L('sk'));
        aimsAtPlayer(T4, 'ssa', L('sk'));                                                         // unless it attacks the player
        a.label(L('spx'));
        a.op(0x00D6, int(0)).op(0x0449, lv(h)).op(0x004D, ref(L('sc')));
        a.jump(L('sk'));
        a.label(L('sc'));
        a.op(0x0687, lv(h));
        a.op(0x0006, lv(tgt), int(0)).op(0x0006, lv(tt), int(0)).op(0x0006, lv(cnt), int(0));
        if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
        // and it looks for a target of its own now: leaving here, a protector the game kept giving such an order never looked for one and
        // stood still beside the enemies
        a.label(L('sk'));
        // First priority: a police helicopter (Police Maverick) within 60 m of the player while he is wanted. It lets go of any target it had and
        // shoots at the helicopter itself (they have no pilot). Only with a weapon that shoots and has ammunition. The order is given once a second,
        // not at every cycle (it would turn round all the time and never shoot)
        if (ranged) {
          a.op(0x00D6, int(0)).op(0x010F, int(0), int(0)).op(0x004D, ref(L('hk')));
          a.op(0x041A, lv(h), int(e.weapon), lv(T6));
          a.op(0x00D6, int(0)).op(0x0019, lv(T6), int(0)).op(0x004D, ref(L('hk')));
          a.op(0x0006, lv(T5), int(0));
          a.label(L('hs'));
          a.op(0x00D6, int(0)).op(0x001B, int(30), lv(T5)).op(0x004D, ref(L('hk')));
          a.op(0x00D6, int(0)).op(0x0AE2, lv(T1), lv(T2), lv(T3), flt(60), lv(T5), int(1), lv(T4)).op(0x004D, ref(L('hk')));
          a.op(0x00D6, int(0)).op(0x0137, lv(T4), int(497)).op(0x004D, ref(L('hn')));
          a.op(0x0006, lv(tgt), int(0)).op(0x0006, lv(tt), int(0));
          if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
          a.op(0x000A, lv(cnt), int(1));
          a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(8)).op(0x004D, ref(done));
          a.op(0x0006, lv(cnt), int(0));
          a.op(0x00D6, int(0)).op(0x0449, lv(h)).op(0x004D, ref(L('hf')));
          if (driveWeapon) a.op(0x0713, lv(h), int(-1), lv(T4), flt(0), flt(0), flt(0), flt(80), int(8), int(0), int(100));   // sitting in a vehicle: drive by
          a.jump(done);
          a.label(L('hf'));
          a.op(0x00AA, lv(T4), lv(T0), lv(T6), lv(T5));
          a.op(0x0668, lv(h), lv(T0), lv(T6), lv(T5), int(1500));
          a.jump(done);
          a.label(L('hn'));
          a.op(0x000A, lv(T5), int(1));
          a.jump(L('hs'));
          a.label(L('hk'));
        }
        // Whoever the game has against the player: someone who hurt him, who is shooting, or who has seen him armed (up to sixteen peds a time, one after the other)
        a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(L('gy')));
        a.jump(L('gz'));                                                                         // not fighting
        a.label(L('gy'));
        // the enemy may be gone from the game (a dead ped is removed): an old handle must never reach another opcode
        a.op(0x00D6, int(0)).op(0x056D, lv(tgt)).op(0x004D, ref(L('gq')));
        a.op(0x00D6, int(0)).op(0x0118, lv(tgt)).op(0x004D, ref(L('gy2')));
        // it killed it: one more kill of the player in the statistics
        a.op(0x00D6, int(0)).op(0x051A, lv(tgt), lv(h)).op(0x004D, ref(L('gq')));
        a.op(0x0623, int(121), int(1));
        // and the chaos of the player grows as if he had done it: 150 for a cop, 20 for anyone else. The game's own chaos is not written
        // (that crashed the game): the script keeps a chaos counter (shared variable) and, with the same thresholds the game uses for each star
        // (50, 180, 550, 1200, 2400, 4600), raises the wanted level to what that chaos is worth, never lowering it
        a.op(0x089F, lv(tgt), lv(T6));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(6)).op(0x004D, ref(L('cn')));
        a.op(0x0006, lv(T6), int(150));
        a.jump(L('ck'));
        a.label(L('cn'));
        a.op(0x0006, lv(T6), int(20));
        a.label(L('ck'));
        a.op(0x0AB4, int(CHAOS_VAR), lv(T4));
        a.op(0x0A8E, lv(T4), lv(T6), lv(T4));
        a.op(0x0AB3, int(CHAOS_VAR), lv(T4));
        a.op(0x0006, lv(T5), int(0));
        [[50, 1], [180, 2], [550, 3], [1200, 4], [2400, 5], [4600, 6]].forEach(([th, lvl], k) => {
          a.op(0x00D6, int(0)).op(0x0019, lv(T4), int(th - 1)).op(0x004D, ref(L('cs' + k)));
          a.op(0x0006, lv(T5), int(lvl));
          a.label(L('cs' + k));
        });
        a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(0)).op(0x004D, ref(L('gq')));
        a.op(0x010E, int(0), lv(T5));
        a.label(L('gq'));
        a.op(0x0006, lv(tt), int(0));
        a.op(0x0006, lv(tgt), int(0));                                                           // its enemy died (or went away): free again, and it follows the player again
        a.jump(L('gz'));
        a.label(L('gy2'));
        a.op(0x00D6, int(0)).op(0x00FE, lv(tgt), lv(T1), lv(T2), lv(T3), flt(150), flt(150), flt(150), int(0)).op(0x004D, ref(L('gq')));   // far from the player: free again
        a.label(L('gz'));
        a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(L('gv')));               // fighting: only while it can be hit
        a.jump(L('gw'));
        a.label(L('gv'));
        wreckCheck(tgt, 'gvk', L('gr'));
        a.op(0x00A0, lv(h), lv(T0), lv(T6), lv(T7));
        a.op(0x00A0, lv(tgt), lv(T8), lv(T9), lv(T10));
        // Visible or not, it keeps fighting it, no new search: an enemy that goes behind a wall for a moment is not let go (that made the
        // protector turn to another one every second and never shoot, nor walk to where it could see it). The kill order takes it there;
        // hidden for TARGET_LIMIT, it is let go (see below)
        a.jump(L('gd'));
        a.label(L('gr'));
        a.op(0x0006, lv(tt), int(0));
        a.op(0x0006, lv(tgt), int(0));                                                           // a wrecked vehicle: it lets it go and looks for another
        a.label(L('gw'));
        // Two passes: first the targets that no other protector is on (so they spread over the enemies), then any target (nobody stays still
        // while there is an enemy; they all go to the same one if there is only one)
        // A list of characters kept in shared variables (varBase, count of them): the first one near the player that can be hit and that is not
        // already fought by too many protectors. `story`: a character of the story only when it is marked red; `ally`: never a protector
        const listPass = (P, varBase, count, story, ally) => {
          a.op(0x0006, lv(T5), int(0));
          a.label(L(P + 'ys'));
          a.op(0x00D6, int(0)).op(0x001B, int(count), lv(T5)).op(0x004D, ref(L(P + 'yd')));
          a.op(0x0A8E, int(varBase), lv(T5), lv(T4));
          a.op(0x0AB4, lv(T4), lv(T4));
          a.op(0x00D6, int(0)).op(0x0019, lv(T4), int(0)).op(0x004D, ref(L(P + 'yn')));
          a.op(0x00D6, int(0)).op(0x056D, lv(T4)).op(0x004D, ref(L(P + 'yn')));
          a.op(0x00D6, int(0)).op(0x0118, lv(T4)).op(0x004D, ref(L(P + 'ya')));
          a.jump(L(P + 'yn'));
          a.label(L(P + 'ya'));
          a.op(0x00D6, int(0)).op(0x00FE, lv(T4), lv(T1), lv(T2), lv(T3), flt(90), flt(90), flt(90), int(0)).op(0x004D, ref(L(P + 'yn')));
          if (ally) allyCheck(P + 'y', L(P + 'yn'));
          if (story) {
            storyCheck(T4, L(P + 'yo'));
            redCheck(T4, P + 'yr', L(P + 'yo'));
            a.jump(L(P + 'yn'));
            a.label(L(P + 'yo'));
          }
          ignoreCheck(T4, L(P + 'yn'));
          wreckCheck(T4, P + 'ywk', L(P + 'yn'));
          losCheck(L(P + 'yn'));
          capCheck(P + 'y', L(P + 'yn'), limit);
          attackTask(T4, P + 'yat');
          a.op(0x0085, lv(tgt), lv(T4));
          a.jump(L('gd'));
          a.label(L(P + 'yn'));
          a.op(0x000A, lv(T5), int(1));
          a.jump(L(P + 'ys'));
          a.label(L(P + 'yd'));
        };
        let limit = 0;
        const searchPass = (P, lim, endLabel) => {
          limit = lim;
          // The enemy NPCs of the mod are always known (they do not have to be shooting at that moment)
          if (e.enemyTotal > 0) listPass(P + 'e', ENEMY_VARS + eb, e.enemyTotal, false, false);
          // The characters the game marks red against the player (on them or on their vehicle), even before they attack
          listPass(P + 'r', RED_PEDS, RED_PEDS_N, false, true);
          // Whoever shot at the player or at his vehicle lately, or hurt them, whether it did any damage or not
          listPass(P + 'k', ATK_VARS, ATK_N, true, true);
          a.op(0x0006, lv(T5), int(0));
          a.label(L(P + 'gs'));
          a.op(0x00D6, int(0)).op(0x001B, int(48), lv(T5)).op(0x004D, ref(endLabel));               // tried enough
          a.op(0x00D6, int(0)).op(0x0AE1, lv(T1), lv(T2), lv(T3), flt(90), lv(T5), int(1), lv(T4)).op(0x004D, ref(endLabel));   // the next ped (the first time from the start)
          a.op(0x00D6, int(0)).op(0x0039, lv(T4), lv(h)).op(0x004D, ref(L(P + 'g1')));
          a.jump(L(P + 'gn'));
          a.label(L(P + 'g1'));
          allyCheck(P + 'g', L(P + 'gn'));
          // A character of the story (the ped types the game gives to the characters of its missions, 23 to 31) is a target only when the game
          // marks it red against the player or when it attacks the player himself (what it does to the protectors does not count)
          storyCheck(T4, L(P + 'gso'));
          redCheck(T4, P + 'gr', L(P + 'gf'));
          aimsAtPlayer(T4, P + 'gsa', L(P + 'gf'));
          a.jump(L(P + 'gn'));
          a.label(L(P + 'gso'));
          a.op(0x00D6, int(0)).op(0x051A, lv(PLAYER), lv(T4)).op(0x004D, ref(L(P + 'g2')));            // it hurt the player
          a.jump(L(P + 'gf'));
          a.label(L(P + 'g2'));
          // Anyone who has the player as the target of its attack (shooting at him, fighting him, running to him to attack), whether it hurts him
          // or not (with a cheat that takes no damage nobody hurts him): the kill target of the tasks of the ped, read with CLEO+
          aimsAtPlayer(T4, P + 'gpa', L(P + 'gf'));
          a.op(0x00D6, int(0)).op(0x02E0, lv(T4)).op(0x004D, ref(L(P + 'g3')));                         // it is shooting
          a.jump(L(P + 'gf'));
          a.label(L(P + 'g3'));
          a.op(0x089F, lv(T4), lv(T6));                                                              // a cop: against the player only while he is wanted
          a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(6)).op(0x004D, ref(L(P + 'gn')));
          a.op(0x00D6, int(0)).op(0x010F, int(0), int(0)).op(0x004D, ref(L(P + 'gn')));
          a.label(L(P + 'gf'));
          ignoreCheck(T4, L(P + 'gn'));
          wreckCheck(T4, P + 'gwk', L(P + 'gn'));
          losCheck(L(P + 'gn'));
          capCheck(P + 'g', L(P + 'gn'), limit);
          attackTask(T4, P + 'gat');
          a.op(0x0085, lv(tgt), lv(T4));
          a.jump(L('gd'));
          a.label(L(P + 'gn'));
          a.op(0x000A, lv(T5), int(1));
          a.jump(L(P + 'gs'));
        };
        searchPass('a', 0, L('pass2'));
        a.label(L('pass2'));
        searchPass('b', -1, L('gd'));
        a.label(L('gd'));
        if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), lv(tgt));
        // How long it has had this target: after TARGET_LIMIT without hurting it, it lets it go (and clears its tasks) so it is never stuck on one
        a.op(0x01BD, lv(T4));
        a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(L('gtm')));
        a.op(0x0006, lv(tt), int(0));
        a.jump(L('gtn'));
        a.label(L('gtm'));
        a.op(0x00D6, int(0)).op(0x0019, lv(tt), int(0)).op(0x004D, ref(L('gts')));
        a.op(0x00D6, int(0)).op(0x056D, lv(tgt)).op(0x004D, ref(L('gtg')));
        // What this protector does to it, checked every turn: the game keeps only the last one who hurt a character, so a protector that hits
        // it is that one at some of the checks; and whether it shoots
        a.op(0x00D6, int(0)).op(0x051A, lv(tgt), lv(h)).op(0x004D, ref(L('gh1')));
        a.op(0x0B11, lv(thp), int(SEEN_HIT), lv(thp));
        a.label(L('gh1'));
        // It has the kill order on a target on foot that is off the screen, in sight (buildings, vehicles and objects) and within 60 m: one
        // shot's damage (see GUN_DAMAGE), and it counts as hurt by this protector. The last shot kills it (0321). (Whether it is shooting at
        // that moment is rarely seen at a check, even while it kills)
        if (ranged && GUN_DAMAGE[e.weapon]) {
          a.op(0x0E44, lv(h), lv(T5));
          a.op(0x00D6, int(2)).op(0x003B, lv(T5), lv(tgt)).op(0x82CB, lv(tgt)).op(0x80DF, lv(tgt)).op(0x004D, ref(L('gs0')));
          a.op(0x00A0, lv(h), lv(T0), lv(T6), lv(T7)).op(0x00A0, lv(tgt), lv(T8), lv(T9), lv(T10));
          a.op(0x00D6, int(0)).op(0x00FE, lv(tgt), lv(T0), lv(T6), lv(T7), flt(60), flt(60), flt(30), int(0)).op(0x004D, ref(L('gs0')));
          a.op(0x00D6, int(0)).op(0x06BD, lv(T0), lv(T6), lv(T7), lv(T8), lv(T9), lv(T10), int(1), int(1), int(0), int(1), int(0)).op(0x004D, ref(L('gs0')));
          a.op(0x0226, lv(tgt), lv(T5));
          a.op(0x000E, lv(T5), int(GUN_DAMAGE[e.weapon]));
          a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(0)).op(0x004D, ref(L('gsk')));
          a.op(0x0223, lv(tgt), lv(T5));
          a.jump(L('gsh'));
          a.label(L('gsk'));
          a.op(0x0321, lv(tgt));
          a.label(L('gsh'));
          a.op(0x0B11, lv(thp), int(SEEN_HIT), lv(thp));
          a.label(L('gs0'));
        }
        a.op(0x00D6, int(0)).op(0x02E0, lv(h)).op(0x004D, ref(L('gh2')));
        a.op(0x0B11, lv(thp), int(SEEN_SHOT), lv(thp));
        a.label(L('gh2'));
        a.op(0x0A8F, lv(T4), lv(tt), lv(T5));
        a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(TARGET_LIMIT)).op(0x004D, ref(L('gtn')));
        // It keeps it (the time starts again) when this protector hurt it, or when it shot and the health went down. Not when only someone else
        // hurt it (another protector, the player): the protectors that could not hit it stood still beside it until the player killed it.
        // Otherwise it gives it up. Proof against the protector's weapon (an invulnerable one): for IGN_KEEP no protector takes it again (it
        // would shoot at it for ever). Not proof, it is behind cover the line of sight does not see (a fence, a wall or a car are objects): only
        // for COVER_KEEP, so they turn to the enemies they can hit and try it again soon (blocked for IGN_KEEP, every enemy of a mission behind
        // cover was given up and the protectors stood still beside them). The protectors that hit it keep it: the block only stops new ones.
        // Hidden (behind a building) now: it is let go, not given up (another protector or a later search takes it when it shows)
        a.op(0x00A0, lv(h), lv(T0), lv(T6), lv(T7)).op(0x00A0, lv(tgt), lv(T8), lv(T9), lv(T10));
        a.op(0x00D6, int(0)).op(0x06BD, lv(T0), lv(T6), lv(T7), lv(T8), lv(T9), lv(T10), int(1), int(0), int(0), int(0), int(0)).op(0x004D, ref(L('gtg')));
        a.op(0x0226, lv(tgt), lv(T6));
        hpCap(T6, 'hc1');
        a.op(0x0B10, lv(thp), int(SEEN_HIT), lv(T5));
        a.op(0x00D6, int(0)).op(0x0039, lv(T5), int(0)).op(0x004D, ref(L('gtk')));
        a.op(0x0B10, lv(thp), int(SEEN_SHOT), lv(T5));
        a.op(0x00D6, int(0)).op(0x0039, lv(T5), int(0)).op(0x004D, ref(L('gth')));
        a.jump(L('gti'));
        a.label(L('gth'));
        a.op(0x0B10, lv(thp), int(SEEN_HP), lv(T5));
        a.op(0x00D6, int(0)).op(0x001D, lv(T5), lv(T6)).op(0x004D, ref(L('gti')));
        a.label(L('gtk'));
        a.op(0x0085, lv(tt), lv(T4)).op(0x0085, lv(thp), lv(T6));
        a.jump(L('gtn'));
        a.label(L('gti'));
        a.op(0x0A96, lv(tgt), lv(T6)).op(0x0A8E, lv(T6), int(0x40), lv(T6)).op(0x0A8D, lv(T6), int(4), int(0), lv(T6));
        a.op(0x0B10, lv(T6), int(ranged ? PROOF_BULLET : PROOF_MELEE), lv(T6));
        a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(0)).op(0x004D, ref(L('gtp')));
        a.op(0x000E, lv(T4), int(IGN_KEEP - COVER_KEEP));                                        // blocked as if it had been given up earlier
        a.label(L('gtp'));
        a.op(0x0AB4, int(IGN_IDX), lv(T5));
        a.op(0x0A8E, int(IGN_VARS), lv(T5), lv(T6)).op(0x0AB3, lv(T6), lv(tgt));
        a.op(0x0A8E, int(IGN_TIME), lv(T5), lv(T6)).op(0x0AB3, lv(T6), lv(T4));
        a.op(0x000A, lv(T5), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(T5), int(IGN_N - 1)).op(0x004D, ref(L('gtj')));
        a.op(0x0006, lv(T5), int(0));
        a.label(L('gtj')).op(0x0AB3, int(IGN_IDX), lv(T5));
        a.label(L('gtg'));
        a.op(0x0006, lv(tgt), int(0)).op(0x0006, lv(tt), int(0));
        if (e.gid >= 0) a.op(0x0AB3, int(TARGET_VARS + gb + e.gid), int(0));
        a.op(0x00D6, int(0)).op(0x0449, lv(h)).op(0x004D, ref(L('gt0')));
        a.jump(done);                                                                             // sitting in a vehicle: its tasks are not cleared (it would be taken out)
        a.label(L('gt0'));
        a.op(0x0687, lv(h));
        a.jump(done);
        a.label(L('gts'));
        a.op(0x0085, lv(tt), lv(T4));
        a.op(0x0006, lv(thp), int(0)).op(0x00D6, int(0)).op(0x056D, lv(tgt)).op(0x004D, ref(L('gtn')));
        a.op(0x0226, lv(tgt), lv(thp));
        hpCap(thp, 'hc2');
        a.label(L('gtn'));
        a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(L('gx')));
        a.jump(L('gu'));
        a.label(L('gx'));
        // fighting: the attack is given again every two seconds (the task ends when the enemy is out of reach, and it would stay still)
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(8)).op(0x004D, ref(done));
        a.op(0x0006, lv(cnt), int(0));
        // Both on foot and it still has the kill order on this target (CLEO+): the game's task goes on, walking it to where it can see the
        // enemy. Given again every two seconds it started over each time, and against enemies behind cars the protectors stood there turning
        // their heads, never shooting nor moving
        a.op(0x00D6, int(1)).op(0x80DF, lv(h)).op(0x80DF, lv(tgt)).op(0x004D, ref(L('gxa')));
        // A car, a fence or a wall between them (the line with objects and vehicles) and more than 6 m away: it runs toward the enemy. The
        // game's kill order did not take them round the cover: twenty protectors stood 20 m from enemies hidden behind cars, turning their heads
        a.op(0x00A0, lv(h), lv(T0), lv(T6), lv(T7)).op(0x00A0, lv(tgt), lv(T8), lv(T9), lv(T10));
        a.op(0x00D6, int(0)).op(0x06BD, lv(T0), lv(T6), lv(T7), lv(T8), lv(T9), lv(T10), int(1), int(1), int(0), int(1), int(0)).op(0x004D, ref(L('gxc')));
        a.jump(L('gxk'));
        a.label(L('gxc'));
        a.op(0x050A, lv(T0), lv(T6), lv(T7), lv(T8), lv(T9), lv(T10), lv(T5));
        a.op(0x00D6, int(0)).op(0x0021, lv(T5), flt(6)).op(0x004D, ref(L('gxk')));
        // Only for the time it takes to come within about 5 m (some 128 ms a metre, running): running the whole way, they ended on top of the
        // enemy, too close to shoot
        a.op(0x0092, lv(T6), lv(T5)).op(0x000E, lv(T6), int(5)).op(0x0B16, lv(T6), int(7), lv(T6));
        taskGate(a, 'gxr' + i, done);
        a.op(0x00A0, lv(tgt), lv(T8), lv(T9), lv(T10));
        a.op(0x05D3, lv(h), lv(T8), lv(T9), lv(T10), int(7), lv(T6));
        a.jump(done);
        a.label(L('gxk'));
        a.op(0x0E44, lv(h), lv(T6));
        a.op(0x00D6, int(0)).op(0x003B, lv(T6), lv(tgt)).op(0x004D, ref(L('gxa')));
        a.jump(done);
        a.label(L('gxa'));
        a.op(0x0085, lv(T4), lv(tgt));
        attackTask(T4, 'gxat');
        a.jump(done);
        a.label(L('gu'));
        // No character to fight: a vehicle marked red with nobody driving it, within 80 m of the player and in sight, is shot at (once a second),
        // only with a weapon that shoots and has ammunition
        if (ranged) {
          a.op(0x0006, lv(T5), int(0));
          a.label(L('rc'));
          a.op(0x00D6, int(0)).op(0x001B, int(RED_CARS_N), lv(T5)).op(0x004D, ref(L('rcx')));
          a.op(0x0A8E, int(RED_CARS), lv(T5), lv(T4));
          a.op(0x0AB4, lv(T4), lv(T4));
          a.op(0x00D6, int(0)).op(0x0019, lv(T4), int(0)).op(0x004D, ref(L('rcn')));
          a.op(0x00D6, int(0)).op(0x056E, lv(T4)).op(0x004D, ref(L('rcn')));
          a.op(0x00D6, int(0)).op(0x8119, lv(T4)).op(0x004D, ref(L('rcn')));
          a.op(0x046C, lv(T4), lv(T6));
          a.op(0x00D6, int(0)).op(0x856D, lv(T6)).op(0x004D, ref(L('rcn')));                     // someone drives it: the character lists have him
          a.op(0x00AA, lv(T4), lv(T0), lv(T6), lv(T7));
          a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), lv(T0), lv(T6), lv(T7), flt(80), flt(80), flt(80), int(0)).op(0x004D, ref(L('rcn')));
          a.op(0x041A, lv(h), int(e.weapon), lv(T8));
          a.op(0x00D6, int(0)).op(0x0019, lv(T8), int(0)).op(0x004D, ref(L('rcn')));
          a.op(0x00A0, lv(h), lv(T8), lv(T9), lv(T10));
          a.op(0x00D6, int(0)).op(0x06BD, lv(T8), lv(T9), lv(T10), lv(T0), lv(T6), lv(T7), int(1), int(0), int(0), int(0), int(0)).op(0x004D, ref(L('rcn')));
          a.op(0x000A, lv(cnt), int(1));
          a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(8)).op(0x004D, ref(done));
          a.op(0x0006, lv(cnt), int(0));
          a.op(0x02AA, lv(T4), int(0));                                                           // a vehicle of a mission may take damage only from the player
          a.op(0x00D6, int(0)).op(0x0449, lv(h)).op(0x004D, ref(L('rcf')));
          if (driveWeapon) a.op(0x0713, lv(h), int(-1), lv(T4), flt(0), flt(0), flt(0), flt(80), int(8), int(0), int(100));   // sitting in a vehicle: drive by
          a.jump(done);
          a.label(L('rcf'));
          a.op(0x0668, lv(h), lv(T0), lv(T6), lv(T7), int(1500));
          a.jump(done);
          a.label(L('rcn'));
          a.op(0x000A, lv(T5), int(1));
          a.jump(L('rc'));
          a.label(L('rcx'));
        }
        if (e.follow) {
          // close to the player: it comes to him on foot; it gets in his car (only while he allows it with the horn) and out of it with him. Not while it fights
          a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(done));
          a.op(0x000A, lv(cnt), int(1));
          a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(23)).op(0x004D, ref(done));
          a.op(0x0006, lv(cnt), int(0));
          a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('ff')));
          // The player is in a vehicle: it rides only while he allows it with the horn (RIDE_VAR). Not allowed: out of any vehicle, and the
          // order of getting in (on its way to the door) is cancelled
          a.op(0x0AB4, int(RIDE_VAR), lv(T6));
          a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(0)).op(0x004D, ref(L('fr')));
          a.op(0x00D6, int(0)).op(0x00DF, lv(h)).op(0x004D, ref(L('fr1')));
          a.op(0x0633, lv(h));
          a.jump(done);
          a.label(L('fr1'));
          a.op(0x00A0, lv(PLAYER), lv(T4), lv(T5), lv(T6));                                       // on its way to his door (within 8 m): it stops
          a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T4), lv(T5), lv(T6), flt(8), flt(8), flt(4), int(0)).op(0x004D, ref(done));
          a.op(0x0687, lv(h));
          a.jump(done);
          a.label(L('fr'));
          a.op(0x00D6, int(0)).op(0x80DF, lv(h)).op(0x004D, ref(done));                           // the player drives and it is not in: gets in
          taskGate(a, 'c' + i, done);
          a.op(0x03C0, lv(PLAYER), lv(T6));
          a.op(0x05CA, lv(h), lv(T6), int(8000), int(-1));
          a.jump(done);
          a.label(L('ff'));
          // It only gets out when the player gets out: not while he is getting into a vehicle (he is not "in" it yet)
          a.op(0x00D6, int(0)).op(0x09DE, lv(PLAYER)).op(0x004D, ref(L('ff2')));
          a.jump(done);
          a.label(L('ff2'));
          a.op(0x00D6, int(0)).op(0x00DF, lv(h)).op(0x004D, ref(L('fw')));                         // the player walks and it is in a car: gets out
          a.op(0x0633, lv(h));
          a.jump(done);
          a.label(L('fw'));
          slot();
          a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T4), lv(T5), lv(T6), flt(1.5), flt(1.5), flt(3), int(0)).op(0x004D, ref(L('fg')));   // in its own place
          a.jump(done);                                                                           // near enough: it stands there (no gestures)
          a.label(L('fg'));
          runTo();
        } else {
          goBack(a, e, i, base, true);
        }
      } else if (e.role === 'enemy') {
        // The player died (or was arrested): it stops, and lets him be when he appears again near it, until he is away from it (state 3; 5 while it
        // walks back to its place). Without this it was told to attack him again wherever he appeared
        a.op(0x00D6, int(0)).op(0x0256, int(0)).op(0x004D, ref(L('ed')));
        a.jump(L('ea'));
        a.label(L('ed'));
        a.op(0x00D6, int(0)).op(0x0039, lv(st), int(2)).op(0x004D, ref(done));
        a.op(0x0687, lv(h));
        a.op(0x054E, lv(h));
        a.op(0x0006, lv(st), int(3)).op(0x0006, lv(cnt), int(0));
        a.jump(done);
        a.label(L('ea'));
        a.op(0x00D6, int(21)).op(0x0039, lv(st), int(3)).op(0x0039, lv(st), int(5)).op(0x004D, ref(L('eb')));      // (21: one or the other)
        a.op(0x00D6, int(0)).op(0x051A, lv(h), lv(PLAYER)).op(0x004D, ref(L('exh')));                             // (he attacked it: it fights again)
        a.jump(L('ec'));
        a.label(L('exh'));
        a.op(0x00A0, lv(h), lv(T4), lv(T5), lv(T6));
        a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), lv(T4), lv(T5), lv(T6), flt(42), flt(42), flt(42), int(0)).op(0x004D, ref(L('eg')));
        if (e.follow) a.op(0x0006, lv(cnt), int(0)).jump(done); else goBack(a, e, i, base, false, { pre: 'zz', rest: 3, walk: 5, calm: 40 });
        // away for some seconds (more than 90 looks, with up to 40 of the way back): the game leaves him at a hospital for a moment before he is taken to the spawn point
        a.label(L('eg'));
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(90)).op(0x004D, ref(done));
        a.label(L('ec'));
        a.op(0x0006, lv(st), int(1)).op(0x0006, lv(cnt), int(0));
        a.label(L('eb'));
        if (e.follow) {
          // beyond 100 m or in another area (an interior): it stops and stays where it is, no teleport
          a.op(0x09E8, lv(PLAYER), lv(T0));
          a.op(0x09E8, lv(h), lv(T6));
          a.op(0x00D6, int(0)).op(0x0039, lv(T0), lv(T6)).op(0x004D, ref(L('ez')));
          a.op(0x00D6, int(0)).op(0x00FE, lv(h), lv(T1), lv(T2), lv(T3), flt(100), flt(100), flt(100), int(0)).op(0x004D, ref(L('ez')));
          a.jump(L('ek'));
          a.label(L('ez'));
          a.op(0x00D6, int(0)).op(0x0039, lv(st), int(2)).op(0x004D, ref(done));                  // it was not attacking: nothing to do
          a.op(0x0687, lv(h));
          a.op(0x0006, lv(st), int(1)).op(0x0006, lv(cnt), int(0));
          a.jump(done);
          a.label(L('ek'));
        }
        a.op(0x00D6, int(0)).op(0x8039, lv(st), int(2)).op(0x004D, ref(L('es')));
        if (!e.follow) {
          a.op(0x00A0, lv(h), lv(T4), lv(T5), lv(T6));                                            // waits at its place (it goes back there) until the player comes close
          a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), lv(T4), lv(T5), lv(T6), flt(35), flt(35), flt(35), int(0)).op(0x004D, ref(L('ew')));
        }
        a.op(0x05E2, lv(h), lv(PLAYER));
        a.op(0x0006, lv(st), int(2)).op(0x0006, lv(cnt), int(0));
        a.jump(done);
        if (!e.follow) {
          a.label(L('ew'));
          goBack(a, e, i, base, false, { calm: 40 });
        }
        a.label(L('es'));
        if (!e.follow) {
          // the player got away from it: it lets him go, and walks back to its place
          a.op(0x00A0, lv(h), lv(T4), lv(T5), lv(T6));
          a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), lv(T4), lv(T5), lv(T6), flt(60), flt(60), flt(60), int(0)).op(0x004D, ref(L('el')));
          a.jump(L('en'));
          a.label(L('el'));
          a.op(0x0687, lv(h));
          a.op(0x0006, lv(st), int(1)).op(0x0006, lv(cnt), int(36));
          a.jump(done);
          a.label(L('en'));
        }
        // attacking: it is told again every few seconds (the player may have got in a car)
        a.op(0x000A, lv(cnt), int(1));
        a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(24)).op(0x004D, ref(done));
        a.op(0x0006, lv(cnt), int(0));
        if (e.follow) {
          a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(L('ef')));
          runTo();                                   // follows the car
          a.jump(done);
          a.label(L('ef'));
        }
        a.op(0x05E2, lv(h), lv(PLAYER));
      } else {
        holdPlace(a, e, i, base);
      }
    },
  });
}

// The neutral NPC never moves: if it gets more than 0.5 m from its place it is reset there (tasks cleared, angle, animation again). Once it
// stands in its place its position is frozen (state 6): nothing pushes it, not even a car (frozen at once it would stay in the air where it
// was made, above the ground). Its angle and its animation are checked every quarter of a second
function holdPlace(a, e, i, base) {
  const st = base, h = base + 1, cnt = base + 2, done = 'n' + i;
  const L = (n) => n + i;
  a.op(0x00D6, int(0)).op(0x00FE, lv(h), flt(e.x), flt(e.y), flt(e.z), flt(0.5), flt(0.5), flt(2), int(0)).op(0x004D, ref(L('hm')));
  a.op(0x000A, lv(cnt), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(1)).op(0x004D, ref(done));
  a.op(0x0006, lv(cnt), int(0));
  a.op(0x0173, lv(h), flt(e.rz));
  // states 1 to 5: a second to land on the ground; then frozen (6)
  a.op(0x00D6, int(0)).op(0x0019, lv(st), int(5)).op(0x004D, ref(L('hf')));
  a.jump(L('hz'));
  a.label(L('hf'));
  a.op(0x000A, lv(st), int(1));
  a.op(0x00D6, int(0)).op(0x0039, lv(st), int(6)).op(0x004D, ref(L('hz')));
  a.op(0x04D7, lv(h), int(1));
  a.label(L('hz'));
  if (e.anim) {
    a.op(0x00D6, int(0)).op(0x0611, lv(h), strn(e.anim.name)).op(0x004D, ref(L('hq')));
    a.jump(done);
    a.label(L('hq'));
    playAnim(a, e, h, 'q' + i);
  }
  a.jump(done);
  a.label(L('hm'));
  a.op(0x04D7, lv(h), int(0));                                                                 // it lands again, then it is frozen again
  a.op(0x0006, lv(st), int(1));
  a.op(0x0687, lv(h));
  a.op(0x00A1, lv(h), flt(e.x), flt(e.y), flt(e.z));
  a.op(0x0173, lv(h), flt(e.rz));
  if (e.anim) playAnim(a, e, h, 'x' + i);
}

const NEAR_GROUND = 120;                                                                        // m: the ground is loaded around the player that far
// Back to the place and the angle where it was put (walking): after a scare, a fight, anything. Not while the player is aiming at it.
// Once there it plays its animation again. rest, walk: the states of being there and of walking there; pre: before its labels (when a script has it twice);
// calm: so many looks (four a second) after its last shot, for who fights by itself. With the player far away it does not walk: the ground there is not
// loaded and it would fall through it. Who ended far from its place (it was thrown, or fell) is put there at once
function goBack(a, e, i, base, guard, { pre = '', rest = 1, walk = 4, calm = 0 } = {}) {
  const st = base, h = base + 1, cnt = base + 2, tgt = base + 3, done = 'n' + i, L = (n) => pre + n + i;
  if (guard) a.op(0x00D6, int(0)).op(0x0039, lv(tgt), int(0)).op(0x004D, ref(done));          // still fighting
  if (calm) {
    a.op(0x00D6, int(0)).op(0x02E0, lv(h)).op(0x004D, ref(L('b0')));
    a.op(0x0006, lv(cnt), int(0));
    a.jump(done);
    a.label(L('b0'));
  }
  a.op(0x00D6, int(0)).op(0x00FE, lv(PLAYER), flt(e.x), flt(e.y), flt(e.z), flt(NEAR_GROUND), flt(NEAR_GROUND), flt(NEAR_GROUND), int(0)).op(0x004D, ref(L('b5')));
  a.op(0x000A, lv(cnt), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(calm || 14)).op(0x004D, ref(done));
  a.op(0x0006, lv(cnt), int(0));
  a.op(0x00D6, int(0)).op(0x0457, int(0), lv(h)).op(0x004D, ref(L('b1')));                    // the player is aiming at it: it may react
  a.jump(done);
  a.label(L('b1'));
  a.op(0x00D6, int(0)).op(0x00FE, lv(h), flt(e.x), flt(e.y), flt(e.z), flt(1.2), flt(1.2), flt(3), int(0)).op(0x004D, ref(L('b2')));
  // there: the angle once (when it has just arrived), and the animation again if it is not playing
  a.op(0x00D6, int(0)).op(0x0039, lv(st), int(walk)).op(0x004D, ref(L('b3')));
  a.op(0x05D4, lv(h), flt(e.rz));
  a.op(0x0006, lv(st), int(rest));
  if (e.anim) playAnim(a, e, h, L('r'));
  a.jump(done);
  a.label(L('b3'));
  if (e.anim) {
    a.op(0x00D6, int(0)).op(0x0611, lv(h), strn(e.anim.name)).op(0x004D, ref(L('b4')));
    a.jump(done);
    a.label(L('b4'));
  }
  // (it fought without leaving its place: back to its angle first)
  const turn = ((e.rz % 360) + 360) % 360, lo = (turn + 340) % 360, hi = (turn + 20) % 360;
  a.op(0x0172, lv(h), lv(T4));
  a.op(0x00D6, int(lo < hi ? 1 : 21)).op(0x0021, lv(T4), flt(lo)).op(0x8021, lv(T4), flt(hi)).op(0x004D, ref(L('b6')));
  if (e.anim) playAnim(a, e, h, L('p'));
  a.jump(done);
  a.label(L('b6'));
  a.op(0x05D4, lv(h), flt(e.rz));
  a.op(0x0006, lv(st), int(walk));
  a.jump(done);
  a.label(L('b5'));
  a.op(0x00D6, int(0)).op(0x0039, lv(st), int(walk)).op(0x004D, ref(done));
  a.op(0x0687, lv(h));
  a.op(0x0006, lv(st), int(rest)).op(0x0006, lv(cnt), int(0));
  a.jump(done);
  a.label(L('b2'));
  // (already on its way: it goes on, or it would stop at each look)
  a.op(0x00D6, int(0)).op(0x0039, lv(st), int(walk)).op(0x004D, ref(L('b8')));
  a.op(0x062E, lv(h), int(0x05D3), lv(T4));
  a.op(0x00D6, int(0)).op(0x0039, lv(T4), int(7)).op(0x004D, ref(done));                      // (7: that task is over)
  a.label(L('b8'));
  a.op(0x00D6, int(0)).op(0x00FE, lv(h), flt(e.x), flt(e.y), flt(e.z), flt(NEAR_GROUND), flt(NEAR_GROUND), flt(40), int(0)).op(0x004D, ref(L('b7')));
  a.op(0x0687, lv(h));                                                                          // the reaction (hands up, flight) stops: it walks back
  a.op(0x05D3, lv(h), flt(e.x), flt(e.y), flt(e.z), int(4), int(30000));                        // (4: walking; when that time is over the game puts it there at once)
  a.op(0x0006, lv(st), int(walk));
  a.jump(done);
  a.label(L('b7'));
  a.op(0x0687, lv(h));
  a.op(0x00A1, lv(h), flt(e.x), flt(e.y), flt(e.z));
  a.op(0x0173, lv(h), flt(e.rz));
  a.op(0x0006, lv(st), int(walk));
  a.jump(done);
}

// The rest of the world: radar icons, where the player appears, fixed weather and time.
// world: { spawn: { x, y, z, rot } | null, weather: -1.., hour: -1.., minute }
// The camera goes behind the player, looking where he looks, at once (no sweep from where it was): after each time he is taken to the spawn point
const behind = (a) => a.op(0x0373).op(0x02EB);
// The camera of an action goes back to the game (0925: what the scripts set in it, like the end of a movement that is held)
export const cameraBack = (a) => behind(a.op(0x0925));
const CUTSCENE_RUNNING = 0xB5F851; // CCutsceneMgr::ms_running (a byte): 1 while a cutscene plays
// In a new game the other cities are closed, and the game sends the police (4 stars) after a player who is out of Los Santos: he would be killed
// at once on a map made there. The number of the open cities (stat 181) opens them all, and the stars go away. It is looked at all the time: the
// first mission writes 0 in it after the player already has his control, and the story writes 1 and 2 later. clock, work: local variables
const LA_AREAS = [[480, -3000, 3000, -850], [80, -2101.61, 1075, -1239.61]];                     // (data/map.zon: the city that is open)
export const inLosSantos = (p) => LA_AREAS.some(([x1, y1, x2, y2]) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2);
export function openCities(a, clock, work, label = 'cities') {
  a.op(0x00D6, int(0)).op(0x8019, lv(clock), int(30000)).op(0x004D, ref(label));                 // (a new game only: a saved one keeps its own story)
  a.op(0x0652, int(181), lv(work));
  a.op(0x00D6, int(0)).op(0x8019, lv(work), int(3)).op(0x004D, ref(label));
  a.op(0x0629, int(181), int(4)).op(0x0110, int(0));
  a.label(label);
}
export function worldScript(world) {
  const a = new Asm();
  scriptStart(a);
  // A new game or a saved game? The game clock is kept in the save and counts from zero in a new game, so a script that starts with the clock below
  // 30 seconds is in a new game (the intro is on). Read before anything else: waiting for the player could take long in a new game
  a.op(0x01BD, lv(13));
  waitPlayer(a, LIVE_WORLD);
  // The fixed weather and the place of the next restart are written in the saved games, and would stay there without the mod: CLEO+ runs 'sv' just
  // before a save, which gives both back to the game (the loop sets them again right after)
  const inSave = world.weather >= 0 || !!world.spawn;
  if (inSave) a.op(0x0ED1, int(1), ref('sv'), lv(SLOT));
  if (world.spawn) {
    // Whatever the saved game: the player starts here (once the game has finished putting him where the save was)
    const s = world.spawn;
    a.op(0x0001, int(1500));
    a.op(0x04E4, flt(s.x), flt(s.y));
    a.op(0x03CB, flt(s.x), flt(s.y), flt(s.z));
    a.op(0x04BB, int(0));
    a.op(0x0860, lv(PLAYER), int(0));
    a.op(0x00A1, lv(PLAYER), flt(s.x), flt(s.y), flt(s.z));
    a.op(0x0173, lv(PLAYER), flt(s.rot));
    behind(a);
  }
  if (world.weather >= 0 || world.hour >= 0 || world.spawn) {
    a.label('loop').op(0x0001, int(500));
    if (world.spawn) {
      const s = world.spawn;
      // The game chooses where the player comes back when he dies, so the spawn point is set as the next restart all the time,
      a.op(0x016E, flt(s.x), flt(s.y), flt(s.z), flt(s.rot));
      // Backup for when the game still takes him to a hospital: he was not playing (dead or arrested) and is back: he is taken to the spawn point
      a.op(0x00D6, int(0)).op(0x0256, int(0)).op(0x004D, ref('pd'));                               // (the number of the player, not his character)
      a.op(0x00D6, int(0)).op(0x0039, lv(10), int(1)).op(0x004D, ref('alive'));
      a.op(0x0006, lv(10), int(0));
      a.op(0x04E4, flt(s.x), flt(s.y));
      a.op(0x03CB, flt(s.x), flt(s.y), flt(s.z));
      a.op(0x04BB, int(0));
      a.op(0x0860, lv(PLAYER), int(0));
      a.op(0x00A1, lv(PLAYER), flt(s.x), flt(s.y), flt(s.z));
      a.op(0x0173, lv(PLAYER), flt(s.rot));
      behind(a);
      a.jump('alive');
      a.label('pd');
      a.op(0x0006, lv(10), int(1));
      a.label('alive');
      // New game: the intro ends and the game puts the player at its own place (the alley with the bike); then he is taken to the spawn point
      // (once). Only in a new game (the clock was near zero when the script started): in a saved game no cutscene ever takes him there.
      // The intro is several scenes, with moments of control between them (the first cutscene ends and the player sits in Tenpenny's car for a
      // minute before he is left in the alley): taking him at the first moment of control did it while he was still at the airport, and the
      // intro then took him away (found in the game, watching the whole intro; skipping it with Enter went straight to the end). So the intro
      // is over only after it was seen (lv(11) > 0) and the player has had his control, outside a cutscene and on foot, for 3 seconds in a row
      // (lv(11) counts the turns of 500 ms). lv(12) is 1 when this is over or does not apply; lv(14) is work
      a.op(0x00D6, int(0)).op(0x0039, lv(12), int(0)).op(0x004D, ref('ngd'));
      a.op(0x00D6, int(0)).op(0x0019, lv(13), int(30000)).op(0x004D, ref('ngw'));
      a.op(0x0006, lv(12), int(1));                                                              // started with the clock high: a saved game
      a.jump('ngd');
      a.label('ngw');
      a.op(0x0A8D, int(CUTSCENE_RUNNING), int(1), int(0), lv(14));
      a.op(0x00D6, int(22)).op(0x89E7, int(0)).op(0x8039, lv(14), int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('ngc'));
      a.op(0x0006, lv(11), int(1));                                                              // still in the intro
      a.jump('ngd');
      a.label('ngc');
      a.op(0x00D6, int(0)).op(0x0039, lv(11), int(0)).op(0x004D, ref('ngk'));
      a.jump('ngd');                                                                             // the intro has not been seen yet
      a.label('ngk');
      a.op(0x000A, lv(11), int(1));
      a.op(0x00D6, int(0)).op(0x0019, lv(11), int(6)).op(0x004D, ref('ngd'));
      a.op(0x0006, lv(12), int(1));
      a.op(0x04E4, flt(world.spawn.x), flt(world.spawn.y));
      a.op(0x03CB, flt(world.spawn.x), flt(world.spawn.y), flt(world.spawn.z));
      a.op(0x04BB, int(0));
      a.op(0x0860, lv(PLAYER), int(0));
      a.op(0x00A1, lv(PLAYER), flt(world.spawn.x), flt(world.spawn.y), flt(world.spawn.z));
      a.op(0x0173, lv(PLAYER), flt(world.spawn.rot));
      behind(a);
      a.label('ngd');
      if (!inLosSantos(world.spawn)) {
        a.op(0x00D6, int(0)).op(0x0039, lv(12), int(1)).op(0x004D, ref('cities'));
        openCities(a, 13, 14);
      }
    }
    if (world.weather >= 0) a.op(0x01B5, int(world.weather));
    if (world.hour >= 0) a.op(0x00C0, int(world.hour), int(world.minute | 0));
    a.jump('loop');
    if (inSave) {
      a.label('sv');
      if (world.weather >= 0) a.op(0x01B7);
      if (world.spawn) a.op(0x01F6);
      a.op(0x0ED0);
    }
  } else {
    a.op(0x004E);
  }
  return a.build();
}

const HELD = 100;                                                                   // m: a vehicle is let go when the player is this near
// The project's vehicles: each one is made by the script when the player comes near, and it is unique: it stays where the player leaves it
// (no other one appears at the place) and, when it is destroyed, it comes back at its place after `respawn` seconds.
// The objects attached to a car (kids, see attachKids) go with it: they are taken away just before a save and made again on it afterwards (its
// state is 2 until then), and they go away when the car is made again.
// items: { model, x, y, z, rz, color1, color2, comps: [], paintjob, indestructible, npcLock, respawn, kids }
export function vehiclesScript(items) {
  const list = items.map(e => ({ ...e, kids: e.kids || [], vars: 4 + (e.kids?.length || 0) }));
  return nearScript(list, {
    radius: 200, wait: 500,
    // the vehicle the player is in stays (the game takes care of it from then on)
    drop: (a, e, i, base) => {
      a.op(0x00D6, int(0)).op(0x8039, lv(base), int(0)).op(0x004D, ref('dk' + i));
      if (e.kids.length) dropKids(a, e.kids, base + 4, 'ke' + i);
      a.op(0x00D6, int(0)).op(0x056E, lv(base + 1)).op(0x004D, ref('dk' + i));
      a.op(0x00D6, int(0)).op(0x00DB, lv(PLAYER), lv(base + 1)).op(0x004D, ref('dd' + i));
      a.op(0x01C3, lv(base + 1)).jump('dk' + i);
      a.label('dd' + i).op(e.train ? 0x07BD : 0x00A6, lv(base + 1));
      a.label('dk' + i);
    },
    save: list.some(e => e.kids.length) ? (a, e, i, base) => {
      if (!e.kids.length) return;
      dropKids(a, e.kids, base + 4, 'kc' + i);
      a.op(0x00D6, int(0)).op(0x0039, lv(base), int(1)).op(0x004D, ref('sk' + i));
      a.op(0x0006, lv(base), int(2));
      a.label('sk' + i);
    } : null,
    spawn: (a, e, i, base) => {
      const h = base + 1;
      if (e.train) {
        // A train of the game's table (the engine and its carriages, see editor/trains.js) on the rail of the editor, facing the way the
        // editor shows it (direction 1: the way the points of the rail are numbered). It stands still until someone drives it.
        // The game takes the rail of the point nearest to where 06D8 makes it: when that is another rail, it is made on a point of its
        // own rail (train.at) and 07C7 moves it along that rail to its place (train.put)
        const models = [...new Set([e.model, ...e.train.cars])];
        loadKids(a, e.kids, 'ka' + i);
        models.forEach((m, k) => loadModel(a, m, `v${i}t${k}`));
        const at = e.train.at || e;
        a.op(0x06D8, int(e.train.type), flt(at.x), flt(at.y), flt(at.z), int(e.train.dir), lv(h));
        if (e.train.put) a.op(0x07C7, lv(h), flt(e.train.put.x), flt(e.train.put.y), flt(e.train.put.z));
        if (e.color1 >= 0 || e.color2 >= 0) a.op(0x0229, lv(h), int(e.color1 >= 0 ? e.color1 : 0), int(e.color2 >= 0 ? e.color2 : Math.max(0, e.color1)));
        if (e.indestructible) a.op(0x02AC, lv(h), int(1), int(1), int(1), int(1), int(1)).op(0x0224, lv(h), int(1000));
        if (e.npcLock) a.op(0x020A, lv(h), int(2));
        for (const m of models) a.op(0x0249, int(m));
        attachKids(a, e.kids, h, true, base + 4, 'ka' + i);
        return;
      }
      loadKids(a, e.kids, 'ka' + i);
      loadModel(a, e.model, 'v' + i);
      a.op(0x00A5, int(e.model), flt(e.x), flt(e.y), flt(e.z), lv(h));
      a.op(0x0175, lv(h), flt(e.rz));
      if (e.color1 >= 0 || e.color2 >= 0) {
        const c1 = e.color1 >= 0 ? e.color1 : 0;
        a.op(0x0229, lv(h), int(c1), int(e.color2 >= 0 ? e.color2 : c1));
      }
      for (const c of e.comps || []) {
        a.op(0x06E9, int(c));                                                       // load the component
        a.label(`w${i}_${c}`).op(0x0001, int(0));
        a.op(0x00D6, int(0)).op(0x06EA, int(c)).op(0x004D, ref(`w${i}_${c}`));      // until it is available
        a.op(0x06E7, lv(h), int(c), lv(T0)).op(0x06EB, int(c));                     // add it, release it
      }
      if ((e.paintjob ?? -1) >= 0) a.op(0x06ED, lv(h), int(e.paintjob));
      if (e.indestructible) {
        a.op(0x02AC, lv(h), int(1), int(1), int(1), int(1), int(1));                // proof against bullets, fire, explosions, collisions, melee
        a.op(0x03F5, lv(h), int(0));                                                // it cannot be damaged (windows included)
        a.op(0x053F, lv(h), int(0));                                                // tires cannot burst
        a.op(0x0852, lv(h), int(0));                                                // no visible damage
        a.op(0x0224, lv(h), int(1000));
      }
      if (e.npcLock) a.op(0x020A, lv(h), int(2));                                   // locked until the player comes
      a.op(0x0587, lv(h), int(1));                                                  // the ground stays loaded under it, wherever it is left
      // held in its place until the player is near (manage): one just made, still coming to rest, fell through the ground when the player was
      // taken far away at that moment (an entrance, an area that teleports), and the game put it on a road of the neighborhood
      a.op(0x0519, lv(h), int(1)).op(0x0006, lv(base + 3), int(0));
      a.op(0x0249, int(e.model));                                                   // the model is not kept in memory
      attachKids(a, e.kids, h, true, base + 4, 'ka' + i);
    },
    manage: (a, e, i, base) => {
      const st = base, h = base + 1, cnt = base + 2, done = 'n' + i;
      if (e.kids.length) {                                                          // a save took its objects away: they go back on it
        a.op(0x00D6, int(0)).op(0x0039, lv(st), int(2)).op(0x004D, ref('kr' + i));
        a.op(0x00D6, int(0)).op(0x056E, lv(h)).op(0x004D, ref('kr' + i));
        loadKids(a, e.kids, 'kb' + i);
        attachKids(a, e.kids, h, true, base + 4, 'kb' + i);
        a.op(0x0006, lv(st), int(1));
        a.label('kr' + i);
      }
      a.op(0x00D6, int(0)).op(0x056E, lv(h)).op(0x004D, ref('gn' + i));            // is the car gone...
      a.op(0x00D6, int(0)).op(0x0119, lv(h)).op(0x004D, ref('ok' + i));            // ...or wrecked?
      a.label('gn' + i);
      a.op(0x000A, lv(cnt), int(1));
      a.op(0x00D6, int(0)).op(0x0019, lv(cnt), int(Math.max(2, Math.round((e.respawn || 30) * 2)))).op(0x004D, ref(done));
      a.op(0x00D6, int(0)).op(0x056E, lv(h)).op(0x004D, ref('rs' + i));
      a.op(0x01C3, lv(h));                                                         // the wreck is left to the game to clear
      a.label('rs' + i);
      dropKids(a, e.kids, base + 4, 'kd' + i);
      a.op(0x0006, lv(st), int(0)).op(0x0006, lv(cnt), int(0));                    // made again (when the player is near its place)
      a.jump(done);
      a.label('ok' + i);
      if (!e.train) {
        a.op(0x00D6, int(1)).op(0x0039, lv(base + 3), int(0)).op(0x0202, lv(PLAYER), lv(h), flt(HELD), flt(HELD), int(0)).op(0x004D, ref('hl' + i));
        a.op(0x0519, lv(h), int(0)).op(0x0006, lv(base + 3), int(1));
        a.label('hl' + i);
      }
      if (e.indestructible) a.op(0x0224, lv(h), int(1000));                        // health back to full
      if (e.npcLock) {
        a.op(0x00D6, int(0)).op(0x0202, lv(PLAYER), lv(h), flt(8), flt(8), int(0)).op(0x004D, ref('l' + i)); // if the player is near it
        a.op(0x020A, lv(h), int(1)).jump(done);
        a.label('l' + i).op(0x020A, lv(h), int(2));
      }
    },
  });
}
