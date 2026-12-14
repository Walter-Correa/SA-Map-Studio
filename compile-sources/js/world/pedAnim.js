// SPDX-License-Identifier: MPL-2.0
// People as in the game: the skin hangs on its own skeleton (the frames, the bone list and the weights of the DFF) and the graphics card bends it,
// while the bones follow the game's animations (anim/ped.ifp and the libraries inside anim/anim.img). A person with no chosen animation breathes
// in IDLE_stance. Only the nearest people in sight move, up to a limit; the others keep their last pose and cost nothing.
// The chosen animation follows ApplyActorAnimation: delta is how fast it blends in (1/delta seconds, as the game blends it), loop, lock X / Y
// (with 0 the person goes back to where it was when the animation ends; with 1 it stays where the animation took it), freeze at the end
// and time (ms; when it runs out the person stops in that frame with freeze, or goes back to standing).
import * as THREE from 'three';
import { parseIfp } from './objectAnim.js';
import { parseImgHeader, parseImgDirectory } from '../formats/img.js';
import { weaponModel } from './spWeapons.js';

// on: the View menu option; cap: people moving at the same time; far: beyond this distance (m) they stand still
export const pedAnims = { on: true, cap: 40, far: 160 };

// ---------------------------------------------------------------- animation files
let fs = null, pedFile = null, pedMap = null, imgDir = null;
const libs = new Map();                                   // library (lower case) -> Promise<Map(animation -> PedClip)>

const toClips = (map) => { const out = new Map(); for (const [name, parts] of map) if (parts.length) out.set(name, new PedClip(parts)); return out; };

// How each model of the game stands (data/peds.ide gives its group of animations, data/animgrp.dat the animations of the group, the 4th one
// is the standing one): a ped of the game (an actor) stands so with nothing or with a weapon held in one hand (a weapon held in both hands or
// on the shoulder takes the pose of the player for it, see idleAction)
const modelIdle = new Map();                              // model id -> { lib, name }
async function readModelIdles() {
  const text = (b) => new TextDecoder('latin1').decode(b);
  const [ide, grp] = await Promise.all([fs.read('data/peds.ide'), fs.read('data/animgrp.dat')]).then(r => r.map(text));
  const groups = new Map();
  const lines = grp.split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].split(',').map(s => s.trim());
    if (head.length < 3) continue;
    const anims = [];
    while (++i < lines.length && lines[i].toLowerCase() !== 'end') anims.push(lines[i].split(/\s/)[0]);
    if (anims[3]) groups.set(head[0].toLowerCase(), { lib: head[1].toLowerCase(), name: anims[3] });
  }
  for (const l of ide.split(/\r?\n/)) {
    const f = l.replace(/#.*/, '').split(',').map(s => s.trim());
    const g = f.length > 5 && /^\d+$/.test(f[0]) ? groups.get(f[5].toLowerCase()) : null;
    if (g) modelIdle.set(+f[0], g);
  }
}

// Starts reading ped.ifp (standing, walking, running and sitting: every person uses it); resolves when it is there
export function loadPedAnims(gd) {
  if (!fs) fs = gd?.fs || null;
  if (!pedFile) {
    const idles = fs ? readModelIdles().catch(() => {}) : null;
    pedFile = (fs ? fs.read('anim/ped.ifp') : Promise.resolve(null)).then(b => toClips(parseIfp(b))).catch(() => new Map())
      .then(m => Promise.resolve(idles).then(() => m));
    pedFile.then(m => { pedMap = m; });
    libs.set('ped', pedFile);
  }
  return pedFile;
}
export const pedAnimsReady = () => !!pedMap;

function library(lib) {
  if (!libs.has(lib)) {
    if (!imgDir) {
      imgDir = fs.read('anim/anim.img', 0, 8)
        .then(h => { const n = parseImgHeader(h); return fs.read('anim/anim.img', 0, 8 + n * 32).then(d => new Map(parseImgDirectory(d, n).map(e => [e.name.toLowerCase(), e]))); })
        .catch(() => new Map());
    }
    libs.set(lib, imgDir.then(dir => { const e = dir.get(lib + '.ifp'); return e ? fs.read('anim/anim.img', e.offset, e.size) : null; })
      .then(b => toClips(parseIfp(b))).catch(() => new Map()));
  }
  return libs.get(lib);
}
async function clipOf(lib, name) {
  if (!fs) return null;
  return (await library(String(lib || 'ped').toLowerCase())).get(String(name || '').toLowerCase()) || null;
}

