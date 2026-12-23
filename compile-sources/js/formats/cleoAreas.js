// SPDX-License-Identifier: MPL-2.0
// Singleplayer areas (see editor/areas.js): a CLEO script made with the editor's assembler. At each turn of its loop it checks the player
// against the shape of each area: entering, leaving, staying a while, pressing a key inside or being inside fire the triggers, whose actions
// run one after the other (a wait between them holds the script for that long). What lasts while the player is inside (top speed, no damage,
// fewer cars and people, the camera) ends when he leaves. Each turn first looks at the areas he left, then at the ones he is in, so a leave always
// comes before the enter of the next area; and after actions that move him or wait, the turn starts over (the areas after it would see him
// where he was, and the ones before it would only see him leave after all that).
import { Asm, int, flt, lv, ref, scriptStart, waitPlayer, emitAction, cameraBack, ASK_WAITS } from './cleo.js';

const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, T3 = 27, T6 = 24;
// IN: 1 when the player is inside the area being checked; NOW: the game's clock (emitAction leaves both alone); MOVED: 1 after a trigger whose
// actions move the player or wait (only the actors scripts use this variable); FIRST: 1 in the first turn after the script started
export const IN = 26;
const NOW = 25, MOVED = 23, FIRST = 22;
// the actions that put the player somewhere else
const MOVES = new Set(['teleport', 'push', 'vehicle', 'save']);
export const AREAS_BUDGET = 22;
// Each area keeps: when the player came in (0 = outside), the last time each of its triggers fired (-1 = done for good), and its top speed (if
// one of its actions sets it)
export const areaVars = (e) => 1 + e.triggers.length + (e.speedVar ? 1 : 0);

// items: { name, shape (editor/areas.js streamerShape, in the world), mid: { x, y, z }, triggers: [{ when, ms, vk, on, seat, models, minSpeed,
// hourFrom, hourTo, skins, once, cooldown (ms), actions: [action ready for emitAction] }], lasting: { proof, density, camera } (end when he
// leaves), speedVar (true: an action sets its top speed) }
export function areasScript(items) {
  const a = new Asm();
  scriptStart(a);
  waitPlayer(a);
  let next = 0;
  for (const e of items) {
    e.base = next;
    next += areaVars(e);
    for (let k = 0; k < areaVars(e); k++) a.op(0x0006, lv(e.base + k), int(0));
  }
  a.op(0x0006, lv(MOVED), int(0));
  const saves = items.some(e => e.triggers.some(savesIn));
  if (saves) a.op(0x0006, lv(FIRST), int(1));
  a.label('loop');
  a.op(0x0001, int(0));
  items.forEach((e, k) => leaving(a, e, k));
  items.forEach((e, k) => area(a, e, k));
  if (saves) a.op(0x0006, lv(FIRST), int(0));
  a.jump('loop');
  // a copy of the live test that is no longer in charge: what lasts goes back to normal
  a.label('stop');
  for (const e of items) undo(a, e);
  a.op(0x004E);
  return a.build();
}

// A trigger of coming in that opens the save menu. The game that was saved inside the area starts there: only then the menu does not open again
const savesIn = (tg) => tg.when === 'enter' && tg.actions.some(x => x.type === 'save');

