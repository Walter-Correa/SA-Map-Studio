// SPDX-License-Identifier: MPL-2.0
// Race points made by themselves between a start and an end, about `race.streetGap` meters apart:
// - on land, along the streets (the vehicle nodes of the game, editor/npcRoute.js): one point in the middle of each crossing and of each
//   sharp bend where the way turns, the others evenly along the straight runs;
// - in the air, high enough over the ground, the roofs and the trees, going round a tall building when that costs less than going over it,
//   so the straight line from each point to the next keeps clear of everything, with room to spare;
// - on the water, only where a boat floats (the water of water.dat, away from the shore), round the land.
// The map is read where it is loaded (the detailed objects near the camera, the low detail ones farther); where nothing is loaded the
// buildings come from their places and the size of their collision.
import * as THREE from 'three';
import { app, toast } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { streetRoute, nearestStreet } from './npcRoute.js';
import { modelBoxes } from '../world/modelSizes.js';
import { AIR_HEIGHT, racePoints, raceGrid } from '../world/checkpoints.js';
import { sharedGround } from '../world/groundCol.js';
import { iplQuaternion } from '../world/models.js';

// The surface under a point (null when the map is not loaded there)
export function surfaceZ(x, y, z) {
  const g = app.editor?.getSurfaceZAt ? app.editor.getSurfaceZAt(x, y, z + 3) : null;
  return g === null || g === undefined ? null : g;
}
const groundUnder = surfaceZ;

// The ground under the places of a starting grid, for what goes into the game (the export, the test, the mod): the collision of the whole
// map, whether that part of it is loaded here or not (world/groundCol.js), and the objects of the project. Gives the groundZ(x, y, z) of
// raceGrid; `waiting` is called when a collision there is still being read (that place takes the ground of the loaded map, or null when
// drawn is false: only reading it)
export function gridGroundZ(project, waiting = null, drawn = true) {
  const ground = sharedGround(app.gd, app.streamer), ed = app.editor;
  if (!ground || !ed) return surfaceZ;
  const nodes = (project.objects || []).map(o => ed.nodes.get(o.uid)).filter(Boolean);
  return (x, y, z) => {
    const zs = ground.surfacesAt(x, y, z + 3, Math.min(z, 0) - 300);
    if (!zs) { waiting?.(); return drawn ? surfaceZ(x, y, z) : null; }
    const own = nodes.length ? ed.getSurfaceZAt(x, y, z + 3, nodes) : null;
    if (own !== null) zs.push(own);
    return zs.length ? Math.max(...zs) : null;
  };
}
// The same, once the collisions the races of the project need are read
export async function raceGround(project) {
  let wait = false;
  const groundZ = gridGroundZ(project, () => { wait = true; }), until = Date.now() + 20000;
  do {
    if (wait) await new Promise(r => setTimeout(r, 50));
    wait = false;
    for (const race of project.races || []) {
      const pts = racePoints(project.checkpoints || [], race), cols = Math.max(1, race.gridCols | 0);
      raceGrid({ ...race, gridCount: race.gridCount + cols * 2 }, pts, groundZ);
      raceGrid({ ...race, gridCount: Math.ceil(race.gridCount / cols) + 2, gridCols: 1 }, pts, groundZ);   // (in a single line: where the player's own vehicle waits)
    }
  } while (wait && Date.now() < until);
  return groundZ;
}

// ---------------------------------------------------------------------------  the map from above
const DOWN = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 0, 1);
const ray = new THREE.Raycaster();
const normal = new THREE.Vector3();

// What a vertical ray finds first on the map (the ground, the buildings, the items of the project; not the markers):
// { z, nz } (nz: how much the face it hits looks up, -1 to 1), or null
function firstHit(x, y, z, dir, far) {
  ray.set(new THREE.Vector3(x, y, z), dir);
  ray.far = far;
  ray.camera = app.vp.camera;
  for (const h of ray.intersectObjects(app.editor.pickTargets(), true)) {
    const o = h.object, u = o.userData || {};
    if (u.noPick || o.isSprite || u.isLabel || u.isPickup || u.isCheckpoint || u.isMapIcon || (u.kind && !u.uid)) continue;
    normal.copy(h.face?.normal || UP).transformDirection(o.matrixWorld);
    return { z: h.point.z, nz: normal.z };
  }
  return null;
}

// The top of what is at (x, y): the ground, a roof, a tree, a bridge (from 900 m down: nothing of the world is higher, and the interiors
// of the game are above that). null where nothing is loaded.
const topZ = (x, y) => surfaceZ(x, y, 897);

