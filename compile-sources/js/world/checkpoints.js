// SPDX-License-Identifier: MPL-2.0
// Full support for Checkpoints (SetPlayerCheckpoint / CreateDynamicCP)
// e Race Checkpoints tipos 0 a 4 (SetPlayerRaceCheckpoint / CreateDynamicRaceCP).
import * as THREE from 'three';
import { vehicleSize, RACE_DEFAULT_VEHICLE } from './vehicleNames.js';

export const RACE_CHECKPOINT_TYPES = [
  { id: 0, name: '0 - Normal (Cilindro com Seta)', desc: 'Cilindro vermelho no solo com seta apontando para o próximo ponto.' },
  { id: 1, name: '1 - Chegada / Finish (Cilindro Final)', desc: 'Cilindro vermelho de chegada no solo com interior de bandeira quadriculada.' },
  { id: 2, name: '2 - Sem Seta (Apenas Cilindro)', desc: 'Cilindro vermelho no solo parado, sem seta direcional no interior.' },
  { id: 3, name: '3 - Aéreo Normal (Argola com Seta)', desc: 'Argola/anel circular vermelho suspenso no ar com seta direcional para o próximo ponto.' },
  { id: 4, name: '4 - Aéreo Chegada (Argola Final)', desc: 'Argola/anel circular vermelho de chegada suspenso no ar com interior quadriculado.' },
];

let checkeredTexture = null;
function getCheckeredTexture() {
  if (checkeredTexture) return checkeredTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const size = 16;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 128; x += size) {
      ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#ffffff' : '#181818';
      ctx.fillRect(x, y, size, size);
    }
  }
  checkeredTexture = new THREE.CanvasTexture(canvas);
  checkeredTexture.wrapS = THREE.RepeatWrapping;
  checkeredTexture.wrapT = THREE.RepeatWrapping;
  checkeredTexture.repeat.set(4, 2);
  return checkeredTexture;
}

// A race point higher than this above the ground (meters) is an air one (a ring) when its kind is automatic
export const AIR_HEIGHT = 6;
export const pointAir = (cp) => cp.airMode === 'air' || (cp.airMode !== 'ground' && cp.airMode !== 'water' && Boolean(cp.airAuto));
// What a race point stands on: 'air' (a ring), 'water' or 'ground' (the same cylinder in the game). A race on the water has no ground
// points. With airMode 'auto' it comes from airAuto and waterAuto, which the editor works out from the map under the point
export const pointKind = (cp, race = null) => (pointAir(cp) ? 'air'
  : race?.category === 'sea' || cp.airMode === 'water' || (cp.airMode !== 'ground' && cp.waterAuto) ? 'water' : 'ground');

// The points of a race (the race checkpoints whose route is its uid), in order: routeIdx, then the order of the list
export function racePoints(checkpoints, race) {
  if (!race || !Array.isArray(checkpoints)) return [];
  return checkpoints.map((c, i) => [c, i]).filter(([c]) => c && c.route === race.uid && (c.isRace || c.cpKind === 'race'))
    .sort((a, b) => (a[0].routeIdx - b[0].routeIdx) || (a[1] - b[1])).map(([c]) => c);
}

