// SPDX-License-Identifier: MPL-2.0
// Versions of the project: the list of restore points (made by the server while the project is saved, and the ones the user names) and what changed since
// the chosen one, in a list and on the map: green for what is new, red for what is gone, blue for how the changed items were. One item, the ones in the
// list or everything can go back, as one step of undo; a version can also be opened as another project.
import * as THREE from 'three';
import { app, $, esc, plural, modelLabel, toast, showPrompt, showConfirm, postJSON } from './common.js';
import { t, uiLocale, onLanguageChange } from './i18n.js';
import { compareProjects, restoreRows, withNeeded } from '../editor/versions.js';
import { buildGhost } from './prefabs.js';
import { projectFromData, saveProject, openAsNew } from './projects.js';
import { remakeModels } from './versionModels.js';

const ROWS = 150;                                 // rows of the list at a time
const GHOSTS = 500;                               // items drawn on the map at most: the nearest to the camera
const COLOR = { add: 0x45d07a, del: 0xff5a52, chg: 0x58a9ff };
const PLACE = ['x', 'y', 'z'], TURN = ['rx', 'ry', 'rz'];
const KIND = {
  objects: () => t('Objeto'), vehicles: () => t('Veículo'), actors: () => (sp() ? 'NPC' : t('Actor')), removed: () => t('Objeto removido'), vegRemoved: () => t('Vegetação removida'),
  labels: () => t('Texto 3D'), pickups: () => t('Pickup'), gangZones: () => t('GangZone'), textDraws: () => t('TextDraw'), checkpoints: () => t('Checkpoint'), mapIcons: () => t('MapIcon'),
  spawns: () => t('Ponto inicial'), races: () => t('Corrida'), waters: () => t('Água'), doors: () => t('Entrada'),
  areas: () => t('Área'), bounds: () => t('Limites do mundo'), sequences: () => t('Sequência'),
};
const SETTING = {
  world: () => t('Mundo: clima, hora e regras'), retex: () => t('Texturas trocadas no mapa inteiro'), handling: () => t('Handling dos veículos'), weapons: () => t('Dados das armas'),
  drawDist: () => t('Distância de visão dos modelos'), traffic: () => t('Trânsito e pedestres'), cameras: () => t('Câmeras salvas'), server: () => t('Servidor da exportação'), joinRemovals: () => t('Linhas de remoção'),
  recordings: () => t('Gravações dos NPCs'), timecyc: () => t('Céu e clima'), gameZones: () => t('Zonas do jogo'), radar: () => t('Radar e mapa'),
  refImages: () => t('Imagens de referência'), media: () => t('Caminhos do vídeo'),
};
const sp = () => app.project?.mode === 'sp';

let panel = null, versions = [], auto = true, chosen = null, then = null, rows = [], show = 'all', shown = ROWS, marks = null, turn = 0, timer = 0;
let remaking = null;                              // the models of the chosen version being made again: { job ({ cancel }) or null, stop }

const url = (id = '') => `/api/versions/${encodeURIComponent(app.project.name)}${id ? '/' + id : ''}?mode=${sp() ? 'sp' : 'mp'}`;
const open = () => !!panel && !panel.hidden;
const num = (v, d = 1) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });
const when = (at) => new Date(at * 1000).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short' });

// ---------------------------------------------------------------------------  the text of a row

function nameOf(r) {
  const o = r.now || r.then;
  if (r.kind === 'setting') return SETTING[r.key]();
  const own = { actors: () => modelLabel(o.skin), labels: () => o.text, textDraws: () => o.text || o.name, gangZones: () => o.name, races: () => o.name, doors: () => o.name, areas: () => o.name, bounds: () => o.name, sequences: () => o.name }[r.kind];
  return String(own ? own() || '' : o.model ? `${modelLabel(o.model)} (${o.model})` : '').slice(0, 70);
}

