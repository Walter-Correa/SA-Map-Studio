// SPDX-License-Identifier: MPL-2.0
// What the editor itself checks in the GTA of the test of the AI (ai/gameTest.js), script by script: it takes the player to each thing of the map, uses it as who
// plays does, and measures in the game what came of it (game_hands.py, in the server): where the things are, what holds and what is in the way, what the screen says.
// What only eyes can tell goes to the AI as a picture (LOOK). The scripts are only the ones of what the project has; the record is in ai/gameReport.js.
import * as THREE from 'three';
import { app, postJSON } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { gameText } from '../ui/spInspector.js';
import { isSampModel } from '../ui/singleplayer.js';
import { interiorAt } from '../ui/spawnPoint.js';
import { plainLetters } from '../formats/cleo.js';
import { vehicleName, isBoat } from '../world/vehicleNames.js';
import { racePoints } from '../world/checkpoints.js';
import { itemLabel } from '../editor/diagnosis.js';
import { regionOf } from '../editor/places.js';
import { doorReady } from '../editor/project.js';
import { gateDistance, gateKeyText, gatePose, isGate, spKeyName } from '../editor/gates.js';
import { gameTest } from '../ui/gameTest.js';
import { areaBox, areaMiddle, areaOutline, areaZ, pointInArea } from '../editor/areas.js';
import { stepPlace, usesArea } from '../editor/sequences.js';
import { groupAttachments, isRoute } from '../editor/moveRoute.js';
import { npcDrives } from '../editor/npcRoute.js';
import * as RP from '../editor/roomPlan.js';
import { AiError } from './link.js';
import { gameMap } from './gameMap.js';
import { boxOf, loadItems } from './commands.js';
import { restOf } from './check.js';
import { Land, matrixOf } from './land.js';
import { Over } from './playGame.js';

