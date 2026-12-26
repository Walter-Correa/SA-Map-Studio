// SPDX-License-Identifier: MPL-2.0
// Map streaming: decides which instances appear according to the camera,
// loads models on demand (closest first) and toggles LOD <-> detailed.
import * as THREE from 'three';
import { iplQuaternion } from './models.js';
import { modelSizes } from './modelSizes.js';

const CELL = 200;
const BEFORE_WATER = 1.5;   // render order: after the map, before the water and the grass (2)
// An instance of an interior of the game (13 is not an interior: the game uses it for pieces of the open world)
const isInteriorInst = (inst) => inst.interior > 0 && inst.interior !== 13;
// A model of the game with hours (tobj section of the IDE: the beams of daylight and the shadows of the interiors, the lit windows
// of the night...) is only there from the hour it comes on to the hour it goes off, as in the game
const inHours = (def, hour) => {
  if (def.type !== 'tobj' || !(def.timeOn >= 0) || !(def.timeOff >= 0)) return true;
  return def.timeOn > def.timeOff ? hour >= def.timeOn || hour < def.timeOff : hour >= def.timeOn && hour < def.timeOff;
};
const MAX_ADD_PER_PASS = 60;   // objects created in a single update (the rest comes in the next frames)

export class WorldStreamer {
  constructor(gamedata, models, scene) {
    this.gd = gamedata;
    this.models = models;
    this.root = new THREE.Group();
    this.root.name = 'mundo';
    this.root.matrixAutoUpdate = false;
    scene.add(this.root);
    this.root.userData.inGame = true;   // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
    this.grid = new Map();
    this.shown = new Map();     // instance index -> Object3D
    this.queue = new Set();     // model ids waiting to load
    this.loading = 0;
    this.maxConcurrent = 12;
    this._frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._sphere = new THREE.Sphere();
    this.hidden = new Set();    // hidden instances (the RemoveBuilding of the projects on the map)
    this.hiddenOwn = this.hidden;    // the ones the open project hides by itself
    this.gone = null;           // the ones struck out of their place in "Test in editor" (ui/walkStreet.js)
    this.hold = null;           // a camera that alone moves the loading for a while (ui/radarPhoto.js)
    this.hiddenIpls = new Set(); // map files turned off in the editor only (ui/gameMods.js)
    this.hour = 10;             // the hour of the map (setHour)
    this.settings = { drawScale: 1.0, maxDistance: 500, showLod: true, enabled: true };
    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.dirty = true;
    this.stats = { shown: 0, pending: 0 };
    this._q = new THREE.Quaternion();
    this.readInstances();
  }

  // Takes the instances of the game data: when the editor opens and when other mods of the Modloader are shown (ui/gameMods.js)
  readInstances() {
    const gamedata = this.gd, instances = gamedata.instances;
    this.root.clear();
    this.shown.clear();
    this.grid = new Map();                       // (a new one: what was kept about the old map is found by it)
    this.byModel = null;                         // model id -> its instances (ofModel)
    this.pendingOrder = [];
    this.dirty = true;
    for (const inst of instances) {
      const k = this.key(inst.x, inst.y);
      let c = this.grid.get(k);
      if (!c) this.grid.set(k, (c = []));
      c.push(inst);
    }
    // The pieces of the interiors 6 m or more in size (walls, floors, the rooms) follow the view distance; the furniture inside keeps its
    // own short distance (the interiors are crowded: all of them far away halved the frame rate). The sizes come from the collisions,
    // read a moment after the map opens.
    setTimeout(() => modelSizes(gamedata).then(sizes => {
      for (const inst of instances) {
        const s = isInteriorInst(inst) && !inst.isLod && sizes.get(inst.id);
        if (s && Math.max(s[0], s[1], s[2]) >= 6) inst.interiorFar = true;
      }
      this.dirty = true;
    }).catch(() => {}), 3000);
  }

  key(x, y) { return Math.floor(x / CELL) + ',' + Math.floor(y / CELL); }

  setHidden(set, own = set) { this.hidden = set; this.hiddenOwn = own; this.dirty = true; }
  invalidate() { this.dirty = true; }
  // hour: the hour of the map (Vision menu), whole hours as the clock of the game
  setHour(hour) {
    hour = Math.floor(hour) || 0;
    if (hour !== this.hour) { this.hour = hour; this.dirty = true; }
  }

