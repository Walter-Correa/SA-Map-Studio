// SPDX-License-Identifier: MPL-2.0
// The room builder (Montar > Cômodos): the plan is drawn on the map (the corners of each room, with grid and angle snaps), doors, windows,
// passages and stairs go on it, each room gets its finishes, and the plan becomes pieces of the game (the kit of SA-MP) or one own model.
// The construction keeps its plan (in the group of its pieces, on the piece that keeps it: see editor/roomPlan.js), so "Editar a planta"
// opens it again and the pieces are made again with the same finishes. The math is in editor/roomPlan.js; the own model in ui/roomModel.js.
// The plan always is one that can be built: each change goes through editor/roomHeal.js, and the furniture follows it (editor/roomRefit.js).
import * as THREE from 'three';
import { app, $, $$, esc, plural, toast, store, showConfirm } from './common.js';
import { freezePanel } from './busyCover.js';
import { t, uiLocale } from './i18n.js';
import { newGroupId, makeObject } from '../editor/project.js';
import { listBox, bindList, showOnMap, drawList, goodName } from './builtList.js';
import { freeName, renameBuilt, builtGroups, builtItems } from '../editor/builtNames.js';
import { makePieces } from '../editor/groupKeep.js';
import { groundUnder } from '../editor/groundFollow.js';
import { mergePieces, changedPieces, pieceKey } from '../editor/roomPieces.js';
import * as RP from '../editor/roomPlan.js';
import { WALL_STYLES, wallModel } from '../editor/autoInterior.js';
import { mpLimits, STREAMER } from '../editor/diagnosis.js';
import { furnishPlan } from '../editor/roomFurnish.js';
import { refit } from '../editor/roomRefit.js';
import { healStory, healPoly, closeRoom } from '../editor/roomHeal.js';
import { modelForPlan } from './roomModel.js';
import { issueText } from '../editor/roomChecks.js';
import { numStep, bindNumSteps } from './numStep.js';
import { SHADE_DEFAULT } from '../formats/shade.js';
import { kb, one } from './modelShade.js';
import { scopeChanged, nextStep, DRAFT } from '../editor/undoScope.js';

const D2R = Math.PI / 180;
const num = (v, d = 2) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: d });
const FACE_NAMES = { in: 'Parede de dentro', out: 'Parede de fora', floor: 'Piso', ceil: 'Teto', base: 'Rodapé' };
const KIND_NAMES = { door: 'Porta', window: 'Janela', gap: 'Vão' };
const isMp = () => app.project?.mode !== 'sp';

let body = null, shown = false;
let plan = null;                 // the plan being drawn (see editor/roomPlan.js)
let frame = null;                // { x, y, z, yaw }: where the plan is on the map (null until the first corner)
let story = 0;
let tool = null;                 // 'room' | 'door' | 'window' | 'gap' | 'stair' | 'erase' | null
let draft = [];                  // the corners of the room being drawn
let hover = null;                // the point under the pointer, snapped (plan frame)
let hoverFree = false;           // Ctrl held over the map (no snap)
let stairFoot = null;
let selRoom = null, selOpen = -1;
let editing = null;              // { groupId, project } while a construction of the project is changed
let newName = '';                // the name typed for one that was not made yet ('': the next "Construção 1, 2...")
let hidden = [];                 // the pieces of that construction, hidden while it is changed
let history = [], future = [];
let applied = '';                // the plan as the construction has it (while it is the same, the pieces show and not the ghosts)
let overlay = null, ghosts = null, ghostMat = null;
let lastPieces = null;           // { items, issues } of the plan as it is
let drag = null;                 // { pts: [[id of the room, i]...], from (where the corner was), before (the plan), moved, lost }
let ground = null;               // the place under the pointer before the first corner of a new plan (there is no frame yet)
let gone = null;                 // { groupId, project }: the construction that went out (deleted, or its making undone) and may come back
let fitted = null;               // where the furniture goes with the plan as it is (see editor/roomRefit.js)
let ownHook = null, prevHook = null;
let busy = false;                // a model being made
let working = false;             // ... with its progress in the info line
// the size a new door, window or passage gets (the last one chosen for each kind)
const openDefaults = { door: { w: 1, h: 2.2, sill: 0 }, window: { w: 1.2, h: 1.2, sill: 1 }, gap: { w: 1.2, h: 2.2, sill: 0 } };

// ------------------------------------------------------------------------------------------------ the panel

export function roomsBody() {
  const styles = WALL_STYLES.map(([, name], i) => `<option value="${i}">${esc(t(name))}</option>`).join('');
  return `
    <div class="bp-body rb" data-body="rooms" hidden>
      ${listBox('rooms')}
      <label class="field">${esc(t('Nome'))}<input id="rbName" maxlength="40" spellcheck="false" autocomplete="off"></label>
      <label class="field">Peças<select id="rbMode"><option value="kit">Paredes, pisos e escadas do SA-MP (objetos)</option><option value="model">Um modelo próprio com colisão</option></select></label>
      <div class="pair" id="rbMeasures">
        <label class="field">${esc(t('Pé-direito (m)'))}${numStep('<input type="number" id="rbH" step="0.1" min="2.2" max="12" value="3">')}</label>
        <label class="field">${esc(t('Espessura das paredes (m)'))}${numStep('<input type="number" id="rbT" step="0.01" min="0.05" max="1" value="0.2">')}</label>
      </div>
      <div class="bp-note" id="rbKitNote">Com as peças do SA-MP, o pé-direito é 3,5 m, as paredes têm 0,18 m e portas e janelas têm o tamanho das peças.</div>
      <div class="bp-row rb-story"><label class="field">Andar<select id="rbStory"></select></label>
        <button type="button" class="btn small" data-r="addStory" title="Um andar novo em cima do último, com os mesmos cômodos">+ Andar</button>
        <button type="button" class="btn small" data-r="delStory" title="Apaga o andar escolhido">Apagar andar</button></div>
      <div class="bp-grid" id="rbPick" hidden>
        <button type="button" class="btn small" data-r="pickAll" title="${esc(t('Seleciona no mapa todas as peças desta construção e os móveis dela (o mesmo que Alt + clique numa peça)'))}">${esc(t('Selecionar a construção'))}</button>
        <button type="button" class="btn small" data-r="pickOne" id="rbPickOne" title="${esc(t('Seleciona no mapa o piso, o teto, as paredes e os móveis do cômodo escolhido (clique numa peça dele para escolher)'))}">${esc(t('Selecionar o cômodo'))}</button>
      </div>
      <div class="rb-tools" role="toolbar">
        <button type="button" class="btn small" data-tool="room" title="Cada clique marca um canto do cômodo; clique no primeiro canto (ou dê dois cliques) para fechar. Esc cancela">Cômodo</button>
        <button type="button" class="btn small" data-tool="door" title="Clique numa parede para pôr uma porta">Porta</button>
        <button type="button" class="btn small" data-tool="window" title="Clique numa parede para pôr uma janela">Janela</button>
        <button type="button" class="btn small" data-tool="gap" title="Clique numa parede para abrir uma passagem sem porta">Vão</button>
        <button type="button" class="btn small" data-tool="stair" title="Clique no pé da escada e depois para onde ela sobe">Escada</button>
        <button type="button" class="btn small" data-tool="erase" title="Clique num cômodo, porta, janela, vão ou escada para apagar">Apagar</button>
      </div>
      <div class="pair">
        <label class="field">Grade<select id="rbGrid"><option value="1.606">Das peças (1,606 m)</option><option value="1">1 m</option><option value="0.5">0,5 m</option><option value="0.25">0,25 m</option><option value="0.1">0,1 m</option><option value="0">Sem grade</option></select></label>
        <label class="field">Ângulo<select id="rbAng"><option value="90">90°</option><option value="45">45°</option><option value="15">15°</option><option value="0">Livre</option></select></label>
      </div>
      <div class="bp-note">Arraste um canto para mudá-lo (os cômodos que o dividem vão junto, e os móveis se ajustam). Dois cliques numa parede põem um canto nela; dois cliques num canto o tiram. Ctrl solta o ímã.</div>
      <div class="pair" id="rbOpenSize">
        <label class="field">${esc(t('Largura (m)'))}${numStep('<input type="number" id="rbOW" step="0.05" min="0.4" max="20" value="1">')}</label>
        <label class="field">${esc(t('Altura (m)'))}${numStep('<input type="number" id="rbOH" step="0.05" min="0.3" max="12" value="2.2">')}</label>
        <label class="field" id="rbSillRow">${esc(t('Peitoril (m)'))}${numStep('<input type="number" id="rbOS" step="0.05" min="0" max="10" value="1">')}</label>
        <label class="field" id="rbSWRow">${esc(t('Largura da escada (m)'))}${numStep('<input type="number" id="rbSW" step="0.1" min="0.8" max="10" value="1.2">')}</label>
      </div>
      <div class="rb-room" id="rbRoom">
        <div class="bp-info" id="rbRoomInfo"></div>
        <div class="rb-fin" id="rbFin">${RP.FACES.map(f => `
          <div class="rb-face" data-face="${f}"><span class="rb-face-name">${esc(t(FACE_NAMES[f]))}</span>
            <select data-fin="${f}"><option value="">${esc(t('Padrão ({0})', t(WALL_STYLES[RP.STYLE_OF.get(RP.DEFAULT_FIN[f].texture)][1])))}</option>${styles}<option value="lib" hidden></option></select>
            <button type="button" class="btn small" data-r="texlib" data-face="${f}" title="Escolha a textura na aba Texturas (clique nela)">Textura</button></div>`).join('')}
        </div>
        <label class="check"><input type="checkbox" id="rbAllRooms"> Em todos os cômodos</label>
      </div>
      <div class="rb-room" id="rbFurn">
        <div class="bp-row rb-furn-head"><b>${esc(t('Móveis'))}</b>
          <label class="field">${esc(t('Quantidade'))}<select id="rbFurnLevel"><option value="1">${esc(t('Poucos'))}</option><option value="2">${esc(t('Bastante'))}</option></select></label></div>
        <div class="rb-furn-list" id="rbFurnList"></div>
        <div class="bp-grid"><button type="button" class="btn small" data-r="furnish" title="${esc(t('Põe móveis em cada cômodo de todos os andares, pelo tipo dele (os móveis ficam num grupo à parte)'))}">${esc(t('Mobiliar tudo'))}</button></div>
      </div>
      <div class="bp-checks">
        <label class="check"><input type="checkbox" id="rbCeil" checked> Teto no último andar</label>
        <label class="check" id="rbBaseRow"><input type="checkbox" id="rbBase"> Rodapé</label>
        <label class="check" id="rbGlassRow"><input type="checkbox" id="rbGlass" checked> Vidro nas janelas</label>
        <label class="check" id="rbShadeRow"><input type="checkbox" id="rbShade"> ${esc(t('Sombrear o modelo'))}</label>
      </div>
      <div id="rbShadeBox" class="rb-shade" hidden>
        <div class="pair"><label class="field">${esc(t('Força da sombra (%)'))}${numStep('<input type="number" id="rbShadeK" step="5" min="0" max="100" value="80">')}</label>
          <label class="field">${esc(t('Luz do dia'))}<select id="rbShadeSun"><option value="1">${esc(t('Sol e céu'))}</option><option value="0">${esc(t('Só a luz do céu, sem sol fixo'))}</option></select></label></div>
        <div class="pair" id="rbShadeSunBox"><label class="field">${esc(t('Direção do sol (graus, 0 = norte)'))}${numStep('<input type="number" id="rbShadeAz" step="15" min="0" max="359" value="120">')}</label>
          <label class="field">${esc(t('Altura do sol (graus)'))}${numStep('<input type="number" id="rbShadeEl" step="5" min="5" max="90" value="35">')}</label></div>
        <label class="check"><input type="checkbox" id="rbShadeSplit" checked> ${esc(t('Dividir as faces grandes (o arquivo fica maior)'))}</label>
        <div class="bp-note">${esc(t('Pinta nos vértices a luz do céu e as sombras entre as faces, como nos prédios do jogo.'))}</div>
      </div>
      <div class="bp-info" id="rbInfo"></div>
      <button type="button" class="btn small" id="rbBack" data-r="back" hidden title="${esc(t('Refaz as peças da construção como na planta, sem o que foi mudado nelas à mão'))}">${esc(t('Voltar à planta'))}</button>
      <ul class="rb-issues" id="rbIssues"></ul>
      <div class="bp-actions">
        <button type="button" class="btn small" data-r="undo" >Desfazer</button>
        <button type="button" class="btn small" data-r="redo">Refazer</button>
        <button type="button" class="btn small" data-r="clear" title="${esc(t('Tira os cantos que estão sendo marcados; sem eles, todos os cômodos e andares da planta'))}">Limpar</button>
        <button type="button" class="btn small" data-r="new" id="rbNew" hidden title="Deixa esta construção como está e começa a planta de outra">Nova construção</button>
        <button type="button" class="btn small primary" data-r="apply" id="rbApply">Criar</button>
      </div>
    </div>`;
}

