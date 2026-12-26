// SPDX-License-Identifier: MPL-2.0
// Demolish: many buildings of the map taken away at once. The brush removes the ones inside its circle as the mouse is dragged, and shows them in red
// before; the box and the loop select the ones they surround, to look at before removing them (a click with Ctrl takes one out). The terrain stays unless
// the user says otherwise, and one category can be the only one touched. In Singleplayer the vegetation the game makes on the ground may go too. With the
// panel closed, Ctrl + Alt + drag is the same loop. Each stroke, and each removal, is one step of undo. Which buildings are where is in
// editor/mapArea.js; the lines of the script they become, in editor/removals.js; the faces of the ground with vegetation, in world/vegetation.js.
import * as THREE from 'three';
import { app, $, $$, esc, plural, store, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { groundUnder, groundAt } from '../editor/groundFollow.js';
import { isShown } from '../editor/viewport.js';
import { inLoop, inCircle, vegInLoop, buildingAt, isGroundInst, splitGround, sameFile, hasBox } from '../editor/mapArea.js';
import { removalLines, REMOVE_MAX } from '../editor/removals.js';
import { objectCategory, OBJECT_CATEGORIES } from '../world/categories.js';
import { stopMeasure, screenLoop } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeBrush } from './brush.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { openScope, closeScope } from '../editor/undoScope.js';
import { GroundRing, onViewMoved } from './groundRing.js';

const RADIUS = [1, 200];
const GONE = 5;                                   // the layer of what the stroke took: the camera does not draw it, and the mouse does not go through it
const ring = new GroundRing();
let panel = null, on = false, own = null, prevHook = null, reading = false;
let opts = null;                                  // { mode: 'brush' | 'box' | 'loop', radius, keep, veg, cat }
let at = null, mouse = null;                      // where the mouse is on the map, and the event that said it
let stroke = null;                                // the brush: { gone: Map index -> inst, wait: the ones whose collision is being read, ground, veg: Map face -> its vegetation, vegWait: the places where it is being read }
let drag = null;                                  // the box or the loop being drawn: { x, y, points, active }

const num = (v) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: 1 });
const load = () => (opts ||= { mode: 'brush', radius: 15, keep: true, veg: false, ...store.get('demolish', {}), cat: '' });
const keep = () => store.set('demolish', { mode: opts.mode, radius: opts.radius, keep: opts.keep, veg: opts.veg });
const fits = (inst) => !opts.cat || objectCategory(inst.def) === opts.cat;
const vegToo = () => opts.veg && app.editor.vegRemovable() && !!app.vegetation;                  // (the client of Multiplayer draws none)
// The patches of vegetation without the ones that go with their piece of ground. gone: has(index of a building)
const staying = (veg, gone) => veg.filter(v => !v.of.every(i => gone.has(i)));
const patches = (n) => plural(n, 'trecho de vegetação', 'trechos de vegetação');

// ---------------------------------------------------------------------------  box and loop

// Selects the buildings inside a loop drawn on the map view (points in px). add: together with the ones already selected
export function selectMapArea(poly, add = false) {
  load();
  return choose(inLoop(app.editor, poly).filter(fits), add, vegToo() ? vegInLoop(app.editor, poly) : null);
}

// Selects the buildings of a file of the map
export function selectFile(ipl) { load(); return choose(sameFile(app.editor, ipl)); }

// Selects these buildings, without the terrain when it is to be kept (the inspector then offers it). plants: the vegetation there, still being read
async function choose(found, add = false, plants = null) {
  const ed = app.editor, project = app.project, was = add ? ed.worldSelection : [], wasVeg = add ? ed.vegSelection : [];
  reading = true; info();
  const { rest, ground } = opts.keep ? await splitGround(ed, found) : { rest: found, ground: [] };
  const taken = new Map([...was, ...rest].map(i => [i.index, i])), veg = staying(await plants || [], taken);
  reading = false;
  if (app.project !== project) return;
  if (!rest.length && !veg.length) toast(ground.length ? 'Aqui só há peças do terreno, e a opção "Manter o terreno" da ferramenta Demolir está ligada' : 'Nenhum objeto do mapa nesta área', 'warn', 4500);
  const allVeg = [...new Map([...wasVeg, ...veg].map(v => [v.selId, v])).values()];
  if (taken.size) ed.selectWorld([...taken.values()], false, ground, allVeg); else if (allVeg.length) ed.selectVeg(allVeg); else if (!add) ed.clearSelection();
  info();
}