// One animation: its parts (bone, keys { t, q, p }) and how far its root walks in one go
class PedClip {
  constructor(parts) {
    this.parts = parts;
    this.duration = 0;
    for (const p of parts) this.duration = Math.max(this.duration, p.keys[p.keys.length - 1].t);
    this.root = parts.find(p => p.bone === 0) || parts.find(p => p.name.trim() === 'normal') || null;
    const a = this.root?.keys[0]?.p, b = this.root?.keys[this.root.keys.length - 1]?.p;
    this.first = a ? new THREE.Vector2(a.x, a.y) : null;
    this.shift = a && b ? new THREE.Vector2(b.x - a.x, b.y - a.y) : new THREE.Vector2();
    this.speed = this.duration > 0 ? this.shift.length() / this.duration : 0;       // metres per second of a walking cycle
    this.maps = new WeakMap();                                                     // skeleton of a model -> [[frame, keys, root?]]
  }
  tracks(spec) {
    let t = this.maps.get(spec);
    if (!t) {
      t = [];
      const used = new Set();
      for (const part of this.parts) {
        if (spec.still?.has(part.bone)) continue;
        let i = part.bone >= 0 ? spec.frameOfBone.get(part.bone) : undefined;
        if (i === undefined) i = spec.frameByName.get(part.name.trim());
        if (i === undefined || used.has(i)) continue;
        used.add(i);
        t.push([i, part.keys, part === this.root]);
      }
      this.maps.set(spec, t);
    }
    return t;
  }
  // The bones this animation leaves out, taken from the standing one of the person (a part animation, as IDLE_chat with only the arms and
  // the head, plays over the standing one as in the game; the frames of the file lie the person down)
  under(spec, stance) {
    if (!stance || stance === this) return [];
    let byBase = this.below?.get(spec);
    if (!byBase) (this.below ||= new WeakMap()).set(spec, byBase = new Map());
    let u = byBase.get(stance);
    if (!u) {
      const used = new Set(this.tracks(spec).map(([i]) => i));
      byBase.set(stance, u = stance.tracks(spec).filter(([i]) => !used.has(i)));
    }
    return u;
  }
}

// ---------------------------------------------------------------- the skeleton of a model
const specs = new WeakMap();                              // model (the loaded group) -> its skeleton, or null

function frameLocal(f) {
  return new THREE.Matrix4().set(
    f.rot[0], f.rot[3], f.rot[6], f.pos[0],
    f.rot[1], f.rot[4], f.rot[7], f.pos[1],
    f.rot[2], f.rot[5], f.rot[8], f.pos[2],
    0, 0, 0, 1);
}

// The geometry of the file with the bones and weights of each vertex (it shares the rest with the model)
function skinnedGeometry(src, skin) {
  const g = new THREE.BufferGeometry();
  for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]);
  if (src.index) g.setIndex(src.index);
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  const n = src.attributes.position.count, idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const wi = skin.weights[i * 4 + k], bi = skin.indices[i * 4 + k];
      if (wi > 0 && bi < skin.numBones) { idx[i * 4 + k] = bi; w[i * 4 + k] = wi; sum += wi; }
    }
    if (sum <= 0) w[i * 4] = 1;
    else if (Math.abs(sum - 1) > 1e-3) for (let k = 0; k < 4; k++) w[i * 4 + k] /= sum;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  return g;
}

