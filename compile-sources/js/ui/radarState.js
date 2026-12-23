// SPDX-License-Identifier: MPL-2.0
// The radar and the map of the pause menu of a Singleplayer project (editor/radar.js keeps the settings): which squares the project changes,
// the picture each one starts from (the game's, another radar mod's or a picture brought in) and the new picture, drawn in the style of the
// game (editor/radarDraw.js) with the colors read from that same picture. The mod gets the TXD of each square made again (radarFiles); the
// Radar and map tab, the map of Go to and the diagnosis read what is kept here.
import * as THREE from 'three';
import { app } from './common.js';
import { t } from './i18n.js';
import { GRID, TILES, SPAN, GAME_SIZE, tileFile, tileName, tileBox, tileAt, tilesOfBox, readRadarTxd, writeRadarTxd, squarePicture, resample } from '../formats/radarTiles.js';
import { MARGIN, makeMask, maskTouches, fillPoly, fillCircle, strokeSeg, cleanShapes, openMask, dropSmall, layerOf, compose, commonColor, pixelAt, groundUnder, eraseRim, samePicture } from '../editor/radarDraw.js';
import { makeRadar, picOf, putPic } from '../editor/radar.js';
import { parseImgHeader, parseImgDirectory } from '../formats/img.js';
import { modelBoxes } from '../world/modelSizes.js';
import { modelCol, colParts } from '../world/collision.js';
import { iplQuaternion } from '../world/models.js';
import { quatOfItem } from '../editor/editor.js';
import { sharedGround } from '../world/groundCol.js';
import { loadNet, TrafficNet, halfWidth } from '../editor/trafficNet.js';
import { parseWater, rectPts } from '../editor/waterModel.js';
import { surfaceGroup } from '../data/surfaces.js';
import { radarRemovals, isMover } from './singleplayer.js';

export const radarOf = (p) => p?.radar || makeRadar(null);
export const radarOn = (p) => p?.mode === 'sp' && !!p.radar?.on;
const HIGH = 2.5;                 // m above the ground: from here up, a part of an object is a building on the radar
const HOLES = 1600;               // m²: the holes inside a building filled (a yard, a room without a roof); bigger ones stay
const ROAD_MIN = 9;               // m: the narrowest street of the Traffic drawn
const FAR = 160;                  // m: a piece bigger than this both ways is ground (a hill), not a building
const exterior = (i) => !(i > 0 && i !== 13);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------- the pictures each square starts from
let imgDir = null, imgDirOf = null;
// The squares in gta3.img of the game folder itself (the original, whatever mod is on): Map file name -> { offset, size }
async function gameDirectory() {
  const gd = app.gd;
  if (imgDir && imgDirOf === gd.fs) return imgDir;
  imgDirOf = gd.fs;
  imgDir = (async () => {
    const count = parseImgHeader(await gd.fs.raw('models/gta3.img', 0, 8));
    const out = new Map();
    for (const e of parseImgDirectory(await gd.fs.raw('models/gta3.img', 0, 8 + count * 32), count)) {
      const name = String(e.name).toLowerCase();
      if (/^radar\d+\.txd$/.test(name) && e.size) out.set(name, e);
    }
    return out;
  })();
  imgDir.catch(() => { imgDir = null; });
  return imgDir;
}

