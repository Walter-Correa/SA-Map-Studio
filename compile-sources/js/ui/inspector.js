// SPDX-License-Identifier: MPL-2.0
// Inspector (right panel): position, rotation, options and the SA-MP material editor
// (SetObjectMaterial and SetObjectMaterialText) with all of the object's indices.
import * as THREE from 'three';
import { categoryOf } from '../world/gamedata.js';
import { drawMaterialText } from '../world/models.js';
import { TRANSFORM_SPEED, clampTransformSpeed } from '../editor/editor.js';
import {
  MAX_MATERIAL_INDEX, MATERIAL_SIZES, SIZE_PIXELS, TEXT_ALIGN, FONTS, TEXT_DEFAULTS,
  isText, keepsTexture, isNoneTexture, normalizeMaterial, materialCall, cssColor, parseColor,
} from '../editor/materials.js';
import { colorPalette, openVehicleColorPicker } from './palette.js';
import { t, tGame, uiLocale, onLanguageChange } from './i18n.js';
import { vehicleLine, EXPORT_DEFAULTS, carriageAlone, carriageNote } from '../editor/pwn.js';
import { isCarriage } from '../editor/trains.js';
import { app, $, $$, esc, fmt, plural, store, toast, copyText, modelLabel, bindScrub, modelSizeText, wrapSelect, watchSize } from './common.js';
import { carColorHex, COMPONENT_TYPES, VEHICLE_COMPONENTS, supportsPaintjob, isVehicleValidForColor, isVehicleValidForModding, isPaintjobValidForVehicle, isModValidForVehicle, getCompatiblePaintjobs } from '../world/vehicleMods.js';
import { POPULAR_ANIMATIONS, ALL_SKINS, getSkinLabel } from '../world/actors.js';
import { openAnimPicker } from './animPicker.js';
import { openSkinPicker } from './skinPicker.js';
import { STANDARD_LABEL_COLORS, labelColorToHex, hexToLabelColor, labelColorToPawnHex } from '../world/labels.js';
import { PREDEFINED_PICKUPS, PICKUP_TYPES, getPickupLabel } from '../world/pickups.js';
import { DEFAULT_GANGZONE_COLORS, gzColorToHexAndAlpha, hexAndAlphaToGzColor } from '../world/gangzones.js';
import { RACE_CHECKPOINT_TYPES } from '../world/checkpoints.js';
import { MAPICON_STYLES, getMapIconInfo, getMapIconUrl } from '../world/mapicons.js';
import { openMapIconPickerModal } from './mapiconDialog.js';
import { editToolsSection, bindEditTools } from './editTools.js';
import { showSimilarInCatalog } from './catalog.js';
import { extractButton } from './modelExport.js';
import { removedToast, selectFile } from './demolish.js';
import { linesFor } from '../editor/removals.js';
import { sameModel, sameFile, countCategories, ofCategory } from '../editor/mapArea.js';
import { makeCheckpoint } from '../editor/project.js';
import { ATTACH_MAX } from '../formats/cleo.js';
import { idOf, moveToId, backToFirst } from '../editor/idChange.js';

const round = (v, d = 4) => Math.round((+v || 0) * 10 ** d) / 10 ** d;

export function getTotalProjectItems() {
  const p = app.project;
  return (p.objects?.length || 0) + (p.vehicles?.length || 0) + (p.actors?.length || 0) + (p.labels?.length || 0) + (p.pickups?.length || 0) + (p.checkpoints?.length || 0) + (p.mapIcons?.length || 0) + (p.spawns?.length || 0) + (p.areas?.length || 0) + (p.bounds?.length || 0);
}
// What "Mover todo o projeto" takes: the items and what goes with them (doors, sequences; in Multiplayer the gang zones and the camera points too)
export function wholeProjectCount(p = app.project) {
  const mp = p.mode !== 'sp', c = p.cameras || { shots: [], paths: [] };
  return getTotalProjectItems() + (p.doors?.length || 0) + (p.sequences?.length || 0) + (mp ? (p.gangZones?.length || 0) + c.shots.length + c.paths.length : 0);
}

export function getVehicleAttachedObjects(vehicleUid, project = app.project) {
  if (!project || !project.objects) return [];
  return project.objects.filter(o => o.attach && o.attach.to === vehicleUid);
}
export const MAX_VEHICLE_ATTACHED_OBJECTS = 25;
// In Singleplayer each car or object takes up to ATTACH_MAX (the script keeps every attached object in a variable of its own) and an attached
// object takes none (the game does not keep a chain of them together)
const spProject = (project = app.project) => project?.mode === 'sp';
export const attachLimit = (project = app.project) => (spProject(project) ? ATTACH_MAX : MAX_VEHICLE_ATTACHED_OBJECTS);
const canTakeVehicle = (v, uid, project = app.project) => getVehicleAttachedObjects(v.uid, project).filter(x => x.uid !== uid).length < attachLimit(project);
// Whether the object `x` can take the object `uid` (never itself nor what is attached to that one)
const canTakeObject = (x, uid, project = app.project) => x.uid !== uid && x.attach?.to !== uid
  && (!spProject(project) || (!x.attach?.to && getVehicleAttachedObjects(x.uid, project).filter(k => k.uid !== uid).length < ATTACH_MAX));

export function get3DTextCleanLength(text) {
  if (!text) return 0;
  let s = String(text).replace(/\{[0-9a-fA-F]{6}\}/g, '');
  s = s.replace(/\\n/gi, '').replace(/~n~/gi, '').replace(/[\r\n]/g, '');
  return s.length;
}

export function truncate3DTextToLimit(text, limit = 1024) {
  if (!text) return '';
  if (get3DTextCleanLength(text) <= limit) return text;
  let cleanCount = 0;
  let result = '';
  let i = 0;
  const s = String(text);
  while (i < s.length) {
    if (s[i] === '{' && i + 7 < s.length && s[i + 7] === '}' && /^[0-9a-fA-F]{6}$/.test(s.slice(i + 1, i + 7))) {
      result += s.slice(i, i + 8);
      i += 8;
      continue;
    }
    if (s[i] === '\r' || s[i] === '\n') {
      result += s[i];
      i++;
      continue;
    }
    if (s.slice(i, i + 2) === '\\n') {
      result += '\\n';
      i += 2;
      continue;
    }
    if (s.slice(i, i + 3).toLowerCase() === '~n~') {
      result += s.slice(i, i + 3);
      i += 3;
      continue;
    }
    if (cleanCount < limit) {
      result += s[i];
      cleanCount++;
      i++;
    } else {
      break;
    }
  }
  return result;
}

let showAllIndices = false;
let matTab = store.get('matTab', 'texture');
let textDraft = { text: 'Texto', ...TEXT_DEFAULTS };
let suppress = false;
let pendingSlots = new Set();

// Typing a text or dragging a color: the edits of one go are one undo step (each key was one, and 200 keys wiped the history).
// The step grows while it is still the last one of the project and the same field keeps changing; endTyping() closes it.
let typing = null;
function typingUpdate(project, key, label, uids, mutate) {
  const stack = project.undoStack;
  const prev = stack[stack.length - 1];
  project.updateItems(label, uids, mutate);
  const top = stack[stack.length - 1];
  if (!top || top === prev) return;
  if (typing && typing.key === key && typing.entry === prev && prev.label === label) {
    prev.after = top.after;
    prev._seq = top._seq;
    stack.pop();
  } else typing = { key, entry: top };
}
const endTyping = () => { typing = null; };
let creatingLabelDraft = null;
let creatingCheckpointDraft = null;

export function openCreate3DTextPanel() {
  app.editor.select([]);
  creatingCheckpointDraft = null;
  creatingLabelDraft = {
    text: tGame('Novo Texto 3D'),
    color: 0x33CCFFFF,
    scale: 1.0,
    drawDist: 50.0,
    world: 0,
    testLOS: 0,
    comment: ''
  };
  app.emit('expand-sidebar', 'right');
  renderInspector();
  setTimeout(() => {
    const txt = $('#lblDraftText');
    if (txt) {
      txt.focus();
      txt.select();
    }
  }, 50);
}

export function openCreateCheckpointPanel() {
  app.editor.select([]);
  creatingLabelDraft = null;
  creatingCheckpointDraft = {
    cpKind: 'normal',
    type: 0,
    size: 4.0,
    comment: ''
  };
  app.emit('expand-sidebar', 'right');
  renderInspector();
}

// The name in the title of an item keeps one line (the title has one height for every id): a long name gets a smaller
// font instead of being cut, also when the inspector narrows (a scroll bar comes in)
function fitNames(root) {
  for (const n of root.querySelectorAll('.insp-title.steady .insp-name')) {
    n.style.fontSize = '';
    let size = parseFloat(getComputedStyle(n).fontSize);
    while (n.scrollWidth > n.clientWidth + 0.5 && size > 11) { size -= 0.5; n.style.fontSize = size + 'px'; }
  }
}

export function setupInspector() {
  const ed = app.editor;
  const box = $('#inspector');
  if (box) {
    const fit = () => fitNames(box);   // (the observers already gather the changes of one task)
    new MutationObserver(fit).observe(box, { childList: true, subtree: true, characterData: true });
    watchSize(fit, box);
  }
  const rerender = () => { if (!suppress) renderInspector(); };
  ed.addEventListener('selection', () => {
    creatingLabelDraft = null;
    creatingCheckpointDraft = null;
    rerender();
  });
  ed.addEventListener('slot', rerender);
  ed.addEventListener('mode', rerender);
  ed.addEventListener('change', rerender);
  ed.addEventListener('live', updateValues);
  app.on('project', rerender);
  // made again in the new language: the size line and other numbers follow its number format
  onLanguageChange(rerender);
  renderInspector();
}

export function renderInspector() {
  const el = $('#inspector');
  const ed = app.editor;
  if (waterOpen()) { renderWaterPanel(el); return; }
  const items = ed.selectedItems();
  // The panel of these two tabs, until something is selected (on the map, in the diagnosis, in the project list): then it is its own
  if (areaToolOpen() && !items.length && !ed.worldSel && !ed.vegSel && !(ed.worldSelection?.length > 1) && !(ed.vegSelection?.length > 1)) {
    if (areaTab() === 'game') { renderGameZonePanel(el); return; }
    if (areaTab() === 'seq') { renderSeqPanel(el); return; }
  }
  if (ed.worldSelection?.length > 1) { el.innerHTML = worldMultiInspector(ed.worldSelection); bindWorldMulti(); return; }
  if (ed.worldSel) { el.innerHTML = worldInspector(ed.worldSel); bindWorld(); return; }
  if (ed.vegSelection?.length > 1) { el.innerHTML = vegMultiInspector(ed.vegSelection); bindVegMulti(); return; }
  if (ed.vegSel) { el.innerHTML = vegInspector(ed.vegSel); bindVeg(); return; }
  if (!items.length && areaToolOpen()) { el.innerHTML = areaListHtml(areaTab()); bindAreaList(); return; }
  if (!items.length) {
    if (creatingLabelDraft) {
      el.innerHTML = labelCreateInspector(creatingLabelDraft);
      bindLabelCreate(creatingLabelDraft);
      return;
    }
    if (creatingCheckpointDraft) {
      el.innerHTML = checkpointCreateInspector(creatingCheckpointDraft);
      bindCheckpointCreate(creatingCheckpointDraft);
      return;
    }
    el.innerHTML = emptyInspector();
    const btnAll = $('#btnSelectAll');
    if (btnAll) btnAll.onclick = () => ed.selectAll(true);
    return;
  }
  const objs = items.filter(i => i.kind === 'objects').map(i => i.item);
  if (items.length > 1) {
    el.innerHTML = multiInspector(items, objs);
    bindMulti(items);
    if (objs.length) bindMaterials(objs);
    return;
  }
  const { item, kind } = items[0];
  if (kind === 'vehicles') {
    el.innerHTML = vehicleInspector(item);
    bindVehicle(item);
    titleThumb(item.model);
  } else if (kind === 'actors') {
    el.innerHTML = actorInspector(item);
    bindActor(item);
    bindOmpNpc(item, renderInspector);
    titleThumb(item.skin ?? 0, true);
  } else if (kind === 'labels') {
    el.innerHTML = labelInspector(item);
    bindLabel(item);
  } else if (kind === 'pickups') {
    el.innerHTML = pickupInspector(item);
    bindPickup(item);
    titleThumb(item.model);
  } else if (kind === 'gangZones') {
    el.innerHTML = gangZoneInspector(item);
    bindGangZone(item);
  } else if (kind === 'checkpoints') {
    el.innerHTML = checkpointInspector(item);
    bindCheckpoint(item);
  } else if (kind === 'mapIcons') {
    el.innerHTML = mapIconInspector(item);
    bindMapIcon(item);
  } else if (kind === 'spawns') {
    el.innerHTML = spawnInspector(item);
    bindActor(item);
  } else if (kind === 'areas') {
    el.innerHTML = areaInspector(item);
    bindAreaInspector(item, renderInspector);
  } else if (kind === 'bounds') {
    el.innerHTML = boundInspector(item);
    bindBoundInspector(item, renderInspector);
  } else {
    el.innerHTML = objectInspector(item);
    bindItem(item);
    bindMaterials([item]);
    titleThumb(item.model);
  }
  // Multiplayer: the areas the item is shown in (ui/areaPanel.js)
  if (ONLY_INSIDE_KINDS.has(kind)) {
    const extra = onlyInsideHtml(item);
    if (extra) { el.insertAdjacentHTML('beforeend', extra); bindOnlyInside(item, renderInspector); }
  }
}

function titleThumb(model, isActor = false) {
  const still = () => $('#inspector .insp-size')?.dataset.sizeOf === String(model);       // the picture may come after another item was selected
  app.thumbs.request(model, (url) => { const img = $('#inspector .insp-title img'); if (img && url && still()) { if (img.getAttribute('src') !== url) img.src = url; img.classList.remove('empty'); } });
  titleSize(model);
  // a picture already decoded takes the place of the new one, so that drawing the panel again never shows it empty for a moment
  // (not for actors: their picture has a click of its own)
  const img = $('#inspector .insp-title img'), src = img?.getAttribute('src');
  if (isActor || !src) return;
  const kept = titleImgs.get(src);
  if (kept && kept !== img) { kept.className = img.className; kept.alt = ''; kept.width = kept.height = 64; img.replaceWith(kept); }
  else if (!kept) img.decode().then(() => keepTitleImg(src, img)).catch(() => {});
}
const titleImgs = new Map();
function keepTitleImg(src, img) {
  titleImgs.set(src, img);
  if (titleImgs.size > 60) titleImgs.delete(titleImgs.keys().next().value);
}

// Waits (a moment at most) for what the panel and the map show of a model, so that a change of id replaces everything at
// once instead of passing through an empty picture or a panel without the size. Returns how many material indices an
// object has (null when that is not known).
let modelJob = null, modelTimer = 0;                                // the change of id being prepared; the pause after typing
const held = new Map();                                             // id -> timer: models that stay in memory until the item uses them
function holdModel(id) {
  clearTimeout(held.get(id));
  app.thumbs.keep.add(id);
  held.set(id, setTimeout(() => { held.delete(id); app.thumbs.keep.delete(id); }, 5000));
}
async function modelReady(id, kind = 'objects') {
  const pause = (ms) => new Promise(r => setTimeout(r, ms));
  holdModel(id);
  const thumb = new Promise(r => app.thumbs.request(id, r)).then((url) => {
    if (!url) return;
    const im = new Image();
    im.src = url;
    return im.decode().then(() => keepTitleImg(url, im)).catch(() => {});
  });
  await Promise.race([Promise.all([app.models.getModel(id).catch(() => {}), thumb]), pause(900)]);
  if (kind !== 'objects') return null;
  // the materials follow the item according to the indices of the new object, so these are waited for a little longer
  const info = await Promise.race([app.models.slots(id).catch(() => null), pause(6000)]);
  return info && app.models.ready.get(id) ? info.length : null;
}

// The change of id of one item, whatever started it (arrows, typing, a list or the gallery of skins). One undo step.
// back: to the id and the look from before the first change. still: false when the change is not wanted anymore.
async function changeId(kind, uid, project, id, { back = false, still = null } = {}) {
  const job = modelJob = { uid, id };
  const slots = await modelReady(id, kind);
  if (modelJob !== job) return;                                      // another id was asked for meanwhile
  modelJob = null;
  const cur = project.find(uid);
  if (!cur || (!back && idOf(kind, cur) === id) || (still && !still())) return;
  const at = document.activeElement;
  const typing = at?.id === 'inpChangeModelId', arrow = at?.dataset?.modelStep;
  project.updateItems('Alterar ID do Modelo', [uid], (o) => (back ? backToFirst(kind, o, slots) : moveToId(kind, o, id, slots)));
  app.editor.syncAll();
  renderInspector();
  // who was typing goes on typing, with the cursor at the end; the arrow that had the focus keeps it
  const again = typing ? $('#inpChangeModelId') : arrow ? $(`#inspector [data-model-step="${arrow}"]`) : null;
  if (again && again !== document.activeElement) {
    again.focus({ preventScroll: true });
    if (typing) { again.value = ''; again.value = id; }
  }
}

// Width, height and length of the model under its name, when the model has a size of its own (effects and markers do not)
function titleSize(model) {
  const put = () => {
    const box = $('#inspector .insp-size');
    const s = app.models?.sizeOf(+model);
    if (!box || box.dataset.sizeOf !== String(model) || !s) return;
    box.textContent = modelSizeText(s);
    box.hidden = false;
  };
  if (!app.models) return;
  if (app.models.sizes.has(+model) || app.models.ready.has(+model)) put(); else app.models.getModel(+model).then(put).catch(() => {});
}

// The ids each kind of item can have, in order, for the arrows next to the ID
const idLists = new Map();                                           // kind -> { size, ids }
const isObjectModel = (id) => { const d = app.gd.models.get(id); return !!d && d.type !== 'peds' && d.type !== 'cars'; };
const isSkin = new Set(ALL_SKINS.map(s => s.id));
// (also used by ui/findReplace.js)
export const idFits = (kind, id) => (kind === 'vehicles' ? app.gd.models.get(id)?.type === 'cars' && !isCarriage(id) : kind === 'actors' ? isSkin.has(id) && app.gd.models.has(id) : isObjectModel(id));
function nextId(kind, cur, dir) {
  let list = idLists.get(kind);
  if (!list || list.size !== app.gd.models.size) {
    list = { size: app.gd.models.size, ids: [...app.gd.models.keys()].filter(id => idFits(kind, id)).sort((a, b) => a - b) };
    idLists.set(kind, list);
  }
  return (dir > 0 ? list.ids.find(i => i > cur) : list.ids.findLast(i => i < cur)) ?? null;
}

// The id of an item: typed, or the one before or after with the arrows, and the way back to the one it had. The button is
// always there (off while there is nothing to go back to), so that the first change does not push the panel down.
function idSection(kind, o) {
  const id = idOf(kind, o);
  const back = Number.isInteger(o.firstModel) && app.gd.models.has(o.firstModel);
  const step = (dir, text) => `<button type="button" class="btn icon small id-step" data-model-step="${dir}" title="${text}" aria-label="${text}"><svg style="transform: rotate(${dir > 0 ? -90 : 90}deg);"><use href="#i-down"/></svg></button>`;
  return `<div class="insp-section id-section">
      <div class="id-row"><span>Alterar ID:</span>
        <div>${step(-1, 'Trocar pelo ID anterior')}
          <input type="number" id="inpChangeModelId" class="input small" value="${id}" min="0" max="30000" title="Digite o ID: o item troca sozinho quando você para de digitar">
          ${step(1, 'Trocar pelo ID seguinte')}</div>
      </div>
      <button type="button" class="btn small block" id="btnFirstModel" ${back ? '' : 'disabled'} title="Volta ao ID e às personalizações de antes da troca"><svg><use href="#i-restore"/></svg>Voltar ao ID original (${back ? o.firstModel : id})</button>
    </div>`;
}

function bindIdSection(kind, uid, project) {
  const inp = $('#inpChangeModelId');
  if (!inp) return;
  // Typing: the id is applied after a short pause, or at once with Enter or when the field is left. Only there (done) an
  // id that does not serve is refused, because a pause may come in the middle of the number.
  const typed = (done) => {
    clearTimeout(modelTimer);
    const cur = project.find(uid);
    if (!cur || !inp.isConnected) return;
    const id = parseInt(inp.value, 10), now = idOf(kind, cur);
    if (id === now) return;
    // while the model was being read the number may have been typed further
    const still = () => { const f = $('#inpChangeModelId'); return !f || document.activeElement !== f || parseInt(f.value, 10) === id; };
    if (idFits(kind, id)) { changeId(kind, uid, project, id, { still }); return; }
    if (!done) return;
    inp.value = now;
    toast(kind === 'vehicles' ? 'Digite o ID de um veículo (400 a 611)' : kind === 'actors' ? 'Digite o ID de uma skin (0 a 311)'
      : Number.isFinite(id) ? t('Não existe objeto com o ID {0}', id) : 'Digite o ID de um objeto', 'warn');
  };
  inp.addEventListener('input', () => { clearTimeout(modelTimer); modelTimer = setTimeout(() => typed(false), 700); });
  inp.addEventListener('change', () => typed(true));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); typed(true); } });
  // the arrows apply the id at once
  $$('#inspector [data-model-step]').forEach(b => b.onclick = () => {
    const cur = project.find(uid);
    clearTimeout(modelTimer);
    const id = cur && nextId(kind, modelJob?.uid === uid ? modelJob.id : idOf(kind, cur), +b.dataset.modelStep);
    if (id === null || id === undefined) { toast(+b.dataset.modelStep > 0 ? 'Não há ID maior' : 'Não há ID menor', 'warn'); return; }
    inp.value = id;
    changeId(kind, uid, project, id);
  });
  $('#btnFirstModel').onclick = () => {
    const cur = project.find(uid);
    clearTimeout(modelTimer);
    if (!cur || !Number.isInteger(cur.firstModel)) return;
    inp.value = cur.firstModel;
    changeId(kind, uid, project, cur.firstModel, { back: true });
  };
}

function emptyInspector() {
  const p = app.project;
  const c = p.cameras || { shots: [], paths: [] };
  const sp = p.mode === 'sp';
  const total = getTotalProjectItems() ? wholeProjectCount(p) : 0;         // (the button selects the items: without one there is nothing to hold)
  return `<div class="insp-empty"><h3>${esc(p.name)}</h3>
    <div class="stat-line"><span>Objetos</span><b>${p.objects?.length || 0}</b></div>
    <div class="stat-line"><span>Veículos</span><b>${p.vehicles?.length || 0}</b></div>
    <div class="stat-line"><span>Actors</span><b>${p.actors?.length || 0}</b></div>
    ${sp ? '' : `<div class="stat-line"><span>NPCs do open.mp</span><b>${(p.actors || []).filter(a => a.npc).length}</b></div>`}
    ${sp ? '' : `<div class="stat-line"><span>Textos 3D</span><b>${p.labels?.length || 0}</b></div>`}
    <div class="stat-line"><span>Pickups</span><b>${p.pickups?.length || 0}</b></div>
    <div class="stat-line"><span>Checkpoints</span><b>${p.checkpoints?.length || 0}</b></div>
    <div class="stat-line"><span>MapIcons</span><b>${p.mapIcons?.length || 0}</b></div>
    <div class="stat-line"><span>Entradas e saídas</span><b>${p.doors?.length || 0}</b></div>
    <div class="stat-line"><span>Áreas</span><b>${p.areas?.length || 0}</b></div>
    <div class="stat-line"><span>Sequências</span><b>${p.sequences?.length || 0}</b></div>
    ${sp ? '' : `<div class="stat-line"><span>GangZones</span><b>${p.gangZones?.length || 0}</b></div>
    <div class="stat-line"><span>TextDraws</span><b>${p.textDraws?.length || 0}</b></div>`}
    <div class="stat-line"><span>Objetos removidos</span><b>${p.removed?.length || 0}</b></div>
    ${sp && p.vegRemoved?.length ? `<div class="stat-line"><span>Trechos de vegetação removidos</span><b>${p.vegRemoved.reduce((n, r) => n + r.faces.length, 0)}</b></div>` : ''}
    ${sp ? '' : `<div class="stat-line"><span>Câmeras</span><b>${c.shots.length + c.paths.length}</b></div>`}
    ${total > 0 ? `<button type="button" class="btn primary block" id="btnSelectAll" style="margin: 12px 0 16px;"><svg><use href="#i-move"/></svg>Mover todo o projeto (${plural(total, 'item', 'itens')})</button>` : ''}
    <ul>
      <li>Escolha um objeto na aba Objetos e clique no mapa para posicionar.</li>
      <li>Clique num objeto para selecionar e arraste as setas do gizmo para mover.</li>
      <li>Clique num objeto do jogo para remover, copiar ou tornar editável.</li>
      <li><b>Ctrl+G</b> teleporta para uma coordenada. Aperte <b>?</b> para ver os atalhos.</li>
    </ul></div>`;
}

