// SPDX-License-Identifier: MPL-2.0
// The object brush: a mix of objects (trees, rocks, bushes...) painted on the ground by dragging the mouse, keeping a distance between them (the math is
// in editor/scatter.js). What it paints is marked in the project, so the eraser (Shift) takes away what was painted, whatever the mix is now; or the objects of
// the models of the mix, painted or not. While its panel is open a click on the catalog puts the object in the mix, and the mixes can be saved. Each stroke
// is one step of undo.
import * as THREE from 'three';
import { app, $, $$, esc, plural, store, toast, showPrompt } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { Stroke } from '../editor/scatter.js';
import { groundAt, groundUnder } from '../editor/groundFollow.js';
import { mpLimits, STREAMER, modelName } from '../editor/diagnosis.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { openScope, closeScope } from '../editor/undoScope.js';

const STROKE_MAX = 1000;                          // objects of one stroke
const RING = 40;                                  // points of the circle drawn on the ground
// The mixes that come with the editor: [model, proportion]
const READY = [
  { name: () => t('Pinheiros'), spacing: 7, mix: [[654, 2], [655, 2], [656, 2], [657, 3], [658, 2], [659, 2], [660, 3], [661, 2]] },
  { name: () => t('Bosque'), spacing: 8, mix: [[669, 3], [671, 2], [672, 3], [700, 2], [703, 1], [759, 3]] },
  { name: () => t('Palmeiras'), spacing: 9, mix: [[620, 2], [621, 3], [622, 2], [710, 1], [711, 1], [718, 2]] },
  { name: () => t('Arbustos e flores'), spacing: 2.5, mix: [[800, 2], [801, 1], [802, 2], [804, 1], [809, 2], [812, 1], [870, 3], [877, 2]] },
  { name: () => t('Mato alto'), spacing: 2, mix: [[818, 3], [819, 3], [820, 2], [821, 2], [822, 2], [855, 3], [856, 2]] },
  { name: () => t('Deserto'), spacing: 6, mix: [[650, 2], [651, 2], [653, 1], [679, 3], [692, 3], [753, 1], [754, 1], [864, 3]] },
  { name: () => t('Pedras'), spacing: 6, mix: [[744, 1], [745, 1], [746, 2], [747, 2], [758, 1], [1303, 3], [1304, 2], [1305, 3]] },
  { name: () => t('Troncos e galhos secos'), spacing: 4, mix: [[832, 1], [836, 2], [837, 2], [838, 2], [840, 2], [841, 2], [842, 1], [847, 1]] },
];
const DEFAULTS = { mix: [], radius: 10, spacing: 6, turn: 180, lean: 0, sink: 0, slope: 45, tilt: false, sameTexture: false, rubs: 'painted' };
const LIMITS = { radius: [1, 100], spacing: [0.3, 100], turn: [0, 180], lean: [0, 45], sink: [0, 20], slope: [5, 90] };

let panel = null, on = false, opts = null, erasing = false;
let ring = null, ghosts = null, at = null;        // the circle on the ground; the objects of the stroke being made; where the mouse is on the ground
let stroke = null;                                // { paint: Stroke } or { erase: Set of uids }, with its last place
let own = null, prevHook = null, before = [];      // before: the models of what was selected when the brush opened

const num = (v, d = 1) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });
const field = (k) => $(`[data-k="${k}"]`, panel);
const isMp = () => app.project?.mode !== 'sp';
const keep = () => store.set('brush', opts);

// ---------------------------------------------------------------------------  circle on the ground

