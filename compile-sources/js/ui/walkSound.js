// SPDX-License-Identifier: MPL-2.0
// The sounds of "Test in editor": the engine, the tyres, the horn, the knocks, the steps, the water, the rain and the explosions, played from the sound
// banks of the user's own game (/api/game-sound of serve.py) with the volumes and the pitches the game gives them (/api/vehicle-sounds: which engine, horn
// and door each vehicle has). Nothing is read until it is heard, and all of it is let go at the end of the test.
import { app, store } from './common.js';

// Banks of the game
const FEET = { hard: 0, grass: 1, gravel: 2, metal: 3, sand: 4, tile: 5, wood: 6 };
const BULLETS = 27, HITS = 39, BOOMS = 52, HORNS = 74, RAIN = 105, SWIM = 128, GEN = 138, GUNS = 143;
const KIND = { car: 0, bike: 1, bmx: 2, boat: 3, heli: 4, plane: 5, seaplane: 6, oneGear: 7, train: 8, special: 9 };
// What a vehicle sounds like when the exe of the game does not say: [kind, bank driven, bank of the others, pitch, horn, horn pitch, door, volume]
const COMMON = { car: [0, 99, 98, 1, 7, 1, 2, 0], bike: [1, 125, 124, 1, 6, 1, -1, 0], bmx: [2, 19, 18, 1, 0, 1, -1, 0], boat: [3, 22, 21, 1, -1, 1, -1, 0], heli: [4, 85, -1, 1, -1, 1, 0, 0], plane: [5, 120, 54, 1, -1, 1, 0, 0] };
const JETS = new Set([519, 520, 577, 592]);
const DOORS = [[0x27, 0x20], [0x29, 0x22], [0x28, 0x21], [0x2B, 0x24], [0x2A, 0x23]];     // open, close: light, old, new, truck, van
const SIRENS = new Set([407, 416, 427, 433, 490, 523, 528, 544, 596, 597, 598, 599, 601]);
const GEAR = [0.4, 0.22, 0.13, 0.075, 0, -0.075];                 // how much higher the engine goes up in each gear
const ONCE_MOST = 14;                   // sounds played once at the same time
const KEEP = 90;                        // sounds in memory
const SILENT = -58;                     // dB: not heard
const SHARP = new Set(['horn', 'siren']);          // what begins and ends at once
const lerp = (a, b, u) => a + (b - a) * u, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), db = (v) => 20 * Math.log10(Math.max(1e-5, v)), rnd = (a, b) => a + Math.random() * (b - a);
// How much is lost on the way to the camera, as in the game: nothing up to about 5 m, and then more and more (dB; between two of them it goes by the logarithm)
const AWAY = [[4.8, 0], [6, -3.9], [8, -9.8], [11, -16.7], [16, -25.4], [24, -35.4], [40, -49.1], [70, -65.3], [128, -84.3]];
const farther = (d) => { if (d <= AWAY[0][0]) return 0; for (let i = 1; i < AWAY.length; i++) if (d <= AWAY[i][0]) return lerp(AWAY[i - 1][1], AWAY[i][1], Math.log(d / AWAY[i - 1][0]) / Math.log(AWAY[i][0] / AWAY[i - 1][0])); return -100; };
const pick = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const idlePitch = (u) => { const T = [[0, 0], [0.075, 0.7], [0.15, 1.1], [0.25, 1.25], [1, 1.7]]; for (let i = 1; i < T.length; i++) if (u <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (u - T[i - 1][0]) / (T[i][0] - T[i - 1][0])); return 1.7; };

export const soundLevel = () => clamp(+(store.get('walkSound', 70) ?? 70), 0, 100);
export function setSoundLevel(v) { store.set('walkSound', clamp(Math.round(+v || 0), 0, 100)); }

let table = null;                       // { vehicles, volumes }, once for the game folder
const readTable = () => table ||= fetch('/api/vehicle-sounds').then(r => r.json()).catch(() => { table = null; return { vehicles: {}, volumes: {} }; });

