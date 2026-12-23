// SPDX-License-Identifier: MPL-2.0
// The Radar and map tab of the World window (Singleplayer): the 144 squares of the radar (the corner of the screen and the map of the pause
// menu use the same pictures) on a small map, the ones the project changes marked; the square picked before and after, with the map icons
// of the project over it (they are only seen here: the game draws its own); how each square is made (drawn in the style of the game, which
// needs nothing else; a photo of the map of the editor; a picture brought in; or the original): choosing one only chooses, the photo and the
// picture are made by the button below it, which does what the way chosen says and never changes it; the import, the other radar mods of the game and the settings.
// What the project keeps is in editor/radar.js; the pictures come from ui/radarState.js.
import { app, $, esc, toast } from './common.js';
import { busyCover } from './busyCover.js';
import { t, onLanguageChange } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { GRID, TILES, SPAN, tileName, tileBox } from '../formats/radarTiles.js';
import { openScope, closeScope } from '../editor/undoScope.js';
import { makeRadar, PHOTO_SIZES, MIN_PIECE } from '../editor/radar.js';
import { radarOf, radarOn, currentInputs, tilesToMake, makeTile, originalTile, radarMods, radarCanvases, toCanvas, changesText, keepPicture, photoSign } from './radarState.js';
import { readRadarFiles, modRadarTiles, spreadPicture, putRadarImages, RADAR_ACCEPT } from './radarImport.js';
import { photoOfTile } from './radarPhoto.js';
import { getMapIconUrl } from '../world/mapicons.js';
import { beatsEditor, modScan, putEditorLast } from './gameMods.js';
import { openGotoMap, setGotoMapTiles, redrawGotoMap } from './gotoMap.js';

const CELL = 32;                      // px of a square on the small map
const PREVIEW = 256;                  // px of the pictures before and after
let open = false, cur = 118, sel = new Set([118]), anchor = 118, icons = true, drag = null;
let job = null;                       // photos being taken: { stop }
const spare = new Map();              // n -> { photo, image }: what a square had before another way was chosen for it, to go back to it (this session)
const want = new Map();               // n -> 'photo' | 'image': the way chosen for a square that has none yet (its button makes it)
let base = null;                      // the picture of the whole radar of the game (/api/radarmap)
const modCanvas = new Map();          // n -> canvas of the square of a radar mod (what the game shows without the project)
const iconImgs = new Map();
let selfChange = false, drawTurn = 0;
const sp = () => app.project?.mode === 'sp';
const rad = () => radarOf(app.project);

// ---------------------------------------------------------------------------------------------- changes
function putRadar(fn, label) {
  if (!app.project) return;
  const r = makeRadar(app.project.radar);
  fn(r);
  selfChange = true;
  try { app.project.radar = makeRadar(r); app.project.touch('radar', label); } finally { selfChange = false; }
  render();
}

