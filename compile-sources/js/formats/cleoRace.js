// SPDX-License-Identifier: MPL-2.0
// A race of the project in Singleplayer (one CLEO script per race): the same race the Multiplayer script runs (editor/gameScripts.js), for one player
// and, when the race has them, rivals driven by the game. The start is a marker at the pole position of the grid (its spot on the radar too). The
// player goes into it (on foot or driving; with the race's vehicle the player is put in a new one), the rivals appear on the other places of the
// grid, everyone stands still for the countdown, then drives through the race checkpoints of the game (06D5), one at a time. On the right of the
// screen, one under the other like in Multiplayer, go the place, the lap, the point, the progress, the time, the best lap and the time left (the
// races of the game draw theirs there too, every frame). The race ends at the last point (with the prize of the player's place, if it has one, and
// the result on the right for a few seconds), when its time is over, when the player makes no progress in it for a while (race.stall) or when the
// player dies or is arrested; then the rivals and their vehicles are deleted, and the player goes back near the start when the race says so.
// Opcodes: 06D5 create a race checkpoint (type, x, y, z, x, y, z it points to, radius, handle), 06D6 delete it, 018C a sound (x, y, z, sound),
// 0ACB a big text (text, time, style), 0AD3 a formatted text into memory (where, format, values..., end), 0E63 draws a text in this frame
// (CLEO+), 0A8E to 0A91 integer + - * /, 0AC8 a block of memory, 0A8C / 0A8D write / read it.
// The rivals, like the races of the game: 0129 a driver in each vehicle (a different character in each); 0704 drives a car to a point as fast
// as it can (overtaking), 02D3 a boat, 04A2 a helicopter, 04D2 a plane; 072F puts a stuck or overturned car back on the road (where the player
// does not see it). The level of the race (see LEVELS) gives them their speed, their grip (0423) and the game's help with the handling (0A21), and how
// well they see the corners coming: the script lowers their speed (00AD) before a point where the way turns, in time to brake for it.
import { Asm, int, flt, lv, gv, ref, str, loadModel, scriptStart, ON_MISSION, BUSY_VAR, BUSY } from './cleo.js';
import { weaponModel } from '../world/spWeapons.js';
import { vehicleSize, RACE_DEFAULT_VEHICLE } from '../world/vehicleNames.js';
import { raceStats, routeMark, statsBytes, RES_DONE, RES_TIME, RES_STALL, RES_DIED, RES_ARREST, RES_CANCEL } from './cleoRaceStats.js';

const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, BMS = 27, NS = 26, SLOT = 25;
// 0 state (0 nothing, 1 the start marker is there, 2 countdown, 3 racing, 4 a game was just saved: the spot on the radar comes back, 5 the
// result is on the screen, 6 the opening shots), 1 start blip, 2 the start marker (state 1) or the checkpoint (state 3), 3 target (0 = the first after the start),
// 4 race start time (state 5: the racers, 0 = the player alone), 5 lap start time (in the countdown: time of the last beat; state 5: until when the
// result shows), 6 best lap, 7 race vehicle (0 = none), 8 checkpoint blip, 9 countdown beat, 10 the memory of the script, 26 rivals in this race.
// The others are worked out again at every turn: 12-15 the point the player goes to (x, y, z, radius), 18 the player's place, 11, 16-25 and 27
// what the text on the right shows (progress, time left, time, best lap, point) or what a rival needs. 32 (the script's own timer) counts the
// time since the rivals were last looked at. In the opening shots: 5 when the next move of the camera begins, 9 that move, 12 the way chosen
// for the camera in the third one, 13 the layout of the rivals (1: planes one after the other, see 'spawn')
const ST = 0, BL = 1, CP = 2, K = 3, TS = 4, TL = 5, BEST = 6, CAR = 7, CB = 8, CD = 9, MEM = 10, J = 11;
const X = 12, Y = 13, Z = 14, R = 15, NX = 16, NY = 17, NZ = 18, TY = 19, MM = 20, SS = 21, MS = 22, BM = 23, BS = 24, TA = 32;
const END = { end: true }; // the end of the values of a CLEO opcode that takes any number of them
const SND_BEAT = 1056, SND_GO = 1057, SND_DONE = 1058, SND_POINT = 1138;
const START_R = 3;   // radius of the start marker
const START_ICON = 53; // the icon of the start on the radar and the map: the checkered flag of the game's races
const NEAR = 150;    // the start marker shows when the player is this close
// The memory of the script: rivals that finished, the kind of their vehicle (0 car or bike, 1 boat, 2 helicopter, 3 plane), the player's
// place, the last time the player made progress and how close to the next point the player came since (see STALL_GAIN), the player's time and
// place at the finish, the vehicle the script keeps from damage for the player (race.god), the game's highest wanted level before the race
// plus 1 (race.wanted; 0 when the script did not change it), the vehicle the player came in when the race gives one, the player's vehicle while
// it is held in its slot, when the vehicles were put in their slots (0 once they are held there, see 'hold') and the last time the aircraft
// were flown (see 'fly') and the last turn of the police (see 'cops'); then the points (x, y,
// z, radius, checkpoint type, x, y, z of the point it points to, then for the rivals: the square of the speed (m/s) they may have when they
// reach it and the spot they drive to, x and y), then the rivals (vehicle, driver, blip, targets reached or -1 when out of the race, place at
// the finish or 0, the last time it was moving, 1 while it goes to its spot past the finish and 2 once there, its own spot when the script
// puts it on a point: meters to the right and back, the last time it passed a point, and in the air how it flies: see N_FLY), then their spots past the finish (x, y, z, by place), then the piece where each line of the
// text on the right is put together
const H_FIN = 0, H_KIND = 4, H_PLACE = 8, H_PROG = 12, H_BD = 16, H_RT = 20, H_RP = 24, H_GCAR = 28, H_MAXW = 32, H_OWN = 36, H_FRZ = 40, H_SET = 44, H_FT = 48, H_COP = 52, PT = 56, PTS = 44;
const P_VC = 32, P_AX = 36, P_AY = 40, NPS = 108, HUD_BUF = 256;
const N_CAR = 0, N_DRV = 4, N_BLIP = 8, N_K = 12, N_FIN = 16, N_MOVE = 20, N_PARK = 24, N_SIDE = 28, N_BACK = 32, N_PASS = 36;
// In the air (see 'fly'): how the flight to the point goes (F_*), where it aims (x, y, z), 1 while it misses the point on purpose, its heading,
// its climb (height / way), its bank (degrees), its speed (m/s), 1 while it is right behind another one (it slows down), how far
// it is from where it aims, and 1 once it left the ground
const N_FLY = 40, N_AX = 44, N_AY = 48, N_AZ = 52, N_OFF = 56, N_PSI = 60, N_SLP = 64, N_BANK = 68, N_SPD = 72, N_LIM = 76, N_DIST = 80, N_UP = 84;
// The landing gear of a plane (N_GEAR: 0 it has none that goes up, or G_*; N_GT: since when): down until it is wholly in the air, then up
const N_GEAR = 88, N_GT = 92, G_DOWN = 1, G_RISING = 2, G_UP = 3;
// The police after a rival (see 'cops'): how many of its cars, and when the rival last moved, or until when they leave it alone
const N_COPS = 96, N_FREE = 100, N_EASE = 104;
const F_TURN = 0, F_ON = 1, F_AWAY = 2, F_THERE = 3; // turning to the point, on its way to it, going away from it (to come back to it), passed it
// The fields of a vehicle (+) and of its flying data (pointer at V_FLYING) the landing gear uses: where it is (0 down, 1 up), when a wheel last
// touched the ground (the game's pilot raises the gear 4 s after that), what slows it in the air, the state of its wheels, its thrust, and the
// part of that drag left with the gear up (1: a gear that does not go up). At full throttle the game speeds a plane up by thrust × 20 × k - drag ×
// speed² (m/s²), where k = 1 - 0.65 × (speed / 50 - falloff)² when its falloff is below 1
const V_GEAR = 0x9CC, V_TOUCH = 0x9C0, V_DRAG = 0x98, V_WHEELS = 0x5A5, V_FLYING = 0x388, FLY_THRUST = 4, FLY_FALLOFF = 8, FLY_GEAR = 0x30;
// A plane this far above the ground (m) and with no wheel on it is wholly in the air. How long the gear takes to go up (ms), like the player's
const GEAR_CLEAR = 8, GEAR_MS = 1000;
// Past this far from the player (m) the world around a rival may not be loaded: a rival far behind is put on its next point only when the
// player is this far from both (see 'npc')
const FAR = 150;
// A rival that stands still this long (ms) where the player does not see it, or that fell under the ground, goes back to the last point it
// passed, facing the next one; and so does one that passed no point for LOST ms where the player does not see it: it missed a turn and drives
// around
const STILL = 6000, LOST = 25000;
const DM_EMPTY = 65542;           // the empty decision maker of the game: the drivers do not stop to fight or run away
// In the air the script itself flies the rivals (see 'fly'): the game's pilots go round a point, or past it, far too wide to go through its
// ring. AIR_PAST: the game's pilot, which still works the engine and the landing gear, aims this far past the point (m), so that it never
// slows down. LIFT_OFF: a plane leaves the runway at this speed (m/s). BANK: how far an aircraft leans at its tightest turn (degrees; a
// helicopter half of it), ROLL: how fast it leans (degrees a second). CLIMB, DIVE: the steepest it goes up and down (height / way) and TILT how
// fast that changes (by second). HOLD: this close to where it aims it flies straight (m). AWAY: it turns back to a point it missed this far
// past it, in radiuses of its tightest turn. CONVOY: one that has another one this close ahead (m) slows down, so that they
// go through the ring one after the other. HELI_UP: a helicopter goes straight up this far first (m). AIR_BACK, AIR_ROW: where one put
// back on a point is. PLANE_ROW: the least distance between two planes at the start (m)
const AIR_PAST = 300, LIFT_OFF = 34, BANK = 60, ROLL = 110, CLIMB = 0.42, DIVE = -0.4, TILT = 0.45, HOLD = 14, AWAY = 3, CONVOY = 38;
// PLANE_TOP, HELI_TOP: the most they fly at (m/s); RUN_ACC, HELI_ACC: how fast a plane on the runway and a helicopter speed up and AIR_BRAKE how
// fast they slow down (m/s²), never below SLOWEST
const PLANE_TOP = 78, HELI_TOP = 55, RUN_ACC = 9, HELI_ACC = 7, AIR_BRAKE = 14, SLOWEST = 30;
// WAIT_R: past the finish, a plane flies around its spot about this far from it (m)
const WAIT_R = 180, HELI_UP = 5, AIR_BACK = 10, AIR_ROW = 8, PLANE_ROW = 30;
// CLEAR: the least height over the ground and the buildings on its way (m), looked for LOOK seconds ahead. LIFT_UP: an aircraft put back on a
// point is at least this high above the ground there (on the start, a plane would be on the runway at flying speed)
const CLEAR = 14, LOOK = 2.5, LIFT_UP = 25;
// The opening shots of a race (race.intro): how long each move of the camera lasts (ms), 7 s in all before the countdown, and the button that
// skips them (the one that gets in and out of a vehicle)
const INTRO_MS = [2200, 2200, 1200, 1400], SKIP_BUTTON = 15;
// The cruise speed of the game's drivers (00AD) in m/s: 60 is about 50 m/s
const CRUISE_MS = 1.2;
// The text on the right: where its right edge and its first line are, the size of the letters (the same as the Multiplayer text), and how long
// the result stays at the end (ms). A line of the game's letters is 18 times their height. CLEO+ (0E63) draws the letters twice as tall as the
// game's own texts of the same size (and as wide), so it gets half the height: HUD_TEXT_H
const HUD_X = 608, HUD_Y = 258, HUD_W = 0.32, HUD_H = 1.4, HUD_TEXT_H = HUD_H / 2, HUD_LINE = 18 * HUD_H, RESULT_MS = 6000;
// The numbers of a time go one in each box of the same width (the widest digit of the game's letters, outline included), so that the time does
// not move sideways as its digits change: the widths of a digit box, of the ':' and the '.', and of the space before the value (units of the font)
const DIGIT_BOX = 24, SEP_BOX = 13, GAP_BOX = 16;
// The race ends when the player makes no progress in it for a while (race.stall, in seconds; 0 = never): no point passed and never this much
// closer to the next one (m)
const STALL_GAIN = 5;
// The vehicles of the police (cars, bike, van, the FBI's, the army's, the water cannon), the ambulance and the fire truck: the ones that stay in a race
// without traffic when the police is after the player
const CALLED_OUT = [596, 597, 598, 599, 523, 427, 490, 528, 601, 432, 433, 416, 407];
// The police of the race (race.wanted) is after everybody in it: the game only sends it after the player, so the script gives part of its cars a
// rival each (see 'cops'). The fields of a vehicle (+) for that: what its driver does (the game's car missions: 15 and 16 ram a car, 17 to 19 get
// in its way, 1 drives around, and the game sends it after the player again, 14 takes a boat to a place, 21 is a police boat after the player), the
// vehicle it is after, and its flags (bit 0: of the police)
const V_MISSION = 0x3BA, V_TARGET = 0x41C, V_FLAGS = 0x428, M_CRUISE = 1, M_RAM = 15, M_BLOCK = 17, M_SWIM = 14, M_BOAT = 21;
// Its turn comes every COP_TURN ms, for the police cars this far from the player (COP_AREA, m); a car takes a rival closer than COP_TAKE and loses
// it past COP_LOSE. A rival that they hold still for COP_HELD ms is left alone for COP_EASE ms, so that it gets back in the race. COP_FASTER: how
// much faster than the rivals of the level they may go. From COP_SHOOT stars the officer beside the driver shoots at it from COP_RANGE m
const COP_TURN = 300, COP_AREA = 450, COP_TAKE = 200, COP_LOSE = 260, COP_HELD = 3500, COP_EASE = 8000, COP_FASTER = 12, COP_SHOOT = 3, COP_RANGE = 40;
// (a pistol or a shotgun does not shoot from a car: without one of COP_GUNS it gets the small machine gun of the drive-bys, weapon and model,
// while it is after a rival)
const COP_GUN = 28, COP_GUN_MODEL = 352, COP_PISTOL = 22, COP_GUNS = [28, 29, 32];
// The game has 1 to 3 police cars at a time (COP_CARS, by stars) and no new one while there are that many: the race lets it have one more for each
// rival still racing within COP_TAKE of the player, up to COP_MOST, coming one by one after the go (COP_RAMP ms each).
// Where that is: the game's record of the pursuit (pointer at P_DATA of the player's character, then its first field), with
// the most officers (+W_COPS, up to 10) and cars (+W_CARS) in it. The game sets both again each time the stars change, also when they go
// (with fewer than COP_FIRST stars it sends none)
const COP_FIRST = 2, COP_CARS = [0, 1, 2, 2, 2, 3, 3], COP_MOST = 8, COP_RAMP = 5000, P_DATA = 0x480, W_COPS = 0x19, W_CARS = 0x1A, STREET_CARS = 12;
const policeCars = (stars, rivals) => Math.min(COP_MOST, COP_CARS[stars] + rivals);
// In a race without traffic, the cars the game makes this far (m) go at once, even where the player looks (see 'cull')
const CULL_SEEN = 90;
// With the police in the race, a rival that stands still this long (ms) goes back to its last point even where the player sees it
const STILL_SEEN = 12000;
// The vehicles in their slots settle on the ground or the water for this long (ms), then they are held there until the go (see 'hold')
const SETTLE = 1200;
const NITRO = 1010; // the nitro of the player's vehicle (10 shots)
// The drivers of the rivals, one different character in each vehicle: people of the streets of the game (model, 4 man or 5 woman)
const DRIVERS = [[7, 4], [12, 5], [20, 4], [101, 4], [41, 5], [46, 4], [170, 4], [93, 5], [22, 4], [185, 4], [226, 5], [240, 4], [29, 4],
  [216, 5], [47, 4], [222, 4], [13, 5], [98, 4], [188, 4], [56, 5], [14, 4], [261, 4], [211, 5], [72, 4], [180, 4], [233, 5], [60, 4], [223, 4],
  [91, 5], [15, 4], [250, 4], [148, 5], [26, 4], [241, 4], [219, 5], [37, 4]];
// The levels of the rivals (race.npcLevel, 1 to 5). The races of the game give their rivals a grip of 1.5 (0423), the game's help with the
// handling (0A21), a speed of 60 that drops when the player falls far behind, and slow points before the sharp corners of each track. Here:
// top: the cruise speed on the ground; boat: on the water (02DB); grip: the traction; help: 0A21; judge: how much faster than it can they think
// they take a corner; brake: how hard they brake for one (m/s²); look: how many points after the next one they already see coming; inside: how
// far into the inside of a corner they drive (part of the radius of the point); nos: the nitro they get when the race has it (component 1009
// gives 2 shots, 1008 5 and 1010 10: the game's drivers use them on their own); resume: the speed (m/s) of a car or a boat put on a point (it
// goes on from there at once); lift: the speed of a plane put back in the air. In the air: air, its speed (part of the most the aircraft can do);
// turn, its tightest turn (degrees a second); wide, how far from the middle of the ring it goes through it, at random for each point (at most,
// part of the radius); miss: the chance (%) that it misses a point and has to turn back to it; gear: how long after it is
// wholly in the air it raises the landing gear (ms), which slows it down until then. No level waits for the player
const LEVELS = [
  { top: 46, boat: 44, grip: 1.15, help: 1, judge: 1.12, brake: 6.5, look: 0, inside: 0.15, nos: 1009, resume: 16, lift: 36, air: 0.86, turn: 26, wide: 0.7, miss: 18, gear: 3500 },
  { top: 52, boat: 52, grip: 1.25, help: 1, judge: 1.08, brake: 7, look: 0, inside: 0.25, nos: 1009, resume: 20, lift: 40, air: 0.9, turn: 30, wide: 0.62, miss: 11, gear: 2600 },
  { top: 58, boat: 60, grip: 1.3, help: 1, judge: 1.05, brake: 7, look: 1, inside: 0.35, nos: 1008, resume: 24, lift: 44, air: 0.94, turn: 34, wide: 0.55, miss: 5, gear: 1700 },
  { top: 66, boat: 68, grip: 1.4, help: 1, judge: 1.02, brake: 7, look: 1, inside: 0.5, nos: 1010, resume: 28, lift: 48, air: 0.97, turn: 38, wide: 0.45, miss: 3, gear: 900 },
  { top: 72, boat: 76, grip: 1.5, help: 1, judge: 1, brake: 7, look: 2, inside: 0.6, nos: 1010, resume: 32, lift: 52, air: 1, turn: 42, wide: 0.35, miss: 1, gear: 200 },
];
const raceLevel = (v) => LEVELS[Math.max(1, Math.min(5, Math.round(+v) || 3)) - 1];

// 15 m past `p`, in the way it came from `prev` (where the finish of a sprint points to)
const ahead = (p, prev) => {
  const dx = prev ? p.x - prev.x : 0, dy = prev ? p.y - prev.y : 1, len = Math.hypot(dx, dy) || 1;
  return { x: p.x + dx / len * 15, y: p.y + dy / len * 15, z: p.z };
};
const fbits = (v) => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, v, true); return d.getInt32(0, true); };

