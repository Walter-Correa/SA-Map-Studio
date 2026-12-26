// SPDX-License-Identifier: MPL-2.0
// The map diagnosis in the interface: the top bar button with the count of errors and warnings, its list (a click selects the
// items and takes the camera to them; a safe fix is one undo step), the summary at the top of the export and test windows, and
// the streaming layer of the View menu (Multiplayer). The checks themselves are in editor/diagnosis.js.
import * as THREE from 'three';
import { app, $, esc, store, toast, postJSON } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { runChecks, countLevels, loadObjectDat, itemLabel, checkModes, LEVELS, SERVER_NAMES } from '../editor/diagnosis.js';
import { sharedGround } from '../world/groundCol.js';
import { StreamingOverlay, densityGrid, distanceMismatch, limitText, BANDS } from '../editor/streamingView.js';
import { sanitizeIdent } from '../editor/pwn.js';
import { listProjects } from './projects.js';
import { openTextDrawEditor } from './textdrawEditor.js';
import { showTrafficPoint } from './trafficPanel.js';
import { testSpawn } from './dialogs.js';

let fast = [], slow = [], raw = [], issues = [];
let fastTimer = 0, slowTimer = 0, streamTimer = 0, lastCam = null, lastProject = null;
let others = [], client = '', testKind = '', extrasAt = 0, ground = null, asking = '', hiddenOpen = false;
const opened = new Set();                                  // issues whose list of items is open (kind + text)
const off = new Set(store.get('diagOff', []));             // levels hidden from the list
const LEVEL_KEYS = { error: 'Erros: {0}', warn: 'Avisos: {0}', hint: 'Dicas: {0}' };
const LEVEL_NAMES = { error: 'Erros', warn: 'Avisos', hint: 'Dicas' };
const LEVEL_ALL = { error: 'Todos os erros', warn: 'Todos os avisos', hint: 'Todas as dicas' };
const isMp = () => app.project?.mode !== 'sp';
const panelOpen = () => { const p = $('#popDiagnosis'); return !!p && !p.hidden; };

// What the checks look at: the server chosen in the Export window (the kind of the test server for a test), the objects of the export
// (or of the test) and the ANSI option
function ctxFor(purpose = 'live', only = 'all', p = app.project) {
  const ex = store.get('export', {});
  let streamer = (ex.fn || 'CreateDynamicObject') !== 'CreateObject', ansi = ex.ansi ?? true, server = p.server === 'samp' ? 'samp' : 'omp';
  if (purpose === 'export' && $('#dlgExport')?.open) {
    streamer = $('input[name="exFn"]:checked')?.value !== 'CreateObject';
    ansi = $('#exAnsi')?.checked ?? ansi;
    server = $('input[name="exServer"]:checked')?.value === 'samp' ? 'samp' : 'omp';
  }
  if (purpose === 'test') {
    streamer = $('#testStreamer')?.checked ?? (store.get('test', {}).streamer ?? true);
    if (testKind) server = testKind === 'omp' ? 'omp' : 'samp';
  }
  return { project: p, mode: isMp() ? 'mp' : 'sp', server, streamer, ansi, client, purpose, only,
    gd: app.gd, editor: app.editor, others, sanitize: sanitizeIdent, ground, spawn: purpose === 'test' && isMp() ? testSpawn() : null };
}

