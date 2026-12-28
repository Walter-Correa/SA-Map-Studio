// SPDX-License-Identifier: MPL-2.0
// What arranges the project, for the AI: aligning, find and replace, the map list (names, layers, hidden, locked), the options of the project, the diagnosis (ok, off,
// fixed) and the reference images and points. The math and the rules are the ones of the panels (editor/align.js, editor/findReplace.js, editor/mapList.js, ui/diagnosis.js).
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { againstItem, alignSelection, distributeSelection, pushSelection } from '../editor/align.js';
import { findMatches, hexRgb, liftFor, replaceIn, rgbHex, searchKinds, targetReady, usedValues } from '../editor/findReplace.js';
import { fitTwoPoints, MAX_IMAGES, newRefImage, putRefPic, refPicOf, refSize } from '../editor/refImages.js';
import { builtKind, nameTaken, renameBuilt } from '../editor/builtNames.js';
import { MAP_KINDS } from '../editor/mapList.js';
import { idFits } from '../ui/inspector.js';
import { issuesOf, offAlways, putOk, setOffAlways } from '../ui/diagnosis.js';
import { readPicture } from '../ui/refImages.js';
import { add as addPoint, changeRef, refPoints, takeOff } from '../ui/refPoints.js';
import { AiError } from './link.js';
import { carry, checkArgs, COMMANDS, loadModels, shift, TYPES } from './commands.js';
import { ACTIONS } from './actions.js';
import { FILE_ABOUT, nameOf, userFiles } from './files.js';
import { seen, shutOf } from './draft.js';
import { sceneOf } from './scene.js';
import { itemLine, num, quoted } from './query.js';
import { texturesReady } from './things.js';

const isSp = () => app.project.mode === 'sp';
const fold = (s) => String(s ?? '').trim().toLowerCase();
const at3 = (o) => `[${num(o.x)}, ${num(o.y)}, ${num(o.z)}]`;
const isXYZ = (v) => TYPES.xy[0](v) && v.length === 3;
// One of a list by its id or its name. all: what there is, for the answer
function named(list, v, what, all) {
  const hit = list.find(o => (o.uid ?? o.id) === v) || list.filter(o => fold(o.name) === fold(v));
  if (Array.isArray(hit) && hit.length > 1) throw new AiError(`${what}: there is more than one ${JSON.stringify(v)}: say its id (${hit.map(o => o.uid ?? o.id).join(', ')}).`);
  const one = Array.isArray(hit) ? hit[0] : hit;
  if (!one) throw new AiError(`${what}: there is no ${JSON.stringify(v)}. There are: ${list.map(o => JSON.stringify(o.name)).slice(0, 40).join(', ') || all || 'none'}.`);
  return one;
}

