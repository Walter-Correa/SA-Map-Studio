// SPDX-License-Identifier: MPL-2.0
// What the AI may do, always in the draft. Each command says what it takes (find_commands shows it) and gives the items it made or changed; the math of the
// rows, the heights and the turns is done here, so that the AI says what it wants and not hundreds of positions. Nothing here runs code of the AI, reads or
// writes files, or reaches anything besides the items of the draft.
import * as THREE from 'three';
import { app, store } from '../ui/common.js';
import { copyData, fitRecordings, modelLibrary, newGroupId, npcLimit, npcRole, prepareImportItems, relinkItems } from '../editor/project.js';
import { isCarriage } from '../editor/trains.js';
import { toSingleplayerImport } from '../ui/singleplayer.js';
import { getLocalBox, MARK_HEIGHT, PED_GROUND } from '../editor/editor.js';
import { followModels, linkModels, modelsFromPawn, modelsOfItems } from '../editor/ownModels.js';
import { boatFloat, isBoat } from '../world/vehicleNames.js';
import { leanOf, leanMark, anglesOf } from '../editor/groundFollow.js';
import { pathCurve, pathPieces, fittedPoint, longSide, repeatDefaults, repeatMatrices, transformItem, REPEAT_NAMES, REPEAT_TYPES } from '../editor/builder.js';
import { dice, newSeed } from '../editor/scatter.js';
import { importAny } from '../editor/importers.js';
import { editableOf, worldItem } from '../editor/lodLink.js';
import { sameFile, sameModel } from '../editor/mapArea.js';
import { moveTargets, offsetsFrom, placeFrom } from '../editor/moveRoute.js';
import { moveRest, quarterOf, restOf, zoneMoved } from '../editor/wholeMove.js';
import { backParts, takeParts } from '../editor/groupKeep.js';
import { freeName, nameCopies } from '../editor/builtNames.js';
import { streetWay } from '../editor/npcRoute.js';
import { BRUSH_MIXES } from '../data/brushMixes.js';
import { t } from '../ui/i18n.js';
import { categoryOf } from '../world/gamedata.js';
import { AiError, rest, until } from './link.js';
import { FILE_ABOUT, userFiles } from './files.js';
import { COMMANDS } from './list.js';
import { Land, matrixOf, solidOf, turnOf, workIn } from './land.js';
import { closeDraft, draftNow, dropEmpty, dropLeft, elsewhere, hiddenIn, howToChange, isSetting, mustBeFree, openDraft, otherOf, shownProjects, shutOf } from './draft.js';
import { bringBack } from './keep.js';
import { lookedAt, markPlace, mark } from './mark.js';
import { along, streetNear } from './street.js';
import { boundsOf, inside, isObjectModel, itemLine, lanes, num, placeName, quoted } from './query.js';
import { checkDraft } from './check.js';
import { commandHere, noCommand } from './guide.js';
import { sceneOf } from './scene.js';
import { lookOf } from './looks.js';
import { separateCoplanar } from '../editor/editTools.js';
import { issuesOf } from '../ui/diagnosis.js';

export { COMMANDS };

export const MOST = 200, MOST_REMOVED = 1000, MOST_ROWS = 1000;
const ROOMS = 900;                                // m: over this are the interiors, some of them right above the streets
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const r4 = (v) => Math.round(v * 1e4) / 1e4, turn360 = (a) => r4(((a % 360) + 360) % 360);

// ---------------------------------------------------------------------------------------------- models
// Loads the models, so that their real boxes are known. A number that is not an object of the catalog is refused (any: vehicles and people too)
export async function loadModels(ids, job, any = false) {
  const want = [...new Set(ids)], bad = any ? [] : want.filter(i => !isObjectModel(i));
  if (bad.length) throw new AiError(`Not objects of the catalog: ${bad.join(', ')}. Use find_models to choose.`);
  app.models.keepFor(want);
  let left = want.filter(i => !app.models.ready.get(i)), going = 0;
  left = left.map(id => { going++; app.models.getModel(id).catch(() => null).then(() => { going--; }); return id; });
  await until(() => { app.models.pumpUploads?.(6); return !going; }, job, 30000);
  const lost = left.filter(i => !app.models.ready.get(i));
  if (lost.length) throw new AiError(`These models could not be read: ${lost.join(', ')}.`);
  if (!any) await until(() => want.every(i => solidOf(i) !== undefined), job, 20000);
}
// The models of items that are there already. One that is not in the catalog (a weapon as decoration, a model that is gone) stops nothing: its size is not known
export async function loadItems(ids, job) {
  const want = [...new Set(ids)], known = want.filter(isObjectModel), rest = want.filter(i => !known.includes(i) && app.gd.models.has(i));
  for (const [l, any] of [[known, false], [rest, true]]) if (l.length) { try { await loadModels(l, job, any); } catch { job?.check(); } }
}
export const boxOf = (id) => { const top = app.models.ready.get(id); return top ? getLocalBox(top) : new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)); };

// The part of a model that is near the ground (its lowest 2 m), where it is solid: the pole of a lamp and the trunk of a tree, not the arm or the leaves
const feet = new WeakMap();                       // the loaded model -> its foot: it leaves memory with the model
export function footOf(id) {
  const model = app.models.ready.get(id);
  if (feet.has(model)) return feet.get(model);
  const b = boxOf(id), col = solidOf(id), top = b.min.z + 2, f = new THREE.Box3();
  if (col?.verts && col.faces) for (let i = 0; i < col.faces.length; i++) { const k = col.faces[i] * 3; if (col.verts[k + 2] < top) f.expandByPoint(new THREE.Vector3(col.verts[k], col.verts[k + 1], col.verts[k + 2])); }
  if (col?.boxes) for (let i = 0; i < col.boxes.length; i += 6) if (col.boxes[i + 2] < top) { f.expandByPoint(new THREE.Vector3(...col.boxes.slice(i, i + 3))); f.expandByPoint(new THREE.Vector3(...col.boxes.slice(i + 3, i + 6))); }
  if (col?.spheres) for (let i = 0; i < col.spheres.length; i += 4) { const [x, y, z, r] = col.spheres.slice(i, i + 4); if (z - r < top) { f.expandByPoint(new THREE.Vector3(x - r, y - r, z - r)); f.expandByPoint(new THREE.Vector3(x + r, y + r, z + r)); } }
  const out = f.isEmpty() ? b.clone() : f;
  out.min.z = b.min.z; out.max.z = Math.min(b.max.z, Math.max(out.max.z, b.min.z + 0.3));
  if (model && col !== undefined) feet.set(model, out);
  return out;
}

// The way a model looks, in degrees of its own space: the one it is known to have (looks.js); else to the side its arm or its body goes out from its foot, else across its long side
export function frontOf(id) {
  const known = lookOf(id);
  if (known !== null) return known;
  const b = boxOf(id), f = footOf(id), dx = (b.min.x + b.max.x - f.min.x - f.max.x) / 2, dy = (b.min.y + b.max.y - f.min.y - f.max.y) / 2, sx = b.max.x - b.min.x, sy = b.max.y - b.min.y;
  if (Math.hypot(dx, dy) > 0.15 * Math.max(sx, sy)) return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 180) : (dy > 0 ? 90 : 270);
  return sx < sy * 0.95 ? 0 : 270;
}

// ---------------------------------------------------------------------------------------------- places
// An object standing on the ground of a place. o: { rz, floor (the height to stand at or under), lean, sink, not }
export function stand(land, model, x, y, o = {}) {
  const g = land.at(x, y, o.floor ?? null, o.not || null);
  if (!g) throw new AiError(`There is no ground at ${num(x)}, ${num(y)}.`);
  const b = boxOf(model), half = Math.min(b.max.x - b.min.x, b.max.y - b.min.y) / 2;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (o.rz || 0) * D2R);
  const n = o.lean ? land.normal(x, y, g.z, o.not || null, Math.max(0.3, Math.min(half, 1.5))) : null, slope = n && n.z > 0.5 && n.z < 0.999999 ? n : null;
  if (slope) q.premultiply(leanOf(slope));
  const up = new THREE.Vector3(0, 0, -b.min.z - (o.sink || 0)).applyQuaternion(q), rot = slope ? anglesOf(q) : { rx: 0, ry: 0, rz: turn360(o.rz || 0) };
  return { kind: 'objects', model, x: r4(x + up.x), y: r4(y + up.y), z: r4(g.z + up.z), ...rot, ...(slope ? { lean: leanMark(slope, q, rot) } : {}) };
}

// Is the place free for the foot of an object? it: an object as stand gives it; not: uids that do not count
const isFree = (land, it, not = null, more = 0) => {
  const f = footOf(it.model);
  return !land.touching([f.min.x - more, f.min.y - more, f.min.z + 0.25, f.max.x + more, f.max.y + more, Math.max(f.max.z, f.min.z + 0.5)], matrixOf(it), not).length;
};

// The box of items in the map
export function boxOfItems(p, uids) {
  const b = new THREE.Box3();
  for (const u of uids) {
    const o = p.find(u);
    if (Number.isFinite(o?.minx)) b.expandByPoint(new THREE.Vector3(o.minx, o.miny, 0)).expandByPoint(new THREE.Vector3(o.maxx, o.maxy, 0));
    if (!Number.isFinite(o?.x)) continue;
    b.union(p.kindOf(u) === 'objects' ? boxOf(o.model).clone().applyMatrix4(matrixOf(o)) : new THREE.Box3(new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(o.x, o.y, o.z)));
  }
  return b;
}

// Where one street or ground goes over another (a bridge), the one nearest to the height a thing already has; null where there is one only
function sameLevel(c, at, z, uids) {
  const all = c.land.surfaces(at[0], at[1]).filter(s => s.land && !s.tree && !uids.includes(s.item?.uid));
  return all.length > 1 && Number.isFinite(z) ? all.reduce((m, s) => (Math.abs(s.z - z) < Math.abs(m.z - z) ? s : m)).z : null;
}
// How high the place of an item that is not an object is over what it stands on (a vehicle: its model is loaded)
export const upOf = (kind, o) => (kind === 'vehicles' ? -boxOf(o.model).min.z : kind === 'actors' ? PED_GROUND : kind === 'pickups' || kind === 'labels' ? MARK_HEIGHT : 0);
// These items without the ones that hang on another of them: those go with it
const heads = (p, uids) => { const all = new Set(uids); return uids.filter(u => !all.has(p.find(u).attach?.to)); };

// The height of what goes to the ground when items are put in a place: the base of the objects; a vehicle, a person or a pickup is over the ground (its place is
// its middle), so they keep the height they had over it
async function baseOf(c, uids, box) {
  if (uids.some(u => c.p.kindOf(u) === 'objects')) return box.min.z;
  const all = uids.map(u => c.p.find(u)).filter(o => Number.isFinite(o?.z)), cars = all.filter(o => c.p.kindOf(o.uid) === 'vehicles').map(o => o.model);
  if (cars.length) await loadItems(cars, c.job);
  await c.land.load(all.map(o => [o.x, o.y]), 2, c.job);
  let low = Infinity;
  for (const o of all) {
    const g = c.land.at(o.x, o.y, o.z + 0.3), over = g ? o.z - g.z : -1;
    low = Math.min(low, over >= 0.05 && over < 4 ? g.z : o.z - upOf(c.p.kindOf(o.uid), o));
  }
  return Number.isFinite(low) ? low : box.min.z;
}

// A copy of an item, on its own: not attached, in no group, without its movement
const copyOf = (p, u) => ({ ...copyData(p.find(u)), kind: p.kindOf(u), uid: undefined, attach: null, gate: null, move: null, group: null, origin: null, comment: '', preComment: '', blankLinesBefore: 0 });