// ---------------------------------------------------------------------------------------------- turned off and marked as ok
// A kind of issue (check + kind) can be turned off always (this computer) or in this project, and its items marked as ok one by
// one or all at once (an issue without items: its text, without the letters). A whole level (errors, warnings or hints) can be
// turned off the same way, as the kind "level:<level>". What is turned off or ok leaves the list, the badge and the summaries; a
// new item of a kind that is not turned off brings it back with only the new items.
const kindsOff = () => store.get('diagKindsOff', {});      // { kind: its text when turned off }
const pdiag = () => app.project?.diag || { off: {}, ok: {} };
const levelsOff = () => { const a = kindsOff(), d = pdiag(); return new Set(LEVELS.filter(l => Object.hasOwn(a, 'level:' + l) || Object.hasOwn(d.off, 'level:' + l))); };
const sigOf = (is) => (is.text.match(/\d+/g) || []).join(',') + (is.at ? `|${Math.round(is.at.x)},${Math.round(is.at.y)}` : '');
export function visibleIssues(list) {
  const always = kindsOff(), d = pdiag(), lvOff = levelsOff(), out = [];
  for (const is of list) {
    if (lvOff.has(is.level) || Object.hasOwn(always, is.kind) || Object.hasOwn(d.off, is.kind)) continue;
    const ok = d.ok[is.kind];
    if (ok && is.uids.length) {
      const seen = new Set(ok.uids), uids = is.uids.filter(u => !seen.has(u));
      if (!uids.length) continue;
      out.push(uids.length < is.uids.length ? { ...is, uids, okCount: is.uids.length - uids.length } : is);
    } else if (!(ok && !is.uids.length && ok.sig && ok.sig === sigOf(is))) out.push(is);
  }
  return out;
}
function changeDiag(fn) {
  const p = app.project;
  if (!p) return;
  p.diag ||= { off: {}, ok: {} };
  fn(p.diag);
  p.touch('diagnosis');
  merge();
  refreshSummaries();
}
const markOk = (is, uids = is.uids) => changeDiag(() => putOk(app.project, is, uids));
// Marks an issue, or some of its items, as ok in a project (the AI does it in its draft)
export function putOk(p, is, uids = is.uids) {
  p.diag ||= { off: {}, ok: {} };
  const e = p.diag.ok[is.kind] ||= { uids: [], sig: '', text: '' };
  e.text = is.text;
  if (is.uids.length) e.uids = [...new Set([...e.uids.filter(u => p.find(u)), ...uids])];
  else e.sig = sigOf(is);
}
// The kinds turned off in this computer, in every project: { kind: its text }; text null: on again
export const offAlways = () => ({ ...kindsOff() });
export function setOffAlways(kind, text) {
  const all = kindsOff();
  if (text === null) delete all[kind]; else all[kind] = text;
  store.set('diagKindsOff', { ...all });
  merge(); refreshSummaries();
}
function turnOff(kind, text, always) {
  asking = '';
  if (always) setOffAlways(kind, text);
  else changeDiag((d) => { d.off[kind] = text; });
}

const merge = () => {
  raw = [...fast, ...slow];
  issues = visibleIssues(raw).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  badge();
  render();
};
const refreshSummaries = () => { for (const [sel, purpose] of [['#dlgExport', 'export'], ['#dlgTest', 'test'], ['#dlgSpTest', 'test'], ['#dlgSp', 'export']]) if ($(sel)?.open) summary($(sel), purpose); };
function runFast() { clearTimeout(fastTimer); if (!app.project) return; fast = runChecks(ctxFor('live', 'fast')); merge(); }
function runSlow() {
  clearTimeout(slowTimer);
  if (!app.project) return;
  let more = false;                                        // (a check with too much to look at goes on a moment later)
  slow = runChecks({ ...ctxFor('live', 'slow'), again: () => { more = true; } });
  if (more) slowTimer = setTimeout(runSlow, 600);
  lastCam = app.vp?.camera.position.clone() || null;
  merge();
}

// The issues of a project now, of every kind, without the ones the user turned off. scene: where its items are, when it is not the one on the map
// (the draft of the AI: js/ai/scene.js)
export const issuesOf = (p, scene = app.editor) => visibleIssues(runChecks({ ...ctxFor('live', 'all', p), editor: scene }));

// Runs again a moment after the project changes (the slow checks a bit later)
export function requestDiagnosis() {
  clearTimeout(fastTimer); clearTimeout(slowTimer);
  fastTimer = setTimeout(runFast, 500);
  slowTimer = setTimeout(runSlow, 2000);
  scheduleStreaming();
}

function badge() {
  const b = $('#diagBadge');
  if (!b) return;
  const n = countLevels(issues), shown = n.error + n.warn;
  b.hidden = !shown;
  b.textContent = shown > 99 ? '99+' : String(shown);
  b.classList.toggle('warn', !n.error);
}

