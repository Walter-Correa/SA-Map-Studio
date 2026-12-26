// SPDX-License-Identifier: MPL-2.0
// Copy and paste. The items copied from the map (Ctrl+C) are pasted in this project or in another one (Ctrl+V): a small box asks where, in the same place,
// in front of the camera or where the user clicks. Ctrl+Shift+V goes straight to the click. A building of the game that was moved takes along what makes it one: the original gone and its LOD. The position and the rotation of an
// item can be copied to others, and three numbers pasted in X, Y or Z fill the three fields. What was copied stays after the editor is closed.
import { app, $, $$, esc, plural, store, toast, copyText } from './common.js';
import { t } from './i18n.js';
import { relinkItems, dropLostLinks, dropLostCameras } from '../editor/project.js';
import { takeParts, backParts } from '../editor/groupKeep.js';
import { nameCopies } from '../editor/builtNames.js';
import { modelsOfItems, modelRef } from '../editor/ownModels.js';
import { adoptModels } from './customModels.js';
import { withLinked, placeSet, relative } from './prefabs.js';
import { worldItem } from '../editor/lodLink.js';

const SIMPLE = new Set(['gangZones']);            // copied as they are, with no place in the 3D to follow the mouse
const sameSpot = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.3;
const gone = (p, r) => p.removed.some(o => o.model === r.model && sameSpot(o, r));
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------------------  items

// The buildings of the game chosen in the map, as objects
function fromWorld() {
  return app.editor.worldSelection.map(worldItem);
}

export function copySelection() {
  const ed = app.editor, p = app.project, sel = ed.selectedItems();
  const items = sel.length
    ? [...withLinked(sel.filter(s => !SIMPLE.has(s.kind))), ...sel.filter(s => SIMPLE.has(s.kind))].map(s => ({ ...clone(s.item), kind: s.kind }))
    : fromWorld();
  if (!items.length) return false;
  // what left the map when these buildings became objects
  const removed = [];
  for (const o of items) for (const g of [o.origin, o.lod?.origin]) {
    const r = g && p.removed.find(r => sameSpot(r, g) && !removed.some(x => x.model === r.model && sameSpot(x, r)));
    if (r) removed.push({ kind: 'removed', model: r.model, x: r.x, y: r.y, z: r.z, radius: r.radius, name: r.name });
  }
  const parts = takeParts(p, items);                              // (only some pieces of a construction: they are not another construction)
  const clip = { items, removed, parts, models: modelsOfItems(p.customModels, items).map(modelRef) };
  try { localStorage.setItem('samap.clip', JSON.stringify(clip)); } catch { toast('A seleção é grande demais para copiar. Use Salvar como conjunto.', 'warn', 5000); return true; }
  toast(t('Copiado: {0}. Ctrl+V cola, também em outro projeto, e você escolhe onde.', plural(items.length, 'item', 'itens')), 'ok', 4500);
  return true;
}

// The copied items that exist in this mode, ready to be made, with how many stayed out
function clipItems() {
  const clip = store.get('clip', null), p = app.project, sp = p.mode === 'sp';
  if (!Array.isArray(clip?.items) || !clip.items.length) { toast('Nada copiado ainda: selecione itens e aperte Ctrl+C', 'warn'); return null; }
  if (app.editor.isProjectReadonly(p)) { toast('Esse projeto está como não editável', 'warn'); return null; }
  const items = clip.items.filter(it => !(sp && ['labels', 'gangZones', 'bounds'].includes(it.kind)) && !(it.kind === 'spawns' && (!sp || p.spawns?.length)));
  if (!items.length) { toast('Os itens copiados não existem neste modo', 'warn'); return null; }
  return { clip, items, left: clip.items.length - items.length };
}
const leftText = (n) => (n ? ' ' + plural(n, 'item não existe neste modo e ficou de fora.', 'itens não existem neste modo e ficaram de fora.') : '');

