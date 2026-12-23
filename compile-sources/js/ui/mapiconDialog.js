// SPDX-License-Identifier: MPL-2.0
// 2D visual MapIcon editor (similar to the GangZone one) + Visual MapIcon List Window (IDs 0 to 63)
import { MAP_ICONS, getMapIconInfo, getMapIconUrl, getNextMapIconName } from '../world/mapicons.js';
import { makeMapIcon, nextMapIconSlot, mapIconSlots } from '../editor/project.js';
import { app, esc, toast, copyText, arrowStep, themeVar, wrapSelect, withFieldDone, plural, watchSize } from './common.js';
import { parseAndNormalizeHexColor } from './gangzoneDialog.js';
import { matches as keyIs } from './keymap.js';
import { t } from './i18n.js';
import { scheduleSave } from './projects.js';

let dialogEl = null;
let canvasEl = null;
let ctx = null;
let radarImg = null;
let imgLoaded = false;
let selectedUid = null;
let isDraggingIcon = null;
let isPanning = false;
let panStart = { x: 0, y: 0 };
let defaultMarkerType = 0;

let miUndoStack = [];
let miRedoStack = [];
let dragStartMiSnapshot = null;
let dragGroup = null; // { startX, startY, items: [{ m, x, y }] } while dragging a multi-selection

function updateMiUndoButtons() {
  const btnU = dialogEl?.querySelector('#miBtnUndo');
  const btnR = dialogEl?.querySelector('#miBtnRedo');
  if (btnU) btnU.disabled = miUndoStack.length === 0;
  if (btnR) btnR.disabled = miRedoStack.length === 0;
}

// Multi-selection: with more than one icon selected, selectedUid is null and the uids live here.
// Only moving and deleting are allowed in that state.
let multiUids = new Set();

function isMulti() { return multiUids.size > 1; }

