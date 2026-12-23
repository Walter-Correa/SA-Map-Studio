// SPDX-License-Identifier: MPL-2.0
// The light painted in the vertices of a DFF (formats/shade.js works it out): what any DFF holds to be shaded, and the same DFF with
// the colors of the day and of the night in its vertices, as the game's buildings carry them (and no normals: with normals the game
// also lights the model by the sun, on top of its colors). Everything else in the file stays as it was, byte for byte.

const T = { STRUCT: 0x01, STRING: 0x02, EXTENSION: 0x03, TEXTURE: 0x06, MATERIAL: 0x07, MATLIST: 0x08, FRAMELIST: 0x0e, GEOMETRY: 0x0f,
  CLUMP: 0x10, ATOMIC: 0x14, GEOLIST: 0x1a, BINMESH: 0x50e, SKIN: 0x116, EFFECTS: 0x253f2f8, NIGHT: 0x253f2f9, BREAKABLE: 0x253f2fd };
const TRISTRIP = 0x01, TEXTURED = 0x04, PRELIT = 0x08, NORMALS = 0x10, LIT = 0x20, MODULATE = 0x40, TEXTURED2 = 0x80, NATIVE = 0x01000000;
// a window: its material lights up by night when the model has lights
const GLASS = /glass|window|wndw|wind_|vidro|janela/i;

function* chunksIn(bytes, start, end) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (start + 12 <= end) {
    const type = v.getUint32(start, true), size = v.getUint32(start + 4, true), version = v.getUint32(start + 8, true);
    const body = start + 12, stop = Math.min(body + size, end);
    yield { type, version, start, body, end: stop };
    start = body + size;
  }
}
const kids = (bytes, c) => [...chunksIn(bytes, c.body, c.end)];

function header(type, size, version) {
  const h = new Uint8Array(12), v = new DataView(h.buffer);
  v.setUint32(0, type, true); v.setUint32(4, size, true); v.setUint32(8, version, true);
  return h;
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const wrap = (type, version, parts) => { const body = join(parts); return join([header(type, body.length, version), body]); };

// The space of each frame, in the space of the model (RenderWare: right, up, at and the place, from the root down)
function frameSpaces(bytes, list) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const st = kids(bytes, list)[0];
  if (!st || st.type !== T.STRUCT) return [];
  const n = v.getUint32(st.body, true), out = [];
  for (let i = 0; i < n && st.body + 4 + (i + 1) * 56 <= st.end; i++) {
    const p = st.body + 4 + i * 56, f = (k) => v.getFloat32(p + k * 4, true);
    const own = [f(0), f(1), f(2), f(3), f(4), f(5), f(6), f(7), f(8), f(9), f(10), f(11)];
    const parent = v.getInt32(p + 48, true);
    const up = parent >= 0 && parent < i ? out[parent] : null;
    if (!up) { out.push(own); continue; }
    // own * parent (rows: right, up, at; then the place)
    const m = new Array(12);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
      m[r * 3 + c] = own[r * 3] * up[c] + own[r * 3 + 1] * up[3 + c] + own[r * 3 + 2] * up[6 + c] + (r === 3 ? up[9 + c] : 0);
    }
    out.push(m);
  }
  return out;
}

