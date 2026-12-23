// SPDX-License-Identifier: MPL-2.0
// Turns what the user brings into game files: a 3D model from another program (formats/meshImport.js), a picture or a
// model of the installed game becomes a DFF (with its collision inside), a TXD and a COL, made in the browser by
// formats/rwbuild.js.
import { buildDff, buildTxd, buildCol3, collisionFor, colorPicture, computeNormals, txdJoin, txdNatives, txdOf, textureNative, oldLightDff, dffHasCollision, dffWithCollision, dffWithoutCollision, dffMaterials } from '../formats/rwbuild.js';
import { parseTxd, decodeToRGBA } from '../formats/txd.js';
import { cloneColBlock } from '../formats/rwwrite.js';
import { modelCol } from '../world/collision.js';
import { readModel } from '../formats/meshImport.js';
import { parseDff } from '../formats/dff.js';

// A texture name the game accepts (up to 31 characters; letters, digits and _)
export const texName = (s, taken = new Set()) => {
  let base = String(s || 'tex').replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'tex';
  let n = base, k = 1;
  while (taken.has(n)) n = `${base.slice(0, 21)}_${k++}`;
  taken.add(n);
  return n;
};

// A texture (its TEXNATIVE chunk, as txdNatives gives it) with the color c ([r, g, b, a]) multiplied into its pixels, under another name; a
// texture of that color alone when nat is null. { name, bytes, alpha (it has see-through parts) }, or null when the texture is not read.
export function paintedTexture(nat, name, c) {
  if (!nat) return { name, bytes: textureNative(colorPicture(name, c), { format: '8888', mipmaps: false }), alpha: c[3] < 250 };
  const tex = parseTxd(txdOf([nat.bytes]).slice().buffer)[0];
  if (!tex) return null;
  const { width, height } = tex.mips[0], rgba = new Uint8Array(decodeToRGBA(tex));
  for (let i = 0; i < rgba.length; i += 4) for (let k = 0; k < 4; k++) rgba[i + k] = Math.round(rgba[i + k] * c[k] / 255);
  let alpha = false;
  for (let i = 3; i < rgba.length && !alpha; i += 4) alpha = rgba[i] < 250;
  return { name, bytes: textureNative({ name, width, height, rgba }, { format: alpha ? '8888' : 'dxt' }), alpha };
}

// A model made before 4.7.0 with the light of that time (formats/rwbuild.js oldLightDff) made again as the editor makes one now: the game
// lights it as the panels of SA-MP, and the color and the transparency of each material go into a texture of its own (the textures there
// stay as they are). { dff, txd (null: it stays the same), added (the new textures), alpha (one of them has see-through parts) }, or null
// when the DFF is not one of those.
export function relitFiles(dff, txd) {
  const d = oldLightDff(dff);
  if (!d) return null;
  const natives = txd ? txdNatives(txd) : [];
  const taken = new Set(natives.map(n => n.name)), made = new Map(), added = [];
  const hex = (c) => c.map(v => v.toString(16).padStart(2, '0')).join('');
  let alpha = false;
  const materials = d.materials.map(({ texture, color }) => {
    if (texture && color.every(v => v === 255)) return { texture };
    const key = texture.toLowerCase() + '|' + hex(color);
    if (!made.has(key)) {
      const nat = texture ? natives.find(n => n.name === texture.toLowerCase()) : null;
      const name = texName(texture ? `${texture.slice(0, 15)}_${hex(color)}` : 'color_' + hex(color[3] < 255 ? color : color.slice(0, 3)), taken);
      const p = texture && !nat ? null : paintedTexture(nat, name, color);      // (a texture the TXD does not have: it stays as it was)
      if (p) { added.push(p); alpha ||= p.alpha; }
      made.set(key, p ? p.name : texture);
    }
    return { texture: made.get(key) };
  });
  return {
    dff: buildDff(d.name, d.mesh, materials, d.col),
    txd: added.length ? txdOf([...natives.map(n => n.bytes), ...added.map(p => p.bytes)]) : null,
    added: added.map(p => p.name), alpha,
  };
}

// The biggest texture side the editor makes (bigger ones make files of many megabytes for the players to download)
export const MAX_TEX = 2048;
// A side in a power of 2 (the game needs it): `max` a number caps it; 'image' keeps the picture's own size, going up to
// the next power of 2 unless the side is just a little over one (so no detail of the picture is lost)
const pow2 = (n, max) => {
  if (max === 'image') {
    let p = 4;
    while (p * 2 <= n && p * 2 <= MAX_TEX) p *= 2;
    return n > p * 1.1 && p * 2 <= MAX_TEX ? p * 2 : p;
  }
  let p = 1; while (p * 2 <= Math.min(n, max)) p *= 2;
  return Math.max(4, Math.min(p * (n > p * 1.4 && p * 2 <= max ? 2 : 1), max));
};