function drawRing() {
  if (!at || !on) { if (ring) ring.visible = false; return; }
  if (!ring) {
    ring = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 }));
    ring.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING * 3), 3));
    ring.renderOrder = 998; ring.frustumCulled = false; ring.userData.noPick = true; ring.raycast = () => {};
    app.vp.scene.add(ring);
  }
  ring.visible = true;
  ring.material.color.set(rubber() ? 0xff5555 : 0xf0a630);
  const pos = ring.geometry.attributes.position;
  let last = at.z;
  const skip = painted();
  for (let i = 0; i < RING; i++) {
    const a = i / RING * 2 * Math.PI, x = at.x + Math.cos(a) * opts.radius, y = at.y + Math.sin(a) * opts.radius;
    last = groundUnder(app.editor, x, y, at.z + opts.radius * 1.5 + 2, skip)?.z ?? last;
    pos.setXYZ(i, x, y, last + 0.08);
  }
  pos.needsUpdate = true;
  app.vp.requestRender();
}

const rubber = () => (stroke ? !!stroke.erase : erasing || held);
let held = false;                                 // Shift

// ---------------------------------------------------------------------------  painting

function clearGhosts() { if (ghosts) { app.vp.scene.remove(ghosts); ghosts = null; } }

const mixIds = () => new Set(opts.mix.map(m => m.model));
const ofMix = () => { const ids = mixIds(); return app.project.objects.filter(o => ids.has(o.model)); };
// What the eraser takes away: what the brush painted, or the objects of the models of the mix
const rubbed = () => (opts.rubs === 'mix' ? ofMix() : app.project.objects.filter(o => o.brush));
const canTake = (o) => !o.attach?.to && !app.editor.listBlocked(o.uid);             // (not what is hidden or locked in the map list)

// How many more objects fit in the server or (with the streamer) are shown to a player around a place, and the line that says it
function room(place) {
  const p = app.project;
  if (!isMp()) return { left: Infinity, text: t('Objetos no projeto: {0}', num(p.objects.length)) };
  if ((store.get('export', {}).fn || 'CreateDynamicObject') === 'CreateObject') {
    const max = mpLimits('omp').objects;      // (while editing: the open.mp limits; the Export window says what SA-MP leaves out)
    return { left: Math.max(0, max - p.objects.length), text: t('Objetos no projeto: {0} de {1}', num(p.objects.length), num(max)), full: p.objects.length >= max };
  }
  if (!place) return { left: Infinity, text: t('Objetos no projeto: {0}', num(p.objects.length)) };
  const near = p.objects.filter(o => Math.hypot(o.x - place.x, o.y - place.y, o.z - place.z) < STREAMER.objectStream).length;
  return { left: Infinity, text: t('Objetos a até {0} m daqui: {1} de {2} que o jogador vê de uma vez', STREAMER.objectStream, num(near), num(STREAMER.objectsVisible)), full: near > STREAMER.objectsVisible };
}

function begin(e) {
  const place = under(e);
  if (!place) return;
  if (erasing || e.shiftKey) { stroke = { erase: new Set(), last: null }; rub(place); return; }
  if (!opts.mix.some(m => m.weight > 0)) { toast('Escolha os objetos da mistura primeiro', 'warn'); return; }
  const mix = opts.mix.filter(m => m.weight > 0 && app.models.ready.has(m.model));
  if (loading || !mix.length) { toast('Os modelos da mistura ainda estão carregando', 'warn'); return; }        // (with some of them only, the proportions would be others)
  ghosts = new THREE.Group(); ghosts.userData.noPick = true; app.vp.scene.add(ghosts);
  stroke = { paint: new Stroke(app.editor, { ...opts, mix }, ofMix(), place, painted()), last: null, left: Math.min(STROKE_MAX, room(place).left) };
  paint(place);
}