const picCache = new Map();        // key -> Promise of a picture { width, height, rgba }
function cached(key, make) {
  let p = picCache.get(key);
  if (!p) {
    p = make();
    picCache.set(key, p);
    p.then((pic) => { if (picCache.get(key) === p) sizeOf.set(key, pic?.rgba.length || 0); trimPics(key); }, () => picCache.delete(key));
  } else { picCache.delete(key); picCache.set(key, p); }                 // (the last used stay)
  return p;
}
const sizeOf = new Map(), PIC_BYTES = 64 * 1024 * 1024;       // key -> its bytes
function trimPics(last) {
  let bytes = 0;
  for (const k of sizeOf.keys()) if (picCache.has(k)) bytes += sizeOf.get(k); else sizeOf.delete(k);
  for (const k of picCache.keys()) {
    if (bytes <= PIC_BYTES && picCache.size <= 200) break;
    if (k === last || !sizeOf.has(k)) continue;
    bytes -= sizeOf.get(k); sizeOf.delete(k); picCache.delete(k);
  }
}
// Another project: what was found and drawn for the one before leaves memory
app.on('project', () => { made.clear(); canvases.clear(); lastInputs = lastFor = null; lastVersion = -1; net = null; });
// The square as the game has it in gta3.img
export function gameTile(n) {
  return cached('game|' + n, async () => {
    const e = (await gameDirectory()).get(tileFile(n));
    if (!e) return null;
    const pic = readRadarTxd(await app.gd.fs.raw('models/gta3.img', e.offset, e.size), n);
    return pic && squarePicture(pic);
  });
}
// The mod of the Modloader that replaces a square (the one that wins), or ''
export function tileMod(n) { return app.gd?.entry(tileFile(n))?.mod || ''; }
function modTile(n) {
  const e = app.gd.entry(tileFile(n));
  if (!e?.mod) return Promise.resolve(null);
  return cached(`mod|${n}|${e.img}|${e.size}|${e.time || 0}`, async () => {
    const pic = readRadarTxd(await app.gd.readEntry(tileFile(n)), n);
    return pic && squarePicture(pic);
  });
}
// A picture kept by the project (data URL), as pixels
export function picPixels(id) {
  const p = picOf(id);
  if (!p) return Promise.resolve(null);
  return cached('pic|' + id, () => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      resolve(squarePicture({ width: c.width, height: c.height, rgba: new Uint8Array(d.data.buffer) }));
    };
    img.onerror = () => reject(new Error('picture'));
    img.src = p.url;
  }));
}
// Keeps a picture in the project's store as a PNG (pictures brought in) or WebP (photos): its id
export function keepPicture(pic, kind = 'png') {
  const c = document.createElement('canvas');
  c.width = pic.width; c.height = pic.height;
  const ctx = c.getContext('2d');
  const d = ctx.createImageData(pic.width, pic.height);
  d.data.set(pic.rgba);
  ctx.putImageData(d, 0, 0);
  const url = kind === 'webp' ? c.toDataURL('image/webp', 0.92) : c.toDataURL('image/png');
  const id = putPic(url, pic.width, pic.height);
  picCache.set('pic|' + id, Promise.resolve(pic));
  sizeOf.set('pic|' + id, pic.rgba.length); trimPics('pic|' + id);
  return id;
}

// What a square starts from before the project: { pic, from: 'game' | 'mod', mod } (the picture of the mod when the project draws over it)
export async function originalTile(project, n) {
  const r = radarOf(project), mod = tileMod(n);
  if (r.base === 'mod' && mod) {
    const pic = await modTile(n).catch(() => null);
    if (pic) return { pic, from: 'mod', mod };
  }
  return { pic: await gameTile(n), from: 'game', mod };
}
// The radar mods the game has (what wins in the Modloader): [{ mod, tiles: [n] }]
export function radarMods() {
  const by = new Map();
  for (let n = 0; n < TILES; n++) {
    const m = tileMod(n);
    if (!m) continue;
    if (!by.has(m)) by.set(m, []);
    by.get(m).push(n);
  }
  return [...by].map(([mod, tiles]) => ({ mod, tiles }));
}

// The boxes of the game's models know nothing of the own models (rooms, terrain, pictures made into models): theirs come from their collision
const ownBoxes = new Map();
async function withOwnBoxes(project, boxes) {
  const ids = new Set(project.objects.map(o => o.model).filter(id => !boxes.has(id) && app.gd.models.get(id)?.source === 'samsp-custom'));
  if (!ids.size) return boxes;
  const out = new Map(boxes);
  for (const id of ids) {
    const def = app.gd.models.get(id), key = 'c' + def.id + ':' + (def.dff || '');
    if (!ownBoxes.has(key)) {
      const c = await partsOf(def);
      let b = null;
      if (c) {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        const put = (x, y, z, r = 0) => { const v = [x, y, z]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k] - r); hi[k] = Math.max(hi[k], v[k] + r); } };
        if (c.verts) for (let i = 0; i < c.verts.length; i += 3) put(c.verts[i], c.verts[i + 1], c.verts[i + 2]);
        for (const q of c.boxes || []) { put(q[0], q[1], q[2]); put(q[3], q[4], q[5]); }
        for (const q of c.spheres || []) put(q[0], q[1], q[2], q[3]);
        if (Number.isFinite(lo[0])) b = [...lo, ...hi];
      }
      ownBoxes.set(key, b);
    }
    const b = ownBoxes.get(key);
    if (b) out.set(id, b);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- what the project changes, square by square