function render() {
  const list = $('#diagList');
  if (!list || !panelOpen()) return;
  const n = countLevels(issues), lvOff = levelsOff();
  for (const lv of LEVELS) {
    const chip = $(`#diagFilters [data-level="${lv}"]`);
    if (!chip) continue;
    chip.querySelector('b').textContent = n[lv];
    chip.setAttribute('aria-pressed', String(!off.has(lv)));
    chip.hidden = lvOff.has(lv);
  }
  renderLevelOff(lvOff);
  const shown = issues.map((is, i) => [is, i]).filter(([is]) => !off.has(is.level));
  if (!shown.length) list.innerHTML = `<div class="diag-empty">${esc(issues.length ? t('Nada nos níveis escolhidos.') : t('Nenhum problema encontrado.'))}</div>`;
  else list.innerHTML = shown.map(([is, i]) => {
    const key = is.kind + '|' + is.text, many = is.uids.length > 1, open = many && opened.has(key);
    const okOne = t('Marcar este item como ok');
    const items = open ? `<ul class="diag-items">${is.uids.slice(0, 200).map(u => `<li><button type="button" data-item="${esc(u)}">${esc(itemLabel(app.project, u, app.gd))}</button>`
      + `<button type="button" class="diag-ok-one" data-ok-item="${i}" data-uid="${esc(u)}" title="${esc(okOne)}" aria-label="${esc(okOne)}"><svg><use href="#i-check"/></svg></button></li>`).join('')}`
      + `${is.uids.length > 200 ? `<li class="diag-cut">${esc(t('Outros itens: {0}', is.uids.length - 200))}</li>` : ''}</ul>` : '';
    const acts = (is.fix ? `<button type="button" class="btn small" data-fix="${i}">${esc(is.fix.label)}</button>` : '')
      + (is.link ? `<button type="button" class="link-btn diag-link" data-url="${esc(is.link.url)}" title="${esc(is.link.url)}" translate="no">${esc(is.link.text)}</button>` : '')
      + (many ? `<button type="button" class="link-btn" data-more="${i}" aria-expanded="${open}">${esc(open ? t('Esconder os itens') : t('Ver os itens'))}</button>` : '')
      + `<button type="button" class="link-btn" data-ok="${i}" title="${esc(is.uids.length ? t('Tira da lista os itens de agora. Um item novo com o mesmo problema faz o aviso voltar.') : t('Tira da lista enquanto o problema for o mesmo.'))}">${esc(t('Marcar como ok'))}</button>`
      + `<button type="button" class="link-btn" data-off="${i}" aria-expanded="${asking === key}">${esc(t('Desativar'))}</button>`;
    const offRow = asking === key ? `<div class="diag-offrow"><span>${esc(t('Desativar este diagnóstico:'))}</span>`
      + `<button type="button" class="btn small" data-off-here="${i}">${esc(t('Neste projeto'))}</button>`
      + `<button type="button" class="btn small" data-off-always="${i}" title="${esc(t('Em todos os projetos, neste computador'))}">${esc(t('Sempre'))}</button>`
      + `<button type="button" class="link-btn" data-off-cancel>${esc(t('Cancelar'))}</button></div>` : '';
    const okNote = is.okCount ? `<div class="diag-oknote">${esc(t('Itens marcados como ok: {0}', is.okCount))}</div>` : '';
    return `<div class="diag-issue lvl-${is.level}"><div class="diag-row"><button type="button" class="diag-main" data-go="${i}" title="${esc(t('Selecionar e ir até lá'))}"><i class="diag-dot"></i><span>${esc(is.text)}</span></button>`
      + `${is.uids.length ? `<span class="diag-count">${is.uids.length}</span>` : ''}</div>${okNote}<div class="diag-actions">${acts}</div>${offRow}${items}</div>`;
  }).join('');
  renderHidden(list);
  const ctx = ctxFor('live', 'fast');
  const parts = ctx.mode === 'mp' ? [SERVER_NAMES[ctx.server], ctx.streamer ? 'CreateDynamicObject (streamer)' : 'CreateObject', ...(client ? [`${t('Cliente')} ${client}`] : [])] : [];
  $('#diagNote').textContent = [parts.length ? t('Conferido para: {0}.', parts.join(' · ')) : '', ground?.busy ? t('Lendo as colisões do jogo para conferir a superfície.') : ''].filter(Boolean).join(' ');
}

