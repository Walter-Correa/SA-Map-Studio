// SPDX-License-Identifier: MPL-2.0
// Pawn of the things that run in the game by themselves in Multiplayer: the races (racePawn.js; a filterscript or an include that
// hooks the callbacks) and the doors (entrances and exits that take the player to the other side, with interior, virtual world and angle).
// The same code goes to the test server (testScript), so what is tested there is what is exported.
// It compiles without warnings with <open.mp> and with <a_samp>: the calls whose arguments open.mp tags are written for both.
//
// A part of a script (racePart, doorPart, the gates and NPCs of pwn.js): { decl, code, init, exit, hooks, cmds }. hooks: for each
// callback of the server, the lines it runs there. How they reach the callbacks depends on the kind of script:
// - filterscript: each callback in its normal form, with the return that lets the gamemode and the other filterscripts get it too;
// - include: each callback hooked (ALS), the only kind of script that hooks;
// - script to paste in the gamemode: the header says which line goes in which callback of the gamemode (callbackUsage).
import { tr, gameText, pawnStr, fl, inPawnLanguage, pawnDate, safeNote } from './pawnText.js';
import { raceList, racePart } from './racePawn.js';
import { areaTestPart } from './areaPawn.js';
import { decodePawnString } from './materials.js';
import { doorReady, doorRooms, doorHeight, doorCpSize, doorLanding, DOOR_PICKUP_Z, DOOR_LABEL_Z, DOOR_CAR_R, DOOR_CP_Z } from './project.js';

export { raceList, pawnStr };

// ---------------------------------------------------------------------------  callbacks
// The callbacks the parts use, in the order they are written. args: the parameters (a_samp); omp: those of open.mp when it tags them;
// ret: what the filterscript returns (1 lets the gamemode and the other scripts get the callback; OnPlayerCommandText returns 1
// only for its own commands, which the part does with "return 1;" in its lines)
export const CALLBACKS = {
  OnPlayerConnect: { args: 'playerid', ret: 1 },
  OnPlayerDisconnect: { args: 'playerid, reason', ret: 1 },
  OnPlayerSpawn: { args: 'playerid', ret: 1 },
  OnPlayerCommandText: { args: 'playerid, cmdtext[]', ret: 0 },
  // 0 passes the dialogs that are not the script's to the gamemode and the other scripts (the part returns 1 for its own)
  OnDialogResponse: { args: 'playerid, dialogid, response, listitem, inputtext[]', ret: 0 },
  OnPlayerKeyStateChange: { args: 'playerid, newkeys, oldkeys', omp: 'playerid, KEY:newkeys, KEY:oldkeys', ret: 1 },
  OnPlayerPickUpPickup: { args: 'playerid, pickupid', ret: 1 },
  OnPlayerPickUpDynamicPickup: { args: 'playerid, STREAMER_TAG_PICKUP:pickupid', ret: 1 },
  OnPlayerEnterCheckpoint: { args: 'playerid', ret: 1 },
  OnPlayerEnterRaceCheckpoint: { args: 'playerid', ret: 1 },
  OnPlayerDeath: { args: 'playerid, killerid, reason', omp: 'playerid, killerid, WEAPON:reason', ret: 1 },
  OnPlayerStateChange: { args: 'playerid, newstate, oldstate', omp: 'playerid, PLAYER_STATE:newstate, PLAYER_STATE:oldstate', ret: 1 },
  OnVehicleDamageStatusUpdate: { args: 'vehicleid, playerid', ret: 1 },
  OnObjectMoved: { args: 'objectid', ret: 1 },
  OnDynamicObjectMoved: { args: 'STREAMER_TAG_OBJECT:objectid', ret: 1 },
  OnPlayerEnterDynamicArea: { args: 'playerid, STREAMER_TAG_AREA:areaid', ret: 1 },
  OnPlayerLeaveDynamicArea: { args: 'playerid, STREAMER_TAG_AREA:areaid', ret: 1 },
  OnPlayerTakeDamage: { args: 'playerid, issuerid, Float:amount, weaponid, bodypart', omp: 'playerid, issuerid, Float:amount, WEAPON:weaponid, bodypart', ret: 1 },
  OnPlayerEnterDynamicCP: { args: 'playerid, STREAMER_TAG_CP:checkpointid', ret: 1 },
  OnVehicleStreamIn: { args: 'vehicleid, forplayerid', ret: 1 },
  // the NPCs of open.mp (ompNpc.js)
  OnPlayerUpdate: { args: 'playerid', ret: 1 },
  OnPlayerStreamIn: { args: 'playerid, forplayerid', ret: 1 },
  OnPlayerGiveDamage: { args: 'playerid, damagedid, Float:amount, weaponid, bodypart', omp: 'playerid, damagedid, Float:amount, WEAPON:weaponid, bodypart', ret: 1 },
  OnNPCSpawn: { args: 'npcid', ret: 1 },
  OnNPCRespawn: { args: 'npcid', ret: 1 },
  OnNPCDestroy: { args: 'npcid', ret: 1 },
  OnNPCDeath: { args: 'npcid, killerid, WEAPON:reason', ret: 1 },
  OnNPCTakeDamage: { args: 'npcid, issuerid, Float:amount, WEAPON:weaponid, bodypart', ret: 1 },
  OnNPCFinishMove: { args: 'npcid', ret: 1 },
  OnNPCFinishMovePath: { args: 'npcid, pathid', ret: 1 },
  OnNPCFinishNode: { args: 'npcid, nodeid', ret: 1 },
  OnNPCFinishNodePoint: { args: 'npcid, nodeid, pointid', ret: 1 },
  OnNPCChangeNode: { args: 'npcid, newnodeid, oldnodeid', ret: 1 },
  OnNPCPlaybackEnd: { args: 'npcid, recordid', ret: 1 },
};
// The names of the parameters (what a call passes on)
export const callArgs = (args) => args.split(',').map(a => a.trim().replace(/^[A-Za-z_@][\w@]*:/, '').replace(/\[\]$/, '')).filter(Boolean).join(', ');
export const INCLUDES = ['#tryinclude <open.mp>', '#if !defined _INC_open_mp', '    #include <a_samp>', '#endif'];

