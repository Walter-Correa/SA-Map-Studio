// SPDX-License-Identifier: MPL-2.0
// Go to > Pick on the map: a top view of San Andreas where one click sends the camera to that point.
// The picture is the radar of the game, joined by serve.py from the GTA folder of the user (/api/radarmap);
// without it the window shows a plain grid that still works.
import { app, $, themeVar, watchSize } from './common.js';
import { t } from './i18n.js';

const EDGE = 3000;          // the map covers -3000..3000 on both axes
const SPAN = EDGE * 2;
const MAX_SCALE = 2;        // screen pixels per meter at the closest zoom
const DRAG_PX = 5;          // a press that moves less than this is a click

let dlg = null, stage = null, canvas = null, ctx = null, coordsEl = null;
let radar = null, radarState = 'none';   // none | loading | ok | fail
let onPick = null, onBack = null, pinClicks = true;
let overlayFn = null, keepOpen = false; // what another tool draws over the map (the points of a race); keepOpen: a click picks without closing
const view = { scale: 1, x: 0, y: 0, w: 0, h: 0, dpr: 1 };
let press = null, cursor = null, frame = 0;

const fitScale = () => Math.min(view.w, view.h) / SPAN;
const toScreen = (wx, wy) => ({ x: view.x + (wx + EDGE) * view.scale, y: view.y + (EDGE - wy) * view.scale });
const toWorld = (sx, sy) => ({ x: (sx - view.x) / view.scale - EDGE, y: EDGE - (sy - view.y) / view.scale });
const inMap = (p) => p.x >= -EDGE && p.x <= EDGE && p.y >= -EDGE && p.y <= EDGE;