// Turning off a whole level: a button beside the level filters and, when asked, the level and where (this project or always)
function renderLevelOff(lvOff) {
  const f = $('#diagFilters');
  if (!f) return;
  let btn = $('#diagLvlOff'), row = $('#diagLvlRow');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'diagLvlOff'; btn.className = 'link-btn diag-lvl-btn'; btn.setAttribute('translate', 'no');
    f.append(btn);
  }
  if (!row) {
    row = document.createElement('div');
    row.id = 'diagLvlRow'; row.className = 'diag-offrow diag-lvlrow'; row.setAttribute('translate', 'no');
    f.after(row);
  }
  const left = LEVELS.filter(l => !lvOff.has(l)), open = asking === 'level' && left.length > 0;
  btn.hidden = !left.length;
  btn.textContent = t('Desativar um nível');
  btn.title = t('Desativa todos os erros, todos os avisos ou todas as dicas');
  btn.setAttribute('aria-expanded', String(open));
  const keep = row.querySelector('select')?.value;
  row.hidden = !open;
  row.innerHTML = open ? `<span>${esc(t('Desativar o nível inteiro:'))}</span>`
    + `<select aria-label="${esc(t('Nível'))}">${left.map(l => `<option value="${l}"${l === keep ? ' selected' : ''}>${esc(t(LEVEL_NAMES[l]))}</option>`).join('')}</select>`
    + `<button type="button" class="btn small" data-lvl-here>${esc(t('Neste projeto'))}</button>`
    + `<button type="button" class="btn small" data-lvl-always title="${esc(t('Em todos os projetos, neste computador'))}">${esc(t('Sempre'))}</button>`
    + `<button type="button" class="link-btn" data-off-cancel>${esc(t('Cancelar'))}</button>` : '';
}

// What is turned off or marked as ok, below the list: each one can be turned on or shown again
function renderHidden(list) {
  let box = $('#diagHidden');
  if (!box) {
    box = document.createElement('div');
    box.id = 'diagHidden'; box.className = 'diag-hidden'; box.setAttribute('translate', 'no');
    list.after(box);
  }
  const mode = isMp() ? 'mp' : 'sp', always = kindsOff(), d = pdiag(), rows = [];
  const lvOf = (k) => (k.startsWith('level:') ? k.slice(6) : '');
  const mine = (k) => !!lvOf(k) || checkModes(k.split(':')[0]).includes(mode);
  const textOf = (k, saved) => (LEVEL_ALL[lvOf(k)] ? t(LEVEL_ALL[lvOf(k)]) : raw.find(x => x.kind === k)?.text || saved || k);
  for (const [k, txt] of Object.entries(always)) if (mine(k)) rows.push({ k, text: textOf(k, txt), what: t('Desativado sempre'), btn: t('Reativar'), act: 'on-always' });
  for (const [k, txt] of Object.entries(d.off)) rows.push({ k, text: textOf(k, txt), what: t('Desativado neste projeto'), btn: t('Reativar'), act: 'on-here' });
  for (const [k, e] of Object.entries(d.ok)) {
    const n = e.uids.filter(u => app.project.find(u)).length;
    if (n || e.sig) rows.push({ k, text: textOf(k, e.text), what: n ? t('Itens marcados como ok: {0}', n) : t('Marcado como ok'), btn: t('Mostrar de novo'), act: 'show' });
  }
  rows.sort((a, b) => !!lvOf(b.k) - !!lvOf(a.k));   // the whole levels first
  box.hidden = !rows.length;
  box.innerHTML = rows.length ? `<button type="button" class="link-btn" data-hidden-toggle aria-expanded="${hiddenOpen}">${esc(t('Desativados e marcados como ok: {0}', rows.length))}</button>`
    + (hiddenOpen ? `<ul>${rows.map(r => `<li><span class="diag-h-text">${esc(r.text)}</span><span class="diag-h-what">${esc(r.what)}</span>`
      + `<button type="button" class="btn small" data-${r.act}="${esc(r.k)}">${esc(r.btn)}</button></li>`).join('')}</ul>` : '') : '';
}