// ---------------------------------------------------------------------------------------------- aligning
// What the tools of the editor say, for the AI
const SAID = {
  'Nada na seleção pode ser movido': 'none of these items can be moved.', 'Selecione pelo menos dois itens (ou alinhe a um ponto de referência)': 'give two items or more, or to as a place.',
  'Selecione pelo menos três itens para espaçar por igual': 'without gap the first and the last stay, and what is between them moves: give three items or more, or a gap.', 'Selecione pelo menos dois itens': 'give two items or more.',
  'Nenhum item do projeto nessa direção': 'there is no item of the project on that side (the buildings of the map do not count).', 'Já está encostado': '',
};
COMMANDS.align = {
  about: 'lines items up by their real edges, spaces them evenly, pushes them until they touch, or puts them on top of another item or beside it',
  args: {
    items: ['items!', 'what moves; a group goes as one block'], do: ['line|space|push|against!', 'line: the same edge on one axis; space: the same gap between them; push: until they touch the nearest item of the project; against: on a side of another item'],
    axis: ['x|y|z', 'for line, space and push'], edge: ['min|middle|max', 'line: which edge (middle)'], to: ['any', 'line: "first" (the first item, which stays), "box" (the box around them all), a place [x, y, z] or the name of a reference point ("first")'],
    gap: ['number', 'meters between them; space without gap: the first and the last stay'], back: ['yes', 'push: true goes to the smaller numbers (west, south, down)'],
    other: ['text', 'against: the id of the item they go to'], side: ['top|bottom|left|right|front|back', 'against: the side of the other one, as it is turned (top): in its middle, and beside it with the bottoms level'], only: ['yes', 'against: true moves them only to that side, and not to its middle'],
    own: ['yes', 'line, space, push: true uses the axes of the first item, when it is turned, and not the ones of the map'],
  },
  async run(c, a) {
    const uids = c.pick(a.items), k = a.do;
    if (k !== 'against' && !a.axis) throw new AiError(`align: ${k} takes an axis: x, y or z.`);
    if (k === 'against') { if (!a.other || !c.p.find(a.other)) throw new AiError('align: say other, the id of the item they go to (query_map gives it).'); if (uids.includes(a.other)) throw new AiError('align: the other item is also in items.'); }
    const have = [...uids, ...(a.other ? [a.other] : []), ...(k === 'push' ? c.p.objects.map(o => o.uid) : [])].map(u => c.p.find(u)).filter(Boolean);
    await loadModels(have.map(o => o.skin ?? o.model).filter(m => app.gd.models.has(m)), c.job, true);
    // (what the tool would move is read, and each item goes by carry: what hangs on it, its gate and its stops go too)
    const moves = new Map(), project = { updateItems(_, list, fn) { for (const u of list) { const o = c.p.find(u), n = { uid: u, x: o.x, y: o.y, z: o.z || 0 }; fn(n); moves.set(u, [n.x - o.x, n.y - o.y, n.z - (o.z || 0)]); } } };
    const ed = sceneOf(c.p, uids, { project, own: !!a.own });
    let to = a.to ?? 'first';
    if (k === 'line' && typeof to === 'string' && !['first', 'box'].includes(to)) to = named(refPoints(), to, 'align, to').x !== undefined ? named(refPoints(), to, 'align, to') : to;
    if (k === 'line' && typeof to !== 'string') { const v = Array.isArray(to) ? to : [to.x, to.y, to.z]; if (!isXYZ(v)) throw new AiError('align: to is "first", "box", [x, y, z] or the name of a reference point.'); to = new THREE.Vector3(...v); }
    const got = k === 'line' ? alignSelection(ed, a.axis, { min: 'min', middle: 'mid', max: 'max' }[a.edge || 'middle'], to) : k === 'space' ? distributeSelection(ed, a.axis, a.gap ?? null)
      : k === 'push' ? pushSelection(ed, a.axis, a.back ? -1 : 1) : againstItem(ed, a.other, a.side || 'top', a.gap || 0, !!a.only);
    if (typeof got === 'string' && SAID[got] !== '') throw new AiError(`align: ${SAID[got] || got}`);
    if (!moves.size) { c.note('they were already there'); return []; }
    return [...moves].flatMap(([u, d]) => carry(c.p, 'align', [u], shift(...d)));
  },
};

