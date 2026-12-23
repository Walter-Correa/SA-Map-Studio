// SPDX-License-Identifier: MPL-2.0
// The areas and the world bounds in the Multiplayer export: a part of the script (see gameScripts.js) with the areas, their triggers and
// their actions as tables, and the code that runs them. With the Streamer the areas are its own (CreateDynamic*, Attach, spectate mode,
// OnPlayerEnterDynamicArea / OnPlayerLeaveDynamicArea); without it the script checks the six shapes itself, with one light timer, and
// calls its own enter and leave. The tables are what the import reads back (importAreas), so everything the editor made comes back.
import { tr, pawnStr, gameText, gtText } from './pawnText.js';
import { plainLetters } from '../formats/cleo.js';
import { streamerShape, heightless, areaMiddle, SHAPE_CODE, localCorners, quarterOf, boxy, endsOnLeave } from './areas.js';
import { makeArea, makeBound, makeTrigger, makeAction, AREA_WHEN, itemActions } from './project.js';
import { GATE_MP_KEYS, isGate } from './gates.js';
import { routeIdent, routeStops, isRoute, isOldMove, ROUTE_OP_CODE, ROUTE_OPS } from './moveRoute.js';
import { t } from '../ui/i18n.js';
import { seqActionLists, seqPart, seqRefs, importSequences } from './seqPawn.js';

export const areaIdent = (id) => `Area_${id}`;
// A table's initializer, a few values a line (the compiler of SA-MP takes lines of up to 511 letters)
const table = (head, items, per = 12, note = '') => {
  if (items.length <= per) return [`${head} = {${items.join(', ')}};${note ? ' // ' + note : ''}`];
  const out = [...(note ? [`// ${note}`] : []), `${head} =`, '{'];
  for (let i = 0; i < items.length; i += per) out.push('    ' + items.slice(i, i + per).join(', ') + (i + per < items.length ? ',' : ''));
  out.push('};');
  return out;
};
export const areaVar = (id, k) => `${areaIdent(id)}_Id[${k}]`;
export const areaRefVar = (id, k) => `${areaIdent(id)}_Ref[${k}]`;

// The actions in the tables: their number (what the import reads back) and the kinds of item Streamer_ToggleItem takes
export const ACT_CODE = {
  message: 1, chat: 2, health: 3, armour: 4, money: 5, weapon: 6, disarm: 7, skills: 8, wanted: 9, teleport: 10, vehicle: 11, repair: 12,
  flip: 13, nitro: 14, speed: 15, push: 16, jetpack: 17, skin: 18, weather: 19, time: 20, explosion: 21, sound: 22, audio: 23, audioStop: 24,
  gate: 25, camera: 26, proof: 27, items: 28, boundsSet: 29, boundsClear: 30, route: 31,
};
const ACT_OF = Object.fromEntries(Object.entries(ACT_CODE).map(([k, v]) => [v, k]));
const ITEM_TYPE = { objects: 'STREAMER_TYPE_OBJECT', pickups: 'STREAMER_TYPE_PICKUP', checkpoints: 'STREAMER_TYPE_CP', mapIcons: 'STREAMER_TYPE_MAP_ICON', labels: 'STREAMER_TYPE_3D_TEXT_LABEL', actors: 'STREAMER_TYPE_ACTOR' };
// (read when used: project.js and gates.js are still loading when this module starts, through pwn.js)
const whenCode = (w) => AREA_WHEN.indexOf(w);
const ON_CODE = { any: 0, foot: 1, vehicle: 2 }, SEAT_CODE = { any: 0, driver: 1, passenger: 2 }, OP_CODE = { set: 0, add: 1, sub: 2, max: 3 }, GATE_CODE = { open: 0, close: 1, toggle: 2 };
const keyValue = (name) => GATE_MP_KEYS.find(k => k[0] === name)?.[1];
const keyName = (value) => GATE_MP_KEYS.find(k => k[1] === value)?.[0];
const MP_ACTIONS = new Set(Object.keys(ACT_CODE));

// What the areas of a project need captured when created: the items an area follows, the moving objects an action moves and the items
// an action shows or hides (only the items the Streamer makes: isDynItem). gateOf, routeOf: the index of an object in the gate or the route
// system, or -1
export function areaRefs(project, { isDynItem = () => false, gateOf = () => -1, routeOf = () => -1 } = {}) {
  const out = [], seen = new Set(), add = (u) => { if (u && project.find(u) && !seen.has(u)) { seen.add(u); out.push(u); } };
  for (const a of project.areas || []) {
    if (a.attach) add(a.attach.to);
    for (const tg of a.triggers) for (const ac of tg.actions) {
      if (ac.type === 'gate' && ac.target && gateOf(ac.target) < 0 && routeOf(ac.target) < 0) add(ac.target);
      if (ac.type === 'items') for (const u of ac.items) if (ITEM_TYPE[project.kindOf(u)] && isDynItem(u)) add(u);
    }
  }
  // the sequences: what their actions move, show or hide, the vehicles and pickups of their steps
  for (const s of project.sequences || []) for (const st of s.steps) for (const ac of [...st.onStart, ...st.onEnd]) {
    if (ac.type === 'gate' && ac.target && gateOf(ac.target) < 0 && routeOf(ac.target) < 0) add(ac.target);
    if (ac.type === 'items') for (const u of ac.items) if (ITEM_TYPE[project.kindOf(u)] && isDynItem(u)) add(u);
  }
  for (const u of seqRefs(project)) add(u);
  return out;
}

// The areas each item is shown in ("only inside": Streamer only), as the argument of its creating call: .areaid for one, the Ex function's
// .areas (a list filled when the areas are created) for more. list: the lists of several areas, filled in by the calls
export function itemAreaArg(project, item, id, sets) {
  const idx = (item.areas || []).map(u => (project.areas || []).findIndex(a => a.uid === u)).filter(k => k >= 0);
  if (!idx.length) return null;
  if (idx.length === 1) return { one: areaVar(id, idx[0]) };
  const key = idx.join(','), k = sets.has(key) ? sets.get(key).k : sets.size;
  if (!sets.has(key)) sets.set(key, { k, idx });
  return { many: `${areaIdent(id)}_Set${k}`, count: idx.length };
}

