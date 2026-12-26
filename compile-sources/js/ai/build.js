// SPDX-License-Identifier: MPL-2.0
// The ready builders of the editor, for the AI: rooms (Build > Rooms), houses, mazes and arenas (Auto Create). The AI says which rooms there are and what they
// have; the walls, the floor, the doors and the furniture are made by the same code as in the panels, so that what comes out can be opened and edited there.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { newGroupId } from '../editor/project.js';
import * as RP from '../editor/roomPlan.js';
import { constructionItems, fitUids, mergePieces, pieceKey, placeIn, putFurniture, putPieces, sameOf } from '../editor/roomPieces.js';
import { furnishPlan } from '../editor/roomFurnish.js';
import { refit } from '../editor/roomRefit.js';
import { modelForPlan } from '../ui/roomModel.js';
import { planFromGrid } from '../editor/roomBridge.js';
import { generateInterior, wallModel, ROOM_TYPES, UNIT, WALL_STYLES } from '../editor/autoInterior.js';
import { generateHouse } from '../editor/autoHouse.js';
import { generateMaze, generateMap, MAX_LEVELS, MAX_MAZE } from '../editor/autoStructures.js';
import { newSeed } from '../editor/scatter.js';
import { AiError, until } from './link.js';
import { Land } from './land.js';
import { mustBeFree, ofProject, otherOf } from './draft.js';
import { checkArgs, COMMANDS, fitArg, loadModels, MOST_ROWS, whereOf } from './commands.js';
import { hold, holding, shadeAsked } from './held.js';
import { SHADE_ABOUT } from './list.js';
import { ARGB, asJson } from './fields.js';
import { texturesReady } from './things.js';
import { num, placeName, queryMap } from './query.js';
import { markPlace } from './mark.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const STEP = RP.KIT.W[2], PANEL = RP.KIT.W[1];    // m: the smallest piece of wall; the one that has a door or a window
const KINDS = { living: 'sala', bedroom: 'quarto', kitchen: 'cozinha', office: 'escritorio', bathroom: 'banheiro', hall: 'hall', empty: 'none' };
const SAME = { 'living room': 'living', livingroom: 'living', lounge: 'living', sala: 'living', quarto: 'bedroom', cozinha: 'kitchen', 'dining room': 'kitchen', escritorio: 'office', banheiro: 'bathroom', toilet: 'bathroom', corridor: 'hall', none: 'empty', garage: 'empty', store: 'empty', shop: 'empty' };
export const kindName = (type) => Object.keys(KINDS).find(k => KINDS[k] === type) || String(type);
// The looks of the kit, in the order of WALL_STYLES
const LOOKS = ['shop', 'lounge', 'corridor', 'light wood', 'white', 'pale office', 'brown', 'wood floor', 'kitchen', 'carpet', 'motel', 'dark', 'old', 'dark wood', 'blue', 'pink', 'plain white', 'tiles', 'concrete'];
const LOOK = LOOKS.join('|'), LEVELS = { none: 0, some: 1, full: 2 };
const look = (name) => { const s = LOOKS.indexOf(name); return s < 0 ? undefined : { model: wallModel(s), txd: 'all_walls', texture: WALL_STYLES[s][0], color: '0' }; };
// The finish of a face: one of the looks, or any texture of the game, with a color
const FINISH = ['any', ''], FINISHES = `The looks: ${LOOKS.join(', ')}. Instead of one, a texture of find_textures (bricks, stones, any color), "txd/name", or with a color: { "texture": "txd/name", "color": "#RRGGBB" } or { "look": "white", "color": "#F3E5C0" }.`;
async function finishOf(v, what, job) {
  if (v === undefined || v === null || v === '') return undefined;
  const o = typeof v === 'object' ? v : { [String(v).includes('/') ? 'texture' : 'look']: String(v) }, named = o.look && look(LOOKS.find(l => l === String(o.look).trim().toLowerCase())), color = o.color ? ARGB(o.color) : '0';
  if (named) return { ...named, color };
  if (!o.texture) throw new AiError(`${what}: ${JSON.stringify(v)} is not a look. They are ${LOOKS.join(', ')}; or a texture of find_textures, "txd/name", or { "texture": "txd/name", "color": "#RRGGBB" }.`);
  const at = String(o.texture).split('/'), tex = (await texturesReady(job)).find(at[0], at[1]);
  if (!tex) throw new AiError(`${what}: there is no texture ${JSON.stringify(o.texture)}. Take one from find_textures, as "txd/name".`);
  return { model: tex.model, txd: tex.txd, texture: tex.name, color };
}
const sayFin = (f) => { if (!f) return undefined; const n = f.txd === 'all_walls' ? LOOKS[WALL_STYLES.findIndex(s => s[0] === f.texture)] : null, c = String(f.color || '0') === '0' ? null : '#' + String(f.color).slice(-6); return c ? { ...(n ? { look: n } : { texture: `${f.txd}/${f.texture}` }), color: c } : n || `${f.txd}/${f.texture}`; };

// What a construction is made of, for rooms and house
const MADE = {
  made: ['pieces|model', 'pieces: the walls and floors of SA-MP as objects. model: one custom model for all of the walls, with any height, any size of door and window, glass and shade; Singleplayer and open.mp or SA-MP 0.3.DL. Without it: pieces in Multiplayer, model in Singleplayer, where each different piece counts as a new model and the game takes few'],
  height: ['number', 'model: the ceiling, 2.2 to 12 m (3.5)'], thickness: ['number', 'model: the walls, 0.05 to 1 m (0.2)'], glass: ['yes', 'model: glass in the windows (true)'], baseboard: ['yes', 'model (false)'],
  door_size: ['any', 'model: [width, height] in meters of the doors ([1, 2.2])'], window_size: ['any', 'model: [width, height, height of its sill] ([1.2, 1.2, 1])'], shade: ['any', `model: light and shadow painted on it: ${SHADE_ABOUT} (false)`],
};
// (what it replaces keeps what it is made of)
function madeHere(c, a, name) {
  if (a.made === undefined && (a.replace ? builtOf(c, c.pick(a.replace), name).plan.mode === 'model' : c.p.mode === 'sp' && c.draft.live === app.project)) a.made = 'model';
}
function madeOf(a, name) {
  const model = a.made === 'model', only = ['height', 'thickness', 'glass', 'baseboard', 'door_size', 'window_size', 'shade'].filter(k => a[k] !== undefined);
  if (!model && only.length) throw new AiError(`${name}: ${only.join(', ')} only with made "model". The pieces of SA-MP have their own measures: 3.5 m high, doors of 1.5 x 2.49 m, windows of 1.78 x 1.43 m.`);
  const of = (k, std, lims) => { const v = fitArg('xy', a[k]) ?? std; if (!Array.isArray(v) || v.length < 2 || !lims.every((l, i) => v[i] === undefined || (v[i] >= l[0] && v[i] <= l[1]))) throw new AiError(`${name}: ${k} must be a list of meters, ${lims.map(l => l.join(' to ')).join(', ')}.`); return std.map((d, i) => v[i] ?? d); };
  if (a.height !== undefined && !(a.height >= 2.2 && a.height <= 12)) throw new AiError(`${name}: height goes from 2.2 to 12 m.`);
  if (a.thickness !== undefined && !(a.thickness >= 0.05 && a.thickness <= 1)) throw new AiError(`${name}: thickness goes from 0.05 to 1 m.`);
  const door = of('door_size', [1, 2.2], [[0.4, 20], [0.3, 12]]), win = of('window_size', [1.2, 1.2, 1], [[0.4, 20], [0.3, 12], [0, 10]]);
  return {
    plan: { mode: model ? 'model' : 'kit', ceil: a.roof !== false, ...(model ? { h: a.height ?? RP.KIT.H, t: a.thickness ?? 0.2, base: !!a.baseboard, glass: a.glass !== false, shade: a.shade ? { ...shadeAsked(a.shade, name), split: true } : null } : {}) },
    // (the wall a door or a window takes: a panel of the kit has its own width)
    span: { door: model ? door[0] + 0.3 : PANEL, window: model ? win[0] + 0.3 : PANEL }, step: model ? 0.05 : STEP, model,
    size: { door: { w: door[0], h: door[1], sill: 0 }, window: { w: win[0], h: win[1], sill: win[2] } },
  };
}
const WRONG = {
  'no-area': 'a room has almost no area', 'self-cross': 'the walls of a room cross each other', overlap: 'two rooms are one over the other', cross: 'walls cross', 'open-lost': 'a door or a window is out of its wall',
  'open-big': 'a door or a window is wider than its wall', 'open-tall': 'a door or a window goes over the ceiling', 'open-overlap': 'two doors or windows are in the same place', 'stair-top': 'a stair is on the last level', 'stair-nowhere': 'a stair has no room over it', 'stair-out': 'a stair is out of the rooms',
};
const SIDES = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };

