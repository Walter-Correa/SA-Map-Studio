// SPDX-License-Identifier: MPL-2.0
// Land of its own for the AI (Build > Terrain), and what the editor does with what is on the map already: aligning, spreading, find and replace, sets,
// own models and the lists of the project. The making is the one of the panels: what comes out opens and changes there. What needs files (the models of a terrain)
// is only in memory until the user accepts the proposal (ai/held.js), so a refused one leaves nothing behind.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { newGroupId } from '../editor/project.js';
import { asJson } from './fields.js';
import * as T from '../editor/terrain.js';
import { chunkGrid } from '../editor/terrainBuild.js';
import { pathCurve } from '../editor/builder.js';
import { freeName, nameTaken } from '../editor/builtNames.js';
import { SHADE_DEFAULT } from '../formats/shade.js';
import { anchorOf, frameAt, GROUND_LOOK, groundUnder, nextName, START_LAYERS, terrainError, terrainItems } from '../ui/terrainBuilder.js';
import { MODEL_ROOM, newModels } from '../ui/singleplayer.js';
import { AiError, rest } from './link.js';
import { ACTIONS } from './actions.js';
import { checkArgs, COMMANDS, loadModels, whereOf } from './commands.js';
import { mustBeFree, seen } from './draft.js';
import { pixelsOf, userFiles } from './files.js';
import { hold, holding, shadeAsked } from './held.js';
import { SHADE_ABOUT } from './list.js';
import { Land } from './land.js';
import { num } from './query.js';
import { paint, profile, SHAPES, sharesOf, slopes, steepest } from './sculpt.js';
import { texturesReady } from './things.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const sp = () => app.project?.mode === 'sp';

// ---------------------------------------------------------------------------------------------- terrains
const GROUNDS = { grass: 10, dry_grass: 13, sand: 33, dirt: 26, rock: 35, gravel: 6, asphalt: 1, concrete: 4 };
const groundName = (l) => Object.keys(GROUNDS).find(k => GROUNDS[k] === l.surface) || 'ground';
const layerText = (l) => `${groundName(l)} (${l.txd}/${l.texture})`;
// The terrains of a project: the pieces that keep the grid
export const terrainsOf = (p) => p.objects.filter(o => o.group?.gen?.type === 'terrain' && o.group.gen.params?.terrain);
function terrainNamed(p, v, what) {
  const o = p.find(v), all = terrainsOf(p), an = o ? anchorOf(p, o.group?.id) : all.find(k => k.group.name === v) || all.find(k => k.group.name.toLowerCase() === String(v).trim().toLowerCase());
  if (!an) throw new AiError(`${what}: there is no terrain ${JSON.stringify(v)}. ${all.length ? 'There are: ' + all.map(k => JSON.stringify(k.group.name)).join(', ') : 'The project has none'}.`);
  return an;
}

// A layer the AI names: a kind of ground, "txd/name", or { ground, texture }
async function layerOf(v, job, what) {
  const o = v && typeof v === 'object' ? v : { [String(v).includes('/') ? 'texture' : 'ground']: v }, surface = o.ground === undefined ? GROUNDS.grass : GROUNDS[String(o.ground).trim().toLowerCase().replace(/[ -]/g, '_')];
  if (!surface) throw new AiError(`${what}: ${JSON.stringify(o.ground)} is not a kind of ground. They are ${Object.keys(GROUNDS).join(', ')}.`);
  if (!o.texture) return { ...GROUND_LOOK.get(surface), surface };
  const [txd, name] = String(o.texture).split('/'), tex = (await texturesReady(job)).find(txd, name);
  if (!tex) throw new AiError(`${what}: there is no texture ${JSON.stringify(o.texture)}. Take one from find_textures, as "txd/name".`);
  return { model: tex.model, txd: tex.txd, texture: tex.name, surface };
}

