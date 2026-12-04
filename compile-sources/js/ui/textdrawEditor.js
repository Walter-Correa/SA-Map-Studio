// SPDX-License-Identifier: MPL-2.0
// Visual, interactive TextDraw editor (TextDrawCreate / CreatePlayerTextDraw)
// SA-MP 640x448 screen shown at 16:9; texts drawn with the game's own fonts (tdrender.js),
// interactive dragging, fonts 0-5 (including Font 5 model previews), boxes, alignment, RGBA colors and Pawn export.
import { makeTextDraw, textDrawNative, progressBarPawn, progressBarVar, textDrawVar, PB_LIMITS, pbMinSize, fitPbBorder, maxPbBorder, clampPbBlinkInterval, clampPbBlinkDuration, clampPbStyle, clampPbSegments, clampPbSegmentScale, clampPbAutoFillMax, pbAutoFillValue, textDrawPawn, pbMinOf, pbCurrentColour, pbLerpValue, clampPbLerpMs, pbLabelTextDraw, clampPbLabelText, PB_INCLUDE } from '../editor/project.js';
import { TDFX_EFFECTS, TDFX_BY_ID, TDFX_INCLUDE, tdfxActive, tdfxAllowed, tdfxParams, tdfxFrame, tdfxLength, makeFx, newFx, letterboxBar, letterboxTopSize, letterboxBottomSize } from '../editor/tdfx.js';
import { TD_SCREEN, TD_WIDTH, TD_HEIGHT, loadGtaFonts, drawTextDraw, textDrawRect, textDrawTextWidth, drawProgressBar } from '../editor/tdrender.js';
import { toast, arrowStep, themeVar, esc, wrapSelect } from './common.js';
import { modelPreviewImage } from '../editor/modelPreview.js';
import { t, tGame, onLanguageChange } from './i18n.js';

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
const ZOOM_MAX = 8;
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
    const z = view.z;
    rawSetTransform(a * z, b * z, c * z, d * z, e * z - z * view.ox * TD_SCREEN.w / TD_WIDTH, f * z - z * view.oy * TD_SCREEN.h / TD_HEIGHT);
  };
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

function tdPushUndo() {
  const current = JSON.stringify({
    textDraws: appRef?.project?.textDraws || [],
    selectedIdx
  });
  if (tdUndoStack.length > 0 && tdUndoStack[tdUndoStack.length - 1] === current) return;
  tdUndoStack.push(current);
  if (tdUndoStack.length > 50) tdUndoStack.shift();
  tdRedoStack = [];
  updateTdUndoButtons();
}

function tdPushUndoSnapshot(snapshotStr) {
  if (!snapshotStr) return;
  if (tdUndoStack.length > 0 && tdUndoStack[tdUndoStack.length - 1] === snapshotStr) return;
  tdUndoStack.push(snapshotStr);
  if (tdUndoStack.length > 50) tdUndoStack.shift();
  tdRedoStack = [];
  updateTdUndoButtons();
}

function tdUndo() {
  if (tdUndoStack.length === 0) return;
  const current = JSON.stringify({
    textDraws: appRef?.project?.textDraws || [],
    selectedIdx
  });
  tdRedoStack.push(current);
  const prev = JSON.parse(tdUndoStack.pop());
  appRef.project.textDraws = prev.textDraws || [];
  selectedIdx = prev.selectedIdx;
  if (selectedIdx >= appRef.project.textDraws.length) {
    selectedIdx = appRef.project.textDraws.length - 1;
  }
  updateSidebarList();
  updateSidebarFields();
  redrawCanvas();
  updateTdUndoButtons();
}

