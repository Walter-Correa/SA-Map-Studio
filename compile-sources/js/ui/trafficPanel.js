// SPDX-License-Identifier: MPL-2.0
// The "Traffic" tool (Singleplayer): the streets, sidewalks and boat routes the game uses for its vehicles and people, seen over the map, changed and
// made. The network is in editor/trafficNet.js, its drawing in editor/trafficView.js and the moving preview in world/trafficPreview.js.
import * as THREE from 'three';
import { app, $, $$, esc, plural, store, toast, showConfirm, postJSON } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { loadNet, trafficCount, emptyTraffic, halfWidth, footOn, keyOf, MAX_LANES, MAX_WAYS, TrafficNet } from '../editor/trafficNet.js';
import { TrafficView, COLORS, NODE_COLORS } from '../editor/trafficView.js';
import { wayOf, wayOfPieces, groundFit, surfaceNear } from '../editor/trafficWay.js';
import { gridGroundZ, pointBase } from '../editor/raceAuto.js';
import { TrafficPreview } from '../world/trafficPreview.js';
import { zoneDensity, zonesBase } from './gameZoneState.js';
import { groundAt, groundUnder } from '../editor/groundFollow.js';
import { MAX_LANE_RECORDS, AREAS, parsePathNodes, areaAt } from '../formats/pathNodes.js';
import { parseGpsNodes, gpsToFiles, writeGpsNodes } from '../formats/gpsNodes.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeBrush } from './brush.js';
import { closeWater } from './waterTool.js';
import { openScope, closeScope, scopeChanged, DRAFT } from '../editor/undoScope.js';

const DEFAULTS = { type: 'car', go: 1, back: 1, mid: 0, curve: true, walk: true, highway: false, parking: false, police: false, amount: 15, cross: true };
const SHOWN = { car: true, ped: true, boat: true };
const num = (v, d = 1) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });

let panel = null, on = false, own = null, prevHook = null, tab = 'sel';
let net = null, gameNet = null, netOf = null, view = null, preview = null, opening = null;
// A file of points opened to be changed in place (not in the mod): { path, name, area, net, traffic (its changes), undo, redo, saved }
let file = null;
let opts = null, marks = [], pts = [], wayTurn = 0;
let pieces = [];                                  // the objects selected when the tool was opened: the selection of the map ends there
const sel = { nodes: new Set(), links: new Set() };
let drag = null, hover = null, down = null;

const project = () => app.project;
// Where the changes go: the open file of points, or the project (its mod)
const doc = () => file || project();
const readonly = () => !file && !!app.editor.isProjectReadonly(project());
// The changes were made over other files (another mod has its own): the ids are of other points
export const foreignTraffic = (p, of) => trafficCount(p.traffic) > 0 && !!p.traffic.base && p.traffic.base !== of.print;
const foreign = () => !file && !!net && foreignTraffic(project(), net);
const blocked = () => {
  if (readonly()) { toast('Este projeto está protegido contra alterações', 'warn'); return true; }
  if (foreign()) { toast('As ruas deste projeto foram feitas sobre outros arquivos de trânsito. Volte tudo ao original para mexer nelas aqui', 'warn', 6000); return true; }
  return false;
};

// ---------------------------------------------------------------------------  the network

// The ground the game puts the points of its streets on: its collision (the points of the game are on it, rounded down to 1/8 m), with the
// objects of the project; until a part of it is read, the ground drawn on the screen (colWait says so). (x, y, z) -> the height under the
// place, looked for from a little over z, or null
let colWait = false;
function groundOf(drawn = true) {
  const col = gridGroundZ(project(), () => { colWait = true; }, drawn);
  return (x, y, z) => { const c = col(x, y, z); return c ?? (drawn || !colWait ? groundUnder(app.editor, x, y, z + 3, null, true)?.z ?? null : null); };
}
// The same, keeping what was read (a whole map asks many places, some again and again), from the collision only: null where there is no
// surface, and where the collision is still being read (colWait says so; that is not kept). The ground drawn on the screen is not used: far
// from the camera it is the low detail one, some metres off
function keptGround() {
  const memo = new Map(), read = gridGroundZ(project(), () => { colWait = true; }, false);
  return (x, y, z) => {
    const k = `${Math.round(x * 8)},${Math.round(y * 8)},${Math.round(z * 8)}`, v = memo.get(k);
    if (v !== undefined) return v;
    const was = colWait;
    colWait = false;
    const r = read(x, y, z);
    if (!colWait) memo.set(k, r);
    colWait ||= was;
    return r;
  };
}
// The same once the collision of every place asked is read (fn asks them), up to a few seconds. g: the ground to use (keptGround)
async function groundReady(fn, g = null) {
  for (let i = 0; i < 160; i++) {
    colWait = false;
    fn(g || groundOf(false));
    if (!colWait) return true;
    await new Promise(r => setTimeout(r, 60));
  }
  return false;
}
// The height of the surface under a point, when it is near it (m), else null. Under a roof, a porch or a bridge the surface is the one just
// under the point, not the one over it
const nearGround = (g, n, reach = 3) => {
  if (n.type === 'boat') return null;
  // (a point on a surface already stays on it, even with a step or a kerb a little over it: the ones of the game are up to 0.17 under theirs)
  const on = g(n.x, n.y, n.z - 2.7);
  if (on !== null && Math.abs(n.z - on) < 0.3) return on;
  const low = surfaceNear(g, n.x, n.y, n.z), z = low !== null && n.z - low < reach ? low : g(n.x, n.y, n.z);
  return z !== null && Math.abs(z - n.z) < reach ? z : null;
};

// Fit to the surface, for the stretches of keys, in one undo step: the points off the surface go onto it (the game keeps its points on the
// collision, rounded down to 1/8 m), and a point goes wherever the stretch between two goes into the surface or over it. The collision is
// read part by part, near places first, so a whole map can be done; fitting says how far it went (and stop ends it)
let fitting = null;
const FIT_PART = 600;                                // stretches read at a time
const FIT_OFF = 0.25, FIT_OFF_NEW = 0.15;            // m off the surface that makes a point move (the ones of the game are up to 0.17 under it)
const FIT_WAIT = 20000;                              // ms without reading any more stretch: the ones left are not fitted (said at the end)
async function fitStreets(list) {
  if (fitting) return;
  const of = net, keys = list.filter(k => { const l = net.link(k); return l && net.node(l.a).type !== 'boat'; });
  if (!keys.length) return;
  const ends = (k) => { const l = net.link(k); return [net.node(l.a), net.node(l.b)]; };
  const cell = (k) => { const [a] = ends(k); return Math.floor(a.x / 200) * 100 + Math.floor(a.y / 200); };
  keys.sort((a, b) => cell(a) - cell(b));
  fitting = { done: 0, total: keys.length, stop: false };
  if (keys.length > FIT_PART) render(); else toast(t('Lendo o terreno em volta…'));
  const g = keptGround(), unread = new Set();
  // (where a point goes, so that the stretches are read already as they will be once their points are on the surface)
  const target = (n) => {
    const z = nearGround(g, n);
    if (z === null) return n.z;
    const to = Math.floor(z * 8) / 8;
    return Math.abs(to - n.z) > (net.isNew(n.id) ? FIT_OFF_NEW : FIT_OFF) ? to : n.z;
  };
  try {
    // (a little at a time, so the screen goes on; a stretch whose collision is still being read is read again a moment later)
    const big = keys.length > FIT_PART, show = () => { fitting.done = Math.min(keys.length, fitting.done); if (big) { blockScreen(true); const el = $('[data-fitting]', panel); if (el) el.textContent = fitText(); } };
    if (big) blockScreen(true);
    for (let i = 0; i < keys.length; i += FIT_PART) {
      let part = keys.slice(i, i + FIT_PART), still = performance.now();
      while (part.length) {
        const again = [];
        let t0 = performance.now();
        for (const k of part) {
          colWait = false;
          const [a, b] = ends(k);
          groundFit({ ...a, z: target(a) }, { ...b, z: target(b) }, g);
          if (colWait) again.push(k);
          if (performance.now() - t0 > 30) {
            await new Promise(r => setTimeout(r, 0));
            if (!on || net !== of || fitting.stop) return;
            t0 = performance.now();
          }
        }
        if (again.length < part.length) still = performance.now();
        else if (performance.now() - still > FIT_WAIT) { for (const k of again) unread.add(k); break; }
        part = again;
        if (part.length) await new Promise(r => setTimeout(r, 60));
        if (!on || net !== of || fitting.stop) return;
      }
      fitting.done = i + FIT_PART;
      show();
    }
    await new Promise(r => setTimeout(r, 0));
    let moved = 0, added = 0;
    const done = unread.size ? keys.filter(k => !unread.has(k)) : keys;
    const ok = change('Ajustar à superfície', () => {
      for (const id of new Set(done.flatMap(k => [net.link(k).a, net.link(k).b]))) {
        const n = net.node(id), to = target(n);
        if (to !== n.z) { net.patchNode(id, { z: to, fit: true }); moved++; }
      }
      for (const key of done) {
        const l = net.link(key);
        if (!l) continue;
        const [a, b] = ends(key);
        let cur = key;
        for (const p of groundFit(a, b, g)) {
          const id = net.split(cur, { x: p.x, y: p.y, z: Math.floor(p.z * 8) / 8 });
          if (!id) break;
          net.patchNode(id, { fit: true });
          added++;
          cur = keyOf(id, l.b);
        }
      }
      return moved + added > 0;
    });
    if (ok) { toast(t('Caminho ajustado à superfície. Pontos novos: {0}. Pontos levados à superfície: {1}.', added, moved), 'ok', 6000); refresh(); }
    else if (!moved && !added) toast('O caminho já segue a superfície', 'ok');
    if (unread.size) toast(t('{0} trechos ficaram como estavam: o terreno deles não foi lido a tempo. Ajuste de novo para fazê-los.', unread.size), 'warn', 8000);
  } finally {
    fitting = null;
    blockScreen(false);
    render();
  }
}
// While a whole map is fitted: the screen covered, with how far it went and Stop (Esc stops too); nothing else can be changed meanwhile
function blockScreen(show) {
  let el = document.getElementById('fitBlock');
  if (!show) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'fitBlock';
    el.className = 'fit-block';
    el.innerHTML = `<div class="fit-box" role="alertdialog" aria-modal="true"><b class="fit-text" aria-live="polite"></b><div class="fit-bar"><i></i></div><button type="button" class="btn small">${esc(t('Parar'))}</button></div>`;
    el.querySelector('button').onclick = () => { if (fitting) fitting.stop = true; };
    const keys = (e) => { if (!document.getElementById('fitBlock')) { removeEventListener('keydown', keys, true); return; } if (e.key === 'Escape' && fitting) fitting.stop = true; e.stopPropagation(); e.preventDefault(); };
    addEventListener('keydown', keys, true);
    document.body.appendChild(el);
    el.querySelector('button').focus();
  }
  if (!fitting) return;
  el.querySelector('.fit-text').textContent = fitText();
  el.querySelector('.fit-bar i').style.width = `${Math.floor((fitting.done / fitting.total) * 100)}%`;
}
const fitText = () => t('Ajustando à superfície: {0}%', Math.floor((fitting.done / fitting.total) * 100));
// Every stretch of the network open (the game's with the project's changes, or the file's)
function everyStreet() {
  const out = new Set();
  for (const n of net.everyNode()) for (const l of net.linksOf(n.id)) out.add(l.key);
  return [...out];
}