// The icons that move/delete act on: the whole multi-selection or the single selected icon
function selectedIcons() {
  const list = app.project?.mapIcons || [];
  if (isMulti()) return list.filter(m => multiUids.has(m.uid));
  const m = getSelectedMapIcon();
  return m ? [m] : [];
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

// Shift/Ctrl+click: adds or removes an icon from the selection
function toggleIconSelection(uid) {
  const cur = isMulti() ? new Set(multiUids) : new Set(selectedUid ? [selectedUid] : []);
  if (cur.has(uid)) cur.delete(uid); else cur.add(uid);
  setSelection(cur);
}

function miSnapshot() {
  return JSON.stringify({
    mapIcons: app.project?.mapIcons || [],
    selectedUid,
    multi: [...multiUids]
  });
}

function miRestore(str) {
  const st = JSON.parse(str);
  app.project.mapIcons = st.mapIcons || [];
  miRestoreSelection(st);
}

function miRestoreSelection(st) {
  const ids = new Set(app.project.mapIcons.map(m => m.uid));
  const multi = (st.multi || []).filter(u => ids.has(u));
  if (multi.length > 1) {
    multiUids = new Set(multi);
    selectedUid = null;
  } else {
    multiUids = new Set();
    selectedUid = st.selectedUid;
  }
}

// Called when the whole project is closed: only then does the history start over
export function resetMapIconHistory() {
  miUndoStack = [];
  miRedoStack = [];
  miBase = null;
  selectedUid = null;
  multiUids = new Set();
  updateMiUndoButtons();
}

// Every change is a step: the MapIcons as they were at the last step (miBase) are compared with the MapIcons now, and what differs
// becomes a step (the selection alone does not). It is compared before each change the window knows of (miPushUndo), after each
// click, choice or key of the user while the window is open (miWatch: typing a name is one step until a pause) and before undoing
const MI_UNDO_MAX = 100;
let miBase = null;          // { key, state } of the last step
let miCommitTimer = 0;
const miKey = () => JSON.stringify(app.project?.mapIcons || []);
function miRebase() { miBase = app.project ? { key: miKey(), state: miSnapshot() } : null; }

function miPushUndo() {
  if (!app.project) return;
  const key = miKey();
  if (miBase && miBase.key !== key) {
    // the step is one of the project too: it can be undone on the map after the window closes, and the map, the map list and the
    // panels follow it (a MapIcon deleted here left the selection of the map holding it)
    const op = app.project.recordList('mapIcons', miBase.key, 'Editor de MapIcons');
    miUndoStack.push({ state: miBase.state, op });
    if (miUndoStack.length > MI_UNDO_MAX) miUndoStack.shift();
    miRedoStack = [];
    app.project.modified = true;
    scheduleSave(app.project);
  }
  miBase = { key: miKey(), state: miSnapshot() };
  updateMiUndoButtons();
}
// (a drag compares with the state when it began: the same as the last step, since the press made it a step)
const miPushUndoSnapshot = () => miPushUndo();

function miWatch(e) {
  if (!dialogEl?.open) return;
  const typing = e.type === 'input' || e.type === 'keyup';
  clearTimeout(miCommitTimer);
  miCommitTimer = setTimeout(function commit() {
    if (!dialogEl?.open) return;
    if (isDraggingIcon || isPanning) { miCommitTimer = setTimeout(commit, 300); return; }
    miPushUndo();
  }, typing ? 800 : 30);
}
for (const ev of ['input', 'change', 'click', 'pointerup', 'keyup']) document.addEventListener(ev, miWatch, true);

// Undoing or redoing here is the same step of the project when it is still the last one there; otherwise (the map changed since) the
// MapIcons go back here and that becomes a step of its own
let miLeftAt;                // the last step of the project when the window closed
function miUndo() {
  miPushUndo();
  const step = miUndoStack.pop();
  if (!step) return;
  miRedoStack.push({ state: miSnapshot(), op: miStepBack(step, 'undo') });
  miAfterHistory();
}

function miRedo() {
  miPushUndo();
  const step = miRedoStack.pop();
  if (!step) return;
  miUndoStack.push({ state: miSnapshot(), op: miStepBack(step, 'redo') });
  miAfterHistory();
}

function miStepBack(step, how) {
  const p = app.project, stack = how === 'undo' ? p.undoStack : p.redoStack;
  if (step.op && stack[stack.length - 1] === step.op) {
    p[how]();
    miRestoreSelection(JSON.parse(step.state));
    return step.op;
  }
  const before = JSON.parse(miSnapshot()).mapIcons;
  miRestore(step.state);
  p.recordList('mapIcons', before, 'Editor de MapIcons');
  return null;
}

function miAfterHistory() {
  miRebase();
  app.project.modified = true;
  scheduleSave(app.project);
  app.editor?.syncAll();
  updateSidebarList();
  updateSidebarFields();
  redrawCanvas();
  updateMiUndoButtons();
}

const iconImages = new Map();
function getLoadedIconImage(type) {
  const id = Math.max(0, Math.min(63, Number(type) || 0));
  if (iconImages.has(id)) return iconImages.get(id);
  const img = new Image();
  img.onload = () => redrawCanvas();
  img.src = getMapIconUrl(id);
  iconImages.set(id, img);
  return img;
}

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

export function initMapIconDialog() {
  dialogEl = document.getElementById('dlgMapIcons');
  if (!dialogEl) return;

  canvasEl = dialogEl.querySelector('#miCanvas');
  if (canvasEl) {
    ctx = canvasEl.getContext('2d');
    setupCanvasEvents();
  }

  addSlotField();
  setupDialogEvents();
  setupPickerModalEvents();
  app.on?.('project-closing', resetMapIconHistory);
  // a change still waiting to be compared (typing) becomes a step before the window closes (X, Esc, Done)
  dialogEl.addEventListener('close', () => {
    dialogEl.classList.remove('open');
    miPushUndo();
    miLeftAt = app.project?.undoStack.at(-1);
  });
  watchSize(() => { if (dialogEl.open) { resizeCanvas(); redrawCanvas(); } }, dialogEl.querySelector('#miCanvasWrap'));
}

// The slot of the icon (SetPlayerMapIcon 0 to 99): a field under the style one, and a warning above the list past 100 icons
function addSlotField() {
  const stylePair = dialogEl.querySelector('#miFieldStyle')?.closest('.pair');
  if (stylePair && !dialogEl.querySelector('#miFieldSlot')) {
    const pair = document.createElement('div');
    pair.className = 'pair mp-only';
    pair.style.marginTop = '6px';
    pair.innerHTML = `<label>${esc(t('Slot (0 a 99)'))} <input type="number" id="miFieldSlot" min="0" max="99" step="1"></label>`;
    stylePair.after(pair);
  }
  const list = dialogEl.querySelector('#miList');
  if (list && !dialogEl.querySelector('#miSlotWarn')) {
    const warn = document.createElement('div');
    warn.id = 'miSlotWarn';
    warn.hidden = true;
    warn.style.cssText = 'color:var(--warn, #e0a030); font-size:12px; padding:6px 8px;';
    list.before(warn);
  }
}

function getSelectedMapIcon() {
  if (isMulti()) return null;
  if (!app.project?.mapIcons || !app.project.mapIcons.length) return null;
  return app.project.mapIcons.find(m => m.uid === selectedUid) || null;
}

function findIconAtCanvas(cx, cy) {
  const list = app.project?.mapIcons || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    const pt = worldToCanvas(m.x, m.y);
    if (Math.hypot(cx - pt.x, cy - pt.y) <= 14) {
      return m;
    }
  }
  return null;
}

