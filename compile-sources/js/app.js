// SPDX-License-Identifier: MPL-2.0
// SA Map Studio: program startup and the part of the interface that ties everything together
// (toolbar, view, teleport, tabs, project list, shortcuts).
import * as THREE from 'three';
import { GameData, GameFS } from './world/gamedata.js';
import { ModelCache } from './world/models.js';
import { WorldStreamer } from './world/streamer.js';
import { ProceduralVegetation } from './world/vegetation.js';
import { Viewport, buildWater, isTyping } from './editor/viewport.js';
import { Editor } from './editor/editor.js';
import { Project } from './editor/project.js';
import { Thumbnails } from './editor/thumbs.js';
import { prepareGameAssets } from './editor/gameAssets.js';
import { TextureLibrary } from './editor/textures.js';
import { WORLD_PLACES, INTERIOR_PLACES, PLACES, regionOf } from './editor/places.js';
import { isText } from './editor/materials.js';
import { app, $, $$, esc, fmt, store, toast, copyText, modelLabel, parseCoords, postJSON, showConfirm, installLimitClamp } from './ui/common.js';
import { setupProjects, openInitialProject, saveNow, saveToLeave, autosaveOnClose } from './ui/projects.js';
import { setupCatalog, renderCatalogRows } from './ui/catalog.js';
import { setupTexturesTab, renderTexRows, updateTarget } from './ui/texturesTab.js';
import { setupInspector, openCreate3DTextPanel, openCreateCheckpointPanel, renderInspector } from './ui/inspector.js';
import { setupCameras, stopPreview } from './ui/cameras.js';
import { setupExport, setupImport, setupTest } from './ui/dialogs.js';
import { initNpcOverlay } from './editor/npcOverlay.js';
import { setupAbout, AUTHORS, showNewsAfterUpdate } from './ui/about.js';
import { initUpdateCheck } from './ui/updateCheck.js';
import { setupLogsDialog } from './ui/logger.js';
import { setupAnimPicker } from './ui/animPicker.js';
import { setupSkinPicker } from './ui/skinPicker.js';
import { setupSpritePicker } from './ui/spritePicker.js';
import { initGangZoneDialog, openGangZoneDialog } from './ui/gangzoneDialog.js';
import { initAutoCreate } from './ui/autoCreate.js';
import { setupEditTools } from './ui/editTools.js';
import { setupBuilder } from './ui/builder.js';
import { applyTopbarLayout, openTopbarLayout } from './ui/topbarLayout.js';
import { tickParticles, showEffectNames } from './world/particlePreview.js';
import { startAttachLines } from './editor/attachLines.js';
import { objectAnims, tickObjectAnims } from './world/objectAnim.js';
import { startObjectLights } from './world/objectLights.js';
import { startObjectEffects } from './world/objectEffects.js';
import { initTextDrawEditor, openTextDrawEditor } from './ui/textdrawEditor.js';
import { initMapIconDialog, openMapIconDialog } from './ui/mapiconDialog.js';
import { initSoundDialog, openSoundDialog } from './ui/soundDialog.js';
import { initColorDialog, openColorDialog } from './ui/colorDialog.js';
import { installColorPicker } from './ui/colorPicker.js';
import { chooseMode, setupMode } from './ui/singleplayer.js';
import { startLibrary } from './ui/customModels.js';
import { t, translateText, initI18n, setLanguage, getLanguage, getLanguages, onLanguageChange, uiLocale } from './ui/i18n.js';

// Theme (dark by default): applied before the interface appears
document.documentElement.dataset.theme = store.get('theme', 'dark') === 'light' ? 'light' : 'dark';

let water = null;
let hintDismissed = false;

// Top bar: shows every label that fits; when space runs out, first tightens the
// spacing and then hides the least important labels, one at a time (the icons stay)
const TOPBAR_HIDE_ORDER = [
  '.brand', '.seg-btn[data-mode="texture"]', '.seg-btn[data-mode="rotate"]', '.seg-btn[data-mode="translate"]',
  '#btnSpace', '#btnPivot', '#btnSnap', '#btnProjects', '#btnMeasure', '#btnBuilder', '#btnSounds', '#btnColors', '#btn3DText', '#btnGangZones', '#btnTextDraws',
  '#btnMapIcons', '#btnCheckpoints', '#btnImport', '#btnView', '#btnGoto', '#btnExport', '#btnTest',
];

export function fitTopbar() {
  const bar = $('.topbar');
  if (!bar || !bar.clientWidth) return;
  const els = TOPBAR_HIDE_ORDER.map(s => bar.querySelector(s)).filter(Boolean);
  bar.classList.remove('tight');
  els.forEach(el => el.classList.remove('no-lbl'));
  const fits = () => bar.scrollWidth <= bar.clientWidth + 1;
  if (fits()) return;
  bar.classList.add('tight');
  for (const el of els) {
    if (fits()) return;
    el.classList.add('no-lbl');
  }
}

function setupTopbarFit() {
  // Readjusts only when the window stops changing size (measuring the bar recalculates the page layout)
  let timer = 0;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(fitTopbar, 120);
  };
  window.addEventListener('resize', schedule);
  document.fonts?.ready?.then(schedule);
  // Any label in the bar changes its text (World/Object, language switch): readjusts so the button spacing is kept
  // (not the whole bar: the project's card keeps its width whatever its save state says)
  const observer = new MutationObserver(schedule);
  document.querySelectorAll('.topbar .tools, .topbar .actions').forEach(el => observer.observe(el, { childList: true, subtree: true, characterData: true }));
  onLanguageChange(schedule);
  schedule();
}

// Top bar button that switches between the dark and the light theme
function setupTheme() {
  const btn = $('#btnTheme');
  if (!btn) return;
  const paint = () => {
    const light = document.documentElement.dataset.theme === 'light';
    const text = t(light ? 'Mudar para o tema escuro' : 'Mudar para o tema claro');
    btn.title = text;
    btn.setAttribute('aria-label', text);
    btn.querySelector('use').setAttribute('href', light ? '#i-moon' : '#i-sun');
  };
  btn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    store.set('theme', next);
    paint();
  };
  onLanguageChange(paint);
  paint();
}

// =====================================================================  abertura
async function boot() {
  const status = $('#bootStatus');
  // Same copyright line as the About dialog footer (never translated)
  $('#bootRights').textContent = `© ${new Date().getFullYear()} ${AUTHORS} · Mozilla Public License 2.0`;
  let cfg;
  try { cfg = await (await fetch('/api/config')).json(); }
  catch {
    await initI18n();
    status.textContent = 'Não consegui falar com o servidor. Abra o programa pelo SA Map Studio.exe (ou serve.py).'; status.classList.add('error'); return;
  }
  // Language before the interface appears: the one chosen by the user or the system's
  await initI18n(cfg.language);
  setupLanguageMenu();
  setupTheme();
  if (cfg.needsSetup || !cfg.ok) {
    showSetup(cfg.detectedPath || cfg.gtaPath || '', cfg.problem, cfg.needsSetup);
    return;
  }
  await begin(cfg);
  if (cfg.problem) toast(cfg.problem, 'warn', 8000);
}

// Asks Multiplayer or Singleplayer (every time the editor opens) and then loads the game
async function begin(cfg) {
  setBootProgress(null);
  $('#bootBody').hidden = true;
  const mode = await chooseMode();
  if (!mode) { showSetup(cfg.gtaPath || '', '', true); return; }
  Project.defaultMode = mode;
  $('#bootBody').hidden = false;
  await start(cfg);
}

async function browseGta(initial) {
  try { return await postJSON('/api/browse', { initial }); } catch { return { path: '' }; }
}