// Where the rivals stop after the finish, in the order they finish: along the way past the finish (in a circuit the track itself, in a sprint
// straight on), out of its checkpoint, two by two on the sides of the way (the middle stays free for those still coming), a row further for
// each two. On the water and in the air the places are further apart (a helicopter waits in the air, at the height of the finish).
// → [{ x, y, z }]
function finishSpots(pts, loop, count, category) {
  const n = pts.length, f = loop ? pts[0] : pts[n - 1];
  const sp = category === 'air' ? { first: 60, row: 35, side: 20 } : category === 'sea' ? { first: 40, row: 16, side: 8 } : { first: 25, row: 11, side: 3.5 };
  const first = Math.max(sp.first, Math.max(1, f.r) + sp.first * 0.6);
  // the way past the finish: the points of the track after it (circuit), or the line from the point before it (sprint)
  const way = loop ? [...pts.slice(0), pts[0]] : [f];
  const prev = loop ? null : pts[n - 2] || f;
  const along = (d) => {
    if (!loop) {
      let dx = f.x - prev.x, dy = f.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      return { x: f.x + dx * d, y: f.y + dy * d, z: f.z, dx, dy };
    }
    for (let j = 0; j + 1 < way.length; j++) {
      const p = way[j], q = way[j + 1], l = Math.hypot(q.x - p.x, q.y - p.y);
      if (l < 0.5) continue;
      const dx = (q.x - p.x) / l, dy = (q.y - p.y) / l;
      if (d <= l || j + 2 === way.length) return { x: p.x + dx * d, y: p.y + dy * d, z: p.z + (q.z - p.z) * Math.min(1, d / l), dx, dy };
      d -= l;
    }
    return { x: f.x, y: f.y, z: f.z, dx: 0, dy: 1 };
  };
  return Array.from({ length: count }, (_, k) => {
    const w = along(first + Math.floor(k / 2) * sp.row), side = k % 2 ? -sp.side : sp.side;
    return { x: w.x + w.dy * side, y: w.y - w.dx * side, z: w.z };                              // to the right: (forward y, -forward x)
  });
}

// What the rivals know of each point (worked out here, once): how fast they may reach it, so that they make the turn the way takes there and,
// from level 4, the turns of the points after it, and the spot they drive to, inside the corner. The tighter the turn and the shorter the
// straights around it, the smaller the curve a car can make there through the point (its radius goes as far as the point's own) and the slower
// it must go: v = sqrt(grip × curve radius). A rival brakes for it in time: it may be at sqrt(v² + 2 × brake × distance) that far from it.
// → [{ vc2 (the square, 1e6 = no limit), ax, ay }] by point
function cornerPlan(pts, loop, lv) {
  const n = pts.length;
  const at = (j) => (loop ? pts[(j % n + n) % n] : pts[j]);
  const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const turn = (j) => {
    const p = at(j), a = at(j - 1), b = at(j + 1);
    if (!p || !a || !b || p.air) return null;
    const l1 = len(a, p), l2 = len(p, b);
    if (l1 < 0.5 || l2 < 0.5) return null;
    const u1 = { x: (p.x - a.x) / l1, y: (p.y - a.y) / l1 }, u2 = { x: (b.x - p.x) / l2, y: (b.y - p.y) / l2 };
    const th = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
    if (th < 0.14) return null;                                                                 // under 8°: straight on
    const curve = Math.min((Math.max(1, p.r) + 3) / (1 / Math.cos(th / 2) - 1), Math.min(l1, l2) / 2 / Math.tan(th / 2));
    return { u1, u2, v: Math.max(6, Math.sqrt(6.5 * lv.grip * Math.max(0, curve))) * lv.judge };
  };
  const turns = pts.map((_, j) => turn(j));
  const tv = (j) => (loop ? turns[(j % n + n) % n] : turns[j])?.v ?? Infinity;
  return pts.map((p, j) => {
    let v2 = Infinity;
    if (lv.judge) {
      for (let m = 0, way = 0; m <= lv.look && (loop || j + m < n); m++) {
        if (m) way += len(at(j + m - 1), at(j + m));
        v2 = Math.min(v2, tv(j + m) ** 2 + 2 * lv.brake * way);
      }
    }
    const t = turns[j];
    let ax = p.x, ay = p.y;
    if (t && lv.inside) {
      const bx = t.u2.x - t.u1.x, by = t.u2.y - t.u1.y, bl = Math.hypot(bx, by);
      if (bl > 0.01) { ax += bx / bl * lv.inside * Math.max(1, p.r); ay += by / bl * lv.inside * Math.max(1, p.r); }
    }
    return { vc2: Number.isFinite(v2) ? Math.min(1e6, v2) : 1e6, ax, ay };
  });
}