const turned = (a, b) => Math.max(...TURN.map(k => { const d = Math.abs((a[k] || 0) - (b[k] || 0)) % 360; return Math.min(d, 360 - d); }));
// What is different in an item, in words
function changes(r) {
  const { now: a, then: b } = r, keys = new Set(r.keys), out = [];
  const has = (...k) => k.filter(x => keys.delete(x)).length > 0;
  if (has(...PLACE)) out.push(t('movido {0} m', num(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), 2)));
  if (has(...TURN)) out.push(t('girado {0}°', num(turned(a, b))));
  if (has('model', 'skin')) out.push(t('modelo trocado: era {0}', modelLabel(b.model ?? b.skin)));
  if (has('materials')) out.push(t('texturas e cores trocadas'));
  if (has('text')) out.push(t('texto mudado'));
  if (has('name')) out.push(t('nome: era {0}', b.name));
  if (has('group')) out.push(t('outro grupo'));
  if (has('attach')) out.push(t('preso de outro jeito'));
  if (has('move', 'gate')) out.push(t('movimento mudado'));
  if (has('npc')) out.push(t('comportamento mudado'));
  if (keys.size) out.push(plural(keys.size, 'outra opção', 'outras opções'));
  return out.join(', ');
}

const filtered = () => (show === 'all' ? rows : rows.filter(r => r.type === show));

// ---------------------------------------------------------------------------  on the map

function clearMarks() {
  turn++;
  if (!marks) return;
  app.vp.scene.remove(marks);
  marks.userData.dispose();
  marks = null;
  app.vp.requestRender();
}

const placeOf = (r) => { const o = r.now || r.then; return o && Number.isFinite(o.x) && Number.isFinite(o.z) && r.kind !== 'textDraws' ? o : null; };

async function drawMarks() {
  clearMarks();
  const mine = ++turn;
  if (!open() || !then || !$('[data-c="map"]', panel).checked) return;
  const cam = app.vp.camera.position, far = (r) => { const o = placeOf(r); return Math.hypot(o.x - cam.x, o.y - cam.y, o.z - cam.z); };
  const list = filtered().filter(placeOf).map(r => [far(r), r]).sort((a, b) => a[0] - b[0]).slice(0, GHOSTS).map(x => x[1]);
  // how it was: the items that are gone and the ones that moved, turned or got another model
  const old = list.filter(r => r.type === 'del' || (r.type === 'chg' && r.keys.some(k => [...PLACE, ...TURN, 'model', 'skin'].includes(k))));
  const g = await buildGhost(old.map(r => ({ ...r.then, kind: r.kind })));
  if (mine !== turn || !open()) { g.userData.dispose(); return; }
  const mats = Object.fromEntries(Object.entries(COLOR).map(([k, color]) => [k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide })]));
  const lines = new THREE.LineBasicMaterial({ color: COLOR.chg, depthTest: false, transparent: true }), boxes = new THREE.LineBasicMaterial({ color: COLOR.add });
  const cube = new THREE.BoxGeometry(1, 1, 1), edge = new THREE.EdgesGeometry(cube), geos = [cube, edge];
  old.forEach((r, i) => g.children[i].traverse(m => { if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(() => mats[r.type]) : mats[r.type]; }));
  const points = old.filter(r => r.type === 'chg').flatMap(r => [r.then, r.now].map(o => new THREE.Vector3(o.x, o.y, o.z)));
  if (points.length) { const geo = new THREE.BufferGeometry().setFromPoints(points); geos.push(geo); g.add(new THREE.LineSegments(geo, lines)); }
  // what is there now: a box around it
  for (const r of list) {
    if (r.type !== 'add') continue;
    const node = app.editor.nodes.get(r.uid), b = node ? new THREE.Box3().setFromObject(node) : new THREE.Box3();
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(r.now.x, r.now.y, r.now.z), new THREE.Vector3(2, 2, 2));
    const l = new THREE.LineSegments(edge, boxes);
    b.getCenter(l.position); b.getSize(l.scale).addScalar(0.1);
    g.add(l);
  }
  const free = g.userData.dispose;
  g.userData.dispose = () => { free(); for (const x of [...Object.values(mats), lines, boxes, ...geos]) x.dispose(); };
  g.traverse(o => { o.userData.noPick = true; o.raycast = () => {}; });
  marks = g;
  app.vp.scene.add(g);
  app.vp.requestRender();
}