// ---------------------------------------------------------------------------------------------- arguments
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isXY = (v) => Array.isArray(v) && v.length >= 2 && v.length <= 3 && v.every(isNum) && Math.abs(v[0]) < 20000 && Math.abs(v[1]) < 20000 && Math.abs(v[2] ?? 0) < 20000;
export const TYPES = {
  number: [isNum, 'a number'], whole: [Number.isInteger, 'a whole number'], yes: [v => typeof v === 'boolean', 'true or false'], text: [v => typeof v === 'string', 'a text'],
  xy: [isXY, '[x, y] or [x, y, z]'], points: [v => Array.isArray(v) && v.length >= 2 && v.length <= 200 && v.every(isXY), 'a list of [x, y] (2 to 200)'],
  way: [v => isXY(v) || (Array.isArray(v) && v.length >= 1 && v.length <= 200 && v.every(isXY)), '[x, y], or a list of them: one after the other'],
  area: [v => Array.isArray(v) && v.length >= 3 && v.length <= 200 && v.every(isXY), 'the corners of an area: [[x, y], ...]'],
  model: [Number.isInteger, 'the number of a model'], models: [v => Number.isInteger(v) || (Array.isArray(v) && v.length > 0 && v.length <= 20 && v.every(Number.isInteger)), 'the number of a model, or a list of them used in turn'],
  items: [v => typeof v === 'string' || (Array.isArray(v) && v.length > 0 && v.every(u => typeof u === 'string')), 'items: a name given with "as", the name of a group, a list of ids, "selected" (by the user), "draft" (all you made) or "all" (the whole project)'],
  list: [v => Array.isArray(v) && v.length > 0 && v.every(o => o && typeof o === 'object'), 'a list of { ... }'],
  any: [() => true, ''],
};

// What the simpler AIs write in another way, where the meaning is plain: numbers and lists as text, a place as { x, y }, one thing without its list
const parsed = (v) => { if (typeof v !== 'string') return v; const s = v.trim(); try { return JSON.parse(s); } catch { const n = s.split(',').map(Number); return s && n.every(Number.isFinite) ? n : v; } };
const placeOf = (v) => { v = parsed(v); return v && typeof v === 'object' && !Array.isArray(v) && 'x' in v && 'y' in v ? [v.x, v.y, v.z].filter(k => k !== undefined && k !== null).map(parsed) : Array.isArray(v) ? v.map(parsed) : v; };
const WORDS = new Set(['text', 'name', 'comment', 'label', 'title', 'plate']);          // (a text that is only digits stays a text)
function partOf(o) {                              // one of a list: { model, at, rz }
  if (typeof o === 'number') return { model: o };
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const { x, y, z, ...rest } = o, out = !('at' in o) && x !== undefined && y !== undefined ? { ...rest, at: { x, y, z } } : { ...o };
  for (const k of Object.keys(out)) { if (out[k] === null) delete out[k]; else if (k === 'at') out.at = placeOf(out.at); else if (typeof out[k] === 'string' && !WORDS.has(k) && out[k].trim() && Number.isFinite(+out[k])) out[k] = +out[k]; }
  return out;
}
export function fitArg(type, v) {
  const bare = type.replace('!', '');
  if (bare.includes('|')) return typeof v === 'string' ? bare.split('|').find(c => c.toLowerCase() === v.trim().toLowerCase()) ?? v : v;
  if (bare === 'text') return typeof v === 'number' ? String(v) : v;
  if (bare === 'any') return typeof v === 'string' && v.trim() && Number.isFinite(+v) ? +v : v;
  if (bare === 'items') { const l = typeof v === 'string' && v.trim().startsWith('[') ? parsed(v) : v; return l; }
  if (bare === 'xy') return placeOf(v);
  if (bare === 'way') { const l = placeOf(v); return Array.isArray(l) && l.some(q => q && typeof q === 'object') ? l.map(placeOf) : l; }
  if (bare === 'points' || bare === 'area') { const l = parsed(v); return Array.isArray(l) ? l.map(placeOf) : l; }
  if (bare === 'list') { const l = parsed(v); return Array.isArray(l) ? l.map(o => partOf(parsed(o))) : l && typeof l === 'object' ? [partOf(l)] : l; }
  const l = parsed(v);
  return bare === 'yes' && typeof l === 'number' ? l > 0 : bare !== 'models' && Array.isArray(l) && l.length === 1 ? l[0] : l;
}
export function checkArgs(name, spec, args) {
  for (const k of Object.keys(args)) if (args[k] === null) delete args[k];            // (what some AIs write for "not said")
  for (const [k, [type]] of Object.entries(spec)) if (args[k] !== undefined) args[k] = fitArg(type, args[k]);
  for (const k of Object.keys(args)) if (!spec[k]) throw new AiError(`${name}: it has no "${k}". It takes ${Object.keys(spec).length ? ': ' + Object.keys(spec).join(', ') : 'nothing'}.`.replace('takes :', 'takes:'));
  for (const [k, [type, about]] of Object.entries(spec)) {
    const must = type.endsWith('!'), bare = type.replace('!', ''), v = args[k], choices = bare.includes('|') ? bare.split('|') : null;
    if (v === undefined) { if (must) throw new AiError(`${name}: "${k}" is missing (${[choices ? 'one of ' + choices.join(', ') : '', about].filter(Boolean).join(': ') || TYPES[bare][1]}).`); continue; }
    if (choices ? !choices.includes(v) : !TYPES[bare][0](v)) throw new AiError(`${name}: "${k}" must be ${choices ? 'one of ' + choices.join(', ') : TYPES[bare][1]}${bare === 'list' && about ? ' (' + (about.length > 200 ? about.slice(0, 200) + '...' : about) + ')' : ''}.`);
  }
}

// The items of a group, by its name or its id: a construction goes with its furniture
function inGroup(p, name) {
  const is = (o) => o.group && (o.group.name === name || o.group.id === name), of = p.objects.filter(is), furn = new Set(of.map(o => o.group.gen?.params?.plan?.furn).filter(Boolean));
  return of.length ? p.objects.filter(o => is(o) || furn.has(o.group?.id)).map(o => o.uid) : [name];
}
// Were all of these items of the project, and are out in the draft? (the furniture of a house goes with it)
function goneOut(c, v) {
  const { live } = c.draft, uids = [].concat(v).flatMap(u => (typeof u !== 'string' ? [] : live.find(u) ? [u] : inGroup(live, u)));
  return uids.length > 0 && uids.every(u => live.find(u) && !c.p.find(u));
}
// The items with a place on the map, as "Mover todo o projeto" takes them
const wholeOf = (p) => ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds'].flatMap(k => p[k].map(o => o.uid));
// The items said in a command: uids of the draft. shut: also the ones the user locked or hid (what works with the map list itself, or with all of the project)
// screen: also the TextDraws, whose x and y are on the screen of the player and not on the map
export function pick(c, v, { attached = false, shut: any = false, screen = false } = {}) {
  const { p, draft } = c;
  if (typeof v !== 'string' && !(Array.isArray(v) && v.every(u => typeof u === 'string'))) throw new AiError(`Items are ${TYPES.items[1]}.`);
  let uids = v === 'all' ? wholeOf(p) : v === 'selected' ? app.editor.selection.slice() : v === 'draft' ? [...draft.rows().values()].filter(r => r.after.data && !isSetting(r.uid)).map(r => r.uid).concat(c.touched) : typeof v === 'string' && draft.names.has(v) ? draft.names.get(v) : typeof v === 'string' ? (p.find(v) ? [v] : inGroup(p, v)) : v.flatMap(u => (p.find(u) ? [u] : draft.names.get(u) || inGroup(p, u)));
  uids = [...new Set(uids)];
  if (v === 'selected' || v === 'draft') uids = uids.filter(u => p.find(u) && (screen || p.kindOf(u) !== 'textDraws'));
  // (some of what has a name may be gone meanwhile: the name is of the ones that are left)
  if (typeof v === 'string' && draft.names.has(v)) { uids = uids.filter(u => p.find(u)); if (!uids.length) throw new AiError(`Nothing of ${JSON.stringify(v)} is left in the draft.`); }
  const lost = uids.filter(u => !p.find(u)), away = lost.length ? lost : v === 'selected' && !uids.length ? app.editor.selection : [];
  const far = away.length ? elsewhere(p, away) : null;
  if (far) throw far;
  if (v === 'selected') { const n = app.editor.selection.filter(u => !p.find(u) && otherOf(p, u)).length; if (n) c.note?.(`${n} of the selected items are of another project on the map, and stay as they are: a run changes one project`); }
  if (goneOut(c, lost)) throw new AiError(`${lost.length > 1 ? `${lost.length} of these items` : JSON.stringify(lost[0])} went out in this draft already.`);
  if (lost.length) throw new AiError(`There is no item or name ${lost.slice(0, 5).map(u => JSON.stringify(u)).join(', ')} in the draft. The names given so far: ${[...draft.names.keys()].join(', ') || 'none'}.`);
  if (!uids.length) throw new AiError(v === 'selected' ? 'The user selected no item of the project.' : 'There are no items there.');
  if (!screen && uids.some(u => p.kindOf(u) === 'textDraws')) throw new AiError('A TextDraw is on the screen of the player, not on the map: change_textdraws and arrange_textdraws change them.');
  if (!any) mustBeFree(draft.live, uids);
  if (v === 'all') return attached ? uids : uids.filter(u => !p.find(u).attach?.to);
  if (!attached) { const held = uids.filter(u => p.find(u).attach?.to && !uids.includes(p.find(u).attach.to)); if (held.length) throw new AiError(`${held[0]} is attached to ${p.find(held[0]).attach.to}: change that one, and this one goes with it.`); }
  return uids;
}
// With what hangs on them, and the points of the races
const withKids = (p, uids) => { const all = new Set(uids); for (let n = -1; n !== all.size;) { n = all.size; for (const o of p.objects) if (o.attach?.to && all.has(o.attach.to)) all.add(o.uid); } return withPoints(p, [...all]); };
const withPoints = (p, uids) => { const of = new Set(uids.filter(u => p.kindOf(u) === 'races')); return of.size ? [...new Set([...uids, ...p.checkpoints.filter(o => of.has(o.route)).map(o => o.uid)])] : uids; };

// (what the project takes away of the map stays where the map has it: it is not moved nor copied)
const GONE = ['removed', 'vegRemoved'];
// Moves items, and what hangs on them, by a transform of the map
export function carry(p, label, uids, matrix, turn = 0) {
  const all = withKids(p, uids), same = new THREE.Matrix3().setFromMatrix4(matrix).equals(new THREE.Matrix3());       // (moved and not turned: the angles stay as they are written)
  p.updateItems(label, all, (o) => {
    const k = p.kindOf(o.uid), flat = k !== 'objects';
    if (GONE.includes(k)) return;
    const was = { ...o, rz: Number.isFinite(o.angle) ? o.angle : o.rz || 0 };
    if (k === 'gangZones') Object.assign(o, zoneMoved(o, matrix));
    if (k === 'bounds' && quarterOf(matrix)) [o.sx, o.sy] = [o.sy, o.sx];
    if (!Number.isFinite(o.x)) return;
    const n = transformItem(was, matrix, flat);
    if (same) for (const k of ['rx', 'ry', 'rz']) delete n[k];
    else if (Number.isFinite(o.angle)) { o.angle = n.rz; delete n.rz; } else if (flat && !Number.isFinite(o.rz)) delete n.rz;
    Object.assign(o, n);
    moveTargets(o, matrix, turn);
  });
  return all;
}
// The same for all of the project: the entrances, the cameras, the zones and the places in the actions go too
function carryAll(p, label, uids, matrix, turn = 0) {
  const rest = restOf(p, uids), others = [...rest.zones, ...rest.places.list, ...rest.places.bounds, ...rest.npcs, ...rest.targets].map(o => o.uid), all = carry(p, label, uids, matrix, turn);
  let done = false;
  const go = () => { if (!done) moveRest(p, rest, matrix); done = true; };
  p.updateItems(label, [...new Set(others)], go);
  go();
  return [...new Set([...all, ...others])];
}
export const shift = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const aboutZ = (c, deg) => shift(c.x, c.y, 0).multiply(new THREE.Matrix4().makeRotationZ(deg * D2R)).multiply(shift(-c.x, -c.y, 0));