function setBootProgress(p) {
  const wrap = $('#bootIconWrap');
  if (!wrap) return;
  if (p === null || p === undefined) {
    wrap.classList.remove('is-syncing');
    wrap.style.removeProperty('--sync-time');
    const anims = wrap.getAnimations ? wrap.getAnimations({ subtree: true }) : [];
    for (const a of anims) {
      try { a.play(); } catch (_) {}
    }
  } else {
    wrap.classList.add('is-syncing');
    const clamped = Math.max(0, Math.min(1.0, +p || 0));
    wrap.style.setProperty('--sync-time', (clamped * 3.0).toFixed(3) + 's');
    const anims = wrap.getAnimations ? wrap.getAnimations({ subtree: true }) : [];
    for (const a of anims) {
      try {
        a.pause();
        a.currentTime = clamped * 3000;
      } catch (_) {}
    }
  }
}

function showSetup(path, problem, needsSetup) {
  setBootProgress(null);
  $('#bootBody').hidden = true;
  const form = $('#setupForm');
  form.hidden = false;
  $('#setupPath').value = path || '';
  const er = $('#setupError');
  if (problem && !needsSetup) {
    er.textContent = problem;
    er.hidden = false;
  } else {
    er.hidden = true;
    er.textContent = '';
  }
  $('#setupBrowse').onclick = async () => {
    const r = await browseGta($('#setupPath').value);
    if (!r.path) return;
    $('#setupPath').value = r.path;
    er.hidden = r.ok;
    er.textContent = r.problem || '';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const chosen = $('#setupPath').value.trim();
    if (!chosen) {
      er.textContent = 'Por favor, selecione a pasta onde o GTA San Andreas está instalado.';
      er.hidden = false;
      return;
    }
    const data = await postJSON('/api/config', { gtaPath: chosen });
    if (!data || !data.ok) {
      er.textContent = (data && data.error) || 'O caminho selecionado não é uma instalação válida do jogo.';
      er.hidden = false;
      return;
    }
    er.hidden = true;
    form.hidden = true;
    await begin({ gtaPath: data.gtaPath, ok: true });
  };
}

async function start(cfg) {
  const status = $('#bootStatus'), bar = $('#bootBar');
  const gd = new GameData(new GameFS('/gta/'));
  try {
    await gd.load((msg, p) => {
      status.textContent = msg;
      bar.style.width = Math.round(p * 100) + '%';
      setBootProgress(p);
    }, { singleplayer: Project.defaultMode === 'sp' });
  } catch (err) {
    // Goes back to the folder selection, showing the error, instead of freezing at startup
    setBootProgress(null);
    bar.style.width = '0%';
    showSetup(cfg.gtaPath || '', `Erro ao ler os arquivos do jogo: ${err.message}`, false);
    return;
  }
  // The pictures made from the game files (first run only) are ready before the editor and its example project ask for them
  await prepareGameAssets((msg, p) => { status.textContent = msg; bar.style.width = Math.round(p * 100) + '%'; setBootProgress(p); });
  setBootProgress(null);
  status.textContent = 'Abrindo o editor';
  $('#app').hidden = false;
  const vp = new Viewport($('#viewport'));
  const models = new ModelCache(gd, vp.renderer);
  const streamer = new WorldStreamer(gd, models, vp.scene);
  const vegetation = new ProceduralVegetation(gd, models, streamer, vp.scene);
  const thumbs = new Thumbnails(vp.renderer, models);
  thumbs.isIdle = () => !(vp.fly.looking || vp.fly.panning || vp.fly.keys.size > 0);
  Object.assign(app, { gd, vp, models, streamer, vegetation, thumbs, cfg });
  vp.onFrame(() => vegetation.update(vp.camera));
  try {
    water = buildWater(await gd.fs.text('data/water.dat'));
    vp.scene.add(water);
  } catch { /* no water */ }
  app.project = new Project('Meu mapa');
  const editor = new Editor({ viewport: vp, streamer, models, gamedata: gd, project: app.project, vegetation });
  app.editor = editor;
  // TXDs of texture swaps and project models do not leave memory
  models.pinnedTxds = () => app.project.objects.flatMap(o => (o.materials || []).filter(m => !isText(m)).map(m => String(m.txd || '').toLowerCase())).filter(t => t && t !== 'none');
  streamer.keepModels = () => [...app.project.objects, ...app.project.vehicles, ...(app.project.actors || [])].map(o => o.model || o.skin).concat(editor.placing ? [editor.placing.model] : []).concat(vegetation.keepModelIds());
  app.texlib = new TextureLibrary(gd);
  app.texlib.isBusy = () => streamer.stats.pending > 0 || streamer.loading > 0 || thumbs.queue.length > 0;
  // Thumbnails already on disk appear right away
  const have = await thumbs.loadIndex();
  app.texlib.setHave(have.tex);

  window.app = app;
  installColorPicker();

  setupProjects();
  setupToolbar(cfg);
  setupTabs();
  setupCatalog();
  setupTexturesTab();
  setupInspector();
  setupCameras();
  setupOutline();
  setupExport();
  setupMode();
  setupImport();
  setupTest();
  initNpcOverlay();
  setupKeys();
  setupAbout();
  // The logo opens the project page in the user's browser (the program window must not navigate away from the editor)
  $('#brandLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    const url = e.currentTarget.href;
    postJSON('/api/open_url', { url }).catch(() => window.open(url, '_blank', 'noopener'));
  });

  setupLogsDialog();
  setupAnimPicker();
  setupSkinPicker();
  setupSpritePicker();
  initGangZoneDialog(app);
  initTextDrawEditor(app);
  initMapIconDialog();
  initSoundDialog();
  initColorDialog();
  autosaveOnClose($('#dlgTextDraw'), 'textDraws');
  autosaveOnClose($('#dlgMapIcons'), 'mapIcons');
  autosaveOnClose($('#dlgGangZones'), 'gangZones');
  // The project summary on the right (and the selected item) shows what the edit windows changed, and the new name of a renamed project
  app.on('project-change', (ch) => { if (ch?.type === 'edit') renderInspector(); });
  app.on('project-renamed', () => renderInspector());
  await startLibrary();                                  // the own models, before the objects that use them
  app.on('own-models', () => renderInspector());
  await openInitialProject();
  $('#overlay').hidden = true;
  showNewsAfterUpdate().finally(() => initUpdateCheck());                                         // in the background, never delays the editor
  for (const w of gd.warnings) toast(w, 'warn', 6000);
  setInterval(updateHud, 250);

  // Heartbeat to the server done in a Worker: keeps going even if the screen is busy
  try {
    const src = `const p=()=>fetch(${JSON.stringify(location.origin + '/api/ping')},{cache:'no-store'}).catch(()=>{});p();setInterval(p,10000);`;
    new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch {
    const ping = () => fetch('/api/ping', { cache: 'no-store' }).catch(() => {});
    ping(); setInterval(ping, 10000);
  }
  window.samap = app;
}

