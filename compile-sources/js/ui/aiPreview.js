// SPDX-License-Identifier: MPL-2.0
// The proposal of the AI on the map, as it will be: what is new or changed with the faint color of the preview of the brush, a line from where a thing was to
// where it would be, and nothing of what would go (with something new in its place, not even a sign of it; else a thin red box where it was). Nothing of it is in
// the project, and the mouse goes through it. It grows with the draft: only what changed is made again, and each thing may come to the map in its time
// (ui/aiLive.js), so the user sees the AI building.
import * as THREE from 'three';
import { app } from './common.js';
import { buildGhost } from './prefabs.js';
import { faintMaterial, ghostOf } from './brushPreview.js';
import { redOver } from '../editor/redMarks.js';
import { boxLines } from '../editor/mapArea.js';
import { iplQuaternion } from '../world/models.js';
import { modelBoxes } from '../world/modelSizes.js';
import { disposeNode } from '../editor/editor.js';
import { isSetting } from '../ai/draft.js';
import { makeArea } from '../editor/project.js';

const AWAY = 6;                                   // the layer of what the proposal takes from its place: the camera does not draw it
const FLAT = new Set(['removed', 'vegRemoved', 'textDraws']);  // the kinds without a place of their own to draw (a TextDraw is on the screen of the player)

// The items a proposal leaves on the map, as models: a group with one holder for each of these rows
export async function ghostsOfRows(rows) {
  const items = rows.map(r => ({ ...r.after.data, kind: r.kind })), g = await buildGhost(items), own = [];
  // (what is not an object is drawn as the editor draws it: a person with their animation, a painted vehicle, a text, an area)
  items.forEach((it, i) => {
    const node = it.kind !== 'objects' && nodeOf(it);
    if (!node) return;
    const h = g.children[i];
    h.position.set(0, 0, 0); h.rotation.set(0, 0, 0); h.clear(); h.add(node);
    own.push(node);
  });
  const free = g.userData.dispose;
  g.userData.dispose = () => { free(); own.forEach(disposeNode); };
  await Promise.all(g.children.map((h, i) => (items[i].materials?.length ? app.models.applyMaterials(h.children[0], items[i].materials) : null)));
  return g;
}
// Only what a builder keeps in the item changed (the plan of a construction is in one of its walls): on the map it is the same
const sames = new WeakMap(), lookOf = (o) => JSON.stringify({ ...o, group: o.group && [o.group.id, o.group.name, o.group.part] });
export function looksSame(r) {
  if (r.kind !== 'objects' || !r.before.data || !r.after.data) return false;
  if (!sames.has(r)) sames.set(r, lookOf(r.before.data) === lookOf(r.after.data));
  return sames.get(r);
}
export const isDrawn = (r) => !isSetting(r.uid) && !!r.after.data && !looksSame(r) && (Number.isFinite(r.after.data.x) || r.kind === 'gangZones' || r.kind === 'waters') && !FLAT.has(r.kind);
// The node of an item that is not an object. (races: their points are items of their own)
function nodeOf(it) {
  const ed = app.editor;
  if (it.kind === 'gangZones') return flatOf([[it.minx, it.miny], [it.maxx, it.miny], [it.maxx, it.maxy], [it.minx, it.maxy]], null, it.name, it.color >>> 8);
  if (it.kind === 'waters') return flatOf(it.type === 'piece' ? it.v.map(q => [q.x, q.y]) : it.pts || it.rects.flatMap(([x, y, w, h]) => [[x, y], [w, h]]), it.type === 'piece' ? it.v[0].z : it.z, it.name, 0x4D8CF5);
  return ed.previewNode(it, it.kind);
}
// A zone of the radar or a water, which have no place of their own: their outline, on the ground of their middle when they have no height
function flatOf(pts, z, name, color) {
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2, it = makeArea({ name, shape: 'polygon', x, y, z: z ?? app.editor.groundHeight(x, y) ?? 0, points: pts.map(q => [q[0] - x, q[1] - y]), color });
  return app.editor.previewNode(it, 'areas');
}

// Does something leave the map with this row? (a removal is an item of the project: with it, the building or the vegetation goes)
const TAKES = new Set(['removed', 'vegRemoved']);
export const goes = (r) => (TAKES.has(r.kind) ? !!r.after.data && !r.before.data : !r.after.data);
export const comes = (r) => (TAKES.has(r.kind) ? !r.after.data : !!r.after.data && !r.before.data);