function paint(place) {
  const { paint: s, left } = stroke;
  // the mouse went far at once: the way between the two places is painted too
  const from = stroke.last || place, way = Math.hypot(place.x - from.x, place.y - from.y), n = Math.min(12, Math.max(1, Math.ceil(way / (opts.radius * 0.6))));
  for (let i = 1; i <= n; i++) {
    const k = i / n, c = { x: from.x + (place.x - from.x) * k, y: from.y + (place.y - from.y) * k, z: from.z + (place.z - from.z) * k };
    for (const it of s.dab(c, left - s.made.length)) {
      const o = app.models.instantiate(it.model);
      if (!o) continue;
      o.position.set(it.x, it.y, it.z);
      o.rotation.set(it.rx * Math.PI / 180, it.ry * Math.PI / 180, it.rz * Math.PI / 180, 'ZXY');
      o.traverse(m => { m.raycast = () => {}; });
      ghosts.add(o);
    }
  }
  stroke.last = place;
  app.vp.requestRender();
  info(s.made.length >= left ? t('O limite de objetos foi atingido.') : plural(s.made.length, 'objeto neste traço', 'objetos neste traço'));
}

function rub(place) {
  const ed = app.editor;
  for (const o of rubbed()) {
    if (stroke.erase.has(o.uid) || !canTake(o)) continue;
    if (Math.hypot(o.x - place.x, o.y - place.y) > opts.radius || Math.abs(o.z - place.z) > opts.radius * 1.5 + 20) continue;
    const node = ed.nodes.get(o.uid);
    if (node && !node.visible) continue;          // (hidden in the map list: what is not seen is not taken)
    stroke.erase.add(o.uid);
    if (node) node.visible = false;
  }
  app.vp.requestRender();
  info(plural(stroke.erase.size, 'objeto apagado', 'objetos apagados'));
}

function finish(drop = false) {
  const s = stroke;
  stroke = null;
  if (!s) return;
  clearGhosts();
  if (s.erase) {
    for (const uid of s.erase) { const n = app.editor.nodes.get(uid); if (n) n.visible = true; }
    if (s.erase.size && !drop) app.project.deleteItems('Apagar com o pincel', [...s.erase]);
    else if (!drop) toast(opts.rubs !== 'mix' ? 'Não há nada pintado com o pincel aqui' : opts.mix.length ? 'Não há objetos da mistura aqui' : 'A mistura está vazia: escolha os objetos dela, ou apague o que foi pintado', 'warn');
  } else if (drop) return;
  else if (s.paint.made.length) app.project.addItems('Pintar com o pincel', s.paint.made);
  else if (s.last) {
    const [why] = Object.entries(s.paint.no).sort((a, b) => b[1] - a[1])[0];
    toast({
      slope: 'Nada foi pintado: o terreno aqui é mais inclinado do que o limite do pincel',
      texture: 'Nada foi pintado: a textura da superfície não é a do lugar onde o traço começou',
      water: 'Nada foi pintado: comece na água para pintar na água, ou na terra para pintar na terra',
      full: 'Este lugar já está cheio. Diminua a distância entre os objetos para pôr mais',
    }[why], 'warn', 4500);
  }
  info();
}

// The objects of the mix are not ground: painting over them fills what is missing among them, and does not climb on them
function painted() {
  const ids = mixIds(), p = app.project;
  return (o) => { const uid = o.userData.uid; return !!uid && ids.has(p.find(uid)?.model); };
}
const under = (e) => groundAt(app.editor, app.vp.ndc(e), painted());

