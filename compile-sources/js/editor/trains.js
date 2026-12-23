// SPDX-License-Identifier: MPL-2.0
// Trains on the rails. The rails are the lines of points of the game's data/Paths/tracks*.dat (served by /api/game/tracks, in the order
// the game numbers them: 0 tracks.dat, 1 tracks3.dat = the tram of San Fierro, 2 tracks2.dat, 3 tracks4.dat).
// - An engine (537 Freight, 538 Brown Streak, 449 Tram) or a carriage placed or dragged near a rail goes onto the nearest one, turned
//   along it (the side nearest to the turn it had, so turning it 180 degrees turns it around on the rail). Alt held lets go.
// - The carriages the game adds by itself are shown behind the engine, see-through (they are not items of the project). Multiplayer: the
//   server makes 3 with AddStaticVehicle(Ex) (open.mp: 569 behind the Freight, 570 behind the Brown Streak, the tram alone; CreateVehicle
//   makes no train). Singleplayer: the CLEO script makes the train of the game's table with the same carriages (see TRAIN_TYPES).
import * as THREE from 'three';
import { app } from '../ui/common.js';

export const TRAIN_ENGINES = new Set([449, 537, 538]);
export const CARRIAGES = new Set([569, 570, 590]);
export const isRailModel = (m) => TRAIN_ENGINES.has(m) || CARRIAGES.has(m);
export const isCarriage = (m) => CARRIAGES.has(m);
export const TRAIN_CARS = { 537: [569, 569, 569], 538: [570, 570, 570], 449: [] };
// The train types of the game (the table of CTrain::CreateMissionTrain read from gta_sa.exe 1.0: 3 = 537 + 3 x 569, 5 = 538 + 3 x 570,
// 9 = one 449), the ones with the same carriages as a train of the server
export const TRAIN_TYPES = { 537: 3, 538: 5, 449: 9 };

const SNAP_DIST = 25;           // how far (m, on the ground) from a rail a train is taken onto it
const ON_RAIL = 1.5;            // a train this near (m) to a rail is on it: its carriages are shown
let tracks = null, loading = null;

// The rails, read once (null while they come: the caller tries again at the next move)
export function railsReady() {
  if (tracks) return Promise.resolve(tracks);
  if (!loading) {
    loading = fetch('/api/game/tracks').then(r => r.json())
      .then(d => { tracks = (d.tracks || []).map(prepTrack).filter(Boolean); })
      .catch(() => { tracks = []; })
      .then(() => { loading = null; scheduleCars(); return tracks; });
  }
  return loading;
}
function rails() { if (!tracks) railsReady(); return tracks; }

function prepTrack(t) {
  const p = t.points || [], n = Math.floor(p.length / 3);
  if (n < 2) return null;
  // The main line and the tram are loops (the last point is near the first one); the other two lines have two ends
  const closed = n > 2 && Math.hypot(p[0] - p[3 * n - 3], p[1] - p[3 * n - 2]) < 60;
  const segs = closed ? n : n - 1;
  const s = new Float64Array(segs + 1);
  for (let i = 0; i < segs; i++) {
    const a = 3 * i, b = 3 * ((i + 1) % n);
    s[i + 1] = s[i] + Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
  }
  return { id: t.id, tram: !!t.tram, p, n, segs, closed, s, len: s[segs] };
}

// The point of the rail at the distance d from its start (around the loop, or held at an end) and the way the rail goes there
function pointAt(t, d) {
  if (t.closed) d = ((d % t.len) + t.len) % t.len; else d = Math.min(t.len, Math.max(0, d));
  let lo = 0, hi = t.segs - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t.s[m] <= d) lo = m; else hi = m - 1; }
  const a = 3 * lo, b = 3 * ((lo + 1) % t.n), k = (d - t.s[lo]) / Math.max(1e-6, t.s[lo + 1] - t.s[lo]);
  const dx = t.p[b] - t.p[a], dy = t.p[b + 1] - t.p[a + 1], len = Math.hypot(dx, dy) || 1;
  return { x: t.p[a] + dx * k, y: t.p[a + 1] + dy * k, z: t.p[a + 2] + (t.p[b + 2] - t.p[a + 2]) * k, dx: dx / len, dy: dy / len };
}