// ---------------------------------------------------------------------------------------------- find and replace
const WHAT = { model: 'model', texture: 'texture', color: 'color', vehicle_color: 'carColor', text: 'text' }, KIND = { objects: 'objects', vehicles: 'vehicles', people: 'actors', pickups: 'pickups' };
const HEX = /^#[0-9a-f]{6}$/i;
const FIND = {
  what: ['model|texture|color|vehicle_color|text!', 'texture: the ones put on objects; color: of the textures and texts, of the 3D texts, TextDraws and GangZones; vehicle_color: by number; text: every text of the game the user wrote'],
  kind: ['objects|vehicles|people|pickups', 'model: of which items (objects)'], from: ['any', 'what is looked for: the number of the model or of the color, "txd/name", "#rrggbb", or a part of the text'],
  items: ['items', 'only in these items'], layer: ['text', 'or only in this layer of the map list'], area: ['text', 'or only inside this area of the project'], exact: ['yes', 'text: true only when capitals and small letters are the same'], whole: ['yes', 'text: true only when it is the whole text'],
};
// What the panel would search: { q, scope }
function search(c, a, name) {
  const type = WHAT[a.what], q = { type, kind: KIND[a.kind || 'objects'], from: null, to: null, find: '', repl: '', caseSens: !!a.exact, whole: !!a.whole }, p = c.p;
  if (!searchKinds(type, isSp()).length) throw new AiError(`${name}: there is no ${a.what} to look for in this mode.`);
  if (a.from !== undefined) {
    if (type === 'text') q.find = String(a.from);
    else if (type === 'color') { if (!HEX.test(a.from)) throw new AiError(`${name}: from is a color, as "#ff0000".`); q.from = hexRgb(a.from); }
    else if (type === 'texture') { if (!/^[^/]+\/[^/]+$/.test(a.from)) throw new AiError(`${name}: from is a texture, as "txd/name".`); q.from = fold(a.from); }
    else { if (!Number.isInteger(a.from)) throw new AiError(`${name}: from is a number.`); q.from = a.from; }
  }
  const scope = a.items !== undefined ? { where: 'selection', selection: c.pick(a.items, { attached: true, shut: true }) } : a.layer ? { where: 'layer', id: named(p.list.layers, a.layer, `${name}, layer`).id }
    : a.area ? { where: 'area', id: named(p.areas, a.area, `${name}, area`).uid } : { where: 'all' };
  return { q, scope };
}
const oneOf = (p, u) => p.find(u) || p.doors.find(d => d.uid === u);
ACTIONS.find_in_project = {
  about: 'finds the items of the project that have a model, a texture, a color or a text; without from, lists what the project uses of it and how many times',
  look: true, args: FIND,
  run(a) {
    const p = seen(), c = { p, pick: (v) => (Array.isArray(v) ? v : v === 'selected' ? app.editor.selection.slice() : p.find(v) ? [v] : p.objects.filter(o => o.group?.name === v).map(o => o.uid)) }, { q, scope } = search(c, a, 'find_in_project');
    if (a.from === undefined) {
      if (q.type === 'text') throw new AiError('find_in_project: say from, a part of the text.');
      const used = usedValues(p, q.type, q.kind, isSp()), say = (u) => (q.type === 'texture' ? `${u.txd}/${u.texture}` : q.type === 'color' ? rgbHex(u.value) : q.type === 'model' ? `${u.value} (${app.gd.models.get(u.value)?.model || '?'})` : u.value);
      return used.length ? `${used.length} different:\n` + used.slice(0, 150).map(u => `${say(u)}: ${u.count}`).join('\n') : 'None.';
    }
    const { found } = findMatches(p, q, scope, isSp());
    return found.length ? `${found.length} items:\n` + found.slice(0, 100).map(f => (['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints'].includes(f.kind) ? itemLine(p, f.uid) : `${f.uid} ${f.kind} ${quoted(oneOf(p, f.uid)?.name || oneOf(p, f.uid)?.text || '', 60)}`)).join('\n') : 'No item has it.';
  },
};
COMMANDS.find_replace = {
  about: 'replaces a model, a texture, a color or a text by another one in all the items of the project that have it, or only in some. editor_action find_in_project shows what there is',
  args: { ...FIND, from: ['any!', FIND.from[1]], to: ['any!', 'what goes in its place, said the same way'], keep_base: ['yes', 'model: the bottom stays at the same height (true)'] },
  async run(c, a) {
    const { q, scope } = search(c, a, 'find_replace'), p = c.p, ctx = {};
    if (q.type === 'text') q.repl = String(a.to);
    else if (q.type === 'color') { if (!HEX.test(a.to)) throw new AiError('find_replace: to is a color, as "#00ff00".'); q.to = hexRgb(a.to); }
    else if (q.type === 'texture') {
      const [txd, name] = String(a.to).split('/'), tex = name && (await texturesReady(c.job)).find(txd, name);
      if (!tex) throw new AiError(`find_replace: there is no texture ${JSON.stringify(a.to)}. Take one from find_textures, as "txd/name".`);
      q.to = { model: tex.model ?? -1, txd: tex.txd, texture: tex.name };
    } else {
      if (!Number.isInteger(a.to)) throw new AiError('find_replace: to is a number.');
      if (q.type === 'carColor' && !(a.to >= 0 && a.to <= (isSp() ? 126 : 255))) throw new AiError(`find_replace: the colors of the vehicles go from 0 to ${isSp() ? 126 : 255}.`);
      q.to = a.to;
    }
    if (q.type === 'model') {
      if (!idFits(q.kind, q.to)) throw new AiError(`find_replace: ${q.to} is not a model for ${a.kind || 'objects'}. Use find_models.`);
      await loadModels([q.to], c.job, true);
      if (q.kind === 'objects') {
        ctx.slots = (await app.models.slots(q.to).catch(() => null))?.length ?? null;
        if (a.keep_base !== false && p.objects.some(o => o.model === q.from)) { await loadModels([q.from], c.job, true); ctx.lift = liftFor(app.models.ready.get(q.from)?.userData?.box, app.models.ready.get(q.to)?.userData?.box); }
      }
    }
    if (!targetReady(q)) throw new AiError('find_replace: from is empty.');
    const { found, changing, kept } = findMatches(p, q, scope, isSp()), shut = changing.filter(m => shutOf(c.draft.live, [m.uid]).length), go = changing.filter(m => !shut.includes(m));
    if (!found.length) throw new AiError(`find_replace: no item has ${JSON.stringify(a.from)}.`);
    if (kept) c.note(`${kept} pieces of rooms, terrains or paths stay as they are: change those with the command that made them`);
    if (shut.length) c.note(`${shut.length} items the user locked or hid stay as they are`);
    if (!go.length) { c.note('nothing else to change'); return []; }
    const uids = go.filter(m => m.kind !== 'doors').map(m => m.uid);
    p.updateItems('find_replace', uids, (o) => replaceIn(p.kindOf(o.uid), o, q, ctx));
    const doors = go.filter(m => m.kind === 'doors');
    for (const m of doors) replaceIn('doors', oneOf(p, m.uid), q, ctx);
    if (doors.length) c.note(`${doors.length} entrances changed`);
    return uids;
  },
};