const PLACE = { at: ['xy', ''], r: ['number', ''], area: ['area', ''] };
const SHAPE = {
  hill: { at: ['xy!', 'its middle'], r: ['number!', 'the radius of its foot'], h: ['number!', 'meters up'], top: ['number', ''], rough: ['number', ''], seed: ['whole', ''] },
  ridge: { points: ['points!', 'its line'], w: ['number!', 'how wide its foot is'], h: ['number!', 'meters up, or down'], top: ['number', ''], smooth: ['yes', ''] },
  path: { points: ['points', 'its line'], around: ['xy', ''], r: ['any', ''], turns: ['number', ''], start: ['number', ''], w: ['number', ''], h: ['any', ''], edge: ['number', ''], with: ['any', ''], smooth: ['yes', ''] },
  flat: { ...PLACE, h: ['number', ''], edge: ['number', ''] },
  raise: { ...PLACE, h: ['number!', 'meters up, or down'], edge: ['number', ''] },
  rough: { ...PLACE, h: ['number!', 'how high the bumps are'], scale: ['number', ''], edge: ['number', ''], seed: ['whole', ''] },
  smooth: { ...PLACE, times: ['whole', ''], edge: ['number', ''] },
  island: { h: ['number!', 'the land over the water'], beach: ['number', ''], deep: ['number', ''], water: ['number', ''], rough: ['number', ''], area: ['area', ''], seed: ['whole', ''] },
  heights: { rows: ['any', 'the rows of heights'], file: ['text', 'a picture'], black: ['number', ''], white: ['number', ''] },
  paint: { with: ['any!', 'the texture'], ...PLACE, points: ['points', ''], w: ['number', ''], above: ['number', ''], below: ['number', ''], steeper: ['number', ''], soft: ['number', ''], share: ['number', ''], smooth: ['yes', ''] },
};
const HOW = [
  '  shape: a list, done in this order. Places are on the map, [x, y], and heights in meters over the base of the terrain. Each one is { "do": ... }:',
  '    hill: at, r (radius of its foot), h; h below 0 digs a hollow; top: radius that is flat on it; rough: 0 to 1, broken as a rock; seed',
  '    ridge: points, w (width of its foot), h: raised along a line; with h below 0, a valley or the bed of a river; top: half of the width that is flat',
  '    path: points, w (4 m), with ("dirt"): a way to walk or drive on, level from side to side, painted. h [from, to] gives its heights; without it, it follows the land, evened out. Instead of points, a way up around a hill: around [x, y], r [from, to] (40 to 5), turns (1.5), start (degrees, 270 south)',
  '    flat: at and r, or area; h (the mean of the land there); edge (6 m to end): a plateau, a place for a building. raise: the same, h up or down. rough: h, scale (20 m): bumps. smooth: times (4). Without a place, these are for all of the terrain',
  '    island: h (land over the water), beach (12 m of shore), deep (6 m under the water at the border), rough (0.4), water (its z on the map, 0): the whole terrain becomes an island; first of the list, then the hills',
  '    heights: rows [[...], ...]: a grid of heights over the whole terrain, the first row is the north. Or file, a picture of the user in shades of gray over all of it, with the height of its black (0) and of its white (40)',
  '    paint: with ("sand", or a number of the list of textures), at and r, area, or points and w; only above or below a height, or where it is steeper than some degrees; soft (1.5 m), share (1)',
  '  Example, a hill of 20 m with a way up: { "at": [x, y], "size": [110, 110], "shape": [{ "do": "hill", "at": [x, y], "r": 48, "h": 20, "top": 6 }, { "do": "paint", "with": "rock", "steeper": 32 }, { "do": "path", "around": [x, y], "r": [50, 4], "turns": 1.5, "w": 4 }] }',
].join('\n');

// A line of points of the map, smoothed as a curve when it has corners
function lineOf(pts, local, smooth) {
  const l = pts.map(q => local(q));
  if (l.length < 3 || smooth === false) return l;
  const c = pathCurve(l.map(q => new THREE.Vector3(q[0], q[1], 0))), n = Math.max(8, Math.min(600, Math.round(c.getLength() / 2)));
  return c.getSpacedPoints(n).map(v => [v.x, v.y]);
}