// The network of the game with the changes of the project open (the files are read once)
export async function trafficNet() {
  if (netOf !== app.gd.entries || !gameNet) {
    const of = app.gd.entries, fresh = await loadNet(app.gd);
    gameNet = fresh; netOf = of;
  }
  if (gameNet.diff !== project().traffic) gameNet.setDiff(project().traffic);
  if (!file) net = gameNet;
  return gameNet;
}
function sync() { if (net && net.diff !== doc().traffic) net.setDiff(doc().traffic); }

// One change of the network: one step of undo. fn: what changes it; false from it, or an area with too many lanes, leaves everything as it was
function change(label, fn) {
  if (blocked()) return false;
  const p = doc(), before = JSON.stringify(p.traffic);
  const back = () => { p.traffic = JSON.parse(before); sync(); redraw(); return false; };
  if (!p.traffic.base) p.traffic.base = net.print;
  if (fn() === false) return back();
  if (!trafficCount(p.traffic)) p.traffic.base = '';
  if (net.laneCounts().some((n, a) => n > MAX_LANE_RECORDS && n > net.files[a].lanes.length)) {
    toast('Não cabe: esta região do mapa já tem o máximo de trechos de rua que o jogo aceita. Use menos pontos ou tire ruas daqui', 'err', 6000);
    return back();
  }
  if (file) { file.undo.push(before); trimSteps(file.undo); file.redo.length = 0; render(); app.emit('traffic-file'); }
  else p.touch('traffic', label);
  redraw();
  return true;
}

// The undo of a file: at most 200 steps and about 96 MB of them (each one is the whole of what changed in the streets)
function trimSteps(list) {
  let n = list.reduce((s, x) => s + x.length, 0);
  while (list.length > 200 || (n > 96e6 && list.length > 5)) n -= list.shift().length;
}

// After an undo or a change: what does not exist any more is not selected
function refresh() {
  if (!on || !net) return;
  sync();
  for (const id of sel.nodes) if (!net.node(id)) sel.nodes.delete(id);
  for (const k of sel.links) if (!net.link(k)) sel.links.delete(k);
  for (const m of marks) if ((m.id && !net.node(m.id)) || (m.link && !net.link(m.link))) { delete m.id; delete m.link; }
  redraw(); render();
}
function redraw() {
  if (!view) return;
  view.sel = { nodes: sel.nodes, links: sel.links, way: oriented() };
  view.draw();
  app.vp.requestRender();
}

// ---------------------------------------------------------------------------  selection

// The selected stretches, all looked at in the same way along each street: Map(key -> the point it comes from)
function oriented() {
  const out = new Map();
  for (const key of sel.links) {
    if (out.has(key) || !net.link(key)) continue;
    const todo = [[key, net.link(key).a]];
    while (todo.length) {
      const [k, from] = todo.pop();
      if (out.has(k)) continue;
      out.set(k, from);
      const l = net.link(k), to = l.a === from ? l.b : l.a;
      for (const [id, ahead] of [[to, true], [from, false]]) {
        const next = net.linksOf(id).filter(x => x.key !== k && sel.links.has(x.key));
        if (next.length !== 1 || out.has(next[0].key)) continue;
        todo.push([next[0].key, ahead ? id : next[0].a === id ? next[0].b : next[0].a]);
      }
    }
  }
  return out;
}
// The points the properties go to: the selected ones, and the ones of the selected stretches that are not a junction with others (or both ends when
// there are only junctions)
function targets() {
  const out = new Set(sel.nodes);
  for (const k of sel.links) {
    const l = net.link(k), inner = [l.a, l.b].filter(id => net.linksOf(id).length < 3 || net.linksOf(id).every(x => sel.links.has(x.key)));
    for (const id of inner.length ? inner : [l.a, l.b]) out.add(id);
  }
  return [...out].map(id => net.node(id)).filter(Boolean);
}
function pickAt(e, type = null) {
  const g = groundAt(app.editor, app.vp.ndc(e), null, true), c = app.vp.camera.position;
  return view.pick(e, app.vp.renderer.domElement, g ? Math.hypot(g.x - c.x, g.y - c.y, g.z - c.z) : Infinity, type);
}
function select(hit, add = false, street = false) {
  if (!add) { sel.nodes.clear(); sel.links.clear(); }
  if (hit?.node) { if (add && sel.nodes.has(hit.node)) sel.nodes.delete(hit.node); else sel.nodes.add(hit.node); }
  else if (hit?.link) {
    if (street) for (const k of net.street(hit.link).links) sel.links.add(k);
    else if (add && sel.links.has(hit.link)) sel.links.delete(hit.link);
    else sel.links.add(hit.link);
  }
  if (hit) app.editor.clearSelection();
  redraw(); render();
}

// ---------------------------------------------------------------------------  a new street

// The place of a click: on the network when it is near it, else on the ground
function placeOf(e) {
  const hit = pickAt(e, opts.type);
  if (hit?.node) { const n = net.node(hit.node); return { x: n.x, y: n.y, z: n.z, id: n.id }; }
  if (hit?.link) {
    const l = net.link(hit.link), a = net.node(l.a), b = net.node(l.b), at = (k) => a[k] + (b[k] - a[k]) * hit.f;
    return { x: at('x'), y: at('y'), z: at('z'), link: l.key };
  }
  const g = groundAt(app.editor, app.vp.ndc(e), null, opts.type !== 'boat');
  return g && { x: g.x, y: g.y, z: g.z };
}
// The ends of a way that did not come from clicks, joined to the streets they touch
function joinEnds() {
  for (const m of new Set([marks[0], marks[marks.length - 1]])) {
    if (!m || m.id || m.link) continue;
    const far = (n) => Math.hypot(n.x - m.x, n.y - m.y);
    const near = net.nodesNear(m.x, m.y, 9, opts.type).filter(n => Math.abs(n.z - m.z) < 3 && net.linksOf(n.id).length < MAX_WAYS).sort((a, b) => far(a) - far(b))[0];
    if (near) { Object.assign(m, { id: near.id, x: near.x, y: near.y, z: near.z }); continue; }
    const best = net.linksNear(m, m, 9, opts.type).map(l => ({ l, p: footOn(m, net.node(l.a), net.node(l.b)) })).filter(h => h.p.d < 9 && Math.abs(h.p.z - m.z) < 3).sort((a, b) => a.p.d - b.p.d)[0];
    if (best) Object.assign(m, { x: best.p.x, y: best.p.y, z: best.p.z, link: best.l.key });
  }
}
const line = (ground = groundOf()) => wayOf(app.editor, marks, { curve: opts.curve, water: opts.type === 'boat', ground });
function updateWay() {
  scopeChanged();
  const turn = ++wayTurn;
  requestAnimationFrame(() => {
    if (turn !== wayTurn || !on || !view) return;
    colWait = false;
    pts = tab === 'new' && marks.length ? line() : [];
    if (colWait) setTimeout(() => { if (turn === wayTurn) updateWay(); }, 300);          // (the collision there is still being read)
    view.drawDraft(tab === 'new' ? { marks, pts, o: { ...opts, walkAt: walkAt() } } : null);
    app.vp.requestRender();
    buttons(); info();
  });
}
const walkAt = () => opts.walkAt || Math.round((halfWidth(opts) + 2) * 2) / 2;