function specOf(t) {
  if (specs.has(t)) return specs.get(t);
  let s = null;
  const frames = t.userData.frames;
  if (frames?.length) {
    const rest = frames.map(f => { const p = new THREE.Vector3(), q = new THREE.Quaternion(); frameLocal(f).decompose(p, q, new THREE.Vector3()); return { p, q }; });
    const frameOfBone = new Map(), frameByName = new Map();
    frames.forEach((f, i) => {
      if (f.boneId !== undefined && !frameOfBone.has(f.boneId)) frameOfBone.set(f.boneId, i);
      const n = (f.name || '').trim().toLowerCase();
      if (n && !frameByName.has(n)) frameByName.set(n, i);
    });
    const rootHanim = frames.find(f => f.hanim)?.hanim;
    const meshes = [];
    t.traverse(m => {
      if (!m.isMesh || !m.geometry) return;
      const skin = m.userData.skin, hanim = m.userData.hanim || rootHanim;
      if (!skin || !hanim) { meshes.push({ src: m, frame: frameByName.get((m.userData.frameName || '').trim()) }); return; }
      const inverses = [], boneFrames = [];
      for (let b = 0; b < skin.numBones; b++) {
        const inv = new THREE.Matrix4().fromArray(skin.inverse, b * 16);
        const e = inv.elements; e[3] = 0; e[7] = 0; e[11] = 0; e[15] = 1;
        inverses.push(inv);
        boneFrames.push(frameOfBone.get(hanim[b]) ?? -1);
      }
      meshes.push({ src: m, geo: skinnedGeometry(m.userData.rawGeometry || m.geometry, skin), inverses, boneFrames });
    });
    if (meshes.some(m => m.geo)) {
      const byName = frames.findIndex(f => /^\s*r hand$/i.test(f.name || ''));       // (a frame name of the file, not a text of the interface)
      s = { frames, rest, frameOfBone, frameByName, meshes, boxed: false,
        still: t.userData.stillBones ? new Set(t.userData.stillBones) : null,     // bones the animations leave in their rest pose (CJ: world/models.js)
        hand: frameOfBone.get(24) ?? (byName >= 0 ? byName : undefined),           // the weapon goes in the right hand (bone 24)
        back: frameOfBone.get(3) };                                                 // the parachute on the back (bone 3, the upper spine)
    }
  }
  specs.set(t, s);
  return s;
}

// ---------------------------------------------------------------- what a person does
// Weapons that are not in spWeapons.js (a NPC of open.mp can hold any of them)
const MORE_WEAPONS = { 10: 321, 11: 322, 12: 323, 13: 324, 14: 325, 15: 326, 36: 360, 39: 363, 40: 364, 44: 368, 45: 369 };
const TWO_HANDS = new Set([25, 27, 30, 31, 33, 34]);       // shotguns and rifles (not the sawn-off): across the body in both hands
const ROCKETS = new Set([35, 36]);                        // rocket launchers: on the shoulder
const CARRIED = new Set([9, 37, 38]);                     // chainsaw, flamethrower and minigun: carried in front in both hands
const ONE_HAND_GUNS = new Set([22, 23, 24, 26, 28, 29, 32]);
const PARACHUTE = 46;                                     // on the back, not in the hand
// Where the parachute sits on the upper spine, as in the game: 0.1 m up the spine, 0.15 m behind it, turned a quarter around Y (centred on
// the back, compared with the game)
const PACK_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const PACK_AT = new THREE.Vector3(0.1, -0.15, 0);

// How the game holds each weapon, as the player stands, walks and runs with it (seen in the game with CJ holding each one): in both hands
// across the body, on the shoulder, carried in front like the chainsaw; any other weapon (melee, pistols, submachine guns, the sawn-off,
// grenades, spray, extinguisher, camera...) hangs in the right hand and the person keeps its own way of standing. A ped of the game holds
// all of them in one hand; here everyone holds them as the player does.
const holdOf = (weapon) => (TWO_HANDS.has(weapon) ? 'armed' : ROCKETS.has(weapon) ? 'rocket' : CARRIED.has(weapon) ? 'csaw' : null);
const HOLD_IDLE = { armed: 'IDLE_armed', rocket: 'idle_rocket', csaw: 'IDLE_csaw' };

// How the person stands: with a weapon held in both hands or on the shoulder, in the pose of the player for it; else a player (a NPC of
// SA-MP / open.mp is a player in the game) as the player stands, and a ped of the game (an actor of SA-MP or of the Singleplayer) by its own
// model (data/peds.ide)
const idleAction = (weapon, player = true, model = -1) => {
  const hold = holdOf(weapon), own = !hold && !player && modelIdle.get(model);
  const name = hold ? HOLD_IDLE[hold] : own ? own.name : 'IDLE_stance';
  return { lib: own ? own.lib : 'ped', name, loop: 1, delta: 4 };
};

