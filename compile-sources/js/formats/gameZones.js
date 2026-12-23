// SPDX-License-Identifier: MPL-2.0
// The zones of the game in its text data files, read the way the game reads them and written back with only the edited numbers changed (the
// comments, the spaces and the ends of line stay as they are, as in the GPS.dat of the traffic and the timecyc.dat of the sky).
//
// How the game reads them (gta_sa.exe 1.0: CFileLoader::LoadScene; the files are the IPL lines of gta.dat, in that order, map.zon and info.zon first):
// a section starts with its name on a line and ends with "end"; a comma counts as a space; a line starting with # is skipped.
//   zone  (map.zon, info.zon)  name, type, x1, y1, z1, x2, y2, z2, level, text key. Type 0 or 1 is a navigation zone: the name in the corner of the
//         screen (the text of the key in the game's text table) and the population of the place (CTheZones, 380 of them at most; a new name takes a
//         new set of the population, 380 at most too). Type 3 is a map zone (the cities). The zone of a point is the SMALLEST box that has it
//         (width + length), for the name and for the population alike. The game keeps the box in whole meters.
//   cull  (cull.ipl, tunnels.ipl)  centre x y z, vector 1 x y, bottom z, vector 2 x y, top z, flags, (unused). The zone is the parallelogram of the
//         corner centre - v1 - v2 and the sides 2 v1 and 2 v2, between the two heights (in whole meters). 14 numbers instead of 11: a zone of mirrors.
//         The flags say what the zone does (CCullZones; EFFECTS below); the bits of the tunnels go to another list of 40.
//   tcyc  (map files)  x1, y1, z1, x2, y2, z2, farthest view (0 = no change), extra colour, strength (%), fall-off (m), (unused), lod multiplier.
//         Inside the box the colours of the sky go towards the row of the extra colour: EXTRACOLOURS_1 (0 to 7) or _2 (8 to 15) of timecyc.dat,
//         at the hour of its number % 8. 20 boxes at most.
//   auzo  (audiozon.ipl)  name, sound, on (1) / off until a script switches it on (0), then x1, y1, z1, x2, y2, z2 (a box, 158 at most) or
//         x, y, z, radius (a sphere, 3 at most). The sound is the background sound of the place.
// data/popcycle.dat: for each of the 20 kinds of population of a zone, 12 rows of the weekdays and 12 of the weekend (one every 2 hours from
// midnight), each one 24 numbers 0 to 255 (CPopCycle::Initialise: the next line that does not start with / and is not empty).
// main.scm: the kind of population, the strength of each gang and of the drug dealers of each zone come from the main script of the game.

export const LIMITS = { nav: 380, info: 380, attr: 1300, tunnel: 40, mirror: 72, tcyc: 20, audioBox: 158, audioSphere: 3 };

// The effects of the attribute zones (eZoneAttributes). Each one was tried in the game: the `ok` ones (their effect was seen) the editor edits;
// the others are kept as they are, and shown by name
export const EFFECTS = [
  { bit: 0x0001, key: 'closeCam', ok: true },
  { bit: 0x0002, key: 'stairsCam', ok: true },
  { bit: 0x0004, key: 'firstPerson', ok: false },
  { bit: 0x0008, key: 'noRain', ok: true },
  { bit: 0x0010, key: 'noPolice', ok: false },
  { bit: 0x0040, key: 'loadCollision', ok: false },
  { bit: 0x0080, key: 'tunnelTransition', ok: false },
  { bit: 0x0100, key: 'policeAbandon', ok: false },
  { bit: 0x0200, key: 'roomAudio', ok: false },
  { bit: 0x0400, key: 'fewerPeds', ok: false },
  { bit: 0x0800, key: 'tunnel', ok: false },
  { bit: 0x1000, key: 'military', ok: true },
  { bit: 0x4000, key: 'airResistance', ok: true },
  { bit: 0x8000, key: 'fewerCars', ok: false },
];
export const TUNNEL_BITS = 0x0080 | 0x0800;

