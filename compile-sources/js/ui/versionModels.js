// SPDX-License-Identifier: MPL-2.0
// The own models a tool of the editor made (the pieces of a terrain, the model of a building) are not kept by a restore point of the project
// while they stay as the tool made them (serve.py version_recipes): the point keeps what makes them, their recipe (params.build of the first
// piece of the terrain or the building, with the codes they got), and they are made again here when it is opened, the same byte by byte, with
// their codes, names and ids. The other own models (imported, or changed by hand) are kept whole, as before.
import { readModels, saveBuiltModel } from './customModels.js';
import { remakeTerrain } from './terrainBuilder.js';
import { remakeBuilding } from './roomModel.js';

// The recipes of a project's data: [{ type, params, codes (the ones the project names) }]
function recipesOf(data) {
  const refs = new Set((data?.customModels || []).map(m => String(m?.asset || '')));
  const out = [];
  for (const o of data?.objects || []) {
    const gen = o?.group?.gen, b = gen?.params?.build;
    if (!b || !Array.isArray(b.codes) || !['terrain', 'rooms'].includes(gen.type)) continue;
    const codes = b.codes.flat().map(String).filter(c => refs.has(c));
    if (codes.length) out.push({ type: gen.type, params: gen.params, codes });
  }
  return out;
}

// Makes again, in the place where (the project: [mode, name]), the models of a restore point's data that are not there. onProgress(0 to 1)
// while it works; setRun(job or null): the job, to cancel it; live(): false when it is not wanted anymore (it stops, with the error
// 'cancel', as when the job is canceled). Returns how many were made
export async function remakeModels(data, where, { onProgress = null, setRun = null, live = null } = {}) {
  const recipes = recipesOf(data);
  if (!recipes.length) return 0;
  const have = new Set((await readModels(where, recipes.flatMap(r => r.codes), false)).map(m => m.asset));
  const todo = recipes.filter(r => r.codes.some(c => !have.has(c)));
  const refs = new Map((data.customModels || []).map(m => [String(m?.asset || ''), m]));
  let made = 0;
  for (const [k, r] of todo.entries()) {
    if (live && !live()) throw new Error('cancel');
    onProgress?.(k / todo.length);
    const save = async (code, files, opts) => {
      if (live && !live()) throw new Error('cancel');
      const ref = refs.get(String(code || ''));
      if (!ref || have.has(ref.asset)) return;
      const m = await saveBuiltModel(ref.label || String(ref.asset), files, { ...opts, where, code: ref.asset, id: ref.id | 0 });
      if (m.code !== ref.asset) throw new Error('remake');
      have.add(ref.asset);
      made++;
    };
    const part = (f) => onProgress?.((k + f) / todo.length);
    if (r.type === 'terrain') await remakeTerrain(r.params, where[0] === 'sp', save, part, setRun);
    else await remakeBuilding(r.params, save, part, setRun);
  }
  onProgress?.(1);
  return made;
}
