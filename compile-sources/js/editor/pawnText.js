// SPDX-License-Identifier: MPL-2.0
// Texts and numbers inside the Pawn the editor writes for the game (races, doors): chat in the editor language when SA-MP shows
// its letters, game text in ASCII, strings escaped and floats always with a point.
import { t, tFallback, tGame, uiLocale } from '../ui/i18n.js';

export const latin1 = (s) => /^[\x00-\xff]*$/.test(String(s));
export const fill = (s, args) => String(s).replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? String(args[i]) : m));

// Comments and instructions of the Pawn: all in the editor language, or the whole file in English when it is saved in ANSI
// (Windows-1252) and the language does not fit in it (inPawnLanguage). The generators of Pawn take tr from here, not from i18n.js.
const ANSI = /^[\x00-\x7f\xa0-\xff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$/;
export const ansiText = (s) => ANSI.test(String(s));
let english = false, notAnsi = false;
export const tr = (key, ...args) => {
  if (english) return fill(tFallback(key), args);
  if (!notAnsi && !ansiText(t(key))) notAnsi = true;
  return t(key, ...args);
};
// make(): writes a Pawn file. ansi: the file is saved in ANSI, so a language that does not fit in it gives the file in English
export function inPawnLanguage(make, { ansi = false } = {}) {
  if (english) return make();
  notAnsi = false;
  const out = make();
  if (!ansi || !notAnsi) return out;
  english = true;
  try { return make(); } finally { english = false; }
}
// The date in the header of a Pawn file, in the format of its language
export const pawnDate = () => new Date().toLocaleDateString(english ? 'en-US' : uiLocale());

// Chat text: in the editor language when SA-MP shows its letters, otherwise in English; game text (TextDraw, GameText): ASCII only
export const chat = (key, ...args) => { const s = t(key, ...args); return latin1(s) ? s : fill(tFallback(key), args); };
export const game = (key) => tGame(key, true);
// A text inside a Pawn string ("%" would be read as a format by the functions that take one; plain: the ones that do not)
export const pawnStr = (s, plain = false) => String(s).replace(/[\r\n]+/g, ' ').replace(/%/g, plain ? '%' : '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
// The text of a GameText: a code of the game (~r~, ~n~, ~k~~KEY~) or no "~" at all, since one left alone brings the player's game down
export const gtText = (s) => String(s || '').replace(/~k~~[A-Z0-9_]+~|~[a-z<>]~|~/gi, (m) => (m === '~' ? '' : m));
// A comment that ends in a "\" would go on in the next line of the script (error 049): something is put after it
const NOTE_END = /^(?:[^"\n]|"(?:[^"\\\n]|\\.)*")*?\/\/[^\n]*\\[ \t]*$/;
export const safeNote = (line) => (/\\[ \t]*$/.test(line) && NOTE_END.test(line) ? `${line.trimEnd()} .` : line);
export const fl = (v) => { const s = String(Math.round((+v || 0) * 10000) / 10000); return /[.e]/.test(s) ? s : s + '.0'; };

// The SA-MP chat only shows Windows-1252: letters outside it lose their accent (ł → l, ș → s, ơ → o);
// if any are still left (Cyrillic alphabet), the message goes in English.
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const GAME_LETTERS = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i' };
const inCp1252 = (ch) => ch.codePointAt(0) < 0x100 || CP1252_EXTRA.includes(ch);
export function gameText(s) {
  let out = '';
  for (const ch of s) {
    if (inCp1252(ch)) { out += ch; continue; }
    const base = GAME_LETTERS[ch] ?? ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (![...base].every(inCp1252)) return null;
    out += base;
  }
  return out;
}
