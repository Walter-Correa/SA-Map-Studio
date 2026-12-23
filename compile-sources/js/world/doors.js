// SPDX-License-Identifier: MPL-2.0
// Markers of the doors (entrances and exits): yellow outside, blue inside, with an arrow where the player stands after going through.
// In Multiplayer each side also shows what marks it in the game: the pickup (its model, turning) or the red checkpoint.
import * as THREE from 'three';
import { markerBase, MARKER_R, MARKER_ORDER, RING_Z } from './spawn.js';
import { createCheckpointNode } from './checkpoints.js';
import { createPickupFallbackMesh, pickupSpin } from './pickups.js';
import { renderLabelCanvas } from './labels.js';
import { doorSideSet, doorCpSize, doorLanding, DOOR_PICKUP_Z, DOOR_LABEL_Z } from '../editor/project.js';

const D2R = Math.PI / 180;
// The pickup and the 3D text of a door stand above its marker (the player's feet) as the exported Pawn creates them
// (editor/gameScripts.js): the pickup at DOOR_PICKUP_Z + mp.pickupZ, the text at DOOR_LABEL_Z + mp.labelZ
const LABEL_COLOR = '#FFD54F';
let group = null;
let spinning = false;

function nameSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(0,0,0,.6)';
  g.fillRect(0, 8, 256, 48);
  g.fillStyle = color;
  g.fillText(text, 128, 44);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sprite.scale.set(4, 1, 1);
  sprite.renderOrder = MARKER_ORDER + 10;
  sprite.userData.noPick = true;
  return sprite;
}

function marker(door, side) {
  const out = side === 'out';
  const css = out ? '#ffc83d' : '#4cc9f0';
  const hex = out ? 0xffc83d : 0x4cc9f0;
  const g = new THREE.Group();
  const at = door[side];
  g.position.set(at.x, at.y, at.z);
  g.rotation.z = (+at.rot || 0) * D2R; // 0 degrees = north; the arrow points where the player faces
  g.userData.doorUid = door.uid;
  g.userData.side = side;
  // the same base as the spawn point (the size of the area that sets the door off is a field of its own)
  // (with its flat arrow: where the player appears and which way they face, 0 degrees = north)
  for (const m of markerBase(hex)) { m.userData.noPick = true; g.add(m); }
  // The name is shared by the two sides (the game joins them by it): the inside one is shown as the exit
  const label = nameSprite(out ? (door.name || '?') : (door.name || '?').replace(/^ENT_/, 'EXT_'), css);
  label.position.z = 3.2;
  g.add(label);
  g.userData.noPick = true;
  return g;
}

// Multiplayer: the 3D text of a side (Create3DTextLabel, the size of the editor's 3D texts), where the game shows it. The doors create it
// without the test of line of sight, so in the game it shows over everything (the pickup, the walls), as here
function textLabel(text, z) {
  const { canvas, width, height } = renderLabelCanvas(text, LABEL_COLOR);
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.set(width * 0.0075, height * 0.0075, 1);
  sprite.position.z = z;
  sprite.renderOrder = MARKER_ORDER + 11;
  sprite.userData.noPick = true;
  return sprite;
}

// The pieces of what marks a door in the game are drawn with the markers, after the see-through pieces of the map (MARKER_ORDER)
const markerOrder = (o) => o.traverse((m) => { if (m.isMesh) m.renderOrder = MARKER_ORDER + (m.renderOrder || 0); });

