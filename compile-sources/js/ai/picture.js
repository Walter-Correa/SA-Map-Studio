// SPDX-License-Identifier: MPL-2.0
// The pictures of the map for the AI, taken by a camera of its own: the map of the user stays where it is. The models of the game around the place are
// loaded and put in a group of the picture, the draft goes over the project, and everything is drawn in one go into a picture that is not the screen.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { ghostsOfRows, isDrawn, looksSame } from '../ui/aiPreview.js';
import { gameOnly, hideAgain } from '../ui/gameOnly.js';
import { lendSky } from '../ui/skyState.js';
import { iplQuaternion } from '../world/models.js';
import { sharedGround } from '../world/groundCol.js';
import { AiError, breathe, until } from './link.js';
import { Land, matrixOf, readBoxes, solidOf, workIn } from './land.js';
import { draftNow, seen } from './draft.js';
import { markPlace } from './mark.js';

const W = 800, H = 600, FOV = 50, EYES = 1.65;
const FAR = 900, HORIZON = 2200, LOD_FROM = 250, MOST = 1500, LOAD_MS = 25000;   // m seen, and with the far models (LOD); from where these do; instances in a picture; time for the models
const ROOMS = 900;                                               // m: over this are the interiors
const KEEP = new Set(['vegetacao_procedural', 'agua', 'projeto', 'attached']);
const SIDES = { north: [0, 1], northeast: [1, 1], east: [1, 0], southeast: [1, -1], south: [0, -1], southwest: [-1, -1], west: [-1, 0], northwest: [-1, 1] };
const D2R = Math.PI / 180;
const n1 = (v) => Math.round(v * 10) / 10;

export async function takeLook(a, job) {
  const p = a.draft === false ? app.project : seen(), draft = a.draft === false ? null : draftNow(), land = Land.of(p);
  workIn(a);
  const rows = draft ? [...draft.rows().values()].filter(r => r.kind !== 'textDraws') : [];      // (those are on the screen of the player: look_textdraws)
  const spot = await placeOf(a, rows, land, job), from = a.eye ? 'eye' : a.from || 'top', room = spot.z > ROOMS, width = a.width || spot.width || 60;
  const cam = cameraOf(from, spot, width, a, room, land);
  job.say('look');
  const { group, late, cut } = await scenery(cam, spot, width, land.hidden, job);
  let extra = null, lines = null;
  try {
    extra = await itemsOf(rows, job);
    if (a.collision) lines = solids(land, spot, Math.min(width / 2 + 5, 80));
    if (a.grid) await land.load([[spot.x, spot.y]], Math.min(width, 150) / 2, job);
    const canvas = await draw(cam, group, extra, lines, rows);
    const c = canvas.getContext('2d');
    if (a.grid) gridOver(c, cam, spot, width, land);
    const list = a.numbers ? numbersOver(c, cam, rows, spot, width) : [], small = a.numbers ? 0 : ringsOver(c, cam, rows, await readBoxes());
    if (from === 'top') compass(c, width);
    const text = [from === 'top' ? `Seen from straight above, north up. Middle: ${n1(spot.x)}, ${n1(spot.y)}; ${n1(width)} m across, ${n1(width * H / W)} m from top to bottom.`
      : from === 'eye' ? `Seen by the camera at ${a.eye.map(n1).join(', ')}, looking at ${a.at.map(n1).join(', ')}.`
      : from === 'player' ? `Seen by a person standing at ${n1(spot.x)}, ${n1(spot.y)}, ${n1(spot.z)}, looking to heading ${Math.round(cam.userData.heading)} (0 north, 90 west).`
        : `Seen from the ${from}, looking down at ${n1(spot.x)}, ${n1(spot.y)}, ${n1(spot.z)}, about ${n1(width)} m across.`];
    if (cam.userData.cut) text.push('The roof is cut out of the picture to show the inside.');
    if (a.collision) text.push('Lines: what is solid (white: the map, orange: the project and the draft).');
    if (late) text.push(`${late} models of the place could not be loaded in time and are missing: take the picture again.`);
    if (cut) text.push('Too much in this picture: the smallest and farthest objects were left out. Ask for a smaller width.');
    if (small) text.push(`Orange circles: ${small} items of your draft, too small to be seen in a picture this wide.`);
    if (list.length) text.push('Numbers:', ...list);
    return { text: text.join('\n'), images: [await jpeg(canvas)] };
  } finally {
    leave(group);
    extra?.userData.dispose?.();
    lines?.traverse(o => { o.geometry?.dispose(); });
  }
}