// The walking cycles of a player of SA-MP / open.mp (every skin walks like the player), with the weapon in hand (the game has no sprint
// with a weapon in both hands or on the shoulder: it runs)
export function moveAction(type, weapon = 0, rate = 1) {
  const hold = holdOf(weapon), gun = ONE_HAND_GUNS.has(weapon);
  const name = hold === 'armed' ? (type === 'walk' ? 'WALK_armed' : 'run_armed')
    : hold === 'rocket' ? (type === 'walk' ? 'walk_rocket' : 'run_rocket')
      : hold === 'csaw' ? (type === 'walk' ? 'walk_csaw' : 'run_csaw')
        : type === 'sprint' ? 'sprint_civi' : type === 'jog' ? (gun ? 'run_1armed' : 'run_player') : 'WALK_player';
  return { lib: 'ped', name, loop: 1, delta: 8, rate, inPlace: true };
}
// The natural speed of a cycle (m/s), once ped.ifp is there
export const cycleSpeed = (name) => pedMap?.get(String(name).toLowerCase())?.speed || 0;

// What an actor of the project does: its animation (none with a weapon in Singleplayer) and its weapon; player: a NPC of SA-MP / open.mp
// (a player in the game), else a ped of the game (an actor of SA-MP, every person of the Singleplayer)
export function pedLook(o, project) {
  if (project?.mode === 'sp') { const weapon = o.weapon | 0; return { weapon, anim: weapon ? null : o.anim, player: false }; }
  const npc = o.npc && project?.server !== 'samp';
  return { weapon: npc ? (o.npc.weapon | 0) : 0, anim: o.anim, player: !!o.npc };
}
const animAction = (a) => ({
  lib: a.lib || 'ped', name: a.name, loop: (a.loop ?? 1) ? 1 : 0, freeze: a.freeze ? 1 : 0, lockx: a.lockx ? 1 : 0, locky: a.locky ? 1 : 0,
  time: +a.time || 0, delta: +a.delta || 4.1,
});
const keyOf = (a) => [a.lib, a.name, a.loop, a.freeze, a.lockx, a.locky, a.time, a.inPlace ? 1 : 0].join('|').toLowerCase();

// ---------------------------------------------------------------- one person on the map
const rigs = new Set();
let forced = 0;                                           // people moving because a preview asked (the option and the limit do not stop them)
const IDENTITY = new THREE.Matrix4();
const qTmp = new THREE.Quaternion();
const FAR_AWAY = 30;                                      // m: a person whose animation takes it farther than this starts again from its place

function keyAt(keys, t) {
  let lo = 0, hi = keys.length - 1;
  if (t <= keys[0].t) return 0;
  if (t >= keys[hi].t) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (keys[m].t <= t) lo = m; else hi = m; }
  return lo;
}
// The turn (and the place, when the keys have one) of a bone at time t
function sampleKeys(keys, t, q, p) {
  const k = keyAt(keys, t), a = keys[k], b = keys[Math.min(k + 1, keys.length - 1)];
  const span = b.t - a.t, f = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
  q.slerpQuaternions(a.q, b.q, f);
  if (a.p) p.copy(a.p).lerp(b.p || a.p, f);
}

// The boxes of a skeleton in the poses of an animation (clip -> skeleton -> a box per mesh)
const reach = new WeakMap();
const REACH_SAMPLES = 6;