const vecInputs = (prefix, labels, values, step) => `<div class="vec">${labels.map((a, i) =>
  `<label data-axis="${a}">
     <span data-scrub="${prefix}${a}" title="Arraste para ajustar (Shift: fino)">${a.toUpperCase()}</span>
     <input type="number" step="${step}" data-field="${prefix}${a}" value="${fmt(values[i])}" aria-label="${prefix === 'r' ? `Rotação ${a.toUpperCase()}` : `Posição ${a.toUpperCase()}`}">
     <div class="vec-arrows">
       <button type="button" class="vec-arrow-btn up" data-step-field="${prefix}${a}" data-step-dir="1" data-step-base="${step}" title="Aumentar (Shift: fino, Ctrl: rápido)" aria-label="Aumentar ${a.toUpperCase()}">▲</button>
       <button type="button" class="vec-arrow-btn down" data-step-field="${prefix}${a}" data-step-dir="-1" data-step-base="${step}" title="Diminuir (Shift: fino, Ctrl: rápido)" aria-label="Diminuir ${a.toUpperCase()}">▼</button>
     </div>
     ${prefix === 'r' ? invertBtn(prefix + a) : ''}
   </label>`).join('')}</div>`;

// A number field with up and down arrows beside it (data: the data-* attributes of the buttons, without the direction)
const numArrows = (input, data, what, extra = '') => {
  const attrs = Object.entries(data).map(([k, v]) => `data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ');
  return `<span class="num-step">${input}<span class="vec-arrows">
     <button type="button" class="vec-arrow-btn up" ${attrs} data-step-dir="1" title="Aumentar" aria-label="Aumentar ${what}">▲</button>
     <button type="button" class="vec-arrow-btn down" ${attrs} data-step-dir="-1" title="Diminuir" aria-label="Diminuir ${what}">▼</button>
   </span>${extra}</span>`;
};
const angleZInput = (v) => numArrows(`<input type="number" step="1" data-field="rz" value="${fmt(v)}">`, { stepField: 'rz', stepBase: 1 }, 'Ângulo Z', invertBtn('rz'));

// An own model that is not in the library anymore
const lostModel = (id) => app.project?.lostModels?.find(m => m.id === id);

const titleBlock = (model, sub, initialSrc = null) => {
  const src = initialSrc || app.thumbs.url(+model) || '';
  const size = app.models?.sizeOf(+model);
  const name = esc(lostModel(+model)?.label || modelLabel(model));
  return `<div class="insp-title steady"><img class="thumb${src ? '' : ' empty'}" ${src ? `src="${src}"` : ''} alt="" width="64" height="64" decoding="sync"><div><div class="insp-name" title="${name}">${name}</div><div class="insp-sub">${sub}</div><div class="insp-size" data-size-of="${esc(String(model))}" ${size ? '' : 'hidden'}>${size ? esc(modelSizeText(size)) : ''}</div></div></div>`;
};

const actionGrid = () => `<div class="btn-grid">
      <button type="button" class="btn" data-act="resetRot" title="Zerar rotação (X: 0°, Y: 0°, Z: 0°)"><svg><use href="#i-rotate"/></svg>Zerar giro</button>
      <button type="button" class="btn" data-act="ground" title="Colocar em cima da superfície ou objeto logo abaixo"><svg><use href="#i-ground"/></svg>Superfície</button>
      <button type="button" class="btn" data-act="dup" title="Cria uma cópia no mesmo lugar, já com o gizmo de mover (Ctrl+D)"><svg><use href="#i-copy"/></svg>Duplicar</button>
      <button type="button" class="btn" data-act="focus"><svg><use href="#i-focus"/></svg>Focar</button>
    </div>${extractButton()}`;

// Speed with decimal places (always at least one: 1.0, 2.5, 0.125)
const speedText = (v) => { const t = String(clampTransformSpeed(v)); return t.includes('.') ? t : t + '.0'; };

function speedSection() {
  const sp = app.editor.transformSpeed || { move: 1.0, rotate: 1.0 };
  const input = (type, v) => numArrows(`<input type="number" data-speed="${type}" min="${TRANSFORM_SPEED.min}" max="${TRANSFORM_SPEED.max}" step="0.001" value="${speedText(v)}" style="font-weight:600;">`, { speedStep: type }, type === 'move' ? 'Movimento' : 'Rotação');
  return `<div class="insp-section">
    <div class="insp-label">Velocidade <span class="tag" translate="no">${[TRANSFORM_SPEED.min, TRANSFORM_SPEED.max].map(v => v.toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 3 })).join(' – ')}</span></div>
    <div class="pair">
      <label>Movimento${input('move', sp.move)}</label>
      <label>Rotação${input('rotate', sp.rotate)}</label>
    </div>
  </div>`;
}

function scopeSection() {
  const total = wholeProjectCount();
  return `
    <div class="insp-section" style="margin-bottom: 8px;">
      <div class="insp-label">Mover ou rotacionar vários itens</div>
      <div class="scope-toggle" style="margin: 0;">
        <button type="button" class="btn small active" data-scope="sel">Selecionados</button>
        <button type="button" class="btn small" data-scope="all">Projeto (${total})</button>
      </div>
    </div>`;
}

function objectInspector(o) {
  const def = app.gd.models.get(o.model);
  const mats = materialSection([o]);
  const first = app.editor.mode === 'texture';
  const attachType = o.attach ? (o.attach.type === 'vehicle' || (app.project.vehicles || []).some(v => v.uid === o.attach.to) ? 'vehicle' : 'object') : 'vehicle';
  const hasChildren = (app.project.objects || []).some(x => x.attach && x.attach.to === o.uid);
  const sp = spProject();
  // (an own model goes by the catalog's category, not by the one its name would give)
  const category = def ? (def.source === 'samsp-custom' ? 'Modelos próprios' : categoryOf(def)) : lostModel(o.model) ? 'Modelo removido' : 'Não existe no jogo';
  return `${titleBlock(o.model, `ID ${o.model} <span class="tag">${esc(category)}</span>${def?.mod ? ` <span class="tag mod" title="${esc(t('Este modelo não é do jogo: quem instalar o seu mod precisa ter esse mod também.'))}">${esc(t('Mod: {0}', def.mod))}</span>` : ''}`)}
    ${idSection('objects', o)}
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar objeto</button>
    ${scopeSection()}
    ${first ? mats : ''}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [o.x, o.y, o.z], 0.1)}</div>
    <div class="insp-section"><div class="insp-label"><span>Rotação (graus)</span>${poseButtons('rot')}</div>${vecInputs('r', ['x', 'y', 'z'], [o.rx, o.ry, o.rz], 1)}</div>
    ${speedSection()}
    ${actionGrid()}
    ${editToolsSection(true)}
    <button type="button" class="btn block" data-act="similar" title="Mostra no catálogo os modelos do mesmo TXD (a mesma família de objetos)"><svg><use href="#i-search"/></svg>Parecidos no catálogo</button>

    <!-- MoveObject: a route of stops (see routePanel.js) -->
    ${moveSection(o)}
    ${gateSection(o)}

    <!-- AttachObjectToVehicle / AttachObjectToObject (in Singleplayer the mod's scripts attach them: see attachPlan) -->
    <div class="insp-section">
      <div class="insp-label">${sp ? 'Acoplar' : 'Acoplar (AttachObject)'}</div>
      <label class="check" style="margin: 4px 0 8px;"><input type="checkbox" id="chkAttach" ${o.attach ? 'checked' : ''} ${hasChildren ? 'disabled' : ''}> Ativar acoplamento</label>
      ${hasChildren ? '<div class="insp-note" style="color: var(--sodium);">Este objeto é pai de outros objetos acoplados nele e não pode ser acoplado a nenhum outro elemento.</div>' : (o.attach ? `
        <label style="margin-bottom:6px; display:block;">Acoplar em
          <select id="selAttachType" style="width:100%;">
            <option value="vehicle" ${attachType === 'vehicle' ? 'selected' : ''}>${`Veículo (máx. ${sp ? ATTACH_MAX : 25})`}</option>
            <option value="object" ${attachType === 'object' ? 'selected' : ''}>${sp ? `Objeto (máx. ${ATTACH_MAX})` : 'Objeto (AttachObjectToObject)'}</option>
          </select>
        </label>
        <label style="margin-bottom:6px; display:block;">${attachType === 'vehicle' ? 'Veículo Alvo' : 'Objeto Pai (Parent)'}
          <select id="selAttachParent" style="width:100%;">
            <option value="">${attachType === 'vehicle' ? 'Selecione um veículo' : 'Selecione um objeto'}</option>
            ${attachType === 'vehicle'
              ? (app.project.vehicles || []).map(v => {
                  const cnt = getVehicleAttachedObjects(v.uid).filter(x => x.uid !== o.uid).length;
                  const isFull = !canTakeVehicle(v, o.uid) && o.attach.to !== v.uid;
                  const curCnt = o.attach.to === v.uid ? cnt + 1 : cnt;
                  return `<option value="${v.uid}" ${o.attach.to === v.uid ? 'selected' : ''} ${isFull ? 'disabled' : ''}>${esc(modelLabel(v.model))} (ID ${v.model}) [${curCnt}/${attachLimit()}]${isFull ? ' — CHEIO' : ''}</option>`;
                }).join('')
              : (app.project.objects || []).filter(x => canTakeObject(x, o.uid) || x.uid === o.attach.to).map(x => `<option value="${x.uid}" ${o.attach.to === x.uid ? 'selected' : ''}>${esc(modelLabel(x.model))} (ID ${x.model}) - ${x.uid.slice(0, 8)}</option>`).join('')
            }
          </select>
        </label>
        <div class="pair">
          <label>Offset X<input type="number" step="0.05" data-attach="ox" value="${fmt(o.attach.ox, 4)}"></label>
          <label>Offset Y<input type="number" step="0.05" data-attach="oy" value="${fmt(o.attach.oy, 4)}"></label>
          <label>Offset Z<input type="number" step="0.05" data-attach="oz" value="${fmt(o.attach.oz, 4)}"></label>
        </div>
        <div class="pair" style="margin-top:4px;">
          <label>Rot X<input type="number" step="1" data-attach="rx" value="${fmt(o.attach.rx, 2)}"></label>
          <label>Rot Y<input type="number" step="1" data-attach="ry" value="${fmt(o.attach.ry, 2)}"></label>
          <label>Rot Z<input type="number" step="1" data-attach="rz" value="${fmt(o.attach.rz, 2)}"></label>
        </div>
        ${attachType === 'object' ? `<label class="check" data-mp style="margin-top:6px;"><input type="checkbox" id="chkSyncRot" ${o.attach.syncRot !== 0 ? 'checked' : ''}> Sincronizar rotação (SyncRotation)</label>` : ''}
        <div class="mini-actions" style="margin-top:8px;">
          <button type="button" class="btn small" data-attach-act="calc" title="Calcula os offsets relativos da posição atual no mundo 3D"><svg><use href="#i-focus"/></svg>Calcular posição</button>
          <button type="button" class="btn danger small" data-attach-act="detach"><svg><use href="#i-trash"/></svg>Desacoplar</button>
        </div>
        <div class="insp-note" style="margin-top:6px;">Dica: você pode mover e girar o objeto diretamente no mapa com as setas para ajustar o acoplamento em tempo real.</div>
      ` : sp ? `<div class="insp-note">Acopla este objeto em um veículo ou em outro objeto (até ${ATTACH_MAX} em cada um).</div>`
        : '<div class="insp-note">Acopla este objeto em um veículo (AttachObjectToVehicle, até 25 por veículo) ou em outro objeto (AttachObjectToObject).</div>')}
    </div>

    <div class="insp-section"><div class="insp-label">Onde aparece</div>
      <div class="pair">
        <label>Interior<input type="number" step="1" min="-1" data-field="interior" value="${o.interior}"></label>
        <label data-mp>Mundo virtual<input type="number" step="1" min="-1" data-field="world" value="${o.world}"></label>
      </div>
      <div class="insp-note">-1 significa todos.</div>
    </div>
    ${app.project.mode === 'sp' && o.lod && o.lod.of === o.model ? `<div class="insp-section"><div class="stat-line" title="O modelo que aparece no lugar do prédio quando ele está longe. No mod, ele vai junto quando o prédio é movido, girado ou duplicado"><span>LOD</span><b>${esc(app.gd.models.get(o.lod.model)?.model || '')} (${o.lod.model})</b></div></div>` : ''}
    <div class="insp-section" data-mp><div class="insp-label">Distâncias (0 = padrão)</div>
      <div class="pair">
        <label>Stream distance<input type="number" step="10" min="0" data-field="streamDist" value="${o.streamDist}"></label>
        <label>Draw distance<input type="number" step="10" min="0" data-field="drawDist" value="${o.drawDist}"></label>
      </div>
    </div>
    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Portão da casa" value="${esc(o.comment || '')}" style="width:100%;">
    </div>
    ${first ? '' : mats}`;
}

function vehicleInspector(v) {
  const def = app.gd.models.get(v.model);
  const c1Hex = carColorHex(v.color1);
  const c2Hex = carColorHex(v.color2);
  const comps = v.components || [];
  const attachedObjs = getVehicleAttachedObjects(v.uid);
  const unattachedObjs = (app.project.objects || []).filter(o => (!o.attach || o.attach.to !== v.uid) && !(app.project.objects || []).some(c => c.attach && c.attach.to === o.uid));

  return `${titleBlock(v.model, `Veículo ${v.model} <span class="tag">${esc(def?.model || '')}</span>`)}
    ${idSection('vehicles', v)}
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar veículo</button>
    ${scopeSection()}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [v.x, v.y, v.z], 0.1)}</div>
    <div class="insp-section"><div class="insp-label">${app.project.mode === 'sp' ? 'Ângulo' : 'Ângulo e respawn'}</div>
      <div class="pair"><label><span>Ângulo Z</span>${angleZInput(v.rz)}</label><label data-mp>Respawn (s)<input type="number" step="10" min="-1" data-field="respawn" value="${v.respawn}"></label></div>
    </div>
    ${speedSection()}
    ${actionGrid()}

    <!-- Singleplayer protections (above the colors) -->
    <div class="insp-section sp-only">
      <div class="insp-label">Proteção do veículo</div>
      <label class="check"><input type="checkbox" id="chkVehIndestructible" ${v.indestructible ? 'checked' : ''}> Indestrutível (sem dano no motor, na lataria e nos pneus)</label>
      <label class="check" style="margin-top:6px;"><input type="checkbox" id="chkVehNpcLock" ${v.npcLock ? 'checked' : ''}> Só o jogador usa o veículo (NPCs não entram)</label>
      <label class="field">Volta ao local depois de destruído (segundos)<input type="number" id="vehSpRespawn" min="1" max="3600" step="1" value="${v.spRespawn || 30}"></label>
      <div class="insp-note">Estas opções usam o CLEO no jogo.</div>
    </div>

    <!-- Cores -->
    <div class="insp-section">
      <div class="insp-label">${app.project.mode === 'sp' ? 'Cores do veículo (0 a 126)' : 'Cores do veículo (0 a 255)'}</div>
      ${isVehicleValidForColor(v.model) ? `
      <div class="pair">
        <label>Cor 1
          <div style="display:flex; gap:6px; align-items:center;">
            <button type="button" class="slot-swatch" id="btnVehColor1" style="width:26px; height:26px; background:${c1Hex}; border-radius:4px; border:1px solid rgba(255,255,255,0.2); cursor:pointer;" title="Abrir paleta de ${app.project.mode === 'sp' ? 127 : 256} cores"></button>
            <input type="number" step="1" min="-1" max="${app.project.mode === 'sp' ? 126 : 255}" data-field="color1" value="${v.color1}">
          </div>
        </label>
        <label>Cor 2
          <div style="display:flex; gap:6px; align-items:center;">
            <button type="button" class="slot-swatch" id="btnVehColor2" style="width:26px; height:26px; background:${c2Hex}; border-radius:4px; border:1px solid rgba(255,255,255,0.2); cursor:pointer;" title="Abrir paleta de ${app.project.mode === 'sp' ? 127 : 256} cores"></button>
            <input type="number" step="1" min="-1" max="${app.project.mode === 'sp' ? 126 : 255}" data-field="color2" value="${v.color2}">
          </div>
        </label>
      </div>
      <div class="insp-note">-1 significa cor aleatória. Clique no quadrado para abrir a paleta de ${app.project.mode === 'sp' ? 127 : 256} cores.</div>
      ` : `
      <div class="insp-note warn">Este modelo de veículo não suporta alteração de cores.</div>
      `}
    </div>
    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Carro da polícia" value="${esc(v.comment || '')}" style="width:100%;">
    </div>

    <!-- Paintjob -->
    <div class="insp-section">
      <div class="insp-label">Paintjob</div>
      ${supportsPaintjob(v.model) ? `
      <select id="vehPaintjob" style="width:100%;">
        <option value="-1" ${v.paintjob === -1 ? 'selected' : ''}>Nenhum (-1)</option>
        ${isPaintjobValidForVehicle(0, v.model) ? `<option value="0" ${v.paintjob === 0 ? 'selected' : ''}>Paintjob 1 (0)</option>` : ''}
        ${isPaintjobValidForVehicle(1, v.model) ? `<option value="1" ${v.paintjob === 1 ? 'selected' : ''}>Paintjob 2 (1)</option>` : ''}
        ${isPaintjobValidForVehicle(2, v.model) ? `<option value="2" ${v.paintjob === 2 ? 'selected' : ''}>Paintjob 3 (2)</option>` : ''}
      </select>
      <div class="insp-note">Veículo compatível com ${plural(getCompatiblePaintjobs(v.model).length, 'paintjob', 'paintjobs')}.</div>
      ` : `
      <div class="insp-note">Este modelo não suporta paintjobs.</div>
      `}
    </div>

    <!-- Tuning and modifications with multiple selections -->
    <div class="insp-section">
      <div class="insp-label">Tuning e Modificações <span class="tag">${comps.length} ativo(s)</span></div>
      ${isVehicleValidForModding(v.model) ? `
      <div class="veh-mod-groups" style="max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 2px;">
        ${Object.entries(COMPONENT_TYPES).map(([typeId, typeName]) => {
          const items = Object.entries(VEHICLE_COMPONENTS).filter(([cId, c]) => c.type === +typeId && isModValidForVehicle(+cId, v.model));
          if (!items.length) return '';
          return `
            <div class="veh-mod-group" style="background: var(--asphalt-900); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px;">
              <div style="font-size: 11px; font-weight: 700; color: var(--paper-mute); text-transform: uppercase; margin-bottom: 4px; display: flex; justify-content: space-between;">
                <span>${esc(typeName)}</span>
                <small style="font-weight: normal; color: var(--paper-dim);">${plural(items.length, 'opção', 'opções')}</small>
              </div>
              <div style="display: flex; flex-direction: column; gap: 3px;">
                ${items.map(([cId, c]) => {
                  const isChecked = comps.includes(+cId);
                  return `
                    <label class="check" style="font-size: 12px; padding: 2px 4px; border-radius: 4px; cursor: pointer; ${isChecked ? 'background: rgba(240,166,48,0.12); color: var(--sodium); font-weight: 600;' : ''}">
                      <input type="checkbox" data-veh-comp-toggle="${cId}" data-veh-comp-type="${typeId}" ${isChecked ? 'checked' : ''}>
                      <span>#${cId} — ${esc(c.name)}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ` : `
      <div class="insp-note warn">Este modelo não suporta modificações de tuning.</div>
      `}
    </div>

    ${v.spare ? `<div class="insp-note">${esc(t('Guardado, porque não serve neste veículo: {0}. Volta num ID em que sirva.',
      [v.spare.paintjob >= 0 ? ['Paintjob', v.spare.paintjob + 1].join(' ') : '', ...(v.spare.components || []).map(c => `#${c} ${VEHICLE_COMPONENTS[c]?.name || ''}`.trim())].filter(Boolean).join(', ')))}</div>` : ''}

    <!-- Objects attached to the vehicle (AttachObjectToVehicle; in Singleplayer the vehicle's script attaches them) -->
    <div class="insp-section">
      <div class="insp-label">Objetos Acoplados <span class="tag">${attachedObjs.length} / ${attachLimit()}</span></div>
      <div class="slots" style="max-height:160px; overflow-y:auto;">
        ${attachedObjs.map(obj => `
          <div class="slot changed" style="display:flex; justify-content:space-between; align-items:center; padding: 4px 8px; gap:4px;">
            <div style="font-size:12px; min-width:0; overflow-wrap:anywhere; cursor:pointer;" data-sel-attached="${obj.uid}" title="Clique para selecionar e mover o objeto">
              <b>${esc(modelLabel(obj.model))}</b> <small style="color:var(--text-dim);">[ID ${obj.model}] (${fmt(obj.attach.ox, 2)}, ${fmt(obj.attach.oy, 2)}, ${fmt(obj.attach.oz, 2)})</small>
            </div>
            <div style="display:flex; gap:3px;">
              <button type="button" class="btn icon tiny" data-sel-attached="${obj.uid}" title="Selecionar e editar offset"><svg><use href="#i-move"/></svg></button>
              <button type="button" class="btn icon tiny danger" data-detach-obj="${obj.uid}" title="Desacoplar do veículo"><svg><use href="#i-x"/></svg></button>
            </div>
          </div>
        `).join('') || (spProject() ? '<div class="insp-note">Nenhum objeto acoplado a este veículo.</div>' : '<div class="insp-note">Nenhum objeto acoplado a este veículo (AttachObjectToVehicle).</div>')}
      </div>
      ${attachedObjs.length < attachLimit() ? `
        ${unattachedObjs.length > 0 ? `
        <div style="margin-top:8px;">
          <label>Acoplar objeto existente (${attachedObjs.length}/${attachLimit()})
            <select id="selAttachObjToVeh" style="width:100%;">
              <option value="">Escolha um objeto do projeto</option>
              ${unattachedObjs.map(obj => `<option value="${obj.uid}">${esc(modelLabel(obj.model))} (ID ${obj.model}) - ${obj.uid.slice(0, 6)}</option>`).join('')}
            </select>
          </label>
        </div>` : '<div class="insp-note" style="margin-top:6px;">Adicione objetos no mapa para acoplá-los a este veículo.</div>'}
      ` : `<div class="insp-note warn" style="margin-top:6px;">Limite máximo de ${attachLimit()} objetos acoplados atingido neste veículo.</div>`}
      <details class="pawn-preview" style="margin-top:8px;"><summary>Código Pawn deste veículo</summary><pre class="code small" id="vehCode"></pre>
        <button type="button" class="btn small" data-vehcopy><svg><use href="#i-copy"/></svg>Copiar</button></details>
    </div>`;
}

import { npcSection, bindNpc, actionSection, bindAction, menuSection, bindMenu } from './spInspector.js';
import { routeSection, bindRouteSection, pointKindName } from './raceDialog.js';
import { gateSection, bindGate } from './gateInspector.js';
import { moveSection, bindMove } from './routePanel.js';
import { waterOpen } from './waterTool.js';
import { renderWaterPanel } from './waterPanel.js';
import { ompNpcSection, bindOmpNpc } from './ompNpcInspector.js';
import { poseButtons } from './clipboard.js';
import { parseAndNormalizeHexColor } from './gangzoneDialog.js';
import { areaToolOpen, areaTab } from './areaTool.js';
import { renderGameZonePanel } from './gameZoneTool.js';
import { renderSeqPanel } from './seqPanel.js';
import { areaInspector, bindAreaInspector, boundInspector, bindBoundInspector, areaListHtml, bindAreaList, onlyInsideHtml, bindOnlyInside, ONLY_INSIDE_KINDS } from './areaPanel.js';

function spawnInspector(s) {
  return `<div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(123,255,107,0.2); border:2px solid #7bff6b; border-radius:50%; display:flex; align-items:center; justify-content:center; color:#7bff6b; font-size:11px; font-weight:bold;">SP</div>
      <div><div class="insp-name">Local de spawn</div><div class="insp-sub">O jogador começa aqui, olhando para onde a seta aponta</div></div>
    </div>
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar o local de spawn</button>
    ${scopeSection()}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [s.x, s.y, s.z], 0.1)}</div>
    <div class="insp-section"><div class="insp-label">Direção</div>
      <div class="pair"><label><span>Ângulo Z</span>${angleZInput(s.rz)}</label></div>
    </div>
    ${speedSection()}
    ${actionGrid()}`;
}

function actorInspector(a) {
  const total = getTotalProjectItems();
  const skinName = getSkinLabel(a.skin ?? 0);
  let currentAnimTitle = 'Animação selecionada';
  if (a.anim) {
    if (a.anim.label) {
      currentAnimTitle = a.anim.label;
    } else {
      const popMatch = POPULAR_ANIMATIONS.find(p => p.lib.toLowerCase() === (a.anim.lib || '').toLowerCase() && p.name.toLowerCase() === (a.anim.name || '').toLowerCase());
      if (popMatch) {
        currentAnimTitle = popMatch.label;
      } else {
        currentAnimTitle = `${a.anim.lib || 'PED'}: ${a.anim.name || 'IDLE_chat'}`;
      }
    }
  }

  return `${titleBlock(a.skin ?? 0, `Skin ${a.skin ?? 0} <span class="tag">${esc(skinName)}</span>`)}
    ${idSection('actors', a)}
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar actor</button>
    ${scopeSection()}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [a.x, a.y, a.z], 0.1)}</div>
    <div class="insp-section"><div class="insp-label">${app.project?.mode === 'sp' ? 'Ângulo' : 'Ângulo (FacingAngle)'}</div>
      <div class="pair"><label><span>Ângulo Z</span>${angleZInput(a.rz)}</label></div>

    </div>
    ${speedSection()}
    ${actionGrid()}

    <!-- Skin -->
    <div class="insp-section"><div class="insp-label">Skin do personagem (0 a 311)</div>
      <div class="pair">
        <label>ID da Skin<input type="number" step="1" min="0" max="311" data-field="skin" value="${a.skin ?? 0}"></label>
        <label>Selecionar skin
          <select id="selPopularSkin">
            <option value="">Escolha uma skin (${ALL_SKINS.length})</option>
            ${ALL_SKINS.map(s => `<option value="${s.id}" ${s.id === (a.skin ?? 0) ? 'selected' : ''}>${s.id} - ${esc(s.name)}</option>`).join('')}
          </select>
        </label>
      </div>
      <button type="button" class="btn small primary block" id="btnOpenSkinPicker" style="margin-top:6px; font-weight:600;" title="Abrir galeria com prévia visual de todas as skins"><svg><use href="#i-user"/></svg> Abrir Galeria de Skins</button>
    </div>

    <!-- Propriedades -->
    <div class="insp-section"><div class="insp-label">Propriedades</div>
      <div class="pair">
        <label data-mp>Mundo virtual<input type="number" step="1" min="-1" data-field="world" value="${a.world ?? -1}"></label>
        <label data-mp>Vida (Health)<input type="number" step="1" min="0" max="1000" data-field="health" value="${a.health ?? 100}"></label>
      </div>
      <label class="check" style="margin-top:6px;"><input type="checkbox" id="chkInvulnerable" ${a.invulnerable ? 'checked' : ''}> ${app.project?.mode === 'sp' ? 'Invulnerável (tem prioridade sobre a vida)' : (a.npc ? 'Invulnerável (NPC_SetInvulnerable)' : 'Invulnerável (SetActorInvulnerable)')}</label>
    </div>

    ${npcSection(a)}
    ${ompNpcSection(a)}

    <!-- Animation -->
    <div class="insp-section">
      <div class="insp-label">${app.project?.mode === 'sp' ? 'Animação' : (a.npc ? 'Animação (NPC_ApplyAnimation)' : 'Animação (ApplyActorAnimation)')}</div>
      <label class="check" style="margin: 4px 0 8px;"><input type="checkbox" id="chkActorAnim" ${a.anim ? 'checked' : ''} ${app.project?.mode === 'sp' && a.weapon ? 'disabled' : ''}> Ativar animação</label>
      ${app.project?.mode === 'sp' && a.weapon ? '<div class="insp-note">Com uma arma o NPC não usa animação.</div>' : ''}
      ${a.anim && a.npc && app.project?.mode !== 'sp' && !['idle', 'guard'].includes(a.npc.mode) ? '<div class="insp-note warn" style="margin-bottom: 6px;">A animação só é usada quando o NPC está parado ou de guarda: andando, ela fica de fora.</div>' : ''}
      ${a.anim ? `
        <button type="button" class="btn small block" id="btnOpenAnimPicker" style="margin: 6px 0 8px;"><svg><use href="#i-search"/></svg> Abrir Galeria de Animações</button>
        <div style="padding: 7px 10px; background: var(--asphalt-800); border: 1px solid var(--line); border-radius: var(--radius-s); margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
          <div style="min-width: 0;">
            <div style="font-weight: 600; font-size: 12px; color: var(--sodium); overflow-wrap: anywhere;">${esc(currentAnimTitle)}</div>
            <div style="font-size: 11px; color: var(--paper-dim); font-family: monospace;">${esc(a.anim.lib || 'PED')} / ${esc(a.anim.name || 'IDLE_chat')}</div>
          </div>
          <button type="button" class="btn icon tiny ghost danger" id="btnClearAnimInline" title="Remover animação"><svg><use href="#i-trash"/></svg></button>
        </div>
        <div class="pair">
          <label>Biblioteca (lib)<input id="animLib" value="${esc(a.anim.lib || 'PED')}" spellcheck="false"></label>
          <label>Nome (name)<input id="animName" value="${esc(a.anim.name || 'IDLE_chat')}" spellcheck="false"></label>
        </div>
        <div class="pair" style="margin-top:4px;">
          <label>Velocidade (delta)<input type="number" step="0.1" id="animDelta" value="${fmt(a.anim.delta || 4.1)}"></label>
          <label>Tempo (time, 0 = loop)<input type="number" step="1" min="0" id="animTime" value="${a.anim.time || 0}"></label>
        </div>
        <div class="pair" style="margin-top:4px;">
          <label class="check"><input type="checkbox" id="animLoop" ${a.anim.loop ? 'checked' : ''}> Loop contínuo</label>
          <label class="check"><input type="checkbox" id="animFreeze" ${a.anim.freeze ? 'checked' : ''}> Congelar no fim</label>
        </div>
        <div class="pair" style="margin-top:4px;">
          <label class="check"><input type="checkbox" id="animLockX" ${a.anim.lockx ? 'checked' : ''}> Travar X</label>
          <label class="check"><input type="checkbox" id="animLockY" ${a.anim.locky ? 'checked' : ''}> Travar Y</label>
        </div>
      ` : '<div class="insp-note">Aplica uma animação contínua ou temporária ao spawnar o personagem.</div>'}
    </div>
    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Guarda da entrada" value="${esc(a.comment || '')}" style="width:100%;">
    </div>
    <details class="pawn-preview" style="margin-top:8px;"><summary>Código Pawn deste actor</summary><pre class="code small" id="actorCode"></pre>
      <button type="button" class="btn small" data-actorcopy><svg><use href="#i-copy"/></svg>Copiar</button></details>`;
}

const MULTI_INVERT = 'Virar cada item para o lado contrário: soma 180°, o clique seguinte tira 180°';
// What moves with the items when the whole project is selected (Editor.carryFrame)
function allCarried() {
  const p = app.project, mp = p.mode !== 'sp', c = p.cameras || { shots: [], paths: [] };
  const parts = [];
  if (p.doors?.length) parts.push(plural(p.doors.length, 'entrada e saída', 'entradas e saídas'));
  if (p.sequences?.length) parts.push(plural(p.sequences.length, 'sequência', 'sequências'));
  if (mp && p.gangZones?.length) parts.push(plural(p.gangZones.length, 'gangzone', 'gangzones'));
  const cams = mp ? c.shots.length + c.paths.length : 0;
  if (cams) parts.push(plural(cams, 'câmera', 'câmeras'));
  const paths = (p.actors || []).filter(a => a.npc?.points?.length).length;
  if (paths) parts.push(plural(paths, 'caminho de NPC', 'caminhos de NPC'));
  return parts.length ? `Vão junto com os itens: ${parts.join(', ')}.` : '';
}

function multiInspector(items, objs) {
  const sameModel = objs.length === items.length && objs.every(o => o.model === objs[0].model);
  const total = wholeProjectCount();
  const isAll = !!app.editor.wholeProject;
  const c = { x: 0, y: 0, z: 0 };
  for (const s of items) { c.x += s.item.x; c.y += s.item.y; c.z += s.item.z; }
  c.x = round(c.x / items.length, 3);
  c.y = round(c.y / items.length, 3);
  c.z = round(c.z / items.length, 3);

  return `<div class="insp-empty">
    <h3>${isAll ? 'Todo o projeto' : `${items.length} itens selecionados`}</h3>
    ${isAll && allCarried() ? `<p class="insp-note">${allCarried()}</p>` : ''}
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>${isAll ? 'Apagar tudo' : `Apagar ${items.length} itens`}</button>
    <div class="insp-section" style="margin-bottom: 8px;">
      <div class="insp-label">Mover ou rotacionar vários itens</div>
      <div class="scope-toggle" style="margin: 0;">
        <button type="button" class="btn small ${isAll ? '' : 'active'}" data-scope="sel">Selecionados (${isAll ? total : items.length})</button>
        <button type="button" class="btn small ${isAll ? 'active' : ''}" data-scope="all">Projeto (${total})</button>
      </div>
    </div>
    <p>Ajuste as coordenadas para mover tudo junto em tempo real ou use o gizmo.</p>
  </div>
  <div class="insp-section"><div class="insp-label"><span>Posição do conjunto (centro)</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [c.x, c.y, c.z], 0.1)}</div>
  <div class="insp-section"><div class="insp-label">Girar conjunto preso ao mesmo eixo</div>
    <div class="vec">
      <label data-axis="x"><span>X</span><input type="number" step="5" data-multi-rot="x" value="0">${invertBtn('rx', MULTI_INVERT)}</label>
      <label data-axis="y"><span>Y</span><input type="number" step="5" data-multi-rot="y" value="0">${invertBtn('ry', MULTI_INVERT)}</label>
      <label data-axis="z"><span>Z</span><input type="number" step="5" data-multi-rot="z" value="0">${invertBtn('rz', MULTI_INVERT)}</label>
    </div>
    <div class="mini-actions" style="margin-top:6px;">
      <button type="button" class="btn small" data-rot-preset="0,0,-90">-90° Z</button>
      <button type="button" class="btn small" data-rot-preset="0,0,90">+90° Z</button>
      <button type="button" class="btn small" data-rot-preset="0,0,180">180° Z</button>
    </div>
  </div>
  ${speedSection()}
  ${actionGrid()}
  ${editToolsSection(objs.length > 0)}
  ${objs.length === items.length ? materialSection(objs, !sameModel) : ''}`;
}

// Model that carries a texture's TXD (SetObjectMaterial needs it), or undefined when the slot has no texture
function materialModel(s) {
  if (!s || !s.texture || !s.txd) return undefined;
  const map = app.texlib?.txdModel;
  return map?.get(String(s.txd).toLowerCase()) ?? map?.get(s.txd);
}

// Material indices of a map object, with the original texture of each one (read only)
function worldMaterials(id) {
  const info = app.editor.slotInfo(id);
  if (!info.length) {
    if (app.gd.models.has(id) && !app.models.ready.has(id) && !pendingSlots.has(id)) {   // ready: loaded (or failed), never ask again
      pendingSlots.add(id);
      app.models.slots(id).then(() => { pendingSlots.delete(id); if (app.editor.worldSel?.id === id) renderInspector(); });
    }
    return '<div class="insp-note">Carregando modelo</div>';
  }
  const rows = info.map((s, i) => `<div class="slot ro">
      <span></span><span class="slot-idx">${i}</span><span class="slot-ph" data-wslot-thumb="${i}"></span>
      <span class="slot-name">${esc(s?.texture || '(sem textura)')}${s?.txd ? `<small>${esc(s.txd)}</small>` : ''}</span>
      ${materialModel(s) !== undefined ? `<button type="button" class="btn icon" data-wcopy="${i}" title="Copiar SetObjectMaterial" aria-label="Copiar SetObjectMaterial"><svg><use href="#i-copy"/></svg></button>` : '<span></span>'}</div>`);
  return `<div class="insp-section"><div class="insp-label">Materiais <span class="tag">${plural(info.length, 'índice', 'índices')}</span></div>
    <div class="slots w-slots">${rows.join('')}</div></div>`;
}

function worldInspector(inst) {
  const q = new THREE.Quaternion(-inst.qx, -inst.qy, -inst.qz, inst.qw);
  const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
  const deg = (r) => fmt(((r * 180 / Math.PI) % 360 + 360) % 360, 2);
  // the other mod that puts it there, or that brings its model
  const gd = app.gd, fromMod = (inst.src?.bin ? gd.entries.get(inst.src.file)?.mod : gd.iplFiles.get(inst.ipl)?.mod) || inst.def.mod || gd.lookOf(inst.id);
  const veg = patchesToo();
  const lod = inst.lodRef ? `<div class="stat-line"><span>LOD</span><b>${esc(inst.lodRef.def.model)} (${inst.lodRef.id})</b></div>` : '';
  return `${titleBlock(inst.id, `ID ${inst.id} <span class="tag world">Objeto do mapa</span>`)}
    <button type="button" class="btn danger block" data-act="wremove" style="margin: 8px 0 10px;"><svg><use href="#i-demolish"/></svg>${esc(veg ? t('Remover o objeto e a vegetação') : t('Remover do mapa'))}</button>
    <div class="insp-section">
      <div class="stat-line"><span>Posição</span><b>${fmt(inst.x, 3)}, ${fmt(inst.y, 3)}, ${fmt(inst.z, 3)}</b></div>
      <div class="stat-line"><span>Rotação</span><b>${deg(e.x)}, ${deg(e.y)}, ${deg(e.z)}</b></div>
      <div class="stat-line"><span>Arquivo</span><b>${esc(inst.ipl)}.ipl</b></div>
      ${fromMod ? `<div class="stat-line"><span>Mod</span><b translate="no">${esc(fromMod)}</b></div>` : ''}
      ${inst.interior ? `<div class="stat-line"><span>Interior</span><b>${inst.interior}</b></div>` : ''}
      ${lod}${patchLine(veg)}
    </div>
    ${worldGroups(inst)}
    ${worldMaterials(inst.id)}
    <button type="button" class="btn primary block" data-act="wadd" title="Cria uma cópia em cima do original, já com o gizmo de mover"><svg><use href="#i-plus"/></svg>Posicionar cópia</button>
    <button type="button" class="btn block" data-act="wconvert"><svg><use href="#i-edit"/></svg>Tornar editável</button>
    <button type="button" class="btn block" data-act="wcopy"><svg><use href="#i-copy"/></svg>Copiar código</button>
    <button type="button" class="btn block" data-act="wsimilar" title="Mostra no catálogo os modelos do mesmo TXD (a mesma família de objetos)"><svg><use href="#i-search"/></svg>Parecidos no catálogo</button>
    <button type="button" class="btn block" data-act="focus"><svg><use href="#i-focus"/></svg>Focar</button>
    ${extractButton()}
    <div class="insp-note">"Tornar editável" remove o original e coloca uma cópia no projeto. "Posicionar cópia" deixa o original e cria a cópia no mesmo lugar.</div>`;
}

// The vegetation of the ground selected together with the buildings (ui/demolish.js): it goes with them
const patchesToo = () => new Set(app.editor.vegSelection.map(v => v.triKey)).size;
const patchLine = (n) => (n ? `<div class="stat-line"><span>${esc(t('Trechos de vegetação'))}</span><b>${fmt(n, 0)}</b></div>` : '');

// The other buildings to select with this one: the ones of its model and, in Singleplayer (where the mod changes the files of the map), of its file
function worldGroups(inst) {
  if (inst.isLod) return '';
  const alike = sameModel(app.editor, inst).length, file = app.project.mode === 'sp' ? sameFile(app.editor, inst.ipl).length : 0;
  if (alike < 2 && file < 2) return '';
  return `<div class="insp-section">
      <div class="insp-label">Selecionar por grupo</div>
      ${alike > 1 ? `<button type="button" class="btn block veg-group-btn" data-act="wgrp-model"><svg><use href="#i-map"/></svg>${esc(t('Mesmo modelo no mapa todo ({0})', fmt(alike, 0)))}</button>
      <div class="pair veg-radius wgrp-near">
        <label>Raio (m)<input type="number" id="worldRadiusInput" min="1" max="6000" step="10" value="${store.get('worldGroupRadius', 100)}"></label>
        <button type="button" class="btn" data-act="wgrp-near">${esc(t('Mesmo modelo no raio'))}</button>
      </div>` : ''}
      ${file > 1 ? `<button type="button" class="btn block veg-group-btn" data-act="wgrp-file"><svg><use href="#i-map"/></svg>${esc(t('Todo o arquivo {0}.ipl ({1})', inst.ipl, fmt(file, 0)))}</button>` : ''}
    </div>`;
}

const WORLD_COPIES = 1000;                        // buildings that become objects of the project at once
function worldMultiInspector(insts) {
  const cats = countCategories(insts), left = app.editor.worldLeft.length, many = insts.length > WORLD_COPIES, off = many ? ' disabled' : '';
  const tip = many ? t('Até {0} de uma vez', fmt(WORLD_COPIES, 0)) : '';
  const models = [...new Set(insts.map(i => i.id))], veg = patchesToo();
  const sub = `${insts.length} objetos selecionados · ${models.length} modelos distintos`;
  return `<div class="insp-title">
      <div class="thumb" style="display:grid; place-items:center; background:rgba(239,68,68,0.15); border:1px solid #ef4444; border-radius:var(--radius-s); color:#ef4444;">
        <svg style="width:28px;height:28px;"><use href="#i-demolish"/></svg>
      </div>
      <div>
        <div class="insp-name">${insts.length} Objetos do mapa</div>
        <div class="insp-sub">${sub}</div>
      </div>
    </div>
    <button type="button" class="btn danger block" data-act="wremove" style="margin: 8px 0 10px;"><svg><use href="#i-demolish"/></svg>${esc(veg ? t('Remover {0} objetos e a vegetação', insts.length) : t('Remover {0} objetos', insts.length))}</button>
    <div class="insp-section">
      <div class="stat-line"><span>Total selecionado</span><b>${insts.length} objetos</b></div>
      <div class="stat-line"><span>Modelos</span><b>${models.slice(0, 8).join(', ')}${models.length > 8 ? ` +${models.length - 8}` : ''}</b></div>
      ${patchLine(veg)}
    </div>
    ${left ? `<div class="insp-section"><div class="insp-note">${esc(t('As peças do terreno ficaram fora da seleção.'))}</div>
      <button type="button" class="btn block" data-act="wground"><svg><use href="#i-map"/></svg>${esc(t('Incluir o terreno ({0})', fmt(left, 0)))}</button></div>` : ''}
    ${cats.length > 1 ? `<div class="insp-section"><div class="insp-label">${esc(t('Categorias'))}</div>
      <div class="wcats">${cats.map(([c, n]) => `<div class="wcat"><span>${esc(t(c))} <b>${fmt(n, 0)}</b></span>
        <button type="button" class="btn small" data-act="wcat-only" data-cat="${esc(c)}" title="${esc(t('Deixa selecionados só os objetos desta categoria'))}">${esc(t('Só estes'))}</button>
        <button type="button" class="btn small" data-act="wcat-out" data-cat="${esc(c)}" title="${esc(t('Tira da seleção os objetos desta categoria'))}">${esc(t('Tirar'))}</button></div>`).join('')}</div></div>` : ''}
    <button type="button" class="btn primary block" data-act="wadd" title="${esc(tip || t('Cria cópias em cima dos originais, já com o gizmo de mover'))}"${off}><svg><use href="#i-plus"/></svg>Duplicar (${insts.length})</button>
    <button type="button" class="btn block" data-act="wconvert"${tip && ` title="${esc(tip)}"`}${off}><svg><use href="#i-edit"/></svg>Tornar editáveis (${insts.length})</button>
    <button type="button" class="btn block" data-act="wcopy"><svg><use href="#i-copy"/></svg>Copiar código de todos</button>
    <button type="button" class="btn block" data-act="focus"><svg><use href="#i-focus"/></svg>Focar</button>
    ${extractButton()}
    <div class="insp-note">Segure Shift ou Ctrl e clique no mapa para selecionar múltiplos objetos. Aperte Delete para remover todos juntos.</div>`;
}

// Ground vegetation (a bush or rock, or a patch of grass: a collision triangle of a terrain model), only in Singleplayer
const VEG_SP_NOTE = 'A vegetação pertence ao triângulo de colisão do terreno e sai de todas as cópias do mesmo modelo. Ao exportar, o arquivo COL vai no mod com outra superfície nesses triângulos.';
const vegCount = (opts) => app.vegetation?.countGroupTris(opts) || 0;

function vegGroupButtons(terrainCount, colCount, model, colFile) {
  if (!terrainCount && !colCount) return '';
  return `<div class="insp-section">
      <div class="insp-label">Selecionar por grupo</div>
      ${terrainCount ? `<button type="button" class="btn block veg-group-btn" data-act="veggrp-terrain" data-model="${esc(model)}"><svg><use href="#i-map"/></svg>Selecionar todo o terreno (${terrainCount})</button>` : ''}
      ${colCount ? `<button type="button" class="btn block veg-group-btn" data-act="veggrp-col" data-col="${esc(colFile)}"><svg><use href="#i-map"/></svg>Selecionar todo o arquivo COL (${colCount})</button>` : ''}
    </div>`;
}

function vegInspector(v) {
  const isProc = v.kind === 'procobj' && v.modelId;
  const header = isProc
    ? titleBlock(v.modelId, `ID ${v.modelId} <span class="tag world">Vegetação procedural</span>`)
    : `<div class="insp-title">
        <div class="thumb veg-thumb"><svg><use href="#i-map"/></svg></div>
        <div>
          <div class="insp-name">Grama procedural</div>
          <div class="insp-sub">${esc(v.surfName)} <span class="tag world">Vegetação procedural</span></div>
        </div>
      </div>`;
  const terrainCount = vegCount({ modelName: v.modelName });
  const colCount = v.colFile ? vegCount({ colFile: v.colFile }) : 0;
  return `${header}
    <button type="button" class="btn danger block veg-remove-btn" data-act="vegremove"><svg><use href="#i-demolish"/></svg>Remover do mapa</button>
    <div class="insp-section">
      <div class="stat-line"><span>Posição</span><b>${fmt(v.x, 3)}, ${fmt(v.y, 3)}, ${fmt(v.z, 3)}</b></div>
      ${isProc ? `<div class="stat-line"><span>Rotação</span><b>${fmt(v.rx, 2)}, ${fmt(v.ry, 2)}, ${fmt(v.rz, 2)}</b></div>` : ''}
      <div class="stat-line"><span>Superfície</span><b>${esc(v.surfName)}</b></div>
      <div class="stat-line"><span>Terreno</span><b>${esc(v.modelName)}</b></div>
      <div class="stat-line"><span>Arquivo COL</span><b>${esc(v.colFile || '')}</b></div>
    </div>
    ${vegGroupButtons(terrainCount > 1 ? terrainCount : 0, colCount > terrainCount ? colCount : 0, v.modelName, v.colFile)}
    <div class="insp-section">
      <div class="insp-label">Limpar vegetação na área</div>
      <div class="pair veg-radius">
        <label>Raio (m)<input type="number" id="vegRadiusInput" min="1" max="200" step="1" value="${store.get('vegClearRadius', 15)}"></label>
        <button type="button" class="btn danger" data-act="vegradius"><svg><use href="#i-demolish"/></svg>Limpar raio</button>
      </div>
    </div>
    ${isProc ? '<button type="button" class="btn primary block" data-act="vegadd" title="Cria uma cópia em cima do original, já com o gizmo de mover"><svg><use href="#i-plus"/></svg>Posicionar cópia</button>' : ''}
    ${isProc ? '<button type="button" class="btn block" data-act="vegconvert"><svg><use href="#i-edit"/></svg>Tornar editável</button>' : ''}
    <button type="button" class="btn block" data-act="focus"><svg><use href="#i-focus"/></svg>Focar</button>
    <div class="insp-note">${VEG_SP_NOTE}</div>`;
}

function vegMultiInspector(list) {
  const tris = new Set(list.map(v => v.triKey));
  const procs = list.filter(v => v.kind === 'procobj' && v.modelId);
  const terrains = [...new Set(list.map(v => v.modelName).filter(Boolean))];
  const colFiles = [...new Set(list.map(v => v.colFile).filter(Boolean))];
  const surfs = [...new Set(list.map(v => v.surfName))];
  const first = list[0];
  const terrainCount = terrains.length === 1 ? vegCount({ modelName: terrains[0] }) : 0;
  const colCount = colFiles.length === 1 ? vegCount({ colFile: colFiles[0] }) : 0;
  return `<div class="insp-title">
      <div class="thumb veg-thumb removed"><svg><use href="#i-demolish"/></svg></div>
      <div>
        <div class="insp-name">${plural(tris.size, 'trecho de vegetação', 'trechos de vegetação')}</div>
        <div class="insp-sub">${esc(surfs.slice(0, 3).join(', '))}${surfs.length > 3 ? ` +${surfs.length - 3}` : ''}</div>
      </div>
    </div>
    <button type="button" class="btn danger block veg-remove-btn" data-act="vegremove"><svg><use href="#i-demolish"/></svg>Remover vegetação (${tris.size})</button>
    <div class="insp-section">
      <div class="stat-line"><span>Trechos selecionados</span><b>${tris.size}</b></div>
      <div class="stat-line"><span>Terreno</span><b>${esc(terrains.slice(0, 3).join(', '))}${terrains.length > 3 ? ` +${terrains.length - 3}` : ''}</b></div>
      <div class="stat-line"><span>Arquivo COL</span><b>${esc(colFiles.slice(0, 2).join(', '))}${colFiles.length > 2 ? ` +${colFiles.length - 2}` : ''}</b></div>
      <div class="stat-line"><span>Superfície</span><b>${esc(surfs.slice(0, 4).join(', '))}</b></div>
    </div>
    ${vegGroupButtons(terrainCount > tris.size ? terrainCount : 0, colCount > tris.size ? colCount : 0, first.modelName, first.colFile)}
    ${procs.length ? `<button type="button" class="btn primary block" data-act="vegadd" title="Cria cópias em cima dos originais, já com o gizmo de mover"><svg><use href="#i-plus"/></svg>Duplicar (${procs.length})</button>` : ''}
    ${procs.length ? `<button type="button" class="btn block" data-act="vegconvert"><svg><use href="#i-edit"/></svg>Tornar editáveis (${procs.length})</button>` : ''}
    <button type="button" class="btn block" data-act="focus"><svg><use href="#i-focus"/></svg>Focar</button>
    <div class="insp-note">${VEG_SP_NOTE}</div>`;
}

function bindCommon() {
  $$('#inspector [data-act]').forEach(b => b.onclick = () => {
    const a = b.dataset.act, ed = app.editor;
    if (a === 'resetRot') { ed.resetRotationSelection(); toast('Rotação resetada para 0°'); }
    else if (a === 'ground') { if (ed.dropToGround() === false) toast('Não achei uma superfície embaixo', 'warn'); }
    else if (a === 'dup') ed.duplicateSelection();
    else if (a === 'focus') ed.focusSelection();
    else if (a === 'del') ed.deleteSelection();
    else if (a === 'similar') { const o = ed.selectedObjects()[0]?.item; if (!o || !showSimilarInCatalog(o.model)) toast('Esse modelo não tem um TXD conhecido', 'warn'); }
  });
  bindEditTools();
  $$('#inspector [data-scope]').forEach(b => b.onclick = () => {
    if (b.dataset.scope === 'all') app.editor.selectAll(true);
  });
}

function bindSpeedControls() {
  $$('#inspector [data-speed]').forEach(inp => {
    // While typing: only uses the value if it is already within the limit; on leaving the field it applies the limit
    const apply = (fix) => {
      const raw = parseFloat(String(inp.value).replace(',', '.'));
      if (!fix && (!Number.isFinite(raw) || clampTransformSpeed(raw) !== raw)) return;
      app.editor.setTransformSpeed({ [inp.dataset.speed]: raw });
      store.set('transformSpeed', app.editor.transformSpeed);
      if (fix) inp.value = speedText(app.editor.transformSpeed[inp.dataset.speed]);
    };
    inp.addEventListener('input', () => apply(false));
    inp.addEventListener('change', () => apply(true));
  });
  // The arrows: each click changes the speed by 0.1, within the limits
  $$('#inspector [data-speed-step]').forEach(btn => btn.addEventListener('click', () => {
    const type = btn.dataset.speedStep, dir = parseInt(btn.dataset.stepDir, 10) || 1;
    const cur = app.editor.transformSpeed?.[type] ?? 1;
    const next = Math.round((cur + dir * 0.1) * 1000) / 1000;
    app.editor.setTransformSpeed({ [type]: Math.min(TRANSFORM_SPEED.max, Math.max(TRANSFORM_SPEED.min, next)) });

    store.set('transformSpeed', app.editor.transformSpeed);
    const inp = $(`#inspector [data-speed="${type}"]`);
    if (inp) inp.value = speedText(app.editor.transformSpeed[type]);
  }));
}