let waterMesh; // the water of water.dat (editor/viewport.js)
let waterTried = -1e9;
// looked for again when it left the scene, and once a second while there is none (the map may still be loading)
function findWater() {
  if (waterMesh?.parent) return waterMesh;
  const now = performance.now();
  if (waterMesh === null && now - waterTried < 1000) return null;
  waterTried = now;
  waterMesh = app.vp?.scene?.getObjectByName('agua') || null;
  return waterMesh;
}
// The level of the water at (x, y) (the sea, the rivers and the lakes), or null where there is none
export function waterLevel(x, y) {
  if (!findWater()) return null;
  ray.set(new THREE.Vector3(x, y, 1200), DOWN);
  ray.far = 1400;
  const h = ray.intersectObject(waterMesh, false)[0];
  return h ? h.point.z : null;
}

// What a race point stands on at (x, y, z): the first surface under it (what is up to 3 m above it counts too: a pier, the ground of a
// slope), or the water when the water is over that surface. { z, water }, or null where the map is not loaded. Less than WADE m of water
// is still the ground (the edge of a beach, a puddle). Outside the interiors, which are high up, nothing is lower than the sea.
export const WADE = 0.5;
export function pointBase(x, y, z) {
  const g = surfaceZ(x, y, z);
  if (g === null) return null;
  const w = waterLevel(x, y);
  if (w !== null && w - g > WADE) return { z: w, water: true };
  return { z: Math.max(g, w ?? (z < 500 ? 0 : -Infinity)), water: false };
}
// The kind of a point on automatic: { air, water }, or null where the map is not loaded
export function autoKind(x, y, z) {
  const b = pointBase(x, y, z);
  if (!b) return null;
  const air = z - b.z > AIR_HEIGHT;
  return { air, water: !air && b.water };
}
export const hasWater = () => Boolean(findWater());

// Where the map is not loaded (beyond the view distance of the detailed objects): the top of what stands there, from the places of the
// objects of the game and the box of their collision (turned as the object is; the cells under the box take its top: higher than the
// real top more often than lower, as on a hill, where the whole box takes the top of the hill). Cells of 16 m. `small` keeps only the
// objects up to 80 m wide (not the pieces of ground, whose box reaches over the water by the shore: for the water races).
const COARSE = 16;
let coarse = null;
app.on('game-data', () => { coarse = null; });
async function coarseTops() {
  if (coarse) return coarse;
  const gd = app.streamer?.gd;
  if (!gd) return null;
  const boxes = await modelBoxes(gd);
  const all = new Map(), small = new Map(), q = new THREE.Quaternion(), c = new THREE.Vector3();
  for (const inst of gd.instances) {
    if (inst.isLod || inst.interior > 0 || inst.z > 700) continue;
    const box = boxes.get(inst.id);
    if (!box) continue;
    iplQuaternion(inst, q);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, top = -Infinity;
    for (let k = 0; k < 8; k++) {
      c.set(box[k & 1 ? 3 : 0], box[k & 2 ? 4 : 1], box[k & 4 ? 5 : 2]).applyQuaternion(q);
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); top = Math.max(top, c.z);
    }
    top += inst.z;
    const narrow = x1 - x0 <= 80 && y1 - y0 <= 80;
    for (let i = Math.floor((inst.x + x0) / COARSE); i <= Math.floor((inst.x + x1) / COARSE); i++) {
      for (let j = Math.floor((inst.y + y0) / COARSE); j <= Math.floor((inst.y + y1) / COARSE); j++) {
        const k = i * 4096 + j;
        if (!(all.get(k) >= top)) all.set(k, top);
        if (narrow && !(small.get(k) >= top)) small.set(k, top);
      }
    }
  }
  coarse = { all, small };
  return coarse;
}
const coarseAt = (x, y, kind = 'all') => coarse?.[kind].get(Math.floor(x / COARSE) * 4096 + Math.floor(y / COARSE)) ?? null;

// Whether the detailed objects of the map are loaded at (x, y): within the view distance of the camera
function loaded(x, y) {
  const cam = app.vp?.camera?.position, far = (app.streamer?.settings?.maxDistance ?? 500) * 0.9;
  return !!cam && (x - cam.x) ** 2 + (y - cam.y) ** 2 < far * far;
}

// The top of what stands at (x, y): what the map shows where it is loaded, else the higher of that and the boxes of the objects there
// (guessed: counts the places that were so)
let guessed = 0;
function standing(x, y, kind = 'all') {
  const z = topZ(x, y);
  if (loaded(x, y)) return z;
  guessed++;
  const c = coarseAt(x, y, kind);
  return z === null ? c : c === null ? z : Math.max(z, c);
}

// The highest of the ground, of what stands on it and of the water at (x, y); 0 (the sea) where nothing is known
function highest(x, y) {
  const z = standing(x, y), w = waterLevel(x, y);
  if (z === null && w === null) return 0;
  return Math.max(z ?? -Infinity, w ?? -Infinity);
}