const SOLID = ['buildings', 'dummies', 'objects'], REACH = 60;         // the kinds of what the map is made of; m from the player where the game has the bodies of the map
const PLACE = 0.25, TURN = 3;                                          // m and degrees off that still are the place of the editor
export const LOOK = 'look';                                            // the result of what the AI has to look at
const sp = () => app.project.mode === 'sp';
const D2R = Math.PI / 180, m1 = (v) => (Math.round(v * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const arr = (o) => [o.x, o.y, o.z];

// ---------------------------------------------------------------------------  what is measured
async function ask(g, path, list) {
  if (!list.length) return [];
  const out = [];
  for (let i = 0; i < list.length; i += 350) {
    const r = await postJSON('/api/game/' + path, { list: list.slice(i, i + 350) });
    if (!r.ok) throw new Error(r.error);
    if (!r.found) { await g.see(); throw new Error('the game did not answer'); }                    // (see says why, when the game or the player is gone)
    out.push(...r.found);
  }
  return out;
}
const things = (g, list) => ask(g, 'things', list), sight = (g, list) => ask(g, 'sight', list);
// Of all that is there, only the model of this one, when it has the same number in the game
const only = (o) => (ownModel(o.model) || (sp() && o.materials?.length) ? {} : { models: [o.model] });
const wait = (g, seconds) => g.do({ do: 'wait', seconds });

const good = (more = '') => ({ ok: true, more }), bad = (why, more = {}) => ({ ok: false, why, ...more }), cant = (why, more = '') => ({ ok: null, why, more });

const LEVEL = 0.75;                                                    // how much the ground faces up (41°) for who stands there not to slide down
// A place on the ground near this one where a person fits, seen in the editor: [x, y, z].
// slope: when there are only slopes one slides down (a loop, a tube), one of them, marked as steep
export async function freeSpot(land, [x, y, z], far = 12, job = null, near = 0, up = 2.5, slope = false, ok = null) {
  await land.load([[x, y]], far + 3, job);
  let steep = null;
  for (let r = near; r <= far; r += r < 4 ? 1 : 2) for (let i = 0; i < (r ? 8 : 1); i++) {
    const qx = x + r * Math.cos(i * Math.PI / 4), qy = y + r * Math.sin(i * Math.PI / 4);
    if (ok && !ok(qx, qy)) continue;
    const f = land.surfaces(qx, qy, z + up, z - 4).find(s => !s.tree);
    if (!f || (land.level(qx, qy, f.z + 1) ?? -Infinity) > f.z + 0.8) continue;
    const at = new THREE.Matrix4().setPosition(qx, qy, f.z), hit = land.touching([-0.45, -0.45, 0.35, 0.45, 0.45, 1.85], at, null, true).length;
    if (!hit && (!slope || land.normal(qx, qy, f.z).z >= LEVEL)) return [qx, qy, f.z];
    // (the body of who stands on a slope is already inside it: only what is over his feet counts)
    if (slope && !steep && land.normal(qx, qy, f.z).z < 0.9 && !land.touching([-0.1, -0.1, 0.6, 0.1, 0.1, 1.85], at, null, true).length) steep = Object.assign([qx, qy, f.z], { steep: true });
  }
  return steep;
}
// Is there something solid there in the game, near the player? Who fell from a place that has it slid down, or was pushed: the ground is not what is wrong
const solid = async (g, [x, y, z]) => !!(await sight(g, [[[x, y, z + 0.8], [x, y, z - 0.8], 0]]))[0];
const gaveWay = async (g, place) => { await g.jump(place, 0); return !await solid(g, place); };
// Is this place shut in by what is built, in a corner so small that no door of a room would be missed? (the grid of who walks, from there, half a meter a step)
async function shutIn(land, [x, y, z], job) {
  await land.load([[x, y]], 9, job);
  const free = (i, j) => !land.touching([-0.3, -0.3, 0.45, 0.3, 0.3, 1.7], new THREE.Matrix4().setPosition(x + i / 2, y + j / 2, z), null, true).length;
  const from = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i * i + j * j < 7 && free(i, j)) from.push([i, j]);
  const seen = new Set(from.map(String));
  for (const [i, j] of from) {                                           // (it grows while it is read)
    if (Math.hypot(i, j) > 14 || from.length > 90) return false;
    for (const [q, w] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (!seen.has(`${q},${w}`)) { seen.add(`${q},${w}`); if (free(q, w)) from.push([q, w]); }
  }
  return true;
}
// Takes the player there, when he is not near. Gives false when the ground does not hold him
async function stand(g, c, place, near = 0) {
  const p = (await g.see()).pos;
  if (near && Math.hypot(p[0] - place[0], p[1] - place[1], p[2] - 1 - place[2]) < near) return true;
  if (g.seen.how === 'vehicle') await g.do({ do: 'leave' }).catch(over);
  await g.jump(place, 0);
  await g.see();
  if (g.pos[2] - 1 > place[2] - 2.5) return true;
  await g.jump(place, 0);                                               // (the map there was still coming in)
  await wait(g, 1);
  await g.see();
  return g.pos[2] - 1 > place[2] - 2.5;
}
// (what ends the use, or the test, goes on; what only went wrong with this step does not)
const over = (err) => { if (err instanceof Over || !(err instanceof AiError)) throw err; };

// Items that are near each other: [{ items, x, y, z, width }]
function groups(items, reach = 35, tall = 40) {
  const left = new Set(items), out = [];
  for (const seed of items) {
    if (!left.has(seed)) continue;
    const l = [...left].filter(o => Math.hypot(o.x - seed.x, o.y - seed.y) <= reach && Math.abs(o.z - seed.z) <= tall).slice(0, 120);
    for (const o of l) left.delete(o);
    const mid = (k) => (Math.min(...l.map(o => o[k])) + Math.max(...l.map(o => o[k]))) / 2;
    out.push({ items: l, x: mid('x'), y: mid('y'), z: mid('z'), low: Math.min(...l.map(o => o.z)), width: Math.max(25, ...l.map(o => Math.hypot(o.x - mid('x'), o.y - mid('y')) * 2 + 15)) });
  }
  return out;
}
const where = (x, y, z = 0) => t(regionOf(x, y, z));
const label = (p, o) => itemLabel(p, o.uid, app.gd);
const seenHere = (o) => ![undefined, null, -1, 0].includes(o.world) && !sp();                        // (the player of the test is in the world 0)

// ---------------------------------------------------------------------------  what is built
const built = (p) => p.objects.filter(o => !o.attach?.to && Number.isFinite(o.x + o.y + o.z));
// The turn of a thing of the game (its matrix) from the one of the editor, in degrees
function turnOff(o, turn) {
  const e = matrixOf(o).elements, s = turn[0] * e[0] + turn[1] * e[1] + turn[2] * e[2] + turn[3] * e[4] + turn[4] * e[5] + turn[5] * e[6] + turn[6] * e[8] + turn[7] * e[9] + turn[8] * e[10];
  return Math.acos(Math.max(-1, Math.min(1, (s - 1) / 2))) / D2R;
}
// A model of the user has another number in the game
const ownModel = (id) => app.gd.models.get(id)?.source === 'samsp-custom' || !app.gd.models.has(id);
const notOfGame = (id) => ownModel(id) || isSampModel(app.gd.models.get(id));
// (in the Singleplayer, an object with another texture is a copy of its model, with an id of the mod)
// (18631: what the SA-MP puts in the place of a model it does not know)
const UNKNOWN = 18631;
const sameModel = (o, f) => f.model === o.model || f.model !== UNKNOWN && ((ownModel(o.model) || (sp() && o.materials?.length)) && notOfGame(f.model));
const movesAlone = (o) => (isRoute(o) ? o.move.start === 'load' : !!o.move);
// (the first stop of a route has no place of its own: it is the one of the object)
const stopsOf = (o) => (isRoute(o) ? o.move.stops.filter(s => Number.isFinite(s.x + s.y + s.z)) : o.move ? [{ x: o.move.targetX, y: o.move.targetY, z: o.move.targetZ }] : []);
const timed = (o) => { const d = app.gd.models.get(o.model); return d && (d.timeOn !== undefined && d.timeOn !== null || d.type === 'tobj'); };

async function tour(g, c) {
  const p = gameMap(), land = Land.of(p), l = c.uids.map(u => p.find(u)).filter(Boolean), wrong = [], off = new Set();
  if (!l.length) return cant(t('não está mais no projeto'));
  await loadItems(l.map(o => o.model), g.job);
  // (the pieces of a group ride on the one that has the route)
  const rides = groupAttachments(p), host = (o) => (rides.has(o.uid) ? p.find(rides.get(o.uid).to) : o), moves = (o) => movesAlone(host(o));
  // (on a loop or in a tube nobody stands: the player goes to the ground under it, and a line of the game says whether it is solid)
  let spot = null, steep = null, held = true;
  for (const at of [[c.at[0], c.at[1], c.low], arr(l[0])]) { const s = await freeSpot(land, at, 30, g.job, 0, 2.5, true); if (s && !s.steep) { spot = s; break; } steep ||= s; }
  // (what goes along a route may be at the other end of it now, and holds nobody here)
  const gone = spot && land.surfaces(spot[0], spot[1], spot[2] + 0.1, spot[2] - 0.1).some(s => s.item && moves(s.item));
  if (spot) held = await stand(g, c, spot) || !!gone || !await gaveWay(g, spot);
  else {
    const f = steep && land.at(steep[0], steep[1]), under = f && steep[2] - f.z < 45 ? await freeSpot(land, [steep[0], steep[1], f.z], 12, g.job) : null;
    await stand(g, c, under || steep || c.at);
    if (steep) held = await solid(g, steep) || !await gaveWay(g, steep);
  }
  const say = (o, why) => { wrong.push(`${label(p, o)}: ${why}`); off.add(o.uid); };
  // is each one there, where it should, turned as it should?
  const look = () => things(g, l.map(o => ({ at: arr(o), r: moves(o) ? Math.min(60, 2 + Math.max(0, ...stopsOf(host(o)).map(s => Math.hypot(s.x - host(o).x, s.y - host(o).y, s.z - host(o).z)))) : 1.5, of: SOLID, most: 40, ...only(o) })));
  let found = await look();
  if (l.some((o, i) => !found[i].some(f => sameModel(o, f)))) { await wait(g, 1.5); found = await look(); }
  const missing = [], refs = new Map();
  l.forEach((o, i) => {
    const f = found[i].filter(k => sameModel(o, k)).sort((a, b) => b.shown - a.shown || a.d - b.d)[0];     // (what one can knock down is there twice: the one seen, and its mark in the map)
    if (!f) { missing.push(o); return; }
    refs.set(o.uid, f.ref);
    if (moves(o) || isGate(o)) return;                             // (these have their own checks, and move)
    const ang = turnOff(o, f.turn);
    if (f.d > PLACE) say(o, t('está a {0} m do lugar certo', m1(f.d)));
    else if (ang > TURN) say(o, t('está girado {0}° em relação ao editor', m1(ang)));
    else if (!f.shown && f.kind !== 'dummies' && !timed(o)) say(o, t('está no lugar, mas invisível'));
  });
  if (missing.length) {
    const far = await things(g, missing.map(o => ({ at: arr(o), r: 40, of: SOLID, most: 60, ...only(o) })));
    missing.forEach((o, i) => { const f = far[i].find(k => sameModel(o, k) && !l.some(q => q !== o && q.model === o.model && Math.hypot(q.x - k.pos[0], q.y - k.pos[1], q.z - k.pos[2]) < 0.5)); say(o, f ? t('está a {0} m do lugar certo', m1(f.d)) : t('não apareceu no jogo')); });
  }
  // does it stand on something, in the game? The editor says which ones do not seem to, and the lines of the game say if it is so
  await land.load(l.map(o => [o.x, o.y]), 15, g.job);
  const rest = l.filter(o => !off.has(o.uid) && !o.origin && !moves(o) && !(o.group?.gen?.type === 'terrain')).map(o => [o, restOf(land, o)]).filter(([, r]) => r?.pts?.length);
  const lines = rest.flatMap(([o, r]) => r.pts.map(q => [[q.x, q.y, q.z + Math.max(0.5, r.high, r.buried + 0.5)], [q.x, q.y, q.z - 60], refs.get(o.uid) || 0]));
  const hits = await sight(g, lines);
  let k = 0;
  for (const [o, r] of rest) {
    const mine = hits.slice(k, k += r.pts.length), gap = r.pts.map((q, i) => (mine[i] ? q.z - mine[i].pos[2] : Infinity));
    if (r.floats && Math.min(...gap) > 0.12 && !gap.some(v => v < -0.02)) say(o, Number.isFinite(Math.min(...gap)) ? t('flutua {0} m acima do chão', m1(Math.min(...gap))) : t('não tem nada embaixo'));
    else if (r.buried && gap.every(v => v < -0.3)) say(o, t('está {0} m dentro do chão', m1(r.buried)));
  }
  if (!held) wrong.unshift(t('o chão não segurou o jogador'));
  return wrong.length ? bad(wrong.slice(0, 8).join('; ') + (wrong.length > 8 ? '; ' + t('e mais {0}', wrong.length - 8) : ''), { uids: [...off].slice(0, 40), at: off.size ? arr(p.find([...off][0])) : c.at }) : good();
}

// ---------------------------------------------------------------------------  rooms
// The rooms of a construction in the world: { name, mid, floor, walls: [{ a, b, holes }], doors }
export function roomsOf(p, id) {
  const l = p.objects.filter(o => o.group?.id === id), an = l.find(o => o.group.gen?.params?.plan);
  if (!an) return [];
  const plan = an.group.gen.params.plan, f = RP.frameOf(an, plan), out = [];
  const to = (x, y, z) => { const w = RP.toWorld(f, { x, y, z, rz: 0 }); return [w.x, w.y, w.z]; };
  plan.stories.forEach((st, k) => {
    const z = RP.storyZ(plan, k), lay = RP.storyLayout(plan, k);
    for (const r of st.rooms) {
      const walls = lay.walls.filter(w => w.L?.id === r.id || w.R?.id === r.id || w.L === r.id || w.R === r.id);
      out.push({ id: r.id, type: r.type, story: k, z: to(0, 0, z)[2], pts: r.pts.map(q => to(q[0], q[1], z)), to, base: z,
        walls: walls.map(w => ({ p0: w.p0, u: w.u, n: [-w.u[1], w.u[0]], len: w.len, open: w.openings, hw: w.hw })) });
    }
  });
  return out;
}
const middleOf = (pts) => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

async function room(g, c) {
  const p = gameMap(), l = roomsOf(p, c.group), r = l.find(q => q.id === c.room);
  if (!r) return cant(t('não está mais no projeto'));
  const land = Land.of(p), wrong = [], mid = middleOf(r.pts), spot = await freeSpot(land, [...mid, r.z], 5, g.job, 0, 0.6);           // (on its floor, and not on its furniture)
  if (!spot || Math.abs(spot[2] - r.z) > 1) return bad(t('não há lugar livre para ficar em pé'));
  if (!await stand(g, c, spot) && await gaveWay(g, spot)) return bad(t('o chão não segurou o jogador'));
  await wait(g, 0.7);
  // the walls hold, and the doors let one through: lines across them, at the height of the body. What is asked: [line, is it a wall?]
  const lines = [], doors = [];
  for (const w of r.walls) {
    const at = (s, d, h) => r.to(w.p0[0] + w.u[0] * s + w.n[0] * d, w.p0[1] + w.u[1] * s + w.n[1] * d, r.base + h), side = w.hw + 0.45;
    for (let s = 0.5; s < w.len - 0.4; s += 0.75) if (!w.open.some(o => s > o.s0 - 0.35 && s < o.s1 + 0.35)) lines.push([[at(s, side, 1.1), at(s, -side, 1.1), 0], true]);
    for (const o of w.open) if (o.kind === 'door' && o.w >= 0.7) { lines.push([[at(o.s, side, 1.1), at(o.s, -side, 1.1), 0], false]); doors.push([at(o.s, w.hw + 1, 0), at(o.s, -w.hw - 1, 0)]); }
  }
  const hits = await sight(g, lines.map(x => x[0])), open = lines.filter((x, i) => x[1] && !hits[i]), shut = lines.map((x, i) => [x, hits[i]]).filter(([x, h]) => !x[1] && h);
  if (open.length) wrong.push(t('há um buraco na parede em {0}', open[0][0][0].slice(0, 2).map(m1).join(', ')));
  for (const [, h] of shut) wrong.push(t('uma porta está tampada por {0}', app.gd.models.get(h.model)?.name || h.model));
  // he walks through each door, there and back
  for (const [a, b] of doors) {
    if (wrong.length) break;
    const inside = flat(a, mid) < flat(b, mid) ? [a, b] : [b, a], from = await freeSpot(land, inside[0], 1, g.job), to = land.surfaces(inside[1][0], inside[1][1], r.z + 0.8, r.z - 1.2).some(s => !s.tree);
    if (!from || !to) continue;                                         // (a balcony, or the door of an upper floor to nothing)
    await stand(g, c, from);
    const how = await g.go([inside[1]], { pace: 'walk', within: 0.7, seconds: 6 });
    if (!how.startsWith('there')) wrong.push(t('o jogador não conseguiu passar por uma porta, em {0}', inside[0].slice(0, 2).map(m1).join(', ')));
  }
  return wrong.length ? bad(wrong.join('; ')) : good();
}

// ---------------------------------------------------------------------------  entrances and gates
// Places on foot around a point of the game, with nothing between them and it: [[x, y, z], ...], the farthest first
async function around(g, [x, y, z], reach = [3.5, 2.5, 1.8]) {
  const ways = reach.flatMap(r => Array.from({ length: 12 }, (_, i) => [x + r * Math.cos(i * Math.PI / 6), y + r * Math.sin(i * Math.PI / 6), z]));
  const free = await sight(g, ways.map(q => [[x, y, z + 0.9], [q[0] + (q[0] - x) * 0.15, q[1] + (q[1] - y) * 0.15, z + 0.9], 0])), under = await sight(g, ways.map(q => [[q[0], q[1], z + 1], [q[0], q[1], z - 1.2], 0]));
  return ways.filter((q, i) => !free[i] && under[i]).map((q) => [q[0], q[1], z]);
}
async function through(g, c, door, from, to) {
  const a = door[from], b = door[to], here = from === 'in' ? door.interior : door.mp?.outInterior || 0, there = to === 'in' ? door.interior : door.mp?.outInterior || 0;
  const name = from === 'out' ? t('a entrada') : t('a saída');
  if ((await g.see()).interior !== here || Math.hypot(g.pos[0] - a.x, g.pos[1] - a.y, g.pos[2] - 1 - a.z) > 12) {
    const r = a.rot * D2R;
    await g.do({ do: 'put', pos: [a.x - Math.sin(r) * 3, a.y + Math.cos(r) * 3, a.z + 1], interior: here });
    await wait(g, 1);
  }
  const l = await around(g, arr(a));
  if (!l.length) return t('{0}: não há espaço livre em volta do marcador', name);
  if ((await g.see()).interior !== here || Math.hypot(g.pos[0] - b.x, g.pos[1] - b.y) < 5 && Math.hypot(a.x - b.x, a.y - b.y) > 12) await wait(g, 1);
  for (const q of l.slice(0, 2)) {
    await g.do({ do: 'put', pos: [q[0], q[1], q[2] + 1], interior: here });
    await wait(g, 0.6);
    await g.go([[a.x, a.y]], { pace: 'walk', within: 0.2, seconds: 4 });
    for (let i = 0; i < 10; i++) {
      await wait(g, 0.5);
      await g.see();
      if (Math.hypot(g.pos[0] - b.x, g.pos[1] - b.y) < 6 && Math.abs(g.pos[2] - 1 - b.z) < 4 && (g.seen.interior === there || !sp())) {
        await wait(g, 1);
        await g.see();
        return g.pos[2] - 1 < b.z - 3 ? t('{0} leva a um lugar sem chão', name) : '';
      }
      if (i === 5 && Math.hypot(g.pos[0] - a.x, g.pos[1] - a.y) < 6) break;
    }
  }
  await g.see();
  return Math.hypot(g.pos[0] - a.x, g.pos[1] - a.y) < 8 ? t('{0} não levou a lugar nenhum', name) : t('{0} levou ao lugar errado, a {1} m do certo', name, m1(Math.hypot(g.pos[0] - b.x, g.pos[1] - b.y, g.pos[2] - 1 - b.z)));
}
async function door(g, c) {
  const d = gameMap().doors.find(q => q.uid === c.uids[0]);
  if (!d || !doorReady(d)) return cant(t('não está mais no projeto'));
  if (seenHere({ world: d.mp?.outWorld })) return cant(t('fica em outro mundo virtual'));
  if (sp() && d.timeOn < d.timeOff && (d.timeOn > 0 || d.timeOff < 24)) await g.do({ do: 'hour', hour: d.timeOn + 1, minute: 0 });
  const why = await through(g, c, d, 'out', 'in') || await through(g, c, d, 'in', 'out');
  if (!sp() && (d.mp?.outWorld || d.mp?.inWorld)) { await g.chat('/spawn'); await wait(g, 0.5); }       // (back to the virtual world of the rest of the map)
  return why ? bad(why) : good();
}

// The key as the hands know it, from the names of the lists of keys of the gates
const HAND = { LCtrl: 'Ctrl', LShift: 'Shift', LAlt: 'Alt', Up: 'Up' };
const handKey = (names) => names.split(' + ').map(n => { const k = n.split(' / ')[0]; return HAND[k] || k; });
async function press(g, names, seconds = 0.2) {
  const { keyCodes } = await import('./playTest.js');
  let keys;
  try { keys = keyCodes(names, ''); } catch { return false; }
  await g.do(seconds > 0.2 ? { do: 'hold', keys, seconds } : { do: 'press', keys });
  return true;
}
async function inVehicle(g, model) {
  if ((await g.see()).car?.model === model) return '';
  if (g.seen.how === 'vehicle') await g.do({ do: 'leave' });
  try { await g.set({ vehicle: model }); return ''; } catch (err) { over(err); return t('não deu para pôr o jogador num veículo ali'); }
}
async function gate(g, c) {
  const p = gameMap(), o = p.find(c.uids[0]), k = o?.gate;
  if (!k || !isGate(o)) return cant(t('não está mais no projeto'));
  if (seenHere(o)) return cant(t('fica em outro mundo virtual'));
  const far = gateDistance(o), turns = turnOff({ ...o, ...gatePose(o, 1) }, [...matrixOf(o).elements].filter((_, i) => i % 4 < 3 && i < 11));
  if (far < 0.05 && turns < 1) return bad(t('a posição aberta é igual à fechada'));
  await loadItems([o.model], g.job);
  const reach = Math.min(k.range * 0.8, 6), spot = await freeSpot(Land.of(p), [o.x, o.y, o.z], reach, g.job, Math.min(reach, 2.5));
  if (!spot) return bad(t('não há onde ficar dentro do alcance da tecla, que é de {0} m', m1(k.range)));
  const pose = async () => { const r = await things(g, [{ at: arr(o), r: Math.min(60, far + 6), of: SOLID, most: 100, ...only(o) }]), e = r[0].filter(f => sameModel(o, f)); return e.sort((a, b) => Math.min(a.d, dist(a.pos, k)) - Math.min(b.d, dist(b.pos, k)))[0]; };
  const dist = (q, w) => Math.hypot(q[0] - w.ox, q[1] - w.oy, q[2] - w.oz);
  const is = (f, n) => { const w = gatePose(o, n); return Math.hypot(f.pos[0] - w.x, f.pos[1] - w.y, f.pos[2] - w.z) < 0.2 && turnOff({ ...o, ...w }, f.turn) < 4; };
  const until = async (n, most) => { for (const end = performance.now() + most; ;) { const f = await pose(); if (f && is(f, n)) return f; if (performance.now() > end) return null; await wait(g, 0.4); } };
  await stand(g, c, spot);
  if (k.trigger === 'vehicle') { const no = await inVehicle(g, 411); if (no) return cant(no); }
  if (!await pose()) return bad(t('não apareceu no jogo'));
  if (!await until(0, k.closeDelay && k.closeDelay < 15000 ? k.closeDelay + k.time + 1000 : 600)) return bad(t('não está fechado no começo'));
  const names = sp() ? [spKeyName(k.spKey)] : handKey(gateKeyText(k).find(x => x[0] === (k.trigger !== 'vehicle'))?.[1] || '');
  if (!await press(g, names)) return cant(t('a tecla dele não existe no teste'));
  let open = await until(1, Math.min(k.time, 1500) + 500);
  if (!open) { const f = await pose(); if (f && is(f, 0)) { await wait(g, 0.5); await press(g, names); } open = await until(1, k.time + 2500); }      // (its script had just begun to look at who came near)
  if (!open) { const f = await pose(); return bad(f && is(f, 0) ? t('não abriu com a tecla {0}', names.join(' + ')) : t('abriu até outro lugar, e não até o do editor')); }
  // open, does it still fill the way it closed? Lines across it, along its thin side
  const b = boxOf(o.model), thin = b.max.x - b.min.x < b.max.y - b.min.y ? 0 : 1, m = matrixOf(o), lines = [0.3, 0.5, 0.7].map(s => {
    const at = (d) => { const v = [0, 0, 0], ax = ['x', 'y'][thin], bx = ['x', 'y'][1 - thin]; v[thin] = (b.min[ax] + b.max[ax]) / 2 + d * ((b.max[ax] - b.min[ax]) / 2 + 0.4); v[1 - thin] = b.min[bx] + (b.max[bx] - b.min[bx]) * s; v[2] = b.min.z + Math.min(1, (b.max.z - b.min.z) / 2); return new THREE.Vector3(...v).applyMatrix4(m).toArray(); };
    return [at(-1), at(1), 0];
  });
  const across = await sight(g, lines);
  if (across.every(h => h?.ref === open.ref)) return bad(t('aberto, ele ainda tampa a passagem'));
  if (k.closeDelay > 30000) return good();
  if (!k.closeDelay) await press(g, names);
  return await until(0, k.closeDelay + k.time + 3000) ? good() : bad(t('não fechou depois de abrir'));
}

// ---------------------------------------------------------------------------  races and sequences
// What the screen or the chat said, whatever its accents and colors
const plain = (s) => plainLetters(s).toLowerCase().replace(/~[a-z]~|\{[0-9a-f]{6}\}/gi, '').replace(/[^a-z0-9]+/g, ' ').trim();
const parts = (key) => t(key).split(/%\S*[sd]/).map(plain).filter(x => x.length > 3);
const saidIt = (said, key) => { const l = parts(key); return l.length > 0 && said.some(s => { const q = plain(s); return l.every(x => q.includes(x)); }); };
const saidText = (said, text) => { const q = plain(gameText(text, true)); return !!q && said.some(s => plain(s).includes(q)); };

const CAR = { land: 411, water: 446, air: 513 };
// The race that is on: what is checked after it, with it in the middle, ends it first
let racing = null;
const thisGame = () => { const v = gameTest(); return v ? `${v.id} ${v.openings}` : ''; };
export async function noRace(g, c) {
  const q = racing;
  if (!q || q.c.uids[0] === c.uids[0]) return false;
  racing = null;
  if (q.game !== thisGame()) return false;
  g.said.length = 0;
  await endRace(g, q.c);
  q.c.state.i = -1;                                                      // (it begins again, when its own check goes on)
  return true;
}
async function race(g, c) {
  const r = await raceRun(g, c);
  if (r.ok) racing = null;
  else if (!r.again) { racing = null; await endRace(g, c).catch(over); }         // (while a race goes on, no sequence nor another race begins)
  return r;
}
// Takes the player from point to point, to the end of the race
async function endRace(g, c) {
  const p = gameMap(), r = (p.races || []).find(q => q.uid === c.uids[0]), pts = r ? racePoints(p.checkpoints, r) : [], s = c.state;
  if (!s || s.i < 0 || pts.length < 2) return;
  if (!sp()) {                                                           // (the server has a way out of it: /race)
    await g.leaveRace().catch(over);
    if ((await g.see()).how === 'vehicle') await g.do({ do: 'leave' }).catch(over);
    return;
  }
  const all = Array.from({ length: r.mode === 'circuit' ? r.laps : 1 }, () => pts).flat();
  if (r.mode === 'circuit') all.push(pts[0]);
  for (const q of all.slice(s.i, s.i + 60)) {
    if (saidIt(g.said, 'Fim da corrida!') || saidIt(g.said, 'Corrida cancelada') || saidIt(g.said, 'Fim do tempo') || (await g.see()).how !== 'vehicle') break;
    await g.do({ do: 'god', on: true });
    await g.jump(arr(q), 0);
    await wait(g, 0.7);
  }
  // (away from the vehicle, that may be broken by what shut the way: it would take the player with it)
  if ((await g.see()).how === 'vehicle') await g.do({ do: 'leave' }).catch(over);
  await g.do({ do: 'god', on: true });
  await g.jump([pts[0].x + 5, pts[0].y + 5, pts[0].z], 0).catch(over);
  await wait(g, 1.5);
}
async function raceRun(g, c) {
  const p = gameMap(), r = (p.races || []).find(q => q.uid === c.uids[0]), pts = r ? racePoints(p.checkpoints, r) : [];
  if (pts.length < 2) return r ? bad(t('tem menos de 2 pontos')) : cant(t('não está mais no projeto'));
  const s = c.state ||= { i: -1, taken: 0, tries: 0 }, all = [];
  const laps = r.mode === 'circuit' ? r.laps : 1;
  for (let lap = 0; lap < laps; lap++) pts.forEach((q, i) => all.push([q, i + 1, lap]));
  if (r.mode === 'circuit') all.push([pts[0], 1, laps]);
  if (s.i < 0) {
    if (r.world && !sp()) return cant(t('fica em outro mundo virtual'));
    if (!r.gridModel) { const no = await inVehicle(g, CAR[r.category] || 411); if (no) return cant(no); }
    g.said.length = 0;                                                   // (the end of a try before)
    const no = await g.race(r, 0);
    if (no) return bad(t('a corrida não começou'), { more: no });
    racing = { c, game: thisGame() };
    // (the counting holds the vehicle: it goes when it can)
    for (let i = 0; ; i++) {
      await g.do({ do: 'hold', keys: ['KeyW'], seconds: 0.5 });
      if ((await g.see()).speed > 2) break;
      if (i > 70) return bad(t('a contagem não terminou'));
    }
    Object.assign(s, { i: 0, taken: 0, by: r.category === 'air' });
  }
  const ended = () => saidIt(g.said, sp() ? 'Fim da corrida!' : '%s chegou em %dº lugar: %s.'), lost = () => saidIt(g.said, sp() ? 'Corrida cancelada' : 'A corrida "%s" foi cancelada.') || saidIt(g.said, 'Fim do tempo');
  for (; s.i < all.length; s.i++) {
    const [q, n, lap] = all[s.i], size = q.size || r.pointSize || 8, within = Math.max(1.5, Math.min(size * (sp() ? 0.6 : 0.35), 8));      // (in the Multiplayer the size is its width)
    g.say?.(t('ponto {0} de {1}', n, pts.length), s.i / all.length);
    if (ended()) break;
    if (lost()) {
      if (s.tries++) return cant(t('o tempo da corrida acabou com a IA dirigindo'));
      Object.assign(s, { i: -1, by: true });
      return { again: true };
    }
    await g.see();
    if (g.seen.how !== 'vehicle') { if (ended()) break; return bad(t('o jogador ficou sem veículo antes do ponto {0}', n), { at: arr(q) }); }
    const away = flat(g.pos, arr(q));
    let how = '';
    if (!s.by && !lap) {
      how = await g.go([arr(q)], { within, street: away > 45 && r.category === 'land', seconds: 30 }).catch(back);
      // (by the streets he gets to the street beside it)
      if ((!how.startsWith('there') || flat(g.pos, arr(q)) > within + 1.5) && !ended()) how = await g.go([arr(q)], { within, street: false, seconds: 14 }).catch(back);
    }
    if (how.startsWith('there') || ended()) continue;
    // he did not get there by himself: he is taken to the way before it, and goes through it
    const was = all[s.i - 1]?.[0] || q, d = flat(arr(was), arr(q)) || 1, ux = (q.x - was.x) / d, uy = (q.y - was.y) / d, step = Math.min(d * 0.6, 14);
    if (!s.by) s.taken++;
    await g.jump([q.x - ux * step, q.y - uy * step, q.z + 0.5], 0);
    if (r.category === 'air') { await g.jump([q.x, q.y, q.z], 0); await wait(g, 0.4); continue; }
    if (!(await g.go([[q.x + ux * 2, q.y + uy * 2]], { within, seconds: 6 })).startsWith('there')) {
      await g.see();
      if (flat(g.pos, arr(q)) > size + 1) return bad(t('nada passa pelo ponto {0}: há algo no caminho', n), { at: arr(q) });
    }
  }
  for (let i = 0; i < 4 && !ended(); i++) await wait(g, 0.5);
  const [end] = all.at(-1);
  if (!ended() && r.category !== 'air' && (await g.see()).how === 'vehicle') await g.go([arr(end)], { within: 1.2, seconds: 6 }).catch(back);     // (stopped beside it: right into its middle)
  for (let i = 0; i < 12 && !ended(); i++) await wait(g, 0.5);
  if (!ended()) return bad(t('a corrida não terminou depois do último ponto'), { at: arr(all.at(-1)[0]) });
  return good(s.by && r.category === 'air' ? t('sem voar: o jogador foi levado de ponto em ponto') : s.taken ? t('o jogador foi levado até {0} dos {1} pontos', s.taken, pts.length) : '');
}
// (an error of the step that is not the end of the time: the point is tried in another way)
const back = (err) => { over(err); return ''; };

async function sequence(g, c) {
  const p = gameMap(), q = (p.sequences || []).find(x => x.uid === c.uids[0]);
  if (!q) return cant(t('não está mais no projeto'));
  if (!q.steps.length) return bad(t('não tem nenhum passo'));
  const s = c.state ||= { phase: 'cancel', i: 0 };
  if (s.phase === 'cancel') {
    const no = await g.sequence(q, 0);
    if (no) return bad(t('a sequência não começou'), { more: no });
    const from = g.said.length;
    if (sp()) { if (!await press(g, [spKeyName(q.cancelKey)])) s.phase = 'begun'; } else await g.chat('/' + q.cancelCmd);
    if (s.phase === 'cancel') {
      await wait(g, 2);
      const l = g.said.slice(from);
      if (!(q.failText && saidText(l, q.failText)) && !saidIt(l, 'Sequência cancelada.')) return bad(t('não deu para cancelar a sequência'));
      s.phase = 'start';
      await wait(g, 2.5);
    }
  }
  if (s.phase === 'start') {
    const no = await g.sequence(q, 0);
    if (no) return bad(t('não começou de novo depois de cancelada'), { more: no });
    s.phase = 'begun';
    s.money = g.seen.money;
  }
  for (; s.i < q.steps.length; s.i++) {
    const st = q.steps[s.i], at = stepPlace(p, st), next = q.steps[s.i + 1], from = g.said.length, n = s.i + 1;
    g.say?.(t('passo {0} de {1}', n, q.steps.length), s.i / q.steps.length);
    const fail = (why) => bad(`${t('passo {0}', n)}: ${why}`, at ? { at: arr(at) } : {});
    if (st.type === 'vehicle') {
      const v = st.vehicle && p.find(st.vehicle), model = v?.model || st.models[0] || 411;
      if (v) { const to = await freeSpot(Land.of(p), arr(v), 7, g.job, 3); if (to && Math.hypot(...arr(v).map((x, i) => x - g.pos[i])) > 40) await g.jump(to, 0); }
      const how = v ? await g.step({ enter: v.uid }, 0, 'enter').catch(back) : await inVehicle(g, model) ? 'no' : 'in';
      if (!/^in/.test(how)) return fail(t('não deu para entrar no veículo'));
    } else if (at) {
      let to = [at.x, at.y, at.z];
      if (Math.hypot(g.pos[0] - at.x, g.pos[1] - at.y, g.pos[2] - at.z) > 35) { const q1 = await freeSpot(Land.of(p), to, 9, g.job, 5); await g.jump(q1 || to, 0); }
      const walk = async () => (await g.go([[to[0], to[1]]], { within: st.type === 'pickup' ? 0.4 : 1, seconds: 12 })).startsWith('there') || flat(g.pos, to) <= (st.size || 3);
      // (something was in the way from where the player was: once more, from beside the place)
      const near = await walk() || (await g.jump(await freeSpot(Land.of(p), to, 4, g.job, 1.5) || to, 0), await walk());
      if (!near) return fail(t('o jogador não conseguiu chegar ao lugar'));
      if (st.type === 'stay') await wait(g, Math.min(28, st.seconds + 0.5));
    } else if (st.type === 'wait') await wait(g, Math.min(28, st.seconds + 0.5));
    else return fail(t('o que ele usa não está no mapa'));
    // it goes on to the next one
    const on = () => (next ? !next.text || saidText(g.said.slice(from), next.text.split('{player}')[0] || next.text) : done(from));
    const done = (k) => (q.endText ? saidText(g.said.slice(k), q.endText.split('{player}')[0] || q.endText) : true);
    for (let i = 0; i < 12 && !on(); i++) await wait(g, 0.5);
    if (!on()) return fail(next ? t('não foi concluído, e o próximo não veio') : t('foi feito, e a sequência não terminou'));
  }
  if (q.prize.money && s.money !== undefined) { await wait(g, 1.5); if ((await g.see()).money < s.money + q.prize.money) return bad(t('o prêmio em dinheiro não veio')); }
  return good();
}

// ---------------------------------------------------------------------------  areas
// Did this action happen? true, false, or null for what nothing in the game tells (a sound, a camera). was, now: the player; said: the texts since
function did(ac, was, now, said, p) {
  switch (ac.type) {
    case 'message': case 'chat': return saidText(said, ac.text.split('{')[0] || ac.text) || null;
    case 'health': return now.health === null ? null : now.health >= Math.min(100, ac.heal ? was.health + ac.heal : 100) - 1;
    case 'armour': return now.armour > was.armour || now.armour >= 99;
    case 'money': return now.money >= was.money + ac.amount;
    case 'weapon': return now.gun === ac.weapon && (was.gun !== ac.weapon || null);      // (null: he had it already)
    case 'wanted': return !sp() ? null : ac.wantedOp === 'set' ? now.stars === ac.stars : null;
    case 'teleport': return Math.hypot(now.pos[0] - ac.x, now.pos[1] - ac.y) < 6;
    case 'vehicle': return now.car?.model === ac.model || null;
    case 'skin': return now.skin === ac.skin;
    case 'weather': return now.weather === ac.weather || null;
    case 'time': return now.hour === ac.hour;
    case 'disarm': return !now.gun;
    default: return null;
  }
}
async function area(g, c) {
  const p = gameMap(), a = (p.areas || []).find(q => q.uid === c.uids[0]);
  if (!a) return cant(t('não está mais no projeto'));
  if (a.attach) return cant(t('ela segue outro item, que se move'));
  if (a.worlds.length && !a.worlds.includes(0) && !a.worlds.includes(-1) && !sp()) return cant(t('fica em outro mundo virtual'));
  const land = Land.of(p), [z0, z1] = areaZ(a), b = areaBox(a), mid = areaMiddle(a), wrong = [], unseen = new Set();
  let tried = 0;
  const floor = async (x, y) => { await land.load([[x, y]], 2, g.job); return land.surfaces(x, y).filter(q => !q.tree && q.z + 1 >= z0 && q.z + 1 <= z1).at(-1)?.z; };
  let inside = null;
  for (let i = 0; i < 40 && !inside; i++) {
    const x = i ? b.minx + (b.maxx - b.minx) * ((i * 0.618) % 1) : mid.x, y = i ? b.miny + (b.maxy - b.miny) * ((i * 0.382 + 0.2) % 1) : mid.y, z = await floor(x, y);
    if (z !== undefined && pointInArea(a, x, y, z + 1)) inside = await freeSpot(land, [x, y, z], 1, g.job);
    if (inside && !pointInArea(a, inside[0], inside[1], inside[2] + 1)) inside = null;
  }
  if (!inside) return cant(t('não há chão dentro dela para o jogador'), `Nobody on foot gets into it: from ${m1(z0)} to ${m1(z1)} m high, with no ground there. Unless it is meant for who flies or falls, it is a mistake of the map: tell the user, and propose it on the ground.`);
  // outside: over its edge, by the nearest side where one stands
  let out = null;
  for (const [x, y] of areaOutline(a, 16).sort((q, w) => flat(q, inside) - flat(w, inside))) {
    const d = flat([x, y], inside) || 1, to = [x + (x - inside[0]) / d * 5, y + (y - inside[1]) / d * 5];
    await land.load([to], 4, g.job);
    const f = await freeSpot(land, [...to, land.at(...to, inside[2])?.z ?? inside[2]], 3, g.job);
    if (f && !pointInArea(a, f[0], f[1], f[2] + 1)) { out = f; break; }
  }
  if (!out) return cant(t('não há lugar para o jogador do lado de fora dela'));
  const near = flat(inside, out) < 25;
  for (const [n, tg] of a.triggers.entries()) {
    const acts = tg.actions, name = a.triggers.length > 1 ? t('gatilho {0}', n + 1) + ': ' : '';
    if (!acts.length) continue;
    if (tg.once && c.tries?.some(x => x.start === gameTest()?.starts)) { unseen.add(t('só funciona uma vez por jogo aberto')); continue; }
    if (tg.seat === 'passenger' || tg.minSpeed || tg.cooldown > 25) { unseen.add(t('uma condição dele não dá para fazer no teste')); continue; }
    if (tg.on === 'vehicle') { const no = await stand(g, c, out) && await inVehicle(g, tg.models[0] || 411); if (no) { unseen.add(no); continue; } }
    else if ((await g.see()).how === 'vehicle') await g.do({ do: 'leave' });
    if (tg.skins.length) { try { await g.set({ skin: tg.skins[0] }); } catch (err) { over(err); unseen.add(t('uma condição dele não dá para fazer no teste')); continue; } }
    if (tg.hourFrom >= 0) { if (sp()) await g.do({ do: 'hour', hour: tg.hourFrom, minute: 5 }); else await g.chat(`/t ${tg.hourFrom}:5`); }
    const to = async (q) => { if (near && Math.abs(q[2] - (g.pos[2] - 1)) < 2) { const how = await g.go([q], { within: 0.8, seconds: 8 }); if (how.startsWith('there')) return; } await g.do({ do: 'put', pos: [q[0], q[1], q[2] + 1], interior: interiorAt(...q) }); };
    await to(tg.when === 'leave' ? inside : out);
    await wait(g, 1);
    if (acts.some(x => x.type === 'health')) { try { await g.set({ health: 50 }); } catch (err) { over(err); } }
    if (acts.some(x => x.type === 'time')) { const h = (acts.find(x => x.type === 'time').hour + 5) % 24; if (sp()) await g.do({ do: 'hour', hour: h, minute: 0 }); else await g.chat(`/t ${h}:0`); await wait(g, 0.3); }
    const was = { ...await g.see() }, from = g.said.length, price = sp() ? acts.reduce((s, x) => s + (x.price || 0), 0) : 0;
    if (price > was.money) { unseen.add(t('uma condição dele não dá para fazer no teste')); continue; }
    was.money -= price;
    tried++;
    await to(tg.when === 'leave' ? out : inside);
    if (tg.when === 'stay' || tg.when === 'while') await wait(g, Math.min(28, tg.seconds + 0.5));
    if (tg.when === 'key' && !await press(g, sp() ? [spKeyName(tg.spKey)] : handKey(gateKeyText({ key: tg.key, trigger: tg.on === 'vehicle' ? 'vehicle' : 'foot' })[0]?.[1] || 'Y'))) { unseen.add(t('a tecla dele não existe no teste')); continue; }
    let left = acts, now = null;
    for (const end = performance.now() + Math.min(20000, acts.reduce((s, x) => s + (x.wait || 0), 0) + 3500); left.length && performance.now() < end;) {
      now = { ...await g.see() };
      left = left.filter(x => did(x, was, now, g.said.slice(from), p) !== true);
      if (left.every(x => did(x, was, now, g.said.slice(from), p) === null)) break;
      if (left.length) await wait(g, 0.5);
    }
    // (a text is only missed after all the time was given to it)
    const missed = left.filter(x => did(x, was, now, g.said.slice(from), p) === false || ['message', 'chat'].includes(x.type));
    if (missed.length) wrong.push(name + t('não fez o que devia ({0})', [...new Set(missed.map(x => t(ACT[x.type] || x.type)))].join(', ')));
    for (const x of left) if (!missed.includes(x)) unseen.add(t('o jogo não mostra se a ação aconteceu: {0}', t(ACT[x.type] || x.type)));
    if (acts.some(x => x.type === 'teleport' || x.type === 'vehicle')) await stand(g, c, out);
  }
  if (wrong.length) return bad(wrong.join('; '), { at: inside });
  return unseen.size && (!tried || a.triggers.every(tg => tg.actions.length && tg.actions.every(x => did(x, {}, { health: null, pos: [1e9, 0] }, [], p) === null && !['message', 'chat'].includes(x.type)))) ? cant([...unseen].join('; ')) : good([...unseen].join('; '));
}
const ACT = { message: 'mensagem', chat: 'chat', health: 'vida', armour: 'colete', money: 'dinheiro', weapon: 'arma', wanted: 'estrelas', teleport: 'teleporte', vehicle: 'veículo', skin: 'skin', weather: 'clima', time: 'hora', disarm: 'armas',
  sound: 'som', audio: 'som', gate: 'portão', camera: 'câmera', route: 'rota' };

// ---------------------------------------------------------------------------  people, vehicles and pickups
const travels = (a) => (sp() ? false : !!a.npc && ['path', 'wander', 'playback'].includes(a.npc.mode) && (a.npc.mode !== 'path' || a.npc.points.length > 1));
// The way of someone with a place at least every 80 m, for all of it to be looked at
const wayFrom = (from, points) => [from, ...points.map(arr)].flatMap((q, i, l) => (i ? Array.from({ length: Math.max(1, Math.ceil(flat(q, l[i - 1]) / 80)) }, (_, k, n = Math.max(1, Math.ceil(flat(q, l[i - 1]) / 80))) => q.map((v, j) => l[i - 1][j] + (v - l[i - 1][j]) * (k + 1) / n)) : []));
// A place beside that way, 4 m from it or more where there is room: a vehicle that comes along runs over who stands on its way, or takes him with it
const beside = async (land, q, way, job) => await freeSpot(land, q, 14, job, 4, 2.5, false, (x, y) => way.every((b, i) => {
  const a = way[Math.max(0, i - 1)], dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k) >= 4;
})) || freeSpot(land, q, 9, job, 4);
// What goes along a way is in the game only near the player, who goes to the far points of it until look finds it
async function along(g, c, land, way, spot, look) {
  let f = null, from = spot, trips = 0;
  for (const q of [...way, ...[...way].reverse()]) {
    if (f || trips > 9) break;
    if (flat(q, from) < 100) continue;
    trips++; from = q;
    await stand(g, c, await beside(land, q, way, g.job) || q);
    await wait(g, 1);
    f = await look();
  }
  return f;
}
async function person(g, c) {
  const p = gameMap(), a = p.find(c.uids[0]);
  if (!a) return cant(t('não está mais no projeto'));
  if (seenHere(a)) return cant(t('fica em outro mundo virtual'));
  const land = Land.of(p), goes = travels(a), r = goes ? 200 : a.follow || a.npc?.mode === 'follow' ? 60 : 4;
  // (the one who walks is looked for all along his way)
  const way = goes ? wayFrom(arr(a), a.npc.points || []) : [], spot = await beside(land, [a.x, a.y, a.z - 1], way, g.job) || [a.x + 4, a.y, a.z - 1];
  await stand(g, c, spot);
  const places = [arr(a), ...way], own = ownModel(a.skin);
  const find = async () => (await things(g, places.map(at => ({ at, r: Math.min(60, r), of: ['people'], most: 40, ...(own ? {} : { models: [a.skin] }) })))).flat()[0];
  let f = null;
  for (let i = 0; i < 12 && !f; i++) { f = await find(); if (!f) await wait(g, 0.5); }
  if (!f) f = await along(g, c, land, way, spot, find);
  if (!f && goes) return cant(t('está longe daqui, no caminho que faz'));
  if (!f) return bad(t('não está no jogo perto do lugar dele'));
  // (whoever was put in the air falls, and the script of the mod takes them back to their place, again and again)
  let hi = f.pos[2], drops = 0;
  for (let i = 0; i < 7 && !goes; i++) {
    const was = f.pos[2];
    await wait(g, 0.35);
    f = (await things(g, [{ at: f.pos, r: 25, of: ['people'] }]))[0].find(k => k.ref === f.ref) || f;
    if (Math.abs(f.pos[2] - was) < 0.05 && f.moving < 0.5) break;
    hi = Math.max(hi, f.pos[2]);
    drops += f.pos[2] > was + 0.5;
  }
  if (!goes && f.pos[2] < a.z - 1.2) return bad(t('caiu {0} m abaixo do lugar dele', m1(a.z - f.pos[2])));
  if (f.life !== null && f.life <= 0) return bad(t('está morto'));
  const under = land.surfaces(f.pos[0], f.pos[1], f.pos[2] + 0.5, f.pos[2] - 60).find(s => !s.tree);
  if (!goes && under && f.pos[2] - under.z > 1.9 && f.moving < 0.5) return bad(t('flutua {0} m acima do chão', m1(f.pos[2] - under.z - 1)));
  if (!goes && drops && under) return bad(t('flutua {0} m acima do chão', m1(hi - under.z - 1)), { more: 'There is no ground under it: it falls, and the mod puts it back in its place, again and again.' });
  if (!goes) return good();
  // the one that has a way goes along it: he is looked at for some seconds, more than any stop of his
  let last = f.pos, gone = 0, since = performance.now();
  const most = 14000 + Math.max(0, ...(a.npc.points || []).map(q => (q.acts || []).reduce((s, x) => s + (x.time || x.ms || 0), 0)));
  // (who goes only once and is at the end already did its way)
  const ends = a.npc.loop === 'once' || (a.npc.mode === 'playback' && !a.npc.recLoop), there = () => ends && a.npc.mode === 'path' && flat(last, way.at(-1)) < 4;
  while (gone < 4 && !there() && performance.now() - since < Math.min(35000, most)) {
    await wait(g, 1);
    const l = (await things(g, [{ at: last, r: 40, of: ['people'] }]))[0].filter(k => k.ref === f.ref)[0] || await find();
    if (!l) return bad(t('sumiu enquanto andava'));
    gone += Math.hypot(l.pos[0] - last[0], l.pos[1] - last[1]);
    last = l.pos;
  }
  return gone < 1 && !there() && !(ends && a.npc.mode === 'playback') ? bad(t('deveria andar, e ficou parado'), { at: [last[0], last[1], last[2] - 1] }) : good();
}

const TRAINS = [449, 537, 538, 569, 570, 590];                         // (they go to the nearest rail)
const NO_SEAT = [435, 450, 584, 591, 606, 607, 608, 610, 611, 441, 464, 465, 501, 564, 594, 569, 570, 590];      // trailers, radio control and wagons: nobody gets in
async function vehicle(g, c) {
  const p = gameMap(), v = p.find(c.uids[0]);
  if (!v) return cant(t('não está mais no projeto'));
  const driven = (p.actors || []).find(a => a.npc?.vehicle?.uid === v.uid && npcDrives(a)), away = driven || TRAINS.includes(v.model), way = driven ? wayFrom(arr(v), driven.npc.points || []) : [];
  const land = Land.of(p), spot = await beside(land, [v.x, v.y, v.z - 0.6], way, g.job);
  await stand(g, c, spot || [v.x + 5, v.y, v.z]);
  const find = async (r, at = [arr(v)]) => (await things(g, at.map(q => ({ at: q, r, of: ['vehicles'], models: [v.model] })))).flat()[0];
  let f = null;
  for (let i = 0; i < 10 && !f; i++) { f = await find(4); if (!f) await wait(g, 0.5); }
  if (!f && away) return await find(60) || await along(g, c, land, way, spot || arr(v), () => find(60, [arr(v), ...way])) ? good() : driven ? cant(t('está longe daqui, no caminho que faz')) : bad(t('não apareceu no jogo'));
  if (!f) { f = await find(60); return bad(f ? t('está a {0} m do lugar certo', m1(f.d)) : t('não apareceu no jogo')); }
  await wait(g, 1);
  f = await find(8) || f;
  if (away) return good();
  if (f.turn[8] < 0.6) return bad(t('está tombado'));
  if (f.life < 250) return bad(t('está pegando fogo ou quebrado'));
  if (f.pos[2] < v.z - 2) return bad(t('caiu {0} m abaixo do lugar dele', m1(v.z - f.pos[2])));
  if (Math.hypot(f.pos[0] - v.x, f.pos[1] - v.y) > 1.5) return bad(t('está a {0} m do lugar certo', m1(f.d)));
  if (!spot || isBoat(v.model) || NO_SEAT.includes(v.model)) return good();
  const how = await g.step({ enter: v.uid }, 0, 'enter').catch(back);
  if (!/^in/.test(how)) return bad(t('não deu para entrar nele'), { more: how });
  await g.do({ do: 'leave' });
  return good();
}

async function pickup(g, c) {
  const p = gameMap(), k = p.find(c.uids[0]);
  if (!k) return cant(t('não está mais no projeto'));
  if (seenHere(k)) return cant(t('fica em outro mundo virtual'));
  const land = Land.of(p), spot = await freeSpot(land, [k.x, k.y, k.z - 0.8], 7, g.job, 3);
  if (!spot) return bad(t('não há espaço livre em volta dele'));
  await stand(g, c, spot);
  let f = null;
  const find = async () => (await things(g, [{ at: arr(k), r: 2, of: ['objects'] }]))[0].filter(q => q.model === k.model || ownModel(k.model))[0];
  for (let i = 0; i < 8 && !f; i++) { f = await find(); if (!f) await wait(g, 0.5); }
  if (!f) return bad(t('não apareceu no jogo'));
  const was = { ...await g.see() }, from = g.said.length, how = await g.go([[k.x, k.y]], { pace: 'walk', within: 0.3, seconds: 7 });
  await wait(g, 0.7);
  const now = { ...await g.see() }, ac = sp() ? k.action : null;
  if (ac && ac.type !== 'none' && !k.menu?.on && !(ac.price > was.money)) { was.money -= ac.price || 0; for (let i = 0; i < 6 && did(ac, was, now, g.said.slice(from), p) === false; i++) { await wait(g, 0.5); Object.assign(now, await g.see()); } if (did(ac, was, now, g.said.slice(from), p) === false) return bad(t('não fez o que devia ({0})', t(ACT[ac.type] || ac.type))); }
  // (over it, on what covers it, is not there: he climbs what is in his way)
  if ((flat(g.pos, arr(k)) > 1.5 || Math.abs(g.pos[2] - k.z) > 2) && flat(now.pos, was.pos) < 20) return bad(t('o jogador não conseguiu chegar ao lugar'));
  // he was put beside it: when what is around shuts it in, does he get out, in the game? (a door that opens is only there)
  // (a room that is reached by an entrance, or by who is taken there, has its own way in)
  if (!k.interior && k.z < 900 && !(p.doors || []).some(d => [d.out, d.in].some(e => e && flat(arr(e), arr(k)) < 12)) && await shutIn(land, [now.pos[0], now.pos[1], now.pos[2] - 1], g.job)) {
    let gone = false;
    for (const [x, y] of [[9, 0], [0, 9], [-9, 0], [0, -9]]) { await g.go([[k.x + x, k.y + y]], { pace: 'run', within: 1, seconds: 4 }).catch(back); if (gone = flat((await g.see()).pos, arr(k)) > 7) break; }
    if (!gone) return bad(t('está fechado por todos os lados: ninguém chega até ele'));
  }
  return good();
}

// ---------------------------------------------------------------------------  water, zones, removed buildings
async function water(g, c) {
  const w = (gameMap().waters || []).find(q => q.uid === c.uids[0]);
  if (!w) return cant(t('não está mais no projeto'));
  await g.jump(c.at, 0);
  await wait(g, 1.5);
  const wet = (await g.see()).how === 'water';
  await g.do({ do: 'wait', seconds: 0.2 });
  return w.gone ? (wet ? bad(t('a água tirada ainda está no jogo')) : good()) : wet || w.shallow ? good() : bad(t('não há água no jogo neste lugar'));
}

async function removed(g, c) {
  const p = gameMap(), l = c.uids.map(u => p.find(u)).filter(Boolean), left = [];
  if (!l.length) return cant(t('não está mais no projeto'));
  const spot = await freeSpot(Land.of(p), [...c.at.slice(0, 2), l[0].z], 40, g.job);
  await stand(g, c, spot || [c.at[0], c.at[1], undefined], 30);
  await wait(g, 1);
  const own = (f, r) => p.objects.some(o => o.model === f.model && Math.hypot(o.x - f.pos[0], o.y - f.pos[1], o.z - f.pos[2]) < 0.6) || (r.model !== -1 && f.model !== r.model);
  const found = await things(g, l.map(r => ({ at: arr(r), r: Math.max(0.5, Math.min(60, r.radius)), of: SOLID, most: 400, ...(r.model !== -1 ? { models: [r.model] } : {}) })));
  l.forEach((r, i) => { const f = found[i].find(k => k.shown && k.solid && !own(k, r)); if (f) left.push([r, f]); });
  // the far version, which is seen from a distance in the place of the building
  const lods = l.filter(r => r.model !== -1).flatMap(r => { const inst = lodOf(r); return inst ? [[r, inst]] : []; });
  const far = await things(g, lods.map(([, i]) => ({ at: [i.x, i.y, i.z], r: 0.5, of: SOLID })));
  lods.forEach(([r, i], n) => { const f = far[n].find(k => k.model === i.id && k.shown); if (f && !left.some(x => x[0] === r)) left.push([r, f, true]); });
  if (!left.length) return good();
  const names = left.slice(0, 6).map(([r, f, lod]) => `${app.gd.models.get(f.model)?.name || r.name || f.model}${lod ? ` (${t('visto de longe')})` : ''}`);
  return bad(t('ainda está no jogo: {0}', names.join(', ')) + (left.length > 6 ? ' ' + t('e mais {0}', left.length - 6) : ''), { uids: left.map(x => x[0].uid), at: arr(left[0][0]) });
}
// The far version of the building a line takes away. (One that far versions of other buildings also use stays: the editor does not take it)
function lodOf(r) {
  const best = app.streamer.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.3), r.model)[0];
  const lod = best?.lodIndex >= 0 ? app.gd.instances[best.lodIndex] : null;
  return lod && Land.of(gameMap()).hidden.has(lod.index) ? lod : null;
}