// =====================================================================  toolbar and view
function setupToolbar(cfg) {
  const ed = app.editor, vp = app.vp, streamer = app.streamer;
  $$('[data-mode]').forEach(b => b.onclick = () => ed.setMode(b.dataset.mode));
  $('#btnSpace').onclick = () => ed.setSpace(ed.space === 'world' ? 'local' : 'world');
  ed.addEventListener('mode', updateToolButtons);
  updateToolButtons();
  setupPopover('#btnSnap', '#popSnap');
  setupPopover('#btnGoto', '#popGoto', () => setTimeout(() => $('#gotoInput')?.focus({ preventScroll: true }), 0));
  setupPopover('#btnView', '#popView');
  setupPopover('#btnPivot', '#popPivot');
  applyTopbarLayout();
  $('#btnTopbarLayout')?.addEventListener('click', () => { closePopovers(); openTopbarLayout(); });
  const snap = store.get('snap', { enabled: true, move: 0.1, rotate: 0.1, magnetic: true, magDist: 0.1, roads: true, roadDist: 8 });
  $('#snapOn').checked = snap.enabled ?? true; $('#snapMove').value = snap.move; $('#snapRot').value = snap.rotate;
  $('#snapMagnetic').checked = snap.magnetic ?? true; $('#snapMagDist').value = snap.magDist ?? 0.1;
  $('#snapRoads').checked = snap.roads ?? true; $('#snapRoadDist').value = snap.roadDist ?? 8;
  const applySnap = () => {
    const s = {
      enabled: $('#snapOn').checked,
      move: Math.max(0.01, +$('#snapMove').value || 0.1),
      rotate: Math.max(0.01, +$('#snapRot').value || 0.1),
      magnetic: $('#snapMagnetic').checked,
      magDist: Math.max(0.01, +$('#snapMagDist').value || 0.1),
      roads: $('#snapRoads').checked,
      roadDist: Math.min(30, Math.max(1, +$('#snapRoadDist').value || 8)),
    };
    ed.setSnap(s);
    store.set('snap', s);
  };
  ['#snapOn', '#snapMove', '#snapRot', '#snapMagnetic', '#snapMagDist', '#snapRoads', '#snapRoadDist'].forEach(s => {
    $(s).addEventListener('change', applySnap);
    $(s).addEventListener('input', applySnap);
  });
  applySnap();                                                                                    // the settings kept from the last time
  const rawSpeed = store.get('transformSpeed', { move: 1.0, rotate: 1.0 });
  ed.setTransformSpeed({ move: rawSpeed?.move ?? 1.0, rotate: rawSpeed?.rotate ?? 1.0 });
  $('#btnUndo').onclick = doUndo;
  $('#btnRedo').onclick = doRedo;
  if ($('#btnCheckpoints')) $('#btnCheckpoints').onclick = () => openCreateCheckpointPanel();
  if ($('#btnMapIcons')) $('#btnMapIcons').onclick = () => openMapIconDialog();
  if ($('#btnSounds')) $('#btnSounds').onclick = () => openSoundDialog();
  if ($('#btnColors')) $('#btnColors').onclick = () => openColorDialog();
  if ($('#btnGangZones')) $('#btnGangZones').onclick = () => openGangZoneDialog();
  initAutoCreate();
  setupEditTools();
  setupBuilder();
  installLimitClamp();
  if ($('#btnTextDraws')) $('#btnTextDraws').onclick = () => openTextDrawEditor();
  app.on('project-change', updateUndoButtons);
  app.on('project', updateUndoButtons);
  ed.on('extra-project-change', updateUndoButtons);
  ed.on('selection', updateUndoButtons);
  onLanguageChange(updateUndoButtons);

  // View
  // The crosshair in the middle of the 3D view: only while editing in the world, never over a window, dialog or notice
  let crosshairOn = false;
  const updateCrosshair = () => {
    const el = $('#crosshair');
    if (!el) return;
    const show = crosshairOn && !document.querySelector('dialog[open]') && !$('#app').hidden;
    if (el.hidden === show) el.hidden = !show;
  };
  vp.onFrame(updateCrosshair);
  vp.onFrame(() => tickParticles(performance.now() / 1000, vp.renderer.domElement.height));          // the clouds of the effect markers
  const attachLines = startAttachLines(ed, vp);
  vp.onFrame(() => tickObjectAnims(performance.now() / 1000, ed.models));                                 // what the game moves by itself
  const objectLights = startObjectLights(vp, ed.models, streamer, ed);
  const objectEffects = startObjectEffects(vp, ed.models, streamer, ed);
  vp.isBusy = () => ed.dragging || ed.directDragging || !!ed.placing;                                    // an item in the mouse moves at the full frame rate
  const view = store.get(
'view', { dist: 500, speed: 25, lod: true, water: true, vegetation: false, interiors: false, showSelectionBox: false, removeLod: true, autoCollapseSidebars: false, weather: 10, time: '10:00' });
  if (view.dist === 600 && !store.get('viewDist500', false)) { view.dist = 500; store.set('viewDist500', true); }
  const applyView = () => {
    const v = {
      dist: +$('#viewDist').value,
      speed: +$('#camSpeed').value,
      lod: $('#showLod').checked,
      water: $('#showWater').checked,
      vegetation: $('#showVegetation')?.checked ?? false,
      interiors: $('#showInteriors').checked,
      showSelectionBox: $('#showSelectionBox')?.checked ?? false,
      gizmoToCamera: $('#gizmoToCamera')?.checked ?? true,
      crosshair: $('#showCrosshair')?.checked ?? false,
      clickMark: $('#showClickMark')?.checked ?? true,
      fxNames: $('#showFxNames')?.checked ?? true,
      attachLines: $('#showAttachLines')?.checked ?? true,
      objectAnims: $('#showObjectAnims')?.checked ?? true,
      removeLod: $('#removeLod').checked,
      autoCollapseSidebars: $('#autoCollapseSidebars')?.checked ?? false,
      weather: Math.max(0, Math.min(45, +($('#viewWeather')?.value ?? 10) || 10)),
      time: $('#viewTime')?.value || '10:00',
    };
    $('#viewDistOut').textContent = v.dist + ' m';
    $('#camSpeedOut').textContent = v.speed;
    if (v.dist < streamer.settings.maxDistance || (!v.lod && streamer.settings.showLod)) streamer.trimNext = true;
    streamer.settings.maxDistance = v.dist;
    streamer.settings.showLod = v.lod;
    streamer.settings.interiors = v.interiors;
    streamer.invalidate();
    vp.setFogDistance(v.lod ? Math.max(v.dist * 2.5, 2500) : v.dist);
    vp.fly.speed = v.speed;
    if (water) water.visible = v.water && !v.interiors;
    if (app.vegetation) {
      const vegOn = v.vegetation && !v.interiors;
      app.vegetation.setEnabled(vegOn);
      if (!vegOn && ed.vegSelection?.length) ed.clearSelection();
    }
    ed.removeLodToo = v.removeLod;
    ed.gizmoToCamera = v.gizmoToCamera;
    ed.showClickMark = v.clickMark;
    showEffectNames(v.fxNames);
    attachLines.on = v.attachLines;
    objectAnims.on = objectLights.on = objectEffects.on = v.objectAnims;
    crosshairOn = v.crosshair;
    updateCrosshair();

    if (ed.showSelectionBox !== v.showSelectionBox) {
      ed.showSelectionBox = v.showSelectionBox;
      ed.refreshSelectionBoxes();
    }

    const timeParts = v.time.split(':').map(Number);
    const hour = isNaN(timeParts[0]) ? 10 : Math.max(0, Math.min(23, timeParts[0]));
    const minute = isNaN(timeParts[1]) ? 0 : Math.max(0, Math.min(59, timeParts[1]));
    vp.setEnvironment(v.weather, hour, minute, v.interiors);
    objectLights.hour = hour + minute / 60;

    // Syncs with the map test options
    const testSaved = store.get('test', {});
    testSaved.weather = v.weather;
    testSaved.time = v.time;
    store.set('test', testSaved);
    if ($('#testWeather') && document.activeElement !== $('#testWeather')) $('#testWeather').value = v.weather;
    if ($('#testTime') && document.activeElement !== $('#testTime')) $('#testTime').value = v.time;

    store.set('view', v);
  };
  $('#viewDist').value = view.dist; $('#camSpeed').value = view.speed; $('#showLod').checked = view.lod;
  $('#showWater').checked = view.water; if ($('#showVegetation')) $('#showVegetation').checked = view.vegetation === true; $('#showInteriors').checked = view.interiors; $('#removeLod').checked = view.removeLod;
  if ($('#showSelectionBox')) $('#showSelectionBox').checked = view.showSelectionBox === true;
  if ($('#gizmoToCamera')) $('#gizmoToCamera').checked = view.gizmoToCamera !== false;
  if ($('#showCrosshair')) $('#showCrosshair').checked = view.crosshair === true;
  if ($('#showClickMark')) $('#showClickMark').checked = view.clickMark !== false;
  if ($('#showFxNames')) $('#showFxNames').checked = view.fxNames !== false;
  if ($('#showAttachLines')) $('#showAttachLines').checked = view.attachLines !== false;
  if ($('#showObjectAnims')) $('#showObjectAnims').checked = view.objectAnims !== false;
  if ($('#autoCollapseSidebars')) $('#autoCollapseSidebars').checked = view.autoCollapseSidebars ?? false;
  if ($('#viewWeather')) $('#viewWeather').value = view.weather !== undefined ? view.weather : 10;
  if ($('#viewTime')) $('#viewTime').value = view.time || '10:00';
  ['#viewDist', '#camSpeed', '#showLod', '#showWater', '#showVegetation', '#showInteriors', '#showSelectionBox', '#gizmoToCamera', '#showCrosshair', '#showClickMark', '#showFxNames', '#showAttachLines', '#showObjectAnims', '#removeLod', '#autoCollapseSidebars', '#viewWeather', '#viewTime'].forEach(s => {
    const el = $(s);
    if (el) el.addEventListener('input', applyView);
    if (el) el.addEventListener('change', applyView);
  });
  $('#testWeather')?.addEventListener('input', () => {
    if ($('#viewWeather') && $('#viewWeather').value !== $('#testWeather').value) {
      $('#viewWeather').value = $('#testWeather').value;
      applyView();
    }
  });
  $('#testTime')?.addEventListener('input', () => {
    if ($('#viewTime') && $('#viewTime').value !== $('#testTime').value) {
      $('#viewTime').value = $('#testTime').value;
      applyView();
    }
  });
  applyView();
  app.on('view-interiors', (on) => { if ($('#showInteriors').checked !== on) { $('#showInteriors').checked = on; applyView(); } });
  vp.fly.onSpeed = (s) => { $('#camSpeed').value = Math.round(Math.min(300, s)); $('#camSpeedOut').textContent = Math.round(s); };
  if ($('#testGtaPath')) $('#testGtaPath').value = cfg.gtaPath || '';
  if ($('#gtaInfo')) $('#gtaInfo').textContent = `Pasta do GTA: ${cfg.gtaPath} · ${app.gd.instances.length.toLocaleString(uiLocale())} objetos no mapa`;
  const btnChange = $('#btnChangeGta');
  if (btnChange) btnChange.onclick = () => { closePopovers(); changeGtaFolder(); };

  // Independent collapsing of the side menus via the inner edges
  let leftCollapsed = false;
  let rightCollapsed = false;
  let autoCollapsedPrevLeft = false;
  let autoCollapsedPrevRight = false;

  const setLeftCollapsed = (collapsed, isAuto = false) => {
    if (leftCollapsed === collapsed) return;
    leftCollapsed = collapsed;
    const appEl = $('#app');
    if (appEl) appEl.classList.toggle('sidebar-left-collapsed', collapsed);
    const btn = $('#btnToggleLeftSidebar');
    if (btn) {
      btn.classList.toggle('collapsed', collapsed);
      btn.title = collapsed ? 'Expandir menu esquerdo' : 'Recolher menu esquerdo';
      btn.setAttribute('aria-label', btn.title);
    }
    vp.resize();
  };

  const setRightCollapsed = (collapsed, isAuto = false) => {
    if (rightCollapsed === collapsed) return;
    rightCollapsed = collapsed;
    const appEl = $('#app');
    if (appEl) appEl.classList.toggle('sidebar-right-collapsed', collapsed);
    const btn = $('#btnToggleRightSidebar');
    if (btn) {
      btn.classList.toggle('collapsed', collapsed);
      btn.title = collapsed ? 'Expandir menu direito' : 'Recolher menu direito';
      btn.setAttribute('aria-label', btn.title);
    }
    vp.resize();
  };

  setupTopbarFit();

  $('#btnToggleLeftSidebar')?.addEventListener('click', () => setLeftCollapsed(!leftCollapsed));
  app.on('expand-sidebar', (side) => { if (side === 'left') setLeftCollapsed(false); else setRightCollapsed(false); });
  $('#btnToggleRightSidebar')?.addEventListener('click', () => setRightCollapsed(!rightCollapsed));

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F10' && !isTyping(e)) {
      e.preventDefault();
      const shouldCollapse = !(leftCollapsed && rightCollapsed);
      setLeftCollapsed(shouldCollapse);
      setRightCollapsed(shouldCollapse);
    }
  });

  // Automatic collapsing during camera movement
  vp.fly.onActivity = (isMoving) => {
    const shouldAuto = $('#autoCollapseSidebars')?.checked ?? false;
    if (!shouldAuto) return;
    if (isMoving) {
      if (!leftCollapsed || !rightCollapsed) {
        autoCollapsedPrevLeft = !leftCollapsed;
        autoCollapsedPrevRight = !rightCollapsed;
        setLeftCollapsed(true, true);
        setRightCollapsed(true, true);
      }
    } else {
      if (autoCollapsedPrevLeft) { setLeftCollapsed(false, true); autoCollapsedPrevLeft = false; }
      if (autoCollapsedPrevRight) { setRightCollapsed(false, true); autoCollapsedPrevRight = false; }
    }
  };

  // Mouse click coordinates at the top of the right side menu
  const updateClickCoords = (eventOrPt) => {
    const pt = eventOrPt?.detail || eventOrPt;
    if (!pt) return;
    const x = Number(pt.x).toFixed(4);
    const y = Number(pt.y).toFixed(4);
    const z = Number(pt.z).toFixed(4);
    const elX = $('#ccX'), elY = $('#ccY'), elZ = $('#ccZ');
    if (elX) elX.textContent = x;
    if (elY) elY.textContent = y;
    if (elZ) elZ.textContent = z;
    const raw = `${x}, ${y}, ${z}`;
    const valEl = $('#clickCoordsValue');
    if (valEl) valEl.dataset.coords = raw;
  };
  ed.addEventListener('map-click-coords', updateClickCoords);

  const copyCurrentCoords = async () => {
    const valEl = $('#clickCoordsValue');
    const raw = valEl?.dataset?.coords || `${$('#ccX')?.textContent || '0.0000'}, ${$('#ccY')?.textContent || '0.0000'}, ${$('#ccZ')?.textContent || '0.0000'}`;
    await copyText(raw);
    toast(`Coordenadas copiadas: ${raw}`);
  };
  $('#btnGotoClickCoords')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const x = parseFloat($('#ccX')?.textContent || '0');
    const y = parseFloat($('#ccY')?.textContent || '0');
    const z = parseFloat($('#ccZ')?.textContent || '0');
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      const target = new THREE.Vector3(x, y, z);
      app.vp.camera.position.set(x, y - 10, z + 6);
      app.vp.fly.lookAt(target);
      app.streamer.invalidate();
      toast(`Câmera teleportada para (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
    }
  });
  $('#btnCopyClickCoords')?.addEventListener('click', (e) => {
    e.stopPropagation();
    copyCurrentCoords();
  });
  $('#clickCoordsValue')?.addEventListener('click', () => {
    copyCurrentCoords();
  });

  // Places and teleport (World locations and Interiors)
  let activeGotoTab = store.get('gotoTab', 'world');
  let activeGotoCat = 'Todos';
  const placesEl = $('#placesList');
  const catEl = $('#gotoCategories');
  const searchEl = $('#gotoSearch');
  const tabWorld = $('#gotoTabWorld');
  const tabInteriors = $('#gotoTabInteriors');

  const getSourceList = () => activeGotoTab === 'interiors' ? INTERIOR_PLACES : WORLD_PLACES;

  const renderGotoCategories = () => {
    if (!catEl) return;
    const list = getSourceList();
    const cats = ['Todos', ...new Set(list.map(p => p.category || p.area).filter(Boolean))];
    if (!cats.includes(activeGotoCat)) activeGotoCat = 'Todos';
    catEl.innerHTML = cats.map(c => `<button type="button" class="goto-cat-btn ${c === activeGotoCat ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  };

  // A name is found in Portuguese and as the list shows it, in the language of the interface
  const bothNames = (s) => (s ? `${s} ${translateText(s)}` : '');
  const renderGotoList = () => {
    if (!placesEl) return;
    const list = getSourceList();
    const q = (searchEl?.value || '').trim().toLowerCase();
    const filtered = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const pCat = p.category || p.area || '';
      if (activeGotoCat !== 'Todos' && pCat !== activeGotoCat) continue;
      if (q) {
        const text = `${bothNames(p.name)} ${bothNames(p.area)} ${bothNames(pCat)} ${p.interior !== undefined ? 'interior ' + p.interior : ''}`.toLowerCase();
        if (!text.includes(q)) continue;
      }
      filtered.push({ p, i });
    }

    if (!filtered.length) {
      placesEl.innerHTML = `<div style="grid-column: 1 / -1; padding: 16px; text-align: center; color: var(--paper-mute); font-size: 12px;">Nenhum destino encontrado</div>`;
      return;
    }

    placesEl.innerHTML = filtered.map(({ p, i }) => {
      const isInt = p.interior !== undefined;
      return `<button type="button" class="place" data-tab="${activeGotoTab}" data-i="${i}" title="${esc(p.name)}">
        <span class="place-name">${esc(p.name)}</span>
        <div class="place-meta">
          <small>${esc(p.area)}</small>
          ${isInt ? `<span class="badge-int">Int ${p.interior}</span>` : ''}
        </div>
      </button>`;
    }).join('');
  };

  const updateGotoUI = () => {
    tabWorld?.classList.toggle('active', activeGotoTab === 'world');
    tabInteriors?.classList.toggle('active', activeGotoTab === 'interiors');
    renderGotoCategories();
    renderGotoList();
  };

  tabWorld?.addEventListener('click', () => {
    activeGotoTab = 'world';
    activeGotoCat = 'Todos';
    store.set('gotoTab', 'world');
    updateGotoUI();
  });
  tabInteriors?.addEventListener('click', () => {
    activeGotoTab = 'interiors';
    activeGotoCat = 'Todos';
    store.set('gotoTab', 'interiors');
    updateGotoUI();
  });
  catEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('.goto-cat-btn');
    if (!btn) return;
    activeGotoCat = btn.dataset.cat;
    catEl.querySelectorAll('.goto-cat-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === activeGotoCat));
    renderGotoList();
  });
  searchEl?.addEventListener('input', () => {
    renderGotoList();
  });

  placesEl?.addEventListener('click', (e) => {
    const b = e.target.closest('.place');
    if (!b) return;
    const tab = b.dataset.tab;
    const idx = +b.dataset.i;
    const list = tab === 'interiors' ? INTERIOR_PLACES : WORLD_PLACES;
    const p = list[idx];
    if (!p) return;
    if (tab === 'interiors') {
      app.emit('view-interiors', true);
      ed.goTo(p.x, p.y, p.z, p.yaw || 0);
      toast(`Teleportado para: ${p.name} (Interior ${p.interior})`, 'ok');
    } else {
      app.emit('view-interiors', false);
      ed.goTo(p.x, p.y, p.z, p.yaw || 0);
      toast(`Teleportado para: ${p.name}`, 'ok');
    }
    closePopovers();
  });

  updateGotoUI();
  $('#gotoBehind').checked = store.get('gotoBehind', true);
  $('#gotoBehind').onchange = () => store.set('gotoBehind', $('#gotoBehind').checked);
  $('#gotoForm').onsubmit = (e) => {
    e.preventDefault();
    const c = parseCoords($('#gotoInput').value);
    if (!c) { toast('Digite pelo menos x e y, por exemplo 2495.3, -1687.4, 13.5', 'warn'); return; }
    teleport(c);
    store.set('lastGoto', $('#gotoInput').value);
    closePopovers();
  };
  $('#gotoInput').value = store.get('lastGoto', '');
  // Sign: click opens the teleport, right click copies the position
  const sign = $('#sign');
  sign.style.pointerEvents = 'auto';
  sign.addEventListener('click', (e) => { e.stopPropagation(); openGoto(); });
  sign.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    const p = app.vp.camera.position;
    await copyText(`${p.x.toFixed(4)}, ${p.y.toFixed(4)}, ${p.z.toFixed(4)}`);
    toast('Posição da câmera copiada');
  });
}