// ---------------------------------------------------------------------------------------------- what the commands share
const PLACE = {
  at: ['xy', 'the middle of it on the ground; with z, its floor is exactly there. Without it: the marked place, or where the user looks'],
  rz: ['number', 'the way the front faces: 0 south, 90 east, 180 north, 270 west. Without it: to the camera of the user'],
  floor: ['number', 'stand on the surface at this height or under it (a roof, under a bridge). Without it: the ground'],
};
const MORE = {
  name: ['text', 'its name in the lists of the editor, in the language of the user'],
  world: ['whole', 'virtual world of all of it (-1: all)'], interior: ['whole', 'interior number of all of it (-1: all)'],
};
const FURNITURE = ['none|some|full', 'furniture that goes with each room, placed by the editor: do not place it yourself (none)'];
const SEED = ['whole', 'another number makes another one'];

// The furniture and the rooms wait for models: they come while the screen is hidden too
async function pumped(promise, job) {
  let end = null;
  promise.then(v => { end = { v }; }, err => { end = { err }; });
  if (!await until(() => { app.models.pumpUploads?.(6); return end; }, job, 90000)) throw new AiError('The models took too long to be read. Try again.');
  if (end.err) throw end.err;
  return end.v;
}
const kitHere = () => { if (!app.gd.models.has(wallModel(0))) throw new AiError('The pieces of SA-MP (SAMP.img and SAMP.ide in the folder of the game) are missing, and this is made of them. Tell the user.'); };
const boundsOf = (pts) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };

// Where a construction goes: its middle and the turn that puts its front (degrees in the plan, -90: down) the way asked
export function siteOf(a, name, front = -90) {
  const at = whereOf(a, name), cam = app.vp.camera.position;
  const face = a.rz !== undefined ? a.rz - 90 : Math.round(Math.atan2(cam.y - at.y, cam.x - at.x) * R2D / 90) * 90;
  return { x: at.x, y: at.y, z: a.at?.length > 2 ? a.at[2] : null, yaw: (((face - front) % 360) + 360) % 360, rz: (((face + 90) % 360) + 360) % 360 };
}
// (with no rz the front looks at the camera: at another place it may be turned another way, and not fit where it was said to)
const keepTurn = (a, site) => (a.rz === undefined && site.rz !== undefined ? `, all with rz ${site.rz}` : '');
// The height of the floor over the ground of an area (points on the map), at its highest place. most: how far it may go up and down with nothing said
async function floorOver(c, a, pts, most = 0.6) {
  await c.land.load(pts, 4, c.job);
  const zs = pts.map(([x, y]) => c.land.at(x, y, a.floor ?? null)).filter(Boolean);
  if (!zs.length) throw new AiError('There is no ground there. Say a height, with at [x, y, z].');
  const low = Math.min(...zs.map(g => g.z)), z = Math.max(...zs.map(g => g.z));
  if (z - low > most) c.note(`The ground is uneven there: the floor is at its highest place, and the lowest one is ${num(z - low)} m under it. query_map flat with size [${boundsOf(pts).slice(2).map((v, i) => num(v - boundsOf(pts)[i], 0)).join(', ')}] finds flat places for it.`);
  if (zs.some(g => g.water !== undefined)) c.note('There is water there.');
  return z;
}
const sayWay = (rz) => { const d = Math.round((rz % 360 + 360) % 360) % 360; return `${d} (${['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest'][Math.round(d / 45) % 8]})`; };
const gridIn = (pts, step, inside) => { const [x0, y0, x1, y1] = boundsOf(pts), out = []; for (let x = x0; x <= x1 + 1e-6; x += Math.max(0.5, Math.min(step, x1 - x0))) for (let y = y0; y <= y1 + 1e-6; y += Math.max(0.5, Math.min(step, y1 - y0))) if (inside([x, y])) out.push([x, y]); return out; };
// The flat and free places for a size (x and y of the map) around a point, the best first: [[x, y, z], ...]
async function freeNear(c, at, wide, deep, most = 0) {
  const big = Math.max(wide, deep), near = await queryMap({ what: 'flat', at: [at.x, at.y], size: [wide, deep], radius: most || Math.min(120, 6 + big * (big > 15 ? 3 : 1)), limit: 10, even: 1.1 }, c.job).catch(() => { c.job.check(); return ''; });
  return near.split('\n').filter(l => / rz 0,/.test(l) && !/street|asphalt|high place/.test(l))
    .map(l => [...l.split(', ').slice(0, 2).map(Number), Number(/ground (-?[\d.]+)/.exec(l)?.[1])]);
}
// With no place said nor marked, it goes to the middle of what the user sees, or to the free place beside it when something is there
export async function clearSite(c, a, site, w, d) {
  if (a.at || markPlace()) return;
  const e = new THREE.Matrix4().makeRotationZ(site.yaw * D2R).elements, wide = Math.abs(e[0]) * w + Math.abs(e[4]) * d, deep = Math.abs(e[1]) * w + Math.abs(e[5]) * d;
  if (/^Free/.test(await queryMap({ what: 'free', at: [site.x, site.y], size: [wide, deep] }, c.job))) return;
  const [to] = await freeNear(c, site, wide, deep);
  if (!to) return;
  c.note(`Something is in the middle of the screen of the user, so it went to the free place ${num(Math.hypot(to[0] - site.x, to[1] - site.y), 0)} m from there. Tell them.`);
  [site.x, site.y] = to;
}
// A place that was asked for but does not serve (it goes up and down, or something is there): the nearest one that does, not far from it, never
// in a street, and on asphalt only when it was asked for on asphalt. What was asked for exactly stays, but for what is all on one level (level: a pond) on a slope
const NEARBY = 40;
export async function fitSite(c, a, site, w, d, level = false) {
  if ((a.exact && !level) || site.z !== null) return;
  const e = new THREE.Matrix4().makeRotationZ(site.yaw * D2R).elements, wide = Math.abs(e[0]) * w + Math.abs(e[4]) * d, deep = Math.abs(e[1]) * w + Math.abs(e[5]) * d;
  const said = await queryMap({ what: 'free', at: [site.x, site.y], size: [wide, deep] }, c.job), taken = !/^Free/.test(said);
  let [, low, high] = (/from (-?\d+(?:\.\d+)?) to (-?\d+(?:\.\d+)?)/.exec(said) || []).map(Number);
  if (level) {                                             // (what is in the way hides how the ground goes there)
    const zs = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const g = c.land.at(site.x + i * wide / 4, site.y + j * deep / 4); if (g) zs.push(g.z); }
    if (zs.length) { low = num(Math.min(...zs)); high = num(Math.max(...zs)); }
  }
  const uneven = high - low > 1.2;
  if (a.exact ? !uneven : !uneven && !taken) return;
  // (one on another level, as the bottom of a canal beside a street, counts as 60 m farther)
  const here = c.land.at(site.x, site.y), paved = here?.kind === 'road', from = ([x, y]) => Math.hypot(x - site.x, y - site.y), rank = (q) => from(q) + (here && Math.abs(q[2] - here.z) > 4 ? 60 : 0);
  const spots = (await queryMap({ what: 'flat', at: [site.x, site.y], size: [wide, deep], radius: NEARBY, limit: 20, even: 1.1 }, c.job).catch(() => { c.job.check(); return ''; })).split('\n').filter(l => / rz 0,/.test(l) && !/street|high place/.test(l) && (paved || !/asphalt/.test(l)))
    .map(l => { const [x, y] = l.split(', ').map(Number), q = [x, y, Number(/ground (-?[\d.]+)/.exec(l)?.[1])]; return { x, y, far: from(q), rank: rank(q) }; }).sort((x, y) => x.rank - y.rank);
  const why = `(${[uneven && `the ground goes from ${low} to ${high}`, taken && 'something is in the way'].filter(Boolean).join(', ')})`;
  if (!spots.length) {
    const some = async (r) => (await freeNear(c, site, wide, deep, r)).sort((x, y) => rank(x) - rank(y)).slice(0, 3);
    let far = await some(80); if (!far.length) far = await some(150);
    throw new AiError(`It is ${num(wide, 1)} x ${num(deep, 1)} m and does not fit at ${num(site.x)}, ${num(site.y)} ${why}, nor within ${NEARBY} m of there. ${far.length ? `The nearest flat and free places (at): ${far.map(q => `[${num(q[0])}, ${num(q[1])}], ${num(from(q), 0)} m away`).join('; ')}${keepTurn(a, site)}. Go to the first one and tell them, or ask them` : 'Try a smaller size, or ask them for another place'}.${level && uneven ? ' It is all on one level, so it cannot stand on a slope.' : ' exact: true is only for when they want that very place all the same: it goes there without what does not fit.'}`);
  }
  c.note(`At ${num(site.x)}, ${num(site.y)} it did not fit ${why}, so it went to the nearest flat and free place, ${num(spots[0].far, 0)} m from there. Tell them.${level && uneven ? '' : ' exact: true keeps it where you say.'}`);
  site.x = spots[0].x; site.y = spots[0].y;
}
// What of the map is in the way of a box, and the free places beside it: with them the next command is right at once
export async function inTheWay(c, box, matrix, not, a, site) {
  const hit = [...new Set(c.land.touching(box, matrix, not).map(h => (h.item ? `${h.item.uid} (${placeName(h.item.model)}) ${c.p.find(h.item.uid) ? 'of the project' : ofProject(otherOf(c.p, h.item.uid))}` : `${placeName(h.inst.id)} of the map at ${num(h.inst.x)}, ${num(h.inst.y)}`)))];
  if (!hit.length) return;
  const mid = new THREE.Vector3((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, 0).applyMatrix4(matrix), [m] = [matrix.elements], w = box[3] - box[0], d = box[4] - box[1];
  const wide = Math.abs(m[0]) * w + Math.abs(m[4]) * d, deep = Math.abs(m[1]) * w + Math.abs(m[5]) * d;
  const spots = (await freeNear(c, mid, wide, deep)).slice(0, 3).map(q => `[${num(q[0])}, ${num(q[1])}]`);
  c.note(`In its way (${hit.length}): ${hit.slice(0, 8).join('; ')}${hit.length > 8 ? '; ...' : ''}. ${spots.length ? `Free and flat places for it near there (at): ${spots.join(', ')}${keepTurn(a, site)}. Do it again with replace or after undo, or` : 'Choose another place, or'} take them away if the user agrees.`);
}
export const freeName = (p, nameOf) => { const taken = new Set(p.objects.map(o => o.group?.name).filter(Boolean)); let k = 1; while (taken.has(nameOf(k))) k++; return nameOf(k); };

// ---------------------------------------------------------------------------------------------- a construction with a plan
const anchorOf = (p, id) => p.objects.find(o => o.group?.id === id && o.group.gen?.type === 'rooms' && o.group.gen.params?.plan);
// The construction these items are of: { an: the piece with the plan, plan, frame, uids: its pieces and its furniture }
function builtOf(c, uids, name) {
  const { p } = c, ids = new Set(uids.map(u => p.find(u)?.group?.id).filter(Boolean));
  const an = [...ids].map(id => anchorOf(p, id) || p.objects.find(o => o.group?.gen?.params?.plan?.furn === id)).find(Boolean), plan = an && RP.normalizePlan(an.group.gen.params.plan);
  if (!plan) throw new AiError(`${name}: these items are not a construction made with rooms or house.`);
  return { an, plan, frame: RP.frameOf(an, plan), uids: p.objects.filter(o => o.group && (o.group.id === an.group.id || o.group.id === plan.furn)).map(o => o.uid) };
}
const furnitureItems = (frame, pieces, id, name, own) => pieces.map(({ room, ...it }) => ({ ...own, kind: 'objects', ...RP.toWorld(frame, it), materials: it.materials || [], group: { id, name: t('Móveis de {0}', name), ...(room ? { part: room } : {}) } }));

// Puts a construction on the map, with its furniture. front: the way its front faces in the plan; keep: its plan has the places of the one it takes the place
// of, so it stays right where it is, with the pieces that did not change and what was changed in them by hand; door: a place of the plan in front of its
// way in
async function construct(c, a, plan, { command, front = -90, keep = false, door = null }) {
  const bad = RP.planIssues(plan).filter(i => WRONG[i.kind]);
  if (bad.length) throw new AiError(`${command}: ${[...new Set(bad.map(i => WRONG[i.kind] + (i.story ? ` (level ${i.story})` : '')))].join('; ')}.`);
  const { p } = c, was = a.replace ? builtOf(c, c.pick(a.replace), command) : null, stay = !!was && keep && !a.at && a.rz === undefined, have = (id) => app.gd.models.has(id);
  if (was) mustBeFree(c.draft.live, was.uids);
  const box = boundsOf(plan.stories.flatMap(s => s.rooms.flatMap(r => r.pts))), mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], model = plan.mode === 'model';
  let site;
  if (stay) { const at = RP.planToWorld2(was.frame, mid); site = { x: at[0], y: at[1], z: was.frame.z, yaw: was.frame.yaw }; }
  else if (was && !a.at) {
    // (in the place of the one it replaces, with its turn)
    const b = boundsOf(was.plan.stories.flatMap(s => s.rooms.flatMap(r => r.pts))), at = RP.planToWorld2(was.frame, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    site = { x: at[0], y: at[1], z: was.frame.z, yaw: a.rz !== undefined ? a.rz - 90 - front : was.frame.yaw };
  } else { site = siteOf(a, command, front); if (was && a.rz === undefined) { site.yaw = was.frame.yaw; delete site.rz; } }
  const old = was ? p.objects.filter(o => o.group?.id === was.an.group.id) : [], sofas = was?.plan.furn ? p.objects.filter(o => o.group?.id === was.plan.furn) : [], refits = stay && a.furniture === undefined && sofas.length > 0;
  const merges = stay && !model && was.plan.mode === 'kit', frame = stay ? was.frame : { x: 0, y: 0, z: 0, yaw: site.yaw }, id = was?.an.group.id || newGroupId(), name = a.name || was?.an.group.name || freeName(p, k => t('Construção {0}', k));
  if (was && !stay) { p.deleteItems(command, was.uids); c.land = Land.of(p); }
  // (nobody knows the size of a house before it is made: it goes to where it fits, near the place that was asked for)
  if (!was || a.at) await (command === 'house' && a.floor === undefined ? fitSite : clearSite)(c, a, site, box[2] - box[0], box[3] - box[1]);
  if (!stay) { const m = RP.planToWorld2(frame, mid); frame.x = site.x - m[0]; frame.y = site.y - m[1]; }
  const ground = plan.stories[0].rooms, spots = ground.flatMap(r => gridIn(r.pts, 2, q => RP.inPoly(q, r.pts)).concat(r.pts)).map(q => RP.planToWorld2(frame, q));
  if (site.z === null) site.z = await floorOver(c, a, spots, command === 'house' ? 1.2 : 0.6); else await c.land.load(spots, 4, c.job);
  frame.z = site.z;
  const own = { ...(was ? sameOf(was.an) : {}), ...Object.fromEntries(['world', 'interior'].filter(k => a[k] !== undefined).map(k => [k, a[k]])) };
  // the furniture: the one there goes along with the change of the plan, or new
  let fit = null, furn = [];
  if (refits) {
    plan.furn = was.plan.furn;
    fit = await pumped(refit(was.plan, plan, sofas.map(o => ({ uid: o.uid, model: o.model, ...placeIn(frame, o), rx: o.rx || 0, ry: o.ry || 0, part: o.group.part })), { models: app.models, gd: app.gd, game: app.project.mode === 'sp' }), c.job);
    if (fit.drop.length) c.note(`${fit.drop.length} of its furniture had no place any more, and went out.`);
  } else {
    const level = a.furniture !== undefined ? LEVELS[a.furniture] : sofas.length ? 1 : 0;
    furn = level ? await pumped(furnishPlan(plan, { models: app.models, gd: app.gd, game: app.project.mode === 'sp' }, a.seed || newSeed(), { level }), c.job) : [];
    if (furn.length) plan.furn = newGroupId();
    if (stay && sofas.length) p.deleteItems(command, sofas.map(o => o.uid));
  }
  // the walls: the pieces, or one model
  let items = [], out = [], gone = old.map(o => o.uid), made = null;
  if (model) {
    let run = null;
    const off = c.job.onStop(() => run?.cancel());
    try { made = await modelForPlan(plan, name, { yaw: frame.yaw, job: (r) => { run = r; }, save: hold }); } catch (err) { c.job.check(); throw err instanceof AiError ? err : new AiError(`${command}: ${err?.message || err}`); } finally { off?.(); }
    items = constructionItems(plan, frame, [RP.toWorld(frame, { model: made.id, x: made.center[0], y: made.center[1], z: 0, rx: 0, ry: 0, rz: 0 })], { id, name, own, build: { yaw: frame.yaw, codes: [[made.key]] } });
  } else if (!merges) items = constructionItems(plan, frame, RP.kitPieces(plan, have).items.map(it => RP.toWorld(frame, { ...it, k: pieceKey(it) })), { id, name, own });
  if (items.length + furn.length > MOST_ROWS) throw new AiError(`${command}: that would be ${items.length + furn.length} pieces, and a proposal has up to ${MOST_ROWS}. Make it smaller${model ? '' : ', or with made "model" (one piece)'}.`);
  const up = RP.storyZ(plan, plan.stories.length), e = new THREE.Matrix4().makeRotationZ(frame.yaw * D2R).setPosition(frame.x, frame.y, frame.z);
  await inTheWay(c, [box[0] + 0.1, box[1] + 0.1, 0.3, box[2] - 0.1, box[3] - 0.1, up - 0.1], e, null, a, site);
  if (merges) {
    const m = mergePieces(was.plan, plan, old, frame, was.an.group.gen.params.gone, have), all = old.map(o => o.uid);
    if (m.lost) c.note(`${m.lost} changes made by hand in its pieces went out, because the plan changed there.`);
    p.transact(command, [...all, ...fitUids(fit)], () => { putFurniture(p, frame, fit); return putPieces(p, was.an, plan, frame, m); });
    if (a.name || Object.keys(own).some(k => a[k] !== undefined)) p.updateItems(command, p.objects.filter(o => o.group?.id === id).map(o => o.uid), (o) => { o.group = { ...o.group, name }; for (const k of ['world', 'interior']) if (a[k] !== undefined) o[k] = a[k]; });
    out = p.objects.filter(o => o.group?.id === id).map(o => o.uid);
    gone = all.filter(u => !p.find(u));
  } else {
    if (stay) p.transact(command, [...gone, ...fitUids(fit)], () => { putFurniture(p, frame, fit); const off = new Set(gone); p.objects = p.objects.filter(o => !off.has(o.uid)); return []; });
    out = c.add(items);
  }
  const seats = furn.length ? c.add(furnitureItems(frame, furn, plan.furn, name, { world: own.world, interior: own.interior })) : [], moved = fit ? [...fit.move.keys(), ...fit.drop] : [];
  if (model) await loadModels([made.id], c.job);
  c.trust([...out, ...seats, ...moved]);
  c.land = Land.of(p);
  const names = new Map();
  for (const f of furn) names.set(f.model, (names.get(f.model) || 0) + 1);
  c.note(`${JSON.stringify(name)}: ${num(box[2] - box[0], 1)} x ${num(box[3] - box[1], 1)} m${plan.stories.length > 1 ? `, ${plan.stories.length} levels` : ''}, floor at z ${num(frame.z + (model ? RP.GROUND_UP : RP.FLOOR_UP))}, middle ${num(site.x)}, ${num(site.y)}, front to ${sayWay(frame.yaw + front + 90)}${door ? `, with its door there: in front of it is ${RP.planToWorld2(frame, door).map(v => num(v)).join(', ')}` : ''}. ${model ? `One custom model of ${made.stats.tris} faces, which the editor writes when the user accepts` : `${out.length} pieces`}`
    + (furn.length ? ` and ${furn.length} of furniture (${[...names].slice(0, 12).map(([m, n]) => (n > 1 ? n + ' ' : '') + placeName(m)).join(', ')}${names.size > 12 ? ', ...' : ''})` : '') + '. All of it was made and checked by the builder: go to the proposal.');
  if (model && app.project.mode !== 'sp' && p.server === 'samp') c.note('Players of SA-MP 0.3.7 do not load custom models: they need SA-MP 0.3.DL or open.mp.');
  return [...out, ...seats, ...moved, ...(was ? was.uids : [])];
}

// ---------------------------------------------------------------------------------------------- doors and windows in the walls
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(v[0], v[1]), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// The parts of an edge that other rooms of the level share: [{ from, to, room }], in meters along it
function sharedOf(rooms, i, e) {
  const r = rooms[i], a = r.pts[e], d = sub(r.pts[(e + 1) % r.pts.length], a), l = len(d), u = [d[0] / l, d[1] / l], out = [];
  rooms.forEach((o, j) => {
    if (j !== i) o.pts.forEach((q, k) => {
      const w = o.pts[(k + 1) % o.pts.length], s = [sub(q, a), sub(w, a)];
      if (s.some(v => Math.abs(v[0] * u[1] - v[1] * u[0]) > 0.05)) return;
      const [x0, x1] = s.map(v => dot(v, u)).sort((m, n) => m - n), from = Math.max(0, x0), to = Math.min(l, x1);
      if (to - from > 0.1) out.push({ from, to, room: j });
    });
  });
  return out;
}
// The parts of an edge that are free of these ones
function freeOf(l, taken) {
  let at = 0;
  const out = [];
  for (const s of [...taken].sort((a, b) => a.from - b.from)) { if (s.from - at > 0.01) out.push([at, s.from]); at = Math.max(at, s.to); }
  if (l - at > 0.01) out.push([at, l]);
  return out;
}
// Puts the openings asked for in the outer walls of the rooms, and doors between the ones that touch. asked: for each room { doors, windows }: how many, or on which sides
function openings(rooms, asked, joined, say, how) {
  const open = [], walls = rooms.map((r, i) => r.pts.map((a, e) => {
    const d = sub(r.pts[(e + 1) % r.pts.length], a), l = len(d), out = [d[1] / l, -d[0] / l];
    const side = Object.keys(SIDES).reduce((s, k) => (dot(SIDES[k], out) > dot(SIDES[s], out) + 1e-6 ? k : s));
    return { e, l, side, shared: sharedOf(rooms, i, e), want: [] };
  }));
  // the doors between rooms: enough of them to walk to every room
  if (joined) {
    const with0 = rooms.map((_, i) => i), root = (i) => (with0[i] === i ? i : root(with0[i]));
    const all = walls.flatMap((w, i) => w.flatMap(g => g.shared.filter(s => s.room > i && s.to - s.from >= how.span.door - 0.02).map(s => ({ i, e: g.e, ...s })))).sort((a, b) => b.to - b.from - a.to + a.from);
    for (const s of all) if (root(s.i) !== root(s.room)) { with0[root(s.i)] = root(s.room); open.push({ room: rooms[s.i].id, edge: s.e, d: (s.from + s.to) / 2, kind: 'door', ...how.size.door }); }
    if (new Set(rooms.map((_, i) => root(i))).size > 1) say(`Some rooms do not touch the others along ${num(how.span.door, 1)} m of wall, and got no door between them.`);
  }
  const panel = Math.max(how.span.door, how.span.window), slots = (g) => freeOf(g.l, g.shared).reduce((n, [a, b]) => n + Math.floor((b - a + 0.02) / panel), 0);
  rooms.forEach((r, i) => {
    for (const [kind, want] of [['door', asked[i].doors], ['window', asked[i].windows]]) {
      const many = typeof want === 'number', order = kind === 'door' ? ['front', 'back', 'right', 'left'] : ['front', 'right', 'left', 'back'];
      for (let n = 0; n < (many ? want : want.length); n++) {
        const left = (g) => slots(g) - g.want.length, able = walls[i].filter(g => (many || g.side === want[n]) && left(g) > 0);
        const best = able.sort((a, b) => (kind === 'window' ? a.want.length - b.want.length : 0) || order.indexOf(a.side) - order.indexOf(b.side) || left(b) - left(a))[0];
        if (!best) throw new AiError(`rooms: there is no place for ${kind} ${n + 1} of room ${i + 1}${many ? '' : ' on its ' + want[n]}. Each door or window takes ${num(panel, 1)} m of an outer wall.`);
        best.want.push(kind);
      }
    }
    for (const g of walls[i]) {
      if (!g.want.length) continue;
      // spread in the free parts of the wall, in steps of the smallest piece
      const parts = freeOf(g.l, g.shared).map(([a, b]) => ({ a, room: Math.floor((b - a + 0.02) / panel), free: b - a, list: [] })).sort((a, b) => b.room - a.room);
      for (const k of g.want) parts.reduce((m, q) => (q.room - q.list.length > m.room - m.list.length ? q : m)).list.push(k);
      for (const q of parts) q.list.forEach((kind, n) => {
        const gap = (q.free - q.list.length * panel) / (q.list.length + 1), d = q.a + Math.round(gap * (n + 1) / how.step) * how.step + panel * (n + 0.5);
        open.push({ room: r.id, edge: g.e, d: Math.min(d, q.a + q.free - panel / 2), kind, ...how.size[kind] });
      });
    }
  });
  return open;
}

const ROOM = {
  id: ['text', ''], type: ['text', ''], name: ['text', ''], size: ['any', ''], area: ['number', ''], corners: ['area', ''], level: ['whole', ''], doors: ['any', ''], windows: ['any', ''], walls: FINISH, flooring: FINISH, ceiling: FINISH, outside: FINISH, baseboard: FINISH,
};
const OPENING = { kind: ['door|window|passage!', 'door, window or passage'], at: ['xy!', 'its place in the plan, on a wall'], level: ['whole', ''], w: ['number', ''], h: ['number', ''], sill: ['number', ''] };
// A door, a window or a passage right where the plan says: on the nearest wall
function openingAt(rooms, o, what, how) {
  let best = null;
  for (const r of rooms) r.pts.forEach((q, e) => {
    const d = sub(r.pts[(e + 1) % r.pts.length], q), l = len(d), s = Math.max(0, Math.min(l, dot(sub(o.at, q), d) / l)), far = len(sub(o.at, [q[0] + d[0] * s / l, q[1] + d[1] * s / l]));
    if (!best || far < best.far - 1e-6) best = { far, room: r.id, edge: e, d: s };
  });
  if (!best || best.far > 0.8) throw new AiError(`${what}: there is no wall at ${o.at.slice(0, 2).join(', ')} of the plan.`);
  const kind = o.kind === 'passage' ? 'gap' : o.kind, std = kind === 'gap' ? { w: 1.2, h: how.plan.h || RP.KIT.H, sill: 0 } : how.size[kind];
  if (!how.model && kind !== 'gap' && (o.w !== undefined || o.h !== undefined || o.sill !== undefined)) throw new AiError(`${what}: the doors and windows of the pieces of SA-MP have one size. Use made "model" for others, or a passage, of any width.`);
  for (const [k, lo, hi] of [['w', 0.4, 20], ['h', 0.3, 12], ['sill', 0, 10]]) if (o[k] !== undefined && !(o[k] >= lo && o[k] <= hi)) throw new AiError(`${what}: ${k} goes from ${lo} to ${hi} m.`);
  return { room: best.room, edge: best.edge, d: best.d, kind, w: o.w ?? std.w, h: o.h ?? std.h, sill: o.sill ?? std.sill };
}
function kindOf(v, where) {
  const k = String(v || 'living').trim().toLowerCase(), kind = KINDS[k] ? k : SAME[k];
  if (!kind) throw new AiError(`${where}: type must be one of ${Object.keys(KINDS).join(', ')}.`);
  return KINDS[kind];
}
// How many doors, or on which sides
function askedOf(v, where) {
  if (v === undefined || v === true) return v ? 1 : 0;
  if (v === false) return 0;
  const l = fitArg('any', v);
  if (Number.isInteger(l) && l >= 0 && l <= 20) return l;
  const s = (Array.isArray(v) ? v : String(v).split(',')).map(k => String(k?.side ?? k).trim().toLowerCase());
  if (!s.every(k => SIDES[k])) throw new AiError(`${where} must be a number, or a list of sides: front, back, left, right.`);
  return s;
}
const steps = (m) => Math.max(2, Math.min(40, Math.round(m / STEP))) * STEP;
// The size of a room, from its size or its area: in steps of the kit, or as it is (a model has any measure)
function sizeOf(r, where, free) {
  const s = fitArg('xy', r.size);
  if (s !== undefined) { if (!Array.isArray(s) || s.length < 2 || !s.slice(0, 2).every(v => v >= 2 && v <= 64)) throw new AiError(`${where}: size must be [width, depth], 2 to 64 m each.`); return free ? [s[0], s[1]] : [steps(s[0]), steps(s[1])]; }
  const area = r.area ?? 20;
  if (!(area >= 6 && area <= 2500)) throw new AiError(`${where}: area must be from 6 to 2500 m2.`);
  if (free) { const w = Math.round(Math.sqrt(area * 1.25) * 20) / 20; return [w, Math.round(area / w * 20) / 20]; }
  let best = null;
  for (let w = 2; w <= 40; w++) for (let d = 2; d <= 40; d++) { const bad = Math.abs(w * d * STEP * STEP - area) / area + 0.15 * Math.abs(Math.log(w / d / 1.25)); if (!best || bad < best.bad) best = { bad, w, d }; }
  return [best.w * STEP, best.d * STEP];
}

// The plan the command `rooms` asks for
async function planOf(a, say, job, was = null) {
  if (a.rooms.length > RP.MAX_ROOMS) throw new AiError(`rooms: up to ${RP.MAX_ROOMS} rooms.`);
  const levels = [], how = madeOf(a, 'rooms'), all = {}, ids = new Set();
  for (const k of ['walls', 'outside', 'flooring', 'ceiling', 'baseboards']) all[k] = await finishOf(a[k], `rooms, ${k}`, job);
  for (const [i, r] of a.rooms.entries()) {
    const where = `rooms, room ${i + 1}`;
    checkArgs(where, ROOM, r);
    const k = r.level || 0;
    if (k < 0 || k >= RP.MAX_STORIES) throw new AiError(`${where}: level goes from 0 (the ground) to ${RP.MAX_STORIES - 1}.`);
    const type = kindOf(r.type, where), std = ROOM_TYPES[type], fin = {}, own = async (n) => finishOf(r[n], `${where}, ${n}`, job);
    fin.in = await own('walls') || all.walls || (std && look(LOOKS[std.wall[0]]));
    fin.out = await own('outside') || all.outside || look('white');
    fin.floor = await own('flooring') || all.flooring || (std && look(LOOKS[std.floor[0]]));
    fin.ceil = await own('ceiling') || all.ceiling;
    fin.base = await own('baseboard') || all.baseboards;
    let id = r.id || 'r' + (i + 1);
    if (!/^[\w-]{1,16}$/.test(id) || ids.has(id)) throw new AiError(`${where}: id must be a word of its own, up to 16 letters.`);
    ids.add(id);
    (levels[k] ||= []).push({ id, type, fin, corners: r.corners, size: r.corners ? null : sizeOf(r, where, how.model), doors: askedOf(r.doors, `${where}: doors`), windows: askedOf(r.windows, `${where}: windows`) });
  }
  for (let k = 0; k < levels.length; k++) if (!levels[k]) throw new AiError(`rooms: there is no room on level ${k}.`);
  for (const [n, list] of [['openings', a.openings], ['stairs', a.stairs]]) for (const o of list || []) if ((o.level || 0) < 0 || (o.level || 0) >= levels.length) throw new AiError(`rooms, ${n}: there is no level ${o.level}.`);
  const near = was ? was.stories.flatMap(s => s.rooms.flatMap(r => r.pts)) : [];
  const stories = levels.map((list, k) => {
    if (list.some(r => r.corners) && !list.every(r => r.corners)) throw new AiError('rooms: give corners to all the rooms of a level, or to none.');
    // side by side, with the fronts in line
    let x = -list.reduce((s, r) => s + (r.size?.[0] || 0), 0) / 2;
    const y = -Math.max(...list.map(r => r.size?.[1] || 0)) / 2;
    for (const r of list) {
      // (a corner of the plan there was is right where it was, also when the AI rounded it)
      if (r.corners) { r.pts = RP.ccw(r.corners.map(q => near.find(o => len(sub(o, q)) < 0.02)?.slice() || q.slice(0, 2))); continue; }
      const [w, d] = r.size;
      r.pts = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]; x += w;
    }
    const given = (a.openings || []).filter(o => (o.level || 0) === k), open = openings(list, list, a.joined ?? !given.length, say, how).concat(given.map((o, i) => openingAt(list, o, `rooms, opening ${i + 1}`, how)));
    return { rooms: list.map(({ id, type, pts, fin }) => ({ id, type, pts, fin })), open, stairs: (a.stairs || []).filter(s => (s.level || 0) === k).map(s => ({ x: s.at[0], y: s.at[1], a: s.rz || 0, ...(s.w ? { w: s.w } : {}), ...(s.length ? { run: s.length } : {}) })) };
  });
  const plan = RP.normalizePlan({ ...how.plan, stories });
  // (a stair beside a wall goes against it, as in the panel)
  plan.stories.forEach((st, k) => { st.stairs = st.stairs.map(q => RP.snapStair(plan, k, q)); });
  return plan;
}