// The buildings of the map a removal takes away
export const buildingsOf = (d) => app.streamer.instancesNear(d.x, d.y, d.z, Math.max(d.radius, 0.01), d.model);

// What is drawn for a row: { uid, row, sig, objs, box: the room it takes, chunk, lines: its part of the lines of the chunk, on: is it on the map?, was: what is
// there in its place until it comes }
const parts = new Map(), chunks = new Set();
let faint = null, want = null, giver = null, going = null, seenAt = 0, bound = false, visible = true;
let away = [], taken = [], out = [], left = null, veg = false, chosen = null;      // taken: the buildings of the map out of sight; out: the items of the project out of sight; left: the red boxes; veg: is there vegetation taken away?; chosen: what was selected when it came
const lineMat = new THREE.LineBasicMaterial({ color: 0xf0a630, transparent: true, depthTest: false });
const edgeMat = new THREE.LineBasicMaterial({ color: 0xf0a630 }), EDGES = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7];
const sigOf = (r) => `${r.kind}|${JSON.stringify(r.after.data)}|${JSON.stringify(r.before.data)}`;

// The outline of a model, to find it from far
function outline(o) {
  const pos = [], box = new THREE.Box3(), one = new THREE.Box3(), back = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  o.updateWorldMatrix(true, true);
  back.copy(o.matrixWorld).invert();
  o.traverse(c => { if (!c.isMesh || !c.geometry || !c.visible) return; if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); box.union(one.copy(c.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(back, c.matrixWorld))); });
  if (box.isEmpty()) return pos;
  for (const i of EDGES) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(o.matrixWorld); pos.push(v.x, v.y, v.z); }
  return pos;
}

// rows: the ones of the draft to show; null: nothing. give: takes the new ones, [{ uid, box, nodes, gone: does it leave the map? }] in the order they were made, and brings each one to the map with
// reveal() when its time comes; without it they come at once
export function showProposal(rows, give = null) {
  want = rows?.length ? rows : null; giver = give;
  if (!want) { clear(); return Promise.resolve(); }
  if (chosen === null) { chosen = selected(); app.editor.plainSelection = () => visible && chosen !== null && chosen === selected(); app.editor.refreshSelectionBoxes(); }
  return going ||= sync().finally(() => { going = null; });
}
async function sync() {
  for (let rows = null; want && want !== rows;) {
    rows = want;
    const now = new Set(rows.map(r => r.uid)), gone = [...parts.values()].filter(p => !now.has(p.uid));
    for (const p of gone) { drop(p.was); drop(p); parts.delete(p.uid); }
    if (gone.length) marks();
    const fresh = rows.map(r => [r, sigOf(r)]).filter(([r, sig]) => parts.get(r.uid)?.sig !== sig);
    if (!fresh.length) continue;
    const made = await make(fresh);
    if (!want) { for (const p of made) drop(p); return; }
    for (const p of made) { const was = parts.get(p.uid); if (was) { if (was.on) p.was = was; else { p.was = was.was; drop(was); } } parts.set(p.uid, p); }
    // (a wall that only keeps another plan: nobody sees a change in it)
    const quiet = giver ? made.filter(p => p.was?.on && p.row.kind === 'objects' && p.row.after.data && p.was.row.after.data && lookOf(p.row.after.data) === lookOf(p.was.row.after.data)) : [];
    for (const p of quiet) reveal(p.uid, false);
    if (giver) giver(made.filter(p => !quiet.includes(p)).map(p => ({ uid: p.uid, box: p.box, nodes: p.objs, gone: goes(p.row) }))); else for (const p of made) reveal(p.uid, false);
    if (!giver) marks();
  }
  app.vp.requestRender();
}

