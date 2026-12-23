// SPDX-License-Identifier: MPL-2.0
// Builds new GTA SA RenderWare files from scratch: a texture dictionary (TXD) from RGBA pictures, with mipmaps, either
// uncompressed (8888, the picture exactly as it is, with its transparency) or compressed to DXT1 (opaque) or DXT5 (with
// transparency), a model (DFF) from a triangle mesh, and the collision of that model (COL3) placed inside the DFF, which is
// where SA-MP 0.3.DL and open.mp read the collision of AddSimpleModel models. It also adds pictures to a TXD that exists,
// joins TXDs and puts a collision inside a DFF that has none.
// All the layouts follow the files the game itself ships (version 3.6.0.3, D3D9 textures).

const RW_VERSION = 0x1803ffff;
const T = { STRUCT: 0x01, STRING: 0x02, EXTENSION: 0x03, TEXTURE: 0x06, MATERIAL: 0x07, MATLIST: 0x08, FRAMELIST: 0x0e,
  GEOMETRY: 0x0f, CLUMP: 0x10, ATOMIC: 0x14, TEXNATIVE: 0x15, TEXDICT: 0x16, GEOLIST: 0x1a, BINMESH: 0x50e,
  FRAME_NAME: 0x253f2fe, COLLISION: 0x253f2ff, GAME_COLLISION: 0x253f2fa };
// The collision inside a DFF: SA-MP (0.3.DL and the clients of open.mp) reads the one of an AddSimpleModel model from a chunk 0x253F2FF in the
// extension of the clump (as its own tool, kdff, writes it); 0x253F2FA, the one of the game's vehicles, is not read for them. The editor writes
// the first one and reads both (serve.py changes the old one when it copies a model to a server).
const isCol = (type) => type === T.COLLISION || type === T.GAME_COLLISION;

// ------------------------------------------------------------------------------------------------ bytes

class Out {
  constructor(size = 1024) { this.buf = new Uint8Array(size); this.view = new DataView(this.buf.buffer); this.pos = 0; }
  need(n) {
    if (this.pos + n <= this.buf.length) return;
    let s = this.buf.length * 2;
    while (s < this.pos + n) s *= 2;
    const b = new Uint8Array(s); b.set(this.buf);
    this.buf = b; this.view = new DataView(b.buffer);
  }
  u8(v) { this.need(1); this.view.setUint8(this.pos, v); this.pos += 1; return this; }
  u16(v) { this.need(2); this.view.setUint16(this.pos, v, true); this.pos += 2; return this; }
  i16(v) { this.need(2); this.view.setInt16(this.pos, v, true); this.pos += 2; return this; }
  u32(v) { this.need(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; return this; }
  i32(v) { this.need(4); this.view.setInt32(this.pos, v, true); this.pos += 4; return this; }
  f32(v) { this.need(4); this.view.setFloat32(this.pos, v, true); this.pos += 4; return this; }
  bytes(a) { this.need(a.length); this.buf.set(a, this.pos); this.pos += a.length; return this; }
  ascii(s, len) { const a = new Uint8Array(len); for (let i = 0; i < Math.min(s.length, len - 1); i++) a[i] = s.charCodeAt(i) & 0x7f; return this.bytes(a); }
  done() { return this.buf.slice(0, this.pos); }
}

// A chunk: header (type, size, version) and its body (the bodies of the parts one after the other)
function chunkV(type, version, ...parts) {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const o = new Out(12 + size);
  o.u32(type).u32(size).u32(version);
  for (const p of parts) o.bytes(p);
  return o.done();
}
const chunk = (type, ...parts) => chunkV(type, RW_VERSION, ...parts);

// The chunks one after the other between start and end of a file: { type, version, at (header), body, end }
function* chunksIn(bytes, start, end) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = start;
  while (p + 12 <= end) {
    const type = v.getUint32(p, true), size = v.getUint32(p + 4, true), version = v.getUint32(p + 8, true);
    if (p + 12 + size > end) return;
    yield { type, version, at: p, body: p + 12, end: p + 12 + size };
    p += 12 + size;
  }
}
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let p = 0; for (const a of parts) { out.set(a, p); p += a.length; } return out; };
const struct = (fill) => { const o = new Out(); fill(o); return chunk(T.STRUCT, o.done()); };
// A string chunk, padded with zeros to 4 bytes (as the game's files)
function rwString(s) {
  const len = (Math.floor(s.length / 4) + 1) * 4;
  return chunk(T.STRING, new Out(len).ascii(s, len).done());
}

// ------------------------------------------------------------------------------------------------ textures

// Picture data: { name, width, height, rgba (Uint8Array, width * height * 4) }. Width and height must be powers of 2.
const isPow2 = (n) => n > 0 && (n & (n - 1)) === 0;

function hasAlpha(rgba) { for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) return true; return false; }