// ---------------------------------------------------------------------------------------------- the panel
function html() {
  const r = rad();
  const uses = [['auto', t('No estilo do jogo, com as mudanças do projeto')], ['photo', t('Foto do mapa do editor')], ['image', t('Imagem de um arquivo')], ['keep', t('Original, sem mudanças')]];
  return `<div class="rd-top">
      <label class="check"><input type="checkbox" id="rdOn"${r.on ? ' checked' : ''}> ${esc(t('Atualizar o radar e o mapa do menu no mod'))}</label>
      <span class="rd-count" id="rdCount"></span>
    </div>
    <p class="insp-note">${esc(t('O radar do canto da tela e o mapa do menu de pausa usam as mesmas 144 imagens, uma para cada quadrado de 500 m. O editor refaz só os quadrados que o projeto muda: construções novas, apagadas ou movidas, ruas do Trânsito e água nova. O resto do mapa fica como é. Os interiores ficam de fora.'))}</p>
    <div id="rdMods" class="rd-mods"></div>
    <div class="rd-main">
      <div class="rd-mapcol">
        <canvas id="rdMap" class="rd-map" width="${CELL * GRID}" height="${CELL * GRID}" tabindex="0" role="img" aria-label="${esc(t('Os quadrados do radar'))}"></canvas>
        <div class="rd-legend"><span><i class="rd-key auto"></i>${esc(t('Muda com o projeto'))}</span><span><i class="rd-key photo"></i>${esc(t('Foto'))}</span><span><i class="rd-key image"></i>${esc(t('Imagem de um arquivo'))}</span><span><i class="rd-key keep"></i>${esc(t('Original do jogo'))}</span></div>
        <p class="insp-note">${esc(t('Clique num quadrado para ver. Arraste, ou use Shift e clique, para escolher vários.'))}</p>
      </div>
      <div class="rd-side">
        <div class="rd-head"><b id="rdName" translate="no"></b><span id="rdWhere" class="insp-note"></span></div>
        <div id="rdWhat" class="insp-note"></div>
        <div class="rd-pair">
          <figure><canvas id="rdBefore" width="${PREVIEW}" height="${PREVIEW}"></canvas><figcaption>${esc(t('Antes'))}</figcaption></figure>
          <figure><canvas id="rdAfter" width="${PREVIEW}" height="${PREVIEW}"></canvas><figcaption>${esc(t('Depois'))}</figcaption></figure>
        </div>
        <label class="check" id="rdIconsRow" title="${esc(t('Só na prévia: no jogo, os ícones aparecem por cima do radar, desenhados por ele'))}"><input type="checkbox" id="rdIcons"${icons ? ' checked' : ''}> <span></span></label>
        <label class="rd-field"><span>${esc(t('Como fazer este quadrado'))}</span><select id="rdUse">${uses.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
        <div id="rdOver" class="rd-radios" role="radiogroup" aria-label="${esc(t('Imagem de um arquivo'))}">
          <label class="radio"><input type="radio" name="rdOver" value="1"> ${esc(t('Desenhar as mudanças do projeto por cima da imagem'))}</label>
          <label class="radio"><input type="radio" name="rdOver" value="0"> ${esc(t('Usar a imagem como está'))}</label>
        </div>
        <div id="rdTileNote" class="insp-note"></div>
        <div class="rd-acts">
          <label class="rd-field inline"><span>${esc(t('Onde'))}</span><select id="rdPhotoWhere"><option value="one">${esc(t('Neste quadrado'))}</option><option value="sel">${esc(t('Nos quadrados escolhidos'))}</option><option value="all">${esc(t('No mapa todo'))}</option></select></label>
          <button type="button" class="btn small" id="rdPhoto">${esc(t('Tirar a foto'))}</button>
          <button type="button" class="btn small" id="rdImport">${esc(t('Importar imagens'))}</button>
          <input type="file" id="rdFile" hidden multiple accept="${RADAR_ACCEPT}">
        </div>
        <div class="rd-acts">
          <button type="button" class="btn small" id="rdUndo">${esc(t('Desfazer'))}</button>
          <button type="button" class="btn small" id="rdRedo">${esc(t('Refazer'))}</button>
          <button type="button" class="btn small" id="rdReset" title="${esc(t('Tira a foto, a imagem ou a escolha dos quadrados escolhidos: eles voltam a ser desenhados sozinhos'))}">${esc(t('Voltar ao estilo do jogo'))}</button>
          <button type="button" class="btn small" id="rdGoto">${esc(t('Ver no mapa do Ir para'))}</button>
        </div>
      </div>
    </div>
    <details class="rd-more"><summary>${esc(t('Ajustes'))}</summary>
      <label class="rd-field"><span>${esc(t('Menor peça desenhada (m): as menores e as mais finas ficam de fora'))}</span>${numStep(`<input type="number" id="rdMin" min="${MIN_PIECE.lo}" max="${MIN_PIECE.hi}" step="1" value="${r.min}">`)}</label>
      <label class="rd-field"><span>${esc(t('Tamanho das fotos'))}</span><select id="rdPhotoSize">${PHOTO_SIZES.map(s => `<option value="${s}"${s === r.photo ? ' selected' : ''}>${s} × ${s}${s === 128 ? ' ' + esc(t('(o do jogo)')) : ''}</option>`).join('')}</select></label>
    </details>`;
}

