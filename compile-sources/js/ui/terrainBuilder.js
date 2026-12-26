// SPDX-License-Identifier: MPL-2.0
// Montar > Terreno: a terrain made of own models, for islands, hills and valleys without hundreds of pieces. editor/terrain.js keeps its grid
// (heights and the share of up to 4 textures at each point), editor/terrainBuild.js makes its pieces in a worker (formats/terrain.worker.js).
// It starts as a flat grid or from a picture in shades of gray; the brushes raise, lower, smooth, flatten and make ramps, and paint the
// textures. The terrain keeps its grid in the group of its pieces, so it is opened again ("Editar o terreno") and made again: the panel has
// its own undo for the strokes, and making it is one step of the project's history. Its size is drawn on the map and can be changed later: the
// squares on its border are dragged (or the numbers typed) and the grid grows from the border, or loses what is cut.
import * as THREE from 'three';
import { app, $, $$, esc, toast, plural, store, showConfirm } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import * as T from '../editor/terrain.js';
import { chunkGrid, farOf, SHOWN } from '../editor/terrainBuild.js';
import { lightUniforms } from '../world/gameLight.js';
import { newGroupId } from '../editor/project.js';
import { SHADE_DEFAULT, openLight } from '../formats/shade.js';
import { txdOf } from '../formats/rwbuild.js';
import { renameNative } from '../formats/rwwrite.js';
import { freezePanel } from './busyCover.js';
import { shadeFor, kb, one } from './modelShade.js';
import { saveBuiltModel, syncModels, showModel } from './customModels.js';
import { listBox, bindList, drawList, goodName } from './builtList.js';
import { freeName, renameBuilt, pieceName } from '../editor/builtNames.js';
import { nativeOf } from './roomModel.js';
import { paintedTexture } from './modelBuild.js';
import { sharedGround } from '../world/groundCol.js';
import { groundAt } from '../editor/groundFollow.js';
import { MODEL_ROOM, newModels } from './singleplayer.js';
import { scopeChanged, nextStep } from '../editor/undoScope.js';

// The textures a new terrain has (of the game; the share of each one is painted): grass, sand, dirt and rock
// The texture of the game each kind of ground has: choosing the kind of a texture of the terrain puts it there
export const GROUND_LOOK = new Map([
  [10, { txd: 'bevcunto2_lahills', texture: 'grass_128hv', model: 13691 }],
  [13, { txd: 'ce_ground11', texture: 'grassdead1', model: 12908 }],
  [26, { txd: 'ce_ground01', texture: 'des_dirt1', model: 12871 }],
  [6, { txd: 'churchsfe', texture: 'gravelkb_128', model: 9931 }],
  [33, { txd: 'lahillsground4', texture: 'sand256', model: 13809 }],
  [35, { txd: 'des_n', texture: 'des_rocky1', model: 16008 }],
  [1, { txd: 'bballcpark1', texture: 'ws_carparknew2', model: 7555 }],
  [4, { txd: 'airoads_las', texture: 'concretenewb256', model: 4835 }],
]);
export const START_LAYERS = [10, 33, 26, 35].map(surface => ({ ...GROUND_LOOK.get(surface), surface }));
const TOOLS = [
  ['up', 'Erguer', 'Arraste no terreno para subir o chão (com Shift, desce)'],
  ['down', 'Rebaixar', 'Arraste no terreno para descer o chão'],
  ['smooth', 'Alisar', 'Arraste para alisar morros e buracos'],
  ['flat', 'Aplainar', 'Arraste para levar o chão à altura de aplainar (Ctrl + clique pega a altura de um ponto)'],
  ['ramp', 'Rampa', 'Clique no começo da rampa e depois no fim (Esc cancela)'],
  ['paint', 'Pintar', 'Arraste para pintar a textura escolhida'],
];
const SP_HD_FAR = 299;          // m: farther than this the game takes a building for a far one, with no collision (measured: see the docs)
const LOD_FAR = 1500;           // m: how far the LOD of a piece is drawn (Singleplayer)
const MP_FAR = 1500;            // m: how far an object of a server is drawn at most
const SIDE = 30, MIN_SIDE = 4;  // m: the side of a new terrain before the user says another, and the smallest one
const SNAP = 1 / 16;            // m: the place of the terrain, so the pieces meet with no seam (see editor/terrainBuild.js)

let body = null, shown = false, listening = false;
let ter = null, frame = null, editing = null, dirty = false, appliedKey = '';
let history = [], future = [], tool = null, busy = false, stopNow = null, pictured = false, hidden = [];
let ground = null, shownH = null, sampling = 0, warn037 = false;
let view = null, ring = null, at = null, stroke = null, rampFrom = null, strokeTick = () => {}, ticking = false;
let own = null, prevHook = null, lastBuild = null;
let placing = null;             // { picture } while the place of a new terrain is chosen on the map, with its outline under the pointer ({ at, line, from, size })
let newName = '';               // the name typed for a terrain that was not made yet ('': the next "Terreno 1, 2...")
let grips = null, gripAt = -1, grip = null;      // the squares on the border (see drawGrips), the one under the pointer and the one being dragged
const opts = { radius: 10, strength: 50, level: 0, layer: 0, ...store.get('terrain', {}) };

const field = (id) => $('#' + id, body);
const val = (id, def = 0) => { const v = parseFloat(String(field(id)?.value ?? '').replace(',', '.')); return Number.isFinite(v) ? v : def; };
const isSp = () => app.project?.mode === 'sp';
const keep = () => store.set('terrain', { radius: opts.radius, strength: opts.strength, level: opts.level });
const snap = (v) => Math.round(v / SNAP) * SNAP;
const num = (v, d = 0) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });

// ------------------------------------------------------------------------------------------------ the panel

export function terrainBody() {
  const surf = T.TERRAIN_SURFACES.map(([v, n]) => `<option value="${v}">${esc(t(n))}</option>`).join('');
  const shadeBox = `
      <div id="tbShadeBox" class="rb-shade">
        <div class="pair"><label class="field">${esc(t('Força da sombra (%)'))}${numStep('<input type="number" id="tbShadeK" step="5" min="0" max="100" value="80">')}</label>
          <label class="field">${esc(t('Luz do dia'))}<select id="tbShadeSun"><option value="1">${esc(t('Sol e céu'))}</option><option value="0">${esc(t('Só a luz do céu, sem sol fixo'))}</option></select></label></div>
        <div class="pair" id="tbShadeSunBox"><label class="field">${esc(t('Direção do sol (graus, 0 = norte)'))}${numStep('<input type="number" id="tbShadeAz" step="15" min="0" max="359" value="120">')}</label>
          <label class="field">${esc(t('Altura do sol (graus)'))}${numStep('<input type="number" id="tbShadeEl" step="5" min="5" max="90" value="35">')}</label></div>
        <div class="bp-note">${esc(t('Pinta nos vértices a luz do céu e as sombras dos morros, como no chão do jogo.'))}</div>
      </div>`;
  return `
    <div class="bp-body rb tb" data-body="terrain" hidden>
      ${listBox('terrain')}
      <div id="tbStart">
        <div class="pair">
          <label class="field">${esc(t('Largura (m)'))}${numStep(`<input type="number" id="tbW" step="5" min="${MIN_SIDE}" max="4000" value="${SIDE}">`)}</label>
          <label class="field">${esc(t('Comprimento (m)'))}${numStep(`<input type="number" id="tbL" step="5" min="${MIN_SIDE}" max="4000" value="${SIDE}">`)}</label>
        </div>
        <label class="field">${esc(t('Tamanho dos quadrados'))}<select id="tbCell">${T.CELLS.map(c => `<option value="${c}"${c === 1 ? ' selected' : ''}>${esc(t('{0} m', c))}</option>`).join('')}</select></label>
        <div class="bp-info" id="tbSize"></div>
        <div class="pair">
          <label class="field">${esc(t('Altura do preto (m)'))}${numStep('<input type="number" id="tbLow" step="1" min="-500" max="500" value="0">')}</label>
          <label class="field">${esc(t('Altura do branco (m)'))}${numStep('<input type="number" id="tbHigh" step="1" min="-500" max="500" value="40">')}</label>
        </div>
        <div class="bp-note">${esc(t('Escolha como ele começa e arraste no mapa para desenhar o terreno do tamanho que quiser. Só um clique põe um com as medidas acima, com o meio nesse ponto (Esc cancela). O tamanho pode mudar depois. Num mapa de altura, o preto é a parte mais baixa, o branco a mais alta e o alto da imagem fica ao norte.'))}</div>
        <input type="file" id="tbFile" accept="image/*" hidden>
        <div class="bp-actions">
          <button type="button" class="btn small" data-t="image" title="${esc(t('Uma imagem em tons de cinza dá as alturas do terreno'))}">${esc(t('Mapa de altura'))}</button>
          <button type="button" class="btn small primary" data-t="flat" aria-pressed="false">${esc(t('Grade plana'))}</button>
        </div>
      </div>
      <div id="tbEdit" hidden>
        <label class="field">${esc(t('Nome'))}<input id="tbName" maxlength="40" spellcheck="false" autocomplete="off"></label>
        <div class="pair">
          <label class="field">${esc(t('Largura (m)'))}${numStep('<input type="number" id="tbNW" step="5" min="2" max="4000">')}</label>
          <label class="field">${esc(t('Comprimento (m)'))}${numStep('<input type="number" id="tbNL" step="5" min="2" max="4000">')}</label>
        </div>
        <label class="field">${esc(t('Tamanho dos quadrados'))}<select id="tbNCell">${T.CELLS.map(c => `<option value="${c}">${esc(t('{0} m', c))}</option>`).join('')}</select></label>
        <div class="rb-tools" role="toolbar">${TOOLS.map(([k, n, tip]) => `<button type="button" class="btn small" data-tool="${k}" title="${esc(t(tip))}">${esc(t(n))}</button>`).join('')}</div>
        <div class="pair">
          <label class="field">${esc(t('Raio (m)'))}${numStep('<input type="number" id="tbR" step="1" min="1" max="300" value="10">')}</label>
          <label class="field">${esc(t('Força (%)'))}${numStep('<input type="number" id="tbK" step="5" min="1" max="100" value="50">')}</label>
        </div>
        <label class="field" id="tbLevelRow">${esc(t('Altura de aplainar (m)'))}${numStep('<input type="number" id="tbLevel" step="0.5" min="-500" max="500" value="0">')}</label>
        <div class="bp-note" id="tbHint"></div>
        <div class="rb-fin" id="tbLayers"></div>
        <div class="bp-actions"><button type="button" class="btn small" data-t="addLayer" id="tbAddLayer">${esc(t('Mais uma textura'))}</button>
          <button type="button" class="btn small" data-t="cover" title="${esc(t('O terreno todo fica com a textura marcada, sem precisar pintar'))}">${esc(t('Cobrir o terreno todo'))}</button></div>
        <label class="field">${esc(t('Tamanho da textura no chão (m)'))}${numStep('<input type="number" id="tbTile" step="1" min="1" max="64" value="8">')}</label>
        <div class="bp-checks">
          <label class="check"><input type="checkbox" id="tbFit"> ${esc(t('Colar a borda no chão do jogo'))}</label>
          <label class="field" id="tbBandRow">${esc(t('Largura da emenda (m)'))}${numStep('<input type="number" id="tbBand" step="1" min="1" max="100" value="8">')}</label>
          <label class="check" id="tbLodRow"><input type="checkbox" id="tbLod" checked> ${esc(t('Um LOD em cada peça, para ver de longe'))}</label>
          <label class="check"><input type="checkbox" id="tbShade" checked> ${esc(t('Sombrear o modelo'))}</label>
        </div>${shadeBox}
        <div class="bp-info" id="tbInfo"></div>
        <div class="bp-note warn" id="tbWarn" hidden></div>
        <div class="bp-note" id="tbModels">${esc(t('O terreno é feito de modelos próprios com o nome dele, na lista de Modelos.'))}</div>
        <div class="bp-actions">
          <button type="button" class="btn small" data-t="undo" title="${esc(t('Desfaz a última mudança no terreno'))}">${esc(t('Desfazer'))}</button>
          <button type="button" class="btn small" data-t="redo">${esc(t('Refazer'))}</button>
          <button type="button" class="btn small" data-t="new" title="${esc(t('Deixa este terreno como está e começa outro'))}">${esc(t('Novo terreno'))}</button>
          <button type="button" class="btn small" data-t="delete" title="${esc(t('Tira este terreno do mapa'))}">${esc(t('Apagar terreno'))}</button>
          <button type="button" class="btn small" data-t="models" id="tbSeeModels">${esc(t('Ver em Modelos'))}</button>
          <button type="button" class="btn small primary" data-t="apply" id="tbApply">${esc(t('Criar'))}</button>
        </div>
      </div>
    </div>`;
}

