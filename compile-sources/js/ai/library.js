// SPDX-License-Identifier: MPL-2.0
// What the user keeps to build with, for the AI: their own models (from files, from a picture, from an object of the game or from several items made into one), the
// sets, the favorites, and taking models out of the game. A model for the map is a proposal: it stays in the memory (held.js) until the user accepts it.
import { ALL_ANIMATIONS } from '../world/actors.js';
import { animsLike } from './fields.js';
import { app, store } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { dffShape, gameModelFiles, modelFiles, pictureFiles } from '../ui/modelBuild.js';
import { modelsNow } from '../ui/customModels.js';
import { glbOf, itemsOf, run as exportModels } from '../ui/modelExport.js';
import { listPrefabs, setsNow } from '../ui/prefabs.js';
import { nameModel, toggleFav as favModel } from '../ui/catalog.js';
import { nameTexture, toggleFav as favTexture } from '../ui/texturesTab.js';
import { readModel } from '../formats/meshImport.js';
import { ALPHA, BOTH_SIDES, GLASS, hasHours, kindOf, KNOWN_FLAGS, LIGHT, NO_SHADOWS, PALM, paneOf, suggestFlags, TREE, withKind } from '../editor/ideFlags.js';
import { BRUSH_MIXES } from '../data/brushMixes.js';
import { COLLISION_SURFACES } from '../data/surfaces.js';
import { DEFAULT_BASE_ID } from '../editor/project.js';
import { customName } from '../editor/ownModels.js';
import { AiError } from './link.js';
import { boxOf, checkArgs, COMMANDS, loadModels, stand, whereOf } from './commands.js';
import { ACTIONS } from './actions.js';
import { heard } from './windows.js';
import { uidsOf } from './desk.js';
import { draftNow } from './draft.js';
import { cleanPath, extOf, FILE_ABOUT, modelFamily, trustFile, userFiles } from './files.js';
import { hold, holding, shadeAsked } from './held.js';
import { SHADE_ABOUT } from './list.js';
import { num, quoted } from './query.js';
import { texturesReady } from './things.js';

const isSp = () => app.project.mode === 'sp', fold = (s) => String(s ?? '').trim().toLowerCase();
const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];

