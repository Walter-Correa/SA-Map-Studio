// SPDX-License-Identifier: MPL-2.0
// Areas (both modes) and world bounds (Multiplayer): their shapes, the areas made from other things, the ready-made triggers and what each
// mode can do. The items are made in editor/project.js (makeArea, makeBound, makeTrigger), drawn by editor/areaView.js, edited in
// ui/areaPanel.js and ui/areaTool.js, exported by editor/areaPawn.js (Pawn) and formats/cleoAreas.js (the mod) and checked by
// editor/areaChecks.js.
import { makeArea, makeTrigger, AREA_COLORS, doorReady, doorLanding } from './project.js';

const D2R = Math.PI / 180;
const r3 = (v) => Math.round(v * 1000) / 1000;

// A circle, a rectangle and a polygon without heights go from the ground to the sky: on the map their walls are drawn this high
export const SHOW_H = 30;
export const heightless = (a) => a.shape === 'circle' || a.shape === 'rectangle' || (a.shape === 'polygon' && !a.limited);
export const round = (a) => a.shape === 'circle' || a.shape === 'cylinder' || a.shape === 'sphere';
export const boxy = (a) => a.shape === 'rectangle' || a.shape === 'cuboid';

// The turn of the shape in quarter turns (0 to 3), or -1 when it is not a quarter turn
export function quarterOf(rz) {
  const q = ((rz % 360) + 360) % 360 / 90;
  const n = Math.round(q);
  return Math.abs(q - n) < 1e-4 ? n % 4 : -1;
}
// x, y around the anchor turned by the area (degrees, counterclockwise as the game)
export function turn(x, y, rz) {
  if (!rz) return [x, y];
  const c = Math.cos(rz * D2R), s = Math.sin(rz * D2R);
  return [x * c - y * s, x * s + y * c];
}

// The corners of a rectangle, cuboid or polygon around its anchor, not turned
export function localCorners(a) {
  if (boxy(a)) { const w = a.sx / 2, d = a.sy / 2; return [[-w, -d], [w, -d], [w, d], [-w, d]]; }
  return a.points.map(p => [p[0], p[1]]);
}
// The outline on the map (X, Y), at the anchor `at` (an attached area goes with its item); a round shape as `seg` points
export function areaOutline(a, seg = 48, at = a) {
  if (round(a)) return Array.from({ length: seg }, (_, k) => [at.x + a.r * Math.cos(k / seg * 2 * Math.PI), at.y + a.r * Math.sin(k / seg * 2 * Math.PI)]);
  return localCorners(a).map(([x, y]) => { const [tx, ty] = turn(x, y, a.rz); return [at.x + tx, at.y + ty]; });
}
// Bottom and top of the shape (-Infinity / Infinity when it has no heights)
export function areaZ(a, at = a) {
  if (a.shape === 'sphere') return [at.z - a.r, at.z + a.r];
  if (heightless(a)) return [-Infinity, Infinity];
  return [at.z, at.z + a.h];
}
// The box around it, with the heights drawn on the map
export function areaBox(a, at = a) {
  const o = areaOutline(a, 24, at), xs = o.map(p => p[0]), ys = o.map(p => p[1]);
  const [z0, z1] = areaZ(a, at);
  return {
    minx: Math.min(...xs), maxx: Math.max(...xs), miny: Math.min(...ys), maxy: Math.max(...ys),
    minz: Number.isFinite(z0) ? z0 : at.z, maxz: Number.isFinite(z1) ? z1 : at.z + SHOW_H,
  };
}
// The middle of what it covers (for the label and the lines to its targets)
export function areaMiddle(a, at = a) {
  const b = areaBox(a, at);
  return { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: a.shape === 'sphere' ? at.z : b.minz };
}

