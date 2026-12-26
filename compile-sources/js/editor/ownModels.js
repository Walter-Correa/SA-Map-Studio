// SPDX-License-Identifier: MPL-2.0
// A project, a prefab or a file only names the own models its items use (modelRef); their files are in the models folder of the
// project or of the prefabs. Reading one of them, the models are looked for by their code and the items take the ids they have
// here (the model, the textures and the "mdl-" sprites).
import { makeCustomModel, mpFileName, modelLibrary } from './project.js';

export const customName = (id) => 'samsp_c' + id;

const sprite = (td) => /^mdl-(\d+):/i.exec(String(td?.text || ''));
const materialsOf = (o) => [...(o.materials || []), ...(o.spare?.materials || []), ...(o.firstLook?.materials || []), ...builtLooks(o)];
// The textures a terrain or a construction is made with that come from an own model (kept with the plan, in the group of its pieces)
const ownTexture = (l) => /^samsp_c\d+$/i.test(String(l?.txd || ''));
function builtLooks(o) {
  const q = o.group?.gen?.params;
  if (!q?.terrain && !q?.plan) return [];
  return [...(q.terrain?.layers || []), ...(q.plan?.stories || []).flatMap(s => (s.rooms || []).flatMap(r => Object.values(r.fin || {})))].filter(ownTexture);
}

// The models of a list that these items use
export function modelsOfItems(models, items) {
  const ids = new Set(), mps = new Set();
  for (const it of items) {
    for (const id of [it.model, it.firstModel]) if (Number.isInteger(id)) ids.add(id);
    if (it.lod && it.lod.of === it.model) ids.add(it.lod.model);       // (an own model as the far version of a piece: of a sculpted terrain)
    for (const m of materialsOf(it)) ids.add(m.model);
    const s = sprite(it);
    if (s) mps.add(-s[1]);
  }
  return (models || []).filter(m => ids.has(m.id) || (m.mpId && mps.has(m.mpId)));
}

// What a project or a prefab keeps of a model: its code, the ids its items have there and enough to show what it was
export const modelRef = ({ asset, id, mpId, label, kind, baseId, world, drawDist, textures, shade }) => ({ asset, id, mpId, label, kind, baseId, world, drawDist, textures, shade });

// Finds among the models there are (here) the ones that a project, a prefab or a file names, by their code; a model made again by
// hand has another code and is found by its name. The ones that are not there are added to `lost`: their items stay in the map,
// shown as a removed model, until the model comes back. Returns { ids (id in the file -> id here), mps (the same for
// AddSimpleModel), lost }
export function linkModels(refs, lost = [], here = modelLibrary.models) {
  const gone = [...lost], ids = new Map(), mps = new Map();
  const taken = new Set([...here, ...gone].map(m => m.id)), takenMp = new Set([...here, ...gone].map(m => m.mpId));
  for (const ref of refs || []) {
    if (!/^[0-9a-f]{8,32}$/.test(String(ref?.asset || ''))) continue;
    const label = String(ref.label || '').toLowerCase(), kind = ref.kind === 'picture' ? 'picture' : 'model';
    let own = [...here, ...gone].find(m => m.asset === ref.asset) || here.find(m => m.place !== 'h' && m.kind === kind && m.label.toLowerCase() === label);      // (h: of a draft of the AI)
    if (!own) {
      own = makeCustomModel({ ...ref, uid: ref.asset, dff: '', txd: '', col: '', missing: true });
      if (!own.id || taken.has(own.id)) own.id = modelLibrary.freeId(taken);
      if (!own.mpId || takenMp.has(own.mpId)) own.mpId = modelLibrary.freeMpId(takenMp);
      taken.add(own.id); takenMp.add(own.mpId);
      gone.push(own);
    }
    ids.set(ref.id, own.id);
    if (ref.mpId && own.mpId) mps.set(ref.mpId, own.mpId);
  }
  return { ids, mps, lost: gone };
}

// The items take the new ids (the items given are changed)
export function followModels(items, { ids, mps }) {
  for (const it of items) {
    if (ids.has(it.model)) it.model = ids.get(it.model);
    if (ids.has(it.firstModel)) it.firstModel = ids.get(it.firstModel);
    if (it.lod) { if (ids.has(it.lod.of)) it.lod.of = ids.get(it.lod.of); if (ids.has(it.lod.model)) it.lod.model = ids.get(it.lod.model); }
    for (const m of materialsOf(it)) if (ids.has(m.model)) { m.model = ids.get(m.model); m.txd = customName(m.model); }
    const s = sprite(it);
    if (s && mps.has(-s[1])) it.text = `mdl-${Math.abs(mps.get(-s[1]))}:${String(it.text).slice(s[0].length)}`;
  }
  return items;
}

// The textures replaced in the whole map that come from an own model
export const retexModel = (r) => { const m = /^samsp_c(\d+)$/i.exec(String(r.srcTxd || '')); return m ? +m[1] : 0; };
export function followRetex(list, { ids }) {
  for (const r of list || []) if (ids.has(retexModel(r))) r.srcTxd = customName(ids.get(retexModel(r)));
  return list;
}

// Items read from Pawn code name the models by their AddSimpleModel id (negative) and the textures by the name of the files:
// the ones there are here go back to the ids the editor uses
export function modelsFromPawn(items, models) {
  const own = new Map((models || []).filter(m => m.mpId).map(m => [m.mpId, m]));
  if (!own.size) return items;
  for (const it of items) {
    if (own.has(it.model)) it.model = own.get(it.model).id;
    for (const m of it.materials || []) {
      const c = own.get(m.model);
      if (c && String(m.txd).toLowerCase() === mpFileName(c)) { m.model = c.id; m.txd = customName(c.id); }
    }
  }
  return items;
}