function setupDialogEvents() {
  const closeBtn = dialogEl.querySelector('.modal-close');
  if (closeBtn) closeBtn.onclick = () => closeMapIconDialog();

  const doneBtn = dialogEl.querySelector('#miBtnDone');
  if (doneBtn) doneBtn.onclick = () => closeMapIconDialog();

  const addBtn = dialogEl.querySelector('#miBtnAdd');
  if (addBtn) {
    addBtn.onclick = () => {
      const pos = app.editor ? app.editor.surfaceAhead(12).point : { x: 0, y: 0, z: 15 };
      miPushUndo();
      const item = makeMapIcon({
        iconid: nextMapIconSlot(app.project.mapIcons || []),
        type: defaultMarkerType,
        x: Math.round(pos.x * 100) / 100,
        y: Math.round(pos.y * 100) / 100,
        z: Math.round(pos.z * 100) / 100,
        color: 0xFF0000FF,
        style: 0,
        comment: t(getMapIconInfo(defaultMarkerType).name),
      });
      if (!app.project.mapIcons) app.project.mapIcons = [];
      app.project.mapIcons.push(item);
      app.project.modified = true;
      setSelection(new Set([item.uid]));
      app.editor?.syncAll();
      updateSidebarList();
      updateSidebarFields();
      redrawCanvas();
      toast('MapIcon adicionado!', 'ok');
    };
  }

  const pickDefaultBtn = dialogEl.querySelector('#miBtnPickDefault');
  if (pickDefaultBtn) {
    pickDefaultBtn.onclick = () => {
      openMapIconPickerModal(defaultMarkerType, (newType) => {
        defaultMarkerType = newType;
        updateDefaultPickerButton();
        const sel = getSelectedMapIcon();
        if (sel) {
          miPushUndo();
          sel.type = newType;
          app.project.modified = true;
          app.editor?.syncAll();
          updateSidebarList();
          updateSidebarFields();
          redrawCanvas();
        }
      });
    };
  }

  const pickSelBtn = dialogEl.querySelector('#miBtnPickSelected');
  if (pickSelBtn) {
    pickSelBtn.onclick = () => {
      const sel = getSelectedMapIcon();
      if (!sel) return;
      openMapIconPickerModal(sel.type ?? 0, (newType) => {
        defaultMarkerType = newType;
        updateDefaultPickerButton();
        miPushUndo();
        sel.type = newType;
        app.project.modified = true;
        app.editor?.syncAll();
        updateSidebarList();
        updateSidebarFields();
        redrawCanvas();
      });
    };
  }

  const copyPwnBtn = dialogEl.querySelector('#miBtnCopyPwn');
  if (copyPwnBtn) {
    copyPwnBtn.onclick = () => copyAllMapIconsPawn();
  }

  const zoomInBtn = dialogEl.querySelector('#miZoomIn');
  if (zoomInBtn) {
    zoomInBtn.onclick = () => {
      view.zoom = Math.min(8.0, view.zoom * 1.3);
      redrawCanvas();
    };
  }

  const zoomOutBtn = dialogEl.querySelector('#miZoomOut');
  if (zoomOutBtn) {
    zoomOutBtn.onclick = () => {
      view.zoom = Math.max(0.3, view.zoom / 1.3);
      redrawCanvas();
    };
  }

  const resetViewBtn = dialogEl.querySelector('#miResetView');
  if (resetViewBtn) {
    resetViewBtn.onclick = () => {
      fitMapToView();
      redrawCanvas();
    };
  }

  const undoBtn = dialogEl.querySelector('#miBtnUndo');
  if (undoBtn) {
    undoBtn.onclick = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      miUndo();
    };
  }

  const redoBtn = dialogEl.querySelector('#miBtnRedo');
  if (redoBtn) {
    redoBtn.onclick = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      miRedo();
    };
  }

  dialogEl.addEventListener('keydown', (e) => {
    if (keyIs('undo', e) || keyIs('redo', e)) {
      e.preventDefault();
      e.stopPropagation();
      withFieldDone(keyIs('undo', e) ? miUndo : miRedo);
      return;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
    const arrow = !e.ctrlKey && !e.metaKey && arrowStep(e);
    if (arrow) {
      const targets = selectedIcons();
      if (!targets.length || (!arrow.dx && !arrow.dy)) return;
      if (arrow.first) miPushUndo();
      const round = (v) => Math.round(v * 10000) / 10000;
      for (const m of targets) {
        m.x = round(m.x + arrow.dx);
        m.y = round(m.y - arrow.dy);
      }
      app.project.modified = true;
      app.editor?.syncAll();
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }
    // undo, redo, delete and duplicate: the same keys as on the map (Shortcuts window)
    if (keyIs('sel.delete', e)) {
      if (!selectedIcons().length) return;
      e.preventDefault();
      e.stopPropagation();
      deleteSelectedMapIcons();
    } else if (keyIs('sel.duplicate', e)) {
      e.preventDefault();
      e.stopPropagation();
      duplicateSelectedMapIcon();
    }
  });

  const bindField = (selId, prop, isInt = false) => {
    const el = dialogEl.querySelector(selId);
    if (!el) return;
    el.onchange = () => {
      const m = getSelectedMapIcon();
      if (!m) return;
      miPushUndo();
      if (prop === 'comment') {
        m.comment = el.value.trim();
      } else if (prop === 'color') {
        const res = parseAndNormalizeHexColor(el.value, 1);   // (#RRGGBB is an opaque color)
        if (res) m.color = res.num;
      } else {
        const v = parseFloat(el.value);
        if (Number.isFinite(v)) {
          m[prop] = isInt ? Math.trunc(v) : v;
        }
      }
      app.project.modified = true;
      app.editor?.syncAll();
      updateSidebarList();
      updateSidebarFields();
      redrawCanvas();
    };
  };

  bindField('#miFieldComment', 'comment');
  bindField('#miFieldX', 'x');
  bindField('#miFieldY', 'y');
  bindField('#miFieldZ', 'z');
  bindField('#miFieldType', 'type', true);
  wrapSelect(dialogEl.querySelector('#miFieldStyle'));
  bindField('#miFieldStyle', 'style', true);
  bindField('#miFieldColor', 'color');

  // Changing the slot to one in use swaps the two icons' slots, so each one keeps its own
  const slotEl = dialogEl.querySelector('#miFieldSlot');
  if (slotEl) {
    slotEl.onchange = () => {
      const m = getSelectedMapIcon();
      const v = Math.trunc(parseFloat(slotEl.value));
      if (!m || !Number.isFinite(v)) { updateSidebarFields(); return; }
      const slot = Math.max(0, Math.min(99, v));
      if (slot !== m.iconid) {
        miPushUndo();
        const other = (app.project.mapIcons || []).find(x => x !== m && x.iconid === slot);
        if (other) other.iconid = m.iconid;
        m.iconid = slot;
        app.project.modified = true;
      }
      updateSidebarList();
      updateSidebarFields();
    };
  }

  const btnFocus3D = dialogEl.querySelector('#miBtnFocus3D');
  if (btnFocus3D) {
    btnFocus3D.onclick = () => {
      const m = getSelectedMapIcon();
      if (!m) return;
      closeMapIconDialog();
      app.editor.select([m.uid]);
      app.editor.focusSelection();
      setTimeout(() => {
        app.editor?.dropToGround();
      }, 100);
      setTimeout(() => {
        app.editor?.dropToGround();
      }, 350);
    };
  }

  const btnDup = dialogEl.querySelector('#miBtnDup');
  if (btnDup) {
    btnDup.onclick = () => {
      duplicateSelectedMapIcon();
    };
  }

  const btnDel = dialogEl.querySelector('#miBtnDelete');
  if (btnDel) {
    btnDel.onclick = () => deleteSelectedMapIcons();
  }
}