function bindStringFields(uid) {
  $$('#inspector [data-field-str]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.fieldStr;
      const val = inp.value.trim();
      (app.editor.findProjectOf(uid) || app.project).updateItems(`Editar ${field}`, [uid], (o) => { o[field] = val; });
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });
}

// A field of one item. A rotation field (rx, ry, rz) turns the item around the turning point chosen in the bar
// (centre, base or a picked point), so its place may move too; the other fields only take the value
const ROT_FIELDS = new Set(['rx', 'ry', 'rz']);
function setItemField(uid, o, field, v) {
  if (ROT_FIELDS.has(field)) app.editor.turnItemTo(o, app.editor.kindOf(uid), { [field]: v }, app.editor.turningPoint());
  else {
    o[field] = v;
    if (o.attach?.to && ['x', 'y', 'z'].includes(field)) app.editor.attachFromItem(o);
  }
}

// The button beside a rotation field that makes the item face the other way: it adds 180° (0 becomes 180, 180 becomes
// 360) and the next click on the same field of the same items takes the 180° away again
const invertBtn = (field, title = 'Virar para o lado contrário: soma 180°, o clique seguinte tira 180°') => `<button type="button" class="vec-invert-btn" data-rot-invert="${field}" title="${title}" aria-label="Virar para o lado contrário">±</button>`;

