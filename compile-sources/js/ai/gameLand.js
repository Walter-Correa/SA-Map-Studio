// SPDX-License-Identifier: MPL-2.0
// The land of the game in the Singleplayer, for the AI: the streets and sidewalks the traffic follows, the water and the ground vegetation. Each change goes
// through what the tools of the editor use (editor/trafficEdit.js, editor/waterEdit.js, editor/vegRemovals.js), over the draft.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { emptyTraffic, footOn, keyOf, loadNet, MAX_LANES, trafficCount } from '../editor/trafficNet.js';
import { surfaceNear, wayOf, wayOfPieces } from '../editor/trafficWay.js';
import { bringBack, bringBackIn, chainsOf, fitTo, joinEnds, joinPoints, lanesOf, makeStreet, mergePoints, orient, pointsOf, polePlaces, POLE, POLES, polesNear, putWalks, setLanes, setLight, settle, STREET, streetsOf, takeAway, tooFull,
  withoutWalks } from '../editor/trafficEdit.js';
import { makeWater } from '../editor/project.js';
import { asJson } from './fields.js';
import * as W from '../editor/waterEdit.js';
import { cleanOutline, countWater, EDGE, even, GRID, LIMITS, outlineOk, overLimits, rectOf, resolveWater, waterBox, WAVES } from '../editor/waterModel.js';
import { findBasin } from '../editor/waterFill.js';
import { removalOfPlants } from '../editor/vegRemovals.js';
import { iplQuaternion } from '../world/models.js';
import { ACTIONS } from './actions.js';
import { boxOf, COMMANDS, loadModels } from './commands.js';
import { hiddenIn, seen, shutOf } from './draft.js';
import { Land, matrixOf, readBoxes } from './land.js';
import { AiError, rest } from './link.js';
import { boundsOf, inside, num, placeAsked, quoted } from './query.js';

const R2D = 180 / Math.PI;
export const listOf = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
export const at3 = (q) => `[${num(q.x, 1)}, ${num(q.y, 1)}, ${num(q.z, 1)}]`;
export const say = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// A value between two numbers (undefined: not said), and an object with these keys alone
export function within(v, lo, hi, what, whole = false) {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (whole && !Number.isInteger(v))) throw new AiError(`${what} is a ${whole ? 'whole ' : ''}number from ${lo} to ${hi}.`);
  return v;
}
export function keysOf(o, keys, what) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new AiError(`${what} is { ${keys.join(', ')} }, with what changes.`);
  const odd = Object.keys(o).find(k => !keys.includes(k));
  if (odd) throw new AiError(`${what} has no "${odd}". It takes: ${keys.join(', ')}.`);
  return o;
}
// The place a command says (or the marked one), as a test: has(x, y)
export function placeOf(a, name, radius) {
  if (!a.area && !a.at && a.radius) throw new AiError(`${name}: radius goes with at.`);
  const pl = placeAsked(a, radius);
  return { ...pl, has: pl.area ? (x, y) => inside(pl.area, x, y) : (x, y) => Math.hypot(x - pl.x, y - pl.y) <= pl.r };
}
const xyOf = (v, what) => { if (!Array.isArray(v) || v.length < 2 || !v.every(Number.isFinite)) throw new AiError(`${what} is [x, y].`); return v; };

// ------------------------------------------------------------------------------------------------ the streets
const KIND = { street: 'car', sidewalk: 'ped', boat: 'boat' }, WORD = { car: 'street', ped: 'sidewalk', boat: 'boat route' };
const NEAR = 15;                                  // m: how far from the place said a street still is the one meant
const FIT_PART = 300;                             // stretches laid on the ground at a time