// ---------------------------------------------------------------------------  panel

const iconBtn = (b, icon, title, cls = '') => `<button type="button" class="btn icon small${cls}" data-b="${b}" title="${esc(title)}" aria-label="${esc(title)}"><svg><use href="#${icon}"/></svg></button>`;

function renderList() {
  $('[data-list]', panel).innerHTML = versions.map(v => `<div class="vr-item${v.id === chosen ? ' active' : ''}" data-id="${v.id}" role="button" tabindex="0">
      <span class="vr-name">${v.note ? `<b translate="no">${esc(v.note)}</b>` : ''}<span>${esc(when(v.at))}</span><small>${esc(plural(v.items, 'item', 'itens'))}</small></span>
      ${iconBtn('name', 'i-edit', t('Dar um nome: uma versão com nome nunca é apagada sozinha'))}${iconBtn('del', 'i-trash', t('Mandar a versão para a Lixeira'), ' danger')}</div>`).join('')
    || `<p class="bp-note">${esc(auto ? t('Nenhuma versão ainda. O editor guarda uma a cada 10 minutos de trabalho, e você pode guardar a de agora com um nome.')
      : t('Nenhuma versão ainda. Com a criação automática desligada, só ficam as que você guardar.'))}</p>`;
  $('[data-c="auto"]', panel).checked = auto;
  $('[data-b="delall"]', panel).hidden = versions.length < 2;
}

function renderDiff() {
  $('[data-diff]', panel).hidden = !then;
  if (!then) return;
  const n = { all: rows.length, add: 0, del: 0, chg: 0 };
  for (const r of rows) n[r.type]++;
  const list = filtered(), v = versions.find(x => x.id === chosen);
  $('[data-title]', panel).textContent = t('Mudanças desde {0}', v?.note || when(v?.at || 0));
  const chip = (k, label) => `<button type="button" class="chip${show === k ? ' active' : ''}" data-show="${k}"${n[k] || k === 'all' ? '' : ' disabled'}>${k === 'all' ? '' : `<i class="vr-dot ${k}"></i>`}${esc(label)} <span>${num(n[k], 0)}</span></button>`;
  $('[data-chips]', panel).innerHTML = chip('all', t('Todas')) + chip('add', t('Novos')) + chip('del', t('Apagados')) + chip('chg', t('Mudados'));
  $('[data-rows]', panel).innerHTML = list.slice(0, shown).map(r => `<div class="vr-row" data-uid="${esc(r.uid)}" role="button" tabindex="0"${placeOf(r) ? ` title="${esc(t('Clique para ver no mapa'))}"` : ''}>
      <i class="vr-dot ${r.type}"></i><span class="vr-what"><b>${esc(r.kind === 'setting' ? t('Configuração') : KIND[r.kind]())}</b> <span translate="no">${esc(nameOf(r))}</span>${r.type === 'chg' && r.kind !== 'setting' ? `<small translate="no">${esc(changes(r))}</small>` : ''}</span>
      ${iconBtn('back', 'i-undo', t('Voltar só este item a como era'))}</div>`).join('')
    + (list.length > shown ? `<button type="button" class="btn small block" data-b="more">${esc(t('Mostrar mais ({0})', num(list.length - shown, 0)))}</button>` : '')
    || `<p class="bp-note">${esc(t('O projeto está igual a esta versão.'))}</p>`;
  const all = $('[data-b="backall"]', panel);
  all.hidden = !list.length;
  $('span', all).textContent = show === 'all' ? t('Voltar tudo para esta versão') : t('Voltar os {0} da lista', num(list.length, 0));
}

