// SPDX-License-Identifier: MPL-2.0
// The script of the game zones of a mod (Singleplayer): the names of zones in the language the game is in, and the population of zones (kind,
// drug dealers, gangs). The game reads the zones themselves from its files (the mod's info.zon, IPLs...), but their names come from its text
// table (.gxt) and their population from its main script, which a mod must not replace: this script puts them in each time a game is started
// or loaded (CLEO starts it again then).
//   - Names: CLEO's own texts (0ADF), which the game finds before the ones of its .gxt. The language is told by the first letters of a text of the
//     game's menu (CText::Get), which are different in each of its languages; a language the mod has no text for takes the English one.
//   - Population: the commands of the main script itself (0767, 076A, 076C), after it gave the zones their values at the start of a game. A gang
//     strength changes only where it is still the one the game starts with: the territories the player won or lost in the gang wars (and that a
//     saved game keeps) stay as they are. A saved game keeps all of these values, so just before a save (CLEO+ runs 'sv' then) the ones of the mod
//     go back to the game's, and they come again right after: the saved games have nothing of the mod.
// After the end of the code the script keeps, as data the game never runs, the changes of the project it came from: importing the mod brings them
// back (editor/importers.js).
import { Asm, int, lv, ref, str, gstr, scriptStart } from './cleo.js';
import { gameLetters, GAME_LANGS, LANG_PROBE } from './gameZones.js';

const TEXT_GET = 0x6A0050, THE_TEXT = 0xC1B340;     // CText::Get(const char *key) and the text table of the game
const OPENING = 'intro';                            // the name of the script of that mission (0AAA: it is there only while it runs)
export const ZONES_MARK = 'SAMSP-ZONES:';           // what comes before the changes kept at the end of the script

// The 4 first bytes of a text as the game has them, as one whole number (little-endian)
const probeInt = (s) => { let v = 0; for (let i = 3; i >= 0; i--) v = (v * 256) + ((s.charCodeAt(i) || 0) & 0xFF); return v | 0; };

