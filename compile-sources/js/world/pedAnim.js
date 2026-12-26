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
let fs = null, pedFile = null, pedFails = 0, pedMap = null, imgDir = null;
const readLibs = new Map();                               // the ones already read: library -> Map(animation -> PedClip)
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
    const read = () => (fs ? fs.read('anim/ped.ifp') : Promise.resolve(null)).then(b => toClips(parseIfp(b)));
    // (a reading that fails is done again at once: everybody on the map is waiting for this one)
    pedFile = read().catch(() => new Promise(done => setTimeout(done, 500)).then(read))
      .catch(() => { if (++pedFails < 3) { pedFile = null; libs.delete('ped'); } return new Map(); })          // (tried again with the next person)
      .then(m => Promise.resolve(idles).then(() => m));
    pedFile.then(m => { pedMap = m; });
    libs.set('ped', pedFile);
  }
  return pedFile;
}
export const pedAnimsReady = () => !!pedMap?.size;

const KEPT_LIBS = 10;                                     // libraries in memory besides ped.ifp (all of them would be about 100 MB)
function library(lib) {
  const had = libs.get(lib);
  if (had && lib !== 'ped') { libs.delete(lib); libs.set(lib, had); }        // (the last ones used go last)
  if (!had) {
    if (!imgDir) {
      imgDir = fs.read('anim/anim.img', 0, 8)
        .then(h => { const n = parseImgHeader(h); return fs.read('anim/anim.img', 0, 8 + n * 32).then(d => new Map(parseImgDirectory(d, n).map(e => [e.name.toLowerCase(), e]))); })
        .catch(() => { imgDir = null; return new Map(); });
    }
    libs.set(lib, imgDir.then(dir => { const e = dir.get(lib + '.ifp'); return e ? fs.read('anim/anim.img', e.offset, e.size) : null; })
      .then(b => { const clips = toClips(parseIfp(b)); if (libs.has(lib)) readLibs.set(lib, clips); return clips; }).catch(() => { libs.delete(lib); return new Map(); }));       // (tried again the next time)
    for (const k of libs.keys()) { if (libs.size <= KEPT_LIBS + 1) break; if (k !== 'ped' && k !== lib) { libs.delete(k); readLibs.delete(k); } }
  }
  return libs.get(lib);
}
async function clipOf(lib, name) {
  if (!fs) return null;
  return (await library(String(lib || 'ped').toLowerCase())).get(String(name || '').toLowerCase()) || null;
}

// An animation of a library: { duration (s), from, to: where its root is at the start and at the end ({ x, y, z }, null when it stays) }, or null
export async function pedClip(lib, name) {
  const c = await clipOf(lib, name).catch(() => null);
  if (!c) return null;
  const k = c.root?.keys || [];
  return { duration: c.duration, from: k[0]?.p || null, to: k[k.length - 1]?.p || null };
}
// Where the root of an animation is at t (s), in `out` ({ x, y, z }), or null while its library is being read
const rooted = new Map();
export function pedRootAt(lib, name, t, out = {}) {
  const key = `${lib}|${name}`.toLowerCase(), c = rooted.get(key);
  if (c === undefined) { rooted.set(key, null); clipOf(lib, name).then((got) => rooted.set(key, got || false)).catch(() => rooted.delete(key)); return null; }
  if (!c?.root?.keys?.[0]?.p) return null;
  sampleKeys(c.root.keys, t, qMix, pMix);
  out.x = pMix.x; out.y = pMix.y; out.z = pMix.z;
  return out;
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
        head: frameOfBone.get(5), neck: frameOfBone.get(4), arms: [21, 31].map(b => [0, 1, 2, 3].map(n => frameOfBone.get(b + n))),   // [clavicle, upper arm, forearm, hand] of each side
        hand: frameOfBone.get(24) ?? (byName >= 0 ? byName : undefined),           // the weapon goes in the right hand (bone 24)
        left: frameOfBone.get(34),
        back: frameOfBone.get(3) };                                                 // the parachute on the back (bone 3, the upper spine)
    }
  }
  specs.set(t, s);
  return s;
}
// The model leaves memory: the geometry with the bones and weights made from it too
export function freePedSpec(t) {
  for (const m of specs.get(t)?.meshes || []) m.geo?.dispose();
  specs.delete(t);
}