// Which field and items the last turn was on, and the angles it left, so the next click can turn them back
let lastFlip = null;

// The flip buttons: one item turns around the turning point chosen in the bar, like its fields; with several items
// each one turns where it is (each has its own angle, so they cannot turn together around one point). One undo step.
function bindRotInvert(uids) {
  $$('#inspector [data-rot-invert]').forEach(btn => btn.addEventListener('click', () => {
    const field = btn.dataset.rotInvert;
    const ed = app.editor;
    const list = uids.map(u => ({ uid: u, p: ed.findProjectOf(u) })).filter(s => s.p?.find(s.uid));
    const kindOk = (u) => field === 'rz' || !['vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds'].includes(ed.kindOf(u));
    const todo = list.filter(s => kindOk(s.uid));
    if (!todo.length) return;
    const key = field + '|' + todo.map(s => s.uid).join(',');
    const angle = (s) => +s.p.find(s.uid)[field] || 0;
    const back = lastFlip?.key === key && todo.every(s => Math.abs(angle(s) - lastFlip.left.get(s.uid)) < 1e-3);
    const pivot = list.length === 1 ? ed.turningPoint() : null;
    const before = todo.map(s => s.p.snapshot(s.uid));
    for (const s of todo) ed.turnItemTo(s.p.find(s.uid), ed.kindOf(s.uid), { [field]: angle(s) + (back ? -180 : 180) }, pivot);
    lastFlip = back ? null : { key, left: new Map(todo.map(s => [s.uid, angle(s)])) };
    ed.syncAll();
    ed.recordSnaps(`Virar ${field}`, before);
    updateValues();
  }));
}

function bindVecArrows(targetUids, project, isMulti = false) {
  const uids = Array.isArray(targetUids) ? targetUids : [targetUids];
  bindRotInvert(uids);
  $$('#inspector [data-step-field]').forEach(btn => {
    const field = btn.dataset.stepField;
    const dir = parseInt(btn.dataset.stepDir, 10) || 1;
    const baseStep = parseFloat(btn.dataset.stepBase) || 0.1;
    const isRot = field.startsWith('r');

    let timer = null;
    let initialTimer = null;
    let before = null;

    const doStep = (e) => {
      const spObj = app.editor.transformSpeed || { move: 1.0, rotate: 1.0 };
      const speed = isRot ? (spObj.rotate ?? 1.0) : (spObj.move ?? 1.0);
      let mult = 1.0;
      if (e?.shiftKey) mult = 0.1;
      else if (e?.ctrlKey || e?.metaKey) mult = 5.0;
      const delta = dir * baseStep * speed * mult;

      for (const uid of uids) {
        const o = (app.editor.findProjectOf(uid) || project).find(uid);
        if (!o) continue;
        let cur = o[field] ?? 0;
        let next = cur + delta;
        if (isRot) {
          next = Math.round(next * 10000) / 10000;        // (with the speed low the step is far below 0.1)
          if (Math.abs(next) > 360) next %= 360;          // keeps the sign: below 0 goes on to -1, -2...
        } else {
          next = Math.round(next * 10000) / 10000;
        }
        if (!isRot || uids.length === 1) setItemField(uid, o, field, next);
        else app.editor.turnItemTo(o, app.editor.kindOf(uid), { [field]: next });
      }
      app.editor.syncAll();
      updateValues();
    };

    const stop = () => {
      if (initialTimer) { clearTimeout(initialTimer); initialTimer = null; }
      if (timer) { clearInterval(timer); timer = null; }
      if (before) {
        app.editor.recordSnaps(`Editar ${field}`, before);
        before = null;
      }
      if (isRot) app.editor.holdTurningPoint(false);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      before = uids.map(u => (app.editor.findProjectOf(u) || project).snapshot(u)).filter(Boolean);
      if (isRot) app.editor.holdTurningPoint(true);           // the same turning point while the arrow is held
      doStep(e);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
      initialTimer = setTimeout(() => {
        timer = setInterval(() => doStep(e), 80);
      }, 300);
    });
  });
}

function bindItem(item) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(item.uid);
  const uid = item.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindVecArrows(uid, project);

  $$('#inspector [data-scope]').forEach(b => b.onclick = () => {
    if (b.dataset.scope === 'all') app.editor.selectAll(true);
  });

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let v = parseFloat(inp.value);
      if (!Number.isFinite(v)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (['interior', 'world', 'color1', 'color2', 'respawn', 'skin'].includes(field)) v = Math.trunc(v);
      project.updateItems(`Editar ${field}`, [uid], (o) => setItemField(uid, o, field, v));
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    const isRot = ROT_FIELDS.has(field);
    const release = () => { if (isRot) app.editor.holdTurningPoint(false); };
    sp.addEventListener('pointerdown', () => { before = [project.snapshot(uid)]; if (isRot) app.editor.holdTurningPoint(true); }, { capture: true });
    sp.addEventListener('pointercancel', release);
    const speed = isRot ? (app.editor.transformSpeed?.rotate || 1.0) : (app.editor.transformSpeed?.move || 1.0);
    bindScrub(sp, {
      step: (isRot ? 0.5 : 0.02) * speed,
      get: () => project.find(uid)?.[field] || 0,
      set: (v) => { const o = project.find(uid); if (!o) return; setItemField(uid, o, field, v); app.editor.syncAll(); updateValues(); },
      done: () => { release(); if (before) project.record(`Editar ${field}`, before, [project.snapshot(uid)]); before = null; },
    });
  });

  bindIdSection('objects', uid, project);

  // The movement (a route of stops) and the gate
  bindMove(uid, renderInspector);
  bindGate(uid, renderInspector);

  // AttachObjectToVehicle / AttachObjectToObject binding
  const chkAttach = $('#chkAttach');
  if (chkAttach) {
    chkAttach.onchange = () => {
      const hasChildren = (project.objects || []).some(x => x.attach && x.attach.to === uid);
      if (hasChildren && chkAttach.checked) {
        toast('Este objeto possui outros objetos acoplados nele e não pode ser acoplado!', 'warn');
        chkAttach.checked = false;
        renderInspector();
        return;
      }
      project.updateItems('Alterar Attach', [uid], (o) => {
        if (chkAttach.checked) {
          app.editor.stopMoveObject(uid);
          o.move = null;
          o.gate = null;
          const otherObjs = (project.objects || []).filter(x => canTakeObject(x, uid, project));
          const availVehs = (project.vehicles || []).filter(v => canTakeVehicle(v, uid, project));

          let bestCand = null;
          let bestDist = Infinity;
          let bestType = 'object';

          for (const cand of otherObjs) {
            const d = Math.hypot(cand.x - o.x, cand.y - o.y, cand.z - o.z);
            if (d < bestDist) {
              bestDist = d;
              bestCand = cand;
              bestType = 'object';
            }
          }
          for (const cand of availVehs) {
            const d = Math.hypot(cand.x - o.x, cand.y - o.y, cand.z - o.z);
            if (d < bestDist) {
              bestDist = d;
              bestCand = cand;
              bestType = 'vehicle';
            }
          }

          if (bestCand) {
            const rel = app.editor.calculateRelativeAttachOffset(uid, bestCand.uid);
            o.attach = {
              type: bestType,
              to: bestCand.uid,
              ox: rel ? rel.ox : 0,
              oy: rel ? rel.oy : 0,
              oz: rel ? rel.oz : 0,
              rx: rel ? rel.rx : 0,
              ry: rel ? rel.ry : 0,
              rz: rel ? rel.rz : 0,
              syncRot: 1,
            };
          } else {
            toast('Nenhum outro objeto ou veículo disponível para acoplar.', 'warn');
            chkAttach.checked = false;
            o.attach = null;
          }
        } else {
          o.attach = null;
        }
      });
      app.editor.updateAttachedChildren();
      renderInspector();
    };
  }

  const selAttachType = $('#selAttachType');
  if (selAttachType) {
    selAttachType.onchange = () => {
      const nextType = selAttachType.value === 'vehicle' ? 'vehicle' : 'object';
      const cur = project.find(uid);
      if (!cur || !cur.attach) return;

      let bestCand = null;
      let bestDist = Infinity;
      if (nextType === 'vehicle') {
        const availVehs = (project.vehicles || []).filter(v => canTakeVehicle(v, uid, project));
        for (const cand of availVehs) {
          const d = Math.hypot(cand.x - cur.x, cand.y - cur.y, cand.z - cur.z);
          if (d < bestDist) {
            bestDist = d;
            bestCand = cand;
          }
        }
      } else {
        const otherObjs = (project.objects || []).filter(x => canTakeObject(x, uid, project));  // (not what is attached to this one: they would go round)
        for (const cand of otherObjs) {
          const d = Math.hypot(cand.x - cur.x, cand.y - cur.y, cand.z - cur.z);
          if (d < bestDist) {
            bestDist = d;
            bestCand = cand;
          }
        }
      }

      if (!bestCand) {
        toast(nextType === 'vehicle' ? 'Nenhum veículo disponível para acoplar.' : 'Nenhum objeto disponível para acoplar.', 'warn');
        renderInspector();
        return;
      }

      const rel = app.editor.calculateRelativeAttachOffset(uid, bestCand.uid);
      project.updateItems('Alterar Tipo Attach', [uid], (o) => {
        if (!o.attach) return;
        o.attach.type = nextType;
        o.attach.to = bestCand.uid;
        if (rel) {
          o.attach.ox = rel.ox;
          o.attach.oy = rel.oy;
          o.attach.oz = rel.oz;
          o.attach.rx = rel.rx;
          o.attach.ry = rel.ry;
          o.attach.rz = rel.rz;
        }
      });
      app.editor.updateAttachedChildren();
      renderInspector();
    };
  }

  const selParent = $('#selAttachParent');
  if (selParent) {
    selParent.onchange = () => {
      const targetUid = selParent.value;
      const cur = project.find(uid);
      if (!cur || !cur.attach || !targetUid) return;
      const isVeh = cur.attach.type === 'vehicle' || (project.vehicles || []).some(v => v.uid === targetUid);
      if (isVeh) {
        const cnt = getVehicleAttachedObjects(targetUid, project).filter(x => x.uid !== uid).length;
        if (cnt >= attachLimit(project)) {
          toast(`Este veículo já atingiu o limite máximo de ${attachLimit(project)} objetos acoplados!`, 'warn');
          renderInspector();
          return;
        }
      }
      const rel = app.editor.calculateRelativeAttachOffset(uid, targetUid);
      project.updateItems('Alterar Alvo do Acoplamento', [uid], (o) => {
        if (!o.attach) return;
        o.attach.type = isVeh ? 'vehicle' : 'object';
        o.attach.to = targetUid;
        if (rel) {
          o.attach.ox = rel.ox;
          o.attach.oy = rel.oy;
          o.attach.oz = rel.oz;
          o.attach.rx = rel.rx;
          o.attach.ry = rel.ry;
          o.attach.rz = rel.rz;
        }
      });
      app.editor.updateAttachedChildren();
      renderInspector();
    };
  }

  $$('#inspector [data-attach]').forEach(inp => {
    inp.addEventListener('change', () => {
      const f = inp.dataset.attach;
      const v = parseFloat(inp.value);
      if (!Number.isFinite(v)) return;
      project.updateItems(`Editar Attach ${f}`, [uid], (o) => {
        if (!o.attach) return;
        o.attach[f] = v;
      });
      app.editor.updateAttachedChildren();
    });
  });

  const chkSyncRot = $('#chkSyncRot');
  if (chkSyncRot) {
    chkSyncRot.onchange = () => {
      project.updateItems('Alterar SyncRotation', [uid], (o) => {
        if (!o.attach) return;
        o.attach.syncRot = chkSyncRot.checked ? 1 : 0;
      });
      app.editor.updateAttachedChildren();
    };
  }

  $$('#inspector [data-attach-act]').forEach(btn => {
    btn.onclick = () => {
      const act = btn.dataset.attachAct;
      if (act === 'calc') {
        const cur = project.find(uid);
        if (cur && cur.attach && cur.attach.to) {
          const rel = app.editor.calculateRelativeAttachOffset(uid, cur.attach.to);
          if (rel) {
            project.updateItems('Calcular Offsets Attach', [uid], (o) => {
              Object.assign(o.attach, rel);
            });
            app.editor.updateAttachedChildren();
            toast('Offsets calculados com sucesso da posição 3D atual');
            renderInspector();
          } else {
            toast('Não foi possível calcular os offsets do alvo', 'warn');
          }
        } else {
          toast('Selecione primeiro um veículo ou objeto alvo', 'warn');
        }
      } else if (act === 'detach') {
        project.updateItems('Desacoplar Objeto', [uid], (o) => { o.attach = null; });
        app.editor.updateAttachedChildren();
        toast('Objeto desacoplado');
        renderInspector();
      }
    };
  });
}

