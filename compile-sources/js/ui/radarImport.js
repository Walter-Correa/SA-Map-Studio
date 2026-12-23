// SPDX-License-Identifier: MPL-2.0
// Squares of the radar brought into a Singleplayer project (the Radar and map tab and the Import window): a TXD (radarNN.txd, or one with
// textures named radarNN), a picture (PNG, JPEG, BMP, WebP or GIF named radarNN), a .zip or an IMG with them, or the radar of a mod of the
// game. A picture without the number of a square covers the squares chosen in the tab. Each one goes into the project as a picture of its
// own ('image'), with the changes of the project drawn over it unless the user says to use it as it is.
import { app } from './common.js';
import { t } from './i18n.js';
import { TILES, GRID, tileOfName, tileFile, radarTexturesOf, readRadarTxd, squarePicture, resample, cropPicture, startsWith, isTxd, isPicture } from '../formats/radarTiles.js';
import { parseImgHeader, parseImgDirectory } from '../formats/img.js';
import { unzipEntries } from '../editor/importers.js';
import { keepPicture } from './radarState.js';
import { makeRadar } from '../editor/radar.js';

const PICTURE = /\.(png|jpe?g|bmp|webp|gif)$/i;
const MAX_FILES = 600;
export const RADAR_ACCEPT = '.txd,.png,.jpg,.jpeg,.bmp,.webp,.gif,.zip,.img';


async function decodePicture(u8) {
  const bmp = await createImageBitmap(new Blob([u8]));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const rgba = new Uint8Array(d.data.buffer);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { width: c.width, height: c.height, rgba };
}

// Reads the files: { tiles: Map n -> picture, loose: [{ name, pic }] (pictures without a square), names: [what was read], notes }
export async function readRadarFiles(files) {
  const out = { tiles: new Map(), loose: [], names: [], notes: [] };
  const put = (n, pic, from) => { if (!out.tiles.has(n)) { out.tiles.set(n, squarePicture(pic)); if (!out.names.includes(from)) out.names.push(from); } };
  const one = async (name, u8, depth = 0) => {
    const short = String(name).replace(/\\/g, '/').split('/').pop();
    if (startsWith(u8, 'PK\x03\x04')) {
      if (depth) return;
      for (const f of (await unzipEntries(u8, true)).filter(f => /\.(txd|img)$/i.test(f.name) || (PICTURE.test(f.name) && tileOfName(f.name) >= 0)).slice(0, MAX_FILES)) await one(f.name, f.bytes, depth + 1);
      return;
    }
    if (startsWith(u8, 'VER2')) {
      const count = parseImgHeader(u8.buffer.slice(u8.byteOffset, u8.byteOffset + 8));
      const dir = parseImgDirectory(u8.buffer.slice(u8.byteOffset, u8.byteOffset + 8 + count * 32), count);
      for (const e of dir) {
        const n = tileOfName(e.name);
        if (n < 0 || !/\.txd$/i.test(e.name) || !e.size) continue;
        const pic = readRadarTxd(u8.subarray(e.offset, e.offset + e.size), n);
        if (pic) put(n, pic, `${short}/${e.name}`);
      }
      return;
    }
    if (isTxd(u8)) {
      const named = radarTexturesOf(u8), n = tileOfName(short);
      if (n >= 0) { const pic = named.get(n) || readRadarTxd(u8, n); if (pic) put(n, pic, short); }
      for (const [m, pic] of named) if (m !== n) put(m, pic, short);
      if (n < 0 && !named.size) out.notes.push(t('{0} não tem texturas do radar.', short));
      return;
    }
    if (isPicture(u8)) {
      let pic;
      try { pic = await decodePicture(u8); } catch { out.notes.push(t('Não deu para ler a imagem {0}.', short)); return; }
      const n = tileOfName(short);
      if (n >= 0) put(n, pic, short); else out.loose.push({ name: short, pic });
      return;
    }
    out.notes.push(t('{0} não é um arquivo do radar.', short));
  };
  for (const f of files) await one(f.name, f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes));
  return out;
}

// The squares of a mod of the game (the pictures that win in the Modloader): Map n -> picture
export async function modRadarTiles(mod) {
  const out = new Map();
  for (let n = 0; n < TILES; n++) {
    const e = app.gd.entry(tileFile(n));
    if (!e || e.mod !== mod) continue;
    const pic = readRadarTxd(await app.gd.readEntry(tileFile(n)), n);
    if (pic) out.set(n, squarePicture(pic));
  }
  return out;
}

// A picture without the number of a square over the rectangle around the squares chosen: Map n -> picture (only of the chosen ones)
export function spreadPicture(pic, tiles) {
  const out = new Map(), chosen = new Set(tiles);
  if (!tiles.length) return out;
  const cols = tiles.map(n => n % GRID), rows = tiles.map(n => Math.floor(n / GRID));
  const c0 = Math.min(...cols), c1 = Math.max(...cols), r0 = Math.min(...rows), r1 = Math.max(...rows);
  const w = c1 - c0 + 1, h = r1 - r0 + 1;
  // each square gets its part at the size of a square of the picture (up to 512)
  let side = 128;
  while (side < 512 && side * 2 <= Math.min(pic.width / w, pic.height / h) * 1.2) side *= 2;
  const big = resample(pic.rgba, pic.width, pic.height, side * w, side * h), whole = { width: side * w, height: side * h, rgba: big };
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (chosen.has(r * GRID + c)) out.set(r * GRID + c, cropPicture(whole, (c - c0) * side, (r - r0) * side, side, side));
  return out;
}

// Puts the pictures into the radar of the project (as one step of undo): over says whether the changes of the project are drawn over them
export function putRadarImages(project, tiles, { over = true, label = 'Radar: importar imagens' } = {}) {
  if (!tiles.size) return 0;
  const r = makeRadar(project.radar);
  for (const [n, pic] of tiles) r.tiles[n] = { use: 'image', pic: keepPicture(pic, 'png'), over };
  project.radar = r;
  project.touch('radar', label);
  return tiles.size;
}
