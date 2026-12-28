// SPDX-License-Identifier: MPL-2.0
// The small tilts of the objects of the map (Singleplayer). When the game loads a piece of a map file whose tilt is small (each of the first two numbers of its
// rotation up to 0.05: about 5.7 degrees) it keeps only the way it faces: a wall made for a gentle slope stands straight in the game. So the mod brings
// this script: when a game starts, it finds those objects where the game put them and gives each one its rotation, as the game itself does with the ones that lean more.
import { Asm, int, flt, lv, ref, scriptStart } from './cleo.js';

const SMALL = 0.05;                                   // 0x858C28
export const smallTilt = (q) => (q.x !== 0 || q.y !== 0) && Math.abs(q.x) <= SMALL && Math.abs(q.y) <= SMALL && 2 * Math.hypot(q.x, q.y) > 0.0005;

// How the game puts a piece of its own files: without the small tilt, and facing by qw alone. it: { qx, qy, qz, qw }, as the file has it
export function asGamePuts(it) {
  if (!(it.qx || it.qy) || Math.abs(it.qx) > SMALL || Math.abs(it.qy) > SMALL || (it.interior & 0x200 && it.qx && it.qy)) return it;
  const w = Math.max(-1, Math.min(1, it.qw));
  return { ...it, qx: 0, qy: 0, qz: Math.sqrt(1 - w * w) * (it.qz < 0 ? -1 : 1), qw: w };
}

const FIND = 0x564C70;                                // CWorld::FindObjectsOfType(model, &point, radius, 2d, &count, max, list, buildings, vehicles, peds, objects, dummies)
const REMOVE = 0x563280, ADD = 0x563220;              // CWorld::Remove and Add: the second also moves what is drawn
const OWN_MATRIX = 0x54F4C0, TURN = 0x59BBF0;         // CPlaceable::AllocateStaticMatrix, CMatrix::SetRotate(quaternion)
const FREE = 0xB74428, NONE = 0xB7442C;               // the matrices nobody uses (the game has 900): the first one, and what is there when there is none
const DUMMY = 0x174;                                  // of an object: what it was before the player came near
const MAX = 64, ROW = 32;                             // things of one model looked at around a place; bytes of an object in the list
const MEM = 0, AT = 1, LEFT = 2, N = 3, P = 4, E = 5, T = 6, V = 7, COUNT = 8, LIST = 9, MODEL = 10, M = 11, WIDE = 12, K = 13, D = 14;

// items: { model, x, y, z, q: its rotation }
export function tiltsScript(items) {
  const data = new Uint8Array(items.length * ROW), dv = new DataView(data.buffer);
  items.forEach((o, i) => { [o.x, o.y, o.z, o.q.x, o.q.y, o.q.z, o.q.w].forEach((n, k) => dv.setFloat32(i * ROW + k * 4, n, true)); dv.setInt32(i * ROW + 28, o.model, true); });
  const a = new Asm(), read = (from, off, to, size = 4) => { a.op(0x0A8E, lv(from), int(off), lv(V)); a.op(0x0A8D, lv(V), int(size), int(0), lv(to)); };
  const when = (code, x, y, no) => a.op(0x00D6, int(0)).op(code, x, y).op(0x004D, ref(no));
  const add = (v, n) => a.op(0x000A, lv(v), int(n));

  scriptStart(a);
  a.op(0x0A8D, int(TURN), int(4), int(0), lv(T));
  when(0x0039, lv(T), int(0x8B20EC83), 'end');                                                      // another game version
  a.op(0x0AC8, int(4 + MAX * 4), lv(MEM)).op(0x0A8E, lv(MEM), int(4), lv(LIST));
  a.op(0x0AC6, ref('data'), lv(AT)).op(0x0006, lv(LEFT), int(items.length));
  a.label('next');
  when(0x0019, lv(LEFT), int(0), 'end');
  read(AT, 28, MODEL);
  a.op(0x0007, lv(WIDE), flt(0.3)).op(0x0050, ref('find'));
  // (the game keeps a thing in the squares its box is in: one that is drawn away from its middle is looked for further)
  when(0x0039, lv(COUNT), int(0), 'done');
  a.op(0x0007, lv(WIDE), flt(120)).op(0x0050, ref('find'));
  a.label('done');
  add(AT, ROW);
  a.op(0x000E, lv(LEFT), int(1));
  a.jump('next');
  a.label('end').op(0x004E);

  // The things of the model up to WIDE m from the place; the ones at the place itself get its rotation
  a.label('find');
  a.op(0x0A8C, lv(MEM), int(4), int(0), int(0));
  a.op(0x0AA5, int(FIND), int(12), int(12), int(1), int(1), int(0), int(0), int(1), lv(LIST), int(MAX), lv(MEM), int(0), lv(WIDE), lv(AT), lv(MODEL), { end: true });
  a.op(0x0A8D, lv(MEM), int(2), int(0), lv(COUNT)).op(0x0085, lv(N), lv(COUNT)).op(0x0085, lv(P), lv(LIST));
  a.label('each');
  when(0x0019, lv(N), int(0), 'back');
  a.op(0x000E, lv(N), int(1)).op(0x0A8D, lv(P), int(4), int(0), lv(E));
  add(P, 4);
  read(E, 0x14, M);
  a.op(0x0A8E, lv(E), int(4), lv(K));
  when(0x0039, lv(M), int(0), 'moved');
  a.jump('near');
  a.label('moved').op(0x0A8E, lv(M), int(0x30), lv(K));
  a.label('near');
  for (let k = 0; k < 3; k++) {
    read(K, k * 4, T); read(AT, k * 4, D);
    a.op(0x0063, lv(T), lv(D)).op(0x0097, lv(T));
    when(0x8021, lv(T), flt(0.3), 'each');
  }
  read(E, 0x36, T, 1);
  a.op(0x0B10, lv(T), int(7), lv(T));
  a.op(0x0006, lv(D), int(0));
  when(0x0039, lv(T), int(4), 'fixed');
  read(E, 0x13C, T, 1);
  when(0x8039, lv(T), int(2), 'each');                                                              // an object of a script: not of the map
  read(E, DUMMY, D);
  a.label('fixed');
  a.op(0x0AA5, int(REMOVE), int(1), int(1), lv(E), { end: true });
  a.op(0x0050, ref('turn'));
  a.op(0x0AA5, int(ADD), int(1), int(1), lv(E), { end: true });
  when(0x8039, lv(D), int(0), 'each');
  a.op(0x0085, lv(E), lv(D)).op(0x0050, ref('turn'));
  a.jump('each');
  a.label('back').op(0x0051);

  // Gives the rotation to the thing E
  a.label('turn');
  read(E, 0x14, M);
  when(0x0039, lv(M), int(0), 'has');
  a.op(0x0A8D, int(FREE), int(4), int(0), lv(T));
  when(0x8039, lv(T), int(NONE), 'turned');
  a.op(0x0AA6, int(OWN_MATRIX), lv(E), int(0), int(0), { end: true });
  read(E, 0x14, M);
  a.label('has');
  a.op(0x0A8E, lv(AT), int(12), lv(K));
  a.op(0x0AA6, int(TURN), lv(M), int(1), int(0), lv(K), { end: true });
  for (let k = 0; k < 3; k++) { read(AT, k * 4, T); a.op(0x0A8E, lv(M), int(0x30 + k * 4), lv(V)).op(0x0A8C, lv(V), int(4), lv(T), int(0)); }
  a.label('turned').op(0x0051);
  a.label('data').raw(data);
  return a.build();
}