// The radar of the game (/api/radarmap, the same picture as the radar map of Go to: 6000 m in 1536 px, about 4 m each): it tells the
// water from the land and from what stands by the shore (a dock, an airport) where the map is not loaded, where the editor only knows the
// size of the objects and the water of water.dat reaches under the land. Read once; null while it is not read or when there is none.
let radarPix = null, radarLoad = null;
export function radarReady() {
  radarLoad ||= fetch('/api/radarmap').then(r => (r.ok ? r.blob() : null)).then(b => (b ? createImageBitmap(b) : null)).then(img => {
    if (!img) return null;
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    img.close();
    radarPix = { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
    return radarPix;
  }).catch(() => null);
  return radarLoad;
}
// the colour of the water on the radar (115, 137, 172, a little apart where the picture is compressed)
function radarBlue(i, j) {
  const { w, h, d } = radarPix;
  if (i < 0 || j < 0 || i >= h || j >= w) return true; // (the sea goes on beyond the map)
  const k = (i * w + j) * 4;
  return Math.abs(d[k] - 115) <= 12 && Math.abs(d[k + 1] - 138) <= 8 && Math.abs(d[k + 2] - 174) <= 10;
}
// What the radar draws at (x, y): 'water'; 'strip' (a road or a bridge drawn up to about 60 m wide, with water on both sides: a boat
// may pass under it); 'land' (the land, a dock, a pier, an airport); or null without the radar
const STRIP = 16; // px (64 m) across
function radarRoad(i, j) {
  const { w, h, d } = radarPix;
  if (i < 0 || j < 0 || i >= h || j >= w) return false;
  const k = (i * w + j) * 4, hi = Math.max(d[k], d[k + 1], d[k + 2]), lo = Math.min(d[k], d[k + 1], d[k + 2]);
  return hi < 125 && hi - lo < 30; // dark grey to black, as the radar draws the roads
}
function radarWater(x, y) {
  if (!radarPix) return null;
  const i = Math.floor((3000 - y) / 6000 * radarPix.h), j = Math.floor((x + 3000) / 6000 * radarPix.w);
  if (radarBlue(i, j)) return 'water';
  for (const [di, dj] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let a = 0, b = 0;
    for (let k = 1; k <= STRIP && !a; k++) if (radarBlue(i + di * k, j + dj * k)) a = k;
    for (let k = 1; k <= STRIP && !b; k++) if (radarBlue(i - di * k, j - dj * k)) b = k;
    if (!a || !b || a + b - 1 > STRIP) continue;
    let road = 0;
    for (let k = 1 - b; k < a; k++) if (radarRoad(i + di * k, j + dj * k)) road++;
    if (road * 2 >= a + b - 1) return 'strip';
  }
  return 'land';
}

// Whether a boat floats at (x, y): the level of the water there, or null. Not where the radar of the game draws land (a beach, a dock,
// an airport); over the water nothing may be at its level or a little above it (a pier, a rock, a buoy); something high over it counts
// only when it is a bridge: its underside looks down at the water, high enough for a boat. Where the map is not loaded, a narrow strip of
// the radar over the water passes only when what stands there is high (a bridge, not a breakwater).
const BOAT_ROOM = 5; // m between the water and the underside of a bridge
function wet(x, y) {
  const wz = waterLevel(x, y);
  if (wz === null) return null;
  const rw = radarWater(x, y);
  if (rw === 'land') return null;
  if (rw === 'strip' && !loaded(x, y)) {
    // a bridge where the map is not loaded: it passes when what stands there is high (its deck), not low (a breakwater)
    guessed++;
    const c = coarseAt(x, y, 'all');
    return c === null || c >= wz + BOAT_ROOM + 1 ? wz : null;
  }
  const top = standing(x, y, 'small');
  if (top === null || top < wz - 0.4) return wz;
  if (top < wz + 4) return null;
  const over = firstHit(x, y, wz + 0.3, UP, 400);
  if (!over || over.nz > -0.3 || over.z < wz + BOAT_ROOM) return null;
  const under = surfaceZ(x, y, wz - 2.7);
  return under === null || under < wz - 0.4 ? wz : null;
}

// Where the click (ndc: the place on the screen, -1 to 1) meets the surface of the water, when the water is the first thing it meets
// (else null: the click is on the land, a bridge, a boat...)
export function waterClick(ndc) {
  if (!findWater()) return null;
  ray.setFromCamera(ndc, app.vp.camera);
  ray.far = 3000;
  const h = ray.intersectObject(waterMesh, false)[0];
  if (!h) return null;
  const before = ray.intersectObjects(app.editor.pickTargets(), true).find(o => {
    const u = o.object.userData || {};
    return !/^agua/.test(o.object.name || '') && !u.noPick && !o.object.isSprite && !u.isLabel && !u.isPickup && !u.isCheckpoint && !u.isMapIcon && !(u.kind && !u.uid);
  });
  return before && before.distance < h.distance - 0.3 ? null : { x: h.point.x, y: h.point.y, z: h.point.z };
}

// A long search lets the page draw now and then (the bar says what it is doing)
let breath = 0;
async function breathe() {
  if (performance.now() - breath < 60) return;
  await new Promise(r => setTimeout(r, 0));
  breath = performance.now();
}

// What to say when part of the way was worked out where the map is not loaded
const guessNote = () => (guessed ? t('Parte do caminho passa onde o mapa não está carregado (longe da câmera): confira os pontos de lá.') : null);

// A map of (x, y) -> value worked out once in each search (cells of `cell` meters)
function memo(fn, cell = 2) {
  const m = new Map();
  return (x, y) => {
    const k = Math.round(x / cell) * 1000000 + Math.round(y / cell);
    let v = m.get(k);
    if (v === undefined) { v = fn(x, y); m.set(k, v); }
    return v;
  };
}

// ---------------------------------------------------------------------------  lines of points
// The height of the road nearest to (x, y) (for a point picked on the radar map, which has none)
export async function roadZ(x, y) {
  return (await nearestStreet(x, y).catch(() => null))?.z ?? null;
}

// A click on a street or a road goes to the middle of it: that point, or null when the click is not on a street. m: the meters of a pixel
// of the radar map where it was clicked (its picture draws some streets a few meters off the ones of the game); null for a click on the
// 3D map, which shows the road itself
const RADAR_OFF = 5; // m
export async function streetAt(x, y, z = null, m = null) {
  const s = await nearestStreet(x, y, z).catch(() => null);
  if (!s || s.d > s.half + (m === null ? 0.5 : RADAR_OFF + Math.min(m, 10)) || (z !== null && Math.abs(s.z - z) > 4)) return null;
  const g = groundUnder(s.x, s.y, s.z + 2);
  return { x: s.x, y: s.y, z: g !== null && Math.abs(g - s.z) < 4 ? g : s.z, street: true };
}

// Lengths along a line of points: s[i] is the distance from the first one to point i, at(d) the point d meters along it
export function measure(p) {
  const s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y, p[i].z - p[i - 1].z));
  const len = s[s.length - 1];
  const at = (d) => {
    d = Math.max(0, Math.min(len, d));
    let i = 1;
    while (i < p.length - 1 && s[i] < d) i++;
    const a = p[i - 1], b = p[i] || a, f = s[i] > s[i - 1] ? (d - s[i - 1]) / (s[i] - s[i - 1]) : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  };
  return { s, len, at };
}