function render() {
  const box = $('#worldRadar');
  if (!box || !open) return;
  if (!box.dataset.built) { box.innerHTML = html(); box.dataset.built = '1'; bindNumSteps(box); bindMap(); }
  const r = rad();
  $('#rdOn').checked = r.on;
  $('#rdMin').value = r.min;
  $('#rdPhotoSize').value = String(r.photo);
  $('#rdIcons').checked = icons;
  mods();
  side();
  count();
  drawMap();
  steps();
}
// The undo of this tab: the same steps of the top bar, which the window covers
function steps() {
  setTimeout(() => { for (const [id, top] of [['#rdUndo', '#btnUndo'], ['#rdRedo', '#btnRedo']]) { const b = $(id), o = $(top); if (b && o) { b.disabled = o.disabled; b.title = o.title; } } });
}

// How many squares the mod makes again
async function count() {
  const p = app.project, el = $('#rdCount');
  if (!el || !p) return;
  const inputs = await currentInputs(p).catch(() => null);
  if (!open || p !== app.project) return;
  const make = tilesToMake(p, inputs), changed = inputs ? inputs.tiles.size : 0;
  el.textContent = radarOn(p) || make.length ? t('Quadrados que o mod refaz: {0}', make.length) : changed ? t('Quadrados mudados pelo projeto: {0}', changed) : '';
  drawMap();
}