async function changeGtaFolder() {
  const r = await browseGta('');
  if (!r.path) return;
  if (!r.ok) { toast(r.problem || 'Essa pasta não serve.', 'error', 7000); return; }
  const data = await postJSON('/api/config', { gtaPath: r.path });
  if (!data.ok) { toast(data.error, 'error', 7000); return; }
  if (await saveToLeave()) location.reload();
}

function openGoto() {
  const pop = $('#popGoto');
  if (pop.hidden) $('#btnGoto').click();
  setTimeout(() => {
    const input = $('#gotoInput');
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }, 0);
}

// Teleport point marker (disappears on its own)
let marker = null, markerTimer = null;
function showMarker(p) {
  if (!marker) {
    marker = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xf0a630, transparent: true, opacity: 0.85, depthTest: false });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 16), mat);
    cone.rotation.x = -Math.PI / 2; cone.position.z = 1.4;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32), mat);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 40, 6), new THREE.MeshBasicMaterial({ color: 0xf0a630, transparent: true, opacity: 0.35, depthTest: false }));
    pole.rotation.x = Math.PI / 2; pole.position.z = 20;
    marker.add(cone, ring, pole);
    marker.traverse(o => { o.userData.noPick = true; o.renderOrder = 20; o.raycast = () => {}; });
    app.vp.scene.add(marker);
  }
  marker.position.set(p.x, p.y, p.z);
  marker.visible = true;
  clearTimeout(markerTimer);
  markerTimer = setTimeout(() => { marker.visible = false; }, 15000);
}