// e: { pts: [{ x, y, z, r, air }], loop, laps, slot: { x, y, z, a }, rivals: [{ x, y, z, a }] (their places on the grid), park: { x, y, z, a }
// (where the vehicle the player came in goes when the race gives a new one), model (0 = the player's own), limit (seconds, 0 = none), stall (seconds
// without progress until the race is called off, 0 = never),
// prizes: [prize or null] by place, prize: { money, health, armour, weapon, ammo }, level (of the rivals, 1 to 5), nitro (the vehicles have
// nitro), back: { x, y, z, a } (where the player goes at the end, near the start and out of its marker; null = the player stays), text: { pos,
// lap, point, time, best, progress, left, go, done, timeout, stall, stallWhy, record, newRecord, oldRecord, lapRecord, oldLapRecord, prizes: [text by
// place] } (plain letters already, without %), stats: the records of the race, kept in a file beside the script (see cleoRaceStats.js)
export function raceCleoScript(e) {
  const a = new Asm();
  const n = e.pts.length;
  const loop = !!e.loop && n > 2;
  const laps = loop ? Math.max(1, Math.min(99, e.laps | 0)) : 1;
  const targets = loop ? n * laps : n - 1;
  const limit = Math.max(0, Math.min(5999, e.limit | 0)) * 1000;
  const stall = Math.max(0, Math.min(600, e.stall | 0)) * 1000;
  const prizes = e.prizes || [];
  const rivals = e.rivals || [];
  const s = e.slot, park = e.park || s;
  const NB = PT + n * PTS;                                                                     // where the rivals start in the memory
  const SB = NB + rivals.length * NPS;                                                         // their spots after the finish
  const HA = SB + rivals.length * 12;                                                          // where the text on the right is put together
  const lvl = raceLevel(e.level);
  const plan = cornerPlan(e.pts, loop, lvl);
  const spots = finishSpots(e.pts, loop, rivals.length, e.category);
  // what the race changes while it goes on: no damage (race.god), the traffic (race.traffic: none of the cars the game makes) and the wanted
  // level (race.wanted)
  const god = !!e.god, empty = e.traffic === 'none';
  const wanted = Math.max(0, Math.min(6, e.wanted | 0));
  // With no cars at all (01EB 0) the game makes no police cars either: they come out of the same count. So in a race without traffic but with
  // the police after the player, the game makes its cars as always, and the script deletes each ordinary one as soon as it is made, far away
  // and before it is seen (see 'cull')
  // The police is after the rivals too, except in the air (its cars cannot reach them, and its only helicopter stays with the player).
  // The vehicles of the race take the places of cars in the streets (STREET_CARS at once, the police too): with the police after the rivals, it
  // has room for them and for the police cars besides the usual ones
  const policed = wanted >= COP_FIRST && rivals.length > 0 && e.category !== 'air';
  const density = policed ? 1 + (rivals.length + 1 + policeCars(wanted, rivals.length)) / STREET_CARS : empty && wanted ? 1 : 0;
  // the opening shots (race.intro), for the vehicles on the grid and, in the air, for planes one after the other (see formation)
  const size = vehicleSize(e.model || RACE_DEFAULT_VEHICLE[e.category]) || [2.6, 5.5];
  const shots = !e.intro ? [] : [introShots(s, rivals, size), ...(rivals.length && e.category === 'air' ? [introShots(s, formation(s, rivals).column, size)] : [])];
  const ifc = (cond, ...args) => a.op(0x00D6, int(0)).op(cond, ...args);  // if (one condition); the jump that follows goes when it is false
  const no = (label) => a.op(0x004D, ref(label));
  const sound = (id) => a.op(0x018C, flt(0), flt(0), flt(0), int(id));
  const near = (r, ...xyz) => ifc(0x00FE, lv(PLAYER), ...xyz, r, r, r, int(0));
  // milliseconds in `src` → minutes, seconds, milliseconds (T2 is used)
  const split = (src, m, sec, ms) => {
    a.op(0x0A91, lv(src), int(60000), lv(m)).op(0x0A90, lv(m), int(60000), lv(T2)).op(0x0A8F, lv(src), lv(T2), lv(T2));
    a.op(0x0A91, lv(T2), int(1000), lv(sec)).op(0x0A90, lv(sec), int(1000), lv(ms)).op(0x0A8F, lv(T2), lv(ms), lv(ms));
  };
  // the start on the radar and the map: the game's race icon (the checkered flag, like the icons of the project, see blipsScript)
  const blip = () => a.op(0x02A8, flt(s.x), flt(s.y), flt(s.z), int(START_ICON), lv(BL));
  // 4 bytes at `base` + off (tmp keeps the address)
  const rd = (base, off, dst, tmp) => {
    if (!off) return a.op(0x0A8D, lv(base), int(4), int(0), lv(dst));
    return a.op(0x0A8E, lv(base), int(off), lv(tmp)).op(0x0A8D, lv(tmp), int(4), int(0), lv(dst));
  };
  const wr = (base, off, val, tmp) => {
    if (!off) return a.op(0x0A8C, lv(base), int(4), val, int(0));
    return a.op(0x0A8E, lv(base), int(off), lv(tmp)).op(0x0A8C, lv(tmp), int(4), val, int(0));
  };
  // the point of target `kv` in the memory → `out`: point kv + 1 (in a circuit the lap ends at the start, point 0); with `prev`, the point
  // before it (point kv: the start for target 0)
  const ptAt = (kv, out, tmp, prev = false) => {
    a.op(0x0085, lv(out), lv(kv));
    if (!prev) a.op(0x000A, lv(out), int(1));
    if (loop) a.op(0x0A91, lv(out), int(n), lv(tmp)).op(0x0A90, lv(tmp), int(n), lv(tmp)).op(0x0A8F, lv(out), lv(tmp), lv(out));
    a.op(0x0A90, lv(out), int(PTS), lv(out)).op(0x0A8E, lv(out), lv(MEM), lv(out)).op(0x000A, lv(out), int(PT));
  };

  const stats = raceStats(a, { st: e.stats, q: HA + HUD_BUF, loop, laps, targets, route: routeMark(e.pts, loop, laps, e.category), ifc, rd, wr, split });

  scriptStart(a);
  a.label('wp').op(0x0001, int(250));                                                         // waits for the player
  ifc(0x0256, int(0)); no('wp');
  a.op(0x01F5, int(0), lv(PLAYER));
  for (const v of [ST, CAR, BEST, NS]) a.op(0x0006, lv(v), int(0));
  // the points go into the memory of the script
  a.op(0x0AC8, int(HA + HUD_BUF + statsBytes(laps)), lv(MEM));
  stats.init();
  for (const h of [H_GCAR, H_MAXW, H_OWN, H_FRZ, H_COP]) wr(MEM, h, int(0), T0);
  a.op(0x0085, lv(T0), lv(MEM)).op(0x000A, lv(T0), int(PT));
  e.pts.forEach((p, j) => {
    const q = loop ? e.pts[(j + 1) % n] : (e.pts[j + 1] || ahead(p, e.pts[j - 1]));
    const c = plan[j];
    for (const v of [fbits(p.x), fbits(p.y), fbits(p.z), fbits(Math.max(1, p.r)), p.air ? 3 : 0, fbits(q.x), fbits(q.y), fbits(q.z), fbits(c.vc2), fbits(c.ax), fbits(c.ay)]) {
      a.op(0x0A8C, lv(T0), int(4), int(v), int(0)).op(0x000A, lv(T0), int(4));
    }
  });
  // and the rivals' spots after the finish
  if (spots.length) a.op(0x0085, lv(T0), lv(MEM)).op(0x000A, lv(T0), int(SB));
  for (const p of spots) {
    for (const v of [p.x, p.y, p.z]) a.op(0x0A8C, lv(T0), int(4), int(fbits(v)), int(0)).op(0x000A, lv(T0), int(4));
  }
  a.op(0x0006, lv(BL), int(0));                                                               // the icon of the start comes in the loop
  a.op(0x0ED1, int(1), ref('sv'), lv(SLOT));                                                  // CLEO+: 'sv' runs just before a save

  a.jump('loop');
  // while racing and while the result shows, the script runs at every frame (its text is drawn one frame at a time)
  a.label('fast').op(0x0001, int(0));
  a.jump('top');
  a.label('loop').op(0x0001, int(100));
  a.label('top');
  // after a save (see 'sv') the race is over
  ifc(0x0039, lv(ST), int(4)); no('nf');
  a.op(0x0006, lv(ST), int(0));
  a.label('nf');
  // the icon of the start (BL, 0 while away): like the icons of the game, it does not show while the player is in an interior
  a.op(0x09E8, lv(PLAYER), lv(T0));
  ifc(0x0039, lv(T0), int(0)); no('bi');
  ifc(0x0039, lv(BL), int(0)); no('bk');
  blip();
  a.jump('bk');
  a.label('bi');
  ifc(0x0039, lv(BL), int(0)); no('bo');
  a.jump('bk');
  a.label('bo');
  a.op(0x0164, lv(BL)).op(0x0006, lv(BL), int(0));
  a.label('bk');
  ifc(0x0019, lv(ST), int(1)); no('nbusy');
  a.op(0x01BD, lv(T0)).op(0x0AB3, int(BUSY_VAR), lv(T0));
  a.label('nbusy');
  ifc(0x0039, lv(ST), int(5)); no('n5');
  a.jump('res');
  a.label('n5');
  ifc(0x0039, lv(ST), int(3)); no('n3');
  a.jump('run');
  a.label('n3');
  ifc(0x0039, lv(ST), int(2)); no('n2');
  a.jump('cnt');
  a.label('n2');
  if (e.intro) {
    ifc(0x0039, lv(ST), int(6)); no('n6');
    a.jump('intro');
    a.label('n6');
  }
  ifc(0x0256, int(0)); no('loop');                                                             // dead or arrested: nothing until the player is back
  ifc(0x0039, lv(ST), int(1)); no('idle0');
  // the start marker is there: it goes when the player is far; the race begins when the player goes into it
  near(flt(NEAR), flt(s.x), flt(s.y), flt(s.z)); no('far');
  near(flt(START_R), flt(s.x), flt(s.y), flt(s.z + 1)); no('loop');
  ifc(0x0038, gv(ON_MISSION), int(0)); no('loop');                                             // a mission of the game or a sequence is on: not now
  a.op(0x01BD, lv(T0)).op(0x0AB4, int(BUSY_VAR), lv(T1)).op(0x0062, lv(T0), lv(T1));          // another race is on: not now
  ifc(0x0029, lv(T0), int(0)); no('mine');                                                      // (a time from another saved game is later than now)
  ifc(0x0019, lv(T0), int(BUSY)); no('loop');
  a.label('mine');
  a.op(0x0004, gv(ON_MISSION), int(1));                                                         // $ONMISSION: no mission nor sequence begins meanwhile
  a.op(0x06D6, lv(CP)).op(0x01B4, int(0), int(0));                                           // still from here to the go
  if (e.model) {
    wr(MEM, H_OWN, int(0), T1);
    ifc(0x00DF, lv(PLAYER)); no('foot');
    // out of the vehicle the player came in, which goes behind the grid (the new one is made where it stands) and comes back at the end
    a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0362, lv(PLAYER), flt(s.x), flt(s.y), flt(s.z + 1));
    a.op(0x00AB, lv(T0), flt(park.x), flt(park.y), flt(park.z)).op(0x0175, lv(T0), flt(park.a));
    wr(MEM, H_OWN, lv(T0), T1);
    a.label('foot');
    loadModel(a, e.model, 'car');
    a.op(0x00A5, int(e.model), flt(s.x), flt(s.y), flt(s.z + 1), lv(CAR)).op(0x0175, lv(CAR), flt(s.a));
    a.op(0x0249, int(e.model)).op(0x036A, lv(PLAYER), lv(CAR));
  } else {
    ifc(0x00DF, lv(PLAYER)); no('pf');
    a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x00AB, lv(T0), flt(s.x), flt(s.y), flt(s.z + 1)).op(0x0175, lv(T0), flt(s.a)).op(0x04BA, lv(T0), flt(0));
    a.jump('pd');
    a.label('pf');
    a.op(0x00A1, lv(PLAYER), flt(s.x), flt(s.y), flt(s.z + 1)).op(0x0173, lv(PLAYER), flt(s.a));
    a.label('pd');
  }
  // the vehicle stops dead in the slot: no speed, no spin (see 'hold')
  a.op(0x01BD, lv(T0));
  wr(MEM, H_SET, lv(T0), T1); wr(MEM, H_FRZ, int(0), T1);
  ifc(0x00DF, lv(PLAYER)); no('ps');
  a.op(0x03C0, lv(PLAYER), lv(T0));
  wr(MEM, H_FRZ, lv(T0), T1);
  a.op(0x0A97, lv(T0), lv(T1)).op(0x000A, lv(T1), int(0x44));
  for (let i = 0; i < 3; i++) a.op(0x0A8C, lv(T1), int(4), int(0), int(0)).op(0x000A, lv(T1), int(4));
  a.op(0x07DB, lv(T0), flt(0), flt(0), flt(0));
  if (e.category === 'air') {
    // a slot up in the air: it is held at once
    a.op(0x02CE, flt(s.x), flt(s.y), flt(s.z + 1), lv(J));
    ifc(0x0023, flt(s.z - 5), lv(J)); no('ps');
    wr(MEM, H_SET, int(1), T1);
    a.op(0x0085, lv(BM), lv(T0)).op(0x0050, ref('gearSky'));
  }
  a.label('ps');
  // the camera goes behind the player at once (like the races of the game), not through the vehicle
  a.op(0x0373).op(0x02EB);
  // no damage for the player and the player's vehicle (race.god); no cars in the streets (race.traffic): until the race is over
  if (god) a.op(0x02AB, lv(PLAYER), int(1), int(1), int(1), int(1), int(1)).op(0x04D8, lv(PLAYER), int(0)).op(0x0050, ref('gv'));
  if (empty) a.op(0x01EB, flt(0));
  if (e.nitro) {
    // the player's car gets nitro (not a bike, a boat or an aircraft)
    ifc(0x00DF, lv(PLAYER)); no('nn');
    a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0441, lv(T0), lv(T1));
    ifc(0x0A01, lv(T1)); no('nn');
    a.op(0x06E9, int(NITRO));
    a.label('nw').op(0x0001, int(0));
    ifc(0x06EA, int(NITRO)); no('nw');
    a.op(0x06E7, lv(T0), int(NITRO), lv(T1)).op(0x06EB, int(NITRO));
    a.label('nn');
  }
  if (rivals.length) a.op(0x0050, ref('spawn'));
  // the records are read and this race is written down as begun, while nobody races yet
  stats.load();
  a.op(0x0006, lv(K), int(0)).op(0x0006, lv(BEST), int(0)).op(0x0006, lv(TS), int(0));
  if (rivals.length) a.op(0x0085, lv(T0), lv(NS)).op(0x000A, lv(T0), int(1)); else a.op(0x0006, lv(T0), int(1));
  stats.begin(T0);
  if (e.intro) {
    // the opening shots first (the screen gets the black bands of the game's cutscenes, which hide the radar and the HUD)
    a.op(0x02A3, int(1)).op(0x0006, lv(CD), int(0)).op(0x01BD, lv(TL)).op(0x0006, lv(Y), int(0));
    if (shots.length > 1) {
      rd(MEM, H_KIND, T0, T1);
      ifc(0x0039, lv(T0), int(3)); no('iv');
      a.op(0x0006, lv(Y), int(1));
      a.label('iv');
    }
    a.op(0x0006, lv(ST), int(6));
    a.jump('fast');
  } else {
    a.op(0x0006, lv(CD), int(3)).op(0x01BD, lv(TL)).op(0x0006, lv(ST), int(2));
    a.jump('beat');
  }
  a.label('far');
  a.op(0x06D6, lv(CP)).op(0x0006, lv(ST), int(0));
  a.jump('loop');
  a.label('idle0');
  near(flt(NEAR), flt(s.x), flt(s.y), flt(s.z)); no('loop');
  near(flt(10), flt(s.x), flt(s.y), flt(s.z)); no('mk');                                       // still at the start (a race just ended there): not yet
  a.jump('loop');
  a.label('mk');
  a.op(0x06D5, int(2), flt(s.x), flt(s.y), flt(s.z), flt(s.x), flt(s.y), flt(s.z), flt(START_R), lv(CP));
  a.op(0x0006, lv(ST), int(1));
  a.jump('loop');

  // countdown: a beat every second (3, 2, 1, go)
  a.label('cnt');
  ifc(0x0256, int(0)); no('quit');
  ifc(0x8118, lv(PLAYER)); no('quit');
  a.op(0x0050, ref('hold'));
  a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(TL), lv(T1));
  ifc(0x001B, int(1000), lv(T1)); no('tick');
  a.jump('loop');
  a.label('tick');
  a.op(0x000A, lv(TL), int(1000)).op(0x000E, lv(CD), int(1));
  a.label('beat');
  for (const b of [3, 2, 1]) {
    ifc(0x0039, lv(CD), int(b)); no('b' + b);
    a.op(0x0ACB, str('~y~' + b), int(1000), int(4));
    sound(SND_BEAT);
    a.jump('loop');
    a.label('b' + b);
  }
  a.op(0x0ACB, str('~g~' + e.text.go), int(1000), int(4));
  sound(SND_GO);
  a.op(0x0050, ref('loose'));
  if (e.category === 'air') {
    // from a slot up in the air, a plane leaves at flying speed and a helicopter with its rotor at full speed
    ifc(0x00DF, lv(PLAYER)); no('gs');
    a.op(0x02CE, flt(s.x), flt(s.y), flt(s.z + 1), lv(J));
    ifc(0x0023, flt(s.z - 5), lv(J)); no('gs');
    a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x0441, lv(T0), lv(T1));
    ifc(0x081F, lv(T1)); no('gs1');
    a.op(0x0745, lv(T0)).op(0x04BA, lv(T0), flt(55));
    a.label('gs1');
    ifc(0x0820, lv(T1)); no('gs');
    a.op(0x0825, lv(T0));
    a.label('gs');
  }
  a.op(0x01B4, int(0), int(1));
  a.op(0x01BD, lv(TS)).op(0x0085, lv(TL), lv(TS)).op(0x0006, lv(K), int(0)).op(0x0006, lv(BEST), int(0)).op(0x0006, lv(ST), int(3));
  if (wanted) {
    // the police after the player (race.wanted), however high the game lets the wanted level go now
    a.op(0x050F, lv(T0)).op(0x000A, lv(T0), int(1));
    wr(MEM, H_MAXW, lv(T0), T1);
    ifc(0x0019, lv(T0), int(wanted)); no('wm');
    a.jump('wn');
    a.label('wm');
    a.op(0x01F0, int(wanted));
    a.label('wn');
    a.op(0x010D, int(0), int(wanted));
  }
  a.op(0x0050, ref('prog'));
  a.op(0x0050, ref('show'));
  if (rivals.length) {
    a.op(0x0006, lv(TA), int(0));
    wr(MEM, H_PLACE, int(1), T0);
    a.op(0x0050, ref('ngo'));
  }
  stats.go();
  a.jump('loop');

  if (e.intro) introCode(a, { shots, ifc, no });

  const clock = '%d:%02d.%03d';
  const L = (label) => `~y~${label} ~w~`;
  // The text on the right, one line under the other (lines: [{ f: format, args, or: [condition..., f, args] for another format when the
  // condition is false }, or { clock: [minutes, seconds, milliseconds or null], label, red } for a time]), with the place first when `racers`
  // (a variable) is not 0: NZ of `racers`. Each line is formatted (in the memory at T2) and drawn by itself, HUD_LINE lower than the one before
  // (TY: its height): a text drawn at once is cut after 128 letters
  const hudDraw = (lines, racers, tag) => {
    const piece = () => a.op(0x0085, lv(T2), lv(MEM)).op(0x000A, lv(T2), int(HA));
    piece();
    a.op(0x0007, lv(TY), flt(HUD_Y));
    const fmt = (f, args) => a.op(0x0AD3, lv(T2), str(f), ...args, END);
    // align: 2 to the right of x, 0 centered on it
    const put = (x, align) => a.op(0x0E63, lv(T2), int(3), x, lv(TY), flt(HUD_W), flt(HUD_TEXT_H), int(0), int(1), int(1), int(align),
      flt(align ? 0 : 640), int(0), int(255), int(255), int(255), int(255), int(1), int(0), int(0), int(0), int(0), int(255), int(0), int(0), int(0),
      int(0), int(0));
    const draw = () => put(flt(HUD_X), 2).op(0x000B, lv(TY), flt(HUD_LINE));
    // A time, from the right: each digit in its own box (J: the left edge of the boxes so far; SLOT and CD are used, the values are lost), the
    // ':' and the '.' in theirs, then the label
    const clockDraw = (l, k) => {
      const [m, sec, ms] = l.clock, col = l.red ? '~r~' : '~w~';
      const box = (w, f, args) => { a.op(0x000F, lv(J), flt(w * HUD_W / 2)); fmt(f, args); put(lv(J), 0); a.op(0x000F, lv(J), flt(w * HUD_W / 2)); };
      const digit = (v) => {
        a.op(0x0A91, lv(v), int(10), lv(CD)).op(0x0A90, lv(CD), int(10), lv(SLOT)).op(0x0A8F, lv(v), lv(SLOT), lv(SLOT)).op(0x0085, lv(v), lv(CD));
        box(DIGIT_BOX, col + '%d', [lv(SLOT)]);
      };
      a.op(0x0007, lv(J), flt(HUD_X));
      if (ms !== null) {
        for (let i = 0; i < 3; i++) digit(ms);
        box(SEP_BOX, col + '.', []);
      }
      digit(sec); digit(sec);
      box(SEP_BOX, col + ':', []);
      ifc(0x0019, lv(m), int(9)); no(tag + 'm' + k);
      digit(m);
      a.label(tag + 'm' + k);
      digit(m);
      a.op(0x000F, lv(J), flt(GAP_BOX * HUD_W));
      fmt('~y~' + l.label, []);
      put(lv(J), 2).op(0x000B, lv(TY), flt(HUD_LINE));
    };
    if (racers !== null) {
      ifc(0x0019, lv(racers), int(0)); no(tag + 'p');
      fmt(L(e.text.pos) + '%d/%d', [lv(NZ), lv(racers)]);
      draw();
      a.label(tag + 'p');
    }
    lines.forEach((l, k) => {
      if (l.when) {
        // only when its condition is true (then what its values need). Both use T2: where the line is put together comes back after them
        l.when[0](); no(tag + 'w' + k);
        l.when[1]?.();
        piece();
      }
      if (l.clock) {
        clockDraw(l, k);
        return;
      }
      if (l.or) {
        const [cond, f, args] = l.or;
        ifc(...cond); no(tag + 'o' + k);
        fmt(l.f, l.args);
        a.jump(tag + 'e' + k);
        a.label(tag + 'o' + k);
        fmt(f, args);
        a.label(tag + 'e' + k);
      } else fmt(l.f, l.args);
      draw();
      if (l.when) { a.label(tag + 'w' + k); piece(); }
    });
  };

  // racing (at every frame)
  a.label('run');
  ifc(0x0256, int(0)); no('quit');
  ifc(0x8118, lv(PLAYER)); no('quit');
  stats.move();
  // what the race changes, kept while it goes on (the game's own scripts may change it): the traffic, the wanted level (back up when the
  // player shakes the police off) and the damage proof vehicle (another one when the player changes vehicles)
  if (empty || policed) a.op(0x01EB, flt(density));
  if (empty && wanted) a.op(0x0050, ref('cull'));
  if (policed) a.op(0x0050, ref('cops'));
  if (wanted) {
    a.op(0x01C0, int(0), lv(T0));
    ifc(0x001B, int(wanted), lv(T0)); no('wk');
    a.op(0x010D, int(0), int(wanted));
    a.label('wk');
  }
  if (god) a.op(0x0050, ref('gv'));
  if (!rivals.length) {
    ptAt(K, J, T2);                                                                            // the point the player goes to
    rd(J, 0, X, T2); rd(J, 4, Y, T2); rd(J, 8, Z, T2); rd(J, 12, R, T2);
  } else {
    // the rivals in the air at every frame, the rest every 100 ms
    ifc(0x0019, lv(NS), int(0)); no('nf0');
    a.op(0x0050, ref('fly'));
    a.label('nf0');
    ptAt(K, J, T2);                                                                            // the point the player goes to
    rd(J, 0, X, T2); rd(J, 4, Y, T2); rd(J, 8, Z, T2); rd(J, 12, R, T2);
    ifc(0x0019, lv(NS), int(0)); no('nr');
    ifc(0x0019, lv(TA), int(99)); no('nr');
    a.op(0x0006, lv(TA), int(0));
    a.op(0x0050, ref('npc'));
    a.label('nr');
  }
  // progress: STALL_GAIN m closer to the point than ever (H_BD) since the last point; none for race.stall seconds, the race is called off
  if (stall) {
    a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ));
    a.op(0x050A, lv(NX), lv(NY), lv(NZ), lv(X), lv(Y), lv(Z), lv(NX));
    rd(MEM, H_BD, NY, T0);
    a.op(0x000F, lv(NY), flt(STALL_GAIN));
    ifc(0x0025, lv(NY), lv(NX)); no('sg');
    wr(MEM, H_BD, lv(NX), T0);
    a.op(0x01BD, lv(T1));
    wr(MEM, H_PROG, lv(T1), T0);
    a.jump('sk');
    a.label('sg');
    rd(MEM, H_PROG, T1, T0);
    a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(T1), lv(T0));
    ifc(0x0019, lv(T0), int(stall)); no('sk');
    a.jump('stall');
    a.label('sk');
  }
  a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(TS), lv(T1));
  if (limit) {
    // the time is over; else what is left, in minutes (NX) and seconds (NY)
    ifc(0x0029, lv(T1), int(limit)); no('tl');
    a.jump('tout');
    a.label('tl');
    a.op(0x0A8F, int(limit), lv(T1), lv(CD)).op(0x000A, lv(CD), int(999));
    a.op(0x0A91, lv(CD), int(60000), lv(NX)).op(0x0A90, lv(NX), int(60000), lv(TY)).op(0x0A8F, lv(CD), lv(TY), lv(CD)).op(0x0A91, lv(CD), int(1000), lv(NY));
  }
  split(T1, MM, SS, MS);
  a.op(0x0A90, lv(K), int(100), lv(J)).op(0x0A91, lv(J), int(targets), lv(J));                 // the progress: the points passed, in percent
  a.op(0x0085, lv(SLOT), lv(K)).op(0x000A, lv(SLOT), int(1));                                // the point the player goes to, from 1
  if (loop) {
    a.op(0x0A91, lv(K), int(n), lv(T1)).op(0x000A, lv(T1), int(1));                           // lap = target / points + 1
    ifc(0x0019, lv(T1), int(laps)); no('lk');
    a.op(0x0006, lv(T1), int(laps));
    a.label('lk');
    ifc(0x0039, lv(BEST), int(0)); no('bs');
    a.jump('bz');
    a.label('bs');
    split(BEST, BM, BS, BMS);
    a.label('bz');
  }
  // the place among the racers (with rivals: NZ of T0), the lap, the point, the progress, the time, the best lap (in a circuit) and the time left
  const lines = [];
  if (loop) lines.push({ f: L(e.text.lap) + '%d/%d', args: [lv(T1), int(laps)] });
  lines.push({ f: L(e.text.point) + '%d/%d', args: [lv(SLOT), int(targets)] });
  lines.push({ f: L(e.text.progress) + '%d%%', args: [lv(J)] });
  lines.push({ clock: [MM, SS, MS], label: e.text.time });
  if (loop) lines.push({ f: L(e.text.best) + '--:--.---', args: [], or: [[0x0039, lv(BEST), int(0)], L(e.text.best) + clock, [lv(BM), lv(BS), lv(BMS)]] });
  if (limit) lines.push({ clock: [NX, NY, null], label: e.text.left, red: true });
  if (rivals.length) {
    a.op(0x0006, lv(T0), int(0));
    ifc(0x0019, lv(NS), int(0)); no('h0');
    a.op(0x0085, lv(T0), lv(NS)).op(0x000A, lv(T0), int(1));                                  // the racers: the player and the rivals
    rd(MEM, H_PLACE, NZ, TY);
    a.label('h0');
  }
  hudDraw(lines, rivals.length ? T0 : null, 'hud');
  ifc(0x00FE, lv(PLAYER), lv(X), lv(Y), lv(Z), lv(R), lv(R), lv(R), int(0)); no('fast');
  // the point was reached
  a.op(0x06D6, lv(CP)).op(0x0164, lv(CB));
  sound(SND_POINT);
  a.op(0x000A, lv(K), int(1));
  a.op(0x0050, ref('prog'));
  if (loop) {
    // a lap ends at every n points: its time, and the best one
    a.op(0x0A91, lv(K), int(n), lv(T1)).op(0x0A90, lv(T1), int(n), lv(T1));
    ifc(0x003B, lv(T1), lv(K)); no('nl');
    a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(TL), lv(T1)).op(0x0085, lv(TL), lv(T0));
    stats.lap(n);
    ifc(0x0039, lv(BEST), int(0)); no('bb');
    a.jump('nb');
    a.label('bb');
    ifc(0x001D, lv(BEST), lv(T1)); no('nl');                                                   // best > this lap
    a.label('nb');
    a.op(0x0085, lv(BEST), lv(T1));
    a.label('nl');
  }
  ifc(0x0039, lv(K), int(targets)); no('nx');
  // the end: the place (after the rivals that already finished), the time of the race, and the best lap in a circuit. The result stays on the
  // right for a while (state 5: TS keeps the racers, TL until when)
  a.op(0x01BD, lv(T1)).op(0x0A8F, lv(T1), lv(TS), lv(T1));
  wr(MEM, H_RT, lv(T1), T0);
  if (wanted) a.op(0x0050, ref('unw'));
  a.op(0x0006, lv(NZ), int(1)); // after 'unw': sending the police away uses this variable
  a.op(0x0006, lv(TS), int(0));
  if (rivals.length) {
    ifc(0x0019, lv(NS), int(0)); no('p1');
    rd(MEM, H_FIN, NZ, T0);
    a.op(0x000A, lv(NZ), int(1)).op(0x0085, lv(TS), lv(NS)).op(0x000A, lv(TS), int(1));
    a.label('p1');
  }
  if (loop) split(BEST, BM, BS, BMS);
  a.op(0x0ACB, str('~y~' + e.text.done), int(4000), int(4));
  sound(SND_DONE);
  if (empty || policed) a.op(0x01EB, flt(empty ? 0 : 1));
  prizes.forEach((p, k) => {
    if (!p) return;
    ifc(0x0039, lv(NZ), int(k + 1)); no('np' + k);
    givePrize(a, p, (e.text.prizes || [])[k], 'z' + k);
    a.label('np' + k);
  });
  // the result is kept for the text (the rivals' turns use its variables); the rivals go on racing and stop past the finish
  wr(MEM, H_RP, lv(NZ), T1);
  stats.finish();
  stats.over(RES_DONE);
  a.op(0x01BD, lv(TL)).op(0x000A, lv(TL), int(RESULT_MS)).op(0x0006, lv(ST), int(5));
  a.jump('loop');
  a.label('nx');
  a.op(0x0050, ref('show'));
  a.jump('fast');

  // the result, on the right (at every frame) until its time is over; then the race ends (back to the start, when the race says so)
  a.label('res');
  ifc(0x0256, int(0)); no('rd0');
  a.op(0x01BD, lv(T0));
  ifc(0x001D, lv(T0), lv(TL)); no('rq');
  a.jump('end');
  a.label('rd0');
  a.op(0x0050, ref('free'));
  a.jump('loop');
  a.label('rq');
  if (rivals.length) {
    ifc(0x0019, lv(NS), int(0)); no('rr0');
    a.op(0x0050, ref('fly'));
    ifc(0x0019, lv(TA), int(99)); no('rr0');
    a.op(0x0006, lv(TA), int(0));
    a.op(0x0050, ref('npc'));
    a.label('rr0');
  }
  rd(MEM, H_RT, T1, T0);
  split(T1, MM, SS, MS);
  if (loop) split(BEST, BM, BS, BMS);
  rd(MEM, H_RP, NZ, T0);
  // under the time of this race, the best one before it, when there is one: a new record says so and shows the one it beat; the same for the laps
  const result = [{ f: L(e.text.time) + clock, args: [lv(MM), lv(SS), lv(MS)] }];
  const record = (prev, now, news, label, old) => {
    const had = () => { prev(T0); ifc(0x0019, lv(T0), int(0)); };
    const beat = () => { prev(T0); now(T1); ifc(0x001D, lv(T0), lv(T1)); };
    if (news) result.push({ f: `~g~${news}`, args: [], when: [beat] });
    const time = () => { prev(T0); split(T0, X, Y, Z); now(T1); };
    result.push({ f: L(old) + clock, args: [lv(X), lv(Y), lv(Z)], when: [had, time], or: [[0x001D, lv(T0), lv(T1)], L(label) + clock, [lv(X), lv(Y), lv(Z)]] });
  };
  record(stats.prev, (v) => rd(MEM, H_RT, v, SLOT), e.text.newRecord, e.text.record, e.text.oldRecord);
  if (loop) {
    result.push({ f: L(e.text.best) + clock, args: [lv(BM), lv(BS), lv(BMS)] });
    record(stats.prevLap, (v) => a.op(0x0085, lv(v), lv(BEST)), '', e.text.lapRecord, e.text.oldLapRecord);
  }
  hudDraw(result, rivals.length ? TS : null, 'res');
  a.jump('fast');

  // the time is over: the race ends without a result
  if (limit) {
    a.label('tout');
    a.op(0x06D6, lv(CP)).op(0x0164, lv(CB));
    a.op(0x0ACB, str('~r~' + e.text.timeout), int(4000), int(4));
    stats.over(RES_TIME);
    a.jump('end');
  }

  // no progress for a long while: the race is called off
  if (stall) {
    a.label('stall');
    a.op(0x06D6, lv(CP)).op(0x0164, lv(CB));
    a.op(0x0ACB, str('~r~' + e.text.stall), int(4000), int(4));
    a.op(0x0ACA, str(e.text.stallWhy));
    stats.over(RES_STALL);
  }

  // The end of the race (not by death or arrest): the player goes back near the start when the race says so
  a.label('end');
  a.op(0x0050, ref(e.back ? 'home' : 'free'));
  a.jump('loop');

  // the player died or was arrested: the race ends without a result, where the player is
  a.label('quit');
  if (e.intro) {
    ifc(0x0039, lv(ST), int(6)); no('qi');
    a.op(0x02A3, int(0)).op(0x02EB);
    a.label('qi');
  }
  ifc(0x0039, lv(ST), int(3)); no('qc');
  a.op(0x06D6, lv(CP)).op(0x0164, lv(CB));
  a.label('qc');
  ifc(0x0118, lv(PLAYER)); no('qa');
  stats.over(RES_DIED);
  a.jump('qb');
  a.label('qa');
  stats.over(RES_ARREST);
  a.label('qb');
  a.op(0x01B4, int(0), int(1));
  a.op(0x0050, ref('free'));
  a.jump('loop');

  // The race is over: what it changed goes back (the traffic, the wanted level, the damage), the rivals are deleted and so is the race
  // vehicle, unless the player is in it: then it goes back to the game (it goes away when nobody sees it). A new race may begin
  a.label('free');
  a.op(0x0050, ref('loose'));
  if (empty || policed) a.op(0x01EB, flt(1));
  if (wanted) a.op(0x0050, ref('unw'));
  if (god) {
    a.op(0x02AB, lv(PLAYER), int(0), int(0), int(0), int(0), int(0)).op(0x04D8, lv(PLAYER), int(1));
    rd(MEM, H_GCAR, T1, T2);
    a.op(0x0050, ref('gu'));
    wr(MEM, H_GCAR, int(0), T2);
  }
  ifc(0x0039, lv(CAR), int(0)); no('fc');
  a.jump('fd');
  a.label('fc');
  ifc(0x00DB, lv(PLAYER), lv(CAR)); no('fe');
  a.op(0x01C3, lv(CAR));
  a.jump('ff');
  a.label('fe');
  ifc(0x056E, lv(CAR)); no('ff');
  a.op(0x00A6, lv(CAR));
  a.label('ff');
  a.op(0x0006, lv(CAR), int(0));
  a.label('fd');
  if (rivals.length) a.op(0x0050, ref('nfree'));
  a.op(0x0006, lv(ST), int(0)).op(0x0004, gv(ON_MISSION), int(0));
  a.op(0x0051);

  if (wanted) {
    // the wanted level goes, and the game's highest one is what it was before the race
    a.label('unw');
    rd(MEM, H_MAXW, T1, T2);
    ifc(0x0039, lv(T1), int(0)); no('uw');
    a.op(0x0051);
    a.label('uw');
    a.op(0x0110, int(0)).op(0x000E, lv(T1), int(1)).op(0x01F0, lv(T1));
    wr(MEM, H_MAXW, int(0), T2);
    if (policed) a.op(0x0050, ref('copsOff'));
    a.op(0x0051);
  }

  if (empty && wanted) {
    // The cars the game just made for the streets go, where the player does not see them, or far ahead (CULL_SEEN m or more: the game makes them
    // there, in sight of a player who drives fast, and they go before the first frame that shows them): not the police, nor the ambulances and the fire trucks
    // (they come when they are needed), nor the ones parked in the map or made by a script (+0x4A4 of a vehicle: 1 = made for the streets), nor
    // one close to the player (T0 to T2, J, NX, NY, NZ, MM, SS and MS are used)
    a.label('cull');
    a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ));
    const next = (more) => ifc(0x0AE2, lv(NX), lv(NY), lv(NZ), flt(500), int(more), int(1), lv(T0));
    next(0); no('cu9');
    a.label('cu1');
    a.op(0x0A97, lv(T0), lv(T1)).op(0x000A, lv(T1), int(0x4A4)).op(0x0A8D, lv(T1), int(1), int(0), lv(T2));
    ifc(0x0039, lv(T2), int(1)); no('cu8');
    a.op(0x0A97, lv(T0), lv(T1)).op(0x000A, lv(T1), int(V_FLAGS)).op(0x0A8D, lv(T1), int(1), int(0), lv(T1));
    ifc(0x88B7, lv(T1), int(0)); no('cu8');
    a.op(0x0441, lv(T0), lv(T1));
    for (const m of CALLED_OUT) { ifc(0x8039, lv(T1), int(m)); no('cu8'); }
    a.op(0x00AA, lv(T0), lv(MM), lv(SS), lv(MS)).op(0x0509, lv(NX), lv(NY), lv(MM), lv(SS), lv(J));
    ifc(0x0021, lv(J), flt(30)); no('cu8');
    ifc(0x0021, lv(J), flt(CULL_SEEN)); no('cu7');
    a.jump('cu6');
    a.label('cu7');
    ifc(0x82CA, lv(T0)); no('cu8');
    a.label('cu6');
    a.op(0x00A6, lv(T0));
    a.label('cu8');
    next(1); no('cu9');
    a.jump('cu1');
    a.label('cu9');
    a.op(0x0051);
  }

  if (god) {
    // The vehicle the player is in gets no damage (the one before gets it back)
    a.label('gv');
    ifc(0x00DF, lv(PLAYER)); no('gv9');
    a.op(0x03C0, lv(PLAYER), lv(T0));
    rd(MEM, H_GCAR, T1, T2);
    ifc(0x003B, lv(T0), lv(T1)); no('gv1');
    a.jump('gv9');
    a.label('gv1');
    a.op(0x0050, ref('gu'));
    a.op(0x02AC, lv(T0), int(1), int(1), int(1), int(1), int(1)).op(0x03F5, lv(T0), int(0)).op(0x0852, lv(T0), int(0));
    wr(MEM, H_GCAR, lv(T0), T2);
    a.label('gv9');
    a.op(0x0051);
    // vehicle T1 (0: none) gets damage again, if it is still there
    a.label('gu');
    ifc(0x0039, lv(T1), int(0)); no('gu1');
    a.op(0x0051);
    a.label('gu1');
    ifc(0x056E, lv(T1)); no('gu2');
    a.op(0x02AC, lv(T1), int(0), int(0), int(0), int(0), int(0)).op(0x03F5, lv(T1), int(1)).op(0x0852, lv(T1), int(1));
    a.label('gu2');
    a.op(0x0051);
  }

  // Back to the start, to the slot right behind the one the player started in (the screen goes dark meanwhile, and the rivals and the race
  // vehicle go then): in the vehicle the player is in, in the one the player came in when the race gave a new one, or on foot
  if (e.back) {
    const b = e.back;
    a.label('home');
    a.op(0x016A, int(500), int(0)).op(0x0001, int(600));
    ifc(0x0039, lv(CAR), int(0)); no('hc');
    a.jump('hx');
    a.label('hc');
    ifc(0x00DB, lv(PLAYER), lv(CAR)); no('hx');
    a.op(0x0362, lv(PLAYER), flt(b.x), flt(b.y), flt(b.z + 1));
    a.label('hx');
    a.op(0x0050, ref('free'));
    ifc(0x00DF, lv(PLAYER)); no('hf');
    a.op(0x03C0, lv(PLAYER), lv(T0)).op(0x00AB, lv(T0), flt(b.x), flt(b.y), flt(b.z + 1)).op(0x0175, lv(T0), flt(b.a)).op(0x04BA, lv(T0), flt(0));
    a.jump('hd');
    a.label('hf');
    if (e.model) {
      rd(MEM, H_OWN, T0, T1);
      ifc(0x0039, lv(T0), int(0)); no('ho');
      a.jump('hw');
      a.label('ho');
      ifc(0x056E, lv(T0)); no('hw');
      ifc(0x8119, lv(T0)); no('hw');
      a.op(0x00AB, lv(T0), flt(b.x), flt(b.y), flt(b.z + 1)).op(0x0175, lv(T0), flt(b.a)).op(0x04BA, lv(T0), flt(0)).op(0x036A, lv(PLAYER), lv(T0));
      a.jump('hd');
      a.label('hw');
    }
    a.op(0x00A1, lv(PLAYER), flt(b.x), flt(b.y), flt(b.z + 1)).op(0x0173, lv(PLAYER), flt(b.a));
    a.label('hd');
    a.op(0x0373).op(0x02EB).op(0x0001, int(100)).op(0x016A, int(500), int(1));
    a.op(0x0051);
  }

  // Once they settled on the ground or the water (SETTLE), the player's vehicle and the rivals' are held where they are until the go, lined up with
  // their slots (on a slope as they lie): nothing moves them, no key, no knock, no wave (T0 to T2, J, CD of the rivals' memory in SLOT, NX, NY, NZ,
  // MM and SS are used)
  a.label('hold');
  rd(MEM, H_SET, T1, T2);
  ifc(0x0039, lv(T1), int(0)); no('ho1');
  a.op(0x0051);
  a.label('ho1');
  a.op(0x01BD, lv(T0)).op(0x0A8F, lv(T0), lv(T1), lv(T0));
  ifc(0x0019, lv(T0), int(SETTLE)); no('ho9');
  wr(MEM, H_SET, int(0), T2);
  rd(MEM, H_FRZ, T0, T2);
  ifc(0x8039, lv(T0), int(0)); no('ho4');
  ifc(0x056E, lv(T0)); no('ho4');
  // knocked out of the slot while it settled: back into it
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(NZ)).op(0x0509, lv(NX), lv(NY), flt(s.x), flt(s.y), lv(MM)).op(0x0174, lv(T0), lv(SS));
  a.op(0x000B, lv(SS), flt(180 - s.a)).op(0x0656, lv(SS), lv(SS)).op(0x000B, lv(SS), flt(-180)).op(0x0097, lv(SS)); // (0656: an angle from 0 to 360)
  ifc(0x0023, flt(0.3), lv(MM)); no('ho2');
  ifc(0x0023, flt(1), lv(SS)); no('ho2');
  a.jump('ho3');
  a.label('ho2');
  a.op(0x00AB, lv(T0), flt(s.x), flt(s.y), lv(NZ)).op(0x00AA, lv(T0), lv(NX), lv(NY), lv(MM));  // (the game puts it that much higher)
  a.op(0x0063, lv(MM), lv(NZ)).op(0x0063, lv(NZ), lv(MM));
  a.op(0x00AB, lv(T0), flt(s.x), flt(s.y), lv(NZ)).op(0x0175, lv(T0), flt(s.a));
  a.label('ho3');
  a.op(0x0519, lv(T0), int(1));
  a.label('ho4');
  if (rivals.length) {
    a.op(0x0085, lv(SLOT), lv(MEM)).op(0x000A, lv(SLOT), int(NB)).op(0x0085, lv(J), lv(NS));
    a.label('ho5');
    ifc(0x0019, lv(J), int(0)); no('ho9');
    rd(SLOT, N_CAR, T0, T2);
    ifc(0x8119, lv(T0)); no('ho6');
    a.op(0x0519, lv(T0), int(1));
    a.label('ho6');
    a.op(0x000A, lv(SLOT), int(NPS)).op(0x000E, lv(J), int(1));
    a.jump('ho5');
  }
  a.label('ho9');
  a.op(0x0051);
  if (e.category === 'air') {
    // Aircraft BM starts up in the air: its landing gear is up, when it has one that goes up (MM is used)
    a.label('gearSky');
    a.op(0x0441, lv(BM), lv(MM));
    ifc(0x081F, lv(MM)); no('gs9');
    a.op(0x0A97, lv(BM), lv(MM)).op(0x000A, lv(MM), int(V_FLYING)).op(0x0A8D, lv(MM), int(4), int(0), lv(MM));
    ifc(0x8039, lv(MM), int(0)); no('gs9');
    a.op(0x000A, lv(MM), int(FLY_GEAR)).op(0x0A8D, lv(MM), int(4), int(0), lv(MM));
    ifc(0x0023, flt(1), lv(MM)); no('gs9');
    a.op(0x08E6, lv(BM), int(1));
    a.label('gs9');
    a.op(0x0051);
  }
  // The player's vehicle may move again (the rivals' do in 'ngo')
  a.label('loose');
  rd(MEM, H_FRZ, T0, T2);
  wr(MEM, H_FRZ, int(0), T2); wr(MEM, H_SET, int(0), T2);
  ifc(0x8039, lv(T0), int(0)); no('lo9');
  ifc(0x056E, lv(T0)); no('lo9');
  a.op(0x0519, lv(T0), int(0));
  a.label('lo9');
  a.op(0x0051);

  // Progress in the race now (a point passed, or the start): see STALL_GAIN
  a.label('prog');
  a.op(0x01BD, lv(T0));
  wr(MEM, H_PROG, lv(T0), T1);
  wr(MEM, H_BD, int(fbits(1e9)), T1);
  a.op(0x0051);

  // The checkpoint of target K (the last target is the finish)
  a.label('show');
  ptAt(K, J, T2);
  rd(J, 0, X, T2); rd(J, 4, Y, T2); rd(J, 8, Z, T2); rd(J, 12, R, T2); rd(J, 16, TY, T2); rd(J, 20, NX, T2); rd(J, 24, NY, T2); rd(J, 28, NZ, T2);
  ifc(0x0039, lv(K), int(targets - 1)); no('sf');
  a.op(0x000A, lv(TY), int(1));                                                               // 1 and 4: the finish flag
  a.label('sf');
  a.op(0x06D5, lv(TY), lv(X), lv(Y), lv(Z), lv(NX), lv(NY), lv(NZ), lv(R), lv(CP));
  a.op(0x018A, lv(X), lv(Y), lv(Z), lv(CB)).op(0x018B, lv(CB), int(2));
  a.op(0x0051);

  if (rivals.length) rivalsCode(a, { e, rivals, loop, n, targets, NB, SB, lvl, god, ifc, no, rd, wr, ptAt });

  // Just before a save (see 0ED1): the race ends and its marks go (the icon of the start comes back in the loop)
  a.label('sv');
  ifc(0x0039, lv(BL), int(0)); no('vb');
  a.jump('vn');
  a.label('vb');
  a.op(0x0164, lv(BL)).op(0x0006, lv(BL), int(0));
  a.label('vn');
  ifc(0x0039, lv(ST), int(1)); no('v1');
  a.op(0x06D6, lv(CP));
  a.label('v1');
  ifc(0x0039, lv(ST), int(3)); no('v3');
  a.op(0x06D6, lv(CP)).op(0x0164, lv(CB));
  a.label('v3');
  ifc(0x0039, lv(ST), int(2)); no('v2');
  a.op(0x01B4, int(0), int(1));
  a.label('v2');
  if (e.intro) {
    ifc(0x0039, lv(ST), int(6)); no('v6');
    a.op(0x02A3, int(0)).op(0x01B4, int(0), int(1)).op(0x02EB);
    a.label('v6');
  }
  ifc(0x0019, lv(ST), int(1)); no('vf');                                                      // a race going on: it ends
  ifc(0x8039, lv(ST), int(5)); no('vs');                                                      // (already finished)
  ifc(0x8039, lv(ST), int(4)); no('vs');
  stats.over(RES_CANCEL);
  a.label('vs');
  a.op(0x0050, ref('free'));
  a.label('vf');
  a.op(0x0006, lv(ST), int(4));
  a.op(0x0ED0);
  stats.code();
  return a.build();
}