// The other radar mods of the game: what wins, and drawing over theirs
function mods() {
  const el = $('#rdMods'), list = radarMods(), r = rad();
  if (!el) return;
  if (!list.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  const scanMods = modScan()?.mods || [];
  const rows = list.map(({ mod, tiles }) => {
    const m = scanMods.find(x => x.folder === mod), later = m && beatsEditor(m);
    return `<div class="rd-mod"><div class="insp-note warn">${esc(t('O mod {0} também troca quadrados do radar ({1}).', mod, tiles.length))} ${esc(later ? t('Ele vale no jogo antes dos mods do editor: nesses quadrados, o radar do projeto não aparece. Dê mais prioridade aos mods do editor em Mods do jogo.') : t('O mod do projeto vale antes dele nos quadrados que refaz.'))}</div>
      <div class="rd-acts">${later ? `<button type="button" class="btn small" data-mod-first="${esc(mod)}">${esc(t('Dar prioridade aos mods do editor'))}</button>` : ''}<button type="button" class="btn small" data-import-mod="${esc(mod)}">${esc(t('Importar os quadrados de {0} para o projeto', mod))}</button></div></div>`;
  }).join('');
  el.innerHTML = `${rows}<div class="rd-radios" role="radiogroup" aria-label="${esc(t('Desenhar sobre'))}">
    <label class="radio"><input type="radio" name="rdBase" value="game"${r.base === 'game' ? ' checked' : ''}> ${esc(t('Desenhar as mudanças sobre o radar original do jogo'))}</label>
    <label class="radio"><input type="radio" name="rdBase" value="mod"${r.base === 'mod' ? ' checked' : ''}> ${esc(t('Desenhar as mudanças sobre o radar do outro mod'))}</label></div>`;
}

// ---------------------------------------------------------------------------------------------- the square picked
async function side() {
  const p = app.project, n = cur, turn = ++drawTurn;
  if (!p || !$('#rdName')) return;
  const r = rad(), set = r.tiles[n], b = tileBox(n);
  $('#rdName').textContent = tileName(n);
  $('#rdWhere').textContent = t('x de {0} a {1}, y de {2} a {3}', b.x0, b.x1, b.y0, b.y1);
  const use = set?.use || 'auto', wait = want.get(n);
  const sel_ = $('#rdUse');
  sel_.value = wait || use;
  $('#rdOver').hidden = use !== 'image' || !!wait;
  // the button makes the squares the way that is chosen
  const act = ACTS[sel_.value] || ACTS.auto, go = $('#rdPhoto');
  go.textContent = t(act[0]); go.title = t(act[1]);
  go.classList.toggle('primary', !!wait);
  const mine = (p.mapIcons || []).filter(mi => iconIn(mi, b)).length;
  $('#rdIconsRow').hidden = !mine;
  $('#rdIconsRow span').textContent = t('Mostrar os MapIcons do projeto neste quadrado: {0}', mine);
  if (use === 'image') for (const x of document.querySelectorAll('input[name="rdOver"]')) x.checked = x.value === (set.over ? '1' : '0');
  const inputs = await currentInputs(p).catch(() => null);
  if (turn !== drawTurn || !open) return;
  $('#rdWhat').textContent = changesText(inputs?.tiles.get(n)) || t('O projeto não muda nada neste quadrado.');
  const res = inputs ? await makeTile(p, n, inputs).catch((err) => { console.warn('radar', err); return null; }) : null;
  if (turn !== drawTurn || !open) return;
  paint($('#rdBefore'), res?.before, n, false);
  paint($('#rdAfter'), res?.pic, n, icons);
  const notes = [];
  if (wait === 'photo') notes.push(t('Este quadrado ainda não tem foto: clique em "Tirar a foto".'));
  if (wait === 'image') notes.push(t('Este quadrado ainda não tem imagem: clique em "Escolher a imagem".'));
  if (!res?.before) notes.push(t('Não deu para ler este quadrado no gta3.img do jogo.'));
  if (res?.from === 'mod') notes.push(t('A imagem de antes é a do mod {0}.', res.mod));
  else if (res?.mod) notes.push(t('O mod {0} troca este quadrado; a imagem de antes é a original do jogo.', res.mod));
  const making = tilesToMake(p, inputs).includes(n);
  if (use === 'auto' && !wait) notes.push(t('É desenhado sozinho, com as cores do radar do jogo: não precisa de foto.'));
  if (use === 'photo' && !wait) notes.push(t('É o mapa 3D do editor visto de cima, com os objetos do projeto.'));
  if (wait) { /* (what it is now does not matter: its button makes the new one) */ } else if (use === 'keep') notes.push(t('O mod não leva este quadrado: fica o que o jogo tem.'));
  else if (use === 'photo' && set.sign && inputs && set.sign !== photoSign(p, n, inputs)) notes.push(t('O projeto mudou neste quadrado depois da foto. Tire a foto de novo para ela mostrar o mapa como está.'));
  else if (!making && inputs?.tiles.has(n)) notes.push(t('Com a atualização do radar desligada, o mod não leva este quadrado.'));
  else if (making && res?.same) notes.push(t('As mudanças deste quadrado são pequenas demais para aparecer: ele fica como é. Diminua a menor peça desenhada nos Ajustes ou escolha a foto do mapa do editor.'));
  $('#rdTileNote').textContent = notes.join(' ');
}

const iconIn = (mi, b) => mi.x >= b.x0 && mi.x < b.x1 && mi.y > b.y0 && mi.y <= b.y1;
// A picture of a square on a canvas of the preview, with the map icons of the project over it
function paint(canvas, pic, n, withIcons) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, PREVIEW, PREVIEW);
  if (!pic) { ctx.fillStyle = '#20262c'; ctx.fillRect(0, 0, PREVIEW, PREVIEW); return; }
  ctx.drawImage(toCanvas(pic), 0, 0, PREVIEW, PREVIEW);
  if (!withIcons) return;
  const b = tileBox(n);
  for (const mi of app.project.mapIcons || []) {
    if (!iconIn(mi, b)) continue;
    const x = (mi.x - b.x0) / SPAN * PREVIEW, y = (b.y1 - mi.y) / SPAN * PREVIEW, type = mi.type | 0;
    if (!type) {
      const c = mi.color >>> 0;
      ctx.fillStyle = `rgb(${c >>> 24},${(c >>> 16) & 255},${(c >>> 8) & 255})`;
      ctx.strokeStyle = '#000';
      ctx.fillRect(x - 5, y - 5, 10, 10); ctx.strokeRect(x - 5.5, y - 5.5, 11, 11);
      continue;
    }
    let img = iconImgs.get(type);
    if (!img) { img = new Image(); img.onload = () => side(); img.src = getMapIconUrl(type); iconImgs.set(type, img); }
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x - 10, y - 10, 20, 20);
  }
}

