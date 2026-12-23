// SPDX-License-Identifier: MPL-2.0
// Universal import: detects the file format on its own (any extension)
// and returns the objects, texture/text swaps, vehicles, removed buildings and cameras.
//
// Formatos reconhecidos:
//   - Pawn code (CreateObject, CreateDynamicObject, SetObjectMaterial[Text], RemoveBuildingForPlayer,
//     vehicles, cameras): Map Construction, Texture Studio, Fusez, exports in general
//   - SQLite database (saved maps from Texture Studio and similar editors)
//   - SA Map Studio project (.json) and JSON object lists
//   - MTA map (.map, XML)
//   - GTA text IPL and binary IPL ("bnry")
//   - loose lines "model x y z rx ry rz"
//   - timecyc.dat and its variants (the day cycle of the game: Singleplayer)
//   - the zone files of the game (info.zon, map.zon, IPLs with zones, popcycle.dat) and the zone script of a mod of the editor (Singleplayer)
//   - squares of the radar (Singleplayer): radarNN.txd, a TXD or an IMG with them, pictures named radarNN (read by ui/radarImport.js)
import { readTimecycFile } from '../formats/timecyc.js';
import { radarFileKind, tileOfName } from '../formats/radarTiles.js';
import { radarUsed } from './radar.js';
import { parsePwn, isVehicleModel } from './pwn.js';
import { normalizeMaterial, formatColor, parseColor, decodePawnString, MAX_MATERIAL_INDEX } from './materials.js';
import { tsPackedCells, tsTextSize, mtaVehicleColors } from './mapFormats.js';
import { parseIplText } from '../formats/text.js';
import { emptyTraffic, mergeTraffic, sameTraffic } from './trafficNet.js';
import { isBinaryIpl, parseIplBinary } from '../formats/iplbin.js';
import { zoneFileKind } from './gameZoneImport.js';

const empty = () => ({ format: '', name: '', objects: [], vehicles: [], actors: [], removed: [], labels: [], pickups: [], gangZones: [], checkpoints: [], mapIcons: [], textDraws: [], cameras: { shots: [], paths: [] }, camera: null, pwnHeader: '', rawPawn: '', spawn: null, notes: [] });

// Text: UTF-8 when valid, otherwise Windows-1252 (the Pawn default on Windows)
// The objects of SA-MP have the ids from 18631 up (the original game ends at 18630). Without SA-MP in the game folder the editor does not know them
export const SAMP_FIRST_ID = 18631;
export const sampInstalled = (gd) => !!gd && gd.models.has(SAMP_FIRST_ID);
// How many of the objects use a model of SA-MP that is not there because SA-MP is not installed
export function sampMissing(objects, gd, extra = 0) {
  if (!gd || sampInstalled(gd)) return 0;
  return extra + (objects || []).filter(o => o.model >= SAMP_FIRST_ID && !gd.models.has(o.model)).length;
}

export function decodeBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let start = 0;
  if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) start = 3;
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8.subarray(2));
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8.subarray(start)); }
  catch { return new TextDecoder('windows-1252').decode(u8.subarray(start)); }
}

const startsWith = (u8, ascii) => [...ascii].every((c, i) => u8[i] === c.charCodeAt(0));