async function create() {
  if (marks.length < 2) { toast('Marque pelo menos dois pontos no mapa', 'warn'); return; }
  const asked = marks;
  await groundReady((g) => line(g));
  if (!on || marks !== asked) return;
  const ground = groundOf(), way = line(ground).map(p => ({ ...p })), made = [];
  const wrong = wrongOf(opts.type, way.filter(p => !p.id && !p.link));
  if (wrong) { toast(wrong + ' ' + t('Mude os pontos marcados para que o caminho não passe por ali.'), 'warn', 7000); return; }
  let why = '';
  const ok = change(opts.type === 'ped' ? 'Criar calçada' : opts.type === 'boat' ? 'Criar rota' : 'Criar rua', () => {
    for (const p of way) {                         // the marks on a stretch become points of it
      const l = p.link && net.link(p.link);
      if (l) p.id = [l.a, l.b].find(id => { const n = net.node(id); return Math.hypot(n.x - p.x, n.y - p.y) < 4; }) || net.split(l.key, p);
      else if (p.link) joinHere(p);
    }
    if (way.some(p => p.id && net.linksOf(p.id).length >= MAX_WAYS)) { why = 'Um dos pontos já tem ruas demais. Comece a rua em outro ponto'; return false; }
    made.push(...net.addStreet(way, { ...opts, off: false, walkAt: walkAt() }, ground));
    return made.length > 1;
  });
  if (!ok) { if (why) toast(why, 'warn', 5000); return; }
  marks = [];
  updateWay();
  toast(opts.type === 'ped' ? 'Calçada criada' : opts.type === 'boat' ? 'Rota de barco criada' : 'Rua criada');
  sel.nodes.clear(); sel.links.clear();
  for (let i = 1; i < made.length; i++) { const k = keyOf(made[i - 1], made[i]); if (net.link(k)) sel.links.add(k); }
  redraw(); render();
}
// (two marks on the same stretch: the second one is on one of its halves now)
function joinHere(p) {
  const l = net.linksNear(p, p, 2, opts.type).map(x => ({ x, f: footOn(p, net.node(x.a), net.node(x.b)) })).filter(h => h.f.d < 1 && Math.abs(h.f.z - p.z) < 1).sort((a, b) => a.f.d - b.f.d)[0];
  if (l) p.id = net.split(l.x.key, p);
}

async function usePieces() {
  const items = pieces.filter(o => project().objects.includes(o));
  if (!items.length) { toast('Feche esta janela, selecione no mapa as peças da rua e abra de novo', 'warn', 5000); return; }
  const way = await wayOfPieces(app.editor, items).catch((err) => { console.warn('traffic', err); return null; });
  if (!on) return;
  if (!way) { toast('Não consegui achar uma rua nessas peças', 'warn'); return; }
  marks = way.marks; opts.type = 'car'; opts.walkAt = 0;
  // as many lanes as fit in the road, unless it is for one way only
  if (way.width > 4 && opts.go && opts.back) opts.go = opts.back = Math.max(1, Math.min(MAX_LANES, Math.floor(way.width / 10 + 0.2)));
  joinEnds(); keep(); render(); updateWay();
  if (way.left) toast(plural(way.left, 'peça ficou de fora: não está na mesma linha', 'peças ficaram de fora: não estão na mesma linha'), 'warn', 5000);
}

// ---------------------------------------------------------------------------  what the buttons do

// The stretches of the whole streets that pass by the points (a point of a junction gives the streets that meet there)
// The stretches of keys as lines of points one after the other (a fork starts another line)
function chainsOf(keys) {
  const left = new Set(keys), out = [], deg = (id) => net.linksOf(id).filter(l => left.has(l.key)).length;
  while (left.size) {
    let start = null;
    for (const k of left) { const l = net.link(k); start = [l.a, l.b].find(id => deg(id) === 1) || start; if (start && deg(start) === 1) break; }
    if (!start) { const l = net.link(left.values().next().value); start = l.a; }
    const ids = [start];
    for (let at = start; ;) {
      const l = net.linksOf(at).find(x => left.has(x.key));
      if (!l) break;
      left.delete(l.key);
      at = net.from(l, at).to;
      ids.push(at);
      if (deg(at) > 1 && net.linksOf(at).length > 2) break;           // (a junction: the line ends there)
    }
    if (ids.length > 1) out.push(ids);
  }
  return out;
}
// A street that already has sidewalks beside it (the middle of its points has walking points at both sides, not far)
function hasWalks(ids) {
  const near = ids.filter((id, i) => {
    const n = net.node(id), m = net.node(ids[Math.min(ids.length - 1, i + 1)] === id ? ids[i - 1] : ids[i + 1]);
    if (!m) return false;
    const dx = m.x - n.x, dy = m.y - n.y, len = Math.hypot(dx, dy) || 1, sides = new Set();
    for (const p of net.nodesNear(n.x, n.y, 14, 'ped')) if (Math.abs(p.z - n.z) < 3) sides.add(Math.sign((p.x - n.x) * dy / len - (p.y - n.y) * dx / len));
    return sides.has(1) && sides.has(-1);
  });
  return near.length > ids.length / 2;
}
const streetsOf = (nodes) => [...new Set(nodes.flatMap(id => net.linksOf(id).flatMap(l => net.street(l.key).links)))];
const pickOnly = (nodes = [], links = []) => { sel.nodes.clear(); sel.links.clear(); nodes.forEach(id => net.node(id) && sel.nodes.add(id)); links.forEach(k => net.link(k) && sel.links.add(k)); refresh(); };
const ACTIONS = {
  del(nodes, links) {
    if (!nodes.length && !links.length) return;
    if (!change('Excluir do trânsito', () => {
      const ends = new Set();
      for (const k of links) { const l = net.link(k); if (l) { ends.add(l.a); ends.add(l.b); net.cut(k); } }
      for (const id of nodes) { for (const l of net.linksOf(id)) ends.add(net.from(l, id).to); net.removeNode(id); }
      for (const id of ends) if (net.node(id) && !net.linksOf(id).length) net.removeNode(id);       // (a point with nothing is of no use)
    })) return;
    pickOnly();
  },
  mend(nodes) {
    if (change('Tirar ponto da rua', () => nodes.map(id => net.dissolve(id)).some(Boolean))) pickOnly();
  },
  split(nodes, links) {
    const made = [];
    if (change('Inserir ponto na rua', () => { for (const k of links) { const id = net.split(k, 0.5); if (id) made.push(id); } settle(made); })) pickOnly(made);
  },
  join(nodes) {
    let why = '';
    const ok = change('Ligar pontos', () => {
      const [p, q] = nodes.map(id => net.node(id));
      if (p.type !== q.type) { why = 'Os pontos precisam ser do mesmo tipo: rua com rua, calçada com calçada, barco com barco'; return false; }
      const like = net.linksOf(p.id)[0] || net.linksOf(q.id)[0], twoWay = !like || (like.go && like.back), most = like ? Math.max(like.go, like.back) : 1;
      if (!net.connect(p.id, q.id, { go: most, back: twoWay ? most : 0, mid: like?.mid || 0 })) { why = 'Esses pontos já estão ligados, ou um deles já tem ruas demais'; return false; }
    });
    if (ok) pickOnly([], [keyOf(nodes[0], nodes[1])]); else if (why) toast(why, 'warn', 5000);
  },
  merge(nodes) {
    if (new Set(nodes.map(id => net.node(id).type)).size > 1) { toast('Os pontos precisam ser do mesmo tipo: rua com rua, calçada com calçada, barco com barco', 'warn', 5000); return; }
    if (new Set(nodes.flatMap(id => net.linksOf(id).map(l => net.from(l, id).to)).filter(id => !sel.nodes.has(id))).size > MAX_WAYS) { toast('O ponto ficaria com ruas demais', 'warn'); return; }
    const ns = nodes.map(id => net.node(id)), mid = (k) => ns.reduce((s, n) => s + n[k], 0) / ns.length, main = ns.reduce((a, b) => (net.linksOf(b.id).length > net.linksOf(a.id).length ? b : a));
    // a junction stays where it is and takes the others; ends meet in the middle
    if (change('Juntar pontos', () => net.merge([main.id, ...nodes.filter(id => id !== main.id)], net.linksOf(main.id).length > 2 ? null : { x: mid('x'), y: mid('y'), z: mid('z') }))) pickOnly([main.id]);
  },
  loose(nodes) { if (change('Separar ruas', () => { for (const id of nodes) net.separate(id); })) refresh(); },
  flip(nodes, links) {
    const keys = links.length ? links : streetsOf(nodes), same = keys.every(k => { const l = net.link(k); return l.go === l.back; });
    if (same) { toast('Esta rua tem as mesmas faixas nos dois sentidos: inverter não muda nada. Para ela ter uma mão só, escolha Nenhuma em Volta', 'warn', 7000); return; }
    if (change('Inverter o sentido', () => { for (const k of keys) { const l = net.link(k); net.patchLink(k, { go: l.back, back: l.go }); } })) refresh();
  },
  fit(nodes, links) { fitStreets(links.length ? links : streetsOf(nodes)); },
  async walks(nodes, links) {
    const keys = (links.length ? links : streetsOf(nodes)).filter(k => net.node(net.link(k).a).type === 'car');
    const chains = chainsOf(keys).filter(ids => !hasWalks(ids));
    if (!chains.length) { toast('Esta rua já tem calçada dos dois lados', 'warn'); return; }
    toast(t('Lendo o terreno em volta…'));
    await groundReady((g) => { for (const ids of chains) for (const id of ids) { const n = net.node(id); g(n.x, n.y, n.z); } });
    if (!on) return;
    const g = groundOf();
    if (change('Pôr calçadas dos dois lados', () => {
      for (const ids of chains) {
        const ls = ids.slice(1).map((id, i) => net.between(ids[i], id)), first = net.node(ids[0]);
        const walkAt = Math.round((Math.max(...ls.map(halfWidth)) + 2) * 2) / 2;
        const tips = [ids[0], ids[ids.length - 1]].map(id => ({ id, joined: net.linksOf(id).length > (id === ids[0] || id === ids[ids.length - 1] ? 1 : 2) }));
        net.addWalks(ids, tips, { walkAt, off: first.off, amount: first.amount }, g);
      }
    })) refresh();
  },
  'fit-all': () => fitStreets(everyStreet()),
  poles(nodes) {
    const uids = polesAt(nodes[0]).map(o => o.uid);
    if (!uids.length) return;
    closeTraffic();
    app.editor.select(uids);
    app.editor.focusSelection();
  },
  'fit-stop': () => { if (fitting) fitting.stop = true; },
  restore(nodes, links) {
    if (change('Voltar ao original', () => {
      for (const n of targets()) net.restore(n.id);
      for (const k of links) { const base = net.baseLinks.get(k); if (base) net.writeLink(k, { ...base }); }
    })) refresh();
  },
  street(nodes, links) { for (const k of links) for (const x of net.street(k).links) sel.links.add(x); redraw(); render(); },
  'go-on'(nodes) {
    const n = net.node(nodes[0]);
    opts.type = n.type;
    marks = [{ x: n.x, y: n.y, z: n.z, id: n.id }];
    setTab('new');
  },
  'undo-mark'() { marks.pop(); updateWay(); },
  clear() { marks = []; updateWay(); },
  create, pieces: usePieces,
  'file-open': () => openFile(),
  'file-save': () => saveFile(),
  'file-close': () => closeFile(),
  async reset() {
    if (readonly()) { blocked(); return; }
    if (!await showConfirm('Voltar todo o trânsito ao original do jogo? As ruas criadas e as mudanças do projeto saem. O Ctrl+Z traz tudo de volta.', { danger: true, confirmText: 'Voltar ao original' })) return;
    if (file) { change('Voltar ao original', () => { file.traffic = emptyTraffic(); sync(); }); refresh(); return; }
    project().traffic = emptyTraffic();
    project().touch('traffic', 'Voltar o trânsito ao original');
    pickOnly();
  },
};
const act = (a) => net && ACTIONS[a]?.([...sel.nodes], [...sel.links]);

