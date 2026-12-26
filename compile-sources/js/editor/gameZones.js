// SPDX-License-Identifier: MPL-2.0
// The game zones of a Singleplayer project (Create > Game > Areas, tab Game zones): what the project changes in the zones the game reads from
// its data files (formats/gameZones.js), kept as differences from them only:
//   project.gameZones = {
//     edits: { "<key>": { <values that changed> } | { gone: true } }   key: "<kind>:<file>:<n>", the n-th entry of that kind in that file of the game
//     added: [ { uid, kind, <values> } ]                                 new zones (they go to an IPL of the mod)
//     texts: { "<text key>": { en, fr, de, it, es } }                    names in the corner of the screen, by the key of the game's text table
//     pop:   { "<zone name>": { type, dealer, gangs: { "<gang>": n } } }  population of a navigation zone, set by the mod's script
//     cycle: { "<row>": { "<column>": n } }                              data/popcycle.dat (row: kind of population, day, 2 hours; formats/gameZones.js)
//   }
// kinds: zone (names and population), cull (effects), auzo (background sound), tcyc (light). The geometry of a new zone is as the files write it.
import { POP_TYPES, POP_COLUMNS, POP_ROWS, POP_DEFAULT, GAME_LANGS, EFFECTS, TUNNEL_BITS, LIMITS, navSize, inNav, boxOf } from '../formats/gameZones.js';

const VALUES = {
  zone: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'name', 'label', 'level', 'type'],
  cull: ['cx', 'cy', 'cz', 'ax', 'ay', 'z1', 'bx', 'by', 'z2', 'flags'],
  tcyc: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'farClip', 'extra', 'strength', 'falloff', 'lod'],
  auzo: ['name', 'sound', 'on', 'sphere', 'x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'x', 'y', 'z', 'r'],
};
export const valuesOf = (kind) => VALUES[kind] || [];
const STRINGS = new Set(['name', 'label']);
const BOOLS = new Set(['on', 'sphere']);
const r2 = (v) => Math.round(v * 100) / 100;
const LABEL_RE = /^[A-Za-z0-9_]{1,7}$/;
const clean = (k, v) => (STRINGS.has(k) ? String(v ?? '').slice(0, 7) : BOOLS.has(k) ? !!v : Number.isFinite(+v) ? +v : 0);
const sameV = (k, a, b) => (STRINGS.has(k) ? String(a) === String(b) : BOOLS.has(k) ? !!a === !!b : Math.abs((+a || 0) - (+b || 0)) < 1e-4);

export function emptyGameZones() { return { edits: {}, added: [], texts: {}, pop: {}, cycle: {} }; }

