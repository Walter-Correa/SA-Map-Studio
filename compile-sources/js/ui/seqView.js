// SPDX-License-Identifier: MPL-2.0
// The marks of the sequence chosen in the Sequences tab (ui/seqPanel.js) on the map: a numbered label where each step leads, its checkpoint as a
// ring, the start marker (Singleplayer) and a line through them in order. Only while the tab is open; nothing here takes a click.
import * as THREE from 'three';
import { app } from './common.js';
import { t } from './i18n.js';
import { stepPlace, usesPoint } from '../editor/sequences.js';
import { chosenSequence, chosenStep } from './seqPanel.js';

let group = null, shown = false;
const noPick = (o) => { o.userData.noPick = true; o.raycast = () => {}; return o; };

function badge(text, on) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  ctx.font = '600 26px Barlow, Arial, sans-serif';
  const W = Math.ceil(ctx.measureText(text).width + 28), H = 40;
  c.width = W; c.height = H;
  ctx.fillStyle = on ? 'rgba(240,166,48,0.95)' : 'rgba(16,18,22,0.82)';
  ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, 10); ctx.fill();
  ctx.fillStyle = on ? '#2a1b04' : '#f2f4f7'; ctx.font = '600 26px Barlow, Arial, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 14, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(W * 0.05, H * 0.05, 1);
  s.renderOrder = 13;
  return noPick(s);
}
function ring(x, y, z, r, color) {
  const pts = [];
  for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2; pts.push(new THREE.Vector3(x + Math.cos(a) * r, y + Math.sin(a) * r, z + 0.2)); }
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }));
  l.renderOrder = 12;
  return noPick(l);
}

function drop() {
  if (!group) return;
  app.vp.scene.remove(group);
  group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
  group = null;
}
export function drawSeqMarks() {
  drop();
  const s = shown && chosenSequence();
  if (!s) { app.vp?.requestRender?.(); return; }
  const p = app.project, sp = p.mode === 'sp', open = chosenStep(), line = [];
  group = noPick(new THREE.Group());
  if (sp) {
    const b = badge(t('Início'), open < 0);
    b.position.set(s.start.x, s.start.y, s.start.z + 3);
    group.add(b, ring(s.start.x, s.start.y, s.start.z, 1.2, 0xffd84a));   // (the size of the marker in the game)
    line.push(new THREE.Vector3(s.start.x, s.start.y, s.start.z + 1));
  }
  s.steps.forEach((st, i) => {
    const at = stepPlace(p, st);
    if (!at) return;
    const b = badge(String(i + 1), i === open);
    b.position.set(at.x, at.y, at.z + 3);
    group.add(b);
    if (usesPoint(st)) group.add(ring(at.x, at.y, at.z, st.size / 2, st.type === 'reach' ? 0xff5a52 : 0xffd84a));
    line.push(new THREE.Vector3(at.x, at.y, at.z + 1));
  });
  if (line.length > 1) {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), new THREE.LineDashedMaterial({ color: 0xf0a630, dashSize: 2, gapSize: 1.2, depthTest: false, transparent: true, opacity: 0.8 }));
    l.computeLineDistances();
    l.renderOrder = 11;
    group.add(noPick(l));
  }
  app.vp.scene.add(group);
  app.vp.requestRender?.();
}
export function showSeqMarks(on) {
  if (shown === on) { if (on) drawSeqMarks(); return; }
  shown = on;
  drawSeqMarks();
}
export function setupSeqView() {
  app.on('seq-view', () => { if (shown) drawSeqMarks(); });
  app.on('project-change', () => { if (shown) drawSeqMarks(); });
  app.on('project', () => showSeqMarks(false));
}