class PedRig {
  constructor(spec, template, models) {
    this.spec = spec;
    this.models = models;
    const root = this.root = new THREE.Group();
    root.name = template.name;
    root.userData = { ...template.userData, pedRig: this };
    const n = spec.frames.length;
    this.bones = spec.frames.map((f, i) => { const b = new THREE.Bone(); b.name = f.name || ''; b.position.copy(spec.rest[i].p); b.quaternion.copy(spec.rest[i].q); return b; });
    spec.frames.forEach((f, i) => { const p = f.parent; (p >= 0 && p !== i && p < n ? this.bones[p] : root).add(this.bones[i]); });
    this.Q = spec.rest.map(r => r.q.clone()); this.P = spec.rest.map(r => r.p.clone());
    this.fromQ = spec.rest.map(r => r.q.clone()); this.fromP = spec.rest.map(r => r.p.clone());
    this.meshes = []; this.skeletons = [];
    this.ver = 0;
    for (const m of spec.meshes) {
      if (!m.geo) {                                       // a part with no skin rides on its frame
        if (m.frame === undefined) continue;
        const c = new THREE.Mesh(m.src.geometry, m.src.material);
        c.renderOrder = m.src.renderOrder;
        this.bones[m.frame].add(c);
        continue;
      }
      const bones = m.boneFrames.map(fi => { if (fi >= 0) return this.bones[fi]; const b = new THREE.Bone(); root.add(b); return b; });
      const sk = new THREE.Skeleton(bones, m.inverses);
      this.keepStill(sk);
      const sm = new THREE.SkinnedMesh(m.geo, m.src.material);
      sm.name = m.src.name;
      sm.renderOrder = m.src.renderOrder;
      sm.userData.frameName = m.src.userData.frameName;
      sm.bind(sk, IDENTITY);
      if (m.geo.boundingBox) { sm.boundingBox = m.geo.boundingBox; sm.boundingSphere = m.geo.boundingSphere; }
      root.add(sm);
      this.meshes.push(sm); this.skeletons.push(sk);
    }
    this.cur = null; this.want = null; this.home = null;
    this.base = new THREE.Vector2();
    this.clock = 0; this.real = 0; this.blendW = 1; this.held = false; this.breath = 0;
    this.weaponId = 0; this.weapon = null;
    this.forced = 0; this.gone = 0; this.dist = 0; this.dead = false;
    this.player = true; this.model = -1; this.floor = null;
    this.start({ ...idleAction(0), clip: pedMap.get('idle_stance') });
  }

  // How this person stands (its weapon, its model) and the clip of it under the part animations (as IDLE_chat)
  idle() { return idleAction(this.weaponId, this.player, this.model); }
  setFloor() {
    const a = this.idle(), lib = a.lib.toLowerCase(), key = keyOf(a);
    this.floorKey = key;
    if (lib === 'ped') this.floor = pedMap.get(a.name.toLowerCase()) || null;
    else clipOf(lib, a.name).then(c => { if (this.floorKey === key) { this.floor = c; this.ver++; } });
  }

  // The bones go to the graphics card only when the pose or the place changed (a person standing still costs nothing)
  keepStill(sk) {
    const rig = this, update = sk.update.bind(sk), last = new THREE.Matrix4();
    let ver = -1;
    sk.update = function () {
      const w = rig.root.matrixWorld;
      if (ver === rig.ver && last.equals(w)) return;
      ver = rig.ver; last.copy(w);
      update();
    };
  }

  // A new animation (the clip may still be coming: until then the person keeps what it does)
  setAction(a, blend = true) {
    const key = keyOf(a);
    if (key === this.want) { if (this.cur && a.rate !== undefined) this.cur.rate = a.rate; return; }
    this.want = key;
    const go = (clip) => {
      if (this.dead || this.want !== key) return;
      if (!clip) { a = this.idle(); clip = this.floor || pedMap.get('idle_stance'); }
      if (!blend) this.cur = null;
      this.start({ ...a, clip });
    };
    const lib = String(a.lib || 'ped').toLowerCase();
    if (lib === 'ped' && pedMap) go(pedMap.get(String(a.name).toLowerCase()) || null);
    else clipOf(lib, a.name).then(go);
  }
  setHome(a) { this.home = a; this.homeKey = keyOf(a); this.setAction(a); }