// The streets as this project leaves them. The points of the game are the ones the editor read (they are many), and only the changes are its own
// (p.trafficNet: the ones of a file the user opened, trafficFile.js)
async function netOf(p) {
  const shared = p.trafficNet || await loadNet(app.gd).catch(() => null);
  if (!shared) throw new AiError('The files of the streets of the game could not be read.');
  const net = Object.create(shared);
  net.setDiff(p.traffic);
  return net;
}
const foreign = (p, net) => trafficCount(p.traffic) > 0 && !!p.traffic.base && p.traffic.base !== net.print;
async function changing(c, name) {
  const net = await netOf(c.p);
  if (foreign(c.p, net)) throw new AiError(`${name}: the streets this project changed were made over other traffic files (of a mod). They can only go back to the game's: change_streets with do "reset_all".`);
  c.p.traffic.base ||= net.print;
  return net;
}
function done(c, net, name) {
  if (!trafficCount(c.p.traffic)) c.p.traffic.base = '';
  if (tooFull(net)) throw new AiError(`${name}: it does not fit. This region of the map already has all the stretches of street the game takes (1024 in 750 m). Use fewer points, or take streets away there.`);
  return [];
}
// The ground the points of the streets go on: the first surface from a little over z down
const groundOf = (land) => (x, y, z) => land.surfaces(x, y, z + 3, Math.min(z, 0) - 300).find(s => !s.tree)?.z ?? null;
// (an id never looks like a number: "p12.340")
const shown = (id) => (/^\d/.test(id) ? 'p' + id : id), keyShown = (key) => key.split('|').map(shown).join('|');
const idOf = (s) => String(s).trim().replace(/^p(?=\d)/, '');
const wordsOf = (v) => listOf(typeof v === 'string' ? v.trim().startsWith('[') ? asJson(v, 'The list') : v.split(/[\s,]+/).filter(Boolean) : v);
const lengthOf = (net, key) => { const l = net.link(key), a = net.node(l.a), b = net.node(l.b); return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); };
const middleOf = (net, l) => { const a = net.node(l.a), b = net.node(l.b); return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
const everyKey = (net) => { const out = new Set(); for (const n of net.everyNode()) for (const l of net.linksOf(n.id)) out.add(l.key); return out; };

// What the arguments say of the streets: { nodes, links } (Sets of ids and keys)
function picked(net, a, name) {
  const nodes = new Set(), links = new Set(), type = KIND[a.kind] || null, fits = (id) => !type || net.node(id).type === type;
  if (a.streets !== undefined && a.streets !== null) {
    const lost = [];
    for (const s of wordsOf(a.streets)) {
      const [u, v] = String(s).split('|').map(idOf);
      if (v === undefined) { if (net.node(u)) nodes.add(u); else lost.push(s); } else if (net.link(keyOf(u, v))) links.add(keyOf(u, v)); else lost.push(s);
    }
    if (lost.length) throw new AiError(`${name}: there is no point or stretch ${lost.slice(0, 5).join(', ')}. They come from game_streets: "p12.340" is a point, and "p12.340|p12.341" the stretch between two that follow one another.${lost.some(q => String(q).split('|').every(k => net.baseNodes.has(idOf(k)))) ? ' The ones the project took away come back with do "restore" and at or area.' : ''}`);
  } else if (a.all) for (const k of everyKey(net)) { if (fits(net.link(k).a)) links.add(k); }
  else {
    const pl = placeOf(a, name, 0);
    if (pl.r > 0 || pl.area) {
      for (const l of net.linksNear({ x: pl.x - pl.r, y: pl.y - pl.r }, { x: pl.x + pl.r, y: pl.y + pl.r }, 0, type)) if (pl.has(...middleOf(net, l))) links.add(l.key);
      for (const n of net.nodesNear(pl.x, pl.y, pl.r, type)) if (pl.has(n.x, n.y)) nodes.add(n.id);
    } else {
      const far = (p) => p.d + (pl.z === null ? 0 : Math.max(0, Math.abs(p.z - pl.z) - 3));
      const l = net.linksNear(pl, pl, NEAR, type).map(x => ({ x, d: far(footOn({ z: 0, ...pl }, net.node(x.a), net.node(x.b))) })).filter(h => h.d < NEAR).sort((u, v) => u.d - v.d)[0];
      const n = net.nodesNear(pl.x, pl.y, NEAR, type).map(x => ({ x, d: far({ d: Math.hypot(x.x - pl.x, x.y - pl.y), z: x.z }) })).sort((u, v) => u.d - v.d)[0];
      if (l) links.add(l.x.key);
      if (n) nodes.add(n.x.id);
    }
  }
  if (a.whole) for (const k of [...links, ...(links.size ? [] : streetsOf(net, [...nodes]))]) for (const x of net.street(k).links) links.add(x);
  return { nodes, links };
}

const ROAD_ARGS = {
  highway: ['yes', 'the cars go faster (false)'], parking: ['yes', 'the scripts of the game leave parked cars there (false)'],
  police: ['yes', 'the police may close it with a road block (false)'],
  amount: ['whole', 'how many cars or people: 15 normal, 7 few, 1 almost none (15)'],
};
COMMANDS.add_street = {
  about: 'makes a street for the traffic of the game (the way the cars, the people or the boats follow, not its asphalt), which joins the streets it touches and crosses', only: 'sp',
  args: { points: ['points', 'the middle of the street, in the order of its lanes; without z, on the ground'], along: ['items', 'or the road pieces of the project it follows'],
    kind: ['street|sidewalk|boat', 'street'],
    lanes: ['whole', '0 to 3 lanes that go from the first point to the last (1)'], back: ['whole', '0 to 3 lanes the other way (1); 0: one way'],
    divider: ['number', 'm between the two ways (0)'], curve: ['yes', 'smooth bends (true)'],
    sidewalks: ['yes', 'also makes a sidewalk on both sides, for the people (true)'], ...ROAD_ARGS, crossing: ['yes', 'a junction where it crosses other streets (true)'],
    join: ['yes', 'its ends join a street within 9 m (true)'] },
  async run(c, a) {
    if (!a.points === !a.along) throw new AiError('add_street: say points or along (one of them).');
    const net = await changing(c, 'add_street'), type = KIND[a.kind || 'street'], boat = type === 'boat', land = c.land;
    const o = { ...STREET, type, go: within(a.lanes, 0, MAX_LANES, 'lanes', true) ?? 1, back: within(a.back, 0, MAX_LANES, 'back', true) ?? 1, mid: type === 'car' ? within(a.divider, 0, 31, 'divider') ?? 0 : 0, curve: a.curve ?? true,
      walk: type === 'car' && (a.sidewalks ?? true), cross: a.crossing ?? true, amount: within(a.amount, 0, 15, 'amount', true) ?? 15 };
    if (type === 'car') Object.assign(o, { highway: !!a.highway, parking: !!a.parking, police: !!a.police });
    if (!o.go && !o.back) throw new AiError('add_street: a street has at least one lane.');
    let marks;
    if (a.along) {
      if (type !== 'car') throw new AiError('add_street: along makes a street of cars.');
      const way = await alongPieces(c, a.along);
      marks = way.marks;
      if (a.lanes === undefined && a.back === undefined) { const n = lanesOf(way.width, o); if (n) o.go = o.back = n; }
      if (way.left) c.note(`${say(way.left, 'piece was', 'pieces were')} left out: not in the same line.`);
    } else {
      await land.load(a.points, 60, c.job);
      marks = a.points.map(([x, y, z], i) => {
        const g = boat ? land.level(x, y, z ?? 1000) : z !== undefined ? z : land.at(x, y)?.z;
        if (g === null || g === undefined) throw new AiError(`add_street: point ${i + 1}, ${JSON.stringify([x, y])}, has no ${boat ? 'water' : 'ground'}.`);
        return { x, y, z: g };
      });
    }
    // (a curve leaves the straight line between its points: the land around all of it is read)
    const box = boundsOf(marks.map(m => [m.x, m.y])), all = [];
    for (let i = 1; i < marks.length; i++) {
      const p = marks[i - 1], q = marks[i], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 60));
      for (let k = 0; k <= n; k++) all.push([p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n]);
    }
    if (Math.max(Math.abs(box.x0), Math.abs(box.x1), Math.abs(box.y0), Math.abs(box.y1)) > 3990) throw new AiError('add_street: the streets of the game go up to 4000 m from the middle of the map.');
    await land.load(all, 100, c.job);
    if (a.join ?? true) joinEnds(net, marks, type);
    const ground = groundOf(land), ed = Object.create(app.editor, { vp: { value: { water: { levelUnder: (x, y, z) => land.level(x, y, z) } } } });
    const way = wayOf(ed, marks, { curve: o.curve, water: boat, ground }).map(p => ({ ...p })), ends = [marks[0], marks[marks.length - 1]].filter(m => m.id || m.link).length;
    for (const p of way) { const bad = !p.id && !p.link && wrongPlace(land, type, p); if (bad) throw new AiError(`add_street: ${bad} at ${at3(p)}. Take the points out of there.`); }
    const { made, why } = makeStreet(net, way, o, ground);
    if (why) throw new AiError(why === 'ways' ? 'add_street: one of its points is a junction with all the streets it takes (8). Begin it at another point.' : 'add_street: the points are too near one another.');
    const out = done(c, net, 'add_street'), len = made.slice(1).reduce((s, id, i) => s + (net.between(made[i], id) ? lengthOf(net, keyOf(made[i], id)) : 0), 0);
    c.note(`a ${WORD[type]} of ${Math.round(len)} m, ${say(made.length, 'point', 'points')}, lanes ${o.go}+${o.back}${o.walk ? ', with sidewalks' : ''}. ${['No end joins', 'One end joins', 'Both ends join'][ends]} another ${WORD[type]}. It goes ${made.slice(0, 3).map(shown).join(', ')}${made.length > 3 ? ` ... ${shown(made.at(-1))}` : ''}.`);
    return out;
  },
};
// Boats go only on the water, and streets and sidewalks only on land (a bridge is land; less than half a metre of water, too), as the panel asks for
function wrongPlace(land, type, p) {
  const g = land.at(p.x, p.y, p.z + 0.5);
  if (!g) return '';
  const wet = g.kind === 'water' || (g.water !== undefined && g.water - g.z > 0.5);
  return wet === (type === 'boat') ? '' : type === 'boat' ? 'a boat route only goes on water, and it is land' : 'streets and sidewalks only go on land, and it is water';
}
// The line of road pieces of the draft (they may not be on the map yet, so they are put together apart)
async function alongPieces(c, v) {
  const items = c.pick(v).map(u => c.p.find(u)).filter(o => c.p.kindOf(o.uid) === 'objects');
  await loadModels(items.map(o => o.model), c.job);
  const nodes = new Map(items.map(o => {
    const g = new THREE.Group(), m = app.models.instantiate(o.model);
    if (m) g.add(m);
    matrixOf(o).decompose(g.position, g.quaternion, g.scale);
    g.updateMatrixWorld(true);
    return [o.uid, g];
  }));
  const ed = Object.create(app.editor, { nodes: { value: nodes }, pickTargets: { value: () => [] } }), way = await wayOfPieces(ed, items);
  if (!way) throw new AiError('add_street: no street was found in these pieces. They have to be road pieces of the game, one after the other.');
  await c.land.load(way.marks.map(m => [m.x, m.y]), 60, c.job);
  const g = groundOf(c.land);
  for (const m of way.marks) { const z = surfaceNear(g, m.x, m.y, m.z); if (z !== null && Math.abs(z - m.z) < 3) m.z = z; }
  return way;
}