// The nearest point of a rail the model can be on (the tram only on its own line, the trains on the others), or null
function nearestRail(model, x, y, z, maxDist) {
  const list = rails();
  if (!list) return null;
  let best = null, bd = maxDist;
  for (const t of list) {
    if (t.tram !== (model === 449)) continue;
    for (let i = 0; i < t.segs; i++) {
      const a = 3 * i, b = 3 * ((i + 1) % t.n);
      const ax = t.p[a], ay = t.p[a + 1], bx = t.p[b], by = t.p[b + 1];
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
      const k = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / l2));
      const px = ax + vx * k, py = ay + vy * k, pz = t.p[a + 2] + (t.p[b + 2] - t.p[a + 2]) * k;
      // On the ground, with the height counting less (a bridge over the rail, a train held a little above it)
      const d = Math.hypot(px - x, py - y) + Math.abs(pz - z) * 0.5;
      if (d < bd) { bd = d; best = { t, d: t.s[i] + (t.s[i + 1] - t.s[i]) * k, x: px, y: py, z: pz, dist: Math.hypot(px - x, py - y) }; }
    }
  }
  return best;
}

const headingOf = (dx, dy) => Math.atan2(-dx, dy) * 180 / Math.PI;   // the game's heading: 0 = north, turning to the left
const angleGap = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// ---------------------------------------------------------------------------------------------- where the game puts a train
// Read in gta_sa.exe 1.0. The 06D8 of the mod and the client of SA-MP/open.mp (samp.dll 0.3.7, CVehicle::CVehicle) both make a train with
// CTrain::CreateMissionTrain(position, clockwise, type, ..., no point, no rail, mission train):
// - CTrain::FindClosestTrackNode (0x6F6BD0): the rail is the one of the point nearest to the position (in 3D, among the points of the 4
//   rails, whatever the train is: the tram too; the first one on a tie). The game keeps the points cut to 1/8 m.
// - CTrain::FindPositionOnTrackFromCoors (0x6F6CC0): on that rail, the first stretch (from point 0; the last point joins the first) the
//   position falls inside of, on the ground, at less than 3 m: the train goes there. None: it stays on the point.
// - clockwise: it faces and runs the way the points of its rail are numbered, its carriages behind. The SA-MP client gives clockwise only
//   for an angle over 180, as the server sent it (open.mp sends trains with the angle of AddStaticVehicleEx): see trainAngle.
// - 07C7 (CTrain::SetNewTrainPosition) moves a train only along its own rail (the same search on it), which is what the client does with
//   SetVehiclePos: no rail is ever chosen by the server.
const gamePts = (t) => t.g || (t.g = Float64Array.from(t.p, v => Math.trunc(v * 8) / 8));

function gameNode(x, y, z) {
  const list = rails();
  if (!list) return null;
  let best = null, bd = 99999.9;
  for (const t of list) {
    const q = gamePts(t);
    for (let i = 0; i < t.n; i++) {
      const d = Math.hypot(x - q[3 * i], y - q[3 * i + 1], z - q[3 * i + 2]);
      if (d < bd) { bd = d; best = { t, i }; }
    }
  }
  return best;
}

// The distance along the rail (as in pointAt) at the stretch i, k of the way from its first point
const railDist = (t, i, k) => (i < t.segs ? t.s[i] + (t.s[i + 1] - t.s[i]) * k : t.s[Math.min(i, t.segs)]);

function gameStretch(t, x, y) {
  const q = gamePts(t);
  for (let i = 0; i < t.n; i++) {
    const a = 3 * i, b = 3 * ((i + 1) % t.n);
    const vx = q[b] - q[a], vy = q[b + 1] - q[a + 1], l2 = vx * vx + vy * vy;
    const k = ((x - q[a]) * vx + (y - q[a + 1]) * vy) / l2;
    if (!(k > 0.001 && k < 1.001)) continue;
    const px = q[a] + vx * k, py = q[a + 1] + vy * k;
    if (Math.hypot(px - x, py - y) < 3) {
      const l = Math.sqrt(l2);
      return { x: px, y: py, z: q[a + 2] + (q[b + 2] - q[a + 2]) * k, dx: vx / l, dy: vy / l, d: railDist(t, i, k) };
    }
  }
  return null;
}

