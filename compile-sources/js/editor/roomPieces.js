// SPDX-License-Identifier: MPL-2.0
// Making a construction of the kit again without losing what was changed by hand in its pieces: the pieces the plan had and still has stay as
// they are on the map (moved, painted, with another model, or deleted), and only what the new plan changes goes out or comes in. Each piece keeps the
// place it was made at (group.k), so it is known wherever it was taken to. The plan and its pieces: editor/roomPlan.js.
// (Auto Criar arranges the pieces its own way: its places are in no plan, so its pieces also keep the look they were made with, group.l, and all of
// them give way to the ones of the plan the first time it is changed)
import { kitPieces, toPlan, windowModel } from './roomPlan.js';
import { WALL_STYLES, wallModel, smallModel, bigModel, doorModel } from './autoInterior.js';

// What each model of the kit is, whatever its look
const SHAPE = new Map();
for (let i = 0; i < WALL_STYLES.length; i++) for (const [f, id] of [['w', wallModel(i)], ['s', smallModel(i)], ['b', bigModel(i)], ['n', windowModel(i)], ['d', doorModel(i)]]) SHAPE.set(id, f);
const r2 = (v) => +(+v || 0).toFixed(2) + 0;
const deg = (v) => { const d = +((((+v || 0) % 360) + 360) % 360).toFixed(1); return d >= 360 ? 0 : d; };
// it: a piece in the frame of the plan
export const pieceKey = (it) => [SHAPE.get(it.model) || it.model, r2(it.x), r2(it.y), r2(it.z), deg(it.rx), deg(it.ry), deg(it.rz)].join('|');
const lookOf = (it) => `${it.model}/${(it.materials || []).map(m => [m.index | 0, m.txd, m.texture, m.color].join(',')).join(';')}`;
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