// Distance on the map from q to the segment a-b
function segDist(q, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const f = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(a.x + dx * f - q.x, a.y + dy * f - q.y);
}

// A route of the street nodes runs from the node nearest to its start to the one nearest to its end, which may be behind them: it is
// cut at its points nearest to `from` and to `to` (looked for near its ends). off: how far from the route `from` and `to` are.
export function trimPath(p, from, to) {
  if (p.length < 2) return null;
  const { s, len } = measure(p);
  const near = (q, ok) => {
    let best = null;
    for (let i = 1; i < p.length; i++) {
      if (!ok(i)) continue;
      const a = p[i - 1], b = p[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const f = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
      const pt = { x: a.x + dx * f, y: a.y + dy * f, z: a.z + (b.z - a.z) * f }, d = Math.hypot(pt.x - q.x, pt.y - q.y);
      if (!best || d < best.d) best = { i, pt, d, at: s[i - 1] + (s[i] - s[i - 1]) * f };
    }
    return best;
  };
  const span = Math.min(150, len / 2 + 1);
  const a = near(from, (i) => s[i - 1] <= span), b = near(to, (i) => s[i] >= len - span);
  if (!a || !b) return null;
  const off = { from: a.d, to: b.d };
  if (b.at <= a.at + 0.5) return { pts: [a.pt, b.pt], off };
  const out = [a.pt];
  const far = (q) => Math.hypot(q.x - out[out.length - 1].x, q.y - out[out.length - 1].y) > 0.3;
  for (let k = a.i; k < b.i; k++) if (far(p[k])) out.push({ ...p[k] });
  if (far(b.pt) || out.length < 2) out.push(b.pt); else out[out.length - 1] = b.pt;
  return { pts: out, off };
}

// Where the race points go along a line `p` (its first point is where the race already is, and gets none; its last one is always a point):
// one in the middle of each corner (fixed: distances along the line), then, between those, where the straight line between two points
// would pass more than `tol` meters from the line `p` (a long bend), and evenly on the runs between them, about `gap` meters apart (never
// much more). Two points are never closer than `near` meters: a corner keeps its point and the other one goes.
function placeMarks(p, gap, fixed, tol, near) {
  const { s, len, at } = measure(p);
  if (len < 1) return [];
  const marks = [0, ...fixed.filter(d => d > 8 && d < len - 8), len].sort((a, b) => a - b);
  // a long bend: the nodes the straight line would pass too far from (Douglas-Peucker)
  const keep = [];
  const split = (u, v) => {
    const A = at(u), B = at(v);
    let worst = -1, over = 0;
    for (let i = 1; i < p.length - 1; i++) {
      if (s[i] <= u + 0.5 || s[i] >= v - 0.5) continue;
      const d = segDist(p[i], A, B) - tol;
      if (d > over) { over = d; worst = i; }
    }
    if (worst < 0) return;
    split(u, s[worst]); keep.push(s[worst]); split(s[worst], v);
  };
  for (let k = 1; k < marks.length; k++) split(marks[k - 1], marks[k]);
  const corner = new Set(marks);
  const all = [...marks, ...keep.filter(d => marks.every(m => Math.abs(m - d) >= near))].sort((a, b) => a - b);
  const out = [];
  for (let k = 1; k < all.length; k++) {
    const u = all[k - 1], v = all[k], n = Math.max(1, Math.ceil((v - u) / (gap * 1.15)));
    for (let j = 1; j <= n; j++) out.push({ d: u + (v - u) * j / n, fixed: j === n && corner.has(v) });
  }
  // no two points closer than `near`, but for two corners (or a corner and the end) at least 8 m apart; the end always stays
  const list = [];
  for (const m of out) {
    const last = list[list.length - 1], step = m.d - (last ? last.d : 0);
    if (step >= near || (m.fixed && (!last || last.fixed) && step >= 8)) list.push(m);
    else if (m.fixed && last && !last.fixed) list[list.length - 1] = m;
    else if (m.d === len) { if (last) list[list.length - 1] = m; else list.push(m); }
  }
  return list.map(m => at(m.d));
}

// ---------------------------------------------------------------------------  points along the streets
// A corner is where the way turns 35 degrees or more: at one node (a crossing, a sharp corner; its point goes on the node, the middle of
// the crossing) or along a short bend (the turns of the nodes closer than 25 m to each other, the same way round; its point goes in the
// middle of the turn). A long gentle bend gets points only where the line between two points would leave the road.
const SHARP = 0.6;       // radians (35 degrees)
const JOIN = 25;         // m between two turning nodes of the same corner
const TOL_BEND = 5;      // m: how far the line between two points may pass from the middle of the road along a long bend
const NEAR = (gap) => Math.max(12, Math.min(30, gap * 0.4)); // m: two points never closer than this (a crossing gets one)
function streetMarks(p, gap) {
  const { s } = measure(p);
  const head = (i) => Math.atan2(p[i + 1].y - p[i].y, p[i + 1].x - p[i].x);
  const turn = (i) => { let d = head(i) - head(i - 1); while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  // the nodes that turn: a sharp one is a crossing or a corner by itself; the gentle ones close together, the same way round, make a bend
  const sharp = [], bends = [];
  for (let i = 1; i < p.length - 1; i++) {
    const a = turn(i);
    if (Math.abs(a) < 0.05) continue;
    if (Math.abs(a) >= SHARP) { sharp.push({ s: s[i], sign: Math.sign(a) }); continue; }
    const g = bends[bends.length - 1];
    if (g && s[i] - g.last < JOIN && Math.sign(a) === g.sign) { g.last = s[i]; g.sum += a; g.w += Math.abs(a) * s[i]; g.n += Math.abs(a); }
    else bends.push({ first: s[i], last: s[i], sign: Math.sign(a), sum: a, w: Math.abs(a) * s[i], n: Math.abs(a) });
  }
  // a bend of 35 degrees or more gets a point in the middle of its turn, unless it only leads into a sharp node turning the same way
  // (part of that corner)
  const all = [...sharp.map(n => n.s), ...bends.filter(g => Math.abs(g.sum) >= SHARP
    && !sharp.some(n => n.sign === g.sign && n.s >= g.first - JOIN && n.s <= g.last + JOIN)).map(g => g.w / g.n)].sort((a, b) => a - b);
  // two corners almost on top of each other (a crossing of two roads with a node on each side) make one
  const corners = [];
  for (const d of all) {
    const c = corners[corners.length - 1];
    if (c !== undefined && d - c < 15) corners[corners.length - 1] = (c + d) / 2; else corners.push(d);
  }
  return placeMarks(p, gap, corners, TOL_BEND, NEAR(gap));
}

// The route of the vehicle nodes from a to b as race points (see streetMarks), without the point it leaves from; the last one is the
// point of the street nearest to b. start: the point of the street nearest to a, and how far a is from it. null when there is no way.
export async function streetPoints(a, b, gap) {
  const path = await streetRoute(a, b, true, 0, true).catch(() => null);
  if (!path || path.length < 2) return null;
  const cut = trimPath(path.map(q => ({ x: q.x, y: q.y, z: q.z - 1 })), a, b); // (the route is at the height of a person)
  if (!cut) return null;
  const pts = streetMarks(cut.pts, gap);
  if (!pts.length) return null;
  // on the ground the editor sees there (the nodes keep the height in 1/8 m)
  for (const q of pts) {
    const g = groundUnder(q.x, q.y, q.z + 2);
    if (g !== null && Math.abs(g - q.z) < 4) q.z = g;
  }
  return { pts, start: { pt: cut.pts[0], off: cut.off.from } };
}

async function streetRace(race, a, b) {
  const gap = race.streetGap;
  const fail = { error: t('Não achei um caminho pelas ruas entre esses pontos.') };
  const go = await streetPoints(a, b, gap);
  const back = go && race.mode === 'circuit' ? await streetPoints(go.pts[go.pts.length - 1], a, gap) : null;
  if (!go || (race.mode === 'circuit' && !back)) return fail;
  // the start is in the middle of the road when it was clicked on it or a few meters from it, else where it was clicked
  const start = a.street || go.start.off < 15 ? { ...go.start.pt } : { ...a };
  const g = groundUnder(start.x, start.y, start.z + 2);
  if (g !== null && Math.abs(g - start.z) < 4) start.z = g;
  const list = [start, ...go.pts, ...(back ? back.pts.slice(0, -1) : [])];
  if (list.length < 2) return fail;
  return { list, label: 'Gerar corrida pelas ruas', done: t('{0} pontos criados pelas ruas', list.length) };
}

// ---------------------------------------------------------------------------  points in the air
export const AIR_CLEAR = 12;  // m: the line between two points of an air race passes this high over anything under it
export const AIR_SIDE = 8;    // m: ... and this far from anything beside it
const AIR_LOW = 25;           // m: a point goes at least this high over what is under it (as a point picked on the map)
const AIR_SLOPE = 0.4;        // the line climbs or dives at most this much (meters of height per meter) from one point to the next
const AIR_SIDES = [0, 30, -30, 60, -60, 100, -100, 150, -150]; // m: how far to the side a point may go to pass round a tall building

// The way on the map: a sprint goes straight from a to b; a circuit goes out on the right of that line and comes back on its left (an
// ellipse through a and b), so the way back does not run into the way out
function airLine(race, a, b, gap) {
  const D = Math.hypot(b.x - a.x, b.y - a.y);
  if (race.mode !== 'circuit') {
    const n = Math.max(1, Math.round(D / gap));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }));
  }
  const ux = (b.x - a.x) / D, uy = (b.y - a.y) / D, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  const w = Math.max(40, Math.min(300, D * 0.3));
  const ell = (th) => ({ x: cx - ux * D / 2 * Math.cos(th) + uy * w * Math.sin(th), y: cy - uy * D / 2 * Math.cos(th) - ux * w * Math.sin(th), z: 0 });
  const half = (from) => {
    const dense = Array.from({ length: 121 }, (_, i) => ell(from + Math.PI * i / 120));
    const m = measure(dense), n = Math.max(2, Math.round(m.len / gap));
    return Array.from({ length: n }, (_, i) => m.at(m.len * i / n));
  };
  return [...half(0), ...half(Math.PI)].map(q => ({ x: q.x, y: q.y }));
}