// Whether a point is inside (the same rules as the Streamer: the edge counts as inside)
export function pointInPolygon(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function pointInArea(a, x, y, z, at = a) {
  const [z0, z1] = areaZ(a, at);
  if (a.shape !== 'sphere' && (z < z0 || z > z1)) return false;
  const dx = x - at.x, dy = y - at.y;
  if (a.shape === 'sphere') return dx * dx + dy * dy + (z - at.z) ** 2 <= a.r * a.r;
  if (round(a)) return dx * dx + dy * dy <= a.r * a.r;
  const [lx, ly] = turn(dx, dy, -a.rz);
  if (boxy(a)) return Math.abs(lx) <= a.sx / 2 && Math.abs(ly) <= a.sy / 2;
  return pointInPolygon(a.points, lx, ly);
}

// Two edges of a polygon that cross (not neighbours): the Streamer and the scripts would give a strange inside
export function polygonCrosses(pts) {
  const n = pts.length;
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j], d = pts[(j + 1) % n];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}
export const areaCrosses = (a) => a.shape === 'polygon' && polygonCrosses(a.points);

// The area with another shape, about as big and in the same place
const near2 = (v) => Math.round(v * 100) / 100;
export function reshape(a, to) {
  const o = { ...a, shape: to };
  const pts = localCorners(a), far = round(a) ? a.r : Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  if (to === 'circle' || to === 'cylinder' || to === 'sphere') o.r = round(a) ? a.r : near2(Math.max(0.5, far * 0.85));
  if (to === 'rectangle' || to === 'cuboid') {
    if (round(a)) { o.sx = o.sy = near2(a.r * 2); }
    else if (a.shape === 'polygon') {
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, [tx, ty] = turn(cx, cy, a.rz);
      o.sx = near2(Math.max(...xs) - Math.min(...xs)); o.sy = near2(Math.max(...ys) - Math.min(...ys)); o.x = near2(a.x + tx); o.y = near2(a.y + ty);
    }
  }
  if (to === 'polygon') { o.points = round(a) ? Array.from({ length: 12 }, (_, k) => [near2(a.r * Math.cos(k / 6 * Math.PI)), near2(a.r * Math.sin(k / 6 * Math.PI))]) : pts; o.limited = !heightless(a); }
  if (to === 'sphere' && a.shape !== 'sphere') o.z = heightless(a) ? a.z + 1 : near2(a.z + Math.min(a.h / 2, o.r));
  if (a.shape === 'sphere' && to !== 'sphere') { o.z = near2(a.z - a.r); o.h = near2(a.r * 2); }
  return o;
}

// ---------------------------------------------------------------------------  what goes to the Streamer and to the scripts
// The shape as the Streamer takes it. A turned rectangle or cuboid becomes a polygon (the Streamer's rectangles are not turned); at a quarter
// turn it only swaps its sides. at: the anchor (0, 0, 0 for an attached area: its coordinates are offsets from the item); c: the origin of a
// relative export
export function streamerShape(a, at = a, c = { x: 0, y: 0, z: 0 }) {
  const x = at.x - c.x, y = at.y - c.y, z = at.z - c.z;
  const zr = () => (heightless(a) ? null : [z, z + a.h]);
  if (a.shape === 'circle') return { type: 'circle', x, y, r: a.r };
  if (a.shape === 'cylinder') return { type: 'cylinder', x, y, minz: z, maxz: z + a.h, r: a.r };
  if (a.shape === 'sphere') return { type: 'sphere', x, y, z, r: a.r };
  const q = quarterOf(a.rz);
  if (boxy(a) && q >= 0) {
    const w = (q % 2 ? a.sy : a.sx) / 2, d = (q % 2 ? a.sx : a.sy) / 2;
    const box = { minx: x - w, miny: y - d, maxx: x + w, maxy: y + d };
    return a.shape === 'rectangle' ? { type: 'rectangle', ...box } : { type: 'cuboid', ...box, minz: z, maxz: z + a.h };
  }
  const pts = localCorners(a).map(([px, py]) => { const [tx, ty] = turn(px, py, a.rz); return [x + tx, y + ty]; });
  return { type: 'polygon', points: pts, z: zr() };
}
// The shape around its anchor, for the scripts that check it themselves (Pawn without the Streamer, CLEO): kind 0 circle, 1 cylinder,
// 2 sphere, 3 box (rectangle or cuboid, half sides hx, hy), 4 polygon (corners around the anchor); rz turned; z0 / z1 the heights from the
// anchor (or none)
export const SHAPE_CODE = { circle: 0, cylinder: 1, sphere: 2, rectangle: 3, cuboid: 3, polygon: 4 };

