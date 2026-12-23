// SPDX-License-Identifier: MPL-2.0
// The night vision and the thermal goggles in "Test in editor": the button puts them on and takes them off, with the same animation. The picture gets green and
// everything is lit, or everything is cold but the people; both with the noise of the game over it.
import { app } from './common.js';

const KIND = { 44: 'night', 45: 'heat' }, PUT_ON = 0.8, NOISE = 128;
// How strong the noise is, and the flash of light of the night vision when it is turned on (s)
const GRAIN = { night: 0.19, heat: 0.25 }, WARM_UP = 0.8;
const HOT = [1, 0.32, 0.06], COLD = [0.05, 0.05, 0.9], COOLS = 10;           // who lives, who has been dead for COOLS s

export class WalkVision {
  // people(): everybody who is warm, { ped, dead, diedFor (s) }
  constructor(layer, people) {
    this.people = people; this.t = 0; this.kind = null; this.next = null; this.lit = new Map();
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = NOISE;
    const d = x.createImageData(NOISE, NOISE);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    // (a small picture that repeats, moved to another place in every frame)
    const box = this.box = document.createElement('div');
    box.className = 'walk-grain'; box.hidden = true; box.style.backgroundImage = `url(${c.toDataURL()})`;
    layer.prepend(box);
  }
  // Puts on what he has in his hand, or takes it off; false: it is not a pair of goggles
  use(id, fight) {
    if (!KIND[id]) return false;
    fight.gesture('goggles', 'goggles_put_on', PUT_ON);
    this.next = { kind: this.kind === KIND[id] ? null : KIND[id], at: this.t + PUT_ON * 0.6 };
    return true;
  }
  set(kind) {
    const g = app.vp.gameLight;
    this.kind = kind; this.since = this.t;
    this.box.hidden = !kind;
    if (kind) this.box.style.opacity = GRAIN[kind];
    if (g) { g.vision = kind; g.boost = 0; g.key = ''; }
    if (kind !== 'heat') this.cool();
  }
  cool() { for (const [m, was] of this.lit) m.emissive.copy(was); this.lit.clear(); }
  tick(dt) {
    this.t += dt;
    if (this.next && this.t >= this.next.at) { const { kind } = this.next; this.next = null; this.set(kind); }
    if (!this.kind) return;
    this.box.style.backgroundPosition = [0, 0].map(() => (Math.random() * NOISE | 0) + 'px').join(' ');
    const g = app.vp.gameLight, boost = this.kind === 'night' ? Math.max(0, 1 - (this.t - this.since) / WARM_UP) : 0;
    if (g && g.boost !== boost) { g.boost = boost; g.key = ''; }
    if (this.kind !== 'heat') return;
    for (const p of this.people()) {
      const k = p.dead ? Math.min(1, (p.diedFor || 0) / COOLS) : 0;
      p.ped?.traverse((o) => { for (const m of [o.material].flat()) if (m?.emissive) { if (!this.lit.has(m)) this.lit.set(m, m.emissive.clone()); m.emissive.setRGB(...HOT.map((v, i) => v + (COLD[i] - v) * k)); } });
    }
  }
  dispose() { if (this.kind) this.set(null); this.box.remove(); }
}
