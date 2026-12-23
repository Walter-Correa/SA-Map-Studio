// SPDX-License-Identifier: MPL-2.0
// Find and replace (Project tab, beside the map list): what a search finds in the items of the project and what the replacement
// does to each one. One kind of search at a time:
//   model    the objects, vehicles, actors (skins) or pickups of one id take another one. editor/idChange.js does it as the inspector
//            does: the materials, the paintjob and the parts that fit go with the item, the rest waits for an id that takes them back.
//            Optionally an object keeps the bottom of its box at the same height (the new model may be taller or shorter).
//   texture  every texture swap (material) with that texture, at any index of any object, shows the new one; its color stays.
//   color    the colors of the materials (the tint of a texture, the letters and the background of a text), of the 3D texts,
//            the TextDraws and the GangZones. Only red, green and blue are compared and replaced: each one keeps its own opacity.
//            A color that cannot be seen (opacity 0, as "no color" of a material) is never found.
//   carColor the colors of the vehicles (color 1 and color 2), by their number.
//   text     every text the user writes that goes to the game (gameTexts): the texts of the materials, of the 3D texts and of the
//            TextDraws, the names of the races and the 3D texts of the entrances (Multiplayer only, as all of them); the messages and the
//            menus of the pickups and the checkpoints (Singleplayer only, as their actions); the messages of the actions of the areas and
//            the sequences of objectives (both modes: the objective of each step, the messages of its actions and the messages of the end).
//            The entrances (doors) are not items: ui/findReplace.js puts them in the same undo step as the items.
// Where: the whole project, the items selected, a layer of the map list, a group or an area (editor/areas.js).
// Nothing here touches the history: ui/findReplace.js applies the result as one step (Project.updateItems).
import * as THREE from 'three';
import { idOf, moveToId } from './idChange.js';
import { isText, parseColor, formatColor } from './materials.js';
import { menuText } from './project.js';
import { pointInArea, areaZ } from './areas.js';
import { moveRouteBy } from './moveRoute.js';

// The kinds of item each search looks at, by mode
export const MODEL_KINDS = ['objects', 'vehicles', 'actors', 'pickups'];
export function searchKinds(type, sp) {
  if (type === 'model') return MODEL_KINDS;
  if (type === 'texture') return ['objects'];
  if (type === 'carColor') return ['vehicles'];
  if (type === 'color') return sp ? ['objects'] : ['objects', 'labels', 'textDraws', 'gangZones'];
  if (type === 'text') return sp ? ['pickups', 'checkpoints', 'areas', 'sequences'] : ['objects', 'labels', 'textDraws', 'areas', 'races', 'doors', 'sequences'];
  return [];
}
// The searches (the same in both modes; searchKinds says what each one looks at in a mode)
export const searchTypes = () => ['model', 'texture', 'color', 'carColor', 'text'];

// ---------------------------------------------------------------------------------------------- colors
// rgb: 0xRRGGBB. The materials keep 0xAARRGGBB (a string); the 3D texts, TextDraws and GangZones 0xRRGGBBAA (a number)
const argb = (v) => { const u = parseColor(v); return { rgb: u & 0xFFFFFF, a: u >>> 24 }; };
const rgba = (v) => { const u = (Number(v) || 0) >>> 0; return { rgb: u >>> 8, a: u & 255 }; };
const withArgb = (v, rgb) => formatColor(((parseColor(v) & 0xFF000000) | rgb) >>> 0);
const withRgba = (v, rgb) => (((rgb << 8) | ((Number(v) >>> 0) & 255)) | 0);
export const rgbHex = (rgb) => '#' + (rgb >>> 0).toString(16).padStart(6, '0').slice(-6);
export const hexRgb = (hex) => parseInt(String(hex).replace('#', ''), 16) & 0xFFFFFF;