// ---------------------------------------------------------------------------------------------- the small map
function drawMap() {
  const canvas = $('#rdMap');
  if (!canvas || !open) return;
  const ctx = canvas.getContext('2d'), S = CELL * GRID, p = app.project;
  ctx.imageSmoothingEnabled = true;
  if (!base || base.failed) {                    // (it did not come the last time: asked for again)
    base = new Image();
    base.onload = () => drawMap();
    base.onerror = () => { base.failed = true; };
    base.src = '/api/radarmap';
  }
  if (base.complete && base.naturalWidth) ctx.drawImage(base, 0, 0, S, S);
  else { ctx.fillStyle = '#1c2126'; ctx.fillRect(0, 0, S, S); }
  // what the game shows without the project (the squares of radar mods), then the squares the project makes again
  for (const { mod, tiles } of radarMods()) for (const n of tiles) {
    const c = modCanvas.get(n);
    if (c?.mod === mod) { if (c.canvas) ctx.drawImage(c.canvas, (n % GRID) * CELL, Math.floor(n / GRID) * CELL, CELL, CELL); continue; }
    modCanvas.set(n, { mod, canvas: null });
    originalTile({ ...p, radar: { ...rad(), base: 'mod' } }, n).then(o => { if (o.from === 'mod') { modCanvas.set(n, { mod, canvas: toCanvas(o.pic) }); drawMap(); } }).catch(() => {});
  }
  for (const [n, c] of radarCanvases(p)) ctx.drawImage(c, (n % GRID) * CELL, Math.floor(n / GRID) * CELL, CELL, CELL);
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.lineWidth = 1;
  for (let i = 1; i < GRID; i++) {
    ctx.beginPath(); ctx.moveTo(i * CELL + 0.5, 0); ctx.lineTo(i * CELL + 0.5, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * CELL + 0.5); ctx.lineTo(S, i * CELL + 0.5); ctx.stroke();
  }
  const r = rad();
  currentInputs(p).then((inputs) => {
    if (!open || p !== app.project) return;
    const make = new Set(tilesToMake(p, inputs));
    const box = (n, color, width, dash = []) => {
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
      ctx.strokeRect((n % GRID) * CELL + width / 2 + 0.5, Math.floor(n / GRID) * CELL + width / 2 + 0.5, CELL - width - 1, CELL - width - 1);
      ctx.restore();
    };
    for (let n = 0; n < TILES; n++) {
      const set = r.tiles[n];
      if (set?.use === 'photo') box(n, '#38c6f4', 2);
      else if (set?.use === 'image') box(n, '#b07cff', 2);
      else if (set?.use === 'keep') box(n, '#9aa4ae', 2, [3, 3]);
      else if (make.has(n)) box(n, '#ffb627', 2);
      else if (inputs.tiles.has(n)) box(n, '#ffb627', 2, [3, 3]);
    }
    for (const n of sel) if (n !== cur) box(n, '#ffffff', 1);
    box(cur, '#ffffff', 3);
  }).catch(() => {});
}