// What was removed: n buildings and veg patches of vegetation
export function removedToast(n, veg = 0) {
  if (n && veg) toast(t('Removidos: {0} e {1}. Para desfazer, use Ctrl+Z.', plural(n, 'objeto do mapa', 'objetos do mapa'), patches(veg)));
  else if (veg) toast(plural(veg, 'trecho de vegetação removido. Para desfazer, use Ctrl+Z.', 'trechos de vegetação removidos. Para desfazer, use Ctrl+Z.'));
  else toast(n === 1 ? 'Prédio removido. Para desfazer, use Ctrl+Z.' : `${num(n)} prédios removidos. Para desfazer, use Ctrl+Z.`);
}

const inView = (e) => { const r = app.vp.renderer.domElement.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

function dragTo(e) {
  const [x, y] = inView(e);
  if (!drag.active && Math.hypot(x - drag.x, y - drag.y) <= 6) return;
  drag.active = true;
  if (opts.mode === 'box') drag.points = [[drag.x, drag.y], [x, drag.y], [x, y], [drag.x, y]];
  else { const last = drag.points[drag.points.length - 1]; if (Math.hypot(x - last[0], y - last[1]) >= 3) drag.points.push([x, y]); }
  screenLoop(drag.points);
}

function dragEnd(e) {
  const d = drag, add = e.shiftKey || e.ctrlKey || e.metaKey;
  drag = null;
  screenLoop(null);
  if (d.active) { if (d.points.length > 2) selectMapArea(d.points, add); return; }
  const hit = app.vp.raycast(app.vp.ndc(e), [app.streamer.root]), inst = hit && buildingAt(app.editor, hit.object.userData.instance, hit.point);
  if (inst) app.editor.selectWorld([inst], add, [], add ? app.editor.vegSelection : null); else if (!add) app.editor.clearSelection();
}

// ---------------------------------------------------------------------------  brush

// (from far away what is seen of a building is its LOD, which goes with it)
const layer = (inst, n) => { for (const i of [inst, app.editor.removeLodToo && inst.lodRef]) if (i) app.streamer.shown.get(i.index)?.traverse(o => o.layers.set(n)); };

// Where the mouse is on the map: { x, y, z of the ground there, inst: the building under it }. What the stroke already took still stops the mouse:
// otherwise, dragging over a street, each building gone would show the next one behind it, all the way to the horizon
function aim(e) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  rc.far = Math.max(1500, app.vp.camera.far);
  rc.layers.enable(GONE);
  const hit = rc.intersectObjects([app.streamer.root], true).find(h => isShown(h.object) && !h.object.userData.noPick);
  if (!hit) return groundAt(app.editor, app.vp.ndc(e));
  const { x, y, z } = hit.point;
  return { x, y, z: groundUnder(app.editor, x, y, z + 0.5)?.z ?? z, inst: buildingAt(app.editor, hit.object.userData.instance, hit.point) };
}

// What the brush takes in a place: { take: buildings, wait: buildings that may be ground, ground: how many are, veg: vegetation, vegWait: some of it is
// still being read }
const plantsIn = (place, radius) => app.vegetation.inCircle(place.x, place.y, place.z, radius, radius * 1.5 + 20);
function under(place) {
  const ed = app.editor, st = app.streamer, found = new Map(inCircle(ed, place, opts.radius).map(i => [i.index, i])), out = { take: [], wait: [], ground: 0, veg: [], vegWait: false };
  const top = place.inst;
  if (top && !st.hidden.has(top.index)) found.set(top.index, top);
  for (const inst of found.values()) {
    if (!fits(inst)) continue;
    const ground = opts.keep && isGroundInst(ed, inst);
    if (ground === undefined) out.wait.push(inst); else if (ground) out.ground++; else out.take.push(inst);
  }
  if (vegToo()) { const veg = plantsIn(place, opts.radius); out.veg = veg.list; out.vegWait = veg.wait; }
  return out;
}

