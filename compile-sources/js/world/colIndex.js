// SPDX-License-Identifier: MPL-2.0
// Which COL archive of the game holds the collision of each model, from every .col entry of the IMG archives the editor indexed.
// Read once per game data, when first asked for; only the archive name and the place of each block are kept, not the archives.
import { listColBlocks } from '../formats/rwwrite.js';

const indexes = new WeakMap(); // game data -> Promise of Map(lowercase model name -> { file, block })

// The first archive that has a model is the one used
export function colIndex(gd) {
  let pending = indexes.get(gd);
  if (!pending) {
    pending = (async () => {
      const out = new Map();
      for (const [entry] of gd.entries) {
        if (!entry.endsWith('.col')) continue;
        try {
          const buf = await gd.readEntry(entry);
          if (buf) for (const block of listColBlocks(buf)) if (!out.has(block.name)) out.set(block.name, { file: entry, block });
        } catch { /* an archive that cannot be read is skipped */ }
      }
      return out;
    })();
    indexes.set(gd, pending);
  }
  return pending;
}