// Takes the camera to an issue: its items selected (those the 3D view has and the map list does not hide or lock), or its place
function goTo(is, uids = is.uids) {
  const ed = app.editor, p = app.project;
  const here = uids.filter(u => p.find(u) && ed.nodes.has(u)).slice(0, 500), free = here.filter(u => !ed.listBlocked(u));
  if (free.length) { ed.select(free); ed.focusSelection(); return; }
  if (here.length) {
    // hidden or locked in the map list: they are not selected, and the camera goes to where they are
    const box = new THREE.Box3();
    for (const u of here) box.expandByPoint(ed.nodes.get(u).position);
    ed.focusBox(box.expandByScalar(5));
    return;
  }
  if (uids.some(u => p.kindOf(u) === 'textDraws')) { openTextDrawEditor(); return; }
  const removed = uids.map(u => p.find(u)).filter(o => o && p.kindOf(o.uid) === 'removed');
  if (removed.length) { ed.focusBox(new THREE.Box3().setFromPoints(removed.slice(0, 1).map(r => new THREE.Vector3(r.x, r.y, r.z))).expandByScalar(25)); return; }
  const water = uids.find(u => p.kindOf(u) === 'waters');
  if (water) { app.emit('water-select', water); return; }
  if (is.node) { showTrafficPoint(is.node).then(ok => { if (!ok && is.at) ed.focusBox(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(is.at.x, is.at.y, is.at.z), new THREE.Vector3(6, 6, 4))); }); return; }
  if (is.open) { is.open(); return; }                        // (a check of a window: it opens there, as the Radar and map tab)
  if (is.at) ed.focusBox(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(is.at.x, is.at.y, is.at.z), new THREE.Vector3(60, 60, 20)));
}

// Extras some checks need: the names of the other projects (export names) and the SA-MP client of the test
async function refreshExtras() {
  if (Date.now() - extrasAt < 20000 || !isMp()) return;
  extrasAt = Date.now();
  try { others = ((await listProjects()).projects || []).map(x => x.name); } catch { /* no list */ }
  try {
    const i = await (await fetch('/api/test/info')).json();
    client = i.sampVersion || (i.clients || []).find(c => c.id === i.clientId)?.version || '';
    if (client === '?') client = '';
    testKind = i.serverKind || '';
  } catch { /* no test info */ }
  runFast();
}

export function openDiagnosisPanel() {
  render();
  runFast(); runSlow();
  refreshExtras();
}

// ---------------------------------------------------------------------------------------------- summary before export and test
function summary(dlg, purpose) {
  if (!dlg?.open) return;
  const list = visibleIssues(runChecks(ctxFor(purpose, 'all')));
  const n = countLevels(list);
  let box = dlg.querySelector('.diag-summary');
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('translate', 'no');
    const head = dlg.querySelector('.dialog-head');
    if (head) head.after(box); else dlg.prepend(box);
  }
  box.className = 'diag-summary lvl-' + (n.error ? 'error' : n.warn ? 'warn' : n.hint ? 'hint' : 'ok');
  const counts = LEVELS.filter(l => n[l]).map(l => t(LEVEL_KEYS[l], n[l])).join(' · ');
  const top = list.filter(x => x.level !== 'hint').slice(0, dlg.id === 'dlgTest' ? 2 : 3);
  box.innerHTML = `<div class="diag-sum-line"><i class="diag-dot"></i><b>${esc(t('Diagnóstico do mapa'))}</b><span>${esc(counts || t('Nenhum problema encontrado.'))}</span>`
    + `${list.length ? `<button type="button" class="link-btn" data-diag-open>${esc(t('Ver a lista'))}</button>` : ''}</div>`
    + (top.length ? `<ul>${top.map(x => `<li>${esc(x.text)}${x.uids.length > 1 ? ` (${x.uids.length})` : ''}</li>`).join('')}</ul>` : '');
}