  instanceVisibleByFilter(inst) {
    // the open world and the interiors are always shown together (the interiors are high above the map)
    return !this.hidden.has(inst.index) && !this.gone?.has(inst.index) && !this.hiddenIpls.has(inst.ipl) && inHours(inst.def, this.hour);
  }

  drawDistance(inst) {
    const d = inst.def.drawDist * this.settings.drawScale;
    // The view distance sets how far the LODs reach; detailed models load the way they always did (own distance, capped by it)
    if (inst.isLod) return Math.max(d, this.settings.maxDistance);
    // The structures of the interiors of the game have no LOD: they appear as far as the view distance goes (their own distance is short)
    if (inst.interiorFar) return this.settings.maxDistance;
    return Math.min(d, this.settings.maxDistance);
  }

  // camera: the viewport camera (position and direction decide the loading order)
  update(camera, force = false) {
    if (!this.settings.enabled) return;
    if (this.hold && camera !== this.hold) return;          // (a photo of the radar loads its own place: ui/radarPhoto.js)
    const camPos = camera.position;
    this.models.pumpUploads?.(3);
    const now = performance.now();
    if (!force && !this.dirty && camPos.distanceToSquared(this.lastPos) < 25) {
      if (this.trimAt && now > this.trimAt) this.trim(this.modelBudget || 300);        // (the camera stopped: what it left behind goes too)
      return;
    }
    if (!force && now - (this.lastUpdate || 0) < 120) return;
    this.lastUpdate = now;
    this.lastPos.copy(camPos);
    this.dirty = false;
    const wanted = new Map();
    const range = Math.max(this.settings.maxDistance, this.settings.showLod ? Math.max(3000, this.settings.maxDistance * 1.3) * this.settings.drawScale : 0);
    const cx = Math.floor(camPos.x / CELL), cy = Math.floor(camPos.y / CELL);
    const r = Math.ceil(range / CELL);
    const needModel = new Map(); // id -> priority (lower = sooner)
    const near = this.near = new Set();                    // the models around, drawn or about to be
    const lodCandidates = [];
    // What is in front of the camera loads first
    camera.updateMatrixWorld();
    this._frustum.setFromProjectionMatrix(this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const prio = (inst, dist) => {
      this._sphere.center.set(inst.x, inst.y, inst.z);
      this._sphere.radius = 40;
      return this._frustum.intersectsSphere(this._sphere) ? dist : dist * 3 + 150;
    };
    // Preloads a bit beyond the view distance, so the object is ready by the time it appears
    const prefetch = 1.25;
    for (let gx = cx - r; gx <= cx + r; gx++) {
      for (let gy = cy - r; gy <= cy + r; gy++) {
        const cell = this.grid.get(gx + ',' + gy);
        if (!cell) continue;
        for (const inst of cell) {
          if (!this.instanceVisibleByFilter(inst)) continue;
          const dx = inst.x - camPos.x, dy = inst.y - camPos.y, dz = inst.z - camPos.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const dd = this.drawDistance(inst);
          if (dist > dd * (inst.isLod ? 1 : prefetch)) continue;
          if (inst.isLod) { if (this.settings.showLod) lodCandidates.push([inst, dist]); continue; }
          near.add(inst.id);
          // Modelo detalhado
          const inRange = dist <= dd;
          if (this.models.ready.has(inst.id)) { if (inRange && this.models.ready.get(inst.id)) wanted.set(inst.index, inst); }
          else needModel.set(inst.id, Math.min(needModel.get(inst.id) ?? 1e9, prio(inst, dist) + (inRange ? 0 : 400)));
        }
      }
    }
    // LOD: appears while some nearby child is not ready yet or is out of range
    for (const [lod, dist] of lodCandidates) {
      let covered = false;
      if (lod.children && lod.children.length) {
        covered = true;
        for (const ch of lod.children) {
          if (!this.instanceVisibleByFilter(ch)) continue;
          if (!wanted.has(ch.index)) { covered = false; break; }
        }
      }
      if (covered) continue;
      if (this.models.ready.has(lod.id)) { if (this.models.ready.get(lod.id)) wanted.set(lod.index, lod); }
      else needModel.set(lod.id, Math.min(needModel.get(lod.id) ?? 1e9, prio(lod, dist) * 0.6));
    }
    // Removes what left
    for (const [idx, obj] of this.shown) {
      if (!wanted.has(idx)) { this.root.remove(obj); this.shown.delete(idx); }
    }
    // Adds what entered, a few dozen per pass: creating hundreds of objects in one frame made the view stutter
    let added = 0;
    for (const [idx, inst] of wanted) {
      if (this.shown.has(idx)) continue;
      if (added >= MAX_ADD_PER_PASS) { this.dirty = true; this.lastUpdate = 0; break; }
      added++;
      const obj = this.models.instantiate(inst.id);
      if (!obj) continue;
      obj.position.set(inst.x, inst.y, inst.z);
      obj.quaternion.copy(iplQuaternion(inst, this._q));
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
      obj.updateMatrixWorld(true);
      obj.userData.instance = inst;
      // (what goes below the level of the sea is drawn before the water, as in the game: the sand of the beaches would hide the water over it)
      const wet = inst.wet || (obj.userData.box?.min.z ?? 0) + inst.z < 0;
      obj.traverse(o => { o.userData.instance = inst; if (wet && o.renderOrder > BEFORE_WATER) o.renderOrder = BEFORE_WATER; });
      this.root.add(obj);
      this.shown.set(idx, obj);
    }
    // Loading queue, closest first
    const order = [...needModel.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]);
    this.pendingOrder = order;
    this.pump();
    this.stats.shown = this.shown.size;
    this.stats.pending = order.length;
    // From time to time releases models that were left behind; right away (down to what is still needed) when the view
    // distance was reduced or the LODs were turned off, so the memory goes back down
    if (this.trimNext || now - (this.lastEvict || 0) > 5000) {
      this.lastEvict = now;
      for (const inst of wanted.values()) near.add(inst.id);
      this.trim(this.trimNext ? 0 : (this.modelBudget || 300));
      this.trimNext = false;
    } else this.trimAt ||= this.lastEvict + 5000;            // (too soon after the last time: when the camera stops here, as after a poster, it is done then)
  }

