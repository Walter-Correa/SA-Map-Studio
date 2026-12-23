// SPDX-License-Identifier: MPL-2.0
// The day cycle of the game, data/timecyc.dat, read the way the game reads it and written back with only the edited numbers changed: the
// comments, the spaces, the tabs and the ends of line of the file stay as they are (as the GPS.dat of the traffic).
//
// How the game reads it (CTimeCycle::Initialise of gta_sa.exe 1.0, checked in its code): it opens only DATA\TIMECYC.DAT and takes 23 weathers of
// 8 rows each (midnight, 5:00, 6:00, 7:00, noon, 19:00, 20:00 and 22:00), one row a line, in the order of the file (the names in the comments
// do not count). A line that starts with / and an empty line are skipped (after the spaces at the start); a comma counts as a space. Each row
// goes through one sscanf of 52 numbers, whole (%d) or with decimals (%f), in the order of FIELDS. sscanf stops at the first number it cannot
// read (a %d stops at a dot: "2.00" gives 2, and the next %d finds ".00" and stops there), and what it did not read keeps the value of the row
// before, because the game reads every row into the same variables. One row of the original file (rainy countryside at 20:00) has two numbers
// too few and stops that way: the game takes 20 of its numbers and the rest of 19:00. The file of the PC has 51 numbers a row: the 52nd (the
// multiplier of the directional light) is never read, and stays 0.
//
// Other files of the kind:
//   - timecycp.dat, of the consoles (the PC game has it too, and does not read it): 52 numbers a row, the strength of the filters of the screen
//     written as half (the game doubles it: 127 there is 254, the same as the 255 of the PC, which goes round);
//   - timecyc_24h.dat, of the plugin that gives each hour of the day its own row (timecycle24): 24 rows a weather. With the plugin, the game
//     does not read timecyc.dat at all;
//   - the timecyc.dat of GTA III (96 rows of 40 numbers) and of Vice City (168 rows of 52): refused.

export const HOURS = [0, 5, 6, 7, 12, 19, 20, 22];
export const WEATHERS = 23;

// The numbers of a row in the order the game reads them. n: how many; read: 'd' whole, 'f' with decimals; store: what the game keeps of it:
//   byte   the whole part in one byte (it goes round: 256 is 0, -1 is 255)
//   tenth  ten times the number, rounded, in a byte with sign: 0 to 12.7 in steps of 0.1 (more goes round to below 0)
//   utenth the same in a byte without sign: 0 to 25.5
//   short  the whole part in two bytes with sign
//   half   twice the number in a byte (the strength of a filter of the screen: 0 to 127.5; 255 is kept as 254, as 127)
//   mult   the whole part times 100 in a byte: 0, 1 or 2 (1.28 is 1; 3 goes round)
// The values of the editor are what the game keeps, in the units of the file. lo/hi/step: the values that make sense
// dir: read and thrown away by the game
export const FIELDS = [
  { key: 'amb', n: 3, read: 'd', store: 'byte' },
  { key: 'ambObj', n: 3, read: 'd', store: 'byte' },
  { key: 'dir', n: 3, read: 'd', store: 'byte', unused: true },
  { key: 'skyTop', n: 3, read: 'd', store: 'byte' },
  { key: 'skyBottom', n: 3, read: 'd', store: 'byte' },
  { key: 'sunCore', n: 3, read: 'd', store: 'byte' },
  { key: 'sunCorona', n: 3, read: 'd', store: 'byte' },
  { key: 'sunSize', n: 1, read: 'f', store: 'tenth', lo: 0, hi: 12.7, step: 0.1 },
  { key: 'spriteSize', n: 1, read: 'f', store: 'tenth', lo: 0, hi: 12.7, step: 0.1 },
  { key: 'spriteBright', n: 1, read: 'f', store: 'tenth', lo: 0, hi: 12.7, step: 0.1 },
  { key: 'shadow', n: 1, read: 'd', store: 'byte' },
  { key: 'lightShadow', n: 1, read: 'd', store: 'byte' },
  { key: 'poleShadow', n: 1, read: 'd', store: 'byte' },
  { key: 'farClip', n: 1, read: 'f', store: 'short', lo: 0, hi: 32767, step: 1 },
  { key: 'fogStart', n: 1, read: 'f', store: 'short', lo: -32768, hi: 32767, step: 1 },
  { key: 'lightOnGround', n: 1, read: 'f', store: 'utenth', lo: 0, hi: 25.5, step: 0.1 },
  { key: 'clouds', n: 3, read: 'd', store: 'byte' },
  { key: 'fluffy', n: 3, read: 'd', store: 'byte' },
  { key: 'water', n: 4, read: 'f', store: 'byte' },
  { key: 'alpha1', n: 1, read: 'f', store: 'half', lo: 0, hi: 127.5, step: 0.5 },
  { key: 'filter1', n: 3, read: 'f', store: 'byte' },
  { key: 'alpha2', n: 1, read: 'f', store: 'half', lo: 0, hi: 127.5, step: 0.5 },
  { key: 'filter2', n: 3, read: 'f', store: 'byte' },
  { key: 'cloudAlpha', n: 1, read: 'f', store: 'byte' },
  { key: 'intensityLimit', n: 1, read: 'd', store: 'byte' },
  { key: 'waterFogAlpha', n: 1, read: 'd', store: 'byte', hi: 100 },
  { key: 'dirMult', n: 1, read: 'f', store: 'mult', lo: 0, hi: 2, step: 1 },
];
for (const f of FIELDS) Object.assign(f, { lo: 0, hi: 255, step: 1, ...f });
export const FIELD = Object.fromEntries(FIELDS.map(f => [f.key, f]));
export const COLUMNS = FIELDS.reduce((s, f) => s + f.n, 0);              // 52
const START = {};
{ let at = 0; for (const f of FIELDS) { START[f.key] = at; at += f.n; } }
const FIELD_OF = [];                                                      // the field of each of the 52 numbers
for (const f of FIELDS) for (let k = 0; k < f.n; k++) FIELD_OF.push(f);