function bindMouse() {
  const dom = app.vp.renderer.domElement;
  let wait = null;
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (!on || e.button !== 0 || e.target !== dom) return;
    if (app.editor.clickHook !== own) { closeBrush(); return; }                        // another tool took the clicks on the map
    e.stopPropagation(); e.preventDefault();
    if (!stroke) begin(e);
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!on) return;
    if (stroke && !(e.buttons & 1)) finish();     // (let go where the map did not hear it)
    if (e.target !== dom && !stroke) { at = null; drawRing(); return; }
    if (stroke) e.stopPropagation();
    if (e.buttons & 6) return;                    // the camera is turning
    held = e.shiftKey;
    const first = !wait;
    wait = e;
    if (first) requestAnimationFrame(() => {
      const ev = wait; wait = null;
      if (!on) return;
      at = under(ev);
      if (at && stroke) { if (stroke.erase) rub(at); else if (!stroke.last || Math.hypot(at.x - stroke.last.x, at.y - stroke.last.y) > opts.radius * 0.25) paint(at); }
      else if (at) info();
      drawRing();
    });
  }, true);
  window.addEventListener('pointerup', (e) => { if (on && stroke && e.button === 0) { e.stopPropagation(); finish(); } }, true);
  window.addEventListener('pointercancel', () => { if (stroke) finish(); });
  // Alt + wheel: the size of the circle
  dom.parentElement.addEventListener('wheel', (e) => {
    if (!on || !e.altKey) return;
    e.stopPropagation(); e.preventDefault();
    set('radius', Math.round(opts.radius * (e.deltaY < 0 ? 1.15 : 1 / 1.15) * 10) / 10);
    field('radius').value = opts.radius;
    drawRing();
  }, { capture: true, passive: false });
  for (const type of ['keydown', 'keyup']) window.addEventListener(type, (e) => { if (on && e.key === 'Shift' && held !== (type === 'keydown')) { held = type === 'keydown'; drawRing(); } });
}

// ---------------------------------------------------------------------------  the mix

let loading = 0;
function load(ids) { loading++; return Promise.all(ids.map(id => app.models.getModel(id).catch(() => null))).finally(() => { loading--; }); }

// A model goes into the mix. false when it is not an object of the map
function add(id, weight = 1) {
  const def = app.gd.models.get(id);
  if (!def || ['cars', 'peds', 'weap'].includes(def.type)) return false;
  if (!opts.mix.some(m => m.model === id)) opts.mix.push({ model: id, weight });
  load([id]).then(suggest);
  return true;
}

// The distance for objects of these sizes, until the user types another one
function suggest() {
  if (opts.typed || !opts.mix.length) return;
  let s = 0, n = 0;
  for (const { model, weight } of opts.mix) {
    const b = app.models.ready.get(model)?.userData.box;
    if (b) { s += Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * weight; n += weight; }
  }
  if (n) { opts.spacing = Math.round(Math.min(40, Math.max(1, s / n * 0.8)) * 2) / 2; field('spacing').value = opts.spacing; keep(); }
}

// A click on the catalog while the brush is open: true when the object went into the mix
export function brushTakes(id) {
  if (!on) return false;
  if (!add(id)) { toast('O pincel usa só objetos: veículos, personagens e armas ficam de fora', 'warn'); return true; }
  changed();
  return true;
}

// The mix is no longer the one chosen in the list: it can be chosen there again
function changed() { $('[data-mixes]', panel).value = ''; $('[data-b="forget"]', panel).hidden = true; keep(); renderMix(); }

function renderMix() {
  const total = opts.mix.reduce((s, m) => s + m.weight, 0);
  $('[data-mix]', panel).innerHTML = opts.mix.map((m, i) => {
    const src = app.thumbs.url(m.model), name = modelName(app.gd, m.model);
    return `<div class="br-item" data-i="${i}"><img class="thumb${src ? '' : ' empty'}" alt="" ${src ? `src="${src}"` : ''}>
      <span class="br-name" translate="no">${esc(name)}<small>${m.model}${total ? ` · ${num(m.weight / total * 100, 0)}%` : ''}</small></span>
      ${numStep(`<input type="number" data-w min="0" max="100" step="1" value="${m.weight}" aria-label="${esc(t('Proporção'))}" title="${esc(t('Proporção na mistura: 2 aparece o dobro de 1'))}">`)}
      <button type="button" class="btn icon small" data-b="drop" title="${esc(t('Tirar da mistura'))}" aria-label="${esc(t('Tirar da mistura'))}"><svg><use href="#i-x"/></svg></button></div>`;
  }).join('') || `<p class="bp-note">${esc(t('Clique nos objetos do catálogo para somar à mistura, ou escolha uma mistura pronta.'))}</p>`;
  $$('img.empty', panel).forEach(img => app.thumbs.request(opts.mix[+img.closest('[data-i]').dataset.i].model, (url) => { if (url && img.isConnected) { img.src = url; img.classList.remove('empty'); } }));
  for (const b of ['save', 'clear']) $(`[data-b="${b}"]`, panel).hidden = !opts.mix.length;
}