export function mountTerrain(panel) {
  body = $('[data-body="terrain"]', panel);
  bindNumSteps(body);
  bindList($('[data-built]', body), { open: async (id) => { if (id !== editing?.groupId && await mayLeave()) { setTool(null); setPlacing(null); await openTerrain(id); refresh(); showOnMap(); } }, forget: (id) => { if (editing?.groupId === id) { setTool(null); fresh(); } } });
  field('tbR').value = opts.radius; field('tbK').value = opts.strength; field('tbLevel').value = opts.level;
  body.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-tool]');
    if (tb) { setTool(tool === tb.dataset.tool ? null : tb.dataset.tool); return; }
    // (the texture chosen already: a click on it goes to painting too)
    if (e.target.name === 'tbLayer') { pickLayer(+e.target.value || 0); return; }
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const a = b.dataset.t, i = +b.dataset.i;
    if (a === 'flat') setPlacing(placing && !placing.picture ? null : { picture: null });
    else if (a === 'image') field('tbFile').click();
    else if (a === 'undo') undo();
    else if (a === 'redo') redo();
    else if (a === 'new') newOne();
    else if (a === 'delete') remove();
    else if (a === 'models') { const o = editing?.project.objects.find(o => o.group?.id === editing.groupId); if (o) showModel(o.model); }
    else if (a === 'apply') apply();
    else if (a === 'addLayer') addLayer();
    else if (a === 'tex') pickTexture(i);
    else if (a === 'drop') dropLayer(i);
    else if (a === 'cover') coverAll();
  });
  body.addEventListener('input', (e) => { if (['tbW', 'tbL', 'tbCell'].includes(e.target.id)) { sizeInfo(); drawPlace(); } });
  body.addEventListener('change', (e) => {
    const id = e.target.id;
    if (['tbW', 'tbL', 'tbCell'].includes(id)) { sizeInfo(); drawPlace(); }
    else if (id === 'tbFile') { const f = e.target.files?.[0]; e.target.value = ''; if (f) fromPicture(f); }
    else if (id === 'tbR') { opts.radius = Math.max(1, Math.min(300, val('tbR', 10))); keep(); drawRing(); }
    else if (id === 'tbK') { opts.strength = Math.max(1, Math.min(100, val('tbK', 50))); keep(); }
    else if (id === 'tbLevel') { opts.level = Math.max(-500, Math.min(500, val('tbLevel', 0))); keep(); }
    else if (id === 'tbName') rename(e.target.value);
    else if (e.target.dataset.surf !== undefined) setGround(+e.target.dataset.surf, +e.target.value);
    else if (!ter) return;
    else if (id === 'tbNW' || id === 'tbNL') sizeTo(val('tbNW', T.sizeOf(ter)[0]), val('tbNL', T.sizeOf(ter)[1]));
    else if (id === 'tbNCell') {
      const g = T.recellTerrain(ter, +e.target.value);
      if (!g) { toast(t('Grande demais com quadrados desse tamanho: use quadrados maiores'), 'warn'); refresh(); } else regrid(g);
    }
    else if (id === 'tbTile') change(() => { ter.tile = Math.max(1, Math.min(64, val('tbTile', 8))); });
    else if (id === 'tbFit' || id === 'tbBand') {
      // (the band of the edge changed: the game's ground under it is looked for again)
      change(() => { if (id === 'tbFit') ter.fit = e.target.checked; else ter.band = Math.max(1, Math.min(100, val('tbBand', 8))); });
      ground = null; sampling++;
      if (ter.fit) sampleGround();
      refit(); updateView();
    }
    else if (id === 'tbLod') change(() => { ter.lod = e.target.checked; });
    else if (id === 'tbShade') change(() => { ter.shade = e.target.checked ? { ...SHADE_DEFAULT, night: isSp() } : null; });
    else if (id.startsWith('tbShade') && ter.shade) {
      change(() => {
        const s = ter.shade, cut = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
        if (id === 'tbShadeK') s.strength = cut(val('tbShadeK', 80), 0, 100);
        else if (id === 'tbShadeSun') s.sun = e.target.value === '1';
        else if (id === 'tbShadeAz') s.az = ((cut(val('tbShadeAz', 120), -360, 720) % 360) + 360) % 360;
        else if (id === 'tbShadeEl') s.el = cut(val('tbShadeEl', 35), 5, 90);
      });
    }
  });
}

const typed = () => [Math.max(MIN_SIDE, val('tbW', SIDE)), Math.max(MIN_SIDE, val('tbL', SIDE))];
function sizeInfo() {
  const cell = +field('tbCell').value || 1, [w, l] = typed();
  const nx = Math.round(w / cell), ny = Math.round(l / cell), n = (nx + 1) * (ny + 1);
  const el = field('tbSize');
  if (Math.max(w, l) > T.MAX_SIDE) el.textContent = t('Cada lado vai até {0} m', num(T.MAX_SIDE));
  else if (n > T.MAX_POINTS) el.textContent = t('Grande demais com quadrados desse tamanho: use quadrados maiores');
  else { const g = chunkGrid({ nx, ny, cell }, !isSp()); el.textContent = t('{0} em {1}', plural(n, 'ponto', 'pontos'), plural(g.ci * g.cj, 'peça', 'peças')); }
}

export function showTerrain(groupId) {
  shown = true;
  // (the panel is drawn again once the terrain is read: until then it showed the one changed before, or the start)
  // (the one open already goes on as it is; what was not made yet in another one is asked about; nothing changes while the models are made)
  if (groupId && !busy && !(ter && editing?.groupId === groupId && editing.project === app.project)) mayLeave().then(async (ok) => { if (ok) { setTool(null); await openTerrain(groupId); } if (shown) refresh(); });
  if (!listening) bindMouse();
  app.textureTarget = takeTexture;
  if (ter && frame && shownH && !view) buildView();
  refresh();
  syncShown();
  // the server of Testar: SA-MP 0.3.7 does not load custom models, and the terrain is made of them
  if (!isSp()) fetch('/api/test/info').then(r => r.json()).then((i) => { warn037 = i?.serverKind === 'samp'; if (shown) refresh(); }).catch(() => {});
}

export function hideTerrain() {
  if (!shown) return;
  shown = false;
  setTool(null);
  setPlacing(null);
  showHidden();
  dropView();                                       // (made again when the panel opens: the terrain itself stays)
  if (app.textureTarget === takeTexture) app.textureTarget = null;
  app.texturePick = null;                           // (a texture asked for and not chosen)
  drawGrips();
  app.vp.requestRender();
}

// Another project: a terrain being changed belonged to the other one
export function terrainProjectChanged() {
  stopNow?.();
  if (tool || own) setTool(null);                    // (nothing to let go of when the panel never opened)
  setPlacing(null);
  newName = '';
  editing = null; ter = null; frame = null; history = []; future = []; hidden = []; dirty = false; ground = null; shownH = null; sampling++;
  dropView();
}

// The project changed under the panel (undo, redo, a piece deleted): a terrain being changed is read again from it
export function terrainProjectEdited() {
  if (shown && !editing) drawList($('[data-built]', body));
  if (!shown || !editing || busy) return;
  const an = anchorOf(editing.project, editing.groupId);
  if (!an) {
    // (the terrain is gone: what was changed in it and not made yet stays, as a new one)
    if (dirty) { editing = null; hidden = []; appliedKey = ''; syncShown(); } else { setTool(null); fresh(); }
    refresh(); return;
  }
  drawList($('[data-built]', body), editing.groupId);
  if (document.activeElement !== field('tbName')) field('tbName').value = an.group.name;
  if (keyOf(an) === appliedKey) {
    // (moved or turned on the map: what is drawn goes with it)
    const fr = frameAt(an);
    if (['x', 'y', 'z'].some(k => Math.abs(fr[k] - frame[k]) > 1e-3) || Math.abs(Math.sin((fr.yaw - frame.yaw) / 2)) > 1e-5) { frame = fr; placeView(); ground = null; sampling++; if (ter.fit) sampleGround(); refresh(); }
    return;
  }
  openTerrain(editing.groupId).then(refresh);
}