const room = (n, most = MOST) => { if (n > most) throw new AiError(`That would be ${n} items: one command makes up to ${most}. Use a bigger distance, a smaller area or two commands.`); };

// Where a command works when it says no place: the marked one, or the one the camera of the user looks at
export function whereOf(a, name) {
  if (a.at) return { x: a.at[0], y: a.at[1], z: a.at[2] ?? null };
  const m = markPlace() || lookedAt();
  if (!m) throw new AiError(`${name}: say where, with at [x, y]. The user marked no place, and their camera looks at no ground.`);
  return m;
}
const areaOf = (a, name) => {
  if (a.area) return a.area;
  if (a.at && a.radius) return Array.from({ length: 32 }, (_, i) => [a.at[0] + a.radius * Math.cos(i / 16 * Math.PI), a.at[1] + a.radius * Math.sin(i / 16 * Math.PI)]);
  if (mark.area && !a.at) return mark.area;
  throw new AiError(`${name}: say where, with area, or with at and radius.`);
};

// The buildings of the map a command works on
const BUILDINGS = {
  buildings: ['list', '[{ "model": 1226, "at": [x, y, z] }, ...], as query_map buildings gives them'], area: ['area', 'or all in an area'], at: ['xy', 'or in a circle: its middle'], radius: ['number', 'and its meters'],
  everywhere: ['yes', 'true, with model: all of this model, in the whole map'], file: ['text', 'Singleplayer: or all of one file of the map ("laes.ipl")'], model: ['model', 'only this model'], category: ['text', 'only this category'],
};
export async function buildingsOf(c, a, name) {
  const { hidden } = c.land, st = app.streamer, want = a.category?.trim().toLowerCase(), all = want && [...new Set([...app.gd.models.values()].map(categoryOf))], kind = want && all.find(k => k.toLowerCase() === want || t(k).toLowerCase() === want);
  if (want && !kind) throw new AiError(`${name}: there is no category ${JSON.stringify(a.category)}. They are: ${all.map(k => t(k)).join(', ')}.`);
  const good = (i) => (a.model === undefined || i.id === a.model) && (!kind || categoryOf(i.def) === kind);
  if (a.buildings) {
    const out = [], lost = [];
    for (const [i, o] of a.buildings.entries()) {
      checkArgs(`${name}, building ${i + 1}`, { model: ['model!', 'number'], at: ['xy!', 'place'] }, o);
      const near = st.instancesNear(o.at[0], o.at[1], o.at[2] ?? 0, o.at.length > 2 ? 1 : 1e4, o.model).filter(k => !hidden.has(k.index) && !k.isLod && Math.hypot(k.x - o.at[0], k.y - o.at[1]) < 1);
      if (near.length) out.push(near[0]); else lost.push(`${o.model} at ${o.at.join(', ')}`);
    }
    if (lost.length) throw new AiError(`${name}: not on the map there: ${lost.slice(0, 5).join('; ')}. query_map buildings gives the places.`);
    return out;
  }
  if (a.everywhere) {
    if (a.model === undefined) throw new AiError(`${name}: everywhere takes model.`);
    return sameModel(app.editor, { id: a.model }).filter(i => !hidden.has(i.index) && good(i));
  }
  if (a.file !== undefined) {
    if (c.p.mode !== 'sp') throw new AiError(`${name}: file is for Singleplayer. Say an area.`);
    const low = a.file.trim().toLowerCase().replace(/\.ipl$/, ''), ipl = [...app.gd.iplFiles.keys()].find(k => k.toLowerCase().replace(/\.ipl$/, '').split(/[\\/]/).pop() === low);
    if (!ipl) throw new AiError(`${name}: there is no file ${JSON.stringify(a.file)}. Some of them: ${[...app.gd.iplFiles.keys()].slice(0, 12).join(', ')}.`);
    return sameFile(app.editor, ipl).filter(i => !hidden.has(i.index) && !i.isLod && good(i));
  }
  const area = a.radius && a.at ? null : areaOf(a, name), b = area && boundsOf(area), x = area ? (b.x0 + b.x1) / 2 : a.at[0], y = area ? (b.y0 + b.y1) / 2 : a.at[1], r = area ? Math.hypot(b.x1 - x, b.y1 - y) : a.radius;
  await c.land.load([[x, y]], r, c.job);
  return c.land.buildings(x, y, r, a.at?.[2] ?? null, good).map(e => e.inst).filter(i => (!area || inside(area, i.x, i.y)) && ((area?.[0][2] ?? a.at?.[2] ?? 0) > ROOMS) === (i.z > ROOMS));
}

// The things that are put in a place that already has some: each one goes to the nearest place where it touches nothing, nor the ones put with it
const GAP = 0.15;
async function keepClear(c, all, asked, most, a) {
  await loadItems(c.p.objects.filter(o => all.some(s => Math.hypot(o.x - s.x, o.y - s.y) < most + 25)).map(o => o.model), c.job);
  // (the plants have no collision, and the trees only their trunk: for them the foot of the model counts)
  const footed = (s) => { const f = footOf(s.model), r = (s.rz || 0) * D2R, x = (f.min.x + f.max.x) / 2, y = (f.min.y + f.max.y) / 2; return { x: s.x + x * Math.cos(r) - y * Math.sin(r), y: s.y + x * Math.sin(r) + y * Math.cos(r), z: s.z + f.min.z, r, w: (f.max.x - f.min.x) / 2 + GAP / 2, d: (f.max.y - f.min.y) / 2 + GAP / 2 }; };
  const meet = (p, q) => Math.abs(p.z - q.z) < 2.5 && [p.r, p.r + Math.PI / 2, q.r, q.r + Math.PI / 2].every(k => {
    const u = Math.cos(k), v = Math.sin(k), reach = (o) => Math.abs(Math.cos(o.r) * u + Math.sin(o.r) * v) * o.w + Math.abs(Math.cos(o.r) * v - Math.sin(o.r) * u) * o.d;
    return Math.abs((p.x - q.x) * u + (p.y - q.y) * v) < reach(p) + reach(q);
  });
  const old = c.p.objects.filter(o => o.group?.gen?.type !== 'terrain' && app.models.ready.get(o.model)).map(footed).filter(o => o.w < 8 && o.d < 8), put = [], stuck = [];
  let moved = 0, far = 0;
  for (const [i, s] of all.entries()) {
    if (asked[i].at.length > 2) { put.push(footed(s)); continue; }
    const b = footOf(s.model), first = c.land.at(s.x, s.y, a.floor ?? null)?.z;
    const free = (k) => { const f = footed(k); return !put.some(q => meet(f, q)) && !old.some(q => meet(f, q)) && !c.land.touching([b.min.x - GAP, b.min.y - GAP, b.min.z + 0.3, b.max.x + GAP, b.max.y + GAP, Math.max(b.max.z, b.min.z + 0.6)], matrixOf(k)).length; };
    let good = free(s) ? s : null;
    for (let r = 0.5; !good && r <= most; r += 0.5) for (let k = 0, n = Math.max(8, Math.round(r * 6)); k < n && !good; k++) {
      await rest(c.job);
      const x = s.x + Math.cos(k / n * 2 * Math.PI) * r, y = s.y + Math.sin(k / n * 2 * Math.PI) * r, g = c.land.at(x, y, a.floor ?? null);
      if (!g || g.water !== undefined || (first !== undefined && Math.abs(g.z - first) > 1)) continue;
      const one = { ...stand(c.land, s.model, x, y, { rz: asked[i].rz, floor: a.floor, lean: a.lean, sink: a.sink }) };
      if (free(one)) { good = one; moved++; far = Math.max(far, r); }
    }
    if (good) all[i] = good; else stuck.push(s.model);
    put.push(footed(all[i]));
  }
  if (moved) c.note(`${moved} of them moved, up to ${num(far, 1)} m, to touch nothing`);
  if (stuck.length) c.note(`no free place within ${num(most)} m for ${stuck.length} of them (${[...new Set(stuck)].join(', ')}): they are where you said`);
}
const LEAN = ['yes', 'leans with the slope of the ground (false: upright)'];
const FLOOR = ['number', 'stand on the surface at this height or under it: for rooms, roofs and under bridges. Without it: the ground'];

