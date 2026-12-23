// SPDX-License-Identifier: MPL-2.0
// The sky and the weather of a Singleplayer project: what it changes in the day cycle of the game (data/timecyc.dat, formats/timecyc.js). The
// project keeps only what differs from the file the game reads (the game's own, or the one of a mod of the Modloader that the map shows):
//   project.timecyc = { "<weather 0 to 22>": { "<hour: 0, 5, 6, 7, 12, 19, 20 or 22>": { <field>: number or [numbers] } } }
// Everything here works on whole tables (table[weather][row of the day] = cell, as formats/timecyc.js reads them): the table of the project is the
// one of the file with the differences on it, a change makes a new table and the differences are taken again from it.
import { FIELDS, FIELD, HOURS, WEATHERS, copyTable, same, kept } from '../formats/timecyc.js';

// A value as the editor keeps it: between the limits of the field, at its step, as the game keeps it (formats/timecyc.js)
export const clampField = (f, v) => kept(f, +(Math.round(Math.min(f.hi, Math.max(f.lo, v)) / f.step) * f.step).toFixed(2));

// The differences of a project as they are kept (anything else is left out)
export function makeTimecyc(data) {
  const out = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const [w, hours] of Object.entries(data)) {
    if (!/^\d+$/.test(w) || +w >= WEATHERS || !hours || typeof hours !== 'object') continue;
    for (const [h, cell] of Object.entries(hours)) {
      if (!/^\d+$/.test(h) || !HOURS.includes(+h) || !cell || typeof cell !== 'object') continue;
      for (const [k, v] of Object.entries(cell)) {
        const f = FIELD[k];
        if (!f) continue;
        const ok = (x) => typeof x === 'number' && Number.isFinite(x);
        const val = f.n > 1 ? (Array.isArray(v) && v.length === f.n && v.every(ok) ? v.map(x => clampField(f, x)) : null) : ok(v) ? clampField(f, v) : null;
        if (val === null) continue;
        ((out[w] ||= {})[h] ||= {})[k] = val;
      }
    }
  }
  return out;
}

// How many cells (weather and hour) the project changes
export const skyCount = (d) => Object.values(d || {}).reduce((n, hours) => n + Object.keys(hours).length, 0);

// The table of the project: the one of the file with the differences on it
export function skyTable(base, diffs) {
  const out = copyTable(base);
  for (const [w, hours] of Object.entries(diffs || {})) for (const [h, cell] of Object.entries(hours)) {
    const row = out[+w]?.[HOURS.indexOf(+h)];
    if (row) for (const [k, v] of Object.entries(cell)) row[k] = Array.isArray(v) ? [...v] : v;
  }
  return out;
}

// The differences between a table and the one of the file
export function diffsOf(base, table) {
  const out = {};
  for (let w = 0; w < WEATHERS; w++) for (let h = 0; h < 8; h++) {
    const a = table[w][h], b = base[w][h];
    for (const f of FIELDS) {
      const va = a[f.key], vb = b[f.key];
      const diff = f.n > 1 ? va.some((x, i) => !same(x, vb[i], f)) : !same(va, vb, f);
      if (diff) ((out[w] ||= {})[HOURS[h]] ||= {})[f.key] = f.n > 1 ? va.map(x => clampField(f, x)) : clampField(f, va);
    }
  }
  return out;
}

// A field of one cell, or of all the hours of its weather: 'one' only this one, 'add' the same change added to every hour, 'same' the same value in all
export function setField(table, w, h, key, value, how = 'one') {
  const f = FIELD[key], out = copyTable(table), was = table[w][h][key];
  const put = (cell, v) => { cell[key] = f.n > 1 ? v.map(x => clampField(f, x)) : clampField(f, v); };
  if (how === 'one') put(out[w][h], value);
  else for (let i = 0; i < 8; i++) {
    const cur = table[w][i][key];
    if (how === 'same') put(out[w][i], value);
    else put(out[w][i], f.n > 1 ? cur.map((x, k) => x + (value[k] - was[k])) : cur + (value - was));
  }
  return out;
}

// Copies: a cell over another one, a weather over another one
export function copyCell(table, from, to) {
  const out = copyTable(table);
  out[to.w][to.h] = JSON.parse(JSON.stringify(table[from.w][from.h]));
  return out;
}
export function copyWeather(table, from, to) {
  const out = copyTable(table);
  out[to] = JSON.parse(JSON.stringify(table[from]));
  return out;
}

// Back to the file: a cell, a weather or all of it
export function resetCells(table, base, w = null, h = null) {
  const out = copyTable(table);
  for (let a = 0; a < WEATHERS; a++) for (let b = 0; b < 8; b++) {
    if ((w === null || w === a) && (h === null || h === b)) out[a][b] = JSON.parse(JSON.stringify(base[a][b]));
  }
  return out;
}
// One field of one cell back to the file
export function resetField(table, base, w, h, key) {
  const out = copyTable(table);
  out[w][h][key] = JSON.parse(JSON.stringify(base[w][h][key]));
  return out;
}

// ---------------------------------------------------------------------------  ready-made changes
// Each one changes several fields together, on one weather (w) or on all of them (w = null: not the last two, whose rows are the colors of the
// light zones and of the rooms instead of hours)
const EXTRA = 21;
const scale = (f, v, k) => (f.n > 1 ? v.map((x, i) => x * (Array.isArray(k) ? k[i] : k)) : v * k);
function each(table, w, hours, change) {
  const out = copyTable(table);
  for (let a = 0; a < WEATHERS; a++) {
    if (w === null ? a >= EXTRA : a !== w) continue;
    for (const [h, k] of hours) {
      const at = HOURS.indexOf(h), cell = out[a][at], was = table[a][at];
      change(cell, k);
      for (const f of FIELDS) if (String(cell[f.key]) !== String(was[f.key])) cell[f.key] = f.n > 1 ? cell[f.key].map(x => clampField(f, x)) : clampField(f, cell[f.key]);
    }
  }
  return out;
}
const SKY_COLORS = ['amb', 'ambObj', 'skyTop', 'skyBottom', 'clouds', 'fluffy', 'filter1', 'filter2'];
// Darker at night: the light, the sky, the clouds and the filter of the screen of the night hours (less at 20:00, when the night begins)
export const NIGHT = [[22, 0.75], [0, 0.72], [5, 0.8], [20, 0.88]];
export const darkerNight = (table, w) => each(table, w, NIGHT, (cell, k) => { for (const key of SKY_COLORS) cell[key] = scale(FIELD[key], cell[key], k); });
// The fog farther: the end of the view a quarter farther (up to 3000 m) and its start a fifth of the way closer to it, at every hour
const FAR_MAX = 3000;
export const fogFarther = (table, w) => each(table, w, HOURS.map(h => [h, 1]), (cell) => {
  const far = Math.max(cell.farClip, Math.min(FAR_MAX, cell.farClip * 1.25));
  cell.fogStart += (far - cell.fogStart) * 0.2;
  cell.farClip = far;
});
// A warmer sunset: more red and less blue in the sky, the sun, the clouds, the light and the filter at 19:00 and 20:00 (half at 20:00)
export const SUNSET = [[19, 1], [20, 0.5]];
export const warmerSunset = (table, w) => each(table, w, SUNSET, (cell, k) => {
  const warm = [1 + 0.14 * k, 1 - 0.02 * k, 1 - 0.18 * k];
  for (const key of ['skyTop', 'skyBottom', 'sunCore', 'sunCorona', 'clouds', 'fluffy', 'amb', 'ambObj', 'filter1', 'filter2']) cell[key] = scale(FIELD[key], cell[key], warm);
});

