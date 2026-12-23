// SPDX-License-Identifier: MPL-2.0
// The streets of the game drawn over the map near the camera (Singleplayer): a ribbon with arrows for each lane, on the side of the road where it is, the
// sidewalks, the routes of the boats and the points. Everything goes in one mesh, made again when the camera goes away from where it was made, the
// network changes or other kinds are shown; what is behind a building or a hill shows faintly. Also finds what is under the pointer.
import * as THREE from 'three';
import { laneOffsets } from './trafficNet.js';

export const COLORS = { car: 0x4fc3f7, highway: 0xffa726, boat: 0x7e8cff, ped: 0x8bd45a, off: 0xa8adb5, sel: 0xffeb3b, back: 0xff6d1f, draw: 0xff5ca8, fit: 0x00e5c0 };
export const NODE_COLORS = { joint: 0xffffff, end: 0xff7359 };   // the points where three stretches or more meet, and the ones with one or none
const REACH = 420, REMAKE = 60;                   // m: how far from the camera it is drawn, and how far the camera goes before it is drawn again
const LIFT = 0.3, ARROWS = 16;                    // m: over the ground; between two arrows of a lane
const DOTS = 260;                                 // m: how far the points are drawn
const PICK_POINT = 11, PICK_LINE = 8;             // px
const FLASH = 5;                                  // s a point flashes for

const rgb = (hex) => { const c = new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace); return [c.r, c.g, c.b]; };
const RGB = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, rgb(v)]));
const JOINT = rgb(NODE_COLORS.joint), END = rgb(NODE_COLORS.end);

export class TrafficView {
  constructor(scene, camera, net) {
    this.scene = scene; this.camera = camera; this.net = net;
    this.group = new THREE.Group();
    this.group.userData.noPick = true;
    this.shown = { car: true, boat: true, ped: true };
    this.sel = { nodes: new Set(), links: new Set() };
    this.nodes = []; this.links = [];             // what is drawn
    this.at = null;
    const flat = { vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false };
    this.over = new THREE.MeshBasicMaterial({ ...flat, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    this.faint = new THREE.MeshBasicMaterial({ ...flat, opacity: 0.16, depthTest: false });
    this.dots = new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false, map: roundDot() });
    this.dotsOver = this.dots.clone();
    this.dotsOver.depthTest = false;
    scene.add(this.group);
  }