// The shape test: IN = 1 when the player is inside (k: what makes its labels its own). The sequences use it too (cleoSeq.js)
export function inside(a, s, k) {
  const out = 'o' + k;
  a.op(0x0006, lv(IN), int(0));
  a.op(0x00A0, lv(PLAYER), lv(T1), lv(T2), lv(T3));
  const dist2 = (withZ) => {
    a.op(0x0087, lv(T0), lv(T1)).op(0x000F, lv(T0), flt(s.x)).op(0x006B, lv(T0), lv(T0));
    a.op(0x0087, lv(T6), lv(T2)).op(0x000F, lv(T6), flt(s.y)).op(0x006B, lv(T6), lv(T6)).op(0x005B, lv(T0), lv(T6));
    if (withZ) a.op(0x0087, lv(T6), lv(T3)).op(0x000F, lv(T6), flt(s.z)).op(0x006B, lv(T6), lv(T6)).op(0x005B, lv(T0), lv(T6));
  };
  const r2 = (r) => flt(r * r);
  switch (s.type) {
    case 'circle':
      dist2(false);
      a.op(0x00D6, int(0)).op(0x0023, r2(s.r), lv(T0)).op(0x004D, ref(out));
      break;
    case 'cylinder':
      dist2(false);
      a.op(0x00D6, int(2)).op(0x0023, r2(s.r), lv(T0)).op(0x0021, lv(T3), flt(s.minz)).op(0x0023, flt(s.maxz), lv(T3)).op(0x004D, ref(out));
      break;
    case 'sphere':
      dist2(true);
      a.op(0x00D6, int(0)).op(0x0023, r2(s.r), lv(T0)).op(0x004D, ref(out));
      break;
    case 'rectangle':
      a.op(0x00D6, int(3)).op(0x0021, lv(T1), flt(s.minx)).op(0x0023, flt(s.maxx), lv(T1)).op(0x0021, lv(T2), flt(s.miny)).op(0x0023, flt(s.maxy), lv(T2)).op(0x004D, ref(out));
      break;
    case 'cuboid':
      a.op(0x00D6, int(5)).op(0x0021, lv(T1), flt(s.minx)).op(0x0023, flt(s.maxx), lv(T1)).op(0x0021, lv(T2), flt(s.miny)).op(0x0023, flt(s.maxy), lv(T2))
        .op(0x0021, lv(T3), flt(s.minz)).op(0x0023, flt(s.maxz), lv(T3)).op(0x004D, ref(out));
      break;
    default: {
      // a polygon (or a turned rectangle or cuboid): inside its height, inside its box, then a line from the player crosses its edges an odd number
      // of times (IN changes at each edge it crosses)
      const p = s.points, xs = p.map(q => q[0]), ys = p.map(q => q[1]);
      if (s.z) a.op(0x00D6, int(1)).op(0x0021, lv(T3), flt(s.z[0])).op(0x0023, flt(s.z[1]), lv(T3)).op(0x004D, ref(out));
      a.op(0x00D6, int(3)).op(0x0021, lv(T1), flt(Math.min(...xs))).op(0x0023, flt(Math.max(...xs)), lv(T1))
        .op(0x0021, lv(T2), flt(Math.min(...ys))).op(0x0023, flt(Math.max(...ys)), lv(T2)).op(0x004D, ref(out));
      p.forEach(([xi, yi], i) => {
        const [xj, yj] = p[(i + p.length - 1) % p.length];
        if (yi === yj) return;
        const e = `e${k}_${i}`;
        a.op(0x00D6, int(1)).op(0x0021, lv(T2), flt(Math.min(yi, yj) - 0.0005)).op(0x0023, flt(Math.max(yi, yj)), lv(T2)).op(0x004D, ref(e));
        a.op(0x0087, lv(T0), lv(T2)).op(0x000F, lv(T0), flt(yi)).op(0x0013, lv(T0), flt((xj - xi) / (yj - yi))).op(0x000B, lv(T0), flt(xi));
        a.op(0x00D6, int(0)).op(0x0025, lv(T0), lv(T1)).op(0x004D, ref(e));
        a.op(0x0006, lv(T6), int(1)).op(0x0062, lv(T6), lv(IN)).op(0x0085, lv(IN), lv(T6));
        a.label(e);
      });
      a.jump('p' + k);
    }
  }
  if (s.type !== 'polygon') a.op(0x0006, lv(IN), int(1));
  else a.label('p' + k);
  a.label(out);
}

// What lasts while inside goes back to normal
function undo(a, e) {
  const l = e.lasting || {};
  if (l.proof) a.op(0x02AB, lv(PLAYER), int(0), int(0), int(0), int(0), int(0));
  if (l.density) a.op(0x03DE, flt(1)).op(0x01EB, flt(1));
  if (l.camera) cameraBack(a);
  if (e.speedVar) a.op(0x0006, lv(e.base + 1 + e.triggers.length), int(0));
}

const triggers = (e, when) => e.triggers.map((tg, t) => [tg, t]).filter(([tg]) => tg.when === when);

// After the triggers of an area: when one of them moved the player (or waited), the turn starts over
function again(a, go) {
  a.op(0x00D6, int(0)).op(0x0039, lv(MOVED), int(1)).op(0x004D, ref(go));
  a.op(0x0006, lv(MOVED), int(0)).jump('loop');
  a.label(go);
}