function tdRedo() {
  if (tdRedoStack.length === 0) return;
  const current = JSON.stringify({
    textDraws: appRef?.project?.textDraws || [],
    selectedIdx
  });
  tdUndoStack.push(current);
  const next = JSON.parse(tdRedoStack.pop());
  appRef.project.textDraws = next.textDraws || [];
  selectedIdx = next.selectedIdx;
  if (selectedIdx >= appRef.project.textDraws.length) {
    selectedIdx = appRef.project.textDraws.length - 1;
  }
  updateSidebarList();
  updateSidebarFields();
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
  // the pictures of the own models changed (a picture added or removed): drawn again
  window.addEventListener('samsp-custom-sprites', () => {
    for (const k of [...spriteImageCache.keys()]) if (k.startsWith('mdl-')) spriteImageCache.delete(k);
    if (dialogEl.classList.contains('open')) redrawCanvas();
  });
  // Texts drawn on the canvas do not go through the page translation: redraws when the language changes
  onLanguageChange(() => { if (dialogEl.open) redrawCanvas(); });

  canvasEl = dialogEl.querySelector('#tdCanvas');
  if (canvasEl) {
    canvasEl.width = TD_SCREEN.w;
    canvasEl.height = TD_SCREEN.h;
    ctx = canvasEl.getContext('2d');
    installViewTransform();
    setupCanvasEvents();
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
  ctx.setTransform(TD_SCREEN.w / TD_WIDTH, 0, 0, TD_SCREEN.h / TD_HEIGHT, 0, 0);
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
      const list = selectedTds();
      if (!list.length || (!arrow.dx && !arrow.dy)) return;
      if (arrow.first) tdPushUndo();
      const round = (v) => Math.round(v * 10) / 10;
      const { dx, dy } = clampMove(list.map(getTextDrawBounds), arrow.dx, arrow.dy);
      for (const td of list) {
        td.x = round(td.x + dx);
        td.y = round(td.y + dy);
        // Left box: TextSize X is the absolute right edge and follows the text
        if (td.useBox && td.font !== 4 && td.font !== 5 && getTdAlign(td) === 1) td.textSizeX = round(td.textSizeX + dx);
      }
      appRef.project.modified = true;
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      tdUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && ((e.key === 'y' || e.key === 'Y') || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
      e.preventDefault();
      e.stopPropagation();
      tdRedo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C' || e.key === 'd' || e.key === 'D')) {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
      if (isMulti()) return;
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedTextDraw();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Del') {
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
  bind('#tdPosX', 'x', true);
  bind('#tdPosY', 'y', true);
  bind('#tdLetterX', 'letterSizeX', true);
  bind('#tdLetterY', 'letterSizeY', true);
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
      td.font = +selFont.value;
      if (td.font === 4 || td.font === 5) {
        if (!td.textSizeX || td.textSizeX > 400) td.textSizeX = 80;
        if (!td.textSizeY || td.textSizeY > 400) td.textSizeY = 80;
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
      if (prevAlign !== newAlign && td.useBox && td.font !== 4 && td.font !== 5) {
        // The right box does not use TextSize in the game; in the other alignments it wraps the text again
        const textW = Math.ceil(textDrawTextWidth(td));
        if (newAlign === 2) td.textSizeY = textW;
        else if (newAlign === 1) td.textSizeX = Math.round(td.x + textW);
        else toast(RIGHT_BOX_HINT, 'warn', 6000);
      }
      td.align = newAlign;
      td.alignment = newAlign;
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

  // Cores: Background / Sombra
  const colBg = dialogEl.querySelector('#tdBgColor');
  const onBgChange = () => {
    const td = getSelectedTd();
    if (!td) return;
    td.backgroundColor = hexAndAlphaToTdColor(colBg.value, 1.0);
    redrawCanvas();
  };
  if (colBg) colBg.oninput = onBgChange;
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
// Dashed rectangle around a selected TextDraw and the resize handle outside its bottom right corner,
// both measured in screen pixels so they keep their size at any zoom
function selectionRect(td) {
  const b = getTextDrawBounds(td), u = unitPx();
  return { x: b.x - 5 * u.x, y: b.y - 5 * u.y, w: b.w + 10 * u.x, h: b.h + 10 * u.y };
}
const HANDLE_R = 11, HANDLE_HIT = 14, HANDLE_GAP = 12;
function resizeHandlePos(td) {
  const r = selectionRect(td), u = unitPx();
  let hx = r.x + r.w + HANDLE_GAP * u.x, hy = r.y + r.h + HANDLE_GAP * u.y;
  // Near the edge of the view the handle goes inside the corner, so it can always be reached
  if (hx > view.ox + TD_WIDTH / view.z - (HANDLE_R + 2) * u.x) hx = r.x + r.w - HANDLE_GAP * u.x;
  if (hy > view.oy + TD_HEIGHT / view.z - (HANDLE_R + 2) * u.y) hy = r.y + r.h - HANDLE_GAP * u.y;
  return { hx, hy };
}
function overResizeHandle(sx, sy) {
  if (isMulti()) return false;
  const td = getSelectedTd();
  if (!td) return false;
  const { hx, hy } = resizeHandlePos(td), u = unitPx();
  return Math.hypot((sx - hx) / u.x, (sy - hy) / u.y) <= HANDLE_HIT;
}
// Topmost TextDraw under the point (display order: the last one is on top)
function tdIndexAt(sx, sy) {
  const tds = appRef.project?.textDraws || [];
  for (let i = tds.length - 1; i >= 0; i--) {
    const b = getTextDrawBounds(tds[i]);
    if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) return i;
  }
  return -1;
}
// Inside the selection rectangle of a selected TextDraw or on its border
function inSelectionArea(sx, sy) {
  const u = unitPx();
  return selectedTds().some(td => {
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
  if (!list.length) return;
  isDraggingTd = {
    idx: selectedIdx,
    isResize: false,
    startX: sx,
    startY: sy,
    items: list.map(td => ({ td, x: td.x, y: td.y, sizeX: td.textSizeX, b: getTextDrawBounds(td) })),
  };
}

let panning = null;   // { button, cx, cy, ox, oy, moved }
let hoverHandle = false;

function setupCanvasEvents() {
  canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

  canvasEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    const { sx, sy } = canvasPoint(e);
    const tds = appRef.project?.textDraws || [];

    dragStartTdSnapshot = JSON.stringify({
      textDraws: appRef?.project?.textDraws || [],
      selectedIdx
    });

    const hit = tdIndexAt(sx, sy);
    const onSelection = inSelectionArea(sx, sy);
    const onHandle = overResizeHandle(sx, sy);
    if (e.button === 2) {
      // The right button only pans the view, and not over a TextDraw or bar
      if (hit < 0 && !onSelection && !onHandle) panning = { button: 2, cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy, moved: false };
      return;
    }

    // 1. Resize handle of the selected TextDraw (single selection only)
    const curTd = getSelectedTd();
    if (curTd && onHandle) {
      const curBounds = getTextDrawBounds(curTd);
      isDraggingTd = {
        idx: selectedIdx,
        isResize: true,
        startX: sx,
        startY: sy,
        origX: curTd.x,
        origY: curTd.y,
        origW: curBounds.w,
        origH: curBounds.h,
        origSizeX: curTd.textSizeX,
        origSizeY: curTd.textSizeY,
        origLetterX: curTd.letterSizeX,
        origLetterY: curTd.letterSizeY,
        origPbW: curTd.pbWidth,
        origPbH: curTd.pbHeight,
      };
      return;
    }

    // 2. A TextDraw under the mouse: Shift/Ctrl adds or removes it from the selection, otherwise it is dragged
    if (hit >= 0) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        toggleSelect(hit);
      } else {
        if (!selectedTds().includes(tds[hit])) { multiSel.clear(); selectedIdx = hit; }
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

  window.addEventListener('mousemove', (e) => {
    if (!dialogEl || !dialogEl.classList.contains('open')) return;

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
      const onHandle = e.target === canvasEl && overResizeHandle(sx, sy);
      if (onHandle !== hoverHandle) { hoverHandle = onHandle; redrawCanvas(); }
      if (e.target !== canvasEl) return;
      if (onHandle) canvasEl.style.cursor = 'nwse-resize';
      else if (tdIndexAt(sx, sy) >= 0 || inSelectionArea(sx, sy)) canvasEl.style.cursor = 'move';
      else canvasEl.style.cursor = view.z > 1 ? 'grab' : 'default';
      return;
    }

    if (isDraggingTd.isResize) {
      const td = appRef.project?.textDraws?.[isDraggingTd.idx];
      if (!td) return;
      const dx = sx - isDraggingTd.startX;
      const dy = sy - isDraggingTd.startY;
      const newW = Math.max(10, Math.round(isDraggingTd.origW + dx));
      const newH = Math.max(10, Math.round(isDraggingTd.origH + dy));

      if (td.type === 'progress') {
        // Bar: dragging changes width and height in the same proportion as the rectangle
        const rx = newW / Math.max(4, isDraggingTd.origW), ry = newH / Math.max(4, isDraggingTd.origH);
        const pbMin = pbMinSize(td.pbStyle);
        td.pbWidth = Number(Math.max(pbMin.w, (isDraggingTd.origPbW || td.pbWidth) * rx).toFixed(1));
        td.pbHeight = Number(Math.max(pbMin.h, (isDraggingTd.origPbH || td.pbHeight) * ry).toFixed(2));
        syncPbBorderLimit(td);
      } else if (td.font === 4 || td.font === 5) {
        // Sprite (Font 4) and 3D model preview (Font 5): textSizeX and textSizeY are width and height
        td.textSizeX = newW;
        td.textSizeY = newH;
      } else if (td.useBox && getTdAlign(td) !== 3) {
        // Box: TextSize follows the alignment (left = right edge, center = width)
        const align = getTdAlign(td);
        const boxW = Math.max(4, newW - BOX_PAD_X * 2);
        if (align === 2) td.textSizeY = Math.round(boxW);
        else td.textSizeX = Math.round(td.x + boxW);
        if (isBoxOnly(td)) {
          const ratioY = newH / Math.max(4, isDraggingTd.origH);
          td.letterSizeY = Number(Math.max(0.05, (isDraggingTd.origLetterY || 1) * ratioY).toFixed(3));
        }
      } else {
        // Normal text: scales letterSizeX and letterSizeY proportionally to the drag
        const ratioX = newW / Math.max(4, isDraggingTd.origW);
        const ratioY = newH / Math.max(4, isDraggingTd.origH);
        td.letterSizeX = Number(Math.max(0.05, (isDraggingTd.origLetterX || 0.35) * ratioX).toFixed(3));
        td.letterSizeY = Number(Math.max(0.1, (isDraggingTd.origLetterY || 1.4) * ratioY).toFixed(3));
      }
    } else {
      const items = isDraggingTd.items;
      const { dx, dy } = clampMove(items.map(it => it.b), sx - isDraggingTd.startX, sy - isDraggingTd.startY);
      for (const it of items) {
        const newX = Math.round(it.x + dx);
        const newY = Math.round(it.y + dy);
        // The box follows the text (TextSize X is an absolute coordinate on the left and right)
        if (it.td.useBox && it.td.font !== 4 && it.td.font !== 5 && getTdAlign(it.td) !== 2) {
          it.td.textSizeX = Math.round(it.sizeX + (newX - it.x));
        }
        it.td.x = newX;
        it.td.y = newY;
      }
    }

    updateSidebarFields();
    redrawCanvas();
  });

  window.addEventListener('mouseup', (e) => {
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
      canvasEl.style.cursor = 'default';
      const current = JSON.stringify({
        textDraws: appRef?.project?.textDraws || [],
        selectedIdx
      });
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
    o.textContent = t(e.label);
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
    note.textContent = msg ? t(msg) + (e.id === 'letterbox' && !off ? ' ' + t('Escolhido num texto, o texto continua e aparece aos poucos junto com as faixas, como no demo.') : e.id === 'fill' && !off ? ' ' + t('Escolhido num texto, o editor cria uma barra própria embaixo dele e o texto conta de 0 a 100%, como no demo.') : '') : '';
    note.style.display = msg ? 'block' : 'none';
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
  if (!td?.pbBlink || !dialogEl?.open) return false;
  const interval = clampPbBlinkInterval(td.pbBlinkInterval);
  const duration = clampPbBlinkDuration(td.pbBlinkDuration);
  let t = performance.now() - blinkStart;
  if (duration > 0) {
    t %= duration + 1000;
    if (t >= duration) return false;
  }
  return Math.floor(t / interval) % 2 === 0;
}
// ---------- TextDrawFX effects: the same as the include (tdfx.js), to see them in the editor ----------
// A finite effect stops at its end like in the game and the preview starts it again 1.5 s later.
function fxElapsed(td) {
  const len = tdfxLength(td.fx, td);
  let t = performance.now() - blinkStart;
  if (len > 0 && !td.fx.loop) t %= len + 1500; // a repeating effect starts again at once, like the include
  return t;
}
// Frames of this moment: uid -> { view, extras } of every TextDraw with an effect, and the positions an effect gives
// to another TextDraw (the bottom bar of the letterbox)
let fxFrames = new Map(), fxMoved = new Map();
function computeFxFrames() {
  fxFrames = new Map(); fxMoved = new Map();
  if (!dialogEl?.open) return;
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
  if (td.pbAutoFill) return autoFillPreviewValue(td);
  if (td.pbLerp) {
    const ms = clampPbLerpMs(td.pbLerpMs);
    return pbLerpValue(td, (performance.now() - blinkStart) % (ms + 1500));
  }
  return Math.max(pbMinOf(td), Math.min(Number(td.pbMax) || 0, Number(td.pbValue) || 0));
}
const isAnimated = (td) => (td.type === 'progress' ? Boolean(td.pbAutoFill || td.pbBlink || td.pbLerp) : tdfxActive(td));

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

  // The undo history survives closing the window; it only starts over for another project
  if (tdUndoProject !== appRef.project) {
    tdUndoProject = appRef.project;
    tdUndoStack = [];
    tdRedoStack = [];
    multiSel.clear();
    view.z = 1; view.ox = 0; view.oy = 0;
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
  restartBlinkPreview();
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
  // Selection marks on top of everything, the resize handle only with a single selection
  for (const td of sel) drawSelectionRect(td);
  if (sel.size === 1) drawResizeHandle([...sel][0]);
}

function drawSelectionRect(td) {
  const r = selectionRect(td), u = unitPx();
  ctx.save();
  ctx.lineWidth = 1.5 * u.x;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = '#00CCFF';
  ctx.setLineDash([5 * u.x, 4 * u.x]);
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

// Resize handle: four arrows joined in an X, on a small translucent disc
function drawResizeHandle(td) {
  const { hx, hy } = resizeHandlePos(td), u = unitPx();
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(u.x, u.y);   // 1 unit = 1 screen pixel from here on
  ctx.beginPath();
  ctx.arc(0, 0, HANDLE_R, 0, Math.PI * 2);
  ctx.fillStyle = hoverHandle ? 'rgba(0, 204, 255, 0.9)' : 'rgba(10, 13, 20, 0.6)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#00CCFF';
  ctx.stroke();
  const ink = hoverHandle ? '#0a0d14' : '#FFFFFF';
  const e = 6.5;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-e + 2, -e + 2); ctx.lineTo(e - 2, e - 2);
  ctx.moveTo(e - 2, -e + 2); ctx.lineTo(-e + 2, e - 2);
  ctx.stroke();
  for (const [dx, dy] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    // Arrow head pointing out to each corner
    const tx = dx * e, ty = dy * e;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - dx * 4.2, ty);
    ctx.lineTo(tx, ty - dy * 4.2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawGrid() {
  ctx.save();
  const px = TD_WIDTH / TD_SCREEN.w / view.z;
  ctx.lineWidth = px;

  for (let x = 0; x <= TD_WIDTH; x += 40) {
    ctx.beginPath();
    ctx.strokeStyle = (x % 80 === 0) ? 'rgba(0, 229, 255, 0.35)' : 'rgba(0, 229, 255, 0.18)';
    ctx.moveTo(x, 0);
    ctx.lineTo(x, TD_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= TD_HEIGHT; y += 40) {
    ctx.beginPath();
    ctx.strokeStyle = (y % 80 === 0) ? 'rgba(0, 229, 255, 0.35)' : 'rgba(0, 229, 255, 0.18)';
    ctx.moveTo(0, y);
    ctx.lineTo(TD_WIDTH, y);
    ctx.stroke();
  }

  // Game screen safe margin (Safe Zone): black shadow for contrast + magenta dashes
  const sz = { x: 20, y: 20, w: TD_WIDTH - 40, h: TD_HEIGHT - 40 };
  ctx.lineWidth = 3 * px;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.strokeRect(sz.x, sz.y, sz.w, sz.h);

  ctx.lineWidth = 1.5 * px;
  ctx.strokeStyle = '#FF1493';
  ctx.setLineDash([18 * px, 12 * px]);
  ctx.strokeRect(sz.x, sz.y, sz.w, sz.h);
  ctx.setLineDash([]);

  // Label drawn in pixels so it does not distort with the vertical scale
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const label = `SAFE ZONE (${sz.w} × ${sz.h})`;
  const lx = sz.x * TD_SCREEN.w / TD_WIDTH, ly = sz.y * TD_SCREEN.h / TD_HEIGHT - 6 / view.z;
  ctx.font = `bold ${26 / view.z}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
  ctx.lineWidth = 6 / view.z;
  ctx.strokeText(label, lx, ly);
  ctx.fillStyle = '#FF1493';
  ctx.fillText(label, lx, ly);

  ctx.restore();
  useLogicalUnits();
}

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
    ctx.setTransform(1, 0, 0, 1, 0, 0);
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
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawTextDraw(ctx, td);
    ctx.restore();
    useLogicalUnits();
  }
  if (fr?.extras?.length) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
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
  } else {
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
  if (!isSelected && !td.useBox) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  }

  const modelId = td.previewModel ?? 411;
  // Background: SA-MP clears the preview image with the TextDraw's background color (BackgroundColor)
  const bg = toHexRgba(td.backgroundColor ?? 0x00000000);
  if (bg.a > 0) { ctx.fillStyle = bg.css; ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h); }
  // Real 3D model, drawn as in the game (256 x 256 stretched to the box)
  const img = modelPreviewImage(appRef, td, () => { if (dialogEl?.open) redrawCanvas(); });

  if (img) {
    ctx.drawImage(img, bounds.x, bounds.y, bounds.w, bounds.h);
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

function updateSidebarList() {
  const listEl = dialogEl.querySelector('#tdList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const tds = appRef.project?.textDraws || [];
  if (!tds.length) {
    listEl.innerHTML = '<div style="color:var(--text-muted); font-size:12px; padding:12px; text-align:center;">Nenhum TextDraw criado.</div>';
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
    const pbName = td.name || 'sem nome';
    const label = td.type === 'progress' ? ([`Barra: ${pbName}`, `Anel: ${pbName}`, `Círculo: ${pbName}`][td.pbStyle | 0] || `Barra: ${pbName}`) : stripColorTags(td.text || (td.font === 5 ? `Model #${td.previewModel}` : 'Box'));

    item.innerHTML = `
      <div class="td-badge" style="background:${col.hex};"></div>
      <div class="td-info">
        <span class="td-title">${td.isPlayer && td.type !== 'progress' ? '[Player] ' : ''}${esc(label)}</span>
        <span class="td-sub">Camada ${idx + 1} · Pos: ${td.x}, ${td.y}${td.type === 'progress' ? '' : ` | Font: ${td.font}`}</span>
      </div>
    `;

    item.onclick = (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleSelect(idx);
      else { multiSel.clear(); selectedIdx = idx; }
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

  setVal('#tdText', td.text);
  setVal('#tdPosX', td.x);
  setVal('#tdPosY', td.y);
  setVal('#tdLetterX', td.letterSizeX);
  setVal('#tdLetterY', td.letterSizeY);
  setVal('#tdSizeX', td.textSizeX);
  setVal('#tdSizeY', td.textSizeY);
  const lblX = dialogEl.querySelector('#tdSizeXLbl'), lblY = dialogEl.querySelector('#tdSizeYLbl');
  const special = td.font === 4 || td.font === 5;
  const alignNow = getTdAlign(td);
  if (lblX) lblX.textContent = special ? 'Largura' : (alignNow === 2 ? 'Text Size X' : (alignNow === 3 ? 'Text Size X' : 'Fim da caixa (X)'));
  if (lblY) lblY.textContent = special ? 'Altura' : (alignNow === 2 ? 'Largura da caixa' : 'Text Size Y');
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

  const bgCol = toHexRgba(td.backgroundColor ?? 0x000000FF);
  setVal('#tdBgColor', bgCol.hex);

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
  const copy = makeTextDraw({ ...td, uid: null, x: td.x, y: round(td.y + dy) });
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
  if (tds.some(tdfxActive)) lines.push(TDFX_INCLUDE);
  if (lines.length) lines.push('');
  lines.push('// TextDraws exportados pelo SA Map Studio');
  const hex = (v) => '0x' + (Number(v) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const num = (v) => { const t = String(+(+v || 0).toFixed(4)); return t.includes('.') ? t : t + '.0'; };
  tds.forEach((td, i) => {
    if (td.type === 'progress') {
      lines.push(...progressBarPawn(td, progressBarVar(td, tds), num));
      lines.push('');
      return;
    }
    lines.push(...textDrawPawn(td, textDrawVar(td, tds), num, undefined, '', (uid) => { const o = tds.find(x => x.uid === uid && x.type !== 'progress'); return o ? textDrawVar(o, tds) : null; }));
    lines.push('');
  });

  const fullText = lines.join('\n');
  navigator.clipboard.writeText(fullText).then(() => {
    toast(`${tds.length} TextDraw(s) copiados em formato Pawn`, 'ok');
  });
}