// The color fields of an item: [get, set] pairs on the item itself
function colorFields(kind, o) {
  const out = [];
  if (kind === 'objects') {
    for (const m of o.materials || []) {
      if (isText(m)) {
        out.push([() => argb(m.fontColor), (rgb) => { m.fontColor = withArgb(m.fontColor, rgb); }]);
        out.push([() => argb(m.backColor), (rgb) => { m.backColor = withArgb(m.backColor, rgb); }]);
      } else out.push([() => argb(m.color), (rgb) => { m.color = withArgb(m.color, rgb); }]);
    }
  } else if (kind === 'labels' || kind === 'gangZones') out.push([() => rgba(o.color), (rgb) => { o.color = withRgba(o.color, rgb); }]);
  else if (kind === 'textDraws') {
    for (const k of ['color', 'boxColor', 'backgroundColor']) {
      if (k === 'boxColor' && !o.useBox) continue;              // (the color of a box that is not drawn is not seen)
      out.push([() => rgba(o[k]), (rgb) => { o[k] = withRgba(o[k], rgb); }]);
    }
  }
  return out;
}
const seen = (c) => c.a > 0;

// ---------------------------------------------------------------------------------------------- what each item has
const textureKey = (m) => (String(m.txd) + '/' + String(m.texture)).toLowerCase();
const isSwap = (m) => !isText(m) && m.texture && !/^none$/i.test(String(m.texture));

// The texts of an item that go to the game: [get, set] pairs, each set keeping the limits of its field (as project.js makes it)
const oneLine = (s, max) => String(s).replace(/[\r\n\t]+/g, ' ').slice(0, max);
// The message of an action: any action of a pickup, a checkpoint or a menu option has one (Message, optional); in an area or a step of a
// sequence only Message and Chat message write one
function actionText(a, any) {
  if (!a || a.type === 'none' || (!any && a.type !== 'message' && a.type !== 'chat')) return [];
  return [[() => a.text || '', (s) => { a.text = String(s).slice(0, 200); }]];
}
function textFields(kind, o) {
  if (kind === 'objects') return (o.materials || []).filter(isText).map(m => [() => m.text || '', (s) => { m.text = s; }]);
  if (kind === 'labels' || kind === 'textDraws') return [[() => o.text || '', (s) => { o.text = s; }]];
  if (kind === 'pickups' || kind === 'checkpoints') {
    if (o.route) return [];                                        // (a point of a race has no action)
    const out = actionText(o.action, true), m = o.menu;
    if (m?.on) {
      out.push([() => m.title || '', (s) => { m.title = menuText(s).trim(); }]);
      for (const op of m.options || []) out.push([() => op.label || '', (s) => { op.label = menuText(s).trim(); }], ...actionText(op, true));
    }
    return out;
  }
  if (kind === 'areas') return (o.triggers || []).flatMap(tg => (tg.actions || []).flatMap(a => actionText(a, false)));
  if (kind === 'races') return [[() => o.name || '', (s) => { o.name = String(s).trim().slice(0, 40) || 'Corrida'; }]];
  if (kind === 'doors') {
    const m = o.mp;
    return m?.label ? [[() => m.labelOut || '', (s) => { m.labelOut = String(s).slice(0, 64); }], [() => m.labelIn || '', (s) => { m.labelIn = String(s).slice(0, 64); }]] : [];
  }
  if (kind === 'sequences') {
    return [...(o.steps || []).flatMap(st => [[() => st.text || '', (s) => { st.text = oneLine(s, 200); }],
      ...[...(st.onStart || []), ...(st.onEnd || [])].flatMap(a => actionText(a, false))]),
      [() => o.endText || '', (s) => { o.endText = oneLine(s, 200); }], [() => o.failText || '', (s) => { o.failText = oneLine(s, 200); }]];
  }
  return [];
}

// What the project uses of each search, for the lists to choose from: [{ value, label?, count }], the most used first
export function usedValues(project, type, kind, sp) {
  const count = new Map(), add = (k, n = 1) => count.set(k, (count.get(k) || 0) + n);
  const names = new Map();
  if (type === 'model') for (const o of project[kind] || []) add(idOf(kind, o));
  else if (type === 'texture') {
    for (const o of project.objects) for (const m of o.materials || []) if (isSwap(m)) { add(textureKey(m)); if (!names.has(textureKey(m))) names.set(textureKey(m), m); }
  } else if (type === 'carColor') {
    for (const v of project.vehicles) for (const c of [v.color1, v.color2]) if (Number.isInteger(c) && c >= 0) add(c);
  } else if (type === 'color') {
    for (const k of searchKinds('color', sp)) for (const o of project[k] || []) for (const [get] of colorFields(k, o)) { const c = get(); if (seen(c)) add(c.rgb); }
  }
  return [...count].map(([value, n]) => ({ value, count: n, ...(names.has(value) ? { txd: names.get(value).txd, texture: names.get(value).texture } : {}) }))
    .sort((a, b) => b.count - a.count || (typeof a.value === 'number' ? a.value - b.value : String(a.value).localeCompare(String(b.value))));
}

