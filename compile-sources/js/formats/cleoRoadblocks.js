// SPDX-License-Identifier: MPL-2.0
// The road blocks of the police (Singleplayer). The game reads their list from data/paths/roadblox.dat, and the mod brings its own. In the most
// used gta_sa.exe 1.0 US (the one without the disc, with parts of the code moved to another place) the Modloader does not find the instruction that
// opens that file and the game reads its own: seen in the memory of the game. So this script writes the list where the game keeps it, every time a
// game starts, and ends. With another version of the game it does nothing (the file is enough there, or nothing can be done).
import { Asm, int, lv, ref, scriptStart } from './cleo.js';

const VERSION_AT = 0x82457C, VERSION_US = 0x94BF;
const COUNT_AT = 0xA43580, LIST_AT = 0xA435A0;        // how many, and where each one is: area and number of the point

// bytes: the file (the number of road blocks and the list)
export function roadblockScript(bytes) {
  const a = new Asm(), FROM = 0, TO = 1, N = 2, V = 3;
  const count = Math.ceil((bytes.length - 4) / 4);
  scriptStart(a);
  a.op(0x0A8D, int(VERSION_AT), int(4), int(0), lv(V)).op(0x00D6, int(0)).op(0x0039, lv(V), int(VERSION_US)).op(0x004D, ref('end'));
  a.op(0x0AC6, ref('list'), lv(FROM));
  a.op(0x0A8D, lv(FROM), int(4), int(0), lv(V)).op(0x0A8C, int(COUNT_AT), int(4), lv(V), int(0)).op(0x000A, lv(FROM), int(4));
  a.op(0x0006, lv(TO), int(LIST_AT)).op(0x0006, lv(N), int(count));
  a.label('copy');
  a.op(0x0A8D, lv(FROM), int(4), int(0), lv(V)).op(0x0A8C, lv(TO), int(4), lv(V), int(0));
  a.op(0x000A, lv(FROM), int(4)).op(0x000A, lv(TO), int(4)).op(0x000E, lv(N), int(1));
  a.op(0x00D6, int(0)).op(0x8019, lv(N), int(0)).op(0x004D, ref('copy'));
  a.label('end').op(0x004E);
  a.label('list').raw(bytes);
  return a.build();
}
