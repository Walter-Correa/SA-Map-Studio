// SPDX-License-Identifier: MPL-2.0
// Visual, interactive TextDraw editor (TextDrawCreate / CreatePlayerTextDraw)
// SA-MP 640x448 screen shown at 16:9; texts drawn with the game's own fonts (tdrender.js),
// interactive dragging, fonts 0-5 (including Font 5 model previews), boxes, alignment, RGBA colors and Pawn export.
import { makeTextDraw, textDrawNative, progressBarPawn, progressBarVar, textDrawVar, PB_LIMITS, pbMinSize, fitPbBorder, maxPbBorder, clampPbBlinkInterval, clampPbBlinkDuration, clampPbStyle, clampPbSegments, clampPbSegmentScale, clampPbAutoFillMax, pbAutoFillValue, textDrawPawn, pbMinOf, pbCurrentColour, pbLerpValue, clampPbLerpMs, pbLabelTextDraw, clampPbLabelText, PB_INCLUDE, makeTdLayout } from '../editor/project.js';
import { RULER, SNAP_PX, ZOOM_MAX, ASPECTS, DEFAULT_ASPECT, unitStretch, HUD_ZONES, drawRuler, snapTargets, bestSnap, edgesOf, unionBounds } from './tdLayout.js';
import { TDFX_EFFECTS, TDFX_BY_ID, TDFX_INCLUDE, tdfxActive, tdfxInCode, tdfxAllowed, tdfxParams, tdfxFrame, tdfxLength, makeFx, newFx, letterboxBar, letterboxTopSize, letterboxBottomSize } from '../editor/tdfx.js';
import { TD_SCREEN, TD_WIDTH, TD_HEIGHT, loadGtaFonts, drawTextDraw, textDrawRect, textDrawTextWidth, drawProgressBar, layoutTextDraw } from '../editor/tdrender.js';
import { toast, arrowStep, themeVar, esc, wrapSelect, withFieldDone, copyText, plural, watchSize } from './common.js';
import { scheduleSave } from './projects.js';
import { matches as keyIs } from './keymap.js';
import { modelPreviewImage } from '../editor/modelPreview.js';
import { t, tGame, onLanguageChange } from './i18n.js';
import { sampTdHeader } from '../editor/pwn.js';
import { tr } from '../editor/pawnText.js';

const RIGHT_BOX_HINT = 'No jogo, a caixa alinhada à direita vai da borda esquerda da tela até o texto';
import { openSpritePicker } from './spritePicker.js';
import { TEXTDRAW_SPRITES } from '../data/sprites.js';

let dialogEl = null;
let canvasEl = null;
let ctx = null;
let appRef = null;

let selectedIdx = 0;
let isDraggingTd = null; // { idx, startX, startY, origX, origY, isResize }
let dragStartTdSnapshot = null;
let showGrid = true;
let showGameBg = true;
let gameBgImg = null;

// Multiple selection (Shift/Ctrl + click): the selected TextDraws, always including the primary one (selectedIdx).
// With more than one, only moving and deleting them together is allowed.
let multiSel = new Set();
function selectedTds() {
  const tds = appRef?.project?.textDraws || [];
  const primary = tds[selectedIdx];
  if (!primary) return [];
  if (!multiSel.has(primary)) { multiSel.clear(); return [primary]; }
  return tds.filter(td => multiSel.has(td));
}
const isMulti = () => selectedTds().length > 1;
function toggleSelect(i) {
  const tds = appRef.project?.textDraws || [];
  const td = tds[i];
  if (!td) return;
  multiSel = new Set(selectedTds());
  if (multiSel.has(td)) {
    if (multiSel.size > 1) {
      multiSel.delete(td);
      if (tds[selectedIdx] === td) selectedIdx = tds.indexOf([...multiSel].pop());
    }
  } else {
    multiSel.add(td);
    selectedIdx = i;
  }
  if (multiSel.size <= 1) multiSel.clear();
}

// Canvas zoom (mouse wheel) and pan: z is the magnification and ox/oy the top left corner shown, in 640x448 units.
// Everything is drawn through this view, so the TextDraws keep their real sizes.
const view = { z: 1, ox: 0, oy: 0 };
// The canvas has as many pixels as it shows (times the pixel ratio of the screen), so it stays sharp at any zoom.
// kx/ky: canvas pixels per pixel of the 1920x1080 reference; the shape of the screen changes only kx.
const disp = { kx: 1, ky: 1, dpr: 1 };
// Choices of the view, kept between sessions: shape of the screen, rulers and guides, magnet, margins and HUD area
const VIEW_KEY = 'samap.tdView';
const viewPrefs = (() => {
  const def = { aspect: DEFAULT_ASPECT, rulers: true, magnet: true, safe: true, keepRatio: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return def; }
})();
if (!ASPECTS[viewPrefs.aspect]) viewPrefs.aspect = DEFAULT_ASPECT;
function saveViewPrefs() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewPrefs)); } catch { /* private mode */ } }
function tdLayout() {
  const p = appRef?.project;
  if (!p) return makeTdLayout();
  if (!p.tdLayout) p.tdLayout = makeTdLayout();
  return p.tdLayout;
}
let snapLines = [];       // lines the magnet used in the current drag: { axis, v }
let guideDrag = null;     // { axis, index (-1 = new), v, fromRuler }
let mouseUnits = null;    // mouse position in units, for the rulers
function clampView() {
  view.z = Math.max(1, Math.min(ZOOM_MAX, view.z));
  view.ox = Math.max(0, Math.min(TD_WIDTH - TD_WIDTH / view.z, view.ox));
  view.oy = Math.max(0, Math.min(TD_HEIGHT - TD_HEIGHT / view.z, view.oy));
  const label = dialogEl?.querySelector('#tdZoomLabel');
  if (label) label.textContent = `${Math.round(view.z * 100)}%`;
}
let rawSetTransform = null;
// Every setTransform of the drawing code is placed inside the zoom view
function installViewTransform() {
  rawSetTransform = ctx.setTransform.bind(ctx);
  ctx.setTransform = (a, b, c, d, e, f) => {
    if (typeof a !== 'number') return rawSetTransform(a);
    const kx = disp.kx * view.z, ky = disp.ky * view.z;
    rawSetTransform(a * kx, b * ky, c * kx, d * ky, kx * (e - view.ox * TD_SCREEN.w / TD_WIDTH), ky * (f - view.oy * TD_SCREEN.h / TD_HEIGHT));
  };
}
// Canvas pixel of a point in units (for lines and labels drawn straight in pixels, sharp and not stretched)
const devX = (sx) => (sx - view.ox) * canvasEl.width * view.z / TD_WIDTH;
const devY = (sy) => (sy - view.oy) * canvasEl.height * view.z / TD_HEIGHT;

// Size of the canvas: the largest rectangle of the chosen screen shape that fits next to the rulers
function layoutCanvas() {
  const wrap = dialogEl?.querySelector('#tdCanvasWrap');
  if (!wrap || !canvasEl) return;
  const a = ASPECTS[viewPrefs.aspect] || ASPECTS[DEFAULT_ASPECT];
  const pad = 8, ruler = viewPrefs.rulers ? RULER : 0;
  wrap.style.paddingLeft = wrap.style.paddingTop = (pad + ruler) + 'px';
  const availW = Math.max(40, wrap.clientWidth - ruler - pad * 2), availH = Math.max(40, wrap.clientHeight - ruler - pad * 2);
  let w = availW, h = w * a.h / a.w;
  if (h > availH) { h = availH; w = h * a.w / a.h; }
  w = Math.floor(w); h = Math.floor(h);
  canvasEl.style.width = w + 'px';
  canvasEl.style.height = h + 'px';
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  // up to 4096 pixels wide (a canvas that large is still fast)
  const s = Math.min(dpr, 4096 / w);
  const bw = Math.max(1, Math.round(w * s)), bh = Math.max(1, Math.round(h * s));
  if (canvasEl.width !== bw || canvasEl.height !== bh) { canvasEl.width = bw; canvasEl.height = bh; }
  disp.kx = bw / TD_SCREEN.w; disp.ky = bh / TD_SCREEN.h; disp.dpr = s;
  const rc = dialogEl.querySelector('#tdRulers');
  if (rc) {
    const rw = Math.round(wrap.clientWidth * dpr), rh = Math.round(wrap.clientHeight * dpr);
    if (rc.width !== rw || rc.height !== rh) { rc.width = rw; rc.height = rh; }
  }
  const st = dialogEl.querySelector('#tdStretch');
  if (st) {
    const k = unitStretch(viewPrefs.aspect);
    st.textContent = `↔ ×${k.toFixed(2)}`;
    st.title = t('Na tela {0} ({1}), uma unidade fica {2} vez mais larga que alta: o cliente estica a tela virtual de 640 x 448 até a largura da janela.',
      viewPrefs.aspect, a.res, k.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  }
}
// Part of the element where the image is drawn (object-fit: contain leaves empty bands around it)
function canvasDisplayRect() {
  const rect = canvasEl.getBoundingClientRect();
  const scale = Math.min(rect.width / canvasEl.width, rect.height / canvasEl.height) || 1;
  const w = canvasEl.width * scale, h = canvasEl.height * scale;
  return { left: rect.left + (rect.width - w) / 2, top: rect.top + (rect.height - h) / 2, w, h };
}
// Size of one screen pixel in 640x448 units (for selection marks that keep the same size at any zoom)
function unitPx() {
  const r = canvasDisplayRect();
  return { x: TD_WIDTH / (r.w * view.z), y: TD_HEIGHT / (r.h * view.z) };
}

let tdUndoStack = [];
let tdRedoStack = [];
let tdUndoProject = null; // the history belongs to this project and survives closing the window

// What the undo history keeps: the TextDraws, the selection and the guides
function tdState() {
  return JSON.stringify({ textDraws: appRef?.project?.textDraws || [], selectedIdx, layout: appRef?.project?.tdLayout || null });
}
function tdApplyState(st) {
  appRef.project.textDraws = st.textDraws || [];
  tdApplyRest(st);
}
// (the guides and the selection: what the project does not keep in its history)
function tdApplyRest(st) {
  if (st.layout) appRef.project.tdLayout = makeTdLayout(st.layout);
  selectedIdx = st.selectedIdx;
  if (selectedIdx >= appRef.project.textDraws.length) selectedIdx = appRef.project.textDraws.length - 1;
  multiSel.clear();
  renderGuideList();
}

// Every change is a step: the state of the last step (tdBase) is compared with the TextDraws and the guides as they are now, and what
// differs becomes a step (the selection alone does not). It is compared before each change the window knows of (tdPushUndo), after
// each click, choice or key of the user while the window is open (tdWatch: typing in a field is one step until a pause) and before
// undoing, so no change is left out, whatever made it
const TD_UNDO_MAX = 100;
let tdBase = null;          // { key, state } of the last step
let tdCommitTimer = 0;
const tdKey = () => JSON.stringify({ textDraws: appRef?.project?.textDraws || [], layout: appRef?.project?.tdLayout || null });
function tdRebase() { tdBase = appRef?.project ? { key: tdKey(), state: tdState() } : null; }

function tdPushUndo() {
  if (!appRef?.project) return;
  const key = tdKey();
  if (tdBase && tdBase.key !== key) {
    // what changed in the TextDraws is a step of the project too: it can be undone on the map after the window closes, and the map list
    // and the panels follow it (a TextDraw deleted here stayed in the selection of the map)
    const op = appRef.project.recordList('textDraws', JSON.parse(tdBase.key).textDraws, 'Editor de TextDraws');
    tdUndoStack.push({ state: tdBase.state, op });
    if (tdUndoStack.length > TD_UNDO_MAX) tdUndoStack.shift();
    tdRedoStack = [];
    appRef.project.modified = true;
    scheduleSave(appRef.project);
  }
  tdBase = { key: tdKey(), state: tdState() };
  updateTdUndoButtons();
}
// (a drag compares with the state when it began: the same as the last step, since the press made it a step)
const tdPushUndoSnapshot = () => tdPushUndo();

// A click, a choice or a key of the user (anywhere while the window is open: the pickers it opens too) is compared a moment later,
// after the handlers made the change; typing waits for a pause. A drag is compared when it ends
function tdWatch(e) {
  if (!dialogEl?.open) return;
  const typing = e.type === 'input' || e.type === 'keyup';
  clearTimeout(tdCommitTimer);
  tdCommitTimer = setTimeout(function commit() {
    if (!dialogEl?.open) return;
    if (isDraggingTd || guideDrag) { tdCommitTimer = setTimeout(commit, 300); return; }
    tdPushUndo();
  }, typing ? 800 : 30);
}
for (const ev of ['input', 'change', 'click', 'pointerup', 'keyup']) document.addEventListener(ev, tdWatch, true);

// Undoing or redoing here is the same step of the project when it is still the last one there; otherwise (the map changed since) the
// TextDraws go back here and that becomes a step of its own
let tdLeftAt;                // the last step of the project when the window closed
function tdUndo() {
  tdPushUndo();
  const step = tdUndoStack.pop();
  if (!step) return;
  tdRedoStack.push({ state: tdState(), op: tdStepBack(step, 'undo') });
  tdAfterHistory();
}

function tdRedo() {
  tdPushUndo();
  const step = tdRedoStack.pop();
  if (!step) return;
  tdUndoStack.push({ state: tdState(), op: tdStepBack(step, 'redo') });
  tdAfterHistory();
}

function tdStepBack(step, how) {
  const p = appRef.project, stack = how === 'undo' ? p.undoStack : p.redoStack, st = JSON.parse(step.state);
  if (step.op && stack[stack.length - 1] === step.op) {
    p[how]();
    tdApplyRest(st);
    return step.op;
  }
  const before = JSON.parse(tdState()).textDraws;
  tdApplyState(st);
  p.recordList('textDraws', before, 'Editor de TextDraws');
  return null;
}

function tdAfterHistory() {
  tdRebase();
  appRef.project.modified = true;
  scheduleSave(appRef.project);
  updateSidebarList();
  updateSidebarFields();
  restartBlinkPreview();
  redrawCanvas();
  updateTdUndoButtons();
}

function updateTdUndoButtons() {
  const btnU = dialogEl?.querySelector('#tdBtnUndo');
  const btnR = dialogEl?.querySelector('#tdBtnRedo');
  if (btnU) btnU.disabled = tdUndoStack.length === 0;
  if (btnR) btnR.disabled = tdRedoStack.length === 0;
}

const spriteImageCache = new Map();

function getSpriteImage(lib, name) {
  let libLower = (lib || 'hud').toLowerCase();
  let nameLower = (name || '').toLowerCase();
  if (libLower === 'hud' && (nameLower === 'radar_ring' || nameLower === 'radarringplane')) {
    nameLower = 'radarringplane';
  }
  if (libLower === 'loadscs' || libLower === 'ld_loadscs') {
    libLower = 'loadsuk';
    if (nameLower === 'loadsc0') nameLower = 'loadscuk';
  } else if (libLower === 'loadsuk' && nameLower === 'loadsc0') {
    nameLower = 'loadscuk';
  }
  const key = `${libLower}:${nameLower}`;
  if (spriteImageCache.has(key)) return spriteImageCache.get(key);

  const found = TEXTDRAW_SPRITES.find(s => s.value.toLowerCase() === key);
  // the pictures of the own models ("mdl-<id>:<texture>") come at full size, with their transparency, a moment
  // after the project opens: nothing is kept until then (the placeholder is drawn meanwhile)
  if (libLower.startsWith('mdl-') && !found?.thumb) return null;
  const primaryUrl = found?.thumb || `/cache/sprites/${libLower}/${nameLower}.png`;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = primaryUrl;
  img.onload = () => {
    if (dialogEl && dialogEl.classList.contains('open')) redrawCanvas();
    pictureCame?.();
  };
  // On the very first run the sprites are still being drawn from the game files: tries again when they are ready
  img.onerror = () => window.addEventListener('game-assets-ready', () => { img.src = primaryUrl + '?r=1'; }, { once: true });
  spriteImageCache.set(key, img);
  return img;
}

function loadGameBg() {
  if (!gameBgImg) {
    gameBgImg = new Image();
    gameBgImg.src = 'css/game_bg.png';
    gameBgImg.onload = () => {
      if (dialogEl && dialogEl.classList.contains('open')) redrawCanvas();
    };
  }
}

// Default colors
const DEFAULT_TD_COLORS = [
  { name: 'Branco', val: 0xFFFFFFFF },
  { name: 'Preto', val: 0x000000FF },
  { name: 'Amarelo', val: 0xFFFF00FF },
  { name: 'Verde', val: 0x33AA33FF },
  { name: 'Azul', val: 0x33CCFFFF },
  { name: 'Vermelho', val: 0xFF3333FF },
  { name: 'Laranja', val: 0xFF9900FF },
  { name: 'Cinza Escuro', val: 0x222222FF },
];

function toHexRgba(num) {
  const val = Number(num) >>> 0;
  const r = (val >>> 24) & 0xFF;
  const g = (val >>> 16) & 0xFF;
  const b = (val >>> 8) & 0xFF;
  const a = (val & 0xFF) / 255;
  const hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { hex, alpha: a, a, r, g, b, css: `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})` };
}

function hexAndAlphaToTdColor(hexStr, alpha = 1.0) {
  let clean = String(hexStr || '').replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 3) clean = clean.split('').map(c => c + c).join('');
  if (clean.length < 6) clean = clean.padEnd(6, 'F');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(255, Math.round(Number(alpha) * 255)));
  return (((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
}

export function initTextDrawEditor(app) {
  appRef = app;
  dialogEl = document.getElementById('dlgTextDraw');
  if (!dialogEl) return;
  // another project was opened: the history of the one before goes with it
  app.on('project', () => { if (tdUndoProject !== app.project) { tdUndoProject = null; tdUndoStack = []; tdRedoStack = []; tdBase = null; } });
  // the pictures of the own models changed (a picture added or removed): drawn again
  window.addEventListener('samsp-custom-sprites', () => {
    for (const k of [...spriteImageCache.keys()]) if (k.startsWith('mdl-')) spriteImageCache.delete(k);
    if (dialogEl.classList.contains('open')) redrawCanvas();
  });
  // Texts drawn on the canvas do not go through the page translation: redraws when the language changes
  onLanguageChange(() => { if (dialogEl.open) { redrawCanvas(); updateSidebarFields(); } });

  // a change still waiting to be compared (typing) becomes a step before the window closes (X, Esc, Done)
  dialogEl.addEventListener('close', () => {
    dialogEl.classList.remove('open');
    tdPushUndo();
    tdLeftAt = appRef.project?.undoStack.at(-1);
  });

  canvasEl = dialogEl.querySelector('#tdCanvas');
  if (canvasEl) {
    canvasEl.width = TD_SCREEN.w;
    canvasEl.height = TD_SCREEN.h;
    ctx = canvasEl.getContext('2d');
    installViewTransform();
    setupCanvasEvents();
    setupRulerEvents();
    // the window, the expanded mode or the side panel changed size: the canvas follows
    const wrap = dialogEl.querySelector('#tdCanvasWrap');
    if (wrap) watchSize(() => { if (dialogEl.open) { layoutCanvas(); redrawCanvas(); } }, wrap);
  }

  loadGameBg();
  setupDialogEvents();
}

// Mouse coordinates in 640x448 units, through the zoom view
function canvasPoint(e) {
  const r = canvasDisplayRect();
  return {
    sx: view.ox + (e.clientX - r.left) / r.w * TD_WIDTH / view.z,
    sy: view.oy + (e.clientY - r.top) / r.h * TD_HEIGHT / view.z,
  };
}

// Drawing in 640x448 units (background, grid, sprites, models and selection)
function useLogicalUnits() {
  const [kx, ky] = paint?.scale || ONE;
  ctx.setTransform(TD_SCREEN.w / TD_WIDTH * kx, 0, 0, TD_SCREEN.h / TD_HEIGHT * ky, 0, 0);
}
// The pixels of the reference screen (TD_SCREEN): in this window its own canvas has that size; the test in the editor draws them at the size it has
function useScreenUnits() {
  const [kx, ky] = paint?.scale || ONE;
  ctx.setTransform(kx, 0, 0, ky, 0, 0);
}

function setupDialogEvents() {
  const closeBtn = dialogEl.querySelector('.modal-close');
  if (closeBtn) closeBtn.onclick = () => closeTextDrawEditor();

  // Expands the window to the whole editor area and back to its default size
  const expandBtn = dialogEl.querySelector('#tdBtnExpand');
  if (expandBtn) expandBtn.onclick = () => {
    const on = dialogEl.classList.toggle('td-expanded');
    expandBtn.classList.toggle('active', on);
    expandBtn.querySelector('use')?.setAttribute('href', on ? '#i-collapse' : '#i-expand');
    expandBtn.title = on ? t('Voltar ao tamanho padrão') : t('Expandir');
    requestAnimationFrame(() => redrawCanvas());
  };

  const zoomBtn = dialogEl.querySelector('#tdZoomReset');
  if (zoomBtn) zoomBtn.onclick = () => {
    view.z = 1; view.ox = 0; view.oy = 0;
    clampView();
    redrawCanvas();
  };
  // Zoom buttons: around the centre of what is shown
  const zoomBy = (f) => {
    const cx = view.ox + TD_WIDTH / view.z / 2, cy = view.oy + TD_HEIGHT / view.z / 2;
    view.z = Math.max(1, Math.min(ZOOM_MAX, view.z * f));
    view.ox = cx - TD_WIDTH / view.z / 2; view.oy = cy - TD_HEIGHT / view.z / 2;
    clampView();
    redrawCanvas();
  };
  const zIn = dialogEl.querySelector('#tdZoomIn'), zOut = dialogEl.querySelector('#tdZoomOut');
  if (zIn) zIn.onclick = () => zoomBy(1.5);
  if (zOut) zOut.onclick = () => zoomBy(1 / 1.5);
  // The standard view: 16:9 screen and the whole screen at 100%
  const viewReset = dialogEl.querySelector('#tdViewReset');
  if (viewReset) viewReset.onclick = () => {
    viewPrefs.aspect = DEFAULT_ASPECT;
    saveViewPrefs();
    const sel = dialogEl.querySelector('#tdAspect');
    if (sel) sel.value = DEFAULT_ASPECT;
    view.z = 1; view.ox = 0; view.oy = 0;
    layoutCanvas();
    clampView();
    redrawCanvas();
  };
  setupLayoutControls();

  const doneBtn = dialogEl.querySelector('#tdBtnDone');
  if (doneBtn) doneBtn.onclick = () => closeTextDrawEditor();

  const addBtn = dialogEl.querySelector('#tdBtnAdd');
  if (addBtn) {
    addBtn.onclick = () => {
      createNewTextDraw();
    };
  }

  const addBoxBtn = dialogEl.querySelector('#tdBtnAddBox');
  if (addBoxBtn) {
    addBoxBtn.onclick = () => {
      createNewBox();
    };
  }

  const addModelBtn = dialogEl.querySelector('#tdBtnAddModel');
  if (addModelBtn) {
    addModelBtn.onclick = () => {
      createNewModelPreview();
    };
  }

  const addSpriteBtn = dialogEl.querySelector('#tdBtnAddSprite');
  if (addSpriteBtn) {
    addSpriteBtn.onclick = () => {
      createNewSprite();
    };
  }

  const addProgressBtn = dialogEl.querySelector('#tdBtnAddProgress');
  if (addProgressBtn) addProgressBtn.onclick = () => createNewProgressBar();

  const copyPwnBtn = dialogEl.querySelector('#tdBtnCopyPwn');
  if (copyPwnBtn) {
    copyPwnBtn.onclick = () => {
      copyTextDrawsPawn();
    };
  }

  const btnUndo = dialogEl.querySelector('#tdBtnUndo');
  if (btnUndo) {
    btnUndo.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      tdUndo();
    };
  }

  const btnRedo = dialogEl.querySelector('#tdBtnRedo');
  if (btnRedo) {
    btnRedo.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      tdRedo();
    };
  }

  const btnDel = dialogEl.querySelector('#tdBtnDelete');
  if (btnDel) {
    btnDel.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteSelectedTextDraw();
    };
  }

  const btnDup = dialogEl.querySelector('#tdBtnDuplicate');
  if (btnDup) {
    btnDup.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedTextDraw();
    };
  }

  dialogEl.addEventListener('keydown', (e) => {
    const arrow = !e.ctrlKey && !e.metaKey && arrowStep(e);
    if (arrow) {
      // locked items stay where they are
      const list = selectedTds().filter(td => !td.locked);
      if (!list.length || (!arrow.dx && !arrow.dy)) return;
      if (arrow.first) tdPushUndo();
      const round = (v) => Math.round(v * 10) / 10;
      const { dx, dy } = clampMove(list.map(getTextDrawBounds), arrow.dx, arrow.dy);
      for (const td of list) {
        td.x = round(td.x + dx);
        td.y = round(td.y + dy);
        // Left alignment: TextSize X is the absolute end of the box or line and follows the text
        if (sizeFollowsX(td)) td.textSizeX = round(td.textSizeX + dx);
      }
      appRef.project.modified = true;
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }
    // undo, redo, duplicate and delete: the same keys as on the map (Shortcuts window)
    if (keyIs('undo', e)) {
      e.preventDefault();
      e.stopPropagation();
      withFieldDone(tdUndo);
      return;
    }
    if (keyIs('redo', e)) {
      e.preventDefault();
      e.stopPropagation();
      withFieldDone(tdRedo);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G')) {
      // (also with a field or a check in focus: these keys type nothing, and the browser and the map have uses of their own for them)
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) ungroupSelected(); else groupSelected();
      return;
    }
    if (keyIs('sel.duplicate', e)) {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
      if (isMulti()) return;
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedTextDraw();
      return;
    }
    if (keyIs('sel.delete', e)) {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
      e.preventDefault();
      e.stopPropagation();
      const tds = appRef.project?.textDraws || [];
      if (selectedIdx >= 0 && tds[selectedIdx]) {
        deleteSelectedTextDraw();
      }
    }
  });

  const chkGameBg = dialogEl.querySelector('#tdChkGameBg');
  if (chkGameBg) {
    chkGameBg.onchange = (e) => {
      showGameBg = e.target.checked;
      redrawCanvas();
    };
  }

  const chkGrid = dialogEl.querySelector('#tdChkGrid');
  if (chkGrid) {
    chkGrid.onchange = (e) => {
      showGrid = e.target.checked;
      redrawCanvas();
    };
  }

  bindFieldInputs();
}