// IPL quaternion (conjugated in GTA) -> rotation in degrees in SA-MP's ZXY order
export function iplQuatToEuler(qx, qy, qz, qw) {
  const x = -qx, y = -qy, z = -qz, w = qw;
  const m12 = 2 * (x * y - z * w), m22 = 1 - 2 * (x * x + z * z);
  const m31 = 2 * (x * z - y * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const m11 = 1 - 2 * (y * y + z * z), m21 = 2 * (x * y + z * w);
  const ex = Math.asin(Math.max(-1, Math.min(1, m32)));
  let ey, ez;
  if (Math.abs(m32) < 0.9999999) { ey = Math.atan2(-m31, m33); ez = Math.atan2(-m12, m22); }
  else { ey = 0; ez = Math.atan2(m21, m11); }
  const deg = (r) => { let v = ((r * 180 / Math.PI) % 360 + 360) % 360; if (v > 359.9999) v = 0; return Math.round(v * 10000) / 10000; };
  return { rx: deg(ex), ry: deg(ey), rz: deg(ez) };
}

function fromIplInst(list, out) {
  for (const it of list) {
    const r = iplQuatToEuler(it.qx, it.qy, it.qz, it.qw);
    const interior = (it.interior | 0) & 0xff;
    out.objects.push({ model: it.id | 0, x: it.x, y: it.y, z: it.z, ...r, interior: interior > 0 && interior !== 13 ? interior : -1, world: -1, materials: [] });
  }
}

// ---------------------------------------------------------------- SQLite
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COLS = {
  model: ['model', 'modelid', 'objectmodel', 'objmodel', 'carmodel', 'vehiclemodel', 'vmodel', 'skin'],
  x: ['x', 'xpos', 'posx', 'positionx', 'spawnx', 'carspawnx', 'px', 'ox'],
  y: ['y', 'ypos', 'posy', 'positiony', 'spawny', 'carspawny', 'py', 'oy'],
  z: ['z', 'zpos', 'posz', 'positionz', 'spawnz', 'carspawnz', 'pz', 'oz'],
  rx: ['rx', 'rxrot', 'rotx', 'rotationx', 'xrot', 'orx'],
  ry: ['ry', 'ryrot', 'roty', 'rotationy', 'yrot', 'ory'],
  rz: ['rz', 'rzrot', 'rotz', 'rotationz', 'zrot', 'orz', 'angle', 'a', 'rot', 'facing', 'carspawnfa', 'carspawna', 'spawna'],
  radius: ['radius', 'range', 'raio'],
  interior: ['interior', 'interiorid', 'int'],
  world: ['world', 'worldid', 'vw', 'virtualworld', 'dimension'],
  stream: ['streamdistance', 'streamdist', 'sd'],
  draw: ['drawdistance', 'drawdist', 'dd'],
  c1: ['color1', 'col1', 'carcolor1', 'c1'],
  c2: ['color2', 'col2', 'carcolor2', 'c2'],
};
function findCol(columns, key) {
  const n = columns.map(norm);
  for (const want of COLS[key]) { const i = n.indexOf(want); if (i >= 0) return i; }
  return -1;
}
const numList = (v) => String(v ?? '').split(/[\s,;|]+/).filter(Boolean).map(t => parseColor(t));

function fromSqlite(tables, out) {
  let skippedTextures = 0, skippedColors = 0;
  for (const [name, t] of Object.entries(tables)) {
    const c = t.columns;
    const ci = Object.fromEntries(Object.keys(COLS).map(k => [k, findCol(c, k)]));
    if (ci.model < 0 || ci.x < 0 || ci.y < 0 || ci.z < 0) continue;
    const lname = name.toLowerCase();
    const isRemoved = /remov|delet|building/.test(lname) && ci.rx < 0;
    const isVehicle = /veh|car/.test(lname);
    const n = c.map(norm);
    const col = (re) => n.findIndex(x => re.test(x));
    const texCol = col(/^textureindex$|^textures?$|^tex$/), colorCol = col(/^colorindex$|^colors?$/);
    const useText = col(/^usetext$/), textCol = col(/^objecttext$|^text$/), faceCol = col(/^fontface$|^font$/);
    const msizeCol = col(/^fontsize$|^materialsize$/), tsizeCol = col(/^textfontsize$/), boldCol = col(/^fontbold$|^bold$/);
    const fcolCol = col(/^fontcolor$/), bcolCol = col(/^backcolor$/), alignCol = col(/^alignment$|^align$/), pjCol = col(/^carpaintjob$|^paintjob$/);
    for (const row of t.rows) {
      const g = (i, d = 0) => (i >= 0 && row[i] !== null && row[i] !== undefined && row[i] !== '' ? +row[i] : d);
      const base = { model: g(ci.model) | 0, x: g(ci.x), y: g(ci.y), z: g(ci.z) };
      if (!base.model) continue;
      if (isRemoved) { out.removed.push({ ...base, radius: g(ci.radius, 0.25) || 0.25 }); continue; }
      if (isVehicle || (isVehicleModel(base.model) && ci.rx < 0)) {
        // Texture Studio keeps no paintjob as 3 (the game's "none")
        const pj = g(pjCol, -1) | 0;
        out.vehicles.push({ ...base, rz: g(ci.rz), color1: g(ci.c1, -1) | 0, color2: g(ci.c2, -1) | 0, respawn: -1, paintjob: pj >= 0 && pj <= 2 ? pj : -1 });
        continue;
      }
      const obj = { ...base, rx: g(ci.rx), ry: g(ci.ry), rz: g(ci.rz), interior: g(ci.interior, -1) | 0, world: g(ci.world, -1) | 0,
        streamDist: Math.max(0, g(ci.stream)), drawDist: Math.max(0, g(ci.draw)), materials: [] };
      // Colors by index (list of 16 ARGB values). Texture Studio keeps the list in a packed form of its own: only an empty one is known
      const packedColors = colorCol >= 0 ? tsPackedCells(row[colorCol]) : null;
      if (packedColors !== null) { if (packedColors) skippedColors++; }
      else if (colorCol >= 0) numList(row[colorCol]).slice(0, MAX_MATERIAL_INDEX + 1).forEach((v, i) => {
        if (v) obj.materials.push(normalizeMaterial({ index: i, model: -1, txd: 'none', texture: 'none', color: formatColor(v) }));
      });
      const packedTex = texCol >= 0 ? tsPackedCells(row[texCol]) : null;
      if (packedTex !== null ? packedTex > 0 : texCol >= 0 && numList(row[texCol]).some(v => v)) skippedTextures++;
      // Texture Studio text (goes in index 0): its size is a position in the list of sizes and the line breaks are written as \n
      if (textCol >= 0 && row[textCol] && (useText < 0 || +row[useText])) {
        obj.materials = obj.materials.filter(m => m.index !== 0);
        obj.materials.push(normalizeMaterial({ kind: 'text', index: 0, text: decodePawnString(String(row[textCol])),
          size: msizeCol >= 0 ? tsTextSize(g(msizeCol, 90)) : 90, font: faceCol >= 0 && isNaN(+row[faceCol]) ? row[faceCol] : 'Arial',
          fontSize: tsizeCol >= 0 ? g(tsizeCol, 24) : 24, bold: g(boldCol, 1), fontColor: fcolCol >= 0 ? formatColor(parseColor(row[fcolCol])) : '0xFFFFFFFF',
          backColor: bcolCol >= 0 ? formatColor(parseColor(row[bcolCol])) : '0', align: g(alignCol, 0) }));
      }
      out.objects.push(obj);
    }
  }
  if (skippedColors) out.notes.push(`${skippedColors} objetos têm cores na lista interna do Texture Studio, que o editor não lê. Para trazer as cores, exporte o mapa como .pwn no Texture Studio (/export) e importe esse arquivo.`);
  if (skippedTextures) out.notes.push(`${skippedTextures} objetos usam texturas pela lista interna do Texture Studio, que não vem no banco. Para trazer as texturas, exporte o mapa como .pwn no Texture Studio (/export) e importe esse arquivo.`);
}

// ---------------------------------------------------------------- MTA (.map)
// MTA color ("#RRGGBB", "#RRGGBBAA" or "r,g,b,a") to RRGGBBAA
function mtaColor(v, def = 0xFFFFFFFF) {
  const s = String(v ?? '').trim();
  let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return ((parseInt(m[1], 16) << 8) | (m[2] ? parseInt(m[2], 16) : 255)) >>> 0;
  m = s.split(',').map(t => parseInt(t, 10));
  if (m.length >= 3 && m.slice(0, 3).every(Number.isFinite)) return (((m[0] & 255) << 24) | ((m[1] & 255) << 16) | ((m[2] & 255) << 8) | (Number.isFinite(m[3]) ? m[3] & 255 : 255)) >>> 0;
  return def;
}

function fromMta(text, out) {
  const CHARS = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  const plain = (v) => v.replace(/&(?:(amp|quot|apos|lt|gt)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (m, n, d, h) => (n ? CHARS[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10FFFF, d ? +d : parseInt(h, 16)))));
  const attrs = (s) => { const o = {}; for (const m of s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) o[m[1].toLowerCase()] = plain(m[2]); return o; };
  const PICKUP_MODELS = { health: 1240, armor: 1242, armour: 1242 };
  for (const m of text.matchAll(/<\s*(object|removeworldobject|vehicle|ped|pickup|marker|blip|radararea)\b([^>]*)>/gi)) {
    const kind = m[1].toLowerCase(), a = attrs(m[2]);
    const p = { x: +a.posx || 0, y: +a.posy || 0, z: +a.posz || 0 };
    const world = a.dimension !== undefined ? (+a.dimension | 0) : -1;
    const interior = a.interior !== undefined ? (+a.interior | 0) : -1;
    if (kind === 'object') out.objects.push({ model: +a.model | 0, ...p, rx: +a.rotx || 0, ry: +a.roty || 0, rz: +a.rotz || 0, interior: a.interior ? (+a.interior || -1) : -1, world, materials: [] });
    else if (kind === 'vehicle') {
      const [color1, color2] = mtaVehicleColors(a.color);
      const pj = a.paintjob !== undefined ? +a.paintjob | 0 : -1;
      out.vehicles.push({ model: +a.model | 0, ...p, rz: +a.rotz || 0, color1, color2, respawn: -1, paintjob: pj >= 0 && pj <= 2 ? pj : -1 });
    }
    else if (kind === 'ped') out.actors.push({ skin: +a.model | 0, ...p, rz: +a.rotz || +a.rotation || 0, world, interior });
    else if (kind === 'pickup') {
      const t = String(a.type || '').toLowerCase();
      out.pickups.push({ model: PICKUP_MODELS[t] || (+a.model | 0) || 1239, type: 2, ...p, world, interior });
    } else if (kind === 'marker') out.checkpoints.push({ ...p, size: +a.size || 2, world, interior });
    else if (kind === 'blip') out.mapIcons.push({ ...p, type: +a.icon | 0, color: a.color ? mtaColor(a.color, 0) | 0 : 0, style: 0, world, interior });
    else if (kind === 'radararea') {
      const w = +a.sizex || 0, h = +a.sizey || 0;
      // (the editor of MTA and the export write the name between parentheses: radararea (Name) (1))
      out.gangZones.push({ name: /^radararea \((.+)\) \(\d+\)$/i.exec(a.id || '')?.[1] || (/^radararea \(\d+\)$/i.test(a.id || '') ? '' : a.id) || 'Zona', minx: Math.min(p.x, p.x + w), maxx: Math.max(p.x, p.x + w),
        miny: Math.min(p.y, p.y + h), maxy: Math.max(p.y, p.y + h), color: mtaColor(a.color, 0x33AA3390) });
    } else {
      out.removed.push({ model: +a.model | 0, ...p, radius: +a.radius || 0.25 });
      if (+a.lodmodel) out.removed.push({ model: +a.lodmodel | 0, ...p, radius: +a.radius || 0.25 });
    }
  }
}

// ---------------------------------------------------------------- JSON
// What only the project files have, besides the items every format brings
const EXTRA_LISTS = ['spawns', 'doors', 'customModels', 'retex', 'races', 'vegRemoved', 'waters', 'areas', 'bounds', 'sequences'];
const EXTRA_SETS = ['handling', 'weapons', 'drawDist', 'traffic', 'timecyc', 'gameZones'];

function fromJson(data, out) {
  const list = (v) => (Array.isArray(v) ? v : []);
  if (Array.isArray(data)) data = { objects: data };
  if (data.name) out.name = String(data.name);
  if (data.pwnHeader) out.pwnHeader = String(data.pwnHeader);
  if (data.rawPawn) out.rawPawn = String(data.rawPawn);
  if (data.server === 'samp' || data.server === 'omp') out.server = data.server;     // (the server chosen in the Export window)
  if (data.camera) out.camera = data.camera;
  if (data.cameras) out.cameras = data.cameras;
  if (data.media && Array.isArray(data.media.paths) && data.media.paths.length) out.media = data.media;   // (the camera paths of the videos)
  out.objects = list(data.objects || data.Objects).filter(o => o && (o.model ?? o.modelid ?? o.ModelID) !== undefined)
    .map(o => ({ ...o, model: +(o.model ?? o.modelid ?? o.ModelID) | 0, x: +(o.x ?? o.posX ?? o.xPos) || 0, y: +(o.y ?? o.posY ?? o.yPos) || 0, z: +(o.z ?? o.posZ ?? o.zPos) || 0,
      rx: +(o.rx ?? o.rotX ?? o.rxRot) || 0, ry: +(o.ry ?? o.rotY ?? o.ryRot) || 0, rz: +(o.rz ?? o.rotZ ?? o.rzRot) || 0, materials: o.materials || [] }));
  out.vehicles = list(data.vehicles || data.Vehicles);
  out.actors = list(data.actors || data.Actors);
  out.removed = list(data.removed || data.Removed);
  out.labels = list(data.labels || data.Labels);
  out.pickups = list(data.pickups || data.Pickups);
  out.gangZones = list(data.gangZones || data.GangZones);
  out.checkpoints = list(data.checkpoints || data.Checkpoints);
  out.mapIcons = list(data.mapIcons || data.MapIcons);
  out.textDraws = list(data.textDraws || data.TextDraws);
  // The spawn point, the doors, the models of its own, the races, the recordings of the NPCs and the game data a project changes
  for (const k of EXTRA_LISTS) out[k] = list(data[k]);
  if (data.recordings && typeof data.recordings === 'object') out.recordings = data.recordings;
  for (const k of ['world', 'handling', 'weapons', 'drawDist', 'traffic', 'timecyc', 'gameZones']) if (data[k] && typeof data[k] === 'object' && !Array.isArray(data[k])) out[k] = data[k];
  if (data.radar && typeof data.radar === 'object' && radarUsed(data.radar)) { out.radar = data.radar; if (data.radarPics && typeof data.radarPics === 'object') out.radarPics = data.radarPics; }
  // the reference images (editor only), with their pictures
  if (Array.isArray(data.refImages) && data.refImages.length && data.refPics && typeof data.refPics === 'object') { out.refImages = data.refImages; out.refPics = data.refPics; }
}

// ---------------------------------------------------------------- day cycle of the game (timecyc.dat, Singleplayer)
// A file of the colors of the sky by weather and hour: its table (timecycFile), or why San Andreas cannot use it (timecycWhy). Only a file
// with that name, or one that is clearly one (the rows of San Andreas, or the ones of Vice City), so a list of objects is never taken for it
function timecycOf(text, filename) {
  const named = /^timecyc[^/\\]*\.dat$/i.test(String(filename).split(/[\\/]/).pop());
  const file = readTimecycFile(text);
  if (file.ok || named || file.why === 'vc') return file;
  return null;
}

// ---------------------------------------------------------------- loose lines
function fromLooseLines(text, out, gd) {
  for (const line of text.split(/\r?\n/)) {
    let comment = '';
    const idxLineCmt = line.indexOf('//');
    const idxBlockCmt = line.indexOf('/*');
    if (idxLineCmt >= 0) {
      comment = line.slice(idxLineCmt + 2).replace(/\r$/, '').trim();
    } else if (idxBlockCmt >= 0) {
      const endBlock = line.indexOf('*/', idxBlockCmt + 2);
      comment = (endBlock >= 0 ? line.slice(idxBlockCmt + 2, endBlock) : line.slice(idxBlockCmt + 2)).replace(/\r$/, '').trim();
    }
    const cleanLine = idxLineCmt >= 0 ? line.slice(0, idxLineCmt) : (idxBlockCmt >= 0 ? line.slice(0, idxBlockCmt) : line);
    const rawMatches = cleanLine.match(/-?\d+(?:\.\d+)?/g) || [];
    const n = rawMatches.map(Number);
    if (n.length < 7 || !Number.isInteger(n[0])) continue;
    if (gd && !gd.models.has(n[0])) { if (n[0] >= SAMP_FIRST_ID) out.sampSkipped = (out.sampSkipped || 0) + 1; continue; }
    const raw = {
      x: rawMatches[1], y: rawMatches[2], z: rawMatches[3],
      rx: rawMatches[4], ry: rawMatches[5], rz: rawMatches[6],
      drawDist: rawMatches[7] || undefined,
    };
    out.objects.push({ model: n[0], x: n[1], y: n[2], z: n[3], rx: n[4], ry: n[5], rz: n[6], comment, raw, materials: [] });
  }
}

// ---------------------------------------------------------------- entrada
// bytes: ArrayBuffer/Uint8Array. readSqlite(bytes) -> {tables} (done by the server)
export async function importAny(bytes, { filename = '', gd = null, readSqlite = null } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = empty();
  if (startsWith(u8, 'SQLite format 3')) {
    out.format = 'Banco SQLite';
    if (!readSqlite) { out.notes.push('Não consegui abrir o banco SQLite.'); return out; }
    const res = await readSqlite(u8);
    if (!res.ok) { out.notes.push(res.error || 'Não consegui abrir o banco SQLite.'); return out; }
    fromSqlite(res.tables, out);
    return finish(out);
  }
  if (startsWith(u8, 'bnry')) {
    out.format = 'IPL binário';
    const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    if (isBinaryIpl(buf)) { const r = parseIplBinary(buf); fromIplInst(r.inst, out); for (const c of r.cars) out.vehicles.push({ model: c.id, x: c.x, y: c.y, z: c.z, rz: c.angle * 180 / Math.PI, color1: -1, color2: -1, respawn: -1 }); }
    return finish(out);
  }
  if (startsWith(u8, 'PK\x03\x04')) return importZip(u8, { gd, readSqlite });
  // the zone script of a mod of the editor (its changes are kept at its end)
  if (/\.cs$/i.test(filename) && u8.length < 4e6 && zoneFileKind(filename, u8) === 'script') {
    out.format = 'Zonas do jogo';
    out.gameZoneFiles = [{ name: filename, bytes: u8 }];
    return finish(out);
  }
  if (/\.cs$/i.test(filename)) return out;
  // squares of the radar: TXDs and IMGs with them, and pictures named after a square
  const radar = radarFileKind(filename, u8);
  if (radar === 'txd' || (radar === 'img' && imgHasRadar(u8)) || (radar === 'picture' && tileOfName(String(filename).split(/[\\/]/).pop()) >= 0)) {
    out.format = 'Radar do jogo';
    out.radarFiles = [{ name: filename, bytes: u8 }];
    return out;
  }
  if (radar) return out;
  if (startsWith(u8, '7z') || startsWith(u8, 'Rar!')) {
    out.format = 'Arquivo compactado';
    out.notes.push('Arquivos 7z e rar não podem ser abertos aqui. Extraia e importe o arquivo de dentro, ou compacte em .zip.');
    return out;
  }
  const text = decodeBytes(u8);
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      fromJson(JSON.parse(trimmed), out);
      out.format = 'JSON';
      const count = out.objects.length + out.vehicles.length + out.actors.length + out.removed.length +
                    out.labels.length + out.pickups.length + out.gangZones.length + out.textDraws.length +
                    out.checkpoints.length + out.mapIcons.length +
                    EXTRA_LISTS.reduce((sum, k) => sum + (out[k]?.length || 0), 0) + EXTRA_SETS.reduce((sum, k) => sum + Object.keys(out[k] || {}).length, 0) +
                    (out.cameras?.shots?.length || 0) + (out.cameras?.paths?.length || 0) + (out.radar ? 1 : 0) + (out.refImages?.length || 0) + (out.media?.paths?.length || 0);
      if (count > 0) return finish(out);
    } catch { /* not JSON */ }
  }
  if (/<\s*(object|removeWorldObject|vehicle|ped|pickup|marker|blip|radararea)\b[^>]*\bpos[XYZ]\s*=/i.test(text) && /<\s*map\b|<\s*\/\s*(object|vehicle|ped)\b|\/>/i.test(text)) {
    out.format = 'Mapa do MTA';
    fromMta(text, out);
    return finish(out);
  }
  // zone files of the game: a game IPL (with its buildings) brings only its zones; another IPL brings its zones and its objects
  const zones = zoneFileKind(filename, text);
  if (zones) {
    out.gameZoneFiles = [{ name: filename, text }];
    out.format = zones === 'popcycle' ? 'popcycle.dat' : 'Zonas do jogo';
    const base = String(filename).replace(/\\/g, '/').split('/').pop().toLowerCase();
    const gameFile = /\.zon$/i.test(base) || (gd?.iplOrder || []).some(p => p.split('/').pop().toLowerCase() === base);
    if (zones === 'popcycle' || gameFile || !/^\s*(inst|cars)\s*$/im.test(text)) return finish(out);
  }
  const pwn = parsePwn(text);
  if (pwn.objects.length + pwn.vehicles.length + (pwn.actors?.length || 0) + pwn.removed.length +
      (pwn.labels?.length || 0) + (pwn.pickups?.length || 0) + (pwn.gangZones?.length || 0) +
      (pwn.checkpoints?.length || 0) + (pwn.mapIcons?.length || 0) +
      (pwn.textDraws?.length || 0) + (pwn.areas?.length || 0) + (pwn.bounds?.length || 0) + (pwn.sequences?.length || 0) + pwn.cameras.shots.length + pwn.cameras.paths.length) {
    Object.assign(out, pwn, { format: 'Código Pawn', notes: [...(pwn.exprNotes || [])] });
    delete out.exprNotes;
    // The server of the code: <open.mp> is an open.mp script; <a_samp> without <open.mp> (not even a #tryinclude, which serves both, as in
    // the include the editor exports) and without an open.mp NPC is a SA-MP one; the import then keeps it for the Export window
    const has = (re) => re.test(text);
    if (has(/^\s*#\s*include\s*<open\.mp>/m)) out.server = 'omp';
    else if (has(/^\s*#\s*include\s*<a_samp>/m) && !has(/^\s*#\s*tryinclude\s*<open\.mp>/m) && !(out.actors || []).some(a => a.npc)) out.server = 'samp';
    return finish(out);
  }
  if (/^\s*(inst|cars)\s*$/im.test(text)) {
    out.format = 'IPL';
    const r = parseIplText(text);
    fromIplInst(r.inst, out);
    for (const c of r.cars) if (Number.isFinite(c.id) && c.id > 0) out.vehicles.push({ model: c.id, x: c.x, y: c.y, z: c.z, rz: c.angle || 0, color1: -1, color2: -1, respawn: -1 });
    if (out.objects.length || out.vehicles.length) return finish(out);
  }
  const sky = timecycOf(text, filename);
  if (sky) {
    out.format = 'timecyc.dat';
    if (sky.ok) out.timecycFile = { kind: sky.kind, table: sky.table, hours24: !!sky.hours24 };
    else out.timecycWhy = sky.why;
    return finish(out);
  }
  out.format = 'Lista de objetos';
  fromLooseLines(text, out, gd);
  if (!out.objects.length) out.format = '';
  return finish(out, filename);
}

// An IMG archive (VER2) with squares of the radar in it
function imgHasRadar(u8) {
  if (u8.length < 8) return false;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = dv.getUint32(4, true), dec = new TextDecoder('latin1');
  for (let i = 0; i < n && 8 + i * 32 + 32 <= u8.length; i++) {
    const name = dec.decode(u8.subarray(8 + i * 32 + 8, 8 + i * 32 + 32)).replace(/\0.*$/, '');
    if (tileOfName(name) >= 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------- ZIP
// Reads the .zip central directory, decompresses each recognized file (stored or deflate)
// and merges the items from all of them into a single result.
const ZIP_EXT = /\.(pwn|p|inc|txt|ipl|map|json|db|sqlite|zon|cs)$/i;
const RADAR_IN_ZIP = /(^|\/)radar\d{1,3}\.(txd|png|jpe?g|bmp|webp|gif)$/i;     // (the squares of the radar of a mod)
export async function unzipEntries(u8, all = false) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return [];
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = [];
  for (let k = 0; k < count && p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/') || !(all || ZIP_EXT.test(name) || /(^|\/)(timecyc[^/]*|popcycle)\.dat$/i.test(name) || RADAR_IN_ZIP.test(name)) || dv.getUint32(local, true) !== 0x04034b50) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.subarray(start, start + csize);
    try {
      if (method === 0) files.push({ name, bytes: data.slice() });
      else if (method === 8) {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        files.push({ name, bytes: new Uint8Array(await new Response(stream).arrayBuffer()) });
      }
    } catch { /* a damaged file: left out */ }
  }
  return files;
}

async function importZip(u8, opts) {
  const out = empty();
  out.format = 'Arquivo .zip';
  const files = await unzipEntries(u8);
  const used = [];
  for (const f of files) {
    const r = await importAny(f.bytes, { ...opts, filename: f.name });
    if (r.radarFiles) { (out.radarFiles ||= []).push(...r.radarFiles); continue; }
    if (r.gameZoneFiles) { (out.gameZoneFiles ||= []).push(...r.gameZoneFiles); if (!r.objects.length && !r.vehicles.length) { used.push(`${f.name} (${r.format})`); continue; } }
    if (r.timecycFile || r.timecycWhy) {
      // the file the game reads wins over its other versions in the same .zip (timecycp.dat, timecyc_24h.dat)
      const own = /(^|\/)timecyc\.dat$/i.test(f.name);
      if (r.timecycFile && (!out.timecycFile || own)) { out.timecycFile = r.timecycFile; delete out.timecycWhy; }
      else if (!out.timecycFile && !out.timecycWhy) out.timecycWhy = r.timecycWhy;
      used.push(`${f.name} (${r.format})`);
      continue;
    }
    const keys = ['objects', 'vehicles', 'actors', 'removed', 'labels', 'pickups', 'gangZones', 'checkpoints', 'mapIcons', 'textDraws'];
    const n = [...keys, ...EXTRA_LISTS].reduce((sum, k) => sum + (r[k]?.length || 0), 0) + EXTRA_SETS.reduce((sum, k) => sum + Object.keys(r[k] || {}).length, 0)
      + (r.cameras?.shots?.length || 0) + (r.cameras?.paths?.length || 0) + (r.radar ? 1 : 0) + (r.refImages?.length || 0) + (r.media?.paths?.length || 0);
    if (!n) continue;
    if (r.radar && !out.radar) { out.radar = r.radar; out.radarPics = r.radarPics; }
    if (r.refImages) { (out.refImages ||= []).push(...r.refImages); out.refPics = { ...(out.refPics || {}), ...r.refPics }; }
    if (r.media) (out.media ||= { paths: [] }).paths.push(...r.media.paths);
    if (r.traffic && out.traffic && !sameTraffic(out.traffic, r.traffic)) out.notes.push('As ruas do outro projeto foram feitas sobre outros arquivos de trânsito e ficaram de fora.');
    for (const k of EXTRA_LISTS) if (r[k]?.length) (out[k] ||= []).push(...r[k]);
    for (const k of [...EXTRA_SETS, 'recordings', 'world']) if (r[k]) out[k] = k === 'traffic' ? mergeTraffic(out[k] || emptyTraffic(), r[k]) : { ...r[k], ...(out[k] || {}) };
    for (const k of keys) out[k].push(...(r[k] || []));
    if (r.cameras) { out.cameras.shots.push(...(r.cameras.shots || [])); out.cameras.paths.push(...(r.cameras.paths || [])); }
    if (!out.pwnHeader && r.pwnHeader) out.pwnHeader = r.pwnHeader;
    if (!out.name && r.name) out.name = r.name;
    if (!out.server && r.server) out.server = r.server;
    out.notes.push(...(r.notes || []));
    used.push(`${f.name} (${r.format || 'itens'})`);
  }
  if (used.length) out.notes.unshift(`Do .zip: ${used.join(', ')}`);
  else if (!out.radarFiles?.length) out.notes.push('Nenhum arquivo de mapa reconhecido dentro do .zip.');   // (the squares of the radar: ui/dialogs.js tells)
  return out;
}

function finish(out) {
  // Objects with a vehicle ID become vehicles
  const objs = [];
  for (const o of out.objects) {
    if (isVehicleModel(o.model)) out.vehicles.push({ model: o.model, x: o.x, y: o.y, z: o.z, rz: o.rz || 0, color1: -1, color2: -1, respawn: -1 });
    else objs.push(o);
  }
  out.objects = objs;
  return out;
}