// The see-through pixels take the color of the visible ones next to them: the game blends neighbor pixels when it draws a
// texture (and in the smaller mipmaps), and the black that pictures keep under the transparency made a dark border
function bleedEdges(rgba, w, h) {
  let edge = [];
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] === 0) edge.push(i);
  if (edge.length === w * h) return;
  const done = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) done[i] = rgba[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < 16 && edge.length; pass++) {
    const next = [], filled = [];
    for (const i of edge) {
      const x = i % w, y = (i / w) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h && done[ny * w + nx]) { const j = (ny * w + nx) * 4; r += rgba[j]; g += rgba[j + 1]; b += rgba[j + 2]; n++; }
      }
      if (n) { rgba[i * 4] = r / n; rgba[i * 4 + 1] = g / n; rgba[i * 4 + 2] = b / n; filled.push(i); } else next.push(i);
    }
    for (const i of filled) done[i] = 1;
    edge = next;
  }
}

// A picture as RGBA in power of 2 sizes, as the game needs. maxSize: a number (256, 512...) or 'image' (its own size).
export async function pictureRgba(blob, maxSize = 512) {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
  if (!bmp.width || !bmp.height) { bmp.close?.(); throw new Error('size'); }
  const w = pow2(bmp.width, maxSize), h = pow2(bmp.height, maxSize);
  // a big reduction goes by halves (a single step skips pixels and the picture loses its fine lines)
  let src = bmp, sw = bmp.width, sh = bmp.height;
  while (sw / 2 >= w * 1.01 && sh / 2 >= h * 1.01) {
    const half = new OffscreenCanvas(Math.max(w, sw >> 1), Math.max(h, sh >> 1));
    const hc = half.getContext('2d');
    hc.imageSmoothingQuality = 'high';
    hc.drawImage(src, 0, 0, half.width, half.height);
    src = half; sw = half.width; sh = half.height;
  }
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const rgba = new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
  bleedEdges(rgba, w, h);
  const out = { width: w, height: h, rgba, srcW: bmp.width, srcH: bmp.height };
  bmp.close?.();
  return out;
}

// A 3D model file (with its .mtl, textures or .bin among `files`) as { dff, txd, col, stats, warnings }
// opts: { name (file names inside, up to 20 letters), up ('y' | 'z'), scale, collision ('mesh' | 'box' | 'none'), maxTex, format }
export async function modelFiles(file, files, opts) {
  const m = await readModel(file, files, { up: opts.up, scale: opts.scale || 1 });
  if (!m.tris.length) throw new Error('empty');
  const nv = m.positions.length / 3;
  if (nv > 65000) throw new Error('verts');
  // the pictures of the materials, one texture each. The game lights the model as the panels of SA-MP, where the color of a material does
  // not count (formats/rwbuild.js buildDff): the transparency of a material goes in its picture, and a color without a picture becomes a
  // picture of that color
  const taken = new Set();
  const pics = [];
  const mats = [];
  const byImage = new Map();
  const hex = (c) => c.map(v => (v & 255).toString(16).padStart(2, '0')).join('');
  for (const mt of m.materials) {
    const alpha = mt.color[3] ?? 255;
    let tex = '';
    if (mt.image) {
      const key = (mt.imageName || mt.name) + '|' + alpha;
      if (byImage.has(key)) tex = byImage.get(key);
      else {
        try {
          const p = await pictureRgba(mt.image, opts.maxTex || 512);
          if (alpha < 255) for (let i = 3; i < p.rgba.length; i += 4) p.rgba[i] = Math.round(p.rgba[i] * alpha / 255);
          tex = texName(mt.imageName || mt.name, taken);
          pics.push({ name: tex, width: p.width, height: p.height, rgba: p.rgba });
          byImage.set(key, tex);
        } catch { m.warnings.push('image:' + (mt.imageName || mt.name)); }
      }
    }
    if (!tex) {
      const c = [...mt.color.slice(0, 3), alpha], key = 'color|' + hex(c);
      if (byImage.has(key)) tex = byImage.get(key);
      else { tex = texName('color_' + hex(alpha < 255 ? c : c.slice(0, 3)), taken); pics.push(colorPicture(tex, c)); byImage.set(key, tex); }
    }
    mats.push({ texture: tex });
  }
  if (!mats.length) { const tex = texName('color_c8c8c8', taken); pics.push(colorPicture(tex, [200, 200, 200, 255])); mats.push({ texture: tex }); }
  // the model sits on its base: the lowest point at z = 0, centered on x and y
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < nv; i++) {
    minX = Math.min(minX, m.positions[i * 3]); maxX = Math.max(maxX, m.positions[i * 3]);
    minY = Math.min(minY, m.positions[i * 3 + 1]); maxY = Math.max(maxY, m.positions[i * 3 + 1]);
    minZ = Math.min(minZ, m.positions[i * 3 + 2]);
  }
  const positions = new Float32Array(m.positions);
  if (opts.center !== false) {
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    for (let i = 0; i < nv; i++) { positions[i * 3] -= cx; positions[i * 3 + 1] -= cy; positions[i * 3 + 2] -= minZ; }
  }
  const mesh = { positions, uvs: new Float32Array(m.uvs), tris: m.tris, normals: computeNormals(positions, m.tris) };
  const col = collisionFor(opts.name, mesh, opts.collision || 'mesh');
  const dff = buildDff(opts.name, mesh, mats, col);
  const txd = buildTxd(pics, { format: opts.format || 'dxt' });   // AddSimpleModel always takes a TXD (it may be empty)
  return { dff, txd, col, mesh, materials: mats, pictures: pics, textures: pics.map(p => p.name), stats: { verts: nv, tris: m.tris.length, materials: mats.length, textures: pics.length }, warnings: m.warnings };
}