// The opening shots of a race: three moves of the camera over the vehicles at the start (`s`, the player's slot, and `others`; the vehicle
// of the race is [W, L] wide and long): a wide one from high in front coming down to the side, a low one along the side of the grid, then one
// from in front of the player's vehicle round its side to behind it, where the game's camera takes over (the last move is in two parts). Each
// can go a few ways (on the right, on the left, from above): the script takes the first one that sees the vehicles all along and does not
// go through a building (06BD), or the last one when none does. Positions are worked out ahead of `s` (u), to its right (v) and above it (h)
function introShots(s, others, [W, L]) {
  const fx = -Math.sin(s.a * Math.PI / 180), fy = Math.cos(s.a * Math.PI / 180);
  const at = ([u, v, h]) => ({ x: s.x + fx * u + fy * v, y: s.y + fy * u - fx * v, z: s.z + h });
  const us = [0, ...others.map((g) => (g.x - s.x) * fx + (g.y - s.y) * fy)];
  const vs = [0, ...others.map((g) => (g.x - s.x) * fy - (g.y - s.y) * fx)];
  const R = Math.max(W, L), hv = Math.min(6, Math.max(1.4, R * 0.25));                       // hv: about how tall the vehicle is
  const minU = Math.min(...us) - L / 2, maxU = Math.max(...us) + L / 2, minV = Math.min(...vs) - W / 2, maxV = Math.max(...vs) + W / 2;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2, span = maxU - minU, width = maxV - minV;
  const seg = (from, to, look0, look1, ms, ease) => ({ from: at(from), to: at(to), look0: at(look0), look1: at(look1), ms, ease });
  const way = (...segs) => ({ segs, checks: segs.flatMap((g) => [[g.from, g.look0], [g.to, g.look1], [g.from, g.to]]) });
  // 1: from high in front, coming down to the side, looking at the grid
  const D = Math.max(span, width) * 0.35 + 2 * R + 10;
  // (above the trees: their leaves are not in the way of 06BD)
  const wide = (k) => way(seg([maxU + D, cv + k * (width / 2 + D * 0.8), Math.max(30, D * 0.55)], [maxU + D * 0.25, cv + k * (width / 2 + D * 0.9), Math.max(24, D * 0.3)],
    [cu + span * 0.25, cv, hv / 2], [cu, cv, hv / 2], INTRO_MS[0], 0));
  const wideHigh = way(seg([maxU + D * 0.6, cv, Math.max(40, D * 0.9)], [maxU + D * 0.2, cv, Math.max(32, D * 0.7)], [cu, cv, 0], [cu, cv, 0], INTRO_MS[0], 0));
  // 2: low along the side of the grid, from behind it towards its front (at most so fast), looking ahead into it
  const gap = Math.max(2.5, R * 0.4), hb = hv * 0.8 + 0.6, u0 = minU - L * 1.2, u1 = Math.min(maxU + L * 0.3, u0 + 30 + R * 3);
  const side = (k) => way(seg([u0, k > 0 ? maxV + gap : minV - gap, hb], [u1, k > 0 ? maxV + gap : minV - gap, hb],
    [u0 + L * 2.7, cv, hv * 0.4], [u1 + L * 2.2, cv, hv * 0.4], INTRO_MS[1], 0));
  const sideHigh = way(seg([u0, cv, hv + 6 + R * 0.3], [u1, cv, hv + 6 + R * 0.3], [u0 + L * 3, cv, 0], [u1 + L * 4, cv, 0], INTRO_MS[1], 0));
  // 3: from in front of the player's vehicle round its side to behind it, a little above it, looking ahead at the end
  const sv = W / 2 + Math.max(2.5, R * 0.45), fu = L / 2 + Math.max(4, L * 0.7), hc = Math.max(1.2, hv * 0.6), top = hv + 3 + R * 0.3;
  const end = [-(L / 2 + Math.max(4.5, L * 0.55)), 0, Math.max(1.9, hv * 0.9 + 0.6)], ahead = [L / 2 + 6, 0, hv / 2], mid = [0, 0, hv * 0.4];
  const round = (k) => way(seg([fu, k * sv * 1.4, hc], [-L * 0.2, k * sv, hc + 0.3], mid, mid, INTRO_MS[2], 0),
    seg([-L * 0.2, k * sv, hc + 0.3], end, mid, ahead, INTRO_MS[3], 1));
  const roundHigh = way(seg([fu + 2, 0, top + 1], [-L * 0.7, 0, top], mid, mid, INTRO_MS[2], 0), seg([-L * 0.7, 0, top], end, mid, ahead, INTRO_MS[3], 1));
  return [[wide(1), wide(-1), wideHigh], [side(-1), side(1), sideHigh], [round(1), round(-1), roundHigh]];
}

// The opening shots, one move of the camera after the other (state 6, every frame; see introShots): TL when the next one begins, CD which one,
// Y the layout of the rivals, X the way the third move went (its second part goes on from there). The button that gets in and out of a
// vehicle skips them. Then the game's camera comes back behind the player, and the countdown begins
function introCode(a, { shots, ifc, no }) {
  const P = (p) => [flt(p.x), flt(p.y), flt(p.z)];
  const cam = (g) => a.op(0x0936, ...P(g.from), ...P(g.to), int(g.ms), int(g.ease)).op(0x0920, ...P(g.look0), ...P(g.look1), int(g.ms), int(g.ease));
  a.label('intro');
  ifc(0x0256, int(0)); no('quit');
  ifc(0x8118, lv(PLAYER)); no('quit');
  ifc(0x00E1, int(0), int(SKIP_BUTTON)); no('in0');
  a.jump('ie');
  a.label('in0');
  a.op(0x0050, ref('hold'));
  a.op(0x01BD, lv(T0));
  ifc(0x001D, lv(TL), lv(T0)); no('in1');
  a.jump('fast');
  a.label('in1');
  INTRO_MS.forEach((ms, i) => {
    ifc(0x0039, lv(CD), int(i)); no('ix' + i);
    shots.forEach((set, v) => {
      const more = v < shots.length - 1;
      if (more) { ifc(0x0039, lv(Y), int(v)); no(`iy${i}_${v}`); }
      const ways = set[Math.min(i, 2)];
      ways.forEach((w, j) => {
        const last = j === ways.length - 1, skip = `ic${i}_${v}_${j}`;
        if (!last && i < 3) for (const [p, q] of w.checks) { ifc(0x06BD, ...P(p), ...P(q), int(1), int(0), int(0), int(1), int(0)); no(skip); }
        if (!last && i === 3) { ifc(0x0039, lv(X), int(j)); no(skip); }
        cam(w.segs[i === 3 ? 1 : 0]);
        if (i === 2) a.op(0x0006, lv(X), int(j));
        a.jump(`id${i}`);
        if (!last) a.label(skip);
      });
      if (more) a.label(`iy${i}_${v}`);
    });
    a.label(`id${i}`);
    a.op(0x000A, lv(TL), int(ms)).op(0x000A, lv(CD), int(1));
    a.jump('fast');
    a.label('ix' + i);
  });
  a.label('ie');
  a.op(0x02A3, int(0)).op(0x0373).op(0x02EB);
  a.op(0x0006, lv(CD), int(3)).op(0x01BD, lv(TL)).op(0x0006, lv(ST), int(2));
  a.jump('beat');
}