function compare() {
  if (!then || !open()) return;
  const order = { chg: 0, add: 1, del: 2 };
  rows = compareProjects(app.project, then).sort((a, b) => order[a.type] - order[b.type]);
  if (show !== 'all' && !rows.some(r => r.type === show)) show = 'all';
  renderDiff();
  drawMarks();
}

function forget() {
  chosen = null; then = null; rows = []; clearMarks();
  if (remaking) { remaking.stop = true; remaking.job?.cancel(); remaking = null; }
  busy(null);
}

// How far the models of the chosen version are being made again (f: 0 to 1; null: done)
function busy(f) {
  const el = panel && $('[data-busy]', panel);
  if (!el) return;
  el.hidden = f === null;
  if (f !== null) $('span', el).textContent = t('Refazendo os modelos desta versão: {0}%', Math.round(f * 100));
}

async function load() {
  const p = app.project;
  let list = [];
  let on = auto;
  try { const r = await (await fetch(url(), { cache: 'no-store' })).json(); list = r.versions || []; on = r.auto !== false; } catch { /* (no list) */ }
  if (p !== app.project) return;
  versions = list; auto = on;
  if (chosen && !versions.some(v => v.id === chosen)) forget();
  if (open()) { renderList(); renderDiff(); }
}

// The project as it was in a version
async function readVersion(id, hooks) {
  const p = app.project, res = await fetch(url(id));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  // the models a tool made (terrains, buildings) that the version does not keep are made again from it, away from the window
  await remakeModels(data, [sp() ? 'sp' : 'mp', p.name], hooks)
    .catch((err) => { if (err?.message === 'cancel' || !hooks.live()) throw err; console.warn('Versions:', err); toast(t('Não consegui refazer os modelos desta versão'), 'warn'); });
  return hooks.live() ? projectFromData(data, p.name) : null;
}

async function choose(id) {
  if (id === chosen) { forget(); renderList(); renderDiff(); return; }
  const p = app.project;
  forget();
  chosen = id; show = 'all'; shown = ROWS;
  renderList(); renderDiff();
  try {
    const run = remaking = { job: null, stop: false }, mine = () => !run.stop && p === app.project && chosen === id;
    const past = await readVersion(id, { live: mine, onProgress: (f) => { if (mine()) busy(f); }, setRun: (j) => { run.job = j; if (j && !mine()) j.cancel(); } });
    if (!mine()) return;
    remaking = null;
    busy(null);
    if (p !== app.project || chosen !== id) return;
    then = past;
    compare();
  } catch (err) {
    if (err?.message === 'cancel') return;
    console.warn('Versions:', err);
    if (chosen === id) { forget(); renderList(); renderDiff(); toast('Não consegui ler esta versão', 'error'); }
  }
}

async function keepNow(name = '') {
  const note = name || (await showPrompt({ title: 'Guardar versão', desc: 'Nome desta versão do projeto:', value: '', placeholder: 'Ex: Antes de refazer a praça' }))?.trim();
  if (!note) return;
  // (the version is a copy of the file: one that was not saved would keep another map)
  if (!await saveProject(app.project, { ask: true })) { toast('Não consegui guardar a versão', 'error'); return; }
  if ((await postJSON(url(), { action: 'keep', note }).catch(() => null))?.ok) toast(t('Versão "{0}" guardada', note));
  else toast('Não consegui guardar a versão', 'error');
  load();
}

async function rename(v) {
  const note = await showPrompt({ title: 'Nome da versão', desc: 'Uma versão com nome nunca é apagada sozinha. Sem nome, ela volta a ser automática.', value: v.note, placeholder: 'Ex: Antes de refazer a praça' });
  if (note === null || note === undefined) return;
  await postJSON(url(), { action: 'note', id: v.id, note: note.trim() });
  load();
}