export function pasteItems() {
  const c = clipItems();
  if (!c) return;
  const p = app.project, { clip, items, left } = c, uids = new Set(items.map(i => i.uid));
  adoptModels(clip.models, items);
  const extra = [];
  for (const o of items) {
    delete o.projectId; delete o.raw;
    if (o.route && !p.races?.some(r => r.uid === o.route)) delete o.route;
    if (o.attach?.to && !uids.has(o.attach.to) && !p.find(o.attach.to)) delete o.attach;
    dropLostLinks(o, (u) => uids.has(u) || !!p.find(u));            // (in another project the areas and the targets of the actions may not be there)
    dropLostCameras(o, p);                                           // (nor the cameras)
    // The building itself, where this project does not have it yet: the original goes out here too. Else it is one more copy of it
    if (o.origin && p.objects.some(x => x.origin && x.origin.file === o.origin.file && x.origin.idx === o.origin.idx)) o.origin = null;
    else if (o.origin) for (const r of clip.removed || []) if ([o.origin, o.lod?.origin].some(g => g && sameSpot(g, r)) && !gone(p, r)) extra.push(clone(r));
  }
  const back = backParts(p, items, clip.parts);
  relinkItems(items);
  back();
  nameCopies(p, items);
  const made = p.addItems(items.length > 1 ? `Colar ${items.length} itens` : 'Colar', [...extra, ...items]);
  const mine = new Set(items.map(i => i.uid)), chosen = made.filter(u => mine.has(u));
  if (items.some(i => i.kind === 'checkpoints')) app.editor.refreshCheckpointsChain();
  app.editor.cancelPlacing();
  app.editor.select(chosen);
  toast(plural(items.length, 'item colado no mesmo lugar.', 'itens colados no mesmo lugar.') + leftText(left), 'ok', left ? 5000 : 2800);
}

// ---------------------------------------------------------------------------  where to paste

const PLACES = [
  { id: 'same', icon: 'i-copy', name: 'No mesmo lugar', run: () => pasteItems() },
  { id: 'camera', icon: 'i-camera', name: 'Na frente da câmera', run: () => pasteAtMouse(true) },
  { id: 'click', icon: 'i-cursor', name: 'Clicar no mapa', run: () => pasteAtMouse() },
];
let box = null;

function closeBox() {
  if (!box) return;
  box.remove(); box = null;
  window.removeEventListener('keydown', boxKey, true);
  window.removeEventListener('pointerdown', boxOut, true);
}
const choose = (id) => { closeBox(); store.set('pasteAt', id); PLACES.find(p => p.id === id).run(); };
const boxOut = (e) => { if (!box.contains(e.target)) closeBox(); };

// While the box is open the keys are only for it
function boxKey(e) {
  const buttons = $$('button', box), i = buttons.indexOf(document.activeElement);
  e.stopImmediatePropagation();
  if (e.key === 'Tab') return;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
  e.preventDefault();
  if (e.repeat) return;                           // (Ctrl+V held down does not answer the box)
  if (e.key === 'Escape') closeBox();
  else if (['1', '2', '3'].includes(e.key)) choose(PLACES[e.key - 1].id);
  else if (e.key === 'Enter' || e.key === ' ' || (e.ctrlKey && e.key.toLowerCase() === 'v')) choose(PLACES[Math.max(0, i)].id);
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') buttons[(Math.max(0, i) + (e.key === 'ArrowDown' ? 1 : 2)) % 3].focus();
}

export function askPaste() {
  const c = clipItems();
  if (!c || box) return;
  const dom = app.vp.renderer.domElement, host = dom.parentElement, area = dom.getBoundingClientRect(), at = app.editor.lastPointer;
  if (!c.items.some(i => !SIMPLE.has(i.kind))) { pasteItems(); return; }       // (the zones have their own place)
  const last = PLACES.findIndex(p => p.id === store.get('pasteAt', 'same'));
  box = document.createElement('div');
  box.className = 'paste-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', t('Onde colar'));
  box.innerHTML = `<b>${esc(t('Onde colar?'))}</b>${PLACES.map((p, i) => `<button type="button" class="btn" data-at="${p.id}"><svg><use href="#${p.icon}"/></svg><span>${esc(t(p.name))}</span><kbd>${i + 1}</kbd></button>`).join('')}
    <small>${esc(t('Ctrl+V de novo repete a última escolha. Esc fecha.'))}</small>`;
  host.appendChild(box);
  // beside the mouse when it is over the map, without leaving it
  const inside = at && at.clientX >= area.left && at.clientX <= area.right && at.clientY >= area.top && at.clientY <= area.bottom;
  const x = inside ? at.clientX - area.left + 10 : (area.width - box.offsetWidth) / 2, y = inside ? at.clientY - area.top + 10 : (area.height - box.offsetHeight) / 2;
  box.style.left = Math.max(8, Math.min(x, area.width - box.offsetWidth - 8)) + 'px';
  box.style.top = Math.max(8, Math.min(y, area.height - box.offsetHeight - 8)) + 'px';
  for (const type of ['pointerdown', 'mousedown', 'wheel']) box.addEventListener(type, (e) => e.stopPropagation());
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-at]'); if (b) choose(b.dataset.at); });
  window.addEventListener('keydown', boxKey, true);
  window.addEventListener('pointerdown', boxOut, true);
  $$('button', box)[Math.max(0, last)].focus();
}