// What a press would take now, in red on the map: { buildings, patches of vegetation }
const TRIES = 40;                                 // times it looks again for what is still being read (a model may never come)
let later = 0, tries = 0, last = null;
function preview() {
  clearTimeout(later);
  if (!on || !at || stroke || reading || opts.mode !== 'brush') { app.editor.redMarks.hide(); return null; }
  const ed = app.editor, st = app.streamer, got = under(at), things = new Map();
  for (const of of got.take) {
    things.set(of.index, { key: of.index, obj: st.shown.get(of.index) || null, of });
    const far = ed.removeLodToo && of.lodRef, obj = far && st.shown.get(far.index);              // (what is seen from far away goes with it)
    if (obj) things.set(far.index, { key: far.index, obj, of: far });
  }
  const veg = staying(got.veg, new Set(got.take.map(i => i.index)));
  ed.redMarks.show([...things.values()], veg);
  if (last !== at) { last = at; tries = 0; }
  if (tries++ < TRIES && (got.wait.length || got.vegWait || got.take.some(i => !hasBox(ed, i)))) later = setTimeout(info, 120);
  return { take: got.take.length, veg: veg.length };
}

function dab(place) {
  // the mouse went far at once: the way between the two places counts too
  const from = stroke.last || place, way = Math.hypot(place.x - from.x, place.y - from.y), n = Math.min(12, Math.max(1, Math.ceil(way / (opts.radius * 0.7))));
  for (let i = 1; i <= n; i++) {
    const k = i / n, here = i === n ? place : { x: from.x + (place.x - from.x) * k, y: from.y + (place.y - from.y) * k, z: from.z + (place.z - from.z) * k };
    const got = under(here);
    for (const inst of got.take) stroke.gone.set(inst.index, inst);
    for (const inst of got.wait) stroke.wait.set(inst.index, inst);
    stroke.ground += got.ground;
    for (const v of got.veg) stroke.veg.set(v.triKey, v);
    if (got.vegWait) stroke.vegWait.push({ ...here, radius: opts.radius });
    if (got.veg.length) app.vegetation.setStroke(stroke.veg);                          // (it leaves the map at once, and the next places do not find it again)
  }
  stroke.last = place;
  for (const inst of stroke.gone.values()) layer(inst, GONE);                         // (again for the ones that came to the screen meanwhile)
  app.vp.requestRender();
  info();
}

async function finish(drop = false) {
  const s = stroke, ed = app.editor, project = app.project;
  stroke = null;
  if (!s) return;
  if (!drop && (s.wait.size || s.vegWait.length)) {
    reading = true; info();
    for (const inst of (await splitGround(ed, [...s.wait.values()])).rest) s.gone.set(inst.index, inst);
    for (const place of s.vegWait) {
      await app.vegetation.read(app.vegetation.piecesNear(place.x, place.y, place.z, place.radius));
      for (const v of plantsIn(place, place.radius).list) s.veg.set(v.triKey, v);
    }
    reading = false;
  }
  for (const inst of s.gone.values()) layer(inst, 0);
  app.vegetation?.setStroke(null);
  if (!drop && app.project === project) {
    const veg = staying([...s.veg.values()], s.gone);
    if (s.gone.size || veg.length) removedToast(s.gone.size, ed.removeWorld([...s.gone.values()], veg));
    else toast(s.ground ? 'Aqui só há peças do terreno, e a opção "Manter o terreno" da ferramenta Demolir está ligada' : 'Nenhum objeto do mapa neste raio', 'warn', 4500);
  }
  app.vp.requestRender();
  info();
}

function drawRing() { if (on && at && opts.mode === 'brush') ring.show(at, opts.radius, 0xff5555); else ring.hide(); }

// ---------------------------------------------------------------------------  mouse

