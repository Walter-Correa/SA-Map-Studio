// SPDX-License-Identifier: MPL-2.0
// Changing the id of an item that is already on the map (object, vehicle, actor, pickup) without losing what was done to it.
// - What the new id can take goes with the item: the materials of the indices it has, the paintjob and the tuning parts that
//   fit it. All the rest of the item (colors, movement, gate, attachment, animation, NPC, action...) does not depend on the id.
// - What it cannot take waits in `spare`, saved with the project, and comes back in the first id that has room for it.
// - `firstModel` and `firstLook` are the id and the look the item had before the first change: going back restores exactly that.
import { VEHICLE_COMPONENTS, isModValidForVehicle, isPaintjobValidForVehicle } from '../world/vehicleMods.js';
import { normalizeMaterial } from './materials.js';

const copy = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
const materials = (list) => (Array.isArray(list) ? list : []).map(normalizeMaterial).filter(Boolean).sort((a, b) => a.index - b.index);

export const idOf = (kind, o) => (kind === 'actors' ? (o.skin ?? 0) : o.model);
function putId(kind, o, id) {
  if (kind === 'actors') o.skin = id; else o.model = id;        // (an actor has no model field: one left here would go on saying the old skin)
}

// The part of an item that depends on its id
export function lookOf(kind, o) {
  if (kind === 'objects') return { materials: copy(o.materials) || [] };
  if (kind === 'vehicles') return { color1: o.color1 ?? -1, color2: o.color2 ?? -1, paintjob: o.paintjob ?? -1, components: [...(o.components || [])] };
  return {};
}
const flat = (kind, look) => {
  if (!look) return '';
  if (kind === 'vehicles') return JSON.stringify([look.color1, look.color2, look.paintjob, [...(look.components || [])].sort((a, b) => a - b)]);
  return kind === 'objects' ? JSON.stringify(materials(look.materials)) : '';
};

// The two fields as the project file keeps them (makeObject, makeVehicle...)
export function idMemory(kind, data) {
  const first = Number.isInteger(data.firstModel) ? data.firstModel : null;
  const out = { firstModel: first, firstLook: null, spare: null };
  const l = data.firstLook, s = data.spare;
  if (kind === 'objects') {
    if (first !== null && l && Array.isArray(l.materials)) out.firstLook = { materials: materials(l.materials) };
    if (s && Array.isArray(s.materials) && s.materials.length) out.spare = { materials: materials(s.materials) };
  } else if (kind === 'vehicles') {
    const parts = (v) => (Array.isArray(v) ? v.map(Number).filter(Number.isInteger) : []);
    if (first !== null && l && typeof l === 'object') out.firstLook = { color1: l.color1 ?? -1, color2: l.color2 ?? -1, paintjob: l.paintjob ?? -1, components: parts(l.components) };
    if (s && typeof s === 'object') {
      const spare = { paintjob: Number.isInteger(s.paintjob) ? s.paintjob : -1, components: parts(s.components) };
      if (spare.paintjob >= 0 || spare.components.length) out.spare = spare;
    }
  } else if (first !== null) out.firstLook = {};
  return out;
}

// Gives an item another id. slots: how many material indices the new object has (null: not known, so all of them stay)
export function moveToId(kind, o, id, slots = null) {
  if (idOf(kind, o) === id) return;
  if (!Number.isInteger(o.firstModel)) { o.firstModel = idOf(kind, o); o.firstLook = lookOf(kind, o); }
  putId(kind, o, id);
  const spare = o.spare || {};
  if (kind === 'objects') {
    const all = new Map((spare.materials || []).map(m => [m.index, m]));
    for (const m of o.materials || []) all.set(m.index, m);             // what the item shows wins over what was waiting
    const list = [...all.values()].sort((a, b) => a.index - b.index);
    const fits = (m) => slots === null || m.index < slots;
    o.materials = list.filter(fits);
    const rest = list.filter(m => !fits(m));
    o.spare = rest.length ? { materials: rest } : null;
  } else if (kind === 'vehicles') {
    const taken = new Set((o.components || []).map(c => VEHICLE_COMPONENTS[c]?.type));
    const parts = [...(o.components || []), ...(spare.components || []).filter(c => !taken.has(VEHICLE_COMPONENTS[c]?.type))];
    const paint = o.paintjob >= 0 ? o.paintjob : (spare.paintjob ?? -1);
    const paintFits = paint >= 0 && isPaintjobValidForVehicle(paint, id);
    o.components = parts.filter(c => isModValidForVehicle(c, id));
    o.paintjob = paintFits ? paint : -1;
    const rest = { paintjob: paintFits ? -1 : paint, components: parts.filter(c => !isModValidForVehicle(c, id)) };
    o.spare = rest.paintjob >= 0 || rest.components.length ? rest : null;
  }
  // back where it was, as it was: there is nothing left to go back to
  if (id === o.firstModel && (!o.firstLook || flat(kind, lookOf(kind, o)) === flat(kind, o.firstLook))) forgetFirst(o);
}

// Back to the id and the look from before the first change
export function backToFirst(kind, o, slots = null) {
  if (!Number.isInteger(o.firstModel)) return;
  const id = o.firstModel, look = o.firstLook;
  if (!look) { moveToId(kind, o, id, slots); forgetFirst(o); return; }         // an item saved before the look was kept
  putId(kind, o, id);
  Object.assign(o, copy(look));
  o.spare = null;
  forgetFirst(o);
}
function forgetFirst(o) { o.firstModel = null; o.firstLook = null; }

// An own model (or one picture of it) is leaving the project: what the items keep waiting cannot use it anymore
export function dropModel(o, model, tex = null) {
  for (const box of [o.spare, o.firstLook]) if (box?.materials) box.materials = box.materials.filter(m => !usesPicture(m, model, tex));
  if (o.spare?.materials && !o.spare.materials.length) o.spare = null;
}
const usesPicture = (m, model, tex) => m.model === model && (tex === null || String(m.texture).toLowerCase() === String(tex).toLowerCase());