function publicHead(L, name, cb) {
  if (cb.omp) L.push('#if defined _INC_open_mp', `public ${name}(${cb.omp})`, '#else', `public ${name}(${cb.args})`, '#endif');
  else L.push(`public ${name}(${cb.args})`);
}
const body = (lines) => lines.map(l => (l ? '    ' + l : ''));
// The callbacks the parts use, and the lines of one of them
export const usedCallbacks = (parts) => Object.keys(CALLBACKS).filter(cb => parts.some(p => p?.hooks?.[cb]?.length));
const linesOf = (parts, cb) => parts.flatMap(p => p?.hooks?.[cb] || []);

// Filterscript: the callbacks in their normal form
export function fsCallbacks(parts) {
  const L = [];
  for (const cb of usedCallbacks(parts)) {
    publicHead(L, cb, CALLBACKS[cb]);
    L.push('{', ...body(linesOf(parts, cb)), `    return ${CALLBACKS[cb].ret};`, '}', '');
  }
  return L;
}

// Include: each callback runs its lines, then the next one hooked, up to the gamemode's own (ALS). H: the start of the hooked names,
// unique for each include (with the callback, 31 letters at most: the SA-MP compiler keeps 31 letters of a name)
function hookOne(L, H, cb, def, lines) {
  const name = `${H}${cb.replace(/^On(Player)?/, '')}`.slice(0, 31);
  const call = callArgs(def.args);
  publicHead(L, cb, def);
  L.push('{', ...body(lines), `    #if defined ${name}`, `        return ${name}(${call});`, '    #else', `        return ${def.ret === 0 ? 0 : 1};`, '    #endif', '}');
  const als = `_ALS_${cb}`.slice(0, 31);
  L.push(`#if defined ${als}`, `    #undef ${cb}`, '#else', `    #define ${als}`, '#endif', `#define ${cb} ${name}`, `#if defined ${name}`);
  if (def.omp) L.push('    #if defined _INC_open_mp', `        forward ${name}(${def.omp});`, '    #else', `        forward ${name}(${def.args});`, '    #endif');
  else L.push(`    forward ${name}(${def.args});`);
  L.push('#endif', '');
}
// init / exit: the lines of the start and the end of the script (OnGameModeInit / Exit, or OnFilterScriptInit / Exit when the include
// goes in a filterscript)
export function incHooks(parts, H, { init = [], exit = [] } = {}) {
  const L = [];
  const none = { args: '', ret: 1 };
  L.push('#if defined FILTERSCRIPT');
  hookOne(L, H, 'OnFilterScriptInit', none, init);
  hookOne(L, H, 'OnFilterScriptExit', none, exit);
  L.push('#else');
  hookOne(L, H, 'OnGameModeInit', none, init);
  hookOne(L, H, 'OnGameModeExit', none, exit);
  L.push('#endif', '');
  for (const cb of usedCallbacks(parts)) hookOne(L, H, cb, CALLBACKS[cb], linesOf(parts, cb));
  return L;
}

// Script to paste in the gamemode: "Callback(parameters):  lines" for each callback the parts use
export const callbackUsage = (parts) => usedCallbacks(parts).map(cb => `${cb}(${callArgs(CALLBACKS[cb].args)}):  ${linesOf(parts, cb).join(' ')}`);

// A short name for the hooks of an include: the same map always gets the same one, two maps get different ones
export function hookPrefix(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `Ms${(h % 1679616).toString(36).padStart(4, '0')}_`;
}