// The map of the test as the game shows it: from its camera (lens: Game.lens, in game_window.py), with its hour and its weather ({ weather, hour, minute }).
// map: the one in the game (ai/gameMap.js); draft: with what this one makes
export async function sameView(lens, sky, map, draft, job) {
  const cam = new THREE.PerspectiveCamera(2 * Math.atan(lens.wide[1]) / D2R, lens.wide[0] / lens.wide[1], 0.1, HORIZON * 1.5), [x, y, z] = lens.eye;
  cam.position.set(x, y, z);
  cam.up.set(...lens.up);
  cam.lookAt(x + lens.front[0], y + lens.front[1], z + lens.front[2]);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const { group, late } = await scenery(cam, { x, y, z }, 60, Land.of(map).hidden, job), rows = draft ? [...draft.rows().values()].filter(r => r.kind !== 'textDraws') : [];
  let extra = null;
  try { extra = await itemsOf(rows, job); return { canvas: await draw(cam, group, extra, null, rows, { ...sky, of: map }), late }; } finally { leave(group); extra?.userData.dispose?.(); }
}
function leave(group) {
  app.vp.scene.remove(group);
  group.clear();
  app.streamer.trimAt ||= performance.now() + 5000;                      // (the models it brought leave memory as the ones of a place left behind)
}

// Where the picture is taken: what was asked, else the draft, the marked place, the selection, the camera of the user
export async function placeOf(a, rows, land, job) {
  let x, y, z = null, width = 0;
  if (a.at) [x, y, z = null] = a.at;
  else {
    const pts = rows.map(r => r.after.data || r.before.data).filter(d => Number.isFinite(d?.x)), m = markPlace();
    if (pts.length) {
      const xs = pts.map(d => d.x), ys = pts.map(d => d.y), lo = Math.min(...xs), hi = Math.max(...xs), lo2 = Math.min(...ys), hi2 = Math.max(...ys);
      x = (lo + hi) / 2; y = (lo2 + hi2) / 2; width = Math.min(800, Math.max(30, (hi - lo) * 1.2 + 15, ((hi2 - lo2) * 1.2 + 15) * W / H));
      z = pts.reduce((s, d) => s + d.z, 0) / pts.length;
    } else if (m) { ({ x, y, z } = m); width = m.r ? Math.min(800, m.r * 2.6) : 0; }
    else throw new AiError('Say where: at [x, y]. There is no draft and the user marked no place.');
  }
  if (Math.abs(x) > 6000 || Math.abs(y) > 6000) throw new AiError('That place is outside the map (x and y go from -3000 to 3000).');
  await land.load([[x, y]], 0, job);
  const g = land.at(x, y, z);
  return { x, y, z: z !== null && (!g || Math.abs(g.z - z) > 6) ? z : g?.z ?? 0, width, roof: g?.roof || 0 };
}