// ---------------------------------------------------------------------------------------------- the map list
const CATS = { vehicles: 'vehicles', people: 'actors', pickups: 'pickups', checkpoints: 'checkpoints', map_icons: 'mapIcons', '3d_texts': 'labels', areas: 'areas', world_limits: 'bounds', start: 'spawns', water: 'waters', objects: 'objects', textured_objects: 'objectsTex', written_objects: 'objectsText' };
const onOff = (set, uids, on) => { for (const u of uids) if (on) set.add(u); else set.delete(u); };
COMMANDS.organize = {
  about: 'the map list of the editor: names and layers for the items, what is hidden or locked in the editor, the name of a group. It changes nothing in the game nor in the export. editor_action map_list shows it',
  args: {
    items: ['items', 'of which items: name, layer, hide and lock are for them'], name: ['text', 'the name each one has in the list ("": none)'], layer: ['text', 'puts them in this layer, made when there is none ("": in no layer)'], hide: ['yes', 'hidden in the editor (false: shown)'], lock: ['yes', 'locked: clicks go through them (false: unlocked)'],
    categories: ['any', `the same hide and lock for whole categories, as a list: ${Object.keys(CATS).join(', ')}`], layers: ['list', 'changes layers: [{ "name": "Trees", "rename": "Forest", "hide": true, "lock": false, "delete": true }]; one that does not exist is made'],
    group: ['text', 'the name or the id of a group'], group_name: ['text', 'its new name'], show_all: ['yes', 'shows everything that is hidden'],
  },
  run(c, a) {
    const L = c.p.list, uids = a.items === undefined ? [] : c.pick(a.items, { attached: true, shut: true }).filter(u => MAP_KINDS.includes(c.p.kindOf(u))), did = [];
    if (a.items !== undefined && !uids.length) throw new AiError('organize: these items are not on the map list.');
    if (a.items === undefined && (a.name !== undefined || a.layer !== undefined)) throw new AiError('organize: say the items for the name or the layer.');
    if (a.show_all) { L.showAll(); did.push('everything is shown'); }
    for (const [i, l] of (a.layers || []).entries()) {
      checkArgs(`organize, layer ${i + 1}`, { name: ['text!', 'its name'], rename: ['text', ''], hide: ['yes', ''], lock: ['yes', ''], delete: ['yes', ''] }, l);
      let one = L.layers.find(x => fold(x.name) === fold(l.name));
      if (!one && l.delete) throw new AiError(`organize: there is no layer ${JSON.stringify(l.name)}.`);
      if (l.delete) { L.removeLayer(one.id); did.push(`layer ${one.name} deleted (its items stay)`); continue; }
      one ||= L.addLayer(l.name);
      if (l.rename?.trim()) one.name = l.rename.trim().slice(0, 60);
      if (l.hide !== undefined) one.hidden = l.hide;
      if (l.lock !== undefined) one.locked = l.lock;
      did.push(`layer ${one.name}${one.hidden ? ', hidden' : ''}${one.locked ? ', locked' : ''}`);
    }
    if (a.layer !== undefined) {
      const name = a.layer.trim(), one = name && (L.layers.find(x => fold(x.name) === fold(name)) || L.addLayer(name));
      L.moveToLayer(uids, one ? one.id : null);
      did.push(one ? `${uids.length} items in the layer ${one.name}` : `${uids.length} items in no layer`);
    }
    if (a.name !== undefined) { for (const [i, u] of uids.entries()) L.rename(u, a.name && uids.length > 1 ? `${a.name} ${i + 1}` : a.name); did.push(`${uids.length} named`); }
    const cats = a.categories === undefined ? [] : [].concat(a.categories).map(k => { if (!CATS[k]) throw new AiError(`organize: ${JSON.stringify(k)} is not a category. They are ${Object.keys(CATS).join(', ')}.`); return CATS[k]; });
    if ((a.hide !== undefined || a.lock !== undefined) && !uids.length && !cats.length) throw new AiError('organize: hide and lock take items or categories.');
    if (a.hide !== undefined) { onOff(L.hidden, uids, a.hide); onOff(L.hiddenCats, cats, a.hide); did.push(a.hide ? 'hidden' : 'shown'); }
    if (a.lock !== undefined) { onOff(L.locked, uids, a.lock); onOff(L.lockedCats, cats, a.lock); did.push(a.lock ? 'locked' : 'unlocked'); }
    let out = [];
    if (a.group_name !== undefined) {
      const g = c.p.objects.find(o => o.group && (o.group.id === a.group || fold(o.group.name) === fold(a.group)))?.group, name = a.group_name.replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!g) throw new AiError(`organize: there is no group ${JSON.stringify(a.group ?? '')}.`);
      if (!name) throw new AiError('organize: group_name is empty.');
      if (builtKind(g) && nameTaken(c.p, name, g.id)) throw new AiError(`organize: something else already has the name ${JSON.stringify(name)}.`);
      out = c.p.objects.filter(o => o.group?.id === g.id).map(o => o.uid);
      if (builtKind(g)) renameBuilt(c.p, g.id, name); else c.p.updateItems('organize', out, (o) => { o.group = { ...o.group, name }; });
    }
    if (!did.length && !out.length) throw new AiError('organize: say what to change.');
    if (did.length) c.note(did.join('; '));
    return out;
  },
};
ACTIONS.map_list = {
  about: 'the map list: the layers with their items, what has a name of its own, what is hidden or locked, the groups', look: true, args: {},
  run() {
    const p = seen(), L = p.list, word = (o) => (o.hidden ? ', hidden' : '') + (o.locked ? ', locked' : ''), cat = (s) => [...s].map(k => Object.entries(CATS).find(e => e[1] === k)?.[0] || k).join(', '), groups = new Map();
    for (const o of p.objects) if (o.group?.id) { const g = groups.get(o.group.id) || { name: o.group.name, n: 0 }; g.n++; groups.set(o.group.id, g); }
    const few = (set) => [...set].filter(u => p.find(u)).slice(0, 60).join(' ');
    return [
      L.layers.length ? 'Layers:\n' + L.layers.map(l => { const of = [...L.layerOf].filter(([u, id]) => id === l.id && p.find(u)).map(e => e[0]); return `  ${quoted(l.name)}${word(l)}: ${of.length} items${of.length ? `: ${of.slice(0, 40).join(' ')}` : ''}`; }).join('\n') : 'No layers.',
      groups.size ? 'Groups:\n' + [...groups].slice(0, 80).map(([id, g]) => `  ${quoted(g.name)} (${id}): ${g.n} objects`).join('\n') : 'No groups.',
      L.names.size && `Names: ${[...L.names].filter(([u]) => p.find(u)).slice(0, 80).map(([u, n]) => `${u} ${quoted(n)}`).join('; ')}`, few(L.hidden) && `Hidden: ${few(L.hidden)}`, few(L.locked) && `Locked: ${few(L.locked)}`,
      L.hiddenCats.size && `Hidden categories: ${cat(L.hiddenCats)}`, L.lockedCats.size && `Locked categories: ${cat(L.lockedCats)}`,
    ].filter(Boolean).join('\n');
  },
};