// Where the rivals start: on the grid, but planes of the game's drivers do not go around anything: one behind the player would run into the
// player's plane while it gets going, and two side by side touch wings when they leave the ground. So planes start one after the other in front
// of the player's slot `s`, each in the column of its slot, a row of the grid apart (PLANE_ROW at least): `column`. `sideOf(k)`: the side rival
// k flies on by the points (1 right, -1 left): two rivals in a row of the formation (same height) on opposite sides, the one more to the right
// on the grid on the right, so they do not cross
function formation(s, rivals) {
  const fx = -Math.sin(s.a * Math.PI / 180), fy = Math.cos(s.a * Math.PI / 180);
  const along = rivals.map((g) => (g.x - s.x) * fx + (g.y - s.y) * fy);
  const rows = [0, ...along].sort((p, q) => p - q), gaps = rows.slice(1).map((d, i) => d - rows[i]).filter((d) => d > 1);
  const rowGap = Math.max(PLANE_ROW, gaps.length ? Math.min(...gaps) : 0);
  const lat = rivals.map((g) => (g.x - s.x) * fy - (g.y - s.y) * fx);
  const sideOf = (k) => {
    const o = k ^ 1;
    if (o >= rivals.length) return Math.abs(lat[k]) > 1 ? Math.sign(lat[k]) : -1;
    if (Math.abs(lat[k] - lat[o]) > 1) return lat[k] > lat[o] ? 1 : -1;
    return k % 2 ? 1 : -1;
  };
  const column = rivals.map((g, k) => ({ x: s.x + fy * lat[k] + fx * (k + 1) * rowGap, y: s.y - fx * lat[k] + fy * (k + 1) * rowGap, z: s.z }));
  return { sideOf, column };
}

