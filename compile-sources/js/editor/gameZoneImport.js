// SPDX-License-Identifier: MPL-2.0
// Game zones brought from files (Singleplayer): the zone files of San Andreas (data/info.zon, data/map.zon, the IPLs with zone, cull, tcyc and
// auzo sections, data/popcycle.dat) and the zone script of a mod of this editor, turned into the changes of a project (editor/gameZones.js) on
// the zones of the game folder (base: ui/gameZoneState.js). A file of the game is compared with the one the game reads: what is the same stays
// out, a line that changed is a changed zone, a line that is missing is a removed zone, a line more is a new zone. An IPL that is not one of the
// game brings new zones. The files of GTA III and Vice City have other lines, and are refused with the reason.
import { readZoneText, readPopcycle, POP_COLUMNS, POP_ROWS } from '../formats/gameZones.js';
import { zonesKept } from '../formats/cleoZones.js';
import { emptyGameZones, makeGameZones, valuesOf, zoneKey } from './gameZones.js';

const SECTION = /^[ \t]*(zone|cull|tcyc|auzo)[ \t]*\r?$/im;
const baseName = (p) => String(p).replace(/\\/g, '/').split('/').pop().toLowerCase();

// Whether a file is about game zones: { kind: 'text' | 'popcycle' | 'script' } or null
export function zoneFileKind(name, bytesOrText) {
  const n = baseName(name);
  if (typeof bytesOrText !== 'string') {
    if (zonesKept(bytesOrText)) return 'script';
    return null;
  }
  if (n === 'popcycle.dat') return 'popcycle';
  if (SECTION.test(bytesOrText)) return 'text';
  return null;
}

const canon = (kind, e) => valuesOf(kind).map(k => (typeof e[k] === 'number' ? Math.round(e[k] * 1000) : String(e[k] ?? ''))).join('|');

// Why a text file with zone sections is not of San Andreas (null when it is)
function notSa(text, entries) {
  // GTA III and Vice City: zone lines without the key of the text (9 numbers and words), cull boxes from corner to corner
  const zoneLines = /(^|\n)[ \t]*zone[ \t]*\r?\n([^\n]*)/i.exec(text);
  if (zoneLines && !entries.some(e => e.kind === 'zone')) {
    const first = zoneLines[2].split(/[\s,]+/).filter(Boolean);
    if (first.length && first[0].toLowerCase() !== 'end' && first.length < 10) return 'gta3vc';
  }
  const culls = entries.filter(e => e.kind === 'cull' && !e.mirror);
  if (culls.length >= 3) {
    const boxes = culls.filter(e => Math.abs(e.cx - (e.ax + e.bx) / 2) < 1.5 && Math.abs(e.cy - (e.ay + e.by) / 2) < 1.5 && (Math.abs(e.ax) > 50 || Math.abs(e.bx) > 50)).length;
    if (boxes > culls.length * 0.6) return 'gta3vc';
  }
  return null;
}