// Where the game puts a train made at (x, y, z = the position given to it): { t, x, y, z (the rail), dx, dy (the way the points are
// numbered), d } or null while the rails are not read
export function gameSpot(x, y, z) {
  const nd = gameNode(x, y, z);
  if (!nd) return null;
  const s = gameStretch(nd.t, x, y);
  if (s) return { t: nd.t, ...s };
  const t = nd.t, q = gamePts(t), a = 3 * nd.i, b = 3 * ((nd.i + 1) % t.n);
  const l = Math.hypot(q[b] - q[a], q[b + 1] - q[a + 1]) || 1;
  return { t, x: q[a], y: q[a + 1], z: q[a + 2], dx: (q[b] - q[a]) / l, dy: (q[b + 1] - q[a + 1]) / l, d: railDist(t, nd.i, 0) };
}

// Multiplayer: the server cannot choose the rail, the client takes the one of the game. Singleplayer: the mod makes the train on the rail
// of the editor (see trainPlan)
const gameChooses = () => app.project?.mode !== 'sp';

// Where a train put at (x, y, z = its bottom) with the heading rz goes on the rail: { x, y, z (the rail), rz, along } or null.
// along: it faces the way the points of the rail are numbered (the "direction" of the game's train). lift: from its bottom to its
// position (in Multiplayer the rail is the one the game takes for that position)
export function railPose(model, x, y, z, rz, maxDist = SNAP_DIST, lift = 1) {
  let hit = nearestRail(model, x, y, z, maxDist);
  if (!hit) return null;
  let q = pointAt(hit.t, hit.d);
  if (gameChooses()) {
    const g = gameSpot(hit.x, hit.y, hit.z + lift);
    if (g) { hit = { t: g.t, d: g.d, x: g.x, y: g.y, z: g.z, dist: Math.hypot(g.x - x, g.y - y) }; q = g; }
  }
  const fwd = headingOf(q.dx, q.dy);
  const along = angleGap(rz || 0, fwd) <= 90;
  return { x: +hit.x.toFixed(3), y: +hit.y.toFixed(3), z: +hit.z.toFixed(3), rz: +(((along ? fwd : fwd + 180) % 360 + 360) % 360).toFixed(2), along, hit };
}

// Singleplayer: how the mod makes a train of the project: { dir (1: it faces the way the points of its rail are numbered), at (where
// 06D8 makes it, when not at its place), put (where 07C7 then moves it) }, or null when the rails could not be read.
// The game would take the rail of the nearest point: when that is not the rail of the editor, the train is made on a point of the
// editor's rail that the game takes as its own, then moved along that rail to its place
export async function trainPlan(v) {
  await railsReady();
  const r = railPose(v.model, v.x, v.y, v.z - 1, v.rz, 1e9);
  if (!r) return null;
  const dir = r.along ? 1 : 0, t = r.hit.t;
  const g = gameSpot(v.x, v.y, v.z);
  if (g && g.t === t && Math.hypot(g.x - r.x, g.y - r.y) < 0.5) return { dir };
  const q = gamePts(t), gap = (i) => Math.hypot(q[3 * i] - r.x, q[3 * i + 1] - r.y, q[3 * i + 2] - r.z);
  const near = [...Array(t.n).keys()].sort((a, b) => gap(a) - gap(b)).slice(0, 40);
  for (const i of near) {
    const at = { x: q[3 * i], y: q[3 * i + 1], z: q[3 * i + 2] + 1 };
    if (gameNode(at.x, at.y, at.z)?.t === t) return { dir, at, put: { x: r.x, y: r.y, z: v.z } };
  }
  return { dir };
}

// Multiplayer: the angle that makes the SA-MP/open.mp client turn a train (537, 538, 449) the way the editor shows it. The client gives
// the game "clockwise" (run the way the points of the rail are numbered) only for an angle over 180, whatever the rail: the same angle
// plus or minus 360 does it. Other vehicles (or the rails not read yet): their own angle
export function trainAngle(v) {
  if (!TRAIN_ENGINES.has(v.model) || v.attach?.to || !rails()) return v.rz;
  const g = gameSpot(v.x, v.y, v.z);
  if (!g) return v.rz;
  const rz = ((v.rz % 360) + 360) % 360, ahead = angleGap(rz, headingOf(g.dx, g.dy)) <= 90;
  return ahead ? (rz > 180 ? rz : rz + 360) : (rz > 180 ? rz - 360 : rz);
}

// ---------------------------------------------------------------------------------------------- the carriages in the 3D view
let group = null, timer = 0;
const boxes = new Map();     // model -> Box3 of the model (local), once loaded
app.on('game-data', () => boxes.clear());

