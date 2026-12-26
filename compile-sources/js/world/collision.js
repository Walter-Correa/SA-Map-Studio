// SPDX-License-Identifier: MPL-2.0
// The whole collision of a model (faces, boxes and spheres, each with its surface) ready to be drawn: for the collision view
// (editor/collisionView.js) and for the files of a model that is exported. Own models bring their .col, vehicles keep theirs inside the .dff.
import * as THREE from 'three';
import { colIndex } from './colIndex.js';
import { listColBlocks, colFaces } from '../formats/rwwrite.js';
import { dffCollision } from '../formats/rwbuild.js';
import { modelLibrary } from '../editor/project.js';
import { surfaceGroup } from '../data/surfaces.js';

// The parts of a collision block: { verts, faces, surf (of each face), boxes: [[min x, y, z, max x, y, z, surface]], spheres: [[x, y, z, radius, surface]] }
export function colParts(buffer, block) {
  const v = new DataView(buffer), p = block.pos, end = p + block.size, f = colFaces(buffer, block), f32 = (at) => v.getFloat32(at, true);
  const out = { verts: f?.verts || null, faces: f?.faces || null, surf: f ? Uint8Array.from(f.matAt, at => v.getUint8(at)) : null, lit: null, boxes: [], boxLit: [], spheres: [] };
  const old = v.getUint8(p + 3) === 0x4C;                              // version 1: counted lists, and the radius comes before the center
  const b = p + (old ? 48 : 32);
  if (b + 24 <= end) { out.min = { x: f32(b), y: f32(b + 4), z: f32(b + 8) }; out.max = { x: f32(b + 12), y: f32(b + 16), z: f32(b + 20) }; }   // its box, as the file says it
  // (lit: the light of each face, by day in its low half and by night in the high one, that the game gives to who stands on it)
  if (f) out.lit = Uint8Array.from(f.matAt, at => v.getUint8(at + (old ? 3 : 1)));
  let nS = 0, atS = 0, nB = 0, atB = 0;
  if (old) {
    if (p + 76 > end) return out;
    nS = v.getUint32(p + 72, true); atS = p + 76;
    const q = atS + nS * 20 + 4;
    if (q + 4 <= end) { nB = v.getUint32(q, true); atB = q + 4; }
  } else {
    if (p + 108 > end) return out;
    nS = v.getUint16(p + 72, true); nB = v.getUint16(p + 74, true);
    atS = p + 4 + v.getUint32(p + 84, true); atB = p + 4 + v.getUint32(p + 88, true);
  }
  if (nS && atS + nS * 20 <= end) for (let i = 0; i < nS; i++) { const at = atS + i * 20, k = old ? 4 : 0; out.spheres.push([f32(at + k), f32(at + k + 4), f32(at + k + 8), f32(at + (old ? 0 : 12)), v.getUint8(at + 16)]); }
  if (nB && atB + nB * 28 <= end) for (let i = 0; i < nB; i++) { const at = atB + i * 28; out.boxes.push([0, 4, 8, 12, 16, 20].map(k => f32(at + k)).concat(v.getUint8(at + 24))); out.boxLit.push(v.getUint8(at + 27)); }
  return out;
}
export const hasParts = (c) => !!c && (!!c.faces?.length || c.boxes.length > 0 || c.spheres.length > 0);

// The same collision (its first model) with every part made of another surface
export function colWithSurface(bytes, surface) {
  if (!bytes) return bytes;
  const out = bytes.slice(), block = listColBlocks(out.buffer)[0];
  if (!block) return out;
  for (const at of colFaces(out.buffer, block)?.matAt || []) out[at] = surface;
  const v = new DataView(out.buffer), p = block.pos, old = out[p + 3] === 0x4C;
  const nS = old ? v.getUint32(p + 72, true) : v.getUint16(p + 72, true), atS = old ? p + 76 : p + 4 + v.getUint32(p + 84, true);
  const atN = atS + nS * 20 + 4, nB = old ? v.getUint32(atN, true) : v.getUint16(p + 74, true), atB = old ? atN + 4 : p + 4 + v.getUint32(p + 88, true);
  for (let i = 0; i < nS; i++) out[atS + i * 20 + 16] = surface;
  for (let i = 0; i < nB; i++) out[atB + i * 28 + 24] = surface;
  return out;
}