  // The boxes of this person (the selection box, the click and what is drawn) cover the poses of its own animation, sampled once per skeleton: a
  // person lying on the beach is boxed and clicked lying, feet and head included, not standing
  fit(clip) {
    if (!clip?.parts?.length) return;
    let bySpec = reach.get(clip);
    if (!bySpec) reach.set(clip, bySpec = new WeakMap());
    let boxes = bySpec.get(this.spec);
    if (!boxes) {
      const B = this.bones, keepQ = B.map(b => b.quaternion.clone()), keepP = B.map(b => b.position.clone());
      const { rest } = this.spec, stance = this.floor || pedMap?.get('idle_stance'), v = new THREE.Vector3();
      boxes = this.meshes.map(() => new THREE.Box3());
      for (let s = 0; s <= REACH_SAMPLES; s++) {
        B.forEach((b, i) => { b.quaternion.copy(rest[i].q); b.position.copy(rest[i].p); });
        if (stance) for (const [i, keys] of clip.under(this.spec, stance)) sampleKeys(keys, 0, B[i].quaternion, B[i].position);
        for (const [i, keys] of clip.tracks(this.spec)) sampleKeys(keys, clip.duration * s / REACH_SAMPLES, B[i].quaternion, B[i].position);
        this.root.updateMatrixWorld(true);
        this.meshes.forEach((sm, k) => { for (let j = 0, n = sm.geometry.attributes.position.count; j < n; j++) boxes[k].expandByPoint(sm.getVertexPosition(j, v)); });
      }
      B.forEach((b, i) => { b.quaternion.copy(keepQ[i]); b.position.copy(keepP[i]); });
      this.root.updateMatrixWorld(true);
      bySpec.set(this.spec, boxes);
    }
    this.meshes.forEach((sm, k) => {
      if (boxes[k].isEmpty()) return;
      sm.boundingBox.copy(boxes[k]);
      boxes[k].getBoundingSphere(sm.boundingSphere);
      sm.boundingSphere.radius = Math.max(sm.boundingSphere.radius * 1.3, 1.2);
    });
  }
  backHome() { if (this.home) this.setAction(this.home); }

  start(a) {
    const first = !this.cur;
    if (!first) for (let i = 0; i < this.Q.length; i++) { this.fromQ[i].copy(this.Q[i]); this.fromP[i].copy(this.P[i]); }
    this.cur = {
      clip: a.clip, loop: !!a.loop, freeze: !!a.freeze, lockx: !!a.lockx, locky: !!a.locky, time: Math.max(0, +a.time || 0) / 1000,
      rate: a.rate ?? 1, inPlace: !!a.inPlace, blend: a.delta > 0 ? a.delta : 4,
    };
    this.clock = 0; this.real = 0; this.held = false;
    this.blendW = first ? 1 : 0;
    if (this.homeKey && keyOf(a) === this.homeKey) this.fit(a.clip);
    this.update(0);
  }

  // Plays the action of the rig again from its start (a click on the actor shows an animation that plays once)
  restart() {
    if (!this.home || this.home.loop || this.forced) return;
    this.base.set(0, 0);
    this.want = null; this.cur = null;
    this.start({ ...this.idle(), clip: this.floor || pedMap.get('idle_stance') });
    this.setAction(this.home);
  }

  update(dt) {
    const c = this.cur;
    if (!c?.clip) return;
    const d = c.clip.duration;
    if (!this.held) { this.clock += dt * c.rate; this.real += dt; }
    if (c.time > 0 && this.real >= c.time && !this.held) {
      if (c.freeze) this.held = true;
      else { this.ended(c, false); return; }
    }
    let t = this.clock, cycles = 0;
    if (c.loop && d > 0) {
      cycles = Math.floor(t / d); t -= cycles * d;
      const far = Math.max(1, Math.floor(FAR_AWAY / Math.max(0.01, c.clip.shift.length())));
      cycles %= far;
    } else if (t >= d) {
      t = d;
      if (!c.freeze && !this.held) { this.ended(c, true); return; }
    }
    const { rest } = this.spec, Q = this.Q, P = this.P;
    for (let i = 0; i < Q.length; i++) { Q[i].copy(rest[i].q); P[i].copy(rest[i].p); }
    let root = -1;
    const sample = (i, keys, t) => sampleKeys(keys, t, Q[i], P[i]);
    const stance = this.floor || pedMap?.get('idle_stance');
    this.breath += dt;
    if (stance && stance.duration > 0) {
      const st = this.breath % stance.duration;
      for (const [i, keys, isRoot] of c.clip.under(this.spec, stance)) { sample(i, keys, st); if (isRoot) root = i; }
    }
    for (const [i, keys, isRoot] of c.clip.tracks(this.spec)) { sample(i, keys, t); if (isRoot) root = i; }
    if (root >= 0) {
      const p = P[root];
      if (c.inPlace && c.clip.first) { p.x = c.clip.first.x; p.y = c.clip.first.y; }
      else if (cycles) { if (c.lockx) p.x += cycles * c.clip.shift.x; if (c.locky) p.y += cycles * c.clip.shift.y; }
      p.x += this.base.x; p.y += this.base.y;
      const away = Math.hypot(p.x, p.y) > 0.6;           // (the person left the sphere drawn around its place)
      for (const m of this.meshes) m.frustumCulled = !away;
    }
    if (this.blendW < 1) {
      this.blendW = Math.min(1, this.blendW + dt * c.blend);
      const w = this.blendW;
      for (let i = 0; i < Q.length; i++) { Q[i].copy(qTmp.copy(this.fromQ[i]).slerp(Q[i], w)); P[i].lerpVectors(this.fromP[i], P[i], w); }
    }
    const B = this.bones;
    for (let i = 0; i < Q.length; i++) { B[i].quaternion.copy(Q[i]); B[i].position.copy(P[i]); }
    this.ver++;
  }