function groundAt(x, y, fromZ = 1200) {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, y, fromZ), new THREE.Vector3(0, 0, -1), 0, fromZ + 200);
  if (app?.vp?.camera) rc.camera = app.vp.camera;
  const hit = rc.intersectObjects([app.editor.root, ...app.streamer.pickables()], true)
    .find(h => !h.object.userData.noPick && !h.object.isSprite && !h.object.userData?.isLabel && !h.object.userData?.isPickup && h.object.visible);
  return hit ? hit.point.z : null;
}

function teleport({ x, y, z, interior }) {
  stopPreview();
  if (interior !== null && interior !== undefined) app.emit('view-interiors', interior > 0);
  const fly = app.vp.fly;
  const finish = (zz) => {
    const p = new THREE.Vector3(x, y, zz);
    showMarker(p);
    if ($('#gotoBehind').checked) {
      const dir = new THREE.Vector3(Math.cos(fly.yaw), Math.sin(fly.yaw), 0);
      const eye = p.clone().addScaledVector(dir, -14); eye.z += 7;
      app.vp.camera.position.copy(eye);
      fly.lookAt(p);
    } else {
      fly.setPose(new THREE.Vector3(x, y, zz + 1.7), fly.yaw, -0.1);
    }
    app.streamer.invalidate();
    toast(`Teleportado para ${fmt(x, 2)}, ${fmt(y, 2)}, ${fmt(zz, 2)}`);
  };
  if (z !== null && z !== undefined) { finish(z); return; }
  // No z: goes above the point, waits for the map to load and drops to the ground
  fly.setPose(new THREE.Vector3(x, y, 150), fly.yaw, -0.6);
  app.streamer.update(app.vp.camera, true);
  let tries = 0;
  const wait = () => {
    const g = groundAt(x, y);
    if (g !== null || tries++ > 20) finish(g ?? 20);
    else setTimeout(wait, 250);
  };
  setTimeout(wait, 300);
}