function renderSaved() {
  const mine = store.get('brushMixes', []), pick = $('[data-mixes]', panel);
  pick.innerHTML = `<option value="">${esc(t('Escolher...'))}</option><optgroup label="${esc(t('Prontas'))}">${READY.map((m, i) => `<option value="r${i}">${esc(m.name())}</option>`).join('')}</optgroup>`
    + (mine.length ? `<optgroup label="${esc(t('Salvas por você'))}">${mine.map((m, i) => `<option value="m${i}" translate="no">${esc(m.name)}</option>`).join('')}</optgroup>` : '');
  $('[data-b="forget"]', panel).hidden = true;
}

function useMix(v) {
  const i = +v.slice(1), m = v[0] === 'r' ? READY[i] : store.get('brushMixes', [])[i];
  if (!m) return;
  opts.mix = m.mix.filter(([id]) => app.gd.models.has(id)).map(([model, weight]) => ({ model, weight }));
  if (m.mix.length > opts.mix.length) toast(t('Modelos que não existem neste jogo ficaram de fora: {0}', m.mix.length - opts.mix.length), 'warn');
  opts.spacing = m.spacing; opts.typed = true;
  field('spacing').value = opts.spacing;
  load(opts.mix.map(x => x.model));
  keep(); renderMix();
}

async function saveMix() {
  const name = (await showPrompt({ title: 'Salvar mistura', desc: 'Nome da mistura:', value: '', placeholder: 'Ex: Beira da estrada' }))?.trim().slice(0, 40);
  if (!name) return;
  const mine = store.get('brushMixes', []).filter(m => m.name !== name);
  mine.push({ name, spacing: opts.spacing, mix: opts.mix.map(m => [m.model, m.weight]) });
  store.set('brushMixes', mine);
  renderSaved();
  $('[data-mixes]', panel).value = 'm' + (mine.length - 1); $('[data-b="forget"]', panel).hidden = false;
  toast('Mistura salva');
}

// ---------------------------------------------------------------------------  panel

function set(k, v) { const [a, b] = LIMITS[k]; opts[k] = Math.min(b, Math.max(a, v)); keep(); }

function info(text) {
  if (!panel) return;
  const r = room(at), el = $('[data-info]', panel);
  el.textContent = text ? `${text} ${r.text}` : r.text;
  el.classList.toggle('warn', !!r.full);
  const n = app.project ? app.project.objects.filter(o => o.brush).length : 0, all = $('[data-b="all"]', panel);
  all.disabled = !n;
  all.textContent = t('Apagar tudo o que foi pintado ({0})', num(n));
}

const number = (k, label, step, title = '') => `<label class="field"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}${numStep(`<input type="number" data-k="${k}" min="${LIMITS[k][0]}" max="${LIMITS[k][1]}" step="${step}" value="${opts[k]}">`)}</label>`;
const check = (k, label, title) => `<label class="check" title="${esc(title)}"><input type="checkbox" data-c="${k}"${opts[k] ? ' checked' : ''}> ${esc(label)}</label>`;