  // The animation ended: with lock X / Y the person stays where the animation took it; then it goes back to standing
  ended(c, whole) {
    if (whole) {
      if (c.lockx) this.base.x += c.clip.shift.x;
      if (c.locky) this.base.y += c.clip.shift.y;
      if (this.base.length() > FAR_AWAY) this.base.set(0, 0);
    }
    this.setAction(this.idle());
    if (this.cur === c) { this.held = true; }             // (the idle clip is not there: stays in this frame)
  }

  setWeapon(id) {
    id = id | 0;
    if (this.weaponId === id) return;
    this.weaponId = id;
    if (this.weapon) { this.weapon.parent?.remove(this.weapon); this.weapon = null; }
    const back = id === PARACHUTE, bone = back ? this.spec.back : this.spec.hand;
    const model = weaponModel(id) || MORE_WEAPONS[id] || 0, models = this.models;
    if (!model || bone === undefined) return;
    const put = () => {
      if (this.dead || this.weaponId !== id || this.weapon) return;
      const w = models.instantiate(model, true);
      if (!w) return;
      const { uid, kind } = this.root.userData;
      w.traverse(o => { if (uid !== undefined) { o.userData.uid = uid; o.userData.kind = kind; } });
      if (back) { w.quaternion.copy(PACK_TURN); w.position.copy(PACK_AT); }
      this.bones[bone].add(w);
      this.weapon = w;
    };
    if (models.ready.has(model)) put(); else models.getModel(model).then(put);
  }

  dispose() {
    this.dead = true;
    for (const sk of this.skeletons) sk.dispose();
    rigs.delete(this);
    if (this.forced) { forced -= this.forced; this.forced = 0; }
  }
}

// The box of a model standing (the first frame of IDLE_stance): the selection box, the ground and the culling use it
function measure(spec, rig) {
  rig.root.updateMatrixWorld(true);
  for (let k = 0; k < rig.meshes.length; k++) {
    const sm = rig.meshes[k], geo = sm.geometry;
    sm.boundingBox = null;
    sm.computeBoundingBox();
    const box = sm.boundingBox.clone(), sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius = Math.max(sphere.radius * 1.3, 1.2);
    geo.boundingBox = box; geo.boundingSphere = sphere;
    sm.boundingBox = box; sm.boundingSphere = sphere;
  }
  spec.boxed = true;
}

// The person of a model (the model must be loaded and ped.ifp read), or null: then the model is drawn as it is in the file
export function makePed(models, id, look = {}) {
  const t = models.ready.get(id);
  if (!t || !pedMap?.get('idle_stance')) return null;
  const spec = specOf(t);
  if (!spec) return null;
  t.userData.lastUsed = performance.now();
  const rig = new PedRig(spec, t, models);
  if (!spec.boxed) measure(spec, rig);
  const box = new THREE.Box3().setFromObject(rig.root);
  rig.root.userData.box = box;
  rig.root.userData.radius = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
  for (const sm of rig.meshes) { sm.boundingBox = sm.boundingBox.clone(); sm.boundingSphere = sm.boundingSphere.clone(); }   // its own (fit)
  rig.player = look.player ?? true;
  rig.model = id;
  rig.setWeapon(look.weapon);
  rig.setFloor();
  rig.setHome(look.anim ? animAction(look.anim) : rig.idle());
  rigs.add(rig);
  return rig.root;
}

export const rigOf = (node) => {
  if (!node) return null;
  if (node.userData?.pedRig) return node.userData.pedRig;
  for (const c of node.children || []) if (c.userData?.pedRig) return c.userData.pedRig;
  return null;
};