// The .col block of a model, on its own buffer ({ buffer, block }), or null when the model has none
const archives = new Map(), KEEP = 16;                                 // the last COL archives read: 'name' -> Promise of the buffer
export async function modelCol(gd, def) {
  if (!def) return null;
  if (def.source === 'samsp-custom') {
    const m = modelLibrary.models.find(x => x.id === def.id);
    if (!m?.col) return null;
    if (m.files) return firstBlock(m.files.col.slice().buffer);           // (of a draft of the AI: its files are in memory)
    const r = await fetch(`/gta/__sp/${m.asset}/${encodeURIComponent(m.col)}`);
    return r.ok ? firstBlock(await r.arrayBuffer()) : null;
  }
  if (def.type === 'cars') {
    const dff = await gd.readEntry(def.model + '.dff'), inside = dff && dffCollision(new Uint8Array(dff));
    return inside ? firstBlock(inside.slice().buffer) : null;
  }
  const ref = (await colIndex(gd)).get(String(def.model).toLowerCase());
  if (!ref) return null;
  const key = ref.file;
  let buf = archives.get(key);
  if (buf?.from !== gd.entries) { buf = { from: gd.entries, data: gd.readEntry(key) }; }
  archives.delete(key); archives.set(key, buf);                        // (the last used stay)
  if (archives.size > KEEP) archives.delete(archives.keys().next().value);
  const buffer = await buf.data.catch((err) => { if (archives.get(key) === buf) archives.delete(key); throw err; });      // (read again the next time)
  return buffer ? { buffer, block: ref.block } : null;
}
const firstBlock = (buffer) => { const block = listColBlocks(buffer)[0]; return block ? { buffer, block } : null; };

// ---------------------------------------------------------------------------------------------- drawing

const CUBE = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];       // corners as bits: 1 x, 2 y, 4 z
const ball = new THREE.IcosahedronGeometry(1, 1).getAttribute('position').array;

// A geometry with every part as triangles: the color of the group of its surface, and which of the edges are to be drawn (attribute `edge`: the
// distance to each side of the triangle; 1 at the three corners hides a side). userData.surf: the surface of each triangle.
export function colGeometry(c) {
  const faces = c.faces ? c.faces.length / 3 : 0, n = faces + c.boxes.length * 12 + c.spheres.length * (ball.length / 9);
  const pos = new Float32Array(n * 9), color = new Uint8Array(n * 9), edge = new Uint8Array(n * 9), surf = new Uint8Array(n);
  let t = 0;
  const tri = (a, b, d, s, sides) => {                                 // sides: bit 1 the side across a, 2 across b, 4 across d
    pos.set(a, t * 9); pos.set(b, t * 9 + 3); pos.set(d, t * 9 + 6);
    const rgb = surfaceGroup(s).color;
    for (let k = 0; k < 3; k++) {
      color.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255], t * 9 + k * 3);
      for (let i = 0; i < 3; i++) edge[t * 9 + k * 3 + i] = k === i || !(sides & (1 << i)) ? 255 : 0;
    }
    surf[t++] = s;
  };
  const at = (i) => c.verts.subarray(i * 3, i * 3 + 3);
  for (let i = 0; i < faces; i++) tri(at(c.faces[i * 3]), at(c.faces[i * 3 + 1]), at(c.faces[i * 3 + 2]), c.surf[i], 7);
  for (const b of c.boxes) {
    const corner = (k) => [b[k & 1 ? 3 : 0], b[k & 2 ? 4 : 1], b[k & 4 ? 5 : 2]];
    for (const q of CUBE) { const [A, B, C, D] = q.map(corner); tri(A, B, C, b[6], 5); tri(A, C, D, b[6], 3); }
  }
  for (const s of c.spheres) for (let i = 0; i < ball.length; i += 9) {
    const p = (k) => [s[0] + ball[i + k] * s[3], s[1] + ball[i + k + 1] * s[3], s[2] + ball[i + k + 2] * s[3]];
    tri(p(0), p(3), p(6), s[4], 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3, true));
  g.setAttribute('edge', new THREE.BufferAttribute(edge, 3, true));
  g.computeBoundingSphere();
  g.userData.surf = surf;
  return g;
}