function bindVehicle(v) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(v.uid);
  const uid = v.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindVecArrows(uid, project);
  bindIdSection('vehicles', uid, project);

  for (const [id, key] of [['#chkVehIndestructible', 'indestructible'], ['#chkVehNpcLock', 'npcLock']]) {
    const el = $(id);
    if (el) el.onchange = () => project.updateItems('Alterar proteção do veículo', [uid], (o) => { o[key] = el.checked; });
  }

  const spRespawn = $('#vehSpRespawn');
  if (spRespawn) spRespawn.onchange = () => project.updateItems('Alterar o reaparecimento do veículo', [uid], (o) => { o.spRespawn = Math.max(1, Math.min(3600, Math.round(parseFloat(spRespawn.value) || 30))); });

  const btnC1 = $('#btnVehColor1');
  if (btnC1) {
    btnC1.onclick = () => {
      openVehicleColorPicker(btnC1, {
        value: v.color1,
        max: app.project.mode === 'sp' ? 126 : 255,
        onSelect: (cid) => {
          project.updateItems('Alterar Cor 1', [uid], (o) => { o.color1 = cid; });
          app.editor.syncAll();
          renderInspector();
        }
      });
    };
  }
  const btnC2 = $('#btnVehColor2');
  if (btnC2) {
    btnC2.onclick = () => {
      openVehicleColorPicker(btnC2, {
        value: v.color2,
        max: app.project.mode === 'sp' ? 126 : 255,
        onSelect: (cid) => {
          project.updateItems('Alterar Cor 2', [uid], (o) => { o.color2 = cid; });
          app.editor.syncAll();
          renderInspector();
        }
      });
    };
  }

  $$('#inspector [data-scope]').forEach(b => b.onclick = () => {
    if (b.dataset.scope === 'all') app.editor.selectAll(true);
  });

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (['color1', 'color2', 'respawn'].includes(field)) val = Math.trunc(val);
      project.updateItems(`Editar ${field}`, [uid], (o) => setItemField(uid, o, field, val));
      app.editor.syncAll();
      renderInspector();
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    sp.addEventListener('pointerdown', () => { before = [project.snapshot(uid)]; }, { capture: true });
    const isRot = field.startsWith('r');
    const speed = isRot ? (app.editor.transformSpeed?.rotate || 1.0) : (app.editor.transformSpeed?.move || 1.0);
    bindScrub(sp, {
      step: (isRot ? 0.5 : 0.02) * speed,
      get: () => project.find(uid)?.[field] || 0,
      set: (val) => { const o = project.find(uid); if (!o) return; o[field] = val; app.editor.syncAll(); updateValues(); },
      done: () => { if (before) project.record(`Editar ${field}`, before, [project.snapshot(uid)]); before = null; },
    });
  });

  const selPaintjob = $('#vehPaintjob');
  if (selPaintjob) {
    selPaintjob.onchange = () => {
      const pj = parseInt(selPaintjob.value, 10);
      project.updateItems('Mudar Paintjob', [uid], (o) => { o.paintjob = pj; });
      app.editor.syncAll();
      updateVehCode(project.find(uid));
    };
  }

  // Multi-selection bind for tuning components
  $$('#inspector [data-veh-comp-toggle]').forEach(chk => {
    chk.onchange = () => {
      const scrollParent = $('#sidebarRight');
      const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;
      const modGroups = $('#inspector .veh-mod-groups');
      const prevGroupScrollTop = modGroups ? modGroups.scrollTop : 0;

      const cid = parseInt(chk.dataset.vehCompToggle, 10);
      const typeId = parseInt(chk.dataset.vehCompType, 10);
      const isChecked = chk.checked;
      const compInfo = VEHICLE_COMPONENTS[cid];

      project.updateItems(isChecked ? 'Instalar Componente' : 'Remover Componente', [uid], (o) => {
        if (!o.components) o.components = [];
        if (isChecked) {
          // Unchecks any other component of the same group / slot (mutually exclusive per slot)
          o.components = o.components.filter(existingId => {
            const ec = VEHICLE_COMPONENTS[existingId];
            return !ec || ec.type !== typeId;
          });
          if (!o.components.includes(cid)) o.components.push(cid);
        } else {
          o.components = o.components.filter(existingId => existingId !== cid);
        }
      });
      app.editor.syncAll();
      toast(isChecked ? `Componente #${cid} (${compInfo?.name || 'Tuning'}) instalado` : `Componente #${cid} removido`, 'ok');
      renderInspector();
      if (scrollParent) scrollParent.scrollTop = prevScrollTop;
      const newModGroups = $('#inspector .veh-mod-groups');
      if (newModGroups) newModGroups.scrollTop = prevGroupScrollTop;
    };
  });

  // Bind AttachObjectToVehicle actions from vehicle inspector
  const selAttachObj = $('#selAttachObjToVeh');
  if (selAttachObj) {
    selAttachObj.onchange = () => {
      const objUid = selAttachObj.value;
      if (!objUid) return;
      const currentAttached = getVehicleAttachedObjects(uid, project);
      if (currentAttached.length >= attachLimit(project)) {
        toast(`Limite máximo de ${attachLimit(project)} objetos por veículo atingido!`, 'warn');
        return;
      }
      const rel = app.editor.calculateRelativeAttachOffset(objUid, uid);
      app.editor.stopMoveObject(objUid);
      project.updateItems('Acoplar Objeto ao Veículo', [objUid], (o) => {
        o.move = null;                                     // (an attached object does not move nor open on its own)
        o.gate = null;
        o.attach = {
          type: 'vehicle',
          to: uid,
          ox: rel ? rel.ox : 0,
          oy: rel ? rel.oy : 0,
          oz: rel ? rel.oz : 0,
          rx: rel ? rel.rx : 0,
          ry: rel ? rel.ry : 0,
          rz: rel ? rel.rz : 0,
          syncRot: 1,
        };
      });
      app.editor.updateAttachedChildren();
      toast('Objeto acoplado ao veículo!');
      renderInspector();
    };
  }

  $$('#inspector [data-sel-attached]').forEach(el => {
    el.onclick = () => {
      const objUid = el.dataset.selAttached;
      if (objUid) {
        app.editor.select([objUid]);
      }
    };
  });

  $$('#inspector [data-detach-obj]').forEach(btn => {
    btn.onclick = () => {
      const objUid = btn.dataset.detachObj;
      if (!objUid) return;
      project.updateItems('Desacoplar Objeto do Veículo', [objUid], (o) => {
        o.attach = null;
      });
      app.editor.updateAttachedChildren();
      toast('Objeto desacoplado do veículo');
      renderInspector();
    };
  });

  updateVehCode(v);
}

function updateVehCode(v) {
  const code = $('#vehCode');
  if (!code || !v) return;
  const lines = [
    // the line the export writes (a carriage alone: the note that takes its place)
    carriageAlone(v) ? carriageNote(v) : `new vehicleid = ${vehicleLine(v, EXPORT_DEFAULTS, { x: 0, y: 0, z: 0 })}`
  ];
  if (v.paintjob !== undefined && v.paintjob >= 0) lines.push(`ChangeVehiclePaintjob(vehicleid, ${v.paintjob});`);
  for (const c of (v.components || [])) {
    const cInfo = VEHICLE_COMPONENTS[c];
    const cComment = cInfo?.name ? `;//${cInfo.name}` : ';';
    lines.push(`AddVehicleComponent(vehicleid, ${c})${cComment}`);
  }
  const attached = getVehicleAttachedObjects(v.uid).slice(0, MAX_VEHICLE_ATTACHED_OBJECTS);
  attached.forEach((o, i) => {
    const a = o.attach;
    lines.push(`new obj_${i + 1} = CreateObject(${o.model}, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);`);
    lines.push(`AttachObjectToVehicle(obj_${i + 1}, vehicleid, ${a.ox.toFixed(4)}, ${a.oy.toFixed(4)}, ${a.oz.toFixed(4)}, ${a.rx.toFixed(4)}, ${a.ry.toFixed(4)}, ${a.rz.toFixed(4)});`);
  });
  code.textContent = lines.join('\n');
  const btn = $('#inspector [data-vehcopy]');
  if (btn) btn.onclick = async () => { await copyText(code.textContent); toast('Código Pawn copiado'); };
}

export function changeActorSkin(uid, newSkinId) {
  const skinId = Math.max(0, Math.min(311, parseInt(newSkinId, 10) || 0));
  const project = app.editor.findProjectOf(uid) || app.project;
  if (project.find(uid)) changeId('actors', uid, project, skinId);
}

function bindActor(a) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(a.uid);
  const uid = a.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindVecArrows(uid, project);
  bindIdSection('actors', uid, project);

  $$('#inspector [data-scope]').forEach(b => b.onclick = () => {
    if (b.dataset.scope === 'all') app.editor.selectAll(true);
  });

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (field === 'skin') {
        changeActorSkin(uid, Math.trunc(val));
        return;
      }
      if (['world'].includes(field)) val = Math.trunc(val);
      project.updateItems(`Editar ${field}`, [uid], (o) => setItemField(uid, o, field, val));
      app.editor.syncAll();
      renderInspector();
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    sp.addEventListener('pointerdown', () => { before = [project.snapshot(uid)]; }, { capture: true });
    const isRot = field.startsWith('r');
    const speed = isRot ? (app.editor.transformSpeed?.rotate || 1.0) : (app.editor.transformSpeed?.move || 1.0);
    bindScrub(sp, {
      step: (isRot ? 0.5 : 0.02) * speed,
      get: () => project.find(uid)?.[field] || 0,
      set: (val) => { const o = project.find(uid); if (!o) return; o[field] = val; app.editor.syncAll(); updateValues(); },
      done: () => { if (before) project.record(`Editar ${field}`, before, [project.snapshot(uid)]); before = null; },
    });
  });

  const selSkin = $('#selPopularSkin');
  if (selSkin) {
    selSkin.onchange = () => {
      const skinId = parseInt(selSkin.value, 10);
      if (!Number.isFinite(skinId)) return;
      changeActorSkin(uid, skinId);
    };
  }

  const btnOpenSkin = $('#btnOpenSkinPicker');
  if (btnOpenSkin) {
    btnOpenSkin.onclick = () => {
      openSkinPicker({
        currentSkin: a.skin ?? 0,
        onSelect: (newSkinId) => {
          changeActorSkin(uid, newSkinId);
          toast(`Skin alterada para ID ${newSkinId}!`, 'ok');
        }
      });
    };
  }

  const thumbImg = $('#inspector .insp-title img');
  if (thumbImg) {
    thumbImg.style.cursor = 'pointer';
    thumbImg.title = 'Clique para escolher a skin deste actor';
    thumbImg.onclick = () => btnOpenSkin?.click();
  }

  bindNpc(a, project, renderInspector);

  const chkInv = $('#chkInvulnerable');
  if (chkInv) {
    chkInv.onchange = () => {
      project.updateItems('Alterar Invulnerabilidade', [uid], (o) => { o.invulnerable = chkInv.checked; });
      updateActorCode(project.find(uid));
      if (app.project?.mode === 'sp') renderInspector();
    };
  }

  const chkAnim = $('#chkActorAnim');
  if (chkAnim) {
    chkAnim.onchange = () => {
      project.updateItems('Alterar Animação Actor', [uid], (o) => {
        if (chkAnim.checked) {
          o.anim = { lib: 'PED', name: 'IDLE_chat', delta: 4.1, loop: 1, lockx: 0, locky: 0, freeze: 0, time: 0 };
        } else {
          o.anim = null;
        }
      });
      app.editor.syncAll();
      renderInspector();
    };
  }

  const btnAnimPicker = $('#btnOpenAnimPicker');
  if (btnAnimPicker) {
    btnAnimPicker.onclick = () => {
      openAnimPicker((selected) => {
        if (selected) {
          project.updateItems('Alterar Animação Actor', [uid], (o) => {
            o.anim = {
              lib: selected.lib,
              name: selected.name,
              label: selected.label || selected.name,
              delta: selected.delta || 4.1,
              loop: selected.loop ?? 1,
              freeze: selected.freeze ?? 0,
              lockx: selected.lockx ?? 0,
              locky: selected.locky ?? 0,
              time: selected.time ?? 0
            };
          });
          toast(`Animação: ${selected.label || selected.name} (${selected.lib}/${selected.name})`, 'ok', 3000);
        } else {
          project.updateItems('Remover Animação Actor', [uid], (o) => {
            o.anim = null;
          });
        }
        app.editor.syncAll();
        renderInspector();
      }, a.anim);
    };
  }

  const btnClearAnimInline = $('#btnClearAnimInline');
  if (btnClearAnimInline) {
    btnClearAnimInline.onclick = () => {
      project.updateItems('Remover Animação Actor', [uid], (o) => {
        o.anim = null;
      });
      app.editor.syncAll();
      renderInspector();
      toast('Animação removida do actor.', 'info', 2500);
    };
  }

  const bindAnimProp = (id, prop, isCheck = false, isFloat = false) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('change', () => {
      project.updateItems(`Editar ${prop}`, [uid], (o) => {
        if (!o.anim) return;
        if (isCheck) o.anim[prop] = el.checked ? 1 : 0;
        else if (isFloat) o.anim[prop] = parseFloat(el.value) || 0;
        else o.anim[prop] = el.value.trim();
      });
      updateActorCode(project.find(uid));
    });
  };
  bindAnimProp('#animLib', 'lib');
  bindAnimProp('#animName', 'name');
  bindAnimProp('#animDelta', 'delta', false, true);
  bindAnimProp('#animTime', 'time', false, true);
  bindAnimProp('#animLoop', 'loop', true);
  bindAnimProp('#animFreeze', 'freeze', true);
  bindAnimProp('#animLockX', 'lockx', true);
  bindAnimProp('#animLockY', 'locky', true);

  updateActorCode(a);
}

function updateActorCode(a) {
  const code = $('#actorCode');
  if (!code || !a) return;
  const lines = [
    `new actorid = CreateActor(${a.skin ?? 0}, ${a.x.toFixed(4)}, ${a.y.toFixed(4)}, ${a.z.toFixed(4)}, ${a.rz.toFixed(4)});`
  ];
  if (a.world !== undefined && a.world !== -1) lines.push(`SetActorVirtualWorld(actorid, ${a.world});`);
  if (a.invulnerable) lines.push('SetActorInvulnerable(actorid, 1);');
  if (a.health !== undefined && a.health !== 100) lines.push(`SetActorHealth(actorid, ${a.health.toFixed(1)});`);
  if (a.anim) {
    lines.push(`ApplyActorAnimation(actorid, "${a.anim.lib}", "${a.anim.name}", ${fmt(a.anim.delta || 4.1, 1)}, ${a.anim.loop ?? 1}, ${a.anim.lockx ?? 0}, ${a.anim.locky ?? 0}, ${a.anim.freeze ?? 0}, ${a.anim.time ?? 0});`);
  }
  code.textContent = lines.join('\n');
  const btn = $('#inspector [data-actorcopy]');
  if (btn) btn.onclick = async () => { await copyText(code.textContent); toast('Código Pawn copiado'); };
}

function bindMulti(items) {
  bindCommon();
  bindSpeedControls();
  const project = app.project;
  bindVecArrows(items.map(x => x.item.uid), project, true);
  const isAll = !!app.editor.wholeProject;

  $$('#inspector [data-scope]').forEach(b => b.onclick = () => {
    if (b.dataset.scope === 'all') app.editor.selectAll(true);
    else if (items.length > 1) app.editor.select([items[0].uid]);
  });

  const getCenter = () => {
    const cur = { x: 0, y: 0, z: 0 };
    for (const s of items) { cur.x += s.item.x; cur.y += s.item.y; cur.z += s.item.z; }
    cur.x = round(cur.x / items.length, 3);
    cur.y = round(cur.y / items.length, 3);
    cur.z = round(cur.z / items.length, 3);
    return cur;
  };

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      const newV = parseFloat(inp.value);
      if (!Number.isFinite(newV)) { inp.value = fmt(getCenter()[field]); return; }
      const oldCenter = getCenter();
      const delta = round(newV - oldCenter[field], 4);
      if (Math.abs(delta) < 1e-6) return;
      const before = items.map(s => s.project.snapshot(s.uid));
      for (const s of items) {
        s.item[field] = round(s.item[field] + delta);
        app.editor.keepAttached(s.item);
        const node = app.editor.nodes.get(s.uid);
        if (node) { node.position[field] = s.item[field]; node.updateMatrixWorld(true); }
      }
      app.editor.refreshSelectionBoxes();
      app.editor.attachGizmo();
      app.editor.recordSnaps(isAll ? 'Mover todo o projeto' : `Mover ${items.length} itens`, before);
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    let startCenter = 0;
    let startPositions = new Map();
    sp.addEventListener('pointerdown', () => {
      before = items.map(s => s.project.snapshot(s.uid));
      startCenter = getCenter()[field];
      startPositions = new Map(items.map(s => [s.uid, s.item[field]]));
    }, { capture: true });

    bindScrub(sp, {
      step: 0.02 * (app.editor.transformSpeed?.move || 1.0),
      get: () => getCenter()[field],
      set: (v) => {
        const delta = v - startCenter;
        for (const s of items) {
          s.item[field] = round(startPositions.get(s.uid) + delta);
          app.editor.keepAttached(s.item);
          const node = app.editor.nodes.get(s.uid);
          if (node) { node.position[field] = s.item[field]; node.updateMatrixWorld(true); }
        }
        app.editor.refreshSelectionBoxes();
        app.editor.attachGizmo();
        updateValues();
      },
      done: () => {
        if (before) {
          app.editor.recordSnaps(isAll ? 'Mover todo o projeto' : `Mover ${items.length} itens`, before);
          before = null;
        }
      },
    });
  });

  // Joint rotation of multiple objects locked to the same axis
  $$('#inspector [data-multi-rot]').forEach(inp => {
    inp.addEventListener('change', () => {
      const axis = inp.dataset.multiRot;
      const deg = parseFloat(inp.value);
      if (!Number.isFinite(deg) || Math.abs(deg) < 1e-4) return;
      const rx = axis === 'x' ? deg : 0;
      const ry = axis === 'y' ? deg : 0;
      const rz = axis === 'z' ? deg : 0;
      app.editor.rotateSelectionTogether(rx, ry, rz);
      inp.value = '0';
      toast(`Conjunto girado ${deg}° em ${axis.toUpperCase()}`);
    });
  });

  $$('#inspector [data-rot-preset]').forEach(btn => {
    btn.onclick = () => {
      const [rx, ry, rz] = btn.dataset.rotPreset.split(',').map(Number);
      app.editor.rotateSelectionTogether(rx, ry, rz);
      toast(`Conjunto girado`);
    };
  });
}

function updateValues() {
  const items = app.editor.selectedItems();
  if (!items.length) return;
  if (items.length === 1) {
    const o = items[0].item;
    $$('#inspector [data-field]').forEach(inp => {
      if (document.activeElement === inp) return;
      const v = o[inp.dataset.field];
      if (v !== undefined) inp.value = fmt(v);
    });
    if (o.attach) {
      $$('#inspector [data-attach]').forEach(inp => {
        if (document.activeElement === inp) return;
        const f = inp.dataset.attach;
        if (o.attach[f] !== undefined) inp.value = fmt(o.attach[f], f.startsWith('r') ? 2 : 4);
      });
    }
  } else {
    const cur = { x: 0, y: 0, z: 0 };
    for (const s of items) { cur.x += s.item.x; cur.y += s.item.y; cur.z += s.item.z; }
    cur.x = round(cur.x / items.length, 3);
    cur.y = round(cur.y / items.length, 3);
    cur.z = round(cur.z / items.length, 3);
    $$('#inspector [data-field]').forEach(inp => {
      if (document.activeElement === inp) return;
      const f = inp.dataset.field;
      if (cur[f] !== undefined) inp.value = fmt(cur[f]);
    });
  }
}

function bindWorld() {
  const inst = app.editor.worldSel;
  titleThumb(inst.id);
  const info = app.editor.slotInfo(inst.id);
  $$('#inspector [data-wcopy]').forEach(b => b.onclick = async () => {
    const i = +b.dataset.wcopy, s = info[i], model = materialModel(s);
    if (model === undefined) return;
    await copyText(`SetObjectMaterial(objectid, ${i}, ${model}, "${s.txd}", "${s.texture}", 0);`);
    toast('Código copiado');
  });
  $$('#inspector [data-wslot-thumb]').forEach(ph => {
    const s = info[+ph.dataset.wslotThumb];
    if (!s || !s.txd || !s.texture) return;
    app.texlib.thumb(String(s.txd).toLowerCase(), String(s.texture).toLowerCase(), (url) => {
      if (!url || !ph.isConnected) return;
      const img = document.createElement('img'); img.decoding = 'sync'; img.src = url; img.alt = ''; ph.replaceWith(img);
    });
  });
  $$('#inspector [data-act]').forEach(b => b.onclick = async () => {
    const a = b.dataset.act, ed = app.editor;
    if (a === 'wremove') { const { n, veg } = ed.removeWorldSelection(); removedToast(n, veg); }
    else if (a === 'wgrp-model') ed.selectWorld(sameModel(ed, inst));
    else if (a === 'wgrp-near') {
      const r = Math.max(1, Math.min(6000, parseFloat($('#worldRadiusInput')?.value) || 100)), list = sameModel(ed, inst, r);
      store.set('worldGroupRadius', r);
      if (list.length > 1) ed.selectWorld(list); else toast('Não há outro igual neste raio', 'warn');
    } else if (a === 'wgrp-file') selectFile(inst.ipl);
    else if (a === 'wconvert') { ed.convertWorldSelection(); toast('Agora o prédio é um objeto do projeto'); }
    else if (a === 'wcopy') {
      await copyText(`RemoveBuildingForPlayer(playerid, ${inst.id}, ${inst.x.toFixed(4)}, ${inst.y.toFixed(4)}, ${inst.z.toFixed(4)}, 0.25);`);
      toast('Linha copiada');
    } else if (a === 'wadd') ed.copyWorldSelection();
    else if (a === 'focus') ed.focusSelection();
    else if (a === 'wsimilar' && !showSimilarInCatalog(inst.id)) toast('Esse modelo não tem um TXD conhecido', 'warn');
  });
}

function bindWorldMulti() {
  const insts = app.editor.worldSelection;
  $$('#inspector [data-act]').forEach(b => b.onclick = async () => {
    const a = b.dataset.act, ed = app.editor;
    if (a === 'wremove') {
      const { n, veg } = ed.removeWorldSelection();
      removedToast(n, veg);
    } else if (a === 'wground') ed.selectWorld([...insts, ...ed.worldLeft], false, [], ed.vegSelection);
    else if (a === 'wcat-only') ed.selectWorld(ofCategory(insts, b.dataset.cat));
    else if (a === 'wcat-out') { const out = new Set(ofCategory(insts, b.dataset.cat)); ed.selectWorld(insts.filter(i => !out.has(i)), false, ed.worldLeft, ed.vegSelection); }
    else if (a === 'wconvert') {
      const count = insts.length;
      ed.convertWorldSelection();
      toast(`${count} prédios convertidos em objetos editáveis`);
    } else if (a === 'wcopy') {
      const list = insts.map(i => ({ model: i.id, x: i.x, y: i.y, z: i.z, radius: 0.25 })), lines = app.project.joinRemovals ? linesFor(list) : list;
      await copyText(lines.map(r => `RemoveBuildingForPlayer(playerid, ${r.model}, ${r.x.toFixed(4)}, ${r.y.toFixed(4)}, ${r.z.toFixed(4)}, ${r.radius.toFixed(2)});`).join('\n'));
      toast(plural(lines.length, 'linha copiada', 'linhas copiadas'));
    } else if (a === 'wadd') {
      ed.copyWorldSelection();
    } else if (a === 'focus') ed.focusSelection();
  });
}

// The buttons of one selected vegetation item or of several
function bindVegButtons() {
  const ed = app.editor;
  const selected = (n) => { if (n > 0) toast(plural(n, 'trecho de vegetação selecionado', 'trechos de vegetação selecionados')); };
  const removed = (n) => { if (n > 0) toast(plural(n, 'trecho de vegetação removido. Para desfazer, use Ctrl+Z.', 'trechos de vegetação removidos. Para desfazer, use Ctrl+Z.')); };
  $$('#inspector [data-act]').forEach(b => b.onclick = () => {
    const a = b.dataset.act, v = ed.vegSel;
    if (a === 'vegremove') removed(ed.removeVegSelection());
    else if (a === 'veggrp-terrain') selected(ed.selectVegGroup({ modelName: b.dataset.model }));
    else if (a === 'veggrp-col') selected(ed.selectVegGroup({ colFile: b.dataset.col }));
    else if (a === 'vegradius' && v) {
      const r = Math.max(1, Math.min(200, parseFloat($('#vegRadiusInput')?.value || '15') || 15));
      store.set('vegClearRadius', r);
      const count = ed.removeVegInRadius(v.x, v.y, v.z, r);
      if (count > 0) removed(count);
      else toast('Nenhum trecho de vegetação encontrado neste raio', 'warn');
    } else if (a === 'vegadd') ed.copyVegSelection();
    else if (a === 'focus') ed.focusSelection();
    else if (a === 'vegconvert') {
      const created = ed.convertVegSelection();
      if (created.length) toast(plural(created.length, 'vegetação convertida em objeto editável', 'vegetações convertidas em objetos editáveis'));
    }
  });
}