// A sound of the game at the rate of the audio of the computer. Its loop may be as short as one wave (the horns: 7 to 30 ms), so what comes after its last
// sample is the beginning of the loop: a decoder that takes silence for it leaves a click in every turn, a buzz over the horn.
const REACH = 12;                       // samples of each side that make a new one
const PHASES = 512;                     // places between two samples: what each one takes from its neighbours is worked out only once
let whole = null;                       // the table of the sounds at the rate of the computer or below it (nearly all of the game)
function shares(cut) {
  if (cut === 1 && whole) return whole;
  const side = REACH * 2, T = new Float32Array((PHASES + 1) * side);
  for (let p = 0; p <= PHASES; p++) {
    const f = p / PHASES;
    let all = 0;
    for (let j = 1 - REACH; j <= REACH; j++) {
      const d = j - f, a = Math.PI * d, w = Math.abs(d) < REACH ? (Math.abs(d) < 1e-6 ? cut : Math.sin(a * cut) / a) * (0.5 + 0.5 * Math.cos(a / REACH)) : 0;
      T[p * side + j + REACH - 1] = w; all += w;
    }
    for (let j = 0; j < side; j++) T[p * side + j] /= all;
  }
  if (cut === 1) whole = T;
  return T;
}
export function soundOf(ctx, pcm, rate, loop) {
  const n = pcm.length, turn = n - loop, out = ctx.sampleRate, k = rate / out, cut = Math.min(1, 1 / k), from = Math.round(loop / k), len = Math.max(1, Math.round(turn / k)), all = from + len;
  const at = (i) => (i < 0 ? 0 : i < n ? pcm[i] : pcm[loop + (i - n) % turn]), T = shares(cut);
  const buffer = ctx.createBuffer(1, all + 1, out), to = buffer.getChannelData(0);
  for (let i = 0; i <= all; i++) {
    // (up to the loop at its own pace, and the loop in a whole number of samples)
    const x = i < from ? i * loop / from : loop + (i - from) * turn / len, x0 = Math.floor(x), k0 = Math.round((x - x0) * PHASES) * REACH * 2, first = x0 + 1 - REACH;
    let sum = 0;
    if (first >= 0 && first + REACH * 2 <= n) for (let j = 0; j < REACH * 2; j++) sum += pcm[first + j] * T[k0 + j];
    else for (let j = 0; j < REACH * 2; j++) sum += at(first + j) * T[k0 + j];
    to[i] = sum / 32768;
  }
  return { buffer, loop: from / out, end: all / out };
}