function fresh() {
  showHidden();
  app.texturePick = null; pictured = false;
  ter = null; frame = null; editing = null; dirty = false; appliedKey = ''; ground = null; shownH = null; lastBuild = null;
  history = []; future = []; rampFrom = null; newName = '';
  dropView();
}

export const anchorOf = (p, groupId) => p.objects.find(o => o.group?.id === groupId && o.group.gen?.type === 'terrain' && o.group.gen.params?.terrain);
const keyOf = (an) => { const k = an.group.gen.params.terrain; return `${k.h.length}:${k.p.length}:${k.h.slice(-64)}:${k.p.slice(-64)}:${JSON.stringify({ ...k, h: 0, p: 0 })}`; };

// Where a terrain of the project is, from the piece that keeps it
export function frameAt(an) {
  // (turn: the one of that piece alone, when it was turned by hand: editor/groupKeep.js)
  const [ax, ay, az, turn = 0] = an.group.gen.params.at || [0, 0, 0], yaw = ((an.rz || 0) - turn) * Math.PI / 180;
  return { x: an.x - (ax * Math.cos(yaw) - ay * Math.sin(yaw)), y: an.y - (ax * Math.sin(yaw) + ay * Math.cos(yaw)), z: an.z - az, yaw };
}

async function openTerrain(groupId) {
  const p = app.project, an = anchorOf(p, groupId);
  const got = an && await T.unpackTerrain(an.group.gen.params.terrain);
  if (app.project !== p || !shown) return;                    // (another project was opened, or the panel closed, while it was read)
  if (!got) { toast(t('Este terreno não tem mais a grade (só as peças)'), 'warn'); fresh(); return; }
  showHidden();
  ter = got;
  frame = frameAt(an);
  editing = { groupId, project: p };
  appliedKey = keyOf(an); dirty = false;
  history = []; future = []; pictured = false; app.texturePick = null;
  opts.layer = Math.min(opts.layer, ter.layers.length - 1);
  lastBuild = an.group.gen.params.made || null;
  ground = null; shownH = new Float32Array(ter.heights);
  buildView();
  if (ter.fit) sampleGround();
  app.editor.select([]);
}

// ------------------------------------------------------------------------------------------------ starting: a flat grid or a picture

// The place under the pointer: the ground or the water there (the level of the sea where nothing is loaded yet); null for the sky
function placeUnder(e) {
  const ndc = app.vp.ndc(e), g = groundAt(app.editor, ndc);
  if (g) return { x: snap(g.x), y: snap(g.y), z: snap(g.z), yaw: 0 };
  const rc = new THREE.Raycaster(), p = new THREE.Vector3();
  rc.setFromCamera(ndc, app.vp.camera);
  return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p) && p.distanceTo(rc.ray.origin) < 6000 ? { x: snap(p.x), y: snap(p.y), z: 0, yaw: 0 } : null;
}

// Choosing the place of a new terrain on the map (p: { picture }, or null to stop): nothing is made before the click
function setPlacing(p) {
  if (placing?.line) { placing.line.removeFromParent(); placing.line.geometry.dispose(); placing.line.material.dispose(); }
  placing = p;
  if (body) {
    $('[data-t="flat"]', body).setAttribute('aria-pressed', String(!!p && !p.picture));
    $('[data-t="image"]', body).setAttribute('aria-pressed', String(!!p?.picture));
  }
  app.vp.renderer.domElement.style.cursor = p ? 'crosshair' : '';
  if (p) toast(t('Arraste no mapa para desenhar o terreno, ou só clique para pôr um com as medidas do painel (Esc cancela)'), 'ok', 5000);
  app.vp.requestRender();
}
// The terrain drawn from one corner to the pointer: its middle and its size (null while the mouse hardly moved: a click)
function drawn(e) {
  const a = placing.from, rc = new THREE.Raycaster(), p = new THREE.Vector3(), cell = +field('tbCell').value || 1;
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  if (Math.hypot(e.clientX - a.cx, e.clientY - a.cy) < 8 || !rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -a.z), p)) return null;
  const side = (d) => Math.sign(d || 1) * Math.max(Math.ceil(MIN_SIDE / cell) * cell, Math.min(T.MAX_SIDE, Math.round(Math.abs(d) / cell) * cell));
  const dx = side(p.x - a.x), dy = side(p.y - a.y);
  return { at: { x: snap(a.x + dx / 2), y: snap(a.y + dy / 2), z: a.z, yaw: 0 }, size: [Math.abs(dx), Math.abs(dy)] };
}
function drawPlace() {
  if (!placing) return;
  // (in whole squares, two at least: as it is made)
  const cell = +field('tbCell').value || 1, { at: c } = placing, [w, l] = typed().map(v => Math.max(2, Math.round(v / cell)) * cell / 2);
  if (!placing.line) {
    placing.line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true }));
    placing.line.renderOrder = 998; placing.line.frustumCulled = false; placing.line.userData.noPick = true; placing.line.raycast = () => {};
    app.vp.scene.add(placing.line);
  }
  placing.line.visible = !!c;
  if (c) placing.line.geometry.setFromPoints([[-w, -l], [w, -l], [w, l], [-w, l]].map(([x, y]) => new THREE.Vector3(c.x + x, c.y + y, c.z + 0.1)));
  app.vp.requestRender();
}

const high = (v) => Math.max(-T.TALLEST, Math.min(T.TALLEST, v));          // (more than the heights that are kept)
function start(picture, where) {
  const cell = +field('tbCell').value || 1, [w, l] = typed();
  if (Math.max(w, l) > T.MAX_SIDE) { toast(t('Cada lado vai até {0} m', num(T.MAX_SIDE)), 'warn'); return; }
  const made = T.newTerrain(w, l, cell, START_LAYERS.map(x => ({ ...x })));
  if (!made) { toast(t('Grande demais com quadrados desse tamanho: use quadrados maiores'), 'warn'); return; }
  showHidden();
  ter = made; ter.shade = { ...SHADE_DEFAULT, night: isSp() };
  if (picture) T.heightsFromPicture(ter, picture.data, picture.width, picture.height, high(val('tbLow', 0)), high(val('tbHigh', 40)));
  frame = where; editing = null; dirty = true; pictured = !!picture; appliedKey = ''; lastBuild = null;
  history = []; future = []; ground = null; shownH = new Float32Array(ter.heights);
  setPlacing(null);
  buildView();
  setTool('up');
  refresh();
}

// The one being changed stays as it is in the project, but what was not made yet would be lost: asks first
// (a flat one just put on the map has nothing to lose; one made from a picture has)
const unmade = () => dirty && (history.length > 0 || pictured);
const mayLeave = async () => !unmade() || showConfirm(editing ? t('Começar outro terreno? O que mudou neste e ainda não foi refeito se perde.') : t('Começar outro terreno? Este ainda não foi criado e se perde.'), { confirmText: t('Começar outro') });
async function newOne() {
  if (!await mayLeave()) return;
  setTool(null); fresh(); refresh();
}

// "Apagar terreno": out of the project (one step of the history), or out of the panel when it was not made yet
async function remove() {
  if (busy) return;
  if (!editing && unmade() && !await showConfirm(t('Apagar este terreno? Ele ainda não foi criado, e o que foi desenhado se perde.'), { confirmText: t('Apagar') })) return;
  const gone = editing;
  setTool(null); fresh();
  if (gone) {
    gone.project.removeItems(t('Apagar terreno'), gone.project.objects.filter(o => o.group?.id === gone.groupId).map(o => o.uid));
    app.editor.syncAll();
    toast(t('Terreno apagado (Ctrl+Z traz de volta)'), 'ok');
  }
  refresh();
}

async function fromPicture(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), w = Math.max(2, Math.round(bmp.width * k)), h = Math.max(2, Math.round(bmp.height * k));
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    setPlacing({ picture: g.getImageData(0, 0, w, h) });
  } catch { toast(t('Não deu para ler esta imagem'), 'error'); }
}

// ------------------------------------------------------------------------------------------------ the textures

// Choosing a texture is to paint with it, and a click on one of the Texturas tab puts it in its place
function pickLayer(i) { opts.layer = i; if (tool !== 'paint') setTool('paint'); else refresh(); }
// The kind of ground of a texture: its picture, its name and what it is made of change together, also where it is painted already. The first
// one covers the terrain, so it is the ground of all of it; another one gets ready to paint
function setGround(i, surface) {
  const l = ter?.layers[i];
  if (!l) return;
  opts.layer = i;
  change(() => { Object.assign(l, GROUND_LOOK.get(surface), { surface }); });
  loadTextures();
  if (i && tool !== 'paint') setTool('paint');
}
// The whole terrain of the texture marked
function coverAll() {
  if (!ter?.layers[opts.layer]) return;
  change(() => { T.coverWith(ter, opts.layer); }, true);
  toast(t('O terreno todo ficou com a textura {0}', opts.layer + 1), 'ok');
}
// it: { model, txd, texture }. A picture of a piece of a terrain of the project is one of the textures that terrain was made with: that one is
// taken, since the piece goes away when its terrain is made again
function putTexture(i, it) {
  const own = /^samsp_c(\d+)$/i.exec(String(it.txd || '')), piece = own && app.project.objects.find(o => o.group?.gen?.type === 'terrain' && o.model === +own[1]);
  const from = piece && anchorOf(app.project, piece.group.id)?.group.gen.params.terrain.layers.find(l => l.texture.toLowerCase() === String(it.texture).toLowerCase());
  const src = from || it;
  opts.layer = i;
  change(() => { Object.assign(ter.layers[i], { model: src.model || 0, txd: String(src.txd || ''), texture: String(src.texture || '') }); });
  loadTextures();
}
// The Texturas tab: with no object selected, the texture clicked goes to the one marked in the panel
function takeTexture(it) {
  if (!shown || !ter || app.editor.selection.length || !ter.layers[opts.layer]) return false;
  putTexture(opts.layer, it);
  toast(t('Textura {0} do terreno trocada', opts.layer + 1), 'ok');
  return true;
}
function pickTexture(i) {
  if (!ter?.layers[i]) return;
  app.texturePick = (it) => {
    app.texturePick = null;
    if (ter?.layers[i]) putTexture(i, it);
  };
  $('button.tab[data-tab="textures"]')?.click();
  toast(t('Clique numa textura da aba Texturas'), 'ok');
}
function addLayer() {
  if (!ter || ter.layers.length >= T.LAYERS) return;
  // (the first kind of ground the terrain does not have yet, ready to paint)
  const kind = T.TERRAIN_SURFACES.map(([v]) => v).find(v => !ter.layers.some(l => l.surface === v)) ?? 10;
  change(() => { ter.layers.push({ ...GROUND_LOOK.get(kind), surface: kind }); });
  loadTextures();
  pickLayer(ter.layers.length - 1);
}
function dropLayer(i) {
  if (!ter || i < 1 || !ter.layers[i]) return;
  change(() => { T.dropLayer(ter, i); }, true);
  opts.layer = Math.min(opts.layer, ter.layers.length - 1);
  loadTextures();
}