// The layers of a terrain and what is painted: a texture that is not there takes the place of one that shows nowhere
class Layers {
  constructor(ter, job, fixed) { this.t = ter; this.job = job; this.used = new Set(fixed ? ter.layers.map((_, i) => i) : [0]); this.fixed = fixed; }
  async get(v, what) {
    const n = typeof v === 'number' ? v : /^\d$/.test(String(v)) ? +v : null, ls = this.t.layers;
    if (n !== null) { if (!(n >= 1 && n <= ls.length)) throw new AiError(`${what}: the terrain has the textures 1 to ${ls.length}.`); this.used.add(n - 1); return n - 1; }
    const l = await layerOf(v, this.job, what), named = typeof v !== 'object' && !String(v).includes('/');
    let i = ls.findIndex(k => (named ? k.surface === l.surface : k.txd.toLowerCase() === l.txd.toLowerCase() && k.texture.toLowerCase() === l.texture.toLowerCase()));
    if (i < 0) {
      if (ls.length < T.LAYERS) i = ls.push(l) - 1;
      else {
        const s = sharesOf(this.t);
        i = ls.findIndex((_, k) => k > 0 && !this.used.has(k) && s[k] < 0.02);
        if (i < 0) throw new AiError(`${what}: a terrain has up to ${T.LAYERS} textures, and these are all in use: ${ls.map(layerText).join(', ')}.`);
        ls[i] = l;
      }
    }
    this.used.add(i);
    return i;
  }
}