const DO = 'set|delete|fit|sidewalks|turn_round|add_point|remove_point|move|join|merge|separate|lights|restore|reset_all';
const SET = ['lanes', 'back', 'divider', 'highway', 'parking', 'police', 'amount', 'closed'];
COMMANDS.change_streets = {
  about: 'changes, takes away or brings back the streets, sidewalks and boat routes of the traffic: the ones of the game and the ones of the project. See them first with game_streets',
  only: 'sp',
  args: {
    do: [DO + '!', 'set: what they have. delete: no traffic goes there any more. fit: their points go onto the surface, with new ones on the hills (after terrain changed, or with new roads over them). sidewalks: on both sides of streets that have none. turn_round: of a one way street. '
      + 'add_point: in the middle of each stretch; remove_point: the street goes on straight. move: points, with by or to. join: 2 points, with a stretch between them; merge: points become one; separate: each street of a junction gets an end of its own. '
      + 'lights: traffic lights at junctions, with their poles. restore: back to the ones of the game there, without the new ones. reset_all: all the traffic of the game as it was'],
    streets: ['any', 'the ids of points and stretches, of game_streets'], at: ['xy', 'or the nearest one to this place; with radius, all the ones there'], radius: ['number', 'm'],
    area: ['area', 'or the ones in it'], all: ['yes', 'or all of the map (fit, set)'],
    kind: ['street|sidewalk|boat', 'only these'], whole: ['yes', 'the whole street of each stretch, up to the next junctions'],
    set: ['any', '{ lanes, back (0 to 3 lanes each way), divider (m), highway, parking, police (true or false), amount (0 to 15), closed (true: no cars or people appear there) }'],
    toward: ['xy', 'with set lanes and back that are not the same: the end of the street that "lanes" goes to'], by: ['xy', 'move: [x, y] or [x, y, z] m'],
    to: ['xy', 'move: the new place of one point; without z, on the ground'],
    on: ['yes', 'lights: false takes them away (true)'], pole: ['whole', `lights: the model of the poles, one of ${POLES.join(', ')} (${POLE}), or 0 for none`],
  },
  async run(c, a) {
    const name = 'change_streets', act = a.do, land = c.land;
    if (act === 'reset_all') {
      if (!trafficCount(c.p.traffic)) { c.note('the traffic is already the one of the game.'); return []; }
      c.p.traffic = emptyTraffic();
      c.note('all the traffic is the one of the game again.');
      return [];
    }
    const net = await changing(c, name);
    if (act === 'restore' && !a.streets) {
      const pl = a.all ? { has: () => true } : placeOf(a, name, NEAR), n = bringBackIn(net, pl.has);
      c.note(n ? `${say(n, 'point or stretch is', 'points and stretches are')} as in the game again.` : 'nothing was changed there.');
      return done(c, net, name);
    }
    if (a.all && !['fit', 'set'].includes(act)) throw new AiError(`${name}: all goes with fit, set and restore.`);
    const { nodes, links } = picked(net, a, name), single = !a.streets && !a.all && !a.radius && !a.area;
    const ofPoints = ['remove_point', 'move', 'join', 'merge', 'separate', 'lights'].includes(act);
    if (single && !ofPoints) nodes.clear();        // (one place: the stretch there, or the point there)
    if (ofPoints && !nodes.size && links.size && !single) for (const k of links) { nodes.add(net.link(k).a); nodes.add(net.link(k).b); }
    if (ofPoints ? !nodes.size : !nodes.size && !links.size) throw new AiError(`${name}: there is no ${WORD[KIND[a.kind]] || 'street'}${ofPoints ? ' point' : ''} there. game_streets shows where they are.`);
    const keys = () => (links.size ? [...links] : streetsOf(net, [...nodes])), ground = groundOf(land), pts = [...nodes];
    const read = (ks, extra = 40) => land.load(ks.flatMap(k => { const l = net.link(k); return [net.node(l.a), net.node(l.b)].map(n => [n.x, n.y]); }), extra, c.job);
    const DOES = {
      set() {
        const s = keysOf(a.set, SET, `${name}: set`), lanes = s.lanes !== undefined || s.back !== undefined || s.divider !== undefined, ks = new Set(keys());
        if (!Object.keys(s).length) throw new AiError(`${name}: set says nothing.`);
        if (lanes) {
          for (const k of ks) if (net.node(net.link(k).a).type === 'ped') { if (a.streets) throw new AiError(`${name}: a sidewalk has no lanes.`); ks.delete(k); }
          const go = within(s.lanes, 0, MAX_LANES, 'lanes', true), back = within(s.back, 0, MAX_LANES, 'back', true), mid = within(s.divider, 0, 31, 'divider');
          if ((go !== undefined || back !== undefined) && go !== back && !a.toward) throw new AiError(`${name}: say toward [x, y] too: the end of the street that "lanes" goes to.`);
          const patch = { ...(go !== undefined ? { go } : {}), ...(back !== undefined ? { back } : {}), ...(mid !== undefined ? { mid } : {}) };
          if (!setLanes(net, ks, patch, a.toward ? aimed(net, ks, a.toward, a.at) : orient(net, ks))) throw new AiError(`${name}: a street has at least one lane.`);
        }
        const p = {};
        for (const [k, to] of [['highway', 'highway'], ['parking', 'parking'], ['police', 'police'], ['closed', 'off']]) if (s[k] !== undefined) {
          if (typeof s[k] !== 'boolean') throw new AiError(`${name}: ${k} is true or false.`);
          p[to] = s[k];
        }
        if (s.amount !== undefined) p.amount = within(s.amount, 0, 15, 'amount', true);
        if (Object.keys(p).length) for (const n of pointsOf(net, nodes, links.size ? links : ks)) {
          const q = { ...p };
          if (n.type !== 'car') { delete q.highway; delete q.parking; delete q.police; }
          net.patchNode(n.id, q);
        }
        return `${say(ks.size, 'stretch', 'stretches')} changed.`;
      },
      delete() {
        const n = links.size, m = nodes.size;
        takeAway(net, pts, [...links]);
        return `${[n && say(n, 'stretch', 'stretches'), m && say(m, 'point', 'points')].filter(Boolean).join(' and ')} taken away.`;
      },
      async fit() {
        const ks = keys().filter(k => net.node(net.link(k).a).type !== 'boat'), cell = (k) => {
          const [x, y] = middleOf(net, net.link(k));
          return Math.floor(x / 200) * 100 + Math.floor(y / 200);
        };
        ks.sort((u, v) => cell(u) - cell(v));
        let moved = 0, added = 0;
        for (let i = 0; i < ks.length; i += FIT_PART) {
          const part = ks.slice(i, i + FIT_PART);
          if (ks.length > FIT_PART) c.job.say(t('Ajustando à superfície: {0}%', Math.floor(i / ks.length * 100)));
          await read(part);
          for (let k = 0; k < part.length; k += 20) { const r = fitTo(net, part.slice(k, k + 20), ground); moved += r.moved; added += r.added; await rest(c.job); }
        }
        return moved + added ? `points taken to the surface: ${moved}, new points: ${added}.` : 'they already follow the surface.';
      },
      async sidewalks() {
        const chains = withoutWalks(net, keys());
        if (!chains.length) throw new AiError(`${name}: these streets already have sidewalks on both sides, or they are not streets of cars.`);
        await land.load(chains.flat().map(id => { const n = net.node(id); return [n.x, n.y]; }), 60, c.job);
        putWalks(net, chains, ground);
        return `sidewalks on both sides of ${say(chains.length, 'street', 'streets')}.`;
      },
      turn_round() {
        const ks = keys();
        if (ks.every(k => { const l = net.link(k); return l.go === l.back; })) throw new AiError(`${name}: this street has the same lanes both ways: to make it one way use set with lanes, back 0 and toward.`);
        for (const k of ks) { const l = net.link(k); net.patchLink(k, { go: l.back, back: l.go }); }
        return `${say(ks.length, 'stretch', 'stretches')} turned round.`;
      },
      async add_point() {
        if (!links.size) throw new AiError(`${name}: add_point needs stretches, not points.`);
        await read([...links]);
        const made = [...links].map(k => net.split(k, 0.5)).filter(Boolean);
        settle(net, made, ground);
        return `new points: ${made.slice(0, 30).map(id => `${shown(id)} ${at3(net.node(id))}`).join(', ')}.`;
      },
      remove_point() {
        const n = pts.map(id => net.dissolve(id)).filter(Boolean).length;
        if (!n) throw new AiError(`${name}: a point goes only from the middle of a street (with two stretches). To take a junction or an end away use delete.`);
        return `${say(n, 'point', 'points')} taken out.`;
      },
      async move() {
        if (!a.by === !a.to) throw new AiError(`${name}: move takes by or to (one of them).`);
        if (a.to && pts.length > 1) throw new AiError(`${name}: to moves one point. Use by, or say one.`);
        const goes = pts.map(id => {
          const n = net.node(id);
          return { n, x: a.to ? a.to[0] : n.x + a.by[0], y: a.to ? a.to[1] : n.y + a.by[1], z: a.to ? a.to[2] : a.by.length > 2 ? n.z + a.by[2] : undefined };
        });
        await land.load(goes.map(g => [g.x, g.y]), 5, c.job);
        for (const g of goes) {
          const z = g.z ?? (g.n.type === 'boat' ? land.level(g.x, g.y, 1000) : a.to ? land.at(g.x, g.y)?.z : surfaceNear(ground, g.x, g.y, g.n.z)) ?? g.n.z,
            bad = wrongPlace(land, g.n.type, { x: g.x, y: g.y, z });
          if (bad) throw new AiError(`${name}: ${bad} at ${at3({ ...g, z })}.`);
          net.patchNode(g.n.id, { x: g.x, y: g.y, z });
        }
        return `${say(pts.length, 'point', 'points')} moved.`;
      },
      join() {
        if (pts.length !== 2) throw new AiError(`${name}: join takes two points.`);
        const no = joinPoints(net, ...pts);
        if (no) throw new AiError(no === 'type' ? `${name}: the two points have to be of the same kind (street, sidewalk or boat).` : `${name}: these points are already joined, or one of them has all the streets it takes (8).`);
        return `joined by ${keyShown(keyOf(...pts))}.`;
      },
      merge() {
        if (pts.length < 2) throw new AiError(`${name}: merge takes two points or more.`);
        const one = mergePoints(net, pts);
        if (one.why) throw new AiError(one.why === 'type' ? `${name}: the points have to be of the same kind (street, sidewalk or boat).` : `${name}: the point would have too many streets (8 at most).`);
        one.make();
        return `they are ${shown(one.id)} now, at ${at3(net.node(one.id))}.`;
      },
      separate() {
        const n = pts.filter(id => net.linksOf(id).length > 1);
        if (!n.length) throw new AiError(`${name}: only one street comes to these points.`);
        for (const id of n) net.separate(id);
        return `${say(n.length, 'junction', 'junctions')} separated.`;
      },
      async lights() {
        const at = pts.filter(id => net.node(id).type === 'car' && net.linksOf(id).length > 2), on = a.on ?? true, pole = a.pole ?? POLE;
        if (!at.length) throw new AiError(`${name}: traffic lights go on junctions of streets (three stretches or more).`);
        if (pole && !POLES.includes(pole)) throw new AiError(`${name}: pole is one of ${POLES.join(', ')}, or 0 for none.`);
        const old = new Set(at.flatMap(id => polesNear(c.p, net.node(id)).map(o => o.uid))), items = [];
        if (on && pole) { await loadModels([pole], c.job, true); await land.load(at.map(id => { const n = net.node(id); return [n.x, n.y]; }), 40, c.job); }
        for (const id of at) { setLight(net, id, on); if (on && pole) items.push(...polePlaces(net, id, pole, boxOf(pole).min.z, ground)); }
        if (old.size) c.p.deleteItems(name, [...old]);
        uids.push(...old, ...(items.length ? c.add(items.map(o => ({ ...o, kind: 'objects', uid: undefined }))) : []));
        return `${say(at.length, 'junction', 'junctions')} ${on ? 'with' : 'without'} traffic lights${items.length ? `, ${items.length} poles (objects of the project)` : ''}.`;
      },
      restore() { bringBack(net, nodes, links); return 'they are as in the game again.'; },
    }, uids = [];
    const which = single ? (links.size && !ofPoints ? [...links].slice(0, 1).map(keyShown) : pts.map(shown)).join(', ') : '';       // (said before it is gone)
    c.note((which ? `${WORD[net.node(links.size && !ofPoints ? net.link([...links][0]).a : pts[0]).type]} ${which}: ` : '') + await DOES[act]());
    done(c, net, name);
    return uids;
  },
};
// The stretches looked at toward a place: along each street, from its other end (one that goes round: by its stretch nearest to near)
function aimed(net, keys, [x, y], near) {
  const out = new Map(), far = (id, to = [x, y]) => { const n = net.node(id); return Math.hypot(n.x - to[0], n.y - to[1]); };
  for (const ids of chainsOf(net, keys)) {
    let i = 0, j = ids.length - 1;
    if (ids[0] === ids[j]) { if (near) for (let k = 1; k < j; k++) if (far(ids[k], near) + far(ids[k + 1], near) < far(ids[i], near) + far(ids[i + 1], near)) i = k; j = i + 1; }
    const line = far(ids[i]) < far(ids[j]) ? ids.reverse() : ids;
    for (let i = 1; i < line.length; i++) out.set(keyOf(line[i - 1], line[i]), line[i - 1]);
  }
  return out;
}