function readGeometry(bytes, g) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = kids(bytes, g), st = parts[0];
  if (!st || st.type !== T.STRUCT) throw new Error('shape');
  let p = st.body;
  const u32 = () => { const x = v.getUint32(p, true); p += 4; return x; };
  const flags = u32(), nt = u32(), nv = u32(), morphs = u32();
  if ((flags & NATIVE) || morphs !== 1 || !nv || nv > 65535) throw new Error('shape');
  const old = st.version < 0x34000 ? bytes.slice(p, p + 12) : null;
  if (old) p += 12;
  const sets = ((flags >>> 16) & 0xff) || ((flags & TEXTURED2) ? 2 : (flags & TEXTURED) ? 1 : 0);
  const prelit = (flags & PRELIT) ? bytes.slice(p, p + nv * 4) : null;
  if (prelit) p += nv * 4;
  const uvs = [];
  for (let s = 0; s < sets; s++) { uvs.push(new Float32Array(bytes.slice(p, p + nv * 8).buffer)); p += nv * 8; }
  const tris = new Uint32Array(nt * 3), mats = new Uint16Array(nt);
  for (let i = 0; i < nt; i++, p += 8) {
    tris[i * 3 + 1] = v.getUint16(p, true); tris[i * 3] = v.getUint16(p + 2, true); mats[i] = v.getUint16(p + 4, true); tris[i * 3 + 2] = v.getUint16(p + 6, true);
  }
  const sphere = bytes.slice(p, p + 16); p += 16;
  const hasPos = u32(), hasN = u32();
  if (!hasPos) throw new Error('shape');
  const positions = new Float32Array(bytes.slice(p, p + nv * 12).buffer); p += nv * 12;
  const normals = hasN ? new Float32Array(bytes.slice(p, p + nv * 12).buffer) : null;
  if (hasN) p += nv * 12;
  if (p > st.end || tris.some(i => i >= nv)) throw new Error('shape');
  const matList = parts.find(c => c.type === T.MATLIST), ext = parts.find(c => c.type === T.EXTENSION);
  // the materials: their textures (to know the windows) and where their colors are
  const materials = [];
  if (matList) {
    for (const mc of kids(bytes, matList).filter(c => c.type === T.MATERIAL)) {
      const [ms, tc] = kids(bytes, mc);
      let texture = '';
      if (tc?.type === T.TEXTURE) {
        const name = kids(bytes, tc).find(c => c.type === T.STRING);
        if (name) for (let i = name.body; i < name.end && bytes[i]; i++) texture += String.fromCharCode(bytes[i]);
      }
      materials.push({ texture, colorAt: ms?.type === T.STRUCT ? ms.body + 4 : -1 });
    }
  }
  const extKids = ext ? kids(bytes, ext) : [];
  let night = null, lights = [];
  for (const e of extKids) {
    if (e.type === T.NIGHT && e.end - e.body >= 4 + nv * 4 && v.getUint32(e.body, true)) night = bytes.slice(e.body + 4, e.body + 4 + nv * 4);
    if (e.type === T.EFFECTS && e.end - e.body >= 4) lights = readLights(bytes, e);
  }
  // the triangles of each material as the game draws them (some models keep them only in the BinMesh)
  const bin = extKids.find(e => e.type === T.BINMESH);
  if (bin && mats.every(m => m === 0) && materials.length > 1) {
    const b = bin.body, strip = v.getUint32(b, true) === 1, n = v.getUint32(b + 4, true);
    const byFace = new Map();
    let q = b + 12;
    for (let i = 0; i < n && q + 8 <= bin.end; i++) {
      const cnt = v.getUint32(q, true), mat = v.getUint32(q + 4, true);
      q += 8;
      const idx = []; for (let j = 0; j < cnt && q + 4 <= bin.end; j++, q += 4) idx.push(v.getUint32(q, true));
      const add = (a, b2, c) => byFace.set([a, b2, c].sort((x, y) => x - y).join(','), mat);
      if (!strip) for (let j = 0; j + 2 < idx.length; j += 3) add(idx[j], idx[j + 1], idx[j + 2]);
      else for (let j = 2; j < idx.length; j++) add(idx[j - 2], idx[j - 1], idx[j]);
    }
    for (let i = 0; i < nt; i++) {
      const m = byFace.get([tris[i * 3], tris[i * 3 + 1], tris[i * 3 + 2]].sort((x, y) => x - y).join(','));
      if (m !== undefined) mats[i] = m;
    }
  }
  const perVertex = extKids.some(e => e.type === T.SKIN || e.type === T.BREAKABLE);
  return { chunk: g, structVersion: st.version, flags, nv, nt, old, sets, prelit, uvs, tris, mats, sphere, positions, normals,
    materials, night, lights, extKids, matList, perVertex };
}

// The lights of the 2D effects of a geometry: place, color and how far they light
function readLights(bytes, e) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint32(e.body, true), out = [];
  let p = e.body + 4;
  for (let i = 0; i < n && p + 20 <= e.end; i++) {
    const at = [v.getFloat32(p, true), v.getFloat32(p + 4, true), v.getFloat32(p + 8, true)], type = v.getUint32(p + 12, true), size = v.getUint32(p + 16, true);
    const d = p + 20;
    if (d + size > e.end) break;
    if (type === 0 && size >= 16) out.push({ at, color: [bytes[d], bytes[d + 1], bytes[d + 2]], range: v.getFloat32(d + 8, true) });
    p = d + size;
  }
  return out;
}

const uniform = (c) => { if (!c) return true; for (let i = 4; i < c.length; i++) if (c[i] !== c[i & 3]) return false; return true; };
const place = (m, x, y, z) => m ? [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]] : [x, y, z];

