// SPDX-License-Identifier: MPL-2.0
// The way on foot round what stands between a person and a place near him (a fence, a wall, a parked car): used by the NPCs of "Test in editor"
// (ui/walkPerson.js) when they stop getting nearer to where they go. It looks a little in each frame, over the collision of the map (world/walkCol.js).
const CELL = 0.6, REACH = 28;             // m: the size of a step of the search, and how far from where he is it looks
const MOST = 1600, EACH = 45;             // places looked at in all, and in one frame
const STEP = 0.55, DROP = 2.8;            // m he goes up and down in one step
const BODY = 0.28, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const HITS = [];

export class WayAround {
  constructor(col, from, to) {
    this.col = col; this.from = { ...from }; this.to = { ...to };
    this.done = false; this.path = null;                    // path: [{ x, y }], null when there is no way
    const first = { i: 0, j: 0, x: from.x, y: from.y, z: from.z, g: 0, f: this.left(from), prev: null, open: true };
    this.all = new Map([['0,0', first]]); this.open = [first]; this.looked = 0; this.best = first;
  }
  left(p) { return Math.hypot(this.to.x - p.x, this.to.y - p.y); }

  // A part of the search; true when it ended
  step() {
    for (let n = 0; n < EACH && !this.done; n++) {
      const at = this.next();
      if (!at || this.looked++ > MOST) { this.end(this.left(this.best) < this.left(this.from) - 1.5 ? this.best : null); break; }
      at.open = false;
      const d = this.left(at);
      if (d < this.left(this.best)) this.best = at;
      if (d < CELL) { this.end(at); break; }
      this.around(at);
    }
    return this.done;
  }
  next() {
    const { open } = this;
    let k = -1;
    for (let i = 0; i < open.length; i++) if (k < 0 || open[i].f < open[k].f) k = i;
    if (k < 0) return null;
    const at = open[k];
    open[k] = open[open.length - 1]; open.pop();
    return at;
  }
  around(at) {
    const { col, from } = this;
    col.near(at.x, at.y, at.z + 0.8, 2);
    for (const [di, dj] of SIDES) {
      const i = at.i + di, j = at.j + dj, key = `${i},${j}`, was = this.all.get(key), g = at.g + CELL * Math.hypot(di, dj);
      if (was && (!was.open || was.g <= g)) continue;
      const x = from.x + i * CELL, y = from.y + j * CELL;
      if (Math.hypot(x - from.x, y - from.y) > REACH) continue;
      const floor = col.floor(x, y, at.z + STEP, at.z - DROP);
      if (!floor || floor.nz < 0.6 || !clear(col, at, { x, y, z: floor.z }) || !fits(col, x, y, floor.z)) continue;
      const p = was || { i, j, x, y };
      Object.assign(p, { z: floor.z, g, f: g + Math.hypot(this.to.x - x, this.to.y - y), prev: at });
      if (!was) { p.open = true; this.all.set(key, p); this.open.push(p); }
    }
  }
  end(at) {
    this.done = true; this.open = [];
    if (at?.prev) {
      const way = [];
      for (let p = at; p; p = p.prev) way.unshift(p);
      this.path = this.short(way).slice(1).map(({ x, y }) => ({ x, y }));
    }
    this.all = null;
  }
  // Without the points he can cut (a straight way, with room for his shoulders, over the same ground)
  short(way) {
    const out = [way[0]];
    for (let i = 0; i < way.length - 1;) {
      let k = i + 1;
      while (k + 1 < way.length && k - i < 14 && this.straight(way, i, k + 1)) k++;
      out.push(way[k]); i = k;
    }
    return out;
  }
  straight(way, i, k) {
    const a = way[i], b = way[k], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, sx = -(b.y - a.y) / l * BODY, sy = (b.x - a.x) / l * BODY;
    for (let m = i + 1; m < k; m++) if (Math.abs(way[m].z - (a.z + (b.z - a.z) * (m - i) / (k - i))) > 0.35) return false;
    this.col.near((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2 + 0.8, l / 2 + 1);
    return [-1, 1].every(s => clear(this.col, { x: a.x + sx * s, y: a.y + sy * s, z: a.z }, { x: b.x + sx * s, y: b.y + sy * s, z: b.z }));
  }
}
// Nothing between two places, at the knees and at the chest
function clear(col, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 1;
  return !col.ray(a.x, a.y, a.z + 0.6, dx / l, dy / l, dz / l, l) && !col.ray(a.x, a.y, a.z + 1.3, dx / l, dy / l, dz / l, l);
}
const fits = (col, x, y, z) => [0.65, 1.35].every((h) => { HITS.length = 0; return !col.contacts(x, y, z + h, BODY, HITS).some(c => c.nz < 0.65 && c.depth > 0.02); });
