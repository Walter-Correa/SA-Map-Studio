// SPDX-License-Identifier: MPL-2.0
// What the object brush paints: objects of a mix of models spread over the ground under a circle, never nearer to each other than the distance asked
// for. Going over the same place again only fills what is missing, so there is no amount to guess. Only math here (ui/brush.js has the tool).
import * as THREE from 'three';
import { groundUnder, slopeAt, leanOf, leanMark, anglesOf } from './groundFollow.js';
import { getLocalBox } from './editor.js';

const R2D = 180 / Math.PI;
const round = (v) => Math.round(v * 1e4) / 1e4;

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

// One stroke of the brush. opts: { mix: [{ model, weight }], radius, spacing, turn, tilt, lean, sink, slope, sameTexture }
export class Stroke {
  // others: the objects that are there already and keep the distance; first: the surface the stroke begins on; skip: what is not ground
  constructor(ed, opts, others, first, skip) {
    this.ed = ed; this.opts = opts; this.first = first; this.skip = skip;
    this.near = new Near(opts.spacing);
    for (const o of others) this.near.add(o);
    this.made = [];
    this.no = { slope: 0, texture: 0, water: 0, full: 0 };          // why places were left out
    this.total = opts.mix.reduce((s, m) => s + m.weight, 0);
  }

  pick() {
    let r = Math.random() * this.total;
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
    const { ed, opts } = this, out = [], high = opts.radius * 1.5 + 2;
    const area = Math.PI * opts.radius ** 2, tries = Math.min(160, Math.ceil(2.5 * area / opts.spacing ** 2) + 2), end = performance.now() + 24;
    for (let n = 0; n < tries && out.length < room && performance.now() < end; n++) {
      const r = opts.radius * Math.sqrt(Math.random()), a = Math.random() * 2 * Math.PI, x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a);
      if (!this.near.free(x, y, c.z, high)) { this.no.full++; continue; }
      const g = groundUnder(ed, x, y, c.z + high, this.skip);
      if (!g || !this.fits(g)) continue;
      const it = this.pose(this.pick(), x, y, g);
      if (!it) continue;
      this.near.add({ x, y, z: g.z });
      out.push(it); this.made.push(it);
    }
    return out;
  }

  pose(model, x, y, g) {
    const { ed, opts } = this, top = ed.models.ready.get(model);
    if (!top) return null;
    const box = getLocalBox(top), half = Math.min(box.max.x - box.min.x, box.max.y - box.min.y) / 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (Math.random() * 2 - 1) * opts.turn / R2D);
    if (opts.lean) { const a = Math.random() * 2 * Math.PI; q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(a), Math.sin(a), 0), Math.random() * opts.lean / R2D)); }
    const slope = opts.tilt && !g.water ? slopeAt(ed, x, y, g, Math.min(half, 1.5), Math.min(half, 1.5), this.skip) : null;
    if (slope) q.premultiply(leanOf(slope));
    const up = new THREE.Vector3(0, 0, -box.min.z - Math.random() * opts.sink).applyQuaternion(q);
    const interior = g.object?.userData.instance?.interior, rot = anglesOf(q);
    return { kind: 'objects', model, brush: true, x: round(x + up.x), y: round(y + up.y), z: round(g.z + up.z), ...rot, lean: slope && slope.z < 0.999999 ? leanMark(slope, q, rot) : null, interior: interior > 0 && interior !== 13 ? interior : -1 };
  }
}
