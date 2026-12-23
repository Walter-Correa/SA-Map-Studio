// SPDX-License-Identifier: MPL-2.0
// The room builder (Create > Building > Build > Rooms): a plan drawn on the map becomes walls, floors, ceilings and stairs. The plan is kept by
// the construction (in the group of its pieces, see ui/roomBuilder.js), so it can be changed later and the pieces made again.
// Two ways to build it: pieces of the game (the panels of the kit of SA-MP, the ones Auto Criar uses, see autoInterior.js) or one own model made
// from the plan (see roomMesh, turned into files by ui/roomModel.js). Only the math is here.
//
// The plan, in meters, in its own frame (x to the right, y forward, z up; `at` is where the piece that keeps the plan is in that frame):
//   { v: 1, mode: 'kit' | 'model', h (ceiling height), t (thickness of the walls), ceil (a ceiling on the top story), base (baseboards), glass,
//     stories: [{ rooms: [{ id, type, pts: [[x, y]...], fin: { in, out, floor, ceil, base } }],
//                 open: [{ room, edge, d (from the start of the edge to the middle of the opening), kind: door | window | gap, w, h, sill }],
//                 stairs: [{ x, y (the foot), a (the way up, degrees), w, run }] }],
//     at: [x, y, z, rz], furn (the group of the furniture), shade (own model: the options of its shading, formats/shade.js, with the sun
//     on the compass of the map and split, to cut the big faces; null: not shaded) }
// A finish is a texture of the editor in the format of the material swaps: { model, txd, texture, color }.
import { storyWalls, wallJoints, offsetPoly, offsetSteps, ccw, area, isSimple, inPoly, rectCorners, rectInside, convexOverlap, convexHas, polyHit, distPoly, overlaps, dist, sub, add, mul, dot, cross, unit, left, len, lineHit } from './roomGeo.js';
import { WALL_STYLES, wallModel, smallModel, bigModel, doorModel, ROOM_TYPES } from './autoInterior.js';
import { shadeOptions } from '../formats/shade.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r3 = (v) => Math.round(v * 1e3) / 1e3;

// The kit of SA-MP, as measured in the game files
export const KIT = {
  T: 0.178,                       // thickness of a panel
  H: 3.5,                         // height of a panel: the ceiling height of the kit
  P: 3.5,                         // from a story to the next one (the walls of the next one stand on the ones below)
  CEIL: 3.16,                     // the ceiling (two tiles, ceiling and the floor of the next story, 2 cm into each other)
  W: [9.634, 3.212, 1.606],       // widths of the panels
  DOOR: { w: 1.502, h: 2.493, c: 0.019 },      // the doorway of the panel with a door (c: its middle from the middle of the panel)
  WIN: { w: 1.78, h: 1.425, sill: 1.193 },    // the window of the panel with a window
  STAIR: { w: 3.5, run: 9.636 },
};
export const SLAB = 0.3;            // own model: from the ceiling to the floor of the next story
const FIT = 0.005;                   // how much a panel of the kit may pass where it should end without being seen
export const FLOOR_UP = 0.015;   // the floor of the kit a bit over the tops of the walls below it (they end where the story starts)
export const GROUND_UP = 0.03;    // own model: the floor of the ground story over the ground it stands on (level with it, the grass showed through)
export const LEVEL = 0.006;         // pieces that overlap are this far apart, so they do not flicker
export const UV = { u: 3.212, v: 3.5 };       // a texture repeats like on the panels of the kit
export const MAX_ROOMS = 40, MAX_STORIES = 10, MAX_PTS = 32, MAX_OPEN = 120, MAX_STAIRS = 10;
export const windowModel = (s) => 19399 + s;
export const STYLE_OF = new Map(WALL_STYLES.map(([tex], i) => [tex, i]));

export const TYPES = { ...Object.fromEntries(Object.entries(ROOM_TYPES).map(([k, v]) => [k, v.title])), hall: 'Corredor', none: 'Sem móveis' };
const kitFin = (s) => ({ model: wallModel(s), txd: 'all_walls', texture: WALL_STYLES[s][0], color: '0' });
// What each face gets when nothing was chosen (the kit's own styles)
export const DEFAULT_FIN = { in: kitFin(4), out: kitFin(4), floor: kitFin(7), ceil: kitFin(16), base: kitFin(13) };
export const FACES = ['in', 'out', 'floor', 'ceil', 'base'];

// ------------------------------------------------------------------------------------------------ the plan

const num = (v, lo, hi, def) => { const n = +v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
function finOf(f) {
  if (!f || typeof f !== 'object' || !f.texture || !f.txd) return null;
  const color = /^(0|0x[0-9a-f]{8})$/i.test(String(f.color || '0')) ? String(f.color || '0') : '0';
  return { model: +f.model | 0, txd: String(f.txd).slice(0, 32), texture: String(f.texture).slice(0, 32), color };
}
// A clean copy of a plan (what came from a file is held to its limits); null when it is not a plan
export function normalizePlan(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.stories)) return null;
  const mode = p.mode === 'model' ? 'model' : 'kit';
  const out = {
    v: 1, mode,
    h: r3(num(p.h, 2.2, 12, KIT.H)), t: r3(num(p.t, 0.05, 1, 0.2)),
    ceil: p.ceil !== false, base: !!p.base, glass: p.glass !== false,
    shade: p.shade && typeof p.shade === 'object' ? { ...shadeOptions(p.shade), split: p.shade.split !== false } : null,
    at: Array.isArray(p.at) && p.at.length === 4 && p.at.every(Number.isFinite) ? p.at.map(r4) : [0, 0, 0, 0],
    furn: typeof p.furn === 'string' && /^[\w-]{1,40}$/.test(p.furn) ? p.furn : null,
    stories: [],
  };
  const ids = new Set();
  for (const s of p.stories.slice(0, MAX_STORIES)) {
    const rooms = [];
    for (const r of (Array.isArray(s?.rooms) ? s.rooms : []).slice(0, MAX_ROOMS)) {
      const pts = (Array.isArray(r?.pts) ? r.pts : []).slice(0, MAX_PTS).filter(q => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1])).map(q => [r4(+q[0]), r4(+q[1])]);
      if (pts.length < 3) continue;
      let id = typeof r.id === 'string' && /^[\w-]{1,16}$/.test(r.id) && !ids.has(r.id) ? r.id : null;
      if (!id) { let k = rooms.length + 1; while (ids.has('r' + k)) k++; id = 'r' + k; }
      ids.add(id);
      const fin = {};
      for (const f of FACES) { const v = finOf(r.fin?.[f]); if (v) fin[f] = v; }
      rooms.push({ id, type: TYPES[r.type] ? r.type : 'sala', pts, fin });
    }
    const roomIds = new Set(rooms.map(r => r.id));
    const open = (Array.isArray(s?.open) ? s.open : []).slice(0, MAX_OPEN).filter(o => o && roomIds.has(o.room)).map(o => ({
      room: o.room, edge: Math.max(0, o.edge | 0), d: r3(num(o.d, 0, 1e4, 0)), kind: ['door', 'window', 'gap'].includes(o.kind) ? o.kind : 'door',
      w: r3(num(o.w, 0.4, 20, 1)), h: r3(num(o.h, 0.3, 12, 2.2)), sill: r3(num(o.sill, 0, 10, 1)),
    }));
    const stairs = (Array.isArray(s?.stairs) ? s.stairs : []).slice(0, MAX_STAIRS).filter(q => q && Number.isFinite(+q.x) && Number.isFinite(+q.y)).map(q => ({
      x: r4(+q.x), y: r4(+q.y), a: r3(((+q.a || 0) % 360 + 360) % 360), w: r3(num(q.w, 0.8, 10, KIT.STAIR.w)), run: r3(num(q.run, 1, 30, KIT.STAIR.run)),
    }));
    out.stories.push({ rooms, open, stairs });
  }
  if (!out.stories.length) out.stories.push({ rooms: [], open: [], stairs: [] });
  return out;
}
export const clonePlan = (p) => JSON.parse(JSON.stringify(p));

// The measures the pieces really have: the kit has its own ceiling height, thickness, doors and windows
export function measures(plan) {
  if (plan.mode === 'kit') return { h: KIT.H, t: KIT.T, P: KIT.P, ceilAt: KIT.CEIL };
  return { h: plan.h, t: plan.t, P: plan.h + SLAB, ceilAt: plan.h };
}
export const storyZ = (plan, k) => k * measures(plan).P;
export function openingSize(plan, o) {
  if (plan.mode !== 'kit') return { w: o.w, h: o.kind === 'gap' ? plan.h : o.h, sill: o.kind === 'window' ? o.sill : 0 };
  if (o.kind === 'door') return { w: KIT.DOOR.w, h: KIT.DOOR.h, sill: 0 };
  if (o.kind === 'window') return { w: KIT.WIN.w, h: KIT.WIN.h, sill: KIT.WIN.sill };
  return { w: o.w, h: KIT.H, sill: 0 };
}
// How much of the wall an opening takes (the kit puts doors and windows in panels of 3.21 m)
export const openingSpan = (plan, o) => (plan.mode === 'kit' && o.kind !== 'gap' ? KIT.W[1] : openingSize(plan, o).w);

export const finish = (room, face) => room?.fin?.[face] || DEFAULT_FIN[face];
export const sameFin = (a, b) => a === b || (!!a && !!b && a.txd.toLowerCase() === b.txd.toLowerCase() && a.texture.toLowerCase() === b.texture.toLowerCase() && String(a.color) === String(b.color));
const finKey = (f) => `${f.txd.toLowerCase()}/${f.texture.toLowerCase()}/${f.color}`;

// ------------------------------------------------------------------------------------------------ the walls of a story, with the openings

