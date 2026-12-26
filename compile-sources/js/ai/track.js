// SPDX-License-Identifier: MPL-2.0
// The pieces that join by their ends (tracks, ramps, tubes, pipes), laid by the AI one after the other: it says which piece and which way, and the places are
// the ones of the automatic snap of the editor (editor/roadSnap.js).
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { newGroupId } from '../editor/project.js';
import { freeName } from '../editor/builtNames.js';
import { isRoadSnappable, rampOf, readRoad, roadCandidates, roadSnap, roadSockets, tubeSupports } from '../editor/roadSnap.js';
import { MROAD_LIGHT_MODELS, MROAD_LIGHTS } from '../world/roadMRoad.js';
import { isRoadModel, isTubeModel, ROAD_PIPE_IDS, ROAD_SAMP_IDS, ROAD_TUBE_IDS, ROAD_VANILLA_IDS, TUBE_EXTRAS } from '../world/roadPieces.js';
import { AiError } from './link.js';
import { boxOf, checkArgs, COMMANDS, loadModels, pick, whereOf } from './commands.js';
import { matrixOf } from './land.js';
import { num } from './query.js';

const R2D = 180 / Math.PI, D2R = Math.PI / 180, r4 = (v) => Math.round(v * 1e4) / 1e4, MOST_PIECES = 200, REACH = 1.5;       // REACH: m, the ends of two pieces that are joined
const LIGHTS = ['white', 'red', 'green', 'blue'], TUBE_LIGHT = 19672;

// The ends of a piece where it stands: [{ at, dir (out of the piece), m (its frame: +Y goes out, +Z up), rim (round: the next piece may be turned about it) }]
const endOf = (m, rim) => ({ m, rim, at: new THREE.Vector3().setFromMatrixPosition(m), dir: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize() });
function endsOf(o) {
  const m = matrixOf(o), list = (roadSockets(o.model) || []).map(s => endOf(m.clone().multiply(s.m), s.kind === 'rim')), ramp = list.length === 2 && rampOf(o.model);
  if (!ramp) return list;
  // (the ends of a ramp are at its foot: which of them is the high one, and how high, is what its slope says. hi: it is the high one; top: where its edge is)
  const [lo, hi] = [ramp.lo, ramp.hi].map(v => v.clone().applyMatrix4(m)), far = (e, v) => Math.hypot(e.at.x - v.x, e.at.y - v.y), first = far(list[0], hi) + far(list[1], lo) < far(list[0], lo) + far(list[1], hi);
  return list.map((e, i) => ({ ...e, hi: (i === 0) === first, top: (i === 0) === first ? hi : lo }));
}
const levelOf = (e) => (e.top || e.at).z;
const itemAt = (model, pos, rot) => ({ kind: 'objects', model, x: r4(pos.x), y: r4(pos.y), z: r4(pos.z), rx: r4(rot[0]), ry: r4(rot[1]), rz: r4(rot[2]) });
const itemOf = (model, c) => itemAt(model, c.pos, c.rot);
const heading = (d) => (Math.atan2(-d.x, d.y) * R2D + 360) % 360, slope = (d) => Math.asin(Math.max(-1, Math.min(1, d.z))) * R2D;