export function initGotoMap() {
  dlg = $('#dlgGotoMap');
  if (!dlg) return;
  stage = $('#gmStage', dlg);
  canvas = $('#gmCanvas', dlg);
  coordsEl = $('#gmCoords', dlg);
  ctx = canvas.getContext('2d');

  $('#gmClose', dlg).onclick = () => dlg.close();
  $('#gmZoomIn', dlg).onclick = () => zoomAt(view.w / 2, view.h / 2, 1.5);
  $('#gmZoomOut', dlg).onclick = () => zoomAt(view.w / 2, view.h / 2, 1 / 1.5);
  $('#gmFit', dlg).onclick = () => { fit(); draw(); };
  $('#gmCamera', dlg).onclick = () => centerOnCamera();
  // Closed without a pick (Esc or the X): back to where the map was opened from
  dlg.addEventListener('close', () => {
    if (dlg.open) return; // opened again before this event came: it belongs to the old opening
    const back = onBack;
    press = null; cursor = null; onPick = null; onBack = null; overlayFn = null; keepOpen = false;
    setGotoMapNote(null);
    // after the click or key that closed it, so the document does not close the menu again
    if (back) setTimeout(back, 0);
  });

  watchSize(() => { if (dlg.open) resize(false); }, stage);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    press = { id: e.pointerId, button: e.button, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (press && press.id === e.pointerId) {
      const dx = e.clientX - press.sx, dy = e.clientY - press.sy;
      if (!press.moved && Math.hypot(dx, dy) > DRAG_PX) { press.moved = true; canvas.classList.add('panning'); }
      if (press.moved) { view.x = press.vx + dx; view.y = press.vy + dy; clampPan(); }
    }
    canvas.classList.toggle('over-pin', !press?.moved && !!pinAt(cursor.x, cursor.y));
    showCoords();
    draw();
  });
  canvas.addEventListener('pointerleave', () => { if (!press) { cursor = null; showCoords(); draw(); } });
  canvas.addEventListener('pointerup', (e) => {
    if (!press || press.id !== e.pointerId) return;
    const click = !press.moved && press.button === 0;
    press = null;
    canvas.classList.remove('panning');
    if (!click) return;
    const r = canvas.getBoundingClientRect();
    const p = toWorld(e.clientX - r.left, e.clientY - r.top);
    const pin = pinAt(e.clientX - r.left, e.clientY - r.top);
    if (!inMap(p) && !pin) return;
    const pick = onPick, at = pin ? { x: pin.x, y: pin.y, z: pin.z } : { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, m: 1 / view.scale };
    if (keepOpen) { pick?.(at); draw(); return; }
    onBack = null;
    dlg.close();
    pick?.(at);
  });
  canvas.addEventListener('pointercancel', () => { press = null; canvas.classList.remove('panning'); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', (e) => e.preventDefault());
}

// Opens the map; pick({ x, y, m }) gets the point clicked (m: the meters of a pixel of the screen), back() runs when it closes without one. pins: false draws the
// pins only to be seen (a click there is a point of the map, not the pin). overlay(ctx, toScreen) draws over the map; keep: each click
// picks a point and the map stays open (closeGotoMap closes it)
export function openGotoMap(pick, back = null, { pins: usePins = true, overlay = null, keep = false } = {}) {
  if (!dlg) return;
  onPick = pick;
  onBack = back;
  pinClicks = usePins;
  overlayFn = overlay;
  keepOpen = keep;
  setGotoMapNote(null);
  cursor = null;
  loadRadar();
  if (!dlg.open) dlg.showModal();
  resize(true);
  showCoords();
}

// The note at the foot of the map says what a click does: another tool can say it its way while the map is open (null: the usual one)
let baseNote = null;
export function setGotoMapNote(text) {
  const el = dlg && $('.foot-note', dlg);
  if (!el) return;
  if (baseNote === null) baseNote = el.textContent;
  el.textContent = text || baseNote;
  if (!text) baseNote = null;
}

export function closeGotoMap() { if (dlg?.open) { onBack = null; dlg.close(); } }
export function redrawGotoMap() { if (dlg?.open) draw(); }

function loadRadar() {
  if (radarState === 'ok' || radarState === 'loading') { showState(); return; }
  radarState = 'loading';
  showState();
  const img = new Image();
  img.onload = () => { radar = img; radarState = 'ok'; showState(); draw(); };
  img.onerror = () => { radar = null; radarState = 'fail'; showState(); draw(); };
  img.src = '/api/radarmap';
}

function showState() {
  $('#gmLoading', dlg).hidden = radarState !== 'loading';
  $('#gmMissing', dlg).hidden = radarState !== 'fail';
}

function resize(refit) {
  const r = stage.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  const dpr = window.devicePixelRatio || 1;
  if (refit || !view.w) {
    view.w = w; view.h = h; view.dpr = dpr;
    fit();
  } else {
    // Keeps the point in the middle of the window where it was
    const mid = toWorld(view.w / 2, view.h / 2);
    view.w = w; view.h = h; view.dpr = dpr;
    view.scale = Math.max(view.scale, fitScale() * 0.8);
    view.x = w / 2 - (mid.x + EDGE) * view.scale;
    view.y = h / 2 - (EDGE - mid.y) * view.scale;
    clampPan();
  }
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  draw();
}

function fit() {
  view.scale = fitScale();
  view.x = (view.w - SPAN * view.scale) / 2;
  view.y = (view.h - SPAN * view.scale) / 2;
}

function clampPan() {
  // The middle of the map never leaves the window
  const size = SPAN * view.scale;
  view.x = Math.min(view.w / 2, Math.max(view.w / 2 - size, view.x));
  view.y = Math.min(view.h / 2, Math.max(view.h / 2 - size, view.y));
}

function zoomAt(sx, sy, factor) {
  const next = Math.min(MAX_SCALE, Math.max(fitScale() * 0.8, view.scale * factor));
  const k = next / view.scale;
  view.x = sx - (sx - view.x) * k;
  view.y = sy - (sy - view.y) * k;
  view.scale = next;
  clampPan();
  showCoords();
  draw();
}

function centerOnCamera() {
  const cam = app.vp?.camera?.position;
  if (!cam) return;
  view.scale = Math.max(view.scale, Math.min(MAX_SCALE, fitScale() * 4));
  view.x = view.w / 2 - (cam.x + EDGE) * view.scale;
  view.y = view.h / 2 - (EDGE - cam.y) * view.scale;
  clampPan();
  draw();
}

function showCoords() {
  if (!coordsEl) return;
  const p = cursor && toWorld(cursor.x, cursor.y);
  coordsEl.textContent = p && inMap(p) ? `X ${p.x.toFixed(1)}   Y ${p.y.toFixed(1)}` : '';
}

function draw() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; paint(); });
}

function paint() {
  if (!ctx || !dlg?.open) return;
  const { w, h, dpr, scale } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const o = toScreen(-EDGE, EDGE), size = SPAN * scale;

  if (radar) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(radar, o.x, o.y, size, size);
  } else {
    ctx.fillStyle = themeVar('--asphalt-800', '#1c2126');
    ctx.fillRect(o.x, o.y, size, size);
  }
  // the squares of the radar the project makes again (ui/radarState.js), over the ones of the game
  const tile = size / 12;
  for (const [n, c] of tilesOf() || []) ctx.drawImage(c, o.x + (n % 12) * tile, o.y + Math.floor(n / 12) * tile, tile, tile);
  grid(o, size);
  if (overlayFn) { ctx.save(); overlayFn(ctx, toScreen); ctx.restore(); }
  pins();
  cameraMark();
  if (cursor && !press?.moved) {
    const p = toWorld(cursor.x, cursor.y);
    if (inMap(p)) target(cursor.x, cursor.y);
  }
}