// Half size with a 2 x 2 average (the next mipmap). The colors are weighted by their alpha, so the see-through pixels
// (black in most pictures) do not darken the edges of what is drawn.
function halve(rgba, w, h) {
  const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    let r = 0, g = 0, b = 0, a = 0, pr = 0, pg = 0, pb = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const s = (Math.min(h - 1, y * 2 + dy) * w + Math.min(w - 1, x * 2 + dx)) * 4;
      const al = rgba[s + 3];
      r += rgba[s] * al; g += rgba[s + 1] * al; b += rgba[s + 2] * al; a += al;
      pr += rgba[s]; pg += rgba[s + 1]; pb += rgba[s + 2];
    }
    const d = (y * nw + x) * 4;
    if (a > 0) { out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); }
    else { out[d] = pr >> 2; out[d + 1] = pg >> 2; out[d + 2] = pb >> 2; }
    out[d + 3] = Math.round(a / 4);
  }
  return { rgba: out, w: nw, h: nh };
}

const q565 = (c) => (Math.min(31, Math.max(0, Math.round(c[0] * 31 / 255))) << 11) | (Math.min(63, Math.max(0, Math.round(c[1] * 63 / 255))) << 5) | Math.min(31, Math.max(0, Math.round(c[2] * 31 / 255)));
const from565 = (c) => [((c >> 11) & 31) * 255 / 31, ((c >> 5) & 63) * 255 / 63, (c & 31) * 255 / 31];

// The indices of a 4 x 4 block for two end colors (four-color mode: c0 > c1) and the error they leave
function blockIndices(px, c0, c1) {
  if (c0 < c1) [c0, c1] = [c1, c0];
  const a = from565(c0), b = from565(c1);
  const pal = [a, b, a.map((v, k) => (2 * v + b[k]) / 3), a.map((v, k) => (v + 2 * b[k]) / 3)];
  let idx = 0, err = 0;
  for (let i = 15; i >= 0; i--) {
    const r = px[i * 4], g = px[i * 4 + 1], bl = px[i * 4 + 2];
    let best = 0, bd = Infinity;
    if (c0 !== c1) for (let k = 0; k < 4; k++) { const d = (r - pal[k][0]) ** 2 + (g - pal[k][1]) ** 2 + (bl - pal[k][2]) ** 2; if (d < bd) { bd = d; best = k; } }
    else bd = (r - a[0]) ** 2 + (g - a[1]) ** 2 + (bl - a[2]) ** 2;
    idx = ((idx << 2) | best) >>> 0;
    err += bd;
  }
  return { c0, c1, idx, err };
}

// One 4 x 4 block of colors: the two end colors along the main axis of the block's colors, then fitted again by least
// squares to the pixels, keeping the pair that leaves the smaller error
const LS_W = [1, 0, 2 / 3, 1 / 3];
function colorBlock(px, out) {
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < 16; i++) { mr += px[i * 4]; mg += px[i * 4 + 1]; mb += px[i * 4 + 2]; }
  mr /= 16; mg /= 16; mb /= 16;
  let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
  for (let i = 0; i < 16; i++) {
    const r = px[i * 4] - mr, g = px[i * 4 + 1] - mg, b = px[i * 4 + 2] - mb;
    rr += r * r; rg += r * g; rb += r * b; gg += g * g; gb += g * b; bb += b * b;
  }
  let ax = 1, ay = 1, az = 1;
  for (let k = 0; k < 6; k++) {
    const nx = rr * ax + rg * ay + rb * az, ny = rg * ax + gg * ay + gb * az, nz = rb * ax + gb * ay + bb * az;
    const l = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
    if (l < 1e-6) break;
    ax = nx / l; ay = ny / l; az = nz / l;
  }
  const len2 = ax * ax + ay * ay + az * az || 1;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 16; i++) {
    const t = (px[i * 4] - mr) * ax + (px[i * 4 + 1] - mg) * ay + (px[i * 4 + 2] - mb) * az;
    if (t < lo) lo = t; if (t > hi) hi = t;
  }
  let best = blockIndices(px, q565([mr + ax * hi / len2, mg + ay * hi / len2, mb + az * hi / len2]), q565([mr + ax * lo / len2, mg + ay * lo / len2, mb + az * lo / len2]));
  for (let pass = 0; pass < 2 && best.err > 0 && best.c0 !== best.c1; pass++) {
    let A = 0, B = 0, C = 0;
    const X = [0, 0, 0], Y = [0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const w = LS_W[(best.idx >>> (i * 2)) & 3], v = 1 - w;
      A += w * w; B += w * v; C += v * v;
      for (let k = 0; k < 3; k++) { X[k] += w * px[i * 4 + k]; Y[k] += v * px[i * 4 + k]; }
    }
    const det = A * C - B * B;
    if (Math.abs(det) < 1e-6) break;
    const e0 = X.map((x, k) => (C * x - B * Y[k]) / det), e1 = Y.map((y, k) => (A * y - B * X[k]) / det);
    const next = blockIndices(px, q565(e0), q565(e1));
    if (next.err >= best.err) break;
    best = next;
  }
  out.u16(best.c0).u16(best.c1).u32(best.idx);
}

