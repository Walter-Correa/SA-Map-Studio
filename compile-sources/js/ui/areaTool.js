// SPDX-License-Identifier: MPL-2.0
// The Areas tool (Create > Game > Areas): a bar over the map with the six shapes of the Streamer to draw, the area around the selection or
// from a GangZone, an entrance or a race, the ready templates and, in Multiplayer, the world bounds. With an area or bounds selected, its
// corners, points, radius and height are handles to pull. The areas themselves are items of the project (editor/areas.js, areaView.js). The
// Sequences tab (both modes) has its panel in ui/seqPanel.js and its marks on the map in ui/seqView.js.
import * as THREE from 'three';
import { app, $, esc, store, toast, plural } from './common.js';
import { t, translateText } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { numStep, bindNumSteps } from './numStep.js';
import { renderInspector } from './inspector.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeBrush } from './brush.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { makeArea, makeBound } from '../editor/project.js';
import { round, boxy, heightless, turn, localCorners, areaMiddle, areaAroundBoxes, areaFromGangZone, areaFromDoor, areaFromRace,
  polygonFrom, nextAreaName, nextAreaColor, templatesFor, templateTriggers } from '../editor/areas.js';
import { createAreaNode, createBoundNode, setAreasDimmed } from '../editor/areaView.js';
import { SHAPE_NAMES } from './areaPanel.js';
import { gameZoneBarHtml, bindGameZoneBar, setGameZoneBarRefresher, openGameZones, closeGameZones, gzDown, gzMove, gzUp, gzKey } from './gameZoneTool.js';
import { closeSeqPanel, seqKey } from './seqPanel.js';
import { showSeqMarks } from './seqView.js';
import { openScope, closeScope, scopeChanged, DRAFT } from '../editor/undoScope.js';

let on = false, bar = null, tab = 'areas', tool = null, own = null, prevHook = null;
let drag = null, poly = null, draft = null, handles = null, links = null, hover = -1, grab = null;
const opts = { grid: true, step: 1, surface: true, z: 10, template: '' };
const SHAPES = ['circle', 'cylinder', 'sphere', 'rectangle', 'cuboid', 'polygon'];
const ICONS = { circle: 'i-area-circle', cylinder: 'i-area-cylinder', sphere: 'i-area-sphere', rectangle: 'i-area-rect', cuboid: 'i-area-cuboid', polygon: 'i-area-polygon' };
const isMp = () => app.project?.mode !== 'sp';
const r2 = (v) => Math.round(v * 100) / 100;
const HIT_PX = 10;

export const areaToolOpen = () => on;
// Multiplayer: areas and world bounds; Singleplayer: areas and the zones of the game (ui/gameZoneTool.js); both: the sequences (ui/seqPanel.js)
export const areaTab = () => (tab === 'seq' ? 'seq' : isMp() ? (tab === 'bounds' ? 'bounds' : 'areas') : (tab === 'game' ? 'game' : 'areas'));
// What the tab shows on the map: the zones of the game, the marks of the sequence
function tabOpened() {
  if (areaTab() === 'game') openGameZones(); else closeGameZones();
  if (areaTab() !== 'seq') closeSeqPanel();
  showSeqMarks(on && areaTab() === 'seq');
}

// ------------------------------------------------------------------------------------------------ points on the map
function onPlane(e, z) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const p = new THREE.Vector3();
  return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), p) ? p : null;
}
const snapXY = (v) => (opts.grid && opts.step > 0 ? Math.round(v / opts.step) * opts.step : r2(v));
// The first point of a shape: on what was clicked (the ground, a roof, the water) or on the level typed
function firstPoint(e) {
  if (opts.surface) {
    const s = app.editor.surfacePoint(e, draft, true);                  // (not on the name of another area nor on a marker)
    if (s?.point) return { x: snapXY(s.point.x), y: snapXY(s.point.y), z: r2(s.point.z) };
  }
  const p = onPlane(e, opts.z);
  return p && { x: snapXY(p.x), y: snapXY(p.y), z: opts.z };
}
function nextPoint(e, z) { const p = onPlane(e, z); return p && { x: snapXY(p.x), y: snapXY(p.y), z }; }