// ---------------------------------------------------------------------------  doors (Multiplayer)
// Each door: an outside marker and an inside marker; the marker of one side takes the player (or the driver with the vehicle, when
// the door allows it) to the other side, in front of its marker in the way its arrow points, out of the reach of that marker
// (doorLanding: <prefix>_Gap, on foot and in a vehicle). P: the prefix of the names (one
// per map). dynamic: the map uses the Streamer. A door with a side still to be set stays out (doorReady).
// The markers go by the standard callbacks: OnPlayerPickUpDynamicPickup / OnPlayerPickUpPickup for the pickups, OnPlayerEnterDynamicCP /
// OnPlayerEnterCheckpoint for the checkpoints. Only where those do not reach:
// - a pickup is never given to whoever is in a vehicle (the only pickup type a vehicle takes, 14, disappears once taken, so it cannot
//   mark a door): at the doors that let a vehicle through with a pickup, the drivers go by a sphere of DOOR_CAR_R at the marker's
//   point (the vehicle's center passes beside the point, and fast): dynamic (Streamer, OnPlayerEnterDynamicArea) or checked by
//   the timer;
// - without the Streamer, SA-MP shows one checkpoint to each player: the timer shows the one of the nearest door.
// The pickup stands at the feet + 0.5 + pickupZ, the 3D texts at the feet + 1.3 + labelZ (the heights of the door's window), the
// checkpoint's point at the feet + DOOR_CP_Z (the game draws it on the floor anyway and fires it by the middle of the body: its size
// is then the reach across).
// Nothing waits: the player lands out of the reach of the other side's marker, so it does not take him back, and stepping on it
// again takes him at once (only the dark screen, while it runs, holds the doors for that player).
export function doorPart(project, P, { dynamic = false } = {}) {
  const doors = (project.doors || []).filter(doorReady);
  if (!doors.length) return null;
  const n = doors.length, rooms = doorRooms(doors, false), shared = rooms.some((r, i) => r !== i);
  const m = doors.map(d => d.mp || {});
  const isCp = (x) => x.marker === 'checkpoint';
  const anyFade = m.some(x => x.fade), anyCp = m.some(isCp), anyPick = m.some(x => !isCp(x));
  const anyCar = m.some(x => !x.onFoot);
  const carPick = m.some(x => !x.onFoot && !isCp(x));
  const tick = !dynamic && (anyCp || carPick);
  const sides = [];
  doors.forEach((d, k) => {
    const x = m[k];
    sides.push({ k, s: 0, at: d.out, inter: x.outInterior | 0, world: x.outWorld | 0, text: x.labelOut, x, d });
    sides.push({ k, s: 1, at: d.in, inter: d.interior | 0, world: x.inWorld | 0, text: x.labelIn, x, d });
  });
  // (a text the game has no letters for stays out, instead of an empty 3D text)
  const labels = sides.map(sd => ({ ...sd, text: gameText(String(sd.text || '')) ?? '' })).filter(sd => sd.x.label && sd.text.trim());
  const L = [];
  L.push('// ================================================================');
  L.push(`// ${tr('Entradas e saídas: o marcador de cada lado leva o jogador para o outro lado.')}`);
  L.push('// ================================================================');
  L.push(`#define ${P}_N ${n}`);
  // The import reads the doors back from these two arrays, the name after each row and the pickups and 3D texts of <prefix>_Start
  // (importDoors)
  L.push(`// ${tr('Fora X, Y, Z, ângulo, dentro X, Y, Z, ângulo, tamanho do checkpoint')}`);
  L.push(`static const Float:${P}_Pos[${n}][9] = {`);
  L.push(doors.map((d, k) => `    {${[d.out.x, d.out.y, d.out.z, d.out.rot, d.in.x, d.in.y, d.in.z, d.in.rot, doorCpSize(m[k].cpSize)].map(fl).join(', ')}}${k < n - 1 ? ',' : ''} // ${d.name}`).join('\n'));
  L.push('};');
  L.push(`// ${tr('Quantos metros à frente do outro lado o jogador chega, a pé e dirigindo: fora do alcance do marcador de lá')}`);
  L.push(`static const Float:${P}_Gap[${n}][2] = {`);
  L.push(doors.map((d, k) => { const g = doorLanding(d); return `    {${fl(g.foot)}, ${fl(g.car)}}`; }).join(',\n'));
  L.push('};');
  L.push(`// ${tr('Interior e mundo de fora, interior e mundo de dentro, só a pé, tela escura, checkpoint')}`);
  L.push(`static const ${P}_Set[${n}][7] = {`);
  L.push(doors.map((d, k) => `    {${[m[k].outInterior | 0, m[k].outWorld | 0, d.interior | 0, m[k].inWorld | 0, m[k].onFoot ? 1 : 0, m[k].fade ? 1 : 0, isCp(m[k]) ? 1 : 0].join(', ')}}`).join(',\n'));
  L.push('};');
  if (shared) {
    L.push(`// ${tr('Entradas que levam ao mesmo lugar de dentro têm o mesmo número: cada jogador sai por onde entrou')}`);
    L.push(`static const ${P}_Room[${n}] = {${rooms.join(', ')}};`, `static ${P}_Via[MAX_PLAYERS];`);
  }
  // The markers of each side (side = door * 2, + 1 for the inside one)
  if (dynamic) {
    if (anyPick) L.push(`static STREAMER_TAG_PICKUP:${P}_Pick[${n * 2}];`);
    if (carPick) L.push(`static STREAMER_TAG_AREA:${P}_Area[${n * 2}];`);
    if (anyCp) L.push(`static STREAMER_TAG_CP:${P}_DCp[${n * 2}];`);
  } else {
    if (anyPick) L.push(`static ${P}_Pick[${n * 2}] = {-1, ...};`);
    if (anyCp) L.push(`// ${tr('O checkpoint que cada jogador vê (o lado), -1 = nenhum')}`, `static ${P}_Cp[MAX_PLAYERS] = {-1, ...};`);
  }
  if (tick) L.push(`static ${P}_Timer;`);
  if (anyFade) L.push(`static ${P}_Fade[MAX_PLAYERS], PlayerText:${P}_Box[MAX_PLAYERS];`);
  if (labels.length) L.push(`static ${dynamic ? 'STREAMER_TAG_3D_TEXT_LABEL:' : 'Text3D:'}${P}_Label[${labels.length}];`);
  const decl = L.join('\n');

  const pos = (side, i) => P + '_Pos' + `[${side} / 2][(${side} % 2) * 4${i ? ' + ' + i : ''}]`;
  const C = [];
  // Move
  C.push(`static ${P}_Move(playerid, from)`, '{');
  C.push(`    new d = from / 2, s = 1 - from % 2, inter = ${P}_Set[d][s * 2], world = ${P}_Set[d][s * 2 + 1];`);
  if (anyCar) C.push('    new veh = GetPlayerVehicleID(playerid), car = (veh && GetPlayerState(playerid) == PLAYER_STATE_DRIVER) ? 1 : 0;');
  C.push(`    new Float:a = ${P}_Pos[d][s * 4 + 3], Float:gap = ${P}_Gap[d][${anyCar ? 'car' : '0'}];`);
  C.push(`    new Float:x = ${P}_Pos[d][s * 4] - gap * floatsin(a, degrees), Float:y = ${P}_Pos[d][s * 4 + 1] + gap * floatcos(a, degrees), Float:z = ${P}_Pos[d][s * 4 + 2];`);
  if (anyCar) {
    C.push('    if (car)', '    {');
    C.push(`        // ${tr('quem está no veículo vai junto')}`);
    C.push('        for (new i = 0; i < MAX_PLAYERS; i++)', '        {', '            if (!IsPlayerInVehicle(i, veh)) continue;', '            SetPlayerInterior(i, inter);', '            SetPlayerVirtualWorld(i, world);', '        }');
    C.push('        LinkVehicleToInterior(veh, inter);', '        SetVehicleVirtualWorld(veh, world);', '        SetVehiclePos(veh, x, y, z + 1.0);', '        SetVehicleZAngle(veh, a);', '        PutPlayerInVehicle(playerid, veh, 0);', '    }', '    else', '    {');
  }
  const ind = anyCar ? '        ' : '    ';
  C.push(`${ind}SetPlayerInterior(playerid, inter);`, `${ind}SetPlayerVirtualWorld(playerid, world);`, `${ind}SetPlayerPos(playerid, x, y, z + 1.0);`, `${ind}SetPlayerFacingAngle(playerid, a);`);
  if (anyCar) C.push('    }');
  C.push('    SetCameraBehindPlayer(playerid);', '    return 1;', '}', '');
  // Fade
  if (anyFade) {
    C.push(`// ${tr('Tela escura: escurece, troca de lugar e clareia.')}`);
    C.push(`forward ${P}_Fading(playerid, step);`);
    C.push(`public ${P}_Fading(playerid, step)`, '{');
    C.push(`    if (!IsPlayerConnected(playerid) || !${P}_Fade[playerid]) return 0;`);
    C.push(`    if (step == 5) ${P}_Move(playerid, ${P}_Fade[playerid] - 1);`);
    C.push('    if (step >= 13)', '    {', `        PlayerTextDrawDestroy(playerid, ${P}_Box[playerid]);`, '        TogglePlayerControllable(playerid, true);', `        ${P}_Fade[playerid] = 0;`, '        return 1;', '    }');
    C.push('    new alpha = step < 5 ? (step + 1) * 51 : (step < 9 ? 255 : (13 - step) * 51);');
    C.push('#if defined _INC_open_mp', `    PlayerTextDrawBoxColour(playerid, ${P}_Box[playerid], alpha);`, '#else', `    PlayerTextDrawBoxColor(playerid, ${P}_Box[playerid], alpha);`, '#endif');
    C.push(`    PlayerTextDrawShow(playerid, ${P}_Box[playerid]);`);
    C.push(`    SetTimerEx("${P}_Fading", 60, false, "ii", playerid, step + 1);`, '    return 1;', '}', '');
    C.push(`static ${P}_FadeStart(playerid, from)`, '{');
    C.push(`    new PlayerText:td = CreatePlayerTextDraw(playerid, 0.0, 0.0, "_");`);
    C.push('    PlayerTextDrawLetterSize(playerid, td, 0.0, 50.0);', '    PlayerTextDrawTextSize(playerid, td, 640.0, 0.0);', '    PlayerTextDrawUseBox(playerid, td, true);');
    C.push(`    ${P}_Box[playerid] = td;`, `    ${P}_Fade[playerid] = from + 1;`, '    TogglePlayerControllable(playerid, false);', `    ${P}_Fading(playerid, 0);`, '    return 1;', '}', '');
  }
  // Go: the marker of a side takes the player to the other one
  C.push(`// ${tr('O marcador de um lado (porta * 2, + 1 para o de dentro) leva o jogador para o outro lado')}`);
  C.push(`static ${P}_Go(playerid, side)`, '{');
  C.push('    if (IsPlayerNPC(playerid)) return 0;');
  if (anyFade) C.push(`    if (${P}_Fade[playerid]) return 0;`);
  C.push('    new d = side / 2, s = side % 2;');
  C.push(`    if (GetPlayerInterior(playerid) != ${P}_Set[d][s * 2] || GetPlayerVirtualWorld(playerid) != ${P}_Set[d][s * 2 + 1]) return 0;`);
  C.push(`    // ${tr('a pé, ou dirigindo quando a porta deixa')}`);
  C.push(`    if (GetPlayerState(playerid) != PLAYER_STATE_ONFOOT && (${P}_Set[d][4] || GetPlayerState(playerid) != PLAYER_STATE_DRIVER)) return 0;`);
  const of = shared ? 'side/2' : 'd';
  if (shared) {
    C.push(`    if (!s) ${P}_Via[playerid] = d;`);
    C.push(`    else if (${P}_Room[d] == ${P}_Room[${P}_Via[playerid]]) side = ${P}_Via[playerid] * 2 + 1;`);
  }
  if (anyFade) C.push(`    if (${P}_Set[${of}][5]) ${P}_FadeStart(playerid, side);`, `    else ${P}_Move(playerid, side);`);
  else C.push(`    ${P}_Move(playerid, side);`);
  C.push('    return 1;', '}', '');
  // The callbacks
  const hooks = {};
  const find = (name, params, arr, arg, pre = []) => {
    C.push(`stock ${P}_${name}(${params})`, '{', ...pre);
    C.push(`    for (new side = 0; side < ${P}_N * 2; side++)`, '    {', `        if (${arr}[side] == ${arg}) return ${P}_Go(playerid, side);`, '    }', '    return 0;', '}', '');
  };
  if (dynamic && anyPick) { find('DynPickup', 'playerid, STREAMER_TAG_PICKUP:pickupid', `${P}_Pick`, 'pickupid'); hooks.OnPlayerPickUpDynamicPickup = [`${P}_DynPickup(playerid, pickupid);`]; }
  if (dynamic && carPick) {
    C.push(`// ${tr('A esfera do marcador leva os motoristas nas entradas que deixam passar de veículo')}`);
    find('EnterArea', 'playerid, STREAMER_TAG_AREA:areaid', `${P}_Area`, 'areaid', ['    if (GetPlayerState(playerid) != PLAYER_STATE_DRIVER) return 0;']);
    hooks.OnPlayerEnterDynamicArea = [`${P}_EnterArea(playerid, areaid);`];
  }
  if (dynamic && anyCp) { find('DynCP', 'playerid, STREAMER_TAG_CP:checkpointid', `${P}_DCp`, 'checkpointid'); hooks.OnPlayerEnterDynamicCP = [`${P}_DynCP(playerid, checkpointid);`]; }
  if (!dynamic && anyPick) { find('Pickup', 'playerid, pickupid', `${P}_Pick`, 'pickupid'); hooks.OnPlayerPickUpPickup = [`${P}_Pickup(playerid, pickupid);`]; }
  if (!dynamic && anyCp) {
    C.push(`stock ${P}_EnterCP(playerid)`, '{');
    C.push(`    new side = ${P}_Cp[playerid];`);
    C.push(`    // ${tr('o checkpoint pode ser de outro script')}`);
    C.push(`    if (side == -1 || !IsPlayerInRangeOfPoint(playerid, ${P}_Pos[side / 2][8] + 2.0, ${pos('side', 0)}, ${pos('side', 1)}, ${pos('side', 2)} + ${fl(DOOR_CP_Z)})) return 0;`);
    C.push(`    return ${P}_Go(playerid, side);`, '}', '');
    hooks.OnPlayerEnterCheckpoint = [`${P}_EnterCP(playerid);`];
  }
  if (tick) {
    C.push(`forward ${P}_Tick();`);
    C.push(`public ${P}_Tick()`, '{');
    C.push('    for (new i = 0; i < MAX_PLAYERS; i++)', '    {');
    C.push('        if (!IsPlayerConnected(i) || IsPlayerNPC(i))', '        {');
    if (anyCp) C.push(`            ${P}_Cp[i] = -1;`);
    C.push('            continue;', '        }');
    C.push('        new inter = GetPlayerInterior(i), world = GetPlayerVirtualWorld(i);');
    if (anyCp) {
      C.push('        new cp = -1, Float:best = 30.0, Float:dist;');
      C.push(`        for (new side = 0; side < ${P}_N * 2; side++)`, '        {');
      C.push(`            if (!${P}_Set[side / 2][6] || inter != ${P}_Set[side / 2][(side % 2) * 2] || world != ${P}_Set[side / 2][(side % 2) * 2 + 1]) continue;`);
      C.push(`            dist = GetPlayerDistanceFromPoint(i, ${pos('side', 0)}, ${pos('side', 1)}, ${pos('side', 2)});`);
      C.push('            if (dist < best)', '            {', '                best = dist;', '                cp = side;', '            }', '        }');
      C.push(`        if (cp != ${P}_Cp[i])`, '        {');
      C.push('            if (cp == -1) DisablePlayerCheckpoint(i);');
      C.push(`            else SetPlayerCheckpoint(i, ${pos('cp', 0)}, ${pos('cp', 1)}, ${pos('cp', 2)} + ${fl(DOOR_CP_Z)}, ${P}_Pos[cp / 2][8]);`);
      C.push(`            ${P}_Cp[i] = cp;`, '        }');
    }
    if (carPick) {
      C.push('        if (GetPlayerState(i) != PLAYER_STATE_DRIVER) continue;');
      C.push(`        for (new side = 0; side < ${P}_N * 2; side++)`, '        {');
      C.push(`            if (${P}_Set[side / 2][6] || ${P}_Set[side / 2][4] || inter != ${P}_Set[side / 2][(side % 2) * 2] || world != ${P}_Set[side / 2][(side % 2) * 2 + 1]) continue;`);
      C.push(`            if (IsPlayerInRangeOfPoint(i, ${fl(DOOR_CAR_R)}, ${pos('side', 0)}, ${pos('side', 1)}, ${pos('side', 2)}) && ${P}_Go(i, side)) break;`);
      C.push('        }');
    }
    C.push('    }', '    return 1;', '}', '');
  }
  // Start / Stop
  C.push(`stock ${P}_Start()`, '{');
  for (const sd of sides) {
    const i = sd.k * 2 + sd.s, at = sd.at;
    if (isCp(sd.x)) {
      if (dynamic) C.push(`    ${P}_DCp[${i}] = CreateDynamicCP(${fl(at.x)}, ${fl(at.y)}, ${fl(at.z + DOOR_CP_Z)}, ${fl(doorCpSize(sd.x.cpSize))}, ${sd.world}, ${sd.inter});`);
      continue;
    }
    const pz = fl(at.z + DOOR_PICKUP_Z + doorHeight(sd.x.pickupZ));
    if (dynamic) {
      C.push(`    ${P}_Pick[${i}] = CreateDynamicPickup(${sd.x.model | 0}, 1, ${fl(at.x)}, ${fl(at.y)}, ${pz}, ${sd.world}, ${sd.inter});`);
      if (!sd.x.onFoot) C.push(`    ${P}_Area[${i}] = CreateDynamicSphere(${fl(at.x)}, ${fl(at.y)}, ${fl(at.z)}, ${fl(DOOR_CAR_R)}, ${sd.world}, ${sd.inter});`);
    } else C.push(`    ${P}_Pick[${i}] = CreatePickup(${sd.x.model | 0}, 1, ${fl(at.x)}, ${fl(at.y)}, ${pz}, ${sd.world});`);
  }
  labels.forEach((sd, k) => {
    const text = pawnStr(sd.text, true), at = sd.at;
    const lz = fl(at.z + DOOR_LABEL_Z + doorHeight(sd.x.labelZ));
    if (dynamic) C.push(`    ${P}_Label[${k}] = CreateDynamic3DTextLabel("${text}", 0xFFD54FFF, ${fl(at.x)}, ${fl(at.y)}, ${lz}, 15.0, INVALID_PLAYER_ID, INVALID_VEHICLE_ID, 0, ${sd.world}, ${sd.inter});`);
    else C.push(`    ${P}_Label[${k}] = Create3DTextLabel("${text}", 0xFFD54FFF, ${fl(at.x)}, ${fl(at.y)}, ${lz}, 15.0, ${sd.world}, false);`);
  });
  if (tick) C.push(`    ${P}_Timer = SetTimer("${P}_Tick", 250, true);`);
  C.push('    return 1;', '}', '');
  C.push(`stock ${P}_Stop()`, '{');
  if (tick) C.push(`    KillTimer(${P}_Timer);`);
  if (dynamic || anyPick) {
    C.push(`    for (new side = 0; side < ${P}_N * 2; side++)`, '    {');
    if (dynamic && anyPick) C.push(`        if (${P}_Pick[side]) DestroyDynamicPickup(${P}_Pick[side]);`);
    if (dynamic && carPick) C.push(`        if (${P}_Area[side]) DestroyDynamicArea(${P}_Area[side]);`);
    if (dynamic && anyCp) C.push(`        if (${P}_DCp[side]) DestroyDynamicCP(${P}_DCp[side]);`);
    if (!dynamic) C.push(`        if (${P}_Pick[side] != -1) DestroyPickup(${P}_Pick[side]);`, `        ${P}_Pick[side] = -1;`);
    C.push('    }');
  }
  if (labels.length) C.push(`    for (new k = 0; k < sizeof ${P}_Label; k++) ${dynamic ? 'DestroyDynamic3DTextLabel' : 'Delete3DTextLabel'}(${P}_Label[k]);`);
  if ((anyCp && !dynamic) || anyFade) {
    C.push('    for (new i = 0; i < MAX_PLAYERS; i++)', '    {');
    if (anyCp && !dynamic) C.push(`        if (${P}_Cp[i] != -1) DisablePlayerCheckpoint(i);`, `        ${P}_Cp[i] = -1;`);
    if (anyFade) C.push(`        if (!${P}_Fade[i]) continue;`, `        PlayerTextDrawDestroy(i, ${P}_Box[i]);`, '        TogglePlayerControllable(i, true);', `        ${P}_Fade[i] = 0;`);
    C.push('    }');
  }
  C.push('    return 1;', '}');
  return { decl, code: C.join('\n'), init: [`${P}_Start();`], exit: [`${P}_Stop();`], hooks };
}

