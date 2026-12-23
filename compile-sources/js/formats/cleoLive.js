// SPDX-License-Identifier: MPL-2.0
// The script of "Test in game" (Singleplayer): it exists only while the game is open by the editor and never goes into the mod. The editor (the
// server, serve.py) keeps a block of shared memory with a name of its own for each test; the script opens it by that name and ends at once when it
// is not there, so a script file left behind does nothing. In the block the editor writes where the player starts, the time, the weather, the
// objects of the map that changed since the game was opened and the buildings of the game to hide; the script does it and writes back how it goes.
import { Asm, int, lv, ref, str, scriptStart, LIVE_WORLD, LIVE_TAKEN, LIVE_GENS, LIVE_CATEGORIES, openCities } from './cleo.js';

// The block (little endian, 4 bytes each field). The same numbers are in serve.py only as "size": the editor page makes the bytes
export const LIVE = {
  size: 0x8000, magic: 0x4C534D53,
  rev: 0x04, slots: 0x08, hides: 0x0C,              // rev: odd while the editor writes, another even number when it is done; how many of each table are in use
  go: 0x10, at: 0x14,                               // go: another number = take the player to at (x, y, z, angle, interior)
  hour: 0x30, minute: 0x34, weather: 0x38,          // -1: the game's own
  skin: 0x3C, skinDone: 0x11C,                      // the player's skin (0: CJ, as the game has him) and the last one the script gave him
  run: 0x40, gens: 0x44,                            // the scripts of the mod the test took over: the number of the last file to start, and which copy of each category is in charge
  state: 0x80, tick: 0x84, done: 0x88, pos: 0x8C,   // written by the script: LIVE_STATE, frames, the last rev done, the player (x, y, z, angle, interior)
  made: 0xA0, failed: 0xA4, went: 0xA8,             // objects in the world, models that did not load, the last go done
  point: 0xC0, count: 0xCC, found: 0xD0, foundMax: 16,
  hold: 0x114,                                      // for how many turns more the interior of the last go is watched
  busy: 0x118,                                      // written by the script in the intro: 1 while a scene plays or the player has no control (the only time
                                                    // the server may press Enter to pass it: with control, Enter gets in and out of a vehicle)
  us: 0x110,                                        // 1 in the game version 1.0 US, whose own functions the script may call (to hide buildings)
  slot: 0x200, slotSize: 64, slotMax: 150,          // the objects: seq, key (model, 0 = nothing), x, y, z, rx, ry, rz, interior; then the script's own fields
  dir: 0x7000, path: 0x7200,                        // the folder of those files (<dir>\<number>.cs), and where the script writes the path of one
  hide: 0x3000, hideSize: 64, hideMax: 256,         // the buildings to hide: seq, model (0 = nothing), x, y, z, radius, flags (1 = its LOD too)
};
export const LIVE_STATE = { none: 0, opening: 1, intro: 2, playing: 3 };

const FIND_OBJECTS = 0x564C70;   // CWorld::FindObjectsOfType(model, &point, radius, 2d, &count, max, list, buildings, vehicles, peds, objects, dummies)
const CUTSCENE_RUNNING = 0xB5F851;
const VERSION = 0x82457C, VERSION_US = 0x94BF;
const MENU_ON_RETURN = 0x53BC72; // `mov byte ptr [0xBA677B], 1`: the pause menu that opens when the window of the game is left
const B = 0, REV = 1, A = 2, S = 3, IDX = 4, T = 5, T2 = 6, MODEL = 7, X = 8, HANDLE = 14, HI = 15, HN = 16, WANT = 17, E = 18, K = 19, N = 20, F = 21, P = 22, GO = 23, MODE = 24, NEWGAME = 25, FREE = 26, TICK = 27, V = 28, W = 29, RAN = 30, PLAYER = 31, TIMER = 32;