function grid(o, size) {
  // Lines every 500 m (stronger every 1500 m, on the radar block edges); without the radar they also carry numbers
  const step = 500, lines = SPAN / step;
  const line = themeVar('--paper-mute', '#8b949e');
  ctx.save();
  ctx.lineWidth = 1;
  for (let i = 0; i <= lines; i++) {
    const strong = i % 3 === 0;
    if (radar && !strong) continue;
    ctx.strokeStyle = line;
    ctx.globalAlpha = radar ? 0.18 : (strong ? 0.4 : 0.18);
    const px = Math.round(o.x + i * step * view.scale) + 0.5, py = Math.round(o.y + i * step * view.scale) + 0.5;
    ctx.beginPath(); ctx.moveTo(px, o.y); ctx.lineTo(px, o.y + size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o.x, py); ctx.lineTo(o.x + size, py); ctx.stroke();
  }
  if (!radar) {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = line;
    ctx.font = '11px ' + (themeVar('--font-mono', '') || 'monospace');
    ctx.textBaseline = 'top';
    for (let i = 0; i <= lines; i += 3) {
      const v = -EDGE + i * step;
      const px = o.x + i * step * view.scale;
      const py = o.y + i * step * view.scale;
      ctx.fillText(String(v), px + 3, o.y + 3);
      ctx.fillText(String(-v), o.x + 3, py + (i ? 3 : 17));   // the corner already has the x label
    }
  }
  ctx.restore();
}

// Pins other tools put on the map (the reference points of ui/refPoints.js): () => [{ x, y, z, name, color }]. A click
// on one gives its height too; under the mouse it grows and says that a click goes to it
let pinsOf = () => [];
let tilesOf = () => null;
// fn() -> Map n -> canvas: pictures of squares of the radar (radarNN, 12 x 12 of 500 m from the north west) drawn over the map
export function setGotoMapTiles(fn) { tilesOf = fn || (() => null); draw(); }
export function setGotoMapPins(fn) { pinsOf = fn || (() => []); }
const HEAD = 13;                 // from the tip of a pin to the center of its head, in pixels
function pinAt(sx, sy) {
  if (!pinClicks) return null;
  let best = null, bestD = 11;
  for (const p of pinsOf()) {
    const s = toScreen(p.x, p.y), d = Math.min(Math.hypot(s.x - sx, s.y - HEAD - sy), Math.hypot(s.x - sx, s.y - sy) + 3);
    if (d <= bestD) { bestD = d; best = p; }
  }
  return best;
}
function pinShape(x, y, k) {
  const r = 6 * k, h = HEAD * k;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y - h, r, Math.PI * 0.5 + 0.9, Math.PI * 0.5 - 0.9);
  ctx.closePath();
}
function pins() {
  const hover = cursor && !press?.moved ? pinAt(cursor.x, cursor.y) : null;
  ctx.save();
  ctx.font = '600 11px Barlow, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const p of [...pinsOf().filter(q => q !== hover), ...(hover ? [hover] : [])]) {
    const s = toScreen(p.x, p.y), on = p === hover, k = on ? 1.35 : 1;
    if (on) {                                                  // a glow around the pin under the mouse
      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, .9)';
      ctx.shadowBlur = 14;
      pinShape(s.x, s.y, k);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }
    pinShape(s.x, s.y, k);
    ctx.fillStyle = p.color || '#ffd34d';
    ctx.strokeStyle = on ? '#ffffff' : 'rgba(0, 0, 0, .8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s.x, s.y - HEAD * k, 2.2 * k, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, .55)';
    ctx.fill();
    const label = on ? t('Ir até "{0}"', p.name) : p.name;
    const lx = s.x + 9 * k, ly = s.y - HEAD * k;
    if (on) {                                                   // the name in a box: a click goes there
      const w = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0, 0, 0, .78)';
      ctx.strokeStyle = p.color || '#ffd34d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect?.(lx - 4, ly - 10, w + 8, 20, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, lx, ly);
      continue;
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, .8)';
    ctx.fillStyle = '#ffffff';
    ctx.strokeText(label, lx, ly);
    ctx.fillText(label, lx, ly);
  }
  ctx.restore();
}

function cameraMark() {
  const cam = app.vp?.camera?.position;
  if (!cam) return;
  const s = toScreen(cam.x, cam.y);
  const yaw = app.vp?.fly?.yaw ?? 0;
  // Screen y grows to the south, so the heading turns the other way
  const a = -yaw;
  const gold = '#f0a630';
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(15, 0); ctx.lineTo(-9, -9.5); ctx.lineTo(-4, 0); ctx.lineTo(-9, 9.5); ctx.closePath();
  ctx.fillStyle = gold;
  ctx.strokeStyle = 'rgba(0, 0, 0, .8)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

function target(x, y) {
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, .7)';
  ctx.lineWidth = 3;
  ring(x, y);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ring(x, y);
  ctx.restore();
}

function ring(x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.moveTo(x - 13, y); ctx.lineTo(x - 9, y);
  ctx.moveTo(x + 9, y); ctx.lineTo(x + 13, y);
  ctx.moveTo(x, y - 13); ctx.lineTo(x, y - 9);
  ctx.moveTo(x, y + 9); ctx.lineTo(x, y + 13);
  ctx.stroke();
}