// ---------- Rulers, guides, margins, magnet and screen shape ----------
function setupLayoutControls() {
  const q = (id) => dialogEl.querySelector(id);
  const aspect = q('#tdAspect');
  if (aspect) {
    aspect.value = viewPrefs.aspect;
    aspect.onchange = () => {
      viewPrefs.aspect = ASPECTS[aspect.value] ? aspect.value : DEFAULT_ASPECT;
      saveViewPrefs();
      layoutCanvas();
      redrawCanvas();
    };
  }
  const bind = (id, key, after) => {
    const el = q(id);
    if (!el) return;
    el.checked = viewPrefs[key];
    el.onchange = () => { viewPrefs[key] = el.checked; saveViewPrefs(); after?.(); redrawCanvas(); };
  };
  bind('#tdChkSafe', 'safe');
  bind('#tdChkRulers', 'rulers', layoutCanvas);
  const magnet = q('#tdBtnMagnet');
  if (magnet) {
    magnet.classList.toggle('active', viewPrefs.magnet);
    magnet.onclick = () => { viewPrefs.magnet = !viewPrefs.magnet; magnet.classList.toggle('active', viewPrefs.magnet); saveViewPrefs(); };
  }
  // Popup of the guides: exact positions, margin, clearing
  const pop = q('#tdGuidePop'), btn = q('#tdBtnGuides');
  if (btn && pop) {
    btn.onclick = (e) => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      btn.classList.toggle('active', !pop.hidden);
      if (!pop.hidden) renderGuideList();
    };
    dialogEl.addEventListener('mousedown', (e) => {
      if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) { pop.hidden = true; btn.classList.remove('active'); }
    });
  }
  const margin = q('#tdMargin');
  if (margin) margin.onchange = () => {
    const v = Math.max(0, Math.min(200, Number(margin.value) || 0));
    if (v === tdLayout().margin) { margin.value = v; return; }
    tdPushUndo();
    tdLayout().margin = v;
    margin.value = v;
    appRef.project.modified = true;
    redrawCanvas();
  };
  const addX = q('#tdGuideAddX'), addY = q('#tdGuideAddY'), clear = q('#tdGuideClear');
  if (addX) addX.onclick = () => addGuide('x', Math.round(view.ox + TD_WIDTH / view.z / 2));
  if (addY) addY.onclick = () => addGuide('y', Math.round(view.oy + TD_HEIGHT / view.z / 2));
  if (clear) clear.onclick = () => {
    const l = tdLayout();
    if (!l.x.length && !l.y.length) return;
    tdPushUndo();
    l.x = []; l.y = [];
    appRef.project.modified = true;
    renderGuideList();
    redrawCanvas();
  };
  const grp = q('#tdBtnGroup'), ungrp = q('#tdBtnUngroup'), lock = q('#tdBtnLock');
  if (grp) grp.onclick = () => groupSelected();
  if (ungrp) ungrp.onclick = () => ungroupSelected();
  if (lock) lock.onclick = () => toggleLockSelected();
}

const roundGuide = (v) => Math.round(v * 100) / 100;
function addGuide(axis, v) {
  const max = axis === 'x' ? TD_WIDTH : TD_HEIGHT;
  if (!Number.isFinite(v)) return;
  tdPushUndo();
  tdLayout()[axis].push(roundGuide(Math.max(0, Math.min(max, v))));
  appRef.project.modified = true;
  renderGuideList();
  redrawCanvas();
}
function setGuide(axis, i, v) {
  const max = axis === 'x' ? TD_WIDTH : TD_HEIGHT;
  const l = tdLayout();
  if (!Number.isFinite(v) || i < 0 || i >= l[axis].length) return;
  v = roundGuide(Math.max(0, Math.min(max, v)));
  if (l[axis][i] === v) return;
  tdPushUndo();
  l[axis][i] = v;
  appRef.project.modified = true;
  renderGuideList();
  redrawCanvas();
}
function removeGuide(axis, i) {
  const l = tdLayout();
  if (i < 0 || i >= l[axis].length) return;
  tdPushUndo();
  l[axis].splice(i, 1);
  appRef.project.modified = true;
  renderGuideList();
  redrawCanvas();
}

// The guides in the popup, each with its position to type
function renderGuideList() {
  const pop = dialogEl?.querySelector('#tdGuidePop');
  if (!pop || !appRef?.project) return;
  const l = tdLayout();
  const margin = pop.querySelector('#tdMargin');
  if (margin && document.activeElement !== margin) margin.value = l.margin;
  for (const axis of ['x', 'y']) {
    const box = pop.querySelector(axis === 'x' ? '#tdGuideListX' : '#tdGuideListY');
    if (!box) continue;
    box.innerHTML = '';
    if (!l[axis].length) {
      const none = document.createElement('div');
      none.className = 'td-guide-none';
      none.textContent = t('Nenhuma');
      box.appendChild(none);
    }
    l[axis].forEach((v, i) => {
      const row = document.createElement('div');
      row.className = 'td-guide-row';
      const inp = document.createElement('input');
      inp.type = 'number'; inp.step = '0.5'; inp.min = '0'; inp.max = axis === 'x' ? '640' : '448'; inp.value = v;
      inp.onchange = () => { if (inp.value.trim() === '') inp.value = v; else setGuide(axis, i, Number(inp.value)); };
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'btn small ghost'; del.title = t('Apagar a guia');
      del.innerHTML = '<svg><use href="#i-x"/></svg>';
      del.onclick = () => removeGuide(axis, i);
      row.append(inp, del);
      box.appendChild(row);
    });
  }
}

// Box to type the exact position of a guide, opened by a double click on it (on the screen or on the ruler)
function editGuideAt(axis, i) {
  const wrap = dialogEl.querySelector('#tdCanvasWrap');
  const l = tdLayout();
  if (!wrap || i < 0 || i >= l[axis].length) return;
  wrap.querySelector('.td-guide-edit')?.remove();
  const r = canvasDisplayRect(), wr = wrap.getBoundingClientRect();
  const v = l[axis][i];
  const box = document.createElement('div');
  box.className = 'td-guide-edit';
  const px = axis === 'x' ? r.left - wr.left + (v - view.ox) * r.w * view.z / TD_WIDTH : r.left - wr.left + 6;
  const py = axis === 'y' ? r.top - wr.top + (v - view.oy) * r.h * view.z / TD_HEIGHT : r.top - wr.top + 6;
  box.style.left = Math.max(2, Math.min(wr.width - 150, px + 6)) + 'px';
  box.style.top = Math.max(2, Math.min(wr.height - 40, py + 6)) + 'px';
  box.innerHTML = `<span>${axis === 'x' ? 'X' : 'Y'}</span><input type="number" step="0.5" min="0" max="${axis === 'x' ? 640 : 448}">`
    + `<button type="button" class="btn small ghost" title="${esc(t('Apagar a guia'))}"><svg><use href="#i-trash"/></svg></button>`;
  const inp = box.querySelector('input');
  inp.value = v;
  let done = false;
  const close = (apply) => {
    if (done) return;
    done = true;
    if (apply && inp.value.trim() !== '') setGuide(axis, i, Number(inp.value));
    box.remove();
  };
  inp.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') close(true);
    else if (e.key === 'Escape') { e.preventDefault(); close(false); }
  };
  inp.onblur = () => setTimeout(() => close(true), 0);
  box.querySelector('button').onmousedown = (e) => { e.preventDefault(); done = true; box.remove(); removeGuide(axis, i); };
  wrap.appendChild(box);
  inp.focus();
  inp.select();
}

// The guide under the mouse (within 4 screen pixels): { axis, i }
function guideAt(sx, sy) {
  if (!viewPrefs.rulers) return null;
  const l = tdLayout(), u = unitPx();
  let best = null;
  l.x.forEach((v, i) => { const d = Math.abs(v - sx) / u.x; if (d <= 4 && (!best || d < best.d)) best = { axis: 'x', i, d }; });
  l.y.forEach((v, i) => { const d = Math.abs(v - sy) / u.y; if (d <= 4 && (!best || d < best.d)) best = { axis: 'y', i, d }; });
  return best;
}

// Where a guide being dragged lands: pulled to the edges and centres of the items, the margins and the middle of
// the screen; otherwise on whole units (Shift: tenths)
function snapGuideValue(axis, v, e) {
  const u = unitPx();
  if (viewPrefs.magnet && !e.altKey) {
    const targets = snapTargets({ axis, margin: viewPrefs.safe ? tdLayout().margin : 0, hud: viewPrefs.safe, others: (appRef.project?.textDraws || []).map(getTextDrawBounds) });
    const s = bestSnap([v], targets.filter(tg => tg.kind !== 'guide'), SNAP_PX * (axis === 'x' ? u.x : u.y));
    if (s) { snapLines = [{ axis, v: s.v }]; return roundGuide(s.v); }
  }
  snapLines = [];
  return e.shiftKey ? Math.round(v * 10) / 10 : Math.round(v);
}

// Mouse down on the rulers: a new guide comes out of them, an existing one is taken by its mark
function setupRulerEvents() {
  const wrap = dialogEl.querySelector('#tdCanvasWrap');
  if (!wrap) return;
  const rulerHit = (e) => {
    if (!viewPrefs.rulers) return null;
    const r = canvasDisplayRect();
    const inTop = e.clientY >= r.top - RULER && e.clientY < r.top && e.clientX >= r.left && e.clientX <= r.left + r.w;
    const inLeft = e.clientX >= r.left - RULER && e.clientX < r.left && e.clientY >= r.top && e.clientY <= r.top + r.h;
    if (!inTop && !inLeft) return null;
    const axis = inTop ? 'x' : 'y';   // the top ruler measures X: its guides are vertical lines
    const { sx, sy } = canvasPoint(e);
    const v = axis === 'x' ? sx : sy, u = unitPx();
    const l = tdLayout();
    const i = l[axis].findIndex(g => Math.abs(g - v) / (axis === 'x' ? u.x : u.y) <= 5);
    // a click in the ruler outside a mark makes a guide of the other direction (the one that comes out of it)
    return i >= 0 ? { axis, i } : { axis: inTop ? 'y' : 'x', i: -1 };
  };
  wrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target === canvasEl || e.target.closest('.td-guide-edit')) return;
    const hit = rulerHit(e);
    if (!hit) return;
    e.preventDefault();
    tdPushUndo();
    dragStartTdSnapshot = tdState();
    guideDrag = { axis: hit.axis, index: hit.i, v: hit.i >= 0 ? tdLayout()[hit.axis][hit.i] : null, moved: false };
  });
  wrap.addEventListener('dblclick', (e) => {
    if (e.target === canvasEl) return;
    const hit = rulerHit(e);
    if (hit && hit.i >= 0) editGuideAt(hit.axis, hit.i);
  });
}