// name: of the shared memory. mod: the number of the mod of the project (see modTag in singleplayer.js). world: the test does the work of the script
// of its spawn point, time and weather; taken: the work of its other scripts (it starts copies of them).
// plus: CLEO+ is in the game (it lets the script take its objects away just before a save)
export function liveScript({ name, mod = 0, world = false, taken = false, plus = true }) {
  const a = new Asm();
  const rd = (base, off, dst) => a.op(0x0A8E, lv(base), int(off), lv(A)).op(0x0A8D, lv(A), int(4), int(0), lv(dst));
  const wr = (base, off, val) => a.op(0x0A8E, lv(base), int(off), lv(A)).op(0x0A8C, lv(A), int(4), typeof val === 'number' ? int(val) : val, int(0));
  const v = (c) => (typeof c === 'number' ? int(c) : c);
  const ifEq = (i, c, to) => a.op(0x00D6, int(0)).op(0x8039, lv(i), v(c)).op(0x004D, ref(to));
  const ifNe = (i, c, to) => a.op(0x00D6, int(0)).op(0x0039, lv(i), v(c)).op(0x004D, ref(to));
  const unless = (to, code, ...args) => a.op(0x00D6, int(0)).op(code, ...args).op(0x004D, ref(to));
  const set = (i, c) => a.op(0x0006, lv(i), v(c));

  const made = (n) => { rd(B, LIVE.made, V); a.op(0x000A, lv(V), int(n)); wr(B, LIVE.made, lv(V)); };

  scriptStart(a);
  // The functions of Windows take their arguments from the last one to the first
  a.op(0x0AA2, str('kernel32.dll'), lv(T));
  a.op(0x0AA4, str('OpenFileMappingA'), lv(T), lv(T2)).op(0x0AA7, lv(T2), int(3), int(0), str(name), int(0), int(6), lv(E), { end: true });
  ifEq(E, 0, 'end');
  a.op(0x0AA4, str('MapViewOfFile'), lv(T), lv(T2)).op(0x0AA7, lv(T2), int(5), int(0), int(0), int(0), int(0), int(6), lv(E), lv(B), { end: true });
  a.op(0x0AA3, lv(T));
  ifEq(B, 0, 'end');
  rd(B, 0, T);
  ifNe(T, LIVE.magic, 'end');
  wr(B, LIVE.us, 0);
  a.op(0x0A8D, int(VERSION), int(4), int(0), lv(T));
  ifNe(T, VERSION_US, 'menu');
  wr(B, LIVE.us, 1);
  // Who comes back from the editor sees the map, not the pause menu (in this run of the game only: nothing is written to its files)
  a.op(0x0A8D, int(MENU_ON_RETURN), int(4), int(1), lv(T));
  ifNe(T, 0x677B05C6, 'menu');
  a.op(0x0A8C, int(MENU_ON_RETURN + 6), int(1), int(0), int(1));
  a.label('menu');
  a.op(0x01BD, lv(NEWGAME));                                                                     // the clock of the game: close to zero in a new game (its intro comes)
  // Before the scripts of the mod have a player to work for (they wait for it): they leave to the test what it does
  a.op(0x0AB3, int(LIVE_WORLD), int(world ? mod : 0)).op(0x0AB3, int(LIVE_TAKEN), int(taken ? mod : 0));
  // (a saved game loaded with the game open starts the script again: nothing of the last time is in the world)
  a.op(0x0A8E, lv(B), int(LIVE.slot + 36), lv(S)).op(0x0A8E, lv(B), int(LIVE.hide + 28), lv(E));
  wr(B, LIVE.made, 0);
  wr(B, LIVE.skinDone, 0);
  rd(B, LIVE.went, GO);                                                                          // (nor is the player taken again to the last point)
  set(IDX, 0);
  a.label('i1');
  a.op(0x00D6, int(0)).op(0x8019, lv(IDX), int(LIVE.slotMax - 1)).op(0x004D, ref('i2'));
  wr(S, 0, 0);
  wr(S, 4, 0);
  a.op(0x0A8E, lv(S), int(LIVE.slotSize), lv(S));
  a.label('i2');
  wr(E, 0, 0);
  wr(E, 4, 0);
  a.op(0x0A8E, lv(E), int(LIVE.hideSize), lv(E)).op(0x000A, lv(IDX), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(IDX), int(LIVE.hideMax - 1)).op(0x004D, ref('i1'));
  set(MODE, LIVE_STATE.opening);
  wr(B, LIVE.state, lv(MODE));
  a.label('wp').op(0x0001, int(100));
  unless('wp', 0x0256, int(0));
  a.op(0x01F5, int(0), lv(PLAYER));
  if (plus) a.op(0x0ED1, int(1), ref('sv'), lv(V));

  a.label('loop').op(0x0001, int(0));
  a.op(0x000A, lv(TICK), int(1));
  wr(B, LIVE.tick, lv(TICK));
  unless('fast', 0x0019, lv(TIMER), int(250));
  set(TIMER, 0);
  a.op(0x0050, ref('slow'));
  a.label('fast');
  ifNe(MODE, LIVE_STATE.playing, 'loop');
  rd(B, LIVE.go, T);
  ifEq(T, lv(GO), 'rev');
  a.op(0x0085, lv(GO), lv(T)).op(0x0050, ref('go'));
  wr(B, LIVE.went, lv(GO));
  a.label('rev');
  rd(B, LIVE.rev, T);
  ifEq(T, lv(REV), 'hides');
  a.op(0x0B10, lv(T), int(1), lv(T2));
  ifNe(T2, 0, 'hides');
  a.op(0x0085, lv(REV), lv(T));
  if (taken) a.op(0x0050, ref('runs'));
  a.op(0x0050, ref('slots'));
  wr(B, LIVE.done, lv(REV));
  a.label('hides');
  a.op(0x0050, ref('hide'));
  a.jump('loop');
  a.label('end').op(0x004E);

  // Four times a second: the state, the place of the player, the time and the weather
  a.label('slow');
  unless('sl9', 0x0256, int(0));
  ifEq(MODE, LIVE_STATE.playing, 'sl5');
  // A new game: its intro is several scenes with moments of control between them, so it is over only when it was seen (FREE is not 0) and the
  // player had his control, on foot and outside a scene, for some time in a row. A saved game has no intro
  a.op(0x00D6, int(0)).op(0x0019, lv(NEWGAME), int(30000)).op(0x004D, ref('sl1'));
  a.jump('sl4');
  a.label('sl1');
  set(MODE, LIVE_STATE.intro);
  a.op(0x0A8D, int(CUTSCENE_RUNNING), int(1), int(0), lv(T));
  a.op(0x00D6, int(21)).op(0x89E7, int(0)).op(0x8039, lv(T), int(0)).op(0x004D, ref('sl0'));
  wr(B, LIVE.busy, 1);
  a.jump('sl0b');
  a.label('sl0');
  wr(B, LIVE.busy, 0);
  a.label('sl0b');
  a.op(0x00D6, int(22)).op(0x89E7, int(0)).op(0x8039, lv(T), int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('sl2'));
  set(FREE, 1);
  a.jump('sl9');
  a.label('sl2');
  ifEq(FREE, 0, 'sl9');
  a.op(0x000A, lv(FREE), int(1));
  unless('sl9', 0x0019, lv(FREE), int(8));
  a.label('sl4');
  set(MODE, LIVE_STATE.playing);
  a.label('sl5');
  openCities(a, NEWGAME, T);
  a.op(0x00A0, lv(PLAYER), lv(X), lv(X + 1), lv(X + 2));
  for (let k = 0; k < 3; k++) wr(B, LIVE.pos + k * 4, lv(X + k));
  a.op(0x0172, lv(PLAYER), lv(T));
  wr(B, LIVE.pos + 12, lv(T));
  a.op(0x09E8, lv(PLAYER), lv(T));
  wr(B, LIVE.pos + 16, lv(T));
  // In the first seconds after the intro the game shows the open world again, whatever the interior the player was taken to (all black there)
  rd(B, LIVE.hold, T2);
  ifEq(T2, 0, 'sl6');
  a.op(0x000E, lv(T2), int(1));
  wr(B, LIVE.hold, lv(T2));
  a.op(0x077E, lv(T2));
  ifEq(T, lv(T2), 'sl6');
  a.op(0x04BB, lv(T)).op(0x04E4, lv(X), lv(X + 1)).op(0x03CB, lv(X), lv(X + 1), lv(X + 2));
  a.label('sl6');
  rd(B, LIVE.hour, T);
  ifEq(T, -1, 'sl7');
  rd(B, LIVE.minute, T2);
  a.op(0x00C0, lv(T), lv(T2));
  a.label('sl7');
  rd(B, LIVE.weather, T);
  ifEq(T, -1, 'sl8');
  a.op(0x01B5, lv(T));
  // The skin of the Test window, once, on foot (only a ped of the game's peds.ide: the editor sends no other one)
  a.label('sl8');
  rd(B, LIVE.skin, T);
  unless('sl9', 0x0019, lv(T), int(0));
  rd(B, LIVE.skinDone, T2);
  ifEq(T2, lv(T), 'sl9');
  a.op(0x00D6, int(0)).op(0x80DF, lv(PLAYER)).op(0x004D, ref('sl9'));
  a.op(0x0247, lv(T));
  a.label('sk1').op(0x0001, int(0));
  a.op(0x00D6, int(0)).op(0x0248, lv(T)).op(0x004D, ref('sk1'));
  a.op(0x09C7, int(0), lv(T)).op(0x0249, lv(T));
  wr(B, LIVE.skinDone, lv(T));
  a.label('sl9');
  wr(B, LIVE.state, lv(MODE));
  a.op(0x0051);

  // Takes the player to the point the editor asked for
  a.label('go');
  for (let k = 0; k < 4; k++) rd(B, LIVE.at + k * 4, X + k);
  rd(B, LIVE.at + 16, T);
  a.op(0x04BB, lv(T)).op(0x0860, lv(PLAYER), lv(T));
  wr(B, LIVE.hold, 60);
  a.op(0x04E4, lv(X), lv(X + 1)).op(0x03CB, lv(X), lv(X + 1), lv(X + 2));
  unless('go1', 0x00DF, lv(PLAYER));
  a.op(0x0362, lv(PLAYER), lv(X), lv(X + 1), lv(X + 2));
  a.label('go1');
  a.op(0x00A1, lv(PLAYER), lv(X), lv(X + 1), lv(X + 2));
  a.op(0x0173, lv(PLAYER), lv(X + 3)).op(0x0373).op(0x02EB).op(0x0051);

  // The copies of the scripts of the mod: which one is in charge of each category, and the new files to start
  if (taken) {
    a.label('runs');
    LIVE_CATEGORIES.forEach((_, k) => { rd(B, LIVE.gens + k * 4, T); a.op(0x0AB3, int(LIVE_GENS + k), lv(T)); });
    a.label('r1');
    rd(B, LIVE.run, T);
    a.op(0x00D6, int(0)).op(0x001D, lv(T), lv(RAN)).op(0x004D, ref('r9'));
    a.op(0x000A, lv(RAN), int(1));
    a.op(0x0A8E, lv(B), int(LIVE.dir), lv(T)).op(0x0A8E, lv(B), int(LIVE.path), lv(T2));
    a.op(0x0AD3, lv(T2), str('%s\\%d.cs'), lv(T), lv(RAN), { end: true });
    a.op(0x0A92, lv(T2), { end: true });
    a.jump('r1');
    a.label('r9').op(0x0051);
  }

  // The table of objects: the ones with another seq
  a.label('slots');
  rd(B, LIVE.slots, N);
  set(IDX, 0);
  a.op(0x0A8E, lv(B), int(LIVE.slot), lv(S));
  a.label('s1');
  a.op(0x00D6, int(0)).op(0x001D, lv(N), lv(IDX)).op(0x004D, ref('s9'));
  rd(S, 0, T);
  rd(S, 36, T2);
  ifEq(T2, lv(T), 's8');
  wr(S, 36, lv(T));
  rd(S, 40, HANDLE);
  rd(S, 4, MODEL);
  for (let k = 0; k < 6; k++) rd(S, 8 + k * 4, X + k);
  rd(S, 32, W);
  ifEq(HANDLE, 0, 's3');
  unless('s2', 0x03CA, lv(HANDLE));
  rd(S, 44, T);
  ifEq(T, lv(MODEL), 's4');                                                                       // the same model: it only moves
  a.op(0x0108, lv(HANDLE));
  a.label('s2');
  made(-1);
  wr(S, 40, 0);
  a.label('s3');
  ifEq(MODEL, 0, 's8');
  a.op(0x0247, lv(MODEL));
  set(T, 0);
  a.label('lm').op(0x0001, int(0)).op(0x000A, lv(T), int(1));
  a.op(0x00D6, int(0)).op(0x8019, lv(T), int(300)).op(0x004D, ref('lx'));
  unless('lm', 0x0248, lv(MODEL));
  a.op(0x029B, lv(MODEL), lv(X), lv(X + 1), lv(X + 2), lv(HANDLE)).op(0x0249, lv(MODEL));
  made(1);
  wr(S, 40, lv(HANDLE));
  wr(S, 44, lv(MODEL));
  a.label('s4');
  a.op(0x01BC, lv(HANDLE), lv(X), lv(X + 1), lv(X + 2)).op(0x0453, lv(HANDLE), lv(X + 3), lv(X + 4), lv(X + 5)).op(0x0566, lv(HANDLE), lv(W));
  a.jump('s8');
  a.label('lx');
  a.op(0x0249, lv(MODEL));
  rd(B, LIVE.failed, T);
  a.op(0x000A, lv(T), int(1));
  wr(B, LIVE.failed, lv(T));
  a.label('s8');
  a.op(0x000A, lv(IDX), int(1)).op(0x0A8E, lv(S), int(LIVE.slotSize), lv(S));
  a.jump('s1');
  a.label('s9').op(0x0051);

  // The buildings to hide, four entries a turn over and over: the game makes the buildings of a streamed area again each time the player comes back
  a.label('hide');
  rd(B, LIVE.hides, HN);
  ifEq(HN, 0, 'h9');
  rd(B, LIVE.us, T);
  ifEq(T, 0, 'h9');
  set(K, 0);
  a.label('h1');
  a.op(0x00D6, int(0)).op(0x001D, lv(HN), lv(HI)).op(0x004D, ref('h0'));
  a.jump('h2');
  a.label('h0');
  set(HI, 0);
  a.label('h2');
  a.op(0x0A90, lv(HI), int(LIVE.hideSize), lv(S)).op(0x0A8E, lv(S), int(LIVE.hide), lv(S)).op(0x0A8E, lv(S), lv(B), lv(S));
  rd(S, 0, T);
  rd(S, 28, T2);
  ifEq(T, lv(T2), 'h4');
  // another building in this place of the table: the one it had is shown again
  rd(S, 32, MODEL);
  ifEq(MODEL, 0, 'h3');
  set(WANT, 1);
  a.op(0x0050, ref('scan'));
  a.label('h3');
  for (let k = 0; k < 6; k++) { rd(S, 4 + k * 4, T); wr(S, 32 + k * 4, lv(T)); }
  rd(S, 0, T);
  wr(S, 28, lv(T));
  a.label('h4');
  rd(S, 32, MODEL);
  ifEq(MODEL, 0, 'h5');
  set(WANT, 0);
  a.op(0x0050, ref('scan'));
  a.label('h5');
  a.op(0x000A, lv(HI), int(1)).op(0x000A, lv(K), int(1));
  a.op(0x00D6, int(0)).op(0x0019, lv(K), int(3)).op(0x004D, ref('h1'));
  a.label('h9').op(0x0051);

  // Hides (WANT 0) or shows (1) the game's own objects of the model at the place of the entry S
  a.label('scan');
  for (let k = 0; k < 3; k++) { rd(S, 36 + k * 4, T); wr(B, LIVE.point + k * 4, lv(T)); }
  rd(S, 48, V);
  wr(B, LIVE.count, 0);
  a.op(0x0A8E, lv(B), int(LIVE.point), lv(T)).op(0x0A8E, lv(B), int(LIVE.count), lv(T2)).op(0x0A8E, lv(B), int(LIVE.found), lv(P));
  a.op(0x0AA5, int(FIND_OBJECTS), int(12), int(12), int(1), int(1), int(0), int(0), int(1), lv(P), int(LIVE.foundMax), lv(T2), int(0), lv(V), lv(T), lv(MODEL), { end: true });
  rd(B, LIVE.count, N);
  wr(S, 56, lv(N));
  a.label('c1');
  ifEq(N, 0, 'c9');
  a.op(0x000E, lv(N), int(1));
  a.op(0x0A8D, lv(P), int(4), int(0), lv(E)).op(0x0A8E, lv(P), int(4), lv(P));
  a.op(0x0A8E, lv(E), int(0x36), lv(A)).op(0x0A8D, lv(A), int(1), int(0), lv(T)).op(0x0B10, lv(T), int(7), lv(T));
  ifNe(T, 4, 'c2');
  a.op(0x0A8E, lv(E), int(0x13C), lv(A)).op(0x0A8D, lv(A), int(1), int(0), lv(T));
  ifEq(T, 2, 'c1');                                                                               // an object of a script (one of this editor): not it
  a.label('c2');
  a.op(0x0050, ref('flag'));
  rd(S, 52, T);
  ifEq(T, 0, 'c1');
  rd(E, 0x30, E);                                                                                 // its LOD
  ifEq(E, 0, 'c1');
  a.op(0x0050, ref('flag'));
  a.jump('c1');
  a.label('c9').op(0x0051);

  // The entity E is seen and solid (WANT 1) or not (0): bits 7 and 0 of its flags
  a.label('flag');
  rd(E, 0x1C, F);
  ifEq(WANT, 1, 'f1');
  a.op(0x0B10, lv(F), int(0x81), lv(T));
  ifEq(T, 0, 'f9');
  a.op(0x0B10, lv(F), int(~0x81), lv(F));
  a.jump('f8');
  a.label('f1');
  a.op(0x0B11, lv(F), int(0x81), lv(F));
  a.label('f8');
  wr(E, 0x1C, lv(F));
  a.label('f9').op(0x0051);

  if (plus) {
    // Just before a save the objects leave the world (the save has nothing of them) and are made again after it. The game may be saved while this
    // script waits for a model: only variables that are free at the waits are used here
    a.label('sv');
    // (CLEO keeps its shared variables with the saved game: with these two there, the scripts of the installed mod would end in it. The weather of the
    // test stays in a save too: the loop sets it again)
    a.op(0x0AB3, int(LIVE_WORLD), int(0)).op(0x0AB3, int(LIVE_TAKEN), int(0));
    rd(B, LIVE.weather, F);
    ifEq(F, -1, 'v0');
    a.op(0x01B7);
    a.label('v0');
    a.op(0x0A8E, lv(B), int(LIVE.slot), lv(E));
    set(K, 0);
    a.label('v1');
    rd(E, 40, F);
    ifEq(F, 0, 'v2');
    unless('v3', 0x03CA, lv(F));
    a.op(0x0108, lv(F));
    a.label('v3');
    wr(E, 40, 0);
    wr(E, 36, 0);
    made(-1);
    a.label('v2');
    a.op(0x000A, lv(K), int(1)).op(0x0A8E, lv(E), int(LIVE.slotSize), lv(E));
    a.op(0x00D6, int(0)).op(0x0019, lv(K), int(LIVE.slotMax - 1)).op(0x004D, ref('v1'));
    set(REV, 0);
    a.op(0x0ED0);
  }
  return a.build();
}
