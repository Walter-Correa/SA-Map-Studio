// SPDX-License-Identifier: MPL-2.0
// SA Map Studio: program startup and the part of the interface that ties everything together
// (toolbar, view, teleport, tabs, project list, shortcuts).
import './ui/editorLock.js';              // (first: its listeners come before the ones of the rest of the editor)
import * as THREE from 'three';
import { GameData, GameFS } from './world/gamedata.js';
import { ModelCache } from './world/models.js';
import { WorldStreamer } from './world/streamer.js';
import { ProceduralVegetation } from './world/vegetation.js';
import { clockNow } from './world/clock.js';
import { Viewport, isTyping, modalOpen } from './editor/viewport.js';
import { GameWater } from './world/water.js';
import { setupWaterTool, watchWater } from './ui/waterTool.js';
import { setupAreaTool } from './ui/areaTool.js';
import { setupSeqView } from './ui/seqView.js';
import { setupRouteView } from './ui/routeView.js';
import { setupRoutePanel } from './ui/routePanel.js';
import { setupGameZoneTool } from './ui/gameZoneTool.js';
import { loadGameLight } from './world/gameLight.js';
import { setupSky } from './ui/skyState.js';
import { Editor } from './editor/editor.js';
import { Project, opSeq } from './editor/project.js';
import { Thumbnails } from './editor/thumbs.js';
import { prepareGameAssets } from './editor/gameAssets.js';
import { TextureLibrary } from './editor/textures.js';
import { WORLD_PLACES, INTERIOR_PLACES } from './editor/places.js';
import { zoneOf, loadZones } from './editor/zones.js';
import { createDoorFor, cameraSpot, teleportPawn, interiorAt } from './ui/doorDialog.js';
import { isText } from './editor/materials.js';
import { app, $, $$, esc, fmt, plural, store, toast, copyText, modelLabel, parseCoords, postJSON, showConfirm, installLimitClamp, weatherOf } from './ui/common.js';
import { setupProjects, openInitialProject, saveNow, saveToLeave, autosaveOnClose } from './ui/projects.js';
import { setupCatalog, renderCatalogRows } from './ui/catalog.js';
import { setupTexturesTab, renderTexRows, updateTarget } from './ui/texturesTab.js';
import { setupInspector, openCreate3DTextPanel, openCreateCheckpointPanel, renderInspector } from './ui/inspector.js';
import { setupCameras, stopPreview } from './ui/cameras.js';
import { setupExport, setupImport, setupTest } from './ui/dialogs.js';
import { initNpcOverlay } from './editor/npcOverlay.js';
import { initTrainCars } from './editor/trains.js';
import { setupAbout, AUTHORS, showNewsAfterUpdate } from './ui/about.js';
import { initUpdateCheck } from './ui/updateCheck.js';
import { setupLogsDialog } from './ui/logger.js';
import { setupAnimPicker } from './ui/animPicker.js';
import { setupSkinPicker } from './ui/skinPicker.js';
import { setupSpritePicker } from './ui/spritePicker.js';
import { initGangZoneDialog, openGangZoneDialog } from './ui/gangzoneDialog.js';
import { initAutoCreate } from './ui/autoCreate.js';
import { setupEditTools, showAxis } from './ui/editTools.js';
import { setupMapList, renderMapList, hideSelection, isolateSelection, showAll } from './ui/mapList.js';
import { openFindReplace } from './ui/findReplace.js';
import { setupRefImages } from './ui/refImages.js';
import { setupMedia, quickPhoto } from './ui/media.js';
import { setupKeymap, openShortcuts, matches as keyIs, withKey } from './ui/keymap.js';
import { setupBrush } from './ui/brush.js';
import { setupDemolish } from './ui/demolish.js';
import { setupAi } from './ui/aiPanel.js';
import { setRemovalMap } from './editor/removals.js';
import { setupTraffic, trafficFileStep, trafficFileSteps } from './ui/trafficPanel.js';
import { setupTimePickers } from './ui/timePick.js';
import { setupTestCommon, walkHere } from './ui/testCommon.js';
import { setupGameTest } from './ui/gameTest.js';
import { setupWalk, viewBeforeTest } from './ui/walkTest.js';
import './editor/trafficChecks.js';
import './editor/waterChecks.js';
import './editor/areaChecks.js';
import './editor/seqChecks.js';
import { undoScope, onScope, undoInWindow } from './editor/undoScope.js';
import { setupVersions } from './ui/versions.js';
import { setupClipboard, copySelection, askPaste, pasteAtMouse } from './ui/clipboard.js';
import { setupWeathers, showWeathers } from './ui/weather.js';
import { setupBuilder } from './ui/builder.js';
import { setupMapBars } from './ui/mapBars.js';
import { loadWithMods, setupGameMods } from './ui/gameMods.js';
import './editor/modChecks.js';
import './editor/skyChecks.js';
import './editor/zoneChecks.js';
import './editor/roomChecks.js';
import './editor/removalChecks.js';
import './editor/routeChecks.js';
import './editor/radarChecks.js';
import { openTopbarLayout } from './ui/topbarLayout.js';
import { setupTopbar, setupPopover, closePopovers } from './ui/topbar.js';
import { setupPanelFit } from './ui/panelFit.js';
import { tickParticles, showEffectNames } from './world/particlePreview.js';
import { startAttachLines } from './editor/attachLines.js';
import { objectAnims, tickObjectAnims } from './world/objectAnim.js';
import { pedAnims, tickPedAnims, pedPreviewing, restartPed } from './world/pedAnim.js';
import { startObjectLights } from './world/objectLights.js';
import { startCastShadows } from './world/castShadows.js';
import { startLampPools } from './world/lampPools.js';
import { sharedGround } from './world/groundCol.js';
import { startObjectEffects } from './world/objectEffects.js';
import { initTextDrawEditor, openTextDrawEditor } from './ui/textdrawEditor.js';
import { initMapIconDialog, openMapIconDialog } from './ui/mapiconDialog.js';
import { initSoundDialog, openSoundDialog } from './ui/soundDialog.js';
import { initGotoMap, openGotoMap } from './ui/gotoMap.js';
import { setupRefPanel, renderRefPanel } from './ui/refPoints.js';
import { initColorDialog, openColorDialog } from './ui/colorDialog.js';
import { installColorPicker } from './ui/colorPicker.js';
import { chooseMode, setupMode } from './ui/singleplayer.js';
import { setupDiagnosis, openDiagnosisPanel } from './ui/diagnosis.js';
import { setupCollisionView } from './editor/collisionView.js';
import { setupModelExport } from './ui/modelExport.js';
import { startLibrary } from './ui/customModels.js';
import { MapWeather } from './ui/mapWeather.js';
import { setupMemory } from './ui/memory.js';
import { setupResourceUse } from './ui/resourceUse.js';
import { setupResourcePanel } from './ui/resourcePanel.js';
import { t, translateText, initI18n, setLanguage, getLanguage, getLanguages, onLanguageChange, uiLocale } from './ui/i18n.js';