// ---------------------------------------------------------------------------------------------- where
// scope: { where: 'all' | 'selection' | 'layer' | 'group' | 'area', id, selection: [uids] }
export function scopeTest(project, scope) {
  const where = scope?.where || 'all';
  if (where === 'selection') { const s = new Set(scope.selection || []); return (kind, o) => s.has(o.uid); }
  if (where === 'layer') return (kind, o) => project.list.layerOf.get(o.uid) === scope.id;
  if (where === 'group') return (kind, o) => o.group?.id === scope.id;
  if (where === 'area') {
    const a = (project.areas || []).find(x => x.uid === scope.id);
    if (!a) return () => false;
    const [z0, z1] = areaZ(a);
    return (kind, o) => {
      if (kind === 'textDraws') return false;                      // (on the screen, not in a place)
      if (kind === 'gangZones') return pointInArea(a, (o.minx + o.maxx) / 2, (o.miny + o.maxy) / 2, (z0 + z1) / 2);
      if (kind === 'doors') return [o.out, o.in].some(s => s && pointInArea(a, s.x, s.y, s.z));
      return Number.isFinite(o.x) && pointInArea(a, o.x, o.y, o.z || 0);
    };
  }
  return () => true;
}

// ---------------------------------------------------------------------------------------------- the search
// q: { type, kind (model), from, to, find, repl, caseSens, whole }
// Returns what the search finds and, of it, what the replacement changes: { found: [{ uid, kind }], changing: [{ uid, kind }], kept }.
// (with no replacement chosen yet, nothing changes: the items found are shown on their own)
// kept: how many of them do not change because a construction tool makes them (rooms, terrain, pieces along a path): the tool would put its own
// finish back the next time it builds them again from its plan
export function findMatches(project, q, scope, sp) {
  const inScope = scopeTest(project, scope), found = [], changing = [], ready = targetReady(q);
  let kept = 0;
  const kinds = q.type === 'model' ? (MODEL_KINDS.includes(q.kind) ? [q.kind] : []) : searchKinds(q.type, sp);
  for (const kind of kinds) {
    for (const o of project[kind] || []) {
      if (!foundIn(kind, o, q) || !inScope(kind, o)) continue;
      found.push({ uid: o.uid, kind });
      if (ready && changesOf(kind, o, q)) { if (o.group?.gen) kept++; else changing.push({ uid: o.uid, kind }); }
    }
  }
  return { found, changing, ready, kept };
}

// The replacement is chosen
export function targetReady(q) {
  if (q.type === 'model' || q.type === 'color' || q.type === 'carColor') return Number.isInteger(q.to);
  if (q.type === 'texture') return !!(q.to && q.to.texture);
  if (q.type === 'text') return !!String(q.find ?? '');
  return false;
}

// How many fields of the item the search finds (the replacement is not looked at)
export function foundIn(kind, o, q) {
  if (q.type === 'model') return Number.isInteger(q.from) && idOf(kind, o) === q.from ? 1 : 0;
  if (q.type === 'texture') return kind === 'objects' && q.from ? (o.materials || []).filter(m => isSwap(m) && textureKey(m) === q.from).length : 0;
  if (q.type === 'carColor') return kind === 'vehicles' && Number.isInteger(q.from) ? (o.color1 === q.from ? 1 : 0) + (o.color2 === q.from ? 1 : 0) : 0;
  if (q.type === 'color') return Number.isInteger(q.from) ? colorFields(kind, o).filter(([get]) => { const c = get(); return seen(c) && c.rgb === q.from; }).length : 0;
  if (q.type === 'text') {
    const has = textTest(q);
    return has ? textFields(kind, o).filter(([get]) => has(get())).length : 0;
  }
  return 0;
}

function textTest(q) {
  const find = String(q.find ?? '');
  if (!find) return null;
  const f = q.caseSens ? find : find.toLowerCase(), norm = (s) => (q.caseSens ? s : s.toLowerCase());
  return q.whole ? (s) => norm(s) === f : (s) => norm(s).includes(f);
}