// ------------------------------------------------------------------------------------------------ the shape being drawn
function dropNode(n) {
  if (!n) return;
  n.parent?.remove(n);
  n.userData.dispose?.();
  n.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
}
function showDraft(data) {
  dropNode(draft); draft = null;
  if (!data) return;
  draft = areaTab() === 'bounds' ? createBoundNode(makeBound(data), { inBounds: t('Limites do mundo') }) : createAreaNode(makeArea(data));
  draft.position.set(data.x, data.y, data.z);
  if (data.rz) draft.rotation.z = data.rz * Math.PI / 180;
  draft.traverse(o => { o.userData.noPick = true; o.raycast = () => {}; });
  app.vp.scene.add(draft);
  app.vp.requestRender?.();
}
// What the drag from `a` to `b` makes of the shape chosen
function shapeOf(a, b, clicked) {
  const list = app.project.areas, low = opts.surface ? r2(a.z - 1) : a.z;     // (from a surface it starts 1 m under it: a slope does not leave it)
  const base = { name: nextAreaName(list, t('Área')), color: nextAreaColor(list), shape: tool, z: a.z };
  if (tool === 'bounds') {
    const sx = clicked ? 400 : Math.abs(b.x - a.x), sy = clicked ? 400 : Math.abs(b.y - a.y);
    return { name: nextAreaName(app.project.bounds, t('Limite')), x: clicked ? a.x : (a.x + b.x) / 2, y: clicked ? a.y : (a.y + b.y) / 2, z: a.z, sx: Math.max(1, sx), sy: Math.max(1, sy) };
  }
  if (tool === 'circle' || tool === 'cylinder' || tool === 'sphere') {
    const r = clicked ? 10 : Math.max(0.5, r2(Math.hypot(b.x - a.x, b.y - a.y)));
    return { ...base, x: a.x, y: a.y, r, z: tool === 'cylinder' ? low : a.z, h: 10 };
  }
  if (clicked) return { ...base, x: a.x, y: a.y, z: tool === 'cuboid' ? low : a.z, sx: 20, sy: 20, h: 10 };
  return { ...base, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: tool === 'cuboid' ? low : a.z, sx: Math.max(0.5, Math.abs(b.x - a.x)), sy: Math.max(0.5, Math.abs(b.y - a.y)), h: 10 };
}

// A new area (or bounds) goes into the project in one step, selected; the template chosen in the bar comes with it
function create(data) {
  const p = app.project, ed = app.editor;
  if (!data) return;
  let uids;
  if (areaTab() === 'bounds') uids = p.addItems(t('Criar limites do mundo'), 'bounds', [makeBound(data)]);
  else {
    const tpl = templatesFor(isMp() ? 'mp' : 'sp').find(x => x.id === opts.template);
    if (tpl) {
      data.triggers = templateTriggers(tpl, isMp() ? 'mp' : 'sp').map(tr => ({ ...tr, actions: tr.actions.map(ac => ({ ...ac, text: ac.text ? t(ac.text) : ac.text })) }));
      data.color = tpl.color;
      const name = t(tpl.name);
      data.name = p.areas.some(a => a.name === name) ? nextAreaName(p.areas, name) : name;      // (the first one has no number)
    }
    uids = p.addItems(t('Criar área'), 'areas', [makeArea(data)]);
  }
  setTool(null);
  if (uids?.length) ed.select(uids);
}

