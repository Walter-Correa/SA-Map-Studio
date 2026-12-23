// SPDX-License-Identifier: MPL-2.0
// The sequences of objectives (editor/sequences.js) in the Multiplayer export: a piece of the areas' part (areaPawn.js areaPart), whose tables
// hold their actions too (the actions of each step, the prize and the messages at the end) and whose <P>_Do does them. Here: the tables of the
// sequences and their steps, each player's state (his sequence and step, at the same time as the others), the commands that start and cancel
// them, one light timer that checks the steps (a place, an area, a vehicle, the time) and the callbacks of the pickups, the checkpoints and the
// death. Without the Streamer the checkpoint of a step is the player's race checkpoint (the normal one is the entrances'); with it, a checkpoint
// and a map icon of the Streamer for that player. The import reads the tables back (importSequences).
import { tr, pawnStr, chat, gtText } from './pawnText.js';
import { plainLetters } from '../formats/cleo.js';
import { makeAction, makeSequence, makeSeqStep, SEQ_STEPS, mapIconSlots } from './project.js';
import { seqActionOk, usesArea, usesPoint, leaveOk } from './sequences.js';
import { areaMiddle } from './areas.js';

export const seqIdent = (id) => `Seq_${id}`;
// goto 0, vehicle 1, reach 2, pickup 3, stay 4, wait 5 (read when used: project.js is still loading when this module starts, through pwn.js)
const typeCode = (k) => SEQ_STEPS.indexOf(k);
// The map icon of a step without the Streamer (SetPlayerMapIcon): the last slot the icons of the map do not take (the test server also puts an
// icon without a slot in the slot of its number), 99 when they take them all
const iconSlot = (project) => {
  const icons = project.mapIcons || [], used = new Set(mapIconSlots(icons));
  for (let s = 99; s >= icons.length; s--) if (!used.has(s)) return s;
  return 99;
};
// The player variables (PVars, seen by every script of the server) that keep a sequence, a race and the map from taking each other's place:
// samsp_seq the cancel command of the sequence the player is in, samsp_race the name of the race he is in, samsp_cp the checkpoints a
// sequence holds (1 the race checkpoint, 2 the checkpoint of the Streamer): the map and the test do not show theirs over them
const PV_SEQ = 'samsp_seq', PV_RACE = 'samsp_race', PV_CP = 'samsp_cp';
// A margin around the checkpoint (m): the server tells that the player entered it a moment later, when a fast vehicle is already past it
const CP_SLACK = 15;
// The texts at the end in the game's colors (yellow when it is done, red when it fails), unless the text starts with a color of its own
const colored = (s, c) => (!s ? '' : /^~[a-z]~/i.test(s) ? s : `~${c}~${s}`);
const uncolored = (s, c) => String(s || '').replace(new RegExp(`^~${c}~`, 'i'), '');

// The vehicles and pickups the steps use (their ids are kept in <P>_Ref)
export function seqRefs(project) {
  const out = [];
  for (const s of project.sequences || []) for (const st of s.steps) {
    if (st.type === 'vehicle' && st.vehicle && project.kindOf(st.vehicle) === 'vehicles') out.push(st.vehicle);
    if (st.type === 'pickup' && st.pickup && project.kindOf(st.pickup) === 'pickups') out.push(st.pickup);
  }
  return out;
}

// The lists of actions of each sequence, put in the areas' tables by put(list, name) → [first, count]: of each step the ones when it starts, when
// it ends and the camera of a wait; the prize with the message at the end, and the message when it fails. camOk(id): a camera of the project
export function seqActionLists(seqs, put, camOk = () => true) {
  const ok = (list) => list.filter(ac => seqActionOk(ac.type, 'mp')).map(ac => ({ ...ac, untilLeave: false }));
  return seqs.map(s => {
    const steps = s.steps.map(st => ({
      start: put(ok(st.onStart), s.name), end: put(ok(st.onEnd), s.name),
      cam: st.type === 'wait' && st.cam && camOk(st.cam) ? put([makeAction({ type: 'camera', cam: st.cam, time: Math.round(st.seconds * 1000), untilLeave: false })].map(a => ({ ...a, scene: true })), s.name)[0] : -1,
    }));
    const pz = s.prize, win = [];
    if (s.endText) win.push(makeAction({ type: 'message', text: colored(s.endText, 'y'), gtStyle: 0, time: 5000 }));
    if (pz.money) win.push(makeAction({ type: 'money', amount: pz.money }));
    if (pz.weapon) win.push(makeAction({ type: 'weapon', weapon: pz.weapon, ammo: pz.ammo }));
    if (pz.teleport) win.push(makeAction({ type: 'teleport', x: pz.x, y: pz.y, z: pz.z, rot: pz.rot, interior: pz.interior, world: pz.world }));
    const fail = s.failText ? [makeAction({ type: 'message', text: colored(s.failText, 'r'), gtStyle: 0, time: 5000 })] : [];
    return { steps, win: put(win, s.name), fail: put(fail, s.name) };
  });
}