function updateToolButtons() {
  const ed = app.editor;
  $$('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === ed.mode));
  const isWorld = ed.space === 'world';
  $('#btnSpace span').textContent = isWorld ? 'Mundo' : 'Objeto';
  $('#btnSpace use').setAttribute('href', isWorld ? '#i-globe' : '#i-cube');
  $('#btnSpace').title = isWorld
    ? 'Eixos do Manipulador: Mundo (Global) — As setas seguem os eixos globais do mapa (Norte/Sul/Leste/Oeste) [Tecla L]'
    : 'Eixos do Manipulador: Objeto (Local) — As setas acompanham a rotação e inclinação própria do objeto [Tecla L]';
  $('#btnSnap').setAttribute('aria-pressed', ed.snap.enabled);
  updatePlacingHint();
}

function getEditableProjects() {
  const list = [app.project];
  if (app.editor?.extraProjects) {
    for (const entry of app.editor.extraProjects.values()) {
      if (!entry.readonly && entry.project) list.push(entry.project);
    }
  }
  return list;
}

function getTopUndo() {
  const projects = getEditableProjects();
  let bestProj = null, bestOp = null;
  for (const p of projects) {
    const op = p.undoStack[p.undoStack.length - 1];
    if (op) {
      if (!bestOp || (op._seq || 0) > (bestOp._seq || 0)) {
        bestOp = op;
        bestProj = p;
      }
    }
  }
  return { project: bestProj, op: bestOp };
}

function getTopRedo() {
  const projects = getEditableProjects();
  let bestProj = null, bestOp = null;
  for (const p of projects) {
    const op = p.redoStack[p.redoStack.length - 1];
    if (op) {
      if (!bestOp || (op._redoSeq || op._seq || 0) > (bestOp._redoSeq || bestOp._seq || 0)) {
        bestOp = op;
        bestProj = p;
      }
    }
  }
  return { project: bestProj, op: bestOp };
}

function updateUndoButtons() {
  const { project: uProj, op: u } = getTopUndo();
  const { project: rProj, op: r } = getTopRedo();
  $('#btnUndo').disabled = !u;
  $('#btnRedo').disabled = !r;
  const uSuffix = (uProj && uProj !== app.project) ? ` [${uProj.name}]` : '';
  const rSuffix = (rProj && rProj !== app.project) ? ` [${rProj.name}]` : '';
  // The step's name is translated on its own: the page translation cannot tell where {0} ends and {1} starts
  $('#btnUndo').title = u ? t('Desfazer: {0}{1} (Ctrl+Z)', translateText(u.label), uSuffix) : 'Nada para desfazer';
  $('#btnRedo').title = r ? t('Refazer: {0}{1} (Ctrl+Y)', translateText(r.label), rSuffix) : 'Nada para refazer';
}

function doUndo() {
  const { project: uProj } = getTopUndo();
  if (uProj) {
    const l = uProj.undo();
    if (l) {
      const suffix = uProj !== app.project ? ` [${uProj.name}]` : '';
      toast(t('Desfeito: {0}{1}', translateText(l), suffix));
      updateUndoButtons();
    }
  }
}

function doRedo() {
  const { project: rProj } = getTopRedo();
  if (rProj) {
    const l = rProj.redo();
    if (l) {
      const suffix = rProj !== app.project ? ` [${rProj.name}]` : '';
      toast(t('Refeito: {0}{1}', translateText(l), suffix));
      updateUndoButtons();
    }
  }
}

let openPop = null;
function setupPopover(btnSel, popSel, onOpen) {
  const btn = $(btnSel), pop = $(popSel);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = pop.hidden;
    closePopovers();
    if (willOpen) { pop.hidden = false; openPop = pop; btn.setAttribute('aria-expanded', 'true'); onOpen?.(); }
  });
  pop.addEventListener('click', e => e.stopPropagation());
}
// Language button: list with each language's name in its own language; switches instantly and is saved
function setupLanguageMenu() {
  const list = $('#languageList');
  if (!list) return;
  const render = () => {
    const cur = getLanguage();
    list.innerHTML = getLanguages().map(l =>
      `<button type="button" class="lang-item${l.code === cur ? ' active' : ''}" data-lang="${esc(l.code)}" lang="${esc(l.code)}" aria-pressed="${l.code === cur}">${esc(l.name)}</button>`).join('');
  };
  render();
  onLanguageChange(render);
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    closePopovers();
    if (b.dataset.lang !== getLanguage()) await setLanguage(b.dataset.lang, { save: true });
  });
  setupPopover('#btnLanguage', '#popLanguage');
}

function closePopovers() {
  if (openPop) openPop.hidden = true;
  openPop = null;
  $$('[aria-expanded="true"]').forEach(b => { if (!b.closest('.cam-panel')) b.setAttribute('aria-expanded', 'false'); });
}
document.addEventListener('click', closePopovers);

function updatePlacingHint() {
  const ed = app.editor, h = $('#placingHint');
  if (!ed.placing && ed.mode === 'texture') {
    h.innerHTML = ed.matSel.length
      ? (ed.matSel.length > 1
        ? `Índices <b>${ed.matSel.join(', ')}</b> escolhidos. Clique numa textura na aba Texturas ou edite no inspetor. Ctrl + clique soma índices, Shift + clique soma objetos.`
        : `Índice <b>${ed.matSel.join(', ')}</b> escolhido. Clique numa textura na aba Texturas ou edite no inspetor. Ctrl + clique soma índices, Shift + clique soma objetos.`)
      : 'Ferramenta <b>Textura</b>: clique numa parte de um objeto do projeto para escolher o índice de material.';
    h.hidden = false;
    return;
  }
  if (!ed.placing) { h.hidden = true; return; }
  h.innerHTML = `Posicionando <b>${esc(modelLabel(ed.placing.model))}</b>. Clique para soltar, Shift + clique para soltar vários, R ou X para girar, Esc para cancelar.`;
  h.hidden = false;
}

function updateHud() {
  const vp = app.vp, streamer = app.streamer, texlib = app.texlib, p = vp.camera.position;
  $('#signArea').textContent = streamer.settings.interiors ? 'Interiores' : regionOf(p.x, p.y, p.z);
  $('#signCoords').textContent = `${p.x.toFixed(1)}   ${p.y.toFixed(1)}   ${p.z.toFixed(1)}`;
  const pend = streamer.stats.pending;
  const texPend = texlib.state === 'loading' ? `<span>${t('texturas {0}', `<b>${Math.round(100 * texlib.progress.done / Math.max(1, texlib.progress.total))}%</b>`)}</span>` : '';
  $('#hud').innerHTML = `<span><b>${vp.fps}</b> fps</span><span><b>${streamer.stats.shown.toLocaleString(uiLocale())}</b> no mapa</span>${pend ? `<span>${t('carregando {0}', `<b>${pend}</b>`)}</span>` : ''}${texPend}`;
  const pr = app.project;
  $('#emptyHint').hidden = hintDismissed || !(pr.objects.length + pr.vehicles.length + pr.removed.length === 0 && !app.editor.placing && !app.editor.worldSel);
}

// =====================================================================  abas
function setupTabs() {
  const show = (name) => {
    $$('.tab').forEach(o => { const on = o.dataset.tab === name; o.classList.toggle('active', on); o.setAttribute('aria-selected', on); });
    for (const n of ['catalog', 'textures', 'cameras', 'outline']) $('#tab-' + n).hidden = n !== name;
    if (name === 'catalog') renderCatalogRows();
    if (name === 'textures') { renderTexRows(); updateTarget(); }
    if (name === 'cameras') app.emit('cameras-tab');
    store.set('tab', name);
  };
  $$('.tab').forEach(t => t.onclick = () => show(t.dataset.tab));
  app.on('show-tab', show);
  const ed = app.editor;
  ed.addEventListener('slot', updatePlacingHint);
  ed.addEventListener('placing', updatePlacingHint);
  ed.addEventListener('notice', (e) => toast(e.detail.text, e.detail.kind || 'ok', 5000));
  app.vp.renderer.domElement.addEventListener('pointerdown', () => { hintDismissed = true; }, { once: true });
}