// ------------------------------------------------------------------------------------------------ the handles of the selected area
const chosen = () => {
  const ed = app.editor;
  if (ed.selection.length !== 1) return null;
  const uid = ed.selection[0], kind = app.project.kindOf(uid);
  return kind === 'areas' || kind === 'bounds' ? { kind, item: app.project.find(uid) } : null;
};
// The handles of an area: [kind, index, x, y, z]
function handlesOf(c) {
  if (!c) return [];
  const o = c.item, out = [];
  if (c.kind === 'bounds') {
    const x0 = o.x - o.sx / 2, x1 = o.x + o.sx / 2, y0 = o.y - o.sy / 2, y1 = o.y + o.sy / 2;
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([x, y], i) => out.push(['bcorner', i, x, y, o.z]));
    [[o.x, y0], [x1, o.y], [o.x, y1], [x0, o.y]].forEach(([x, y], i) => out.push(['bedge', i, x, y, o.z]));
    return out;
  }
  const z = o.z;
  if (round(o)) out.push(['radius', 0, o.x + o.r, o.y, z]);
  else {
    const pts = localCorners(o).map(([x, y]) => { const [tx, ty] = turn(x, y, o.rz); return [o.x + tx, o.y + ty]; });
    pts.forEach(([x, y], i) => out.push([boxy(o) ? 'corner' : 'pt', i, x, y, z]));
    if (o.shape === 'polygon') pts.forEach(([x, y], i) => { const [nx, ny] = pts[(i + 1) % pts.length]; out.push(['mid', i, (x + nx) / 2, (y + ny) / 2, z]); });
  }
  if (!heightless(o) && o.shape !== 'sphere') out.push(['top', 0, o.x, o.y, z + o.h]);
  return out;
}
function drawHandles() {
  if (!handles) {
    handles = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true }));
    handles.renderOrder = 1000;
    handles.userData.noPick = true; handles.raycast = () => {};
    app.vp.scene.add(handles);
  }
  const list = on ? handlesOf(chosen()) : [];
  handles.userData.list = list;
  const pos = new Float32Array(list.length * 3), col = new Float32Array(list.length * 3);
  list.forEach((h, i) => {
    pos.set([h[2], h[3], h[4]], i * 3);
    const c = i === hover ? [1, 0.85, 0.2] : h[0] === 'mid' || h[0] === 'bedge' ? [0.55, 0.8, 1] : [1, 1, 1];
    col.set(c, i * 3);
  });
  handles.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  handles.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  handles.geometry.computeBoundingSphere();
  handles.visible = list.length > 0;
  app.vp.requestRender?.();
}
function handleUnder(e) {
  const list = handles?.visible ? handles.userData.list : null;
  if (!list?.length) return -1;
  const rect = app.vp.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3();
  let best = -1, bestD = HIT_PX;
  list.forEach((h, i) => {
    v.set(h[2], h[3], h[4]).project(app.vp.camera);
    if (v.z > 1) return;
    const d = Math.hypot((v.x + 1) / 2 * rect.width + rect.left - e.clientX, (1 - v.y) / 2 * rect.height + rect.top - e.clientY);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
// The height handle goes up and down the line of the anchor: the point of the ray nearest to it
function heightAt(e, x, y) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const dir = rc.ray.direction.clone().setZ(0);
  if (dir.lengthSq() < 1e-6) return null;
  const p = new THREE.Vector3();
  return rc.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(dir.normalize(), new THREE.Vector3(x, y, 0)), p) ? p.z : null;
}
// A handle pulled: the item changes in place while the mouse moves; on letting go it goes back and the change is one step of the history
function pullHandle(e) {
  const { kind, i, item: o } = grab, h = grab.h;
  if (h[0] === 'top') { const z = heightAt(e, o.x, o.y); if (z !== null) o.h = Math.max(0.1, r2(z - o.z)); }
  else {
    const p = nextPoint(e, h[4]);
    if (!p) return;
    if (kind === 'bounds') {
      let x0 = grab.start.x - grab.start.sx / 2, x1 = grab.start.x + grab.start.sx / 2, y0 = grab.start.y - grab.start.sy / 2, y1 = grab.start.y + grab.start.sy / 2;
      const moveX = h[0] === 'bcorner' || i === 1 || i === 3, moveY = h[0] === 'bcorner' || i === 0 || i === 2;
      const left = h[0] === 'bcorner' ? (i === 0 || i === 3) : i === 3, bottom = h[0] === 'bcorner' ? (i === 0 || i === 1) : i === 0;
      if (moveX) { if (left) x0 = p.x; else x1 = p.x; }
      if (moveY) { if (bottom) y0 = p.y; else y1 = p.y; }
      [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]; [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)];
      Object.assign(o, { x: r2((x0 + x1) / 2), y: r2((y0 + y1) / 2), sx: Math.max(1, r2(x1 - x0)), sy: Math.max(1, r2(y1 - y0)) });
    } else if (h[0] === 'radius') o.r = Math.max(0.5, r2(Math.hypot(p.x - o.x, p.y - o.y)));
    else {
      const [lx, ly] = turn(p.x - grab.start.x, p.y - grab.start.y, -o.rz);
      if (h[0] === 'pt') o.points[i] = [r2(lx), r2(ly)];
      else if (h[0] === 'corner') {
        const opp = localCorners(grab.start)[(i + 2) % 4], cx = (lx + opp[0]) / 2, cy = (ly + opp[1]) / 2, [tx, ty] = turn(cx, cy, o.rz);
        Object.assign(o, { sx: Math.max(0.5, r2(Math.abs(lx - opp[0]))), sy: Math.max(0.5, r2(Math.abs(ly - opp[1]))), x: r2(grab.start.x + tx), y: r2(grab.start.y + ty) });
      }
    }
  }
  app.editor.syncOne(app.project, kind, o);
  drawHandles();
  drawLinks();
}
function endGrab() {
  const g = grab;
  grab = null;
  if (!g?.moved) return;
  const end = JSON.parse(JSON.stringify(g.item));
  Object.assign(g.item, JSON.parse(JSON.stringify(g.start)));
  if (end.attach) app.editor.attachFromItem(end);                  // (a corner pulled moves its middle too)
  app.project.updateItems(g.kind === 'bounds' ? t('Alterar limites') : t('Alterar área'), [g.item.uid], (o) => Object.assign(o, g.kind === 'bounds' ? makeBound(end) : makeArea(end)));
  renderInspector();
}

