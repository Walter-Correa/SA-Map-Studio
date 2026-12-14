// SPDX-License-Identifier: MPL-2.0
// Export to the map formats of other editors: Texture Studio (.db, SQLite) and MTA:SA (.map, XML), each with the list of
// what the format does not keep. The tables and attributes are the ones the import of the editor reads (importers.js),
// so an exported map comes back the same in everything the format holds.
import { CAR_COLORS } from '../world/vehicleMods.js';
import { isText, keepsTexture, isNoneTexture, parseColor, FONTS } from './materials.js';

// ---------------------------------------------------------------- Texture Studio
// The lists of an object (16 textures, 16 colors) are kept packed: a header of 4 bytes with the length and one byte per
// cell, every byte with the high bit on. Only the empty list (all cells 0) is known for sure, so the export writes that one.
const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const byteOf = (ch) => { const c = ch.charCodeAt(0); if (c >= 0xa0 && c <= 0xff) return c; const i = CP1252_HIGH.indexOf(ch); return i >= 0 ? 0x80 + i : (c === 0xfffd ? 0x81 : c); };
// Cells that are not 0 in a packed list (the text the server reads as Windows-1252), or null when it is not one
export function tsPackedCells(v) {
  if (typeof v !== 'string' || v.length < 5) return null;
  const b = [...v].map(byteOf);
  if (b.some(x => x < 0x80 || x > 0xff)) return null;
  const len = ((b[0] & 127) << 21) | ((b[1] & 127) << 14) | ((b[2] & 127) << 7) | (b[3] & 127);
  if (len !== b.length) return null;
  return b.slice(4).filter(x => x !== 0x80).length;
}
const TS_EMPTY_LIST = [0x80, 0x80, 0x80, 0x94, ...new Array(16).fill(0x80)];
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
// The size of a text is a position in the list of the game sizes (OBJECT_MATERIAL_SIZE_32x32 = 10 ... 512x512 = 140)
export const tsTextSize = (v) => (Number.isInteger(v) && v >= 0 && v <= 13 ? (v + 1) * 10 : v);
const tsSizeIndex = (size) => Math.max(0, Math.min(13, Math.round((+size || 90) / 10) - 1));
const signed = (v) => parseColor(v) | 0;

// Lines of the report: [label, count]; only the ones with a count go to the window
function lossCounts(project, format) {
  const objs = project.objects || [];
  const own = new Set((project.customModels || []).map(m => m.id));
  const kept = objs.filter(o => !own.has(o.model));
  const mats = kept.flatMap(o => o.materials || []);
  const texts = mats.filter(isText);
  const textures = mats.filter(m => !isText(m) && !isNoneTexture(m) && !keepsTexture(m)).length;
  const colors = mats.filter(m => !isText(m) && keepsTexture(m) && parseColor(m.color)).length;
  const moving = kept.filter(o => o.move || o.gate || o.attach).length;
  const placed = kept.filter(o => (o.world ?? -1) !== -1 || (o.interior ?? -1) > 0).length;
  const dist = kept.filter(o => o.streamDist > 0 || o.drawDist > 0).length;
  const vehs = project.vehicles || [];
  const actors = project.actors || [];
  const npcs = actors.filter(a => a.npc || a.anim?.lib || a.route?.length).length;
  const cams = (project.cameras?.shots?.length || 0) + (project.cameras?.paths?.length || 0);
  const rows = [['Objetos com modelos próprios', objs.length - kept.length]];
  if (format === 'ipl') {
    rows.push(['Trocas de textura, cores e textos', mats.length], ['Mundo e interior dos objetos', kept.filter(o => (o.world ?? -1) !== -1).length],
      ['Distância de stream e de desenho', dist], ['Objetos que se movem, portões e objetos presos', moving], ['Veículos', vehs.length],
      ['Objetos removidos', (project.removed || []).length], ['Actors e NPCs', actors.length]);
  } else if (format === 'db') {
    const extraTexts = kept.filter(o => (o.materials || []).filter(isText).length > 1).length;
    rows.push(['Trocas de textura', textures], ['Cores de material', colors], ['Textos além do primeiro de cada objeto', extraTexts],
      ['Fontes diferentes de Arial', kept.filter(o => { const tx = (o.materials || []).filter(isText); return tx.length && tx.sort((a, b) => a.index - b.index)[0].font !== FONTS[0]; }).length],
      ['Mundo e interior dos objetos', placed], ['Distância de stream e de desenho', dist], ['Objetos que se movem, portões e objetos presos', moving],
      ['Tuning dos veículos', vehs.filter(v => v.components?.length).length], ['Tempo de reaparecer dos veículos', vehs.filter(v => v.respawn > 0).length],
      ['Actors e NPCs', actors.length], ['Pickups', (project.pickups || []).length], ['GangZones', (project.gangZones || []).length],
      ['Checkpoints', (project.checkpoints || []).length], ['MapIcons', (project.mapIcons || []).length]);
  } else {
    rows.push(['Trocas de textura', textures], ['Cores de material', colors], ['Textos em objetos', texts.length],
      ['Distância de stream e de desenho', dist], ['Objetos que se movem, portões e objetos presos', moving],
      ['Tuning dos veículos', vehs.filter(v => v.components?.length).length], ['Tempo de reaparecer dos veículos', vehs.filter(v => v.respawn > 0).length],
      ['Rotas e animações dos NPCs', npcs]);
  }
  rows.push(['Textos 3D', (project.labels || []).length], ['TextDraws', (project.textDraws || []).length], ['Câmeras', cams],
    ['Corridas', (project.races || []).length]);
  if (format === 'ipl') rows.push(['Pickups', (project.pickups || []).length], ['GangZones', (project.gangZones || []).length],
    ['Checkpoints', (project.checkpoints || []).length], ['MapIcons', (project.mapIcons || []).length]);
  return rows.filter(r => r[1] > 0);
}
export const formatLosses = (project, format) => (format === 'pwn' ? [] : lossCounts(project, format));