function textRule(q) {
  const find = String(q.find ?? '');
  if (!find) return null;
  if (q.whole) return (s) => ((q.caseSens ? s === find : s.toLowerCase() === find.toLowerCase()) ? String(q.repl ?? '') : s);
  const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), q.caseSens ? 'g' : 'gi');
  return (s) => s.replace(re, () => String(q.repl ?? ''));
}

// How many fields of the item the replacement changes (0: the item is not found)
export function changesOf(kind, o, q) {
  if (q.type === 'model') return Number.isInteger(q.from) && idOf(kind, o) === q.from && Number.isInteger(q.to) && q.to !== q.from ? 1 : 0;
  if (q.type === 'texture') {
    if (kind !== 'objects' || !q.from || !q.to) return 0;
    const to = (String(q.to.txd) + '/' + String(q.to.texture)).toLowerCase();
    return (o.materials || []).filter(m => isSwap(m) && textureKey(m) === q.from && (textureKey(m) !== to || (m.model | 0) !== (q.to.model | 0))).length;
  }
  if (q.type === 'carColor') {
    if (kind !== 'vehicles' || !Number.isInteger(q.from) || !Number.isInteger(q.to) || q.from === q.to) return 0;
    return (o.color1 === q.from ? 1 : 0) + (o.color2 === q.from ? 1 : 0);
  }
  if (q.type === 'color') {
    if (!Number.isInteger(q.from) || !Number.isInteger(q.to) || q.from === q.to) return 0;
    return colorFields(kind, o).filter(([get]) => { const c = get(); return seen(c) && c.rgb === q.from; }).length;
  }
  if (q.type === 'text') {
    const rule = textRule(q);
    if (!rule) return 0;
    return textFields(kind, o).filter(([get]) => { const s = get(); return rule(s) !== s; }).length;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------- the replacement
// ctx (model): { slots: material indices of the new object (null: not known), lift: z to add to an object (fitted height) }
export function replaceIn(kind, o, q, ctx = {}) {
  if (!changesOf(kind, o, q)) return;
  if (q.type === 'model') {
    moveToId(kind, o, q.to, kind === 'objects' ? ctx.slots ?? null : null);
    if (kind === 'objects' && ctx.lift && !o.attach) {
      const dz = ctx.lift(o);
      o.z = Math.round(((o.z || 0) + dz) * 10000) / 10000;
      moveRouteBy(o, (q) => ({ x: q.x, y: q.y, z: q.z + dz }));      // (its stops, or the target of an old movement, at the new height too)
    }
  } else if (q.type === 'texture') {
    const to = (String(q.to.txd) + '/' + String(q.to.texture)).toLowerCase();
    for (const m of o.materials || []) {
      if (!isSwap(m) || textureKey(m) !== q.from || (textureKey(m) === to && (m.model | 0) === (q.to.model | 0))) continue;
      m.model = q.to.model; m.txd = q.to.txd; m.texture = q.to.texture;
    }
  } else if (q.type === 'carColor') {
    if (o.color1 === q.from) o.color1 = q.to;
    if (o.color2 === q.from) o.color2 = q.to;
  } else if (q.type === 'color') {
    for (const [get, set] of colorFields(kind, o)) { const c = get(); if (seen(c) && c.rgb === q.from) set(q.to); }
  } else if (q.type === 'text') {
    const rule = textRule(q);
    for (const [get, set] of textFields(kind, o)) { const s = get(), r = rule(s); if (r !== s) set(r); }
  }
}

// The height to add to an object that takes another model so that the bottom of its box stays where it was. boxes: Box3 of the
// two models around their own origin (null: not known, nothing changes)
export function liftFor(fromBox, toBox) {
  if (!fromBox || !toBox || fromBox.isEmpty() || toBox.isEmpty()) return null;
  const D2R = Math.PI / 180, e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const bottom = (box, o) => {
    q.setFromEuler(e.set((o.rx || 0) * D2R, (o.ry || 0) * D2R, (o.rz || 0) * D2R, 'ZXY'));
    let min = Infinity;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyQuaternion(q);
      min = Math.min(min, v.z);
    }
    return min;
  };
  return (o) => bottom(fromBox, o) - bottom(toBox, o);
}
