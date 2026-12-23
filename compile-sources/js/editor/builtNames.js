// SPDX-License-Identifier: MPL-2.0
// What the Build panel (Montar) made in a project: paths, repetitions, constructions and terrains, each one a group of objects with a name of its
// own. The models a terrain or a construction is made of have exactly the name of it, in the list of models and in their folders: they are named
// from here (ui/customModels.js syncModels), so a name changed, a terrain made again or an undo leaves the folders right by itself.
import { REPEAT_TYPES } from './builder.js';
import { furnitureOf } from './groupKeep.js';
import { t } from '../ui/i18n.js';

export const NAME_MAX = 40;
// The tab of Montar a group belongs to: 'path', 'repeat', 'rooms', 'terrain' (null: a group made by hand)
export const builtKind = (g) => { const k = g?.gen?.type; return ['path', 'rooms', 'terrain'].includes(k) ? k : REPEAT_TYPES.includes(k) ? 'repeat' : null; };

// The groups made there: [{ id, name, kind, uids }] (kind: only the ones of a tab)
export function builtGroups(p, kind = null) {
  const out = new Map();
  for (const o of p.objects) {
    const g = o.group, k = builtKind(g);
    if (!k || (kind && k !== kind)) continue;
    if (!out.has(g.id)) out.set(g.id, { id: g.id, name: g.name, kind: k, uids: [] });
    out.get(g.id).uids.push(o.uid);
  }
  return [...out.values()];
}
// All the items of one: a construction goes with its furniture
export function builtItems(p, id) {
  const one = p.objects.find(o => o.group?.id === id), furn = furnitureOf(p, one?.group);
  return p.objects.filter(o => o.group?.id === id || (furn && o.group?.id === furn)).map(o => o.uid);
}

// The name of the model of a piece: the one of what it is a piece of, with its place when there is more than one
export function pieceName(name, part = '', lod = false) {
  const end = part ? ' ' + part : '', whole = (n) => (lod ? t('{0} (LOD)', n + end) : n + end);
  return whole(name.slice(0, Math.max(8, NAME_MAX - (whole(name).length - name.length))).trimEnd());
}

// The models of the project that take their name from here: code of the model -> name
export function builtNames(p) {
  const own = new Map(p.ownModels.map(m => [m.id, m])), out = {};
  if (!own.size) return out;
  const groups = new Map();
  for (const o of p.objects) {
    const k = o.group?.gen?.type;
    if (k !== 'terrain' && k !== 'rooms') continue;
    if (!groups.has(o.group.id)) groups.set(o.group.id, []);
    groups.get(o.group.id).push(o);
  }
  for (const list of groups.values()) {
    const g = list[0].group, terrain = g.gen.type === 'terrain';
    if (!terrain && !list.some(o => o.group.gen.params?.plan?.mode === 'model')) continue;
    for (const o of list) {
      const m = own.get(o.model), far = own.get(o.lod?.model);
      // (a terrain made by an older version: the place of the piece is in the name its model has)
      const part = !terrain || list.length < 2 ? '' : o.group.part?.replace('_', '-') || / (\d+-\d+)(?: \d+)?(?: \(|$)/.exec(m?.label || '')?.[1] || '';
      if (m && !(m.asset in out)) out[m.asset] = pieceName(g.name, part);
      if (far && !(far.asset in out)) out[far.asset] = pieceName(g.name, part, true);
    }
  }
  return out;
}

// Who has a name already: 'group' (another thing made in Montar), 'model' (a model the project uses that is not of this one), or '' (it is free)
export function nameTaken(p, name, id = null) {
  const same = (a) => String(a || '').trim().toLowerCase() === name.trim().toLowerCase();
  if (builtGroups(p).some(g => g.id !== id && same(g.name))) return 'group';
  const mine = builtNames(p);
  return p.usedModels().some(m => same(m.label) && !(m.asset in mine)) ? 'model' : '';
}
// A name like this one that nothing has
export function freeName(p, name, id = null) {
  if (!nameTaken(p, name, id)) return name;
  const base = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) if (!nameTaken(p, `${base} ${n}`, id)) return `${base} ${n}`;
}
// A new name for one (a construction gives it to its furniture too), in one step
export function renameBuilt(p, id, name) {
  const one = p.objects.find(o => o.group?.id === id), furn = furnitureOf(p, one?.group), was = one?.group.name;
  if (!one || was === name) return;
  p.updateItems(t('Renomear "{0}"', was), p.objects.filter(o => o.group?.id === id || (furn && o.group?.id === furn)).map(o => o.uid),
    (o) => { o.group = { ...o.group, name: o.group.id === id ? name : t('Móveis de {0}', name) }; });
}
// Copies of a whole construction or terrain (items, with their new groups) get names of their own
export function nameCopies(p, items) {
  const names = new Map(), taken = new Set();
  for (const it of items) {
    const g = it.group;
    if (!builtKind(g) || g.own) continue;
    if (!names.has(g.id)) {
      let name = freeName(p, g.name, g.id);
      while (taken.has(name)) name = name.replace(/(\d+)$|$/, (m) => (m ? +m + 1 : ' 2'));
      taken.add(name); names.set(g.id, name);
    }
    it.group = { ...g, name: names.get(g.id) };
  }
}