function bindMap() {
  const canvas = $('#rdMap');
  const at = (e) => {
    const rc = canvas.getBoundingClientRect();
    const c = Math.floor((e.clientX - rc.left) / rc.width * GRID), r = Math.floor((e.clientY - rc.top) / rc.height * GRID);
    return c >= 0 && r >= 0 && c < GRID && r < GRID ? r * GRID + c : -1;
  };
  const rect = (a, b) => {
    const out = new Set(), c0 = Math.min(a % GRID, b % GRID), c1 = Math.max(a % GRID, b % GRID), r0 = Math.min(Math.floor(a / GRID), Math.floor(b / GRID)), r1 = Math.max(Math.floor(a / GRID), Math.floor(b / GRID));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.add(r * GRID + c);
    return out;
  };
  canvas.addEventListener('pointerdown', (e) => {
    const n = at(e);
    if (n < 0 || e.button !== 0) return;
    canvas.setPointerCapture?.(e.pointerId);
    if (e.ctrlKey || e.metaKey) { if (sel.has(n) && sel.size > 1) sel.delete(n); else sel.add(n); cur = n; anchor = n; }
    else if (e.shiftKey) { sel = rect(anchor, n); cur = n; }
    else { cur = n; anchor = n; sel = new Set([n]); drag = { from: n }; }
    drawMap(); side();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const n = at(e);
    if (n < 0) return;
    const next = rect(drag.from, n);
    if (next.size !== sel.size || ![...next].every(x => sel.has(x))) { sel = next; drawMap(); }
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const c = Math.max(0, Math.min(GRID - 1, cur % GRID + d[0])), r = Math.max(0, Math.min(GRID - 1, Math.floor(cur / GRID) + d[1]));
    cur = r * GRID + c;
    if (e.shiftKey) sel = rect(anchor, cur); else { anchor = cur; sel = new Set([cur]); }
    drawMap(); side();
  });
}

// ---------------------------------------------------------------------------------------------- photos and import
// Another way for the squares picked: this only chooses. What a square had before is kept until the editor closes, so going back to it does
// not make it again; a square with no photo or picture yet stays as it is until its button makes one
const picked = () => (sel.size > 1 && sel.has(cur) ? [...sel].sort((a, b) => a - b) : [cur]);
const LABELS = { auto: 'Radar: estilo do jogo', keep: 'Radar: manter o original', photo: 'Radar: tirar a foto', image: 'Radar: imagem importada' };
function useFor(way, list = picked()) {
  const had = rad().tiles, now = [];
  for (const n of list) {
    want.delete(n);
    if (had[n]?.pic) spare.set(n, { ...spare.get(n), [had[n].use]: had[n] });
    if ((had[n]?.use || 'auto') === way) continue;
    if ((way === 'photo' || way === 'image') && !spare.get(n)?.[way]) want.set(n, way); else now.push(n);
  }
  if (!now.length) { render(); return; }
  putRadar((r) => { for (const n of now) { if (way === 'auto') delete r.tiles[n]; else r.tiles[n] = way === 'keep' ? { use: 'keep' } : { ...spare.get(n)[way] }; } }, LABELS[way]);
}

// The button of the way chosen: what it says and what it does
const ACTS = {
  auto: ['Desenhar', 'Desenha os quadrados no estilo do jogo, com as mudanças do projeto'],
  photo: ['Tirar a foto', 'Tira a foto do mapa 3D do editor, visto de cima'],
  image: ['Escolher a imagem', 'Abre a imagem de um arquivo e a coloca nos quadrados'],
  keep: ['Usar o original', 'Deixa os quadrados como o jogo tem: o mod não os leva'],
};
const whereList = () => { const w = $('#rdPhotoWhere').value; return w === 'all' ? [...Array(TILES).keys()] : w === 'sel' ? [...sel].sort((x, y) => x - y) : [cur]; };
let imageFor = null;                  // the squares the picture being chosen is for (null: the ones picked on the map)
async function makeWay() {
  const way = $('#rdUse').value, list = whereList(), p = app.project;
  if (way === 'photo') { takePhotos(list); return; }
  if (way === 'image') { imageFor = list; $('#rdFile').click(); return; }
  useFor(way, list);
  if (way === 'keep') { toast(t('Quadrados com o original do jogo: {0}', list.length)); return; }
  const inputs = await currentInputs(p).catch(() => null), n = inputs ? list.filter(k => inputs.tiles.has(k)).length : 0;
  toast(n ? t('Quadrados desenhados no estilo do jogo: {0}', n) : t('O projeto não muda nada nesses quadrados: eles ficam como no jogo.'), n ? 'ok' : 'warn');
}