const field = (id) => $('#' + id, body);
const val = (id, def = 0) => { const v = parseFloat(String(field(id)?.value ?? '').replace(',', '.')); return Number.isFinite(v) ? v : def; };

export function mountRooms(panel) {
  body = $('[data-body="rooms"]', panel);
  bindNumSteps(body);
  bindList($('[data-built]', body), { open: async (id) => { if (id !== editing?.groupId && await mayLeave()) { setTool(null); openConstruction(id); refresh(); showOnMap(app.project, id); } }, forget: (id) => { if (editing?.groupId === id) { gone = editing; setTool(null); newPlan(); refresh(); } } });
  // (the same steps as Ctrl+Z and the buttons of the top bar)
  const same = [['undo', '#btnUndo'], ['redo', '#btnRedo']], follow = () => { for (const [r, top] of same) { const b = $(`[data-r="${r}"]`, body), o = $(top); if (b && o) { b.disabled = o.disabled; b.title = o.title; } } };
  for (const [, top] of same) if ($(top)) new MutationObserver(follow).observe($(top), { attributes: true, attributeFilter: ['disabled', 'title'] });
  follow();
  body.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-tool]');
    if (tb) { setTool(tool === tb.dataset.tool ? null : tb.dataset.tool); return; }
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const a = b.dataset.r;
    if (a === 'addStory') addStory();
    else if (a === 'delStory') delStory();
    else if (a === 'undo') $('#btnUndo').click();
    else if (a === 'redo') $('#btnRedo').click();
    else if (a === 'clear') clearPlan();
    else if (a === 'apply') apply();
    else if (a === 'new') newOne();
    else if (a === 'back') backToPlan();
    else if (a === 'pickAll') selectPieces(false);
    else if (a === 'pickOne') selectPieces(true);
    else if (a === 'furnish') furnish(b.dataset.room || null);
    else if (a === 'pickRoom') { selRoom = b.dataset.room; selOpen = -1; selStair = -1; refresh(); }
    else if (a === 'texlib') pickTexture(b.dataset.face);
  });
  body.addEventListener('change', (e) => {
    const id = e.target.id;
    if (id === 'rbName') rename(e.target.value);
    else if (id === 'rbMode') change(() => { plan.mode = e.target.value; }, { heal: 'all' });
    else if (id === 'rbH') change(() => { plan.h = Math.max(2.2, Math.min(12, val('rbH', 3))); }, { heal: 'all' });
    else if (id === 'rbT') change(() => { plan.t = Math.max(0.05, Math.min(1, val('rbT', 0.2))); }, { heal: 'all' });
    else if (id === 'rbStory') { story = +e.target.value || 0; selRoom = null; selOpen = -1; refresh(); }
    else if (id === 'rbCeil') change(() => { plan.ceil = e.target.checked; }, { heal: false });
    else if (id === 'rbBase') change(() => { plan.base = e.target.checked; }, { heal: false });
    else if (id === 'rbGlass') change(() => { plan.glass = e.target.checked; }, { heal: false });
    else if (id === 'rbShade') change(() => { plan.shade = e.target.checked ? { ...SHADE_DEFAULT, night: app.project.mode === 'sp', split: true } : null; }, { heal: false });
    else if (id.startsWith('rbShade') && plan.shade) {
      change(() => {
        const s = plan.shade, cut = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
        if (id === 'rbShadeK') s.strength = cut(val('rbShadeK', 80), 0, 100);
        else if (id === 'rbShadeSun') s.sun = e.target.value === '1';
        else if (id === 'rbShadeAz') s.az = ((cut(val('rbShadeAz', 120), -360, 720) % 360) + 360) % 360;
        else if (id === 'rbShadeEl') s.el = cut(val('rbShadeEl', 35), 5, 90);
        else if (id === 'rbShadeSplit') s.split = e.target.checked;
      }, { heal: false });
    }
    else if (e.target.dataset.roomType) { const r = room(e.target.dataset.roomType); if (r) { selRoom = r.id; change(() => { r.type = e.target.value; }, { heal: false }); } }
    else if (id === 'rbFurnLevel') { furnLevel = +e.target.value === 2 ? 2 : 1; store.set('rooms', { furn: furnLevel }); }
    else if (e.target.dataset.fin) setFinish(e.target.dataset.fin, e.target.value === '' ? null : e.target.value === 'lib' ? undefined : kitFinish(+e.target.value));
    else if (['rbOW', 'rbOH', 'rbOS'].includes(id)) {
      const o = selOpen >= 0 ? plan.stories[story].open[selOpen] : null;
      const d = openDefaults[o?.kind || tool];
      if (!d) return;
      d.w = val('rbOW', d.w); d.h = val('rbOH', d.h); if ((o?.kind || tool) === 'window') d.sill = val('rbOS', d.sill);
      if (o) change(() => { o.w = d.w; o.h = d.h; o.sill = o.kind === 'window' ? d.sill : 0; }, { strict: true });
    } else if (id === 'rbSW') { const q = plan.stories[story].stairs[selStair]; if (q) change(() => { q.w = val('rbSW', q.w); }, { heal: false }); }
  });
}

let selStair = -1;
let furnLevel = store.get('rooms', {}).furn === 2 ? 2 : 1;      // how much furniture: a few or a lot (as in Auto Create)

export async function showRooms(groupId) {
  shown = true;
  // (the one already being changed stays as it is drawn, also when the project changed with the panel closed; another one takes its place only with a yes)
  if (groupId && plan && editing?.groupId !== groupId && !await mayLeave()) groupId = null;
  if (!shown) return;
  if (groupId && editing?.groupId !== groupId) openConstruction(groupId);
  else if (!plan) newPlan();
  else if (editing) roomsProjectEdited();
  setupHooks(!!tool);
  app.editor.clickFollowers.add(followClick);
  refresh();
  if (!groupId && !tool) startDrawing();
}
// With no room made yet, the panel starts drawing one: the ball under the pointer shows that the map waits for the first corner
const anyRooms = () => plan.stories.some(s => s.rooms.length);
// Is the place of the plan on the map still to be chosen (by its first corner)?
const unplaced = () => !frame || (!editing && !draft.length && !anyRooms());
function startDrawing(always = false) { if (!anyRooms() && (always || (!editing && !builtGroups(app.project, 'rooms').length))) setTool('room'); }

export function hideRooms() {
  if (!shown) return;
  shown = false;
  setTool(null);
  setupHooks(false);
  app.editor.clickFollowers.delete(followClick);
  clearOverlay(); clearGhosts();
  showHidden(); dropPick();
}

// Another project: the plan drawn stays, but a construction being changed belonged to the other one
export function roomsProjectChanged() {
  gone = null;
  if (!editing) return;
  editing = null; hidden = []; history = []; future = []; gone = null;
  frame = null;
  newPlan();
}

// The project changed under the panel (undo, redo, a piece deleted): a construction being changed is read again from it
export function roomsProjectEdited(ch) {
  if (shown && !editing) {
    drawList($('[data-built]', body));
    // (it came back, by undoing or redoing: the plan is the one of it again)
    if (gone && gone.project === app.project && !draft.length && anchorOf(gone.project, gone.groupId) && (!anyRooms() || ch?.type === 'redo')) { setTool(null); const steps = history; openConstruction(gone.groupId); if (ch?.type === 'redo') history = steps; refresh(); }
  }
  if (!shown || !editing) return;
  const an = anchorOf(editing.project, editing.groupId);
  if (!an) {
    // (the construction is gone: what was drawn over it and not applied yet stays, as the plan of a new one)
    // (and the one whose making was undone goes on as a drawing, to be changed and made again)
    gone = editing;
    if (anyRooms() && (ch?.type === 'undo' || JSON.stringify(plan) !== applied)) { editing = null; hidden = []; applied = ''; plan.furn = null; } else newPlan();
    refresh(); return;
  }
  drawList($('[data-built]', body), editing.groupId);
  if (document.activeElement !== field('rbName')) field('rbName').value = an.group.name;
  // (moved or turned on the map: the plan goes with it)
  const fr = RP.frameOf(an, RP.normalizePlan(an.group.gen.params.plan));
  if (['x', 'y', 'z'].some(k => Math.abs(fr[k] - frame[k]) > 1e-3) || Math.abs(Math.sin((fr.yaw - frame.yaw) * D2R / 2)) > 1e-5) { frame = fr; refresh(); }
  const now = JSON.stringify(RP.normalizePlan(an.group.gen.params.plan));
  if (now === applied) { scheduleGhosts(); return; }      // (a piece changed by hand: only the count of them)
  // (only its furniture or the piece that keeps the plan changed: what is drawn and was not applied yet stays)
  if (shapeOf(now) === shapeOf(applied)) { const n = JSON.parse(now); plan.furn = n.furn; plan.at = n.at; applied = now; refresh(); return; }
  showHidden();
  plan = JSON.parse(now); frame = fr; applied = now;
  history = []; future = [];
  fixSelection();
  refresh();
}