function bindVeg() {
  const v = app.editor.vegSel;
  if (!v) return;
  if (v.kind === 'procobj' && v.modelId) titleThumb(v.modelId);
  bindVegButtons();
}

function bindVegMulti() { bindVegButtons(); }

// =====================================================================  materiais
const matOf = (o, i) => (o.materials || []).find(m => m.index === i);
const texKey = (txd, tex) => String(txd || '').toLowerCase() + '/' + String(tex || '').toLowerCase();

function materialSection(objs, mixedModels = false) {
  const ed = app.editor;
  const o = objs[0];
  const info = ed.slotInfo(o.model);
  if (!info.length && app.gd.models.has(o.model) && !app.models.ready.has(o.model) && !pendingSlots.has(o.model)) {
    pendingSlots.add(o.model);
    app.models.slots(o.model).then(() => { pendingSlots.delete(o.model); renderInspector(); });
  }
  const used = Math.max(0, ...(o.materials || []).map(m => m.index + 1));
  const count = showAllIndices ? MAX_MATERIAL_INDEX + 1 : Math.max(info.length, used, 1);
  const sel = new Set(ed.matSel);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const m = matOf(o, i);
    const orig = info[i];
    const exists = i < info.length;
    const origName = orig?.texture ? orig.texture : (exists ? '(sem textura)' : '(não existe no modelo)');
    let main = origName, sub = orig?.txd ? orig.txd : '', cls = '';
    if (m && isText(m)) { main = `Texto: ${m.text.replace(/\n/g, ' ').slice(0, 28)}`; sub = `${m.font} ${m.fontSize} · era ${origName}`; cls = ' changed'; }
    else if (m && isNoneTexture(m)) { main = 'Invisível (textura removida)'; sub = `none · none · era ${origName}`; cls = ' changed'; }
    else if (m && !keepsTexture(m)) { main = m.texture; sub = `${m.txd} · era ${origName}`; cls = ' changed'; }
    else if (m) { sub = (sub ? sub + ' · ' : '') + 'cor alterada'; cls = ' changed'; }
    const color = m && !isText(m) && parseColor(m.color) ? `<span class="slot-swatch" style="background:${cssColor(m.color)}" title="${m.color}"></span>` : '<span></span>';
    rows.push(`<div class="slot${sel.has(i) ? ' active' : ''}${cls}${exists ? '' : ' ghost'}" data-slot="${i}" role="button" tabindex="0">
      <input type="checkbox" data-slot-check="${i}" ${sel.has(i) ? 'checked' : ''} aria-label="Escolher índice ${i}">
      <span class="slot-idx">${i}</span><span class="slot-ph" data-slot-thumb="${i}"></span>
      <span class="slot-name">${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>${color}</div>`);
  }
  const n = info.length;
  const waiting = objs.length === 1 ? (o.spare?.materials || []).map(m => m.index) : [];
  const head = `<div class="insp-label">Materiais <span class="tag">${n ? plural(n, 'índice', 'índices') : 'índices'}</span></div>
    ${mixedModels ? '<div class="insp-note warn">Os objetos selecionados são de modelos diferentes: a lista mostra os índices do primeiro.</div>' : ''}
    <div class="slots">${rows.join('')}</div>
    ${waiting.length ? `<div class="insp-note">${esc(t('Guardado dos índices {0}, que este objeto não tem: volta num ID que os tenha.', waiting.join(', ')))}</div>` : ''}
    <div class="mini-actions">
      <button type="button" class="link-btn" data-matsel="all">Marcar todos</button>
      <button type="button" class="link-btn" data-matsel="none">Nenhum</button>
      <button type="button" class="link-btn" data-matsel="extra">${showAllIndices ? 'Só os do modelo' : 'Mostrar 0 a 15'}</button>
    </div>`;
  if (!sel.size) {
    return `<div class="insp-section mat">${head}
      <div class="insp-note">Marque um ou mais índices (ou use a ferramenta <b>Textura (T)</b> e clique na parte do objeto) para trocar a textura, a cor ou escrever um texto.</div>
      ${copyPasteRow(o)}</div>`;
  }
  const idx = [...sel];
  const cur = matOf(o, idx[0]);
  const tabs = `<div class="seg mat-tabs" role="tablist">
      <button type="button" class="btn seg-btn${matTab === 'texture' ? ' active' : ''}" data-mattab="texture"><svg><use href="#i-brush"/></svg>Textura e cor</button>
      <button type="button" class="btn seg-btn${matTab === 'text' ? ' active' : ''}" data-mattab="text"><svg><use href="#i-text"/></svg>Texto</button>
    </div>`;
  const label = idx.length > 1 ? `índices ${idx.join(', ')}` : `índice ${idx[0]}`;
  const body = matTab === 'text' && app.project.mode !== 'sp' ? textEditor(cur, label) : textureEditor(cur, label, idx, info);
  return `<div class="insp-section mat">${head}${tabs}${body}
    <details class="pawn-preview"><summary>Código Pawn deste objeto</summary><pre class="code small" id="matCode"></pre>
      <button type="button" class="btn small" data-matcopy><svg><use href="#i-copy"/></svg>Copiar</button></details>
    ${copyPasteRow(o)}</div>`;
}

function copyPasteRow(o) {
  return `<div class="mini-actions">
      <button type="button" class="btn" data-mat="copy" title="Copiar todos os materiais deste objeto"><svg><use href="#i-dropper"/></svg>Copiar</button>
      <button type="button" class="btn" data-mat="paste" ${app.editor.materialClipboard ? '' : 'disabled'} title="Colar os materiais copiados na seleção"><svg><use href="#i-brush"/></svg>Colar</button>
      ${(o.materials || []).length ? '<button type="button" class="btn danger" data-mat="clearall"><svg><use href="#i-trash"/></svg>Restaurar tudo</button>' : ''}
    </div>`;
}

function textureEditor(cur, label, idx, info) {
  const t = cur && !isText(cur) && !keepsTexture(cur) ? cur : null;
  const orig = info[idx[0]];
  return `<div class="mat-body">
    <div class="insp-note">${app.project?.mode === 'sp' ? `Textura do ${esc(label)}. Clique numa textura na aba` : `SetObjectMaterial no ${esc(label)}. Clique numa textura na aba`} <a href="#" data-goto-tex>Texturas</a> ou digite abaixo.</div>
    <div class="tex-fields">
      <label>modelid<input type="number" step="1" id="mtModel" value="${t ? t.model : -1}"></label>
      <label>txdname<input id="mtTxd" value="${esc(t ? t.txd : 'none')}" spellcheck="false"></label>
      <label>texturename<input id="mtTex" value="${esc(t ? t.texture : 'none')}" spellcheck="false"></label>
    </div>
    <div class="mini-actions">
      <button type="button" class="btn primary" data-mat="applytex"><svg><use href="#i-check"/></svg>Aplicar textura</button>
      <button type="button" class="btn" data-mat="makeInvisible" title="${app.project?.mode === 'sp' ? 'Remover textura tornando este índice invisível' : 'Remover textura tornando este índice invisível: SetObjectMaterial(objectid, 0, &quot;none&quot;, &quot;none&quot;, 0)'}"><svg><use href="#i-trash"/></svg>Tornar invisível</button>
      <button type="button" class="btn" data-mat="clear" title="Volta a textura e a cor originais${orig?.texture ? ' (' + esc(orig.texture) + ')' : ''}"><svg><use href="#i-restore"/></svg>Original</button>
    </div>
    <div class="insp-label">Cor (materialcolor) <span class="tag">multiplica a textura; o alfa deixa transparente</span></div>
    <div id="matPalette"></div>
  </div>`;
}