// ---------------------------------------------------------------------------------------------- the options of the project and the diagnosis
COMMANDS.project_options = {
  about: 'options of a Multiplayer project: the server it is for, and joining the lines of the removed buildings', only: 'mp',
  args: { server: ['open.mp|sa-mp', 'which server the project is made for'], join_removals: ['yes', 'true: removed buildings of the same model go in one line of the code, with a radius'] },
  run(c, a) {
    if (a.server === undefined && a.join_removals === undefined) throw new AiError('project_options: say what to change.');
    if (a.server) { c.p.server = a.server === 'sa-mp' ? 'samp' : 'omp'; c.note(`the project is for ${a.server}`); }
    if (a.join_removals !== undefined) { c.p.joinRemovals = a.join_removals; c.note(`the lines of the removed buildings are ${a.join_removals ? 'joined' : 'one for each building'}`); }
    return [];
  },
};

const LEVEL = { errors: 'level:error', warnings: 'level:warn', hints: 'level:hint' };
COMMANDS.diagnosis = {
  about: 'what the diagnosis found (query_map problems lists it, with the kind of each one): corrects it when the editor knows how, marks it as ok, or turns a kind off in this project',
  args: { do: ['fix|ok|not_ok|off|on!', ''], kind: ['text!', 'the kind, as query_map problems writes it in [ ]; for off and on also errors, warnings or hints'], items: ['items', 'fix and ok: only these of its items'] },
  async run(c, a) {
    const p = c.p, kind = LEVEL[a.kind] || a.kind.replace(/^\[|\]$/g, '');
    p.diag ||= { off: {}, ok: {} };
    if (a.do === 'on' || a.do === 'not_ok') { const of = a.do === 'on' ? p.diag.off : p.diag.ok; if (!Object.hasOwn(of, kind)) throw new AiError(`diagnosis: ${JSON.stringify(a.kind)} is not ${a.do === 'on' ? 'off' : 'marked as ok'} in this project.`); delete of[kind]; c.note(`${kind} shows again`); return []; }
    const list = issuesOf(p, sceneOf(p)), mine = list.filter(i => i.kind === kind);
    if (a.do === 'off') { if (!mine.length && !LEVEL[a.kind]) throw new AiError(`diagnosis: there is no ${JSON.stringify(a.kind)} now. The kinds: ${[...new Set(list.map(i => i.kind))].join(', ') || 'none'}.`); p.diag.off[kind] = mine[0]?.text || a.kind; c.note(`${kind} is off in this project`); return []; }
    if (!mine.length) throw new AiError(`diagnosis: there is no ${JSON.stringify(a.kind)} now. The kinds: ${[...new Set(list.map(i => i.kind))].join(', ') || 'none'}.`);
    const only = a.items === undefined ? null : new Set(c.pick(a.items, { attached: true })), did = [];
    for (const is of mine) {
      const uids = only ? is.uids.filter(u => only.has(u)) : is.uids;
      if (only && !uids.length) continue;
      if (a.do === 'ok') { putOk(p, is, uids); did.push(`marked as ok: ${is.uids.length ? `${uids.length} items` : kind}`); continue; }
      if (kind === 'coplanar') { did.push(...await COMMANDS.separate_faces.run(c, { items: uids })); continue; }
      if (!is.fix) throw new AiError(`diagnosis: the editor has no ready correction for this. ${is.text}`);
      const was = new Map(uids.map(u => [u, JSON.stringify(p.find(u))])), free = uids.filter(u => !shutOf(c.draft.live, [u]).length);
      is.fix.run(new Set(free));
      did.push(...uids.filter(u => JSON.stringify(p.find(u)) !== was.get(u)));
    }
    if (a.do === 'ok') { c.note(did.join('; ') || 'nothing to mark'); return []; }
    if (!did.length) throw new AiError('diagnosis: nothing changed: these items are locked or hidden by the user, or are not the ones it corrects.');
    return did;
  },
};
ACTIONS.diagnosis_always = {
  about: 'kinds of issue turned off in this computer, in all the projects (for one project: the command diagnosis)', args: { do: ['list|off|on!', ''], kind: ['text', 'the kind, as query_map problems writes it in [ ], or errors, warnings, hints'] },
  look: (a) => a.do === 'list', ask: (a) => (a.do === 'off' && a.kind ? t('A IA quer desligar um tipo de aviso do diagnóstico em todos os projetos deste computador.') : ''),
  run(a) {
    const off = offAlways(), kind = LEVEL[a.kind] || String(a.kind || '').replace(/^\[|\]$/g, '');
    if (a.do === 'list') return Object.entries(off).map(([k, v]) => `[${k}] ${quoted(v, 120)}`).join('\n') || 'None.';
    if (!kind) throw new AiError('diagnosis_always: say the kind.');
    if (a.do === 'on' && !Object.hasOwn(off, kind)) throw new AiError(`diagnosis_always: ${JSON.stringify(a.kind)} is not off.`);
    const now = a.do === 'on' ? [] : issuesOf(app.project), found = now.find(i => i.kind === kind);
    if (a.do === 'off' && !found && !Object.values(LEVEL).includes(kind)) throw new AiError(`diagnosis_always: there is no ${JSON.stringify(a.kind)} now. The kinds: ${[...new Set(now.map(i => i.kind))].join(', ') || 'none'}; or ${Object.keys(LEVEL).join(', ')}.`);
    setOffAlways(kind, a.do === 'on' ? null : found?.text || a.kind);
    return a.do === 'on' ? 'It shows again.' : 'It is off in all the projects.';
  },
};

