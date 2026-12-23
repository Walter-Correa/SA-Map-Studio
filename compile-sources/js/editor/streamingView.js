// SPDX-License-Identifier: MPL-2.0
// Streaming view (Multiplayer): how many objects of the project a player has around him at each place of the map, against
// what one player can have. With the Streamer plugin each object exists for a player only inside its stream distance (300 m by
// default) and the plugin shows up to 500 of them at a time (Streamer_SetVisibleItems); without it, every object exists for
// everyone (999 in SA-MP 0.3.7, 1999 in open.mp) and is drawn inside its draw distance (0 = the model's own, from its IDE).
// The layer is a grid of colored squares over the map; the objects whose stream and draw distances do not match are marked.
// It also registers two checks of the map diagnosis.
import * as THREE from 'three';
import { t } from '../ui/i18n.js';
import { registerCheck, mpLimits, STREAMER, SERVER_NAMES } from './diagnosis.js';

// The distances an object gets in the exported code (pwn.js objectCall): none set = the streamer's defaults (300 / 300);
// a stream distance without a draw distance = draw distance 0, which the game takes as the model's own
export function objectDistances(o, gd, streamer) {
  const model = gd?.models.get(o.model)?.drawDist;
  const own = Number.isFinite(model) && model > 0 ? model : STREAMER.objectDraw;
  if (!streamer) return { stream: Infinity, draw: o.drawDist > 0 ? o.drawDist : own };
  if (!(o.streamDist > 0) && !(o.drawDist > 0)) return { stream: STREAMER.objectStream, draw: STREAMER.objectDraw };
  return { stream: o.streamDist > 0 ? o.streamDist : o.drawDist, draw: o.drawDist > 0 ? o.drawDist : own };
}

// The objects that count: with the streamer, the ones it creates (an object a open.mp NPC stands on stays on the server)
function countedObjects(project, streamer) {
  if (!streamer) return project.objects;
  const server = new Set((project.actors || []).map(a => a.npc?.surf?.type === 'object' ? a.npc.surf.uid : null).filter(Boolean));
  return project.objects.filter(o => !server.has(o.uid));
}