// ---------------------------------------------------------------------------------------------- the commands
Object.assign(COMMANDS, {
  add_objects: {
    about: 'puts objects one by one: furniture, signs, a bench here and there',
    args: { objects: ['list!', '[{ "model": 1280, "at": [x, y], "rz": 90 }, ...], up to 200. at with z: exactly there (z is the origin of the model, not its base); without z: on the ground. Also rx, ry (degrees)'], clear: ['number', 'meters each one may move from its place, 0 to 20, so that it touches nothing that is there: say 4 to add things to a place that already has some'], floor: FLOOR, lean: LEAN, sink: ['number', 'meters into the ground'] },
    async run(c, a) {
      room(a.objects.length);
      for (const [i, o] of a.objects.entries()) checkArgs(`add_objects, object ${i + 1}`, { model: ['model!', 'number'], at: ['xy!', 'place'], rz: ['number', ''], rx: ['number', ''], ry: ['number', ''] }, o);
      await loadModels(a.objects.map(o => o.model), c.job);
      await c.land.load(a.objects.map(o => o.at), 3, c.job);
      if (a.clear !== undefined && !(a.clear >= 0 && a.clear <= 20)) throw new AiError('add_objects: clear goes from 0 to 20 meters.');
      const all = a.objects.map(o => {
        const s = o.at.length > 2 ? { kind: 'objects', model: o.model, x: o.at[0], y: o.at[1], z: o.at[2], rx: 0, ry: 0, rz: turn360(o.rz || 0) } : stand(c.land, o.model, o.at[0], o.at[1], { rz: o.rz, floor: a.floor, lean: a.lean, sink: a.sink });
        if (o.rx) s.rx = turn360(s.rx + o.rx);
        if (o.ry) s.ry = turn360(s.ry + o.ry);
        return s;
      });
      if (a.clear) await keepClear(c, all, a.objects, a.clear, a);
      return c.add(all);
    },
  },
  move: {
    about: 'moves items, by a distance or to a place, keeping them as they are among themselves',
    args: { items: ['items!', 'what to move'], by: ['xy', '[x, y] or [x, y, z] meters'], to: ['xy', 'the new place of the middle of their base; without z, on the ground'], floor: FLOOR },
    async run(c, a) {
      if (!a.by === !a.to) throw new AiError('move: say by or to (one of them).');
      const all = a.items === 'all', uids = withPoints(c.p, pick(c, a.items, { shut: all }));
      let d = a.by;
      if (a.to) {
        await loadItems(uids.filter(u => c.p.kindOf(u) === 'objects').map(u => c.p.find(u).model), c.job);
        const b = boxOfItems(c.p, uids), m = b.getCenter(new THREE.Vector3());
        let z = a.to[2];
        if (z === undefined) { await c.land.load([a.to], 1, c.job); z = c.land.at(a.to[0], a.to[1], a.floor ?? sameLevel(c, a.to, b.min.z, uids), new Set(uids))?.z; if (z === undefined) throw new AiError('move: there is no ground there.'); }
        d = [a.to[0] - m.x, a.to[1] - m.y, z - await baseOf(c, uids, b)];
      }
      return (all ? carryAll : carry)(c.p, 'move', uids, shift(d[0], d[1], d[2] || 0));
    },
  },
  rotate: {
    about: 'turns items around one point, or each one in its place; seen from above, or on another axis (to lay a thing down, to lean it)',
    args: { items: ['items!', 'what to turn'], by: ['number', 'degrees, counterclockwise'], axis: ['x|y|z', 'the axis it turns around (z: seen from above). x and y are only for objects'], own: ['yes', 'true: the axis of the object itself, not of the map'], around: ['xy', 'the point; without it, the middle of the items'],
      each: ['yes', 'true: each one in its own place'], to: ['any', 'instead of by: the exact turn of each one, [rx, ry, rz] or only rz'] },
    async run(c, a) {
      if ((a.by === undefined) === (a.to === undefined)) throw new AiError('rotate: say by or to (one of them).');
      const whole = a.items === 'all', uids = pick(c, a.items, { shut: whole }), axis = a.axis || 'z', all = new Set(), at = (o) => new THREE.Vector3(o.x, o.y, o.z || 0);
      await loadItems(uids.filter(u => c.p.kindOf(u) === 'objects').map(u => c.p.find(u).model), c.job);
      if (axis !== 'z' && uids.some(u => c.p.kindOf(u) !== 'objects')) throw new AiError(`rotate: only objects turn on the axis ${axis}.`);
      const turnBy = (point, dir, deg) => shift(point.x, point.y, point.z).multiply(new THREE.Matrix4().makeRotationAxis(dir, deg * D2R)).multiply(shift(-point.x, -point.y, -point.z));
      if (a.to !== undefined) {
        const to = [].concat(a.to);
        if (![1, 3].includes(to.length) || !to.every(isNum)) throw new AiError('rotate: to is [rx, ry, rz] or rz, in degrees.');
        for (const u of heads(c.p, uids)) {
          const o = c.p.find(u), flat = c.p.kindOf(u) !== 'objects', [rx, ry, rz] = to.length === 3 ? to : [o.rx || 0, o.ry || 0, to[0]];
          if (!Number.isFinite(o.x)) continue;
          if (flat && (rx || ry)) throw new AiError('rotate: only objects turn on x and y.');
          const now = matrixOf({ x: 0, y: 0, z: 0, rx: flat ? 0 : o.rx, ry: flat ? 0 : o.ry, rz: Number.isFinite(o.angle) ? o.angle : o.rz || 0 }), T = matrixOf({ x: 0, y: 0, z: 0, rx, ry, rz }).multiply(now.invert());
          for (const k of carry(c.p, 'rotate', [u], shift(o.x, o.y, o.z).multiply(T).multiply(shift(-o.x, -o.y, -o.z)), rz - (Number.isFinite(o.angle) ? o.angle : o.rz || 0))) all.add(k);
        }
        return [...all];
      }
      const dirOf = (o) => { const d = new THREE.Vector3(+(axis === 'x'), +(axis === 'y'), +(axis === 'z')); return a.own && o ? d.applyMatrix4(new THREE.Matrix4().extractRotation(matrixOf(o))) : d; };
      if (a.each) { for (const u of heads(c.p, uids)) { const o = c.p.find(u); if (Number.isFinite(o.x)) for (const k of carry(c.p, 'rotate', [u], turnBy(at(o), dirOf(o), a.by), axis === 'z' ? a.by : 0)) all.add(k); } return [...all]; }
      const m = boxOfItems(c.p, uids).getCenter(new THREE.Vector3());
      if (a.around) m.set(a.around[0], a.around[1], a.around[2] ?? m.z);
      return (whole ? carryAll : carry)(c.p, 'rotate', uids, turnBy(m, dirOf(c.p.find(uids[0])), a.by), axis === 'z' ? a.by : 0);
    },
  },
  change_model: {
    about: 'changes the model of objects, each one with its base where it was',
    args: { items: ['items!', 'the objects'], model: ['model!', 'the new model'] },
    async run(c, a) {
      const uids = pick(c, a.items, { attached: true }).filter(u => c.p.kindOf(u) === 'objects');
      if (!uids.length) throw new AiError('change_model: these are not objects.');
      await loadModels([a.model], c.job);
      await loadItems(uids.map(u => c.p.find(u).model), c.job);
      c.p.updateItems('change_model', uids, (o) => {
        const up = new THREE.Vector3(0, 0, boxOf(o.model).min.z - boxOf(a.model).min.z).applyMatrix4(new THREE.Matrix4().extractRotation(matrixOf(o)));
        Object.assign(o, { model: a.model, x: r4(o.x + up.x), y: r4(o.y + up.y), z: r4(o.z + up.z), materials: [] });
      });
      // (what hangs on another object is where its offsets put it)
      const now = new Set(uids), hung = c.p.objects.filter(o => o.attach?.to && c.p.find(o.attach.to) && (now.has(o.uid) || now.has(o.attach.to))).map(o => o.uid);
      if (hung.length) c.p.updateItems('change_model', hung, (o) => { o.attach = { ...o.attach, ...offsetsFrom(c.p.find(o.attach.to), o) }; });
      return uids;
    },
  },
  duplicate: {
    about: 'copies items to another place, as they are among themselves (a construction, a set of furniture): with their groups, gates, movements and what hangs on them. The copy of something attached is attached to the same object or vehicle',
    args: { items: ['items!', 'what to copy'], to: ['xy', 'the middle of the base of the copy; without z, on the ground'], by: ['xy', 'or the distance from the original, in meters'], rz: ['number', 'degrees the copy is turned'], times: ['whole', 'how many copies, each one by further on (1)'], floor: FLOOR },
    async run(c, a) {
      if (!a.by === !a.to) throw new AiError('duplicate: say by or to (one of them).');
      const uids = withKids(c.p, pick(c, a.items, { attached: true })).filter(u => !['spawns', ...GONE].includes(c.p.kindOf(u))), times = a.to ? 1 : a.times ?? 1;
      if (!uids.length) throw new AiError('duplicate: these are not copied (the start place is only one, and what goes away of the map has no copy).');
      if (!(times >= 1)) throw new AiError('duplicate: times is 1 or more.');
      if (a.to && a.times > 1) throw new AiError('duplicate: times goes with by. With to there is one copy: use repeat, or by.');
      room(uids.length * times);
      await loadItems(uids.filter(u => c.p.kindOf(u) === 'objects').map(u => c.p.find(u).model), c.job);
      const b = boxOfItems(c.p, uids), m = b.getCenter(new THREE.Vector3());
      let d = a.by;
      if (a.to) {
        let z = a.to[2];
        if (z === undefined) { await c.land.load([a.to], 1, c.job); z = c.land.at(a.to[0], a.to[1], a.floor ?? null)?.z; if (z === undefined) throw new AiError('duplicate: there is no ground there.'); }
        d = [a.to[0] - m.x, a.to[1] - m.y, z - await baseOf(c, uids, b)];
      }
      const out = [];
      for (let i = 1; i <= times; i++) {
        // (as the editor pastes them: the links among them are of the copy, and some pieces of a construction are not another construction)
        const items = uids.map(u => ({ ...copyData(c.p.find(u)), kind: c.p.kindOf(u), origin: null, raw: null, preComment: '', blankLinesBefore: 0 })), back = backParts(c.p, items, takeParts(c.p, items));
        // (what hangs on something that is not copied: it moves as if it were free, and hangs there again)
        const hung = items.map(o => { const at = o.attach?.to && !uids.includes(o.attach.to) ? o.attach : null; if (at) o.attach = null; return at; });
        relinkItems(items);
        back();
        nameCopies(c.p, items);
        const made = c.add(items), held = new Map(made.map((u, k) => [u, hung[k]]).filter(x => x[1]));
        carry(c.p, 'duplicate', made, shift(d[0] * i, d[1] * i, (d[2] || 0) * i).multiply(aboutZ(m, (a.rz || 0) * i)), (a.rz || 0) * i);
        if (held.size) c.p.updateItems('duplicate', [...held.keys()], (o, u) => { const at = held.get(o.uid ?? u); o.attach = { ...at, ...offsetsFrom(c.p.find(at.to), o) }; });
        out.push(...made);
      }
      return out;
    },
  },
  delete: {
    about: 'takes items of the project or of the draft away (buildings of the map: remove_buildings)',
    args: { items: ['items', 'what to delete'], area: ['area', 'or the objects inside these corners'], at: ['xy', 'or in a circle: its middle'], radius: ['number', 'and its meters'], models: ['models', 'objects of these models only (with no place: in all of the project)'], painted: ['yes', 'true: only what scatter and the brush of the editor put'] },
    async run(c, a) {
      const some = a.area || a.at || a.models !== undefined || a.painted;
      if ((a.items === undefined) === !some) throw new AiError('delete: say items, or which objects, with area, at and radius, models, painted.');
      if (!!a.at !== !!a.radius) throw new AiError('delete: at goes with radius.');
      let uids = [];
      if (!some && goneOut(c, a.items)) { c.note(`${JSON.stringify(a.items).slice(0, 80)} went out already (a construction goes with its furniture)`); return []; }
      if (some) {
        const area = a.area || a.at ? areaOf(a, 'delete') : null, ids = a.models === undefined ? null : new Set([].concat(a.models)), found = c.p.objects.filter(o => !o.attach?.to && (!area || inside(area, o.x, o.y)) && (!ids || ids.has(o.model)) && (!a.painted || o.brush));
        const shut = shutOf(c.draft.live, found.map(o => o.uid));
        if (shut.length) c.note(`${shut.length} objects the user locked or hid stay`);
        uids = found.map(o => o.uid).filter(u => !shut.includes(u));
        if (!uids.length) throw new AiError('delete: there is no such object there.');
      }
      uids = withKids(c.p, some ? uids : pick(c, a.items, { attached: true, screen: true }));
      mustBeFree(c.draft.live, uids);
      c.p.deleteItems('delete', uids);
      return uids;
    },
  },
  group: {
    about: 'makes a group of objects: a click of the user selects them all',
    args: { items: ['items!', 'the objects'], name: ['text!', 'name of the group, in the language of the user'] },
    async run(c, a) { const uids = pick(c, a.items, { attached: true }).filter(u => c.p.kindOf(u) === 'objects'), id = newGroupId(); c.p.updateItems('group', uids, (o) => { o.group = { id, name: a.name.slice(0, 60) }; }); return uids; },
  },
  ungroup: {
    about: 'takes objects out of their group',
    args: { items: ['items!', 'the objects'] },
    async run(c, a) { const uids = pick(c, a.items, { attached: true }).filter(u => c.p.find(u).group); c.p.updateItems('ungroup', uids, (o) => { o.group = null; }); return uids; },
  },
  to_ground: {
    about: 'puts items on the ground, each one on its own or all together',
    args: { items: ['items!', 'what to put'], together: ['yes', 'true: they keep their heights among themselves'], lean: LEAN, sink: ['number', 'meters into the ground'], floor: FLOOR },
    async run(c, a) {
      const uids = pick(c, a.items).filter(u => Number.isFinite(c.p.find(u).x)), objs = uids.filter(u => c.p.kindOf(u) === 'objects'), not = new Set(uids);
      await loadItems(uids.filter(u => ['objects', 'vehicles'].includes(c.p.kindOf(u))).map(u => c.p.find(u).model), c.job);
      await c.land.load(uids.map(u => [c.p.find(u).x, c.p.find(u).y]), 3, c.job);
      const low = (u) => { const o = c.p.find(u), k = c.p.kindOf(u); return k === 'objects' ? boxOfItems(c.p, [u]).min.z : o.z - upOf(k, o); };
      const drop = (list) => {
        const b = boxOfItems(c.p, list), m = b.getCenter(new THREE.Vector3()), g = c.land.at(m.x, m.y, a.floor ?? (m.z > 900 ? b.min.z + 1 : null), not);
        if (!g) throw new AiError(`to_ground: there is no ground at ${num(m.x)}, ${num(m.y)}.`);
        // (a boat floats, and a checkpoint is on the water)
        const one = list.length === 1 ? c.p.find(list[0]) : null, k = one && c.p.kindOf(list[0]), wet = g.water !== undefined && (k === 'checkpoints' || (k === 'vehicles' && isBoat(one.model)));
        return carry(c.p, 'to_ground', list, shift(0, 0, wet ? g.water + (k === 'vehicles' ? boatFloat(boxOf(one.model).min.z) : 0) - one.z : g.z - Math.min(...list.map(low)) - (a.sink || 0)));
      };
      if (a.together) return drop(uids);
      const all = [];
      for (const u of heads(c.p, uids)) {
        const o = c.p.find(u);
        if (a.lean && c.p.kindOf(u) === 'objects') { const s = stand(c.land, o.model, o.x, o.y, { rz: o.rz, floor: a.floor, lean: true, sink: a.sink, not }); delete s.kind; c.p.updateItems('to_ground', [u], (i) => Object.assign(i, s)); all.push(u); } else all.push(...drop([u]));
      }
      return all;
    },
  },
  separate_faces: {
    about: 'moves objects a little apart where their faces share a plane with another one (they flicker in the game, and the diagnosis warns of it)',
    args: { items: ['items', 'which ones may move (all the ones that need it)'], step: ['number', 'meters (0.01)'] },
    async run(c, a) {
      const found = () => issuesOf(c.p, sceneOf(c.p)).find(i => i.kind === 'coplanar')?.uids || [];
      const uids = (a.items ? pick(c, a.items) : found().filter(u => !shutOf(c.draft.live, [u]).length)).filter(u => c.p.kindOf(u) === 'objects' && !c.p.find(u).attach?.to);
      await loadModels(uids.map(u => c.p.find(u).model).filter(isObjectModel), c.job);
      const at = new Map(uids.map(u => { const o = c.p.find(u); return [u, [o.x, o.y, o.z]]; }));
      if (!separateCoplanar(sceneOf(c.p, uids), Math.min(0.2, Math.max(0.005, a.step || 0.01)))) c.note('no faces to separate');
      return uids.filter(u => { const o = c.p.find(u), b = at.get(u); return o.x !== b[0] || o.y !== b[1] || o.z !== b[2]; });
    },
  },
  along_street: {
    about: 'puts objects along a street of the game, beside its kerbs: lamps, trees, benches, bins. It keeps out of the crossings and of what is in the way',
    args: { models: ['models!', 'one model, or a list used in turn'], at: ['xy', 'a place near the street; without it, the marked place, or the one the user looks at'], length: ['number', 'meters of the street, half to each side of at (80)'], spacing: ['number', 'meters from one to the next (20)'],
      side: ['left|right|both', 'as query_map street gives them (both)'], stagger: ['yes', 'both sides: not in front of each other'], offset: ['number', 'meters from the kerb to the object, over the pavement (0.5)'], face: ['street|away|along', 'where the model looks (street)'],
      turn: ['number', 'more degrees, when a picture shows it looking to the wrong way'], crossings: ['yes', 'true: also at crossings and entrances'], lean: LEAN },
    async run(c, a) {
      const w = whereOf(a, 'along_street'), len = Math.min(600, a.length || 80), gap = Math.max(0.5, a.spacing || 20), models = [].concat(a.models);
      await loadModels(models, c.job);
      const st = await streetNear(c.land, w.x, w.y, w.z, len / 2 + 30, 2, c.job);
      if (!st) throw new AiError('along_street: the game has no street near this place. Use along_path with points.');
      const s0 = st.points.reduce((m, q) => (Math.hypot(q.x - w.x, q.y - w.y) < Math.hypot(m.x - w.x, m.y - w.y) ? q : m)).s;
      const from = Math.max(0, s0 - len / 2), to = Math.min(st.length, s0 + len / 2), sides = (a.side || 'both') === 'both' ? [1, -1] : [a.side === 'left' ? 1 : -1];
      if (a.length > 600) c.note('along_street works on up to 600 m at a time: the rest of the length takes other commands');
      room(Math.floor((to - from) / gap + 1) * sides.length);
      await c.land.load(st.points.map(q => [q.x, q.y]), 25, c.job);
      const out = [], left = { cross: 0, taken: 0 };
      for (const side of sides) for (let i = 0, s = from + (side < 0 && a.stagger ? gap / 2 : 0); s <= to + 1e-6; s += gap, i++) {
        const model = models[i % models.length], f = footOf(model);
        let done = null, cross = false;
        await rest(c.job);
        for (const step of [0, 1, -1, 2, -2, 3, -3]) {                // (a little further on or back, when something is in the way)
          if (Math.abs(step) > gap / 3 || s + step < 0 || s + step > st.length) continue;
          const q = along(st, s + step), open = side > 0 ? q.openleft : q.openright;
          if (!a.crossings && (q.cross || open)) { cross = true; continue; }
          const face = { street: side > 0 ? -90 : 90, away: side > 0 ? 90 : -90, along: 0 }[a.face || 'street'], rz = q.dir * R2D + face - frontOf(model) + (a.turn || 0);
          // the foot begins at the offset from the kerb, whatever the turn
          const t = (rz * D2R) - q.dir - Math.PI / 2 * side, cos = Math.cos(t), sin = Math.sin(t), near = Math.min(...[[f.min.x, f.min.y], [f.max.x, f.min.y], [f.min.x, f.max.y], [f.max.x, f.max.y]].map(([x, y]) => x * cos - y * sin));
          const off = (side > 0 ? q.left : q.right) + (a.offset ?? 0.5) - near, at = along(st, s + step, side * off);
          const it = stand(c.land, model, at.x, at.y, { rz, lean: a.lean, floor: q.z + 1.5 });
          if (isFree(c.land, it, null, 0.1)) { done = it; break; }
        }
        if (done) out.push(done); else left[cross ? 'cross' : 'taken']++;
      }
      if (!out.length) throw new AiError('along_street: no free place there. Try another offset, or crossings: true.');
      if (left.cross) c.note(`${left.cross} places left out at crossings and entrances`);
      if (left.taken) c.note(`${left.taken} places left out because something is in the way`);
      return c.add(out);
    },
  },
  along_path: {
    about: 'puts objects along a way you give: lamps on a path, cones, a row of trees, pieces end to end (a rail, a hose)',
    args: { models: ['models!', 'one model, or a list used in turn'], points: ['points!', 'the way'], spacing: ['any', 'meters from one to the next, or "touch": end to end (5)'], side: ['number', 'meters to the left of the way (negative: right)'], both: ['yes', 'on the two sides'],
      route: ['lines|curve|roads|sidewalks', 'between the points: straight, a curve, or by the streets of the game (lines)'], gap: ['number', 'touch: meters left between the pieces (0)'], fit: ['yes', 'true: each point moves a little, so that the pieces end right on it'], follow: ['yes', 'false: every one with the same turn'], turn: ['number', 'more degrees'], lean: ['yes', 'leans with the way up and down'], floor: FLOOR, height: ['number', 'meters over the ground (negative: into it)'],
      on_ground: ['yes', 'false: at the heights of the points, which are [x, y, z] (a bridge, a cable)'], name: ['text', 'of the group the pieces make'] },
    async run(c, a) {
      const models = [].concat(a.models), touch = a.spacing === 'touch', step = touch ? 'touch' : a.spacing ?? 5, street = ['roads', 'sidewalks'].includes(a.route), free = a.on_ground === false;
      if (free && a.points.some(q => q.length < 3)) throw new AiError('along_path: with on_ground false each point is [x, y, z].');
      if (a.fit && street) throw new AiError('along_path: fit goes with lines and with curve.');
      if (a.both && !a.side) throw new AiError('along_path: both takes side, the meters from the way to each side.');
      if (!touch && !(isNum(step) && step >= 0.2)) throw new AiError('along_path: spacing must be meters (0.2 or more) or "touch".');
      await loadModels(models, c.job);
      await c.land.load(a.points.concat(between(a.points, 80)), 30, c.job);
      const ground = free ? null : (x, y) => c.land.at(x, y, a.floor ?? null)?.z ?? null, opts = { models, boxes: new Map(models.map(m => [m, boxOf(m)])), spacing: step, gap: a.gap || 0, yaw: a.turn || 0, follow: a.follow !== false, tilt: !!a.lean, side: a.side || 0, both: !!a.both, ground, lift: a.height || 0 };
      let pts = a.points.map(([x, y, z]) => new THREE.Vector3(x, y, free ? z : ground(x, y) ?? 0));
      if (street) {
        const { pts: way, missed } = await streetWay(pts, a.route === 'roads');
        if (missed) c.note(`${missed} of the stretches ${missed === 1 ? 'has' : 'have'} no way by the ${a.route} there: straight`);
        pts = way.map(q => new THREE.Vector3(q.x, q.y, q.z));
        await c.land.load(way.map(q => [q.x, q.y]), 30, c.job);
      }
      if (a.fit) { for (let i = 1; i < pts.length; i++) pts[i] = fittedPoint(pts, i, opts, ground) || pts[i]; c.note(`the points are now ${pts.map(q => `[${num(q.x, 2)}, ${num(q.y, 2)}]`).join(', ')}`); }
      const got = pathPieces(pathCurve(pts, a.route === 'curve'), { ...opts, corners: a.route === 'curve' ? null : pts });
      if (!got.length) throw new AiError('along_path: the points are all in one place.');
      room(got.length);
      // (a path of the Build panel, in its list)
      const id = newGroupId(), name = freeName(c.p, a.name?.trim().slice(0, 60) || t(got.length === 1 ? 'Caminho ({0} peça)' : 'Caminho ({0} peças)', got.length));
      return c.add(got.map((g, i) => ({ kind: 'objects', ...g, group: { id, name, gen: { type: 'path', params: {} }, src: 0, n: i + 1 } })));
    },
  },
  fence: {
    about: 'a fence or a wall of pieces that meet, along a line or around an area, with openings',
    args: { model: ['model!', 'one piece of the fence or of the wall'], area: ['area', 'around this area'], points: ['points', 'or along this line'], openings: ['list', '[{ "at": [x, y], "width": 6 }]: gaps for gates, at the place of the fence nearest to at'],
      slope: ['steps|lean', 'on sloped ground: steps (upright pieces, each one lower or higher, going into the ground) or lean (follows the slope). Without it: lean when low, steps for walls'], turn: ['yes', 'true: the other face outside'], floor: FLOOR, sink: ['number', 'meters into the ground'] },
    async run(c, a) {
      if (!a.area && !a.points && !mark.area) throw new AiError('fence: say area or points.');
      const ring = a.area || (!a.points && mark.area) || null, pts = (ring || a.points).map(p => [p[0], p[1]]), ways = ring ? [...pts, pts[0]] : pts;
      await loadModels([a.model], c.job);
      const b = boxOf(a.model), ls = longSide([b.max.x - b.min.x, b.max.y - b.min.y]), L = ls.len;
      if (L < 0.3) throw new AiError('fence: this model is too short for a piece of a fence.');
      await c.land.load(ways.concat(between(ways, 80)), 30, c.job);
      let runs = [];
      for (let i = 1; i < ways.length; i++) if (Math.hypot(ways[i][0] - ways[i - 1][0], ways[i][1] - ways[i - 1][1]) > 0.2) runs.push([ways[i - 1], ways[i]]);
      for (const [i, o] of (a.openings || []).entries()) { checkArgs(`fence, opening ${i + 1}`, { at: ['xy!', 'place'], width: ['number!', 'meters'] }, o); runs = opened(runs, o); }
      const lean = a.slope ? a.slope === 'lean' : b.max.z - b.min.z <= 2.2, out = [], h = (x, y) => c.land.at(x, y, a.floor ?? null)?.z ?? null, high = b.max.z - b.min.z;
      let deep = 0;
      for (const [r, [p0, p1]] of runs.entries()) {
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), dir = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), n = Math.max(1, Math.ceil(len / L - 0.04)), step = n > 1 ? (len - L) / (n - 1) : 0, first = n > 1 ? L / 2 : len / 2, low = (ring && r === runs.length - 1 ? 2 : r % 2) * 0.008;
        room(out.length + n);
        for (let k = 0; k < n; k++) {
          await rest(c.job);
          const s = first + step * k, side = n > 1 && step < L - 0.001 && k % 2 ? 0.012 : 0;            // (pieces that overlap a little, and the ones that meet at a corner, are not on the same plane: they would flicker)
          const at = (d) => [p0[0] + Math.cos(dir) * d - Math.sin(dir) * side, p0[1] + Math.sin(dir) * d + Math.cos(dir) * side], m = at(s), za = h(...at(s - L / 2)), zb = h(...at(s + L / 2)), zm = h(...m), known = [za, zb, zm].filter(z => z !== null);
          if (!known.length) throw new AiError(`fence: there is no ground at ${num(m[0])}, ${num(m[1])}.`);
          const pitch = lean && za !== null && zb !== null ? Math.atan2(zb - za, L) : 0, tilt = Math.abs(pitch) < 40 * D2R ? pitch : 0, z = tilt ? (za + zb) / 2 : Math.min(...known);
          if (!tilt) deep = Math.max(deep, Math.max(...known) - z);
          const rz = dir * R2D - (ls.axis === 'x' ? 0 : 90) + (a.turn ? 180 : 0), flip = a.turn ? -1 : 1, rx = ls.axis === 'y' ? tilt * R2D * flip : 0, ry = ls.axis === 'x' ? -tilt * R2D * flip : 0;
          const local = new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z).applyMatrix4(matrixOf({ x: 0, y: 0, z: 0, rx, ry, rz }));
          out.push({ kind: 'objects', model: a.model, x: r4(m[0] - local.x), y: r4(m[1] - local.y), z: r4(z - local.z - (a.sink || 0) - low - (side ? 0.004 : 0)), rx: turn360(rx), ry: turn360(ry), rz: turn360(rz) });
          const [last, one] = out.slice(-2);                                          // (the ground may take that difference away)
          if (k && Math.abs(one.z - last.z) < 0.0035) one.z = r4(last.z - 0.004);
        }
      }
      if (deep > high * 0.5) c.note(`some pieces go ${num(deep, 1)} m into the ground (they are ${num(high, 1)} m high): use slope "lean", or a shorter or higher piece`);
      return c.add(out);
    },
  },
  repeat: {
    about: 'copies items in a line, a grid, a ring, stairs or a spiral; the items said are the first copy. Or makes a repetition that is there again, with other values',
    args: { items: ['items', 'what to repeat'], change: ['text', 'or the name of the group of a repetition: its copies are made again, with its values and the ones said here'], type: [REPEAT_TYPES.join('|'), 'the shape'], count: ['whole', 'line, ring, stairs, spiral: how many with the first'], step: ['xy', 'line: [x, y, z] from one to the next; grid: [x between columns, y between rows, z between floors]'],
      cols: ['whole', 'grid'], rows: ['whole', 'grid'], floors: ['whole', 'grid (1)'], radius: ['number', 'ring, spiral: meters'], center: ['xy', 'ring, spiral: the middle'], arc: ['number', 'ring: degrees (360)'], face: ['yes', 'ring: false keeps the same turn'],
      turn: ['number', 'line, spiral: degrees from one to the next'], rise: ['number', 'stairs, spiral: meters up at each step'], run: ['number', 'stairs: meters ahead at each step'], dir: ['x|y', 'stairs: to the side or to the front of the piece (y)'], vary: ['number', 'meters each copy is moved by chance, to every side (0)'], vary_turn: ['number', 'and degrees it is turned (0)'], ground: ['yes', 'true: each copy on its own ground (line, grid, ring)'] },
    async run(c, a) {
      if ((a.items === undefined) === (a.change === undefined)) throw new AiError('repeat: say items or change (one of them).');
      const all = a.change === undefined ? null : c.p.objects.filter(o => o.group && (o.group.id === a.change || o.group.name === a.change)), was = all?.[0]?.group.gen;
      if (all) mustBeFree(c.draft.live, all.map(o => o.uid));
      if (all && !REPEAT_TYPES.includes(was?.type)) throw new AiError(`repeat: there is no repetition ${JSON.stringify(a.change)}. There are: ${[...new Set(c.p.objects.filter(o => REPEAT_TYPES.includes(o.group?.gen?.type)).map(o => JSON.stringify(o.group.name)))].join(', ') || 'none'}.`);
      const type = a.type || was?.type, uids = all ? all.filter(o => !(o.group.n | 0)).map(o => o.uid) : pick(c, a.items).filter(u => !['spawns', ...GONE].includes(c.p.kindOf(u))), old = all ? all.filter(o => (o.group.n | 0) > 0).map(o => o.uid) : [];
      if (!type) throw new AiError(`repeat: type is missing: ${REPEAT_TYPES.join(', ')}.`);
      if (!uids.length) throw new AiError(all ? 'repeat: the first piece of this repetition is gone.' : 'repeat: these are not copied (the start place is only one, and what goes away of the map has no copy).');
      await loadItems(uids.filter(u => c.p.kindOf(u) === 'objects').map(u => c.p.find(u).model), c.job);
      const b = boxOfItems(c.p, uids), base = b.getCenter(new THREE.Vector3()), prm = { ...repeatDefaults(b.getSize(new THREE.Vector3()))[type], ...(was?.type === type ? was.params : {}) };
      base.z = b.min.z;
      if (a.count !== undefined && type === 'grid') throw new AiError('repeat: a grid takes cols, rows and floors.');
      const odd = ['count', 'cols', 'rows', 'floors', 'radius', 'arc', 'face', 'turn', 'rise', 'run', 'dir'].filter(k => a[k] !== undefined && !(k in prm)).concat(a.step && !('dx' in prm) ? 'step' : [], a.center && !['ring', 'spiral'].includes(type) ? 'center' : []);
      if (odd.length) throw new AiError(`repeat: ${type} does not take ${odd.join(', ')}. It takes: ${Object.keys(prm).filter(k => !['dx', 'dy', 'dz'].includes(k)).concat('dx' in prm ? 'step' : []).join(', ')}.`);
      if (old.length) c.p.deleteItems('repeat', old);
      for (const k of ['count', 'cols', 'rows', 'floors', 'radius', 'arc', 'face', 'turn', 'rise', 'run', 'dir']) if (a[k] !== undefined && k in prm) prm[k] = a[k];
      if (a.step) [prm.dx, prm.dy, prm.dz] = [a.step[0], a.step[1], a.step[2] ?? prm.dz ?? 0];
      const rz = c.p.find(uids[0]).rz || 0, f = new THREE.Vector3(-Math.sin(rz * D2R), Math.cos(rz * D2R), 0), center = a.center ? new THREE.Vector3(a.center[0], a.center[1], a.center[2] ?? base.z) : null;
      const n = type === 'grid' ? prm.cols * prm.rows * Math.max(1, prm.floors) : prm.count;
      if (!(n >= 2)) throw new AiError('repeat: that makes no copy.');
      room((n - 1) * uids.length);
      const ms = repeatMatrices(type, prm, base, f, center), roll = dice(newSeed()), any = () => roll() * 2 - 1;
      if (a.vary || a.vary_turn) ms.forEach((m, i) => { const v = base.clone().applyMatrix4(m); ms[i] = shift(any() * (a.vary || 0), any() * (a.vary || 0), 0).multiply(aboutZ(v, any() * (a.vary_turn || 0))).multiply(m); });
      if (a.ground) {
        const spots = ms.map(m => base.clone().applyMatrix4(m)), not = new Set(uids);
        await c.land.load([[base.x, base.y], ...spots.map(s => [s.x, s.y])], 2, c.job);
        const z0 = c.land.at(base.x, base.y, null, not)?.z ?? base.z;
        ms.forEach((m, i) => { const z = c.land.at(spots[i].x, spots[i].y, null, not)?.z; if (z !== undefined) m.premultiply(shift(0, 0, z - z0 + (base.z - spots[i].z))); });
      }
      // (a repetition of the Build panel, that its user can change there, unless each copy went to its own ground or the items are pieces of something else)
      const objs = uids.filter(u => c.p.kindOf(u) === 'objects'), mine = all || (objs.length && !objs.some(u => c.p.find(u).group)), id = all ? all[0].group.id : newGroupId();
      const name = all ? all[0].group.name : freeName(c.p, t('Repetição: {0}', t(REPEAT_NAMES[type]))), gen = a.ground || a.center || a.vary || a.vary_turn ? null : { type, params: { ...prm } };
      const inIt = (src, k) => (mine ? { id, name, ...(gen ? { gen, src, n: k } : {}) } : null);
      if (mine) c.p.updateItems('repeat', objs, (o) => { o.group = inIt(uids.indexOf(o.uid), 0); });
      const made = c.add(ms.flatMap((m, i) => uids.map((u, src) => {
        const o = copyOf(c.p, u), t = transformItem({ ...o, rz: Number.isFinite(o.angle) ? o.angle : o.rz || 0 }, m, o.kind !== 'objects');
        const from = c.p.find(u), turn = t.rz - (Number.isFinite(o.angle) ? o.angle : o.rz || 0);
        if (Number.isFinite(o.angle)) { o.angle = t.rz; delete t.rz; }
        if (o.kind === 'gangZones') Object.assign(o, zoneMoved(o, m));
        else Object.assign(o, t, { lean: null, gate: copyData(from.gate ?? null), move: copyData(from.move ?? null) }, o.kind === 'objects' ? { group: inIt(src, i + 1) } : {});
        moveTargets(o, m, turn);
        return o;
      })));
      return [...uids, ...made, ...old];
    },
  },
  scatter: {
    about: 'spreads a mix of models by chance over an area, as the brush of the editor: trees, bushes, rocks, rubbish. It keeps out of streets, buildings, what is under a roof or a bridge, water and steep places. delete with painted takes them away',
    args: { models: ['list', '[{ "model": 700, "weight": 3 }, ...]: weight says how often each one comes'], mix: ['text', `or a mix that is ready: ${BRUSH_MIXES.map(m => m.id).join(', ')}, or one the user saved, by its name (editor_action favorites lists them)`], area: ['area', 'the corners'], at: ['xy', 'or a circle: its middle'], radius: ['number', 'and its meters'], count: ['whole', 'how many at most (60)'], spacing: ['number', 'meters between two of them at least (4, or the one of the mix)'],
      max_slope: ['number', 'degrees of the ground at most (35)'], surfaces: ['any', '["grass", "sand"]: only on ground made of these (the kinds of query_map ground)'], streets: ['yes', 'true: also on streets'], on_water: ['yes', 'true: floating, only where there is water'], lean: LEAN, turn: ['number', 'degrees each one may be turned by chance, to each side, 0 to 180 (180)'], tilt: ['number', 'degrees each one may lean by chance, up to 45 (0)'], sink: ['number', 'meters into the ground, at most (0)'], seed: ['whole', 'the same number spreads them the same way'] },
    async run(c, a) {
      if ((a.models === undefined) === (a.mix === undefined)) throw new AiError('scatter: say models or mix (one of them).');
      let ready = null;
      if (a.mix !== undefined) {
        const saved = store.get('brushMixes', []), want = a.mix.trim().toLowerCase();
        ready = BRUSH_MIXES.find(m => m.id === want || m.name.toLowerCase() === want || t(m.name).toLowerCase() === want) || saved.find(m => m.name.toLowerCase() === want);
        if (!ready) throw new AiError(`scatter: there is no mix ${JSON.stringify(a.mix)}. There are: ${[...BRUSH_MIXES.map(m => m.id), ...saved.map(m => JSON.stringify(m.name))].join(', ')}.`);
        a = { spacing: ready.spacing, ...a, models: ready.mix.filter(([id]) => app.gd.models.has(id)).map(([model, weight]) => ({ model, weight })) };
        if (!a.models.length) throw new AiError(`scatter: none of the models of the mix ${JSON.stringify(a.mix)} is in this game.`);
        if (a.models.length < ready.mix.length) c.note(`${ready.mix.length - a.models.length} models of the mix are not in this game, and stay out`);
      }
      if (!((a.turn ?? 180) >= 0 && (a.turn ?? 180) <= 180) || !((a.tilt ?? 0) >= 0 && (a.tilt ?? 0) <= 45)) throw new AiError('scatter: turn goes from 0 to 180, and tilt from 0 to 45.');
      for (const [i, m] of a.models.entries()) checkArgs(`scatter, model ${i + 1}`, { model: ['model!', 'number'], weight: ['number', ''] }, m);
      const area = areaOf(a, 'scatter'), b = boundsOf(area), most = a.count ?? 60, gap = Math.max(0.2, a.spacing || 4), steep = a.max_slope ?? 35, kinds = a.surfaces && new Set([].concat(a.surfaces).map(s => s?.kind ?? s));
      if (!(most >= 1)) throw new AiError('scatter: count is 1 or more.');
      if (kinds && ![...kinds].every(k => typeof k === 'string')) throw new AiError('scatter: surfaces is a list of kinds of ground, ["grass", "sand"], as query_map ground gives them.');
      room(most);
      if ((b.x1 - b.x0) * (b.y1 - b.y0) > 640000) throw new AiError('scatter: the area is too big: up to 800 x 800 m.');
      await loadModels(a.models.map(m => m.model), c.job);
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      await c.land.load([[cx, cy]], Math.max(b.x1 - cx, b.y1 - cy) + 5, c.job);
      const onRoad = a.streets ? () => false : await lanes(c.land, { x: cx, y: cy, z: null }, Math.hypot(b.x1 - cx, b.y1 - cy), c.job);
      const roll = dice(a.seed ?? newSeed()), total = a.models.reduce((s, m) => s + (m.weight ?? 1), 0), out = [], no = { water: 0, 'no water': 0, street: 0, slope: 0, taken: 0, surface: 0, 'under a roof': 0 };
      // (part of the crown also stays away from walls and streets)
      const spare = new Map(a.models.map(m => { const k = boxOf(m.model); return [m.model, Math.max(0.3, Math.min(2, Math.min(k.max.x - k.min.x, k.max.y - k.min.y) * 0.2))]; }));
      const old = c.p.objects.filter(o => Math.hypot(o.x - cx, o.y - cy) < Math.hypot(b.x1 - cx, b.y1 - cy) + gap);
      for (let n = 0, miss = 0; out.length < most && n < most * 40 && miss < 600; n++) {
        await rest(c.job);
        const x = b.x0 + (b.x1 - b.x0) * roll(), y = b.y0 + (b.y1 - b.y0) * roll(), kind = roll() * total, rz = (roll() * 2 - 1) * (a.turn ?? 180), sink = roll() * (a.sink || 0), tilt = a.tilt ? [roll() * 2 * Math.PI, roll() * a.tilt * D2R] : null;
        miss++;
        if (!inside(area, x, y) || out.some(o => Math.hypot(o.x - x, o.y - y) < gap) || old.some(o => Math.hypot(o.x - x, o.y - y) < gap)) continue;
        const g = c.land.at(x, y);
        if (!g) continue;
        const wet = g.kind === 'water' || g.water !== undefined;
        if (wet !== !!a.on_water) { no[a.on_water ? 'no water' : 'water']++; continue; }
        if (g.roof && g.z < 900) { no['under a roof']++; continue; }
        let k = kind, model = a.models[a.models.length - 1].model;
        for (const m of a.models) { k -= m.weight ?? 1; if (k < 0) { model = m.model; break; } }
        const away = spare.get(model);
        if (!a.streets && (g.kind === 'road' || onRoad(x, y, Math.max(1, away)))) { no.street++; continue; }
        if (!wet && (kinds ? !kinds.has(g.kind) : !g.land)) { no.surface++; continue; }
        if (!wet && Math.acos(Math.min(1, c.land.normal(x, y, g.z).z)) * R2D > steep) { no.slope++; continue; }
        const it = { ...stand(c.land, model, x, y, { rz, lean: a.lean && !wet, sink }), brush: true };
        if (wet) it.z = r4((g.water ?? g.z) - boxOf(model).min.z - sink);
        if (tilt) Object.assign(it, transformItem(it, shift(x, y, it.z).multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(tilt[0]), Math.sin(tilt[0]), 0), tilt[1])).multiply(shift(-x, -y, -it.z))), { lean: null });
        if (!isFree(c.land, it, null, away)) { no.taken++; continue; }
        out.push(it); miss = 0;
      }
      if (!out.length) throw new AiError(`scatter: no place was good. Refused: ${Object.entries(no).filter(e => e[1]).map(e => `${e[0]} ${e[1]}`).join(', ') || 'none inside the area'}.`);
      if (out.length < most) c.note(`${out.length} of the ${most} asked for fit there (refused: ${Object.entries(no).filter(e => e[1]).map(e => `${e[0]} ${e[1]}`).join(', ') || 'spacing'})`);
      return c.add(out);
    },
  },
  remove_buildings: {
    about: 'takes objects of the map of the game away (houses, trees, poles); its ground and streets stay, unless ground is true',
    args: { ...BUILDINGS, ground: ['yes', 'true: also the pieces of the ground, the streets and the bridges. Only when the user asked for that'] },
    async run(c, a) {
      const insts = await buildingsOf(c, a, 'remove_buildings');
      await c.land.load(insts.map(i => [i.x, i.y]), 0, c.job);
      const land = a.ground ? [] : insts.filter(i => c.land.isLandInst(i)), items = [], taken = new Set(hiddenIn(c.p));
      const put = (i) => { if (taken.has(i.index)) return; taken.add(i.index); items.push({ kind: 'removed', model: i.id, x: i.x, y: i.y, z: i.z, radius: 0.25, name: i.def.model }); };
      for (const i of insts) if (!land.includes(i)) { put(i); if (app.editor.removeLodToo && i.lodRef) put(i.lodRef); }
      if (land.length) c.note(`${land.length} pieces of the ground or of the streets stay: ${[...new Set(land.map(i => placeName(i.id)))].slice(0, 5).join(', ')}`);
      if (!items.length) throw new AiError('remove_buildings: there is nothing there to take away' + (land.length ? ' besides the ground.' : '.'));
      room(items.length, MOST_REMOVED);
      // what has the ground under it as a part of itself leaves a hole
      const holes = insts.filter(i => !land.includes(i) && i.z < ROOMS).filter(i => { const b = solidBounds(i.id), v = new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, 0).applyMatrix4(matrixOf({ x: i.x, y: i.y, z: i.z, rz: turnOf(i) })), all = c.land.surfaces(v.x, v.y); return (b[3] - b[0]) * (b[4] - b[1]) > 6 && all.length > 0 && !all.some(s => s.inst !== i && s.z < i.z + b[5]); });
      if (holes.length) c.note(`${holes.length} of them have no ground of the map under them and leave a hole: ${holes.slice(0, 5).map(i => `${placeName(i.id)} at ${num(i.x)}, ${num(i.y)}`).join('; ')}. Cover it with a floor, or leave them`);
      return c.add(items);
    },
  },
  edit_buildings: {
    about: 'makes buildings of the map objects of the project, in their places, that can then be moved, turned, painted or changed (the ones of the map go away, with their far versions); or puts copies of them',
    args: { ...BUILDINGS, copy: ['yes', 'true: copies, and the ones of the map stay: move them after, or they are one inside the other'] },
    async run(c, a) {
      const all = await buildingsOf(c, a, 'edit_buildings');
      await c.land.load(all.map(i => [i.x, i.y]), 0, c.job);
      // (what is said one by one may be the ground; what an area catches is not)
      const insts = a.buildings ? all : all.filter(i => !c.land.isLandInst(i));
      if (!insts.length) throw new AiError('edit_buildings: there is nothing there' + (all.length ? ' besides the ground: say it in buildings.' : '.'));
      const { items, shared } = a.copy ? { items: insts.map(worldItem), shared: 0 } : editableOf(insts, c.p.removed, app.editor.removeLodToo, c.p.mode !== 'sp'), gone = [], taken = new Set(hiddenIn(c.p));
      if (!a.copy) for (const i of insts.flatMap(i => (app.editor.removeLodToo && i.lodRef ? [i, i.lodRef] : [i]))) if (!taken.has(i.index)) { taken.add(i.index); gone.push({ kind: 'removed', model: i.id, x: i.x, y: i.y, z: i.z, radius: 0.25, name: i.def.model }); }
      room(items.length + gone.length, MOST_ROWS);
      if (shared) c.note(`from far, one of them and ${shared} others that stay are a single model, which left the map: edit all of them, or say so to the user`);
      await loadModels(items.map(o => o.model), c.job, true);
      const made = c.add([...items, ...gone]);
      if (gone.length) c.note(`${gone.length} ${gone.length === 1 ? 'thing of the map goes' : 'things of the map go'} away, with the far versions`);
      return made.filter(u => c.p.kindOf(u) === 'objects');
    },
  },
  restore_buildings: {
    about: 'brings back buildings of the map that the project or the draft removes',
    args: { items: ['items', 'the removals, as query_map items gives them'], area: ['area', 'or all in an area'], at: ['xy', 'or in a circle: its middle'], radius: ['number', 'and its meters'], model: ['model', 'only this model'] },
    async run(c, a) {
      let uids;
      if (a.items) uids = pick(c, a.items).filter(u => c.p.kindOf(u) === 'removed');
      else { const area = a.radius && a.at ? null : areaOf(a, 'restore_buildings'); uids = c.p.removed.filter(r => (area ? inside(area, r.x, r.y) : Math.hypot(r.x - a.at[0], r.y - a.at[1]) <= a.radius) && ((area?.[0][2] ?? a.at?.[2] ?? 0) > ROOMS) === (r.z > ROOMS) && (a.model === undefined || r.model === a.model)).map(r => r.uid); }
      if (!uids.length) throw new AiError('restore_buildings: the project removes nothing there.');
      c.p.deleteItems('restore_buildings', uids);
      return uids;
    },
  },
  import_code: {
    about: 'brings objects from code the user gave you: Pawn (CreateObject and others), .map of the MTA, IPL',
    args: { code: ['text', 'the code'], format: ['pwn|map|ipl', 'of code: pwn when it is not said'], file: ['text', `or a file with a map: .pwn, .inc, .txt, .map, .ipl, .json, .db (Texture Studio), .zip. ${FILE_ABOUT.replace('tower.glb', 'city.map')}`], remove: ['yes', 'false: without the buildings it removes'] },
    async run(c, a) {
      if (!a.code === !a.file) throw new AiError('import_code: say code or file (one of them).');
      if (a.code?.length > 2e6) throw new AiError('import_code: too long.');
      const [f] = a.file ? await userFiles('import_code', [{ path: a.file, kind: 'map' }], c.job) : [];
      let got = await importAny(f ? new Uint8Array(await f.arrayBuffer()) : new TextEncoder().encode(a.code), { filename: f?.name || 'code.' + (a.format || 'pwn'), gd: app.gd, readSqlite: async (bytes) => (await fetch('/api/import/sqlite', { method: 'POST', body: bytes })).json() });
      // (as the Import window: a carriage alone never goes in; the Singleplayer does not have everything; what points to another item goes on pointing to it)
      got.vehicles = (got.vehicles || []).filter(v => !isCarriage(v.model));
      if (c.p.mode === 'sp') got = toSingleplayerImport(got);
      const kinds = ['objects', 'vehicles', 'actors', 'pickups', 'checkpoints', 'mapIcons', 'labels', 'gangZones', 'textDraws', 'races', 'areas', 'sequences', ...(c.p.mode === 'sp' ? ['spawns', 'vegRemoved', 'waters'] : ['bounds']), ...(a.remove === false ? [] : ['removed'])];
      let items = prepareImportItems(kinds.filter(k => k !== 'spawns' || !c.p.spawns.length).flatMap(k => (got[k] || []).map(o => ({ ...copyData(o), kind: k }))));
      // (the numbers of the own models are of the project they were made in: here they are the ones of the same models, when there are any)
      const refs = modelsOfItems(got.customModels || [], items);
      if (refs.length) {
        const res = linkModels(refs, [], c.p.knownModels), gone = new Set(res.lost.map(m => m.id)), all = items.length;
        followModels(items, res);
        items = items.filter(i => !gone.has(i.model));
        if (items.length < all) c.note(`${all - items.length} objects stay out: they are of own models this editor does not have (${res.lost.slice(0, 5).map(m => JSON.stringify(m.label)).join(', ')})`);
      }
      if (c.p.mode !== 'sp') { modelsFromPawn(items, c.p.knownModels); Object.assign(c.p.recordings, fitRecordings(c.p.recordings, got.recordings, items)); }
      if (!items.length) throw new AiError(`import_code: no item was found in this ${f ? 'file' : 'code'}.${f && (got.timecycFile || got.gameZoneFiles?.length) ? ' It has the sky or the zones of the game: from_mod brings them, with file.' : f && got.radarFiles?.length ? ' It has pictures of the radar: the command radar takes it, with file.' : ''}`);
      if (items.length > MOST_ROWS) throw new AiError(`import_code: it has ${items.length} items, and a proposal has up to ${MOST_ROWS}. ${f ? 'editor_action import_map brings a whole map, of any size, straight into the project' : 'Give it in parts, or ask the user for the file and use editor_action import_map'}.`);
      const sky = c.p.mode === 'sp' ? Object.keys({ ...got.handling, ...got.weapons, ...got.drawDist }).length + (got.retex?.length || 0) + Object.keys(got.traffic?.nodes || {}).length : 0, out = [got.doors?.length && `${got.doors.length} entrances`, (got.cameras?.shots?.length || got.cameras?.paths?.length) && 'the cameras', sky && 'the data, the textures and the streets of the game it changes'].filter(Boolean);
      for (const n of got.notes || []) c.note(quoted(n, 200));
      if (got.ignored?.length) c.note(`the Singleplayer does not have these, and they stay out: ${got.ignored.join(', ')}`);
      if (got.unknownModels) c.note(`${got.unknownModels} objects stay out: the game does not have their models`);
      if (out.length) c.note(`${out.join(', ')} of the file did not come: editor_action import_map brings everything of a file`);
      // (in code, what is attached has no place of its own: it is where its offsets put it)
      const byUid = new Map(items.map(i => [i.uid, i])), placed = new Set();
      const place = (i, deep = 0) => { const to = i.attach?.to && byUid.get(i.attach.to); if (!to || placed.has(i) || deep > 20) return; placed.add(i); place(to, deep + 1); if (Number.isFinite(to.x)) Object.assign(i, placeFrom({ rx: 0, ry: 0, ...to, rz: to.angle ?? to.rz ?? 0 }, i.attach)); };
      for (const i of items) if (i.kind === 'objects') place(i);
      const n = {};
      for (const i of items) n[i.kind] = (n[i.kind] || 0) + 1;
      c.note(`from the ${f ? 'file' : 'code'}: ` + Object.entries(n).map(e => `${e[1]} ${e[0]}`).join(', '));
      return c.add(items);
    },
  },
});

