// SPDX-License-Identifier: MPL-2.0
// What the object brush paints: objects of a mix of models spread over the ground under a circle, never nearer to each other than the distance asked
// for. Going over the same place again only fills what is missing, so there is no amount to guess. What is drawn by chance comes from a number (the seed):
// the same number gives the same objects around the mouse, so what is shown before the click is what the click paints. Only math here (ui/brush.js has
// the tool).
import * as THREE from 'three';
import { groundUnder, slopeAt, leanOf, leanMark, anglesOf } from './groundFollow.js';
import { patchAt } from './groundPatch.js';
import { getLocalBox } from './editor.js';

const R2D = 180 / Math.PI;
const round = (v) => Math.round(v * 1e4) / 1e4;

// Numbers from 0 to 1 that look drawn by chance and are always the same ones for a seed (mulberry32)
export function dice(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let n = Math.imul(s ^ (s >>> 15), 1 | s);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
export const newSeed = () => (Math.random() * 4294967296) | 0;

// Points kept in squares of the size of the distance, to look only at the ones around
class Near {
  constructor(dist) { this.d = Math.max(0.05, dist); this.cells = new Map(); }
  key(x, y) { return Math.floor(x / this.d) + ',' + Math.floor(y / this.d); }
  add(p) { const k = this.key(p.x, p.y), c = this.cells.get(k); if (c) c.push(p); else this.cells.set(k, [p]); }
  free(x, y, z, high) {
    const i = Math.floor(x / this.d), j = Math.floor(y / this.d);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const p of this.cells.get((i + a) + ',' + (j + b)) || []) if ((p.x - x) ** 2 + (p.y - y) ** 2 < this.d * this.d && Math.abs(p.z - z) < high) return false;
    }
    return true;
  }
}

// The objects that are there already and keep the distance
export function placesOf(objects, spacing) {
  const near = new Near(spacing);
  for (const o of objects) near.add(o);
  return near;
}

// One stroke of the brush. opts: { mix: [{ model, weight }], radius, spacing, turn, tilt, lean, sink, slope, sameTexture }
export class Stroke {
  // others: the places taken before it (placesOf); first: the surface the stroke begins on; skip: what is not ground
  constructor(ed, opts, others, first, skip, seed) {
    this.ed = ed; this.opts = opts; this.others = others; this.first = first; this.skip = skip; this.seed = seed;
    this.near = new Near(opts.spacing);
    this.circles = 0; this.open = null;                             // how many circles were painted; the one being painted
    this.made = [];
    this.no = { slope: 0, texture: 0, water: 0, full: 0 };          // why places were left out
    this.total = opts.mix.reduce((s, m) => s + m.weight, 0);
  }

  pick(roll) {
    let r = roll() * this.total;
    for (const m of this.opts.mix) { r -= m.weight; if (r < 0) return m.model; }
    return this.opts.mix[this.opts.mix.length - 1].model;
  }

  fits(g) {
    const { slope, sameTexture } = this.opts;
    const why = g.water !== this.first.water ? 'water' : g.water ? '' : Math.acos(Math.min(1, g.normal.z)) * R2D > slope ? 'slope' : sameTexture && g.texture !== this.first.texture ? 'texture' : '';
    if (why) this.no[why]++;
    return !why;
  }

  // Paints the circle around a point of the ground: the new items. room: how many more fit
  dab(c, room) {
    this.start(c);
    const out = this.more(room, 24);
    this.open = null;
    return out;
  }

  // The same in parts, for the ones that take long: start, and more until `open` is null. ms: how long it may take now
  start(c) {
    const { radius, spacing } = this.opts;
    this.open = { c, n: 0, tries: Math.min(160, Math.ceil(2.5 * Math.PI * radius ** 2 / spacing ** 2) + 2), seed: this.seed + Math.imul(this.circles++, 7919) };
  }

  more(room, ms) {
    const { ed, opts, open } = this, ground = patchAt(ed, open.c.x, open.c.y, opts.radius + 2), out = [];
    const high = opts.radius * 1.5 + 2, end = performance.now() + ms;
    while (open.n < open.tries && out.length < room) {
      if (performance.now() > end) return out;
      // (each try has its own numbers: one that is refused here and not there does not change the others)
      const roll = dice(open.seed + Math.imul(open.n++, 104729)), c = open.c;
      const r = opts.radius * Math.sqrt(roll()), a = roll() * 2 * Math.PI, x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a);
      if (!this.near.free(x, y, c.z, high) || !this.others.free(x, y, c.z, high)) { this.no.full++; continue; }
      const g = groundUnder(ed, x, y, c.z + high, this.skip, false, ground);
      if (!g || !this.fits(g)) continue;
      const it = this.pose(this.pick(roll), x, y, g, roll, ground);
      if (!it) continue;
      this.near.add({ x, y, z: g.z });
      out.push(it); this.made.push(it);
    }
    this.open = null;
    return out;
  }

  pose(model, x, y, g, roll, ground) {
    const { ed, opts } = this, top = ed.models.ready.get(model);
    if (!top) return null;
    const box = getLocalBox(top), half = Math.min(box.max.x - box.min.x, box.max.y - box.min.y) / 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (roll() * 2 - 1) * opts.turn / R2D);
    if (opts.lean) { const a = roll() * 2 * Math.PI; q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(a), Math.sin(a), 0), roll() * opts.lean / R2D)); }
    const slope = opts.tilt && !g.water ? slopeAt(ed, x, y, g, Math.min(half, 1.5), Math.min(half, 1.5), this.skip, false, ground) : null;
    if (slope) q.premultiply(leanOf(slope));
    const up = new THREE.Vector3(0, 0, -box.min.z - roll() * opts.sink).applyQuaternion(q);
    const interior = g.object?.userData.instance?.interior, rot = anglesOf(q);
    return { kind: 'objects', model, brush: true, x: round(x + up.x), y: round(y + up.y), z: round(g.z + up.z), ...rot, lean: slope && slope.z < 0.999999 ? leanMark(slope, q, rot) : null, interior: interior > 0 && interior !== 13 ? interior : -1 };
  }
}
