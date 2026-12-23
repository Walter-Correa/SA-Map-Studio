// SPDX-License-Identifier: MPL-2.0
// The areas and the world bounds on the map (editor/areas.js): a see-through volume of the area's color with its outline, and a label with
// its name and the marks of its triggers, which is what a click selects (the volume never takes the click: an area is often big and the
// camera inside it). The node sits at the anchor of the area, turned by rz; what is inside it is around the anchor.
import * as THREE from 'three';
import { SHOW_H, heightless, round, localCorners } from './areas.js';

const FILL = 0.10, FILL_ON = 0.2, EDGE = 0.75, EDGE_ON = 1;   // how much the volume and the outline show (selected: more)
let dimmed = true;                                           // the Areas tool is closed: everything a little fainter
const nodes = new Set();

// The marks of the triggers on the label
const WHEN_MARK = { enter: '→', leave: '←', stay: '⏱', key: '⌨', while: '↻' };
const hex = (c) => '#' + (c & 0xFFFFFF).toString(16).padStart(6, '0');
const noPick = (o) => { o.userData.noPick = true; o.raycast = () => {}; return o; };

function labelSprite(text, color, marks, sub = '') {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '600 26px Barlow, Arial, sans-serif', small = '500 19px Barlow, Arial, sans-serif';
  ctx.font = font;
  const w1 = ctx.measureText(text).width;
  ctx.font = small;
  const w2 = sub ? ctx.measureText(sub).width : 0;
  const mk = marks.join(' ');
  const wm = mk ? ctx.measureText(mk).width + 14 : 0;
  const W = Math.ceil(Math.max(w1 + wm, w2) + 46), H = sub ? 66 : 44;
  c.width = W; c.height = H;
  ctx.fillStyle = 'rgba(16,18,22,0.78)';
  ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, 9); ctx.fill();
  ctx.fillStyle = hex(color);
  ctx.beginPath(); ctx.roundRect(10, 13, 16, 16, 4); ctx.fill();
  ctx.fillStyle = '#f2f4f7'; ctx.font = font; ctx.textBaseline = 'middle';
  ctx.fillText(text, 34, 22);
  if (mk) { ctx.font = small; ctx.fillStyle = '#ffd166'; ctx.fillText(mk, 34 + w1 + 12, 23); }
  if (sub) { ctx.font = small; ctx.fillStyle = '#b8c0cc'; ctx.fillText(sub, 12, 49); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  const k = 0.045;
  sprite.scale.set(W * k, H * k, 1);
  sprite.renderOrder = 12;
  sprite.userData.isAreaLabel = true;
  return sprite;
}