function bindMouse() {
  const dom = app.vp.renderer.domElement;
  let wait = null;
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (!on || e.button !== 0 || e.target !== dom) return;
    if (app.editor.clickHook !== own) { closeDemolish(); return; }                     // another tool took the clicks on the map
    e.stopPropagation(); e.preventDefault();
    if (stroke || drag || reading) return;
    if (opts.mode !== 'brush') { const [x, y] = inView(e); drag = { x, y, points: [[x, y]], active: false }; return; }
    const place = aim(e);
    if (place) { at = place; stroke = { gone: new Map(), wait: new Map(), ground: 0, veg: new Map(), vegWait: [], last: null }; preview(); dab(place); }
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!on) return;
    if (drag) { e.stopPropagation(); if (e.buttons & 1) dragTo(e); else dragEnd(e); return; }
    if (stroke && !(e.buttons & 1)) finish();                                         // (let go where the map did not hear it)
    if (opts.mode !== 'brush') return;
    if (e.target !== dom && !stroke) { if (at || mouse) { at = mouse = null; drawRing(); info(); } return; }
    if (stroke) e.stopPropagation();
    if (e.buttons & 6) return;                                                         // the camera is turning
    const first = !wait;
    wait = e;
    if (first) requestAnimationFrame(() => {
      const ev = wait; wait = null;
      if (!on || opts.mode !== 'brush') return;
      at = aim(mouse = ev);
      if (at && stroke) dab(at); else info();
      drawRing();
    });
  }, true);
  onViewMoved(() => on && mouse && !stroke && opts.mode === 'brush', () => { at = aim(mouse); info(); drawRing(); });
  window.addEventListener('pointerup', (e) => {
    if (!on || e.button !== 0 || !(stroke || drag)) return;
    e.stopPropagation();
    if (drag) dragEnd(e); else finish();
  }, true);
  window.addEventListener('pointercancel', () => { if (drag) { drag = null; screenLoop(null); } if (stroke) finish(); });
  // Alt + wheel: the size of the circle
  dom.parentElement.addEventListener('wheel', (e) => {
    if (!on || !e.altKey || opts.mode !== 'brush') return;
    e.stopPropagation(); e.preventDefault();
    setRadius(Math.round(opts.radius * (e.deltaY < 0 ? 1.15 : 1 / 1.15) * 10) / 10);
  }, { capture: true, passive: false });
}

// ---------------------------------------------------------------------------  panel

function setRadius(v) {
  opts.radius = Math.min(RADIUS[1], Math.max(RADIUS[0], v));
  keep();
  $('[data-radius]', panel).value = opts.radius;
  drawRing(); info();
}

// What is there now, and how many removals the project has
function info() {
  if (!on || !panel) return;
  const chosen = app.editor.worldSelection.length, go = $('[data-b="remove"]', panel), brush = opts.mode === 'brush', here = preview();
  let now, veg = brush ? 0 : new Set(app.editor.vegSelection.map(v => v.triKey)).size;
  if (reading) now = t('Lendo o mapa');
  else if (!brush) now = chosen || !veg ? (chosen ? plural(chosen, 'objeto selecionado', 'objetos selecionados') : t('Nenhum objeto selecionado')) : '';
  else if (stroke) { now = plural(stroke.gone.size, 'objeto neste traço', 'objetos neste traço'); veg = stroke.veg.size; }
  else if (here) { now = plural(here.take, 'objeto neste raio', 'objetos neste raio'); veg = here.veg; }
  else now = t('Passe o mouse no mapa');
  $('[data-now]', panel).textContent = [now, veg && !reading && patches(veg)].filter(Boolean).join(' · ');
  go.hidden = brush;
  go.disabled = !(chosen || veg) || reading;
  go.textContent = veg ? (!chosen ? t('Remover a vegetação') : chosen > 1 ? t('Remover {0} objetos e a vegetação', num(chosen)) : t('Remover o objeto e a vegetação'))
    : chosen > 1 ? t('Remover {0} objetos', num(chosen)) : t('Remover do mapa');
}