// ------------------------------------------------------------------------------------------------ the lines to what an area uses
function targetsOf(a) {
  const p = app.project, out = [];
  const at = (o) => o && Number.isFinite(o.x) && out.push([o.x, o.y, o.z]);
  for (const k of ['objects', 'pickups', 'checkpoints', 'mapIcons', 'labels', 'actors']) for (const o of p[k] || []) if (o.areas?.includes(a.uid)) at(o);
  for (const tr of a.triggers) for (const ac of tr.actions) {
    if (ac.type === 'teleport') at(ac);
    if ((ac.type === 'gate' || ac.type === 'route') && ac.target) at(p.find(ac.target));
    if (ac.type === 'items') for (const u of ac.items) at(p.find(u));
    if (ac.type === 'boundsSet' && ac.bound) at(p.find(ac.bound));
    if (ac.type === 'camera') {
      const c = ac.cam && (p.cameras?.shots || []).find(s => s.id === ac.cam);
      if (c?.pos) out.push([c.pos.x ?? c.pos[0], c.pos.y ?? c.pos[1], c.pos.z ?? c.pos[2]]); else if (!ac.cam && Number.isFinite(ac.x)) at(ac);
    }
  }
  if (a.attach) at(p.find(a.attach.to));
  return out;
}
function drawLinks() {
  if (links) { dropNode(links); links = null; }
  const c = chosen();
  if (!c || c.kind !== 'areas') return;
  const a = c.item, m = areaMiddle(a), list = targetsOf(a);
  if (!list.length) return;
  const pos = [];
  for (const [x, y, z] of list) pos.push(m.x, m.y, m.z + 1, x, y, z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  links = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: a.color, depthTest: false, transparent: true, opacity: 0.85 }));
  links.renderOrder = 999;
  links.userData.noPick = true; links.raycast = () => {};
  app.vp.scene.add(links);
  app.vp.requestRender?.();
}

