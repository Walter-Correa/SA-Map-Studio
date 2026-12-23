// SPDX-License-Identifier: MPL-2.0
// "Lines only" of the Multiplayer export (pwn.js, layout 'lines'): what has a system of its own in the other layouts (areas, world bounds, gates,
// moves by stages, entrances, sequences, cameras and open.mp NPCs) as the plain calls of the server with their numbers, without any function.
// Each part here gives { vars, lines }: vars are the variables its lines keep ids in. What only code can do (a speed limit, being
// invulnerable, the behaviour of a NPC) is a comment with its settings. The import reads the calls back (importPlainMoves for the gates and the stages).
import { tr, pawnStr, gameText, gtText, fl } from './pawnText.js';
import { plainLetters } from '../formats/cleo.js';
import { streamerShape, areaMiddle } from './areas.js';
import { doorReady, doorLanding, doorCpSize, doorHeight, DOOR_CP_Z, DOOR_PICKUP_Z, DOOR_LABEL_Z } from './project.js';
import { gateOpenRot, gateDistance, normalizeGate } from './gates.js';
import { routeTrack, routeStops, turnLift, normalizeRoute } from './moveRoute.js';
import { STEP_NAMES, stepPlace, usesPoint, stepLimit } from './sequences.js';

const NONE = { vars: [], lines: [] };
const note = (s) => '// ' + String(s).replace(/[\r\n]+/g, ' ').trim();
const WHEN = { enter: 'Ao entrar', leave: 'Ao sair', stay: 'Ao ficar dentro um tempo', key: 'Ao apertar uma tecla dentro', while: 'Enquanto estiver dentro (repete)' };
const REPEAT = { cycle: 'Em ciclo', pingpong: 'Vai e volta', once: 'Uma vez a cada chamada' };

// The names of the ready-made systems in the lines of the items (Gate_X_Obj[0] = ...) turned into short ones
export const shortNames = (id) => {
  const rx = [['Gate', '_Obj', 'gate'], ['Route', '_Obj', 'moving'], ['Area', '_Ref', 'areaitem'], ['Area', '_Id', 'areaid'], ['Area', '_Set', 'areaset'], ['Npc', '_Veh', 'npcveh'], ['Npc', '_Obj', 'npcobj']]
    .map(([a, b, to]) => [`${a}_${id}${b}`, to]);
  return (line) => rx.reduce((s, [from, to]) => (s.includes(from) ? s.split(from).join(to) : s), line);
};