// =====================================================================  project list
function setupOutline() {
  app.outlineInverted = store.get('outlineInverted', false);
  let lastHtml = null;

  const render = () => {
    const project = app.project, ed = app.editor;
    const q = $('#outlineSearch').value.trim().toLowerCase();
    const sel = new Set(ed.selection);
    const match = (o) => {
      const idStr = String(o.model ?? o.skin ?? '');
      const lbl = o.kind === 'actors' || o.skin !== undefined
        ? `Skin ${o.skin}`
        : (o.text || o.name || modelLabel(o.model));
      const cmt = o.comment || '';
      return !q || idStr.startsWith(q) || lbl.toLowerCase().includes(q) || cmt.toLowerCase().includes(q);
    };

    // Applies order reversal if configured
    const order = (arr) => app.outlineInverted ? [...(arr || [])].reverse() : (arr || []);

    const allObjs = order(project.objects);
    const textObjs = allObjs.filter(o => o.materials?.some(isText));
    const texObjs = allObjs.filter(o => o.materials?.some(m => !isText(m)) && !o.materials?.some(isText));
    const regularObjs = allObjs.filter(o => !o.materials?.length);

    const group = (title, kind, items, icon, emptyMsg) => {
      const filtered = items.filter(match);
      const rows = filtered.map(o => {
        const extra = kind === 'removed'
          ? `<button type="button" class="btn icon" data-restore="${o.uid}" title="Restaurar objeto" aria-label="Restaurar"><svg><use href="#i-restore"/></svg></button>`
          : (kind === 'vegRemoved'
            ? `<button type="button" class="btn icon" data-restore-veg="${o.uid}" title="Restaurar vegetação" aria-label="Restaurar"><svg><use href="#i-restore"/></svg></button>`
            : `<button type="button" class="btn icon" data-del="${o.uid}" data-del-kind="${kind}" title="Apagar" aria-label="Apagar"><svg><use href="#i-trash"/></svg></button>`);
        const mats = (kind === 'objects') && o.materials?.length ? `<span class="ol-tag" title="${o.materials.length} trocas de material">${o.materials.some(isText) ? 'Aa' : '◧'} ${o.materials.length}</span>` : '';
        let nameStr = modelLabel(o.model);
        let idVal = o.model;
        if (kind === 'actors') { nameStr = `Skin ${o.skin}`; idVal = o.skin; }
        else if (kind === 'labels') { nameStr = o.text || 'Texto 3D'; idVal = (o.drawDist || 50) + 'm'; }
        else if (kind === 'pickups') { nameStr = `Pickup #${o.model}`; idVal = `Tipo ${o.type || 1}`; }
        else if (kind === 'checkpoints') { nameStr = o.cpKind === 'race' ? `Race CP (Tipo ${o.type ?? 0})` : 'Checkpoint'; idVal = `R ${o.size ?? 4}`; }
        else if (kind === 'mapIcons') { nameStr = `MapIcon #${o.type ?? 0}`; idVal = `Estilo ${o.style ?? 0}`; }
        else if (kind === 'spawns') { nameStr = 'Local de spawn'; idVal = `${Math.round(o.rz || 0)}°`; }
        else if (kind === 'gangZones') { nameStr = o.name || 'GangZone'; idVal = `${o.minx},${o.miny}`; }
        else if (kind === 'textDraws') { nameStr = o.text || 'TextDraw'; idVal = `Font ${o.font ?? 1}`; }
        else if (kind === 'vegRemoved') { nameStr = o.surfName || o.modelName; idVal = `#${o.faceIndex}`; }
        const cmtStr = o.comment ? `<span class="ol-comment" style="color:var(--text-dim); font-size:11px; margin-left:4px; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${esc(o.comment)}">// ${esc(o.comment)}</span>` : '';
        return `<div class="ol-item${sel.has(o.uid) ? ' active' : ''}" data-uid="${o.uid}" data-kind="${kind}"><span class="ol-name">${esc(nameStr)}</span>${cmtStr}${mats}<span class="ol-id">${idVal}</span>${extra}</div>`;
      }).join('');
      const empty = filtered.length ? '' : `<div class="ol-empty">${emptyMsg || 'Nenhum item.'}</div>`;
      return `<div class="ol-group"><div class="ol-head"><svg><use href="#${icon}"/></svg>${title} <span class="count">${items.length}</span></div>${rows}${empty}</div>`;
    };

    // Singleplayer doors: they are not selectable items like the rest, so the group has its own rows
    const doorsGroup = () => {
      const all = project.doors || [];
      const list = all.filter(d => !q || d.name.toLowerCase().includes(q));
      const rows = list.map(d => `<div class="ol-item" data-door="${d.uid}"><span class="ol-name">${esc(d.name)}</span><span class="ol-id">${d.interior}</span><button type="button" class="btn icon" data-door-del="${d.uid}" title="Apagar" aria-label="Apagar"><svg><use href="#i-trash"/></svg></button></div>`).join('');
      const empty = list.length ? '' : '<div class="ol-empty">Nenhuma entrada criada ainda.</div>';
      return `<div class="ol-group"><div class="ol-head"><svg><use href="#i-pin"/></svg>Entradas e saídas <span class="count">${all.length}</span></div>${rows}${empty}</div>`;
    };

    // Removed procedural vegetation grouped by terrain model so large batch removals stay fast and easy to restore
    const vegRemovedGroup = () => {
      const all = project.vegRemoved || [];
      const byModel = new Map();
      for (const r of all) {
        const key = `${r.modelName}|${r.colFile || ''}`;
        let g = byModel.get(key);
        if (!g) byModel.set(key, (g = { modelName: r.modelName, colFile: r.colFile || '', items: [] }));
        g.items.push(r);
      }
      const list = [...byModel.values()].filter(g => !q || g.modelName.toLowerCase().includes(q) || g.colFile.toLowerCase().includes(q) || g.items.some(i => (i.surfName || '').toLowerCase().includes(q)));
      const rows = list.map(g => {
        const first = g.items[0];
        const idTag = g.items.length > 1 ? `${g.items.length}x` : `#${first.faceIndex}`;
        return `<div class="ol-item" data-veg-group="${esc(g.modelName)}" data-uid="${first.uid}" data-kind="vegRemoved"><span class="ol-name">${esc(g.modelName)}</span><span class="ol-comment" style="color:var(--text-dim); font-size:11px; margin-left:4px; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${esc(g.colFile)}">${esc(g.colFile)}</span><span class="ol-id">${idTag}</span><button type="button" class="btn icon" data-restore-veg-model="${esc(g.modelName)}" title="Restaurar vegetação" aria-label="Restaurar"><svg><use href="#i-restore"/></svg></button></div>`;
      }).join('');
      const empty = rows ? '' : '<div class="ol-empty">Clique na vegetação procedural no mapa para remover ou editar.</div>';
      return `<div class="ol-group"><div class="ol-head"><svg><use href="#i-map"/></svg>Vegetação removida <span class="count">${all.length}</span></div>${rows}${empty}</div>`;
    };

    // Singleplayer: only map objects (new, textured), cars, doors and removed ones; the rest has no equivalent in the game
    const sp = Project.defaultMode === 'sp';
    const mp = (html) => (sp ? '' : html);
    const html = group('Veículos', 'vehicles', order(project.vehicles), 'i-car', 'Nenhum veículo.') + (sp ? doorsGroup() : '') +
      (sp ? group('Local de spawn', 'spawns', order(project.spawns || []), 'i-flag', 'Crie um em Mundo.') : '') +
      group('Actors', 'actors', order(project.actors || []), 'i-actor', 'Nenhum actor criado.') +
      mp(group('Textos 3D', 'labels', order(project.labels || []), 'i-text3d', 'Nenhum texto 3D criado.')) +
      group('Pickups', 'pickups', order(project.pickups || []), 'i-diamond', 'Nenhum pickup criado.') +
      group('Checkpoints', 'checkpoints', order(project.checkpoints || []), 'i-flag', 'Nenhum checkpoint criado.') +
      group('MapIcons', 'mapIcons', order(project.mapIcons || []), 'i-pin', 'Nenhum mapicon criado.') + mp(
      group('GangZones', 'gangZones', order(project.gangZones || []), 'i-map', 'Nenhuma gangzone criada.') +
      group('TextDraws', 'textDraws', order(project.textDraws || []), 'i-text', 'Nenhum textdraw criado.')) +
      group('Objetos', 'objects', regularObjs, 'i-cube', 'Nenhum objeto padrão.') +
      group('Texturizações', 'objects', texObjs, 'i-image', 'Nenhum objeto texturizado.') +
      mp(group('Texto em objetos', 'objects', textObjs, 'i-text', 'Nenhum objeto com texto.')) +
      group('Objetos removidos', 'removed', order(project.removed), 'i-demolish', 'Clique num objeto do mapa e use "Remover objeto".') +
      vegRemovedGroup();
    // Most changes (a move, a turn) do not change the list: the page is only rebuilt when it does
    if (html !== lastHtml) { $('#outline').innerHTML = html; lastHtml = html; }

    $('#outlineCount').textContent =
      project.objects.length +
      project.vehicles.length +
      (project.actors?.length || 0) +
      (project.labels?.length || 0) +
      (project.pickups?.length || 0) +
      (project.checkpoints?.length || 0) +
      (project.mapIcons?.length || 0) +
      (project.spawns?.length || 0) +
      (project.gangZones?.length || 0) +
      (project.textDraws?.length || 0) +
      (project.doors?.length || 0) +
      project.removed.length +
      (project.vegRemoved?.length || 0);
  };

  const getSpawnTargetPoint = (offsetZ = 0.5) => {
    const vp = app.vp;
    if (!vp || !vp.camera) return { x: 0, y: 0, z: 10 };
    const cam = vp.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const target = cam.position.clone().add(dir.multiplyScalar(4.0));
    const groundZ = groundAt(target.x, target.y, Math.max(target.z + 5.0, cam.position.z + 5.0));
    const finalZ = groundZ !== null ? (groundZ + offsetZ) : target.z;
    return {
      x: Math.round(target.x * 100) / 100,
      y: Math.round(target.y * 100) / 100,
      z: Math.round(finalZ * 100) / 100,
    };
  };

  const btnAdd3DText = $('#btnAdd3DText');
  const create3DTextAction = () => {
    openCreate3DTextPanel();
  };

  if (btnAdd3DText) {
    btnAdd3DText.onclick = create3DTextAction;
  }
  const btn3DTextTop = $('#btn3DText');
  if (btn3DTextTop) {
    btn3DTextTop.onclick = create3DTextAction;
  }

  const btnAddPickup = $('#btnAddPickup');
  if (btnAddPickup) {
    btnAddPickup.onclick = () => {
      const ed = app.editor;
      const pt = getSpawnTargetPoint(0.98);
      const pk = {
        uid: null,
        model: 1240, // Health (Health / Heart)
        type: 1,
        x: pt.x, y: pt.y, z: pt.z,
        world: -1,
      };
      if (!app.project.pickups) app.project.pickups = [];
      const item = app.project.add('pickups', pk, 'Criar Pickup');
      ed.syncAll();
      ed.select([item.uid]);
      toast('Pickup criado no mapa!', 'ok');
    };
  }

  const btnInvert = $('#btnInvertOutline');
  if (btnInvert) {
    btnInvert.onclick = () => {
      app.outlineInverted = !app.outlineInverted;
      store.set('outlineInverted', app.outlineInverted);
      btnInvert.classList.toggle('active', app.outlineInverted);
      toast(app.outlineInverted ? 'Ordem invertida (mais recentes primeiro)' : 'Ordem normal (mais antigos primeiro)');
      render();
    };
    if (app.outlineInverted) btnInvert.classList.add('active');
  }

  const btnClear = $('#btnClearProject');
  if (btnClear) {
    btnClear.onclick = async () => {
      const total = (app.project.objects?.length || 0) + (app.project.vehicles?.length || 0) + (app.project.actors?.length || 0) +
        (app.project.labels?.length || 0) + (app.project.pickups?.length || 0) + (app.project.gangZones?.length || 0) +
        (app.project.textDraws?.length || 0) + (app.project.checkpoints?.length || 0) + (app.project.mapIcons?.length || 0) +
        (app.project.removed?.length || 0) + (app.project.vegRemoved?.length || 0);
      if (!total) { toast('O projeto já está vazio', 'warn'); return; }
      if (!await showConfirm(`Tem certeza que deseja apagar todos os ${total} elementos do projeto "${app.project.name}"?\nEsta ação limpará todos os objetos, veículos, actors, textos 3D, checkpoints, mapicons e remoções.`, { danger: true, confirmText: 'Apagar tudo' })) return;
      const before = app.project.snapshotAll();
      app.editor.clearSelection();
      app.project.clearAll();
      app.editor.syncAll();
      app.editor.updateHiddenWorld();
      app.project.record('Apagar tudo', before, []);
      toast('Todos os elementos do projeto foram apagados');
      render();
    };
  }

  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(render, 60); };
  $('#outlineSearch').addEventListener('input', render);
  app.editor.addEventListener('selection', later);
  app.on('project-change', later);
  app.on('project', render);
  $('#outline').addEventListener('click', (e) => {
    const project = app.project, ed = app.editor;
    const doorDel = e.target.closest('[data-door-del]'), doorRow = e.target.closest('[data-door]');
    if (doorDel) { app.emit('door-delete', doorDel.dataset.doorDel); return; }
    if (doorRow) { app.emit('door-select', doorRow.dataset.door); return; }
    const del = e.target.closest('[data-del]'), res = e.target.closest('[data-restore]'), resVeg = e.target.closest('[data-restore-veg]'), resVegModel = e.target.closest('[data-restore-veg-model]');
    // Any kind (labels, pickups, zones...) is deleted the same way: one undo step, and the project is saved
    if (del) { project.deleteItems('Apagar', [del.dataset.del]); return; }
    if (res) { ed.restoreRemoved([res.dataset.restore]); toast('Objeto restaurado'); return; }
    if (resVeg) { ed.restoreVegRemoved([resVeg.dataset.restoreVeg]); toast('Vegetação restaurada'); return; }
    if (resVegModel) {
      const m = resVegModel.dataset.restoreVegModel;
      const uids = (project.vegRemoved || []).filter(r => r.modelName === m).map(r => r.uid);
      if (uids.length) { ed.restoreVegRemoved(uids); toast('Vegetação restaurada'); }
      return;
    }
    const it = e.target.closest('.ol-item'); if (!it) return;
    if (it.dataset.kind === 'gangZones') {
      openGangZoneDialog();
      return;
    }
    if (it.dataset.kind === 'textDraws') {
      openTextDrawEditor();
      return;
    }
    if (it.dataset.kind === 'removed' || it.dataset.kind === 'vegRemoved') {
      const r = project.find(it.dataset.uid);
      if (r) ed.goTo(r.x - 20, r.y - 20, r.z + 18, Math.PI / 4);
      return;
    }
    ed.select([it.dataset.uid], e.shiftKey || e.ctrlKey);
    // An item that exists in the world: besides the gizmo, the camera goes to it
    if (ed.nodes.has(it.dataset.uid)) ed.focusSelection();
  });
  $('#outline').addEventListener('dblclick', (e) => { if (e.target.closest('.ol-item')) app.editor.focusSelection(); });
}

// =====================================================================  teclado
function setupKeys() {
  $('#btnHelp').onclick = () => $('#dlgHelp').showModal();
  window.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (!e.key) return; // autofill and some inputs send key events without a key
    const k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); saveNow({ ask: true }).then((r) => { if (r[0] !== false) toast('Projeto salvo'); }); return; }
    if (ctrl && k === 'g') { e.preventDefault(); openGoto(); return; }
    if (e.key === 'Escape') closePopovers();
    if (isTyping(e) || document.querySelector('dialog[open]')) return;
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
    if (e.key === '?' || (e.key === '/' && e.shiftKey)) { $('#dlgHelp').showModal(); return; }
    if (app.editor.handleKey(e)) e.preventDefault();
  });
}

boot();
