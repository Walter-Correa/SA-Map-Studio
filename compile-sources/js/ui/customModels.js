// SPDX-License-Identifier: MPL-2.0
// Own models. Four ways into the catalog, which is the same in every project of both modes: the game's files (.dff with its .txd and .col), a model of the installed game
// picked from a list (its .dff and the right .txd), a 3D model from another program (.obj, .gltf, .glb, .fbx, turned into
// game files by ui/modelBuild.js) or a picture (a sign of one face, whose texture also serves any object and the
// TextDraws; a picture can also go into the TXD of a model that exists). Each model gets an id of the game's range that
// nothing uses and becomes an ordinary object to be placed. A project keeps a copy of each one its map uses, in its own folder (see
// "the folders of the models" below). Singleplayer: the files go into the mod when an object uses the model. Multiplayer: the model has the id of
// AddSimpleModel (negative, from -1000 down) and a base model shown to whoever does not load it; the export writes the
// AddSimpleModel lines and copies the files to a models folder (artconfig.txt).
import * as THREE from 'three';
import { app, $, $$, esc, toast, showConfirm, plural, store } from './common.js';
import { matches as keyIs } from './keymap.js';
import { t } from './i18n.js';
import { makeCustomModel, modelLibrary, mpFileName, addSimpleModelLine, mpModelsInUse, DEFAULT_BASE_ID } from '../editor/project.js';
import { objectCategory, WRITING_IDS } from '../world/categories.js';
import { particleKind } from '../world/particlePreview.js';
import { freeModelParts } from '../world/models.js';
import { setupCatalog } from './catalog.js';
import { dropModel } from '../editor/idChange.js';
import { customName, modelsOfItems, linkModels, followModels, followRetex, modelsFromPawn } from '../editor/ownModels.js';
import { modelFiles, pictureFiles, pictureTexture, gameModelFiles, signAgain, signDff, signInfo, dffShape, relitFiles } from './modelBuild.js';
import { buildTxd, txdAppend, txdTextureNames, txdRemove, dffMaterials, dffRetexture, dffCollision, dffWithCollision, dffWithoutCollision, collisionFor, oldLightDff } from '../formats/rwbuild.js';
import { listColBlocks } from '../formats/rwwrite.js';
import { parseTxd } from '../formats/txd.js';
import { ALPHA, KNOWN_FLAGS, flagsOf, hasHours, suggestFlags } from '../editor/ideFlags.js';
import { builtNames } from '../editor/builtNames.js';
import { modelOptions } from './modelOptions.js';
import { shadeSection, shadeDff, closeCompare, cancelShade, kb } from './modelShade.js';
import { colWithSurface } from '../world/collision.js';
import { TEXTDRAW_SPRITES } from '../data/sprites.js';

export { customName };
const models = () => modelLibrary.models;
const assetUrl = (m, file) => `/gta/__sp/${m.asset}/${encodeURIComponent(file)}`;

// An id of the game's range that no model (of the game or of any mod in its Modloader folder) uses and that has no thumbnail saved for another model (the SA-MP ones above 18630 do)
modelLibrary.freeId = (taken) => {
  for (let id = 18630; id >= 12000; id--) {
    if (app.gd.models.has(id) || app.gd.modIds.has(id) || taken.has(id) || app.thumbs?.have.has(id) || app.thumbs?.stale.has(id)) continue;
    return id;
  }
  return 0;
};

export { mpFileName, addSimpleModelLine, mpModelsInUse };

// Items that come into the open project from a file, another project or a prefab, with the models they name: they take the ids
// the models have here. Code of a project read back finds its models too. extras: textures and view distances that come along.
export function adoptModels(refs, items, extras = null) {
  const p = app.project;
  const used = extras ? refs : modelsOfItems(refs, items);
  if (used?.length) {
    const res = linkModels(used, p.lostModels, p.knownModels);
    followModels(items, res);
    if (extras) {
      followRetex(extras.retex, res);
      extras.drawDist = Object.fromEntries(Object.entries(extras.drawDist || {}).map(([k, v]) => [res.ids.get(+k) ?? k, v]));
    }
    if (res.lost.length > p.lostModels.length) p.lostModels = res.lost;
  }
  if (p.mode !== 'sp') modelsFromPawn(items, p.knownModels);
}

// ------------------------------------------------------------------------------------------------ the folders of the models

// The models are folders: the catalog (projects/models), the ones of each project (projects/<mode>/models/<project>) and the ones of the
// prefabs. A project uses only its own: a model of the catalog put on the map is copied to it (syncModels), and what is done
// to one side never reaches the other. The editor asks for the folders every few seconds and follows what was changed by
// hand. What a folder lost and can be made again is made here (checkModel); a model that cannot be fixed goes to the Recycle Bin.
// The objects that use a model that is nowhere anymore stay in the map, marked, and come back with it.
// The same code is the same model, wherever its copies are, so it has one id in the editor (idOf); a copy that is changed gets
// another code, and the project it is in follows it (Project.remapModels).
const entries = new Map();             // uid -> { e: its folder as the server sees it (code, name, files, quiet, ok...), where: [mode, project], or null for the catalog }
const idOf = new Map();                // code -> id of the game's range in this session
const alias = new Map();               // uid -> the uid the same model has now (after a change that gave it another code)
const KINDS = ['dff', 'txd', 'col'];
const LOOK_EVERY = 3000, GIVE_UP_AFTER = 10000;
let libSig = '', lookTimer = 0, lastAnswer = 0;
const openProjects = () => [app.project, ...(app.editor?.extraProjects ? [...app.editor.extraProjects.values()].map(e => e.project) : [])].filter(Boolean);
const whereOf = (p) => [p.mode === 'sp' ? 'sp' : 'mp', p.name];
const fileOf = (e, kind) => (e.files[kind] ? `~${e.files[kind].rev}.${kind}` : '');
const markOf = (e) => KINDS.map(k => e.files[k]?.rev || '').join('|');
const fromEntry = (e, place, id = e.id) => makeCustomModel({ ...e, uid: `${place}:${e.code}`, place, asset: e.code, id, label: e.name, dff: fileOf(e, 'dff'), txd: fileOf(e, 'txd'), col: fileOf(e, 'col'),
  original: e.original ? `~${e.original.rev}.original.dff` : '' });
// Where the changes of a model are made: the open project or the catalog
const placeOf = (m) => (m.place === 'p' ? whereOf(app.project) : null);
const inProject = () => app.project?.ownModels || [];
function byUid(uid) {
  const all = [...inProject(), ...modelLibrary.catalog], seen = new Set();
  for (let u = uid; u && !seen.has(u); u = alias.get(u)) { seen.add(u); const m = all.find(x => x.uid === u); if (m) return m; }
  return null;
}

// Gives each code its id: the one it has in its folder when nothing else has it, or a free one
function giveIds(list) {
  const lost = openProjects().flatMap(p => p.lostModels), taken = new Set([...idOf.values(), ...lost.map(m => m.id)]);
  const ofGame = (id) => app.gd.modIds.has(id) || (app.gd.models.has(id) && app.gd.models.get(id).source !== 'samsp-custom');
  for (const e of list) {
    if (idOf.has(e.code)) continue;
    const back = lost.find(m => m.asset === e.code)?.id;                         // its objects are on the map, waiting for it
    const id = back || (e.id && !ofGame(e.id) && !taken.has(e.id) ? e.id : modelLibrary.freeId(taken));
    if (!id) continue;
    idOf.set(e.code, id); taken.add(id);
  }
}

// Asks the server for something about the models; its answer says how all the folders are
async function call(action, req = {}, blobs = null) {
  const projects = openProjects(), open = projects.map(whereOf);
  const head = { ...req, open };
  const r = await fetch('/api/models/' + action, blobs
    ? { method: 'POST', headers: { 'X-Model': encodeURIComponent(JSON.stringify(head)) }, body: new Blob(blobs) }
    : { method: 'POST', body: JSON.stringify(head) });
  const j = await r.json();
  // (another project was opened meanwhile, this one has another name, or a newer answer came first: the next look has the right one)
  if (j.ok && j.catalog && j.n > lastAnswer && JSON.stringify(openProjects().map(whereOf)) === JSON.stringify(open)) {
    lastAnswer = j.n;
    const moved = action === 'undo' ? !j.step.catalog && [projects[0], ...j.step.codes] : j.code && req.code && req.where && action === 'save' && [projects.find(p => String(whereOf(p)) === String(req.where)), req.code, j.code];
    const was = action === 'undo' ? j.step.codes : [req.over || req.code, j.code], at = (action === 'undo' ? j.step.catalog : !req.where || action === 'tocatalog') ? 'c:' : 'p:';
    if (was[0] && was[1] && was[0] !== was[1]) alias.set(at + was[0], at + was[1]);
    takeState(j, projects, moved && moved[0] && moved[1] !== moved[2] ? moved : null);
  }
  if (j.history) showHistory(j.history);
  return j;
}

// Takes the lists of the server: the tables, the catalog, the open projects and the window follow what changed. moved: a model of a
// project got another code ([project, code before, code now])
function takeState(state, projects, moved = null) {
  const known = [...state.projects.flat(), ...state.catalog, ...state.prefabs];
  giveIds(known);
  const before = new Map(models().map(m => [m.asset, m])), wasCatalog = modelLibrary.catalog, wasOwn = projects.map(p => p.ownModels);
  entries.clear();
  const listOf = (list, place, old, where) => list.flatMap((e) => {
    const was = old.find(m => m.asset === e.code);
    if (place !== 'f') entries.set(`${place}:${e.code}${place === 'p' && where[1] !== app.project.name ? ':' + where[1] : ''}`, { e, where });
    // files still being copied, or a .dff that may be made again: the model stays as it was until that is settled
    if (!e.quiet || !e.files.dff) return was ? [was] : [];
    return idOf.has(e.code) ? [fromEntry(e, place, idOf.get(e.code))] : [];
  });
  const own = projects.map((p, i) => listOf(state.projects[i] || [], 'p', p.ownModels, whereOf(p)));
  const catalog = listOf(state.catalog, 'c', wasCatalog, null);
  const union = new Map();
  for (const m of [...own.flat(), ...catalog, ...listOf(state.prefabs, 'f', models(), null)]) if (!union.has(m.asset)) union.set(m.asset, m);
  const next = [...union.values(), ...[...held.values()].map(h => h.m).filter(m => !union.has(m.asset))];
  if (JSON.stringify([next, catalog, own]) === JSON.stringify([models(), wasCatalog, wasOwn])) return;
  modelLibrary.models = next;
  modelLibrary.catalog = catalog;
  const gone = [...before.values()].filter(m => !union.has(m.asset) && !held.has(m.asset)), missed = [];
  projects.forEach((p, i) => {
    // what its items name by an id follows the copies: one that was changed, or one whose AddSimpleModel id is another here
    const ids = new Map(), mps = new Map(), old = (code) => wasOwn[i].find(m => m.asset === code) || before.get(code);
    p.ownModels = own[i];
    const follow = (a, b) => { if (!a || !b) return; if (a.id !== b.id) ids.set(a.id, b.id); if (a.mpId && b.mpId && a.mpId !== b.mpId) mps.set(a.mpId, b.mpId); };
    for (const m of own[i]) if (moved?.[0] !== p || m.asset !== moved[2]) follow(old(m.asset), m);
    if (moved?.[0] === p) follow(old(moved[1]), own[i].find(m => m.asset === moved[2]));
    if (ids.size || mps.size) { p.remapModels(ids, mps); redraw.push(...ids.values()); }
    const used = gone.length ? new Set(modelsOfItems([...p.lostModels, ...gone], [...p.objects, ...p.pickups, ...p.textDraws])) : null;
    missed.push(...gone.filter(m => used.has(m)));
    const past = p.undoStack.length || p.redoStack.length;
    const lost = [...p.lostModels, ...gone.filter(m => !pruned.has(m.asset) && (past || used.has(m))).map(m => ({ ...m, dff: '', txd: '', col: '', missing: true }))];
    if (!lost.length) return;
    p.lostModels = [];
    p.linkModels(lost);                                                          // the ones that came back leave this list
  });
  const away = [...new Set(missed.map(m => m.label))];
  if (away.length && !given.size) {
    toast(away.length === 1 ? t('O modelo "{0}" não está mais na pasta models. Os objetos dele ficam no mapa, marcados como modelo removido.', away[0])
      : t('Estes modelos não estão mais na pasta models: {0}. Os objetos deles ficam no mapa, marcados como modelo removido.', away.join(', ')), 'warn', 8000);
  }
  if (app.project) {
    registerCustomModels();
    redrawUsers(new Set(redraw.splice(0)));
    setupCatalog();
    app.emit('own-models');
    projects.forEach(p => syncModels(p));
  }
  if (!$('#dlgModels').open) return;
  // only a name or a base model changed (with the DFF of a sign, that follows it): only that is written again in the window, so
  // the list does not blink
  const now = [...(own[0] || []), ...catalog], was = [...(wasOwn[0] || []), ...wasCatalog];
  const light = (m) => JSON.stringify({ ...m, uid: '', asset: '', id: 0, mpId: 0, label: '', baseId: 0, col: '', ...(m.kind === 'picture' ? { dff: '' } : {}) });
  const same = now.length === was.length && now.every((m, i) => was[i].uid === m.uid && light(was[i]) === light(m));
  if (!same) renderList(); else now.forEach((m, i) => { if (JSON.stringify(m) !== JSON.stringify(was[i])) refreshModel(m.uid); });
}
const given = new Set();                // codes of the models sent to the Recycle Bin from here (no warning about them)
const built = new Map();                // code -> { where: project ([mode, name] as JSON), seen: used once } of the models the tools of the
                                        // editor made in this session
const pruned = new Set();               // codes of the ones that left their project because nothing used them anymore (pruneBuilt)
const redraw = [];                      // ids whose objects are drawn again after the tables are ready

// Makes a model in the catalog (no code) or changes one of a place (where): its name, its data and its files ({ dff, txd, col } as
// bytes). Returns its code. step: what the user did ({ what, detail }, see STEPS), which can be undone; without it the editor is
// putting the model in order. items: what the same step changes in the open project (see pictureUses)
async function saveModel(data, files = {}, step = null, items = null) {
  const list = [...KINDS, 'original'].filter(k => files[k]?.byteLength).map(k => [k, files[k]]);
  if (items) list.push(['items', new TextEncoder().encode(JSON.stringify(items))]);
  const j = await call('save', { ...data, ...(step ? { step } : {}), files: list.map(([k, b]) => [k, b.byteLength]) }, list.map(([, b]) => b));
  if (!j.ok) throw new Error(j.error === 'gone' ? 'files' : j.error || 'erro');
  return j.code;
}