async function removeAll() {
  if (!await showConfirm(t('Mandar as {0} versões deste projeto para a Lixeira? O projeto não muda.', num(versions.length, 0)), { confirmText: t('Apagar todas') })) return;
  forget();
  await postJSON(url(), { action: 'deleteAll' });
  load();
}

async function setAuto(on) {
  auto = on;
  await postJSON(url(), { action: 'auto', on });
  renderList();
}

async function remove(v) {
  if (!await showConfirm(t('Mandar a versão de {0} para a Lixeira? O projeto não muda.', when(v.at)), { confirmText: t('Apagar') })) return;
  await postJSON(url(), { action: 'delete', id: v.id });
  load();
}

function back(list, one = false) {
  if (list.length && then) goBack(then, list, rows, versions.find(x => x.id === chosen), one);
}
function goBack(then, list, rows, v, one) {
  const p = app.project, ed = app.editor;
  if (ed.isProjectReadonly(p)) { toast('Esse projeto está como não editável', 'warn'); return; }
  ed.cancelPlacing();
  ed.clearSelection();
  const extra = withNeeded(list, rows).length - list.length;
  restoreRows(p, then, list, rows, one ? 'Voltar item a uma versão' : 'Voltar a uma versão');
  if (p.checkpoints.length) ed.refreshCheckpointsChain();
  if (one && ed.nodes.has(list[0].uid)) ed.select([list[0].uid]);
  toast(one ? t('Item de volta a como era.') + (extra ? ' ' + plural(extra, 'item ligado a ele voltou junto.', 'itens ligados a ele voltaram junto.') : '')
    : t('De volta à versão de {0}. Desfazer (Ctrl+Z) traz as mudanças de novo.', when(v.at)), 'ok', 4500);
}

function look(r) {
  const o = placeOf(r), ed = app.editor, node = r.now && ed.nodes.get(r.uid);
  if (!o) return;
  if (node) ed.select([r.uid]); else ed.clearSelection();
  const b = node ? new THREE.Box3().setFromObject(node) : new THREE.Box3();
  if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(5, 5, 5));
  if (r.type === 'chg') b.expandByPoint(new THREE.Vector3(r.then.x, r.then.y, r.then.z));
  if (r.type !== 'chg' && node) ed.frameOn(() => ({ nodes: [ed.nodes.get(r.uid) || node] })); else ed.focusBox(b);
}

async function asProject(v = versions.find(x => x.id === chosen)) {
  try {
    const name = await openAsNew(await (await fetch(url(v.id))).json(), `${app.project.name} (${v.note || when(v.at).replace(/[/:]/g, '-')})`);
    toast(t('Versão aberta como o projeto "{0}"', name));
  } catch (e) { toast(`Não consegui abrir: ${e.message}`, 'error'); }
}

function draw() {
  panel.innerHTML = `<div class="bp-head"><svg><use href="#i-clock"/></svg><b>${esc(t('Versões do projeto'))}</b>${iconBtn('close', 'i-x', t('Fechar'))}</div>
    <button type="button" class="btn small block" data-b="keep"><svg><use href="#i-plus"/></svg>${esc(t('Guardar a versão de agora'))}</button>
    <label class="check" title="${esc(t('Desligado: ao salvar, o editor não guarda versões sozinho; só ficam as que você guardar'))}"><input type="checkbox" data-c="auto" checked> ${esc(t('Criar versões automaticamente'))}</label>
    <div class="vr-list" data-list></div>
    <p class="bp-note" data-busy hidden><span></span> <button type="button" class="btn small" data-b="stop">${esc(t('Cancelar'))}</button></p>
    <button type="button" class="btn small block danger" data-b="delall" hidden><svg><use href="#i-trash"/></svg>${esc(t('Apagar todas as versões'))}</button>
    <div class="vr-diff" data-diff hidden>
      <b data-title></b>
      <div class="vr-chips" data-chips></div>
      <label class="check"><input type="checkbox" data-c="map" checked> ${esc(t('Mostrar no mapa'))}</label>
      <div class="vr-rows" data-rows></div>
      <div class="bp-actions"><button type="button" class="btn small primary" data-b="backall"><svg><use href="#i-undo"/></svg><span></span></button>
      <button type="button" class="btn small" data-b="new" title="${esc(t('Abre uma cópia do projeto como era, sem mexer neste'))}"><svg><use href="#i-folder"/></svg>${esc(t('Abrir como outro projeto'))}</button></div>
    </div>`;
  $('[data-c="map"]', panel).onchange = drawMarks;
  $('[data-c="auto"]', panel).onchange = (e) => setAuto(e.target.checked);
  renderList(); renderDiff();
}