  // Every frame: whether it has to be drawn again. true while a point is flashing (the screen has to be drawn again)
  tick() {
    const c = this.camera.position;
    if (!this.at || Math.hypot(c.x - this.at.x, c.y - this.at.y) > REMAKE) this.draw();
    return this.flashing();
  }
  // A ring that pulses around a point for a few seconds, over everything, so it is found at once (the Diagnosis takes the camera to it)
  flash(id) {
    const n = this.net.node(id);
    this.flashing(true);
    if (!n) return;
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([n.x, n.y, n.z + LIFT + 0.05], 3));
    const mat = new THREE.PointsMaterial({ size: 40, sizeAttenuation: false, color: COLORS.sel, transparent: true, depthTest: false, depthWrite: false, fog: false, map: ringMap() });
    this.ring = new THREE.Points(geo, mat);
    Object.assign(this.ring, { renderOrder: 994, frustumCulled: false, raycast: () => {} });
    this.ring.userData.noPick = true;
    this.ring.userData.since = performance.now();
    this.scene.add(this.ring);
  }
  flashing(end = false) {
    const r = this.ring;
    if (!r) return false;
    const s = (performance.now() - r.userData.since) / 1000;
    if (end || s > FLASH) { this.scene.remove(r); r.geometry.dispose(); r.material.dispose(); this.ring = null; return false; }
    const f = (s * 1.5) % 1;
    r.material.size = 24 + f * 40;
    r.material.opacity = 1 - f * 0.8;
    return true;
  }
  colorOf(n, l = null) {
    if (n.off) return RGB.off;
    return n.type !== 'car' ? RGB[n.type] : n.highway || (l && this.net.node(l.b).highway) ? RGB.highway : RGB.car;
  }

  draw() {
    const { net } = this, c = this.camera.position;
    this.at = { x: c.x, y: c.y };
    const box = { x: c.x, y: c.y }, pos = [], col = [];
    const near = (n) => Math.hypot(n.x - c.x, n.y - c.y) <= REACH;
    this.links = net.linksNear(box, box, REACH).filter((l) => { const a = net.node(l.a), b = net.node(l.b); return this.shown[a.type] && (near(a) || near(b)); });
    this.nodes = net.nodesNear(c.x, c.y, REACH).filter(n => this.shown[n.type]);
    for (const l of this.links) this.drawLink(pos, col, l, this.sel.links.has(l.key) ? RGB.sel : null);
    this.group.clear();
    this.geo?.dispose(); this.dotGeo?.dispose(); this.selGeo?.dispose();
    this.selGeo = null;
    this.geo = buffer(pos, col, 4);
    const main = new THREE.Mesh(this.geo, this.over), behind = new THREE.Mesh(this.geo, this.faint);
    main.renderOrder = 991; behind.renderOrder = 990;
    this.group.add(behind, main);
    const dp = [], dc = [], sp = [], sc = [];
    for (const n of this.nodes) {
      const on = this.sel.nodes.has(n.id);
      if (!on && Math.hypot(n.x - c.x, n.y - c.y) > DOTS) continue;
      const ways = net.linksOf(n.id).length, mark = on ? RGB.sel : n.fit ? RGB.fit : ways > 2 ? JOINT : ways < 2 ? END : this.colorOf(n);
      (on ? sp : dp).push(n.x, n.y, n.z + LIFT + 0.05); (on ? sc : dc).push(...mark);
    }
    this.dotGeo = buffer(dp, dc, 3);
    const dots = new THREE.Points(this.dotGeo, this.dots);
    dots.renderOrder = 992;
    this.group.add(dots);
    if (sp.length) { this.selGeo = buffer(sp, sc, 3); const p = new THREE.Points(this.selGeo, this.dotsOver); p.renderOrder = 993; this.group.add(p); }
    this.group.traverse(o => { o.frustumCulled = false; o.raycast = () => {}; o.userData.noPick = true; });
  }

  drawLink(pos, col, l, color = null) {
    const a = this.net.node(l.a), b = this.net.node(l.b), own = color || this.colorOf(a.off || !b.off ? a : b, l), way = color && this.sel.way?.get(l.key);
    if (a.type === 'ped') { ribbon(pos, col, a, b, 0, 0.3, own, 0.85); return; }
    ribbon(pos, col, a, b, 0, a.type === 'boat' ? 0.5 : 0.12, own, 0.5);
    for (const [p, q, from] of [[a, b, l.a], [b, a, l.b]]) for (const off of laneOffsets(l, from)) lane(pos, col, p, q, off, way && way !== from ? RGB.back : own, a.type === 'boat' ? 0.8 : 0.5);
  }

  // ---------------------------------------------------------------- under the pointer
  screen(p) {
    const r = this.rect, v = this.tmp ||= new THREE.Vector3();
    v.set(p.x, p.y, p.z + LIFT).project(this.camera);
    return v.z > 1 || v.z < -1 ? null : { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }
  // The point or the stretch under the mouse: { node } or { link, f }. far: the distance of the map there (what is behind it does not count)
  pick(e, dom, far = Infinity, type = null) {
    this.rect = dom.getBoundingClientRect();
    const cam = this.camera.position, seen = (p) => Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) < far + 3;
    let best = null, bd = PICK_POINT;
    for (const n of this.nodes) {
      if (type && n.type !== type) continue;
      const s = this.screen(n), d = s && Math.hypot(s.x - e.clientX, s.y - e.clientY);
      if (s && d < bd && seen(n)) { bd = d; best = { node: n.id }; }
    }
    if (best) return best;
    bd = PICK_LINE;
    for (const l of this.links) {
      const a = this.net.node(l.a), b = this.net.node(l.b);
      if (!a || !b || (type && a.type !== type)) continue;
      // (one that goes behind the camera has no line on the screen)
      const onScreen = (p, q) => {
        const u = this.screen(p), v = this.screen(q);
        if (!u || !v) return null;
        const dx = v.x - u.x, dy = v.y - u.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((e.clientX - u.x) * dx + (e.clientY - u.y) * dy) / l2)) : 0;
        return { t, x: u.x + dx * t, y: u.y + dy * t, d: Math.hypot(u.x + dx * t - e.clientX, u.y + dy * t - e.clientY) };
      };
      let s = onScreen(a, b);
      if (!s) continue;
      if (a.type !== 'ped' && s.d >= PICK_LINE && s.d < 250) {                 // a click on one of its lanes is on it too, and one between them
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, rx = (b.y - a.y) / len, ry = (a.x - b.x) / len;
        const own = s;
        for (const off of [...laneOffsets(l, l.a), ...laneOffsets(l, l.b).map(o => -o)]) {
          const o = onScreen({ x: a.x + rx * off, y: a.y + ry * off, z: a.z }, { x: b.x + rx * off, y: b.y + ry * off, z: b.z });
          if (!o) continue;
          if (o.d < s.d) s = o;
          if (s.d >= PICK_LINE && o.d + own.d < Math.hypot(o.x - own.x, o.y - own.y) + 2) s = { t: own.t, d: PICK_LINE - 0.5 };
        }
      }
      const { t, d } = s;
      if (d >= bd) continue;
      // the place on the map of a place on the screen: the farther end weighs less
      const da = Math.hypot(a.x - cam.x, a.y - cam.y, a.z - cam.z), db = Math.hypot(b.x - cam.x, b.y - cam.y, b.z - cam.z), f = t * da / (t * da + (1 - t) * db || 1);
      if (!seen({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f })) continue;
      bd = d; best = { link: l.key, f };
    }
    return best;
  }

  // ---------------------------------------------------------------- the street being drawn
  // lines: [{ pts, type, go, back, mid, walkAt }]; marks: the places clicked
  drawDraft(draft) {
    if (this.draft) { this.scene.remove(this.draft); this.draft.traverse(o => o.geometry?.dispose()); this.draft = null; }
    if (!draft?.marks.length) return;
    const pos = [], col = [], g = this.draft = new THREE.Group(), { pts, o } = draft;
    for (let i = 1; i < pts.length; i++) {
      const l = { a: 'a', b: 'b', go: o.go, back: o.back, mid: o.mid };
      if (o.type === 'ped') ribbon(pos, col, pts[i - 1], pts[i], 0, 0.35, RGB.draw, 0.95);
      else {
        for (const off of laneOffsets(l, 'a')) lane(pos, col, pts[i - 1], pts[i], off, RGB.draw, 0.6, 6);
        for (const off of laneOffsets(l, 'b')) lane(pos, col, pts[i], pts[i - 1], off, RGB.draw, 0.6, 6);
        if (o.walk && o.type === 'car') for (const s of [1, -1]) ribbon(pos, col, pts[i - 1], pts[i], o.walkAt * s, 0.35, RGB.ped, 0.9);
      }
    }
    const geo = buffer(pos, col, 4), main = new THREE.Mesh(geo, this.over), behind = new THREE.Mesh(geo, this.faint);
    main.renderOrder = 995; behind.renderOrder = 994;
    const dots = new THREE.Points(buffer(draft.marks.flatMap(p => [p.x, p.y, p.z + LIFT]), draft.marks.flatMap(p => (p.id || p.link ? [1, 1, 1] : RGB.draw)), 3), this.dotsOver);
    dots.renderOrder = 996;
    g.add(behind, main, dots);
    g.traverse(m => { m.frustumCulled = false; m.raycast = () => {}; m.userData.noPick = true; });
    this.scene.add(g);
  }

  dispose() {
    this.flashing(true);
    this.drawDraft(null);
    this.scene.remove(this.group);
    this.geo?.dispose(); this.dotGeo?.dispose(); this.selGeo?.dispose();
    for (const m of [this.over, this.faint, this.dots, this.dotsOver]) m.dispose();
  }
}