function textEditor(cur, label) {
  const t = cur && isText(cur) ? normalizeMaterial(cur) : textDraft;
  const sizes = MATERIAL_SIZES.map(([v, s]) => `<option value="${v}" ${v === t.size ? 'selected' : ''}>${s} (${v})</option>`).join('');
  const fonts = [...new Set([...FONTS, t.font])].map(f => `<option ${f === t.font ? 'selected' : ''}>${esc(f)}</option>`).join('');
  return `<div class="mat-body">
    <div class="insp-note">SetObjectMaterialText no ${esc(label)}. Use <code>{FF0000}</code> para mudar a cor no meio do texto e Enter para outra linha.</div>
    <textarea id="mxText" rows="3" spellcheck="false" aria-label="Texto">${esc(t.text)}</textarea>
    <div class="pair">
      <label>Tamanho do material<select id="mxSize">${sizes}</select></label>
      <label>Fonte<select id="mxFont">${fonts}</select></label>
      <label>Tamanho da letra<input type="number" id="mxFontSize" min="1" max="255" step="1" value="${t.fontSize}"></label>
      <label>Alinhamento<select id="mxAlign">${TEXT_ALIGN.map(([v, , n]) => `<option value="${v}" ${v === t.align ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>
    <label class="check"><input type="checkbox" id="mxBold" ${t.bold ? 'checked' : ''}> Negrito</label>
    <div class="insp-label">Prévia</div>
    <div class="text-preview"><canvas id="mxPreview"></canvas></div>
    <div class="insp-label">Cor da letra (fontcolor)</div><div id="mxFontColor"></div>
    <div class="insp-label">Cor do fundo (backcolor)</div><div id="mxBackColor"></div>
    <div class="mini-actions">
      <button type="button" class="btn primary" data-mat="applytext"><svg><use href="#i-check"/></svg>${cur && isText(cur) ? 'Atualizar texto' : 'Escrever no objeto'}</button>
      <button type="button" class="btn" data-mat="clear"><svg><use href="#i-restore"/></svg>Original</button>
    </div>
  </div>`;
}

function bindMaterials(objs) {
  const ed = app.editor;
  const o = objs[0];
  const uids = objs.map(x => x.uid);
  const info = ed.slotInfo(o.model);
  const idx = ed.matSel;

  $$('#inspector [data-slot-thumb]').forEach(ph => {
    const i = +ph.dataset.slotThumb;
    const m = matOf(o, i);
    if (m && isText(m)) { ph.classList.add('is-text'); ph.textContent = 'Aa'; return; }
    let txd = info[i]?.txd, name = info[i]?.texture;
    if (m && !keepsTexture(m)) { txd = m.txd; name = m.texture; }
    if (!txd || !name) return;
    app.texlib.thumb(String(txd).toLowerCase(), String(name).toLowerCase(), (url) => {
      if (!url || !ph.isConnected) return;
      const img = document.createElement('img'); img.decoding = 'sync'; img.src = url; img.alt = ''; ph.replaceWith(img);
    });
  });

  $$('#inspector [data-slot]').forEach(row => {
    const i = +row.dataset.slot;
    row.addEventListener('click', (e) => {
      if (e.target.matches('input[type="checkbox"]')) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey) ed.toggleMatIndex(i);
      else ed.setMatSel(idx.length === 1 && idx[0] === i ? [] : [i]);
    });
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ed.toggleMatIndex(i); } });
  });

  $$('#inspector [data-slot-check]').forEach(c => c.addEventListener('change', () => ed.toggleMatIndex(+c.dataset.slotCheck)));

  $$('#inspector [data-matsel]').forEach(b => b.onclick = () => {
    const a = b.dataset.matsel;
    if (a === 'all') ed.setMatSel(Array.from({ length: showAllIndices ? 16 : Math.max(info.length, 1) }, (_, i) => i));
    else if (a === 'none') ed.setMatSel([]);
    else { showAllIndices = !showAllIndices; renderInspector(); }
  });

  $$('#inspector [data-mattab]').forEach(b => b.onclick = () => {
    matTab = b.dataset.mattab;
    store.set('matTab', matTab);
    renderInspector();
  });
  $('#inspector [data-goto-tex]')?.addEventListener('click', (e) => { e.preventDefault(); app.emit('show-tab', 'textures'); });

  const code = $('#matCode');
  if (code) {
    const fn = store.get('export', {}).fn === 'CreateObject' ? 'SetObjectMaterial' : 'SetDynamicObjectMaterial';
    const lines = (o.materials || []).map(m => materialCall(m, 'objectid', fn));
    code.textContent = lines.length ? lines.join('\n') : '// Nenhuma troca de material ainda';
    $('#inspector [data-matcopy]').onclick = async () => { await copyText(code.textContent); toast('Código copiado'); };
  }

  const pal = $('#matPalette');
  if (pal) {
    const cur = matOf(o, idx[0]);
    colorPalette(pal, {
      value: cur && !isText(cur) ? cur.color : '0',
      noneLabel: 'Sem cor (0)',
      onChange: (c) => ed.applyColor(uids, idx, c),
    });
  }

  if ($('#mxText')) bindTextEditor(uids, o, idx);

  $$('#inspector [data-mat]').forEach(b => b.onclick = () => {
    const a = b.dataset.mat;
    if (a === 'applytex') {
      const model = parseInt($('#mtModel').value, 10);
      const txd = $('#mtTxd').value.trim(), texture = $('#mtTex').value.trim();
      if (!txd || !texture) { toast('Preencha txdname e texturename', 'warn'); return; }
      const lib = app.texlib.find(txd, texture);
      ed.applyTexture(uids, idx, { model: Number.isFinite(model) ? model : (lib?.model ?? -1), txd, texture });
    } else if (a === 'makeInvisible') {
      ed.applyTexture(uids, idx, { model: 0, txd: 'none', texture: 'none', color: '0' });
      toast('Textura removida (índice invisível)');
      renderInspector();
    } else if (a === 'clear') ed.clearMaterials(uids, idx);
    else if (a === 'clearall') ed.clearMaterials(uids, null);
    else if (a === 'copy') { const n = ed.copyMaterials(); toast(n ? plural(n, 'material copiado', 'materiais copiados') : 'Esse objeto não tem trocas de material', n ? 'ok' : 'warn'); renderInspector(); }
    else if (a === 'paste') { const n = ed.pasteMaterials(); if (n) toast(`Materiais colados em ${plural(n, 'objeto', 'objetos')}`); }
    else if (a === 'applytext') applyTextNow(uids, idx);
  });
}

function readText() {
  return {
    text: $('#mxText').value,
    size: +$('#mxSize').value,
    font: $('#mxFont').value,
    fontSize: Math.max(1, Math.min(255, +$('#mxFontSize').value || 24)),
    bold: $('#mxBold').checked ? 1 : 0,
    align: +$('#mxAlign').value,
    fontColor: textDraft.fontColor,
    backColor: textDraft.backColor,
  };
}

function drawPreview() {
  const c = $('#mxPreview');
  if (!c) return;
  const t = normalizeMaterial({ kind: 'text', index: 0, ...readText() });
  const [w, h] = SIZE_PIXELS[t.size] || [256, 128];
  c.width = w; c.height = h;
  drawMaterialText(c.getContext('2d'), t, w, h, () => { if (c.isConnected) drawPreview(); });
}

function applyTextLive(uids, idx, draft) {
  suppress = true;
  try {
    app.editor.applyText(uids, idx, draft);
    app.editor.syncAll();
  } finally {
    suppress = false;
  }
}

function applyTextNow(uids, idx) {
  textDraft = { ...textDraft, ...readText() };
  applyTextLive(uids, idx, textDraft);
  const keepFocus = document.activeElement?.id;
  renderInspector();
  if (keepFocus) document.getElementById(keepFocus)?.focus();
}

// Opening the editor (or switching tab or index) never writes to the object: the existing text is
// loaded as is, and only a user change or the button applies the draft
function bindTextEditor(uids, o, idx) {
  const cur = matOf(o, idx[0]);
  if (cur && isText(cur)) textDraft = { ...textDraft, ...normalizeMaterial(cur) };
  let timer = null;
  const changed = () => {
    textDraft = { ...textDraft, ...readText() };
    drawPreview();
    clearTimeout(timer);
    timer = setTimeout(() => {
      applyTextLive(uids, idx, textDraft);
    }, 150);
  };
  ['#mxText', '#mxFontSize'].forEach(s => $(s).addEventListener('input', changed));
  ['#mxSize', '#mxFont', '#mxAlign', '#mxBold'].forEach(s => $(s).addEventListener('change', changed));
  colorPalette($('#mxFontColor'), { value: textDraft.fontColor, allowNone: true, noneLabel: 'Invisível (0)', onChange: (c) => { textDraft.fontColor = c; changed(); } });
  colorPalette($('#mxBackColor'), { value: textDraft.backColor, allowNone: true, noneLabel: 'Sem fundo (0)', onChange: (c) => { textDraft.backColor = c; changed(); } });
  drawPreview();
}

// ===========================================================================
// 3D Text Labels
// ===========================================================================
function labelInspector(l) {
  const hex = labelColorToHex(l.color);
  const pawnHex = labelColorToPawnHex(l.color);
  return `
    <div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(238,221,130,0.18); border:1px solid rgba(238,221,130,0.4); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#EEDD82; font-size:18px; font-weight:bold;">3D</div>
      <div>
        <div style="font-weight:bold; font-size:14px;">Texto 3D</div>
        <span class="tag">Create3DTextLabel</span>
      </div>
    </div>
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar Texto 3D</button>
    ${scopeSection()}

    <div class="insp-section">
      <div class="insp-label" style="display:flex; justify-content:space-between; align-items:center;">
        <span>Texto (\\n quebra, {RRGGBB} cor)</span>
        <span id="lblCharCount" style="font-family:monospace; font-size:11px; color:var(--paper-dim);">${get3DTextCleanLength(l.text || '')} / 1024</span>
      </div>
      <textarea id="lblText" rows="3" style="width:100%; box-sizing:border-box; font-family:monospace; font-size:13px; resize:vertical; padding:6px 8px; border-radius:4px; border:1px solid rgba(255,255,255,0.15); background:rgba(0,0,0,0.25); color:#fff;">${esc(l.text || '')}</textarea>
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">
        ${STANDARD_LABEL_COLORS.map(c => `
          <button type="button" class="btn small" data-lbl-tag="${c.tag}" style="font-size:10px; padding:2px 6px; border-left:3px solid ${c.hex};" title="Inserir cor ${c.name}">${c.tag}</button>
        `).join('')}
        <button type="button" class="btn small" id="btnLblBreak" style="font-size:10px; padding:2px 6px;" title="Inserir quebra de linha">\n Quebra</button>
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-label" style="display:flex; justify-content:space-between; align-items:center;">
        <span>Tamanho / Zoom do Texto 3D</span>
        <span id="lblScaleVal" style="font-family:monospace; font-weight:bold; color:var(--accent, #f0a630);">${Math.round((l.scale ?? 1.0) * 100)}%</span>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span style="font-size:11px; color:#888;">20%</span>
        <input type="range" id="lblScaleRange" min="0.2" max="3.0" step="0.1" value="${l.scale ?? 1.0}" style="flex:1;">
        <span style="font-size:11px; color:#888;">300%</span>
        <button type="button" class="btn small" id="btnLblScaleReset" title="Restaurar tamanho padrão (100%)">100%</button>
      </div>
    </div>

    <!-- Cor Base -->
    <div class="insp-section">
      <div class="insp-label">Cor Padrão / Base (Formato 0xRRGGBBFF com alfa FF)</div>
      <div style="display:flex; gap:8px; align-items:center;">
        <input type="color" id="lblColorPicker" value="${hex.slice(0, 7)}" style="width:36px; height:32px; border:none; border-radius:4px; cursor:pointer;" title="Escolher cor visual">
        <input type="text" id="lblHexInput" value="${pawnHex}" placeholder="0xFFFFFFFF" style="width:115px; font-family:monospace; font-weight:bold; font-size:12px;">
        <span id="lblColorPreview" style="display:inline-block; width:22px; height:22px; border-radius:4px; background:${hex}; border:1px solid rgba(255,255,255,0.2);"></span>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">
        ${STANDARD_LABEL_COLORS.slice(0, 8).map(c => `
          <button type="button" class="slot-swatch" data-lbl-color="${labelColorToPawnHex(c.val)}" style="width:20px; height:20px; background:${c.hex}; border-radius:3px; border:1px solid rgba(255,255,255,0.2); cursor:pointer;" title="${c.name} (${labelColorToPawnHex(c.val)})"></button>
        `).join('')}
      </div>
    </div>

    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [l.x, l.y, l.z], 0.1)}</div>
    ${speedSection()}
    ${actionGrid()}

    <div class="insp-section">
      <div class="insp-label">Propriedades do Texto 3D</div>
      <div class="pair">
        <label>Distância de Visão<input type="number" step="5" min="1" max="500" data-field="drawDist" value="${l.drawDist ?? 40.0}"></label>
        <label>Mundo Virtual<input type="number" step="1" data-field="world" value="${l.world ?? 0}"></label>
      </div>
      <label class="check" style="margin-top:6px;">
        <input type="checkbox" id="lblTestLOS" ${l.testLOS ? 'checked' : ''}> Testar linha de visão (testLOS: oculta atrás de paredes)
      </label>
    </div>

    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Texto da porta de entrada" value="${esc(l.comment || '')}" style="width:100%;">
    </div>

    <div class="insp-section">
      <details class="pawn-preview"><summary>Código Pawn deste Texto 3D</summary>
        <pre class="code small" id="lblCode"></pre>
        <button type="button" class="btn small" id="btnLblCopy"><svg><use href="#i-copy"/></svg>Copiar Pawn</button>
      </details>
    </div>
  `;
}

function bindLabel(l) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(l.uid);
  const uid = l.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindVecArrows(uid, project);

  const txt = $('#lblText');
  const countEl = $('#lblCharCount');
  const updateCount = (val) => {
    const len = get3DTextCleanLength(val);
    if (countEl) {
      countEl.textContent = `${len} / 1024`;
      countEl.style.color = len >= 1024 ? '#ef4444' : 'var(--paper-dim)';
    }
  };
  if (txt) {
    txt.addEventListener('keydown', (e) => e.stopPropagation());
    txt.addEventListener('keyup', (e) => e.stopPropagation());
    txt.oninput = () => {
      let val = txt.value;
      if (get3DTextCleanLength(val) > 1024) {
        val = truncate3DTextToLimit(val, 1024);
        txt.value = val;
      }
      updateCount(val);
      suppress = true;
      try {
        typingUpdate(project, 'label-text:' + uid, 'Editar Texto 3D', [uid], (o) => { o.text = val; });
        app.editor.syncAll();
        updateLabelCode(project.find(uid));
      } finally {
        suppress = false;
      }
    };
    txt.addEventListener('change', endTyping);
  }

  const scaleRange = $('#lblScaleRange');
  const scaleVal = $('#lblScaleVal');
  const btnScaleReset = $('#btnLblScaleReset');
  if (scaleRange) {
    scaleRange.oninput = () => {
      const val = parseFloat(scaleRange.value) || 1.0;
      if (scaleVal) scaleVal.textContent = Math.round(val * 100) + '%';
      suppress = true;
      try {
        project.updateItems('Alterar escala do Texto 3D', [uid], (o) => { o.scale = val; });
        app.editor.syncAll();
      } finally {
        suppress = false;
      }
    };
  }
  if (btnScaleReset && scaleRange) {
    btnScaleReset.onclick = () => {
      scaleRange.value = '1.0';
      scaleRange.dispatchEvent(new Event('input'));
    };
  }

  $$('#inspector [data-lbl-tag]').forEach(b => {
    b.onclick = () => {
      if (!txt) return;
      const tag = b.dataset.lblTag;
      const start = txt.selectionStart || txt.value.length;
      const end = txt.selectionEnd || txt.value.length;
      txt.value = txt.value.substring(0, start) + tag + txt.value.substring(end);
      txt.focus();
      txt.selectionStart = txt.selectionEnd = start + tag.length;
      txt.dispatchEvent(new Event('input'));
    };
  });

  const btnBreak = $('#btnLblBreak');
  if (btnBreak && txt) {
    btnBreak.onclick = () => {
      const start = txt.selectionStart || txt.value.length;
      const end = txt.selectionEnd || txt.value.length;
      txt.value = txt.value.substring(0, start) + '\\n' + txt.value.substring(end);
      txt.focus();
      txt.selectionStart = txt.selectionEnd = start + 2;
      txt.dispatchEvent(new Event('input'));
    };
  }

  const cp = $('#lblColorPicker');
  const hexInp = $('#lblHexInput');
  const preview = $('#lblColorPreview');

  const applyColor = (hex) => {
    const num = hexToLabelColor(hex);
    const colorHex = labelColorToHex(num);
    const pwh = labelColorToPawnHex(num);
    if (cp) cp.value = colorHex.slice(0, 7);
    if (hexInp) hexInp.value = pwh;
    if (preview) preview.style.background = colorHex;
    suppress = true;
    try {
      project.updateItems('Alterar Cor do Texto 3D', [uid], (o) => { o.color = num; });
      app.editor.syncAll();
      updateLabelCode(project.find(uid));
    } finally {
      suppress = false;
    }
  };

  if (cp) cp.oninput = () => applyColor(cp.value.toUpperCase());
  if (hexInp) {
    hexInp.onchange = () => {
      applyColor(hexInp.value.trim());
    };
  }
  $$('#inspector [data-lbl-color]').forEach(b => {
    b.onclick = () => applyColor(b.dataset.lblColor);
  });

  const los = $('#lblTestLOS');
  if (los) {
    los.onchange = () => {
      suppress = true;
      try {
        project.updateItems('Alterar testLOS', [uid], (o) => { o.testLOS = los.checked ? 1 : 0; });
        app.editor.syncAll();
        updateLabelCode(project.find(uid));
      } finally {
        suppress = false;
      }
    };
  }

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (['world'].includes(field)) val = Math.trunc(val);
      suppress = true;
      try {
        project.updateItems(`Editar ${field}`, [uid], (o) => { o[field] = val; });
        app.editor.syncAll();
        updateLabelCode(project.find(uid));
      } finally {
        suppress = false;
      }
    });
  });

  updateLabelCode(l);
  const copyBtn = $('#btnLblCopy');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = $('#lblCode')?.textContent;
      if (code) { copyText(code); toast('Código Pawn do Texto 3D copiado!'); }
    };
  }
}

function updateLabelCode(l) {
  const codeEl = $('#lblCode');
  if (!codeEl || !l) return;
  const hex = '0x' + (Number(l.color) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const clean = String(l.text || '').replace(/\r/g, '').replace(/\n/g, '\\n');
  codeEl.textContent = `Create3DTextLabel("${clean}", ${hex}, ${l.x.toFixed(4)}, ${l.y.toFixed(4)}, ${l.z.toFixed(4)}, ${(l.drawDist ?? 40.0).toFixed(1)}, ${l.world ?? 0}, ${l.testLOS ? 1 : 0});`;
}

export function getCameraLookSurfacePoint(offsetZ = 0.5) {
  if (!app.vp?.camera) return { x: 0, y: 0, z: 10 };
  const { point } = app.editor.surfaceAhead(8, 300);
  return {
    x: Math.round(point.x * 100) / 100,
    y: Math.round(point.y * 100) / 100,
    z: Math.round((point.z + offsetZ) * 100) / 100,
  };
}

function labelCreateInspector(draft) {
  const hex = labelColorToHex(draft.color);
  const pawnHex = labelColorToPawnHex(draft.color);
  return `
    <div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(238,221,130,0.18); border:1px solid rgba(238,221,130,0.4); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#EEDD82; font-size:18px; font-weight:bold;">3D</div>
      <div>
        <div style="font-weight:bold; font-size:14px;">Criar Texto 3D</div>
        <span class="tag">Create3DTextLabel</span>
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-label" style="display:flex; justify-content:space-between; align-items:center;">
        <span>Texto (\\n quebra, {RRGGBB} cor)</span>
        <span id="lblDraftCharCount" style="font-family:monospace; font-size:11px; color:var(--paper-dim);">${get3DTextCleanLength(draft.text || '')} / 1024</span>
      </div>
      <textarea id="lblDraftText" rows="3" style="width:100%; box-sizing:border-box; font-family:monospace; font-size:13px; resize:vertical; padding:6px 8px; border-radius:4px; border:1px solid rgba(255,255,255,0.15); background:rgba(0,0,0,0.25); color:#fff;" placeholder="Digite o texto 3D">${esc(draft.text || '')}</textarea>
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">
        ${STANDARD_LABEL_COLORS.map(c => `
          <button type="button" class="btn small" data-lbl-draft-tag="${c.tag}" style="font-size:10px; padding:2px 6px; border-left:3px solid ${c.hex};" title="Inserir cor ${c.name}">${c.tag}</button>
        `).join('')}
        <button type="button" class="btn small" id="btnLblDraftBreak" style="font-size:10px; padding:2px 6px;" title="Inserir quebra de linha">\n Quebra</button>
      </div>

      <button type="button" class="btn primary block" id="btnConfirmCreate3DText" style="margin: 10px 0 6px; font-weight: bold; font-size: 13px; padding: 10px;">
        <svg><use href="#i-text3d"/></svg> Criar Texto 3D no Mapa
      </button>
      <button type="button" class="btn ghost small block" id="btnCancelCreate3DText">Cancelar</button>
    </div>

    <div class="insp-section">
      <div class="insp-label" style="display:flex; justify-content:space-between; align-items:center;">
        <span>Tamanho / Zoom do Texto 3D</span>
        <span id="lblDraftScaleVal" style="font-family:monospace; font-weight:bold; color:var(--accent, #f0a630);">${Math.round((draft.scale ?? 1.0) * 100)}%</span>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span style="font-size:11px; color:#888;">20%</span>
        <input type="range" id="lblDraftScaleRange" min="0.2" max="3.0" step="0.1" value="${draft.scale ?? 1.0}" style="flex:1;">
        <span style="font-size:11px; color:#888;">300%</span>
        <button type="button" class="btn small" id="btnLblDraftScaleReset" title="Restaurar 100%">100%</button>
      </div>
    </div>

    <!-- Cor Base -->
    <div class="insp-section">
      <div class="insp-label">Cor Padrão / Base (Formato 0xRRGGBBFF com alfa FF)</div>
      <div style="display:flex; gap:8px; align-items:center;">
        <input type="color" id="lblDraftColorPicker" value="${hex.slice(0, 7)}" style="width:36px; height:32px; border:none; border-radius:4px; cursor:pointer;" title="Escolher cor visual">
        <input type="text" id="lblDraftHexInput" value="${pawnHex}" placeholder="0xFFFFFFFF" style="width:115px; font-family:monospace; font-weight:bold; font-size:12px;">
        <span id="lblDraftColorPreview" style="display:inline-block; width:22px; height:22px; border-radius:4px; background:${hex}; border:1px solid rgba(255,255,255,0.2);"></span>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">
        ${STANDARD_LABEL_COLORS.slice(0, 8).map(c => `
          <button type="button" class="slot-swatch" data-lbl-draft-color="${labelColorToPawnHex(c.val)}" style="width:20px; height:20px; background:${c.hex}; border-radius:3px; border:1px solid rgba(255,255,255,0.2); cursor:pointer;" title="${c.name} (${labelColorToPawnHex(c.val)})"></button>
        `).join('')}
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-label">Propriedades do Texto 3D</div>
      <div class="pair">
        <label>Distância de Visão<input type="number" step="5" min="1" max="500" id="lblDraftDrawDist" value="${draft.drawDist ?? 50.0}"></label>
        <label>Mundo Virtual<input type="number" step="1" id="lblDraftWorld" value="${draft.world ?? 0}"></label>
      </div>
      <label class="check" style="margin-top:6px;">
        <input type="checkbox" id="lblDraftTestLOS" ${draft.testLOS ? 'checked' : ''}> Testar linha de visão (testLOS: oculta atrás de paredes)
      </label>
    </div>

    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" id="lblDraftComment" placeholder="// Ex: Texto da porta de entrada" value="${esc(draft.comment || '')}" style="width:100%;">
    </div>
  `;
}

function bindLabelCreate(draft) {
  const txt = $('#lblDraftText');
  const countEl = $('#lblDraftCharCount');
  const updateDraftCount = (val) => {
    const len = get3DTextCleanLength(val);
    if (countEl) {
      countEl.textContent = `${len} / 1024`;
      countEl.style.color = len >= 1024 ? '#ef4444' : 'var(--paper-dim)';
    }
  };
  if (txt) {
    txt.addEventListener('keydown', (e) => e.stopPropagation());
    txt.addEventListener('keyup', (e) => e.stopPropagation());
    txt.oninput = () => {
      let val = txt.value;
      if (get3DTextCleanLength(val) > 1024) {
        val = truncate3DTextToLimit(val, 1024);
        txt.value = val;
      }
      updateDraftCount(val);
      draft.text = val;
    };
  }

  const btnBreak = $('#btnLblDraftBreak');
  if (btnBreak && txt) {
    btnBreak.onclick = () => {
      const start = txt.selectionStart || txt.value.length;
      const end = txt.selectionEnd || txt.value.length;
      txt.value = txt.value.substring(0, start) + '\\n' + txt.value.substring(end);
      txt.focus();
      txt.selectionStart = txt.selectionEnd = start + 2;
      txt.dispatchEvent(new Event('input'));
    };
  }

  $$('#inspector [data-lbl-draft-tag]').forEach(b => {
    b.onclick = () => {
      if (!txt) return;
      const tag = b.dataset.lblDraftTag;
      const start = txt.selectionStart || txt.value.length;
      const end = txt.selectionEnd || txt.value.length;
      txt.value = txt.value.substring(0, start) + tag + txt.value.substring(end);
      txt.focus();
      txt.selectionStart = txt.selectionEnd = start + tag.length;
      txt.dispatchEvent(new Event('input'));
    };
  });

  const scaleRange = $('#lblDraftScaleRange');
  const scaleVal = $('#lblDraftScaleVal');
  const btnScaleReset = $('#btnLblDraftScaleReset');
  if (scaleRange) {
    scaleRange.oninput = () => {
      const val = parseFloat(scaleRange.value) || 1.0;
      if (scaleVal) scaleVal.textContent = Math.round(val * 100) + '%';
      draft.scale = val;
    };
  }
  if (btnScaleReset && scaleRange) {
    btnScaleReset.onclick = () => {
      scaleRange.value = '1.0';
      scaleRange.dispatchEvent(new Event('input'));
    };
  }

  const cp = $('#lblDraftColorPicker');
  const hexInp = $('#lblDraftHexInput');
  const preview = $('#lblDraftColorPreview');
  const applyDraftColor = (hex) => {
    const num = hexToLabelColor(hex);
    draft.color = num;
    const colorHex = labelColorToHex(num);
    const pwh = labelColorToPawnHex(num);
    if (cp) cp.value = colorHex.slice(0, 7);
    if (hexInp) hexInp.value = pwh;
    if (preview) preview.style.background = colorHex;
  };

  if (cp) cp.oninput = () => applyDraftColor(cp.value.toUpperCase());
  if (hexInp) hexInp.onchange = () => applyDraftColor(hexInp.value.trim());
  $$('#inspector [data-lbl-draft-color]').forEach(b => {
    b.onclick = () => applyDraftColor(b.dataset.lblDraftColor);
  });

  $('#lblDraftDrawDist')?.addEventListener('change', (e) => { draft.drawDist = parseFloat(e.target.value) || 50.0; });
  $('#lblDraftWorld')?.addEventListener('change', (e) => { draft.world = parseInt(e.target.value, 10) || 0; });
  $('#lblDraftTestLOS')?.addEventListener('change', (e) => { draft.testLOS = e.target.checked ? 1 : 0; });
  $('#lblDraftComment')?.addEventListener('change', (e) => { draft.comment = e.target.value; });

  $('#btnCancelCreate3DText')?.addEventListener('click', () => {
    creatingLabelDraft = null;
    renderInspector();
  });

  $('#btnConfirmCreate3DText')?.addEventListener('click', () => {
    const pt = getCameraLookSurfacePoint(0.5);
    const newLbl = {
      uid: null,
      text: truncate3DTextToLimit(draft.text || tGame('Novo Texto 3D'), 1024),
      color: draft.color || 0x33CCFFFF,
      scale: draft.scale ?? 1.0,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      drawDist: draft.drawDist ?? 50.0,
      world: draft.world ?? 0,
      interior: 0,
      testLOS: draft.testLOS ? 1 : 0,
      comment: draft.comment || '',
    };
    creatingLabelDraft = null;
    if (!app.project.labels) app.project.labels = [];
    const item = app.project.add('labels', newLbl, 'Criar Texto 3D');
    app.editor.syncAll();
    app.editor.select([item.uid]);
    toast('Texto 3D criado no mapa!', 'ok');
  });
}

// ===========================================================================
// Pickups
// ===========================================================================
function pickupInspector(p) {
  const label = getPickupLabel(p.model);
  const categories = [...new Set(PREDEFINED_PICKUPS.map(x => x.category))];
  return `
    ${titleBlock(p.model, `Pickup <span class="tag">ID ${p.model}</span>`)}
    ${idSection('pickups', p)}
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar Pickup</button>
    ${scopeSection()}

    <div class="insp-section">
      <div class="insp-label">Modelo do Pickup (${esc(label)})</div>
      <div style="margin-bottom:6px;"><select id="pkModelSelect" style="width:100%;">
        <option value="">-- Escolha um pickup pré-definido --</option>
        ${categories.map(cat => `
          <optgroup label="${esc(cat)}">
            ${PREDEFINED_PICKUPS.filter(x => x.category === cat).map(x => `
              <option value="${x.model}" ${x.model === p.model ? 'selected' : ''}>${x.model} - ${esc(x.name)}</option>
            `).join('')}
          </optgroup>
        `).join('')}
      </select></div>
      <label>Ou digite o ID do modelo:<input type="number" step="1" min="1" id="pkModelInput" value="${p.model}"></label>
    </div>

    <div class="insp-section">
      <div class="insp-label">Tipo de Pickup (Comportamento ao pegar)</div>
      <select id="pkTypeSelect" style="width:100%;">
        ${PICKUP_TYPES.map(t => `<option value="${t.type}" ${t.type === p.type ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
      </select>
    </div>

    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [p.x, p.y, p.z], 0.1)}</div>
    ${speedSection()}
    ${actionGrid()}

    <div class="insp-section" data-mp>
      <div class="pair">
        <label>Mundo Virtual<input type="number" step="1" data-field="world" value="${p.world ?? 0}"></label>
      </div>
    </div>
    ${actionSection(p)}
    ${menuSection(p)}

    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Colete do spawn" value="${esc(p.comment || '')}" style="width:100%;">
    </div>

    <div class="insp-section">
      <details class="pawn-preview"><summary>Código Pawn deste Pickup</summary>
        <pre class="code small" id="pkCode"></pre>
        <button type="button" class="btn small" id="btnPkCopy"><svg><use href="#i-copy"/></svg>Copiar Pawn</button>
      </details>
    </div>
  `;
}

function bindPickup(p) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(p.uid);
  const uid = p.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindAction(p, project, renderInspector);
  bindMenu(p, project, renderInspector);
  bindVecArrows(uid, project);

  const sel = wrapSelect($('#pkModelSelect'));
  const inp = $('#pkModelInput');
  bindIdSection('pickups', uid, project);
  const updateModel = (mId) => changeId('pickups', uid, project, mId);
  if (sel) {
    sel.onchange = () => {
      const val = parseInt(sel.value, 10);
      if (val > 0) updateModel(val);
    };
  }
  if (inp) {
    inp.onchange = () => {
      const val = parseInt(inp.value, 10);
      if (val > 0) updateModel(val);
    };
  }

  const typeSel = wrapSelect($('#pkTypeSelect'));
  if (typeSel) {
    typeSel.onchange = () => {
      const val = parseInt(typeSel.value, 10);
      project.updateItems('Alterar Tipo Pickup', [uid], (o) => { o.type = val; });
      updatePickupCode(project.find(uid));
    };
  }

  $$('#inspector [data-field]').forEach(inEl => {
    inEl.addEventListener('change', () => {
      const field = inEl.dataset.field;
      let val = parseFloat(inEl.value);
      if (!Number.isFinite(val)) { inEl.value = fmt(project.find(uid)?.[field]); return; }
      if (['world'].includes(field)) val = Math.trunc(val);
      project.updateItems(`Editar ${field}`, [uid], (o) => setItemField(uid, o, field, val));
      app.editor.syncAll();
      updatePickupCode(project.find(uid));
    });
  });

  updatePickupCode(p);
  const copyBtn = $('#btnPkCopy');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = $('#pkCode')?.textContent;
      if (code) { copyText(code); toast('Código Pawn do Pickup copiado!'); }
    };
  }
}

function updatePickupCode(p) {
  const codeEl = $('#pkCode');
  if (!codeEl || !p) return;
  codeEl.textContent = `CreatePickup(${p.model}, ${p.type}, ${p.x.toFixed(4)}, ${p.y.toFixed(4)}, ${p.z.toFixed(4)}, ${p.world ?? 0});`;
}

// ===========================================================================
// GangZones
// ===========================================================================
function gangZoneInspector(gz) {
  const { hex, alpha } = gzColorToHexAndAlpha(gz.color);
  return `
    <div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(51,170,51,0.2); border:2px solid ${hex}; border-radius:8px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:18px; font-weight:bold;">GZ</div>
      <div>
        <div style="font-weight:bold; font-size:14px;">${esc(gz.name || 'GangZone')}</div>
        <span class="tag">GangZoneCreate</span>
      </div>
    </div>
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 6px;"><svg><use href="#i-trash"/></svg>Apagar GangZone</button>
    <button type="button" class="btn block" data-act="dup" style="margin-bottom: 10px;" title="Duplicar GangZone no espaço vazio mais próximo (Ctrl+D)"><svg><use href="#i-copy"/></svg>Duplicar GangZone</button>

    <div class="insp-section">
      <div class="insp-label">Identificador / Nome (Pawn)</div>
      <input type="text" id="gzName" value="${esc(gz.name || 'GangZone')}" placeholder="gGroveStreetZone" style="width:100%;">
    </div>

    <div class="insp-section">
      <div class="insp-label">Coordenadas da Área Retangular</div>
      <div class="pair">
        <label>Min X<input type="number" step="1" id="gzMinX" value="${fmt(gz.minx, 2)}"></label>
        <label>Min Y<input type="number" step="1" id="gzMinY" value="${fmt(gz.miny, 2)}"></label>
      </div>
      <div class="pair" style="margin-top:4px;">
        <label>Max X<input type="number" step="1" id="gzMaxX" value="${fmt(gz.maxx, 2)}"></label>
        <label>Max Y<input type="number" step="1" id="gzMaxY" value="${fmt(gz.maxy, 2)}"></label>
      </div>
      <button type="button" class="btn primary small block" id="btnOpenGzMap" style="margin-top:8px;"><svg><use href="#i-pin"/></svg>Editar no Mapa</button>
    </div>

    <div class="insp-section">
      <div class="insp-label">Cor da GangZone e Transparência</div>
      <div style="display:flex; gap:8px; align-items:center;">
        <input type="color" id="gzColorPicker" value="${hex}" style="width:36px; height:32px; border:none; border-radius:4px; cursor:pointer;">
        <input type="text" id="gzHexInput" value="${hex}" style="width:85px; font-family:monospace; font-weight:bold;">
        <div style="flex:1;">
          <label style="font-size:11px;">Opacidade: <span id="gzAlphaLbl">${Math.round(alpha * 100)}%</span>
            <input type="range" id="gzAlphaSlider" min="0.05" max="1.0" step="0.05" value="${alpha}">
          </label>
        </div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:8px;">
        ${DEFAULT_GANGZONE_COLORS.map(c => `
          <button type="button" class="btn small" data-gz-color="${c.val}" style="font-size:10px; padding:2px 6px; border-left:3px solid ${c.hex};" title="${c.name}">${c.name.split(' ')[0]}</button>
        `).join('')}
      </div>
    </div>

    <div class="insp-section">
      <details class="pawn-preview"><summary>Código Pawn desta GangZone</summary>
        <pre class="code small" id="gzCode"></pre>
        <button type="button" class="btn small" id="btnGzCopy"><svg><use href="#i-copy"/></svg>Copiar Pawn</button>
      </details>
    </div>
  `;
}

function bindGangZone(gz) {
  bindCommon();
  const uid = gz.uid, project = app.editor.findProjectOf(uid) || app.project;
  // The name as it was before typing: the undo step goes back to it (typing changed the zone directly, so the step had nothing to undo)
  const startName = { name: gz.name, comment: gz.comment };

  const nameInp = $('#gzName');
  if (nameInp) {
    nameInp.oninput = () => {
      const it = project.find(uid);
      if (it) {
        it.name = nameInp.value;
        it.comment = nameInp.value;
        project.modified = true;
      }
    };
    nameInp.onchange = () => {
      const it = project.find(uid);
      if (it) { it.name = startName.name; it.comment = startName.comment; }
      project.updateItems('Renomear GangZone', [uid], (o) => {
        o.name = nameInp.value.trim();
        o.comment = nameInp.value.trim();
      });
      updateGangZoneCode(project.find(uid));
    };
    nameInp.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        nameInp.blur();
      }
    };
  }

  const cp = $('#gzColorPicker');
  const hexInp = $('#gzHexInput');
  const alphaSlider = $('#gzAlphaSlider');
  const alphaLbl = $('#gzAlphaLbl');

  const applyGzColor = (hex, a) => {
    if (cp) cp.value = hex.slice(0, 7);
    if (hexInp) hexInp.value = hex;
    if (alphaSlider) alphaSlider.value = a;
    if (alphaLbl) alphaLbl.textContent = `${Math.round(a * 100)}%`;
    const num = hexAndAlphaToGzColor(hex, a);
    typingUpdate(project, 'gz-color:' + uid, 'Alterar Cor GangZone', [uid], (o) => { o.color = num; });
    app.editor.syncAll();
    updateGangZoneCode(project.find(uid));
  };

  if (cp) { cp.oninput = () => applyGzColor(cp.value.toUpperCase(), parseFloat(alphaSlider?.value || 0.5)); cp.addEventListener('change', endTyping); }
  if (hexInp) {
    hexInp.onchange = () => {
      let h = hexInp.value.trim();
      if (!h.startsWith('#')) h = '#' + h;
      endTyping();
      applyGzColor(h.toUpperCase(), parseFloat(alphaSlider?.value || 0.5));
      endTyping();
    };
  }
  if (alphaSlider) {
    alphaSlider.oninput = () => {
      applyGzColor(hexInp?.value || '#FF0000', parseFloat(alphaSlider.value));
    };
    alphaSlider.addEventListener('change', endTyping);
  }
  $$('#inspector [data-gz-color]').forEach(b => {
    b.onclick = () => {
      const val = parseInt(b.dataset.gzColor, 10);
      const { hex, alpha } = gzColorToHexAndAlpha(val);
      endTyping();
      applyGzColor(hex, alpha);
      endTyping();
    };
  });

  const coordIds = ['gzMinX', 'gzMinY', 'gzMaxX', 'gzMaxY'];
  const coordFields = ['minx', 'miny', 'maxx', 'maxy'];
  coordIds.forEach((id, i) => {
    const el = $('#' + id);
    if (el) {
      el.onchange = () => {
        const val = parseFloat(el.value);
        if (Number.isFinite(val)) {
          project.updateItems('Alterar Coordenada GangZone', [uid], (o) => { o[coordFields[i]] = val; });
          app.editor.syncAll();
          updateGangZoneCode(project.find(uid));
        }
      };
    }
  });

  const btnMap = $('#btnOpenGzMap');
  if (btnMap) {
    btnMap.onclick = () => {
      $('#btnGangZones')?.click();
    };
  }

  updateGangZoneCode(gz);
  const copyBtn = $('#btnGzCopy');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = $('#gzCode')?.textContent;
      if (code) { copyText(code); toast('Código Pawn da GangZone copiado!'); }
    };
  }
}