// ---------------------------------------------------------------------------------------------- streaming layer (Multiplayer)
let overlay = null, grid = null, streamOn = false, hereAt = 0;
function setStreaming(on) {
  streamOn = !!on && isMp();
  overlay ||= new StreamingOverlay(app.vp.scene);
  overlay.show(streamOn);
  const lg = $('#streamLegend');
  if (lg) lg.hidden = !streamOn;
  if (streamOn) buildStreaming(); else { overlay.build(null); grid = null; }
}
function scheduleStreaming() { clearTimeout(streamTimer); if (streamOn) streamTimer = setTimeout(buildStreaming, 800); }
function buildStreaming() {
  clearTimeout(streamTimer);
  if (!streamOn || !app.project) return;
  const ctx = ctxFor('live', 'fast');
  grid = densityGrid(ctx.project, { streamer: ctx.streamer, gd: ctx.gd });
  const { late, wasted } = distanceMismatch(ctx.project, ctx.gd, ctx.streamer);
  overlay.build(grid, [...late, ...wasted].map(x => x.o));
  const lg = $('#streamLegend');
  if (!lg) return;
  const pct = ['< 50%', '50 – 80%', '80 – 100%', '> 100%'];
  lg.innerHTML = `<div class="sl-title">${esc(t('Densidade de streaming'))}</div>`
    + (grid ? `<div>${esc(limitText(grid, ctx.streamer, ctx.server))}</div>`
      + `<div class="sl-bands">${BANDS.map((b, k) => `<span><i style="background:#${b[1].toString(16).padStart(6, '0')}"></i>${pct[k]}</span>`).join('')}</div>`
      + `<div>${esc(t('Aqui:'))} <b id="slHere">0</b> · ${esc(t('Pior lugar:'))} <b>${grid.max}</b> <button type="button" class="link-btn" data-sl-go>${esc(t('Ir'))}</button></div>`
      + (late.length + wasted.length ? `<div class="sl-marks"><i></i>${esc(t('Objetos com a distância de stream a ajustar: {0}', late.length + wasted.length))}</div>` : '')
      : `<div>${esc(t('O projeto não tem objetos.'))}</div>`);
  hereAt = 0;
}

