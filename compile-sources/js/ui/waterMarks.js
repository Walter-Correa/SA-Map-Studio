// SPDX-License-Identifier: MPL-2.0
// What the water editor (ui/waterTool.js) draws over the map: the outline of every piece of water (blue = of the game, green = of the project, violet =
// not seen in the game), the ones picked with their corners and the middles of their sides, the arrow of each current and the outline being made.
import * as THREE from 'three';
import { rectOf, rectPts, lakeShape, waterBox } from '../editor/waterModel.js';
import { ringOf, cornerAt, isLake, hasShore, shoreOf } from '../editor/waterEdit.js';

const PICKED = 0xf0a630, MINE = 0x7ad08a, GAME = 0x5fb3ff, UNSEEN = 0xc98bff, WHITE = 0xffffff, RED = 0xff5555, GRAY = 0xd8d8d8;
const OVER = 0.06;                                // m over the water

// A side of the shore of a filled basin as two 3D points
export const lineOf = (s, z) => (s.axis ? [[s.lo, s.at, z], [s.hi, s.at, z]] : [[s.at, s.lo, z], [s.at, s.hi, z]]);
// The outline of a unit as pairs of 3D points
function edgesOf(d) {
  const out = [], ring = (pts) => pts.forEach((p, i) => out.push(p, pts[(i + 1) % pts.length]));
  if (hasShore(d)) for (const s of shoreOf(d).sides) out.push(...lineOf(s, d.z));
  else ring(ringOf(d).map((_, i) => { const c = cornerAt(d, i); return [c.x, c.y, c.z]; }));
  return out;
}

// The middles of the sides that can be pulled: [x, y, z, side]
export function middlesOf(d) {
  const ring = ringOf(d), free = isLake(d) && !rectOf(d);
  return ring.map((p, i) => {
    const k = (i + 1) % ring.length, q = ring[k];
    return free || p[0] === q[0] || p[1] === q[1] ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (cornerAt(d, i).z + cornerAt(d, k).z) / 2, i] : null;
  }).filter(Boolean);
}

// The current as an arrow in the middle of the water, longer when it is stronger: where the water is seen to go, against the numbers of the file
function arrowOf(d) {
  const f = isLake(d) ? d : d.v.reduce((s, p) => ({ fx: s.fx + p.fx / d.v.length, fy: s.fy + p.fy / d.v.length }), { fx: 0, fy: 0 }), n = Math.hypot(f.fx, f.fy);
  if (n < 0.01) return [];
  const b = waterBox(d), len = Math.min(60, Math.max(6, Math.min(b.x1 - b.x0, b.y1 - b.y0) * 0.35)) * (0.5 + Math.min(1, n) / 2), x = -f.fx / n, y = -f.fy / n;
  const tip = [b.x + x * len / 2, b.y + y * len / 2, b.z], h = len * 0.2;
  return [[b.x - x * len / 2, b.y - y * len / 2, b.z], tip, tip, [tip[0] - (x + y) * h, tip[1] - (y - x) * h, b.z], tip, [tip[0] - (x - y) * h, tip[1] - (y + x) * h, b.z]];
}

