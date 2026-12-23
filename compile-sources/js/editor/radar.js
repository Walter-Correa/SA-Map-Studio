// SPDX-License-Identifier: MPL-2.0
// What the project keeps of the radar and the map of the pause menu (Singleplayer, the Radar and map tab of the World window):
//   { on, base, min, photo, tiles: { "<square>": { use, pic?, over?, sign? } } }
// on: the mod makes again the squares the project changes (ui/radarState.js finds them and draws them in the style of the game). base: 'mod'
// draws over the picture of another radar mod instead of the game's. min: the smallest piece drawn, in meters. photo: the size of a photo.
// A square may be set apart: 'photo' (the map of the editor seen from above), 'image' (a picture brought in; over: the changes are drawn
// over it) or 'keep' (never made again). pic: the id of its picture.
// The pictures are kept apart, by id (the same picture, the same id), so the undo history and the comparisons only carry the ids; the
// project file has the ones in use (radarPics).
import { TILES } from '../formats/radarTiles.js';

export const PHOTO_SIZES = [128, 256, 512];
export const MIN_PIECE = { lo: 2, hi: 40, def: 8 };
const USES = new Set(['photo', 'image', 'keep']);
const PIC_ID = /^p[0-9a-f]{16}$/;

export function makeRadar(d) {
  d = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  const min = Math.round(+d.min);
  const out = {
    on: !!d.on, base: d.base === 'mod' ? 'mod' : 'game',
    min: Number.isFinite(min) ? Math.max(MIN_PIECE.lo, Math.min(MIN_PIECE.hi, min)) : MIN_PIECE.def,
    photo: PHOTO_SIZES.includes(+d.photo) ? +d.photo : 256,
    tiles: {},
  };
  for (const [k, v] of Object.entries(d.tiles && typeof d.tiles === 'object' ? d.tiles : {})) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 0 || n >= TILES || !v || !USES.has(v.use)) continue;
    const tile = { use: v.use };
    if (v.use !== 'keep') {
      if (!PIC_ID.test(v.pic || '')) continue;
      tile.pic = v.pic;
    }
    if (v.use === 'image') tile.over = v.over !== false;
    if (v.use === 'photo' && typeof v.sign === 'string') tile.sign = v.sign.slice(0, 40);
    out.tiles[n] = tile;
  }
  return out;
}

// Something of the radar to keep in the project file
export const radarUsed = (r) => !!r && (r.on || r.base !== 'game' || r.min !== MIN_PIECE.def || r.photo !== 256 || Object.keys(r.tiles).length > 0);
// How many squares were set apart by hand
export const radarSetTiles = (r) => Object.keys(r?.tiles || {}).length;

// ---------------------------------------------------------------------------------------------- the pictures
const pics = new Map();            // id -> { url (data URL), width, height }

function idOf(text) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + (a >>> 7)), 0x5bd1e995) >>> 0;
  }
  return 'p' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
// Keeps a picture (a data URL of a PNG, JPEG or WebP) and returns its id
export function putPic(url, width, height) {
  const id = idOf(url);
  if (!pics.has(id)) pics.set(id, { url, width: width | 0, height: height | 0 });
  return id;
}
export const picOf = (id) => pics.get(id) || null;
// Another project was opened: the pictures no open project uses anymore (used: the ids in them and in their undo history) leave memory, the ones
// already unused the time before (a picture may have just come in for something about to use it)
const idle = new Set();
export function sweepStore(store, idle, used) {
  for (const id of store.keys()) {
    if (used.has(id)) idle.delete(id);
    else if (idle.has(id)) { store.delete(id); idle.delete(id); } else idle.add(id);
  }
}
export const sweepPics = (used) => sweepStore(pics, idle, used);
// The pictures of a project file (or of a version of it) come into the store
export function takePics(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const [id, v] of Object.entries(obj)) {
    if (!PIC_ID.test(id) || !v || typeof v.url !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(v.url)) continue;
    if (!pics.has(id)) pics.set(id, { url: v.url, width: v.width | 0, height: v.height | 0 });
  }
}
// The pictures the radar of a project uses, for its file
export function picsOf(r) {
  const out = {};
  for (const t of Object.values(r?.tiles || {})) if (t.pic && pics.has(t.pic)) out[t.pic] = pics.get(t.pic);
  return out;
}

// Copies of a radar of another project, for an import: its pictures come with it. merge: what this one already has stays
export function mergeRadar(here, other, merge) {
  const o = makeRadar(other);
  if (!merge) return o;
  const out = makeRadar(here);
  out.on = out.on || o.on;
  for (const [n, t] of Object.entries(o.tiles)) if (!out.tiles[n]) out.tiles[n] = t;
  return out;
}
