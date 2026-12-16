// SPDX-License-Identifier: MPL-2.0
// Visual GangZone editor and manager (GangZoneCreate)
// Modal with the GTA SA radar map (-3000 to +3000), zoom, pan,
import { gzColorToRgba, gzColorToHexAndAlpha, hexAndAlphaToGzColor, DEFAULT_GANGZONE_COLORS, snapGangZoneEdges, getNextGangZoneName, findFreeGangZoneSpot } from '../world/gangzones.js';
import { makeGangZone, newGroupId } from '../editor/project.js';
import { initRadarDrawing, drawRadarPreview, closeRadarDrawing, radarDrawingOpen, drawEditFrame, frameHit, frameCursor } from './radarDrawing.js';
import { MAX_GANG_ZONES } from '../world/zoneArt.js';
import { toast, arrowStep, showAlert, themeVar, esc, withFieldDone, copyText, plural } from './common.js';
import { scheduleSave } from './projects.js';
import { matches as keyIs } from './keymap.js';
import { t as tr } from './i18n.js';

export function parseAndNormalizeHexColor(input, currentAlpha = 0.56) {
  if (!input) return null;
  let str = String(input).trim().replace(/^0x/i, '').replace(/^#/i, '');
  str = str.replace(/[^0-9A-Fa-f]/g, '');
  if (str.length === 3) {
    str = str[0] + str[0] + str[1] + str[1] + str[2] + str[2];
  } else if (str.length === 4) {
    str = str[0] + str[0] + str[1] + str[1] + str[2] + str[2] + str[3] + str[3];
  }
  if (str.length === 6) {
    const aByte = Math.round(currentAlpha * 255).toString(16).padStart(2, '0');
    str += aByte;
  }
  if (str.length >= 8) {
    str = str.slice(0, 8);
    const num = parseInt(str, 16);
    if (!isNaN(num)) {
      return {
        num: num >>> 0,
        hexPrefixed: '0x' + str.toUpperCase(),
        rgbHex: '#' + str.slice(0, 6).toUpperCase(),
        alpha: parseInt(str.slice(6, 8), 16) / 255,
      };
    }
  }
  return null;
}

let dialogEl = null;
let canvasEl = null;
let ctx = null;
let appRef = null;

let radarImg = null;
let imgLoaded = false;
let selectedUid = null;
let isDrawing = null; // { startX, startY, curX, curY }
let isDraggingHandle = null; // { zone, handle: 'nw'|'ne'|'sw'|'se'|'move', startX, startY, origMinX, ... }
let dragStartSnapshot = null;
let isPanning = false;
let panStart = { x: 0, y: 0 };
let activeSnapLines = []; // Snap guide lines

let gzUndoStack = [];
let gzRedoStack = [];

// Multi-selection: with more than one zone selected, selectedUid is null and the uids live here.
// Only moving and deleting are allowed in that state.
let multiUids = new Set();
const openGroups = new Set();   // groups of zones shown open in the list

function isMulti() { return multiUids.size > 1; }

// The zones that move/delete act on: the whole multi-selection or the single selected zone
function selectedZones() {
  const zones = appRef?.project?.gangZones || [];
  if (isMulti()) return zones.filter(z => multiUids.has(z.uid));
  const z = getSelectedZone();
  return z ? [z] : [];
}

// With several zones selected the side fields show what the zones have in common and stay empty where they differ;
// a change in a field goes to all of them, with one Ctrl+Z
function sharedValue(zones, get) {
  if (!zones.length) return null;
  const v = get(zones[0]);
  return zones.every(z => get(z) === v) ? v : null;
}

// Shift/Ctrl+click: adds or removes a zone from the selection
function toggleZoneSelection(uid) {
  const cur = isMulti() ? new Set(multiUids) : new Set(selectedUid ? [selectedUid] : []);
  if (cur.has(uid)) cur.delete(uid); else cur.add(uid);
  setSelection(cur);
}

function setSelection(set) {
  if (set.size > 1) {
    multiUids = new Set(set);
    selectedUid = null;
  } else {
    multiUids = new Set();
    selectedUid = set.size === 1 ? [...set][0] : null;
  }
}

function gzSnapshot() {
  return JSON.stringify({
    zones: appRef?.project?.gangZones || [],
    selectedUid,
    multi: [...multiUids]
  });
}

function gzRestore(str) {
  const st = JSON.parse(str);
  appRef.project.gangZones = st.zones || [];
  gzRestoreSelection(st);
}

function gzRestoreSelection(st) {
  const ids = new Set(appRef.project.gangZones.map(z => z.uid));
  const multi = (st.multi || []).filter(u => ids.has(u));
  if (multi.length > 1) {
    multiUids = new Set(multi);
    selectedUid = null;
  } else {
    multiUids = new Set();
    selectedUid = st.selectedUid;
    if (!getSelectedZone() && appRef.project.gangZones.length > 0) {
      selectedUid = appRef.project.gangZones[0].uid;
    }
  }
}

// Called when the whole project is closed: only then does the history start over
export function resetGangZoneHistory() {
  gzUndoStack = [];
  gzRedoStack = [];
  gzBase = null;
  selectedUid = null;
  multiUids = new Set();
  updateGzUndoButtons();
}

// Every change is a step: the zones as they were at the last step (gzBase) are compared with the zones now, and what differs becomes
// a step (the selection alone does not). It is compared before each change the window knows of (gzPushUndo), after each click,
// choice or key of the user while the window is open (gzWatch: typing a name is one step until a pause) and before undoing
const GZ_UNDO_MAX = 100;
let gzBase = null;          // { key, state } of the last step
let gzCommitTimer = 0;
const gzKey = () => JSON.stringify(appRef?.project?.gangZones || []);
function gzRebase() { gzBase = appRef?.project ? { key: gzKey(), state: gzSnapshot() } : null; }

function gzPushUndo() {
  if (!appRef?.project) return;
  const key = gzKey();
  if (gzBase && gzBase.key !== key) {
    // the step is one of the project too: it can be undone on the map after the window closes, and the map list and the panels
    // follow it (a zone deleted here stayed in the selection of the map)
    const op = appRef.project.recordList('gangZones', gzBase.key, 'Editor de GangZones');
    gzUndoStack.push({ state: gzBase.state, op });
    if (gzUndoStack.length > GZ_UNDO_MAX) gzUndoStack.shift();
    gzRedoStack = [];
    appRef.project.modified = true;
    scheduleSave(appRef.project);
  }
  gzBase = { key: gzKey(), state: gzSnapshot() };
  updateGzUndoButtons();
}
// (a drag compares with the state when it began: the same as the last step, since the press made it a step)
const gzPushUndoSnapshot = () => gzPushUndo();

function gzWatch(e) {
  if (!dialogEl?.open) return;
  const typing = e.type === 'input' || e.type === 'keyup';
  clearTimeout(gzCommitTimer);
  gzCommitTimer = setTimeout(function commit() {
    if (!dialogEl?.open) return;
    if (isDraggingHandle || isPanning || isDrawing) { gzCommitTimer = setTimeout(commit, 300); return; }
    gzPushUndo();
  }, typing ? 800 : 30);
}
for (const ev of ['input', 'change', 'click', 'pointerup', 'keyup']) document.addEventListener(ev, gzWatch, true);

// Undoing or redoing here is the same step of the project when it is still the last one there; otherwise (the map changed since) the
// zones go back here and that becomes a step of its own
let gzLeftAt;                // the last step of the project when the window closed
function gzUndo() {
  gzPushUndo();
  const step = gzUndoStack.pop();
  if (!step) return;
  gzRedoStack.push({ state: gzSnapshot(), op: gzStepBack(step, 'undo') });
  gzAfterHistory();
}

function gzRedo() {
  gzPushUndo();
  const step = gzRedoStack.pop();
  if (!step) return;
  gzUndoStack.push({ state: gzSnapshot(), op: gzStepBack(step, 'redo') });
  gzAfterHistory();
}

function gzStepBack(step, how) {
  const p = appRef.project, stack = how === 'undo' ? p.undoStack : p.redoStack;
  if (step.op && stack[stack.length - 1] === step.op) {
    p[how]();
    gzRestoreSelection(JSON.parse(step.state));
    return step.op;
  }
  const before = JSON.parse(gzSnapshot()).zones;
  gzRestore(step.state);
  p.recordList('gangZones', before, 'Editor de GangZones');
  return null;
}

function gzAfterHistory() {
  gzRebase();
  appRef.project.modified = true;
  scheduleSave(appRef.project);
  appRef.editor?.syncAll();
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
  updateGzUndoButtons();
}

function updateGzUndoButtons() {
  const btnU = dialogEl?.querySelector('#gzBtnUndo');
  const btnR = dialogEl?.querySelector('#gzBtnRedo');
  if (btnU) btnU.disabled = gzUndoStack.length === 0;
  if (btnR) btnR.disabled = gzRedoStack.length === 0;
}

// Canvas view state
const view = {
  zoom: 1.0,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
};

const WORLD_MIN = -3000;
const WORLD_MAX = 3000;
const WORLD_SIZE = 6000;

function worldToCanvas(wx, wy) {
  const normX = (wx - WORLD_MIN) / WORLD_SIZE;
  const normY = (WORLD_MAX - wy) / WORLD_SIZE;
  return {
    x: normX * (radarImg?.width || 1536) * view.zoom + view.panX,
    y: normY * (radarImg?.height || 1536) * view.zoom + view.panY,
  };
}

function canvasToWorld(cx, cy) {
  const imgW = (radarImg?.width || 1536) * view.zoom;
  const imgH = (radarImg?.height || 1536) * view.zoom;
  const normX = (cx - view.panX) / imgW;
  const normY = (cy - view.panY) / imgH;
  return {
    x: Math.max(WORLD_MIN, Math.min(WORLD_MAX, WORLD_MIN + normX * WORLD_SIZE)),
    y: Math.max(WORLD_MIN, Math.min(WORLD_MAX, WORLD_MAX - normY * WORLD_SIZE)),
  };
}

export function initGangZoneDialog(app) {
  appRef = app;
  dialogEl = document.getElementById('dlgGangZones');
  if (!dialogEl) return;

  canvasEl = dialogEl.querySelector('#gzCanvas');
  if (canvasEl) {
    ctx = canvasEl.getContext('2d');
    setupCanvasEvents();
  }

  setupDialogEvents();
  // a change still waiting to be compared (typing) becomes a step before the window closes (X, Esc, Done)
  dialogEl.addEventListener('close', () => {
    dialogEl.classList.remove('open');
    closeRadarDrawing();
    gzPushUndo();
    gzLeftAt = appRef.project?.undoStack.at(-1);
  });
  new ResizeObserver(() => { if (dialogEl.open) { resizeCanvas(); redrawCanvas(); } }).observe(dialogEl.querySelector('#gzCanvasWrap'));
  app.on?.('project-closing', resetGangZoneHistory);
  initRadarDrawing({
    app, dialogEl, worldToCanvas, canvasToWorld, redraw: () => redrawCanvas(), viewCenter: viewCenterWorld,
    existing: () => (appRef.project?.gangZones || []).length, create: addDrawingZones,
  });
}

// The zones of a radar drawing: one group, one step of the undo history, all of them selected
function addDrawingZones(zones, label) {
  if (!appRef.project.gangZones) appRef.project.gangZones = [];
  const all = appRef.project.gangZones;
  const used = new Set(all.map(z => z.group?.name).filter(Boolean));
  let n = 1;
  while ([...used].some(g => g === tr('Desenho {0}', n) || g.startsWith(tr('Desenho {0}', n) + ':'))) n++;
  const base = tr('Desenho {0}', n);
  const group = { id: newGroupId(), name: (label ? `${base}: ${label}` : base).slice(0, 60) };
  gzPushUndo();
  const made = zones.map((z, k) => makeGangZone({ name: `${base} #${k + 1}`, minx: z.minx, miny: z.miny, maxx: z.maxx, maxy: z.maxy, color: z.color, group }));
  all.push(...made);
  appRef.project.modified = true;
  openGroups.add(group.id);
  setSelection(new Set(made.map(z => z.uid)));
  appRef.editor?.syncAll();
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
  toast(tr('GangZones criadas: {0}, no grupo "{1}" (Ctrl+Z desfaz tudo)', made.length, group.name), 'ok');
}

function setupDialogEvents() {
  const closeBtn = dialogEl.querySelector('.modal-close');
  if (closeBtn) closeBtn.onclick = () => closeGangZoneDialog();

  const doneBtn = dialogEl.querySelector('#gzBtnDone');
  if (doneBtn) doneBtn.onclick = () => closeGangZoneDialog();

  const addBtn = dialogEl.querySelector('#gzBtnAdd');
  if (addBtn) {
    addBtn.onclick = () => {
      createNewZoneAtCenter();
    };
  }

  const copyPwnBtn = dialogEl.querySelector('#gzBtnCopyPwn');
  if (copyPwnBtn) {
    copyPwnBtn.onclick = () => {
      copyAllGangZonesPawn();
    };
  }

  const zoomInBtn = dialogEl.querySelector('#gzZoomIn');
  if (zoomInBtn) {
    zoomInBtn.onclick = () => {
      view.zoom = Math.min(8.0, view.zoom * 1.3);
      redrawCanvas();
    };
  }

  const zoomOutBtn = dialogEl.querySelector('#gzZoomOut');
  if (zoomOutBtn) {
    zoomOutBtn.onclick = () => {
      view.zoom = Math.max(0.3, view.zoom / 1.3);
      redrawCanvas();
    };
  }

  const resetViewBtn = dialogEl.querySelector('#gzResetView');
  if (resetViewBtn) {
    resetViewBtn.onclick = () => {
      fitMapToView();
      redrawCanvas();
    };
  }

  // Selected zone inputs
  const nameInput = dialogEl.querySelector('#gzName');
  // One undo step for each name typed or color dragged, taken before the first change (it was taken after, or never)
  let nameTyping = false, colorTyping = false;
  if (nameInput) {
    nameInput.oninput = (e) => {
      const zones = selectedZones();
      if (!zones.length) return;
      if (!nameTyping) { gzPushUndo(); nameTyping = true; }
      for (const z of zones) { z.name = e.target.value; z.comment = e.target.value; }
      appRef.project.modified = true;
      updateSidebarList();
      redrawCanvas();
      appRef.editor?.syncAll();
    };
    nameInput.onchange = (e) => {
      const zones = selectedZones();
      nameTyping = false;
      if (!zones.length) return;
      for (const z of zones) { z.name = e.target.value.trim(); z.comment = e.target.value.trim(); }
      appRef.project.modified = true;
      updateSidebarList();
    };
    nameInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        nameInput.blur();
      }
    };
  }

  const minXInput = dialogEl.querySelector('#gzMinX');
  const minYInput = dialogEl.querySelector('#gzMinY');
  const maxXInput = dialogEl.querySelector('#gzMaxX');
  const maxYInput = dialogEl.querySelector('#gzMaxY');

  [minXInput, minYInput, maxXInput, maxYInput].forEach(inp => {
    if (!inp) return;
    inp.onchange = () => {
      if (isMulti()) {
        // Only the field changed goes to all the zones (the others may be empty because they differ)
        const v = parseFloat(inp.value);
        const key = { gzMinX: 'minx', gzMinY: 'miny', gzMaxX: 'maxx', gzMaxY: 'maxy' }[inp.id];
        if (!Number.isFinite(v) || !key) { updateSidebarFields(); return; }
        gzPushUndo();
        for (const z of selectedZones()) {
          z[key] = v;
          if (z.minx > z.maxx) [z.minx, z.maxx] = [z.maxx, z.minx];
          if (z.miny > z.maxy) [z.miny, z.maxy] = [z.maxy, z.miny];
        }
        appRef.project.modified = true;
        appRef.editor?.syncAll();
        updateSidebarFields();
        redrawCanvas();
        return;
      }
      const z = getSelectedZone();
      if (!z) return;
      gzPushUndo();
      // (an emptied field keeps the value it had)
      const num = (el, old) => (el.value.trim() === '' || !Number.isFinite(+el.value) ? old : +el.value);
      const x0 = num(minXInput, z.minx), x1 = num(maxXInput, z.maxx), y0 = num(minYInput, z.miny), y1 = num(maxYInput, z.maxy);
      z.minx = Math.min(x0, x1);
      z.maxx = Math.max(x0, x1);
      z.miny = Math.min(y0, y1);
      z.maxy = Math.max(y0, y1);
      appRef.project.modified = true;
      appRef.editor?.syncAll();
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
    };
  });

  const colorInput = dialogEl.querySelector('#gzColor');
  const alphaSlider = dialogEl.querySelector('#gzAlpha');
  const alphaVal = dialogEl.querySelector('#gzAlphaVal');
  const hexInput = dialogEl.querySelector('#gzHexInput');

  // The color picker changes only the color and the slider only the opacity, so each zone keeps the other part
  const onColorChange = (e) => {
    const zones = selectedZones();
    if (!zones.length) return;
    const a = +alphaSlider.value / 100;
    if (alphaVal) alphaVal.textContent = `${Math.round(a * 100)}%`;
    if (!colorTyping) { gzPushUndo(); colorTyping = true; }
    const byAlpha = e?.target === alphaSlider;
    for (const z of zones) {
      const cur = gzColorToHexAndAlpha(z.color);
      z.color = hexAndAlphaToGzColor(byAlpha ? cur.hex : colorInput.value, byAlpha ? a : cur.alpha);
    }
    if (hexInput) {
      const shared = sharedValue(zones, z => Number(z.color) >>> 0);
      hexInput.value = shared === null ? '' : '0x' + shared.toString(16).toUpperCase().padStart(8, '0');
    }
    appRef.editor?.syncAll();
    redrawCanvas();
    updateSidebarList();
    if (zones.length > 1) updateSidebarFields();
  };

  if (colorInput) {
    colorInput.oninput = onColorChange;
    colorInput.onchange = () => { colorTyping = false; };
    // Cancelling the picker: each zone gets back the color it had (with several zones the field has only one of them)
    let colors = null;
    colorInput.addEventListener('color-open', () => { colors = selectedZones().map(z => [z, z.color]); });
    colorInput.addEventListener('color-cancel', (e) => {
      if (!colors) return;
      e.preventDefault();
      for (const [z, c] of colors) z.color = c;
      colorTyping = false;
      appRef.editor?.syncAll();
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
    });
  }
  if (alphaSlider) { alphaSlider.oninput = onColorChange; alphaSlider.onchange = () => { colorTyping = false; }; }

  const onHexChange = () => {
    const zones = selectedZones();
    if (!zones.length || !hexInput) return;
    const curA = (+alphaSlider?.value || 56) / 100;
    const res = parseAndNormalizeHexColor(hexInput.value, curA);
    if (!res) return;
    if (!colorTyping) { gzPushUndo(); colorTyping = true; }
    for (const z of zones) z.color = res.num;
    if (colorInput) colorInput.value = res.rgbHex;
    if (alphaSlider) alphaSlider.value = Math.round(res.alpha * 100);
    if (alphaVal) alphaVal.textContent = `${Math.round(res.alpha * 100)}%`;
    hexInput.value = res.hexPrefixed;
    appRef.editor?.syncAll();
    redrawCanvas();
    updateSidebarList();
    if (zones.length > 1) updateSidebarFields();
  };

  if (hexInput) {
    hexInput.onchange = () => { onHexChange(); colorTyping = false; };
    hexInput.oninput = () => {
      const str = hexInput.value.trim().replace(/^0x/i, '').replace(/^#/i, '');
      if (str.length === 6 || str.length === 8) onHexChange();
    };
  }

  const btnUndo = dialogEl.querySelector('#gzBtnUndo');
  if (btnUndo) {
    btnUndo.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      gzUndo();
    };
  }

  const btnRedo = dialogEl.querySelector('#gzBtnRedo');
  if (btnRedo) {
    btnRedo.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      gzRedo();
    };
  }

  const btnDup = dialogEl.querySelector('#gzBtnDup');
  if (btnDup) {
    btnDup.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedZone();
    };
  }

  const btnDel = dialogEl.querySelector('#gzBtnDelete');
  if (btnDel) {
    btnDel.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteSelectedZone();
    };
  }

  const btnFocus3D = dialogEl.querySelector('#gzBtnFocus3D');
  if (btnFocus3D) {
    btnFocus3D.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      focusSelectedZone();
    };
  }

  dialogEl.addEventListener('keydown', (e) => {
    // with the radar drawing open the other keys would change the zones behind it
    if (radarDrawingOpen() && !keyIs('undo', e) && !keyIs('redo', e)) return;
    const arrow = !e.ctrlKey && !e.metaKey && arrowStep(e);
    if (arrow) {
      const targets = selectedZones();
      if (!targets.length || (!arrow.dx && !arrow.dy)) return;
      if (arrow.first) gzPushUndo();
      const round = (v) => Math.round(v * 10) / 10;
      for (const z of targets) {
        z.minx = round(z.minx + arrow.dx); z.maxx = round(z.maxx + arrow.dx);
        z.miny = round(z.miny - arrow.dy); z.maxy = round(z.maxy - arrow.dy);
      }
      appRef.project.modified = true;
      appRef.editor?.syncAll();
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }
    // undo, redo, duplicate and delete: the same keys as on the map (Shortcuts window)
    if (keyIs('undo', e)) {
      e.preventDefault();
      e.stopPropagation();
      withFieldDone(gzUndo);
      return;
    }
    if (keyIs('redo', e)) {
      e.preventDefault();
      e.stopPropagation();
      withFieldDone(gzRedo);
      return;
    }
    if (keyIs('sel.duplicate', e)) {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedZone();
      return;
    }
    if (keyIs('sel.delete', e)) {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
      e.preventDefault();
      e.stopPropagation();
      deleteSelectedZone();
    }
  });
}