function deleteSelectedMapIcons() {
  const targets = selectedIcons();
  if (!targets.length) return;
  miPushUndo();
  const gone = new Set(targets.map(m => m.uid));
  app.project.mapIcons = (app.project.mapIcons || []).filter(x => !gone.has(x.uid));
  app.project.modified = true;
  const first = app.project.mapIcons[0]?.uid;
  setSelection(new Set(first ? [first] : []));
  app.editor?.syncAll();
  updateSidebarList();
  updateSidebarFields();
  redrawCanvas();
  miPushUndo();                // (a step at once: the map and its selection let go of the deleted icons now)
  toast(targets.length > 1 ? `${targets.length} MapIcons removidos` : 'MapIcon removido', 'info');
}

function duplicateSelectedMapIcon() {
  const m = getSelectedMapIcon();
  if (!m) return;
  const list = app.project?.mapIcons || [];

  // Finds the nearest free position radially
  let bestPos = { x: m.x + 25, y: m.y };
  let found = false;
  for (const radius of [25, 40, 60, 80]) {
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const testX = Math.round((m.x + Math.cos(angle) * radius) * 100) / 100;
      const testY = Math.round((m.y + Math.sin(angle) * radius) * 100) / 100;
      const collides = list.some(other => Math.hypot(other.x - testX, other.y - testY) < 18);
      if (!collides) {
        bestPos = { x: testX, y: testY };
        found = true;
        break;
      }
    }
    if (found) break;
  }

  let zGuess = m.z ?? 15.0;
  if (app.editor) {
    const gz = app.editor.surfaceZAt(bestPos.x, bestPos.y);
    if (gz !== null) zGuess = Math.round(gz * 100) / 100;
  }

  miPushUndo();
  const item = makeMapIcon({
    iconid: nextMapIconSlot(app.project.mapIcons || []),
    type: m.type ?? 0,
    x: bestPos.x,
    y: bestPos.y,
    z: zGuess,
    color: m.color ?? 0xFF0000FF,
    style: m.style ?? 0,
    streamDist: m.streamDist ?? 200,
    comment: getNextMapIconName(m.comment || t(getMapIconInfo(m.type ?? 0).name), app.project.mapIcons || []),
  });

  if (!app.project.mapIcons) app.project.mapIcons = [];
  app.project.mapIcons.push(item);
  app.project.modified = true;
  setSelection(new Set([item.uid]));
  app.editor?.syncAll();
  updateSidebarList();
  updateSidebarFields();
  redrawCanvas();
  toast('MapIcon duplicado no espaço livre mais próximo!', 'ok');
}

