// SPDX-License-Identifier: MPL-2.0
// Taking the ground vegetation away from faces of the terrain (project.vegRemoved): each terrain model keeps one entry with all its faces.
import { makeVegRemoved } from './project.js';

const keyOf = (model, colFile) => String(model).toLowerCase() + '|' + String(colFile || '').toLowerCase();
// The change that takes the vegetation of these faces (entries of world/vegetation.js) out of a list of entries: { faces: how many are new, touched: the uids
// of the entries that change, make(): makes it and returns the uids of the new ones }
export function removalOfPlants(list, tris) {
  const have = new Map(list.map(r => [keyOf(r.model, r.colFile), r])), gone = new Map(list.map(r => [r, new Set(r.faces)])), add = new Map();
  let faces = 0;
  for (const t of tris) {
    const key = keyOf(t.modelName, t.colFile);
    if (gone.get(have.get(key))?.has(t.faceIndex)) continue;
    if (!add.has(key)) add.set(key, { entry: have.get(key), t, faces: new Set() });
    const before = add.get(key).faces.size;
    if (add.get(key).faces.add(t.faceIndex).size > before) faces++;
  }
  const make = () => {
    const uids = [];
    for (const { entry, t, faces: f } of add.values()) {
      if (entry) { entry.faces = [...new Set([...entry.faces, ...f])].sort((a, b) => a - b); continue; }
      const r = makeVegRemoved({ colFile: t.colFile, model: t.modelName, faces: [...f], x: t.x, y: t.y, z: t.z });
      list.push(r);
      uids.push(r.uid);
    }
    return uids;
  };
  return { faces, touched: [...add.values()].filter(a => a.entry).map(a => a.entry.uid), make };
}