// The one painted unlike the equal ones around it: too small to be seen in the picture, and it may well be on purpose. Said to the AI, never a failure
const EQUALS = 4;
function oddPaint(p, uids) {
  const kinds = new Map(), odd = [];
  for (const o of p.objects) if (uids.includes(o.uid)) kinds.set(o.model, [...(kinds.get(o.model) || []), o]);
  for (const l of kinds.values()) {
    if (l.length < EQUALS) continue;
    const paints = new Map();
    for (const o of l) { const k = JSON.stringify(o.materials || []); paints.set(k, [...(paints.get(k) || []), o]); }
    if (paints.size === 2) for (const q of paints.values()) if (q.length === 1) odd.push(`${q[0].uid} (${label(p, q[0])}) is painted unlike the ${l.length - 1} equal ones around it`);
  }
  return odd.length ? `${odd.slice(0, 6).join('; ')}. Look at it: when it seems a mistake, say so in the note and to the user, who knows whether it is on purpose.` : '';
}

// ---------------------------------------------------------------------------  the scripts
// name, for the user; about, for the AI; list(p): what it checks: { key, name, at, uids, ms: how long it may take }; run(g, check): { ok, why, more, at, uids }
const each = (l, fn) => (l || []).filter(o => Number.isFinite(o.x)).map(fn);
export const SCRIPTS = {
  open: { name: () => t('Abertura'), about: 'the game opened, reached the map and has not closed; what its logs say',
    list: () => [{ key: 'open', name: t('O jogo abriu e chegou ao mapa'), uids: [], at: null, ms: 4000 }],
    async run(g) { await g.see(); const s = await g.see(); return s.pos ? good() : bad(t('o jogador não chegou ao mapa')); } },
  tour: { name: () => t('Passeio'), about: 'each built part: everything is there, in its place, the ground holds, nothing floats or is sunk',
    list: (p) => groups(built(p)).map(q => ({ key: q.items[0].uid, name: q.items.length === 1 ? label(p, q.items[0]) : t('{0} objetos em {1}', q.items.length, where(q.x, q.y, q.z)), at: [q.x, q.y, q.z], low: q.low, width: q.width, uids: q.items.map(o => o.uid), ms: 9000 })), run: tour },
  views: { name: () => t('Editor e jogo'), about: 'the same views in the game and in the editor side by side, for you to compare: textures, what is missing, what looks wrong',
    list: (p) => groups([...built(p), ...(p.vehicles || [])], 45).map(q => ({ key: q.items[0].uid, name: t('Vista de {0}', q.items.length === 1 ? label(p, q.items[0]) : where(q.x, q.y, q.z)), at: [q.x, q.y, q.z], width: Math.min(90, q.width), uids: q.items.map(o => o.uid), ms: 9000 })),
    run: async (g, c) => ({ ok: LOOK, view: { at: c.at, width: c.width, from: 'southeast', compare: true }, hint: oddPaint(gameMap(), c.uids) }) },
  rooms: { name: () => t('Interiores'), about: 'each room: one stands in it, the walls hold, and one walks through its doors',
    list(p) {
      const ids = [...new Set(p.objects.filter(o => o.group?.gen?.params?.plan).map(o => o.group.id))];
      return ids.flatMap(id => { const l = roomsOf(p, id), name = p.objects.find(o => o.group?.id === id)?.group.name || t('Construção'); return l.map((r, i) => ({ key: `${id}/${r.id}`, group: id, room: r.id, name: `${name}: ${t('cômodo {0}', i + 1)}`, at: [...middleOf(r.pts), r.z], uids: p.objects.filter(o => o.group?.id === id).map(o => o.uid).slice(0, 200), width: 14, ms: 20000 })); });
    }, run: room },
  doors: { name: () => t('Entradas e portões'), about: 'each entrance takes one to the right place and back; each gate opens to where it should, lets one through and closes',
    list: (p) => [...(p.doors || []).filter(doorReady).map(d => ({ key: d.uid, name: `${t('Entrada')} ${d.name}`, at: arr(d.out), uids: [d.uid], width: 20, ms: 26000, run: door })), ...p.objects.filter(isGate).map(o => ({ key: o.uid, name: `${t('Portão')}: ${label(p, o)}`, at: arr(o), uids: [o.uid], width: 20, ms: 24000, run: gate }))] },
  races: { name: () => t('Corridas'), about: 'each race, point by point to its end',
    list: (p) => (p.races || []).map(r => { const a = racePoints(p.checkpoints, r)[0]; return { key: r.uid, name: `${t('Corrida')} "${r.name}"`, at: a ? arr(a) : null, uids: [r.uid], width: 60, ms: 12000 }; }), run: race },
  sequences: { name: () => t('Sequências de objetivos'), about: 'each sequence: it is cancelled once, starts again, and each step is done to its end',
    list: (p) => (p.sequences || []).map(s => ({ key: s.uid, name: `${t('Sequência')} "${s.name}"`, at: s.start && (s.start.x || s.start.y) ? arr(s.start) : null, uids: [s.uid], width: 40, ms: 20000 })), run: sequence },
  areas: { name: () => t('Áreas'), about: 'one goes in and out of each area, and what it should do happens',
    list: (p) => (p.areas || []).filter(a => a.triggers.some(tg => tg.actions.length)).map(a => ({ key: a.uid, name: `${t('Área')} "${a.name}"`, at: arr(areaMiddle(a)), uids: [a.uid], width: 40, ms: 26000 })), run: area },
  npcs: { name: () => t('NPCs'), about: 'each person is in its place, alive, and the ones with a way go along it',
    list: (p) => each(p.actors, a => ({ key: a.uid, name: label(p, a), at: arr(a), uids: [a.uid], width: 15, ms: travels(a) ? 26000 : 9000 })), run: person },
  vehicles: { name: () => t('Veículos e pickups'), about: 'each vehicle is there, on its wheels, and one gets into it; each pickup is there and is taken',
    list: (p) => [...each(p.vehicles, v => ({ key: v.uid, name: `${t('Veículo')}: ${v.comment || vehicleName(v.model)}`, at: arr(v), uids: [v.uid], width: 15, ms: 16000, run: vehicle })), ...each(p.pickups, k => ({ key: k.uid, name: label(p, k), at: arr(k), uids: [k.uid], width: 12, ms: 12000, run: pickup }))] },
  textdraws: { name: () => t('TextDraws e barras'), about: 'the screen of the player beside the editor, for you to compare', only: 'mp',
    list: (p) => ((p.textDraws || []).some(x => x.visible !== false) ? [{ key: 'screen', name: t('A tela do jogador'), at: null, uids: [], ms: 6000 }] : []), run: async () => ({ ok: LOOK, screen: true }) },
  world: { name: () => t('Água, trânsito, zonas e céu'), about: 'the water that was made or taken away; pictures for the sky and the zones', only: 'sp',
    list(p) {
      const mid = (w) => { if (w.rects) { const [a, b, c, d] = w.rects.reduce((m, r) => ((r[2] - r[0]) * (r[3] - r[1]) > (m[2] - m[0]) * (m[3] - m[1]) ? r : m)); return [(a + c) / 2, (b + d) / 2, w.z]; } return [...middleOf(w.pts || w.v.map(v => [v.x, v.y])), w.z ?? w.v[0].z]; };
      const out = (p.waters || []).filter(w => w.visible !== false).map(w => ({ key: w.uid, name: `${t('Água')}${w.name ? ': ' + w.name : ''}`, at: mid(w), uids: [w.uid], width: 60, ms: 6000, run: water }));
      const [w, hours] = Object.entries(p.timecyc || {})[0] || [];
      if (hours) out.push({ key: 'sky', name: t('O céu e o clima'), at: null, uids: [], ms: 9000, async run(g) {
        await g.do({ do: 'hour', hour: +Object.keys(hours)[0], minute: 30 });
        await g.do({ do: 'weather', n: +w });
        await wait(g, 1.5);
        const [x, y, z] = g.pos;
        return { ok: LOOK, view: { eye: [x, y, z + 12], at: [x, y + 60, z + 14], compare: true } };
      } });
      for (const z of (p.gameZones?.added || []).filter(e => e.kind === 'zone').slice(0, 10)) out.push({ key: z.uid, name: `${t('Zona')} ${Object.values(p.gameZones.texts?.[z.name.toUpperCase()] || {})[0] || z.name}`, at: [(z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2], uids: [], ms: 9000, async run(g, c) {
        const [x, y] = c.at, land = Land.of(p);
        await land.load([[x, y]], 0, g.job);
        // (its name comes in the corner of the screen of who gets into it, for some seconds: from outside)
        for (const [ox, oy] of [[z.x1 - 60, y], [z.x2 + 60, y], [x, z.y1 - 60], [x, z.y2 + 60]]) { await land.load([[ox, oy]], 0, g.job); const f = land.at(ox, oy); if (f && f.water === undefined) { await g.jump([ox, oy, f.z], 0); await wait(g, 1.5); break; } }
        await g.jump([x, y, land.at(x, y)?.z], 0);
        await wait(g, 1.2);
        return { ok: LOOK, screen: true };
      } });
      const node = Object.entries(p.traffic?.nodes || {}).find(([, n]) => n && n.type === 'car' && !n.off && Number.isFinite(n.x))?.[1];
      if (node) out.push({ key: 'traffic', name: t('O trânsito'), at: [node.x, node.y, node.z], uids: [], ms: 30000, async run(g) {
        await stand(g, null, await freeSpot(Land.of(p), [node.x, node.y, node.z], 14, g.job, 6) || [node.x + 8, node.y, node.z]);
        for (let i = 0; i < 22; i++) { if ((await things(g, [{ at: [node.x, node.y, node.z], r: 45, of: ['vehicles'] }]))[0].some(f => f.moving > 2)) return good(); await wait(g, 1); }
        return cant(t('nenhum carro passou nas ruas novas enquanto a IA olhava'));
      } });
      return out;
    } },
  removed: { name: () => t('Prédios removidos'), about: 'each building that was taken away is gone, also from far',
    list: (p) => groups((p.removed || []).filter(r => Number.isFinite(r.x))).map(q => ({ key: q.items[0].uid, name: q.items.length === 1 ? q.items[0].name || app.gd.models.get(q.items[0].model)?.name || label(p, q.items[0]) : t('{0} removidos em {1}', q.items.length, where(q.x, q.y, q.z)), at: [q.x, q.y, q.z], uids: q.items.map(o => o.uid), width: q.width, ms: 9000 })), run: removed },
};
export const scriptHere = (k) => Object.hasOwn(SCRIPTS, k) && (!SCRIPTS[k].only || SCRIPTS[k].only === (sp() ? 'sp' : 'mp'));
// What there is to check in the map of the test, script by script: [{ id, script, key, name, at, uids, ms, run }]
export function checksOf(p = gameMap()) {
  const out = [];
  for (const k of Object.keys(SCRIPTS).filter(scriptHere)) {
    const seen = new Map();                                   // (two with the same name in the report: the second one is "… (2)")
    for (const c of SCRIPTS[k].list(p)) {
      const n = (seen.get(c.name) || 0) + 1; seen.set(c.name, n);
      out.push({ run: SCRIPTS[k].run, width: 40, ...c, name: n > 1 ? `${c.name} (${n})` : c.name, script: k, id: `${k}:${c.key}` });
    }
  }
  return out;
}