function updateGangZoneCode(gz) {
  const codeEl = $('#gzCode');
  if (!codeEl || !gz) return;
  const hex = '0x' + (Number(gz.color) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const varName = (gz.name || 'gGangZone').replace(/[^a-zA-Z0-9_]/g, '');
  codeEl.textContent = `new ${varName} = GangZoneCreate(${gz.minx.toFixed(2)}, ${gz.miny.toFixed(2)}, ${gz.maxx.toFixed(2)}, ${gz.maxy.toFixed(2)});\nGangZoneShowForAll(${varName}, ${hex});`;
}

// ===========================================================================
// Checkpoints & Race Checkpoints (Tipos 0-4)
// ===========================================================================
function checkpointCreateInspector(d) {
  return `
    <div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(239,68,68,0.2); border:2px solid #ef4444; border-radius:50%; display:flex; align-items:center; justify-content:center; color:#ef4444; font-size:16px; font-weight:bold;">CP</div>
      <div>
        <div style="font-weight:bold; font-size:14px;">Novo Checkpoint</div>
        <span class="tag">${d.cpKind === 'race' ? 'SetPlayerRaceCheckpoint' : 'SetPlayerCheckpoint'}</span>
      </div>
    </div>

    <div class="insp-section" data-mp>
      <div class="insp-label">Categoria do Checkpoint</div>
      <div class="scope-toggle" style="margin:0;">
        <button type="button" class="btn small ${d.cpKind !== 'race' ? 'active' : ''}" data-cpdraft-kind="normal">Normal</button>
        <button type="button" class="btn small ${d.cpKind === 'race' ? 'active' : ''}" data-cpdraft-kind="race">Race (Corrida 0-4)</button>
      </div>
    </div>

    ${d.cpKind === 'race' ? `
    <div class="insp-section">
      <div class="insp-label">Tipo de Race Checkpoint (0 a 4)</div>
      <select id="cpDraftType" style="width:100%;">
        ${RACE_CHECKPOINT_TYPES.map(t => `<option value="${t.id}" ${d.type === t.id ? 'selected' : ''}>${esc(t.name)} — ${esc(t.desc)}</option>`).join('')}
      </select>
    </div>` : ''}

    <div class="insp-section">
      <div class="insp-label">Tamanho (Raio / Diâmetro)</div>
      <div class="pair">
        <label><span>Tamanho (size)</span>${numArrows(`<input type="number" step="0.5" min="1" max="100" id="cpDraftSize" value="${fmt(d.size ?? 4.0, 2)}">`, { cpNudge: 1 }, 'Tamanho')}</label>
        <label>Comentário<input type="text" id="cpDraftComment" placeholder="// Ex: Largada" value="${esc(d.comment || '')}"></label>
      </div>
    </div>

    <div class="insp-section" style="display:flex; flex-direction:column; gap:6px;">
      <button type="button" class="btn primary block" id="btnPlaceCpMap"><svg><use href="#i-pin"/></svg>Clicar no Mapa para Posicionar</button>
      <button type="button" class="btn block" id="btnPlaceCpCam"><svg><use href="#i-plus"/></svg>Criar na Frente da Câmera</button>
      <button type="button" class="btn ghost block" id="btnCancelCpDraft">Cancelar</button>
    </div>
  `;
}

function bindCheckpointCreate(d) {
  $$('#inspector [data-cpdraft-kind]').forEach(btn => {
    btn.onclick = () => {
      d.cpKind = btn.dataset.cpdraftKind;
      renderInspector();
    };
  });
  const selType = $('#cpDraftType');
  if (selType) selType.onchange = () => { d.type = parseInt(selType.value, 10) || 0; };
  const inpSize = $('#cpDraftSize');
  if (inpSize) inpSize.onchange = () => { d.size = Math.min(100, Math.max(1, parseFloat(inpSize.value) || 4.0)); inpSize.value = fmt(d.size, 2); };
  bindCpNudge();
  const inpComm = $('#cpDraftComment');
  if (inpComm) inpComm.onchange = () => { d.comment = inpComm.value.trim(); };

  const placeAt = (pos) => {
    const item = makeCheckpoint({
      cpKind: d.cpKind,
      type: d.type || 0,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      nextx: pos.x + 15,
      nexty: pos.y,
      nextz: pos.z,
      size: d.size || 4.0,
      comment: d.comment || ''
    });
    creatingCheckpointDraft = null;
    app.project.addItems('Adicionar Checkpoint', 'checkpoints', [item]);
    app.editor.syncAll();
    app.editor.select([item.uid]);
    toast(d.cpKind === 'race' ? 'Race Checkpoint criado!' : 'Checkpoint criado!', 'ok');
  };

  const btnMap = $('#btnPlaceCpMap');
  if (btnMap) {
    btnMap.onclick = () => {
      toast('Clique no mapa 3D onde deseja posicionar o Checkpoint (Esc cancela)', 'info', 4000);
      const canvas = app.editor.renderer.domElement;
      const onPointerDown = (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        cleanup();
        placeAt(app.editor.groundPointFromEvent(e) || app.editor.surfaceAhead(15).point);
      };
      const onKeyDown = (e) => { if (e.key === 'Escape') cleanup(); };
      const cleanup = () => {
        canvas.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('keydown', onKeyDown, true);
      };
      canvas.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('keydown', onKeyDown, true);
    };
  }

  const btnCam = $('#btnPlaceCpCam');
  if (btnCam) {
    btnCam.onclick = () => {
      const isAir = (d.cpKind === 'race' && (d.type === 3 || d.type === 4));
      const { point, found } = app.editor.surfaceAhead(14);
      const pt = isAir ? app.editor.pointInFront(14) : point;
      if (isAir && found) pt.z = Math.max(point.z + 12, pt.z);
      placeAt(pt);
    };
  }

  const btnCancel = $('#btnCancelCpDraft');
  if (btnCancel) {
    btnCancel.onclick = () => {
      creatingCheckpointDraft = null;
      renderInspector();
    };
  }
}

function checkpointInspector(cp) {
  const isRace = Boolean(cp.isRace || cp.cpKind === 'race');
  const route = routeSection(cp); // a point of a race: its type and arrow come from the route
  return `
    <div class="insp-title">
      <div style="width:48px; height:48px; background:rgba(239,68,68,0.2); border:2px solid #ef4444; border-radius:50%; display:flex; align-items:center; justify-content:center; color:#ef4444; font-size:16px; font-weight:bold;">${isRace ? 'RCP' : 'CP'}</div>
      <div>
        <div class="insp-name">${isRace ? 'Race Checkpoint' : 'Checkpoint'}</div>
        ${!isRace && app.project?.mode === 'sp' ? `<div class="insp-sub">Raio ${fmt(cp.size, 1)}</div>` : `<div class="insp-sub"><span class="tag">${route ? esc(pointKindName(cp)) : isRace ? `Tipo ${cp.type ?? 0}` : 'SetPlayerCheckpoint'}</span> · Raio ${fmt(cp.size, 1)}</div>`}
      </div>
    </div>
    <div style="display:flex; gap:6px; margin: 8px 0 10px;">
      <button type="button" class="btn" data-act="dup" style="flex:1;" title="Duplicar Checkpoint (Ctrl+D)"><svg><use href="#i-copy"/></svg>Duplicar</button>
      <button type="button" class="btn danger" data-act="del" style="flex:1;" title="Apagar Checkpoint"><svg><use href="#i-trash"/></svg>Apagar</button>
    </div>
    ${scopeSection()}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [cp.x, cp.y, cp.z], 0.1)}</div>
    ${speedSection()}
    ${actionGrid()}

    ${route || actionSection(cp)}
    ${route ? '' : menuSection(cp)}
    ${!route && app.project?.mode === 'sp' ? `<div class="insp-section"><label class="check" title="Mostra no radar o ícone amarelo de objetivo, como o das missões. Desativado por padrão."><input type="checkbox" id="cpRadarIcon" ${cp.radarIcon ? 'checked' : ''}> Ícone amarelo no radar</label></div>` : ''}
    <div class="insp-section">
      <div class="insp-label">Categoria e Tamanho</div>
      <div class="scope-toggle" style="margin-bottom:8px;${route ? 'display:none;' : ''}" data-mp>
        <button type="button" class="btn small ${!isRace ? 'active' : ''}" data-cp-kind="normal">Normal</button>
        <button type="button" class="btn small ${isRace ? 'active' : ''}" data-cp-kind="race">Race (0-4)</button>
      </div>
      <div class="pair">
        <label><span>Tamanho (size)</span>${numArrows(`<input type="number" step="0.5" min="1" max="100" data-field="size" value="${fmt(cp.size ?? 4.0, 2)}">`, { cpNudge: 1 }, 'Tamanho')}</label>
        <label data-mp ${route ? 'style="display:none"' : ''}><span>Mundo virtual</span>${numArrows(`<input type="number" step="1" min="-1" data-field="world" value="${cp.world ?? -1}">`, { cpNudge: 1 }, 'Mundo virtual')}</label>
      </div>
    </div>

    ${isRace && !route ? `
    <div class="insp-section">
      <div class="insp-label">Race Checkpoint (Tipo 0 a 4 e Seta)</div>
      <label style="display:block; margin-bottom:6px;">Tipo (0 a 4)
        <select id="cpRaceType" style="width:100%;">
          ${RACE_CHECKPOINT_TYPES.map(t => `<option value="${t.id}" ${(cp.type ?? 0) === t.id ? 'selected' : ''}>${esc(t.name)} — ${esc(t.desc)}</option>`).join('')}
        </select>
      </label>
      <div class="insp-label" style="margin-top:8px;">Próximo Ponto (Next X, Y, Z para a seta)</div>
      <div class="pair">
        <label>Next X<input type="number" step="0.5" data-field="nextx" value="${fmt(cp.nextx ?? cp.x + 10, 2)}"></label>
        <label>Next Y<input type="number" step="0.5" data-field="nexty" value="${fmt(cp.nexty ?? cp.y, 2)}"></label>
        <label>Next Z<input type="number" step="0.5" data-field="nextz" value="${fmt(cp.nextz ?? cp.z, 2)}"></label>
      </div>
      <div class="mini-actions" style="margin-top:6px;">
        <button type="button" class="btn small" id="btnCpNextFromCam" title="Apontar a seta do Race Checkpoint para onde a câmera está olhando"><svg><use href="#i-focus"/></svg>Apontar para câmera</button>
        <button type="button" class="btn small" id="btnCpNextFromNextCp" title="Apontar automaticamente para o próximo Race Checkpoint da lista"><svg><use href="#i-pin"/></svg>Auto-apontar próximo</button>
      </div>
    </div>` : ''}

    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Linha de chegada" value="${esc(cp.comment || '')}" style="width:100%;">
    </div>

    <div class="insp-section">
      <details class="pawn-preview" open><summary>Código Pawn deste Checkpoint</summary>
        <pre class="code small" id="cpCode"></pre>
        <button type="button" class="btn small" id="btnCpCopy"><svg><use href="#i-copy"/></svg>Copiar Pawn</button>
      </details>
    </div>
  `;
}

// The arrows of the size (and the world) of a checkpoint: one step of the field, kept between its limits, as a change of it
function bindCpNudge() {
  $$('#inspector [data-cp-nudge]').forEach(btn => btn.addEventListener('click', () => {
    const inp = btn.closest('.num-step')?.querySelector('input');
    if (!inp) return;
    let v = (parseFloat(inp.value) || 0) + (+inp.step || 1) * (+btn.dataset.stepDir || 1);
    if (inp.min !== '') v = Math.max(+inp.min, v);
    if (inp.max !== '') v = Math.min(+inp.max, v);
    inp.value = String(Math.round(v * 100) / 100);
    inp.dispatchEvent(new Event('change'));
  }));
}

function bindCheckpoint(cp) {
  bindCommon();
  bindSpeedControls();
  bindCpNudge();
  bindStringFields(cp.uid);
  const uid = cp.uid, project = app.editor.findProjectOf(uid) || app.project;
  if (routeSection(cp)) bindRouteSection(cp, renderInspector);
  else {
    bindAction(cp, project, renderInspector);
    bindMenu(cp, project, renderInspector);
  }
  bindVecArrows(uid, project);
  const radarIcon = $('#cpRadarIcon');
  if (radarIcon) radarIcon.onchange = () => project.updateItems('Alterar ícone no radar', [uid], (o) => { o.radarIcon = radarIcon.checked; });

  $$('#inspector [data-cp-kind]').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.cpKind;
      project.updateItems('Alterar Categoria Checkpoint', [uid], (o) => {
        o.cpKind = k;
        o.isRace = (k === 'race');
        if (k === 'race' && (o.nextx === undefined || (o.nextx === o.x && o.nexty === o.y))) {
          o.nextx = o.x + 15;
          o.nexty = o.y;
          o.nextz = o.z;
        }
      });
      app.editor.syncAll();
      renderInspector();
    };
  });

  const selRaceType = $('#cpRaceType');
  if (selRaceType) {
    selRaceType.onchange = () => {
      const t = parseInt(selRaceType.value, 10) || 0;
      project.updateItems('Alterar Tipo Race Checkpoint', [uid], (o) => { o.type = t; });
      app.editor.syncAll();
      renderInspector();
    };
  }

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (['world', 'interior'].includes(field)) val = Math.trunc(val);
      if (field === 'size') { val = Math.min(100, Math.max(1, val)); inp.value = fmt(val, 2); } // the game has no checkpoint smaller than 1.0
      project.updateItems(`Editar ${field}`, [uid], (o) => { o[field] = val; });
      app.editor.syncAll();
      updateCheckpointCode(project.find(uid));
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    sp.addEventListener('pointerdown', () => { before = [project.snapshot(uid)]; }, { capture: true });
    const speed = app.editor.transformSpeed?.move || 1.0;
    bindScrub(sp, {
      step: 0.05 * speed,
      get: () => project.find(uid)?.[field] || 0,
      set: (val) => { const o = project.find(uid); if (!o) return; o[field] = val; app.editor.syncAll(); updateValues(); },
      done: () => { if (before) project.record(`Editar ${field}`, before, [project.snapshot(uid)]); before = null; },
    });
  });

  const btnNextCam = $('#btnCpNextFromCam');
  if (btnNextCam) {
    btnNextCam.onclick = () => {
      const pt = app.editor.pointInFront(12);
      project.updateItems('Apontar Race Checkpoint', [uid], (o) => {
        o.nextx = pt.x;
        o.nexty = pt.y;
        o.nextz = pt.z;
      });
      app.editor.syncAll();
      renderInspector();
      toast('Seta apontada para a posição da câmera');
    };
  }

  const btnNextAuto = $('#btnCpNextFromNextCp');
  if (btnNextAuto) {
    btnNextAuto.onclick = () => {
      const list = project.checkpoints || [];
      const idx = list.findIndex(c => c.uid === uid);
      const nextCp = list[idx + 1] || list[0];
      if (nextCp && nextCp.uid !== uid) {
        project.updateItems('Auto-apontar Race Checkpoint', [uid], (o) => {
          o.nextx = nextCp.x;
          o.nexty = nextCp.y;
          o.nextz = nextCp.z;
        });
        app.editor.syncAll();
        renderInspector();
        toast('Seta apontada para o próximo Checkpoint!');
      } else {
        toast('Crie outro Checkpoint para apontar automaticamente', 'warn');
      }
    };
  }

  updateCheckpointCode(cp);
  const copyBtn = $('#btnCpCopy');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = $('#cpCode')?.textContent;
      if (code) { copyText(code); toast('Código Pawn do Checkpoint copiado!'); }
    };
  }
}

function updateCheckpointCode(cp) {
  const codeEl = $('#cpCode');
  if (!codeEl || !cp) return;
  if (cp.cpKind === 'race') {
    codeEl.textContent = `SetPlayerRaceCheckpoint(playerid, ${cp.type ?? 0}, ${cp.x.toFixed(4)}, ${cp.y.toFixed(4)}, ${cp.z.toFixed(4)}, ${(cp.nextx ?? cp.x).toFixed(4)}, ${(cp.nexty ?? cp.y).toFixed(4)}, ${(cp.nextz ?? cp.z).toFixed(4)}, ${(cp.size ?? 4.0).toFixed(2)});`;
  } else {
    codeEl.textContent = `SetPlayerCheckpoint(playerid, ${cp.x.toFixed(4)}, ${cp.y.toFixed(4)}, ${cp.z.toFixed(4)}, ${(cp.size ?? 4.0).toFixed(2)});`;
  }
}

// ===========================================================================
// MapIcons (SetPlayerMapIcon 0-63)
// ===========================================================================
function mapIconInspector(mi) {
  const info = getMapIconInfo(mi.type ?? 0);
  const iconUrl = getMapIconUrl(mi.type ?? 0);
  return `
    <div class="insp-title">
      <img src="${iconUrl}" alt="" width="44" height="44" style="image-rendering:pixelated; background:var(--asphalt-800); padding:6px; border-radius:8px; border:1px solid var(--line); cursor:pointer;" id="imgMiThumb" title="Clique para trocar o MapIcon">
      <div>
        <div class="insp-name">MapIcon #${mi.type ?? 0}</div>
        <div class="insp-sub"><span class="tag">${esc(info.name)}</span></div>
      </div>
    </div>
    <button type="button" class="btn danger block" data-act="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar MapIcon</button>
    ${scopeSection()}
    <div class="insp-section"><div class="insp-label"><span>Posição</span>${poseButtons('pos')}</div>${vecInputs('', ['x', 'y', 'z'], [mi.x, mi.y, mi.z], 0.5)}</div>
    ${speedSection()}
    ${actionGrid()}

    <div class="insp-section">
      <div class="insp-label">Ícone do Mapa (ID 0 a 63)</div>
      <button type="button" class="btn primary small block" id="btnPickMapIcon" style="margin-bottom:8px;"><svg><use href="#i-search"/></svg>Escolher MapIcon (Lista Visual)</button>
      <button type="button" class="btn small block" id="btnOpenMiRadar" style="margin-bottom:8px;"><svg><use href="#i-pin"/></svg>Abrir Editor 2D de MapIcons</button>
      <label>MarkerType (0-63)<input type="number" step="1" min="0" max="63" data-field="type" value="${mi.type ?? 0}"></label>
      <label data-mp style="margin-top:6px;">Estilo (0-3)
        <select id="miStyleSelect" style="width:100%;">
          ${MAPICON_STYLES.map(s => `<option value="${s.id}" ${(mi.style ?? 0) === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
      </label>
      <div class="pair" style="margin-top:6px;">
        <label data-mp>Cor Hex (ID 0)<input type="text" id="miColorHex" value="${'0x' + ((mi.color ?? 0xFF0000FF) >>> 0).toString(16).toUpperCase().padStart(8, '0')}" style="font-family:monospace;"></label>
        <label data-mp>Stream Dist.<input type="number" step="10" min="10" data-field="streamDist" value="${mi.streamDist ?? 200}"></label>
      </div>
    </div>

    <div class="insp-section" data-mp><div class="insp-label">Comentário / Anotação (Pawn)</div>
      <input type="text" data-field-str="comment" placeholder="// Ex: Pizzaria" value="${esc(mi.comment || '')}" style="width:100%;">
    </div>

    <div class="insp-section">
      <details class="pawn-preview" open><summary>Código Pawn deste MapIcon</summary>
        <pre class="code small" id="miCode"></pre>
        <button type="button" class="btn small" id="btnMiCopy"><svg><use href="#i-copy"/></svg>Copiar Pawn</button>
      </details>
    </div>
  `;
}

function bindMapIcon(mi) {
  bindCommon();
  bindSpeedControls();
  bindStringFields(mi.uid);
  const uid = mi.uid, project = app.editor.findProjectOf(uid) || app.project;
  bindVecArrows(uid, project);

  const openPicker = () => {
    openMapIconPickerModal(mi.type ?? 0, (newType) => {
      project.updateItems('Alterar Ícone MapIcon', [uid], (o) => { o.type = newType; });
      app.editor.syncAll();
      renderInspector();
    });
  };
  const btnPick = $('#btnPickMapIcon');
  if (btnPick) btnPick.onclick = openPicker;
  const imgThumb = $('#imgMiThumb');
  if (imgThumb) imgThumb.onclick = openPicker;

  const btnRadar = $('#btnOpenMiRadar');
  if (btnRadar) {
    btnRadar.onclick = () => {
      $('#btnMapIcons')?.click();
    };
  }

  const styleSel = wrapSelect($('#miStyleSelect'));
  if (styleSel) {
    styleSel.onchange = () => {
      const st = parseInt(styleSel.value, 10) || 0;
      project.updateItems('Alterar Estilo MapIcon', [uid], (o) => { o.style = st; });
      updateMapIconCode(project.find(uid));
    };
  }

  const colInp = $('#miColorHex');
  if (colInp) {
    colInp.onchange = () => {
      const res = parseAndNormalizeHexColor(colInp.value, 1);   // (#RRGGBB is an opaque color)
      if (res) {
        project.updateItems('Alterar Cor MapIcon', [uid], (o) => { o.color = res.num; });
        colInp.value = res.hexPrefixed;
        app.editor.syncAll();
        updateMapIconCode(project.find(uid));
      }
    };
  }

  $$('#inspector [data-field]').forEach(inp => {
    inp.addEventListener('change', () => {
      const field = inp.dataset.field;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val)) { inp.value = fmt(project.find(uid)?.[field]); return; }
      if (field === 'type') val = Math.max(0, Math.min(63, Math.trunc(val)));
      project.updateItems(`Editar ${field}`, [uid], (o) => { o[field] = val; });
      app.editor.syncAll();
      renderInspector();
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  });

  $$('#inspector [data-scrub]').forEach(sp => {
    const field = sp.dataset.scrub;
    let before = null;
    sp.addEventListener('pointerdown', () => { before = [project.snapshot(uid)]; }, { capture: true });
    const speed = app.editor.transformSpeed?.move || 1.0;
    bindScrub(sp, {
      step: 0.05 * speed,
      get: () => project.find(uid)?.[field] || 0,
      set: (val) => { const o = project.find(uid); if (!o) return; o[field] = val; app.editor.syncAll(); updateValues(); },
      done: () => { if (before) project.record(`Editar ${field}`, before, [project.snapshot(uid)]); before = null; },
    });
  });

  updateMapIconCode(mi);
  const copyBtn = $('#btnMiCopy');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = $('#miCode')?.textContent;
      if (code) { copyText(code); toast('Código Pawn do MapIcon copiado!'); }
    };
  }
}

function updateMapIconCode(mi) {
  const codeEl = $('#miCode');
  if (!codeEl || !mi) return;
  const list = app.project.mapIcons || [];
  const iconIdx = Math.max(0, list.findIndex(x => x.uid === mi.uid)) % 100;
  const colHex = '0x' + ((mi.color ?? 0) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  codeEl.textContent = `SetPlayerMapIcon(playerid, ${iconIdx}, ${mi.x.toFixed(4)}, ${mi.y.toFixed(4)}, ${mi.z.toFixed(4)}, ${mi.type ?? 0}, ${colHex}, ${mi.style ?? 0});`;
}


