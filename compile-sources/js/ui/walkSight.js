// SPDX-License-Identifier: MPL-2.0
// The sight of the weapon in "Test in editor", drawn as the game draws it, with its own pictures: a quarter of each one, four times. The ring of the weapons
// aimed over the shoulder opens at each shot and closes again, the rocket launchers have four corners, the sniper rifle and the camera their own frames. Over who
// is under it, the triangle of the game with the color of his health.
import * as THREE from 'three';
import { app } from './common.js';
import { sprite } from './walkHud.js';

export const SIGHT = { x: 0.53, y: 0.4 };                    // where the ring is, in parts of the screen
const LEAST = 0.2, CLOSES = 2.07;                            // the smallest ring, and how fast it closes (1/s)
const OPENS = { 22: 1, 23: 1.6, 24: 5.6, 28: 0.8, 29: 1, 30: 1.2, 31: 1.2, 32: 0.8 };      // how much each shot opens it
const PLAIN = new Set([25, 26, 27, 33, 37, 38]);             // the ones whose ring stays as it is
const NO_SIGHT = new Set([41, 42]);
const FRAMES = { 34: ['sniper', 'snipercrosshair', 210, 210], 43: ['camera', 'cameracrosshair', 256, 192] };       // [txd, picture, half of its width and of its height (of 640 x 448)]
const CORNER = 22.5, CORNERS = 42.5;                         // the corners of the launchers: how big, and how far from the middle
const pictures = new Map();
function frame(id) {
  if (!pictures.has(id)) {
    pictures.set(id, null);
    app.texlib?.large(FRAMES[id][0], FRAMES[id][1]).then(async (url) => {
      if (!url) return;
      const img = new Image();
      img.src = url;
      await img.decode();
      pictures.set(id, img);
      URL.revokeObjectURL(url);
    }).catch(() => { });
  }
  return pictures.get(id);
}

export class Sight {
  constructor(canvas) {
    this.canvas = canvas; canvas.hidden = true; this.open = 0; this.key = '';
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    geo.setAttribute('glow', new THREE.BufferAttribute(new Float32Array([1, 0, 0]), 1));
    this.mark = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() } }, vertexShader: 'attribute float glow; varying float vA; void main() { vA = glow; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform vec3 color; varying float vA; void main() { gl_FragColor = vec4( color, vA ); }', transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    Object.assign(this.mark, { frustumCulled: false, renderOrder: 892, visible: false, raycast() { } });
    this.mark.userData.noPick = this.mark.userData.inGame = true;
    app.vp.scene.add(this.mark);
  }
  shot(id) { this.open += OPENS[id] || 0; }
  // How big the ring of a weapon is now (world/combat.js weaponOf)
  size(g, low) {
    const k = 0.5 / (g.accuracy || 1);
    if (g.id === 37) return 0.5;
    if (g.id === 33 || g.id === 38) return LEAST;
    if (PLAIN.has(g.id)) return Math.max(LEAST, k);
    return Math.max(LEAST, (1 + 0.5 * this.open) * Math.min(1, 15 / (g.range || 15)) * k * (low ? 0.5 : 1));
  }
  // g: the weapon he aims with (null: none), low: crouched, first: from his eyes, over: who is under it
  draw(dt, g, { low = false, first = false, over = null } = {}) {
    const c = this.canvas, on = !!g && !NO_SIGHT.has(g.id);
    this.open *= Math.exp(-CLOSES * dt);
    if (this.open < 0.01) this.open = 0;
    this.over(on && !first ? over : null, g);
    c.hidden = !on;
    if (!on) { this.key = ''; return; }
    const own = first && FRAMES[g.id], img = own ? frame(g.id) : sprite(first ? 'siterocket' : 'sitem16'), r = first ? 0 : this.size(g, low), key = `${g.id},${first},${c.width},${c.height},${!!img},${Math.round(r * 200)}`;
    if (key === this.key) return;
    this.key = key;
    const x = c.getContext('2d'), { width: W, height: H } = c, ux = W / 640, uy = H / 448;
    x.clearRect(0, 0, W, H);
    const four = (cx, cy, w, h, far = 0, high = 0) => {
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { x.setTransform(sx, 0, 0, sy, cx, cy); if (img) x.drawImage(img, -(far || w), -(high || h), w, h); }
      x.setTransform(1, 0, 0, 1, 0, 0);
    };
    if (own) {
      const w = own[2] * ux, h = own[3] * uy, cx = W / 2, cy = H / 2;
      four(cx, cy, w, h);
      x.fillStyle = '#000';
      for (const [a, b, l, m] of [[0, 0, W, cy - h], [0, cy + h, W, H], [0, cy - h - 1, cx - w, h * 2 + 2], [cx + w, cy - h - 1, W, h * 2 + 2]]) x.fillRect(a, b, l, m);
    } else if (first) four(W / 2, H / 2, CORNER * ux, CORNER * uy, CORNERS * ux, CORNERS * uy);
    else {
      const cx = SIGHT.x * W, cy = SIGHT.y * H;
      if (r === LEAST) { x.fillStyle = '#fff'; x.fillRect(cx - 1, cy - 1, 2, 2); }
      four(cx, cy, 32 * r * ux, 32 * r * uy);
    }
  }
  // The triangle over the head of who is under the sight: from green to red with his health, upside down over an enemy
  over(p, g) {
    const m = this.mark, away = p && Math.hypot(p.x - app.vp.camera.position.x, p.y - app.vp.camera.position.y);
    m.visible = !!p && !p.dead && !p.down && away < (g.range || 60);
    if (!m.visible) return;
    const s = 0.175 + 0.825 * Math.max(0, Math.min(1, (away - 10) * 0.02)), e = app.vp.camera.matrixWorld.elements, P = m.geometry.attributes.position, z = p.z + 2, rx = e[0] * s, ry = e[1] * s, rz = e[2] * s, ux = e[4] * s, uy = e[5] * s, uz = e[6] * s, foe = p.role === 'enemy';
    if (foe) { P.setXYZ(0, p.x, p.y, z); P.setXYZ(1, p.x + rx + ux, p.y + ry + uy, z + rz + uz); P.setXYZ(2, p.x - rx + ux, p.y - ry + uy, z - rz + uz); } else { P.setXYZ(0, p.x + ux, p.y + uy, z + uz); P.setXYZ(1, p.x + rx, p.y + ry, z + rz); P.setXYZ(2, p.x - rx, p.y - ry, z - rz); }
    P.needsUpdate = true;
    const k = Math.max(0, Math.min(1, p.health / (p.full || 100)));
    m.material.uniforms.color.value.setRGB(1 - k, k, 0);
  }
  dispose() { this.mark.removeFromParent(); this.mark.geometry.dispose(); this.mark.material.dispose(); this.canvas.remove(); }
}