// Pose of a thing of the map: position, rotation (THREE.Quaternion) and its model
const objectPose = (o) => ({ x: o.x, y: o.y, z: o.z, q: quatOfItem(o), id: o.model, uid: o.uid });
const instPose = (inst) => ({ x: inst.x, y: inst.y, z: inst.z, q: iplQuaternion(inst, new THREE.Quaternion()), id: inst.id, inst: inst.index });
const _v = new THREE.Vector3();

// The box of a pose on the ground, from the box of its collision (null when the model has none)
function poseBox(boxes, pose) {
  const b = boxes.get(pose.id);
  if (!b) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    _v.set(b[k & 1 ? 3 : 0], b[k & 2 ? 4 : 1], b[k & 4 ? 5 : 2]).applyQuaternion(pose.q);
    x0 = Math.min(x0, _v.x + pose.x); x1 = Math.max(x1, _v.x + pose.x); y0 = Math.min(y0, _v.y + pose.y); y1 = Math.max(y1, _v.y + pose.y);
  }
  return { x0, y0, x1, y1 };
}
const big = (box, min) => box && box.x1 - box.x0 >= min && box.y1 - box.y0 >= min;

// The streets the project made or changed (cars only): [{ ax, ay, bx, by, w }]
let net = null, netOf = null;
async function roadNet() {
  if (net && netOf === app.gd.entries) return net;
  const shared = await loadNet(app.gd);
  netOf = app.gd.entries;
  net = new TrafficNet(shared.files);              // (one of its own: the Traffic window keeps the shared one)
  return net;
}
async function newRoads(project) {
  const tr = project.traffic;
  if (!tr || (!Object.keys(tr.nodes || {}).length && !Object.keys(tr.links || {}).length)) return [];
  const nw = await roadNet().catch(() => null);
  if (!nw) return [];
  nw.setDiff(tr);
  const out = [];
  for (const key of nw.moved) {
    const l = nw.link(key);
    if (!l) continue;
    const a = nw.node(l.a), b = nw.node(l.b);
    if (!a || !b || a.type !== 'car' || b.type !== 'car' || a.off) continue;
    out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, w: Math.max(ROAD_MIN, halfWidth(l) * 2) });
  }
  return out;
}
// The water the project adds (lakes and pieces, new or changed): polygons [[x, y], ...]
function newWater(project) {
  const out = [];
  for (const w of project.waters || []) {
    if (w.visible === false) continue;
    if (w.type === 'lake') {
      if (w.rects) for (const r of w.rects) out.push(rectPts(r));
      else if (w.pts?.length >= 3) out.push(w.pts.map(p => [p[0], p[1]]));
    } else if (!w.gone && w.v?.length >= 3) {
      if (w.v.length === 3) out.push(w.v.map(p => [p.x, p.y]));
      else { const xs = w.v.map(p => p.x), ys = w.v.map(p => p.y); out.push(rectPts([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])); }
    }
  }
  return out;
}
const polyBox = (pts) => ({ x0: Math.min(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), x1: Math.max(...pts.map(p => p[0])), y1: Math.max(...pts.map(p => p[1])) });

