// SPDX-License-Identifier: MPL-2.0
// Furniture for the rooms of the room builder (Montar > Cômodos > Móveis): each room gets the furniture of its type by the furnisher of
// Auto Criar (autoFurnish.js), against its own walls whatever their angles; the middle of the room is the one of the biggest rectangle that fits
// inside them (turned with its longest wall). The doors, passages, stairs and windows keep their places free. Returns the pieces in the frame of
// the plan: [{ model, x, y, z, rx, ry, rz }]
import { furnishRoom, kindOf } from './autoFurnish.js';
import { makeRng } from './autoTrack.js';
import * as RP from './roomPlan.js';

const toF = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]; };
const fromF = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };

// The biggest rectangle (in the frame `ang`) inside the polygon: a grid of 0.1 m, the biggest rectangle of full cells
export function biggestRect(poly, ang, step = 0.1) {
  const q = poly.map(p => toF(p, ang));
  const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const nx = Math.max(1, Math.floor((Math.max(...xs) - x0) / step)), ny = Math.max(1, Math.floor((Math.max(...ys) - y0) / step));
  if (nx * ny > 400000) return biggestRect(poly, ang, step * 2);
  // a cell is full when its four corners are inside
  const inside = new Uint8Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) inside[j * (nx + 1) + i] = RP.inPoly([x0 + i * step, y0 + j * step], q) ? 1 : 0;
  const h = new Int32Array(nx);
  let best = null, bestA = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const full = inside[j * (nx + 1) + i] && inside[j * (nx + 1) + i + 1] && inside[(j + 1) * (nx + 1) + i] && inside[(j + 1) * (nx + 1) + i + 1];
      h[i] = full ? h[i] + 1 : 0;
    }
    // the biggest rectangle under the histogram of this row
    const st = [];
    for (let i = 0; i <= nx; i++) {
      const cur = i < nx ? h[i] : 0;
      let start = i;
      while (st.length && st[st.length - 1][1] >= cur) {
        const [s0, hh] = st.pop();
        const a = hh * (i - s0);
        if (a > bestA) { bestA = a; best = [s0, j - hh + 1, i, j + 1]; }
        start = s0;
      }
      st.push([start, cur]);
    }
  }
  if (!best) return null;
  const b = [x0 + best[0] * step, y0 + best[1] * step, x0 + best[2] * step, y0 + best[3] * step];
  // each side up to the wall, 1 cm at a time: the cells stop up to one cell before it, and what hangs there would float
  const holds = ([ax, ay, bx, by]) => {
    const n = Math.ceil((bx - ax) / 0.1), m = Math.ceil((by - ay) / 0.1);
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n; if (!RP.inPoly([x, ay], q) || !RP.inPoly([x, by], q)) return false; }
    for (let j = 0; j <= m; j++) { const y = ay + (by - ay) * j / m; if (!RP.inPoly([ax, y], q) || !RP.inPoly([bx, y], q)) return false; }
    return true;
  };
  for (const [k, d] of [[2, 0.01], [3, 0.01], [0, -0.01], [1, -0.01]]) {
    for (let n = 0; n < step * 100; n++) {
      const g = b.slice();
      g[k] += d;
      if (!holds(g)) break;
      b[k] = g[k];
    }
  }
  return { ang, x0: b[0], y0: b[1], x1: b[2], y1: b[3] };
}

// A convex polygon (in order) with every corner m farther from its middle, along both of its directions
function growBox(pts, m) {
  const u = RP.mul(RP.sub(pts[1], pts[0]), 1 / Math.max(1e-6, RP.len(RP.sub(pts[1], pts[0])))), n = RP.left(u);
  const s = pts.map(p => RP.dot(p, u)), d = pts.map(p => RP.dot(p, n)), a = Math.min(...s) - m, b = Math.max(...s) + m, c = Math.min(...d) - m, e = Math.max(...d) + m;
  return [[a, c], [b, c], [b, e], [a, e]].map(([x, y]) => RP.add(RP.mul(u, x), RP.mul(n, y)));
}

// What the furniture of a room of the story k has around it (lay: storyLayout of it): { space (see furnishRoom), up (the height of its floor), top (the height of its highest
// tile: with tiles one over the other a rug has to be over all of them), height (of its
// ceiling over the floor), ceil (it has one) }, or null when nothing fits in it
export function spaceOf(plan, k, lay, room) {
  // what has to stay free on this story: the stairs that start here and the holes of the ones that come from below
  const stairs = [...plan.stories[k].stairs, ...(k > 0 ? plan.stories[k - 1].stairs : [])].map(q => RP.ccw(RP.stairRect(plan, q).pts));
  const { I, frames } = RP.roomRegions(lay, room);
  const ang = frames[0] || 0;
  const r = biggestRect(I, ang);
  if (!r || r.x1 - r.x0 < 1.2 || r.y1 - r.y0 < 1.2) return null;
  const poly = RP.ccw(I), keep = [], windows = [];
  // the doors and passages of its walls (and of the walls it shares): 0.5 m to the sides and 1.2 m into the room stay free. The windows: nothing
  // hangs over them, and nothing taller than their sill stands before them
  for (const w of lay.walls) {
    if (w.L !== room && w.R !== room) continue;
    const n = RP.left(w.u), at = (o, half, deep) => {
      const c = RP.add(w.p0, RP.mul(w.u, (o.s0 + o.s1) / 2));
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => RP.add(RP.add(c, RP.mul(w.u, a * half)), RP.mul(n, b * deep)));
    };
    for (const o of w.openings) {
      const half = (o.s1 - o.s0) / 2;
      if (o.kind === 'window') windows.push({ poly: at(o, half + 0.1, w.hw + 0.35), z0: o.sill, z1: o.sill + o.h });
      else keep.push(at(o, half + 0.5, 1.2));
    }
  }
  for (const s of stairs) keep.push(growBox(s, 0.3));
  const up = RP.storyZ(plan, k) + (plan.mode === 'kit' ? RP.FLOOR_UP : k ? 0 : RP.GROUND_UP);
  const mid = fromF([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], ang);
  return {
    space: { poly, walls: poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] })), keep, windows, type: room.type, core: { x: mid[0], y: mid[1], ang, w: r.x1 - r.x0, d: r.y1 - r.y0 } },
    up, top: plan.mode === 'kit' ? RP.kitPieces(plan).tops[k] : up, height: RP.measures(plan).ceilAt, ceil: k < plan.stories.length - 1 || !!plan.ceil,
  };
}

// level: 1 a few, 2 a lot (as in Auto Create); only: the id of a room (the others get nothing)
export async function furnishPlan(plan, env, seed = 1, { level = 1, only = null } = {}) {
  const rng = makeRng(seed);
  const out = [];
  for (let k = 0; k < plan.stories.length; k++) {
    const lay = RP.storyLayout(plan, k);
    for (const room of lay.rooms) {
      if (room.type === 'none' || (only && room.id !== only)) continue;
      const s = spaceOf(plan, k, lay, room);
      if (!s) continue;
      const r4 = (v) => Math.round(v * 1e4) / 1e4;
      const place = async (id, x, y, z, rx, ry, rz) => { out.push({ room: room.id, model: id, x: r4(x), y: r4(y), z: r4((kindOf(id)?.pool === 'rug' ? s.top : s.up) + z), rx, ry, rz: Math.round((((rz % 360) + 360) % 360) * 1e3) / 1e3 }); };
      await furnishRoom(s.space, { furniture: level, hasCeiling: s.ceil, height: s.height }, env, rng, place);
    }
  }
  return out;
}