// ---------------------------------------------------------------------------------------------- reference images and points
const between = (a, k, lo, hi, what) => { if (a[k] !== undefined && !(a[k] >= lo && a[k] <= hi)) throw new AiError(`${what}: ${k} goes from ${lo} to ${hi}.`); return a[k]; };
COMMANDS.reference_image = {
  about: 'a picture of the user to build from (a plan, a photo): lying on the map, or over the screen. It never goes to the game. editor_action references lists them',
  args: {
    image: ['text', 'the name or the id of one that is there; without it, a new one is made from file'], file: ['text', `a picture, png, jpg, webp, bmp or gif: ${FILE_ABOUT}`], name: ['text', ''], show: ['ground|camera', 'lying on the map, or fixed on the screen (ground)'],
    at: ['xy', 'ground: the place of its middle; without z, on the ground'], width: ['number', 'ground: meters, 0.1 to 12000 (100)'], rz: ['number', 'ground: degrees'], fit: ['list', 'ground: two points of the picture and where they are on the map: [{ "pixel": [120, 80], "at": [x, y] }, { ... }]; it gives the place, the size and the turn'],
    opacity: ['number', '0.05 to 1 (0.6)'], camera: ['save|forget', 'camera: keeps in it the place the camera of the user is in now, from where it fits the map (go_to with image goes back there)'], on_top: ['yes', 'ground: drawn over everything'], hide: ['yes', ''], lock: ['yes', 'clicks go through it'],
    offset: ['any', 'camera: [x, y] from the middle of the screen, in % (-100 to 100)'], scale: ['number', 'camera: its size in %, 10 to 400 (100)'], fov: ['number', 'camera: the field of view, 10 to 120'], delete: ['yes', ''],
  },
  async run(c, a) {
    const p = c.p, list = p.refImages, W = 'reference_image';
    let img = a.image !== undefined ? named(list, a.image, W) : null;
    if (!img && !a.file) throw new AiError(`${W}: say image (one that is there) or file (a new one). There are: ${list.map(r => JSON.stringify(r.name)).join(', ') || 'none'}.`);
    if (a.delete) { p.refImages = list.filter(r => r.id !== img.id); c.note(`the reference image ${img.name} goes away`); return []; }
    for (const [k, lo, hi] of [['width', 0.1, 12000], ['opacity', 0.05, 1], ['scale', 10, 400], ['fov', 10, 120]]) between(a, k, lo, hi, W);
    if (a.file) {
      if (!img && list.length >= MAX_IMAGES) throw new AiError(`${W}: a project has up to ${MAX_IMAGES} reference images.`);
      const [file] = await userFiles(W, [{ path: a.file, kind: 'picture' }], c.job), pic = await readPicture(file).catch(() => null);
      if (!pic) throw new AiError(`${W}: ${nameOf(a.file)} is not a picture the editor can read.`);
      const id = putRefPic(pic.url, pic.width, pic.height);
      if (img) img = { ...img, pic: id };
      else {
        const q = a.at || (a.fit ? a.fit[0]?.at : null) || (() => { const d = app.vp.camera.position.clone().add(app.vp.fly.direction().multiplyScalar(60)); return [d.x, d.y]; })();
        img = newRefImage(id, a.name || nameOf(a.file).replace(/\.[^.]+$/, ''), { x: q[0], y: q[1], z: 0 }, a.width || 100);
        a = { ...a, at: a.at || [q[0], q[1]] };
      }
    }
    const set = { ...(a.name?.trim() ? { name: a.name.trim() } : {}), ...(a.show ? { mode: a.show } : {}), ...(a.width ? { w: a.width } : {}), ...(a.rz !== undefined ? { rz: ((a.rz % 360) + 540) % 360 - 180 } : {}), ...(a.opacity ? { opacity: a.opacity } : {}), ...(a.on_top !== undefined ? { top: a.on_top } : {}),
      ...(a.hide !== undefined ? { hidden: a.hide } : {}), ...(a.lock !== undefined ? { locked: a.lock } : {}), ...(a.scale ? { scale: a.scale } : {}), ...(a.fov ? { fov: a.fov } : {}),
      ...(a.camera === 'save' ? { cam: { x: app.vp.camera.position.x, y: app.vp.camera.position.y, z: app.vp.camera.position.z, yaw: app.vp.fly.yaw, pitch: app.vp.fly.pitch } } : a.camera ? { cam: null } : {}) };
    if (a.offset !== undefined) { const o = [].concat(a.offset); if (o.length !== 2 || !o.every(v => Number.isFinite(v) && Math.abs(v) <= 100)) throw new AiError(`${W}: offset is [x, y], from -100 to 100.`); [set.ox, set.oy] = o; }
    if (a.fit) {
      for (const [i, f] of a.fit.entries()) checkArgs(`${W}, point ${i + 1}`, { pixel: ['xy!', '[x, y] in the picture, from its top left corner'], at: ['xy!', 'the same point on the map'] }, f);
      const pic = refPicOf(img.pic);
      if (a.fit.length !== 2) throw new AiError(`${W}: fit takes two points.`);
      if (a.fit.some(f => f.pixel[0] < 0 || f.pixel[1] < 0 || f.pixel[0] > pic.width || f.pixel[1] > pic.height)) throw new AiError(`${W}: the picture has ${pic.width} x ${pic.height} pixels (a file bigger than 2048 is made smaller).`);
      const xy = (q) => ({ x: q[0], y: q[1] }), got = fitTwoPoints(img, a.fit[0].pixel, a.fit[1].pixel, xy(a.fit[0].at), xy(a.fit[1].at));
      if (!got) throw new AiError(`${W}: the two points are too close to each other.`);
      Object.assign(set, got);
    }
    if (a.at || a.fit) {
      const x = a.fit ? set.x : a.at[0], y = a.fit ? set.y : a.at[1];
      let z = a.at?.[2];
      if (z === undefined) { await c.land.load([[x, y]], 2, c.job); const g = c.land.at(x, y); z = g ? (g.water ?? g.z) + 0.15 : img.z; }
      Object.assign(set, { x, y, z });
    }
    if (!Object.keys(set).length && !a.file) throw new AiError(`${W}: say what to change.`);
    const next = { ...img, ...set };
    p.refImages = list.some(r => r.id === img.id) ? list.map(r => (r.id === img.id ? next : r)) : [...list, next];
    const [w, h] = refSize(next);
    c.note(`reference image ${JSON.stringify(next.name)}: ${next.mode === 'camera' ? 'on the screen' : `${num(w)} x ${num(h)} m at ${at3(next)}, rz ${num(next.rz, 1)}`}`);
    return [];
  },
};
ACTIONS.references = {
  look: (a) => a.do === 'list',
  about: 'the reference points (named places of the editor, the same in all the projects) and the reference images: list them, or add, change and delete a point (images: the command reference_image)',
  args: { do: ['list|add|change|delete!', ''], point: ['text', 'change, delete: its name or id'], name: ['text', ''], at: ['xy', '[x, y, z]; without z, on the ground'], color: ['text', '"#rrggbb"'], hide: ['yes', 'not drawn on the map'] },
  async run(a, job) {
    if (a.do === 'list') {
      const p = seen();
      return `Points:\n${refPoints().map(r => `  ${quoted(r.name)} (${r.id}) at ${at3(r)}, ${r.color}${r.hidden ? ', hidden' : ''}`).join('\n') || '  none'}\nImages:\n` + (p.refImages.map(r => { const [w, h] = refSize(r), pic = refPicOf(r.pic); return `  ${quoted(r.name)} (${r.id}): ${r.mode === 'camera' ? `on the screen, offset ${r.ox}, ${r.oy} %, scale ${r.scale} %, field of view ${r.fov}` : `${num(w)} x ${num(h)} m at ${at3(r)}, rz ${r.rz}`}; ${pic?.width} x ${pic?.height} pixels, opacity ${r.opacity}${r.hidden ? ', hidden' : ''}${r.locked ? ', locked' : ''}`; }).join('\n') || '  none');
    }
    if (a.color && !HEX.test(a.color)) throw new AiError('references: color is "#rrggbb".');
    let at = null;
    if (a.at) {
      let z = a.at[2];
      if (z === undefined) { const { Land } = await import('./land.js'), land = Land.of(seen()); await land.load([a.at], 2, job); const g = land.at(a.at[0], a.at[1]); if (!g) throw new AiError('references: there is no ground there: say z.'); z = g.water ?? g.z; }
      at = { x: a.at[0], y: a.at[1], z };
    }
    if (a.do === 'add') { if (!a.name?.trim() || !at) throw new AiError('references: add takes a name and at.'); const r = addPoint(a.name.trim(), at, a.color); if (a.hide) changeRef(r, { hidden: true }); return `The point ${quoted(r.name)} is at ${at3(r)}.`; }
    const r = named(refPoints(), a.point ?? '', 'references');
    if (a.do === 'delete') { takeOff(r); return `The point ${quoted(r.name)} was deleted. Ctrl+Z brings it back.`; }
    const set = { ...(a.name?.trim() ? { name: a.name.trim() } : {}), ...(at || {}), ...(a.color ? { color: a.color } : {}), ...(a.hide !== undefined ? { hidden: a.hide } : {}) };
    if (!Object.keys(set).length) throw new AiError('references: say what to change.');
    changeRef(r, set);
    return `The point ${quoted(r.name)} is at ${at3(r)}${r.hidden ? ', hidden' : ''}.`;
  },
};
