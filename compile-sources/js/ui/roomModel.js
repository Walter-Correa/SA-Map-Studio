// SPDX-License-Identifier: MPL-2.0
// The own model of a construction of the room builder: the mesh of the plan (editor/roomPlan.js roomMesh) as DFF (with its collision inside,
// as SA-MP reads it), TXD (the textures of the finishes, taken from the game's TXDs) and COL (the one the Singleplayer mod uses), saved as a
// model of the open project (ui/customModels.js). So it goes to the server (AddSimpleModel) and to the mod like any other own model.
import { app } from './common.js';
import { t } from './i18n.js';
import * as RP from '../editor/roomPlan.js';
import { buildDff, collisionFor, computeNormals, textureNative, txdNatives, txdOf } from '../formats/rwbuild.js';
import { paintedTexture } from './modelBuild.js';
import { ALPHA } from '../editor/ideFlags.js';
import { saveBuiltModel } from './customModels.js';
import { shadeDff, shadeFor } from './modelShade.js';

// The model is lit by the game as the panels of SA-MP (formats/rwbuild.js buildDff), so it looks like them at every hour. The game does not
// use the color of a material there: the glass is a texture with transparency, as the windows of the game, and a finish with a color has its
// picture painted with it.
const GLASS_TEX = 'sams_room_glass';
function glassNative() {
  const rgba = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 190; rgba[i + 1] = 220; rgba[i + 2] = 235; rgba[i + 3] = 96; }
  return textureNative({ name: GLASS_TEX, width: 8, height: 8, rgba }, { format: '8888', mipmaps: false });
}
// a color of the editor ('0', '0xAARRGGBB' or a number) as [r, g, b, a]; white when it changes nothing
function rgba(c) {
  const s = String(c ?? '0');
  const v = typeof c === 'number' ? c : parseInt(s.replace(/^0x/i, ''), /^0x/i.test(s) ? 16 : 10) || 0;
  if (!v) return [255, 255, 255, 255];
  return [(v >>> 16) & 255, (v >>> 8) & 255, v & 255, ((v >>> 24) & 255) || 255];
}

// The texture (its TEXNATIVE) of a finish: in its TXD or in the ones that TXD takes textures from
export async function nativeOf(gd, txd, name, cache) {
  const low = String(name).toLowerCase();
  for (let cur = String(txd || '').toLowerCase(), n = 0; cur && n < 8; cur = gd.txdParents?.get(cur), n++) {
    if (!cache.has(cur)) {
      const buf = await Promise.resolve(gd.readEntry(cur + '.txd')).catch(() => null);
      let list = [];
      try { if (buf) list = txdNatives(new Uint8Array(buf)); } catch { /* a TXD the editor does not read */ }
      cache.set(cur, list);
    }
    const hit = cache.get(cur).find(x => x.name === low);
    if (hit) return hit;
  }
  return null;
}

// The picture of a finish painted with its color (TEXNATIVE bytes, under a name of its own), or a picture of the color alone without a texture
function paintedNative(nat, name, c) {
  const hex = c.map(v => v.toString(16).padStart(2, '0')).join('');
  return paintedTexture(nat, (name.slice(0, 22) + '_' + hex.slice(0, 8)).slice(0, 31), c);
}

