// SPDX-License-Identifier: MPL-2.0
// Reads 3D models made in other programs (Blender and the like) into one triangle mesh with its materials, ready to be
// turned into a DFF (formats/rwbuild.js): Wavefront .obj (with its .mtl), glTF (.gltf with its files, or .glb) and binary
// FBX. Positions come out in meters with Z up, as the game uses; texture pictures come back as Blobs by file name.
//
// Result: { positions: number[], uvs: number[], tris: [[a, b, c, material]], materials: [{ name, color: [r, g, b, a],
// image: Blob | null, imageName }], warnings: [] }

// ------------------------------------------------------------------------------------------------ common

class MeshOut {
  constructor() { this.positions = []; this.uvs = []; this.tris = []; this.materials = []; this.warnings = []; this.keys = new Map(); }
  material(name, color = [255, 255, 255, 255], image = null, imageName = '') {
    let i = this.materials.findIndex(m => m.name === name);
    if (i < 0) { i = this.materials.length; this.materials.push({ name, color, image, imageName }); }
    return i;
  }
  // one vertex per position + uv pair (the DFF keeps one uv per vertex)
  vertex(x, y, z, u, v) {
    const k = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)},${u.toFixed(5)},${v.toFixed(5)}`;
    let i = this.keys.get(k);
    if (i === undefined) { i = this.positions.length / 3; this.keys.set(k, i); this.positions.push(x, y, z); this.uvs.push(u, v); }
    return i;
  }
  tri(a, b, c, m) { if (a !== b && b !== c && a !== c) this.tris.push([a, b, c, m]); }
  // (a material no triangle uses would be an index of the model that changes nothing)
  result() {
    const used = [...new Set(this.tris.map(t => t[3]))].sort((a, b) => a - b), at = new Map(used.map((m, i) => [m, i]));
    return { positions: this.positions, uvs: this.uvs, tris: this.tris.map(([a, b, c, m]) => [a, b, c, at.get(m)]), materials: used.map(m => this.materials[m]), warnings: this.warnings };
  }
}

// Y up (glTF, most exports) to the game's Z up
const yUp = ([x, y, z]) => [x, -z, y];
const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();
const findFile = (files, name) => {
  const want = baseName(name).toLowerCase();
  return want ? files.find(f => f.name.toLowerCase() === want) || null : null;
};

// 4 x 4 column-major matrices
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
// A transform that mirrors (a scale of -1 on one axis) turns the faces inside out: their corners go in the other order
const mirrors = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const m = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    t[0], t[1], t[2], 1];
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= s[c];
  return m;
}
// Euler XYZ in degrees (FBX order: X first) as a quaternion
function eulerXYZ([ax, ay, az]) {
  const d = Math.PI / 360, cx = Math.cos(ax * d), sx = Math.sin(ax * d), cy = Math.cos(ay * d), sy = Math.sin(ay * d), cz = Math.cos(az * d), sz = Math.sin(az * d);
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}

// ------------------------------------------------------------------------------------------------ OBJ

function parseMtl(text) {
  const mats = new Map();
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const [k, ...rest] = line.split(/\s+/);
    const v = rest.join(' ');
    if (k === 'newmtl') { cur = { color: [255, 255, 255, 255], map: '' }; mats.set(v, cur); }
    else if (!cur) continue;
    else if (k === 'Kd') { const c = rest.map(Number); cur.color = [c[0], c[1], c[2]].map(n => Math.round(Math.max(0, Math.min(1, n || 0)) * 255)).concat(cur.color[3]); }
    else if (k === 'd') cur.color[3] = Math.round(Math.max(0, Math.min(1, +rest[0])) * 255);
    else if (k === 'Tr') cur.color[3] = Math.round((1 - Math.max(0, Math.min(1, +rest[0]))) * 255);
    else if (k === 'map_Kd') cur.map = rest[0]?.startsWith('-') ? rest[rest.length - 1] : v;      // (a file name may have spaces; after options, the last word)
  }
  return mats;
}

export async function readObj(file, files, { up = 'y', scale = 1 } = {}) {
  const text = await file.text();
  const out = new MeshOut();
  const P = [], UV = [];
  let mtl = new Map(), mat = out.material('default');
  const toGame = up === 'y' ? yUp : (p) => p;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const sp = line.split(/\s+/);
    const k = sp[0];
    if (k === 'v') P.push(toGame([+sp[1] * scale, +sp[2] * scale, +sp[3] * scale]));
    else if (k === 'vt') UV.push([+sp[1] || 0, 1 - (+sp[2] || 0)]);
    else if (k === 'mtllib') {
      const f = findFile(files, sp.slice(1).join(' '));
      if (f) mtl = parseMtl(await f.text()); else out.warnings.push('mtl');
    } else if (k === 'usemtl') {
      const name = sp.slice(1).join(' ');
      const m = mtl.get(name);
      const img = m?.map ? findFile(files, m.map) : null;
      if (m?.map && !img) out.warnings.push('image:' + baseName(m.map));
      mat = out.material(name, m?.color || [255, 255, 255, 255], img, img ? img.name : '');
    } else if (k === 'f') {
      const idx = sp.slice(1).map(tok => {
        const [vi, ti] = tok.split('/');
        const a = +vi, b = ti ? +ti : 0;
        const p = P[a < 0 ? P.length + a : a - 1], t = b ? UV[b < 0 ? UV.length + b : b - 1] : [0, 0];
        return p ? out.vertex(p[0], p[1], p[2], t[0], t[1]) : -1;
      });
      if (idx.some(i => i < 0)) continue;
      for (let i = 1; i + 1 < idx.length; i++) out.tri(idx[0], idx[i], idx[i + 1], mat);
    }
  }
  return out.result();
}

// ------------------------------------------------------------------------------------------------ glTF / GLB

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export async function readGltf(file, files, { scale = 1 } = {}) {
  const buf = await file.arrayBuffer();
  const dv = new DataView(buf);
  let json, bin = null;
  if (dv.getUint32(0, true) === 0x46546c67) {                               // 'glTF' binary
    let pos = 12;
    while (pos + 8 <= buf.byteLength) {
      const len = dv.getUint32(pos, true), type = dv.getUint32(pos + 4, true);
      const data = buf.slice(pos + 8, pos + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
      else if (type === 0x004e4942) bin = data;
      pos += 8 + len;
    }
  } else json = JSON.parse(new TextDecoder().decode(buf));
  const out = new MeshOut();
  const buffers = await Promise.all((json.buffers || []).map(async (b, i) => {
    if (!b.uri) return bin;
    if (b.uri.startsWith('data:')) return (await fetch(b.uri)).arrayBuffer();
    const f = findFile(files, decodeURIComponent(b.uri));
    if (!f) { out.warnings.push('buffer:' + baseName(b.uri)); return new ArrayBuffer(b.byteLength || 0); }
    return f.arrayBuffer();
  }));
  const view = (i) => { const bv = json.bufferViews[i]; return { buf: buffers[bv.buffer], off: bv.byteOffset || 0, len: bv.byteLength, stride: bv.byteStride || 0 }; };
  const accessor = (i) => {
    const a = json.accessors[i], n = NCOMP[a.type], C = COMP[a.componentType];
    const out2 = new Float32Array(a.count * n);
    if (a.bufferView === undefined) return { data: out2, n };
    const v = view(a.bufferView);
    const stride = v.stride || n * C.BYTES_PER_ELEMENT;
    const base = v.off + (a.byteOffset || 0);
    const dvv = new DataView(v.buf);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
      let val = dvv[get](base + k * stride + c * C.BYTES_PER_ELEMENT, true);
      if (a.normalized && a.componentType !== 5126) val /= { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1;
      out2[k * n + c] = val;
    }
    return { data: out2, n };
  };
  const imageOf = (texIndex) => {
    const tex = json.textures?.[texIndex];
    const img = tex !== undefined ? json.images?.[tex.source] : null;
    if (!img) return { blob: null, name: '' };
    if (img.bufferView !== undefined) {
      const v = view(img.bufferView);
      return { blob: new Blob([v.buf.slice(v.off, v.off + v.len)], { type: img.mimeType || 'image/png' }), name: img.name || `image${tex.source}` };
    }
    if (img.uri?.startsWith('data:')) return { blob: null, name: '', uri: img.uri };
    const f = img.uri ? findFile(files, decodeURIComponent(img.uri)) : null;
    if (!f) out.warnings.push('image:' + baseName(img.uri));
    return { blob: f, name: f ? f.name : '' };
  };
  const matIndex = async (mi) => {
    if (mi === undefined) return out.material('default');
    const m = json.materials[mi];
    const pbr = m.pbrMetallicRoughness || {};
    const f = pbr.baseColorFactor || [1, 1, 1, 1];
    let { blob, name, uri } = pbr.baseColorTexture ? imageOf(pbr.baseColorTexture.index) : { blob: null, name: '' };
    if (uri) { blob = await (await fetch(uri)).blob(); name = `${m.name || 'mat' + mi}.png`; }
    // (the colors of the format are of light; those of the game are the ones of the screen)
    const screen = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    return out.material(m.name || `material${mi}`, f.map((v, k) => Math.round((k < 3 ? screen : Number)(Math.max(0, Math.min(1, v))) * 255)), blob, name);
  };
  const S = [scale, scale, scale];
  const visit = async (ni, parent) => {
    const node = json.nodes[ni];
    const local = node.matrix ? node.matrix.slice() : trs(node.translation, node.rotation, node.scale);
    const world = mul(parent, local), flip = mirrors(world);
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
        const pos = accessor(prim.attributes.POSITION).data;
        const uv = prim.attributes.TEXCOORD_0 !== undefined ? accessor(prim.attributes.TEXCOORD_0).data : null;
        const m = await matIndex(prim.material);
        const count = pos.length / 3;
        const map = new Int32Array(count);
        for (let k = 0; k < count; k++) {
          const p = yUp(apply(world, [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]])).map((v, c) => v * S[c]);
          map[k] = out.vertex(p[0], p[1], p[2], uv ? uv[k * 2] : 0, uv ? uv[k * 2 + 1] : 0);
        }
        const ind = prim.indices !== undefined ? accessor(prim.indices).data : Float32Array.from({ length: count }, (_, k) => k);
        for (let k = 0; k + 2 < ind.length; k += 3) out.tri(map[ind[k]], map[ind[k + (flip ? 2 : 1)]], map[ind[k + (flip ? 1 : 2)]], m);
      }
    }
    for (const c of node.children || []) await visit(c, world);
  };
  const scene = json.scenes?.[json.scene || 0];
  const roots = scene ? scene.nodes : (json.nodes || []).map((_, i) => i);
  for (const r of roots) await visit(r, ident());
  return out.result();
}

// ------------------------------------------------------------------------------------------------ FBX (binary)

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const ab = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new DataView(ab);
}

async function fbxTree(buf) {
  const dv = new DataView(buf);
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, 20));
  if (head !== 'Kaydara FBX Binary  ') throw new Error('fbx-ascii');
  const version = dv.getUint32(23, true);
  const wide = version >= 7500;
  const u = (p) => (wide ? Number(dv.getBigUint64(p, true)) : dv.getUint32(p, true));
  const W = wide ? 8 : 4;
  const readNode = async (pos) => {
    const end = u(pos), nProps = u(pos + W), propLen = u(pos + W * 2);
    const nameLen = dv.getUint8(pos + W * 3);
    if (end === 0) return { node: null, next: pos + W * 3 + 1 };
    if (end <= pos || end > buf.byteLength) throw new Error('fbx-prop');   // a damaged file: it would go round forever
    const name = new TextDecoder().decode(new Uint8Array(buf, pos + W * 3 + 1, nameLen));
    let p = pos + W * 3 + 1 + nameLen;
    const props = [];
    for (let i = 0; i < nProps; i++) {
      const t = String.fromCharCode(dv.getUint8(p)); p++;
      if (t === 'Y') { props.push(dv.getInt16(p, true)); p += 2; }
      else if (t === 'C') { props.push(!!dv.getUint8(p)); p += 1; }
      else if (t === 'I') { props.push(dv.getInt32(p, true)); p += 4; }
      else if (t === 'F') { props.push(dv.getFloat32(p, true)); p += 4; }
      else if (t === 'D') { props.push(dv.getFloat64(p, true)); p += 8; }
      else if (t === 'L') { props.push(Number(dv.getBigInt64(p, true))); p += 8; }
      else if (t === 'S' || t === 'R') {
        const len = dv.getUint32(p, true); p += 4;
        const bytes = new Uint8Array(buf, p, len);
        props.push(t === 'S' ? new TextDecoder().decode(bytes) : bytes); p += len;
      } else if ('fdlib'.includes(t)) {
        const n = dv.getUint32(p, true), enc = dv.getUint32(p + 4, true), clen = dv.getUint32(p + 8, true); p += 12;
        const raw = new Uint8Array(buf, p, clen); p += clen;
        const d = enc === 1 ? await inflate(raw) : new DataView(raw.slice().buffer);
        const size = { f: 4, d: 8, l: 8, i: 4, b: 1 }[t];
        const arr = new Array(n);
        for (let k = 0; k < n; k++) arr[k] = t === 'f' ? d.getFloat32(k * 4, true) : t === 'd' ? d.getFloat64(k * 8, true) : t === 'l' ? Number(d.getBigInt64(k * 8, true)) : t === 'i' ? d.getInt32(k * 4, true) : d.getUint8(k);
        props.push(arr);
        void size;
      } else throw new Error('fbx-prop');
    }
    p = pos + W * 3 + 1 + nameLen + propLen;
    const children = [];
    while (p < end) {
      const r = await readNode(p);
      if (!r.node) { p = r.next; break; }
      children.push(r.node); p = r.next;
    }
    return { node: { name, props, children }, next: end };
  };
  const roots = [];
  let p = 27;
  while (p < buf.byteLength - 160) {
    const r = await readNode(p);
    if (!r.node) break;
    roots.push(r.node); p = r.next;
  }
  return roots;
}

const child = (n, name) => n?.children.find(c => c.name === name);
function props70(n) {
  const out = {};
  for (const p of child(n, 'Properties70')?.children || []) out[p.props[0]] = p.props.slice(4);
  return out;
}

export async function readFbx(file, files, { scale = 1 } = {}) {
  const roots = await fbxTree(await file.arrayBuffer());
  const out = new MeshOut();
  const gs = props70(roots.find(r => r.name === 'GlobalSettings'));
  const unit = (gs.UnitScaleFactor?.[0] ?? 1) / 100;                         // FBX counts centimeters
  const upAxis = gs.UpAxis?.[0] ?? 1;
  const objects = roots.find(r => r.name === 'Objects')?.children || [];
  const byId = new Map(objects.map(o => [o.props[0], o]));
  const conns = (roots.find(r => r.name === 'Connections')?.children || []).map(c => ({ kind: c.props[0], from: c.props[1], to: c.props[2] }));
  const parentsOf = (id) => conns.filter(c => c.from === id).map(c => byId.get(c.to)).filter(Boolean);
  const childrenOf = (id) => conns.filter(c => c.to === id).map(c => byId.get(c.from)).filter(Boolean);
  // The place of a node as the FBX SDK puts it: the translation, the rotation between its pre and post rotations, around its pivot, and the
  // scale around its own pivot (3ds Max and Maya use them)
  const move = (v, sign = 1) => trs((v || [0, 0, 0]).map(x => x * sign));
  const turned = (v, order = 'XYZ') => [...order].reduce((m, ax) => mul(trs([0, 0, 0], eulerXYZ([..."XYZ"].map((c, i) => (c === ax ? v[i] : 0)))), m), ident());
  const unturned = (v) => { const m = turned(v); return [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]; };
  const localOf = (model) => {
    const pr = props70(model), active = !!pr.RotationActive?.[0], zero = [0, 0, 0];
    const order = (active && ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX'][pr.RotationOrder?.[0] | 0]) || 'XYZ';
    return [
      move(pr.RotationOffset), move(pr.RotationPivot), active ? turned(pr.PreRotation || zero) : ident(), turned(pr['Lcl Rotation'] || zero, order),
      active ? unturned(pr.PostRotation || zero) : ident(), move(pr.RotationPivot, -1), move(pr.ScalingOffset), move(pr.ScalingPivot),
      trs(zero, [0, 0, 0, 1], pr['Lcl Scaling'] || [1, 1, 1]), move(pr.ScalingPivot, -1),
    ].reduce(mul, move(pr['Lcl Translation']));
  };
  // What moves the mesh inside its own node (the nodes under it do not get it)
  const insideOf = (model) => { const pr = props70(model); return trs(pr.GeometricTranslation || [0, 0, 0], eulerXYZ(pr.GeometricRotation || [0, 0, 0]), pr.GeometricScaling || [1, 1, 1]); };
  const worldOf = (model) => {
    let m = localOf(model);
    let cur = model;
    for (let guard = 0; guard < 32; guard++) {
      const par = parentsOf(cur.props[0]).find(o => o.name === 'Model');
      if (!par) break;
      m = mul(localOf(par), m); cur = par;
    }
    return m;
  };
  const toGame = upAxis === 2 ? (p) => p : yUp;
  for (const geo of objects.filter(o => o.name === 'Geometry')) {
    const verts = child(geo, 'Vertices')?.props[0];
    const index = child(geo, 'PolygonVertexIndex')?.props[0];
    if (!verts || !index) continue;
    const model = parentsOf(geo.props[0]).find(o => o.name === 'Model');
    const world = model ? mul(worldOf(model), insideOf(model)) : ident(), flip = mirrors(world);
    const mats = model ? childrenOf(model.props[0]).filter(o => o.name === 'Material') : [];
    const matIds = await Promise.all(mats.map(async (m) => {
      const pr = props70(m);
      const c = pr.DiffuseColor || pr.Diffuse || [1, 1, 1];
      const tex = childrenOf(m.props[0]).find(o => o.name === 'Texture');
      const fname = tex ? (child(tex, 'RelativeFilename')?.props[0] || child(tex, 'FileName')?.props[0] || '') : '';
      const img = fname ? findFile(files, fname) : null;
      if (fname && !img) out.warnings.push('image:' + baseName(fname));
      return out.material(String(m.props[1] || 'material').split('\u0000')[0], [c[0], c[1], c[2]].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).concat(255), img, img ? img.name : '');
    }));
    if (!matIds.length) matIds.push(out.material('default'));
    const uvL = child(geo, 'LayerElementUV');
    const uvs = uvL ? child(uvL, 'UV')?.props[0] : null, uvIdx = uvL ? child(uvL, 'UVIndex')?.props[0] : null;
    const uvMap = uvL ? child(uvL, 'MappingInformationType')?.props[0] : '';
    const matL = child(geo, 'LayerElementMaterial');
    const polyMats = matL ? child(matL, 'Materials')?.props[0] : null;
    const allSame = matL ? child(matL, 'MappingInformationType')?.props[0] === 'AllSame' : true;
    let poly = [], polyNo = 0;
    for (let k = 0; k < index.length; k++) {
      let vi = index[k];
      const last = vi < 0;
      if (last) vi = ~vi;
      let u = 0, v = 0;
      if (uvs) {
        const ui = uvMap === 'ByPolygonVertex' ? (uvIdx ? uvIdx[k] : k) : (uvIdx ? uvIdx[vi] : vi);
        u = uvs[ui * 2] || 0; v = 1 - (uvs[ui * 2 + 1] || 0);
      }
      const p = toGame(apply(world, [verts[vi * 3], verts[vi * 3 + 1], verts[vi * 3 + 2]])).map(n => n * unit * scale);
      poly.push(out.vertex(p[0], p[1], p[2], u, v));
      if (last) {
        const m = matIds[(allSame || !polyMats ? polyMats?.[0] : polyMats[polyNo]) | 0] ?? matIds[0];
        for (let i = 1; i + 1 < poly.length; i++) out.tri(poly[0], poly[flip ? i + 1 : i], poly[flip ? i : i + 1], m);
        poly = []; polyNo++;
      }
    }
  }
  return out.result();
}

// By the file extension
export async function readModel(file, files, opts = {}) {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'obj') return readObj(file, files, opts);
  if (ext === 'gltf' || ext === 'glb') return readGltf(file, files, opts);
  if (ext === 'fbx') return readFbx(file, files, opts);
  throw new Error('format');
}