// A model a tool of the editor made (the own model of a construction of the room builder, ui/roomModel.js, or a piece of a terrain,
// ui/terrainBuilder.js): a new model of the open project, with the files { dff, txd, col }, marked as made by a tool (made: a restore point
// does not keep it while it stays so, see ui/versionModels.js). Each change of the construction makes another one: the ones nothing uses
// anymore leave the project (pruneBuilt) and, of the ones before this session, when it is opened again (sync with tidy). where, code and
// id: one made again for a restore point, with the code and id it had. Returns { code, id } (id 0: no free id)
// made false, kind, collision, baseId and the hours: for a model that comes from a file of the user (js/ai/library.js)
export async function saveBuiltModel(name, files, { textures = [], flags = 0, drawDist = 300, shade = null, where = null, code = '', id = 0, made = true, kind = 'model', collision = 'mesh', baseId = DEFAULT_BASE_ID, timeOn = -1, timeOff = -1 } = {}) {
  const p = app.project, at = where || whereOf(p);
  if (!id) id = modelLibrary.freeId(new Set([...idOf.values(), ...p.customModels.map(m => m.id), ...p.lostModels.map(m => m.id)]));
  if (!id) return { code: '', id: 0 };
  const head = { name, kind, textures: textures.slice(0, 64), collision, drawDist, baseId, world: -1, flags, id, where: at, shade, ...(timeOn !== timeOff ? { timeOn, timeOff } : {}), made };
  const got = await saveModel(code ? { ...head, code, create: true } : head, files, code ? null : { what: 'new' });
  if (got && made) built.set(got, { where: JSON.stringify(at), seen: false });
  return { code: got, id: idOf.get(got) || 0 };
}