// The models of these rows, in place but not seen yet
async function make(fresh) {
  const drawn = fresh.filter(([r]) => isDrawn(r)), g = await ghostsOfRows(drawn.map(([r]) => r)), back = new Map(), boxes = await modelBoxes(app.gd);
  for (const [r] of fresh) if (r.kind === 'removed') back.set(r.uid, buildingsOf(r.after.data || r.before.data));
  await Promise.all([...new Set(fresh.flatMap(([r]) => (r.after.data ? [] : (back.get(r.uid) || []).map(i => i.id))))].map(id => app.models.getModel(id).catch(() => null)));
  const chunk = { group: new THREE.Group(), left: fresh.length, lines: [], dispose: g.userData.dispose };
  chunk.group.name = 'aiProposal'; chunk.group.userData.noPick = true;
  faint ||= faintMaterial();
  const holders = new Map(drawn.map(([r], i) => [r.uid, g.children[i]])), q = new THREE.Quaternion(), all = [[], []];
  const made = fresh.map(([row, sig]) => {
    const p = { uid: row.uid, row, sig, objs: [], box: new THREE.Box3(), chunk, lines: [], on: false, was: null }, a = row.before.data, b = row.after.data, h = holders.get(row.uid);
    if (h) p.objs.push(h);
    for (const i of back.get(row.uid) || []) {
      const m = boxes.get(i.id), at = new THREE.Matrix4().compose(new THREE.Vector3(i.x, i.y, i.z), iplQuaternion(i, q), new THREE.Vector3(1, 1, 1));
      if (m) p.box.union(new THREE.Box3(new THREE.Vector3(m[0], m[1], m[2]), new THREE.Vector3(m[3], m[4], m[5])).applyMatrix4(at));
      const o = !b && ghostOf(i.id);
      if (o) { o.position.set(i.x, i.y, i.z); o.quaternion.copy(iplQuaternion(i, q)); p.objs.push(o); }
    }
    const pos = [h && a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 0.05 ? [a.x, a.y, a.z, b.x, b.y, b.z] : [], []];
    for (const o of p.objs) { chunk.group.add(o); pos[1].push(...outline(o)); redOver(o, faint); o.traverse(m => { m.raycast = () => {}; m.userData.noPick = true; }); o.visible = false; }
    pos.forEach((l, k) => { p.lines.push([all[k].length, l]); all[k].push(...l); });
    for (let i = 0; i < pos[1].length; i += 3) p.box.expandByPoint(new THREE.Vector3(pos[1][i], pos[1][i + 1], pos[1][i + 2]));
    const d = b || a;
    if (p.box.isEmpty() && Number.isFinite(d?.x) && row.kind !== 'textDraws' && !looksSame(row)) p.box.setFromCenterAndSize(new THREE.Vector3(d.x, d.y, d.z), new THREE.Vector3(1, 1, 1));
    return p;
  });
  // (the lines of a chunk are one drawing; the ones of what is not on the map have no length)
  all.forEach((l, k) => {
    if (!l.length) { chunk.lines.push(null); return; }
    const o = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(l.length), 3)), [lineMat, edgeMat][k]);
    o.renderOrder = k ? 0 : 20; o.frustumCulled = false; o.raycast = () => {};
    chunk.lines.push(o); chunk.group.add(o);
  });
  chunk.group.visible = visible;
  app.vp.scene.add(chunk.group); chunks.add(chunk);
  if (!bound) { bound = true; app.vp.onFrame(follow); }
  return made;
}

function linesOf(p, on) {
  p.lines.forEach(([from, l], k) => { if (!l.length) return; const a = p.chunk.lines[k].geometry.attributes.position; if (on) a.array.set(l, from); else a.array.fill(0, from, from + l.length); a.needsUpdate = true; });
}

// Brings a new thing to the map. mark: what goes out of sight for it is worked out now; without it, gives whether that has to be done (refreshProposal)
export function reveal(uid, mark = true) {
  const p = parts.get(uid);
  if (!p || p.on) return false;
  p.on = true;
  drop(p.was); p.was = null;
  for (const o of p.objs) o.visible = true;
  linesOf(p, true);
  const hides = !!p.row.before.data || !p.row.after.data || FLAT.has(p.row.kind);
  if (mark && hides) marks();
  app.vp.requestRender();
  return hides;
}

function drop(p) {
  if (!p) return;
  for (const o of p.objs) p.chunk.group.remove(o);
  if (p.on) linesOf(p, false);
  p.on = false;
  if (--p.chunk.left) return;
  app.vp.scene.remove(p.chunk.group);
  for (const l of p.chunk.lines) l?.geometry.dispose();
  p.chunk.dispose?.();
  chunks.delete(p.chunk);
}

// What was selected before the proposal came has no red over it (Editor.plainSelection): the colors on the map are the ones it will have
const selected = () => { const ed = app.editor; return [ed.selection.join(), ed.worldSelection.map(i => i.index).join(), ed.vegSelection.map(v => v.selId).join()].join('|'); };

