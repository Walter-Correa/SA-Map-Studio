// SPDX-License-Identifier: MPL-2.0
// What a click goes through: the parts of a surface where its picture has nothing (the gaps of a sheet of wires, of leaves, of a fence)
import * as THREE from 'three';

const uv = new THREE.Vector2();

// How opaque a picture is at a point of it (0 to 1); null when it can not be told
function alphaAt(tex, at) {
  const mip = tex.isCompressedTexture ? tex.mipmaps?.[0] : tex.image, data = mip?.data;
  if (!data || !mip.width || !mip.height) return null;
  tex.transformUv(uv.copy(at));
  const x = Math.min(mip.width - 1, Math.max(0, Math.floor(uv.x * mip.width))), y = Math.min(mip.height - 1, Math.max(0, Math.floor(uv.y * mip.height)));
  if (!tex.isCompressedTexture) return tex.format === THREE.RGBAFormat && data.length >= mip.width * mip.height * 4 ? data[(y * mip.width + x) * 4 + 3] / 255 : null;
  if (tex.format === THREE.RGB_S3TC_DXT1_Format) return 1;
  const i = (y & 3) * 4 + (x & 3), block = (y >> 2) * Math.max(1, (mip.width + 3) >> 2) + (x >> 2);
  if (tex.format === THREE.RGBA_S3TC_DXT1_Format) {
    const p = block * 8;
    if (p + 8 > data.length) return null;
    const c0 = data[p] | (data[p + 1] << 8), c1 = data[p + 2] | (data[p + 3] << 8);
    return c0 <= c1 && ((data[p + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3) === 3 ? 0 : 1;
  }
  const p = block * 16;
  if (p + 16 > data.length) return null;
  if (tex.format === THREE.RGBA_S3TC_DXT3_Format) return ((data[p + (i >> 1)] >> ((i & 1) * 4)) & 15) / 15;
  if (tex.format !== THREE.RGBA_S3TC_DXT5_Format) return null;
  const a0 = data[p], a1 = data[p + 1], bit = i * 3, at0 = p + 2 + (bit >> 3);
  const k = ((data[at0] | (at0 + 1 < p + 8 ? data[at0 + 1] << 8 : 0)) >> (bit & 7)) & 7;
  if (k < 2) return (k ? a1 : a0) / 255;
  if (a0 > a1) return ((8 - k) * a0 + (k - 1) * a1) / 7 / 255;
  return k === 6 ? 0 : k === 7 ? 1 : ((6 - k) * a0 + (k - 1) * a1) / 5 / 255;
}

// Is nothing drawn where the ray hit this surface?
export function isHole({ object, face, uv: at }) {
  const m = Array.isArray(object.material) ? object.material[face?.materialIndex ?? 0] : object.material;
  if (!face || !at || !m?.map || !(m.transparent || m.alphaTest > 0)) return false;
  const a = alphaAt(m.map, at);
  return a !== null && a * (m.opacity ?? 1) < Math.max(m.alphaTest || 0, 0.1 * (m.opacity ?? 1));
}

// Among what is under the mouse, the nearest first: the first one, unless an item of the project is seen through a gap of it. A gap with no item
// behind still takes what it belongs to (a thin fence or the wires of the map would be too hard to click)
export function throughHoles(hits) {
  const first = hits[0];
  if (!first || !isHole(first)) return first || null;
  const seen = hits.find(h => !isHole(h));
  return seen?.object.userData.uid ? seen : first;
}