// The doors of an exported Pawn (doorPart), for the import: <prefix>_Pos and <prefix>_Set give the places and the settings, the
// comment after each row the name, <prefix>_Start the model and the height of the pickups and the 3D texts with their height.
// source: the code with its comments
export function importDoors(source) {
  const out = [];
  const rows = (body) => [...body.matchAll(/\{([^{}]*)\}[ \t,]*(?:\/\/[ \t]*([^\r\n]*))?/g)].map(r => ({ v: r[1].split(',').map(x => +x.trim() || 0), name: (r[2] || '').trim() }));
  for (const m of source.matchAll(/\bFloat:(\w+)_Pos\s*\[\s*\d+\s*\]\s*\[\s*9\s*\]\s*=\s*\{([\s\S]*?)\}\s*;/g)) {
    const P = m[1], pos = rows(m[2]);
    const setM = new RegExp(`\\b${P}_Set\\s*\\[\\s*\\d+\\s*\\]\\s*\\[\\s*7\\s*\\]\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*;`).exec(source);
    const set = setM ? rows(setM[1]) : [];
    const doors = pos.map((r, k) => {
      const v = r.v, s = (set[k]?.v || []).map(x => x | 0);
      return { name: r.name || `ENT_${String(k + 1).padStart(2, '0')}`, out: { x: v[0], y: v[1], z: v[2], rot: v[3] }, in: { x: v[4], y: v[5], z: v[6], rot: v[7] },
        interior: s[2] || 0,
        mp: { marker: s[6] ? 'checkpoint' : 'pickup', cpSize: doorCpSize(v[8]), outInterior: s[0] || 0, outWorld: s[1] || 0, inWorld: s[3] || 0, onFoot: s[4] !== 0, fade: s[5] === 1, label: false, labelOut: '', labelIn: '' } };
    });
    // The pickup of a side (door * 2, + 1 inside) gives the model and the height of the pickup (the feet + 0.5 + pickupZ)
    const num = '\\s*,\\s*(-?[\\d.]+)';
    for (const p of source.matchAll(new RegExp(`\\b${P}_Pick\\s*\\[\\s*(\\d+)\\s*\\]\\s*=\\s*Create(?:Dynamic)?Pickup\\s*\\(\\s*(\\d+)\\s*,\\s*\\d+${num}${num}${num}`, 'g'))) {
      const i = +p[1], d = doors[i >> 1];
      if (!d) continue;
      d.mp.model = +p[2];
      if (!('pickupZ' in d.mp)) d.mp.pickupZ = doorHeight(+p[5] - d[i % 2 ? 'in' : 'out'].z - DOOR_PICKUP_Z);
    }
    // A 3D text goes to the side it stands over (the nearest one across, the height closest to the feet + 1.3), and gives labelZ
    for (const l of source.matchAll(new RegExp(`\\b${P}_Label\\s*\\[\\s*\\d+\\s*\\]\\s*=\\s*Create(?:Dynamic)?3DTextLabel\\s*\\(\\s*("(?:[^"\\\\]|\\\\.)*")\\s*,\\s*[^,]+${num}${num}${num}`, 'g'))) {
      const x = +l[2], y = +l[3], z = +l[4] - DOOR_LABEL_Z;
      let best = null, bestD = Infinity;
      for (const d of doors) for (const side of ['out', 'in']) {
        const a = d[side], across = Math.hypot(a.x - x, a.y - y), up = Math.abs(a.z - z);
        if (across > 1 || up > 10.05) continue;
        const dist = across * 100 + up;
        if (dist < bestD) { bestD = dist; best = { d, side }; }
      }
      if (!best) continue;
      best.d.mp.label = true;
      best.d.mp[best.side === 'out' ? 'labelOut' : 'labelIn'] = decodePawnString(l[1]);
      if (!('labelZ' in best.d.mp)) best.d.mp.labelZ = doorHeight(z - best.d[best.side].z);
    }
    out.push(...doors);
  }
  return out;
}