COMMANDS.rooms = {
  about: 'builds rooms, complete in one go: walls, floor, ceiling, doors, windows, furniture. For a room, a shop, an office, a small house, an interior; and changes the plan of one. The user can edit the plan later',
  args: {
    rooms: ['list!', `[{ "type": "living", "area": 30, "doors": 1, "windows": 1 }, ...]. type: ${Object.keys(KINDS).join(', ')} (it chooses the furniture and the look). area in m2, or size [width, depth] in meters: the rooms go side by side, left to right, with a door between them. Or corners [[x, y], ...] in the plan, for any shape and place (meters, x to the right, y to the back; rooms that touch share the wall). doors, windows: how many in the outer walls, or on which sides: ["front", "left"]. level: 0 the ground, 1 the next one. walls, flooring, ceiling, outside: the look of this room alone`],
    ...PLACE, furniture: FURNITURE, roof: ['yes', 'a ceiling over the last level, which is also the roof (true)'],
    walls: ['any', 'the look inside (by the type of the room); see below'], outside: ['any', 'the walls seen from outside (white)'], flooring: ['any', 'the floor (by the type of the room)'], ceiling: ['any', 'the ceiling (plain white)'], baseboards: ['any', 'the look of the baseboards'],
    openings: ['list', 'doors, windows and passages at exact places of the plan: [{ "kind": "door|window|passage", "at": [x, y], "level": 0 }], and with a model w, h, sill in meters (a passage takes any w). With it, no other doors are put between the rooms, unless joined is true'],
    joined: ['yes', 'doors between the rooms that touch (true)'], stairs: ['list', '[{ "at": [x, y], "rz": 90, "level": 0 }]: the foot of a stair in the plan and the way it goes up (0 to the right, 90 to the back); 3.5 m wide and 9.6 m long, or with a model w and length in meters. house makes the stairs by itself'],
    ...MADE, ...MORE, seed: SEED,
    replace: ['items', 'a construction this one takes the place of. To change one: query_map plan gives its plan as rooms takes it; run rooms with it changed and with replace. It stays in its place, with its furniture and what the user changed by hand in the walls that are the same'],
  },
  more: () => FINISHES,
  async run(c, a) {
    kitHere(); madeHere(c, a, 'rooms');
    for (const s of a.stairs || []) {
      checkArgs('rooms, stairs', { at: ['xy!', 'its foot in the plan'], rz: ['number', ''], level: ['whole', ''], w: ['number', ''], length: ['number', ''] }, s);
      if (a.made !== 'model' && (s.w !== undefined || s.length !== undefined)) throw new AiError('rooms, stairs: the stairs of SA-MP have one size. Use made "model" for others.');
      if ((s.w !== undefined && !(s.w >= 0.8 && s.w <= 10)) || (s.length !== undefined && !(s.length >= 1 && s.length <= 30))) throw new AiError('rooms, stairs: w goes from 0.8 to 10 m, and length from 1 to 30 m.');
      if (a.made === 'model') { s.w ??= 1.2; s.length ??= Math.max(3, (a.height ?? RP.KIT.H) * 1.3); }
    }
    for (const [i, o] of (a.openings || []).entries()) checkArgs(`rooms, opening ${i + 1}`, OPENING, o);
    // (only the construction has a name: the one said in its only room is it)
    if (!a.name && a.rooms.length === 1 && typeof a.rooms[0]?.name === 'string') a.name = a.rooms[0].name;
    return holding(async () => construct(c, a, await planOf(a, c.note, c.job, a.replace ? builtOf(c, c.pick(a.replace), 'rooms').plan : null), { command: 'rooms', keep: a.rooms.every(r => r.corners) }));
  },
};