export class WalkSound {
  constructor() {
    this.loops = new Map();              // key -> a sound that goes on: { node, gain, pan, bank, id, seen }
    this.once = new Set();
    this.files = new Map();              // 'bank/id' -> Promise of { buffer, loop } or null
    this.t = 0; this.frame = 0;
    this.info = { vehicles: {}, volumes: {} };
    this.car = null; this.eng = {}; this.step = 0; this.scrapeUntil = 0;
    readTable().then((d) => { this.info = d; });
  }
  vol(name, common) { return this.info.volumes?.[name] ?? common; }
  // The audio is opened when there is something to hear (a page can only play after a click: the test begins with one)
  open() {
    if (this.ctx || this.gone) return this.ctx;
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    try {
      this.ctx = new A();
      this.out = this.ctx.createGain(); this.out.gain.value = 0;
      // (an explosion beside him does not crack; it only touches what is loud, or the engine and the horn would pull each other up and down)
      const press = this.ctx.createDynamicsCompressor();
      press.threshold.value = -8; press.knee.value = 6; press.ratio.value = 20; press.attack.value = 0.002; press.release.value = 0.2;
      this.out.connect(press); press.connect(this.ctx.destination);
    } catch { this.ctx = null; }
    return this.ctx;
  }
  file(bank, id) {
    const key = `${bank}/${id}`;
    let f = this.files.get(key);
    if (f) return f;
    if (this.files.size >= KEEP) this.files.delete(this.files.keys().next().value);
    f = { ready: null };
    fetch(`/api/game-sound/${key}?v=2`).then(async (r) => {
      if (!r.ok || this.gone) return;
      const loop = +(r.headers.get('X-Loop') ?? -1), raw = await r.arrayBuffer();
      if (this.ctx) f.ready = { quieter: +(r.headers.get('X-Quieter') ?? 0) || 0, ...soundOf(this.ctx, new Int16Array(raw, 44, (raw.byteLength - 44) >> 1), new DataView(raw).getUint32(24, true), Math.max(0, loop)) };
    }).catch(() => { });
    this.files.set(key, f);
    return f;
  }
  // How loud and from which side something there is heard. roll: how far it carries
  heard(at, roll) {
    if (!at) return { db: 0, pan: 0 };
    const c = app.vp.camera, e = c.matrixWorld.elements, dx = at.x - c.position.x, dy = at.y - c.position.y, dz = at.z - c.position.z, d = Math.hypot(dx, dy, dz);
    return { db: farther(d / roll), pan: d < 0.5 ? 0 : clamp((dx * e[0] + dy * e[1] + dz * e[2]) / d, -1, 1) * 0.7 * Math.min(1, d / 6) };
  }
  // A sound that goes on while it is asked for in every frame: volume in dB, pitch
  loop(key, bank, id, volume, pitch = 1, at = null, roll = 2) {
    const h = this.heard(at, roll);
    let l = this.loops.get(key);
    const sharp = SHARP.has(key);
    if (l && (l.bank !== bank || l.id !== id)) { this.end(key, 0.05); l = null; }
    if (!l) {
      if (volume + h.db < SILENT || !this.open()) return;
      const f = this.file(bank, id).ready;
      if (!f) return;
      const c = this.ctx, node = c.createBufferSource(), gain = c.createGain(), pan = c.createStereoPanner();
      node.buffer = f.buffer; node.loop = true; node.loopStart = f.loop; node.loopEnd = f.end;
      gain.gain.value = 0; node.playbackRate.value = clamp(pitch, 0.1, 4); pan.pan.value = h.pan;               // (at its pitch from the first moment)
      node.connect(gain); gain.connect(pan); pan.connect(this.out);
      node.start();
      this.loops.set(key, l = { node, gain, pan, bank, id, from: this.t, length: f.end, quieter: f.quieter });
    }
    l.seen = this.frame;
    const now = this.ctx.currentTime, v = volume + h.db - l.quieter;
    l.gain.gain.setTargetAtTime(v < SILENT ? 0 : 10 ** (v / 20), now, sharp ? 0.006 : 0.04);
    l.node.playbackRate.setTargetAtTime(clamp(pitch, 0.1, 4), now, 0.05);
    l.pan.pan.setTargetAtTime(h.pan, now, 0.05);
    return l;
  }
  end(key, slow = SHARP.has(key) ? 0.03 : 0.12) {
    const l = this.loops.get(key);
    if (!l) return;
    this.loops.delete(key);
    const now = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(now); l.gain.gain.setTargetAtTime(0, now, slow / 3);
    try { l.node.stop(now + slow + 0.05); } catch { /* already stopped */ }
    l.node.onended = () => { l.node.disconnect(); l.gain.disconnect(); l.pan.disconnect(); };
  }
  // A sound played once
  shot(bank, id, volume, at = null, { pitch = 1, roll = 2, spread = 0.05, late = 0 } = {}) {
    if (this.gone || !soundLevel() || !this.open()) return;
    const f = this.file(bank, id);
    // (the first time it is still being read: it is heard as soon as it comes, unless that took long)
    if (!f.ready) { if (late < 6) setTimeout(() => this.shot(bank, id, volume, at, { pitch, roll, spread, late: late + 1 }), 40); return; }
    const h = this.heard(at, roll), v = volume + h.db - f.ready.quieter;
    if (v < SILENT || this.once.size >= ONCE_MOST) return;
    const c = this.ctx, node = c.createBufferSource(), gain = c.createGain(), pan = c.createStereoPanner();
    node.buffer = f.ready.buffer; node.playbackRate.value = pitch * (1 + rnd(-spread, spread));
    gain.gain.value = 10 ** (v / 20); pan.pan.value = h.pan;
    node.connect(gain); gain.connect(pan); pan.connect(this.out);
    this.once.add(node);
    node.onended = () => { this.once.delete(node); node.disconnect(); gain.disconnect(); pan.disconnect(); };
    node.start();
  }

  // ------------------------------------------------------------- every frame
  // now: { c (the vehicle he drives, or null), input (its keys), horn (pressed), k (the person on foot), stepAt (the animation of his steps: 0 to 1 in each
  // step), others (the vehicles nobody drives), rain (0 to 1), grip, paused }
  tick(dt, now) {
    this.t += dt; this.frame++;
    if (this.ctx) {
      this.out.gain.setTargetAtTime(now.paused ? 0 : (soundLevel() / 100) ** 1.5 * 0.3, this.ctx.currentTime, 0.05);
      if (this.ctx.state === 'suspended' && navigator.userActivation?.hasBeenActive !== false) this.ctx.resume().catch(() => { });
    }
    if (soundLevel() > 0 && !now.paused) {
      if (now.c) this.vehicle(now.c, dt, now); else this.car = null;
      for (const c of now.others || []) if (c.wear?.fire || c.wear?.burning) this.loop(`fire:${c.uid}`, BOOMS, 0, -4, 1, c.drv, 3);
      if (now.rain > 0.05) this.loop('rain', RAIN, 0, lerp(-12, 3, now.rain), 1);
    }
    // (what the weapons and the fires ask for comes before this, with the number of the frame before)
    for (const [key, l] of this.loops) if (l.seen < this.frame - 1) this.end(key);
  }