// The files of the model of a plan: { dff, txd, col, textures, glass, center: [x, y] (the place of its origin in the plan), stats }
export async function planModelFiles(plan, gd = app.gd) {
  const m = RP.roomMesh(plan);
  if (!m.tris.length) throw new Error(t('A planta não fez nenhuma peça'));
  // the origin in the middle of the plan (the collision keeps its points in 1/128 m, up to 256 m from it)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < m.positions.length; i += 3) { x0 = Math.min(x0, m.positions[i]); x1 = Math.max(x1, m.positions[i]); y0 = Math.min(y0, m.positions[i + 1]); y1 = Math.max(y1, m.positions[i + 1]); }
  if (Math.max(x1 - x0, y1 - y0) > 500) throw new Error(t('A construção é grande demais para um modelo só (até 500 m)'));
  const cx = Math.round((x0 + x1) / 2 * 1e3) / 1e3, cy = Math.round((y0 + y1) / 2 * 1e3) / 1e3;
  const shift = (list) => { const out = new Float32Array(list.length); for (let i = 0; i < list.length; i += 3) { out[i] = list[i] - cx; out[i + 1] = list[i + 1] - cy; out[i + 2] = list[i + 2]; } return out; };
  const positions = shift(m.positions);
  const mesh = { positions, uvs: new Float32Array(m.uvs), tris: m.tris, normals: computeNormals(positions, m.tris) };
  // the materials: the textures of the finishes (from the game) and the glass
  const cache = new Map(), natives = [], names = new Set(), materials = [];
  for (const f of m.materials) {
    if (f === 'glass') {
      if (!names.has(GLASS_TEX)) { names.add(GLASS_TEX); natives.push(glassNative()); }
      materials.push({ texture: GLASS_TEX });
      continue;
    }
    const nat = await nativeOf(gd, f.txd, f.texture, cache);
    const c = rgba(f.color);
    let name = String(f.texture).toLowerCase().slice(0, 31), bytes = nat?.bytes;
    if (!nat || c.some(v => v < 255)) {
      const p = paintedNative(nat, name, nat || c.some(v => v < 255) ? c : [200, 200, 200, 255]);      // (a texture that is not found: light gray)
      if (p) ({ name, bytes } = p);
    }
    if (bytes && !names.has(name)) { names.add(name); natives.push(bytes); }
    materials.push({ texture: bytes ? name : '' });
  }
  // the collision: the walls, floors, ceilings and the ramps of the stairs (a mesh of their own, made in roomMesh)
  const col = collisionFor('model', { positions: shift(m.col.positions), tris: m.col.tris }, 'mesh', 12000);
  const dff = buildDff('model', mesh, materials, col);
  return { dff, txd: txdOf(natives), col, textures: [...names], glass: names.has(GLASS_TEX), center: [cx, cy], stats: { verts: positions.length / 3, tris: m.tris.length } };
}

// The files of the model of a plan, with what saveBuiltModel keeps of it: { files, opts, center, stats, shaded }. yaw: the turn of the
// construction on the map (the sun of the shading is on the compass of the map, and the model turns with it). The same plan and yaw make the
// same files, byte by byte: a restore point keeps only them, and the model is made again when it is opened (ui/versionModels.js).
// job({ cancel } or null): the shading being worked out, to stop it; onProgress(0 to 1)
async function planFiles(plan, { yaw = 0, job = null, onProgress = null } = {}) {
  const files = await planModelFiles(plan);
  let dff = files.dff, original = null, shade = null, shaded = null;
  if (plan.shade) {
    shade = shadeFor({ ...plan.shade, az: plan.shade.az + yaw }, app.project.mode === 'sp');
    const run = shadeDff(dff, shade, { split: plan.shade.split, onProgress });
    job?.(run);
    try { shaded = await run.promise; dff = shaded.dff; } finally { job?.(null); }
    original = files.dff;
    shade = { ...shade, split: plan.shade.split };
  }
  return {
    files: { dff, txd: files.txd, col: files.col, ...(original ? { original } : {}) }, opts: { textures: files.textures, flags: files.glass ? ALPHA : 0, shade },
    center: files.center, stats: files.stats, shaded: shaded && { ms: shaded.ms, verts: shaded.verts[1], size: dff.length },
  };
}

// The model of a plan saved in the open project (or by how.save: holdModel, for a draft): { id, key (its code), center, stats, shaded }
export async function modelForPlan(plan, name, how = {}) {
  const m = await planFiles(plan, how);
  const made = await (how.save || saveBuiltModel)(name || t('Construção'), m.files, m.opts);
  if (!made.id) throw new Error(t('Não há mais ids livres para modelos'));
  return { id: made.id, key: made.code, center: m.center, stats: m.stats, shaded: m.shaded };
}

// The model of a building of a restore point made again (ui/versionModels.js): save(code, files, opts) keeps it under the code its build gave it
export async function remakeBuilding(params, save, onProgress, setRun) {
  const m = await planFiles(params.plan, { yaw: params.build.yaw, job: setRun, onProgress });
  await save(params.build.codes[0]?.[0], m.files, m.opts);
}