// Everything of the project the radar shows, with the squares it touches:
// { built: [pose], gone: [pose], roads: [seg], water: [poly], tiles: Map n -> { built, gone, roads, water } (counts), ready }
export async function radarInputs(project) {
  const min = radarOf(project).min, boxes = await withOwnBoxes(project, await modelBoxes(app.gd).catch(() => new Map()));
  const tiles = new Map();
  const count = (list, key) => { for (const n of list) { if (!tiles.has(n)) tiles.set(n, { built: 0, gone: 0, roads: 0, water: 0 }); tiles.get(n)[key]++; } };
  const built = [], gone = [];
  const rem = radarRemovals(project);
  // a building of the game made an object that still stands where it was, as it was: nothing changes on the radar
  const still = new Set();
  for (const [inst, o] of rem.moved) {
    if (Math.hypot(o.x - inst.x, o.y - inst.y, o.z - inst.z) < 0.5 && quatOfItem(o).angleTo(iplQuaternion(inst, new THREE.Quaternion())) < 0.02) still.add(o.uid).add(inst);
  }
  for (const o of project.objects) {
    if (isMover(o) || o.attach?.to || !exterior(o.interior) || still.has(o.uid)) continue;
    const pose = objectPose(o), box = poseBox(boxes, pose);
    if (!big(box, min)) continue;
    pose.box = box;
    built.push(pose);
    count(tilesOfBox(box.x0, box.y0, box.x1, box.y1), 'built');
  }
  for (const inst of [...rem.buried, ...rem.moved.keys()]) {
    if (inst.isLod || !exterior(inst.interior) || still.has(inst)) continue;
    const pose = instPose(inst), box = poseBox(boxes, pose);
    if (!big(box, min) || (box.x1 - box.x0 > FAR && box.y1 - box.y0 > FAR)) continue;
    pose.box = box;
    gone.push(pose);
    count(tilesOfBox(box.x0, box.y0, box.x1, box.y1), 'gone');
  }
  const roads = await newRoads(project);
  for (const s of roads) count(tilesOfBox(Math.min(s.ax, s.bx) - s.w, Math.min(s.ay, s.by) - s.w, Math.max(s.ax, s.bx) + s.w, Math.max(s.ay, s.by) + s.w), 'roads');
  const water = newWater(project);
  for (const p of water) { const b = polyBox(p); count(tilesOfBox(b.x0, b.y0, b.x1, b.y1), 'water'); }
  return { built, gone, roads, water, tiles };
}

// The squares the mod makes again: the ones changed (when the radar is on) and the ones set apart by hand (a photo, a picture); 'keep' stays
export function tilesToMake(project, inputs) {
  const r = radarOf(project), out = new Set();
  if (r.on && inputs) for (const n of inputs.tiles.keys()) out.add(n);
  for (const [k, tile] of Object.entries(r.tiles)) { if (tile.use === 'keep') out.delete(+k); else out.add(+k); }
  return [...out].sort((a, b) => a - b);
}

// What goes into the picture of one square, as text: when it is the same, the picture made before is used again
function tileSign(project, n, inputs, map = false) {
  const r = radarOf(project), b = tileBox(n), near = (box) => box.x1 >= b.x0 - MARGIN && box.x0 <= b.x1 + MARGIN && box.y1 >= b.y0 - MARGIN && box.y0 <= b.y1 + MARGIN;
  const p3 = (v) => Math.round(v * 100) / 100;
  const parts = [
    ...(map ? [] : [r.min, r.base, tileMod(n), JSON.stringify(r.tiles[n] || null)]),
    inputs.built.filter(p => near(p.box)).map(p => [p.id, p3(p.x), p3(p.y), p3(p.z), p3(p.q.x), p3(p.q.y), p3(p.q.z)].join(',')).join(';'),
    inputs.gone.filter(p => near(p.box)).map(p => p.inst).join(','),
    inputs.roads.filter(s => near({ x0: Math.min(s.ax, s.bx), x1: Math.max(s.ax, s.bx), y0: Math.min(s.ay, s.by), y1: Math.max(s.ay, s.by) })).map(s => [s.ax, s.ay, s.bx, s.by, s.w].map(p3).join(',')).join(';'),
    inputs.water.filter(w => near(polyBox(w))).map(w => w.map(p => p.map(p3).join(',')).join(' ')).join(';'),
  ];
  let h = 0x811c9dc5;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0') + s.length.toString(16);
}
// The sign of the map of a square alone, without how the radar is drawn: a photo remembers it to tell when the map changed after it was taken
export const photoSign = (project, n, inputs) => tileSign(project, n, inputs, true);

// ---------------------------------------------------------------------------------------------- the shapes of a model seen from above
const partsCache = new Map();
async function partsOf(def) {
  const key = def.source === 'samsp-custom' ? 'c' + def.id : String(def.model).toLowerCase();
  let p = partsCache.get(key);
  if (!p) {
    p = modelCol(app.gd, def).then(c => (c ? colParts(c.buffer, c.block) : null)).catch(() => null);
    partsCache.set(key, p);
    if (partsCache.size > 400) partsCache.delete(partsCache.keys().next().value);
  }
  return p;
}

// The ground under a point of the map (the game's collisions, without what the project takes away): the highest surface below zTop
async function groundBelow(x, y, zTop) {
  const g = sharedGround(app.gd, app.streamer);
  if (!g) return null;
  const end = performance.now() + 8000;
  for (;;) {
    const zs = g.surfacesAt(x, y, zTop, zTop - 400);
    if (zs) return zs.length ? Math.max(...zs) : null;
    if (performance.now() > end) return null;
    await sleep(40);
  }
}

