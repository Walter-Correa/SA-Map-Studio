// SPDX-License-Identifier: MPL-2.0
// Drawing on the radar: GangZones made from the selected objects seen from above, from a PNG or JPG picture
// reduced to a few colours, or from a text. The result is shown over the map before it is made, can be moved and
// resized there, and becomes one group of zones (one undo). The arithmetic is in world/zoneArt.js.
import { gridRects, makePalette, gridFromPixels, cornerColor, fitDetail, rasterTriangles, rectsToWorld, MAX_GANG_ZONES } from '../world/zoneArt.js';
import { hexAndAlphaToGzColor, gzColorToRgba } from '../world/gangzones.js';
import { loadGtaFonts, gtaFontsReady, layoutTextDraw, drawTextDraw, TD_SCREEN, TD_WIDTH, TD_HEIGHT } from '../editor/tdrender.js';
import { t } from './i18n.js';
import { toast, esc } from './common.js';

const WORLD = 3000;
const LIMITS = { min: 4, image: 200, objects: 200, text: 60 };
// Fonts of Windows (the editor runs on it) and the four TextDraw fonts of the game (fonts.txd of the GTA folder)
const FONTS = {
  sans: '"Arial Black", "Segoe UI", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'Consolas, "Courier New", monospace',
  narrow: 'Impact, "Arial Narrow", sans-serif',
  wide: 'Verdana, Tahoma, sans-serif',
  tech: 'Bahnschrift, "Segoe UI", sans-serif',
  script: '"Segoe Script", "Brush Script MT", cursive',
  hand: '"Segoe Print", "Ink Free", cursive',
  comic: '"Comic Sans MS", "Segoe Print", cursive',
};
const GAME_FONTS = { gta3: 3, gta0: 0, gta2: 2, gta1: 1 };   // TextDrawFont: Pricedown, Gothic, Bank Gothic, Chalet

let H = null;        // hooks of the GangZone window: { app, dialogEl, worldToCanvas, canvasToWorld, redraw, viewCenter, existing, create }
let panel = null;
const st = {
  open: false, source: 'image',
  img: null, imgName: '', imgAlpha: false, palette: null, paletteKey: '',
  colors: 6, dropBg: true,
  text: 'SA MAP', font: 'sans', bold: true,
  detail: { image: 64, objects: 64, text: 16 },
  color: '#FF3030', alpha: 70,
  fit: false, budget: 200,
  center: { x: 0, y: 0 }, width: 800, imageWidth: 800, letterH: 160,   // letterH: height of a line of text, in metres
  centers: { image: null, text: null, objects: null },   // where each source is, kept while another one is shown
  tris: null, box: null, objCount: 0, objWidth: 400, objReal: false,   // objReal: the objects where they are, at their size
  grid: null, rects: null, used: 0, zones: [],
};
let drag = null;     // { mode: 'move', sx, sy, cx, cy } or { mode: 'size', corner, ax, ay } (ax, ay: the corner that stays)
let rebuildQueued = false;

export const radarDrawingOpen = () => st.open;