// The rooms of a story with counterclockwise points; the walls (shared ones once), how they meet and the openings on them
export function storyLayout(plan, k) {
  const st = plan.stories[k];
  const rooms = st.rooms.map(r => ({ ...r, pts: straightPts(ccw(r.pts)), flip: area(r.pts) < 0 }));
  const { nodes, walls, issues } = storyWalls(rooms);
  const m = measures(plan);
  // finishes of the two sides, and the thickness: in the kit a wall with two different sides is two panels back to back
  for (const w of walls) {
    w.finL = w.L ? finish(w.L, 'in') : finish(w.R, 'out');
    w.finR = w.R ? finish(w.R, 'in') : finish(w.L, 'out');
    w.layers = plan.mode === 'kit' && !sameFin(w.finL, w.finR) ? 2 : 1;
    w.hw = plan.mode === 'kit' ? KIT.T / 2 * w.layers : m.t / 2;
  }
  const { joints, nodeInfo } = wallJoints(nodes, walls, (w) => w.hw);
  walls.forEach((w, i) => { w.joint = joints[i]; });
  // the openings: each one on the wall that has the point of its edge
  st.open.forEach((o, oi) => {
    const room = rooms.find(r => r.id === o.room);
    if (!room) return;
    const src = st.rooms.find(r => r.id === o.room).pts, n = src.length;
    if (o.edge >= n) { issues.push({ kind: 'open-lost', open: oi }); return; }
    const a = src[o.edge], b = src[(o.edge + 1) % n], el = dist(a, b);
    const c = add(a, mul(unit(sub(b, a)), Math.min(o.d, el)));
    const w = walls.find(w => distSeg(c, w.p0, w.p1) < 0.02);
    if (!w) { issues.push({ kind: 'open-lost', open: oi }); return; }
    const s = dot(sub(c, w.p0), w.u), span = openingSpan(plan, o), size = openingSize(plan, o);
    // (the panel of the kit with a door has its doorway 1.9 cm off its middle: the panel goes that much the other way, unless the wall only
    // has room for the panel right where the door is: as Auto Criar lays it)
    let mid = s - (plan.mode === 'kit' && o.kind === 'door' ? KIT.DOOR.c : 0);
    if (mid !== s) {
      const lo = Math.max(0, -w.joint.box[0]), hi = w.len - Math.max(0, -w.joint.box[1]);
      const fits = (x) => x - span / 2 >= Math.min(lo, 0) - FIT && x + span / 2 <= Math.max(hi, w.len) + FIT;
      if (!fits(mid) && fits(s)) mid = s;
    }
    const item = { ...o, idx: oi, s, mid, s0: mid - span / 2, s1: mid + span / 2, ...size };
    if (w.openings.some(x => Math.abs(x.s - s) < 0.05)) return;                   // the same one, from the room on the other side
    w.openings.push(item);
  });
  for (const w of walls) {
    w.openings.sort((p, q) => p.s - q.s);
    const lo = Math.max(0, -w.joint.box[0]), hi = w.len - Math.max(0, -w.joint.box[1]);
    // a panel of the kit may go into the wall it meets (up to the middle of it, as the panels of the walls do); its hole may not
    const kit = plan.mode === 'kit';
    const loP = kit && lo > 0 ? 0 : lo, hiP = kit && hi < w.len ? w.len : hi;
    for (const o of w.openings) {
      const half = o.w / 2;
      if (o.s0 < loP - 0.005 || o.s1 > hiP + 0.005 || o.s - half < lo - 0.005 || o.s + half > hi + 0.005) issues.push({ kind: 'open-big', open: o.idx, at: add(w.p0, mul(w.u, o.s)), room: o.room });
      if (o.h + o.sill > m.h + 1e-3) issues.push({ kind: 'open-tall', open: o.idx, at: add(w.p0, mul(w.u, o.s)), room: o.room });
    }
    for (let i = 1; i < w.openings.length; i++) if (w.openings[i].s0 < w.openings[i - 1].s1 - 0.005) issues.push({ kind: 'open-overlap', open: w.openings[i].idx, at: add(w.p0, mul(w.u, w.openings[i].s)) });
  }
  return { rooms, nodes, walls, nodeInfo, issues };
}
// The points of a room without the ones in the middle of a straight side
const straightPts = (pts) => pts.filter((b, i) => { const a = pts[(i - 1 + pts.length) % pts.length], c = pts[(i + 1) % pts.length]; return Math.abs(cross(unit(sub(b, a)), unit(sub(c, b)))) > 1e-6 || dot(sub(b, a), sub(c, b)) < 0; });
export const distSeg = (p, a, b) => { const d = sub(b, a), l2 = dot(d, d); const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0; return dist(p, add(a, mul(d, t))); };

// The stair as a rectangle (its corners) and its frame: foot, the way up (unit) and across
export function stairRect(plan, q) {
  const w = plan.mode === 'kit' ? KIT.STAIR.w : q.w, run = plan.mode === 'kit' ? KIT.STAIR.run : q.run;
  const up = [Math.cos(q.a * D2R), Math.sin(q.a * D2R)], side = left(up), f = [q.x, q.y];
  const c = (s, t) => add(add(f, mul(up, s)), mul(side, t));
  return { w, run, up, side, foot: f, pts: [c(0, -w / 2), c(run, -w / 2), c(run, w / 2), c(0, w / 2)] };
}

// The hole of a kit stair in the floor above: from one small panel past the foot to the top. Over the first steps the stair is still low (2.6 m under
// the ceiling), and the tiles there cover what is left between the foot and a wall behind it, a strip often narrower than any panel
function kitHole(plan, q) {
  const sr = stairRect(plan, q), f = add(sr.foot, mul(sr.up, KIT.W[2])), L = sr.run - KIT.W[2];
  const c = (s, t) => add(add(f, mul(sr.up, s)), mul(sr.side, t));
  return [c(0, -sr.w / 2), c(L, -sr.w / 2), c(L, sr.w / 2), c(0, sr.w / 2)];
}

// A kit stair beside a wall with less room between them than the smallest panel: it goes against the wall (no panel covers a strip that narrow in
// the floor above, beside the hole). The stair as it was when no wall is that near
export function snapStair(plan, k, q) {
  if (plan.mode !== 'kit' || !plan.stories[k]) return q;
  const lay = storyLayout(plan, k), sr = stairRect(plan, q), gap = [Infinity, Infinity];
  for (const w of lay.walls) {
    if (Math.abs(cross(w.u, sr.up)) > 1e-3) continue;
    const s0 = dot(sub(w.p0, sr.foot), sr.up), s1 = dot(sub(w.p1, sr.foot), sr.up);
    if (Math.max(s0, s1) < 0.05 || Math.min(s0, s1) > sr.run - 0.05) continue;
    const t = dot(sub(w.p0, sr.foot), sr.side), g = Math.abs(t) - sr.w / 2 - w.hw, i = t > 0 ? 0 : 1;
    if (g > -1e-3 && g < gap[i]) gap[i] = g;
  }
  const i = gap[0] <= gap[1] ? 0 : 1, g = gap[i];
  if (!(g > 1e-3 && g < KIT.W[2] - 1e-3)) return q;
  const m = mul(sr.side, i === 0 ? g : -g);
  return { ...q, x: r4(q.x + m[0]), y: r4(q.y + m[1]) };
}

// ------------------------------------------------------------------------------------------------ the pieces of the kit

// The look of a finish on a panel of the kit: the style that has that texture (no swap) or the white one with the texture swapped
function kitLook(f) {
  const s = f.txd.toLowerCase() === 'all_walls' ? STYLE_OF.get(f.texture.toLowerCase()) : undefined;
  if (s !== undefined && (f.color === '0' || !f.color)) return { s, mat: null };
  const color = f.color && f.color !== '0' ? f.color : (f.txd.toLowerCase() === 'all_walls' ? '0xFF7F7F7F' : '0');
  return { s: s ?? 4, mat: { index: 0, model: f.model || wallModel(4), txd: f.txd, texture: f.texture, color } };
}

// Lengths [lo, hi] covered by panels of the kit (biggest first, the last one flush with the end, over the one before); slack: how far the pieces may go
// past each end without being seen. Returns [{ a, b, w, level }]
// wall: a run of a wall, where a panel laid a little apart (level 1) may not be at an end with no slack: that end is the corner of the building or
// the side of another wall, and the panel there would leave a slit beside it; it goes to an end with slack or to the middle instead
export function coverRun(lo, hi, slackLo = 0, slackHi = 0, wall = false) {
  const out = [];
  const L = hi - lo, min = KIT.W[2];
  if (L < 1e-3) return out;
  if (L < min) {
    // shorter than the smallest panel: it goes as far as it may past the ends (half each way if it still does not fit)
    let a = lo - Math.min(slackLo, (min - L) / 2), b = a + min;
    if (b > hi + slackHi) { b = hi + slackHi; a = b - min; }
    if (a < lo - slackLo - 1e-6) { a = lo - (min - L) / 2; b = a + min; }
    // (going into the wall or the panel met there, it lies a little apart: the face of what it goes into would be in its plane)
    out.push({ a, b, w: min, level: wall && (a < lo - 1e-4 || b > hi + 1e-4) ? 1 : 0, out: Math.max(0, lo - slackLo - a, b - hi - slackHi) });
    return out;
  }
  // the panels, biggest first (a run may be a few millimeters longer than its stretch: the grid of Auto Criar is 1 mm shorter than the panels)
  const ws = [];
  let x = 0;
  while (L - x > 1e-3) {
    const w = KIT.W.find(w => w <= L - x + FIT);
    if (w === undefined) break;
    ws.push(w); x += w;
  }
  const rest = L - x;                                      // > 0: a stretch shorter than the small panel is left; < 0: the panels pass the end
  const from = (start, list, dir) => {                     // panels laid one after the other from start, forward (1) or back (-1)
    let c = start;
    return list.map(w => { const pc = dir > 0 ? { a: c, b: c + w, w, level: 0 } : { a: c - w, b: c, w, level: 0 }; c += dir * w; return pc; });
  };
  if (Math.abs(rest) <= 1e-3) return from(lo, ws, 1);
  if (rest < 0) {
    const over = -rest;
    // the last one passes into what is at the end (or the first one into what is at the start), a little apart from it; with slack at
    // neither end the two halves meet in the middle, one over the other
    if (!wall || slackHi >= over) { const r = from(lo, ws, 1); if (wall) r[r.length - 1].level = 1; return r; }
    if (slackLo >= over) { const r = from(hi, [...ws].reverse(), -1).reverse(); r[0].level = 1; return r; }
    if (ws.length === 1) return [{ a: lo - over / 2, b: hi + over / 2, w: ws[0], level: 0 }];
    const k = Math.ceil(ws.length / 2), r = [...from(lo, ws.slice(0, k), 1), ...from(hi, ws.slice(k).reverse(), -1).reverse()];
    r[k].level = 1;
    return r;
  }
  // the rest: a small one over the one beside it, at the end (or, for a wall, at an end with slack or in the middle)
  if (!wall || slackHi > 0) return [...from(lo, ws, 1), { a: hi - min, b: hi, w: min, level: 1 }];
  if (slackLo > 0) return [{ a: lo, b: lo + min, w: min, level: 1 }, ...from(hi, [...ws].reverse(), -1).reverse()];
  if (ws.length < 2) return [...from(lo, ws, 1), { a: hi - min, b: hi, w: min, level: 1 }];
  const k = Math.ceil(ws.length / 2), A = from(lo, ws.slice(0, k), 1), B = from(hi, ws.slice(k).reverse(), -1).reverse();
  const mid = (A[A.length - 1].b + B[0].a) / 2;
  return [...A, { a: mid - min / 2, b: mid + min / 2, w: min, level: 1 }, ...B];
}