// The colors of the land of a terrain (Build > Terrain), near the ones of the pictures of the game
const LAND = { grass: [92, 110, 66], dirt: [128, 108, 80], sand: [190, 172, 126], rock: [124, 118, 108], paved: [168, 164, 154] };
const terrainPiece = (id) => app.project.objects.some(o => o.model === id && o.group?.gen?.type === 'terrain');
// Puts the parts of a model at a pose into the masks: the tops of asphalt into `road`, the rest that stands HIGH m over the ground into `build`
async function stamp(pose, masks) {
  const def = app.gd.models.get(pose.id);
  const c = def && await partsOf(def);
  if (!c) return;
  const q = pose.q, P = (x, y, z) => { _v.set(x, y, z).applyQuaternion(q); return [_v.x + pose.x, _v.y + pose.y, _v.z + pose.z]; };
  const verts = [];
  let zmin = Infinity;
  if (c.verts) for (let i = 0; i < c.verts.length; i += 3) { const p = P(c.verts[i], c.verts[i + 1], c.verts[i + 2]); verts.push(p); zmin = Math.min(zmin, p[2]); }
  const boxes = c.boxes.map(b => { const k = [0, 1, 2, 3, 4, 5, 6, 7].map(i => P(b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2])); for (const p of k) zmin = Math.min(zmin, p[2]); return { k, s: b[6] }; });
  const balls = c.spheres.map(s => { const p = P(s[0], s[1], s[2]); zmin = Math.min(zmin, p[2] - s[3]); return { p, r: s[3] }; });
  if (!Number.isFinite(zmin)) return;
  const ground = (await groundBelow(pose.box ? (pose.box.x0 + pose.box.x1) / 2 : pose.x, pose.box ? (pose.box.y0 + pose.box.y1) / 2 : pose.y, zmin + 1.5)) ?? zmin;
  const top = ground + HIGH;
  const { build, road, land } = masks, soil = land && terrainPiece(pose.id);
  if (c.faces) {
    for (let i = 0; i < c.faces.length; i += 3) {
      const a = verts[c.faces[i]], b = verts[c.faces[i + 1]], d = verts[c.faces[i + 2]];
      if (!a || !b || !d) continue;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const nz = ux * vy - uy * vx, len = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz);
      if (!len) continue;
      const flat = Math.abs(nz) / len >= 0.5, hi = Math.max(a[2], b[2], d[2]);
      const tri = [[a[0], a[1]], [b[0], b[1]], [d[0], d[1]]];
      if (flat && surfaceGroup(c.surf[i / 3]).id === 'road') { if (road && maskTouches(road, ...triBox(tri))) fillPoly(road, tri); }
      else if (soil) {
        // (a terrain made here is land, not a building; what is under the sea is not seen)
        const kind = LAND[surfaceGroup(c.surf[i / 3]).id] ? surfaceGroup(c.surf[i / 3]).id : 'dirt', m = nz > 0 && hi > 0 && land(kind);
        if (m && maskTouches(m, ...triBox(tri))) fillPoly(m, tri);
      } else if (hi > top && build && maskTouches(build, ...triBox(tri))) fillPoly(build, tri);
    }
  }
  if (build) {
    for (const { k } of boxes) {
      if (Math.max(...k.map(p => p[2])) <= top) continue;
      fillPoly(build, hull(k.map(p => [p[0], p[1]])));
    }
    for (const { p, r } of balls) if (p[2] + r > top) fillCircle(build, p[0], p[1], r);
  }
}
const triBox = (t) => [Math.min(t[0][0], t[1][0], t[2][0]), Math.min(t[0][1], t[1][1], t[2][1]), Math.max(t[0][0], t[1][0], t[2][0]), Math.max(t[0][1], t[1][1], t[2][1])];
// The convex hull of points (the box of a collision seen from above)
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// ---------------------------------------------------------------------------------------------- the colors of a square
// Places of the game where each color is: big buildings, car streets and water, by square
let places = null, placesOf = null;
async function gamePlaces() {
  const gd = app.gd;
  if (places && placesOf === gd.instances) return places;
  placesOf = gd.instances;
  places = (async () => {
    const boxes = await modelBoxes(gd).catch(() => new Map());
    const out = Array.from({ length: TILES }, () => ({ building: [], road: [], water: [] }));
    for (const inst of gd.instances) {
      if (inst.isLod || !exterior(inst.interior)) continue;
      const b = boxes.get(inst.id);
      if (!b || (b[3] - b[0]) * (b[4] - b[1]) < 300 || b[5] - b[2] < 6 || b[3] - b[0] > FAR || b[4] - b[1] > FAR) continue;
      // the middle of its box, on the map
      _v.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, 0).applyQuaternion(iplQuaternion(inst, new THREE.Quaternion()));
      const n = tileAt(inst.x + _v.x, inst.y + _v.y);
      if (n >= 0) out[n].building.push([inst.x + _v.x, inst.y + _v.y, inst.index]);
    }
    try {
      const nw = await roadNet();
      for (const node of nw.baseNodes.values()) {
        if (node.type !== 'car') continue;
        const n = tileAt(node.x, node.y);
        if (n >= 0 && out[n].road.length < 600) out[n].road.push([node.x, node.y]);
      }
    } catch { /* no streets: the colors come from the next squares */ }
    try {
      for (const w of parseWater(await gd.fs.text('data/water.dat')).pieces) {
        if (!w.visible) continue;
        const xs = w.v.map(p => p.x), ys = w.v.map(p => p.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        if (x1 - x0 < 20 || y1 - y0 < 20) continue;
        // a few points inside each piece
        for (const fx of [0.25, 0.5, 0.75]) for (const fy of [0.25, 0.5, 0.75]) {
          const x = x0 + (x1 - x0) * fx, y = y0 + (y1 - y0) * fy, n = tileAt(x, y);
          if (n >= 0) out[n].water.push([x, y]);
        }
      }
    } catch { /* no water.dat */ }
    return out;
  })();
  return places;
}