function setupCanvasEvents() {
  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    const newZoom = Math.max(0.2, Math.min(10.0, view.zoom * zoomFactor));

    // Zoom centered on the mouse position
    view.panX = mx - (mx - view.panX) * (newZoom / view.zoom);
    view.panY = my - (my - view.panY) * (newZoom / view.zoom);
    view.zoom = newZoom;

    redrawCanvas();
  });

  canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

  // Double click on a zone of a group: only that zone
  canvasEl.addEventListener('dblclick', (e) => {
    if (e.button !== 0 || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || radarDrawingOpen()) return;
    const rect = canvasEl.getBoundingClientRect();
    const w = canvasToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const z = findZoneAtWorld(w.x, w.y);
    if (!z?.group) return;
    setSelection(new Set([z.uid]));
    updateSidebarFields();
    updateSidebarList();
    redrawCanvas();
  });

  canvasEl.addEventListener('mousedown', (e) => {
    const rect = canvasEl.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const w = canvasToWorld(cx, cy);

    // Right button (2), middle button (1) or Alt = Pan / Move map (Shift/Ctrl+click selects several zones)
    if (e.button === 2 || e.button === 1 || e.altKey) {
      isPanning = true;
      panStart = { x: e.clientX - view.panX, y: e.clientY - view.panY };
      canvasEl.style.cursor = 'grabbing';
      return;
    }

    if (e.button === 0) {
      gzPushUndo();
      dragStartSnapshot = gzSnapshot();
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      const groupDrag = (zone) => ({
        zone, handle: 'move', startX: w.x, startY: w.y,
        group: selectedZones().map(z => ({ z, minx: z.minx, miny: z.miny, maxx: z.maxx, maxy: z.maxy })),
      });

      // Several zones selected: the frame around them moves them (anywhere inside it, except on a zone that is not
      // selected) and its handles resize all of them (the corners keep the proportion)
      const sb = !additive && selectionBounds();
      if (sb) {
        const hit = frameHit(worldToCanvas(sb.minx, sb.maxy), worldToCanvas(sb.maxx, sb.miny), cx, cy, true);
        if (hit && hit !== 'move') {
          isDraggingHandle = { ...groupDrag(null), handle: hit, scale: sb };
          return;
        }
        const under = hit && findZoneAtWorld(w.x, w.y);
        if (hit && (!under || multiUids.has(under.uid))) {
          isDraggingHandle = groupDrag(under);
          return;
        }
      }

      // Checks for a click on the selected zone's resize handles
      const selZone = getSelectedZone();
      if (selZone) {
        const handle = getHandleAtPos(selZone, cx, cy);
        if (handle) {
          isDraggingHandle = {
            zone: selZone,
            handle,
            startX: w.x,
            startY: w.y,
            origMinX: selZone.minx,
            origMinY: selZone.miny,
            origMaxX: selZone.maxx,
            origMaxY: selZone.maxy,
          };
          return;
        }
      }

      // Checks whether the click was inside any existing zone to select it
      const clickedZone = findZoneAtWorld(w.x, w.y);
      if (additive) {
        // Shift/Ctrl on empty ground does nothing (no accidental new zone)
        if (!clickedZone) return;
        toggleZoneSelection(clickedZone.uid);
        if (isMulti() && multiUids.has(clickedZone.uid)) isDraggingHandle = groupDrag(clickedZone);
        updateSidebarFields();
        updateSidebarList();
        redrawCanvas();
        return;
      }
      if (clickedZone) {
        // Plain click on a zone that is part of the multi-selection keeps it and drags them all
        if (isMulti() && multiUids.has(clickedZone.uid)) {
          isDraggingHandle = groupDrag(clickedZone);
          return;
        }
        // A zone of a group (a radar drawing) brings the whole group, ready to be dragged; a double click picks one zone
        const gid = clickedZone.group?.id;
        const members = gid ? (appRef.project.gangZones || []).filter(z => z.group?.id === gid) : [];
        if (members.length > 1) {
          setSelection(new Set(members.map(z => z.uid)));
          isDraggingHandle = groupDrag(clickedZone);
          updateSidebarFields();
          updateSidebarList();
          redrawCanvas();
          return;
        }
        setSelection(new Set([clickedZone.uid]));
        isDraggingHandle = {
          zone: clickedZone,
          handle: 'move',
          startX: w.x,
          startY: w.y,
          origMinX: clickedZone.minx,
          origMinY: clickedZone.miny,
          origMaxX: clickedZone.maxx,
          origMaxY: clickedZone.maxy,
        };
        updateSidebarFields();
        updateSidebarList();
        redrawCanvas();
        return;
      }

      // Starts creating a new zone by dragging (not with several zones selected)
      if (isMulti()) { toast('Indisponível com vários itens selecionados', 'info'); return; }
      const snapEnabled = isSnapActive();
      let startPt = { x: w.x, y: w.y };
      if (snapEnabled) {
        startPt = snapPoint(startPt.x, startPt.y, appRef.project.gangZones || []);
      }

      isDrawing = {
        startX: startPt.x,
        startY: startPt.y,
        curX: startPt.x,
        curY: startPt.y,
      };
      redrawCanvas();
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!dialogEl || !dialogEl.classList.contains('open')) return;
    const rect = canvasEl.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const w = canvasToWorld(cx, cy);

    // Updates the coordinates HUD
    const hudCoords = dialogEl.querySelector('#gzHudCoords');
    if (hudCoords) {
      hudCoords.textContent = `X: ${w.x.toFixed(1)} | Y: ${w.y.toFixed(1)}`;
    }

    if (isPanning) {
      view.panX = e.clientX - panStart.x;
      view.panY = e.clientY - panStart.y;
      redrawCanvas();
      return;
    }

    if (isDraggingHandle) {
      const dx = w.x - isDraggingHandle.startX;
      const dy = w.y - isDraggingHandle.startY;
      const z = isDraggingHandle.zone;
      const snap = isSnapActive();
      activeSnapLines = [];

      if (isDraggingHandle.scale) {
        // the opposite side (or corner) stays where it is; the zones keep their places inside the frame
        const B = isDraggingHandle.scale, h = isDraggingHandle.handle;
        const W = Math.max(0.01, B.maxx - B.minx), Ht = Math.max(0.01, B.maxy - B.miny);
        const ax = h.includes('w') ? B.maxx : B.minx, ay = h.includes('n') ? B.miny : B.maxy;
        let kx = h.includes('e') ? (w.x - ax) / W : h.includes('w') ? (ax - w.x) / W : 1;
        let ky = h.includes('n') ? (w.y - ay) / Ht : h.includes('s') ? (ay - w.y) / Ht : 1;
        if (h.length === 2) kx = ky = Math.max(kx, ky);
        kx = Math.max(kx, 10 / W); ky = Math.max(ky, 10 / Ht);   // at least 10 m
        const r2 = (v) => Math.round(v * 100) / 100;
        for (const g of isDraggingHandle.group) {
          g.z.minx = r2(ax + (g.minx - ax) * kx); g.z.maxx = r2(ax + (g.maxx - ax) * kx);
          g.z.miny = r2(ay + (g.miny - ay) * ky); g.z.maxy = r2(ay + (g.maxy - ay) * ky);
        }
      } else if (isDraggingHandle.group) {
        const mx = Math.round(dx), my = Math.round(dy);
        for (const g of isDraggingHandle.group) {
          g.z.minx = g.minx + mx; g.z.maxx = g.maxx + mx;
          g.z.miny = g.miny + my; g.z.maxy = g.maxy + my;
        }
      } else if (isDraggingHandle.handle === 'move') {
        const wLen = isDraggingHandle.origMaxX - isDraggingHandle.origMinX;
        const hLen = isDraggingHandle.origMaxY - isDraggingHandle.origMinY;
        let newMinX = isDraggingHandle.origMinX + dx;
        let newMinY = isDraggingHandle.origMinY + dy;
        let newMaxX = newMinX + wLen;
        let newMaxY = newMinY + hLen;

        if (snap) {
          const snapped = snapGangZoneEdges({ uid: z.uid, minx: newMinX, miny: newMinY, maxx: newMaxX, maxy: newMaxY }, appRef.project.gangZones, 25.0, true);
          newMinX = snapped.minx;
          newMinY = snapped.miny;
          newMaxX = snapped.maxx;
          newMaxY = snapped.maxy;
          activeSnapLines = snapped.snapLines || [];
        } else {
          activeSnapLines = [];
        }

        z.minx = Math.round(newMinX);
        z.miny = Math.round(newMinY);
        z.maxx = Math.round(newMaxX);
        z.maxy = Math.round(newMaxY);
      } else {
        // Resizing by handle
        let minx = isDraggingHandle.origMinX;
        let miny = isDraggingHandle.origMinY;
        let maxx = isDraggingHandle.origMaxX;
        let maxy = isDraggingHandle.origMaxY;

        if (isDraggingHandle.handle.includes('w')) minx += dx;
        if (isDraggingHandle.handle.includes('e')) maxx += dx;
        if (isDraggingHandle.handle.includes('s')) miny += dy;
        if (isDraggingHandle.handle.includes('n')) maxy += dy;

        if (snap) {
          const snapped = snapGangZoneEdges({ uid: z.uid, minx, miny, maxx, maxy }, appRef.project.gangZones, 25.0, false);
          minx = snapped.minx;
          miny = snapped.miny;
          maxx = snapped.maxx;
          maxy = snapped.maxy;
          activeSnapLines = snapped.snapLines || [];
        } else {
          activeSnapLines = [];
        }

        z.minx = Math.round(Math.min(minx, maxx));
        z.maxx = Math.round(Math.max(minx, maxx));
        z.miny = Math.round(Math.min(miny, maxy));
        z.maxy = Math.round(Math.max(miny, maxy));
      }

      updateSidebarFields();
      appRef.editor?.syncAll();
      redrawCanvas();
      return;
    }

    if (isDrawing) {
      let curX = w.x;
      let curY = w.y;
      activeSnapLines = [];

      if (isSnapActive()) {
        const snapped = snapPoint(curX, curY, appRef.project.gangZones || []);
        curX = snapped.x;
        curY = snapped.y;
      }

      isDrawing.curX = curX;
      isDrawing.curY = curY;
      redrawCanvas();
      return;
    }

    // Updates the cursor dynamically according to hover over handles, edges or the zone center
    if (!isPanning && !isDraggingHandle && !isDrawing) {
      const selZone = getSelectedZone();
      let cursorSet = false;
      const sb = selectionBounds();
      if (sb) {
        const hit = frameHit(worldToCanvas(sb.minx, sb.maxy), worldToCanvas(sb.maxx, sb.miny), cx, cy, true);
        const under = hit === 'move' && findZoneAtWorld(w.x, w.y);
        if (hit && (hit !== 'move' || !under || multiUids.has(under.uid))) {
          canvasEl.style.cursor = frameCursor(hit);
          cursorSet = true;
        }
      }
      if (selZone) {
        const h = getHandleAtPos(selZone, cx, cy);
        if (h) {
          canvasEl.style.cursor = cursorForHandle(h);
          cursorSet = true;
        }
      }
      if (!cursorSet) {
        const hoverZ = findZoneAtWorld(w.x, w.y);
        if (hoverZ) {
          const h = getHandleAtPos(hoverZ, cx, cy);
          canvasEl.style.cursor = h ? cursorForHandle(h) : 'move';
        } else {
          canvasEl.style.cursor = 'crosshair';
        }
      }
    }
  });

  window.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false;
      canvasEl.style.cursor = 'crosshair';
    }

    if (isDraggingHandle) {
      isDraggingHandle = null;
      activeSnapLines = [];
      const current = gzSnapshot();
      if (dragStartSnapshot && dragStartSnapshot !== current) {
        gzPushUndoSnapshot(dragStartSnapshot);
        appRef.project.modified = true;
      }
      redrawCanvas();
    }

    if (isDrawing) {
      const minx = Math.round(Math.min(isDrawing.startX, isDrawing.curX));
      const maxx = Math.round(Math.max(isDrawing.startX, isDrawing.curX));
      const miny = Math.round(Math.min(isDrawing.startY, isDrawing.curY));
      const maxy = Math.round(Math.max(isDrawing.startY, isDrawing.curY));
      isDrawing = null;
      activeSnapLines = [];

      // Only creates it if it has a relevant minimum size (e.g. >= 15 units)
      if ((maxx - minx) >= 15 && (maxy - miny) >= 15) {
        if (!appRef.project.gangZones) appRef.project.gangZones = [];
        if (dragStartSnapshot) gzPushUndoSnapshot(dragStartSnapshot);
        const count = appRef.project.gangZones.length + 1;
        const newZ = makeGangZone({
          name: tr('Zona {0}', count),
          comment: tr('Zona {0}', count),
          minx, miny, maxx, maxy,
          color: 0x33AA3390, // Translucent Grove Street green by default
        });
        appRef.project.gangZones.push(newZ);
        appRef.project.modified = true;
        setSelection(new Set([newZ.uid]));
        appRef.editor?.syncAll();
        updateSidebarFields();
        updateSidebarList();
      }
      redrawCanvas();
    }
  });
}