// ------------------------------------------------------------------------------------------------ the part
// P: the areas' prefix (Area_<id>: _Do, _Act, _Ref, _Id, _In); lists: what seqActionLists gave; N: the rows of the actions' tables; A: the areas.
// cpBack(race): the line that shows again the checkpoint of the map the sequence took (race: 1 the race checkpoint, 0 the other), or null.
// cpDynamic: the checkpoints of the steps are the Streamer's (whenever the script has the Streamer, also with areas without it: the Streamer
// shows the map's race checkpoints through the player's only one)
export function seqPart(project, { id, P, dynamic, center, f, refIdx, refDyn, lists, areas, N, cpBack = null, cpDynamic = dynamic }) {
  const seqs = project.sequences || [];
  if (!seqs.length) return null;
  const Q = seqIdent(id), fx = (v) => f(v, 4), say = (s) => `"${pawnStr(s)}"`;
  const ICON_ID = iconSlot(project), cpBit = cpDynamic ? 2 : 1;
  const steps = [], models = [], texts = [];
  const A = areas.length;
  seqs.forEach((s, n) => s.steps.forEach((st, j) => {
    const L = lists[n].steps[j], k = usesArea(st) ? areas.findIndex(a => a.uid === st.area) : -1;
    // (a step whose area or pickup is gone passes at once, as in the test and in the Singleplayer mod)
    const lost = (usesArea(st) && k < 0) || (st.type === 'pickup' && !(st.pickup && project.find(st.pickup))), type = typeCode(lost ? 'wait' : st.type);
    const item = st.type === 'vehicle' ? st.vehicle : st.type === 'pickup' ? st.pickup : '';
    const o = item ? project.find(item) : null;
    let ref = item && refIdx.has(item) ? refIdx.get(item) : -1;
    // the vehicle not kept (the test server makes the vehicles): any vehicle of its model
    const mods = st.type === 'vehicle' ? (st.vehicle ? (ref < 0 && o ? [o.model] : []) : st.models) : [];
    if (st.type !== 'vehicle' && st.type !== 'pickup') ref = -1;
    const at = usesPoint(st) ? st : k >= 0 ? areaMiddle(areas[k]) : o ? o : { x: center.x, y: center.y, z: center.z };
    const ms = !lost && ['reach', 'stay', 'wait'].includes(st.type) ? Math.round(st.seconds * 1000) : 0;
    const failMs = lost || st.type === 'reach' || st.type === 'wait' ? 0 : Math.round(st.failTime * 1000);
    steps.push({ s: n, j, v: [type, k, ref, models.length, mods.length, ms, failMs, st.failDeath ? 1 : 0, st.failVehicle && leaveOk(st) ? 1 : 0, st.marker && !lost ? 1 : 0,
      L.start[0], L.start[1], L.end[0], L.end[1], L.cam, st.textTime], at: [at.x - center.x, at.y - center.y, at.z - center.z, st.size] });
    models.push(...mods);
    texts.push(gtText(plainLetters(st.text)).replace(/[{}]/g, ''));
  }));
  const K = steps.length;
  const has = (fn) => steps.some(x => fn(x.v));
  const cpSteps = has(v => (v[0] === 0 && v[1] < 0) || v[0] === 2);
  const iconSteps = has(v => v[9] && ((v[0] === 0 && v[1] >= 0) || v[0] === 4 || v[0] === 3));
  const carMark = has(v => v[0] === 1 && v[2] >= 0 && v[9]);
  const camSteps = has(v => v[14] >= 0);
  const pickRef = has(v => v[0] === 3 && v[2] >= 0), pickNear = has(v => v[0] === 3 && v[2] < 0);
  const areaSteps = A > 0 && has(v => v[1] >= 0);
  const pickDyn = pickRef && steps.some(x => x.v[0] === 3 && x.v[2] >= 0 && refDyn(project.sequences[x.s].steps[x.j].pickup));
  const pickStatic = pickRef && steps.some(x => x.v[0] === 3 && x.v[2] >= 0 && !refDyn(project.sequences[x.s].steps[x.j].pickup));
  const at = (c) => `${Q}_StepAt[i][${c}]`;

  // ----- the tables
  const D = [];
  D.push('// ================================================================');
  D.push(`// ${tr('Sequências de objetivos: tutoriais e missões simples, passos em ordem. Cada jogador fica no seu passo, ao mesmo tempo que os outros.')}`);
  D.push(`// ${tr('As ações dos passos, o prêmio e as mensagens do fim estão nas tabelas das áreas ({0}) e são feitas por {1}.', `${P}_Act`, `${P}_Do`)}`);
  D.push('// ================================================================');
  D.push(`#define ${Q}_N ${seqs.length}`);
  const strList = (name, list) => { D.push(`stock ${name}[${list.length}][] = {`); list.forEach((x, i) => D.push(`    "${x}"${i < list.length - 1 ? ',' : ''}`)); D.push('};'); };
  strList(`${Q}_Name`, seqs.map(s => pawnStr(plainLetters(s.name), true)));
  strList(`${Q}_Cmd`, seqs.map(s => '/' + s.cmd));
  strList(`${Q}_Cancel`, seqs.map(s => '/' + s.cancelCmd));
  D.push(`// ${tr('Cada sequência: primeiro passo, quantos passos, ações ao completar (primeira e quantas), ações ao falhar (primeira e quantas)')}`);
  D.push(`stock const ${Q}_Seq[${seqs.length}][6] = {`);
  seqs.forEach((s, n) => {
    const first = steps.findIndex(x => x.s === n);
    D.push(`    {${[first < 0 ? 0 : first, s.steps.length, ...lists[n].win, ...lists[n].fail].join(', ')}}${n < seqs.length - 1 ? ',' : ''} // ${pawnStr(s.name, true)}`);
  });
  D.push('};');
  // (no step at all: one row that nobody reads, so that the tables exist)
  if (!K) D.push(`stock const ${Q}_Step[1][16], Float:${Q}_StepAt[1][4];`, `stock ${Q}_Text[1][2];`);
  else {
    D.push(`// ${tr('Passos: tipo (0 ir até, 1 veículo, 2 chegar a tempo, 3 pickup, 4 ficar numa área, 5 esperar), área (-1 = um ponto), item ({0}: veículo ou pickup, -1 = nenhum), modelos (início e quantos), tempo (ms), falha por tempo (ms), falha ao morrer, falha ao sair do veículo, marcador, ações ao começar (primeira e quantas), ações ao terminar (primeira e quantas), câmera (ação, -1 = nenhuma), tempo do texto (ms)', `${P}_Ref`)}`);
    D.push(`stock const ${Q}_Step[${K}][16] = {`);
    steps.forEach((x, i) => D.push(`    {${x.v.join(', ')}}${i < K - 1 ? ',' : ''} // ${pawnStr(seqs[x.s].name, true)} ${x.j + 1}`));
    D.push('};');
    D.push(`stock const Float:${Q}_StepAt[${K}][4] = { // ${tr('X, Y, Z e o tamanho do checkpoint')}`);
    steps.forEach((x, i) => D.push(`    {${x.at.map(fx).join(', ')}}${i < K - 1 ? ',' : ''}`));
    D.push('};');
    strList(`${Q}_Text`, texts.map(s => pawnStr(s)));
  }
  D.push(`stock const ${Q}_Models[${Math.max(1, models.length)}] = {${models.length ? models.join(', ') : '0'}}; // ${tr('modelos dos passos de veículo')}`);
  D.push(`stock ${Q}_Cur[MAX_PLAYERS] = {-1, ...}, ${Q}_Pos[MAX_PLAYERS], ${Q}_Run[MAX_PLAYERS]; // ${tr('a sequência de cada jogador (-1 = nenhuma), o passo e quantas vezes ele já parou')}`);
  D.push(`stock bool:${Q}_Done[MAX_PLAYERS], bool:${Q}_Hit[MAX_PLAYERS];`);
  D.push(`stock ${Q}_FailAt[MAX_PLAYERS], ${Q}_EndAt[MAX_PLAYERS], ${Q}_Mark[MAX_PLAYERS], ${Q}_Car[MAX_PLAYERS], ${Q}_Secs[MAX_PLAYERS], ${Q}_Timer;`);
  D.push(`stock PlayerText:${Q}_Clock[MAX_PLAYERS], bool:${Q}_ClockOn[MAX_PLAYERS];`);
  if (cpDynamic && cpSteps) D.push(`stock STREAMER_TAG_CP:${Q}_Cp[MAX_PLAYERS];`);
  if (dynamic && iconSteps) D.push(`stock STREAMER_TAG_MAP_ICON:${Q}_Icon[MAX_PLAYERS];`);
  if (!cpDynamic && cpSteps) D.push('#if defined _INC_open_mp', `    #define ${Q}_CP_TYPE CP_TYPE_GROUND_EMPTY`, '#else', `    #define ${Q}_CP_TYPE 2`, '#endif');

  // ----- the code
  const C = [];
  const fn = (head, lines, note = '') => { if (note) C.push(`// ${note}`); C.push(head, '{', ...lines.map(l => (l ? '    ' + l : '')), '}', ''); };
  const inside = (p, k) => (dynamic ? `IsPlayerInDynamicArea(${p}, ${P}_Id[${k}])` : `${P}_In[${p}][${k}]`);
  const anyRef = has(v => v[2] >= 0);
  // a vehicle step
  const vehSteps = has(v => v[0] === 1);
  if (vehSteps) {
    fn(`stock bool:${Q}_InVeh(playerid, i)`, [
      `new v = GetPlayerVehicleID(playerid), n = ${Q}_Step[i][4];`,
      'if (!v) return false;',
      ...(anyRef ? [`if (${Q}_Step[i][2] >= 0) return v == ${P}_Ref[${Q}_Step[i][2]];`] : []),
      'if (!n) return true;',
      'new m = GetVehicleModel(v);',
      `for (new j = 0; j < n; j++) if (${Q}_Models[${Q}_Step[i][3] + j] == m) return true;`,
      'return false;',
    ], tr('O jogador está no veículo do passo i (ou num dos modelos; nenhum modelo: qualquer veículo)?'));
  }
  // the clock
  fn(`stock ${Q}_Show(playerid, ms)`, [
    'if (ms < 0)', '{', `    if (${Q}_ClockOn[playerid]) PlayerTextDrawDestroy(playerid, ${Q}_Clock[playerid]);`, `    ${Q}_ClockOn[playerid] = false;`, '    return 1;', '}',
    'new s = (ms + 999) / 1000, text[12];',
    `if (${Q}_ClockOn[playerid] && s == ${Q}_Secs[playerid]) return 1;`,
    `if (!${Q}_ClockOn[playerid])`, '{',
    `    ${Q}_Clock[playerid] = CreatePlayerTextDraw(playerid, 608.0, 104.0, "_");`,
    '#if defined _INC_open_mp',
    `    PlayerTextDrawFont(playerid, ${Q}_Clock[playerid], TEXT_DRAW_FONT_3);`,
    `    PlayerTextDrawAlignment(playerid, ${Q}_Clock[playerid], TEXT_DRAW_ALIGN_RIGHT);`,
    '#else',
    `    PlayerTextDrawFont(playerid, ${Q}_Clock[playerid], 3);`,
    `    PlayerTextDrawAlignment(playerid, ${Q}_Clock[playerid], 3);`,
    '#endif',
    `    PlayerTextDrawLetterSize(playerid, ${Q}_Clock[playerid], 0.55, 2.2);`,
    `    PlayerTextDrawSetOutline(playerid, ${Q}_Clock[playerid], 2);`,
    `    PlayerTextDrawSetProportional(playerid, ${Q}_Clock[playerid], true);`,
    `    PlayerTextDrawShow(playerid, ${Q}_Clock[playerid]);`,
    `    ${Q}_ClockOn[playerid] = true;`, '}',
    `${Q}_Secs[playerid] = s;`,
    'format(text, sizeof text, "%d:%02d", s / 60, s % 60);',
    `PlayerTextDrawSetString(playerid, ${Q}_Clock[playerid], text);`,
    'return 1;',
  ], tr('O relógio do passo (ms: o tempo que falta; menos de 0: some)'));
  // the end of a step: what it showed
  const clear = [`new m = ${Q}_Mark[playerid];`, '#pragma unused m'];
  if (cpSteps) {
    // (the checkpoint of the map that was there comes back)
    clear.push('if (m & 1)', '{', cpDynamic ? `    DestroyDynamicCP(${Q}_Cp[playerid]);` : '    DisablePlayerRaceCheckpoint(playerid);',
      `    SetPVarInt(playerid, "${PV_CP}", GetPVarInt(playerid, "${PV_CP}") & ~${cpBit});`, ...(cpBack ? ['    ' + cpBack(cpDynamic ? 0 : 1)] : []), '}');
  }
  if (iconSteps) clear.push(dynamic ? `if (m & 2) DestroyDynamicMapIcon(${Q}_Icon[playerid]);` : `if (m & 2) RemovePlayerMapIcon(playerid, ${ICON_ID});`);
  if (carMark) clear.push(`if (m & 4) SetVehicleParamsForPlayer(${Q}_Car[playerid], playerid, false, false);`);
  if (camSteps) clear.push('if (m & 8)', '{', '    TogglePlayerControllable(playerid, true);', '    SetCameraBehindPlayer(playerid);', '}');
  clear.push(`${Q}_Mark[playerid] = 0, ${Q}_FailAt[playerid] = 0, ${Q}_EndAt[playerid] = 0, ${Q}_Hit[playerid] = false;`, `return ${Q}_Show(playerid, -1);`);
  fn(`stock ${Q}_Clear(playerid)`, clear, tr('O passo acabou: tira o marcador, o relógio e a câmera'));
  fn(`stock ${Q}_Stop(playerid)`, [
    `if (${Q}_Cur[playerid] == -1) return 0;`,
    `${Q}_Clear(playerid);`,
    `DeletePVar(playerid, "${PV_SEQ}");`,
    `${Q}_Cur[playerid] = -1, ${Q}_Done[playerid] = false;`,
    `${Q}_Run[playerid]++;`,
    'return 1;',
  ], tr('A sequência para (completa, falhou, cancelada ou o jogador saiu): o que ela deixou esperando não vale mais'));
  // the actions, one after the other; a wait goes by a timer that comes back here
  if (N) {
    C.push(`// ${tr('As ações a até a + n - 1, uma depois da outra; then = 1: no fim, o próximo passo')}`);
    C.push(`forward ${Q}_Act(playerid, a, n, then, run, waited);`);
    fn(`public ${Q}_Act(playerid, a, n, then, run, waited)`, [
      `if (!IsPlayerConnected(playerid) || run != ${Q}_Run[playerid]) return 0;`,
      'for (new j = 0; j < n; j++)', '{',
      `    if (${P}_Act[a + j][1] > 0 && !(waited && j == 0))`, '    {',
      `        SetTimerEx("${Q}_Act", ${P}_Act[a + j][1], false, "iiiiii", playerid, a + j, n - j, then, run, 1);`, '        return 1;', '    }',
      `    ${P}_Do(playerid, -1, a + j);`, '}',
      `if (then) ${Q}_Next(playerid);`,
      'return 1;',
    ]);
  } else {
    fn(`stock ${Q}_Act(playerid, a, n, then, run, waited)`, ['#pragma unused a, n, run, waited', `if (then) ${Q}_Next(playerid);`, 'return 1;']);
  }
  fn(`stock ${Q}_Pass(playerid)`, [
    `new i = ${Q}_Pos[playerid];`,
    `if (${Q}_Cur[playerid] == -1 || ${Q}_Done[playerid]) return 0;`,
    `${Q}_Done[playerid] = true;`,
    `${Q}_Clear(playerid);`,
    `return ${Q}_Act(playerid, ${Q}_Step[i][12], ${Q}_Step[i][13], 1, ${Q}_Run[playerid], 0);`,
  ], tr('O passo foi cumprido: as ações ao terminar, depois o próximo passo'));
  fn(`stock ${Q}_Next(playerid)`, [
    `new s = ${Q}_Cur[playerid];`,
    'if (s == -1) return 0;',
    `${Q}_Pos[playerid]++;`,
    `if (${Q}_Pos[playerid] >= ${Q}_Seq[s][0] + ${Q}_Seq[s][1]) return ${Q}_Win(playerid);`,
    `return ${Q}_Begin(playerid);`,
  ]);
  fn(`stock ${Q}_Win(playerid)`, [
    `new s = ${Q}_Cur[playerid];`,
    `${Q}_Act(playerid, ${Q}_Seq[s][2], ${Q}_Seq[s][3], 0, ${Q}_Run[playerid], 0);`,
    `return ${Q}_Stop(playerid);`,
  ], tr('A sequência foi completa: a mensagem e o prêmio'));
  fn(`stock ${Q}_Fail(playerid)`, [
    `new s = ${Q}_Cur[playerid];`,
    'if (s == -1) return 0;',
    `${Q}_Act(playerid, ${Q}_Seq[s][4], ${Q}_Seq[s][5], 0, ${Q}_Run[playerid], 0);`,
    `return ${Q}_Stop(playerid);`,
  ], tr('A sequência falhou: a mensagem'));
  // a step starts
  const begin = [
    `new i = ${Q}_Pos[playerid], type = ${Q}_Step[i][0], k = ${Q}_Step[i][1], r = ${Q}_Step[i][2], now = GetTickCount();`,
    '#pragma unused k, r',
    `${Q}_Done[playerid] = false, ${Q}_Hit[playerid] = false, ${Q}_EndAt[playerid] = 0;`,
    `new limit = type == 2 ? ${Q}_Step[i][5] : ${Q}_Step[i][6];`,
    `${Q}_FailAt[playerid] = limit ? (now + limit) | 1 : 0;`,
    `if (type == 5) ${Q}_EndAt[playerid] = (now + ${Q}_Step[i][5]) | 1;`,
    `if (${Q}_Text[i][0]) GameTextForPlayer(playerid, ${Q}_Text[i], ${Q}_Step[i][15], 3);`,
  ];
  const marks = [];
  // (with the Streamer, its priority shows it over the checkpoints that are nearer: the Streamer shows one at a time)
  if (cpSteps) marks.push(`if ((type == 0 && k < 0) || type == 2)`, '{',
    `    SetPVarInt(playerid, "${PV_CP}", GetPVarInt(playerid, "${PV_CP}") | ${cpBit});`,
    cpDynamic ? `    ${Q}_Cp[playerid] = CreateDynamicCP(${at(0)}, ${at(1)}, ${at(2)}, ${at(3)}, .playerid = playerid, .streamdistance = 6000.0, .priority = 1);`
      : `    SetPlayerRaceCheckpoint(playerid, ${Q}_CP_TYPE, ${at(0)}, ${at(1)}, ${at(2)}, ${at(0)}, ${at(1)}, ${at(2)}, ${at(3)});`,
    `    ${Q}_Mark[playerid] |= 1;`, '}');
  if (iconSteps) marks.push(`${marks.length ? 'else ' : ''}if ((type == 0 && k >= 0) || type == 3 || type == 4)`, '{',
    dynamic ? `    ${Q}_Icon[playerid] = CreateDynamicMapIcon(${at(0)}, ${at(1)}, ${at(2)}, 0, 0xFFD84AFF, .playerid = playerid, .streamdistance = 6000.0, .style = 1); // ${tr('1: no mapa inteiro')}`
      : `    SetPlayerMapIcon(playerid, ${ICON_ID}, ${at(0)}, ${at(1)}, ${at(2)}, 0, 0xFFD84AFF, MAPICON_GLOBAL);`,
    `    ${Q}_Mark[playerid] |= 2;`, '}');
  if (carMark) marks.push(`${marks.length ? 'else ' : ''}if (type == 1 && r >= 0)`, '{',
    `    ${Q}_Car[playerid] = ${P}_Ref[r];`, `    SetVehicleParamsForPlayer(${Q}_Car[playerid], playerid, true, false);`, `    ${Q}_Mark[playerid] |= 4;`, '}');
  if (marks.length) begin.push(`if (${Q}_Step[i][9])`, '{', ...marks.map(l => '    ' + l), '}');
  if (camSteps) begin.push(`if (type == 5 && ${Q}_Step[i][14] >= 0)`, '{', '    TogglePlayerControllable(playerid, false);', `    ${P}_Do(playerid, -1, ${Q}_Step[i][14]);`, `    ${Q}_Mark[playerid] |= 8;`, '}');
  // (already in the vehicle or the area when the step starts: the callbacks only tell what changes)
  if (vehSteps) begin.push(`if (type == 1 && ${Q}_InVeh(playerid, i)) ${Q}_Hit[playerid] = true;`);
  if (areaSteps) begin.push(`if (k >= 0 && ${inside('playerid', 'k')}) ${Q}_AreaIn(playerid, k);`);
  begin.push(`return ${Q}_Act(playerid, ${Q}_Step[i][10], ${Q}_Step[i][11], 0, ${Q}_Run[playerid], 0);`);
  fn(`stock ${Q}_Begin(playerid)`, begin, tr('Um passo começa: o objetivo na tela, o marcador no mapa, os tempos e as ações ao começar'));
  fn(`stock ${Q}_Start(playerid, s)`, [
    `SetPVarString(playerid, "${PV_SEQ}", ${Q}_Cancel[s]);`,
    `${Q}_Cur[playerid] = s;`,
    `${Q}_Pos[playerid] = ${Q}_Seq[s][0];`,
    `if (!${Q}_Seq[s][1]) return ${Q}_Win(playerid);`,
    `return ${Q}_Begin(playerid);`,
  ]);
  // the timer: the times, and the places that have no callback (a point without its checkpoint, a pickup of another script);
  // the checkpoints, pickups, areas and vehicles are told by their callbacks
  const checks = [];
  if (cpSteps && has(v => !v[9] && ((v[0] === 0 && v[1] < 0) || v[0] === 2))) checks.push('case 0, 2:', '{',
    `    if (k < 0 && !${Q}_Step[i][9]) ok = ok || IsPlayerInRangeOfPoint(p, ${at(3)} / 2.0 + 1.0, ${at(0)}, ${at(1)}, ${at(2)});`, '}');
  if (pickNear) checks.push('case 3:', '{', `    if (${Q}_Step[i][2] < 0) ok = ok || IsPlayerInRangeOfPoint(p, 1.5, ${at(0)}, ${at(1)}, ${at(2)} + 0.5);`, '}');
  C.push(`forward ${Q}_Check();`);
  fn(`public ${Q}_Check()`, [
    'new now = GetTickCount();',
    'for (new p = 0; p < MAX_PLAYERS; p++)', '{',
    `    if (${Q}_Cur[p] == -1 || ${Q}_Done[p]) continue;`,
    `    new i = ${Q}_Pos[p], type = ${Q}_Step[i][0], k = ${Q}_Step[i][1], bool:ok = ${Q}_Hit[p];`,
    '    #pragma unused k',
    `    if (${Q}_FailAt[p] && now - ${Q}_FailAt[p] >= 0) { ${Q}_Fail(p); continue; }`,
    ...(checks.length ? ['    switch (type)', '    {', ...checks.map(l => '        ' + l), '    }'] : []),
    `    if (!ok && ${Q}_EndAt[p] && now - ${Q}_EndAt[p] >= 0) ok = true;`,
    `    if (ok) { ${Q}_Pass(p); continue; }`,
    `    if (${Q}_FailAt[p]) ${Q}_Show(p, ${Q}_FailAt[p] - now);`,
    `    else if (type == 4 && ${Q}_EndAt[p]) ${Q}_Show(p, ${Q}_EndAt[p] - now);`,
    `    else ${Q}_Show(p, -1);`,
    '}',
    'return 1;',
  ], tr('A cada meio segundo: o passo de cada jogador foi cumprido, ou o tempo acabou?'));
  // the areas of the steps: entering and leaving come from the areas' code (the Streamer's callbacks, or its own check without the Streamer)
  if (areaSteps) {
    fn(`stock ${Q}_AreaIn(playerid, k)`, [
      `if (${Q}_Cur[playerid] == -1 || ${Q}_Done[playerid] || ${Q}_Step[${Q}_Pos[playerid]][1] != k) return 0;`,
      `new i = ${Q}_Pos[playerid], type = ${Q}_Step[i][0];`,
      `if (type == 4) { if (!${Q}_EndAt[playerid]) ${Q}_EndAt[playerid] = (GetTickCount() + ${Q}_Step[i][5]) | 1; }`,
      `else if (type == 0 || type == 2) ${Q}_Hit[playerid] = true;`,
      'return 1;',
    ], tr('O jogador entrou numa área: a do passo conta na próxima volta do timer'));
    fn(`stock ${Q}_AreaOut(playerid, k)`, [
      `if (${Q}_Cur[playerid] != -1 && !${Q}_Done[playerid] && ${Q}_Step[${Q}_Pos[playerid]][1] == k && ${Q}_Step[${Q}_Pos[playerid]][0] == 4) ${Q}_EndAt[playerid] = 0;`,
      'return 1;',
    ], tr('O jogador saiu de uma área: o tempo dentro dela começa de novo'));
  }
  // the commands
  const fmtS = (key) => pawnStr(chat(key, '\u0001')).replace('\u0001', '%s');
  // (the message of the races' script, which keeps its %s)
  const fmtRace = pawnStr(chat('Você já está na corrida "%s". Para sair dela, digite /race.').replace(/%s/g, '\u0001')).replace(/\u0001/g, '%s');
  // a sequence of any script (samsp_seq: its cancel command) or a race (samsp_race: its name) keeps another sequence from starting
  fn(`stock ${Q}_Command(playerid, const cmdtext[])`, [
    `new c = ${Q}_Cur[playerid], msg[144], busy[64];`,
    `for (new s = 0; s < ${Q}_N; s++)`, '{',
    `    if (strcmp(cmdtext, ${Q}_Cmd[s], true)) continue;`,
    `    if (GetPVarString(playerid, "${PV_SEQ}", busy, sizeof busy))`, '    {',
    `        format(msg, sizeof msg, "${fmtS('Você já está numa sequência. Para sair: {0}')}", busy);`,
    '        SendClientMessage(playerid, 0xE0C08CFF, msg);', '        return 1;', '    }',
    `    if (GetPVarString(playerid, "${PV_RACE}", busy, sizeof busy))`, '    {',
    `        format(msg, sizeof msg, "${fmtRace}", busy);`,
    '        SendClientMessage(playerid, 0xE0C08CFF, msg);', '        return 1;', '    }',
    `    ${Q}_Start(playerid, s);`, '    return 1;', '}',
    `if (c != -1 && !strcmp(cmdtext, ${Q}_Cancel[c], true))`, '{',
    `    ${Q}_Stop(playerid);`,
    `    SendClientMessage(playerid, 0xE0C08CFF, ${say(chat('Sequência cancelada.'))});`,
    '    return 1;', '}',
    'return 0;',
  ], tr('Os comandos: começar uma sequência, cancelar a de agora'));
  const hooks = { OnPlayerCommandText: [`if (${Q}_Command(playerid, cmdtext)) return 1;`], OnPlayerDisconnect: [`${Q}_Stop(playerid);`] };
  fn(`stock ${Q}_Join(playerid)`, [`${Q}_Cur[playerid] = -1, ${Q}_Mark[playerid] = 0, ${Q}_ClockOn[playerid] = false;`, 'return 1;']);
  hooks.OnPlayerConnect = [`${Q}_Join(playerid);`];
  if (vehSteps || has(v => v[8])) {
    const inCar = (s) => `(${s} == _:PLAYER_STATE_DRIVER || ${s} == _:PLAYER_STATE_PASSENGER)`;
    fn(`stock ${Q}_State(playerid, newstate, oldstate)`, [
      ...(has(v => v[8]) ? [] : ['#pragma unused oldstate']),
      `if (${Q}_Cur[playerid] == -1 || ${Q}_Done[playerid]) return 0;`,
      `new i = ${Q}_Pos[playerid];`,
      ...(has(v => v[8]) ? [`if (${Q}_Step[i][8] && ${inCar('oldstate')} && !${inCar('newstate')}) return ${Q}_Fail(playerid);`] : []),
      ...(vehSteps ? [`if (${Q}_Step[i][0] == 1 && ${inCar('newstate')} && ${Q}_InVeh(playerid, i)) ${Q}_Hit[playerid] = true;`] : []),
      'return 1;',
    ], tr('O jogador entrou num veículo ou saiu dele: o do passo conta na próxima volta do timer; sair dele pode falhar a sequência'));
    hooks.OnPlayerStateChange = [`${Q}_State(playerid, _:newstate, _:oldstate);`];
  }
  if (has(v => v[7])) {
    fn(`stock ${Q}_Died(playerid)`, [`if (${Q}_Cur[playerid] != -1 && !${Q}_Done[playerid] && ${Q}_Step[${Q}_Pos[playerid]][7]) ${Q}_Fail(playerid);`, 'return 1;']);
    hooks.OnPlayerDeath = [`${Q}_Died(playerid);`];
  }
  if (pickRef) {
    fn(`stock ${Q}_Pick(playerid, pickupid)`, [
      `new i = ${Q}_Pos[playerid];`,
      `if (${Q}_Cur[playerid] == -1 || ${Q}_Done[playerid] || ${Q}_Step[i][0] != 3 || ${Q}_Step[i][2] < 0) return 0;`,
      `if (${P}_Ref[${Q}_Step[i][2]] == pickupid) ${Q}_Hit[playerid] = true;`,
      'return 1;',
    ], tr('O jogador pegou um pickup: o do passo conta na próxima volta do timer'));
    if (pickStatic) hooks.OnPlayerPickUpPickup = [`${Q}_Pick(playerid, pickupid);`];
    if (pickDyn) hooks.OnPlayerPickUpDynamicPickup = [`${Q}_Pick(playerid, _:pickupid);`];
  }
  if (cpSteps) {
    // (it counts in the next turn of the timer: in open.mp a checkpoint made inside the callback of the one entered never counts)
    if (cpDynamic) {
      fn(`stock ${Q}_EnterCp(playerid, STREAMER_TAG_CP:cp)`, [`if (${Q}_Cur[playerid] != -1 && (${Q}_Mark[playerid] & 1) && ${Q}_Cp[playerid] == cp) ${Q}_Hit[playerid] = true;`, 'return 1;'],
        tr('O jogador entrou no checkpoint do passo: conta na próxima volta do timer (no open.mp um checkpoint criado dentro deste callback nunca conta)'));
      hooks.OnPlayerEnterDynamicCP = [`${Q}_EnterCp(playerid, checkpointid);`];
    } else {
      // (only the race checkpoint of the step: the player has one, which another script may have taken)
      fn(`stock ${Q}_EnterCp(playerid)`, [`new i = ${Q}_Pos[playerid];`,
        `if (${Q}_Cur[playerid] != -1 && (${Q}_Mark[playerid] & 1) && IsPlayerInRangeOfPoint(playerid, ${at(3)} / 2.0 + ${CP_SLACK}.0, ${at(0)}, ${at(1)}, ${at(2)})) ${Q}_Hit[playerid] = true;`, 'return 1;'],
        tr('O jogador entrou no checkpoint do passo: conta na próxima volta do timer (no open.mp um checkpoint criado dentro deste callback nunca conta)'));
      hooks.OnPlayerEnterRaceCheckpoint = [`${Q}_EnterCp(playerid);`];
    }
  }
  if (carMark) {
    fn(`stock ${Q}_CarIn(vehicleid, playerid)`, [`if ((${Q}_Mark[playerid] & 4) && ${Q}_Car[playerid] == vehicleid) SetVehicleParamsForPlayer(vehicleid, playerid, true, false);`, 'return 1;'],
      tr('O SA-MP esquece a marca do veículo quando ele sai de perto do jogador: ela volta quando ele aparece de novo'));
    hooks.OnVehicleStreamIn = [`${Q}_CarIn(vehicleid, forplayerid);`];
  }
  const usage = seqs.flatMap(s => [`/${s.cmd}  // ${tr('começa a sequência "{0}"', s.name)}`]);
  for (const c of new Set(seqs.map(s => s.cancelCmd))) usage.push(`/${c}  // ${tr('cancela a sequência de agora')}`);
  return {
    decl: D, code: C, hooks, usage,
    area: areaSteps ? { enter: `${Q}_AreaIn(playerid, k);`, leave: `${Q}_AreaOut(playerid, k);` } : null,
    init: [`${Q}_Timer = SetTimer("${Q}_Check", 500, true);`],
    exit: [`KillTimer(${Q}_Timer);`, `for (new p = 0; p < MAX_PLAYERS; p++) ${Q}_Stop(p);`],
    cmds: [...new Set(seqs.flatMap(s => ['/' + s.cmd, '/' + s.cancelCmd]))],
  };
}