// New points in the middle of a stretch go to the ground when it is close
function settle(ids) {
  const g = groundOf();
  for (const id of ids) {
    const n = net.node(id), z = n && nearGround(g, n);
    if (z !== null && z !== undefined) net.patchNode(id, { z });
  }
}

// The posts of the traffic lights of a junction, as the game has them: one for each street that comes into it, about 9 m before its middle on the
// right of who comes, facing the same way (the game shows on each post the light of the way it faces). They are objects of the project, made in
// the same step of undo as the light. Turning the light off takes away the ones made here
const POLE = 1350, POLE_TAG = 'traffic_light';
const POLES = [1350, 1283, 1315, 1284, 1351, 1352, 3855, 3516];                 // the posts of traffic lights of the game (the first: the one it uses most)
const polesAt = (id) => { const at = net.node(id); return project().objects.filter(o => o.comment === POLE_TAG && Math.hypot(o.x - at.x, o.y - at.y) < 30); };
let poleModel = POLE;
async function lightPoles(id, yes) {
  const p = project(), at = net.node(id), step = p.undoStack.at(-1);
  const old = polesAt(id), model = poleModel;
  const items = [];
  if (yes) {
    const ready = await app.models.getModel(model).catch(() => null), box = ready?.userData.box, g = groundOf();
    if (app.project !== p || !net.node(id)) return;
    const ways = net.linksOf(id);
    for (const l of ways) {
      const s = net.from(l, id), to = net.node(s.to);
      if (!s.back) continue;                                                       // (no lane comes in by it)
      const len = Math.hypot(to.x - at.x, to.y - at.y) || 1, dx = (to.x - at.x) / len, dy = (to.y - at.y) / len, tx = -dx, ty = -dy;
      const across = Math.max(0, ...ways.filter(o => o !== l).map(halfWidth)), ahead = Math.min(len * 0.8, across + 4), side = halfWidth(l) + 0.4;
      const x = at.x + dx * ahead + ty * side, y = at.y + dy * ahead - tx * side, z = g(x, y, at.z + 2) ?? at.z;
      items.push({ model, x, y, z: z - (box ? box.min.z : 0), rz: (Math.atan2(-tx, ty) * 180) / Math.PI, comment: POLE_TAG });
    }
  }
  const last = p.undoStack.at(-1);
  if (old.length) p.deleteItems('Alterar semáforo', old.map(o => o.uid));
  if (items.length) p.addItems('Alterar semáforo', 'objects', items);
  // (one step of undo with the light)
  if (step && p.undoStack.includes(step)) {
    for (const op of p.undoStack.splice(p.undoStack.lastIndexOf(last) + 1)) { step.before.push(...op.before); step.after.push(...op.after); }
    step._bytes = undefined;
  }
  if (on) render();                                                              // (the choice of their model)
}

// Another model for the posts of a junction: each one stays where it is (on the ground, as the new model has its base)
async function poleKind(id, model) {
  poleModel = model;
  const old = polesAt(id), was = new Map();
  for (const o of old) was.set(o.model, (await app.models.getModel(o.model).catch(() => null))?.userData.box?.min.z || 0);
  const box = (await app.models.getModel(model).catch(() => null))?.userData.box;
  if (!old.length || !net.node(id)) return;
  project().updateItems('Alterar semáforo', old.map(o => o.uid), (o) => { o.z += (was.get(o.model) || 0) - (box ? box.min.z : 0); o.model = model; });
  render();
}
// A property of the selection
function setProp(k, v) {
  if (k === 'pole') { poleKind([...sel.nodes][0], v); return; }
  if (k === 'light') {
    const id = [...sel.nodes][0], at = net.node(id);
    change('Alterar semáforo', () => {
      for (const l of [...net.linksOf(id)]) {
        const s = net.from(l, id), m = net.node(s.to);
        if (s.light > 0) continue;                 // (a stretch has one light, and this one has it at the other end)
        const phase = !v ? 0 : Math.abs(m.y - at.y) > Math.abs(m.x - at.x) ? 1 : 2;
        net.patchLink(l.key, { light: l.a === id ? -phase : phase });
      }
    }) && !file && lightPoles(id, !!v);
  } else if (k === 'go' || k === 'back' || k === 'mid') {
    let bad = false;
    change('Alterar as faixas', () => {
      for (const [key, from] of oriented()) {
        const l = net.link(key), s = { ...net.from(l, from), [k]: v };
        if (!s.go && !s.back) { bad = true; return false; }
        net.patchLink(key, { mid: s.mid, go: l.a === from ? s.go : s.back, back: l.a === from ? s.back : s.go });
      }
    });
    if (bad) toast('A rua precisa de pelo menos uma faixa. Para parar o trânsito aqui, marque "Sem trânsito"', 'warn', 5000);
  } else if (['x', 'y', 'z'].includes(k)) change('Mover ponto do trânsito', () => net.patchNode([...sel.nodes][0], { [k]: v }));
  else change('Alterar o trânsito', () => { for (const n of targets()) net.patchNode(n.id, { [k]: v }); });
  refresh();
}

// ---------------------------------------------------------------------------  the mouse and the keys