COMMANDS.furnish = {
  about: 'puts, changes or takes away the furniture of a construction made with rooms or house, all of it or room by room: an office becomes a bathroom in one command, with its old furniture out',
  args: { items: ['items!', 'the construction (one piece of it is enough)'], furniture: ['none|some|full', 'how much (full); none takes it away'], rooms: ['any', 'only these rooms: { "r1": "kitchen", "r2": "office" }, the id of each (query_map plan) and what it is to be, or a list of ids. All the furniture a room had goes out, and the set of what it is now comes in'], seed: SEED },
  async run(c, a) {
    const { p } = c, { an, plan, frame } = builtOf(c, c.pick(a.items), 'furnish'), all = plan.stories.flatMap(s => s.rooms), asked = typeof a.rooms === 'string' ? a.rooms.split(',').map(s => s.trim()) : a.rooms;
    const only = asked && (Array.isArray(asked) ? asked.map(id => [id, null]) : Object.entries(asked)), turned = [];
    for (const [id, type] of only || []) {
      const r = all.find(k => k.id === id);
      if (!r) throw new AiError(`furnish: there is no room ${JSON.stringify(id)}. They are ${all.map(k => `${k.id} (${kindName(k.type)})`).join(', ')}.`);
      if (!type) continue;
      const was = r.type;
      r.type = kindOf(type, `furnish, ${id}`);
      if (was !== r.type) turned.push(`${id} was ${kindName(was)} and is ${kindName(r.type)} now`);
    }
    const mine = only && new Set(only.map(o => o[0])), roomAt = (o) => { if (o.group.part) return o.group.part; const q = placeIn(frame, o), k = plan.stories.findIndex((_, i) => q.z < RP.storyZ(plan, i + 1) - 0.2); return plan.stories[k < 0 ? plan.stories.length - 1 : k].rooms.find(r => RP.inPoly([q.x, q.y], r.pts))?.id; };
    const old = p.objects.filter(o => plan.furn && o.group?.id === plan.furn && (!mine || mine.has(roomAt(o)))).map(o => o.uid), env = { models: app.models, gd: app.gd, game: app.project.mode === 'sp' }, level = LEVELS[a.furniture] || 2, furn = [];
    if (a.furniture !== 'none') for (const id of mine || [null]) furn.push(...await pumped(furnishPlan(plan, env, a.seed || newSeed(), { level, only: id }), c.job));
    mustBeFree(c.draft.live, old);
    if (old.length) p.deleteItems('furnish', old);
    const left = plan.furn && p.objects.some(o => o.group?.id === plan.furn);
    if (!left) plan.furn = furn.length ? newGroupId() : null;
    p.updateItems('furnish', [an.uid], (o) => { o.group = { ...o.group, gen: { ...o.group.gen, params: { ...o.group.gen.params, plan } } }; });
    const out = furn.length ? c.add(furnitureItems(frame, furn, plan.furn, an.group.name, { world: an.world, interior: an.interior })) : [];
    c.trust(out);
    c.note(`${turned.length ? turned.join(', ') + '. ' : ''}${old.length} pieces of furniture went out, and ${out.length} came in${mine && plan.stories.flatMap(s => s.rooms).length > mine.size ? '; the other rooms are as they were' : ''}.`);
    return [an.uid, ...old, ...out];
  },
};