// From a saved project (or anything): only what makes sense stays
export function makeGameZones(data) {
  const z = emptyGameZones();
  if (!data || typeof data !== 'object') return z;
  for (const [key, e] of Object.entries(data.edits || {})) {
    const kind = String(key).split(':')[0];
    if (!VALUES[kind] || !e || typeof e !== 'object') continue;
    if (e.gone) { z.edits[key] = { gone: true }; continue; }
    const v = {};
    for (const k of VALUES[kind]) if (k in e) v[k] = clean(k, e[k]);
    if (Object.keys(v).length) z.edits[key] = v;
  }
  for (const e of Array.isArray(data.added) ? data.added : []) {
    if (!e || !VALUES[e.kind]) continue;
    const v = { uid: String(e.uid || newUid()), kind: e.kind };
    for (const k of VALUES[e.kind]) if (k in e) v[k] = clean(k, e[k]);
    if (e.kind === 'zone' && !(LABEL_RE.test(v.label) && LABEL_RE.test(v.name))) continue;
    z.added.push(v);
  }
  for (const [key, langs] of Object.entries(data.texts || {})) {
    if (!LABEL_RE.test(key) || !langs || typeof langs !== 'object') continue;
    const v = {};
    for (const { key: l } of GAME_LANGS) if (typeof langs[l] === 'string' && langs[l].trim()) v[l] = langs[l].slice(0, 60);
    if (Object.keys(v).length) z.texts[key.toUpperCase()] = v;
  }
  for (const [label, p] of Object.entries(data.pop || {})) {
    if (!LABEL_RE.test(label) || !p || typeof p !== 'object') continue;
    const v = {};
    if (Number.isInteger(p.type) && p.type >= 0 && p.type < POP_TYPES.length) v.type = p.type;
    if (Number.isFinite(p.dealer)) v.dealer = Math.max(0, Math.min(255, Math.round(p.dealer)));
    const g = {};
    for (const [k, n] of Object.entries(p.gangs || {})) if (/^\d$/.test(k) && Number.isFinite(n)) g[k] = Math.max(0, Math.min(255, Math.round(n)));
    if (Object.keys(g).length) v.gangs = g;
    if (Object.keys(v).length) z.pop[label.toUpperCase()] = v;
  }
  for (const [row, cols] of Object.entries(data.cycle || {})) {
    if (!/^\d+$/.test(row) || +row >= POP_ROWS || !cols || typeof cols !== 'object') continue;
    const v = {};
    for (const [c, n] of Object.entries(cols)) if (/^\d+$/.test(c) && +c < POP_COLUMNS.length && Number.isFinite(n)) v[c] = Math.max(0, Math.min(255, Math.round(n)));
    if (Object.keys(v).length) z.cycle[row] = v;
  }
  return z;
}
let seq = 0;
const newUid = () => 'gz' + Date.now().toString(36) + (++seq).toString(36);

// How many changes the project makes (0: nothing goes to the mod)
export function zonesCount(z) {
  if (!z) return 0;
  return Object.keys(z.edits || {}).length + (z.added || []).length + Object.keys(z.texts || {}).length + Object.keys(z.pop || {}).length
    + Object.values(z.cycle || {}).reduce((n, c) => n + Object.keys(c).length, 0);
}
// Only what is not empty, for the JSON of the project
export function zonesJSON(z) {
  if (!zonesCount(z)) return null;
  const out = {};
  for (const k of ['edits', 'texts', 'pop', 'cycle']) if (Object.keys(z[k] || {}).length) out[k] = z[k];
  if (z.added?.length) out.added = z.added;
  return out;
}
const clone = (z) => JSON.parse(JSON.stringify(z || emptyGameZones()));

// ---------------------------------------------------------------------------  the zones as the game will have them
export const zoneKey = (e) => `${e.kind}:${e.path}:${e.n}`;
// base: the zones of the game files (ui/gameZoneState.js); the list of the project: the game's ones with the changes, without the removed ones,
// then the new ones. Each one: { id, kind, ...values, orig (the game's entry, or null), edited, added }
export function effectiveZones(base, z) {
  const out = [];
  const edits = z?.edits || {};
  for (const e of base?.entries || []) {
    const key = zoneKey(e), ed = edits[key];
    if (ed?.gone) continue;
    out.push({ ...pick(e), ...(ed || {}), id: key, orig: e, edited: !!ed, added: false });
  }
  for (const a of z?.added || []) out.push({ ...a, id: a.uid, orig: null, edited: false, added: true });
  return out;
}
function pick(e) {
  const v = { kind: e.kind, path: e.path, n: e.n, mirror: e.mirror };
  for (const k of VALUES[e.kind]) if (k in e) v[k] = e[k];
  return v;
}
// The removed zones of the game (to list them and bring them back)
export function goneZones(base, z) {
  const edits = z?.edits || {};
  return (base?.entries || []).filter(e => edits[zoneKey(e)]?.gone);
}

