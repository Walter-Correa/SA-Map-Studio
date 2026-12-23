// SPDX-License-Identifier: MPL-2.0
// Pawn of the races in Multiplayer: the part (declarations, code, callbacks) that gameScripts.js assembles as a filterscript,
// an include or the script of the test server. In the game everything goes through /race (dialogs): the list of the races, one
// race with what the player can do there (join, leave, start it, manage it) and all about it. Whoever starts a race manages it
// until it ends or is cancelled: start now, cancel, and up to the start every setting but the points and the starting grid (those
// are the editor's). The settings go back to the editor's when the race ends. Times are kept and compared in milliseconds.
import { racePoints, raceGrid, pointAir } from '../world/checkpoints.js';
import { racePrizeEmpty } from './project.js';
import { WEAPONS, AMMO_WEAPONS } from '../world/spWeapons.js';
import { tFallback } from '../ui/i18n.js';
import { tr, latin1, fill, chat, game, pawnStr, fl } from './pawnText.js';
import { ascii } from '../formats/cleo.js';

// The races that can run: two points at least (a circuit needs three; with two it is a sprint)
export function raceList(project) {
  return (project.races || []).map(race => ({ race, pts: racePoints(project.checkpoints || [], race) })).filter(e => e.pts.length >= 2);
}

// A chat text that is the format of format(): its %s and %d stay (pawnStr drops every %, for the texts that are not formats)
const fmtStr = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// What a prize is, in the chat: "$1000, +5 score, health +50, armour +50, Desert Eagle (100)"
export function prizeText(p, say = chat) {
  const out = [];
  if (p.money) out.push(`$${p.money}`);
  if (p.score) out.push(say('+{0} de score', p.score));
  if (p.health) out.push(say('Vida +{0}', p.health));
  if (p.armour) out.push(say('Colete +{0}', p.armour));
  const w = p.weapon && WEAPONS.find(x => x.id === p.weapon);
  if (w) out.push(AMMO_WEAPONS.includes(w.id) ? `${say(w.name)} (${p.ammo})` : say(w.name));
  return out.join(', ');
}

// The prizes that count: up to the last place that has one (places past the grid never finish)
export function racePrizes(race, places = race.gridCount) {
  const list = (race.prizes || []).slice(0, places);
  while (list.length && racePrizeEmpty(list[list.length - 1])) list.pop();
  return list;
}

// The category of a race (0 land, 1 air, 2 sea) and the seconds before the start when someone starts it with /race (startWait)
const RACE_KINDS = { land: 0, air: 1, sea: 2 };
const raceKind = (race) => RACE_KINDS[race.category] ?? 0;
const raceWait = (race) => (race.startWait == null || race.startWait === '' || !Number.isFinite(+race.startWait) ? 30 : Math.max(0, Math.min(600, Math.round(+race.startWait))));
// The names of the vehicles in the game, 400 to 611 (the game data has only short keys, as INFERNU); _ is a space
const VEHICLE_NAMES = ('Landstalker|Bravura|Buffalo|Linerunner|Perennial|Sentinel|Dumper|Firetruck|Trashmaster|Stretch|Manana|Infernus|Voodoo|'
  + 'Pony|Mule|Cheetah|Ambulance|Leviathan|Moonbeam|Esperanto|Taxi|Washington|Bobcat|Mr_Whoopee|BF_Injection|Hunter|Premier|Enforcer|'
  + 'Securicar|Banshee|Predator|Bus|Rhino|Barracks|Hotknife|Article_Trailer|Previon|Coach|Cabbie|Stallion|Rumpo|RC_Bandit|Romero|Packer|'
  + 'Monster|Admiral|Squalo|Seasparrow|Pizzaboy|Tram|Article_Trailer_2|Turismo|Speeder|Reefer|Tropic|Flatbed|Yankee|Caddy|Solair|'
  + 'Berkley\'s_RC_Van|Skimmer|PCJ-600|Faggio|Freeway|RC_Baron|RC_Raider|Glendale|Oceanic|Sanchez|Sparrow|Patriot|Quad|Coastguard|Dinghy|'
  + 'Hermes|Sabre|Rustler|ZR-350|Walton|Regina|Comet|BMX|Burrito|Camper|Marquis|Baggage|Dozer|Maverick|News_Chopper|Rancher|FBI_Rancher|'
  + 'Virgo|Greenwood|Jetmax|Hotring|Sandking|Blista_Compact|Police_Maverick|Boxville|Benson|Mesa|RC_Goblin|Hotring_Racer_A|'
  + 'Hotring_Racer_B|Bloodring_Banger|Rancher|Super_GT|Elegant|Journey|Bike|Mountain_Bike|Beagle|Cropdust|Stuntplane|Tanker|Roadtrain|'
  + 'Nebula|Majestic|Buccaneer|Shamal|Hydra|FCR-900|NRG-500|HPV1000|Cement_Truck|Tow_Truck|Fortune|Cadrona|FBI_Truck|Willard|Forklift|'
  + 'Tractor|Combine|Feltzer|Remington|Slamvan|Blade|Freight|Streak|Vortex|Vincent|Bullet|Clover|Sadler|Firetruck_LA|Hustler|Intruder|'
  + 'Primo|Cargobob|Tampa|Sunrise|Merit|Utility|Nevada|Yosemite|Windsor|Monster_A|Monster_B|Uranus|Jester|Sultan|Stratum|Elegy|'
  + 'Raindance|RC_Tiger|Flash|Tahoma|Savanna|Bandito|Freight_Flat|Streak_Carriage|Kart|Mower|Duneride|Sweeper|Broadway|Tornado|AT-400|'
  + 'DFT-30|Huntley|Stafford|BF-400|Newsvan|Tug|Article_Trailer_3|Emperor|Wayfarer|Euros|Hotdog|Club|Freight_Carriage|Article_Trailer_3|'
  + 'Andromada|Dodo|RC_Cam|Launch|Police_Car_(LSPD)|Police_Car_(SFPD)|Police_Car_(LVPD)|Police_Ranger|Picador|S.W.A.T._Van|Alpha|Phoenix|'
  + 'Glendale|Sadler|Luggage_Trailer_A|Luggage_Trailer_B|Stair_Trailer|Boxville|Farm_Plow|Utility_Trailer').split('|').map(n => n.replace(/_/g, ' '));
// The vehicles that take no nitro (component 1010; the game puts it only on cars): bicycles, motorbikes and the quad, boats, planes
// and the Vortex, helicopters, the remote control ones, trains and trailers
const NO_NITRO = [417, 425, 430, 435, 441, 446, 447, 448, 449, 450, 452, 453, 454, 460, 461, 462, 463, 464, 465, 468, 469, 471, 472, 473,
  476, 481, 484, 487, 488, 493, 497, 501, 509, 510, 511, 512, 513, 519, 520, 521, 522, 523, 537, 538, 539, 548, 553, 563, 564, 569, 570,
  577, 581, 584, 586, 590, 591, 592, 593, 594, 595, 606, 607, 608, 610, 611];
// The items of a Pawn array, a few per line (the SA-MP compiler reads lines of 511 characters at most)
const wrap = (items, per) => {
  const out = [];
  for (let i = 0; i < items.length; i += per) out.push('    ' + items.slice(i, i + per).join(', '));
  return out.join(',\n');
};