// The models of a draft of the AI (ai/draft.js: a terrain, a building made as one model) are only in memory: they are in the tables, so the map draws them, but in
// no list of the user, and nothing is written. The ones of a proposal the user accepts become files of the project, with the same code and id, right before it
// goes in (keepHeld); the others go away with the draft (dropHeld).
const held = new Map();                 // code -> { m: the model, files, opts }
const HELD_BYTES = 256 * 1024 * 1024;   // of all of them together
const bytesOf = (files) => Object.values(files).reduce((n, b) => n + (b?.byteLength || 0), 0);
// The same as saveBuiltModel, for a draft: { code, id } (id 0: no free id), or null when there is no room for more. was: the code and the number it had, when it comes back
export function holdModel(name, files, opts = {}, was = {}) {
  const p = app.project;
  if ([...held.values()].reduce((n, h) => n + bytesOf(h.files), bytesOf(files)) > HELD_BYTES) return null;
  const id = was.id || modelLibrary.freeId(new Set([...idOf.values(), ...p.customModels.map(m => m.id), ...p.lostModels.map(m => m.id)]));
  if (!id) return { code: '', id: 0 };
  const code = was.code || [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  // (its number of the Multiplayer is only for the test in the game, from the last one up, where no file has its own: the file gets another)
  const taken = new Set([...models(), ...p.lostModels].map(x => x.mpId));
  let mpId = -30000;
  while (taken.has(mpId)) mpId++;
  const m = makeCustomModel({ ...opts, uid: 'h:' + code, place: 'h', asset: code, id, mpId, label: name, dff: 'held.dff', txd: files.txd ? 'held.txd' : '', col: files.col ? 'held.col' : '', original: '' });
  Object.defineProperty(m, 'files', { value: files });                          // (not in what is compared and saved of a model)
  idOf.set(code, id);
  held.set(code, { m, files, opts });
  modelLibrary.models = [...models(), m];
  registered.set(id, lookOf(m));
  forgetModel(id);
  putInTables(m, true);
  return { code, id };
}
// The ones these items use become models of the open project. Gives how many
export async function keepHeld(items) {
  const list = modelsOfItems([...held.values()].map(h => h.m), items);
  for (const m of list) {
    const h = held.get(m.asset);
    if (!h) continue;
    const got = await saveBuiltModel(m.label, h.files, { ...h.opts, code: m.asset, id: m.id });
    for (let i = 0; i < 20 && got.code && !inProject().some(x => x.asset === m.asset); i++) { await new Promise(done => setTimeout(done, 150)); await lookAtModels(); }
    if (!inProject().some(x => x.asset === m.asset)) throw new Error('files');
    held.delete(m.asset);
  }
  return list.length;
}
// The ones in memory now, to be kept with their draft (js/ai/keep.js); and one of them back, with its code and, when it is still free, its number. Gives the number
// The files of a model that is only in memory, { dff, txd, col }, or null when its files are in the project: the test in the game takes a draft of the AI too
export const heldFiles = (asset) => held.get(asset)?.files || null;
export const heldNow = () => [...held].map(([code, h]) => ({ code, id: h.m.id, name: h.m.label, opts: h.opts, files: h.files }));
export function bringHeld({ code, id, name, opts }, files) {
  if (held.has(code)) return held.get(code).m.id;
  const p = app.project, taken = new Set([...idOf.values(), ...p.customModels.map(m => m.id), ...p.lostModels.map(m => m.id)]);
  return holdModel(name, files, opts, { code, id: taken.has(id) ? 0 : id })?.id || 0;
}
// Only the ones these items use stay
export function dropHeld(items = []) {
  if (!held.size) return;
  const keep = new Set(modelsOfItems([...held.values()].map(h => h.m), items).map(m => m.asset)), gone = [...held.keys()].filter(c => !keep.has(c));
  if (!gone.length) return;
  for (const c of gone) { held.delete(c); idOf.delete(c); }
  modelLibrary.models = models().filter(m => !gone.includes(m.asset));
  registerCustomModels();
}

// The models the tools of the editor made in this session that nothing uses anymore: not the map, not a step of its undo or redo, not
// what was copied (ui/clipboard.js) and (the server sees to it) not a version of the project. They leave its folder (to the Recycle Bin, as with tidy), so a terrain made again and
// again does not fill it; the ones a version keeps stay on the list, for when it goes. One not used yet stays: a tool makes all of its
// models before it puts them on the map
let pruneAsked = '';
async function pruneBuilt(p) {
  const where = whereOf(p), key = JSON.stringify(where), clip = store.get('clip', null)?.models;
  const mine = [...built].filter(([, b]) => b.where === key);
  if (!mine.length) return;
  const keep = new Set([...p.usedModels(), ...p.undoModels(), ...(Array.isArray(clip) ? clip : [])].map(m => m?.asset));
  for (const [c, b] of mine) if (keep.has(c)) b.seen = true;
  const codes = mine.filter(([c, b]) => b.seen && !keep.has(c)).map(([c]) => c), ask = JSON.stringify(codes);
  if (!codes.length || ask === pruneAsked) return;
  pruneAsked = ask;
  for (const c of codes) pruned.add(c);                                         // (they do not become "removed models" of its items)
  try {
    const j = await call('prune', { where, codes });
    for (const c of j.pruned || []) built.delete(c);
  } catch { pruneAsked = ''; }
  for (const c of codes) if (built.has(c)) pruned.delete(c);
}

async function trashModel(where, code, step = null) {
  given.add(code);
  const j = await call('trash', { where, code, step }).finally(() => given.delete(code));
  if (!j.ok) throw new Error(j.error === 'gone' ? 'files' : j.error || 'erro');
}

// The project has in its folder the models its map uses, copied from the catalog (or from the prefab or the project they came from), and
// in the Multiplayer the models folder of the test server has the ones of the open project. Called when a project is opened and
// saved and when a model changes; a model still being put in order is asked for again at the next look
const synced = new WeakMap();           // project -> what was last asked for it
export async function syncModels(p) {
  if (!p) return;
  if (p === app.project && built.size) await pruneBuilt(p);
  const codes = p.usedModels().map(m => m.asset);
  const test = p === app.project && p.mode !== 'sp' ? mpModelsInUse(p).map(m => ({ asset: m.asset, name: mpFileName(m), line: addSimpleModelLine(m), dff: m.dff, txd: m.txd })) : undefined;
  const names = builtNames(p);                    // (what Montar made: its models have its name)
  const key = JSON.stringify([whereOf(p), codes, test, p.ownModels.map(m => m.asset), names, p.ownModels.filter(m => names[m.asset]).map(m => m.label)]);
  if (synced.get(p) === key) return;
  synced.set(p, key);
  try {
    const j = await call('sync', { where: whereOf(p), codes, test, names, spare: t('{0} (para desfazer)') });
    if (!j.ok || !j.done) synced.delete(p);
  } catch { synced.delete(p); }
}

// The copies a project about to be opened has (asked for before it is read, so its items find them). codes: the models it names
export async function readModels(where, codes, tidy) {
  try {
    const j = await (await fetch('/api/models/sync', { method: 'POST', body: JSON.stringify({ where, codes, tidy, open: [where] }) })).json();
    const list = j.projects[0].filter(e => e.files.dff);
    giveIds(list);
    return list.filter(e => idOf.has(e.code)).map(e => fromEntry(e, 'p', idOf.get(e.code)));
  } catch { return []; }
}

// The project has another name: so has the folder of its models
// follow: its file is there already with the new name (it was renamed outside the editor)
export const moveModels = (mode, from, to, follow = false) => fetch('/api/models/move', { method: 'POST', body: JSON.stringify({ mode, from, to, follow }) }).catch(() => {});

async function lookAtModels() {
  const open = JSON.stringify(openProjects().map(whereOf));
  const j = await call('look', { sig: lookAtModels.open === open ? libSig : '' });
  if (j.ok) { libSig = j.sig; lookAtModels.open = open; }
}

// The catalog is read before a project opens; from then on the folders are looked at while the editor is on the screen
export async function startLibrary() {
  await lookAtModels().catch(() => {});
  const again = async () => {
    clearTimeout(lookTimer);
    if (document.hidden) return;
    try {
      await lookAtModels();
      await checkLibrary();
      for (const p of openProjects()) await syncModels(p);
    } catch { /* the server is busy or closing: tried again */ }
    clearTimeout(lookTimer);
    lookTimer = setTimeout(again, LOOK_EVERY);
  };
  document.addEventListener('visibilitychange', again);
  lookTimer = setTimeout(again, LOOK_EVERY);
}

const asIs = new Map();                 // uid -> files (markOf) the editor can do nothing about
const told = new Set();
const trouble = new Map();              // uid -> since when it has been without what cannot be made again
async function checkLibrary() {
  for (const uid of trouble.keys()) if (!entries.has(uid)) trouble.delete(uid);
  for (const uid of [...entries.keys()]) {
    const todo = () => { const x = entries.get(uid); return x?.e.quiet && x.e.ok !== markOf(x.e) && asIs.get(uid) !== markOf(x.e) ? x : null; };
    if (!todo()) continue;
    queue = queue.then(async () => { const x = todo(); if (x) await checkModel(uid, x); }).catch((err) => {
      const line = `${entries.get(uid)?.e.name || uid}: ${err?.message || err}`;
      if (!told.has(line)) { told.add(line); console.warn('Models:', line); }       // tried again at each look, written once
    });
    await queue;
  }
}

const startsWith = (b, ...types) => !!b && b.byteLength > 12 && types.includes(new DataView(b.buffer, b.byteOffset).getUint32(0, true));
const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
// The collision to put inside a DFF: the first one of a .col, when it is of the kinds SA-MP reads there
function colInside(col, shape) {
  const buf = col.slice().buffer, b = listColBlocks(buf)[0];
  if (b && (col[b.pos + 3] === 50 || col[b.pos + 3] === 51)) return new Uint8Array(buf, b.pos, b.size).slice();      // COL2 or COL3
  return shape?.tris.length ? collisionFor('model', shape) : null;
}

// Puts in order the files of a model that were changed outside the editor (or that just came in). A .col is made again from
// the DFF, a sign's DFF from its picture and its size, a model without its .txd is left with its colors; the collision also goes
// inside the DFF, where SA-MP reads it. A model without what cannot be made again goes to the Recycle Bin.
const entryOf = (where, code) => [...entries.values()].find(x => x.e.code === code && String(x.where) === String(where))?.e;
async function checkModel(uid, { e, where }) {
  const code = e.code, m = fromEntry(e, ''), was = e.ok.split('|'), picture = e.kind === 'picture';
  const got = await Promise.all(KINDS.map(k => (e.files[k] ? fileBytes(m, m[k]).catch(() => null) : null)));
  if (KINDS.some((k, i) => e.files[k] && !got[i])) return;                       // in use by another program: read again later
  let dff = startsWith(got[0], 0x10, 0x2B) ? got[0] : null, txd = startsWith(got[1], 0x16) ? got[1] : null;
  let col = got[2] && listColBlocks(got[2].slice().buffer).length ? got[2] : null;
  const data = { code, where }, files = {}, name = 'm' + Math.abs(e.mpId);
  let names = [];
  try { if (txd) names = txdTextureNames(txd).slice(0, 64); } catch { names = e.textures; }
  if (!dff && picture && names.length) {
    const tex = names.find(n => n.toLowerCase() === String(e.sign?.tex).toLowerCase()) || names[0];
    const pic = parseTxd(txd.slice().buffer).find(x => String(x.name).toLowerCase() === tex.toLowerCase());
    const w = e.sign?.w || 2;
    dff = files.dff = signDff(name, w, e.sign?.h || w * ((pic?.height || 1) / (pic?.width || 1)), tex, { bothWays: !bothSides(e.baseId), collision: e.collision }).dff;
  }
  if (!dff || (picture && !txd)) {
    if (!e.ok && e.files.dff) { asIs.set(uid, markOf(e)); return; }             // files that never were a model the editor knows: left alone
    if (!trouble.has(uid)) trouble.set(uid, performance.now());
    if (performance.now() - trouble.get(uid) < GIVE_UP_AFTER) return;            // (a new file may be on its way)
    trouble.delete(uid);
    await trashModel(where, code);
    toast(t('O modelo "{0}" perdeu arquivos que não dá para refazer e foi para a Lixeira.', e.name), 'warn', 8000);
    return;
  }
  trouble.delete(uid);
  if (!txd) {
    txd = files.txd = buildTxd([]);
    if (e.ok) toast(t('O modelo "{0}" ficou sem o .txd: ele continua só com as cores.', e.name), 'warn', 6000);
  }
  let shape = null;
  try { shape = dffShape(dff); } catch { /* a DFF the editor does not read: its collision is left as it is */ }
  if (picture && shape) {
    const s = signInfo(dff);
    if (!s) data.kind = 'model';                                                  // another shape was put in its place by hand
    else {
      if (shape.tris.length > 2 === bothSides(e.baseId)) dff = files.dff = signDff(name, s.w, s.h, s.tex, { bothWays: !bothSides(e.baseId), collision: e.collision }).dff;
      if (JSON.stringify(s) !== JSON.stringify(e.sign)) data.sign = s;
    }
  }
  let inside = dffCollision(dff);
  const auto = e.collision === 'mesh' || e.collision === 'box';
  const newDff = !!was[0] && was[0] !== e.files.dff?.rev, sameCol = !!col && was[2] === e.files.col?.rev;
  if (e.collision !== 'none' && (!col || (newDff && auto && sameCol))) {
    const made = inside || (shape?.tris.length ? colWithSurface(collisionFor(name, shape, e.collision || 'mesh'), e.surface || 0) : null);
    if (made && !sameBytes(made, col)) col = files.col = made;
  } else if (col && was[0] && !sameCol) {                                         // a .col put there by hand is the model's from now on
    if (e.collision) data.collision = '';
    const c = colInside(col, shape);
    if (c && inside) { dff = files.dff = dffWithCollision(dffWithoutCollision(dff), c); inside = c; }
  }
  if (!inside && col) { const c = colInside(col, shape); if (c) dff = files.dff = dffWithCollision(dff, c); }
  if (JSON.stringify(names) !== JSON.stringify(e.textures)) data.textures = names;
  const at = Object.keys(files).length || Object.keys(data).length > 2 ? await saveModel(data, files) : code;       // (it may have another code now)
  const now = entryOf(where, at);
  if (now?.quiet) await saveModel({ code: at, where, ok: markOf(now) });
}

// ------------------------------------------------------------------------------------------------ registration

// The files each id was put in the tables with. A model whose files changed, or that was asked for before it was in the tables
// and was kept as missing, is forgotten here and the objects that use it are drawn again.
const registered = new Map();          // id -> 'asset/dff/txd'
const broken = new Set();              // ids whose files could not be read (they are left out of the tables)
let spriteSoon = 0;                    // (many pictures of sprites come at once: they are shown together)
const bigUrls = new Map();             // 'asset/txd/texture' -> Promise of the texture at full size (object URL)
const sig = (m) => `${m.asset}/${m.dff}/${m.txd}`;
// (how it is drawn too: the materials are made from the flags; and a DFF shown in place of its file, the before and after of a shading)
const lookOf = (m) => `${sig(m)}/${flagsOf(m)}${shownDff.has(m.id) ? '/' + shownDff.get(m.id).n : ''}`;
const shownDff = new Map();            // id -> { buffer, n }: a DFF the map shows in place of the model's file (ui/modelShade.js)
let shownN = 0;
function showDff(id, bytes) {
  if (bytes) shownDff.set(id, { buffer: bytes.slice().buffer, n: ++shownN });
  else if (!shownDff.delete(id)) return;
  registerCustomModels();
}

function forgetModel(id) {
  const mc = app.models;
  if (mc) {
    const tpl = mc.ready.get(id);
    mc.models.delete(id); mc.ready.delete(id); mc.sizes.delete(id);      // (a load still on its way is thrown away when it ends: see getModel)
    freeModelParts(tpl);                                     // (with the parts made for this model alone, as the eviction does)
    mc.releaseTxds?.();
    mc.dropTxds?.([customName(id)]);                          // (also while an object still shows it: it is made again below)
  }
  app.thumbs?.forget(id);
  const lib = app.texlib, pre = customName(id) + '/';
  if (lib?.urls) for (const k of [...lib.urls.keys()]) if (k.startsWith(pre)) lib.urls.delete(k);
}

// The objects (of every project on the map) that show one of these models, or a texture of one, are made again
function redrawUsers(ids) {
  const ed = app.editor;
  if (!ed?.nodes || !ids.size) return;
  const projects = [ed.project, ...(ed.extraProjects ? [...ed.extraProjects.values()].map(e => e.project) : [])].filter(Boolean);
  const uids = [];
  for (const p of projects) for (const o of p.objects || []) {
    if (!ids.has(o.model) && !(o.materials || []).some(mt => ids.has(mt.model))) continue;
    const node = ed.nodes.get(o.uid);
    if (node) node.userData.model = NaN;          // (syncOne makes a node again when its model is not the one it shows)
    uids.push(o.uid);
  }
  if (uids.length) ed.syncSome(uids);
}

// A texture of a model at its full size, with its transparency (PNG): for the sprites, the list and the TextDraws
function bigTexture(m, tex) {
  const key = `${m.asset}/${m.txd}/${tex}`;
  if (!bigUrls.has(key)) bigUrls.set(key, (app.texlib?.large ? app.texlib.large(customName(m.id), tex) : Promise.resolve(null)).catch(() => null));
  return bigUrls.get(key);
}

const bufferOf = (b) => (b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer);
// The model in the tables of the editor. hidden: it is not in the catalog of the user
function putInTables(m, hidden, ofCatalog = false) {
  const gd = app.gd, bytes = (k) => (m.files ? { buffer: bufferOf(m.files[k]) } : {});         // (one of a draft: its files are in memory)
  const name = customName(m.id);
  // (in Multiplayer the flags of the mod do not go to the game, but it draws the see-through parts of an own model blended, as with the
  // flag of transparency: so they show here too)
  const def = { id: m.id, model: name, label: m.label, txd: m.txd ? name : 'generic', name: ofCatalog ? m.label : t('{0} (deste projeto)', m.label), type: 'objs', drawDist: m.drawDist, flags: (app.project?.mode === 'sp' ? flagsOf(m) : flagsOf(m) & ALPHA) | (m.kind === 'picture' && m.mpId && bothSides(m.baseId) ? 2097152 : 0), source: 'samsp-custom', hidden, ...(m.files ? { held: true } : {}), ...(hasHours(m) ? { timeOn: m.timeOn, timeOff: m.timeOff } : {}) };
  if (m.files) gd.ownAt = (gd.ownAt || 0) + 1;
  gd.models.set(m.id, def);
  gd.modelByName.set(name, def);
  gd.entries.set(name + '.dff', { img: `__sp/${m.asset}/${m.dff}`, offset: 0, size: 0, ...(shownDff.has(m.id) ? { buffer: shownDff.get(m.id).buffer } : bytes('dff')) });
  if (m.txd) gd.entries.set(name + '.txd', { img: `__sp/${m.asset}/${m.txd}`, offset: 0, size: 0, ...bytes('txd') });
}

// Puts the models in the game's tables, so the editor draws them like any other; their pictures go to the
// Textures tab as "Minhas imagens" and, in the Multiplayer, to the TextDraws as sprites "mdl-<id>:<texture>"
export function registerCustomModels(also = null) {
  const gd = app.gd;
  gd.ownAt = (gd.ownAt || 0) + 1;                                                    // (who keeps a list of the models makes it again)
  // one for each code: the copy of the open project (or of the one that comes in now), of the others, the catalog's, the prefabs'
  const list = [...new Map([...models(), ...(also?.ownModels || []), ...openProjects().reverse().flatMap(p => p.ownModels)].map(m => [m.asset, m])).values()];
  const inCatalog = new Set(modelLibrary.catalog.map(m => m.asset)), own = new Set(inProject().map(m => m.asset));
  const shown = list.filter(m => inCatalog.has(m.asset) || own.has(m.asset));       // the others are of a prefab or of another project on the map
  const touched = new Set();
  for (const [id, def] of [...gd.models]) {
    if (def.source !== 'samsp-custom') continue;
    gd.models.delete(id); gd.modelByName.delete(def.model);
    gd.entries.delete(def.model + '.dff'); gd.entries.delete(def.model + '.txd');
  }
  const now = new Map(list.map(m => [m.id, lookOf(m)])), names = new Map(list.map(m => [m.id, m.label]));
  for (const id of new Set([...registered.keys(), ...now.keys()])) {
    const mc = app.models;
    const stale = mc && mc.models.has(id) && !mc.ready.get(id);       // asked for before it was registered, or failed
    const tpl = mc?.ready.get(id), renamed = tpl?.userData.noSize && tpl.userData.def?.label !== names.get(id);   // (the tag of an emitter has its name)
    if (registered.get(id) !== now.get(id) || stale || renamed) { forgetModel(id); touched.add(id); broken.delete(id); }
  }
  registered.clear();
  for (const [id, s] of now) registered.set(id, s);
  for (const key of [...bigUrls.keys()]) {
    if (!list.some(m => key.startsWith(`${m.asset}/${m.txd}/`))) { bigUrls.get(key).then(u => u && URL.revokeObjectURL(u)); bigUrls.delete(key); }
  }
  for (const m of list) {
    if (broken.has(m.id)) continue;
    putInTables(m, !shown.includes(m), inCatalog.has(m.asset));
  }
  if (app.thumbs) app.thumbs.isCustom = (id) => app.gd.models.get(id)?.source === 'samsp-custom';
  app.texlib?.setCustom?.(shown.filter(m => !broken.has(m.id)).flatMap(m => (m.textures || []).map(tex => ({ txd: customName(m.id), name: tex, model: m.id, label: m.label }))));
  // the pictures of the Multiplayer models are sprites of the TextDraws too: "mdl-<id>:<texture>" (SA-MP 0.3.DL and open.mp)
  for (let i = TEXTDRAW_SPRITES.length - 1; i >= 0; i--) if (TEXTDRAW_SPRITES[i].custom) TEXTDRAW_SPRITES.splice(i, 1);
  if (app.project?.mode !== 'sp') {
    for (const m of [...shown].reverse()) {
      if (!m.mpId || m.place === 'h' || broken.has(m.id)) continue;
      for (const tex of [...(m.textures || [])].reverse()) {
        const sp = { lib: `mdl-${Math.abs(m.mpId)}`, name: tex, value: `mdl-${Math.abs(m.mpId)}:${tex}`, custom: true, label: m.label };
        // (its picture is made the first time something shows it: the list of the sprites, a TextDraw)
        let url = '', asked = false;
        Object.defineProperty(sp, 'thumb', { enumerable: true, configurable: true, get() {
          if (!asked) { asked = true; bigTexture(m, tex).then((u) => { if (u) { url = u; clearTimeout(spriteSoon); spriteSoon = setTimeout(() => window.dispatchEvent(new Event('samsp-custom-sprites')), 60); } }); }
          return url;
        } });
        TEXTDRAW_SPRITES.unshift(sp);
      }
    }
  }
  window.dispatchEvent(new Event('samsp-custom-sprites'));
  redrawUsers(touched);
  // a model whose files are gone (an asset deleted, a project copied from another computer) leaves the tables: an object
  // of a model in the tables that cannot be drawn made the editor stop answering when it was clicked
  for (const id of touched) {
    const m = list.find(x => x.id === id);
    if (!m || !app.models) continue;
    const s = lookOf(m);
    app.models.getModel(id).then((tpl) => {
      if (tpl || registered.get(id) !== s || broken.has(id)) return;
      broken.add(id);
      const def = gd.models.get(id);
      if (def?.source === 'samsp-custom') { gd.models.delete(id); gd.modelByName.delete(def.model); gd.entries.delete(def.model + '.dff'); gd.entries.delete(def.model + '.txd'); }
      forgetModel(id);
      redrawUsers(new Set([id]));
      setupCatalog();
      if ($('#dlgModels')?.open) renderList();
    });
  }
}

const fileBytes = async (m, file) => {
  const r = await fetch(assetUrl(m, file));
  if (!r.ok) throw new Error('files');
  return new Uint8Array(await r.arrayBuffer());
};

// What the files of a model hold: the texture of each material index and the size and format of each texture
const fileInfo = new Map();            // 'asset/dff/txd' -> Promise of { mats: [{ texture, color }] or null, texs: Map(name -> { width, height, format }) }
function infoOf(m) {
  const key = sig(m);
  if (!fileInfo.has(key)) {
    fileInfo.set(key, (async () => {
      const [dff, txd] = await Promise.all([fileBytes(m, m.dff).catch(() => null), m.txd ? fileBytes(m, m.txd).catch(() => null) : null]);
      let mats = null;
      try { if (dff) mats = dffMaterials(dff); } catch { /* a DFF the editor does not read: no indices */ }
      const texs = new Map();
      try {
        if (txd) for (const tx of parseTxd(txd.buffer)) texs.set(String(tx.name).toLowerCase(), { width: tx.width, height: tx.height, format: tx.compression || ((tx.rasterFormat & 0xf00) === 0x500 ? '8888' : 'RGB') });
      } catch { /* the TXD could not be read */ }
      return { mats, texs };
    })());
  }
  return fileInfo.get(key);
}

// The changes of a model's files run one after the other (each one reads the files the one before wrote)
let queue = Promise.resolve();
function queued(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}
function inQueue(fn) {
  return queued(fn).catch((err) => {
    const code = String(err?.message || err);
    $('#cmInfo').textContent = errorText(code);
    toast(ERRORS[code] || code, 'error', 6000);
  });
}

// Puts new files (and the list of its textures) in a model
const saveModelFiles = (m, { dff, txd, textures }, step, items) => saveModel({ code: m.asset, where: placeOf(m), ...(textures ? { textures } : {}) }, { dff, txd }, step, items);

// Material index `index` of a model shows the texture `tex` ('' : none, the material color alone)
function setSlot(uid, index, tex) {
  return inQueue(async () => {
    const m = byUid(uid);
    if (!m) return;
    await saveModelFiles(m, { dff: dffRetexture(await fileBytes(m, m.dff), { [index]: tex }) }, { what: 'slot', detail: index });
    $('#cmInfo').textContent = tex ? t('Índice {0} do modelo "{1}": {2}.', index, m.label, tex) : t('Índice {0} do modelo "{1}": sem imagem.', index, m.label);
  });
}

// The objects of the open project that show a picture of a model (or keep it for another id, see editor/idChange.js), with the
// materials that name it
function pictureUses({ id }, low) {
  const of = (box) => (box?.materials || []).filter(mt => mt.model === id && String(mt.texture).toLowerCase() === low);
  const list = app.project.objects.map(o => ({ uid: o.uid, materials: of(o), spare: of(o.spare), firstLook: of(o.firstLook) }));
  return { project: app.project.name, mode: app.project.mode, low, list: list.filter(x => x.materials.length || x.spare.length || x.firstLook.length) };
}
// Takes those materials out of the objects, or gives them back (where the index is still free). One step of the map's own undo.
// id: the one the model has now
function movePicture({ project, mode, low, list }, id, back) {
  const p = app.project;
  if (!list.length) return;
  if (p.name !== project || p.mode !== mode) {
    toast(t('O projeto "{0}" não está aberto: os objetos dele que usavam esta imagem ficam como estão.', project), 'warn', 7000);
    return;
  }
  const named = (mt) => ({ ...mt, model: id, txd: customName(id) });
  const join = (box, more) => { box.materials = [...(box.materials || []), ...more.map(named).filter(mt => !(box.materials || []).some(x => x.index === mt.index))].sort((a, b) => a.index - b.index); };
  const change = (o) => {
    const x = list.find(y => y.uid === o.uid);
    if (!back) {
      o.materials = (o.materials || []).filter(mt => !(mt.model === id && String(mt.texture).toLowerCase() === low));
      dropModel(o, id, low);
      return;
    }
    join(o, x.materials);
    if (x.spare.length) join(o.spare ||= {}, x.spare);
    if (o.firstLook) join(o.firstLook, x.firstLook);
  };
  const uids = list.map(x => x.uid).filter((uid) => {
    const o = p.objects.find(y => y.uid === uid), next = o && JSON.parse(JSON.stringify(o));
    if (next) change(next);
    return next && JSON.stringify(next) !== JSON.stringify(o);
  });
  if (uids.length) p.updateItems(back ? 'Devolver imagem' : 'Apagar imagem', uids, change);
}

// Takes a picture out of a model: its TXD is written without it, the material indices that showed it are left with the
// material color alone (the count of indices stays, so the objects that swap an index keep the same part) and the
// objects that took it as a texture go back to the texture of their own model
async function deletePicture(uid, tex) {
  const m = byUid(uid);
  if (!m || !m.txd) return;
  const mine = m.place === 'p';                              // a picture of the catalog is in no map
  const low = tex.toLowerCase();
  const { mats } = await infoOf(m);
  const slots = (mats || []).map((mt, i) => mt.texture.toLowerCase() === low ? i : -1).filter(i => i >= 0);
  const users = !mine ? [] : app.project.objects.filter(o => (o.materials || []).some(mt => mt.model === m.id && String(mt.texture).toLowerCase() === low));
  const sprite = mine && m.mpId && app.project.mode !== 'sp' ? `mdl-${Math.abs(m.mpId)}:${low}` : '';
  const tds = sprite ? (app.project.textDraws || []).filter(td => String(td.text || '').toLowerCase() === sprite).length : 0;
  const notes = [];
  if (slots.length) notes.push(slots.length > 1 ? t('Os índices {0} ficam sem imagem, só com a cor do material.', slots.join(', ')) : t('O índice {0} fica sem imagem, só com a cor do material.', slots[0]));
  if (users.length) notes.push(plural(users.length, 'objeto usa esta imagem como textura: ele volta à textura do próprio modelo.', 'objetos usam esta imagem como textura: eles voltam à textura do próprio modelo.'));
  if (tds) notes.push(plural(tds, 'TextDraw usa esta imagem como sprite e fica sem ela.', 'TextDraws usam esta imagem como sprite e ficam sem ela.'));
  notes.push(mine ? t('Só este projeto muda.') : t('Só o catálogo muda.'), t('Para desfazer, use Ctrl+Z nesta janela.'));
  const html = esc(t('Apagar a imagem "{0}" do modelo "{1}"?', tex, m.label)) + notes.map(n => `<br><small>${esc(n)}</small>`).join('');
  if (await showConfirm(html, { confirmText: 'Apagar', danger: true, html: true })) await takePicture(uid, tex, slots);
}
function takePicture(uid, tex, slots) {
  const low = tex.toLowerCase(), mine = byUid(uid)?.place === 'p';
  return inQueue(async () => {
    const cur = byUid(uid);
    if (!cur) return;
    const txd = txdRemove(await fileBytes(cur, cur.txd), [low]);
    const dff = slots.length ? dffRetexture(await fileBytes(cur, cur.dff), Object.fromEntries(slots.map(i => [i, '']))) : null;
    const items = mine ? pictureUses(cur, low) : null;
    await saveModelFiles(cur, { dff, txd, textures: (cur.textures || []).filter(x => x.toLowerCase() !== low) }, { what: 'delpic', detail: tex }, items);
    if (items) movePicture(items, byUid(uid)?.id, false);
    $('#cmInfo').textContent = t('Imagem "{0}" apagada do modelo "{1}".', tex, cur.label);
    toast('Imagem apagada');
  });
}

// ------------------------------------------------------------------------------------------------ list of the models

let openUid = '';                       // the model selected in the list (a click opens its details; only a click does)

// The removed models that objects of the open project still use
const lostInUse = () => (app.project.lostModels.length ? app.project.usedModels().filter(m => m.missing) : []);
// The models of the open project: the copies its map uses (one that is not used anymore waits in the folder for an undo of the map)
const usedHere = () => app.project.usedModels().filter(m => m.place === 'p');

// The models made before 4.7.0 with the light of that time (formats/rwbuild.js oldLightDff): the DFF of each one is read once for each
// version of it, and only of a model the editor has put in order. Nothing changes until the user asks (relightModels).
const oldLight = new Map();              // uid|file of the DFF -> it has the old light
let lightRun = null;
const hasOldLight = (m) => !!m.dff && oldLight.get(m.uid + '|' + m.dff) === true;
const oldLightHere = () => [...usedHere(), ...modelLibrary.catalog].filter(hasOldLight);
function lookOldLight() {
  lightRun ||= (async () => {
    let found = false;
    for (const m of [...usedHere(), ...modelLibrary.catalog]) {
      const key = m.uid + '|' + m.dff, e = entries.get(m.uid)?.e;
      if (!m.dff || oldLight.has(key) || !e?.ok || e.ok !== markOf(e)) continue;
      try { const old = !!oldLightDff(await fileBytes(m, m.dff)); oldLight.set(key, old); found ||= old; } catch { /* read again the next time */ }
    }
    if (found && $('#dlgModels').open) renderList();
  })().finally(() => { lightRun = null; });
}

// Gives models made before 4.7.0 the light of now (ui/modelBuild.js relitFiles): each one keeps its code, id, name and files, and what uses
// it goes on as it was. The server keeps a copy of the files of before (data\models-old-light) and each model is one step of Ctrl+Z.
function relightModels(list) {
  return inQueue(async () => {
    let done = 0, copy = '', copies = '';
    for (const m of list) {
      const e = entries.get(m.uid)?.e;
      const [dff, txd] = await Promise.all([fileBytes(m, m.dff), m.txd ? fileBytes(m, m.txd) : null]);
      const r = relitFiles(dff, txd);
      if (!e || !r) continue;
      const was = [...new Uint8Array(await crypto.subtle.digest('SHA-256', dff))].map(b => b.toString(16).padStart(2, '0')).join('');
      const files = [['dff', r.dff], ...(r.txd ? [['txd', r.txd]] : [])];
      const info = { ...(r.added.length ? { textures: [...(e.textures || []), ...r.added].slice(0, 64) } : {}), ...(r.alpha && !(e.flags & ALPHA) ? { flags: (e.flags | 0) | ALPHA } : {}) };
      const j = await call('relight', { code: m.asset, where: placeOf(m), was, ...info, files: files.map(([k, b]) => [k, b.byteLength]) }, files.map(([, b]) => b));
      if (!j.ok) throw new Error(j.error === 'gone' ? 'files' : j.error || 'erro');
      done++; copy = j.copy; copies = j.copies;
    }
    renderList();
    if (!done) return;
    $('#cmInfo').textContent = done === 1 ? t('Luz atualizada. Os arquivos de antes estão em {0}, e Ctrl+Z desfaz.', copy)
      : t('Luz atualizada em {0} modelos. Os arquivos de antes estão em {1}, e Ctrl+Z desfaz cada um.', done, copies);
    toast('Luz atualizada');
  });
}
// The version of a project's model that the catalog has, when it is another one
const inCatalogToo = (m) => modelLibrary.catalog.find(x => x.family === m.family && x.asset !== m.asset);
const objectsOf = (id) => app.project.objects.filter(o => o.model === id).length;
// A model that is a piece of a terrain of the project, or the LOD of one (ui/terrainBuilder.js)
const terrainPiece = (id) => app.project.objects.some(o => o.group?.gen?.type === 'terrain' && (o.model === id || o.lod?.model === id));
const textureUsersOf = (id) => app.project.objects.filter(o => o.model !== id && (o.materials || []).some(mt => mt.model === id)).length;

function thumbInto(img, id) {
  img.alt = '';
  app.thumbs?.request?.(id, (url) => { if (url) img.src = url; else img.classList.add('cm-nothumb'); });
}

// The terrain or the construction of Montar a model of the project belongs to: its group, or null
const builtFrom = (m) => {
  if (m.place !== 'p') return null;
  const g = app.project.objects.find(o => o.model === m.id || o.lod?.model === m.id)?.group;
  return g && m.asset in builtNames(app.project) ? g : null;
};
// Opens the window with a model of the project chosen
export function showModel(id) {
  $('#btnModels').click();
  const m = usedHere().find(x => x.id === id);
  if (!m) return;
  openUid = m.uid;
  renderList();
  $$('#cmLists [data-cm-item]').find(x => x.dataset.cmItem === m.uid)?.scrollIntoView({ block: 'nearest' });
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// The base model of a Multiplayer model must be an object of the game: not an actor, a vehicle, a pickup or an effect
const canBeBase = (def) => !['peds', 'cars'].includes(def.type) && !['Actors (Personagens)', 'Veículos', 'Pickups'].includes(objectCategory(def)) && !particleKind(def.model);
const gameDef = (id) => { const d = Number.isInteger(id) && id >= 0 ? app.gd.models.get(id) : null; return d && !/custom/i.test(d.source || '') ? d : null; };
// The base model typed or picked: empty or not a model of the game gives the default; one that cannot be a base
// is refused with a warning and `keep` stays
function checkBase(value, keep = DEFAULT_BASE_ID) {
  const id = parseInt(value, 10);
  const def = gameDef(id);
  if (!def) return DEFAULT_BASE_ID;
  if (!canBeBase(def)) { toast('Actors, veículos, pickups e partículas não podem ser o modelo base. Escolha um objeto.', 'warn', 5000); return keep; }
  return id;
}
// Quick choices for the base model, with their pictures: the SA-MP planes made for writing
function basePicks(current, onPick) {
  const box = el('div', 'cm-base-picks');
  for (const id of WRITING_IDS) {
    const b = el('button', 'cm-base-pick' + (id === current ? ' active' : ''));
    b.type = 'button'; b.dataset.id = id; b.title = t('Usar o {0} como modelo base', id);
    const img = el('img');
    thumbInto(img, id);
    b.append(img, el('span', '', String(id)));
    b.addEventListener('click', () => onPick(id));
    box.append(b);
  }
  return box;
}
// The base model before or after an id (the arrows): what cannot be a base is skipped
let gameIds = null, gameIdsFor = -1;
function nextBase(cur, dir) {
  if (!gameIds || gameIdsFor !== app.gd.models.size) {
    gameIds = [...app.gd.models.keys()].filter(id => Number.isInteger(id) && id >= 0).sort((a, b) => a - b);
    gameIdsFor = app.gd.models.size;
  }
  for (let i = dir > 0 ? gameIds.findIndex(id => id > cur) : gameIds.findLastIndex(id => id < cur); i >= 0 && i < gameIds.length; i += dir) {
    const def = gameDef(gameIds[i]);
    if (def && canBeBase(def)) return def.id;
  }
  toast(dir > 0 ? 'Não há objeto de ID maior' : 'Não há objeto de ID menor', 'warn');
  return null;
}
function stepButton(dir, onClick) {
  const b = el('button', 'btn icon small id-step');
  b.type = 'button';
  b.title = dir > 0 ? 'Modelo base de ID seguinte' : 'Modelo base de ID anterior';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = `<svg style="transform: rotate(${dir > 0 ? -90 : 90}deg);"><use href="#i-down"/></svg>`;
  b.addEventListener('click', onClick);
  return b;
}

// A change to a model of the list (its base model or its name)
function patchModel(uid, change, step = { what: 'name' }) {
  return inQueue(async () => {
    const m = byUid(uid);
    if (!m || Object.keys(change).every(k => m[k] === change[k])) return;
    const { label, ...rest } = change;
    await saveModel({ code: m.asset, where: placeOf(m), ...rest, ...(label !== undefined ? { name: label } : {}) }, {}, step);
    if (step.what === 'options') renderList();
  });
}
// What the collision made by the editor is of: in the .col and inside the .dff, where SA-MP reads it
function setSurface(uid, surface) {
  return inQueue(async () => {
    const m = byUid(uid);
    if (!m?.col) return;
    const [dff, col] = await Promise.all([fileBytes(m, m.dff), fileBytes(m, m.col)]), inside = dffCollision(dff);
    // (ok empty: the files are the editor's own, not a .col put there by hand)
    await saveModel({ code: m.asset, where: placeOf(m), surface, ok: '' }, { col: colWithSurface(col, surface), dff: inside ? dffWithCollision(dffWithoutCollision(dff), colWithSurface(inside, surface)) : null }, { what: 'options' });
    renderList();
  });
}
// A base model with this flag shows its faces from both sides (SAMP.ide gives it to the planes made for writing); the others
// hide the back of a face. A sign is one face only: its DFF follows the base (see signDff).
const bothSides = (baseId) => !!((app.gd.models.get(baseId)?.flags || 0) & 2097152);
const wantedBase = new Map();          // uid -> base model asked for and still being written
const baseOf = (m) => wantedBase.get(m.uid) ?? byUid(m.uid)?.baseId ?? m.baseId;
function setBase(uid, wanted) {
  wantedBase.set(uid, wanted);
  inQueue(async () => {
    const baseId = wantedBase.get(uid);
    const m = byUid(uid);
    if (!m || baseId === undefined || m.baseId === baseId) { wantedBase.delete(uid); return; }
    const again = m.kind === 'picture' && bothSides(m.baseId) !== bothSides(baseId);
    const dff = again ? signAgain(await fileBytes(m, m.dff), 'm' + Math.abs(m.mpId), !bothSides(baseId)) : null;
    if (wantedBase.get(uid) === baseId) wantedBase.delete(uid);
    await saveModel({ code: m.asset, where: placeOf(m), baseId }, { dff }, { what: 'base' });
  }).finally(() => { if (wantedBase.get(uid) === wanted) wantedBase.delete(uid); });
}
const tagsOf = (m) => app.project.mode !== 'sp' && m.mpId ? t('ID {0} · modelo base {1}', m.mpId, m.baseId) : t('ID {0}', m.id);
function refreshModel(uid) {
  const m = byUid(uid);
  const row = $$('#cmLists [data-cm-item]').find(x => x.dataset.cmItem === uid);
  if (!m || !row) { renderList(); return; }
  row.querySelector('.sp-mod-name').textContent = m.label;
  row.querySelector('.cm-tags').textContent = tagsOf(m);
  $$('#cmLists [data-cm-for]').find(x => x.dataset.cmFor === uid)?.refresh?.(m);
  fillTargets();
}

// The own model selected in the list (open there), when it can take a picture
function selectedModel() {
  const m = byUid(openUid);
  return m && m.txd && !broken.has(m.id) ? m : null;
}

function renderList() {
  const own = usedHere(), catalog = modelLibrary.catalog, codes = new Set(own.map(m => m.asset));
  const button = (text, data, value, cls = '', icon = '') => {
    const b = el('button', ['btn', 'small', cls].filter(Boolean).join(' '));
    b.type = 'button'; b.dataset[data] = value;
    if (icon) b.innerHTML = `<svg><use href="#i-${icon}"/></svg>`;
    b.append(text);
    return b;
  };
  const fill = (ul, list, empty) => {
    ul.replaceChildren();
    for (const m of list) {
      const open = !!openUid && byUid(openUid)?.uid === m.uid, mine = m.place === 'p';
      const li = el('li', 'cm-item' + (open ? ' active' : ''));
      li.dataset.cmItem = m.uid;
      li.setAttribute('aria-expanded', String(open));
      const pic = el('img', 'cm-thumb');
      if (!broken.has(m.id)) thumbInto(pic, m.id); else pic.classList.add('cm-nothumb');
      const info = el('div', 'cm-info');
      const n = objectsOf(m.id), k = textureUsersOf(m.id), pics = (m.textures || []).length;
      const uses = [pics ? plural(pics, 'imagem', 'imagens') : 'Sem imagens', ...(mine ? [n ? t('{0} no mapa', n) : t('Nenhum no mapa'), k ? t('{0} com a textura dele', k) : ''] : [codes.has(m.asset) ? t('Neste projeto também') : ''])];
      info.append(el('span', 'sp-mod-name', m.label), el('span', 'cm-tags', tagsOf(m)), el('span', 'cm-uses', uses.filter(Boolean).join(' · ')));
      const old = hasOldLight(m);
      if (old) {
        const mark = el('span', 'cm-oldlight', 'Luz antiga');
        mark.title = t('Feito antes da 4.7.0: no jogo ele fica quase branco de dia e aceso à noite');
        info.append(mark);
      }
      if (broken.has(m.id)) info.append(el('span', 'cm-broken', 'Os arquivos deste modelo não foram encontrados'));
      const place = button('Colocar no mapa', 'cmPlace', m.id);
      place.disabled = broken.has(m.id);
      li.append(pic, info);
      if (mine && inCatalogToo(m)) {
        const b = button('Atualizar pelo catálogo', 'cmFresh', m.uid);
        b.title = t('Os objetos deste projeto passam a usar a versão que está no catálogo');
        li.append(b);
      }
      if (mine && !catalog.some(x => x.asset === m.asset)) {
        const b = button('Salvar no catálogo', 'cmKeep', m.uid);
        b.title = t('Põe esta versão no catálogo, para usar em outros projetos');
        li.append(b);
      }
      if (old) {
        const b = button('Atualizar a luz', 'cmRelight', m.uid);
        b.title = t('O jogo passa a iluminá-lo como as peças ao lado, com o mesmo id, nome e arquivos. Os de antes ficam numa cópia, e Ctrl+Z desfaz');
        li.append(b);
      }
      li.append(place);
      if (!mine) li.append(button('Remover', 'cmDel', m.id, 'danger', 'trash'));
      const chev = el('span', 'cm-chev');
      chev.innerHTML = `<svg><use href="#i-${open ? 'up' : 'down'}"/></svg>`;
      li.append(chev);
      ul.append(li);
      if (open) ul.append(detailsOf(m));
    }
    if (!list.length) ul.append(el('li', 'ol-empty', empty));
  };
  $('#cmCountP').textContent = own.length ? `(${own.length})` : '';
  $('#cmCount').textContent = catalog.length ? `(${catalog.length})` : '';
  fill($('#cmListP'), own, 'Nenhum modelo próprio neste projeto. Ao pôr um do catálogo no mapa, ele aparece aqui.');
  fill($('#cmList'), catalog, 'Nenhum modelo importado ainda.');
  for (const m of lostInUse()) {
    const li = el('li', 'cm-item cm-gone'), info = el('div', 'cm-info');
    info.append(el('span', 'sp-mod-name', m.label), el('span', 'cm-broken', 'Modelo removido'),
      el('span', 'cm-uses', 'Os objetos dele continuam neste projeto e voltam a aparecer se a pasta dele voltar.'));
    li.append(el('span', 'cm-thumb cm-nothumb'), info);
    $('#cmListP').append(li);
  }
  const olds = oldLightHere().length;
  $('#cmLightAll').hidden = !olds;
  $('#cmLightText').textContent = olds === 1 ? t('Um modelo feito antes da 4.7.0 tem a luz antiga: no jogo ele fica quase branco de dia e aceso à noite.')
    : t('{0} modelos feitos antes da 4.7.0 têm a luz antiga: no jogo eles ficam quase brancos de dia e acesos à noite.', olds);
  fillTargets();
  lookOldLight();
}

// The objects of the project that show a model pass to the version of it the catalog has: a change of the map, with its own undo
function freshModel(m) {
  const cat = m && inCatalogToo(m), p = app.project;
  if (!cat) return;
  const res = { ids: new Map([[m.id, cat.id]]), mps: new Map(m.mpId && cat.mpId ? [[m.mpId, cat.mpId]] : []) };
  const uids = ['objects', 'pickups', 'textDraws'].flatMap(k => p[k]).filter(o => modelsOfItems([m], [o]).length).map(o => o.uid);
  p.updateItems('Atualizar modelo', uids, (o) => followModels([o], res));
  if (p.drawDist[m.id] !== undefined || p.retex.some(r => r.srcTxd === customName(m.id))) {
    p.drawDist = Object.fromEntries(Object.entries(p.drawDist).map(([k, v]) => [res.ids.get(+k) ?? k, v]));
    p.retex = followRetex(JSON.parse(JSON.stringify(p.retex)), res);
    p.touch('drawDist');
  }
  $('#cmInfo').textContent = t('Os objetos que usavam "{0}" passaram para a versão do catálogo. Para desfazer, use Ctrl+Z no mapa.', m.label);
  openUid = '';
  renderList();
}

// A model of the project goes to the catalog: in the place of the version it came from, or as another one
async function keepModel(m) {
  if (!m) return;
  const old = inCatalogToo(m);
  const over = old ? await showConfirm(t('O catálogo já tem outra versão deste modelo ("{0}"). Trocar pela deste projeto ou salvar como outro modelo?', old.label),
    { title: 'Salvar no catálogo', confirmText: 'Trocar no catálogo', cancelText: 'Salvar como outro' }) : false;
  if (over !== null) await toCatalog(m, over);
}
function toCatalog(m, over) {
  const old = inCatalogToo(m);
  return inQueue(async () => {
    const cur = byUid(m.uid);
    if (!cur) return;
    const j = await call('tocatalog', { where: placeOf(cur), code: cur.asset, over: over ? old.asset : '', step: { what: 'tocat' } });
    if (!j.ok) throw new Error(j.error === 'gone' ? 'files' : j.error || 'erro');
    $('#cmInfo').textContent = t('"{0}" está no catálogo.', cur.label);
    renderList();
  });
}

// Everything a model holds, under its line of the list: in the Multiplayer the base model and the AddSimpleModel line;
// the material indices of the model, each with the picture it shows (one can be picked for each); and its pictures at
// full size (with their transparency), each with its size, its format, the indices that show it and a button to delete it
function detailsOf(m) {
  const li = el('li', 'cm-details');
  li.dataset.cmFor = m.uid;
  const mp = app.project.mode !== 'sp';
  const ok = !broken.has(m.id);
  // the name, which can be changed at any time (the files and the ids stay as they are)
  const naming = el('label', 'cm-rename');
  const nameInp = el('input');
  nameInp.maxLength = 40; nameInp.spellcheck = false; nameInp.autocomplete = 'off'; nameInp.value = m.label;
  nameInp.addEventListener('change', () => {
    const label = nameInp.value.trim();
    const was = byUid(m.uid)?.label || m.label;
    if (!label) { nameInp.value = was; toast('O nome não pode ficar vazio', 'warn'); return; }
    // (each place has its own names: the project, and the catalog)
    const others = m.place === 'p' ? usedHere() : modelLibrary.catalog;
    if (others.some(x => x.uid !== byUid(m.uid)?.uid && x.label.toLowerCase() === label.toLowerCase())) { nameInp.value = was; toast(m.place === 'p' ? t('Já existe um modelo com o nome "{0}" neste projeto', label) : t('Já existe um modelo com o nome "{0}" no catálogo', label), 'warn', 4500); return; }
    // the folder takes the name, which may change a little (a character the files cannot have, a name that is taken)
    patchModel(m.uid, { label }).finally(() => { nameInp.value = byUid(m.uid)?.label || m.label; });
  });
  let refreshBase = null;
  li.refresh = (now) => { if (document.activeElement !== nameInp) nameInp.value = now.label; refreshBase?.(now); };
  nameInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nameInp.blur(); } });
  naming.append(el('span', '', 'Nome do modelo'), nameInp);
  li.append(naming);
  // a model made in Montar has the name of its terrain or construction, and is changed there
  const from = builtFrom(m);
  if (from) {
    const terrain = from.gen.type === 'terrain', note = el('p', 'insp-note', terrain ? t('Este modelo é do terreno "{0}", feito no Montar: o nome vem dele.', from.name) : t('Este modelo é da construção "{0}", feita no Montar: o nome vem dela.', from.name));
    const go = document.createElement('button');
    go.classList.add('btn', 'small');
    go.textContent = terrain ? t('Editar o terreno') : t('Editar a planta');
    nameInp.disabled = true;
    go.type = 'button';
    go.addEventListener('click', async () => { const { openBuilder } = await import('./builder.js'); $('#dlgModels').close(); openBuilder(terrain ? 'terrain' : 'rooms', from.id); });
    li.append(note, go);
  }
  if (mp && m.mpId) {
    const base = el('div', 'cm-base');
    const img = el('img', 'cm-thumb');
    const txt = el('div');
    const which = el('b'), line = el('code');
    txt.append(which, line);
    // the base can be changed here: typed, picked or with the arrows
    const baseNow = () => baseOf(m);
    const edit = el('div', 'cm-base-edit');
    const inp = el('input');
    inp.type = 'number'; inp.min = '0'; inp.step = '1'; inp.setAttribute('aria-label', 'Modelo base (ID)');
    inp.addEventListener('change', () => { const id = checkBase(inp.value, baseNow()); inp.value = id; setBase(m.uid, id); });
    const step = (dir) => () => { const id = nextBase(baseNow(), dir); if (id !== null) setBase(m.uid, id); };
    const stepBox = el('span', 'cm-base-step');
    stepBox.append(stepButton(-1, step(-1)), inp, stepButton(1, step(1)));
    const picks = basePicks(m.baseId, (id) => setBase(m.uid, id));
    edit.append(el('label', '', 'Trocar o modelo base'), stepBox, picks);
    txt.append(edit, el('p', 'insp-note', 'O modelo base só aparece para quem não baixa este modelo. A forma, os índices e as imagens são sempre os deste modelo.'));
    // to have the indices of a game object, the object itself is copied as an own model
    const copyBtn = el('button', ['btn', 'small'].join(' '));
    copyBtn.type = 'button'; copyBtn.dataset.cmCopyBase = m.uid;
    copyBtn.title = t('Abre a aba Arquivos do jogo com este objeto escolhido: a cópia tem a forma e todos os índices dele, e cada índice pode receber uma imagem sua');
    copyBtn.addEventListener('click', () => { copyGameModel(baseNow()); });
    txt.append(copyBtn);
    refreshBase = (now) => {
      const def = app.gd.models.get(now.baseId);
      which.textContent = t('Modelo base: {0} ({1})', now.baseId, def ? (def.name || def.model) : t('não existe no jogo'));
      line.textContent = addSimpleModelLine(now);
      copyBtn.textContent = t('Criar um modelo com a forma e os índices do {0}', now.baseId);
      inp.value = now.baseId;
      for (const b of picks.children) b.classList.toggle('active', +b.dataset.id === now.baseId);
      img.classList.remove('cm-nothumb');
      thumbInto(img, now.baseId);
    };
    refreshBase(m);
    base.append(img, txt);
    li.append(base);
  }
  if (ok) li.append(modelOptions(m, { made: entries.get(m.uid)?.e.collision || '', surface: entries.get(m.uid)?.e.surface || 0, files: () => Promise.all([fileBytes(m, m.dff), m.txd ? fileBytes(m, m.txd) : null]),
    save: (change) => patchModel(m.uid, change, { what: 'options' }), setSurface: (s) => setSurface(m.uid, s) }));
  const home = placeOf(m);                 // (the folder of its project: the shading may end with another one open)
  // (a piece of a terrain has the light the terrain gave it, and the terrain makes it again: shading it here would darken it twice)
  if (ok && m.kind !== 'picture' && terrainPiece(m.id)) li.append(el('h4', 'cm-sec', 'Luz e sombra'), el('p', 'insp-note', 'A luz e a sombra desta peça vêm do terreno, que a faz de novo a cada mudança: mude em Editar o terreno, no painel direito com a peça selecionada.'));
  else if (ok && m.kind !== 'picture') li.append(shadeSection({
    sp: !mp, name: m.label, shade: m.shade || null,
    current: () => fileBytes(m, m.dff), original: () => (m.original ? fileBytes(m, m.original) : Promise.resolve(null)),
    users: () => objectsOf(m.id),
    // the camera on the object of this model nearest to it (not selected: the color of the selection would hide the light)
    focus: () => {
      $('#dlgModels').close();
      const ed = app.editor, cam = ed.vp.camera.position, far = (o) => Math.hypot(o.x - cam.x, o.y - cam.y, o.z - cam.z);
      const near = app.project.objects.filter(o => o.model === m.id).sort((a, b) => far(a) - far(b))[0];
      if (!near) return;
      const node = ed.nodes.get(near.uid);
      if (node) ed.frameOn(() => ({ nodes: [ed.nodes.get(near.uid) || node] }));
      else ed.focusBox(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(near.x, near.y, near.z), new THREE.Vector3(6, 6, 6)));
    },
    preview: (bytes) => showDff(m.id, bytes),
    // the shaded DFF, the one of before (kept once, when the model is first shaded) and the options; shade null: back to before
    save: ({ dff, original, shade }) => {
      const run = queue.then(() => saveModel({ code: m.asset, where: home, shade }, { dff, ...(original ? { original } : {}) }, { what: shade ? 'shade' : 'unshade' }));
      queue = run.catch(() => {});
      return run;
    },
  }));
  // the material indices
  li.append(el('h4', 'cm-sec', 'Índices do modelo'),
    el('p', 'insp-note', 'Cada índice é uma parte do modelo (o materialindex do SetObjectMaterial). Escolha a imagem de cada parte.'));
  if (m.kind === 'picture') li.append(el('p', 'insp-note', mp ? 'Uma placa tem um índice só. Trocar o modelo base não muda esta lista.' : 'Uma placa tem um índice só.'));
  const slots = el('div', 'cm-slots');
  slots.append(el('p', 'insp-note', ok ? 'Lendo o modelo' : 'Os arquivos deste modelo não foram encontrados'));
  li.append(slots);
  // the pictures
  const texs = m.textures || [];
  li.append(el('h4', 'cm-sec', t('Imagens do modelo ({0})', texs.length)));
  const grid = el('div', 'cm-pics');
  const figs = new Map();
  for (const tex of texs) {
    const fig = el('figure');
    const box = el('div', 'cm-pic');
    const img = el('img');
    img.alt = tex;
    box.append(img);
    if (ok && m.txd) {
      const del = el('button', 'btn icon small cm-pic-del');
      del.type = 'button'; del.dataset.cmDeltex = tex; del.dataset.cmUid = m.uid;
      del.title = 'Apagar esta imagem do modelo'; del.setAttribute('aria-label', del.title);
      del.innerHTML = '<svg><use href="#i-trash"/></svg>';
      box.append(del);
    }
    const cap = el('figcaption');
    const nm = el('b', '', tex), meta = el('span', 'cm-pic-meta'), used = el('span', 'cm-pic-used');
    cap.append(nm, meta, used);
    cap.title = tex;
    fig.append(box, cap);
    grid.append(fig);
    figs.set(tex.toLowerCase(), { meta, used });
    if (ok) bigTexture(m, tex).then((url) => { if (url) img.src = url; });
  }
  if (texs.length) li.append(grid);
  else li.append(el('p', 'insp-note', 'Este modelo não tem imagens próprias.'));
  if (!ok) return li;
  infoOf(m).then(({ mats, texs: sizes }) => {
    // the indices, each with a list of the model's pictures
    slots.replaceChildren();
    if (!mats) slots.append(el('p', 'insp-note', 'Não consegui ler os índices deste modelo.'));
    else if (!mats.length) slots.append(el('p', 'insp-note', 'Este modelo não tem materiais.'));
    (mats || []).forEach((mt, i) => {
      const row = el('label', 'cm-slot');
      const num = el('span', 'cm-slot-n', String(i));
      const sw = el('span', 'cm-slot-pic');
      const c = mt.color || [255, 255, 255, 255];
      sw.style.backgroundColor = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
      const img = el('img');
      img.alt = '';
      sw.append(img);
      const sel = el('select');
      sel.dataset.cmSlot = i; sel.dataset.cmUid = m.uid;
      sel.append(new Option('Sem imagem (só a cor)', ''));
      for (const tex of texs) sel.append(new Option(tex, tex));
      const cur = mt.texture, match = texs.find(x => x.toLowerCase() === cur.toLowerCase());
      if (cur && !match) sel.append(new Option(t('{0} (não está no TXD do modelo)', cur), cur));
      sel.value = match || cur;
      if (match) bigTexture(m, match).then((url) => { if (url) img.src = url; });
      row.append(num, sw, sel);
      slots.append(row);
    });
    // the size and format of each picture as the TXD keeps it (the picture above may be a smaller copy) and the indices
    // that show it
    for (const [low, f] of figs) {
      const s = sizes.get(low);
      f.meta.textContent = s ? `${s.width} × ${s.height} · ${s.format}` : '';
      const at = (mats || []).map((mt, i) => mt.texture.toLowerCase() === low ? i : -1).filter(i => i >= 0);
      f.used.textContent = !mats ? '' : at.length > 1 ? t('Índices {0}', at.join(', ')) : at.length ? t('Índice {0}', at[0]) : 'Em nenhum índice (só como textura)';
      f.used.classList.toggle('cm-pic-free', !at.length);
    }
  });
  return li;
}