export function initRadarDrawing(hooks) {
  H = hooks;
  panel = H.dialogEl.querySelector('#gzArtPanel');
  if (!panel) return;
  const q = (id) => panel.querySelector(id);
  H.dialogEl.querySelector('#gzBtnArt')?.addEventListener('click', openPanel);
  q('#gzArtClose').onclick = closePanel;
  q('#gzArtCancel').onclick = closePanel;
  q('#gzArtCreate').onclick = create;
  for (const b of panel.querySelectorAll('[data-art-source]')) b.onclick = () => setSource(b.dataset.artSource);
  const file = q('#gzArtFile');
  q('#gzArtPick').onclick = () => file.click();
  file.onchange = () => { if (file.files?.[0]) loadImage(file.files[0]); file.value = ''; };
  const num = (id, fn) => { const el = q(id); el.oninput = () => fn(el); };
  num('#gzArtColors', (el) => { st.colors = clampInt(el.value, 1, 16); q('#gzArtColorsVal').textContent = st.colors; queueRebuild(); });
  q('#gzArtDropBg').onchange = (e) => { st.dropBg = e.target.checked; queueRebuild(); };
  q('#gzArtText').oninput = (e) => { st.text = e.target.value; queueRebuild(); };
  const fontSel = q('#gzArtFont');
  fontSel.onchange = (e) => {
    st.font = FONTS[e.target.value] || GAME_FONTS[e.target.value] !== undefined ? e.target.value : 'sans';
    syncBold();
    queueRebuild();
  };
  q('#gzArtReal').onclick = () => { st.objReal = true; place(); };
  q('#gzArtBold').onchange = (e) => { st.bold = e.target.checked; queueRebuild(); };
  num('#gzArtDetail', (el) => { st.detail[st.source] = clampInt(el.value, LIMITS.min, LIMITS[st.source]); queueRebuild(); });
  q('#gzArtColor').oninput = (e) => { st.color = e.target.value; place(); };
  num('#gzArtAlpha', (el) => { st.alpha = clampInt(el.value, 5, 100); q('#gzArtAlphaVal').textContent = st.alpha + '%'; place(); });
  q('#gzArtFit').onchange = (e) => { st.fit = e.target.checked; q('#gzArtBudget').disabled = !st.fit; queueRebuild(); };
  q('#gzArtBudget').onchange = (e) => { st.budget = clampInt(e.target.value, 1, MAX_GANG_ZONES); e.target.value = st.budget; queueRebuild(); };
  const pos = () => {
    // (an emptied field keeps the value it had)
    const val = (id, old, lo, hi) => (q(id).value.trim() === '' ? old : clampNum(q(id).value, lo, hi));
    st.center.x = val('#gzArtX', st.center.x, -WORLD, WORLD);
    st.center.y = val('#gzArtY', st.center.y, -WORLD, WORLD);
    st.width = val('#gzArtWidth', st.width, 10, 6000);
    st.objReal = false;
    widthChanged();
    place();
    for (const [id, v] of [['#gzArtX', st.center.x], ['#gzArtY', st.center.y], ['#gzArtWidth', st.width]]) q(id).value = Math.round(v * 10) / 10;
  };
  for (const id of ['#gzArtX', '#gzArtY', '#gzArtWidth']) q(id).onchange = pos;
  setupMouse();
}

// the width typed or dragged sets the size of the letters of a text
function widthChanged() {
  if (st.source === 'text' && st.grid) st.letterH = st.width / st.grid.cols * st.used;
  if (st.source === 'image') st.imageWidth = st.width;
  if (st.source === 'objects') st.objWidth = st.width;
}

// The game fonts are drawn from their bitmaps: there is no bold
function syncBold() {
  const bold = panel.querySelector('#gzArtBold');
  const game = GAME_FONTS[st.font] !== undefined;
  bold.disabled = game;
  bold.closest('label')?.classList.toggle('disabled', game);
}

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));

function openPanel() {
  st.open = true;
  H.dialogEl.querySelector('.gz-sidebar')?.classList.add('gz-art-mode');
  panel.hidden = false;
  const c = H.viewCenter();
  // a picture and a text start in the middle of the map shown; the objects where they are (readSelection)
  st.centers = { image: { x: Math.round(c.x), y: Math.round(c.y) }, text: { x: Math.round(c.x), y: Math.round(c.y) }, objects: null };
  st.center = null;
  st.budget = Math.max(1, Math.min(st.budget, MAX_GANG_ZONES - H.existing()));
  // the names of the groups of fonts (the page translates texts, not the label of an optgroup)
  const groups = panel.querySelectorAll('#gzArtFont optgroup');
  if (groups[0]) groups[0].label = t('Fontes do Windows');
  if (groups[1]) groups[1].label = t('Fontes do jogo (TextDraw)');
  readSelection();
  syncBold();
  // with objects selected in the editor they are the natural start
  setSource(st.objCount ? 'objects' : st.source);
}

function closePanel() {
  st.open = false;
  st.tris = null;                                   // (taken again from the selection when it opens)
  drag = null;
  H.dialogEl.querySelector('#gzCanvas')?.style.removeProperty('cursor');
  panel.hidden = true;
  H.dialogEl.querySelector('.gz-sidebar')?.classList.remove('gz-art-mode');
  H.redraw();
}

export function closeRadarDrawing() { if (st.open) closePanel(); }