// The kinds of population of a zone (eZonePopulationType), in the order of popcycle.dat and of the script command
export const POP_TYPES = ['BUSINESS', 'DESERT', 'ENTERTAINMENT', 'COUNTRYSIDE', 'RESIDENTIAL_RICH', 'RESIDENTIAL_AVERAGE', 'RESIDENTIAL_POOR', 'GANGLAND',
  'BEACH', 'SHOPPING', 'PARK', 'INDUSTRY', 'ENTERTAINMENT_BUSY', 'SHOPPING_BUSY', 'SHOPPING_POSH', 'RESIDENTIAL_RICH_SECLUDED', 'AIRPORT', 'GOLF_CLUB',
  'OUT_OF_TOWN_FACTORY', 'AIRPORT_RUNWAY'];
// The default of a zone the script never sets (CZoneInfo)
export const POP_DEFAULT = 5;
// The 24 numbers of a row of popcycle.dat: the most pedestrians and cars, the share of dealers, gangs, cops and others, then the groups of the others
export const POP_COLUMNS = ['peds', 'cars', 'dealers', 'gang', 'cops', 'other', 'workers', 'business', 'clubbers', 'farmers', 'beachfolk', 'parkfolk',
  'casualRich', 'casualAverage', 'casualPoor', 'prostitutes', 'criminals', 'golfers', 'servants', 'aircrew', 'entertainers', 'factory', 'desertfolk',
  'aircrewRunway'];
export const POP_SLOTS = 12, POP_DAYS = 2, POP_ROWS = POP_TYPES.length * POP_DAYS * POP_SLOTS;
export const popRow = (type, day, slot) => (type * POP_DAYS + day) * POP_SLOTS + slot;
// The gangs of the strengths (eGangID); 8 and 9 exist and no one uses them
export const GANGS = ['Ballas', 'Grove Street Families', 'Los Santos Vagos', 'San Fierro Rifa', 'Da Nang Boys', 'Mafia', 'Mountain Cloud Triads',
  'Varrio Los Aztecas', '9', '10'];

// ---------------------------------------------------------------------------  lines and numbers
const SECTION_WORDS = new Set(['inst', 'zone', 'cull', 'pick', 'path', 'tcyc', 'occl', 'mult', 'grge', 'enex', 'cars', 'jump', 'auzo']);
const KINDS = new Set(['zone', 'cull', 'tcyc', 'auzo']);

// The tokens of a line as the game reads them (a comma is a space): [{ s, e, v }] with the place in the file
function tokens(text, at, end) {
  const out = [];
  const re = /[^\s,]+/g;
  re.lastIndex = at;
  let m;
  while ((m = re.exec(text)) && m.index < end) {
    const e = Math.min(m.index + m[0].length, end);
    out.push({ s: m.index, e, v: text.slice(m.index, e) });
    if (e >= end) break;
  }
  return out;
}
const f = (tok) => { const v = parseFloat(tok?.v); return Number.isFinite(v) ? v : 0; };
const d = (tok) => { const v = parseInt(tok?.v, 10); return Number.isFinite(v) ? v : 0; };
// A whole number of a flag field read with %d: values written as unsigned 32 bits (4294967295) go round as the game's int
const flagsOf = (tok) => { const v = Number(tok?.v); return Number.isFinite(v) ? (v | 0) : d(tok); };

// A number as the files write it: up to 4 decimals, without the zeros at the end
export function num(v, dec = 4) {
  const s = (Math.round(v * 10 ** dec) / 10 ** dec).toFixed(dec).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}
// The old text of a number when it means the same, or the new one
const same = (a, b) => Math.abs(a - b) < 1e-4;

