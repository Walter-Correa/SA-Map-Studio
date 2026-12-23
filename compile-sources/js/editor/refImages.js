// SPDX-License-Identifier: MPL-2.0
// Reference images (Map > View > Reference image, both modes): pictures of the user that help to build, kept with the project and
// never exported (no Pawn, IPL, CLEO, mod or map file reads them). Each one is shown in one of two ways:
//   ground  lying on the map, half transparent, at a height and a turn of its own, as big as its width in meters. Its place and
//           size can be fitted with two points: two points of the picture and where they are on the map (fitTwoPoints).
//   camera  fixed on the screen over the 3D map, to copy a photo taken from a point of view: the camera is moved until the lines of
//           the map meet the ones of the photo. It keeps its field of view and, once saved, that camera.
// A hidden image is not drawn; a locked one lets the clicks go through to the map. project.refImages is a state of the project
// (editor/project.js STATES): every change is a step of the undo history, the versions of the project compare it, and the
// pictures go into the project file apart (refPics, by id), as the pictures of the radar do, so a step of undo keeps only ids.
//   { id, name, pic, mode: 'ground' | 'camera', hidden, locked, opacity (0.05 to 1), top (drawn over everything),
//     x, y, z, rz, w (ground: middle, height, turn in degrees, width in meters),
//     ox, oy, scale, fov, cam: { x, y, z, yaw, pitch } | null (camera: shift and size on the screen in %, field of view) }

import { sweepStore } from './radar.js';
import { t } from '../ui/i18n.js';

const pics = new Map();            // id -> { url (data URL), width, height }
const PIC_ID = /^q[0-9a-f]{16}$/;
const ID_RE = /^[\w-]{1,40}$/;
export const MAX_IMAGES = 30;
export const MAX_SIDE = 2048;      // (pixels: a bigger picture is made smaller when it comes in)

function hashOf(text) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + (a >>> 7)), 0x5bd1e995) >>> 0;
  }
  return 'q' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
const okUrl = (u) => typeof u === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(u);

// Keeps a picture (a data URL of a PNG, JPEG or WebP) and returns its id
export function putRefPic(url, width, height) {
  const id = hashOf(url);
  if (!pics.has(id)) pics.set(id, { url, width: width | 0, height: height | 0 });
  return id;
}
export const refPicOf = (id) => pics.get(id) || null;
const idle = new Set();
export const sweepRefPics = (used) => sweepStore(pics, idle, used);      // (see editor/radar.js)
// The pictures of a project file (or of a version of it, or of an import) come into the store
export function takeRefPics(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const [id, v] of Object.entries(obj)) {
    if (!PIC_ID.test(id) || !v || !okUrl(v.url) || !(v.width > 0) || !(v.height > 0)) continue;
    if (!pics.has(id)) pics.set(id, { url: v.url, width: v.width | 0, height: v.height | 0 });
  }
}
// The pictures the images of a project use, for its file
export function refPicsOf(list) {
  const out = {};
  for (const r of list || []) if (pics.has(r.pic)) out[r.pic] = pics.get(r.pic);
  return out;
}

// ---------------------------------------------------------------------------------------------- the images
const num = (v, def, lo = -Infinity, hi = Infinity) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : def);
const r4 = (v) => Math.round(v * 10000) / 10000;
const cleanName = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
let seq = 0;
export const newRefId = () => 'ri' + Date.now().toString(36) + (seq++).toString(36);

function cleanImage(r) {
  if (!r || typeof r !== 'object' || !PIC_ID.test(r.pic) || !pics.has(r.pic)) return null;
  const c = r.cam && typeof r.cam === 'object' && ['x', 'y', 'z', 'yaw', 'pitch'].every(k => Number.isFinite(+r.cam[k]))
    ? { x: r4(+r.cam.x), y: r4(+r.cam.y), z: r4(+r.cam.z), yaw: r4(+r.cam.yaw), pitch: r4(+r.cam.pitch) } : null;
  return {
    id: ID_RE.test(r.id) ? r.id : newRefId(),
    name: cleanName(r.name) || t('Imagem'),
    pic: r.pic,
    mode: r.mode === 'camera' ? 'camera' : 'ground',
    hidden: !!r.hidden,
    locked: !!r.locked,
    opacity: r4(num(r.opacity, 0.6, 0.05, 1)),
    top: !!r.top,
    x: r4(num(r.x, 0, -20000, 20000)), y: r4(num(r.y, 0, -20000, 20000)), z: r4(num(r.z, 0, -1000, 3000)),
    rz: r4(num(r.rz, 0, -360, 360)), w: r4(num(r.w, 100, 0.1, 12000)),
    ox: r4(num(r.ox, 0, -100, 100)), oy: r4(num(r.oy, 0, -100, 100)), scale: r4(num(r.scale, 100, 10, 400)), fov: r4(num(r.fov, 65, 10, 120)),
    cam: c,
  };
}
export function makeRefImages(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanImage).filter(r => r && !seen.has(r.id) && seen.add(r.id)).slice(0, MAX_IMAGES);
}

// A new image of the picture `pic`, lying on the ground at `at` ({ x, y, z }), `w` meters wide
export function newRefImage(pic, name, at, w = 100) {
  return cleanImage({ id: newRefId(), name, pic, mode: 'ground', opacity: 0.6, x: at.x, y: at.y, z: at.z, rz: 0, w });
}

// The size of an image on the ground: [width, height] in meters (the height follows the picture)
export function refSize(img) {
  const p = refPicOf(img.pic);
  return [img.w, p && p.width ? img.w * p.height / p.width : img.w];
}

// Where a point of the picture (in pixels, from the top left corner) is on the map
export function picToWorld(img, px, py) {
  const p = refPicOf(img.pic);
  if (!p) return null;
  const s = img.w / p.width, lx = (px - p.width / 2) * s, ly = (p.height / 2 - py) * s;
  const a = img.rz * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
  return { x: img.x + lx * c - ly * n, y: img.y + lx * n + ly * c };
}

// The place, turn and width that put the points a and b of the picture ([x, y] in pixels) on the points p and q of the map
// ({ x, y }). Null when the points are too close to say it
export function fitTwoPoints(img, a, b, p, q) {
  const pic = refPicOf(img.pic);
  if (!pic) return null;
  const dax = b[0] - a[0], day = -(b[1] - a[1]), dwx = q.x - p.x, dwy = q.y - p.y;
  const la = Math.hypot(dax, day), lw = Math.hypot(dwx, dwy);
  if (la < 2 || lw < 0.1) return null;
  const s = lw / la, turn = Math.atan2(dwy, dwx) - Math.atan2(day, dax);
  const lx = (a[0] - pic.width / 2) * s, ly = (pic.height / 2 - a[1]) * s, c = Math.cos(turn), n = Math.sin(turn);
  let rz = turn * 180 / Math.PI;
  rz = ((rz % 360) + 540) % 360 - 180;
  return { x: r4(p.x - (lx * c - ly * n)), y: r4(p.y - (lx * n + ly * c)), rz: r4(rz), w: r4(s * pic.width) };
}