// The alpha of one 4 x 4 block (DXT5): the highest and lowest alpha and six steps between them, 3 bits a pixel
function alphaBlock(px, out) {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) { const a = px[i * 4 + 3]; if (a < lo) lo = a; if (a > hi) hi = a; }
  out.u8(hi).u8(lo);
  const pal = [hi, lo];
  for (let k = 1; k <= 6; k++) pal.push(Math.round(((7 - k) * hi + k * lo) / 7));
  for (let half = 0; half < 2; half++) {
    let v = 0;
    for (let i = 7; i >= 0; i--) {
      const a = px[(half * 8 + i) * 4 + 3];
      let best = 0, bd = 256;
      if (hi !== lo) for (let k = 0; k < 8; k++) { const d = Math.abs(a - pal[k]); if (d < bd) { bd = d; best = k; } }
      v = (v << 3) | best;
    }
    out.u8(v & 255).u8((v >> 8) & 255).u8((v >> 16) & 255);
  }
}

// DXT1 (8 bytes a block) or DXT5 (16: the alpha block, then the color block) of one mip level
function encodeDxt(rgba, w, h, kind) {
  const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2);
  const out = new Out(bw * bh * (kind === 'DXT5' ? 16 : 8));
  const px = new Uint8Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y);
      const s = (sy * w + sx) * 4, d = (y * 4 + x) * 4;
      px[d] = rgba[s]; px[d + 1] = rgba[s + 1]; px[d + 2] = rgba[s + 2]; px[d + 3] = rgba[s + 3];
    }
    if (kind === 'DXT5') alphaBlock(px, out);
    colorBlock(px, out);
  }
  return out.done();
}

// One mip level without compression: B, G, R, A for each pixel (D3D's A8R8G8B8 / X8R8G8B8)
function encodeRaw(rgba, w, h, alpha) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < out.length; i += 4) { out[i] = rgba[i + 2]; out[i + 1] = rgba[i + 1]; out[i + 2] = rgba[i]; out[i + 3] = alpha ? rgba[i + 3] : 255; }
  return out;
}

// raster format, D3D format (four letters or a D3DFORMAT number), bits a pixel, flags (1: alpha, 8: compressed)
const FORMATS = {
  DXT1: [0x0200, 0x31545844, 16, 0x8], DXT5: [0x0300, 0x35545844, 16, 0x9],
  '8888': [0x0500, 21, 32, 0x1], '888': [0x0600, 22, 32, 0x0],
};

// One texture of a TXD (the TEXNATIVE chunk). picture: { name (up to 31 characters), width, height, rgba, format? }
// format: '8888' keeps every pixel as it is (4 bytes each); 'dxt' compresses (DXT1, or DXT5 when it has transparency).
export function textureNative(p, { mipmaps = true, format = 'dxt' } = {}) {
  if (!isPow2(p.width) || !isPow2(p.height)) throw new Error('size');
  const alpha = hasAlpha(p.rgba);
  const raw = (p.format || format) === '8888';
  const kind = raw ? (alpha ? '8888' : '888') : (alpha ? 'DXT5' : 'DXT1');
  const [raster, d3d, depth, flags] = FORMATS[kind];
  const levels = [];
  let cur = { rgba: p.rgba, w: p.width, h: p.height };
  for (;;) {
    levels.push(raw ? encodeRaw(cur.rgba, cur.w, cur.h, alpha) : encodeDxt(cur.rgba, cur.w, cur.h, kind));
    if (!mipmaps || (cur.w === 1 && cur.h === 1) || levels.length >= 12) break;
    cur = halve(cur.rgba, cur.w, cur.h);
  }
  const s = new Out(88 + levels.reduce((n, l) => n + 4 + l.length, 0));
  s.u32(9);                                                     // D3D9
  s.u32(levels.length > 1 ? 0x1106 : 0x1101);                   // linear (with mipmaps) filtering, wrap addressing
  s.ascii(p.name, 32).ascii('', 32);
  s.u32(raster | (levels.length > 1 ? 0x8000 : 0));
  s.u32(d3d);
  s.u16(p.width).u16(p.height).u8(depth).u8(levels.length).u8(4).u8(flags);
  for (const l of levels) s.u32(l.length).bytes(l);
  return chunk(T.TEXNATIVE, chunk(T.STRUCT, s.done()), chunk(T.EXTENSION));
}

// A TXD with the given pictures (see textureNative)
export function buildTxd(pictures, opts = {}) {
  return txdOf(pictures.map(p => textureNative(p, opts)));
}

// A TXD of texture chunks (TEXNATIVE, made here or taken from another TXD: see txdNatives)
export function txdOf(natives) {
  return chunk(T.TEXDICT, struct(o => o.u16(natives.length).u16(2)), ...natives, chunk(T.EXTENSION));
}

// The textures of a TXD: [{ name (lowercase), bytes (its whole TEXNATIVE chunk) }]
export function txdNatives(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dict = [...chunksIn(bytes, 0, bytes.length)].find(c => c.type === T.TEXDICT);
  if (!dict) throw new Error('txd');
  const out = [];
  for (const c of chunksIn(bytes, dict.body, dict.end)) {
    if (c.type !== T.TEXNATIVE) continue;
    const s = [...chunksIn(bytes, c.body, c.end)].find(x => x.type === T.STRUCT);
    let name = '';
    if (s) for (let i = 0; i < 32 && s.body + 8 + i < s.end && bytes[s.body + 8 + i]; i++) name += String.fromCharCode(bytes[s.body + 8 + i]);
    out.push({ name: name.toLowerCase(), bytes: bytes.slice(c.at, c.end) });
  }
  return out;
}
export const txdTextureNames = (bytes) => txdNatives(bytes).map(n => n.name).filter(Boolean);

