// SPDX-License-Identifier: MPL-2.0
// The game zones of the game folder (Singleplayer): what the game reads from its data files (the ones of the Modloader mod that wins among
// the ones shown, or its own), and the zones of the project on them (editor/gameZones.js). Read once for each game data.
//   zone (data/info.zon, data/map.zon): names of the neighbourhoods and cities, kind of population
//   cull (data/maps/cull.ipl, data/maps/tunnels.ipl): zones of effects
//   auzo (data/audiozon.ipl): background sound
//   tcyc (in the map IPLs): light boxes, with the extra colors of the day cycle (data/timecyc.dat, weathers 21 and 22)
//   data/popcycle.dat: how many people and cars of each kind, by kind of zone, day and hour
//   data/script/main.scm: the population of each zone when a game starts (data/zonePop.js for the original one)
import { app } from './common.js';
import { normPath } from '../world/gameMods.js';
import { readZoneText, readPopcycle, scanMainScript, fromGameLetters, GAME_LANGS, LANG_PROBE } from '../formats/gameZones.js';
import { readGxt, keyHash } from '../editor/zones.js';
import { effectiveZones, zonesCount, navAt, popOf, cycleTable } from '../editor/gameZones.js';
import { POP_TYPES, POP_COLUMNS, popRow } from '../formats/gameZones.js';
import { pointInArea, areaZ } from '../editor/areas.js';
import { START_SCRIPT, START_POP } from '../data/zonePop.js';

let base = null, baseKey = '', reading = null;
const ZONE_FILES = /(^|\/)(cull|tunnels|audiozon)\.ipl$|\.zon$/i;

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// What tells the files apart (the game's own or the ones of mods): the game data and the mods its zone files come from
const FILES = ['data/info.zon', 'data/map.zon', 'data/maps/cull.ipl', 'data/maps/tunnels.ipl', 'data/maps/audiozon.ipl', 'data/popcycle.dat', 'data/script/main.scm'];
let gdSeq = 0;
const gdIds = new WeakMap();
const keyOf = (gd) => {
  if (!gd) return '';
  if (!gdIds.has(gd)) gdIds.set(gd, ++gdSeq);
  // (and the map files with light boxes a mod changes)
  const over = [...FILES, ...[...(gd.zoneTexts?.keys() || [])].map(normPath)].map(p => { const o = gd.fs?.over?.get(p); return o ? `${o.mod || ''}:${o.path || ''}:${o.sign || ''}` : ''; }).join('|');
  return `${gdIds.get(gd)}#${gd.iplOrder?.length || 0}#${gd.zoneTexts?.size || 0}#${over}`;
};

// The zones of the game data: { entries, files: Map(path -> { text, mod }), names, probe, pop, missions, cycle, cycleMod, scriptKnown }
export async function zonesBase(gd = app.gd) {
  if (!gd) return null;
  const key = keyOf(gd);
  if (base && baseKey === key) return base;
  if (reading?.key === key) return reading.promise;
  const promise = readBase(gd).then(out => { if (keyOf(gd) === key) { base = out; baseKey = key; app.emit?.('gameZones'); } return out; });
  reading = { key, promise };
  try { return await promise; } finally { if (reading?.promise === promise) reading = null; }
}
export const zonesBaseNow = () => (base && baseKey === keyOf(app.gd) ? base : null);

async function readBase(gd) {
  const files = new Map(), entries = [];
  const order = (gd.iplOrder || []).map(normPath);
  for (const p of ['data/info.zon', 'data/map.zon', 'data/maps/cull.ipl', 'data/maps/tunnels.ipl', 'data/maps/audiozon.ipl']) if (!order.includes(p)) order.push(p);
  const texts = new Map([...(gd.zoneTexts || new Map())].map(([p, t]) => [normPath(p), t]));
  for (const path of order) {
    let text = texts.get(path);
    if (text == null && ZONE_FILES.test(path)) text = await gd.fs.tryText(path);
    if (text == null) continue;
    const r = readZoneText(text, path);
    if (!r.entries.length) continue;
    files.set(path, { text, mod: gd.fs.over.get(path)?.mod || '' });
    entries.push(...r.entries);
  }
  // names of the zones in the languages of the game, and the first letters of a text to tell them apart in the game (the script of the mod)
  const keys = new Set(entries.filter(e => e.kind === 'zone').map(e => String(e.label).toUpperCase()));
  const names = new Map(), probe = {};
  for (const { key: lang, gxt } of GAME_LANGS) {
    let table = null;
    try { table = await readGxt(gd.fs, `text/${gxt}.gxt`); } catch { continue; }
    for (const k of keys) {
      const s = table.get(keyHash(k));
      if (s == null) continue;
      if (!names.has(k)) names.set(k, {});
      names.get(k)[lang] = fromGameLetters(s);
    }
    const p = table.get(keyHash(LANG_PROBE));
    if (p) probe[lang] = p.slice(0, 4);
  }
  // population when the game starts
  const labels = new Set(entries.filter(e => e.kind === 'zone' && (e.type === 0 || e.type === 1)).map(e => String(e.name).toUpperCase()));
  let pop = new Map(), missions = new Set(), scriptKnown = false;
  try {
    const bytes = new Uint8Array(await gd.fs.read('data/script/main.scm'));
    const scan = scanMainScript(bytes, labels);
    missions = scan.missions;
    if (bytes.length === START_SCRIPT.size && crc32(bytes) === START_SCRIPT.crc) {
      scriptKnown = true;
      for (const [k, v] of Object.entries(START_POP)) pop.set(k, { type: v[0], dealer: v[1], gangs: Array.from({ length: 10 }, (_, g) => v[2 + g] ?? 0) });
    } else {
      for (const [k, v] of scan.pop) pop.set(k, { type: v.type ?? 5, dealer: v.dealer ?? 0, gangs: v.gangs.map(g => g ?? 0) });
    }
  } catch { /* no script */ }
  let cycleText = null;
  try { cycleText = await gd.fs.text('data/popcycle.dat'); } catch { /* no file */ }
  const cycle = readPopcycle(cycleText ?? undefined);
  return { entries, files, names, probe, pop, missions, scriptKnown, cycle, cycleMod: gd.fs.over.get('data/popcycle.dat')?.mod || '' };
}