// A changed zone: only the values that are not the game's are kept; a new zone keeps everything
export function setZone(z, zone, values) {
  const out = clone(z);
  if (zone.added) {
    const a = out.added.find(x => x.uid === zone.id);
    if (a) for (const [k, v] of Object.entries(values)) if (VALUES[a.kind].includes(k)) a[k] = clean(k, v);
    return out;
  }
  const key = zone.id, orig = zone.orig, ed = { ...(out.edits[key] || {}) };
  delete ed.gone;
  for (const [k, v] of Object.entries(values)) {
    if (!VALUES[orig.kind].includes(k)) continue;
    if (sameV(k, v, orig[k])) delete ed[k]; else ed[k] = clean(k, v);
  }
  if (Object.keys(ed).length) out.edits[key] = ed; else delete out.edits[key];
  return out;
}
export function addZone(z, data) {
  const out = clone(z), v = { uid: newUid(), kind: data.kind };
  for (const k of VALUES[data.kind]) if (k in data) v[k] = clean(k, data[k]);
  out.added.push(v);
  return { z: out, uid: v.uid };
}
export function removeZone(z, zone, base) {
  const out = clone(z);
  if (zone.added) out.added = out.added.filter(a => a.uid !== zone.id);
  else out.edits[zone.id] = { gone: true };
  return withoutLost(out, base);
}
// The name and the population of a label that no zone has any more, and that is not one of the game, would go into the mod for nothing
function withoutLost(out, base) {
  const left = effectiveZones(base, out).filter(e => e.kind === 'zone'), game = (base?.entries || []).filter(e => e.kind === 'zone'), up = (s) => String(s).toUpperCase();
  const labels = new Set([...left, ...game].map(e => up(e.label))), names = new Set([...left, ...game].map(e => up(e.name)));
  for (const k of Object.keys(out.texts)) if (!labels.has(k) && !base?.names?.has(k)) delete out.texts[k];
  for (const k of Object.keys(out.pop)) if (!names.has(k)) delete out.pop[k];
  return out;
}
// Back to the game's: one zone of the game (its edits and its removal), or a new one stays as it is
export function restoreZone(z, key, base) {
  const out = clone(z);
  delete out.edits[key];
  return withoutLost(out, base);
}

// ---------------------------------------------------------------------------  names
// The text of a key in a language: the project's, or the game's (base.names: key -> { en, fr... } read from its .gxt files)
export function nameOf(base, z, label, lang = 'en') {
  const k = String(label || '').toUpperCase(), own = z?.texts?.[k];
  return own?.[lang] || own?.en || base?.names?.get(k)?.[lang] || base?.names?.get(k)?.en || '';
}
export function setText(z, label, lang, text, gameText = '') {
  const out = clone(z), k = String(label).toUpperCase(), v = { ...(out.texts[k] || {}) };
  const s = String(text || '').trim();
  if (!s || (s === gameText && (lang === 'en' || !v.en))) delete v[lang];      // (with another name in English, the one of the game in this language has to be said)
  else v[lang] = s.slice(0, 60);
  if (Object.keys(v).length) out.texts[k] = v; else delete out.texts[k];
  return out;
}
// The navigation zone a point is in, as the game finds it: the smallest box that has it (width + length; the first one when equal)
export function navAt(zones, x, y, z = null) {
  let best = null, size = Infinity;
  for (const e of zones) {
    if (e.kind !== 'zone' || (e.type !== 0 && e.type !== 1)) continue;
    if (!inNav(e, x, y, z)) continue;
    const s = navSize(e);
    if (s < size) { best = e; size = s; }
  }
  return best;
}
// A label of 7 letters at most that no zone has: Z + the tag of the mod + a number
export function freeLabel(zones, z, tag) {
  const used = new Set(zones.filter(e => e.kind === 'zone').flatMap(e => [String(e.name).toUpperCase(), String(e.label).toUpperCase()]));
  for (const k of Object.keys(z?.texts || {})) used.add(k);
  for (let i = 1; i < 1296; i++) {
    const l = ('Z' + String(tag).slice(0, 4) + i.toString(36).padStart(2, '0')).toUpperCase();
    if (!used.has(l)) return l;
  }
  return null;
}