function bindMap() {
  const dom = app.vp.renderer.domElement;
  let wait = null;
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (!on || e.button !== 0 || e.target !== dom || !view) return;
    if (app.editor.clickHook !== own) { closeTraffic(); return; }                      // another tool took the clicks on the map
    // (the manipulator of an item selected with the panel open is the editor's)
    if (tab !== 'new' && app.editor.selection.length && app.editor.gizmoUnderPointer(e)) return;
    e.stopPropagation(); e.preventDefault();
    document.activeElement?.blur?.();
    if (tab === 'new') { mark(e); return; }
    const hit = pickAt(e), add = e.shiftKey || e.ctrlKey, twice = !!hit?.link && down?.link === hit.link && e.timeStamp - down.t < 400;
    down = hit?.link ? { link: hit.link, t: e.timeStamp } : null;
    if (hit?.link && e.altKey) {                   // Alt: a new point there, ready to be dragged
      let id = null;
      if (change('Inserir ponto na rua', () => { id = net.split(hit.link, hit.f); settle([id]); })) { select({ node: id }); startDrag(e, id); }
    } else if (hit?.node && !add) { if (!sel.nodes.has(hit.node)) select(hit); startDrag(e, hit.node); }
    else if (hit || !add) { select(hit, add, twice); if (!hit && !app.editor.pickItem(e)) app.editor.clearSelection(); }
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!on || !view) return;
    if (drag && !(e.buttons & 1)) endDrag();
    if (drag) e.stopPropagation();
    if (e.target !== dom || (e.buttons & 6)) return;
    const first = !wait;
    wait = e;
    if (first) requestAnimationFrame(() => {
      const ev = wait;
      wait = null;
      if (!on || !view) return;
      if (drag) { moveDrag(ev); return; }
      const hit = view.pick(ev, dom, Infinity, tab === 'new' ? opts.type : null);
      dom.style.cursor = tab === 'new' ? 'crosshair' : hit?.node ? 'move' : hit ? 'pointer' : '';
      if (!!hit !== !!hover) { hover = hit; info(); }
    });
  }, true);
  window.addEventListener('pointerup', (e) => { if (on && drag && e.button === 0) { e.stopPropagation(); endDrag(); } }, true);
  window.addEventListener('pointercancel', () => { if (drag) endDrag(); });
  window.addEventListener('keydown', (e) => {
    if (!on || !view || e.target.closest?.('input:not([type="checkbox"]), textarea, dialog') || document.querySelector('dialog[open]:not(.docked)')) return;
    // (an item of the project selected and nothing of the streets: its keys are the editor's)
    if (tab !== 'new' && !drag && app.editor.selection.length && !sel.nodes.size && !sel.links.size) { if (e.key !== 'Escape') return; app.editor.clearSelection(); e.stopPropagation(); e.preventDefault(); return; }
    const fresh = tab === 'new', a = { Delete: fresh ? 'undo-mark' : 'del', Backspace: fresh && 'undo-mark', Enter: fresh && !e.target.closest?.('button, select') && 'create' }[e.key];
    if (e.key === 'Escape') {
      if (drag) endDrag(true);
      else if (fresh && marks.length) act('clear');
      else if (!fresh && (sel.nodes.size || sel.links.size)) select(null);
      else closeTraffic();
    } else if (a) act(a); else return;
    e.stopPropagation(); e.preventDefault();
  }, true);
}
// Boats go only on the water, and streets and sidewalks only on land (a bridge over the water is land; less than half a metre of water, a beach or a
// puddle, too): the warning of a place where this kind does not go, or '' (also where the map is not loaded there)
function wrongPlace(type, p) {
  const b = pointBase(p.x, p.y, p.z + 0.5);
  if (!b || b.water === (type === 'boat')) return '';
  return type === 'boat' ? t('Rota de barco só na água: aí é terra.') : t('Ruas e calçadas só em terra: aí é água.');
}
const wrongOf = (type, list) => list.map(p => wrongPlace(type, p)).find(Boolean) || '';
function mark(e) {
  const m = placeOf(e), last = marks[marks.length - 1];
  if (!m) { toast('Não há superfície aí', 'warn'); return; }
  if (!m.id && !m.link && wrongPlace(opts.type, m)) { toast(wrongPlace(opts.type, m), 'warn', 5000); return; }
  if (last && Math.hypot(last.x - m.x, last.y - m.y) < 1) return;
  if (m.id && marks.slice(1).some(x => x.id === m.id)) return;
  marks.push(m);
  updateWay();
}

// The selected points go along the ground with the mouse, each one keeping the height it had over it
const over = (n, g) => { const z = nearGround(g, n, 1.5); return z === null ? 0 : n.z - z; };
function startDrag(e, id) {
  if (readonly() || foreign()) return;
  const at = groundAt(app.editor, app.vp.ndc(e), null, true), n = net.node(id), near = at && Math.hypot(at.x - n.x, at.y - n.y) < 6, ground = groundOf();
  drag = {
    id, x: e.clientX, y: e.clientY, moved: false, before: JSON.stringify(doc().traffic), dx: near ? n.x - at.x : 0, dy: near ? n.y - at.y : 0,
    nodes: [...sel.nodes].map(i => net.node(i)).filter(Boolean).map(p => ({ id: p.id, type: p.type, x: p.x, y: p.y, z: p.z, over: over(p, ground), last: p.z })),
  };
}
function moveDrag(e) {
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
  const main = drag.nodes.find(n => n.id === drag.id), g = groundAt(app.editor, app.vp.ndc(e), null, main.type !== 'boat');
  if (!g) return;
  if (!drag.moved && !doc().traffic.base) doc().traffic.base = net.print;
  drag.moved = true;
  const dx = g.x + drag.dx - main.x, dy = g.y + drag.dy - main.y, ground = groundOf();
  for (const n of drag.nodes) {
    // (on the ground the game has there: its collision, near the place under the mouse)
    const x = n.x + dx, y = n.y + dy, from = n === main ? g.z : n.last + 1, u = n.type === 'boat' ? (n === main ? g.z : null) : ground(x, y, from);
    if (u !== null && (n !== main || Math.abs(u - g.z) < 3)) n.last = u; else if (n === main) n.last = g.z;
    net.patchNode(n.id, { x, y, z: n.last + n.over });
    n.to = { x, y, z: n.last + n.over };
  }
  redraw();
}
function endDrag(cancel = false) {
  const d = drag;
  drag = null;
  if (!d?.moved) return;
  doc().traffic = JSON.parse(d.before);
  sync();
  const wrong = !cancel && d.nodes.map(n => n.to && wrongPlace(n.type, n.to)).find(Boolean);
  if (wrong) { toast(wrong + ' ' + t('O ponto voltou para onde estava.'), 'warn', 6000); cancel = true; }
  if (!cancel) change('Mover ponto do trânsito', () => { for (const n of d.nodes) net.patchNode(n.id, n.to); });
  refresh();
}

// ---------------------------------------------------------------------------  a file of points changed in place