function isSnapActive() {
  const chk = dialogEl.querySelector('#gzChkSnap');
  return chk ? chk.checked : true;
}

function snapPoint(x, y, zones, threshold = 30.0) {
  let bestX = x, bestY = y;
  let minDiffX = threshold, minDiffY = threshold;

  for (const z of zones) {
    if ((selectedUid && z.uid === selectedUid) || multiUids.has(z.uid)) continue;
    // Testa minx e maxx
    for (const testX of [z.minx, z.maxx]) {
      const diffX = Math.abs(x - testX);
      if (diffX < minDiffX) {
        minDiffX = diffX;
        bestX = testX;
        activeSnapLines.push({ type: 'x', val: testX });
      }
    }
    // Testa miny e maxy
    for (const testY of [z.miny, z.maxy]) {
      const diffY = Math.abs(y - testY);
      if (diffY < minDiffY) {
        minDiffY = diffY;
        bestY = testY;
        activeSnapLines.push({ type: 'y', val: testY });
      }
    }
  }

  return { x: bestX, y: bestY };
}

// The rectangle around the zones of a selection of several, or null
function selectionBounds() {
  if (!isMulti() || radarDrawingOpen()) return null;
  const zs = selectedZones();
  if (zs.length < 2) return null;
  const b = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
  for (const z of zs) {
    if (z.minx < b.minx) b.minx = z.minx; if (z.miny < b.miny) b.miny = z.miny;
    if (z.maxx > b.maxx) b.maxx = z.maxx; if (z.maxy > b.maxy) b.maxy = z.maxy;
  }
  return b;
}