async function takePhotos(list) {
  const p = app.project;
  if (job || !p) return;
  const mine = job = { stop: false }, bar = busyCover(t('Tirando a foto do mapa'), () => { mine.stop = true; });
  const size = rad().photo, taken = new Map();
  try {
    for (const n of list) {
      if (mine.stop) break;
      bar.set(taken.size / list.length, t('Quadrado {0} de {1}', taken.size + 1, list.length));
      const pic = await photoOfTile(n, size, () => mine.stop);
      if (!pic || mine.stop) break;
      taken.set(n, pic);
    }
  } catch (err) {
    console.warn('radar photo', err);
    toast(t('Não deu para tirar a foto: {0}', err.message || err), 'error', 6000);
  } finally { bar.remove(); job = null; }
  const stopped = mine.stop;
  if (taken.size && p === app.project) {
    const inputs = await currentInputs(p);
    for (const n of taken.keys()) want.delete(n);
    putRadar((r) => { for (const [n, pic] of taken) r.tiles[n] = { use: 'photo', pic: keepPicture(pic, 'webp'), sign: photoSign(p, n, inputs) }; }, taken.size > 1 ? 'Radar: tirar fotos' : 'Radar: tirar a foto');
    toast(stopped ? t('Fotos tiradas antes de cancelar: {0}', taken.size) : t('Fotos tiradas: {0}', taken.size));
  } else if (stopped) toast(t('Foto cancelada.'), 'warn');
}