// ---------------------------------------------------------------- what a person does
// Weapons that are not in spWeapons.js (a NPC of open.mp can hold any of them)
const MORE_WEAPONS = { 10: 321, 11: 322, 12: 323, 13: 324, 14: 325, 15: 326, 36: 360, 39: 363, 40: 364, 44: 368, 45: 369 };
const TWO_HANDS = new Set([25, 27, 30, 31, 33, 34]);       // shotguns and rifles (not the sawn-off): across the body in both hands
const ROCKETS = new Set([35, 36]);                        // rocket launchers: on the shoulder
const CARRIED = new Set([9, 37, 38]);                     // chainsaw, flamethrower and minigun: carried in front in both hands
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
  const hold = holdOf(weapon);
  const name = hold === 'armed' ? (type === 'walk' ? 'WALK_armed' : 'run_armed')
    : hold === 'rocket' ? (type === 'walk' ? 'walk_rocket' : 'run_rocket')
      : hold === 'csaw' ? (type === 'walk' ? 'walk_csaw' : 'run_csaw')
        : type === 'sprint' ? 'sprint_civi' : type === 'jog' ? 'run_player' : 'WALK_player';
  return { lib: 'ped', name, loop: 1, delta: 8, rate, inPlace: true };
}
// Whether he sprints with it in his hands (never with one held in both hands or on the shoulder, nor with a bat, a shovel or a cue)
export const canSprint = (weapon) => !holdOf(weapon | 0) && !(weapon >= 5 && weapon <= 7);
// The natural speed of a cycle (m/s), once ped.ifp is there
export const cycleSpeed = (name) => pedMap?.get(String(name).toLowerCase())?.speed || 0;

