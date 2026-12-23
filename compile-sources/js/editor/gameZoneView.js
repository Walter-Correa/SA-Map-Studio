// SPDX-License-Identifier: MPL-2.0
// The game zones on the map (Create > Game > Areas, tab Game zones): the outline and a faint fill of each zone of the kinds shown, flat at the
// height of the ground in its middle and drawn over everything, so that a neighbourhood can be seen whole from far. The zone under the mouse
// lights up with its name; the chosen one stays lit. With the population colors on, each navigation zone takes the color of its kind of
// population (the legend is in the bar of the tab).
import * as THREE from 'three';
import { boxOf, cullCorners } from '../formats/gameZones.js';

export const KIND_COLORS = { zone: 0x4fc3f7, cull: 0xffa726, auzo: 0xce93d8, tcyc: 0xfff176 };
// One color for each kind of population (formats/gameZones.js POP_TYPES)
export const POP_COLORS = [0x42a5f5, 0xd7b46a, 0xec407a, 0x8bc34a, 0xffd54f, 0x26a69a, 0x8d6e63, 0xe53935, 0x29b6f6, 0x7e57c2,
  0x66bb6a, 0xff7043, 0x5c6bc0, 0xbdbdbd, 0x9ccc65, 0xab47bc, 0x78909c, 0xffa000, 0x00acc1, 0xf06292];

// The outline of a zone on the ground: [[x, y]...]
export function outlineOf(e) {
  if (e.kind === 'cull') return cullCorners(e);
  if (e.kind === 'auzo' && e.sphere) return Array.from({ length: 40 }, (_, k) => [e.x + e.r * Math.cos(k / 20 * Math.PI), e.y + e.r * Math.sin(k / 20 * Math.PI)]);
  const b = boxOf(e);
  return [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2]];
}
export function middleOf(e) {
  if (e.kind === 'cull') return [e.cx, e.cy, e.cz];
  if (e.kind === 'auzo' && e.sphere) return [e.x, e.y, e.z];
  const b = boxOf(e);
  return [(b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, (b.z1 + b.z2) / 2];
}
// The range of heights of a zone (a sphere: its center +- the radius)
export function heightsOf(e) {
  if (e.kind === 'cull') return [Math.min(e.z1, e.z2), Math.max(e.z1, e.z2)];
  if (e.kind === 'auzo' && e.sphere) return [e.z - e.r, e.z + e.r];
  const b = boxOf(e);
  return [b.z1, b.z2];
}

const noPick = (o) => { o.userData.noPick = true; o.raycast = () => {}; o.frustumCulled = false; return o; };
const hex = (c) => '#' + (c & 0xFFFFFF).toString(16).padStart(6, '0');

function labelSprite(text, sub, color) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const font = '600 30px Barlow, Arial, sans-serif', small = '500 21px Barlow, Arial, sans-serif';
  ctx.font = font; const w1 = ctx.measureText(text).width;
  ctx.font = small; const w2 = sub ? ctx.measureText(sub).width : 0;
  const W = Math.ceil(Math.max(w1 + 40, w2) + 28), H = sub ? 74 : 48;
  c.width = W; c.height = H;
  ctx.fillStyle = 'rgba(16,18,22,0.82)'; ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, 9); ctx.fill();
  ctx.fillStyle = hex(color); ctx.beginPath(); ctx.roundRect(12, 15, 18, 18, 4); ctx.fill();
  ctx.fillStyle = '#f2f4f7'; ctx.font = font; ctx.textBaseline = 'middle'; ctx.fillText(text, 40, 25);
  if (sub) { ctx.font = small; ctx.fillStyle = '#b8c0cc'; ctx.fillText(sub, 14, 56); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false }));
  s.scale.set(W * 0.0007, H * 0.0007, 1);
  s.center.set(0.5, 0);
  s.renderOrder = 1001;
  return noPick(s);
}

// A zone bigger than WIDE m² (a city, the whole state) is not filled: it would cover everything inside it
const WIDE = 4e6;
const wide = (o) => { let a = 0; for (let i = 0; i < o.length; i++) { const [x1, y1] = o[i], [x2, y2] = o[(i + 1) % o.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2 > WIDE; };

export class GameZoneOverlay {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'gameZones';
    this.lit = new THREE.Group();
    this.group.add(this.lit);
    this.parts = [];
  }
  show(on) {
    if (on && !this.group.parent) this.scene.add(this.group);
    if (!on && this.group.parent) this.scene.remove(this.group);
  }
  dropAll(list) { for (const o of list) { o.parent?.remove(o); o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); } }

  // zones: the ones to draw; colorOf(e) -> color; zAt(e) -> the height to draw it at
  build(zones, colorOf, zAt, { fill = 0.07 } = {}) {
    this.dropAll(this.parts);
    this.parts = [];
    const line = [], lineCol = [], tri = [], triCol = [], c = new THREE.Color();
    for (const e of zones) {
      const o = outlineOf(e), z = zAt(e);
      c.setHex(colorOf(e));
      for (let i = 0; i < o.length; i++) {
        const [ax, ay] = o[i], [bx, by] = o[(i + 1) % o.length];
        line.push(ax, ay, z, bx, by, z); lineCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      if (wide(o)) continue;                 // (a city or the whole state: only its outline, or it would cover the zones inside it)
      for (let i = 1; i + 1 < o.length; i++) {
        tri.push(o[0][0], o[0][1], z, o[i][0], o[i][1], z, o[i + 1][0], o[i + 1][1], z);
        for (let k = 0; k < 3; k++) triCol.push(c.r, c.g, c.b);
      }
    }
    if (line.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));
      const l = noPick(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false, fog: false })));
      l.renderOrder = 996;
      this.group.add(l); this.parts.push(l);
    }
    if (tri.length && fill > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(triCol, 3));
      const m = noPick(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: fill, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide })));
      m.renderOrder = 995;
      this.group.add(m); this.parts.push(m);
    }
  }

  // The zones lit: [{ zone, color, z, name, sub, strong }] (the one under the mouse, the chosen one)
  light(list) {
    this.dropAll([...this.lit.children]);
    for (const { zone, color, z, name, sub, strong } of list) {
      const o = outlineOf(zone);
      const shape = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ShapeGeometry(shape);
      g.translate(0, 0, z);
      const m = noPick(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: wide(o) ? 0.05 : strong ? 0.3 : 0.2, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide })));
      m.renderOrder = 997;
      const pts = o.map(([x, y]) => new THREE.Vector3(x, y, z)); pts.push(pts[0].clone());
      const l = noPick(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false })));
      l.renderOrder = 998;
      this.lit.add(m, l);
      // the vertical edges of the box, from its floor to its roof (a navigation zone reaches far up and down: only a little of it)
      const [lo, hi] = heightsOf(zone), z0 = Math.max(lo, z - 40), z1 = Math.min(hi, z + 80);
      if (z1 > z0 && zone.kind !== 'auzo') {
        const v = [];
        for (const [x, y] of o) v.push(new THREE.Vector3(x, y, z0), new THREE.Vector3(x, y, z1));
        const s = noPick(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(v), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, fog: false })));
        s.renderOrder = 998;
        this.lit.add(s);
      }
      if (name) {
        const [mx, my] = middleOf(zone), sp = labelSprite(name, sub, color);
        sp.position.set(mx, my, z + 2);
        this.lit.add(sp);
      }
    }
  }
  dispose() { this.dropAll([...this.lit.children]); this.dropAll(this.parts); this.parts = []; this.show(false); }
}