// ---------------------------------------------------------------------------  reading
// What the game keeps of a number read (see FIELDS)
export function kept(f, v) {
  const t = Math.trunc(v);
  switch (f.store) {
    case 'tenth': { const b = Math.trunc(v * 10 + 0.5) & 255; return (b > 127 ? b - 256 : b) / 10; }
    case 'utenth': return (Math.trunc(v * 10 + 0.5) & 255) / 10;
    case 'short': { const s = t & 0xffff; return s > 32767 ? s - 65536 : s; }
    case 'half': return (Math.trunc(v * 2) & 255) / 2;
    case 'mult': return (((t & 255) * 100) & 255) / 100;
    default: return t & 255;
  }
}

// sscanf over a line: the numbers it reads, one after the other, with where each one is. Returns { raw: [52 numbers, NaN when not read],
// spans: [[start, end]], read: how many }
const INT = /[+-]?\d+/y, FLOAT = /[+-]?(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)/iy, SPACE = /[ \t]*/y;
function scanLine(clean) {
  const raw = new Array(COLUMNS).fill(NaN), spans = [];
  let at = 0, read = 0;
  for (let k = 0; k < COLUMNS; k++) {
    SPACE.lastIndex = at; SPACE.exec(clean); at = SPACE.lastIndex;
    const re = FIELD_OF[k].read === 'd' ? INT : FLOAT;
    re.lastIndex = at;
    const m = re.exec(clean);
    if (!m) break;
    raw[k] = FIELD_OF[k].read === 'd' ? parseInt(m[0], 10) : parseFloat(m[0]);
    spans.push([at, at + m[0].length]);
    at += m[0].length; read = k + 1;
  }
  return { raw, spans, read, rest: at };
}

// The lines of the text, each with where it starts (the ends of line stay with the line before them)
function linesOf(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/[^\r\n]*(\r\n|\n|\r|$)/g)) {
    if (!m[0].length && m.index >= text.length) break;
    out.push({ at, text: m[0].replace(/[\r\n]+$/, '') });
    at += m[0].length;
  }
  return out;
}

