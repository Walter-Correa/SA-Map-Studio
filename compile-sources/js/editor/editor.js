// SPDX-License-Identifier: MPL-2.0
// Editor core: ties the project to the scene, handles selection, the gizmo,
// object placement mode and removal of buildings from the original map.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/TransformControls.js';
import { isTyping, isShown } from './viewport.js';
import { GroundDrag, MouseHold, leanMark, startOf, groundUnder, slopeAt, leanOf, anglesOf, leanOnGround, notOf, isGhostly } from './groundFollow.js';
import { lodFrom, othersOfLod, mpFar } from './lodLink.js';
import { categoryOf } from './mapList.js';
import { normalizeMaterial, isText, keepsTexture, parseColor, MAX_MATERIAL_INDEX } from './materials.js';
import { CAR_COLORS } from '../world/vehicleMods.js';
import { createLabelNode } from '../world/labels.js';
import { createPickupFallbackMesh, pickupSpin } from '../world/pickups.js';
import { clockNow } from '../world/clock.js';
import { getNextGangZoneName } from '../world/gangzones.js';
import { createCheckpointNode, updateRaceCheckpointsChain, refreshCheckpointVisual } from '../world/checkpoints.js';
import { autoKind, hasWater } from './raceAuto.js';
import { createMapIconNode, getNextMapIconName } from '../world/mapicons.js';
import { createSpawnNode, frontView, INSIDE_VIEW, stickToSurface } from '../world/spawn.js';
import { frameView, clearBetween } from './framing.js';
import { createAreaNode, createBoundNode, markAreaSelected } from './areaView.js';
import { roadSnap, warmRoad, isRoadSnappable } from './roadSnap.js';
import { isRoadModel } from '../world/roadPieces.js';
import { isRailModel, railPose } from './trains.js';
import { gatePose } from './gates.js';
import { Project, makeObject, makeVegRemoved, relinkItems, movePlaces } from './project.js';
import { nameCopies } from './builtNames.js';
import { keepPlans, looseGroup, furnitureOf, takeParts, backParts } from './groupKeep.js';
import { LockMarks } from './lockMarks.js';
import { planRepeat, recordChain, repeatSettings } from './dupRepeat.js';
import { writingGhost } from '../world/models.js';
import { makePed, loadPedAnims, pedAnimsReady, pedLook, overlayMesh } from '../world/pedAnim.js';
import { isWritingObject } from '../world/categories.js';
import { isBoat, boatFloat } from '../world/vehicleNames.js';

const GIZMO_MIN_DIST = 2.5, GIZMO_MIN_SIZE = 0.45, GIZMO_FULL_DIST = 7;     // the manipulator that follows the camera: nearest to the camera (m) and smallest (the fraction of its size)
const D2R = Math.PI / 180, R2D = 180 / Math.PI;

export function eulerFromItem(o, kind) {
  if (kind === 'bounds') return new THREE.Euler(0, 0, 0, 'ZXY');         // (world bounds are never turned: SetPlayerWorldBounds)
  return (kind === 'areas' || kind === 'vehicles' || kind === 'actors' || kind === 'labels' || kind === 'pickups' || kind === 'checkpoints' || kind === 'mapIcons' || kind === 'spawns')
    ? new THREE.Euler(0, 0, (o.rz || 0) * D2R, 'ZXY')
    : new THREE.Euler((o.rx || 0) * D2R, (o.ry || 0) * D2R, (o.rz || 0) * D2R, 'ZXY');
}

const attachQuat = (a) => new THREE.Quaternion().setFromEuler(new THREE.Euler((a.rx || 0) * D2R, (a.ry || 0) * D2R, (a.rz || 0) * D2R, 'ZXY'));
const sameTurn = (a, b) => a.angleTo(b) < 8e-6;              // (the angles are kept with 4 decimals)
export function quatOfItem(o, kind = 'objects') {
  return new THREE.Quaternion().setFromEuler(eulerFromItem(o, kind));
}

// Frees the GPU memory of a node taken out of the map. The models of the game share their geometry and materials with every
// copy (and with the cache), so only what was made for this one node is freed: the markers (3D texts, checkpoints, spawn,
// map icons) and the stand-in diamond of a pickup without a model
const OWN_NODE_KINDS = new Set(['labels', 'checkpoints', 'spawns', 'mapIcons', 'areas', 'bounds']);
const MARKER_KINDS = new Set(['labels', 'pickups', 'checkpoints', 'spawns', 'mapIcons', 'areas', 'bounds']); // not a surface to stand on
// How high above the ground the game keeps a person standing: measured in the game, 1.000 m for every skin (CJ too), still or
// playing an animation (sitting included). The feet of each skin are a few cm higher or lower than that, as in the game
export const PED_GROUND = 1.0;
export const MARK_HEIGHT = 0.98;                  // and the one of a pickup and of a 3D text
// What a ray down to the ground stops at: not the markers drawn over the map. (The pieces of some markers carry only their kind: a race
// point turned into an air ring found its own arrow as the ground under it)
export const isGround = ({ object: o }) => {
  const u = o.userData || {};
  return !(u.noPick || o.isSprite || u.isLabel || u.isPickup || u.isCheckpoint || u.isMapIcon || MARKER_KINDS.has(u.kind));
};
function disposeNode(node) {
  if (!node) return;
  const free = (root, textures) => root.traverse(c => {
    if (!c.isSprite) c.geometry?.dispose?.();   // (every THREE.Sprite shares one geometry: freeing it would break the others)
    for (const m of Array.isArray(c.material) ? c.material : (c.material ? [c.material] : [])) {
      if (textures) m.map?.dispose?.();   // (the checkered flag of a checkpoint is one texture for all of them: it stays)
      m.dispose?.();
    }
  });
  node.userData?.dispose?.();                                // (an area or world bounds: editor/areaView.js stops knowing it)
  if (OWN_NODE_KINDS.has(node.userData?.kind)) { free(node, node.userData.kind !== 'checkpoints'); return; }
  node.traverse(c => { if (c.userData?.ownsGpu) free(c, true); });
}