// A TXD that exists with more pictures (the ones already there stay exactly as they were)
export function txdAppend(bytes, pictures, opts = {}) {
  return txdOf([...txdNatives(bytes).map(n => n.bytes), ...pictures.map(p => textureNative(p, opts))]);
}

// A TXD without the given textures (names in any case); the others stay exactly as they were
export function txdRemove(bytes, names) {
  const drop = new Set(names.map(n => String(n).toLowerCase()));
  return txdOf(txdNatives(bytes).filter(n => !drop.has(n.name)).map(n => n.bytes));
}

// One TXD with the textures of all the given TXDs (a name that repeats keeps the first one)
export function txdJoin(list) {
  const seen = new Set(), natives = [];
  for (const bytes of list) for (const n of txdNatives(bytes)) {
    if (seen.has(n.name)) continue;
    seen.add(n.name);
    natives.push(n.bytes);
  }
  return txdOf(natives);
}

// ------------------------------------------------------------------------------------------------ collision

// The collision (COL3) of a model: boxes [{ min: [x, y, z], max }] and/or a triangle mesh { verts: [[x, y, z]],
// faces: [[a, b, c, surface (optional)]] }. surface: the material of the ground (0 = default) of what has none of its own. Empty when it has
// neither. groups: the faces go in groups of nearby ones, each with its box, so the game looks only at the groups a question touches (a big
// mesh, as a terrain; the faces must already be in that order: groups [{ from, to (the last face) }]). The points are kept in 1/128 m, up to
// 256 m from the origin of the model.
// The light of the faces and boxes: the game lights the peds and vehicles on them with it (low half by day, high half at night, 0 to 15);
// with 0 they were black. 0x2F is the most common value of the ground outdoors in the collisions of the game.
const COL_LIGHT = 0x2F;

export function buildCol3(name, { boxes = [], mesh = null, surface = 0, groups = null } = {}) {
  const verts = mesh?.verts || [], faces = mesh?.faces || [];
  if (faces.length > 65535) throw new Error('faces');
  const all = [...verts, ...boxes.flatMap(b => [b.min, b.max])];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of all) for (let k = 0; k < 3; k++) { if (v[k] < min[k]) min[k] = v[k]; if (v[k] > max[k]) max[k] = v[k]; }
  if (!all.length) { min.fill(0); max.fill(0); }
  const center = min.map((v, k) => (v + max[k]) / 2);
  const radius = Math.hypot(max[0] - center[0], max[1] - center[1], max[2] - center[2]);
  const HEAD = 120;                                              // 'COL3', size, name, id, bounds, counts, offsets
  const boxesAt = boxes.length ? HEAD : 0;
  const vertsAt = HEAD + boxes.length * 28;
  const groupsAt = vertsAt + verts.length * 6 + ((verts.length * 6) % 4 ? 2 : 0);
  const fg = groups?.length && faces.length ? groups : null;
  const facesAt = groupsAt + (fg ? fg.length * 28 + 4 : 0);   // (the groups, then their count, right before the faces)
  const end = facesAt + faces.length * 8;
  const o = new Out(end);
  o.ascii('COL3', 5); o.pos = 4;
  o.u32(end - 8).ascii(name.slice(0, 21), 22).u16(0);
  o.f32(min[0]).f32(min[1]).f32(min[2]).f32(max[0]).f32(max[1]).f32(max[2]).f32(center[0]).f32(center[1]).f32(center[2]).f32(radius);
  o.u16(0).u16(boxes.length).u16(faces.length).u8(0).u8(0);
  o.u32((boxes.length || faces.length ? 2 : 0) | (fg ? 8 : 0));  // 2: the model has collision data; 8: its faces are in groups
  // offsets are counted from after the 'COL3' tag
  o.u32(0).u32(boxesAt ? boxesAt - 4 : 0).u32(0).u32(verts.length ? vertsAt - 4 : 0).u32(faces.length ? facesAt - 4 : 0).u32(0);
  o.u32(0).u32(0).u32(0);                                        // no shadow mesh
  for (const b of boxes) o.f32(b.min[0]).f32(b.min[1]).f32(b.min[2]).f32(b.max[0]).f32(b.max[1]).f32(b.max[2]).u8(surface).u8(0).u8(0).u8(COL_LIGHT);
  const q = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 128)));
  for (const v of verts) o.i16(q(v[0])).i16(q(v[1])).i16(q(v[2]));
  while (o.pos < groupsAt) o.u8(0);
  if (fg) {
    for (const g of fg) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = g.from; i <= g.to; i++) for (const v of faces[i].slice(0, 3)) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], verts[v][k]); hi[k] = Math.max(hi[k], verts[v][k]); }
      o.f32(lo[0]).f32(lo[1]).f32(lo[2]).f32(hi[0]).f32(hi[1]).f32(hi[2]).u16(g.from).u16(g.to);
    }
    o.u32(fg.length);
  }
  for (const f of faces) o.u16(f[0]).u16(f[1]).u16(f[2]).u8(f[3] ?? surface).u8(COL_LIGHT);
  return o.done();
}

