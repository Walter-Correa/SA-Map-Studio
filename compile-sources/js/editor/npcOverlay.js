// SPDX-License-Identifier: MPL-2.0
// 3D view of the open.mp NPCs: the path of each NPC (the selected one bright, with its points; the points with actions in gold), the
// range of the guards, the path of the recording, and the preview that walks the NPC along its path at its speed.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { projectNpcs, npcSpeed, npcLegs } from './ompNpc.js';
import { parseRec, npcHome } from './npcRoute.js';
import { pedMove, moveAction, cycleSpeed } from '../world/pedAnim.js';

const COL = { path: 0x4fc3f7, dim: 0x4fc3f7, point: 0xffffff, act: 0xf0a630, guard: 0xe53935, rec: 0xab47bc, sel: 0xffeb3b, area: 0x66bb6a, street: 0x26a69a };
let group = null, timer = 0, preview = null;
const recCache = new Map(); // base64 -> parsed

const lineMat = (color, opacity) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false });
const dotGeo = new THREE.SphereGeometry(1, 10, 8);

function line(pts, color, opacity) {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p.x, p.y, p.z)));
  const l = new THREE.Line(g, lineMat(color, opacity));
  l.renderOrder = 999;
  return l;
}
function dot(p, color, r) {
  const m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false }));
  m.position.set(p.x, p.y, p.z); m.scale.setScalar(r); m.renderOrder = 1000;
  return m;
}

// The points the NPC goes through, from where it stands (the closing point of a loop included)
export function npcRoutePoints(a) {
  const n = a.npc;
  if (!n.points.length) return [];
  const pts = [{ x: a.x, y: a.y, z: a.z }, ...n.points];
  if (n.loop === 'loop' && n.points.length > 1) pts.push(n.points[0]);
  return pts;
}

export function recPoints(a) {
  const data = app.project?.recordings?.[a.npc.rec];
  if (!data) return null;
  if (!recCache.has(data)) recCache.set(data, parseRec(data));
  const r = recCache.get(data);
  if (!r) return null;
  if (!a.npc.recFromNpc) return r.points;
  const f = r.points[0];
  return r.points.map(p => ({ t: p.t, x: p.x - f.x + a.x, y: p.y - f.y + a.y, z: p.z - f.z + a.z }));
}

// Points of the selected NPC that can be clicked and dragged: { uid, i, mesh }
let dots = [], drag = null, onPointSelect = null;
export function setNpcPointSelectHandler(fn) { onPointSelect = fn; }