function setSource(src) {
  if (st.center) st.centers[st.source] = st.center;
  st.source = ['image', 'text', 'objects'].includes(src) ? src : 'image';
  st.center = { ...(st.centers[st.source] || st.centers.image || { x: 0, y: 0 }) };
  for (const b of panel.querySelectorAll('[data-art-source]')) b.classList.toggle('active', b.dataset.artSource === st.source);
  for (const el of panel.querySelectorAll('[data-art-only]')) el.hidden = !el.dataset.artOnly.split(' ').includes(st.source);
  const d = panel.querySelector('#gzArtDetail');
  d.max = LIMITS[st.source];
  d.value = st.detail[st.source];
  panel.querySelector('#gzArtDetailName').textContent = st.source === 'text' ? t('Detalhe (quadrados por linha)') : t('Detalhe (quadrados no lado maior)');
  if (st.source === 'text' && !panel.querySelector('#gzArtText').value) panel.querySelector('#gzArtText').value = st.text;
  syncFields();
  queueRebuild();
}

function syncFields() {
  const q = (id) => panel.querySelector(id);
  q('#gzArtColors').value = st.colors; q('#gzArtColorsVal').textContent = st.colors;
  q('#gzArtDropBg').checked = st.dropBg;
  q('#gzArtColor').value = st.color;
  q('#gzArtAlpha').value = st.alpha; q('#gzArtAlphaVal').textContent = st.alpha + '%';
  q('#gzArtFit').checked = st.fit; q('#gzArtBudget').value = st.budget; q('#gzArtBudget').disabled = !st.fit;
  q('#gzArtBold').checked = st.bold;
  syncPlacementFields();
}
function syncPlacementFields() {
  const q = (id) => panel.querySelector(id);
  if (document.activeElement !== q('#gzArtX')) q('#gzArtX').value = Math.round(st.center.x * 10) / 10;
  if (document.activeElement !== q('#gzArtY')) q('#gzArtY').value = Math.round(st.center.y * 10) / 10;
  if (document.activeElement !== q('#gzArtWidth')) q('#gzArtWidth').value = Math.round(st.width * 10) / 10;
}

// ---------- Sources ----------

// The selected objects (and vehicles) of the 3D editor, as triangles seen from above
function readSelection() {
  const ed = H.app.editor;
  const tris = [];
  let count = 0;
  const box = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
  for (const uid of ed?.selection || []) {
    const node = ed.nodes?.get(uid);
    if (!node) continue;
    node.updateMatrixWorld?.(true);
    let any = false;
    node.traverse((m) => {
      if (!m.isMesh || !m.visible || m.userData?.noPick || !m.geometry?.attributes?.position) return;
      const pos = m.geometry.attributes.position, idx = m.geometry.index, e = m.matrixWorld.elements;
      const X = (i) => e[0] * pos.getX(i) + e[4] * pos.getY(i) + e[8] * pos.getZ(i) + e[12];
      const Y = (i) => e[1] * pos.getX(i) + e[5] * pos.getY(i) + e[9] * pos.getZ(i) + e[13];
      const n = idx ? idx.count : pos.count;
      for (let k = 0; k + 2 < n; k += 3) {
        for (let v = 0; v < 3; v++) {
          const i = idx ? idx.getX(k + v) : k + v;
          const x = X(i), y = Y(i);
          tris.push(x, y);
          if (x < box.minx) box.minx = x; if (x > box.maxx) box.maxx = x;
          if (y < box.miny) box.miny = y; if (y > box.maxy) box.maxy = y;
        }
      }
      any = true;
    });
    if (any) count++;
  }
  st.objCount = count;
  st.tris = count ? tris : null;
  st.box = count ? box : null;
  if (count) {
    // they start over where they are, at their size (the zones are where the objects are); moved or resized on the map, the
    // "real size and place" button takes them back
    st.centers.objects = { x: Math.round((box.minx + box.maxx) / 2), y: Math.round((box.miny + box.maxy) / 2) };
    st.objReal = true;
    st.objWidth = Math.max(10, Math.min(6000, Math.round(box.maxx - box.minx)));
  }
  const note = panel.querySelector('#gzArtObjNote');
  if (note) note.textContent = count ? t('Objetos selecionados no editor: {0}. A prévia começa no tamanho e no lugar reais deles; mova e mude o tamanho no mapa.', count)
    : t('Nenhum objeto selecionado: feche esta janela, selecione objetos no editor e volte.');
  panel.querySelector('#gzArtReal').hidden = !count;
}