// Does what the list `shape` asks for on the grid. local: a place of the map in the terrain's own space; base: the z of the terrain. Gives what to tell
async function sculpt(ter, list, { local, base, layers, job }) {
  const said = [], [w, l] = T.sizeOf(ter), out = (q) => Math.abs(q[0]) > w / 2 + 1 || Math.abs(q[1]) > l / 2 + 1;
  for (const [n, raw] of list.entries()) {
    await rest(job);
    const kind = String(raw.do || '').trim().toLowerCase(), what = `terrain, shape ${n + 1}${SHAPE[kind] ? ` (${kind})` : ''}`;
    if (!SHAPE[kind]) throw new AiError(`${what}: "do" must be one of ${Object.keys(SHAPE).join(', ')}.`);
    const { do: _, ...o } = raw;
    checkArgs(what, SHAPE[kind], o);
    for (const k of ['r', 'w', 'top', 'edge', 'beach', 'scale', 'deep', 'soft']) if (typeof o[k] === 'number' && !(o[k] >= 0 && o[k] <= 4000)) throw new AiError(`${what}: ${k} must be from 0 to 4000 m.`);
    for (const k of ['rough', 'share']) if (o[k] !== undefined && kind !== 'rough' && !(o[k] >= 0 && o[k] <= 1)) throw new AiError(`${what}: ${k} goes from 0 to 1.`);
    if (typeof o.h === 'number' && Math.abs(o.h) > 500) throw new AiError(`${what}: h goes up to 500 m.`);
    if (o.at && kind !== 'hill' && o.r === undefined && !o.area) throw new AiError(`${what}: at needs r, the radius in meters.`);
    const q = { ...o };
    if (o.at) { q.at = local(o.at); if (out(q.at)) throw new AiError(`${what}: at ${o.at.slice(0, 2).join(', ')} is outside of the terrain, which goes ${num(w / 2)} m to each side in x and ${num(l / 2)} m in y from its middle.`); }
    if (o.area) q.area = o.area.map(local);
    if (kind === 'path' && o.around) {
      const [r0, r1] = Array.isArray(o.r) ? o.r : [o.r ?? Math.min(w, l) * 0.4, 5], turns = o.turns ?? 1.5, start = (o.start ?? 270) * D2R, c = o.around, k = Math.max(8, Math.ceil(Math.abs(turns) * 24));
      if (!(r0 > 0 && r1 >= 0 && Math.abs(turns) <= 20)) throw new AiError(`${what}: r must be [from, to] in meters, and turns up to 20.`);
      o.points = Array.from({ length: k + 1 }, (_, i) => { const f = i / k, r = r0 + (r1 - r0) * f, a = start + turns * 2 * Math.PI * f; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; });
    }
    if (['ridge', 'path'].includes(kind) && !o.points) throw new AiError(`${what}: say points, its line${kind === 'path' ? ', or around' : ''}.`);
    if (o.points) { q.line = lineOf(o.points, local, o.smooth); if (q.line.every(out)) throw new AiError(`${what}: its line is outside of the terrain.`); }
    if (kind === 'path') {
      q.w = o.w ?? 4;
      if (o.h !== undefined && !(Array.isArray(o.h) && o.h.length === 2 && o.h.every(Number.isFinite))) throw new AiError(`${what}: h is [from, to], the heights of its two ends.`);
      const line = SHAPES.path(ter, q), steep = steepest(line);
      paint(ter, await layers.get(o.with ?? 'dirt', what), { line, w: q.w, soft: 0.8 });
      said.push(`the path goes from ${num(line[0][2] + base)} to ${num(line.at(-1)[2] + base)} (z), ${Math.round(line.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0))} m long, ${Math.round(steep)} degrees at its steepest${steep > 40 ? ': too steep for a car, and near the limit of a person (45): make it longer' : ''}`);
      continue;
    }
    if (kind === 'paint') {
      if (o.points && o.w === undefined) q.w = 4;
      paint(ter, await layers.get(o.with, what), q);
      continue;
    }
    if (kind === 'island') {
      Object.assign(q, { beach: Math.max(1, o.beach ?? 12), deep: o.deep ?? 6, water: (o.water ?? 0) - base });
      if (Math.min(w, l) / 2 < q.beach + 6) throw new AiError(`${what}: the terrain is too small for a beach of ${q.beach} m.`);
      SHAPES.island(ter, q);
      paint(ter, await layers.get('sand', what), { below: q.water + Math.min(q.h * 0.55, 2.5), soft: 1 });
      continue;
    }
    if (kind === 'heights' && o.file !== undefined) {
      if (![o.black ?? 0, o.white ?? 40].every(v => Math.abs(v) <= 500)) throw new AiError(`${what}: black and white go up to 500 m.`);
      const [f] = await userFiles(what, [{ path: o.file, kind: 'picture' }], job), pic = await pixelsOf(f, 2048).catch(() => null);
      if (!pic) throw new AiError(`${what}: this picture could not be read.`);
      T.heightsFromPicture(ter, pic.data, pic.width, pic.height, o.black ?? 0, o.white ?? 40);
      continue;
    }
    if (kind === 'heights' && !(Array.isArray(o.rows) && o.rows.length >= 2 && o.rows.length <= 400 && o.rows.every(r => Array.isArray(r) && r.length === o.rows[0].length && r.length >= 2 && r.length <= 400 && r.every(v => Number.isFinite(v) && Math.abs(v) <= 500)))) throw new AiError(`${what}: rows is a list of 2 to 400 rows, all with the same 2 to 400 heights, up to 500 m.`);
    if (kind === 'smooth' && o.times !== undefined && !(o.times >= 1 && o.times <= 200)) throw new AiError(`${what}: times goes from 1 to 200.`);
    SHAPES[kind](ter, q);
  }
  for (let i = 0; i < ter.heights.length; i++) ter.heights[i] = Math.max(-600, Math.min(600, ter.heights[i]));
  return said;
}