function buffer(pos, col, size) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, size));
  return g;
}

// A flat band from a to b, `off` m to the right of the way and `w` m wide
function ribbon(pos, col, a, b, off, w, c, alpha) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, rx = dy / len, ry = -dx / len, l = off - w / 2, r = off + w / 2, za = a.z + LIFT, zb = b.z + LIFT;
  const v = [a.x + rx * l, a.y + ry * l, za, a.x + rx * r, a.y + ry * r, za, b.x + rx * r, b.y + ry * r, zb, b.x + rx * l, b.y + ry * l, zb];
  for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); col.push(c[0], c[1], c[2], alpha); }
}
// A lane: its band and the arrows of its way
function lane(pos, col, a, b, off, c, w, every = ARROWS) {
  ribbon(pos, col, a, b, off, w, c, 0.75);
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy);
  if (len < 3) return;
  const ux = dx / len, uy = dy / len, n = Math.max(1, Math.round(len / every)), wide = w * 2.2, long = w * 4;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n * len, x = a.x + ux * s + uy * off, y = a.y + uy * s - ux * off, z = a.z + dz * s / len + LIFT + 0.02;
    pos.push(x + ux * long / 2, y + uy * long / 2, z, x - ux * long / 2 + uy * wide, y - uy * long / 2 - ux * wide, z, x - ux * long / 2 - uy * wide, y - uy * long / 2 + ux * wide, z);
    for (let k = 0; k < 3; k++) col.push(c[0], c[1], c[2], 1);
  }
}

let dotMap = null;
let ring = null;
function ringMap() {
  if (ring) return ring;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.lineWidth = 10; g.strokeStyle = '#222'; g.stroke();
  g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
  return (ring = new THREE.CanvasTexture(c));
}
function roundDot() {
  if (dotMap) return dotMap;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(16, 16, 14, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#222'; g.stroke();
  return (dotMap = new THREE.CanvasTexture(c));
}