// ------------------------------------------------------------------------------------------------ areas and world bounds
// refIdx: the items the areas follow (areaitem[k]); refKind, refDyn: their kind, true for the Streamer's; sets: the lists of several areas an
// item is shown in (areaPawn.js itemAreaArg); createCall: the Streamer's call of an area (areaPawn.js)
export function areaLines(project, { dynamic, center, f, refIdx, refKind, refDyn, sets, createCall }) {
  const areas = project.areas || [];
  if (!areas.length) return { ...NONE, after: [] };
  const fx = (v) => f(v, 4), vars = [], lines = [], after = [];
  if (!dynamic) {
    // the server itself has no areas: the numbers of each one, to compare with the position of the player
    lines.push(note(tr('O servidor não tem função de área sem o Streamer: aqui vão os números de cada uma, para comparar com a posição do jogador.')));
    areas.forEach((a, k) => {
      const s = streamerShape(a, a, center);
      const [what, v] = s.type === 'circle' ? [tr('círculo: X, Y, raio'), [s.x, s.y, s.r]]
        : s.type === 'cylinder' ? [tr('cilindro: X, Y, Z mínimo, Z máximo, raio'), [s.x, s.y, s.minz, s.maxz, s.r]]
          : s.type === 'sphere' ? [tr('esfera: X, Y, Z, raio'), [s.x, s.y, s.z, s.r]]
            : s.type === 'rectangle' ? [tr('retângulo: X mínimo, Y mínimo, X máximo, Y máximo'), [s.minx, s.miny, s.maxx, s.maxy]]
              : s.type === 'cuboid' ? [tr('cuboide: X, Y e Z mínimos, X, Y e Z máximos'), [s.minx, s.miny, s.minz, s.maxx, s.maxy, s.maxz]]
                : [s.z ? tr('polígono: X e Y de cada canto (Z de {0} a {1})', fx(s.z[0]), fx(s.z[1])) : tr('polígono: X e Y de cada canto'), s.points.flat()];
      // (a polygon of many corners: some corners a line, the compiler of SA-MP takes lines of up to 511 letters)
      const per = 24, parts = Math.max(1, Math.ceil(v.length / per));
      for (let n = 0; n < parts; n++) lines.push(`#define AREA_${k}${parts > 1 ? `_${n + 1}` : ''} ${v.slice(n * per, (n + 1) * per).map(fx).join(', ')}${n ? '' : ` // ${pawnStr(a.name, true)} (${what})`}`);
    });
    return { vars, lines, after };
  }
  vars.push(`new STREAMER_TAG_AREA:areaid[${areas.length}];`);
  areas.forEach((a, k) => {
    const held = a.attach && refIdx.has(a.attach.to), extra = [];
    const s = streamerShape(a, held ? { x: 0, y: 0, z: 0 } : a, held ? { x: 0, y: 0, z: 0 } : center);
    const call = createCall(a, s, { P: 'area', k, fx, extra });
    // (the corners of a polygon: in the function or outside, so not a stock)
    for (const l of extra) lines.push(l.replace(/^stock const /, 'new const '));
    lines.push(`areaid[${k}] = ${call}; // ${pawnStr(a.name, true)}`);
    if (!a.spectate) lines.push(`ToggleDynAreaSpectateMode(areaid[${k}], 0);`);
    if (!held) return;
    const r = `areaitem[${refIdx.get(a.attach.to)}]`, off = `${fx(a.attach.ox)}, ${fx(a.attach.oy)}, ${fx(a.attach.oz)}`;
    after.push(refKind(a.attach.to) === 'vehicles' ? `AttachDynamicAreaToVehicle(areaid[${k}], ${r}, ${off});`
      : `AttachDynamicAreaToObject(areaid[${k}], STREAMER_TAG_OBJECT:${r}, ${refDyn(a.attach.to) ? 'STREAMER_OBJECT_TYPE_DYNAMIC' : 'STREAMER_OBJECT_TYPE_GLOBAL'}, INVALID_PLAYER_ID, ${off});`);
  });
  for (const [, s] of sets) {
    vars.push(`new STREAMER_TAG_AREA:areaset${s.k}[${s.idx.length}];`);
    s.idx.forEach((k, j) => lines.push(`areaset${s.k}[${j}] = areaid[${k}];`));
  }
  return { vars, lines, after };
}

export function boundLines(project, { center, f }) {
  return (project.bounds || []).map(b => `SetPlayerWorldBounds(playerid, ${[b.x + b.sx / 2 - center.x, b.x - b.sx / 2 - center.x, b.y + b.sy / 2 - center.y, b.y - b.sy / 2 - center.y].map(v => f(v, 4)).join(', ')});`
    + ` // ${pawnStr(b.name, true)}${b.onSpawn ? ` (${tr('ao nascer')})` : ''}`);
}

// The triggers of the areas: a title for each one with its conditions, then the calls of its actions
export function triggerLines(project, ctx) {
  const out = [];
  for (const a of project.areas || []) for (const tg of a.triggers) {
    const when = [tg.when === 'key' ? `${tr(WHEN.key)} (${tg.key})` : tg.when === 'stay' || tg.when === 'while' ? `${tr(WHEN[tg.when])} (${tg.seconds} s)` : tr(WHEN[tg.when] || WHEN.enter)];
    if (tg.on === 'foot') when.push(tr('só a pé')); else if (tg.on === 'vehicle') when.push(tr('só num veículo'));
    if (tg.minSpeed) when.push(`> ${tg.minSpeed} km/h`);
    if (tg.once) when.push(tr('uma vez só'));
    if (tg.cooldown) when.push(tr('espera de {0} s', tg.cooldown));
    const lines = tg.actions.flatMap(ac => actionLines(ac, project, { ...ctx, area: a }));
    if (!lines.length) continue;
    if (out.length) out.push('');
    out.push(note(`${a.name}: ${when.join(', ')}`), ...lines);
  }
  return out;
}

// One action as the call that does it; what no single call does: a comment with its settings
export function actionLines(ac, project, { center, f, omp, area = null, gateOf, routeOf, moveFn, isDyn, objVar }) {
  const n4 = (v) => f(v, 4), X = (v) => n4(v - center.x), Y = (v) => n4(v - center.y), Z = (v) => n4(v - center.z);
  const car = 'GetPlayerVehicleID(playerid)';
  const mid = area ? areaMiddle(area) : null, at = mid ? `${X(mid.x)}, ${Y(mid.y)}, ${Z(mid.z)}` : '0.0, 0.0, 0.0';
  const one = () => {
    switch (ac.type) {
      case 'message': return [`GameTextForPlayer(playerid, "${pawnStr(gtText(plainLetters(ac.text)), true)}", ${ac.time}, ${ac.gtStyle});`];
      case 'chat': return [`SendClientMessage(playerid, 0x${(ac.color >>> 0).toString(16).toUpperCase().padStart(8, '0')}, "${pawnStr(gameText(ac.text) ?? plainLetters(ac.text), true)}");`];
      case 'health': return [`SetPlayerHealth(playerid, 100.0);${ac.heal ? ' ' + note(tr('ou a vida de agora mais {0}', ac.heal)) : ''}`];
      case 'armour': return [`SetPlayerArmour(playerid, ${fl(Math.min(100, ac.amount))});`];
      case 'money': return [`GivePlayerMoney(playerid, ${ac.amount});`];
      case 'weapon': return [`GivePlayerWeapon(playerid, ${omp ? 'WEAPON:' : ''}${ac.weapon}, ${ac.ammo});`];
      case 'disarm': return [`SetPlayerArmedWeapon(playerid, ${omp ? 'WEAPON_FIST' : 0});`];
      case 'skills': return Array.from({ length: 11 }, (_, i) => `SetPlayerSkillLevel(playerid, ${omp ? 'WEAPONSKILL:' : ''}${i}, 999);`);
      case 'wanted': return [`SetPlayerWantedLevel(playerid, ${{ set: ac.stars, add: `GetPlayerWantedLevel(playerid) + ${ac.stars}`, sub: `GetPlayerWantedLevel(playerid) - ${ac.stars}`, max: ac.stars }[ac.wantedOp] ?? ac.stars});${ac.wantedOp === 'max' ? ' ' + note(tr('só se tiver mais')) : ''}`];
      case 'teleport': return [`SetPlayerInterior(playerid, ${ac.interior});`, `SetPlayerVirtualWorld(playerid, ${ac.world});`, `SetPlayerPos(playerid, ${X(ac.x)}, ${Y(ac.y)}, ${Z(ac.z)});`, `SetPlayerFacingAngle(playerid, ${n4(ac.rot)});`];
      case 'vehicle': return [`PutPlayerInVehicle(playerid, CreateVehicle(${ac.model}, ${ac.x || ac.y ? `${X(ac.x)}, ${Y(ac.y)}, ${Z(ac.z)}` : at}, ${n4(ac.rot)}, -1, -1, -1), 0);`];
      case 'repair': return [`RepairVehicle(${car});`];
      case 'nitro': return [`AddVehicleComponent(${car}, 1010);`];
      case 'flip': return [`SetVehicleZAngle(${car}, 0.0); ${note(tr('Desvirar o veículo'))}`];
      case 'jetpack': return ['SetPlayerSpecialAction(playerid, SPECIAL_ACTION_USEJETPACK);'];
      case 'skin': return [`SetPlayerSkin(playerid, ${ac.skin});`];
      case 'weather': return [`SetPlayerWeather(playerid, ${ac.weather});`];
      case 'time': return [`SetPlayerTime(playerid, ${ac.hour}, ${ac.minute});`];
      case 'explosion': return [`CreateExplosionForPlayer(playerid, ${at}, ${ac.explosion}, 5.0);`];
      case 'sound': return [`PlayerPlaySound(playerid, ${ac.sound}, 0.0, 0.0, 0.0);`];
      case 'audio': return [ac.dist > 0 && mid ? `PlayAudioStreamForPlayer(playerid, "${pawnStr(ac.url, true)}", ${at}, ${n4(ac.dist)}, true);` : `PlayAudioStreamForPlayer(playerid, "${pawnStr(ac.url, true)}");`];
      case 'audioStop': return ['StopAudioStreamForPlayer(playerid);'];
      case 'camera': {
        const p = project.cameras || {}, shot = (p.shots || []).find(c => c.id === ac.cam), path = (p.paths || []).find(c => c.id === ac.cam);
        if (path?.keys?.length) return [note(tr('Câmera: {0}', path.name || ''))];
        const a = shot ? shot.pos : ac, b = shot ? shot.look : { x: ac.lx, y: ac.ly, z: ac.lz };
        return [`SetPlayerCameraPos(playerid, ${X(a.x)}, ${Y(a.y)}, ${Z(a.z)});`, `SetPlayerCameraLookAt(playerid, ${X(b.x)}, ${Y(b.y)}, ${Z(b.z)});`, `SetCameraBehindPlayer(playerid); ${note(ac.untilLeave && area ? tr('ao sair da área') : tr('depois de {0} ms', ac.time))}`];
      }
      case 'boundsSet': { const b = (project.bounds || []).filter(x => x.uid === ac.bound); return boundLines({ bounds: b }, { center, f }); }
      case 'boundsClear': return [omp ? 'ClearPlayerWorldBounds(playerid);' : 'SetPlayerWorldBounds(playerid, 20000.0, -20000.0, 20000.0, -20000.0);'];
      case 'gate': case 'route': {
        const o = project.find?.(ac.target);
        if (!o) return [];
        const g = gateOf(ac.target), r = routeOf(ac.target);
        if (g >= 0) return ac.gateOp === 'close' ? gateLines([o], { center, f, moveFn: () => moveFn(o), first: g }).slice(1) : gateLines([o], { center, f, moveFn: () => moveFn(o), first: g }).slice(0, 1);
        if (r >= 0) {
          const all = stageLines([o], { center, f, moveFn: () => moveFn(o), first: r }).filter(l => !l.startsWith('//'));
          const stops = routeStops(o, 'mp').length, k = ac.type === 'route' && ac.routeOp === 'goto' ? ac.stop : ac.gateOp === 'close' && ac.type === 'gate' ? 0 : stops - 1;
          return all.filter(l => new RegExp(`// ${tr('parada {0}', k + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(l)).slice(0, 1);
        }
        return [];
      }
      case 'items': return [note(`${ac.on ? tr('Mostrar itens') : tr('Esconder itens')}: ${ac.items.length}`)];
      case 'speed': return [note(ac.speed ? tr('Limitar a velocidade do veículo: {0} km/h', ac.speed) : tr('Tirar o limite de velocidade do veículo'))];
      case 'push': return [note(tr('Empurrar para fora da área'))];
      case 'proof': return [note(ac.on ? tr('Invulnerável') : tr('Volta a tomar dano'))];
      default: return [];
    }
  };
  const lines = one();
  if (ac.wait && lines.length) lines[0] = `${lines[0]}${/;\s*\/\/|^\/\//.test(lines[0]) ? '' : ' //'} ${tr('depois de {0} ms', ac.wait)}`;
  return lines;
}

// ------------------------------------------------------------------------------------------------ what moves
// A gate: the move that opens it and the one that closes it, with its key, its reach and when it closes by itself (importPlainMoves reads them)
export function gateLines(gates, { center, f, moveFn, first = 0 }) {
  return gates.flatMap((o, i) => {
    const g = o.gate, r = gateOpenRot(o), dist = gateDistance(o), k = first + i;
    const lift = dist < 0.001 ? turnLift(g.time, o.z) : 0, speed = f(Math.max(dist, lift) / (g.time / 1000), lift ? 6 : 4), n4 = (v) => f(v, 4);
    const go = (x, y, z, rx, ry, rz) => `${moveFn(o)}(gate[${k}], ${n4(x - center.x)}, ${n4(y - center.y)}, ${n4(z - center.z)}, ${speed}, ${n4(rx)}, ${n4(ry)}, ${n4(rz)});`;
    const name = o.comment ? `${pawnStr(o.comment, true)}: ` : '';
    return [`${go(g.ox, g.oy, g.oz + lift, r.rx, r.ry, r.rz)} // ${name}${tr('abrir')} (${g.trigger === 'horn' ? 'KEY_CROUCH' : g.key}, ${f(g.range, 1)} m, ${g.time} ms)`,
      `${go(o.x, o.y, o.z, o.rx || 0, o.ry || 0, o.rz || 0)} // ${name}${g.closeDelay ? tr('fechar, depois de {0} ms', g.closeDelay) : tr('fechar')}`];
  });
}
// An object that moves by stages: the move to each stop, in order, with how long the way takes and the wait there
export function stageLines(routes, { center, f, moveFn, first = 0 }) {
  const n4 = (v) => f(v, 4), out = [];
  routes.forEach((o, i) => {
    const t = routeTrack(o, 'mp');
    if (routes.length > 1 && i) out.push('');
    out.push(note(`${o.comment ? o.comment + ': ' : ''}${tr(REPEAT[t.repeat] || REPEAT.pingpong)}${t.pts[0]?.wait ? ', ' + tr('espera de {0} ms na parada {1}', t.pts[0].wait, 1) : ''}`));
    let from = t.pts[0];
    for (const p of t.pts.slice(1)) {
      const dist = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z), lift = dist < 0.001 ? turnLift(p.time * 1000, p.z) : 0;
      const what = p.stop >= 0 ? `${tr('parada {0}', p.stop + 1)}: ${Math.round(p.time * 1000)} ms${p.wait ? ', ' + tr('espera de {0} ms', p.wait) : ''}` : `${Math.round(p.time * 1000)} ms`;
      out.push(`${moveFn(o)}(moving[${first + i}], ${n4(p.x - center.x)}, ${n4(p.y - center.y)}, ${n4(p.z + lift - center.z)}, ${f(Math.max(dist, lift, 0.0001) / Math.max(0.001, p.time), lift ? 6 : 4)}, ${n4(p.rx)}, ${n4(p.ry)}, ${n4(p.rz)}); // ${what}`);
      from = p;
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------------ entrances, sequences, cameras, NPCs
// lines: the markers and the 3D texts; go: what takes the player to each side
export function doorLines(project, { dynamic }) {
  const doors = (project.doors || []).filter(doorReady);
  if (!doors.length) return { ...NONE, go: [] };
  const lines = [], go = [];
  let picks = 0;
  for (const d of doors) {
    const m = d.mp || {}, cp = m.marker === 'checkpoint', land = doorLanding(d);
    const sides = [{ at: d.out, inter: m.outInterior | 0, world: m.outWorld | 0, text: m.labelOut, name: tr('fora') }, { at: d.in, inter: d.interior | 0, world: m.inWorld | 0, text: m.labelIn, name: tr('dentro') }];
    sides.forEach((s, i) => {
      const what = `${pawnStr(d.name, true)} (${s.name})`, pos = `${fl(s.at.x)}, ${fl(s.at.y)}`;
      if (cp) {
        if (dynamic) lines.push(`CreateDynamicCP(${pos}, ${fl(s.at.z + DOOR_CP_Z)}, ${fl(doorCpSize(m.cpSize))}, ${s.world}, ${s.inter}); // ${what}`);
        else go.push(`SetPlayerCheckpoint(playerid, ${pos}, ${fl(s.at.z + DOOR_CP_Z)}, ${fl(doorCpSize(m.cpSize))}); // ${what}`);
      } else {
        const z = fl(s.at.z + DOOR_PICKUP_Z + doorHeight(m.pickupZ));
        lines.push(`doorpickup[${picks++}] = ${dynamic ? `CreateDynamicPickup(${m.model | 0}, 1, ${pos}, ${z}, ${s.world}, ${s.inter})` : `CreatePickup(${m.model | 0}, 1, ${pos}, ${z}, ${s.world})`}; // ${what}`);
      }
      const text = gameText(String(s.text || '')) ?? '';
      if (m.label && text.trim()) {
        const z = fl(s.at.z + DOOR_LABEL_Z + doorHeight(m.labelZ)), str = pawnStr(text, true);
        lines.push(dynamic ? `CreateDynamic3DTextLabel("${str}", 0xFFD54FFF, ${pos}, ${z}, 15.0, INVALID_PLAYER_ID, INVALID_VEHICLE_ID, 0, ${s.world}, ${s.inter});` : `Create3DTextLabel("${str}", 0xFFD54FFF, ${pos}, ${z}, 15.0, ${s.world}, 0);`);
      }
      // arriving on this side: a little in front of its marker, out of its reach
      const a = (s.at.rot || 0) * Math.PI / 180, x = s.at.x - land.foot * Math.sin(a), y = s.at.y + land.foot * Math.cos(a);
      if (go.length) go.push('');
      go.push(note(i ? tr('{0}: entrar', d.name) : tr('{0}: sair', d.name)), `SetPlayerInterior(playerid, ${s.inter});`, `SetPlayerVirtualWorld(playerid, ${s.world});`, `SetPlayerPos(playerid, ${fl(x)}, ${fl(y)}, ${fl(s.at.z + 1)});`, `SetPlayerFacingAngle(playerid, ${fl(s.at.rot || 0)});`);
    });
  }
  return { vars: picks ? [`new ${dynamic ? 'STREAMER_TAG_PICKUP:' : ''}doorpickup[${picks}];`] : [], lines, go };
}

export function sequenceLines(project, ctx) {
  const { center, f } = ctx, n4 = (v) => f(v, 4), out = [];
  const act = (list) => list.flatMap(ac => actionLines(ac, project, ctx));
  for (const s of project.sequences || []) {
    if (out.length) out.push('');
    out.push(note(`${s.name} (/${s.cmd}, /${s.cancelCmd})`));
    s.steps.forEach((st, k) => {
      const limit = stepLimit(st);
      out.push(note(`${tr('Passo {0}', k + 1)}: ${tr(STEP_NAMES[st.type])}${limit ? ` (${limit} s)` : st.type === 'wait' || st.type === 'stay' ? ` (${st.seconds} s)` : ''}`));
      if (st.text) out.push(`GameTextForPlayer(playerid, "${pawnStr(gtText(plainLetters(st.text)), true)}", ${st.textTime}, 3);`);
      const at = stepPlace(project, st);
      if (at && st.type !== 'pickup' && (usesPoint(st) || st.marker)) out.push(`SetPlayerCheckpoint(playerid, ${n4(at.x - center.x)}, ${n4(at.y - center.y)}, ${n4(at.z - center.z)}, ${n4(usesPoint(st) ? st.size : 3)});`);
      out.push(...act(st.onStart), ...act(st.onEnd));
    });
    const pz = s.prize, end = [];
    if (s.endText) end.push(`GameTextForPlayer(playerid, "${pawnStr(gtText(plainLetters(s.endText)), true)}", 5000, 3);`);
    if (pz.money) end.push(`GivePlayerMoney(playerid, ${pz.money});`);
    if (pz.weapon) end.push(`GivePlayerWeapon(playerid, ${ctx.omp ? 'WEAPON:' : ''}${pz.weapon}, ${pz.ammo});`);
    if (pz.teleport) end.push(`SetPlayerInterior(playerid, ${pz.interior});`, `SetPlayerVirtualWorld(playerid, ${pz.world});`, `SetPlayerPos(playerid, ${n4(pz.x - center.x)}, ${n4(pz.y - center.y)}, ${n4(pz.z - center.z)});`, `SetPlayerFacingAngle(playerid, ${n4(pz.rot)});`);
    if (end.length) out.push(note(tr('No fim')), ...end);
  }
  return out;
}

export function cameraLines(cameras, { center, f }) {
  const p3 = (v) => `${f(v.x - center.x, 4)}, ${f(v.y - center.y, 4)}, ${f(v.z - center.z, 4)}`, cut = (c) => (c === 'move' ? 'CAMERA_MOVE' : 'CAMERA_CUT'), out = [];
  for (const s of cameras?.shots || []) out.push(`SetPlayerCameraPos(playerid, ${p3(s.pos)}); // ${pawnStr(s.name, true)}`, `SetPlayerCameraLookAt(playerid, ${p3(s.look)}, ${cut(s.cut)});`);
  for (const p of cameras?.paths || []) {
    for (let k = 1; k < p.keys.length; k++) {
      const a = p.keys[k - 1], b = p.keys[k], time = Math.max(1, b.time | 0);
      out.push(`InterpolateCameraPos(playerid, ${p3(a.pos)}, ${p3(b.pos)}, ${time}, ${cut(b.cut)}); // ${pawnStr((p.name || '').trim(), true)} ${k}/${p.keys.length - 1}${b.hold ? ', ' + tr('espera de {0} ms', b.hold) : ''}`,
        `InterpolateCameraLookAt(playerid, ${p3(a.look)}, ${p3(b.look)}, ${time}, ${cut(b.cut)});`);
    }
  }
  return out;
}

// setup: what npcPawn gives for each NPC (its name and the calls that set it up); the path it follows, as a path of the NPC component
export function npcLines(npcs, setup, { center, f }) {
  if (!npcs.length) return [];
  const n4 = (v) => f(v, 4), out = [note(tr('O comportamento dos NPCs (ataque, guarda, ações dos pontos) só existe nas funções prontas.'))];
  npcs.forEach((a, i) => {
    const e = setup[i], n = a.npc;
    out.push('', `npcid = NPC_Create("${pawnStr(e.name, true)}");`, 'NPC_Spawn(npcid);', ...e.lines.filter(l => !/_Car\[k\]/.test(l)));
    if (n.mode === 'path' && n.points?.length) {
      out.push('pathid = NPC_CreatePath();', ...n.points.map(p => `NPC_AddPointToPath(pathid, ${n4(p.x - center.x)}, ${n4(p.y - center.y)}, ${n4(p.z - center.z)}, ${n4(p.stop)});`),
        `NPC_MoveByPath(npcid, pathid, NPC_MOVE_TYPE_${(n.vehicle ? 'drive' : n.moveType).toUpperCase()}${n.speed > 0 ? `, ${f(n.speed / 10, 4)}` : ''});`);
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------------ import
// The moves of gate[k] and moving[k] (kept while reading, in the order of the code) back into a gate or a move by stages
export function importPlainMoves(vars) {
  for (const [name, o] of vars) {
    const list = o?._moves;
    if (!list || !/^(gate|moving)\[\d+\]$/.test(name)) continue;
    delete o._moves;
    if (o.gate || o.move?.stops) continue;
    const pose = (m) => ({ x: m.targetX, y: m.targetY, z: m.targetZ, rx: m.targetRx, ry: m.targetRy, rz: m.targetRz });
    const ms = (m, rx) => { const t = rx.exec(m.comment || ''); return t ? +t[1] : null; };
    if (name.startsWith('gate')) {
      const open = pose(list[0]), dist = Math.hypot(open.x - o.x, open.y - o.y, open.z - o.z);
      const time = ms(list[0], /(\d+) ms/) || (list[0].speed > 0 ? dist / list[0].speed * 1000 : 2000), lifted = Math.hypot(open.x - o.x, open.y - o.y) < 0.001 && Math.abs(open.z - o.z - turnLift(time, o.z)) < 0.001;
      o.gate = normalizeGate({ ox: open.x, oy: open.y, oz: lifted ? o.z : open.z, orx: open.rx, ory: open.ry, orz: open.rz, time, range: ms(list[0], /([\d.]+) m\b/) || undefined,
        closeDelay: list[1] ? ms(list[1], /(\d+) ms/) || 0 : 0, key: /KEY_\w+/.exec(list[0].comment || '')?.[0] }, o);
      o.move = null;
      continue;
    }
    // (a step of a big turn has only the time of the way: it joins the stop after it; an action of an area repeats the move to a stop. The way
    // back to stop 1 is what a cycle has, and its speed and wait are those of the first stop)
    const stops = [{ wait: 0, speed: 3, turn: 45 }], seen = new Set();
    let from = { x: o.x, y: o.y, z: o.z }, back = false;
    list.forEach((m) => {
      const c = m.comment || '', n = +(/(\d+)\s*:/.exec(c)?.[1] || 0);
      if (!n || seen.has(n)) return;
      seen.add(n);
      const p = pose(m), waits = [...c.matchAll(/(\d+) ms/g)].map(x => +x[1]), dist = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
      const speed = dist > 0.01 && waits[0] ? Math.round(dist / (waits[0] / 1000) * 1000) / 1000 : 3, wait = waits[1] || 0;
      if (n === 1) { back = true; Object.assign(stops[0], { speed, wait }); } else stops.push({ ...p, speed, turn: 45, wait });
      from = p;
    });
    if (stops.length > 1) { o.move = normalizeRoute({ stops, repeat: back ? 'cycle' : 'pingpong', start: 'load' }); o.gate = null; }
  }
}