// ---------------------------------------------------------------------------  population
// The population of a zone: the project's change on the one of the game (base.pop: label -> { type, dealer, gangs[10] })
export function popOf(base, z, label) {
  const k = String(label || '').toUpperCase(), b = base?.pop?.get(k), own = z?.pop?.[k];
  const gangs = Array.from({ length: 10 }, (_, g) => own?.gangs?.[g] ?? b?.gangs?.[g] ?? 0);
  return { type: own?.type ?? b?.type ?? POP_DEFAULT, dealer: own?.dealer ?? b?.dealer ?? 0, gangs, own: !!own };
}
export const gamePop = (base, label) => {
  const b = base?.pop?.get(String(label || '').toUpperCase());
  return { type: b?.type ?? POP_DEFAULT, dealer: b?.dealer ?? 0, gangs: Array.from({ length: 10 }, (_, g) => b?.gangs?.[g] ?? 0) };
};
// what: 'type' | 'dealer' | gang number. A value equal to the game's is not kept
export function setPop(base, z, label, what, value) {
  const out = clone(z), k = String(label).toUpperCase(), g = gamePop(base, k), v = { ...(out.pop[k] || {}) };
  if (what === 'type' || what === 'dealer') { if (value === g[what]) delete v[what]; else v[what] = value; }
  else {
    const gangs = { ...(v.gangs || {}) };
    if (value === g.gangs[what]) delete gangs[what]; else gangs[what] = value;
    if (Object.keys(gangs).length) v.gangs = gangs; else delete v.gangs;
  }
  if (Object.keys(v).length) out.pop[k] = v; else delete out.pop[k];
  return out;
}
export function resetPop(z, label) { const out = clone(z); delete out.pop[String(label).toUpperCase()]; return out; }

// ---------------------------------------------------------------------------  popcycle.dat
export function cycleTable(baseTable, z) {
  if (!baseTable) return null;
  const t = new Uint8Array(baseTable), C = POP_COLUMNS.length;
  for (const [row, cols] of Object.entries(z?.cycle || {})) for (const [c, v] of Object.entries(cols)) t[+row * C + +c] = v;
  return t;
}
export function setCycle(baseTable, z, rows, col, value) {
  const out = clone(z), C = POP_COLUMNS.length;
  for (const row of rows) {
    const v = { ...(out.cycle[row] || {}) };
    if (baseTable && baseTable[row * C + col] === value) delete v[col]; else v[col] = value;
    if (Object.keys(v).length) out.cycle[row] = v; else delete out.cycle[row];
  }
  return out;
}
export function resetCycle(z, rows) { const out = clone(z); for (const r of rows) delete out.cycle[r]; return out; }

// ---------------------------------------------------------------------------  limits
// How many of each list of the game the zones fill (with the ones of the other mods of the game files), and how many the game has
export function zoneCounts(zones) {
  const c = { nav: 1, info: 1, attr: 0, tunnel: 0, mirror: 0, tcyc: 0, audioBox: 0, audioSphere: 0 };   // (1: the zone of the whole map the game makes itself)
  const infos = new Set();
  for (const e of zones) {
    if (e.kind === 'zone') {
      if (e.type === 0 || e.type === 1) { c.nav++; infos.add(String(e.name).toUpperCase()); }
    } else if (e.kind === 'cull') {
      if (e.mirror) { c.mirror++; continue; }
      if (e.flags & TUNNEL_BITS) c.tunnel++;
      if (e.flags & ~TUNNEL_BITS & 0xFFFF) c.attr++;
    } else if (e.kind === 'tcyc') c.tcyc++;
    else if (e.kind === 'auzo') { if (e.sphere) c.audioSphere++; else c.audioBox++; }
  }
  c.info += infos.size;
  return c;
}
export const overLimits = (counts) => Object.keys(LIMITS).filter(k => counts[k] > LIMITS[k]);