ACTIONS.game_streets = {
  about: 'lists the streets, sidewalks and boat routes the traffic of the game follows in a place, with their points, lanes and lights, for change_streets', only: 'sp', look: true,
  args: { at: ['xy', 'the middle'], radius: ['number', 'm (60)'], area: ['area', 'or an area'], kind: ['street|sidewalk|boat', 'only these'],
    changed: ['yes', 'only what the project changed'] },
  run: (a) => streetsText(seen(), a),
};
export async function streetsText(p, a) {
  const net = await netOf(p), type = KIND[a.kind] || null, tr = p.traffic, out = [`Changes of the ${p.trafficNet ? 'file' : 'project'} in the traffic: ${trafficCount(tr) || 'none'}.`];
  if (foreign(p, net)) out.push('They were made over other traffic files (of a mod): they are not shown, and only change_streets with do "reset_all" takes them back.');
  const whole = a.changed && !a.at && !a.area, pl = whole ? { has: () => true } : placeOf(a, 'game_streets', 60);
  const near = whole ? [...everyKey(net)].map(k => net.link(k)).filter(l => !type || net.node(l.a).type === type) : net.linksNear({ x: pl.x - pl.r, y: pl.y - pl.r }, { x: pl.x + pl.r, y: pl.y + pl.r }, 0, type);
  const own = (l) => l.key in tr.links || l.a in tr.nodes || l.b in tr.nodes, keys = near.filter(l => pl.has(...middleOf(net, l)) && (!a.changed || own(l))).map(l => l.key);
  const gone = Object.keys(tr.links).filter(k => tr.links[k] === null && net.baseLinks.has(k)).map(k => net.baseLinks.get(k)).filter(l => {
    const u = net.baseNodes.get(l.a), v = net.baseNodes.get(l.b);
    return pl.has((u.x + v.x) / 2, (u.y + v.y) / 2);
  }).length;
  const lost = Object.keys(tr.nodes).filter(id => { const b = tr.nodes[id] === null && net.baseNodes.get(id); return b && pl.has(b.x, b.y); }).length;
  if (gone || lost) out.push(`Taken away here: ${gone} stretches and ${lost} points of the game (do "restore" brings them back).`);
  if (!keys.length) { out.push('No streets here.'); return out.join('\n'); }
  const chains = chainsOf(net, keys).map(ids => ({ ids, type: net.node(ids[0]).type, len: ids.slice(1).reduce((s, id, i) => s + lengthOf(net, keyOf(ids[i], id)), 0) }))
    .sort((u, v) => (u.type === v.type ? v.len - u.len : u.type < v.type ? -1 : 1));
  out.push('Lines of points, one after the other; lanes a+b: a in the order of the line, b the other way. A stretch is "point|point" of two that follow one another. An end that is in two lines is a junction.');
  let left = 9000, n = 0;
  for (const { ids, type: kind, len } of chains) {
    const ls = ids.slice(1).map((id, i) => net.from(net.between(ids[i], id), ids[i])), lanes = ls.map(s => `${s.go}+${s.back}${s.mid ? ` divided ${num(s.mid, 1)} m` : ''}`),
      same = new Set(lanes).size === 1;
    const said = ids.map((id, i) => {
      const q = net.node(id),
        marks = [q.off && 'closed', q.highway && 'highway', q.parking && 'parking', q.police && 'police', q.amount !== 15 && `amount ${q.amount}`, net.linksOf(id).some(l => net.from(l, id).light < 0) && 'lights', net.linksOf(id).length > 2 && 'junction'].filter(Boolean);
      return { marks, text: `${i && kind !== 'ped' && !same ? `(${lanes[i - 1]}) ` : ''}${shown(id)} ${at3(q)}` };
    });
    // (what all its points have is said once)
    const every = said[0].marks.filter(m => said.every(q => q.marks.includes(m)));
    const line = `${WORD[kind]}, ${Math.round(len)} m${kind !== 'ped' && same ? `, lanes ${lanes[0]}` : ''}${every.length ? `, all ${every.join(', ')}` : ''}: ` + said.map(({ text, marks }) => {
      const own = marks.filter(m => !every.includes(m));
      return text + (own.length ? ` (${own.join(', ')})` : '');
    }).join(' > ');
    if ((left -= line.length) < 0 && n) { out.push(`and ${chains.length - n} more lines: ask for a smaller place or one kind.`); break; }
    out.push(line); n++;
  }
  return out.join('\n');
}