const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
// The name of a copy: "Name 2", "Name 3"... (the first number free among the items of that kind)
export function copyName(name, list) {
  const base = String(name || '').replace(/\s+\d+$/, '') || String(name || '');
  const used = new Set((list || []).map(x => x.name));
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`.slice(0, 60);
}
// Angles keep their sign (-30 stays -30) and go up to 360 either way. An angle worked out again from a turn (gizmo,
// surface, road) takes the value nearest to the one the item had, so a negative angle does not jump to its positive twin
const keepDeg = (a) => { let v = +a || 0; if (Math.abs(v) > 360.00005) v %= 360; v = round(v, 4); return v === 0 ? 0 : v; };
const normDeg = (a, prev) => {
  if (Number.isFinite(prev)) return keepDeg(prev + 180 - ((((180 - (a - prev)) % 360) + 360) % 360));
  let v = ((a % 360) + 360) % 360; if (v > 359.99995) v = 0; return round(v, 4);
};

export const TRANSFORM_SPEED = { min: 0.001, max: 10.0, def: 1.0 };
export function clampTransformSpeed(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return TRANSFORM_SPEED.def;
  return Math.round(Math.min(TRANSFORM_SPEED.max, Math.max(TRANSFORM_SPEED.min, n)) * 1000) / 1000;
}

export class Editor extends EventTarget {
  constructor({ viewport, streamer, models, gamedata, project, vegetation = null }) {
    super();
    this.vp = viewport;
    // Alt held: the automatic snap of tracks, ramps and roads is let go of while it is held (to put a piece close without it joining)
    this.altDown = false;
    window.addEventListener('keydown', (e) => { this.altDown = e.altKey; });
    window.addEventListener('keyup', (e) => { this.altDown = e.altKey; });
    window.addEventListener('blur', () => { this.altDown = false; });
    this.streamer = streamer;
    this.vegetation = vegetation;
    this.models = models;
    this.gd = gamedata;
    this.project = null;
    this.root = new THREE.Group();
    this.root.name = 'projeto';
    this.root.userData.inGame = true;   // (the items the game draws too stay in a photo without the marks of the editor: ui/media.js)
    viewport.scene.add(this.root);
    this.nodes = new Map();          // uid -> Object3D
    this.writingNodes = new Set();   // uids of clean writing planes, drawn see-through blue while not selected
    this.selection = [];             // project uids
    this.worldSelection = [];        // selected map instances
    this.clickFollowers = new Set(); // (event, hit): the panels that follow a click made with no tool (true: the click was theirs)
    this.vegSelection = [];          // selected procedural vegetation items (procobj / grass patches)
    this.vegOverlayLineMat = new THREE.LineBasicMaterial({ color: 0xff5555, depthTest: false });
    if (this.vegetation) {
      this.vegetation.onRebuild = () => { if (this.vegSelection.length) this.refreshSelectionBoxes(); };
    }
    this.mode = 'translate';
    this.space = 'local';
    this.snap = { enabled: true, move: 0.1, rotate: 0.1, magnetic: true, magDist: 0.1, roads: true, roadDist: 8, ground: false, tilt: false, groundEach: false };
    this.transformSpeed = { move: 1.0, rotate: 1.0 };
    this.placing = null;             // {model, ghost}
    this.matSel = [];                // chosen material indices (0 to 15)
    this.slotHiddenMat = new THREE.MeshBasicMaterial({ visible: false });
    this.slotMat = new THREE.MeshBasicMaterial({ color: 0xf0a630, transparent: true, opacity: 0.38, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.selOverlayMat = new THREE.MeshBasicMaterial({
      color: 0xff5555,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.selOverlays = [];
    this.showSelectionBox = false;
    this.showClickMark = true;      // the red mark where the world was clicked
    this.camPickables = [];         // the points of the open camera movement that can be clicked (cameras.js)

    this.gizmoToCamera = true;
      // the manipulator slides over the object toward the camera, and gets smaller as the camera gets near
    this.removeLodToo = true;

    // Gizmo
    const tc = new TransformControls(viewport.camera, viewport.renderer.domElement);
    tc.setSize(0.9);
    this.tc = tc;
    this.gizmo = tc.getHelper();
    this.gizmo.traverse(o => { o.userData.noPick = true; });
    viewport.scene.add(this.gizmo);
    this.pivot = new THREE.Object3D();
    this.pivot.rotation.order = 'ZXY';
    viewport.scene.add(this.pivot);
    tc.addEventListener('dragging-changed', (e) => {
      this.tc._gizmo.liftZ = 0;
      viewport.fly.enabled = !e.value;
      this.setGizmoButtonPassive(e.value);
      if (e.value) this.beginDrag(); else this.endDrag();
    });
    tc.addEventListener('objectChange', () => this.onGizmoChange());
    // The whole project moved: what goes with it (carryFrame), and the locks drawn on the locked items (LockMarks)
    // (before it, the pieces of a construction that were changed one by one: editor/groupKeep.js)
    Project.afterRecord = (p, op) => { keepPlans(p, op); this.carryRecord(p, op); };
    this.lockMarks = new LockMarks(this);
    viewport.onFrame(() => { this.carryFrame(); this.lockMarks.update(); });

    // Destaques
    this.selBoxes = new THREE.Group();
    viewport.scene.add(this.selBoxes);
    this.hoverBox = new THREE.Box3Helper(new THREE.Box3(), 0xf0a630);
    this.hoverBox.visible = false;
    viewport.scene.add(this.hoverBox);

    // Floating button on the Gizmo arrows to toggle Move / Rotate
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'gizmo-mode-toggle';
    toggleBtn.id = 'gizmoModeToggle';
    toggleBtn.style.display = 'none';
    toggleBtn.title = 'Alternar entre Mover e Girar (Atalhos: G ou R)';
    toggleBtn.innerHTML = `<svg><use href="#i-rotate"/></svg><span>Girar (R)</span>`;
    const doToggle = (e) => {
      e.stopPropagation();
      e.preventDefault();
      // While dragging (the item or the arrows) the button does not count, nor right after releasing over it
      if (this.directDragging || this.tc.dragging || performance.now() - (this.dragEndedAt || 0) < 300) return;
      if (this.externalGizmo) { this.externalGizmo.toggle(); return; }
      this.setMode(this.mode === 'translate' ? 'rotate' : 'translate');
    };
    // (the button lies over the item: a drag that begins on it drags the item)
    toggleBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.pressItem?.(e); });
    toggleBtn.addEventListener('mousedown', (e) => { e.stopPropagation(); });
    toggleBtn.addEventListener('click', doToggle);
    const vpDom = viewport.dom || viewport.container;
    if (vpDom) vpDom.appendChild(toggleBtn);
    this.gizmoToggleBtn = toggleBtn;
    this.setupRotateArrows(vpDom);

    this.bindPointer();
    viewport.onFrame(() => this.frame());
    this.setProject(project);
  }

  get renderer() { return this.vp.renderer; }

  // Arrows on the rings of the rotation manipulator: on each ring (X, Y, Z) one arrow for each way; a click turns the selection around that axis by 5
  // degrees, and holding the button turns it all the time (60 degrees a second); both are multiplied by the rotation speed that is set
  setupRotateArrows(host) {
    if (!host) return;
    const box = document.createElement('div');
    box.className = 'gizmo-rot-arrows';
    box.style.display = 'none';
    const colors = { x: '#e0383e', y: '#3fb950', z: '#4d8cf5' };
    this.rotArrowBtns = [];
    for (const axis of ['x', 'y', 'z']) {
      for (const dir of [-1, 1]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gra-arrow';
        btn.style.setProperty('--gra', colors[axis]);
        btn.title = dir < 0 ? 'Girar para um lado (clique ou segure)' : 'Girar para o outro lado (clique ou segure)';
        btn.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3 2 L14 8 L3 14 L6 8 Z"/></svg>';
        box.appendChild(btn);
        this.rotArrowBtns.push({ btn, axis, dir });
        let timer = null, tick = null, before = null, last = 0;
        const speed = () => this.transformSpeed?.rotate || 1;
        const stop = () => {
          clearTimeout(timer); clearInterval(tick); timer = tick = null;
          if (before) { this.finishArrowRotation(before); before = null; }
        };
        btn.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          // only the left button turns (alone: another button, or the second one pressed while holding, does nothing and stops it)
          if (e.button !== 0 || e.buttons !== 1) { stop(); return; }
          btn.setPointerCapture?.(e.pointerId);
          before = this.beginArrowRotation();
          this.rotateAroundAxis(axis, dir * 5 * speed());
          timer = setTimeout(() => {
            last = performance.now();
            tick = setInterval(() => {
              const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
              last = now;
              this.rotateAroundAxis(axis, dir * 60 * speed() * dt);
            }, 30);
          }, 350);
        });
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, stop);
        btn.addEventListener('pointermove', (e) => { if ((timer || tick) && e.buttons !== 1) stop(); });
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        btn.addEventListener('mousedown', (e) => e.stopPropagation());
        btn.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); });
      }
    }
    host.appendChild(box);
    this.rotArrows = box;
  }

  // Puts each arrow on its ring, on the side that faces the camera, pointing the way the ring turns on the screen
  placeRotateArrows() {
    const cam = this.vp.camera, dom = this.vp.dom, rect = dom ? dom.getBoundingClientRect() : null;
    const c = this.pivot.position;
    const dist = cam.position.distanceTo(c);
    // the radius of the rings of the manipulator (see TransformControls: 0.5 of its scale, which follows the distance to the camera and its size)
    const factor = dist * Math.min(1.9 * Math.tan(Math.PI * cam.fov / 360) / (cam.zoom || 1), 7);
    const R = 0.5 * factor * (this.tc.size || 0.9) / 4;
    const items = this.selectedItems();
    const yawOnly = items.length > 0 && items.every(s => ['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds'].includes(s.kind));
    const local = this.space === 'local' && items.length === 1;
    const q = local ? this.pivot.quaternion : new THREE.Quaternion();
    const eye = cam.position.clone().sub(c).normalize();
    const proj = (p) => { const v = p.clone().project(cam); return [((v.x + 1) / 2) * rect.width, ((-v.y + 1) / 2) * rect.height, v.z]; };
    for (const { btn, axis, dir } of this.rotArrowBtns) {
      if (yawOnly && axis !== 'z') { btn.style.display = 'none'; continue; }
      const a = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).applyQuaternion(q);
      // the ring is the circle around the axis; its point that is nearest the camera, and the arrows at the two ends of the half circle that is drawn
      let u = eye.clone().sub(a.clone().multiplyScalar(eye.dot(a)));
      if (u.lengthSq() < 1e-4) u = new THREE.Vector3(1, 0, 0).cross(a);
      u.normalize();
      const v = new THREE.Vector3().crossVectors(a, u);
      const ang = dir * Math.PI / 2;      // the ring that is drawn is a half circle facing the camera: its two ends are 90 degrees from its nearest point
      const p = c.clone().addScaledVector(u, Math.cos(ang) * R).addScaledVector(v, Math.sin(ang) * R);
      const t = new THREE.Vector3().crossVectors(a, p.clone().sub(c)).normalize().multiplyScalar(dir);   // the way the ring turns for this arrow
      const [sx, sy, sz] = proj(p), [tx, ty] = proj(p.clone().addScaledVector(t, R * 0.2));
      if (sz >= 1 || !isFinite(sx)) { btn.style.display = 'none'; continue; }
      btn.style.display = '';
      btn.style.left = `${sx}px`;
      btn.style.top = `${sy}px`;
      btn.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(ty - sy, tx - sx)}rad)`;
    }
  }

  beginArrowRotation() {
    const items = this.selectedItems();
    this.holdTurningPoint(true);
    return items.map(s => ({ proj: this.findProjectOf(s.uid), snap: this.findProjectOf(s.uid).snapshot(s.uid) }));
  }

  finishArrowRotation(before) {
    this.holdTurningPoint(false);
    const byProject = new Map();
    for (const b of before) {
      if (!byProject.has(b.proj)) byProject.set(b.proj, []);
      byProject.get(b.proj).push(b.snap);
    }
    for (const [p, snaps] of byProject) p.record('Girar', snaps, snaps.map(s => p.snapshot(s.uid)));
    this.emit('change');
  }

  // Records an edit of items that may belong to different projects (the open one and the coexisting ones): one undo step in each
  // project, with its own items only (the step of the open project took the items of the other one, and the undo put them in it)
  recordSnaps(label, before) {
    const byProject = new Map();
    for (const snap of before) {
      if (!snap) continue;
      const p = this.findProjectOf(snap.uid);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(snap);
    }
    for (const [p, snaps] of byProject) p.record(label, snaps, snaps.map(s => p.snapshot(s.uid)));
  }

  // ------------------------------------------------------------------ the whole project moved
  // "Mover todo o projeto" selects every item drawn on the map; what has a place on the map without being one of them goes with them:
  // the doors (the inside too when it is among the objects of the project, not in an interior of the game), the camera points, the
  // gang zones, where the gates open to and the moving objects go to, the points of the NPC paths with the places in their actions, the ones
  // in the actions of areas, checkpoints and pickups (where they take the player only when it is among the objects) and the sequences.
  // The move is read from one item of the selection (where it is now against where it was), so every way of moving the selection
  // (manipulator, mouse, fields, keys) carries them, and it goes into the same undo step as the items. It is a move of the whole project
  // only when the other items went the same way: what changes each item by itself (align, to the ground, turn each one) carries nothing
  carryReset() { this.carry = null; }
  carryStart() {
    const p = this.project;
    const uid = this.selection.find(u => p.kindOf(u) === 'objects' && !p.find(u)?.attach?.to && this.nodes.has(u)) || this.selection.find(u => this.nodes.has(u) && !p.find(u)?.attach?.to);
    const node = uid && this.nodes.get(uid);
    if (!node) return null;
    node.updateMatrixWorld(true);
    const objs = p.objects.filter(o => !o.attach?.to);
    const near = (q) => objs.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 30 && Math.abs(o.z - q.z) < 30);
    const clone = (v) => JSON.parse(JSON.stringify(v));
    const rest = this.selection.filter(u => u !== uid && this.nodes.has(u) && !p.find(u)?.attach?.to), every = Math.max(1, Math.floor(rest.length / 8));
    return this.carry = {
      p, uid, version: p.version,
      check: rest.filter((u, i) => i % every === 0).map(u => ({ uid: u, at: this.nodes.get(u).position.clone() })),
      targets: p.objects.filter(o => (o.move || o.gate) && this.selection.includes(o.uid)).map(o => ({ uid: o.uid, move: clone(o.move), gate: clone(o.gate) })),
      start: node.matrixWorld.clone(), inv: node.matrixWorld.clone().invert(), last: node.matrixWorld.clone(),
      doors: clone(p.doors).map(d => ({ ...d, moveIn: !!d.in && near(d.in) })), // (a side still to be set is null)
      cameras: clone(p.cameras),
      zones: (p.gangZones || []).map(z => ({ uid: z.uid, minx: z.minx, miny: z.miny, maxx: z.maxx, maxy: z.maxy, snap: p.snapshot(z.uid) })),
      npcs: (p.actors || []).filter(a => a.npc?.points?.length && this.selection.includes(a.uid)).map(a => ({ uid: a.uid, points: clone(a.npc.points) })),
      places: this.placesOf(p, near),
      extras: p.snapshotExtras(), meta: p.metaFields(),
    };
  }
  // The items with places of their own besides where they are (movePlaces), as they are now, and the world bounds (their sides swap in a quarter of
  // a turn). far: the places the player is taken to that are away from the project, which stay
  placesOf(p, near) {
    const out = [], stay = new Set(), clone = (v) => JSON.parse(JSON.stringify(v));
    for (const k of ['areas', 'sequences', 'checkpoints', 'pickups']) for (const o of p[k] || []) {
      let some = false;
      movePlaces(o, (q, far) => { some = true; if (far && !near(q)) stay.add(`${q.x} ${q.y} ${q.z}`); return null; });
      if (some) out.push({ uid: o.uid, was: clone(o), snap: p.snapshot(o.uid) });
    }
    return { list: out, stay, bounds: (p.bounds || []).map(b => ({ uid: b.uid, sx: b.sx, sy: b.sy })) };
  }
  // Every frame while the whole project is selected: follows its move (true when something changed). A change of the project that
  // did not come from a move of the selection (undo, redo, a door edited) only takes the new state as the start; force: a move being
  // recorded now
  carryFrame(force = false) {
    if (!this.wholeProject || !this.selection.length) { this.carry = null; return false; }
    let c = this.carry;
    if (c && (c.p !== this.project || !this.selection.includes(c.uid) || !this.nodes.has(c.uid))) c = this.carry = null;
    if (!c) { this.carryStart(); return false; }
    const node = this.nodes.get(c.uid);
    node.updateMatrixWorld(true);
    const still = node.matrixWorld.equals(c.last);
    if (!force && (still || c.p.version !== c.version)) {
      if (c.p.version !== c.version && !this.dragging) this.carryStart();
      return false;
    }
    if (still) return false;
    c.last.copy(node.matrixWorld);
    const T = node.matrixWorld.clone().multiply(c.inv), was = new THREE.Vector3();
    if (c.check.some(k => { const n = this.nodes.get(k.uid); return n && was.copy(k.at).applyMatrix4(T).distanceTo(n.position) > 0.1; })) return false;
    const yaw = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromRotationMatrix(T), 'ZXY').z * R2D;
    const at = (q) => { const v = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(T); return { x: round(v.x), y: round(v.y), z: round(v.z) }; };
    const turn = (deg) => round(((deg + yaw) % 360 + 360) % 360);
    const p = c.p;
    p.doors.forEach((d, i) => {
      const b = c.doors.find(x => x.uid === d.uid);
      if (!b) return;
      p.doors[i] = { ...d, out: b.out ? { ...at(b.out), rot: turn(b.out.rot) } : null, in: b.moveIn ? { ...at(b.in), rot: turn(b.in.rot) } : d.in };
    });
    const cam = (k) => ({ ...k, pos: at(k.pos), look: at(k.look) });
    p.cameras = { shots: c.cameras.shots.map(cam), paths: c.cameras.paths.map(path => ({ ...path, keys: path.keys.map(cam) })) };
    const quarter = Math.abs(Math.sin(yaw * D2R)) > 0.7071;           // turned near 90 or 270 degrees: the zone (always along the axes) swaps its sides
    for (const b of c.zones) {
      const z = p.find(b.uid);
      if (!z) continue;
      const m = at({ x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: 0 });
      const hw = (quarter ? b.maxy - b.miny : b.maxx - b.minx) / 2, hh = (quarter ? b.maxx - b.minx : b.maxy - b.miny) / 2;
      z.minx = round(m.x - hw); z.maxx = round(m.x + hw); z.miny = round(m.y - hh); z.maxy = round(m.y + hh);
    }
    for (const b of c.places.bounds) { const o = p.find(b.uid); if (o) [o.sx, o.sy] = quarter ? [b.sy, b.sx] : [b.sx, b.sy]; }
    for (const b of c.places.list) {
      const o = p.find(b.uid);
      if (!o) continue;
      const n = movePlaces(JSON.parse(JSON.stringify(b.was)), (q, far) => (far && c.places.stay.has(`${q.x} ${q.y} ${q.z}`) ? null : { ...at(q), turn: yaw }));
      for (const k of ['triggers', 'action', 'menu', 'steps', 'start', 'prize']) if (b.was[k]) o[k] = n[k];
    }
    for (const b of c.npcs) {
      const a = p.find(b.uid);
      if (a?.npc?.points?.length !== b.points.length) continue;
      a.npc.points.forEach((q, i) => {
        Object.assign(q, at(b.points[i]));
        (q.acts || []).forEach((act, k) => {
          const old = b.points[i].acts?.[k];
          if (old?.t !== act.t) return;
          if (['lookAt', 'aim', 'shoot', 'teleport'].includes(act.t)) Object.assign(act, at(old));
          else if (act.t === 'face') act.angle = turn(old.angle);
        });
      });
    }
    for (const b of c.targets) {
      const o = p.find(b.uid);
      if (o?.move?.stops && b.move?.stops?.length === o.move.stops.length) {
        // the stops of an object that moves by stages go with it (the first one is the object itself)
        o.move.stops.forEach((q, i) => {
          if (!i) return;
          Object.assign(q, at(b.move.stops[i]));
          if (yaw) q.rz = turn(b.move.stops[i].rz);
        });
      } else if (o?.move && b.move && !b.move.stops) {
        const m = at({ x: b.move.targetX, y: b.move.targetY, z: b.move.targetZ });
        Object.assign(o.move, { targetX: m.x, targetY: m.y, targetZ: m.z });
        if (yaw && Number.isFinite(b.move.targetRz) && b.move.targetRz !== -1000) o.move.targetRz = turn(b.move.targetRz);
      }
      if (o?.gate && b.gate) {
        const g = at({ x: b.gate.ox, y: b.gate.oy, z: b.gate.oz });
        Object.assign(o.gate, { ox: g.x, oy: g.y, oz: g.z });
        if (yaw && Number.isFinite(b.gate.orz)) o.gate.orz = turn(b.gate.orz);
      }
    }
    this.emit('carry');
    return true;
  }
  // A step of the history of the project being recorded while the whole project is selected: what went with the items goes into it
  carryRecord(p, op) {
    const c = this.carry;
    if (!c || p !== c.p || !this.wholeProject) return;
    const ref = p.find(c.uid);                                        // (a step made on the data, like the arrow keys: the node follows it later)
    if (ref) this.syncOne(p, p.kindOf(c.uid), ref);
    for (const k of c.check) { const o = p.find(k.uid); if (o) this.syncOne(p, p.kindOf(k.uid), o); }
    this.carryFrame(true);                                            // the last move (the frame has not come yet)
    const zones = [...c.zones, ...c.places.list].filter(z => { const now = p.snapshot(z.uid); return JSON.stringify(now) !== JSON.stringify(z.snap) && !op.after.some(s => s.uid === z.uid); });
    op.before.push(...zones.map(z => z.snap));
    op.after = [...op.after.map(s => p.snapshot(s.uid)), ...zones.map(z => p.snapshot(z.uid))];   // (the NPCs have their paths moved too)
    const extras = p.snapshotExtras(), meta = p.metaFields();
    if (extras !== c.extras) { op.extras = p.extrasStep('doors', c.extras, extras); p._extras = extras; }
    const own = p.metaStep(c.meta, meta);
    if (own) op.meta = own;
    c.version = -1;                                                   // taken again at the next still frame
    if (op.extras) queueMicrotask(() => p.emit({ type: 'extras', uids: [] }));
    if (op.meta) queueMicrotask(() => p.emit({ type: 'cameras', uids: [] }));
  }

  // Turns the selection `deg` degrees around an axis of the manipulator (of the world, or of the object when it is alone and the axes are its own)
  rotateAroundAxis(axis, deg) {
    const items = this.selectedItems();
    if (!items.length || !deg) return;
    const c = new THREE.Vector3();
    for (const s of items) { const n = this.nodes.get(s.uid); c.add(n ? n.position : new THREE.Vector3(s.item.x, s.item.y, s.item.z)); }
    c.divideScalar(items.length);
    const chosenPivot = this.turningPoint(items);       // the turning point chosen in the bar (centre, base or a picked point)
    if (chosenPivot) c.copy(chosenPivot);
    const v = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
    if (this.space === 'local' && items.length === 1) {
      const n = this.nodes.get(items[0].uid);
      if (n) v.applyQuaternion(n.quaternion);
    }
    const Q = new THREE.Quaternion().setFromAxisAngle(v, deg * D2R);
    const yawOnly = (k) => k === 'areas' || k === 'bounds' || k === 'vehicles' || k === 'actors' || k === 'labels' || k === 'pickups' || k === 'checkpoints' || k === 'mapIcons' || k === 'spawns';
    for (const s of items) {
      const node = this.nodes.get(s.uid);
      if (!node) continue;
      const offset = node.position.clone().sub(c).applyQuaternion(Q);          // (taken before the position changes: it was taken after, and every object went to the center)
      node.position.copy(c).add(offset);
      node.quaternion.premultiply(Q);
      node.updateMatrixWorld(true);
      s.item.x = round(node.position.x); s.item.y = round(node.position.y); s.item.z = round(node.position.z);
      const e = new THREE.Euler().setFromQuaternion(node.quaternion, 'ZXY');
      if (yawOnly(s.kind)) s.item.rz = normDeg(e.z * R2D, s.item.rz);
      else { s.item.rx = normDeg(e.x * R2D, s.item.rx); s.item.ry = normDeg(e.y * R2D, s.item.ry); s.item.rz = normDeg(e.z * R2D, s.item.rz); }
    }
    // an attached item keeps the new turn (its offsets are found again; else they put it back) and what is attached follows
    for (const s of items) if (s.item.attach?.to) this.attachFromItem(s.item);
    this.updateAttachedChildren();
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.emit('live');
  }

  // During a drag the manipulator's Move/Rotate button becomes transparent to the mouse
  setGizmoButtonPassive(on) {
    if (this.gizmoToggleBtn) this.gizmoToggleBtn.style.pointerEvents = on ? 'none' : '';
    if (!on) this.dragEndedAt = performance.now();
  }

  pointInFront(dist = 12) {
    const dir = new THREE.Vector3();
    this.vp.camera.getWorldDirection(dir);
    const pos = this.vp.camera.position.clone().addScaledVector(dir, dist);
    return { x: pos.x, y: pos.y, z: pos.z };
  }

  groundPointFromEvent(e) {
    const res = this.surfacePoint(e, null, true);
    if (res && res.point) {
      return { x: res.point.x, y: res.point.y, z: res.point.z };
    }
    return null;
  }

  // The ground (or what is built on it) under a place; the water does not count, as the races need (see surfaceZAt), nor what the map
  // list hides (targets: the nodes to look at instead, the hidden ones too)
  getSurfaceZAt(x, y, startZ = 800, targets = null) {
    const origin = new THREE.Vector3(x, y, startZ);
    const rc = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1), 0, 2000);
    rc.camera = this.vp.camera;
    const hits = rc.intersectObjects(targets || this.pickTargets(), true).filter(h => isGround(h) && (targets || isShown(h.object)) && !(this.seeThrough(h) && isGhostly(this, h)));
    return hits.length ? hits[0].point.z : null;
  }

  // Every surface under a place from startZ down to far meters under it (the ground, floors, roofs, bridges), from the highest
  getSurfacesAt(x, y, startZ, far, targets = this.pickTargets()) {
    const rc = new THREE.Raycaster(new THREE.Vector3(x, y, startZ), new THREE.Vector3(0, 0, -1), 0, far);
    rc.camera = this.vp.camera;
    return rc.intersectObjects(targets, true).filter(h => isGround(h) && isShown(h.object) && !(this.seeThrough(h) && isGhostly(this, h))).map(h => h.point.z);
  }

  // The surface under a place, from startZ down: the ground, what is built on it or the water over them (world/water.js)
  surfaceZAt(x, y, startZ = 800) {
    const g = this.getSurfaceZAt(x, y, startZ), w = this.vp.water?.levelUnder(x, y, startZ) ?? null;
    return w !== null && (g === null || w > g) ? w : g;
  }

  // The level of the water a place is in: under its surface and not under its floor. null when the place is not in the water
  waterOver(x, y, z) {
    const w = this.vp.water?.levelUnder(x, y, z + 200) ?? null;
    if (w === null || w <= z) return null;
    const floor = this.getSurfaceZAt(x, y, w);
    return floor === null || z > floor - 1 ? w : null;
  }

  // Where an item made in front of the camera goes: the surface in the middle of the screen when it is nearer than `reach` (on a wall, the
  // ground at its foot), else the one under the point `dist` m ahead. found: false when there is none (point: the place in the air)
  surfaceAhead(dist = 12, reach = dist) {
    const cam = this.vp.camera, dir = cam.getWorldDirection(new THREE.Vector3());
    const rc = new THREE.Raycaster(cam.position.clone(), dir, 0, reach);
    rc.camera = cam;
    const hit = rc.intersectObjects(this.pickTargets(), true).find(h => isGround(h) && isShown(h.object) && !(this.seeThrough(h) && isGhostly(this, h))), water = this.vp.water?.hit(rc);
    if (water && (!hit || water.distance < hit.distance)) return { point: water.point, found: true };
    const point = hit ? rc.ray.at(Math.max(0, hit.distance - 0.05), new THREE.Vector3()) : rc.ray.at(dist, new THREE.Vector3());
    // (nothing under a point in the air: the camera is under the ground, and the surface is looked for from above)
    const z = this.surfaceZAt(point.x, point.y, point.z + (hit ? 0.5 : 0)) ?? this.surfaceZAt(point.x, point.y, Math.max(point.z + 50, 100));
    if (z !== null) point.z = z;
    return { point, found: z !== null };
  }

  get worldSel() { return this.worldSelection.length ? this.worldSelection[0] : null; }
  set worldSel(val) { this.worldSelection = val ? (Array.isArray(val) ? [...val] : [val]) : []; }
  get vegSel() { return this.vegSelection.length ? this.vegSelection[0] : null; }

  // ------------------------------------------------------------------ projeto
  setProject(project) {
    this.unsub?.();
    if (this.extraProjects) {
      for (const entry of this.extraProjects.values()) entry.unsub?.();
      this.extraProjects.clear();
    } else {
      this.extraProjects = new Map();
    }
    this.project = project;
    this.wholeProject = false;
    this.carryReset();
    for (const n of this.nodes.values()) { this.root.remove(n); disposeNode(n); }
    this.nodes.clear();
    this.selection = [];
    this.worldSelection = [];
    this.vegSelection = [];
    this.unsub = project.on((ch) => this.onProjectChange(ch));
    this.syncAll();
    this.emit('selection');
  }

  addExtraProject(proj, options = { readonly: false }) {
    if (!this.extraProjects) this.extraProjects = new Map();
    const readonly = !!options?.readonly;
    if (this.extraProjects.has(proj.name)) {
      const entry = this.extraProjects.get(proj.name);
      entry.readonly = readonly;
      this.syncAll();
      this.clearSelection();
      return;
    }
    if (proj === this.project) return;
    const unsub = proj.on((ch) => {
      this.emit('extra-project-change', { project: proj, change: ch });
      import('../ui/common.js').then(m => m.app?.emit('project-change', ch)).catch(() => {});
      if (!this.isProjectReadonly(proj)) {
        import('../ui/projects.js').then(m => m.scheduleSave?.(proj)).catch(() => {});
      }
      this.onProjectChange(ch);
    });
    this.extraProjects.set(proj.name, { project: proj, unsub, readonly });
    this.syncAll();
  }

  removeExtraProject(name) {
    if (!this.extraProjects) return;
    const entry = this.extraProjects.get(name);
    if (!entry) return;
    entry.unsub?.();
    this.extraProjects.delete(name);
    // Its items leave the selection too (they stayed selected, with the manipulator on nothing)
    const before = this.selection.length;
    this.selection = this.selection.filter(u => !entry.project.find(u));
    this.syncAll();
    if (this.selection.length !== before) { this.fixMatSel(); this.emit('selection'); }
  }

  isProjectReadonly(proj) {
    if (!proj) return false;
    const name = typeof proj === 'string' ? proj : proj.name;
    if (name === this.project?.name) return false;
    const entry = this.extraProjects?.get(name);
    return !!entry?.readonly;
  }

  findProjectOf(uid) {
    if (!uid) return this.project;
    if (this.project && this.project.find(uid)) return this.project;
    if (this.extraProjects) {
      for (const { project } of this.extraProjects.values()) {
        if (project.find(uid)) return project;
      }
    }
    return this.project;
  }

  onProjectChange(ch) {
    // what changed is known (an edit, an undo, a redo): only those items are looked at; the rest of the changes look at everything
    if (ch && ch.uids && ch.uids.length && ['transact', 'undo', 'redo'].includes(ch.type)) this.syncSome(ch.uids);
    else this.syncAll();
    if (ch?.states === 'list') this.applyListView();               // the map list came back with an undo or a redo
    this.selection = this.selection.filter(u => this.findProjectOf(u)?.find(u));
    this.attachGizmo();
    this.fixMatSel();
    this.emit('change', ch);
  }

  // The node of one item: made when it has none or when its model or what changes its look is not the one of the node; its place and rotation are set
  syncOne(p, kind, o) {
    let node = this.nodes.get(o.uid);
    const modelId = kind === 'actors' ? (o.skin ?? 0) : (o.model ?? 0);
    let sig = '';
    if (kind === 'objects') sig = o.materials && o.materials.length ? JSON.stringify(o.materials) : '[]';
    else if (kind === 'vehicles') sig = JSON.stringify([o.color1, o.color2, o.paintjob, o.components]);
    else if (kind === 'actors') sig = JSON.stringify([o.skin, pedLook(o, p)]);          // (the animation it plays and the weapon in its hand)
    else if (kind === 'labels') sig = JSON.stringify([o.text, o.color, o.drawDist, o.testLOS, o.scale]);
    else if (kind === 'pickups') sig = JSON.stringify([o.model, o.type]);
    else if (kind === 'checkpoints') sig = JSON.stringify([o.isRace, o.cpKind, o.type, o.size, o.nextx, o.nexty, o.nextz, o.x, o.y, o.z, o.hasNext]);
    else if (kind === 'mapIcons') sig = JSON.stringify([o.type, o.color, o.style]);
    else if (kind === 'areas') sig = JSON.stringify([o.shape, o.r, o.sx, o.sy, o.h, o.limited, o.points, o.color, o.name, o.triggers.map(t => t.when)]);
    else if (kind === 'bounds') sig = JSON.stringify([o.sx, o.sy, o.name, o.onSpawn]);

    if (!node || node.userData.model !== modelId || node.userData.matSig !== sig) {
      if (node) { this.root.remove(node); disposeNode(node); }
      node = this.createNode(o, kind);
      node.userData.matSig = sig;
      node.userData.projectId = p.name;
      this.nodes.set(o.uid, node);
      this.root.add(node);
    }
    node.position.set(o.x, o.y, o.z);
    node.rotation.copy(eulerFromItem(o, kind));
    node.visible = !this.listHidden(p, kind, o);
    node.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ map list (ui/mapList.js)
  // Hidden in the list: not drawn and not picked. Locked: drawn, but a click or the loop goes through it. Only in the editor.
  // An attached object goes with the item it hangs on: hidden or locked with it
  listFlag(p, kind, o, hidden) {
    const L = p?.list;
    if (!L) return false;
    for (let it = o, k = kind, n = 0; it && n < 16; n++) {
      if (hidden ? L.isHidden(it.uid, categoryOf(k, it)) : L.isLocked(it.uid, categoryOf(k, it))) return true;
      const to = it.attach?.to;
      if (!to) break;
      it = p.find(to);
      k = it && p.kindOf(to);
    }
    return false;
  }
  listHidden(p, kind, o) { return this.listFlag(p, kind, o, true); }
  listLockedItem(p, kind, o) { return this.listFlag(p, kind, o, false); }
  listLocked(uid) {
    const p = this.findProjectOf(uid), o = p?.find(uid);
    return !!(o && this.listFlag(p, p.kindOf(uid), o, false));
  }
  isItemHidden(uid) {
    const p = this.findProjectOf(uid), o = p?.find(uid);
    return !!(o && this.listHidden(p, p.kindOf(uid), o));
  }
  // Hidden or locked in the list: it cannot be selected nor edited
  listBlocked(uid) { return this.isItemHidden(uid) || this.listLocked(uid); }
  // A hit of the mouse that can select: not on a locked item
  canPickHit(h) { const u = h.object.userData.uid; return !u || !this.listLocked(u); }
  boxOfNode(node) { return solidBox(node); }
  // A click on the padlock of a locked item (lockMarks.js): the map list unlocks it (ui/mapList.js sets unlockHook)
  unlockItem(uid) {
    if (this.unlockHook) { this.unlockHook(uid); return; }
    this.findProjectOf(uid)?.list?.locked.delete(uid);
    this.applyListView();
  }
  // After the list changed: what is drawn follows it, and the hidden and locked items leave the selection (and the manipulator)
  applyListView() {
    for (const [uid, node] of this.nodes) {
      const p = this.findProjectOf(uid), o = p?.find(uid);
      if (o) node.visible = !this.listHidden(p, p.kindOf(uid), o);
    }
    const keep = this.wholeProject ? this.selection : this.selection.filter(u => !this.listBlocked(u));
    if (keep.length !== this.selection.length) this.select(keep);
    else this.refreshSelectionBoxes();
    this.lockMarks?.update(true);
    this.vp.requestRender?.();
  }

  // Only the items with these uids (the ones an edit changed)
  syncSome(uids) {
    const KINDS = ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds'];
    const projects = [this.project, ...(this.extraProjects ? [...this.extraProjects.values()].map(e => e.project) : [])];
    for (const p of projects) {
      if (!p.checkpoints) continue;
      this.updateRouteAir(p);
      updateRaceCheckpointsChain(p.checkpoints, p.races);
      // a race checkpoint also follows the ones around it: one that stays turns its arrow, or becomes the finish, when its neighbour is
      // deleted, added or changes place, and when the race changes (only the ones that came out different are made again)
      for (const cp of p.checkpoints) if (cp.isRace) this.syncOne(p, 'checkpoints', cp);
    }
    for (const uid of uids) {
      const p = this.findProjectOf(uid);
      const item = p && p.find(uid);
      const kind = item ? p.kindOf(uid) : null;
      if (!item || !KINDS.includes(kind)) {
        const node = this.nodes.get(uid);
        if (node) { this.root.remove(node); disposeNode(node); this.nodes.delete(uid); }
        continue;
      }
      this.syncOne(p, kind, item);
    }
    this.updateAttachedChildren();
    this.updateHiddenWorld();
    this.refreshSelectionBoxes();
    this.attachGizmo();
  }

  syncAll() {
    const projects = [this.project, ...(this.extraProjects ? [...this.extraProjects.values()].map(e => e.project) : [])];
    const alive = new Set();
    for (const p of projects) {
      if (p.checkpoints) { this.updateRouteAir(p); updateRaceCheckpointsChain(p.checkpoints, p.races); }
      for (const kind of ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']) {   // GangZones live only in their own editor, not in the 3D map
        for (const o of (p[kind] || [])) {
          alive.add(o.uid);
          this.syncOne(p, kind, o);
        }
      }
    }
    for (const [uid, node] of this.nodes) {
      if (!alive.has(uid)) { this.root.remove(node); disposeNode(node); this.nodes.delete(uid); }
    }
    this.updateAttachedChildren();
    this.updateHiddenWorld();
    this.refreshSelectionBoxes();
    this.attachGizmo();
  }

  // Redoes the selection boxes (and, when asked, the manipulator and the highlight of the texture slots) once, a moment later, however many nodes ask for it
  queueRefresh(gizmo = false, slots = false) {
    this._qGizmo = this._qGizmo || gizmo;
    this._qSlots = this._qSlots || slots;
    if (this._qRefresh) return;
    this._qRefresh = setTimeout(() => {
      this._qRefresh = null;
      const g = this._qGizmo, sl = this._qSlots;
      this._qGizmo = this._qSlots = false;
      this.refreshSelectionBoxes();
      if (g) this.attachGizmo();
      if (sl) this.updateSlotHighlight();
    }, 30);
  }

  createNode(o, kind) {
    if (kind === 'labels') {
      const node = createLabelNode(o);
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      return node;
    }
    if (kind === 'checkpoints') {
      const node = createCheckpointNode(o);
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      return node;
    }
    if (kind === 'spawns') {
      const node = createSpawnNode(o);
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      return node;
    }
    if (kind === 'areas' || kind === 'bounds') {
      const node = kind === 'areas' ? createAreaNode(o) : createBoundNode(o, { inBounds: this.boundsLabel?.() });
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      return node;
    }
    if (kind === 'mapIcons') {
      const node = createMapIconNode(o);
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      return node;
    }

    const node = new THREE.Group();
    node.rotation.order = 'ZXY';
    const modelId = kind === 'actors' ? (o.skin ?? 0) : o.model;
    node.userData = { uid: o.uid, model: modelId, kind };
    if (kind === 'pickups') node.userData.isPickup = true;

    const fill = () => {
      // a person stands on its own skeleton and plays its animation (world/pedAnim.js); without ped.ifp it is drawn as in the file
      const m = (kind === 'actors' && makePed(this.models, modelId, pedLook(o, this.findProjectOf(o.uid)))) || this.models.instantiate(modelId);
      node.clear();
      delete node.userData.box;                                // measured again: it may be from before the model came, or from the old one
      if (m) {
        node.add(m);
        if (kind === 'vehicles') {
          this.applyVehicleVisuals(m, o);
        } else if (kind === 'actors') {
          // Actor visual: adds indicator/pose
        } else if (o.materials && o.materials.length) {
          this.models.applyMaterials(m, o.materials).then(() => this.updateSlotHighlight());
        }
        // a writing plane with nothing on it yet: see-through blue, so it can be seen and clicked
        if (kind === 'objects' && isWritingObject(modelId) && !(o.materials && o.materials.length)) {
          this.writingNodes.add(o.uid);
          writingGhost(m, !this.selection.includes(o.uid));
        } else this.writingNodes.delete(o.uid);
      } else {
        if (kind === 'pickups') {
          const fallback = createPickupFallbackMesh(modelId);
          fallback.userData.ownsGpu = true;
          node.add(fallback);
        } else {
          node.add(this.models.missingMarker());
        }
      }
      node.traverse(c => { c.userData.uid = o.uid; c.userData.kind = kind; });
      // (thousands of nodes get their model almost at once: the boxes, the manipulator and the highlight are redone once, not once for each node)
      this.queueRefresh(this.selection.includes(o.uid), this.matSel.length && this.selection.includes(o.uid));
    };
    if (kind === 'actors' && !pedAnimsReady()) Promise.all([this.models.getModel(modelId), loadPedAnims(this.models.gd)]).then(fill);
    else if (this.models.ready.has(modelId)) fill();
    else this.models.getModel(modelId).then(fill);
    return node;
  }

  // (what it gives back ends when the paintjob, which is read from a file of its own, is on the vehicle)
  applyVehicleVisuals(m, o) {
    if (!m || !o) return null;
    let painted = null;
    const def = this.models.gd.models.get(o.model);
    const modelName = (def?.model || m.name || '').toLowerCase();

    const rgb1 = (o.color1 !== undefined && o.color1 >= 0) ? CAR_COLORS[o.color1 % CAR_COLORS.length] : [235, 235, 235];
    const rgb2 = (o.color2 !== undefined && o.color2 >= 0) ? CAR_COLORS[o.color2 % CAR_COLORS.length] : [110, 110, 120];

    const applyColorsToObj = (rootObj) => {
      if (!rootObj || (o.color1 === undefined && o.color2 === undefined)) return;
      rootObj.traverse(child => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? [...child.material] : [child.material];
        let changed = false;
        for (let i = 0; i < mats.length; i++) {
          const mat = mats[i];
          if (!mat || !mat.color) continue;
          const isPrimary = (mat.userData && mat.userData.carColor === 1) || (!mat.map && Math.round(mat.color.r * 255) >= 200 && Math.round(mat.color.g * 255) >= 200 && Math.round(mat.color.b * 255) >= 200);
          const isSecondary = (mat.userData && mat.userData.carColor === 2) || (!mat.map && Math.round(mat.color.r * 255) >= 100 && Math.round(mat.color.r * 255) <= 125 && Math.round(mat.color.g * 255) >= 100 && Math.round(mat.color.g * 255) <= 125);
          if (isPrimary && rgb1) {
            const cln = mat.clone();
            cln.userData = { ...mat.userData, carColor: 1 };
            cln.color.setRGB(rgb1[0] / 255, rgb1[1] / 255, rgb1[2] / 255);
            mats[i] = cln;
            changed = true;
          } else if (isSecondary && rgb2) {
            const cln = mat.clone();
            cln.userData = { ...mat.userData, carColor: 2 };
            cln.color.setRGB(rgb2[0] / 255, rgb2[1] / 255, rgb2[2] / 255);
            mats[i] = cln;
            changed = true;
          }
        }
        if (changed) child.material = Array.isArray(child.material) ? mats : mats[0];
      });
    };

    // 1. Removes previous components and restores the vehicle's original parts
    const toRemove = [];
    m.children.forEach(c => {
      if (c.userData?.isVehicleComp) toRemove.push(c);
      else c.visible = true;
    });
    toRemove.forEach(c => m.remove(c));

    // 2. Colors 1 and 2 on the chassis
    applyColorsToObj(m);

    // 3. Paintjob
    let paintjobTex = null;
    const applyPaintjobToObj = (rootObj, texInfo) => {
      if (!rootObj || !texInfo) return;
      rootObj.traverse(child => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? [...child.material] : [child.material];
        let changed = false;
        for (let i = 0; i < mats.length; i++) {
          if (mats[i]?.userData?.carColor === 1) {
            const cln = mats[i].clone();
            cln.map = texInfo.texture;
            cln.color.setRGB(1, 1, 1);
            cln.needsUpdate = true;
            mats[i] = cln;
            changed = true;
          }
        }
        if (changed) child.material = Array.isArray(child.material) ? mats : mats[0];
      });
    };

    if (def && o.paintjob !== undefined && o.paintjob !== null && o.paintjob >= 0) {
      const pjNum = o.paintjob + 1;
      const candidates = [
        `${modelName}${pjNum}body256`,
        `${modelName}${pjNum}remap`,
        `${modelName}remap${pjNum}`,
        `paintjob${pjNum}`
      ];
      // The paintjobs of the game are the files <model>1.txd, <model>2.txd and <model>3.txd (elegy1.txd...), each one with the texture that goes on the body
      painted = this.models.loadTxd(`${modelName}${pjNum}`).then(map => {
        let pj = null;
        for (const [name, info] of map) { if (/body|remap/i.test(name)) { pj = info; break; } pj = pj || info; }
        return pj;
      }).catch(() => null).then(async (pj) => {
        if (pj) return [new Map([['paintjob', pj]])];
        return this.models.txdChain(def.txd);
      }).then(chain => {
        let foundTex = null;
        if (chain.length === 1 && chain[0].has('paintjob')) foundTex = chain[0].get('paintjob');
        else for (const c of candidates) {
          for (const map of chain) {
            if (map.has(c)) { foundTex = map.get(c); break; }
          }
          if (foundTex) break;
        }
        if (foundTex) {
          paintjobTex = foundTex;
          applyPaintjobToObj(m, foundTex);
        }
      }).catch(() => {});
    }

    // 4. Tuning components (automatically attached to the correct DFF dummies)
    if (o.components && o.components.length) {
      const dummies = m.userData?.dummies || {};
      const hideVehicleFrames = (names) => {
        const set = new Set(names);
        m.children.forEach(c => {
          if (!c.userData?.isVehicleComp && set.has(c.userData?.frameName)) c.visible = false;
        });
      };

      const attachComp = (compObj, compId) => {
        if (!compObj) return;
        const compDef = this.models.gd.models.get(compId);
        const cName = (compDef?.model || compObj.name || '').toLowerCase();

        // Resets the component DFF's internal centering matrix to use the car dummy's local space
        compObj.children.forEach(cm => {
          cm.position.set(0, 0, 0);
          cm.rotation.set(0, 0, 0);
          cm.scale.set(1, 1, 1);
          cm.updateMatrix();
        });

        applyColorsToObj(compObj);
        if (paintjobTex) applyPaintjobToObj(compObj, paintjobTex);

        const markComp = (obj3d) => {
          obj3d.userData.isVehicleComp = true;
          obj3d.userData.compId = compId;
          obj3d.traverse(c => {
            c.userData.noPick = true;
            c.userData.uid = o.uid;
            c.userData.isVehicleComp = true;
          });
        };

        // Wheels: replaces all original wheels and instantiates on each wheel dummy with scale adjusted to the original diameter
        if (cName.startsWith('wheel_')) {
          let stockRadius = null;
          for (const c of m.children) {
            if (c.userData?.isStockWheel && c.geometry) {
              if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
              const bb = c.geometry.boundingBox;
              const diam = Math.max(Math.abs(bb.max.z - bb.min.z), Math.abs(bb.max.y - bb.min.y));
              if (diam > 0.15 && diam < 3.0) { stockRadius = diam / 2; break; }
            }
          }

          let compRadius = null;
          compObj.traverse(child => {
            if (child.isMesh && child.geometry && !compRadius) {
              if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
              const bb = child.geometry.boundingBox;
              const diam = Math.max(Math.abs(bb.max.z - bb.min.z), Math.abs(bb.max.y - bb.min.y));
              if (diam > 0.15) compRadius = diam / 2;
            }
          });

          const wheelScale = (stockRadius && compRadius && compRadius > 0) ? (stockRadius / compRadius) : 1.0;

          m.children.forEach(c => { if (c.userData?.isStockWheel) c.visible = false; });
          const wDummies = ['wheel_lf_dummy', 'wheel_rf_dummy', 'wheel_lb_dummy', 'wheel_rb_dummy', 'wheel_lm_dummy', 'wheel_rm_dummy'].filter(k => dummies[k]);
          for (const dKey of wDummies) {
            const wClone = compObj.clone(true);
            wClone.applyMatrix4(dummies[dKey]);
            if (wheelScale !== 1.0) {
              wClone.scale.multiplyScalar(wheelScale);
            }
            if (/_l/.test(dKey)) { wClone.scale.x *= -1; }
            wClone.updateMatrix();
            markComp(wClone);
            m.add(wClone);
          }
          return;
        }

        // Official table of GTA San Andreas side skirt pairs (Left -> Right)
        const SIDESKIRT_PAIRS = {
          1007: 1017, // Transfender: wg_l_b_ssk -> wg_r_b_ssk
          1026: 1027, // Sultan: wg_l_a_s -> wg_r_a_s
          1031: 1030, // Sultan: wg_l_c_s -> wg_r_c_s
          1036: 1040, // Elegy: wg_l_a_l -> wg_r_a_l
          1039: 1041, // Elegy: wg_l_c_l -> wg_r_c_l
          1042: 1099, // Broadway: wg_l_lr_br1 -> wg_r_lr_br1
          1047: 1051, // Flash: wg_l_a_f -> wg_r_a_f
          1048: 1052, // Flash: wg_l_c_f -> wg_r_c_f
          1056: 1062, // Stratum: wg_l_a_st -> wg_r_a_st
          1057: 1063, // Stratum: wg_l_c_st -> wg_r_c_st
          1069: 1071, // Jester: wg_l_a_j -> wg_r_a_j
          1070: 1072, // Jester: wg_l_c_j -> wg_r_c_j
          1090: 1094, // Uranus: wg_l_a_u -> wg_r_a_u
          1093: 1095, // Uranus: wg_l_c_u -> wg_r_c_u
          1108: 1107, // Blade: wg_l_lr_bl1 -> wg_r_lr_bl1
          1118: 1120, // Slamvan: wg_l_lr_slv1 -> wg_r_lr_slv1
          1119: 1121, // Slamvan: wg_l_lr_slv2 -> wg_r_lr_slv2
          1122: 1101, // Remington: wg_l_lr_rem1 -> wg_r_lr_rem1
          1106: 1124, // Remington: wg_l_lr_rem2 -> wg_r_lr_rem2
          1133: 1102, // Savanna: wg_l_lr_sv -> wg_r_lr_sv
          1134: 1137, // Tornado: wg_l_lr_t1 -> wg_r_lr_t1
        };

        // Side skirts (wg_l / wg_r): apply to both sides of the vehicle
        if (cName.startsWith('wg_l_') || cName.startsWith('wg_lr_') || cName.startsWith('wg_') || SIDESKIRT_PAIRS[compId]) {
          const leftMat = dummies['ug_wing_left'] || dummies['chassis'];
          if (leftMat) compObj.applyMatrix4(leftMat);
          markComp(compObj);
          m.add(compObj);

          // Right side of the side skirt: loads the corresponding native GTA SA model
          const rightCompId = SIDESKIRT_PAIRS[compId];
          const rightMat = dummies['ug_wing_right'];
          if (rightCompId && rightMat) {
            const attachRightMesh = (rObj) => {
              if (!rObj) return;
              rObj.children.forEach(cm => {
                cm.position.set(0, 0, 0);
                cm.rotation.set(0, 0, 0);
                cm.scale.set(1, 1, 1);
                cm.updateMatrix();
              });
              applyColorsToObj(rObj);
              if (paintjobTex) applyPaintjobToObj(rObj, paintjobTex);
              rObj.applyMatrix4(rightMat);
              markComp(rObj);
              m.add(rObj);
              if (this.selection.includes(o.uid)) this.refreshSelectionBoxes();
            };
            if (this.models.ready.has(rightCompId)) {
              attachRightMesh(this.models.instantiate(rightCompId));
            } else {
              this.models.getModel(rightCompId).then(() => {
                attachRightMesh(this.models.instantiate(rightCompId));
                if (this.selection.includes(o.uid)) this.refreshSelectionBoxes();
              }).catch(() => {});
            }
          } else if (rightMat) {
            const rClone = compObj.clone(true);
            rClone.applyMatrix4(rightMat);
            markComp(rClone);
            m.add(rClone);
            if (this.selection.includes(o.uid)) this.refreshSelectionBoxes();
          }
          return;
        } else if (cName.startsWith('wg_r_')) {
          const rightMat = dummies['ug_wing_right'] || dummies['chassis'];
          if (rightMat) compObj.applyMatrix4(rightMat);
          markComp(compObj);
          m.add(compObj);
          return;
        }

        let targetMat = null;
        if (cName.startsWith('fbmp_')) {
          hideVehicleFrames(['bump_front_ok']);
          targetMat = dummies['bump_front_dummy'] || dummies['bump_front_ok'];
        } else if (cName.startsWith('rbmp_')) {
          hideVehicleFrames(['bump_rear_ok']);
          targetMat = dummies['bump_rear_dummy'] || dummies['bump_rear_ok'];
        } else if (cName.startsWith('fbb_')) {
          targetMat = dummies['ug_frontbullbar'] || dummies['bump_front_dummy'];
        } else if (cName.startsWith('bbb_')) {
          targetMat = dummies['ug_backbullbar'] || dummies['bump_rear_dummy'];
        } else if (cName.startsWith('spl_')) {
          targetMat = dummies['ug_spoiler'] || dummies['boot_dummy'];
        } else if (cName.startsWith('rf_')) {
          targetMat = dummies['ug_roof'] || dummies['chassis'];
        } else if (cName.startsWith('nto_')) {
          targetMat = dummies['ug_nitro'] || dummies['chassis'];
        } else if (cName.startsWith('exh_')) {
          hideVehicleFrames(['exhaust_ok']);
          if (dummies['exhaust_ok']) {
            targetMat = dummies['exhaust_ok'];
          } else if (dummies['exhaust']) {
            targetMat = dummies['exhaust'].clone();
            if (cName.startsWith('exh_b_')) {
              const shift = new THREE.Matrix4().makeTranslation(0, 1.05, 0);
              targetMat.multiply(shift);
            }
          }
        } else if (cName.startsWith('bnt_lr_')) {
          hideVehicleFrames(['bonnet_ok']);
          targetMat = dummies['bonnet_dummy'] || dummies['ug_bonnet'];
        } else if (cName.startsWith('bnt_b_')) {
          targetMat = dummies['ug_bonnet'] || dummies['bonnet_dummy'];
        } else if (cName.startsWith('bntl_')) {
          targetMat = dummies['ug_bonnet_left'] || dummies['ug_bonnet'] || dummies['bonnet_dummy'];
        } else if (cName.startsWith('bntr_')) {
          targetMat = dummies['ug_bonnet_right'] || dummies['ug_bonnet'] || dummies['bonnet_dummy'];
        } else if (cName.startsWith('lgt_')) {
          targetMat = dummies['ug_lights'] || dummies['ug_frontbullbar'] || dummies['headlights'];
        } else if (cName.startsWith('misc_c_')) {
          hideVehicleFrames(['misc_c']);
          targetMat = dummies['misc_c'] || dummies['chassis'];
        }

        if (targetMat) {
          compObj.applyMatrix4(targetMat);
        }
        markComp(compObj);
        m.add(compObj);
      };

      for (const compId of o.components) {
        if (this.models.ready.has(compId)) {
          attachComp(this.models.instantiate(compId), compId);
        } else {
          this.models.getModel(compId).then(() => {
            attachComp(this.models.instantiate(compId), compId);
            this.refreshSelectionBoxes();
          }).catch(() => {});
        }
      }
    }
    return painted;
  }

  updateVehicleVisuals(uid) {
    const node = this.nodes.get(uid);
    const item = this.project?.find(uid);
    if (!node || !item) return;
    const m = node.children.find(c => c.name && !c.userData.missing && !c.userData.isVehicleComp) || node.children[0];
    if (m) this.applyVehicleVisuals(m, item);
    if (this.selection.includes(uid)) this.refreshSelectionBoxes();
  }

  // Hides from the map the buildings and procedural vegetation removed in the project
  updateHiddenWorld() {
    const hidden = new Set();
    for (const r of this.project.removed) {
      for (const inst of this.streamer.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.01), r.model)) hidden.add(inst.index);
    }
    this.streamer.setHidden(hidden);
    if (this.vegetation) {
      this.vegetation.setCleared(this.vegRemovable() ? this.project.vegRemoved : []);
      if (this.vegSelection.length) {
        const prev = this.vegSelection.length;
        this.vegSelection = this.vegSelection.filter(v => !this.vegetation.clearedKeys.has(v.triKey));
        if (this.vegSelection.length !== prev) this.emit('selection');
      }
    }
  }

  // ------------------------------------------------------------------ selection
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  on(type, fn) { const h = (e) => fn(e.detail, e); this.addEventListener(type, h); return () => this.removeEventListener(type, h); }

  select(uids, additive = false) {
    this.worldSelection = [];
    this.vegSelection = [];
    uids = uids.filter(u => {
      const p = this.findProjectOf(u);
      return p && p.find(u) && !this.isProjectReadonly(p);
    });
    // What the map list hides or locks is not selected (a new item of a hidden or locked category, a row of the list, a group...);
    // "Mover todo o projeto" takes everything
    const whole = !!this._selectWhole;
    const free = whole ? uids : uids.filter(u => !this.listBlocked(u));
    if (free.length < uids.length) this.emit('notice', { text: 'Itens escondidos ou travados na lista do mapa não são selecionados', kind: 'warn' });
    uids = free;
    this.wholeProject = whole;
    if (additive) {
      const set = new Set(this.selection);
      for (const u of uids) set.has(u) ? set.delete(u) : set.add(u);
      this.selection = [...set];
    } else this.selection = uids;
    this.carryReset();
    this.fixMatSel();
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.emit('selection');
  }

  selectWorld(insts, additive = false) {
    this.selection = [];
    this.wholeProject = false;
    this.vegSelection = [];
    insts = Array.isArray(insts) ? insts : [insts];
    if (additive) {
      const cur = [...this.worldSelection];
      for (const inst of insts) {
        const idx = cur.findIndex(i => i.index === inst.index);
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(inst);
      }
      this.worldSelection = cur;
    } else {
      this.worldSelection = [...insts];
    }
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.emit('selection');
  }

  selectVeg(items, additive = false) {
    this.selection = [];
    this.wholeProject = false;
    this.worldSelection = [];
    items = Array.isArray(items) ? items : [items];
    if (additive) {
      const cur = [...this.vegSelection];
      for (const item of items) {
        const idx = cur.findIndex(v => v.selId === item.selId);
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(item);
      }
      this.vegSelection = cur;
    } else {
      this.vegSelection = [...items];
    }
    this.fixMatSel();
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.emit('selection');
  }

  clearSelection() {
    this.selection = [];
    this.wholeProject = false;
    this.carryReset();
    this.worldSelection = [];
    this.vegSelection = [];
    this.fixMatSel();
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.emit('selection');
  }

  // The uids selected together with this one: every member of its group (other = true, Alt held: only it). The pieces of a construction and its
  // furniture are the other way around: a click takes one, to be changed by itself, and Alt + click all of them (the construction with its furniture)
  groupOf(uid, other = false) {
    const p = this.findProjectOf(uid);
    const g = p?.find(uid)?.group;
    if (!g?.id || !!other !== looseGroup(p, g)) return [uid];
    const furn = furnitureOf(p, g);
    return p.objects.filter(o => o.group?.id === g.id || (furn && o.group?.id === furn)).map(o => o.uid);
  }

  selectedItems() { return this.selection.map(u => { const p = this.findProjectOf(u); return { uid: u, kind: p.kindOf(u), item: p.find(u), project: p }; }).filter(s => s.item); }

  kindOf(uid) {
    const p = this.findProjectOf(uid);
    return p ? p.kindOf(uid) : (this.project?.kindOf(uid) || null);
  }

  attachGizmo() {
    if (this.externalGizmo?.hold) return;                 // a stop of a route has it (ui/routeView.js), with the object still selected
    // while measuring the clicks are only for the tape: the manipulator goes away and comes back when the measuring ends
    // (the same during the preview of a NPC, which moves the NPC and its vehicle: holdGizmo, given by npcOverlay.js)
    if (!this.selection.length || this.placing || this.measuring || this.holdGizmo || this.mode === 'texture') { this.tc.detach(); this.updateSlotHighlight(); return; }
    if (this.dragging) return;
    const items = this.selectedItems();
    if (!items.length) { this.tc.detach(); return; }

    if (items.length === 1) {
      const node = this.nodes.get(items[0].uid);
      if (node) {
        this.pivot.position.copy(effectCenter(node) || node.position);   // an emitter is moved and turned by its effect, not by its origin under it
        if (items[0].kind === 'pickups') this.pivot.quaternion.copy(quatOfItem(items[0].item, 'pickups'));   // (its node spins as in the game)
        else this.pivot.quaternion.copy(node.quaternion);
      } else {
        this.pivot.position.set(items[0].item.x, items[0].item.y, items[0].item.z);
        this.pivot.rotation.copy(eulerFromItem(items[0].item, items[0].kind));
      }
    } else {
      const c = new THREE.Vector3();
      for (const s of items) {
        const node = this.nodes.get(s.uid);
        if (node) c.add(node.position);
        else c.add(new THREE.Vector3(s.item.x, s.item.y, s.item.z));
      }
      c.divideScalar(items.length);
      this.pivot.position.copy(c);
      this.pivot.rotation.set(0, 0, 0, 'ZXY');
    }
    // The turning point chosen in the editing tools (the middle or the base of the selection, or a picked point)
    const chosenPivot = this.turningPoint(items);
    if (chosenPivot) this.pivot.position.copy(chosenPivot);

    this.pivot.updateMatrixWorld(true);
    this._gizmoHome = this.pivot.position.clone();      // the true center of the selection (the rotation turns around it even when the manipulator follows the camera)
    this.tc.attach(this.pivot);
    this.tc.setMode(this.mode);
    this.tc.setSpace(this.mode === 'rotate' && items.length === 1 ? this.space : this.space);
    const onlyYaw = items.every(s => s.kind === 'areas' || s.kind === 'bounds' || s.kind === 'vehicles' || s.kind === 'actors' || s.kind === 'labels' || s.kind === 'pickups' || s.kind === 'checkpoints' || s.kind === 'mapIcons' || s.kind === 'spawns');
    this.tc.showX = !(this.mode === 'rotate' && onlyYaw);
    this.tc.showY = !(this.mode === 'rotate' && onlyYaw);
    this.tc.showZ = true;
    this.tc.enabled = !this.directDragging; // during click and drag the manipulator stays still
    this.gizmo.visible = true;
    this.applySnap();
    this.followCameraGizmo(true);     // when it follows the camera it goes straight there, without passing by the middle of the selection
  }

  setMode(mode) {
    this.mode = mode;
    this.fixMatSel();
    this.attachGizmo();
    this.updateSlotHighlight();
    this.emit('mode');
    this.emit('slot');
  }
  setSpace(space) { this.space = space; this.attachGizmo(); this.emit('mode'); }
  setSnap(s) { Object.assign(this.snap, s); this.applySnap(); this.emit('mode'); }
  // Gizmo speed: from 0.001 to 10.0 (default 1.0) for movement and rotation
  setTransformSpeed(speeds) {
    if (speeds.move !== undefined) {
      this.transformSpeed.move = clampTransformSpeed(speeds.move);
      if (this.tc) this.tc.translationSpeed = this.transformSpeed.move;
    }
    if (speeds.rotate !== undefined) {
      this.transformSpeed.rotate = clampTransformSpeed(speeds.rotate);
      if (this.tc) this.tc.rotationSpeed = this.transformSpeed.rotate;
    }
    if (this.tc) this.applySnap();
  }
  // pickable: only what a click could take (Ctrl+A leaves out what the map list hides or locks; moving the whole project does not)
  selectAll(focus = false, pickable = false) {
    this.syncAll();
    let all = [
      ...this.project.objects,
      ...this.project.vehicles,
      ...(this.project.actors || []),
      ...(this.project.labels || []),
      ...(this.project.pickups || []),
      ...(this.project.checkpoints || []),
      ...(this.project.mapIcons || []),
      ...(this.project.spawns || []),
      ...(this.project.areas || []),
      ...(this.project.bounds || []),
    ].map(o => o.uid);
    if (pickable) all = all.filter(u => !this.listBlocked(u));
    if (all.length) {
      this.mode = 'translate';
      this._selectWhole = !pickable;
      try { this.select(all); } finally { this._selectWhole = false; }
      this.setMode('translate');
      this.attachGizmo();
      this.emit('mode');
      if (focus) this.focusGizmo();
    }
  }
  resetRotationSelection() {
    const items = this.selectedItems();
    if (!items.length) return;
    this.carryReset();                                                // (each item turns by itself: nothing goes with them)
    const byProject = new Map();
    for (const s of items) {
      const p = this.findProjectOf(s.uid);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(s);
    }
    for (const [p, pItems] of byProject.entries()) {
      p.updateItems('Resetar rotação', pItems.map(s => s.uid), (o) => {
        if ('rx' in o) { o.rx = 0; o.ry = 0; o.rz = 0; }
        else if ('rz' in o) { o.rz = 0; }
        if (!o.attach?.to) return;
        if (this.selection.includes(o.attach.to)) { o.attach.rx = 0; o.attach.ry = 0; o.attach.rz = 0; }   // (what it hangs on turns too)
        else this.attachFromItem(o);
      });
    }
    this.attachGizmo();
    this.refreshSelectionBoxes();
  }
  // With the speed below 1 the step of the grid gets smaller with it: with the whole step the mouse had to go a long way before the item started to move
  applySnap() {
    const { move = 1, rotate = 1 } = this.transformSpeed || {};
    this.tc.setTranslationSnap(this.snap.enabled ? this.snap.move * Math.min(1, move) : null);
    this.tc.setRotationSnap(this.snap.enabled ? this.snap.rotate * Math.min(1, rotate) * D2R : null);
    this.tc.showXZ = this.tc.showYZ = !this.snap.ground;             // (following the ground only the arrow that goes up and down changes the height)
  }

  // The items tied to this one by an attachment (what it is attached to, what is attached to it and the others on the same parent): they go together, so
  // it never snaps to them
  attachedFamily(uid) {
    const to = this.findProjectOf(uid)?.find(uid)?.attach?.to || uid;
    const out = new Set([this.nodes.get(to), ...(this.attachedMap().get(to) || []), ...(this.attachedMap().get(uid) || [])]);
    out.delete(undefined);
    return out;
  }

  // The place where a piece of the category "Pistas, rampas e estradas" joins the nearest one (see roadSnap.js), or null
  roadSnapFor(uid, node, kind) {
    if (kind === 'vehicles') return this.altDown ? null : this.railSnapFor(uid, node);
    if (this.snap.roads === false || this.altDown || kind !== 'objects') return null;
    const item = this.findProjectOf(uid)?.find(uid);
    if (!item || !isRoadSnappable(item.model) || item.attach?.to) return null;
    const e = new THREE.Euler().setFromQuaternion(node.quaternion, 'ZXY');
    const p = { uid, model: item.model, x: node.position.x, y: node.position.y, z: node.position.z, rx: e.x * R2D, ry: e.y * R2D, rz: e.z * R2D };
    return roadSnap(p, this.project.objects || [], this.snap.roadDist || 8, (id) => warmRoad(this.models, [id]));
  }

  // A train or a carriage near a rail of the game goes onto it, turned along it (see trains.js): { pos, quat, rot } or null
  railSnapFor(uid, node) {
    const item = this.findProjectOf(uid)?.find(uid);
    if (!item || !isRailModel(item.model) || item.attach?.to) return null;
    const box = getLocalBox(node);
    const e = new THREE.Euler().setFromQuaternion(node.quaternion, 'ZXY');
    const r = railPose(item.model, node.position.x, node.position.y, node.position.z + box.min.z, e.z * R2D, undefined, -box.min.z);
    if (!r) return null;
    return { pos: new THREE.Vector3(r.x, r.y, r.z - box.min.z), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, r.rz * D2R, 'ZXY')), rot: [0, 0, r.rz] };
  }

  // The manipulator slides over the selected object to where the camera is pointing (the place where the line of sight enters the object, or the nearest
  // place of the object to that line when it misses it), without leaving the object (the limits are its edges), and its size follows the distance: the
  // nearer the camera, the smaller it is, so it fits on the screen. It never goes nearer to the camera than GIZMO_MIN_DIST nor gets smaller than
  // GIZMO_MIN_SIZE, so it does not leave the screen. Also to rotate (the rotation still turns around the middle of the object)
  // snap: goes straight to the place (after the gizmo is attached again), instead of sliding there
  followCameraGizmo(snap = false) {
    if (this.dragging || this.externalGizmo) return;
    const items = this.selection.length && !this.placing && this.gizmo.visible && this.tc.object === this.pivot ? this.selectedItems() : [];
    // pickups are left out: the gizmo stays at the middle of the selection. To rotate around a chosen turning point
    // (centre, base or a picked point), the gizmo stays on that point, so its rings show what the selection turns around
    const onPivot = this.mode === 'rotate' && items.length && this.pivotOverride?.(items);
    if (!this.gizmoToCamera || !items.length || onPivot || items.some(s => s.kind === 'pickups') || (this.mode !== 'translate' && this.mode !== 'rotate')) {
      if (this._camShifted) { this._camShifted = false; this._gizmoSize = 0.9; this.tc.setSize(0.9); this.attachGizmo(); }
      return;
    }
    const cam = this.vp.camera.position;
    const dir = this.vp.camera.getWorldDirection(new THREE.Vector3());
    const box = new THREE.Box3(), corner = this._corner ||= new THREE.Vector3();
    let target = null, radius = 1;
    // the place of a box (in the space of the box) that the line of sight points to
    const aim = (lb, o, d) => {
      const hit = new THREE.Ray(o, d).intersectBox(lb, new THREE.Vector3());
      if (hit) return hit;
      const t = Math.max(0, lb.getCenter(new THREE.Vector3()).sub(o).dot(d));
      return o.clone().addScaledVector(d, t).clamp(lb.min, lb.max);
    };
    if (items.length === 1) {
      const node = this.nodes.get(items[0].uid);
      const lb = node && getLocalBox(node);
      if (lb) {
        const o = node.worldToLocal(cam.clone());
        const d = node.worldToLocal(cam.clone().add(dir)).sub(o).normalize();
        target = node.localToWorld(aim(lb, o, d));
        radius = lb.getSize(new THREE.Vector3()).length() / 2;
      }
    } else {
      for (const s of items) {
        const node = this.nodes.get(s.uid);
        const lb = node && getLocalBox(node);
        if (!lb) continue;
        for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) for (const z of [lb.min.z, lb.max.z]) box.expandByPoint(node.localToWorld(corner.set(x, y, z)));
      }
      if (!box.isEmpty()) { target = aim(box, cam.clone(), dir); radius = box.getSize(new THREE.Vector3()).length() / 2; }
    }
    if (!target) return;
    // never nearer than the minimum (the camera inside the object, or touching it): the point goes forward along the line of sight
    if (cam.distanceTo(target) < GIZMO_MIN_DIST) target = cam.clone().addScaledVector(dir, GIZMO_MIN_DIST);
    if (snap) this.pivot.position.copy(target); else this.pivot.position.lerp(target, 0.4);
    this.pivot.updateMatrixWorld(true);
    this._camShifted = true;
    // the size is the normal one (the manipulator keeps its size on the screen as the camera moves, as it does when it does not follow the camera); only
    // when the camera is very near it gets smaller, down to the minimum, so that it does not fill the screen
    const dist = cam.distanceTo(this.pivot.position);
    const size = 0.9 * Math.max(GIZMO_MIN_SIZE, Math.min(1, dist / GIZMO_FULL_DIST));
    if (this._gizmoSize === undefined || Math.abs(size - this._gizmoSize) > 0.01) { this._gizmoSize = size; this.tc.setSize(size); }
  }

  beginDrag() {
    this.dragging = true;
    if (this.externalGizmo) { this.dragStart = null; return; }   // something else has the manipulator: the selection stays
    const items = this.selectedItems();
    this.dragStart = {
      ground: this.snap.ground && this.mode === 'translate' ? new GroundDrag(this, items.map(s => startOf(this, s))) : null,
      pivotPos: this.mode === 'rotate' && this._gizmoHome ? this._gizmoHome.clone() : this.pivot.position.clone(),
      pivotQuat: this.pivot.quaternion.clone(),
      states: this.selection.map(u => this.findProjectOf(u).snapshot(u)),
      nodes: items.map(s => {
        const node = this.nodes.get(s.uid);
        return {
          uid: s.uid,
          kind: s.kind,
          pos: node ? node.position.clone() : new THREE.Vector3(s.item.x, s.item.y, s.item.z),
          quat: node ? node.quaternion.clone() : new THREE.Quaternion().setFromEuler(eulerFromItem(s.item, s.kind)),
          rot: [s.item.rx || 0, s.item.ry || 0, s.item.rz || 0],                                   // for when a road snap is let go of
        };
      }),
    };
  }

  onGizmoChange() {
    if (!this.dragStart) return;
    this.pivot.updateMatrixWorld(true);
    const C = this.dragStart.pivotPos;

    if (this.mode === 'rotate') {
      // Joint rigid rotation around the common center C
      const Q = this.pivot.quaternion.clone().multiply(this.dragStart.pivotQuat.clone().invert());

      for (const { uid, kind, pos, quat } of this.dragStart.nodes) {
        const node = this.nodes.get(uid);
        if (!node) continue;
        const offset = pos.clone().sub(C).applyQuaternion(Q);
        node.position.copy(C).add(offset);
        node.quaternion.copy(Q).multiply(quat);
        node.scale.set(1, 1, 1);
        node.updateMatrixWorld(true);

        const item = this.findProjectOf(uid).find(uid);
        if (item) {
          item.x = round(node.position.x); item.y = round(node.position.y); item.z = round(node.position.z);
          const e = new THREE.Euler().setFromQuaternion(node.quaternion, 'ZXY');
          if (kind === 'bounds') { /* never turned */ } else if (kind === 'areas' || kind === 'vehicles' || kind === 'actors' || kind === 'labels' || kind === 'pickups' || kind === 'checkpoints' || kind === 'mapIcons' || kind === 'spawns') item.rz = normDeg(e.z * R2D, item.rz);
          else { item.rx = normDeg(e.x * R2D, item.rx); item.ry = normDeg(e.y * R2D, item.ry); item.rz = normDeg(e.z * R2D, item.rz); }
        }
      }
    } else {
      // Joint movement preserving relative distances
      const dPos = this.pivot.position.clone().sub(C);
      // (an arrow that points almost to the camera would take it kilometres away with a small move of the mouse)
      const reach = Math.max(40, this.vp.camera.position.distanceTo(C) * 4);
      if (dPos.length() > reach) { dPos.setLength(reach); this.pivot.position.copy(C).add(dPos); }
      // Along the ground (the height is set by hand only with the arrow that goes up and down)
      const ground = this.dragStart.ground?.ok && !/Z/.test(this.tc.axis || '') ? this.dragStart.ground : null;
      if (ground) { ground.move(dPos.x, dPos.y); this.tc._gizmo.liftZ = ground.climbed; }

      for (const start of this.dragStart.nodes) {
        const { uid, kind, pos, quat } = start;
        const node = this.nodes.get(uid);
        if (!node) continue;
        if (!ground) {
          node.position.copy(pos).add(dPos);
          node.quaternion.copy(quat);
        }
        node.scale.set(1, 1, 1);
        node.updateMatrixWorld(true);

        // Automatic snap of tracks, ramps and roads: the piece goes to the place where it joins the nearest one (position and rotation)
        let roadHit = null;
        if (this.mode === 'translate' && this.selection.length === 1) {
          roadHit = this.roadSnapFor(uid, node, kind);
          const it = this.findProjectOf(uid)?.find(uid);
          if (roadHit) {
            node.position.copy(roadHit.pos);
            node.quaternion.copy(roadHit.quat);
            node.updateMatrixWorld(true);
            if (it) { it.rx = normDeg(roadHit.rot[0], it.rx); it.ry = normDeg(roadHit.rot[1], it.ry); it.rz = normDeg(roadHit.rot[2], it.rz); }
            start.roaded = true;
          } else if (start.roaded && it && !ground) {
            it.rx = start.rot[0]; it.ry = start.rot[1]; it.rz = start.rot[2];                      // let go: the rotation it had
            start.roaded = false;
          }
        }

        // Magnetic snap to edges of nearby objects
        if (!roadHit && this.mode === 'translate' && this.snap.magnetic && this.selection.length === 1) {
          const itemAttached = this.findProjectOf(uid)?.find(uid);
          if (!itemAttached?.attach || !itemAttached.attach.to) {
            const family = this.attachedFamily(uid);
            const candidates = [...this.nodes.values()].filter(n => n !== node && n.visible && !family.has(n));
            const snapDelta = findMagneticSnap(node, candidates, this.snap.magDist || 0.8);
            if (snapDelta) {
              if (ground) snapDelta.z = 0;                                                        // (it stays on the ground)
              node.position.add(snapDelta);
              node.updateMatrixWorld(true);
            }
          }
        }

        // The spawn point sticks to a surface it touches (its ring is where the feet are), see stickToSurface
        if (kind === 'spawns' && this.selection.length === 1) {
          const gz = stickToSurface(this, node.position.x, node.position.y, node.position.z, node);
          if (gz !== null) { node.position.z = gz; node.updateMatrixWorld(true); }
        }

        const item = this.findProjectOf(uid).find(uid);
        if (item) {
          item.x = round(node.position.x); item.y = round(node.position.y); item.z = round(node.position.z);
        }
      }
    }

    // If the manipulated object is attached (attach), computes the new relative offsets in real time
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      const it = p?.find(u);
      if (it && it.attach && it.attach.to) this.attachFromItem(it);
    }

    this.updateAttachedChildren();
    this.refreshSelectionBoxes(true);
    this.vp.requestRender();
    if (this.selection.some(u => this.kindOf(u) === 'checkpoints')) {
      this.refreshCheckpointsChain();
    }
    this.emit('live');
  }

  refreshCheckpointsChain() {
    const projects = [this.project, ...(this.extraProjects ? [...this.extraProjects.values()].map(e => e.project) : [])];
    for (const p of projects) {
      if (p.checkpoints && p.checkpoints.length) {
        this.updateRouteAir(p);
        updateRaceCheckpointsChain(p.checkpoints, p.races);
        for (const cp of p.checkpoints) {
          const node = this.nodes.get(cp.uid);
          // a race point whose type changed (ground or air, the finish moved) is made again; the others only turn the arrow
          if (node && cp.route && node.userData.rType !== cp.type) this.syncOne(p, 'checkpoints', cp);
          else if (node) refreshCheckpointVisual(node, cp);
        }
      }
    }
    this.emit('routes');
  }

  // What the points of the races are on automatic: in the air, on the water or on the ground, by what is under them (see autoKind). Only the
  // points that moved are looked at again; with nothing under a point (the map not loaded there) it stays as it was.
  updateRouteAir(p) {
    if (!p.races?.length) return;
    this._airSeen ||= new WeakMap();
    const water = hasWater() ? 'w' : '';
    for (const cp of p.checkpoints) {
      if (!cp.route) continue;
      const key = `${cp.x},${cp.y},${cp.z}${water}`;
      if (this._airSeen.get(cp) === key) continue;
      const k = autoKind(cp.x, cp.y, cp.z);
      if (!k) continue;
      this._airSeen.set(cp, key);
      cp.airAuto = k.air; cp.waterAuto = k.water;
    }
  }

  endDrag() {
    this.dragging = false;
    if (!this.dragStart) return;
    const byProject = new Map();
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(u);
    }
    const beforeMap = new Map();
    for (const s of this.dragStart.states) beforeMap.set(s.uid, s);
    for (const [p, uids] of byProject.entries()) {
      const before = uids.map(u => beforeMap.get(u)).filter(Boolean);
      const after = uids.map(u => p.snapshot(u));
      p.record(this.mode === 'rotate' ? 'Girar' : 'Mover', before, after);
    }
    if (this.selection.some(u => this.kindOf(u) === 'checkpoints')) {
      this.refreshCheckpointsChain();
    }
    this.dragStart = null;
    this.attachGizmo();
  }

  // Joint rotation via the Inspector panel around the common center
  rotateSelectionTogether(rxDeg, ryDeg, rzDeg) {
    const items = this.selectedItems();
    if (!items.length) return;
    const c = new THREE.Vector3();
    for (const s of items) c.add(new THREE.Vector3(s.item.x, s.item.y, s.item.z));
    c.divideScalar(items.length);
    const chosenPivot = this.turningPoint(items);
    if (chosenPivot) c.copy(chosenPivot);

    const deltaEuler = new THREE.Euler(rxDeg * D2R, ryDeg * D2R, rzDeg * D2R, 'ZXY');
    const Q = new THREE.Quaternion().setFromEuler(deltaEuler);

    const before = items.map(s => s.project.snapshot(s.uid));
    for (const s of items) {
      const node = this.nodes.get(s.uid);
      if (!node) continue;
      const offset = node.position.clone().sub(c).applyQuaternion(Q);
      node.position.copy(c).add(offset);
      node.quaternion.premultiply(Q);              // a turn of the whole set: around the world axes, like the offset above (not the axes of each object)
      node.updateMatrixWorld(true);

      s.item.x = round(node.position.x); s.item.y = round(node.position.y); s.item.z = round(node.position.z);
      const e = new THREE.Euler().setFromQuaternion(node.quaternion, 'ZXY');
      if (s.kind === 'bounds') { /* never turned */ } else if (s.kind === 'areas' || s.kind === 'vehicles' || s.kind === 'actors' || s.kind === 'labels' || s.kind === 'pickups' || s.kind === 'checkpoints' || s.kind === 'mapIcons' || s.kind === 'spawns') s.item.rz = normDeg(e.z * R2D, s.item.rz);
      else { s.item.rx = normDeg(e.x * R2D, s.item.rx); s.item.ry = normDeg(e.y * R2D, s.item.ry); s.item.rz = normDeg(e.z * R2D, s.item.rz); }
    }
    for (const s of items) if (s.item.attach?.to) this.attachFromItem(s.item);
    this.updateAttachedChildren();
    this.attachGizmo();
    this.refreshSelectionBoxes();
    this.recordSnaps(items.length > 1 ? `Girar ${items.length} itens` : 'Girar', before);
    this.emit('change');
  }

  // The turning point chosen in the editing tools for these items (the middle or the base of their box, or a picked
  // point), or null for the usual one. While a point is held (an arrow or a field being dragged), that same point is
  // kept, so it does not wander as the selection turns (the base of a box changes when it tilts)
  turningPoint(items = this.selectedItems()) {
    if (this._heldTurningPoint) return this._heldTurningPoint.clone();
    return this.pivotOverride?.(items) || null;
  }

  holdTurningPoint(on) {
    this._heldTurningPoint = null;
    if (on) this._heldTurningPoint = this.pivotOverride?.(this.selectedItems()) || null;
  }

  // Gives an item new angles (rot: any of rx, ry, rz in degrees; vehicles, NPCs and the like only take rz). With a
  // turning point the item turns around it, so its place moves too; without one it turns where it is. Only the values
  // change: the caller records the undo step and updates the 3D
  turnItemTo(o, kind, rot, pivot = null) {
    const before = quatOfItem(o, kind);
    if (kind === 'bounds') return;
    const yawOnly = ['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas'].includes(kind);
    for (const k of ['rx', 'ry', 'rz']) if (rot[k] !== undefined && (k === 'rz' || !yawOnly)) o[k] = keepDeg(rot[k]);
    if (o.attach?.to) this.attachFromItem(o);
    if (!pivot || o.attach?.to || !Number.isFinite(o.x)) return;
    const Q = quatOfItem(o, kind).multiply(before.invert());
    const p = new THREE.Vector3(o.x, o.y, o.z).sub(pivot).applyQuaternion(Q).add(pivot);
    o.x = round(p.x); o.y = round(p.y); o.z = round(p.z);
  }

  // An attached item got a new place or new angles in the world: the offsets from what it is attached to are found again from them
  attachFromItem(o) {
    const parent = this.nodes.get(o.attach?.to);
    if (!parent || !Number.isFinite(o.x)) return;
    const a = o.attach;
    const inv = parent.quaternion.clone().invert();
    const pos = new THREE.Vector3(o.x, o.y, o.z).sub(parent.position).applyQuaternion(inv);
    a.ox = round(pos.x); a.oy = round(pos.y); a.oz = round(pos.z);
    const q = quatOfItem(o);
    if (a.type === 'vehicle' || a.syncRot !== 0) q.premultiply(inv);                      // (without SyncRotation the angles do not follow the parent)
    if (sameTurn(q, attachQuat(a))) return;
    const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
    a.rx = normDeg(e.x * R2D, a.rx); a.ry = normDeg(e.y * R2D, a.ry); a.rz = normDeg(e.z * R2D, a.rz);
  }

  // An attached item moved by its own numbers keeps the new place (else the attachment puts it back), unless what it hangs on moves with it
  keepAttached(o) { if (o.attach?.to && !this.selection.includes(o.attach.to)) this.attachFromItem(o); }

  // Object attachment (AttachObjectToObject / AttachObjectToVehicle)
  updateAttachedChildren() {
    if (!this.project) return;
    const projects = [this.project, ...(this.extraProjects ? [...this.extraProjects.values()].map(e => e.project) : [])];
    for (const p of projects) {
      for (const obj of (p.objects || [])) {
        if (!obj.attach || !obj.attach.to) continue;
        // If the child is being manipulated directly by the gizmo, preserves its world position
        if (this.dragging && this.selection.includes(obj.uid)) continue;
        const parentNode = this.nodes.get(obj.attach.to);
        const childNode = this.nodes.get(obj.uid);
        if (!parentNode || !childNode) continue;
        const offsetPos = new THREE.Vector3(obj.attach.ox || 0, obj.attach.oy || 0, obj.attach.oz || 0);
        const offsetQuat = attachQuat(obj.attach);

        const childWorldPos = offsetPos.clone().applyQuaternion(parentNode.quaternion).add(parentNode.position);
        childNode.position.copy(childWorldPos);
        if (obj.attach.type === 'vehicle' || obj.attach.syncRot !== 0) {
          childNode.quaternion.copy(parentNode.quaternion).multiply(offsetQuat);
        } else {
          childNode.quaternion.copy(offsetQuat);
        }
        childNode.updateMatrixWorld(true);
        obj.x = round(childNode.position.x);
        obj.y = round(childNode.position.y);
        obj.z = round(childNode.position.z);
        if (sameTurn(childNode.quaternion, quatOfItem(obj))) continue;                    // the same angle written in another way: what the user sees in the fields stays
        const e = new THREE.Euler().setFromQuaternion(childNode.quaternion, 'ZXY');
        obj.rx = normDeg(e.x * R2D, obj.rx); obj.ry = normDeg(e.y * R2D, obj.ry); obj.rz = normDeg(e.z * R2D, obj.rz);
      }
      // (an area goes with its item without turning with it: only its place turns around the item, as in the Streamer)
      for (const a of p.areas || []) {
        if (!a.attach?.to || (this.dragging && this.selection.includes(a.uid))) continue;
        const parent = this.nodes.get(a.attach.to), node = this.nodes.get(a.uid);
        if (!parent || !node) continue;
        node.position.set(a.attach.ox || 0, a.attach.oy || 0, a.attach.oz || 0).applyQuaternion(parent.quaternion).add(parent.position);
        node.updateMatrixWorld(true);
        a.x = round(node.position.x); a.y = round(node.position.y); a.z = round(node.position.z);
      }
    }
  }

  calculateRelativeAttachOffset(childUid, parentUid) {
    const parentNode = this.nodes.get(parentUid);
    const childNode = this.nodes.get(childUid);
    if (!parentNode || !childNode) return null;
    parentNode.updateMatrixWorld(true);
    childNode.updateMatrixWorld(true);
    const invParentQuat = parentNode.quaternion.clone().invert();
    const relPos = childNode.position.clone().sub(parentNode.position).applyQuaternion(invParentQuat);
    const relQuat = invParentQuat.clone().multiply(childNode.quaternion);
    const relEuler = new THREE.Euler().setFromQuaternion(relQuat, 'ZXY');
    return {
      ox: round(relPos.x),
      oy: round(relPos.y),
      oz: round(relPos.z),
      rx: normDeg(relEuler.x * R2D),
      ry: normDeg(relEuler.y * R2D),
      rz: normDeg(relEuler.z * R2D),
    };
  }

  // Real-time test of MoveObject / MoveDynamicObject (runs exactly once)
  testMoveObject(uid) {
    this.stopMoveObject(uid);
    const obj = this.project.find(uid);
    const node = this.nodes.get(uid);
    if (!obj || !obj.move || !node) return;

    // Resets to the object's starting point
    node.position.set(obj.x, obj.y, obj.z);
    const startRot = new THREE.Euler((obj.rx || 0) * D2R, (obj.ry || 0) * D2R, (obj.rz || 0) * D2R, 'ZXY');
    node.quaternion.setFromEuler(startRot);
    node.updateMatrixWorld(true);

    const startPos = new THREE.Vector3(obj.x, obj.y, obj.z);
    const targetPos = new THREE.Vector3(obj.move.targetX, obj.move.targetY, obj.move.targetZ);
    const dist = startPos.distanceTo(targetPos);
    const speed = Math.max(0.1, obj.move.speed || 3.0);
    const duration = Math.max(50, (dist / speed) * 1000);

    const startQuat = new THREE.Quaternion().setFromEuler(startRot);
    const hasRot = (obj.move.targetRx !== -1000 || obj.move.targetRy !== -1000 || obj.move.targetRz !== -1000);
    const targetRot = new THREE.Euler(
      (obj.move.targetRx !== -1000 ? obj.move.targetRx : obj.rx) * D2R,
      (obj.move.targetRy !== -1000 ? obj.move.targetRy : obj.ry) * D2R,
      (obj.move.targetRz !== -1000 ? obj.move.targetRz : obj.rz) * D2R,
      'ZXY'
    );
    const targetQuat = new THREE.Quaternion().setFromEuler(targetRot);

    let startTime = clockNow();         // (the clock of the map: a video being made has its own, world/clock.js)
    if (!this.activeMoveAnims) this.activeMoveAnims = new Map();

    const loop = () => {
      let elapsed = clockNow() - startTime;
      let t = Math.min(1, elapsed / duration);

      node.position.lerpVectors(startPos, targetPos, t);
      if (hasRot) node.quaternion.slerpQuaternions(startQuat, targetQuat, t);
      node.updateMatrixWorld(true);
      this.refreshSelectionBoxes(true);
      this.updateAttachedChildren();

      if (t >= 1) {
        this.activeMoveAnims.delete(uid);
        if (this.selection.includes(uid)) {
          this.pivot.position.copy(node.position);
          this.pivot.quaternion.copy(node.quaternion);
          this.pivot.updateMatrixWorld(true);
          this.attachGizmo();
        }
        this.emit('move-ended', { uid });
      } else {
        this.activeMoveAnims.set(uid, requestAnimationFrame(loop));
      }
    };

    this.activeMoveAnims.set(uid, requestAnimationFrame(loop));
    this.emit('move-started', { uid });
  }

  // Real-time test of a gate: opens, waits the close delay and closes. on.moveStart / on.moveEnd play its sound.
  testGate(uid, on = {}) {
    this.stopMoveObject(uid);
    const obj = this.project.find(uid);
    const node = this.nodes.get(uid);
    if (!obj || !obj.gate || !node) return;
    if (!this.activeMoveAnims) this.activeMoveAnims = new Map();
    const g = obj.gate;
    const place = (t) => {
      const p = gatePose(obj, t);
      node.position.set(p.x, p.y, p.z);
      node.quaternion.setFromEuler(new THREE.Euler(p.rx * D2R, p.ry * D2R, p.rz * D2R, 'ZXY'));
      node.updateMatrixWorld(true);
      this.refreshSelectionBoxes(true);
      this.updateAttachedChildren();
    };
    // phases: opening, open (waiting), closing
    const phases = [[0, 1, g.time], [1, 1, g.closeDelay], [1, 0, g.time]];
    let k = 0, start = clockNow();
    on.moveStart?.(uid);
    place(0);
    const loop = () => {
      const now = clockNow();
      const [a, b, dur] = phases[k];
      const t = dur > 0 ? Math.min(1, (now - start) / dur) : 1;
      place(a + (b - a) * t);
      if (t >= 1) {
        if (a !== b) on.moveEnd?.(uid);
        k++;
        start = now;
        if (k < phases.length && phases[k][0] !== phases[k][1]) on.moveStart?.(uid);
      }
      if (k >= phases.length) {
        this.activeMoveAnims.delete(uid);
        this.stopMoveObject(uid);
        this.emit('move-ended', { uid });
        return;
      }
      this.activeMoveAnims.set(uid, requestAnimationFrame(loop));
    };
    this.activeMoveAnims.set(uid, requestAnimationFrame(loop));
    this.emit('move-started', { uid });
  }

  stopMoveObject(uid) {
    if (this.activeMoveAnims && this.activeMoveAnims.has(uid)) {
      cancelAnimationFrame(this.activeMoveAnims.get(uid));
      this.activeMoveAnims.delete(uid);
    }
    const node = this.nodes.get(uid);
    if (this.selection.includes(uid) && node) {
      this.pivot.position.copy(node.position);
      this.pivot.quaternion.copy(node.quaternion);
      this.pivot.updateMatrixWorld(true);
      this.attachGizmo();
    }
  }

  resetMoveObject(uid) {
    this.stopMoveObject(uid);
    const obj = this.project.find(uid);
    const node = this.nodes.get(uid);
    if (!obj || !node) return;
    node.position.set(obj.x, obj.y, obj.z);
    node.rotation.copy(eulerFromItem(obj, this.project.kindOf(uid)));
    node.updateMatrixWorld(true);
    this.refreshSelectionBoxes();
    this.updateAttachedChildren();
    if (this.selection.includes(uid)) {
      this.attachGizmo();
    }
    this.emit('move-ended', { uid });
  }

  // uid of an object -> the nodes of the objects attached to it; made again only when a project changes (it was made for every node that loaded)
  attachedMap() {
    const projects = [this.project, ...(this.extraProjects ? [...this.extraProjects.values()].map(e => e.project) : [])];
    const ver = projects.map(p => p.version).join(',') + '|' + this.nodes.size;
    if (this._attachedVer === ver && this._attachedMap) return this._attachedMap;
    const m = new Map();
    for (const p of projects) {
      for (const o of p.objects || []) {
        const to = o.attach?.to;
        if (!to) continue;
        const n = this.nodes.get(o.uid);
        if (n) { if (!m.has(to)) m.set(to, []); m.get(to).push(n); }
      }
    }
    this._attachedVer = ver; this._attachedMap = m;
    return m;
  }

  // The signs of what is selected, off while a photo or a video is made (the selection itself stays)
  showSelected(on) {
    for (const o of [...(this.selOverlays || []), ...(this.slotOverlays || []), this.selBoxes]) if (o) o.visible = on;
    if (this._selShown === on) return;
    this._selShown = on;
    for (const n of this._areaSel || []) markAreaSelected(n, on);
  }

  // moved: the selected items only changed place, so their red highlight (which goes with them) stays and only the boxes are drawn again
  refreshSelectionBoxes(moved = false) {
    if (moved && this.selOverlays?.length) {
      if (!this.showSelectionBox) return;
      for (const h of this.selBoxes.children) if (h.userData.of) h.box.setFromObject(h.userData.of);
      return;
    }
    // a selected writing plane loses its blue, so the selection shows as on the other objects
    for (const uid of this.writingNodes) {
      const n = this.nodes.get(uid);
      if (n) writingGhost(n, !this.selection.includes(uid)); else this.writingNodes.delete(uid);
    }
    for (const c of this.selBoxes.children) {
      if (c.type === 'Box3Helper') c.dispose(); else if (c.userData?.ownsGeo) c.geometry?.dispose?.();
    }
    this.selBoxes.clear();
    for (const ov of this.selOverlays || []) {
      ov.parent?.remove(ov);
    }
    this.selOverlays = [];

    const addHighlightOverlay = (rootObj) => {
      if (!rootObj) return;
      rootObj.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry || mesh.userData.selOverlay || mesh.userData.slotOverlay) return;
        const ov = overlayMesh(mesh, this.selOverlayMat);               // (a person: bent by the same skeleton)
        ov.userData.noPick = true;
        ov.userData.selOverlay = true;
        ov.raycast = () => {};
        ov.renderOrder = 1000;            // after everything else, so that a surface that is transparent (a road) does not cover the red
        mesh.add(ov);
        this.selOverlays.push(ov);
      });
    };

    const add = (obj, color) => {
      if (this.showSelectionBox) {
        const box = new THREE.Box3().setFromObject(obj);
        if (!box.isEmpty()) {
          const h = new THREE.Box3Helper(box, color);
          h.userData.noPick = true;
          h.userData.of = obj;
          this.selBoxes.add(h);
        }
      }
      addHighlightOverlay(obj);
    };
    // the objects attached to each vehicle / object (AttachObjectToObject / AttachObjectToVehicle), found once for the whole selection
    const attachedTo = this.selection.length ? this.attachedMap() : new Map();
    // A very big selection (thousands of objects): one box around all of it instead of a box and a copy of the mesh for each one (that doubled and tripled
    // what the screen draws every frame and made the editor stutter)
    if (this.selection.length > 2500) {
      const all = new THREE.Box3();
      for (const u of this.selection) { const n = this.nodes.get(u); if (n) all.expandByObject(n); }
      if (!all.isEmpty() && this.showSelectionBox !== false) { const h = new THREE.Box3Helper(all, 0xff5555); h.userData.noPick = true; this.selBoxes.add(h); }
      for (const inst of this.worldSelection) { const obj = this.streamer.shown.get(inst.index); if (obj) add(obj, 0xff5555); }
      return;
    }
    // an area or world bounds shows its own selection (brighter): a box around a big see-through volume says nothing
    for (const n of this._areaSel || []) if (!this.selection.includes(n.userData.uid) || this.nodes.get(n.userData.uid) !== n) markAreaSelected(n, false);
    this._areaSel = [];
    for (const u of this.selection) {
      const n = this.nodes.get(u), k = n?.userData?.kind;
      if (k === 'areas' || k === 'bounds') { markAreaSelected(n, true); this._areaSel.push(n); }
    }
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      if (p?.kindOf(u) === 'labels' || p?.kindOf(u) === 'areas' || p?.kindOf(u) === 'bounds') continue;
      const n = this.nodes.get(u);
      if (n?.userData?.isLabel || n?.userData?.kind === 'labels') continue;
      if (n) {
        add(n, 0xff5555);
        // Also highlights the objects attached to this one
        for (const otherNode of attachedTo.get(u) || []) add(otherNode, 0xff5555);
      }
    }
    for (const inst of this.worldSelection) {
      const obj = this.streamer.shown.get(inst.index);
      if (obj) add(obj, 0xff5555);
    }
    if (this.vegSelection.length) {
      const drawnTris = new Set();
      const triPos = [];
      const linePos = [];
      for (const v of this.vegSelection) {
        if (v.kind === 'procobj' && this.vegetation) {
          const obj = this.vegetation.findLiveProcNode(v.selId);
          if (obj) add(obj, 0xff5555);
        }
        if (v.triVerts && !drawnTris.has(v.triKey)) {
          drawnTris.add(v.triKey);
          const tv = v.triVerts;
          for (let i = 0; i + 8 < tv.length; i += 9) {             // the triangle of each placed copy of the model
            const ax = tv[i], ay = tv[i + 1], az = tv[i + 2] + 0.05;
            const bx = tv[i + 3], by = tv[i + 4], bz = tv[i + 5] + 0.05;
            const cx = tv[i + 6], cy = tv[i + 7], cz = tv[i + 8] + 0.05;
            triPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
            linePos.push(ax, ay, az, bx, by, bz, bx, by, bz, cx, cy, cz, cx, cy, cz, ax, ay, az);
          }
        }
      }
      if (triPos.length) {
        // Batch all selected terrain triangles into 1 mesh + 1 LineSegments for 60fps even on full COL files
        const triGeo = new THREE.BufferGeometry();
        triGeo.setAttribute('position', new THREE.Float32BufferAttribute(triPos, 3));
        const triMesh = new THREE.Mesh(triGeo, this.selOverlayMat);
        triMesh.userData.noPick = true;
        triMesh.userData.ownsGeo = true;
        triMesh.raycast = () => {};
        triMesh.renderOrder = 999;
        this.selBoxes.add(triMesh);

        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
        const segs = new THREE.LineSegments(lineGeo, this.vegOverlayLineMat);
        segs.userData.noPick = true;
        segs.userData.ownsGeo = true;
        segs.raycast = () => {};
        segs.renderOrder = 1001;
        this.selBoxes.add(segs);
      }
    }
  }

  // ------------------------------------------------------------------ mouse
  bindPointer() {
    const dom = this.vp.renderer.domElement;
    // A press on the button that lies over the selected items: they are dragged if the mouse moves, and it is a click on the button if it does not
    this.pressItem = (e) => {
      if (e.button !== 0 || this.placing || this.clickHook || this.holdGizmo || this.externalGizmo || this.mode !== 'translate' || !this.selection.length) return;
      const drag = { startX: e.clientX, startY: e.clientY, point: this.pivot.position.clone(), at: { clientX: e.clientX, clientY: e.clientY }, uid: this.selection[0], select: null, active: false };
      if (!this.prepareDirectDrag(drag)) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), button: true };
      directDrag = drag; lasso = null;
      this.directDragging = true; this.tc.enabled = false; this.tc.axis = null; this.setGizmoButtonPassive(true);
    };
    let down = null;
    let directDrag = null;
    let lasso = null;                // free-hand selection loop: a left drag that starts outside the project items (lassoHook, ui/editTools.js)

    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 2 && this.placing) {
        e.preventDefault();
        e.stopPropagation();
        this.cancelPlacing();
        down = null;
        directDrag = null;
        return;
      }
      if (e.button === 0) {
        down = { x: e.clientX, y: e.clientY, t: performance.now() };
        directDrag = null;
        // The padlock of a locked item: a click on it unlocks the item (the press is not taken by the map)
        const lock = !this.tc.dragging && !this.placing && !this.clickHook && !this.gizmoUnderPointer(e) && this.lockMarks.at(e);
        if (lock) { down.lock = lock; lasso = null; e.stopImmediatePropagation(); return; }
        // Click and drag an item moves it immediately: if it is not selected yet, it is selected when the drag starts
        // (Shift/Ctrl add to the selection). The manipulator (gizmo) area has priority: direct
        // dragging only applies when clicking the item outside it. During a direct drag the manipulator stays still.
        // A tool that takes the clicks on the map (tape measure, points of a path) takes them all: no item is dragged
        if (!this.tc.dragging && !this.placing && !this.clickHook && !this.holdGizmo && this.mode === 'translate' && !this.gizmoUnderPointer(e, true)) {
          // (the middle of the manipulator is the same as the item under it)
          const middle = this.gizmoUnderPointer(e), hit = middle ? null : this.vp.raycast(this.vp.ndc(e), this.pickTargets(), undefined, this.pickFilter);
          const hitUid = middle ? this.selection[0] : hit?.object?.userData?.uid;
          if (hitUid && !this.isProjectReadonly(this.findProjectOf(hitUid))) {
            directDrag = {
              startX: e.clientX,
              startY: e.clientY,
              point: hit?.point || this.pivot.position.clone(),
              at: { clientX: e.clientX, clientY: e.clientY },
              uid: hitUid,
              select: this.selection.includes(hitUid) ? null : { uid: hitUid, add: e.shiftKey || e.ctrlKey, alone: e.altKey },
              active: false
            };
            if (!directDrag.select && !this.prepareDirectDrag(directDrag)) directDrag = null;
            if (directDrag) { this.directDragging = true; this.tc.enabled = false; this.tc.axis = null; this.setGizmoButtonPassive(true); }
          }
        }
        lasso = null;
        if (!directDrag && this.lassoHook && !this.tc.dragging && !this.placing && !this.clickHook && this.mode !== 'texture' && !this.gizmoUnderPointer(e)) {
          const hit = this.vp.raycast(this.vp.ndc(e), this.pickTargets(), undefined, this.pickFilter);
          if (!hit?.object?.userData?.uid) lasso = { x: e.clientX, y: e.clientY, active: false };
        }
      }
    }, true);

    dom.addEventListener('contextmenu', (e) => {
      if (this.placing) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    dom.addEventListener('pointermove', (e) => {
      this.lastPointer = e;
      if (this.placing) this.updateGhost(e);
      // the button was let go where the map did not hear it (a tool took the release): the drag ends there
      if (directDrag && !(e.buttons & 1)) { endDirectDrag(); return; }
      if (!e.buttons && !this.clickHook && !this.placing) {
        const over = !!this.lockMarks.at(e);
        if (over !== !!this._lockHover) { this._lockHover = over; dom.style.cursor = over ? 'pointer' : ''; }
      }
      if (lasso && (e.buttons & 1)) {
        if (!lasso.active && Math.hypot(e.clientX - lasso.x, e.clientY - lasso.y) > 6) { lasso.active = true; this.lassoHook.begin(lasso.x, lasso.y); }
        if (lasso.active) { this.lassoHook.move(e); return; }
      } else if (lasso?.active) { this.lassoHook.cancel(); lasso = null; }
      if (directDrag) {
        const dist = Math.hypot(e.clientX - directDrag.startX, e.clientY - directDrag.startY);
        if (dist > 4 && directDrag.select) {
          this.select(this.groupOf(directDrag.select.uid, directDrag.select.alone), directDrag.select.add);
          directDrag.select = null;
          if (!this.prepareDirectDrag(directDrag)) { directDrag = null; return; }
        }
        if (dist > 4) {
          directDrag.active = true;
          dom.style.cursor = 'move';
          const onGround = !!directDrag.ground;
          if (onGround) directDrag.ground.toMouse(e, this.snap.enabled ? this.snap.move : 0);
          let { x: dx, y: dy } = onGround ? { x: 0, y: 0 } : directDrag.hold.to(e);
          if (this.snap.enabled && this.snap.move > 0) {
            const step = this.snap.move;
            dx = Math.round(dx / step) * step;
            dy = Math.round(dy / step) * step;
          }
          for (const it of directDrag.itemStarts) {
            const proj = this.findProjectOf(it.uid);
            const curItem = proj?.find(it.uid);
            if (curItem) {
              if (!onGround) {
                curItem.x = round(it.x + dx);
                curItem.y = round(it.y + dy);
                curItem.z = it.z;                                                             // (the height never changes, unless it follows the ground)
              }
              const node = this.nodes.get(it.uid);
              if (node) {
                node.position.set(curItem.x, curItem.y, curItem.z);
                node.updateMatrixWorld(true);
                // Automatic snap of tracks, ramps and roads also when dragging the piece with the mouse (one piece at a time)
                if (directDrag.itemStarts.length === 1) {
                  if (directDrag.rot0 === undefined) directDrag.rot0 = [curItem.rx || 0, curItem.ry || 0, curItem.rz || 0];
                  const hit = this.roadSnapFor(it.uid, node, this.kindOf(it.uid));
                  if (hit) {
                    node.position.copy(hit.pos); node.quaternion.copy(hit.quat); node.updateMatrixWorld(true);
                    curItem.x = round(hit.pos.x); curItem.y = round(hit.pos.y); curItem.z = round(hit.pos.z);
                    curItem.rx = normDeg(hit.rot[0], curItem.rx); curItem.ry = normDeg(hit.rot[1], curItem.ry); curItem.rz = normDeg(hit.rot[2], curItem.rz);
                    directDrag.roaded = true;
                  } else if (directDrag.roaded && !onGround) {
                    [curItem.rx, curItem.ry, curItem.rz] = directDrag.rot0;                      // let go: the rotation it had
                    node.quaternion.copy(new THREE.Quaternion().setFromEuler(eulerFromItem(curItem, 'objects')));
                    node.updateMatrixWorld(true);
                    directDrag.roaded = false;
                  }
                }
              }
            }
          }
          for (const it of directDrag.itemStarts) { const o = this.findProjectOf(it.uid)?.find(it.uid); if (o?.attach?.to) this.attachFromItem(o); }
          this.updateAttachedChildren();
          this.refreshSelectionBoxes(true);
          this.vp.requestRender();
          if (directDrag.itemStarts.some(it => this.kindOf(it.uid) === 'checkpoints')) {
            this.refreshCheckpointsChain();
          }
          this.attachGizmo();
          this.emit('change');
          return;
        }
      }
    });

    // The manipulator reacts again when the button is released (even outside the map window)
    const releaseGizmo = () => {
      if (!this.directDragging) return;
      this.directDragging = false;
      this.tc.enabled = true;
      this.setGizmoButtonPassive(false);
    };
    window.addEventListener('pointerup', releaseGizmo);
    window.addEventListener('pointercancel', () => { directDrag = null; releaseGizmo(); if (lasso?.active) this.lassoHook.cancel(); lasso = null; });

    // End of a drag of items with the mouse: one undo step (true when it had moved)
    const endDirectDrag = () => {
      releaseGizmo();
      const dragInfo = directDrag;
      directDrag = null;
      if (!dragInfo) return false;
      dom.style.cursor = 'default';
      if (!dragInfo.active) return false;
      down = null;
      const byProject = new Map();
      for (const st of (dragInfo.beforeStates || [])) {
        if (!byProject.has(st.proj)) byProject.set(st.proj, []);
        byProject.get(st.proj).push(st.snap);
      }
      for (const [proj, befores] of byProject.entries()) {
        const afters = befores.map(b => proj.snapshot(b.uid)).filter(Boolean);
        proj.record('Mover', befores, afters);
      }
      if (dragInfo.itemStarts.some(it => this.kindOf(it.uid) === 'checkpoints')) {
        this.refreshCheckpointsChain();
      }
      this.attachGizmo();
      this.emit('change');
      return true;
    };

    dom.addEventListener('pointerup', (e) => {
      if (endDirectDrag()) return;
      if (down?.button) { down = null; if (e.button === 0) this.setMode('rotate'); return; }
      if (e.button === 0 && down?.lock) {
        const { lock } = down;
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4;
        down = null;
        if (!moved) this.unlockItem(lock);
        return;
      }
      if (e.button === 0 && lasso) {
        const wasLasso = lasso.active;
        lasso = null;
        if (wasLasso) { down = null; this.lassoHook.end(e); return; }
      }
      if (e.button !== 0 || !down) return;
      // (the hand shakes a little in a quick click)
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > (performance.now() - down.t < 250 ? 9 : 4);
      down = null;
      if (moved || this.tc.dragging) return;
      // A click on an arrow or a ring of the manipulator that did not move it: the item seen behind it is what was clicked (near an item, the
      // manipulator covers much of the screen). With nothing else there, the selection stays
      if (this.tc.axis) {
        const uid = !this.clickHook && !this.placing && this.mode !== 'texture' ? this.itemUnder(e) : null;
        if (uid && !this.selection.includes(uid)) this.pick(e);
        return;
      }
      const clickPt = this.surfacePoint(e, null, !!this.clickHook);      // (a place picked on the map is never the one of a name or a marker)
      if (clickPt && clickPt.point) {
        this.emit('map-click-coords', clickPt.point);
      }
      // A tool that takes clicks on the map (the points of a NPC path): the click does not select
      if (this.clickHook && clickPt?.point && !this.placing && this.clickHook(clickPt.point, e) !== false) return;
      if (this.placing) { this.confirmPlace(e.shiftKey); return; }
      this.pick(e);
    });
    dom.addEventListener('dblclick', (e) => {
      if (this.placing || this.clickHook) return;           // (two clicks of the tape measure on the same place are its points)
      if (this.selection.length || this.worldSelection.length) this.focusSelection();
    });
  }

  // Direct drag data (on the level of the base of the item that was grabbed, from any part of it: see MouseHold). False if not possible.
  prepareDirectDrag(drag) {
    const selItems = this.selectedItems();
    if (!selItems.length) return false;
    const main = selItems.find(s => s.uid === drag.uid) || selItems[0], node = this.nodes.get(main.uid), box = node && solidBox(node);
    const base = box && !box.isEmpty() ? box.getCenter(new THREE.Vector3()).setZ(box.min.z) : new THREE.Vector3(main.item.x, main.item.y, main.item.z);
    drag.hold = new MouseHold(this.vp, drag.at, base, drag.point);
    drag.itemStarts = selItems.map(s => ({ uid: s.uid, x: s.item.x, y: s.item.y, z: s.item.z }));
    const ground = this.snap.ground ? new GroundDrag(this, selItems.map(s => startOf(this, s)), drag.uid) : null;
    if (ground?.ok) { ground.grab(drag.at, drag.point); drag.ground = ground; }
    drag.beforeStates = selItems.map(s => {
      const p = this.findProjectOf(s.uid);
      return p ? { proj: p, snap: p.snapshot(s.uid) } : null;
    }).filter(Boolean);
    return true;
  }

  pickTargets() { return [this.root, ...this.streamer.pickables()]; }
  // (a locked item of the map list is not taken by a click: the click goes on to what is behind it)
  get pickFilter() { return this._pickFilter || (this._pickFilter = (h) => this.canPickHit(h)); }
  // The ground vegetation is picked only in Singleplayer. The grass lies over the ground: it is picked (instead of the terrain) only
  // with Alt or while vegetation is selected
  pickTargetsWithVeg(e) {
    const veg = this.vegRemovable() && this.vegetation?.pickables(!!e?.altKey || this.vegSelection.length > 0);
    return veg && veg.length ? [this.root, ...this.streamer.pickables(), ...veg] : this.pickTargets();
  }

  // Is the mouse over a part of the manipulator (arrows, planes or center) that can be used? arms: without the center, which drags as the item does
  gizmoUnderPointer(e, arms = false) {
    if (!this.tc.object || !this.gizmo.visible || !this.tc.enabled) return false;
    if (this.tc.axis) return !arms || this.tc.axis !== 'XYZ';
    const picker = this.tc._gizmo?.picker?.[this.tc.mode];
    if (!picker) return false;
    this.gizmo.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.vp.ndc(e), this.vp.camera);
    // The group of grab areas is invisible on purpose; only the hidden parts (locked axis) do not count
    const part = rc.intersectObject(picker, true).find(h => h.object.visible)?.object;
    return !!part && (!arms || part.name !== 'XYZ');
  }

  pick(e) {
    const targets = this.mode === 'texture' ? this.pickTargets() : this.pickTargetsWithVeg(e);
    const hit = this.vp.raycast(this.vp.ndc(e), targets, undefined, this.pickFilter);
    if (this.mode === 'texture') { this.pickSlot(hit, e); return; }
    // The points of the open camera movement (drawn over everything) come first
    const camHit = this.camPickables.length ? this.vp.raycast(this.vp.ndc(e), this.camPickables) : null;
    if (camHit?.object.userData.camPoint && camHit.object.parent?.visible) { this.setClickMark(null); this.emit('camera-point', camHit.object.userData.camPoint); return; }
    // (on the water the mark lies on it, where the click landed, and not on the floor under it)
    const water = hit && this.waterAt(e, hit.distance);
    // (an open panel with something of its own on the map follows the click; it only takes it where no item of the project is)
    for (const f of this.clickFollowers) if (f(e, hit)) { this.setClickMark(null); if (!e.shiftKey && !e.ctrlKey) this.clearSelection(); return; }
    this.setClickMark(hit && !hit.object.userData.uid && !hit.object.userData.isVeg ? (water ? { ...hit, face: null, point: water.point } : hit) : null);
    if (!hit) { if (!e.shiftKey && !e.ctrlKey) this.clearSelection(); return; }
    const uid = hit.object.userData.uid;
    if (uid) {
      const p = this.findProjectOf(uid);
      if (this.isProjectReadonly(p)) {
        this.emit('notice', { text: `Projeto "${p.name}" está em modo Não editável (somente leitura).` });
        return;
      }
      this.select(this.groupOf(uid, e.altKey), e.shiftKey || e.ctrlKey);
      return;
    }
    if (hit.object.userData.isVeg) {
      const vegItem = hit.object.userData.vegItem || (hit.instanceId !== undefined ? hit.object.userData.vegMeta?.[hit.instanceId] : null);
      if (vegItem) {
        this.selectVeg([vegItem], e.shiftKey || e.ctrlKey);
        return;
      }
    }
    const inst = hit.object.userData.instance;
    if (inst) this.selectWorld([inst], e.shiftKey || e.ctrlKey);
  }

  // A click of a tool that found nothing of its own: the item of the project under the mouse is selected, as with no tool open (true: there was one)
  pickItem(e) {
    if (!this.itemUnder(e)) return false;
    this.pick(e);
    return true;
  }
  // The item of the project under the mouse (its uid), or null
  itemUnder(e) {
    return this.vp.raycast(this.vp.ndc(e), this.pickTargets(), undefined, this.pickFilter)?.object?.userData?.uid || null;
  }

  // The mark of the click: a see-through red circle lying on the surface of the world where it was clicked (only one at a time). A click on an
  // item of the project (or on nothing) takes it away, and it goes away with the building it lies on when that building is removed
  setClickMark(hit) {
    if (this.clickMark) {
      this.vp.scene.remove(this.clickMark);
      this.clickMark.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      this.clickMark = null;
    }
    if (!hit || !this.showClickMark) return;
    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 0, 1);
    if (normal.dot(this.vp.camera.position.clone().sub(hit.point)) < 0) normal.negate();
    const r = Math.min(3, Math.max(0.25, this.vp.camera.position.distanceTo(hit.point) * 0.02));
    const mat = (opacity) => new THREE.MeshBasicMaterial({ color: 0xc62828, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const mark = new THREE.Group();
    mark.add(new THREE.Mesh(new THREE.CircleGeometry(r, 32), mat(0.35)));
    mark.add(new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 32), mat(0.6)));
    mark.position.copy(hit.point).addScaledVector(normal, 0.02);
    mark.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    mark.renderOrder = 3;
    mark.traverse(o => { o.userData.noPick = true; o.renderOrder = 3; });
    let owner = hit.object;
    while (owner.parent && owner.parent.userData.instance === hit.object.userData.instance && owner.parent.userData.instance) owner = owner.parent;
    mark.userData.owner = owner;
    this.vp.scene.add(mark);
    this.clickMark = mark;
  }

  // The building under the mark was removed (it left the scene or was hidden), or the option was turned off: the mark goes too
  checkClickMark() {
    const m = this.clickMark;
    if (!m) return;
    let o = m.userData.owner, alive = this.showClickMark;
    while (alive && o && o !== this.vp.scene) { if (!o.visible) alive = false; o = o.parent; }
    if (!alive || o !== this.vp.scene) this.setClickMark(null);
  }

  // Where the water under the mouse is, when nothing is in front of it (far: the distance of what the mouse is over), or null
  waterAt(e, far = Math.max(3500, this.vp.camera.far)) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.vp.ndc(e), this.vp.camera);
    rc.far = far;
    return this.vp.water?.hit(rc) || null;
  }

  // (the wires of the poles are a see-through sheet over the street: an object goes to what is seen through it)
  seeThrough({ object: o, face }) {
    const m = Array.isArray(o.material) ? o.material[face?.materialIndex ?? 0] : o.material;
    return !!m && (m.transparent || m.alphaTest > 0);
  }

  // World point under the mouse (to place objects). The water is a surface, seen from above it: water says that the point is on it (object
  // is then what is under the water). ground: the markers (checkpoints, 3D texts, pickups...) do not count, as an item is not put on them
  surfacePoint(e, exclude, ground = false) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.vp.ndc(e), this.vp.camera);
    rc.far = Math.max(3500, this.vp.camera.far);
    const hits = rc.intersectObjects(this.pickTargets(), true)
      .filter(h => !h.object.userData.noPick && isShown(h.object) && (!exclude || !isDescendant(h.object, exclude)) && (!ground || (isGround(h) && !(this.seeThrough(h) && isGhostly(this, h)))));
    const water = this.waterAt(e, hits[0]?.distance);
    if (water) return { point: water.point, normal: new THREE.Vector3(0, 0, 1), object: hits[0]?.object, water: true };
    if (hits.length) return { point: hits[0].point, normal: hits[0].face?.normal, object: hits[0].object };
    // No surface: horizontal plane at the camera height - 10, or 30 m ahead
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -Math.max(0, this.vp.camera.position.z - 20));
    const p = new THREE.Vector3();
    if (rc.ray.intersectPlane(plane, p) && p.distanceTo(this.vp.camera.position) < Math.max(1200, this.vp.camera.far * 0.5)) return { point: p };
    return { point: rc.ray.at(30, new THREE.Vector3()) };
  }

  // ------------------------------------------------------------------ posicionar
  startPlacing(model, options = {}) {
    this.cancelPlacing();
    const def = this.gd.models.get(model);
    if (!def) return;
    // the new piece is the selection from now on: what was selected lets go of it
    if (this.selection.length || this.worldSelection.length) this.clearSelection();
    const ghost = new THREE.Group();
    ghost.rotation.order = 'ZXY';
    ghost.userData.noPick = true;
    this.vp.scene.add(ghost);
    this.placing = { model, ghost, rz: 0, ready: false, offsetZ: 0, options };
    this.tc.detach();
    this.models.getModel(model).then(() => {
      if (!this.placing || this.placing.ghost !== ghost) return;
      const m = this.models.instantiate(model);
      if (m) {
        ghost.add(m);
        const box = m.userData.box || this.models.ready.get(model)?.userData.box;
        // it shows the red of a selected item while it follows the pointer; the gizmo comes when it is put down
        const meshes = [];
        m.traverse(mesh => { if (mesh.isMesh && mesh.geometry && !mesh.userData.selOverlay && !mesh.userData.slotOverlay) meshes.push(mesh); });
        for (const mesh of meshes) {
          const ov = new THREE.Mesh(mesh.geometry, this.selOverlayMat);
          ov.userData.noPick = true;
          ov.userData.selOverlay = true;
          ov.raycast = () => {};
          ov.renderOrder = 1000;
          mesh.add(ov);
        }
        if (this.showSelectionBox && box && !box.isEmpty()) {
          const h = new THREE.Box3Helper(box.clone(), 0xff5555);
          h.userData.noPick = true;
          h.raycast = () => {};
          ghost.add(h);
        }
        if (options?.kind === 'pickups') {
          this.placing.offsetZ = MARK_HEIGHT;
        } else if (def?.type === 'peds') {
          this.placing.offsetZ = PED_GROUND;
        } else {
          this.placing.offsetZ = box ? -box.min.z : 0;
          if (isBoat(model) && box) this.placing.floatZ = boatFloat(box.min.z);
        }
      }
      ghost.traverse(o => { o.userData.noPick = true; });
      this.placing.ready = true;
      if (this.lastPointer) this.updateGhost(this.lastPointer);
    });
    this.vp.renderer.domElement.style.cursor = 'copy';
    this.emit('placing');
  }

  updateGhost(e) {
    const pl = this.placing;
    if (!pl) return;
    const { point, object, water } = this.surfacePoint(e, pl.ghost, true);
    // Inherits the interior of the surface (game building or project object)
    const inst = object?.userData.instance;
    const under = object?.userData.uid ? this.project.find(object.userData.uid) : null;
    pl.interior = inst ? (inst.interior > 0 && inst.interior !== 13 ? inst.interior : -1) : (under?.interior ?? pl.interior ?? -1);
    let p = point.clone();
    if (this.snap.enabled) { p.x = Math.round(p.x / this.snap.move) * this.snap.move; p.y = Math.round(p.y / this.snap.move) * this.snap.move; }
    p.z += water ? pl.floatZ ?? pl.offsetZ : pl.offsetZ;
    pl.ghost.position.copy(p);
    pl.ghost.rotation.set(0, 0, pl.rz * D2R, 'ZXY');
    pl.ghost.updateMatrixWorld(true);

    // Automatic snap of tracks, ramps and roads: the new piece shows where it would join the nearest one
    pl.snapRot = pl.lean = null;
    // Leaning with the slope it is put on (the objects only)
    if (this.snap.tilt && !water && pl.ready && !pl.options?.kind && !['peds', 'cars'].includes(this.gd.models.get(pl.model)?.type)) {
      const g = groundUnder(this, p.x, p.y, point.z + 0.5);
      if (g && !g.water) {
        const half = getLocalBox(pl.ghost).getSize(new THREE.Vector3()).multiplyScalar(0.5), r = Math.min(half.x, half.y);
        const lean = leanOf(slopeAt(this, p.x, p.y, g, r, r));
        pl.ghost.quaternion.premultiply(lean);
        pl.ghost.position.set(p.x, p.y, g.z).add(new THREE.Vector3(0, 0, pl.offsetZ).applyQuaternion(lean));
        pl.ghost.updateMatrixWorld(true);
        const { rx, ry, rz } = anglesOf(pl.ghost.quaternion);
        pl.snapRot = [rx, ry, rz];
        pl.lean = new THREE.Vector3(0, 0, 1).applyQuaternion(lean);
      }
    }
    // A train or a carriage goes onto the nearest rail of the game, turned along it (Alt held: not)
    if (!this.altDown && !pl.options?.kind && isRailModel(pl.model)) {
      const r = railPose(pl.model, p.x, p.y, p.z - pl.offsetZ, pl.rz, undefined, pl.offsetZ);
      if (r) {
        pl.ghost.position.set(r.x, r.y, r.z + pl.offsetZ);
        pl.ghost.rotation.set(0, 0, r.rz * D2R, 'ZXY');
        pl.ghost.updateMatrixWorld(true);
        pl.snapRot = [0, 0, r.rz];
        pl.lean = null;
        return;
      }
    }
    let roadHit = null;
    if (this.snap.roads !== false && !this.altDown && !pl.options?.kind && isRoadSnappable(pl.model)) {
      roadHit = roadSnap({ uid: 'ghost', model: pl.model, x: p.x, y: p.y, z: p.z, rx: 0, ry: 0, rz: pl.rz }, this.project.objects || [], this.snap.roadDist || 8, (id) => warmRoad(this.models, [id]));
      // The surface under the pointer may be far above or below the piece to join (the ground, a wall...): the same position is tried at the height of the road pieces around
      if (!roadHit) {
        const zs = [...new Set((this.project.objects || []).filter(o => isRoadModel(o.model) && Math.hypot(o.x - p.x, o.y - p.y) < (this.snap.roadDist || 8) * 2).map(o => Math.round(o.z * 2) / 2))].slice(0, 12);
        for (const z of zs) {
          roadHit = roadSnap({ uid: 'ghost', model: pl.model, x: p.x, y: p.y, z, rx: 0, ry: 0, rz: pl.rz }, this.project.objects || [], this.snap.roadDist || 8, (id) => warmRoad(this.models, [id]));
          if (roadHit) break;
        }
      }
      if (roadHit) {
        pl.ghost.position.copy(roadHit.pos);
        pl.ghost.quaternion.copy(roadHit.quat);
        pl.ghost.updateMatrixWorld(true);
        pl.snapRot = roadHit.rot;
        pl.lean = null;
      }
    }

    if (!roadHit && this.snap.magnetic) {
      const candidates = [...this.nodes.values()].filter(n => n.visible);
      const snapDelta = findMagneticSnap(pl.ghost, candidates, this.snap.magDist || 0.8);
      if (snapDelta) {
        pl.ghost.position.add(snapDelta);
        pl.ghost.updateMatrixWorld(true);
      }
    }
  }

  rotateGhost(step) { if (this.placing) { this.placing.rz = keepDeg(this.placing.rz + step); if (this.lastPointer) this.updateGhost(this.lastPointer); } }

  confirmPlace(keep) {
    const pl = this.placing;
    if (!pl || !pl.ready) return;
    const p = pl.ghost.position;
    const def = this.gd.models.get(pl.model);
    let kind = pl.options?.kind;
    if (!kind) {
      kind = def?.type === 'peds' ? 'actors' : (def?.type === 'cars' ? 'vehicles' : 'objects');
    }
    const data = {
      kind,
      model: pl.model,
      skin: pl.model,
      type: 1, // Default type for pickups (1: always visible)
      world: 0,
      x: round(p.x), y: round(p.y), z: round(p.z),
      lean: pl.lean ? leanMark(pl.lean, pl.ghost.quaternion, { rx: normDeg(pl.snapRot[0]), ry: normDeg(pl.snapRot[1]) }) : null,
      rx: pl.snapRot ? normDeg(pl.snapRot[0]) : 0, ry: pl.snapRot ? normDeg(pl.snapRot[1]) : 0, rz: pl.snapRot ? normDeg(pl.snapRot[2]) : pl.rz,
      interior: pl.interior ?? -1,
    };
    const label = kind === 'actors' ? 'Adicionar actor' : (kind === 'vehicles' ? 'Adicionar veículo' : (kind === 'pickups' ? 'Adicionar pickup' : 'Adicionar objeto'));
    const uids = this.project.addItems(label, [data]);
    this.emit('placed', { model: pl.model });
    if (!keep) { this.cancelPlacing(); this.select(uids); }
  }

  cancelPlacing() {
    if (!this.placing) return;
    this.vp.scene.remove(this.placing.ghost);
    this.placing.ghost.traverse(o => { if (o.type === 'Box3Helper') o.dispose(); });
    this.placing = null;
    this.vp.renderer.domElement.style.cursor = '';
    this.attachGizmo();
    this.emit('placing');
  }

  // ------------------------------------------------------------------ actions
  duplicateSelection() {
    const all = this.selectedItems(), items = all.filter(s => s.kind !== 'spawns');
    if (items.length < all.length && !items.length) this.emit('notice', { text: 'O projeto tem um só local de spawn: ele não é duplicado.', kind: 'warn' });
    if (!items.length) return;
    // the copies of the last Ctrl+D, moved or turned since: the new copy gets the same step (editor/dupRepeat.js)
    const plan = planRepeat(this, items);
    const byProject = new Map();
    for (const s of items) {
      const p = this.findProjectOf(s.uid);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(s);
    }
    const createdUids = [];
    for (const [p, pItems] of byProject.entries()) {
      const data = pItems.map(s => {
        const itemCopy = JSON.parse(JSON.stringify(s.item));
        const step = plan?.get(s.uid);
        if (step) Object.assign(itemCopy, step.pose);
        delete itemCopy.origin; // a copy is a new object, not the game's one
        delete itemCopy.preComment;
        delete itemCopy.blankLinesBefore;
        if (s.kind === 'checkpoints') {
          const dir = new THREE.Vector3();
          if (itemCopy.nextx !== undefined && (itemCopy.nextx !== itemCopy.x || itemCopy.nexty !== itemCopy.y)) {
            dir.set(itemCopy.nextx - itemCopy.x, itemCopy.nexty - itemCopy.y, (itemCopy.nextz ?? itemCopy.z) - itemCopy.z);
          }
          if (dir.lengthSq() < 0.001) {
            dir.set(1, 0, 0);
          }
          dir.normalize();

          const cpSize = Math.max(1, +itemCopy.size || 4.0);
          const dist = Math.max(cpSize * 1.0, (cpSize + 6.0) * 0.5, 6.0);
          itemCopy.x = Math.round((itemCopy.x + dir.x * dist) * 100) / 100;
          itemCopy.y = Math.round((itemCopy.y + dir.y * dist) * 100) / 100;
          itemCopy.z = Math.round((itemCopy.z + dir.z * dist) * 100) / 100;

          itemCopy.nextx = Math.round((itemCopy.x + dir.x * dist) * 100) / 100;
          itemCopy.nexty = Math.round((itemCopy.y + dir.y * dist) * 100) / 100;
          itemCopy.nextz = Math.round((itemCopy.z + dir.z * dist) * 100) / 100;
        } else if (s.kind === 'mapIcons') {
          // Moves to the nearest empty space (avoids sitting on top of another mapicon)
          const existing = p.mapIcons || [];
          const dist = 20.0;
          let ox = dist, oy = dist;
          const angles = [0, 45, 90, 135, 180, 225, 270, 315];
          for (const ang of angles) {
            const rad = (ang * Math.PI) / 180;
            const tx = itemCopy.x + Math.cos(rad) * dist;
            const ty = itemCopy.y + Math.sin(rad) * dist;
            const busy = existing.some(m => Math.hypot(m.x - tx, m.y - ty) < dist * 0.7);
            if (!busy) { ox = Math.cos(rad) * dist; oy = Math.sin(rad) * dist; break; }
          }
          if (!step) {
            itemCopy.x = Math.round((itemCopy.x + ox) * 10) / 10;
            itemCopy.y = Math.round((itemCopy.y + oy) * 10) / 10;
          }
          itemCopy.comment = getNextMapIconName(s.item.comment || s.item.name || `MapIcon ${s.item.type ?? 0}`, p.mapIcons);
          itemCopy.name = itemCopy.comment;
        } else if (s.kind === 'gangZones') {
          const w = Math.max(30, (itemCopy.maxx || 0) - (itemCopy.minx || 0));
          const h = Math.max(30, (itemCopy.maxy || 0) - (itemCopy.miny || 0));
          const existing = p.gangZones || [];
          const candOffsets = [[w, 0], [0, h], [-w, 0], [0, -h], [w, h], [-w, h], [-w, -h], [w, -h]];
          let chosen = [w, 0];
          for (const [cx, cy] of candOffsets) {
            const nMinX = itemCopy.minx + cx, nMaxX = itemCopy.maxx + cx;
            const nMinY = itemCopy.miny + cy, nMaxY = itemCopy.maxy + cy;
            const busy = existing.some(g => !(nMaxX <= g.minx || nMinX >= g.maxx || nMaxY <= g.miny || nMinY >= g.maxy));
            if (!busy) { chosen = [cx, cy]; break; }
          }
          itemCopy.minx = Math.round(itemCopy.minx + chosen[0]);
          itemCopy.maxx = Math.round(itemCopy.maxx + chosen[0]);
          itemCopy.miny = Math.round(itemCopy.miny + chosen[1]);
          itemCopy.maxy = Math.round(itemCopy.maxy + chosen[1]);
          itemCopy.name = getNextGangZoneName(s.item.name || s.item.comment, p.gangZones);
          itemCopy.comment = itemCopy.name;
        } else if (s.kind === 'areas' || s.kind === 'bounds') {
          itemCopy.name = copyName(s.item.name, p[s.kind]);
        }
        return { ...itemCopy, kind: s.kind };
      });
      // new uids; the copies of a group form a new group, and a copy attached to another copied item goes with that copy
      // (it stayed on the original before)
      const back = backParts(p, data, takeParts(p, data));   // (the copy of one wall of a construction is another piece of it)
      relinkItems(data);
      back();
      nameCopies(p, data);
      const uids = p.addItems(pItems.length > 1 ? `Duplicar ${pItems.length} itens` : 'Duplicar', data);
      if (pItems.some(s => s.kind === 'checkpoints')) {
        this.refreshCheckpointsChain();
      }
      createdUids.push(...uids);
    }
    this.cancelPlacing();
    this.mode = 'translate';
    this.select(createdUids);
    this.emit('mode');
    recordChain(this, [...byProject.values()].flat(), createdUids, plan);
    const apart = items.every(s => s.kind === 'checkpoints' || s.kind === 'mapIcons');   // (these copies go beside the original)
    if (plan) this.emit('notice', { text: 'Cópia feita com o mesmo passo da anterior. Ctrl+D de novo repete.' });
    else if (apart) this.emit('notice', { text: createdUids.length > 1 ? `${createdUids.length} cópias criadas ao lado dos originais.` : 'Cópia criada ao lado do original.' });
    else if (!repeatSettings.on) this.emit('notice', { text: createdUids.length > 1 ? `${createdUids.length} cópias criadas no mesmo lugar.` : 'Cópia criada no mesmo lugar.' });
    else this.emit('notice', { text: createdUids.length > 1 ? `${createdUids.length} cópias criadas no mesmo lugar. Mova ou gire a cópia: o próximo Ctrl+D repete o passo.` : 'Cópia criada no mesmo lugar. Mova ou gire a cópia: o próximo Ctrl+D repete o passo.' });
    return createdUids;
  }

  // A building of the map as the data of an object in its place
  worldItem(inst) {
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(-inst.qx, -inst.qy, -inst.qz, inst.qw), 'ZXY');
    return {
      kind: 'objects', model: inst.id, x: round(inst.x), y: round(inst.y), z: round(inst.z),
      rx: normDeg(e.x * R2D), ry: normDeg(e.y * R2D), rz: normDeg(e.z * R2D),
      interior: inst.interior > 0 && inst.interior !== 13 ? inst.interior : -1,
    };
  }

  // Copy of map buildings in the same place (the originals stay there)
  copyWorldSelection() {
    const list = this.worldSelection;
    if (!list.length) return;
    const items = list.map(inst => this.worldItem(inst));
    const label = items.length > 1 ? `Posicionar ${items.length} objetos iguais` : 'Posicionar outro igual';
    const uids = this.project.addItems(label, items);
    this.mode = 'translate';
    this.select(uids);
    this.emit('mode');
    this.emit('notice', { text: items.length > 1 ? `${items.length} cópias criadas em cima dos originais. Arraste as setas para mover.` : 'Cópia criada em cima do original. Arraste as setas para mover.' });
    return uids;
  }

  deleteSelection() {
    if (this.worldSelection.length) {
      this.removeWorldSelection();
      return;
    }
    if (this.vegSelection.length) {
      if (this.vegRemovable()) this.removeVegSelection();
      return;
    }
    if (!this.selection.length) return;
    if (this.wholeProject) { this.emit('clear-project'); return; }          // the whole project: "Apagar tudo" (app.js)
    const byProject = new Map();
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(u);
    }
    for (const [p, uids] of byProject.entries()) {
      p.deleteItems(uids.length > 1 ? `Apagar ${uids.length} itens` : 'Apagar', uids);
    }
    this.clearSelection();
  }

  nudge(dx, dy, dz) {
    if (!this.selection.length) return;
    const byProject = new Map();
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(u);
    }
    for (const [p, uids] of byProject.entries()) {
      p.updateItems('Mover', uids, (o) => { o.x = round(o.x + dx); o.y = round(o.y + dy); o.z = round(o.z + dz); this.keepAttached(o); });
    }
  }

  rotateSelection(axis, deg) {
    const items = this.selectedItems();
    if (!items.length) return;
    // several objects turn together, around the middle of the set (each one turning in its own place would break the map)
    if (items.length > 1 || this.turningPoint(items)) { this.rotateSelectionTogether(axis === 'x' ? deg : 0, axis === 'y' ? deg : 0, axis === 'z' ? deg : 0); return; }
    const byProject = new Map();
    for (const s of items) {
      const p = this.findProjectOf(s.uid);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(s);
    }
    for (const [p, pItems] of byProject.entries()) {
      p.updateItems('Girar', pItems.map(s => s.uid), (o) => {
        if ('rx' in o) o['r' + axis] = keepDeg((o['r' + axis] || 0) + deg);
        else if (axis === 'z') o.rz = keepDeg(o.rz + deg);
        if (o.attach?.to) this.attachFromItem(o);                // (else the attachment puts it back as it was)
      });
    }
  }

  // The height of the ground (or of what is under) at x, y: a ray from above, or null when nothing is there
  groundHeight(x, y, fromZ = 1500) {
    const rc = new THREE.Raycaster(new THREE.Vector3(x, y, fromZ), new THREE.Vector3(0, 0, -1), 0, 3000);
    rc.camera = this.vp.camera;
    const hits = rc.intersectObjects(this.pickTargets(), true).filter(h => isGround(h) && isShown(h.object));
    return hits.length ? hits[0].point.z : null;
  }

  // Places the object on top of the surface right below it (terrain, another object or the water). An item already under the water goes to
  // the floor of it: one whose place is more than 1 m under it, or that stands 2 m or more into it (a pillar). A checkpoint always comes up
  // to the surface of the water it is in
  dropToGround() {
    const items = this.selectedItems();
    if (!items.length) return false;
    const updates = new Map();
    for (const s of items) {
      const node = this.nodes.get(s.uid);
      if (!node) continue;
      const box = solidBox(node);
      if (box.isEmpty()) continue;      // its model is still loading: how far its base is from its center is not known yet
      const bottomOffset = s.item.z - box.min.z;
      let finalOffset = bottomOffset;
      if (s.kind === 'actors') {
        finalOffset = PED_GROUND;
      } else if (s.kind === 'pickups' || s.kind === 'labels') {
        finalOffset = MARK_HEIGHT;
      } else if (s.kind === 'checkpoints' || s.kind === 'mapIcons' || s.kind === 'spawns') {
        finalOffset = 0;
      }
      // what is under the middle of it, as when it is dragged along the ground (an object may have its origin at a corner)
      const at = s.kind === 'objects' ? box.getCenter(new THREE.Vector3()) : s.item;
      let z = groundUnder(this, at.x, at.y, Math.max(s.item.z + 1.0, box.max.z + 0.1), notOf(this, this.selection), true)?.z ?? null;
      const water = this.vp.water?.levelUnder(s.item.x, s.item.y, s.item.z + 1.0) ?? null;
      const over = s.kind === 'checkpoints' ? this.waterOver(s.item.x, s.item.y, s.item.z) : null;
      if (over !== null) z = over;
      else if (water !== null && (z === null || water > z) && s.item.z - finalOffset > water - 2) {
        z = water;
        if (s.kind === 'vehicles' && isBoat(s.item.model)) finalOffset = boatFloat(-bottomOffset);
      }
      if (z === null) continue;
      const lean = this.snap.tilt && s.kind === 'objects' && !s.item.attach?.to && (z !== water || s.item.lean) ? leanOnGround(this, startOf(this, s), notOf(this, this.selection)) : null;
      updates.set(s.uid, lean || { z: round(z + finalOffset) });
    }
    if (!updates.size) return false;
    const byProject = new Map();
    for (const uid of updates.keys()) {
      const p = this.findProjectOf(uid);
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(uid);
    }
    for (const [p, uids] of byProject.entries()) {
      p.updateItems('Colocar na superfície', uids, (o) => { Object.assign(o, updates.get(o.uid)); this.keepAttached(o); });
    }
    this.attachGizmo();
    this.refreshSelectionBoxes();
    return true;
  }

  // Takes the camera to what is selected, near or far according to its size and on a side it is seen from (editor/framing.js)
  focusSelection() {
    // a spawn point alone is seen from its front (where its arrow points): from behind, the camera would be in the wall
    const only = this.selection.length === 1 && this.kindOf(this.selection[0]) === 'spawns' ? this.findProjectOf(this.selection[0])?.find(this.selection[0]) : null;
    if (only) for (const inside of [false, true]) {
      const v = frontView(only.x, only.y, only.z, only.rz, ...(inside ? [INSIDE_VIEW.dist, INSIDE_VIEW.up] : []));
      if (clearBetween(this.pickTargets(), this.vp.camera, v.pos, v.at)) { this.vp.fly.goTo(v.pos, v.at); this.streamer.invalidate(); return; }
    }
    // (an item that is not drawn in the 3D, such as a GangZone chosen in the map list, has no place to go to)
    if (this.selection.length) { const uids = [...this.selection]; this.frameOn(() => ({ nodes: uids.map(u => this.nodes.get(u)).filter(Boolean) })); return; }
    if (this.worldSelection.length) {
      const list = [...this.worldSelection];
      this.frameOn(() => {
        const nodes = list.map(i => this.streamer.shown.get(i.index)).filter(Boolean);
        return nodes.length ? { nodes } : { box: new THREE.Box3().setFromPoints(list.map(i => new THREE.Vector3(i.x, i.y, i.z))).expandByScalar(4) };
      });
    } else if (this.vegSelection.length) {
      const box = new THREE.Box3();
      for (const v of this.vegSelection) {
        if (v.triVerts) for (let i = 0; i + 2 < v.triVerts.length; i += 3) box.expandByPoint(new THREE.Vector3(v.triVerts[i], v.triVerts[i + 1], v.triVerts[i + 2]));
        else box.expandByPoint(new THREE.Vector3(v.x, v.y, v.z)).expandByPoint(new THREE.Vector3(v.x, v.y, v.z + 1));
      }
      this.focusBox(box);
    }
  }

  // what(): { nodes } or { box }, asked again once the map around it has loaded (a place that was far away): only then its walls and
  // the real size of the item are known. The second look is given up as soon as the camera is moved
  frameOn(what) {
    const { camera, fly } = this.vp, go = () => {
      const view = frameView(this.vp, this.pickTargets(), what());
      if (!view) return false;
      fly.goTo(view.pos, view.at);
      this.streamer.invalidate();
      return true;
    };
    clearTimeout(this._frameAgain);
    if (!go()) return;
    const pose = () => { const g = fly.goal(); return [g.pos.x, g.pos.y, g.pos.z, Math.cos(g.yaw), Math.sin(g.yaw), g.pitch].map(v => v.toFixed(3)).join(); };
    const mine = pose(), started = performance.now();
    let calm = 0;
    const look = () => {
      if (pose() !== mine || performance.now() - started > 12000) return;
      const st = this.streamer, busy = st.dirty || st.loading > 0 || st.stats.pending > 0;
      calm = busy ? 0 : calm + 1;
      if (calm >= 2) { if (performance.now() - started > 700) go(); return; }      // (all was there already: the first view stands)
      this._frameAgain = setTimeout(look, 200);
    };
    this._frameAgain = setTimeout(look, 200);
  }

  focusBox(box) { if (!box.isEmpty()) { const b = box.clone(); this.frameOn(() => ({ box: b })); } }

  // Takes the camera to the edit arrows (selection center), keeping the current view direction
  focusGizmo(distance = 18) {
    if (!this.tc.object) { this.focusSelection(); return; }
    const center = this.pivot.getWorldPosition(new THREE.Vector3());
    const pos = center.clone().addScaledVector(this.vp.fly.direction(), -distance);
    pos.z = Math.max(pos.z, center.z + distance * 0.3);
    this.vp.fly.goTo(pos, center);
    this.streamer.invalidate();
  }

  goTo(x, y, z, yaw) {
    this.vp.fly.setPose(new THREE.Vector3(x, y, z), yaw ?? this.vp.fly.yaw, -0.25);
    this.streamer.invalidate();
  }

  // Removes the selected map buildings (and optionally their LOD)
  removeWorldSelection() {
    const list = this.worldSelection;
    if (!list.length) return;
    const items = [];
    const isNearby = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3;
    for (const inst of list) {
      items.push({ kind: 'removed', model: inst.id, x: inst.x, y: inst.y, z: inst.z, radius: 0.25, name: inst.def.model });
      if (this.removeLodToo && inst.lodRef) {
        const l = inst.lodRef;
        const inProj = this.project.removed.some(r => r.model === l.id && isNearby(r, l));
        const inBatch = items.some(r => r.model === l.id && isNearby(r, l));
        if (!inProj && !inBatch) items.push({ kind: 'removed', model: l.id, x: l.x, y: l.y, z: l.z, radius: 0.25, name: l.def.model });
      }
    }
    const label = items.length > 1 ? `Remover ${items.length} prédios` : 'Remover prédio';
    this.project.addItems(label, items);
    this.worldSelection = [];
    this.refreshSelectionBoxes();
    this.emit('selection');
  }

  // Turns map buildings into editable objects (removes the originals and creates copies)
  convertWorldSelection() {
    const list = this.worldSelection;
    if (!list.length) return;
    const items = [];
    const isNearby = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3;
    const taken = new Set(list), withLod = new Set(), mp = this.project.mode !== 'sp';
    let shared = 0;
    for (const inst of list) {
      // the far version goes with the building (one of them, when the LOD is of several), unless others that stay need it
      const lod = this.removeLodToo ? inst.lodRef : null, others = lod ? othersOfLod(inst, taken, this.project.removed) : [];
      const carries = lod && !others.length && !withLod.has(lod);
      if (carries) withLod.add(lod);
      if (others.length) shared = Math.max(shared, others.length);
      const far = mp && lod && !others.length ? mpFar(inst) : 0;
      const q = new THREE.Quaternion(-inst.qx, -inst.qy, -inst.qz, inst.qw);
      const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
      items.push({ kind: 'removed', model: inst.id, x: inst.x, y: inst.y, z: inst.z, radius: 0.25, name: inst.def.model });
      items.push({
        kind: 'objects', model: inst.id, x: round(inst.x), y: round(inst.y), z: round(inst.z),
        rx: normDeg(e.x * R2D), ry: normDeg(e.y * R2D), rz: normDeg(e.z * R2D),
        interior: inst.interior > 0 && inst.interior !== 13 ? inst.interior : -1,
        origin: inst.src ? { file: inst.src.file, idx: inst.src.idx, x: inst.x, y: inst.y, z: inst.z } : null,
        lod: carries ? lodFrom(inst) : null, drawDist: far, streamDist: far,
      });
      if (this.removeLodToo && inst.lodRef) {
        const l = inst.lodRef;
        const inProj = this.project.removed.some(r => r.model === l.id && isNearby(r, l));
        const inBatch = items.some(r => r.model === l.id && isNearby(r, l));
        if (!inProj && !inBatch) items.push({ kind: 'removed', model: l.id, x: l.x, y: l.y, z: l.z, radius: 0.25, name: l.def.model });
      }
    }
    const label = list.length > 1 ? `Tornar ${list.length} prédios editáveis` : 'Tornar editável';
    const uids = this.project.addItems(label, items);
    this.worldSelection = [];
    const created = uids.filter(u => this.project.kindOf(u) === 'objects');
    if (created.length) this.select(created);
    if (shared) this.emit('notice', { text: `De longe, este prédio e outros (${shared}) são um modelo só, que saiu do mapa. Para levar a versão de longe junto, desfaça e torne todos editáveis de uma vez.`, kind: 'warn' });
  }

  restoreRemoved(uids) { this.project.deleteItems('Restaurar prédio', uids); }

  restoreVegRemoved(uids) { this.project.deleteItems('Restaurar vegetação', uids); }

  // Selects all un-cleared procedural vegetation triangles belonging to a terrain model or COL file
  selectVegGroup({ modelName = null, colFile = null } = {}) {
    if (!this.vegetation) return 0;
    const items = this.vegetation.findTrisByGroup({ modelName, colFile });
    if (!items.length) return 0;
    this.selectVeg(items, false);
    return items.length;
  }

  // The ground vegetation exists only in Singleplayer: the SA-MP client turns it off, and only a mod can remove it (it patches the
  // game's collision files)
  vegRemovable() { return this.project.mode === 'sp'; }

  // Removes the vegetation of these faces in one undo step, together with the new objects in `extra`. Each terrain model keeps one
  // entry with all its faces. Returns how many faces were added and the uids of the new items.
  addVegRemovals(label, tris, extra = []) {
    if (!this.vegRemovable()) return { faces: 0, uids: [] };
    const list = this.project.vegRemoved;
    const keyOf = (model, colFile) => model + '|' + colFile;
    const have = new Map(list.map(r => [keyOf(r.model, r.colFile), r]));
    const add = new Map();
    let faces = 0;
    for (const t of tris) {
      const key = keyOf(String(t.modelName).toLowerCase(), String(t.colFile || '').toLowerCase());
      if (have.get(key)?.faces.includes(t.faceIndex)) continue;
      if (!add.has(key)) add.set(key, { entry: have.get(key), t, faces: new Set() });
      const before = add.get(key).faces.size;
      if (add.get(key).faces.add(t.faceIndex).size > before) faces++;
    }
    if (!faces && !extra.length) return { faces: 0, uids: [] };
    const touched = [...add.values()].filter(a => a.entry).map(a => a.entry.uid);
    const uids = [];
    this.project.transact(label, touched, () => {
      for (const { entry, t, faces: f } of add.values()) {
        if (entry) entry.faces = [...new Set([...entry.faces, ...f])].sort((a, b) => a - b);
        else {
          const r = makeVegRemoved({ colFile: t.colFile, model: t.modelName, faces: [...f], x: t.x, y: t.y, z: t.z });
          list.push(r);
          uids.push(r.uid);
        }
      }
      for (const it of extra) { const o = makeObject(it); this.project.objects.push(o); uids.push(o.uid); }
      return uids;
    });
    return { faces, uids };
  }

  // Removes the vegetation of the selected triangles (exported as patched collision files in Singleplayer)
  removeVegSelection() {
    if (!this.vegSelection.length) return 0;
    const { faces } = this.addVegRemovals('Remover vegetação', this.vegSelection);
    this.vegSelection = [];
    this.refreshSelectionBoxes();
    this.emit('selection');
    return faces;
  }

  // Removes the vegetation of all triangles within `radius` meters of (x, y, z) in one undo step
  removeVegInRadius(x, y, z, radius) {
    if (!this.vegetation) return 0;
    const tris = this.vegetation.findTrisInRadius(x, y, z, radius);
    if (!tris.length) return 0;
    const { faces } = this.addVegRemovals('Limpar vegetação na área', tris);
    if (!faces) return 0;
    this.vegSelection = [];
    this.refreshSelectionBoxes();
    this.emit('selection');
    return faces;
  }

  // Places editable project copies of the selected procedural 3D plants (procobj.dat)
  copyVegSelection() {
    const list = this.vegSelection.filter(v => v.kind === 'procobj' && v.modelId);
    if (!list.length) return [];
    const items = list.map(v => ({
      kind: 'objects', model: v.modelId,
      x: round(v.x), y: round(v.y), z: round(v.z),
      rx: normDeg(v.rx || 0), ry: normDeg(v.ry || 0), rz: normDeg(v.rz || 0),
      interior: -1,
    }));
    const label = items.length > 1 ? `Posicionar ${items.length} objetos iguais` : 'Posicionar outro igual';
    const uids = this.project.addItems(label, items);
    this.mode = 'translate';
    this.select(uids);
    this.emit('mode');
    this.emit('notice', { text: items.length > 1 ? `${items.length} cópias criadas em cima dos originais. Arraste as setas para mover.` : 'Cópia criada em cima do original. Arraste as setas para mover.' });
    return uids;
  }

  // Turns the selected bushes and rocks into objects of the project and removes the vegetation of their triangles (Singleplayer)
  convertVegSelection() {
    const list = this.vegSelection.filter(v => v.kind === 'procobj' && v.modelId);
    if (!list.length || !this.vegRemovable()) return [];
    const objects = list.map(v => ({
      kind: 'objects', model: v.modelId,
      x: round(v.x), y: round(v.y), z: round(v.z),
      rx: normDeg(v.rx || 0), ry: normDeg(v.ry || 0), rz: normDeg(v.rz || 0),
      interior: -1,
    }));
    const { uids } = this.addVegRemovals('Tornar vegetação editável', list, objects);
    this.vegSelection = [];
    const created = uids.filter(u => this.project.kindOf(u) === 'objects');
    if (created.length) {
      this.mode = 'translate';
      this.select(created);
      this.emit('mode');
    }
    return created;
  }

  // ------------------------------------------------------------------ materiais (SetObjectMaterial)
  // Model material indices and the original texture of each one
  slotInfo(model) { return this.models.ready.get(model)?.userData.slotInfo || []; }

  selectedObjects() { return this.selectedItems().filter(s => s.kind === 'objects'); }

  // The chosen indices only apply while there are selected objects
  fixMatSel() {
    if (!this.selectedObjects().length) this.matSel = [];
    this.updateSlotHighlight();
  }

  setMatSel(indices) {
    this.matSel = [...new Set(indices.map(i => i | 0).filter(i => i >= 0 && i <= MAX_MATERIAL_INDEX))].sort((a, b) => a - b);
    this.updateSlotHighlight();
    this.emit('slot');
  }

  toggleMatIndex(i) {
    this.setMatSel(this.matSel.includes(i) ? this.matSel.filter(x => x !== i) : [...this.matSel, i]);
  }

  pickSlot(hit, e) {
    if (this.slotHook?.(hit, e)) return;                     // the texture brush of the Textures tab takes the click
    if (!hit) { if (!e.shiftKey && !e.ctrlKey) this.setMatSel([]); return; }
    const uid = hit.object.userData.uid;
    if (!uid || this.project.kindOf(uid) !== 'objects') {
      this.emit('notice', { text: 'A troca de textura vale para objetos do projeto. Para um prédio do jogo, use "Tornar editável" ou "Posicionar outro igual" antes.', kind: 'warn' });
      return;
    }
    const k = hit.face ? hit.face.materialIndex : 0;
    const slots = hit.object.userData.slots || [0];
    const index = slots[k] ?? slots[0] ?? 0;
    this.worldSel = null;
    this.wholeProject = false;
    this.carryReset();
    if (e.ctrlKey || e.metaKey) {
      // Ctrl + click: adds or removes the index (on the same object)
      if (!this.selection.includes(uid)) this.selection = [uid];
      this.matSel = this.matSel.includes(index) ? this.matSel.filter(x => x !== index) : [...this.matSel, index].sort((a, b) => a - b);
    } else if (e.shiftKey) {
      // Shift + click: adds the object to the selection, keeping the indices
      if (!this.selection.includes(uid)) this.selection = [...this.selection, uid];
      if (!this.matSel.includes(index)) this.matSel = [...this.matSel, index].sort((a, b) => a - b);
    } else {
      this.selection = [uid];
      this.matSel = [index];
    }
    this.refreshSelectionBoxes();
    this.updateSlotHighlight();
    this.emit('selection');
    this.emit('slot');
  }

  // Highlights the chosen indices in amber, on all selected objects
  updateSlotHighlight() {
    for (const o of this.slotOverlays || []) o.parent?.remove(o);
    this.slotOverlays = [];
    if (!this.matSel.length || this.highlightOff) return;
    const wanted = new Set(this.matSel);
    for (const uid of this.selection) {
      const node = this.nodes.get(uid);
      if (!node) continue;
      node.traverse(mesh => {
        if (!mesh.isMesh || !mesh.userData.slots || mesh.userData.slotOverlay) return;
        if (!mesh.userData.slots.some(s => wanted.has(s))) return;
        const count = Array.isArray(mesh.material) ? mesh.material.length : 1;
        const mats = Array.from({ length: count }, (_, i) => (wanted.has(mesh.userData.slots[i]) ? this.slotMat : this.slotHiddenMat));
        const ov = new THREE.Mesh(mesh.geometry, count === 1 ? mats[0] : mats);
        ov.userData.noPick = true; ov.userData.slotOverlay = true;
        ov.raycast = () => {};
        mesh.add(ov);
        this.slotOverlays.push(ov);
      });
    }
  }

  // Swaps the materials of the chosen indices on several objects at once.
  // fn(currentMaterial | undefined, index) returns the new material, or null to restore the original.
  updateMaterials(label, uids, indices, fn) {
    if (!uids.length || !indices.length) return 0;
    const byProject = new Map();
    for (const u of uids) {
      const p = this.findProjectOf(u);
      if (p && p.kindOf(u) === 'objects') {
        if (!byProject.has(p)) byProject.set(p, []);
        byProject.get(p).push(u);
      }
    }
    let count = 0;
    for (const [p, ids] of byProject.entries()) {
      p.updateItems(ids.length > 1 ? `${label} (${ids.length} objetos)` : label, ids, (o) => {
        const byIndex = new Map((o.materials || []).map(m => [m.index, m]));
        for (const i of indices) {
          const next = fn(byIndex.get(i), i);
          if (next) byIndex.set(i, normalizeMaterial({ ...next, index: i }));
          else byIndex.delete(i);
        }
        o.materials = [...byIndex.values()].sort((a, b) => a.index - b.index);
      });
      count += ids.length;
    }
    return count;
  }

  // SetObjectMaterial: swaps the texture and keeps the color the index already had
  applyTexture(uids, indices, tex) {
    return this.updateMaterials('Trocar textura', uids, indices, (prev) => ({
      model: tex.model, txd: tex.txd, texture: tex.texture,
      color: tex.color !== undefined ? tex.color : (prev && !isText(prev) ? prev.color : '0'),
    }));
  }

  // Changes only the color (materialcolor); with no new texture, uses modelid -1 / "none"
  applyColor(uids, indices, color) {
    return this.updateMaterials('Mudar cor', uids, indices, (prev) => {
      const base = prev && !isText(prev) ? prev : { model: -1, txd: 'none', texture: 'none' };
      const m = { ...base, color };
      return keepsTexture(m) && parseColor(color) === 0 ? null : m;
    });
  }

  // SetObjectMaterialText
  applyText(uids, indices, text) {
    return this.updateMaterials('Escrever texto', uids, indices, () => ({ ...text, kind: 'text' }));
  }

  clearMaterials(uids, indices) {
    if (indices === null) {
      const byProject = new Map();
      for (const u of uids) {
        const p = this.findProjectOf(u);
        if (p && p.kindOf(u) === 'objects') {
          if (!byProject.has(p)) byProject.set(p, []);
          byProject.get(p).push(u);
        }
      }
      let count = 0;
      for (const [p, ids] of byProject.entries()) {
        p.updateItems('Restaurar texturas', ids, (o) => { o.materials = []; o.spare = null; });
        count += ids.length;
      }
      return count;
    }
    return this.updateMaterials('Restaurar índice', uids, indices, () => null);
  }

  copyMaterials() {
    const u = this.selection[0];
    const p = this.findProjectOf(u);
    const o = p?.find(u);
    if (!o || !o.materials || !o.materials.length) return 0;
    this.materialClipboard = JSON.parse(JSON.stringify(o.materials));
    return this.materialClipboard.length;
  }

  pasteMaterials() {
    if (!this.materialClipboard) return 0;
    const byProject = new Map();
    for (const u of this.selection) {
      const p = this.findProjectOf(u);
      if (p && p.kindOf(u) === 'objects') {
        if (!byProject.has(p)) byProject.set(p, []);
        byProject.get(p).push(u);
      }
    }
    let count = 0;
    for (const [p, ids] of byProject.entries()) {
      p.updateItems('Colar texturas', ids, (o) => { o.materials = JSON.parse(JSON.stringify(this.materialClipboard)); });
      count += ids.length;
    }
    return count;
  }

  // ------------------------------------------------------------------ teclado e quadro
  // is(id, e): whether the key is the one of that action in the table of shortcuts (ui/keymap.js, the user can change them)
  handleKey(e, is) {
    if (isTyping(e)) return false;
    if (this.keyHook?.(e, is)) return true;                 // the editing tools (tape measure, turning point) come first
    if (this.placing && is('place.turn', e)) { this.rotateGhost(e.shiftKey ? -15 : 15); return true; }
    if (this.placing && is('place.turn90', e)) { this.rotateGhost(e.shiftKey ? -90 : 90); return true; }
    if (is('sel.all', e)) { this.selectAll(false, true); return true; }
    if (is('sel.clear', e)) { if (this.placing) this.cancelPlacing(); else this.clearSelection(); return true; }
    if (is('sel.duplicate', e)) { this.duplicateSelection(); return true; }
    if (is('sel.delete', e)) { this.deleteSelection(); return true; }
    if (is('mode.move', e)) { this.setMode('translate'); return true; }
    if (is('mode.rotate', e)) { this.setMode('rotate'); return true; }
    if (is('mode.texture', e)) { this.setMode('texture'); return true; }
    if (is('space.toggle', e)) { this.setSpace(this.space === 'world' ? 'local' : 'world'); return true; }
    if (is('view.focus', e)) { this.focusSelection(); return true; }
    if (is('sel.drop', e)) { this.dropToGround(); return true; }
    if (is('sel.follow', e)) { this.emit('toggle-ground'); return true; }
    if (is('sel.turn90', e) && this.selection.length) { this.rotateSelection('z', 90); return true; }
    if (this.selection.length && !this.vp.fly.looking && (is('sel.raise', e) || is('sel.lower', e))) {
      const s = e.shiftKey ? 0.05 : (this.snap.enabled ? this.snap.move : 0.25);
      this.nudge(0, 0, is('sel.raise', e) ? s : -s); return true;
    }
    return false;
  }

  frame() {
    this.streamer.update(this.vp.camera);
    this.followCameraGizmo();
    this.checkClickMark();
    if (this.nodes) {
      for (const node of this.nodes.values()) {
        if (node.userData?.isPickup) {
          node.rotation.z = pickupSpin();
        }
      }
    }
    if (this.worldSelection.length && !this._lastWorldBoxOk) { this.refreshSelectionBoxes(); }
    this._lastWorldBoxOk = !this.worldSelection.length || this.worldSelection.every(w => this.streamer.shown.has(w.index));

    // The arrows on the rings of the rotation manipulator: only while the selection is being rotated
    if (this.rotArrows) {
      const show = this.mode === 'rotate' && !this.externalGizmo && this.selection.length > 0 && this.gizmo.visible && !this.placing && this.tc.object === this.pivot && !this.dragging && !this.tc.dragging;
      this.rotArrows.style.display = show ? 'block' : 'none';
      if (show && this.vp.dom) this.placeRotateArrows();
    }

    // Updates the on-screen position and text of the floating Move / Rotate toggle button
    if (this.gizmoToggleBtn) {
      // externalGizmo: something else (the Singleplayer door markers) has the manipulator and gives its own object and mode
      const ext = this.externalGizmo;
      const curMode = ext ? ext.mode() : this.mode;
      if (ext ? !ext.object?.parent : (this.selection.length === 0 || !this.gizmo.visible || this.mode === 'texture')) {
        this.gizmoToggleBtn.style.display = 'none';
      } else {
        const v = (ext ? ext.object.position : this.pivot.position).clone().project(this.vp.camera);
        if (v.z >= 1.0) {
          this.gizmoToggleBtn.style.display = 'none';
        } else {
          const dom = this.vp.dom;
          const rect = dom ? dom.getBoundingClientRect() : null;
          if (rect) {
            const screenX = ((v.x + 1) / 2) * rect.width;
            const screenY = ((-v.y + 1) / 2) * rect.height;
            this.gizmoToggleBtn.style.left = `${screenX}px`;
            this.gizmoToggleBtn.style.top = `${screenY}px`;
            this.gizmoToggleBtn.style.display = 'inline-flex';
            if (this._lastGizmoMode !== curMode) {
              this._lastGizmoMode = curMode;
              const nextLabel = curMode === 'translate' ? 'Girar (R)' : 'Mover (G)';
              const nextIcon = curMode === 'translate' ? 'i-rotate' : 'i-move';
              this.gizmoToggleBtn.innerHTML = `<svg><use href="#${nextIcon}"/></svg><span>${nextLabel}</span>`;
            }
          }
        }
      }
    }
  }
}