// The box of the collision of a model, [min x, y, z, max x, y, z]
const solidBounds = (id) => solidOf(id)?.bounds || [0, 0, 0, 0, 0, 0];

// Points each `step` m along a line, for the reading of the ground
function between(pts, step) {
  const out = [];
  for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / (n + 1), a[1] + (b[1] - a[1]) * k / (n + 1)]); }
  return out;
}

// The straight parts of a fence without an opening: a gap of `width` m at the place of them nearest to at
function opened(runs, { at, width }) {
  let best = null;
  for (const [i, [a, b]] of runs.entries()) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.max(0, Math.min(len, ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / len)), f = t / len, d = Math.hypot(a[0] + (b[0] - a[0]) * f - at[0], a[1] + (b[1] - a[1]) * f - at[1]);
    if (!best || d < best.d) best = { i, d, t, len };
  }
  if (!best || best.d > 15) throw new AiError(`fence: the opening at ${at.join(', ')} is not beside the fence.`);
  const [a, b] = runs[best.i], p = (s) => [a[0] + (b[0] - a[0]) * s / best.len, a[1] + (b[1] - a[1]) * s / best.len], from = Math.max(0, best.t - width / 2), to = Math.min(best.len, best.t + width / 2);
  return [...runs.slice(0, best.i), ...(from > 0.3 ? [[a, p(from)]] : []), ...(best.len - to > 0.3 ? [[p(to), b]] : []), ...runs.slice(best.i + 1)];
}

