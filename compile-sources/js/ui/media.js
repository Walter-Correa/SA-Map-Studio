// SPDX-License-Identifier: MPL-2.0
// Photo and video of the map (View menu > Photo and video), both modes. A photo is the map as the camera sees it, without the interface,
// up to 4 times the screen; a poster is a region seen from straight above, with a legend of the items; a video is an orbit around the
// selection, a flight along a camera path, the camera the user flies over the map or a recording of Test in editor. Big pictures are drawn in pieces (one camera cut in parts, so
// they meet without a seam) and joined at the end. A video is drawn one frame at a time on a clock of its own (world/clock.js): each frame
// moves everything one fixed step, however long it takes, and the frames go to the VideoEncoder of the browser (VP9, or VP8) and into a
// WebM file (formats/webm.js). The time and weather chosen here hold only while the photo or video is made: the project, the View menu
// and the undo history do not change. The camera paths of the videos are a state of the project (project.media, touch('media')).
import { gameOnly, TEST_KINDS } from './gameOnly.js';
import * as THREE from 'three';
import { app, $, $$, esc, toast, plural, store } from './common.js';
import { t, translateText, onLanguageChange } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { busyCover } from './busyCover.js';
import { bindNumSteps } from './numStep.js';
import { showWeathers } from './weather.js';
import { keysOf, showKey, isTyping } from './keymap.js';
import { modalOpen } from '../editor/viewport.js';
import { walking, walkNow } from './walkTest.js';
import { walkHere } from './testCommon.js';
import { setClock, clockNow } from '../world/clock.js';
import { tickParticles } from '../world/particlePreview.js';
import { groundAhead } from '../world/spawn.js';
import { WebmWriter } from '../formats/webm.js';
import { normalizeMedia } from '../editor/project.js';
import { openScope, closeScope } from '../editor/undoScope.js';

const kindsNow = () => (walking() ? TEST_KINDS : undefined);    // (a picture of the test shows the entrances as the test does)

const DEFAULTS = {
  tab: 'photo', envOwn: false, time: '12:00', weather: 1, markers: false, scale: 2,
  region: 'project', around: 400, margin: 20, posterSize: 4096, legend: true,
  screen: true, mode: 'orbit', orbitTime: 12, orbitTurns: 1, orbitCw: false, path: '', smooth: true, res: '1920x1080', fps: 30,
};
const TILE = 2048;             // px: the biggest piece of a photo drawn at once
const POSTER_TILE_M = 500;     // m: the biggest piece of a poster (the map around it is loaded in full detail for each one)
const MAX_SECONDS = 600;       // the longest video
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let opts = { ...DEFAULTS };
let job = null;                // what is being made: { kind, stop }
export const mediaBusy = () => !!job;
let codecs = null;             // what the browser can record: { vp9: bool, vp8: bool } (null: not checked yet)

// ---------------------------------------------------------------------------  settings
function load() { opts = { ...DEFAULTS, ...(store.get('media', {}) || {}) }; }
function save() { store.set('media', opts); }

function envOf() {
  if (!opts.envOwn) return null;
  const [h, m] = String(opts.time || '12:00').split(':').map(Number);
  return { weather: Math.max(0, Math.min(45, opts.weather | 0)), hour: Math.max(0, Math.min(23, h | 0)), minute: Math.max(0, Math.min(59, m | 0)) };
}

// ---------------------------------------------------------------------------  what the picture shows
// The time and weather of the panel for as long as the picture takes (the project and the View menu keep theirs)
async function withEnv(fn) {
  const env = envOf();
  if (env) { app.mediaEnv = env; app.applyEnv(); }
  try { return await fn(); } finally {
    if (env) { app.mediaEnv = null; app.applyEnv(); }
  }
}

// Waits for the models of the map around cam (a new hour brings the models of the game with hours; a video goes to new places). quick:
// nothing to wait for comes back at once
async function settle(cam, maxMs = 6000, cancelled = () => false) {
  const st = app.streamer;
  if (!st) return;
  const end = performance.now() + maxMs;
  let calm = 0;
  while (performance.now() < end && !cancelled()) {
    st.update(cam, true);
    st.pump();
    const busy = st.stats.pending > 0 || st.loading > 0 || st.dirty;
    if (!busy && (++calm >= 2)) return;
    if (busy) calm = 0;
    await sleep(busy ? 25 : 0);
  }
}

// The point the camera looks at, or the middle of the selected items
function selectionMiddle() {
  const ed = app.editor, box = new THREE.Box3(), part = new THREE.Box3();
  for (const uid of ed.selection || []) {
    const n = ed.nodes.get(uid);
    if (n) { part.setFromObject(n); if (!part.isEmpty()) box.union(part); }
  }
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}
const lookPoint = () => (walkNow() ? new THREE.Vector3(walkNow().walker.x, walkNow().walker.y, walkNow().walker.z + 1) : null) || selectionMiddle() || groundAhead(app.editor, app.vp.camera);

// ---------------------------------------------------------------------------  files
function stamp() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
}
const fileName = (ext) => `${String(app.project?.name || 'SA Map Studio').replace(/[\\/:*?<>|\u0022]+/g, '_').trim() || 'SA Map Studio'} - ${stamp()}.${ext}`;
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const canvasBlob = (cv) => new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('PNG'))), 'image/png'));

// ---------------------------------------------------------------------------  the bar over the map while something is made
function makeBar(title) {
  const bar = addMapBar(document.createElement('div'));
  bar.className = 'gm-mapbar media-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<b>${esc(title)}</b><span class="bar"><span class="bar-fill"></span></span><span class="media-bar-text"></span>`
    + `<button type="button" class="btn small primary" data-media-stop><svg><use href="#i-x"/></svg>${esc(t('Parar'))}</button>`;
  bar.querySelector('[data-media-stop]').addEventListener('click', () => { if (job) job.stop = true; });
  let shown = 0;
  return {
    set(frac, text, force = false) {
      const now = performance.now();
      if (!force && now - shown < 200) return;
      shown = now;
      bar.querySelector('.bar-fill').style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
      bar.querySelector('.media-bar-text').textContent = text;
    },
    remove: () => bar.remove(),
  };
}
const clockText = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function begin(kind) {
  if (job) { toast(t('Já há uma foto ou vídeo sendo feito.'), 'warn'); return null; }
  if (!app.project || !app.vp?.renderer) return null;
  job = { kind, stop: false };
  return job;
}