// ------------------------------------------------------------------------------------------------ the mouse
function down(e) {
  if (areaTab() === 'game') { if (gzDown(e)) e.stopPropagation(); return; }
  if (areaTab() === 'seq') return;
  if (e.button !== 0 && e.button !== 2) return;
  const ed = app.editor;
  if (tool && ed.clickHook !== own) { setTool(null); return; }
  if (!tool) {
    const h = handleUnder(e);
    if (h < 0) return;
    e.stopPropagation();
    const c = chosen(), hd = handles.userData.list[h];
    if (e.button === 2) {
      if (hd[0] === 'pt' && c.item.points.length > 3) app.project.updateItems(t('Apagar ponto'), [c.item.uid], (o) => { o.points.splice(hd[1], 1); });
      else if (hd[0] === 'pt') toast(t('O polígono precisa de pelo menos 3 pontos.'), 'warn');
      drawHandles(); renderInspector();
      return;
    }
    grab = { kind: c.kind, item: c.item, h: hd, i: hd[1], start: JSON.parse(JSON.stringify(c.item)), x0: e.clientX, y0: e.clientY };
    if (hd[0] === 'mid') { c.item.points.splice(hd[1] + 1, 0, [0, 0]); grab.h = ['pt', hd[1] + 1, hd[2], hd[3], hd[4]]; grab.i = hd[1] + 1; grab.moved = true; }
    return;
  }
  if (e.button !== 0) return;
  e.stopPropagation();
  document.activeElement?.blur?.();
  if (tool === 'polygon') { polyClick(e); return; }
  const a = firstPoint(e);
  if (a) drag = { from: a, x0: e.clientX, y0: e.clientY };
}
function polyClick(e) {
  if (!poly) { const a = firstPoint(e); if (a) poly = { z: a.z, pts: [[a.x, a.y]] }; showPoly(); return; }
  const p = nextPoint(e, poly.z);
  if (!p) return;
  const [fx, fy] = poly.pts[0], first = new THREE.Vector3(fx, fy, poly.z).project(app.vp.camera), rect = app.vp.renderer.domElement.getBoundingClientRect();
  const nearFirst = Math.hypot((first.x + 1) / 2 * rect.width + rect.left - e.clientX, (1 - first.y) / 2 * rect.height + rect.top - e.clientY) < HIT_PX;
  if ((nearFirst || e.detail >= 2) && poly.pts.length >= 3) { finishPoly(); return; }
  const last = poly.pts[poly.pts.length - 1];
  if (last[0] !== p.x || last[1] !== p.y) poly.pts.push([p.x, p.y]);
  showPoly();
}
function showPoly(extra = null) {
  if (!poly) return;
  if (!extra) scopeChanged();
  const pts = extra ? [...poly.pts, extra] : poly.pts;
  hint(`${translateText(plural(poly.pts.length, 'ponto', 'pontos'))} · ${t('Clique no primeiro ponto, dê dois cliques ou aperte Enter para fechar; Backspace tira o último; Esc cancela.')}`);
  if (pts.length < 2) { showDraft(null); return; }
  const list = app.project.areas;
  showDraft(polygonFrom(pts.length >= 3 ? pts : [...pts, [pts[1][0] + 0.01, pts[1][1] + 0.01]], poly.z, { name: nextAreaName(list, t('Área')), color: nextAreaColor(list) }));
}
function dropPolyCorner() { poly.pts.pop(); if (!poly.pts.length) { poly = null; showDraft(null); hint(); scopeChanged(); } else showPoly(); }
function finishPoly() {
  if (!poly || poly.pts.length < 3) { toast(t('O polígono precisa de pelo menos 3 pontos.'), 'warn'); return; }
  const list = app.project.areas, data = polygonFrom(poly.pts, poly.z, { name: nextAreaName(list, t('Área')), color: nextAreaColor(list) });
  poly = null; showDraft(null);
  create(data);
}
function move(e) {
  if (areaTab() === 'game') { gzMove(e); return; }
  if (areaTab() === 'seq') return;
  if (grab) {
    if (!grab.moved && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < 3) return;
    grab.moved = true;
    pullHandle(e);
    return;
  }
  if (tool && app.editor.clickHook !== own) { setTool(null); return; }
  if (poly && !e.buttons) { const p = nextPoint(e, poly.z); if (p) showPoly([p.x, p.y]); return; }
  if (drag) {
    if (!drag.active && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
    drag.active = true;
    const b = nextPoint(e, drag.from.z);
    if (!b) return;
    const d = shapeOf(drag.from, b, false);
    showDraft(d);
    hint(round(d) ? t('Raio {0} m', d.r) : t('{0} x {1} m', d.sx, d.sy));
    return;
  }
  if (e.buttons || e.target !== app.vp.renderer.domElement) return;
  const h = tool ? -1 : handleUnder(e);
  if (h !== hover) { hover = h; drawHandles(); }
  if (tool || h >= 0) app.vp.renderer.domElement.style.cursor = h >= 0 ? 'move' : 'crosshair';
}
function up(e) {
  if (areaTab() === 'game') { if (gzUp(e)) e.stopPropagation(); return; }
  if (areaTab() === 'seq') return;
  if (grab) { e.stopPropagation(); endGrab(); return; }
  if (!drag) return;
  const d = drag;
  drag = null;
  e.stopPropagation();
  const b = d.active ? nextPoint(e, d.from.z) : null;
  showDraft(null);
  create(shapeOf(d.from, b || d.from, !d.active || !b));
}
function keys(e) {
  if (!on || e.target.closest?.('input, textarea, select')) return;
  if (areaTab() === 'game') { if (gzKey(e)) { e.preventDefault(); e.stopPropagation(); } return; }
  if (areaTab() === 'seq') { if (seqKey(e)) { e.preventDefault(); e.stopPropagation(); } return; }
  if (e.key === 'Escape' && (tool || grab)) {
    e.stopPropagation(); e.preventDefault();
    if (grab) { Object.assign(grab.item, grab.start); app.editor.syncOne(app.project, grab.kind, grab.item); grab = null; drawHandles(); return; }
    setTool(null);
  } else if (poly && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishPoly(); }
  else if (poly && e.key === 'Backspace') {
    e.preventDefault(); e.stopPropagation();
    dropPolyCorner();
  }
}

// ------------------------------------------------------------------------------------------------ the bar
const HINTS = {
  none: () => (areaTab() === 'bounds' ? t('Desenhar: arraste um retângulo no mapa. Com um limite selecionado, arraste os cantos e as bordas.')
    : t('Escolha uma forma e desenhe no mapa. Com uma área selecionada, arraste os pontos brancos para mudar a forma.')),
  circle: () => t('Arraste do centro para fora (um clique faz um círculo de 10 m).'),
  cylinder: () => t('Arraste do centro para fora (um clique faz um cilindro de 10 m).'),
  sphere: () => t('Arraste do centro para fora (um clique faz uma esfera de 10 m).'),
  rectangle: () => t('Arraste de um canto ao outro (um clique faz um retângulo de 20 m).'),
  cuboid: () => t('Arraste de um canto ao outro (um clique faz um cuboide de 20 m).'),
  polygon: () => t('Clique em cada ponto do polígono, na ordem.'),
  bounds: () => t('Arraste de um canto ao outro dos limites (um clique faz 400 x 400 m).'),
};
function hint(text = null) { const el = $('#areaHint', bar); if (el) el.textContent = text || (HINTS[tool || 'none'] || HINTS.none)(); }

function fromOptions() {
  const p = app.project, o = [['', t('A partir de...')]];
  if (isMp()) for (const g of p.gangZones || []) o.push([`gz:${g.uid}`, `${t('GangZone')}: ${g.name || g.uid}`]);
  for (const d of p.doors || []) o.push([`door:${d.uid}`, `${t('Entrada')}: ${d.name}`]);
  for (const r of p.races || []) o.push([`race:${r.uid}`, `${t('Corrida')}: ${r.name}`]);
  return o.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
}
function fillBar() {
  if (!bar) return;
  const mp = isMp(), tpls = templatesFor(mp ? 'mp' : 'sp');
  const tabBtn = (id, name, icon = '') => `<button type="button" class="btn small ${areaTab() === id ? 'active' : ''}" data-area-tab="${id}" role="tab" aria-selected="${areaTab() === id}">${icon ? `<svg><use href="#${icon}"/></svg>` : ''}${esc(t(name))}</button>`;
  const tabs = `<span class="area-tabs" role="tablist">${tabBtn('areas', 'Áreas')}${mp ? tabBtn('bounds', 'Limites do mundo', 'i-bounds') : tabBtn('game', 'Zonas do jogo', 'i-map')}${tabBtn('seq', 'Sequências', 'i-flag')}</span>`;
  if (areaTab() === 'seq') {
    bar.innerHTML = `<div class="water-bar-row"><b>${esc(t('Áreas'))}</b>${tabs}
      <button type="button" class="btn small primary" data-area-act="done"><svg><use href="#i-check"/></svg>${esc(t('Concluir'))}</button></div>
      <div class="water-hint" id="areaHint" aria-live="polite">${esc(t('Uma sequência é feita de passos em ordem. Escolha uma no painel da direita, ou crie uma.'))}</div>`;
    return;
  }
  if (areaTab() === 'game') {
    bar.innerHTML = `<div class="water-bar-row"><b>${esc(t('Áreas'))}</b>${tabs}
      <button type="button" class="btn small primary" data-area-act="done"><svg><use href="#i-check"/></svg>${esc(t('Concluir'))}</button></div>${gameZoneBarHtml()}`;
    bindGameZoneBar(bar);
    return;
  }
  const shapeBtn = (s) => `<button type="button" class="btn small" data-area-tool="${s}" title="${esc(t(SHAPE_NAMES[s]))}"><svg><use href="#${ICONS[s]}"/></svg>${esc(t(SHAPE_NAMES[s]))}</button>`;
  bar.innerHTML = `<div class="water-bar-row"><b>${esc(t('Áreas'))}</b>
      ${tabs}
      ${areaTab() === 'bounds' ? `<button type="button" class="btn small" data-area-tool="bounds"><svg><use href="#i-bounds"/></svg>${esc(t('Desenhar'))}</button>`
        : `${SHAPES.map(shapeBtn).join('')}
      <button type="button" class="btn small" data-area-act="around" title="${esc(t('Uma área em volta dos itens selecionados'))}"><svg><use href="#i-expand"/></svg>${esc(t('Envolver a seleção'))}</button>`}
      <button type="button" class="btn small primary" data-area-act="done"><svg><use href="#i-check"/></svg>${esc(t('Concluir'))}</button></div>
    ${areaTab() === 'bounds' ? '' : `<div class="water-bar-row">
      <label class="field inline">${esc(t('Criar'))}<select id="areaFrom">${fromOptions()}</select></label>
      <label class="field inline">${esc(t('Modelo pronto'))}<select id="areaTpl"><option value="">—</option>${tpls.map(x => `<option value="${x.id}" ${x.id === opts.template ? 'selected' : ''}>${esc(t(x.name))}</option>`).join('')}</select></label>
    </div>`}
    <div class="water-bar-row">
      <label class="check"><input type="checkbox" data-area-opt="grid" ${opts.grid ? 'checked' : ''}> ${esc(t('Ímã de grade'))}</label>
      <label class="water-num" ${opts.grid ? '' : 'hidden'}><span>${esc(t('Passo (m)'))}</span>${numStep(`<input type="number" data-area-opt="step" step="0.5" min="0.5" max="100" value="${opts.step}">`)}</label>
      <label class="check" title="${esc(t('A altura vem do chão, telhado ou água onde começar o desenho'))}"><input type="checkbox" data-area-opt="surface" ${opts.surface ? 'checked' : ''}> ${esc(t('Na superfície clicada'))}</label>
      <label class="water-num" ${opts.surface ? 'hidden' : ''}><span>${esc(t('Nível (Z)'))}</span>${numStep(`<input type="number" data-area-opt="z" step="0.5" min="-500" max="2000" value="${opts.z}">`)}</label>
    </div>
    <div class="water-hint" id="areaHint" aria-live="polite"></div>`;
  bindNumSteps(bar);
  for (const b of bar.querySelectorAll('[data-area-tool]')) b.setAttribute('aria-pressed', String(b.dataset.areaTool === tool));
  hint();
}
function buildBar() {
  bar = document.createElement('div');
  bar.className = 'door-bar water-bar area-bar';
  bar.id = 'areaBar';
  bar.hidden = true;
  addMapBar(bar);
  bar.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-area-tab]');
    if (tb) {
      tab = tb.dataset.areaTab; setTool(null); app.editor.clearSelection();
      tabOpened();
      fillBar(); renderInspector(); return;
    }
    const tl = e.target.closest('[data-area-tool]');
    if (tl) { setTool(tool === tl.dataset.areaTool ? null : tl.dataset.areaTool); return; }
    const act = e.target.closest('[data-area-act]')?.dataset.areaAct;
    if (act === 'done') closeAreas();
    else if (act === 'around') aroundSelection();
  });
  bar.addEventListener('change', (e) => {
    const k = e.target.dataset.areaOpt;
    if (k) {
      opts[k] = e.target.type === 'checkbox' ? e.target.checked : Math.max(k === 'step' ? 0.5 : -500, +e.target.value || 0);
      store.set('areaTool', opts);
      if (e.target.type === 'checkbox') fillBar();
      return;
    }
    if (e.target.id === 'areaTpl') { opts.template = e.target.value; store.set('areaTool', opts); return; }
    if (e.target.id === 'areaFrom') { fromItem(e.target.value); e.target.value = ''; }
  });
}
function setTool(id) {
  const ed = app.editor;
  tool = id;
  drag = null; poly = null; showDraft(null);
  if (id && ed.clickHook !== own) {
    prevHook = ed.clickHook;
    // (a click does not select meanwhile; left behind by another tool that takes the clicks, it gives them back)
    const hook = own = ed.clickHook = () => { if (on && tool && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  } else if (!id && own) {
    if (ed.clickHook === own) ed.clickHook = prevHook;
    own = prevHook = null;
  }
  if (bar) for (const b of bar.querySelectorAll('[data-area-tool]')) b.setAttribute('aria-pressed', String(b.dataset.areaTool === id));
  app.vp.renderer.domElement.style.cursor = id ? 'crosshair' : '';
  hover = -1;
  drawHandles();
  hint();
}

// ------------------------------------------------------------------------------------------------ around the selection, from an item
function aroundSelection() {
  const ed = app.editor, p = app.project;
  const uids = ed.selection.filter(u => !['areas', 'bounds'].includes(p.kindOf(u)));
  const boxes = uids.map(u => ed.nodes.get(u)).filter(Boolean).map(n => new THREE.Box3().setFromObject(n)).filter(b => !b.isEmpty())
    .map(b => ({ minx: b.min.x, miny: b.min.y, minz: b.min.z, maxx: b.max.x, maxy: b.max.y, maxz: b.max.z }));
  if (!boxes.length) { toast(t('Selecione no mapa os itens que a área vai envolver.'), 'warn'); return; }
  const d = areaAroundBoxes(boxes, { margin: 1, name: nextAreaName(p.areas, t('Área')) });
  create({ ...d, color: nextAreaColor(p.areas) });
}
function fromItem(v) {
  const p = app.project, [k, uid] = String(v).split(':');
  if (!uid) return;
  const z = app.editor.getSurfaceZAt?.bind(app.editor);
  let d = null;
  if (k === 'gz') { const g = p.gangZones.find(x => x.uid === uid); if (g) d = areaFromGangZone(g, z ? (z((g.minx + g.maxx) / 2, (g.miny + g.maxy) / 2) ?? 0) : 0); }
  else if (k === 'door') d = areaFromDoor(p.doors.find(x => x.uid === uid));
  else if (k === 'race') { const r = p.races.find(x => x.uid === uid); if (r) d = areaFromRace(r, p.checkpoints.filter(c => c.isRace && c.route === uid).sort((a, b) => (a.routeIdx ?? 0) - (b.routeIdx ?? 0))); }
  if (!d) { toast(t('Esse item ainda não tem lugar no mapa.'), 'warn'); return; }
  create({ ...d, color: nextAreaColor(p.areas) });
}

// ------------------------------------------------------------------------------------------------ opening and closing
export function openAreas(which = null) {
  if (which) tab = which;
  if (on) { tabOpened(); fillBar(); renderInspector(); return; }
  stopMeasure(); closeBuilder(); closeBrush(); closeTraffic(); closeWater(); app.emit('map-tool', 'areas');
  if (!bar) buildBar();
  Object.assign(opts, store.get('areaTool', {}));
  on = true;
  openScope('areas', { local: { undo: () => (poly ? DRAFT : 0), redo: () => 0, step: dropPolyCorner } });
  tabOpened();
  fillBar();
  bar.hidden = false;
  $('#btnAreas')?.setAttribute('aria-pressed', 'true');
  setAreasDimmed(false);
  setTool(null);
  renderInspector();
}
export function closeAreas() {
  if (!on) return;
  setTool(null);
  closeGameZones();
  on = false;
  closeScope('areas');
  closeSeqPanel(); showSeqMarks(false);
  grab = null;
  bar.hidden = true;
  $('#btnAreas')?.setAttribute('aria-pressed', 'false');
  setAreasDimmed(true);
  drawHandles();
  renderInspector();
}

export function setupAreaTool() {
  const ed = app.editor, dom = app.vp.renderer.domElement;
  setGameZoneBarRefresher(() => { if (on) fillBar(); });
  ed.boundsLabel = () => t('Limites do mundo');
  $('#btnAreas')?.addEventListener('click', () => (on ? closeAreas() : openAreas()));
  app.on('map-tool', (who) => { if (who !== 'areas') closeAreas(); });
  dom.parentElement.addEventListener('pointerdown', (e) => { if (on && e.target === dom) down(e); }, true);
  dom.addEventListener('contextmenu', (e) => { if (on && handleUnder(e) >= 0) e.preventDefault(); });
  window.addEventListener('pointermove', (e) => { if (on) move(e); });
  window.addEventListener('pointerup', (e) => { if (on) up(e); }, true);
  window.addEventListener('pointercancel', () => { drag = null; if (grab) { Object.assign(grab.item, grab.start); grab = null; } showDraft(null); });
  window.addEventListener('keydown', keys, true);
  ed.on('selection', () => { hover = -1; drawHandles(); drawLinks(); });
  app.on('project-change', () => { if (!grab) { drawHandles(); drawLinks(); } });
  app.on('project', () => { closeAreas(); drawLinks(); });
  setAreasDimmed(true);
}