// ------------------------------------------------------------------------------------------------ model

// A DFF with one frame, one geometry and one atomic. mesh: { positions: Float32Array (x, y, z...), normals
// (optional: made from the faces when missing), uvs (optional, u, v...), tris: [[a, b, c, material]] } ; materials: [{ texture: name or '' }] ;
// col: bytes of buildCol3 to embed, or null.
// The game lights it as the panels of SA-MP: by its normals, with no light baked in the vertices and the materials in the gray 127 of those
// panels, so it looks like them at every hour and in every weather (with light baked in the vertices the game added the sun to it and it came
// out almost white by day, and it stayed lit at night). The game does not use the color of a material here: a color or a transparency goes in
// the texture (colorPicture, below).
export const GAME_GRAY = 127;
export function buildDff(name, mesh, materials, col = null) {
  return writeDff(name, mesh, materials, col, null);
}

// old: { colType } writes the DFF as the editor did before 4.7.0 (white light baked in the vertices, the colors of the materials, normals only
// when the mesh has them, the collision in a chunk of that type), only to know one of those (oldLightDff, below); materials: [{ texture, color }]
function writeDff(name, mesh, materials, col, old) {
  const nv = mesh.positions.length / 3;
  const nt = mesh.tris.length;
  if (nv > 65535) throw new Error('verts');
  const normals = old ? mesh.normals : mesh.normals || computeNormals(mesh.positions, mesh.tris), hasUV = !!mesh.uvs;
  const tinted = !!old && materials.some(m => (m.color || [255, 255, 255, 255]).some(v => v < 255));
  // sphere around the vertices
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < nv; i++) { cx += mesh.positions[i * 3]; cy += mesh.positions[i * 3 + 1]; cz += mesh.positions[i * 3 + 2]; }
  cx /= nv || 1; cy /= nv || 1; cz /= nv || 1;
  let rad = 0;
  for (let i = 0; i < nv; i++) rad = Math.max(rad, Math.hypot(mesh.positions[i * 3] - cx, mesh.positions[i * 3 + 1] - cy, mesh.positions[i * 3 + 2] - cz));

  const geoStruct = struct((o) => {
    o.u32((hasUV ? 0x04 : 0) | 0x02 | (old ? 0x08 : 0) | (normals ? 0x10 : 0) | 0x20 | (tinted ? 0x40 : 0) | (hasUV ? 0x10000 : 0));   // positions, textured, normals, light; 1 UV set
    o.u32(nt).u32(nv).u32(1);
    if (old) for (let i = 0; i < nv; i++) o.u8(255).u8(255).u8(255).u8(255);
    if (hasUV) for (let i = 0; i < nv * 2; i++) o.f32(mesh.uvs[i]);
    for (const [a, b, c, m] of mesh.tris) o.u16(b).u16(a).u16(m).u16(c);
    o.f32(cx).f32(cy).f32(cz).f32(rad);
    o.u32(1).u32(normals ? 1 : 0);
    for (let i = 0; i < nv * 3; i++) o.f32(mesh.positions[i]);
    if (normals) for (let i = 0; i < nv * 3; i++) o.f32(normals[i]);
  });
  const matChunks = materials.map((m) => {
    const c = old ? m.color || [255, 255, 255, 255] : [GAME_GRAY, GAME_GRAY, GAME_GRAY, 255];
    const body = [struct(o => o.u32(0).u8(c[0]).u8(c[1]).u8(c[2]).u8(c[3]).i32(0).u32(m.texture ? 1 : 0).f32(1).f32(1).f32(1))];
    // filter 6 (linear with mipmaps), wrap in U and V (0x11), mipmaps: as the game's own files (with V at 0 a picture that repeats along V did not)
    if (m.texture) body.push(chunk(T.TEXTURE, struct(o => o.u8(6).u8(0x11).u16(1)), rwString(m.texture), rwString(''), chunk(T.EXTENSION)));
    body.push(chunk(T.EXTENSION));
    return chunk(T.MATERIAL, ...body);
  });
  const matList = chunk(T.MATLIST, struct(o => { o.u32(materials.length); for (let i = 0; i < materials.length; i++) o.i32(-1); }), ...matChunks);
  // BinMesh: the triangles of each material (the game draws from it)
  const byMat = materials.map(() => []);
  for (const [a, b, c, m] of mesh.tris) byMat[m]?.push(a, b, c);
  const binBody = new Out();
  const used = byMat.map((l, i) => [l, i]).filter(([l]) => l.length);
  binBody.u32(0).u32(used.length).u32(used.reduce((n, [l]) => n + l.length, 0));
  for (const [l, i] of used) { binBody.u32(l.length).u32(i); for (const v of l) binBody.u32(v); }
  const geometry = chunk(T.GEOMETRY, geoStruct, matList, chunk(T.EXTENSION, chunk(T.BINMESH, binBody.done())));
  const frameList = chunk(T.FRAMELIST,
    struct(o => { o.u32(1); [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0].forEach(v => o.f32(v)); o.i32(-1).u32(0); }),
    chunk(T.EXTENSION, chunk(T.FRAME_NAME, new TextEncoder().encode(name.slice(0, 23).replace(/[^ -~]/g, '_')))));
  const geoList = chunk(T.GEOLIST, struct(o => o.u32(1)), geometry);
  const atomic = chunk(T.ATOMIC, struct(o => o.u32(0).u32(0).u32(5).u32(0)), chunk(T.EXTENSION));
  const ext = col ? chunk(T.EXTENSION, chunk(old?.colType || T.COLLISION, col)) : chunk(T.EXTENSION);
  return chunk(T.CLUMP, struct(o => o.u32(1).u32(0).u32(0)), frameList, geoList, atomic, ext);
}