// A picture as one texture of a TXD: { picture: { name, width, height, rgba }, stats }. opts: { maxTex, name, taken (names in use) }
export async function pictureTexture(blob, fileName, opts = {}) {
  const p = await pictureRgba(blob, opts.maxTex || 512);
  const name = texName(opts.name || fileName, opts.taken || new Set());
  return { picture: { name, width: p.width, height: p.height, rgba: p.rgba }, stats: { width: p.width, height: p.height, srcW: p.srcW, srcH: p.srcH } };
}

// The DFF of a flat sign: one face with one picture. From behind it is the same face, so the picture shows mirrored there.
// bothWays: the face is also given with its corners in the other order (same corners, same picture), for the game to draw
// it from behind when the base model hides the back of its faces.
export function signDff(name, w, h, texture, { bothWays = false, collision } = {}) {
  const x = w / 2;
  const positions = new Float32Array([-x, 0, 0, x, 0, 0, x, 0, h, -x, 0, h]);
  const uvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const front = [[0, 1, 2, 0], [0, 2, 3, 0]];
  const normals = computeNormals(positions, front);
  const tris = bothWays ? [...front, [0, 2, 1, 0], [0, 3, 2, 0]] : front;
  const col = collision === 'none' ? null : buildCol3(name, { boxes: [{ min: [-x, -0.03, 0], max: [x, 0.03, h] }] });
  return { dff: buildDff(name, { positions, uvs, tris, normals }, [{ texture }], col), col };
}

// The size and the picture of a sign, or null when the DFF is not one face of four corners (changed by hand)
export function signInfo(bytes) {
  const p = parseDff(bytes.slice().buffer).geometries[0]?.positions;
  if (p?.length !== 12) return null;
  let x = 0, h = 0;
  for (let i = 0; i < p.length; i += 3) { x = Math.max(x, Math.abs(p[i])); h = Math.max(h, p[i + 2]); }
  return x && h ? { w: x * 2, h, tex: dffMaterials(bytes)[0]?.texture || '' } : null;
}

// The same sign written again, with its size and its picture, for a base model that draws the faces another way
export function signAgain(bytes, name, bothWays) {
  const s = signInfo(bytes);
  return s ? signDff(name, s.w, s.h, s.tex, { bothWays }).dff : bytes;
}

// A picture as a flat sign of `width` meters (the height follows the picture), standing on its base;
// the same files also carry the picture as a texture for any object (SetObjectMaterial) and for TextDraws
// opts: { name, width, maxTex, format, collision, texture (the texture's name; the file's by default), bothWays (see signDff) }
export async function pictureFiles(blob, fileName, opts) {
  const { picture, stats } = await pictureTexture(blob, fileName, { maxTex: opts.maxTex, name: opts.texture });
  const tex = picture.name;
  const w = Math.max(0.1, +opts.width || 2), h = w * (stats.srcH / stats.srcW);
  const { dff, col } = signDff(opts.name, w, h, tex, opts);
  const txd = buildTxd([picture], { format: opts.format || '8888' });
  return { dff, txd, col, textures: [tex], stats: { width: picture.width, height: picture.height, srcW: stats.srcW, srcH: stats.srcH }, warnings: [] };
}