// files: [{ name, text } | { name, bytes }]. { zones (the changes), used: [names], refused: [{ name, why }], notes: [] }
export function zonesFromFiles(files, base) {
  const out = emptyGameZones(), used = [], refused = [], notes = [];
  const byName = new Map();
  for (const path of base?.files?.keys() || []) byName.set(baseName(path), path);
  for (const f of files) {
    const kind = zoneFileKind(f.name, f.text ?? f.bytes);
    if (kind === 'script') {
      const kept = zonesKept(f.bytes);
      const z = makeGameZones(kept);
      Object.assign(out.texts, z.texts); Object.assign(out.pop, z.pop);
      used.push(f.name);
      continue;
    }
    if (kind === 'popcycle') {
      const r = readPopcycle(f.text);
      if (!r.ok) { refused.push({ name: f.name, why: r.why }); continue; }
      if (!base?.cycle?.ok) { refused.push({ name: f.name, why: 'nobase' }); continue; }
      const C = POP_COLUMNS.length;
      for (let row = 0; row < POP_ROWS; row++) for (let c = 0; c < C; c++) {
        const v = r.table[row * C + c];
        if (v !== base.cycle.table[row * C + c]) (out.cycle[row] ||= {})[c] = v;
      }
      used.push(f.name);
      continue;
    }
    if (kind !== 'text') continue;
    const read = readZoneText(f.text, f.name);
    const why = notSa(f.text, read.entries);
    if (why) { refused.push({ name: f.name, why }); continue; }
    if (!read.entries.length) { refused.push({ name: f.name, why: 'empty' }); continue; }
    const gamePath = byName.get(baseName(f.name));
    if (!gamePath) {
      // an IPL that is not one of the game's: its zones are new
      let mirrors = 0;
      for (const e of read.entries) {
        if (e.kind === 'cull' && e.mirror) { mirrors++; continue; }
        const v = { kind: e.kind };
        for (const k of valuesOf(e.kind)) if (k in e) v[k] = e[k];
        out.added.push(v);
      }
      if (mirrors) notes.push({ name: f.name, why: 'mirror', n: mirrors });
      used.push(f.name);
      continue;
    }
    // a file of the game: compared with the one the game reads, kind by kind
    const mine = base.entries.filter(e => e.path === gamePath);
    for (const kind of ['zone', 'cull', 'tcyc', 'auzo']) {
      const A = mine.filter(e => e.kind === kind), B = read.entries.filter(e => e.kind === kind);
      const left = new Map();
      for (const e of B) { const c = canon(kind, e); if (!left.has(c)) left.set(c, []); left.get(c).push(e); }
      const restA = [], usedB = new Set();
      for (const e of A) {
        const list = left.get(canon(kind, e));
        if (list?.length) usedB.add(list.shift()); else restA.push(e);
      }
      const restB = B.filter(e => !usedB.has(e));
      // the ones that changed: in order, one for one; the game's ones left over were removed, the file's ones left over are new
      const fresh = restB.slice(restA.length);
      restA.forEach((e, i) => {
        const n = restB[i];
        if (!n) { out.edits[zoneKey(e)] = { gone: true }; return; }
        if (kind === 'cull' && n.mirror !== e.mirror) { out.edits[zoneKey(e)] = { gone: true }; return; }
        // (a box and a sphere are two kinds of line in the file: one takes the place of the other)
        if (kind === 'auzo' && !!n.sphere !== !!e.sphere) { out.edits[zoneKey(e)] = { gone: true }; fresh.push(n); return; }
        const v = {};
        for (const k of valuesOf(kind)) if (k in n && canon(kind, { [k]: n[k] }) !== canon(kind, { [k]: e[k] })) v[k] = n[k];
        if (Object.keys(v).length) out.edits[zoneKey(e)] = v;
      });
      for (const n of fresh) {
        if (n.kind === 'cull' && n.mirror) continue;
        const v = { kind: n.kind };
        for (const k of valuesOf(kind)) if (k in n) v[k] = n[k];
        out.added.push(v);
      }
    }
    used.push(f.name);
  }
  return { zones: makeGameZones(out), used, refused, notes };
}

// The changes of one project put into another: what the project already changes stays
export function mergeGameZones(into, from) {
  const a = makeGameZones(into), b = makeGameZones(from);
  for (const [k, v] of Object.entries(b.edits)) if (!a.edits[k]) a.edits[k] = v;
  const has = new Set(a.added.map(x => x.kind + canon(x.kind, x)));
  a.added.push(...b.added.filter(x => !a.added.some(y => y.uid === x.uid) && !has.has(x.kind + canon(x.kind, x))));
  for (const [k, v] of Object.entries(b.texts)) a.texts[k] = { ...v, ...(a.texts[k] || {}) };
  for (const [k, v] of Object.entries(b.pop)) if (!a.pop[k]) a.pop[k] = v;
  for (const [r, cols] of Object.entries(b.cycle)) a.cycle[r] = { ...cols, ...(a.cycle[r] || {}) };
  return a;
}
