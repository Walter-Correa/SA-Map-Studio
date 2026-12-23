// SPDX-License-Identifier: MPL-2.0
// A sequence of objectives in Singleplayer (editor/sequences.js): one CLEO script each. Like the game's own missions, it starts at the red
// marker of its missions (the game's contact point: the icon on the radar and the marker) and only when no other mission is on: while it runs the
// game's $ONMISSION is 1, so no mission of the game starts and its save spots do not save. Each step shows its objective at the bottom, its
// place on the radar (and the red marker for a point), the time left on the right, and runs its actions when it starts and ends (the same
// actions as the areas, emitAction). It fails by time, by dying or being arrested, or by leaving the vehicle; the player cancels it with a key.
// $ONMISSION goes back to 0 at the end, at a failure, at a cancel, and just before the game is saved (CLEO+ 0ED1: the save never keeps the
// game on a mission, nor the marks of the script); after the save the sequence goes on.
import { Asm, int, flt, lv, gv, ref, str, scriptStart, emitAction, cameraBack, ascii, gameCodes, cutText, ON_MISSION, BUSY_VAR } from './cleo.js';
import { inside, IN } from './cleoAreas.js';

const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, NOW = 25;
// 0 1 while it runs, 1 the step, 2 the icon of the start, 3 the mark of the step on the radar, 4 when the step fails (0: never), 5 when the step
// ends (a wait; staying: since the player is inside), 6 1 while the player is in a vehicle, 7 1 after a save, 8 1 while the step's scene holds the
// camera, 9 1 once the player left the start marker, 10 the memory of the text of the time, 11 1 once the cancel key was up, 12 the slot of a save
const RUN = 0, STEP = 1, BL = 2, MB = 3, FAIL = 4, END = 5, CAR = 6, SAVED = 7, CAM = 8, READY = 9, MEM = 10, KEY = 11, SLOT = 12;
const END_ARGS = { end: true };
// The start marker: how close it shows (m) and its size (the game's mission markers)
const NEAR = 60, START_R = 1.2, START_H = 2;
// The time left on the right, under the wanted level (like the game's mission timers): its right edge, its line and the size of its letters
// (CLEO+ 0E63 draws them twice as tall as the game's own texts of that size)
const HUD_X = 608, HUD_Y = 150, HUD_W = 0.32, HUD_H = 0.7;
// The colors of the marks on the radar (0165): yellow a place, blue a vehicle
const YELLOW = 4, BLUE = 2;