// Outside an area he was in: he just left it
function leaving(a, e, k) {
  const at = lv(e.base), done = 'n' + k + 'L';
  inside(a, e.shape, k + 'L');
  a.op(0x00D6, int(0)).op(0x0039, lv(IN), int(0)).op(0x004D, ref(done));
  a.op(0x00D6, int(0)).op(0x8039, at, int(0)).op(0x004D, ref(done));
  a.op(0x01BD, lv(NOW));
  a.op(0x0006, at, int(0));
  undo(a, e);
  const leave = triggers(e, 'leave');
  for (const [tg, t] of leave) fire(a, e, k, tg, t);
  if (leave.some(([tg]) => moves(tg))) again(a, 'g' + k + 'L');
  a.label(done);
}

// (a request to a gate or to an object that moves by stages may wait for the one before it)
const moves = (tg) => tg.actions.some(x => MOVES.has(x.type) || x.wait > 0 || ASK_WAITS.has(x.type));

function area(a, e, k) {
  const at = lv(e.base), sp = e.speedVar ? lv(e.base + 1 + e.triggers.length) : null;
  const trig = (when) => triggers(e, when);
  inside(a, e.shape, k);
  a.op(0x01BD, lv(NOW));
  a.op(0x00D6, int(0)).op(0x0039, lv(IN), int(1)).op(0x004D, ref('n' + k));
  // inside: just came in?
  a.op(0x00D6, int(0)).op(0x0039, at, int(0)).op(0x004D, ref('i' + k));
  a.op(0x0085, at, lv(NOW));
  a.op(0x00D6, int(0)).op(0x0039, at, int(0)).op(0x004D, ref('j' + k)).op(0x0006, at, int(1));
  a.label('j' + k);
  for (const [tg, t] of trig('enter')) fire(a, e, k, tg, t);
  a.label('i' + k);
  // staying, pressing a key, being inside
  for (const [tg, t] of trig('stay')) {
    const last = lv(e.base + 1 + t), skip = `w${k}_${t}`;
    a.op(0x0A8F, lv(NOW), at, lv(T0));
    a.op(0x00D6, int(1)).op(0x0019, lv(T0), int(Math.max(0, tg.ms - 1))).op(0x001D, at, last).op(0x004D, ref(skip));
    // (its conditions are looked at once, when the time is up; one that waits to work again, or works once, keeps the time it fired there)
    if (!tg.cooldown && !tg.once) a.op(0x0085, last, lv(NOW));
    fire(a, e, k, tg, t);
    a.label(skip);
  }
  for (const [tg, t] of trig('while')) {
    const last = lv(e.base + 1 + t), skip = `w${k}_${t}`;
    // (the first time one interval after he came in)
    a.op(0x0A8F, lv(NOW), at, lv(T0));
    a.op(0x00D6, int(0)).op(0x0019, lv(T0), int(Math.max(0, tg.ms - 1))).op(0x004D, ref(skip));
    a.op(0x0A8F, lv(NOW), last, lv(T0));
    a.op(0x00D6, int(21)).op(0x0039, last, int(0)).op(0x0019, lv(T0), int(Math.max(0, tg.ms - 1))).op(0x004D, ref(skip));
    fire(a, e, k, tg, t);
    a.label(skip);
  }
  for (const [tg, t] of trig('key')) {
    const skip = `w${k}_${t}`;
    a.op(0x00D6, int(0)).op(0x0AB0, int(tg.vk)).op(0x004D, ref(skip));
    fire(a, e, k, { ...tg, cooldown: Math.max(tg.cooldown, 600) }, t);
    a.label(skip);
  }
  // the top speed of the vehicle (km/h; the game's speed is in meters a second)
  if (sp) {
    a.op(0x00D6, int(1)).op(0x0019, sp, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref('v' + k));
    a.op(0x03C0, lv(PLAYER), lv(T1)).op(0x02E3, lv(T1), lv(T2)).op(0x0013, lv(T2), flt(3.6));
    a.op(0x0093, lv(T0), sp);
    a.op(0x00D6, int(0)).op(0x0025, lv(T2), lv(T0)).op(0x004D, ref('v' + k));
    // (only less of the speed it has, the way it goes: 04BA would push forward a car in reverse or sliding)
    a.op(0x0073, lv(T0), lv(T2)).op(0x0A97, lv(T1), lv(T1)).op(0x000A, lv(T1), int(0x44));
    for (let n = 0; n < 3; n++) {
      if (n) a.op(0x000A, lv(T1), int(4));
      a.op(0x0A8D, lv(T1), int(4), int(0), lv(T2)).op(0x006B, lv(T2), lv(T0)).op(0x0A8C, lv(T1), int(4), lv(T2), int(0));
    }
    a.label('v' + k);
  }
  if (e.triggers.some(tg => tg.when !== 'leave' && moves(tg))) again(a, 'g' + k);
  a.label('n' + k);
}