// ---------------------------------------------------------------------------------------------- the files of a new model
const WRONG = { empty: 'the file has no faces.', verts: 'the model has more than 65000 vertices: it has to be made simpler first.', format: 'the editor does not read this kind of file.', 'fbx-ascii': 'this .fbx is in text: it has to be saved as a binary one.', 'fbx-prop': 'this .fbx could not be read.', size: 'the picture has no size.', read: 'the files of this model of the game could not be read.', txd: 'the .txd could not be read.', dff: 'the .dff could not be read.', col: 'the .col could not be read.' };
const SOURCE = {
  file: ['text', `a model (.dff with its .txd and .col, .obj, .gltf, .glb, .fbx) or a picture (a sign with it): ${FILE_ABOUT}. What it uses is read from the same folder`], more: ['any', 'a list of paths, for files it uses that are in other folders'],
  game: ['model', 'or a copy of this object of the game, so that it takes other textures and options'], width: ['number', 'picture: meters of the sign, 0.1 to 100 (2)'],
  scale: ['number', '.obj, .gltf, .glb, .fbx: times the size of the file (1)'], up: ['y|z', '.obj, .gltf, .glb, .fbx: which axis goes up in the file (y)'], collision: ['mesh|box|none', 'made from its shape, when it brings none (mesh); a copy of the game keeps its own'],
  texture_size: ['whole', 'the biggest side of its textures, 32 to 2048 (512)'], full_colors: ['yes', 'textures without compression: better, and bigger'], seen: ['number', 'meters it is seen from (300)'],
};
// { files, name, kind, textures, collision, flags, hours, say }: a model as the import window would make it
async function newModel(a, what, job) {
  if (a.width !== undefined && !(a.width >= 0.1 && a.width <= 100)) throw new AiError(`${what}: width goes from 0.1 to 100 meters.`);
  if (a.scale !== undefined && !(a.scale > 0 && a.scale <= 10000)) throw new AiError(`${what}: scale is more than 0.`);
  if (a.texture_size !== undefined && !(a.texture_size >= 32 && a.texture_size <= 2048)) throw new AiError(`${what}: texture_size goes from 32 to 2048.`);
  if (a.seen !== undefined && !(a.seen >= 10 && a.seen <= 3000)) throw new AiError(`${what}: seen goes from 10 to 3000 meters.`);
  const opts = { name: 'model', maxTex: a.texture_size || 512, ...(a.full_colors === undefined ? {} : { format: a.full_colors ? '8888' : 'dxt' }), collision: a.collision || 'mesh', up: a.up || 'y', scale: a.scale || 1 }, pic = a.file && PICTURES.includes(extOf(a.file));
  try {
    if (a.game !== undefined) {
      const d = app.gd.models.get(a.game);
      if (!d || d.source === 'samsp-custom' || ['cars', 'peds', 'hier', 'weap'].includes(d.type)) throw new AiError(`${what}: ${a.game} is not an object of the game.`);
      const r = await gameModelFiles(app.gd, a.game, { collision: a.collision || 'game', name: 'model' });
      return { files: { dff: r.dff, txd: r.txd, col: r.col }, name: r.def.model, kind: 'model', textures: r.textures, collision: a.collision || '', flags: (r.def.flags | 0) & KNOWN_FLAGS, hours: r.def.type === 'tobj' && hasHours(r.def) ? { timeOn: r.def.timeOn, timeOff: r.def.timeOff } : {}, say: `a copy of ${r.def.model}` };
    }
    if (pic) {
      const [file] = await userFiles(what, [{ path: a.file, kind: 'picture' }], job), r = await pictureFiles(file, file.name, { ...opts, width: a.width || 2, bothWays: !(app.gd.models.get(DEFAULT_BASE_ID)?.flags & BOTH_SIDES) }).catch(() => { throw new Error('size'); });
      return { files: { dff: r.dff, txd: r.txd, col: r.col }, name: file.name.replace(/\.[^.]+$/, ''), kind: 'picture', textures: r.textures, collision: 'mesh', say: `a sign of ${num(a.width || 2)} x ${num((a.width || 2) * r.stats.srcH / r.stats.srcW)} m, whose picture is the texture "${r.textures[0]}"` };
    }
    const isDff = extOf(a.file) === 'dff', missing = isDff ? () => [] : async (files) => (await readModel(files[0], files, { up: opts.up, scale: 1 })).warnings.filter(w => /^(image|buffer):/.test(w)).map(w => w.replace(/^\w+:/, ''));
    const { main, files } = await modelFamily(what, a.file, a.more === undefined ? [] : [].concat(a.more).map(String), job, missing), name = main.name.replace(/\.[^.]+$/, '');
    if (isDff) {
      const of = async (k) => { const f = files.find(x => extOf(x.name) === k); return f ? new Uint8Array(await f.arrayBuffer()) : null; }, r = modelsNow.wholeFiles({ dff: new Uint8Array(await main.arrayBuffer()), txd: await of('txd'), col: await of('col') }, a.collision || 'mesh');
      return { files: r.files, name, kind: 'model', textures: r.textures, collision: r.own ? '' : a.collision || 'mesh', say: `${r.stats.verts} vertices, ${r.textures.length} textures${files.some(f => extOf(f.name) === 'txd') ? '' : '; it came without its .txd, so it has no textures (ask the user for it, and give it in more)'}` };
    }
    return named(await modelFiles(main, files, opts), name, opts);
  } catch (err) { if (err instanceof AiError || !WRONG[err?.message]) throw err; throw new AiError(`${what}: ${WRONG[err.message]}`); }
}
const named = (r, name, opts) => ({
  files: { dff: r.dff, txd: r.txd, col: r.col }, name, kind: 'model', textures: r.textures, collision: opts.collision,
  say: `${r.stats.verts} vertices, ${r.stats.tris} triangles, ${r.stats.textures} textures${[...new Set(r.warnings)].map(w => (w === 'mtl' ? '; its .mtl did not come, so it has no colors' : /^(image|buffer):/.test(w) ? `; the file ${w.replace(/^\w+:/, '')} was not found` : '')).join('')}`,
});
const holdNew = (a, m) => hold(String(a.name || m.name).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Modelo', m.files, { textures: m.textures, flags: m.flags ?? suggestFlags(m.files.dff, m.files.txd), drawDist: a.seen || 300, kind: m.kind, collision: m.collision, made: false, ...(m.hours || {}) });

COMMANDS.own_model = {
  about: 'puts a model that is not of the game on the map: from a file of the user (.dff, .obj, .gltf, .glb, .fbx), a sign with a picture of theirs, a copy of an object of the game to dress in another way, or several objects made into one model',
  args: {
    ...SOURCE, join: ['items', 'or these objects of the project, made into one model that stays in their place'], keep_items: ['yes', 'join: true leaves the objects there too'], name: ['text', 'the name of the model'],
    at: ['xy', 'where one goes: the middle of its base; without z, on the ground'], rz: ['number', 'degrees'], items: ['items', 'or the objects that take this model, in the place of theirs'],
  },
  async run(c, a) {
    const W = 'own_model', from = ['file', 'game', 'join'].filter(k => a[k] !== undefined);
    if (from.length !== 1) throw new AiError(`${W}: say one of file, game or join.`);
    if (a.at && a.items !== undefined) throw new AiError(`${W}: say at or items (one of them).`);
    return holding(async () => {
      if (a.join !== undefined) {
        const uids = c.pick(a.join, { attached: true }).filter(u => c.p.kindOf(u) === 'objects'), same = (u) => JSON.stringify(c.p.find(u)) === JSON.stringify(c.draft.live.find(u));
        if (uids.length < 2) throw new AiError(`${W}: join takes two objects or more.`);
        if (!uids.every(same)) throw new AiError(`${W}: join takes objects that are in the project as they are there. These are still a proposal: show it to the user, and join them after they accept it.`);
        const held = a.keep_items ? [] : c.p.objects.filter(o => o.attach?.to && uids.includes(o.attach.to) && !uids.includes(o.uid));
        if (held.length) throw new AiError(`${W}: ${held.slice(0, 8).map(o => o.uid).join(', ')} ${held.length > 1 ? 'are' : 'is'} attached to these objects, and would go away with them. Join them too, take them off first (attach with off), or use keep_items.`);
        await loadModels(uids.map(u => c.p.find(u).model), c.job);
        const parts = itemsOf(uids);
        if (parts.length < uids.length || parts.some(p => !p.node)) throw new AiError(`${W}: some of these objects are not drawn on the map yet. Take the camera near them (go_to) and try again.`);
        const { glb, mid } = await glbOf(parts, {}), r = glb && await modelFiles(new File([glb], 'joined.glb'), [], { name: 'model', up: 'y', scale: 1, collision: a.collision || 'mesh', maxTex: a.texture_size || 512, format: a.full_colors ? '8888' : 'dxt' }).catch((err) => { throw WRONG[err?.message] ? new AiError(`${W}: ${WRONG[err.message]}`) : err; });
        if (!r) throw new AiError(`${W}: there is nothing to see in these objects.`);
        const m = named(r, `${app.gd.models.get(c.p.find(uids[0]).model)?.model || 'model'} +${uids.length - 1}`, { collision: a.collision || 'mesh' }), got = holdNew(a, m);
        await loadModels([got.id], c.job);
        c.note(`the model has the number ${got.id} (${m.say})`);
        const out = c.add([{ kind: 'objects', model: got.id, x: mid[0], y: mid[1], z: mid[2], rx: 0, ry: 0, rz: 0 }]);
        c.trust(out);
        if (!a.keep_items) c.p.deleteItems('own_model', uids);
        return a.keep_items ? out : [...out, ...uids];
      }
      const uids = a.items === undefined ? null : c.pick(a.items, { attached: true }).filter(u => c.p.kindOf(u) === 'objects');
      if (uids && !uids.length) throw new AiError(`${W}: these items are not objects.`);
      const w = uids ? null : whereOf(a, W), m = await newModel(a, W, c.job), got = holdNew(a, m);
      await loadModels([got.id], c.job);
      c.note(`the model has the number ${got.id}, for add_objects and the other commands (${m.say}). Its textures: ${m.textures.slice(0, 12).map(x => `${customName(got.id)}/${x}`).join(', ') || 'none'}`);
      if (uids) return COMMANDS.change_model.run(c, { items: uids, model: got.id });
      await c.land.load([[w.x, w.y]], 3, c.job);
      const it = stand(c.land, got.id, w.x, w.y, { rz: a.rz, floor: a.at?.length > 2 ? w.z + 0.5 : null });
      if (a.at?.length > 2) it.z = a.at[2] - boxOf(got.id).min.z;
      return c.add([it]);
    });
  },
};

// ---------------------------------------------------------------------------------------------- the own models of the user
const WAYS = { none: 0, tree: TREE, palm: PALM, glass: GLASS }, LOOKS = { see_through: ALPHA, shines: LIGHT, both_sides: BOTH_SIDES, no_shadows: NO_SHADOWS };
const SURFACE = { 0: 'default', 1: 'asphalt', 4: 'concrete', 9: 'grass', 26: 'dirt', 6: 'gravel', 33: 'sand', 35: 'rock', 43: 'wood', 51: 'metal', 55: 'metal grate', 175: 'glass', 71: 'carpet', 67: 'rubber', 68: 'plastic' };
const surfaces = () => COLLISION_SURFACES.map(([v, n]) => `${v} ${SURFACE[v] || t(n)}`).join(', ');
const everyModel = () => [...modelsNow.project(), ...modelsNow.catalog()];
const placeFor = (a) => (a.from === 'catalog' ? modelsNow.catalog() : a.from === 'project' ? modelsNow.project() : everyModel());
function modelOf(v, what, of = everyModel()) {
  const w = fold(v), hits = of.filter(m => fold(m.uid) === w || String(m.id) === w || (m.mpId && String(m.mpId) === w)), list = hits.length ? hits : of.filter(m => fold(m.label) === w);
  if (!list.length) throw new AiError(`${what}: there is no own model ${JSON.stringify(v ?? '')}. There are: ${of.map(m => `${JSON.stringify(m.label)} (${m.id})`).slice(0, 40).join(', ') || 'none'}.`);
  return list.find(m => m.place === 'p') || list[0];
}
const sayModel = (m) => { const u = modelsNow.uses(m), look = Object.entries(LOOKS).filter(([, bit]) => m.flags & bit).map(e => e[0]); return `${quoted(m.label)} number ${m.id}${!isSp() && m.mpId && m.place !== 'h' ? ` (${m.mpId} in the server, base ${m.baseId})` : ''}${m.kind === 'picture' ? ', a sign' : ''}${m.shade ? ', shaded' : ''}${modelsNow.oldLight(m) ? ', with the old light' : ''}${look.length ? `, ${look.join(', ')}` : ''}${kindOf(m.flags | 0) ? `, ${Object.keys(WAYS).find(k => WAYS[k] === kindOf(m.flags | 0))}` : ''}${hasHours(m) ? `, from ${m.timeOn}h to ${m.timeOff}h` : ''}; ${u.objects} on the map${u.textures ? `, ${u.textures} with its textures` : ''}${modelsNow.broken(m) ? '; ITS FILES ARE GONE' : ''}`; };
const ASKS = {
  delete: (m) => t('A IA quer tirar o modelo "{0}" do catálogo. A pasta dele vai para a Lixeira.', m.label), delete_picture: (m, a) => t('A IA quer apagar a imagem "{0}" do modelo "{1}".', a.texture, m.label),
  to_catalog: (m, a) => (a.replace ? t('A IA quer trocar o modelo do catálogo pela versão deste projeto: "{0}".', m.label) : t('A IA quer salvar o modelo "{0}" no catálogo.', m.label)), from_catalog: (m) => t('A IA quer trocar o modelo "{0}" deste projeto pela versão do catálogo.', m.label),
};
async function optionsAsked(a) {
  const set = a.set;
  if (!set || typeof set !== 'object' || Array.isArray(set) || !Object.keys(set).length) throw new AiError(`own_models: options takes set. ${await ACTIONS.own_models.more()}`);
  checkArgs(`own_models, set`, { surface: ['any', ''], seen: ['number', ''], ...(isSp() ? { ...Object.fromEntries(Object.keys(LOOKS).map(k => [k, ['yes', '']])), as: [Object.keys(WAYS).join('|'), ''], hours: ['any', ''] } : { base: ['whole', ''], world: ['whole', ''] }) }, set);
}
ACTIONS.own_models = {
  look: (a) => a.do === 'list' || a.do === 'show',
  about: 'the own models of the user, in this project and in the catalog: list, show (parts and textures), import to the catalog, name, options, light and shadow, textures of its parts, to or from the catalog, delete from it, undo. To put a new one on the map: the command own_model',
  args: {
    do: ['list|show|import|name|options|shade|part|add_picture|delete_picture|to_catalog|from_catalog|delete|update_light|undo|redo!', ''], model: ['text', 'which one: its number or its name'], from: ['project|catalog', 'for one that is in both (project)'], name: ['text', 'name and import: the name; add_picture: the name of the texture'], ...SOURCE,
    part: ['whole', 'part, add_picture: the part of the model that shows it, from 0'], texture: ['text', 'part: one of its textures ("": none); delete_picture: which one'], shade: ['any', `shade: ${SHADE_ABOUT}; also "split": true cuts its big faces first`],
    set: ['any', 'options: { "surface": "wood" }: what its collision is made of, how it is drawn, its hours'], replace: ['yes', 'to_catalog: true changes the one that is there, false saves another'],
  },
  async more() { return `set takes: surface: ${surfaces()}; ` + (isSp() ? `${Object.keys(LOOKS).join(', ')}: true or false; as: ${Object.keys(WAYS).join(', ')} (moves in the wind, or glass that breaks: only for a flat pane that stands up); hours: [20, 6] (only there at these hours; false: always)` : 'base: the number of the object of the game shown to who does not have the model; seen: meters'); },
  async ask(a) {
    if (['list', 'show'].includes(a.do)) return '';
    if (a.do === 'import') return a.file ? t('A IA quer ler este arquivo e pôr o modelo dele no seu catálogo de modelos próprios: {0}', cleanPath(a.file)) : t('A IA quer pôr um modelo novo no seu catálogo de modelos próprios.');
    if (a.do === 'undo' || a.do === 'redo') return a.do === 'undo' ? t('A IA quer desfazer a última mudança feita nos modelos próprios.') : t('A IA quer refazer a última mudança desfeita nos modelos próprios.');
    if (a.do === 'update_light' && a.model === undefined) return t('A IA quer atualizar a luz dos modelos feitos antes da 4.7.0.');
    const m = modelOf(a.model, 'own_models', placeFor(a));
    if (a.do === 'options') await optionsAsked(a);                                        // (what is wrong is told before the user is asked)
    if (a.do === 'delete' && !modelsNow.catalog().some(x => x.asset === m.asset)) throw new AiError('own_models: this one is only in the project: it goes away by itself when nothing uses it.');
    return (ASKS[a.do] || ((x) => t('A IA quer mudar o modelo próprio "{0}".', x.label)))(m, a);
  },
  async run(a, job) {
    const W = 'own_models', say = async (fn, ok = 'Done.') => { const told = await heard(fn); await modelsNow.settled(); if (/^ERROR/m.test(told)) throw new AiError(`${W}: ${told}`); return [ok, told].filter(Boolean).join('\n'); };
    if (a.do === 'list') return `In this project:\n${modelsNow.project().map(m => '  ' + sayModel(m)).join('\n') || '  none'}\nIn the catalog, for all the projects:\n${modelsNow.catalog().map(m => '  ' + sayModel(m)).join('\n') || '  none'}`;
    if (a.do === 'undo' || a.do === 'redo') return say(() => modelsNow.undo(a.do === 'redo'), 'Done, if there was a step.');
    if (a.do === 'import') {
      if ((a.file === undefined) === (a.game === undefined)) throw new AiError(`${W}: import takes file or game.`);
      if (a.file) trustFile(a.file);
      const m = await newModel(a, W, job), one = await modelsNow.add({ name: (a.name || m.name).trim().slice(0, 60), kind: m.kind, textures: m.textures.slice(0, 64), collision: m.collision, flags: m.flags ?? suggestFlags(m.files.dff, m.files.txd), drawDist: a.seen || 300, baseId: DEFAULT_BASE_ID, world: -1, ...(m.hours || {}) }, m.files);
      if (!one) throw new AiError(`${W}: there is no free number for another model.`);
      return `It is in the catalog: ${sayModel(one)} (${m.say}). Its textures: ${(one.textures || []).map(x => `${customName(one.id)}/${x}`).join(', ') || 'none'}`;
    }
    if (a.do === 'update_light' && a.model === undefined) { const old = everyModel().filter(modelsNow.oldLight); return old.length ? say(() => modelsNow.relight(old)) : 'None has the old light.'; }
    const m = modelOf(a.model, W, placeFor(a));
    if (a.do === 'show') {
      const { mats, texs } = await modelsNow.info(m), s = modelsNow.surfaceOf(m);
      return `${sayModel(m)}${s === null ? '' : `; its collision is made of: ${SURFACE[s] || s}`}\nParts:\n${(mats || []).map((x, i) => `  ${i}: ${x.texture ? `${customName(m.id)}/${x.texture}` : 'no texture'}`).join('\n') || '  could not be read'}\nTextures: ${(m.textures || []).map(x => { const i = texs.get(x.toLowerCase()); return x + (i ? ` ${i.width}x${i.height}` : ''); }).join(', ') || 'none'}`;
    }
    const has = (x) => (m.textures || []).find(k => fold(k) === fold(String(x).split('/').pop()));
    if (a.do === 'name') { if (!a.name?.trim()) throw new AiError(`${W}: name is missing.`); return say(() => modelsNow.change(m, { label: a.name.trim().slice(0, 60) })); }
    if (a.do === 'part') {
      const { mats } = await modelsNow.info(m), tex = a.texture ? has(a.texture) : '';
      if (!mats || !(a.part >= 0 && a.part < mats.length)) throw new AiError(`${W}: part goes from 0 to ${(mats?.length || 1) - 1}.`);
      if (tex === undefined) throw new AiError(`${W}: this model has no texture ${JSON.stringify(a.texture)}. It has: ${(m.textures || []).join(', ') || 'none'} (add_picture puts another one in it).`);
      return say(() => modelsNow.slot(m, a.part, tex));
    }
    if (a.do === 'add_picture') {
      if (!m.txd) throw new AiError(`${W}: this model takes no pictures.`);
      if (!a.file) throw new AiError(`${W}: add_picture takes file, a picture.`);
      const { mats } = await modelsNow.info(m);
      if (a.part !== undefined && !(a.part >= 0 && a.part < (mats?.length || 0))) throw new AiError(`${W}: part goes from 0 to ${(mats?.length || 1) - 1}.`);
      const [file] = await userFiles(W, [{ path: a.file, kind: 'picture' }], job), r = await modelsNow.putPicture(m, file, { maxTex: a.texture_size || 512, name: a.name || '', format: a.full_colors ? '8888' : 'dxt', slot: a.part ?? '' });
      await modelsNow.settled();
      return `The picture is the texture "${r.picture.name}" of ${quoted(m.label)}${a.part !== undefined ? `, on the part ${a.part}` : ''}.`;
    }
    if (a.do === 'delete_picture') { const tex = has(a.texture ?? ''); if (!tex) throw new AiError(`${W}: it has no texture ${JSON.stringify(a.texture ?? '')}. It has: ${(m.textures || []).join(', ') || 'none'}.`); return say(() => modelsNow.takePicture(m, tex)); }
    if (a.do === 'update_light') { if (!modelsNow.oldLight(m)) return 'Its light is already the one of now.'; return say(() => modelsNow.relight([m])); }
    if (a.do === 'delete') return say(() => modelsNow.leaveCatalog(modelsNow.catalog().find(x => x.asset === m.asset)));
    if (a.do === 'to_catalog') { if (m.place !== 'p' || modelsNow.catalog().some(x => x.asset === m.asset)) throw new AiError(`${W}: it is already in the catalog.`); return say(() => modelsNow.toCatalog(m, !!a.replace && !!modelsNow.newer(m))); }
    if (a.do === 'from_catalog') { if (m.place !== 'p' || !modelsNow.newer(m)) throw new AiError(`${W}: the catalog has no other version of this one.`); return say(() => modelsNow.fromCatalog(m)); }
    if (a.do === 'shade') {
      if (m.kind === 'picture' || modelsNow.terrain(m)) throw new AiError(`${W}: ${m.kind === 'picture' ? 'a sign takes no shadow' : 'the light of a piece of a terrain comes from the terrain: use the command terrain'}.`);
      const { split, ...rest } = a.shade && typeof a.shade === 'object' ? a.shade : {}, o = shadeAsked(a.shade === undefined ? true : typeof a.shade === 'object' ? rest : a.shade, W, m.shade);
      await modelsNow.shade(m, o && { ...o, split: !!split });
      await modelsNow.settled();
      return o ? 'Shaded.' : 'It is back to how it was.';
    }
    const set = a.set;
    const change = {};
    let flags = m.flags | 0;
    for (const [k, bit] of Object.entries(LOOKS)) if (set[k] !== undefined) flags = set[k] ? flags | bit : flags & ~bit;
    if (set.as !== undefined) {
      if (set.as === 'glass') { let pane = null; try { pane = paneOf(dffShape((await modelsNow.files(m))[0])); } catch { /* not read */ } if (!pane) throw new AiError(`${W}: only a flat pane that stands up breaks as glass.`); }
      flags = withKind(flags, WAYS[set.as]);
    }
    if (flags !== (m.flags | 0)) change.flags = flags;
    if (set.seen !== undefined) { if (!(set.seen >= 10 && set.seen <= 3000)) throw new AiError(`${W}: seen goes from 10 to 3000 meters.`); change.drawDist = set.seen; }
    if (set.hours !== undefined) {
      const h = set.hours === false ? [-1, -1] : [].concat(set.hours);
      if (h.length !== 2 || (set.hours !== false && (!h.every(v => Number.isInteger(v) && v >= 0 && v <= 23) || h[0] === h[1]))) throw new AiError(`${W}: hours is [the hour it comes, the hour it goes], two different ones from 0 to 23, or false.`);
      [change.timeOn, change.timeOff] = h;
    }
    if (set.world !== undefined) { if (!(set.world >= -1)) throw new AiError(`${W}: world is the number of a virtual world, or -1 for all of them.`); change.world = set.world; }
    let surface = null;
    if (set.surface !== undefined) {
      surface = COLLISION_SURFACES.find(([v, n]) => String(v) === String(set.surface) || SURFACE[v] === fold(set.surface) || fold(n) === fold(set.surface) || fold(t(n)) === fold(set.surface))?.[0];
      if (surface === undefined) throw new AiError(`${W}: there is no surface ${JSON.stringify(set.surface)}. They are: ${surfaces()}.`);
      if (modelsNow.surfaceOf(m) === null) throw new AiError(`${W}: the collision of this model came with it, and says what it is made of.`);
    }
    if (set.base !== undefined && (!app.gd.models.has(set.base) || app.gd.models.get(set.base).source === 'samsp-custom')) throw new AiError(`${W}: base is the number of an object of the game.`);
    return say(async () => {
      if (Object.keys(change).length) await modelsNow.change(m, change);
      if (surface !== null) await modelsNow.surface(modelOf(m.uid, W), surface);
      if (set.base !== undefined) await modelsNow.base(modelOf(m.uid, W), set.base);
    });
  },
};

// ---------------------------------------------------------------------------------------------- taking models out
ACTIONS.export_models = {
  about: 'saves models in the folder exported/extracted of the editor: the files of the game (.dff, .txd, .col), a .glb for Blender (one model, or all these items where they are) and the textures as .png',
  args: { items: ['any', 'ids of items of the project, a group, or "selected"'], models: ['models', 'or numbers of models'], files: ['yes', '.dff, .txd, .col (true)'], glb: ['yes', '(true)'], png: ['yes', 'the textures (true)'], light: ['yes', 'glb: with the light painted on it (false)'], map_places: ['yes', 'glb of several items: with the coordinates of the map (false)'] },
  ask: (a) => { listOf(a); return t('A IA quer salvar arquivos de modelos na pasta de exportações do editor.'); },
  async run(a, job) {
    const list = listOf(a), opts = { files: a.files !== false, glb: a.glb !== false, png: a.png !== false, light: !!a.light, keep: !!a.map_places, open: false };
    if (!opts.files && !opts.glb && !opts.png) throw new AiError('export_models: leave one of files, glb and png on.');
    const { path, sent } = await exportModels(list, opts, () => job.check()).catch((err) => { throw err?.message === 'empty' ? new AiError('export_models: the files of these models could not be read.') : err instanceof AiError || job.stopped ? err : new AiError(`export_models: ${err?.message || err}`); });
    return `${sent} files in ${path}. The models of the game belong to Rockstar Games: they are for studying and for the mods of the user.`;
  },
};
function listOf(a) {
  if ((a.items === undefined) === (a.models === undefined)) throw new AiError('export_models: say items or models.');
  if (a.models !== undefined) return [].concat(a.models).map(id => { const def = app.gd.models.get(id); if (!def) throw new AiError(`export_models: there is no model ${id}.`); return { def, node: null }; });
  const got = itemsOf(mine(a.items, 'export_models'));
  if (!got.length) throw new AiError('export_models: none of these items of the project has a model. What is in the draft can go out after the user accepts it.');
  return got;
}

// ---------------------------------------------------------------------------------------------- the sets
const setNamed = async (name) => { const all = await listPrefabs(true), s = all.find(x => x.name === name) || all.find(x => fold(x.name) === fold(name)); if (!s) throw new AiError(`sets: there is no set ${JSON.stringify(name ?? '')}. There are: ${all.map(x => JSON.stringify(x.name)).slice(0, 60).join(', ') || 'none'}.`); return s; };
// The items of the open project the AI names: ids, a group, "selected"
const mine = (v, where) => [...uidsOf(v ?? [], app.project, where)].filter(u => app.project.find(u));
function setOf(a) {
  const uids = mine(a.items, 'sets'), set = uids.length ? setsNow.of(uids) : null;
  if (!set?.items.length) throw new AiError(`sets: say items that are in the project.${draftNow()?.steps.length ? ' What is in the draft can be saved after the user accepts it.' : ''}`);
  return set;
}
ACTIONS.sets = {
  look: (a) => a.do === 'list' || a.do === 'show',
  about: 'the sets of the user (prefabs), kept for all the projects: list, show what is in one, save items as a new one, add the new items to one, replace what it has, take items out, rename, delete, or make one from Pawn code. The command place_set puts one on the map',
  args: { do: ['list|show|save|add|replace|take_out|rename|delete|from_code!', ''], name: ['text', 'the set'], items: ['any', 'save, add, replace: ids of items of the project, a group or "selected"; take_out: the places in the list of show, as [0, 4]'], to: ['text', 'rename: the new name'], code: ['text', 'from_code: CreateObject and other lines'] },
  async ask(a) {
    if (['list', 'show'].includes(a.do)) return '';
    if (!a.name?.trim()) throw new AiError(`sets: ${a.do} takes a name.`);
    if (['save', 'add', 'replace'].includes(a.do)) setOf(a);                              // (what is wrong is told before the user is asked)
    if (a.do === 'save' || a.do === 'from_code') {
      const name = a.name.trim().slice(0, 80);                                       // (the name it is saved with)
      if ((await listPrefabs(true)).some(p => setsNow.sameFile(p.name, name))) throw new AiError(`sets: there is already a set ${JSON.stringify(name)}: use add or replace, or another name.`);
      return t('A IA quer salvar o conjunto "{0}" na sua biblioteca de conjuntos.', name);
    }
    const s = await setNamed(a.name);
    if (a.do === 'rename') { if (!a.to?.trim()) throw new AiError('sets: rename takes to.'); const to = a.to.trim().slice(0, 80); if ((await listPrefabs()).some(p => p.name !== s.name && setsNow.sameFile(p.name, to))) throw new AiError(`sets: there is already a set ${JSON.stringify(to)}.`); return t('A IA quer mudar o nome do conjunto "{0}" para "{1}".', s.name, to); }
    return a.do === 'delete' ? t('A IA quer apagar o conjunto "{0}". Isso não pode ser desfeito.', s.name) : t('A IA quer mudar o que há no conjunto "{0}". Isso não pode ser desfeito.', s.name);
  },
  async run(a) {
    if (a.do === 'list') return (await listPrefabs(true)).map(s => `${quoted(s.name)}: ${s.items?.length || 0} items`).join('\n') || 'There are no sets yet.';
    if (a.do === 'from_code') { if (!a.code) throw new AiError('sets: from_code takes code.'); const n = await setsNow.code(a.name.trim().slice(0, 80), a.code); if (!n) throw new AiError('sets: no item was found in this code.'); return `The set ${quoted(a.name)} has ${n} items.`; }
    let set = null;
    if (['save', 'add', 'replace'].includes(a.do)) {
      set = setOf(a);
      if (a.do === 'save') { await setsNow.save(a.name.trim().slice(0, 80), set); return `The set ${quoted(a.name)} has ${set.items.length} items.`; }
    }
    const s = await setNamed(a.name);
    if (a.do === 'show') return `${quoted(s.name)}:\n` + s.items.slice(0, 200).map((i, k) => `${k}: ${(i.kind || 'objects').replace(/s$/, '')} ${setsNow.itemText(i)} at [${num(i.x)}, ${num(i.y)}, ${num(i.z)}]`).join('\n');
    if (a.do === 'add') { const { n, found } = await setsNow.add(s, set); return n ? `${n} new items in ${quoted(s.name)}.${found ? '' : ' No copy of the set was found on the map, so they are around its middle.'}` : 'These items are already in it.'; }
    if (a.do === 'replace') { await setsNow.save(s.name, set); return `${quoted(s.name)} now has ${set.items.length} items.`; }
    if (a.do === 'rename') { await setsNow.keep(s, s.items, a.to.trim().slice(0, 80)); return `It is now ${quoted(a.to.trim())}.`; }
    if (a.do === 'delete') { await setsNow.remove(s.name); return `${quoted(s.name)} was deleted.`; }
    const out = new Set([].concat(a.items ?? [])), left = s.items.filter((_, k) => !out.has(k));
    if (!out.size || left.length === s.items.length) throw new AiError('sets: take_out takes items: their numbers in the list of show.');
    if (!left.length) throw new AiError('sets: nothing would be left: delete the set instead.');
    await setsNow.keep(s, left);
    return `${quoted(s.name)} now has ${left.length} items.`;
  },
};

// ---------------------------------------------------------------------------------------------- favorites
ACTIONS.favorites = {
  look: (a) => a.do === 'list',
  about: 'the favorite models and textures of the user, their nicknames, the models placed last and the mixes of the brush: list them, add, take out, give a nickname, save or delete a mix (scatter spreads one)',
  args: { do: ['list|add|take_out|nickname|save_mix|delete_mix!', ''], models: ['any', 'numbers of models; save_mix: [{ "model": 700, "weight": 3 }, ...]'], spacing: ['number', 'save_mix: meters between two objects (6)'], textures: ['any', 'or textures, as "txd/name"'], name: ['text', 'nickname: the name ("": none); or of the mix'] },
  ask(a) { const name = a.name?.trim().slice(0, 40), one = ['save_mix', 'delete_mix'].includes(a.do) && store.get('brushMixes', []).some(m => m.name === name); return !one ? '' : a.do === 'save_mix' ? t('A IA quer trocar a mistura do pincel "{0}".', name) : t('A IA quer apagar a mistura do pincel "{0}".', name); },
  async run(a, job) {
    const mixes = store.get('brushMixes', []), mixName = a.name?.trim().slice(0, 40);
    if (a.do === 'save_mix') {
      if (!mixName || !Array.isArray(a.models) || !a.models.length || a.models.length > 40) throw new AiError('favorites: save_mix takes name and models: [{ "model": 700, "weight": 3 }, ...], up to 40.');
      const mix = a.models.map((m, i) => { const o = typeof m === 'number' ? { model: m } : m; checkArgs(`favorites, model ${i + 1}`, { model: ['model!', ''], weight: ['number', ''] }, o); if (!app.gd.models.has(o.model)) throw new AiError(`favorites: there is no model ${o.model}.`); return [o.model, Math.max(1, Math.round(o.weight ?? 1))]; });
      if (!((a.spacing ?? 6) >= 0.3 && (a.spacing ?? 6) <= 100)) throw new AiError('favorites: spacing goes from 0.3 to 100 meters.');
      store.set('brushMixes', [...mixes.filter(m => m.name !== mixName), { name: mixName, spacing: a.spacing ?? 6, mix }]);
      return `The mix ${quoted(mixName)} is in the brush of the editor, and in scatter.`;
    }
    if (a.do === 'delete_mix') {
      if (!mixes.some(m => m.name === mixName)) throw new AiError(`favorites: the user saved no mix ${JSON.stringify(a.name ?? '')}. There are: ${mixes.map(m => JSON.stringify(m.name)).join(', ') || 'none'}.`);
      store.set('brushMixes', mixes.filter(m => m.name !== mixName));
      return 'Done.';
    }
    const favs = store.get('favs', []), names = store.get('favAliases', {}), tex = store.get('texFavs', []), texNames = store.get('texFavAliases', {}), say = (id) => `${id} ${app.gd.models.get(id)?.model || '?'}${names[id] ? ` ${quoted(names[id])}` : ''}`;
    const sayTex = (k) => { const i = app.texlib.byKey?.get(k); return `${i ? `${i.txd}/${i.name}` : k}${texNames[k] ? ` ${quoted(texNames[k])}` : ''}`; };
    if (a.do === 'list') return `Models: ${favs.slice(0, 200).map(say).join(', ') || 'none'}\nTextures: ${tex.slice(0, 200).map(sayTex).join(', ') || 'none'}\nPlaced last: ${store.get('recent', []).slice(0, 30).map(say).join(', ') || 'none'}\nMixes of the brush: ${BRUSH_MIXES.map(m => m.id).join(', ')}; of the user: ${mixes.map(m => `${JSON.stringify(m.name)} (${m.mix.map(x => x[0]).join(', ')})`).join(', ') || 'none'}`;
    const ids = a.models === undefined ? [] : [].concat(a.models), lib = a.textures === undefined ? null : await texturesReady(job);
    const keys = lib ? [].concat(a.textures).map(x => { const [txd, n] = String(x).split('/'), i = n && lib.find(txd, n); if (!i) throw new AiError(`favorites: there is no texture ${JSON.stringify(x)}.`); return i.key; }) : [];
    if (!ids.length && !keys.length) throw new AiError('favorites: say models or textures.');
    for (const id of ids) if (!app.gd.models.has(id)) throw new AiError(`favorites: there is no model ${id}.`);
    if (a.do === 'nickname' && a.name === undefined) throw new AiError('favorites: nickname takes name.');
    for (const id of ids) { if (a.do === 'nickname') nameModel(id, a.name.trim().slice(0, 60)); else if (store.get('favs', []).includes(id) !== (a.do === 'add')) favModel(id); }
    for (const k of keys) { if (a.do === 'nickname') nameTexture(k, a.name.trim().slice(0, 60)); else if (store.get('texFavs', []).includes(k) !== (a.do === 'add')) favTexture(k); }
    return 'Done.';
  },
};

ACTIONS.animations = {
  about: 'the animations a person can have (add_people, npc, the actions of the areas), by words in English of what they show: "sit", "dance", "lean smoke", "hands up"', look: true,
  args: { find: ['text!', 'words, or the name of a library as BEACH'] },
  run(a) {
    const list = animsLike(a.find);
    if (!list.length) return `None has these words. The libraries: ${[...new Set(ALL_ANIMATIONS.map(x => x.lib))].join(', ')}.`;
    return `${list.length} found${list.length > 60 ? ', the first 60' : ''}:\n` + list.slice(0, 60).map(x => `${x.lib}/${x.name}${x.desc ? `: ${x.desc}` : ''}${x.loop ? ' (goes on)' : ' (once)'}`).join('\n');
  },
};
