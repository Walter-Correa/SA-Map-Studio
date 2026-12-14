// SPDX-License-Identifier: MPL-2.0
// The records of a Singleplayer race: a text file beside its script (same name, .ini) that the script (formats/cleoRace.js) writes in the game, with
// the totals and the best times at the top and one section for each time the player raced. The top always has the same size, so the script writes it over
// in one go and puts each new race at the end: the file never has to be written whole again, however long it gets.
//   - Before the countdown the race counts as started and its section is there already as "Interrupted" (the game may be closed or another save loaded
//     in the middle of it); when the race is over, the section is written again with everything. Nothing is written while the player races: the
//     Modloader looks at the folders of the mods again each time a file in them changes.
//   - The best times are of the track: when its mark (Route: points, laps, category) is not the one of the script, they start again.
//   - A top that is not as the script writes it (changed by hand, cut) is read as an INI for its totals, and the file is kept aside as <name>_old.ini.
//   - Without a folder the script can write in, the race goes on as always and nothing is saved (the best times still count until the game closes).
// The script looks for its own folder (the one with its .cs): modloader\SA Map Studio\<any>\races, modloader\<any>\races or cleo. It goes by what the folders
// hold and not by their names: the mod may be unpacked by hand, with any name, and the game gets each name as Windows gives it.
// Opcodes: 0A9A open (file, mode, handle), 0A9B close, 0A9C size, 0AD5 go to (handle, offset, 0 start / 2 end), 0AD7 read a line (handle, where, most),
// 0AD8 write a text, 0AD9 write a formatted text, 0AAB a file exists, 0AE6 to 0AE8 find the files of a folder, 0AF0 a number of an INI, 0B00 delete,
// 0B02 move, 0AC6 where a label is in the memory, 0AD3 / 0AD4 format / read a text.
import { int, flt, lv, ref, str } from './cleo.js';

const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, BMS = 27, SLOT = 25, K = 3, TS = 4, BEST = 6, MEM = 10, J = 11;
const X = 12, Y = 13, Z = 14, R = 15, NX = 16, NY = 17, NZ = 18, TY = 19, MM = 20, SS = 21, MS = 22;
const END = { end: true };
// How a race ended (Q_RES): the totals of each one come in this order in the file (see FIELDS)
export const RES_DONE = 0, RES_TIME = 1, RES_STALL = 2, RES_DIED = 3, RES_ARREST = 4, RES_CANCEL = 5;
const RESULTS = ['Finished', 'TimeOver', 'NoProgress', 'Died', 'Arrested', 'Cancelled'];
// The memory of the records, after the one of the race: whether the folder was found (0 not looked for yet, 1 yes, -1 no), whether this race can be
// written, where its section begins in the file, the way the player made (m), the highest speed (m/s), where the player was in the last frame, the best time
// and the best lap before this race (0 = none), the vehicle (model, -1 on foot), how it ended, place, racers, time (ms), prize money, whether it is a record
// (time, lap), then the date of Windows, the date as text, a name, the totals, the laps, the two paths, a line and the top of the file as read
const Q_DIR = 0, Q_USE = 4, Q_POS = 8, Q_DIST = 12, Q_TOP = 16, Q_PX = 20, Q_PY = 24, Q_PZ = 28, Q_PREV = 32, Q_PREVL = 36, Q_MODEL = 40, Q_RES = 44;
const Q_PLACE = 48, Q_RACERS = 52, Q_TIME = 56, Q_MONEY = 60, Q_REC = 64, Q_LREC = 68, Q_WIN = 72, Q_DATE = 88, Q_NAME = 112, Q_VALS = 180;
const PATH_MAX = 520, LINE = 512;
const JUMP = 60;           // farther than this in one frame (m): the player was put somewhere else, it is no way made
const NAME_BYTES = 64, NUM = 10;

export const raceName = (race, k) => String(race.name || '').trim() || `Race ${k + 1}`;

// What the records need to know of a race of the project (the k-th). Their words are always in English: the language of the editor may change
export function raceRecords(race, k, { file, points, rivals, prizes }) {
  const land = (race.category || 'land') === 'land', yes = (v) => (v ? 'yes' : 'no');
  return {
    file, id: race.uid, name: raceName(race, k),
    track: `${race.mode === 'circuit' && points > 2 ? `circuit, ${race.laps} laps` : 'sprint'}, ${points} points, ${race.category || 'land'}`,
    settings: [`RivalLevel=${rivals ? race.npcLevel : 0}`, `WantedStars=${race.wanted | 0}`, `Traffic=${race.traffic === 'none' ? 'none' : 'normal'}`,
      `GodMode=${yes(race.god)}`, `Nitro=${yes(race.nitro && land)}`],
    money: prizes.map(p => p?.money || 0),
    prizes: prizes.map(p => (p ? [p.money && `$${p.money}`, p.health && `health +${p.health}`, p.armour && `armour +${p.armour}`,
      p.weapon && `weapon ${p.weapon} (ammo ${Math.max(1, p.ammo | 0)})`].filter(Boolean).join(', ') : '')),
  };
}