// The tables of a map saved by Texture Studio (SavedMaps): { name: { columns: [[name, type]], rows: [[...]] } }.
// A cell { blob: base64 } is written as bytes
export function textureStudioTables(project) {
  const own = new Set((project.customModels || []).map(m => m.id));
  const empty = { blob: toBase64(TS_EMPTY_LIST) };
  const objects = (project.objects || []).filter(o => !own.has(o.model)).map((o, i) => {
    const text = (o.materials || []).filter(isText).sort((a, b) => a.index - b.index)[0];
    return [i, o.model, o.x, o.y, o.z, o.rx, o.ry, o.rz, empty, empty,
      text ? 1 : 0, 0, text ? tsSizeIndex(text.size) : 0, text ? (text.bold ? 1 : 0) : 0, text ? signed(text.fontColor) : 0, text ? signed(text.backColor) : 0,
      text ? text.align | 0 : 0, text ? text.fontSize | 0 : 20, text ? String(text.text).replace(/\r?\n/g, '\\n') : 'None', 0];
  });
  const removed = (project.removed || []).map(r => [r.model, r.x, r.y, r.z, +r.radius || 0.25]);
  const vehicles = (project.vehicles || []).map((v, i) => [i, v.model, v.color1 ?? -1, v.color2 ?? -1, v.paintjob >= 0 && v.paintjob <= 2 ? v.paintjob : 3,
    v.x, v.y, v.z, v.rz, '', '', '', '', '', '', '', '']);
  const cols = (s) => s.split(',').map(c => c.split(':'));
  return {
    Objects: { columns: cols('IndexID:INTEGER,ModelID:INTEGER,xPos:REAL,yPos:REAL,zPos:REAL,rxRot:REAL,ryRot:REAL,rzRot:REAL,TextureIndex:TEXT,ColorIndex:TEXT,usetext:INTEGER,FontFace:INTEGER,FontSize:INTEGER,FontBold:INTEGER,FontColor:INTEGER,BackColor:INTEGER,Alignment:INTEGER,TextFontSize:INTEGER,ObjectText:TEXT,GroupID:INTEGER'), rows: objects },
    RemovedBuildings: { columns: cols('ModelID:INTEGER,xPos:REAL,yPos:REAL,zPos:REAL,Range:REAL'), rows: removed },
    Vehicles: { columns: cols('IndexID:INTEGER,CarModel:INTEGER,CarColor1:INTEGER,CarColor2:INTEGER,CarPaintJob:INTEGER,CarSpawnX:REAL,CarSpawnY:REAL,CarSpawnZ:REAL,CarSpawnFA:REAL,CarComponents:TEXT,CarObjectRef:TEXT,COX:TEXT,COY:TEXT,COZ:TEXT,CORX:TEXT,CORY:TEXT,CORZ:TEXT'), rows: vehicles },
  };
}