// The changes of the project (Singleplayer only)
export const projectZones = () => (app.project?.mode === 'sp' ? app.project.gameZones || null : null);

// The zones as the game will have them with the project (memo by the changes)
let memo = { key: '', list: [] };
export function zonesNow() {
  const b = zonesBaseNow();
  if (!b) return [];
  const z = projectZones(), key = `${baseKey}#${zonesCount(z) ? JSON.stringify(z) : ''}`;
  if (memo.key !== key) memo = { key, list: effectiveZones(b, z) };
  return memo.list;
}

// The light zones the project changes light the map too, in the editor and in the test (world/gameLight.js)
let lightKey = '';
export async function lightZones() {
  const z = projectZones(), vp = app.vp;
  if (!vp) return;
  const mine = [...(z?.added || []).filter(a => a.kind === 'tcyc'), ...Object.entries(z?.edits || {}).filter(([k]) => k.startsWith('tcyc:'))], key = mine.length ? JSON.stringify(mine) : '';
  if (key === lightKey && (!key || vp.lightBoxes)) return;
  lightKey = key;
  let boxes = null;
  if (key) {
    if (!await zonesBase().catch(() => null) || lightKey !== key) return;
    boxes = zonesNow().filter(e => e.kind === 'tcyc').map(e => ({ min: [Math.min(e.x1, e.x2), Math.min(e.y1, e.y2), Math.min(e.z1, e.z2)], max: [Math.max(e.x1, e.x2), Math.max(e.y1, e.y2), Math.max(e.z1, e.z2)],
      farClip: +e.farClip || 0, extra: e.extra | 0, strength: (+e.strength || 0) / 100, fade: Math.max(0.1, +e.falloff || 0) }));
  }
  vp.lightBoxes = boxes;
  if (vp.gameLight) { vp.gameLight.own = boxes; vp.gameLight.key = ''; }
  vp.requestRender?.();
}
// (the files of the game or of the mods changed)
export function lightZonesAgain() { lightKey = ''; if (app.vp) app.vp.lightBoxes = null; return lightZones(); }

// Changes the zones of the project: fn(changes) -> new changes. label: the name of the step of undo (a gesture on the map)
export function changeZones(fn, label = null) {
  const p = app.project;
  if (!p || p.mode !== 'sp') return;
  p.gameZones = fn(p.gameZones);
  p.touch('gameZones', label);
}

// How many people (kind 'ped') or cars ('car') the game keeps around a place at the hour the map shows, against the mean of all the kinds of
// zone at that hour: the kind of population of the zone there and the table of data/popcycle.dat, with the changes of the project (the
// moving traffic of the Traffic tool follows it). 1 when the files were not read
let densityMemo = { key: '', mean: null };
export function zoneDensity(x, y, kind) {
  const b = zonesBaseNow();
  if (!b?.cycle?.ok || app.project?.mode !== 'sp') return 1;
  const z = projectZones(), C = POP_COLUMNS.length, col = kind === 'ped' ? 0 : 1;
  const hour = app.vp?._env?.[1] ?? 12, slot = Math.max(0, Math.min(11, Math.floor(hour / 2)));
  const table = zonesCount(z) ? cycleTable(b.cycle.table, z) : b.cycle.table;
  const key = `${baseKey}#${slot}#${col}`;
  if (densityMemo.key !== key) {
    let sum = 0;
    for (let t = 0; t < POP_TYPES.length; t++) sum += b.cycle.table[popRow(t, 0, slot) * C + col];
    densityMemo = { key, mean: sum / POP_TYPES.length || 1 };
  }
  const nav = navAt(zonesNow(), x, y);
  const type = popOf(b, z, nav?.name).type;
  return table[popRow(type, 0, slot) * C + col] / densityMemo.mean * areaDensity(x, y, kind);
}
// The share an area of the project with the action "Density of cars and pedestrians" gives inside it while the player is there (ui/spInspector.js;
// 1 outside them): the first area with it that holds the place, as the script of the areas does (formats/cleoAreas.js)
function areaDensity(x, y, kind) {
  for (const a of app.project?.areas || []) {
    const act = (a.triggers || []).flatMap(tr => (tr.when === 'enter' || tr.when === 'stay' || tr.when === 'while' ? tr.actions : [])).find(c => c.type === 'density');
    if (!act || !pointInArea(a, x, y, a.shape === 'sphere' ? a.z : (areaZ(a)[0] + areaZ(a)[1]) / 2)) continue;
    return kind === 'ped' ? +act.peds || 0 : +act.cars || 0;
  }
  return 1;
}
