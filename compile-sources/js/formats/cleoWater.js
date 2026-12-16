// SPDX-License-Identifier: MPL-2.0
// The water the game has no room for (Singleplayer). The tables of the water of gta_sa.exe 1.0 US have exactly the size of the original
// data/water.dat (1021 corners, 301 rectangles, 6 triangles), so a map with more water brings this script: when the game starts it makes bigger
// tables, copies what the file filled, puts the pieces of the mod with it, makes every instruction of the game that reads the old tables read the
// new ones and calls the game's own function that sorts the pieces by the squares of the map. It runs once for each time the game is open: the
// tables live until it is closed, so a new game or a saved one finds them done. With another program that already moved the tables it does nothing.
import { Asm, int, lv, ref, str, scriptStart } from './cleo.js';
import { LIMITS } from '../editor/waterModel.js';

// The tables: where they are in the game, the size of an entry, and the places in the code that hold an address inside them (the first one and
// the distance from each to the next), found by looking for every such address in the executable
const TABLES = {
  vertices: { at: 0xC22910, size: 20, code: 0x6E5863, gaps: [84,142,74,423,56,7,6,72,52,30,48,100,10,8,12,12,28,14,9,7,13,22,14,9,7,13,40,11,8,13,11,29,14,9,7,11,23,14,9,7,11,111,52,37,10,126,7,57,12,14,6,12,28,14,11,7,13,22,14,11,7,13,50,12,10,6,10,28,14,9,7,13,22,14,9,7,13,811,32,24,33,260,36,28,37,5458,33,32,26,91,7,27,27,362,16,9,7,25,9,7,25,7,443,13,34,21,27,13,18,37,25,37,31,11,28,11,7393,52,42,52,72,23,33,19,29,19,29,19,19,56,11,51,15,51,15,96,7,84,7,67,7,49,7,23076,34,7,22,34,7,14,34,7,251,50,9,37,9,37,12,7] },
  quads: { at: 0xC21C90, size: 10, code: 0x6E5849, gaps: [16,49,239,12,43,2584,355,5725,1506,7,7,7,6,20,20,8,22,1130,212,5908,24242] },
  triangles: { at: 0xC22854, size: 8, code: 0x6E589D, gaps: [16,49,81,12,43,8926,32,27,512,12,8,7,14,21,9,20,1945,113,29935,15,8,61,124] },
  list: { at: 0xC215F8, size: 2, code: 0x6E57AA, gaps: [8,22,22,10,266,2709,8,8970,8] },
};
const COUNT = { triangles: 0xC22884, quads: 0xC22888, vertices: 0xC2288C, list: 0xC215F0 };
const HEADS = 0xC21B70, HEADS_SIZE = 288;             // the 12 x 12 squares of 500 m: what is in each one
const SORT = 0x6E7B30;                                // puts each piece in the squares it is in
const SEEN_OFF = 2, SHALLOW = 4;                      // the flags of a piece in the tables

const MEM = 0, FROM = 1, TO = 2, N = 3, V = 4, NQ = 5, NT = 6, K = 7, AT = 8, DELTA = 9, LIB = 10, FN = 11;