async function airRace(race, a, b) {
  await coarseTops().catch(() => null);
  waterMesh = undefined;
  guessed = 0;
  const gap = race.streetGap, closed = race.mode === 'circuit';
  if (Math.hypot(b.x - a.x, b.y - a.y) < 10) return { error: t('A largada e a chegada estão perto demais.') };
  const top = memo(highest, 1);
  // the lowest the line may pass at (x, y), going the way (dx, dy): over the top there and beside it, with room to spare
  const floorAt = (x, y, dx, dy) => Math.max(top(x, y), top(x + dy * AIR_SIDE, y - dx * AIR_SIDE), top(x - dy * AIR_SIDE, y + dx * AIR_SIDE)) + AIR_CLEAR;
  const segMax = (p, q) => {
    const L = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(L / 2.5)), dx = (q.x - p.x) / (L || 1), dy = (q.y - p.y) / (L || 1);
    let m = -Infinity;
    for (let i = 0; i <= n; i++) m = Math.max(m, floorAt(p.x + (q.x - p.x) * i / n, p.y + (q.y - p.y) * i / n, dx, dy));
    return m;
  };
  const base = airLine(race, a, b, gap);
  const P = base.map(q => ({ ...q }));
  const N = P.length, last = N - 1;
  const turnAt = closed ? base.findIndex((q, i) => i > 0 && Math.hypot(q.x - b.x, q.y - b.y) < 0.5) : last;
  const prevOf = (i) => (i > 0 ? P[i - 1] : closed ? P[last] : null);
  const nextOf = (i) => (i < last ? P[i + 1] : closed ? P[0] : null);
  const need = (i, q = P[i]) => Math.max(prevOf(i) ? segMax(prevOf(i), q) : -Infinity, nextOf(i) ? segMax(q, nextOf(i)) : -Infinity, top(q.x, q.y) + AIR_LOW);
  // round a tall building when that costs less than going over it (each meter to the side counts as 0.3 m of height)
  const cruise = Math.max(a.z, b.z);
  for (let i = 1; i < N; i++) {
    if (i === turnAt || (!closed && i === last)) continue;
    await breathe();
    if (need(i) <= cruise + 5) continue;
    const pv = prevOf(i), nx = nextOf(i);
    let dx = nx.x - pv.x, dy = nx.y - pv.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    let best = null;
    for (const o of AIR_SIDES) {
      const q = { x: base[i].x - dy * o, y: base[i].y + dx * o };
      const cost = need(i, q) + Math.abs(o) * 0.3;
      if (!best || cost < best.cost - 0.01) best = { q, cost };
    }
    P[i] = best.q;
  }
  // the heights: each point over everything along the lines to it and from it (so each line keeps clear), the start and the finish
  // where they were picked unless that is too low; then no line climbs or dives too steeply (the lower point goes up)
  const H = [];
  for (let i = 0; i < N; i++) { await breathe(); H.push(need(i)); }
  H[0] = Math.max(H[0], a.z);
  H[turnAt] = Math.max(H[turnAt], b.z);
  let raised = true;
  const raise = (i, j) => {
    const h = H[j] - AIR_SLOPE * Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y);
    if (h > H[i] + 0.001) { H[i] = h; raised = true; }
  };
  for (let pass = 0; raised && pass < 10; pass++) {
    raised = false;
    if (closed) raise(0, last);
    for (let i = 1; i <= last; i++) raise(i, i - 1);
    if (closed) raise(last, 0);
    for (let i = last - 1; i >= 0; i--) raise(i, i + 1);
  }
  const list = P.map((q, i) => ({ x: q.x, y: q.y, z: Math.round(H[i] * 100) / 100 }));
  return { list, label: 'Gerar corrida pelo ar', done: t('{0} pontos criados pelo ar', list.length), note: guessNote() };
}