function rebuild() {
  timer = 0;
  if (!group) return;
  for (const c of [...group.children]) { group.remove(c); c.geometry?.dispose?.(); c.material?.dispose?.(); }
  dots = [];
  const p = app.project;
  if (!p || p.mode === 'sp') return;
  const sel = new Set(app.editor.selection || []);
  for (const a of projectNpcs(p)) {
    if (app.editor.isItemHidden(a.uid)) continue;                     // hidden in the map list
    const n = a.npc, on = sel.has(a.uid);
    if (n.mode === 'path' && n.points.length) {
      // While a point is dragged, the path follows it
      const view = drag && drag.uid === a.uid ? { ...a, npc: { ...n, points: n.points.map((q, i) => (i === drag.i && drag.pos ? { ...q, ...drag.pos } : q)) } } : a;
      group.add(line(npcRoutePoints(view), on ? COL.sel : COL.dim, on ? 1 : 0.45));
      if (on) view.npc.points.forEach((pt, i) => {
        const m = dot(pt, pt.acts.length ? COL.act : (i === app.npcPoint ? COL.sel : COL.point), i === app.npcPoint ? 0.45 : 0.3);
        group.add(m);
        dots.push({ uid: a.uid, i, mesh: m });
      });
    }
    if (n.mode === 'guard' || (n.look && n.mode === 'idle')) {
      const ring = [];
      for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; ring.push({ x: a.x + Math.cos(t) * n.range, y: a.y + Math.sin(t) * n.range, z: a.z - 0.9 }); }
      group.add(line(ring, n.mode === 'guard' ? COL.guard : COL.path, on ? 0.9 : 0.35));
    }
    if (n.mode === 'wander' && n.wanderLimit !== 'free') {
      // The limit of the streets (radius or area) and, selected, the streets it can take inside it (with the lane of a driver)
      const h = npcHome(a, p), z = h.z - 0.9;
      if (n.wanderLimit === 'radius' && n.wanderRadius > 0) {
        const ring = [];
        for (let i = 0; i <= 64; i++) { const t = i / 64 * Math.PI * 2; ring.push({ x: h.x + Math.cos(t) * n.wanderRadius, y: h.y + Math.sin(t) * n.wanderRadius, z }); }
        group.add(line(ring, COL.area, on ? 0.95 : 0.4));
      } else if (n.wanderLimit === 'area' && n.area) {
        const { x1, y1, x2, y2 } = n.area;
        group.add(line([{ x: x1, y: y1, z }, { x: x2, y: y1, z }, { x: x2, y: y2, z }, { x: x1, y: y2, z }, { x: x1, y: y1, z }], COL.area, on ? 0.95 : 0.4));
      }
      const st = n.streets;
      if (on && st?.nodes?.length) {
        const seg = [];
        st.adj.forEach((list, i) => list.forEach(([j, ox, oy]) => {
          const u = st.nodes[i], v = st.nodes[j];
          seg.push(u[0] + ox, u[1] + oy, u[2] - 0.6, v[0] + ox, v[1] + oy, v[2] - 0.6);
        }));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
        const ls = new THREE.LineSegments(g, lineMat(COL.street, 0.8));
        ls.renderOrder = 998;
        ls.userData.noPick = true;
        group.add(ls);
      }
    }
    if (n.mode === 'playback' && n.rec && on) {
      const rp = recPoints(a);
      if (rp) group.add(line(rp, COL.rec, 0.95));
    }
    if (on && n.surf) {
      const t = p.find(n.surf.uid);
      if (t) group.add(line([{ x: a.x, y: a.y, z: a.z }, { x: t.x, y: t.y, z: t.z }], COL.act, 0.8));
    }
  }
}
export function refreshNpcOverlay() { if (!timer) timer = setTimeout(rebuild, 30); }

// Where a NPC sits in its vehicle (in the vehicle's space): the seat dummies of the model, the driver on the left as in the game
const seatOf = (vehNode, seat) => {
  const d = vehNode.children[0]?.userData?.dummies;
  if (!d) return null;
  const m = (seat >= 2 && d.ped_backseat) || d.ped_frontseat;
  const p = m ? new THREE.Vector3().setFromMatrixPosition(m) : new THREE.Vector3(0.45, 0, 0.1);
  p.x = (seat === 0 || seat === 2 ? -1 : 1) * Math.abs(p.x);
  return p;
};
// The walking cycle for a speed (a recording): idle, walk, jog or sprint, played at that speed
const cycleFor = (mps, weapon) => {
  const type = mps < 0.25 ? 'idle' : mps < 3.2 ? 'walk' : mps < 7.4 ? 'jog' : 'sprint';
  const own = type === 'idle' ? 0 : cycleSpeed(moveAction(type, weapon).name);
  return { type, rate: own > 0 ? Math.min(2.5, Math.max(0.4, mps / own)) : 1 };
};