// For each cell of a grid over the map: how many objects reach its center (horizontal distance), and their mean height
export function densityGrid(project, { streamer, gd }) {
  const objs = countedObjects(project, streamer);
  if (!objs.length) return null;
  const items = objs.map(o => {
    const d = objectDistances(o, gd, streamer);
    return { x: o.x, y: o.y, z: o.z, r: Math.min(1500, streamer ? d.stream : d.draw) };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area = 0;
  for (const it of items) {
    minX = Math.min(minX, it.x - it.r); maxX = Math.max(maxX, it.x + it.r);
    minY = Math.min(minY, it.y - it.r); maxY = Math.max(maxY, it.y + it.r);
    area += Math.PI * it.r * it.r;
  }
  // the cell grows until the grid and the work stay small (at most ~160 000 cells and ~6 million marks)
  let cell = 20;
  while ((((maxX - minX) / cell) * ((maxY - minY) / cell) > 160000 || area / (cell * cell) > 6e6) && cell < 400) cell *= 1.5;
  const nx = Math.max(1, Math.ceil((maxX - minX) / cell)), ny = Math.max(1, Math.ceil((maxY - minY) / cell));
  const counts = new Uint32Array(nx * ny), zsum = new Float64Array(nx * ny);
  for (const it of items) {
    const r2 = it.r * it.r;
    const i0 = Math.max(0, Math.floor((it.x - it.r - minX) / cell)), i1 = Math.min(nx - 1, Math.floor((it.x + it.r - minX) / cell));
    const j0 = Math.max(0, Math.floor((it.y - it.r - minY) / cell)), j1 = Math.min(ny - 1, Math.floor((it.y + it.r - minY) / cell));
    for (let j = j0; j <= j1; j++) {
      const cy = minY + (j + 0.5) * cell - it.y, row = j * nx;
      for (let i = i0; i <= i1; i++) {
        const cx = minX + (i + 0.5) * cell - it.x;
        if (cx * cx + cy * cy > r2) continue;
        counts[row + i]++; zsum[row + i] += it.z;
      }
    }
  }
  let max = 0, worst = -1;
  for (let k = 0; k < counts.length; k++) if (counts[k] > max) { max = counts[k]; worst = k; }
  const limit = streamer ? STREAMER.objectsVisible : mpLimits('omp').objects;      // (while editing: the open.mp limits)
  const at = (k) => ({ x: minX + ((k % nx) + 0.5) * cell, y: minY + (Math.floor(k / nx) + 0.5) * cell, z: counts[k] ? zsum[k] / counts[k] : 0 });
  return { cell, nx, ny, minX, minY, counts, zsum, max, limit, worst: worst >= 0 ? { ...at(worst), count: max } : null, at,
    countAt: (x, y) => { const i = Math.floor((x - minX) / cell), j = Math.floor((y - minY) / cell); return i < 0 || j < 0 || i >= nx || j >= ny ? 0 : counts[j * nx + i]; } };
}

// The objects whose stream and draw distances do not match (streamer only): one that is created closer than it could be
// seen pops in late; one created farther than it is drawn takes a place of the 500 for nothing
export function distanceMismatch(project, gd, streamer) {
  if (!streamer) return { late: [], wasted: [] };
  const late = [], wasted = [];
  for (const o of countedObjects(project, true)) {
    const d = objectDistances(o, gd, true);
    if (d.stream < d.draw - 1) late.push({ o, ...d });
    else if (d.draw < d.stream - 1) wasted.push({ o, ...d });
  }
  return { late, wasted };
}

export const BANDS = [[0.5, 0x2ecc71], [0.8, 0xf1c40f], [1, 0xe67e22], [Infinity, 0xe74c3c]];
const bandColor = (ratio) => BANDS.find(b => ratio < b[0])[1];

// The layer in the 3D view
export class StreamingOverlay {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'streamingView';
    this.group.renderOrder = 998;
    this.grid = null;
  }

  clear() {
    for (const c of [...this.group.children]) { this.group.remove(c); c.geometry?.dispose(); c.material?.dispose(); if (c.isInstancedMesh) c.dispose(); }
  }

  show(on) {
    if (on && !this.group.parent) this.scene.add(this.group);
    if (!on && this.group.parent) this.scene.remove(this.group);
  }

  build(grid, marks = []) {
    this.clear();
    this.grid = grid;
    if (grid) {
      const cells = [];
      for (let k = 0; k < grid.counts.length; k++) if (grid.counts[k]) cells.push(k);
      const geo = new THREE.PlaneGeometry(grid.cell * 0.94, grid.cell * 0.94);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
      mesh.count = cells.length;
      const m = new THREE.Matrix4(), color = new THREE.Color();
      cells.forEach((k, n) => {
        const p = grid.at(k);
        m.makeTranslation(p.x, p.y, p.z);
        mesh.setMatrixAt(n, m);
        mesh.setColorAt(n, color.setHex(bandColor(grid.counts[k] / grid.limit)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 998;
      mesh.userData.noPick = true;
      mesh.raycast = () => {};
      this.group.add(mesh);
    }
    if (marks.length) {
      const pos = new Float32Array(marks.length * 3);
      marks.forEach((o, n) => { pos[n * 3] = o.x; pos[n * 3 + 1] = o.y; pos[n * 3 + 2] = o.z + 1.5; });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xff8a1f, size: 9, sizeAttenuation: false, depthTest: false, depthWrite: false, fog: false }));
      pts.frustumCulled = false;
      pts.renderOrder = 999;
      pts.userData.noPick = true;
      pts.raycast = () => {};
      this.group.add(pts);
    }
  }
}

// ---------------------------------------------------------------------------------------------- checks of the diagnosis
registerCheck('stream-density', 'mp', (ctx) => {
  if (!ctx.streamer) return [];
  const g = densityGrid(ctx.project, { streamer: true, gd: ctx.gd });
  if (!g || g.max <= g.limit) return [];
  return [{ level: 'warn', at: { x: g.worst.x, y: g.worst.y, z: g.worst.z }, uids: [],
    text: t('Objetos ao alcance do jogador num mesmo lugar: até {0}, mais que os {1} que o streamer mostra por vez. Os mais longe somem.', g.max, g.limit) }];
});

registerCheck('stream-distance', 'mp', (ctx) => {
  const { late, wasted } = distanceMismatch(ctx.project, ctx.gd, ctx.streamer);
  const out = [], p = ctx.project;
  const fix = (list, label) => ({ label, run: (keep) => {
    const to = new Map(list.filter(x => !keep || keep.has(x.o.uid)).map(x => [x.o.uid, x.draw]));
    p.updateItems(label, [...to.keys()], (o) => { o.streamDist = Math.round(to.get(o.uid) * 100) / 100; });
  } });
  if (late.length) out.push({ kind: 'late', level: 'hint', uids: late.map(x => x.o.uid), text: t('Objetos que aparecem tarde: o streamer cria cada um mais perto do que ele pode ser visto (distância de desenho).'),
    fix: fix(late, t('Stream igual à distância de desenho')) });
  if (wasted.length) out.push({ kind: 'wasted', level: 'hint', uids: wasted.map(x => x.o.uid), text: t('Objetos que ocupam vaga do streamer longe demais: são criados antes de poderem ser vistos (distância de desenho).'),
    fix: fix(wasted, t('Stream igual à distância de desenho')) });
  return out;
});

export const limitText = (grid, streamer, server) => streamer
  ? t('Limite: {0} objetos por jogador (streamer, raio de {1} m)', grid.limit, STREAMER.objectStream)
  : t('Limite: {0} objetos (CreateObject, {1})', grid.limit, SERVER_NAMES[server]);