// A file that is not one of the two kinds the editor knows
const notNodes = (path) => toast(t('{0} não é um arquivo de nós, como o NODES*.DAT do jogo.', String(path).split(/[\\/]/).pop()), 'warn', 6000);
const b64 = (bytes) => { let out = ''; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(out); };
async function openFile() {
  if (dirty() && !await showConfirm(t('Abrir outro arquivo sem salvar {0}? As mudanças nele se perdem.', file.name), { danger: true, confirmText: t('Abrir sem salvar') })) return;
  const r = await postJSON('/api/nodes_file/open', { title: t('Escolha um arquivo de nós') }).catch(() => null);
  if (!on || !r?.ok) { if (r?.path) notNodes(r.path); return; }
  const bytesOf = (data) => { const raw = atob(data), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); return bytes; };
  const read = (data) => parsePathNodes(bytesOf(data).buffer);
  const parsed = read(r.data), game = await trafficNet().catch(() => null);
  if (!game || !on) return;
  if (!parsed) { openGps(r, bytesOf(r.data)); return; }
  // its area: by the name (NODES54.DAT), else by where its points are
  const named = /nodes(\d+)\.dat$/i.exec(r.name), first = parsed.nodes[0], area = named && +named[1] < AREAS ? +named[1] : first ? areaAt(first.x / 8, first.y / 8) : 0;
  // the other files of points of the same folder are the areas next to it (the rest of the mod), saved with it
  const files = game.files.slice(), paths = { [area]: r.path };
  files[area] = parsed;
  for (const o of r.siblings || []) { const f = o.area !== area && read(o.data); if (f) { files[o.area] = f; paths[o.area] = o.path; } }
  const traffic = emptyTraffic();
  file = { path: r.path, name: r.name, area, paths, net: new TrafficNet(files), traffic, undo: [], redo: [], saved: JSON.stringify(traffic) };
  useNet();
  // the camera goes to the points of the file
  if (first) {
    const xs = parsed.nodes.map(n => n.x / 8), ys = parsed.nodes.map(n => n.y / 8), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const z = (parsed.nodes.reduce((s, n) => s + n.z / 8, 0) / parsed.nodes.length) || 20;
    app.vp.camera.position.set(cx, cy - 160, z + 140);
    app.vp.fly?.lookAt?.(new THREE.Vector3(cx, cy, z));
  }
  toast(t('{0} aberto: as mudanças vão para ele.', r.name), 'ok', 4500);
}
// A text file of points of the GPS plugins of SA-MP (formats/gpsNodes.js): the whole map in one file
function openGps(r, bytes) {
  const gps = bytes.length && bytes[0] < 128 ? parseGpsNodes(new TextDecoder().decode(bytes)) : null;
  if (!gps) { notNodes(r.path); return; }
  const made = gpsToFiles(gps);
  if (made.full.length) toast('Parte deste arquivo passa do máximo de trechos de rua que o jogo aceita numa região: essas regiões não aparecem para editar, mas continuam no arquivo como estão', 'warn', 8000);
  const traffic = emptyTraffic();
  file = { gps, ids: made.ids, loaded: made.loaded, path: r.path, name: r.name, area: -1, paths: {}, net: made.net, traffic, undo: [], redo: [], saved: JSON.stringify(traffic) };
  useNet();
  // the camera stays where it is when the file has points there; else it goes to the first one
  const c = app.vp.camera.position;
  if (!file.net.nodesNear(c.x, c.y, 600).length) {
    const n = gps.nodes.values().next().value;
    c.set(n.x, n.y - 160, n.z + 140);
    app.vp.fly?.lookAt?.(new THREE.Vector3(n.x, n.y, n.z));
  }
  toast(t('{0} aberto: as mudanças vão para ele.', r.name), 'ok', 4500);
}
async function saveFile() {
  if (!file) return;
  if (file.gps !== undefined) {
    const made = writeGpsNodes(file.net, file.gps, file.ids, file.loaded);
    const r = await postJSON('/api/nodes_file/save', { path: file.path, data: b64(new TextEncoder().encode(made.text)) }).catch(() => null);
    if (!r?.ok) { toast(t('Não consegui salvar {0}.', file.name), 'err', 6000); return; }
    file.saved = JSON.stringify(file.traffic);
    toast(t('Salvo em {0}. O arquivo de antes está em {1}.', file.name, r.backup), 'ok', 6000);
    render();
    return;
  }
  const made = file.net.compile(null);
  if (made.full.includes(file.area)) { toast('Não cabe: esta região do mapa já tem o máximo de trechos de rua que o jogo aceita. Use menos pontos ou tire ruas daqui', 'err', 6000); return; }
  // the file opened, and each file of the folder whose area changed with it (an area without a file there is left out)
  const areas = new Set([file.area, ...made.files.keys()]), out = [...areas].filter(a => !file.paths[a]);
  let saved = 0, last = null;
  for (const a of areas) {
    if (!file.paths[a]) continue;
    const r = await postJSON('/api/nodes_file/save', { path: file.paths[a], data: b64(made.files.get(a) || file.net.original(a)) }).catch(() => null);
    if (!r?.ok) { toast(t('Não consegui salvar {0}.', file.paths[a].split(/[\\/]/).pop()), 'err', 6000); return; }
    saved++; last = r;
  }
  file.saved = JSON.stringify(file.traffic);
  toast(saved > 1 ? t('Arquivos salvos: {0}. Os de antes estão ao lado deles, com .bak no fim.', saved) : t('Salvo em {0}. O arquivo de antes está em {1}.', file.name, last.backup), 'ok', 6000);
  if (out.length) toast(t('As áreas vizinhas {0} também mudaram, mas não há arquivos delas nesta pasta: ruas que passam de uma área para outra podem ficar soltas no jogo.', out.map(a => `NODES${a}.DAT`).join(', ')), 'warn', 9000);
  render();
}
async function closeFile() {
  if (!file) return;
  if (dirty() && !await showConfirm(t('Fechar {0} sem salvar? As mudanças nele se perdem.', file.name), { danger: true, confirmText: t('Fechar sem salvar') })) return;
  file = null;
  useNet();
}
// The network of the game or of the file in the map, from the start
function useNet() {
  net = file ? file.net : gameNet;
  if (!net) return;
  sync();
  sel.nodes.clear(); sel.links.clear(); marks = []; pts = []; hover = null;
  if (view) { const shown = view.shown; view.dispose(); view = new TrafficView(app.vp.scene, app.vp.camera, net); view.shown = shown; }
  if (preview) { setMoving(false); setMoving(true); }
  redraw(); render(); updateWay();
  app.emit('traffic-file');
}
// The steps of the file open, while the tool is open (null when the steps are the project's)
export const trafficFileSteps = () => (file && on ? { name: file.name, undo: file.undo.length, redo: file.redo.length } : null);
// Undo and redo of the file (its steps are not of the project): true when they were for it
export function trafficFileStep(redo) {
  if (!file || !on) return false;
  const from = redo ? file.redo : file.undo, to = redo ? file.undo : file.redo;
  if (!from.length) return true;
  to.push(JSON.stringify(file.traffic));
  file.traffic = JSON.parse(from.pop());
  sync(); refresh(); render();
  app.emit('traffic-file');
  toast(redo ? t('Refeito: {0}{1}', file.name, '') : t('Desfeito: {0}{1}', file.name, ''));
  return true;
}

// ---------------------------------------------------------------------------  panel