// The models a picture can go into (the ones with a TXD)
function fillTargets() {
  const sel = $('#cmImgTarget');
  if (!sel) return;
  const keep = sel.value;
  const mp = app.project.mode !== 'sp';
  sel.replaceChildren(new Option('Um modelo novo (placa com a imagem)', ''));
  for (const [title, list] of [['Modelos deste projeto', usedHere()], ['Catálogo', modelLibrary.catalog]]) {
    const box = el('optgroup');
    box.label = t(title);
    for (const m of list) if (m.txd && !broken.has(m.id)) box.append(new Option(`${m.label} · ${mp && m.mpId ? m.mpId : m.id}`, m.uid));
    if (box.children.length) sel.append(box);
  }
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : '';
  syncTarget();
}
function syncTarget() {
  const into = tab === 'image' && !!$('#cmImgTarget')?.value;
  $$('#cmForm [data-cm-new]').forEach(el => { el.hidden = into || (el.dataset.cm ? !el.dataset.cm.split(' ').includes(tab) : false); });
  const name = $('#cmName')?.closest('label');
  if (name?.firstChild?.nodeType === 3) name.firstChild.textContent = into ? 'Nome da textura' : 'Nome';
  const btn = $('#cmAdd');
  if (btn) btn.lastChild.textContent = tab === 'image' ? (into ? 'Pôr a imagem no modelo' : 'Importar imagem') : 'Importar modelo';
  $$('#cmForm [data-cm-into]').forEach(x => { x.hidden = !into; });
  if (into) fillSlotsOf(byUid($('#cmImgTarget').value));
}