// All the pieces of the plan, in the frame of the plan: [{ model, x, y, z, rx, ry, rz, materials?, part }] and what could not be made exactly
export function kitPieces(plan, have = () => true) {
  const items = [], issues = [], tops = [];           // tops: the height of the highest floor tile of each story
  const P = KIT.P;
  const put = (model, x, y, z, rx, ry, rz, look, part) => {
    const it = { model, x: r4(x), y: r4(y), z: r4(z), rx: r4(rx), ry: r4(ry), rz: r4(((rz % 360) + 360) % 360), part };
    if (look?.mat) it.materials = [{ ...look.mat }];
    items.push(it);
    return it;
  };
  const layouts = plan.stories.map((_, k) => storyLayout(plan, k));
  layouts.forEach((lay, k) => {
    const z0 = k * P;
    for (const node of lay.nodeInfo) if (node.out > 0.01) issues.push({ kind: 'corner-out', story: k, at: node.poly[0] || [0, 0], size: node.out });
    // ---- a corner that a wall owns but cannot cover (its door or window panel ends right at the corner, so a panel of its own there would
    // stick out): the corner goes to another wall of the node, the one that goes on in the same line or one across it
    const box = new Map(lay.walls.map(w => [w, [...w.joint.box]])), own = new Map(lay.walls.map(w => [w, [...w.joint.owner]]));
    const reaches = (w, e) => w.openings.some(o => o.kind !== 'gap' && (e ? o.s1 >= w.len - 1e-3 : o.s0 <= 1e-3));
    const ext = (w, e) => (e ? box.get(w)[1] : -box.get(w)[0]);                   // how far past its node the wall goes (< 0: it stops before)
    const setExt = (w, e, v) => { box.get(w)[e] = e ? v : -v; };
    for (const w of lay.walls) for (const e of [0, 1]) {
      if (!own.get(w)[e] || ext(w, e) <= 0 || !reaches(w, e)) continue;
      const node = e ? w.b : w.a;
      for (const v of lay.walls) {
        if (v === w || (v.a !== node && v.b !== node)) continue;
        const ev = v.a === node ? 0 : 1;
        if (own.get(v)[ev] || ext(v, ev) >= 0 || reaches(v, ev)) continue;
        if (Math.abs(cross(w.u, v.u)) < 0.01) setExt(v, ev, 0);
        else if (Math.abs(dot(w.u, v.u)) < 0.01) setExt(v, ev, w.hw);
        else continue;
        own.get(v)[ev] = true; own.get(w)[e] = false;
        setExt(w, e, 0);
        break;
      }
    }
    // ---- a corner of two walls across each other goes to the one that is covered with fewer panels laid over others (a wall 9.63 m long
    // between the faces of the walls at its ends takes one big panel when it does not own its corners)
    const endRun = (w, e, x) => {                        // the stretch of panels at the end e of w if it went x past its node
      const os = w.openings;
      if (e === 0) return [-x, os.length ? os[0].s0 : w.len + ext(w, 1)];
      return [os.length ? os[os.length - 1].s1 : -ext(w, 0), w.len + x];
    };
    const laid = (w, e, x) => { const [a, b] = endRun(w, e, x); return b - a < 1e-3 ? 0 : coverRun(a, b, 0, 0).filter(pc => pc.level).length + (b - a < KIT.W[2] - FIT ? 1 : 0); };
    for (const w of lay.walls) for (const e of [0, 1]) {
      if (!own.get(w)[e] || ext(w, e) <= 0 || reaches(w, e)) continue;
      const node = e ? w.b : w.a;
      const at = lay.walls.filter(v => v !== w && (v.a === node || v.b === node));
      if (at.length !== 1) continue;
      const v = at[0], ev = v.a === node ? 0 : 1;
      if (own.get(v)[ev] || ext(v, ev) >= 0 || reaches(v, ev) || Math.abs(dot(w.u, v.u)) > 0.01) continue;
      const now = laid(w, e, ext(w, e)) + laid(v, ev, ext(v, ev));
      const then = laid(w, e, -v.hw) + laid(v, ev, w.hw);
      if (then >= now) continue;
      setExt(w, e, -v.hw); setExt(v, ev, w.hw);
      own.get(w)[e] = false; own.get(v)[ev] = true;
    }
    // the side of w (1: its left) where the other walls at its end e are (-1 when none is only on the left)
    const sideOf = (w, e) => {
      const node = e ? w.b : w.a, n = left(w.u);
      let l = 0, r = 0;
      for (const v of lay.walls) {
        if (v === w || (v.a !== node && v.b !== node)) continue;
        const d = dot(v.a === node ? v.u : mul(v.u, -1), n);
        if (d > 0.01) l++; else if (d < -0.01) r++;
      }
      return l && !r ? 1 : -1;
    };
    // ---- walls: each layer covered by panels along its box, the doors and windows in their own panels
    for (const w of lay.walls) {
      const [b0, b1] = box.get(w);
      const s0 = b0, s1 = w.len + b1;
      // what may be covered past the ends without being seen: into the box of the wall that owns the node (not past an owner end)
      const slack0 = own.get(w)[0] ? 0 : KIT.T * 0.9, slack1 = own.get(w)[1] ? 0 : KIT.T * 0.9;
      const rz = Math.atan2(w.u[1], w.u[0]) * R2D - 90;
      for (let ly = 0; ly < w.layers; ly++) {
        const off = w.layers === 1 ? 0 : (ly === 0 ? KIT.T / 2 : -KIT.T / 2);
        const fin = w.layers === 1 ? w.finL : (ly === 0 ? w.finL : w.finR);
        const look = kitLook(fin);
        // (a panel laid apart goes to one side, both layers alike: apart from each other they would leave a slit between them; at a corner of its
        // own, toward the walls that meet it there, or the slit would be beside them)
        const at = (s, lvl) => add(add(w.p0, mul(w.u, s)), mul(left(w.u), off + LEVEL * (lvl || 0)));
        // the stretches between the openings, and the panels of the doors and windows
        const cuts = [];
        let cur = s0, curSlack = slack0;
        for (const o of w.openings) {
          if (o.kind === 'gap') { cuts.push([cur, o.s0, curSlack, 0]); cur = o.s1; curSlack = 0; continue; }
          cuts.push([cur, o.s0, curSlack, o.kind === 'door' ? 0.83 : 0.7]);
          const c = o.mid;
          const model = o.kind === 'door' ? doorModel(look.s) : windowModel(look.s);
          const p = at(c, 0);
          // (three styles have no panel with a door: the one of a look-alike gets the texture of the wall)
          const dl = o.kind === 'door' && !look.mat && !doorHas(look.s) ? { s: look.s, mat: { index: 0, model: wallModel(look.s), txd: 'all_walls', texture: WALL_STYLES[look.s][0], color: '0xFF7F7F7F' } } : look;
          put(have(model) ? model : wallModel(look.s), p[0], p[1], z0 + KIT.H / 2, 0, 0, rz, dl, 'wall');
          cur = o.s1; curSlack = o.kind === 'door' ? 0.83 : 0.7;
        }
        cuts.push([cur, s1, curSlack, slack1]);
        for (const [a, b, sa, sb] of cuts) {
          if (b - a < 1e-3) continue;
          for (const pc of coverRun(a, b, sa, sb, true)) {
            const model = pc.w === KIT.W[0] && have(bigModel(look.s)) ? bigModel(look.s) : (pc.w === KIT.W[2] ? smallModel(look.s) : wallModel(look.s));
            const end = !pc.level ? -1 : pc.a <= s0 + 1e-3 ? 0 : pc.b >= s1 - 1e-3 ? 1 : -1;
            const p = at((pc.a + pc.b) / 2, pc.level * (end < 0 ? -1 : sideOf(w, end)));
            // (on the top story the tops of the walls are seen from the roof: the one laid apart also goes a little lower)
            put(model, p[0], p[1], z0 + KIT.H / 2 - (pc.level && k === layouts.length - 1 ? LEVEL / 2 : 0), 0, 0, rz, look, 'wall');
            if (pc.out > 0.005) issues.push({ kind: 'short-wall', story: k, at: p, size: pc.out });
          }
        }
      }
    }
    // ---- floors and ceilings: each room covered by tiles (the panels lying down) inside its walls
    const below = k > 0 ? plan.stories[k - 1].stairs.map(q => kitHole(plan, q)) : [];
    const top = k === plan.stories.length - 1;
    const above = top ? [] : plan.stories[k].stairs.map(q => kitHole(plan, q));      // (a stair of the last story goes nowhere: it is not made)
    const outline = storyOutline(lay);
    const regions = lay.rooms.map(room => roomRegions(lay, room));
    const slab = (part, holes) => {
      const res = lay.rooms.map((room, i) => ({ room, R: regions[i], r: coverTiles(regions[i].V, regions[i].A, regions[i].frames, holes) }));
      // all the rooms with the same finish: one grid for the whole story may need fewer tiles (they go on under the walls inside, as Auto Criar does)
      const f0 = finish(lay.rooms[0], part);
      if (lay.rooms.length > 1 && outline.outer.length === 1 && lay.rooms.every(r => sameFin(finish(r, part), f0))) {
        const V = outline.inner[0], whole = coverTiles(V, outline.outer[0], framesOf(V), [...holes, ...outline.courts]);
        if (!whole.issues.length && whole.tiles.length < res.reduce((n, x) => n + x.r.tiles.length, 0)) return [{ room: lay.rooms[0], R: null, r: whole }];
      }
      // a room the tiles cannot cover inside its walls (too narrow): they may go on under the floors of the rooms beside it, hidden under their tiles
      for (const x of res) {
        if (!x.r.issues.length || !x.R.shared) continue;
        const V = x.R.V, e = unit(sub(V[1], V[0])), inner = add(mul(add(V[0], V[1]), 0.5), mul(left(e), 0.01));
        const big = outline.outer.find(o => inPoly(inner, o));
        if (!big) continue;
        const r2 = coverTiles(V, big, x.R.frames, [...holes, ...outline.courts]);
        if (r2.issues.length >= x.r.issues.length) continue;
        for (const t of r2.tiles) t.over = !rectInside(t.corners, x.R.A, 0.0015);
        x.r = r2;
      }
      // a room smaller than the smallest piece, with nothing beside it: one piece that goes past its walls, better than no floor
      for (const x of res) if (x.R && !x.r.tiles.length && x.r.issues.length) x.r = overTile(x.R, holes) || x.r;
      // those tiles lie farther from the face that shows than the tiles of the other rooms they go under
      const all = res.flatMap(x => x.r.tiles.map(t => ({ t, room: x.room })));
      for (const a of all) {
        if (!a.t.over) continue;
        const hit = all.filter(b => b !== a && convexOverlap(b.t.corners, a.t.corners, 0.004));
        const lv = new Set(hit.map(b => b.t.level));
        let L = Math.max(0, ...hit.filter(b => b.room !== a.room && !b.t.over).map(b => b.t.level + 1));
        while (lv.has(L)) L++;
        a.t.level = L;
      }
      return res;
    };
    // the tiles of a floor go down one LEVEL for each level: the whole floor goes up by the deepest one, so even that one stays FLOOR_UP over the
    // ground (on the ground story the ground showed through it). A room with walls at odd angles takes many tiles over one another: they go closer, so its
    // floor stays under the feet of the furniture
    const most = (list) => Math.max(0, ...list.flatMap(x => x.r.tiles.map(t => t.level || 0))), apart = (n) => Math.max(8e-4, Math.min(LEVEL, 0.03 / Math.max(1, n)));
    const floors = slab('floor', below), deep = most(floors);
    tops.push(z0 + FLOOR_UP + apart(deep) * deep);
    for (const x of floors) {
      for (const is of x.r.issues) issues.push({ ...is, story: k, room: x.room.id, part: 'floor' });
      placeTiles(x.r.tiles, kitLook(finish(x.room, 'floor')), z0 - KIT.T / 2 + FLOOR_UP + apart(deep) * deep, -apart(deep), put, have);
    }
    const ceils = !top || plan.ceil ? slab('ceil', above) : [];
    for (const x of ceils) {
      for (const is of x.r.issues) issues.push({ ...is, story: k, room: x.room.id, part: 'ceil' });
      placeTiles(x.r.tiles, kitLook(finish(x.room, 'ceil')), z0 + KIT.CEIL + KIT.T / 2, apart(most(ceils)), put, have);
    }
    // ---- stairs (as Auto Criar makes them: steps of small panels lying down, each over the back of the one below, and panels on the slope under them)
    if (k < plan.stories.length - 1) for (const q of plan.stories[k].stairs) {
      const sr = stairRect(plan, q);
      const room = lay.rooms.find(r => inPoly(sr.foot, r.pts)) || lay.rooms[0];
      const look = kitLook(room ? finish(room, 'floor') : DEFAULT_FIN.floor);
      const steps = Math.round(P / 0.19), rise = P / steps, depth = sr.run / steps;
      const slope = Math.atan2(P, sr.run), th = slope * R2D;
      const rz0 = q.a - 90;
      const at = (sx, sy) => add(add(sr.foot, mul(sr.up, sy)), mul(sr.side, sx));
      for (let n = 0; n < steps; n++) {
        const p = at(0, n * depth + KIT.W[2] / 2);
        put(smallModel(look.s), p[0], p[1], z0 + (n + 1) * rise - 0.03 - KIT.T / 2, 0, 90, rz0, look, 'stair');
      }
      const sn = Math.sin(slope), cs = Math.cos(slope);
      for (let n = 0; n < 3; n++) {
        const along = (n + 0.5) * KIT.H;
        const p = at(0, cs * along + 0.09 * sn);
        put(wallModel(look.s), p[0], p[1], z0 - 0.057 + sn * along - 0.09 * cs, 0, 90 - th, rz0 + 90, look, 'stair');
      }
    }
  });
  return { items, issues, tops };
}
const DOOR_HAS = new Set([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 18]);
const doorHas = (s) => DOOR_HAS.has(s);

