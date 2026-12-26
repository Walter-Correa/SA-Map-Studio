// SPDX-License-Identifier: MPL-2.0
// What changed between two states of a project (a restore point and how it is now), item by item, and the way back: of everything, of some items or of one,
// always as one step of undo. An item brings along what it cannot be without: what it was attached to, the race of a point, the building that left the
// game's map when it became an object.
import { areaLinks } from './project.js';

export const ITEM_KINDS = ['objects', 'vehicles', 'actors', 'removed', 'vegRemoved', 'labels', 'pickups', 'gangZones', 'textDraws', 'checkpoints', 'mapIcons', 'spawns', 'races', 'waters', 'areas', 'bounds', 'sequences'];
const EXTRA_KEYS = ['world', 'retex', 'handling', 'weapons', 'drawDist', 'traffic', 'timecyc', 'gameZones', 'radar'];      // settings compared as a whole (the entrances go one by one)
const STATE_KEYS = ['cameras', 'server', 'joinRemovals', 'recordings', 'refImages', 'media'];
const SKIP = new Set(['uid', 'projectId', 'raw', 'nextx', 'nexty', 'nextz', 'hasNext', 'airAuto', 'waterAuto', 'lean', 'brush']);       // (worked out by the editor)
const EMPTY = (v) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

// Equal, not minding the order of the keys, the empty values and the last digits of a number
export function same(a, b) {
  if (a === b || (EMPTY(a) && EMPTY(b))) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-4;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !SKIP.has(k) && !same(a[k], b[k]));

// now and then: two Projects. Rows: { uid, kind, type: 'add' (it was not there), 'del' (it is gone) or 'chg', now, then, keys (what is different) }
export function compareProjects(now, then) {
  const rows = [];
  const lists = (kind, a, b) => {
    const was = new Map(b.map(o => [o.uid, o])), is = new Set(a.map(o => o.uid));
    for (const o of a) {
      const t = was.get(o.uid);
      if (!t) rows.push({ uid: o.uid, kind, type: 'add', now: o, then: null, keys: [] });
      else { const keys = changedKeys(o, t); if (keys.length) rows.push({ uid: o.uid, kind, type: 'chg', now: o, then: t, keys }); }
    }
    for (const t of b) if (!is.has(t.uid)) rows.push({ uid: t.uid, kind, type: 'del', now: null, then: t, keys: [] });
  };
  for (const k of ITEM_KINDS) lists(k, now[k] || [], then[k] || []);
  lists('doors', now.doors || [], then.doors || []);
  for (const key of EXTRA_KEYS) if (!same(now[key], then[key])) rows.push({ uid: 'set:' + key, kind: 'setting', type: 'chg', key, keys: [] });
  const a = now.statesNow(STATE_KEYS), b = then.statesNow(STATE_KEYS);
  for (const key of STATE_KEYS) if (!same(a[key], b[key])) rows.push({ uid: 'set:' + key, kind: 'setting', type: 'chg', key, keys: [] });
  return rows;
}

const near = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3;
const places = (o) => [o?.origin, o?.lod?.origin].filter(Boolean);
const partsOf = (o) => [o?.attach?.to, o?.route, o?.npc?.vehicle?.uid, o?.npc?.surf?.uid, ...(o?.npc?.points || []).flatMap(p => (p.acts || []).map(a => a.veh)), ...areaLinks(o)].filter(Boolean);

// The rows that go back together with these ones
export function withNeeded(rows, all) {
  const out = new Map(rows.map(r => [r.uid, r])), queue = [...rows], byUid = new Map(all.map(r => [r.uid, r]));
  const put = (r) => { if (r && !out.has(r.uid)) { out.set(r.uid, r); queue.push(r); } };
  const users = new Map(), gonePoints = new Map(), removed = all.filter(r => r.kind === 'removed' && r.type !== 'chg'), moved = all.filter(r => r.kind === 'objects' && r.type !== 'chg' && places(r.now || r.then).length);
  for (const n of all) {
    if (n.now) for (const u of partsOf(n.now)) { if (!users.has(u)) users.set(u, []); users.get(u).push(n); }
    if (n.type === 'del' && n.then.route) { if (!gonePoints.has(n.then.route)) gonePoints.set(n.then.route, []); gonePoints.get(n.then.route).push(n); }
  }
  while (queue.length) {
    const r = queue.pop();
    if (r.then) {
      for (const u of partsOf(r.then)) { const n = byUid.get(u); if (n?.type === 'del') put(n); }
      if (r.type === 'del' && r.kind === 'races') (gonePoints.get(r.uid) || []).forEach(put);
    }
    if (r.type === 'add') (users.get(r.uid) || []).forEach(put);       // what depends on an item that goes away
    // a building of the game: the object it became and its place, empty in the map, are one thing
    if (r.type === 'chg') continue;
    const mine = r.now || r.then;
    if (r.kind === 'objects' && places(mine).length) for (const n of removed) if (n.type === r.type && places(mine).some(p => near(p, n.now || n.then))) put(n);
    if (r.kind === 'removed') for (const n of moved) if (n.type === r.type && places(n.now || n.then).some(p => near(p, mine))) put(n);
  }
  return [...out.values()];
}

// Takes these rows back to how they were. Returns how many items and settings changed
export function restoreRows(p, then, rows, all, label) {
  const list = withNeeded(rows, all), items = [], extras = {}, states = {};
  const copy = (v) => JSON.parse(JSON.stringify(v));
  for (const r of list) {
    if (r.kind === 'setting') { if (EXTRA_KEYS.includes(r.key)) extras[r.key] = copy(then[r.key]); else states[r.key] = then.statesNow([r.key])[r.key]; continue; }
    if (r.kind === 'doors') {
      const doors = extras.doors || copy(p.doors), i = doors.findIndex(d => d.uid === r.uid);
      if (r.type === 'add') doors.splice(i, 1); else if (r.type === 'chg') doors[i] = copy(r.then); else doors.splice(then.doors.indexOf(r.then), 0, copy(r.then));
      extras.doors = doors;
      continue;
    }
    items.push(r.then ? { uid: r.uid, kind: r.kind, data: copy(r.then), ...(r.type === 'del' ? { at: then[r.kind].indexOf(r.then) } : {}) } : { uid: r.uid, kind: null, data: null });
  }
  p.restoreStep(label, items, extras, states);
  return list.length;
}
