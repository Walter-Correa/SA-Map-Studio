// SPDX-License-Identifier: MPL-2.0
// Ctrl+D that repeats: after a copy is moved or turned, the next Ctrl+D (with the copy still selected) makes the new copy
// with the same move and turn from it, so a row of posts or a ring of chairs is a few key presses. An optional random
// variation (ranges of move and turn, with a seed: the same seed gives the same row) is added on top of each step
// without piling up. Each Ctrl+D is one undo step. The settings are the user's (ui/editTools.js keeps them).
import * as THREE from 'three';
import { quatOfItem } from './editor.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const YAW_ONLY = new Set(['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']);
// Kinds the step applies to (the checkpoints keep their own way of being copied, along the race)
const REPEATS = new Set(['objects', 'vehicles', 'actors', 'labels', 'pickups', 'mapIcons', 'spawns', 'areas']);

export const repeatSettings = {
  on: true,
  jitter: false,
  seed: 1,
  move: { x: 0, y: 0, z: 0 },   // ± meters
  turn: { x: 0, y: 0, z: 0 },   // ± degrees
};

const matrixOf = (o, kind) => new THREE.Matrix4().compose(new THREE.Vector3(+o.x || 0, +o.y || 0, +o.z || 0), quatOfItem(o, kind), new THREE.Vector3(1, 1, 1));
const sameMatrix = (a, b) => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < 1e-4);
const isIdentity = (m) => sameMatrix(m, new THREE.Matrix4());

// mulberry32: a small random generator that gives the same numbers for the same seed
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The pose written in an item: position and rotation (only the heading for the kinds that only turn around Z)
function poseOf(m, kind) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  const out = { x: round(p.x), y: round(p.y), z: round(p.z) };
  if (YAW_ONLY.has(kind)) {
    const f = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    let rz = Math.atan2(f.y, f.x) * R2D;
    rz = ((rz % 360) + 360) % 360;
    out.rz = round(rz > 359.99995 ? 0 : rz);
  } else {
    const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
    const deg = (v) => { let d = ((v * R2D % 360) + 360) % 360; if (d > 359.99995) d = 0; return round(d); };
    out.rx = deg(e.x); out.ry = deg(e.y); out.rz = deg(e.z);
  }
  return out;
}

// The variation of copy number k: an offset and a turn (around the item's own origin), the same for the same seed
function jitterOf(k) {
  const r = repeatSettings, g = rng((r.seed | 0) * 7919 + k * 104729);
  const pick = (range) => (Math.abs(+range || 0) > 0 ? (g() * 2 - 1) * Math.abs(+range) : (g(), 0));
  const off = new THREE.Vector3(pick(r.move.x), pick(r.move.y), pick(r.move.z));
  const turn = new THREE.Euler(pick(r.turn.x) * D2R, pick(r.turn.y) * D2R, pick(r.turn.z) * D2R, 'ZXY');
  return { off, quat: new THREE.Quaternion().setFromEuler(turn) };
}

// What the next copy of each selected item gets, when the selection is the last copies and there is a step to repeat:
// Map(uid of the item copied -> { pose, ideal, step }), or null for a plain copy in the same place
export function planRepeat(ed, items) {
  const chain = ed.dupChain;
  if (!repeatSettings.on || !chain || !items.length) return null;
  if (items.length !== chain.copies.length || items.some(s => !chain.copies.includes(s.uid))) return null;
  if (items.some(s => !REPEATS.has(s.kind) || s.item.attach?.to)) return null;
  const now = items.map(s => matrixOf(s.item, s.kind));
  let step, base;
  if (chain.step && items.every((s, i) => sameMatrix(now[i], chain.made.get(s.uid)))) {
    step = chain.step;                                         // untouched since the last Ctrl+D: the same step again
    base = items.map(s => chain.ideal.get(s.uid));
  } else {
    // moved or turned by the user: the new step. With the turning point on Origin, the same offset and a turn in place;
    // with another turning point (center, base, a point), the same turn around it (rings, spirals)
    base = now;
    const src = items.map(s => chain.src.get(s.uid));
    if ((ed.pivotMode || 'origin') !== 'origin') step = { rigid: now[0].clone().multiply(src[0].clone().invert()) };
    else step = { delta: centerOf(now).sub(centerOf(src)), rot: quatOf(now[0]).multiply(quatOf(src[0]).invert()) };
  }
  if (step.rigid ? isIdentity(step.rigid) : step.delta.length() < 1e-5 && step.rot.angleTo(new THREE.Quaternion()) < 1e-6) return null;
  const ideals = applyStep(step, base);
  const jit = repeatSettings.jitter ? jitterOf(chain.n + 1) : null;
  const plan = new Map();
  plan.step = step;
  items.forEach((s, i) => {
    let m = ideals[i];
    if (jit) {
      const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      m.decompose(pos, q, sc);
      m = new THREE.Matrix4().compose(pos.add(jit.off), jit.quat.clone().multiply(q), sc);
    }
    plan.set(s.uid, { pose: poseOf(m, s.kind), ideal: ideals[i] });
  });
  return plan;
}

const quatOf = (m) => { const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(p, q, sc); return q; };
const centerOf = (ms) => ms.reduce((c, m) => c.add(new THREE.Vector3().setFromMatrixPosition(m)), new THREE.Vector3()).divideScalar(ms.length);

// The step applied to the poses: a rigid move of the world, or the offset plus the turn around the middle of the items
function applyStep(step, base) {
  if (step.rigid) return base.map(m => step.rigid.clone().multiply(m));
  const c = centerOf(base);
  const t = new THREE.Matrix4().makeTranslation(c.x + step.delta.x, c.y + step.delta.y, c.z + step.delta.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(step.rot))
    .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  return base.map(m => t.clone().multiply(m));
}

// After Ctrl+D: what the next one needs (copies made from items, in the same order)
export function recordChain(ed, items, created, plan) {
  if (!created?.length || created.length !== items.length) { ed.dupChain = null; return; }
  const p = (uid) => ed.findProjectOf(uid);
  const chain = { copies: [...created], src: new Map(), made: new Map(), step: plan ? plan.step : null, ideal: new Map(), n: plan ? (ed.dupChain?.n || 0) + 1 : 0 };
  items.forEach((s, i) => {
    const u = created[i], o = p(u)?.find(u);
    if (!o) return;
    chain.src.set(u, matrixOf(s.item, s.kind));
    const made = matrixOf(o, s.kind);
    chain.made.set(u, made);
    const v = plan?.get(s.uid);
    chain.ideal.set(u, v ? v.ideal : made);
  });
  ed.dupChain = chain;
}