  vehicle(c, dt, now) {
    const d = c.drv, w = c.wear, model = c.item.model, s = this.info.vehicles[model] || COMMON[c.def.vehicleType] || COMMON[c.kind] || COMMON.car, [kind, driven, others, pitch, horn, hornPitch, , more] = s, at = d;
    if (this.car !== c) {
      this.car = c; this.eng = { state: 'off', gear: 1, crz: 0, since: this.t, rotor: -1, siren: false, volume: -20 };
      if (kind !== KIND.bmx && !w?.wreck) this.shot(GEN, 0x25, this.vol('start', -12) + 6, at);
    }
    const e = this.eng, dead = !!w?.wreck, gas = now.input?.gas || 0;
    if (!dead) {
      if (kind === KIND.heli) this.heli(c, e, driven, dt);
      else if (kind === KIND.plane || kind === KIND.seaplane) this.plane(c, e, driven, dt, gas);
      else if (kind === KIND.boat) this.boat(c, e, others, dt);
      else if (kind === KIND.bmx) this.bicycle(c, others);
      else if (kind === KIND.special) { const u = clamp(Math.abs(d.forward) / 25 + Math.abs(gas) * 0.4, 0, 1); if (others >= 0) { this.loop('engine', others, 0, lerp(-12, -4, u), lerp(0.8, 1.15, u) * pitch, at); this.loop('idle', others, 1, lerp(-6, -14, u), lerp(0.9, 1.2, u), at); } }
      else this.engine(c, e, s, dt, now);
      this.horns(c, e, horn, hornPitch, more, now);
    } else e.siren = false;
    if (c.kind === 'boat') return;
    this.tyres(c, kind, now.grip);
    if (w && !dead && w.health < 650) this.loop('steam', GUNS, 28, -20, 1, at, 1.5);
    if (w && !dead && w.health < 390 && c.kind === 'car') this.loop('broken', GEN, 2, lerp(-22, -14, Math.min(1, d.speed / 40)), lerp(0.9, 1.2, Math.min(1, d.speed / 40)), at, 2.5);
    if (w?.fire || w?.burning) this.loop('fire', BOOMS, 0, -4, 1, at, 3);
  }