function getSelectedZone() {
  if (!selectedUid || !appRef.project?.gangZones) return null;
  return appRef.project.gangZones.find(z => z.uid === selectedUid);
}

function findZoneAtWorld(wx, wy) {
  const zones = appRef.project?.gangZones || [];
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (wx >= z.minx && wx <= z.maxx && wy >= z.miny && wy <= z.maxy) {
      return z;
    }
  }
  return null;
}

function getZoneCanvasBounds(z) {
  const pTL = worldToCanvas(z.minx, z.maxy);
  const pBR = worldToCanvas(z.maxx, z.miny);
  const left = Math.min(pTL.x, pBR.x);
  const right = Math.max(pTL.x, pBR.x);
  const top = Math.min(pTL.y, pBR.y);
  const bottom = Math.max(pTL.y, pBR.y);
  return { left, right, top, bottom };
}

function getHandleAtPos(z, cx, cy) {
  const { left, right, top, bottom } = getZoneCanvasBounds(z);
  const tol = 8;

  // 1. Zone corners
  if (Math.hypot(cx - left, cy - top) <= tol) return 'nw';
  if (Math.hypot(cx - right, cy - top) <= tol) return 'ne';
  if (Math.hypot(cx - left, cy - bottom) <= tol) return 'sw';
  if (Math.hypot(cx - right, cy - bottom) <= tol) return 'se';

  // 2. Zone edges (top=n, bottom=s, left=w, right=e)
  if (cx >= left - tol && cx <= right + tol) {
    if (Math.abs(cy - top) <= tol) return 'n';
    if (Math.abs(cy - bottom) <= tol) return 's';
  }
  if (cy >= top - tol && cy <= bottom + tol) {
    if (Math.abs(cx - left) <= tol) return 'w';
    if (Math.abs(cx - right) <= tol) return 'e';
  }

  // 3. Inner area
  if (cx >= left && cx <= right && cy >= top && cy <= bottom) {
    return 'move';
  }
  return null;
}