function loadImage(file) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) { toast(t('Use uma imagem PNG ou JPG.'), 'warn'); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    st.img = img;
    st.imgName = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    st.paletteKey = '';
    // a picture with transparent parts already has its background out; a JPG has the background of the corners
    const c = document.createElement('canvas');
    c.width = Math.min(128, img.naturalWidth); c.height = Math.min(128, img.naturalHeight);
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, c.width, c.height);
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
    st.imgAlpha = clear > d.length / 4 * 0.01;
    st.dropBg = !st.imgAlpha;
    panel.querySelector('#gzArtDropBg').checked = st.dropBg;
    panel.querySelector('#gzArtFileName').textContent = file.name;
    URL.revokeObjectURL(url);
    queueRebuild();
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast(t('Não foi possível abrir a imagem.'), 'error'); };
  img.src = url;
}

function imageGrid(detail) {
  const img = st.img;
  const a = img.naturalWidth / img.naturalHeight;
  const cols = a >= 1 ? detail : Math.max(1, Math.round(detail * a));
  const rows = a >= 1 ? Math.max(1, Math.round(detail / a)) : detail;
  const key = st.imgName + '|' + img.naturalWidth + 'x' + img.naturalHeight + '|' + st.colors;
  if (st.paletteKey !== key) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.min(160, img.naturalWidth)); c.height = Math.max(1, Math.round(c.width / a));
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, c.width, c.height);
    st.palette = makePalette(cx.getImageData(0, 0, c.width, c.height).data, st.colors);
    st.paletteKey = key;
  }
  const c = document.createElement('canvas');
  c.width = cols; c.height = rows;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true;
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(img, 0, 0, cols, rows);
  const grid = gridFromPixels(cx.getImageData(0, 0, cols, rows).data, cols, rows, st.palette || [[255, 255, 255]]);
  if (st.dropBg) {
    const bg = cornerColor(grid);
    if (bg >= 0) for (let i = 0; i < grid.cells.length; i++) if (grid.cells[i] === bg) grid.cells[i] = -1;
  }
  return grid;
}

function textGrid(detail) {
  const lines = String(st.text || '').split('\n').map(s => s.replace(/\s+$/, ''));
  while (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  if (!lines.join('').trim()) return null;
  if (GAME_FONTS[st.font] !== undefined) return gameTextGrid(lines, detail, GAME_FONTS[st.font]);
  const size = detail * 1.25;   // letters fill about 80% of the font size
  const font = `${st.bold ? 'bold ' : ''}${size}px ${FONTS[st.font]}`;
  const c = document.createElement('canvas');
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.font = font;
  const lineH = Math.ceil(size * 1.1);
  const w = Math.max(...lines.map(l => cx.measureText(l).width));
  c.width = Math.max(1, Math.ceil(w) + 2);
  c.height = Math.max(1, lineH * lines.length + 2);
  cx.font = font;
  cx.textBaseline = 'top';
  cx.fillStyle = '#fff';
  lines.forEach((l, i) => cx.fillText(l, 1, 1 + i * lineH));
  return trimmedGrid(c, cx);
}

// A text in a TextDraw font of the game, drawn like the game draws it (editor/tdrender.js)
let gameFontsFailed = false;
function gameTextGrid(lines, detail, font) {
  if (!gtaFontsReady()) {
    loadGtaFonts(() => queueRebuild()).then((ok) => {
      if (ok || gameFontsFailed) return;
      gameFontsFailed = true;
      toast(t('As fontes do jogo (models/fonts.txd) não foram encontradas na pasta do GTA.'), 'warn');
    });
    return null;
  }
  // a line of letters is about 70% of the 20 * sy of a cell of the font; the letters a little wider than the
  // drawing of the font, as a TextDraw of letter size 0.5 x 1.5 on a 4:3 screen
  const sy = detail * 1.4 / 20, sx = sy * 0.6;
  const td = {
    text: lines.map(l => l.replace(/~/g, '')).join('~n~'), font, proportional: 1, align: 1, x: 0, y: 0,
    letterSizeX: sx * TD_WIDTH / TD_SCREEN.w, letterSizeY: sy * 2 * TD_HEIGHT / TD_SCREEN.h,
    textSizeX: 1e6, textSizeY: 1e6, color: 0xFFFFFFFF, outline: 0, shadow: 0, useBox: 0,
  };
  const lay = layoutTextDraw(td);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(Math.max(...lay.lines.map(l => l.width))) + 4);
  c.height = Math.max(1, Math.ceil(18 * sy * (lay.lines.length - 1) + 20 * sy) + 4);
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.translate(2, 2);
  drawTextDraw(cx, td);
  return trimmedGrid(c, cx);
}