// The effects a zone has that the editor edits, and the other bits (kept as they are)
export const knownEffects = EFFECTS.filter(e => e.ok);
export const otherBits = (flags) => (flags & 0xFFFF) & ~knownEffects.reduce((m, e) => m | e.bit, 0);

// ---------------------------------------------------------------------------  new zones and their boxes
// A new zone over a rectangle of the map at height z, with what a zone of its kind starts with
export function newZone(kind, xa, ya, xb, yb, z) {
  const x1 = Math.round(Math.min(xa, xb)), x2 = Math.round(Math.max(xa, xb)), y1 = Math.round(Math.min(ya, yb)), y2 = Math.round(Math.max(ya, yb));
  z = Math.round(z);
  if (kind === 'cull') return { kind, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, cz: z + 10, ax: (x2 - x1) / 2, ay: 0, bx: 0, by: (y2 - y1) / 2, z1: z - 5, z2: z + 30, flags: 0x0008 };
  if (kind === 'auzo') return { kind, name: 'zone', sound: 0, on: true, sphere: false, x1, y1, z1: z - 5, x2, y2, z2: z + 40 };
  if (kind === 'tcyc') return { kind, x1, y1, z1: z - 10, x2, y2, z2: z + 60, farClip: 0, extra: 0, strength: 100, falloff: 100, lod: 1 };
  return { kind: 'zone', x1, y1, z1: Math.min(-50, z - 50), x2, y2, z2: Math.max(900, z + 200), type: 0, level: 0, name: '', label: '' };
}
// The game has no room for one more zone of this kind
export function noRoomFor(kind, zones) {
  const c = zoneCounts(zones);
  return kind === 'zone' ? c.nav >= LIMITS.nav || c.info >= LIMITS.info : kind === 'cull' ? c.attr >= LIMITS.attr : kind === 'tcyc' ? c.tcyc >= LIMITS.tcyc : c.audioBox >= LIMITS.audioBox;
}
// The new zone into the changes z: a navigation one takes a label of its own, the level of the zone it is in and a name. zones: the ones there are;
// tag: of the mod. { z, uid }, or null when there is no free label
export function placeZone(z, zones, d, at, tag, name) {
  if (d.kind !== 'zone') return addZone(z, d);
  const label = freeLabel(zones, z, tag);
  if (!label) return null;
  const near = navAt(zones, (d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2, at), r = addZone(z, { ...d, name: label, label, level: near?.level ?? 0 });
  return { z: setText(r.z, label, 'en', name), uid: r.uid };
}
// A zone that shares its name with others gets one of its own, with the same texts to begin with; null when there is no free label
export function ownName(base, z, zones, zone, tag) {
  const label = freeLabel(zones, z, tag);
  if (!label) return null;
  const texts = GAME_LANGS.map(({ key: l }) => [l, nameOf(base, z, zone.label, l)]);
  let out = setZone(z, zone, { label });
  for (const [l, s] of texts) if (s) out = setText(out, label, l, s);
  return out;
}
export const zoneSoundName = (s) => String(s).replace(/[^\w]/g, '').slice(0, 7);
// The box of an effects zone: its middle, width, length and turn (degrees), and the vectors the file keeps from them (a parallelogram that was not a
// rectangle becomes one)
export const cullShape = (e) => ({ cx: e.cx, cy: e.cy, w: 2 * Math.hypot(e.ax, e.ay), l: 2 * Math.hypot(e.bx, e.by), rot: Math.atan2(e.ay, e.ax) * 180 / Math.PI });
export function cullVectors({ w, l, rot }) {
  const a = rot * Math.PI / 180, x = Math.max(1, w) / 2, y = Math.max(1, l) / 2;
  return { ax: r2(x * Math.cos(a)), ay: r2(x * Math.sin(a)), bx: r2(-y * Math.sin(a)), by: r2(y * Math.cos(a)) };
}

export { boxOf };