// The colors of the buildings, the streets and the water of a square, read from its picture (at the places where the game has them). A
// square without enough of one takes it from the nearest squares, and from the whole map in the end
const colorCache = new Map();
async function tileColors(project, n, pic, key) {
  const k = key + '|' + n;
  if (colorCache.has(k)) return colorCache.get(k);
  const pl = await gamePlaces(), hidden = app.streamer?.hidden || new Set();
  const read = async (m, kind, src) => {
    const samples = [];
    for (const [x, y, idx] of pl[m][kind]) {
      if (idx !== undefined && hidden.has(idx)) continue;
      const c = pixelAt(src, m, x, y);
      if (c) samples.push(...c);
    }
    return samples;
  };
  const out = {};
  for (const kind of ['road', 'building', 'water']) {
    const avoid = kind === 'road' ? [] : kind === 'building' ? [out.road] : [out.road, out.building];
    let samples = await read(n, kind, pic);
    // the next squares, ring by ring, with their own pictures
    for (let ring = 1; samples.length < 12 && ring < GRID; ring++) {
      const c = n % GRID, r = Math.floor(n / GRID);
      for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= GRID || cc >= GRID || !pl[rr * GRID + cc][kind].length) continue;
        const other = (await originalTile(project, rr * GRID + cc).catch(() => null))?.pic;
        if (other) samples.push(...await read(rr * GRID + cc, kind, other));
      }
    }
    out[kind] = commonColor(samples, avoid) || (kind === 'road' ? [0, 0, 0] : kind === 'building' ? [255, 255, 255] : [90, 110, 140]);
  }
  colorCache.set(k, out);
  if (colorCache.size > 300) colorCache.delete(colorCache.keys().next().value);
  return out;
}