// The cells of the letters drawn in white on a canvas, without its empty border
function trimmedGrid(c, cx) {
  const d = cx.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1;
  const cells = new Int16Array(cols * rows).fill(-1);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (d[((y + y0) * c.width + x + x0) * 4 + 3] >= 128) cells[y * cols + x] = 0;
  return { cols, rows, cells, palette: [[255, 255, 255]] };
}

function objectsGrid(detail) {
  if (!st.tris) return null;
  const b = st.box;
  const cell = Math.max(0.5, Math.max(b.maxx - b.minx, b.maxy - b.miny) / detail);
  const grid = rasterTriangles(st.tris, b, cell);
  grid.cell = cell;
  return grid;
}

function buildGrid(detail) {
  if (st.source === 'image') return st.img ? imageGrid(detail) : null;
  if (st.source === 'text') return textGrid(detail);
  return objectsGrid(detail);
}

// ---------- Result ----------

function queueRebuild() {
  if (rebuildQueued) return;
  rebuildQueued = true;
  // a short timer joins the steps of a slider (and runs even while the window is in the background)
  setTimeout(() => { rebuildQueued = false; rebuild(); }, 16);
}

function rebuild() {
  if (!st.open) return;
  build();
  place();
}
function build() {
  const make = (detail) => {
    const grid = buildGrid(detail);
    return { grid, rects: grid ? gridRects(grid) : [] };
  };
  const max = st.detail[st.source];
  const r = st.fit ? fitDetail(make, LIMITS.min, max, st.budget) : { detail: max, ...make(max) };
  st.grid = r.grid;
  st.rects = r.rects;
  st.used = r.detail;
}

// Places the rectangles on the map and gives them their colours
function place() {
  const g = st.grid;
  if (!g || !st.rects) {
    st.zones = [];
    st.bounds = null;
    if (st.source === 'image') st.width = st.imageWidth;
    syncPlacementFields();
    showCount();
    H.redraw();
    return;
  }
  lay(g);
  syncPlacementFields();
  showCount();
  H.redraw();
}
function lay(g) {
  let left, top, cell;
  if (st.source === 'objects' && st.objReal) {
    // where they are, at their size
    cell = g.cell; left = st.box.minx; top = st.box.maxy;
    st.width = st.objWidth = g.cols * cell;
    st.center = { x: left + st.width / 2, y: top - g.rows * cell / 2 };
  } else {
    // a picture and the objects keep their width when the detail changes; a text keeps the height of its letters
    // (and grows with it)
    if (st.source === 'text') st.width = Math.min(6000, g.cols * st.letterH / st.used);
    else st.width = st.source === 'objects' ? st.objWidth : st.imageWidth;
    cell = st.width / g.cols;
    left = st.center.x - st.width / 2;
    top = st.center.y + g.rows * cell / 2;
  }
  st.cell = cell;
  const a = st.alpha / 100;
  const own = hexAndAlphaToGzColor(st.color, a);
  const colors = (st.source === 'image' ? g.palette : [null]).map(p => (p ? hexAndAlphaToGzColor(p.map(v => v.toString(16).padStart(2, '0')).join(''), a) : own));
  st.zones = rectsToWorld(st.rects, left, top, cell).map(z => ({ ...z, color: colors[z.c] ?? own }));
  st.bounds = { minx: left, maxx: left + g.cols * cell, maxy: top, miny: top - g.rows * cell };
}