// A mark of the track: the best times of one are worth nothing in another. → a number from 1 to 2^31 - 1
export function routeMark(pts, loop, laps, category) {
  const text = JSON.stringify([loop ? laps : 0, category, pts.map(p => [p.x, p.y, p.z, p.r].map(v => Math.round(v * 10)))]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h & 0x7fffffff) || 1;
}

// A text cut to `max` bytes of UTF-8 (never in the middle of a letter) and filled with spaces
function padded(text, max) {
  let s = String(text || '').replace(/[\x00-\x1f]+/g, ' ').trim();
  const enc = new TextEncoder();
  while (enc.encode(s).length > max) s = [...s].slice(0, -1).join('');
  return s + ' '.repeat(max - enc.encode(s).length);
}

// The top of the file: its lines, and where the value of each key is in it
function layout(st) {
  const lines = [], at = {}, off = [];
  let pos = 0;
  const enc = new TextEncoder();
  const add = (line) => { const bytes = enc.encode(line + '\r\n'); off.push([pos, bytes.length]); lines.push(bytes); pos += bytes.length; };
  const key = (name, value) => { at[name] = pos + name.length + 1; add(`${name}=${value}`); };
  const num = (name) => key(name, '0'.padEnd(NUM));
  const txt = (name, size) => key(name, '-'.padEnd(size));
  // (short lines: the script reads them one by one)
  add('; The records of a race of SA Map Studio, written by the game. Change this file only with the game closed.');
  add('; To start again, delete it. Times: milliseconds (the keys with Ms) and minutes:seconds.milliseconds.');
  add('; The totals count every race; the best and the average times, only the ones on this track.');
  add('[File]');
  key('Format', '1');
  key('Id', padded(st.id, 24));
  key('Name', padded(st.name, NAME_BYTES));
  key('Track', padded(st.track, 48));
  add('[Summary]');
  num('Route');
  num('Started');
  for (const r of RESULTS) num(r);
  num('Interrupted'); num('Wins'); num('Podiums'); num('BestPlace'); num('BestPlaceRacers');
  num('TrackFinished'); num('BestTimeMs'); txt('BestTime', 12); num('BestTimeRace'); txt('BestTimeDate', 20); txt('BestTimeVehicle', 24);
  num('BestLapMs'); txt('BestLap', 12); num('BestLapRace'); txt('BestLapDate', 20);
  num('AverageTimeMs'); txt('AverageTime', 12);
  num('RacingSeconds'); txt('RacingTime', 12);
  num('DistanceMeters'); num('TopSpeedKmh'); num('PrizeMoney');
  const bytes = new Uint8Array(pos + 1); // (the last one is the end of the text)
  lines.forEach((l, k) => bytes.set(l, off[k][0]));
  return { bytes, size: pos, off, at };
}
const FIELDS = ['Route', 'Started', ...RESULTS, 'Interrupted', 'Wins', 'Podiums', 'BestPlace', 'BestPlaceRacers', 'TrackFinished', 'BestTimeMs', 'BestTimeRace',
  'BestLapMs', 'BestLapRace', 'AverageTimeMs', 'RacingSeconds', 'DistanceMeters', 'TopSpeedKmh', 'PrizeMoney'];
const TEXTS = [['BestTimeDate', 20], ['BestTimeVehicle', 24], ['BestLapDate', 20]]; // the ones kept as they are in the file
const OF_TRACK = ['TrackFinished', 'BestTimeMs', 'BestTimeRace', 'BestLapMs', 'BestLapRace', 'AverageTimeMs'];
const val = (name) => Q_VALS + FIELDS.indexOf(name) * 4;
const words = (list) => { const b = new Uint8Array(list.length * 4), d = new DataView(b.buffer); list.forEach((v, k) => d.setInt32(k * 4, v, true)); return b; };

// The room the records take in the memory of the script
export const statsBytes = (laps) => Q_VALS + FIELDS.length * 4 + laps * 4 + 2 * PATH_MAX + LINE + 2048 + LINE;

