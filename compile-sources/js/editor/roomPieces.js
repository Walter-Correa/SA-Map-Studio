// SPDX-License-Identifier: MPL-2.0
// Making a construction of the kit again without losing what was changed by hand in its pieces: the pieces the plan had and still has stay as
// they are on the map (moved, painted, with another model, or deleted), and only what the new plan changes goes out or comes in. Each piece keeps the
// place it was made at (group.k), so it is known wherever it was taken to. The plan and its pieces: editor/roomPlan.js.
// (Auto Criar arranges the pieces its own way: its places are in no plan, so its pieces also keep the look they were made with, group.l, and all of
// them give way to the ones of the plan the first time it is changed)
import { clonePlan, kitPieces, toPlan, toWorld, windowModel } from './roomPlan.js';
import { makeObject } from './project.js';
import { WALL_STYLES, wallModel, smallModel, bigModel, doorModel } from './autoInterior.js';

// What each model of the kit is, whatever its look
const SHAPE = new Map();
for (let i = 0; i < WALL_STYLES.length; i++) for (const [f, id] of [['w', wallModel(i)], ['s', smallModel(i)], ['b', bigModel(i)], ['n', windowModel(i)], ['d', doorModel(i)]]) SHAPE.set(id, f);
const r2 = (v) => +(+v || 0).toFixed(2) + 0;
const deg = (v) => { const d = +((((+v || 0) % 360) + 360) % 360).toFixed(1); return d >= 360 ? 0 : d; };
// it: a piece in the frame of the plan
export const pieceKey = (it) => [SHAPE.get(it.model) || it.model, r2(it.x), r2(it.y), r2(it.z), deg(it.rx), deg(it.ry), deg(it.rz)].join('|');
const lookOf = (it) => `${it.model}/${(it.materials || []).map(m => [m.index | 0, m.txd, m.texture, m.color].join(',')).join(';')}`;
// The items of a new construction, for the project: its pieces (on the map, each with its key k) in one group. The first one keeps the plan, with its own
// place in it, so the plan is found again wherever the construction goes. own: what every piece gets; build: how its model was made (a construction of one model)
export function constructionItems(plan, frame, pieces, { id, name, own = {}, build = null }) {
  const a = pieces[0], local = toPlan(frame, [a.x, a.y]);
  plan.at = [local[0], local[1], a.z - frame.z, (((a.rz - frame.yaw) % 360) + 360) % 360].map(v => Math.round(v * 1e4) / 1e4);
  const kept = clonePlan(plan);
  return pieces.map((it, i) => ({
    ...own, kind: 'objects', model: it.model, x: it.x, y: it.y, z: it.z, rx: it.rx || 0, ry: it.ry || 0, rz: it.rz || 0, materials: it.materials || [],
    group: { id, name, gen: { type: 'rooms', params: i ? {} : { plan: kept, ...(build ? { build } : {}) } }, src: 0, n: i, ...(it.k ? { k: it.k } : {}) },
  }));
}
// Is a piece at the place k says? (with some room: the pieces on the map have their numbers rounded)
const parse = (k) => { const [shape, ...n] = k.split('|'); return { shape, n: n.map(Number) }; };
const near = (a, b) => a.shape === b.shape && a.n.every((v, i) => (i < 3 ? Math.abs(v - b.n[i]) < 0.016 : Math.abs(((v - b.n[i] + 540) % 360) - 180) < 0.16));
export const atPlace = (k, it) => near(parse(k), parse(pieceKey(it)));
// The place, among the ones of the plan, where a piece that does not say its own is (null: none)
export function placeFinder(keys) {
  const list = [...keys].map(k => [k, parse(k)]);
  return (it) => { const p = parse(pieceKey(it)); return list.find(([, q]) => near(q, p))?.[0] || null; };
}
// The look in a few letters
export function lookKey(it) {
  let h = 5381;
  for (const c of lookOf(it)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
// Was the piece moved, painted or swapped since it was made? base: the looks of the plan it was made with
const touched = (base, f, o) => {
  const k = o.group?.k;
  if (!k) return false;                                            // (made by an older version: there is nothing to compare with)
  if (!atPlace(k, poseIn(f, o))) return true;
  return o.group.l ? o.group.l !== lookKey(o) : base.has(k) && base.get(k) !== lookOf(o);
};
const poseIn = (f, o) => { const [x, y] = toPlan(f, [o.x, o.y]); return { model: o.model, x, y, z: o.z - f.z, rx: o.rx, ry: o.ry, rz: (o.rz || 0) - f.yaw }; };

// from: the plan the construction was made with; to: the one it gets; objs: its pieces on the map; f: its frame; gone: the ones deleted by hand.
// Gives { keep: [uid], relook: [[uid, piece]], drop: [uid], add: [piece with k], gone: [k], lost } (the pieces in the frame of the plan; lost: how many
// changes made by hand go out with it)
export function mergePieces(from, to, objs, f, gone, have) {
  const base = new Map((from?.mode === 'kit' ? kitPieces(from, have).items : []).map(it => [pieceKey(it), lookOf(it)]));
  const pool = new Map(), out = { keep: [], relook: [], drop: [], add: [], gone: [], lost: 0 }, off = new Set(gone || []);
  const next = kitPieces(to, have).items.map(it => ({ ...it, k: pieceKey(it) })), find = placeFinder([...base.keys(), ...next.map(it => it.k)]);
  for (const o of objs) {
    if (o.group?.own) { out.keep.push(o.uid); continue; }       // (a copy the user made: it is in no plan)
    const k = o.group?.k || find(poseIn(f, o)) || '?' + o.uid;
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(o);
  }
  for (const it of next) {
    const k = it.k, o = pool.get(k)?.shift();
    if (o) { if (base.has(k) && base.get(k) !== lookOf(it)) out.relook.push([o.uid, it]); else out.keep.push(o.uid); }
    else if (off.has(k) && base.has(k)) out.gone.push(k);
    else out.add.push(it);
  }
  for (const list of pool.values()) for (const o of list) { out.drop.push(o.uid); if (touched(base, f, o)) out.lost++; }
  for (const k of off) if (!base.has(k)) out.lost++;
  return out;
}

// Where a piece on the map is in the plan with this frame
export function placeIn(frame, o) {
  const [x, y] = toPlan(frame, [o.x, o.y]), r4 = (v) => Math.round(v * 1e4) / 1e4;
  return { x: r4(x), y: r4(y), z: r4(o.z - frame.z), rz: r4((((o.rz || 0) - frame.yaw) % 360 + 360) % 360) };
}
// What was set by hand in a construction, for a piece of it that is new
export const sameOf = (o) => Object.fromEntries(['world', 'interior', 'streamDist', 'drawDist', 'areas', 'comment'].map(k => [k, o[k]]));
// The furniture at its new places (fit: from editor/roomRefit.js), inside a step of the project
export const fitUids = (fit) => (fit ? [...fit.move.keys(), ...fit.drop] : []);
export function putFurniture(p, frame, fit) {
  if (!fit) return;
  const out = new Set(fit.drop);
  p.objects = p.objects.filter(o => !out.has(o.uid));
  for (const o of p.objects) if (fit.move.has(o.uid)) { const w = toWorld(frame, { ...fit.move.get(o.uid) }); o.x = w.x; o.y = w.y; o.z = w.z; o.rz = w.rz; }
}
// The construction made again from its plan (m: from mergePieces; an: the piece that had the plan), inside a step of the project: the pieces that stay are the
// same items. Gives the uids of the new ones
export function putPieces(p, an, plan, frame, m) {
  const { id, name } = an.group, out = new Set(m.drop), look = new Map(m.relook);
  p.objects = p.objects.filter(o => !out.has(o.uid)).map(o => (look.has(o.uid) ? makeObject({ ...o, model: look.get(o.uid).model, materials: look.get(o.uid).materials || [] }) : o));
  const fresh = m.add.map(it => makeObject({ ...sameOf(an), comment: '', ...toWorld(frame, it), materials: it.materials || [], group: { id, name, k: it.k } }));
  p.objects.push(...fresh);
  const mine = p.objects.filter(o => o.group?.id === id);
  // (the piece that keeps the plan is one the plan made, when there is one)
  const keeper = mine.find(o => !o.group.own) || mine[0];
  if (!keeper) return [];
  const at = placeIn(frame, keeper);
  plan.at = [at.x, at.y, at.z, at.rz];
  const params = { plan: clonePlan(plan), ...(m.gone.length ? { gone: m.gone } : {}) };
  let n = 1;
  for (const o of mine) {
    const g = o.group;
    o.group = { id, name, gen: { type: 'rooms', params: o === keeper ? params : {} }, src: 0, n: o === keeper ? 0 : g.own ? 1e6 : n++, ...(g.own ? { own: true } : { k: g.k || pieceKey({ ...o, ...placeIn(frame, o) }) }) };
  }
  return fresh.map(o => o.uid);
}

// How many pieces are not as the plan makes them: moved, with another look, copied or deleted
export function changedPieces(plan, objs, f, gone, have) {
  if (plan.mode !== 'kit') return 0;
  const base = new Map(kitPieces(plan, have).items.map(it => [pieceKey(it), lookOf(it)]));
  let n = 0;
  for (const o of objs) {
    if (o.group?.own || touched(base, f, o)) n++;
  }
  return n + (gone || []).length;
}