// ---------------------------------------------------------------------------  draw in pieces
// Reads the pieces of a picture of width x height into a canvas: piece(x, y, w, h, target) draws one piece into target
async function drawPieces(width, height, tile, piece, progress) {
  const r = app.vp.renderer, out = document.createElement('canvas');
  out.width = width; out.height = height;
  const ctx = out.getContext('2d');
  const target = new THREE.WebGLRenderTarget(tile, tile, { samples: 4, depthBuffer: true, stencilBuffer: true });
  const cols = Math.ceil(width / tile), rows = Math.ceil(height / tile), total = cols * rows;
  let buf = new Uint8Array(tile * tile * 4), n = 0;
  try {
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        if (job?.stop) return null;
        const x = tx * tile, y = ty * tile, w = Math.min(tile, width - x), h = Math.min(tile, height - y);
        if (target.width !== w || target.height !== h) target.setSize(w, h);
        progress?.(n, total);
        const ok = await piece(x, y, w, h, target);
        if (ok === false) return null;
        r.readRenderTargetPixels(target, 0, 0, w, h, buf);
        // the rows of WebGL go from the bottom up
        const img = new ImageData(w, h), row = w * 4;
        for (let k = 0; k < h; k++) img.data.set(buf.subarray((h - 1 - k) * row, (h - k) * row), k * row);
        for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
        ctx.putImageData(img, x, y);
        n++;
        progress?.(n, total);
        await sleep(0);
      }
    }
  } finally {
    target.dispose();
    buf = null;
  }
  return out;
}

// Freezes the map (its clock and its own drawing on the screen) while fn draws the pieces: every piece shows the same moment
async function frozen(fn) {
  const vp = app.vp;
  setClock(performance.now());
  vp.capture = true;
  try { return await fn(); } finally {
    vp.capture = false;
    setClock(null);
    if (app.objectLights) app.objectLights.viewH = 0;
    vp.resize(true);
    vp.requestRender();
  }
}

// ---------------------------------------------------------------------------  photo
export function photoSize(scale = opts.scale) {
  const c = app.vp?.container;
  return { width: Math.round((c?.clientWidth || 1280) * scale), height: Math.round((c?.clientHeight || 720) * scale) };
}

export async function takePhoto() {
  if (!begin('photo')) return;
  const vp = app.vp, cam = vp.camera, { width, height } = photoSize();
  const bar = busyCover(t('Tirando a foto do mapa'), () => { if (job) job.stop = true; });
  try {
    const cv = await withEnv(() => frozen(async () => {
      if (envOf()) await settle(cam, 8000, () => job?.stop);
      const marks = gameOnly(opts.markers, kindsNow());
      const aspect = cam.aspect;
      try {
        cam.aspect = width / height;
        cam.clearViewOffset();
        if (app.objectLights) app.objectLights.viewH = height;
        vp.step(0);                                         // (the lights and the particles take the size of the photo)
        tickParticles(clockNow() / 1000, height);
        marks.pass();
        return await drawPieces(width, height, Math.min(TILE, vp.renderer.capabilities.maxTextureSize), (x, y, w, h, target) => {
          cam.setViewOffset(width, height, x, y, w, h);
          vp.draw(cam, target);
        }, (n, total) => bar.set(n / total, t('Parte {0} de {1}', Math.min(total, n + 1), total), true));
      } finally {
        cam.clearViewOffset();
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
        marks.restore();
      }
    }));
    if (cv && opts.screen) walkNow()?.scr.over(cv.getContext('2d'), width, height);            // (in the test, with the screen of the game over it)
    if (!cv) { toast(t('Foto cancelada.'), 'warn'); return; }
    const blob = await canvasBlob(cv), name = fileName('png');
    cv.width = cv.height = 0;                          // (up to 130 MB: not left for the browser to collect)
    saveBlob(blob, name);
    toast(t('Foto salva: {0} ({1} × {2} pixels)', name, width, height), 'ok', 5000);
  } catch (e) {
    toast(t('Não foi possível fazer a foto: {0}', e.message || e), 'error', 6000);
  } finally { bar.remove(); job = null; }
}

export function quickPhoto() {
  load();
  return takePhoto();
}

// ---------------------------------------------------------------------------  poster
// The region of the poster: { x0, x1, y0, y1 } from the choice of the panel (without the fields typed)
function regionOf(kind) {
  const p = app.project, m = Math.max(0, +opts.margin || 0);
  if (kind === 'camera') {
    const c = groundAhead(app.editor, app.vp.camera), half = Math.max(25, (+opts.around || 400) / 2);
    return { x0: c.x - half, x1: c.x + half, y0: c.y - half, y1: c.y + half };
  }
  const uids = kind === 'selection' ? new Set(app.editor.selection || []) : null;
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const k of ['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints', 'mapIcons', 'spawns', 'waters', 'areas']) {
    for (const o of p[k] || []) {
      if (uids && !uids.has(o.uid)) continue;
      const pts = Array.isArray(o.points) && o.points.length ? o.points : [o];
      for (const q of pts) {
        if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
        box.x0 = Math.min(box.x0, q.x); box.x1 = Math.max(box.x1, q.x);
        box.y0 = Math.min(box.y0, q.y); box.y1 = Math.max(box.y1, q.y);
      }
    }
  }
  if (!Number.isFinite(box.x0)) return null;
  const pad = Math.max(m, 10);
  return { x0: box.x0 - pad, x1: box.x1 + pad, y0: box.y0 - pad, y1: box.y1 + pad };
}

function posterBox() {
  const v = (id) => parseFloat($(id)?.value);
  const b = { x0: v('#mediaX0'), x1: v('#mediaX1'), y0: v('#mediaY0'), y1: v('#mediaY1') };
  if (![b.x0, b.x1, b.y0, b.y1].every(Number.isFinite)) return null;
  if (b.x1 < b.x0) [b.x0, b.x1] = [b.x1, b.x0];
  if (b.y1 < b.y0) [b.y0, b.y1] = [b.y1, b.y0];
  return b.x1 - b.x0 >= 5 && b.y1 - b.y0 >= 5 && b.x1 - b.x0 <= 6000 && b.y1 - b.y0 <= 6000 ? b : null;
}

function posterSize(b) {
  const long = +opts.posterSize || 4096, mpp = Math.max(b.x1 - b.x0, b.y1 - b.y0) / long;
  return { mpp, width: Math.max(1, Math.round((b.x1 - b.x0) / mpp)), height: Math.max(1, Math.round((b.y1 - b.y0) / mpp)) };
}

// The detailed models of the map around (x, y), without LOD (as ui/radarPhoto.js does)
async function loadAround(x, y, reach) {
  const st = app.streamer, cam = new THREE.PerspectiveCamera(60, 1, 1, 4000);
  const ground = app.editor?.surfaceZAt?.(x, y, 1200) ?? 20;
  cam.position.set(x, y, (ground ?? 20) + 40);
  cam.up.set(0, 0, 1);
  cam.lookAt(x, y + 1, ground ?? 20);
  cam.updateMatrixWorld();
  st.settings.maxDistance = reach;
  st.settings.drawScale = 50;
  st.settings.showLod = false;
  st.hold = cam;
  await settle(cam, 30000, () => job?.stop);
  return cam;
}