// The material indices of the model a picture goes into: the picture can take the place of what one of them shows
let slotsFor = '';
function fillSlotsOf(m) {
  const sel = $('#cmImgSlot');
  if (!sel || !m) return;
  const key = sig(m);
  if (slotsFor === key) return;
  slotsFor = key;
  sel.replaceChildren(new Option('Em nenhum (só como textura)', ''));
  infoOf(m).then(({ mats }) => {
    if (slotsFor !== key) return;
    (mats || []).forEach((mt, i) => sel.append(new Option(mt.texture ? t('Índice {0} (no lugar de {1})', i, mt.texture) : t('Índice {0} (sem imagem)', i), String(i))));
  });
}

// ------------------------------------------------------------------------------------------------ the dialog's tabs

let tab = 'game';
function setTab(name) {
  tab = name;
  $$('[data-cmtab]').forEach(b => b.classList.toggle('active', b.dataset.cmtab === name));
  $$('#cmForm [data-cm]').forEach(el => { el.hidden = !el.dataset.cm.split(' ').includes(name); });
  // pictures keep every pixel by default; the textures of a 3D model are compressed (smaller files)
  const fmt = $('#cmTexFmt');
  if (fmt && !fmt.dataset.touched) fmt.value = name === 'image' ? '8888' : 'dxt';
  // the previews take their place only when there is something to show in them
  syncColl();
  $('#cmPreviewBox').hidden = name !== 'mesh' || !meshMain();
  $('#cmImgPrev').closest('.cm-img-prev').hidden = name !== 'image' || !$('#cmImage').files[0];
  syncTarget();
  if (name !== 'mesh') previewStop(); else if (pv?.has) previewLoop();
}
// The collision of the game's own object, only when one was picked (a tree stays with the trunk only, as in the game)
function syncColl() {
  const sel = $('#cmColl'), own = sel.options[0], has = tab === 'game' && !!gamePick && !$('#cmDff').files[0];
  if (!has && sel.value === 'game') sel.value = 'mesh';
  else if (has && own.hidden) sel.value = 'game';
  own.hidden = own.disabled = !has;
}
const meshMain = () => [...$('#cmMesh').files].find(f => /\.(obj|gltf|glb|fbx)$/i.test(f.name));