// The rows of a file as the game takes them: [{ line, at, end, tokens: [{ s, e, text }] (the words of the line), spans: [[s, e]] (where each number
// read is, in the text), read: how many it reads, raw: [the 52 numbers as written, NaN when not read] }]
function rowsOf(text) {
  const rows = [];
  for (const [i, l] of linesOf(text).entries()) {
    const clean = l.text.replace(/[\x00-\x1f,]/g, ' '), lead = clean.match(/^ */)[0].length;
    if (lead >= clean.length || clean[lead] === '/') continue;
    const tokens = [];
    for (const m of clean.slice(lead).matchAll(/\S+/g)) tokens.push({ s: l.at + lead + m.index, e: l.at + lead + m.index + m[0].length, text: m[0] });
    const r = scanLine(clean.slice(lead));
    rows.push({ line: i, at: l.at, end: l.at + l.text.length, tokens, read: r.read, raw: r.raw, spans: r.spans.map(([s, e]) => [l.at + lead + s, l.at + lead + e]),
      whole: r.read === tokens.length && !clean.slice(lead + r.rest).trim() });   // (every word of the line is a number read whole)
  }
  return rows;
}

// A cell of the table: { amb: [r, g, b], sunSize: 1, ... } from 52 numbers
function cellOf(values) {
  const c = {};
  for (const f of FIELDS) { const v = values.slice(START[f.key], START[f.key] + f.n); c[f.key] = f.n > 1 ? v : v[0]; }
  return c;
}
export function valuesOf(cell) {
  const out = [];
  for (const f of FIELDS) { const v = cell[f.key]; if (f.n > 1) out.push(...v); else out.push(v); }
  return out;
}