// texts: { KEY: { en, fr, de, it, es } } (the project's), probe: { en: 'Star', ... } (the first letters of the menu text in each language, from
// the game's .gxt), pop: [{ label, type?, wasType, dealer?, gangs: [[gang, strength, start]] }] (wasType, start: the values the game starts
// with; only its main script sets the kind, at the start), keep: the changes of the project to keep at the end (JSON)
// known(key): whether the game has a name of its own for it (it then stays in the languages the project says nothing about)
export function zonesScript({ texts = {}, probe = {}, pop = [], keep = null, known = () => false }) {
  const a = new Asm();
  scriptStart(a);
  a.label('zw').op(0x0001, int(250)).op(0x00D6, int(0)).op(0x0256, int(0)).op(0x004D, ref('zw'));
  const keys = Object.keys(texts);
  if (keys.length) {
    // the language of the game
    const langs = GAME_LANGS.filter(l => l.key !== 'en' && probe[l.key] && keys.some(k => texts[k][l.key]) && probeInt(probe[l.key]) !== probeInt(probe.en || ''));
    if (langs.length) {
      a.op(0x0AA8, int(TEXT_GET), int(THE_TEXT), int(1), int(0), str(LANG_PROBE), lv(2), { end: true });
      a.op(0x00D6, int(0)).op(0x0039, lv(2), int(0)).op(0x004D, ref('tx_read')).jump('tx_en');
      a.label('tx_read').op(0x0A8D, lv(2), int(4), int(0), lv(3));
      for (const l of langs) a.op(0x00D6, int(0)).op(0x0039, lv(3), int(probeInt(probe[l.key]))).op(0x004D, ref('tx_no_' + l.key)).jump('tx_' + l.key).label('tx_no_' + l.key);
    }
    for (const l of [{ key: 'en' }, ...langs]) {
      a.label('tx_' + l.key);
      for (const k of keys) {
        const s = texts[k][l.key] || texts[k].en || (known(k) ? '' : Object.values(texts[k])[0]);
        if (s) a.op(0x0ADF, str(k), gstr(gameLetters(s).slice(0, 200)));
      }
      a.jump('tx_done');
    }
    a.label('tx_done');
  }
  if (pop.length) {
    // after the main script set the zones (at once, then twice more for a game that starts slower), and once more when the opening mission of a
    // new game ends: it gives Ganton its gangs only after its scenes, minutes later for who watches them. After that it only waits for a save.
    // SECS: seconds since the start; AGAIN: 1 = put them in at the next turn; LAST: 1 when the opening mission is over (or was never on)
    const SECS = 6, AGAIN = 7, LAST = 8;
    const gangs = pop.flatMap(z => (z.gangs || []).map(([g, v, start]) => ({ label: z.label, g, v, start })));
    const deals = pop.filter(z => Number.isInteger(z.dealer));
    // what the script keeps (2 bytes each): of a gang, 1 while its strength is the mod's; of the dealers, 1 + the strength they had before the mod's
    // (the game changes it as the player plays), 0 while it is not the mod's
    const mark = (k) => a.op(0x0AC6, ref('zf'), lv(5)).op(0x000A, lv(5), int(2 * k));
    for (const v of [SECS, AGAIN, LAST]) a.op(0x0006, lv(v), int(0));
    a.op(0x0ED1, int(1), ref('sv'), lv(9));
    a.label('zl').op(0x0001, int(1000)).op(0x000A, lv(SECS), int(1));
    a.op(0x00D6, int(23)).op(0x0039, lv(AGAIN), int(1)).op(0x0039, lv(SECS), int(1)).op(0x0039, lv(SECS), int(15)).op(0x0039, lv(SECS), int(60)).op(0x004D, ref('zn'));
    a.op(0x0006, lv(AGAIN), int(0)).op(0x0050, ref('za'));
    a.label('zn');
    a.op(0x00D6, int(1)).op(0x0039, lv(LAST), int(0)).op(0x0019, lv(SECS), int(60)).op(0x004D, ref('zl'));
    a.op(0x0AAA, str(OPENING), lv(5)).op(0x00D6, int(0)).op(0x0039, lv(5), int(0)).op(0x004D, ref('zl'));
    a.op(0x0006, lv(LAST), int(1)).op(0x0006, lv(AGAIN), int(1)).jump('zl');

    a.label('za');
    for (const z of pop) if (Number.isInteger(z.type)) a.op(0x0767, str(z.label), int(z.type));
    deals.forEach((z, k) => {
      a.op(0x076B, str(z.label), lv(4));
      a.op(0x00D6, int(0)).op(0x8039, lv(4), int(z.dealer)).op(0x004D, ref('pd' + k));
      a.op(0x000A, lv(4), int(1));
      mark(gangs.length + k).op(0x0A8C, lv(5), int(2), lv(4), int(0));
      a.op(0x076A, str(z.label), int(z.dealer));
      a.label('pd' + k);
    });
    gangs.forEach((e, k) => {
      a.op(0x076D, str(e.label), int(e.g), lv(4));
      a.op(0x00D6, int(0)).op(0x0039, lv(4), int(e.start)).op(0x004D, ref('pg' + k));
      a.op(0x076C, str(e.label), int(e.g), int(e.v));
      mark(k).op(0x0A8C, lv(5), int(2), int(1), int(0));
      a.label('pg' + k);
    });
    a.op(0x0051);

    // just before a save. A strength that is no longer the mod's changed in the gang wars: it is the player's
    a.label('sv');
    for (const z of pop) if (Number.isInteger(z.type)) a.op(0x0767, str(z.label), int(z.wasType));
    deals.forEach((z, k) => {
      mark(gangs.length + k).op(0x0A8D, lv(5), int(2), int(0), lv(3));
      a.op(0x00D6, int(0)).op(0x0019, lv(3), int(0)).op(0x004D, ref('pe' + k));
      a.op(0x0A8C, lv(5), int(2), int(0), int(0)).op(0x000E, lv(3), int(1));
      a.op(0x076B, str(z.label), lv(4));
      a.op(0x00D6, int(0)).op(0x0039, lv(4), int(z.dealer)).op(0x004D, ref('pe' + k));
      a.op(0x076A, str(z.label), lv(3));
      a.label('pe' + k);
    });
    gangs.forEach((e, k) => {
      mark(k).op(0x0A8D, lv(5), int(2), int(0), lv(4));
      a.op(0x00D6, int(0)).op(0x0039, lv(4), int(1)).op(0x004D, ref('ps' + k));
      a.op(0x0A8C, lv(5), int(2), int(0), int(0));
      a.op(0x076D, str(e.label), int(e.g), lv(4));
      a.op(0x00D6, int(0)).op(0x0039, lv(4), int(e.v)).op(0x004D, ref('ps' + k));
      a.op(0x076C, str(e.label), int(e.g), int(e.start));
      a.label('ps' + k);
    });
    a.op(0x0006, lv(AGAIN), int(1));
    a.op(0x0ED0);
    a.label('zf').raw(new Uint8Array(2 * (gangs.length + deals.length)));
  }
  a.op(0x004E);
  if (keep) a.raw(new TextEncoder().encode('\0' + ZONES_MARK + JSON.stringify(keep) + '\0'));
  return a.build();
}

// The changes kept at the end of a script of the mod (null when it has none)
export function zonesKept(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const mark = new TextEncoder().encode(ZONES_MARK);
  outer: for (let i = u8.length - mark.length; i >= 0; i--) {
    for (let k = 0; k < mark.length; k++) if (u8[i + k] !== mark[k]) continue outer;
    let end = u8.indexOf(0, i + mark.length);
    if (end < 0) end = u8.length;
    try { return JSON.parse(new TextDecoder().decode(u8.subarray(i + mark.length, end))); } catch { return null; }
  }
  return null;
}