// What a DFF holds to be shaded: { geos: [geometry read], parts: [for shadeParts], lights }, or null when it cannot be (another kind
// of file, geometries of a console, more than one model in it). split: cut the big faces (formats/shade.js splitFaces), a function.
export function lightParts(bytes, split = null) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    const clumps = [...chunksIn(bytes, 0, bytes.length)].filter(c => c.type === T.CLUMP);
    if (clumps.length !== 1) return null;
    const cl = kids(bytes, clumps[0]);
    const frames = frameSpaces(bytes, cl.find(c => c.type === T.FRAMELIST) || { body: 0, end: 0 });
    const list = cl.find(c => c.type === T.GEOLIST);
    if (!list) return null;
    const geos = kids(bytes, list).filter(c => c.type === T.GEOMETRY).map(g => readGeometry(bytes, g));
    if (!geos.length) return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const spaceOf = new Map();
    for (const a of cl.filter(c => c.type === T.ATOMIC)) {
      const st = kids(bytes, a)[0];
      if (st?.type !== T.STRUCT) continue;
      const f = v.getUint32(st.body, true), g = v.getUint32(st.body + 4, true);
      if (!spaceOf.has(g)) spaceOf.set(g, frames[f] || null);
    }
    const lights = [];
    const parts = geos.map((g, i) => {
      const m = spaceOf.get(i) || null;
      if (split && !g.perVertex) {
        const attrs = { positions: [g.positions, 3] };
        if (g.normals) attrs.normals = [g.normals, 3];
        g.uvs.forEach((u, s) => { attrs['uv' + s] = [u, 2]; });
        if (g.prelit) attrs.prelit = [g.prelit, 4];
        if (g.night) attrs.night = [g.night, 4];
        const cut = split({ tris: g.tris, mats: g.mats, attrs });
        if (cut && cut.verts <= 65535) {
          Object.assign(g, { positions: cut.attrs.positions, normals: cut.attrs.normals || null, uvs: g.uvs.map((_, s) => cut.attrs['uv' + s]),
            prelit: cut.attrs.prelit || null, night: cut.attrs.night || null, tris: cut.tris, mats: cut.mats, nv: cut.verts, nt: cut.tris.length / 3, cut: true });
        }
      }
      const nv = g.nv, pos = new Float32Array(nv * 3);
      for (let k = 0; k < nv; k++) pos.set(place(m, g.positions[k * 3], g.positions[k * 3 + 1], g.positions[k * 3 + 2]), k * 3);
      let normals = null;
      if (g.normals) {
        normals = new Float32Array(nv * 3);
        const r = m ? [...m.slice(0, 9), 0, 0, 0] : null;
        for (let k = 0; k < nv; k++) normals.set(place(r, g.normals[k * 3], g.normals[k * 3 + 1], g.normals[k * 3 + 2]), k * 3);
      }
      const glass = new Uint8Array(nv);
      const glassMat = g.materials.map(x => GLASS.test(x.texture));
      if (glassMat.some(Boolean)) for (let t = 0; t < g.nt; t++) if (glassMat[g.mats[t]]) for (let j = 0; j < 3; j++) glass[g.tris[t * 3 + j]] = 1;
      for (const l of g.lights) lights.push({ ...l, at: place(m, ...l.at) });
      // colors of its own stay (a white of the same value everywhere is no light of its own: the editor's models before 4.7.0)
      const own = g.prelit && !uniform(g.prelit);
      return { positions: pos, normals, tris: g.tris, glass, day0: own ? g.prelit : null, night0: own ? g.night : null };
    });
    return { geos, parts, lights };
  } catch { return null; }
}

// The DFF with the colors of each geometry ({ day, night } for each one, as shadeParts gives them; seeThrough: the alpha of these colors
// shows). read: lightParts of these bytes.
export function dffWithLight(bytes, read, colors) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = read.geos.map((g, i) => geometryWithLight(bytes, g, colors[i]));
  // the same file with the new geometries: their list and the clump take the new sizes
  const top = [...chunksIn(bytes, 0, bytes.length)], clump = top.find(c => c.type === T.CLUMP);
  const cl = kids(bytes, clump), list = cl.find(c => c.type === T.GEOLIST);
  const lk = kids(bytes, list);
  let gi = 0;
  const newList = wrap(T.GEOLIST, list.version, lk.map(c => (c.type === T.GEOMETRY ? out[gi++] : bytes.subarray(c.start, c.end))));
  const newClump = wrap(T.CLUMP, clump.version, cl.map(c => (c === list ? newList : bytes.subarray(c.start, c.end))));
  return join([bytes.subarray(0, clump.start), newClump, bytes.subarray(clump.end)]);
}