function total() {
  if (!on || !panel) return;
  const all = app.project?.removed.length || 0, el = $('[data-total]', panel), mp = app.project?.mode !== 'sp', lines = mp ? removalLines(app.project).length : 0;
  el.textContent = t('Objetos removidos no projeto: {0}', num(all));
  if (!mp) return;
  const row = $('[data-lines]', panel);
  row.textContent = t('Linhas de remoção no projeto: {0} de {1} que cada jogador aceita', num(lines), num(REMOVE_MAX));
  row.classList.toggle('warn', lines > REMOVE_MAX);
  $('[data-join]', panel).checked = app.project.joinRemovals;                          // (an undo changes it too)
}

function setMode(mode) {
  if (stroke || drag) return;
  opts.mode = mode;
  keep();
  $$('[data-mode]', panel).forEach(b => { b.classList.toggle('active', b.dataset.mode === mode); b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); });
  $('[data-size]', panel).hidden = mode !== 'brush';
  $$('[data-tip]', panel).forEach(p => { p.hidden = (p.dataset.tip === 'brush') !== (mode === 'brush'); });
  if (mode === 'brush') app.editor.clearSelection();
  drawRing(); info();
}

function build() {
  panel = document.createElement('div');
  panel.className = 'builder-panel demolish-panel';
  panel.hidden = true;
  for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => e.stopPropagation());
  app.vp.renderer.domElement.parentElement.appendChild(panel);
  bindNumSteps(panel);
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-b], [data-mode]');
    if (!b) return;
    if (b.dataset.mode) setMode(b.dataset.mode);
    else if (b.dataset.b === 'close') closeDemolish();
    else if (b.dataset.b === 'remove') {
      const { n, veg } = app.editor.removeWorldSelection();
      if (n || veg) removedToast(n, veg);
    }
  });
  panel.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.radius !== undefined) { const v = parseFloat(String(el.value).replace(',', '.')); setRadius(Number.isFinite(v) ? v : opts.radius); }
    else if (el.dataset.cat !== undefined) { opts.cat = el.value; info(); }
    else if (el.dataset.keep !== undefined) { opts.keep = el.checked; keep(); info(); }
    else if (el.dataset.join !== undefined) { app.project.joinRemovals = el.checked; app.project.touch('joinRemovals'); }
    else if (el.dataset.veg !== undefined) { opts.veg = el.checked; keep(); info(); }
  });
}

// (made again each time it opens, in the language of the editor)
function render() {
  const mode = (id, label, title) => `<button type="button" class="chip" data-mode="${id}" title="${esc(title)}">${esc(label)}</button>`;
  panel.innerHTML = `
    <div class="bp-head"><svg><use href="#i-demolish"/></svg><b>${esc(t('Demolir'))}</b>
      <button type="button" class="btn icon small" data-b="close" title="${esc(t('Fechar'))}" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></div>
    <div class="bp-tabs dm-modes">${mode('brush', t('Pincel'), t('Remove os objetos do mapa dentro do círculo, enquanto você arrasta'))}${mode('box', t('Caixa'), t('Seleciona os objetos do mapa dentro de um retângulo'))}${mode('loop', t('Laço'), t('Seleciona os objetos do mapa cercados à mão livre'))}</div>
    <label class="field" data-size>${esc(t('Raio do pincel (m)'))}${numStep(`<input type="number" data-radius min="${RADIUS[0]}" max="${RADIUS[1]}" step="1" value="${opts.radius}">`)}</label>
    <label class="field">${esc(t('O que remover'))}<select data-cat><option value="">${esc(t('Todas as categorias'))}</option>${OBJECT_CATEGORIES.filter(used).map(c => `<option value="${esc(c)}">${esc(t(c))}</option>`).join('')}</select></label>
    <label class="check" title="${esc(t('Deixa no lugar as peças de chão: terra, ruas, calçadas, pistas e pontes'))}"><input type="checkbox" data-keep${opts.keep ? ' checked' : ''}> ${esc(t('Manter o terreno'))}</label>
    ${app.project.mode !== 'sp' ? `<label class="check" title="${esc(t('Uma linha de RemoveBuildingForPlayer com um raio maior tira todos os objetos do mesmo modelo que você removeu, e nunca um que ficou no mapa. Desligado, cada objeto removido tem a sua linha.'))}"><input type="checkbox" data-join${app.project.joinRemovals ? ' checked' : ''}> ${esc(t('Remover modelos iguais por raio'))}</label>` : ''}
    ${app.editor.vegRemovable() ? `<label class="check" title="${esc(t('Tira também a grama, os arbustos e as pedras que o jogo cria sozinho sobre o chão (vegetação procedural)'))}"><input type="checkbox" data-veg${opts.veg ? ' checked' : ''}> ${esc(t('Remover a vegetação do terreno'))}</label>` : ''}
    <div class="bp-info" data-now></div>
    <button type="button" class="btn small danger" data-b="remove" hidden></button>
    <div class="bp-info" data-total></div>
    ${app.project.mode !== 'sp' ? '<div class="bp-info" data-lines></div>' : ''}
    <p class="bp-note" data-tip="brush">${esc(t('Arraste no mapa para remover. Alt + roda do mouse: raio. Ctrl+Z desfaz o traço inteiro. Esc: fechar.'))}</p>
    <p class="bp-note" data-tip="area">${esc(t('Arraste no mapa para selecionar. Shift + arrastar soma à seleção. Ctrl + clique tira ou põe um objeto. Delete remove os selecionados. Esc: fechar.'))}</p>`;
  setMode(opts.mode);
  total();
}