// Follows the mouse until a click puts the items there. here: they go at once to the surface in front of the camera
export function pasteAtMouse(here = false) {
  const c = clipItems();
  if (!c) return;
  const items = c.items.filter(i => !SIMPLE.has(i.kind));
  if (!items.length) { pasteItems(); return; }
  // the areas and the targets of the actions that this project has stay linked, as in a paste in the same place
  const has = (u) => !!app.project.find(u);
  placeSet({ name: t('Itens copiados'), items: relative(items, true, has).map(o => dropLostCameras(o, app.project)), models: c.clip.models }, { ownGroups: true, here, keepOut: has });
}

// ---------------------------------------------------------------------------  position and rotation

// The buttons of the inspector beside "Position" and "Rotation" (what: pos or rot)
export const poseButtons = (what) => {
  const [copy, paste] = what === 'pos' ? [t('Copiar a posição'), t('Colar a posição copiada')] : [t('Copiar a rotação'), t('Colar a rotação copiada')];
  return `<span class="pose-btns"><button type="button" class="btn icon small" data-pose-copy="${what}" title="${copy}" aria-label="${copy}"><svg><use href="#i-copy"/></svg></button>
    <button type="button" class="btn icon small" data-pose-paste="${what}" title="${paste}" aria-label="${paste}"><svg><use href="#i-in"/></svg></button></span>`;
};

const center = (items) => ['x', 'y', 'z'].map(k => items.reduce((s, i) => s + (+i.item[k] || 0), 0) / items.length);
const text = (v) => v.map(n => (Math.round(n * 1e4) / 1e4).toString()).join(', ');

function copyPose(what) {
  const items = app.editor.selectedItems();
  if (!items.length) return;
  const i = items[0].item, v = what === 'pos' ? center(items) : [i.rx || 0, i.ry || 0, i.rz || 0];
  store.set('clipPose', { ...store.get('clipPose', {}), [what]: v });
  copyText(text(v));
  toast(what === 'pos' ? t('Posição copiada: {0}', text(v)) : t('Rotação copiada: {0}', text(v)));
}

function pastePose(what, v = store.get('clipPose', {})[what]) {
  const ed = app.editor, items = ed.selectedItems();
  if (!items.length) return;
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) { toast(what === 'pos' ? 'Nenhuma posição copiada ainda' : 'Nenhuma rotação copiada ainda', 'warn'); return; }
  if (what === 'pos') {
    const c = center(items);
    ed.nudge(v[0] - c[0], v[1] - c[1], v[2] - c[2]);
  } else {
    const byProject = new Map();
    for (const s of items) { const p = ed.findProjectOf(s.uid); if (!byProject.has(p)) byProject.set(p, []); byProject.get(p).push(s.uid); }
    for (const [p, uids] of byProject) p.updateItems('Colar rotação', uids, (o) => { if ('rx' in o) { o.rx = v[0]; o.ry = v[1]; } if ('rz' in o) o.rz = v[2]; ed.keepAttached(o); });
  }
  ed.attachGizmo(); ed.refreshSelectionBoxes();
}

// Three numbers in a text: "x, y, z", as /save and other programs write them. A fourth one (an angle) is left out
export function threeNumbers(s) {
  const n = String(s).match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
  return n.length >= 3 && n.length <= 4 ? n.slice(0, 3) : null;
}

export function setupClipboard() {
  const root = $('#inspector');
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pose-copy], [data-pose-paste]');
    if (!b) return;
    if (b.dataset.poseCopy) copyPose(b.dataset.poseCopy); else pastePose(b.dataset.posePaste);
  });
  root.addEventListener('paste', (e) => {
    const f = e.target.dataset?.field, v = threeNumbers(e.clipboardData?.getData('text') || '');
    if (!v || !/^r?[xyz]$/.test(f || '') || !$$(`[data-field="${f[0] === 'r' ? 'rx' : 'x'}"]`, root).length) return;
    e.preventDefault();
    e.target.blur();
    pastePose(f[0] === 'r' ? 'rot' : 'pos', v);
  });
}