// The region a room's floor has to show (inside its walls) and where its tiles may go (up to the middle of a wall shared with another room, up
// to the outside face of an outside wall), and the directions its tiles may follow (its walls)
export function roomRegions(lay, room) {
  const n = room.pts.length;
  const inset = [], outset = [], faces = [];
  let shared = false;
  for (let i = 0; i < n; i++) {
    const a = room.pts[i], b = room.pts[(i + 1) % n];
    const ws = lay.walls.filter(w => (w.L === room || w.R === room) && distSeg(w.p0, a, b) < 0.02 && distSeg(w.p1, a, b) < 0.02);
    const hw = ws.length ? Math.min(...ws.map(w => w.hw)) : KIT.T / 2;
    // (an edge partly against another room: only up to the middle of the wall, all along it)
    const sh = ws.some(w => w.L && w.R);
    if (sh) shared = true;
    // (the tiles of two rooms may meet a few mm past the middle of the wall: it covers them; at an outside wall they stop 1 cm before its face,
    // where a panel laid apart (6 mm in) would not have its face in the plane of their ends)
    const out = sh ? -0.003 : -(hw - 0.01);
    outset.push(out);
    faces.push(hw);
    // under a door or a passage the floor shows up to the middle of the wall (or its outside face): there it has to be covered too
    inset.push(ws.some(w => w.openings.some(o => o.kind !== 'window')) ? out + 0.002 : hw);
  }
  const V = offsetPoly(room.pts, inset), A = offsetPoly(room.pts, outset);
  const angs = [];
  for (let i = 0; i < n; i++) {
    const d = sub(room.pts[(i + 1) % n], room.pts[i]);
    let a = Math.atan2(d[1], d[0]);
    a = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    if (!angs.some(x => Math.abs(x.a - a) < 1e-3 || Math.abs(Math.abs(x.a - a) - Math.PI / 2) < 1e-3)) angs.push({ a, l: len(d) });
    else angs.find(x => Math.abs(x.a - a) < 1e-3 || Math.abs(Math.abs(x.a - a) - Math.PI / 2) < 1e-3).l += len(d);
  }
  angs.sort((p, q) => q.l - p.l);
  // V: the floor that shows (under the doors too), A: what the tiles cover, I: the room between the faces of its walls
  return { V, A, I: offsetPoly(room.pts, faces), shared, frames: angs.map(x => x.a).slice(0, 4) };
}