function build() {
  const saved = store.get('brush', {});
  opts = { ...DEFAULTS, ...saved, mix: (saved.mix || []).filter(m => app.gd.models.has(m.model)) };
  panel = document.createElement('div');
  panel.className = 'builder-panel brush-panel';
  panel.hidden = true;
  for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => e.stopPropagation());
  app.vp.renderer.domElement.parentElement.appendChild(panel);
  bindNumSteps(panel);
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]')?.dataset.b;
    if (b === 'close') closeBrush();
    else if (b === 'paint' || b === 'erase') { erasing = b === 'erase'; modeButtons(); }
    else if (b === 'sel') {
      // opening the brush clears the selection of the map: without a new one (made in the Project list), it is the one of that moment
      const now = app.editor.selectedObjects().map(s => s.item.model);
      const n = [...new Set(now.length ? now : before)].filter(m => add(m)).length;
      if (!n) toast('Selecione um ou mais objetos no mapa antes', 'warn');
      if (n) changed();
    } else if (b === 'clear') { opts.mix = []; opts.typed = false; changed(); }
    else if (b === 'all') {
      const all = app.project.objects.filter(o => o.brush), gone = all.filter(canTake).map(o => o.uid);
      if (gone.length) app.project.deleteItems('Apagar com o pincel', gone);
      toast(`${plural(gone.length, 'objeto apagado', 'objetos apagados')}. ${t('Ctrl+Z traz de volta.')}${gone.length < all.length ? ' ' + t('Os escondidos, travados ou anexados ficaram.') : ''}`);
    } else if (b === 'drop') { opts.mix.splice(+e.target.closest('[data-i]').dataset.i, 1); changed(); }
    else if (b === 'save') saveMix();
    else if (b === 'forget') {
      const i = +$('[data-mixes]', panel).value.slice(1), mine = store.get('brushMixes', []);
      mine.splice(i, 1); store.set('brushMixes', mine); renderSaved(); toast('Mistura apagada');
    }
  });
  panel.addEventListener('change', (e) => {
    const el = e.target, v = parseFloat(String(el.value).replace(',', '.'));
    if (el.dataset.k) { if (Number.isFinite(v)) { if (el.dataset.k === 'spacing' && v !== opts.spacing) opts.typed = true; set(el.dataset.k, v); } el.value = opts[el.dataset.k]; drawRing(); }
    else if (el.dataset.c) { opts[el.dataset.c] = el.checked; keep(); }
    else if (el.dataset.w !== undefined) { opts.mix[+el.closest('[data-i]').dataset.i].weight = Math.min(100, Math.max(0, Math.round(v) || 0)); changed(); }
    else if (el.dataset.rubs !== undefined) { opts.rubs = el.value; keep(); }
    else if (el.dataset.mixes !== undefined && el.value) { const val = el.value; useMix(val); $('[data-b="forget"]', panel).hidden = val[0] !== 'm'; }
  });
}

function modeButtons() {
  $$('[data-b="paint"], [data-b="erase"]', panel).forEach(b => b.classList.toggle('active', (b.dataset.b === 'erase') === erasing));
  $('[data-rub]', panel).hidden = !erasing;
}