function newPlan() {
  showHidden(); dropPick();
  plan = RP.normalizePlan({ mode: 'kit', stories: [{ rooms: [], open: [], stairs: [] }] });
  frame = null; story = 0; selRoom = null; selOpen = -1; selStair = -1;
  editing = null; history = []; future = []; applied = ''; newName = ''; fitted = null; ground = null;
}
// The name: of a construction already made it changes at once (its furniture and its model get it too); of a new one it waits for "Criar"
function rename(text) {
  const p = editing?.project || app.project, was = editing ? anchorOf(p, editing.groupId)?.group.name : newName || nextName(p);
  const name = String(text).trim() === was ? was : goodName(p, text, editing?.groupId);
  if (name && name !== was) { if (editing) renameBuilt(p, editing.groupId, name); else newName = name; }
  field('rbName').value = name || was;
  refresh();
}

// ------------------------------------------------------------------------------------------------ opening a construction of the project

function anchorOf(p, groupId) {
  return p.objects.find(o => o.group?.id === groupId && o.group.gen?.type === 'rooms' && o.group.gen.params?.plan);
}

function openConstruction(groupId) {
  const p = app.project;
  const anchor = anchorOf(p, groupId);
  const pl = anchor && RP.normalizePlan(anchor.group.gen.params.plan);
  if (!pl) { toast('Esta construção não tem mais a planta (só as peças)', 'warn'); newPlan(); return; }
  showHidden(); dropPick();
  plan = pl; frame = RP.frameOf(anchor, plan);
  story = 0; selRoom = null; selOpen = -1; selStair = -1;
  editing = { groupId, project: p };
  history = []; future = []; fitted = null; gone = null;
  applied = JSON.stringify(plan);
  app.editor.select([]);                     // (the arrows of the selection would be in the way of the corners)
}

// What the pieces are made from: the plan without the types of the rooms and the furniture, which only matter to "Mobiliar", and without the place
// of the piece that keeps it
const shapeOf = (s) => { const p = JSON.parse(s); p.furn = null; p.at = null; for (const st of p.stories) for (const r of st.rooms) r.type = ''; return JSON.stringify(p); };

// While the plan is changed, the pieces of the construction hide and the ghosts show it as it will be; as it is, the pieces show
function syncShown() {
  const same = !pending();
  if (editing) showHidden();
  if (editing && !same) {
    hidden = editing.project.objects.filter(o => o.group && (o.group.id === editing.groupId || (plan.furn && o.group.id === plan.furn))).map(o => o.uid);
    for (const u of hidden) { const n = app.editor.nodes.get(u); if (n) n.visible = false; }
  }
  return same;
}
// Is there something drawn that the project does not have yet?
const pending = () => !editing || shapeOf(JSON.stringify(plan)) !== shapeOf(applied);

function showHidden() {
  for (const u of hidden) { const n = app.editor.nodes.get(u); if (n) n.visible = !app.editor.isItemHidden(u); }       // (hidden in the map list: it stays so)
  hidden = [];
}

// ------------------------------------------------------------------------------------------------ changes to the plan (with their own undo)

// fn changes the plan, which then is made one that can be built (editor/roomHeal.js). first: the rooms that keep their place when others are under
// them; heal false: only the settings change; strict: an opening that has no place is not put (instead of leaving). Gives false when it cannot be
function change(fn, { first = [], heal = true, strict = false, no = '' } = {}) {
  if (busy) return false;                    // (the model of the plan is being made)
  const before = JSON.stringify(plan), was = JSON.parse(before);
  fn();
  plan = RP.normalizePlan(plan) || JSON.parse(before);
  if (plan.mode === 'model') for (const s of plan.stories) for (const o of s.open) fitHeight(o);
  const lost = heal ? healPlan(was, first, heal === 'all') : 0;
  if (lost === null || (strict && lost)) {
    plan = JSON.parse(before);
    fixSelection(); refresh();
    toast(strict ? t('Não cabe nesta parede') : no || t('Assim um dos cômodos ficaria sem espaço: a planta ficou como estava'), 'warn');
    return false;
  }
  history.push({ s: before, n: nextStep(), f: frame });
  if (history.length > 80) history.shift();
  future = [];
  sayLost(lost);
  fixSelection();                            // (the story or the room chosen may be gone)
  refresh();
  return true;
}
// Every story that changed, with its walls in order and its openings where they fit: how many openings had no place (null: there is no way)
function healPlan(was, first, all = false) {
  let lost = 0;
  for (let k = 0; k < plan.stories.length; k++) {
    const st = plan.stories[k], old = was.stories.length === plan.stories.length ? was.stories[k] : st;
    if (!all && old !== st && JSON.stringify(old) === JSON.stringify(st)) continue;
    const r = healStory(plan, st, { was: old, first });
    if (!r || r.story.rooms.some(x => x.pts.length > RP.MAX_PTS)) return null;
    plan.stories[k] = r.story; lost += r.lost;
  }
  plan = RP.normalizePlan(plan) || plan;
  return lost;
}
// (an opening is never higher than the walls)
function fitHeight(o) {
  if (o.kind === 'window') o.sill = Math.min(o.sill, Math.max(0, plan.h - 0.3));
  o.h = Math.min(o.h, Math.round((plan.h - (o.kind === 'window' ? o.sill : 0)) * 1000) / 1000);
}
const sayLost = (n) => { if (n) toast(plural(n, 'porta ou janela saiu: não cabe mais na parede dela', 'portas ou janelas saíram: não cabem mais na parede delas'), 'warn'); };
// "Limpar": first the corners being marked, then the plan
function clearPlan() {
  if (draft.length || stairFoot) { dropDraft(); return; }
  if (plan.stories.length < 2 && !anyRooms()) return;
  change(() => { plan.stories = [{ rooms: [], open: [], stairs: [] }]; }, { heal: false });
  startDrawing(true);
  toast(t('Planta limpa: "Desfazer" traz tudo de volta'), 'ok');
}
function dropDraft() { draft = []; stairFoot = null; lastClick = null; drawOverlay(); info(); scopeChanged(); }
// (the furniture is already in the project and is not a change of the plan: the plan that comes back keeps the link to it)
function step(from, to) {
  if (!from.length || busy) return;
  to.push({ s: JSON.stringify(plan), n: nextStep(), f: frame });
  const e = from.pop();
  plan = { ...JSON.parse(e.s), furn: plan.furn };
  if (!editing) frame = e.f;                 // (a plan cleared can start again in another place)
  fixSelection(); refresh();
}
const undo = () => step(history, future), redo = () => step(future, history);
// (while a room is drawn, its last corner is the last step)
export const roomSteps = { undo: () => (tool === 'room' && draft.length ? DRAFT : history.at(-1)?.n || 0), redo: () => future.at(-1)?.n || 0, step: (again) => (again ? redo() : draft.length ? dropDraftCorner() : undo()) };
function dropDraftCorner() { draft.pop(); lastClick = null; drawOverlay(); info(); scopeChanged(); }
function fixSelection() {
  story = Math.max(0, Math.min(story, plan.stories.length - 1));
  if (!room(selRoom)) selRoom = plan.stories[story].rooms[0]?.id || null;      // (a room is always chosen: its finishes show in the panel)
  if (!plan.stories[story].open[selOpen]) selOpen = -1;
  if (!plan.stories[story].stairs[selStair]) selStair = -1;
}
// "Nova construção": the one being changed stays as it is in the project; what was drawn in it and not applied would be lost
const mayLeave = async () => !(JSON.stringify(plan) !== applied && history.length && anyRooms())
  || showConfirm(editing ? t('Começar outra construção? O que mudou nesta e ainda não foi refeito se perde.') : t('Começar outra construção? Esta ainda não foi criada e se perde.'), { confirmText: t('Começar outra') });
async function newOne() {
  if (!await mayLeave()) return;
  setTool(null); newPlan(); startDrawing(true);
}
const room = (id) => (id ? plan.stories[story]?.rooms.find(r => r.id === id) : null);

function addStory() {
  if (plan.stories.length >= RP.MAX_STORIES) { toast(t('A construção vai até {0} andares', RP.MAX_STORIES), 'warn'); return; }
  change(() => {
    const last = plan.stories[plan.stories.length - 1];
    const ids = new Set(plan.stories.flatMap(s => s.rooms.map(r => r.id)));
    const fresh = () => { let k = ids.size + 1; while (ids.has('r' + k)) k++; ids.add('r' + k); return 'r' + k; };
    plan.stories.push({ rooms: last.rooms.map(r => ({ ...JSON.parse(JSON.stringify(r)), id: fresh() })), open: [], stairs: [] });
    story = plan.stories.length - 1; selRoom = null; selOpen = -1; selStair = -1;
  });
}
function delStory() {
  if (plan.stories.length < 2) { toast('A construção precisa de pelo menos um andar', 'warn'); return; }
  change(() => { plan.stories.splice(story, 1); selRoom = null; selOpen = -1; selStair = -1; }, { heal: false });
}

// ------------------------------------------------------------------------------------------------ finishes

const kitFinish = (s) => ({ model: wallModel(s), txd: 'all_walls', texture: WALL_STYLES[s][0], color: '0' });
function setFinish(face, fin) {
  if (fin === undefined) return;            // (the texture of the library already chosen: nothing to do)
  const all = field('rbAllRooms').checked;
  const targets = all ? plan.stories.flatMap(s => s.rooms) : [room(selRoom)].filter(Boolean);
  if (!targets.length) { toast('Escolha um cômodo primeiro (clique nele no mapa)', 'warn'); return; }
  change(() => { for (const r of targets) { r.fin = r.fin || {}; if (fin) r.fin[face] = { ...fin }; else delete r.fin[face]; } }, { heal: false });
}

// "Textura": the next click on a texture of the Textures tab is the finish of that face (until the panel closes or shows another plan)
let picking = null;
function dropPick() { if (picking && app.texturePick === picking) app.texturePick = null; picking = null; }
function pickTexture(face) {
  if (!room(selRoom) && !field('rbAllRooms').checked) { toast('Escolha um cômodo primeiro (clique nele no mapa)', 'warn'); return; }
  picking = app.texturePick = (it) => { dropPick(); setFinish(face, { model: it.model || 0, txd: it.txd, texture: it.texture, color: '0' }); };
  $('button.tab[data-tab="textures"]')?.click();
  toast('Clique numa textura da aba Texturas', 'ok');
}

// ------------------------------------------------------------------------------------------------ the map: drawing, snaps and dragging

function planeZ() { return (frame?.z ?? 0) + RP.storyZ(plan, story); }

// The point of the plan under the pointer, on the floor of the story (null when the ray does not reach it)
function planPoint(e) {
  const ed = app.editor;
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ed.vp.ndc(e), ed.vp.camera);
  const pl = new THREE.Plane(new THREE.Vector3(0, 0, 1), -planeZ());
  const p = new THREE.Vector3();
  if (!rc.ray.intersectPlane(pl, p)) return null;
  return RP.toPlan(frame, [p.x, p.y]);
}