// The places of a piece with each of its ends on the end `open`, by the frames of the ends; a round one also turned a quarter, a half and three quarters
const FLIP = new THREE.Matrix4().makeRotationZ(Math.PI);
function byEnds(open, model) {
  const out = [], q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3();
  for (const s of roadSockets(model) || []) for (const roll of s.kind === 'rim' && open.rim ? [0, 90, 180, 270] : [0]) {
    open.m.clone().multiply(FLIP).multiply(new THREE.Matrix4().makeRotationY(roll * D2R)).multiply(s.m.clone().invert()).decompose(pos, q, one);
    const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
    out.push({ item: itemAt(model, pos, [e.x * R2D, e.y * R2D, e.z * R2D]), pen: 0 });
  }
  return out;
}
// Where a piece may go at the end `open` (of the piece q, or of none: the start of a track): [{ item, exits, turn (degrees to the left), side (m to the left),
// climb (degrees up), rise (m), pen }]
function placesAt(q, open, model) {
  const from = { model, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, out = [], flat = new THREE.Vector3(-open.dir.y, open.dir.x, 0).normalize();
  for (const c of [...(q ? [...roadCandidates(from, q), ...roadCandidates(from, q, true)].map(c => ({ item: itemOf(model, c), pen: c.pen || 0, ramp: c.ramp })) : []), ...(!q || open.rim ? byEnds(open, model) : [])]) {
    const ends = endsOf(c.item);
    if (!ends.length) continue;
    // (two ramps join slope on slope, by the edges of the slopes and not by the ends)
    const near = c.ramp ? ends.find(e => e.hi === (c.ramp === 'down')) : ends.reduce((a, b) => (b.at.distanceTo(open.at) < a.at.distanceTo(open.at) ? b : a));
    if (!near || (c.ramp ? open.hi !== (c.ramp === 'up') : near.at.distanceTo(open.at) > REACH || near.dir.dot(open.dir) > -0.7)) continue;
    if (out.some(o => { const a = matrixOf(o.item).elements, b = matrixOf(c.item).elements; return a.every((v, i) => Math.abs(v - b[i]) < (i > 11 ? 0.05 : 0.01)); })) continue;
    // (the frames of one end of a tube are several: the ways it may be turned)
    const exits = ends.filter(e => e.at.distanceTo(near.at) > 0.5), exit = exits[0], way = exit ? exit.at.clone().sub(open.at) : new THREE.Vector3(), rise = exit ? levelOf(exit) - levelOf(near) : 0;
    let turn = exit ? (heading(exit.dir) - heading(open.dir) + 540) % 360 - 180 : 0;
    const side = way.dot(flat);
    if (Math.abs(turn) > 170) turn = Math.abs(side) < 1 ? 0 : 180 * Math.sign(side);                        // (it comes back: beside, or over or under itself)
    out.push({ item: c.item, exits, turn, side, climb: exit ? slope(exit.dir) - slope(open.dir) : 0, rise, pen: c.pen });
  }
  return out;
}
const aside = (p) => (Math.abs(p.turn) > 3 ? p.turn : Math.abs(p.side) > 1 ? p.side : 0);
const WAYS = {
  // (a ramp goes up when nothing else is said)
  ahead: { is: () => true, cost: (p) => Math.abs(p.turn) + Math.abs(p.climb) + Math.abs(p.side) + p.pen * 3 + (p.rise < -0.3 ? 8 : 0) },
  left: { is: (p) => aside(p) > 0, cost: (p) => Math.abs(p.climb) + Math.abs(p.rise) + p.pen * 3 },
  right: { is: (p) => aside(p) < 0, cost: (p) => Math.abs(p.climb) + Math.abs(p.rise) + p.pen * 3 },
  up: { is: (p) => p.climb > 3 || p.rise > 1, cost: (p) => Math.abs(p.turn) + Math.abs(p.side) + p.pen * 3 },
  down: { is: (p) => p.climb < -3 || p.rise < -1, cost: (p) => Math.abs(p.turn) + Math.abs(p.side) + p.pen * 3 },
};
function follow(q, open, model, way, i) {
  const all = placesAt(q, open, model), good = all.filter(WAYS[way].is).sort((a, b) => WAYS[way].cost(a) - WAYS[way].cost(b));
  if (!all.length) throw new AiError(`track, piece ${i}: ${model} does not join ${q?.model ?? 'it'}.`);
  if (!good.length) throw new AiError(`track, piece ${i}: ${q ? `after ${q.model}, ` : ''}${model} does not go ${way}. It goes: ${Object.keys(WAYS).filter(k => k !== 'ahead' && all.some(WAYS[k].is)).join(', ') || 'only ahead'}.`);
  return good[0];
}

const extrasOf = (o, supports, lights) => {
  const out = [], points = MROAD_LIGHTS[o.model];
  if (supports && isTubeModel(o.model)) out.push(...tubeSupports(o).map(s => ({ kind: 'objects', ...s })));
  if (lights && points) { const m = matrixOf(o); for (const p of points) { const v = new THREE.Vector3(...p).applyMatrix4(m); out.push({ kind: 'objects', model: MROAD_LIGHT_MODELS[LIGHTS.indexOf(lights)], x: r4(v.x), y: r4(v.y), z: r4(v.z), rx: 0, ry: 0, rz: 0 }); } }
  if (lights && isTubeModel(o.model)) { const c = roadCandidates({ model: TUBE_LIGHT, x: 0, y: 0, z: 0 }, o)[0]; if (c) out.push(itemOf(TUBE_LIGHT, c)); }
  return out;
};

COMMANDS.track = {
  about: 'lays tracks, stunt roads, ramps, tubes and pipes one after the other, each joined exactly to the end of the one before; or joins pieces that are there',
  args: {
    pieces: ['list', '[{ "model": 18788, "count": 3 }, { "model": 18795, "way": "left" }, ...]. way: ahead, left, right, up or down, as seen by who comes along the track'],
    at: ['xy', 'where the track starts: the middle of its first end; with z, at that height (a track may go in the air, over what is there)'], rz: ['number', 'the way it goes from there: 0 north, 90 west (0)'],
    after: ['items', 'or the piece that is there, which it goes after'], toward: ['xy', 'after: by its end nearest to this place (its free end)'],
    supports: ['yes', 'tubes: the poles under them'], lights: [LIGHTS.join('|'), 'lights along the stunt roads (18788 to 18801), and the one of the tubes'], name: ['text', 'of the group they make'],
    join: ['items', 'instead of pieces: pieces that are there, and lights and covers, each to the nearest place where it fits another one'], distance: ['number', 'join: how far that may be, 1 to 30 m (8)'],
  },
  more: async () => 'The pieces of this game:\n' + [['stunt roads, loops, tunnels', ROAD_SAMP_IDS], ['tubes', ROAD_TUBE_IDS], ['pipes', ROAD_PIPE_IDS], ['ramps of the game', ROAD_VANILLA_IDS]]
    .map(([n, ids]) => [n, ids.filter(i => app.gd.models.has(i))]).filter(e => e[1].length).map(([n, ids]) => `  ${n}: ${ids.map(i => `${i} ${app.gd.models.get(i).model}`).join(', ')}`).join('\n'),
  async run(c, a) {
    if (!a.pieces === !a.join) throw new AiError('track: say pieces or join (one of them).');
    if (a.join) {
      const dist = a.distance ?? 8, uids = pick(c, a.join), no = [], done = [];
      if (!(dist >= 1 && dist <= 30)) throw new AiError('track: distance goes from 1 to 30 m.');
      for (const u of uids) { const o = c.p.find(u); if (c.p.kindOf(u) !== 'objects' || !isRoadSnappable(o.model) || o.attach?.to) throw new AiError(`track: ${u} is not a piece that joins others.`); }
      for (const u of uids) {
        const o = c.p.find(u), others = c.p.objects.filter(q => q !== o && !q.attach?.to && isRoadModel(q.model) && Math.hypot(q.x - o.x, q.y - o.y) < 160), ids = [...new Set([o, ...others].map(q => q.model))];
        await loadModels(ids, c.job, true);
        await readRoad(app.models, ids);
        const hit = roadSnap(o, others, dist);
        if (!hit) { no.push(u); continue; }
        const { kind, model, ...to } = itemOf(o.model, hit);
        c.p.updateItems('track', [u], (q) => Object.assign(q, to, { lean: null }));
        done.push(u);
      }
      if (!done.length) throw new AiError(`track: no piece within ${dist} m has a free end for ${uids.length > 1 ? 'them' : 'it'}.`);
      if (no.length) c.note(`no place within ${dist} m for ${no.join(', ')}`);
      return done;
    }
    const list = [];
    for (const [i, p] of a.pieces.entries()) {
      checkArgs(`track, piece ${i + 1}`, { model: ['model!', 'number'], count: ['whole', ''], way: [Object.keys(WAYS).join('|'), ''] }, p);
      if (!isRoadModel(p.model) || TUBE_EXTRAS.includes(p.model)) throw new AiError(`track, piece ${i + 1}: ${p.model} is not a piece that joins others. find_commands with names ["track"] lists them.`);
      if (!((p.count ?? 1) >= 1)) throw new AiError(`track, piece ${i + 1}: count is 1 or more.`);
      if ((p.count ?? 1) > MOST_PIECES) throw new AiError(`track, piece ${i + 1}: 1 to ${MOST_PIECES} pieces at a time.`);
      for (let k = 0; k < (p.count ?? 1); k++) list.push({ model: p.model, way: p.way || 'ahead', i: i + 1 });
    }
    if (!list.length || list.length > MOST_PIECES) throw new AiError(`track: 1 to ${MOST_PIECES} pieces at a time. after continues a track.`);
    if (a.after && a.at) throw new AiError('track: say at or after (one of them).');
    const first = a.after ? c.p.find(pick(c, a.after)[0]) : null, ids = [...new Set([...list.map(p => p.model), ...(first ? [first.model] : [])])];
    await loadModels(ids, c.job, true);
    if (a.lights || a.supports) await loadModels([...(a.supports ? [19670, 19671] : []), ...(a.lights ? [MROAD_LIGHT_MODELS[LIGHTS.indexOf(a.lights)], TUBE_LIGHT] : [])].filter(i => app.gd.models.has(i)), c.job, true);
    await readRoad(app.models, ids);
    const bad = ids.find(i => !roadSockets(i)?.length);
    if (bad) throw new AiError(`track: the ends of ${bad} are not known. Place it by hand with add_objects, and join it.`);
    const made = [];
    let last, open;
    if (first) {
      if (!isRoadModel(first.model)) throw new AiError(`track: ${first.uid} is not a piece that joins others.`);
      const others = c.p.objects.filter(o => o !== first && isRoadModel(o.model) && Math.hypot(o.x - first.x, o.y - first.y, o.z - first.z) < 160);
      const near = [...new Set(others.map(o => o.model))];
      await loadModels(near, c.job, true);
      await readRoad(app.models, near);
      const taken = others.flatMap(endsOf), free = endsOf(first).filter(e => !taken.some(t => t.at.distanceTo(e.at) < REACH));
      if (!free.length) throw new AiError(`track: both ends of ${first.uid} are taken.`);
      open = a.toward ? free.reduce((x, y) => (Math.hypot(y.at.x - a.toward[0], y.at.y - a.toward[1]) < Math.hypot(x.at.x - a.toward[0], x.at.y - a.toward[1]) ? y : x)) : free[0];
      last = first;
    } else {
      // the first piece: as if a piece before it ended on the point, level, looking to rz
      const w = whereOf(a, 'track'), { model, way, i } = list.shift(), good = follow(null, endOf(new THREE.Matrix4().makeRotationZ((a.rz || 0) * D2R).setPosition(w.x, w.y, w.z ?? 0), true), model, way, i);
      if (w.z === null) {
        await c.land.load([[w.x, w.y]], 60, c.job);
        const g = c.land.at(w.x, w.y);
        if (!g) throw new AiError('track: there is no ground there. Give at a height: [x, y, z].');
        const dz = r4(g.z - boxOf(model).clone().applyMatrix4(matrixOf(good.item)).min.z);
        good.item.z = r4(good.item.z + dz);
        good.exits = endsOf(good.item).filter(e => good.exits.some(x => x.dir.dot(e.dir) > 0.99 && Math.hypot(x.at.x - e.at.x, x.at.y - e.at.y) < 0.1));
      }
      made.push(good.item);
      last = good.item; open = good.exits[0];
    }
    for (const p of list) {
      if (!open) throw new AiError(`track, piece ${p.i}: ${last.model} before it has no other end.`);
      const n = follow(last, open, p.model, p.way, p.i);
      made.push(n.item);
      last = n.item; open = n.exits[0];
    }
    const all = made.flatMap(o => [o, ...extrasOf(o, a.supports, a.lights)]), group = all.length > 1 ? { id: newGroupId(), name: freeName(c.p, a.name?.trim().slice(0, 60) || t('Pista ({0} peças)', all.length)) } : null;
    if (open) c.note(`it ends at [${num(open.at.x)}, ${num(open.at.y)}, ${num(levelOf(open))}], going to ${num(heading(open.dir), 0)} degrees, ${num(slope(open.dir), 0)} degrees up. after continues it`);
    return c.add(all.map(o => ({ ...o, group })));
  },
};