// (made again each time it opens, in the language of the editor)
function render() {
  panel.innerHTML = `
    <div class="bp-head"><svg><use href="#i-brush"/></svg><b>${esc(t('Pincel de objetos'))}</b>
      <button type="button" class="btn icon small" data-b="close" title="${esc(t('Fechar'))}" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></div>
    <div class="bp-tabs"><button type="button" class="chip" data-b="paint">${esc(t('Pintar'))}</button>
      <button type="button" class="chip" data-b="erase">${esc(t('Apagar'))}</button></div>
    <div class="br-rub" data-rub hidden><label class="field">${esc(t('O que apagar com o pincel'))}<select data-rubs>
        <option value="painted"${opts.rubs !== 'mix' ? ' selected' : ''}>${esc(t('Só o que foi pintado com o pincel'))}</option>
        <option value="mix"${opts.rubs === 'mix' ? ' selected' : ''}>${esc(t('Todos os objetos dos modelos da mistura'))}</option></select></label>
      <button type="button" class="btn small danger" data-b="all"></button></div>
    <label class="field">${esc(t('Mistura'))}<span class="bp-row"><select data-mixes></select>
      <button type="button" class="btn icon small" data-b="forget" hidden title="${esc(t('Apagar esta mistura salva'))}" aria-label="${esc(t('Apagar esta mistura salva'))}"><svg><use href="#i-trash"/></svg></button></span></label>
    <div class="br-mix" data-mix></div>
    <div class="bp-actions"><button type="button" class="btn small" data-b="sel" title="${esc(t('Soma à mistura os modelos dos objetos selecionados no mapa'))}">${esc(t('Usar a seleção'))}</button>
      <button type="button" class="btn small" data-b="save">${esc(t('Salvar mistura'))}</button><button type="button" class="btn small" data-b="clear" title="${esc(t('Tira todos os objetos da mistura. O que já foi pintado no mapa continua nele'))}">${esc(t('Esvaziar a mistura'))}</button></div>
    <div class="bp-fields">
      ${number('radius', t('Raio do pincel (m)'), 1)}${number('spacing', t('Distância entre eles (m)'), 0.5, t('Nenhum objeto fica mais perto do outro do que isto. Passar de novo no mesmo lugar só completa o que falta'))}
      ${number('turn', t('Giro ao acaso (± °)'), 5, t('0: todos virados para o mesmo lado'))}${number('lean', t('Inclinar ao acaso (até °)'), 1)}
      ${number('sink', t('Enterrar ao acaso (até m)'), 0.1)}${number('slope', t('Só em rampas de até (°)'), 5, t('Onde o terreno é mais inclinado do que isto nada é pintado'))}
    </div>
    ${check('tilt', t('Acompanhar a inclinação do terreno'), t('Bom para pedras e mato. Árvores costumam crescer em pé'))}
    ${check('sameTexture', t('Só na textura onde o traço começa'), t('Comece na grama e o pincel não pinta a rua nem a calçada'))}
    <div class="bp-info" data-info></div>
    <p class="bp-note">${esc(t('Arraste no mapa para pintar ou apagar. Shift: apagar. Alt + roda do mouse: raio. Esc: fechar.'))}</p>`;
  modeButtons(); renderSaved(); renderMix(); info();
}

export function openBrush() {
  if (on) return;
  if (!panel) { build(); bindMouse(); }
  const ed = app.editor;
  stopMeasure(); closeBuilder(); closeTraffic(); closeWater(); app.emit('map-tool', 'brush');
  ed.cancelPlacing();
  before = ed.selectedObjects().map(s => s.item.model);
  ed.clearSelection();
  on = true; erasing = held = false;
  openScope('brush');
  prevHook = ed.clickHook;
  // (a click does not select objects meanwhile. Left behind by another tool that took the clicks and gives them back later, it gives the click back too)
  const hook = own = ed.clickHook = () => { if (on && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  panel.hidden = false;
  render();
  load(opts.mix.map(m => m.model));
  $('#btnBrush')?.setAttribute('aria-pressed', 'true');
}

export function closeBrush() {
  if (!on) return;
  finish();
  on = false; at = null;
  closeScope('brush');
  if (app.editor.clickHook === own) app.editor.clickHook = prevHook;
  own = prevHook = null;
  drawRing();
  panel.hidden = true;
  $('#btnBrush')?.setAttribute('aria-pressed', 'false');
  app.vp.requestRender();
}

export function setupBrush() {
  $('#btnBrush')?.addEventListener('click', () => (on ? closeBrush() : openBrush()));
  // another tool takes the map: the brush gives way
  app.editor.on('placing', () => { if (on && app.editor.placing) closeBrush(); });
  app.on('map-tool', (who) => { if (who === 'door' || who === 'walk') closeBrush(); });
  app.on('project-closing', () => { finish(true); closeBrush(); });                   // (a stroke that was being made does not go into the next project)
  app.on('project-change', () => { if (on && !stroke) info(); });
}
export const brushOpen = () => on;