const WARN = { mtl: 'O arquivo .mtl não veio junto: o modelo fica sem as cores e as texturas.' };
const warnText = (w) => WARN[w] || (w.startsWith('image:') ? t('A imagem {0} não veio junto.', w.slice(6)) : w.startsWith('buffer:') ? t('O arquivo {0} não veio junto.', w.slice(7)) : '');
const texMax = () => { const v = $('#cmTexMax').value; return v === 'image' ? 'image' : (+v || 512); };

// ------------------------------------------------------------------------------------------------ models of the installed game

let gamePick = 0;
function renderGameList() {
  const box = $('#cmGameList');
  if (!box) return;
  const q = $('#cmGameSearch').value.trim().toLowerCase();
  box.replaceChildren();
  if (!q) { box.innerHTML = '<p class="insp-note">Digite o nome ou o ID de um objeto do jogo.</p>'; return; }
  const out = [];
  for (const d of app.gd.models.values()) {
    if (d.source === 'samsp-custom' || ['cars', 'peds', 'hier', 'weap'].includes(d.type) || !app.gd.entries.has(d.model + '.dff')) continue;
    const id = String(d.id), mdl = d.model.toLowerCase();
    const rank = id === q || mdl === q ? 0 : id.startsWith(q) || mdl.startsWith(q) ? 1 : mdl.includes(q) || String(d.name || '').toLowerCase().includes(q) ? 2 : -1;
    if (rank >= 0) out.push([rank, d]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
  for (const [, d] of out.slice(0, 48)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-game' + (d.id === gamePick ? ' active' : '');
    b.dataset.cmGame = d.id;
    b.title = `${d.model}.dff · ${d.txd}.txd`;
    const img = document.createElement('img');
    thumbInto(img, d.id);
    const s = document.createElement('span');
    s.textContent = d.model;
    const i = document.createElement('small');
    i.textContent = d.id;
    b.append(img, s, i);
    box.append(b);
  }
  if (!out.length) box.innerHTML = '<p class="insp-note">Nenhum objeto do jogo com esse nome ou ID.</p>';
  else if (out.length > 48) box.insertAdjacentHTML('beforeend', `<p class="insp-note">${esc(t('Mais {0} resultados: refine a busca.', out.length - 48))}</p>`);
}
function pickGame(id) {
  gamePick = id;
  syncColl();
  const d = app.gd.models.get(id);
  $$('#cmGameList .cm-game').forEach(b => b.classList.toggle('active', +b.dataset.cmGame === id));
  $('#cmGamePicked').textContent = d ? t('Escolhido: {0} ({1}), com as texturas de {2}.txd. Os arquivos escolhidos abaixo têm preferência.', d.model, d.id, d.txd) : '';
  if (d && !$('#cmName').value.trim()) $('#cmName').value = d.model.slice(0, 40);
}

// The form ready to copy a game object as an own model
function copyGameModel(id) {
  if (!gameDef(id)) return;
  setTab('game');
  $('#cmGameSearch').value = String(id);
  renderGameList();
  pickGame(id);
  $('#cmGamePicked').scrollIntoView({ block: 'center' });
}

// ------------------------------------------------------------------------------------------------ preview of a 3D model

let pv = null;                          // { renderer, scene, camera, group, yaw, pitch, dist, center, raf, has }
function previewView() {
  if (pv) return pv;
  const canvas = $('#cmPreview');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x50555c, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, -4, 6);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10000);
  camera.up.set(0, 0, 1);
  const group = new THREE.Group();
  scene.add(group);
  pv = { renderer, scene, camera, group, yaw: 0.7, pitch: 0.35, dist: 5, center: new THREE.Vector3(), raf: 0, has: false, drag: null };
  canvas.onpointerdown = (e) => { pv.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => {
    if (!pv?.drag) return;
    pv.yaw -= (e.clientX - pv.drag.x) * 0.01;
    pv.pitch = Math.max(-1.4, Math.min(1.4, pv.pitch + (e.clientY - pv.drag.y) * 0.01));
    pv.drag = { x: e.clientX, y: e.clientY };
  };
  canvas.onpointerup = () => { if (pv) pv.drag = null; };
  canvas.onwheel = (e) => { e.preventDefault(); if (pv) pv.dist *= e.deltaY > 0 ? 1.12 : 0.9; };
  return pv;
}
function previewClear() {
  if (!pv) return;
  for (const o of [...pv.group.children]) {
    pv.group.remove(o);
    o.geometry?.dispose();
    for (const mt of [].concat(o.material || [])) { mt.map?.dispose(); mt.dispose(); }
  }
  pv.has = false;
}
function previewLoop() {
  if (!pv || pv.raf) return;
  const step = () => {
    pv.raf = 0;
    const box = $('#cmPreviewBox');
    if (!pv.has || !$('#dlgModels').open || !box || box.hidden) return;
    const c = pv.renderer.domElement, w = c.clientWidth || 300, h = c.clientHeight || 200;
    if (c.width !== Math.round(w * pv.renderer.getPixelRatio())) { pv.renderer.setSize(w, h, false); pv.camera.aspect = w / h; pv.camera.updateProjectionMatrix(); }
    if (!pv.drag) pv.yaw += 0.006;
    const cp = Math.cos(pv.pitch);
    pv.camera.position.set(pv.center.x + Math.cos(pv.yaw) * cp * pv.dist, pv.center.y + Math.sin(pv.yaw) * cp * pv.dist, pv.center.z + Math.sin(pv.pitch) * pv.dist);
    pv.camera.lookAt(pv.center);
    pv.renderer.render(pv.scene, pv.camera);
    pv.raf = requestAnimationFrame(step);
  };
  pv.raf = requestAnimationFrame(step);
}
function previewStop() { if (pv?.raf) { cancelAnimationFrame(pv.raf); pv.raf = 0; } }
function previewClose() {
  previewStop();
  clearTimeout(previewTimer); previewSeq++;             // (a model still being read does not open it again)
  if (!pv) return;
  previewClear();
  pv.renderer.dispose();
  pv = null;
  const box = $('#cmPreviewBox');
  if (box) box.hidden = true;
}
// Shows the result of modelFiles: the model as it will be in the game (base on the ground, the axis and scale chosen)
function previewShow(res) {
  previewView();
  previewClear();
  const { mesh, materials, pictures } = res;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  if (mesh.uvs?.length) geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  const byMat = materials.map(() => []);
  for (const [a, b, c, mi] of mesh.tris) (byMat[mi] || byMat[0]).push(a, b, c);
  const index = [];
  byMat.forEach((l, i) => { if (l.length) { geo.addGroup(index.length, l.length, i); index.push(...l); } });
  geo.setIndex(index);
  const pics = new Map(pictures.map(p => [p.name, p]));
  const mats = materials.map((mt) => {
    const p = pics.get(mt.texture);
    let map = null, alpha = false;
    if (p) {
      map = new THREE.DataTexture(p.rgba, p.width, p.height, THREE.RGBAFormat);
      map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.needsUpdate = true;
      for (let i = 3; i < p.rgba.length && !alpha; i += 4) alpha = p.rgba[i] < 250;
    }
    const c = mt.color || [255, 255, 255, 255];
    return new THREE.MeshLambertMaterial({ map, color: new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255).convertSRGBToLinear(), side: THREE.DoubleSide, transparent: alpha || c[3] < 255, alphaTest: alpha ? 0.05 : 0, opacity: c[3] / 255 });
  });
  pv.group.add(new THREE.Mesh(geo, mats));
  geo.computeBoundingSphere();
  const s = geo.boundingSphere;
  pv.center.copy(s.center);
  pv.dist = Math.max(0.5, s.radius * 2.8);
  pv.has = true;
  previewLoop();
}