// The same drawing without the panel, for js/ai/things.js. img (an image), or text with font, or tris and box (triangles seen from above: [x, y, ...]); at: its
// middle; width: meters. Gives { zones, cols, rows, cell, used } or null when there is nothing to draw
export const ART_FONTS = [...Object.keys(FONTS), ...Object.keys(GAME_FONTS)];
export async function drawArt({ img = null, text = '', font = 'sans', bold = true, tris = null, box = null, at = null, width = 0, color = '#FF3030', alpha = 70, colors = 6, dropBg = true, detail = 0, most = MAX_GANG_ZONES }) {
  const source = img ? 'image' : tris ? 'objects' : 'text';
  if (source === 'text' && GAME_FONTS[font] !== undefined && !gtaFontsReady() && !await loadGtaFonts()) throw new Error('fonts');
  const keep = { ...st, detail: { ...st.detail } };
  try {
    Object.assign(st, { source, img, imgName: '', palette: null, paletteKey: '', text, font, bold, tris, box, objReal: !!tris && !width && !at, color, alpha, colors, dropBg, fit: true, budget: most, center: at || (box ? { x: (box.minx + box.maxx) / 2, y: (box.miny + box.maxy) / 2 } : { x: 0, y: 0 }) });
    if (detail) st.detail = { ...st.detail, [source]: Math.max(LIMITS.min, Math.min(LIMITS[source], detail)) };
    build();
    const g = st.grid;
    if (!g || !st.rects?.length) return null;
    st.imageWidth = width || 800; st.objWidth = width || (box ? box.maxx - box.minx : 0); if (source === 'text') st.letterH = width ? width / g.cols * st.used : 160;
    lay(g);
    return { zones: st.zones, cols: g.cols, rows: g.rows, cell: st.cell, used: st.used };
  } finally { Object.assign(st, keep); }
}

function showCount() {
  const have = H.existing(), n = st.zones.length, total = have + n;
  const el = panel.querySelector('#gzArtCount');
  const over = total > MAX_GANG_ZONES;
  el.classList.toggle('over', over);
  el.innerHTML = `<strong>${esc(t('Zonas nesta prévia: {0}', n))}</strong><br>${esc(t('Total do projeto: {0} de {1} (limite do SA-MP e do open.mp)', total, MAX_GANG_ZONES))}`;
  const info = panel.querySelector('#gzArtInfo');
  if (info) {
    const g = st.grid;
    const parts = [];
    if (g) parts.push(t('{0} x {1} quadrados de {2} m', g.cols, g.rows, (Math.round((st.cell || 0) * 10) / 10).toLocaleString()));
    if (st.fit && g && st.used < st.detail[st.source]) parts.push(t('detalhe reduzido para {0} para caber', st.used));
    if (g && st.cell < 6) parts.push(t('quadrados menores que 6 m quase somem no radar; no mapa do menu aparecem'));
    info.textContent = parts.join(' · ');
  }
  const pal = panel.querySelector('#gzArtPalette');
  if (pal) pal.innerHTML = st.source === 'image' && st.grid ? st.grid.palette.map(p => `<span style="background: rgb(${p.join(',')})"></span>`).join('') : '';
  const btn = panel.querySelector('#gzArtCreate');
  btn.disabled = !n || over;
  btn.textContent = n ? t('Criar GangZones ({0})', n) : t('Criar GangZones');
  btn.title = over ? t('Passa do limite de {0} GangZones: diminua o detalhe ou use o alvo de zonas.', MAX_GANG_ZONES) : '';
}

function create() {
  if (!st.zones.length || H.existing() + st.zones.length > MAX_GANG_ZONES) return;
  const label = st.source === 'image' ? st.imgName : st.source === 'text' ? String(st.text).replace(/\s+/g, ' ').trim().slice(0, 24) : t('Objetos');
  H.create(st.zones, label);
  closePanel();
}

// ---------- Over the map ----------