// The starting grid: `gridCount` places in a line behind the first point, `gridCols` side by side (4.5 m apart), the first row 6 m behind
// it and each other row `gridGap` meters further (more for a vehicle bigger than that), all facing the second point. groundZ(x, y, z)
// puts each place on the ground under it (on land when it finds one up to 15 m from the start's height; in the air the first surface
// under the start; on the water the surface). Each place: { x, y, z, angle } (0 = north).
export function raceGrid(race, pts, groundZ = null) {
  if (!race || pts.length < 2) return [];
  const a = pts[0], b = pts[1];
  let dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
  const angle = ((Math.atan2(-dx, dy) * 180 / Math.PI) % 360 + 360) % 360;
  const cols = Math.max(1, race.gridCols | 0), out = [];
  // the slots fit the vehicle of the race (the wings of a plane, the rotor of a helicopter): side by side its width apart and the rows
  // its length apart, at least (4.5 m and the distance of the race); with no vehicle, the one the race gives in the air or on the water
  const size = vehicleSize(race.gridModel || RACE_DEFAULT_VEHICLE[race.category]);
  const sideGap = Math.max(4.5, size ? size[0] + 1.5 : 0), rowGap = Math.max(+race.gridGap || 8, size ? size[1] + 1.5 : 0);
  const first = Math.max(6, size ? size[1] / 2 + 3 : 0);
  for (let k = 0; k < race.gridCount; k++) {
    const back = first + Math.floor(k / cols) * rowGap, side = ((k % cols) - (cols - 1) / 2) * sideGap;
    const x = a.x - dx * back + dy * side, y = a.y - dy * back - dx * side;
    const g = groundZ ? groundZ(x, y, a.z) : null;
    const has = g !== null && g !== undefined, near = has && Math.abs(g - a.z) < 15;
    // in the air the racers start on the first surface under the start, however far down (the ground or the roof of a building; over
    // the sea, the water); on the water the slot floats at the height of the start (the surface), not on the bottom, or on a shore
    // above it; on land, on the ground near the start
    const z = race.category === 'air' ? (has && g <= a.z + 3 ? Math.max(g, 0) : a.z)
      : race.category === 'sea' ? (near && g > a.z ? g : a.z) : (near ? g : a.z);
    out.push({ x, y, z, angle });
  }
  return out;
}
// The places of a race of the Singleplayer: alone, the player starts in the middle of the first row; with rivals he takes the first place and they take the next ones
export const startGrid = (race, pts, groundZ, rivals = Math.max(0, Math.min((race.gridCount | 0) - 1, race.npcs | 0))) => raceGrid(rivals ? { ...race, gridCount: rivals + 1 } : { ...race, gridCount: 1, gridCols: 1 }, pts, groundZ);

// Points straight ahead of `cp`, in the way it came from `prev` (or to the east)
function aheadOf(cp, prev) {
  const dx = prev ? cp.x - prev.x : 0, dy = prev ? cp.y - prev.y : 0, dz = prev ? cp.z - prev.z : 0;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return { x: cp.x + 15, y: cp.y, z: cp.z };
  const d = Math.max(15, Math.min(30, len));
  return { x: cp.x + (dx / len) * d, y: cp.y + (dy / len) * d, z: cp.z + (dz / len) * d };
}

// The points of a race chain by themselves: each one points to the next; ground or air by its kind; in a sprint the last one is the finish,
// in a circuit the first one is the start and finish line and the last one leads back to it
function chainRoute(pts, race) {
  const loop = race.mode === 'circuit' && pts.length > 2;
  pts.forEach((cp, i) => {
    cp.isRace = true; cp.cpKind = 'race'; cp.hasNext = true;
    const air = pointAir(cp);
    const finish = loop ? i === 0 : (i === pts.length - 1 && pts.length > 1);
    cp.type = finish ? (air ? 4 : 1) : (air ? 3 : 0);
    const next = loop ? pts[(i + 1) % pts.length] : pts[i + 1];
    const to = next || aheadOf(cp, pts[i - 1]);
    cp.nextx = to.x; cp.nexty = to.y; cp.nextz = to.z;
  });
}

export function updateRaceCheckpointsChain(checkpoints = [], races = []) {
  if (!Array.isArray(checkpoints)) return;
  const routed = new Set();
  for (const race of races || []) {
    const pts = racePoints(checkpoints, race);
    for (const cp of pts) routed.add(cp);
    chainRoute(pts, race);
  }
  const raceCps = checkpoints.filter(c => c && (c.isRace || c.cpKind === 'race') && !routed.has(c));
  for (let i = 0; i < raceCps.length; i++) {
    const cp = raceCps[i];
    cp.isRace = true;
    if (i < raceCps.length - 1) {
      const nextCp = raceCps[i + 1];
      cp.hasNext = true;
      cp.nextx = nextCp.x;
      cp.nexty = nextCp.y;
      cp.nextz = nextCp.z;
    } else {
      // Last checkpoint in the list
      if (i > 0) {
        // Points forward, in the same direction as the checkpoint before it
        const prevCp = raceCps[i - 1];
        const fdx = cp.x - prevCp.x;
        const fdy = cp.y - prevCp.y;
        const fdz = cp.z - prevCp.z;
        const len = Math.hypot(fdx, fdy, fdz);
        if (len > 0.001) {
          const normDist = Math.max(15, Math.min(30, len));
          cp.nextx = cp.x + (fdx / len) * normDist;
          cp.nexty = cp.y + (fdy / len) * normDist;
          cp.nextz = cp.z + (fdz / len) * normDist;
        } else {
          cp.nextx = cp.x + 15;
          cp.nexty = cp.y;
          cp.nextz = cp.z;
        }
        cp.hasNext = true;
      } else {
        // First or only checkpoint created: points forward horizontally, never left without an arrow or direction
        if (cp.nextx === undefined || (cp.nextx === cp.x && cp.nexty === cp.y)) {
          cp.nextx = cp.x + 15;
          cp.nexty = cp.y;
          cp.nextz = cp.z;
        }
        cp.hasNext = true;
      }
    }
  }
}