// ------------------------------------------------------------------------------------------------ the part
// project: the areas, bounds and the items they use; id: the map in the names; dynamic: the Streamer; center: taken from the positions
// (relative export); f: number formatting; refs: what areaRefs gave (the items captured in <P>_Ref by the creating lines); refKind: the
// kind of each of them; refDyn: true for an item the Streamer makes; refType: its STREAMER_TYPE_; gateOf: the index of a gate in the gate system (Gate_<id>); sets: the lists of
// several areas the items use (itemAreaArg). SA-MP has no ClearPlayerWorldBounds: <P>_NoBounds picks its call when the script is
// compiled (_INC_open_mp), so the same code serves both servers. The sequences of objectives
// (editor/seqPawn.js) are in this part too: their actions are rows of the same tables, done by the same <P>_Do (k = -1: no area).
// gateCall(r, op): the line that asks the gates of another script (the test server's gamemode); cpBack, cpDynamic: see seqPart
export function areaPart(project, { id, dynamic, center = { x: 0, y: 0, z: 0 }, f, refs = [], refKind = () => '', refDyn = () => false, refType = (u) => ITEM_TYPE[refKind(u)], gateOf = () => -1,
  routeOf = () => -1, routeCall = null, gateCall = null, cpBack = null, cpDynamic = dynamic, sets = new Map(), follow = null }) {
  const areas = project.areas || [], bounds = project.bounds || [], seqs = project.sequences || [];
  if (!areas.length && !bounds.length && !seqs.length) return null;
  const P = areaIdent(id), G = `Gate_${id}`;
  // an action on an object that moves by stages: the route system's function (the test server's gamemode has its own)
  const callRoute = routeCall || ((r, op, stop) => `${routeIdent(id)}_Op(${r}, ${op}, ${stop});`);
  const A = areas.length, warnings = [];
  const fx = (v) => f(v, 4), cx = (v) => fx(v - center.x), cy = (v) => fx(v - center.y), cz = (v) => fx(v - center.z);
  const refIdx = new Map(refs.map((u, k) => [u, k]));
  // the item an area goes with: its index in <P>_Ref or, in the test server, its place among the items of the gamemode (follow); -1 when it stands still
  const heldBy = (a) => (!a.attach ? -1 : refIdx.has(a.attach.to) ? refIdx.get(a.attach.to) : follow ? follow(a.attach.to) : -1);
  const L = [], hooks = {}, early = [], init = [], exit = [];
  const hook = (cb, ...lines) => (hooks[cb] ||= []).push(...lines);
  // the objects among the captured items: the Streamer's, the server's, or both (then <P>_RefDyn says which)
  const objRefs = refs.filter(u => refKind(u) === 'objects'), dynObjs = objRefs.filter(refDyn);
  const objMode = !objRefs.length ? (dynamic ? 'dyn' : 'plain') : dynObjs.length === objRefs.length ? 'dyn' : !dynObjs.length ? 'plain' : 'mixed';
  const objCall = (r, dynCall, plainCall) => (objMode === 'dyn' ? [dynCall] : objMode === 'plain' ? [plainCall] : [`if (${P}_RefDyn[${r}]) ${dynCall}`, `else ${plainCall}`]);
  const typeOf = (u) => refType(u) || ITEM_TYPE[refKind(u)];
  const canToggle = refs.some(u => refDyn(u) && typeOf(u));

  // the triggers and their actions, flattened
  const trig = [], acts = [], lists = [], actRefs = [];
  areas.forEach((a, k) => a.triggers.forEach((tg) => {
    const mine = tg.actions.filter(ac => MP_ACTIONS.has(ac.type));
    const dropped = tg.actions.length - mine.length;
    if (dropped) warnings.push(tr('Área "{0}": {1} ações do Singleplayer ficaram de fora.', a.name, dropped));
    if (!mine.length) return;                      // (nothing to do: the trigger stays out)
    const models = lists.length; lists.push(...tg.models);
    const skins = lists.length; lists.push(...tg.skins);
    trig.push({ a: k, tg, first: acts.length, count: mine.length, models, skins });
    for (const ac of mine) acts.push({ a: k, ac: { ...ac, untilLeave: endsOnLeave(tg, ac) } });
  }));
  // the actions of the sequences: after those of the areas (first, count of each list)
  const cams = project.cameras || {}, camOk = (c) => (cams.shots || []).some(x => x.id === c) || (cams.paths || []).some(x => x.id === c && x.keys?.length);
  const seqLists = seqActionLists(seqs, (list, name) => { const first = acts.length; for (const ac of list) acts.push({ a: -1, ac, seq: name }); return [first, list.length]; }, camOk);
  const S = seqs.length;
  const T = trig.length, N = acts.length;
  const anyWhen = (w) => trig.some(x => x.tg.when === w);
  const anyAct = (type) => acts.some(x => x.ac.type === type);

  // ----- the tables
  L.push('// ================================================================');
  L.push(`// ${tr('Áreas: lugares do mapa que disparam ações quando o jogador entra, sai, fica, aperta uma tecla ou está dentro.')}`);
  if (bounds.length) L.push(`// ${tr('Limites do mundo: até onde o jogador pode ir (SetPlayerWorldBounds; não vale em interiores).')}`);
  L.push(`// ${dynamic ? tr('As áreas são do Streamer: OnPlayerEnterDynamicArea e OnPlayerLeaveDynamicArea.') : tr('Sem o Streamer: o script confere as áreas sozinho a cada meio segundo.')}`);
  L.push('// ================================================================');
  if (A) {
    L.push(`#define ${P}_N ${A}`);
    L.push(`stock ${P}_Name[${A}][] = {`);
    areas.forEach((a, k) => L.push(`    "${pawnStr(plainLetters(a.name).replace(/[{}~]/g, ''), true)}"${k < A - 1 ? ',' : ''}`));
    L.push('};');
    L.push(...table(`stock const ${P}_Color[${A}]`, areas.map(a => '0x' + ((a.color >>> 0) & 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0')), 8, tr('a cor de cada área no editor')));
    // the shape of each area, around its anchor (what the import reads; without the Streamer, also what the script checks)
    L.push(`// ${tr('Forma (0 círculo, 1 cilindro, 2 esfera, 3 retângulo ou cuboide, 4 polígono), X, Y, Z, raio ou meia largura, meio comprimento, altura (0 = até o céu), giro, prioridade, espectador')}`);
    L.push(`stock const Float:${P}_Shape[${A}][10] = {`);
    areas.forEach((a, k) => {
      const at = heldBy(a) >= 0 ? { x: center.x, y: center.y, z: center.z } : a;
      const v = [SHAPE_CODE[a.shape], at.x - center.x, at.y - center.y, at.z - center.z, a.shape === 'polygon' ? 0 : (boxy(a) ? a.sx / 2 : a.r), boxy(a) ? a.sy / 2 : 0,
        heightless(a) ? 0 : (a.shape === 'sphere' ? 0 : a.h), a.rz || 0, a.priority, a.spectate ? 1 : 0];
      L.push(`    {${v.map(fx).join(', ')}}${k < A - 1 ? ',' : ''} // ${pawnStr(a.name, true)}${a.shape === 'rectangle' || a.shape === 'cuboid' ? ` (${a.shape})` : ''}`);
    });
    L.push('};');
    // polygons: their corners around the anchor, all in one list; each area: where its corners start and how many numbers
    const pts = [], polyAt = areas.map(a => {
      if (a.shape !== 'polygon') return [0, 0];
      const s = pts.length;
      for (const [x, y] of a.points) pts.push(x, y);
      return [s, a.points.length * 2];
    });
    L.push(`// ${tr('Cantos dos polígonos (X, Y em volta do ponto da área) e, para cada área, onde começam e quantos números são')}`);
    L.push(...table(`stock const Float:${P}_Pts[${Math.max(1, pts.length)}]`, pts.length ? pts.map(fx) : ['0.0'], 10));
    L.push(...table(`stock const ${P}_PtsAt[${A}][2]`, polyAt.map(p => `{${p[0]}, ${p[1]}}`), 8));
    // worlds, interiors and players (empty = all): one list, each area takes a piece
    const wl = [], wAt = areas.map(a => { const s = wl.length; wl.push(...a.worlds, ...a.interiors, ...a.players); return [s, a.worlds.length, a.interiors.length, a.players.length]; });
    L.push(`// ${tr('Mundos virtuais, interiores e jogadores de cada área (vazio = todos): onde começam na lista e quantos de cada')}`);
    L.push(...table(`stock const ${P}_Who[${Math.max(1, wl.length)}]`, wl.length ? wl : ['0'], 16));
    L.push(...table(`stock const ${P}_WhoAt[${A}][4]`, wAt.map(p => `{${p.join(', ')}}`), 6));
    // attached: the item (index in <P>_Ref), kind (0 object, 1 vehicle) and offset
    const att = areas.map(a => (heldBy(a) >= 0 ? a : null));
    if (att.some(Boolean)) {
      L.push(`// ${tr('Presa a: item (índice de {0}, -1 = parada), tipo (0 objeto, 1 veículo), deslocamento X, Y, Z', `${P}_Ref`)}`);
      L.push(...table(`stock const Float:${P}_Attach[${A}][5]`, att.map(a => (a ? `{${heldBy(a)}.0, ${refKind(a.attach.to) === 'vehicles' ? 1 : 0}.0, ${fx(a.attach.ox)}, ${fx(a.attach.oy)}, ${fx(a.attach.oz)}}` : '{-1.0, 0.0, 0.0, 0.0, 0.0}')), 3));
    }
    for (const a of areas) if (a.attach && heldBy(a) < 0) warnings.push(tr('Área "{0}": o item que ela segue não está na exportação; ela fica parada.', a.name));
    L.push(`stock ${dynamic ? 'STREAMER_TAG_AREA:' : ''}${P}_Id[${A}]; // ${dynamic ? tr('as áreas do Streamer') : tr('1 = a área existe')}`);
  }
  if (refs.length) L.push(`stock ${P}_Ref[${refs.length}]; // ${tr('itens que as áreas usam (presos, movidos, mostrados ou escondidos)')}`);
  for (const [, s] of sets) L.push(`stock STREAMER_TAG_AREA:${P}_Set${s.k}[${s.idx.length}]; // ${tr('itens que só aparecem dentro de várias áreas')}`);
  if (T) {
    L.push(`// ${tr('Gatilhos: área, quando (0 entrar, 1 sair, 2 ficar, 3 tecla, 4 enquanto dentro), tempo (ms), tecla, como (0 tanto faz, 1 a pé, 2 veículo), assento (0, 1 motorista, 2 passageiro), das (hora), até (hora), km/h mínimo, uma vez, espera (ms), primeira ação, ações, modelos: início e quantos, skins: início e quantos')}`);
    L.push(`stock const ${P}_Trig[${T}][17] = {`);
    trig.forEach((x, i) => {
      const tg = x.tg, key = tg.when === 'key' ? (keyValue(tg.key) || 0) : 0;
      const v = [x.a, whenCode(tg.when), Math.round(tg.seconds * 1000), key, ON_CODE[tg.on], SEAT_CODE[tg.seat], tg.hourFrom, tg.hourTo, tg.minSpeed, tg.once ? 1 : 0,
        Math.round(tg.cooldown * 1000), x.first, x.count, x.models, tg.models.length, x.skins, tg.skins.length];
      L.push(`    {${v.join(', ')}}${i < T - 1 ? ',' : ''} // ${pawnStr(areas[x.a].name, true)}: ${tr(['Ao entrar', 'Ao sair', 'Ao ficar dentro um tempo', 'Ao apertar uma tecla dentro', 'Enquanto estiver dentro (repete)'][whenCode(tg.when)])}${key ? ` (${tg.key})` : ''}`);
    });
    L.push('};');
    L.push(...table(`stock const ${P}_List[${Math.max(1, lists.length)}]`, lists.length ? lists : ['0'], 16, tr('modelos e skins dos gatilhos')));
  }
  if (N) {
    L.push(`// ${tr('Ações: tipo, espera antes (ms), valores 1 a 5, item (índice de {0} ou do portão)', `${P}_Ref`)}`);
    const rows = acts.map(({ a, ac, seq }) => actionRow(ac, { project, refIdx, gateOf, routeOf, actRefs, bounds, warnings, areaName: a >= 0 ? areas[a].name : seq, inSeq: a < 0, dynamic, center }));
    L.push(`stock const ${P}_Act[${N}][8] = {`);
    rows.forEach((r, i) => L.push(`    {${r.i.join(', ')}}${i < N - 1 ? ',' : ''} // ${r.name}`));
    L.push('};');
    L.push(`stock const Float:${P}_ActF[${N}][12] = {`);
    rows.forEach((r, i) => L.push(`    {${r.f.map(fx).join(', ')}}${i < N - 1 ? ',' : ''}`));
    L.push('};');
    L.push(`stock ${P}_ActS[${N}][] = {`);
    rows.forEach((r, i) => L.push(`    "${r.s}"${i < N - 1 ? ',' : ''}`));
    L.push('};');
    L.push(...table(`stock const ${P}_ActRef[${Math.max(1, actRefs.length)}]`, actRefs.length ? actRefs : ['-1'], 16, tr('itens de "Mostrar ou esconder itens"')));
  }
  if (bounds.length) {
    L.push(`// ${tr('Limites do mundo: X máximo, X mínimo, Y máximo, Y mínimo (a ordem de SetPlayerWorldBounds)')}`);
    L.push(`stock const Float:${P}_Bound[${bounds.length}][4] = {`);
    bounds.forEach((b, i) => {
      const v = [b.x + b.sx / 2 - center.x, b.x - b.sx / 2 - center.x, b.y + b.sy / 2 - center.y, b.y - b.sy / 2 - center.y];
      L.push(`    {${v.map(fx).join(', ')}}${i < bounds.length - 1 ? ',' : ''} // ${pawnStr(b.name, true)}`);
    });
    L.push('};');
    L.push(...table(`stock ${P}_BndName[${bounds.length}][]`, bounds.map(b => `"${pawnStr(plainLetters(b.name), true)}"`), 4));
    const born = bounds.findIndex(b => b.onSpawn);
    if (born >= 0) L.push(`#define ${P}_BndSpawn ${born} // ${tr('o limite aplicado ao nascer (OnPlayerSpawn)')}`);
  }
  if (T) {
    L.push(`stock ${P}_Last[MAX_PLAYERS][${T}]; // ${tr('quando cada gatilho disparou (GetTickCount)')}`);
    if (anyWhen('stay') || anyWhen('while')) L.push(`stock ${P}_Timer[MAX_PLAYERS][${T}];`);
  }
  if (A || S) L.push(`stock ${P}_Seq[MAX_PLAYERS]; // ${tr('muda a cada conexão: o que um jogador deixou esperando não vale para o próximo')}`);
  if (!dynamic && A) L.push(`stock bool:${P}_In[MAX_PLAYERS][${A}], ${P}_Tick;`);
  if (anyAct('speed')) L.push(`stock ${P}_Cap[MAX_PLAYERS], ${P}_CapBy[MAX_PLAYERS] = {-1, ...};`);
  if (anyAct('proof')) L.push(`stock bool:${P}_Proof[MAX_PLAYERS], ${P}_ProofBy[MAX_PLAYERS] = {-1, ...}, Float:${P}_ProofHp[MAX_PLAYERS][2];`);
  if (anyAct('boundsSet')) L.push(`stock ${P}_BoundBy[MAX_PLAYERS] = {-1, ...};`);
  if (anyAct('camera')) L.push(`stock ${P}_CamBy[MAX_PLAYERS] = {-1, ...}, ${P}_CamRun[MAX_PLAYERS];`);
  if (anyAct('vehicle')) L.push(`stock ${P}_Car[MAX_PLAYERS]; // ${tr('o veículo que cada jogador ganhou (0 = nenhum)')}`);
  // (an object of an old movement of two points goes to its target when the map loads: it starts there)
  // what the target of a gate action is: a gate, an object that moves by stages, one of the old movement, or '' (none, or gone: no action)
  const gateWay = ({ ac }) => (ac.type !== 'gate' ? '' : routeOf(ac.target) >= 0 ? 'route' : gateOf(ac.target) >= 0 ? 'gate' : project.find(ac.target)?.move && refIdx.has(ac.target) ? 'object' : '');
  if (acts.some(x => gateWay(x) === 'object')) {
    const at = refs.map(u => { const o = project.find(u); return refKind(u) === 'objects' && isOldMove(o) && !o.gate; });
    L.push(`stock bool:${P}_Moved[${Math.max(1, refs.length)}]${at.some(Boolean) ? ` = {${at.map(String).join(', ')}}` : ''}; // ${tr('objeto movido por uma área: true quando está no lugar de destino')}`);
  }
  // the middle of each area (where the push comes from and where the music plays)
  if (A && (anyAct('push') || anyAct('audio'))) {
    L.push(...table(`stock const Float:${P}_Mids[${A}][3]`, areas.map(a => {
      const m = areaMiddle(a), on = heldBy(a) >= 0;          // (attached: from the place of the area, which goes with the item)
      return on ? `{${fx(m.x - a.x)}, ${fx(m.y - a.y)}, ${fx(m.z + 1 - a.z)}}` : `{${cx(m.x)}, ${cy(m.y)}, ${cz(m.z + 1)}}`;
    }), 4));
  }
  if (anyAct('items') && canToggle) L.push(...table(`stock const ${P}_RefKind[${refs.length}]`, refs.map(u => (refDyn(u) && typeOf(u)) || '-1'), 4));
  if (objMode === 'mixed') L.push(...table(`stock const bool:${P}_RefDyn[${refs.length}]`, refs.map(u => (refDyn(u) ? 'true' : 'false')), 12, tr('true: objeto do Streamer')));
  const seq = S ? seqPart(project, { id, P, dynamic, center, f, refIdx, refDyn, lists: seqLists, areas, N, cpBack, cpDynamic }) : null;
  if (seq) L.push(...seq.decl);
  const polyDecl = [];
  let decl = L.splice(0).join('\n');

  // ----- creating the areas (before the items shown only inside them, which take their ids); what follows an item is attached after it
  if (A) {
    const follow = [];
    L.push(`stock ${P}_Load()`);
    L.push('{');
    areas.forEach((a, k) => {
      const at = heldBy(a) >= 0 ? { x: 0, y: 0, z: 0 } : a;
      const c = heldBy(a) >= 0 ? { x: 0, y: 0, z: 0 } : center;
      if (dynamic) {
        L.push(`    ${areaVar(id, k)} = ${createCall(a, streamerShape(a, at, c), { P, k, fx, extra: polyDecl })}; // ${pawnStr(a.name, true)}`);
        if (heldBy(a) >= 0) {
          const r = `${P}_Ref[${heldBy(a)}]`, off = `${fx(a.attach.ox)}, ${fx(a.attach.oy)}, ${fx(a.attach.oz)}`;
          if (refKind(a.attach.to) === 'vehicles') follow.push(`    AttachDynamicAreaToVehicle(${areaVar(id, k)}, ${r}, ${off});`);
          else follow.push(`    AttachDynamicAreaToObject(${areaVar(id, k)}, STREAMER_TAG_OBJECT:${r}, ${refDyn(a.attach.to) ? 'STREAMER_OBJECT_TYPE_DYNAMIC' : 'STREAMER_OBJECT_TYPE_GLOBAL'}, INVALID_PLAYER_ID, ${off});`);
        }
        if (!a.spectate) L.push(`    ToggleDynAreaSpectateMode(${areaVar(id, k)}, 0);`);
      } else L.push(`    ${areaVar(id, k)} = 1; // ${pawnStr(a.name, true)}`);
    });
    for (const [, s] of sets) s.idx.forEach((k, j) => L.push(`    ${P}_Set${s.k}[${j}] = ${areaVar(id, k)};`));
    if (!dynamic) L.push(`    ${P}_Tick = SetTimer("${P}_Check", 500, true);`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
    L.push(`stock ${P}_Unload()`);
    L.push('{');
    if (dynamic) L.push(`    for (new k = 0; k < ${P}_N; k++) DestroyDynamicArea(${P}_Id[k]);`);
    else L.push(`    KillTimer(${P}_Tick);`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
    if (polyDecl.length) decl += '\n' + polyDecl.join('\n');
    early.push(`${P}_Load();`);
    if (follow.length) {
      // (the Streamer leaves out the players who stand still: an area that goes with an item would pass by them unseen)
      follow.push('    for (new p = 0; p < MAX_PLAYERS; p++) if (IsPlayerConnected(p)) Streamer_ToggleIdleUpdate(p, true);');
      L.push(`stock ${P}_Follow()`, '{', ...follow, '    return 1;', '}', '');
      init.push(`${P}_Follow();`);
    }
    exit.push(`${P}_Unload();`);
  }

  // where an area that goes with an item is now
  const goes = areas.filter(a => heldBy(a) >= 0), attached = goes.length > 0;
  if (attached && (!dynamic || anyAct('push') || anyAct('audio'))) L.push(...anchorCode(P, goes.map(a => refKind(a.attach.to)), objCall, !!follow));
  // ----- without the Streamer: the shapes checked by the script
  if (A && !dynamic) L.push(...checkCode(P, attached));
  // what a player who leaves the server had (timers, effects that last while inside): in <P>_Quit
  const quit = [];
  if (anyAct('vehicle')) {
    quit.push(`if (${P}_Car[playerid]) DestroyVehicle(${P}_Car[playerid]);`, `${P}_Car[playerid] = 0;`);
    exit.push(`for (new p = 0; p < MAX_PLAYERS; p++) if (${P}_Car[p]) DestroyVehicle(${P}_Car[p]);`);
  }
  if (A && !dynamic) quit.push(`for (new k = 0; k < ${P}_N; k++) ${P}_In[playerid][k] = false;`);

  // ----- entering, leaving, the triggers (and the actions, which the sequences use too)
  if (A || N) {
    if (A && dynamic) {
      L.push(`stock ${P}_Index(STREAMER_TAG_AREA:areaid)`);
      L.push('{');
      L.push(`    for (new k = 0; k < ${P}_N; k++) if (${P}_Id[k] == areaid) return k;`);
      L.push('    return -1;');
      L.push('}');
      L.push('');
      hook('OnPlayerEnterDynamicArea', `${P}_Enter(playerid, ${P}_Index(areaid));`);
      hook('OnPlayerLeaveDynamicArea', `${P}_Leave(playerid, ${P}_Index(areaid));`);
    }
    const gateKinds = new Set(acts.map(gateWay).filter(k => k === 'gate' || k === 'object'));
    const routes = acts.some(x => gateWay(x) === 'route' || (x.ac.type === 'route' && routeOf(x.ac.target) >= 0));
    L.push(...runCode(P, G, { A, T, N, dynamic, anyWhen, anyAct, refs, gateKinds, routes, callRoute, gateCall, hasBounds: bounds.length > 0, objCall, canToggle, seqArea: seq?.area, attached }));
  }
  if (A || S) {
    L.push(`stock ${P}_Join(playerid)`, '{', `    ${P}_Seq[playerid]++;`,  ...(T ? [`    for (new t = 0; t < sizeof(${P}_Trig); t++) ${P}_Last[playerid][t] = 0;`] : []), '    return 1;', '}', '');
    hook('OnPlayerConnect', `${P}_Join(playerid);`);
    // (not in OnPlayerConnect: there a filterscript runs before the Streamer knows the player)
    if (attached && dynamic) hook('OnPlayerSpawn', 'Streamer_ToggleIdleUpdate(playerid, true);');
  }
  if (A) {
    if (anyWhen('stay') || anyWhen('while')) quit.push(`for (new t = 0; t < sizeof(${P}_Trig); t++)`, '{', `    if (${P}_Timer[playerid][t]) KillTimer(${P}_Timer[playerid][t]);`, `    ${P}_Timer[playerid][t] = 0;`, '}');
    if (anyWhen('key')) hook('OnPlayerKeyStateChange', `${P}_Key(playerid, _:newkeys, _:oldkeys);`);
    if (anyAct('proof')) hook('OnPlayerTakeDamage', `${P}_Hurt(playerid);`);
    if (anyAct('speed')) hook('OnPlayerUpdate', `${P}_Limit(playerid);`);
    const lasting = ['speed', 'proof', 'boundsSet', 'camera'].filter(anyAct);
    quit.push(...lasting.map(t => ({ speed: `${P}_CapBy[playerid] = -1, ${P}_Cap[playerid] = 0;`, proof: `${P}_ProofBy[playerid] = -1, ${P}_Proof[playerid] = false;`, boundsSet: `${P}_BoundBy[playerid] = -1;`, camera: `${P}_CamBy[playerid] = -1;` }[t])));
  }
  if (quit.length) {
    L.push(`stock ${P}_Quit(playerid)`, '{', ...quit.map(x => '    ' + x), '    return 1;', '}', '');
    hook('OnPlayerDisconnect', `${P}_Quit(playerid);`);
  }
  // ----- the sequences
  if (seq) {
    L.push(...seq.code);
    for (const [cb, lines] of Object.entries(seq.hooks)) hook(cb, ...lines);
    init.push(...seq.init);
    exit.push(...seq.exit);
  }
  if (bounds.length) {
    L.push(`// ${tr('Aplica os limites do mundo número b ao jogador (não funciona em interiores)')}`);
    L.push(`stock ${P}_Bounds(playerid, b)`);
    L.push('{');
    L.push(`    return SetPlayerWorldBounds(playerid, ${P}_Bound[b][0], ${P}_Bound[b][1], ${P}_Bound[b][2], ${P}_Bound[b][3]);`);
    L.push('}');
    L.push('');
    L.push(`stock ${P}_NoBounds(playerid)`);
    L.push('{');
    L.push('#if defined _INC_open_mp');
    L.push('    return ClearPlayerWorldBounds(playerid);');
    L.push('#else');
    L.push(`    return SetPlayerWorldBounds(playerid, 20000.0, -20000.0, 20000.0, -20000.0); // ${tr('o padrão do SA-MP')}`);
    L.push('#endif');
    L.push('}');
    L.push('');
    if (bounds.some(b => b.onSpawn)) hook('OnPlayerSpawn', `${P}_Bounds(playerid, ${P}_BndSpawn);`);
  }
  const usage = [...(seq?.usage || [])];
  if (bounds.length) usage.push(`${P}_Bounds(playerid, ${tr('número')});  // ${tr('aplica um limite do mundo')}`, `${P}_NoBounds(playerid);  // ${tr('tira os limites do mundo')}`);
  if (A && dynamic) usage.push(`IsPlayerInDynamicArea(playerid, ${areaVar(id, 0)});  // ${tr('o jogador está na área "{0}"?', areas[0].name)}`);
  if (A && !dynamic) usage.push(`${P}_In[playerid][0];  // ${tr('o jogador está na área "{0}"?', areas[0].name)}`);
  return { prefix: P, decl, code: L.join('\n'), early, init, exit, hooks, usage, warnings, cmds: seq?.cmds || [] };
}

// The Streamer call that creates an area: the base function with named arguments, or the Ex one when it has several worlds, interiors
// or players
export function createCall(a, s, { P, k, fx, extra }) {
  const many = a.worlds.length > 1 || a.interiors.length > 1 || a.players.length > 1;
  const name = { circle: 'CreateDynamicCircle', cylinder: 'CreateDynamicCylinder', sphere: 'CreateDynamicSphere', rectangle: 'CreateDynamicRectangle', cuboid: 'CreateDynamicCuboid', polygon: 'CreateDynamicPolygon' }[s.type];
  let args;
  if (s.type === 'circle') args = [s.x, s.y, s.r].map(fx);
  else if (s.type === 'cylinder') args = [s.x, s.y, s.minz, s.maxz, s.r].map(fx);
  else if (s.type === 'sphere') args = [s.x, s.y, s.z, s.r].map(fx);
  else if (s.type === 'rectangle') args = [s.minx, s.miny, s.maxx, s.maxy].map(fx);
  else if (s.type === 'cuboid') args = [s.minx, s.miny, s.minz, s.maxx, s.maxy, s.maxz].map(fx);
  else {
    // a turned rectangle or cuboid has no corners in the list: its own little list
    const list = s.points.flat().map(fx);
    args = [`${P}_Poly${k}`];
    if (s.z) args.push(fx(s.z[0]), fx(s.z[1]));
    args.push(`.maxpoints = ${list.length}`);
    extra.push(...table(`stock const Float:${P}_Poly${k}[${list.length}]`, list, 10, tr('cantos de "{0}" (X, Y)', pawnStr(a.name, true))));
  }
  const named = [];
  if (many) {
    if (a.worlds.length) named.push(`.worlds = {${a.worlds.join(', ')}}`);
    if (a.interiors.length) named.push(`.interiors = {${a.interiors.join(', ')}}`);
    if (a.players.length) named.push(`.players = {${a.players.join(', ')}}`);
  } else {
    if (a.worlds.length) named.push(`.worldid = ${a.worlds[0]}`);
    if (a.interiors.length) named.push(`.interiorid = ${a.interiors[0]}`);
    if (a.players.length) named.push(`.playerid = ${a.players[0]}`);
  }
  if (a.priority) named.push(`.priority = ${a.priority}`);
  return `${name}${many ? 'Ex' : ''}(${[...args, ...named].join(', ')})`;
}

// One action as a row of the tables: i [type, wait, v1..v5, item], f [12 numbers], s (text). The import reads them back (actionFromRow)
function actionRow(ac, { project, refIdx, gateOf, routeOf, actRefs, bounds, warnings, areaName, inSeq = false, dynamic, center }) {
  const i = [ACT_CODE[ac.type], ac.wait, 0, 0, 0, 0, 0, -1], fl = new Array(12).fill(0);
  let s = '';
  const name = ac.type;
  const until = ac.untilLeave && !inSeq ? 1 : 0;          // (a sequence has no area to leave)
  const warn = (areaKey, seqKey, ...args) => warnings.push(tr(inSeq ? seqKey : areaKey, areaName, ...args));
  switch (ac.type) {
    case 'message': i[2] = ac.time; i[3] = ac.gtStyle; s = pawnStr(gtText(plainLetters(ac.text))); break;
    case 'chat': i[2] = ac.color | 0; s = pawnStr(gameText(ac.text) ?? plainLetters(ac.text)); break;
    case 'health': i[2] = ac.heal; break;
    case 'armour': i[2] = Math.min(100, ac.amount); break;
    case 'money': i[2] = ac.amount; break;
    case 'weapon': i[2] = ac.weapon; i[3] = ac.ammo; break;
    case 'wanted': i[2] = OP_CODE[ac.wantedOp]; i[3] = ac.stars; break;
    case 'teleport': fl.splice(0, 4, ac.x - center.x, ac.y - center.y, ac.z - center.z, ac.rot); i[2] = ac.interior; i[3] = ac.world; break;
    case 'vehicle': fl.splice(0, 4, ac.x ? ac.x - center.x : 0, ac.y ? ac.y - center.y : 0, ac.z ? ac.z - center.z : 0, ac.rot); i[2] = ac.model; break;
    case 'speed': i[2] = ac.speed; i[3] = until; break;
    case 'skin': i[2] = ac.skin; break;
    case 'weather': i[2] = ac.weather; break;
    case 'time': i[2] = ac.hour; i[3] = ac.minute; break;
    case 'explosion': i[2] = ac.explosion; break;
    case 'sound': i[2] = ac.sound; break;
    case 'audio': s = pawnStr(ac.url, true); fl[0] = ac.dist; break;
    case 'gate': {
      i[2] = GATE_CODE[ac.gateOp];
      const g = gateOf(ac.target), o = project.find(ac.target), r = routeOf(ac.target);
      if (r >= 0) {
        // an object that moves by stages (a two-point movement made a route): open goes to the last stop, close to the first, toggle to the next
        i[0] = ACT_CODE.route; i[7] = r;
        i[2] = ROUTE_OP_CODE[ac.gateOp === 'toggle' ? 'next' : 'goto']; i[3] = ac.gateOp === 'open' ? routeStops(o, 'mp').length - 1 : 0;
      } else if (g >= 0) { i[3] = 0; i[7] = g; }
      else if (o?.move && refIdx.has(ac.target)) {
        i[3] = 1; i[7] = refIdx.get(ac.target);
        const m = o.move;
        fl.splice(0, 12, o.x - center.x, o.y - center.y, o.z - center.z, o.rx || 0, o.ry || 0, o.rz || 0, m.targetX - center.x, m.targetY - center.y, m.targetZ - center.z, m.targetRx || 0, m.targetRy || 0, m.targetRz || 0);
        i[4] = Math.round((m.speed || 1) * 1000);
      } else { i[0] = 0; warn('Área "{0}": a ação de portão não tem um portão ou objeto que se move.', 'Sequência "{0}": a ação de portão não tem um portão ou objeto que se move.'); }
      break;
    }
    case 'camera': {
      const p = project.cameras || {}, shot = (p.shots || []).find(c => c.id === ac.cam), path = (p.paths || []).find(c => c.id === ac.cam);
      const pv = (v) => [v.x - center.x, v.y - center.y, v.z - center.z];
      if (shot) fl.splice(0, 6, ...pv(shot.pos), ...pv(shot.look));
      else if (path?.keys?.length) {
        const a = path.keys[0], b = path.keys[path.keys.length - 1];
        fl.splice(0, 12, ...pv(a.pos), ...pv(a.look), ...pv(b.pos), ...pv(b.look));
        i[3] = Math.max(1, path.keys.slice(1).reduce((n, kk) => n + (kk.time | 0), 0));
      } else fl.splice(0, 6, ac.x - center.x, ac.y - center.y, ac.z - center.z, ac.lx - center.x, ac.ly - center.y, ac.lz - center.z);
      if (shot || path) s = pawnStr(ac.cam, true);                 // (the camera of the project, for the import)
      i[2] = ac.time; i[4] = ac.scene ? 2 : until;                 // (2: the scene of a step, which gives the camera back itself)
      break;
    }
    case 'proof': i[2] = ac.on ? 1 : 0; i[3] = until; break;
    case 'route': {
      const r = routeOf(ac.target);
      if (r >= 0) { i[2] = ROUTE_OP_CODE[ac.routeOp] ?? 0; i[3] = ac.stop; i[7] = r; }
      else { i[0] = 0; warn('Área "{0}": a ação de movimento por etapas não tem um objeto que se move.', 'Sequência "{0}": a ação de movimento por etapas não tem um objeto que se move.'); }
      break;
    }
    case 'items': {
      const list = ac.items.filter(u => refIdx.has(u));
      if (list.length < ac.items.length) warn('Área "{0}": mostrar ou esconder itens só funciona com os itens do Streamer ({1} de {2}).', 'Sequência "{0}": mostrar ou esconder itens só funciona com os itens do Streamer ({1} de {2}).', list.length, ac.items.length);
      if (!list.length) { i[0] = 0; break; }
      i[2] = ac.on ? 1 : 0; i[3] = actRefs.length; i[4] = list.length;
      for (const u of list) actRefs.push(refIdx.get(u));
      s = list.map(u => ITEM_TYPE[project.kindOf(u)]?.replace('STREAMER_TYPE_', '') || '').join(' ');
      break;
    }
    case 'boundsSet': {
      const b = bounds.findIndex(x => x.uid === ac.bound);
      if (b < 0) { i[0] = 0; warn('Área "{0}": a ação de limites do mundo não tem um limite escolhido.', 'Sequência "{0}": a ação de limites do mundo não tem um limite escolhido.'); }
      i[2] = b; i[3] = until;
      break;
    }
    default: break;
  }
  return { i, f: fl, s, name: `${name}${ac.wait ? ` +${ac.wait} ms` : ''}` };
}

// The place of an area that goes with an item (its offset turns with the item, as in the Streamer; the area itself does not turn)
// asked: the gamemode of the test says where it is (SAMSP_ItemAt)
function anchorCode(P, kinds, objCall, asked) {
  const L = [], cars = kinds.includes('vehicles'), objs = kinds.some(k => k !== 'vehicles');
  L.push(`stock bool:${P}_Anchor(k, &Float:x, &Float:y, &Float:z)`);
  L.push('{');
  L.push(`    new r = floatround(${P}_Attach[k][0]);`);
  L.push('    if (r < 0) return false;');
  L.push('    new Float:a;');
  const from = (n) => `CallRemoteFunction("SAMSP_ItemAt", "iii", floatround(${P}_Attach[k][1]), r, ${n})`;
  if (asked) L.push(`    if (!${from(0)}) return false;`, `    x = Float:${from(1)}, y = Float:${from(2)}, z = Float:${from(3)}, a = Float:${from(4)};`);
  else if (cars) L.push(`    ${objs ? `if (${P}_Attach[k][1] != 0.0) ` : ''}{ GetVehiclePos(${P}_Ref[r], x, y, z); GetVehicleZAngle(${P}_Ref[r], a); }`);
  if (objs && !asked) {
    L.push(...(cars ? ['    else'] : []), '    {', '        new Float:rx, Float:ry;',
      ...objCall('r', `{ GetDynamicObjectPos(STREAMER_TAG_OBJECT:${P}_Ref[r], x, y, z); GetDynamicObjectRot(STREAMER_TAG_OBJECT:${P}_Ref[r], rx, ry, a); }`,
        `{ GetObjectPos(${P}_Ref[r], x, y, z); GetObjectRot(${P}_Ref[r], rx, ry, a); }`).map(x => '        ' + x), '    }');
  }
  L.push(`    new Float:ox = ${P}_Attach[k][2], Float:oy = ${P}_Attach[k][3];`);
  L.push(`    x += ox * floatcos(a, degrees) - oy * floatsin(a, degrees), y += ox * floatsin(a, degrees) + oy * floatcos(a, degrees), z += ${P}_Attach[k][4];`);
  L.push('    return true;');
  L.push('}');
  L.push('');
  return L;
}

// Without the Streamer: whether a player is in each area, with the same rules (the edge counts as inside), every half second
function checkCode(P, attached) {
  const L = [];
  L.push(`stock bool:${P}_Poly(k, Float:x, Float:y)`);
  L.push('{');
  L.push(`    new s = ${P}_PtsAt[k][0], n = ${P}_PtsAt[k][1], bool:in = false;`);
  L.push('    for (new i = 0; i < n; i += 2)');
  L.push('    {');
  L.push('        new j = i ? i - 2 : n - 2;');
  L.push(`        new Float:xi = ${P}_Pts[s + i], Float:yi = ${P}_Pts[s + i + 1], Float:xj = ${P}_Pts[s + j], Float:yj = ${P}_Pts[s + j + 1];`);
  L.push('        if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) in = !in;');
  L.push('    }');
  L.push('    return in;');
  L.push('}');
  L.push('');
  L.push(`stock bool:${P}_Has(k, col, value)`);
  L.push('{');
  L.push(`    new s = ${P}_WhoAt[k][0], n = ${P}_WhoAt[k][col];`);
  L.push('    if (!n) return true;');
  L.push(`    for (new c = 1; c < col; c++) s += ${P}_WhoAt[k][c];`);
  L.push(`    for (new i = 0; i < n; i++) if (${P}_Who[s + i] == value) return true;`);
  L.push('    return false;');
  L.push('}');
  L.push('');
  L.push(`stock bool:${P}_Inside(playerid, k)`);
  L.push('{');
  L.push(`    if (${P}_Shape[k][9] == 0.0 && GetPlayerState(playerid) == PLAYER_STATE_SPECTATING) return false;`);
  L.push(`    if (!${P}_Has(k, 1, GetPlayerVirtualWorld(playerid)) || !${P}_Has(k, 2, GetPlayerInterior(playerid)) || !${P}_Has(k, 3, playerid)) return false;`);
  L.push(`    new Float:px, Float:py, Float:pz, Float:ax = ${P}_Shape[k][1], Float:ay = ${P}_Shape[k][2], Float:az = ${P}_Shape[k][3];`);
  L.push('    GetPlayerPos(playerid, px, py, pz);');
  if (attached) L.push(`    ${P}_Anchor(k, ax, ay, az);`);
  L.push(`    new Float:dx = px - ax, Float:dy = py - ay, Float:h = ${P}_Shape[k][6], Float:r0 = ${P}_Shape[k][4];`);
  L.push(`    new kind = floatround(${P}_Shape[k][0]);`);
  L.push('    if (kind == 2) return dx * dx + dy * dy + (pz - az) * (pz - az) <= r0 * r0;');
  L.push('    if (h > 0.0 && (pz < az || pz > az + h)) return false;');
  L.push('    if (kind <= 1) return dx * dx + dy * dy <= r0 * r0;');
  L.push(`    new Float:t = -${P}_Shape[k][7], Float:lx = dx * floatcos(t, degrees) - dy * floatsin(t, degrees), Float:ly = dx * floatsin(t, degrees) + dy * floatcos(t, degrees);`);
  L.push(`    if (kind == 3) return floatabs(lx) <= r0 && floatabs(ly) <= ${P}_Shape[k][5];`);
  L.push(`    return ${P}_Poly(k, lx, ly);`);
  L.push('}');
  L.push('');
  L.push(`forward ${P}_Check();`);
  L.push(`public ${P}_Check()`);
  L.push('{');
  L.push('    for (new p = 0; p < MAX_PLAYERS; p++)');
  L.push('    {');
  L.push('        if (!IsPlayerConnected(p)) continue;');
  L.push(`        for (new k = 0; k < ${P}_N; k++)`);
  L.push('        {');
  L.push(`            new bool:in = ${P}_Inside(p, k);`);
  L.push(`            if (in == ${P}_In[p][k]) continue;`);
  L.push(`            ${P}_In[p][k] = in;`);
  L.push(`            if (in) ${P}_Enter(p, k); else ${P}_Leave(p, k);`);
  L.push('        }');
  L.push('    }');
  L.push('    return 1;');
  L.push('}');
  L.push('');
  return L;
}

// Entering and leaving (k: the index of the area), the conditions, the waits and each action
function runCode(P, G, { A, T, N, dynamic, anyWhen, anyAct, refs, gateKinds, routes, callRoute, gateCall, hasBounds, objCall, canToggle, seqArea, attached }) {
  const L = [];
  const inside = (p, k) => (dynamic ? `IsPlayerInDynamicArea(${p}, ${P}_Id[${k}])` : `${P}_In[${p}][${k}]`);
  // the speed of the player (a condition of the triggers, {speed} in the texts)
  if (T || N) {
    L.push(`stock ${P}_Speed(playerid)`);
    L.push('{');
    L.push('    new Float:x, Float:y, Float:z, v = GetPlayerVehicleID(playerid);');
    L.push('    if (v) GetVehicleVelocity(v, x, y, z); else GetPlayerVelocity(playerid, x, y, z);');
    L.push('    return floatround(floatsqroot(x * x + y * y + z * z) * 180.0);');
    L.push('}');
    L.push('');
  }
  // conditions of a trigger
  if (T) {
    L.push(`stock bool:${P}_InList(s, n, value)`);
    L.push('{');
    L.push(`    for (new i = 0; i < n; i++) if (${P}_List[s + i] == value) return true;`);
    L.push('    return n == 0;');
    L.push('}');
    L.push('');
    L.push(`stock bool:${P}_Can(playerid, t)`);
    L.push('{');
    L.push(`    new v = GetPlayerVehicleID(playerid), st = _:GetPlayerState(playerid), now = GetTickCount();`);
    L.push(`    if (${P}_Trig[t][9] && ${P}_Last[playerid][t]) return false;`);
    L.push(`    if (${P}_Trig[t][10] && ${P}_Last[playerid][t] && now - ${P}_Last[playerid][t] < ${P}_Trig[t][10]) return false;`);
    L.push(`    if ((${P}_Trig[t][4] == 1 && v) || (${P}_Trig[t][4] == 2 && !v)) return false;`);
    L.push(`    if (v && ((${P}_Trig[t][5] == 1 && st != _:PLAYER_STATE_DRIVER) || (${P}_Trig[t][5] == 2 && st != _:PLAYER_STATE_PASSENGER))) return false;`);
    L.push(`    if (v && !${P}_InList(${P}_Trig[t][13], ${P}_Trig[t][14], GetVehicleModel(v))) return false;`);
    L.push(`    if (!${P}_InList(${P}_Trig[t][15], ${P}_Trig[t][16], GetPlayerSkin(playerid))) return false;`);
    L.push(`    if (${P}_Trig[t][8] && ${P}_Speed(playerid) < ${P}_Trig[t][8]) return false;`);
    L.push(`    if (${P}_Trig[t][6] >= 0 && ${P}_Trig[t][7] >= 0)`);
    L.push('    {');
    L.push('        new h, m;');
    L.push('        GetPlayerTime(playerid, h, m);');
    L.push(`        new a = ${P}_Trig[t][6], b = ${P}_Trig[t][7];`);
    L.push('        if (a <= b ? (h < a || h > b) : (h < a && h > b)) return false;');
    L.push('    }');
    L.push(`    ${P}_Last[playerid][t] = now ? now : 1;`);
    L.push('    return true;');
    L.push('}');
    L.push('');
    // the actions one after the other; a wait goes by a timer that comes back to the next one
    L.push(`stock ${P}_Fire(playerid, t)`);
    L.push('{');
    L.push(`    if (!${P}_Can(playerid, t)) return 0;`);
    L.push(`    return ${P}_Run(playerid, t, 0, ${P}_Seq[playerid], 0);`);
    L.push('}');
    L.push('');
    L.push(`// ${tr('As ações do gatilho t, uma depois da outra, a partir de step; uma espera volta aqui pelo timer (waited = 1)')}`);
    L.push(`forward ${P}_Run(playerid, t, step, seq, waited);`);
    L.push(`public ${P}_Run(playerid, t, step, seq, waited)`);
    L.push('{');
    L.push(`    if (!IsPlayerConnected(playerid) || seq != ${P}_Seq[playerid]) return 0;`);
    L.push(`    for (new i = step; i < ${P}_Trig[t][12]; i++)`);
    L.push('    {');
    L.push(`        new a = ${P}_Trig[t][11] + i;`);
    L.push(`        if (${P}_Act[a][1] > 0 && !(waited && i == step))`);
    L.push('        {');
    L.push(`            SetTimerEx("${P}_Run", ${P}_Act[a][1], false, "iiiii", playerid, t, i, seq, 1);`);
    L.push('            return 1;');
    L.push('        }');
    L.push(`        ${P}_Do(playerid, ${P}_Trig[t][0], a);`);
    L.push('    }');
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  // entering and leaving
  if (A) {
  L.push(`stock ${P}_Enter(playerid, k)`);
  L.push('{');
  if (!T && !seqArea) L.push('    #pragma unused playerid');
  L.push('    if (k < 0) return 0;');
  if (T) {
    L.push(`    for (new t = 0; t < sizeof(${P}_Trig); t++)`);
    L.push('    {');
    L.push(`        if (${P}_Trig[t][0] != k) continue;`);
    L.push(`        if (${P}_Trig[t][1] == 0) ${P}_Fire(playerid, t);`);
    if (anyWhen('stay') || anyWhen('while')) {
      L.push(`        else if (${P}_Trig[t][1] == 2 || ${P}_Trig[t][1] == 4)`);
      L.push('        {');
      L.push(`            if (${P}_Timer[playerid][t]) KillTimer(${P}_Timer[playerid][t]);`);
      L.push(`            ${P}_Timer[playerid][t] = SetTimerEx("${P}_Repeat", ${P}_Trig[t][2], ${P}_Trig[t][1] == 4, "iii", playerid, t, ${P}_Seq[playerid]);`);
      L.push('        }');
    }
    L.push('    }');
  }
  if (seqArea) L.push('    ' + seqArea.enter);     // (a step of a sequence in this area)
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`stock ${P}_Leave(playerid, k)`);
  L.push('{');
  if (!T && !seqArea) L.push('    #pragma unused playerid');
  L.push('    if (k < 0) return 0;');
  if (T) {
    L.push(`    for (new t = 0; t < sizeof(${P}_Trig); t++)`);
    L.push('    {');
    L.push(`        if (${P}_Trig[t][0] != k) continue;`);
    L.push(`        if (${P}_Trig[t][1] == 1) ${P}_Fire(playerid, t);`);
    if (anyWhen('stay') || anyWhen('while')) L.push(`        if (${P}_Timer[playerid][t]) { KillTimer(${P}_Timer[playerid][t]); ${P}_Timer[playerid][t] = 0; }`);
    L.push('    }');
  }
  // what lasts while inside ends when leaving the area that started it
  if (anyAct('speed')) L.push(`    if (${P}_CapBy[playerid] == k) ${P}_CapBy[playerid] = -1, ${P}_Cap[playerid] = 0;`);
  if (anyAct('proof')) L.push(`    if (${P}_ProofBy[playerid] == k) ${P}_ProofBy[playerid] = -1, ${P}_Proof[playerid] = false;`);
  if (anyAct('boundsSet') && hasBounds) L.push(`    if (${P}_BoundBy[playerid] == k) { ${P}_BoundBy[playerid] = -1; ${P}_NoBounds(playerid); }`);
  if (anyAct('camera')) L.push(`    if (${P}_CamBy[playerid] == k) { ${P}_CamBy[playerid] = -1; SetCameraBehindPlayer(playerid); }`);
  if (seqArea) L.push('    ' + seqArea.leave);
  L.push('    return 1;');
  L.push('}');
  L.push('');
  }
  if (anyWhen('stay') || anyWhen('while')) {
    L.push(`forward ${P}_Repeat(playerid, t, seq);`);
    L.push(`public ${P}_Repeat(playerid, t, seq)`);
    L.push('{');
    L.push(`    if (!IsPlayerConnected(playerid) || seq != ${P}_Seq[playerid]) return 0;`);
    L.push(`    if (${P}_Trig[t][1] == 2) ${P}_Timer[playerid][t] = 0;`);
    L.push(`    if (${inside('playerid', `${P}_Trig[t][0]`)}) ${P}_Fire(playerid, t);`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  if (anyWhen('key')) {
    L.push(`stock ${P}_Key(playerid, newkeys, oldkeys)`);
    L.push('{');
    L.push(`    for (new t = 0; t < sizeof(${P}_Trig); t++)`);
    L.push('    {');
    L.push(`        new key = ${P}_Trig[t][3];`);
    L.push(`        if (${P}_Trig[t][1] != 3 || !key || (newkeys & key) != key || (oldkeys & key) == key) continue;`);
    L.push(`        if (${inside('playerid', `${P}_Trig[t][0]`)}) ${P}_Fire(playerid, t);`);
    L.push('    }');
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  if (anyAct('proof')) {
    L.push(`stock ${P}_Hurt(playerid)`);
    L.push('{');
    L.push(`    if (!${P}_Proof[playerid]) return 0;`);
    L.push(`    SetPlayerHealth(playerid, ${P}_ProofHp[playerid][0]);`);
    L.push(`    SetPlayerArmour(playerid, ${P}_ProofHp[playerid][1]);`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  if (anyAct('speed')) {
    L.push(`stock ${P}_Limit(playerid)`);
    L.push('{');
    L.push(`    if (!${P}_Cap[playerid] || GetPlayerState(playerid) != PLAYER_STATE_DRIVER) return 1;`);
    L.push('    new v = GetPlayerVehicleID(playerid), Float:x, Float:y, Float:z;');
    L.push('    GetVehicleVelocity(v, x, y, z);');
    L.push('    new Float:s = floatsqroot(x * x + y * y + z * z) * 180.0;');
    L.push(`    if (s > float(${P}_Cap[playerid])) { new Float:k = float(${P}_Cap[playerid]) / s; SetVehicleVelocity(v, x * k, y * k, z * k); }`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  if (N) L.push(...doCode(P, G, { A, dynamic, anyAct, hasBounds, gateKinds, routes, callRoute, gateCall, objCall, canToggle, attached }));
  return L;
}

// Each action (a: its row; k: the area, -1 for a sequence)
function doCode(P, G, { A, dynamic, anyAct, hasBounds, gateKinds, routes, callRoute, gateCall, objCall, canToggle, attached }) {
  const L = [];
  const I = (n) => `${P}_Act[a][${n}]`, F = (n) => `${P}_ActF[a][${n}]`;
  L.push(`stock ${P}_Fill(playerid, k, const src[], dest[], size = sizeof dest)`);
  L.push('{');
  L.push('    format(dest, size, "%s", src);');
  L.push('    new p, v[MAX_PLAYER_NAME + 1];');
  L.push(`    while ((p = strfind(dest, "{speed}")) != -1) { strdel(dest, p, p + 7); valstr(v, ${P}_Speed(playerid)); strins(dest, v, p, size); }`);
  if (A) L.push(`    while (k >= 0 && (p = strfind(dest, "{area}")) != -1) { strdel(dest, p, p + 6); strins(dest, ${P}_Name[k], p, size); }`);
  else L.push('    #pragma unused k');
  L.push('    while ((p = strfind(dest, "{player}")) != -1) { strdel(dest, p, p + 8); GetPlayerName(playerid, v, sizeof v); strins(dest, v, p, size); }');
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`stock ${P}_Do(playerid, k, a)`);
  L.push('{');
  L.push('    new v = GetPlayerVehicleID(playerid), Float:x, Float:y, Float:z, text[300];');
  L.push('    #pragma unused text, x, y, z, v, k');
  L.push(`    switch (${I(0)})`);
  L.push('    {');
  const c = (n, ...lines) => { L.push(`        case ${n}:`, '        {', ...lines.map(l => '            ' + l), '        }'); };
  if (anyAct('message')) c(1, `${P}_Fill(playerid, k, ${P}_ActS[a], text);`, `GameTextForPlayer(playerid, text, ${I(2)}, ${I(3)});`);
  if (anyAct('chat')) c(2, `${P}_Fill(playerid, k, ${P}_ActS[a], text);`, `text[144] = 0; // ${tr('o chat do SA-MP não mostra uma linha com mais de 144 letras')}`, `SendClientMessage(playerid, ${I(2)}, text);`);
  // (healing never takes health away: a player with more than 100 keeps it. The game tells the server 0 when the health is infinite, as in
  // a god mode: a living player with 0 is that)
  if (anyAct('health')) c(3, 'GetPlayerHealth(playerid, x);', 'if (x < 1.0 || x >= 100.0) return 1;',
    // (without damage: a hit that is about to be undone does not count)
    ...(anyAct('proof') ? [`if (${P}_Proof[playerid] && ${P}_ProofHp[playerid][0] > x) x = ${P}_ProofHp[playerid][0];`] : []),
    `x = ${I(2)} ? x + float(${I(2)}) : 100.0;`, 'if (x > 100.0) x = 100.0;', 'SetPlayerHealth(playerid, x);',
    ...(anyAct('proof') ? [`if (${P}_Proof[playerid]) ${P}_ProofHp[playerid][0] = x;`] : []));                 // (without damage: he keeps what he got)
  if (anyAct('armour')) c(4, `SetPlayerArmour(playerid, float(${I(2)}));`, ...(anyAct('proof') ? [`if (${P}_Proof[playerid]) ${P}_ProofHp[playerid][1] = float(${I(2)});`] : []));
  if (anyAct('money')) c(5, `GivePlayerMoney(playerid, ${I(2)});`);
  if (anyAct('weapon')) c(6, '#if defined _INC_open_mp', `    GivePlayerWeapon(playerid, WEAPON:${I(2)}, ${I(3)});`, '#else', `    GivePlayerWeapon(playerid, ${I(2)}, ${I(3)});`, '#endif');
  if (anyAct('disarm')) c(7, '#if defined _INC_open_mp', '    SetPlayerArmedWeapon(playerid, WEAPON_FIST);', '#else', '    SetPlayerArmedWeapon(playerid, 0);', '#endif');
  if (anyAct('skills')) c(8, '#if defined _INC_open_mp', '    for (new s = 0; s < 11; s++) SetPlayerSkillLevel(playerid, WEAPONSKILL:s, 999);', '#else', '    for (new s = 0; s < 11; s++) SetPlayerSkillLevel(playerid, s, 999);', '#endif');
  if (anyAct('wanted')) c(9, 'new w = GetPlayerWantedLevel(playerid), n = ' + I(3) + ';',
    `w = ${I(2)} == 0 ? n : ${I(2)} == 1 ? w + n : ${I(2)} == 2 ? w - n : (w > n ? n : w);`, 'SetPlayerWantedLevel(playerid, w < 0 ? 0 : w > 6 ? 6 : w);');
  if (anyAct('teleport')) c(10, `SetPlayerInterior(playerid, ${I(2)});`, `SetPlayerVirtualWorld(playerid, ${I(3)});`,
    `if (v && GetPlayerState(playerid) == PLAYER_STATE_DRIVER) { LinkVehicleToInterior(v, ${I(2)}); SetVehicleVirtualWorld(v, ${I(3)}); SetVehiclePos(v, ${F(0)}, ${F(1)}, ${F(2)}); SetVehicleZAngle(v, ${F(3)}); }`,
    `else { SetPlayerPos(playerid, ${F(0)}, ${F(1)}, ${F(2)}); SetPlayerFacingAngle(playerid, ${F(3)}); }`);
  if (anyAct('vehicle')) c(11, 'GetPlayerPos(playerid, x, y, z);', `if (${F(0)} != 0.0 || ${F(1)} != 0.0) x = ${F(0)}, y = ${F(1)}, z = ${F(2)};`,
    `if (${P}_Car[playerid]) DestroyVehicle(${P}_Car[playerid]); // ${tr('um veículo por jogador: o que ele tinha ganhado sai')}`,
    `new car = ${P}_Car[playerid] = CreateVehicle(${I(2)}, x, y, z + 1.0, ${F(3)}, -1, -1, -1);`, 'SetVehicleVirtualWorld(car, GetPlayerVirtualWorld(playerid));', 'LinkVehicleToInterior(car, GetPlayerInterior(playerid));', 'PutPlayerInVehicle(playerid, car, 0);');
  if (anyAct('repair')) c(12, 'if (v) RepairVehicle(v);');
  if (anyAct('flip')) c(13, 'if (v) { GetVehicleZAngle(v, x); SetVehicleZAngle(v, x); }');
  if (anyAct('nitro')) c(14, 'if (v) AddVehicleComponent(v, 1010);');
  if (anyAct('speed')) c(15, `${P}_Cap[playerid] = ${I(2)};`, `${P}_CapBy[playerid] = ${I(3)} ? k : -1;`);
  if (anyAct('push')) c(16, 'new Float:mx, Float:my, Float:mz;', `${P}_Mid(k, mx, my, mz);`, 'GetPlayerPos(playerid, x, y, z);',
    'new Float:dx = x - mx, Float:dy = y - my, Float:d = floatsqroot(dx * dx + dy * dy);', 'if (d < 0.1) dx = 1.0, dy = 0.0, d = 1.0;',
    'if (v) SetVehicleVelocity(v, dx / d * 0.4, dy / d * 0.4, 0.1); else SetPlayerVelocity(playerid, dx / d * 0.3, dy / d * 0.3, 0.15);');
  if (anyAct('jetpack')) c(17, 'SetPlayerSpecialAction(playerid, SPECIAL_ACTION_USEJETPACK);');
  if (anyAct('skin')) c(18, `SetPlayerSkin(playerid, ${I(2)});`);
  if (anyAct('weather')) c(19, `SetPlayerWeather(playerid, ${I(2)});`);
  if (anyAct('time')) c(20, `SetPlayerTime(playerid, ${I(2)}, ${I(3)});`);
  if (anyAct('explosion')) c(21, 'GetPlayerPos(playerid, x, y, z);', `CreateExplosionForPlayer(playerid, x, y, z, ${I(2)}, 5.0);`);
  if (anyAct('sound')) c(22, 'GetPlayerPos(playerid, x, y, z);', `PlayerPlaySound(playerid, ${I(2)}, x, y, z);`);
  if (anyAct('audio')) c(23, 'new Float:mx, Float:my, Float:mz;', A ? `if (k >= 0) ${P}_Mid(k, mx, my, mz); else GetPlayerPos(playerid, mx, my, mz);` : 'GetPlayerPos(playerid, mx, my, mz);', '#if defined _INC_open_mp', `    PlayAudioStreamForPlayer(playerid, ${P}_ActS[a], mx, my, mz, ${F(0)}, ${F(0)} > 0.0);`, '#else', `    PlayAudioStreamForPlayer(playerid, ${P}_ActS[a], mx, my, mz, ${F(0)}, ${F(0)} > 0.0 ? 1 : 0);`, '#endif');
  if (anyAct('audioStop')) c(24, 'StopAudioStreamForPlayer(playerid);');
  if (anyAct('gate') && gateKinds.size) {
    const lines = [];
    lines.push(`new r = ${I(7)}, op = ${I(2)};`);
    // a gate of the gate system (Gate_<id>, which opens and closes by itself) or an object that moves, between its place and its target
    // (gateCall: the gates of another script, the test server's gamemode)
    if (gateKinds.has('gate') && gateCall) lines.push(`${gateKinds.has('object') ? `if (${I(3)} == 0) ` : ''}{`, `    ${gateCall('r', 'op')}`, '}');
    else if (gateKinds.has('gate')) {
      lines.push(`${gateKinds.has('object') ? `if (${I(3)} == 0) ` : ''}{`);
      lines.push(`    if (op == 0 && ${G}_State[r] == 0) ${G}_Move(r, true);`);
      lines.push(`    else if (op == 1 && ${G}_State[r] == 2) ${G}_Move(r, false);`);
      lines.push(`    else if (op == 2 && (${G}_State[r] == 0 || ${G}_State[r] == 2)) ${G}_Move(r, ${G}_State[r] == 0);`);
      lines.push('}');
    }
    if (gateKinds.has('object')) {
      if (gateKinds.has('gate')) lines.push('else');
      lines.push('{');
      lines.push(`    new bool:to = op == 0 ? true : op == 1 ? false : !${P}_Moved[r], p = to ? 6 : 0;`);
      lines.push(`    ${P}_Moved[r] = to;`);
      const to = `${F('p')}, ${F('p + 1')}, ${F('p + 2')}, float(${I(4)}) / 1000.0, ${F('p + 3')}, ${F('p + 4')}, ${F('p + 5')}`;
      lines.push(...objCall('r', `MoveDynamicObject(STREAMER_TAG_OBJECT:${P}_Ref[r], ${to});`, `MoveObject(${P}_Ref[r], ${to});`).map(x => '    ' + x));
      lines.push('}');
    }
    c(25, ...lines);
  }
  // (one call a line: the compiler of SA-MP takes lines of up to 511 letters)
  if (anyAct('camera')) c(26, `${P}_CamRun[playerid]++;`, `if (${I(3)})`, '{',
    `    InterpolateCameraPos(playerid, ${F(0)}, ${F(1)}, ${F(2)},`, `        ${F(6)}, ${F(7)}, ${F(8)}, ${I(3)}, CAMERA_MOVE);`,
    `    InterpolateCameraLookAt(playerid, ${F(3)}, ${F(4)}, ${F(5)},`, `        ${F(9)}, ${F(10)}, ${F(11)}, ${I(3)}, CAMERA_MOVE);`, '}',
    'else', '{', `    SetPlayerCameraPos(playerid, ${F(0)}, ${F(1)}, ${F(2)});`, `    SetPlayerCameraLookAt(playerid, ${F(3)}, ${F(4)}, ${F(5)});`, '}',
    `if (${I(4)} == 1) ${P}_CamBy[playerid] = k;`, `else if (!${I(4)}) SetTimerEx("${P}_CamEnd", ${I(2)} + ${I(3)}, false, "iii", playerid, ${P}_Seq[playerid], ${P}_CamRun[playerid]);`);
  if (anyAct('proof')) c(27, `${P}_Proof[playerid] = ${I(2)} != 0;`, `${P}_ProofBy[playerid] = ${I(2)} && ${I(3)} ? k : -1;`,
    `GetPlayerHealth(playerid, ${P}_ProofHp[playerid][0]);`,
    `if (${P}_ProofHp[playerid][0] < 1.0) ${P}_ProofHp[playerid][0] = Float:0x7F800000;`, `GetPlayerArmour(playerid, ${P}_ProofHp[playerid][1]);`);
  if (anyAct('items') && canToggle) c(28, `for (new i = 0; i < ${I(4)}; i++)`, '{',
    `    new r = ${P}_ActRef[${I(3)} + i];`, `    Streamer_ToggleItem(playerid, ${P}_RefKind[r], ${P}_Ref[r], ${I(2)});`, '}', 'Streamer_Update(playerid);');
  if (anyAct('boundsSet') && hasBounds) c(29, `if (${I(2)} >= 0) { ${P}_Bounds(playerid, ${I(2)}); ${P}_BoundBy[playerid] = ${I(3)} ? k : -1; }`);
  if (routes) c(31, callRoute(I(7), I(2), I(3)));
  if (anyAct('boundsClear') && hasBounds) c(30, `${P}_NoBounds(playerid);`);
  else if (anyAct('boundsClear')) c(30, '#if defined _INC_open_mp', '    ClearPlayerWorldBounds(playerid);', '#else', '    SetPlayerWorldBounds(playerid, 20000.0, -20000.0, 20000.0, -20000.0);', '#endif');
  L.push('    }');
  L.push('    return 1;');
  L.push('}');
  L.push('');
  if (A && (anyAct('push') || anyAct('audio'))) {
    L.push(`stock ${P}_Mid(k, &Float:x, &Float:y, &Float:z)`);
    L.push('{');
    if (attached) L.push(`    if (${P}_Anchor(k, x, y, z))`, '    {', `        x += ${P}_Mids[k][0], y += ${P}_Mids[k][1], z += ${P}_Mids[k][2];`, '        return 1;', '    }');
    L.push(`    x = ${P}_Mids[k][0], y = ${P}_Mids[k][1], z = ${P}_Mids[k][2];`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  if (anyAct('camera')) {
    // (run: another camera shown meanwhile is not cut)
    L.push(`forward ${P}_CamEnd(playerid, seq, run);`);
    L.push(`public ${P}_CamEnd(playerid, seq, run)`);
    L.push('{');
    L.push(`    if (IsPlayerConnected(playerid) && seq == ${P}_Seq[playerid] && run == ${P}_CamRun[playerid]) SetCameraBehindPlayer(playerid);`);
    L.push('    return 1;');
    L.push('}');
    L.push('');
  }
  return L;
}

export { ACT_OF, makeArea, makeBound, makeTrigger, makeAction, quarterOf, localCorners, areaMiddle };

// ------------------------------------------------------------------------------------------------ import
// Where the functions of the areas exported by the editor are (<prefix>_Do, _Run...): the import skips them (their calls are not items)
export function areaSpans(masked) {
  const prefixes = [...new Set([...masked.matchAll(/\b(Area_\w+?)_(?:Shape\s*\[\s*\d+\s*\]\s*\[\s*10|Bound\s*\[\s*\d+\s*\]\s*\[\s*[45]|Act\s*\[\s*\d+\s*\]\s*\[\s*8)\s*\]/g)].map(m => m[1] + '_'))];
  // the sequences (editor/seqPawn.js): Seq_<id>_...
  for (const m of masked.matchAll(/\b(Seq_\w+?)_Seq\s*\[\s*\d+\s*\]\s*\[\s*6\s*\]/g)) if (!prefixes.includes(m[1] + '_')) prefixes.push(m[1] + '_');
  if (!prefixes.length) return [];
  const spans = [];
  for (const m of masked.matchAll(/^[ \t]*(?:stock|static|public)\s+(?:[A-Za-z_]\w*:)?(\w+)\s*\([^)]*\)\s*\{/gm)) {
    if (!prefixes.some(p => m[1].startsWith(p))) continue;
    let i = m.index + m[0].length, depth = 1, str = false;
    for (; i < masked.length && depth > 0; i++) {
      const ch = masked[i];
      if (str) { if (ch === '\\') i++; else if (ch === '"') str = false; continue; }
      if (ch === '"') str = true; else if (ch === '{') depth++; else if (ch === '}') depth--;
    }
    spans.push([m.index, i]);
  }
  return spans;
}

// The areas and world bounds of a Pawn: the tables the editor exports (everything comes back: shapes, triggers, actions, bounds) and the
// Streamer calls written by hand (CreateDynamicCircle... and their Ex, AttachDynamicAreaTo*, ToggleDynAreaSpectateMode, SetPlayerWorldBounds
// with numbers). items: the items read from the same code ({ kind: [...] }), whose _areaArg (the .areaid / .areas of their call) turns into
// their areas. vars: the variables of the items (Area_X_Ref[k], vehicles...). splitArgs / num: the readers of pwn.js
export function importAreas(masked, { vars, items, splitArgs, num }) {
  const areas = [], bounds = [], cams = [], byVar = new Map(), sets = new Map();
  // (the sequences of objectives are read with the areas of their part: importSequences)
  const uidOf = (o) => { if (!o) return ''; if (!o.uid) o.uid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); return o.uid; };
  const key = (s) => String(s || '').replace(/\s+/g, '');
  const flat = (name, tag = '') => {
    const m = new RegExp(`\\b${tag}${name}\\s*\\[[^\\]]*\\]\\s*=\\s*\\{([^{}]*)\\}`).exec(masked);
    return m ? splitArgs(m[1]).map(Number) : [];
  };
  const rows = (name, cols) => {
    const m = new RegExp(`\\b${name}\\s*\\[[^\\]]*\\]\\s*\\[\\s*${cols}\\s*\\]\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*;`).exec(masked);
    return m ? [...m[1].matchAll(/\{([^{}]*)\}/g)].map(r => splitArgs(r[1])) : [];
  };
  const strings = (name) => {
    const m = new RegExp(`\\b${name}\\s*\\[[^\\]]*\\]\\s*\\[\\s*\\]\\s*=\\s*\\{((?:"(?:[^"\\\\]|\\\\.)*"|[^"}])*)\\}\\s*;`).exec(masked);        // (a text may have "};" inside)
    return m ? [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(x => x[1].replace(/\\(.)/g, '$1')) : [];
  };
  const prefixes = new Set([...masked.matchAll(/\b(Area_\w+?)_(?:Shape\s*\[\s*\d+\s*\]\s*\[\s*10|Bound\s*\[\s*\d+\s*\]\s*\[\s*[45]|Act\s*\[\s*\d+\s*\]\s*\[\s*8)\s*\]\s*=/g)].map(m => m[1]));
  const sequences = [];
  for (const P of prefixes) {
    const colors = flat(`${P}_Color`), names = strings(`${P}_Name`), shapes = rows(`Float:${P}_Shape`, 10), pts = flat(`${P}_Pts`, 'Float:'), ptsAt = rows(`${P}_PtsAt`, 2).map(r => r.map(Number));
    const who = flat(`${P}_Who`), whoAt = rows(`${P}_WhoAt`, 4).map(r => r.map(Number)), att = rows(`Float:${P}_Attach`, 5).map(r => r.map(Number));
    const refs = [];
    for (let k = 0; vars.has(`${P}_Ref[${k}]`); k++) refs.push(vars.get(`${P}_Ref[${k}]`));
    const shapeOf = ['circle', 'cylinder', 'sphere', 'rectangle', 'polygon'];
    const mine = shapes.map((r, k) => {
      const v = r.map(Number), code = v[0], wa = whoAt[k] || [0, 0, 0, 0];
      let shape = shapeOf[code] || 'circle';
      if (code === 3 && v[6] > 0) shape = 'cuboid';
      const d = { name: names[k] || `${t('Área')} ${k + 1}`, ...(Number.isFinite(colors[k]) ? { color: colors[k] } : {}), shape, x: v[1], y: v[2], z: v[3], rz: v[7], priority: v[8], spectate: v[9] !== 0, h: v[6] || 10, limited: code === 4 && v[6] > 0 };
      if (code <= 2) d.r = v[4];
      if (code === 3) { d.sx = v[4] * 2; d.sy = v[5] * 2; }
      if (code === 4) { const [s, n] = ptsAt[k] || [0, 0]; d.points = []; for (let i = 0; i < n; i += 2) d.points.push([pts[s + i], pts[s + i + 1]]); }
      d.worlds = who.slice(wa[0], wa[0] + wa[1]); d.interiors = who.slice(wa[0] + wa[1], wa[0] + wa[1] + wa[2]); d.players = who.slice(wa[0] + wa[1] + wa[2], wa[0] + wa[1] + wa[2] + wa[3]);
      const at = att[k];
      if (at && at[0] >= 0 && refs[at[0]]) {
        const it = refs[at[0]], rz = (it.rz || 0) * Math.PI / 180;
        d.attach = { to: uidOf(it), ox: at[2], oy: at[3], oz: at[4] };
        // its place on the map: where it is now, by the item it follows
        d.x = it.x + at[2] * Math.cos(rz) - at[3] * Math.sin(rz); d.y = it.y + at[2] * Math.sin(rz) + at[3] * Math.cos(rz); d.z = (it.z || 0) + at[4];
      }
      d.triggers = [];
      return makeArea(d);
    });
    mine.forEach((a, k) => { byVar.set(`${P}_Id[${k}]`, a); areas.push(a); });
    // the lists of several areas the items are shown in
    for (const m of masked.matchAll(new RegExp(`\\b(${P}_Set\\d+)\\s*\\[\\s*(\\d+)\\s*\\]\\s*=\\s*${P}_Id\\s*\\[\\s*(\\d+)\\s*\\]`, 'g'))) {
      if (!sets.has(m[1])) sets.set(m[1], []);
      sets.get(m[1])[+m[2]] = mine[+m[3]];
    }
    // the bounds (their order is the one the actions use)
    const boundNames = strings(`${P}_BndName`);
    // (up to the first builds of 4.7.0 a fifth number said which one is applied at the spawn)
    const born = +(new RegExp(`#define\\s+${P}_BndSpawn\\s+(\\d+)`).exec(masked)?.[1] ?? -1);
    const myBounds = rows(`Float:${P}_Bound`, '[45]').map((r, i) => {
      const [maxx, minx, maxy, miny, spawn = i === born ? 1 : 0] = r.map(Number);
      return makeBound({ name: boundNames[i] || `${t('Limite')} ${i + 1}`, x: (maxx + minx) / 2, y: (maxy + miny) / 2, z: 0, sx: maxx - minx, sy: maxy - miny, onSpawn: spawn !== 0 });
    });
    bounds.push(...myBounds);
    // the triggers and their actions
    const trig = rows(`${P}_Trig`, 17).map(r => r.map(Number)), list = flat(`${P}_List`), act = rows(`${P}_Act`, 8).map(r => r.map(Number));
    const actF = rows(`Float:${P}_ActF`, 12).map(r => r.map(Number)), actS = strings(`${P}_ActS`), actRef = flat(`${P}_ActRef`);
    const gateRefs = [], routeRefs = [];
    for (let k = 0; vars.has(`Gate_${P.slice(5)}_Obj[${k}]`); k++) gateRefs.push(vars.get(`Gate_${P.slice(5)}_Obj[${k}]`));
    for (let k = 0; vars.has(`Route_${P.slice(5)}_Obj[${k}]`); k++) routeRefs.push(vars.get(`Route_${P.slice(5)}_Obj[${k}]`));
    for (const t of trig) {
      const a = mine[t[0]];
      if (!a) continue;
      const actions = [];
      for (let j = 0; j < t[12]; j++) {
        const r = act[t[11] + j], f = actF[t[11] + j] || [], s = actS[t[11] + j] || '';
        if (!r) continue;
        const ac = actionFromRow(r, f, s, { refs, gateRefs, routeRefs, actRef, bounds: myBounds, uidOf });
        if (ac) actions.push(ac);
      }
      a.triggers.push(makeTrigger({
        when: AREA_WHEN[t[1]], seconds: t[2] / 1000, key: keyName(t[3]) || 'KEY_YES', on: ['any', 'foot', 'vehicle'][t[4]], seat: ['any', 'driver', 'passenger'][t[5]],
        hourFrom: t[6], hourTo: t[7], minSpeed: t[8], once: !!t[9], cooldown: t[10] / 1000, models: list.slice(t[13], t[13] + t[14]), skins: list.slice(t[15], t[15] + t[16]), actions,
      }));
    }
    // the sequences of the part: their actions are rows of the same tables
    // (the cameras the actions name: their place says which one of the code it is, see linkCameras)
    act.forEach((r, j) => { const f = actF[j] || []; if (ACT_OF[r[0]] === 'camera' && actS[j]) cams.push({ id: actS[j], path: r[3] > 0, pos: { x: f[0], y: f[1], z: f[2] }, look: { x: f[3], y: f[4], z: f[5] }, pos2: { x: f[6], y: f[7], z: f[8] }, look2: { x: f[9], y: f[10], z: f[11] }, time: r[3] }); });
    const rowAct = (j) => (act[j] ? actionFromRow(act[j], actF[j] || [], actS[j] || '', { refs, gateRefs, routeRefs, actRef, bounds: myBounds, uidOf }) : null);
    sequences.push(...importSequences(P, { rows, strings, flat, act: rowAct, areas: mine, refs, uidOf }));
  }
  // ----- written by hand: the Streamer's calls
  const owned = (v) => /^Area_\w+_Id\[\d+\]$/.test(v);
  const CALL = /(?:([A-Za-z_@][\w@]*(?:\s*\[[^\]=;]*\])?)\s*=\s*)?\bCreateDynamic(Circle|Cylinder|Sphere|Rectangle|Cuboid|Polygon)(Ex)?\s*\(/g;
  for (const m of masked.matchAll(CALL)) {
    const v = m[1] ? key(m[1]) : '';
    if (v && owned(v) && byVar.has(v)) continue;
    let i = m.index + m[0].length, depth = 1, str = false;
    for (; i < masked.length && depth > 0; i++) { const ch = masked[i]; if (str) { if (ch === '\\') i++; else if (ch === '"') str = false; continue; } if (ch === '"') str = true; else if (ch === '(') depth++; else if (ch === ')') depth--; }
    if (/^\s*\{/.test(masked.slice(i, i + 20))) continue;                         // a function of the same name being defined
    const all = splitArgs(masked.slice(m.index + m[0].length, i - 1)), pos = [], named = {};
    for (const x of all) { const nm = /^\.(\w+)\s*=\s*([\s\S]*)$/.exec(x); if (nm) named[nm[1].toLowerCase()] = nm[2]; else pos.push(x); }
    const n = (k, d = 0) => (pos[k] !== undefined ? num(pos[k], d) : d);
    const list = (s) => (s ? String(s).replace(/[{}]/g, '').split(',').map(x => parseInt(x, 10)).filter(Number.isFinite).filter(x => x !== -1) : []);
    const ex = !!m[3], d = { name: v ? v.replace(/^.*?(\w+)(\[\d+\])?$/, '$1') : `${t('Área')} ${areas.length + 1}`, z: 0 };
    let rest;
    const kind = m[2];
    if (kind === 'Circle') { Object.assign(d, { shape: 'circle', x: n(0), y: n(1), r: n(2, 1) }); rest = 3; }
    else if (kind === 'Cylinder') { Object.assign(d, { shape: 'cylinder', x: n(0), y: n(1), z: n(2), h: n(3) - n(2), r: n(4, 1) }); rest = 5; }
    else if (kind === 'Sphere') { Object.assign(d, { shape: 'sphere', x: n(0), y: n(1), z: n(2), r: n(3, 1) }); rest = 4; }
    else if (kind === 'Rectangle') { Object.assign(d, { shape: 'rectangle', x: (n(0) + n(2)) / 2, y: (n(1) + n(3)) / 2, sx: Math.abs(n(2) - n(0)), sy: Math.abs(n(3) - n(1)) }); rest = 4; }
    else if (kind === 'Cuboid') { Object.assign(d, { shape: 'cuboid', x: (n(0) + n(3)) / 2, y: (n(1) + n(4)) / 2, z: Math.min(n(2), n(5)), sx: Math.abs(n(3) - n(0)), sy: Math.abs(n(4) - n(1)), h: Math.abs(n(5) - n(2)) }); rest = 6; }
    else {
      // the points: a list of the code, a literal list, or a piece of a list (name[start])
      const src = String(pos[0] || named.points || '');
      let vals = [];
      if (src.startsWith('{')) vals = splitArgs(src.slice(1, -1)).map(x => num(x));
      else {
        const nm = /^(\w+)(?:\s*\[\s*(\d+)\s*\])?$/.exec(src);
        const tm = nm && new RegExp(`\\b${nm[1]}\\s*\\[[^\\]]*\\]\\s*=\\s*\\{([^{}]*)\\}`).exec(masked);
        if (tm) vals = splitArgs(tm[1]).map(x => num(x)).slice(+(nm[2] || 0));
      }
      const maxp = named.maxpoints !== undefined ? num(named.maxpoints) : (pos[3] !== undefined ? num(pos[3]) : vals.length);
      vals = vals.slice(0, maxp);
      const abs = [];
      for (let k = 0; k + 1 < vals.length; k += 2) abs.push([vals[k], vals[k + 1]]);
      if (abs.length < 3) continue;
      const cx = abs.reduce((s, p) => s + p[0], 0) / abs.length, cy = abs.reduce((s, p) => s + p[1], 0) / abs.length;
      const minz = named.minz !== undefined ? named.minz : pos[1], maxz = named.maxz !== undefined ? named.maxz : pos[2];
      const limited = minz !== undefined && maxz !== undefined && !/INFINITY/.test(minz + maxz);
      Object.assign(d, { shape: 'polygon', x: cx, y: cy, points: abs.map(([x, y]) => [x - cx, y - cy]), limited, z: limited ? num(minz) : 0, h: limited ? num(maxz) - num(minz) : 10 });
      rest = 4;
    }
    if (ex) {
      d.worlds = list(named.worlds ?? pos[rest]); d.interiors = list(named.interiors ?? pos[rest + 1]); d.players = list(named.players ?? pos[rest + 2]);
      d.priority = named.priority !== undefined ? num(named.priority) : (pos[rest + 3] !== undefined ? num(pos[rest + 3]) : 0);
    } else {
      d.worlds = list(named.worldid ?? pos[rest]); d.interiors = list(named.interiorid ?? pos[rest + 1]); d.players = list(named.playerid ?? pos[rest + 2]);
      d.priority = named.priority !== undefined ? num(named.priority) : (pos[rest + 3] !== undefined ? num(pos[rest + 3]) : 0);
    }
    const a = makeArea(d);
    areas.push(a);
    if (v) byVar.set(v, a);
  }
  // attached, spectators
  for (const m of masked.matchAll(/\bAttachDynamicAreaTo(Object|Vehicle)\s*\(([^;]*)\)\s*;/g)) {
    const args = splitArgs(m[2]), a = byVar.get(key(args[0]).replace(/^STREAMER_TAG_AREA:/, ''));
    if (!a || owned(key(args[0]))) continue;
    const it = vars.get(key(args[1]).replace(/^STREAMER_TAG_OBJECT:/, ''));
    if (!it) continue;
    const off = m[1] === 'Vehicle' ? args.slice(2, 5) : args.slice(4, 7);
    a.attach = { to: uidOf(it), ox: num(off[0] ?? 0), oy: num(off[1] ?? 0), oz: num(off[2] ?? 0) };
    a.x = it.x + a.attach.ox; a.y = it.y + a.attach.oy; a.z = (it.z || 0) + a.attach.oz;
  }
  for (const m of masked.matchAll(/\bToggleDynAreaSpectateMode\s*\(([^;]*)\)\s*;/g)) {
    const args = splitArgs(m[1]), a = byVar.get(key(args[0]));
    if (a && !owned(key(args[0]))) a.spectate = !/^(0|false)$/.test(String(args[1]).trim());
  }
  // world bounds with numbers, written by hand
  if (!bounds.length) {
    for (const m of masked.matchAll(/\bSetPlayerWorldBounds\s*\(([^;]*)\)\s*;/g)) {
      const v = splitArgs(m[1]).slice(1).map(x => num(x, NaN));
      if (v.length < 4 || v.some(x => !Number.isFinite(x)) || (v[0] >= 19999 && v[1] <= -19999)) continue;
      const [maxx, minx, maxy, miny] = v;
      if (bounds.some(b => b.x === (maxx + minx) / 2 && b.y === (maxy + miny) / 2 && b.sx === maxx - minx)) continue;
      bounds.push(makeBound({ name: `${t('Limite')} ${bounds.length + 1}`, x: (maxx + minx) / 2, y: (maxy + miny) / 2, sx: maxx - minx, sy: maxy - miny }));
    }
  }
  // the items shown only inside areas
  for (const list of Object.values(items)) for (const it of list || []) {
    const arg = it._areaArg;
    delete it._areaArg;
    if (!arg) continue;
    const k = key(arg);
    const found = byVar.get(k) ? [byVar.get(k)] : (sets.get(k) || []).filter(Boolean);
    if (found.length) it.areas = found.map(a => a.uid);
  }
  return { areas, bounds, sequences, cams };
}
// The cameras read from the code get the ids the actions and the steps know them by (cams: see importAreas); one the code did not bring is made again
export function linkCameras(cams, { shots, paths }) {
  const near = (a, b) => ['x', 'y', 'z'].every(k => Math.abs((+a?.[k] || 0) - (+b?.[k] || 0)) < 0.02);
  for (const c of cams) {
    const list = c.path ? paths : shots, first = (o) => (c.path ? o.keys?.[0] : o);
    if (list.some(o => o.id === c.id)) continue;
    const one = list.find(o => !cams.some(x => x !== c && x.id === o.id) && near(first(o)?.pos, c.pos) && near(first(o)?.look, c.look));
    if (one) one.id = c.id;
    else if (c.path) paths.push({ id: c.id, end: 'behind', keys: [{ pos: c.pos, look: c.look, time: 0, hold: 0, cut: 'cut' }, { pos: c.pos2, look: c.look2, time: c.time, hold: 0, cut: 'move' }] });
    else shots.push({ id: c.id, pos: c.pos, look: c.look, cut: 'cut' });
  }
}

// One row of the actions' tables back to an action (see actionRow)
function actionFromRow(r, f, s, { refs, gateRefs, routeRefs = [], actRef, bounds, uidOf }) {
  const type = ACT_OF[r[0]];
  if (!type) return null;
  const d = { type, wait: r[1] };
  const unq = (x) => String(x || '');
  switch (type) {
    case 'message': Object.assign(d, { time: r[2], gtStyle: r[3], text: unq(s) }); break;
    case 'chat': Object.assign(d, { color: r[2] >>> 0, text: unq(s) }); break;
    case 'health': d.heal = r[2]; break;
    case 'armour': case 'money': d.amount = r[2]; break;
    case 'weapon': Object.assign(d, { weapon: r[2], ammo: r[3] }); break;
    case 'wanted': Object.assign(d, { wantedOp: ['set', 'add', 'sub', 'max'][r[2]], stars: r[3] }); break;
    case 'teleport': Object.assign(d, { x: f[0], y: f[1], z: f[2], rot: f[3], interior: r[2], world: r[3] }); break;
    case 'vehicle': Object.assign(d, { x: f[0], y: f[1], z: f[2], rot: f[3], model: r[2] }); break;
    case 'speed': Object.assign(d, { speed: r[2], untilLeave: !!r[3] }); break;
    case 'skin': d.skin = r[2]; break;
    case 'weather': d.weather = r[2]; break;
    case 'time': Object.assign(d, { hour: r[2], minute: r[3] }); break;
    case 'explosion': d.explosion = r[2]; break;
    case 'sound': d.sound = r[2]; break;
    case 'audio': Object.assign(d, { url: unq(s), dist: f[0] }); break;
    case 'gate': d.gateOp = ['open', 'close', 'toggle'][r[2]]; d.target = uidOf(r[3] === 0 ? gateRefs[r[7]] : refs[r[7]]); break;
    case 'camera': Object.assign(d, { x: f[0], y: f[1], z: f[2], lx: f[3], ly: f[4], lz: f[5], time: r[2], untilLeave: r[4] === 1, cam: unq(s) }); break;
    case 'proof': Object.assign(d, { on: !!r[2], untilLeave: !!r[3] }); break;
    case 'items': Object.assign(d, { on: !!r[2], items: actRef.slice(r[3], r[3] + r[4]).map(k => uidOf(refs[k])).filter(Boolean) }); break;
    case 'boundsSet': Object.assign(d, { bound: bounds[r[2]]?.uid || '', untilLeave: !!r[3] }); break;
    case 'route': Object.assign(d, { routeOp: ROUTE_OPS[r[2]] || 'start', stop: r[3], target: uidOf(routeRefs[r[7]]) }); break;
    default: break;
  }
  return makeAction(d);
}

// ------------------------------------------------------------------------------------------------ the test server
// The objects of the test server that move by stages, in the order of their lines in map.txt (ui/dialogs.js)
export function testRoutes(project) {
  // (an object of the old two-point movement too, when an action opens or closes it)
  const asked = new Set([...(project.areas || []), ...(project.sequences || [])].flatMap(itemActions).filter(a => a.type === 'gate').map(a => a.target));
  return (project.objects || []).filter(o => !o.gate && !o.attach && (isRoute(o) || (isOldMove(o) && asked.has(o.uid))));
}
// The areas and world bounds of the open project in the script the test server loads beside its gamemode (gameScripts.js testScript): the
// script checks the shapes itself (the test server may not have the Streamer); the gamemode makes the items, so what an area
// shows or hides stays out, and the place of what it follows is asked to the gamemode (a step of a sequence takes any vehicle of its
// vehicle's model, and its pickup by the place). /limite [number] applies a world bound (without one: takes them away); /help lists it and the commands of the sequences
export function areaTestPart(project) {
  if (project.mode === 'sp') return null;
  const ff = (v) => { const n = Math.round((+v || 0) * 10000) / 10000; return Number.isInteger(n) ? n + '.0' : String(n); };
  // the objects that move by stages are the gamemode's (map.txt R lines, in this order): an action asks it to move them
  const routes = testRoutes(project), routeIdx = new Map(routes.map((o, k) => [o.uid, k]));
  // the gates are the gamemode's too: an action asks it by the gate's object, its place in map.txt (the open project's objects come first, in order)
  const gateIdx = new Map(), objs = project.objects || [];
  objs.forEach((o, k) => { if (isGate(o)) gateIdx.set(o.uid, k); });
  // the gamemode shows again its race checkpoint that a sequence took (the script has no Streamer: the sequences use the race checkpoint)
  const part = areaPart(project, { id: 'Test', dynamic: false, f: ff, refs: [], refKind: (u) => project.kindOf(u), follow: (u) => (project.kindOf(u) === 'vehicles' ? project.vehicles.findIndex(v => v.uid === u) : objs.findIndex(o => o.uid === u)),
    routeOf: (u) => (routeIdx.has(u) ? routeIdx.get(u) : -1), routeCall: (r, op, stop) => `CallRemoteFunction("SAMSP_RouteOp", "iii", ${r}, ${op}, ${stop});`,
    gateOf: (u) => (gateIdx.has(u) ? gateIdx.get(u) : -1), gateCall: (r, op) => `CallRemoteFunction("SAMSP_GateOp", "ii", ${r}, ${op});`,
    cpBack: (race) => `CallRemoteFunction("SAMSP_CpBack", "ii", playerid, ${race});` });
  if (!part) return null;
  const P = part.prefix, n = (project.bounds || []).length, seqs = project.sequences || [];
  const say = (s) => `"${pawnStr(gameText(s))}"`;
  const help = [];
  if (n) help.push(`    SendClientMessage(playerid, 0xA9C4E4FF, ${say(tr('{0}: aplica um limite do mundo (sem número: tira)', `/limite <0..${n - 1}>`))});`);
  for (const s of seqs) help.push(`    SendClientMessage(playerid, 0xA9C4E4FF, ${say(tr('{0}: começa a sequência "{1}"', '/' + s.cmd, s.name))});`);
  for (const c of new Set(seqs.map(s => s.cancelCmd))) help.push(`    SendClientMessage(playerid, 0xA9C4E4FF, ${say(tr('{0}: cancela a sequência de agora', '/' + c))});`);
  const own = part.hooks.OnPlayerCommandText || [];
  part.hooks.OnPlayerCommandText = help.length ? ['if (!strcmp(cmdtext, "/help", true) || !strcmp(cmdtext, "/ajuda", true) || !strcmp(cmdtext, "/comandos", true))', '{', ...help, '}', ...own] : own;
  if (n) {
    part.hooks.OnPlayerCommandText.push(
      'if (!strcmp(cmdtext, "/limite", true, 7) && (cmdtext[7] == 0 || cmdtext[7] == 32))', '{',
      `    if (cmdtext[7] == 0 || cmdtext[8] == 0) { ${P}_NoBounds(playerid); SendClientMessage(playerid, 0x8CE08CFF, ${say(tr('Limites do mundo tirados.'))}); return 1; }`,
      '    new b = strval(cmdtext[8]);',
      `    if (b < 0 || b >= ${n}) return SendClientMessage(playerid, 0xE08C8CFF, ${say(tr('Não existe esse limite do mundo.'))}), 1;`,
      `    ${P}_Bounds(playerid, b);`,
      `    SendClientMessage(playerid, 0x8CE08CFF, ${say(tr('Limite do mundo aplicado.'))});`,
      '    return 1;', '}',
    );
    part.cmds = ['/limite', ...part.cmds];
  }
  return part;
}