const gridStep = () => +field('rbGrid').value || 0;
const angStep = () => +field('rbAng').value || 0;
const snapGrid = (p) => { const g = gridStep(); return g ? [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g] : p; };

// Snaps: to a corner of the story, onto one of its walls, the angle from the last corner (with the length on the grid), else the grid
function snap(p, from, free) {
  if (free) return p;
  const st = plan.stories[story], near = 0.35;
  let best = null, bd = near;
  for (const r of st.rooms) for (const q of r.pts) { const d = RP.dist(p, q); if (d < bd) { bd = d; best = q; } }
  if (best) return [best[0], best[1]];
  let q = null;
  if (from && angStep()) {
    const d = RP.sub(p, from), a = Math.atan2(d[1], d[0]), st0 = angStep() * D2R;
    const sa = Math.round(a / st0) * st0;
    // (a diagonal goes from a point of the grid to another one: its length in steps of the grid would leave the next corners out of line)
    const g = gridStep() * (Math.abs(Math.abs(Math.cos(sa)) - Math.SQRT1_2) < 1e-6 ? Math.SQRT2 : 1);
    let l = RP.len(d); if (g) l = Math.max(g, Math.round(l / g) * g);
    q = [from[0] + Math.cos(sa) * l, from[1] + Math.sin(sa) * l];
  } else q = snapGrid(p);
  // onto a wall
  for (const r of st.rooms) for (let i = 0; i < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[(i + 1) % r.pts.length], d = RP.sub(b, a), l2 = RP.dot(d, d);
    if (!l2) continue;
    const tt = Math.max(0, Math.min(1, RP.dot(RP.sub(q, a), d) / l2)), c = RP.add(a, RP.mul(d, tt));
    if (RP.dist(c, q) < 0.2) return c;
  }
  return q;
}

// The first corner of the room being drawn under the pointer: there the click closes it, wherever the snaps would take the point (the angle and
// the length on the grid leave the last corners a little out of line with the first one)
function onFirstCorner(raw, e) {
  if (draft.length < 3 || !raw) return false;
  // (nearer to it than to any other point of the grid)
  if (RP.dist(raw, draft[0]) < Math.max(0.35, gridStep() * 0.48)) return true;
  const s = screenOf(draft[0]);
  return !!s && Math.hypot(s[0] - e.clientX, s[1] - e.clientY) < 16;
}
// Where a point of the plan is on the screen (null out of the view)
function screenOf(q) {
  const vp = app.editor.vp, rect = vp.renderer.domElement.getBoundingClientRect(), w = RP.planToWorld2(frame, q);
  const s = new THREE.Vector3(w[0], w[1], planeZ()).project(vp.camera);
  return s.z < -1 || s.z > 1 ? null : [rect.left + (s.x + 1) / 2 * rect.width, rect.top + (1 - s.y) / 2 * rect.height];
}
// The room the corners marked make when it is closed (a straight one gets the corner that is missing)
const closed = () => closeRoom(draft, { square: angStep() === 90 });
// The point of the room being drawn that a click here puts
const roomPoint = (raw, e) => (onFirstCorner(raw, e) ? draft[0] : snap(raw, draft[draft.length - 1], e?.ctrlKey));

// The wall of the story nearest to p: { room, edge, d (meters from the start of the edge), at }
function wallAt(p, maxD = 0.6) {
  let best = null, bd = maxD;
  for (const r of plan.stories[story].rooms) for (let i = 0; i < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[(i + 1) % r.pts.length], d = RP.sub(b, a), l = RP.len(d);
    if (l < 1e-6) continue;
    const tt = Math.max(0, Math.min(1, RP.dot(RP.sub(p, a), d) / (l * l))), c = RP.add(a, RP.mul(d, tt));
    const dd = RP.dist(c, p);
    if (dd < bd) { bd = dd; best = { room: r.id, edge: i, d: Math.round(tt * l * 20) / 20, at: c, len: l }; }
  }
  return best;
}

// The opening of the story near p (its index), or -1
function openingAt(p) {
  const st = plan.stories[story];
  let best = -1, bd = 0.8;
  st.open.forEach((o, i) => {
    const r = st.rooms.find(x => x.id === o.room); if (!r) return;
    const a = r.pts[o.edge % r.pts.length], b = r.pts[(o.edge + 1) % r.pts.length];
    const c = RP.add(a, RP.mul(RP.unit(RP.sub(b, a)), o.d));
    const d = RP.dist(c, p); if (d < bd) { bd = d; best = i; }
  });
  return best;
}
function stairAt(p) {
  return plan.stories[story].stairs.findIndex(q => RP.inPoly(p, RP.ccw(RP.stairRect(plan, q).pts)));
}
const roomAt = (p) => plan.stories[story].rooms.find(r => RP.inPoly(p, r.pts));

// Is there no place for one more? (text: how many there can be)
function full(n, max, text) {
  if (n >= max) toast(t(text, max), 'warn');
  return n >= max;
}

let lastClick = null;            // the last click of the room tool: { t, x, y }
function setTool(name) {
  tool = name;
  setupHooks(shown && !!tool);              // (the clicks on the map are for the plan only while a tool draws)
  draft = []; stairFoot = null; scopeChanged();
  $$('[data-tool]', body).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  refresh();
}

function onClick(pt, e) {
  if (!shown) return false;
  if (unplaced()) {
    if (tool !== 'room' || !pt) return false;
    ground = null;
    frame = { x: pt.x, y: pt.y, z: pt.z, yaw: 0 };
  }
  const raw = planPoint(e);
  if (!raw) return false;
  const free = e?.ctrlKey;
  if (tool === 'room') {
    // (the second click of a double click puts no corner: it closes the room, see the dblclick)
    const twice = lastClick && performance.now() - lastClick.t < 500 && Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 6;
    lastClick = { t: performance.now(), x: e.clientX, y: e.clientY };
    if (twice) return true;
    const p = roomPoint(raw, e);
    if (draft.length >= 3 && RP.dist(p, draft[0]) < 0.05) { closeDraft(); return true; }
    if (draft.length && RP.dist(p, draft[draft.length - 1]) < 0.05) return true;
    if (full(draft.length + 1, RP.MAX_PTS, 'Um cômodo vai até {0} cantos')) return true;        // (closing it may add one)
    draft.push(p); drawOverlay(); info(); scopeChanged(); return true;
  }
  if (tool === 'door' || tool === 'window' || tool === 'gap') {
    const w = wallAt(raw);
    if (!w) { toast('Clique numa parede do andar', 'warn'); return true; }
    if (full(plan.stories[story].open.length, RP.MAX_OPEN, 'Um andar vai até {0} portas e janelas')) return true;
    const kit = plan.mode === 'kit';
    const d = openDefaults[tool];
    const o = { room: w.room, edge: w.edge, d: w.d, kind: tool, w: kit && tool !== 'gap' ? 1 : d.w, h: d.h, sill: tool === 'window' ? d.sill : 0 };
    if (change(() => { plan.stories[story].open.push(o); }, { strict: true })) { selOpen = plan.stories[story].open.length - 1; refresh(); }
    return true;
  }
  if (tool === 'stair') {
    const p = snap(raw, null, free);
    if (full(plan.stories[story].stairs.length, RP.MAX_STAIRS, 'Um andar vai até {0} escadas')) return true;
    if (!stairFoot) { stairFoot = p; drawOverlay(); return true; }
    const d = RP.sub(p, stairFoot);
    if (RP.len(d) < 0.3) return true;
    let a = Math.atan2(d[1], d[0]) / D2R;
    if (angStep()) a = Math.round(a / angStep()) * angStep();
    const q0 = { x: stairFoot[0], y: stairFoot[1], a: ((a % 360) + 360) % 360, w: val('rbSW', 1.2), run: plan.mode === 'kit' ? RP.KIT.STAIR.run : Math.max(1, Math.min(30, RP.len(d))) };
    const q = free ? q0 : RP.snapStair(plan, story, q0);
    change(() => { plan.stories[story].stairs.push(q); });
    stairFoot = null; selStair = plan.stories[story].stairs.length - 1;
    return true;
  }
  if (tool === 'erase') {
    const oi = openingAt(raw);
    if (oi >= 0) { change(() => { plan.stories[story].open.splice(oi, 1); }); selOpen = -1; return true; }
    const si = stairAt(raw);
    if (si >= 0) { change(() => { plan.stories[story].stairs.splice(si, 1); }); selStair = -1; return true; }
    const r = roomAt(raw);
    if (r) { change(() => { const st = plan.stories[story]; st.rooms = st.rooms.filter(x => x !== r); st.open = st.open.filter(o => o.room !== r.id); }); selRoom = null; return true; }
    return true;
  }
  return false;
}

// Without a tool the click is the editor's: it takes the piece under the mouse, as with the panel closed. The panel only follows it, with the
// room, the opening or the stair at that place; where there is no piece (a plan not made yet) the click chooses it in the plan (true: taken)
function followClick(e, hit) {
  if (!shown || !frame || tool) return false;
  const uid = hit?.object?.userData?.uid, piece = uid ? editing?.project.find(uid) : null;
  if (uid && !(piece?.group && (piece.group.id === editing.groupId || piece.group.id === plan.furn))) return false;     // (another item of the project)
  if (!piece && editing && !hidden.length) return false;      // (its pieces show: a click out of them is on the game)
  const raw = piece ? RP.toPlan(frame, [hit.point.x, hit.point.y]) : planPoint(e);
  if (!raw) return false;
  if (piece) {
    const k = plan.stories.findIndex((_, i) => hit.point.z < frame.z + RP.storyZ(plan, i + 1) - 0.05);
    if (k >= 0 && k !== story) { story = k; selRoom = null; selOpen = -1; selStair = -1; }
  }
  const oi = piece && piece.group.id === plan.furn ? -1 : openingAt(raw), si = oi < 0 ? stairAt(raw) : -1;
  const r = roomAt(raw) || (piece ? nearRoom(raw) : null);
  if (oi < 0 && si < 0 && !r) { if (piece) refresh(); return false; }
  selOpen = oi; selStair = si;
  if (r) selRoom = r.id;
  refresh();
  return !piece;
}
// (the face of a wall looks out of the room: the room whose wall it is)
const nearRoom = (p) => { const w = wallAt(p, 0.5); return w ? plan.stories[story].rooms.find(r => r.id === w.room) : null; };