function setupCanvasEvents() {
  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvasEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    const newZoom = Math.max(0.2, Math.min(10.0, view.zoom * zoomFactor));
    view.panX = mx - (mx - view.panX) * (newZoom / view.zoom);
    view.panY = my - (my - view.panY) * (newZoom / view.zoom);
    view.zoom = newZoom;
    redrawCanvas();
  });

  canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

  canvasEl.addEventListener('mousedown', (e) => {
    const rect = canvasEl.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const w = canvasToWorld(cx, cy);

    if (e.button === 2 || e.button === 1 || e.altKey) {
      isPanning = true;
      panStart = { x: e.clientX - view.panX, y: e.clientY - view.panY };
      canvasEl.style.cursor = 'grabbing';
      return;
    }

    if (e.button === 0) {
      const hit = findIconAtCanvas(cx, cy);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (additive) {
        // Shift/Ctrl on empty ground does nothing (no accidental new icon)
        if (!hit) return;
        miPushUndo();
        dragStartMiSnapshot = miSnapshot();
        toggleIconSelection(hit.uid);
        if (isMulti() && multiUids.has(hit.uid)) {
          isDraggingIcon = hit;
          dragGroup = { startX: w.x, startY: w.y, items: selectedIcons().map(m => ({ m, x: m.x, y: m.y })) };
        }
        updateSidebarList();
        updateSidebarFields();
        redrawCanvas();
        return;
      }
      if (hit) {
        miPushUndo();
        dragStartMiSnapshot = miSnapshot();
        // Plain click on an icon of the multi-selection keeps it and drags them all
        if (isMulti() && multiUids.has(hit.uid)) {
          isDraggingIcon = hit;
          dragGroup = { startX: w.x, startY: w.y, items: selectedIcons().map(m => ({ m, x: m.x, y: m.y })) };
          return;
        }
        setSelection(new Set([hit.uid]));
        isDraggingIcon = hit;
        dragGroup = null;
        updateSidebarList();
        updateSidebarFields();
        redrawCanvas();
        return;
      }

      // Creating a new icon by clicking is not allowed with several icons selected
      if (isMulti()) { toast('Indisponível com vários itens selecionados', 'info'); return; }
      let zGuess = 15.0;
      if (app.editor) {
        const gz = app.editor.surfaceZAt(w.x, w.y);
        if (gz !== null) zGuess = Math.round(gz * 100) / 100;
      }
      miPushUndo();
      const item = makeMapIcon({
        iconid: nextMapIconSlot(app.project.mapIcons || []),
        type: defaultMarkerType,
        x: Math.round(w.x * 100) / 100,
        y: Math.round(w.y * 100) / 100,
        z: zGuess,
        color: 0xFF0000FF,
        style: 0,
        comment: t(getMapIconInfo(defaultMarkerType).name),
      });
      if (!app.project.mapIcons) app.project.mapIcons = [];
      app.project.mapIcons.push(item);
      app.project.modified = true;
      setSelection(new Set([item.uid]));
      isDraggingIcon = item;
      dragStartMiSnapshot = null;
      dragGroup = null;
      app.editor?.syncAll();
      updateSidebarList();
      updateSidebarFields();
      redrawCanvas();
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!dialogEl || !dialogEl.classList.contains('open')) return;
    const rect = canvasEl.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const w = canvasToWorld(cx, cy);

    const hudCoords = dialogEl.querySelector('#miHudCoords');
    if (hudCoords) {
      hudCoords.textContent = `X: ${w.x.toFixed(1)} | Y: ${w.y.toFixed(1)}`;
    }

    if (isPanning) {
      view.panX = e.clientX - panStart.x;
      view.panY = e.clientY - panStart.y;
      redrawCanvas();
      return;
    }

    if (isDraggingIcon) {
      if (dragGroup) {
        const dx = w.x - dragGroup.startX, dy = w.y - dragGroup.startY;
        for (const g of dragGroup.items) {
          g.m.x = Math.round((g.x + dx) * 100) / 100;
          g.m.y = Math.round((g.y + dy) * 100) / 100;
        }
      } else {
        isDraggingIcon.x = Math.round(w.x * 100) / 100;
        isDraggingIcon.y = Math.round(w.y * 100) / 100;
      }
      app.editor?.syncAll();
      updateSidebarFields();
      updateSidebarList();
      redrawCanvas();
      return;
    }

    const hit = findIconAtCanvas(cx, cy);
    canvasEl.style.cursor = hit ? 'move' : 'crosshair';
  });

  window.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false;
      if (canvasEl) canvasEl.style.cursor = 'crosshair';
    }
    if (isDraggingIcon) {
      if (dragStartMiSnapshot) {
        const curSnapshot = miSnapshot();
        if (curSnapshot !== dragStartMiSnapshot) {
          miPushUndoSnapshot(dragStartMiSnapshot);
          app.project.modified = true;
        }
        dragStartMiSnapshot = null;
      }
      isDraggingIcon = null;
      dragGroup = null;
      redrawCanvas();
    }
  });
}