// first: pieces over another water (the game takes the first one it finds, so they go before the game's own); rest: the others. Both as
// resolveWater gives them (editor/waterModel.js). list: how many entries the table of the squares needs
export function waterScript({ first, rest, list }) {
  const points = new Map(), corners = [];
  const point = (c) => {
    const k = [c.x, c.y, c.z, c.big, c.small, c.fx, c.fy].join();
    if (!points.has(k)) { points.set(k, LIMITS.vertices + corners.length); corners.push(c); }
    return points.get(k);
  };
  const flags = (p) => (p.visible ? 0 : SEEN_OFF) | (p.shallow ? SHALLOW : 0);
  const table = (pieces) => {
    const n = pieces[0]?.v.length === 3 ? 3 : 4, b = new Uint8Array(pieces.length * (n + 1) * 2), d = new DataView(b.buffer);
    pieces.forEach((p, i) => { p.v.forEach((c, k) => d.setInt16((i * (n + 1) + k) * 2, point(c), true)); d.setUint16((i * (n + 1) + n) * 2, flags(p), true); });
    return b;
  };
  const of = (l, n) => l.filter(p => p.v.length === n);
  const data = { q1: table(of(first, 4)), q2: table(of(rest, 4)), t1: table(of(first, 3)), t2: table(of(rest, 3)) };
  data.v = new Uint8Array(corners.length * 20);
  const dv = new DataView(data.v.buffer);
  corners.forEach((c, i) => {
    const o = i * 20, f = (n) => Math.max(-127, Math.min(127, Math.round(n * 64)));
    dv.setInt16(o, c.x, true); dv.setInt16(o + 2, c.y, true);
    dv.setFloat32(o + 4, c.z, true); dv.setFloat32(o + 8, c.big, true); dv.setFloat32(o + 12, c.small, true);
    dv.setInt8(o + 16, f(c.fx)); dv.setInt8(o + 17, f(c.fy));
  });
  const nq1 = data.q1.length / 10, nt1 = data.t1.length / 8, nq = LIMITS.quads + (data.q1.length + data.q2.length) / 10, nt = LIMITS.triangles + (data.t1.length + data.t2.length) / 8;
  const nv = LIMITS.vertices + corners.length, up = (n) => (n + 19) & ~15;
  const place = { vertices: 0 };
  place.quads = up(nv * 20); place.triangles = place.quads + up(nq * 10); place.list = place.triangles + up(nt * 8);
  const total = place.list + up((list + 16) * 2);

  const a = new Asm(), v = (x) => (typeof x === 'number' ? int(x) : x);
  const read = (from, to) => a.op(0x0A8D, v(from), int(4), int(0), lv(to));
  const write = (to, val, guard = 0) => a.op(0x0A8C, v(to), int(4), v(val), int(guard));
  const add = (x, y, to) => a.op(0x0A8E, v(x), v(y), lv(to));
  let labels = 0;
  const stopIf = (code, ...args) => { const k = 'ok' + labels++; a.op(0x00D6, int(0)).op(code, ...args).op(0x004D, ref(k)).jump('end').label(k); };
  // Copies n bytes, four at a time, from FROM to TO
  const copy = (n) => {
    if (!n) return;
    const k = 'copy' + labels++;
    a.op(0x0006, lv(N), int(Math.ceil(n / 4)));
    a.label(k);
    read(lv(FROM), V); write(lv(TO), lv(V));
    a.op(0x000A, lv(FROM), int(4)).op(0x000A, lv(TO), int(4)).op(0x000E, lv(N), int(1));
    a.op(0x00D6, int(0)).op(0x8019, lv(N), int(0)).op(0x004D, ref(k));
  };
  const fromData = (name) => a.op(0x0AC6, ref(name), lv(FROM));

  scriptStart(a);
  read(TABLES.vertices.code, V);
  stopIf(0x8039, lv(V), int(0xC22914));                                 // another game version, or the tables were already moved
  read(COUNT.quads, NQ); read(COUNT.triangles, NT); read(COUNT.vertices, V);
  stopIf(0x0019, lv(NQ), int(LIMITS.quads)); stopIf(0x0019, lv(NT), int(LIMITS.triangles)); stopIf(0x0019, lv(V), int(LIMITS.vertices));
  a.op(0x0AA2, str('kernel32.dll'), lv(LIB)).op(0x0AA4, str('VirtualAlloc'), lv(LIB), lv(FN));
  a.op(0x0AA7, lv(FN), int(4), int(0), int(4), int(0x3000), int(total), int(0), lv(MEM), { end: true });   // (the arguments go from the last one to the first; the memory comes zeroed)
  a.op(0x0AA3, lv(LIB));
  stopIf(0x0039, lv(MEM), int(0));
  // the corners: the game's, then the ones of the mod
  a.op(0x0006, lv(FROM), int(TABLES.vertices.at)); add(lv(MEM), place.vertices, TO); copy(LIMITS.vertices * 20);
  fromData('v'); copy(data.v.length);
  // the pieces: the first ones of the mod, the game's, the rest of the mod (a copy may write up to 2 bytes too many: the next one writes over them)
  for (const [t, one, two, count] of [['quads', 'q1', 'q2', NQ], ['triangles', 't1', 't2', NT]]) {
    const { at, size } = TABLES[t], n1 = data[one].length;
    if (n1) { fromData(one); add(lv(MEM), place[t], TO); copy(n1); }
    a.op(0x0006, lv(FROM), int(at)); add(lv(MEM), place[t] + n1, TO); copy(LIMITS[t] * size);
    if (data[two].length) {
      a.op(0x0A90, lv(count), int(size), lv(TO)); add(lv(TO), lv(MEM), TO); add(lv(TO), place[t] + n1, TO);
      fromData(two); copy(data[two].length);
    }
    add(lv(count), (n1 + data[two].length) / size, count);
    write(COUNT[t], lv(count));
  }
  write(COUNT.vertices, nv);
  // the instructions of the game: the address in each one moves as much as its table did
  for (const [t, { at, code, gaps }] of Object.entries(TABLES)) {
    add(lv(MEM), (place[t] - at) | 0, DELTA);
    a.op(0x0AC6, ref('g' + t), lv(K)).op(0x0006, lv(AT), int(code)).op(0x0006, lv(N), int(gaps.length + 1));
    a.label('p' + t);
    read(lv(AT), V); add(lv(V), lv(DELTA), V); write(lv(AT), lv(V), 1);
    a.op(0x0A8D, lv(K), int(2), int(0), lv(V)); add(lv(AT), lv(V), AT);
    a.op(0x000A, lv(K), int(2)).op(0x000E, lv(N), int(1));
    a.op(0x00D6, int(0)).op(0x8019, lv(N), int(0)).op(0x004D, ref('p' + t));
  }
  // the squares of the map, from nothing
  write(COUNT.list, 0);
  a.op(0x0006, lv(TO), int(HEADS)).op(0x0006, lv(N), int(HEADS_SIZE / 4));
  a.label('heads');
  write(lv(TO), 0);
  a.op(0x000A, lv(TO), int(4)).op(0x000E, lv(N), int(1));
  a.op(0x00D6, int(0)).op(0x8019, lv(N), int(0)).op(0x004D, ref('heads'));
  a.op(0x0AA5, int(SORT), int(0), int(0), { end: true });
  a.label('end').op(0x004E);
  for (const [t, { gaps }] of Object.entries(TABLES)) a.label('g' + t).raw(new Uint8Array(new Uint16Array([...gaps, 0]).buffer));
  for (const [k, b] of Object.entries(data)) if (b.length) a.label(k).raw(b);
  return a.build();
}