// What a DFF with the shape of the editor's own holds (one frame, one geometry, one atomic): { name, mesh, materials: [{ texture, color }], col,
// colType, prelit }. Throws when it has another shape.
function readEditorDff(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kids = (c, ...types) => {
    const out = [...chunksIn(bytes, c.body, c.end)];
    if (types.some((t, i) => t && out[i]?.type !== t)) throw new Error('shape');
    return out;
  };
  const ascii = (c) => { let s = ''; for (let i = c.body; i < c.end && bytes[i]; i++) s += String.fromCharCode(bytes[i]); return s; };
  const [clump, ...more] = [...chunksIn(bytes, 0, bytes.length)];
  if (!clump || more.length || clump.type !== T.CLUMP) throw new Error('shape');
  const [, frames, geos, , ext] = kids(clump, T.STRUCT, T.FRAMELIST, T.GEOLIST, T.ATOMIC, T.EXTENSION);
  const name = ascii(kids(kids(frames, T.STRUCT, T.EXTENSION)[1], T.FRAME_NAME)[0]);
  const [gs, ml] = kids(kids(geos, T.STRUCT, T.GEOMETRY)[1], T.STRUCT, T.MATLIST, T.EXTENSION);
  let p = gs.body;
  const u32 = () => { const x = v.getUint32(p, true); p += 4; return x; }, u16 = () => { const x = v.getUint16(p, true); p += 2; return x; };
  const f32s = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++, p += 4) a[i] = v.getFloat32(p, true); return a; };
  const flags = u32(), nt = u32(), nv = u32(), sets = (flags >>> 16) & 0xff;
  if (u32() !== 1 || sets > 1 || (flags & 0x80)) throw new Error('shape');
  if (flags & 0x08) p += nv * 4;
  const uvs = sets || (flags & 0x04) ? f32s(nv * 2) : undefined;
  const tris = [];
  for (let i = 0; i < nt; i++) { const b = u16(), a = u16(), m = u16(), c = u16(); tris.push([a, b, c, m]); }
  p += 16;
  if (u32() !== 1) throw new Error('shape');
  const hasN = u32();
  const positions = f32s(nv * 3), normals = hasN ? f32s(nv * 3) : undefined;
  if (p > gs.end) throw new Error('shape');
  const materials = kids(ml, T.STRUCT).slice(1).map((mc) => {
    if (mc.type !== T.MATERIAL) throw new Error('shape');
    const [ms, tc] = kids(mc, T.STRUCT);
    const color = [0, 1, 2, 3].map(i => bytes[ms.body + 4 + i]);
    return { texture: tc?.type === T.TEXTURE ? ascii(kids(tc, T.STRUCT, T.STRING)[1]) : '', color };
  });
  const colChunk = [...chunksIn(bytes, ext.body, ext.end)].find(e => isCol(e.type));
  return { name, mesh: { positions, uvs, normals, tris }, materials, col: colChunk ? bytes.slice(colChunk.body, colChunk.end) : null,
    colType: colChunk?.type, prelit: !!(flags & 0x08) };
}

// Before 4.7.0 the editor baked a white light in the vertices of the models it made (pictures and 3D models): the game drew them almost white
// by day and lit at night. A DFF has that old light only when it is, byte for byte, what the editor wrote then (buildDff of 4.4.0 to 4.6.0, also
// after dffWithCollision, dffWithoutCollision and dffRetexture): a DFF made by another program never is, even with white in its vertices.
// Returns what it holds ({ name, mesh, materials: [{ texture, color }], col }) to make it again, or null.
export function oldLightDff(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    const d = readEditorDff(bytes);
    if (!d.prelit) return null;
    const again = writeDff(d.name, d.mesh, d.materials, d.col, { colType: d.colType });
    return again.length === bytes.length && again.every((b, i) => b === bytes[i]) ? d : null;
  } catch { return null; }
}

// The collision a DFF carries (a COL inside the extension of its clump), or null
export function dffCollision(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const clump = [...chunksIn(bytes, 0, bytes.length)].find(c => c.type === T.CLUMP);
  if (!clump) return null;
  for (const c of chunksIn(bytes, clump.body, clump.end)) {
    if (c.type === T.EXTENSION) for (const e of chunksIn(bytes, c.body, c.end)) if (isCol(e.type)) return bytes.slice(e.body, e.end);
  }
  return null;
}
export const dffHasCollision = (bytes) => !!dffCollision(bytes);