// The rivals: they appear on the grid when the race begins ('spawn'), leave at the go ('ngo'), and at every turn ('npc') each one that reached its
// point goes to the next and each one that finished goes to its spot past the finish ('pk'); the player's place (NZ) is 1 + the rivals ahead:
// those that finished, those that passed more points, and those that passed as many and are closer to the next one. 'nfree' deletes them all.
// Like the rivals of the game's races, they race on wherever they are: the game does not hold them still while the world around them is not
// loaded (0587), however far from the player; one far behind the player is put on its next point where the player sees neither (catch-up)
function rivalsCode(a, { e, rivals, loop, n, targets, NB, SB, lvl, god, ifc, no, rd, wr, ptAt }) {
  const drivers = pickDrivers(e.pts, rivals.length);
  const models = [...new Set(drivers.map(d => d[0]))];
  const nos = e.nitro ? lvl.nos : 0;
  // the memory of the spot past the finish of place `pv` (from 1) → `out`
  const spotAt = (pv, out) => {
    a.op(0x0085, lv(out), lv(pv)).op(0x000E, lv(out), int(1)).op(0x0A90, lv(out), int(12), lv(out)).op(0x0A8E, lv(out), lv(MEM), lv(out));
    a.op(0x000A, lv(out), int(SB));
  };
  // The vehicle: the race's, or the one the player came in (on foot, without the race's vehicle, the player races alone)
  a.label('spawn');
  a.op(0x0006, lv(NS), int(0));
  if (e.model) {
    a.op(0x0006, lv(T0), int(e.model));
  } else {
    ifc(0x00DF, lv(PLAYER)); no('sp0');
    ifc(0x09AE, lv(PLAYER)); no('st');                                                         // not a train
    a.jump('sp0');
    a.label('st');
    a.op(0x03C0, lv(PLAYER), lv(T1)).op(0x0441, lv(T1), lv(T0));
  }
  a.op(0x0006, lv(T2), int(0));
  for (const [op, kind] of [[0x081E, 1], [0x0820, 2], [0x081F, 3]]) {
    ifc(op, lv(T0)); no('sk' + kind);
    a.op(0x0006, lv(T2), int(kind));
    a.label('sk' + kind);
  }
  wr(MEM, H_KIND, lv(T2), MM);
  wr(MEM, H_FIN, int(0), MM);
  // the vehicle, the drivers (a different one in each vehicle) and the nitro of the level
  a.op(0x0247, lv(T0));
  for (const m of models) a.op(0x0247, int(m));
  if (nos) a.op(0x06E9, int(nos));
  a.op(0x038B);
  a.label('slm').op(0x0001, int(0));
  ifc(0x0248, lv(T0)); no('slm');
  for (const m of models) { ifc(0x0248, int(m)); no('slm'); }
  if (nos) { ifc(0x06EA, int(nos)); no('slm'); }
  const { sideOf, column } = formation(e.slot, rivals);
  rivals.forEach((g, k) => {
    // the place is cleared of the game's cars and people; the vehicle, its driver (that never leaves it) and its spot on the radar
    const put = (q) => a.op(0x0395, flt(q.x), flt(q.y), flt(q.z), flt(4), int(0)).op(0x00A5, lv(T0), flt(q.x), flt(q.y), flt(q.z + 1), lv(T1));
    ifc(0x0039, lv(T2), int(3)); no('sg' + k);
    put(column[k]);
    a.jump('sq' + k);
    a.label('sg' + k);
    put(g);
    a.label('sq' + k);
    a.op(0x0175, lv(T1), flt(g.a));
    a.op(0x0129, lv(T1), int(drivers[k][1]), int(drivers[k][0]), lv(J)).op(0x039E, lv(J), int(1)).op(0x060B, lv(J), int(DM_EMPTY));
    // like the rivals of the game's races: hard to wreck, tyres that do not burst, they go around other cars, they move even where the world
    // is not loaded, and on the ground the grip and the help of their level (and on a bike they do not fall off)
    a.op(0x020A, lv(T1), int(2)).op(0x00AE, lv(T1), int(2)).op(0x00AD, lv(T1), flt(lvl.top)).op(0x073B, lv(T1), int(1)).op(0x03ED, lv(T1), int(1));
    a.op(0x03AB, lv(T1), int(1)).op(0x053F, lv(T1), int(0)).op(0x0587, lv(T1), int(0));
    if (god) {
      // no damage for them either (race.god)
      a.op(0x02AC, lv(T1), int(1), int(1), int(1), int(1), int(1)).op(0x03F5, lv(T1), int(0)).op(0x0852, lv(T1), int(0));
      a.op(0x02AB, lv(J), int(1), int(1), int(1), int(1), int(1)).op(0x04D8, lv(J), int(0));
    }
    ifc(0x0039, lv(T2), int(0)); no('sc' + k);
    a.op(0x072F, lv(T1), flt(3), int(3000), int(1), int(1), int(1), int(-1));                 // back on the road when stuck
    a.op(0x0423, lv(T1), flt(lvl.grip)).op(0x08C6, lv(J), int(1));
    if (lvl.help) a.op(0x0A21, lv(T1), int(1));
    if (nos) {
      ifc(0x0A01, lv(T0)); no('sc' + k);
      a.op(0x06E7, lv(T1), int(nos), lv(BM)).op(0x09E9, lv(T1));                             // the game's drivers use it by themselves
    }
    a.label('sc' + k);
    ifc(0x0039, lv(T2), int(1)); no('sb' + k);
    a.op(0x02DB, lv(T1), flt(lvl.boat)).op(0x04E0, lv(T1), int(40));                           // a boat goes straight to a point 40 m away
    a.label('sb' + k);
    ifc(0x0039, lv(T2), int(2)); no('sh' + k);
    a.op(0x0825, lv(T1));
    a.label('sh' + k);
    // a plane does not swerve round the one ahead of it in the row (it would run off the runway)
    ifc(0x0039, lv(T2), int(3)); no('sv' + k);
    a.op(0x00AE, lv(T1), int(3));
    if (e.category === 'air') {
      const q = column[k];
      a.op(0x02CE, flt(q.x), flt(q.y), flt(q.z + 1), lv(MM));
      ifc(0x0023, flt(q.z - 5), lv(MM)); no('sv' + k);
      a.op(0x0085, lv(BM), lv(T1)).op(0x0050, ref('gearSky'));
    }
    a.label('sv' + k);
    a.op(0x0186, lv(T1), lv(BM)).op(0x018B, lv(BM), int(2));
    const at = NB + k * NPS;
    wr(MEM, at + N_CAR, lv(T1), MM); wr(MEM, at + N_DRV, lv(J), MM); wr(MEM, at + N_BLIP, lv(BM), MM);
    wr(MEM, at + N_COPS, int(0), MM); wr(MEM, at + N_FREE, int(0), MM); wr(MEM, at + N_EASE, int(0), MM);
    wr(MEM, at + N_K, int(0), MM); wr(MEM, at + N_FIN, int(0), MM); wr(MEM, at + N_PARK, int(0), MM); wr(MEM, at + N_FLY, int(F_TURN), MM);
    // its spot when it is put on a point: two side by side in the lanes, a row every 7 m behind the point. In the air 12 m to its side and
    // each row 8 m farther back than the one before (4 rows)
    const row = Math.floor(k / 2), air = e.category === 'air';
    wr(MEM, at + N_SIDE, int(fbits(sideOf(k) * (air ? 12 : 2.5))), MM);
    wr(MEM, at + N_BACK, int(fbits(air ? AIR_BACK + (row % 4) * AIR_ROW : 6 + row * 7)), MM);
    a.op(0x000A, lv(NS), int(1));
  });
  a.op(0x0249, lv(T0));
  for (const m of models) a.op(0x0249, int(m));
  if (nos) a.op(0x06EB, int(nos));
  a.label('sp0');
  a.op(0x0051);

  // The go: each rival leaves for the first point
  a.label('ngo');
  a.op(0x01BD, lv(T0));
  wr(MEM, H_FT, lv(T0), T1);
  a.op(0x0085, lv(CD), lv(MEM)).op(0x000A, lv(CD), int(NB)).op(0x0085, lv(BS), lv(NS));
  a.label('gl');
  ifc(0x0019, lv(BS), int(0)); no('gz');
  rd(CD, N_CAR, T0, T2);
  a.op(0x0519, lv(T0), int(0));
  a.op(0x01BD, lv(T1));
  wr(CD, N_MOVE, lv(T1), T2); wr(CD, N_PASS, lv(T1), T2);
  a.op(0x0006, lv(T1), int(0));
  a.op(0x0050, ref('goK'));
  rd(MEM, H_KIND, J, T2);
  ifc(0x0019, lv(J), int(1)); no('gp');
  // an aircraft starts from the ground, where it looks now: N_SLP keeps its height for a helicopter (see 'fly')
  a.op(0x0174, lv(T0), lv(J)).op(0x00AA, lv(T0), lv(NX), lv(NY), lv(NZ));
  wr(CD, N_PSI, lv(J), T2); wr(CD, N_SLP, lv(NZ), T2); wr(CD, N_BANK, flt(0), T2); wr(CD, N_SPD, flt(0), T2); wr(CD, N_LIM, int(0), T2); wr(CD, N_UP, int(0), T2);
  a.op(0x0050, ref('gear'));
  // up in the air already: it flies on at once
  a.op(0x0087, lv(J), lv(NZ)).op(0x02CE, lv(NX), lv(NY), lv(NZ), lv(NZ)).op(0x000B, lv(NZ), flt(6));
  ifc(0x0025, lv(J), lv(NZ)); no('gp');
  wr(CD, N_SLP, flt(0), T2); wr(CD, N_UP, int(1), T2);
  rd(MEM, H_KIND, J, T2);
  ifc(0x0039, lv(J), int(3)); no('gp');
  wr(CD, N_SPD, flt(lvl.lift), T2);
  a.op(0x0745, lv(T0)).op(0x04BA, lv(T0), flt(lvl.lift));
  a.op(0x0050, ref('gearUp'));
  a.label('gp');
  a.op(0x000A, lv(CD), int(NPS)).op(0x000E, lv(BS), int(1));
  a.jump('gl');
  a.label('gz');
  a.op(0x0051);

  // Vehicle T0 (record CD) goes to the point of its new target T1: a car or a boat to its spot (inside the corner, see cornerPlan; MM, SS, MS,
  // T2 and BM are used), an aircraft to its own place in the ring, at random every time (wide of its level; NX, NY, TY and J are used too), or
  // well out of it when it misses the point on purpose (miss of its level)
  a.label('goK');
  rd(MEM, H_KIND, T2, BM);
  ifc(0x0019, lv(T2), int(1)); no('gk');
  // the point → MM, SS, MS, its radius → TY; a meter of the way to it from the point before → NX, NY
  ptAt(T1, J, BM);
  rd(J, 0, MM, BM); rd(J, 4, SS, BM); rd(J, 8, MS, BM); rd(J, 12, TY, BM);
  ptAt(T1, J, BM, true);
  rd(J, 0, T2, BM); rd(J, 4, NY, BM);
  a.op(0x0087, lv(NX), lv(MM)).op(0x0063, lv(NX), lv(T2)).op(0x0087, lv(J), lv(SS)).op(0x0063, lv(J), lv(NY)).op(0x0087, lv(NY), lv(J));
  a.op(0x0509, flt(0), flt(0), lv(NX), lv(NY), lv(J));
  ifc(0x0021, lv(J), flt(0.1)); no('ga');
  a.op(0x0073, lv(NX), lv(J)).op(0x0073, lv(NY), lv(J));
  a.label('ga');
  // J: how far to the right of the middle, T2: how far above it (m)
  wr(CD, N_OFF, int(0), BM); wr(CD, N_FLY, int(F_TURN), BM);
  a.op(0x0208, flt(-lvl.wide * 0.8), flt(lvl.wide * 0.8), lv(J)).op(0x006B, lv(J), lv(TY));
  a.op(0x0208, flt(-lvl.wide * 0.6), flt(lvl.wide * 0.6), lv(T2)).op(0x006B, lv(T2), lv(TY));
  // (never the first point: all of them leave the start straight for it)
  ifc(0x0019, lv(T1), int(0)); no('gc');
  a.op(0x0209, int(0), int(100), lv(BM));
  ifc(0x001B, int(lvl.miss), lv(BM)); no('gc');
  wr(CD, N_OFF, int(1), BM);
  a.op(0x000B, lv(TY), flt(20));
  ifc(0x0021, lv(J), flt(0)); no('gd');
  a.op(0x005B, lv(J), lv(TY));
  a.jump('gc');
  a.label('gd');
  a.op(0x0063, lv(J), lv(TY));
  a.label('gc');
  a.op(0x006B, lv(NY), lv(J)).op(0x005B, lv(MM), lv(NY)).op(0x006B, lv(NX), lv(J)).op(0x0063, lv(SS), lv(NX)).op(0x005B, lv(MS), lv(T2)); // to the right: (way y, -way x)
  wr(CD, N_AX, lv(MM), BM); wr(CD, N_AY, lv(SS), BM); wr(CD, N_AZ, lv(MS), BM);
  a.jump('aim');
  a.label('gk');
  ptAt(T1, MM, T2);
  rd(MM, P_AY, SS, T2); rd(MM, 8, MS, T2); rd(MM, P_AX, MM, T2);
  ifc(0x0039, lv(T2), int(1)); no('g1');
  a.op(0x02D3, lv(T0), lv(MM), lv(SS), lv(MS));
  a.op(0x0051);
  a.label('g1');
  a.op(0x0704, lv(T0), lv(MM), lv(SS), lv(MS));
  a.op(0x0051);

  // The game's pilot of aircraft T0 (record CD), which works its engine, aims AIR_PAST m past where the aircraft aims (MM, SS, MS, BM, TY, J
  // and T2 are used)
  a.label('aim');
  rd(CD, N_AX, MM, J); rd(CD, N_AY, SS, J); rd(CD, N_AZ, MS, J);
  a.op(0x00AA, lv(T0), lv(BM), lv(TY), lv(J));
  a.op(0x0087, lv(J), lv(MM)).op(0x0063, lv(J), lv(BM)).op(0x0087, lv(BM), lv(J));
  a.op(0x0087, lv(J), lv(SS)).op(0x0063, lv(J), lv(TY)).op(0x0087, lv(TY), lv(J));
  a.op(0x0509, flt(0), flt(0), lv(BM), lv(TY), lv(J)).op(0x000B, lv(J), flt(1));
  a.op(0x0073, lv(BM), lv(J)).op(0x0073, lv(TY), lv(J));
  a.op(0x0013, lv(BM), flt(AIR_PAST)).op(0x005B, lv(MM), lv(BM)).op(0x0013, lv(TY), flt(AIR_PAST)).op(0x005B, lv(SS), lv(TY));
  rd(MEM, H_KIND, T2, BM);
  ifc(0x0039, lv(T2), int(2)); no('gq');
  a.op(0x04A2, lv(T0), lv(MM), lv(SS), lv(MS), lv(MS), lv(MS));
  a.op(0x0051);
  a.label('gq');
  a.op(0x04D2, lv(T0), lv(MM), lv(SS), lv(MS), lv(MS), lv(MS));
  a.op(0x0051);

  flyCode(a, { lvl, NB, ifc, no, rd, wr, ptAt });
  if (e.wanted >= COP_FIRST && e.category !== 'air') copsCode(a, { e, lvl, NB, ifc, no, rd, wr });

  // Every turn: the rivals (CD walks their memory, BS counts them) and the player's place in NZ. BMS: how far the player is from the next point
  a.label('npc');
  a.op(0x00A0, lv(PLAYER), lv(MM), lv(SS), lv(MS));
  a.op(0x050A, lv(MM), lv(SS), lv(MS), lv(X), lv(Y), lv(Z), lv(BMS));
  a.op(0x0006, lv(NZ), int(1));
  a.op(0x0085, lv(CD), lv(MEM)).op(0x000A, lv(CD), int(NB)).op(0x0085, lv(BS), lv(NS));
  a.label('rl');
  ifc(0x0019, lv(BS), int(0)); no('rz');
  rd(CD, N_K, T1, T2);
  ifc(0x001B, int(0), lv(T1)); no('r0');                                                       // out of the race
  a.jump('rn');
  a.label('r0');
  rd(CD, N_FIN, T2, T0);
  ifc(0x0019, lv(T2), int(0)); no('r1');                                                       // finished: ahead of the player
  a.op(0x000A, lv(NZ), int(1));
  a.jump('pk');
  a.label('r1');
  // a rival whose vehicle was wrecked or whose driver died or left it is out of the race
  rd(CD, N_CAR, T0, T2);
  rd(CD, N_DRV, J, T2);
  ifc(0x0119, lv(T0)); no('r2');
  a.jump('rout');
  a.label('r2');
  ifc(0x0118, lv(J)); no('r3');
  a.jump('rout');
  a.label('r3');
  ifc(0x00DB, lv(J), lv(T0)); no('rout');
  // how far it is from its point
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(TY));
  ptAt(T1, J, MM);
  rd(J, 0, MM, T2); rd(J, 4, SS, T2); rd(J, 8, MS, T2); rd(J, 12, BM, T2);
  a.op(0x050A, lv(NX), lv(NY), lv(TY), lv(MM), lv(SS), lv(MS), lv(T2));
  // catch-up: 3 points or more behind the player, where the player sees neither it nor its point (and not for the finish), it is put on its
  // point and goes on to the next one, like the rivals of the game's races
  a.op(0x0A8F, lv(K), lv(T1), lv(J));
  ifc(0x0019, lv(J), int(2)); no('cu');
  ifc(0x001B, int(targets - 1), lv(T1)); no('cu');
  ifc(0x82CA, lv(T0)); no('cu');
  ifc(0x80FE, lv(PLAYER), lv(NX), lv(NY), lv(TY), flt(FAR), flt(FAR), flt(FAR), int(0)); no('cu');
  ifc(0x80FE, lv(PLAYER), lv(MM), lv(SS), lv(MS), flt(FAR), flt(FAR), flt(FAR), int(0)); no('cu');
  ptAt(T1, J, NX);
  a.op(0x0050, ref('put'));
  a.op(0x0050, ref('pace'));
  a.jump('rh');
  a.label('cu');
  rd(MEM, H_KIND, J, J);
  ifc(0x0019, lv(J), int(1)); no('rv4');
  a.jump('rg');
  a.label('rv4');
  // under the ground (30 m below its point; not in the air, where it takes off from below its point)
  a.op(0x0087, lv(J), lv(TY)).op(0x000B, lv(J), flt(30));
  ifc(0x0025, lv(MS), lv(J)); no('rv5');
  a.op(0x0050, ref('rec'));
  a.jump('rk');
  // a car off the roads far from the player falls through the ground the game has not loaded there, and goes on under it; near the player
  // (where the ground is) one 8 m below its point with nothing right under it, or in the water, is put on its point
  a.label('rv5');
  rd(MEM, H_KIND, J, J);
  ifc(0x0039, lv(J), int(0)); no('rf');
  ifc(0x00FE, lv(PLAYER), lv(NX), lv(NY), lv(TY), flt(FAR), flt(FAR), flt(FAR), int(0)); no('rf');
  ifc(0x02BF, lv(T0)); no('rv6');
  a.jump('rv7');
  a.label('rv6');
  a.op(0x0087, lv(J), lv(TY)).op(0x000B, lv(J), flt(8));
  ifc(0x0025, lv(MS), lv(J)); no('rf');
  a.op(0x0087, lv(J), lv(TY)).op(0x000B, lv(J), flt(2)).op(0x02CE, lv(NX), lv(NY), lv(J), lv(J)).op(0x000B, lv(J), flt(4));
  ifc(0x0025, lv(TY), lv(J)); no('rf');
  a.label('rv7');
  a.op(0x0050, ref('rec'));
  a.jump('rk');
  // An aircraft passed its point when it went through the ring (see 'fly'). One under the map (it went through the ground, or into the water)
  // is put back on the last point it passed
  a.label('rg');
  ifc(0x0023, flt(-5), lv(TY)); no('rg0');
  a.op(0x0050, ref('rec'));
  a.jump('rk');
  a.label('rg0');
  rd(CD, N_FLY, J, J);
  ifc(0x0039, lv(J), int(F_THERE)); no('rg1');
  a.jump('rh');
  a.label('rg1');
  a.op(0x0050, ref('aim')).op(0x0050, ref('gap'));
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(TY));
  ptAt(T1, J, MM);
  rd(J, 0, MM, BM); rd(J, 4, SS, BM); rd(J, 8, MS, BM);
  a.op(0x050A, lv(NX), lv(NY), lv(TY), lv(MM), lv(SS), lv(MS), lv(T2));
  a.jump('rc');
  a.label('rf');
  ifc(0x0025, lv(BM), lv(T2)); no('rc');                                                        // radius > distance: the point was reached
  a.label('rh');
  a.op(0x000A, lv(T1), int(1));
  wr(CD, N_K, lv(T1), T2);
  a.op(0x01BD, lv(NX));
  wr(CD, N_PASS, lv(NX), T2);
  ifc(0x0039, lv(T1), int(targets)); no('rd');
  // the finish: its place, and its spot past the finish (MM, SS, MS, NX, NY and J are used). A car or a boat drives there slowly and stops (see
  // 'pk'); a helicopter waits in the air there; a plane flies around it, higher for each place
  rd(MEM, H_FIN, T2, J);
  a.op(0x000A, lv(T2), int(1));
  wr(MEM, H_FIN, lv(T2), J);
  wr(CD, N_FIN, lv(T2), J);
  a.op(0x03CD, lv(T0));
  spotAt(T2, J);
  rd(J, 0, MM, NY); rd(J, 4, SS, NY); rd(J, 8, MS, NY);
  wr(CD, N_PARK, int(1), NY);
  rd(MEM, H_KIND, NX, NY);
  ifc(0x0039, lv(NX), int(0)); no('fi1');
  a.op(0x02C2, lv(T0), lv(MM), lv(SS), lv(MS)).op(0x00AD, lv(T0), flt(12));
  a.jump('fi9');
  a.label('fi1');
  ifc(0x0039, lv(NX), int(1)); no('fi2');
  a.op(0x02D3, lv(T0), lv(MM), lv(SS), lv(MS)).op(0x02DB, lv(T0), flt(12));
  a.jump('fi9');
  a.label('fi2');
  wr(CD, N_PARK, int(2), NY);
  ifc(0x0039, lv(NX), int(2)); no('fi3');
  a.op(0x04A2, lv(T0), lv(MM), lv(SS), lv(MS), lv(MS), lv(MS));
  a.jump('fi9');
  a.label('fi3');
  a.op(0x0093, lv(NY), lv(T2)).op(0x0013, lv(NY), flt(25)).op(0x000B, lv(NY), flt(40)).op(0x005B, lv(MS), lv(NY));
  a.op(0x04D2, lv(T0), lv(MM), lv(SS), lv(MS), lv(MS), lv(MS));
  wr(CD, N_AX, lv(MM), NY); wr(CD, N_AY, lv(SS), NY); wr(CD, N_AZ, lv(MS), NY); wr(CD, N_LIM, int(0), NY);
  a.label('fi9');
  a.op(0x000A, lv(NZ), int(1));
  a.jump('rn');
  a.label('rd');
  a.op(0x0050, ref('goK'));
  ifc(0x001D, lv(T1), lv(K)); no('rn');
  a.op(0x000A, lv(NZ), int(1));
  a.jump('rn');
  // still going to its point. On the ground and in the water, its speed: what its level lets it have this far from the point, braking in time
  // for the turn there (and the next ones it sees coming). J = sqrt(vc² + 2 × brake × (distance - radius)) in the game's cruise speed, up to
  // the top speed of its level (NX and NY are used)
  a.label('rc');
  rd(MEM, H_KIND, NX, NY);
  ifc(0x0019, lv(NX), int(1)); no('rsv');
  a.jump('rsx');
  a.label('rsv');
  ptAt(T1, NX, NY);
  rd(NX, P_VC, NY, NX);
  a.op(0x0087, lv(J), lv(T2)).op(0x0063, lv(J), lv(BM));
  ifc(0x0021, lv(J), flt(0)); no('rs0');
  a.op(0x0013, lv(J), flt(2 * lvl.brake));
  a.jump('rs1');
  a.label('rs0');
  a.op(0x0007, lv(J), flt(0));
  a.label('rs1');
  a.op(0x005B, lv(J), lv(NY)).op(0x01FB, lv(J), lv(J)).op(0x0013, lv(J), flt(CRUISE_MS));
  ifc(0x0021, lv(J), flt(8)); no('rs3');                                                      // never below 8 (it would stall)
  a.jump('rs4');
  a.label('rs3');
  a.op(0x0007, lv(J), flt(8));
  a.label('rs4');
  rd(MEM, H_KIND, NX, NY);
  ifc(0x0039, lv(NX), int(1)); no('rs5');
  ifc(0x0021, lv(J), flt(lvl.boat)); no('rs6');
  a.op(0x0007, lv(J), flt(lvl.boat));
  a.label('rs6');
  a.op(0x02DB, lv(T0), lv(J));
  a.jump('rsx');
  a.label('rs5');
  ifc(0x0021, lv(J), flt(lvl.top)); no('rs7');
  a.op(0x0007, lv(J), flt(lvl.top));
  a.label('rs7');
  a.op(0x00AD, lv(T0), lv(J));
  a.label('rsx');
  // where the player does not see it: back to the last point it passed when it passed no point for a long while (it missed a turn and drives
  // around) or when it stands still for a while (stuck)
  ifc(0x02CA, lv(T0)); no('ro');
  if (e.wanted >= COP_FIRST && e.category !== 'air') {
    a.op(0x02E3, lv(T0), lv(NX));
    ifc(0x0021, lv(NX), flt(2)); no('rsn');
  }
  a.jump('rmv');
  if (e.wanted >= COP_FIRST && e.category !== 'air') {
    a.label('rsn');
    rd(CD, N_MOVE, NX, J);
    a.op(0x01BD, lv(NY)).op(0x0A8F, lv(NY), lv(NX), lv(NY));
    ifc(0x0019, lv(NY), int(STILL_SEEN)); no('rp');
    a.jump('rr');
  }
  a.label('ro');
  // (an aircraft always finds its point, however far)
  rd(MEM, H_KIND, NX, J);
  ifc(0x0019, lv(NX), int(1)); no('lo1');
  a.jump('lo2');
  a.label('lo1');
  rd(CD, N_PASS, NX, J);
  a.op(0x01BD, lv(NY)).op(0x0A8F, lv(NY), lv(NX), lv(NY));
  ifc(0x0019, lv(NY), int(LOST)); no('lo2');
  a.jump('rr');
  a.label('lo2');
  a.op(0x02E3, lv(T0), lv(NX));
  ifc(0x0021, lv(NX), flt(2)); no('rs');
  a.label('rmv');
  a.op(0x01BD, lv(NY));
  wr(CD, N_MOVE, lv(NY), J);
  a.jump('rp');
  a.label('rs');
  rd(CD, N_MOVE, NX, J);
  a.op(0x01BD, lv(NY)).op(0x0A8F, lv(NY), lv(NX), lv(NY));
  ifc(0x0019, lv(NY), int(STILL)); no('rp');
  a.label('rr');
  a.op(0x0050, ref('rec'));
  a.jump('rk');
  // ahead of the player when it passed more points, or as many and it is closer to the next one
  a.label('rp');
  ifc(0x001D, lv(T1), lv(K)); no('re');
  a.op(0x000A, lv(NZ), int(1));
  a.jump('rn');
  a.label('re');
  ifc(0x003B, lv(T1), lv(K)); no('rn');
  ifc(0x0025, lv(BMS), lv(T2)); no('rn');
  a.op(0x000A, lv(NZ), int(1));
  a.jump('rn');
  // put back (see 'rec'): ahead only when it passed more points
  a.label('rk');
  ifc(0x001D, lv(T1), lv(K)); no('rn');
  a.op(0x000A, lv(NZ), int(1));
  a.jump('rn');
  // finished: a car or a boat on its way to its spot stops there (T2: its place; MM, SS, MS, NX, NY, TY and J are used)
  a.label('pk');
  rd(CD, N_PARK, J, T0);
  ifc(0x0039, lv(J), int(1)); no('rn');
  rd(CD, N_CAR, T0, J);
  ifc(0x0119, lv(T0)); no('pk1');
  wr(CD, N_PARK, int(2), J);
  a.jump('rn');
  a.label('pk1');
  spotAt(T2, J);
  rd(J, 0, MM, NY); rd(J, 4, SS, NY);
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(TY));
  a.op(0x0509, lv(NX), lv(NY), lv(MM), lv(SS), lv(TY));
  rd(MEM, H_KIND, J, NX);
  ifc(0x0039, lv(J), int(0)); no('pk2');
  ifc(0x0023, flt(3), lv(TY)); no('rn');
  a.op(0x00A9, lv(T0));
  wr(CD, N_PARK, int(2), J);
  a.jump('rn');
  // a boat keeps going when its engine stops: it stops there and is anchored
  a.label('pk2');
  ifc(0x0023, flt(10), lv(TY)); no('rn');
  a.op(0x02D4, lv(T0)).op(0x04BA, lv(T0), flt(0)).op(0x0323, lv(T0), int(1));
  wr(CD, N_PARK, int(2), J);
  a.jump('rn');
  a.label('rout');
  wr(CD, N_K, int(-1), T2);
  rd(CD, N_BLIP, T1, T2);
  a.op(0x0164, lv(T1));
  wr(CD, N_BLIP, int(0), T2);
  a.label('rn');
  a.op(0x000A, lv(CD), int(NPS)).op(0x000E, lv(BS), int(1));
  a.jump('rl');
  a.label('rz');
  wr(MEM, H_PLACE, lv(NZ), T0);
  a.op(0x0051);

  // Rival T0 (record CD, T1 points passed) goes back to the last point it passed (the start when none), facing the point it goes to, and on
  // (J, MM, SS, MS, NX, NY, BM and T2 are used)
  a.label('rec');
  a.op(0x0085, lv(J), lv(T1));
  if (loop) a.op(0x0A91, lv(J), int(n), lv(BM)).op(0x0A90, lv(BM), int(n), lv(BM)).op(0x0A8F, lv(J), lv(BM), lv(J));
  a.op(0x0A90, lv(J), int(PTS), lv(J)).op(0x0A8E, lv(J), lv(MEM), lv(J)).op(0x000A, lv(J), int(PT));
  a.op(0x0050, ref('put'));
  a.op(0x0050, ref('goK'));
  a.op(0x0050, ref('pace'));
  a.op(0x0051);

  // Rival T0 (record CD), just put on a point: it goes on at once, at the speed of its level (a plane in the air at flying speed), and counts
  // as moving and passing a point now (J and NX are used)
  a.label('pace');
  rd(MEM, H_KIND, J, J);
  ifc(0x0019, lv(J), int(1)); no('pc1');
  a.op(0x0174, lv(T0), lv(NX));
  wr(CD, N_PSI, lv(NX), J); wr(CD, N_SLP, flt(0), J); wr(CD, N_BANK, flt(0), J); wr(CD, N_SPD, flt(lvl.lift), J); wr(CD, N_LIM, int(0), J); wr(CD, N_UP, int(1), J);
  rd(MEM, H_KIND, J, J);
  ifc(0x0039, lv(J), int(3)); no('pc2');
  a.op(0x0745, lv(T0)).op(0x04BA, lv(T0), flt(lvl.lift));
  a.op(0x0050, ref('gearUp'));
  a.jump('pc3');
  a.label('pc2');
  a.op(0x0825, lv(T0));
  a.label('pc1');
  a.op(0x04BA, lv(T0), flt(lvl.resume));
  a.label('pc3');
  a.op(0x01BD, lv(NX));
  wr(CD, N_MOVE, lv(NX), J); wr(CD, N_PASS, lv(NX), J);
  a.op(0x0051);

  // The landing gear of rival T0 (record CD) at the go: down, when it has one that goes up (T1, T2 and J are used)
  a.label('gear');
  wr(CD, N_GEAR, int(0), T1); wr(CD, N_GT, int(0), T1);
  rd(MEM, H_KIND, T1, T1);
  ifc(0x0039, lv(T1), int(3)); no('gr9');
  a.op(0x0A97, lv(T0), lv(T1)).op(0x000A, lv(T1), int(V_FLYING)).op(0x0A8D, lv(T1), int(4), int(0), lv(T1));
  ifc(0x8039, lv(T1), int(0)); no('gr9');
  a.op(0x000A, lv(T1), int(FLY_GEAR)).op(0x0A8D, lv(T1), int(4), int(0), lv(T1));
  ifc(0x0023, flt(1), lv(T1)); no('gr9');
  wr(CD, N_GEAR, int(G_DOWN), T1);
  // (the game does not see the wheels of a vehicle held in its slot: its pilot would raise the gear at the go)
  a.op(0x08E6, lv(T0), int(0)).op(0x0A97, lv(T0), lv(T1)).op(0x01BD, lv(T2));
  wr(T1, V_TOUCH, lv(T2), J);
  a.label('gr9');
  a.op(0x0051);
  // put in the air: the gear is up already (J is used)
  a.label('gearUp');
  rd(CD, N_GEAR, J, J);
  ifc(0x0019, lv(J), int(0)); no('gr8');
  a.op(0x08E6, lv(T0), int(1));
  wr(CD, N_GEAR, int(G_UP), J);
  a.label('gr8');
  a.op(0x0051);

  // Rival T0 (record CD) is put at its own spot by the point at J, facing the point that one points to, a little above it (MM, SS, MS, NX,
  // NY, BM, T2 and J are used; MM, SS, MS end as the spot)
  a.label('put');
  rd(J, 0, MM, T2); rd(J, 4, SS, T2); rd(J, 8, MS, T2); rd(J, 20, NX, T2); rd(J, 24, NY, T2);
  a.op(0x0063, lv(NX), lv(MM)).op(0x0063, lv(NY), lv(SS)).op(0x0604, lv(NX), lv(NY), lv(BM));
  a.op(0x0509, flt(0), flt(0), lv(NX), lv(NY), lv(T2));
  ifc(0x0021, lv(T2), flt(0.1)); no('uz');
  a.op(0x0073, lv(NX), lv(T2)).op(0x0073, lv(NY), lv(T2));
  a.jump('ud');
  a.label('uz');
  a.op(0x0007, lv(NX), flt(0)).op(0x0007, lv(NY), flt(0));
  a.label('ud');
  rd(CD, N_SIDE, J, T2);                                                                     // to the right: (forward y, -forward x)
  a.op(0x0087, lv(T2), lv(NY)).op(0x006B, lv(T2), lv(J)).op(0x005B, lv(MM), lv(T2));
  a.op(0x0087, lv(T2), lv(NX)).op(0x006B, lv(T2), lv(J)).op(0x0063, lv(SS), lv(T2));
  rd(CD, N_BACK, J, T2);
  a.op(0x0087, lv(T2), lv(NX)).op(0x006B, lv(T2), lv(J)).op(0x0063, lv(MM), lv(T2));
  a.op(0x0087, lv(T2), lv(NY)).op(0x006B, lv(T2), lv(J)).op(0x0063, lv(SS), lv(T2));
  a.op(0x000B, lv(MS), flt(0.6));
  rd(MEM, H_KIND, J, T2);
  ifc(0x0019, lv(J), int(1)); no('uq');
  a.op(0x0087, lv(T2), lv(MS)).op(0x000B, lv(T2), flt(50)).op(0x02CE, lv(MM), lv(SS), lv(T2), lv(T2)).op(0x000B, lv(T2), flt(LIFT_UP));
  ifc(0x0025, lv(T2), lv(MS)); no('uq');
  a.op(0x0087, lv(MS), lv(T2));
  a.label('uq');
  a.op(0x00AB, lv(T0), lv(MM), lv(SS), lv(MS)).op(0x0175, lv(T0), lv(BM));
  a.op(0x0051);

  // The race is over: the rivals and their vehicles are deleted (a vehicle the player got into goes back to the game instead)
  a.label('nfree');
  a.op(0x0085, lv(CD), lv(MEM)).op(0x000A, lv(CD), int(NB));
  a.label('fl');
  ifc(0x0019, lv(NS), int(0)); no('fz');
  rd(CD, N_BLIP, T1, T2);
  ifc(0x0039, lv(T1), int(0)); no('fb');
  a.jump('fv');
  a.label('fb');
  a.op(0x0164, lv(T1));
  a.label('fv');
  rd(CD, N_DRV, T1, T2);
  a.op(0x009B, lv(T1));
  rd(CD, N_CAR, T0, T2);
  ifc(0x00DB, lv(PLAYER), lv(T0)); no('fd0');
  a.op(0x01C3, lv(T0));
  a.jump('fn');
  a.label('fd0');
  a.op(0x00A6, lv(T0));
  a.label('fn');
  a.op(0x000A, lv(CD), int(NPS)).op(0x000E, lv(NS), int(1));
  a.jump('fl');
  a.label('fz');
  a.op(0x0051);
}