// Where the functions of the door systems are (<prefix>_Start, _Go...): the import skips them, the pickups, 3D texts, checkpoints
// and TextDraws they create are the doors' own (they come back as the doors, importDoors). masked: the code without comments
export function doorSpans(masked) {
  const prefixes = [...masked.matchAll(/\bFloat:(\w+)_Pos\s*\[\s*\d+\s*\]\s*\[\s*9\s*\]/g)].map(m => m[1] + '_');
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

// The prefix of the doors of a map: Door_<map id>. The longest name is <prefix>_FadeStart, and the compiler keeps 31 letters of a name
export const doorPrefix = (id) => `Door_${String(id || 'Mapa').slice(0, 16).replace(/_+$/, '') || 'Mapa'}`;

// ---------------------------------------------------------------------------  the whole script
// kind: 'fs' (filterscript) or 'inc' (include for a gamemode or a filterscript: it hooks the callbacks, nothing else to call)
export function assembleScript(parts, { kind = 'fs', head = [] } = {}) {
  parts = parts.filter(Boolean);
  const L = ['// ================================================================', ...head.map(h => (h ? '// ' + h : '//')), '// ================================================================', ''];
  if (kind === 'inc') L.push('#if defined _samapstudio_races_included', '    #endinput', '#endif', '#define _samapstudio_races_included', '');
  else L.push('#define FILTERSCRIPT', '');
  L.push(...INCLUDES, '');
  for (const p of parts) L.push(p.decl, '');
  for (const p of parts) L.push(p.code, '');
  const init = [...parts.flatMap(p => p.early || []), ...parts.flatMap(p => p.init)], exit = parts.flatMap(p => p.exit);
  if (kind === 'fs') {
    L.push('public OnFilterScriptInit()', '{', ...body(init), '    return 1;', '}', '');
    L.push('public OnFilterScriptExit()', '{', ...body(exit), '    return 1;', '}', '');
    L.push(...fsCallbacks(parts));
    while (L[L.length - 1] === '') L.pop();
    return whole(L);
  }
  L.push(...incHooks(parts, 'MsRc_H', { init, exit }));
  while (L[L.length - 1] === '') L.pop();
  return whole(L);
}
const whole = (lines) => lines.join('\n').split('\n').map(safeNote).join('\n') + '\n';

// The races of the project as a filterscript or an include (null when no race has two points). ansi: the file is saved in ANSI
export function raceScript(project, { kind = 'fs', fileName = 'races', groundZ = null, ansi = false } = {}) {
  return inPawnLanguage(() => {
    const part = racePart(project, { groundZ });
    if (!part) return null;
    const date = pawnDate();
    const head = [tr('Corridas: {0}', project.name), tr('Gerado pelo SA Map Studio em {0}', date), ''];
    if (kind === 'fs') head.push(tr('Carregue com: loadfs {0}. No jogo: {1}', fileName, part.cmds.join(', ')));
    else head.push(tr('Como usar: #include "{0}" no gamemode, depois de {1} ou {2}.', `${fileName}.inc`, '<open.mp>', '<a_samp>'), tr('Ele se liga sozinho aos callbacks. No jogo: {0}', part.cmds.join(', ')));
    return assembleScript([part], { kind, head });
  }, { ansi });
}

// What the test server loads beside its gamemode: the races (with their lines in /help), the doors and the areas of the open project
// (without the Streamer, which the test server may not have)
export function testScript(project, { groundZ = null } = {}) {
  const parts = [racePart(project, { groundZ, help: true }), project.mode === 'sp' ? null : doorPart(project, 'Door_Test'), areaTestPart(project)].filter(Boolean);
  return parts.length ? assembleScript(parts, { kind: 'fs', head: [['SA Map Studio', tr('corridas, entradas e áreas do teste')].join(': ')] }) : '';
}
