// SPDX-License-Identifier: MPL-2.0
// Which COL archive of the game holds the collision of each model, from every .col entry of the IMG archives the editor indexed.
// Read once per game data, when first asked for; only the archive name and the place of each block are kept, not the archives.
import { listColBlocks } from '../formats/rwwrite.js';
import { parseImgHeader, parseImgDirectory } from '../formats/img.js';

const indexes = new WeakMap(); // entries of the game data -> Promise of Map(lowercase model name -> { file, block })

// The collisions of the SA-MP objects are in an archive of their own, which the Multiplayer mode does not index: its .col files go into the table
async function addSampCols(gd) {
  const img = 'SAMP/SAMPCOL.img';
  if ([...gd.entries.values()].some(e => String(e.img).toLowerCase() === img.toLowerCase())) return;
  try {
    const count = parseImgHeader(await gd.fs.read(img, 0, 8));
    for (const e of parseImgDirectory(await gd.fs.read(img, 0, 8 + count * 32), count)) {
      const name = e.name.toLowerCase();
      if (e.size && name.endsWith('.col') && !gd.entries.has(name)) gd.entries.set(name, { img, offset: e.offset, size: e.size });
    }
  } catch { /* no SA-MP installed */ }
}

// The first archive that has a model is the one used
export function colIndex(gd) {
  let pending = indexes.get(gd.entries);
  if (!pending) {
    pending = (async () => {
      const out = new Map();
      await addSampCols(gd);
      for (const [entry] of gd.entries) {
        if (!entry.endsWith('.col')) continue;
        try {
          const buf = await gd.readEntry(entry);
          if (buf) for (const block of listColBlocks(buf)) if (!out.has(block.name)) out.set(block.name, { file: entry, block });
        } catch { /* an archive that cannot be read is skipped */ }
      }
      return out;
    })();
    indexes.set(gd.entries, pending);
  }
  return pending;
}