// The directions a polygon follows (its edges' angles within 90 degrees, the longest first), for the grids of the tiles
function framesOf(pts) {
  const angs = [];
  pts.forEach((p, i) => {
    const d = sub(pts[(i + 1) % pts.length], p), a = ((Math.atan2(d[1], d[0]) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    const same = angs.find(x => Math.abs(x.a - a) < 1e-3 || Math.abs(Math.abs(x.a - a) - Math.PI / 2) < 1e-3);
    if (same) same.l += len(d); else angs.push({ a, l: len(d) });
  });
  return angs.sort((x, y) => y.l - x.l).map(x => x.a).slice(0, 4);
}

// The outline of a story (where its outside walls are), as far as a floor may go under them: { outer: [polygons], courts: [where it may not go],
// inner: [the outer ones at the inside faces of the walls] }
export function storyOutline(lay) {
  const ext = lay.walls.filter(w => !w.L !== !w.R).map(w => (w.L ? { from: w.a, to: w.b, w } : { from: w.b, to: w.a, w }));
  const used = new Set(), loops = [];
  for (const e0 of ext) {
    if (used.has(e0)) continue;
    const loop = [];
    let e = e0;
    for (let guard = 0; e && !used.has(e) && guard < 999; guard++) {
      used.add(e); loop.push(e);
      const din = unit(sub(lay.nodes[e.to], lay.nodes[e.from]));
      // where two outlines touch at a point, the one that turns most to the right
      const nx = ext.filter(o => o.from === e.to && !used.has(o));
      nx.sort((p, q) => turn(din, p) - turn(din, q));
      e = nx[0];
      if (e === e0) break;
    }
    if (loop.length < 3) continue;
    const pts = loop.map(o => lay.nodes[o.from]);
    // (1 cm inside the outside face: a panel of the wall laid apart (6 mm in) would have its face in the plane of the end of a tile)
    const poly = offsetSteps(pts, loop.map(o => -(o.w.hw - 0.01)));
    // (under a door or a passage of an outside wall the floor shows up to its outside face)
    loops.push({ pts, poly, ccw: area(pts) > 0, inner: offsetSteps(pts, loop.map(o => (o.w.openings.some(x => x.kind !== 'window') ? -(o.w.hw - 0.012) : o.w.hw))) });
  }
  // (inner: the outer ones at the inside faces of their walls)
  return { outer: loops.filter(l => l.ccw).map(l => l.poly), courts: loops.filter(l => !l.ccw).map(l => l.poly), inner: loops.filter(l => l.ccw).map(l => l.inner) };
  function turn(din, o) { const d = unit(sub(lay.nodes[o.to], lay.nodes[o.from])); return Math.atan2(cross(din, d), dot(din, d)); }
}

// The piece for a room no tile fits in: the one that covers the most of it, then the smallest, in the middle of the room
function overTile({ V, frames }, holes) {
  let best = null;
  for (const ang of frames.length ? frames : [0]) {
    const v = V.map(p => toF(p, ang)), us = v.map(p => p[0]), vs = v.map(p => p[1]), u0 = Math.min(...us), v0 = Math.min(...vs), w = Math.max(...us) - u0, d = Math.max(...vs) - v0;
    for (const width of KIT.W) for (const [a, b, long] of [[KIT.H, width, 'u'], [width, KIT.H, 'v']]) {
      const t = { ang, u0: u0 + (w - a) / 2, v0: v0 + (d - b) / 2, a, b, long };
      t.corners = rectCorners(ang, t.u0, t.v0, a, b);
      if (holes.some(h => polyHit(t.corners, h, 0.003))) continue;
      const lack = Math.max(0, w - a) + Math.max(0, d - b), score = lack * 1000 + a * b;
      if (!best || score < best.score) best = { score, t };
    }
  }
  return best && { tiles: [best.t], issues: [{ kind: 'floor-over', at: centroid(ccw(V)) }] };
}

// Tiles (the panels lying down: 3.5 m by 1.61, 3.21 or 9.63 m, and the huge one of 10.5 x 9.63) over the region V, inside A and out of the
// holes (stairs). Greedy: the first point of V not covered yet gets the tile that covers the most of what is left. Returns { tiles: [{ ang, u0, v0, a, b,
// level }], issues } (a part of V that no tile could cover without going out of A).
const SIZES = [[KIT.H, KIT.W[0], 'big'], [KIT.H, KIT.W[1], 'wall'], [KIT.H, KIT.W[2], 'small']];
const toF = (p, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]; };
export function coverTiles(V, A, frames, holes = []) {
  // (while a corner is dragged the plan is made again at each step: a floor and its ceiling, and the rooms that did not change, are the same ones)
  const key = JSON.stringify([V, A, frames, holes]);
  let r = covers.get(key);
  covers.delete(key);
  if (!r) { r = coverNew(V, A, frames, holes); if (covers.size >= 200) covers.delete(covers.keys().next().value); }
  covers.set(key, r);
  return { tiles: r.tiles.map(t => ({ ...t })), issues: r.issues.map(i => ({ ...i })) };
}
const covers = new Map();             // what was covered -> its tiles, the last ones used at the end
function coverNew(V, A, frames, holes) {
  if (Math.abs(area(V)) < 0.05) return { tiles: [], issues: [] };
  for (const ang of frames.length ? frames : [0]) {
    const g = gridCover(V, A, ang, holes);
    if (g) return { tiles: g, issues: [] };
  }
  return stripCover(V, A, frames, holes);
}

// A room whose walls all follow one frame (a rectangle, an L, a U...): it is cut in rectangles, and each one gets rows of tiles that end flush
// with it (the last tile of a row over the one before). Out of each rectangle the tiles go only under the walls. null when the room does not follow
// the frame or a tile would go out of where it may
function gridCover(V, A, ang, holes) {
  const v = V.map(p => toF(p, ang));
  const straight = (pts) => pts.every((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.abs(p[0] - q[0]) < 1e-4 || Math.abs(p[1] - q[1]) < 1e-4; });
  if (!straight(v)) return null;
  const hs = holes.map(h => h.map(p => toF(p, ang)));
  if (!hs.every(straight)) return null;
  // the slack of each edge of V: how far out A is from it
  const a = A.map(p => toF(p, ang));
  const out = (o, d) => {                                   // how far from o along d the boundary of A is
    let t = Infinity;
    for (let i = 0; i < a.length; i++) {
      const e0 = a[i], e = sub(a[(i + 1) % a.length], e0), den = cross(d, e);
      if (Math.abs(den) < 1e-12) continue;
      const r = sub(e0, o), tt = cross(r, e) / den, uu = cross(r, d) / den;
      if (tt >= -1e-6 && uu >= -1e-9 && uu <= 1 + 1e-9) t = Math.min(t, Math.max(0, tt));
    }
    return t;
  };
  const slackAt = (p, q) => {
    // the edge p-q of V (inside the room, between two of its rectangles, it has none): the least of how far out A is from it along it
    const n = v.length;
    for (let i = 0; i < n; i++) {
      const e0 = v[i], e1 = v[(i + 1) % n];
      const onX = Math.abs(e0[0] - e1[0]) < 1e-4 && Math.abs(p[0] - e0[0]) < 1e-4 && Math.abs(q[0] - e0[0]) < 1e-4 && Math.min(p[1], q[1]) >= Math.min(e0[1], e1[1]) - 1e-4 && Math.max(p[1], q[1]) <= Math.max(e0[1], e1[1]) + 1e-4;
      const onY = Math.abs(e0[1] - e1[1]) < 1e-4 && Math.abs(p[1] - e0[1]) < 1e-4 && Math.abs(q[1] - e0[1]) < 1e-4 && Math.min(p[0], q[0]) >= Math.min(e0[0], e1[0]) - 1e-4 && Math.max(p[0], q[0]) <= Math.max(e0[0], e1[0]) + 1e-4;
      if (!onX && !onY) continue;
      const nn = onX ? [1, 0] : [0, 1], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const d = inPoly(add(m, mul(nn, 1e-3)), v, false) ? mul(nn, -1) : nn;
      let s = Infinity;
      for (const f of [0.002, 0.25, 0.5, 0.75, 0.998]) s = Math.min(s, out(add(p, mul(sub(q, p), f)), d));
      return s === Infinity ? 0 : s;
    }
    return 0;
  };
  const us = [...new Set([...v, ...hs.flat()].map(p => Math.round(p[0] * 1e4) / 1e4))].sort((x, y) => x - y);
  const vs = [...new Set([...v, ...hs.flat()].map(p => Math.round(p[1] * 1e4) / 1e4))].sort((x, y) => x - y);
  const inside = (cu, cv) => inPoly([cu, cv], v, false) && !hs.some(h => inPoly([cu, cv], h, false));
  // cells of the grid of every corner, joined in rectangles (first along u, then rows with the same span)
  const cell = [];
  for (let j = 0; j + 1 < vs.length; j++) {
    cell.push([]);
    for (let i = 0; i + 1 < us.length; i++) cell[j].push(inside((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2));
  }
  const used = cell.map(r => r.map(() => false));
  const rects = [];
  for (let j = 0; j < cell.length; j++) for (let i = 0; i < cell[j].length; i++) {
    if (!cell[j][i] || used[j][i]) continue;
    let i1 = i; while (i1 + 1 < cell[j].length && cell[j][i1 + 1] && !used[j][i1 + 1]) i1++;
    let j1 = j;
    while (j1 + 1 < cell.length) { let ok = true; for (let x = i; x <= i1; x++) if (!cell[j1 + 1][x] || used[j1 + 1][x]) { ok = false; break; } if (!ok) break; j1++; }
    for (let y = j; y <= j1; y++) for (let x = i; x <= i1; x++) used[y][x] = true;
    rects.push([us[i], vs[j], us[i1 + 1], vs[j1 + 1]]);
  }
  const tiles = [];
  for (const [u0, v0, u1, v1] of rects) {
    // each side: on the edge of V it may go out up to A; inside the room it ends at the next rectangle (or goes over it, see below)
    const sU0 = slackAt([u0, v0], [u0, v1]), sU1 = slackAt([u1, v0], [u1, v1]), sV0 = slackAt([u0, v0], [u1, v0]), sV1 = slackAt([u0, v1], [u1, v1]);
    const U0 = u0 - sU0 + 5e-4, U1 = u1 + sU1 - 5e-4, V0 = v0 - sV0 + 5e-4, V1 = v1 + sV1 - 5e-4;
    // the 3.5 m side across u or across v: of the ways that stay where the tiles may go, the one with fewer tiles
    const way = (longU) => {
      // (each side the fewer of: the whole of where the tiles may go, or just the room with the tiles going under the walls as far as needed)
      const fewer = (p, q) => (q && q.length < p.length ? q : p);
      const cols = fewer(cover35(...(longU ? [U0, U1] : [V0, V1])), fit35(...(longU ? [u0, u1, U0, U1] : [v0, v1, V0, V1])));
      const rows = fewer(coverRun(...(longU ? [V0, V1] : [U0, U1]), 0, 0), fitRun(...(longU ? [v0, v1, V0, V1] : [u0, u1, U0, U1])));
      const list = [];
      for (const c of cols) for (const r of rows) {
        const t = longU ? { ang, u0: c.a, v0: r.a, a: c.b - c.a, b: r.b - r.a } : { ang, u0: r.a, v0: c.a, a: r.b - r.a, b: c.b - c.a };
        t.kind = tileKind(r.w); t.long = longU ? 'u' : 'v';
        t.corners = rectCorners(ang, t.u0, t.v0, t.a, t.b);
        list.push(t);
      }
      return list.every(t => rectInside(t.corners, A, 0.0015) && !holes.some(h => polyHit(t.corners, h, 0.003))) ? list : null;
    };
    const w1 = way(true), w2 = way(false);
    const pick = w1 && (!w2 || w1.length <= w2.length) ? w1 : w2;
    if (!pick) return null;
    tiles.push(...pick);
  }
  // every tile where it may be, the levels of the ones that overlap
  setLevels(tiles);
  return tiles;
}
const tileKind = (w) => (w > 9 ? 'big' : w > 3 ? 'wall' : 'small');
// The 3.5 m side of the tiles along [lo, hi]: tiles of 3.5, the last one flush with the end over the one before (a stretch shorter than 3.5 m cannot be
// covered with it: the caller tries the other way)
function cover35(lo, hi) {
  const out = [], L = hi - lo;
  if (L < 1e-3) return out;
  if (L < KIT.H - 1e-6) return [{ a: lo, b: lo + KIT.H, short: true }];
  let x = lo;
  while (hi - x > 1e-3) {
    if (hi - x >= KIT.H - 1e-6) { out.push({ a: x, b: x + KIT.H }); x += KIT.H; } else { out.push({ a: hi - KIT.H, b: hi }); break; }
  }
  return out;
}
// [lo, hi] covered by tiles of 3.5 m one after the other, staying in [LO, HI] (null when they do not fit there)
function fit35(lo, hi, LO, HI) {
  const n = Math.max(1, Math.ceil((hi - lo) / KIT.H - 1e-6)), L = n * KIT.H;
  if (L > HI - LO + 1e-6) return null;
  const a = Math.min(Math.max(lo - (L - (hi - lo)) / 2, LO), HI - L);
  return Array.from({ length: n }, (_, i) => ({ a: a + i * KIT.H, b: a + (i + 1) * KIT.H }));
}
// [lo, hi] covered by panels staying in [LO, HI]: each one the smallest that covers what is left, or the biggest that has room (null when even
// the small one has no room)
function fitRun(lo, hi, LO, HI) {
  const out = [];
  // one panel that covers it all, where it has the same room past each end
  const one = [...KIT.W].reverse().find(w => w >= hi - lo - 1e-4 && w <= HI - LO + FIT);
  if (one) {
    const a = one > HI - LO ? LO - (one - (HI - LO)) / 2 : Math.min(Math.max(lo - (one - (hi - lo)) / 2, LO), HI - one);
    return [{ a, b: a + one, w: one, level: 0 }];
  }
  let x = Math.max(LO, Math.min(lo, HI));
  if (x > lo + 1e-6) return null;
  while (hi - x > 1e-3) {
    const left = hi - x, room = HI - x + FIT;
    const w = [...KIT.W].reverse().find(w => w >= left - 1e-4 && w <= room) ?? KIT.W.find(w => w <= room);
    if (w === undefined) {
      if (HI - LO < KIT.W[2]) return null;
      out.push({ a: HI - KIT.W[2], b: HI, w: KIT.W[2], level: 1 });
      break;
    }
    // (a single one goes where it covers the stretch with the same room past each end)
    const a = out.length || w <= left ? x : Math.min(Math.max(lo - (w - left) / 2, LO), HI - w);
    out.push({ a, b: a + w, w, level: 0 });
    x = a + w;
  }
  return out;
}
function setLevels(tiles) {
  // a color for each tile that differs from the ones it overlaps (the most overlapped first, so few levels are needed)
  const nb = tiles.map((t, i) => tiles.map((o, j) => (j !== i && convexOverlap(o.corners, t.corners, 0.004) ? j : -1)).filter(j => j >= 0));
  const order = tiles.map((t, i) => i).sort((i, j) => nb[j].length - nb[i].length || i - j);
  tiles.forEach(t => { t.level = -1; });
  for (const i of order) {
    const lv = new Set(nb[i].map(j => tiles[j].level));
    let L = 0; while (lv.has(L)) L++;
    tiles[i].level = L;
  }
}

// How far the floor may go beside the edge P-Q of V (in the frame of angle phi, the room up): the edge i of A when A has the corners of V, else the
// edge of A along it that is the nearest below it (A may have fewer corners: a short wall that its offset closed). ve itself when there is none
function besideIn(A, i, P, Q, phi, ve) {
  if (i >= 0) return Math.max(toF(A[i], phi)[1], toF(A[(i + 1) % A.length], phi)[1]);
  let best = null;
  const lo = Math.min(P[0], Q[0]), hi = Math.max(P[0], Q[0]);
  for (let k = 0; k < A.length; k++) {
    const a = toF(A[k], phi), b = toF(A[(k + 1) % A.length], phi);
    if (Math.abs(a[1] - b[1]) > 1e-3 || a[1] > ve + 1e-3 || Math.max(a[0], b[0]) < lo || Math.min(a[0], b[0]) > hi) continue;
    if (best === null || a[1] > best) best = a[1];
  }
  return best ?? ve;
}

// Any other room (walls out of the frame): a row of tiles along each of those walls, flush with how far the floor may go under it, then rows of tiles
// along the main frame over what is left (they reach the rows along the walls, so they need not follow them). What no tile could cover is reported.
function stripCover(V, A, frames, holes) {
  const f0 = frames.length ? frames[0] : 0, tiles = [];
  const n = V.length;
  const valid = (c) => rectInside(c, A, 0.0015) && !holes.some(h => polyHit(c, h, 0.003));
  const D = KIT.W[2];
  for (let i = 0; i < n; i++) {
    const p = V[i], q = V[(i + 1) % n], d = sub(q, p);
    const phi = Math.atan2(d[1], d[0]);
    const off = ((phi - f0) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2);
    if (off < 1e-3 || Math.PI / 2 - off < 1e-3) continue;
    // the edge in its own frame: from ua to ub at v = ve, the room up (+v); the edge of A beside it lower
    const P = toF(p, phi), Q = toF(q, phi), ve = P[1];
    const vA = besideIn(A, A.length === n ? i : -1, P, Q, phi, ve) + 5e-4, v0 = Math.min(vA, ve);
    // the 3.5 m side along the wall (1.61 m into the room), or the panels across it (3.5 m into the room) when the wall is short; a tile that would go
    // out of A at a corner slides along the wall, as little as it can
    let pick = null;
    for (const deep of [D, KIT.H]) {
      const run = deep === D ? cover35s(P[0], Q[0], P[0] - 2, Q[0] + 2) : coverRun(P[0], Q[0], 0.07, 0.07);
      if (!run) continue;
      const got = [];
      for (const c of run) {
        const w = c.b - c.a;
        let best = null;
        for (let k = 0; k <= 30 && !best; k++) for (const sgn of k ? [1, -1] : [1]) {
          const u0 = c.a + sgn * k * 0.05, cr = rectCorners(phi, u0, v0, w, deep);
          if (valid(cr)) { best = { ang: phi, u0, v0, a: w, b: deep, long: deep === D ? 'u' : 'v', corners: cr }; break; }
        }
        if (best) got.push(best);
      }
      if (!pick || got.length / run.length > pick.score) pick = { got, score: got.length / run.length };
      if (got.length === run.length) break;
    }
    if (pick) tiles.push(...pick.got);
  }
  bandCover(V, A, f0, holes, tiles);
  patchCover(V, A, [...new Set([...frames, ...tiles.map(t => t.ang)])], holes, tiles, valid);
  dropSpare(V, holes, tiles);
  setLevels(tiles);
  return { tiles, issues: coverGaps(V, holes, tiles) };
}

// Points of V still not covered: each gets the tile (any size, along any wall) that covers the most of them, flush with where the floor may go
function patchCover(V, A, frames, holes, tiles, valid) {
  const pts = uncovered(V, holes, tiles, 0.1, 0.05);
  if (!pts.length) return;
  const B = new Map(), key = (x, y) => Math.floor(x) + ',' + Math.floor(y);
  pts.forEach((p, i) => { const k = key(p[0], p[1]); if (!B.has(k)) B.set(k, []); B.get(k).push(i); });
  const done = new Uint8Array(pts.length);
  const near = (c) => {
    const out = [], cx = c.map(q => q[0]), cy = c.map(q => q[1]);
    for (let x = Math.floor(Math.min(...cx)); x <= Math.floor(Math.max(...cx)); x++) for (let y = Math.floor(Math.min(...cy)); y <= Math.floor(Math.max(...cy)); y++) { const l = B.get(x + ',' + y); if (l) for (const i of l) if (!done[i]) out.push(i); }
    return out;
  };
  const AF = frames.map(ang => ({ ang, a: A.map(p => toF(p, ang)), t: A.map(p => { const q = toF(p, ang); return [q[1], q[0]]; }) }));
  const SZ = [[KIT.H, KIT.W[2]], [KIT.H, KIT.W[1]], [KIT.H, KIT.W[0]], [KIT.W[2], KIT.H], [KIT.W[1], KIT.H], [KIT.W[0], KIT.H]];
  for (let i = 0; i < pts.length; i++) {
    if (done[i]) continue;
    const p = pts[i];
    let best = null;
    for (const F of AF) {
      const [pu, pv] = toF(p, F.ang);
      const ru = crossAt(F.a, pv).find(r => r[0] <= pu + 1e-6 && r[1] >= pu - 1e-6), rv = crossAt(F.t, pu).find(r => r[0] <= pv + 1e-6 && r[1] >= pv - 1e-6);
      for (const [a, b] of SZ) {
        const us = [pu - 0.01, pu - a + 0.01, pu - a / 2], vs = [pv - 0.01, pv - b + 0.01, pv - b / 2];
        if (ru) us.push(ru[0] + 0.002, ru[1] - a - 0.002);
        if (rv) vs.push(rv[0] + 0.002, rv[1] - b - 0.002);
        for (const u0 of us) {
          if (u0 > pu + 1e-6 || u0 + a < pu - 1e-6) continue;
          for (const v0 of vs) {
            if (v0 > pv + 1e-6 || v0 + b < pv - 1e-6) continue;
            const c = rectCorners(F.ang, u0, v0, a, b);
            if (!valid(c)) continue;
            let gain = 0;
            for (const j of near(c)) if (convexHas(c, pts[j], -1e-4)) gain++;
            if (best && gain <= best.gain) continue;
            best = { gain, t: { ang: F.ang, u0, v0, a, b, long: a === KIT.H ? 'u' : 'v', corners: c } };
          }
        }
      }
    }
    if (!best) { for (const j of near([sub(p, [0.3, 0.3]), add(p, [0.3, 0.3])])) if (dist(pts[j], p) < 0.3) done[j] = 1; continue; }
    // (a crack of a few centimeters along a slanted wall would take a tile every 2 cm: it stays)
    if (best.gain >= 4) tiles.push(best.t);
    for (const j of near(best.t.corners)) if (convexHas(best.t.corners, pts[j], -1e-4)) done[j] = 1;
  }
}
// The tiles whose floor the others cover already go out (the last ones put first): fewer objects, and fewer levels one over the other
function dropSpare(V, holes, tiles) {
  const v = ccw(V);
  // is there floor that only the tile t covers: over it, along the walls in it and along the edges of the tiles that cross it?
  const needed = (t) => {
    const near = tiles.filter(o => o !== t && convexOverlap(o.corners, t.corners, 0.001));
    const need = (p) => !near.some(o => convexHas(o.corners, p, -1e-4)) && inPoly(p, V) && !holes.some(h => inPoly(p, h) || distPoly(p, h) < 0.01);
    for (const step of [0.4, 0.05]) for (let x = step / 2; x < t.a; x += step) for (let y = step / 2; y < t.b; y += step) if (need(rectCorners(t.ang, t.u0 + x, t.v0 + y, 0, 0)[0])) return true;
    const along = (poly, off) => {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], d = left(unit(sub(b, a))), m = Math.max(1, Math.ceil(dist(a, b) / 0.01));
        for (let k = 0; k <= m; k++) { const p = add(add(a, mul(sub(b, a), k / m)), mul(d, off)); if (convexHas(t.corners, p, -1e-4) && need(p)) return true; }
      }
      return false;
    };
    return along(v, 0.003) || along(t.corners, 0.003) || near.some(o => along(o.corners, -0.003));
  };
  for (let i = tiles.length - 1; i >= 0 && tiles.length > 1; i--) if (!needed(tiles[i])) tiles.splice(i, 1);
}