let previewSeq = 0, previewTimer = 0;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    const list = [...$('#cmMesh').files];
    const main = list.find(f => /\.(obj|gltf|glb|fbx)$/i.test(f.name));
    const box = $('#cmPreviewBox'), info = $('#cmPrevInfo');
    if (!main) { box.hidden = true; previewClear(); return; }
    const seq = ++previewSeq;
    box.hidden = false;
    info.textContent = t('Lendo {0}', main.name);
    try {
      const res = await modelFiles(main, list, { name: 'preview', up: $('#cmUp').value, scale: +$('#cmScale').value || 1, collision: 'none', maxTex: 256, format: 'dxt' });
      if (seq !== previewSeq) return;
      previewShow(res);
      const s = res.mesh.positions; let mx = [Infinity, Infinity, Infinity], Mx = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < s.length; i++) { const k = i % 3; if (s[i] < mx[k]) mx[k] = s[i]; if (s[i] > Mx[k]) Mx[k] = s[i]; }
      info.textContent = t('{0} vértices, {1} triângulos, {2}. Tamanho: {3} × {4} × {5} m. Arraste para girar.', res.stats.verts, res.stats.tris, plural(res.stats.textures, 'textura', 'texturas'),
        (Mx[0] - mx[0]).toFixed(2), (Mx[1] - mx[1]).toFixed(2), (Mx[2] - mx[2]).toFixed(2));
    } catch (err) {
      if (seq !== previewSeq) return;
      previewClear();
      info.textContent = errorText(String(err.message || err));
    }
  }, 250);
}

function showPicture() {
  const f = $('#cmImage').files[0], img = $('#cmImgPrev');
  if (img.src) URL.revokeObjectURL(img.src);
  img.removeAttribute('src');
  img.closest('.cm-img-prev').hidden = !f;
  if (!f) return;
  img.onload = () => { $('#cmImgSize').textContent = t('{0} × {1} px', img.naturalWidth, img.naturalHeight); };
  img.src = URL.createObjectURL(f);
}

// The quick choices of the base, made each time the window opens so that the pictures drawn since then show
function fillBasePicks() {
  $('#cmBasePicks')?.replaceChildren(...basePicks(+$('#cmBase').value, (id) => { $('#cmBase').value = id; showBase(); }).children);
}

function showBase() {
  const id = parseInt($('#cmBase').value, 10) || 0;
  const img = $('#cmBaseThumb'), name = $('#cmBaseName');
  if (!img) return;
  const def = gameDef(id);
  if (!def) img.removeAttribute('src');
  img.classList.remove('cm-nothumb');
  $$('#cmBasePicks .cm-base-pick').forEach(b => b.classList.toggle('active', +b.dataset.id === id));
  name.textContent = !def ? t('O ID {0} não existe no jogo', id) : canBeBase(def) ? (def.name || def.model) : t('{0}: não pode ser o modelo base', def.name || def.model);
  if (def) thumbInto(img, id); else img.classList.add('cm-nothumb');
}

const ERRORS = {
  empty: 'O arquivo não tem triângulos para montar o modelo.', verts: 'O modelo passa de 65 mil vértices; simplifique antes de importar.',
  format: 'Formato de arquivo que o editor não lê.', 'fbx-ascii': 'Esse FBX está em texto; exporte em binário.', 'fbx-prop': 'Não consegui ler esse FBX.',
  size: 'A imagem precisa de largura e altura válidas.', read: 'Não consegui ler os arquivos desse modelo do jogo.', txd: 'O .txd desse modelo não pôde ser lido.',
  dff: 'O .dff desse modelo não pôde ser lido.', files: 'Os arquivos deste modelo não foram encontrados',
  busy: 'Um arquivo deste modelo está aberto em outro programa. Feche-o e tente de novo.',
  changed: 'Um arquivo deste modelo mudou enquanto a luz era atualizada. Tente de novo.',
};
const errorText = (code) => ERRORS[code] ? ERRORS[code] : t('Não deu certo: {0}', code);

// ------------------------------------------------------------------------------------------------ removing

async function removeModel(m) {
  const mp = app.project.mode !== 'sp';
  // the projects do not lose the model: they have their own copies. The files in exported\\models go with a model that the open
  // project does not use, if the user says so
  const places = mp && !app.project.usedModels().some(x => x.asset === m.asset)
    ? await fetch('/api/models/places', { method: 'POST', body: JSON.stringify({ name: mpFileName(m) }) }).then(r => r.json()).catch(() => ({})) : {};
  const notes = [t('A pasta dele vai para a Lixeira do Windows.'), t('Os projetos e conjuntos que usam este modelo têm a própria cópia e não mudam.'), t('Para desfazer, use Ctrl+Z nesta janela.')];
  const extra = places.exported ? `<label class="check cm-del-check" title="${esc(places.exportedPath || '')}"><input type="checkbox" id="cmDelExported"> ${esc('Apagar também os arquivos dele da pasta exported\\models')}</label>` : '';
  if (!await showConfirm(esc(t('Remover o modelo "{0}" do catálogo?', m.label)) + notes.map(n => `<br><small>${esc(n)}</small>`).join('') + extra, { confirmText: 'Remover', danger: true, html: true })) return;
  await leaveCatalog(m, !!$('#cmDelExported')?.checked);
}
function leaveCatalog(m, exported = false) {
  return inQueue(async () => {
    if (openUid === m.uid) openUid = '';
    await trashModel(null, m.asset, { what: 'remove' });
    if (exported) {
      fetch('/api/models/remove', { method: 'POST', body: JSON.stringify({ name: mpFileName(m) }) })
        .then(r => r.json()).then(j => { if (j.ok && j.exported) toast(t('Arquivos de {0} apagados de exported\\models', mpFileName(m))); }).catch(() => {});
    }
    renderList();
  });
}

// ------------------------------------------------------------------------------------------------ undo and redo

// The changes made here are kept by the server (see lib_undo in serve.py), which puts the folder of the model back as it was. They
// have their own buttons and, while this window is open, their own Ctrl+Z and Ctrl+Y: the ones of the map are another history.
const STEPS = {
  new: (n) => t('Importar "{0}"', n), tocat: (n) => t('Salvar "{0}" no catálogo', n), remove: (n) => t('Remover "{0}"', n), name: (n) => t('Renomear "{0}"', n), base: (n) => t('Modelo base de "{0}"', n), options: (n) => t('Opções de "{0}"', n),
  light: (n) => t('Atualizar a luz de "{0}"', n), shade: (n) => t('Sombrear "{0}"', n), unshade: (n) => t('Voltar "{0}" ao original', n), slot: (n, d) => t('Índice {0} de "{1}"', d, n), picture: (n, d) => t('Pôr a imagem {0} em "{1}"', d, n), delpic: (n, d) => t('Apagar a imagem {0} de "{1}"', d, n),
};
const stepText = (s) => (STEPS[s.what] ? STEPS[s.what](s.name, s.detail) : s.name);
let history = {};
function showHistory(h) {
  if (h) history = h;
  const undo = $('#cmUndo'), redo = $('#cmRedo'), u = history.undo, r = history.redo;
  undo.disabled = !u; redo.disabled = !r;
  undo.title = u ? t('Desfazer: {0}{1} (Ctrl+Z)', stepText(u), '') : 'Nada para desfazer';
  redo.title = r ? t('Refazer: {0}{1} (Ctrl+Y)', stepText(r), '') : 'Nada para refazer';
}

// quiet: for the AI, which gets what stopped it in place of a question
function undoModel(redo, show = false, quiet = false) {
  if ($('#cmAdd').disabled) return null;                   // a model is being imported
  return inQueue(async () => {
    const ask = (force) => call('undo', { redo, force });
    let j = await ask(false);
    if (j.error === 'changed') {
      if (quiet) throw new Error(t('A pasta deste modelo foi mudada à mão depois deste passo, e o que foi mudado nela sai do modelo.'));
      const s = redo ? history.redo : history.undo;
      const text = esc(redo ? t('Refazer: {0}?', stepText(s)) : t('Desfazer: {0}?', stepText(s)))
        + `<br><small>${esc(t('A pasta deste modelo foi mudada à mão depois deste passo, e o que foi mudado nela sai do modelo.'))}</small>`
        + `<br><small>${esc(redo ? t('Para voltar ao que está agora, use Ctrl+Z em seguida.') : t('Para voltar ao que está agora, use Ctrl+Y em seguida.'))}</small>`;
      if (!await showConfirm(text, { confirmText: redo ? 'Refazer' : 'Desfazer', html: true })) return;
      j = await ask(true);
    }
    if (j.error === 'none') return;
    if (!j.ok) throw new Error(j.error || 'erro');
    const { codes, items } = j.step, uid = (j.step.catalog ? 'c:' : 'p:') + codes[1];
    if (items) movePicture(items, idOf.get(codes[1]), !redo);
    if (!['name', 'base'].includes(j.step.what)) renderList();               // (the index of a sign is not among what takeState compares)
    const text = redo ? t('Refeito: {0}', stepText(j.step)) : t('Desfeito: {0}', stepText(j.step));
    $('#cmInfo').textContent = text;
    toast(text);
    if (show) $$('#cmLists [data-cm-item]').find(x => x.dataset.cmItem === uid)?.scrollIntoView({ block: 'nearest' });
  });
}

// Ctrl+Z and Ctrl+Y of the window of the models. A field being written keeps its own
function historyKeys(e) {
  if (!$('#dlgModels').open || !e.key || $$('dialog[open]').length > 1) return;
  const redo = keyIs('redo', e);                  // the same keys as on the map (Shortcuts window)
  if (!redo && !keyIs('undo', e)) return;
  const inp = e.target.closest?.('input');
  if (inp && !['file', 'checkbox'].includes(inp.type) && (inp.closest('#cmLists') ? inp.dataset.typing : inp.value !== inp.defaultValue)) return;
  e.preventDefault();
  undoModel(redo, true);
}

// ------------------------------------------------------------------------------------------------ importing

async function importModel(form) {
  const mp = app.project.mode !== 'sp';
  const info = $('#cmInfo');
  // a picture into a model that exists: its TXD gets one more texture (the ones there stay as they were)
  let into = tab === 'image' ? byUid($('#cmImgTarget').value) : null;
  // with a model selected in the list and "a new model" in the field, the picture can still go into that model
  if (tab === 'image' && !into && $('#cmImage').files[0]) {
    const sel = selectedModel();
    if (sel) {
      const answer = await showConfirm(t('O modelo "{0}" está selecionado. Pôr a imagem nele ou criar um modelo novo com ela?', sel.label),
        { title: 'Importar imagem', confirmText: 'Pôr no modelo selecionado', cancelText: 'Criar um modelo novo' });
      if (answer === null) return;
      if (answer) {
        into = sel;
        $('#cmImgTarget').value = sel.uid;
        syncTarget();
        // a sign made from a picture shows the new one in its place (index 0)
        if (sel.kind === 'picture') {
          await infoOf(sel).catch(() => null);
          const slotSel = $('#cmImgSlot');
          if (![...slotSel.options].some(o => o.value === '0')) slotSel.append(new Option(t('Índice {0} (sem imagem)', 0), '0'));
          slotSel.value = '0';
        }
      }
    }
  }
  if (into) {
    const file = $('#cmImage').files[0];
    if (!file) { toast('Escolha a imagem', 'warn'); return; }
    info.textContent = t('Convertendo {0}', file.name);
    const slot = $('#cmImgSlot').value;
    const { picture, stats, bytes } = await putPicture(into, file, { maxTex: texMax(), name: $('#cmName').value.trim(), format: $('#cmTexFmt').value, slot });
    form.reset(); resetFields();
    renderList();
    info.textContent = t('Imagem {0} × {1} px posta em "{2}" como {3}. TXD de {4}.', stats.width, stats.height, into.label, picture.name, kb(bytes.length))
      + ' ' + (slot !== '' ? t('Ela fica no índice {0}.', slot) : t('Clique no modelo, na lista, para escolher em que índice ela aparece.'));
    toast('Imagem posta no modelo');
    return;
  }
  const common = { drawDist: parseFloat($('#cmDist').value) || 300, baseId: checkBase($('#cmBase').value), world: Math.max(-1, Number.isInteger(+$('#cmWorld').value.trim()) && $('#cmWorld').value.trim() ? +$('#cmWorld').value : -1) };
  const fname = 'model';
  let data, files, done = '';
  if (tab === 'game') {
    const dff = $('#cmDff').files[0], txd = $('#cmTxd').files[0], col = $('#cmCol').files[0];
    if (dff) {
      if (mp && !txd) { toast('No Multiplayer o modelo precisa do .txd dele', 'warn'); return; }
      const txdBytes = txd ? await txd.arrayBuffer() : null;
      let textures = [];
      try { if (txdBytes) textures = txdTextureNames(new Uint8Array(txdBytes)).slice(0, 64); } catch { /* a TXD the editor does not read: no list of its textures */ }
      data = { ...common, name: ($('#cmName').value || dff.name.replace(/\.dff$/i, '')).trim(), textures, collision: col ? '' : $('#cmColl').value };
      files = { dff: new Uint8Array(await dff.arrayBuffer()), txd: txdBytes && new Uint8Array(txdBytes), col: col ? new Uint8Array(await col.arrayBuffer()) : null };
    } else if (gamePick) {
      const d = app.gd.models.get(gamePick);
      info.textContent = t('Lendo {0}', d ? d.model : gamePick);
      const res = await gameModelFiles(app.gd, gamePick, { collision: $('#cmColl').value, name: fname });
      data = { ...common, flags: (res.def.flags | 0) & KNOWN_FLAGS, ...(res.def.type === 'tobj' && hasHours(res.def) ? { timeOn: res.def.timeOn, timeOff: res.def.timeOff } : {}), name: ($('#cmName').value || res.def.model).trim(), textures: res.textures.slice(0, 64), collision: res.made };
      files = { dff: res.dff, txd: res.txd, col: res.col };
      done = t('Copiado de {0} ({1}): {2}.', res.def.model, res.def.id, plural(res.textures.length, 'textura', 'texturas'));
    } else { toast('Escolha um objeto do jogo na lista ou o arquivo .dff do modelo', 'warn'); return; }
  } else {
    const list = [...(tab === 'image' ? $('#cmImage').files : $('#cmMesh').files)];
    const main = tab === 'image' ? list[0] : list.find(f => /\.(obj|gltf|glb|fbx)$/i.test(f.name));
    if (!main) { toast(tab === 'image' ? 'Escolha a imagem' : 'Escolha o arquivo do modelo (.obj, .gltf, .glb ou .fbx)', 'warn'); return; }
    info.textContent = t('Convertendo {0}', main.name);
    const format = $('#cmTexFmt').value;
    const res = tab === 'image'
      ? await pictureFiles(main, main.name, { name: fname, width: +$('#cmSignW').value || 2, maxTex: texMax(), format, bothWays: !bothSides(common.baseId) })
      : await modelFiles(main, list, { name: fname, up: $('#cmUp').value, scale: +$('#cmScale').value || 1, collision: $('#cmColl').value, maxTex: texMax(), format });
    data = { ...common, name: ($('#cmName').value || main.name.replace(/\.[^.]+$/, '')).trim(), kind: tab === 'image' ? 'picture' : 'model', textures: res.textures, collision: tab === 'image' ? 'mesh' : $('#cmColl').value };
    files = { dff: res.dff, txd: res.txd, col: res.col };
    const warns = [...new Set(res.warnings)].map(warnText).filter(Boolean);
    done = (tab === 'image' ? t('Imagem {0} × {1} px (o arquivo tem {2} × {3}).', res.stats.width, res.stats.height, res.stats.srcW, res.stats.srcH)
      : t('{0} vértices, {1} triângulos, {2}.', res.stats.verts, res.stats.tris, plural(res.stats.textures, 'textura', 'texturas')))
      + (res.txd ? ' ' + t('TXD de {0}.', kb(res.txd.length)) : '') + (warns.length ? ' ' + warns.join(' ') : '');
  }
  data.id = modelLibrary.freeId(new Set([...idOf.values(), ...app.project.customModels.map(m => m.id)]));
  if (!data.id) { toast('Não há mais ids livres para modelos', 'error'); return; }
  if (data.flags === undefined) data.flags = suggestFlags(files.dff, files.txd);          // (a texture with see-through parts asks for transparency)
  await saveModel(data, files, { what: 'new' });
  form.reset(); resetFields();
  renderList();
  info.textContent = done;
  toast(tab === 'image' ? 'Imagem importada' : 'Modelo importado');
}