// ------------------------------------------------------------------------------------------------ the water
const WAVE_MAX = 5, FORCE_MAX = 1.9;
const waterFile = () => { const f = app.vp.water?.file; if (!f) throw new AiError('The water.dat of the game could not be read.'); return f; };
// (what the user locked or hid, in the project a command changes: the open one or one that coexists with it)
const shutIn = (p) => (u) => shutOf(p, [u]).length > 0, shut = (u) => shutIn(app.project)(u);
const unitsOf = (p) => W.waterUnits(resolveWater(waterFile(), p.waters), p.waters, { locked: shut });
const level = (v, what) => within(v, -500, 2000, what);
// "calm", "lake" or "sea", a height of the long waves, or { long, short }
function wavesOf(v, name) {
  if (typeof v === 'number') return { big: within(v, 0, WAVE_MAX, `${name}: waves`), small: v ? 0.5 : 0 };
  if (typeof v === 'string') {
    if (!Object.hasOwn(WAVES, v)) throw new AiError(`${name}: waves is ${Object.keys(WAVES).join(', ')}, or { long, short } from 0 to ${WAVE_MAX}.`);
    const [big, small] = WAVES[v];
    return { big, small };
  }
  const o = keysOf(v, ['long', 'short'], `${name}: waves`), big = within(o.long, 0, WAVE_MAX, `${name}: long`), small = within(o.short, 0, WAVE_MAX, `${name}: short`);
  return { ...(big !== undefined ? { big } : {}), ...(small !== undefined ? { small } : {}) };
}
function currentOf(v, name) {
  const o = keysOf(v, ['force', 'heading'], `${name}: current`), f = within(o.force ?? 0.5, 0, FORCE_MAX, `${name}: force`), r = (within(o.heading, -360, 360, `${name}: heading`) || 0) / R2D;
  return { fx: -Math.sin(r) * f || 0, fy: -Math.cos(r) * f || 0 };
}
function outlineOf(area, name) {
  const pts = cleanOutline(area.map(q => {
    if (Math.abs(q[0]) > EDGE - GRID || Math.abs(q[1]) > EDGE - GRID) throw new AiError(`${name}: a lake stays inside the map, up to ${EDGE - GRID} from its middle.`);
    return [even(q[0]), even(q[1])];
  }));
  if (!outlineOk(pts)) throw new AiError(`${name}: ${pts.length < 3 ? 'this area is too small (its corners go to even numbers)' : 'the sides of the area cross or touch one another'}.`);
  return pts;
}
// Puts changes of the water in the draft: { ids: of the new ones, now: Map(unit -> its new id) }
function putIn(c, label, changes, made = []) {
  let got = { fresh: [], now: new Map() };
  c.p.transact(label, [...changes.keys()].filter(id => c.p.find(id)), () => { got = W.putWater(c.p, waterFile(), changes, made, makeWater); return got.fresh; });
  return got;
}

// The basin of a place, as Fill of the Water tool finds it, over the draft: its ground is the collision, and its shore what is drawn there
async function basinOf(c, name, x, y, z, o) {
  const p = c.p, hidden = hiddenIn(p), own = p.objects.filter(q => !q.attach?.to), st = app.streamer, boxes = await readBoxes();
  const objects = own.map(q => ({ model: app.gd.models.get(q.model)?.model, matrix: matrixOf(q) })).filter(e => e.model);
  const near = own.filter(q => Math.hypot(q.x - x, q.y - y) < 500);
  await loadModels(near.map(q => q.model), c.job, true);
  const drawn = (id, m) => {
    const g = new THREE.Group(), top = app.models.instantiate(id);
    if (top) g.add(top);
    m.decompose(g.position, g.quaternion, g.scale);
    g.updateMatrixWorld(true);
    return g;
  };
  const land = async (g, [i0, j0, i1, j1]) => {
    const cx = g.x0 + (i0 + i1) / 2, cy = g.y0 + (j0 + j1) / 2, r = Math.hypot(i1 - i0, j1 - j0) / 2 + 2, insts = [];
    st.eachNear(cx, cy, r + 300, (inst) => {
      if (inst.isLod || hidden.has(inst.index) || inst.z > 900) return;
      const b = boxes.get(inst.id), q = b ? Math.hypot(Math.max(Math.abs(b[0]), Math.abs(b[3])), Math.max(Math.abs(b[1]), Math.abs(b[4]))) : 100;
      if (Math.hypot(inst.x - cx, inst.y - cy) < r + q) insts.push(inst);
    });
    const ids = [...new Set(insts.map(i => i.id))];
    for (let i = 0; i < ids.length; i += 40) await loadModels(ids.slice(i, i + 40), c.job, true).catch(e => { if (c.job.stopped) throw e; });      // (a model that cannot be read has no shore)
    return insts.map(inst => [drawn(inst.id, new THREE.Matrix4().compose(new THREE.Vector3(inst.x, inst.y, inst.z), iplQuaternion(inst, new THREE.Quaternion()), new THREE.Vector3(1, 1, 1))), inst]);
  };
  let b;
  try {
    b = await findBasin(app, x, y, z, { ...o, objects, hidden, nodes: () => near.map(q => drawn(q.model, matrixOf(q))), land, stop: () => !!c.job.stopped });
  } finally { st.trimAt ||= performance.now() + 5000; }
  c.job.check();
  if (b.why) throw new AiError(b.why === 'open' ? `${name}: this place is not a basin: the water would run out. Give the deepest place of a closed hole or valley, or make the water with area.`
    : b.why === 'low' ? `${name}: this level is under the ground there${Number.isFinite(b.floor) ? ` (${num(b.floor)})` : ''}.` : `${name}: the ground there could not be read.`);
  if (b.over) c.note(`over ${num(b.top)} the water would run out of the basin: it stays at that level.`);
  return b;
}

COMMANDS.add_water = {
  about: 'makes water: a lake or a pool of any shape, or fills a hole or a valley up to a level', only: 'sp',
  args: { area: ['area', 'its corners (they go to even numbers, as the game wants)'], z: ['number', 'the level of the surface (needed with area)'],
    fill: ['xy', 'or the deepest place of a hole, a valley or an empty pool: the editor finds the shore'], depth: ['number', 'with fill and no z: m of water at that place (3)'],
    brim: ['yes', 'with fill: as high as the basin holds'], name: ['text', ''], waves: ['any', '"calm", "lake" or "sea", or { "long": 0 to 5, "short": 0 to 5 } (calm)'],
    current: ['any', '{ "force": 0 to 1.9, "heading": degrees it goes to, 0 north, 90 east }: only the picture of the water moves'],
    shallow: ['yes', 'water only down to 6 m under the surface, so what is under stays dry (false)'], visible: ['yes', 'false: the player swims in it, and it is not drawn (true)'] },
  async run(c, a) {
    if (!a.area === !a.fill) throw new AiError('add_water: say area (with z) or fill (one of them).');
    level(a.z, 'add_water: z');
    const d = { ...W.NEW_WATER, type: 'lake', name: a.name || t('Lago'), ...(a.waves !== undefined ? wavesOf(a.waves, 'add_water') : {}), ...(a.current !== undefined ? currentOf(a.current, 'add_water') : {}), shallow: !!a.shallow, visible: a.visible !== false };
    if (a.area) {
      if (a.z === undefined) throw new AiError('add_water: z is missing (the level of the surface).');
      Object.assign(d, { pts: outlineOf(a.area, 'add_water'), z: a.z });
      await c.land.load(d.pts, 3, c.job);
      const zs = d.pts.map(q => c.land.at(q[0], q[1], a.z)?.z).filter(z => z !== undefined), low = Math.min(...zs), high = Math.max(...zs), says = `(at its corners the ground goes from ${num(low)} to ${num(high)})`;
      if (zs.length && !d.shallow && a.z - low > 0.5) c.note(`this water stands in the air ${says}: its sides are seen. It is flat: it needs a hole or an edge around it. ready_place pond makes a whole one; or terrain with a valley, and then fill.`);
      else if (zs.length && low > a.z) c.note(`this water is under the ground ${says}: it is not seen. ready_place pond makes a whole one.`);
    } else {
      await c.land.load([a.fill], 3, c.job);
      const g = c.land.at(a.fill[0], a.fill[1], a.fill[2] ?? null);
      if (!g) throw new AiError('add_water: there is no ground there.');
      const b = await basinOf(c, 'add_water', a.fill[0], a.fill[1], g.z, { level: a.z ?? null, depth: within(a.depth, 0.3, 500, 'depth') ?? 3, brim: !!a.brim });
      Object.assign(d, { rects: b.rects, z: b.z, seed: b.seed });
      c.note(`level ${num(b.z)}, up to ${num(b.depth, 1)} m deep; the basin holds water up to ${num(b.top)}.`);
    }
    const made = putIn(c, 'add_water', new Map(), [d]).fresh;
    roomLeft(c);
    return made;
  },
};
function roomLeft(c) {
  const over = overLimits(countWater(resolveWater(waterFile(), c.p.waters).pieces), LIMITS);
  if (over.length) c.note('the file of the game has no room for all of this water: the mod puts the rest in the game with a script, and needs CLEO.');
}