const keep = () => { if (view) store.set('traffic', { ...opts, tab, shown: view.shown, moving: !!preview }); };
const LIMITS = { mid: [0, 31, 0.5], walkAt: [2, 60, 0.5], x: [-4000, 4000, 1], y: [-4000, 4000, 1], z: [-4000, 4000, 0.5] };
const tip = (s) => (s ? ` title="${esc(s)}"` : '');
const field = (attr, k, v, label, title) => `<label class="field"${tip(title)}>${esc(label)}${numStep(`<input type="number" ${attr}="${k}" min="${LIMITS[k][0]}" max="${LIMITS[k][1]}" step="${LIMITS[k][2]}" value="${v ?? ''}">`)}</label>`;
const choice = (attr, k, v, label, list, title) => `<label class="field"${tip(title)}>${esc(label)}<select ${attr}="${k}">${v === null ? `<option value="" selected>${esc(t('Vários valores'))}</option>` : ''}${list.map(([x, n]) => `<option value="${x}"${x === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
const check = (attr, k, v, label, title) => `<label class="check"${tip(title)}><input type="checkbox" ${attr}="${k}"${v ? ' checked' : ''}${v === null ? ' data-mixed' : ''}> ${esc(label)}</label>`;
const button = (a, label, title, cls = '') => `<button type="button" class="btn small ${cls}" data-a="${a}"${tip(title)}>${esc(label)}</button>`;
const lanes = (v) => { const out = [[0, t('Nenhuma')], [1, t('1 faixa')], [2, t('2 faixas')], [3, t('3 faixas')]]; if (v > 3) out.push([v, String(v)]); return out; };
const amounts = (v) => { const out = [[15, t('Normal')], [7, t('Pouco')], [1, t('Quase nenhum')]]; if (v !== null && !out.some(o => o[0] === v)) out.push([v, t('{0} de {1}', v, 15)]); return out; };
const gpsFile = () => file?.gps !== undefined;     // (the GPS file keeps no traffic lights, parking or amount)
const amountField = (attr, v) => gpsFile() ? '' : choice(attr, 'amount', v, t('Quantidade de trânsito'), amounts(v), t('Quantos carros ou pessoas aparecem aqui'));
const midField = (attr, v) => field(attr, 'mid', v, t('Canteiro no meio (m)'), t('Espaço entre a ida e a volta. 0: só a pintura da rua'));
const ROAD = () => [
  ['highway', t('Via rápida'), t('Os carros andam mais rápido aqui')],
  !gpsFile() && ['parking', t('Vagas para estacionar'), t('Lugar onde os scripts do jogo deixam carros parados')],
  ['police', t('Bloqueio da polícia'), t('Lugar onde a polícia pode fechar a rua quando você é procurado. A lista do jogo tem 325 lugares: os novos tomam o lugar dos últimos')],
].filter(Boolean);

const dirty = () => !!file && JSON.stringify(file.traffic) !== file.saved;
const fileRow = () => (file
  ? `<div class="tf-file"><div class="bp-info">${esc(t('Arquivo: {0}', file.name))}${dirty() ? ` · ${esc(t('não salvo'))}` : ''}</div>
    <div class="bp-actions">${button('file-save', t('Salvar no arquivo'), t('Grava as mudanças em {0}. Na primeira vez, o arquivo de antes fica ao lado, com .bak no fim', file.name), dirty() ? 'primary' : '')}${button('file-close', t('Fechar o arquivo'), t('Volta às ruas do jogo, cujas mudanças vão para o mod'))}</div>
    <p class="bp-note">${esc(file.gps !== undefined ? t('As mudanças vão direto para este arquivo, não para o mod. Este formato não guarda semáforos, vagas nem a quantidade de trânsito.') : t('As mudanças vão direto para este arquivo, não para o mod. Os outros arquivos de nós da mesma pasta abrem junto, como as áreas vizinhas, e são salvos quando mudam.'))}</p></div>`
  : `<div class="bp-actions">${button('file-open', t('Abrir arquivo de nós'), t('Edita direto um arquivo de nós de outro mod: as mudanças são salvas nele, e não no mod do projeto'))}</div>`);

// What each colour drawn on the map means: the lines of the paths and the points (editor/trafficView.js gives the colours)
let legendOpen = false;
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
function legend() {
  const row = (kind, color, text) => `<li><i class="tf-${kind}" style="background:${hex(color)}"></i><span>${esc(text)}</span></li>`;
  const paths = [
    [COLORS.car, t('Rua')], [COLORS.highway, t('Via rápida')], [COLORS.ped, t('Calçada ou caminho a pé')], [COLORS.boat, t('Rota de barco')],
    [COLORS.off, t('Sem trânsito: o jogo não põe carros nem pessoas ali')], [COLORS.sel, t('Selecionado')],
    [COLORS.back, t('Selecionado, faixa no sentido contrário')], [COLORS.draw, t('Caminho sendo criado')],
  ];
  const points = [
    [COLORS.car, t('Ponto comum: a cor do seu caminho (rua, via rápida, calçada, barco ou sem trânsito)')],
    [NODE_COLORS.joint, t('Cruzamento: três trechos ou mais')], [NODE_COLORS.end, t('Ponta: liga só um trecho, ou nenhum')],
    [COLORS.fit, t('Ajustado à superfície, até voltar ao original')], [COLORS.sel, t('Selecionado')],
  ];
  return `<details class="tf-legend"${legendOpen ? ' open' : ''}><summary>${esc(t('Legenda das cores'))}</summary>
    <b>${esc(t('Caminhos'))}</b><ul>${paths.map(([c, x]) => row('line', c, x)).join('')}</ul>
    <b>${esc(t('Pontos'))}</b><ul>${points.map(([c, x]) => row('dot', c, x)).join('')}</ul></details>`;
}

const head = () => `<div class="bp-head"><svg><use href="#i-car"/></svg><b>${esc(t('Trânsito'))}</b>
    <button type="button" class="btn icon small" data-a="close" title="${esc(t('Fechar'))}" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></div>
  <div class="tf-shown">${[['car', t('Ruas')], ['ped', t('Calçadas')], ['boat', t('Barcos')]].map(([k, n]) => `<label class="check"><input type="checkbox" data-show="${k}"${(view?.shown || SHOWN)[k] ? ' checked' : ''}><i class="tf-${k}"></i>${esc(n)}</label>`).join('')}</div>
  <label class="check"${tip(t('Mostra alguns carros e pessoas andando pelas ruas perto da câmera'))}><input type="checkbox" data-moving${preview ? ' checked' : ''}> ${esc(t('Mostrar o movimento'))}</label>
  ${legend()}
  ${fileRow()}
  <div class="bp-tabs"><button type="button" class="chip${tab === 'sel' ? ' active' : ''}" data-tab="sel">${esc(t('Alterar'))}</button>
    <button type="button" class="chip${tab === 'new' ? ' active' : ''}" data-tab="new">${esc(t('Criar'))}</button></div>`;

function newPart() {
  const { type } = opts, car = type === 'car', ped = type === 'ped';
  return `${choice('data-o', 'type', type, t('O que criar'), [['car', t('Rua')], ['ped', t('Calçada ou caminho a pé')], ['boat', t('Rota de barco')]])}
    <div class="bp-fields">
    ${ped ? '' : choice('data-o', 'go', opts.go, t('Faixas na ida'), lanes(opts.go), t('Ida: na direção em que você marca os pontos')) + choice('data-o', 'back', opts.back, t('Faixas na volta'), lanes(opts.back), t('Nenhuma: rua de mão única'))}
    ${car ? midField('data-o', opts.mid) : ''}${car && opts.walk ? field('data-o', 'walkAt', walkAt(), t('Calçada a (m) do meio'), t('Do meio da rua até o meio da calçada')) : ''}
    ${amountField('data-o', opts.amount)}${choice('data-o', 'curve', opts.curve ? 1 : 0, t('Traçado'), [[1, t('Curvas suaves')], [0, t('Linhas retas')]])}</div>
    ${car ? check('data-o', 'walk', opts.walk, t('Calçada dos dois lados')) + ROAD().map(([k, n, h]) => check('data-o', k, opts[k], n, h)).join('') : ''}
    ${ped ? '' : check('data-o', 'cross', opts.cross, t('Fazer cruzamento com as ruas que atravessa'), t('Só nas que estão na mesma altura: por cima ou por baixo não vira cruzamento'))}
    <div class="bp-actions">${pieces.length ? button('pieces', t('Usar as peças selecionadas'), t('Faz a rua em cima das peças que estavam selecionadas no mapa quando esta janela abriu, como as do Montar')) : ''}${button('undo-mark', t('Tirar o último ponto'))}${button('clear', t('Limpar'))}</div>
    <div class="bp-info" data-info></div>
    <button type="button" class="btn primary" data-a="create">${esc(ped ? t('Criar calçada') : car ? t('Criar rua') : t('Criar rota'))}</button>
    <p class="bp-note">${esc(t('Clique no mapa para marcar a rua. Um clique em cima de uma rua que já existe liga as duas. Enter: criar. Botão direito: olhar.'))}</p>
    ${pieces.length ? '' : `<p class="bp-note">${esc(t('Para seguir peças de rua do projeto, selecione as peças antes de abrir esta janela.'))}</p>`}`;
}

const common = (list, f) => (list.length && list.every(x => f(x) === f(list[0])) ? f(list[0]) : null);
function selPart() {
  const { traffic } = doc(), nodes = [...sel.nodes].map(id => net.node(id)), links = [...sel.links].map(k => net.link(k)), changes = trafficCount(traffic);
  const foot = `<p class="bp-note">${esc(t('Clique em um ponto ou em um trecho. Duplo clique: a rua inteira. Shift: somar à seleção. Arraste um ponto para mover. Alt + clique em um trecho: ponto novo.'))}</p>
    <div class="bp-info">${esc(file ? (changes ? plural(changes, 'mudança neste arquivo', 'mudanças neste arquivo') : t('O arquivo está como foi aberto')) : changes ? plural(changes, 'mudança no trânsito neste projeto', 'mudanças no trânsito neste projeto') : t('O trânsito é o original do jogo'))}</div>
    ${foreign() ? `<p class="bp-note tf-warn">${esc(t('As ruas deste projeto foram feitas sobre outros arquivos de trânsito (de outro mod). Elas não podem ser mudadas nem exportadas aqui.'))}</p>` : ''}
    ${fitting && fitting.total > FIT_PART ? `<div class="bp-actions"><span class="bp-info" data-fitting>${esc(fitText())}</span>${button('fit-stop', t('Parar'))}</div>`
      : `<div class="bp-actions">${button('fit-all', t('Ajustar tudo à superfície'), t('Faz o mesmo que Ajustar à superfície em todos os caminhos: os do jogo, ou os do arquivo aberto. Os pontos ajustados ficam em destaque até voltarem ao original'))}${changes ? button('reset', t('Voltar tudo ao original')) : ''}</div>`}`;
  if (!nodes.length && !links.length) return foot;
  const all = targets(), type = common(all, n => n.type), car = type === 'car', way = oriented(), seen = links.map(l => net.from(l, way.get(l.key)));
  const what = [nodes.length ? plural(nodes.length, 'ponto', 'pontos') : '', links.length ? plural(links.length, 'trecho', 'trechos') : ''].filter(Boolean).join(', ');
  const len = links.reduce((s, l) => { const a = net.node(l.a), b = net.node(l.b); return s + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }, 0);
  const one = nodes.length === 1 && !links.length ? nodes[0] : null, ways = one ? net.linksOf(one.id).length : 0, road = links.length && (car || type === 'boat');
  const tick = ([k, n, h]) => check('data-p', k, common(all, x => x[k]), n, h);
  let html = `<div class="bp-info">${esc(what)}${len ? ` · ${num(len, 0)} m` : ''}</div><div class="bp-fields">
    ${road ? choice('data-p', 'go', common(seen, v => v.go), t('Ida (amarelo)'), lanes(common(seen, v => v.go))) + choice('data-p', 'back', common(seen, v => v.back), t('Volta (laranja)'), lanes(common(seen, v => v.back))) + (car ? midField('data-p', common(seen, v => v.mid)) : '') : ''}
    ${amountField('data-p', common(all, n => n.amount))}</div>
    ${tick(['off', t('Sem trânsito'), t('O jogo não põe carros nem pessoas aqui, como nas áreas fechadas do começo da história')])}${car ? ROAD().map(tick).join('') : ''}`;
  if (one && car && ways > 2 && !gpsFile()) html += check('data-p', 'light', net.linksOf(one.id).some(l => net.from(l, one.id).light < 0), t('Semáforo neste cruzamento'), file ? t('Os carros param no vermelho aqui') : t('Os carros param no vermelho aqui. Os postes do semáforo entram no projeto como objetos, que dá para mover ou apagar'));
  const poles = one && car && !file ? polesAt(one.id) : [];
  if (poles.length) {
    const gd = app.gd, now = poles[0].model, named = (id) => { const d = gd?.models.get(id); return `${d?.name || d?.model || id} (${id})`; };
    html += `<div class="bp-fields">${choice('data-p', 'pole', now, t('Modelo do semáforo'), POLES.map(id => [id, named(id)]), t('Troca os postes deste cruzamento por outro modelo do jogo'))}</div>
      <div class="bp-actions">${button('poles', t('Mover os postes'), t('Fecha o Trânsito e seleciona os postes deste cruzamento, para mover ou girar com o gizmo'))}</div>`;
  }
  if (one) html += `<div class="tf-xyz">${['x', 'y', 'z'].map(k => field('data-p', k, one[k], k.toUpperCase())).join('')}</div>`;
  const touched = all.some(n => n.id in traffic.nodes && !net.isNew(n.id)) || links.some(l => l.key in traffic.links && net.baseLinks.has(l.key)), only = !links.length;
  const b = [
    one && ways < MAX_WAYS && button('go-on', t('Continuar daqui'), t('Começa uma rua nova neste ponto')),
    only && nodes.length === 2 && button('join', t('Ligar os dois'), t('Cria um trecho entre os dois pontos')),
    only && nodes.length > 1 && button('merge', t('Juntar em um'), t('Os pontos viram um só, com todas as ruas deles')),
    nodes.some(n => net.canDissolve(n.id)) && button('mend', t('Tirar e emendar'), t('Tira o ponto, e a rua segue reta entre os vizinhos')),
    one && ways > 1 && button('loose', t('Separar as ruas'), t('Cada rua que chega aqui fica com a própria ponta')),
    links.length && button('street', t('Selecionar o caminho inteiro')),
    car && !links.some(l => net.node(l.a).type !== 'car') && (links.length || nodes.length) && button('walks', t('Pôr calçadas dos dois lados'), t('Cria as calçadas ao lado das ruas selecionadas, como em Calçada dos dois lados ao criar uma rua')), links.length && button('split', t('Inserir ponto no meio')),
    (road || (only && nodes.every(n => n.type !== 'ped' && net.linksOf(n.id).length))) && button('flip', t('Inverter o sentido'), only ? t('Inverte as ruas inteiras que passam pelos pontos') : ''),
    all.some(n => n.type !== 'boat') && button('fit', t('Ajustar à superfície'), t('Põe pontos onde o caminho entra na superfície ou passa por cima dela, como nas subidas, e leva à superfície os pontos que estão fora dela. Vale para os trechos selecionados, ou para os caminhos inteiros dos pontos')),
    touched && button('restore', t('Voltar ao original')), button('del', t('Excluir')),
  ];
  return `${html}<div class="bp-actions">${b.filter(Boolean).join('')}</div>${foot}`;
}

function render() {
  if (!panel || !on) return;
  const top = panel.scrollTop;
  panel.innerHTML = head() + (net && view ? (tab === 'new' ? newPart() : selPart()) : `<div class="bp-info">${esc(t('Lendo as ruas do jogo...'))}</div>`);
  $$('[data-mixed]', panel).forEach(c => { c.indeterminate = true; });
  panel.scrollTop = top;
  buttons(); info();
}
function buttons() {
  const set = (a, off) => { const b = $(`[data-a="${a}"]`, panel); if (b) b.disabled = off; };
  set('create', marks.length < 2); set('undo-mark', !marks.length); set('clear', !marks.length);
}
function info() {
  const el = tab === 'new' && $('[data-info]', panel);
  if (!el) return;
  if (hover) { el.textContent = t('Clique para ligar aqui'); return; }
  if (marks.length < 2) { el.textContent = marks.length ? t('Marque o próximo ponto') : t('Marque o começo da rua'); return; }
  const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y, p.z - pts[i - 1].z) : 0), 0), joined = [marks[0], marks[marks.length - 1]].filter(m => m.id || m.link).length;
  el.textContent = `${num(len, 0)} m · ${plural(pts.length, 'ponto', 'pontos')} · ${[t('nenhuma ponta liga em outra rua'), t('uma ponta liga em outra rua'), t('as duas pontas ligam em outras ruas')][joined]}`;
}
function setTab(name) {
  tab = name; hover = null;
  keep(); render(); updateWay();
}