  // The models left behind leave memory, when there are more than the budget. The ones used a moment ago wait for the next time
  trim(budget) {
    const keep = new Set(this.keepModels ? this.keepModels() : []);
    for (const id of this.near || []) keep.add(id);
    for (const id of this.queue) keep.add(id);
    this.models.evict(keep, budget);
    this.trimAt = this.models.waiting ? performance.now() + 5000 : 0;
  }

  pump() {
    const order = this.pendingOrder || [];
    while (this.loading < this.maxConcurrent && order.length) {
      const id = order.shift();
      if (this.queue.has(id) || this.models.ready.has(id)) continue;
      this.queue.add(id);
      this.loading++;
      this.models.getModel(id).finally(() => {
        this.loading--;
        this.queue.delete(id);
        this.dirty = true;
        this.pump();
      });
    }
  }

  // List of world objects visible for clicking (raycast)
  pickables() { return this.root.children; }

  // Runs fn for each instance of the squares of the grid that reach within `radius` m of x, y (not yet by its own distance)
  eachNear(x, y, radius, fn) {
    const x1 = Math.floor((x + radius) / CELL), y1 = Math.floor((y + radius) / CELL);
    for (let gx = Math.floor((x - radius) / CELL); gx <= x1; gx++) for (let gy = Math.floor((y - radius) / CELL); gy <= y1; gy++) {
      const cell = this.grid.get(gx + ',' + gy);
      if (cell) for (const inst of cell) fn(inst);
    }
  }

  // Every instance of a model
  ofModel(id) {
    if (!this.byModel) {
      this.byModel = new Map();
      for (const inst of this.gd.instances) { const l = this.byModel.get(inst.id); if (l) l.push(inst); else this.byModel.set(inst.id, [inst]); }
    }
    return this.byModel.get(id) || [];
  }

  // Instances near a point (to remove buildings)
  instancesNear(x, y, z, radius, id = -1) {
    const out = [];
    const take = (inst) => {
      if (id !== -1 && inst.id !== id) return;
      const dx = inst.x - x, dy = inst.y - y, dz = inst.z - z;
      if (dx * dx + dy * dy + dz * dz <= radius * radius) out.push(inst);
    };
    if (id !== -1 && radius > CELL) this.ofModel(id).forEach(take);
    else this.eachNear(x, y, radius, take);
    return out;
  }
}