function cursorForHandle(handle) {
  switch (handle) {
    case 'nw':
    case 'se': return 'nwse-resize';
    case 'ne':
    case 'sw': return 'nesw-resize';
    case 'n':
    case 's': return 'ns-resize';
    case 'e':
    case 'w': return 'ew-resize';
    case 'move': return 'move';
    default: return 'crosshair';
  }
}

export function openGangZoneDialog() {
  if (!dialogEl) return;
  if (!dialogEl.open) dialogEl.showModal();
  dialogEl.classList.add('open');

  // the project got other steps while the window was closed: the old ones would put the zones back as they were before them
  if (gzLeftAt !== appRef.project?.undoStack.at(-1)) { gzUndoStack = []; gzRedoStack = []; }
  updateGzUndoButtons();

  resizeCanvas();

  if (!radarImg) {
    loadRadarMap();
  } else {
    fitMapToView();
    redrawCanvas();
  }

  updateSidebarList();
  updateSidebarFields();
  gzRebase();                  // (a change made outside the window, like undoing on the map, is not a step here)
}

export function closeGangZoneDialog() {
  if (!dialogEl) return;
  closeRadarDrawing();
  if (dialogEl.open) dialogEl.close();
  dialogEl.classList.remove('open');
}

function resizeCanvas() {
  const wrap = dialogEl.querySelector('#gzCanvasWrap');
  if (!wrap || !canvasEl) return;
  const w = wrap.clientWidth || 800;
  const h = wrap.clientHeight || 600;
  canvasEl.width = w;
  canvasEl.height = h;
  view.width = w;
  view.height = h;
}

