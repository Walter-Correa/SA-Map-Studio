// SPDX-License-Identifier: MPL-2.0
// The streets of the game for the AI: the middle line comes from the nodes of the traffic (editor/npcRoute.js); where the asphalt really ends, on each
// side, is measured on the ground, by what it is made of and by the height of the kerb.
import { streetLine } from '../editor/npcRoute.js';
import { rest } from './link.js';

const SCAN = 0.25, BEYOND = 7, KERB = 0.06;       // m: one measure to the next, how far past the lanes it looks, the height of a kerb

// The street nearest to a place: { d, length, points: [{ x, y, z, s (m along it), dir (radians), left, right (m from the middle to each kerb), cross, open }] },
// a point each `step` m, or null. open: no kerb there (a crossing, a gate)
export async function streetNear(land, x, y, z, reach, step = 2, job = null) {
  const found = await streetLine(x, y, z, reach);
  if (!found) return null;
  const src = found.points, out = [];
  await land.load(src.filter(p => Math.hypot(p.x - x, p.y - y) <= reach + 150).map(p => [p.x, p.y]), 40, job);
  let s = 0, next = 0;
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.01) continue;
    for (; next <= s + len; next += step) {
      const f = (next - s) / len, p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, s: next, half: a.half + (b.half - a.half) * f };
      if (Math.hypot(p.x - x, p.y - y) > reach) continue;
      const near = src.some(q => q.cross && Math.hypot(q.x - p.x, q.y - p.y) < q.half + 3);
      out.push({ ...p, cross: near });
    }
    s += len;
  }
  if (out.length < 2) return null;
  // the way it goes at each point, from the ones around it: smooth on the bends
  for (let i = 0; i < out.length; i++) { const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)]; out[i].dir = Math.atan2(b.y - a.y, b.x - a.x); }
  for (const p of out) {
    await rest(job);
    const g = land.at(p.x, p.y, p.z + 0.6);
    p.z = g?.z ?? p.z; p.kind = g?.kind;
    p.left = kerbOf(land, p, 1); p.right = kerbOf(land, p, -1);
  }
  for (const side of ['left', 'right']) steady(out, side);
  const s0 = out[0].s;
  for (const p of out) p.s -= s0;
  return { d: found.d, length: out[out.length - 1].s, points: out };
}

// Meters from the middle to where the asphalt ends, on the left (1) or on the right (-1); null when it goes on
function kerbOf(land, p, side) {
  const nx = -Math.sin(p.dir) * side, ny = Math.cos(p.dir) * side, far = p.half + BEYOND;
  let z = p.z, was = p.kind;
  for (let d = SCAN; d <= far; d += SCAN) {
    const g = land.at(p.x + nx * d, p.y + ny * d, z + 0.4);
    if (!g) return d - SCAN;
    if (d > 2 && (Math.abs(g.z - z) >= KERB || (g.kind !== was && (was === 'road' || g.kind === 'paved' || g.kind === 'grass')))) return d - SCAN / 2;
    z = g.z; if (d <= 2) was = g.kind;
  }
  return null;
}

// One measure far from its neighbours is a crossing, a gate or a mark on the asphalt: it takes the one of the points around
function steady(list, side) {
  const raw = list.map(p => p[side]);
  list.forEach((p, i) => {
    const near = raw.slice(Math.max(0, i - 8), i + 9).filter(v => v !== null).sort((a, b) => a - b), mid = near.length >= 3 ? near[near.length >> 1] : null;
    p['open' + side] = raw[i] === null || (mid !== null && raw[i] > mid + 1.5);
    p[side] = raw[i] !== null && (mid === null || Math.abs(raw[i] - mid) <= 1.5) ? raw[i] : mid ?? p.half;
  });
}

// The place at `s` m along the street, `off` m from its middle (to the left; negative: to the right)
export function along(street, s, off = 0) {
  const l = street.points;
  let i = 1;
  while (i < l.length - 1 && l[i].s < s) i++;
  const a = l[i - 1], b = l[i], f = Math.max(0, Math.min(1, (s - a.s) / ((b.s - a.s) || 1))), mix = (k) => a[k] + (b[k] - a[k]) * f, near = f < 0.5 ? a : b;
  let turn = b.dir - a.dir;
  if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
  const dir = a.dir + turn * f;
  return { x: mix('x') - Math.sin(dir) * off, y: mix('y') + Math.cos(dir) * off, z: mix('z'), dir, left: mix('left'), right: mix('right'), cross: near.cross, openleft: near.openleft, openright: near.openright };
}
