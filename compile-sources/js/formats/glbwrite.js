// SPDX-License-Identifier: MPL-2.0
// Writes models to the .glb of Blender and the like (glTF 2.0 in one file), and pictures to .png, both made here so that the color under a fully
// see-through pixel and the exact alpha are kept (a canvas loses them). The shapes come as the editor keeps them (meters, Z up) and
// go out with Y up, as the format asks: whoever opens the file sees the model standing, in its real size.

const enc = new TextEncoder();
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (bytes) => { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

// { width, height, rgba } as the bytes of a .png
export async function writePng({ width, height, rgba }) {
  const row = width * 4, raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) {                       // each row as its difference from the one above, which packs better
    const at = y * (row + 1), src = y * row;
    raw[at] = y ? 2 : 0;
    for (let x = 0; x < row; x++) raw[at + 1 + x] = y ? rgba[src + x] - rgba[src + x - row] : rgba[src + x];
  }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const head = new Uint8Array(13), hv = new DataView(head.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height); head.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  for (const [type, data] of [['IHDR', head], ['IDAT', packed], ['IEND', new Uint8Array(0)]]) {
    const c = new Uint8Array(data.length + 12), v = new DataView(c.buffer);
    v.setUint32(0, data.length); c.set(enc.encode(type), 4); c.set(data, 8); v.setUint32(data.length + 8, crc(c.subarray(4, data.length + 8)));
    parts.push(c);
  }
  return join(parts);
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// The colors of the game are the ones of the screen; those of the format are of light
const toLight = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
// A place and a turn from Z up to Y up
const point = (p) => [p[0], p[2], -p[1]];
const turn = (q) => [q[0], q[2], -q[1], q[3]];

// scene: { images: [{ name, png }], materials: [{ name, color: [r, g, b, a] (0 to 1), image: index or -1, alpha: 'OPAQUE' | 'MASK' | 'BLEND', cutoff, bothSides }],
//   meshes: [{ name, positions, normals, uvs, colors (r, g, b, a of each vertex, 0 to 1, or null), parts: [{ indices, material }] }],
//   nodes: [{ name, position, quaternion, scale, mesh: index or undefined, children: [node], extras }] }
export function writeGlb(scene, { copyright = '' } = {}) {
  const chunks = [], views = [], accessors = [];
  let size = 0;
  const view = (bytes, target) => {
    const pad = (4 - (bytes.length & 3)) & 3;
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(bytes, new Uint8Array(pad));
    size += bytes.length + pad;
    return views.length - 1;
  };
  const accessor = (array, type, width, componentType, extra = {}) => {
    const bufferView = view(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), type === 'SCALAR' ? 34963 : 34962);
    accessors.push({ bufferView, componentType, count: array.length / width, type, ...extra });
    return accessors.length - 1;
  };
  const upright = (src) => { const out = new Float32Array(src.length); for (let i = 0; i < src.length; i += 3) { out[i] = src[i]; out[i + 1] = src[i + 2]; out[i + 2] = -src[i + 1]; } return out; };
  const meshes = scene.meshes.map((m) => {
    const pos = upright(m.positions), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) { min[i % 3] = Math.min(min[i % 3], pos[i]); max[i % 3] = Math.max(max[i % 3], pos[i]); }
    const attributes = { POSITION: accessor(pos, 'VEC3', 3, 5126, { min, max }) };
    if (m.normals) {                                       // (each of size 1, as the format asks)
      const n = upright(m.normals);
      for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (l > 1e-6) { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } else n[i + 1] = 1; }
      attributes.NORMAL = accessor(n, 'VEC3', 3, 5126);
    }
    if (m.uvs) attributes.TEXCOORD_0 = accessor(Float32Array.from(m.uvs), 'VEC2', 2, 5126);
    if (m.colors) attributes.COLOR_0 = accessor(Uint16Array.from(m.colors, (v, i) => Math.round((i % 4 === 3 ? v : toLight(v)) * 65535)), 'VEC4', 4, 5123, { normalized: true });
    const big = m.positions.length / 3 > 65535;
    return { name: m.name, primitives: m.parts.map(p => ({ attributes, material: p.material, indices: accessor(big ? Uint32Array.from(p.indices) : Uint16Array.from(p.indices), 'SCALAR', 1, big ? 5125 : 5123) })) };
  });
  const images = scene.images.map(im => ({ name: im.name, mimeType: 'image/png', bufferView: view(im.png) }));
  const nodes = [];
  const add = (n) => {
    const at = nodes.length, out = { name: n.name };
    nodes.push(out);
    if (n.position?.some(v => v)) out.translation = point(n.position);
    if (n.quaternion && Math.abs(n.quaternion[3]) < 1) out.rotation = turn(n.quaternion);
    if (n.scale?.some(v => Math.abs(v - 1) > 1e-6)) out.scale = [n.scale[0], n.scale[2], n.scale[1]];
    if (n.mesh !== undefined) out.mesh = n.mesh;
    if (n.extras) out.extras = n.extras;
    if (n.children?.length) out.children = n.children.map(add);
    return at;
  };
  const roots = scene.nodes.map(add);
  const json = {
    asset: { version: '2.0', generator: 'SA Map Studio', ...(copyright ? { copyright } : {}) },
    scene: 0, scenes: [{ nodes: roots }], nodes, meshes, accessors, bufferViews: views, buffers: [{ byteLength: size }],
    materials: scene.materials.map(m => ({
      name: m.name, doubleSided: !!m.bothSides, alphaMode: m.alpha, ...(m.alpha === 'MASK' ? { alphaCutoff: m.cutoff } : {}),
      pbrMetallicRoughness: { baseColorFactor: [...m.color.slice(0, 3).map(toLight), m.color[3]], metallicFactor: 0, roughnessFactor: 1, ...(m.image >= 0 ? { baseColorTexture: { index: m.image } } : {}) },
    })),
    ...(images.length ? { images, textures: images.map((_, i) => ({ source: i, sampler: 0 })), samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}),
  };
  const text = enc.encode(JSON.stringify(json)), textPad = (4 - (text.length & 3)) & 3, total = 12 + 8 + text.length + textPad + 8 + size;
  const head = new Uint8Array(20), hv = new DataView(head.buffer), mid = new Uint8Array(8), mv = new DataView(mid.buffer);
  hv.setUint32(0, 0x46546C67, true); hv.setUint32(4, 2, true); hv.setUint32(8, total, true); hv.setUint32(12, text.length + textPad, true); hv.setUint32(16, 0x4E4F534A, true);
  mv.setUint32(0, size, true); mv.setUint32(4, 0x004E4942, true);
  return join([head, text, new Uint8Array(textPad).fill(32), mid, ...chunks]);
}
