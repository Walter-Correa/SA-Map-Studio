// SPDX-License-Identifier: MPL-2.0
// Size of each model (width, depth and height in meters) taken from the bounding box of its collision, read from the
// COL archives of the game's IMG files. Nothing needs to be drawn, so the whole catalog can be filtered by size.
// Read once, when first asked for, and kept in memory for the session.

import { parseImgHeader, parseImgDirectory } from '../formats/img.js';

const f32 = (v, at) => v.getFloat32(at, true);

// Bounding boxes of every block of a COL archive: name -> [dx, dy, dz] (and, in `boxes`, name -> [min x, y, z, max x, y, z])
function colSizes(buffer, out, boxes) {
  const v = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let pos = 0;
  while (pos + 32 <= buffer.byteLength) {
    const tag = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (!tag.startsWith('COL')) break;
    const size = v.getUint32(pos + 4, true);
    if (size < 24 || pos + 8 + size > buffer.byteLength) break;
    let name = '';
    for (let i = 0; i < 22 && bytes[pos + 8 + i]; i++) name += String.fromCharCode(bytes[pos + 8 + i]);
    const b = pos + 32;                                     // after the name (22) and the model id (2)
    if (b + 40 <= buffer.byteLength) {
      // version 1 starts with the sphere (radius, center), the later ones with the box
      const at = tag === 'COLL' ? b + 16 : b;
      const dx = f32(v, at + 12) - f32(v, at), dy = f32(v, at + 16) - f32(v, at + 4), dz = f32(v, at + 20) - f32(v, at + 8);
      if ([dx, dy, dz].every(n => Number.isFinite(n) && n >= 0 && n < 5000)) {
        out.set(name.toLowerCase(), [dx, dy, dz]);
        boxes?.set(name.toLowerCase(), [0, 4, 8, 12, 16, 20].map(k => f32(v, at + k)));
      }
    }
    pos += 8 + size;
  }
}

let pending = null, readFrom = null;      // (read again when the files of the game are other ones: the mods of the Modloader that are shown changed)
let boxesById = null;

// Map model id -> [dx, dy, dz]. onProgress(done, total) while reading.
export function modelSizes(gd, onProgress) {
  if (pending && readFrom === gd.entries) return pending;
  readFrom = gd.entries;
  pending = (async () => {
    const byName = new Map(), boxesByName = new Map(), from = gd.entries;
    const cols = [...gd.entries.keys()].filter(n => n.endsWith('.col')).map(n => ({ name: n, ...gd.entry(n) }));
    // The collisions of the SA-MP objects live in SAMPCOL.img, which the Multiplayer mode does not index
    if (!cols.some(c => /sampcol/i.test(c.img))) {
      try {
        const img = 'SAMP/SAMPCOL.img';
        const count = parseImgHeader(await gd.fs.read(img, 0, 8));
        for (const e of parseImgDirectory(await gd.fs.read(img, 0, 8 + count * 32), count)) {
          if (e.size && /\.col$/i.test(e.name)) cols.push({ name: e.name.toLowerCase(), img, offset: e.offset, size: e.size });
        }
      } catch { /* no SA-MP installed */ }
    }
    let done = 0;
    for (const c of cols) {
      try { const buf = await gd.fs.read(c.img, c.size ? c.offset : undefined, c.size || undefined); if (buf) colSizes(buf instanceof ArrayBuffer ? buf : buf.buffer, byName, boxesByName); } catch { /* a broken archive is skipped */ }
      onProgress?.(++done, cols.length);
    }
    const out = new Map();
    for (const [name, size] of byName) {
      const d = gd.modelByName.get(name);
      if (d) out.set(d.id, size);
    }
    for (const d of gd.models.values()) if (!out.has(d.id) && byName.has(String(d.model).toLowerCase())) out.set(d.id, byName.get(String(d.model).toLowerCase()));
    const boxes = new Map();
    for (const d of gd.models.values()) {
      const box = boxesByName.get(String(d.model).toLowerCase());
      if (box) boxes.set(d.id, box);
    }
    if (readFrom === from) boxesById = boxes;
    return out;
  })();
  return pending;
}

// Map model id -> the box of its collision around its own origin: [min x, y, z, max x, y, z] (read with the sizes)
export async function modelBoxes(gd) {
  await modelSizes(gd);
  return boxesById || new Map();
}

// Size classes used by the catalog filter (by the largest side)
export const SIZE_CLASSES = [
  { id: 's', max: 1 },
  { id: 'm', min: 1, max: 5 },
  { id: 'l', min: 5, max: 20 },
  { id: 'xl', min: 20 },
];
export function sizeClassOf(size) {
  if (!size) return null;
  const big = Math.max(size[0], size[1], size[2]);
  return SIZE_CLASSES.find(c => (c.min === undefined || big >= c.min) && (c.max === undefined || big < c.max))?.id || null;
}