// ---------------------------------------------------------------------------------------------- setup
export function setupDiagnosis() {
  loadObjectDat(app.gd).then(() => requestDiagnosis());
  // the ground of the whole map: when the collision a place needs has been read, the checks run again
  ground = sharedGround(app.gd, app.streamer);
  if (ground) ground.onReady = () => { requestDiagnosis(); setTimeout(refreshSummaries, 2100); };
  const ed = app.editor;
  ed.on('change', () => requestDiagnosis());
  app.on('game-data', () => requestDiagnosis());           // the other mods of the game that are shown, or their order, changed (ui/gameMods.js)
  app.on('mods', () => requestDiagnosis());
  app.on('radar', (why) => { if (why === 'inputs') requestDiagnosis(); });   // the squares of the radar the project changes were found (ui/radarState.js)
  // another project opened (setProject only tells the selection)
  ed.on('selection', () => { if (app.project !== lastProject) { lastProject = app.project; extrasAt = 0; requestDiagnosis(); } });
  lastProject = app.project;
  onLanguageChange(() => { runFast(); runSlow(); if (streamOn) buildStreaming(); });

  $('#diagFilters')?.addEventListener('click', (e) => {
    const c = e.target.closest('[data-level]');
    if (!c) return;
    const lv = c.dataset.level;
    off.has(lv) ? off.delete(lv) : off.add(lv);
    store.set('diagOff', [...off]);
    render();
  });
  $('#diagRefresh')?.addEventListener('click', () => { extrasAt = 0; openDiagnosisPanel(); });
  $('#popDiagnosis')?.addEventListener('click', (e) => {
    const b = e.target.closest('#diagList button, #diagHidden button, #diagLvlOff, #diagLvlRow button');
    if (!b) return;
    if (b.id === 'diagLvlOff') { asking = asking === 'level' ? '' : 'level'; render(); return; }
    if (b.dataset.lvlHere !== undefined || b.dataset.lvlAlways !== undefined) {
      const lv = $('#diagLvlRow select')?.value;
      if (LEVEL_ALL[lv]) turnOff('level:' + lv, LEVEL_ALL[lv], b.dataset.lvlAlways !== undefined);
      return;
    }
    if (b.dataset.url) { postJSON('/api/open_url', { url: b.dataset.url }).catch(() => window.open(b.dataset.url, '_blank', 'noopener')); return; }
    const is = issues[+(b.dataset.ok ?? b.dataset.okItem ?? b.dataset.off ?? b.dataset.offHere ?? b.dataset.offAlways ?? -1)];
    if (b.dataset.ok !== undefined) { markOk(is); return; }
    if (b.dataset.okItem !== undefined) { markOk(is, [b.dataset.uid]); return; }
    if (b.dataset.off !== undefined) { const key = is.kind + '|' + is.text; asking = asking === key ? '' : key; render(); return; }
    if (b.dataset.offHere !== undefined || b.dataset.offAlways !== undefined) { turnOff(is.kind, is.text, b.dataset.offAlways !== undefined); return; }
    if (b.hasAttribute('data-off-cancel')) { asking = ''; render(); return; }
    if (b.hasAttribute('data-hidden-toggle')) { hiddenOpen = !hiddenOpen; render(); return; }
    if (b.dataset.onAlways) { setOffAlways(b.dataset.onAlways, null); return; }
    if (b.dataset.onHere) { const k = b.dataset.onHere; changeDiag((d) => { delete d.off[k]; }); return; }
    if (b.dataset.show) { const k = b.dataset.show; changeDiag((d) => { delete d.ok[k]; }); return; }
    if (b.dataset.go !== undefined) goTo(issues[+b.dataset.go]);
    else if (b.dataset.item) goTo({}, [b.dataset.item]);
    else if (b.dataset.more !== undefined) {
      const is = issues[+b.dataset.more], key = is.kind + '|' + is.text;
      opened.has(key) ? opened.delete(key) : opened.add(key);
      render();
    } else if (b.dataset.fix !== undefined) {
      const is = issues[+b.dataset.fix];
      // with items marked as ok the fix takes only the others (a fix that does not look at its argument takes them all)
      try {
        const done = is.fix.run(is.okCount ? new Set(is.uids) : null);
        // (a fix that asks first, as the one of modloader.ini, tells by itself what it did)
        if (done instanceof Promise) done.then(() => { runFast(); runSlow(); });
        else if (done === false) toast('Nada mudou: os itens estão escondidos ou travados na lista do mapa.', 'warn', 5000);
        else toast(t('Corrigido: {0}', is.fix.label));
      } catch (err) { toast(String(err.message || err), 'error'); }
      runFast(); slowTimer = setTimeout(runSlow, 300);
    }
  });
  // The slow checks that depend on the camera (items under the ground) follow it while the panel is open
  setInterval(() => {
    const c = app.vp?.camera.position;
    if (!panelOpen() || !c || app.vp.fly?.looking || app.vp.fly?.panning || app.vp.fly?.keys?.size) return;
    if (!lastCam || lastCam.distanceTo(c) > 80) runSlow();
  }, 3000);

  // Summary at the top of the windows that export or test
  const watch = (sel, purpose) => {
    const d = $(sel);
    if (!d) return;
    new MutationObserver(() => summary(d, purpose)).observe(d, { attributes: true, attributeFilter: ['open'] });
    d.addEventListener('click', (e) => {
      if (!e.target.closest('[data-diag-open]')) return;
      d.close();
      setTimeout(() => $('#btnDiagnosis')?.click(), 0);
    });
  };
  watch('#dlgExport', 'export'); watch('#dlgTest', 'test'); watch('#dlgSpTest', 'test'); watch('#dlgSp', 'export');
  $('#dlgExport')?.addEventListener('change', (e) => { if (e.target.name === 'exFn' || e.target.name === 'exServer' || e.target.id === 'exAnsi') { summary($('#dlgExport'), 'export'); scheduleStreaming(); runFast(); } });
  $('#testStreamer')?.addEventListener('change', () => summary($('#dlgTest'), 'test'));

  // Streaming layer: View menu, Multiplayer only
  const box = $('#showStreaming');
  if (box && isMp()) {
    box.checked = !!store.get('streamView', false);
    box.addEventListener('change', () => { store.set('streamView', box.checked); setStreaming(box.checked); });
    if (box.checked) setStreaming(true);
    $('#streamLegend')?.addEventListener('click', (e) => {
      if (!e.target.closest('[data-sl-go]') || !grid?.worst) return;
      const w = grid.worst;
      app.editor.focusBox(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(w.x, w.y, w.z), new THREE.Vector3(80, 80, 20)));
    });
    app.vp.onFrame(() => {
      if (!streamOn || !grid) return;
      const now = performance.now();
      if (now - hereAt < 250) return;
      hereAt = now;
      const c = app.vp.camera.position, el = $('#slHere');
      if (el) el.textContent = grid.countAt(c.x, c.y);
    });
  }
}