// The same DFF without the collision inside it (the Singleplayer reads it from the .col)
export function dffWithoutCollision(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!dffHasCollision(bytes)) return bytes;
  const clump = [...chunksIn(bytes, 0, bytes.length)].find(c => c.type === T.CLUMP);
  const kids = [...chunksIn(bytes, clump.body, clump.end)].map(c => (c.type !== T.EXTENSION ? bytes.slice(c.at, c.end)
    : chunkV(T.EXTENSION, c.version, ...[...chunksIn(bytes, c.body, c.end)].filter(e => !isCol(e.type)).map(e => bytes.slice(e.at, e.end)))));
  return concat(bytes.slice(0, clump.at), chunkV(T.CLUMP, clump.version, ...kids), bytes.slice(clump.end));
}

// A DFF (of the game or another program) with a collision (bytes of buildCol3) added to the extension of its clump;
// everything else stays as it was
export function dffWithCollision(bytes, col) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const clump = [...chunksIn(bytes, 0, bytes.length)].find(c => c.type === T.CLUMP);
  if (!clump || !col) return bytes;
  const kids = [...chunksIn(bytes, clump.body, clump.end)];
  const last = kids[kids.length - 1];
  const ext = last && last.type === T.EXTENSION ? last : null;
  const head = bytes.slice(clump.body, ext ? ext.at : clump.end);
  const extBody = ext ? bytes.slice(ext.body, ext.end) : new Uint8Array(0);
  const newExt = chunkV(T.EXTENSION, ext ? ext.version : clump.version, extBody, chunkV(T.COLLISION, clump.version, col));
  return concat(bytes.slice(0, clump.at), chunkV(T.CLUMP, clump.version, head, newExt), bytes.slice(clump.end));
}

// ------------------------------------------------------------------------------------------------ materials of a model

const kidsOf = (bytes, c) => [...chunksIn(bytes, c.body, c.end)];
const copyOf = (bytes, c) => bytes.slice(c.at, c.end);

// The clump of a DFF and the GEOMETRY chunks inside its geometry list
function clumpOf(bytes) {
  const clump = [...chunksIn(bytes, 0, bytes.length)].find(c => c.type === T.CLUMP);
  if (!clump) throw new Error('dff');
  const list = kidsOf(bytes, clump).find(c => c.type === T.GEOLIST);
  return { clump, list, geometries: list ? kidsOf(bytes, list).filter(c => c.type === T.GEOMETRY) : [] };
}

// The material list of a geometry: { list (the MATLIST chunk), mats (the MATERIAL chunk of each index; an index that
// points to an earlier material shares its chunk) }
function matListOf(bytes, geo) {
  const list = kidsOf(bytes, geo).find(c => c.type === T.MATLIST);
  if (!list) return null;
  const kids = kidsOf(bytes, list);
  const st = kids.find(c => c.type === T.STRUCT);
  if (!st || st.end - st.body < 4) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = kids.filter(c => c.type === T.MATERIAL), n = Math.min(v.getUint32(st.body, true), 1024), mats = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const at = st.body + 4 + i * 4, ref = at + 4 <= st.end ? v.getInt32(at, true) : -1;
    mats.push(ref >= 0 && ref < i ? mats[ref] : chunks[k++] || null);
  }
  return { list, mats };
}

// The texture name ('' for none) and the color of a MATERIAL chunk
function materialInfo(bytes, mat) {
  const kids = kidsOf(bytes, mat);
  const st = kids.find(c => c.type === T.STRUCT);
  const color = st && st.end - st.body >= 8 ? [...bytes.slice(st.body + 4, st.body + 8)] : [255, 255, 255, 255];
  const tex = kids.find(c => c.type === T.TEXTURE);
  let texture = '';
  const s = tex && kidsOf(bytes, tex).find(c => c.type === T.STRING);
  if (s) for (let i = s.body; i < s.end && bytes[i]; i++) texture += String.fromCharCode(bytes[i]);
  return { texture, color };
}

// The material indices of a model (SetObjectMaterial's "materialindex"), counted as the game and the editor do: index i
// is material i of the geometries, and the first geometry that has it gives its texture. [{ texture, color }]
export function dffMaterials(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = [];
  for (const g of clumpOf(bytes).geometries) {
    matListOf(bytes, g)?.mats.forEach((m, i) => { if (!out[i] && m) out[i] = materialInfo(bytes, m); });
  }
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = { texture: '', color: [255, 255, 255, 255] };
  return out;
}

// A string chunk of the given version
function rwStringV(s, version) {
  const len = (Math.floor(s.length / 4) + 1) * 4;
  return chunkV(T.STRING, version, new Out(len).ascii(s, len).done());
}