// The map as it will be: what changes place or goes is out of sight
function marks() {
  unmark();
  if (!visible) return;
  const ed = app.editor, st = app.streamer, boxes = [], fresh = new Map(), mid = new THREE.Vector3(), plants = new Map();
  // (the room the new things of each run take: what went out of there gave its place to them; and a construction or a set that was made again is still there)
  const again = new Set([...parts.values()].filter(p => comes(p.row)).map(p => p.row.after.data.group?.id).filter(Boolean));
  for (const p of parts.values()) if (comes(p.row) && !p.box.isEmpty()) { const b = fresh.get(p.row.title); if (b) b.union(p.box); else fresh.set(p.row.title, p.box.clone().expandByScalar(0.5)); }
  for (const p of parts.values()) {
    const r = p.on ? p.row : p.was?.row;
    if (r?.kind === 'vegRemoved') plants.set(r.uid, r.after.data);
    if (!r || looksSame(r)) continue;
    if (r.kind === 'removed') { if (!r.before.data) for (const i of buildingsOf(r.after.data)) if (!st.hidden.has(i.index)) { taken.push(i); if (!i.isLod) boxes.push(i); } continue; }
    const node = r.before.data && ed.nodes.get(r.uid);
    if (!node) continue;
    hide(node); out.push(node);
    if (!r.after.data && r.kind === 'objects' && !again.has(r.before.data.group?.id) && !fresh.get(r.title)?.containsPoint(mid.set(r.before.data.x, r.before.data.y, r.before.data.z))) { node.updateWorldMatrix(true, false); boxes.push({ id: r.before.data.model, node }); }
  }
  for (const i of taken) hide(st.shown.get(i.index));
  if (boxes.length) { left = boxLines(ed, boxes); ed.vp.scene.add(left); }
  const without = plants.size > 0 && ed.vegetation && ed.vegRemovable();
  if (without || veg) ed.vegetation.setCleared(!ed.vegRemovable() ? [] : [...ed.shownProjects().flatMap(p => p.vegRemoved || []).filter(v => !plants.has(v.uid)), ...[...plants.values()].filter(Boolean)]);
  veg = without;
}
// (the red of the selection over it goes with it: editor/redMarks.js)
function hide(node) { node?.traverse(o => { if (o.layers.mask === 1 << AWAY) return; away.push([o, o.layers.mask]); o.layers.set(AWAY); }); }
function show() {
  for (const [o, mask] of away) { o.layers.mask = mask; for (const c of o.children) if (c.userData.selOverlay) c.layers.mask = mask; }
  away = [];
}
function unmark() {
  show();
  taken = []; out = [];
  if (left) { left.parent?.remove(left); left.geometry.dispose(); left = null; }
}

// The buildings of the map that came to the screen meanwhile, and the items whose model was still being read, go out of sight too
function follow() {
  if (!(taken.length || out.length) || !visible || performance.now() - seenAt < 100) return;
  seenAt = performance.now();
  const here = (n) => { let yes = false; n?.traverse(o => { if (o.isMesh && o.layers.mask !== 1 << AWAY) yes = true; }); return yes; };
  if (out.some(here) || taken.some(i => here(app.streamer.shown.get(i.index)))) { marks(); app.vp.requestRender(); }
}
export const refreshProposal = () => { if (parts.size) { marks(); app.vp.requestRender(); } };

function clear() {
  unmark();
  if (veg) { veg = false; app.editor.updateHiddenWorld(); }
  if (chosen !== null) { chosen = null; app.editor.refreshSelectionBoxes(); }
  if (!parts.size) return;
  for (const p of parts.values()) { drop(p.was); drop(p); }
  parts.clear();
  app.vp.requestRender();
}

// Everything on the map, for the camera, [{ box, nodes }]: what is new or changed (or what goes, when there is nothing else)
// here: only what is on the map already
export function proposalThings(here = false) {
  const all = [...parts.values()].filter(p => !p.box.isEmpty() && (p.on || !here)), came = all.filter(p => !goes(p.row));
  return (came.length ? came : all).map(p => ({ box: p.box, nodes: p.objs }));
}

// What of it is over the things of the map. In a photo and in the test (Editor.showSelected) it is not there, and the items are in their places
export function proposalMarks(on) {
  if (visible !== on) { visible = on; if (on) marks(); else { show(); if (veg) { veg = false; app.editor.updateHiddenWorld(); } } }
  return [...[...chunks].map(c => c.group), left].filter(Boolean);
}