// What a file is, before it is used. Returns { ok, kind, columns } or { ok: false, why }:
//   kind 'pc' (51 numbers a row, the timecyc.dat of the PC), 'console' (52: timecycp.dat, and the files of the consoles), 'day24' (24 rows a
//   weather: timecyc_24h.dat); why: 'empty' (no rows), 'gta3' and 'vc' (the files of GTA III and Vice City), 'short' (fewer rows than the game
//   reads), 'columns' (rows that are not the ones of San Andreas)
function kindOf(rows, text) {
  if (!rows.length) return { ok: false, why: 'empty' };
  const counts = new Map();
  for (const r of rows) counts.set(r.tokens.length, (counts.get(r.tokens.length) || 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const sa = /_(LA|SF|VEGAS|COUNTRYSIDE|DESERT)\b/i.test(text);
  if (usual < 49 || usual > COLUMNS + 4) return { ok: false, why: !sa && rows.length === 4 * 24 ? 'gta3' : 'columns' };
  if (rows.length >= WEATHERS * 24) return { ok: true, kind: 'day24', columns: Math.min(usual, COLUMNS) };
  if (rows.length >= WEATHERS * 8) return { ok: true, kind: usual >= COLUMNS ? 'console' : 'pc', columns: Math.min(usual, COLUMNS) };
  return { ok: false, why: !sa && rows.length === 7 * 24 ? 'vc' : 'short' };
}

// The file read: { ok, kind, why, text, rows, table } where table[weather][row] is a cell of what the game keeps. Of a file of 24 rows a weather,
// table has the 8 hours of the game (hours24: the others were left), unless game is set: then the rows are taken as the game takes the rows of
// its timecyc.dat, 8 a weather, whatever the file is
export function readTimecycFile(text, { game = false } = {}) {
  text = String(text ?? '');
  const rows = rowsOf(text), k = kindOf(rows, text);
  const file = { text, rows, ...k, table: null };
  if (game ? rows.length < WEATHERS * 8 || k.why === 'columns' || k.why === 'empty' : !k.ok) return { ...file, ok: false, why: k.why || 'short' };
  const per = !game && k.kind === 'day24' ? 24 : 8;
  let prev = new Array(COLUMNS).fill(0);
  const values = rows.slice(0, WEATHERS * per).map((r) => {
    const v = r.raw.map((x, i) => (i < r.read ? kept(FIELD_OF[i], x) : prev[i]));
    r.values = v;
    prev = v;
    return v;
  });
  file.ok = true;
  file.table = [];
  for (let w = 0; w < WEATHERS; w++) file.table.push(HOURS.map((h, i) => cellOf(values[w * per + (per === 24 ? h : i)])));
  if (per === 24) file.hours24 = true;
  return file;
}

// A copy of a table (to change it without touching the one of the file)
export const copyTable = (table) => table.map(w => w.map(c => JSON.parse(JSON.stringify(c))));
// Two values the game keeps the same
export const same = (a, b, f) => Math.abs(a - b) < (f?.step || 1) / 2;

// ---------------------------------------------------------------------------  writing
// A number written as the one it takes the place of: as many decimals as it had (none for the whole ones), and the ones its step needs
function format(v, f, was) {
  if (f.read === 'd') return String(Math.round(v));
  const need = Number.isInteger(v) ? 0 : Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2;
  const dec = was ? (was.includes('.') ? was.split('.')[1].match(/^\d*/)[0].length : 0) : f.store === 'byte' ? 0 : 2;
  return v.toFixed(Math.max(dec, need));
}

// The text of a file of the game (8 rows a weather) with the table: only the numbers that changed are written, where they are. A number the
// game does not read is put after the last one of the row when every word of the row is a number read whole; else the row is written again
// whole. The text made is read again as the game reads it: a row that still comes out different (it took what it does not read from the row
// before it, and that one changed) is written whole too
export function writeTimecycFile(file, table) {
  if (!file?.table || file.hours24) throw new Error('timecyc');
  const force = new Map(), whole = new Set();             // row -> numbers to write even if they did not change; rows to write whole
  let bad = [];
  for (let pass = 0; pass < 12; pass++) {
    const text = build(file, table, force, whole), back = readTimecycFile(text, { game: true });
    bad = [];
    for (let w = 0; w < WEATHERS && back.ok; w++) for (let h = 0; h < 8; h++) {
      const want = valuesOf(table[w][h]), got = valuesOf(back.table[w][h]), wrong = [];
      want.forEach((v, i) => { if (!same(v, got[i], FIELD_OF[i])) wrong.push(i); });
      if (wrong.length) bad.push([w * 8 + h, wrong]);
    }
    if (back.ok && !bad.length) return text;
    if (!back.ok) break;
    // a row that is wrong only in what it does not read takes it from the row before: once that one is right, it is right too
    const wrongAt = new Map(bad);
    for (const [n, wrong] of bad) {
      const before = wrongAt.get(n - 1);
      if (before && wrong.every(i => i >= file.rows[n].read && before.includes(i))) continue;
      const set = force.get(n) || new Set();
      if (wrong.every(i => set.has(i))) whole.add(n);       // (written and still wrong: the row is written whole)
      wrong.forEach(i => set.add(i));
      force.set(n, set);
    }
  }
  throw Object.assign(new Error('timecyc'), { rows: bad.map(([n]) => n) });
}

function build(file, table, force, whole) {
  const edits = [], text = file.text;                     // edits: [start, end, text]
  for (let w = 0; w < WEATHERS; w++) for (let h = 0; h < 8; h++) {
    const n = w * 8 + h, row = file.rows[n], want = valuesOf(table[w][h]), had = row.values, more = force.get(n);
    const diff = [];
    for (let i = 0; i < COLUMNS; i++) if (!same(want[i], had[i], FIELD_OF[i]) || more?.has(i)) diff.push(i);
    if (!diff.length && !whole.has(n)) continue;
    const last = diff.length ? diff[diff.length - 1] : -1;
    if (!whole.has(n) && (last < row.read || row.whole)) {
      for (const i of diff) if (i < row.read) { const [s, e] = row.spans[i]; edits.push([s, e, format(want[i], FIELD_OF[i], text.slice(s, e))]); }
      if (last >= row.read) {
        const end = row.spans[row.read - 1]?.[1] ?? row.at, add = [];
        for (let i = row.read; i <= last; i++) add.push(format(want[i], FIELD_OF[i]));
        edits.push([end, end, ' ' + add.join(' ')]);
      }
      continue;
    }
    // the whole row again, in the layout of the first row the game reads whole (its spaces and tabs, and the decimals of each number)
    const count = Math.max(row.read, Math.min(file.columns || 0, COLUMNS), last + 1);
    const model = file.rows.find(r => r.whole && r.read >= Math.min(count, file.columns || COLUMNS)) || row;
    const from = model.tokens[0]?.s ?? model.at;
    let line = '', at = from;
    for (let i = 0; i < Math.min(count, model.read); i++) {
      const [s, e] = model.spans[i];
      line += text.slice(at, s) + format(want[i], FIELD_OF[i], text.slice(s, e));
      at = e;
    }
    for (let i = model.read; i < count; i++) line += ' ' + format(want[i], FIELD_OF[i]);
    edits.push([row.tokens[0]?.s ?? row.at, row.tokens[row.tokens.length - 1]?.e ?? row.end, line]);
  }
  let out = '', at = 0;
  for (const [s, e, t] of edits.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { out += text.slice(at, s) + t; at = e; }
  return out + text.slice(at);
}