export async function makePoster() {
  const b = posterBox();
  if (!b) { toast(t('A região do pôster precisa ter de 5 a 6000 m de cada lado.'), 'warn', 5000); return; }
  if (!begin('poster')) return;
  const vp = app.vp, st = app.streamer, scene = vp.scene, { mpp, width, height } = posterSize(b);
  const bar = busyCover(t('Fazendo o pôster do mapa'), () => { if (job) job.stop = true; });
  const settings = { ...st.settings };
  const tile = Math.max(256, Math.min(TILE, Math.floor(POSTER_TILE_M / mpp)));
  const whole = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) <= 900;          // (a small region is loaded once: all the pieces see the same models)
  try {
    const cv = await withEnv(() => frozen(async () => {
      const marks = gameOnly(opts.markers, kindsNow());
      const bg = scene.background, extra = [];
      for (const c of scene.children) if ((c.name === 'ceu' || c.name === 'vegetacao_procedural') && c.visible) { c.visible = false; extra.push(c); }
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5200);
      cam.up.set(0, 1, 0);
      let light = null;
      try {
        if (whole) light = await loadAround((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 150);
        return await drawPieces(width, height, tile, async (x, y, w, h, target) => {
          const left = b.x0 + x * mpp, top = b.y1 - y * mpp, cx = left + w * mpp / 2, cy = top - h * mpp / 2;
          if (!whole) {
            bar.set(0, t('Carregando o mapa da parte {0}', Math.floor(y / tile) * Math.ceil(width / tile) + Math.floor(x / tile) + 1), true);
            light = await loadAround(cx, cy, Math.hypot(w, h) * mpp / 2 + 150);
          }
          if (job?.stop) return false;
          marks.pass();
          for (const c of extra) c.visible = false;
          scene.background = new THREE.Color(0x3a4a5a);
          cam.left = -w * mpp / 2; cam.right = w * mpp / 2; cam.top = h * mpp / 2; cam.bottom = -h * mpp / 2;
          cam.position.set(cx, cy, 2600);
          cam.lookAt(cx, cy, 0);
          cam.updateProjectionMatrix();
          cam.updateMatrixWorld();
          try { vp.draw(cam, target, light, { fog: false }); } finally { scene.background = bg; }
          return true;
        }, (n, total) => bar.set(n / total, t('Parte {0} de {1}', Math.min(total, n + 1), total), true));
      } finally {
        for (const c of extra) c.visible = true;
        marks.restore();
        Object.assign(st.settings, settings);
        st.hold = null;
        st.invalidate();
      }
    }));
    if (!cv) { toast(t('Pôster cancelado.'), 'warn'); return; }
    const out = opts.legend ? withLegend(cv, b, mpp) : cv;
    const blob = await canvasBlob(out), name = fileName('png');
    saveBlob(blob, name);
    toast(t('Pôster salvo: {0} ({1} × {2} pixels)', name, out.width, out.height), 'ok', 5000);
    out.width = cv.width = 0;                          // (hundreds of MB: they do not wait for the browser to free them)
  } catch (e) {
    toast(t('Não foi possível fazer o pôster: {0}', e.message || e), 'error', 6000);
  } finally { bar.remove(); job = null; }
}

// The kinds of item of the legend: [kind, color, symbol, one, many]
function legendKinds() {
  const sp = app.project.mode === 'sp';
  return [
    ['vehicles', '#4aa3ff', 'square', 'veículo', 'veículos'],
    ['actors', '#57b77a', 'circle', sp ? 'NPC' : 'actor', sp ? 'NPCs' : 'actors'],
    ['pickups', '#f0c030', 'diamond', 'pickup', 'pickups'],
    ['checkpoints', '#e0645c', 'ring', 'checkpoint', 'checkpoints'],
    ['mapIcons', '#c77dff', 'triangle', 'mapicon', 'mapicons'],
    ['labels', '#e6e2d8', 'text', 'texto 3D', 'textos 3D'],
    ['spawns', '#5fd3e0', 'star', 'local de spawn', 'locais de spawn'],
  ];
}