// The ground of the map under all of a terrain (its heights there over the base), read at a coarser grid when it is big. It is followed from the middle to the
// border, point by point, so that it goes under a bridge and not up to it, and never up a wall to a roof
async function groundBelow(ter, frame, land, job) {
  const [w, l] = T.sizeOf(ter), step = T.CELLS.find(c => c >= ter.cell && (w / c + 1) * (l / c + 1) <= 30000) || 8, g = step === ter.cell ? ter : T.newTerrain(w, l, step, []);
  const W = g.nx + 1, got = new Float32Array(T.pointCount(g)).fill(NaN), cs = Math.cos(frame.yaw), sn = Math.sin(frame.yaw), first = Math.floor(g.ny / 2) * W + Math.floor(g.nx / 2);
  const queue = new Int32Array(got.length), from = new Float32Array(got.length), seen = new Uint8Array(got.length);
  let n = 1;
  queue[0] = first; seen[first] = 1;
  for (let q = 0; q < n; q++) {
    if (q % 200 === 0) await rest(job);
    const k = queue[q], i = k % W, j = (k - i) / W, x = T.px(g, i), y = T.py(g, j), near = frame.z + from[k];
    let best = null;
    for (const s of land.surfaces(frame.x + x * cs - y * sn, frame.y + x * sn + y * cs)) if (s.land && !s.tree && (best === null || Math.abs(s.z - near) < Math.abs(best - near))) best = s.z;
    got[k] = best === null ? from[k] : best - frame.z;
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { const m = b * W + a; if (a >= 0 && b >= 0 && a <= g.nx && b <= g.ny && !seen[m]) { seen[m] = 1; from[m] = got[k]; queue[n++] = m; } }
  }
  if (g === ter) return got;
  const out = new Float32Array(T.pointCount(ter)), V = ter.nx + 1, [gw, gl] = T.sizeOf(g);
  for (let j = 0; j <= ter.ny; j++) for (let i = 0; i <= ter.nx; i++) out[j * V + i] = T.heightAt(g, Math.max(-gw / 2, Math.min(gw / 2, T.px(ter, i))), Math.max(-gl / 2, Math.min(gl / 2, T.py(ter, j))), got);
  return out;
}

const OVER = 0.12;                                // m the land goes over the ground of the game, so that the two do not flicker
COMMANDS.terrain = {
  about: 'makes land of its own, or changes one: hills, mountains, valleys, plateaus, islands, paths, with textures. For land, never use objects of rocks or ramps',
  args: {
    at: ['xy', 'a new one: its middle; with z, its base is there. Without it: the marked place, or where the user looks'],
    size: ['any', 'a new one needs it: [width, length] in meters, 4 to 4000. Leave room for what is on it to go down to the ground'],
    shape: ['list', 'what the land is like, in order; see below'],
    terrain: ['text', 'to change one: its name, or the id of a piece. The same arguments then change it, and shape is done over how it is'],
    name: ['text', 'its name, in the language of the user'], rz: ['number', 'its turn in degrees (0)'],
    base: ['ground|flat', 'ground: it lies on the ground of the game and only the shapes rise from it (on land). flat: level at its base (over water, and with z)'],
    cell: ['number', 'the size of the squares: 1, 2, 4 or 8 m (1; bigger for a big land). Smaller has more detail and more models'],
    textures: ['any', `up to 4, the first one covers all: names of ground (${Object.keys(GROUNDS).join(', ')}), "txd/name" from find_textures, or { "ground": "rock", "texture": "txd/name" } (grass, sand, dirt, rock). The ground gives the sound of the steps, the dust and, in Singleplayer, the grass of the game`],
    fit: ['yes', 'the border joins the ground of the game (true on land)'], band: ['number', 'how wide that join is, 1 to 100 m (8)'], tile: ['number', 'the size of a texture on the ground, 1 to 64 m (8)'],
    shade: ['any', `the light and the shadows painted on it: ${SHADE_ABOUT} (true)`], far: ['yes', 'Singleplayer: a simple version of each piece, seen from far away (true)'],
  },
  more: async () => HOW,
  run: (c, a) => holding(() => makeTerrain(c, a)),
};