COMMANDS.house = {
  about: 'builds a whole house or a big interior by itself: up to 10 levels of 10 rooms, corridors, stairs, doors, windows, furniture. Say only which rooms it has',
  args: {
    rooms: ['list!', `[{ "type": "living", "size": 6, "level": 0 }, ...]. type: ${Object.keys(KINDS).filter(k => KINDS[k] in ROOM_TYPES).join(', ')}. size: 3 to 10 m. level: 0 the ground, 1 the next one; every level needs a room`],
    ...PLACE, exact: ['yes', 'true: exactly there, also if it does not fit. Without it, it goes to the nearest flat and free place'], furniture: FURNITURE, corridor: ['any', 'a corridor between the rooms: true, false, or a list with one for each level (true)'], windows: ['yes', 'a window in each room with an outer wall (true)'], roof: ['yes', 'a roof (true)'],
    walls: ['any', 'inside: a look, a texture or a color, see below; or a list with one for each level (by the type of the room)'], outside: ['any', 'the walls seen from outside, as walls (white)'], flooring: ['any', 'the floor, as walls'], ceiling: ['any', 'the ceiling, as walls'],
    ...MADE, ...MORE, seed: SEED, replace: ['items', 'a construction this one takes the place of'],
  },
  more: () => FINISHES,
  async run(c, a) {
    kitHere(); madeHere(c, a, 'house');
    const levels = [];
    // (one for all the levels, or a list with one for each)
    const at = (k, n) => { const v = asJson(a[k]); return Array.isArray(v) ? v[n] ?? v.at(-1) : v; };
    const own = Object.fromEntries(await Promise.all(['walls', 'flooring', 'ceiling', 'outside'].map(async (k) => { const v = asJson(a[k]); return [k, await Promise.all((Array.isArray(v) ? v : [v]).map(q => finishOf(q, `house: ${k}`, c.job)))]; })));
    const finAt = (k, n) => own[k][n] ?? own[k].at(-1), style = (k, n) => { const f = finAt(k, n); return f && f.txd === 'all_walls' ? LOOKS.findIndex(l => look(l).texture === f.texture) : -1; };
    a.rooms.forEach((r, i) => {
      const where = `house, room ${i + 1}`;
      checkArgs(where, { type: ['text', ''], size: ['any', ''], level: ['whole', ''] }, r);
      const type = kindOf(r.type, where), size = Array.isArray(r.size) ? Math.max(...r.size) : +r.size || 5, k = r.level || 0;
      if (!ROOM_TYPES[type]) throw new AiError(`${where}: here type is ${Object.keys(KINDS).filter(n => KINDS[n] in ROOM_TYPES).join(', ')}. For others use rooms.`);
      if (!(size >= 3 && size <= 10)) throw new AiError(`${where}: size goes from 3 to 10 m. For bigger ones use rooms.`);
      if (k < 0 || k > 9) throw new AiError(`${where}: level goes from 0 to 9.`);
      (levels[k] ||= []).push({ type, size });
    });
    for (let k = 0; k < levels.length; k++) if (!levels[k] || levels[k].length > 10) throw new AiError(`house: level ${k} must have 1 to 10 rooms.`);
    const ofLevel = (n) => ({ wallStyle: style('walls', n), floorStyle: style('flooring', n), ceilingStyle: style('ceiling', n), corridor: ![false, 'false', 'no'].includes(at('corridor', n)) }), common = { ...ofLevel(0), ceiling: a.roof !== false, entrance: true, furniture: 0, pattern: 0, seed: a.seed || newSeed() };
    const env = { models: app.models, gd: app.gd, game: app.project.mode === 'sp', origin: { x: 0, y: 0, z: 0, yaw: 0 } };
    // (the furniture is put later, in the rooms as the plan has them)
    // (the stairs of Auto Create are as wide as a panel and have a hall for two of them; here they take what the house needs: one lane for two levels, and
    // the model has steps of any size)
    const how = madeOf(a, 'house'), two = levels.length > 2;
    const stair = how.model ? { rows: Math.max(2, Math.ceil((how.plan.h + 0.2) / 2.1)), land: 1, lane: 1.5, gap: two ? 1.53 : 1.42, hall: two ? 3 : 2 } : { land: 1, hall: two ? 7 : 4 };
    const got = await pumped(levels.length > 1 ? generateHouse({ ...common, stair, floors: levels.map((rooms, n) => ({ rooms, ...ofLevel(n) })) }, env) : generateInterior({ ...common, rooms: levels[0] }, env), c.job);
    if (!got.layout) throw new AiError('house: nothing could be made with this. Try other rooms.');
    if (got.dropped) c.note(`${got.dropped} rooms did not fit and were left out.`);
    const plan = RP.normalizePlan({ ...planFromGrid(got.layout), ...how.plan });
    if (!how.model) plan.stories.forEach((st, k) => { st.stairs = st.stairs.map(q => RP.snapStair(plan, k, q)); });
    if (how.model) for (const st of plan.stories) for (const o of st.open) if (how.size[o.kind]) Object.assign(o, how.size[o.kind]);
    let front = -90, door = null;
    plan.stories.forEach((st, k) => {
      const mineOf = Object.entries({ in: 'walls', floor: 'flooring', ceil: 'ceiling' }).map(([n, w]) => [n, finAt(w, k)]).filter(([, f]) => f);
      st.rooms.forEach((r, i) => {
        r.fin.out = finAt('outside', k) || look('white');
        for (const [n, f] of mineOf) r.fin[n] = f;
        const walls = r.pts.map((q, e) => ({ e, l: len(sub(r.pts[(e + 1) % r.pts.length], q)), shared: sharedOf(st.rooms, i, e) })), mine = (e) => st.open.filter(o => o.room === r.id && o.edge === e).map(o => ({ from: o.d - PANEL / 2, to: o.d + PANEL / 2 }));
        // (the way out, on the ground, is the front of it)
        for (const w of walls) for (const o of k ? [] : st.open) if (o.room === r.id && o.edge === w.e && !w.shared.some(s => o.d > s.from && o.d < s.to)) { const d = sub(r.pts[(w.e + 1) % r.pts.length], r.pts[w.e]); const n = [d[1] / w.l, -d[0] / w.l]; front = Math.atan2(n[1], n[0]) * R2D; door = [0, 1].map(i => r.pts[w.e][i] + d[i] / w.l * o.d + n[i] * 2); }
        if (a.windows === false || !ROOM_TYPES[r.type]) return;
        const at = walls.flatMap(w => freeOf(w.l, [...w.shared, ...mine(w.e)]).map(([x, y]) => ({ e: w.e, x, y }))).sort((m, n) => n.y - n.x - m.y + m.x)[0];
        if (at && at.y - at.x >= PANEL - 0.02) st.open.push({ room: r.id, edge: at.e, d: (at.x + at.y) / 2, kind: 'window', ...how.size.window });
      });
    });
    return holding(() => construct(c, a, plan, { command: 'house', front, door }));
  },
};