// Everything of the construction on the map, with its furniture; one: only the room chosen (its floor, ceiling, walls and furniture)
function selectPieces(one) {
  const p = editing?.project;
  if (!p) return;
  let list = p.objects.filter(o => o.group && (o.group.id === editing.groupId || (plan.furn && o.group.id === plan.furn)));
  const r = one && room(selRoom);
  if (r) {
    const z0 = frame.z + RP.storyZ(plan, story) - 0.3, z1 = frame.z + RP.storyZ(plan, story + 1) - 0.3, last = story === plan.stories.length - 1;
    const near = (q) => RP.inPoly(q, r.pts) || r.pts.some((a, i) => RP.distSeg(q, a, r.pts[(i + 1) % r.pts.length]) < 0.3);
    list = list.filter(o => (o.group.part ? o.group.part === r.id : o.z >= z0 && (last || o.z < z1) && near(RP.toPlan(frame, [o.x, o.y]))));
  }
  if (!list.length) { toast('Esta construção ainda não tem peças no mapa', 'warn'); return; }
  setTool(null);
  app.editor.select(list.map(o => o.uid));
}

// The corners marked become a room (false: they do not make one)
function closeDraft() {
  if (draft.length < 3) return false;
  if (full(plan.stories[story].rooms.length, RP.MAX_ROOMS, 'Um andar vai até {0} cômodos')) return false;
  const pts = healPoly(closed());
  if (!pts) { toast('O cômodo precisa de área (pelo menos 1 m²)', 'warn'); dropDraft(); return false; }
  // (a new id, also from the ones of the construction as it is: the furniture of a room that went out is not of this one)
  const ids = new Set([plan, applied ? JSON.parse(applied) : plan].flatMap(q => q.stories.flatMap(s => s.rooms.map(r => r.id))));
  let k = ids.size + 1; while (ids.has('r' + k)) k++;
  // the type: the first one the plan does not have yet
  const rooms = plan.stories[story].rooms, have = new Set(rooms.map(r => r.type));
  const type = ['sala', 'quarto', 'cozinha', 'banheiro', 'escritorio'].find(x => !have.has(x)) || 'quarto';
  draft = []; lastClick = null;
  // (over another room, the new one gives way)
  const ok = change(() => { plan.stories[story].rooms.push({ id: 'r' + k, type, pts, fin: {} }); }, { first: rooms.map(r => r.id), no: t('Este cômodo ficaria em cima de outro: desenhe encostado nele ou num lugar livre') });
  if (ok) { settle(); selRoom = 'r' + k; refresh(); }
  return ok;
}
// A construction not made yet stands on the highest ground under its rooms: the ground is seldom flat, and where it rises a few centimeters from the
// first corner it showed through the floor. Up to half a meter: more than that is a slope or a step, and its height stays the one of the first corner
const STEP_UP = 0.5;
function settle() {
  if (editing || !frame) return;
  const zs = [];
  for (const r of plan.stories[0].rooms) {
    const xs = r.pts.map(q => q[0]), ys = r.pts.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    const step = Math.max(0.4, Math.sqrt(w * h / 250));
    for (let x = x0 + step / 2; x < x0 + w; x += step) for (let y = y0 + step / 2; y < y0 + h; y += step) {
      if (!RP.inPoly([x, y], r.pts)) continue;
      const at = RP.planToWorld2(frame, [x, y]), g = groundUnder(app.editor, at[0], at[1], frame.z + STEP_UP, null, true);
      if (g && g.normal.z > 0.9) zs.push(g.z);
    }
  }
  // (the third highest one: a small thing on the ground does not count)
  const top = zs.sort((a, b) => b - a)[Math.min(2, zs.length - 1)];
  if (top > frame.z + 0.002) frame = { ...frame, z: top };
}

// The corner under the pointer (on the screen, within a few pixels): every room of the story with a corner there
function cornerAt(e) {
  let best = null, bd = 11;
  for (const r of plan.stories[story].rooms) r.pts.forEach((q, i) => {
    const s = screenOf(q); if (!s) return;
    const d = Math.hypot(s[0] - e.clientX, s[1] - e.clientY);
    if (d < bd) { bd = d; best = q; }
  });
  if (!best) return null;
  const pts = [];
  for (const r of plan.stories[story].rooms) r.pts.forEach((q, i) => { if (RP.dist(q, best) < 0.01) pts.push([r.id, i]); });
  return pts;
}

let hooksOn = false;
function setupHooks(on) {
  const ed = app.editor;
  if (on && hooksOn && ed.clickHook !== ownHook) hooksOn = false;      // (another tool took the clicks meanwhile)
  if (on && !hooksOn) {
    hooksOn = true;
    prevHook = ed.clickHook;
    ownHook = (pt, e) => (ed.clickHook === ownHook ? onClick(pt, e) : false);
    ed.clickHook = ownHook;
  } else if (!on && hooksOn) {
    hooksOn = false;
    if (ed.clickHook === ownHook) ed.clickHook = prevHook;
    ownHook = prevHook = null;
  }
}

let listening = false;
export function setupRoomInput() {
  if (listening) return;
  listening = true;
  const dom = app.editor.vp.renderer.domElement;
  // (on the window, before the editor: a corner is taken before the piece under it)
  window.addEventListener('pointerdown', (e) => {
    if (!shown || busy || e.button !== 0 || e.target !== dom || !frame || tool === 'room' || tool === 'stair') return;
    const pts = cornerAt(e);
    if (!pts) return;
    e.stopPropagation(); e.preventDefault();
    drag = { pts, from: room(pts[0][0]).pts[pts[0][1]].slice(), moved: false, before: JSON.stringify(plan), lost: 0 };
    dom.style.cursor = 'grabbing';
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!shown) return;
    if (unplaced()) { if (tool === 'room' && !e.buttons) aim(e.target === dom ? e : null); return; }
    if (drag) {
      e.stopPropagation();
      const raw = planPoint(e); if (!raw) return;
      const p = e.ctrlKey ? raw : snapGrid(raw);
      if (!drag.moved && RP.dist(p, drag.from) < 1e-3) return;
      drag.moved = true;
      // (always from the plan as it was: where the walls would cross or a room would go over another one, what shows is already put in order)
      const was = JSON.parse(drag.before).stories[story], next = JSON.parse(drag.before).stories[story], pins = {};
      for (const [id, i] of drag.pts) { next.rooms.find(r => r.id === id).pts[i] = [p[0], p[1]]; (pins[id] ||= []).push(i); }
      const h = healStory(plan, next, { was, first: Object.keys(pins), pins });
      if (h) { plan.stories[story] = h.story; drag.lost = h.lost; }      // (null: there is no room there; the last one that could be stays)
      drawOverlay(); scheduleGhosts();
      return;
    }
    if (e.target !== dom) return;
    const raw = planPoint(e);
    hover = raw && (tool === 'room' ? roomPoint(raw, e) : tool === 'stair' ? snap(raw, null, e.ctrlKey) : raw);
    hoverFree = !!e.ctrlKey;
    if (tool === 'room' || tool === 'stair' || tool === 'door' || tool === 'window' || tool === 'gap') drawOverlay();
    else dom.style.cursor = cornerAt(e) ? 'grab' : '';
  }, true);
  const end = (e) => {
    if (!drag) return;
    e.stopPropagation();
    const { moved, before, lost } = drag;
    drag = null; dom.style.cursor = '';
    // (only a click on the corner: it goes on to the tool, or to the piece there)
    if (!moved) { if (tool) onClick(null, e); else app.editor.pick(e); return; }
    plan = RP.normalizePlan(plan) || plan;
    if (JSON.stringify(plan) !== before) { history.push({ s: before, n: nextStep(), f: frame }); if (history.length > 80) history.shift(); future = []; sayLost(lost); settle(); }
    refresh();
  };
  dom.addEventListener('pointerleave', () => { if (!shown || drag) return; hover = null; aim(null); if (frame && tool) drawOverlay(); });
  app.editor.vp.onFrame(sizeDots);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  dom.addEventListener('dblclick', (e) => {
    if (!shown || !frame) return;
    const raw = planPoint(e); if (!raw) return;
    if (tool === 'room') { if (draft.length >= 3) closeDraft(); e.stopPropagation(); return; }
    if (tool) return;
    // a corner: out; a wall: a corner on it
    const c = cornerAt(e);
    if (c) {
      if (c.some(([id]) => room(id).pts.length <= 3)) { toast('Um cômodo precisa de pelo menos 3 cantos', 'warn'); return; }
      change(() => { for (const [id, i] of c) room(id).pts.splice(i, 1); }, { first: c.map(([id]) => id) });
      e.stopPropagation(); return;
    }
    // (only on the line of the wall as it is drawn: two clicks on a piece take the camera to it, as with the panel closed)
    const w = wallAt(raw, 0.3), s = w && screenOf(w.at);
    if (s && Math.hypot(s[0] - e.clientX, s[1] - e.clientY) < 9) { if (!full(room(w.room).pts.length, RP.MAX_PTS, 'Um cômodo vai até {0} cantos')) change(() => { addCorner(w); }); e.stopPropagation(); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!shown || e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'Escape' && (draft.length || stairFoot || tool)) { if (draft.length || stairFoot) dropDraft(); else setTool(null); e.stopPropagation(); }
    else if (e.key === 'Enter' && tool === 'room' && draft.length >= 3) { closeDraft(); e.stopPropagation(); }
    else if (e.key === 'Backspace' && tool === 'room' && draft.length) { dropDraftCorner(); e.stopPropagation(); e.preventDefault(); }
  }, true);
}

// The ball under the pointer while the plan has no place yet, on the ground, the object or the water there (e null: the pointer left the map)
let aiming = 0, aimAt = null;
function aim(e) {
  aimAt = e;
  if (!e) { if (ground) { ground = null; drawOverlay(); } return; }
  if (aiming) return;
  aiming = requestAnimationFrame(() => {
    aiming = 0;
    if (!aimAt || !shown || !unplaced() || tool !== 'room') return;
    ground = app.editor.surfacePoint(aimAt, null, true)?.point?.clone() || null;
    drawOverlay();
    app.vp.requestRender?.();
  });
}

// A corner more on a wall: in each room that has that wall. The openings still say the edges of the plan as it was: change() puts each one back at
// its place on the walls there are now (healStory)
function addCorner(w) {
  const st = plan.stories[story];
  const p = w.at;
  for (const r of st.rooms) for (let i = 0; i < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[(i + 1) % r.pts.length], d = RP.sub(b, a), l = RP.len(d);
    if (l < 1e-6) continue;
    const tt = RP.dot(RP.sub(p, a), d) / (l * l);
    if (tt <= 0.001 || tt >= 0.999 || RP.dist(RP.add(a, RP.mul(d, tt)), p) > 0.01) continue;
    r.pts.splice(i + 1, 0, [p[0], p[1]]);
    break;
  }
}

// ------------------------------------------------------------------------------------------------ what is shown: the plan and the ghosts

function scene() { return app.editor.vp.scene; }
function clearOverlay() { if (overlay) { scene().remove(overlay); overlay.traverse(o => o.geometry?.dispose?.()); overlay = null; } }
function clearGhosts() { if (ghosts) { scene().remove(ghosts); ghosts.traverse(o => { if (o.userData.own) o.geometry?.dispose?.(); }); ghosts = null; } }