// What the window shows for the .db (the file itself is made by the server): the tables as SQL
export function textureStudioPreview(tables, name) {
  const val = (v) => (v && typeof v === 'object' ? 'X\'' + [...atob(v.blob)].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase() + '\'' : typeof v === 'string' ? `'${v.replace(/\x27/g, "''")}'` : String(v));
  const out = ['-- ' + name + '.db', ''];
  for (const [t, d] of Object.entries(tables)) {
    out.push(`CREATE TABLE \`${t}\` (${d.columns.map(c => c.join(' ')).join(', ')});`);
    for (const r of d.rows) out.push(`INSERT INTO \`${t}\` VALUES (${r.map(val).join(', ')});`);
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- MTA:SA
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = (v) => { const r = Math.round((+v || 0) * 1e6) / 1e6; return Object.is(r, -0) ? '0' : String(r); };
const hex8 = (u) => '#' + (u >>> 0).toString(16).toUpperCase().padStart(8, '0');

// Vehicle colors of a .map: "r,g,b,r,g,b[,...]" (the closest color of the game for each one) or "c1,c2" (ids of the game)
export function mtaVehicleColors(attr) {
  const v = String(attr ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  if (!v.length || v.some(x => !Number.isFinite(x))) return [-1, -1];
  if (v.length < 6) return [v[0] | 0, (v[1] ?? v[0]) | 0].map(c => (c >= 0 && c <= 255 ? c : -1));
  const nearest = (r, g, b) => {
    let best = -1, d = Infinity;
    CAR_COLORS.forEach((c, i) => { const e = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (e < d) { d = e; best = i; } });
    return best;
  };
  return [nearest(v[0], v[1], v[2]), nearest(v[3], v[4], v[5])];
}

export function exportMta(project) {
  const own = new Set((project.customModels || []).map(m => m.id));
  const pos = (o) => ['x', 'y', 'z'].map(a => `pos${a.toUpperCase()}="${n(o[a])}"`).join(' ');
  const place = (o) => ((o.interior ?? -1) > 0 ? ` interior="${o.interior | 0}"` : '') + ((o.world ?? -1) >= 0 ? ` dimension="${o.world | 0}"` : '');
  const lines = ['<map edf:definitions="editor_main">'];
  const count = {};
  const id = (k, name) => { count[k] = (count[k] || 0) + 1; return `${k} (${name ? xml(String(name).slice(0, 40)) + ') (' : ''}${count[k]})`; };
  for (const o of project.objects || []) {
    if (own.has(o.model)) continue;
    lines.push(`    <object id="${id('object', o.comment)}" model="${o.model}"${place(o)} ${pos(o)} rotX="${n(o.rx)}" rotY="${n(o.ry)}" rotZ="${n(o.rz)}"></object>`);
  }
  for (const r of project.removed || []) lines.push(`    <removeWorldObject id="${id('removeWorldObject')}" radius="${n(r.radius || 0.25)}" model="${r.model}" lodModel="0" ${pos(r)} rotX="0" rotY="0" rotZ="0"></removeWorldObject>`);
  for (const v of project.vehicles || []) {
    const c = [v.color1 ?? -1, v.color2 ?? -1];
    const color = c.every(x => x >= 0 && CAR_COLORS[x]) ? ` color="${c.map(x => CAR_COLORS[x].join(',')).join(',')}"` : '';
    const pj = v.paintjob >= 0 && v.paintjob <= 2 ? ` paintjob="${v.paintjob}"` : '';
    lines.push(`    <vehicle id="${id('vehicle', v.comment)}" model="${v.model}"${color}${pj} ${pos(v)} rotX="0" rotY="0" rotZ="${n(v.rz)}"></vehicle>`);
  }
  for (const a of project.actors || []) lines.push(`    <ped id="${id('ped', a.comment || a.npc?.name)}" model="${a.skin | 0}"${place(a)} ${pos(a)} rotZ="${n(a.rz)}"></ped>`);
  const PICKUP_TYPES = { 1240: 'health', 1242: 'armor' };
  for (const p of project.pickups || []) lines.push(`    <pickup id="${id('pickup')}" type="${PICKUP_TYPES[p.model] || 'custom'}"${PICKUP_TYPES[p.model] ? '' : ` model="${p.model}"`}${place(p)} ${pos(p)}></pickup>`);
  for (const c of project.checkpoints || []) lines.push(`    <marker id="${id('marker')}" type="checkpoint" size="${n(c.size)}" color="#FF0000FF"${place(c)} ${pos(c)}></marker>`);
  for (const m of project.mapIcons || []) lines.push(`    <blip id="${id('blip')}" icon="${(m.type ?? m.markertype) | 0}" size="2" color="${hex8(m.color)}"${place(m)} ${pos(m)}></blip>`);
  for (const g of project.gangZones || []) lines.push(`    <radararea id="${id('radararea', g.name)}" posX="${n(g.minx)}" posY="${n(g.miny)}" posZ="0" sizeX="${n(g.maxx - g.minx)}" sizeY="${n(g.maxy - g.miny)}" color="${hex8(g.color)}"></radararea>`);
  lines.push('</map>', '');
  return lines.join('\n');
}