function symbol(ctx, kind, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color; ctx.strokeStyle = '#101418'; ctx.lineWidth = Math.max(1.5, s / 6);
  ctx.beginPath();
  if (kind === 'square') ctx.rect(x - s / 2, y - s / 2, s, s);
  else if (kind === 'circle') ctx.arc(x, y, s / 2, 0, Math.PI * 2);
  else if (kind === 'diamond') { ctx.moveTo(x, y - s / 1.6); ctx.lineTo(x + s / 1.6, y); ctx.lineTo(x, y + s / 1.6); ctx.lineTo(x - s / 1.6, y); ctx.closePath(); }
  else if (kind === 'triangle') { ctx.moveTo(x, y - s / 1.7); ctx.lineTo(x + s / 1.8, y + s / 2.2); ctx.lineTo(x - s / 1.8, y + s / 2.2); ctx.closePath(); }
  else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s / 4.4 : s / 1.7; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); }
  else if (kind === 'ring') { ctx.arc(x, y, s / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.fillStyle = '#101418'; ctx.arc(x, y, s / 4.5, 0, Math.PI * 2); }
  else { ctx.rect(x - s / 2, y - s / 2, s, s); }
  ctx.fill();
  if (kind !== 'ring') ctx.stroke();
  if (kind === 'text') { ctx.fillStyle = '#101418'; ctx.font = `700 ${Math.round(s * 0.8)}px Barlow, 'Segoe UI', sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('T', x, y + s * 0.04); }
  ctx.restore();
}

// The poster with its legend: the symbol of each item on the map, and a band below with the name of the project, the size of the region,
// the scale, the north and how many items of each kind it has
function withLegend(map, b, mpp) {
  const p = app.project, W = map.width, kinds = legendKinds();
  const inside = (o) => Number.isFinite(o?.x) && Number.isFinite(o?.y) && o.x >= b.x0 && o.x <= b.x1 && o.y >= b.y0 && o.y <= b.y1;
  const fs = Math.max(14, Math.min(64, Math.round(W / 90))), pad = Math.round(fs * 0.9), s = Math.max(10, Math.round(fs * 0.75));
  const entries = [];
  const objects = (p.objects || []).filter(inside).length;
  if (objects) entries.push([null, null, translateText(plural(objects, 'objeto', 'objetos'))]);
  for (const [kind, color, shape, one, many] of kinds) {
    const list = (p[kind] || []).filter(inside);
    if (list.length) entries.push([shape, color, translateText(plural(list.length, one, many)), list]);
  }
  const cols = Math.max(1, Math.floor((W - pad * 2 - fs * 16) / (fs * 13))), rows = Math.ceil(entries.length / cols);
  const bandH = Math.round(pad * 2 + fs * 1.5 + fs * 1.4 + Math.max(rows, 1) * fs * 1.55 + fs * 0.4);
  const out = document.createElement('canvas');
  out.width = W; out.height = map.height + bandH;
  const ctx = out.getContext('2d');
  ctx.drawImage(map, 0, 0);
  // the symbols on the map
  for (const [shape, color, , list] of entries) for (const o of list || []) symbol(ctx, shape, (o.x - b.x0) / mpp, (b.y1 - o.y) / mpp, s, color);
  // the band
  const y0 = map.height;
  ctx.fillStyle = '#1b2229'; ctx.fillRect(0, y0, W, bandH);
  ctx.fillStyle = '#f0a630'; ctx.fillRect(0, y0, W, Math.max(2, Math.round(fs / 8)));
  const font = (w, k = 1) => `${w} ${Math.round(fs * k)}px Barlow, 'Segoe UI', sans-serif`;
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ctx.fillStyle = '#e6e2d8'; ctx.font = font(700, 1.3);
  ctx.fillText(String(p.name || 'SA Map Studio'), pad, y0 + pad);
  ctx.fillStyle = '#a8b1b8'; ctx.font = font(500, 0.85);
  const r = (v) => Math.round(v);
  ctx.fillText(t('{0} × {1} m · X de {2} a {3} · Y de {4} a {5}', r(b.x1 - b.x0), r(b.y1 - b.y0), r(b.x0), r(b.x1), r(b.y0), r(b.y1)), pad, y0 + pad + fs * 1.5);
  ctx.font = font(500, 0.9);
  entries.forEach(([shape, color, label], i) => {
    const cx = pad + (i % cols) * fs * 13, cy = y0 + pad + fs * 2.9 + Math.floor(i / cols) * fs * 1.55;
    if (shape) symbol(ctx, shape, cx + s / 2, cy + fs * 0.5, s, color);
    else { ctx.fillStyle = '#7d8892'; ctx.fillRect(cx, cy + fs * 0.5 - s / 2, s, s); }
    ctx.fillStyle = '#e6e2d8'; ctx.fillText(label, cx + s + fs * 0.5, cy);
  });
  // the scale (a round length about a fifth of the width) and the north, on the right
  const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const want = (W * 0.18) * mpp, len = nice.reduce((a, v) => (v <= want ? v : a), nice[0]), px = len / mpp;
  const sx = W - pad - fs * 2.6 - px, sy = y0 + bandH - pad - fs * 1.2;
  ctx.fillStyle = '#e6e2d8'; ctx.fillRect(sx, sy, px, Math.max(3, fs * 0.22));
  ctx.fillRect(sx, sy - fs * 0.3, Math.max(2, fs / 10), fs * 0.5); ctx.fillRect(sx + px - Math.max(2, fs / 10), sy - fs * 0.3, Math.max(2, fs / 10), fs * 0.5);
  ctx.font = font(600, 0.85); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText(`${len} m`, sx + px / 2, sy - fs * 0.35);
  const nx = W - pad - fs * 0.9, ny = sy - fs * 0.2;
  ctx.beginPath(); ctx.moveTo(nx, ny - fs * 1.6); ctx.lineTo(nx + fs * 0.6, ny); ctx.lineTo(nx, ny - fs * 0.45); ctx.lineTo(nx - fs * 0.6, ny); ctx.closePath();
  ctx.fillStyle = '#f0a630'; ctx.fill();
  ctx.fillStyle = '#e6e2d8'; ctx.textBaseline = 'bottom'; ctx.font = font(700, 0.7); ctx.fillText(t('Norte'), nx, ny - fs * 1.65);
  return out;
}

// ---------------------------------------------------------------------------  video: the camera
// A path of the video: the camera at t seconds, { pos, look }, and how long it is (seconds)
function ownPathCamera(path) {
  const k = path.keys, v = (o) => new THREE.Vector3(o.x, o.y, o.z);
  const spans = k.map((p, i) => (i ? Math.max(0.1, p.time / 1000) : 0)), total = spans.reduce((a, b) => a + b, 0);
  const pos = k.length > 1 ? new THREE.CatmullRomCurve3(k.map(p => v(p.pos)), false, 'centripetal') : null;
  const look = k.length > 1 ? new THREE.CatmullRomCurve3(k.map(p => v(p.look)), false, 'centripetal') : null;
  return {
    seconds: total,
    at(t) {
      if (!pos) return { pos: v(k[0].pos), look: v(k[0].look) };
      let i = 1, left = Math.max(0, Math.min(total, t));
      while (i < k.length - 1 && left > spans[i]) { left -= spans[i]; i++; }
      const u = (i - 1 + Math.min(1, left / spans[i])) / (k.length - 1);
      return { pos: pos.getPoint(u), look: look.getPoint(u) };
    },
  };
}

// A camera movement of the project (Multiplayer, ui/cameras.js): as its preview plays it, and as the game moves the camera
function projectMoveCamera(path) {
  const k = path.keys, v = (o) => new THREE.Vector3(o.x, o.y, o.z), ease = (x) => 0.5 - Math.cos(Math.PI * x) / 2;
  const total = k.slice(1).reduce((s, x) => s + Math.max(1, x.time) + x.hold, 0) / 1000;
  return {
    seconds: total,
    at(t) {
      let ms = t * 1000, i = 1;
      for (; i < k.length; i++) { const span = Math.max(1, k[i].time) + k[i].hold; if (ms < span) break; ms -= span; }
      if (i >= k.length) { i = k.length - 1; ms = k[i].time + k[i].hold; }
      const a = k[i - 1], b = k[i], u = Math.min(1, ms / Math.max(1, b.time)), f = b.cut === 'cut' ? u : ease(u);
      return { pos: v(a.pos).lerp(v(b.pos), f), look: v(a.look).lerp(v(b.look), f) };
    },
  };
}

function orbitCamera() {
  const cam = app.vp.camera, c = lookPoint(), p = cam.position;
  const r = Math.max(2, Math.hypot(p.x - c.x, p.y - c.y)), h = p.z - c.z, a0 = Math.atan2(p.y - c.y, p.x - c.x);
  const seconds = Math.max(2, Math.min(MAX_SECONDS, +opts.orbitTime || 12)), turns = Math.max(0.25, Math.min(10, +opts.orbitTurns || 1));
  const dir = opts.orbitCw ? -1 : 1;
  return {
    seconds,
    at(t) {
      const a = a0 + dir * Math.PI * 2 * turns * (t / seconds);
      return { pos: new THREE.Vector3(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, c.z + h), look: c.clone() };
    },
  };
}

// The path chosen in the panel: { own } (a path of the video) or { move } (a camera movement of the project)
function chosenPath() {
  const [kind, id] = String(opts.path || '').split(':');
  if (kind === 'cam' && app.project.mode !== 'sp') { const m = app.project.cameras?.paths?.find(x => x.id === id); if (m) return { move: m }; }
  const own = app.project.media.paths.find(x => x.id === id) || (kind !== 'cam' ? app.project.media.paths[0] : null);
  return own ? { own } : null;
}

// ---------------------------------------------------------------------------  video: recording
async function codecFor(width, height, fps, live = false) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const level = width * height > 2228224 ? (fps > 30 ? '51' : '50') : (fps > 30 ? '41' : '40');
  const bitrate = Math.round(Math.min(40e6, Math.max(2e6, width * height * fps * 0.12)));
  for (const [name, codec] of [['vp9', `vp09.00.${level}.08`], ['vp8', 'vp8']]) {
    const config = { codec, width, height, bitrate, framerate: fps, latencyMode: live ? 'realtime' : 'quality' };   // (live: someone plays while it records)
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { name, config }; } catch { /* the next one */ }
  }
  return null;
}

// What the browser of this window can record (the panel says it before a video is asked)
async function checkCodecs() {
  if (codecs) return codecs;
  const one = async (codec) => {
    try { return !!(await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6, framerate: 30 })).supported; } catch { return false; }
  };
  codecs = typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' ? { vp9: false, vp8: false } : { vp9: await one('vp09.00.40.08'), vp8: await one('vp8') };
  return codecs;
}

// During Test in editor every key is its own (ui/walkTest.js): it asks here first. true: what is being made took it
let takesKey = null;
export function mediaKey(e) {
  if (takesKey) return takesKey(e);
  // (a video of the test: Esc with the mouse free ends the video, and the test goes on)
  if (job?.kind !== 'video' || e.key !== 'Escape' || e.type !== 'keydown' || walkNow()?.mouse.held || walkNow()?.mouse.justFreed) return false;
  job.stop = true;
  return true;
}
// The free video: the user takes the camera to where it starts and says when (the button or Enter); false when given up (Esc)
function readyToFly() {
  return new Promise((done) => {
    const bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar media-bar';
    bar.setAttribute('role', 'status');
    const text = () => {
      bar.innerHTML = `<b>${esc(t('Câmera livre'))}</b><span class="media-bar-text">${esc(t('Leve a câmera ao começo do vídeo e grave: ela é movida como sempre no mapa'))}</span>`
        + `<button type="button" class="btn small primary" data-media-rec><svg><use href="#i-camera"/></svg>${esc(t('Gravar'))} (Enter)</button>`
        + `<button type="button" class="btn small" data-media-stop><svg><use href="#i-x"/></svg>${esc(t('Cancelar'))} (Esc)</button>`;
    };
    const end = (ok) => { window.removeEventListener('keydown', key, true); takesKey = null; bar.remove(); done(ok); };
    const key = (e) => {
      if (isTyping(e) || modalOpen() || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      end(e.key === 'Enter');
    };
    text();
    window.addEventListener('keydown', key, true);
    takesKey = (e) => {
      if (e.type !== 'keydown' || (e.key !== 'Enter' && e.key !== 'Escape') || (e.key === 'Escape' && (walkNow()?.mouse.held || walkNow()?.mouse.justFreed))) return false;
      end(e.key === 'Enter');
      return true;
    };
    bar.addEventListener('click', (e) => { if (e.target.closest('[data-media-rec]')) end(true); else if (e.target.closest('[data-media-stop]')) end(false); });
  });
}
// The camera of the free video a little behind the one of the user: the jerks of the mouse and of the wheel do not go into the video
function softCamera(fly, cam) {
  const s = { pos: cam.position.clone(), yaw: fly.yaw, pitch: fly.pitch };
  return (dt, draw) => {
    const u = 1 - Math.exp(-dt / 0.14), real = { pos: cam.position.clone(), yaw: fly.yaw, pitch: fly.pitch };
    if (s.pos.distanceTo(real.pos) > 80) { s.pos.copy(real.pos); s.yaw = real.yaw; s.pitch = real.pitch; }      // (sent to another place of the map)
    s.pos.lerp(real.pos, u);
    s.yaw += Math.atan2(Math.sin(real.yaw - s.yaw), Math.cos(real.yaw - s.yaw)) * u;
    s.pitch += (real.pitch - s.pitch) * u;
    fly.setPose(s.pos, s.yaw, s.pitch);
    cam.updateMatrixWorld();
    try { draw(); } finally { fly.setPose(real.pos, real.yaw, real.pitch); }
  };
}

const nextFrame = () => new Promise(res => {
  if (document.hidden) { setTimeout(res, 0); return; }
  requestAnimationFrame(() => setTimeout(res, 0));      // (the moving objects, the gates and the NPC previews move on the screen clock)
});

export async function recordVideo() {
  load();
  const [width, height] = String(opts.res).split('x').map(Number), fps = [24, 30, 60].includes(+opts.fps) ? +opts.fps : 30;
  const mode = opts.mode;
  let shot = null;
  if (mode === 'orbit') shot = orbitCamera();
  else if (mode === 'path') {
    const c = chosenPath();
    if (!c || (c.own && c.own.keys.length < 2) || (c.move && c.move.keys.length < 2)) { toast(t('O caminho precisa de pelo menos 2 pontos.'), 'warn', 5000); return; }
    shot = c.own ? ownPathCamera(c.own) : projectMoveCamera(c.move);
  }
  const codec = await codecFor(width, height, fps, !shot);
  if (!codec) { toast(t('O navegador desta janela não grava vídeo nesse tamanho (falta o WebCodecs com VP9 ou VP8).'), 'error', 7000); return; }
  if (!begin('video')) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  const vp = app.vp, r = vp.renderer, cv = r.domElement, cam = vp.camera, fly = vp.fly;
  if (mode === 'walk') {
    if (!walking()) walkHere({ video: true });
    for (let i = 0; i < 100 && !walking(); i++) await sleep(50);
    if (!walking()) { job = null; toast(t('O Testar no editor não começou: aponte a câmera para o chão.'), 'warn', 5000); return; }
  }
  if (mode === 'free') {
    // (during the test it is the free camera of the test, and the test goes on)
    walkNow()?.tools.startFree(); walkNow()?.mouse.grab();
    if (!await readyToFly()) { job = null; return; }
  }
  const total = shot ? Math.max(1, Math.round(Math.min(MAX_SECONDS, shot.seconds) * fps)) : MAX_SECONDS * fps;
  const saved = { ratio: r.getPixelRatio(), pos: cam.position.clone(), yaw: fly.yaw, pitch: fly.pitch, fly: fly.enabled };
  const writer = new WebmWriter({ width, height, fps, codec: codec.name });
  let failed = null, frames = 0;
  const enc = new VideoEncoder({ output: (chunk) => writer.add(chunk), error: (e) => { failed = e; } });
  enc.configure(codec.config);
  const bar = makeBar(mode === 'walk' ? t('Gravando o Testar no editor') : mode === 'free' ? t('Gravando a câmera livre') : t('Vídeo'));
  const onEsc = (e) => { if (e.key === 'Escape' && !modalOpen() && job) { job.stop = true; e.preventDefault(); e.stopImmediatePropagation(); } };
  if (mode === 'free') window.addEventListener('keydown', onEsc, true);
  const t0 = performance.now(), clock0 = performance.now();
  await withEnv(async () => {
    const marks = gameOnly(opts.markers, kindsNow());
    vp.capture = true;
    r.setPixelRatio(1);                                      // (the frames have the size of the video, whatever the screen)
    r.setSize(width, height, false);
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
    cv.classList.add('media-capture');
    const game = mode === 'walk' ? walkNow()?.scr : null;    // (the test in the editor is recorded with the screen of the game over the map)
    game?.record([width, height]);
    const test = mode === 'walk' ? null : walkNow();
    if (test && shot) test.filming = true;                   // (the test goes on, and its camera leaves this one alone)
    if (shot) fly.enabled = false;
    // (with the cinematic movement of the View menu on, the camera itself moves softly already; the option off takes it off the video)
    const cinema = fly.smooth;
    if (mode === 'free' && !opts.smooth) fly.setSmooth(false, fly.softness);
    const soft = mode === 'free' && opts.smooth && !cinema ? softCamera(fly, cam) : null, st = app.streamer;
    const place = (i) => {
      if (!shot) return;
      const s = shot.at(i / fps);
      cam.position.copy(s.pos);
      cam.up.set(0, 0, 1);
      cam.lookAt(s.look);
      cam.updateMatrixWorld();
    };
    try {
      // before the first frame: the map where the camera starts, with the time and weather of the video
      setClock(clock0);
      place(0);
      await settle(cam, 8000, () => job.stop);
      vp.step(0);
      for (let i = 0; i < total && !job.stop && !failed; i++) {
        if (mode === 'walk' ? !walking() : test?.gone) break;                 // (the test this video was in ended)
        setClock(clock0 + i * 1000 / fps);
        await nextFrame();
        place(i);
        vp.step(1 / fps);
        if (shot) await settle(cam, 4000, () => job.stop);   // (each frame waits for the models of the map where the camera is)
        else if (mode === 'free' && (st.stats.pending > 0 || st.loading > 0)) await settle(cam, 300, () => job.stop);   // (a little, so the camera still answers)
        marks.pass();
        if (soft) soft(1 / fps, () => vp.draw()); else vp.draw();
        const frame = new VideoFrame(game ? game.frame(cv) : cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();
        frames = i + 1;
        while (enc.encodeQueueSize > 2 && !failed) await sleep(2);
        const spent = (performance.now() - t0) / 1000;
        if (shot) bar.set(frames / total, t('Quadro {0} de {1} · faltam {2}', frames, total, clockText(spent / frames * (total - frames))));
        else bar.set(frames / total, t('{0} de vídeo · Esc ou Parar termina', clockText(frames / fps)));
        if (!shot) {                                            // (what the user moves never goes faster than the real clock)
          const due = t0 + frames * 1000 / fps - performance.now();
          if (due > 0) await sleep(due);
        }
      }
      if (!failed) await enc.flush();
    } catch (e) { failed = e; } finally {
      try { enc.close(); } catch { /* closed */ }
      setClock(null);
      marks.restore();
      cv.classList.remove('media-capture');
      vp.capture = false;
      r.setPixelRatio(saved.ratio);
      vp._lastW = 0;
      vp.resize(true);                                        // (the size of the screen again, and its aspect)
      game?.record(null);
      if (test && !test.gone) { test.filming = false; test.scr.fit(); }
      fly.setSmooth(cinema, fly.softness);
      if (shot && !test?.gone) { fly.enabled = saved.fly; fly.setPose(saved.pos, saved.yaw, saved.pitch); }
      app.streamer?.invalidate?.();
      vp.requestRender();
    }
  }).catch(e => { failed = failed || e; });
  window.removeEventListener('keydown', onEsc, true);
  bar.remove();
  const stopped = job?.stop;
  job = null;
  if (failed) { toast(t('Não foi possível gravar o vídeo: {0}', failed.message || failed), 'error', 7000); return; }
  if (!frames) { toast(t('Vídeo parado: nada foi gravado.'), 'warn'); return; }
  const blob = writer.finish(), name = fileName('webm');
  saveBlob(blob, name);
  toast(stopped && mode !== 'free' ? t('Vídeo parado e salvo: {0} ({1})', name, clockText(frames / fps)) : t('Vídeo salvo: {0} ({1})', name, clockText(frames / fps)), 'ok', 6000);
}

// ---------------------------------------------------------------------------  the camera paths of the videos (a state of the project)
function changePaths(fn) {
  const p = app.project;
  if (!p) return;
  fn(p.media);
  p.media = normalizeMedia(p.media);
  p.touch('media');
  renderPaths();
}
const camNow = () => {
  const cam = app.vp.camera, dir = cam.getWorldDirection(new THREE.Vector3());
  const r2 = (v) => Math.round(v * 100) / 100, at = cam.position;
  return { pos: { x: r2(at.x), y: r2(at.y), z: r2(at.z) }, look: { x: r2(at.x + dir.x * 20), y: r2(at.y + dir.y * 20), z: r2(at.z + dir.z * 20) } };
};
const newId = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function renderPaths() {
  const sel = $('#mediaPath');
  if (!sel || !app.project) return;
  const own = app.project.media.paths, moves = app.project.mode !== 'sp' ? app.project.cameras?.paths || [] : [];
  const have = new Set([...own.map(p => 'own:' + p.id), ...moves.map(m => 'cam:' + m.id)]);
  if (!have.has(opts.path)) opts.path = own[0] ? 'own:' + own[0].id : moves[0] ? 'cam:' + moves[0].id : '';
  const ownList = own.map(p => `<option value="own:${esc(p.id)}" translate="no">${esc(p.name)}</option>`).join('');
  // (with the camera movements of the project beside them, the paths of the video get their own group)
  sel.innerHTML = (own.length ? (moves.length ? `<optgroup label="${esc(t('Caminhos do vídeo'))}">${ownList}</optgroup>` : ownList) : '')
    + (moves.length ? `<optgroup label="${esc(t('Movimentos de câmera do projeto'))}">${moves.map(m => `<option value="cam:${esc(m.id)}" translate="no">${esc(m.name)}</option>`).join('')}</optgroup>` : '')
    + (!own.length && !moves.length ? `<option value="" disabled selected>${esc(t('Nenhum caminho ainda'))}</option>` : '');
  sel.value = opts.path;
  const c = chosenPath(), path = c?.own, list = $('#mediaPoints');
  $('#mediaPathName').value = path ? path.name : c?.move ? c.move.name : '';
  $('#mediaPathName').disabled = !path;
  $('#mediaPathDel').disabled = !path;
  $('#mediaPointAdd').hidden = !!c?.move;
  if (c?.move) {
    list.innerHTML = '';
    const s = projectMoveCamera(c.move).seconds;
    $('#mediaPathInfo').textContent = `${translateText(plural(c.move.keys.length, 'ponto', 'pontos'))} · ${t('{0} s', Math.round(s * 10) / 10)} · ${t('Este movimento é editado na janela Câmeras.')}`;
    return;
  }
  const num = (v) => `<span class="num-step"><input type="number" step="0.5" min="0.1" max="600" value="${v}" aria-label="${esc(t('Segundos até este ponto'))}" data-point-time><span class="vec-arrows"><button type="button" class="vec-arrow-btn up" data-num-step="1" title="${esc(t('Aumentar'))}" aria-label="${esc(t('Aumentar'))}" tabindex="-1">▲</button><button type="button" class="vec-arrow-btn down" data-num-step="-1" title="${esc(t('Diminuir'))}" aria-label="${esc(t('Diminuir'))}" tabindex="-1">▼</button></span></span>`;
  list.innerHTML = (path?.keys || []).map((k, i) => `<div class="media-point" data-point="${i}"><span>${esc(i ? t('Ponto {0}, segundos até ele', i + 1) : t('Ponto 1 (início)'))}</span>${i ? num(Math.round(k.time / 100) / 10) : '<span></span>'}`
    + `<button type="button" class="btn small" data-point-go title="${esc(t('Leva a câmera a este ponto'))}">${esc(t('Ir'))}</button>`
    + `<button type="button" class="btn small" data-point-set title="${esc(t('Troca o ponto pela posição e direção atuais da câmera'))}">${esc(t('Usar a câmera'))}</button>`
    + `<button type="button" class="btn icon small" data-point-del title="${esc(t('Apagar o ponto'))}" aria-label="${esc(t('Apagar o ponto'))}"><svg><use href="#i-x"/></svg></button></div>`).join('');
  const s = path ? ownPathCamera(path).seconds : 0;
  $('#mediaPathInfo').textContent = path ? `${translateText(plural(path.keys.length, 'ponto', 'pontos'))} · ${t('{0} s', Math.round(s * 10) / 10)}` : t('Crie um caminho: ele começa onde a câmera está.');
}

function pathEvents() {
  $('#mediaPath').addEventListener('change', (e) => { opts.path = e.target.value; save(); renderPaths(); info(); });
  $('#mediaPathName').addEventListener('change', (e) => {
    const c = chosenPath(), name = e.target.value.trim().slice(0, 60);
    if (c?.own && name) changePaths(() => { c.own.name = name; });
  });
  $('#mediaPathNew').addEventListener('click', () => {
    const id = newId();
    changePaths(m => { m.paths.push({ id, name: t('Caminho {0}', m.paths.length + 1), keys: [{ ...camNow(), time: 0 }] }); });
    opts.path = 'own:' + id; save(); renderPaths(); info();
  });
  $('#mediaPathDel').addEventListener('click', () => {
    const c = chosenPath();
    if (c?.own) { changePaths(m => { m.paths = m.paths.filter(p => p.id !== c.own.id); }); opts.path = ''; save(); renderPaths(); info(); }
  });
  $('#mediaPointAdd').addEventListener('click', () => {
    let c = chosenPath();
    if (!c?.own) { $('#mediaPathNew').click(); return; }
    changePaths(() => { c.own.keys.push({ ...camNow(), time: 4000 }); });
    info();
  });
  const list = $('#mediaPoints');
  list.addEventListener('change', (e) => {
    const row = e.target.closest('[data-point]'), c = chosenPath();
    if (!row || !c?.own || !e.target.matches('[data-point-time]')) return;
    const k = c.own.keys[+row.dataset.point], v = parseFloat(String(e.target.value).replace(',', '.'));
    if (k && Number.isFinite(v)) changePaths(() => { k.time = Math.round(Math.max(0.1, Math.min(600, v)) * 1000); });
    info();
  });
  list.addEventListener('click', (e) => {
    const row = e.target.closest('[data-point]'), c = chosenPath();
    if (!row || !c?.own || e.target.closest('[data-num-step]')) return;
    const i = +row.dataset.point, k = c.own.keys[i];
    if (!k) return;
    if (e.target.closest('[data-point-go]')) { app.vp.fly.setPose(new THREE.Vector3(k.pos.x, k.pos.y, k.pos.z), 0, 0); app.vp.fly.lookAt(new THREE.Vector3(k.look.x, k.look.y, k.look.z)); app.vp.requestRender(); }
    else if (e.target.closest('[data-point-set]')) changePaths(() => { Object.assign(k, camNow()); });
    else if (e.target.closest('[data-point-del]')) { changePaths(() => { c.own.keys.splice(i, 1); if (c.own.keys[0]) c.own.keys[0].time = 0; }); info(); }
  });
}

// ---------------------------------------------------------------------------  the window
function showTab(tab) {
  opts.tab = ['photo', 'poster', 'video'].includes(tab) ? tab : 'photo';
  for (const b of $$('#mediaTabs [data-media-tab]')) { const on = b.dataset.mediaTab === opts.tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); }
  for (const p of $$('#dlgMedia [data-media-panel]')) p.hidden = p.dataset.mediaPanel !== opts.tab;
  if (opts.tab === 'video') checkCodecs().then(info);
  info();
}

function fill() {
  $('#mediaEnvOwn').checked = opts.envOwn;
  $('#mediaTime').value = opts.time;
  $('#mediaWeather').value = opts.weather;
  $('#mediaMarkers').checked = opts.markers;
  $('#mediaScreen').checked = opts.screen;
  $('#mediaScreenRow').hidden = !walking();
  $('#mediaRegion').value = opts.region;
  $('#mediaAround').value = opts.around;
  $('#mediaMargin').value = opts.margin;
  $('#mediaPosterSize').value = String(opts.posterSize);
  $('#mediaLegend').checked = opts.legend;
  $('#mediaMode').value = opts.mode;
  $('#mediaOrbitTime').value = opts.orbitTime;
  $('#mediaOrbitTurns').value = opts.orbitTurns;
  $('#mediaOrbitCw').checked = opts.orbitCw;
  $('#mediaSmooth').checked = opts.smooth;
  $('#mediaRes').value = opts.res;
  $('#mediaFps').value = String(opts.fps);
  for (const b of $$('#mediaScale [data-scale]')) { const on = +b.dataset.scale === +opts.scale; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); }
  showWeathers($('#dlgMedia'));
}

// The region of the poster in the four fields, from the choice (a typed field stays until the choice changes)
function fillRegion() {
  const b = regionOf(opts.region);
  for (const [id, k] of [['#mediaX0', 'x0'], ['#mediaX1', 'x1'], ['#mediaY0', 'y0'], ['#mediaY1', 'y1']]) $(id).value = b ? Math.round(b[k]) : '';
  info();
}

function info() {
  const { width, height } = photoSize();
  $('#mediaPhotoInfo').textContent = t('{0} × {1} pixels', width, height);
  const key = keysOf('media.photo')[0];
  $('#mediaQuickNote').textContent = key ? t('A foto rápida ({0}) usa estes ajustes. As fotos e os vídeos vão para a pasta de downloads.', showKey(key)) : t('As fotos e os vídeos vão para a pasta de downloads.');
  $('#mediaEnvFields').hidden = !opts.envOwn;
  $('#mediaAround').closest('label').hidden = opts.region !== 'camera';
  const b = posterBox();
  if (b) {
    const s = posterSize(b);
    $('#mediaPosterInfo').textContent = t('{0} × {1} m · imagem de {2} × {3} pixels · {4} m por pixel', Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0), s.width, s.height, Math.round(s.mpp * 100) / 100);
  } else $('#mediaPosterInfo').textContent = opts.region === 'selection' && !(app.editor?.selection || []).length ? t('Nenhum item selecionado.') : t('A região do pôster precisa ter de 5 a 6000 m de cada lado.');
  for (const m of $$('#dlgMedia [data-media-mode]')) m.hidden = m.dataset.mediaMode !== opts.mode;
  const [w, h] = String(opts.res).split('x').map(Number), mb = Math.max(1, Math.round(w * h * opts.fps * 0.12 * 10 / 8 / 1e6));
  const no = codecs && !codecs.vp9 && !codecs.vp8;
  $('#mediaNoVideo').hidden = !no;
  $('#mediaNoVideo').textContent = t('O navegador desta janela não grava vídeo (falta o WebCodecs com VP9 ou VP8). A foto e o pôster funcionam.');
  $('#mediaVideoGo').disabled = !!no;
  $('#mediaVideoInfo').hidden = !!no;          // (no file is made without the encoder)
  let len = '';
  if (opts.mode === 'orbit') len = t('{0} s', Math.max(2, Math.min(MAX_SECONDS, +opts.orbitTime || 12)));
  else if (opts.mode === 'path' && app.project) { const c = chosenPath(); if (c) len = t('{0} s', Math.round((c.own ? ownPathCamera(c.own) : projectMoveCamera(c.move)).seconds * 10) / 10); }
  $('#mediaVideoInfo').textContent = [t('Arquivo WebM ({0}), cerca de {1} MB a cada 10 s', codecs && !codecs.vp9 && codecs.vp8 ? 'VP8' : 'VP9', mb), len && t('Duração: {0}', len)].filter(Boolean).join(' · ');
}

export function openMedia(tab) {
  const dlg = $('#dlgMedia');
  if (!dlg || !app.project) return;
  walkNow()?.mouse.release();
  load();
  fill();
  renderPaths();
  fillRegion();
  showTab(tab || opts.tab);
  $('#popView').hidden = true;
  if (!dlg.open) dlg.showModal();
  openScope('media', { win: dlg });
}

export function setupMedia() {
  const dlg = $('#dlgMedia');
  if (!dlg) return;
  load();
  bindNumSteps(dlg);
  dlg.addEventListener('close', () => closeScope('media'));
  $('#btnMedia')?.addEventListener('click', () => openMedia());
  $('#btnQuickPhoto')?.addEventListener('click', () => { $('#popView').hidden = true; quickPhoto(); });
  $('#mediaTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-media-tab]'); if (b) { showTab(b.dataset.mediaTab); save(); } });
  $('#mediaScale').addEventListener('click', (e) => { const b = e.target.closest('[data-scale]'); if (!b) return; opts.scale = +b.dataset.scale; save(); fill(); info(); });
  const bind = (id, key, read = (el) => el.value) => $(id).addEventListener('change', (e) => { opts[key] = read(e.target); save(); info(); });
  bind('#mediaEnvOwn', 'envOwn', el => el.checked);
  bind('#mediaTime', 'time', el => el.value || '12:00');
  bind('#mediaWeather', 'weather', el => Math.max(0, Math.min(45, parseInt(el.value, 10) || 0)));
  bind('#mediaMarkers', 'markers', el => el.checked);
  bind('#mediaScreen', 'screen', el => el.checked);
  bind('#mediaPosterSize', 'posterSize', el => +el.value);
  bind('#mediaLegend', 'legend', el => el.checked);
  bind('#mediaMode', 'mode', el => el.value);
  bind('#mediaOrbitTime', 'orbitTime', el => Math.max(2, Math.min(MAX_SECONDS, +el.value || 12)));
  bind('#mediaOrbitTurns', 'orbitTurns', el => Math.max(0.25, Math.min(10, +el.value || 1)));
  bind('#mediaOrbitCw', 'orbitCw', el => el.checked);
  bind('#mediaSmooth', 'smooth', el => el.checked);
  bind('#mediaRes', 'res', el => el.value);
  bind('#mediaFps', 'fps', el => +el.value);
  for (const [id, key, lo, hi, def] of [['#mediaAround', 'around', 50, 6000, 400], ['#mediaMargin', 'margin', 0, 500, 20]]) {
    $(id).addEventListener('change', (e) => { opts[key] = Math.max(lo, Math.min(hi, +e.target.value || def)); save(); fillRegion(); });
  }
  $('#mediaRegion').addEventListener('change', (e) => { opts.region = e.target.value; save(); fillRegion(); });
  for (const id of ['#mediaX0', '#mediaX1', '#mediaY0', '#mediaY1']) $(id).addEventListener('input', info);
  $('#mediaPhotoGo').addEventListener('click', () => takePhoto());
  $('#mediaPosterGo').addEventListener('click', () => makePoster());
  $('#mediaVideoGo').addEventListener('click', () => recordVideo());
  pathEvents();
  app.on('project', () => { if (dlg.open) { renderPaths(); fillRegion(); } });
  app.on('project-change', () => { if (dlg.open) renderPaths(); });
  onLanguageChange(() => { if (dlg.open) { renderPaths(); info(); } });
}