// The records of one race. st: { file (name of its script, without .cs), id, name, track (its kind, in a few words), settings (the lines of each section
// that are always the same), money: [by place], prizes: [text by place] }, q: where their memory begins. The pieces are called in the script
// through load() and begin() (before the countdown), go() (at the go), move() (each frame of the race) and over() (when it ends)
export function raceStats(asm, { st, q, loop, laps, targets, route, ifc, rd, wr, split }) {
  // its labels are its own: 'rec_' goes before each one
  const own = (l) => 'rec_' + l;
  const a = {
    op: (code, ...args) => { asm.op(code, ...args.map(v => (v.ref ? ref(own(v.ref)) : v))); return a; },
    label: (l) => { asm.label(own(l)); return a; },
    jump: (l) => a.op(0x0002, ref(l)),
    raw: (bytes) => asm.raw(bytes),
  };
  const no = (l) => a.op(0x004D, ref(l));
  const top = layout(st);
  const LAPS = Q_VALS + FIELDS.length * 4, PATH = LAPS + laps * 4, PATH2 = PATH + PATH_MAX, TXT = PATH2 + PATH_MAX, BUF = TXT + LINE;
  if (BUF + top.size + LINE > statsBytes(laps)) throw new Error('race records');
  const adr = (off, v) => a.op(0x0A8E, lv(MEM), int(q + off), lv(v));
  const get = (off, v) => rd(MEM, q + off, v, T2);
  const set = (off, value) => wr(MEM, q + off, value, T2);
  const gosub = (name) => a.op(0x0050, ref(name));
  const ret = () => a.op(0x0051);
  const addTo = (name, value) => { get(val(name), T0); a.op(value.t === 3 ? 0x005A : 0x000A, lv(T0), value); set(val(name), lv(T0)); };
  // the text `src` (a variable with where it is) into the value of `name` of the top, filled with spaces
  const into = (name, size) => { a.op(0x0AC6, ref('stop'), lv(J)).op(0x000A, lv(J), int(top.at[name])).op(0x0006, lv(SS), int(size)); gosub('spad'); };

  return {
    load: () => gosub('sload'),
    begin: (racers) => { set(Q_RACERS, lv(racers)); gosub('sgo'); },
    go: () => {
      a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ));
      set(Q_PX, lv(NX)); set(Q_PY, lv(NY)); set(Q_PZ, lv(NZ));
    },
    move: () => gosub('smov'),
    // The race ended as `res` (one of RES_*): its section and the totals
    over: (res) => { set(Q_RES, int(res)); gosub('srec'); },
    // The lap that just ended (K targets passed, its time in T1)
    lap: (n) => {
      a.op(0x0A91, lv(K), int(n), lv(J)).op(0x000E, lv(J), int(1)).op(0x0A90, lv(J), int(4), lv(J)).op(0x0A8E, lv(J), lv(MEM), lv(J)).op(0x000A, lv(J), int(q + LAPS));
      a.op(0x0A8C, lv(J), int(4), lv(T1), int(0));
    },
    finish: () => { set(Q_PLACE, lv(NZ)); },
    prev: (v) => get(Q_PREV, v),
    prevLap: (v) => get(Q_PREVL, v),
    init: () => {
      for (const o of [Q_DIR, Q_USE, Q_PREV, Q_PREVL]) set(o, int(0));
      FIELDS.forEach((f) => set(val(f), int(f === 'Route' ? route : 0)));
    },

    code: () => {
      // --- each frame: the way made and the speed (T0 to T2, NX to TY are used)
      a.label('smov');
      a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ));
      get(Q_PX, T0); get(Q_PY, T1); get(Q_PZ, TY);
      a.op(0x050A, lv(NX), lv(NY), lv(NZ), lv(T0), lv(T1), lv(TY), lv(TY));
      set(Q_PX, lv(NX)); set(Q_PY, lv(NY)); set(Q_PZ, lv(NZ));
      ifc(0x0023, flt(JUMP), lv(TY)); no('sm1');
      get(Q_DIST, T0); a.op(0x005B, lv(T0), lv(TY)); set(Q_DIST, lv(T0));
      a.label('sm1');
      ifc(0x00DF, lv(PLAYER)); no('sm2');
      a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x02E3, lv(T0), lv(T1));
      a.jump('sm3');
      a.label('sm2').op(0x06AC, lv(PLAYER), lv(T1));
      a.label('sm3');
      get(Q_TOP, T0);
      ifc(0x0025, lv(T1), lv(T0)); no('sm4');
      set(Q_TOP, lv(T1));
      a.label('sm4'); ret();

      // --- the text at R into J, SS letters, with spaces after it (T0, T1 are used)
      a.label('spad');
      a.op(0x0006, lv(T1), int(0));
      a.label('sp1');
      ifc(0x0019, lv(SS), int(0)); no('sp9');
      ifc(0x0039, lv(T1), int(0)); no('sp2');
      a.op(0x0A8D, lv(R), int(1), int(0), lv(T0)).op(0x000A, lv(R), int(1));
      ifc(0x0039, lv(T0), int(0)); no('sp3');
      a.op(0x0006, lv(T1), int(1));
      a.label('sp2').op(0x0006, lv(T0), int(32));
      a.label('sp3');
      a.op(0x0A8C, lv(J), int(1), lv(T0), int(0)).op(0x000A, lv(J), int(1)).op(0x000E, lv(SS), int(1));
      a.jump('sp1');
      a.label('sp9'); ret();

      // --- looks for the folder of this script: Q_DIR, and the two paths
      const paths = (base, dir) => {
        for (const [off, ext] of [[PATH, '.ini'], [PATH2, '_old.ini']]) {
          adr(off, R);
          a.op(0x0AD3, lv(R), str(`${base}${dir ? '%s\\races\\' : ''}${st.file}${ext}`), ...(dir ? [lv(Z)] : []), END);
        }
        set(Q_DIR, int(1));
      };
      a.label('sfind');
      set(Q_DIR, int(-1));
      ['modloader\\SA Map Studio\\', 'modloader\\'].forEach((base, k) => {
        adr(TXT, Z); adr(PATH, R);
        a.op(0x00D6, int(0)).op(0x0AE6, str(base + '*'), lv(X), lv(Z)); no('sf2' + k);
        a.label('sf1' + k);
        a.op(0x0A8D, lv(Z), int(1), int(0), lv(T0));
        ifc(0x8039, lv(T0), int(46)); no('sf3' + k);                                                // (a folder with a '.' first is not a mod)
        a.op(0x0AD3, lv(R), str(`${base}%s\\races\\${st.file}.cs`), lv(Z), END);
        ifc(0x0AAB, lv(R)); no('sf3' + k);
        a.op(0x0AE8, lv(X));
        paths(base, true); ret();
        a.label('sf3' + k);
        ifc(0x0AE7, lv(X), lv(Z)); no('sf4' + k);
        a.jump('sf1' + k);
        a.label('sf4' + k).op(0x0AE8, lv(X));
        a.label('sf2' + k);
      });
      ifc(0x0AAB, str(`cleo\\${st.file}.cs`)); no('sf9');
      paths('cleo\\', false);
      a.label('sf9'); ret();

      // --- nothing raced yet (or not on this track: 'strk')
      const dash = (name, size) => { adr(TXT, R); a.op(0x0A8C, lv(R), int(4), int(0x2d), int(0)); into(name, size); };
      a.label('szero');
      for (const f of FIELDS) if (f !== 'Route') set(val(f), int(0));
      a.label('strk');
      for (const f of OF_TRACK) set(val(f), int(0));
      set(val('Route'), int(route));
      for (const [f, size] of TEXTS) dash(f, size);
      ret();

      // --- reads the top of the file, before the countdown
      a.label('sload');
      set(Q_USE, int(0));
      get(Q_DIR, T0);
      ifc(0x0039, lv(T0), int(0)); no('sl0');
      gosub('sfind');
      a.label('sl0');
      get(Q_DIR, T0);
      ifc(0x0039, lv(T0), int(1)); no('sl9');
      adr(PATH, Z);
      ifc(0x0AAB, lv(Z)); no('slnew');
      a.op(0x00D6, int(0)).op(0x0A9A, lv(Z), str('rb'), lv(X)); no('sl9');                        // it is there and cannot be read: left alone
      a.op(0x0A9C, lv(X), lv(NZ));
      ifc(0x0019, lv(NZ), int(0)); no('slempty');
      // each line has to be as long as the script makes it, and to begin with the same letters: the end of the line is where it should be (a 13; or
      // nothing, after a letter, as some versions of CLEO may leave the end out)
      adr(BUF, Y); a.op(0x0AC6, ref('stop'), lv(MM)).op(0x0AC6, ref('slin'), lv(MS)).op(0x0006, lv(TY), int(top.off.length));
      a.label('sl1');
      a.op(0x0A8D, lv(MS), int(4), int(0), lv(NX)).op(0x000A, lv(MS), int(4)).op(0x0A8D, lv(MS), int(4), int(0), lv(NY)).op(0x000A, lv(MS), int(4));
      a.op(0x0A8E, lv(Y), lv(NX), lv(R));
      a.op(0x0A8E, lv(R), lv(NY), lv(SS)).op(0x000E, lv(SS), int(4)).op(0x0A8C, lv(SS), int(4), int(0), int(0));
      ifc(0x0AD7, lv(X), lv(R), int(250)); no('slbad');
      a.op(0x0A8E, lv(MM), lv(NX), lv(T0)).op(0x0A8D, lv(T0), int(4), int(0), lv(T0)).op(0x0A8D, lv(R), int(4), int(0), lv(T1));
      ifc(0x003B, lv(T0), lv(T1)); no('slbad');
      a.op(0x000A, lv(SS), int(2)).op(0x0A8D, lv(SS), int(1), int(0), lv(T0));
      ifc(0x0039, lv(T0), int(13)); no('sle');
      a.jump('slok');
      a.label('sle');
      ifc(0x0039, lv(T0), int(0)); no('slbad');
      a.op(0x000E, lv(SS), int(1)).op(0x0A8D, lv(SS), int(1), int(0), lv(T0));
      ifc(0x0019, lv(T0), int(13)); no('slbad');
      a.label('slok');
      a.op(0x000E, lv(TY), int(1));
      ifc(0x0019, lv(TY), int(0)); no('sl2');
      a.jump('sl1');
      a.label('sl2');
      a.op(0x0A9B, lv(X));
      // the same race?
      adr(BUF + top.at.Id, R); a.op(0x0AC6, ref('stop'), lv(J)).op(0x000A, lv(J), int(top.at.Id));
      gosub('sid');
      ifc(0x0039, lv(SS), int(1)); no('slold');
      // the totals
      a.op(0x0AC6, ref('sint'), lv(MS)).op(0x0006, lv(TY), int(FIELDS.length)); adr(Q_VALS, J);
      a.label('sl3');
      a.op(0x0A8D, lv(MS), int(4), int(0), lv(R)).op(0x000A, lv(MS), int(4)).op(0x0A8E, lv(R), lv(Y), lv(R)).op(0x0006, lv(T1), int(0));
      a.op(0x00D6, int(0)).op(0x0AD4, lv(R), str('%d'), lv(T0), lv(T1), END); no('sl4');
      a.label('sl4');
      gosub('skeep');
      ifc(0x0019, lv(TY), int(0)); no('sl5');
      a.jump('sl3');
      a.label('sl5');
      for (const [f, size] of TEXTS) {
        adr(BUF + top.at[f], R); a.op(0x0AC6, ref('stop'), lv(J)).op(0x000A, lv(J), int(top.at[f]));
        for (let k = 0; k < size; k += 4) a.op(0x0A8D, lv(R), int(4), int(0), lv(T0)).op(0x0A8C, lv(J), int(4), lv(T0), int(0)).op(0x000A, lv(R), int(4)).op(0x000A, lv(J), int(4));
      }
      a.jump('sl8');

      // the top is not as it should be: the totals it still has (of this race), and the file goes aside
      a.label('slbad').op(0x0A9B, lv(X));
      gosub('szero');
      adr(BUF, R); a.op(0x0A8C, lv(R), int(4), int(0), int(0));
      a.op(0x00D6, int(0)).op(0x0AF4, lv(Z), str('File'), str('Id'), lv(R)); no('slold');
      // (the spaces after it are not read)
      a.op(0x0085, lv(J), lv(R)).op(0x000A, lv(J), int(LINE)).op(0x0006, lv(SS), int(24)); gosub('spad');
      adr(BUF + LINE, R); a.op(0x0AC6, ref('stop'), lv(J)).op(0x000A, lv(J), int(top.at.Id));
      gosub('sid');
      ifc(0x0039, lv(SS), int(1)); no('slold');
      adr(Q_VALS, J);
      for (const f of FIELDS) {
        a.op(0x0006, lv(T1), int(0)).op(0x0006, lv(TY), int(1));
        a.op(0x00D6, int(0)).op(0x0AF0, lv(Z), str('Summary'), str(f), lv(T1)); no('si' + f);
        a.label('si' + f);
        gosub('skeep');
      }
      for (const [f, size] of TEXTS) {
        adr(TXT, R);
        a.op(0x00D6, int(0)).op(0x0AF4, lv(Z), str('Summary'), str(f), lv(R)); no('sx' + f);
        into(f, size);
        a.label('sx' + f);
      }
      a.jump('slput');
      a.label('slold');
      gosub('szero');
      a.label('slput');
      adr(PATH2, R);
      ifc(0x0AAB, lv(R)); no('slp1');
      ifc(0x0B00, lv(R)); no('slp1');
      a.label('slp1');
      ifc(0x0B02, lv(Z), lv(R)); no('sl9');                                                        // it stays: nothing is written over it
      a.jump('sl8');
      a.label('slempty').op(0x0A9B, lv(X));
      a.label('slnew');
      gosub('szero');
      a.label('sl8');
      set(Q_USE, int(1));
      get(val('Route'), T0);
      ifc(0x0039, lv(T0), int(route)); no('slr');
      ret();
      a.label('slr');
      gosub('strk');
      a.label('sl9'); ret();

      // T1 (0 when it is below it) into the total at J; on to the next (TY: how many are left)
      a.label('skeep');
      ifc(0x0019, lv(T1), int(-1)); no('sk1');
      a.jump('sk2');
      a.label('sk1').op(0x0006, lv(T1), int(0));
      a.label('sk2');
      a.op(0x0A8C, lv(J), int(4), lv(T1), int(0)).op(0x000A, lv(J), int(4)).op(0x000E, lv(TY), int(1));
      ret();

      // SS = 1 when the 24 letters at R and at J are the same
      a.label('sid');
      for (let k = 0; k < 6; k++) {
        a.op(0x0A8D, lv(R), int(4), int(0), lv(T0)).op(0x0A8D, lv(J), int(4), int(0), lv(T1)).op(0x000A, lv(R), int(4)).op(0x000A, lv(J), int(4));
        ifc(0x003B, lv(T0), lv(T1)); no('sid0');
      }
      a.op(0x0006, lv(SS), int(1)); ret();
      a.label('sid0').op(0x0006, lv(SS), int(0)); ret();

      // --- the race begins
      a.label('sgo');
      for (const o of [Q_DIST, Q_TOP, Q_REC, Q_LREC, Q_MONEY]) set(o, int(0));
      set(Q_MODEL, int(-1));
      gosub('smod');
      get(val('BestTimeMs'), T0); set(Q_PREV, lv(T0));
      get(val('BestLapMs'), T0); set(Q_PREVL, lv(T0));
      addTo('Started', int(1)); addTo('Interrupted', int(1));
      // the date and the time of Windows
      adr(Q_WIN, R);
      a.op(0x0AA2, str('kernel32.dll'), lv(T0)).op(0x0AA4, str('GetLocalTime'), lv(T0), lv(T1));
      a.op(0x0AA7, lv(T1), int(1), int(0), lv(R), lv(T1), END).op(0x0AA3, lv(T0));
      [[X, 0], [Y, 2], [Z, 6], [NX, 8], [NY, 10], [NZ, 12]].forEach(([v, o]) => { a.op(0x0A8E, lv(R), int(o), lv(T0)).op(0x0A8D, lv(T0), int(2), int(0), lv(v)); });
      adr(Q_DATE, R);
      a.op(0x0AD3, lv(R), str('%04d-%02d-%02d %02d:%02d:%02d'), lv(X), lv(Y), lv(Z), lv(NX), lv(NY), lv(NZ), END);
      get(Q_USE, T0);
      ifc(0x0039, lv(T0), int(1)); no('sg9');
      gosub('sopen');
      get(Q_USE, T0);
      ifc(0x0039, lv(T0), int(1)); no('sg9');
      a.op(0x0A9C, lv(X), lv(T0)); set(Q_POS, lv(T0));
      ifc(0x0AD5, lv(X), int(0), int(2)); no('sg1');
      a.label('sg1');
      gosub('shead');
      a.op(0x0AD9, lv(X), str('Result=Interrupted\r\n'), END).op(0x0A9B, lv(X));
      a.label('sg9'); ret();

      // the section of this race begins (X: the file)
      a.label('shead');
      get(val('Started'), T0); adr(Q_DATE, R);
      a.op(0x0AD9, lv(X), str('\r\n[Race %d]\r\nDate=%s\r\n'), lv(T0), lv(R), END);
      ret();

      // opens the file (X), or makes it, and writes its top; Q_USE is 0 when it cannot
      a.label('sopen');
      gosub('stxt');
      adr(PATH, Z);
      a.op(0x00D6, int(0)).op(0x0A9A, lv(Z), str('r+b'), lv(X)); no('so1');
      a.jump('so2');
      a.label('so1');
      ifc(0x0AAB, lv(Z)); no('so3');                                                               // it is there, but cannot be written
      a.jump('so4');
      a.label('so3');
      a.op(0x00D6, int(0)).op(0x0A9A, lv(Z), str('w+b'), lv(X)); no('so4');
      a.label('so2');
      a.op(0x0AC6, ref('stop'), lv(R));
      ifc(0x0AD8, lv(X), lv(R)); no('so5');
      a.label('so5'); ret();
      a.label('so4'); set(Q_USE, int(0)); ret();

      // the vehicle the player is in (else the one before stays)
      a.label('smod');
      ifc(0x00DF, lv(PLAYER)); no('so9');
      a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0441, lv(T0), lv(T1)); set(Q_MODEL, lv(T1));
      a.label('so9'); ret();

      // the totals go into the top of the file
      a.label('stxt');
      a.op(0x0AC6, ref('stop'), lv(MM)).op(0x0AC6, ref('sint'), lv(MS)).op(0x0006, lv(TY), int(FIELDS.length)); adr(Q_VALS, J);
      a.label('st1');
      a.op(0x0A8D, lv(MS), int(4), int(0), lv(R)).op(0x0A8E, lv(R), lv(MM), lv(R)).op(0x0A8D, lv(J), int(4), int(0), lv(T0));
      a.op(0x0AD3, lv(R), str(`%-${NUM}d`), lv(T0), END);
      a.op(0x000A, lv(R), int(NUM)).op(0x0A8C, lv(R), int(1), int(13), int(0));                    // the end of the text it made was the end of the line
      a.op(0x000A, lv(MS), int(4)).op(0x000A, lv(J), int(4)).op(0x000E, lv(TY), int(1));
      ifc(0x0019, lv(TY), int(0)); no('st2');
      a.jump('st1');
      a.label('st2');
      for (const [from, to] of [['BestTimeMs', 'BestTime'], ['BestLapMs', 'BestLap'], ['AverageTimeMs', 'AverageTime']]) {
        get(val(from), T1); adr(TXT, R);
        ifc(0x0019, lv(T1), int(0)); no('sn' + to);
        split(T1, NX, NY, NZ);
        a.op(0x0AD3, lv(R), str('%02d:%02d.%03d'), lv(NX), lv(NY), lv(NZ), END);
        a.jump('sm' + to);
        a.label('sn' + to).op(0x0A8C, lv(R), int(4), int(0x2d), int(0));
        a.label('sm' + to);
        into(to, 12);
      }
      // hours, minutes and seconds of all the races
      get(val('RacingSeconds'), T0);
      a.op(0x0A91, lv(T0), int(3600), lv(NX)).op(0x0A90, lv(NX), int(3600), lv(T1)).op(0x0A8F, lv(T0), lv(T1), lv(T0));
      a.op(0x0A91, lv(T0), int(60), lv(NY)).op(0x0A90, lv(NY), int(60), lv(T1)).op(0x0A8F, lv(T0), lv(T1), lv(NZ));
      adr(TXT, R);
      a.op(0x0AD3, lv(R), str('%d:%02d:%02d'), lv(NX), lv(NY), lv(NZ), END);
      into('RacingTime', 12);
      ret();

      // --- the race is over (Q_RES; with Q_PLACE when it was finished): the totals, then its section again, whole
      a.label('srec');
      gosub('smod');
      get(Q_RES, T0);
      ifc(0x0039, lv(T0), int(RES_DONE)); no('sr1');
      rd(MEM, 20, T1, T2);                                                                        // H_RT: the time at the finish
      a.jump('sr2');
      a.label('sr1');
      set(Q_PLACE, int(0));
      a.op(0x0006, lv(T1), int(0));
      ifc(0x0019, lv(TS), int(0)); no('sr2');                                                     // (0: it ended before the go)
      a.op(0x01BD, lv(T1)).op(0x0A8F, lv(T1), lv(TS), lv(T1));
      a.label('sr2');
      set(Q_TIME, lv(T1));
      a.op(0x000A, lv(T1), int(500)).op(0x0016, lv(T1), int(1000));
      addTo('RacingSeconds', lv(T1));
      addTo('Interrupted', int(-1));
      get(Q_RES, J);
      a.op(0x0A90, lv(J), int(4), lv(J)).op(0x0A8E, lv(J), lv(MEM), lv(J)).op(0x000A, lv(J), int(q + val(RESULTS[0])));
      a.op(0x0A8D, lv(J), int(4), int(0), lv(T0)).op(0x000A, lv(T0), int(1)).op(0x0A8C, lv(J), int(4), lv(T0), int(0));
      get(Q_DIST, T1); a.op(0x0092, lv(T1), lv(T1)); addTo('DistanceMeters', lv(T1));
      get(Q_TOP, SLOT); a.op(0x0013, lv(SLOT), flt(3.6)).op(0x0092, lv(SLOT), lv(SLOT));              // SLOT: the highest speed, km/h
      get(val('TopSpeedKmh'), T0);
      ifc(0x001D, lv(SLOT), lv(T0)); no('sr3');
      set(val('TopSpeedKmh'), lv(SLOT));
      a.label('sr3');
      // the name of the vehicle
      get(Q_MODEL, T0); adr(Q_NAME, R);
      ifc(0x0019, lv(T0), int(0)); no('sr4');
      // (its key in the texts of the game, then the text: CLEO gives back where it is, or writes it there)
      adr(TXT, J); a.op(0x0ADB, lv(T0), lv(J)).op(0x0085, lv(SS), lv(R)).op(0x0ADE, lv(J), lv(SS));
      ifc(0x803B, lv(SS), lv(R)); no('sr5');
      a.op(0x0AD3, lv(R), str('%s'), lv(SS), END);
      a.jump('sr5');
      a.label('sr4').op(0x0AD3, lv(R), str('On foot'), END);
      a.label('sr5');

      get(Q_RES, T0);
      ifc(0x0039, lv(T0), int(RES_DONE)); no('sr8');
      get(Q_PLACE, NZ); get(Q_RACERS, NY);
      ifc(0x0019, lv(NY), int(1)); no('sra');
      ifc(0x0039, lv(NZ), int(1)); no('srb');
      addTo('Wins', int(1));
      a.label('srb');
      ifc(0x001B, int(4), lv(NZ)); no('src');
      addTo('Podiums', int(1));
      a.label('src');
      get(val('BestPlace'), T0);
      ifc(0x0039, lv(T0), int(0)); no('srd');
      a.jump('sre');
      a.label('srd');
      ifc(0x001D, lv(T0), lv(NZ)); no('sra');
      a.label('sre');
      set(val('BestPlace'), lv(NZ)); set(val('BestPlaceRacers'), lv(NY));
      a.label('sra');
      (st.money || []).forEach((m, k) => {
        if (!m) return;
        ifc(0x0039, lv(NZ), int(k + 1)); no('srm' + k);
        set(Q_MONEY, int(m)); addTo('PrizeMoney', int(m));
        a.label('srm' + k);
      });
      // the average (of this track): + (time - average) / races
      addTo('TrackFinished', int(1));
      get(val('AverageTimeMs'), T1); get(Q_TIME, NX);
      a.op(0x0A8F, lv(NX), lv(T1), lv(NY)).op(0x0A91, lv(NY), lv(T0), lv(NY)).op(0x005A, lv(T1), lv(NY));
      set(val('AverageTimeMs'), lv(T1));
      get(Q_PREV, T0);
      ifc(0x0039, lv(T0), int(0)); no('srf');
      a.jump('srg');
      a.label('srf');
      ifc(0x001D, lv(T0), lv(NX)); no('sr8');
      a.label('srg');
      set(Q_REC, int(1)); set(val('BestTimeMs'), lv(NX));
      get(val('Started'), T0); set(val('BestTimeRace'), lv(T0));
      adr(Q_DATE, R); into('BestTimeDate', 20);
      adr(Q_NAME, R); into('BestTimeVehicle', 24);
      a.label('sr8');
      if (loop) {
        // the best lap counts in a race that was not finished too
        ifc(0x0019, lv(BEST), int(0)); no('srl');
        get(Q_PREVL, T0);
        ifc(0x0039, lv(T0), int(0)); no('srh');
        a.jump('sri');
        a.label('srh');
        ifc(0x001D, lv(T0), lv(BEST)); no('srl');
        a.label('sri');
        set(Q_LREC, int(1)); set(val('BestLapMs'), lv(BEST));
        get(val('Started'), T0); set(val('BestLapRace'), lv(T0));
        adr(Q_DATE, R); into('BestLapDate', 20);
        a.label('srl');
      }

      get(Q_USE, T0);
      ifc(0x0039, lv(T0), int(1)); no('srz');
      gosub('sopen');
      get(Q_USE, T0);
      ifc(0x0039, lv(T0), int(1)); no('srz');
      // over the section made at the start (at the end, if the file got shorter meanwhile)
      get(Q_POS, T1); a.op(0x0A9C, lv(X), lv(T0));
      ifc(0x002D, lv(T0), lv(T1)); no('srs');
      a.jump('srt');
      a.label('srs').op(0x0085, lv(T1), lv(T0));
      a.label('srt');
      ifc(0x0AD5, lv(X), lv(T1), int(0)); no('sru');
      a.label('sru');
      gosub('shead');
      const w = (f, ...args) => a.op(0x0AD9, lv(X), str(f), ...args, END);
      const time = (key, v) => { split(v, NX, NY, NZ); w(`${key}Ms=%d\r\n${key}=%02d:%02d.%03d\r\n`, lv(v), lv(NX), lv(NY), lv(NZ)); };
      const yes = (key, from, tag) => {
        get(from, T0);
        ifc(0x0039, lv(T0), int(1)); no('sy' + tag);
        w(key + '=yes\r\n'); a.jump('sz' + tag);
        a.label('sy' + tag); w(key + '=no\r\n');
        a.label('sz' + tag);
      };
      get(Q_RES, J);
      RESULTS.forEach((r, k) => { ifc(0x0039, lv(J), int(k)); no('srq' + k); w(`Result=${r}\r\n`); a.label('srq' + k); });
      get(Q_PLACE, T0); get(Q_RACERS, T1);
      ifc(0x0019, lv(T0), int(0)); no('srv');
      w('Place=%d\r\n', lv(T0));
      a.label('srv');
      w('Racers=%d\r\n', lv(T1));
      get(Q_TIME, T1); time('Time', T1);
      yes('Record', Q_REC, 'r');
      if (loop) {
        // every lap the player finished
        a.op(0x0A91, lv(K), int(targets / laps), lv(TY)).op(0x0006, lv(SS), int(0)); adr(LAPS, J);
        w('Laps=%d/%d\r\n', lv(TY), int(laps));
        a.label('sv1');
        ifc(0x001D, lv(TY), lv(SS)); no('sv2');
        a.op(0x000A, lv(SS), int(1)).op(0x0A8D, lv(J), int(4), int(0), lv(T1)).op(0x000A, lv(J), int(4));
        split(T1, NX, NY, NZ);
        w('Lap%d=%02d:%02d.%03d\r\nLap%dMs=%d\r\n', lv(SS), lv(NX), lv(NY), lv(NZ), lv(SS), lv(T1));
        a.jump('sv1');
        a.label('sv2');
        ifc(0x0019, lv(BEST), int(0)); no('sv3');
        a.op(0x0085, lv(T1), lv(BEST)); time('BestLap', T1);
        yes('LapRecord', Q_LREC, 'l');
        a.label('sv3');
      }
      w('Points=%d/%d\r\n', lv(K), int(targets));
      get(Q_MODEL, T0); adr(Q_NAME, R);
      w('VehicleModel=%d\r\nVehicle=%s\r\n', lv(T0), lv(R));
      // the average speed: the way / the time
      get(Q_DIST, T0); get(Q_TIME, T1);
      a.op(0x0092, lv(NX), lv(T0)).op(0x0006, lv(NY), int(0));
      ifc(0x0019, lv(T1), int(0)); no('srx');
      a.op(0x0093, lv(T1), lv(T1)).op(0x0013, lv(T0), flt(3600)).op(0x0073, lv(T0), lv(T1)).op(0x0092, lv(NY), lv(T0));
      a.label('srx');
      w('DistanceMeters=%d\r\nAverageSpeedKmh=%d\r\nTopSpeedKmh=%d\r\n', lv(NX), lv(NY), lv(SLOT));
      st.settings.forEach((line) => w(line.replace(/%/g, '') + '\r\n'));
      get(Q_PLACE, T0); get(Q_MONEY, T1);
      w('PrizeMoney=%d\r\n', lv(T1));
      (st.prizes || []).forEach((p, k) => {
        if (!p) return;
        ifc(0x0039, lv(T0), int(k + 1)); no('srp' + k);
        w(`Prize=${p.replace(/%/g, '')}\r\n`);
        a.label('srp' + k);
      });
      w(`Route=${route}\r\n`);
      a.op(0x0A9B, lv(X));
      a.label('srz'); ret();

      // --- the top of the file, where its numbers are and its lines (where each begins and how long it is)
      a.label('stop').raw(top.bytes);
      a.label('sint').raw(words(FIELDS.map(f => top.at[f])));
      a.label('slin').raw(words(top.off.flat()));
    },
  };
}