function geometryWithLight(bytes, g, { day, night, seeThrough = false }) {
  const nv = g.nv, nt = g.nt;
  let flags = (g.flags | PRELIT) & ~NORMALS;
  if (g.cut) flags &= ~TRISTRIP;
  if (seeThrough) flags &= ~LIT;                                    // with it the game takes the alpha of the material and not the one of the vertices
  // the struct
  const size = 16 + (g.old ? 12 : 0) + nv * 4 + g.sets * nv * 8 + nt * 8 + 16 + 8 + nv * 12;
  const s = new Uint8Array(size), v = new DataView(s.buffer);
  let p = 0;
  const u32 = (x) => { v.setUint32(p, x >>> 0, true); p += 4; };
  u32(flags); u32(nt); u32(nv); u32(1);
  if (g.old) { s.set(g.old, p); p += 12; }
  s.set(day.subarray(0, nv * 4), p); p += nv * 4;
  for (const uv of g.uvs) { s.set(new Uint8Array(uv.buffer, uv.byteOffset, nv * 8), p); p += nv * 8; }
  for (let i = 0; i < nt; i++, p += 8) {
    v.setUint16(p, g.tris[i * 3 + 1], true); v.setUint16(p + 2, g.tris[i * 3], true); v.setUint16(p + 4, g.mats[i], true); v.setUint16(p + 6, g.tris[i * 3 + 2], true);
  }
  if (g.cut) {
    // a sphere around the new vertices (the same place: only faces were cut, but it is written from them)
    let cx = 0, cy = 0, cz = 0, r = 0;
    for (let i = 0; i < nv; i++) { cx += g.positions[i * 3]; cy += g.positions[i * 3 + 1]; cz += g.positions[i * 3 + 2]; }
    cx /= nv; cy /= nv; cz /= nv;
    for (let i = 0; i < nv; i++) r = Math.max(r, Math.hypot(g.positions[i * 3] - cx, g.positions[i * 3 + 1] - cy, g.positions[i * 3 + 2] - cz));
    v.setFloat32(p, cx, true); v.setFloat32(p + 4, cy, true); v.setFloat32(p + 8, cz, true); v.setFloat32(p + 12, r, true);
  } else s.set(g.sphere, p);
  p += 16;
  u32(1); u32(0);
  s.set(new Uint8Array(g.positions.buffer, g.positions.byteOffset, nv * 12), p);
  const st = wrap(T.STRUCT, g.structVersion, [s]);
  // the materials: without MODULATE the game does not use their colors; white, as in the buildings of the game
  let mat = null;
  if (g.matList) {
    mat = bytes.slice(g.matList.start, g.matList.end);
    if (!(g.flags & MODULATE)) for (const m of g.materials) if (m.colorAt >= 0) mat.fill(255, m.colorAt - g.matList.start, m.colorAt - g.matList.start + 3);
  }
  // the extension: the colors of the night (and, after cutting, the faces of each material again)
  const version = g.chunk.version;
  const ext = [];
  for (const e of g.extKids) {
    if (e.type === T.NIGHT || (g.cut && e.type === T.BINMESH)) continue;
    ext.push(bytes.subarray(e.start, e.end));
  }
  if (g.cut) {
    const byMat = new Map();
    for (let i = 0; i < nt; i++) { const m = g.mats[i]; if (!byMat.has(m)) byMat.set(m, []); byMat.get(m).push(g.tris[i * 3], g.tris[i * 3 + 1], g.tris[i * 3 + 2]); }
    const lists = [...byMat].sort((a, b) => a[0] - b[0]);
    const b = new Uint8Array(12 + lists.reduce((n, [, l]) => n + 8 + l.length * 4, 0)), bv = new DataView(b.buffer);
    bv.setUint32(0, 0, true); bv.setUint32(4, lists.length, true); bv.setUint32(8, nt * 3, true);
    let q = 12;
    for (const [m, l] of lists) { bv.setUint32(q, l.length, true); bv.setUint32(q + 4, m, true); q += 8; for (const x of l) { bv.setUint32(q, x, true); q += 4; } }
    ext.push(wrap(T.BINMESH, version, [b]));
  }
  const nc = new Uint8Array(4 + nv * 4);
  new DataView(nc.buffer).setUint32(0, 1, true);
  nc.set(night.subarray(0, nv * 4), 4);
  ext.push(wrap(T.NIGHT, version, [nc]));
  const extVersion = g.extKids.length ? g.extKids[0].version : version;
  const kidsNow = kids(bytes, g.chunk);
  const extChunk = kidsNow.find(c => c.type === T.EXTENSION);
  const body = [st];
  if (mat) body.push(mat);
  for (const c of kidsNow) if (c.type !== T.STRUCT && c.type !== T.MATLIST && c.type !== T.EXTENSION) body.push(bytes.subarray(c.start, c.end));
  body.push(wrap(T.EXTENSION, extChunk ? extChunk.version : extVersion, ext));
  return wrap(T.GEOMETRY, version, body);
}