// The police after the rivals (race.wanted). The game makes its police cars around the player and sends them all after the player; 'cops' gives part
// of them a rival: each turn, one car that is after the player goes after the rival close to it that has the fewest, as long as the player keeps
// more than that rival has. The game's own driving rams it or gets in its way, and the officer beside the driver shoots at it. A car whose rival
// is out of the race, finished, held still for a while or too far goes back to the game, which sends it after the player again. The script
// makes no vehicle. Police boats do the same: the game has no pursuit of a boat that is not the player's, so they get its
// place each turn, and belong to the script meanwhile. The police helicopter (the game makes one) stays with the player.
// Who a vehicle is after is kept in the vehicle itself (V_TARGET), so nothing is left behind when the game deletes it
function copsCode(a, { e, lvl, NB, ifc, no, rd, wr }) {
  const stars = Math.min(6, e.wanted | 0), shoot = stars >= COP_SHOOT, sea = e.category === 'sea';
  const rivalsFrom = () => a.op(0x0085, lv(CD), lv(MEM)).op(0x000A, lv(CD), int(NB)).op(0x0085, lv(BS), lv(NS));
  const nextRival = (l) => a.op(0x000A, lv(CD), int(NPS)).op(0x000E, lv(BS), int(1)).jump(l);
  const vehicle = (more, r) => ifc(0x0AE2, lv(NX), lv(NY), lv(NZ), flt(r), int(more), int(1), lv(T0));
  const byteAt = (off, dst) => a.op(0x0A8E, lv(T1), int(off), lv(dst)).op(0x0A8D, lv(dst), int(1), int(0), lv(dst));
  // the officer beside the driver of T0, alive → J; none, it jumps to `out` (a vehicle without that seat, like the police boat, would say that the
  // seat is taken: the game crashes looking for who is there)
  const mate = (out) => {
    a.op(0x01EA, lv(T0), lv(J));
    ifc(0x0019, lv(J), int(0)); no(out);
    ifc(0x8431, lv(T0), int(0)); no(out);
    a.op(0x0432, lv(T0), int(0), lv(J));
    ifc(0x056D, lv(J)); no(out);
    ifc(0x8118, lv(J)); no(out);
  };
  // T0: is it of the police, with a driver alive? T1 its memory, MM what it does, SS the vehicle it is after, TY its kind (0 car, 1
  // boat); else it jumps to `out` (also for a helicopter)
  const police = (out) => {
    a.op(0x0A97, lv(T0), lv(T1));
    ifc(0x8039, lv(T1), int(0)); no(out);
    byteAt(V_MISSION, MM); rd(T1, V_TARGET, SS, SS);
    a.op(0x0441, lv(T0), lv(J)).op(0x0006, lv(TY), int(0));
    const k = out + 'k';
    ifc(0x0039, lv(J), int(430)); no(k + 'h');
    a.op(0x0006, lv(TY), int(1)).jump(k);
    a.label(k + 'h');
    byteAt(V_FLAGS, T2);
    ifc(0x08B7, lv(T2), int(0)); no(out);
    ifc(0x8820, lv(J)); no(out);
    a.label(k);
    a.op(0x046C, lv(T0), lv(J));
    ifc(0x056D, lv(J)); no(out);
    ifc(0x8118, lv(J)); no(out);
  };

  a.label('cops');
  a.op(0x01BD, lv(X));
  rd(MEM, H_COP, T1, T1);
  a.op(0x0A8F, lv(X), lv(T1), lv(T1));
  // (at sea at every frame, see 'copGo')
  ifc(0x0019, lv(T1), int(sea ? 0 : COP_TURN - 1)); no('cpx');
  wr(MEM, H_COP, lv(X), T1);
  if (shoot) a.op(0x0247, int(COP_GUN_MODEL));
  // the rivals: none is counted yet, and the ones held still are left alone for a while
  a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ)).op(0x0006, lv(MS), int(COP_CARS[stars]));
  rivalsFrom();
  a.label('cp0');
  ifc(0x0019, lv(BS), int(0)); no('cp1');
  if (sea) {
    // (the boats after the rivals are out of the game's count)
    rd(CD, N_COPS, T2, T1);
    a.op(0x0062, lv(MS), lv(T2));
  }
  wr(CD, N_COPS, int(0), T1);
  rd(CD, N_CAR, T0, T1);
  ifc(0x8119, lv(T0)); no('cp0n');
  a.op(0x02E3, lv(T0), lv(R));
  rd(CD, N_FREE, T2, T1);
  ifc(0x0021, lv(R), flt(3)); no('cp0s');
  a.jump('cp0m');
  a.label('cp0s');
  ifc(0x8039, lv(T2), int(0)); no('cp0m');
  a.op(0x0A8F, lv(X), lv(T2), lv(T2));
  ifc(0x0019, lv(T2), int(COP_HELD)); no('cp0n');
  a.op(0x0A8E, lv(X), int(COP_EASE), lv(T2));
  wr(CD, N_EASE, lv(T2), T1);
  a.label('cp0m');
  wr(CD, N_FREE, lv(X), T1);
  a.label('cp0n');
  a.op(0x0050, ref('copMay'));
  ifc(0x0039, lv(T2), int(1)); no('cp0f');
  rd(CD, N_CAR, T2, T2);
  a.op(0x00AA, lv(T2), lv(BM), lv(Y), lv(SLOT)).op(0x0509, lv(NX), lv(NY), lv(BM), lv(Y), lv(R));
  ifc(0x0023, flt(COP_TAKE), lv(R)); no('cp0f');
  a.op(0x000A, lv(MS), int(1));
  a.label('cp0f');
  nextRival('cp0');
  a.label('cp1');
  // more police cars, for the rivals close to the player too
  ifc(0x001B, int(0), lv(MS)); no('cpz');
  a.op(0x0006, lv(MS), int(0));
  a.label('cpz');
  ifc(0x0019, lv(MS), int(COP_MOST)); no('cpv');
  a.op(0x0006, lv(MS), int(COP_MOST));
  a.label('cpv');
  a.op(0x0A8F, lv(X), lv(TS), lv(T2)).op(0x0A91, lv(T2), int(COP_RAMP), lv(T2)).op(0x000A, lv(T2), int(COP_CARS[stars]));
  ifc(0x001D, lv(MS), lv(T2)); no('cpr');
  a.op(0x0085, lv(MS), lv(T2));
  a.label('cpr');
  a.op(0x0A96, lv(PLAYER), lv(T1)).op(0x000A, lv(T1), int(P_DATA)).op(0x0A8D, lv(T1), int(4), int(0), lv(T1));
  ifc(0x8039, lv(T1), int(0)); no('cpw');
  a.op(0x0A8D, lv(T1), int(4), int(0), lv(T1));
  ifc(0x8039, lv(T1), int(0)); no('cpw');
  a.op(0x000A, lv(T1), int(W_COPS)).op(0x0A8C, lv(T1), int(1), int(10), int(0));
  a.op(0x000A, lv(T1), int(W_CARS - W_COPS)).op(0x0A8C, lv(T1), int(1), lv(MS), int(0));
  a.label('cpw');
  // the vehicles of the police after a rival: is it still in the race, and close? MS: how many are after the player
  a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ)).op(0x0006, lv(MS), int(0));
  vehicle(0, 20000); no('cp2');
  a.label('cp1v');
  police('cp1n');
  a.op(0x0050, ref('copOf'));
  ifc(0x0019, lv(BS), int(0)); no('cp1p');
  a.op(0x0050, ref('copMay'));
  ifc(0x0039, lv(T2), int(1)); no('cp1r');
  a.op(0x0050, ref('copGap'));
  ifc(0x0023, flt(COP_LOSE), lv(R)); no('cp1r');
  rd(CD, N_COPS, J, T2);
  a.op(0x000A, lv(J), int(1));
  wr(CD, N_COPS, lv(J), T2);
  a.op(0x0050, ref('copGo'));
  a.jump('cp1n');
  a.label('cp1r');
  a.op(0x0050, ref('copFree'));
  a.label('cp1p');
  a.op(0x000A, lv(MS), int(1));
  a.label('cp1n');
  vehicle(1, 20000); no('cp2');
  a.jump('cp1v');
  a.label('cp2');
  // one more of the ones after the player goes after a rival, while the player has two or more
  ifc(0x0019, lv(MS), int(1)); no('cpx');
  vehicle(0, COP_AREA); no('cpx');
  a.label('cp2v');
  police('cp2n');
  a.op(0x0050, ref('copOf'));
  ifc(0x0039, lv(BS), int(0)); no('cp2n');
  // the rival close to it that has the fewest after it → BMS (MM: how many)
  a.op(0x0006, lv(BMS), int(0)).op(0x0085, lv(MM), lv(MS)).op(0x000E, lv(MM), int(1));
  rivalsFrom();
  a.label('cp2r');
  ifc(0x0019, lv(BS), int(0)); no('cp2e');
  rd(CD, N_COPS, J, T2);
  ifc(0x001D, lv(MM), lv(J)); no('cp2m');
  a.op(0x0050, ref('copMay'));
  ifc(0x0039, lv(T2), int(1)); no('cp2m');
  a.op(0x0050, ref('copGap'));
  ifc(0x0023, flt(COP_TAKE), lv(R)); no('cp2m');
  a.op(0x0085, lv(BMS), lv(CD)).op(0x0085, lv(MM), lv(J));
  a.label('cp2m');
  nextRival('cp2r');
  a.label('cp2e');
  ifc(0x8039, lv(BMS), int(0)); no('cp2n');
  a.op(0x0085, lv(CD), lv(BMS));
  a.op(0x0050, ref('copTake'));
  a.op(0x0051);
  a.label('cp2n');
  vehicle(1, COP_AREA); no('cpx');
  a.jump('cp2v');
  a.label('cpx');
  a.op(0x0051);

  // Which rival is vehicle T0 after (MM what it does, SS what it is after)? → CD, with BS above 0; BS 0: none (T2 and J are used)
  a.label('copOf');
  a.op(0x0006, lv(BS), int(0));
  ifc(0x8039, lv(SS), int(0)); no('co9');
  rivalsFrom();
  a.label('co1');
  ifc(0x0019, lv(BS), int(0)); no('co9');
  rd(CD, N_CAR, J, T2);
  ifc(0x056E, lv(J)); no('co2');
  a.op(0x0A97, lv(J), lv(J));
  ifc(0x003B, lv(J), lv(SS)); no('co2');
  a.op(0x0051);
  a.label('co2');
  nextRival('co1');
  a.label('co9');
  a.op(0x0051);

  // May the police be after rival CD? T2: 1 yes (J is kept)
  a.label('copMay');
  rd(CD, N_K, T2, T2);
  ifc(0x0029, lv(T2), int(0)); no('cm0');
  rd(CD, N_FIN, T2, T2);
  ifc(0x0039, lv(T2), int(0)); no('cm0');
  rd(CD, N_EASE, T2, T2);
  ifc(0x001D, lv(X), lv(T2)); no('cm0');
  rd(CD, N_CAR, T2, T2);
  ifc(0x8119, lv(T2)); no('cm0');
  a.op(0x0006, lv(T2), int(1)).op(0x0051);
  a.label('cm0');
  a.op(0x0006, lv(T2), int(0)).op(0x0051);

  // How far vehicle T0 is from rival CD → R (m; J is kept, T2, BM, Y and SLOT are used)
  a.label('copGap');
  rd(CD, N_CAR, T2, T2);
  a.op(0x00AA, lv(T2), lv(BM), lv(Y), lv(SLOT)).op(0x00AA, lv(T0), lv(R), lv(T2), lv(SLOT)).op(0x0509, lv(R), lv(T2), lv(BM), lv(Y), lv(R));
  a.op(0x0051);

  // Vehicle T0 (T1 its memory, TY its kind) goes after rival CD
  a.label('copTake');
  rd(CD, N_CAR, SS, T2);
  // (by the game's own command, which also takes note of it in the rival: so nothing points to the rival once it is deleted, even from a
  // car its officers left; then what it does is changed)
  a.op(0x07F8, lv(T0), lv(SS), flt(5));
  a.op(0x0A8E, lv(T1), int(V_MISSION), lv(T2));
  ifc(0x0039, lv(TY), int(1)); no('ct2');
  a.op(0x0763, lv(T0)).op(0x0A8C, lv(T2), int(1), int(M_SWIM), int(0));
  a.jump('copGo');
  a.label('ct2');
  // some ram it and some get in its way, like the ones after the player: more of them ram with more stars
  a.op(0x0209, int(0), int(100), lv(J));
  ifc(0x0019, lv(J), int(stars * 14)); no('ct3');
  a.op(0x0A8C, lv(T2), int(1), int(M_BLOCK), int(0));
  a.jump('copGo');
  a.label('ct3');
  a.op(0x0A8C, lv(T2), int(1), int(M_RAM), int(0));

  // Every turn of vehicle T0 (T1 its memory, TY its kind) after rival CD (R how far): its speed, the place of the rival for a boat, and the shots
  // (SS, MM, T2, J, BM, Y and SLOT are used)
  a.label('copGo');
  rd(CD, N_CAR, SS, T2);
  ifc(0x0039, lv(TY), int(1)); no('cg2');
  // (while a boat counts as police the game sends it after the player again at every frame: it becomes one of the script, which takes that from
  // it, until it is let go; its officer gives it back, so it is done again)
  byteAt(V_FLAGS, T2);
  ifc(0x08B7, lv(T2), int(0)); no('cg1');
  a.op(0x01C3, lv(T0)).op(0x0763, lv(T0));
  a.label('cg1');
  a.op(0x00AA, lv(SS), lv(BM), lv(Y), lv(SLOT)).op(0x02D3, lv(T0), lv(BM), lv(Y), lv(SLOT)).op(0x02DB, lv(T0), flt(lvl.boat + COP_FASTER));
  a.jump('cg3');
  a.label('cg2');
  a.op(0x00AD, lv(T0), flt(lvl.top + COP_FASTER));
  a.label('cg3');
  if (shoot) {
    ifc(0x0023, flt(COP_RANGE), lv(R)); no('cg9');
    mate('cg9');
    a.op(0x062E, lv(J), int(0x713), lv(MM));
    ifc(0x0039, lv(MM), int(7)); no('cg9');
    a.op(0x0470, lv(J), lv(MM));
    for (const w of COP_GUNS) {
      ifc(0x8039, lv(MM), int(w)); no('cg8');
    }
    ifc(0x0248, int(COP_GUN_MODEL)); no('cg9');
    a.op(0x01B2, lv(J), int(COP_GUN), int(1000)).op(0x01B9, lv(J), int(COP_GUN));
    a.label('cg8');
    a.op(0x0713, lv(J), int(-1), lv(SS), flt(0), flt(0), flt(0), flt(COP_RANGE * 1.5), int(8), int(1), int(60));
    a.label('cg9');
  }
  a.op(0x0051);

  // Vehicle T0 (T1 its memory, TY its kind) goes back to the game (J and T2 are used)
  a.label('copFree');
  wr(T1, V_TARGET, int(0), T2);
  a.op(0x0A8E, lv(T1), int(V_MISSION), lv(T2)).op(0x0A8C, lv(T2), int(1), int(M_CRUISE), int(0));
  ifc(0x0039, lv(TY), int(1)); no('cf2');
  a.op(0x0A8C, lv(T2), int(1), int(M_BOAT), int(0)).op(0x01C3, lv(T0));
  a.label('cf2');
  if (shoot) {
    mate('cf9');
    a.op(0x0687, lv(J));
    a.op(0x0470, lv(J), lv(T2));
    ifc(0x0039, lv(T2), int(COP_GUN)); no('cf9');
    a.op(0x0555, lv(J), int(COP_GUN)).op(0x01B9, lv(J), int(COP_PISTOL));
    a.label('cf9');
  }
  a.op(0x0051);

  // The race (or the pursuit) is over: every vehicle of the police, wherever it is, leaves the rivals
  a.label('copsOff');
  if (shoot) a.op(0x0249, int(COP_GUN_MODEL));
  a.op(0x00A0, lv(PLAYER), lv(NX), lv(NY), lv(NZ));
  vehicle(0, 20000); no('cz9');
  a.label('cz1');
  police('cz2');
  a.op(0x0050, ref('copOf'));
  ifc(0x0019, lv(BS), int(0)); no('cz2');
  a.op(0x0050, ref('copFree'));
  a.op(0x0A8E, lv(T1), int(V_MISSION), lv(T2)).op(0x0A8C, lv(T2), int(1), int(M_CRUISE), int(0));
  a.label('cz2');
  vehicle(1, 20000); no('cz9');
  a.jump('cz1');
  a.label('cz9');
  a.op(0x0051);
}