// Preview: walks the 3D model of the NPC along its path (or its recording), at its speed, with the walking, running or sprinting cycle of the
// game, and stops at the actions that wait. A NPC in a vehicle sits in its seat and the vehicle goes along the path.
export function previewNpc(uid, onEnd) {
  stopNpcPreview();
  const a = app.project.find(uid), node = app.editor.nodes.get(uid);
  if (!a?.npc || !node) return false;
  const n = a.npc, inVeh = !!n.vehicle && n.vehicle.seat === 0;
  let segs = [];
  if (n.mode === 'playback') {
    const rp = recPoints(a);
    if (!rp || rp.length < 2) return false;
    for (let i = 1; i < rp.length; i++) segs.push({ from: rp[i - 1], to: rp[i], ms: Math.max(1, rp[i].t - rp[i - 1].t), wait: 0 });
  } else if (n.mode === 'path' && n.points.length) {
    const pts = npcRoutePoints(a), mps = npcSpeed(n, inVeh);
    const { seq } = npcLegs(n);
    for (let i = 1; i < pts.length; i++) {
      const pi = seq[i - 1] ?? 0, pt = n.points[pi];
      const wait = (pt?.acts || []).filter(x => x.t === 'wait').reduce((s, x) => s + x.ms, 0);
      segs.push({ from: pts[i - 1], to: pts[i], ms: Math.max(1, Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z) / mps * 1000), wait });
    }
    // the way back stops at the actions of the points too (each one ends where the leg before it ended)
    if (n.loop === 'pingpong') segs = segs.concat(segs.slice(1).map((s, i) => ({ from: s.to, to: s.from, ms: s.ms, wait: segs[i].wait })).reverse());
  } else return false;
  const home = { x: node.position.x, y: node.position.y, z: node.position.z, rz: node.rotation.z };
  // In a vehicle: the vehicle is what goes along the path, with the NPC sitting in its seat
  const veh = n.vehicle ? app.editor.nodes.get(n.vehicle.uid) : null, seat = veh ? seatOf(veh, n.vehicle.seat) : null;
  const carrier = seat ? veh : node;
  const vehHome = seat ? { x: veh.position.x, y: veh.position.y, z: veh.position.z, rz: veh.rotation.z } : null;
  const weapon = app.project.server !== 'samp' ? (n.weapon | 0) : 0;
  const type = { auto: 'walk', drive: 'sprint' }[n.moveType] || n.moveType;
  const own = cycleSpeed(moveAction(type, weapon).name), walkRate = n.speed > 0 && own > 0 ? Math.min(2.5, Math.max(0.4, n.speed / own)) : 1;
  if (seat) pedMove(node, n.vehicle.seat === 0 ? 'sit' : 'sitp');
  const wp = new THREE.Vector3();
  let k = 0, start = performance.now(), waiting = false;
  const loop = (now) => {
    if (!preview) return;
    let s = segs[k], t = (now - start) / s.ms;
    while (t >= 1 && (now - start) >= s.ms + s.wait) {
      start += s.ms + s.wait; k++;
      // A path of one point is walked once, as in the game (there it stays at the point)
      const once = n.loop === 'once' || (n.mode === 'path' && n.points.length === 1) || (n.mode === 'playback' && !n.recLoop);
      if (k >= segs.length) { if (once) { stopNpcPreview(); onEnd?.(); return; } k = n.mode === 'path' && segs.length > 1 ? 1 : 0; }   // (the way from where it stands to the first point is walked once)
      s = segs[k]; t = (now - start) / s.ms;
    }
    if (!seat) {                                          // on foot: its cycle while it moves, its own animation while it waits at a point
      if (t >= 1) { if (!waiting) pedMove(node, 'idle'); }   // (once: an animation that plays once is not started again every frame)
      else if (n.mode === 'playback') { const c = cycleFor(Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) / (s.ms / 1000), weapon); pedMove(node, c.type, c.rate); }
      else pedMove(node, type, walkRate);
      waiting = t >= 1;
    }
    t = Math.min(1, t);
    carrier.position.set(s.from.x + (s.to.x - s.from.x) * t, s.from.y + (s.to.y - s.from.y) * t, s.from.z + (s.to.z - s.from.z) * t);
    const dx = s.to.x - s.from.x, dy = s.to.y - s.from.y;
    if (Math.hypot(dx, dy) > 0.01) carrier.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
    carrier.updateMatrixWorld(true);
    if (seat) {
      wp.copy(seat).applyMatrix4(veh.matrixWorld);
      node.position.copy(node.parent ? node.parent.worldToLocal(wp) : wp);
      node.rotation.z = veh.rotation.z;
      node.updateMatrixWorld(true);
    }
    preview.raf = requestAnimationFrame(loop);
  };
  preview = { uid, node, home, veh: seat ? veh : null, vehHome, raf: requestAnimationFrame(loop) };
  // The selection stays, without the manipulator: moving or turning the NPC (or its vehicle) while it walks would be lost
  app.editor.holdGizmo = true;
  app.editor.attachGizmo();
  return true;
}
export function stopNpcPreview() {
  if (!preview) return;
  cancelAnimationFrame(preview.raf);
  const { node, home, veh, vehHome } = preview;
  node.position.set(home.x, home.y, home.z); node.rotation.z = home.rz; node.updateMatrixWorld(true);
  if (veh) { veh.position.set(vehHome.x, vehHome.y, vehHome.z); veh.rotation.z = vehHome.rz; veh.updateMatrixWorld(true); }
  pedMove(node, null);
  const uids = [preview.uid, app.project.find(preview.uid)?.npc?.vehicle?.uid].filter(u => u && app.project.find(u));
  preview = null;
  app.editor.holdGizmo = false;
  // Back where the project has them (a change made by a field or a shortcut during the preview counts)
  app.editor.syncSome(uids);
}
export const npcPreviewing = (uid) => preview?.uid === uid;