export function createCheckpointNode(cp) {
  const group = new THREE.Group();
  const isRace = Boolean(cp.isRace || cp.cpKind === 'race');
  group.name = isRace ? `racecp_${cp.type}` : 'checkpoint';
  const radius = Math.max(1, +cp.size || 4.0) * 0.5;
  const rType = Math.max(0, Math.min(4, cp.type | 0));
  const isAirRing = isRace && (rType === 3 || rType === 4);
  const hasNext = Boolean(cp.hasNext);

  // Direction to the next point (nextx, nexty, nextz)
  const dx = (cp.nextx ?? (cp.x + 15)) - (cp.x || 0);
  const dy = (cp.nexty ?? (cp.y || 0)) - (cp.y || 0);
  const dz = (cp.nextz ?? (cp.z || 0)) - (cp.z || 0);
  const dir = new THREE.Vector3(dx, dy, dz);
  if (dir.lengthSq() < 0.001) dir.set(1, 0, 0);
  dir.normalize();

  if (isAirRing) {
    // Aerial ring (Torus) hanging in the air
    const ringHolder = new THREE.Group();
    const tube = Math.max(0.2, radius * 0.095);
    const torusGeo = new THREE.TorusGeometry(radius, tube, 16, 40);
    const torusMat = new THREE.MeshBasicMaterial({
      color: rType === 4 ? 0xff2233 : 0xff1111,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const torusMesh = new THREE.Mesh(torusGeo, torusMat);
    ringHolder.add(torusMesh);

    // Central sphere for click and selection
    const pickGeo = new THREE.SphereGeometry(Math.max(1.2, radius * 0.9), 12, 12);
    const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
    const pickMesh = new THREE.Mesh(pickGeo, pickMat);
    ringHolder.add(pickMesh);

    if (rType === 3) {
      // Type 3: Normal ring with a 3D arrow pointing in the direction of the route
      const arrow = buildDirectionArrow(radius * 0.65, 0xffbb00);
      arrow.rotation.x = Math.PI / 2;
      ringHolder.add(arrow);
    } else if (rType === 4) {
      // Type 4: Aerial finish ring filled with a checkered flag
      const discGeo = new THREE.CircleGeometry(radius * 0.98, 36);
      const discMat = new THREE.MeshBasicMaterial({
        map: getCheckeredTexture(),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      });
      ringHolder.add(new THREE.Mesh(discGeo, discMat));
    }

    const lookMat = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1));
    ringHolder.quaternion.setFromRotationMatrix(lookMat);
    group.userData.ringHolder = ringHolder;
    group.add(ringHolder);
  } else {
    // Vertical cylinder on the ground (regular Checkpoint or Race Checkpoint 0, 1, 2)
    // A regular Checkpoint is half as tall as its size (size 1 is 0.5 m tall), never more than 3 m (size 6 and up)
    const height = isRace ? Math.max(3.5, radius * 1.5) : Math.min(3, radius);
    const cylGeo = new THREE.CylinderGeometry(radius, radius, height, 32, 1, true);
    cylGeo.rotateX(Math.PI / 2);
    cylGeo.translate(0, 0, height * 0.5);

    const cylMat = new THREE.MeshBasicMaterial({
      color: isRace ? 0xff1a1a : 0xe62222,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cylMesh = new THREE.Mesh(cylGeo, cylMat);
    group.add(cylMesh);

    // Glowing ring at the base
    const ringGeo = new THREE.RingGeometry(Math.max(0.1, radius - 0.22), radius + 0.05, 36);
    ringGeo.translate(0, 0, 0.05);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff4444,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(ringGeo, ringMat));

    // Invisible cylinder for raycast
    const pickGeo = new THREE.CylinderGeometry(radius, radius, height, 16, 1, false);
    pickGeo.rotateX(Math.PI / 2);
    pickGeo.translate(0, 0, height * 0.5);
    const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
    group.add(new THREE.Mesh(pickGeo, pickMat));

    if (isRace && rType === 0) {
      // Type 0: Yellow directional arrow inside pointing in the direction of the route
      const arrow = buildDirectionArrow(Math.min(3.2, Math.max(1.3, radius * 0.68)), 0xffcc00);
      arrow.position.set(0, 0, Math.min(2.4, height * 0.45));
      const yaw = Math.atan2(dir.y, dir.x) - Math.PI / 2;
      arrow.rotation.z = yaw;
      group.userData.arrow = arrow;
      group.add(arrow);
    } else if (isRace && rType === 1) {
      // Type 1: Finish cylinder with a checkered flag texture inside
      const flagCylGeo = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, height * 0.55, 24, 1, true);
      flagCylGeo.rotateX(Math.PI / 2);
      flagCylGeo.translate(0, 0, height * 0.45);
      const flagMat = new THREE.MeshBasicMaterial({
        map: getCheckeredTexture(),
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(flagCylGeo, flagMat));

      // Horizontal disc with a checkered pattern on top of the core
      const discGeo = new THREE.CircleGeometry(radius * 0.72, 24);
      discGeo.translate(0, 0, height * 0.72);
      group.add(new THREE.Mesh(discGeo, flagMat));
    }
  }

  // Drawn after the water (2) and the models drawn last (2.5), as the game draws them: the water does not cover them
  group.traverse(o => { if (o.isMesh) o.renderOrder = 3; });

  group.userData.isCheckpoint = true;
  group.userData.kind = 'checkpoints';
  group.userData.rType = isRace ? rType : -1; // a race point whose type changed (ground/air, finish) is made again
  return group;
}

export function refreshCheckpointVisual(node, cp) {
  if (!node || !cp) return;
  const isRace = Boolean(cp.isRace || cp.cpKind === 'race');
  if (!isRace) return;
  const dx = (cp.nextx ?? (cp.x + 15)) - (cp.x || 0);
  const dy = (cp.nexty ?? (cp.y || 0)) - (cp.y || 0);
  const dz = (cp.nextz ?? (cp.z || 0)) - (cp.z || 0);
  const dir = new THREE.Vector3(dx, dy, dz);
  if (dir.lengthSq() < 0.001) dir.set(1, 0, 0);
  dir.normalize();

  if (node.userData.arrow) {
    const yaw = Math.atan2(dir.y, dir.x) - Math.PI / 2;
    node.userData.arrow.rotation.z = yaw;
  }
  if (node.userData.ringHolder) {
    const lookMat = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1));
    node.userData.ringHolder.quaternion.setFromRotationMatrix(lookMat);
  }
}

function buildDirectionArrow(len = 1.8, colorHex = 0xffcc00) {
  const arrowGroup = new THREE.Group();
  const shaftLen = len * 0.56;
  const headLen = len * 0.44;
  const shaftRadius = Math.max(0.09, len * 0.095);
  const headRadius = Math.max(0.24, len * 0.26);
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });

  // Points to +Y by default
  const shaftGeo = new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 12);
  shaftGeo.translate(0, -headLen * 0.5, 0);
  const headGeo = new THREE.ConeGeometry(headRadius, headLen, 14);
  headGeo.translate(0, shaftLen * 0.5, 0);

  arrowGroup.add(new THREE.Mesh(shaftGeo, mat));
  arrowGroup.add(new THREE.Mesh(headGeo, mat));
  return arrowGroup;
}