// ------------------------------------------------------------------------------------------------ import
// The sequences of the areas' part with the prefix P (Area_<id>): ctx = { masked, rows, flat, strings, act (row j → action), areas (of the part),
// refs (the items of <P>_Ref), uidOf }
export function importSequences(P, { rows, strings, flat, act, areas, refs, uidOf }) {
  const Q = 'Seq_' + P.slice(5);
  const seqRows = rows(`${Q}_Seq`, 6).map(r => r.map(Number));
  if (!seqRows.length) return [];
  const names = strings(`${Q}_Name`), cmds = strings(`${Q}_Cmd`), cancels = strings(`${Q}_Cancel`), texts = strings(`${Q}_Text`);
  const stepRows = rows(`${Q}_Step`, 16).map(r => r.map(Number)), at = rows(`Float:${Q}_StepAt`, 4).map(r => r.map(Number)), models = flat(`${Q}_Models`);
  const list = (first, n) => { const out = []; for (let j = 0; j < n; j++) { const a = act(first + j); if (a) out.push(a); } return out; };
  return seqRows.map((r, n) => {
    const win = list(r[2], r[3]), fail = list(r[4], r[5]);
    const msg = win.find(a => a.type === 'message'), money = win.find(a => a.type === 'money'), weapon = win.find(a => a.type === 'weapon'), tele = win.find(a => a.type === 'teleport');
    const steps = [];
    for (let i = r[0]; i < r[0] + r[1]; i++) {
      const v = stepRows[i], p = at[i] || [0, 0, 0, 3];
      if (!v) continue;
      const type = SEQ_STEPS[v[0]] || 'goto', item = v[2] >= 0 ? refs[v[2]] : null;
      const cam = v[14] >= 0 ? act(v[14]) : null;
      steps.push(makeSeqStep({
        type, text: texts[i] || '', textTime: v[15], target: v[1] >= 0 ? 'area' : 'point', area: v[1] >= 0 && areas[v[1]] ? areas[v[1]].uid : '',
        x: p[0], y: p[1], z: p[2], size: p[3], vehicle: type === 'vehicle' && item ? uidOf(item) : '', pickup: type === 'pickup' && item ? uidOf(item) : '',
        models: type === 'vehicle' && !item ? models.slice(v[3], v[3] + v[4]) : [], seconds: v[5] ? v[5] / 1000 : 10, failTime: v[6] / 1000,
        failDeath: !!v[7], failVehicle: !!v[8], marker: !!v[9], onStart: list(v[10], v[11]), onEnd: list(v[12], v[13]), cam: cam?.cam || '',
      }));
    }
    return makeSequence({
      name: names[n] || `${tr('Sequência')} ${n + 1}`, cmd: cmds[n], cancelCmd: cancels[n],
      endText: uncolored(msg?.text, 'y'), failText: uncolored(fail.find(a => a.type === 'message')?.text, 'r'),
      prize: { money: money?.amount || 0, weapon: weapon?.weapon || 0, ammo: weapon?.ammo || 100, teleport: !!tele, ...(tele ? { x: tele.x, y: tele.y, z: tele.z, rot: tele.rot, interior: tele.interior, world: tele.world } : {}) },
      steps,
    });
  });
}