function drawOverlay() {
  clearOverlay();
  if (!shown) return;
  const g = new THREE.Group(); g.userData.noPick = true; g.renderOrder = 999;
  const show = (places) => {
    const geo = new THREE.SphereGeometry(0.12, 8, 6), mat = new THREE.MeshBasicMaterial({ color: 0xf0a630, depthTest: false, transparent: true });
    for (const q of places) { const m = new THREE.Mesh(geo, mat); m.position.copy(q); m.renderOrder = 999; m.userData.dot = true; g.add(m); }
    overlay = g; sizeDots();
    scene().add(g);
  };
  if (unplaced() && tool === 'room') { if (ground) show([ground]); return; }
  if (!frame) return;
  const W = (q, k = story, up = 0.06) => { const w = RP.planToWorld2(frame, q); return new THREE.Vector3(w[0], w[1], frame.z + RP.storyZ(plan, k) + up); };
  const lineMat = (c, o = 1) => new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: o });
  const loop = (pts, mat, k, closed = true) => { const v = pts.map(q => W(q, k)); if (closed) v.push(v[0]); const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), mat); l.renderOrder = 999; g.add(l); };
  plan.stories.forEach((st, k) => {
    if (k !== story && k !== story - 1) return;
    for (const r of st.rooms) loop(r.pts, lineMat(k === story ? (r.id === selRoom ? 0xffd166 : 0xf0a630) : 0x8899aa, k === story ? 1 : 0.4), k);
    if (k !== story) return;
    st.open.forEach((o, i) => {
      const r = st.rooms.find(x => x.id === o.room); if (!r) return;
      const a = r.pts[o.edge % r.pts.length], b = r.pts[(o.edge + 1) % r.pts.length], u = RP.unit(RP.sub(b, a));
      const span = RP.openingSpan(plan, o), c = RP.add(a, RP.mul(u, o.d));
      loop([RP.add(c, RP.mul(u, -span / 2)), RP.add(c, RP.mul(u, span / 2))], lineMat(i === selOpen ? 0xffffff : o.kind === 'door' ? 0x52d273 : o.kind === 'window' ? 0x5fb3ff : 0xd36cff), k, false);
    });
    st.stairs.forEach((q, i) => {
      const sr = RP.stairRect(plan, q);
      loop(sr.pts, lineMat(i === selStair ? 0xffffff : 0x52d273), k);
      loop([sr.foot, RP.add(sr.foot, RP.mul(sr.up, sr.run))], lineMat(0x52d273), k, false);
    });
  });
  // the room being drawn and the corner under the pointer
  const dots = [...plan.stories[story].rooms.flatMap(r => r.pts)];
  if (tool === 'room' && (draft.length || hover)) {
    // (on the first corner: the room as the click will close it)
    const end = hover && draft.length >= 3 && RP.dist(hover, draft[0]) < 0.05, pts = end ? closed() : hover ? [...draft, hover] : draft;
    if (pts.length > 1) loop(pts, lineMat(end ? 0x52d273 : 0xffffff), story, !!end);
    dots.push(...(end ? pts : draft)); if (hover && !end) dots.push(hover);
  }
  if (tool === 'stair' && stairFoot && hover) {
    const d = RP.sub(hover, stairFoot);
    if (RP.len(d) > 0.3) {
      let a = Math.atan2(d[1], d[0]) / D2R; if (angStep()) a = Math.round(a / angStep()) * angStep();
      const q = { x: stairFoot[0], y: stairFoot[1], a, w: val('rbSW', 1.2), run: plan.mode === 'kit' ? RP.KIT.STAIR.run : RP.len(d) };
      const sr = RP.stairRect(plan, hoverFree ? q : RP.snapStair(plan, story, q));
      loop(sr.pts, lineMat(0xffffff), story);
    }
  }
  if ((tool === 'door' || tool === 'window' || tool === 'gap') && hover) {
    const w = wallAt(hover);
    if (w) dots.push(w.at);
  }
  show(dots.map(q => W(q)));
}
// (the balls of the corners never get too small to see from far away)
function sizeDots() {
  if (!overlay) return;
  const cam = app.editor.vp.camera.position;
  for (const m of overlay.children) if (m.userData.dot) m.scale.setScalar(Math.max(1, m.position.distanceTo(cam) / 16));
}

const haveModel = (id) => app.gd.models.has(id);
const piecesOf = (p, id) => p.objects.filter(o => o.group?.id === id);
// What applying the plan does to the pieces the construction has. fresh: back to the plan, without what was changed by hand
function mergeNow(an, fresh = false) {
  const p = editing.project, objs = piecesOf(p, editing.groupId), from = RP.normalizePlan(an.group.gen.params.plan);
  if (!fresh) return mergePieces(from, plan, objs, frame, an.group.gen.params.gone, haveModel);
  return { keep: [], relook: [], drop: objs.map(o => o.uid), add: RP.kitPieces(plan, haveModel).items.map(it => ({ ...it, k: pieceKey(it) })), gone: [], lost: 0 };
}

let ghostTimer = 0;
function scheduleGhosts() { clearTimeout(ghostTimer); ghostTimer = setTimeout(updateGhosts, 160); }

// Where the furniture of the construction goes with the plan as it is drawn (null: it has none, or nothing changed)
async function fitFurniture() {
  const list = editing && plan.furn && pending() ? piecesOf(editing.project, plan.furn) : [];
  if (!list.length) return null;
  const items = list.map(o => ({ uid: o.uid, model: o.model, ...placeIn(o), rx: o.rx || 0, ry: o.ry || 0, part: o.group.part }));
  return refit(RP.normalizePlan(JSON.parse(applied)), plan, items, { models: app.models, gd: app.gd });
}
const poseOf = (o, fit) => { const q = fit.move.get(o.uid); return q ? RP.toWorld(frame, { ...q }) : o; };
// The furniture at its places while the plan is drawn, as it looks on the map (its own nodes are hidden)
function showFurniture(g, fit) {
  const out = new Set(fit.drop);
  for (const o of piecesOf(editing.project, plan.furn)) {
    const n = !out.has(o.uid) && app.editor.nodes.get(o.uid);
    if (!n) continue;
    n.updateMatrixWorld(true);
    const inv = n.matrixWorld.clone().invert(), c = new THREE.Group(), w = poseOf(o, fit);
    n.traverse(m => { if (!m.isMesh || m.userData.noPick) return; const x = new THREE.Mesh(m.geometry, m.material); x.matrixAutoUpdate = false; x.matrix.multiplyMatrices(inv, m.matrixWorld); x.raycast = () => {}; c.add(x); });
    c.position.set(w.x, w.y, w.z);
    c.rotation.set((o.rx || 0) * D2R, (o.ry || 0) * D2R, (w.rz || 0) * D2R, 'ZXY');
    g.add(c);
  }
}

let ghostRun = 0;
async function updateGhosts() {
  if (!shown) return;
  const run = ++ghostRun;
  fitted = null;
  if (!frame || !anyRooms()) { if (editing) syncShown(); clearGhosts(); lastPieces = null; info(); return; }
  const t0 = performance.now();
  lastPieces = plan.mode === 'kit' ? RP.kitPieces(plan, haveModel) : { items: [], issues: [] };
  const an = editing && anchorOf(editing.project, editing.groupId);
  if (an) lastPieces.changed = changedPieces(RP.normalizePlan(an.group.gen.params.plan), piecesOf(editing.project, editing.groupId), frame, an.group.gen.params.gone, haveModel);
  if (syncShown()) { clearGhosts(); info(); return; }
  const g = new THREE.Group(); g.userData.noPick = true;
  if (!ghostMat) ghostMat = new THREE.MeshBasicMaterial({ color: 0x5fb3ff, transparent: true, opacity: 0.35, depthWrite: false });
  if (plan.mode === 'kit') {
    // (a construction being changed: what was changed by hand in its pieces shows as it is on the map)
    const m = an && mergeNow(an), items = m ? [...m.keep, ...m.relook.map(([u]) => u)].map(u => editing.project.find(u)).concat(m.add.map(it => RP.toWorld(frame, it))) : lastPieces.items.map(it => RP.toWorld(frame, it));
    await Promise.all([...new Set(items.map(i => i.model))].map(id => app.models.getModel(id)));
    if (run !== ghostRun || !shown) return;
    for (const it of items.slice(0, 2500)) {
      const o = app.models.instantiate(it.model); if (!o) continue;
      o.traverse(m => { if (m.isMesh) { m.material = ghostMat; m.renderOrder = 3; m.raycast = () => {}; } if (m.isPoints || m.isSprite) m.visible = false; });
      o.position.set(it.x, it.y, it.z);
      o.rotation.set((it.rx || 0) * D2R, (it.ry || 0) * D2R, (it.rz || 0) * D2R, 'ZXY');
      o.userData.noPick = true;
      g.add(o);
    }
  } else {
    const m = RP.roomMesh(plan);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.positions.flat(), 3));
    geo.setIndex(m.tris.flatMap(tr => [tr[0], tr[1], tr[2]]));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x5fb3ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    mesh.userData.own = true; mesh.raycast = () => {};
    mesh.position.set(frame.x, frame.y, frame.z); mesh.rotation.z = frame.yaw * D2R;
    g.add(mesh);
  }
  const fit = await fitFurniture();
  if (run !== ghostRun || !shown) return;
  if (fit) { fitted = fit; showFurniture(g, fit); }
  clearGhosts();
  ghosts = g; scene().add(g);
  lastPieces.ms = performance.now() - t0;
  info();
}

// ------------------------------------------------------------------------------------------------ the panel follows the plan