function pick(e) {
  const at = (s) => e.target.closest(s)?.dataset || {};
  const { b } = at('[data-b]'), kind = at('[data-show]').show, v = versions.find(x => x.id === at('[data-id]').id), r = rows.find(x => x.uid === at('[data-uid]').uid);
  if (b === 'close') closeVersions();
  else if (b === 'keep') keepNow();
  else if (b === 'name') rename(v);
  else if (b === 'del') remove(v);
  else if (b === 'delall') removeAll();
  else if (b === 'stop') { forget(); renderList(); renderDiff(); }
  else if (b === 'back') back([r], true);
  else if (b === 'backall') back(filtered());
  else if (b === 'new') asProject();
  else if (b === 'more') { shown += ROWS; renderDiff(); }
  else if (kind) { show = kind; shown = ROWS; renderDiff(); drawMarks(); }
  else if (v) choose(v.id);
  else if (r) look(r);
}

export function openVersions() {
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'builder-panel versions-panel';
    for (const ev of ['pointerdown', 'mousedown', 'wheel']) panel.addEventListener(ev, (e) => e.stopPropagation());
    app.vp.renderer.domElement.parentElement.appendChild(panel);
    draw();
    onLanguageChange(draw);
    panel.addEventListener('click', pick);
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('.vr-item, .vr-row')) { e.preventDefault(); pick(e); }
      if (e.key === 'Escape') closeVersions();
    });
  }
  panel.hidden = false;
  $('#btnVersions').setAttribute('aria-pressed', 'true');
  load();
}

export function closeVersions() {
  if (!open()) return;
  panel.hidden = true;
  forget();
  $('#btnVersions').setAttribute('aria-pressed', 'false');
}

// For the control by AI: the same as the panel, without it. list() -> { versions: [{ id, at, note, items }], auto }; read(id, live) -> { rows: [{ row, type, text }], then }
export const versionsNow = {
  list: async () => { const r = await (await fetch(url(), { cache: 'no-store' })).json(); return { versions: r.versions || [], auto: r.auto !== false }; },
  read: async (id, live) => {
    const past = await readVersion(id, { live });
    return past && { then: past, rows: compareProjects(app.project, past).map(row => ({ row, type: row.type, text: [nameOf(row), row.type === 'chg' && row.kind !== 'setting' ? changes(row) : ''].filter(Boolean).join(': ') })) };
  },
  keep: (note) => keepNow(note),
  back: (then, list, all, v) => goBack(then, list, all, v, false),
  asProject,
  change: async (body) => { const r = await postJSON(url(), body); if (open()) load(); return r; },
};

export function setupVersions() {
  $('#btnVersions').addEventListener('click', () => (open() ? closeVersions() : openVersions()));
  app.on('project', () => { if (!open()) return; forget(); versions = []; renderList(); renderDiff(); load(); });
  app.on('project-change', () => { if (!open() || !then) return; clearTimeout(timer); timer = setTimeout(compare, 350); });
  app.on('project-saved', () => { if (open()) load(); });
}