async function importFiles(fileList, squares) {
  const files = await Promise.all([...fileList].map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  const got = await readRadarFiles(files);
  const tiles = new Map(got.tiles);
  if (got.loose.length === 1) { for (const [n, pic] of spreadPicture(got.loose[0].pic, squares)) if (!tiles.has(n)) tiles.set(n, pic); }
  else if (got.loose.length > 1) got.notes.push(t('Imagens sem o número do quadrado no nome ficaram de fora: {0}. Importe uma de cada vez, com os quadrados escolhidos no mapa.', got.loose.map(l => l.name).join(', ')));
  const n = putRadarImages(app.project, tiles);
  for (const k of tiles.keys()) want.delete(k);
  render();
  if (n) toast(t('Quadrados do radar importados: {0}', n));
  if (got.notes.length) toast(got.notes.join(' '), 'warn', 8000);
  else if (!n) toast(t('Nenhum quadrado do radar nesses arquivos.'), 'warn');
}

async function importMod(mod) {
  const tiles = await modRadarTiles(mod).catch(() => new Map());
  const n = putRadarImages(app.project, tiles, { label: 'Radar: importar de um mod' });
  render();
  toast(n ? t('Quadrados do radar importados: {0}', n) : t('Nenhum quadrado do radar nesses arquivos.'), n ? 'ok' : 'warn');
}

// ---------------------------------------------------------------------------------------------- setup
export function showRadar(on) {
  open = !!on && sp();
  const box = $('#worldRadar');
  if (!box) return;
  box.hidden = !open;
  if (!open) { if (job) job.stop = true; want.clear(); closeScope('radar'); return; }
  openScope('radar');
  render();
}
// Opens the tab at a square (the diagnosis does it)
export function openRadarAt(n) { if (n >= 0 && n < TILES) { cur = n; anchor = n; sel = new Set([n]); } }

export function setupRadarPanel() {
  const box = $('#worldRadar');
  if (!box) return;
  box.addEventListener('change', (e) => {
    e.stopPropagation();                                     // (the World window saves its own fields on change)
    const el = e.target;
    if (el.id === 'rdOn') putRadar((r) => { r.on = el.checked; }, el.checked ? 'Radar: ligar a atualização' : 'Radar: desligar a atualização');
    else if (el.id === 'rdIcons') { icons = el.checked; side(); }
    else if (el.id === 'rdMin') { const v = Math.round(+el.value); if (Number.isFinite(v)) putRadar((r) => { r.min = v; }, 'Radar: menor peça'); }
    else if (el.id === 'rdPhotoSize') putRadar((r) => { r.photo = +el.value; }, 'Radar: tamanho das fotos');
    else if (el.name === 'rdBase') putRadar((r) => { r.base = el.value; }, 'Radar: desenhar sobre');
    else if (el.name === 'rdOver') putRadar((r) => { if (r.tiles[cur]?.use === 'image') r.tiles[cur].over = el.value === '1'; }, 'Radar: imagem importada');
    else if (el.id === 'rdUse') useFor(el.value);
    else if (el.id === 'rdFile' && el.files?.length) {
      const list = el.files, squares = imageFor || [...sel];
      imageFor = null;
      importFiles(list, squares).catch(err => toast(String(err.message || err), 'error')).finally(() => { el.value = ''; });
    }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'rdPhoto') makeWay();
    else if (b.id === 'rdImport') { imageFor = null; $('#rdFile').click(); }
    else if (b.id === 'rdUndo') $('#btnUndo').click();
    else if (b.id === 'rdRedo') $('#btnRedo').click();
    else if (b.id === 'rdReset') useFor('auto', [...sel]);
    else if (b.id === 'rdGoto') {
      const back = () => { const dlg = $('#dlgWorld'); if (!dlg.open && sp()) $('#btnWorld')?.click(); };
      $('#dlgWorld').close();
      const bx = tileBox(cur);
      openGotoMap(({ x, y, z = null }) => app.teleport?.({ x, y, z, interior: 0, water: z === null }), back, { pins: false, overlay: (ctx, toScreen) => {
        const a = toScreen(bx.x0, bx.y1), z = toScreen(bx.x1, bx.y0);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, z.x - a.x, z.y - a.y);
      } });
    } else if (b.dataset.importMod) importMod(b.dataset.importMod);
    else if (b.dataset.modFirst) {
      const m = (modScan()?.mods || []).find(x => x.folder === b.dataset.modFirst);
      if (m) putEditorLast([m]).then(() => render()).catch(err => toast(String(err.message || err), 'error'));
    }
  });
  // the map of Go to shows the squares the mod makes again
  setGotoMapTiles(() => sp() ? radarCanvases(app.project) : null);
  // the map of the editor changed: the pictures follow
  app.on('radar', () => { redrawGotoMap(); if (open) { drawMap(); count(); } });
  // Ctrl+Z and Ctrl+Y, which the window would not let through
  document.addEventListener('keydown', (e) => {
    if (!open || job || !(e.ctrlKey || e.metaKey) || e.altKey || e.target.matches?.('input[type="number"]')) return;
    const k = e.key.toLowerCase(), redo = k === 'y' || (k === 'z' && e.shiftKey);
    if (k !== 'z' && !redo) return;
    e.preventDefault(); e.stopPropagation();
    $(redo ? '#btnRedo' : '#btnUndo').click();
  }, true);
  app.on('project', () => { spare.clear(); want.clear(); if (open) { box.dataset.built = ''; render(); } });
  app.on('game-data', () => { modCanvas.clear(); if (open) render(); });
  let wait = 0;
  const follow = () => { if (!open || selfChange) return; clearTimeout(wait); wait = setTimeout(render, 150); };
  app.on('project-change', follow);
  onLanguageChange(() => { box.dataset.built = ''; if (open) render(); });
}