// Points of V (out of the holes) that no tile covers: a grid of step `step` inside, and the edges of V and of the tiles closely
function uncovered(V, holes, tiles, step, along = 0.01) {
  const B = new Map();
  for (const t of tiles) {
    const cx = t.corners.map(c => c[0]), cy = t.corners.map(c => c[1]);
    for (let i = Math.floor(Math.min(...cx)); i <= Math.floor(Math.max(...cx)); i++) for (let j = Math.floor(Math.min(...cy)); j <= Math.floor(Math.max(...cy)); j++) {
      const k = i + ',' + j; if (!B.has(k)) B.set(k, []); B.get(k).push(t);
    }
  }
  const covered = (p) => (B.get(Math.floor(p[0]) + ',' + Math.floor(p[1])) || []).some(t => convexHas(t.corners, p, -1e-4));
  const out = [];
  // a point on the edge of a hole (or a few millimeters from it) is in the hole: a tile that ends there leaves no gap, only the hole a little wider
  const test = (p) => { if (inPoly(p, V) && !covered(p) && !holes.some(h => inPoly(p, h) || distPoly(p, h) < 0.01)) out.push(p); };
  const xs = V.map(p => p[0]), ys = V.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) test([x, y]);
  const edges = (poly, off) => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], n = left(unit(sub(b, a))), m = Math.max(1, Math.ceil(dist(a, b) / 0.01));
      for (let k = 0; k <= m; k++) { const p = add(a, mul(sub(b, a), k / m)); test(add(p, mul(n, off))); }
    }
  };
  edges(ccw(V), 0.003);
  for (const t of tiles) edges(t.corners, -0.003);
  return out;
}

// Intervals [[a, b]...] where the line v (in the frame ang) is inside the polygon
function crossAt(poly, v) {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > v) !== (b[1] > v)) xs.push(a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]));
  }
  xs.sort((x, y) => x - y);
  const out = [];
  for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > 1e-9) out.push([xs[k], xs[k + 1]]);
  return out;
}
const iUnion = (l) => { const s = l.slice().sort((x, y) => x[0] - y[0]), o = []; for (const r of s) { if (o.length && r[0] <= o[o.length - 1][1] + 1e-9) o[o.length - 1][1] = Math.max(o[o.length - 1][1], r[1]); else o.push(r.slice()); } return o; };
const iMinus = (l, m) => { let cur = l.map(r => r.slice()); for (const [c, d] of m) { const nx = []; for (const [a, b] of cur) { if (d <= a || c >= b) { nx.push([a, b]); continue; } if (c > a) nx.push([a, c]); if (d < b) nx.push([d, b]); } cur = nx; } return cur.filter(r => r[1] - r[0] > 1e-6); };
const iAnd = (l, m) => { const o = []; for (const [a, b] of l) for (const [c, d] of m) { const x = Math.max(a, c), y = Math.min(b, d); if (y - x > 1e-9) o.push([x, y]); } return o; };

// Rows along the frame ang over what V still needs (out of the tiles there already and the holes), inside A. Each row is as tall as it can be
// (3.5 m, or 3.21 or 1.61 m with the tiles turned) while every piece of it still fits.
function bandCover(V, A, ang, holes, tiles) {
  const v = V.map(p => toF(p, ang)), a = A.map(p => toF(p, ang));
  const hs = holes.map(h => h.map(p => toF(p, ang)));
  const mine = () => tiles.map(t => t.corners.map(p => toF(p, ang)));
  let others = mine();
  const crit = [...v, ...a, ...hs.flat()].map(p => p[1]);
  const need = (y) => iMinus(iMinus(crossAt(v, y), iUnion(others.flatMap(r => crossAt(r, y).map(([x0, x1]) => [x0 + 1e-4, x1 - 1e-4])))), iUnion(hs.flatMap(h => crossAt(h, y))));
  const okAt = (y) => iMinus(crossAt(a, y).map(([x0, x1]) => [x0 + 0.0015, x1 - 0.0015]), iUnion(hs.flatMap(h => crossAt(h, y).map(([x0, x1]) => [x0 - 0.003, x1 + 0.003]))));
  const samples = (b0, b1) => {
    const ys = [b0 + 1e-6, b1 - 1e-6];
    for (let y = b0; y < b1; y += 0.04) ys.push(y);
    for (const c of crit) if (c > b0 && c < b1) ys.push(c - 1e-6, c + 1e-6);
    for (const r of others) for (const p of r) if (p[1] > b0 && p[1] < b1) ys.push(p[1] - 1e-6, p[1] + 1e-6);
    return ys;
  };
  const vMin = Math.min(...v.map(p => p[1])), vMax = Math.max(...v.map(p => p[1]));
  const OPTS = [[KIT.H, 'v'], [KIT.W[1], 'u'], [KIT.W[2], 'u']];
  // the pieces of the row [b0, b1]: null when some part of it cannot be covered
  const rowTiles = (b0, b1, h, long, partial) => {
    const ys = samples(b0, b1);
    const nd = iUnion(ys.flatMap(y => need(y)).map(([x0, x1]) => [x0 - 0.002, x1 + 0.002]));
    if (!nd.length) return [];
    let ok = null;
    for (const y of ys) { const o = okAt(y); ok = ok ? iAnd(ok, o) : o; if (!ok.length) break; }
    ok = iUnion(ok || []);
    const out = [];
    for (const [n0, n1] of nd) {
      const box = ok.find(([x0, x1]) => x0 <= n0 + 1e-6 && x1 >= n1 - 1e-6);
      const parts = box ? [[n0, n1, box]] : partial ? iAnd([[n0, n1]], ok).map(([x0, x1]) => [x0, x1, ok.find(r => r[0] <= x0 + 1e-6 && r[1] >= x1 - 1e-6)]) : null;
      if (!parts) return null;
      for (const [p0, p1, [o0, o1]] of parts) {
        // (only what the tiles of this row do not cover yet: one tile may cover several narrow gaps between the tiles along the walls)
        for (const [x0, x1] of iMinus([[p0, p1]], out.map(t => [t.u0, t.u0 + t.a]))) {
          if (out.some(t => t.u0 <= x0 + 1e-6 && t.u0 + t.a >= x1 - 1e-6)) continue;
          const run = long === 'v' ? coverRun(x0, x1, x0 - o0, o1 - x1) : cover35s(x0, x1, o0, o1);
          if (!run || run.some(r => r.a < o0 - 1e-6 || r.b > o1 + 1e-6)) { if (partial) continue; return null; }
          for (const r of run) out.push(long === 'v' ? { ang, u0: r.a, v0: b0, a: r.b - r.a, b: h, long } : { ang, u0: r.a, v0: b0, a: KIT.H, b: h, long });
        }
      }
    }
    for (const t of out) t.corners = rectCorners(ang, t.u0, t.v0, t.a, t.b);
    return out.every(t => rectInside(t.corners, A, 0.0015) && !holes.some(hh => polyHit(t.corners, hh, 0.003))) || partial ? out : null;
  };
  const hasNeed = (b0, b1) => samples(b0, b1).some(y => need(y).length);
  let y = vMin;
  for (let guard = 0; y < vMax - 1e-3 && guard < 400; guard++) {
    // skip what needs nothing
    if (!hasNeed(y, Math.min(vMax, y + 0.05))) { y += 0.05; continue; }
    let placed = null;
    for (const [h, long] of OPTS) {
      // under the wall when it can, else from here; a last row flush with the end of what it needs
      for (const b0 of [y - 0.17, y - 0.085, y]) {
        const r = rowTiles(b0, b0 + h, h, long, false);
        if (r) { placed = { r, next: b0 + h }; break; }
      }
      if (placed) break;
      let top = y;
      for (const yy of samples(y, y + h)) if (need(yy).length) top = Math.max(top, yy);
      for (const t1 of [top + 0.17, top + 0.085, top + 0.002]) {
        if (t1 - h > y + 1e-6) continue;
        const r = rowTiles(t1 - h, t1, h, long, false);
        if (r) { placed = { r, next: t1 }; break; }
      }
      if (placed) break;
    }
    if (!placed) {
      // what can be covered of it: a row from here, or one flush with the end of what it needs (the patches cover the rest)
      let top = y;
      for (const yy of samples(y, y + KIT.W[2])) if (need(yy).length) top = Math.max(top, yy);
      const r1 = rowTiles(y, y + KIT.W[2], KIT.W[2], 'u', true) || [], r2 = top - KIT.W[2] < y ? rowTiles(top + 0.002 - KIT.W[2], top + 0.002, KIT.W[2], 'u', true) || [] : [];
      placed = r2.length > r1.length ? { r: r2, next: top + 0.002 } : { r: r1, next: y + KIT.W[2] };
    }
    tiles.push(...placed.r);
    others = mine();
    y = Math.max(placed.next, y + 0.05);        // (a pointed end: the patches cover what is left of it, not a row every centimeter)
  }
}
// The 3.5 m side along [lo, hi], inside [o0, o1]: tiles of 3.5 (the last one flush with the end); a stretch shorter than 3.5 m takes one tile placed
// where it fits, as near the middle as it can. null when even one tile does not fit
function cover35s(lo, hi, o0, o1) {
  if (hi - lo >= KIT.H - 1e-6) return cover35(lo, hi);
  if (o1 - o0 < KIT.H - 1e-6) return null;
  const a = Math.min(Math.max((lo + hi) / 2 - KIT.H / 2, o0), o1 - KIT.H);
  return [{ a, b: a + KIT.H }];
}
// Points of V (out of the holes) that no tile covers, at most one every meter
function coverGaps(V, holes, tiles) {
  const gaps = [];
  for (const p of uncovered(V, holes, tiles, 0.05)) if (!gaps.some(g => dist(g.at, p) < 1)) gaps.push({ kind: 'floor-gap', at: p });
  return gaps;
}
const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

