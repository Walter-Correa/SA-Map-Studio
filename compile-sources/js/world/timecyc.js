// SPDX-License-Identifier: MPL-2.0
// The light of the day in San Andreas, from the game's own data/timecyc.dat: for each weather, eight rows of colors (midnight, 5:00, 6:00,
// 7:00, noon, 19:00, 20:00 and 22:00) and the game goes from one to the next with the clock. Also the boxes of the map where those colors
// change (the "tcyc" section of the IPL files). What the game does with them was read in its own code and compared with captures of it.
import { parseDat } from '../formats/text.js';

export const HOURS = [0, 5, 6, 7, 12, 19, 20, 22];
const WEATHERS = 23;                       // the weathers of the game; the last two (21 and 22) hold the colors of interiors and special places
const CLEAR_OF = { 2: 0, 3: 1 };           // the two smoggy weathers of Los Santos: above the smog, the sky of the clear one
const SMOG_FROM = 20, SMOG_RANGE = 200;    // m of height from where the smog clears, and how many until it is gone

// where each value is in a row of the file
const AT = { amb: 0, ambObj: 3, skyTop: 9, skyBottom: 12, sunCore: 15, sunCorona: 18, sunSize: 21, farClip: 27, fogStart: 28, clouds: 30, fluffy: 33, water: 36, alpha1: 40, filter1: 41, alpha2: 44, filter2: 45, cloudAlpha: 48 };
const RGB = ['amb', 'ambObj', 'skyTop', 'skyBottom', 'sunCore', 'sunCorona', 'clouds', 'fluffy', 'filter1', 'filter2'];
const ONE = ['sunSize', 'farClip', 'fogStart', 'alpha1', 'alpha2', 'cloudAlpha'];

// The weathers of the file: [weather][row of the day] -> { amb: [r, g, b], ... }; null when the file is not one of San Andreas
export function readTimecyc(text) {
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const n = line.split(/[\s,]+/).map(Number);
    if (n.length < 49 || n.slice(0, 49).some(v => !Number.isFinite(v))) continue;
    const row = {};
    for (const k of RGB) row[k] = n.slice(AT[k], AT[k] + 3);
    for (const k of ONE) row[k] = n[AT[k]];
    rows.push(row);
  }
  if (rows.length < 8 * 8) return null;
  const out = [];
  for (let i = 0; i + 8 <= rows.length && out.length < WEATHERS; i += 8) out.push(rows.slice(i, i + 8));
  return out;
}

function mix(a, b, k) {
  const out = {};
  for (const n of RGB) out[n] = a[n].map((v, i) => v + (b[n][i] - v) * k);
  for (const n of ONE) out[n] = a[n] + (b[n] - a[n]) * k;
  return out;
}

// The colors of a weather at an hour (0 to 24), seen from a height. The weathers that SA-MP takes above the last one of the game (up to 45)
// are read where the game reads them, past the end of its tables: they fall on the next row of the day of the weather 23 places before.
export function colorsAt(table, weather, time, height = 0) {
  let w = Math.max(0, weather | 0), shift = 0;
  while (w >= table.length) { w -= table.length; shift++; }
  let i = HOURS.length - 1;
  while (i > 0 && time < HOURS[i]) i--;
  const next = HOURS[i + 1] ?? 24, k = Math.max(0, Math.min(1, (time - HOURS[i]) / (next - HOURS[i])));
  const at = (n) => mix(table[n][(i + shift) % 8], table[n][(i + 1 + shift) % 8], k);
  const c = at(w);
  const up = CLEAR_OF[w] === undefined || shift ? 0 : Math.max(0, Math.min(1, (height - SMOG_FROM) / SMOG_RANGE));
  return up ? mix(c, at(CLEAR_OF[w]), up) : c;
}

// How much of the night there is in the buildings (the second colors of their vertices): all of it from 21:00 to 6:00, with one hour of change
export const nightAt = (time) => (time < 6 || time >= 21 ? 1 : time < 7 ? 7 - time : time >= 20 ? time - 20 : 0);