// The frame of what can be moved and resized on the map (the preview, a group of zones): dashed yellow, with square
// handles on the corners and, with edges, on the middles of the sides. a, b: canvas points top left and bottom right.
export function frameHandles(a, b, edges = false) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const list = [['nw', a.x, a.y], ['ne', b.x, a.y], ['sw', a.x, b.y], ['se', b.x, b.y]];
  // the middles only where there is room for them between the corners
  if (edges && b.x - a.x > 40) list.push(['n', mx, a.y], ['s', mx, b.y]);
  if (edges && b.y - a.y > 40) list.push(['w', a.x, my], ['e', b.x, my]);
  return list;
}
export function drawEditFrame(ctx, a, b, edges = false) {
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.strokeStyle = '#FFD24A';
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.setLineDash([]);
  ctx.fillStyle = '#FFD24A';
  ctx.strokeStyle = '#000';
  for (const [, x, y] of frameHandles(a, b, edges)) { ctx.fillRect(x - 5, y - 5, 10, 10); ctx.strokeRect(x - 5, y - 5, 10, 10); }
  ctx.restore();
}
// What is under the mouse: a handle ('nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'), 'move' inside the frame, or null
export function frameHit(a, b, cx, cy, edges = false) {
  for (const [name, x, y] of frameHandles(a, b, edges)) if (Math.abs(cx - x) <= 8 && Math.abs(cy - y) <= 8) return name;
  return cx >= a.x && cx <= b.x && cy >= a.y && cy <= b.y ? 'move' : null;
}
export const frameCursor = (h) => ({ nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move' })[h] || '';

// Draws the preview: the zones with their colours and the frame with its size handles
export function drawRadarPreview(ctx) {
  if (!st.open || !st.zones.length) return;
  for (const z of st.zones) {
    const a = H.worldToCanvas(z.minx, z.maxy), b = H.worldToCanvas(z.maxx, z.miny);
    ctx.fillStyle = gzColorToRgba(z.color);
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  const bd = st.bounds;
  if (!bd) return;
  const a = H.worldToCanvas(bd.minx, bd.maxy), b = H.worldToCanvas(bd.maxx, bd.miny);
  drawEditFrame(ctx, a, b);
  ctx.save();
  ctx.font = 'bold 12px Inter, sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#FFD24A';
  ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
  ctx.fillText(t('Prévia das zonas: {0}', st.zones.length), a.x, a.y - 4);
  ctx.restore();
}

// While the panel is open the left button belongs to the preview: it moves it, or resizes it by a corner (the
// opposite corner stays and the proportion is kept)
function setupMouse() {
  const wrap = H.dialogEl.querySelector('#gzCanvasWrap');
  const canvas = H.dialogEl.querySelector('#gzCanvas');
  if (!wrap || !canvas) return;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { cx: e.clientX - r.left, cy: e.clientY - r.top }; };
  const corners = () => ({ a: H.worldToCanvas(st.bounds.minx, st.bounds.maxy), b: H.worldToCanvas(st.bounds.maxx, st.bounds.miny) });
  wrap.addEventListener('mousedown', (e) => {
    if (!st.open || e.button !== 0 || e.altKey) return;
    e.stopPropagation();
    e.preventDefault();
    if (panel.contains(document.activeElement)) document.activeElement.blur();    // what was typed counts, and the field follows the drag
    if (!st.bounds || !st.grid) return;
    const { cx, cy } = local(e);
    const { a, b } = corners();
    const hit = frameHit(a, b, cx, cy);
    const w = H.canvasToWorld(cx, cy), bd = st.bounds;
    if (hit === 'move') drag = { mode: 'move', sx: w.x, sy: w.y, cx: st.center.x, cy: st.center.y };
    else if (hit) drag = { mode: 'size', corner: hit, ax: hit.includes('e') ? bd.minx : bd.maxx, ay: hit.includes('s') ? bd.maxy : bd.miny };
  }, true);
  wrap.addEventListener('mousemove', (e) => {
    if (!st.open || drag || !st.bounds) return;
    const { cx, cy } = local(e);
    const { a, b } = corners();
    canvas.style.cursor = frameCursor(frameHit(a, b, cx, cy));
  });
  window.addEventListener('mousemove', (e) => {
    if (!drag || !st.open || !st.grid) return;
    const { cx, cy } = local(e);
    const w = H.canvasToWorld(cx, cy);
    st.objReal = false;
    if (drag.mode === 'move') {
      st.center.x = Math.round(drag.cx + w.x - drag.sx);
      st.center.y = Math.round(drag.cy + w.y - drag.sy);
    } else {
      // the width follows the mouse and the height keeps the proportion
      const g = st.grid;
      const width = Math.max(10, Math.abs(w.x - drag.ax), Math.abs(w.y - drag.ay) * g.cols / g.rows);
      st.width = Math.round(Math.min(6000, width));
      widthChanged();
      const height = g.rows * st.width / g.cols;
      st.center.x = drag.corner.includes('e') ? drag.ax + st.width / 2 : drag.ax - st.width / 2;
      st.center.y = drag.corner.includes('s') ? drag.ay - height / 2 : drag.ay + height / 2;
    }
    place();
  });
  window.addEventListener('mouseup', () => { drag = null; });
}