// Lines and areas drawn over the screen, straight in canvas pixels: margins, HUD area, guides and magnet lines
function drawLayoutOverlay() {
  const W = canvasEl.width, H = canvasEl.height, s = disp.dpr;
  rawSetTransform(1, 0, 0, 1, 0, 0);
  ctx.save();
  const label = (text, x, y, color, align = 'left', base = 'bottom') => {
    ctx.font = `600 ${11 * s}px "Segoe UI", sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = base;
    ctx.lineWidth = 3 * s; ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  if (viewPrefs.safe) {
    // HUD of the game: hatched, as nothing should go under it
    for (const z of HUD_ZONES) {
      const x0 = devX(z.x), y0 = devY(z.y), x1 = devX(z.x + z.w), y1 = devY(z.y + z.h);
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      ctx.fillStyle = 'rgba(255, 70, 70, 0.10)';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = 'rgba(255, 90, 90, 0.45)';
      ctx.lineWidth = 1 * s;
      ctx.beginPath();
      const step = 9 * s;
      for (let k = x0 - (y1 - y0); k < x1; k += step) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); }
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255, 90, 90, 0.9)';
      ctx.lineWidth = 1 * s;
      ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
      label(z.label, x0 + 3 * s, y0 + 2 * s, '#FF8080', 'left', 'top');
    }
    // margin of the screen
    const m = tdLayout().margin;
    if (m > 0) {
      const x0 = devX(m), y0 = devY(m), x1 = devX(TD_WIDTH - m), y1 = devY(TD_HEIGHT - m);
      ctx.lineWidth = 3 * s; ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.lineWidth = 1.5 * s; ctx.strokeStyle = '#FF1493';
      ctx.setLineDash([10 * s, 6 * s]);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.setLineDash([]);
      label(t('MARGEM {0} · ÁREA SEGURA {1} × {2}', m, TD_WIDTH - 2 * m, TD_HEIGHT - 2 * m), x0 + 2 * s, y0 - 3 * s, '#FF1493');
    }
  }
  // guides
  if (viewPrefs.rulers) {
    const l = tdLayout();
    ctx.lineWidth = 1 * s;
    ctx.strokeStyle = 'rgba(40, 200, 255, 0.95)';
    ctx.beginPath();
    for (const v of l.x) { const x = Math.round(devX(v)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (const v of l.y) { const y = Math.round(devY(v)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    if (guideDrag && guideDrag.v !== null) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.setLineDash([6 * s, 4 * s]);
      ctx.beginPath();
      if (guideDrag.axis === 'x') { const x = Math.round(devX(guideDrag.v)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      else { const y = Math.round(devY(guideDrag.v)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
      ctx.setLineDash([]);
      const out = guideDrag.out;
      const txt = out ? t('Solte para apagar') : `${guideDrag.axis === 'x' ? 'X' : 'Y'} ${guideDrag.v}`;
      if (guideDrag.axis === 'x') label(txt, devX(guideDrag.v) + 5 * s, 16 * s, out ? '#FF8080' : '#FFFFFF', 'left', 'top');
      else label(txt, 6 * s, devY(guideDrag.v) - 3 * s, out ? '#FF8080' : '#FFFFFF');
    }
  }
  // what the magnet is holding
  if (snapLines.length) {
    ctx.lineWidth = 1 * s;
    ctx.strokeStyle = '#FF4FA3';
    ctx.setLineDash([4 * s, 3 * s]);
    ctx.beginPath();
    for (const sl of snapLines) {
      if (sl.axis === 'x') { const x = Math.round(devX(sl.v)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      else { const y = Math.round(devY(sl.v)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  useLogicalUnits();
}

// The rulers, on their own canvas over the area of the screen
function drawRulers() {
  const rc = dialogEl?.querySelector('#tdRulers');
  if (!rc) return;
  const rctx = rc.getContext('2d');
  rctx.setTransform(1, 0, 0, 1, 0, 0);
  rctx.clearRect(0, 0, rc.width, rc.height);
  if (!viewPrefs.rulers) return;
  const wrap = dialogEl.querySelector('#tdCanvasWrap');
  const wr = wrap.getBoundingClientRect(), r = canvasDisplayRect();
  const dpr = rc.width / Math.max(1, wr.width);
  const colors = {
    bg: themeVar('--bg-soft', '#151a24'), tick: themeVar('--paper-dim', '#7d8595'), text: themeVar('--paper-mute', '#aab2c0'),
    out: 'rgba(0, 0, 0, 0.25)', guide: 'rgb(40, 200, 255)', mark: '#FF4FA3', edge: themeVar('--line', '#2a3140'),
    band: 'rgba(0, 204, 255, 0.22)',
  };
  const sel = unionBounds(selectedTds().map(getTextDrawBounds));
  const l = tdLayout();
  const left = r.left - wr.left, top = r.top - wr.top;
  drawRuler({ ctx: rctx, horizontal: true, x: left, y: top - RULER, len: r.w, from: view.ox, ppu: r.w * view.z / TD_WIDTH, dpr, colors,
    guides: l.x, band: sel ? [sel.x, sel.x + sel.w] : null, mark: mouseUnits?.sx ?? null });
  drawRuler({ ctx: rctx, horizontal: false, x: left - RULER, y: top, len: r.h, from: view.oy, ppu: r.h * view.z / TD_HEIGHT, dpr, colors,
    guides: l.y, band: sel ? [sel.y, sel.y + sel.h] : null, mark: mouseUnits?.sy ?? null });
  rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  rctx.fillStyle = colors.bg;
  rctx.fillRect(left - RULER, top - RULER, RULER, RULER);
}

// ---------- Groups and locking ----------
const newTdGroupId = () => 'tg' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
// Every item of the groups of these items
function withGroups(list) {
  const tds = appRef.project?.textDraws || [];
  const ids = new Set(list.map(td => td.group).filter(Boolean));
  if (!ids.size) return list;
  return tds.filter(td => list.includes(td) || (td.group && ids.has(td.group)));
}
function groupSelected() {
  const list = selectedTds();
  if (list.length < 2) { toast(t('Selecione dois ou mais elementos (Shift ou Ctrl + clique) para agrupar.'), 'warn'); return; }
  tdPushUndo();
  const id = newTdGroupId();
  for (const td of list) td.group = id;
  appRef.project.modified = true;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}
function ungroupSelected() {
  const list = selectedTds().filter(td => td.group);
  if (!list.length) return;
  tdPushUndo();
  const ids = new Set(list.map(td => td.group));
  for (const td of appRef.project.textDraws) if (ids.has(td.group)) td.group = '';
  appRef.project.modified = true;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}
function toggleLockSelected(list = selectedTds()) {
  if (!list.length) return;
  tdPushUndo();
  const lock = !list.every(td => td.locked);
  for (const td of list) td.locked = lock;
  appRef.project.modified = true;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}
function syncGroupButtons() {
  const list = selectedTds();
  const grp = dialogEl.querySelector('#tdBtnGroup'), ungrp = dialogEl.querySelector('#tdBtnUngroup'), lock = dialogEl.querySelector('#tdBtnLock');
  if (grp) grp.disabled = list.length < 2 || (new Set(list.map(td => td.group)).size === 1 && Boolean(list[0].group));
  if (ungrp) ungrp.disabled = !list.some(td => td.group);
  if (lock) {
    const locked = list.length > 0 && list.every(td => td.locked);
    lock.disabled = !list.length;
    lock.classList.toggle('active', locked);
    lock.querySelector('span').textContent = locked ? t('Destravar') : t('Travar');
  }
}

function bindFieldInputs() {
  const bind = (id, prop, isNum = false) => {
    const el = dialogEl.querySelector(id);
    if (!el) return;
    el.oninput = () => {
      const td = getSelectedTd();
      if (!td) return;
      td[prop] = isNum ? +el.value : el.value;
      redrawCanvas();
      if (prop === 'text' || prop === 'isPlayer' || prop === 'font') updateSidebarList();
    };
  };

  bind('#tdText', 'text');
  // A line break in the text is the game's ~n~ tag: Enter writes it and a pasted break becomes it, so the field shows
  // where each line ends, as in the exported code
  const txtEl = dialogEl.querySelector('#tdText');
  if (txtEl) {
    txtEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      txtEl.setRangeText('~n~', txtEl.selectionStart, txtEl.selectionEnd, 'end');
      txtEl.dispatchEvent(new Event('input', { bubbles: true }));
    });
    txtEl.addEventListener('input', () => {
      if (!/[\r\n]/.test(txtEl.value)) return;
      const caret = txtEl.selectionEnd;
      const before = txtEl.value.slice(0, caret).replace(/\r?\n|\r/g, '~n~');
      txtEl.value = before + txtEl.value.slice(caret).replace(/\r?\n|\r/g, '~n~');
      txtEl.setSelectionRange(before.length, before.length);
      const td = getSelectedTd();
      if (td) { td.text = txtEl.value; redrawCanvas(); updateSidebarList(); }
    });
  }
  bind('#tdPosX', 'x', true);
  const posX = dialogEl.querySelector('#tdPosX');
  if (posX) {
    const setX = posX.oninput;
    posX.oninput = () => {
      // Without a box the end of the line goes along, so a left-aligned text keeps its lines (a box keeps its end)
      const td = getSelectedTd();
      if (td && !td.useBox && isTextFont(td) && getTdAlign(td) === 1) {
        td.textSizeX = exact((Number(td.textSizeX) || 0) + (+posX.value) - (Number(td.x) || 0));
        const sizeEl = dialogEl.querySelector('#tdSizeX');
        if (sizeEl) sizeEl.value = td.textSizeX;
      }
      setX();
    };
  }
  bind('#tdPosY', 'y', true);
  bind('#tdLetterX', 'letterSizeX', true);
  bind('#tdLetterY', 'letterSizeY', true);
  // Keep proportions: an editor choice (kept like the magnet); typing one letter size also sets the other one
  const keep = dialogEl.querySelector('#tdKeepRatio');
  if (keep) {
    keep.checked = Boolean(viewPrefs.keepRatio);
    keep.onchange = () => { viewPrefs.keepRatio = keep.checked; saveViewPrefs(); };
  }
  for (const [id, otherId, other, k] of [['#tdLetterX', '#tdLetterY', 'letterSizeY', LETTER_RATIO], ['#tdLetterY', '#tdLetterX', 'letterSizeX', 1 / LETTER_RATIO]]) {
    const el = dialogEl.querySelector(id);
    el?.addEventListener('input', () => {
      const td = getSelectedTd();
      if (!td || !viewPrefs.keepRatio || !isTextFont(td) || isBoxOnly(td) || !(+el.value > 0)) return;
      td[other] = Number((+el.value * k).toFixed(3));
      const o = dialogEl.querySelector(otherId);
      if (o) o.value = td[other];
      redrawCanvas();
    });
  }
  bind('#tdSizeX', 'textSizeX', true);
  bind('#tdSizeY', 'textSizeY', true);
  // Progress bar
  const pbName = dialogEl.querySelector('#tdPbName');
  if (pbName) {
    pbName.onfocus = () => tdPushUndo();
    pbName.oninput = () => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      td.name = pbName.value;
      appRef.project.modified = true;
      updateSidebarList();
    };
  }
  bindPbPlusFields();
  for (const [id, prop, isInt] of [['#tdPbWidth', 'pbWidth'], ['#tdPbHeight', 'pbHeight'], ['#tdPbMax', 'pbMax'], ['#tdPbMin', 'pbMin'], ['#tdPbValue', 'pbValue'], ['#tdPbDir', 'pbDir', true]]) {
    const el = dialogEl.querySelector(id);
    if (!el) continue;
    el.onfocus = () => tdPushUndo();
    el.oninput = el.onchange = (ev) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      let v = Number(el.value);
      if (!Number.isFinite(v)) return;
      const min = prop === 'pbWidth' ? pbMinSize(td.pbStyle).w : prop === 'pbHeight' ? pbMinSize(td.pbStyle).h : null;
      if (min !== null && v < min) {
        if (ev?.type !== 'change') return; // typing: waits until finished before applying the minimum
        v = min;
        el.value = v;
      }
      const oldMax = Number(td.pbMax) || 0;
      td[prop] = isInt ? (v | 0) : v;
      if (prop === 'pbWidth' || prop === 'pbHeight' || prop === 'pbDir') syncPbBorderLimit(td);
      if (prop === 'pbMax') {
        const cur = Number(td.pbAutoFillMax ?? oldMax);
        td.pbAutoFillMax = (cur === oldMax || cur > td.pbMax) ? Math.max(0, Number(td.pbMax) || 0) : cur;
        syncAutoFillControls(td);
      }
      appRef.project.modified = true;
      redrawCanvas();
    };
  }

  // Bar border and blink: out-of-range values go back to the limit (the include also checks)
  const pbLimited = [
    ['#tdPbBorder', 'pbBorder', (v) => { const td = getSelectedTd(); return fitPbBorder(v, td?.pbWidth, td?.pbHeight); }],
    ['#tdPbBlinkInterval', 'pbBlinkInterval', clampPbBlinkInterval],
    ['#tdPbBlinkDuration', 'pbBlinkDuration', clampPbBlinkDuration],
  ];
  for (const [id, prop, clamp] of pbLimited) {
    const el = dialogEl.querySelector(id);
    if (!el) continue;
    el.onfocus = () => tdPushUndo();
    // Typing: only uses the value if it is already within the limit, without touching the field.
    // On leaving the field (or Enter): applies the limit and shows the final value.
    const apply = (fix) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      const typed = Number(String(el.value).replace(',', '.'));
      const v = clamp(el.value);
      if (!fix && (el.value === '' || !Number.isFinite(typed) || v !== typed)) return;
      td[prop] = v;
      if (fix) el.value = prop === 'pbBorder' ? decimalText(v) : v;
      appRef.project.modified = true;
      redrawCanvas();
    };
    el.oninput = () => apply(false);
    el.onchange = () => apply(true);
  }
  const blinkBox = dialogEl.querySelector('#tdPbBlink');
  const blinkOwn = dialogEl.querySelector('#tdPbBlinkOwn');
  const blinkColor = dialogEl.querySelector('#tdPbBlinkColor');
  const syncBlinkFields = (td) => {
    const box = dialogEl.querySelector('#tdPbBlinkFields');
    if (box) box.style.display = td?.pbBlink ? 'flex' : 'none';
    const row = dialogEl.querySelector('#tdPbBlinkColorRow');
    if (row) row.style.display = td?.pbBlinkColor ? 'flex' : 'none';
  };
  const blinkColorValue = () => ((parseInt((blinkColor?.value || '#ffffff').slice(1), 16) << 8) | 0xFF) >>> 0;
  if (blinkBox) blinkBox.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    td.pbBlink = blinkBox.checked;
    if (td.pbBlinkInterval === undefined) td.pbBlinkInterval = PB_LIMITS.blinkDefault;
    syncBlinkFields(td);
    appRef.project.modified = true;
    restartBlinkPreview();
  };
  if (blinkOwn) blinkOwn.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    td.pbBlinkColor = blinkOwn.checked ? 0 : blinkColorValue();
    syncBlinkFields(td);
    appRef.project.modified = true;
    redrawCanvas();
  };
  if (blinkColor) {
    blinkColor.onfocus = () => tdPushUndo();
    blinkColor.oninput = () => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress' || blinkOwn?.checked) return;
      td.pbBlinkColor = blinkColorValue();
      appRef.project.modified = true;
      redrawCanvas();
    };
  }
  // Border color (0 = black with the bar's alpha) and border color during the blink (0 = no blink)
  const colorPair = (checkId, rowId, inputId, prop, checkMeansDefault) => {
    const check = dialogEl.querySelector(checkId), input = dialogEl.querySelector(inputId);
    const value = () => ((parseInt((input?.value || '#000000').slice(1), 16) << 8) | 0xFF) >>> 0;
    if (check) check.onchange = () => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      tdPushUndo();
      const useDefault = checkMeansDefault ? check.checked : !check.checked;
      td[prop] = useDefault ? 0 : value();
      syncPbColorRows(td);
      appRef.project.modified = true;
      redrawCanvas();
    };
    if (input) {
      input.onfocus = () => tdPushUndo();
      input.oninput = () => {
        const td = getSelectedTd();
        if (!td || td.type !== 'progress' || !td[prop]) return;
        td[prop] = value();
        appRef.project.modified = true;
        redrawCanvas();
      };
    }
  };
  colorPair('#tdPbBorderDefault', '#tdPbBorderColorRow', '#tdPbBorderColor', 'pbBorderColor', true);
  colorPair('#tdPbBlinkBorder', '#tdPbBlinkBorderColorRow', '#tdPbBlinkBorderColor', 'pbBlinkBorderColor', false);
  syncPbBlinkFields = syncBlinkFields;

  const autoBtn = dialogEl.querySelector('#tdPbAutoFill');
  if (autoBtn) autoBtn.onclick = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    td.pbAutoFill = !td.pbAutoFill; // desligar volta a mostrar o valor atual
    td.pbAutoFillMax = clampPbAutoFillMax(td.pbAutoFillMax ?? td.pbMax, td.pbMax);
    autoFillStart.set(td, performance.now());
    appRef.project.modified = true;
    syncAutoFillControls(td);
    syncPbPlusFields(td);
    restartBlinkPreview();
  };
  const autoMax = dialogEl.querySelector('#tdPbAutoFillMax');
  if (autoMax) {
    autoMax.onfocus = () => tdPushUndo();
    const applyAutoMax = (fix) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      const typed = Number(String(autoMax.value).replace(',', '.'));
      const v = clampPbAutoFillMax(autoMax.value, td.pbMax);
      if (!fix && (autoMax.value === '' || !Number.isFinite(typed) || v !== typed)) return; // typing: valid values only
      td.pbAutoFillMax = v;
      if (fix) autoMax.value = v;
      appRef.project.modified = true;
      redrawCanvas();
    };
    autoMax.oninput = () => applyAutoMax(false);
    autoMax.onchange = () => applyAutoMax(true);
  }

  // Bar style: when switching a bar to a round shape, the box becomes 40 x 50 (round on screen)
  const styleSel = dialogEl.querySelector('#tdPbStyle');
  if (styleSel) styleSel.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    const before = td.pbStyle | 0;
    td.pbStyle = clampPbStyle(styleSel.value);
    if (before === 0 && td.pbStyle !== 0 && td.pbHeight < td.pbWidth * 0.6) { td.pbWidth = 40; td.pbHeight = 50; }
    if (td.pbStyle === 0 && before !== 0 && td.pbHeight > td.pbWidth * 0.6) { td.pbWidth = 120; td.pbHeight = 12; }
    if (!td.pbSegments) td.pbSegments = 24;
    // Each style has its own minimum size in the include
    const pbMin = pbMinSize(td.pbStyle);
    td.pbWidth = Math.max(pbMin.w, Number(td.pbWidth) || 0);
    td.pbHeight = Math.max(pbMin.h, Number(td.pbHeight) || 0);
    appRef.project.modified = true;
    updateSidebarFields();
    updateSidebarList();
    redrawCanvas();
  };
  const segInp = dialogEl.querySelector('#tdPbSegments');
  if (segInp) {
    segInp.onfocus = () => tdPushUndo();
    const applySeg = (fix) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      const v = clampPbSegments(segInp.value);
      if (!fix && (segInp.value === '' || Number(segInp.value) !== v)) return; // typing: only already valid values
      td.pbSegments = v;
      if (fix) segInp.value = v;
      syncPbStyleRows(td);
      appRef.project.modified = true;
      redrawCanvas();
    };
    segInp.oninput = () => applySeg(false);
    segInp.onchange = () => applySeg(true);
  }
  // Size of each ring segment (1 = the default)
  const scaleInp = dialogEl.querySelector('#tdPbSegScale');
  if (scaleInp) {
    scaleInp.onfocus = () => tdPushUndo();
    const applyScale = (fix) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      const v = clampPbSegmentScale(scaleInp.value);
      if (!fix && (scaleInp.value === '' || Number(scaleInp.value) !== v)) return; // typing: only already valid values
      td.pbSegmentScale = v;
      if (fix) scaleInp.value = v;
      appRef.project.modified = true;
      redrawCanvas();
    };
    scaleInp.oninput = () => applyScale(false);
    scaleInp.onchange = () => applyScale(true);
  }

  // Outline and shadow: only on (1) or off (0)
  for (const [id, prop] of [['#tdOutline', 'outline'], ['#tdShadow', 'shadow']]) {
    const el = dialogEl.querySelector(id);
    if (!el) continue;
    el.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      tdPushUndo();
      td[prop] = el.checked ? 1 : 0;
      appRef.project.modified = true;
      redrawCanvas();
    };
  }
  bind('#tdPreviewModel', 'previewModel', true);
  bind('#tdPreviewRotX', 'previewRotX', true);
  bind('#tdPreviewRotY', 'previewRotY', true);
  bind('#tdPreviewRotZ', 'previewRotZ', true);
  bind('#tdPreviewZoom', 'previewZoom', true);

  const selFont = wrapSelect(dialogEl.querySelector('#tdFont')); // the long font names wrap
  if (selFont) {
    selFont.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      const wasPicture = td.font === 4 || td.font === 5;
      td.font = +selFont.value;
      if (td.font === 4 || td.font === 5) {
        if (!td.textSizeX || td.textSizeX > 400) td.textSizeX = 80;
        if (!td.textSizeY || td.textSizeY > 400) td.textSizeY = 80;
      } else if (wasPicture && getTdAlign(td) !== 3) {
        // From a picture back to letters: its width and height in TextSize would break the text, so the box fits the
        // text and a text without a box goes to the edge of the screen
        if (td.useBox) {
          const textW = Math.ceil(textDrawTextWidth(td));
          if (getTdAlign(td) === 2) td.textSizeY = textW; else td.textSizeX = Math.round(td.x + textW);
        } else setLineWidth(td, TD_WIDTH);
      }
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
    };
  }

  const btnOpenSprite = dialogEl.querySelector('#btnOpenSpritePicker');
  if (btnOpenSprite) {
    btnOpenSprite.onclick = () => {
      const td = getSelectedTd();
      openSpritePicker({
        currentSprite: td?.text || 'hud:radardisc',
        onSelect: (val) => {
          if (td) {
            td.text = val;
            const txt = dialogEl.querySelector('#tdText');
            if (txt) txt.value = val;
            updateSidebarList();
            redrawCanvas();
          }
        }
      });
    };
  }

  const selAlign = dialogEl.querySelector('#tdAlign');
  if (selAlign) {
    selAlign.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      tdPushUndo();
      const prevAlign = getTdAlign(td);
      const newAlign = +selAlign.value;
      // Without a box, TextSize still says where the game breaks the lines: the new alignment gets the same line width,
      // so the text keeps its lines (a new text is centred with TextSize X 0, which on the left broke every word)
      const keepLine = prevAlign !== newAlign && !td.useBox && isTextFont(td) ? usableLineWidth(td) : null;
      if (prevAlign !== newAlign && td.useBox && td.font !== 4 && td.font !== 5) {
        // The right box does not use TextSize in the game; in the other alignments it wraps the text again
        const textW = Math.ceil(textDrawTextWidth(td));
        if (newAlign === 2) td.textSizeY = textW;
        else if (newAlign === 1) td.textSizeX = Math.round(td.x + textW);
        else toast(RIGHT_BOX_HINT, 'warn', 6000);
      }
      td.align = newAlign;
      td.alignment = newAlign;
      if (keepLine !== null) setLineWidth(td, keepLine);
      appRef.project.modified = true;
      updateSidebarFields();
      redrawCanvas();
    };
  }

  const chkBox = dialogEl.querySelector('#tdUseBox');
  if (chkBox) {
    chkBox.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      tdPushUndo();
      td.useBox = chkBox.checked ? 1 : 0;
      if (td.useBox && td.font !== 4 && td.font !== 5) {
        const align = getTdAlign(td);
        const textW = Math.ceil(textDrawTextWidth(td));
        if (align === 2) td.textSizeY = textW;
        else if (align === 3) toast(RIGHT_BOX_HINT, 'warn', 6000);
        else td.textSizeX = Math.round(td.x + textW);
      }
      appRef.project.modified = true;
      updateSidebarFields();
      redrawCanvas();
    };
  }

  const chkProp = dialogEl.querySelector('#tdProportional');
  if (chkProp) {
    chkProp.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      td.proportional = chkProp.checked ? 1 : 0;
      redrawCanvas();
    };
  }

  const chkSel = dialogEl.querySelector('#tdSelectable');
  if (chkSel) {
    chkSel.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      td.selectable = chkSel.checked ? 1 : 0;
      redrawCanvas();
    };
  }

  // Creation order (layers): buttons below the list
  for (const [id, where] of [['#tdOrderBack', 'back'], ['#tdOrderDown', -1], ['#tdOrderUp', 1], ['#tdOrderFront', 'front']]) {
    const b = dialogEl.querySelector(id);
    if (b) b.onclick = () => moveSelectedTd(where);
  }

  // TextDrawFX effect: the list of effects and the fields of the chosen one (made from the table in tdfx.js)
  const fxSel = dialogEl.querySelector('#tdFx');
  if (fxSel) fxSel.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type === 'progress') return;
    tdPushUndo();
    // The old effect leaves completely: the cinema bars made for a text go away with it (the new effect goes to that text)
    const target = removeFillSet(removeLetterbox(td));
    target.fx = fxSel.value ? newFx(fxSel.value, target) : null;
    selectedIdx = appRef.project.textDraws.indexOf(target);
    if (target.fx?.type === 'letterbox') setupLetterbox(target);
    else if (target.fx?.type === 'fill' && !isBoxOnly(target)) setupFill(target);
    appRef.project.modified = true;
    updateSidebarFields();
    updateSidebarList();
    restartBlinkPreview();
  };
  const fxReplay = dialogEl.querySelector('#tdFxReplay');
  if (fxReplay) fxReplay.onclick = () => restartBlinkPreview();

  const chkPlayer = dialogEl.querySelector('#tdIsPlayer');
  if (chkPlayer) {
    chkPlayer.onchange = () => {
      const td = getSelectedTd();
      if (!td) return;
      td.isPlayer = chkPlayer.checked;
      syncFxFields(td); // an effect that only exists for PlayerTextDraws is off for a global one
      normalizeTdOrder();
      updateSidebarList();
      redrawCanvas();
    };
  }

  // Cores: Texto
  const colColor = dialogEl.querySelector('#tdColor');
  const alphaColor = dialogEl.querySelector('#tdAlpha');
  const onColorChange = () => {
    const td = getSelectedTd();
    if (!td) return;
    td.color = hexAndAlphaToTdColor(colColor.value, +alphaColor.value / 100);
    redrawCanvas();
  };
  if (colColor) colColor.oninput = onColorChange;
  if (alphaColor) alphaColor.oninput = onColorChange;

  // Cores: Box
  const colBox = dialogEl.querySelector('#tdBoxColor');
  const alphaBox = dialogEl.querySelector('#tdBoxAlpha');
  const onBoxColorChange = () => {
    const td = getSelectedTd();
    if (!td) return;
    td.boxColor = hexAndAlphaToTdColor(colBox.value, +alphaBox.value / 100);
    redrawCanvas();
  };
  if (colBox) colBox.oninput = onBoxColorChange;
  if (alphaBox) alphaBox.oninput = onBoxColorChange;
}

// 3D model thumbnail cache (Font 5)
const modelImgCache = new Map();

function getOrLoadModelThumbnail(modelId) {
  const id = Number(modelId) || 0;
  if (!id) return null;
  if (modelImgCache.has(id)) {
    return modelImgCache.get(id);
  }
  const entry = { img: new Image(), cleanCanvas: null, loaded: false, failed: false };
  entry.img.crossOrigin = 'anonymous';
  entry.img.onload = () => {
    try {
      const w = entry.img.naturalWidth || entry.img.width;
      const h = entry.img.naturalHeight || entry.img.height;
      if (w > 0 && h > 0) {
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const octx = off.getContext('2d');
        octx.drawImage(entry.img, 0, 0);
        const imgData = octx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          if (Math.abs(d[i] - 43) <= 10 && Math.abs(d[i + 1] - 51) <= 10 && Math.abs(d[i + 2] - 59) <= 10) {
            d[i + 3] = 0;
          }
        }
        octx.putImageData(imgData, 0, 0);
        entry.cleanCanvas = off;
      }
    } catch (_) {}
    entry.loaded = true;
    redrawCanvas();
  };
  entry.img.onerror = () => {
    if (appRef?.thumbs?.request) {
      appRef.thumbs.request(id, (url) => {
        if (url && url !== entry.img.src) {
          entry.img.src = url;
          return;
        }
        entry.failed = true;
        redrawCanvas();
      });
    } else {
      entry.failed = true;
      redrawCanvas();
    }
  };
  entry.img.src = `/thumbs/obj/${id}.webp?v=3`;
  modelImgCache.set(id, entry);
  return entry;
}

// ---------- Selection marks ----------
// Dashed rectangle around a selected TextDraw, with grips on its corners and the middle of its sides; any side or corner
// is dragged to resize. Measured in screen pixels, so they keep their size at any zoom
function selectionRect(td) {
  const b = getTextDrawBounds(td), u = unitPx();
  return { x: b.x - 5 * u.x, y: b.y - 5 * u.y, w: b.w + 10 * u.x, h: b.h + 10 * u.y };
}
// A side is picked from EDGE_OUT screen pixels outside the dashed line to EDGE_IN inside it (the item itself starts
// 5 px inside, so it can still be dragged to move it); a corner reaches a bit further
const EDGE_IN = 3, EDGE_OUT = 6, CORNER_OUT = 9, GRIP = 7;
// Where the sides are grabbed: the selection rectangle, kept a little inside the view, so an item on the edge of the
// screen (or of the zoomed view) can still be resized from that side
function gripRect(td) {
  const r = selectionRect(td), u = unitPx(), m = GRIP;
  const x0 = Math.max(r.x, view.ox + m * u.x), y0 = Math.max(r.y, view.oy + m * u.y);
  const x1 = Math.min(r.x + r.w, view.ox + TD_WIDTH / view.z - m * u.x), y1 = Math.min(r.y + r.h, view.oy + TD_HEIGHT / view.z - m * u.y);
  return x1 - x0 < 2 * m * u.x || y1 - y0 < 2 * m * u.y ? r : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// Side or corner of the single selected TextDraw under the point: { ex, ey } (-1 left/top, 1 right/bottom, 0 none) or null
function resizeEdgeAt(sx, sy) {
  if (isMulti()) return null;
  const td = getSelectedTd();
  if (!td || td.locked) return null;
  const r = gripRect(td), u = unitPx();
  const px = (v) => v / u.x, py = (v) => v / u.y;   // units -> screen pixels
  const dl = px(r.x - sx), dr = px(sx - r.x - r.w), dt = py(r.y - sy), db = py(sy - r.y - r.h);
  const near = (d, out) => d <= out && d >= -EDGE_IN;
  const inX = dl <= CORNER_OUT && dr <= CORNER_OUT, inY = dt <= CORNER_OUT && db <= CORNER_OUT;
  if (!inX || !inY) return null;
  const pick = (a, b, out) => (near(a, out) && near(b, out) ? (a >= b ? -1 : 1) : near(a, out) ? -1 : near(b, out) ? 1 : 0);
  // corner first (a little more room), then a single side inside the span of the rectangle
  const cx = pick(dl, dr, CORNER_OUT), cy = pick(dt, db, CORNER_OUT);
  if (cx && cy) return { ex: cx, ey: cy };
  const ex = dt <= EDGE_OUT && db <= EDGE_OUT ? pick(dl, dr, EDGE_OUT) : 0;
  const ey = dl <= EDGE_OUT && dr <= EDGE_OUT ? pick(dt, db, EDGE_OUT) : 0;
  if (ex && !ey) return { ex, ey: 0 };
  if (ey && !ex) return { ex: 0, ey };
  return null;
}
// Standard double arrow of each side and corner
const resizeCursor = (h) => (!h ? '' : !h.ey ? 'ew-resize' : !h.ex ? 'ns-resize' : h.ex === h.ey ? 'nwse-resize' : 'nesw-resize');
// Topmost TextDraw under the point (display order: the last one is on top)
function tdIndexAt(sx, sy) {
  const tds = appRef.project?.textDraws || [];
  for (let i = tds.length - 1; i >= 0; i--) {
    if (tds[i].locked) continue;   // a locked item lets the click through
    const b = getTextDrawBounds(tds[i]);
    if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) return i;
  }
  return -1;
}
// Inside the selection rectangle of a selected TextDraw or on its border
function inSelectionArea(sx, sy) {
  const u = unitPx();
  return selectedTds().filter(td => !td.locked).some(td => {
    const r = selectionRect(td);
    return sx >= r.x - 4 * u.x && sx <= r.x + r.w + 4 * u.x && sy >= r.y - 4 * u.y && sy <= r.y + r.h + 4 * u.y;
  });
}

// A moved TextDraw may cross every edge of the screen, but a part of it always stays on screen to be clicked and dragged
const KEEP_VISIBLE = 8;
function clampMove(boundsList, dx, dy) {
  let dxMin = -Infinity, dxMax = Infinity, dyMin = -Infinity, dyMax = Infinity;
  for (const b of boundsList) {
    const kx = Math.min(KEEP_VISIBLE, b.w), ky = Math.min(KEEP_VISIBLE, b.h);
    dxMin = Math.max(dxMin, kx - b.x - b.w); dxMax = Math.min(dxMax, TD_WIDTH - kx - b.x);
    dyMin = Math.max(dyMin, ky - b.y - b.h); dyMax = Math.min(dyMax, TD_HEIGHT - ky - b.y);
  }
  return { dx: Math.min(dxMax, Math.max(dxMin, dx)), dy: Math.min(dyMax, Math.max(dyMin, dy)) };
}

function startMove(list, sx, sy) {
  list = list.filter(td => !td.locked);
  if (!list.length) return;
  isDraggingTd = {
    idx: selectedIdx,
    isResize: false,
    startX: sx,
    startY: sy,
    items: list.map(td => ({ td, x: td.x, y: td.y, sizeX: td.textSizeX, b: getTextDrawBounds(td) })),
  };
}

// Magnet of a move: how much more to move so an edge or the centre of the moved items lands on a guide, a margin,
// the HUD area, the middle of the screen or an edge or centre of another item. Returns { dx, dy, sx, sy }
// (sx/sy: pulled on that axis) and keeps the lines used in snapLines.
function moveSnap(drag, dx, dy, off) {
  snapLines = [];
  if (!viewPrefs.magnet || off) return { dx, dy };
  if (!drag.union) drag.union = unionBounds(drag.items.map(it => it.b));
  if (!drag.others) {
    const moving = new Set(drag.items.map(it => it.td));
    drag.others = (appRef.project?.textDraws || []).filter(td => !moving.has(td)).map(getTextDrawBounds);
  }
  const u = unitPx(), b = drag.union, l = tdLayout();
  const out = { dx, dy };
  for (const axis of ['x', 'y']) {
    const d = axis === 'x' ? dx : dy;
    const moved = axis === 'x' ? { ...b, x: b.x + d } : { ...b, y: b.y + d };
    const targets = snapTargets({ axis, guides: viewPrefs.rulers ? l[axis] : [], margin: viewPrefs.safe ? l.margin : 0, hud: viewPrefs.safe, others: drag.others });
    const s = bestSnap(edgesOf(moved, axis), targets, SNAP_PX * (axis === 'x' ? u.x : u.y));
    if (!s) continue;
    if (axis === 'x') { out.dx = d + s.d; out.sx = true; } else { out.dy = d + s.d; out.sy = true; }
    snapLines.push({ axis, v: s.v });
  }
  return out;
}

// ---------- Resizing by the sides and corners ----------
const UNIT_X = TD_SCREEN.w / TD_WIDTH, UNIT_Y = TD_SCREEN.h / TD_HEIGHT;   // reference pixels per unit
const isTextFont = (td) => td.type !== 'progress' && td.font !== 4 && td.font !== 5;
// "Keep proportions": the letters keep the standard shape, Y four times X (open.mp's advice; the game halves the
// TextDraw Y, so on screen it is the 1:2 of the game's own HUD texts)
const LETTER_RATIO = 4;
const LETTER_MIN = 0.05;
const exact = (v) => Math.round(v * 100) / 100;
// TextSize X is the absolute end of the line (and of the box) of a left-aligned text, so it goes along when the text moves
const sizeFollowsX = (td) => isTextFont(td) && (getTdAlign(td) === 1 || (Boolean(td.useBox) && getTdAlign(td) === 3));

// Width at which the game breaks the lines of a text, with or without a box (CFont wrap): TextSize X minus x on the left,
// TextSize Y in the centre and x on the right (SA-MP sets no right wrap)
function lineWidthOf(td) {
  const a = getTdAlign(td), x = Number(td.x) || 0;
  return a === 2 ? Number(td.textSizeY) || 0 : a === 3 ? x : (Number(td.textSizeX) || 0) - x;
}
function setLineWidth(td, w) {
  const a = getTdAlign(td), x = Number(td.x) || 0;
  // wider than the screen only as far as the text itself goes
  const fit = (v, max, textEnd) => Math.ceil((v > max ? Math.min(v, Math.max(max, Math.ceil(textEnd))) : v) * 100) / 100;
  if (a === 2) td.textSizeY = fit(w, TD_WIDTH, textDrawTextWidth(td));
  else if (a === 1) td.textSizeX = fit(x + w, TD_WIDTH, x + textDrawTextWidth(td));
}
// Line width of a text without a box, where a width of 0 or less (every word on its own line) counts as the whole screen
function usableLineWidth(td) {
  const w = lineWidthOf(td);
  if (w > 0) return w;
  return getTdAlign(td) === 2 ? TD_WIDTH : Math.max(TD_WIDTH - (Number(td.x) || 0), textDrawTextWidth(td));
}

function shiftTd(td, mx, my) {
  if (mx) {
    if (sizeFollowsX(td)) td.textSizeX = exact((Number(td.textSizeX) || 0) + mx);
    td.x = exact((Number(td.x) || 0) + mx);
  }
  if (my) td.y = exact((Number(td.y) || 0) + my);
}
function textRectUnits(td) {
  const r = layoutTextDraw(td).textRect;
  return { x: r.left / UNIT_X, y: r.top / UNIT_Y, w: (r.right - r.left) / UNIT_X, h: (r.bottom - r.top) / UNIT_Y };
}
// Rectangle that stays put on the side opposite to the one dragged: the text itself for a right-aligned box, which always
// starts at the left edge of the screen; otherwise what is selected
const anchorRect = (td) => (isTextFont(td) && td.useBox && getTdAlign(td) === 3 ? textRectUnits(td) : getTextDrawBounds(td));

const RESIZE_KEYS = ['x', 'y', 'textSizeX', 'textSizeY', 'letterSizeX', 'letterSizeY', 'pbWidth', 'pbHeight'];
function startResize(td, edge, sx, sy) {
  const orig = {};
  for (const k of RESIZE_KEYS) if (td[k] !== undefined) orig[k] = td[k];
  const d = { idx: selectedIdx, isResize: true, ex: edge.ex, ey: edge.ey, startX: sx, startY: sy, orig, b0: getTextDrawBounds(td), a0: anchorRect(td) };
  if (isTextFont(td)) {
    const lay = layoutTextDraw(td);
    const n = Math.max(1, lay.lines.length);
    const align = getTdAlign(td);
    d.boxSides = Boolean(td.useBox) && align !== 3;        // left/right sides set the box (TextSize)
    d.letters = !isBoxOnly(td);                           // there are letters to keep in proportion
    d.text0 = textRectUnits(td);
    // units of height for each unit of LetterSize Y: the box adds a fixed margin, the text has 9 per line plus 1
    d.kH = lay.box ? 9 * n : 9 * n + 1;
    if (!td.useBox && align !== 3) d.line0 = usableLineWidth(td);
  }
  return d;
}

// Resizes from the state at the start of the drag: the dragged sides follow the mouse (and the magnet), the opposite ones stay
function applyResize(td, d, sx, sy, noMagnet) {
  Object.assign(td, d.orig);
  const o = d.orig, b0 = d.b0, u = unitPx();
  const R0 = b0.x + b0.w, B0 = b0.y + b0.h;
  let L = b0.x, R = R0, T = b0.y, B = B0;
  const dx = sx - d.startX, dy = sy - d.startY;
  if (d.ex < 0) L += dx; else if (d.ex > 0) R += dx;
  if (d.ey < 0) T += dy; else if (d.ey > 0) B += dy;

  // Magnet: the dragged side is pulled to the guides, the margin, the HUD area, the middle of the screen and the other items
  snapLines = [];
  const snapped = { x: false, y: false };
  if (viewPrefs.magnet && !noMagnet) {
    if (!d.others) d.others = (appRef.project?.textDraws || []).filter(t => t !== td).map(getTextDrawBounds);
    const l = tdLayout();
    for (const axis of ['x', 'y']) {
      const side = axis === 'x' ? d.ex : d.ey;
      if (!side) continue;
      const v = axis === 'x' ? (side < 0 ? L : R) : (side < 0 ? T : B);
      const targets = snapTargets({ axis, guides: viewPrefs.rulers ? l[axis] : [], margin: viewPrefs.safe ? l.margin : 0, hud: viewPrefs.safe, others: d.others });
      const s = bestSnap([v], targets, SNAP_PX * (axis === 'x' ? u.x : u.y));
      if (!s) continue;
      snapped[axis] = true;
      snapLines.push({ axis, v: s.v });
      if (axis === 'x') { if (side < 0) L = s.v; else R = s.v; } else if (side < 0) T = s.v; else B = s.v;
    }
  }
  // A side never crosses the opposite one
  // (a small limit: the letters stop at their own minimum, 0.05)
  const minW = d.boxSides ? 2 * BOX_PAD_X + 1 : 0.1;
  if (d.ex < 0) L = Math.min(L, R - minW); else if (d.ex > 0) R = Math.max(R, L + minW);
  if (d.ey < 0) T = Math.min(T, B - 0.1); else if (d.ey > 0) B = Math.max(B, T + 0.1);
  const W = R - L, H = B - T;
  const whole = (v, s) => (s ? exact(v) : Math.round(v));   // whole units, unless the magnet placed it

  if (td.type === 'progress') {
    const pbMin = pbMinSize(td.pbStyle);
    if (d.ex) td.pbWidth = Number(Math.max(pbMin.w, W).toFixed(1));
    if (d.ey) td.pbHeight = Number(Math.max(pbMin.h, H).toFixed(2));
    syncPbBorderLimit(td);
  } else if (!isTextFont(td)) {
    // Sprite (Font 4) and 3D model preview (Font 5): TextSize X and Y are the width and the height
    if (d.ex) td.textSizeX = Math.max(1, whole(W, snapped.x));
    if (d.ey) td.textSizeY = Math.max(1, whole(H, snapped.y));
  } else {
    const align = getTdAlign(td);
    const ox = Number(o.letterSizeX) || 0, oy = Number(o.letterSizeY) || 0;
    let lx = ox, ly = oy;
    if (d.ex && d.boxSides) {
      // Box: TextSize follows the alignment (left = absolute end of the box, centre = width)
      if (align === 2) td.textSizeY = Math.max(1, whole(W - 2 * BOX_PAD_X, snapped.x));
      else if (d.ex < 0) td.x = whole(L + BOX_PAD_X, snapped.x);
      else td.textSizeX = whole(R - BOX_PAD_X, snapped.x);
    } else if (d.ex && d.letters) {
      // Text: the width of the letters follows the width of the text
      const grow = d.ex > 0 ? R - R0 : b0.x - L;
      const w0 = Math.max(0.01, d.text0.w);
      lx = Math.max(LETTER_MIN, ox * (w0 + grow) / w0);
    }
    if (d.ey) ly = Math.max(LETTER_MIN, oy + (H - b0.h) / d.kH);
    if (d.letters && viewPrefs.keepRatio) {
      // Standard proportion: the side dragged decides; on a corner, the one that changed more
      const byX = d.ex && !d.boxSides && (!d.ey || Math.abs(lx / (ox || 1) - 1) >= Math.abs(ly / (oy || 1) - 1));
      // Y comes from the rounded X, so the pair is exactly 1:4
      if (byX) lx = Number(Math.max(LETTER_MIN, lx).toFixed(3));
      else if (d.ey) lx = Number(Math.max(LETTER_MIN, ly / LETTER_RATIO).toFixed(3));
      if (byX || d.ey) ly = lx * LETTER_RATIO;
    }
    if (lx !== ox) td.letterSizeX = Number(lx.toFixed(3));
    if (ly !== oy) td.letterSizeY = Number(ly.toFixed(3));
    // Without a box the line width grows with the letters, so the text keeps breaking in the same places
    if (d.line0 !== undefined && (td.letterSizeX !== o.letterSizeX || lineWidthOf(td) <= 0)) {
      setLineWidth(td, d.line0 * (ox > 0 ? td.letterSizeX / ox : 1));
    }
  }

  // The sides not dragged stay where they were
  const a1 = anchorRect(td), b1 = getTextDrawBounds(td), a0 = d.a0;
  const mx = d.ex < 0 ? (a0.x + a0.w) - (a1.x + a1.w) : d.ex > 0 ? a0.x - a1.x : 0;
  const my = d.ey < 0 ? B0 - (b1.y + b1.h) : d.ey > 0 ? b0.y - b1.y : 0;
  shiftTd(td, mx, my);
}

// Grips on the corners and on the middle of the sides (the middle ones only when there is room)
function drawResizeGrips(td) {
  const r = gripRect(td), u = unitPx();
  const roomX = r.w / u.x >= 4 * GRIP, roomY = r.h / u.y >= 4 * GRIP;
  ctx.save();
  for (const [ex, gx] of [[-1, r.x], [0, r.x + r.w / 2], [1, r.x + r.w]]) {
    for (const [ey, gy] of [[-1, r.y], [0, r.y + r.h / 2], [1, r.y + r.h]]) {
      if ((!ex && !ey) || (!ex && !roomX) || (!ey && !roomY)) continue;
      const hot = hoverHandle?.ex === ex && hoverHandle?.ey === ey;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.scale(u.x, u.y);   // 1 unit = 1 screen pixel from here on
      ctx.fillStyle = hot ? '#00CCFF' : '#FFFFFF';
      ctx.fillRect(-GRIP / 2, -GRIP / 2, GRIP, GRIP);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = hot ? '#0a0d14' : '#00A3CC';
      ctx.strokeRect(-GRIP / 2, -GRIP / 2, GRIP, GRIP);
      ctx.restore();
    }
  }
  ctx.restore();
}

let panning = null;   // { button, cx, cy, ox, oy, moved }
let hoverHandle = null;   // side or corner under the mouse: { ex, ey }

function setupCanvasEvents() {
  canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

  canvasEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    const { sx, sy } = canvasPoint(e);
    const tds = appRef.project?.textDraws || [];

    tdPushUndo();
    dragStartTdSnapshot = tdState();

    const hit = tdIndexAt(sx, sy);
    const onSelection = inSelectionArea(sx, sy);
    const onHandle = resizeEdgeAt(sx, sy);
    if (e.button === 2) {
      // The right button only pans the view, and not over a TextDraw or bar
      if (hit < 0 && !onSelection && !onHandle) panning = { button: 2, cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy, moved: false };
      return;
    }

    // 1. A side or corner of the selected TextDraw: resizes it (single selection only)
    const curTd = getSelectedTd();
    if (curTd && onHandle) {
      isDraggingTd = startResize(curTd, onHandle, sx, sy);
      return;
    }

    // A guide where there is no item: it is dragged (out of the screen = deleted)
    if (hit < 0 && !onSelection) {
      const g = guideAt(sx, sy);
      if (g) { guideDrag = { axis: g.axis, index: g.i, v: tdLayout()[g.axis][g.i], moved: false }; return; }
    }

    // 2. A TextDraw under the mouse: Shift/Ctrl adds or removes it from the selection, otherwise it is dragged.
    // An item of a group brings the whole group (Alt: only the item).
    if (hit >= 0) {
      const members = tds[hit].group && !e.altKey ? withGroups([tds[hit]]) : [tds[hit]];
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (members.length > 1) {
          const cur = new Set(selectedTds());
          const all = members.every(td => cur.has(td));
          for (const td of members) { if (all) cur.delete(td); else cur.add(td); }
          if (!cur.size) cur.add(tds[hit]);
          multiSel = cur.size > 1 ? cur : new Set();
          if (!cur.has(tds[selectedIdx])) selectedIdx = tds.indexOf([...cur].pop());
          if (!all) selectedIdx = hit;
        } else toggleSelect(hit);
      } else {
        if (!selectedTds().includes(tds[hit]) || (e.altKey && isMulti())) {
          multiSel = members.length > 1 ? new Set(members) : new Set();
          selectedIdx = hit;
        }
        startMove(selectedTds(), sx, sy);
      }
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }

    // 3. Inside the selection rectangle or on its border: drags the selection
    if (onSelection) {
      startMove(selectedTds(), sx, sy);
      return;
    }

    // 4. Empty area: pans the view (when zoomed); a click without dragging keeps only the primary selection
    panning = { button: 0, cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy, moved: false };
  });

  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvasDisplayRect();
    const fx = (e.clientX - r.left) / r.w, fy = (e.clientY - r.top) / r.h;
    const { sx, sy } = canvasPoint(e);
    view.z = Math.max(1, Math.min(ZOOM_MAX, view.z * Math.exp(-e.deltaY * 0.0015)));
    // Keeps the point under the mouse in place
    view.ox = sx - fx * TD_WIDTH / view.z;
    view.oy = sy - fy * TD_HEIGHT / view.z;
    clampView();
    redrawCanvas();
  }, { passive: false });

  canvasEl.addEventListener('dblclick', (e) => {
    const { sx, sy } = canvasPoint(e);
    if (tdIndexAt(sx, sy) >= 0) return;
    const g = guideAt(sx, sy);
    if (g) editGuideAt(g.axis, g.i);
  });

  window.addEventListener('mousemove', (e) => {
    if (!dialogEl || !dialogEl.classList.contains('open')) return;

    // mouse mark on the rulers
    const m = e.target === canvasEl ? canvasPoint(e) : null;
    if (m?.sx !== mouseUnits?.sx || m?.sy !== mouseUnits?.sy) { mouseUnits = m; if (!guideDrag && !isDraggingTd && !panning) drawRulers(); }

    if (guideDrag) {
      const p = canvasPoint(e), r = canvasDisplayRect();
      guideDrag.moved = true;
      // back on the ruler or out of the screen: the guide goes away when released
      guideDrag.out = e.clientX < r.left || e.clientX > r.left + r.w || e.clientY < r.top || e.clientY > r.top + r.h;
      const max = guideDrag.axis === 'x' ? TD_WIDTH : TD_HEIGHT;
      guideDrag.v = Math.max(0, Math.min(max, snapGuideValue(guideDrag.axis, guideDrag.axis === 'x' ? p.sx : p.sy, e)));
      if (guideDrag.out) snapLines = [];
      canvasEl.style.cursor = guideDrag.axis === 'x' ? 'col-resize' : 'row-resize';
      redrawCanvas();
      return;
    }

    if (panning) {
      const r = canvasDisplayRect();
      const dxPx = e.clientX - panning.cx, dyPx = e.clientY - panning.cy;
      if (Math.abs(dxPx) + Math.abs(dyPx) > 3) panning.moved = true;
      if (view.z > 1) {
        view.ox = panning.ox - dxPx * TD_WIDTH / (r.w * view.z);
        view.oy = panning.oy - dyPx * TD_HEIGHT / (r.h * view.z);
        clampView();
        canvasEl.style.cursor = 'grabbing';
        redrawCanvas();
      }
      return;
    }

    const { sx, sy } = canvasPoint(e);

    if (!isDraggingTd) {
      // Updates the mouse cursor style on hover
      const onHandle = e.target === canvasEl ? resizeEdgeAt(sx, sy) : null;
      if (onHandle?.ex !== hoverHandle?.ex || onHandle?.ey !== hoverHandle?.ey) { hoverHandle = onHandle; redrawCanvas(); }
      if (e.target !== canvasEl) return;
      if (onHandle) canvasEl.style.cursor = resizeCursor(onHandle);
      else if (tdIndexAt(sx, sy) >= 0 || inSelectionArea(sx, sy)) canvasEl.style.cursor = 'move';
      else {
        const g = guideAt(sx, sy);
        canvasEl.style.cursor = g ? (g.axis === 'x' ? 'col-resize' : 'row-resize') : view.z > 1 ? 'grab' : 'default';
      }
      return;
    }

    if (isDraggingTd.isResize) {
      const td = appRef.project?.textDraws?.[isDraggingTd.idx];
      if (!td) return;
      applyResize(td, isDraggingTd, sx, sy, e.altKey);
    } else {
      const items = isDraggingTd.items;
      let { dx, dy } = clampMove(items.map(it => it.b), sx - isDraggingTd.startX, sy - isDraggingTd.startY);
      // Magnet: the edges and the centre of what moves are pulled to guides, margins and the other items (Alt: off)
      const snap = moveSnap(isDraggingTd, dx, dy, e.altKey);
      ({ dx, dy } = clampMove(items.map(it => it.b), snap.dx, snap.dy));
      const exact = (v) => Math.round(v * 100) / 100;
      for (const it of items) {
        const newX = (snap.sx ? exact : Math.round)(it.x + dx);
        const newY = (snap.sy ? exact : Math.round)(it.y + dy);
        // The box and the end of the line follow the text (TextSize X is an absolute coordinate)
        if (sizeFollowsX(it.td)) it.td.textSizeX = exact(it.sizeX + (newX - it.x));
        it.td.x = newX;
        it.td.y = newY;
      }
    }

    updateSidebarFields();
    redrawCanvas();
  });

  window.addEventListener('mouseup', (e) => {
    if (guideDrag) {
      const g = guideDrag;
      guideDrag = null;
      snapLines = [];
      if (canvasEl) canvasEl.style.cursor = 'default';
      if (g.moved) {
        const l = tdLayout();
        if (g.out) { if (g.index >= 0) l[g.axis].splice(g.index, 1); }
        else if (g.v !== null) { if (g.index >= 0) l[g.axis][g.index] = g.v; else l[g.axis].push(g.v); }
        if (dragStartTdSnapshot && dragStartTdSnapshot !== tdState()) { tdPushUndoSnapshot(dragStartTdSnapshot); appRef.project.modified = true; }
        renderGuideList();
      }
      redrawCanvas();
      return;
    }
    if (panning) {
      const p = panning;
      panning = null;
      if (canvasEl) canvasEl.style.cursor = view.z > 1 ? 'grab' : 'default';
      // A plain left click on an empty area ends the multiple selection
      if (!p.moved && p.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && isMulti()) {
        multiSel.clear();
        updateSidebarFields();
        updateSidebarList();
        redrawCanvas();
      }
      return;
    }
    if (isDraggingTd) {
      isDraggingTd = null;
      snapLines = [];
      canvasEl.style.cursor = 'default';
      const current = tdState();
      if (dragStartTdSnapshot && dragStartTdSnapshot !== current) {
        tdPushUndoSnapshot(dragStartTdSnapshot);
        appRef.project.modified = true;
      }
      updateSidebarList();
      redrawCanvas();
    }
  });
}

function getTdAlign(td) {
  return td.align !== undefined ? td.align : (td.alignment !== undefined ? td.alignment : 1);
}

const BOX_PAD_X = 4 * TD_WIDTH / TD_SCREEN.w;   // 4 px margin of the CFont box

function isBoxOnly(td) {
  return td.isBox || td.text === '_' || !td.text || String(td.text).trim() === '';
}

// Occupied rectangle in 640x448 units
function getTextDrawBounds(td) {
  if (td.type === 'progress') return textDrawRect(td);
  if (td.font === 4 || td.font === 5) {
    const w = td.textSizeX > 0 ? td.textSizeX : 80;
    const h = td.textSizeY > 0 ? td.textSizeY : 80;
    return { x: td.x, y: td.y, w, h };
  }
  return textDrawRect(td);
}

function getSelectedTd() {
  const tds = appRef.project?.textDraws || [];
  return tds[selectedIdx] || null;
}

// ---------- TextDraw order (layers) ----------
// SA-MP draws in ID order: what is created first sits underneath. Player TextDraws
// (and the bars, which are player ones) come after all the global ones, so they are always on top of them.
// The list keeps this order: globals first, then player ones, each group in creation order.
let dragTdIdx = -1;
const isPlayerLayer = (td) => Boolean(td?.isPlayer) || td?.type === 'progress';

function normalizeTdOrder() {
  const tds = appRef?.project?.textDraws;
  if (!tds || tds.length < 2) return;
  const ordered = [...tds.filter(t => !isPlayerLayer(t)), ...tds.filter(t => isPlayerLayer(t))];
  if (ordered.every((t, i) => t === tds[i])) return;
  const sel = tds[selectedIdx];
  tds.splice(0, tds.length, ...ordered);
  selectedIdx = sel ? tds.indexOf(sel) : selectedIdx;
  appRef.project.modified = true;
}

// Moves the TextDraw from position "from" to before position "to" (within the same group)
function moveTdTo(from, to) {
  const tds = appRef?.project?.textDraws;
  if (!tds || from < 0 || from >= tds.length) return;
  const td = tds[from];
  const groupIdx = tds.map((t, i) => (isPlayerLayer(t) === isPlayerLayer(td) ? i : -1)).filter(i => i >= 0);
  const first = groupIdx[0], last = groupIdx[groupIdx.length - 1];
  let target = Math.max(first, Math.min(last + 1, to));
  if (target === from || target === from + 1) return;
  tdPushUndo();
  tds.splice(from, 1);
  if (target > from) target--;
  tds.splice(target, 0, td);
  selectedIdx = target;
  appRef.project.modified = true;
  updateSidebarList();
  updateSidebarFields();
  redrawCanvas();
}

function moveSelectedTd(where) {
  const tds = appRef?.project?.textDraws;
  const td = tds?.[selectedIdx];
  if (!td || isMulti()) return;
  const groupIdx = tds.map((t, i) => (isPlayerLayer(t) === isPlayerLayer(td) ? i : -1)).filter(i => i >= 0);
  const first = groupIdx[0], last = groupIdx[groupIdx.length - 1];
  if (where === 'back') moveTdTo(selectedIdx, first);
  else if (where === 'front') moveTdTo(selectedIdx, last + 1);
  else if (where < 0) moveTdTo(selectedIdx, Math.max(first, selectedIdx - 1));
  else moveTdTo(selectedIdx, Math.min(last + 1, selectedIdx + 2));
}

// ---------- Blink preview (BlinkPlayerProgressBar) ----------
// Same as the include: starts lit and toggles every interval; with a duration, stops at the end and the preview
// restarts after 1 s so it can be seen again.
let syncPbBlinkFields = null;

// ---------- Auto preencher (AutoFillPlayerProgressBar) ----------
// When on, it is saved in the bar and goes into the code; the preview animates with the same timing as the include:
// fills from the current value up to "Preencher até", holds, goes back and holds. The saved value does not change.
const autoFillStart = new Map(); // bar -> animation start in the preview
function autoFillPreviewValue(td) {
  if (!autoFillStart.has(td)) autoFillStart.set(td, performance.now());
  return pbAutoFillValue(td, performance.now() - autoFillStart.get(td));
}
function syncAutoFillControls(td) {
  const btn = dialogEl?.querySelector('#tdPbAutoFill');
  if (btn) {
    const on = Boolean(td?.pbAutoFill);
    btn.classList.toggle('on', on);
    btn.querySelector('span').textContent = on ? 'Auto preencher ligado' : 'Auto preencher';
    btn.querySelector('use')?.setAttribute('href', on ? '#i-pause' : '#i-play');
  }
  const inp = dialogEl?.querySelector('#tdPbAutoFillMax');
  if (inp && td && document.activeElement !== inp) {
    inp.max = String(Number(td.pbMax) || 0);
    inp.value = clampPbAutoFillMax(td.pbAutoFillMax ?? td.pbMax, td.pbMax);
  }
}

// ---------- Progress Bar Plus: gradient, label and the smooth change of the value ----------
const tdColorValue = (el) => ((parseInt((el?.value || '#ffffff').slice(1), 16) << 8) | 0xFF) >>> 0;
const colorHexOf = (v) => '#' + ((Number(v) >>> 8) & 0xFFFFFF).toString(16).padStart(6, '0');
// [element, property, kind]: check = on/off, color, int/float (number), text, select
const PB_PLUS_FIELDS = [
  ['#tdPbGrad', 'pbGradient', 'check'], ['#tdPbGradEmpty', 'pbGradEmpty', 'color'], ['#tdPbGradFull', 'pbGradFull', 'color'],
  ['#tdPbGradMid', 'pbGradMid', 'color'], ['#tdPbGradInv', 'pbGradInverted', 'check'],
  ['#tdPbLabel', 'pbLabel', 'check'], ['#tdPbLabelText', 'pbLabelText', 'text'], ['#tdPbLabelColor', 'pbLabelColor', 'color'],
  ['#tdPbLabelFollow', 'pbLabelFollow', 'check'], ['#tdPbLabelAlign', 'pbLabelAlign', 'select'], ['#tdPbLabelFont', 'pbLabelFont', 'select'],
  ['#tdPbLabelOrient', 'pbLabelOrient', 'select'], ['#tdPbLabelScaleX', 'pbLabelScaleX', 'float'], ['#tdPbLabelScaleY', 'pbLabelScaleY', 'float'],
  ['#tdPbLabelOffX', 'pbLabelOffX', 'float'], ['#tdPbLabelOffY', 'pbLabelOffY', 'float'],
  ['#tdPbLerp', 'pbLerp', 'check'], ['#tdPbLerpFrom', 'pbLerpFrom', 'float'], ['#tdPbLerpMs', 'pbLerpMs', 'int'],
];
function bindPbPlusFields() {
  for (const [id, prop, kind] of PB_PLUS_FIELDS) {
    const el = dialogEl.querySelector(id);
    if (!el) continue;
    el.onfocus = () => tdPushUndo();
    const apply = (ev) => {
      const td = getSelectedTd();
      if (!td || td.type !== 'progress') return;
      if (kind === 'check') { tdPushUndo(); td[prop] = el.checked; }
      else if (kind === 'color') td[prop] = tdColorValue(el);
      else if (kind === 'text') td[prop] = clampPbLabelText(el.value);
      else if (kind === 'select') td[prop] = Number(el.value) | 0;
      else {
        const v = Number(String(el.value).replace(',', '.'));
        if (!Number.isFinite(v)) return;
        td[prop] = kind === 'int' ? clampPbLerpMs(v) : Math.max(prop.startsWith('pbLabelScale') ? 0 : -10000, v);
        if (ev?.type === 'change') el.value = td[prop];
      }
      appRef.project.modified = true;
      syncPbPlusFields(td);
      if (kind === 'check' || prop.startsWith('pbLerp')) restartBlinkPreview(); else redrawCanvas();
    };
    el.oninput = (ev) => { if (kind !== 'check') apply(ev); };
    el.onchange = apply;
  }
  // The middle colour and the automatic label size are switches over fields of the bar
  const midOn = dialogEl.querySelector('#tdPbGradMidOn');
  if (midOn) midOn.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    td.pbGradMid = midOn.checked ? tdColorValue(dialogEl.querySelector('#tdPbGradMid')) : 0;
    appRef.project.modified = true;
    syncPbPlusFields(td);
    redrawCanvas();
  };
  const auto = dialogEl.querySelector('#tdPbLabelAuto');
  if (auto) auto.onchange = () => {
    const td = getSelectedTd();
    if (!td || td.type !== 'progress') return;
    tdPushUndo();
    if (auto.checked) { td.pbLabelScaleX = 0; td.pbLabelScaleY = 0; } else { td.pbLabelScaleX = 0.2; td.pbLabelScaleY = 0.8; }
    appRef.project.modified = true;
    syncPbPlusFields(td);
    redrawCanvas();
  };
}
function syncPbPlusFields(td) {
  if (!dialogEl || !td || td.type !== 'progress') return;
  for (const [id, prop, kind] of PB_PLUS_FIELDS) {
    const el = dialogEl.querySelector(id);
    if (!el || document.activeElement === el) continue;
    if (kind === 'check') el.checked = Boolean(td[prop]);
    else if (kind === 'color') { if (td[prop]) el.value = colorHexOf(td[prop]); }
    else if (kind === 'text' && el.tagName === 'SELECT') {
      // A template typed in older versions stays in the list as one more choice
      const v = String(td[prop] || '{PERCENT}%');
      if (![...el.options].some(o => o.value === v)) el.add(new Option(v, v));
      el.value = v;
    }
    else el.value = td[prop] ?? '';
  }
  const show = (id, on) => { const el = dialogEl.querySelector(id); if (el) el.style.display = on ? 'flex' : 'none'; };
  show('#tdPbGradFields', td.pbGradient);
  show('#tdPbGradMidRow', Boolean(td.pbGradMid));
  const midOn = dialogEl.querySelector('#tdPbGradMidOn');
  if (midOn) midOn.checked = Boolean(td.pbGradMid);
  show('#tdPbLabelFields', td.pbLabel);
  show('#tdPbLabelColorRow', !td.pbLabelFollow);
  const autoScale = !(+td.pbLabelScaleX > 0 && +td.pbLabelScaleY > 0);
  const auto = dialogEl.querySelector('#tdPbLabelAuto');
  if (auto) auto.checked = autoScale;
  show('#tdPbLabelScaleRow', !autoScale);
  show('#tdPbLabelOrientRow', (td.pbStyle | 0) === 0);
  show('#tdPbLerpFields', td.pbLerp);
  const lerp = dialogEl.querySelector('#tdPbLerp');
  if (lerp) lerp.disabled = Boolean(td.pbAutoFill);
}

// ---------- TextDrawFX: fields of the effect ----------
// Built from the parameter table of the effect (tdfx.js); every change goes straight into td.fx and restarts the preview
function fxTypeOptions(td) {
  const sel = dialogEl?.querySelector('#tdFx');
  if (!sel) return;
  sel.innerHTML = '';
  const none = document.createElement('option');
  none.value = ''; none.textContent = t('Nenhum');
  sel.appendChild(none);
  for (const e of TDFX_EFFECTS) {
    const o = document.createElement('option');
    o.value = e.id;
    // (the effects that move the TextDraw exist only in open.mp: marked like "NPC controlável (open.mp)")
    o.textContent = e.motion ? `${t(e.label)} (open.mp)` : t(e.label);
    o.disabled = !tdfxAllowed(e, td);
    sel.appendChild(o);
  }
  sel.value = td?.fx?.type || '';
}
// A colour parameter whose default is a real colour (not 0) is always on
const defaultIsColour = (p, td) => Boolean(typeof p.def === 'function' ? p.def(td) : p.def);
const FX_CHOICES = {
  ease: ['Linear', 'Acelerando', 'Freando', 'Acelera e freia', 'Quicando'],
  dir: ['Da esquerda para a direita', 'Da direita para a esquerda', 'Vai e volta'],
  fw: ['Esfera', 'Leque', 'Foguete', 'Anel', 'Chafariz'],
};
function syncFxFields(td) {
  const box = dialogEl?.querySelector('#tdFxFields');
  if (!box || !td || td.type === 'progress') return;
  fxTypeOptions(td);
  const e = td.fx ? TDFX_BY_ID[td.fx.type] : null;
  const note = dialogEl.querySelector('#tdFxNote');
  const replay = dialogEl.querySelector('#tdFxReplay');
  box.innerHTML = '';
  box.style.display = e ? 'grid' : 'none';
  if (replay) replay.style.display = e ? '' : 'none';
  if (note) {
    const off = e && !tdfxAllowed(e, td);
    const msg = !e ? '' : off ? (!td.isPlayer && !e.gfn ? 'Este efeito só existe para PlayerTextDraw.' : 'Este efeito não funciona com esta fonte.')
      : e.id === 'fill' ? 'A include liga a caixa. Alinhado à esquerda ou à direita, o valor é o X onde a caixa termina; centralizado, é a largura da caixa.'
      : e.id === 'letterbox' ? 'As faixas são caixas pretas da largura da tela; o efeito só as move. A altura delas vem do tamanho da letra Y.' : '';
    // (an effect that moves the TextDraw: the code exported for SA-MP leaves it out, see the Export window)
    const motion = e && !off && e.motion ? t('Este efeito move o TextDraw e só existe no open.mp: na exportação para SA-MP, ele fica fora do código.') : '';
    note.textContent = [msg ? t(msg) + (e.id === 'letterbox' && !off ? ' ' + t('Escolhido num texto, o texto continua e aparece aos poucos junto com as faixas, como no demo.') : e.id === 'fill' && !off ? ' ' + t('Escolhido num texto, o editor cria uma barra própria embaixo dele e o texto conta de 0 a 100%, como no demo.') : '') : '', motion].filter(Boolean).join(' ');
    note.style.display = msg || motion ? 'block' : 'none';
  }
  if (!e) return;
  const changed = (restart = true) => { appRef.project.modified = true; if (restart) restartBlinkPreview(); else redrawCanvas(); };
  for (const p of tdfxParams(e)) {
    if (e.id === 'blink' && p.k === 'perChar' && (td.font ?? 1) > 3) continue;
    const wrap = document.createElement('label');
    const wide = p.type === 'text' || p.type === 'td' || p.type === 'color';
    wrap.style.cssText = `display: flex; flex-direction: column; gap: 2px; font-size: 12px;${wide ? ' grid-column: 1 / -1;' : ''}`;
    let input;
    if (p.type === 'bool') {
      wrap.className = 'check';
      wrap.style.cssText = 'grid-column: 1 / -1; font-size: 12px;';
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(td.fx[p.k]);
      input.onchange = () => { tdPushUndo(); td.fx[p.k] = input.checked; syncLinkedFx(td, p.k); changed(); };
      wrap.append(input, ' ' + t(p.label));
      box.appendChild(wrap);
      continue;
    }
    wrap.append(t(p.label));
    if (p.type === 'color') {
      // A colour that may be 0 (blink that vanishes, box colours) has a switch; the others are always a colour
      const optional = !defaultIsColour(p, td);
      const row = document.createElement('span');
      row.style.cssText = 'display: flex; gap: 6px; align-items: center;';
      input = document.createElement('input');
      input.type = 'color';
      input.value = td.fx[p.k] ? colorHexOf(td.fx[p.k]) : '#ffffff';
      input.disabled = optional && !td.fx[p.k];
      input.onfocus = () => tdPushUndo();
      input.oninput = () => { td.fx[p.k] = tdColorValue(input); changed(false); };
      input.onchange = () => changed();
      if (optional) {
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = Boolean(td.fx[p.k]);
        chk.onchange = () => { tdPushUndo(); td.fx[p.k] = chk.checked ? tdColorValue(input) : 0; input.disabled = !chk.checked; changed(); };
        row.append(chk, input);
      } else row.append(input);
      wrap.appendChild(row);
      box.appendChild(wrap);
      continue;
    }
    if (FX_CHOICES[p.type] || p.type === 'td') {
      input = document.createElement('select');
      if (FX_CHOICES[p.type]) {
        FX_CHOICES[p.type].forEach((label, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = t(label); input.appendChild(o); });
      } else {
        const o = document.createElement('option'); o.value = ''; o.textContent = t('Nenhum'); input.appendChild(o);
        for (const other of appRef.project.textDraws || []) {
          if (other === td || other.type === 'progress' || Boolean(other.isPlayer) !== Boolean(td.isPlayer)) continue;
          const oo = document.createElement('option');
          oo.value = other.uid; oo.textContent = String(other.name || other.text || other.uid).slice(0, 40);
          input.appendChild(oo);
        }
      }
      input.value = String(td.fx[p.k] ?? '');
      input.onchange = () => { tdPushUndo(); td.fx[p.k] = p.type === 'td' ? input.value : Number(input.value) | 0; syncLinkedFx(td, p.k); changed(); };
    } else if (p.type === 'text' || p.type === 'tag') {
      input = document.createElement('input');
      input.type = 'text';
      input.spellcheck = false;
      input.value = td.fx[p.k] ?? '';
      if (p.type === 'text') input.placeholder = textDrawNative(td).text;
      input.onfocus = () => tdPushUndo();
      input.oninput = () => { td.fx[p.k] = input.value.slice(0, 255); changed(); };
    } else {
      input = document.createElement('input');
      input.type = 'number';
      input.step = p.type === 'int' ? '1' : '0.01';
      if (p.min !== undefined) input.min = String(p.min);
      if (p.max !== undefined) input.max = String(p.max);
      input.value = td.fx[p.k];
      input.onfocus = () => tdPushUndo();
      // Typing: only already valid values are used; the limit is applied when leaving the field
      const apply = (fix) => {
        const fx = makeFx({ ...td.fx, [p.k]: String(input.value).replace(',', '.') }, td);
        const typed = Number(String(input.value).replace(',', '.'));
        if (!fix && (input.value === '' || !Number.isFinite(typed) || fx[p.k] !== typed)) return;
        td.fx[p.k] = fx[p.k];
        syncLinkedFx(td, p.k);
        if (e.id === 'letterbox' && p.k === 'barHeight') {
          // The height of the bars comes from their letter size
          td.letterSizeY = letterboxTopSize(fx.barHeight);
          const bottom = (appRef.project.textDraws || []).find(o => o.uid === td.fx.bottomBarTD);
          if (bottom) bottom.letterSizeY = letterboxBottomSize(fx.barHeight);
        }
        if (fix) input.value = fx[p.k];
        changed();
      };
      input.oninput = () => apply(false);
      input.onchange = () => apply(true);
    }
    wrap.appendChild(input);
    box.appendChild(wrap);
  }
}

// Value with at least one decimal place (1.0, 2.5, 0.75)
function decimalText(v) {
  const t = String(Math.round(Number(v) * 100) / 100);
  return t.includes('.') ? t : t + '.0';
}

// Fields that depend on the style: segments only on the ring, direction does not apply to the circle, and a notice
// with the PlayerTextDraws the bar uses in the game
function syncPbStyleRows(td) {
  if (!dialogEl || !td) return;
  const style = td.pbStyle | 0;
  const show = (id, on, disp = 'flex') => { const el = dialogEl.querySelector(id); if (el) el.style.display = on ? disp : 'none'; };
  show('#tdPbSegmentsRow', style === 1);
  show('#tdPbSegScaleRow', style === 1);
  show('#tdPbDirRow', style !== 2);
  const note = dialogEl.querySelector('#tdPbStyleNote');
  if (note) {
    const seg = clampPbSegments(td.pbSegments);
    note.style.display = style ? 'block' : 'none';
    note.textContent = style === 1
      ? `O anel usa ${seg * 2} PlayerTextDraws (2 por segmento) de 256 por jogador. Para ficar redondo, a altura deve ser 1,25 vez a largura.`
      : 'O círculo usa 3 PlayerTextDraws e cresce do centro. Para ficar redondo, a altura deve ser 1,25 vez a largura.';
  }
}

// Shows the color picker only when the custom color is on
function syncPbColorRows(td) {
  if (!dialogEl || !td) return;
  const show = (id, on) => { const el = dialogEl.querySelector(id); if (el) el.style.display = on ? 'flex' : 'none'; };
  show('#tdPbBorderColorRow', Boolean(td.pbBorderColor));
  show('#tdPbBlinkBorderColorRow', Boolean(td.pbBlinkBorderColor));
}

// Border field limit according to the bar size; a border that no longer fits is reduced
function syncPbBorderLimit(td) {
  if (!dialogEl || !td || td.type !== 'progress') return;
  const max = maxPbBorder(td.pbWidth, td.pbHeight);
  const fitted = fitPbBorder(td.pbBorder, td.pbWidth, td.pbHeight);
  if (fitted !== td.pbBorder) td.pbBorder = fitted;
  const el = dialogEl.querySelector('#tdPbBorder');
  if (el) { el.max = String(max); if (document.activeElement !== el) el.value = fitted > 0 ? decimalText(fitted) : '0'; }
  const lbl = dialogEl.querySelector('#tdPbBorderLabel');
  if (lbl) lbl.textContent = t('Borda (0 ou {0} a {1})', decimalText(PB_LIMITS.borderMin).replace('.', ','), decimalText(max).replace('.', ','));
}
let blinkStart = 0, blinkTimer = null;
function blinkPhaseOf(td) {
  if (!td?.pbBlink || !(paint || dialogEl?.open)) return false;
  const interval = clampPbBlinkInterval(td.pbBlinkInterval);
  const duration = clampPbBlinkDuration(td.pbBlinkDuration);
  let t = performance.now() - blinkStart;
  if (duration > 0) {
    if (!paint) t %= duration + 1000;
    if (t >= duration) return false;
  }
  return Math.floor(t / interval) % 2 === 0;
}
// ---------- TextDrawFX effects: the same as the include (tdfx.js), to see them in the editor ----------
// A finite effect stops at its end like in the game and the preview starts it again 1.5 s later.
function fxElapsed(td) {
  const len = tdfxLength(td.fx, td);
  let t = performance.now() - blinkStart;
  if (paint && len > 0 && !td.fx.loop) return Math.min(t, len);
  if (len > 0 && !td.fx.loop) t %= len + 1500; // a repeating effect starts again at once, like the include
  return t;
}
// Frames of this moment: uid -> { view, extras } of every TextDraw with an effect, and the positions an effect gives
// to another TextDraw (the bottom bar of the letterbox)
let fxFrames = new Map(), fxMoved = new Map();
function computeFxFrames() {
  fxFrames = new Map(); fxMoved = new Map();
  if (!paint && !dialogEl?.open) return;
  const tds = appRef.project?.textDraws || [];
  for (const td of tds) {
    if (!tdfxActive(td)) continue;
    const fr = tdfxFrame(td, textDrawNative(td).text, fxElapsed(td), (uid) => tds.find(o => o.uid === uid && o.type !== 'progress') || null);
    fxFrames.set(td, fr);
    for (const [uid, m] of Object.entries(fr.moved || {})) fxMoved.set(uid, m);
  }
}
// Bars: the value of this moment (auto fill or the smooth change when it appears)
function barPreviewValue(td) {
  if (td.pbAutoFill) return paint ? pbAutoFillValue(td, performance.now() - blinkStart) : autoFillPreviewValue(td);
  if (td.pbLerp) {
    const ms = clampPbLerpMs(td.pbLerpMs);
    return pbLerpValue(td, paint ? Math.min(ms, performance.now() - blinkStart) : (performance.now() - blinkStart) % (ms + 1500));
  }
  return Math.max(pbMinOf(td), Math.min(Number(td.pbMax) || 0, Number(td.pbValue) || 0));
}
// What a TextDraw or bar draws changes with the time
export const isAnimated = (td) => (td.type === 'progress' ? Boolean(td.pbAutoFill || td.pbBlink || td.pbLerp) : tdfxActive(td));

function restartBlinkPreview() {
  blinkStart = performance.now();
  if (!blinkTimer) {
    blinkTimer = setInterval(() => {
      if (!dialogEl?.open) { clearInterval(blinkTimer); blinkTimer = null; return; }
      if ((appRef.project?.textDraws || []).some(isAnimated)) redrawCanvas();
    }, 40);
  }
  redrawCanvas();
}

export function openTextDrawEditor() {
  if (!dialogEl) return;
  loadGameBg();
  loadGtaFonts(() => { if (dialogEl.classList.contains('open')) redrawCanvas(); });
  if (!dialogEl.open) dialogEl.showModal();
  dialogEl.classList.add('open');
  layoutCanvas();

  // The undo history survives closing the window; it only starts over for another project
  if (tdUndoProject !== appRef.project) {
    tdUndoProject = appRef.project;
    tdUndoStack = [];
    tdRedoStack = [];
    multiSel.clear();
    view.z = 1; view.ox = 0; view.oy = 0;
  } else if (tdLeftAt !== appRef.project.undoStack.at(-1)) {
    // the project got other steps while the window was closed: the old ones would put the TextDraws back as they were before them
    tdUndoStack = [];
    tdRedoStack = [];
  }
  clampView();
  updateTdUndoButtons();

  if (!appRef.project.textDraws) appRef.project.textDraws = [];

  if (appRef.project.textDraws.length === 0) {
    selectedIdx = -1;
  } else if (selectedIdx < 0 || selectedIdx >= appRef.project.textDraws.length) {
    selectedIdx = 0;
  }

  updateSidebarList();
  updateSidebarFields();
  renderGuideList();
  restartBlinkPreview();
  tdRebase();                  // (a change made outside the window, like undoing on the map, is not a step here)
}

export function closeTextDrawEditor() {
  if (!dialogEl) return;
  if (dialogEl.open) dialogEl.close();
  dialogEl.classList.remove('open');
}

function redrawCanvas() {
  if (!ctx || !canvasEl) return;
  rawSetTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  useLogicalUnits();

  // Game background / GTA SA (stretched to 16:9, as the game itself does with the HUD)
  if (showGameBg && gameBgImg && gameBgImg.complete && gameBgImg.naturalWidth > 0) {
    ctx.drawImage(gameBgImg, 0, 0, TD_WIDTH, TD_HEIGHT);
  } else {
    ctx.fillStyle = themeVar('--td-bg', '#0a0d14');
    ctx.fillRect(0, 0, TD_WIDTH, TD_HEIGHT);
  }

  if (showGrid) drawGrid();

  const tds = appRef.project?.textDraws || [];
  computeFxFrames();
  const sel = new Set(selectedTds());
  for (let i = 0; i < tds.length; i++) {
    renderTextDraw(tds[i], sel.has(tds[i]));
  }
  // Margins, HUD area, guides and magnet lines, then the selection marks on top of everything
  // (the resize grips only with a single selection)
  drawLayoutOverlay();
  for (const td of sel) drawSelectionRect(td);
  if (sel.size === 1 && ![...sel][0].locked) drawResizeGrips([...sel][0]);
  drawRulers();
}

function drawSelectionRect(td) {
  const r = selectionRect(td), u = unitPx();
  ctx.save();
  ctx.lineWidth = 1.5 * u.x;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  // locked: grey; in a group: violet
  ctx.strokeStyle = td.locked ? '#9AA3B2' : td.group ? '#B78CFF' : '#00CCFF';
  ctx.setLineDash([5 * u.x, 4 * u.x]);
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

// Grid every 40 units (stronger every 80) and, from close up, a line on every unit; drawn in canvas pixels, so it
// stays sharp at any zoom and on any screen shape
function drawGrid() {
  const W = canvasEl.width, H = canvasEl.height, s = disp.dpr;
  const ppu = W * view.z / TD_WIDTH;
  rawSetTransform(1, 0, 0, 1, 0, 0);
  ctx.save();
  ctx.lineWidth = 1 * s;
  const x0 = Math.max(0, Math.floor(view.ox)), x1 = Math.min(TD_WIDTH, Math.ceil(view.ox + TD_WIDTH / view.z));
  const y0 = Math.max(0, Math.floor(view.oy)), y1 = Math.min(TD_HEIGHT, Math.ceil(view.oy + TD_HEIGHT / view.z));
  const lines = (step, color, skip) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      if (skip && x % skip === 0) continue;
      const p = Math.round(devX(x)) + 0.5; ctx.moveTo(p, 0); ctx.lineTo(p, H);
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      if (skip && y % skip === 0) continue;
      const p = Math.round(devY(y)) + 0.5; ctx.moveTo(0, p); ctx.lineTo(W, p);
    }
    ctx.stroke();
  };
  if (ppu >= 12) lines(1, 'rgba(0, 229, 255, 0.08)', 40);
  lines(40, 'rgba(0, 229, 255, 0.18)', 80);
  lines(80, 'rgba(0, 229, 255, 0.35)');
  ctx.restore();
  useLogicalUnits();
}

// The TextDraws of the project as the player sees them, on the canvas of the test in the editor (TD_SCREEN, transparent). since: when they
// appeared (performance.now()): the effects run from there and end as in the game, without starting again as in this window
const ONE = [1, 1];
let paint = null;
let pictureCame = null;                 // called when a picture that was still loading arrives
export function paintTextDraws(target, since, onPicture, scale = ONE) {
  const kept = [ctx, fxFrames, fxMoved, blinkStart];
  ctx = target; blinkStart = since; paint = { onPicture, scale }; pictureCame = onPicture;
  try {
    useScreenUnits();
    ctx.clearRect(0, 0, TD_SCREEN.w, TD_SCREEN.h);
    useLogicalUnits();
    computeFxFrames();
    for (const td of appRef.project?.textDraws || []) renderTextDraw(td, false);
  } finally {
    [ctx, fxFrames, fxMoved, blinkStart] = kept;
    paint = null;
  }
}
export const stopPainting = () => { pictureCame = null; };

function renderTextDraw(real, isSelected) {
  const bounds = getTextDrawBounds(real);
  // A TextDraw with an effect is drawn as it is at this moment of the effect (null: hidden), plus what the effect
  // adds (sparks, letters); a TextDraw moved by the effect of another one (letterbox) goes to that position
  const fr = fxFrames.get(real);
  const moved = fxMoved.get(real.uid);
  let td = fr ? fr.view : real;
  if (moved) td = moved.hidden ? null : { ...(td || real), x: moved.x, y: moved.y, useBox: 1, ...(moved.letterSizeY ? { letterSizeY: moved.letterSizeY } : {}) };
  const vb = td && td !== real ? getTextDrawBounds(td) : bounds;

  if (real.type === 'progress') {
    // Value of this moment, gradient colour (the blink colour wins in the lit phase) and the label
    const value = barPreviewValue(real);
    const colour = pbCurrentColour(real, value);
    const blinkOn = blinkPhaseOf(real);
    ctx.save();
    useScreenUnits();
    drawProgressBar(ctx, { ...real, pbValue: value, pbMax: real.pbMax, pbMin: pbMinOf(real), color: colour, pbBorderColor: real.pbBorderColor || ((Number(real.color) >>> 0) & 0xFF) }, blinkOn);
    const label = pbLabelTextDraw(real, value, blinkOn && real.pbBlinkColor ? real.pbBlinkColor : colour);
    if (label) drawTextDraw(ctx, label);
    ctx.restore();
    useLogicalUnits();
  } else if (!td) {
    // hidden at this moment of the effect: only the selection is drawn
  } else if (td.font === 5) {
    if (td.useBox) {
      ctx.fillStyle = toHexRgba(td.boxColor ?? 0x00000080).css;
      ctx.fillRect(vb.x, vb.y, vb.w, vb.h);
    }
    renderModelPreview(td, vb, isSelected);
  } else if (td.font === 4) {
    renderSpriteTextDraw(td, vb);
  } else {
    // Text and box with GTA SA's calculations and fonts, in reference screen pixels
    ctx.save();
    useScreenUnits();
    drawTextDraw(ctx, td);
    ctx.restore();
    useLogicalUnits();
  }
  if (fr?.extras?.length) {
    ctx.save();
    useScreenUnits();
    for (const ex of fr.extras) drawTextDraw(ctx, ex);
    ctx.restore();
    useLogicalUnits();
  }
}

const GTA_SA_SYMBOLS = {
  '<': '◀',
  '>': '▶',
  'u': '▲',
  'd': '▼',
};

function stripColorTags(str) {
  let s = String(str || '').replace(/\{[A-Fa-f0-9]{6}\}/g, '');
  s = s.replace(/~([<>ud])~/g, (_, sym) => GTA_SA_SYMBOLS[sym] || sym);
  s = s.replace(/~[a-zA-Z]~/g, '');
  return s;
}

// A tinted sprite is drawn once per sprite and color and kept (each redraw made a new canvas for every tinted sprite)
const tintCache = new Map();
function tintedSprite(img, key, col) {
  const k = `${key}|${col.r},${col.g},${col.b}`;
  const hit = tintCache.get(k);
  if (hit && hit.img === img) return hit.canvas;
  const off = document.createElement('canvas');
  off.width = img.naturalWidth;
  off.height = img.naturalHeight;
  const offCtx = off.getContext('2d');
  offCtx.drawImage(img, 0, 0);
  offCtx.globalCompositeOperation = 'source-in';
  offCtx.fillStyle = `rgb(${col.r}, ${col.g}, ${col.b})`;
  offCtx.fillRect(0, 0, off.width, off.height);
  tintCache.delete(k);
  tintCache.set(k, { img, canvas: off });
  if (tintCache.size > 64) tintCache.delete(tintCache.keys().next().value);
  return off;
}

function renderSpriteTextDraw(td, bounds) {
  const sprite = (td.text || 'hud:radardisc').trim();
  const col = toHexRgba(td.color ?? 0xFFFFFFFF);
  const [lib, name] = sprite.includes(':') ? sprite.split(':') : ['hud', sprite];

  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  const img = getSpriteImage(lib, name);

  if (img && img.complete && img.naturalWidth > 0) {
    if (col.a > 0) {
      ctx.globalAlpha = col.a;
      const isPureWhite = col.r === 255 && col.g === 255 && col.b === 255;
      if (!isPureWhite) {
        try {
          ctx.drawImage(tintedSprite(img, `${lib}:${name}`, col), bounds.x, bounds.y, bounds.w, bounds.h);
        } catch (_) {
          ctx.drawImage(img, bounds.x, bounds.y, bounds.w, bounds.h);
        }
      } else {
        ctx.drawImage(img, bounds.x, bounds.y, bounds.w, bounds.h);
      }
    }
  } else if (!paint) {
    // Fallback vector / placeholder while the image loads
    const spLower = sprite.toLowerCase();
    ctx.fillStyle = col.css;
    ctx.strokeStyle = col.css;
    if (spLower === 'ld_beat:chit') {
      const r = Math.min(bounds.w, bounds.h) * 0.28;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bounds.x, bounds.y, bounds.w, bounds.h, r);
      else ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.font = 'bold 10px "Segoe UI", monospace';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const shortName = (name || sprite).slice(0, 14);
      ctx.fillText(shortName, bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
    }
  }
  ctx.restore();
}

function renderModelPreview(td, bounds, isSelected = false) {
  // If not selected and no active box, draws only a discreet outline
  if (!isSelected && !td.useBox && !paint) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  }

  const modelId = td.previewModel ?? 411;
  // Background: SA-MP clears the preview image with the TextDraw's background color (BackgroundColor)
  const bg = toHexRgba(td.backgroundColor ?? 0x00000000);
  if (bg.a > 0) { ctx.fillStyle = bg.css; ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h); }
  // Real 3D model, drawn as in the game (256 x 256 stretched to the box)
  const img = modelPreviewImage(appRef, td, () => { if (dialogEl?.open) redrawCanvas(); pictureCame?.(); });

  if (img) {
    ctx.drawImage(img, bounds.x, bounds.y, bounds.w, bounds.h);
  } else if (paint) {
    return;
  } else if (img === null) {
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.fillStyle = 'rgba(101,181,255,0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t('Carregando modelo'), bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
  } else {
    // If it is still loading or has no thumbnail, shows an indicator text
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.fillStyle = '#65B5FF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t('MODELO 3D: #{0}', modelId), bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
  }

  // Model tag in the top corner only when selected
  if (isSelected) {
    ctx.font = '9px monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`#${modelId}`, bounds.x + 4, bounds.y + 4);
  }
}