function updateDefaultPickerButton() {
  const btn = dialogEl?.querySelector('#miBtnPickDefault');
  if (!btn) return;
  const info = getMapIconInfo(defaultMarkerType);
  btn.innerHTML = `<img src="${getMapIconUrl(defaultMarkerType)}" width="20" height="20" style="image-rendering:pixelated; vertical-align:middle;"> <span translate="no">${esc(t('Ícone Padrão: #{0}{1}', defaultMarkerType, ` (${t(info.name)})`))}</span>`;
}

export function openMapIconDialog() {
  if (!dialogEl) initMapIconDialog();
  if (!dialogEl) return;
  if (!dialogEl.open) dialogEl.showModal();
  dialogEl.classList.add('open');

  // the project got other steps while the window was closed: the old ones would put the icons back as they were before them
  if (miLeftAt !== app.project?.undoStack.at(-1)) { miUndoStack = []; miRedoStack = []; }
  updateMiUndoButtons();
  resizeCanvas();

  // What is selected on the map is selected here too
  const icons = app.project?.mapIcons || [], onMap = icons.filter(m => app.editor?.selection?.includes(m.uid));
  if (onMap.length) setSelection(new Set(onMap.map(m => m.uid)));
  else if (!isMulti() && !icons.some(m => m.uid === selectedUid)) selectedUid = icons[0]?.uid || null;

  updateDefaultPickerButton();

  if (!radarImg) {
    loadRadarMap();
  } else {
    fitMapToView();
    redrawCanvas();
  }

  updateSidebarList();
  updateSidebarFields();
  miRebase();                  // (a change made outside the window, like undoing on the map, is not a step here)
}

export function closeMapIconDialog() {
  if (!dialogEl) return;
  if (dialogEl.open) dialogEl.close();
  dialogEl.classList.remove('open');
}