// ---------------------------------------------------------------------------  reading
// The zones of one text file of the game: { path, entries } (each entry: kind, n = its place among the entries of that kind in the file, the
// place of its line, its tokens and its values)
export function readZoneText(text, path = '') {
  const entries = [], counts = { zone: 0, cull: 0, tcyc: 0, auzo: 0 };
  let section = null, at = 0;
  const len = text.length;
  while (at < len) {
    let nl = text.indexOf('\n', at);
    if (nl < 0) nl = len;
    const lineEnd = nl > at && text[nl - 1] === '\r' ? nl - 1 : nl;
    const raw = text.slice(at, lineEnd);
    const hash = raw.indexOf('#');
    const body = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    const low = body.toLowerCase();
    if (!body) { /* skipped */ } else if (!section) {
      const w = low.slice(0, 4);
      if (SECTION_WORDS.has(w) && /^[a-z]{4}$/.test(low)) section = w;
    } else if (low.startsWith('end')) section = null;
    else if (KINDS.has(section)) {
      const toks = tokens(text, at, hash >= 0 ? at + hash : lineEnd);
      const e = parseEntry(section, toks);
      if (e) entries.push(Object.assign(e, { kind: section, n: counts[section]++, path, line: { s: at, e: lineEnd, next: nl < len ? nl + 1 : len }, toks }));
    }
    at = nl + 1;
  }
  return { path, entries };
}

function parseEntry(kind, t) {
  if (kind === 'zone') {
    if (t.length < 10) return null;
    const [x1, y1, z1, x2, y2, z2] = t.slice(2, 8).map(f);
    return { name: t[0].v, type: d(t[1]), x1, y1, z1, x2, y2, z2, level: d(t[8]), label: t[9].v };
  }
  if (kind === 'cull') {
    if (t.length < 11) return null;
    const v = t.slice(0, 9).map(f);
    return { mirror: t.length >= 14, cx: v[0], cy: v[1], cz: v[2], ax: v[3], ay: v[4], z1: v[5], bx: v[6], by: v[7], z2: v[8], flags: flagsOf(t[9]) & 0xFFFF };
  }
  if (kind === 'tcyc') {
    if (t.length < 10) return null;
    const [x1, y1, z1, x2, y2, z2] = t.slice(0, 6).map(f);
    // (the 11th number is read and not used, and a line of 11 numbers takes it as the lod multiplier)
    return { x1, y1, z1, x2, y2, z2, farClip: d(t[6]), extra: d(t[7]), strength: f(t[8]), falloff: t.length > 9 ? f(t[9]) : 100, lod: t.length > 11 ? f(t[11]) : t.length > 10 ? f(t[10]) : 1 };
  }
  if (kind === 'auzo') {
    if (t.length >= 9) {
      const [x1, y1, z1, x2, y2, z2] = t.slice(3, 9).map(f);
      return { name: t[0].v, sound: d(t[1]), on: d(t[2]) === 1, sphere: false, x1, y1, z1, x2, y2, z2 };
    }
    if (t.length >= 7) return { name: t[0].v, sound: d(t[1]), on: d(t[2]) === 1, sphere: true, x: f(t[3]), y: f(t[4]), z: f(t[5]), r: f(t[6]) };
    return null;
  }
  return null;
}

// The token of each value of an entry (the order of the line), and how it is written
const FIELDS = {
  zone: [['name', 0, 's'], ['type', 1, 'd'], ['x1', 2], ['y1', 3], ['z1', 4], ['x2', 5], ['y2', 6], ['z2', 7], ['level', 8, 'd'], ['label', 9, 's']],
  cull: [['cx', 0], ['cy', 1], ['cz', 2], ['ax', 3], ['ay', 4], ['z1', 5], ['bx', 6], ['by', 7], ['z2', 8], ['flags', 9, 'd']],
  tcyc: [['x1', 0], ['y1', 1], ['z1', 2], ['x2', 3], ['y2', 4], ['z2', 5], ['farClip', 6, 'd'], ['extra', 7, 'd'], ['strength', 8], ['falloff', 9]],
  auzoBox: [['name', 0, 's'], ['sound', 1, 'd'], ['on', 2, 'b'], ['x1', 3], ['y1', 4], ['z1', 5], ['x2', 6], ['y2', 7], ['z2', 8]],
  auzoSphere: [['name', 0, 's'], ['sound', 1, 'd'], ['on', 2, 'b'], ['x', 3], ['y', 4], ['z', 5], ['r', 6]],
};
const fieldsOf = (e) => (e.kind === 'auzo' ? (e.sphere ? FIELDS.auzoSphere : FIELDS.auzoBox) : FIELDS[e.kind]);
const lodToken = (e) => (e.toks.length > 11 ? 11 : e.toks.length > 10 ? 10 : -1);
const fmt = (v, how) => (how === 's' ? String(v) : how === 'b' ? (v ? '1' : '0') : how === 'd' ? String(Math.round(v)) : num(v));
const sameValue = (a, b, how) => (how === 's' ? String(a) === String(b) : how === 'b' ? !!a === !!b : how === 'd' ? Math.round(a) === Math.round(b) : same(a, b));