// The tiles as pieces: a panel lying down (turned 90° around its width), the 3.5 m along the tile's first side. dir: how far each level is from the one before
function placeTiles(tiles, look, zc, dir, put, have) {
  for (const t of tiles) {
    const c = rectCorners(t.ang, t.u0 + t.a / 2, t.v0 + t.b / 2, 0, 0)[0];
    const width = t.long === 'u' ? t.b : t.a, s = look.s;
    let model = width > 9 ? bigModel(s) : width > 3 ? wallModel(s) : smallModel(s);
    if (!have(model)) model = wallModel(s);
    put(model, c[0], c[1], zc + dir * (t.level || 0), 0, 90, t.ang * R2D + (t.long === 'u' ? 0 : 90), look, dir < 0 ? 'floor' : 'ceil');
  }
}

// ------------------------------------------------------------------------------------------------ the own model

// The plan as one mesh: { positions: [], uvs: [], tris: [[a, b, c, material]] }, its materials (finishes and the glass) and a simpler mesh for
// the collision (the stairs are ramps there). Walls meet exactly at the corners; the openings go through them with their sides.
export function roomMesh(plan) {
  const m = measures(plan), P = m.P, h = m.h;
  const pos = [], uvs = [], tris = [], col = { positions: [], tris: [] };
  const mats = [], matIdx = new Map();
  const mat = (f) => { const k = f === 'glass' ? 'glass' : finKey(f); if (!matIdx.has(k)) { matIdx.set(k, mats.length); mats.push(f); } return matIdx.get(k); };
  const vtx = (p, u, v) => { pos.push(p[0], p[1], p[2]); uvs.push(u, v); return pos.length / 3 - 1; };
  const cvtx = (p) => { col.positions.push(p[0], p[1], p[2]); return col.positions.length / 3 - 1; };
  // a quad (4 points in order, facing the side the points turn counterclockwise to) with the texture by its plane
  const quad = (q, mi, uvOf, solid = true) => {
    const ids = q.map(p => { const [u, v] = uvOf(p); return vtx(p, u, v); });
    tris.push([ids[0], ids[1], ids[2], mi], [ids[0], ids[2], ids[3], mi]);
    if (solid) { const c = q.map(cvtx); col.tris.push([c[0], c[1], c[2]], [c[0], c[2], c[3]]); }
  };
  const poly = (outer, holes, z, up, mi, solid = true) => {
    // a flat polygon (with holes) at the height z, facing up or down
    const all = [outer, ...holes];
    const flat = triangulate(outer, holes);
    const pts = all.flat();
    const ids = pts.map(p => vtx([p[0], p[1], z], p[0] / UV.u, -p[1] / UV.v));
    const cids = solid ? pts.map(p => cvtx([p[0], p[1], z])) : null;
    for (const [a, b, c] of flat) {
      if (up) tris.push([ids[a], ids[b], ids[c], mi]); else tris.push([ids[a], ids[c], ids[b], mi]);
      if (solid) col.tris.push(up ? [cids[a], cids[b], cids[c]] : [cids[a], cids[c], cids[b]]);
    }
  };
  const wallUv = (u) => (p) => [dot([p[0], p[1]], u) / UV.u, -p[2] / UV.v];
  const glassMat = plan.glass ? mat('glass') : -1;
  const layouts = plan.stories.map((_, k) => storyLayout(plan, k));
  const last = plan.stories.length - 1;
  layouts.forEach((lay, k) => {
    const z0 = k * P, top = k === last, zf = k ? z0 : GROUND_UP;
    const zTop = z0 + (top ? (plan.ceil ? h + SLAB : h) : P);
    const upper = top ? [] : plan.stories[k + 1].rooms.map(r => ccw(r.pts));
    for (const w of lay.walls) {
      const [e0, e1] = w.joint.ends, u = w.u, n = left(u);
      // the two sides: the left one faces n, the right one faces -n
      for (const side of [1, -1]) {
        const c0 = side > 0 ? e0.cL : e0.cR, c1 = side > 0 ? e1.cL : e1.cR;
        const room = side > 0 ? w.L : w.R, fin = side > 0 ? w.finL : w.finR, mi = mat(fin);
        const sa = dot(sub(c0, w.p0), u), sb = dot(sub(c1, w.p0), u);
        const base = add(w.p0, mul(n, side * w.hw));
        const zb = room ? z0 - 0.02 : z0, zt = room ? z0 + h + 0.02 : zTop;
        wallFace(sa, sb, zb, zt, w.openings.map(o => ({ a: o.s0, b: o.s1, zb: z0 + o.sill, zt: o.kind === 'gap' ? Infinity : z0 + o.sill + o.h })), (s, z) => [base[0] + u[0] * s, base[1] + u[1] * s, z], side > 0, mi, wallUv(u), quad);
      }
      // the sides of the openings (jambs, head, sill) and the glass
      for (const o of w.openings) {
        const zb = z0 + o.sill, zt = o.kind === 'gap' ? z0 + h + 0.02 : z0 + o.sill + o.h;
        const at = (s, off, z) => { const p = add(add(w.p0, mul(u, s)), mul(n, off)); return [p[0], p[1], z]; };
        const mi = mat(w.finL), H2 = w.hw;
        quad([at(o.s0, -H2, zb), at(o.s0, H2, zb), at(o.s0, H2, zt), at(o.s0, -H2, zt)], mi, (p) => [dot(sub([p[0], p[1]], w.p0), n) / UV.u, -p[2] / UV.v]);
        quad([at(o.s1, H2, zb), at(o.s1, -H2, zb), at(o.s1, -H2, zt), at(o.s1, H2, zt)], mi, (p) => [dot(sub([p[0], p[1]], w.p0), n) / UV.u, -p[2] / UV.v]);
        if (o.kind !== 'gap' && zt < z0 + h - 1e-3) quad([at(o.s0, -H2, zt), at(o.s0, H2, zt), at(o.s1, H2, zt), at(o.s1, -H2, zt)], mi, (p) => [dot([p[0], p[1]], u) / UV.u, dot(sub([p[0], p[1]], w.p0), n) / UV.v]);
        if (o.sill > 1e-3) quad([at(o.s0, H2, zb), at(o.s0, -H2, zb), at(o.s1, -H2, zb), at(o.s1, H2, zb)], mi, (p) => [dot([p[0], p[1]], u) / UV.u, dot(sub([p[0], p[1]], w.p0), n) / UV.v]);
        // the edge of the raised floor at a way out of the house
        if (zf > z0 && o.sill < 1e-3 && !(w.L && w.R)) {
          const f = (w.L ? -1 : 1) * (H2 - 0.012), a = f > 0 ? o.s1 : o.s0, b = f > 0 ? o.s0 : o.s1, room = w.L || w.R;
          quad([at(a, f, z0 - 0.02), at(b, f, z0 - 0.02), at(b, f, zf), at(a, f, zf)], mat(room ? finish(room, 'floor') : DEFAULT_FIN.floor), wallUv(u), false);
        }
        if (o.kind === 'window' && glassMat >= 0) {
          const g = [at(o.s0, 0, zb), at(o.s1, 0, zb), at(o.s1, 0, zt), at(o.s0, 0, zt)];
          quad(g, glassMat, (p) => [0, 0]);
          quad([g[1], g[0], g[3], g[2]], glassMat, (p) => [0, 0], false);
        }
      }
      // the top of the wall, where nothing is over it
      const coveredAbove = !top && upper.some(r => inPoly(mul(add(w.p0, w.p1), 0.5), r));
      if (!coveredAbove) {
        const q = [e0.cR, e1.cR, e1.cL, e0.cL];
        quad([[q[0][0], q[0][1], zTop], [q[1][0], q[1][1], zTop], [q[2][0], q[2][1], zTop], [q[3][0], q[3][1], zTop]], mat(w.finR), (p) => [p[0] / UV.u, -p[1] / UV.v]);
      }
    }
    // the tops of the corners
    for (const ni of lay.nodeInfo) if (ni.poly.length >= 3 && Math.abs(area(ni.poly)) > 1e-5) {
      const pp = ccw(ni.poly);
      const c = centroid(pp);
      const coveredAbove = !top && upper.some(r => inPoly(c, r));
      if (!coveredAbove) poly(pp, [], zTop, true, mat(DEFAULT_FIN.out));
    }
    // floors, ceilings and the roof of each room; the holes of the stairs
    const below = k > 0 ? plan.stories[k - 1].stairs.map(q => ccw(stairRect(plan, q).pts)) : [];
    const above = top ? [] : plan.stories[k].stairs.map(q => ccw(stairRect(plan, q).pts));
    for (const room of lay.rooms) {
      const { V } = roomRegions(lay, room);
      const vv = ccw(V);
      const hb = below.filter(hh => hh.some(p => inPoly(p, vv)) || inPoly(centroid(hh), vv)).map(hh => clipToward(hh, vv));
      const ha = above.filter(hh => hh.some(p => inPoly(p, vv)) || inPoly(centroid(hh), vv)).map(hh => clipToward(hh, vv));
      poly(vv, hb, zf, true, mat(finish(room, 'floor')));
      if (!top || plan.ceil) poly(vv, ha, z0 + h, false, mat(finish(room, 'ceil')));
      // (a story that covers only a part of the room leaves the rest of its roof in sight)
      const roofed = top ? plan.ceil : !coveredBy(vv, upper);
      if (roofed) poly(vv, ha, top ? zTop : z0 + P - 0.002, true, mat(finish(room, 'out')));
      // the baseboards: a strip 10 cm high, 1.2 cm out of the walls, broken at the doors
      if (plan.base) baseboards(lay, room, vv, zf, mat(finish(room, 'base')), quad);
      // the sides of the hole of the stairs, from the ceiling up to the floor above
      for (const hh of ha) for (let i = 0; i < hh.length; i++) {
        const a = hh[i], b = hh[(i + 1) % hh.length];
        quad([[b[0], b[1], z0 + h], [a[0], a[1], z0 + h], [a[0], a[1], z0 + P], [b[0], b[1], z0 + P]], mat(finish(room, 'in')), wallUv(unit(sub(b, a))));
      }
    }
    // stairs
    if (!top) for (const q of plan.stories[k].stairs) {
      const room = lay.rooms.find(r => inPoly([q.x, q.y], r.pts)) || lay.rooms[0];
      stairMesh(plan, q, z0, P, mat(room ? finish(room, 'floor') : DEFAULT_FIN.floor), quad, cvtx, col);
    }
  });
  return { positions: pos, uvs, tris, materials: mats, col };
}

// Do the polygons of `list` cover the whole of `pts`? (looked at every 25 cm; a strip thinner than that is the thickness of a wall)
function coveredBy(pts, list) {
  if (!list.length) return false;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const nx = Math.max(4, Math.min(80, Math.ceil(w / 0.25))), ny = Math.max(4, Math.min(80, Math.ceil(h / 0.25)));
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const p = [x0 + (i + 0.5) / nx * w, y0 + (j + 0.5) / ny * h];
    if (inPoly(p, pts) && !list.some(r => inPoly(p, r))) return false;
  }
  return true;
}