async function makeTerrain(c, a) {
  const { p, job } = c, was = a.terrain !== undefined ? terrainNamed(p, a.terrain, 'terrain') : null, say = [];
  let ter, frame, layers, natural = null;
  const size = a.size === undefined ? null : [].concat(a.size).map(Number);
  if (size && !(size.length >= 1 && size.length <= 2 && size.every(v => v >= 4 && v <= T.MAX_SIDE))) throw new AiError(`terrain: size is [width, length], 4 to ${T.MAX_SIDE} m each.`);
  if (size?.length === 1) size.push(size[0]);
  if (a.cell !== undefined && !T.CELLS.includes(a.cell)) throw new AiError('terrain: cell is 1, 2, 4 or 8.');
  const tooBig = (w, l) => { const c1 = T.CELLS.find(k => (w / k + 1) * (l / k + 1) <= T.MAX_POINTS); return new AiError(`terrain: too many points with squares of that size. Use cell ${c1 || 8}${c1 ? ' or more' : ' and a smaller size'}.`); };
  const wanted = a.textures === undefined ? null : [].concat(typeof a.textures === 'string' && a.textures.trim().startsWith('[') ? asJson(a.textures, 'terrain, textures') : a.textures);
  if (wanted && !(wanted.length >= 1 && wanted.length <= T.LAYERS)) throw new AiError(`terrain: textures is a list of 1 to ${T.LAYERS}.`);
  const named = wanted && await Promise.all(wanted.map(v => layerOf(v, job, 'terrain, textures')));
  if (was) {
    ter = await T.unpackTerrain(was.group.gen.params.terrain);
    if (!ter) throw new AiError(`terrain: ${JSON.stringify(was.group.name)} has no grid any more, only its pieces: it cannot be shaped.`);
    frame = frameAt(was);
    if (a.cell && a.cell !== ter.cell) { const g = T.recellTerrain(ter, a.cell); if (!g) throw tooBig(...T.sizeOf(ter)); Object.assign(ter, g); }
    if (size) {
      const dx = Math.max(2, Math.round(size[0] / ter.cell)) - ter.nx, dy = Math.max(2, Math.round(size[1] / ter.cell)) - ter.ny;
      const g = T.resizeTerrain(ter, { l: Math.floor(dx / 2), r: Math.ceil(dx / 2), b: Math.floor(dy / 2), u: Math.ceil(dy / 2) });
      if (!g) throw tooBig(...size);
      Object.assign(ter, g.grid);
      frame.x += g.shift[0] * Math.cos(frame.yaw) - g.shift[1] * Math.sin(frame.yaw); frame.y += g.shift[0] * Math.sin(frame.yaw) + g.shift[1] * Math.cos(frame.yaw);
    }
    if (a.at) { frame.x = a.at[0]; frame.y = a.at[1]; if (a.at.length > 2) frame.z = a.at[2]; }
    if (a.rz !== undefined) frame.yaw = a.rz * D2R;
    if (named) {
      if (named.length < ter.layers.length) for (let i = ter.layers.length - 1; i >= named.length; i--) T.dropLayer(ter, i);
      ter.layers = named;
    }
    layers = new Layers(ter, job, !!named);
    if (a.base) throw new AiError('terrain: base is only for a new one. To level this one, use shape with flat.');
  } else {
    if (!size) throw new AiError('terrain: a new one needs size, [width, length] in meters (or terrain, the name of one to change).');
    const at = whereOf(a, 'terrain'), cell = a.cell || T.CELLS.find(k => (size[0] / k + 1) * (size[1] / k + 1) <= 260000) || 8;
    ter = T.newTerrain(size[0], size[1], cell, named || START_LAYERS.map(l => ({ ...l })));
    if (!ter) throw tooBig(...size);
    const [w, l] = T.sizeOf(ter), yaw = (a.rz || 0) * D2R, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([u, v]) => [at.x + (u * w * Math.cos(yaw) - v * l * Math.sin(yaw)) / 2, at.y + (u * w * Math.sin(yaw) + v * l * Math.cos(yaw)) / 2]);
    await c.land.load(corners, Math.hypot(w, l) / 2 + 20, job);
    // (it lies on the ground of the game, whatever terrains the project has there)
    const lands = c.p.objects.filter(o => o.group?.gen?.type === 'terrain'), mine = new Set(lands.map(o => o.uid)), over = c.land.at(at.x, at.y, null)?.item;
    if (over && mine.has(over.uid)) c.note(`the terrain ${JSON.stringify(over.group.name)} is there already: to change it, say it in terrain`);
    const spots = corners.map(q => c.land.at(q[0], q[1], null, mine)), mid = spots[4], wet = !mid || mid.kind === 'water' || mid.water !== undefined, given = a.at?.length > 2 && a.at[2];
    if (!mid && a.at?.length !== 3) throw new AiError('terrain: there is no ground and no water there. Say its height, with at [x, y, z].');
    // (over the water it is a bit higher than it, but for an island, which goes under it)
    const sea = wet && mid ? mid.water ?? mid.z : 0, isle = a.shape?.some(s => s.do === 'island');
    frame = { x: at.x, y: at.y, z: given !== undefined && given !== false ? given : wet ? sea + (isle ? 0 : 0.5) : mid.z, yaw };
    const lies = (a.base || (wet || a.at?.length === 3 ? 'flat' : 'ground')) === 'ground';
    ter.fit = a.fit ?? lies;
    ter.shade = { ...SHADE_DEFAULT, night: sp() };
    if (lies) {
      const g = natural = await groundBelow(ter, frame, c.land, job);
      for (let i = 0; i < g.length; i++) ter.heights[i] = g[i] + OVER;
    }
    layers = new Layers(ter, job, !!named);
  }
  if (a.fit !== undefined) ter.fit = a.fit;
  for (const [k, lo, hi, to] of [['band', 1, 100, 'band'], ['tile', 1, 64, 'tile']]) if (a[k] !== undefined) { if (!(a[k] >= lo && a[k] <= hi)) throw new AiError(`terrain: ${k} goes from ${lo} to ${hi} m.`); ter[to] = a[k]; }
  if (a.far !== undefined) ter.lod = a.far;
  if (a.shade !== undefined) ter.shade = shadeAsked(a.shade, 'terrain', ter.shade);
  // (the pieces meet with no seam when the terrain is on whole sixteenths of a meter)
  const fix = (v) => Math.round(v * 16) / 16;
  frame = { x: fix(frame.x), y: fix(frame.y), z: was && !a.at ? frame.z : fix(frame.z), yaw: frame.yaw };
  const cs = Math.cos(frame.yaw), sn = Math.sin(frame.yaw), local = (q) => { const x = q[0] - frame.x, y = q[1] - frame.y; return [x * cs + y * sn, y * cs - x * sn]; };
  if (a.shape) say.push(...await sculpt(ter, a.shape, { local, base: frame.z, layers, job }));
  // (the ground of the game is not dug: what goes under it is there, and nobody sees it)
  const under = natural ? natural.reduce((n, z, i) => n + (ter.heights[i] < z - 0.15), 0) / natural.length : 0;
  if (under > 0.02) say.push(`${Math.max(1, Math.round(under * 100))}% of it is under the ground of the game, which cannot be dug: that part is not seen. For a hole or a lake, raise the land around it and keep its bottom over the ground (ready_place pond makes a whole pond)`);
  const [w, l] = T.sizeOf(ter), edge = ter.fit ? await groundUnder(ter, frame) : null;
  // the models, only in memory for now
  const id = was?.group.id || newGroupId(), asked = a.name && String(a.name).trim().slice(0, 40), name = asked ? (was && asked === was.group.name ? asked : nameTaken(p, asked, was?.group.id) ? freeName(p, asked, was?.group.id) : asked) : was?.group.name || nextName(p);
  let run = null;
  const off = job.onStop(() => run?.cancel());
  let got;
  try { got = await terrainItems(ter, frame, { sp: sp(), id, name, ground: edge, save: hold, setRun: (r) => { run = r; }, still: () => job.check() }); } catch (err) { job.check(); throw err instanceof AiError ? err : new AiError('terrain: ' + ({ tall: 'a piece of it has more than 500 m between its lowest and its highest place, and the game keeps no collision like that.', verts: 'a piece of it has too many points for one model.' }[err?.message] || terrainError(err))); } finally { off?.(); }
  const old = was ? p.objects.filter(o => o.group?.id === id).map(o => o.uid) : [], keep = was ? Object.fromEntries(['world', 'interior'].map(k => [k, was[k]]).filter(e => e[1] !== undefined)) : {};
  mustBeFree(c.draft.live, old);
  const uids = p.importItems('terrain', old, got.data.map(o => ({ ...o, ...keep })));
  c.trust(uids);
  await loadModels(got.data.map(o => o.model), job);
  let lo = Infinity, hi = -Infinity, steep = 0;
  for (const h of ter.heights) { if (h < lo) lo = h; if (h > hi) hi = h; }
  for (const s of slopes(ter)) if (s > steep) steep = s;
  const share = sharesOf(ter);
  c.note(`${JSON.stringify(name)}: ${num(w)} x ${num(l)} m, squares of ${ter.cell} m, middle ${num(frame.x)}, ${num(frame.y)}, base z ${num(frame.z)}, from z ${num(frame.z + lo)} to ${num(frame.z + hi)}, up to ${Math.round(steep)} degrees steep. ${uids.length} pieces of ${uids.length * (sp() && ter.lod ? 2 : 1)} models of its own, which the editor writes when the user accepts. Textures: ${ter.layers.map((k, i) => `${i + 1} ${layerText(k)} ${Math.round(share[i])}%`).join(', ')}.`);
  for (const s of say) c.note(s + '.');
  // what stands there already
  const inside = [];
  app.streamer.eachNear(frame.x, frame.y, Math.hypot(w, l) / 2, (i) => { const q = local([i.x, i.y]); if (!i.isLod && Math.abs(q[0]) < w / 2 && Math.abs(q[1]) < l / 2 && !c.land.isLandInst?.(i) && !c.land.hidden.has(i.index)) inside.push(i); });
  if (inside.length && !was) c.note(`${inside.length} things of the map stand in its area (query_map buildings lists them): what the land covers shows through it, or is under it. remove_buildings takes them away, if the user agrees.`);
  if (sp()) { const n = newModels(p); if (n.common > MODEL_ROOM.common) c.note(`The original game takes ${MODEL_ROOM.common} new models, and the project would use ${n.common}: the user needs the Open Limit Adjuster, or use a bigger cell or far false.`); } else if (p.server === 'samp') c.note('Players of SA-MP 0.3.7 do not load models of its own: they need SA-MP 0.3.DL or open.mp.');
  c.land = Land.of(p);
  return [...uids, ...old];
}