function resizeCanvas() {
  const wrap = dialogEl.querySelector('#miCanvasWrap');
  if (!wrap || !canvasEl) return;
  canvasEl.width = wrap.clientWidth || 800;
  canvasEl.height = wrap.clientHeight || 600;
  view.width = canvasEl.width;
  view.height = canvasEl.height;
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
  radarImg.onload = () => {
    imgLoaded = true;
    fitMapToView();
    redrawCanvas();
  };
  radarImg.src = '/api/radarmap?v=' + Date.now();
}

function redrawCanvas() {
  if (!ctx || !canvasEl) return;
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  ctx.fillStyle = themeVar('--map-bg', '#161922');
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

  if (imgLoaded && radarImg) {
    ctx.drawImage(radarImg, view.panX, view.panY, radarImg.width * view.zoom, radarImg.height * view.zoom);
  }

  const tl = worldToCanvas(WORLD_MIN, WORLD_MAX);
  const br = worldToCanvas(WORLD_MAX, WORLD_MIN);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

  const list = app.project?.mapIcons || [];
  for (const m of list) {
    const pt = worldToCanvas(m.x, m.y);
    const isSel = m.uid === selectedUid || multiUids.has(m.uid);
    const size = isSel ? 28 : 22;

    if (isSel) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 180, 0, 0.32)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const img = getLoadedIconImage(m.type ?? 0);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, pt.x - size / 2, pt.y - size / 2, size, size);
    } else {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(pt.x - 6, pt.y - 6, 12, 12);
    }
  }
}

