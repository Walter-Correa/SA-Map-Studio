// SPDX-License-Identifier: MPL-2.0
// What the map list keeps of a project for the editor alone: the items and categories hidden or locked, the named layers,
// and the names given to items in the list. None of it goes into the export; it is saved with the project (Project.list)
// and each change is a step of the undo history (Project.touch). The panel lives in ui/mapList.js. The reference points older versions kept here
// (refs) are read only to pass to the settings of the editor (ui/refPoints.js); once passed, they are not saved again.
import { isText } from './materials.js';

// The kinds drawn on the map (the ones that can be hidden or locked)
export const MAP_KINDS = ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'waters', 'areas', 'bounds'];

// The category of an item in the list: the objects are split by what they carry (plain, retextured, with text)
export function categoryOf(kind, item) {
  if (kind !== 'objects') return kind;
  const mats = item?.materials;
  if (!mats?.length) return 'objects';
  return mats.some(isText) ? 'objectsText' : 'objectsTex';
}

const ID_RE = /^[\w-]{1,40}$/;
const uidList = (a) => (Array.isArray(a) ? a.filter(u => typeof u === 'string' && ID_RE.test(u)) : []);
const cleanName = (s, max = 60) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
const num = (v) => (Number.isFinite(+v) ? Math.round(+v * 10000) / 10000 : 0);
let seq = 0;
export const newListId = (p) => p + Date.now().toString(36) + (seq++).toString(36);

export class ListState {
  constructor(d = null) {
    d = d && typeof d === 'object' ? d : {};
    this.hidden = new Set(uidList(d.hidden));
    this.locked = new Set(uidList(d.locked));
    this.names = new Map(Object.entries(d.names || {}).filter(([u, n]) => ID_RE.test(u) && cleanName(n)).map(([u, n]) => [u, cleanName(n)]));
    this.hiddenCats = new Set(Array.isArray(d.hiddenCats) ? d.hiddenCats.filter(c => typeof c === 'string') : []);
    this.lockedCats = new Set(Array.isArray(d.lockedCats) ? d.lockedCats.filter(c => typeof c === 'string') : []);
    this.layers = (Array.isArray(d.layers) ? d.layers : [])
      .filter(l => l && ID_RE.test(l.id))
      .map(l => ({ id: l.id, name: cleanName(l.name) || 'Camada', hidden: !!l.hidden, locked: !!l.locked }));
    const ids = new Set(this.layers.map(l => l.id));
    this.layerOf = new Map(Object.entries(d.layerOf || {}).filter(([u, id]) => ID_RE.test(u) && ids.has(id)));
    this.refs = (Array.isArray(d.refs) ? d.refs : [])
      .filter(r => r && ID_RE.test(r.id) && [r.x, r.y, r.z].every(v => Number.isFinite(+v)))
      .map(r => ({ id: r.id, name: cleanName(r.name, 40) || 'Ponto', x: num(r.x), y: num(r.y), z: num(r.z) }));
  }

  // What is saved; the uids of items that no longer exist are left out (alive: the uids of the project)
  toJSON(alive = null) {
    const keep = (u) => !alive || alive.has(u);
    const out = {};
    const hidden = [...this.hidden].filter(keep), locked = [...this.locked].filter(keep);
    if (hidden.length) out.hidden = hidden;
    if (locked.length) out.locked = locked;
    const names = [...this.names].filter(([u]) => keep(u));
    if (names.length) out.names = Object.fromEntries(names);
    if (this.hiddenCats.size) out.hiddenCats = [...this.hiddenCats];
    if (this.lockedCats.size) out.lockedCats = [...this.lockedCats];
    if (this.layers.length) out.layers = this.layers.map(l => ({ ...l }));
    const layerOf = [...this.layerOf].filter(([u]) => keep(u));
    if (layerOf.length) out.layerOf = Object.fromEntries(layerOf);
    if (this.refs.length) out.refs = this.refs.map(r => ({ ...r }));
    return out;
  }

  layer(uid) {
    const id = this.layerOf.get(uid);
    return id ? this.layers.find(l => l.id === id) || null : null;
  }

  isHidden(uid, cat) { return this.hidden.has(uid) || this.hiddenCats.has(cat) || !!this.layer(uid)?.hidden; }
  isLocked(uid, cat) { return this.locked.has(uid) || this.lockedCats.has(cat) || !!this.layer(uid)?.locked; }
  // Something is hidden at all (the "Show all" button and Alt+H have something to do)
  get anyHidden() { return this.hidden.size > 0 || this.hiddenCats.size > 0 || this.layers.some(l => l.hidden); }
  get anyLocked() { return this.locked.size > 0 || this.lockedCats.size > 0 || this.layers.some(l => l.locked); }

  showAll() {
    this.hidden.clear();
    this.hiddenCats.clear();
    for (const l of this.layers) l.hidden = false;
  }

  addLayer(name) {
    const l = { id: newListId('l'), name: cleanName(name) || 'Camada', hidden: false, locked: false };
    this.layers.push(l);
    return l;
  }
  removeLayer(id) {
    this.layers = this.layers.filter(l => l.id !== id);
    for (const [u, l] of [...this.layerOf]) if (l === id) this.layerOf.delete(u);
  }
  // id null: back to no layer
  moveToLayer(uids, id) {
    for (const u of uids) { if (id) this.layerOf.set(u, id); else this.layerOf.delete(u); }
  }
  rename(uid, name) {
    const n = cleanName(name);
    if (n) this.names.set(uid, n); else this.names.delete(uid);
  }

}

// "Ponto 3": one more than the highest number of the points named like that (the number may come first in the language)
export function nextName(names, pattern) {
  const [pre, post = ''] = pattern.split('\u0001');
  let n = 0;
  for (const s of names) {
    if (s.length < pre.length + post.length || !s.startsWith(pre) || !s.endsWith(post)) continue;
    const mid = s.slice(pre.length, s.length - post.length);
    if (/^\s*\d+\s*$/.test(mid)) n = Math.max(n, +mid);
  }
  return n + 1;
}