export function cameraOf(from, s, width, a, room, land) {
  let cam;
  if (from === 'top') {
    const h = width * H / W, high = room ? (s.roof ? Math.min(s.roof - 0.15, 2.6) : 2.6) : 600;
    cam = new THREE.OrthographicCamera(-width / 2, width / 2, h / 2, -h / 2, 0.01, high + 400);
    cam.position.set(s.x, s.y, s.z + high);
    cam.up.set(0, 1, 0);
    cam.lookAt(s.x, s.y, s.z);
    cam.userData.cut = room;
  } else {
    cam = new THREE.PerspectiveCamera(from === 'player' || from === 'eye' ? 70 : FOV, W / H, 0.1, HORIZON * 1.5);
    cam.up.set(0, 0, 1);
    if (from === 'eye') { cam.position.set(...a.eye); cam.lookAt(...a.at); }        // (a camera of the project: play.js)
    else if (from === 'player') {
      const eyes = new THREE.Vector3(s.x, s.y, s.z + EYES);
      let to = null;
      if (a.to) to = new THREE.Vector3(a.to[0], a.to[1], a.to[2] ?? (land.at(a.to[0], a.to[1], s.z + 3)?.z ?? s.z) + 1);
      if (!to || Math.hypot(to.x - eyes.x, to.y - eyes.y) < 0.2) { const h = (a.heading || 0) * D2R; to = new THREE.Vector3(eyes.x - Math.sin(h) * 10, eyes.y + Math.cos(h) * 10, eyes.z - 0.6); }
      cam.position.copy(eyes); cam.lookAt(to);
      cam.userData.heading = (Math.atan2(-(to.x - eyes.x), to.y - eyes.y) / D2R + 360) % 360;
    } else {
      const [dx, dy] = SIDES[from], l = Math.hypot(dx, dy), d = width / 2 / Math.tan(FOV / 2 * D2R) / (W / H) * 1.05, flat = d * Math.cos(35 * D2R);
      cam.position.set(s.x + dx / l * flat, s.y + dy / l * flat, s.z + d * Math.sin(35 * D2R));
      if (room) { cam.near = Math.max(0.1, d - width / 2); cam.userData.cut = true; }
      cam.lookAt(s.x, s.y, s.z);
    }
  }
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

// The models of the game this camera sees, loaded and in place, in a group that is in the scene but hidden
async function scenery(cam, spot, width, hidden, job) {
  const st = app.streamer, models = app.models, boxes = await readBoxes(), group = new THREE.Group();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const ball = new THREE.Sphere(), q = new THREE.Quaternion(), top = cam.isOrthographicCamera, room = spot.z > ROOMS;
  const eye = top ? new THREE.Vector3(spot.x, spot.y, spot.z + (room ? 5 : width * 0.7)) : cam.position;
  const reach = room ? 120 : top ? width + 300 : HORIZON, want = new Map(), lods = [];
  st.eachNear(eye.x, eye.y, reach, (inst) => {
    if (hidden.has(inst.index) || st.hiddenIpls.has(inst.ipl) || st.gone?.has(inst.index)) return;
    if ((inst.z > ROOMS) !== room) return;
    const b = boxes.get(inst.id);
    const r = b ? Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 : 40;
    if (b) ball.center.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).applyQuaternion(iplQuaternion(inst, q)); else ball.center.set(0, 0, 0);
    ball.center.x += inst.x; ball.center.y += inst.y; ball.center.z += inst.z; ball.radius = r + 1;
    if (!frustum.intersectsSphere(ball)) return;
    const d = Math.max(0, ball.center.distanceTo(eye) - r);
    if (!inst.isLod && d > FAR) return;
    if (inst.isLod) { if (!room) lods.push([inst, d]); return; }
    if (!st.instanceVisibleByFilter(inst) && !hidden.has(inst.index) && !st.hidden.has(inst.index)) return;     // (the ones of another hour)
    if (d > Math.max(top ? width : 0, room ? 200 : Math.min(inst.def.drawDist || 100, LOD_FROM * 1.4))) return;
    want.set(inst.index, { inst, d, r });
  });
  for (const [inst, d] of lods) if (!(inst.children || []).some(ch => want.has(ch.index)) && d < reach && !(inst.children || []).every(ch => hidden.has(ch.index) && inst.children.length)) want.set(inst.index, { inst, d, r: 100 });
  let list = [...want.values()];
  const cut = list.length > MOST;
  if (cut) list = list.sort((a, b) => a.d / a.r - b.d / b.r).slice(0, MOST);
  // the models, the nearest first, a few at the same time
  const near = new Map();
  for (const e of list) near.set(e.inst.id, Math.min(near.get(e.inst.id) ?? Infinity, e.d));
  const ids = [...near].sort((a, b) => a[1] - b[1]).map(e => e[0]), of = new Map();
  for (const e of list) { if (!of.has(e.inst.id)) of.set(e.inst.id, []); of.get(e.inst.id).push(e.inst); }
  const place = (id) => {
    for (const inst of of.get(id)) {
      const o = models.instantiate(id);
      if (!o) return;
      o.position.set(inst.x, inst.y, inst.z);
      o.quaternion.copy(iplQuaternion(inst, q));
      group.add(o);
    }
  };
  group.visible = false; group.name = 'aiPicture'; group.userData.noPick = true;
  app.vp.scene.add(group);                        // (what is in the scene is not taken out of memory while the rest loads)
  let going = 0, i = 0, late = 0;
  const end = performance.now() + LOAD_MS;
  try {
    await until(() => {
      models.pumpUploads?.(6);
      const pass = performance.now() + 10;               // (the editor goes on meanwhile)
      while (going < 12 && i < ids.length && performance.now() < Math.min(end, pass)) {
        const id = ids[i++];
        if (models.ready.has(id)) { place(id); continue; }
        going++;
        models.getModel(id).catch(() => null).then(() => { going--; if (group.parent) place(id); });
      }
      return !going && (i >= ids.length || performance.now() >= end);
    }, job, LOAD_MS + 5000);
  } catch (err) { app.vp.scene.remove(group); throw err; }
  late = ids.length - i + going;
  while (models.uploads.length) { models.pumpUploads(20); await breathe(); }
  return { group, late, cut };
}