function refresh() {
  if (!body) return;
  fixSelection();
  const kit = plan.mode === 'kit', nameBox = field('rbName');
  drawList($('[data-built]', body), editing?.groupId);
  if (document.activeElement !== nameBox) nameBox.value = editing ? anchorOf(editing.project, editing.groupId)?.group.name || '' : newName || nextName(app.project);
  field('rbMode').value = plan.mode;
  field('rbH').value = plan.h; field('rbT').value = plan.t;
  field('rbMeasures').hidden = kit;
  field('rbKitNote').hidden = !kit;
  field('rbCeil').checked = plan.ceil; field('rbBase').checked = plan.base; field('rbGlass').checked = plan.glass;
  field('rbBaseRow').hidden = kit; field('rbGlassRow').hidden = kit;
  const sh = plan.shade;
  field('rbShadeRow').hidden = kit; field('rbShadeBox').hidden = kit || !sh; field('rbShade').checked = !!sh;
  if (sh) {
    field('rbShadeK').value = sh.strength; field('rbShadeSun').value = sh.sun ? '1' : '0'; field('rbShadeAz').value = sh.az; field('rbShadeEl').value = sh.el;
    field('rbShadeSplit').checked = sh.split; field('rbShadeSunBox').hidden = !sh.sun;
  }
  const names = plan.stories.map((s, k) => `<option value="${k}"${k === story ? ' selected' : ''}>${esc(k === 0 ? t('Térreo') : t('{0}º andar', k))}</option>`);
  field('rbStory').innerHTML = names.join('');
  // the size of the opening or the stair chosen (the kit has its own)
  const o = plan.stories[story].open[selOpen];
  const st = plan.stories[story].stairs[selStair];
  const showOpen = !kit && (tool === 'door' || tool === 'window' || tool === 'gap' || !!o), showStair = !kit && (tool === 'stair' || !!st);
  field('rbOpenSize').hidden = !showOpen && !showStair;
  for (const id of ['rbOW', 'rbOH']) field(id).closest('.field').hidden = !showOpen;
  field('rbSillRow').hidden = !showOpen || !((o?.kind || tool) === 'window');
  field('rbSWRow').hidden = !showStair;
  const od = o || openDefaults[tool];
  if (od) { field('rbOW').value = od.w; field('rbOH').value = od.h; field('rbOS').value = od.sill; }
  if (st) field('rbSW').value = st.w;
  // the room chosen
  const r = room(selRoom);
  $$('select,button,input', field('rbRoom')).forEach(x => { x.disabled = !r; });
  field('rbRoomInfo').textContent = r ? `${t('Cômodo {0}', plan.stories[story].rooms.indexOf(r) + 1)} · ${t('Área: {0} m²', num(Math.abs(RP.area(r.pts)), 1))}` : t('Os acabamentos são do cômodo escolhido: desenhe um primeiro.');
  field('rbPick').hidden = !editing; field('rbPickOne').disabled = !r;
  renderFurniture();
  if (r) {
    for (const f of RP.FACES) {
      const sel = $(`[data-fin="${f}"]`, body), fin = r.fin?.[f];
      const s = fin && fin.txd.toLowerCase() === 'all_walls' && (fin.color === '0' || !fin.color) ? RP.STYLE_OF.get(fin.texture.toLowerCase()) : undefined;
      const lib = $('option[value="lib"]', sel);
      lib.hidden = !(fin && s === undefined);
      if (fin && s === undefined) { lib.textContent = `${fin.texture} (${fin.txd})`; sel.value = 'lib'; } else sel.value = s === undefined ? '' : String(s);
      $(`[data-face="${f}"]`, body).hidden = f === 'base' && kit;
    }
  }
  $('#rbApply', body).textContent = editing ? t('Aplicar') : t('Criar');
  $('#rbNew', body).hidden = !editing;
  scopeChanged();
  drawOverlay();
  scheduleGhosts();
  info();
}