// e: { name, start: { x, y, z, icon }, key (virtual key that cancels), hint (text when it starts), steps: [{ type, text, textTime, place: { x, y, z }
// or null, r (the radius of a point), shape (an area, in the world) or null, models, ms, failMs, failDeath, failVehicle, marker, color, scene (a camera
// action) or null, onStart, onEnd (actions ready for emitAction), at: { x, y, z } (where its actions happen) }], endText, failText, prize: [actions],
// text: { time, cancelled } }
export function seqScript(e) {
  const a = new Asm();
  const ifc = (cond, ...args) => a.op(0x00D6, int(0)).op(cond, ...args);
  const no = (label) => a.op(0x004D, ref(label));
  const onMission = gv(ON_MISSION);
  const steps = e.steps, n = steps.length;
  const say = (s, time) => { const m = cutText(gameCodes(ascii(s))); if (m) a.op(0x0ACD, str(m), int(time)); };
  const big = (s, color) => { const m = cutText(gameCodes(ascii(s))); if (m) a.op(0x0ACB, str(color + m), int(5000), int(1)); };

  scriptStart(a);
  a.label('wp').op(0x0001, int(250));                                                       // waits for the player
  ifc(0x0256, int(0)); no('wp');
  a.op(0x01F5, int(0), lv(PLAYER));
  for (const v of [RUN, STEP, BL, MB, FAIL, END, CAR, SAVED, CAM, READY, KEY]) a.op(0x0006, lv(v), int(0));
  a.op(0x0AC8, int(64), lv(MEM));
  a.op(0x0ED1, int(1), ref('sv'), lv(SLOT));                                                 // CLEO+: 'sv' runs just before a save

  a.label('loop');
  ifc(0x0039, lv(RUN), int(1)); no('lslow');
  a.label('lfast').op(0x0001, int(0));                                                       // running, or near the start: every frame (the marker)
  a.jump('top');
  a.label('lslow');
  ifc(0x00FE, lv(PLAYER), flt(e.start.x), flt(e.start.y), flt(e.start.z), flt(NEAR), flt(NEAR), flt(NEAR), int(0)); no('lwait');
  a.jump('lfast');
  a.label('lwait').op(0x0001, int(250));
  a.label('top');
  a.op(0x01BD, lv(NOW));
  // after a save: on the mission again, with the mark of the step
  ifc(0x0039, lv(SAVED), int(1)); no('nsaved');
  a.op(0x0006, lv(SAVED), int(0));
  ifc(0x0039, lv(RUN), int(1)); no('nsaved');
  a.op(0x0004, onMission, int(1));
  a.op(0x0050, ref('remark'));
  a.label('nsaved');
  ifc(0x0039, lv(RUN), int(1)); no('nbusy');                                                  // $ONMISSION is of this sequence (see canSave in cleo.js)
  a.op(0x0AB3, int(BUSY_VAR), lv(NOW));
  a.label('nbusy');
  // the icon of the start: while it can start (no mission on) and the player is out of the interiors, like the icons of the game
  a.op(0x0006, lv(T0), int(0));
  ifc(0x0039, lv(RUN), int(0)); no('bset');
  ifc(0x0038, onMission, int(0)); no('bset');
  a.op(0x09E8, lv(PLAYER), lv(T1));
  ifc(0x0039, lv(T1), int(0)); no('bset');
  a.op(0x0006, lv(T0), int(1));
  a.label('bset');
  ifc(0x0039, lv(T0), int(1)); no('boff');
  ifc(0x0039, lv(BL), int(0)); no('bdone');
  // (the game's contact point, like the start of its missions: the icon and the red marker, hidden by the game while a mission is on)
  a.op(0x02A7, flt(e.start.x), flt(e.start.y), flt(e.start.z), int(e.start.icon), lv(BL));
  a.jump('bdone');
  a.label('boff');
  ifc(0x0039, lv(BL), int(0)); no('bdel');
  a.jump('bdone');
  a.label('bdel').op(0x0164, lv(BL)).op(0x0006, lv(BL), int(0));
  a.label('bdone');
  ifc(0x0039, lv(RUN), int(1)); no('idle');
  a.jump('run');

  // not running: the marker while no mission is on; it starts when the player comes into it (after having been out of it)
  a.label('idle');
  ifc(0x0256, int(0)); no('loop');
  ifc(0x0038, onMission, int(0)); no('loop');
  ifc(0x00FE, lv(PLAYER), flt(e.start.x), flt(e.start.y), flt(e.start.z), flt(NEAR), flt(NEAR), flt(NEAR), int(0)); no('loop');
  ifc(0x00FE, lv(PLAYER), flt(e.start.x), flt(e.start.y), flt(e.start.z + 1), flt(START_R), flt(START_R), flt(START_H), int(0)); no('out');
  ifc(0x0039, lv(READY), int(1)); no('loop');
  a.op(0x0004, onMission, int(1));
  a.op(0x0006, lv(RUN), int(1)).op(0x0006, lv(READY), int(0)).op(0x0006, lv(KEY), int(0));
  ifc(0x0039, lv(BL), int(0)); no('sbl');           // (handle 0 is no blip: removing it could take another script's)
  a.jump('sgo');
  a.label('sbl').op(0x0164, lv(BL)).op(0x0006, lv(BL), int(0));
  a.label('sgo');
  if (e.hint) a.op(0x0ACA, str(cutText(gameCodes(ascii(e.hint)))));
  a.jump(n ? 'qb0' : 'win');
  a.label('out').op(0x0006, lv(READY), int(1));
  a.jump('loop');

  // running: the step of now
  a.label('run');
  steps.forEach((s, j) => { ifc(0x0039, lv(STEP), int(j)); no('rn' + j); a.jump('qc' + j); a.label('rn' + j); });
  a.jump('loop');

  // the clock: T0 = the milliseconds left, drawn on the right as minutes:seconds
  a.label('clock');
  a.op(0x000A, lv(T0), int(999));
  ifc(0x0029, lv(T0), int(0)); no('ck0');
  a.jump('ck1');
  a.label('ck0').op(0x0006, lv(T0), int(0));
  a.label('ck1');
  a.op(0x0A91, lv(T0), int(1000), lv(T0)).op(0x0A91, lv(T0), int(60), lv(T1)).op(0x0A90, lv(T1), int(60), lv(T2)).op(0x0A8F, lv(T0), lv(T2), lv(T2));
  a.op(0x0AD3, lv(MEM), str(`~y~${ascii(e.text.time)} ~w~%d:%02d`), lv(T1), lv(T2), END_ARGS);
  a.op(0x0E63, lv(MEM), int(3), flt(HUD_X), flt(HUD_Y), flt(HUD_W), flt(HUD_H), int(0), int(1), int(1), int(2),
    flt(0), int(0), int(255), int(255), int(255), int(255), int(1), int(0), int(0), int(0), int(0), int(255), int(0), int(0), int(0), int(0), int(0));
  a.op(0x0051);

  // the mark of the step on the radar again (after a save)
  a.label('remark');
  steps.forEach((s, j) => { ifc(0x0039, lv(STEP), int(j)); no('rm' + j); a.op(0x0050, ref('qm' + j)); a.label('rm' + j); });
  a.op(0x0051);

  // what a step leaves: its mark, its scene
  a.label('clean');
  ifc(0x0039, lv(MB), int(0)); no('cl1');
  a.jump('cl2');
  a.label('cl1').op(0x0164, lv(MB)).op(0x0006, lv(MB), int(0));
  a.label('cl2');
  ifc(0x0039, lv(CAM), int(1)); no('cl3');
  cameraBack(a).op(0x01B4, int(0), int(1)).op(0x0006, lv(CAM), int(0));
  a.label('cl3');
  a.op(0x0051);

  const actions = (list, tag, at) => list.forEach((act, i) => {
    if (act.wait > 0) a.op(0x0001, int(act.wait));
    const own = act.x || act.y;
    emitAction(a, act.type === 'explosion' ? { ...act, atPlayer: true } : act, own ? act.x : at.x, own ? act.y : at.y, own ? act.z : at.z, `${tag}_${i}_`);
  });

  steps.forEach((s, j) => {
    // its mark on the radar
    a.label('qm' + j);
    if (s.marker && s.place) {
      a.op(0x018A, flt(s.place.x), flt(s.place.y), flt(s.place.z), lv(MB)).op(0x018B, lv(MB), int(2)).op(0x0165, lv(MB), int(s.color === 'blue' ? BLUE : YELLOW));
    }
    a.op(0x0051);
    // it begins
    a.label('qb' + j);
    a.op(0x0006, lv(STEP), int(j));
    a.op(0x01BD, lv(NOW));
    a.op(0x0006, lv(END), int(0)).op(0x0006, lv(FAIL), int(0)).op(0x0006, lv(CAR), int(0));
    if (s.failMs > 0) a.op(0x0085, lv(FAIL), lv(NOW)).op(0x000A, lv(FAIL), int(s.failMs));
    if (s.type === 'wait') a.op(0x0085, lv(END), lv(NOW)).op(0x000A, lv(END), int(s.ms));
    ifc(0x00DF, lv(PLAYER)); no('qv' + j);
    a.op(0x0006, lv(CAR), int(1));
    a.label('qv' + j);
    say(s.text, s.textTime);
    a.op(0x0050, ref('qm' + j));
    if (s.scene) {
      a.op(0x01B4, int(0), int(0)).op(0x0006, lv(CAM), int(1));
      emitAction(a, { ...s.scene, holdCamera: true }, s.at.x, s.at.y, s.at.z, `qs${j}_`);
    }
    actions(s.onStart, 'qa' + j, s.at);
    a.jump('loop');

    // at each frame: did it fail, was it done?
    a.label('qc' + j);
    if (s.failDeath) { ifc(0x0256, int(0)); no('fail'); }
    ifc(0x0256, int(0)); no('loop');                                                         // dead or arrested: nothing counts until he is back
    a.op(0x0006, lv(T0), int(0));
    ifc(0x00DF, lv(PLAYER)); no('qi' + j);
    a.op(0x0006, lv(T0), int(1));
    a.label('qi' + j);
    if (s.failVehicle) {
      ifc(0x0039, lv(CAR), int(1)); no('qo' + j);
      ifc(0x0039, lv(T0), int(0)); no('qo' + j);
      a.jump('fail');
      a.label('qo' + j);
    }
    a.op(0x0085, lv(CAR), lv(T0));
    if (s.failMs > 0) { ifc(0x001D, lv(NOW), lv(FAIL)); no('qt' + j); a.jump('fail'); a.label('qt' + j); }
    // the key that cancels: pressed after it was up
    ifc(0x0AB0, int(e.key)); no('qk' + j);
    ifc(0x0039, lv(KEY), int(1)); no('qx' + j);
    a.jump('cancel');
    a.label('qk' + j).op(0x0006, lv(KEY), int(1));
    a.label('qx' + j);
    const pass = 'qe' + j;
    switch (s.type) {
      case 'goto':
      case 'reach':
        if (s.shape) {
          inside(a, s.shape, 's' + j);
          ifc(0x0039, lv(IN), int(1)); no('qn' + j);
          a.jump(pass);
        } else if (s.place) {
          ifc(0x00FE, lv(PLAYER), flt(s.place.x), flt(s.place.y), flt(s.place.z), flt(s.r), flt(s.r), flt(Math.max(3, s.r)), int(s.marker ? 1 : 0)); no('qn' + j);
          a.jump(pass);
        } else a.jump(pass);
        break;
      case 'vehicle': {
        ifc(0x00DF, lv(PLAYER)); no('qn' + j);
        if (s.models.length) {
          a.op(0x03C0, lv(PLAYER), lv(T1)).op(0x0441, lv(T1), lv(T2));
          s.models.forEach((m) => { ifc(0x0039, lv(T2), int(m)); no(`qm${j}_${m}`); a.jump(pass); a.label(`qm${j}_${m}`); });
          a.jump('qn' + j);
        } else a.jump(pass);
        break;
      }
      case 'pickup':
        if (s.place) {
          ifc(0x00FE, lv(PLAYER), flt(s.place.x), flt(s.place.y), flt(s.place.z + 0.5), flt(1.5), flt(1.5), flt(2), int(0)); no('qn' + j);
        }
        a.jump(pass);
        break;
      case 'stay':
        if (s.shape) {
          inside(a, s.shape, 's' + j);
          ifc(0x0039, lv(IN), int(1)); no('qy' + j);
          ifc(0x0039, lv(END), int(0)); no('qz' + j);
          a.op(0x0085, lv(END), lv(NOW)).op(0x000A, lv(END), int(s.ms));
          a.label('qz' + j);
          ifc(0x001D, lv(NOW), lv(END)); no('qn' + j);
          a.jump(pass);
          a.label('qy' + j).op(0x0006, lv(END), int(0));
          a.jump('qn' + j);
        } else a.jump(pass);
        break;
      default:                                                                                // wait
        ifc(0x001D, lv(NOW), lv(END)); no('qn' + j);
        a.jump(pass);
    }
    // not yet: the time left on the right
    a.label('qn' + j);
    if (s.failMs > 0) a.op(0x0085, lv(T0), lv(FAIL)).op(0x0062, lv(T0), lv(NOW)).op(0x0050, ref('clock'));
    else if (s.type === 'stay') {
      ifc(0x8039, lv(END), int(0)); no('loop');
      a.op(0x0085, lv(T0), lv(END)).op(0x0062, lv(T0), lv(NOW)).op(0x0050, ref('clock'));
    }
    a.jump('loop');

    // done: its mark and scene go, its actions at the end, then the next step
    a.label(pass);
    a.op(0x0050, ref('clean'));
    actions(s.onEnd, 'qd' + j, s.at);
    a.jump(j + 1 < n ? 'qb' + (j + 1) : 'win');
  });

  // the end: the mission is over, the message and the prize
  a.label('win');
  a.op(0x0050, ref('clean'));
  a.op(0x0006, lv(RUN), int(0)).op(0x0004, onMission, int(0));
  a.op(0x0394, int(1));                                                                      // the game's "mission passed" tune
  big(e.endText, '~y~');
  actions(e.prize, 'qp', e.start);
  a.jump('loop');
  a.label('fail');
  a.op(0x0050, ref('clean'));
  a.op(0x0006, lv(RUN), int(0)).op(0x0004, onMission, int(0));
  big(e.failText, '~r~');
  a.jump('loop');
  a.label('cancel');
  a.op(0x0050, ref('clean'));
  a.op(0x0006, lv(RUN), int(0)).op(0x0004, onMission, int(0));
  say(e.text.cancelled, 3000);
  a.jump('loop');

  // just before a save: the save keeps no mission on and no marks of the script; it goes on after (see 'nsaved')
  a.label('sv');
  ifc(0x0039, lv(BL), int(0)); no('sv1');
  a.jump('sv2');
  a.label('sv1').op(0x0164, lv(BL)).op(0x0006, lv(BL), int(0));
  a.label('sv2');
  ifc(0x0039, lv(RUN), int(1)); no('sv4');
  ifc(0x0039, lv(MB), int(0)); no('sv3');
  a.jump('sv5');
  a.label('sv3').op(0x0164, lv(MB)).op(0x0006, lv(MB), int(0));
  a.label('sv5');
  a.op(0x0004, onMission, int(0)).op(0x0006, lv(SAVED), int(1));
  a.label('sv4');
  a.op(0x0ED0);
  return a.build();
}