function build() {
  panel = document.createElement('div');
  panel.className = 'builder-panel traffic-panel';
  panel.hidden = true;
  for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => e.stopPropagation());
  app.vp.renderer.domElement.parentElement.appendChild(panel);
  bindNumSteps(panel);
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a], [data-tab]');
    if (b?.dataset.tab) setTab(b.dataset.tab);
    else if (b?.dataset.a === 'close') closeTraffic();
    else if (b) act(b.dataset.a);
  });
  panel.addEventListener('toggle', (e) => { if (e.target.matches?.('.tf-legend')) legendOpen = e.target.open; }, true);
  panel.addEventListener('change', (e) => {
    const el = e.target, d = el.dataset;
    if (!view) return;
    if (d.show) { view.shown[d.show] = el.checked; if (preview) preview.shown = { ...view.shown }; keep(); redraw(); return; }
    if (d.moving !== undefined) { setMoving(el.checked); keep(); return; }
    const k = d.o || d.p, lim = LIMITS[k];
    if (!k) return;
    let v = el.type === 'checkbox' ? el.checked : k === 'type' ? el.value : parseFloat(String(el.value).replace(',', '.'));
    if (Number.isNaN(v)) { render(); return; }
    if (lim) v = Math.min(lim[1], Math.max(lim[0], v));
    if (d.p) { setProp(k, v); return; }
    if ((k === 'go' && !v && !opts.back) || (k === 'back' && !v && !opts.go)) { toast('A rua precisa de pelo menos uma faixa', 'warn'); render(); return; }
    opts[k] = k === 'curve' ? !!v : v;
    if (['go', 'back', 'mid'].includes(k)) opts.walkAt = 0;
    if (k === 'type') { for (const m of marks) { delete m.id; delete m.link; } joinEnds(); }
    keep(); render(); updateWay();
  });
}
function setMoving(yes) {
  if (yes) zonesBase();
  if (yes && !preview && view) { preview = new TrafficPreview(app.editor, net); preview.shown = { ...view.shown }; preview.density = zoneDensity; }
  else if (!yes && preview) { preview.dispose(); preview = null; }
  app.vp.requestRender();
}

export async function openTraffic() {
  if (on) return;
  if (!panel) { build(); bindMap(); app.vp.onFrame((dt) => { if (on && view) { if (view.tick()) app.vp.requestRender(); preview?.tick(dt); } }); }
  const ed = app.editor, saved = store.get('traffic', {});
  stopMeasure(); closeBuilder(); closeBrush(); closeWater(); app.emit('map-tool', 'traffic');
  pieces = ed.selectedObjects().map(s => s.item);
  ed.cancelPlacing(); ed.clearSelection();
  opts = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) opts[k] = saved[k];
  if (!opts.go && !opts.back) opts.go = 1;
  on = true; marks = []; pts = []; hover = null;
  openScope('traffic', { local: { undo: () => (tab === 'new' && marks.length ? DRAFT : 0), redo: () => 0, step: () => act('undo-mark') } });
  tab = pieces.length || saved.tab === 'new' ? 'new' : 'sel';
  prevHook = ed.clickHook;
  // (a click does not select objects meanwhile. Left behind by another tool that took the clicks and gives them back later, it gives the click back too)
  const hook = own = ed.clickHook = () => { if (on && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  panel.hidden = false;
  $('#btnTraffic')?.setAttribute('aria-pressed', 'true');
  render();
  const mine = opening = {};
  const got = await trafficNet().catch((err) => { console.warn('traffic', err); return null; });
  if (!on || opening !== mine) return;
  if (!got) { toast('Não consegui ler as ruas do jogo: faltam os arquivos NODES no gta3.img', 'err', 6000); closeTraffic(); return; }
  view = new TrafficView(app.vp.scene, app.vp.camera, net);
  view.shown = { ...SHOWN, ...saved.shown };
  if (saved.moving !== false) setMoving(true);
  if (foreign()) tab = 'sel';                     // (where it says why nothing can be changed, and has the way out)
  redraw(); render();
  if (file) app.emit('traffic-file');
}

// From the Diagnosis: the tool open on the project's streets, the point selected (drawn over everything) and the camera near it. false when
// it cannot be shown so (another mod's file of nodes is open, or the point is gone)
export async function showTrafficPoint(id) {
  await openTraffic();
  const n = on && net && !file ? net.node(id) : null;
  if (!n) return false;
  const p = new THREE.Vector3(n.x, n.y, n.z);
  app.editor.focusBox(new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(6, 6, 4)));
  if (view && !view.shown[n.type]) { view.shown[n.type] = true; if (preview) preview.shown = { ...view.shown }; keep(); }
  tab = 'sel';
  pickOnly([id]);
  view?.flash(id);
  app.vp.requestRender();
  return true;
}

export function closeTraffic() {
  if (!on) return;
  if (drag) endDrag();
  keep();
  on = false; opening = null;
  closeScope('traffic');
  setMoving(false);
  view?.dispose(); view = null;
  sel.nodes.clear(); sel.links.clear(); marks = []; pts = []; pieces = [];
  app.vp.renderer.domElement.style.cursor = '';
  if (app.editor.clickHook === own) app.editor.clickHook = prevHook;
  own = prevHook = null;
  panel.hidden = true;
  $('#btnTraffic')?.setAttribute('aria-pressed', 'false');
  app.vp.requestRender();
  if (file) app.emit('traffic-file');
}

export function setupTraffic() {
  $('#btnTraffic')?.addEventListener('click', () => (on ? closeTraffic() : openTraffic()));
  app.editor.on('placing', () => { if (on && app.editor.placing) closeTraffic(); });
  app.on('map-tool', (who) => { if (who === 'door' || who === 'walk') closeTraffic(); });
  app.on('project-closing', () => { if (drag) endDrag(true); closeTraffic(); });        // (what was being dragged does not go into the next project)
  app.on('game-data', closeTraffic);
  app.on('project-change', (ch) => { if (on && !drag && ['extras', 'undo', 'redo'].includes(ch?.type)) refresh(); });
}
export const trafficOpen = () => on;