function isDescendant(obj, ancestor) {
  for (let o = obj; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

// The middle of the box of a particle emitter, where its effect is (its origin is under it: 1.61 m for those of SA-MP); null for other items
function effectCenter(node) {
  let marker = null;
  node.traverse(o => { if (!marker && o.userData?.isParticle) marker = o; });
  if (!marker) return null;
  node.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(marker).getCenter(new THREE.Vector3());
}

// The box of the parts of an item that can be clicked, without what only shows it (the name of a particle effect hangs
// under its box and a dashed line joins the box to the object's origin, so they must not touch the ground)
export function solidBox(node) {
  node.updateWorldMatrix(true, true);
  // an invisible model (an effect) is its marker alone: the empty mesh of its file sits at the origin, under the marker
  let marker = null;
  node.traverse(o => { if (!marker && o.userData?.isInvisibleMarker) marker = o; });
  if (marker) node = marker;
  const box = new THREE.Box3(), part = new THREE.Box3();
  // (the tuning parts of a car are not clicked on their own, but they are part of it: the wheels put in their place hide the stock
  // ones, and without them the car sat on its body, with the wheels inside the ground)
  const walk = (o) => {
    if ((o.userData?.noPick && !o.userData?.isVehicleComp) || o.visible === false) return;
    if (o.isMesh && o.geometry) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    }
    for (const c of o.children) walk(c);
  };
  walk(node);
  return box.isEmpty() ? new THREE.Box3().setFromObject(node) : box;
}

export function getLocalBox(obj) {
  let b = obj.userData?.box || obj.children?.[0]?.userData?.box;
  if (!b) {
    const box = new THREE.Box3();
    obj.traverse(c => {
      if (c.isMesh && c.geometry) {
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        box.union(c.geometry.boundingBox);
      }
    });
    // with nothing drawn yet (its model is still coming) a box of 1 m is lent, but not kept: kept, it stayed around the origin
    // after the model came (an effect showed its manipulator and the dot of its attachment under it)
    if (box.isEmpty()) return new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    b = obj.userData.box = box;
  }
  return b;
}

function getAlignmentPoints(obj) {
  const b = getLocalBox(obj);
  const min = b.min, max = b.max;
  const midX = (min.x + max.x) * 0.5, midY = (min.y + max.y) * 0.5, midZ = (min.z + max.z) * 0.5;
  const pts = [
    // 8 model vertices / corners
    new THREE.Vector3(min.x, min.y, min.z),
    new THREE.Vector3(max.x, min.y, min.z),
    new THREE.Vector3(min.x, max.y, min.z),
    new THREE.Vector3(max.x, max.y, min.z),
    new THREE.Vector3(min.x, min.y, max.z),
    new THREE.Vector3(max.x, min.y, max.z),
    new THREE.Vector3(min.x, max.y, max.z),
    new THREE.Vector3(max.x, max.y, max.z),
    // 6 face centers for level snapping
    new THREE.Vector3(min.x, midY, midZ),
    new THREE.Vector3(max.x, midY, midZ),
    new THREE.Vector3(midX, min.y, midZ),
    new THREE.Vector3(midX, max.y, midZ),
    new THREE.Vector3(midX, midY, min.z),
    new THREE.Vector3(midX, midY, max.z),
    // Object center
    new THREE.Vector3(midX, midY, midZ),
  ];
  obj.updateMatrixWorld(true);
  const mw = obj.matrixWorld;
  return pts.map(p => p.applyMatrix4(mw));
}

function findMagneticSnap(sourceObj, candidateNodes, maxDist = 0.8) {
  if (!candidateNodes || !candidateNodes.length) return null;
  const srcPts = getAlignmentPoints(sourceObj);
  let bestDelta = null;
  let minDistSq = maxDist * maxDist;
  const srcPos = new THREE.Vector3(), tgtPos = new THREE.Vector3();
  sourceObj.getWorldPosition(srcPos);

  for (const target of candidateNodes) {
    if (!target || target === sourceObj) continue;
    target.getWorldPosition(tgtPos);
    if (srcPos.distanceTo(tgtPos) > 40) continue;

    const tgtPts = getAlignmentPoints(target);
    for (const sp of srcPts) {
      for (const tp of tgtPts) {
        const dSq = sp.distanceToSquared(tp);
        if (dSq < minDistSq) {
          minDistSq = dSq;
          bestDelta = tp.clone().sub(sp);
        }
      }
    }
  }
  return bestDelta;
}