// ---------------------------------------------------------------------------  points on the water
const SEA_SIDE = 6;    // m of water a boat needs on each side of its way
const SEA_CELL = 10;   // m: the grid the way over the water is looked for on (wider on a long way: 150 cells from one end to the other)
const SEA_STEPS = 60000;

function seaSearch() {
  waterMesh = undefined;
  guessed = 0;
  const wetAt = memo(wet);
  const clear = memo((x, y) => wetAt(x, y) !== null && wetAt(x + SEA_SIDE, y) !== null && wetAt(x - SEA_SIDE, y) !== null
    && wetAt(x, y + SEA_SIDE) !== null && wetAt(x, y - SEA_SIDE) !== null);
  // the straight line from p to q keeps on the water with room on both sides (only the water itself near p and q, which may be at the shore)
  const lineClear = (p, q) => {
    const L = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(L / 4));
    for (let i = 0; i <= n; i++) {
      const f = i / n, x = p.x + (q.x - p.x) * f, y = p.y + (q.y - p.y) * f;
      const ends = Math.min(f, 1 - f) * L < 8;
      if (ends ? wetAt(x, y) === null : !clear(x, y)) return false;
    }
    return true;
  };
  // the way from u to v over the water: straight when it can, else the shortest over a grid of cells (A*), its corners cut where the
  // straight line keeps on the water. null when there is no way.
  const way = async (u, v) => {
    if (lineClear(u, v)) return [u, v];
    const D = Math.hypot(v.x - u.x, v.y - u.y), pad = Math.max(300, D * 0.6);
    const x0 = Math.min(u.x, v.x) - pad, x1 = Math.max(u.x, v.x) + pad, y0 = Math.min(u.y, v.y) - pad, y1 = Math.max(u.y, v.y) + pad;
    const C = Math.max(SEA_CELL, Math.round(D / 150)), gi = Math.round((v.x - u.x) / C), gj = Math.round((v.y - u.y) / C);
    const key = (i, j) => (i + 30000) * 60000 + (j + 30000);
    const pos = (i, j) => ({ x: u.x + i * C, y: u.y + j * C });
    const ok = (i, j) => {
      if ((i === 0 && j === 0) || (i === gi && j === gj)) return true;
      const q = pos(i, j);
      return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1 && clear(q.x, q.y);
    };
    const h = (i, j) => Math.hypot(i - gi, j - gj) * C;
    const open = [[h(0, 0), 0, 0]], g = new Map([[key(0, 0), 0]]), came = new Map(), done = new Set();
    const push = (e) => { open.push(e); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
    const pop = () => { const top = open[0], end = open.pop(); if (open.length) { open[0] = end; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
    let found = false, steps = 0;
    while (open.length && steps++ < SEA_STEPS) {
      if (!(steps % 200)) await breathe();
      const [, i, j] = pop(), k = key(i, j);
      if (i === gi && j === gj) { found = true; break; }
      if (done.has(k)) continue;
      done.add(k);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj, nk = key(ni, nj);
        if (done.has(nk) || !ok(ni, nj)) continue;
        const gs = g.get(k) + Math.hypot(di, dj) * C;
        if (gs < (g.get(nk) ?? Infinity)) { g.set(nk, gs); came.set(nk, [i, j]); push([gs + h(ni, nj), ni, nj]); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let c = [gi, gj]; c; c = came.get(key(c[0], c[1]))) cells.push(c);
    cells.reverse();
    const pts = cells.map(([i, j]) => pos(i, j));
    pts[0] = { x: u.x, y: u.y };
    pts[pts.length - 1] = { x: v.x, y: v.y };
    // the corners cut: from each point, straight to the farthest one the line still reaches over the water
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      await breathe();
      let j = i + 1;
      while (j + 1 < pts.length && lineClear(pts[i], pts[j + 1])) j++;
      out.push(pts[j]);
      i = j;
    }
    return out;
  };
  return { wetAt, clear, way };
}

async function seaRace(race, a, b) {
  await coarseTops().catch(() => null);
  await radarReady();
  const gap = race.streetGap, closed = race.mode === 'circuit';
  const fail = { error: t('Não achei um caminho pela água entre esses pontos.') };
  const sea = seaSearch();
  if (sea.wetAt(a.x, a.y) === null || sea.wetAt(b.x, b.y) === null) return { error: t('Numa corrida na água, a largada e a chegada ficam na água.') };
  if (Math.hypot(b.x - a.x, b.y - a.y) < 10) return { error: t('A largada e a chegada estão perto demais.') };
  // the places the way goes by: a and b; a circuit goes out on one side and back on the other where there is water for it
  let stops = [a, b];
  if (closed) {
    const ring = airLine(race, a, b, Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 3));
    stops = ring.filter((q, i) => i === 0 || Math.hypot(q.x - b.x, q.y - b.y) < 0.5 || sea.clear(q.x, q.y));
    stops.push(a);
  }
  const line = [];
  for (let k = 1; k < stops.length; k++) {
    const leg = await sea.way(stops[k - 1], stops[k]);
    if (!leg) {
      // a stop of the way back that the water does not reach is left out
      if (closed && k < stops.length - 1 && Math.hypot(stops[k].x - b.x, stops[k].y - b.y) > 0.5) { stops.splice(k, 1); k--; continue; }
      return fail;
    }
    line.push(...(line.length ? leg.slice(1) : leg));
  }
  // one point at each corner of the way, the others evenly between them
  const p = line.map(q => ({ x: q.x, y: q.y, z: 0 }));
  const { s } = measure(p);
  const corners = s.slice(1, -1);
  const pts = placeMarks(p, gap, corners, 1e9, Math.max(8, Math.min(20, gap * 0.25)));
  const list = [{ x: a.x, y: a.y }, ...(closed ? pts.slice(0, -1) : pts)].map(q => ({ x: q.x, y: q.y, z: Math.round((sea.wetAt(q.x, q.y) ?? waterLevel(q.x, q.y) ?? 0) * 100) / 100 }));
  if (list.length < 2) return fail;
  return { list, label: 'Gerar corrida pela água', done: t('{0} pontos criados pela água', list.length), note: guessNote() };
}

// ---------------------------------------------------------------------------  for the race window
// The text of the bar while the points are worked out
export function searchText(race) {
  if (race?.category === 'air') return t('Procurando o caminho pelo ar');
  if (race?.category === 'sea') return t('Procurando o caminho pela água');
  return t('Procurando o caminho pelas ruas');
}

// A point picked on the map for a race: in a race on the water only the water takes points (a click on the land says so and gives null);
// the point goes on the surface of the water there
export async function racePick(race, pt) {
  if (race?.category !== 'sea' || !pt) return pt;
  await radarReady();
  await coarseTops().catch(() => null);
  waterMesh = undefined;
  const wz = wet(pt.x, pt.y);
  if (wz === null) { toast(t('Numa corrida na água, os pontos ficam na água: clique na água.'), 'warn', 4000); return null; }
  return { ...pt, z: wz };
}

// The whole race between a and b: { list, label, done } (the points, the name of the undo step and what to say) or { error }
export async function racePath(race, a, b) {
  if (race.category === 'air') return airRace(race, a, b);
  if (race.category === 'sea') return seaRace(race, a, b);
  return streetRace(race, a, b);
}