// The line of a new entry, as the game's files write them
export function entryLine(e) {
  if (e.kind === 'zone') return [e.name, e.type ?? 0, num(e.x1), num(e.y1), num(e.z1), num(e.x2), num(e.y2), num(e.z2), e.level ?? 0, e.label].join(', ');
  if (e.kind === 'cull') return [num(e.cx), num(e.cy), num(e.cz), num(e.ax), num(e.ay), num(e.z1), num(e.bx), num(e.by), num(e.z2), e.flags & 0xFFFF, 0].join(', ');
  if (e.kind === 'tcyc') return [num(e.x1), num(e.y1), num(e.z1), num(e.x2), num(e.y2), num(e.z2), Math.round(e.farClip || 0), Math.round(e.extra || 0), num(e.strength ?? 100), num(e.falloff ?? 100), 1, num(e.lod ?? 1)].join(', ');
  if (e.kind === 'auzo') return e.sphere ? [e.name, e.sound, e.on ? 1 : 0, num(e.x), num(e.y), num(e.z), num(e.r)].join(', ')
    : [e.name, e.sound, e.on ? 1 : 0, num(e.x1), num(e.y1), num(e.z1), num(e.x2), num(e.y2), num(e.z2)].join(', ');
  return '';
}

// ---------------------------------------------------------------------------  writing
// The text of a file with some of its entries changed or removed. changes: Map(entry -> { values } | null (removed)). Only the numbers that
// changed are written; a removed entry takes its line away
export function writeZoneText(text, changes) {
  const edits = [];
  for (const [e, want] of changes) {
    if (!want) { edits.push([e.line.s, e.line.next, '']); continue; }
    for (const [key, i, how] of fieldsOf(e)) {
      if (!(key in want) || sameValue(want[key], e[key], how)) continue;
      const tok = e.toks[i];
      if (tok) edits.push([tok.s, tok.e, fmt(want[key], how)]);
    }
    if (e.kind === 'tcyc' && 'lod' in want && !same(want.lod, e.lod)) {
      const i = lodToken(e);
      if (i >= 0) edits.push([e.toks[i].s, e.toks[i].e, num(want.lod)]);
      else edits.push([e.toks[e.toks.length - 1].e, e.toks[e.toks.length - 1].e, `, 1, ${num(want.lod)}`]);
    }
  }
  edits.sort((a, b) => b[0] - a[0]);
  let out = text;
  for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e);
  return out;
}