// The rooms of the story, each one with the furniture it gets (its type) and its own button
function renderFurniture() {
  const rooms = plan.stories[story].rooms;
  field('rbFurnLevel').value = String(furnLevel);
  $('[data-r="furnish"]:not([data-room])', body).disabled = !anyRooms();
  if (!rooms.length) { field('rbFurnList').innerHTML = `<div class="bp-note">${esc(t('Cada cômodo desenhado aparece aqui, com o tipo dele e o botão de pôr os móveis.'))}</div>`; return; }
  const types = (v) => Object.entries(RP.TYPES).map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t(n))}</option>`).join('');
  field('rbFurnList').innerHTML = rooms.map((r, i) => `
    <div class="rb-furn-row${r.id === selRoom ? ' on' : ''}">
      <button type="button" class="rb-furn-name" data-r="pickRoom" data-room="${r.id}" title="${esc(t('Mostra este cômodo no mapa'))}">${esc(t('Cômodo {0}', i + 1))} <span>${esc(t('{0} m²', num(Math.abs(RP.area(r.pts)), 1)))}</span></button>
      <select data-room-type="${r.id}" aria-label="${esc(t('Móveis do cômodo {0}', i + 1))}">${types(r.type)}</select>
      <button type="button" class="btn small" data-r="furnish" data-room="${r.id}" title="${esc(t('Põe ou troca os móveis só deste cômodo'))}">${esc(t('Mobiliar'))}</button>
    </div>`).join('');
}

function info() {
  if (!body || working) return;             // (the line shows how far the model being made is)
  const el = field('rbInfo'), list = field('rbIssues');
  // (the Singleplayer takes the pieces and their textures from the SA-MP installed in the GTA folder, as Auto Create does)
  const noKit = !isMp() && app.gd?.models && !app.gd.models.has(wallModel(0))
    ? `<li class="warn">${esc(t('Faltam as peças do SA-MP (SAMP.img e SAMP.ide na pasta do GTA): sem elas, as peças e as texturas dos cômodos não aparecem.'))}</li>` : '';
  // (while a room is drawn, what the next click does)
  const say = draft.length >= 3 ? t('Clique no primeiro canto (ou dê dois cliques) para fechar o cômodo.') : draft.length ? t('Clique no próximo canto do cômodo.') : '';
  if (!frame || !anyRooms()) {
    field('rbBack').hidden = true;
    el.textContent = say ? say : editing ? t('A planta está vazia: desenhe um cômodo, ou clique em "Aplicar" para apagar a construção.') : tool === 'room' ? t('Clique no mapa para marcar o primeiro canto.') : t('Escolha "Cômodo" e clique no mapa para desenhar a planta.');
    list.innerHTML = noKit;
    return;
  }
  const rooms = plan.stories.reduce((n, s) => n + s.rooms.length, 0);
  const parts = [plural(rooms, 'cômodo', 'cômodos'), plural(plan.stories.length, 'andar', 'andares')];
  const warn = [];
  if (plan.mode === 'kit' && lastPieces) {
    const n = lastPieces.items.length;
    parts.push(plural(n, 'objeto', 'objetos'));
    if (isMp()) {
      const p = app.project, mine = editing ? p.objects.filter(o => o.group?.id === editing.groupId).length : 0;
      const total = p.objects.length - mine + n, max = mpLimits('omp').objects;     // (while editing: the open.mp limits)
      if (n > STREAMER.objectsVisible) warn.push(t('Passa de {0} objetos: com o Streamer, o jogador não vê todos de uma vez', STREAMER.objectsVisible));
      if (total > max) warn.push(t('O projeto passaria de {0} objetos (limite do servidor sem o Streamer)', num(max)));
    } else {
      const looks = new Set(lastPieces.items.map(i => i.model + (i.materials?.length ? '/' + i.materials[0].txd + '/' + i.materials[0].texture : '')));
      parts.push(plural(looks.size, 'modelo novo no mod', 'modelos novos no mod'));
      if (looks.size > 16) warn.push(t('Passa de 16 modelos novos: o jogo original precisa de um ampliador de limites (o modelo próprio usa um só)'));
    }
  } else if (plan.mode === 'model') parts.push(t('1 modelo próprio'));
  if (lastPieces?.changed && !say) parts.push(plural(lastPieces.changed, 'peça mudada à mão', 'peças mudadas à mão'));
  if (fitted?.drop.length) parts.push(plural(fitted.drop.length, 'móvel sai, sem lugar', 'móveis saem, sem lugar'));
  el.textContent = say || parts.join(' · ');
  field('rbBack').hidden = !lastPieces?.changed || plan.mode !== 'kit';
  const issues = [...RP.planIssues(plan), ...(lastPieces?.issues || [])];
  const seen = new Set();
  const rows = [];
  for (const w of warn) rows.push(`<li class="warn">${esc(w)}</li>`);
  for (const is of issues) {
    const key = is.kind + (is.story ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    const n = issues.filter(x => x.kind === is.kind && (x.story ?? '') === (is.story ?? '')).length;
    rows.push(`<li>${esc(issueText(is.kind))}${n > 1 ? ` (${n})` : ''}${plan.stories.length > 1 ? ` · ${esc(is.story ? t('{0}º andar', is.story) : t('Térreo'))}` : ''}</li>`);
  }
  list.innerHTML = noKit + rows.join('');
}

// ------------------------------------------------------------------------------------------------ making it

// true: the construction is as the plan
async function apply() {
  // (the corners already marked are a room too)
  if (draft.length >= 3) { if (!closeDraft()) return false; } else if (draft.length) dropDraft();
  if (!frame || !anyRooms()) {
    if (editing) return removeIt();
    setTool('room');
    toast(t('Desenhe o cômodo no mapa: cada clique marca um canto'), 'warn');
    return false;
  }
  const wrong = () => RP.planIssues(plan).filter(i => ['no-area', 'self-cross', 'overlap', 'cross'].includes(i.kind));
  let bad = wrong();
  // (a plan of an older version with walls that cross: put in order here)
  if (bad.length) { const keep = JSON.stringify(plan); if (healPlan({ stories: plan.stories.map(() => ({ rooms: [], open: [], stairs: [] })) }, []) === null) plan = JSON.parse(keep); bad = wrong(); }
  if (bad.length) { toast(t('Corrija a planta antes: {0}', issueText(bad[0].kind)), 'warn'); return false; }
  settle();
  const p = editing?.project || app.project;
  const id = editing?.groupId || newGroupId();
  const an = editing && anchorOf(p, id);
  const name = editing ? (an?.group.name || t('Construção')) : freeName(p, newName || nextName(p));
  let items, made = null;
  if (plan.mode === 'kit') {
    if (an) {
      const m = mergeNow(an);
      if (m.lost && !await showConfirm(plural(m.lost, 'mudança feita à mão nas peças sai, porque a planta mudou ali.', 'mudanças feitas à mão nas peças saem, porque a planta mudou ali.') + ' ' + t('Aplicar a planta?'), { confirmText: t('Aplicar') })) return false;
      remake(p, an, m, undefined, await fitFurniture());
      return true;
    }
    items = RP.kitPieces(plan, haveModel).items.map(it => RP.toWorld(frame, { ...it, k: pieceKey(it) }));
  } else {
    if (busy) return false;
    // (one model has no pieces: what was changed in them does not go into it)
    if (lastPieces?.changed && !await showConfirm(t('As peças mudadas à mão ({0}) voltam a ser como na planta, porque a construção vira um modelo só. Continuar?', lastPieces.changed), { confirmText: t('Continuar') })) return false;
    // (the shading of a big construction takes a while: its progress is in the info line, with a way to stop it. The plan stays as it is until the end)
    setTool(null);
    busy = working = true;
    const info = field('rbInfo'), was = info.innerHTML, free = freezePanel(body, info);
    let run = null;
    const shownIn = app.project;
    const job = (j) => {
      run = j;
      if (!j) { info.innerHTML = was; return; }
      info.innerHTML = `<span data-rb-pct>${esc(t('Calculando a luz: {0}%', 0))}</span> <button type="button" class="btn small" data-rb-stop>${esc(t('Cancelar'))}</button>`;
      info.querySelector('[data-rb-stop]').onclick = () => run?.cancel();
    };
    const onProgress = (p) => { const s = info.querySelector('[data-rb-pct]'); if (s) s.textContent = t('Calculando a luz: {0}%', Math.round(p * 100)); };
    made = await modelForPlan(plan, name, { yaw: frame.yaw, job, onProgress })
      .catch(e => { if (e?.message !== 'cancel') toast(e.message || String(e), 'error'); else toast(t('O cálculo da luz foi cancelado'), 'warn'); return null; })
      .finally(() => { busy = working = false; free(); });
    // (another project, or the construction went out of it meanwhile)
    if (!made || app.project !== shownIn || (an && !anchorOf(p, id))) { refresh(); return false; }
    items = [{ ...RP.toWorld(frame, { model: made.id, x: made.center[0], y: made.center[1], z: 0, rx: 0, ry: 0, rz: 0 }), shaded: made.shaded }];
  }
  if (!items.length) { toast('A planta não fez nenhuma peça', 'warn'); return false; }
  const fit = await fitFurniture();
  // the first piece keeps the plan, with its own place in the plan (so the plan is found again wherever the construction goes)
  const a = items[0];
  const local = RP.toPlan(frame, [a.x, a.y]);
  plan.at = [Math.round(local[0] * 1e4) / 1e4, Math.round(local[1] * 1e4) / 1e4, Math.round((a.z - frame.z) * 1e4) / 1e4, Math.round((((a.rz - frame.yaw) % 360 + 360) % 360) * 1e4) / 1e4];
  const kept = RP.clonePlan(plan);
  // (what was set by hand in the construction stays: world, interior, distances, comment; a model stays the same item)
  const own = an && !made ? sameOf(an) : an ? { ...sameOf(an), uid: an.uid } : {};
  const data = items.map((it, i) => ({
    ...own, kind: 'objects', model: it.model, x: it.x, y: it.y, z: it.z, rx: it.rx || 0, ry: it.ry || 0, rz: it.rz || 0,
    materials: it.materials || [],
    // (an own model: the turn it was made with and its code, to make it again when a restore point is opened, see ui/versionModels.js)
    group: { id, name, gen: { type: 'rooms', params: i ? {} : { plan: kept, ...(made ? { build: { yaw: frame.yaw, codes: [[made.key]] } } : {}) } }, src: 0, n: i, ...(it.k ? { k: it.k } : {}) },
  }));
  const old = editing ? p.objects.filter(o => o.group?.id === id).map(o => o.uid) : [];
  showHidden();
  const made1 = !editing;
  if (made1) makePieces(() => p.importItems(t('Criar construção'), old, data));
  else makePieces(() => p.transact(t('Mudar a construção'), [...old, ...fitUids(fit)], () => {
    const out = new Set(old), fresh = data.map(makeObject);
    p.objects = p.objects.filter(o => !out.has(o.uid)).concat(fresh);
    putFurniture(p, fit);
    return fresh.map(o => o.uid);
  }));
  app.editor.syncAll();
  editing = { groupId: id, project: p };
  applied = JSON.stringify(plan); newName = ''; gone = null;
  sayMade(data.length, fit);
  // (what the shading made of the model: dividing the faces makes the file bigger)
  const sh = plan.mode === 'model' ? items[0]?.shaded : null;
  if (sh) toast(t('Modelo "{0}" sombreado em {1} s: {2} vértices, {3}.', name, one(sh.ms / 1000), sh.verts, kb(sh.size)), 'success', 6000);
  if (!made1) history = [];                  // (undoing the making of it goes on to the steps of its drawing)
  future = [];
  setTool(null);
  return true;
}
const sayMade = (n, fit) => toast(plural(n, 'peça na construção', 'peças na construção') + (fit?.drop.length ? ' · ' + plural(fit.drop.length, 'móvel saiu, sem lugar', 'móveis saíram, sem lugar') : ''));
// The furniture at its new places, inside a step of the project
const fitUids = (fit) => (fit ? [...fit.move.keys(), ...fit.drop] : []);
function putFurniture(p, fit) {
  if (!fit) return;
  const out = new Set(fit.drop);
  p.objects = p.objects.filter(o => !out.has(o.uid));
  for (const o of p.objects) if (fit.move.has(o.uid)) { const w = poseOf(o, fit); o.x = w.x; o.y = w.y; o.z = w.z; o.rz = w.rz; }
}
// "Aplicar" with the plan cleared: the construction goes out of the project, with its furniture
function removeIt() {
  const { project: p, groupId: id } = editing, name = anchorOf(p, id)?.group.name || '';
  gone = editing;
  setTool(null); newPlan();
  p.removeItems(t('Apagar "{0}"', name), builtItems(p, id));
  app.editor.syncAll();
  toast(t('Construção apagada: "Desfazer" traz de volta'), 'ok');
  startDrawing(true);
  return true;
}

const sameOf = (o) => Object.fromEntries(['world', 'interior', 'streamDist', 'drawDist', 'areas', 'comment'].map(k => [k, o[k]]));
// The construction made again from its plan, in one step: the pieces that stay are the same items (with what was changed in them, and what is
// attached to them), and only the others go out or come in (m: see mergePieces)
function remake(p, an, m, label = t('Mudar a construção'), fit = null) {
  const { id, name } = an.group, out = new Set(m.drop), look = new Map(m.relook);
  const all = piecesOf(p, id).map(o => o.uid);
  showHidden();
  makePieces(() => p.transact(label, [...all, ...fitUids(fit)], () => {
    putFurniture(p, fit);
    p.objects = p.objects.filter(o => !out.has(o.uid)).map(o => (look.has(o.uid) ? makeObject({ ...o, model: look.get(o.uid).model, materials: look.get(o.uid).materials || [] }) : o));
    const fresh = m.add.map(it => makeObject({ ...sameOf(an), comment: '', ...RP.toWorld(frame, it), materials: it.materials || [], group: { id, name, k: it.k } }));
    p.objects.push(...fresh);
    const mine = piecesOf(p, id);
    // (the piece that keeps the plan is one the plan made, when there is one)
    const keeper = mine.find(o => !o.group.own) || mine[0];
    if (!keeper) return [];
    const at = placeIn(keeper);
    plan.at = [at.x, at.y, at.z, at.rz];
    const params = { plan: RP.clonePlan(plan), ...(m.gone.length ? { gone: m.gone } : {}) };
    let n = 1;
    for (const o of mine) {
      const g = o.group;
      o.group = { id, name, gen: { type: 'rooms', params: o === keeper ? params : {} }, src: 0, n: o === keeper ? 0 : g.own ? 1e6 : n++, ...(g.own ? { own: true } : { k: g.k || pieceKey({ ...o, ...placeIn(o) }) }) };
    }
    return fresh.map(o => o.uid);
  }));
  app.editor.syncAll();
  applied = JSON.stringify(plan);
  sayMade(piecesOf(p, id).length, fit);
  history = []; future = [];
  setTool(null);
}
// Where a piece on the map is in the plan
function placeIn(o) {
  const [x, y] = RP.toPlan(frame, [o.x, o.y]), r4 = (v) => Math.round(v * 1e4) / 1e4;
  return { x: r4(x), y: r4(y), z: r4(o.z - frame.z), rz: r4((((o.rz || 0) - frame.yaw) % 360 + 360) % 360) };
}
// "Voltar à planta": the pieces as the plan makes them
async function backToPlan() {
  const an = editing && anchorOf(editing.project, editing.groupId);
  if (!an || plan.mode !== 'kit') return;
  if (!await showConfirm(t('Refazer todas as peças como na planta? O que foi movido, pintado, trocado, copiado ou apagado à mão nelas se perde (dá para desfazer).'), { confirmText: t('Voltar à planta') })) return;
  remake(editing.project, an, mergeNow(an, true), t('Voltar à planta'), await fitFurniture());
}

function nextName(p) {
  const [pre, post = ''] = t('Construção {0}', '\u0001').split('\u0001');
  let n = 0;
  for (const o of p.objects) {
    const nm = o.group?.name || '';
    if (nm.startsWith(pre) && nm.endsWith(post)) { const k = parseInt(nm.slice(pre.length, nm.length - post.length), 10); if (k > n) n = k; }
  }
  return t('Construção {0}', n + 1);
}

// Furniture in each room, by its type: a group of its own (made again each time); the plan keeps which group it is
// only: the id of a room of the story shown (its furniture is put or changed, the one of the other rooms stays); without it, every room
async function furnish(only = null) {
  if (!frame || !anyRooms()) { toast('Desenhe pelo menos um cômodo primeiro', 'warn'); return; }
  if (busy) return;
  // (the furniture belongs to a construction of the project: what is only drawn is made first)
  if (pending() && !await apply()) return;
  busy = true;
  try {
    const p = editing?.project || app.project, at = story;
    const pieces = await furnishPlan(plan, { models: app.models, gd: app.gd }, (Date.now() & 0xffff) || 1, { level: furnLevel, only });
    const id = plan.furn && p.objects.some(o => o.group?.id === plan.furn) ? plan.furn : newGroupId();
    let old = p.objects.filter(o => o.group?.id === id);
    if (only) {
      // (the pieces of this room; the ones of an older version do not say it: the ones inside its walls, between its floor and the next one)
      const r = room(only), z0 = frame.z + RP.storyZ(plan, at) - 0.2, z1 = frame.z + RP.storyZ(plan, at + 1) - 0.2;
      old = old.filter(o => (o.group.part ? o.group.part === only : o.z >= z0 && o.z < z1 && r && RP.inPoly(RP.toPlan(frame, [o.x, o.y]), r.pts)));
    }
    old = old.map(o => o.uid);
    if (!pieces.length && !old.length) { toast(only ? t('Este cômodo não tem lugar para móveis, ou o tipo dele é "Sem móveis"') : t('Nenhum cômodo com lugar para móveis'), 'warn'); return; }
    const an = editing && anchorOf(p, editing.groupId);
    const name = an ? t('Móveis de {0}', an.group.name) : t('Móveis');
    const data = pieces.map(({ room: part, ...it }) => ({ kind: 'objects', ...RP.toWorld(frame, it), materials: it.materials || [], group: { id, name, part } }));
    plan.furn = id;
    // the construction already made keeps the link to its furniture and the types of its rooms, in the same step. What is drawn and was not
    // applied yet stays only in the panel
    let kept0 = null;
    if (an) {
      const kept = RP.normalizePlan(an.group.gen.params.plan), types = new Map(plan.stories.flatMap(s => s.rooms.map(r => [r.id, r.type])));
      const was = JSON.stringify(kept);
      kept.furn = id;
      for (const s of kept.stories) for (const r of s.rooms) r.type = types.get(r.id) || r.type;
      const now = JSON.stringify(kept);
      if (now !== was) kept0 = kept;
      applied = now;
    }
    makePieces(() => p.transact(t('Mobiliar'), [...old, ...(kept0 ? [an.uid] : [])], () => {
      const out = new Set(old), fresh = data.map(makeObject);
      p.objects = p.objects.filter(o => !out.has(o.uid));
      p.objects.push(...fresh);
      if (kept0) an.group = { ...an.group, gen: { ...an.group.gen, params: { ...an.group.gen.params, plan: kept0 } } };
      return fresh.map(o => o.uid);
    }));
    app.editor.syncAll();
    toast(pieces.length ? plural(pieces.length, 'móvel colocado', 'móveis colocados') : t('Móveis do cômodo retirados'));
    refresh();
  } finally { busy = false; }
}