function boxOf(id) {
  if (boxes.has(id)) return boxes.get(id);
  boxes.set(id, null);
  Promise.resolve(app.models.getModel(id)).then((t) => {
    if (!t) return;
    const box = new THREE.Box3();
    t.updateMatrixWorld(true);
    t.traverse(c => { if (c.isMesh && c.geometry) { if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); box.union(c.geometry.boundingBox.clone().applyMatrix4(c.matrixWorld)); } });
    if (!box.isEmpty()) { boxes.set(id, box); scheduleCars(); }
  }).catch(() => {});
  return null;
}

export function scheduleCars() {
  if (!group) return;
  clearTimeout(timer);
  timer = setTimeout(rebuildCars, 120);
}

function clearCars() {
  for (const c of [...group.children]) {
    group.remove(c);
    // A mesh with more than one material has a list of them (ghost() clones each one)
    c.traverse(m => { if (m.isMesh && m.userData.ghostMat) for (const x of [].concat(m.material)) x?.dispose?.(); });
  }
}

const carLoads = new Set();    // carriage models being loaded again
function ghost(model) {
  const o = app.models.instantiate(model, true);
  if (!o) {
    // Not in memory (the models no item uses are let go after a while): loaded again, then the carriages are made again
    if (!carLoads.has(model)) {
      carLoads.add(model);
      Promise.resolve(app.models.getModel(model)).catch(() => null).then((t) => { carLoads.delete(model); if (t) scheduleCars(); });
    }
    return null;
  }
  o.traverse(m => {
    if (m.isMesh) {
      const src = Array.isArray(m.material) ? m.material : [m.material];
      const mats = src.map(x => { const c = x.clone(); c.transparent = true; c.opacity = 0.55; c.depthWrite = false; return c; });
      m.material = Array.isArray(m.material) ? mats : mats[0];
      m.userData.ghostMat = true;
      m.renderOrder = 3;                                             // after the water (2), which would cover them
      m.raycast = () => {};
    }
    if (m.isPoints || m.isSprite) m.visible = false;
  });
  o.userData.noPick = true;
  return o;
}

function rebuildCars() {
  timer = 0;
  if (!group) return;
  clearCars();
  const p = app.project;
  const shown = p ? [p, ...[...(app.editor.extraProjects?.values() || [])].map(e => e.project)] : [];
  const trains = shown.flatMap(q => q.vehicles || []).filter(v => TRAIN_CARS[v.model]?.length && !v.attach?.to && !app.editor.isItemHidden(v.uid));
  if (!trains.length || !rails()) return;
  for (const v of trains) {
    const cars = TRAIN_CARS[v.model];
    const eb = boxOf(v.model);
    if (!eb) continue;
    const r = railPose(v.model, v.x, v.y, v.z + eb.min.z, v.rz, ON_RAIL + 1, -eb.min.z);
    if (!r || r.hit.dist > ON_RAIL) continue;
    // Behind the engine: against the way it faces, one carriage after the other (each one between the two points of the rail at
    // its ends, as the game does)
    const t = r.hit.t, back = r.along ? -1 : 1;
    let d = r.hit.d + back * (eb.max.y - eb.min.y) / 2;
    for (const m of cars) {
      const cb = boxOf(m);
      if (!cb) continue;
      const len = cb.max.y - cb.min.y, gap = 0.6;
      const a = pointAt(t, d + back * gap), b = pointAt(t, d + back * (gap + len));
      d += back * (gap + len);
      const o = ghost(m);
      if (!o) continue;
      const fx = a.x - b.x, fy = a.y - b.y;                            // a is the end next to the engine: the way it faces
      o.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2 - cb.min.z);
      o.rotation.set(0, 0, Math.atan2(-fx, fy), 'ZXY');
      o.updateMatrixWorld(true);
      group.add(o);
    }
  }
  app.vp.requestRender?.();
}

export function initTrainCars() {
  group = new THREE.Group();
  group.userData.noPick = true;
  app.vp.scene.add(group);
  group.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
  app.on('project-change', scheduleCars);
  app.on('project', scheduleCars);
  // While a train is dragged or turned, its carriages follow it (when the move pauses)
  app.editor?.on?.('live', () => { if (app.editor.selection?.some(u => TRAIN_CARS[app.editor.findProjectOf(u)?.find(u)?.model]?.length)) scheduleCars(); });
  scheduleCars();
}
