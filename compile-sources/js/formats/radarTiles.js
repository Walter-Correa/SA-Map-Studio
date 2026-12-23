// SPDX-License-Identifier: MPL-2.0
// The radar of San Andreas: the corner of the screen and the map of the pause menu use the same 144 pictures, radar00 to radar143 in
// gta3.img, a grid of 12 x 12 squares of 500 m. The first one is at the north-west corner (x -3000, y 3000); they go east, then south.
// Each one is a TXD with one texture of its own name: 128 x 128 DXT1 in the game, any square size in the radar mods.
import { parseTxd, decodeToRGBA } from './txd.js';
import { buildTxd } from './rwbuild.js';

export const GRID = 12, SPAN = 500, EDGE = 3000, TILES = GRID * GRID, GAME_SIZE = 128;
export const MAX_SIZE = 1024;                                   // the largest square the editor keeps and writes

export const tileName = (n) => 'radar' + String(n).padStart(2, '0');
export const tileFile = (n) => tileName(n) + '.txd';
// The square of a file name (any folder, any extension), or -1: radar00 to radar143
export function tileOfName(name) {
  const base = String(name || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
  const m = /^radar(\d{1,3})(\.[a-z0-9]+)?$/.exec(base);
  const n = m ? parseInt(m[1], 10) : -1;
  return n >= 0 && n < TILES ? n : -1;
}
// Column and row (0 at the west and at the north) and the box in the world
export const tileCol = (n) => n % GRID;
export const tileRow = (n) => Math.floor(n / GRID);
export function tileBox(n) {
  const x0 = -EDGE + tileCol(n) * SPAN, y1 = EDGE - tileRow(n) * SPAN;
  return { x0, x1: x0 + SPAN, y0: y1 - SPAN, y1 };
}
export function tileAt(x, y) {
  if (!(x >= -EDGE && x < EDGE && y > -EDGE && y <= EDGE)) return -1;
  return Math.min(GRID - 1, Math.floor((EDGE - y) / SPAN)) * GRID + Math.min(GRID - 1, Math.floor((x + EDGE) / SPAN));
}
// The squares a box of the world touches
export function tilesOfBox(x0, y0, x1, y1) {
  const out = [];
  const c0 = Math.max(0, Math.floor((x0 + EDGE) / SPAN)), c1 = Math.min(GRID - 1, Math.floor((x1 + EDGE) / SPAN));
  const r0 = Math.max(0, Math.floor((EDGE - y1) / SPAN)), r1 = Math.min(GRID - 1, Math.floor((EDGE - y0) / SPAN));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * GRID + c);
  return out;
}

const pow2 = (v) => v > 0 && (v & (v - 1)) === 0;

export const startsWith = (u8, s) => s.split('').every((c, i) => u8[i] === c.charCodeAt(0));
export const isTxd = (u8) => u8.length > 24 && u8[0] === 0x16 && u8[1] === 0 && u8[2] === 0 && u8[3] === 0;
export const isPicture = (u8) => (u8[0] === 0x89 && startsWith(u8.subarray(1), 'PNG')) || (u8[0] === 0xff && u8[1] === 0xd8) || startsWith(u8, 'BM') || startsWith(u8, 'GIF8') || (startsWith(u8, 'RIFF') && startsWith(u8.subarray(8), 'WEBP'));
// A file that may bring squares of the radar, by its name and its first bytes (the Import window reads every kind of file)
export function radarFileKind(name, u8) {
  if (isTxd(u8)) return tileOfName(name) >= 0 || /radar\d/i.test(new TextDecoder('latin1').decode(u8.subarray(0, Math.min(u8.length, 4096)))) ? 'txd' : '';
  if (isPicture(u8)) return tileOfName(name) >= 0 ? 'picture' : '';
  if (startsWith(u8, 'VER2') && /\.img$/i.test(String(name))) return 'img';
  return '';
}