const SHAPE = ['corner', 'side', 'to', 'z', 'free'];
COMMANDS.change_water = {
  about: 'changes, takes away or brings back water: the sea, rivers and pools of the game, and the ones of the project. See it first with game_water', only: 'sp',
  args: {
    waters: ['any', 'the ids, of game_water'], at: ['xy', 'or the water at this place; with radius, all the ones with their middle there'], radius: ['number', 'm'],
    area: ['area', 'or the ones with their middle in it'], connected: ['yes', 'and all the water that touches it at the same level: a whole river, or the sea'],
    level: ['number', 'the z of the surface'], move: ['xy', '[x, y] or [x, y, z] m'], size: ['any', '[width in x, in y] m, of a rectangle'],
    outline: ['area', 'the new corners of a lake of the project'],
    shape: ['any', '{ "corner": [x, y] or "side": [x, y] (the nearest one there), "to": [x, y], "z": the level of that corner (water of the game), "free": true: a corner of a rectangle alone }'],
    add_corner: ['xy', 'a new corner in the middle of the nearest side of an outline'], drop_corner: ['xy', 'takes the nearest corner of an outline away'],
    waves: ['any', '"calm", "lake" or "sea", or { "long": 0 to 5, "short": 0 to 5 }'], current: ['any', '{ "force": 0 to 1.9, "heading": 0 north, 90 east }'], shallow: ['yes', ''],
    visible: ['yes', ''], flat: ['yes', 'makes a sloped one level'], name: ['text', ''],
    joined: ['yes', 'the waters beside it stretch with it, so that no gap opens (true)'], copy: ['yes', 'a copy beside it, or at move'],
    split: ['yes', 'a filled lake becomes separate pieces'], refill: ['yes', 'finds the shore of a filled lake again, for its level and its ground'],
    delete: ['yes', 'takes it away'], restore: ['yes', 'the water of the game there as it was: changed or taken away'],
  },
  async run(c, a) {
    const name = 'change_water', p = c.p, touched = new Set(), joined = a.joined ?? true;
    level(a.level, `${name}: level`);
    const place = a.waters === undefined ? placeOf(a, name, 0) : null, spot = place && !place.r && !place.area, ids0 = a.waters === undefined ? null : wordsOf(a.waters).map(String);
    if (a.restore) {
      const back = p.waters.filter(w => {
        if (!w.of || shut(w.uid)) return false;
        if (ids0) return ids0.includes(w.uid);
        const b = waterBox(w);
        return spot ? place.x >= b.x0 && place.x <= b.x1 && place.y >= b.y0 && place.y <= b.y1 : place.has(b.x, b.y);
      }).map(w => w.uid);
      if (!back.length) throw new AiError(`${name}: no water of the game was changed or taken away there.`);
      putIn(c, name, new Map(back.map(id => [id, null])));
      c.note(`${say(back.length, 'piece', 'pieces')} of the water of the game as before.`);
      return back;
    }
    let units = unitsOf(p), ids = ids0;
    if (ids) {
      const lost = ids.filter(id => !units.some(u => u.id === id));
      if (lost.length) throw new AiError(`${name}: there is no water ${lost.slice(0, 5).join(', ')}. The ids come from game_water.`);
    }
    else if (spot) ids = units.filter(u => holds(u.data, place.x, place.y)).sort((u, v) => W.levelIn(v.data, place.x, place.y) - W.levelIn(u.data, place.x, place.y)).filter(u => place.z === null || W.levelIn(u.data, place.x, place.y) <= place.z + 1).slice(0, 1).map(u => u.id);
    else ids = units.filter(u => { const b = waterBox(u.data); return place.has(b.x, b.y); }).map(u => u.id);
    if (!ids.length) throw new AiError(`${name}: there is no water there. game_water shows where it is.`);
    if (a.connected) ids = W.connected(units, ids);
    const locked = ids.filter(id => units.find(u => u.id === id).locked);
    if (locked.length) throw new AiError(`${name}: the user locked or hid this water, and it stays as it is: ${locked.slice(0, 5).join(', ')}.`);
    const unit = (id = ids[0]) => units.find(u => u.id === id), one = (what) => {
      if (ids.length !== 1) throw new AiError(`${name}: ${what} changes one water at a time, and ${ids.length} were said.`);
      return unit();
    };
    // (each change starts from the water as the last one left it; a piece of the game takes a new id at its first change)
    const step = (changes, made = [], then = null) => {
      if (!changes?.size && !made.length) return;
      const got = putIn(c, name, changes, made);
      for (const id of [...changes.keys(), ...got.fresh, ...got.now.values()]) if (id[0] !== 'g' || p.find(id)) touched.add(id);
      ids = then ? then(got.fresh) : ids.map(id => got.now.get(id) || id);
      units = unitsOf(p);
      ids = ids.filter(id => unit(id));
    };
    const did = Object.keys(a).filter(k => !['waters', 'at', 'radius', 'area', 'connected', 'joined'].includes(k) && a[k] !== undefined && a[k] !== false).length || a.visible === false || a.shallow === false;
    if (!did) throw new AiError(`${name}: say what changes (level, move, size, shape, waves, delete...).`);
    if (a.delete) { const n = ids.length; step(W.withoutUnits(ids.map(id => unit(id))), [], () => []); c.note(`${say(n, 'water', 'waters')} taken away.`); return [...touched]; }
    if (a.copy) step(new Map(), W.copiesOf(ids.map(id => unit(id)), a.move ? even(a.move[0]) : null, a.move ? even(a.move[1]) : null), f => f);
    if (a.move && (!a.copy || a.move[2])) step(W.moveUnits(units, ids, a.copy ? 0 : a.move[0], a.copy ? 0 : a.move[1], a.move[2] || 0, joined && !a.copy));
    if (a.level !== undefined) step(W.setLevel(units, ids, a.level, joined && !a.copy));
    if (a.flat) step(W.setFlat(units, ids));
    if (a.outline) {
      const u = one('outline');
      if (!W.isLake(u.data)) throw new AiError(`${name}: outline is for the lakes of the project. The water of the game is rectangles and triangles: change it with size or shape, or take it away and make a lake there.`);
      const { rects, seed, ...rest0 } = u.data;
      step(new Map([[u.id, { ...rest0, pts: outlineOf(a.outline, name) }]]));
    }
    if (a.size) {
      const u = one('size'), ring = W.ringOf(u.data), b = waterBox(u.data), [w, h] = xyOf(a.size, `${name}: size`);
      if (ring.length !== 4 || (W.isLake(u.data) && !rectOf(u.data))) throw new AiError(`${name}: size is for one rectangle. Use outline or shape.`);
      if (w < GRID || h < GRID) throw new AiError(`${name}: a water has at least ${GRID} m each way.`);
      step(W.moveCorner(units, u.id, 2, w - (b.x1 - b.x0), h - (b.y1 - b.y0), joined));
    }
    if (a.shape) {
      const s = keysOf(a.shape, SHAPE, `${name}: shape`), u = one('shape');
      if (!s.corner === !s.side || (!s.to && s.z === undefined)) throw new AiError(`${name}: shape is { "corner" or "side": [x, y], "to": [x, y] }.`);
      const from = xyOf(s.corner || s.side, `${name}: ${s.corner ? 'corner' : 'side'}`), n = nearestOf(u.data, from, !!s.side);
      if (s.z !== undefined) {
        if (W.isLake(u.data) || !s.corner) throw new AiError(`${name}: only a corner of the water of the game has a level of its own.`);
        step(W.setCornerLevel(units, u.id, n.i, level(s.z, `${name}: z`), joined));
      }
      if (s.to) {
        const to = xyOf(s.to, `${name}: to`), v = unit(), dx = to[0] - n.x, dy = to[1] - n.y;
        let changes;
        if (W.hasShore(v.data)) changes = W.moveShore(units, v.id, n.i, dx, dy);
        else if (s.corner) changes = W.moveCorner(units, v.id, n.i, dx, dy, joined, !!s.free);
        else if (!W.isLake(v.data) || rectOf(v.data)) changes = W.moveSide(units, v.id, n.i, dx, dy, joined);
        else throw new AiError(`${name}: a side of an outline is bent with add_corner, and then shape with that corner.`);
        const mine = changes?.get(v.id);
        if (!mine) throw new AiError(`${name}: that cannot move there.`);
        if (mine.pts && !outlineOk(mine.pts)) throw new AiError(`${name}: the sides of the outline would cross.`);
        step(changes);
      }
    }
    if (a.add_corner || a.drop_corner) {
      const u = one('a corner');
      if (!W.isLake(u.data) || W.hasShore(u.data)) throw new AiError(`${name}: only a lake with an outline gets or loses corners.`);
      const n = nearestOf(u.data, a.add_corner || a.drop_corner, !!a.add_corner), d = a.add_corner ? W.addCorner(u.data, n.i) : W.dropCorner(u.data, n.i);
      if (!d) throw new AiError(`${name}: an outline keeps at least three corners, and sides that do not cross.`);
      step(new Map([[u.id, d]]));
    }
    const set = { ...(a.waves !== undefined ? wavesOf(a.waves, name) : {}), ...(a.current !== undefined ? currentOf(a.current, name) : {}) };
    if (Object.keys(set).length) step(W.setCorners(units, ids, set));
    const flags = { ...(a.visible !== undefined ? { visible: a.visible } : {}), ...(a.shallow !== undefined ? { shallow: a.shallow } : {}), ...(a.name !== undefined ? { name: a.name } : {}) };
    if (Object.keys(flags).length) step(W.setFlags(units, ids, flags));
    if (a.refill) {
      const u = one('refill');
      if (!u.data.seed) throw new AiError(`${name}: only a lake made with fill has its shore found again.`);
      const b = await basinOf(c, name, u.data.seed[0], u.data.seed[1], u.data.z - 0.5, { level: u.data.z });
      step(new Map([[u.id, { ...u.data, rects: b.rects, z: b.z }]]));
    }
    if (a.split) {
      const u = one('split');
      if (!W.isLake(u.data) || W.splitUp(u.data).length < 2) throw new AiError(`${name}: this water is one piece.`);
      step(new Map([[u.id, null]]), W.splitUp(u.data), f => f);
    }
    roomLeft(c);
    c.note(`${ids.length > 8 ? `${ids.length} waters` : ids.map(id => waterLine(unit(id))).join('; ')}.`);
    return [...touched];
  },
};
// Is a place in this water? And its corner or side (by its middle) nearest to a place: { i, x, y }
const holds = (d, x, y) => (W.isLake(d) ? d.rects ? d.rects.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]) : inside(d.pts, x, y) : inside(W.ringOf(d), x, y));
function nearestOf(d, [x, y], side) {
  const ring = W.ringOf(d), shore = W.hasShore(d) ? W.shoreOf(d) : null, list = [];
  const onLine = ([x0, y0], [x1, y1]) => {
    const l = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1, f = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / l));
    return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f };
  };
  if (shore && side) shore.sides.forEach((s, i) => list.push({ i, ...(s.axis ? onLine([s.lo, s.at], [s.hi, s.at]) : onLine([s.at, s.lo], [s.at, s.hi])) }));
  else if (shore) shore.corners.forEach((s, i) => list.push({ i: i + shore.sides.length, x: s.x, y: s.y }));
  else ring.forEach((q, i) => list.push(side ? { i, ...onLine(q, ring[(i + 1) % ring.length]) } : { i, x: q[0], y: q[1] }));
  return list.reduce((m, q) => (Math.hypot(q.x - x, q.y - y) < Math.hypot(m.x - x, m.y - y) ? q : m));
}