// ---------------------------------------------------------------------------------------------- the tools
let mayWrite = () => {};                          // the panel says no when the user only lets it look, or a proposal waits for them
export const setWriteGate = (fn) => { mayWrite = fn; };

function peopleFit(p) {
  const roles = p.mode === 'sp' ? p.actors.map(npcRole) : [], most = npcLimit(roles);
  if (roles.length > most) throw new AiError(`The game takes up to ${most} people in the mod with these roles, and there would be ${roles.length}.`);
}

// The project the AI says, by its name
function projectAsked(name) {
  const all = shownProjects(), e = all.find(q => q.project.name.toLowerCase() === String(name).trim().toLowerCase());
  if (!e) throw new AiError(`There is no project ${JSON.stringify(String(name))} on the map. There ${all.length > 1 ? 'are' : 'is'}: ${all.map(q => JSON.stringify(q.project.name)).join(', ')}. editor_action projects shows another beside the open one.`);
  if (e.readonly) throw new AiError(howToChange(e));
  return e.project;
}
// What a project beside the open one shows on the map, where it is changed. The rest (its TextDraws, its sky, its entrances) is worked on, by the user too, with it open
const BESIDE = new Set(['objects', 'vehicles', 'actors', 'removed', 'vegRemoved', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'races', 'areas', 'bounds']);
function besideOnly(draft, uids) {
  const rows = draft.rows(), odd = uids.map(u => rows.get(u)).find(r => r && !BESIDE.has(r.kind)), have = new Set(draft.live.usedModels().map(m => m.id));
  if (odd) return `${isSetting(odd.uid) ? `what this changes (${odd.uid.slice(1)})` : odd.kind} is not on the map with that project beside another`;
  const own = uids.map(u => rows.get(u)?.after.data?.model).find(m => modelLibrary.models.some(k => k.id === m && k.place === 'p' && !have.has(m)));
  return own === undefined ? '' : `the model ${own} is of the open project only`;
}