// A picture goes into the TXD of a model that exists; slot: the material index that shows it ('': none)
async function putPicture(into, file, { maxTex = 512, name = '', format = 'dxt', slot = '' } = {}) {
  const old = await fileBytes(into, into.txd);
  let inTxd;
  try { inTxd = txdTextureNames(old); } catch { throw new Error('txd'); }
  const taken = new Set([...inTxd, ...(into.textures || [])]);
  const { picture, stats } = await pictureTexture(file, file.name, { maxTex, name, taken });
  const bytes = txdAppend(old, [picture], { format });
  const dff = slot !== '' ? dffRetexture(await fileBytes(into, into.dff), { [slot]: picture.name }) : null;
  const textures = [...new Set([...(into.textures?.length ? into.textures : inTxd), picture.name])].slice(0, 64);
  await saveModelFiles(into, { txd: bytes, dff, textures }, { what: 'picture', detail: picture.name });
  return { picture, stats, bytes };
}

// Files of the game as a model keeps them: a TXD (maybe empty), a collision (kind: 'mesh' | 'box' | 'none', when it brings none) and the same one inside the DFF, where SA-MP reads it
function wholeFiles({ dff, txd = null, col = null }, kind = 'mesh') {
  if (!startsWith(dff, 0x10, 0x2B)) throw new Error('dff');
  if (txd && !startsWith(txd, 0x16)) throw new Error('txd');
  let shape;
  try { shape = dffShape(dff); } catch { throw new Error('dff'); }
  if (!shape.tris.length) throw new Error('empty');
  let names = [];
  try { names = txd ? txdTextureNames(txd).slice(0, 64) : []; } catch { throw new Error('txd'); }
  if (col && !listColBlocks(col.slice().buffer).length) throw new Error('col');
  let inside = dffCollision(dff);
  const mine = col || (kind === 'none' ? null : inside || (shape.tris.length ? collisionFor('model', shape, kind) : null));
  if (col && inside) { dff = dffWithoutCollision(dff); inside = null; }
  if (mine && !inside) { const c = colInside(mine, shape); if (c) dff = dffWithCollision(dff, c); }
  return { files: { dff, txd: txd || buildTxd([]), col: mine }, textures: names, own: !!col, stats: { verts: shape.positions.length / 3, tris: shape.tris.length } };
}

// The own models without the window, for the AI (js/ai/library.js). m: a model of project() or catalog(). Each change is one step of the undo of the window; what goes
// wrong comes as a notice of the editor, except in putPicture and shade, which throw
export const modelsNow = {
  project: usedHere, catalog: () => modelLibrary.catalog, broken: (m) => broken.has(m.id), uses: (m) => ({ objects: objectsOf(m.id), textures: textureUsersOf(m.id) }), newer: inCatalogToo, info: infoOf,
  terrain: (m) => terrainPiece(m.id), oldLight: hasOldLight, relight: relightModels, files: (m) => Promise.all([fileBytes(m, m.dff), m.txd ? fileBytes(m, m.txd) : null]),
  change: (m, set) => patchModel(m.uid, set, { what: set.label !== undefined ? 'name' : 'options' }), surface: (m, v) => setSurface(m.uid, v), surfaceOf: (m) => { const e = entries.get(m.uid)?.e; return ['mesh', 'box'].includes(e?.collision) ? e.surface || 0 : null; },
  async base(m, id) { setBase(m.uid, id); await queue; }, slot: (m, index, tex) => setSlot(m.uid, index, tex),
  putPicture: (m, file, opts) => queued(() => putPicture(byUid(m.uid), file, opts)),
  async takePicture(m, tex) { const { mats } = await infoOf(m); return takePicture(m.uid, tex, (mats || []).map((mt, i) => (mt.texture.toLowerCase() === tex.toLowerCase() ? i : -1)).filter(i => i >= 0)); },
  // the files of a change are taken once they are still: what comes next finds the model as it is now
  async settled() { for (let i = 0; i < 25 && [...entries.values()].some(x => !x.e.quiet); i++) { await new Promise(done => setTimeout(done, 150)); await lookAtModels(); } },
  toCatalog, fromCatalog: freshModel, leaveCatalog, undo: (redo) => undoModel(redo, false, true), wholeFiles,
  // a new model in the catalog
  async add(data, files) { const id = modelLibrary.freeId(new Set([...idOf.values(), ...app.project.customModels.map(m => m.id)])); return id ? byUid('c:' + await saveModel({ ...data, id }, files, { what: 'new' })) : null; },
  // the light and shadow painted on it (options null: back to before)
  shade: (m, options) => queued(async () => {
    const cur = byUid(m.uid), was = cur.shade ? await fileBytes(cur, cur.original) : null, src = was || await fileBytes(cur, cur.dff), where = placeOf(cur);
    if (!options) return was && saveModel({ code: cur.asset, where, shade: null }, { dff: was }, { what: 'unshade' });
    const r = await shadeDff(src, options, { split: !!options.split }).promise;
    return saveModel({ code: cur.asset, where, shade: options }, { dff: r.dff, ...(was ? {} : { original: src }) }, { what: 'shade' });
  }),
};

function resetFields() {
  $('#cmDist').value = 300; $('#cmBase').value = DEFAULT_BASE_ID; $('#cmWorld').value = -1; $('#cmScale').value = 1; $('#cmSignW').value = 2;
  delete $('#cmTexFmt').dataset.touched;
  gamePick = 0;
  syncColl();
  $('#cmGamePicked').textContent = '';
  $$('#cmGameList .cm-game.active').forEach(b => b.classList.remove('active'));
  showPicture();
  showBase();
  setTab(tab);
  $('#cmPreviewBox').hidden = true;
  previewClear();
}

export function initCustomModels() {
  const dlg = $('#dlgModels');
  $('#btnModels').onclick = () => {
    openUid = '';                                          // no model stays selected from the last time
    renderList(); setTab(tab); fillBasePicks(); showBase(); showHistory(); $('#cmInfo').textContent = ''; dlg.showModal();
    if ($('#cmMesh').files.length) schedulePreview();
  };
  $('#cmClose').onclick = () => dlg.close();
  dlg.addEventListener('close', previewClose);
  $$('[data-cmtab]').forEach(b => b.onclick = () => setTab(b.dataset.cmtab));
  const form = $('#cmForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const info = $('#cmInfo');
    $('#cmAdd').disabled = true;
    try {
      await importModel(form);
    } catch (err) {
      const code = String(err.message || err);
      info.textContent = errorText(code);
      toast(ERRORS[code] || code, 'error', 6000);
    } finally { $('#cmAdd').disabled = false; }
  });
  $('#cmTexFmt').addEventListener('change', (e) => { e.target.dataset.touched = '1'; });
  $('#cmImgTarget').addEventListener('change', syncTarget);
  $('#cmImage').addEventListener('change', showPicture);
  $('#cmBase').addEventListener('input', showBase);
  $('#cmBase').addEventListener('change', () => { $('#cmBase').value = checkBase($('#cmBase').value); showBase(); });
  $$('#cmForm [data-cm-base-step]').forEach(b => b.onclick = () => {
    const id = nextBase(parseInt($('#cmBase').value, 10) || DEFAULT_BASE_ID, +b.dataset.cmBaseStep);
    if (id !== null) { $('#cmBase').value = id; showBase(); }
  });
  for (const sel of ['#cmMesh', '#cmUp', '#cmScale']) $(sel).addEventListener('change', schedulePreview);
  let searchTimer = 0;
  $('#cmGameSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderGameList, 150); });
  $('#cmDff').addEventListener('change', syncColl);
  $('#cmGameList').addEventListener('click', (e) => { const b = e.target.closest('[data-cm-game]'); if (b) pickGame(+b.dataset.cmGame); });
  $('#cmLists').addEventListener('click', async (e) => {
    const place = e.target.closest('[data-cm-place]'), del = e.target.closest('[data-cm-del]'), item = e.target.closest('[data-cm-item]');
    if (place) { dlg.close(); app.editor.startPlacing(+place.dataset.cmPlace); return; }
    if (del) { const m = modelLibrary.catalog.find(x => x.id === +del.dataset.cmDel); if (m) await removeModel(m); return; }
    const fresh = e.target.closest('[data-cm-fresh]'), keep = e.target.closest('[data-cm-keep]');
    if (fresh) { freshModel(byUid(fresh.dataset.cmFresh)); return; }
    const relight = e.target.closest('[data-cm-relight]');
    if (relight) { const m = byUid(relight.dataset.cmRelight); if (m) await relightModels([m]); return; }
    if (keep) { await keepModel(byUid(keep.dataset.cmKeep)); return; }
    const delTex = e.target.closest('[data-cm-deltex]');
    if (delTex) { await deletePicture(delTex.dataset.cmUid, delTex.dataset.cmDeltex); return; }
    if (item) { openUid = openUid === item.dataset.cmItem ? '' : item.dataset.cmItem; renderList(); }
  });
  $('#cmLists').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-cm-slot]');
    if (!sel) return;
    sel.disabled = true;
    setSlot(sel.dataset.cmUid, +sel.dataset.cmSlot, sel.value).finally(() => { if (sel.isConnected) { sel.disabled = false; renderList(); } });
  });
  $('#cmLists').addEventListener('input', (e) => { e.target.dataset.typing = '1'; });
  $('#cmLists').addEventListener('change', (e) => { delete e.target.dataset.typing; }, true);
  $('#cmUndo').onclick = () => undoModel(false);
  $('#cmRedo').onclick = () => undoModel(true);
  window.addEventListener('keydown', historyKeys);
  const openFolder = (body) => fetch('/api/open_folder', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});
  $('#cmFolder').onclick = () => openFolder({ folder: 'models' });
  $('#cmFolderP').onclick = () => openFolder({ folder: 'projectModels', where: whereOf(app.project) });
  $('#cmLightFolder').onclick = () => openFolder({ folder: 'oldLight' });
  $('#cmLightGo').onclick = async () => {
    const list = oldLightHere();
    if (!list.length) return;
    const ask = (list.length === 1 ? t('Atualizar a luz do modelo feito antes da 4.7.0?') : t('Atualizar a luz dos {0} modelos feitos antes da 4.7.0?', list.length))
      + ' ' + t('O id, o nome e os arquivos de cada um continuam os mesmos, e o mapa não muda. Os arquivos de antes ficam numa cópia na pasta {0}, e Ctrl+Z desfaz cada um enquanto o SA Map Studio estiver aberto.', 'sa-map-studio\\data\\models-old-light');
    if (await showConfirm(ask, { title: 'Atualizar a luz', confirmText: 'Atualizar a luz de todos' })) await relightModels(list);
  };
  // the models go into the tables before the editor draws the objects of a project (it draws them before the project is announced)
  const ed = app.editor;
  if (ed && !ed.customModelsFirst) {
    const setProject = ed.setProject;
    ed.setProject = function (p) { if (p && p === app.project) registerCustomModels(); return setProject.call(this, p); };
    const addExtra = ed.addExtraProject;
    ed.addExtraProject = function (p, ...more) { registerCustomModels(p); return addExtra.call(this, p, ...more); };
    ed.customModelsFirst = true;
  }
  app.on('project', () => { openUid = ''; slotsFor = ''; cancelShade(); closeCompare(); registerCustomModels(); setupCatalog(); if (dlg.open) renderList(); });
  registerCustomModels();
}