// ---------------------------------------------------------------------------  shapes
// The corners of an attribute zone (cull) on the ground: corner, corner + 2 v1, + 2 v1 + 2 v2, + 2 v2
export function cullCorners(e) {
  const x = e.cx - e.ax - e.bx, y = e.cy - e.ay - e.by;
  return [[x, y], [x + 2 * e.ax, y + 2 * e.ay], [x + 2 * e.ax + 2 * e.bx, y + 2 * e.ay + 2 * e.by], [x + 2 * e.bx, y + 2 * e.by]];
}
// Whether a point is in an attribute zone, as the game tests it (CZoneDef::IsPointWithin, the numbers kept in whole meters)
export function inCull(e, x, y, z = null) {
  const i16 = (v) => Math.trunc(v);
  const cx = i16(e.cx - e.ax - e.bx), cy = i16(e.cy - e.ay - e.by), v1x = i16(2 * e.ax), v1y = i16(2 * e.ay), v2x = i16(2 * e.bx), v2y = i16(2 * e.by);
  if (z != null && (i16(e.z1) >= z || i16(e.z2) <= z)) return false;
  const dx = x - cx, dy = y - cy;
  const p1 = v1x * dx + v1y * dy, p2 = v2x * dx + v2y * dy;
  return p1 >= 0 && p1 <= v1x * v1x + v1y * v1y && p2 >= 0 && p2 <= v2x * v2x + v2y * v2y;
}
// A box of the game (navigation zone, light box, sound box) as min and max
export function boxOf(e) {
  return { x1: Math.min(e.x1, e.x2), y1: Math.min(e.y1, e.y2), z1: Math.min(e.z1, e.z2), x2: Math.max(e.x1, e.x2), y2: Math.max(e.y1, e.y2), z2: Math.max(e.z1, e.z2) };
}
// The size the game compares to find the zone of a point (width + length, in whole meters)
export const navSize = (e) => { const b = boxOf(e); return Math.trunc(b.x2) - Math.trunc(b.x1) + Math.trunc(b.y2) - Math.trunc(b.y1); };
export function inNav(e, x, y, z = null) {
  const b = boxOf(e), t = Math.trunc;
  return x >= t(b.x1) && x <= t(b.x2) && y >= t(b.y1) && y <= t(b.y2) && (z == null || (z >= t(b.z1) && z <= t(b.z2)));
}
// The extra colour of a light box: the weather (21 or 22 of timecyc.dat) and the place of the hour (0 to 7)
export const lightRow = (extra) => ({ weather: (extra | 0) >= 8 ? 22 : 21, hour: ((extra | 0) % 8 + 8) % 8 });

// ---------------------------------------------------------------------------  popcycle.dat
// { ok, why, text, rows: [{ spans, values }] (480), table: Uint8Array(480 * 24) }
export function readPopcycle(text) {
  const rows = [];
  if (typeof text !== 'string') return { ok: false, why: 'missing', rows, table: null, text };
  let at = 0;
  const len = text.length;
  while (at < len && rows.length < POP_ROWS) {
    let nl = text.indexOf('\n', at);
    if (nl < 0) nl = len;
    const end = nl > at && text[nl - 1] === '\r' ? nl - 1 : nl;
    const lead = text.slice(at, end).trimStart();
    if (lead && lead[0] !== '/') {
      // %hhu: each number read up to the first one that is not a number (the comment at the end of a row)
      const toks = tokens(text, at, end), spans = [], values = [];
      for (const t of toks) { if (!/^\d+$/.test(t.v) || values.length >= POP_COLUMNS.length) break; spans.push([t.s, t.e]); values.push(Math.min(255, parseInt(t.v, 10))); }
      if (values.length < POP_COLUMNS.length) return { ok: false, why: 'columns', rows, table: null, text, at: rows.length };
      rows.push({ spans, values });
    }
    at = nl + 1;
  }
  if (rows.length < POP_ROWS) return { ok: false, why: rows.length ? 'short' : 'empty', rows, table: null, text };
  const table = new Uint8Array(POP_ROWS * POP_COLUMNS.length);
  rows.forEach((r, i) => table.set(r.values, i * POP_COLUMNS.length));
  return { ok: true, rows, table, text };
}
// The file with the numbers of a table written where they changed
export function writePopcycle(file, table) {
  if (!file?.ok) throw new Error('popcycle');
  const edits = [], C = POP_COLUMNS.length;
  file.rows.forEach((r, i) => r.values.forEach((v, c) => { const w = table[i * C + c]; if (w !== v) edits.push([...r.spans[c], String(w)]); }));
  edits.sort((a, b) => b[0] - a[0]);
  let out = file.text;
  for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e);
  return out;
}