// Theme (dark by default): applied before the interface appears
document.documentElement.dataset.theme = store.get('theme', 'dark') === 'light' ? 'light' : 'dark';

let water = null;
// The interior the camera went to by Go to or a teleport (its place, or where it landed and its number)
let gotoInterior = null;
// The interior where the camera is (that place, or true when it is up where the game keeps its interiors), or null: there a new
// entrance does not put its outside marker by itself (interiorAt in ui/doorDialog.js)
app.interiorAtCamera = () => interiorAt(app.vp.camera.position, gotoInterior);
const cameraInInterior = () => !!app.interiorAtCamera();
let hintDismissed = false;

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
  loadZones();                                         // names of the regions and places for the sign (from the GTA folder)
  try {
    const progress = (msg, p) => {
      status.textContent = msg;
      bar.style.width = Math.round(p * 100) + '%';
      setBootProgress(p);
    };
    if (Project.defaultMode === 'sp') await loadWithMods(gd, progress); else await gd.load(progress);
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
  models.isSp = () => app.project?.mode === 'sp';
  const streamer = new WorldStreamer(gd, models, vp.scene);
  setRemovalMap(streamer);
  const vegetation = new ProceduralVegetation(gd, models, streamer, vp.scene);
  const thumbs = new Thumbnails(vp.renderer, models);
  thumbs.isIdle = () => !(vp.fly.looking || vp.fly.panning || vp.fly.keys.size > 0);
  Object.assign(app, { gd, vp, models, streamer, vegetation, thumbs, cfg });
  vp.onFrame(() => vegetation.update(vp.camera));
  loadGameLight(vp, gd).then(l => { vp.setGameLight(l); l?.nightSky(models); });        // the sky and the light of the game (without its file, a plain light)
  try {
    water = new GameWater(await gd.fs.text('data/water.dat'));
    vp.scene.add(water);
    water.userData.inGame = true;            // (the game draws it too: a photo without the marks of the editor keeps it, ui/media.js)
    vp.water = water;                        // a surface for the items too (editor.surfacePoint, dropToGround...)
    water.load(models, gd);
    vp.onFrame((dt) => water.update(dt, vp.camera));
  } catch { /* no water */ }
  app.project = new Project(t('Meu mapa'));   // (in the language of the interface)
  const editor = new Editor({ viewport: vp, streamer, models, gamedata: gd, project: app.project, vegetation });
  app.editor = editor;
  watchWater();
  setupSky();                                 // the sky and weather of the project on the map (Singleplayer)
  // TXDs of texture swaps and project models do not leave memory
  models.pinnedTxds = () => app.project.objects.flatMap(o => (o.materials || []).filter(m => !isText(m)).map(m => String(m.txd || '').toLowerCase())).filter(t => t && t !== 'none');
  models.scenes = () => [vp.scene];
  editor.models.onAgain = () => { streamer.invalidate(); vp.requestRender(); };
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
  setupTestCommon();
  setupGameTest();
  setupWalk();
  setupDiagnosis();
  setupCollisionView();
  setupModelExport();
  initNpcOverlay();
  initTrainCars();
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
  initGotoMap();
  initColorDialog();
  autosaveOnClose($('#dlgTextDraw'), 'textDraws');
  autosaveOnClose($('#dlgMapIcons'), 'mapIcons');
  autosaveOnClose($('#dlgGangZones'), 'gangZones');
  // The project summary on the right (and the selected item) shows what the edit windows changed, and the new name of a renamed project
  app.on('project-change', (ch) => { if (ch?.type === 'edit' || ch?.states === 'server') renderInspector(); });
  app.on('project-renamed', () => renderInspector());
  await startLibrary();                                  // the own models, before the objects that use them
  app.on('own-models', () => renderInspector());
  await openInitialProject();
  $('#overlay').hidden = true;
  showNewsAfterUpdate().finally(() => initUpdateCheck());                                         // in the background, never delays the editor
  for (const w of gd.warnings) toast(w, 'warn', 6000);
  setupPerfHud();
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
  ed.addEventListener('mode', updateToolButtons);
  updateToolButtons();
  setupPopover('#btnSnap', '#popSnap');
  setupPopover('#btnGoto', '#popGoto', () => setTimeout(() => $('#gotoInput')?.focus({ preventScroll: true }), 0));
  setupPopover('#btnView', '#popView');
  setupPopover('#btnAxis', '#popAxis', showAxis);
  setupPopover('#btnDiagnosis', '#popDiagnosis', openDiagnosisPanel);
  if (Project.defaultMode === 'sp') setupGameMods();
  $('#btnTopbarLayout')?.addEventListener('click', () => { closePopovers(); openTopbarLayout(); });
  const snap = store.get('snap', { enabled: true, move: 0.1, rotate: 0.1, magnetic: true, magDist: 0.1, roads: true, roadDist: 8 });
  $('#snapOn').checked = snap.enabled ?? true; $('#snapMove').value = snap.move; $('#snapRot').value = snap.rotate;
  $('#snapMagnetic').checked = snap.magnetic ?? true; $('#snapMagDist').value = snap.magDist ?? 0.1;
  $('#snapRoads').checked = snap.roads ?? true; $('#snapRoadDist').value = snap.roadDist ?? 8;
  $('#snapGround').checked = !!snap.ground; $('#snapTilt').checked = !!snap.tilt; $('#snapEach').value = snap.groundEach ? '1' : '';
  const applySnap = () => {
    const s = {
      enabled: $('#snapOn').checked,
      move: Math.max(0.01, +$('#snapMove').value || 0.1),
      rotate: Math.max(0.01, +$('#snapRot').value || 0.1),
      magnetic: $('#snapMagnetic').checked,
      magDist: Math.max(0.01, +$('#snapMagDist').value || 0.1),
      roads: $('#snapRoads').checked,
      roadDist: Math.min(30, Math.max(1, +$('#snapRoadDist').value || 8)),
      ground: $('#snapGround').checked, tilt: $('#snapTilt').checked, groundEach: !!$('#snapEach').value,
    };
    $('#snapEachRow').hidden = !s.ground;
    ed.setSnap(s);
    store.set('snap', s);
  };
  ['#snapOn', '#snapMove', '#snapRot', '#snapMagnetic', '#snapMagDist', '#snapRoads', '#snapRoadDist', '#snapGround', '#snapTilt', '#snapEach'].forEach(s => {
    $(s).addEventListener('change', applySnap);
    $(s).addEventListener('input', applySnap);
  });
  applySnap();                                                                                    // the settings kept from the last time
  ed.on('toggle-ground', () => {
    $('#snapGround').checked = !$('#snapGround').checked;
    applySnap();
    toast($('#snapGround').checked ? 'Os itens acompanham a superfície ao arrastar' : 'Os itens ficam na mesma altura ao arrastar');
  });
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
  setupBrush();
  setupDemolish();
  setupAi();
  setupTimePickers();
  setupWaterTool();
  setupAreaTool();
  setupSeqView();
  setupRouteView();                           // the route of the selected object on the map, its stops moved with the manipulator
  setupRoutePanel();
  setupGameZoneTool();
  setupTraffic();
  setupClipboard(); setupWeathers();
  setupVersions();
  installLimitClamp();
  if ($('#btnTextDraws')) $('#btnTextDraws').onclick = () => openTextDrawEditor();
  app.on('project-change', updateUndoButtons);
  app.on('project', updateUndoButtons);
  app.on('traffic-file', updateUndoButtons);
  ed.on('extra-project-change', updateUndoButtons);
  ed.on('selection', updateUndoButtons);
  onLanguageChange(updateUndoButtons);

  // View
  // The crosshair in the middle of the 3D view: only while editing in the world, never over a window, dialog or notice
  let crosshairOn = false;
  const updateCrosshair = () => {
    const el = $('#crosshair');
    if (!el) return;
    const show = crosshairOn && !modalOpen() && !$('#app').hidden;
    if (el.hidden === show) el.hidden = !show;
  };
  vp.onFrame(updateCrosshair);
  setupMemory(app);
  setupResourceUse();
  setupResourcePanel();
  const mapWeather = app.mapWeather = new MapWeather();
  vp.onFrame((dt) => mapWeather.tick(dt));                                                          // the rain, the lightning and the sand of the weather
  vp.onFrame(() => tickParticles(clockNow() / 1000, vp.renderer.domElement.height));          // the clouds of the effect markers
  const attachLines = startAttachLines(ed, vp);
  vp.onFrame(() => tickObjectAnims(clockNow() / 1000, ed.models));                                 // what the game moves by itself
  vp.onFrame((dt) => tickPedAnims(dt, vp.camera));                                                         // the actors and NPCs (their animations)
  vp.liveModal = pedPreviewing;                                  // (the animation picker plays the animation on the actor behind it at the full rate)
  let pickedBefore = new Set();
  ed.on('selection', () => {                                     // a click on an actor plays again an animation that plays once
    const now = new Set(ed.selection);
    for (const uid of now) if (!pickedBefore.has(uid)) restartPed(ed.nodes.get(uid));
    pickedBefore = now;
  });
  const objectLights = startObjectLights(vp, ed.models, streamer, ed);
  app.objectLights = objectLights;           // (a photo bigger than the screen gives the lights its height: ui/media.js)
  // The shadows of the sun and the light of the lamps on the ground, as the game has them
  const ground = () => sharedGround(app.gd, streamer), castShadows = app.castShadows = startCastShadows(vp, { streamer, ed, gd: app.gd, ground }), lampPools = app.lampPools = startLampPools(vp, ed.models, { streamer, ed, ground, lights: objectLights, changes: opSeq });
  const objectEffects = startObjectEffects(vp, ed.models, streamer, ed);
  vp.isBusy = () => ed.dragging || ed.directDragging || !!ed.placing;                                    // an item in the mouse moves at the full frame rate
  const view = store.get(
'view', { dist: 500, speed: 25, lod: true, water: true, vegetation: true, sign: true, showSelectionBox: false, removeLod: true, autoCollapseSidebars: false, weather: 10, time: '10:00' });
  if (view.dist === 600 && !store.get('viewDist500', false)) { view.dist = 500; store.set('viewDist500', true); }
  // The weather and the time of the map: the ones of the View menu, or the ones the Sky and weather tab of the World window shows while it
  // is open (app.skyPreview = { weather, time, bright }: ui/skyPanel.js), or the ones of a photo or video while it is made (app.mediaEnv =
  // { weather, hour, minute }: ui/media.js)
  const applyEnv = () => {
    const sky = app.skyPreview, own = app.mediaEnv, timeParts = ($('#viewTime')?.value || '10:00').split(':').map(Number);
    let hour = isNaN(timeParts[0]) ? 10 : Math.max(0, Math.min(23, timeParts[0]));
    let minute = isNaN(timeParts[1]) ? 0 : Math.max(0, Math.min(59, timeParts[1]));
    const weather = own ? own.weather : sky ? sky.weather : weatherOf($('#viewWeather')?.value);
    if (own) { hour = own.hour; minute = own.minute; }
    else if (app.clock) { hour = app.clock.hour; minute = app.clock.minute; }          // (the clock of Test in editor: ui/walkSky.js)
    else if (sky) { hour = Math.floor(sky.time) % 24; minute = (sky.time - Math.floor(sky.time)) * 60; }
    vp.setEnvironment(weather, hour, minute);
    water?.setEnvironment(weather, hour, minute);
    vp.brightNight = app.asInGame ? false : sky ? sky.bright : ($('#brightNight')?.checked ?? true);
    vp.exactSky = !!sky || !!app.asInGame;                                    // (in the tab, the distances of the game itself)
    objectLights.hour = hour + minute / 60;
    streamer.setHour(hour);                                  // (the models of the game with hours)
  };
  app.applyEnv = applyEnv;
  app.teleport = teleport;   // (the map of Go to opened by the Radar and map tab, ui/radarPanel.js)
  const applyView = app.applyView = () => {
    const v = {
      dist: +$('#viewDist').value,
      speed: Math.min(300, vp.fly.speed) === +$('#camSpeed').value ? vp.fly.speed : +$('#camSpeed').value,   // (the wheel goes past the end of the slider)
      cinema: $('#camCinema').checked,
      soft: +$('#camSoft').value,
      lod: $('#showLod').checked,
      water: $('#showWater').checked,
      waterMotion: $('#waterMotion')?.checked ?? true,
      vegetation: $('#showVegetation')?.checked ?? true,
      sign: $('#showRegionSign')?.checked ?? true,
      showSelectionBox: $('#showSelectionBox')?.checked ?? false,
      gizmoToCamera: $('#gizmoToCamera')?.checked ?? true,
      crosshair: $('#showCrosshair')?.checked ?? false,
      clickMark: $('#showClickMark')?.checked ?? true,
      fxNames: $('#showFxNames')?.checked ?? true,
      attachLines: $('#showAttachLines')?.checked ?? true,
      objectAnims: $('#showObjectAnims')?.checked ?? true,
      pedAnims: $('#showPedAnims')?.checked ?? true,
      groundLight: $('#showGroundLight')?.checked ?? true,
      removeLod: $('#removeLod').checked,
      autoCollapseSidebars: $('#autoCollapseSidebars')?.checked ?? false,
      weather: weatherOf($('#viewWeather')?.value),
      time: $('#viewTime')?.value || '10:00',
      brightNight: $('#brightNight')?.checked ?? true,
      liveWeather: $('#showWeather')?.checked ?? true,
      weatherSound: $('#weatherSound')?.checked ?? false,
    };
    $('#viewDistOut').textContent = v.dist + ' m';
    $('#camSpeedOut').textContent = v.speed;
    $('#camSoftOut').textContent = v.soft + '%';
    $('#camSoftRow').hidden = !v.cinema;
    const lod = v.lod || !!app.asInGame;                     // (Test in editor: far away the game always has its simple models)
    if (v.dist < streamer.settings.maxDistance || (!lod && streamer.settings.showLod)) streamer.trimNext = true;
    streamer.settings.maxDistance = v.dist;
    streamer.settings.showLod = lod;
    streamer.invalidate();
    vp.setFogDistance(lod ? Math.max(v.dist * 2.5, 2500) : v.dist);
    vp.fly.speed = v.speed;
    vp.fly.setSmooth(v.cinema, v.soft / 100);
    if (water) { water.visible = v.water; water.motion = v.waterMotion; water.reach = v.dist; }
    $('#sign').hidden = !v.sign;
    if (app.vegetation) {
      // the SA-MP client (also used by open.mp) turns the game's ground vegetation off, so it is drawn only in Singleplayer
      const vegOn = v.vegetation && app.project?.mode === 'sp';
      app.vegetation.setEnabled(vegOn);
      if (!vegOn && ed.vegSelection?.length && !ed.worldSelection.length) ed.clearSelection();
    }
    ed.removeLodToo = v.removeLod;
    ed.gizmoToCamera = v.gizmoToCamera;
    ed.showClickMark = v.clickMark;
    showEffectNames(v.fxNames);
    attachLines.on = v.attachLines;
    objectAnims.on = objectLights.on = objectEffects.on = v.objectAnims;
    pedAnims.on = v.pedAnims;
    castShadows.on = lampPools.on = v.groundLight;
    mapWeather.on = v.liveWeather; mapWeather.loud = v.weatherSound;
    crosshairOn = v.crosshair;
    updateCrosshair();

    if (ed.showSelectionBox !== v.showSelectionBox) {
      ed.showSelectionBox = v.showSelectionBox;
      ed.refreshSelectionBoxes();
    }

    applyEnv();

    const mine = viewBeforeTest();
    if (mine) { v.weather = weatherOf(mine.weather); v.time = mine.time || v.time; }

    // Syncs with the map test options
    const testSaved = store.get('test', {});
    testSaved.weather = v.weather;
    testSaved.time = v.time;
    store.set('test', testSaved);
    for (const id of ['#testWeather', '#spTestWeather']) if ($(id) && document.activeElement !== $(id)) { $(id).value = v.weather; showWeathers(); }
    for (const id of ['#testTime', '#spTestTime']) if ($(id) && document.activeElement !== $(id)) $(id).value = v.time;

    store.set('view', v);
  };
  $('#camCinema').checked = view.cinema !== false; $('#camSoft').value = view.soft || 100;
  $('#viewDist').value = view.dist; $('#camSpeed').value = view.speed; $('#showLod').checked = view.lod;
  $('#showWater').checked = view.water; if ($('#showVegetation')) $('#showVegetation').checked = !store.get('vegetationChosen', false) || view.vegetation !== false; if ($('#showRegionSign')) $('#showRegionSign').checked = view.sign !== false; $('#removeLod').checked = view.removeLod;
  if ($('#waterMotion')) $('#waterMotion').checked = view.waterMotion !== false;
  if ($('#showSelectionBox')) $('#showSelectionBox').checked = view.showSelectionBox === true;
  if ($('#gizmoToCamera')) $('#gizmoToCamera').checked = view.gizmoToCamera !== false;
  if ($('#showCrosshair')) $('#showCrosshair').checked = view.crosshair === true;
  if ($('#showClickMark')) $('#showClickMark').checked = view.clickMark !== false;
  if ($('#showFxNames')) $('#showFxNames').checked = view.fxNames !== false;
  if ($('#showAttachLines')) $('#showAttachLines').checked = view.attachLines !== false;
  if ($('#showObjectAnims')) $('#showObjectAnims').checked = view.objectAnims !== false;
  if ($('#showGroundLight')) $('#showGroundLight').checked = view.groundLight !== false;
  if ($('#showPedAnims')) $('#showPedAnims').checked = view.pedAnims !== false;
  if ($('#autoCollapseSidebars')) $('#autoCollapseSidebars').checked = view.autoCollapseSidebars ?? false;
  if ($('#viewWeather')) $('#viewWeather').value = view.weather !== undefined ? view.weather : 10;
  if ($('#viewTime')) $('#viewTime').value = view.time || '10:00';
  if ($('#brightNight')) $('#brightNight').checked = view.brightNight !== false;
  if ($('#showWeather')) $('#showWeather').checked = view.liveWeather !== false;
  if ($('#weatherSound')) $('#weatherSound').checked = view.weatherSound === true;
  ['#viewDist', '#camSpeed', '#camCinema', '#camSoft', '#showLod', '#showWater', '#waterMotion', '#showVegetation', '#showRegionSign', '#showSelectionBox', '#gizmoToCamera', '#showCrosshair', '#showClickMark', '#showFxNames', '#showAttachLines', '#showObjectAnims', '#showPedAnims', '#showGroundLight', '#removeLod', '#autoCollapseSidebars', '#viewWeather', '#viewTime', '#brightNight', '#showWeather', '#weatherSound'].forEach(s => {
    const el = $(s);
    if (el) el.addEventListener('input', applyView);
    if (el) el.addEventListener('change', applyView);
  });
  // applyView saves every view option at start, so a stored false alone does not mean the user turned the vegetation off
  $('#showVegetation')?.addEventListener('change', () => store.set('vegetationChosen', true));
  // (the time and the weather of the two Test windows are the ones of the View menu)
  for (const id of ['#testWeather', '#spTestWeather']) $(id)?.addEventListener('input', () => {
    if ($('#viewWeather') && $('#viewWeather').value !== $(id).value) {
      $('#viewWeather').value = $(id).value;
      applyView();
      showWeathers();
    }
  });
  for (const id of ['#testTime', '#spTestTime']) $(id)?.addEventListener('input', () => {
    if ($('#viewTime') && $('#viewTime').value !== $(id).value) {
      $('#viewTime').value = $(id).value;
      applyView();
    }
  });
  applyView();
  // The ground vegetation follows the mode of the open project: it is drawn only in Singleplayer
  app.on('project', () => {
    const on = !!$('#showVegetation')?.checked && app.project?.mode === 'sp';
    if (app.vegetation && app.vegetation.enabled !== on) applyView();
  });
  vp.fly.onSpeed = (s) => { $('#camSpeed').value = Math.round(Math.min(300, s)); $('#camSpeedOut').textContent = Math.round(s); };
  if ($('#testGtaPath')) $('#testGtaPath').value = cfg.gtaPath || '';
  const gtaInfo = () => { if ($('#gtaInfo')) $('#gtaInfo').textContent = `Pasta do GTA: ${cfg.gtaPath} · ${app.gd.instances.length.toLocaleString(uiLocale())} objetos no mapa`; };
  gtaInfo();
  onLanguageChange(gtaInfo); // the count follows the number format of the language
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

  setupTopbar();
  setupMapBars();
  setupPanelFit();

  $('#btnToggleLeftSidebar')?.addEventListener('click', () => setLeftCollapsed(!leftCollapsed));
  app.on('expand-sidebar', (side) => { if (side === 'left') setLeftCollapsed(false); else setRightCollapsed(false); });
  $('#btnToggleRightSidebar')?.addEventListener('click', () => setRightCollapsed(!rightCollapsed));

  window.addEventListener('keydown', (e) => {
    if (keyIs('sidebars', e) && !isTyping(e) && !modalOpen()) {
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
  const tabRefs = $('#gotoTabRefs');
  const refPanel = $('#refPanel');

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

    // An interior has two buttons of its own: copy the Pawn that takes a player there (Multiplayer) and create an entrance
    const mp = app.project?.mode !== 'sp';
    placesEl.innerHTML = filtered.map(({ p, i }) => {
      const isInt = p.interior !== undefined;
      const go = `<button type="button" class="${isInt ? 'place-go' : 'place'}" data-tab="${activeGotoTab}" data-i="${i}" title="${esc(p.name)}">
        <span class="place-name">${esc(p.name)}</span>
        <div class="place-meta">
          <small>${esc(p.area)}</small>
          ${isInt ? `<span class="badge-int">Int ${p.interior}</span>` : ''}
        </div>
      </button>`;
      if (!isInt) return go;
      return `<div class="place place-int">${go}<div class="place-acts">
        ${mp ? `<button type="button" class="btn icon small" data-int-copy="${i}" title="Copiar código de teleporte" aria-label="Copiar código de teleporte"><svg><use href="#i-copy"/></svg></button>` : ''}
        <button type="button" class="btn icon small" data-int-door="${i}" title="Criar entrada para este interior" aria-label="Criar entrada para este interior"><svg><use href="#i-in"/></svg></button>
      </div></div>`;
    }).join('');
  };

  const updateGotoUI = () => {
    tabWorld?.classList.toggle('active', activeGotoTab === 'world');
    tabInteriors?.classList.toggle('active', activeGotoTab === 'interiors');
    tabRefs?.classList.toggle('active', activeGotoTab === 'refs');
    // Reference points: the panel of ui/refPoints.js in place of the categories and the list of places
    const refs = activeGotoTab === 'refs';
    if (catEl) catEl.hidden = refs;
    if (placesEl) placesEl.hidden = refs;
    if (refPanel) refPanel.hidden = !refs;
    // (the map of the panel makes a point there: the button that only goes to the map is left out)
    if ($('#gotoMapBtn')) $('#gotoMapBtn').hidden = refs;
    if (searchEl) searchEl.placeholder = refs ? 'Pesquisar ponto de referência' : 'Pesquisar local ou interior';
    if (refs) { renderRefPanel(searchEl?.value || ''); return; }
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
  tabRefs?.addEventListener('click', () => {
    activeGotoTab = 'refs';
    store.set('gotoTab', 'refs');
    updateGotoUI();
  });
  if (refPanel) setupRefPanel(refPanel, { close: closePopovers, reopen: () => { if ($('#popGoto').hidden) $('#btnGoto').click(); } });
  catEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('.goto-cat-btn');
    if (!btn) return;
    activeGotoCat = btn.dataset.cat;
    catEl.querySelectorAll('.goto-cat-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === activeGotoCat));
    renderGotoList();
  });
  searchEl?.addEventListener('input', () => {
    if (activeGotoTab === 'refs') renderRefPanel(searchEl.value); else renderGotoList();
  });

  placesEl?.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-int-copy]'), door = e.target.closest('[data-int-door]');
    if (copy || door) {
      const p = INTERIOR_PLACES[+(copy || door).dataset[copy ? 'intCopy' : 'intDoor']];
      if (!p) return;
      if (copy) { await copyText(teleportPawn(p)); toast('Código de teleporte copiado', 'ok'); return; }
      // the outside marker goes where the camera looks; from inside an interior it is left to be set in the window
      closePopovers();
      createDoorFor(p, cameraInInterior() ? null : cameraSpot());
      return;
    }
    const b = e.target.closest('.place, .place-go');
    if (!b) return;
    const tab = b.dataset.tab;
    const idx = +b.dataset.i;
    const list = tab === 'interiors' ? INTERIOR_PLACES : WORLD_PLACES;
    const p = list[idx];
    if (!p) return;
    if (tab === 'interiors') {
      gotoInterior = p;
      // at the point where the game puts the player coming in, looking the way the player faces (angle: 0 = north)
      ed.goTo(p.x, p.y, p.z, Number.isFinite(p.angle) ? (p.angle + 90) * Math.PI / 180 : p.yaw || 0);
      toast(`Teleportado para: ${p.name} (Interior ${p.interior})`, 'ok');
    } else {
      gotoInterior = null;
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
  // Pick on the map: the camera goes to the clicked point, outside the interiors, and lands on its ground (or on the water)
  $('#gotoMapBtn').onclick = () => {
    closePopovers();
    openGotoMap(({ x, y, z = null }) => teleport({ x, y, z, interior: 0, water: z === null }),
      () => { if ($('#popGoto').hidden) $('#btnGoto').click(); });
  };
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
  markerTimer = setTimeout(() => { marker.visible = false; }, 3000);
}

// Over the sea or a lake, the surface of the water instead of its floor (the water of water.dat)
function waterAbove(x, y, ground) {
  if (water) {
    const hit = new THREE.Raycaster(new THREE.Vector3(x, y, 1200), new THREE.Vector3(0, 0, -1), 0, 1400).intersectObject(water, false)[0];
    if (hit && (ground === null || hit.point.z > ground)) return hit.point.z;
  }
  return ground ?? 20;
}

// (from 900 m by default: nothing of the world is higher, and the interiors of the game are above that)
function groundAt(x, y, fromZ = 900) {
  return app.editor.getSurfaceZAt(x, y, fromZ);
}

// done(z): called when the camera has landed (z is the height it landed on)
let teleports = 0;
function teleport({ x, y, z, interior, water: onWater = false, done = null }) {
  stopPreview();
  const turn = ++teleports;
  gotoInterior = interior > 0 && Number.isFinite(z) ? { x, y, z, interior } : null;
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
    if (done) done(zz); else toast(`Teleportado para ${fmt(x, 2)}, ${fmt(y, 2)}, ${fmt(zz, 2)}`);
  };
  if (z !== null && z !== undefined) { fly.onHand?.(); finish(z); return; }
  // No z: goes above the point, waits for the map to load and drops to the ground
  fly.onHand?.();
  fly.setPose(new THREE.Vector3(x, y, 150), fly.yaw, -0.6);
  app.streamer.update(app.vp.camera, true);
  let tries = 0;
  const from = app.vp.camera.position.clone();
  const wait = () => {
    if (turn !== teleports || app.vp.camera.position.distanceTo(from) > 1) return;   // another place was picked, or the camera was moved, meanwhile
    const g = groundAt(x, y);
    if (g !== null || tries++ > 20) finish(onWater ? waterAbove(x, y, g) : (g ?? 20));
    else setTimeout(wait, 250);
  };
  setTimeout(wait, 300);
}

function updateToolButtons() {
  const ed = app.editor;
  $$('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === ed.mode));
  showAxis();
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

// The last step that can be undone or redone, among the open projects. from: only the ones after it (a tool is open: editor/undoScope.js)
function topStep(redo, from = 0) {
  let project = null, op = null, best = from;
  for (const p of getEditableProjects()) {
    const o = (redo ? p.redoStack : p.undoStack).at(-1), n = o ? (redo && o._redoSeq) || o._seq || 0 : -1;
    if (o && (n > best || (!op && !from))) { best = n; op = o; project = p; }
  }
  // (the steps the tool keeps itself, when its last one is newer)
  const local = undoScope()?.local, mine = local ? (redo ? local.redo() : local.undo()) : 0;
  return mine > (op ? best : 0) ? { project: null, op: null, local } : { project, op, local: null };
}

function updateUndoButtons() {
  const f = trafficFileSteps();                      // (the file of the traffic tool open: its own steps)
  if (f) {
    $('#btnUndo').disabled = !f.undo; $('#btnRedo').disabled = !f.redo;
    $('#btnUndo').title = withKey(t('Desfazer: {0}{1} (Ctrl+Z)', f.name, ''), 'undo');
    $('#btnRedo').title = withKey(t('Refazer: {0}{1} (Ctrl+Y)', f.name, ''), 'redo');
    return;
  }
  const from = undoScope()?.from || 0;
  const { project: uProj, op: u, local: uTool } = topStep(false, from);
  const { project: rProj, op: r, local: rTool } = topStep(true, from);
  $('#btnUndo').disabled = !u && !uTool;
  $('#btnRedo').disabled = !r && !rTool;
  const uSuffix = (uProj && uProj !== app.project) ? ` [${uProj.name}]` : '';
  const rSuffix = (rProj && rProj !== app.project) ? ` [${rProj.name}]` : '';
  // The step's name is translated on its own: the page translation cannot tell where {0} ends and {1} starts
  $('#btnUndo').title = u ? withKey(t('Desfazer: {0}{1} (Ctrl+Z)', translateText(u.label), uSuffix), 'undo') : uTool ? withKey('Desfazer (Ctrl+Z)', 'undo')
    : from && topStep(false).op ? t('Nada para desfazer nesta ferramenta. Com ela fechada, o Desfazer volta a agir no projeto todo.') : t('Nada para desfazer');
  $('#btnRedo').title = r ? withKey(t('Refazer: {0}{1} (Ctrl+Y)', translateText(r.label), rSuffix), 'redo') : rTool ? withKey('Refazer (Ctrl+Y)', 'redo') : t('Nada para refazer');
}

function stepBack(redo) {
  if (trafficFileStep(redo)) return;                 // (the open file of the traffic tool has its own steps)
  const from = undoScope()?.from || 0, { project, local } = topStep(redo, from);
  if (local) { local.step(redo); updateUndoButtons(); return; }
  if (!project) {
    if (!redo && from && topStep(false).op) toast(t('Nada para desfazer nesta ferramenta. Com ela fechada, o Desfazer volta a agir no projeto todo.'));
    return;
  }
  const label = redo ? project.redo() : project.undo();
  if (!label) return;
  toast(t(redo ? 'Refeito: {0}{1}' : 'Desfeito: {0}{1}', translateText(label), project !== app.project ? ` [${project.name}]` : ''));
  updateUndoButtons();
}
const doUndo = () => stepBack(false), doRedo = () => stepBack(true);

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

// The performance counter in the corner of the map: how fast the 3D map is drawn and how much of the game's map is
// loaded around the camera. Built once, so the tooltip of each number stays while the numbers change. Turned on and off
// in the View menu (kept between openings)
function setupPerfHud() {
  const hud = $('#hud'), box = $('#showPerfHud');
  hud.innerHTML = `<span class="hud-name" title="Contador de desempenho do editor. Para esconder: menu Visão, Mostrar o contador de desempenho">Desempenho</span>
    <span title="Quadros por segundo: quantas vezes por segundo o mapa 3D é desenhado. Quanto maior, mais lisa a câmera anda"><b data-hud="fps">0</b> fps</span>
    <span title="Objetos do mapa do jogo carregados agora em volta da câmera, até a distância de visão (os LODs ao longe também contam). Os itens do projeto não entram nesta conta"><b data-hud="shown">0</b> objetos do jogo</span>
    <span data-hud="pend" title="Objetos do jogo que ainda estão sendo lidos para aparecer no mapa" hidden></span>
    <span data-hud="tex" title="Quanto das texturas do jogo já foi lido" hidden></span>`;
  const apply = () => { hud.hidden = !box?.checked; store.set('perfHud', !!box?.checked); };
  if (box) { box.checked = store.get('perfHud', true) !== false; box.addEventListener('change', apply); }
  apply();
}

function updatePerfHud() {
  const hud = $('#hud');
  if (hud.hidden) return;
  const { vp, streamer, texlib } = app, part = (k) => hud.querySelector(`[data-hud="${k}"]`);
  part('fps').textContent = vp.fps;
  part('shown').textContent = streamer.stats.shown.toLocaleString(uiLocale());
  const pend = streamer.stats.pending, pe = part('pend');
  pe.hidden = !pend;
  if (pend) pe.innerHTML = t('{0} para carregar', `<b>${pend.toLocaleString(uiLocale())}</b>`);
  const loading = texlib.state === 'loading', te = part('tex');
  te.hidden = !loading;
  if (loading) te.innerHTML = t('texturas {0}', `<b>${Math.round(100 * texlib.progress.done / Math.max(1, texlib.progress.total))}%</b>`);
}

function updateHud() {
  const vp = app.vp, streamer = app.streamer, texlib = app.texlib, p = vp.camera.position;
  const zone = zoneOf(p.x, p.y, p.z);
  $('#signArea').textContent = zone.main;
  $('#signSub').textContent = zone.sub;
  $('#signSub').hidden = !zone.sub;
  $('#signCoords').textContent = `${p.x.toFixed(1)}   ${p.y.toFixed(1)}   ${p.z.toFixed(1)}`;
  updatePerfHud();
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
// "Apagar tudo": every item of the project and what has a place on the map without being an item (doors, camera points, streets of the
// NPCs), in one undo step. The question says what goes, kind by kind
async function clearWholeProject() {
  const p = app.project, n = p.everythingCount(), sp = p.mode === 'sp';
  // (each count is written out as plural(c, '…', '…'), so that every "{0} …" of it is in the translations)
  const KINDS = [
    ['objects', c => plural(c, 'objeto', 'objetos')], ['vehicles', c => plural(c, 'veículo', 'veículos')], ['actors', c => (sp ? plural(c, 'NPC', 'NPCs') : plural(c, 'actor', 'actors'))],
    ['npcs', c => plural(c, 'NPC do open.mp', 'NPCs do open.mp')], ['labels', c => plural(c, 'texto 3D', 'textos 3D')], ['pickups', c => plural(c, 'pickup', 'pickups')],
    ['checkpoints', c => plural(c, 'checkpoint', 'checkpoints')], ['races', c => plural(c, 'corrida', 'corridas')], ['mapIcons', c => plural(c, 'mapicon', 'mapicons')],
    ['spawns', c => plural(c, 'local de spawn', 'locais de spawn')], ['gangZones', c => plural(c, 'gangzone', 'gangzones')], ['textDraws', c => plural(c, 'textdraw', 'textdraws')],
    ['doors', c => plural(c, 'entrada e saída', 'entradas e saídas')], ['cameras', c => plural(c, 'câmera', 'câmeras')],
    ['areas', c => plural(c, 'área', 'áreas')], ['bounds', c => plural(c, 'limite do mundo', 'limites do mundo')], ['sequences', c => plural(c, 'sequência', 'sequências')],
    ['removed', c => plural(c, 'objeto removido', 'objetos removidos')],
    ['vegRemoved', c => plural(c, 'trecho de vegetação removido', 'trechos de vegetação removidos')], ['waters', c => plural(c, 'mudança na água', 'mudanças na água')], ['traffic', c => plural(c, 'mudança no trânsito', 'mudanças no trânsito')],
  ];
  const keep = sp ? ['labels', 'gangZones', 'textDraws', 'cameras'] : ['vegRemoved', 'waters', 'traffic'];      // (kept by the project, but not of this mode: they stay)
  for (const k of keep) n[k] = 0;
  const parts = KINDS.filter(([k]) => n[k] > 0).map(([k, count]) => count(n[k]));
  if (!parts.length) { toast('O projeto já está vazio', 'warn'); return; }
  if (!await showConfirm(`Apagar do projeto "${p.name}": ${parts.join(', ')}? O Ctrl+Z traz tudo de volta.`, { danger: true, confirmText: 'Apagar tudo' })) return;
  app.editor.clearSelection();
  p.clearEverything('Apagar tudo', keep);
  app.editor.syncAll();
  app.editor.updateHiddenWorld();
  toast('Todos os elementos do projeto foram apagados');
  renderMapList();
}

function setupOutline() {
  app.outlineInverted = store.get('outlineInverted', false);
  // the list itself (tree, eye, lock, layers, names, models) lives in ui/mapList.js
  const render = () => renderMapList();

  $('#btn3DText').onclick = () => openCreate3DTextPanel();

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
    btnClear.onclick = clearWholeProject;
  }
  // The whole project selected and deleted (Delete, or the button of the inspector) is the same as "Apagar tudo"
  app.editor.on('clear-project', clearWholeProject);

  setupMapList();
  setupRefImages();
  setupMedia();
  $('#btnFindReplace')?.addEventListener('click', () => openFindReplace());
  app.on('teleport', teleport);
}

// =====================================================================  teclado
// Every key asks the table of shortcuts (ui/keymap.js): the user can change them in the Shortcuts window
function setupKeys() {
  setupKeymap();
  // (before the panels over the map, which keep the keys pressed in them to themselves)
  window.addEventListener('keydown', (e) => {
    if (!e.key || isTyping(e) || !(keyIs('undo', e) || keyIs('redo', e)) || (modalOpen() && !undoInWindow())) return;
    e.preventDefault(); e.stopPropagation();
    stepBack(keyIs('redo', e));
  }, true);
  onScope(updateUndoButtons);
  window.addEventListener('keydown', (e) => {
    if (!e.key) return; // autofill and some inputs send key events without a key
    if (keyIs('save', e)) { e.preventDefault(); saveNow({ ask: true }).then((r) => { if (r[0] !== false) toast('Projeto salvo'); }); return; }
    if (keyIs('goto', e)) { e.preventDefault(); if (!modalOpen()) openGoto(); return; }   // (not behind a window)
    if (keyIs('list.findReplace', e)) { e.preventDefault(); if (!modalOpen()) openFindReplace(); return; }
    if (e.key === 'Escape') closePopovers();
    if (isTyping(e) || modalOpen()) return;
    if (keyIs('help', e)) { e.preventDefault(); openShortcuts(); return; }
    if (keyIs('list.hide', e)) { e.preventDefault(); hideSelection(); return; }
    if (keyIs('list.isolate', e)) { e.preventDefault(); isolateSelection(); return; }
    if (keyIs('list.showAll', e)) { e.preventDefault(); showAll(); return; }
    if (keyIs('sel.copy', e) && !String(getSelection())) { if (copySelection()) e.preventDefault(); return; }
    if (keyIs('sel.paste', e)) { e.preventDefault(); askPaste(); return; }
    if (keyIs('sel.pasteAt', e)) { e.preventDefault(); pasteAtMouse(); return; }
    if (keyIs('test.walk', e) && !e.repeat) { e.preventDefault(); walkHere(); return; }
    if (keyIs('media.photo', e) && !e.repeat) { e.preventDefault(); quickPhoto(); return; }
    if (app.editor.handleKey(e, keyIs)) e.preventDefault();
  });
}

boot();