// What the draft puts on the map: its new items and the changed ones, as they would be
async function itemsOf(rows, job) {
  const drawn = rows.filter(isDrawn);
  if (!drawn.length) return null;
  job.check();
  const g = await ghostsOfRows(drawn);
  g.visible = false;
  return g;
}

// The solid parts around a place, as lines
function solids(land, spot, radius) {
  const g = new THREE.Group(), ground = sharedGround(app.gd, app.streamer), made = new Map(), q = new THREE.Quaternion();
  const white = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }), orange = new THREE.LineBasicMaterial({ color: 0xff8a1e });
  const add = (id, col, mat, matrix) => {
    if (!col || g.children.length > 500) return;
    if (!made.has(id)) made.set(id, linesOf(col));
    const l = new THREE.LineSegments(made.get(id), mat);
    l.matrixAutoUpdate = false; l.matrix.copy(matrix);
    g.add(l);
  };
  for (const { inst } of land.buildings(spot.x, spot.y, radius, spot.z > ROOMS ? spot.z : null)) {
    add(inst.id, ground.col(inst.def.model), white, new THREE.Matrix4().compose(new THREE.Vector3(inst.x, inst.y, inst.z), iplQuaternion(inst, q), new THREE.Vector3(1, 1, 1)));
  }
  for (const e of land.around(spot.x, spot.y, radius)) add('o' + e.o.model, solidOf(e.o.model), orange, matrixOf(e.o));
  g.visible = false;
  return g;
}