// What the terrains of the project are like, to change them
ACTIONS.terrain_info = {
  about: 'tells what the terrains (land of its own, made with terrain) are like: place, size, textures and heights',
  args: { terrain: ['text', 'its name, or the id of a piece: with its heights. Without it: all of them'], points: ['whole', 'how many heights to each side of the table, 3 to 40 (9)'] },
  look: true,
  async run(a) {
    const p = seen(), list = a.terrain ? [terrainNamed(p, a.terrain, 'terrain_info')] : terrainsOf(p), out = [];
    if (!list.length) return 'There is no terrain in the project. The command terrain makes one.';
    for (const an of list) {
      const ter = await T.unpackTerrain(an.group.gen.params.terrain), f = frameAt(an);
      if (!ter) { out.push(`${JSON.stringify(an.group.name)} (${an.uid}): its grid is lost, only the pieces are there.`); continue; }
      const [w, l] = T.sizeOf(ter), share = sharesOf(ter), g = chunkGrid(ter, !sp());
      let lo = Infinity, hi = -Infinity;
      for (const h of ter.heights) { if (h < lo) lo = h; if (h > hi) hi = h; }
      out.push(`${JSON.stringify(an.group.name)} (${an.uid}): ${num(w)} x ${num(l)} m, squares of ${ter.cell} m, middle ${num(f.x)}, ${num(f.y)}, base z ${num(f.z)}, rz ${num(f.yaw * R2D, 1)}, heights over the base from ${num(lo)} to ${num(hi)}, ${g.ci * g.cj} pieces. Textures: ${ter.layers.map((k, i) => `${i + 1} ${layerText(k)} ${Math.round(share[i])}%`).join(', ')}. Border ${ter.fit ? `joined to the ground in ${ter.band} m` : 'free'}, texture of ${ter.tile} m, ${ter.shade ? `shaded ${ter.shade.strength}%` : 'not shaded'}.`);
      if (!a.terrain) continue;
      const n = Math.max(3, Math.min(40, a.points || 9)), row = (j) => Array.from({ length: n }, (_, i) => num(T.heightAt(ter, (i / (n - 1) - 0.5) * w, (0.5 - j / (n - 1)) * l), 1)).join(' ');
      out.push(`Heights over the base, ${n} by ${n}, the first row is its north side, from west to east${Math.abs(f.yaw) > 0.01 ? ' (before its turn)' : ''}:`, ...Array.from({ length: n }, (_, j) => row(j)));
    }
    return out.join('\n');
  },
};

export { profile };