// Multiplayer: where the player lands coming through the other side (doorLanding: out of the reach of this marker, along its arrow),
// a small ring on the ground with a dashed line from the arrow; at a door that lets vehicles through, also the outline of a car
// where the driver lands
function landingMarks(door, g, hex) {
  const at = doorLanding(door);
  const flat = () => new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const foot = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 20), flat());
  foot.position.set(0, at.foot, RING_Z);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), flat());
  dot.position.set(0, at.foot, RING_Z);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, MARKER_R * 1.9, RING_Z), new THREE.Vector3(0, at.foot - 0.28, RING_Z)]),
    new THREE.LineDashedMaterial({ color: hex, dashSize: 0.15, gapSize: 0.1, transparent: true, depthWrite: false }));
  line.computeLineDistances();
  const parts = [foot, dot, line];
  if (door.mp && !door.mp.onFoot) {
    const w = 1.0, l = 2.3, y = at.car;
    const car = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-w, y - l], [w, y - l], [w, y + l], [-w, y + l]].map(([x, yy]) => new THREE.Vector3(x, yy, RING_Z))),
      new THREE.LineDashedMaterial({ color: hex, dashSize: 0.3, gapSize: 0.2, transparent: true, depthWrite: false }));
    car.computeLineDistances();
    parts.push(car);
  }
  for (const m of parts) { m.renderOrder = MARKER_ORDER + 1; g.add(m); }
}

// Multiplayer: the pickup of the door (CreatePickup of the model, above the marker, turning as in the game) or its checkpoint
// (SetPlayerCheckpoint at the marker, with the size of the door's checkpoint), and the 3D text of the side when the door has one
function gameMarker(door, side, g, models) {
  const mp = door.mp || {};
  const text = String((side === 'out' ? mp.labelOut : mp.labelIn) || '').trim();
  if (mp.label && text) { const l = textLabel(text, DOOR_LABEL_Z + (+mp.labelZ || 0)); l.userData.inGame = true; g.add(l); }
  if (mp.marker === 'checkpoint') {
    // The radius is the reach across (the size: the scripts put the checkpoint's point 1 m up, at the middle of the body)
    const cp = createCheckpointNode({ size: doorCpSize(mp.cpSize) * 2 });
    markerOrder(cp);
    cp.userData.inGame = true;                       // (what the game draws too: ui/gameOnly.js)
    g.add(cp);
    return;
  }
  const holder = new THREE.Group();
  holder.position.z = DOOR_PICKUP_Z + (+mp.pickupZ || 0);
  holder.userData.pickupSpin = holder.userData.inGame = true;
  g.add(holder);
  const put = (m) => {
    if (!m) { m = createPickupFallbackMesh(mp.model); m.userData.ownsGpu = true; }
    else m.userData.shared = true; // (a light copy: the geometry and the materials belong to the loaded model)
    m.traverse((o) => { o.userData.noPick = true; });
    markerOrder(m);
    holder.add(m);
  };
  if (!models) put(null);
  else if (models.ready.has(mp.model)) put(models.instantiate(mp.model));
  else models.getModel(mp.model).then(() => { if (holder.parent?.parent === group && group) put(models.instantiate(mp.model)); });
}

// The angle of every pickup at this moment (they turn together, whatever the angle of the door)
function spinPickups() {
  if (!group) return;
  const a = pickupSpin();
  for (const g of group.children) for (const h of g.children) if (h.userData.pickupSpin) h.rotation.z = a - g.rotation.z;
}

function dispose(o) {
  if (o.userData.shared) return;
  o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose();
  for (const c of o.children) dispose(c);
}

// Rebuilds all the markers of the project's doors. opts.mp: show the pickup or the checkpoint of each side (Multiplayer); opts.vp: the
// viewport, whose frames turn the pickups; opts.models: the loader of the game's models
export function showDoorMarkers(scene, doors, opts = {}) {
  if (group) {
    scene.remove(group);
    dispose(group);
    group = null;
  }
  if (!doors?.length) return;
  group = new THREE.Group();
  group.name = 'doors';
  group.userData.noPick = true;
  for (const d of doors) {
    for (const side of ['out', 'in']) {
      if (!doorSideSet(d, side)) continue; // (a side still to be set has no place yet)
      const g = marker(d, side);
      if (opts.mp) { gameMarker(d, side, g, opts.models); landingMarks(d, g, side === 'out' ? 0xffc83d : 0x4cc9f0); }
      group.add(g);
    }
  }
  // (nothing of the doors is a surface for a click on the map: the clicks on a marker are taken in ui/doorDialog.js)
  group.traverse((o) => { o.userData.noPick = true; });
  scene.add(group);
  if (opts.vp && !spinning) { spinning = true; opts.vp.onFrame(spinPickups); }
}