// Walls along a closed outline from z0 to z1; `fade`: the top fades out (a shape without heights, which goes on to the sky)
function walls(outline, z0, z1, color, fade) {
  const pos = [], col = [], c = new THREE.Color(color);
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
    pos.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
    const lo = 1, hi = fade ? 0 : 1;
    col.push(c.r, c.g, c.b, lo, c.r, c.g, c.b, lo, c.r, c.g, c.b, hi, c.r, c.g, c.b, lo, c.r, c.g, c.b, hi, c.r, c.g, c.b, hi);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return g;
}
// A flat cap (floor or roof) of a closed outline
function cap(outline, z) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape);
  g.translate(0, 0, z);
  return g;
}
function loop(outline, z) {
  const pts = outline.map(([x, y]) => new THREE.Vector3(x, y, z));
  pts.push(pts[0].clone());
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function fillMat(color, vertex) {
  return new THREE.MeshBasicMaterial({ color: vertex ? 0xffffff : color, vertexColors: vertex, transparent: true, opacity: FILL, side: THREE.DoubleSide, depthWrite: false });
}

function finish(group, parts) {
  const { fills, edges } = parts;
  group.userData.setSelected = (on) => {
    const f = dimmed && !on ? 0.6 : 1;
    for (const m of fills) m.material.opacity = (on ? FILL_ON : FILL) * f;
    for (const m of edges) m.material.opacity = (on ? EDGE_ON : EDGE) * f;
  };
  group.userData.setSelected(false);
  nodes.add(group);
  group.userData.dispose = () => nodes.delete(group);
  return group;
}

// The node of an area (its shape around the anchor)
export function createAreaNode(a) {
  const group = new THREE.Group();
  group.rotation.order = 'ZXY';
  const fills = [], edges = [];
  const edgeMat = () => new THREE.LineBasicMaterial({ color: a.color, transparent: true, opacity: EDGE, depthWrite: false });
  const addFill = (g, vertex = false) => { const m = noPick(new THREE.Mesh(g, fillMat(a.color, vertex))); m.renderOrder = 4; group.add(m); fills.push(m); };
  const addEdge = (g) => { const l = noPick(new THREE.Line(g, edgeMat())); l.renderOrder = 5; group.add(l); edges.push(l); };
  let top;
  if (a.shape === 'sphere') {
    addFill(new THREE.SphereGeometry(a.r, 32, 16).rotateX(Math.PI / 2));
    const ring = Array.from({ length: 64 }, (_, k) => [a.r * Math.cos(k / 32 * Math.PI), a.r * Math.sin(k / 32 * Math.PI)]);
    addEdge(loop(ring, 0));
    const v = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 65 }, (_, k) => new THREE.Vector3(a.r * Math.cos(k / 32 * Math.PI), 0, a.r * Math.sin(k / 32 * Math.PI))));
    addEdge(v);
    top = a.r;
  } else {
    const outline = round(a) ? Array.from({ length: 48 }, (_, k) => [a.r * Math.cos(k / 24 * Math.PI), a.r * Math.sin(k / 24 * Math.PI)]) : localCorners(a);
    const free = heightless(a), h = free ? SHOW_H : a.h;
    addFill(walls(outline, 0, h, a.color, free), true);
    addFill(cap(outline, 0.05));
    if (!free) addFill(cap(outline, h));
    addEdge(loop(outline, 0.05));
    if (!free) addEdge(loop(outline, h));
    if (!round(a)) {
      const v = [];
      for (const [x, y] of outline) v.push(new THREE.Vector3(x, y, 0), new THREE.Vector3(x, y, free ? h * 0.4 : h));
      const seg = noPick(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(v), edgeMat()));
      seg.renderOrder = 5; group.add(seg); edges.push(seg);
    }
    top = free ? 6 : h;
  }
  const marks = [...new Set(a.triggers.map(t => WHEN_MARK[t.when]))];
  const label = labelSprite(a.name, a.color, marks);
  label.position.set(0, 0, top + 1.6);
  group.add(label);
  group.userData.label = label;
  group.userData.isArea = true;
  return finish(group, { fills, edges });
}

// The node of world bounds: four walls up to the sky around the rectangle, and its name
export function createBoundNode(b, { inBounds = 'Limites do mundo' } = {}) {
  const group = new THREE.Group();
  const w = b.sx / 2, d = b.sy / 2, color = 0xff7043;
  const outline = [[-w, -d], [w, -d], [w, d], [-w, d]];
  const fills = [], edges = [];
  const m = noPick(new THREE.Mesh(walls(outline, -20, 400, color, true), fillMat(color, true)));
  m.renderOrder = 4; group.add(m); fills.push(m);
  for (const z of [0.1, 40]) {
    const l = noPick(new THREE.Line(loop(outline, z), new THREE.LineBasicMaterial({ color, transparent: true, opacity: EDGE, depthWrite: false })));
    l.renderOrder = 5; group.add(l); edges.push(l);
  }
  const label = labelSprite(b.name, color, b.onSpawn ? ['⚑'] : [], inBounds);
  label.position.set(0, -d, 12);
  group.add(label);
  group.userData.label = label;
  group.userData.isBound = true;
  return finish(group, { fills, edges });
}

// The Areas tool open (bright) or closed (a little fainter)
export function setAreasDimmed(on) {
  if (dimmed === on) return;
  dimmed = on;
  for (const n of nodes) n.userData.setSelected(!!n.userData.selected);
}
export function markAreaSelected(node, on) {
  node.userData.selected = on;
  node.userData.setSelected?.(on);
}