// Where the sun is, as the game moves it (a vector that is not of size 1; below the horizon by night)
export function sunAt(time) {
  const a = time / 24 * Math.PI * 2;
  return [Math.sin(a) + 0.7, -0.7, 0.2 - Math.cos(a)];
}

// The boxes of the map with a light of their own: [{ min, max, farClip, extra, strength, fade }]
export async function readTimecycBoxes(gd) {
  const out = [];
  let list = [];
  try { list = parseDat(await gd.fs.text('data/gta.dat')).ipl; } catch { return out; }
  await Promise.all(list.map(async (path) => {
    const text = await gd.fs.tryText(path);
    const m = text && /^\s*tcyc\s*$([\s\S]*?)^\s*end\s*$/im.exec(text);
    if (!m) return;
    for (const line of m[1].split(/\r?\n/)) {
      const n = line.split('#')[0].split(/[\s,]+/).filter(Boolean).map(Number);
      if (n.length < 10 || n.some(v => !Number.isFinite(v))) continue;
      out.push({ min: [0, 1, 2].map(k => Math.min(n[k], n[k + 3])), max: [0, 1, 2].map(k => Math.max(n[k], n[k + 3])), farClip: n[6], extra: n[7] | 0, strength: n[8] / 100, fade: Math.max(0.1, n[9]) });
    }
  }));
  return out;
}

// The rooms of the Singleplayer with a light of their own: the number at the end of each entrance (the "enex" section of the IPL files) is one of
// the 16 rows of the last two weathers, and takes the place of the weather for who is inside. [{ x, y, z, row }], the place of the door inside
export async function readRoomLights(gd) {
  const out = [];
  let list = [];
  try { list = parseDat(await gd.fs.text('data/gta.dat')).ipl; } catch { return out; }
  await Promise.all(list.map(async (path) => {
    const text = await gd.fs.tryText(path);
    const m = text && /^\s*enex\s*$([\s\S]*?)^\s*end\s*$/im.exec(text);
    for (const line of m ? m[1].split(/\r?\n/) : []) {
      const n = line.replace(/"[^"]*"/, '0').split('#')[0].split(/[\s,]+/).filter(Boolean).map(Number);
      if (n.length >= 15 && n[11] > 0 && n[2] > ROOMS_FROM) out.push({ x: n[0], y: n[1], z: n[2], row: n[14] - 1 });
    }
  }));
  return out;
}
export const ROOMS_FROM = 800;             // m: the rooms of the game are high above the map
const ROOM_REACH = 90;                     // m from the door inside to the farthest corner of a room

// The colors inside the room around a point, which are those of the weather in the rooms that ask for nothing
export function withRoom(table, rooms, c, p) {
  let best = null, least = ROOM_REACH;
  for (const r of rooms) { const d = Math.hypot(r.x - p[0], r.y - p[1], (r.z - p[2]) * 2); if (d < least) { least = d; best = r; } }
  const row = best && best.row >= 0 && table[21 + (best.row >> 3)]?.[best.row & 7];
  return row ? { ...row, farClip: c.farClip, fogStart: c.fogStart } : c;
}

// What the boxes around a point do to the colors there
export function withBoxes(table, boxes, c, p) {
  for (const b of boxes) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += Math.max(b.min[k] - p[k], 0, p[k] - b.max[k]) ** 2;
    d = Math.sqrt(d);
    if (d >= b.fade) continue;
    const near = 1 - d / b.fade, extra = table[21 + (b.extra >= 8 ? 1 : 0)]?.[b.extra & 7];
    if (extra && b.strength > 0) { const { farClip, fogStart } = c; c = { ...mix(c, extra, Math.min(1, near * b.strength)), farClip, fogStart }; }
    if (b.farClip > 0 && b.farClip < c.farClip) c = { ...c, farClip: c.farClip + (b.farClip - c.farClip) * near };
  }
  return c;
}