// The flight of the rivals ('fly', at every frame; CD walks their memory, BS counts them; every variable the texts and the points use is used).
// The game's own pilots do not hit a ring, so the script steers: each aircraft turns to where it aims at its point (N_AX, N_AY, N_AZ: in the
// ring, see 'goK') as tight as its level turns, leaning into the turn, climbs or goes down straight to it, over the ground and the buildings in
// its way, and flies through it. Its speed is what its engine gives it, up to its level's part of the most it did; in a turn too tight for it, it
// slows down. One that went by its point out of the ring goes on for a while, turns back and tries again. 'gap' (every 100 ms, T0 at CD): the
// ones behind another one that is close slow down
function flyCode(a, { lvl, NB, ifc, no, rd, wr, ptAt }) {
  const set = (d, v) => (typeof v === 'number' ? a.op(0x0007, lv(d), flt(v)) : a.op(0x0087, lv(d), lv(v.v)));
  const V = (v) => ({ v });
  const add = (d, v) => (typeof v === 'number' ? a.op(0x000B, lv(d), flt(v)) : a.op(0x005B, lv(d), lv(v.v)));
  const sub = (d, v) => a.op(0x0063, lv(d), lv(v.v));
  const mul = (d, v) => (typeof v === 'number' ? a.op(0x0013, lv(d), flt(v)) : a.op(0x006B, lv(d), lv(v.v)));
  const div = (d, v) => a.op(0x0073, lv(d), lv(v.v));
  const above = (v, k, label) => { ifc(0x0021, lv(v), flt(k)); no(label); };
  const below = (v, k, label) => { ifc(0x0023, flt(k), lv(v)); no(label); };
  // keeps v between lo and hi
  let tag = 0;
  const clamp = (v, lo, hi) => {
    const t = 'fq' + tag++;
    above(v, hi, t + 'a'); set(v, hi); a.label(t + 'a');
    below(v, lo, t + 'b'); set(v, lo); a.label(t + 'b');
  };
  // an angle (degrees) from -180 to 180 (0656 gives 0 to 360)
  const wrap = (v) => {
    const t = 'fq' + tag++;
    a.label(t + 'f'); above(v, 180, t + 'a'); add(v, -360); a.jump(t + 'f'); a.label(t + 'a');
    below(v, -180, t + 'b'); add(v, 360); a.jump(t + 'a'); a.label(t + 'b');
  };
  // v goes towards w, at most `rate` a second (BMS: how long this frame is; tmp is used)
  const toward = (v, w, rate, tmp) => {
    const t = 'fq' + tag++;
    set(tmp, V(BMS)); mul(tmp, rate);
    ifc(0x0025, lv(w), lv(v)); no(t + 'd');
    add(v, V(tmp)); ifc(0x0025, lv(v), lv(w)); no(t + 'e'); set(v, V(w)); a.jump(t + 'e');
    a.label(t + 'd');
    sub(v, V(tmp)); ifc(0x0025, lv(w), lv(v)); no(t + 'e'); set(v, V(w));
    a.label(t + 'e');
  };
  const DEG = 180 / Math.PI;

  a.label('fly');
  rd(MEM, H_KIND, T2, T1);
  ifc(0x0019, lv(T2), int(1)); no('fy9');
  // how long since the last frame (s)
  a.op(0x01BD, lv(T0));
  rd(MEM, H_FT, T1, T2);
  wr(MEM, H_FT, lv(T0), T2);
  a.op(0x0A8F, lv(T0), lv(T1), lv(T0));
  ifc(0x0019, lv(T0), int(0)); no('fy9');
  a.op(0x0093, lv(BMS), lv(T0)); mul(BMS, 0.001); clamp(BMS, 0.001, 0.1);
  a.op(0x0085, lv(CD), lv(MEM)).op(0x000A, lv(CD), int(NB)).op(0x0085, lv(BS), lv(NS));
  a.label('fy0');
  ifc(0x0019, lv(BS), int(0)); no('fy9');
  rd(CD, N_K, T1, T2);
  ifc(0x001B, int(0), lv(T1)); no('fy1');
  a.jump('fyn');
  a.label('fy1');
  // past the finish only the planes are flown on (round their spots there)
  rd(CD, N_FIN, T2, J);
  ifc(0x0019, lv(T2), int(0)); no('fy2');
  rd(MEM, H_KIND, T2, J);
  ifc(0x0039, lv(T2), int(3)); no('fyn');
  a.label('fy2');
  rd(CD, N_CAR, T0, T2);
  ifc(0x8119, lv(T0)); no('fyn');
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(NZ)).op(0x02E3, lv(T0), lv(Y));
  rd(CD, N_PSI, X, T2); rd(CD, N_SPD, R, T2);
  // the speed: what the engine gives it (a helicopter speeds up by itself here: its rotor does not push it forward when it flies level)
  rd(MEM, H_KIND, T2, J);
  ifc(0x0039, lv(T2), int(2)); no('fs0');
  set(Y, V(R)); set(J, V(BMS)); mul(J, HELI_ACC); add(Y, V(J));
  clamp(Y, 0, HELI_TOP * lvl.air);
  a.jump('fs1');
  a.label('fs0');
  // (it keeps speeding up once it left the runway, while its engine gets going)
  set(J, V(R)); clamp(J, 0, 50); set(Z, V(BMS)); mul(Z, 4); add(J, V(Z));
  ifc(0x0025, lv(J), lv(Y)); no('fs2');
  set(Y, V(J));
  a.label('fs2');
  clamp(Y, 0, PLANE_TOP * lvl.air);
  // the landing gear: while it is down the plane goes no faster than a player's does with it down (TY: the most now)
  rd(CD, N_GEAR, J, J);
  ifc(0x0019, lv(J), int(0)); no('fg0');
  ifc(0x001B, int(G_UP), lv(J)); no('fg0');
  a.op(0x0A97, lv(T0), lv(SLOT)).op(0x01BD, lv(MM));
  wr(SLOT, V_TOUCH, lv(MM), SS);                                                               // (the game's pilot leaves it alone)
  rd(CD, N_GT, SS, SS);
  ifc(0x0039, lv(J), int(G_RISING)); no('fg2');
  a.op(0x0A8F, lv(MM), lv(SS), lv(SS));
  ifc(0x0019, lv(SS), int(GEAR_MS - 1)); no('fg1');
  a.op(0x0050, ref('gearUp'));
  a.jump('fg5');
  a.label('fg1');
  a.op(0x0093, lv(SS), lv(SS)); mul(SS, 1 / GEAR_MS);
  wr(SLOT, V_GEAR, lv(SS), MM);
  a.jump('fg5');
  a.label('fg2');
  rd(SLOT, V_GEAR, J, J);
  ifc(0x0021, lv(J), flt(0)); no('fg7');
  a.op(0x08E6, lv(T0), int(0));
  a.label('fg7');
  // (no wheel on the ground, and high enough)
  ifc(0x01F3, lv(T0)); no('fg3');
  a.op(0x02CE, lv(NX), lv(NY), lv(NZ), lv(J)); add(J, GEAR_CLEAR);
  ifc(0x0025, lv(NZ), lv(J)); no('fg3');
  ifc(0x0039, lv(SS), int(0)); no('fg4');
  wr(CD, N_GT, lv(MM), J);
  a.jump('fg5');
  a.label('fg3');
  wr(CD, N_GT, int(0), J);
  a.jump('fg5');
  a.label('fg4');
  a.op(0x0A8F, lv(MM), lv(SS), lv(SS));
  ifc(0x0019, lv(SS), int(lvl.gear)); no('fg5');
  wr(CD, N_GEAR, int(G_RISING), J); wr(CD, N_GT, lv(MM), J);
  wr(SLOT, V_WHEELS, int(0x02020202), J);
  a.label('fg5');
  rd(SLOT, V_DRAG, J, J); mul(J, V(R)); mul(J, V(R));
  rd(SLOT, V_FLYING, SS, SS); rd(SS, FLY_THRUST, TY, TY); rd(SS, FLY_FALLOFF, SS, SS); mul(TY, 20);
  below(SS, 1, 'fg6');
  set(MM, V(R)); mul(MM, 0.02); sub(MM, V(SS)); mul(MM, V(MM)); mul(MM, -0.65); add(MM, 1); mul(TY, V(MM));
  a.label('fg6');
  sub(TY, V(J)); mul(TY, V(BMS)); add(TY, V(R));
  set(Y, V(TY)); clamp(Y, 0, PLANE_TOP * lvl.air);
  a.jump('fs1');
  a.label('fg0');
  set(TY, 1000);
  a.label('fs1');
  rd(CD, N_UP, J, J);
  ifc(0x0039, lv(J), int(0)); no('fup');
  // still on the ground: a plane goes straight ahead along the runway until it is fast enough to fly; a helicopter goes straight up first
  set(Z, 0); set(BM, 0);
  ifc(0x0039, lv(T2), int(2)); no('fr0');
  rd(CD, N_SLP, J, J);
  add(J, HELI_UP);
  ifc(0x0025, lv(NZ), lv(J)); no('fr1');
  a.op(0x0006, lv(J), int(1)); wr(CD, N_UP, lv(J), T1);
  wr(CD, N_SLP, flt(0.3), T1);
  a.jump('fyn');
  a.label('fr1');
  set(Y, 0); wr(CD, N_SPD, lv(Y), T1);
  set(MM, 0); set(SS, 0); set(MS, 5);
  a.jump('fw');
  a.label('fr0');
  set(J, V(R)); set(T2, V(BMS)); mul(T2, RUN_ACC); add(J, V(T2));
  ifc(0x0025, lv(J), lv(Y)); no('fr2');
  set(Y, V(J));
  a.label('fr2');
  ifc(0x0025, lv(Y), lv(TY)); no('fr4');
  set(Y, V(TY));
  a.label('fr4');
  wr(CD, N_SPD, lv(Y), T1);
  above(Y, LIFT_OFF, 'fr3');
  wr(CD, N_UP, int(1), T1); wr(CD, N_SLP, flt(0), T1);
  a.label('fr3');
  a.op(0x02F6, lv(X), lv(MM)).op(0x02F7, lv(X), lv(SS)); mul(MM, V(Y)); mul(MM, -1); mul(SS, V(Y));
  a.op(0x0A97, lv(T0), lv(J)).op(0x000A, lv(J), int(0x44));
  mul(MM, 0.02); mul(SS, 0.02);
  a.op(0x0A8C, lv(J), int(4), lv(MM), int(0)).op(0x000A, lv(J), int(4)).op(0x0A8C, lv(J), int(4), lv(SS), int(0));
  a.op(0x07DB, lv(T0), flt(0), flt(0), flt(0)).op(0x0175, lv(T0), lv(X));
  a.jump('fyn');

  a.label('fup');
  // where it aims: MM, SS, MS from here, TY m away (flat); BM: how far to turn (degrees, to the left above 0)
  rd(CD, N_AX, MM, J); rd(CD, N_AY, SS, J); rd(CD, N_AZ, MS, J);
  sub(MM, V(NX)); sub(SS, V(NY)); sub(MS, V(NZ));
  a.op(0x0509, flt(0), flt(0), lv(MM), lv(SS), lv(TY)).op(0x0604, lv(MM), lv(SS), lv(BM));
  wr(CD, N_DIST, lv(TY), J);
  sub(BM, V(X)); wrap(BM);
  set(T2, V(BM)); a.op(0x0097, lv(T2));
  rd(CD, N_FIN, J, J);
  ifc(0x0019, lv(J), int(0)); no('fa9');
  ifc(0x0023, flt(WAIT_R), lv(TY)); no('ft');
  set(BM, lvl.turn * 0.4);
  a.jump('ft');
  a.label('fa9');
  rd(CD, N_FLY, J, J);
  ifc(0x0039, lv(J), int(F_AWAY)); no('fa0');
  // going away from a point it missed: straight on and level, until it has the room to turn back to it
  set(J, V(Y)); mul(J, AWAY * DEG / lvl.turn);
  ifc(0x0025, lv(TY), lv(J)); no('fa1');
  wr(CD, N_FLY, int(F_TURN), J);
  a.label('fa1');
  set(BM, 0); set(MS, 0);
  a.jump('ft');
  a.label('fa0');
  ifc(0x0039, lv(J), int(F_THERE)); no('fa2');
  set(BM, 0);
  a.jump('ft');
  a.label('fa2');
  ifc(0x0039, lv(J), int(F_ON)); no('fa3');
  above(T2, 90, 'fa4');
  // it just went by where it aimed: through the ring (within the radius of the point), or past it: then it comes back, to the middle
  ptAt(T1, J, R);
  rd(J, 0, MM, R); rd(J, 4, SS, R); rd(J, 8, MS, R); rd(J, 12, BM, R);
  a.op(0x050A, lv(NX), lv(NY), lv(NZ), lv(MM), lv(SS), lv(MS), lv(J));
  ifc(0x0025, lv(BM), lv(J)); no('fa5');
  wr(CD, N_FLY, int(F_THERE), J);
  a.jump('fa6');
  a.label('fa5');
  wr(CD, N_AX, lv(MM), J); wr(CD, N_AY, lv(SS), J); wr(CD, N_AZ, lv(MS), J);
  wr(CD, N_FLY, int(F_AWAY), J); wr(CD, N_OFF, int(0), J);
  a.label('fa6');
  set(BM, 0); set(MS, 0);
  a.jump('ft');
  a.label('fa3');
  below(T2, 45, 'fa4');
  wr(CD, N_FLY, int(F_ON), J);
  a.label('fa4');
  // too close for its turn: its tightest one (radius = speed / turn) goes past where it aims: it slows down, and when that is not enough it goes
  // away first
  set(SLOT, V(T2)); clamp(SLOT, 0, 90);
  a.op(0x02F6, lv(SLOT), lv(J)); mul(J, V(Y)); mul(J, 2.3 * DEG / lvl.turn);
  ifc(0x0025, lv(J), lv(TY)); no('fa7');
  above(T2, 20, 'fa7');
  above(Y, SLOWEST, 'fa8');
  set(J, V(BMS)); mul(J, AIR_BRAKE);
  set(Y, V(R)); sub(Y, V(J));
  a.jump('fa7');
  a.label('fa8');
  above(TY, HOLD, 'fa7');
  above(T2, 60, 'fa7');
  wr(CD, N_FLY, int(F_AWAY), J);
  a.label('fa7');
  below(TY, HOLD, 'ft');
  set(BM, 0);

  // the turn: it leans (Z, degrees) as far as it has to turn, and turns as fast as it leans
  a.label('ft');
  rd(CD, N_BANK, Z, J);
  mul(BM, 1.8 * BANK / lvl.turn); clamp(BM, -BANK, BANK);
  toward(Z, BM, ROLL, J);
  wr(CD, N_BANK, lv(Z), J);
  set(J, V(Z)); mul(J, lvl.turn / BANK); mul(J, V(BMS)); add(X, V(J));
  wrap(X);
  wr(CD, N_PSI, lv(X), J);
  // its speed, less right behind another one
  rd(CD, N_SPD, R, J); rd(CD, N_LIM, J, J);
  ifc(0x0039, lv(J), int(1)); no('fl1');
  set(T2, V(BMS)); mul(T2, AIR_BRAKE * 0.6); set(J, V(R)); sub(J, V(T2));
  above(J, SLOWEST, 'fl1');
  ifc(0x0025, lv(Y), lv(J)); no('fl1');
  set(Y, V(J));
  a.label('fl1');
  // a knock does not stop it
  set(J, V(BMS)); mul(J, -1.5 * AIR_BRAKE); add(J, V(R));
  ifc(0x0025, lv(J), lv(Y)); no('fl2');
  set(Y, V(J));
  a.label('fl2');
  wr(CD, N_SPD, lv(Y), J);
  // the climb (MS: height / way): straight to where it aims, over what is in its way LOOK seconds ahead
  set(J, V(TY)); clamp(J, 20, 100000); div(MS, V(J));
  a.op(0x02F6, lv(X), lv(MM)).op(0x02F7, lv(X), lv(SS)); mul(MM, -1);                           // a meter ahead of it
  above(TY, 200, 'fc1');
  set(J, V(Y)); mul(J, LOOK);
  set(R, V(MM)); mul(R, V(J)); add(R, V(NX)); set(BM, V(SS)); mul(BM, V(J)); add(BM, V(NY)); set(T2, V(NZ)); add(T2, 60);
  a.op(0x02CE, lv(R), lv(BM), lv(T2), lv(T2)); add(T2, CLEAR); sub(T2, V(NZ)); div(T2, V(J));
  ifc(0x0025, lv(T2), lv(MS)); no('fc1');
  set(MS, V(T2));
  a.label('fc1');
  clamp(MS, DIVE, CLIMB);
  rd(CD, N_SLP, BM, J);
  toward(BM, MS, TILT, J);
  wr(CD, N_SLP, lv(BM), J);
  // its speed on the three axes: MM, SS, MS
  set(J, V(BM)); mul(J, V(BM)); add(J, 1); a.op(0x01FB, lv(J), lv(J)); set(T2, V(Y)); div(T2, V(J));
  mul(MM, V(T2)); mul(SS, V(T2)); set(MS, V(BM)); mul(MS, V(T2));
  // how it lies: BM the nose (degrees, up above 0), Z the lean; a helicopter leans less and its nose goes down as it goes faster
  mul(BM, 48);
  rd(MEM, H_KIND, T2, J);
  ifc(0x0039, lv(T2), int(2)); no('fh1');
  mul(BM, 0.4); mul(Z, 0.5); set(J, V(Y)); mul(J, -0.28); add(BM, V(J));
  a.label('fh1');
  a.label('fw');
  a.op(0x0A97, lv(T0), lv(T1)).op(0x000A, lv(T1), int(0x44));
  for (const v of [MM, SS, MS]) { mul(v, 0.02); a.op(0x0A8C, lv(T1), int(4), lv(v), int(0)).op(0x000A, lv(T1), int(4)); } // (by 1/50 s)
  // the turn of its three axes as a quaternion: heading, then nose, then lean
  const half = (v, sn, cs) => { mul(v, 0.5); a.op(0x02F6, lv(v), lv(sn)).op(0x02F7, lv(v), lv(cs)); };
  mul(Z, -1);
  half(X, MM, SS); half(BM, MS, NX); half(Z, NY, NZ);                                         // sz cz, sx cx, sy cy
  const prod = (d, p, q) => { set(d, V(p)); mul(d, V(q)); };
  prod(X, SS, MS); prod(Y, MM, MS); prod(BM, MM, NX); prod(R, SS, NX);                          // heading × nose: x, y, z, w
  const pair = (d, p, q, sign, u, w) => { prod(d, p, q); prod(J, u, w); if (sign > 0) add(d, V(J)); else sub(d, V(J)); };
  pair(MM, X, NZ, -1, BM, NY); pair(SS, Y, NZ, 1, R, NY); pair(MS, BM, NZ, 1, X, NY); pair(TY, R, NZ, -1, Y, NY);
  a.op(0x07C6, lv(T0), lv(MM), lv(SS), lv(MS), lv(TY)).op(0x07DB, lv(T0), flt(0), flt(0), flt(0));
  a.label('fyn');
  a.op(0x000A, lv(CD), int(NPS)).op(0x000E, lv(BS), int(1));
  a.jump('fy0');
  a.label('fy9');
  a.op(0x0051);

  // Is there another one going to the same point close ahead of T0 (record CD, target T1)? Then it goes slower (J walks the rivals; MM, SS, MS,
  // NX, NY, TY, BM, T2 and SLOT are used)
  a.label('gap');
  wr(CD, N_LIM, int(0), T2);
  rd(CD, N_DIST, BM, T2);
  a.op(0x00AA, lv(T0), lv(NX), lv(NY), lv(TY)).op(0x0085, lv(J), lv(MEM)).op(0x000A, lv(J), int(NB)).op(0x0006, lv(SLOT), int(0));
  a.label('gy0');
  ifc(0x003B, lv(J), lv(CD)); no('gy1');
  a.jump('gyn');
  a.label('gy1');
  rd(J, N_K, T2, MM);
  ifc(0x003B, lv(T2), lv(T1)); no('gyn');
  rd(J, N_DIST, T2, MM);
  ifc(0x0025, lv(BM), lv(T2)); no('gyn');
  rd(J, N_CAR, T2, MM);
  ifc(0x8119, lv(T2)); no('gyn');
  a.op(0x00AA, lv(T2), lv(MM), lv(SS), lv(MS)).op(0x0509, lv(NX), lv(NY), lv(MM), lv(SS), lv(TY));
  below(TY, CONVOY, 'gyn');
  wr(CD, N_LIM, int(1), T2);
  a.op(0x0051);
  a.label('gyn');
  a.op(0x000A, lv(J), int(NPS)).op(0x000A, lv(SLOT), int(1));
  ifc(0x001D, lv(NS), lv(SLOT)); no('gy9');
  a.jump('gy0');
  a.label('gy9');
  a.op(0x0051);
}

// The drivers of `count` rivals: from a place in DRIVERS that depends on the race (its points), the ones after it → [[model, type]]
function pickDrivers(pts, count) {
  const seed = Math.abs(Math.round(pts.reduce((s, p) => s + p.x * 7 + p.y * 13, 0))) % DRIVERS.length;
  return Array.from({ length: count }, (_, k) => DRIVERS[(seed + k) % DRIVERS.length]);
}

// The prize at the finish: money, health (up to the player's max health: the byte the game keeps for it, 0xB7CEE7, at least 100),
// armour (the game stops at the max) and a weapon with its ammo; the box at the top tells what it was. tag: makes its labels its own
function givePrize(a, p, text, tag) {
  const ifc = (cond, ...args) => a.op(0x00D6, int(0)).op(cond, ...args);
  if (p.money) a.op(0x0109, int(0), int(p.money));
  if (p.health) {
    a.op(0x0A8D, int(0xB7CEE7), int(1), int(0), lv(T0));
    ifc(0x0019, lv(T0), int(99)); a.op(0x004D, ref('pm' + tag));
    a.jump('pk' + tag);
    a.label('pm' + tag).op(0x0006, lv(T0), int(100));
    a.label('pk' + tag).op(0x0226, lv(PLAYER), lv(T1)).op(0x000A, lv(T1), int(p.health));
    ifc(0x001D, lv(T1), lv(T0)); a.op(0x004D, ref('ph' + tag));
    a.op(0x0085, lv(T1), lv(T0));
    a.label('ph' + tag).op(0x0223, lv(PLAYER), lv(T1));
  }
  if (p.armour) a.op(0x035F, lv(PLAYER), int(p.armour));
  if (p.weapon) {
    const model = weaponModel(p.weapon);
    if (model) loadModel(a, model, 'pw' + tag);
    a.op(0x01B2, lv(PLAYER), int(p.weapon), int(Math.max(1, p.ammo | 0)));
    a.op(0x01B9, lv(PLAYER), int(p.weapon));
    if (model) a.op(0x0249, int(model));
  }
  if (text) a.op(0x0ACA, str(text));
}