  // The engine of a car or of a bike, as the game puts it together: turning over, revving with the wheels loose, going up through the gears (the same sound,
  // each time a little lower), at the top speed, and the gas let go
  engine(c, e, s, dt, now) {
    const d = c.drv, [kind, driven, others, , , , , more] = s, h = d.hd, top = Math.max(8, (h.max || 160) / 3.6), gears = kind === KIND.oneGear ? 1 : Math.max(1, h.gears | 0), gas = now.input?.gas || 0;
    // (as in the game, only the key that goes ahead makes it rev: going back it turns over, higher the faster it goes)
    const accel = d.burn ? 1 : Math.max(0, gas), brake = now.input?.hand || (gas < 0 && d.forward > 0.5), u = clamp(d.speed / top, 0, 1);
    const drive = d.wheels.filter(q => q.drive), loose = drive.length && drive.every(q => !q.on), spin = drive.some(q => q.on && q.state === 'spin') || (d.burn ?? false) ? 6 : loose && accel ? 5.5 : 0;
    const revs = clamp(d.revs || 0, 0, 1), up = d.speed > 1 ? clamp(d.vz / d.speed, -0.2, 0.2) / 0.2 : 0, one = Math.min(1, d.speed / (top / gears)), lean = c.kind === 'bike' ? Math.abs(Math.sin(d.lean || 0)) * 0.12 : 0;
    const k = (1 + one * up * 0.15 * (d.forward < 0 ? 1 : -1) * -1) * (1 + lean * one) * (d.boost ? 1.12 : 1) * (s[3] || 1), plus = more + (d.boost ? 3 : 0) - (d.sunk ? 6 : 0);
    const held = accel > 0.58, low = gears > 1 && d.forward < 5, blocked = brake || spin > 5 || loose || low || d.forward < -0.05;
    const to = (state) => { if (e.state !== state) { e.state = state; e.since = this.t; } };
    if (!held) { if (e.state === 'go' || e.state === 'top') this.shot(driven, 2, lerp(-3.5, -1.5, u) + plus, d, { pitch: lerp(0.75, 1.25, u) * k, spread: 0 }); to('idle'); }
    else if (blocked) to('rev');
    else if (e.state !== 'go' && e.state !== 'top') { e.gear = Math.min(gears, Math.max(1, d.gear | 0)); to(gears === 1 ? 'top' : 'go'); }
    if (e.state === 'go') {
      // one time through the sound is one gear
      const l = this.loops.get('go');
      e.crz = 0;
      const pitch = (1 + GEAR[Math.min(5, e.gear)]) * k;
      e.ran = l ? (e.ran || 0) + dt * pitch : 0;
      if (l && e.ran > l.length - 0.12) { e.ran = 0; e.gear++; if (e.gear >= gears && e.gear > (d.gear | 0) - 1) to('top'); e.gear = Math.min(5, e.gear); }
      this.loop('go', driven, 0, lerp(-2, 0, e.gear / 5) + plus, pitch, d);
      if (!l) this.loop('rev', others, 0, -3 + plus, (1 + revs * 0.3) * k, d);                      // (while it is still being read)
    } else if (e.state === 'top') {
      e.crz = Math.min(150, (e.crz || 0) + dt * 30 * u);
      if (d.speed < top * 0.35 && gears > 1) { e.gear = Math.max(1, d.gear | 0); to('go'); }
      this.loop('top', driven, 1, (gears === 1 ? -2 : lerp(0, 2, e.crz / 150)) + plus, (gears === 1 ? 1 : lerp(0.925, 1.25, Math.max(e.crz / 150, u * 0.6))) * k, d);
    } else if (e.state === 'rev') {
      e.spin = clamp((e.spin || 0) + dt * (spin ? 1.6 : -2.4), 0, 1);
      this.loop('rev', others, 0, lerp(-4, 0, revs) + plus, (1 + e.spin * 0.4 + (spin ? 0 : revs * 0.35)) * k, d);
    } else this.loop('idle', others, 1, lerp(-3.5, -1.5, u) + plus, lerp(0.85, 1.5, idlePitch(u)) * k, d);
    if (kind === KIND.car && d.forward < -0.5 && c.kind === 'car') { const r = clamp(-d.forward / 12, 0, 1); this.loop('back', GEN, gas < 0 ? 19 : 20, -6 + db(r), 0.75 + r * 0.2, d, 1); }
    if (d.boost) { this.loop('nitro', GUNS, 10, 0, 0.8, d, 3); this.loop('jet', GEN, 26, -14, 0.9, d, 3); if (!e.boost) this.shot(GUNS, 83, this.vol('nitro', -6), d, { pitch: 0.89 }); }
    e.boost = d.boost;
  }
  tyres(c, kind, grip) {
    const d = c.drv;
    let slide = 0, n = 0, surf = null;
    for (const q of d.wheels) {
      if (!q.on) continue;
      n++; surf ??= q.surf;
      const v = d.speed / 50;
      if (q.state === 'spin') slide += clamp(((d.revs || 0) - 0.2) / 0.8, 0, 1) * 0.75; else if (q.state === 'lock') slide += Math.min(v * 5, 1) * 1.2; else if (q.state === 'skid' && q.slip > 0.35) slide += Math.min(1, v) * 0.75 * (0.5 + q.slip);
    }
    if (!n) return;
    const g = grip?.[surf ?? 0] || {}, soft = g.dust === 'grass' || g.dust === 'mud' || g.dust === 'sand', rough = g.dust === 'gravel' || g.dust === 'dust';
    if (slide > 0.02) {
      const each = slide / d.wheels.length;
      if (kind === KIND.bmx) this.loop('skid', GEN, 0, -12 + db(each), 0.9 + slide * 0.25, d);
      else if (soft) this.loop('skid', GEN, 6, -9 + db(each), 0.9 + slide * 0.2, d);
      else if (rough) this.loop('skid', GEN, 8, -6 + db(each), 0.9 + slide * 0.2, d);
      else this.loop('skid', GEN, 24, db(each), 0.8 + slide * 0.125, d);
    }
    const v = Math.min(1, d.speed / 50 * 2);
    if (v > 0.03 && kind !== KIND.bmx) this.loop('road', GEN, rough || g.wet > 1 ? 22 : 21, -12 + (rough ? 4.5 : 0) + db(v), 1.25 * (soft ? 1.3 : 1), d, 3);
  }
  horns(c, e, horn, pitch, more, now) {
    const siren = SIRENS.has(c.item.model), d = c.drv;
    if (now.horn && !e.horn) e.hornAt = this.t;
    if (!now.horn && e.horn && siren && this.t - e.hornAt < 0.25) e.siren = !e.siren;                                  // (a tap turns the siren on and off)
    if (siren && e.siren) this.loop('siren', HORNS, now.horn && this.t - e.hornAt > 0.25 ? 11 : 10, this.vol('siren', -3), 1, d, 3);
    else if (now.horn && horn > 0) this.loop('horn', HORNS, horn, this.vol('horn', 0) + more, pitch, d, 2.5);
    else if (now.horn && !e.horn && horn === 0) this.shot(HORNS, 0, this.vol('bell', -9), d);
    e.horn = !!now.horn;
  }
  heli(c, e, bank, dt) {
    const d = c.drv, r = clamp(d.rotor || 0, 0, 1), f = this.facing(d), want = lerp(0.5, 1, r) * (1 + (d.m[7] || 0) * -0.2), step = (r < 0.63 ? 0.9 : 0.15) * dt;
    if (r < 0.03) return;
    e.rotor = e.rotor < 0 ? want : clamp(want, e.rotor - step, e.rotor + step);
    this.loop('front', bank, 0, 6 + db((1 - 0.67 * f) * r), e.rotor, d); this.loop('rear', bank, 1, 6 + db((f * 0.5 + 0.5) * r), e.rotor, d); this.loop('near', bank, 3, 2 + db(r), 1, d);
  }
  plane(c, e, bank, dt, gas) {
    const d = c.drv, r = clamp(Math.max(d.rotor || 0, 0) * (0.6 + 0.4 * Math.max(0, gas)), 0, 1), f = this.facing(d), jet = JETS.has(c.item.model);
    if (r < 0.03) return;
    const want = (1 + Math.abs(d.m[6] || 0) * 0.1 - (d.m[7] || 0) * 0.15 + (gas > 0 ? 0.1 : gas < 0 ? -0.05 : 0)) * lerp(0.7, 1, r);
    e.rotor = e.rotor < 0 ? want : clamp(want, e.rotor - 0.18 * dt, e.rotor + 0.18 * dt);
    if (jet) {
      e.volume = gas > 0 ? 0 : Math.max(-30, e.volume - 30 * dt);
      this.loop('front', GEN, 10, 6 + db((1 - 0.67 * f) * r), e.rotor, d); this.loop('rear', GEN, 11, 6 + db((f * 0.5 + 0.5) * r), e.rotor, d); this.loop('jet', GEN, 26, e.volume + db(r), 1, d);
    } else { this.loop('front', bank, 0, 6 + db((1 - 0.67 * f) * r), e.rotor, d); this.loop('rear', bank, 1, 6 + db((f * 0.5 + 0.5) * r), e.rotor, d); this.loop('near', GEN, 17, 4 + db(r), 1, d); }
  }
  // 0: seen from the front, 1: from behind
  facing(d) { const c = app.vp.camera.position, x = d.x - c.x, y = d.y - c.y, z = d.z - c.z, l = Math.hypot(x, y, z) || 1; return clamp(((x * d.m[1] + y * d.m[4] + z * d.m[7]) / l + 1) / 2, 0, 1); }
  boat(c, e, bank, dt) {
    const d = c.drv, u = clamp(Math.max(Math.abs(d.revs || 0), d.speed / 30), 0, 1), want = 0.6 + (1 - (d.m[8] ?? 1)) * 0.1 + u * (d.sunk ? 0.4 : 0.7);
    e.rotor = e.rotor < 0 ? want : clamp(want, e.rotor - dt, e.rotor + dt);
    this.loop('engine', bank, 0, -3 + u * 3, e.rotor, d, 3.5);
    const v = Math.min(1, d.speed / 37);
    if (d.sunk && v > 0.03) this.loop('skim', HITS, 3, 3 + db(v), 0.8 + 0.2 * v, d, 2.5);
  }
  bicycle(c, bank) {
    const d = c.drv, u = clamp(d.speed / Math.max(8, (d.hd.max || 60) / 3.6), 0, 1), n = d.wheels.filter(q => q.on).length;
    if (u < 0.02) return;
    this.loop('tyre', bank, 0, -8 + db(n * 0.5 * u), 0.95 + 0.1 * u + 0.05, d);
    if (!(d.gas > 0)) this.loop('chain', bank, 1, -15 + db(Math.min(1, u * 2)), lerp(0.4, 1.1, u), d);
  }