// ---------------------------------------------------------------------------------------------- one square
// The picture of a square for the mod: { pic, before, from, mod, kind: 'auto' | 'photo' | 'image' | 'keep', same (nothing to see changed),
// counts, colors, sign }. A picture made before with the same sign is used again
const made = new Map();          // n -> { sign, result }
const MADE_BYTES = 48 * 1024 * 1024;
// The last ones stay, up to so many bytes (a radar of 1024 pixels a square would take more than a gigabyte)
function keepMade(n, one) {
  made.delete(n); made.set(n, one);
  const size = (r) => (r.pic?.rgba.length || 0) + (r.before && r.before !== r.pic ? r.before.rgba.length : 0);
  let bytes = 0;
  for (const m of made.values()) bytes += size(m.result);
  for (const [k, m] of made) { if (bytes <= MADE_BYTES || k === n) break; bytes -= size(m.result); made.delete(k); }
}
export async function makeTile(project, n, inputs) {
  const r = radarOf(project), set = r.tiles[n], sign = tileSign(project, n, inputs);
  const was = made.get(n);
  if (was && was.sign === sign && was.project === project) return was.result;
  const orig = await originalTile(project, n);
  const counts = inputs.tiles.get(n) || { built: 0, gone: 0, roads: 0, water: 0 };
  const result = { before: orig.pic, from: orig.from, mod: orig.mod, counts, sign, kind: set?.use || 'auto', pic: orig.pic, same: true };
  if (set?.use === 'keep' || !orig.pic && !set?.pic) { result.kind = set?.use || 'auto'; }
  else if (set?.use === 'photo') {
    const p = await picPixels(set.pic).catch(() => null);
    if (p) { result.pic = p; result.same = false; }
  } else {
    let base = orig.pic, key = orig.from === 'mod' ? 'mod:' + orig.mod : 'game';
    if (set?.use === 'image') {
      const p = await picPixels(set.pic).catch(() => null);
      if (p) { base = p; key = 'pic:' + set.pic; result.same = false; }
      if (!set.over) { result.pic = base; keepMade(n, { sign, result, project }); return result; }
    }
    if (inputs.tiles.has(n) && base) {
      result.colors = await tileColors(project, n, base, key);
      result.pic = await drawGameStyle(project, n, base, inputs, result.colors);
      result.same = result.same && samePicture(result.pic, base);
    } else result.pic = base;
  }
  keepMade(n, { sign, result, project });
  return result;
}

// The changes of the project in one square over its picture, in the style of the game
async function drawGameStyle(project, n, base, inputs, colors) {
  const r = radarOf(project), N = base.width;
  const erase = makeMask(n), build = makeMask(n), road = makeMask(n), streets = makeMask(n), water = makeMask(n), lands = new Map();
  const b = tileBox(n), touches = (box) => box.x1 >= b.x0 - MARGIN && box.x0 <= b.x1 + MARGIN && box.y1 >= b.y0 - MARGIN && box.y0 <= b.y1 + MARGIN;
  for (const pose of inputs.gone) if (touches(pose.box)) await stamp(pose, { build: erase, road: erase });
  for (const pose of inputs.built) if (touches(pose.box)) await stamp(pose, { build, road, land: (kind) => { if (!lands.has(kind)) lands.set(kind, makeMask(n)); return lands.get(kind); } });
  for (const s of inputs.roads) strokeSeg(streets, s.ax, s.ay, s.bx, s.by, s.w);
  for (const w of inputs.water) if (touches(polyBox(w))) fillPoly(water, w);
  cleanShapes(build, r.min, { holes: HOLES });
  cleanShapes(erase, r.min, { holes: HOLES });
  openMask(road, 1);
  dropSmall(road, r.min * r.min);
  for (let i = 0; i < road.data.length; i++) road.data[i] |= streets.data[i];
  dropSmall(water, r.min * r.min);
  const cov = { erase: layerOf(erase, N), water: layerOf(water, N), road: layerOf(road, N), build: layerOf(build, N) };
  for (const [kind, m] of lands) if (kind !== 'road') cov['land ' + kind] = layerOf(m, N);
  const layers = [];
  if (cov.erase) {
    const busy = new Float32Array(N * N);
    for (const c of [cov.water, cov.road, cov.build]) if (c) for (let i = 0; i < busy.length; i++) busy[i] = Math.max(busy[i], c[i]);
    const ground = groundUnder(base, cov.erase, busy, [colors.building, colors.road]);
    eraseRim(base, cov.erase, busy, ground, colors.building);
    layers.push({ cov: cov.erase, color: ground });
  }
  for (const kind of lands.keys()) if (cov['land ' + kind]) layers.push({ cov: cov['land ' + kind], color: LAND[kind] });
  if (cov.water) layers.push({ cov: cov.water, color: colors.water });
  if (cov.road) layers.push({ cov: cov.road, color: colors.road });
  if (cov.build) layers.push({ cov: cov.build, color: colors.building });
  return layers.length ? compose(base, layers) : base;
}