// What an actor of the project does: its animation (none with a weapon in Singleplayer) and its weapon; player: a NPC of SA-MP / open.mp
// (a player in the game), else a ped of the game (an actor of SA-MP, every person of the Singleplayer)
export function pedLook(o, project) {
  if (project?.mode === 'sp') { const weapon = o.weapon | 0; return { weapon, anim: weapon ? null : o.anim, player: false }; }
  return { weapon: o.npc ? (o.npc.weapon | 0) : 0, anim: o.anim, player: !!o.npc };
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
const GRIP = new THREE.Vector3(), PALM = new THREE.Vector3();
const qTmp = new THREE.Quaternion(), qMix = new THREE.Quaternion(), pMix = new THREE.Vector3(), qUp = new THREE.Quaternion(), qArm = new THREE.Quaternion(), vFrom = new THREE.Vector3(), vTo = new THREE.Vector3();
const ACROSS = new THREE.Vector3(1, 0, 0), UPWARD = new THREE.Vector3(0, 0, 1);
const ARM_TURN = [Math.PI / 4, Math.PI / 3], CHEST = [Math.PI / 4, Math.PI / 9];   // rad to the left and to the right that the arm alone reaches: from there on the chest turns too, up to the second ones
// The arm that points a weapon of one hand, as the game puts it (measured bone by bone, right and left): the turn of the clavicle over the neck and of the
// hand over the forearm; the upper arm goes no farther across the chest than ACROSS_MOST (the part of its way along the clavicle), and from there on the elbow bends
const axes = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)));
const CLAVICLE = [axes([-0.159, -0.038, -0.987], [-0.146, -0.987, 0.061], [-0.976, 0.154, 0.151]), axes([-0.159, -0.038, 0.987], [-0.146, -0.987, -0.061], [0.976, -0.154, 0.151])];
const WRIST = [axes([0.991, 0.113, 0.07], [-0.019, -0.402, 0.916], [0.131, -0.909, -0.396]), axes([0.991, 0.113, -0.07], [-0.019, -0.402, -0.915], [-0.131, 0.909, -0.396])];
const ACROSS_MOST = -0.22, ACROSS_UP = 0.2, ELBOW_MOST = 2.6, HEAD_MOST = 1.9, KICK = 0.075, NONE = [0, 0];
const vAim = new THREE.Vector3(), vUp = new THREE.Vector3(), vY = new THREE.Vector3(), vZ = new THREE.Vector3(), vN = new THREE.Vector3(), qSet = new THREE.Quaternion(), mSet = new THREE.Matrix4();
// The frames of a person from the waist up
function upperOf(spec) {
  const out = new Set(), waist = spec.frameOfBone.get(2) ?? spec.back;
  spec.frames.forEach((f, i) => { if (i === waist || out.has(f.parent)) out.add(i); });
  return out;
}
const AT_ONCE = 100;                                      // how fast an animation comes in (parts of it in a s) for nothing of the last one to be seen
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
    if (key === this.want) { if (this.cur && a.rate !== undefined) this.cur.rate = a.rate; if (this.cur) this.cur.layers = a.layers || null; return; }
    this.want = key;
    const go = (clip) => {
      if (this.dead || this.want !== key) return;
      if (!clip) { a = this.idle(); clip = this.floor || pedMap.get('idle_stance'); }
      if (!blend) this.cur = null;
      this.start({ ...a, clip });
    };
    const lib = String(a.lib || 'ped').toLowerCase();
    if (lib === 'ped' && pedMap) go(pedMap.get(String(a.name).toLowerCase()) || null);
    else if (readLibs.has(lib)) go(readLibs.get(lib).get(String(a.name).toLowerCase()) || null);            // (in this same frame: who sits on a bike does it with the pose of it)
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
      rate: a.rate ?? 1, inPlace: !!a.inPlace, blend: a.delta > 0 ? a.delta : 4, layers: a.layers || null,
    };
    this.clock = 0; this.real = 0; this.held = false; this.playing = this.want;
    this.blendW = first || this.cur.blend >= AT_ONCE ? 1 : 0;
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
    if (c.layers) this.useLayers(c.layers, Q, P);
    if (this.mix) this.useMix(Q, P);
    if (root >= 0) {
      const p = P[root];
      if (c.inPlace && c.clip.first) { p.x = c.clip.first.x; p.y = c.clip.first.y; }
      else if (cycles) { if (c.lockx) p.x += cycles * c.clip.shift.x; if (c.locky) p.y += cycles * c.clip.shift.y; }
      p.x += this.base.x; p.y += this.base.y;
    }
    if (this.flinches) this.useFlinches(dt, Q, P);
    if (this.arms) this.useArms(Q, P);
    if (root >= 0) {
      const p = P[root], away = Math.hypot(p.x, p.y) > 0.6;           // (the person left the sphere drawn around its place)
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
    if (this.grips) this.useGrips();
  }

  // Poses over the action (pedMix), all of them at once as the game adds them up: what they leave free is of the action, and when they are more than the
  // whole together it goes that much the other way
  useMix(Q, P) {
    const on = this.mix.filter(m => m.clip && m.w > 0.004);
    if (!on.length) return;
    const sum = this.mixed ||= Q.map(() => 0);
    sum.fill(0);
    for (const m of on) for (const [i] of m.clip.tracks(this.spec)) sum[i] += m.w;
    const free = (i) => { if (sum[i] === null) return; const k = 1 - sum[i], q = Q[i]; sum[i] = null; this.kept[i].copy(q); q.set(q.x * k, q.y * k, q.z * k, q.w * k); P[i].multiplyScalar(k); };
    this.kept ||= Q.map(() => new THREE.Quaternion());
    for (const m of on) {
      for (const [i, keys] of m.clip.tracks(this.spec)) {
        if (sum[i] !== null) { this.keptP ||= P.map(p => p.clone()); this.keptP[i].copy(P[i]); }
        free(i);
        qMix.copy(this.kept[i]); pMix.copy(this.keptP[i]);
        sampleKeys(keys, m.clip.duration * (m.t ?? 1), qMix, pMix);
        const q = Q[i], w = qMix.dot(this.kept[i]) < 0 ? -m.w : m.w;
        q.set(q.x + qMix.x * w, q.y + qMix.y * w, q.z + qMix.z * w, q.w + qMix.w * w); P[i].addScaledVector(pMix, m.w);
      }
    }
    sum.forEach((s, i) => { if (s === null) Q[i].normalize(); });
  }

  // The hands on the handlebar of a bicycle, whatever the rest of him does (pedGrips): the arm goes there a part at each joint, as in the game
  useGrips() {
    const g = this.grips, B = this.bones, of = (id) => { const i = this.spec.frameOfBone.get(id); return i === undefined ? null : B[i]; };
    this.root.updateWorldMatrix(true, true);
    for (const [side, w, ids, first, second] of [[1, g.right, [22, 23, 24], 0.333, 0.667], [-1, g.left, [32, 33, 34], 0.4, 0.75]]) {
      const [upper, fore, hand] = ids.map(of);
      if (!hand || !upper || !fore || !(w > 0.01)) continue;
      GRIP.set(g.at[0] * side, g.at[1], g.at[2]).applyMatrix4(g.node.matrixWorld);
      const e = hand.matrixWorld.elements;                             // (the hand is a little behind what its palm holds)
      GRIP.set(GRIP.x - 0.075 * e[0] - 0.03 * e[4] - e[12], GRIP.y - 0.075 * e[1] - 0.03 * e[5] - e[13], GRIP.z - 0.075 * e[2] - 0.03 * e[6] - e[14]).multiplyScalar(w);
      if (GRIP.length() > 0.6) continue;                              // (not there yet: he is getting on)
      for (const [b, k] of [[upper, first], [fore, second - first], [hand, 1 - second]]) { b.parent.getWorldQuaternion(qMix).invert(); b.position.add(PALM.copy(GRIP).multiplyScalar(k).applyQuaternion(qMix)); }
    }
  }

  // Other animations of ped.ifp over the one of the body, in the place: [{ name, t (s, its own clock), w (0 to 1, all of them 1 at the most) }], read in
  // every frame: the steps to the sides, ahead and back of who aims, one into the other as the game does
  useLayers(list, Q, P) {
    let kept = 1;
    for (const l of list) { l.clip ||= pedMap?.get(l.name.toLowerCase()); if (l.clip && l.w > 0.004) kept -= l.w; }
    kept = Math.max(0, kept);
    for (const l of list) {
      if (!l.clip || !(l.w > 0.004)) continue;
      kept += l.w;
      const f = Math.min(1, l.w / kept), d = l.clip.duration, { first } = l.clip;
      for (const [i, keys, isRoot] of l.clip.tracks(this.spec)) {
        qMix.copy(Q[i]); pMix.copy(P[i]);
        sampleKeys(keys, d > 0 ? l.t % d : 0, qMix, pMix);
        if (isRoot && first) { pMix.x = first.x; pMix.y = first.y; }
        Q[i].slerp(qMix, f); P[i].lerp(pMix, f);
      }
    }
  }

  // How he feels a shot, over what he is doing (pedFlinch): each one comes in at once and goes away at its end, or when another one comes
  useFlinches(dt, Q, P) {
    this.felt = 0;
    for (const f of this.flinches) {
      f.t += dt;
      const last = f === this.flinches.at(-1), on = last && f.t < f.clip.duration;
      f.w = Math.max(0, Math.min(1, f.w + dt * (on ? 8 : last ? -4 : -8)));
      if (!(f.w > 0.004)) continue;
      this.felt = Math.max(this.felt, f.w);
      for (const [i, keys, isRoot] of f.clip.tracks(this.spec)) {
        qMix.copy(Q[i]); pMix.copy(P[i]);
        sampleKeys(keys, Math.min(f.t, f.clip.duration), qMix, pMix);
        if (isRoot) { pMix.x = P[i].x; pMix.y = P[i].y; }
        Q[i].slerp(qMix, f.w); P[i].lerp(pMix, f.w);
      }
    }
    this.flinches = this.flinches.filter(f => f.w > 0 || f.t < 0.1);
    if (!this.flinches.length) this.flinches = null;
  }

  // What the arms do over the action of the body (pedArms): a pose of an animation of a weapon, and where it points
  useArms(Q, P) {
    const a = this.arms, { spec } = this;
    if (a.clip && a.w > 0.004) {
      // (half of it and half of the shot he feels, when both are there)
      const share = a.w / (1 + (this.flinches ? this.felt : 0));
      const top = a.top ? spec.upper ||= upperOf(spec) : null;
      for (const [i, keys, isRoot] of a.clip.tracks(spec)) {
        if (top && !top.has(i)) continue;
        qMix.copy(Q[i]); pMix.copy(P[i]);
        sampleKeys(keys, Math.min(a.t, a.clip.duration), qMix, pMix);
        if (isRoot) { pMix.x += this.base.x; pMix.y += this.base.y; }                       // (the ones of the whole body: he bends, crouches and leans)
        Q[i].slerp(qMix, share); P[i].lerp(pMix, share);
      }
    }
    const turn = a.turn || 0, pitch = a.pitch || 0;
    if (!a.arm) { if (turn || pitch) this.turnBone(spec.back, Q, qArm.setFromAxisAngle(UPWARD, turn).multiply(qMix.setFromAxisAngle(ACROSS, pitch))); return; }
    // (held in one hand: the arm goes to where he aims, whatever way he walks; the chest and the head help it when that is far to a side)
    const k = a.k || NONE, most = Math.max(k[0], k[1]);
    if (!(most > 0.004)) return;
    const more = turn > ARM_TURN[0] ? Math.min(turn - ARM_TURN[0], CHEST[0]) : turn < -ARM_TURN[1] ? Math.max(turn + ARM_TURN[1], -CHEST[1]) : 0, { neck } = spec;
    if (more) for (const i of [spec.back, neck]) if (i !== undefined) Q[i].multiply(qArm.setFromAxisAngle(ACROSS, more / 2 * most));
    if (neck === undefined) return;
    this.wayOf(neck, Q, qUp);
    vAim.set(0, 1, 0).applyAxisAngle(ACROSS, pitch).applyAxisAngle(UPWARD, turn);
    if (spec.head !== undefined) this.lookAt(spec.head, Q, qUp, vAim, most);
    for (let s = 0; s < (a.twin ? 2 : 1); s++) if (k[s] > 0.004) this.pointArm(s, Q, qUp, vAim, k[s], a.bend || 0, a.kick || 0);
  }
  // One arm (0: the right one) at where dir points, in the axes of the model; neck: how the neck is turned; w: how much of it; bend: the least the elbow is bent
  // (rad); kick: how much the shot moves it
  pointArm(s, Q, neck, dir, w, bend, kick) {
    const [clav, arm, fore, hand] = this.spec.arms[s];
    if (clav === undefined || arm === undefined || fore === undefined || hand === undefined) return;
    // (in the axes of the clavicle)
    vN.copy(dir);
    if (kick) vN.applyAxisAngle(UPWARD, -KICK * kick);
    vN.applyQuaternion(qSet.copy(neck).multiply(CLAVICLE[s]).invert());
    vUp.copy(vN);
    const over = vUp.x < ACROSS_MOST;
    // (straight across the chest the elbow stays ahead of him)
    if (over) { const m = Math.min(1, (ACROSS_MOST - vUp.x) * 1.6), z = Math.max(-0.9, Math.min(0.9, vUp.z + (ACROSS_UP - vUp.z) * m)); vUp.set(ACROSS_MOST, -Math.sqrt(1 - ACROSS_MOST * ACROSS_MOST - z * z), z); }
    vZ.set(0, 0, 1).addScaledVector(vUp, -vUp.z).normalize();
    vY.crossVectors(vZ, vUp);
    let turn = -bend;
    if (over) turn = Math.max(-ELBOW_MOST, Math.min(turn, Math.atan2(vN.dot(vY), vN.dot(vUp))));
    else { vUp.multiplyScalar(Math.cos(bend / 2)).addScaledVector(vY, Math.sin(bend / 2)); vY.crossVectors(vZ, vUp); }
    if (s === 0 && kick) turn -= KICK * 0.4 * kick;
    Q[clav].slerp(CLAVICLE[s], w);
    Q[arm].slerp(qMix.setFromRotationMatrix(mSet.makeBasis(vUp, vY, vZ)), w);
    Q[fore].slerp(qMix.setFromAxisAngle(UPWARD, turn), w);
    Q[hand].slerp(WRIST[s], w);
  }
  // The face at where dir points: round the neck first, then up or down
  lookAt(head, Q, neck, dir, w) {
    qSet.copy(neck).multiply(Q[head]);
    vY.set(0, 1, 0).applyQuaternion(qSet); vN.set(1, 0, 0).applyQuaternion(neck);
    vUp.copy(vY).addScaledVector(vN, -vY.dot(vN)); vZ.copy(dir).addScaledVector(vN, -dir.dot(vN));
    const a = Math.atan2(vN.dot(vTo.crossVectors(vUp, vZ)), vUp.dot(vZ));
    qMix.setFromAxisAngle(vN, Math.max(-HEAD_MOST, Math.min(HEAD_MOST, a)) * w);
    qSet.premultiply(qMix); vY.applyQuaternion(qMix);
    qMix.setFromUnitVectors(vY, dir);
    if (2 * Math.acos(Math.min(1, Math.abs(qMix.w))) < 1.2) qSet.premultiply(qMix.slerp(qArm.identity(), 1 - w));
    Q[head].copy(qArm.copy(neck).invert().multiply(qSet));
  }
  // How a bone is turned in the axes of the model
  wayOf(i, Q, out) {
    out.copy(Q[i]);
    for (let k = this.spec.frames[i].parent, n = 0; k >= 0 && n < 14; n++) { out.premultiply(Q[k]); const p = this.spec.frames[k].parent; if (p === k) break; k = p; }
    return out;
  }
  // Turns a bone by q, a turn in the axes of the model
  turnBone(i, Q, q) {
    if (i === undefined) return;
    qUp.identity();
    for (let k = this.spec.frames[i].parent, n = 0; k >= 0 && n < 12; n++) { qUp.premultiply(Q[k]); const p = this.spec.frames[k].parent; if (p === k) break; k = p; }
    Q[i].premultiply(qUp).premultiply(q).premultiply(qUp.invert());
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
    if (this.weapon) { this.weapon.parent?.remove(this.weapon); this.weapon = null; this.setTwin(this.twins); }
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
      this.setTwin(this.twins);
    };
    if (models.ready.has(model)) put(); else models.getModel(model).then(put);
  }

  // The same weapon in the other hand too (the ones held in both hands with all the skill), or not. It waits for the model of the weapon
  setTwin(on) {
    this.twins = !!on;
    const from = on && this.weapon, bone = this.spec.left;
    if (this.twin && (this.twinOf !== from || !from)) { this.twin.removeFromParent(); this.twin = null; }
    if (!from || this.twin || bone === undefined) return;
    this.twin = from.clone(); this.twinOf = from;
    for (const c of [...this.twin.children]) if (c.name === 'flash') c.removeFromParent();      // (world/shotFx.js gives it its own)
    // (turned half a turn in the hand, and moved in the axes of the weapon already turned)
    this.twin.quaternion.setFromAxisAngle(ACROSS, Math.PI); this.twin.position.set(0.04, 0.05, 0);
    this.bones[bone].add(this.twin);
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
  if (!type) { force(rig, false); rig.backHome(); rig.returns = true; return; }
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

// The person of Test in editor (ui/walkTest.js): any action of the game, whatever the option of the View menu; null: it stops moving by itself
export function pedPlay(node, action) {
  const rig = rigOf(node);
  if (!rig) return;
  if (!action) { force(rig, false); return; }
  force(rig, true);
  rig.setAction(action);
}

// A bone of the person by its number in the game (24: the right hand, 8: the jaw...), or null while it has no bones yet
export function pedBone(node, id) { const rig = rigOf(node), i = rig?.spec?.frameOfBone.get(id); return i === undefined ? null : rig.bones?.[i] || null; }

// Poses over the action of the person (the hands on a steering wheel that turns): [{ lib, name, w (0 to 1, read in every frame), t (which part of it, 0 to 1;
// none: its end) }]; null: none
export function pedMix(node, list) {
  const rig = rigOf(node);
  if (!rig) return;
  rig.mix = list;
  for (const m of list || []) if (!m.clip) clipOf(m.lib, m.name).then((c) => { m.clip = c; }).catch(() => { });
}

// His hands on a handlebar, read in every frame: { node (the bicycle), at ([x, y, z] of the right one in it), right, left (how much of each hand: 0 to 1) }; null: none
export function pedGrips(node, grips) { const rig = rigOf(node); if (rig) rig.grips = grips; }

// The arms of the person over the action of the body, as when he aims, shoots or loads a weapon (ui/walkArms.js), read in every frame:
// { lib, name, t (s: where in the animation), w (0 to 1), top (only from the waist up: the legs walk), turn (rad: to the left) and pitch (rad: up) of where
// he aims, arm (a weapon of one hand: only the arm goes there, whatever the body does; the two of them when twin), k ([right, left]: how much of each arm points, 0 to 1),
// bend (rad: the least the elbows are bent), kick (0 to 1: the shot in the arms) }; null: none
export function pedArms(node, arms) {
  const rig = rigOf(node);
  if (!rig) return;
  rig.arms = arms;
  if (!arms?.name) return;
  const key = `${arms.lib}|${arms.name}`;
  if (arms.key === key) return;
  arms.key = key;
  clipOf(arms.lib, arms.name).then((c) => { if (arms.key === key) arms.clip = c; }).catch(() => { });
}

// He feels a shot: an animation over what he does, that ends by itself
export function pedFlinch(node, name, lib = 'ped') {
  const rig = rigOf(node);
  if (!rig) return;
  clipOf(lib, name).then((clip) => {
    if (!clip || rig.dead) return;
    const list = rig.flinches ||= [], same = list.find(f => f.clip === clip);
    if (same) { list.splice(list.indexOf(same), 1); same.t = 0; list.push(same); } else list.push({ clip, t: 0, w: 0 });
  }).catch(() => { });
}
// None of it anymore (he falls, he dies)
export function pedCalm(node) { const rig = rigOf(node); if (rig) rig.flinches = null; }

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
    // (with the option off the clock of the people stands still, once they are in their own pose: after Test in editor somebody may be lying down)
    if (place === 1 || (!pedAnims.on && !r.forced && !r.returns && r.blendW >= 1)) continue;
    at.setFromMatrixPosition(r.root.matrixWorld);
    const d = at.distanceTo(cam);
    if (d > pedAnims.far && !r.forced) continue;
    sph.center.copy(at); sph.radius = 2.5;
    if (!frustum.intersectsSphere(sph) && !r.meshes.some(m => !m.frustumCulled)) continue;
    r.dist = r.forced ? -1 : d;
    list.push(r);
  }
  if (list.length > pedAnims.cap) { list.sort((a, b) => a.dist - b.dist); list.length = pedAnims.cap; }
  for (const r of list) { r.update(dt); if (r.returns && r.blendW >= 1 && r.playing === r.homeKey) r.returns = false; }
}