// ---------------------------------------------------------------------------  main.scm
// The population the main script gives each zone, from the commands SET_ZONE_POPULATION_TYPE (0767), SET_ZONE_DEALER_STRENGTH (076A) and
// SET_ZONE_GANG_STRENGTH (076C) with fixed numbers. The first one of each zone is the start of a new game; a zone the script sets again later
// (a mission, the gang wars) is in `missions`. labels: the names of the zones (upper case), so that nothing else in the bytes is taken
export function scanMainScript(bytes, labels) {
  const pop = new Map(), seen = new Map(), missions = new Set();
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const arg = (p) => {
    const t = u8[p];
    if (t === 4) return [dv.getInt8(p + 1), p + 2];
    if (t === 5) return [dv.getInt16(p + 1, true), p + 3];
    if (t === 1) return [dv.getInt32(p + 1, true), p + 5];
    if (t === 6) return [null, p + 5];
    if (t === 2 || t === 3) return [null, p + 3];
    return [undefined, p];
  };
  const entry = (z) => { let e = pop.get(z); if (!e) pop.set(z, e = { type: null, dealer: null, gangs: new Array(10).fill(null) }); return e; };
  for (let p = 0; p + 14 < u8.length; p++) {
    if (u8[p + 1] !== 0x07 || u8[p + 2] !== 9 || !(u8[p] === 0x67 || u8[p] === 0x6A || u8[p] === 0x6C)) continue;
    let z = '';
    for (let k = 0; k < 8 && u8[p + 3 + k]; k++) z += String.fromCharCode(u8[p + 3 + k]);
    z = z.toUpperCase();
    if (!labels.has(z)) continue;
    const op = u8[p];
    let [a, q] = arg(p + 11);
    if (a === undefined) continue;
    let b = null;
    if (op === 0x6C) { [b, q] = arg(q); if (b === undefined) continue; }
    const key = op === 0x6C ? `${z}#g${a}` : `${z}#${op}`;
    if (seen.has(key)) { missions.add(z); continue; }
    seen.set(key, true);
    const e = entry(z);
    if (op === 0x67 && a != null && a >= 0 && a < POP_TYPES.length) e.type = a;
    else if (op === 0x6A && a != null) e.dealer = a & 0xFF;
    else if (op === 0x6C && a != null && a >= 0 && a < 10 && b != null) e.gangs[a] = b & 0xFF;
    p = q - 1;
  }
  return { pop, missions };
}

// ---------------------------------------------------------------------------  texts of the game
// The letters with accents the font of the game has, at the codes its .gxt files use (the other letters lose the accent)
const GAME_LETTERS = 'ÀÁÂÄÆÇÈÉÊËÌÍÎÏÒÓÔÖÙÚÛÜßàáâäæçèéêëìíîïòóôöùúûüÑñ¿';
export function gameLetters(s) {
  let out = '';
  for (const ch of String(s)) {
    const i = GAME_LETTERS.indexOf(ch);
    if (i >= 0) { out += String.fromCharCode(0x80 + i); continue; }
    const c = ch.codePointAt(0);
    if (c >= 0x20 && c < 0x7F && ch !== '~') { out += ch; continue; }
    const base = ch === '¡' ? '!' : ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    out += /^[\x20-\x7d]$/.test(base) && base !== '~' ? base : '?';
  }
  return out;
}
// The other way, for the names read from the game's .gxt
export function fromGameLetters(s) {
  let out = '';
  for (const ch of String(s)) { const c = ch.charCodeAt(0); out += c >= 0x80 && c < 0x80 + GAME_LETTERS.length ? GAME_LETTERS[c - 0x80] : ch; }
  return out;
}
// The languages of the game: its .gxt files, in the order of its menu
export const GAME_LANGS = [{ key: 'en', gxt: 'american' }, { key: 'fr', gxt: 'french' }, { key: 'de', gxt: 'german' }, { key: 'it', gxt: 'italian' }, { key: 'es', gxt: 'spanish' }];
// The text the mod's script reads to know the language of the game: its first 4 letters are different in each language
export const LANG_PROBE = 'FEP_STG';