COMMANDS.dry_area = {
  about: 'takes the water out of a rectangle of the map, of the game and of the project; what is around it stays', only: 'sp',
  args: { from: ['xy!', 'a corner'], to: ['xy!', 'the corner across'] },
  run(c, a) {
    const b = [Math.min(a.from[0], a.to[0]), Math.min(a.from[1], a.to[1]), Math.max(a.from[0], a.to[0]), Math.max(a.from[1], a.to[1])].map(v => Math.max(-EDGE, Math.min(EDGE, even(v))));
    if (b[2] - b[0] < GRID || b[3] - b[1] < GRID) throw new AiError('dry_area: the rectangle is too small.');
    const { changes, made } = W.cutOut(unitsOf(c.p), b);
    if (!changes.size) throw new AiError('dry_area: there is no water there (or the user locked it).');
    const { fresh, now } = putIn(c, 'dry_area', changes, made);
    roomLeft(c);
    c.note(`the water from [${b[0]}, ${b[1]}] to [${b[2]}, ${b[3]}] is gone.`);
    return [...new Set([...fresh, ...now.values(), ...changes.keys()])].filter(id => c.p.find(id));
  },
};

function waterLine(u) {
  const d = u.data, b = waterBox(d), v = W.isLake(d) ? d : d.v[0], f = Math.hypot(v.fx, v.fy), ring = W.ringOf(d),
    kind = u.game ? (u.item ? 'of the game, changed' : 'of the game') : W.isLake(d) ? d.rects && !rectOf(d) ? 'lake, filled basin' : 'lake' : 'piece';
  return `${u.id} (${kind}${d.name ? ', ' + quoted(d.name, 30) : ''}) z ${num(W.levelOf(d))}${W.isSloped(d) ? ' sloped' : ''}, x ${num(b.x0)} to ${num(b.x1)}, y ${num(b.y0)} to ${num(b.y1)}`
    + `${ring.length && !(ring.length === 4 && (!W.isLake(d) || rectOf(d))) && ring.length < 13 ? `, corners ${JSON.stringify(ring)}` : ''}, waves ${num(v.big)}/${num(v.small)}${f > 0.01 ? `, current ${num(f, 1)} to ${Math.round((Math.atan2(-v.fx, -v.fy) * R2D + 360) % 360)}` : ''}`
    + `${d.shallow ? ', shallow' : ''}${d.visible === false ? ', not drawn' : ''}${u.locked ? ', locked by the user' : ''}`;
}
ACTIONS.game_water = {
  about: 'lists the water in a place (the sea, rivers and pools of the game, and the water of the project), and how much of what the game takes is used', only: 'sp', look: true,
  args: { at: ['xy', ''], radius: ['number', 'm (100)'], area: ['area', 'or an area'], changed: ['yes', 'only what the project made, changed or took away, anywhere'] },
  run(a) {
    const p = seen(), units = unitsOf(p), used = countWater(resolveWater(waterFile(), p.waters).pieces), out = [], gone = p.waters.filter(w => w.gone);
    const pl = a.changed && !a.at && !a.area ? null : placeOf(a, 'game_water', 100),
      near = (b) => !pl || (b.x1 >= pl.x - pl.r && b.x0 <= pl.x + pl.r && b.y1 >= pl.y - pl.r && b.y0 <= pl.y + pl.r);
    const list = units.filter(u => (!a.changed || u.item) && near(waterBox(u.data))), went = gone.filter(w => near(waterBox(w)));
    out.push(list.length ? `Water there (${list.length}):` : 'No water there.', ...list.slice(0, 60).map(u => '  ' + waterLine(u)), ...(list.length > 60 ? [`  and ${list.length - 60} more`] : []));
    if (went.length) out.push(`Taken away by the project (restore brings it back): ${went.slice(0, 30).map(w => {
      const b = waterBox(w);
      return `${w.uid} z ${num(b.z)}, x ${b.x0} to ${b.x1}, y ${b.y0} to ${b.y1}`;
    }).join('; ')}`);
    const over = overLimits(used, LIMITS);
    out.push(`Used of what the file of the game takes: ${used.vertices} of ${LIMITS.vertices} corners, ${used.quads} of ${LIMITS.quads} rectangles, ${used.triangles} of ${LIMITS.triangles} triangles, ${used.list} of ${LIMITS.list} pieces by region.${over.length ? ' What is over it goes into the game with a script (needs CLEO).' : ''}`);
    return out.join('\n');
  },
};