export function initNpcOverlay() {
  group = new THREE.Group();
  group.userData.noPick = true;
  app.vp.scene.add(group);
  app.on('project-change', refreshNpcOverlay);
  app.on('project', () => { stopNpcPreview(); refreshNpcOverlay(); });
  app.editor.on('selection', () => { if (preview && !app.editor.selection.includes(preview.uid)) stopNpcPreview(); refreshNpcOverlay(); });   // (another item selected, or the NPC deleted)
  refreshNpcOverlay();
  bindPointDrag();
}

// The points of the path of the selected NPC: a click selects the point (its fields and actions open in the inspector) and dragging
// moves it over the ground. The listeners come before the editor's (capture), so the click does not select something else.
function bindPointDrag() {
  const dom = app.vp.renderer.domElement;
  const v = new THREE.Vector3();
  const pickDot = (e) => {
    const r = dom.getBoundingClientRect();
    let best = null, bd = 14 * 14;
    for (const d of dots) {
      v.copy(d.mesh.position).project(app.vp.camera);
      if (v.z > 1) continue;
      const sx = (v.x + 1) / 2 * r.width + r.left, sy = (1 - v.y) / 2 * r.height + r.top;
      const dd = (sx - e.clientX) ** 2 + (sy - e.clientY) ** 2;
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  };
  const stop = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || app.editor.placing) return;
    const d = pickDot(e);
    if (!d) return;
    stop(e);
    drag = { uid: d.uid, i: d.i, pos: null, x: e.clientX, y: e.clientY };
    app.npcPoint = d.i;
    dom.setPointerCapture?.(e.pointerId);
    rebuild();
  }, true);
  let dotHand = false;      // only touch the cursor when it goes on or off a dot, so other tools can show their own
  dom.addEventListener('pointermove', (e) => {
    if (!drag) {
      const over = !!(dots.length && pickDot(e));
      if (over !== dotHand) { dotHand = over; dom.style.cursor = over ? 'grab' : ''; }
      return;
    }
    stop(e);
    if (!drag.pos && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    const hit = app.editor.surfacePoint(e, group);
    if (!hit?.point) return;
    drag.pos = { x: +hit.point.x.toFixed(3), y: +hit.point.y.toFixed(3), z: +(hit.point.z + 1).toFixed(3) };
    dom.style.cursor = 'grabbing';
    rebuild();
  }, true);
  const end = (e) => {
    if (!drag) return;
    stop(e);
    const { uid, i, pos } = drag;
    drag = null;
    dom.style.cursor = ''; dotHand = false;
    if (pos) {
      app.project.updateItems('Mover ponto do NPC', [uid], (o) => { const q = o.npc?.points[i]; if (q) Object.assign(q, pos); });
    }
    rebuild();
    onPointSelect?.(uid, i);
  };
  dom.addEventListener('pointerup', end, true);
  dom.addEventListener('pointercancel', end, true);
}