// ------------------------------------------------------------------------------------------------ changes (with their own undo)

const settings = () => JSON.stringify({ layers: ter.layers, fit: ter.fit, band: ter.band, lod: ter.lod, tile: ter.tile, shade: ter.shade });
function setSettings(s) { Object.assign(ter, JSON.parse(s)); }
// whole: the grid changes too (its copy goes into the undo)
function change(fn, whole = false) {
  const before = { s: settings(), ...(whole ? { h: ter.heights.slice(), p: ter.paint.slice() } : {}) };
  fn();
  push({ before, after: { s: settings(), ...(whole ? { h: ter.heights.slice(), p: ter.paint.slice() } : {}) } });
  if (whole) { if (ter.fit && !ground) sampleGround(); refit(); updateView(); }
  else if (view) { view.mat.uniforms.tile.value = ter.tile; relight(); }
  refresh();
}
const HISTORY_BYTES = 96 * 1024 * 1024;              // (a step of the whole grid of a big terrain is some MB)
const weigh = (v) => (ArrayBuffer.isView(v) ? v.byteLength : v && typeof v === 'object' ? Object.values(v).reduce((n, x) => n + weigh(x), 16) : typeof v === 'string' ? v.length : 8);
function push(step) {
  step.n = nextStep();
  history.push(step);
  let bytes = 0;
  for (const s of history) bytes += (s.bytes ??= weigh(s));
  while (history.length > 60 || (bytes > HISTORY_BYTES && history.length > 5)) bytes -= history.shift().bytes;
  future = [];
  dirty = true;
  syncShown();
}
// Another size, or squares of another size: the grid itself changes (and the middle of the terrain, with where it is on the map)
const gridNow = () => ({ nx: ter.nx, ny: ter.ny, cell: ter.cell, heights: ter.heights.slice(), paint: ter.paint.slice(), frame: { ...frame } });
function putGrid(g) {
  Object.assign(ter, { nx: g.nx, ny: g.ny, cell: g.cell, heights: g.heights.slice(), paint: g.paint.slice() });
  frame = { ...g.frame };
  shownH = new Float32Array(ter.heights); ground = null; sampling++; at = null;
  buildView();
}
function regrid(g, shift = [0, 0]) {
  const before = gridNow(), c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
  putGrid({ ...g, frame: { ...frame, x: snap(frame.x + shift[0] * c - shift[1] * s), y: snap(frame.y + shift[0] * s + shift[1] * c) } });
  push({ before: { g: before }, after: { g: gridNow() } });
  if (ter.fit) sampleGround();
  refit(); updateView();
  refresh();
}
// add: squares added to each side ({ l, r, b, u }; see resizeTerrain)
function resize(add) {
  const got = T.resizeTerrain(ter, add);
  if (!got) { toast(t('O terreno não pode ficar desse tamanho: cada lado vai de 2 quadrados a {0} m, com até {1} pontos', num(T.MAX_SIDE), num(T.MAX_POINTS)), 'warn'); refresh(); return; }
  regrid(got.grid, got.shift);
}
// The size typed: the same on both sides
function sizeTo(w, l) {
  const dx = Math.max(2, Math.round(w / ter.cell)) - ter.nx, dy = Math.max(2, Math.round(l / ter.cell)) - ter.ny;
  if (!dx && !dy) { refresh(); return; }
  resize({ l: Math.floor(dx / 2), r: Math.ceil(dx / 2), b: Math.floor(dy / 2), u: Math.ceil(dy / 2) });
}

// The name: of a terrain already made it changes at once (its models get it too); of a new one it waits for "Criar"
function rename(text) {
  const p = editing?.project || app.project, was = editing ? anchorOf(p, editing.groupId)?.group.name : newName || nextName(p);
  const name = String(text).trim() === was ? was : goodName(p, text, editing?.groupId);
  if (name && name !== was) { if (editing) { renameBuilt(p, editing.groupId, name); syncModels(p); } else newName = name; }
  field('tbName').value = name || was;
  refresh();
}
function showOnMap() {
  if (!ter || !frame) return;
  const r = Math.hypot(...T.sizeOf(ter)) / 2;
  let lo = 0, hi = 0;
  for (const h of ter.heights) { if (h < lo) lo = h; if (h > hi) hi = h; }
  const c = Math.abs(Math.cos(frame.yaw)), s = Math.abs(Math.sin(frame.yaw)), [w, l] = T.sizeOf(ter), x = Math.min(r, (w * c + l * s) / 2), y = Math.min(r, (w * s + l * c) / 2);
  app.editor.focusBox(new THREE.Box3(new THREE.Vector3(frame.x - x, frame.y - y, frame.z + lo), new THREE.Vector3(frame.x + x, frame.y + y, frame.z + hi + 0.5)));
}

function put(st) {
  if (st.g) putGrid(st.g);
  if (st.s) {
    const was = `${ter.fit} ${ter.band}`;
    setSettings(st.s);
    if (`${ter.fit} ${ter.band}` !== was) { ground = null; sampling++; }        // (another band of the edge: its ground is looked for again)
  }
  if (st.h) { ter.heights.set(st.h); ter.paint.set(st.p); }
  if (st.rect) T.putRect(ter, st.rect);
}
function undo() { const st = history.pop(); if (!st) return; st.n = nextStep(); future.push(st); put(st.before); after(); }
function redo() { const st = future.pop(); if (!st) return; st.n = nextStep(); history.push(st); put(st.after); after(); }
export const terrainSteps = { undo: () => (busy ? 0 : history.at(-1)?.n || 0), redo: () => (busy ? 0 : future.at(-1)?.n || 0), step: (again) => (again ? redo() : undo()) };
function after() {
  dirty = true; syncShown();
  opts.layer = Math.min(opts.layer, ter.layers.length - 1);
  if (ter.fit && !ground) sampleGround();
  refit(); updateView();
  if (view) view.mat.uniforms.tile.value = ter.tile;
  loadTextures();
  refresh();
}

// While the terrain is changed, its pieces hide and the preview shows it as it will be; as it was made, the pieces show
function syncShown() {
  const same = !!editing && !dirty;
  if (editing && !same && !hidden.length) {
    hidden = editing.project.objects.filter(o => o.group?.id === editing.groupId).map(o => o.uid);
    for (const u of hidden) { const n = app.editor.nodes.get(u); if (n) n.visible = false; }
  } else if (same) showHidden();
  if (view) view.group.visible = shown && (!editing || dirty);
  drawGrips();
  app.vp.requestRender();
}
function showHidden() {
  for (const u of hidden) { const n = app.editor.nodes.get(u); if (n) n.visible = true; }
  hidden = [];
}

// ------------------------------------------------------------------------------------------------ the edge on the game's ground

// The heights of the game's ground under the points of the band (by its collision), in the terrain's space: of the surface nearest to the
// terrain there (not a roof or a bridge over it)
async function sampleGround() {
  if (!ter || !frame) return;
  const me = ++sampling, t0 = performance.now(), got = await groundUnder(ter, frame, () => me !== sampling);
  if (!got || me !== sampling || !ter) return;
  ground = got;
  refit(); updateView(); refresh();
  if (performance.now() - t0 > 3000) toast(t('A borda do terreno achou o chão do jogo'), 'ok');
}
// (of a terrain in a place, { x, y, z, yaw }; stopped(): it is not wanted anymore. Null when it stopped, or there is no ground to look at)
export async function groundUnder(ter, frame, stopped = () => false) {
  const gc = sharedGround(app.gd, app.streamer);
  if (!gc) return null;
  const pts = T.bandPoints(ter), out = new Float32Array(T.pointCount(ter)).fill(NaN), W = ter.nx + 1;
  const cs = Math.cos(frame.yaw), sn = Math.sin(frame.yaw);
  for (let n = 0; n < pts.length; n++) {
    const k = pts[n], i = k % W, j = (k - i) / W, lx = T.px(ter, i), ly = T.py(ter, j);
    const x = frame.x + lx * cs - ly * sn, y = frame.y + lx * sn + ly * cs, top = frame.z + ter.heights[k] + 60;
    let zs = gc.surfacesAt(x, y, top, top - 500);
    for (let w = 0; zs === null && w < 60; w++) { await new Promise(r => setTimeout(r, 250)); if (stopped()) return null; zs = gc.surfacesAt(x, y, top, top - 500); }
    if (zs?.length) { const h = frame.z + ter.heights[k]; out[k] = zs.reduce((b, z) => (Math.abs(z - h) < Math.abs(b - h) ? z : b)) - frame.z; }
    if (n % 500 === 499) { await new Promise(r => setTimeout(r, 0)); if (stopped()) return null; }
  }
  return out;
}
function refit(rc = null) {
  if (!ter) return;
  if (!shownH || shownH.length !== ter.heights.length) shownH = new Float32Array(ter.heights);
  T.fittedHeights(ter, ter.fit ? ground : null, shownH, rc);
}

// ------------------------------------------------------------------------------------------------ the preview on the map