// A comment longer than a line of the SA-MP compiler (511 bytes; a letter takes 2 or 3 bytes in UTF-8) goes on more lines, above
// the code it was beside
const LINE_BYTES = 400;
const utf8 = new TextEncoder();
const fitLines = (text) => text.split('\n').flatMap(line => {
  const at = line.indexOf('// ');
  if (utf8.encode(line).length <= LINE_BYTES || at < 0 || (line.slice(0, at).match(/"/g) || []).length % 2) return [line];
  const indent = line.match(/^\s*/)[0], code = line.slice(0, at).trimEnd(), out = [];
  let cur = '';
  for (const word of line.slice(at + 3).split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && utf8.encode(`${indent}// ${next}`).length > LINE_BYTES) {
      out.push(`${indent}// ${cur}`);
      cur = word;
    } else cur = next;
  }
  if (cur) out.push(`${indent}// ${cur}`);
  return code.trim() ? [...out, code] : out;
}).join('\n');

// ---------------------------------------------------------------------------  races
const raceHooks = () => ({
  OnPlayerSpawn: ['MsRc_Spawn(playerid);'],
  OnPlayerDisconnect: ['MsRc_Quit(playerid);'],
  OnPlayerCommandText: ['if (MsRc_Command(playerid, cmdtext)) return 1;'],
  OnDialogResponse: ['if (MsRc_Dialog(playerid, dialogid, response, listitem, inputtext)) return 1;'],
  OnPlayerEnterRaceCheckpoint: ['if (MsRc_Reached(playerid)) return 1;'],
  OnPlayerDeath: ['MsRc_Died(playerid);'],
  OnVehicleDamageStatusUpdate: ['MsRc_Dented(vehicleid, playerid);'],
});

// groundZ(x, y, z): the ground under a place of the starting grid (null when unknown). help: the line of /help (test server)
export function racePart(project, { groundZ = null, help = false } = {}) {
  const list = raceList(project);
  if (!list.length) return null;
  const rows = [], pts = [], air = [], seats = [], names = [], prizes = [];
  list.forEach(({ race, pts: p }, k) => {
    const loop = race.mode === 'circuit' && p.length > 2;
    const g = raceGrid(race, p, groundZ);
    const won = racePrizes(race, g.length);
    rows.push(`    {${pts.length}, ${p.length}, ${loop ? 1 : 0}, ${loop ? race.laps : 1}, ${seats.length}, ${g.length}, ${race.gridModel}, ${race.world}, ${race.timeLimit}, ${Math.min(race.endAfter, g.length)}, ${race.endTime}, ${raceKind(race)}, ${raceWait(race)}, ${Math.max(0, Math.min(60, race.ghostStart | 0))}, ${race.ghostAll ? 1 : 0}, ${race.backToStart !== false ? 1 : 0}, ${raceKind(race) === 0 && race.nitro ? 1 : 0}, ${race.intro !== false ? 1 : 0}, ${race.god ? 1 : 0}}`);
    for (const c of p) { pts.push(`    {${fl(c.x)}, ${fl(c.y)}, ${fl(c.z)}, ${fl(c.size)}}`); air.push(pointAir(c) ? 1 : 0); }
    g.forEach((s, i) => {
      seats.push(`    {${fl(s.x)}, ${fl(s.y)}, ${fl(s.z)}, ${fl(s.angle)}}`);
      const z = won[i];
      prizes.push(z && !racePrizeEmpty(z) ? `    {${z.money}, ${z.score}, ${z.health}, ${z.armour}, ${z.weapon}, ${z.weapon ? z.ammo : 0}}` : '    {0, 0, 0, 0, 0, 0}');
    });
    const name = latin1(race.name) && race.name.trim() ? race.name : fill(tFallback('Corrida {0}'), [k + 1]);
    names.push(`"${pawnStr(name)}"`);
  });
  const S = (key, ...a) => fmtStr(chat(key, ...a));   // a chat text that is a format (keeps its %s and %d)
  const D = (key) => pawnStr(chat(key));             // a chat or dialog text that is not a format
  const G = (key) => pawnStr(ascii(game(key)));   // the game's fonts have no accents: Posição would show as Posi o
  const weapons = Array.from({ length: 47 }, (_, id) => { const w = WEAPONS.find(x => x.id === id); return `"${w ? pawnStr(chat(w.name)) : ''}"`; });
  const ammo = Array.from({ length: 47 }, (_, id) => (AMMO_WEAPONS.includes(id) ? 1 : 0));
  const vehicles = VEHICLE_NAMES.map(n => `"${pawnStr(n)}"`);
  const decl = `#define MSRC_RACES        ${list.length}
#define MSRC_COLOR        0xF0A630FF
#define MSRC_DIALOG       27180       // ${tr('primeiro id dos diálogos das corridas (elas usam 9 ids a partir dele): mude se o gamemode já usa esses ids')}
#define MSRC_NO_HUD       (PlayerText:0xFFFF)
#define MSRC_GOD_HP       10000.0     // ${tr('vida do veículo de um corredor no modo deus (a normal vai até 1000)')}

// ${tr('Primeiro ponto, pontos, circuito, voltas, primeira vaga da grade, vagas, veículo (0 = nenhum definido), mundo virtual, duração em segundos (0 = sem limite), chegadas que abrem o prazo final, prazo final em segundos, categoria (0 terrestre, 1 aérea, 2 marítima), espera até a largada em segundos')}
// ${tr('Sem colisão entre veículos: segundos depois da largada (0 = com colisão) e na corrida toda (1 = sim)')}
// ${tr('Volta para a largada no fim (1 = sim) e nitro nos veículos dos corredores (1 = sim, só na terrestre)')}
// ${tr('Apresentação com a câmera antes da contagem (1 = sim) e modo deus na corrida (1 = sim)')}
enum E_MSRC_RACE { rcFirst, rcCount, rcLoop, rcLaps, rcGridFirst, rcGridCount, rcModel, rcWorld, rcLimit, rcEndAfter, rcEndTime, rcKind, rcWait, rcGhost, rcGhostAll, rcBack, rcNitro, rcIntro, rcGod }
static const MsRc_Def[MSRC_RACES][E_MSRC_RACE] = {
${rows.join(',\n')}
};
// ${tr('A configuração de cada corrida agora: a do editor, que o gerenciador muda até a largada (ela volta à do editor quando a corrida acaba)')}
static MsRc_Race[MSRC_RACES][E_MSRC_RACE];
static const MsRc_Name[MSRC_RACES][] = {
${wrap(names, 4)}
};
static const MsRc_Kind[3][] = { "${D('Terrestre')}", "${D('Aérea')}", "${D('Marítima')}" };
// ${tr('Pontos (X, Y, Z, tamanho); o primeiro de cada corrida é a largada')}
static const Float:MsRc_Pt[${pts.length}][4] = {
${pts.join(',\n')}
};
static const MsRc_Air[${air.length}] = {
${wrap(air, 30)}
};
// ${tr('Grade de largada (X, Y, Z, ângulo)')}
static const Float:MsRc_Grid[${seats.length}][4] = {
${seats.join(',\n')}
};
// ${tr('Prêmio de cada lugar (dinheiro, score, vida, colete, arma, munição): uma linha por vaga da grade, na ordem dos lugares')}
enum E_MSRC_PRIZE { pzMoney, pzScore, pzHealth, pzArmour, pzWeapon, pzAmmo }
static const MsRc_PrizeDef[${seats.length}][E_MSRC_PRIZE] = {
${prizes.join(',\n')}
};
static MsRc_Prize[${seats.length}][E_MSRC_PRIZE];
// ${tr('Nomes das armas (pelo id) e as que têm munição')}
static const MsRc_Weapon[47][] = {
${wrap(weapons, 6)}
};
static const MsRc_HasAmmo[47] = {
${wrap(ammo, 24)}
};
// ${tr('Nomes dos veículos (modelo - 400)')}
static const MsRc_VName[212][] = {
${wrap(vehicles, 8)}
};
static const MsRc_Mark[] = {300, 120, 60, 30, 10};   // ${tr('segundos antes da largada em que o chat avisa todos')}
static const MsRc_Cut[] = {2300, 4400, 7000};       // ${tr('fim de cada movimento da câmera na apresentação da largada, em milissegundos')}

static MsRc_State[MSRC_RACES], MsRc_At[MSRC_RACES], MsRc_Beat[MSRC_RACES], MsRc_Start[MSRC_RACES], MsRc_Placed[MSRC_RACES], MsRc_Said[MSRC_RACES];
static MsRc_Boss[MSRC_RACES], bool:MsRc_Free[MSRC_RACES], MsRc_GhostAt[MSRC_RACES], MsRc_Shot[MSRC_RACES], MsRc_IntroAt[MSRC_RACES], MsRc_Timer;
static MsRc_Rec[MSRC_RACES], MsRc_RecName[MSRC_RACES][MAX_PLAYER_NAME + 1];
static MsRc_In[MAX_PLAYERS] = {-1, ...}, MsRc_Seat[MAX_PLAYERS], MsRc_Next[MAX_PLAYERS], MsRc_LapAt[MAX_PLAYERS], MsRc_Best[MAX_PLAYERS], MsRc_Time[MAX_PLAYERS];
static MsRc_Place[MAX_PLAYERS], MsRc_Car[MAX_PLAYERS] = {INVALID_VEHICLE_ID, ...}, MsRc_World[MAX_PLAYERS], Float:MsRc_Dist[MAX_PLAYERS];
static bool:MsRc_Hit[MAX_PLAYERS], MsRc_HitAt[MAX_PLAYERS], bool:MsRc_Board[MAX_PLAYERS], MsRc_BoardAt[MAX_PLAYERS], bool:MsRc_Told[MAX_PLAYERS];
static MsRc_Held[MAX_PLAYERS], MsRc_Own[MAX_PLAYERS], bool:MsRc_Ghosted[MAX_PLAYERS], MsRc_Nos[MAX_PLAYERS], bool:MsRc_Cam[MAX_PLAYERS], bool:MsRc_Dead[MAX_PLAYERS];
static bool:MsRc_Godded[MAX_PLAYERS], Float:MsRc_Hp[MAX_PLAYERS], Float:MsRc_CarHp[MAX_PLAYERS], MsRc_Dent[MAX_PLAYERS][4];
static PlayerText:MsRc_Hud[MAX_PLAYERS] = {MSRC_NO_HUD, ...};
// ${tr('O diálogo aberto de cada jogador (id, corrida, linhas ou valor, lugar do prêmio), o que faz cada linha das listas e o texto dos diálogos')}
static MsRc_Menu[MAX_PLAYERS][4], MsRc_Item[MAX_PLAYERS][18], MsRc_Text[4096];`;

  const tdLook = (td, align, font, colour, back) => `#if defined _INC_open_mp
    PlayerTextDrawAlignment(playerid, ${td}, TEXT_DRAW_ALIGN:${align});
    PlayerTextDrawFont(playerid, ${td}, TEXT_DRAW_FONT:${font});
    PlayerTextDrawColour(playerid, ${td}, ${colour});
    PlayerTextDrawBackgroundColour(playerid, ${td}, ${back});
#else
    PlayerTextDrawAlignment(playerid, ${td}, ${align});
    PlayerTextDrawFont(playerid, ${td}, ${font});
    PlayerTextDrawColor(playerid, ${td}, ${colour});
    PlayerTextDrawBackgroundColor(playerid, ${td}, ${back});
#endif`;

  const code = `forward MsRc_Tick();

// ${tr('O ponto do alvo t (largada fora: no circuito a volta termina no primeiro ponto)')}
static MsRc_Point(r, t)
{
    new n = MsRc_Race[r][rcCount];
    if (!MsRc_Race[r][rcLoop]) return MsRc_Race[r][rcFirst] + t + 1;
    return MsRc_Race[r][rcFirst] + (t % n + 1) % n;
}

static MsRc_Targets(r)
{
    if (!MsRc_Race[r][rcLoop]) return MsRc_Race[r][rcCount] - 1;
    return MsRc_Race[r][rcCount] * MsRc_Race[r][rcLaps];
}

// ${tr('Um tempo em milissegundos como mm:ss.mmm')}
static MsRc_TimeText(ms, out[], size = sizeof (out))
{
    format(out, size, "%02d:%02d.%03d", ms / 60000, (ms / 1000) % 60, ms % 1000);
}

static MsRc_Clock(s, out[], size = sizeof (out))
{
    if (s) format(out, size, "%d:%02d", s / 60, s % 60);
    else format(out, size, "${D('Sem limite')}");
}

static MsRc_Racers(r, bool:running)
{
    new k = 0;
    for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r && (!running || !MsRc_Time[i])) k++;
    return k;
}

static MsRc_Tell(r, const msg[], except = INVALID_PLAYER_ID)
{
    for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r && i != except) SendClientMessage(i, MSRC_COLOR, msg);
}

// ${tr('O fim da corrida passa para o momento at, se ele vem antes do fim que ela já tem')}
static MsRc_Deadline(r, at)
{
    if (!at) at = 1;
    if (!MsRc_At[r] || at - MsRc_At[r] < 0) MsRc_At[r] = at;
}

static MsRc_ShowPoint(playerid)
{
    new r = MsRc_In[playerid], t = MsRc_Next[playerid], p = MsRc_Point(r, t), q = p, type;
    if (t + 1 >= MsRc_Targets(r)) type = MsRc_Air[p] ? 4 : 1;
    else
    {
        q = MsRc_Point(r, t + 1);
        type = MsRc_Air[p] ? 3 : 0;
    }
#if defined _INC_open_mp
    SetPlayerRaceCheckpoint(playerid, CP_TYPE:type, MsRc_Pt[p][0], MsRc_Pt[p][1], MsRc_Pt[p][2], MsRc_Pt[q][0], MsRc_Pt[q][1], MsRc_Pt[q][2], MsRc_Pt[p][3]);
#else
    SetPlayerRaceCheckpoint(playerid, type, MsRc_Pt[p][0], MsRc_Pt[p][1], MsRc_Pt[p][2], MsRc_Pt[q][0], MsRc_Pt[q][1], MsRc_Pt[q][2], MsRc_Pt[p][3]);
#endif
}

// ${tr('O veículo da corrida. Sem um definido: na aérea um Stuntplane, na marítima um Squalo, na terrestre o do jogador (ou a pé)')}
static MsRc_Model(r)
{
    if (MsRc_Race[r][rcModel]) return MsRc_Race[r][rcModel];
    if (MsRc_Race[r][rcKind] == 1) return 513;
    if (MsRc_Race[r][rcKind] == 2) return 446;
    return 0;
}

static MsRc_VehText(r, out[], size = sizeof (out))
{
    new m = MsRc_Model(r);
    if (!m) format(out, size, "${D('O do jogador (ou a pé)')}");
    else if (MsRc_VName[m - 400][0]) format(out, size, "%s (%d)", MsRc_VName[m - 400], m);
    else format(out, size, "%d", m);
}

static MsRc_Add(out[], const part[], size)
{
    if (out[0]) strcat(out, ", ", size);
    strcat(out, part, size);
}

static MsRc_PrizeText(k, out[], size = sizeof (out))
{
    new part[64], w = MsRc_Prize[k][pzWeapon];
    out[0] = EOS;
    if (MsRc_Prize[k][pzMoney])
    {
        format(part, sizeof part, "$%d", MsRc_Prize[k][pzMoney]);
        MsRc_Add(out, part, size);
    }
    if (MsRc_Prize[k][pzScore])
    {
        format(part, sizeof part, "${S('+{0} de score', '%d')}", MsRc_Prize[k][pzScore]);
        MsRc_Add(out, part, size);
    }
    if (MsRc_Prize[k][pzHealth])
    {
        format(part, sizeof part, "${S('Vida +{0}', '%d')}", MsRc_Prize[k][pzHealth]);
        MsRc_Add(out, part, size);
    }
    if (MsRc_Prize[k][pzArmour])
    {
        format(part, sizeof part, "${S('Colete +{0}', '%d')}", MsRc_Prize[k][pzArmour]);
        MsRc_Add(out, part, size);
    }
    if (w)
    {
        if (MsRc_HasAmmo[w]) format(part, sizeof part, "%s (%d)", MsRc_Weapon[w], MsRc_Prize[k][pzAmmo]);
        else format(part, sizeof part, "%s", MsRc_Weapon[w]);
        MsRc_Add(out, part, size);
    }
}

// ${tr('Dá ao jogador o prêmio do lugar em que ele chegou')}
static MsRc_Give(playerid, r, place)
{
    new k = MsRc_Race[r][rcGridFirst] + place - 1, Float:v, msg[144], text[112];
    if (place < 1 || place > MsRc_Race[r][rcGridCount]) return;
    MsRc_PrizeText(k, text);
    if (!text[0]) return;
    if (MsRc_Prize[k][pzMoney]) GivePlayerMoney(playerid, MsRc_Prize[k][pzMoney]);
    if (MsRc_Prize[k][pzScore]) SetPlayerScore(playerid, GetPlayerScore(playerid) + MsRc_Prize[k][pzScore]);
    if (MsRc_Prize[k][pzHealth])
    {
        // ${tr('no modo deus a vida de verdade está guardada e volta quando ele sai da corrida: é ela que aumenta')}
        if (MsRc_Godded[playerid]) v = MsRc_Hp[playerid];
        else GetPlayerHealth(playerid, v);
        if (v > 0.0 && v < 100.0)
        {
            v += float(MsRc_Prize[k][pzHealth]);
            if (v > 100.0) v = 100.0;
            if (MsRc_Godded[playerid]) MsRc_Hp[playerid] = v;
            else SetPlayerHealth(playerid, v);
        }
    }
    if (MsRc_Prize[k][pzArmour])
    {
        GetPlayerArmour(playerid, v);
        if (v < 100.0) SetPlayerArmour(playerid, v + float(MsRc_Prize[k][pzArmour]) > 100.0 ? 100.0 : v + float(MsRc_Prize[k][pzArmour]));
    }
    if (MsRc_Prize[k][pzWeapon])
    {
#if defined _INC_open_mp
        GivePlayerWeapon(playerid, WEAPON:MsRc_Prize[k][pzWeapon], MsRc_Prize[k][pzAmmo] ? MsRc_Prize[k][pzAmmo] : 1);
#else
        GivePlayerWeapon(playerid, MsRc_Prize[k][pzWeapon], MsRc_Prize[k][pzAmmo] ? MsRc_Prize[k][pzAmmo] : 1);
#endif
    }
    format(msg, sizeof msg, "${S('Prêmio: %s')}", text);
    SendClientMessage(playerid, MSRC_COLOR, msg);
}

static MsRc_HudMake(playerid)
{
    new PlayerText:td;
    if (MsRc_Hud[playerid] != MSRC_NO_HUD) return;
    td = CreatePlayerTextDraw(playerid, 608.0, 258.0, "_");
    PlayerTextDrawLetterSize(playerid, td, 0.32, 1.4);
${tdLook('td', 3, 1, '0xFFFFFFFF', '0x000000FF')}
    PlayerTextDrawSetOutline(playerid, td, 1);
    PlayerTextDrawSetShadow(playerid, td, 0);
    PlayerTextDrawSetProportional(playerid, td, true);
    PlayerTextDrawShow(playerid, td);
    MsRc_Hud[playerid] = td;
}

// ${tr('O lugar do jogador agora: quem chegou vem antes, depois quem passou por mais pontos, depois quem está mais perto do próximo')}
static MsRc_Rank(playerid)
{
    new r = MsRc_In[playerid], k = 1;
    if (MsRc_Time[playerid]) return MsRc_Place[playerid];
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (i == playerid || MsRc_In[i] != r) continue;
        if (MsRc_Time[i] || MsRc_Next[i] > MsRc_Next[playerid] || (MsRc_Next[i] == MsRc_Next[playerid] && MsRc_Dist[i] < MsRc_Dist[playerid])) k++;
    }
    return k;
}

// ${tr('Quanto do caminho o jogador já fez, de 0 a 100: os pontos passados e o trecho até o próximo')}
static MsRc_Progress(playerid)
{
    new r = MsRc_In[playerid], n = MsRc_Next[playerid], p, q, k, Float:dx, Float:dy, Float:dz, Float:seg, Float:part = 0.0;
    if (MsRc_Time[playerid]) return 100;
    p = MsRc_Point(r, n);
    q = n ? MsRc_Point(r, n - 1) : MsRc_Race[r][rcFirst];
    dx = MsRc_Pt[p][0] - MsRc_Pt[q][0];
    dy = MsRc_Pt[p][1] - MsRc_Pt[q][1];
    dz = MsRc_Pt[p][2] - MsRc_Pt[q][2];
    seg = floatsqroot(dx * dx + dy * dy + dz * dz);
    if (seg > 1.0) part = 1.0 - MsRc_Dist[playerid] / seg;
    if (part < 0.0) part = 0.0;
    k = floatround(100.0 * (float(n) + part) / float(MsRc_Targets(r)), floatround_floor);
    return k > 99 ? 99 : k;
}

// ${tr('Lugar, volta, ponto, progresso, tempo, melhor volta (circuito) e o tempo que resta, quando a corrida tem um fim marcado')}
static MsRc_HudShow(playerid, now)
{
    new r = MsRc_In[playerid], text[320], part[64], time[16], laps = MsRc_Race[r][rcLaps], t = MsRc_Targets(r), lap, left;
    if (MsRc_Hud[playerid] == MSRC_NO_HUD) return;
    format(text, sizeof text, "~y~${G('Posição')} ~w~%d/%d", MsRc_Rank(playerid), MsRc_Racers(r, false));
    if (MsRc_Race[r][rcLoop])
    {
        lap = MsRc_Next[playerid] / MsRc_Race[r][rcCount] + 1;
        if (lap > laps) lap = laps;
        format(part, sizeof part, "~n~~y~${G('Volta')} ~w~%d/%d", lap, laps);
        strcat(text, part);
    }
    format(part, sizeof part, "~n~~y~${G('Ponto')} ~w~%d/%d", MsRc_Time[playerid] ? t : MsRc_Next[playerid] + 1, t);
    strcat(text, part);
    format(part, sizeof part, "~n~~y~${G('Progresso')} ~w~%d%%", MsRc_Progress(playerid));
    strcat(text, part);
    MsRc_TimeText(MsRc_Time[playerid] ? MsRc_Time[playerid] : now - MsRc_Start[r], time);
    format(part, sizeof part, "~n~~y~${G('Tempo')} ~w~%s", time);
    strcat(text, part);
    if (MsRc_Race[r][rcLoop])
    {
        if (MsRc_Best[playerid]) MsRc_TimeText(MsRc_Best[playerid], time);
        else format(time, sizeof time, "--:--.---");
        format(part, sizeof part, "~n~~y~${G('Melhor volta')} ~w~%s", time);
        strcat(text, part);
    }
    if (MsRc_At[r])
    {
        left = MsRc_At[r] - now;
        if (left < 0) left = 0;
        format(part, sizeof part, "~n~~y~${G('Restam')} ~r~%d:%02d", left / 60000, (left / 1000) % 60);
        strcat(text, part);
    }
    PlayerTextDrawSetString(playerid, MsRc_Hud[playerid], text);
}

static MsRc_Defaults(r)
{
    for (new f = 0; f < _:E_MSRC_RACE; f++) MsRc_Race[r][E_MSRC_RACE:f] = MsRc_Def[r][E_MSRC_RACE:f];
    for (new k = MsRc_Race[r][rcGridFirst], e = k + MsRc_Race[r][rcGridCount]; k < e; k++)
    {
        for (new f = 0; f < _:E_MSRC_PRIZE; f++) MsRc_Prize[k][E_MSRC_PRIZE:f] = MsRc_PrizeDef[k][E_MSRC_PRIZE:f];
    }
}

static MsRc_Reset(r)
{
    MsRc_State[r] = 0;
    MsRc_At[r] = 0;
    MsRc_Placed[r] = 0;
    MsRc_Free[r] = false;
    MsRc_GhostAt[r] = 0;
    MsRc_Shot[r] = 0;
    MsRc_Boss[r] = INVALID_PLAYER_ID;
    MsRc_Defaults(r);
}

static MsRc_Engine(veh, bool:on)
{
    new engine, lights, alarm, doors, bonnet, boot, objective;
    GetVehicleParamsEx(veh, engine, lights, alarm, doors, bonnet, boot, objective);
    SetVehicleParamsEx(veh, on ? VEHICLE_PARAMS_ON : VEHICLE_PARAMS_OFF, lights, alarm, doors, bonnet, boot, objective);
}

// ${tr('Segura o corredor na contagem: o veículo dele fica com o motor desligado e quem está a pé fica parado')}
static MsRc_Hold(playerid, bool:hold)
{
    new veh = MsRc_Held[playerid];
    if (hold)
    {
        veh = MsRc_Car[playerid];
        if (veh == INVALID_VEHICLE_ID) veh = GetPlayerState(playerid) == PLAYER_STATE_DRIVER ? GetPlayerVehicleID(playerid) : 0;
        MsRc_Held[playerid] = veh;
    }
    if (veh) MsRc_Engine(veh, !hold);
    else TogglePlayerControllable(playerid, !hold);
}

// ${tr('Liga ou desliga a colisão do veículo do jogador com os veículos dos outros')}
static MsRc_Ghost(playerid, bool:on)
{
    if (MsRc_Ghosted[playerid] == on) return;
    MsRc_Ghosted[playerid] = on;
    DisableRemoteVehicleCollisions(playerid, on);
}

// ${tr('Os veículos que aceitam nitro: só os carros (não as motos, as bicicletas, os barcos, os aviões, os helicópteros, os de controle remoto, os trens e os reboques)')}
static MsRc_CanNitro(model)
{
    switch (model)
    {
        case ${NO_NITRO.join(', ')}: return 0;
    }
    return 1;
}

// ${tr('O veículo do corredor ganha nitro na largada; o veículo do próprio jogador perde esse nitro quando ele sai da corrida')}
static MsRc_Nitro(playerid)
{
    new veh = MsRc_Held[playerid];
    if (!veh || !MsRc_CanNitro(GetVehicleModel(veh))) return;
    if (veh != MsRc_Car[playerid])
    {
        if (GetVehicleComponentInSlot(veh, CARMODTYPE_NITRO)) return;
        MsRc_Nos[playerid] = veh;
    }
    AddVehicleComponent(veh, 1010);
}

// ${tr('Modo deus: o corredor fica com a vida infinita e o veículo dele com vida de sobra (MsRc_Tick) e com a lataria de antes a cada dano (OnVehicleDamageStatusUpdate); quando ele sai da corrida, a vida dos dois volta ao que era')}
static MsRc_God(playerid, bool:on)
{
    new veh = MsRc_Held[playerid];
    if (MsRc_Godded[playerid] == on) return;
    MsRc_Godded[playerid] = on;
    if (on)
    {
        GetPlayerHealth(playerid, MsRc_Hp[playerid]);
        SetPlayerHealth(playerid, Float:0x7F800000);
        if (!veh) return;
        GetVehicleHealth(veh, MsRc_CarHp[playerid]);
#if defined _INC_open_mp
        new VEHICLE_PANEL_STATUS:panels, VEHICLE_DOOR_STATUS:doors, VEHICLE_LIGHT_STATUS:lights, VEHICLE_TYRE_STATUS:tyres;
        GetVehicleDamageStatus(veh, panels, doors, lights, tyres);
        MsRc_Dent[playerid][0] = _:panels;
        MsRc_Dent[playerid][1] = _:doors;
        MsRc_Dent[playerid][2] = _:lights;
        MsRc_Dent[playerid][3] = _:tyres;
#else
        GetVehicleDamageStatus(veh, MsRc_Dent[playerid][0], MsRc_Dent[playerid][1], MsRc_Dent[playerid][2], MsRc_Dent[playerid][3]);
#endif
        SetVehicleHealth(veh, MSRC_GOD_HP);
        return;
    }
    // ${tr('na morte a vida não muda (ela volta com o spawn)')}
    if (MsRc_Hp[playerid] > 0.0) SetPlayerHealth(playerid, MsRc_Hp[playerid]);
    if (veh && veh != MsRc_Car[playerid] && GetVehicleModel(veh)) SetVehicleHealth(veh, MsRc_CarHp[playerid]);
}

static MsRc_Dented(vehicleid, playerid)
{
    if (playerid < 0 || playerid >= MAX_PLAYERS || !MsRc_Godded[playerid] || MsRc_Held[playerid] != vehicleid) return;
#if defined _INC_open_mp
    UpdateVehicleDamageStatus(vehicleid, VEHICLE_PANEL_STATUS:MsRc_Dent[playerid][0], VEHICLE_DOOR_STATUS:MsRc_Dent[playerid][1], VEHICLE_LIGHT_STATUS:MsRc_Dent[playerid][2], VEHICLE_TYRE_STATUS:MsRc_Dent[playerid][3]);
#else
    UpdateVehicleDamageStatus(vehicleid, MsRc_Dent[playerid][0], MsRc_Dent[playerid][1], MsRc_Dent[playerid][2], MsRc_Dent[playerid][3]);
#endif
}

// ${tr('Tira o jogador da corrida, sem mensagem')}
static MsRc_Clear(playerid)
{
    new r = MsRc_In[playerid], veh;
    MsRc_Hit[playerid] = false;
    MsRc_Board[playerid] = false;
    if (r == -1) return;
    DisablePlayerRaceCheckpoint(playerid);
    if (MsRc_Hud[playerid] != MSRC_NO_HUD)
    {
        PlayerTextDrawDestroy(playerid, MsRc_Hud[playerid]);
        MsRc_Hud[playerid] = MSRC_NO_HUD;
    }
    if (MsRc_State[r] == 2) MsRc_Hold(playerid, false);
    MsRc_God(playerid, false);
    MsRc_Held[playerid] = 0;
    if (MsRc_Cam[playerid])
    {
        MsRc_Cam[playerid] = false;
        if (GetPlayerState(playerid) != PLAYER_STATE_WASTED) SetCameraBehindPlayer(playerid);
    }
    MsRc_Ghost(playerid, false);
    if (MsRc_Car[playerid] != INVALID_VEHICLE_ID)
    {
        DestroyVehicle(MsRc_Car[playerid]);
        MsRc_Car[playerid] = INVALID_VEHICLE_ID;
    }
    if (MsRc_Nos[playerid])
    {
        if (GetVehicleModel(MsRc_Nos[playerid])) RemoveVehicleComponent(MsRc_Nos[playerid], 1010);
        MsRc_Nos[playerid] = 0;
    }
    TogglePlayerControllable(playerid, true);
    SetPlayerVirtualWorld(playerid, MsRc_World[playerid]);
    veh = GetPlayerVehicleID(playerid);
    if (veh) SetVehicleVirtualWorld(veh, MsRc_World[playerid]);
    // ${tr('o veículo do próprio jogador volta para o mundo virtual de antes, mesmo com ele fora do veículo')}
    if (MsRc_Own[playerid] && GetVehicleModel(MsRc_Own[playerid])) SetVehicleVirtualWorld(MsRc_Own[playerid], MsRc_World[playerid]);
    MsRc_Own[playerid] = 0;
    MsRc_In[playerid] = -1;
    DeletePVar(playerid, "samsp_race");
}

// ${tr('A corrida que largou acabou para o jogador: ele sai dela e, com a volta para a largada, vai para a vaga dele da grade (a pé quando o veículo era da corrida, no veículo dele quando é o motorista)')}
static MsRc_Home(playerid)
{
    new r = MsRc_In[playerid], g = MsRc_Race[r][rcGridFirst] + MsRc_Seat[playerid], bool:own = MsRc_Car[playerid] == INVALID_VEHICLE_ID, veh;
    new Float:x = MsRc_Grid[g][0], Float:y = MsRc_Grid[g][1], Float:z = MsRc_Grid[g][2] + 1.0, Float:a = MsRc_Grid[g][3];
    MsRc_Clear(playerid);
    if (!MsRc_Race[r][rcBack] || MsRc_State[r] != 3 || MsRc_Dead[playerid]) return;
    veh = own && GetPlayerState(playerid) == PLAYER_STATE_DRIVER ? GetPlayerVehicleID(playerid) : 0;
    SetPlayerInterior(playerid, 0);
    if (veh)
    {
        LinkVehicleToInterior(veh, 0);
        SetVehiclePos(veh, x, y, z);
        SetVehicleZAngle(veh, a);
        SetVehicleVelocity(veh, 0.0, 0.0, 0.0);
        PutPlayerInVehicle(playerid, veh, 0);
    }
    else
    {
        SetPlayerPos(playerid, x, y, z);
        SetPlayerFacingAngle(playerid, a);
    }
    SetCameraBehindPlayer(playerid);
}

static MsRc_Leave(playerid, bool:tell)
{
    new r = MsRc_In[playerid];
    if (r == -1) return;
    MsRc_Clear(playerid);
    if (tell) SendClientMessage(playerid, MSRC_COLOR, "${S('Você saiu da corrida.')}");
    if (MsRc_State[r] < 2) return;
    if (!MsRc_Racers(r, false)) MsRc_Reset(r);
    else if (MsRc_State[r] == 3 && !MsRc_Racers(r, true)) MsRc_End(r);
}

// ${tr('Na morte acaba o modo deus; quem ainda não tinha chegado sai da corrida (e quem já tinha chegado não volta para a largada no fim dela)')}
static MsRc_Died(playerid)
{
    if (MsRc_In[playerid] == -1) return;
    MsRc_Hp[playerid] = -1.0;
    MsRc_God(playerid, false);
    MsRc_Dead[playerid] = true;
    if (MsRc_Time[playerid]) return;
    SendClientMessage(playerid, MSRC_COLOR, "${D('Você morreu e saiu da corrida.')}");
    MsRc_Leave(playerid, false);
}

static MsRc_Cancel(r)
{
    new msg[144];
    format(msg, sizeof msg, "${S('A corrida "%s" foi cancelada.')}", MsRc_Name[r]);
    SendClientMessageToAll(MSRC_COLOR, msg);
    for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r) MsRc_Home(i);
    MsRc_Reset(r);
}

// ${tr('O jogador saiu do servidor: sai da corrida e deixa de gerenciar; uma corrida que espera a largada e não tem ninguém é cancelada')}
static MsRc_Quit(playerid)
{
    MsRc_Leave(playerid, false);
    MsRc_Told[playerid] = false;
    MsRc_Menu[playerid][0] = -1;
    for (new r = 0; r < MSRC_RACES; r++)
    {
        if (MsRc_Boss[r] != playerid) continue;
        MsRc_Boss[r] = INVALID_PLAYER_ID;
        if (MsRc_State[r] == 1 && !MsRc_Racers(r, false)) MsRc_Cancel(r);
    }
}

static MsRc_Spawn(playerid)
{
    if (MsRc_Told[playerid] || IsPlayerNPC(playerid)) return;
    MsRc_Told[playerid] = true;
    SendClientMessage(playerid, MSRC_COLOR, "${S('Este mapa tem corridas: digite /race para ver a lista, entrar numa corrida ou acionar uma.')}");
}

static MsRc_Announce(r, seconds)
{
    new msg[144];
    format(msg, sizeof msg, "${S('A corrida "%s" começa em %d segundos. Digite /race para entrar.')}", MsRc_Name[r], seconds);
    SendClientMessageToAll(MSRC_COLOR, msg);
}

// ${tr('A largada fica para daqui a wait segundos; o chat avisa todos agora e nos momentos de MsRc_Mark')}
static MsRc_SetWait(r, wait)
{
    new k = 0;
    MsRc_At[r] = GetTickCount() + wait * 1000;
    while (k < sizeof MsRc_Mark && MsRc_Mark[k] >= wait) k++;
    MsRc_Said[r] = k;
    if (wait) MsRc_Announce(r, wait);
}

static MsRc_Activate(playerid, r, wait)
{
    new msg[144];
    MsRc_Boss[r] = playerid;
    MsRc_State[r] = 1;
    MsRc_Placed[r] = 0;
    MsRc_SetWait(r, wait);
    format(msg, sizeof msg, "${S('Você gerencia a corrida "%s" até ela acabar. No /race você muda, larga ou cancela a corrida.')}", MsRc_Name[r]);
    SendClientMessage(playerid, MSRC_COLOR, msg);
}

static MsRc_FreeSeat(r)
{
    new i;
    for (new k = 0; k < MsRc_Race[r][rcGridCount]; k++)
    {
        for (i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r && MsRc_Seat[i] == k) break;
        if (i == MAX_PLAYERS) return k;
    }
    return -1;
}

// ${tr('Põe o jogador na vaga dele da grade: no veículo da corrida (ou no dele, ou a pé), virado para a largada')}
static MsRc_Put(playerid)
{
    new r = MsRc_In[playerid], g = MsRc_Race[r][rcGridFirst] + MsRc_Seat[playerid], model = MsRc_Model(r), world = MsRc_Race[r][rcWorld], veh = MsRc_Car[playerid];
    new Float:x = MsRc_Grid[g][0], Float:y = MsRc_Grid[g][1], Float:z = MsRc_Grid[g][2] + 1.0, Float:a = MsRc_Grid[g][3];
    if (veh != INVALID_VEHICLE_ID && GetVehicleModel(veh) != model)
    {
        DestroyVehicle(veh);
        veh = MsRc_Car[playerid] = INVALID_VEHICLE_ID;
    }
    SetPlayerInterior(playerid, 0);
    SetPlayerVirtualWorld(playerid, world);
    if (model)
    {
        if (veh == INVALID_VEHICLE_ID) veh = MsRc_Car[playerid] = CreateVehicle(model, x, y, z, a, -1, -1, -1);
        LinkVehicleToInterior(veh, 0);
        SetVehicleVirtualWorld(veh, world);
        SetVehiclePos(veh, x, y, z);
        SetVehicleZAngle(veh, a);
        SetVehicleVelocity(veh, 0.0, 0.0, 0.0);
        if (GetPlayerVehicleID(playerid) != veh)
        {
            // ${tr('o jogador espera ao lado e entra assim que o veículo chega ao jogo dele (MsRc_Tick)')}
            SetPlayerPos(playerid, x + 3.0 * floatcos(a, degrees), y + 3.0 * floatsin(a, degrees), z);
            SetPlayerFacingAngle(playerid, a);
            MsRc_Board[playerid] = true;
            MsRc_BoardAt[playerid] = GetTickCount() - 1000;
        }
    }
    else
    {
        veh = GetPlayerVehicleID(playerid);
        if (veh && GetPlayerState(playerid) == PLAYER_STATE_DRIVER)
        {
            LinkVehicleToInterior(veh, 0);
            SetVehicleVirtualWorld(veh, world);
            MsRc_Own[playerid] = veh;
            SetVehiclePos(veh, x, y, z);
            SetVehicleZAngle(veh, a);
            SetVehicleVelocity(veh, 0.0, 0.0, 0.0);
            PutPlayerInVehicle(playerid, veh, 0);
        }
        else
        {
            SetPlayerPos(playerid, x, y, z);
            SetPlayerFacingAngle(playerid, a);
        }
    }
    if (!MsRc_Cam[playerid]) SetCameraBehindPlayer(playerid);
}

static MsRc_Join(playerid, r, seat)
{
    new name[MAX_PLAYER_NAME + 1], msg[144], time[16], k;
    GetPlayerName(playerid, name, sizeof name);
    MsRc_In[playerid] = r;
    format(msg, sizeof msg, "%s", MsRc_Name[r]);
    SetPVarString(playerid, "samsp_race", msg);
    MsRc_Seat[playerid] = seat;
    MsRc_Next[playerid] = 0;
    MsRc_Best[playerid] = 0;
    MsRc_Time[playerid] = 0;
    MsRc_Place[playerid] = 0;
    MsRc_Dead[playerid] = false;
    MsRc_World[playerid] = GetPlayerVirtualWorld(playerid);
    k = MsRc_Racers(r, false);
    format(msg, sizeof msg, "${S('%s entrou na corrida (%d de %d).')}", name, k, MsRc_Race[r][rcGridCount]);
    MsRc_Tell(r, msg, playerid);
    format(msg, sizeof msg, "${S('Você entrou na corrida "%s", na vaga %d. Para sair, digite /race.')}", MsRc_Name[r], seat + 1);
    SendClientMessage(playerid, MSRC_COLOR, msg);
    if (MsRc_Race[r][rcLimit])
    {
        format(msg, sizeof msg, "${S('A corrida dura %d:%02d.')}", MsRc_Race[r][rcLimit] / 60, MsRc_Race[r][rcLimit] % 60);
        SendClientMessage(playerid, MSRC_COLOR, msg);
    }
    if (MsRc_Rec[r] && MsRc_Race[r][rcLaps] == MsRc_Def[r][rcLaps])
    {
        MsRc_TimeText(MsRc_Rec[r], time);
        format(msg, sizeof msg, "${S('Recorde da corrida: %s, de %s.')}", time, MsRc_RecName[r]);
        SendClientMessage(playerid, MSRC_COLOR, msg);
    }
    MsRc_Put(playerid);
    // ${tr('a grade encheu: a largada é agora')}
    if (k >= MsRc_Race[r][rcGridCount]) MsRc_At[r] = GetTickCount();
}

// ${tr('Confere se o jogador pode entrar (a corrida espera a largada, tem vaga e ele não está em outra) e põe ele na primeira vaga livre')}
static MsRc_TryJoin(playerid, r)
{
    new msg[144], o = MsRc_In[playerid], seat = MsRc_FreeSeat(r), seq[32];
    if (o != -1) format(msg, sizeof msg, "${S('Você já está na corrida "%s". Para sair dela, digite /race.')}", MsRc_Name[o]);
    else if (GetPVarString(playerid, "samsp_seq", seq, sizeof seq)) format(msg, sizeof msg, "${S('Você já está numa sequência. Para sair: {0}', '%s')}", seq);
    else if (!MsRc_State[r]) format(msg, sizeof msg, "${S('A corrida "%s" não foi acionada. Acione a corrida no /race para ela começar.')}", MsRc_Name[r]);
    else if (MsRc_State[r] >= 2) format(msg, sizeof msg, "${S('A corrida "%s" já começou. Espere ela terminar.')}", MsRc_Name[r]);
    else if (seat == -1) format(msg, sizeof msg, "${S('A corrida "%s" está cheia.')}", MsRc_Name[r]);
    else if (!MsRc_Model(r) && GetPlayerState(playerid) == PLAYER_STATE_PASSENGER) format(msg, sizeof msg, "${S('Para correr, fique a pé ou seja o motorista do veículo.')}");
    else
    {
        MsRc_Join(playerid, r, seat);
        return 1;
    }
    SendClientMessage(playerid, MSRC_COLOR, msg);
    return 0;
}

// ${tr('Um ponto da câmera: a partir de (x, y, z), along metros para a frente (fx, fy), side metros para a direita e up metros para cima')}
static MsRc_Spot(Float:out[], o, Float:x, Float:y, Float:z, Float:fx, Float:fy, Float:along, Float:side, Float:up)
{
    out[o] = x + fx * along + fy * side;
    out[o + 1] = y + fy * along - fx * side;
    out[o + 2] = z + up;
}

static MsRc_Move(playerid, const Float:p[], const Float:q[], time)
{
    MsRc_Cam[playerid] = true;
    InterpolateCameraPos(playerid, p[0], p[1], p[2], p[3], p[4], p[5], time, CAMERA_MOVE);
    InterpolateCameraLookAt(playerid, q[0], q[1], q[2], q[3], q[4], q[5], time, CAMERA_MOVE);
}

// ${tr('O tamanho do veículo (largura, comprimento e altura); a pé, o de uma pessoa')}
static MsRc_Size(model, &Float:sx, &Float:sy, &Float:sz)
{
    sx = 1.0;
    sy = 1.0;
    sz = 1.8;
    if (model) GetVehicleModelInfo(model, VEHICLE_MODEL_INFO_SIZE, sx, sy, sz);
}

// ${tr('A apresentação da largada, em três movimentos da câmera: do alto, à frente da grade; rente à superfície, na frente da primeira fila; e descendo de cima e de trás até o lugar da câmera normal, atrás do veículo de cada corredor. Os movimentos ficam sobre a pista (à frente e atrás da grade) e longe das laterais, onde podem estar os prédios; o tamanho deles segue o da grade e o dos veículos')}
// ${tr('who: só para esse corredor, o movimento de agora de novo')}
static MsRc_Intro(r, now, who = -1)
{
    new k = who == -1 ? MsRc_Shot[r]++ : MsRc_Shot[r] - 1, n = 0, g, model = MsRc_Model(r), veh, time = MsRc_IntroAt[r] + MsRc_Cut[k] - now;
    new Float:a, Float:fx, Float:fy, Float:cx = 0.0, Float:cy = 0.0, Float:cz = 0.0, Float:u, Float:v, Float:lo = 0.0, Float:hi = 0.0, Float:bk = 0.0, Float:fr = 0.0;
    new Float:sx, Float:sy, Float:sz, Float:big, Float:mid, Float:half, Float:x, Float:y, Float:z, Float:p[6], Float:q[6];
    if (time < 100) time = 100;
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r) continue;
        g = MsRc_Race[r][rcGridFirst] + MsRc_Seat[i];
        cx += MsRc_Grid[g][0];
        cy += MsRc_Grid[g][1];
        cz += MsRc_Grid[g][2];
        a = MsRc_Grid[g][3];
        if (!model && MsRc_Held[i]) model = GetVehicleModel(MsRc_Held[i]);
        n++;
    }
    if (!n) return;
    cx /= float(n);
    cy /= float(n);
    cz /= float(n);
    fx = -floatsin(a, degrees);
    fy = floatcos(a, degrees);
    // ${tr('até onde vão as vagas ocupadas: para trás e para a frente (bk, fr) e para a esquerda e para a direita (lo, hi) do meio delas')}
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r) continue;
        g = MsRc_Race[r][rcGridFirst] + MsRc_Seat[i];
        u = (MsRc_Grid[g][0] - cx) * fx + (MsRc_Grid[g][1] - cy) * fy;
        v = (MsRc_Grid[g][0] - cx) * fy - (MsRc_Grid[g][1] - cy) * fx;
        if (u < bk) bk = u;
        if (u > fr) fr = u;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    MsRc_Size(model, sx, sy, sz);
    big = (fr - bk + sy > hi - lo + sx ? fr - bk + sy : hi - lo + sx) / 2.0;
    if (big < 6.0) big = 6.0;
    mid = (lo + hi) / 2.0;
    half = (hi - lo) / 2.0;
    switch (k)
    {
        case 0:
        {
            // ${tr('do alto, à frente da grade, de um lado para o outro e descendo, olhando para o meio da grade')}
            MsRc_Spot(p, 0, cx, cy, cz, fx, fy, fr + sy / 2.0 + 12.0 + big * 0.6, mid - half - 2.0 - big * 0.15, sz + 10.0 + big * 0.5);
            MsRc_Spot(p, 3, cx, cy, cz, fx, fy, fr + sy / 2.0 + 8.0 + big * 0.45, mid + half + 2.0 + big * 0.15, sz + 6.0 + big * 0.35);
            MsRc_Spot(q, 0, cx, cy, cz, fx, fy, fr / 2.0, mid, sz / 2.0);
            MsRc_Spot(q, 3, cx, cy, cz, fx, fy, (fr + bk) / 2.0, mid, sz / 2.0);
        }
        case 1:
        {
            // ${tr('rente à superfície, na frente da primeira fila, passando de um lado para o outro e olhando para trás ao longo da grade')}
            if (half < sx + 1.0) half = sx + 1.0;
            u = fr + sy / 2.0 + (sy * 0.7 > 3.0 ? sy * 0.7 : 3.0);
            v = sz * 0.6 > 1.0 ? sz * 0.6 : 1.0;
            MsRc_Spot(p, 0, cx, cy, cz, fx, fy, u, mid - half, v);
            MsRc_Spot(p, 3, cx, cy, cz, fx, fy, u, mid + half, v);
            MsRc_Spot(q, 0, cx, cy, cz, fx, fy, bk - sy, mid - half, sz * 0.4);
            MsRc_Spot(q, 3, cx, cy, cz, fx, fy, bk - sy, mid + half, sz * 0.4);
        }
    }
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r || (who != -1 && i != who)) continue;
        if (k == 2)
        {
            // ${tr('de cima e de trás da grade, descendo até o lugar da câmera normal, atrás do veículo do corredor')}
            veh = MsRc_Held[i];
            if (veh)
            {
                GetVehiclePos(veh, x, y, z);
                GetVehicleZAngle(veh, a);
                MsRc_Size(GetVehicleModel(veh), sx, sy, sz);
                u = sy / 2.0 + 4.0;
                v = sz / 2.0 + 1.0;
            }
            else
            {
                GetPlayerPos(i, x, y, z);
                GetPlayerFacingAngle(i, a);
                u = 3.5;
                v = 0.8;
            }
            fx = -floatsin(a, degrees);
            fy = floatcos(a, degrees);
            MsRc_Spot(p, 0, x, y, z, fx, fy, -(u + 14.0 + big * 0.3), 0.0, v + 10.0 + big * 0.3);
            MsRc_Spot(p, 3, x, y, z, fx, fy, -u, 0.0, v);
            MsRc_Spot(q, 0, x, y, z, fx, fy, 15.0, 0.0, 0.0);
            MsRc_Spot(q, 3, x, y, z, fx, fy, 6.0, 0.0, v * 0.6);
        }
        MsRc_Move(i, p, q, time);
    }
}

// ${tr('Fim do tempo para entrar: cada um vai para a sua vaga da grade, parado, e a contagem começa')}
static MsRc_Line(r)
{
    new now = GetTickCount();
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r) continue;
        MsRc_Put(i);
        MsRc_Hold(i, true);
        if (MsRc_Race[r][rcNitro]) MsRc_Nitro(i);
        if (MsRc_Race[r][rcGod]) MsRc_God(i, true);
        MsRc_HudMake(i);
    }
    MsRc_State[r] = 2;
    MsRc_Beat[r] = 3;
    MsRc_At[r] = now + 1500;
    if (!MsRc_Race[r][rcIntro]) return;
    // ${tr('com a apresentação, o 3 da contagem aparece quando ela termina')}
    MsRc_IntroAt[r] = now;
    MsRc_At[r] = now + MsRc_Cut[sizeof MsRc_Cut - 1];
    MsRc_Intro(r, now);
}

static MsRc_Beep(r)
{
    new text[16], now = GetTickCount();
    if (MsRc_Beat[r] > 0) format(text, sizeof text, "~y~%d", MsRc_Beat[r]);
    else format(text, sizeof text, "~g~${G('Vai!')}");
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r) continue;
        if (MsRc_Cam[i])
        {
            MsRc_Cam[i] = false;
            SetCameraBehindPlayer(i);
        }
        GameTextForPlayer(i, text, 1000, 3);
        PlayerPlaySound(i, MsRc_Beat[r] > 0 ? 1056 : 1057, 0.0, 0.0, 0.0);
        if (MsRc_Beat[r] > 0) continue;
        MsRc_Hold(i, false);
        if (MsRc_Race[r][rcGhostAll] || MsRc_Race[r][rcGhost]) MsRc_Ghost(i, true);
        MsRc_LapAt[i] = now;
        MsRc_ShowPoint(i);
    }
    if (MsRc_Beat[r] > 0)
    {
        MsRc_Beat[r]--;
        MsRc_At[r] = now + 1000;
    }
    else
    {
        MsRc_State[r] = 3;
        MsRc_At[r] = 0;
        MsRc_Start[r] = now;
        MsRc_Free[r] = true;
        MsRc_GhostAt[r] = !MsRc_Race[r][rcGhostAll] && MsRc_Race[r][rcGhost] ? now + MsRc_Race[r][rcGhost] * 1000 : 0;
        if (MsRc_Race[r][rcLimit]) MsRc_Deadline(r, now + MsRc_Race[r][rcLimit] * 1000);
    }
}

static MsRc_Finish(playerid, r, now)
{
    new msg[144], name[MAX_PLAYER_NAME + 1], time[16];
    MsRc_Time[playerid] = now - MsRc_Start[r];
    if (MsRc_Time[playerid] <= 0) MsRc_Time[playerid] = 1;
    MsRc_Place[playerid] = ++MsRc_Placed[r];
    MsRc_HudShow(playerid, now);
    MsRc_TimeText(MsRc_Time[playerid], time);
    GetPlayerName(playerid, name, sizeof name);
    format(msg, sizeof msg, "${S('%s chegou em %dº lugar: %s.')}", name, MsRc_Place[playerid], time);
    MsRc_Tell(r, msg);
    // ${tr('o recorde é da corrida com as voltas do editor: com outras voltas o tempo não conta')}
    if (MsRc_Race[r][rcLaps] == MsRc_Def[r][rcLaps] && (!MsRc_Rec[r] || MsRc_Time[playerid] < MsRc_Rec[r]))
    {
        MsRc_Rec[r] = MsRc_Time[playerid];
        format(MsRc_RecName[r], sizeof MsRc_RecName[], "%s", name);
        format(msg, sizeof msg, "${S('%s fez o novo recorde da corrida: %s.')}", name, time);
        MsRc_Tell(r, msg);
    }
    MsRc_Give(playerid, r, MsRc_Place[playerid]);
    format(msg, sizeof msg, "~y~%d~n~~w~%s", MsRc_Place[playerid], time);
    GameTextForPlayer(playerid, msg, 4000, 3);
    PlayerPlaySound(playerid, 1058, 0.0, 0.0, 0.0);
    if (!MsRc_Racers(r, true)) MsRc_End(r);
    else if (MsRc_Placed[r] == MsRc_Race[r][rcEndAfter])
    {
        if (!MsRc_Race[r][rcEndTime]) MsRc_End(r);
        else
        {
            MsRc_Deadline(r, now + MsRc_Race[r][rcEndTime] * 1000);
            format(msg, sizeof msg, "${S('A corrida termina em %d s.')}", (MsRc_At[r] - now + 999) / 1000);
            MsRc_Tell(r, msg);
        }
    }
}

// ${tr('O jogador entrou no ponto: ele conta na próxima volta do relógio (MsRc_Tick), com a hora de agora. No open.mp um checkpoint de corrida criado dentro de OnPlayerEnterRaceCheckpoint nunca conta: o servidor acha que o jogador já está dentro dele')}
static MsRc_Reached(playerid)
{
    new r = MsRc_In[playerid], p;
    if (r == -1 || MsRc_State[r] != 3 || MsRc_Time[playerid]) return 0;
    p = MsRc_Point(r, MsRc_Next[playerid]);
    if (!IsPlayerInRangeOfPoint(playerid, MsRc_Pt[p][3] / 2.0 + 15.0, MsRc_Pt[p][0], MsRc_Pt[p][1], MsRc_Pt[p][2])) return 0;
    if (!MsRc_Hit[playerid])
    {
        MsRc_Hit[playerid] = true;
        MsRc_HitAt[playerid] = GetTickCount();
    }
    return 1;
}

// ${tr('O ponto que o jogador passou conta: a volta, o próximo ponto ou a chegada')}
static MsRc_Pass(playerid, now)
{
    new r = MsRc_In[playerid], t, n, lap, msg[64];
    if (r == -1 || MsRc_State[r] != 3 || MsRc_Time[playerid]) return 0;
    t = MsRc_Next[playerid] + 1;
    n = MsRc_Race[r][rcCount];
    DisablePlayerRaceCheckpoint(playerid);
    if (MsRc_Race[r][rcLoop] && t % n == 0)
    {
        lap = now - MsRc_LapAt[playerid];
        if (!MsRc_Best[playerid] || lap < MsRc_Best[playerid]) MsRc_Best[playerid] = lap;
        MsRc_LapAt[playerid] = now;
        if (t < MsRc_Targets(r))
        {
            format(msg, sizeof msg, "~w~${G('Volta')} ~y~%d/%d", t / n + 1, MsRc_Race[r][rcLaps]);
            GameTextForPlayer(playerid, msg, 1500, 3);
        }
    }
    MsRc_Next[playerid] = t;
    if (t >= MsRc_Targets(r))
    {
        MsRc_Next[playerid] = t - 1;
        MsRc_Finish(playerid, r, now);
        return 1;
    }
    PlayerPlaySound(playerid, 1138, 0.0, 0.0, 0.0);
    MsRc_ShowPoint(playerid);
    return 1;
}

// ${tr('Resultado para quem correu, e a corrida fica livre')}
static MsRc_End(r)
{
    new msg[144], name[MAX_PLAYER_NAME + 1], time[16], best[16];
    format(msg, sizeof msg, "${S('Resultado da corrida "%s":')}", MsRc_Name[r]);
    MsRc_Tell(r, msg);
    for (new k = 1; k <= MsRc_Placed[r]; k++)
    {
        for (new i = 0; i < MAX_PLAYERS; i++)
        {
            if (MsRc_In[i] != r || MsRc_Place[i] != k) continue;
            GetPlayerName(i, name, sizeof name);
            MsRc_TimeText(MsRc_Time[i], time);
            if (MsRc_Race[r][rcLoop] && MsRc_Best[i])
            {
                MsRc_TimeText(MsRc_Best[i], best);
                format(msg, sizeof msg, "${S('%d. %s: %s (melhor volta %s)')}", k, name, time, best);
            }
            else format(msg, sizeof msg, "${S('%d. %s: %s')}", k, name, time);
            MsRc_Tell(r, msg);
        }
    }
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        if (MsRc_In[i] != r || MsRc_Time[i]) continue;
        GetPlayerName(i, name, sizeof name);
        format(msg, sizeof msg, "${S('%s: não chegou')}", name);
        MsRc_Tell(r, msg);
        GameTextForPlayer(i, "~r~${G('Fim do tempo')}", 3000, 3);
    }
    for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r) MsRc_Home(i);
    MsRc_Reset(r);
}

// ${tr('Antes da largada: os avisos no chat e, no fim da espera, a grade (ou o cancelamento, quando ninguém entrou)')}
static MsRc_Waiting(r, now)
{
    new left = MsRc_At[r] - now, k = MsRc_Said[r], msg[144];
    if (left <= 0)
    {
        if (MsRc_Racers(r, false)) MsRc_Line(r);
        else
        {
            format(msg, sizeof msg, "${S('A corrida "%s" foi cancelada: ninguém entrou.')}", MsRc_Name[r]);
            SendClientMessageToAll(MSRC_COLOR, msg);
            MsRc_Reset(r);
        }
        return;
    }
    while (k < sizeof MsRc_Mark && left <= MsRc_Mark[k] * 1000) k++;
    if (k == MsRc_Said[r]) return;
    MsRc_Said[r] = k;
    MsRc_Announce(r, MsRc_Mark[k - 1]);
}

public MsRc_Tick()
{
    new now = GetTickCount(), r, p, g, first, car, Float:x, Float:y, Float:z, Float:hp;
    // ${tr('os pontos contam na ordem em que foram passados: o tempo, em milissegundos, decide o lugar')}
    for (;;)
    {
        first = -1;
        for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_Hit[i] && (first == -1 || MsRc_HitAt[i] - MsRc_HitAt[first] < 0)) first = i;
        if (first == -1) break;
        MsRc_Hit[first] = false;
        MsRc_Pass(first, MsRc_HitAt[first]);
    }
    for (r = 0; r < MSRC_RACES; r++)
    {
        if (MsRc_State[r] == 1) MsRc_Waiting(r, now);
        else if (MsRc_State[r] == 2)
        {
            if (MsRc_Shot[r] && MsRc_Shot[r] < sizeof MsRc_Cut && now - MsRc_IntroAt[r] >= MsRc_Cut[MsRc_Shot[r] - 1]) MsRc_Intro(r, now);
            if (now - MsRc_At[r] >= 0) MsRc_Beep(r);
        }
        else if (MsRc_State[r] == 3)
        {
            if (MsRc_At[r] && now - MsRc_At[r] >= 0)
            {
                MsRc_End(r);
                continue;
            }
            if (MsRc_Free[r] && now - MsRc_Start[r] >= 1000)
            {
                // ${tr('um segundo depois da largada os corredores são soltos de novo (o jogo pode ter perdido a ordem da largada)')}
                MsRc_Free[r] = false;
                for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r && !MsRc_Time[i]) MsRc_Hold(i, false);
            }
            if (MsRc_GhostAt[r] && now - MsRc_GhostAt[r] >= 0)
            {
                MsRc_GhostAt[r] = 0;
                for (new i = 0; i < MAX_PLAYERS; i++)
                {
                    if (MsRc_In[i] != r || !MsRc_Ghosted[i]) continue;
                    MsRc_Ghost(i, false);
                    SendClientMessage(i, MSRC_COLOR, "${S('A colisão entre os veículos voltou.')}");
                }
            }
        }
    }
    for (new i = 0; i < MAX_PLAYERS; i++)
    {
        r = MsRc_In[i];
        if (r == -1) continue;
        car = MsRc_Car[i];
        // ${tr('quem ainda não está no veículo da corrida (o jogo pode não ter recebido o veículo novo a tempo) entra nele agora')}
        if (car != INVALID_VEHICLE_ID && ((MsRc_State[r] == 1 && MsRc_Board[i]) || (MsRc_State[r] == 2 && MsRc_Beat[r] > 0)))
        {
            if (GetPlayerVehicleID(i) == car)
            {
                // ${tr('o jogo põe a câmera atrás do veículo quando o jogador entra nele: na apresentação, ela volta para o movimento de agora')}
                if (MsRc_Board[i] && MsRc_Cam[i]) MsRc_Intro(r, now, i);
                MsRc_Board[i] = false;
            }
            else if (now - MsRc_BoardAt[i] >= 500)
            {
                MsRc_BoardAt[i] = now;
                PutPlayerInVehicle(i, car, 0);
            }
        }
        // ${tr('quem saiu do próprio veículo na contagem volta para ele')}
        else if (car == INVALID_VEHICLE_ID && MsRc_State[r] == 2 && MsRc_Beat[r] > 0 && MsRc_Held[i] && GetPlayerVehicleID(i) != MsRc_Held[i] && GetVehicleModel(MsRc_Held[i]) && now - MsRc_BoardAt[i] >= 500)
        {
            MsRc_BoardAt[i] = now;
            PutPlayerInVehicle(i, MsRc_Held[i], 0);
        }
        // ${tr('na contagem o motor fica desligado (o jogo liga o motor quando o jogador entra) e o veículo que saiu da vaga volta para ela')}
        if (MsRc_State[r] == 2 && MsRc_Held[i])
        {
            MsRc_Engine(MsRc_Held[i], false);
            g = MsRc_Race[r][rcGridFirst] + MsRc_Seat[i];
            GetVehiclePos(MsRc_Held[i], x, y, z);
            if (floatabs(x - MsRc_Grid[g][0]) > 2.0 || floatabs(y - MsRc_Grid[g][1]) > 2.0)
            {
                MsRc_Put(i);
                if (MsRc_Cam[i]) MsRc_Intro(r, now, i);
            }
        }
        if (MsRc_Godded[i] && MsRc_Held[i] && GetVehicleHealth(MsRc_Held[i], hp) && hp < MSRC_GOD_HP) SetVehicleHealth(MsRc_Held[i], MSRC_GOD_HP);
        if (MsRc_State[r] != 3 || MsRc_Time[i]) continue;
        p = MsRc_Point(r, MsRc_Next[i]);
        MsRc_Dist[i] = GetPlayerDistanceFromPoint(i, MsRc_Pt[p][0], MsRc_Pt[p][1], MsRc_Pt[p][2]);
    }
    for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] != -1 && MsRc_State[MsRc_In[i]] == 3) MsRc_HudShow(i, now);
    return 1;
}

// ---------------------------------------------------------------- /race
// ${tr('Os diálogos (MSRC_DIALOG + 0 lista, 1 corrida, 2 espera, 3 gerenciar, 4 valor, 5 prêmios, 6 prêmio de um lugar, 7 armas, 8 cancelar): o texto vai em MsRc_Text')}
static MsRc_Dlg(playerid, d, style, const title[], const b1[], const b2[])
{
    new head[64], a[32], b[32];
    format(head, sizeof head, "%s", title);
    format(a, sizeof a, "%s", b1);
    format(b, sizeof b, "%s", b2);
    MsRc_Menu[playerid][0] = MSRC_DIALOG + d;
#if defined _INC_open_mp
    ShowPlayerDialog(playerid, MSRC_DIALOG + d, DIALOG_STYLE:style, head, MsRc_Text, a, b);
#else
    ShowPlayerDialog(playerid, MSRC_DIALOG + d, style, head, MsRc_Text, a, b);
#endif
}

static MsRc_Trim()
{
    new n = strlen(MsRc_Text);
    if (n && MsRc_Text[n - 1] == '\\n') MsRc_Text[n - 1] = EOS;
}

static MsRc_StateText(r, now, out[], size = sizeof (out))
{
    new left = (MsRc_At[r] - now + 999) / 1000;
    if (left < 0) left = 0;
    switch (MsRc_State[r])
    {
        case 0: format(out, size, "${D('Parada')}");
        case 1: format(out, size, "${S('Aguardando largada (%d s)')}", left);
        case 2: format(out, size, "${D('Largando')}");
        default: format(out, size, "${D('Em andamento')}");
    }
}

static MsRc_YesNo(on, out[], size = sizeof (out))
{
    if (on) format(out, size, "${D('Sim')}");
    else format(out, size, "${D('Não')}");
}

static MsRc_EndText(r, out[], size = sizeof (out))
{
    new s = MsRc_Race[r][rcEndTime];
    if (s) format(out, size, "${S('Depois da chegada nº %d, os outros têm %d:%02d')}", MsRc_Race[r][rcEndAfter], s / 60, s % 60);
    else format(out, size, "${S('Acaba na chegada nº %d')}", MsRc_Race[r][rcEndAfter]);
}

static stock MsRc_ShowList(playerid)
{
    new line[160], st[64], now = GetTickCount();
    format(MsRc_Text, sizeof MsRc_Text, "${D('Corrida')}\\t${D('Categoria')}\\t${D('Estado')}\\t${D('Vagas livres')}");
    for (new r = 0; r < MSRC_RACES; r++)
    {
        MsRc_StateText(r, now, st);
        format(line, sizeof line, "\\n%s\\t%s\\t%s\\t%d/%d", MsRc_Name[r], MsRc_Kind[MsRc_Race[r][rcKind]], st, MsRc_Race[r][rcGridCount] - MsRc_Racers(r, false), MsRc_Race[r][rcGridCount]);
        strcat(MsRc_Text, line);
    }
    MsRc_Dlg(playerid, 0, _:DIALOG_STYLE_TABLIST_HEADERS, "${D('Corridas')}", "${D('Ver')}", "${D('Fechar')}");
}

static MsRc_ActText(code, out[], size = sizeof (out))
{
    switch (code)
    {
        case 1: format(out, size, "${D('Entrar na corrida')}");
        case 2: format(out, size, "${D('Sair da corrida')}");
        case 3: format(out, size, "${D('Acionar e entrar')}");
        case 4: format(out, size, "${D('Acionar sem correr')}");
        default: format(out, size, "${D('Gerenciar a corrida')}");
    }
}

static MsRc_ShowRace(playerid, r)
{
    new line[200], v[128], time[16], k = 0, o = MsRc_In[playerid], s = MsRc_State[r], n = MsRc_Race[r][rcGridCount], g = MsRc_Race[r][rcGridFirst];
    if (o == r) MsRc_Item[playerid][k++] = 2;
    else if (s == 1 && o == -1 && MsRc_FreeSeat(r) != -1) MsRc_Item[playerid][k++] = 1;
    if (!s)
    {
        if (o == -1) MsRc_Item[playerid][k++] = 3;
        MsRc_Item[playerid][k++] = 4;
    }
    else if (MsRc_Boss[r] == playerid) MsRc_Item[playerid][k++] = 5;
    MsRc_Menu[playerid][1] = r;
    MsRc_Menu[playerid][2] = k;
    MsRc_Text[0] = EOS;
    for (new i = 0; i < k; i++)
    {
        MsRc_ActText(MsRc_Item[playerid][i], v);
        format(line, sizeof line, "{F0A630}%s\\t \\n", v);
        strcat(MsRc_Text, line);
    }
    format(line, sizeof line, "${D('Categoria')}\\t%s\\n", MsRc_Kind[MsRc_Race[r][rcKind]]);
    strcat(MsRc_Text, line);
    if (MsRc_Race[r][rcLoop]) format(v, sizeof v, "${S('Circuito, %d voltas')}", MsRc_Race[r][rcLaps]);
    else format(v, sizeof v, "${D('Ponto a ponto')}");
    format(line, sizeof line, "${D('Tipo')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    format(line, sizeof line, "${D('Pontos')}\\t%d\\n", MsRc_Race[r][rcCount]);
    strcat(MsRc_Text, line);
    MsRc_VehText(r, v);
    format(line, sizeof line, "${D('Veículo')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    format(line, sizeof line, "${D('Vagas livres')}\\t%d/%d\\n", n - MsRc_Racers(r, false), n);
    strcat(MsRc_Text, line);
    MsRc_Clock(MsRc_Race[r][rcLimit], v);
    format(line, sizeof line, "${D('Duração')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    MsRc_EndText(r, v);
    format(line, sizeof line, "${D('Fim da corrida')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    if (MsRc_Race[r][rcGhostAll]) format(v, sizeof v, "${D('Sem colisão na corrida toda')}");
    else if (MsRc_Race[r][rcGhost]) format(v, sizeof v, "${S('Sem colisão nos primeiros %d s')}", MsRc_Race[r][rcGhost]);
    else format(v, sizeof v, "${D('Com colisão')}");
    format(line, sizeof line, "${D('Colisão entre veículos')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    if (!MsRc_Race[r][rcKind])
    {
        MsRc_YesNo(MsRc_Race[r][rcNitro], v);
        format(line, sizeof line, "${D('Veículos com nitro')}\\t%s\\n", v);
        strcat(MsRc_Text, line);
    }
    MsRc_YesNo(MsRc_Race[r][rcBack], v);
    format(line, sizeof line, "${D('Voltar para a largada ao terminar')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    MsRc_YesNo(MsRc_Race[r][rcIntro], v);
    format(line, sizeof line, "${D('Apresentação com a câmera antes da contagem')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    MsRc_YesNo(MsRc_Race[r][rcGod], v);
    format(line, sizeof line, "${D('Modo deus (sem dano)')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    if (MsRc_Rec[r])
    {
        MsRc_TimeText(MsRc_Rec[r], time);
        format(v, sizeof v, "%s (%s)", time, MsRc_RecName[r]);
    }
    else format(v, sizeof v, "${D('Nenhum')}");
    format(line, sizeof line, "${D('Recorde')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    if (MsRc_Boss[r] != INVALID_PLAYER_ID) GetPlayerName(MsRc_Boss[r], v, sizeof v);
    else format(v, sizeof v, "${D('Nenhum')}");
    format(line, sizeof line, "${D('Gerenciador')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    MsRc_StateText(r, GetTickCount(), v);
    format(line, sizeof line, "${D('Estado')}\\t%s\\n", v);
    strcat(MsRc_Text, line);
    for (new p = 0; p < n; p++)
    {
        MsRc_PrizeText(g + p, v);
        if (!v[0]) continue;
        format(line, sizeof line, "${S('Prêmio do %dº lugar')}\\t%s\\n", p + 1, v);
        strcat(MsRc_Text, line);
    }
    MsRc_Trim();
#if MSRC_RACES > 1
    MsRc_Dlg(playerid, 1, _:DIALOG_STYLE_TABLIST, MsRc_Name[r], "${D('Escolher')}", "${D('Voltar')}");
#else
    MsRc_Dlg(playerid, 1, _:DIALOG_STYLE_TABLIST, MsRc_Name[r], "${D('Escolher')}", "${D('Fechar')}");
#endif
}

static MsRc_ShowWait(playerid, r, code)
{
    MsRc_Menu[playerid][1] = r;
    MsRc_Menu[playerid][2] = code;
    format(MsRc_Text, sizeof MsRc_Text, "${S('Segundos de espera até a largada, de 0 a 600 (vazio = %d). O chat avisa todos os jogadores.')}", MsRc_Race[r][rcWait]);
    MsRc_Dlg(playerid, 2, _:DIALOG_STYLE_INPUT, MsRc_Name[r], "${D('Acionar')}", "${D('Voltar')}");
}

static MsRc_Label(code, out[], size = sizeof (out))
{
    switch (code)
    {
        case 1: format(out, size, "${D('Largar agora')}");
        case 2: format(out, size, "${D('Cancelar a corrida')}");
        case 3: format(out, size, "${D('Espera até a largada')}");
        case 4: format(out, size, "${D('Voltas')}");
        case 5: format(out, size, "${D('Veículo')}");
        case 6: format(out, size, "${D('Mundo virtual')}");
        case 7: format(out, size, "${D('Duração')}");
        case 8: format(out, size, "${D('Chegadas que abrem o prazo final')}");
        case 9: format(out, size, "${D('Prazo final para os outros')}");
        case 10: format(out, size, "${D('Prêmios')}");
        case 11: format(out, size, "${D('Sem colisão na corrida toda')}");
        case 12: format(out, size, "${D('Sem colisão depois da largada (segundos)')}");
        case 13: format(out, size, "${D('Voltar para a largada ao terminar')}");
        case 14: format(out, size, "${D('Veículos com nitro')}");
        case 15: format(out, size, "${D('Apresentação com a câmera antes da contagem')}");
        case 16: format(out, size, "${D('Modo deus (sem dano)')}");
        case 20: format(out, size, "${D('Dinheiro')}");
        case 21: format(out, size, "${D('Score')}");
        case 22: format(out, size, "${D('Vida')}");
        case 23: format(out, size, "${D('Colete')}");
        case 24: format(out, size, "${D('Arma')}");
        default: format(out, size, "${D('Munição')}");
    }
}

static MsRc_ValueText(playerid, r, code, out[], size = sizeof (out))
{
    new k = MsRc_Race[r][rcGridFirst] + MsRc_Menu[playerid][3] - 1, w = 0;
    switch (code)
    {
        case 3: format(out, size, "%d s", MsRc_At[r] - GetTickCount() > 0 ? (MsRc_At[r] - GetTickCount() + 999) / 1000 : 0);
        case 4: format(out, size, "%d", MsRc_Race[r][rcLaps]);
        case 5: MsRc_VehText(r, out, size);
        case 6: format(out, size, "%d", MsRc_Race[r][rcWorld]);
        case 7: MsRc_Clock(MsRc_Race[r][rcLimit], out, size);
        case 8: format(out, size, "%d", MsRc_Race[r][rcEndAfter]);
        case 9: format(out, size, "%d:%02d", MsRc_Race[r][rcEndTime] / 60, MsRc_Race[r][rcEndTime] % 60);
        case 10:
        {
            for (new p = MsRc_Race[r][rcGridFirst], e = p + MsRc_Race[r][rcGridCount]; p < e; p++)
            {
                MsRc_PrizeText(p, out, size);
                if (out[0]) w++;
            }
            format(out, size, "%d", w);
        }
        case 11: MsRc_YesNo(MsRc_Race[r][rcGhostAll], out, size);
        case 12: format(out, size, "%d s", MsRc_Race[r][rcGhost]);
        case 13: MsRc_YesNo(MsRc_Race[r][rcBack], out, size);
        case 14: MsRc_YesNo(MsRc_Race[r][rcNitro], out, size);
        case 15: MsRc_YesNo(MsRc_Race[r][rcIntro], out, size);
        case 16: MsRc_YesNo(MsRc_Race[r][rcGod], out, size);
        case 20: format(out, size, "$%d", MsRc_Prize[k][pzMoney]);
        case 21, 22, 23, 25: format(out, size, "%d", MsRc_Prize[k][E_MSRC_PRIZE:(code - 20)]);
        case 24:
        {
            w = MsRc_Prize[k][pzWeapon];
            if (w) format(out, size, "%s", MsRc_Weapon[w]);
            else format(out, size, "${D('Nenhuma')}");
        }
        default: format(out, size, " ");
    }
}

static MsRc_Range(r, code, &lo, &hi)
{
    lo = 0;
    switch (code)
    {
        case 3: hi = 600;
        case 4:
        {
            lo = 1;
            hi = 99;
        }
        case 5: hi = 611;
        case 6: hi = 999999999;
        case 7, 9: hi = 5999;
        case 8:
        {
            lo = 1;
            hi = MsRc_Race[r][rcGridCount];
        }
        case 12: hi = 60;
        case 20: hi = 99999999;
        case 21: hi = 999999;
        case 22, 23: hi = 100;
        default:
        {
            lo = 1;
            hi = 9999;
        }
    }
}

// ${tr('O menu do gerenciador: largar, cancelar e, até a largada, as configurações da corrida')}
static MsRc_ShowManage(playerid, r)
{
    new line[200], label[64], v[112], k = 0;
    // ${tr('a corrida acabou ou foi cancelada enquanto o menu estava aberto: volta para a corrida')}
    if (MsRc_Boss[r] != playerid || !MsRc_State[r])
    {
        MsRc_ShowRace(playerid, r);
        return;
    }
    if (MsRc_State[r] == 1 && MsRc_Racers(r, false)) MsRc_Item[playerid][k++] = 1;
    MsRc_Item[playerid][k++] = 2;
    if (MsRc_State[r] == 1)
    {
        MsRc_Item[playerid][k++] = 3;
        if (MsRc_Race[r][rcLoop]) MsRc_Item[playerid][k++] = 4;
        for (new c = 5; c <= 9; c++) MsRc_Item[playerid][k++] = c;
        MsRc_Item[playerid][k++] = 11;
        if (!MsRc_Race[r][rcGhostAll]) MsRc_Item[playerid][k++] = 12;
        if (!MsRc_Race[r][rcKind]) MsRc_Item[playerid][k++] = 14;
        MsRc_Item[playerid][k++] = 13;
        MsRc_Item[playerid][k++] = 15;
        MsRc_Item[playerid][k++] = 16;
        MsRc_Item[playerid][k++] = 10;
    }
    MsRc_Menu[playerid][1] = r;
    MsRc_Menu[playerid][2] = k;
    MsRc_Text[0] = EOS;
    for (new i = 0; i < k; i++)
    {
        MsRc_Label(MsRc_Item[playerid][i], label);
        MsRc_ValueText(playerid, r, MsRc_Item[playerid][i], v);
        format(line, sizeof line, "%s\\t%s\\n", label, v);
        strcat(MsRc_Text, line);
    }
    MsRc_Trim();
    MsRc_Dlg(playerid, 3, _:DIALOG_STYLE_TABLIST, MsRc_Name[r], "${D('Escolher')}", "${D('Voltar')}");
}

static MsRc_ShowValue(playerid, r, code)
{
    new label[64], v[112], hint[200], lo, hi;
    MsRc_Menu[playerid][2] = code;
    MsRc_Label(code, label);
    MsRc_ValueText(playerid, r, code, v);
    MsRc_Range(r, code, lo, hi);
    if (code == 7 || code == 9) format(hint, sizeof hint, "${S('Em minutos e segundos (1:30) ou só em segundos, de 0:00 a 99:59. Agora: %s.')}", v);
    else if (code == 5) format(hint, sizeof hint, "${S('O ID do modelo, de 400 a 611 (0 = nenhum definido). Agora: %s.')}", v);
    else format(hint, sizeof hint, "${S('De %d a %d. Agora: %s.')}", lo, hi, v);
    // ${tr('o nome do valor vai no texto: a caixa de digitar tem a largura do texto e cortaria um título mais largo')}
    format(MsRc_Text, sizeof MsRc_Text, "{FFFFFF}%s\\n{A9C4E4}%s", label, hint);
    if (strlen(MsRc_Name[r]) > strlen(label) && strlen(MsRc_Name[r]) > strlen(hint)) MsRc_Dlg(playerid, 4, _:DIALOG_STYLE_INPUT, label, "${D('Mudar')}", "${D('Voltar')}");
    else MsRc_Dlg(playerid, 4, _:DIALOG_STYLE_INPUT, MsRc_Name[r], "${D('Mudar')}", "${D('Voltar')}");
}

static MsRc_ShowPrizes(playerid, r)
{
    new line[200], v[112], g = MsRc_Race[r][rcGridFirst];
    MsRc_Text[0] = EOS;
    for (new p = 0; p < MsRc_Race[r][rcGridCount]; p++)
    {
        MsRc_PrizeText(g + p, v);
        if (!v[0]) format(v, sizeof v, "${D('Nenhum')}");
        format(line, sizeof line, "${S('%dº lugar')}\\t%s\\n", p + 1, v);
        strcat(MsRc_Text, line);
    }
    MsRc_Trim();
    MsRc_Dlg(playerid, 5, _:DIALOG_STYLE_TABLIST, "${D('Prêmios')}", "${D('Escolher')}", "${D('Voltar')}");
}

static MsRc_ShowPrize(playerid, r)
{
    new line[200], label[64], v[112], head[64], k = MsRc_Race[r][rcGridFirst] + MsRc_Menu[playerid][3] - 1;
    MsRc_Text[0] = EOS;
    for (new c = 20; c <= 25; c++)
    {
        if (c == 25 && !MsRc_HasAmmo[MsRc_Prize[k][pzWeapon]]) break;
        MsRc_Label(c, label);
        MsRc_ValueText(playerid, r, c, v);
        format(line, sizeof line, "%s\\t%s\\n", label, v);
        strcat(MsRc_Text, line);
    }
    MsRc_Trim();
    format(head, sizeof head, "${S('Prêmio do %dº lugar')}", MsRc_Menu[playerid][3]);
    MsRc_Dlg(playerid, 6, _:DIALOG_STYLE_TABLIST, head, "${D('Escolher')}", "${D('Voltar')}");
}

static MsRc_ShowWeapons(playerid)
{
    format(MsRc_Text, sizeof MsRc_Text, "${D('Nenhuma')}");
    for (new w = 1; w < sizeof MsRc_Weapon; w++)
    {
        if (!MsRc_Weapon[w][0]) continue;
        strcat(MsRc_Text, "\\n");
        strcat(MsRc_Text, MsRc_Weapon[w]);
    }
    MsRc_Dlg(playerid, 7, _:DIALOG_STYLE_LIST, "${D('Arma')}", "${D('Escolher')}", "${D('Voltar')}");
}

static MsRc_WeaponAt(item)
{
    for (new w = 1; w < sizeof MsRc_Weapon; w++)
    {
        if (!MsRc_Weapon[w][0]) continue;
        if (--item == 0) return w;
    }
    return 0;
}

static MsRc_ShowCancel(playerid, r)
{
    format(MsRc_Text, sizeof MsRc_Text, "${S('Cancelar a corrida "%s"? Quem está nela sai sem resultado e sem prêmio.')}", MsRc_Name[r]);
    MsRc_Dlg(playerid, 8, _:DIALOG_STYLE_MSGBOX, MsRc_Name[r], "${D('Sim')}", "${D('Não')}");
}

static bool:MsRc_IsBoss(playerid, r)
{
    if (MsRc_Boss[r] == playerid && MsRc_State[r]) return true;
    SendClientMessage(playerid, MSRC_COLOR, "${S('Você não gerencia esta corrida.')}");
    return false;
}

static MsRc_Taken(playerid, r)
{
    new msg[144];
    format(msg, sizeof msg, "${S('A corrida "%s" já foi acionada.')}", MsRc_Name[r]);
    SendClientMessage(playerid, MSRC_COLOR, msg);
}

static MsRc_Set(playerid, r, code, v)
{
    new k = MsRc_Race[r][rcGridFirst] + MsRc_Menu[playerid][3] - 1;
    switch (code)
    {
        case 3: MsRc_SetWait(r, v);
        case 4: MsRc_Race[r][rcLaps] = v;
        case 5, 6:
        {
            if (code == 5) MsRc_Race[r][rcModel] = v;
            else MsRc_Race[r][rcWorld] = v;
            for (new i = 0; i < MAX_PLAYERS; i++) if (MsRc_In[i] == r) MsRc_Put(i);
        }
        case 7: MsRc_Race[r][rcLimit] = v;
        case 8: MsRc_Race[r][rcEndAfter] = v;
        case 9: MsRc_Race[r][rcEndTime] = v;
        case 12: MsRc_Race[r][rcGhost] = v;
        default: MsRc_Prize[k][E_MSRC_PRIZE:(code - 20)] = v;
    }
}

// ${tr('O número escrito num diálogo (ou minutos:segundos, com time); -1 quando não é um número')}
static MsRc_Read(const s[], bool:time)
{
    new v = 0, n = 0, digits = 0, bool:colon = false;
    for (new i = 0; s[i]; i++)
    {
        if (s[i] == ' ') continue;
        if (time && s[i] == ':' && !colon && digits && digits <= 2)
        {
            v = n * 60;
            n = 0;
            digits = 0;
            colon = true;
            continue;
        }
        if (s[i] < '0' || s[i] > '9' || digits >= 9) return -1;
        n = n * 10 + s[i] - '0';
        digits++;
    }
    if (!digits || (colon && n > 59)) return -1;
    return v + n;
}

static MsRc_Act(playerid, r, code)
{
    switch (code)
    {
        case 1: MsRc_TryJoin(playerid, r);
        case 2:
        {
            if (MsRc_In[playerid] != r) MsRc_ShowRace(playerid, r);
            else if (MsRc_Time[playerid]) SendClientMessage(playerid, MSRC_COLOR, "${S('Você já chegou. O resultado sai quando a corrida acabar.')}");
            else MsRc_Leave(playerid, true);
        }
        case 3, 4:
        {
            if (MsRc_State[r]) MsRc_Taken(playerid, r);
            else MsRc_ShowWait(playerid, r, code);
        }
        default:
        {
            if (MsRc_IsBoss(playerid, r)) MsRc_ShowManage(playerid, r);
        }
    }
}

static MsRc_Command(playerid, const cmdtext[])
{
    if (strcmp(cmdtext, "/race", true, 5) || (cmdtext[5] && cmdtext[5] != ' ')) return 0;
#if MSRC_RACES > 1
    MsRc_ShowList(playerid);
#else
    MsRc_ShowRace(playerid, 0);
#endif
    return 1;
}

static MsRc_Dialog(playerid, dialogid, response, listitem, const inputtext[])
{
    new d = dialogid - MSRC_DIALOG, r = MsRc_Menu[playerid][1], rows = MsRc_Menu[playerid][2], code, v, lo, hi, k, E_MSRC_RACE:f;
    if (d < 0 || d > 8) return 0;
    // ${tr('só vale a resposta do diálogo que está aberto para o jogador')}
    if (MsRc_Menu[playerid][0] != dialogid) return 1;
    MsRc_Menu[playerid][0] = -1;
    switch (d)
    {
        case 0:
        {
            if (response && listitem >= 0 && listitem < MSRC_RACES) MsRc_ShowRace(playerid, listitem);
        }
        case 1:
        {
#if MSRC_RACES > 1
            if (!response) MsRc_ShowList(playerid);
#else
            if (!response) MsRc_Menu[playerid][0] = -1;
#endif
            else if (listitem >= 0 && listitem < rows) MsRc_Act(playerid, r, MsRc_Item[playerid][listitem]);
            else MsRc_ShowRace(playerid, r);
        }
        case 2:
        {
            if (!response) MsRc_ShowRace(playerid, r);
            else
            {
                v = inputtext[0] ? MsRc_Read(inputtext, false) : MsRc_Race[r][rcWait];
                if (v < 0 || v > 600)
                {
                    SendClientMessage(playerid, MSRC_COLOR, "${S('Esse valor está fora do limite.')}");
                    MsRc_ShowWait(playerid, r, rows);
                }
                else if (MsRc_State[r]) MsRc_Taken(playerid, r);
                else
                {
                    MsRc_Activate(playerid, r, v);
                    if (rows == 3) MsRc_TryJoin(playerid, r);
                }
            }
        }
        case 3:
        {
            code = listitem >= 0 && listitem < rows ? MsRc_Item[playerid][listitem] : 0;
            if (!response) MsRc_ShowRace(playerid, r);
            else if (MsRc_IsBoss(playerid, r))
            {
                if (!code) MsRc_ShowManage(playerid, r);
                else if (code == 1)
                {
                    if (MsRc_State[r] == 1 && MsRc_Racers(r, false)) MsRc_At[r] = GetTickCount();
                }
                else if (code == 2) MsRc_ShowCancel(playerid, r);
                else if (MsRc_State[r] != 1) SendClientMessage(playerid, MSRC_COLOR, "${S('A corrida já largou: a configuração não muda mais.')}");
                else if (code == 10) MsRc_ShowPrizes(playerid, r);
                else if (code == 11 || (code >= 13 && code <= 16))
                {
                    switch (code)
                    {
                        case 11: f = rcGhostAll;
                        case 13: f = rcBack;
                        case 14: f = rcNitro;
                        case 15: f = rcIntro;
                        default: f = rcGod;
                    }
                    MsRc_Race[r][f] = MsRc_Race[r][f] ? 0 : 1;
                    MsRc_ShowManage(playerid, r);
                }
                else MsRc_ShowValue(playerid, r, code);
            }
        }
        case 4:
        {
            code = rows;
            if (!response)
            {
                if (code >= 20) MsRc_ShowPrize(playerid, r);
                else MsRc_ShowManage(playerid, r);
            }
            else if (MsRc_IsBoss(playerid, r))
            {
                MsRc_Range(r, code, lo, hi);
                v = MsRc_Read(inputtext, code == 7 || code == 9);
                if (MsRc_State[r] != 1) SendClientMessage(playerid, MSRC_COLOR, "${S('A corrida já largou: a configuração não muda mais.')}");
                else if (v < lo || v > hi || (code == 5 && v && (v < 400 || v == 449 || v == 537 || v == 538 || v == 569 || v == 570 || v == 590)))
                {
                    SendClientMessage(playerid, MSRC_COLOR, "${S('Esse valor está fora do limite.')}");
                    MsRc_ShowValue(playerid, r, code);
                }
                else
                {
                    MsRc_Set(playerid, r, code, v);
                    if (code >= 20) MsRc_ShowPrize(playerid, r);
                    else MsRc_ShowManage(playerid, r);
                }
            }
        }
        case 5:
        {
            if (!response) MsRc_ShowManage(playerid, r);
            else if (listitem >= 0 && listitem < MsRc_Race[r][rcGridCount])
            {
                MsRc_Menu[playerid][3] = listitem + 1;
                MsRc_ShowPrize(playerid, r);
            }
        }
        case 6:
        {
            if (!response) MsRc_ShowPrizes(playerid, r);
            else if (MsRc_IsBoss(playerid, r))
            {
                if (MsRc_State[r] != 1) SendClientMessage(playerid, MSRC_COLOR, "${S('A corrida já largou: a configuração não muda mais.')}");
                else if (listitem >= 0 && listitem <= 3) MsRc_ShowValue(playerid, r, 20 + listitem);
                else if (listitem == 4) MsRc_ShowWeapons(playerid);
                else if (listitem == 5) MsRc_ShowValue(playerid, r, 25);
                else MsRc_ShowPrize(playerid, r);
            }
        }
        case 7:
        {
            if (!response) MsRc_ShowPrize(playerid, r);
            else if (MsRc_IsBoss(playerid, r))
            {
                if (MsRc_State[r] != 1) SendClientMessage(playerid, MSRC_COLOR, "${S('A corrida já largou: a configuração não muda mais.')}");
                else
                {
                    k = MsRc_Race[r][rcGridFirst] + MsRc_Menu[playerid][3] - 1;
                    v = MsRc_WeaponAt(listitem);
                    MsRc_Prize[k][pzWeapon] = v;
                    if (!v) MsRc_Prize[k][pzAmmo] = 0;
                    else if (!MsRc_Prize[k][pzAmmo]) MsRc_Prize[k][pzAmmo] = 100;
                    MsRc_ShowPrize(playerid, r);
                }
            }
        }
        default:
        {
            if (!response) MsRc_ShowManage(playerid, r);
            else if (MsRc_IsBoss(playerid, r)) MsRc_Cancel(r);
        }
    }
    return 1;
}`;
  const hooks = raceHooks();
  if (help) {
    const line = `    SendClientMessage(playerid, MSRC_COLOR, "${pawnStr(chat('{0}: as corridas do mapa (entrar, acionar e gerenciar)', '/race'))}");`;
    hooks.OnPlayerCommandText = ['if (!strcmp(cmdtext, "/help", true) || !strcmp(cmdtext, "/ajuda", true) || !strcmp(cmdtext, "/comandos", true))', '{', line, '}', ...hooks.OnPlayerCommandText];
  }
  return {
    decl: fitLines(decl), code: fitLines(code), hooks,
    init: ['for (new r = 0; r < MSRC_RACES; r++) MsRc_Reset(r);', 'MsRc_Timer = SetTimer("MsRc_Tick", 200, true);'],
    exit: ['KillTimer(MsRc_Timer);', 'for (new i = 0; i < MAX_PLAYERS; i++) MsRc_Clear(i);'],
    cmds: ['/race'],
  };
}