// The categories the map of the game has (the LODs go with their buildings)
let categories = null;
function used(c) {
  if (categories?.of !== app.gd.instances) categories = { of: app.gd.instances, set: new Set([...new Set(app.gd.instances.filter(i => !i.isLod).map(i => i.def))].map(objectCategory)) };
  return categories.set.has(c) && !c.startsWith('LOD');
}

export function openDemolish() {
  if (on) return;
  load();
  if (!panel) { build(); bindMouse(); }
  const ed = app.editor;
  stopMeasure(); closeBuilder(); closeBrush(); closeTraffic(); closeWater(); app.emit('map-tool', 'demolish');
  ed.cancelPlacing();
  if (ed.selection.length || ed.vegSelection.length || opts.mode === 'brush') ed.clearSelection();
  on = true;
  openScope('demolish');
  prevHook = ed.clickHook;
  // (a click does not select objects meanwhile. Left behind by another tool that took the clicks and gives them back later, it gives the click back too)
  const hook = own = ed.clickHook = () => { if (on && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  panel.hidden = false;
  render();
  $('#btnDemolish')?.setAttribute('aria-pressed', 'true');
}

export function closeDemolish() {
  if (!on) return;
  finish();
  if (drag) { drag = null; screenLoop(null); }
  on = false; at = mouse = null;
  preview();
  app.vegetation?.letGo();
  opts.cat = '';
  closeScope('demolish');
  if (app.editor.clickHook === own) app.editor.clickHook = prevHook;
  own = prevHook = null;
  drawRing();
  panel.hidden = true;
  $('#btnDemolish')?.setAttribute('aria-pressed', 'false');
  app.vp.requestRender();
}

export function setupDemolish() {
  $('#btnDemolish')?.addEventListener('click', () => (on ? closeDemolish() : openDemolish()));
  // another tool takes the map: this one gives way
  app.editor.on('placing', () => { if (on && app.editor.placing) closeDemolish(); });
  app.on('map-tool', (who) => { if (who !== 'demolish') closeDemolish(); });
  app.on('project-closing', () => { finish(true); closeDemolish(); });                // (a stroke that was being made does not go into the next project)
  app.on('project-change', () => { tries = 0; total(); queueMicrotask(info); });       // (after the map has taken the change: what is hidden, the vegetation)
  app.editor.on('selection', info);
}
export const demolishOpen = () => on;
// Esc while a box or a loop is being drawn gives it up; otherwise it closes the panel
export function demolishEsc() { if (drag) { drag = null; screenLoop(null); } else closeDemolish(); }