// The terrain is drawn as it will be when it is made: the light painted on its points (formats/shade.js), the light and the filter of the hour and
// of the weather and the fog (world/gameLight.js), and its textures over each other as in its model (mixFaces of editor/terrainBuild.js: from
// the smallest share to the biggest, and none on top with an alpha the game does not draw)
const VERT = /* glsl */`
attribute vec4 w; attribute vec4 day; attribute vec4 night;
uniform float tile; uniform vec4 saLight; uniform vec4 saGain;
varying vec2 vUv; varying vec4 vW; varying vec3 vL;
#include <fog_pars_vertex>
void main() {
  vUv = vec2( position.x, -position.y ) / tile;
  vW = w;
  vL = min( vec3( 1.0 ), mix( day.rgb, night.rgb, saLight.w ) * saGain.w + saLight.rgb );
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
uniform sampler2D t0; uniform sampler2D t1; uniform sampler2D t2; uniform sampler2D t3;
uniform vec4 saGain;
varying vec2 vUv; varying vec4 vW; varying vec3 vL;
#include <fog_pars_fragment>
void order( inout vec4 a, inout vec4 b ) { if ( a.w > b.w ) { vec4 c = a; a = b; b = c; } }
float over( float w, float under ) { return under > 0.0 ? max( w / under, ${SHOWN.toFixed(6)} ) : 1.0; }
void main() {
  vec4 a = vec4( texture2D( t0, vUv ).rgb, vW.x ), b = vec4( texture2D( t1, vUv ).rgb, vW.y ), c = vec4( texture2D( t2, vUv ).rgb, vW.z ), d = vec4( texture2D( t3, vUv ).rgb, vW.w );
  order( a, b ); order( c, d ); order( a, c ); order( b, d ); order( b, c );
  float s = a.w + b.w;
  vec3 col = mix( a.rgb, b.rgb, over( b.w, s ) );
  s += c.w; col = mix( col, c.rgb, over( c.w, s ) );
  s += d.w; col = mix( col, d.rgb, over( d.w, s ) );
  gl_FragColor = vec4( min( col * vL, vec3( 1.0 ) ) * saGain.rgb, 1.0 );
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const gray = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255]), 1, 1);
gray.needsUpdate = true;

function dropView() {
  if (!view) return;
  view.group.removeFromParent();
  view.geo.dispose(); view.mat.dispose();
  ring?.geometry.dispose(); ring?.material.dispose();
  view = null; ring = null;
  lightSoon();
  drawGrips();
  app.vp.requestRender();
}

function buildView() {
  dropView();
  if (!ter) return;
  const n = T.pointCount(ter), W = ter.nx + 1;
  const pos = new Float32Array(n * 3);
  for (let j = 0, k = 0; j <= ter.ny; j++) for (let i = 0; i <= ter.nx; i++, k++) { pos[k * 3] = T.px(ter, i); pos[k * 3 + 1] = T.py(ter, j); pos[k * 3 + 2] = shownH[k]; }
  const idx = new (n > 65535 ? Uint32Array : Uint16Array)(ter.nx * ter.ny * 6);
  for (let j = 0, w = 0; j < ter.ny; j++) for (let i = 0; i < ter.nx; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx[w++] = a; idx[w++] = b; idx[w++] = d; idx[w++] = a; idx[w++] = d; idx[w++] = c;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('day', new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true));
  geo.setAttribute('night', new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true));
  geo.setAttribute('w', new THREE.BufferAttribute(ter.paint, 4, true));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { t0: { value: gray }, t1: { value: gray }, t2: { value: gray }, t3: { value: gray }, tile: { value: ter.tile }, ...lightUniforms, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, fog: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.noPick = true; mesh.raycast = () => {};
  const group = new THREE.Group();
  group.userData.noPick = true;
  group.add(mesh);
  view = { group, mesh, geo, mat, yaw: frame.yaw };
  placeView();
  lightIn(null);
  lightSoon();
  geo.computeBoundingSphere();
  app.vp.scene.add(group);
  loadTextures();
  syncShown();
}
function placeView() {
  if (!view || !frame) return;
  view.group.position.set(frame.x, frame.y, frame.z);
  view.group.rotation.set(0, 0, frame.yaw);
  view.group.updateMatrixWorld(true);
  if (view.yaw !== frame.yaw) { view.yaw = frame.yaw; relight(); }                // (the sun of the shading turns with the terrain)
}

// The light painted on the terrain when it is made, by its options and its turn on the map (null: not shaded)
const shadeOf = (ter, yaw, sp) => (ter.shade ? shadeFor({ ...ter.shade, az: ter.shade.az + yaw * 180 / Math.PI }, sp) : null);

// The light of the points of a rect (all of them without one), by the heights drawn. At once and without the shadows the terrain casts on
// itself: lightSoon brings those
function lightIn(rc) {
  const a = view.geo.attributes, day = a.day.array, night = a.night.array, W = ter.nx + 1, H = shownH, c = ter.cell;
  const shade = shadeOf(ter, frame.yaw, isSp()), of = openLight(shade || { strength: 0 });
  const i0 = rc ? Math.max(0, rc.i0 - 1) : 0, i1 = rc ? Math.min(ter.nx, rc.i1 + 1) : ter.nx, j0 = rc ? Math.max(0, rc.j0 - 1) : 0, j1 = rc ? Math.min(ter.ny, rc.j1 + 1) : ter.ny;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const il = Math.max(0, i - 1), ih = Math.min(ter.nx, i + 1), jl = Math.max(0, j - 1), jh = Math.min(ter.ny, j + 1);
    const x = -(H[j * W + ih] - H[j * W + il]) / ((ih - il) * c), y = -(H[jh * W + i] - H[jl * W + i]) / ((jh - jl) * c), l = Math.hypot(x, y, 1), k = (j * W + i) * 4;
    if (shade) of.day(day, k, x / l, y / l, 1 / l); else of.day(day, k, 0, 0, 1);
    night.set(of.night, k);
  }
  return { j0, j1 };
}
const lightChanged = (g) => { for (const k of ['day', 'night']) { g.attributes[k].clearUpdateRanges(); g.attributes[k].needsUpdate = true; } app.vp.requestRender(); };

// The light with the shadows, worked out away from the window a moment after the last change
let lightJob = null, lightTimer = 0;
function lightSoon() {
  clearTimeout(lightTimer); lightJob?.cancel(); lightJob = null;
  if (view && ter?.shade) lightTimer = setTimeout(lightNow, 200);
}
async function lightNow() {
  const v = view;
  if (!v || !ter?.shade || shownH.length !== v.geo.attributes.position.count) return;
  const r = lightJob = job({ light: true, t: { nx: ter.nx, ny: ter.ny, cell: ter.cell, paint: new Uint8Array(0) }, heights: shownH.slice(), opts: { shade: shadeOf(ter, frame.yaw, isSp()) } });
  let got = null;
  try { got = await r.promise; } catch { return; } finally { if (lightJob === r) lightJob = null; }
  if (view !== v || got.day.length !== v.geo.attributes.day.array.length) return;
  v.geo.attributes.day.array.set(got.day); v.geo.attributes.night.array.set(got.night);
  lightChanged(v.geo);
}
function relight() {
  if (!view || !ter) return;
  lightIn(null); lightChanged(view.geo); lightSoon();
}

// The preview follows the grid (rc: only the points of this rect changed; shape: their heights too, not only their textures)
function updateView(rc = null, shape = true) {
  if (!view || !ter) return;
  const g = view.geo, pos = g.attributes.position, W = ter.nx + 1;
  if (pos.count !== T.pointCount(ter)) { buildView(); return; }
  const { j0, j1 } = shape ? lightIn(rc) : rc;
  if (shape) for (let j = j0; j <= j1; j++) for (let i = 0; i <= ter.nx; i++) pos.array[(j * W + i) * 3 + 2] = shownH[j * W + i];
  for (const [a, size] of shape ? [[pos, 3], [g.attributes.day, 4], [g.attributes.night, 4], [g.attributes.w, 4]] : [[g.attributes.w, 4]]) {
    a.clearUpdateRanges();
    if (rc) a.addUpdateRange(j0 * W * size, (j1 - j0 + 1) * W * size);
    a.needsUpdate = true;
  }
  if (!rc) g.computeBoundingSphere();
  if (shape) lightSoon();
  app.vp.requestRender();
}

let texSeq = 0;
async function loadTextures() {
  if (!view || !ter) return;
  const me = ++texSeq;
  for (let l = 0; l < T.LAYERS; l++) {
    const L = ter.layers[l];
    let tex = gray;
    if (L?.texture) {
      for (const name of app.models.chainNames(L.txd)) {
        const map = await app.models.loadTxd(name);
        const hit = map.get(L.texture) || [...map.values()].find(x => String(x.name).toLowerCase() === L.texture.toLowerCase());
        if (hit) { tex = hit.texture; break; }
      }
    }
    if (me !== texSeq || !view) return;
    if (tex !== gray && tex.wrapS !== THREE.RepeatWrapping) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true; }
    view.mat.uniforms['t' + l].value = tex;
  }
  app.vp.requestRender();
  renderLayers();
}

// ------------------------------------------------------------------------------------------------ the brushes on the map

function setTool(k) {
  tool = k; rampFrom = null;
  $$('[data-tool]', body).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  const ed = app.editor;
  if (tool && !own) {
    prevHook = ed.clickHook;
    // (a click does not select objects while a brush is chosen)
    const hook = own = ed.clickHook = () => { if (tool && own === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  } else if (!tool && own) {
    if (ed.clickHook === own) ed.clickHook = prevHook;
    own = prevHook = null;
  }
  at = null; drawRing(); drawGrips();
  if (body) refresh();
}

// ------------------------------------------------------------------------------------------------ the size, on the map

// With no brush chosen, eight squares on the border: the corners and the middle of the sides. Each one: which sides it moves
const SIDES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
// The size while one is dragged (squares added to each side), or the one the terrain has: [x0, y0, x1, y1] in the terrain's space
function extent() {
  const [w, l] = T.sizeOf(ter), g = grip?.add || { l: 0, r: 0, b: 0, u: 0 }, c = ter.cell;
  return [-w / 2 - g.l * c, -l / 2 - g.b * c, w / 2 + g.r * c, l / 2 + g.u * c];
}
const gripPoint = ([sx, sy], [x0, y0, x1, y1]) => {
  const x = sx < 0 ? x0 : sx > 0 ? x1 : (x0 + x1) / 2, y = sy < 0 ? y0 : sy > 0 ? y1 : (y0 + y1) / 2, [w, l] = T.sizeOf(ter);
  return [x, y, (T.heightAt(ter, Math.max(-w / 2, Math.min(w / 2, x)), Math.max(-l / 2, Math.min(l / 2, y)), shownH || ter.heights) ?? 0) + 0.1];
};
function drawGrips() {
  const on = shown && !!ter && !!frame && !tool && !busy && !placing;
  if (!on) { if (grips) { grips.removeFromParent(); grips.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); grips = null; } gripAt = -1; return; }
  if (!grips) {
    grips = new THREE.Group();
    grips.userData.noPick = true;
    const mark = (o, order) => { o.renderOrder = order; o.frustumCulled = false; o.userData.noPick = true; o.raycast = () => {}; grips.add(o); };
    mark(new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true, opacity: 0.8 })), 998);
    const pts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true }));
    pts.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SIDES.length * 3), 3));
    mark(pts, 999);
    app.vp.scene.add(grips);
  }
  grips.position.set(frame.x, frame.y, frame.z); grips.rotation.set(0, 0, frame.yaw);
  const box = extent(), at8 = SIDES.map(s => new THREE.Vector3(...gripPoint(s, box))), [line, pts] = grips.children, col = pts.geometry.getAttribute('color'), c = new THREE.Color();
  line.geometry.setFromPoints(at8); pts.geometry.setFromPoints(at8);
  SIDES.forEach((_, i) => { c.set(i === (grip ? grip.i : gripAt) ? 0xffffff : 0xf0a630); col.setXYZ(i, c.r, c.g, c.b); });
  col.needsUpdate = true;
  grips.updateMatrixWorld(true);
  app.vp.requestRender();
}
// The square of the border under the pointer (on the screen), or -1
function gripUnder(e) {
  if (!grips) return -1;
  const rect = app.vp.renderer.domElement.getBoundingClientRect(), box = extent(), v = new THREE.Vector3();
  let best = -1, d = 13;
  SIDES.forEach((s, i) => {
    v.set(...gripPoint(s, box)).applyMatrix4(grips.matrixWorld).project(app.vp.camera);
    if (v.z < -1 || v.z > 1) return;
    const far = Math.hypot(rect.left + (v.x + 1) / 2 * rect.width - e.clientX, rect.top + (1 - v.y) / 2 * rect.height - e.clientY);
    if (far < d) { d = far; best = i; }
  });
  return best;
}
// The pointer on the plane of the square dragged, in the terrain's space
function onPlane(e, z) {
  const rc = new THREE.Raycaster(), p = new THREE.Vector3();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  if (!rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(frame.z + z)), p) || p.distanceTo(rc.ray.origin) > 6000) return null;
  const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw), x = p.x - frame.x, y = p.y - frame.y;
  return [x * c + y * s, y * c - x * s];
}
function dragGrip(e) {
  const p = onPlane(e, grip.z), [sx, sy] = SIDES[grip.i], [w, l] = T.sizeOf(ter), c = ter.cell;
  if (!p) return;
  const add = { l: 0, r: 0, b: 0, u: 0 }, most = (n, len) => Math.max(2 - n, Math.min(Math.floor((T.MAX_SIDE - len) / c), 1e6));
  const dx = Math.round((p[0] - grip.from[0]) / c), dy = Math.round((p[1] - grip.from[1]) / c);
  if (sx < 0) add.l = Math.max(2 - ter.nx, Math.min(most(ter.nx, w), -dx)); else if (sx > 0) add.r = Math.max(2 - ter.nx, Math.min(most(ter.nx, w), dx));
  if (sy < 0) add.b = Math.max(2 - ter.ny, Math.min(most(ter.ny, l), -dy)); else if (sy > 0) add.u = Math.max(2 - ter.ny, Math.min(most(ter.ny, l), dy));
  grip.add = add;
  field('tbNW').value = w + (add.l + add.r) * c; field('tbNL').value = l + (add.b + add.u) * c;
  drawGrips();
}
function dropGrip() {
  const add = grip?.add;
  grip = null;
  app.vp.renderer.domElement.style.cursor = '';
  if (add && (add.l || add.r || add.b || add.u)) resize(add); else drawGrips();
}

// The point of the terrain under the pointer, in its space: [x, y, z] or null
function terrainPoint(e) {
  if (!ter || !frame) return null;
  const rc = new THREE.Raycaster();
  rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const o = rc.ray.origin.clone().sub(new THREE.Vector3(frame.x, frame.y, frame.z)).applyAxisAngle(new THREE.Vector3(0, 0, 1), -frame.yaw);
  const d = rc.ray.direction.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), -frame.yaw);
  return T.rayHit(ter, o.toArray(), d.toArray(), 6000, shownH);
}

const RING = 64;
function drawRing() {
  if (!view || !at || !tool) { if (ring) ring.visible = false; app.vp.requestRender(); return; }
  if (!ring) {
    ring = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 }));
    ring.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING * 3), 3));
    ring.renderOrder = 998; ring.frustumCulled = false; ring.userData.noPick = true; ring.raycast = () => {};
    view.group.add(ring);
  }
  ring.visible = true;
  ring.material.color.set(tool === 'down' || (tool === 'up' && held) ? 0xff5555 : 0xf0a630);
  const pos = ring.geometry.attributes.position;
  const r = tool === 'ramp' && !rampFrom ? Math.min(opts.radius, 4) : opts.radius;
  for (let i = 0; i < RING; i++) {
    const a = i / RING * 2 * Math.PI, x = at[0] + Math.cos(a) * r, y = at[1] + Math.sin(a) * r;
    pos.setXYZ(i, x, y, (T.heightAt(ter, x, y, shownH) ?? at[2]) + 0.15);
  }
  pos.needsUpdate = true;
  app.vp.requestRender();
}
let held = false;

// dt: the time since the last touch, in sixtieths of a second (the brush works as fast with any number of frames)
function dab(p, dt = 1) {
  const r = opts.radius, k = Math.min(3, opts.strength / 100 * dt);
  const kind = tool === 'up' && held ? 'down' : tool;
  const rc = kind === 'paint' ? T.paintDab(ter, opts.layer, p[0], p[1], r, k) : T.shapeDab(ter, kind, p[0], p[1], r, k, opts.level);
  if (!rc) return;
  stroke.rc = T.joinRect(stroke.rc, rc);
  if (kind === 'paint') { updateView(rc, false); return; }
  refit(rc); updateView(rc);
}

function begin(e) {
  const p = terrainPoint(e);
  if (!p) return false;
  if (tool === 'flat' && e.ctrlKey) { opts.level = Math.round(p[2] * 100) / 100; field('tbLevel').value = opts.level; keep(); return true; }
  if (tool === 'ramp') {
    if (!rampFrom) { rampFrom = p; toast(t('Agora clique no fim da rampa'), 'ok'); return true; }
    const before = { h: ter.heights.slice(), p: ter.paint.slice() };
    const rc = T.rampDab(ter, rampFrom, p, opts.radius);
    rampFrom = null;
    if (rc) { pushRect(before, rc); refit(rc); updateView(rc); }
    return true;
  }
  stroke = { before: { h: ter.heights.slice(), p: ter.paint.slice() }, rc: null, last: p };
  if (!ticking) { ticking = true; requestAnimationFrame(strokeTick); }
  dab(p);
  return true;
}
function finish() {
  if (!stroke) return;
  const { before, rc } = stroke;
  stroke = null;
  // (painting where that texture is all there is: nothing changes, and it says why)
  if (rc && tool === 'paint' && T.sameRect(ter, before.p, rc)) { toast(t('Este chão já é todo da textura {0}. Marque outra para pintar por cima dela, ou troque o tipo dela para mudar o chão todo.', opts.layer + 1), 'warn', 6000); return; }
  if (rc) pushRect(before, rc);
}
// one step of the undo for the points of rc that changed from `before` (copies of the whole grid)
function pushRect(before, rc) {
  const was = T.takeRect({ nx: ter.nx, heights: before.h, paint: before.p }, rc);
  push({ before: { rect: was }, after: { rect: T.takeRect(ter, rc) } });
  refresh();
}

function bindMouse() {
  listening = true;
  const dom = app.vp.renderer.domElement;
  let wait = null;
  // (on the window, before the editor: the brush takes the press before the object under it)
  window.addEventListener('pointerdown', (e) => {
    if (shown && placing && e.button === 0 && e.target === dom) {
      e.stopPropagation(); e.preventDefault();
      const c = placeUnder(e);
      if (c) placing.from = { ...c, cx: e.clientX, cy: e.clientY }; else toast(t('Clique no chão ou na água'), 'warn');
      return;
    }
    if (shown && !tool && ter && !busy && e.button === 0 && e.target === dom) {
      const i = gripUnder(e);
      if (i < 0) return;
      e.stopPropagation(); e.preventDefault();
      const z = gripPoint(SIDES[i], extent())[2];
      grip = { i, z, from: onPlane(e, z) || [0, 0], add: null };
      dom.style.cursor = 'grabbing';
      drawGrips();
      return;
    }
    if (!shown || !tool || !ter || e.button !== 0 || e.target !== dom || busy) return;
    held = e.shiftKey;
    if (!begin(e)) return;
    e.stopPropagation(); e.preventDefault();
  }, true);
  let look = null;
  window.addEventListener('pointermove', (e) => {
    if (shown && placing) {
      if (e.buttons & 6) return;                  // the camera is turning
      if (placing.from) {
        e.stopPropagation();
        if (!(e.buttons & 1)) { placing.from = null; return; }
        const d = drawn(e);
        placing.at = d?.at || placing.from;
        if (d) { field('tbW').value = d.size[0]; field('tbL').value = d.size[1]; placing.size = d.size; sizeInfo(); }
        drawPlace();
        return;
      }
      const first = !look;
      look = e;
      if (first) requestAnimationFrame(() => { const ev = look; look = null; if (!placing) return; placing.at = ev.target === dom ? placeUnder(ev) : null; drawPlace(); });
      return;
    }
    if (grip) { e.stopPropagation(); if (e.buttons & 1) dragGrip(e); else dropGrip(); return; }
    if (shown && !tool && ter && grips && !e.buttons) {
      const i = e.target === dom ? gripUnder(e) : -1;
      if (i !== gripAt) { gripAt = i; dom.style.cursor = i >= 0 ? 'grab' : ''; drawGrips(); }
    }
    if (!shown || !tool || !ter) return;
    if (stroke && !(e.buttons & 1)) finish();
    if (e.target !== dom && !stroke) { at = null; drawRing(); return; }
    if (stroke) e.stopPropagation();
    if (e.buttons & 6) return;                    // the camera is turning
    held = e.shiftKey;
    const first = !wait;
    wait = e;
    if (first) requestAnimationFrame(() => {
      const ev = wait; wait = null;
      if (!shown || !tool) return;
      at = terrainPoint(ev);
      drawRing();
    });
  }, true);
  // while the button is held, the brush works at every frame (raising and lowering go on in the same place)
  let last = 0;
  strokeTick = (now) => {
    if (!stroke) { last = 0; ticking = false; return; }
    if (at && shown && tool) {
      // (along the way from the last touch, a touch every quarter of the radius: a quick move leaves no gaps)
      const dt = Math.min(4, (now - (last || now - 16.7)) / 16.7), from = stroke.last || at;
      const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(at[0] - from[0], at[1] - from[1]) / (opts.radius * 0.25))));
      for (let s = 1; s <= n; s++) dab([from[0] + (at[0] - from[0]) * s / n, from[1] + (at[1] - from[1]) * s / n], s === n ? dt : 1);
      stroke.last = at;
    }
    last = now;
    requestAnimationFrame(strokeTick);
  };
  const end = (e) => {
    if (grip) { e.stopPropagation(); dropGrip(); return; }
    if (placing?.from) {
      // drawn: the terrain takes that place and size; only a click: the measures of the panel, with its middle there
      e.stopPropagation();
      const d = drawn(e), from = placing.from;
      placing.from = null;
      if (d) { field('tbW').value = d.size[0]; field('tbL').value = d.size[1]; }
      start(placing.picture, d ? d.at : { x: from.x, y: from.y, z: from.z, yaw: 0 });
      return;
    }
    if (!stroke) return;
    e.stopPropagation(); finish();
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('keydown', (e) => {
    if (!shown) return;
    if (e.key === 'Escape' && grip) { grip.add = null; dropGrip(); refresh(); e.stopPropagation(); return; }
    if (e.key === 'Escape' && placing) { setPlacing(null); e.stopPropagation(); return; }
    if (e.key === 'Escape' && rampFrom) { rampFrom = null; drawRing(); e.stopPropagation(); }
    if (e.key === 'Shift' && !held) { held = true; drawRing(); }
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift' && held) { held = false; drawRing(); } });
  // Alt + wheel: the size of the circle
  dom.parentElement.addEventListener('wheel', (e) => {
    if (!shown || !tool || !e.altKey) return;
    e.stopPropagation(); e.preventDefault();
    opts.radius = Math.max(1, Math.min(300, Math.round(opts.radius * (e.deltaY < 0 ? 1.15 : 1 / 1.15) * 10) / 10));
    field('tbR').value = opts.radius; keep();
    drawRing();
  }, { capture: true, passive: false });
}

// ------------------------------------------------------------------------------------------------ making the models

// One job in a worker of its own: { promise, cancel }
function job(message, onProgress) {
  const w = new Worker(new URL('../formats/terrain.worker.js', import.meta.url), { type: 'module' });
  let open = true, end = null;
  const promise = new Promise((resolve, reject) => {
    end = (err, v) => { if (!open) return; open = false; w.terminate(); if (err) reject(err); else resolve(v); };
    w.onmessage = (ev) => { const d = ev.data; if ('progress' in d) onProgress?.(d.progress); else if (d.ok) end(null, d); else end(new Error(d.error || 'erro')); };
    w.onerror = (e) => { e.preventDefault?.(); end(new Error(e.message || 'worker')); };
  });
  w.postMessage(message, [message.heights.buffer, message.t.paint.buffer]);
  return { promise, cancel: () => end(new Error('cancel')) };
}

export function nextName(p) {
  const [pre, post = ''] = t('Terreno {0}', '\u0001').split('\u0001');
  let n = 0;
  for (const o of p.objects) {
    const nm = o.group?.name || '';
    if (nm.startsWith(pre) && nm.endsWith(post)) { const k = parseInt(nm.slice(pre.length, nm.length - post.length), 10); if (k > n) n = k; }
  }
  return t('Terreno {0}', n + 1);
}

// The pictures of the textures (TEXNATIVE) of the layers of a terrain: [{ name, bytes }] by layer, each one under a name of its own
async function layerNatives(ter) {
  const cache = new Map(), out = [], names = new Set(), seen = new Map();
  for (const [i, l] of ter.layers.entries()) {
    const nat = l.texture ? await nativeOf(app.gd, l.txd, l.texture, cache) : null;
    let name = String(l.texture || 'sams_terrain_' + i).toLowerCase().slice(0, 31), bytes = nat?.bytes;
    if (!bytes) ({ name, bytes } = paintedTexture(null, ('sams_terrain_' + i).slice(0, 31), [150, 150, 150, 255]));
    // (the same picture in two layers is one; another one with that name goes under a name of its own, inside the picture too)
    const key = nat?.bytes ? `${l.txd}|${l.texture}`.toLowerCase() : '', same = key && seen.get(key);
    if (same) { out.push(same); continue; }
    if (names.has(name)) { name = `${name.slice(0, 28)}_${i}`; bytes = renameNative(bytes, name); }
    names.add(name);
    const one = { name, bytes };
    if (key) seen.set(key, one);
    out.push(one);
  }
  return out;
}

// The files of the models of a terrain from its recipe, what the project keeps of it (params of its first piece): the terrain (packTerrain:
// its heights in steps of Q), and in build its turn on the map (yaw, radians: the sun of the shading turns with it) and the game's ground
// under its edge (packGround). The same recipe makes the same files, byte by byte: a restore point keeps only the recipe, and the models are
// made again when it is opened (ui/versionModels.js). Pieces: [{ c (the piece, see terrain.worker.js), far, hd, lod }], hd and lod (or null)
// as { label, files, opts } for saveBuiltModel. setRun(job or null): the job, to cancel it
async function recipeFiles(params, sp, name, onProgress, setRun) {
  const ter = await T.unpackTerrain(params.terrain), b = params.build;
  if (!ter || !b) throw new Error('recipe');
  const ground = ter.fit && b.ground ? await T.unpackGround(ter, b.ground) : null, natives = await layerNatives(ter);
  if (ter.fit && b.ground && !ground) throw new Error('recipe');
  const shade = shadeOf(ter, b.yaw, sp);
  const run = job({
    t: { nx: ter.nx, ny: ter.ny, cell: ter.cell, paint: ter.paint }, heights: T.fittedHeights(ter, ground),
    opts: { names: natives.map(n => n.name), surfaces: ter.layers.map(l => l.surface | 0), tile: ter.tile, lod: sp && ter.lod, shade, mp: !sp },
  }, (f) => onProgress?.(f));
  setRun?.(run);
  let made;
  try { made = await run.promise; } finally { setRun?.(null); }
  return made.chunks.map((c) => {
    const of = (list) => [...new Set(list.map(l => natives[l]))], own = of(c.used), txd = txdOf(own.map(n => n.bytes)), part = made.chunks.length > 1 ? `${c.ci + 1}-${c.cj + 1}` : '', label = pieceName(name, part);
    // how far it is drawn: as far as its farthest corner and some more (in the Singleplayer, its LOD comes after that)
    const half = farOf((c.i1 - c.i0) * ter.cell, (c.j1 - c.j0) * ter.cell), far = Math.round(Math.min(MP_FAR, half + 300));
    const hd = { label, files: { dff: new Uint8Array(c.dff), txd, col: new Uint8Array(c.col) }, opts: { textures: own.map(n => n.name), drawDist: sp ? Math.min(SP_HD_FAR, Math.round(half + 80)) : 300 } };
    let lod = null;
    if (c.lod) {
      lod = { label: pieceName(name, part, true), files: { dff: new Uint8Array(c.lod.dff), txd, col: new Uint8Array(c.lod.col) }, opts: { textures: own.map(n => n.name), drawDist: LOD_FAR } };
    }
    return { c, far, hd, lod };
  });
}

// The models of a terrain of a restore point made again (ui/versionModels.js): save(code, files, opts) keeps the ones it is asked for, by
// the codes its build gave them
export async function remakeTerrain(params, sp, save, onProgress, setRun) {
  const pieces = await recipeFiles(params, sp, '', (f) => onProgress?.(f * 0.9), setRun);
  for (const [n, { hd, lod }] of pieces.entries()) {
    onProgress?.(0.9 + 0.1 * n / pieces.length);
    const [a, b] = params.build.codes[n] || [];
    await save(a, hd.files, hd.opts);
    if (lod) await save(b, lod.files, lod.opts);
  }
}

// The pieces of a terrain (ter, in the place at: { x, y, z, yaw }) as items of the project, with their models: { data, size }. ground: the game's ground under its
// edge (groundUnder), for one with fit; id, name: of its group; save(label, files, opts): keeps a model, { code, id } (saveBuiltModel, or holdModel for a draft);
// still(): throws when it is not wanted anymore; setRun(job or null): the job, to cancel it
export async function terrainItems(ter, at, { sp, id, name, ground = null, save, onProgress = null, setRun = null, still = () => {} }) {
  const t0 = performance.now();
  // (made from what the project keeps, so that the same files come out of it later: the heights and the ground in steps of 2 cm)
  const params = { terrain: await T.packTerrain(ter), build: { yaw: at.yaw, ground: ter.fit && ground ? await T.packGround(ground) : null, codes: [] } };
  still();
  const pieces = await recipeFiles(params, sp, name, (f) => onProgress?.(f * 0.9), setRun);
  // each piece: its model, with the textures it has (and its LOD in the Singleplayer)
  const cs = Math.cos(at.yaw), sn = Math.sin(at.yaw), data = [];
  let size = 0;
  for (const [n, { c, far, hd, lod }] of pieces.entries()) {
    onProgress?.(0.9 + 0.1 * n / pieces.length);
    still();
    const m = await save(hd.label, hd.files, hd.opts);
    still();
    if (!m.id) throw new Error(t('Não há mais ids livres para modelos'));
    size += hd.files.dff.length + hd.files.col.length + hd.files.txd.length;
    let lodRef = null;
    if (lod) {
      const lm = await save(lod.label, lod.files, lod.opts);
      still();
      if (!lm.id) throw new Error(t('Não há mais ids livres para modelos'));
      lodRef = { of: m.id, model: lm.id, p: [0, 0, 0], q: [0, 0, 0, 1] };
      size += lod.files.dff.length + lod.files.txd.length;
      params.build.codes.push([m.code, lm.code]);
    } else params.build.codes.push([m.code]);
    const x = at.x + c.cx * cs - c.cy * sn, y = at.y + c.cx * sn + c.cy * cs, z = at.z + c.zc;
    data.push({
      kind: 'objects', model: m.id, x, y, z, rx: 0, ry: 0, rz: at.yaw * 180 / Math.PI, materials: [],
      ...(lodRef ? { lod: lodRef } : {}), ...(sp ? {} : { streamDist: far, drawDist: far }),
      group: { id, name, part: `${c.ci + 1}_${c.cj + 1}`, gen: { type: 'terrain', params: {} }, src: 0, n },
    });
  }
  const c0 = pieces[0].c, made = { ms: Math.round(performance.now() - t0), size, pieces: pieces.length };
  data[0].group.gen.params = { terrain: params.terrain, at: [c0.cx, c0.cy, c0.zc], made, build: params.build };
  return { data, made };
}
// What went wrong in the making, for the user
export const terrainError = (e) => (e?.message === 'tall' ? t('Um pedaço do terreno tem mais de 500 m entre o ponto mais baixo e o mais alto: o jogo não guarda uma colisão assim')
  : e?.message === 'verts' ? t('Um pedaço do terreno passou do limite de vértices de um modelo') : e?.message || String(e));

async function apply() {
  if (!ter || busy) return;
  if (!ter.layers.length) return;
  if (ter.fit && !ground) { toast(t('Esperando achar o chão do jogo na borda'), 'warn'); sampleGround(); return; }
  // (all of it as it is now: nothing of the panel changes meanwhile, but another project may be opened)
  const p = editing?.project || app.project, sp = isSp(), at = frame, from = editing, edge = ter.fit && ground ? ground : null;
  const id = editing?.groupId || newGroupId();
  const name = editing ? (anchorOf(p, id)?.group.name || nextName(p)) : freeName(p, newName || nextName(p));
  busy = true;
  setTool(null);
  let run = null, stop = false;
  stopNow = () => { stop = true; run?.cancel(); };
  const still = () => { if (stop || app.project !== p) throw new Error('cancel'); };
  const info = field('tbInfo'), free = freezePanel(body, info);
  info.innerHTML = `<span data-tb-pct>${esc(t('Fazendo o terreno: {0}%', 0))}</span> <button type="button" class="btn small" data-tb-stop>${esc(t('Cancelar'))}</button>`;
  info.querySelector('[data-tb-stop]').onclick = (e) => { e.target.disabled = true; stopNow?.(); };
  const onProgress = (f) => { const s = info.querySelector('[data-tb-pct]'); if (s) s.textContent = t('Fazendo o terreno: {0}%', Math.round(f * 100)); };
  try {
    const { data, made } = await terrainItems(ter, at, { sp, id, name, ground: edge, save: saveBuiltModel, onProgress, setRun: (r) => { run = r; if (stop) r?.cancel(); }, still });
    lastBuild = made;
    const old = from ? p.objects.filter(o => o.group?.id === id).map(o => o.uid) : [];
    showHidden();
    p.importItems(from ? t('Mudar o terreno') : t('Criar terreno'), old, data);
    app.editor.syncAll();
    editing = { groupId: id, project: p };
    appliedKey = keyOf(anchorOf(p, id));
    dirty = false; history = []; future = []; newName = ''; pictured = false;
    syncModels(p);                                // (its models take the exact name of it: the ones of before only wait for an undo)
    toast(t('Terreno "{0}" feito em {1} s: {2}, {3}.', name, one(made.ms / 1000), plural(data.length, 'peça', 'peças'), kb(made.size)), 'success', 6000);
  } catch (e) {
    if (e?.message === 'cancel') toast(t('O terreno não foi feito (cancelado)'), 'warn');
    else toast(terrainError(e), 'error');
  } finally {
    busy = false; stopNow = null;
    free();
    syncShown();
    refresh();
  }
}

// ------------------------------------------------------------------------------------------------ the panel follows the terrain

function renderLayers() {
  if (!ter || !body) return;
  const tip = isSp() ? t('Muda a textura e o tipo de chão dela: os passos, a poeira dos pneus e a grama do jogo') : t('Muda a textura e o tipo de chão dela: os passos e a poeira dos pneus');
  const surf = (v) => T.TERRAIN_SURFACES.map(([s, n]) => `<option value="${s}"${s === v ? ' selected' : ''}>${esc(t(n))}</option>`).join('');
  field('tbLayers').innerHTML = ter.layers.map((l, i) => `
    <div class="tb-layer${i === opts.layer ? ' on' : ''}" data-layer="${i}">
      <label class="tb-pick" title="${esc(t('Marca esta textura para pintar'))}"><input type="radio" name="tbLayer" value="${i}"${i === opts.layer ? ' checked' : ''}><i class="tb-thumb"></i>
        <span><b>${esc(t('Textura {0}', i + 1))}</b><small translate="no">${esc(l.texture || '-')}</small></span></label>
      <select data-surf="${i}" title="${esc(tip)}" aria-label="${esc(t('Tipo de chão da textura {0}', i + 1))}">${surf(l.surface)}</select>
      <div class="tb-layer-btns"><button type="button" class="btn small" data-t="tex" data-i="${i}" title="${esc(t('Troca só a imagem: escolha outra na aba Texturas (clique nela). O tipo de chão continua'))}">${esc(t('Outra textura'))}</button>${i ? `<button type="button" class="btn small" data-t="drop" data-i="${i}" title="${esc(t('Tira esta textura do terreno: o que ela pintou volta para a primeira'))}">${esc(t('Tirar'))}</button>` : ''}</div>
    </div>`).join('');
  ter.layers.forEach((l, i) => {
    if (l.texture) app.texlib?.thumb(l.txd, l.texture, (url) => { const el = $(`.tb-layer[data-layer="${i}"] .tb-thumb`, body); if (el && url && ter?.layers[i] === l) el.style.backgroundImage = `url("${url}")`; });
  });
  field('tbAddLayer').hidden = ter.layers.length >= T.LAYERS;
}

function refresh() {
  scopeChanged();
  if (!body) return;
  const on = !!ter;
  drawList($('[data-built]', body), editing?.groupId);
  drawGrips();
  field('tbStart').hidden = on; field('tbEdit').hidden = !on;
  if (!on) { sizeInfo(); return; }
  const sp = isSp();
  const nameBox = field('tbName'), [gw, gl] = T.sizeOf(ter);
  if (document.activeElement !== nameBox) nameBox.value = editing ? anchorOf(editing.project, editing.groupId)?.group.name || '' : newName || nextName(app.project);
  if (!grip) { field('tbNW').value = gw; field('tbNL').value = gl; field('tbNCell').value = String(ter.cell); }
  field('tbModels').hidden = field('tbSeeModels').hidden = !editing;
  $('[data-t="undo"]', body).disabled = !history.length; $('[data-t="redo"]', body).disabled = !future.length;
  field('tbLevelRow').hidden = tool !== 'flat';
  const paintHint = opts.layer ? t('Arraste no terreno para pintar com a textura marcada. Trocar o tipo ou a textura dela muda também o que ela já pintou; para ter as duas, marque outra.')
    : t('A textura 1 já cobre o terreno: pintar com ela tira o que as outras pintaram. Para mudar o chão todo de uma vez, troque o tipo ou a textura dela.');
  const hints = { ramp: rampFrom ? t('Agora clique no fim da rampa') : t('Clique no começo da rampa; o raio é a meia largura dela.'), paint: paintHint };
  field('tbHint').textContent = tool ? (hints[tool] || t('Alt + roda do mouse muda o raio.')) : t('Escolha um pincel e arraste no terreno, ou arraste os quadrados da borda para mudar o tamanho. O botão direito gira a câmera.');
  renderLayers();
  field('tbTile').value = ter.tile;
  field('tbFit').checked = ter.fit; field('tbBand').value = ter.band; field('tbBandRow').hidden = !ter.fit;
  field('tbLodRow').hidden = !sp; field('tbLod').checked = ter.lod;
  const sh = ter.shade;
  field('tbShade').checked = !!sh; field('tbShadeBox').hidden = !sh;
  if (sh) { field('tbShadeK').value = sh.strength; field('tbShadeSun').value = sh.sun ? '1' : '0'; field('tbShadeAz').value = sh.az; field('tbShadeEl').value = sh.el; field('tbShadeSunBox').hidden = !sh.sun; }
  const [w, l] = T.sizeOf(ter), g = chunkGrid(ter, !sp), models = g.ci * g.cj * (sp && ter.lod ? 2 : 1);
  const lines = [t('{0} × {1} m, quadrados de {2} m: {3}', num(w), num(l), ter.cell, plural(g.ci * g.cj, 'peça', 'peças')), plural(models, 'modelo próprio', 'modelos próprios')];
  if (lastBuild && !dirty) lines.push(t('Feito em {0} s: {1}', one(lastBuild.ms / 1000), kb(lastBuild.size)));
  if (ter.fit && !ground) lines.push(t('Procurando o chão do jogo na borda'));
  if (!busy) field('tbInfo').innerHTML = lines.map(esc).join('<br>');
  // what the game takes
  const warns = [];
  if (sp) {
    const mine = editing ? editing.project.objects.filter(o => o.group?.id === editing.groupId).reduce((n, o) => n + (o.lod ? 2 : 1), 0) : 0;
    const total = newModels(app.project).common - mine + models;
    if (total > MODEL_ROOM.common) warns.push(t('O jogo original aceita {0} modelos novos sem o Open Limit Adjuster: com este terreno, o projeto usa {1}. Use quadrados maiores, tire o LOD ou instale o Open Limit Adjuster.', MODEL_ROOM.common, total));
  } else if (warn037) warns.push(t('O servidor SA-MP 0.3.7 não carrega modelos próprios: no jogo aparece o modelo base de cada um. Use o servidor open.mp ou o SA-MP 0.3.DL.'));
  field('tbWarn').hidden = !warns.length; field('tbWarn').textContent = warns.join(' ');
  field('tbApply').textContent = editing ? t('Refazer o terreno') : t('Criar');
  field('tbApply').disabled = busy;
}