function linesOf(col) {
  const out = [], push = (a, b) => out.push(...a, ...b);
  if (col.faces) {
    const v = (i) => [col.verts[i * 3], col.verts[i * 3 + 1], col.verts[i * 3 + 2]], done = new Set();
    for (let i = 0; i < col.faces.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = col.faces[i + k], b = col.faces[i + (k + 1) % 3], key = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (!done.has(key)) { done.add(key); push(v(a), v(b)); }
    }
  }
  const bx = col.boxes || [];
  for (let i = 0; i < bx.length; i += 6) {
    const c = (k) => [bx[i + (k & 1 ? 3 : 0)], bx[i + (k & 2 ? 4 : 1)], bx[i + (k & 4 ? 5 : 2)]];
    for (let k = 0; k < 8; k++) for (const s of [1, 2, 4]) if (!(k & s)) push(c(k), c(k | s));
  }
  const sp = col.spheres || [];
  for (let i = 0; i < sp.length; i += 4) for (let n = 0; n < 16; n++) {
    const a = n / 8 * Math.PI, b = (n + 1) / 8 * Math.PI, r = sp[i + 3], [x, y, z] = [sp[i], sp[i + 1], sp[i + 2]];
    push([x + r * Math.cos(a), y + r * Math.sin(a), z], [x + r * Math.cos(b), y + r * Math.sin(b), z]);
    push([x + r * Math.cos(a), y, z + r * Math.sin(a)], [x + r * Math.cos(b), y, z + r * Math.sin(b)]);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
}

// Draws everything in one go: the screen of the user never shows what is changed here for a moment. sky: with this hour and weather, their sky and their fog, and
// only what the game draws; without it, a clear noon, for what is there to be well seen
async function draw(cam, group, extra, lines, rows, sky = null) {
  const vp = app.vp, scene = vp.scene, r = vp.renderer, ed = app.editor, off = [], env = vp._env ? [...vp._env] : null, bg = scene.background, exact = vp.exactSky;
  const hide = (o) => { if (o?.visible) { o.visible = false; off.push(o); } };
  const target = new THREE.WebGLRenderTarget(W, H, { samples: 4, depthBuffer: true, stencilBuffer: false }), px = new Uint8Array(W * H * 4), was = r.getRenderTarget();
  ed.showSelected(false);
  const marks = sky ? gameOnly(false) : null;
  // (the plants of the ground stay out beside the game: it makes them little by little, near who plays, and never in the Multiplayer)
  for (const c of scene.children) if (sky ? c.name === 'mundo' || c.name === 'vegetacao_procedural' : !c.isLight && !KEEP.has(c.name) && c !== group) hide(c);
  for (const row of rows) if (!looksSame(row)) hide(ed.nodes.get(row.uid));
  for (const o of [extra, lines]) if (o) { o.visible = true; scene.add(o); }
  group.visible = true;
  const at = new THREE.PerspectiveCamera();                               // (the light of the game changes with the height: the one of the ground, not of a camera far above)
  at.position.copy(cam.position);
  if (cam.isOrthographicCamera) at.position.z -= cam.far - 402;
  const skyBack = sky?.of ? lendSky(sky.of) : null, light = vp.gameLight, clear = light?.readable;
  try {
    const now = sky ? [sky.weather, sky.hour, sky.minute] : [1, 12, 0];
    vp.setEnvironment(...now);
    vp.water?.setEnvironment?.(...now);
    if (sky && light) { light.readable = false; light.key = ''; }          // (the night as dark as in the game, also for who has it readable in the editor)
    if (sky) vp.exactSky = true; else scene.background = new THREE.Color(0x9cc3e6);                 // (as far as the game draws the map)
    r.setRenderTarget(target);
    r.clear();
    vp.draw(cam, target, at, { fog: !!sky });
  } finally {
    r.setRenderTarget(was);
    group.visible = false;
    for (const o of [extra, lines]) if (o) scene.remove(o);
    for (const o of off) o.visible = true;
    ed.showSelected(true);
    marks?.restore();
    hideAgain();
    scene.background = bg;
    vp.exactSky = exact;
    skyBack?.();
    if (sky && light) { light.readable = clear; light.key = ''; }
    if (env) { vp.setEnvironment(...env); vp.water?.setEnvironment?.(...env); }
    vp.requestRender();
  }
  // (the graphics card finishes while the editor goes on. Out of sight, the page would wait a second to ask it again: it is read at once)
  try { if (document.hidden) r.readRenderTargetPixels(target, 0, 0, W, H, px); else await r.readRenderTargetPixelsAsync(target, 0, 0, W, H, px); } finally { target.dispose(); }
  const img = new ImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  const c = new OffscreenCanvas(W, H);
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

const v = new THREE.Vector3();
function onPicture(cam, x, y, z) {
  v.set(x, y, z).project(cam);
  return v.z > 1 || v.z < -1 ? null : [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H];
}

function label(c, text, x, y, color = '#fff') {
  c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = c.measureText(text).width + 8;
  c.fillStyle = 'rgba(0,0,0,.72)'; c.fillRect(x - w / 2, y - 10, w, 20);
  c.fillStyle = color; c.fillText(text, x, y + 0.5);
}

function gridOver(c, cam, s, width, land) {
  const step = [1, 2, 5, 10, 20, 50, 100].find(k => width / k <= 10) || 100, half = cam.isOrthographicCamera ? width / 2 : Math.min(width, 150) / 2, tall = cam.isOrthographicCamera ? half * H / W : half;
  c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,0,.75)';
  const high = (x, y) => (cam.isOrthographicCamera ? s.z : (land.at(x, y, s.z + 6)?.z ?? s.z) + 0.05);
  const line = (at, name) => {
    c.beginPath();
    let last = null, best = null;
    for (let i = 0; i <= 24; i++) { const p = at(i / 24); if (p && last) { c.moveTo(...last); c.lineTo(...p); } if (p && p[0] > 26 && p[0] < W - 26 && p[1] > 12 && p[1] < H - 12) best ||= p; last = p; }
    c.stroke();
    if (best) names.push([name, ...best]);
  };
  const names = [];
  for (let x = Math.ceil((s.x - half) / step) * step; x <= s.x + half; x += step) line(f => { const y = s.y - tall + 2 * tall * f; return onPicture(cam, x, y, high(x, y)); }, 'x ' + x);
  for (let y = Math.ceil((s.y - tall) / step) * step; y <= s.y + tall; y += step) line(f => { const x = s.x - half + 2 * half * f; return onPicture(cam, x, y, high(x, y)); }, 'y ' + y);
  for (const [name, x, y] of names) label(c, name, x, y, '#ffff66');
}

function numbersOver(c, cam, rows, s, width) {
  const out = [];
  rows.forEach((r, i) => {
    const d = r.after.data || r.before.data;
    if (!Number.isFinite(d?.x)) return;
    const p = onPicture(cam, d.x, d.y, d.z);
    if (!p || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H || out.length >= 120) return;
    label(c, String(i + 1), p[0], p[1], r.after.data ? (r.before.data ? '#8fd0ff' : '#ffb35c') : '#ff6b6b');
    out.push(`${i + 1}: ${r.uid} ${r.after.data ? (r.before.data ? 'changed' : 'new') : 'deleted'}${d.model !== undefined ? ' model ' + d.model : ''} at ${n1(d.x)}, ${n1(d.y)}, ${n1(d.z)}`);
  });
  return out;
}

// A circle around what is new or changed and hardly shows at this distance (a lamp in a picture of 200 m)
function ringsOver(c, cam, rows, boxes) {
  const side = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const drawn = [];                              // (one circle for the ones that would be over each other)
  let n = 0;
  c.strokeStyle = '#ff9a1f'; c.lineWidth = 2;
  for (const r of rows) {
    const d = r.after.data;
    if (!d || !Number.isFinite(d.x) || !isDrawn(r)) continue;
    const b = boxes.get(d.model), wide = b ? Math.max(b[3] - b[0], b[4] - b[1], cam.isOrthographicCamera ? 0 : (b[5] - b[2]) / 2) : 1, p = onPicture(cam, d.x, d.y, d.z);
    if (!p || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H) continue;
    const q = onPicture(cam, d.x + side.x * wide, d.y + side.y * wide, d.z + side.z * wide);
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) >= 14) continue;
    n++;
    if (drawn.some(k => Math.hypot(k[0] - p[0], k[1] - p[1]) < 11)) continue;
    c.beginPath(); c.arc(p[0], p[1], 7, 0, 2 * Math.PI); c.stroke();
    drawn.push(p);
  }
  return n;
}

