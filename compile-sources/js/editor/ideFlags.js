// SPDX-License-Identifier: MPL-2.0
// How San Andreas draws and treats a model: the number at the end of its line in an .ide file, where each bit is one choice (which bits the game really
// looks at was read in the loader of the game itself). Only the Singleplayer mod has lines of its own; a server sends models without them.
import { parseDff } from '../formats/dff.js';
import { parseTxd, decodeToRGBA } from '../formats/txd.js';
import { buildCol3 } from '../formats/rwbuild.js';

export const ALPHA = 4, LIGHT = 8, NO_DEPTH = 64, NO_SHADOWS = 128, BOTH_SIDES = 2097152, TREE = 8192, PALM = 16384, GLASS = 1024;
const KINDS = TREE | PALM | GLASS;                                     // the game takes one of these
export const KNOWN_FLAGS = ALPHA | LIGHT | NO_DEPTH | NO_SHADOWS | BOTH_SIDES | KINDS;

// The choices of the window of the models: [bit, name, what it does]
export const DRAW_CHOICES = [
  [ALPHA, 'Transparência', 'Para vidro, folhas, grades e imagens vazadas: o modelo é desenhado por último, e o que está atrás aparece'],
  [LIGHT, 'Brilho de luz', 'As cores somam com o fundo, como neon e fachos de luz. O preto some'],
  [BOTH_SIDES, 'Ver dos dois lados', 'Sem ela, as faces somem quando vistas por trás'],
  [NO_SHADOWS, 'Sem sombras por cima', 'As sombras de pessoas e veículos não aparecem em cima do modelo'],
];
export const KIND_CHOICES = [[0, 'Nada de especial'], [TREE, 'Balança com o vento, como árvore'], [PALM, 'Balança com o vento, como palmeira'], [GLASS, 'Vidro que quebra']];
export const kindOf = (flags) => flags & KINDS;
export const withKind = (flags, kind) => (flags & ~KINDS) | kind;
// (what shines never hides what is behind it)
export const flagsOf = (m) => ((m.flags | 0) & LIGHT ? m.flags | NO_DEPTH : m.flags | 0);

// The line of a model in the .ide: in "tobj" when it has hours, with the hour it appears and the hour it goes
export const hasHours = (m) => m.timeOn >= 0 && m.timeOff >= 0 && m.timeOn !== m.timeOff;
export function addIdeLine(info, fields, hours = null) {
  if (hours && hasHours(hours)) (info.ideTimes ||= []).push([...fields, hours.timeOn, hours.timeOff].join(', '));
  else info.ideObjs.push(fields.join(', '));
}

// What the files of a model ask for: transparency when a texture that it shows has see-through parts. (A few points at the edge do not count)
export function suggestFlags(dff, txd) {
  let used = null;
  try { used = new Set(parseDff(dff.slice().buffer).geometries.flatMap(g => g.materials || []).map(m => String(m.texture || '').toLowerCase()).filter(Boolean)); } catch { return 0; }
  let list = [];
  try { list = txd ? parseTxd(txd.slice().buffer) : []; } catch { /* a .txd the editor does not read */ }
  for (const tex of list) {
    if (!used.has(String(tex.name).toLowerCase())) continue;
    const rgba = decodeToRGBA(tex);
    let holes = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 230) holes++;
    if (holes * 4 > rgba.length * 0.005) return ALPHA;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------- glass that breaks

// The game breaks a pane whose collision is exactly two triangles, standing up: the four corners of a flat model as { corners, tris }, or null
export function paneOf(shape) {
  const p = shape?.positions, corners = [];
  if (!p?.length) return null;
  const at = [];
  for (let i = 0; i < p.length; i += 3) {
    const v = [p[i], p[i + 1], p[i + 2]];
    let k = corners.findIndex(c => Math.hypot(c[0] - v[0], c[1] - v[1], c[2] - v[2]) < 0.01);
    if (k < 0) { if (corners.length === 4) return null; k = corners.push(v) - 1; }
    at.push(k);
  }
  if (corners.length !== 4) return null;
  const tris = [];
  for (const t of shape.tris) {
    const [a, b, c] = t.map(i => at[i]);
    if (a === b || b === c || a === c) continue;
    if (!tris.some(x => [a, b, c].every(i => x.includes(i)))) tris.push([a, b, c]);
  }
  const high = Math.max(...corners.map(c => c[2])) - Math.min(...corners.map(c => c[2]));
  return tris.length === 2 && high > 0.2 ? { corners, tris } : null;
}
export const paneCol = (name, pane) => buildCol3(name, { mesh: { verts: pane.corners, faces: pane.tris }, surface: 45 });
// The line of a pane in object.dat: without one the game never makes an object of it, and it does not break. The same numbers as the windows of the game
export const paneLine = (name) => `${name},\t9999.0,\t99999.0,\t0.99,\t0.1,\t50.0,\t125.0,\t1.0,\t0,\t4,\t1,\t0,\t0,\t0.0,\t0.0,\t0.0,\tnone`;