// A face of a wall from s = sa to sb along it and from zb to zt, with holes [{ a, b, zb, zt }]; point(s, z) gives the 3D point. `front`: the face
// looks to the left of the wall (else to its right)
function wallFace(sa, sb, zb, zt, holes, point, front, mi, uvOf, quad) {
  const lo = Math.min(sa, sb), hi = Math.max(sa, sb);
  const cuts = [lo, hi];
  for (const h of holes) { if (h.b > lo && h.a < hi) { cuts.push(Math.max(lo, h.a), Math.min(hi, h.b)); } }
  const xs = [...new Set(cuts.map(v => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1];
    if (b - a < 1e-4) continue;
    const m = (a + b) / 2;
    const hole = holes.find(h => m > h.a && m < h.b);
    const bands = hole ? [[zb, Math.max(zb, hole.zb)], [Math.min(zt, hole.zt), zt]] : [[zb, zt]];
    for (const [z1, z2] of bands) {
      if (z2 - z1 < 1e-4) continue;
      const q = front ? [point(b, z1), point(a, z1), point(a, z2), point(b, z2)] : [point(a, z1), point(b, z1), point(b, z2), point(a, z2)];
      quad(q, mi, uvOf);
    }
  }
}

function baseboards(lay, room, V, z0, mi, quad) {
  const B = 0.1, T = 0.012;
  const O = offsetPoly(V, T);
  // the parts of the edges where a door or a gap opens to the floor
  const doors = [];
  for (const w of lay.walls) if (w.L === room || w.R === room) for (const o of w.openings) if (o.sill < 1e-3) doors.push([add(w.p0, mul(w.u, o.s0)), add(w.p0, mul(w.u, o.s1))]);
  for (let i = 0; i < V.length; i++) {
    const a = V[i], b = V[(i + 1) % V.length], oa = O[i], ob = O[(i + 1) % O.length], d = unit(sub(b, a)), L = dist(a, b);
    let parts = [[0, L]];
    for (const [p, q] of doors) {
      if (distToLine(p, a, d) > 0.6 || distToLine(q, a, d) > 0.6) continue;
      const s0 = Math.min(dot(sub(p, a), d), dot(sub(q, a), d)), s1 = Math.max(dot(sub(p, a), d), dot(sub(q, a), d));
      parts = parts.flatMap(([x, y]) => (s1 <= x || s0 >= y ? [[x, y]] : [[x, Math.max(x, s0)], [Math.min(y, s1), y]].filter(([e, f]) => f - e > 1e-3)));
    }
    const od = unit(sub(ob, oa)), oL = dist(oa, ob);
    for (const [x, y] of parts) {
      // along the front line, the same part (its ends follow the mitered corners only at the corners themselves)
      const fx = x < 1e-6 ? 0 : x + (dot(sub(oa, a), d)), fy = y > L - 1e-6 ? oL : y + dot(sub(oa, a), d);
      const pa = add(a, mul(d, x)), pb = add(a, mul(d, y)), qa = add(oa, mul(od, Math.max(0, fx))), qb = add(oa, mul(od, Math.min(oL, fy)));
      const uv = (p) => [(dot([p[0], p[1]], d)) / UV.u, -p[2] / UV.v];
      quad([[qa[0], qa[1], z0], [qb[0], qb[1], z0], [qb[0], qb[1], z0 + B], [qa[0], qa[1], z0 + B]], mi, uv, false);
      quad([[qa[0], qa[1], z0 + B], [qb[0], qb[1], z0 + B], [pb[0], pb[1], z0 + B], [pa[0], pa[1], z0 + B]], mi, (p) => [p[0] / UV.u, -p[1] / UV.v], false);
    }
  }
}
const distToLine = (p, a, d) => Math.abs(cross(d, sub(p, a)));

function stairMesh(plan, q, z0, P, mi, quad, cvtx, col) {
  const sr = stairRect(plan, q);
  const n = Math.max(2, Math.round(P / 0.18)), rise = P / n, depth = sr.run / n;
  const at = (sx, sy, z) => { const p = add(add(sr.foot, mul(sr.up, sy)), mul(sr.side, sx)); return [p[0], p[1], z0 + z]; };
  const W = sr.w / 2;
  const uvTop = (p) => [p[0] / UV.u, -p[1] / UV.v];
  const uvSide = (p) => [dot([p[0], p[1]], sr.up) / UV.u, -p[2] / UV.v];
  const uvRiser = (p) => [dot([p[0], p[1]], sr.side) / UV.u, -p[2] / UV.v];
  for (let i = 0; i < n; i++) {
    const y0 = i * depth, y1 = (i + 1) * depth, z1 = (i + 1) * rise, zb = i * rise;
    quad([at(-W, y0, z1), at(W, y0, z1), at(W, y1, z1), at(-W, y1, z1)].reverse(), mi, uvTop, false);         // tread
    quad([at(W, y0, zb), at(-W, y0, zb), at(-W, y0, z1), at(W, y0, z1)], mi, uvRiser, false);           // riser, facing the foot
    // the sides: the step down to the slope under the stair
    const under = (y) => Math.max(0, y * P / sr.run - 0.25);
    quad([at(W, y0, under(y0)), at(W, y1, under(y1)), at(W, y1, z1), at(W, y0, z1)].reverse(), mi, uvSide, false);
    quad([at(-W, y0, under(y0)), at(-W, y1, under(y1)), at(-W, y1, z1), at(-W, y0, z1)], mi, uvSide, false);
  }
  // under the stair: the slope
  quad([at(-W, 0, 0), at(W, 0, 0), at(W, sr.run, P - 0.25), at(-W, sr.run, P - 0.25)], mi, uvSide, false);
  // the collision: a ramp from the foot to the floor above, and its sides
  const r = [at(-W, 0, 0), at(W, 0, 0), at(W, sr.run, P), at(-W, sr.run, P)].map(cvtx);
  col.tris.push([r[0], r[2], r[1]], [r[0], r[3], r[2]]);
}

// A hole that goes past the room is held inside it (a few mm in)
function clipToward(h, V) { return h.map(p => (inPoly(p, V) ? p : nearestInside(p, V))); }
function nearestInside(p, V) {
  let best = null, bd = Infinity;
  for (let i = 0; i < V.length; i++) {
    const a = V[i], b = V[(i + 1) % V.length], d = sub(b, a), l2 = dot(d, d);
    const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0, q = add(a, mul(d, t)), dd = dist(p, q);
    if (dd < bd) { bd = dd; best = add(q, mul(unit(sub(centroid(V), q)), 0.003)); }
  }
  return best;
}

// Ear clipping of a polygon with holes (the holes joined to the outline by bridges); the indices are of [...outer, ...holes.flat()]
export function triangulate(outer, holes = []) {
  const pts = [...outer, ...holes.flat()];
  let ring = outer.map((_, i) => i);
  for (const h of [...holes].sort((a, b) => Math.max(...b.map(p => p[0])) - Math.max(...a.map(p => p[0])))) {
    // (the indices of each hole are where it is in pts)
    const off = outer.length + holes.slice(0, holes.indexOf(h)).reduce((s, x) => s + x.length, 0);
    const hid = h.map((_, i) => off + i);
    // the hole goes clockwise
    if (area(h) > 0) hid.reverse();
    // bridge: the rightmost point of the hole to the nearest point of the ring it can see
    let hi = 0;
    hid.forEach((id, i) => { if (pts[id][0] > pts[hid[hi]][0]) hi = i; });
    const hp = pts[hid[hi]];
    let bi = -1, bd = Infinity;
    ring.forEach((id, i) => {
      const p = pts[id], d = dist(p, hp);
      if (d >= bd) return;
      // nothing of the ring or the hole between them
      let blocked = false;
      for (let j = 0; j < ring.length && !blocked; j++) { const a = pts[ring[j]], b = pts[ring[(j + 1) % ring.length]]; if (ring[j] !== id && ring[(j + 1) % ring.length] !== id && segX(hp, p, a, b)) blocked = true; }
      for (let j = 0; j < hid.length && !blocked; j++) { const a = pts[hid[j]], b = pts[hid[(j + 1) % hid.length]]; if (hid[j] !== hid[hi] && hid[(j + 1) % hid.length] !== hid[hi] && segX(hp, p, a, b)) blocked = true; }
      if (!blocked) { bd = d; bi = i; }
    });
    if (bi < 0) continue;
    const loop = [...hid.slice(hi), ...hid.slice(0, hi + 1)];
    ring = [...ring.slice(0, bi + 1), ...loop, ring[bi], ...ring.slice(bi + 1)];
  }
  // ear clipping (counterclockwise ring)
  const out = [];
  const idx = ring.slice();
  const isConvex = (a, b, c) => cross(sub(pts[b], pts[a]), sub(pts[c], pts[b])) > 1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i - 1 + idx.length) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (!isConvex(a, b, c)) continue;
      let ok = true;
      for (const j of idx) {
        if (j === a || j === b || j === c) continue;
        if (samePt(pts[j], pts[a]) || samePt(pts[j], pts[b]) || samePt(pts[j], pts[c])) continue;
        if (inTri(pts[j], pts[a], pts[b], pts[c])) { ok = false; break; }
      }
      if (!ok) continue;
      out.push([a, b, c]);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) { // a polygon the ears do not finish (rounding): fan of what is left
      for (let i = 1; i + 1 < idx.length; i++) out.push([idx[0], idx[i], idx[i + 1]]);
      return out;
    }
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}
const samePt = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
const inTri = (p, a, b, c) => cross(sub(b, a), sub(p, a)) >= -1e-12 && cross(sub(c, b), sub(p, b)) >= -1e-12 && cross(sub(a, c), sub(p, c)) >= -1e-12;
const segX = (a, b, c, d) => { const r = sub(b, a), s = sub(d, c), den = cross(r, s); if (Math.abs(den) < 1e-12) return false; const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den; return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9; };

// ------------------------------------------------------------------------------------------------ checks

// What is wrong with the plan, for the panel and the Diagnosis: [{ kind, story, at: [x, y], room?, ... }]. The pieces of the kit add what they
// could not make exactly (kitPieces, only that)
export function planIssues(plan) {
  const out = [];
  plan.stories.forEach((st, k) => {
    for (const r of st.rooms) {
      if (!isSimple(r.pts)) out.push({ kind: Math.abs(area(r.pts)) < 0.5 ? 'no-area' : 'self-cross', story: k, room: r.id, at: r.pts[0] });
      else if (Math.abs(area(r.pts)) < 1) out.push({ kind: 'no-area', story: k, room: r.id, at: r.pts[0] });
    }
    // rooms over one another
    for (let i = 0; i < st.rooms.length; i++) for (let j = i + 1; j < st.rooms.length; j++) {
      if (overlaps(st.rooms[i].pts, st.rooms[j].pts)) out.push({ kind: 'overlap', story: k, room: st.rooms[j].id, rooms: [st.rooms[i].id, st.rooms[j].id], at: centroid(ccw(st.rooms[j].pts)) });
    }
    const lay = storyLayout(plan, k);
    for (const is of lay.issues) if (!out.some(o => o.kind === is.kind && o.story === k && o.at && is.at && dist(o.at, is.at) < 0.1)) out.push({ ...is, story: k });
    for (const q of st.stairs) {
      const sr = stairRect(plan, q);
      if (k === plan.stories.length - 1) out.push({ kind: 'stair-top', story: k, at: sr.foot });
      else if (!plan.stories[k + 1].rooms.some(r => sr.pts.slice(1, 3).some(p => inPoly(p, ccw(r.pts))))) out.push({ kind: 'stair-nowhere', story: k, at: sr.foot });
      if (!st.rooms.some(r => sr.pts.every(p => inPoly(p, ccw(r.pts))))) out.push({ kind: 'stair-out', story: k, at: sr.foot });
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------------ the frame (where the plan is on the map)

// The plan's frame from the piece that keeps it: { x, y, z, yaw } so that a point of the plan goes to the map as toWorld
export function frameOf(anchor, plan) {
  const [ax, ay, az, arz] = plan.at;
  const yaw = ((+anchor.rz || 0) - arz) * D2R, c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: anchor.x - (ax * c - ay * s), y: anchor.y - (ax * s + ay * c), z: anchor.z - az, yaw: yaw * R2D };
}
export function toWorld(f, it) {
  const a = f.yaw * D2R, c = Math.cos(a), s = Math.sin(a);
  return { ...it, x: r4(f.x + it.x * c - it.y * s), y: r4(f.y + it.x * s + it.y * c), z: r4(f.z + it.z), rz: r4((((it.rz || 0) + f.yaw) % 360 + 360) % 360) };
}
export function toPlan(f, p) {
  const a = -f.yaw * D2R, c = Math.cos(a), s = Math.sin(a), x = p[0] - f.x, y = p[1] - f.y;
  return [x * c - y * s, x * s + y * c];
}
export function planToWorld2(f, p) {
  const a = f.yaw * D2R, c = Math.cos(a), s = Math.sin(a);
  return [f.x + p[0] * c - p[1] * s, f.y + p[0] * s + p[1] * c];
}
export { area, ccw, inPoly, isSimple, dist, sub, add, mul, dot, unit, left, len, lineHit };