export async function runCommands(a, job) {
  mayWrite(job);
  dropLeft();
  const want = a.project === undefined ? null : projectAsked(a.project);
  try { const out = await runIn(want, a, job); dropEmpty(); return out; } catch (err) {
    dropEmpty();
    // (they named what is in a project beside the open one, and there is nothing in the draft yet: it is of that project)
    if (want || !err.other || err.other === app.project || draftNow()?.steps.length) throw err;
    return await runIn(err.other, a, job);
  }
}
async function runIn(want, a, job) {
  // (what was made in that project another time and nobody answered is not written over)
  if (want && want !== app.project && !draftNow()?.steps.length) {
    closeDraft();
    if (await bringBack(want)) throw new AiError(`There was something of yours in the project ${JSON.stringify(want.name)} that the user did not answer, and it is on the map again: nothing of this run was done. See it with query_map and proposal, and go on with it or discard it.`);
    job.check();
  }
  const draft = openDraft(want), notes = [], made = [], title = String(a.title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'IA';
  const before = draft.rows().size;
  draft.by = job.session;
  job.say(title);
  const uids = await draft.run(title, async (p) => {
    const touched = new Set();
    for (const [i, cmd] of a.commands.entries()) {
      job.check();
      if (!commandHere(cmd.name)) throw noCommand(cmd.name);
      const def = COMMANDS[cmd.name], where = `Command ${i + 1} (${cmd.name})`;
      checkArgs(cmd.name, def.args, cmd.args || {});
      workIn(cmd.args || {});
      const c = { p, draft, job, land: Land.of(p), touched: [...touched], note: (t) => notes.push(t.startsWith(`${cmd.name}: `) ? t : `${cmd.name}: ${t}`), add: (items) => { const out = p.addItems(cmd.name, items); if (items.some(i => i?.kind === 'actors')) peopleFit(p); return out; },
        pick: (v, o) => pick(c, v, o), trust: (made) => { for (const u of made) draft.built.add(u); } };
      let got;
      try { got = await def.run(c, cmd.args || {}); } catch (err) { if (err instanceof AiError) err.message = `${where}: ${err.message} Nothing of this run stays in the draft.`; throw err; }
      got = [...new Set(got)];
      for (const u of got) touched.add(u);
      if (cmd.as) draft.names.set(String(cmd.as).slice(0, 40), got.filter(u => p.find(u)));
      made.push([cmd, got]);
    }
  });
  if (!uids.length) return 'Nothing changed.' + (notes.length ? '\n' + notes.join('\n') : '');
  if (draft.rows().size > MOST_ROWS && draft.rows().size > before) { draft.undo(); throw new AiError(`A proposal has up to ${MOST_ROWS} items. Show what there is to the user first, and go on after they accept it.`); }
  const no = draft.live !== app.project && besideOnly(draft, uids);
  if (no) { draft.undo(); throw new AiError(`${no}. Open the project ${JSON.stringify(draft.live.name)} for it (editor_action projects, open). Nothing of this run stays in the draft.`); }
  const p = draft.p, out = draft.live === app.project ? [] : [`In the project ${JSON.stringify(draft.live.name)}, beside the open one: the draft is of it until the user answers the proposal.`], said = new Set();
  for (const [cmd, got] of made) {
    const all = got.filter(u => p.find(u)), there = all.filter(u => !said.has(u)), most = made.length > 4 ? 6 : 30;
    for (const u of there) said.add(u);
    if (there.length > 6 && there.every(u => draft.built.has(u))) {                     // (the pieces of a builder: their group says it all)
      out.push(`${cmd.name}${cmd.as ? ` (${cmd.as})` : ''}: ${there.length} items, in the group ${[...new Set(there.map(u => p.find(u).group?.name).filter(Boolean))].map(n => JSON.stringify(n)).join(' and ') || '-'}`);
      continue;
    }
    if (!got.length) { out.push(`${cmd.name}: done`); continue; }      // (a setting of the project, which is no item)
    out.push(`${cmd.name}${cmd.as ? ` (${cmd.as})` : ''}: ${all.length} items${got.length > all.length ? `, ${got.length - all.length} taken away` : ''}${all.length && !there.length ? ', listed above' : ''}`);
    if (there.length) out.push(...there.slice(0, most).map(u => '  ' + itemLine(p, u)), ...(there.length > most ? [`  and ${there.length - most} more (query_map items lists them)`] : []));
  }
  if (notes.length) out.push('Notes:', ...notes.map(n => '  ' + n));
  out.push(...await checkDraft(draft, uids, job));
  return out.join('\n');
}

export async function undoDraft(a, job) {
  mayWrite(job);
  const d = draftNow()?.follow(), s = d?.undo();
  dropEmpty();
  return s ? `Taken back: ${JSON.stringify(s.title)} (${s.items.length} items). The draft now has ${d.rows().size} items in ${d.steps.length} runs of commands.` : 'There is nothing to undo in the draft.';
}