function updateSidebarList() {
  const listEl = dialogEl?.querySelector('#miList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const list = app.project?.mapIcons || [];
  const warnEl = dialogEl?.querySelector('#miSlotWarn');
  if (warnEl) {
    warnEl.hidden = list.length <= 100 || app.project.mode === 'sp';
    warnEl.textContent = list.length > 100 ? t('{0} MapIcons: o jogador vê até 100 por vez. Com o Streamer todos entram no código; sem ele, só 100.', list.length) : '';
  }
  if (!list.length) {
    listEl.innerHTML = '<div style="color:var(--paper-dim); font-size:12px; padding:12px; text-align:center;">Nenhum MapIcon criado.<br>Clique em qualquer ponto do mapa ao lado para posicionar.</div>';
    return;
  }

  list.forEach((m, idx) => {
    const item = document.createElement('div');
    item.className = 'gz-list-item' + ((m.uid === selectedUid || multiUids.has(m.uid)) ? ' selected' : '');
    const info = getMapIconInfo(m.type ?? 0);
    item.innerHTML = `
      <img src="${getMapIconUrl(m.type ?? 0)}" width="24" height="24" style="image-rendering:pixelated; flex-shrink:0;">
      <div class="gz-info">
        <span class="gz-title" translate="no">#${m.type ?? 0} · ${esc(m.comment || t(info.name))}</span>
        <span class="gz-sub"><span class="mp-only" translate="no">${esc(t('Slot {0}', m.iconid ?? idx))} · </span>(${m.x.toFixed(1)}, ${m.y.toFixed(1)}, ${m.z.toFixed(1)})</span>
      </div>
    `;
    item.onclick = (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleIconSelection(m.uid);
      else setSelection(new Set([m.uid]));
      updateSidebarList();
      updateSidebarFields();
      redrawCanvas();
    };
    listEl.appendChild(item);
  });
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
  const panel = dialogEl?.querySelector('#miDetailsPanel');
  const m = getSelectedMapIcon();
  // With several icons selected, everything but Delete is locked
  const multi = isMulti();
  const hint = dialogEl?.querySelector('#miMultiHint');
  if (hint) hint.style.display = multi ? 'block' : 'none';
  if (panel) {
    panel.querySelectorAll('input,button,select').forEach(el => {
      el.disabled = multi && el.id !== 'miBtnDelete';
    });
  }
  lockForMulti(['miBtnAdd', 'miBtnPickDefault', 'miBtnCopyPwn'], multi);
  if (multi) {
    if (panel) panel.style.display = 'block';
    return;
  }
  if (!m) {
    if (panel) panel.style.display = 'none';
    return;
  }
  if (panel) panel.style.display = 'block';

  const info = getMapIconInfo(m.type ?? 0);
  const btnPickSel = dialogEl.querySelector('#miBtnPickSelected');
  if (btnPickSel) {
    btnPickSel.innerHTML = `<img src="${getMapIconUrl(m.type ?? 0)}" width="22" height="22" style="image-rendering:pixelated;"> <span translate="no">${esc(t('#{0} - {1} (Trocar)', m.type ?? 0, t(info.name)))}</span>`;
  }

  const setVal = (sel, v) => {
    const el = dialogEl.querySelector(sel);
    if (el) el.value = v;
  };
  setVal('#miFieldComment', m.comment || '');
  setVal('#miFieldX', m.x);
  setVal('#miFieldY', m.y);
  setVal('#miFieldZ', m.z);
  setVal('#miFieldType', m.type ?? 0);
  setVal('#miFieldStyle', m.style ?? 0);
  setVal('#miFieldSlot', m.iconid ?? 0);
  setVal('#miFieldColor', '0x' + ((m.color ?? 0xFF0000FF) >>> 0).toString(16).toUpperCase().padStart(8, '0'));
}

function copyAllMapIconsPawn() {
  const list = app.project?.mapIcons || [];
  if (!list.length) {
    toast('Nenhum MapIcon para copiar', 'info');
    return;
  }
  const lines = ['// MapIcons (SetPlayerMapIcon) gerados pelo SA Map Studio'];
  const slots = mapIconSlots(list);   // (the same slots as the export: one per icon)
  list.forEach((m, i) => {
    const cHex = '0x' + ((m.color ?? 0) >>> 0).toString(16).toUpperCase().padStart(8, '0');
    const comm = m.comment ? ` // ${m.comment}` : '';
    lines.push(`SetPlayerMapIcon(playerid, ${slots[i]},${m.x.toFixed(4)}, ${m.y.toFixed(4)}, ${m.z.toFixed(4)}, ${m.type ?? 0}, ${cHex}, ${m.style ?? 0});${comm}`);
  });
  copyText(lines.join('\n'));
  toast(plural(list.length, 'MapIcon copiado em formato Pawn!', 'MapIcons copiados em formato Pawn!'), 'ok');
}

// ============================================================================
// Visual MapIcon Picker Modal (64 official icons 0 to 63)
// ============================================================================
let pickerModalEl = null;
let pickerCallback = null;
let currentPickerType = 0;

function setupPickerModalEvents() {
  pickerModalEl = document.getElementById('dlgMapIconPicker');
  if (!pickerModalEl) return;

  const closeBtn = pickerModalEl.querySelector('.modal-close');
  if (closeBtn) closeBtn.onclick = () => pickerModalEl.close();

  const searchInp = pickerModalEl.querySelector('#miPickerSearch');
  if (searchInp) {
    searchInp.oninput = () => renderPickerGrid(searchInp.value.trim());
  }
}

function renderPickerGrid(query = '') {
  if (!pickerModalEl) return;
  const grid = pickerModalEl.querySelector('#miPickerGrid');
  if (!grid) return;
  const q = query.toLowerCase();

  const filtered = MAP_ICONS.filter(ic => {
    if (!q) return true;
    return String(ic.id).includes(q) || [ic.name, t(ic.name), ic.en].some(s => s.toLowerCase().includes(q));
  });

  grid.innerHTML = filtered.map(ic => `
    <button type="button" class="mi-picker-card ${ic.id === currentPickerType ? 'active' : ''}" data-mi-id="${ic.id}" title="${esc(`ID ${ic.id}: ${t(ic.name)}. ${t(ic.desc)}`)}" translate="no">
      <div class="mi-picker-img-wrap">
        <img src="${getMapIconUrl(ic.id)}" width="32" height="32" alt="Icon ${ic.id}" style="image-rendering:pixelated;">
        <span class="mi-picker-id">#${ic.id}</span>
      </div>
      <div class="mi-picker-title">${esc(t(ic.name))}</div>
      <div class="mi-picker-sub">${esc(ic.en)}</div>
    </button>
  `).join('');

  grid.querySelectorAll('[data-mi-id]').forEach(btn => {
    btn.onclick = () => {
      const id = parseInt(btn.dataset.miId, 10) || 0;
      if (pickerCallback) pickerCallback(id);
      pickerModalEl.close();
    };
  });
}

export function openMapIconPickerModal(currentType = 0, onSelect = null) {
  if (!pickerModalEl) setupPickerModalEvents();
  if (!pickerModalEl) return;
  currentPickerType = Number(currentType) || 0;
  pickerCallback = onSelect;
  const searchInp = pickerModalEl.querySelector('#miPickerSearch');
  if (searchInp) searchInp.value = '';
  renderPickerGrid('');
  if (!pickerModalEl.open) pickerModalEl.showModal();
  setTimeout(() => searchInp?.focus(), 50);
}