// ------------------------------------------------------------------------------------------------ the ground vegetation
const TALL = 40;                                  // m over and under the place where the vegetation counts
async function plantsIn(p, a, name, job) {
  const veg = app.vegetation;
  if (!veg) throw new AiError(`${name}: the vegetation of the game could not be read.`);
  const read = (insts) => Promise.race([veg.read(insts), new Promise((_, no) => job.onStop(() => no(new AiError(job.stopped))))]), found = (fn) => veg.withRemovals(p.vegRemoved, fn);
  if (a.model !== undefined || a.col !== undefined) {
    for (const k of ['model', 'col']) if (a[k] !== undefined && !(typeof a[k] === 'number' || (typeof a[k] === 'string' && a[k].trim()))) throw new AiError(`${name}: ${k} is a name${k === 'model' ? ' or a number' : ''}.`);
    const low = (v) => String(v).toLowerCase(), model = a.model === undefined ? null : low(typeof a.model === 'number' ? app.gd.models.get(a.model)?.model || a.model : a.model),
      col = a.col === undefined ? null : low(a.col).replace(/(\.col)?$/, '.col');
    await veg.ensureInit();
    const insts = app.gd.instances.filter(i => !i.isLod && (model ? low(i.def?.model) === model : [col, col.slice(0, -4)].includes(low(veg.colIndex.get(low(i.def?.model))?.file))));
    await read(insts);
    const file = insts.length && !model ? low(veg.colIndex.get(low(insts[0].def.model)).file) : null;
    return found(() => (insts.length ? veg.findTrisByGroup(model ? { modelName: model } : { colFile: file }) : []));
  }
  const pl = placeOf(a, name, 15), z = pl.z ?? (await landAt(p, pl, job))?.z ?? 0;
  if (pl.r > 1000) throw new AiError(`${name}: up to 1000 m at a time.`);
  await read(veg.piecesNear(pl.x, pl.y, z, pl.r));
  if (!pl.area) return found(() => veg.inCircle(pl.x, pl.y, z, pl.r, TALL).list);
  // (a face counts when a corner or its middle is in the area)
  return found(() => veg.trisOf(veg.piecesNear(pl.x, pl.y, z, pl.r), (u, v, w) => [u, v, w, { x: (u.x + v.x + w.x) / 3, y: (u.y + v.y + w.y) / 3 }].some(q => pl.has(q.x, q.y)), (at, r) => Math.hypot(at.x - pl.x, at.y - pl.y) <= pl.r + r));
}
async function landAt(p, pl, job) { const land = Land.of(p); await land.load([[pl.x, pl.y]], 3, job); return land.at(pl.x, pl.y); }
const byModel = (tris) => {
  const out = new Map();
  for (const q of tris) {
    const k = q.modelName, e = out.get(k) || { n: 0, m2: 0, col: q.colFile, of: new Set() };
    e.n++;
    e.m2 += (q.area || 0) * (q.of?.length || 1);
    e.of.add(q.surfName);
    out.set(k, e);
  } return [...out];
};

// The bushes and rocks (models) of some surfaces; the rest of what is there is grass
const growsOn = (names) => [...app.vegetation.procBySurf].filter(([id]) => names.has(app.vegetation.surfNameById.get(id)))
  .map(([id, l]) => `${app.vegetation.surfNameById.get(id)}: ${[...new Set(l.map(d => `${d.modelId} ${d.modelName}`))].join(', ')}`).join('; ');

COMMANDS.ground_plants = {
  about: 'takes away, or brings back, the grass, bushes, cacti and rocks the game puts on the ground by itself (they are not objects: remove_buildings does not reach them)', only: 'sp',
  args: { do: ['remove|restore!', ''], at: ['xy', 'the middle'], radius: ['number', 'm (15)'], area: ['area', 'or an area'], model: ['any', 'or all of one piece of land, by its model'],
    col: ['text', 'or of all the land of one .col file (see game_plants)'], all: ['yes', 'restore: everything'] },
  async run(c, a) {
    const p = c.p;
    if (a.do === 'restore') {
      let list = p.vegRemoved;
      if (!list.length) throw new AiError('ground_plants: the project took no vegetation away.');
      if (!a.all) {
        if (a.model !== undefined || a.col !== undefined) {
          const name = String(typeof a.model === 'number' ? app.gd.models.get(a.model)?.model || '' : a.model ?? '').toLowerCase(), col = String(a.col || '').toLowerCase().replace(/\.col$/, '');
          list = list.filter(r => (name ? r.model === name : r.colFile.replace(/\.col$/, '') === col));
        }
        else { const pl = placeOf(a, 'ground_plants', 100); list = list.filter(r => pl.has(r.x, r.y)); }
      }
      list = list.filter(r => !shutIn(c.draft.live)(r.uid));
      if (!list.length) throw new AiError('ground_plants: no vegetation was taken away there. game_plants lists it.');
      const uids = list.map(r => r.uid);
      p.deleteItems('ground_plants', uids);
      c.note(`the vegetation of ${say(uids.length, 'piece', 'pieces')} of land is back: ${list.slice(0, 10).map(r => r.model).join(', ')}.`);
      return uids;
    }
    const tris = await plantsIn(p, a, 'ground_plants', c.job), plan = removalOfPlants(p.vegRemoved, tris);
    if (!plan.faces) throw new AiError('ground_plants: there is no ground vegetation there (or it is already gone). Trees and bushes that are models of the map go with remove_buildings.');
    const held = plan.touched.filter(shutIn(c.draft.live));
    if (held.length) throw new AiError('ground_plants: the user locked the vegetation removed there, and it stays as it is.');
    const made = [];
    p.transact('ground_plants', plan.touched, () => { made.push(...plan.make()); return made; });
    c.note(`${say(plan.faces, 'patch', 'patches')} taken away, of ${byModel(tris).slice(0, 10).map(([m]) => m).join(', ')}. It goes from every place of the map with the same piece of land.`);
    return [...plan.touched, ...made];
  },
};
ACTIONS.game_plants = {
  about: 'says what grass, bushes and rocks the game puts by itself on the ground of a place, and what the project took away of it', only: 'sp', look: true,
  args: { at: ['xy', ''], radius: ['number', 'm (15)'], area: ['area', 'or an area'], removed: ['yes', 'only the list of what was taken away'] },
  async run(a, job) {
    const p = seen(), out = [];
    if (!a.removed) {
      const list = byModel(await plantsIn(p, a, 'game_plants', job));
      out.push(list.length ? 'Ground vegetation there, by piece of land:' : 'No ground vegetation there.', ...list.slice(0, 40).map(([m, e]) => `  ${m} (${e.col}): ${say(e.n, 'patch', 'patches')}, ${Math.round(e.m2)} m2, on ${[...e.of].join(', ')}`));
      const grows = growsOn(new Set(list.flatMap(([, e]) => [...e.of])));
      if (grows) out.push(`What grows on these: ${grows}. One of them that stays or can be moved: take the patch away and put it with add_objects.`);
    }
    out.push(p.vegRemoved.length ? `Taken away by the project: ${p.vegRemoved.slice(0, 60).map(r => `${r.uid} ${r.model} (${r.colFile}) ${say(r.faces.length, 'patch', 'patches')} near [${num(r.x, 0)}, ${num(r.y, 0)}]`).join('; ')}.` : 'The project took none away.');
    return out.join('\n');
  },
};