// The shape of a DFF
export const dffShape = (bytes) => dffMesh(parseDff(bytes.slice().buffer));
// The triangles of a parsed DFF in the model's space (each atomic placed by its frame and the frames above it); the
// damaged and far versions some models carry are left out
function dffMesh(dff) {
  const world = [];
  const matOf = (i, depth = 0) => {
    if (world[i]) return world[i];
    const f = dff.frames[i];
    const own = { r: f.rot, p: f.pos };
    let m = own;
    if (f.parent >= 0 && f.parent !== i && f.parent < dff.frames.length && depth < 64) {
      const pm = matOf(f.parent, depth + 1);
      const r = new Array(9), p = new Array(3);
      // x' = pm.r * (own.r * x + own.p) + pm.p ; rot stored by columns as the file keeps it (right, up, at)
      for (let c = 0; c < 3; c++) for (let rI = 0; rI < 3; rI++) r[c * 3 + rI] = pm.r[rI] * own.r[c * 3] + pm.r[3 + rI] * own.r[c * 3 + 1] + pm.r[6 + rI] * own.r[c * 3 + 2];
      for (let rI = 0; rI < 3; rI++) p[rI] = pm.r[rI] * own.p[0] + pm.r[3 + rI] * own.p[1] + pm.r[6 + rI] * own.p[2] + pm.p[rI];
      m = { r, p };
    }
    world[i] = m;
    return m;
  };
  const positions = [], tris = [];
  for (const a of dff.atomics) {
    const g = dff.geometries[a.geometry];
    const name = (dff.frames[a.frame]?.name || '').toLowerCase();
    if (!g?.positions || !g.triangles || /_dam$|_vlo$|_lo$/.test(name)) continue;
    const m = dff.frames[a.frame] ? matOf(a.frame) : { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], p: [0, 0, 0] };
    const base = positions.length / 3;
    for (let i = 0; i < g.positions.length; i += 3) {
      const x = g.positions[i], y = g.positions[i + 1], z = g.positions[i + 2];
      positions.push(m.r[0] * x + m.r[3] * y + m.r[6] * z + m.p[0], m.r[1] * x + m.r[4] * y + m.r[7] * z + m.p[1], m.r[2] * x + m.r[5] * y + m.r[8] * z + m.p[2]);
    }
    for (let i = 0; i < g.triangles.length; i += 4) tris.push([base + g.triangles[i], base + g.triangles[i + 1], base + g.triangles[i + 2]]);
  }
  return { positions: new Float32Array(positions), tris };
}

// A model of the installed game (its .dff and the textures of its .txd and of the TXDs it takes textures from, in one
// TXD) for AddSimpleModel. The game keeps the collisions apart, in .col files, and SA-MP reads it from inside the DFF:
// the one of the game goes in there too (collision: 'game'), or one is made from the shape of the model ('mesh' | 'box'), or none is ('none').
// made: how the collision was made, '' for the one of the game
export async function gameModelFiles(gd, id, { collision = 'mesh', name = 'model' } = {}) {
  const def = gd.models.get(id);
  if (!def) throw new Error('read');
  const buf = await gd.readEntry(def.model + '.dff');
  if (!buf) throw new Error('read');
  let dff = new Uint8Array(buf);
  const chain = [];
  for (let cur = String(def.txd || '').toLowerCase(); cur && !chain.includes(cur) && chain.length < 8; cur = gd.txdParents.get(cur)) chain.push(cur);
  const txds = [];
  for (const n of chain) { const b = await gd.readEntry(n + '.txd'); if (b) txds.push(new Uint8Array(b)); }
  const txd = txds.length ? txdJoin(txds) : buildTxd([]);
  let stats = { verts: 0, tris: 0 }, col = null, made = collision;
  if (collision === 'game') {
    const c = await modelCol(gd, def).catch(() => null);
    if (c) {
      col = cloneColBlock(c.buffer, c.block, name, 0);
      made = '';
      if (dffHasCollision(dff)) dff = dffWithoutCollision(dff);
      // (SA-MP does not read the oldest kind of collision inside a DFF: there it is made from the shape)
      const inside = col[3] === 50 || col[3] === 51 ? col : collisionFor(name, dffMesh(parseDff(dff.slice().buffer)), 'mesh');
      if (inside) dff = dffWithCollision(dff, inside);
    } else collision = made = 'mesh';
  }
  if (collision === 'mesh' || collision === 'box') {
    const mesh = dffMesh(parseDff(dff.slice().buffer));
    stats = { verts: mesh.positions.length / 3, tris: mesh.tris.length };
    col = mesh.tris.length ? collisionFor(name, mesh, collision) : null;
    if (col && !dffHasCollision(dff)) dff = dffWithCollision(dff, col);
  }
  // (the COL apart is the one the Singleplayer mod uses)
  return { dff, txd, col, textures: txdNatives(txd).map(n => n.name).filter(Boolean), stats, def, made };
}