// A part drawn nearer than its place (the sneakers of CJ over the end of the jeans) gets the red pulled as much more, else the part hides it
const pulled = new WeakMap();                             // material of the red -> Map(offset -> its copy)
function overOffset(mesh, material) {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!m?.polygonOffset || !material.polygonOffset) return material;
  const f = m.polygonOffsetFactor + material.polygonOffsetFactor, u = m.polygonOffsetUnits + material.polygonOffsetUnits, key = f + ':' + u;
  let byOffset = pulled.get(material);
  if (!byOffset) pulled.set(material, byOffset = new Map());
  if (!byOffset.has(key)) byOffset.set(key, Object.assign(material.clone(), { polygonOffsetFactor: f, polygonOffsetUnits: u }));
  return byOffset.get(key);
}

// The red of the selection over a person: bent by the same skeleton
export function overlayMesh(mesh, material) {
  material = overOffset(mesh, material);
  if (!mesh.isSkinnedMesh) return new THREE.Mesh(mesh.geometry, material);
  const ov = new THREE.SkinnedMesh(mesh.geometry, material);
  ov.bind(mesh.skeleton, mesh.bindMatrix);
  ov.boundingBox = mesh.boundingBox; ov.boundingSphere = mesh.boundingSphere;
  ov.frustumCulled = mesh.frustumCulled;
  return ov;
}

// ---------------------------------------------------------------- previews
// A preview (the path of a NPC, the animation picker) moves the person even with the option off
function force(rig, on) {
  if (!rig || !!rig.forced === on) return;
  rig.forced = on ? 1 : 0;
  forced += on ? 1 : -1;
}
export const pedPreviewing = () => forced > 0;

// node: an actor of the map. type: walk, jog, sprint, sit, sitp (passenger), idle (its own animation) or null (the end of the preview)
export function pedMove(node, type, rate = 1) {
  const rig = rigOf(node);
  if (!rig) return;
  if (!type) { force(rig, false); rig.backHome(); return; }
  force(rig, true);
  if (type === 'idle') rig.backHome();
  else if (type === 'sit' || type === 'sitp') rig.setAction({ lib: 'ped', name: type === 'sit' ? 'CAR_sit' : 'CAR_sitp', loop: 1, delta: 8 });
  else rig.setAction(moveAction(type, rig.weaponId, rate));
}

// The animation picker: the animation under the mouse plays on the selected actor (null: it goes back to its own)
let shown = null;
export function pedTryAnim(node, anim) {
  const rig = rigOf(node);
  if (shown && shown !== rig) { force(shown, false); shown.backHome(); shown = null; }
  if (!rig) return;
  if (!anim) { force(rig, false); rig.backHome(); shown = null; return; }
  force(rig, true);
  shown = rig;
  rig.setAction({ ...animAction({ ...anim, delta: 8 }) });
}

export function restartPed(node) { rigOf(node)?.restart(); }

// ---------------------------------------------------------------- every frame
const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), cam = new THREE.Vector3(), at = new THREE.Vector3(), sph = new THREE.Sphere();
const list = [];

// 0: out of the scene, 1: hidden, 2: shown
function placeOf(o) {
  let shownNow = true;
  for (; o; o = o.parent) {
    if (o.isScene) return shownNow ? 2 : 1;
    if (!o.visible) shownNow = false;
  }
  return 0;
}

export function tickPedAnims(dt, camera) {
  if (!rigs.size) return;
  pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pm);
  cam.setFromMatrixPosition(camera.matrixWorld);
  list.length = 0;
  for (const r of rigs) {
    const place = placeOf(r.root);
    if (!place) { if (++r.gone > 60) r.dispose(); continue; }
    r.gone = 0;
    if (place === 1 || (!pedAnims.on && !r.forced)) continue;       // (with the option off the clock of the people stands still)
    at.setFromMatrixPosition(r.root.matrixWorld);
    const d = at.distanceTo(cam);
    if (d > pedAnims.far && !r.forced) continue;
    sph.center.copy(at); sph.radius = 2.5;
    if (!frustum.intersectsSphere(sph) && !r.meshes.some(m => !m.frustumCulled)) continue;
    r.dist = r.forced ? -1 : d;
    list.push(r);
  }
  if (list.length > pedAnims.cap) { list.sort((a, b) => a.dist - b.dist); list.length = pedAnims.cap; }
  for (const r of list) r.update(dt);
}