// ---------------------------------------------------------------------------------------------- all of it
let lastInputs = null, lastFor = null, lastVersion = -1, inputsRun = null;
// The inputs of the project, made again only when the project changed
export function currentInputs(project = app.project) {
  const version = project.version + '|' + (app.gd?.instances?.length || 0) + '|' + (app.gd?.entries?.size || 0);
  if (lastInputs && lastFor === project && lastVersion === version) return Promise.resolve(lastInputs);
  if (inputsRun && inputsRun.project === project && inputsRun.version === version) return inputsRun.promise;
  const promise = radarInputs(project).then((v) => { lastInputs = v; lastFor = project; lastVersion = version; return v; });
  inputsRun = { project, version, promise };
  promise.finally(() => { if (inputsRun?.promise === promise) inputsRun = null; });
  return promise;
}
// What was found the last time (for the checks of the diagnosis, which do not wait): null when nothing yet
export function inputsNow(project = app.project) {
  if (!project || project.mode !== 'sp') return null;
  const version = project.version + '|' + (app.gd?.instances?.length || 0) + '|' + (app.gd?.entries?.size || 0);
  if (lastFor !== project || lastVersion !== version) currentInputs(project).then(() => app.emit?.('radar', 'inputs')).catch(() => {});
  return lastFor === project ? lastInputs : null;
}

// The TXD files of the squares made again, for the mod: Map 'radarNN.txd' -> bytes. say(text): progress
export async function radarFiles(project, say = () => {}) {
  const out = new Map(), info = { tiles: [], same: 0 };
  if (project.mode !== 'sp') return { files: out, info };
  const inputs = await currentInputs(project);
  const list = tilesToMake(project, inputs);
  let k = 0;
  for (const n of list) {
    say(t('Radar: quadrado {0} de {1}', ++k, list.length));
    const res = await makeTile(project, n, inputs);
    if (res.kind === 'keep' || !res.pic || res.same) { if (res.same) info.same++; continue; }
    out.set(tileFile(n), writeRadarTxd(n, res.pic));
    info.tiles.push(n);
  }
  return { files: out, info };
}

// The squares the mod will make again, as they are now (for the map of Go to): Map n -> canvas. Made in the background, a few at a time
const canvases = new Map();      // n -> { sign, canvas }
const MAP_SIDE = 128;            // pixels of a square there at most
let mapRun = null;
export function radarCanvases(project = app.project) {
  if (!radarOn(project) && !Object.keys(radarOf(project).tiles).length) return new Map();
  const out = new Map();
  const inputs = inputsNow(project);
  if (!inputs) return out;
  let missing = false;
  for (const n of tilesToMake(project, inputs)) {
    const c = canvases.get(n), sign = tileSign(project, n, inputs);
    if (c && c.sign === sign) { if (c.canvas) out.set(n, c.canvas); } else missing = true;
  }
  if (missing && !mapRun) {
    mapRun = (async () => {
      for (const n of tilesToMake(project, inputs)) {
        const sign = tileSign(project, n, inputs);
        if (canvases.get(n)?.sign === sign) continue;
        const res = await makeTile(project, n, inputs).catch(() => null);
        canvases.set(n, { sign, canvas: res && !res.same && res.kind !== 'keep' && res.pic ? toCanvas(res.pic, MAP_SIDE) : null });
        app.emit?.('radar');
      }
    })().finally(() => { mapRun = null; });
  }
  return out;
}
// most: a bigger one is made smaller
export function toCanvas(pic, most = Infinity) {
  if (pic.width > most) { const h = Math.max(1, Math.round(pic.height * most / pic.width)); pic = { width: most, height: h, rgba: resample(pic.rgba, pic.width, pic.height, most, h) }; }
  const c = document.createElement('canvas');
  c.width = pic.width; c.height = pic.height;
  const ctx = c.getContext('2d'), d = ctx.createImageData(pic.width, pic.height);
  d.data.set(pic.rgba);
  ctx.putImageData(d, 0, 0);
  return c;
}

// A text of what changed in a square
export function changesText(c) {
  if (!c) return '';
  const parts = [];
  if (c.built) parts.push(t('construções novas ou movidas: {0}', c.built));
  if (c.gone) parts.push(t('construções apagadas ou movidas: {0}', c.gone));
  if (c.roads) parts.push(t('trechos de rua: {0}', c.roads));
  if (c.water) parts.push(t('partes de água: {0}', c.water));
  return parts.join(' · ');
}
export { tileName, tileFile, GAME_SIZE, SPAN };