function fitMapToView() {
  if (!radarImg) return;
  const scaleX = view.width / radarImg.width;
  const scaleY = view.height / radarImg.height;
  view.zoom = Math.min(scaleX, scaleY) * 0.95;
  view.panX = (view.width - radarImg.width * view.zoom) / 2;
  view.panY = (view.height - radarImg.height * view.zoom) / 2;
}

function loadRadarMap() {
  radarImg = new Image();
  let retried = false;
  radarImg.onload = () => {
    imgLoaded = true;
    if (canvasEl) canvasEl.dataset.imgLoaded = 'true';
    fitMapToView();
    redrawCanvas();
  };
  radarImg.onerror = () => {
    if (!retried) {
      retried = true;
      setTimeout(() => {
        if (!imgLoaded && radarImg) {
          radarImg.src = '/api/radarmap';
        }
      }, 300);
      return;
    }
    console.warn('[GangZones] Não foi possível carregar /api/radarmap');
    imgLoaded = false;
    redrawCanvas();
  };
  radarImg.src = '/api/radarmap?v=' + Date.now();
}

function redrawCanvas() {
  if (!ctx || !canvasEl) return;
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

  // Fundo escuro
  ctx.fillStyle = themeVar('--map-bg', '#161922');
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

  // Draws the radar map image
  if (imgLoaded && radarImg) {
    const imgW = radarImg.width * view.zoom;
    const imgH = radarImg.height * view.zoom;
    ctx.drawImage(radarImg, view.panX, view.panY, imgW, imgH);
  } else {
    // Reference grid if the image does not load
    drawFallbackGrid();
  }

  // Draws the outer limits of GTA SA (-3000 to +3000)
  const tl = worldToCanvas(WORLD_MIN, WORLD_MAX);
  const br = worldToCanvas(WORLD_MAX, WORLD_MIN);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

  // Draws all the project's GangZones
  const zones = appRef.project?.gangZones || [];
  for (const z of zones) {
    drawZone(z, z.uid === selectedUid, multiUids.has(z.uid));
  }
  // The frame of a selection of several zones: drag inside to move, the handles resize
  const sb = selectionBounds();
  if (sb) drawEditFrame(ctx, worldToCanvas(sb.minx, sb.maxy), worldToCanvas(sb.maxx, sb.miny), true);

  // Draws the rectangle being created
  if (isDrawing) {
    const minx = Math.min(isDrawing.startX, isDrawing.curX);
    const maxx = Math.max(isDrawing.startX, isDrawing.curX);
    const miny = Math.min(isDrawing.startY, isDrawing.curY);
    const maxy = Math.max(isDrawing.startY, isDrawing.curY);

    const c1 = worldToCanvas(minx, maxy);
    const c2 = worldToCanvas(maxx, miny);
    const w = c2.x - c1.x;
    const h = c2.y - c1.y;

    ctx.fillStyle = 'rgba(51, 170, 51, 0.4)';
    ctx.fillRect(c1.x, c1.y, w, h);
    ctx.strokeStyle = '#33FF33';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(c1.x, c1.y, w, h);
    ctx.setLineDash([]);
  }

  // Preview of a radar drawing, before it becomes zones
  drawRadarPreview(ctx);

  // Draws the magnetic guide lines (snap)
  if (activeSnapLines.length > 0) {
    ctx.strokeStyle = '#00FFFF';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const snap of activeSnapLines) {
      ctx.beginPath();
      if (snap.type === 'x') {
        const pt = worldToCanvas(snap.val, 0);
        ctx.moveTo(pt.x, 0);
        ctx.lineTo(pt.x, canvasEl.height);
      } else {
        const pt = worldToCanvas(0, snap.val);
        ctx.moveTo(0, pt.y);
        ctx.lineTo(canvasEl.width, pt.y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

function drawZone(z, isSelected, inMulti = false) {
  const cTopLeft = worldToCanvas(z.minx, z.maxy);
  const cBottomRight = worldToCanvas(z.maxx, z.miny);
  const w = cBottomRight.x - cTopLeft.x;
  const h = cBottomRight.y - cTopLeft.y;

  // Translucent fill with the GangZone color
  ctx.fillStyle = gzColorToRgba(z.color);
  ctx.fillRect(cTopLeft.x, cTopLeft.y, w, h);

  // Borda
  ctx.strokeStyle = (isSelected || inMulti) ? '#FFFFFF' : 'rgba(0, 0, 0, 0.6)';
  ctx.lineWidth = (isSelected || inMulti) ? 2.5 : 1;
  ctx.strokeRect(cTopLeft.x, cTopLeft.y, w, h);

  // Zone name at the center
  if (w > 30 && h > 18) {
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#000000';
    ctx.shadowBlur = 4;
    ctx.fillText(z.name || 'GangZone', cTopLeft.x + w / 2, cTopLeft.y + h / 2);
    ctx.shadowBlur = 0;
  }

  // Resize handles at the corners for the selected zone
  if (isSelected) {
    const handleSize = 7;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0066FF';
    ctx.lineWidth = 1.5;

    const corners = [
      { x: cTopLeft.x, y: cTopLeft.y },
      { x: cBottomRight.x, y: cTopLeft.y },
      { x: cTopLeft.x, y: cBottomRight.y },
      { x: cBottomRight.x, y: cBottomRight.y },
    ];
    for (const c of corners) {
      ctx.fillRect(c.x - handleSize / 2, c.y - handleSize / 2, handleSize, handleSize);
      ctx.strokeRect(c.x - handleSize / 2, c.y - handleSize / 2, handleSize, handleSize);
    }
  }
}

function drawFallbackGrid() {
  const step = 500;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;

  for (let wx = WORLD_MIN; wx <= WORLD_MAX; wx += step) {
    const p1 = worldToCanvas(wx, WORLD_MIN);
    const p2 = worldToCanvas(wx, WORLD_MAX);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  for (let wy = WORLD_MIN; wy <= WORLD_MAX; wy += step) {
    const p1 = worldToCanvas(WORLD_MIN, wy);
    const p2 = worldToCanvas(WORLD_MAX, wy);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
}

function updateSidebarList() {
  const listEl = dialogEl.querySelector('#gzList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const zones = appRef.project?.gangZones || [];
  const countEl = dialogEl.querySelector('#gzCount');
  if (countEl) {
    countEl.textContent = `${zones.length} / ${MAX_GANG_ZONES}`;
    countEl.classList.toggle('over', zones.length > MAX_GANG_ZONES);
    countEl.title = tr('GangZones do projeto e o limite de GangZoneCreate no SA-MP e no open.mp');
  }
  if (!zones.length) {
    listEl.innerHTML = '<div style="color:var(--paper-dim); font-size:12px; padding:12px; text-align:center;">Nenhuma GangZone criada.<br>Arraste no mapa para criar.</div>';
    return;
  }

  const shownGroups = new Set();
  for (const z of zones) {
    // The zones of a group (a radar drawing) are one line: a click selects all of them, the arrow lists them
    const gid = z.group?.id;
    if (gid && !shownGroups.has(gid)) {
      shownGroups.add(gid);
      const members = zones.filter(o => o.group?.id === gid);
      const sel = members.every(o => o.uid === selectedUid || multiUids.has(o.uid));
      const head = document.createElement('div');
      head.className = 'gz-list-item gz-group-row' + (sel ? ' selected' : '');
      const { hex, alpha } = gzColorToHexAndAlpha(z.color);
      head.innerHTML = `
        <button type="button" class="gz-group-toggle" title="${esc(tr('Mostrar ou esconder as zonas do grupo'))}">${openGroups.has(gid) ? '▾' : '▸'}</button>
        <div class="gz-badge" style="background:${hex}; opacity:${alpha};"></div>
        <div class="gz-info">
          <span class="gz-title" translate="no">${esc(z.group.name || tr('Grupo'))}</span>
          <span class="gz-sub">${esc(tr('Zonas: {0}', members.length))}</span>
        </div>
      `;
      head.querySelector('.gz-group-toggle').onclick = (e) => {
        e.stopPropagation();
        if (openGroups.has(gid)) openGroups.delete(gid); else openGroups.add(gid);
        updateSidebarList();
      };
      head.onclick = (e) => {
        const cur = isMulti() ? new Set(multiUids) : new Set(selectedUid ? [selectedUid] : []);
        if (e.shiftKey || e.ctrlKey || e.metaKey) { for (const o of members) { if (sel) cur.delete(o.uid); else cur.add(o.uid); } setSelection(cur); }
        else setSelection(new Set(members.map(o => o.uid)));
        updateSidebarFields();
        updateSidebarList();
        redrawCanvas();
      };
      listEl.appendChild(head);
    }
    if (gid && !openGroups.has(gid)) continue;
    const item = document.createElement('div');
    item.className = 'gz-list-item' + (gid ? ' gz-in-group' : '') + ((z.uid === selectedUid || multiUids.has(z.uid)) ? ' selected' : '');
    const { hex, alpha } = gzColorToHexAndAlpha(z.color);

    item.innerHTML = `
      <div class="gz-badge" style="background:${hex}; opacity:${alpha};"></div>
      <div class="gz-info">
        <span class="gz-title" translate="no">${esc(z.name || 'GangZone')}</span>
        <span class="gz-sub" translate="no">${z.minx}, ${z.miny} → ${z.maxx}, ${z.maxy}</span>
      </div>
    `;

    item.onclick = (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleZoneSelection(z.uid);
      else setSelection(new Set([z.uid]));
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
    };

    listEl.appendChild(item);
  }
}

// Buttons outside the panel that create or change things: locked (with a tooltip) while several are selected
function lockForMulti(ids, multi) {
  for (const id of ids) {
    const el = dialogEl?.querySelector('#' + id);
    if (!el) continue;
    if (multi) {
      if (el.dataset.origTitle === undefined) el.dataset.origTitle = el.title || '';
      el.title = 'Indisponível com vários itens selecionados';
    } else if (el.dataset.origTitle !== undefined) {
      el.title = el.dataset.origTitle;
      delete el.dataset.origTitle;
    }
    el.disabled = multi;
  }
}

function updateSidebarFields() {
  const panel = dialogEl.querySelector('#gzDetailsPanel');
  const z = getSelectedZone();
  // With several zones selected the fields change all of them; only Duplicate and Focus need a single zone
  const multi = isMulti();
  const hint = dialogEl.querySelector('#gzMultiHint');
  if (hint) hint.style.display = multi ? 'block' : 'none';
  lockForMulti(['gzBtnDup', 'gzBtnFocus3D'], multi);
  const zones = multi ? selectedZones() : (z ? [z] : []);
  if (!zones.length) {
    if (panel) panel.style.display = 'none';
    return;
  }
  if (panel) panel.style.display = 'block';

  // A field whose zones differ stays empty with "Different values" in its place
  const diff = tr('Valores diferentes');
  const showField = (el, v) => {
    if (!el) return;
    if (el.dataset.origPh === undefined) el.dataset.origPh = el.getAttribute('placeholder') || '';
    el.value = v === null ? '' : v;
    el.placeholder = v === null ? diff : el.dataset.origPh;
  };
  const mark = (el, mixed) => {
    if (!el) return;
    if (el.dataset.origTitle === undefined) el.dataset.origTitle = el.title || '';
    el.title = mixed ? diff : el.dataset.origTitle;
  };

  showField(dialogEl.querySelector('#gzName'), sharedValue(zones, o => o.name || ''));
  showField(dialogEl.querySelector('#gzMinX'), sharedValue(zones, o => o.minx));
  showField(dialogEl.querySelector('#gzMinY'), sharedValue(zones, o => o.miny));
  showField(dialogEl.querySelector('#gzMaxX'), sharedValue(zones, o => o.maxx));
  showField(dialogEl.querySelector('#gzMaxY'), sharedValue(zones, o => o.maxy));

  const colorInput = dialogEl.querySelector('#gzColor');
  const alphaSlider = dialogEl.querySelector('#gzAlpha');
  const alphaVal = dialogEl.querySelector('#gzAlphaVal');

  const rgb = sharedValue(zones, o => gzColorToHexAndAlpha(o.color).hex);
  const alpha = sharedValue(zones, o => gzColorToHexAndAlpha(o.color).alpha);
  const first = gzColorToHexAndAlpha(zones[0].color);
  if (colorInput) colorInput.value = rgb ?? first.hex;
  mark(colorInput, rgb === null);
  if (alphaSlider) alphaSlider.value = Math.round((alpha ?? first.alpha) * 100);
  mark(alphaSlider, alpha === null);
  if (alphaVal) alphaVal.textContent = alpha === null ? '—' : `${Math.round(alpha * 100)}%`;
  const color = sharedValue(zones, o => Number(o.color) >>> 0);
  showField(dialogEl.querySelector('#gzHexInput'), color === null ? null : '0x' + color.toString(16).toUpperCase().padStart(8, '0'));

  // Renders the quick color palette
  const presetsEl = dialogEl.querySelector('#gzPresets');
  if (presetsEl && !presetsEl.hasChildNodes()) {
    presetsEl.innerHTML = '';
    for (const p of DEFAULT_GANGZONE_COLORS) {
      const dot = document.createElement('div');
      dot.className = 'gz-preset-dot';
      dot.style.background = p.hex;
      dot.title = p.name;
      dot.onclick = () => {
        const targets = selectedZones();
        if (!targets.length) return;
        gzPushUndo();
        for (const zone of targets) zone.color = p.val;
        updateSidebarFields();
        updateSidebarList();
        appRef.editor?.syncAll();
        redrawCanvas();
      };
      presetsEl.appendChild(dot);
    }
  }
}

const NO_SPACE_MSG = 'Não há mais espaço livre no mapa para novas GangZones. Reduza ou apague alguma zona para abrir espaço.';

// Center of the current radar view, in world coordinates
function viewCenterWorld() {
  const imgW = (radarImg?.width || 1536) * view.zoom;
  const imgH = (radarImg?.height || 1536) * view.zoom;
  if (!imgW || !imgH) return { x: 0, y: 0 };
  const normX = ((canvasEl?.width || 800) / 2 - view.panX) / imgW;
  const normY = ((canvasEl?.height || 600) / 2 - view.panY) / imgH;
  return { x: WORLD_MIN + normX * WORLD_SIZE, y: WORLD_MAX - normY * WORLD_SIZE };
}

function createNewZoneAtCenter() {
  if (!appRef.project.gangZones) appRef.project.gangZones = [];
  // New zone (300 x 300) in the free space nearest to the view center; shrunk if needed
  const spot = findFreeGangZoneSpot(appRef.project.gangZones, { width: 300, height: 300, near: viewCenterWorld() });
  if (!spot) { showAlert(NO_SPACE_MSG, { title: 'Sem espaço para GangZones' }); return; }
  gzPushUndo();
  const count = appRef.project.gangZones.length + 1;
  const newZ = makeGangZone({
    name: tr('Zona {0}', count),
    comment: tr('Zona {0}', count),
    minx: Math.round(spot.minx), miny: Math.round(spot.miny), maxx: Math.round(spot.maxx), maxy: Math.round(spot.maxy),
    color: 0x33AA3390,
  });
  if (spot.scaled) toast('A zona foi reduzida para caber no espaço livre mais próximo', 'info');
  appRef.project.gangZones.push(newZ);
  appRef.project.modified = true;
  setSelection(new Set([newZ.uid]));
  appRef.editor?.syncAll();
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function deleteSelectedZone() {
  const targets = selectedZones();
  if (!targets.length) return;
  gzPushUndo();
  const gone = new Set(targets.map(z => z.uid));
  appRef.project.gangZones = appRef.project.gangZones.filter(z => !gone.has(z.uid));
  appRef.project.modified = true;
  setSelection(new Set());
  appRef.editor?.syncAll();
  toast(targets.length > 1 ? `${targets.length} GangZones excluídas` : 'GangZone excluída', 'info');
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
  gzPushUndo();                // (a step at once: the map and its selection let go of the deleted zones now)
}

function focusSelectedZone() {
  const z = getSelectedZone();
  if (!z) return;
  const cx = (z.minx + z.maxx) / 2;
  const cy = (z.miny + z.maxy) / 2;

  // Centers the gangzone in the radar's 2D view
  const normX = (cx - WORLD_MIN) / WORLD_SIZE;
  const normY = (WORLD_MAX - cy) / WORLD_SIZE;
  const imgW = (radarImg?.width || 1536) * view.zoom;
  const imgH = (radarImg?.height || 1536) * view.zoom;
  view.panX = (canvasEl?.width || 800) / 2 - normX * imgW;
  view.panY = (canvasEl?.height || 600) / 2 - normY * imgH;
  redrawCanvas();

  toast(`Visão centralizada na GangZone "${z.name || 'Zona'}"`, 'ok');
}

function duplicateSelectedZone() {
  const z = getSelectedZone();
  if (!z) return;
  const allZones = appRef.project?.gangZones || [];
  const origin = { minx: Math.min(z.minx, z.maxx), maxx: Math.max(z.minx, z.maxx), miny: Math.min(z.miny, z.maxy), maxy: Math.max(z.miny, z.maxy) };
  const w = (origin.maxx - origin.minx) || 100;
  const h = (origin.maxy - origin.miny) || 100;
  // Placed against a free side of the original; with no free side, the nearest free space (shrunk if needed)
  const spot = findFreeGangZoneSpot(allZones, { width: w, height: h, origin, near: { x: (origin.minx + origin.maxx) / 2, y: (origin.miny + origin.maxy) / 2 } });
  if (!spot) { showAlert(NO_SPACE_MSG, { title: 'Sem espaço para GangZones' }); return; }
  gzPushUndo();
  const dupName = getNextGangZoneName(z.name || z.comment, allZones);
  const newZ = makeGangZone({
    name: dupName,
    comment: dupName,
    minx: Math.round(spot.minx),
    miny: Math.round(spot.miny),
    maxx: Math.round(spot.maxx),
    maxy: Math.round(spot.maxy),
    color: z.color ?? 0x33AA3390,
  });

  if (!appRef.project.gangZones) appRef.project.gangZones = [];
  appRef.project.gangZones.push(newZ);
  appRef.project.modified = true;
  setSelection(new Set([newZ.uid]));
  appRef.editor?.syncAll();
  toast(spot.scaled ? 'GangZone duplicada e reduzida para caber no espaço livre mais próximo' : 'GangZone duplicada encostada no espaço livre mais próximo', 'ok');
  updateSidebarFields();
  updateSidebarList();
  redrawCanvas();
}

function copyAllGangZonesPawn() {
  const zones = appRef.project?.gangZones || [];
  if (!zones.length) {
    toast('Nenhuma GangZone para copiar', 'info');
    return;
  }
  const lines = ['// GangZones geradas pelo SA Map Studio', 'new gangzoneid;'];
  // A Pawn float: 100 -> 100.0, 100.5 stays 100.5 (adding ".0" to it gave 100.5.0, which does not compile)
  const pf = (v) => { const s = String(Math.round((Number(v) || 0) * 10000) / 10000); return /[.e]/.test(s) ? s : s + '.0'; };
  for (const z of zones) {
    const cHex = '0x' + (Number(z.color) >>> 0).toString(16).toUpperCase().padStart(8, '0');
    const minx = Math.min(+z.minx || 0, +z.maxx || 0), maxx = Math.max(+z.minx || 0, +z.maxx || 0);
    const miny = Math.min(+z.miny || 0, +z.maxy || 0), maxy = Math.max(+z.miny || 0, +z.maxy || 0);
    lines.push(`gangzoneid = GangZoneCreate(${pf(minx)}, ${pf(miny)}, ${pf(maxx)}, ${pf(maxy)}); // ${String(z.name || 'GangZone').replace(/[\r\n]+/g, ' ')}`);
    lines.push(`GangZoneShowForAll(gangzoneid, ${cHex});`);
  }
  const text = lines.join('\n');
  copyText(text).then(() => toast(plural(zones.length, 'GangZone copiada em formato Pawn.', 'GangZones copiadas em formato Pawn.'), 'ok'));
}