// The picture of a radar TXD: { width, height, rgba, name } of the texture with the name of the square (or the first one); null when it has none.
// n: the square it should be, to find its texture among others
export function readRadarTxd(bytes, n = -1) {
  const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  let list;
  try { list = parseTxd(buf); } catch { return null; }
  if (!list.length) return null;
  const tex = (n >= 0 && list.find(x => x.name === tileName(n))) || list.find(x => tileOfName(x.name) >= 0) || list[0];
  try {
    const rgba = decodeToRGBA(tex, 0);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;    // (the game draws the radar without transparency)
    return { width: tex.mips[0].width, height: tex.mips[0].height, rgba, name: tex.name };
  } catch { return null; }
}

// The textures of a TXD that are squares of the radar by their own names (a TXD may bring more than one): Map square -> picture
export function radarTexturesOf(bytes) {
  const out = new Map();
  let list;
  try { list = parseTxd(bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch { return out; }
  for (const tex of list) {
    const n = tileOfName(tex.name);
    if (n < 0 || out.has(n)) continue;
    try {
      const rgba = decodeToRGBA(tex, 0);
      for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
      out.set(n, { width: tex.mips[0].width, height: tex.mips[0].height, rgba, name: tex.name });
    } catch { /* a broken texture is left out */ }
  }
  return out;
}

// The TXD of a square as the game reads it: one texture with the name of the square, DXT1 without mipmaps (as the game's own), square
// and a power of two in size
export function writeRadarTxd(n, pic) {
  if (pic.width !== pic.height || !pow2(pic.width) || pic.width > MAX_SIZE) throw new Error('size');
  const rgba = new Uint8Array(pic.rgba);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return buildTxd([{ name: tileName(n), width: pic.width, height: pic.height, rgba }], { mipmaps: false, format: 'dxt' });
}

// A picture made square with a power-of-two side (the nearest one, up to MAX_SIZE): the radar mods and the images imported may have any size
export function squarePicture(pic) {
  const side = Math.max(pic.width, pic.height);
  let size = 1;
  while (size * 2 <= Math.min(MAX_SIZE, side) * 1.5 && size < MAX_SIZE) size *= 2;
  size = Math.max(16, Math.min(MAX_SIZE, size));
  if (pic.width === size && pic.height === size) return pic;
  return { ...pic, width: size, height: size, rgba: resample(pic.rgba, pic.width, pic.height, size, size) };
}

// Bilinear (going up) or box (going down) resampling of an RGBA picture
export function resample(src, w, h, W, H) {
  const out = new Uint8Array(W * H * 4);
  const sx = w / W, sy = h / H;
  if (sx <= 1 && sy <= 1) {
    for (let y = 0; y < H; y++) {
      const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
        for (let k = 0; k < 4; k++) {
          const a = src[(y0 * w + x0) * 4 + k] * (1 - tx) + src[(y0 * w + x1) * 4 + k] * tx;
          const b = src[(y1 * w + x0) * 4 + k] * (1 - tx) + src[(y1 * w + x1) * 4 + k] * tx;
          out[(y * W + x) * 4 + k] = Math.round(a * (1 - ty) + b * ty);
        }
      }
    }
    return out;
  }
  for (let y = 0; y < H; y++) {
    const ya = Math.floor(y * sy), yb = Math.max(ya + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < W; x++) {
      const xa = Math.floor(x * sx), xb = Math.max(xa + 1, Math.floor((x + 1) * sx));
      const acc = [0, 0, 0, 0];
      let c = 0;
      for (let yy = ya; yy < Math.min(h, yb); yy++) for (let xx = xa; xx < Math.min(w, xb); xx++) { const i = (yy * w + xx) * 4; acc[0] += src[i]; acc[1] += src[i + 1]; acc[2] += src[i + 2]; acc[3] += src[i + 3]; c++; }
      for (let k = 0; k < 4; k++) out[(y * W + x) * 4 + k] = Math.round(acc[k] / Math.max(1, c));
    }
  }
  return out;
}

// One region of a picture (x, y, w, h in its pixels) as a picture of its own
export function cropPicture(pic, x, y, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) out.set(pic.rgba.subarray(((y + r) * pic.width + x) * 4, ((y + r) * pic.width + x + w) * 4), r * w * 4);
  return { width: w, height: h, rgba: out };
}