// Number of a group in the list: groups counted in the order their first item appears
function groupNumber(id) {
  const seen = [];
  for (const td of appRef.project?.textDraws || []) if (td.group && !seen.includes(td.group)) seen.push(td.group);
  return seen.indexOf(id) + 1;
}

function updateSidebarList() {
  const listEl = dialogEl.querySelector('#tdList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const tds = appRef.project?.textDraws || [];
  if (!tds.length) {
    listEl.innerHTML = '<div style="color:var(--paper-dim); font-size:12px; padding:12px; text-align:center;">Nenhum TextDraw criado.</div>';
    return;
  }

  normalizeTdOrder();
  const sel = new Set(selectedTds());
  const multi = sel.size > 1;
  let lastGroup = null;
  tds.forEach((td, idx) => {
    const group = isPlayerLayer(td);
    if (group !== lastGroup) {
      const head = document.createElement('div');
      head.className = 'td-list-group';
      head.textContent = group ? 'De jogador e barras (sempre por cima das globais)' : 'Globais';
      listEl.appendChild(head);
      lastGroup = group;
    }
    const item = document.createElement('div');
    item.className = 'td-list-item' + (sel.has(td) ? ' selected' : '');
    item.draggable = !multi;
    item.ondragstart = (e) => { if (multi) { e.preventDefault(); return; } dragTdIdx = idx; e.dataTransfer.effectAllowed = 'move'; };
    item.ondragend = () => { dragTdIdx = -1; listEl.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after')); };
    item.ondragover = (e) => {
      if (dragTdIdx < 0 || isPlayerLayer(tds[dragTdIdx]) !== group) return;
      e.preventDefault();
      const after = e.offsetY > item.offsetHeight / 2;
      item.classList.toggle('drop-after', after);
      item.classList.toggle('drop-before', !after);
    };
    item.ondragleave = () => item.classList.remove('drop-before', 'drop-after');
    item.ondrop = (e) => {
      e.preventDefault();
      if (dragTdIdx < 0 || isPlayerLayer(tds[dragTdIdx]) !== group) return;
      const after = e.offsetY > item.offsetHeight / 2;
      moveTdTo(dragTdIdx, idx + (after ? 1 : 0));
      dragTdIdx = -1;
    };
    const col = toHexRgba(td.color ?? 0xFFFFFFFF);
    if (td.group) item.classList.add('in-group');
    if (td.locked) item.classList.add('locked');
    const pbName = td.name || 'sem nome';
    const label = td.type === 'progress' ? ([`Barra: ${pbName}`, `Anel: ${pbName}`, `Círculo: ${pbName}`][td.pbStyle | 0] || `Barra: ${pbName}`) : stripColorTags(td.text || (td.font === 5 ? `Model #${td.previewModel}` : 'Box'));

    item.innerHTML = `
      <div class="td-badge" style="background:${col.hex};"></div>
      <div class="td-info">
        <span class="td-title">${td.isPlayer && td.type !== 'progress' ? '[Player] ' : ''}${esc(label)}</span>
        <span class="td-sub">Camada ${idx + 1} · Pos: ${td.x}, ${td.y}${td.type === 'progress' ? '' : ` | Font: ${td.font}`}${td.group ? ` · ${esc(t('Grupo {0}', groupNumber(td.group)))}` : ''}</span>
      </div>
      <button type="button" class="td-lock-btn${td.locked ? ' on' : ''}" title="${esc(td.locked ? t('Destravar: volta a ser escolhido e movido na tela') : t('Travar: não é escolhido nem movido na tela'))}"><svg><use href="#${td.locked ? 'i-lock' : 'i-unlock'}"/></svg></button>
    `;
    item.querySelector('.td-lock-btn').onclick = (e) => { e.stopPropagation(); toggleLockSelected(td.group ? withGroups([td]) : [td]); };

    item.onclick = (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleSelect(idx);
      else { multiSel.clear(); selectedIdx = idx; }
      // the list picks one item; a click on the screen picks the whole group
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
    };

    listEl.appendChild(item);
  });
}

// With more than one TextDraw selected only moving and deleting are allowed: the rest of the panel is locked
function applyMultiLock() {
  const multi = isMulti();
  const panel = dialogEl.querySelector('#tdDetailsPanel');
  if (panel) {
    for (const child of panel.children) {
      if (child.id === 'tdActionsRow' || child.id === 'tdMultiNote') continue;
      child.inert = multi;
      child.classList.toggle('td-locked', multi);
    }
  }
  const note = dialogEl.querySelector('#tdMultiNote');
  if (note) note.hidden = !multi;
  // Creating, duplicating, copying and reordering are off too; the tooltip tells why and the original one comes back afterwards
  const why = t('Indisponível com vários elementos selecionados: só é possível mover ou excluir todos juntos.');
  for (const id of ['#tdBtnAdd', '#tdBtnAddBox', '#tdBtnAddModel', '#tdBtnAddSprite', '#tdBtnAddProgress',
    '#tdBtnDuplicate', '#tdBtnCopyPwn', '#tdOrderBack', '#tdOrderDown', '#tdOrderUp', '#tdOrderFront']) {
    const b = dialogEl.querySelector(id);
    if (!b) continue;
    if (multi) { if (!('tdTitle' in b.dataset)) b.dataset.tdTitle = b.title; b.title = why; }
    else if ('tdTitle' in b.dataset) { b.title = b.dataset.tdTitle; delete b.dataset.tdTitle; }
    b.disabled = multi;
  }
}

function updateSidebarFields() {
  const panel = dialogEl.querySelector('#tdDetailsPanel');
  const td = getSelectedTd();
  applyMultiLock();
  syncGroupButtons();
  if (!td) {
    if (panel) panel.style.display = 'none';
    return;
  }
  if (panel) panel.style.display = 'block';
  // Each bar style has its own minimum size in the include
  if (td.type === 'progress') {
    const pbMin = pbMinSize(td.pbStyle);
    const wEl = dialogEl.querySelector('#tdPbWidth'), hEl = dialogEl.querySelector('#tdPbHeight');
    if (wEl) wEl.min = pbMin.w;
    if (hEl) hEl.min = pbMin.h;
  }

  const setVal = (id, val) => {
    const el = dialogEl.querySelector(id);
    if (el) el.value = val ?? '';
  };
  const setChk = (id, bool) => {
    const el = dialogEl.querySelector(id);
    if (el) el.checked = Boolean(bool);
  };

  setVal('#tdText', String(td.text ?? '').replace(/\r?\n|\r/g, '~n~'));
  setVal('#tdPosX', td.x);
  setVal('#tdPosY', td.y);
  setVal('#tdLetterX', td.letterSizeX);
  setVal('#tdLetterY', td.letterSizeY);
  setVal('#tdSizeX', td.textSizeX);
  setVal('#tdSizeY', td.textSizeY);
  const lblX = dialogEl.querySelector('#tdSizeXLbl'), lblY = dialogEl.querySelector('#tdSizeYLbl');
  const special = td.font === 4 || td.font === 5;
  const alignNow = getTdAlign(td);
  // Without a box the same TextSize says where the lines break
  if (lblX) lblX.textContent = special ? 'Largura' : (alignNow !== 1 ? 'Text Size X' : td.useBox ? 'Fim da caixa (X)' : t('Fim da linha (X)'));
  if (lblY) lblY.textContent = special ? 'Altura' : (alignNow !== 2 ? 'Text Size Y' : td.useBox ? 'Largura da caixa' : t('Largura da linha'));
  const keepRow = dialogEl.querySelector('#tdKeepRatioRow');
  if (keepRow) keepRow.style.display = td.type !== 'progress' && !special ? '' : 'none';
  setVal('#tdFont', td.font);
  setVal('#tdAlign', getTdAlign(td));
  setChk('#tdOutline', td.outline > 0);
  setChk('#tdShadow', td.shadow > 0);
  setChk('#tdUseBox', td.useBox);
  setChk('#tdProportional', td.proportional);
  setChk('#tdSelectable', td.selectable);
  setChk('#tdIsPlayer', td.isPlayer);
  syncFxFields(td);

  // Cores
  const textCol = toHexRgba(td.color ?? 0xE1E1E1FF);
  setVal('#tdColor', textCol.hex);
  setVal('#tdAlpha', Math.round(textCol.alpha * 100));

  const boxCol = toHexRgba(td.boxColor ?? 0x00000080);
  setVal('#tdBoxColor', boxCol.hex);
  setVal('#tdBoxAlpha', Math.round(boxCol.alpha * 100));

  // Progress bar: only position, color and the bar's fields
  const isBar = td.type === 'progress';
  dialogEl.querySelectorAll('#tdDetailsPanel .td-std').forEach(el => { el.style.display = isBar ? 'none' : ''; });
  const pbPanel = dialogEl.querySelector('#tdProgressPanel');
  if (pbPanel) pbPanel.style.display = isBar ? 'flex' : 'none';
  if (isBar) {
    setVal('#tdPbName', td.name);
    setVal('#tdPbWidth', td.pbWidth);
    setVal('#tdPbHeight', td.pbHeight);
    setVal('#tdPbMax', td.pbMax);
    setVal('#tdPbMin', td.pbMin ?? 0);
    setVal('#tdPbValue', td.pbValue);
    syncPbPlusFields(td);
    setVal('#tdPbDir', td.pbDir);
    syncPbBorderLimit(td);
    setVal('#tdPbBlinkInterval', clampPbBlinkInterval(td.pbBlinkInterval));
    setVal('#tdPbBlinkDuration', clampPbBlinkDuration(td.pbBlinkDuration));
    const blinkBox = dialogEl.querySelector('#tdPbBlink');
    if (blinkBox) blinkBox.checked = Boolean(td.pbBlink);
    const own = dialogEl.querySelector('#tdPbBlinkOwn');
    if (own) own.checked = !td.pbBlinkColor;
    if (td.pbBlinkColor) setVal('#tdPbBlinkColor', '#' + ((Number(td.pbBlinkColor) >>> 8) & 0xFFFFFF).toString(16).padStart(6, '0'));
    syncPbBlinkFields?.(td);
    const hexColor = (v) => '#' + ((Number(v) >>> 8) & 0xFFFFFF).toString(16).padStart(6, '0');
    const bd = dialogEl.querySelector('#tdPbBorderDefault');
    if (bd) bd.checked = !td.pbBorderColor;
    if (td.pbBorderColor) setVal('#tdPbBorderColor', hexColor(td.pbBorderColor));
    const bb = dialogEl.querySelector('#tdPbBlinkBorder');
    if (bb) bb.checked = Boolean(td.pbBlinkBorderColor);
    if (td.pbBlinkBorderColor) setVal('#tdPbBlinkBorderColor', hexColor(td.pbBlinkBorderColor));
    syncPbColorRows(td);
    setVal('#tdPbStyle', td.pbStyle | 0);
    setVal('#tdPbSegments', clampPbSegments(td.pbSegments));
    setVal('#tdPbSegScale', clampPbSegmentScale(td.pbSegmentScale));
    syncPbStyleRows(td);
    syncAutoFillControls(td);
  }

  // Sprite panel (Font 4)
  const spritePanel = dialogEl.querySelector('#tdSpritePanel');
  if (spritePanel) {
    spritePanel.style.display = td.font === 4 ? 'block' : 'none';
  }

  // Font 5-specific controls (Model Preview)
  const modelPanel = dialogEl.querySelector('#tdModelPreviewPanel');
  if (modelPanel) {
    modelPanel.style.display = td.font === 5 ? 'block' : 'none';
    setVal('#tdPreviewModel', td.previewModel ?? 411);
    setVal('#tdPreviewRotX', td.previewRotX !== undefined ? td.previewRotX : -16.0);
    setVal('#tdPreviewRotY', td.previewRotY !== undefined ? td.previewRotY : 0.0);
    setVal('#tdPreviewRotZ', td.previewRotZ !== undefined ? td.previewRotZ : -55.0);
    setVal('#tdPreviewZoom', td.previewZoom || 1);
  }
}

function createNewTextDraw(defaultText = tGame('NOVO TEXTO', true)) {
  tdPushUndo();
  if (!appRef.project.textDraws) appRef.project.textDraws = [];
  const td = makeTextDraw({
    tdv: 2,
    text: defaultText,
    x: 320,
    y: 200,
    font: 1,
    letterSizeX: 0.35,
    letterSizeY: 1.4,
    textSizeX: 0,
    textSizeY: 640,
    color: 0xFFFFFFFF,
    align: 2,
    alignment: 2,
    shadow: 0,
    outline: 0,
    proportional: 1,
  });
  appRef.project.textDraws.push(td);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

// Cinema bars like the demo: two new black full-width boxes (the top one runs LetterboxPlayerTextDraw and moves the
// bottom one) right before the chosen TextDraw in the list, and the chosen one fades in (FadeIn, the same time as the
// bars). Only a TextDraw that already is a full-width bar (an imported one) becomes the top bar itself.
const isLetterboxBar = (o) => Boolean(o && o.type !== 'progress' && o.useBox && o.text === '_' && !(Number(o.letterSizeX) > 0) && Number(o.x) === 0 && Number(o.textSizeX) >= 640);
function setupLetterbox(td) {
  const tds = appRef.project.textDraws;
  let top = td;
  if (!isLetterboxBar(td)) {
    const fx = td.fx;
    td.fx = makeFx({ type: 'fadeIn', duration: fx.duration, fadeBox: true, targetAlpha: 255 }, td);
    top = makeTextDraw({ tdv: 2, isPlayer: Boolean(td.isPlayer) });
    top.fx = { ...fx, bottomBarTD: '' };
    tds.splice(tds.indexOf(td), 0, top);
  }
  letterboxBar(top, true, top.fx.barHeight);
  let bottom = tds.find(o => o.uid === top.fx.bottomBarTD && o !== top && o.type !== 'progress');
  if (!bottom) {
    bottom = makeTextDraw({ tdv: 2, isPlayer: Boolean(top.isPlayer) });
    tds.splice(tds.indexOf(top) + 1, 0, bottom);
    top.fx.bottomBarTD = bottom.uid;
  }
  letterboxBar(bottom, false, top.fx.barHeight);
  normalizeTdOrder();
  selectedIdx = tds.indexOf(top);
}
// The cinema set of a TextDraw: top bar (letterbox), bottom bar and the text that fades in right after them
function letterboxSet(td) {
  const tds = appRef.project.textDraws;
  let i = tds.indexOf(td);
  if (td.fx?.type === 'fadeIn') i -= 2;
  else if (td.fx?.type !== 'letterbox') return null;
  const top = tds[i];
  if (!top || top.fx?.type !== 'letterbox') return null;
  const bottom = tds.find(o => o.uid === top.fx.bottomBarTD && o !== top) || null;
  const next = tds[i + (bottom && tds[i + 1] === bottom ? 2 : 1)];
  const text = next && next.fx?.type === 'fadeIn' && !isLetterboxBar(next) ? next : null;
  if (td.fx?.type === 'fadeIn' && text !== td) return null;
  return { top, bottom, text };
}
// Takes the cinema bars out when the effect of their set changes; returns the TextDraw that gets the new effect
function removeLetterbox(td) {
  const set = letterboxSet(td);
  if (!set) return td;
  const tds = appRef.project.textDraws;
  const drop = (o) => { const k = o ? tds.indexOf(o) : -1; if (k >= 0) tds.splice(k, 1); };
  const shared = (o) => tds.some(x => x !== set.top && x.fx?.type === 'letterbox' && x.fx.bottomBarTD === o.uid);
  if (set.bottom && isLetterboxBar(set.bottom) && !set.bottom.fx && !shared(set.bottom)) drop(set.bottom);
  if (set.text) {
    // Bars made for a text: both go and the text loses the fade that came with them
    drop(set.top);
    set.text.fx = null;
    return set.text;
  }
  set.top.fx = null;
  return set.top;
}
// Box fill like the demo: the include resizes the box of the TextDraw it runs on, and on a text that box size is also
// where the text breaks into lines, so the demo fills a bar of its own ("_", aligned left, letter size X 0) under the
// text and counts 0 to 100 % on the text (CountPlayerTextDrawNumber) with the same time and curve.
const isFillBar = (o) => Boolean(o && o.type !== 'progress' && o.useBox && o.text === '_' && !(Number(o.letterSizeX) > 0) && (o.align ?? o.alignment ?? 1) !== 2);
function setupFill(text) {
  const tds = appRef.project.textDraws;
  const fx = text.fx;
  const r = textDrawRect({ ...text, text: `${text.text} (100%)`, fx: null });
  const left = Math.round(r.x * 100) / 100, right = Math.round((r.x + Math.max(20, r.w)) * 100) / 100;
  const bar = makeTextDraw({
    tdv: 2, isPlayer: Boolean(text.isPlayer), text: '_', x: left, y: Math.round((r.y + r.h + 3) * 100) / 100, font: 1, letterSizeX: 0,
    letterSizeY: Math.max(0.25, Math.round((Number(text.letterSizeY) || 1.4) * 0.5 * 100) / 100), textSizeX: left, textSizeY: 0,
    color: 0x2ECC7100, useBox: 1, boxColor: 0x2ECC71EE, align: 1, alignment: 1, shadow: 0, outline: 0, proportional: 1,
  });
  bar.fx = makeFx({ type: 'fill', startWidth: left, targetWidth: right, duration: fx.duration, easing: fx.easing, lineHeight: 0, loop: fx.loop }, bar);
  text.fx = makeFx({ type: 'count', startValue: 0, targetValue: 100, duration: fx.duration, prefix: `${text.text} (`, suffix: '%)', easing: fx.easing, loop: fx.loop }, text);
  tds.splice(tds.indexOf(text), 0, bar);
  normalizeTdOrder();
  selectedIdx = tds.indexOf(bar);
}
// The fill set (the bar made for a text and the count on the text right after it) leaves when either effect changes
function removeFillSet(td) {
  const tds = appRef.project.textDraws;
  const i = tds.indexOf(td);
  const bar = td.fx?.type === 'fill' ? td : td.fx?.type === 'count' ? tds[i - 1] : null;
  const text = bar && tds[tds.indexOf(bar) + 1];
  if (!bar || !isFillBar(bar) || bar.fx?.type !== 'fill' || !text || text.fx?.type !== 'count' || isBoxOnly(text)) return td;
  tds.splice(tds.indexOf(bar), 1);
  text.fx = null;
  return text;
}

// The two TextDraws of a set made like the demo (fill bar + count text, cinema top bar + fading text) run together:
// time, curve and Repeat changed on one go to the other too
function linkedFx(td) {
  const tds = appRef.project.textDraws, i = tds.indexOf(td);
  if (td.fx?.type === 'fill' && isFillBar(td)) { const n = tds[i + 1]; if (n?.fx?.type === 'count' && !isBoxOnly(n)) return n; }
  if (td.fx?.type === 'count') { const b = tds[i - 1]; if (b?.fx?.type === 'fill' && isFillBar(b)) return b; }
  const set = (td.fx?.type === 'letterbox' || td.fx?.type === 'fadeIn') ? letterboxSet(td) : null;
  if (set?.text) return td === set.top ? set.text : set.top;
  return null;
}
function syncLinkedFx(td, key) {
  if (!['duration', 'easing', 'loop'].includes(key)) return;
  const other = linkedFx(td);
  if (!other || !(key in other.fx)) return;
  other.fx = makeFx({ ...other.fx, [key]: td.fx[key] }, other);
}

function createNewBox() {
  tdPushUndo();
  if (!appRef.project.textDraws) appRef.project.textDraws = [];
  const td = makeTextDraw({
    tdv: 2,
    text: '_',
    x: 200,
    y: 150,
    letterSizeX: 0,
    letterSizeY: 5,
    useBox: 1,
    textSizeX: 440,
    textSizeY: 0,
    boxColor: 0x00000080,
  });
  appRef.project.textDraws.push(td);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function createNewProgressBar() {
  tdPushUndo();
  if (!appRef.project.textDraws) appRef.project.textDraws = [];
  const used = new Set(appRef.project.textDraws.filter(t => t.type === 'progress').map(t => t.name));
  let n = 1;
  n = 0;
  while (used.has(`progress_${n}`)) n++;
  const td = makeTextDraw({
    tdv: 2,
    type: 'progress',
    name: `progress_${n}`,
    text: 'Barra de progresso',
    x: 260,
    y: 300,
    pbWidth: 120,
    pbHeight: 12,
    pbMax: 100,
    pbValue: 60,
    pbDir: 0,
    color: 0xFF1C1CFF | 0,
  });
  appRef.project.textDraws.push(td);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function createNewModelPreview() {
  tdPushUndo();
  if (!appRef.project.textDraws) appRef.project.textDraws = [];
  const td = makeTextDraw({
    tdv: 2,
    text: 'Preview',
    x: 270,
    y: 190,
    font: 5,
    previewModel: 411, // Infernus
    previewZoom: 1.0,
    previewRotX: -16.0,
    previewRotY: 0.0,
    previewRotZ: -55.0,
    previewColor1: 1,
    previewColor2: 1,
    textSizeX: 110,
    textSizeY: 100,
    useBox: 0,
    boxColor: 0x00000060,
    backgroundColor: 0x00000000,
  });
  appRef.project.textDraws.push(td);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function createNewSprite() {
  tdPushUndo();
  if (!appRef.project.textDraws) appRef.project.textDraws = [];
  const td = makeTextDraw({
    tdv: 2,
    text: 'hud:radardisc',
    x: 290,
    y: 210,
    font: 4,
    textSizeX: 64,
    textSizeY: 64,
    color: 0xFFFFFFFF,
    useBox: 0,
  });
  appRef.project.textDraws.push(td);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function deleteSelectedTextDraw() {
  const tds = appRef.project?.textDraws || [];
  if (!tds[selectedIdx]) return;
  tdPushUndo();
  // Deletes every selected TextDraw at once
  const gone = new Set(selectedTds());
  const first = tds.findIndex(td => gone.has(td));
  for (let i = tds.length - 1; i >= 0; i--) if (gone.has(tds[i])) tds.splice(i, 1);
  multiSel.clear();
  appRef.project.modified = true;
  selectedIdx = Math.max(0, first - 1);
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
  tdPushUndo();                // (a step at once: the map and its selection let go of the deleted TextDraws now)
}

function duplicateSelectedTextDraw() {
  const td = getSelectedTd();
  if (!td || isMulti()) return;
  tdPushUndo();
  // The copy sits outside the original, against the bottom edge (or the top, if it does not fit on screen)
  // and in the same column (same X), as in the game the TextDraw occupies the textDrawRect rectangle
  const r = textDrawRect(td), gap = 2;
  let dy = r.h + gap;
  if (r.y + r.h + gap + r.h > TD_HEIGHT && r.y - gap - r.h >= 0) dy = -(r.h + gap);
  const round = (v) => Math.round(v * 100) / 100;
  const copy = makeTextDraw({ ...td, uid: null, x: td.x, y: round(td.y + dy), locked: false, group: '' });
  appRef.project.textDraws.push(copy);
  appRef.project.modified = true;
  selectedIdx = appRef.project.textDraws.length - 1;
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function copyTextDrawsPawn() {
  const tds = appRef.project?.textDraws || [];
  if (!tds.length) {
    toast('Nenhum TextDraw para exportar', 'warn');
    return;
  }

  const lines = [];
  // Includes the code needs, each with the link to download it
  if (tds.some(td => td.type === 'progress')) lines.push(PB_INCLUDE);
  const server = appRef.project?.server;
  if (tds.some(td => tdfxInCode(td, server))) lines.push(TDFX_INCLUDE);
  if (lines.length) lines.push('');
  lines.push(`// ${tr('TextDraws exportados pelo SA Map Studio')}`);
  lines.push(...sampTdHeader(appRef.project)); // SA-MP chosen in the Export window: what is left out of this code
  const hex = (v) => '0x' + (Number(v) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const num = (v) => { const t = String(+(+v || 0).toFixed(4)); return t.includes('.') ? t : t + '.0'; };
  tds.forEach((td, i) => {
    if (td.type === 'progress') {
      lines.push(...progressBarPawn(td, progressBarVar(td, tds), num));
      lines.push('');
      return;
    }
    lines.push(...textDrawPawn(td, textDrawVar(td, tds), num, undefined, '', (uid) => { const o = tds.find(x => x.uid === uid && x.type !== 'progress'); return o ? textDrawVar(o, tds) : null; }, server));
    lines.push('');
  });

  const fullText = lines.join('\n');
  copyText(fullText).then(() => toast(plural(tds.length, 'TextDraw copiado em formato Pawn.', 'TextDraws copiados em formato Pawn.'), 'ok'));
}