  // ------------------------------------------------------------- what happens once
  // name: crash, land, scrape, glass, part, fire, boom, splash (ui/walkCarFx.js), door, doorShut (c: the vehicle), step, feet, fall, swim, shell
  play(name, x, y, z, strong = 1, more = {}) {
    if (this.gone) return;
    const at = { x, y, z }, hit = this.vol('collision', -3);
    switch (name) {
      case 'crash': this.shot(HITS, more.bike ? pick(5, 9) : strong > 0.55 ? pick(20, 23) : pick(24, 28), hit + 3 + db(0.15 + strong * 0.85), at, { pitch: strong > 0.8 ? 0.94 : 1 }); break;
      case 'land': this.shot(GEN, 0x1F, lerp(-16, -3, strong), at, { pitch: more.bike ? 1.25 : 1 }); break;
      case 'scrape': this.scraped(at, strong); break;
      case 'burst': this.shot(BULLETS, 0, this.vol('blowout', -3), at); break;
      case 'glass': this.shot(HITS, 0x44, this.vol('windscreen', -6) + 3, at); break;
      case 'part': this.shot(HITS, 0x41, hit - 8 + db(0.2 + strong * 0.8), at, { pitch: 1.1 }); break;
      case 'thunder': { const v = db(strong * 0.75 + 0.25) + 3, p = pick(0, 2) * 0.15 + 0.85; for (const k of [0.356, 0.4]) { this.shot(BOOMS, 4, v - 4, null, { pitch: p * k }); this.shot(BOOMS, 1, v, null, { pitch: p * k }); } break; }
      case 'fire': this.shot(BOOMS, 4, -8, at, { pitch: 1.5 }); break;
      case 'boom': { const v = this.vol('boom', 20) - 14; this.shot(BOOMS, 4, v - 3, at, { roll: 2 }); this.shot(BOOMS, 3, v, at, { roll: 4 }); this.shot(BOOMS, 2, v, at, { roll: 7.5 }); this.shot(BOOMS, 1, v - 8, at, { roll: 12 }); break; }
      case 'splash': this.shot(HITS, 0x43, lerp(-9, 3, strong), at, { roll: 2.5 }); break;
      case 'door': case 'doorShut': { const s = this.info.vehicles[more.model] || COMMON.car, set = DOORS[s[6]]; if (set) this.shot(GEN, set[name === 'door' ? 0 : 1], this.vol(name === 'door' ? 'doorOpen' : 'doorClose', -6), at); break; }
      case 'step': this.steps(at, more.surf, more.volume || 0, more.pitch || 1); break;
      case 'feet': this.shot(0, strong > 0.5 ? 0 : 6, this.vol('land', -4), at); break;
      case 'swim': this.shot(SWIM, pick(0, 4), -10 + strong * 6, at); break;
    }
  }
  scraped(at, strong) { this.shot(HITS, 2, -8 + db(0.2 + 0.8 * strong), at, { pitch: 0.7 + strong * 0.3 }); }
  steps(at, surf, volume, pitch) {
    const bank = FEET[surf] ?? 0;
    this.shot(bank, bank ? pick(0, surf === 'sand' ? 3 : 4) : pick(1, 5), this.vol('step', -9) + rnd(-3, 3) + volume, at, { pitch, spread: 0.06 });
  }

  dispose() {
    this.gone = true;
    for (const n of this.once) try { n.stop(); } catch { /* it had ended */ }
    for (const l of this.loops.values()) try { l.node.stop(); } catch { /* it had ended */ }
    this.loops.clear(); this.once.clear(); this.files.clear();
    this.ctx?.close().catch(() => { });
    this.ctx = null;
  }
}