// A material with another texture, or with none ('' : the material color alone); its color, its light and its plugins
// stay as they were. A texture that keeps its chunk keeps its filter, its addressing and its mask too.
function materialWith(bytes, mat, name) {
  const parts = [];
  let had = false;
  for (const c of kidsOf(bytes, mat)) {
    if (c.type === T.STRUCT) {
      const s = copyOf(bytes, c);
      if (c.end - c.body >= 16) new DataView(s.buffer).setUint32(12 + 12, name ? 1 : 0, true);   // "is textured"
      parts.push(s);
      if (name && !kidsOf(bytes, mat).some(x => x.type === T.TEXTURE)) {
        // filter 6 (linear with mipmaps), wrap in U and V, mipmaps: as the game's own files
        parts.push(chunkV(T.TEXTURE, mat.version, chunkV(T.STRUCT, mat.version, new Out(4).u8(6).u8(0x11).u16(1).done()),
          rwStringV(name, mat.version), rwStringV('', mat.version), chunkV(T.EXTENSION, mat.version)));
      }
    } else if (c.type === T.TEXTURE) {
      if (!name || had) { had = true; continue; }
      had = true;
      let first = true;
      parts.push(chunkV(T.TEXTURE, c.version, ...kidsOf(bytes, c).map((x) => {
        if (x.type !== T.STRING || !first) return copyOf(bytes, x);
        first = false;
        return rwStringV(name, x.version);
      })));
    } else parts.push(copyOf(bytes, c));
  }
  return chunkV(T.MATERIAL, mat.version, ...parts);
}

// A DFF whose material indices show other textures. textures: { index: texture name, or '' for none }. The other
// indices and everything else stay as they were; the count and the order of the materials do not change, so the
// objects that swap a material by its index keep swapping the same part. An index that shared the material of another
// gets one of its own.
export function dffRetexture(bytes, textures) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const want = new Map(Object.entries(textures).map(([i, n]) => [+i, String(n || '').slice(0, 31)]));
  const { clump, list } = clumpOf(bytes);
  if (!list) throw new Error('dff');
  const geometry = (g) => {
    const ml = matListOf(bytes, g);
    if (!ml) return copyOf(bytes, g);
    if (ml.mats.some(m => !m)) throw new Error('dff');
    const st = kidsOf(bytes, ml.list).find(c => c.type === T.STRUCT);
    const head = new Out(4 + ml.mats.length * 4);
    head.u32(ml.mats.length);
    for (let i = 0; i < ml.mats.length; i++) head.i32(-1);
    const mats = ml.mats.map((m, i) => want.has(i) ? materialWith(bytes, m, want.get(i)) : copyOf(bytes, m));
    const others = kidsOf(bytes, ml.list).filter(c => c.type !== T.STRUCT && c.type !== T.MATERIAL).map(c => copyOf(bytes, c));
    const newList = chunkV(T.MATLIST, ml.list.version, chunkV(T.STRUCT, st.version, head.done()), ...mats, ...others);
    return chunkV(T.GEOMETRY, g.version, ...kidsOf(bytes, g).map(c => c.type === T.MATLIST ? newList : copyOf(bytes, c)));
  };
  const newList = chunkV(T.GEOLIST, list.version, ...kidsOf(bytes, list).map(c => c.type === T.GEOMETRY ? geometry(c) : copyOf(bytes, c)));
  const newClump = chunkV(T.CLUMP, clump.version, ...kidsOf(bytes, clump).map(c => c.at === list.at ? newList : copyOf(bytes, c)));
  return concat(bytes.slice(0, clump.at), newClump, bytes.slice(clump.end));
}

// ------------------------------------------------------------------------------------------------ helpers

// A picture of one color, for a material of an own model that has a color (or a transparency) and no picture: the game does not use the
// color of the material (see buildDff). color: [r, g, b, a]
export function colorPicture(name, color) {
  const rgba = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = color[0]; rgba[i + 1] = color[1]; rgba[i + 2] = color[2]; rgba[i + 3] = color[3] ?? 255; }
  return { name, width: 4, height: 4, rgba };
}

// Normals of a mesh (average of the faces around each vertex)
export function computeNormals(positions, tris) {
  const n = new Float32Array(positions.length);
  for (const [a, b, c] of tris) {
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
    const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
    const vx = positions[c * 3] - ax, vy = positions[c * 3 + 1] - ay, vz = positions[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i * 3] += nx; n[i * 3 + 1] += ny; n[i * 3 + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

// The collision of a mesh: 'box' (one box around it), 'mesh' (its triangles, simplified to at most maxFaces by
// merging vertices on a grid) or 'none'
export function collisionFor(name, mesh, kind = 'mesh', maxFaces = 4000) {
  if (kind === 'none') return null;
  const p = mesh.positions, nv = p.length / 3;
  if (kind === 'box') {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[i * 3 + k]); max[k] = Math.max(max[k], p[i * 3 + k]); }
    return buildCol3(name, { boxes: [{ min, max }] });
  }
  // grid merge: bigger cells until the faces fit
  let cell = 0.02, verts, faces;
  for (let tries = 0; tries < 12; tries++) {
    const map = new Map(); verts = []; faces = [];
    const id = (i) => {
      const k = `${Math.round(p[i * 3] / cell)},${Math.round(p[i * 3 + 1] / cell)},${Math.round(p[i * 3 + 2] / cell)}`;
      if (!map.has(k)) { map.set(k, verts.length); verts.push([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]); }
      return map.get(k);
    };
    const seen = new Set();
    for (const [a, b, c] of mesh.tris) {
      const A = id(a), B = id(b), C = id(c);
      if (A === B || B === C || A === C) continue;
      const key = [A, B, C].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      faces.push([A, B, C]);
    }
    if (faces.length <= maxFaces && verts.length <= 30000) break;
    cell *= 1.8;
  }
  return buildCol3(name, { mesh: { verts, faces } });
}