// ---------------------------------------------------------------------------------------------- mazes and arenas
// The items of Auto Create in a group. make(origin, ground): the generator; wide, deep: its size; ahead: how far its middle is from its origin, on the way forward
async function structure(c, a, command, make, wide, deep, ahead, nameOf) {
  kitHere();
  if (a.height !== undefined && !(a.height >= 1 && a.height <= MAX_LEVELS)) throw new AiError(`${command}: height goes from 1 to ${MAX_LEVELS} panels.`);
  // (it goes forward from its front)
  const site = siteOf(a, command, 180);
  await clearSite(c, a, site, deep, wide);
  const dir = [Math.cos(site.yaw * D2R), Math.sin(site.yaw * D2R)], half = [deep / 2, wide / 2];
  const spots = gridIn([[-half[0], -half[1]], [half[0], half[1]]], Math.max(2, Math.max(wide, deep) / 24), () => true).map(([u, v]) => [site.x + u * dir[0] - v * dir[1], site.y + u * dir[1] + v * dir[0]]);
  if (site.z === null) site.z = await floorOver(c, a, spots); else await c.land.load(spots, 4, c.job);
  const got = await pumped(make({ models: app.models, gd: app.gd, game: app.project.mode === 'sp', origin: { x: site.x - ahead * dir[0], y: site.y - ahead * dir[1], z: site.z + 0.2, yaw: site.yaw }, ground: () => null }), c.job);
  if (!got.items.length) throw new AiError(`${command}: nothing could be made with this.`);
  if (got.items.length > MOST_ROWS) throw new AiError(`${command}: that would be ${got.items.length} pieces, and a proposal has up to ${MOST_ROWS}. Make it smaller or lower.`);
  const m = new THREE.Matrix4().makeRotationZ(site.yaw * D2R).setPosition(site.x, site.y, site.z);
  await inTheWay(c, [-half[0], -half[1], 0.5, half[0], half[1], 3], m, null, a, site);
  const group = { id: newGroupId(), name: a.name || freeName(c.p, nameOf) }, own = Object.fromEntries(['world', 'interior'].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
  const out = c.add(got.items.map(it => ({ kind: 'objects', ...it, ...own, group })));
  c.trust(out);
  c.note(`${JSON.stringify(group.name)}: ${num(wide, 1)} x ${num(deep, 1)} m, floor at z ${num(site.z + 0.2)}, middle ${num(site.x)}, ${num(site.y)}. Made and checked by the builder.`);
  return out;
}
const FLOORING = LOOK + '|none';

COMMANDS.maze = {
  about: 'builds a maze with an entrance and an exit',
  args: { cells: ['any', `[width, depth] in cells of 3.2 m, 3 to ${MAX_MAZE} (8, 8)`], ...PLACE, height: ['whole', `walls, in panels of 3.5 m, 1 to ${MAX_LEVELS} (1)`], shortcuts: ['number', '0 (one way only) to 100'], walls: [LOOK, ''], flooring: [FLOORING, ''], roof: ['yes', '(false)'], ...MORE, seed: SEED },
  run(c, a) {
    const cells = [].concat(fitArg('xy', a.cells) ?? 8).map(Number), cols = Math.round(cells[0]), rows = Math.round(cells[1] ?? cells[0]);
    if (![cols, rows].every(v => v >= 3 && v <= MAX_MAZE)) throw new AiError(`maze: cells must be [width, depth], 3 to ${MAX_MAZE}.`);
    if (a.shortcuts !== undefined && !(a.shortcuts >= 0 && a.shortcuts <= 100)) throw new AiError('maze: shortcuts goes from 0 to 100.');
    const f = a.flooring === 'none' ? -1 : Math.max(0, LOOKS.indexOf(a.flooring || 'concrete'));
    return structure(c, a, 'maze', (env) => generateMaze({ cols, rows, levels: a.height || 1, shortcuts: a.shortcuts || 0, wallStyle: LOOKS.indexOf(a.walls || 'concrete'), floorStyle: f, ceiling: !!a.roof, seed: a.seed || newSeed() }, env), cols * 2 * UNIT, rows * 2 * UNIT, rows * UNIT, k => t('Labirinto {0}', k));
  },
};
COMMANDS.arena = {
  about: 'builds an arena or a closed ground: a round or square floor with a wall around',
  args: { shape: ['round|square', '(round)'], size: ['number!', 'how wide, 10 to 500 m'], ...PLACE, height: ['whole', `the wall, in panels of 3.5 m, 1 to ${MAX_LEVELS} (1)`], walls: [LOOK, ''], flooring: [FLOORING, ''], roof: ['yes', '(false)'], ...MORE },
  run(c, a) {
    if (!(a.size >= 10 && a.size <= 500)) throw new AiError('arena: size goes from 10 to 500 m.');
    const round = a.shape !== 'square', n = Math.max(5, Math.round(Math.PI * a.size / 9.63)), half = round ? 9.63 / (2 * Math.tan(Math.PI / n)) : Math.max(6, Math.round(a.size / UNIT)) * UNIT / 2;
    return structure(c, a, 'arena', (env) => generateMap({ shape: a.shape || 'round', size: a.size, levels: a.height || 1, wallStyle: LOOKS.indexOf(a.walls || 'concrete'), floorStyle: Math.max(0, LOOKS.indexOf(a.flooring || 'concrete')), floor: a.flooring !== 'none', ceiling: !!a.roof, seed: 1 }, env), half * 2, half * 2, half + 2, k => t('Arena {0}', k));
  },
};

// The plan of a construction, as `rooms` takes it (query_map what "plan")
export function planText(p, uids) {
  const { an, plan, frame } = builtOf({ p }, uids, 'plan'), one = (v) => +num(v, 3), model = plan.mode === 'model', lists = plan.stories.map((st, level) => ({ st, level: level || undefined }));
  const rooms = lists.flatMap(({ st, level }) => st.rooms.map(r => ({ id: r.id, type: Object.keys(KINDS).find(k => KINDS[k] === r.type), level, corners: r.pts.map(q => q.map(one)), walls: sayFin(r.fin.in), flooring: sayFin(r.fin.floor), ceiling: sayFin(r.fin.ceil), outside: sayFin(r.fin.out), baseboard: model && plan.base ? sayFin(r.fin.base) : undefined })));
  const openings = lists.flatMap(({ st, level }) => st.open.map(o => {
    const pts = st.rooms.find(r => r.id === o.room).pts, q = pts[o.edge % pts.length], d = sub(pts[(o.edge + 1) % pts.length], q), l = len(d) || 1, size = RP.openingSize(plan, o);
    return { kind: o.kind === 'gap' ? 'passage' : o.kind, at: [one(q[0] + d[0] * o.d / l), one(q[1] + d[1] * o.d / l)], level, ...(model || o.kind === 'gap' ? { w: one(size.w) } : {}), ...(model && o.kind !== 'gap' ? { h: one(size.h), sill: o.kind === 'window' ? one(size.sill) : undefined } : {}) };
  }));
  const stairs = lists.flatMap(({ st, level }) => st.stairs.map(s => ({ at: [one(s.x), one(s.y)], rz: s.a, level, ...(model ? { w: s.w, length: s.run } : {}) })));
  const all = { rooms, openings, ...(stairs.length ? { stairs } : {}), ...(plan.ceil ? {} : { roof: false }), ...(model ? { made: 'model', height: plan.h, thickness: plan.t, glass: plan.glass, baseboard: plan.base, shade: plan.shade ? { strength: plan.shade.strength, sun: plan.shade.sun, az: plan.shade.az, el: plan.shade.el } : false } : {}) };
  return `Construction ${JSON.stringify(an.group.name)} (${an.uid}), floor at z ${num(frame.z)}, ${plan.furn ? 'furnished, ' : ''}its plan (as rooms takes it; to change it: rooms with replace "${an.uid}" and the whole plan, with the changes):\n${JSON.stringify(all)}`;
}