// ---------------------------------------------------------------------------  areas made from other things
const tidy = (a) => makeArea({ ...a, x: r3(a.x), y: r3(a.y), z: r3(a.z) });
// The smallest cuboid around boxes { minx, miny, minz, maxx, maxy, maxz } (the selection), with a margin
export function areaAroundBoxes(boxes, { margin = 1, name = 'Área' } = {}) {
  if (!boxes.length) return null;
  const b = boxes.reduce((s, x) => ({
    minx: Math.min(s.minx, x.minx), miny: Math.min(s.miny, x.miny), minz: Math.min(s.minz, x.minz),
    maxx: Math.max(s.maxx, x.maxx), maxy: Math.max(s.maxy, x.maxy), maxz: Math.max(s.maxz, x.maxz),
  }));
  return tidy({ name, shape: 'cuboid', x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: b.minz - margin,
    sx: b.maxx - b.minx + 2 * margin, sy: b.maxy - b.miny + 2 * margin, h: b.maxz - b.minz + 2 * margin });
}
// A GangZone: the same rectangle (it has no heights either)
export function areaFromGangZone(gz, z = 0) {
  const minx = Math.min(gz.minx, gz.maxx), maxx = Math.max(gz.minx, gz.maxx), miny = Math.min(gz.miny, gz.maxy), maxy = Math.max(gz.miny, gz.maxy);
  return tidy({ name: gz.name || 'GangZone', shape: 'rectangle', x: (minx + maxx) / 2, y: (miny + maxy) / 2, z, sx: Math.max(0.5, maxx - minx), sy: Math.max(0.5, maxy - miny) });
}
// An entrance: a cylinder around its outside marker, as far as the marker reaches, from the floor up
export function areaFromDoor(door, side = 'out') {
  if (!door?.[side] && !doorReady(door)) return null;
  const s = door[side] || door.out || door.in;
  const r = Math.max(2, doorLanding(door).foot + 1);
  return tidy({ name: door.name || 'Entrada', shape: 'cylinder', x: s.x, y: s.y, z: s.z - 1.5, r, h: 4 });
}
// A race: the outline around its points (the convex hull), a margin outside, from the lowest point to above the highest
export function areaFromRace(race, points, margin = 15) {
  const pts = points.map(p => [p.x, p.y]);
  if (pts.length < 2) return null;
  const hull = convexHull(pts);
  const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
  // each corner pushed out from the middle (a race of two points becomes a long box)
  let ring = hull.length >= 3 ? hull : (() => {
    const [p, q] = hull, dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    return [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny]];
  })();
  ring = ring.map(([x, y]) => { const dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy) || 1; return [x + dx / L * margin - cx, y + dy / L * margin - cy]; });
  const zs = points.map(p => p.z);
  return tidy({ name: race.name || 'Corrida', shape: 'polygon', limited: true, x: cx, y: cy, z: Math.min(...zs) - 5, h: Math.max(...zs) - Math.min(...zs) + 25, points: ring });
}
export function convexHull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.slice().reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
// A polygon drawn on the map: the anchor goes to the middle of the points (absolute X, Y), which are kept around it
export function polygonFrom(abs, z, extra = {}) {
  const cx = abs.reduce((s, p) => s + p[0], 0) / abs.length, cy = abs.reduce((s, p) => s + p[1], 0) / abs.length;
  return tidy({ shape: 'polygon', ...extra, x: cx, y: cy, z, rz: 0, points: abs.map(([x, y]) => [x - cx, y - cy]) });
}
// The next free name ("Área 3")
export function nextAreaName(list, base) {
  const used = new Set(list.map(a => a.name));
  for (let n = list.length + 1; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}
export const nextAreaColor = (list) => AREA_COLORS[list.length % AREA_COLORS.length];

// ---------------------------------------------------------------------------  the actions in each mode
// Where each action works: 'mp', 'sp' or both. AREA_ONLY: what only makes sense inside an area (it lasts while the player is in it, or
// needs the shape), so the checkpoints and pickups of the Singleplayer do not offer it
export const ACTION_MODES = {
  none: 'sp', message: 'both', chat: 'mp', health: 'both', armour: 'both', money: 'both', weapon: 'both', disarm: 'both', ammo: 'sp', skills: 'both',
  wanted: 'both', teleport: 'both', vehicle: 'both', repair: 'both', flip: 'both', nitro: 'both', speed: 'both', push: 'both', jetpack: 'both',
  save: 'sp', skin: 'both', weather: 'both', time: 'both', explosion: 'both', sound: 'both', audio: 'mp', audioStop: 'mp', gate: 'both', route: 'both',
  camera: 'both', proof: 'both', density: 'sp', items: 'mp', boundsSet: 'mp', boundsClear: 'mp',
  statFat: 'sp', statMuscle: 'sp', statStamina: 'sp', statLung: 'sp', statMaxHealth: 'sp', statRespect: 'sp', statSex: 'sp', hungerOff: 'sp',
};
export const AREA_ONLY = new Set(['speed', 'push', 'proof', 'density']);
// The actions that last: they end when the player leaves the area (untilLeave)
export const LASTING = new Set(['speed', 'proof', 'density', 'boundsSet', 'camera']);
// (an action of the trigger of leaving starts when he is already out: there is nothing to undo later)
export const endsOnLeave = (tr, ac) => !!ac.untilLeave && tr.when !== 'leave';
export const actionInMode = (type, mode) => { const m = ACTION_MODES[type]; return m === 'both' || m === mode; };
// What the areas offer (the checkpoints and pickups: actionInMode with 'sp', without AREA_ONLY)
export const areaActionOk = (type, mode) => type !== 'none' && actionInMode(type, mode);

// ---------------------------------------------------------------------------  ready-made triggers
// Each one fills the name, the color and the triggers of an area; everything can be changed afterwards. mode: where it exists
export const AREA_TEMPLATES = [
  { id: 'safe', name: 'Zona segura', color: 0x3FB950, triggers: () => [
    { when: 'enter', actions: [{ type: 'disarm' }, { type: 'proof', on: true, untilLeave: true }, { type: 'health', heal: 0 }] },
    { when: 'while', seconds: 1, actions: [{ type: 'disarm' }] },
  ] },
  { id: 'nogo', name: 'Zona proibida', color: 0xE0383E, triggers: (mode) => [
    { when: 'enter', actions: [{ type: 'push' }, mode === 'mp' ? { type: 'message', text: '~r~Área proibida', gtStyle: 3, time: 2000 } : { type: 'message', text: '~r~Área proibida', time: 2000 }] },
    { when: 'while', seconds: 1, actions: [{ type: 'push' }] },
  ] },
  { id: 'heal', name: 'Zona de cura', color: 0x22C1C3, triggers: () => [
    { when: 'while', seconds: 1, actions: [{ type: 'health', heal: 5 }] },
  ] },
  { id: 'radar', name: 'Radar de velocidade', color: 0xF2CF3B, triggers: (mode) => [
    { when: 'enter', on: 'vehicle', seat: 'driver', minSpeed: 80, cooldown: 10, actions: [
      { type: 'message', text: '~r~{speed} km/h', gtStyle: 3, time: 2500 }, { type: 'wanted', wantedOp: 'add', stars: 1 },
      ...(mode === 'mp' ? [{ type: 'sound', sound: 1132 }] : [])] },
  ] },
  { id: 'music', name: 'Zona de música', color: 0xB57EDC, mode: 'mp', triggers: () => [
    { when: 'enter', actions: [{ type: 'audio', url: 'http://', dist: 0 }] },
    { when: 'leave', actions: [{ type: 'audioStop' }] },
  ] },
  { id: 'sign', name: 'Placa de bairro', color: 0xF0A630, triggers: (mode) => [
    { when: 'enter', cooldown: 30, actions: [mode === 'mp' ? { type: 'message', text: '{area}', gtStyle: 1, time: 4000 } : { type: 'message', text: '{area}', time: 4000 }] },
  ] },
];
export const templatesFor = (mode) => AREA_TEMPLATES.filter(t => !t.mode || t.mode === mode);
// The triggers of a template for a mode (only the actions the mode has). say(text): the texts in the language of the user
export function templateTriggers(tpl, mode, say = (s) => s) {
  return tpl.triggers(mode).map(t => makeTrigger({ ...t, actions: t.actions.filter(x => areaActionOk(x.type, mode)).map(x => (x.text ? { ...x, text: say(x.text) } : x)) }));
}