// The conditions of a trigger, then its actions; its last time (or -1 when it fires only once)
function fire(a, e, k, tg, t) {
  const last = lv(e.base + 1 + t), skip = `f${k}_${t}_${tg.when}`;
  if (tg.once) a.op(0x00D6, int(0)).op(0x8039, last, int(-1)).op(0x004D, ref(skip));
  if (tg.cooldown > 0) {
    a.op(0x0A8F, lv(NOW), last, lv(T0));
    a.op(0x00D6, int(21)).op(0x0039, last, int(0)).op(0x0019, lv(T0), int(tg.cooldown - 1)).op(0x004D, ref(skip));
  }
  const car = tg.on === 'vehicle' || tg.seat !== 'any' || tg.models.length || tg.minSpeed > 0;
  if (car) a.op(0x00D6, int(0)).op(0x00DF, lv(PLAYER)).op(0x004D, ref(skip));
  else if (tg.on === 'foot') a.op(0x00D6, int(0)).op(0x80DF, lv(PLAYER)).op(0x004D, ref(skip));
  if (car) a.op(0x03C0, lv(PLAYER), lv(T1));
  if (tg.seat !== 'any') {
    a.op(0x046C, lv(T1), lv(T2));
    a.op(0x00D6, int(0)).op(tg.seat === 'driver' ? 0x003B : 0x803B, lv(T2), lv(PLAYER)).op(0x004D, ref(skip));
  }
  const oneOf = (list, tag) => {
    a.op(0x0006, lv(T6), int(0));
    list.forEach((m, i) => a.op(0x00D6, int(0)).op(0x0039, lv(T2), int(m)).op(0x004D, ref(`${tag}${i}`)).op(0x0006, lv(T6), int(1)).label(`${tag}${i}`));
    a.op(0x00D6, int(0)).op(0x0039, lv(T6), int(1)).op(0x004D, ref(skip));
  };
  if (tg.models.length) { a.op(0x0441, lv(T1), lv(T2)); oneOf(tg.models, `m${k}_${t}_${tg.when}_`); }
  if (tg.minSpeed > 0) {
    a.op(0x02E3, lv(T1), lv(T2)).op(0x0013, lv(T2), flt(3.6));
    a.op(0x00D6, int(0)).op(0x0021, lv(T2), flt(tg.minSpeed - 0.01)).op(0x004D, ref(skip));
  }
  if (tg.hourFrom >= 0 && tg.hourTo >= 0) {
    a.op(0x00BF, lv(T1), lv(T2));
    a.op(0x00D6, int(tg.hourFrom <= tg.hourTo ? 1 : 21)).op(0x0029, lv(T1), int(tg.hourFrom)).op(0x002B, int(tg.hourTo), lv(T1)).op(0x004D, ref(skip));
  }
  if (tg.skins.length) { a.op(0x0665, lv(PLAYER), lv(T2)); oneOf(tg.skins, `k${k}_${t}_${tg.when}_`); }
  // it fires: its time first (an action that waits must not let it fire again meanwhile)
  a.op(0x0085, last, lv(NOW));
  if (tg.once) a.op(0x0006, last, int(-1));
  tg.actions.forEach((act, i) => {
    if (act.wait > 0) a.op(0x0001, int(act.wait));
    const x = act.x || act.y ? act.x : e.mid.x, y = act.x || act.y ? act.y : e.mid.y, z = act.x || act.y ? act.z : e.mid.z;
    const loaded = act.type === 'save' && tg.when === 'enter' && `l${k}_${t}_${i}`;
    if (loaded) a.op(0x00D6, int(0)).op(0x0039, lv(FIRST), int(0)).op(0x004D, ref(loaded));
    emitAction(a, { ...act, speedVar: e.speedVar ? e.base + 1 + e.triggers.length : -1, mid: e.mid }, x, y, z, `a${k}_${t}_${tg.when}_${i}_`);
    if (loaded) a.label(loaded);
  });
  if (moves(tg)) a.op(0x0006, lv(MOVED), int(1));
  a.label(skip);
}