function compass(c, width) {
  label(c, 'N ↑', W - 24, 16);
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find(k => k / width * W >= 60) || 200, w = step / width * W;
  c.fillStyle = 'rgba(0,0,0,.72)'; c.fillRect(8, H - 38, Math.max(w, 60) + 12, 32);
  c.fillStyle = '#fff'; c.fillRect(14, H - 14, w, 3);
  c.font = 'bold 13px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(step + ' m', 14, H - 25);
}

export async function jpeg(canvas) {
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { data: btoa(s), mimeType: 'image/jpeg' };
}

// Up to 20 models side by side, each with its number under it
export async function modelSheet(ids, job) {
  const th = app.thumbs, COLS = 5, S = 160, tops = [];
  for (const id of ids) { let done = false, top = null; app.models.getModel(id).then(m => { top = m; }, () => {}).finally(() => { done = true; }); await until(() => { app.models.pumpUploads?.(6); return done; }, job, 15000); tops.push(top); }
  await until(() => !th.busy, job, 10000);
  const blobs = [];
  th.busy = true;
  try { for (let i = 0; i < ids.length; i += 16) blobs.push(...await Promise.all(await th.renderBatch(ids.slice(i, i + 16), tops.slice(i, i + 16)))); } finally { th.busy = false; if (th.queue.length) th.pump(); }
  const c = new OffscreenCanvas(COLS * S, Math.ceil(ids.length / COLS) * (S + 22)), g = c.getContext('2d');
  g.fillStyle = '#d9dee4'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < ids.length; i++) {
    const x = (i % COLS) * S, y = Math.floor(i / COLS) * (S + 22);
    if (blobs[i]) { const b = await createImageBitmap(blobs[i]); g.drawImage(b, x, y, S, S); b.close(); }
    label(g, String(ids[i]), x + S / 2, y + S + 10);
  }
  return jpeg(c);
}