export class WaterMarks extends THREE.Group {
  constructor(scene) {
    super();
    this.name = 'agua-marcas';
    const part = (Kind, order, mat) => {
      const m = new Kind(new THREE.BufferGeometry(), mat);
      m.frustumCulled = false; m.renderOrder = order; m.userData.noPick = true; m.raycast = () => {};
      this.add(m);
      return m;
    };
    const base = { vertexColors: true, transparent: true, depthWrite: false };
    this.all = part(THREE.LineSegments, 996, new THREE.LineBasicMaterial({ ...base, opacity: 0.6 }));
    this.fill = part(THREE.Mesh, 997, new THREE.MeshBasicMaterial({ color: PICKED, transparent: true, opacity: 0.12, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.tint = part(THREE.Mesh, 997, new THREE.MeshBasicMaterial({ color: PICKED, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
    this.top = part(THREE.LineSegments, 998, new THREE.LineBasicMaterial({ ...base, depthTest: false }));
    this.dots = part(THREE.Points, 999, new THREE.PointsMaterial({ ...base, size: 11, sizeAttenuation: false, depthTest: false }));
    scene.add(this);
  }

  // list: the units of the water (editor/waterEdit.js); sel: the ids picked; at, hoverHandle: the corner picked and what is under the mouse; line: the
  // outline being made; drag: what is being dragged; edit: the corners can be pulled
  draw({ list, sel, hover, at, hoverHandle, line, drag, edit }) {
    const all = [[], []], top = [[], []], dots = [[], []], fill = [], tint = [], rgb = new THREE.Color(), picked = new Set(sel);
    const put = (to, pts, color) => { rgb.setHex(color); for (const p of pts) { to[0].push(p[0], p[1], p[2] + OVER); to[1].push(rgb.r, rgb.g, rgb.b); } };
    for (const u of list) {
      // (a filled basin goes into the ground around it: only what of it is over the ground is marked, and its whole shore when it can be pulled)
      const d = u.data, mine = picked.has(u.id) || u.id === 'draft', basin = hasShore(d);
      put(basin ? (mine && edit && sel.length === 1 && !u.locked ? top : all) : mine || u.id === hover ? top : all, edgesOf(d), mine ? PICKED : d.visible === false ? UNSEEN : u.item ? MINE : GAME);
      put(mine ? top : all, arrowOf(d), mine ? PICKED : WHITE);
      if (!mine && !(basin && u.id === hover)) continue;
      for (const s of isLake(d) ? lakeShape(d).map(q => q.map(([x, y]) => [x, y, d.z])) : [d.v.map(p => [p.x, p.y, p.z])]) {
        for (const i of s.length === 4 ? [0, 1, 2, 1, 3, 2] : [0, 1, 2]) (basin ? tint : fill).push(s[i][0], s[i][1], s[i][2] + OVER);
      }
    }
    const one = edit && sel.length === 1 && list.find(u => u.id === sel[0]);
    if (one && !one.locked && hasShore(one.data)) {
      const { sides, corners } = shoreOf(one.data), { z } = one.data, now = hoverHandle < sides.length ? [sides[hoverHandle]] : corners[hoverHandle - sides.length]?.sides || [];
      for (const s of sides) if (s.shown) put(dots, [s.axis ? [(s.lo + s.hi) / 2, s.at, z] : [s.at, (s.lo + s.hi) / 2, z]], now[0] === s && now.length === 1 ? WHITE : GRAY);
      corners.forEach((c, i) => { if (c.shown || hoverHandle === sides.length + i) put(dots, [[c.x, c.y, z]], hoverHandle === sides.length + i ? WHITE : PICKED); });
      for (const s of now) if (s) put(top, lineOf(s, z), WHITE);
    } else if (one && !one.locked) {
      const n = ringOf(one.data).length;
      for (const m of middlesOf(one.data)) put(dots, [m], hoverHandle === n + m[3] ? WHITE : GRAY);
      for (let i = 0; i < n; i++) { const c = cornerAt(one.data, i); put(dots, [[c.x, c.y, c.z]], i === at ? RED : i === hoverHandle ? WHITE : PICKED); }
    }
    if (line) {
      const pts = [...line.pts, ...(line.to ? [line.to] : [])].map(p => [...p, line.z]);
      pts.forEach((p, i) => { if (i) put(top, [pts[i - 1], p], PICKED); if (i < line.pts.length) put(dots, [p], i ? PICKED : RED); });
    }
    if (drag?.kind === 'dry' && drag.rect) put(top, rectPts(drag.rect).flatMap((p, i, l) => [[...p, drag.z], [...l[(i + 1) % 4], drag.z]]), RED);
    this.set(this.all, ...all); this.set(this.top, ...top); this.set(this.dots, ...dots); this.set(this.fill, fill); this.set(this.tint, tint);
  }

  set(part, pos, col) {
    part.geometry.dispose();
    part.geometry = new THREE.BufferGeometry();
    part.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (col) part.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
}
