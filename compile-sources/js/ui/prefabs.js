// SPDX-License-Identifier: MPL-2.0
// Prefabs: a set of project items saved under a name in the data folder (data/prefabs), to be placed again in any
// project and in either mode. Every kind of item can go in (objects with their materials and texts, vehicles, pickups,
// 3D texts...); the positions are kept relative to the middle of the set's floor. What is attached to the chosen items,
// and the vehicles their NPCs use, go with them, linked as they were. A prefab can also be made from
// Pawn code pasted in, updated with a new selection, renamed, and have items taken out. In the catalog the Prefabs
// shortcut lists them; a prefab chosen there follows the mouse until a click drops it.
import * as THREE from 'three';
import { app, toast, showPrompt, showConfirm, esc, plural, modelLabel, fileJson } from './common.js';
import { t } from './i18n.js';
import { newGroupId, prepareImportItems, relinkItems, dropLostLinks, dropLostCameras } from '../editor/project.js';
import { takeParts } from '../editor/groupKeep.js';
import { nameCopies } from '../editor/builtNames.js';
import { importAny } from '../editor/importers.js';
import { modelsOfItems, modelRef, linkModels, followModels } from '../editor/ownModels.js';
import { adoptModels } from './customModels.js';
import { moveRouteBy } from '../editor/moveRoute.js';

const POS_KINDS = new Set(['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds']);
const DROP = ['origin', 'projectId', 'raw'];                  // what belongs to the project (the uid stays: it names the item to the others of the set)
const D2R = Math.PI / 180;
const KIND_LABEL = { objects: 'Objeto', vehicles: 'Veículo', actors: 'Actor', labels: 'Texto 3D', pickups: 'Pickup', checkpoints: 'Checkpoint', mapIcons: 'MapIcon', spawns: 'Spawn', areas: 'Área', bounds: 'Limite do mundo' };
const KIND_ICON = { objects: 'i-cube', vehicles: 'i-car', actors: 'i-actor', labels: 'i-text3d', pickups: 'i-diamond', checkpoints: 'i-flag', mapIcons: 'i-map', spawns: 'i-user', areas: 'i-area', bounds: 'i-bounds' };
let cache = null;

export async function listPrefabs(force = false) {
  if (cache && !force) return cache;
  try { const r = await (await fetch('/api/prefabs', { cache: 'no-store' })).json(); cache = Array.isArray(r.prefabs) ? r.prefabs : []; } catch { cache = []; }
  return cache;
}

// Goes through the links of an item to other items (what it is attached to, the vehicles of its NPC): to(uid) gives the
// uid to use, or nothing to undo the link
// has(uid): the links of the areas and of the actions that stay (by default those that to() keeps)
function relink(o, to, has = (u) => !!to(u)) {
  if (o.attach?.to) { const v = to(o.attach.to); if (v) o.attach.to = v; else delete o.attach; }
  const n = o.npc;
  if (n) {
    if (n.vehicle?.uid) { const v = to(n.vehicle.uid); if (v) n.vehicle.uid = v; else n.vehicle = null; }
    if (n.surf?.uid) { const v = to(n.surf.uid); if (v) n.surf.uid = v; else n.surf = null; }
    for (const p of n.points || []) for (const a of p.acts || []) if (a.veh) a.veh = to(a.veh) || '';
  }
  dropLostLinks(o, has);                                          // the areas and what the actions change
  return o;
}
const linksOf = (o) => { const out = []; relink(JSON.parse(JSON.stringify(o)), (u) => { out.push(u); return u; }); return out; };

// The selected items and what goes with them: what is attached to them (and to that, and so on) and the vehicles (or
// what they stand on) that their NPCs use, with what is attached to those too
export function withLinked(sel) {
  const all = new Map(), kids = new Map();
  for (const k of POS_KINDS) for (const item of app.project[k] || []) {
    all.set(item.uid, { uid: item.uid, kind: k, item });
    const to = item.attach?.to;
    if (to) { if (!kids.has(to)) kids.set(to, []); kids.get(to).push(item.uid); }
  }
  const out = new Map(sel.map(s => [s.item.uid, s])), queue = [...out.keys()];
  while (queue.length) {
    const s = out.get(queue.pop());
    for (const u of [...(kids.get(s.item.uid) || []), ...(s.item.npc ? linksOf({ npc: s.item.npc }) : [])]) {
      if (!out.has(u) && all.has(u)) { out.set(u, all.get(u)); queue.push(u); }
    }
  }
  return [...out.values()];
}

// The name of the file a prefab is kept in (as the server cleans it up), to know when two names are the same file
const fileKey = (name) => String(name).replace(/[^\p{L}\p{N}_\-. ()]+/gu, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80).toLowerCase();

// The groups that travel in a prefab even when the others do not: a construction of the room builder (its plan, so it can be changed
// after it is placed) and its furniture
export function keptGroups(items) {
  const ids = new Set();
  for (const it of items) {
    const g = it.group;
    if (g?.gen?.type !== 'rooms') continue;
    ids.add(g.id);
    if (g.gen.params?.plan?.furn) ids.add(g.gen.params.plan.furn);
  }
  return ids;
}

// The items relative to the middle of their floor, ready to save (groups: they keep theirs; else only the constructions keep theirs)
// keepOut(uid): an item out of the set that the links of the areas and the actions may keep pointing to (a paste in the project that has it)
export function relative(items, groups = false, keepOut = null) {
  const keep = keptGroups(items);
  const box = new THREE.Box3();
  for (const it of items) box.expandByPoint(new THREE.Vector3(it.x, it.y, it.z));
  const c = box.getCenter(new THREE.Vector3());
  c.z = box.min.z;
  const inSet = new Set(items.map(it => it.uid).filter(Boolean));
  return items.map(it => {
    const o = JSON.parse(JSON.stringify(it));
    for (const k of DROP) delete o[k];
    o.x = +(o.x - c.x).toFixed(4); o.y = +(o.y - c.y).toFixed(4); o.z = +(o.z - c.z).toFixed(4);
    relink(o, (u) => (inSet.has(u) ? u : null), (u) => inSet.has(u) || !!keepOut?.(u));   // the links to items out of the set do not travel
    moveRouteBy(o, (q) => ({ x: q.x - c.x, y: q.y - c.y, z: q.z - c.z }));
    if (o.gate) { o.gate.ox -= c.x; o.gate.oy -= c.y; o.gate.oz -= c.z; }
    if (!groups && !keep.has(o.group?.id)) delete o.group;
    return o;
  });
}

// The own models a prefab uses are named in it: models is the list the ids of the items come from
async function savePrefab(name, items, models = []) {
  const body = { name, items, models: modelsOfItems(models, items).map(modelRef), made: new Date().toISOString().slice(0, 10) };
  const r = await fetch('/api/prefabs/' + encodeURIComponent(name), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: fileJson(body) });
  if (!r.ok) throw new Error('save');
  cache = null;
  app.emit('prefabs');
}

// Saves a prefab under a (maybe new) name; the old file goes away only when the new name is another file
async function storePrefab(oldName, name, items, models) {
  await savePrefab(name, items, models);
  if (oldName && fileKey(oldName) !== fileKey(name)) {
    await fetch('/api/prefabs/' + encodeURIComponent(oldName), { method: 'DELETE' }).catch(() => {});
    cache = null;
    app.emit('prefabs');
  }
}

// The items of a prefab with the ids its own models have here; lost: the models that are nowhere
function localSet(pf) {
  const res = linkModels(pf.models, app.project.lostModels, app.project.knownModels);
  const items = followModels(JSON.parse(JSON.stringify(pf.items)), res);
  items.forEach((it, i) => { if (!it.uid) it.uid = 'pf' + i; });     // (saved before the items had them)
  return { items, lost: res.lost };
}
const localItems = (pf) => localSet(pf).items;
// New items of the open project joined to a prefab
function joinItems(pf, fresh) {
  const { items, lost } = localSet(pf);
  return { items: items.concat(JSON.parse(JSON.stringify(fresh))), models: [...app.project.customModels, ...lost] };
}

// Kind and model of an item: how the items of a prefab are matched with the items of the map
const sig = (it) => `${it.kind || 'objects'}:${(it.kind === 'actors' ? it.skin : it.model) ?? ''}`;

// Items that turn around Z (the others only move)
const ROT_KINDS = new Set(['objects', 'vehicles', 'actors', 'spawns', 'areas']);
const normDeg = (v) => +((((v % 360) + 360) % 360).toFixed(4));
const rotXY = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const r4 = (v) => +(+v || 0).toFixed(4);

// A copy of an item without what belongs to its project (its group...); its links are seen to by who calls it
function clean(it, keep) {
  const o = JSON.parse(JSON.stringify(it));
  for (const k of DROP) delete o[k];
  if (!keep?.has(o.group?.id)) delete o.group;
  return o;
}

// Turns an item by `turn` degrees around Z (around the point 0,0) and then moves it by d; its targets (move, gate) go with it
function moveItem(o, turn, d) {
  const a = turn * D2R;
  [o.x, o.y] = rotXY(+o.x || 0, +o.y || 0, a);
  o.x = r4(o.x + d.x); o.y = r4(o.y + d.y); o.z = r4((+o.z || 0) + d.z);
  if (turn && ROT_KINDS.has(o.kind || 'objects')) o.rz = normDeg((+o.rz || 0) + turn);
  // (the stops of an object that moves by stages, or the target of an old movement)
  moveRouteBy(o, (q) => { const [x, y] = rotXY(q.x, q.y, a); return { x: x + d.x, y: y + d.y, z: q.z + d.z }; }, turn);
  if (turn && o.move?.stops) o.move.stops.forEach((q, k) => { if (k) q.rz = normDeg(q.rz); });
  else if (turn && Number.isFinite(o.move?.targetRz) && o.move.targetRz !== -1000) o.move.targetRz = normDeg(o.move.targetRz);
  if (o.gate) {
    [o.gate.ox, o.gate.oy] = rotXY(+o.gate.ox || 0, +o.gate.oy || 0, a);
    o.gate.ox = r4(o.gate.ox + d.x); o.gate.oy = r4(o.gate.oy + d.y); o.gate.oz = r4((+o.gate.oz || 0) + d.z);
    if (turn && Number.isFinite(o.gate.orz)) o.gate.orz = normDeg(o.gate.orz + turn);
  }
  return o;
}

// Where a copy of a prefab sits in the map: the turn (degrees around Z) and the move that put its saved items onto
// items of the map. Each map item like the prefab's rarest one is tried as its place; the one that lines up the most
// items wins (on a tie, the one nearest to `near`). Null when fewer than half of the items (at least one) line up.
function findPlacement(pfItems, mapItems, near = null) {
  if (!pfItems.length || !mapItems.length) return null;
  const bySig = new Map();
  for (const m of mapItems) { const k = sig(m); if (!bySig.has(k)) bySig.set(k, []); bySig.get(k).push(m); }
  let anchor = null, few = Infinity;
  for (const p of pfItems) { const n = bySig.get(sig(p))?.length || 0; if (n && n < few) { few = n; anchor = p; } }
  if (!anchor) return null;
  let best = null;
  for (const c of bySig.get(sig(anchor))) {
    const turn = ROT_KINDS.has(anchor.kind || 'objects') ? normDeg((+c.rz || 0) - (+anchor.rz || 0)) : 0;
    const a = turn * D2R;
    const [ax, ay] = rotXY(+anchor.x || 0, +anchor.y || 0, a);
    const T = { x: c.x - ax, y: c.y - ay, z: c.z - (+anchor.z || 0) };
    const used = new Map();                                     // item of the map -> the item of the prefab it lines up with
    for (const p of pfItems) {
      const [px, py] = rotXY(+p.x || 0, +p.y || 0, a);
      const m = (bySig.get(sig(p)) || []).find(m => !used.has(m) && Math.hypot(m.x - px - T.x, m.y - py - T.y, m.z - (+p.z || 0) - T.z) < 0.05);
      if (m) used.set(m, p);
    }
    const dist = near ? Math.hypot(T.x - near.x, T.y - near.y) : 0;
    if (!best || used.size > best.used.size || (used.size === best.used.size && dist < best.dist)) best = { turn, T, used, dist };
  }
  return best && best.used.size >= Math.max(1, Math.ceil(pfItems.length / 2)) ? best : null;
}

// The items of the selection (map coordinates) that a prefab does not have yet, in the prefab's own coordinates. The
// copy of the prefab is looked for in the selection and, when the selection has only new items, among the project's
// objects placed from it. Without a copy, the new items go around the middle of the prefab.
function newItemsFor(pf, world) {
  const mine = localItems(pf);
  let pl = findPlacement(mine, world);
  if (!pl) {
    const copies = (app.project.objects || []).filter(o => o.group?.name === pf.name).map(o => ({ ...o, kind: 'objects' }));
    const box = new THREE.Box3();
    for (const w of world) box.expandByPoint(new THREE.Vector3(w.x, w.y, w.z));
    pl = findPlacement(mine.filter(i => (i.kind || 'objects') === 'objects'), copies, box.getCenter(new THREE.Vector3()));
  }
  const fresh = pl ? world.filter(w => !pl.used.has(w)) : world;
  const keep = keptGroups(fresh);
  const items = pl ? fresh.map(w => moveItem(moveItem(clean(w, keep), 0, { x: -pl.T.x, y: -pl.T.y, z: -pl.T.z }), -pl.turn, { x: 0, y: 0, z: 0 })) : relative(fresh);
  // their links: to one another, or to the item of the prefab that the one in the map lines up with; then names of their own
  const own = new Set(fresh.map(w => w.uid)), lined = new Map(pl ? [...pl.used].map(([m, p]) => [m.uid, p.uid]) : []);
  for (const o of items) relink(o, (u) => (own.has(u) ? u : lined.get(u)));
  relinkItems(items);
  return { items, found: !!pl };
}

// What some items ([{ uid, kind, item }]) are in a prefab, with what goes with them: { sel, world (where they are on the map), items (around their middle) }
function setOf(chosen) {
  const sel = withLinked(chosen), world = sel.map(s => ({ ...s.item, kind: s.kind }));
  takeParts(app.project, world);                      // (only some pieces of a construction: they go as loose items)
  return { sel, world, items: relative(world) };
}

// The prefabs without windows, for the AI (js/ai/library.js). The items are the ones of the open project
export const setsNow = {
  sameFile: (a, b) => fileKey(a) === fileKey(b),
  // what the saved items of some uids would be; empty when none of them has a place on the map
  of: (uids) => setOf(uids.map(uid => ({ uid, kind: app.project.kindOf(uid), item: app.project.find(uid) })).filter(s => s.item && POS_KINDS.has(s.kind))),
  save: (name, set, old = null) => storePrefab(old, name, set.items, app.project.customModels),
  // the items the prefab does not have yet go into it. Gives { n, found: was a copy of it on the map? }
  async add(pf, set) { const { items, found } = newItemsFor(pf, set.world); if (items.length) { const all = joinItems(pf, items); await storePrefab(null, pf.name, all.items, all.models); } return { n: items.length, found }; },
  keep: (pf, items, name = pf.name) => storePrefab(pf.name, name, items, pf.models),
  async code(name, code) { const items = await codeItems(code); if (items.length) await savePrefab(name, relative(items)); return items.length; },
  remove: eraseSet, itemText,
};

// The selection as a new prefab, or added to (or in place of) one that already exists
export async function saveSelectionAsPrefab() {
  const chosen = app.editor.selectedItems().filter(s => POS_KINDS.has(s.kind));
  if (!chosen.length) { toast('Selecione os itens que vão formar o conjunto', 'warn'); return; }
  const { sel, world, items } = setOf(chosen);
  const list = [...await listPrefabs(true)];
  // The prefab most of the selected items were placed from goes first in the list
  const from = new Map();
  for (const s of sel) { const g = s.item.group?.name; if (g) from.set(g, (from.get(g) || 0) + 1); }
  const best = [...from.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).find(n => list.some(p => p.name === n));
  if (best) list.sort((a, b) => (b.name === best) - (a.name === best));
  const plans = new Map();
  const addPlan = (pf) => { if (!plans.has(pf.name)) plans.set(pf.name, newItemsFor(pf, world)); return plans.get(pf.name); };
  const res = await saveBox(items, list, addPlan);
  if (!res) return;
  try {
    const own = app.project.customModels;
    if (!res.pf) { await storePrefab(null, res.name, items, own); toast(t('Conjunto "{0}" salvo', res.name)); return; }
    const joined = res.mode === 'add' ? joinItems(res.pf, addPlan(res.pf).items) : { items, models: own };
    await storePrefab(null, res.pf.name, joined.items, joined.models);
    toast(t('Conjunto "{0}" atualizado', res.pf.name));
  } catch { toast('Não foi possível salvar o conjunto', 'warn'); }
}

// The save window: a name for a new prefab, or one of the existing ones to update. An update adds the new items of
// the selection (the default: nothing goes out) or replaces every item. While a prefab is chosen the name field is
// dimmed; clicking it goes back to making a new one.
function saveBox(items, list, addPlan) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog pf-dialog';
    dlg.innerHTML = `<form method="dialog" class="dialog-body">
      <header class="dialog-head"><h2>Salvar como conjunto</h2><button class="btn icon" type="button" data-r="0" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></header>
      <p class="dialog-text">${plural(items.length, 'item vai para o conjunto. Ele fica disponível em todos os projetos.', 'itens vão para o conjunto. Ele fica disponível em todos os projetos.')}</p>
      <label class="pf-field"><span>Nome</span><input class="pf-name" type="text" maxlength="80" spellcheck="false" placeholder="Ex: Banca de jornal"></label>
      ${list.length ? `<div class="pf-sub">Ou escolha um conjunto para atualizar com a seleção:</div>
      <div class="pf-pick">${list.map(p => `<button type="button" class="pf-opt" data-name="${esc(p.name)}"><span>${esc(p.name)}</span><small>${esc(plural(p.items.length, 'item', 'itens'))}</small></button>`).join('')}</div>
      <div class="pf-modes" hidden><button type="button" class="pf-mode active" data-mode="add">Adicionar os itens novos</button><button type="button" class="pf-mode" data-mode="replace">Substituir tudo</button></div>` : ''}
      <p class="pf-diff" hidden></p>
      <footer class="dialog-foot"><button type="button" class="btn ghost" data-r="0">Cancelar</button><button type="button" class="btn primary" data-r="1">Criar</button></footer></form>`;
    document.body.appendChild(dlg);
    const input = dlg.querySelector('.pf-name'), diff = dlg.querySelector('.pf-diff'), ok = dlg.querySelector('[data-r="1"]');
    const modes = dlg.querySelector('.pf-modes');
    let chosen = null, mode = 'add';
    const update = () => {
      dlg.querySelectorAll('.pf-opt').forEach(b => b.classList.toggle('active', !!chosen && b.dataset.name === chosen.name));
      dlg.querySelectorAll('.pf-mode').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
      input.classList.toggle('pf-off', !!chosen);
      input.readOnly = !!chosen;
      if (modes) modes.hidden = !chosen;
      let text = '', can = true;
      if (chosen && mode === 'add') {
        const plan = addPlan(chosen);
        if (!plan.items.length) { text = t('A seleção não tem itens novos para o conjunto "{0}".', chosen.name); can = false; }
        else {
          text = t('Itens novos que entram no conjunto "{0}": {1}. Os que ele já tem ({2}) ficam.', chosen.name, plan.items.length, chosen.items.length);
          if (!plan.found) text += ' ' + t('Não achei uma cópia do conjunto no mapa: os itens novos ficam em volta do meio dele.');
        }
      } else if (chosen) {
        text = t('Os itens do conjunto "{0}" ({1}) saem e entram os da seleção ({2}).', chosen.name, chosen.items.length, items.length);
      } else {
        const k = fileKey(input.value.trim());
        const same = k ? list.find(p => fileKey(p.name) === k) : null;
        if (same) { text = t('Já existe um conjunto "{0}". Escolha-o na lista para atualizar.', same.name); can = false; }
        else can = !!input.value.trim();
      }
      diff.hidden = !text;
      diff.textContent = text;
      ok.textContent = !chosen ? t('Criar') : (mode === 'add' ? t('Adicionar ao conjunto') : t('Substituir o conjunto'));
      ok.disabled = !can;
    };
    const done = (go) => {
      dlg.close(); dlg.remove();
      resolve(go ? (chosen ? { pf: chosen, mode } : { name: input.value.trim() }) : null);
    };
    dlg.addEventListener('click', (e) => {
      const opt = e.target.closest('.pf-opt');
      if (opt) { const pf = list.find(p => p.name === opt.dataset.name); chosen = chosen === pf ? null : pf; update(); if (chosen) input.blur(); return; }
      const md = e.target.closest('.pf-mode');
      if (md) { mode = md.dataset.mode; update(); return; }
      const b = e.target.closest('[data-r]');
      if (b && !b.disabled) done(b.dataset.r === '1');
    });
    // Clicking the dimmed name field leaves the chosen prefab: back to making a new one
    const leave = () => { if (chosen) { chosen = null; update(); } };
    input.addEventListener('pointerdown', leave);
    input.addEventListener('focus', leave);
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); if (!ok.disabled) done(true); });
    input.addEventListener('input', update);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    update();
    dlg.showModal();
    input.focus();
  });
}

// The items of some Pawn code
async function codeItems(code) {
  let res;
  try { res = await importAny(new TextEncoder().encode(code), { filename: 'prefab.pwn', gd: app.gd }); } catch { res = null; }
  return res ? prepareImportItems([...POS_KINDS].flatMap(k => (res[k] || []).map(o => ({ ...o, kind: k })))) : [];
}
// A prefab from Pawn code (CreateObject, CreateDynamicObject, materials, vehicles...)
export async function prefabFromPawn() {
  const code = await pawnBox();
  if (!code) return;
  const items = await codeItems(code);
  if (!items.length) { toast('Não achei itens nesse código', 'warn'); return; }
  const name = (await showPrompt({ title: 'Nome do conjunto', desc: plural(items.length, 'item lido do código.', 'itens lidos do código.'), value: '', placeholder: 'Ex: Posto de gasolina' }))?.trim();
  if (!name) return;
  const list = await listPrefabs();
  if (list.some(p => fileKey(p.name) === fileKey(name)) && !(await showConfirm(t('Já existe um conjunto "{0}". Substituir?', name)))) return;
  try { await savePrefab(name, relative(items)); toast(t('Conjunto "{0}" salvo', name)); }
  catch { toast('Não foi possível salvar o conjunto', 'warn'); }
}

function pawnBox() {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    dlg.innerHTML = `<form method="dialog" class="dialog-body">
      <header class="dialog-head"><h2>Conjunto a partir de código</h2></header>
      <p class="dialog-text">Cole as linhas de Pawn, como CreateObject, CreateDynamicObject, SetObjectMaterial e CreateVehicle.</p>
      <textarea class="pf-code" spellcheck="false" placeholder="CreateDynamicObject(19379, ...);"></textarea>
      <footer class="dialog-foot"><button type="button" class="btn ghost" data-r="0">Cancelar</button><button type="button" class="btn primary" data-r="1">Ler o código</button></footer></form>`;
    document.body.appendChild(dlg);
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1' ? dlg.querySelector('textarea').value : ''); });
    dlg.addEventListener('cancel', () => done(''));
    dlg.showModal();
  });
}

// The lowest point of the set, in the saved coordinates: each model's box turned like its item (actors stand on
// their feet, markers on their point). Null when nothing in the set has a floor (3D texts only).
async function setBottom(items) {
  const models = app.models;
  const boxed = items.filter(it => ['objects', 'vehicles'].includes(it.kind || 'objects'));
  await Promise.all([...new Set(boxed.map(it => it.model))].map(id => models.getModel(id)));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let min = Infinity;
  for (const it of items) {
    const kind = it.kind || 'objects';
    if (kind === 'objects' || kind === 'vehicles') {
      const box = models.ready.get(it.model)?.userData.box;
      if (!box || box.isEmpty()) { min = Math.min(min, it.z); continue; }
      e.set((it.rx || 0) * D2R, (it.ry || 0) * D2R, (it.rz || 0) * D2R, 'ZXY');
      m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e), one);
      min = Math.min(min, box.clone().applyMatrix4(m).min.z);
    } else if (kind === 'actors') min = Math.min(min, it.z - 1);       // a person stands 1 m above the ground in the game
    else if (kind === 'pickups') min = Math.min(min, it.z - 0.98);
    else if (kind !== 'labels') min = Math.min(min, it.z);
  }
  return Number.isFinite(min) ? min : null;
}

// Placing a prefab: like the catalog's items, the set follows the mouse over the map, standing on the surface, until a
// click drops it as a group, already selected. Shift + click drops one and keeps going, R/X turn it (Shift + R the
// other way), Esc or the right button stop. The editor's own clicks and keys are held back while it is placing.
let placing = null;

// The id shown for an item: its model (a skin for actors), or null for the kinds without one
const thumbId = (it) => { const k = it.kind || 'objects'; return k === 'actors' ? (it.skin ?? 0) : (['objects', 'vehicles', 'pickups'].includes(k) ? it.model : null); };

// The picture that follows the mouse: the models of the set (shared with the cache, never disposed) and a small dot
// for the items without one
export async function buildGhost(items) {
  const models = app.models;
  const ids = [...new Set(items.map(thumbId).filter(id => id !== null && id !== undefined))];
  await Promise.all(ids.map(id => Promise.race([models.getModel(id).catch(() => null), new Promise(r => setTimeout(r, 8000))])));
  const ghost = new THREE.Group();
  const dot = new THREE.SphereGeometry(0.2, 12, 8), dotMat = new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0.6, depthWrite: false });
  for (const it of items) {
    const id = thumbId(it);
    const m = (id !== null && id !== undefined && models.instantiate(id)) || new THREE.Mesh(dot, dotMat);
    const holder = new THREE.Group();
    holder.rotation.order = 'ZXY';
    holder.position.set(+it.x || 0, +it.y || 0, +it.z || 0);
    holder.rotation.set((+it.rx || 0) * D2R, (+it.ry || 0) * D2R, (+it.rz || 0) * D2R);
    holder.add(m);
    ghost.add(holder);
  }
  ghost.traverse(o => { o.userData.noPick = true; });
  ghost.userData.dispose = () => { dot.dispose(); dotMat.dispose(); };
  return ghost;
}

export async function insertPrefab(name) {
  const pf = (await listPrefabs()).find(p => p.name === name);
  if (pf) await placeSet(pf);
}

// A set of items ({ name, items, models }) that follows the mouse until a click drops it. ownGroups: the items keep the groups they have, and do not
// become one
// here: it is dropped at once on the surface the camera looks at, without waiting for a click
export async function placeSet(pf, { ownGroups = false, here = false, keepOut = null } = {}) {
  const ed = app.editor, project = app.project;
  if (ed.isProjectReadonly(project)) { toast('Esse projeto está como não editável', 'warn'); return; }
  stopPlacingPrefab();
  ed.cancelPlacing();
  const kept = fitting(pf, project);
  if (!kept.length) { toast(t('Nenhum item do conjunto "{0}" existe neste modo.', pf.name), 'warn'); return; }   // nothing was placed
  adoptModels(pf.models, kept);                                 // its own models take the ids they have here
  const token = {};
  placing = token;
  const bottom = await setBottom(kept);
  const ghost = here ? new THREE.Group() : await buildGhost(kept);
  if (here) ghost.userData.dispose = () => {};
  if (placing !== token) { ghost.userData.dispose(); return; }
  // Until the mouse moves over the map, the set stands where the camera looks (a wall hit takes the ground at its foot)
  const at = ed.surfaceAhead(15, 300).point;
  Object.assign(token, { pf, ownGroups, keepOut, kept, left: pf.items.length - kept.length, lift: bottom === null ? 0 : -bottom, ghost, rz: 0, at, down: null });
  if (here) { dropPrefab(false); return; }
  ed.vp.scene.add(ghost);
  ed.clearSelection();                                          // no gizmo while placing (the dropped set is selected)
  ed.tc.detach();
  moveGhost();
  const dom = ed.vp.renderer.domElement;
  dom.style.cursor = 'copy';
  token.listeners = [
    [window, 'pointerdown', onDown], [window, 'pointerup', onUp], [window, 'dblclick', onCanvasOnly],
    [window, 'contextmenu', onCanvasOnly], [window, 'keydown', onKey], [dom, 'pointermove', onMove],
  ];
  for (const [el, ev, fn] of token.listeners) el.addEventListener(ev, fn, true);
  token.onPlacing = () => { if (ed.placing) stopPlacingPrefab(); };      // an item of the catalog takes over
  ed.addEventListener('placing', token.onPlacing);
  const h = document.getElementById('placingHint');
  if (h) {
    h.innerHTML = `Posicionando <b>${esc(setName(token))}</b>. Clique para soltar, Shift + clique para soltar vários, R ou X para girar, Esc para cancelar.`;
    h.hidden = false;
  }
}

const setName = (pl) => (pl.ownGroups ? pl.pf.name : t('Conjunto: {0}', pl.pf.name));

export function stopPlacingPrefab() {
  const pl = placing;
  placing = null;
  if (!pl?.ghost) return;
  const ed = app.editor;
  ed.vp.scene.remove(pl.ghost);
  pl.ghost.userData.dispose();
  for (const [el, ev, fn] of pl.listeners || []) el.removeEventListener(ev, fn, true);
  ed.removeEventListener('placing', pl.onPlacing);
  ed.vp.renderer.domElement.style.cursor = '';
  if (!ed.placing) { const h = document.getElementById('placingHint'); if (h) h.hidden = true; ed.attachGizmo(); }
}

function moveGhost() {
  const pl = placing;
  if (!pl?.ghost) return;
  pl.ghost.position.set(pl.at.x, pl.at.y, pl.at.z + pl.lift);
  pl.ghost.rotation.set(0, 0, pl.rz * D2R);
  pl.ghost.updateMatrixWorld(true);
}

const onCanvas = (e) => e.target === app.editor?.vp.renderer.domElement;
function onCanvasOnly(e) { if (placing?.ghost && onCanvas(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }

function onMove(e) {
  const pl = placing, ed = app.editor;
  if (!pl?.ghost) return;
  const p = ed.surfacePoint(e, pl.ghost, true).point.clone();
  if (ed.snap?.enabled) { p.x = Math.round(p.x / ed.snap.move) * ed.snap.move; p.y = Math.round(p.y / ed.snap.move) * ed.snap.move; }
  pl.at = p;
  moveGhost();
}

function onDown(e) {
  const pl = placing;
  if (!pl?.ghost || !onCanvas(e)) return;
  if (e.button === 2) { e.preventDefault(); e.stopImmediatePropagation(); stopPlacingPrefab(); return; }
  if (e.button !== 0) return;                                  // the middle button still moves the camera
  e.preventDefault(); e.stopImmediatePropagation();
  pl.down = { x: e.clientX, y: e.clientY };
}

function onUp(e) {
  const pl = placing;
  if (!pl?.ghost || e.button !== 0 || !pl.down) return;
  const moved = Math.hypot(e.clientX - pl.down.x, e.clientY - pl.down.y) > 4;
  pl.down = null;
  e.stopImmediatePropagation();
  if (!moved && onCanvas(e)) dropPrefab(e.shiftKey);
}

function onKey(e) {
  const pl = placing;
  if (!pl?.ghost || e.target?.closest?.(['input', 'textarea', 'select', '[contenteditable]'].join(','))) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') stopPlacingPrefab();
  else if (k === 'r' || k === 'x') { pl.rz = normDeg(pl.rz + (e.shiftKey ? -15 : (k === 'x' ? 90 : 15))); moveGhost(); }
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
}

// The items of a set ({ pf, kept, ownGroups, keepOut }) turned and taken to d, ready for the project: a group of their own each time
function itemsAt(pl, rz, d, project) {
  const id = newGroupId();
  const kept = keptGroups(pl.kept);                   // (a construction keeps its own group: its plan stays editable)
  const items = relinkItems(pl.kept.map(it => {
    const o = moveItem(JSON.parse(JSON.stringify(it)), rz, d);
    if (!pl.ownGroups && (o.kind || 'objects') === 'objects' && !kept.has(o.group?.id)) o.group = { id, name: pl.pf.name };
    return o;
  }));
  nameCopies(project, items);
  const mine = new Set(items.map(o => o.uid));
  if (!pl.ownGroups) for (const o of items) dropLostCameras(o, project);          // (the cameras of the project the set was saved in)
  for (const o of items) relink(o, (u) => (mine.has(u) ? u : null), (u) => mine.has(u) || !!pl.keepOut?.(u));   // (an item taken out of the set leaves nothing pointing to it)
  return items;
}
// The items of a set that exist in this mode, without its own links to files
const fitting = (pf, project) => JSON.parse(JSON.stringify(pf.items)).filter(it => !(project.mode === 'sp' && (it.kind === 'labels' || it.kind === 'bounds')) && !(it.kind === 'spawns' && (project.mode !== 'sp' || project.spawns?.length)));   // (a project has one spawn point)
// A prefab standing at d ({ x, y, z }: the ground there), as items for the project (the control by AI)
export async function prefabItems(pf, rz, d, project) {
  const kept = fitting(pf, project);
  adoptModels(pf.models, kept);
  const bottom = await setBottom(kept);
  return itemsAt({ pf, kept }, rz, { x: d.x, y: d.y, z: d.z - (bottom ?? 0) }, project);
}

// Drops the set where the ghost is: a group of its own each time, turned like the ghost
function dropPrefab(keep) {
  const pl = placing, ed = app.editor, project = app.project;
  if (!pl?.ghost) return;
  if (ed.isProjectReadonly(project)) { toast('Esse projeto está como não editável', 'warn'); stopPlacingPrefab(); return; }
  const items = itemsAt(pl, pl.rz, { x: pl.at.x, y: pl.at.y, z: pl.at.z + pl.lift }, project);
  const uids = project.addItems(pl.ownGroups ? 'Colar' : setName(pl), items);
  const { pf, left } = pl;
  if (!keep) { stopPlacingPrefab(); ed.select(uids); }
  if (pl.ownGroups) { toast(plural(items.length, 'item colado', 'itens colados') + (left ? '. ' + plural(left, 'item não existe neste modo e ficou de fora.', 'itens não existem neste modo e ficaram de fora.') : '')); return; }
  toast(left ? t('Conjunto "{0}" colocado. {1} itens não existem neste modo e ficaram de fora.', pf.name, left) : t('Conjunto "{0}" colocado', pf.name));
}

export async function deletePrefab(name) {
  if (await showConfirm(t('Apagar o conjunto "{0}"? Os projetos que já usam as peças não mudam.', name))) await eraseSet(name);
}
async function eraseSet(name) {
  await fetch('/api/prefabs/' + encodeURIComponent(name), { method: 'DELETE' }).catch(() => {});
  cache = null;
  app.emit('prefabs');
}

// A new name for a prefab (asks before taking the place of another one)
export async function renamePrefab(name) {
  const pf = (await listPrefabs(true)).find(p => p.name === name);
  if (!pf) return;
  const to = (await showPrompt({ title: 'Renomear conjunto', desc: t('Novo nome para o conjunto "{0}":', name), value: name, placeholder: 'Ex: Banca de jornal' }))?.trim();
  if (!to || to === name) return;
  if (!(await canTake(name, to))) return;
  try { await storePrefab(name, to, pf.items, pf.models); toast(t('Conjunto renomeado para "{0}"', to)); }
  catch { toast('Não foi possível salvar o conjunto', 'warn'); }
}

// Whether a name can be used: another prefab with it is replaced only after asking
async function canTake(oldName, name) {
  const other = (await listPrefabs()).find(p => p.name !== oldName && fileKey(p.name) === fileKey(name));
  return !other || showConfirm(t('Já existe um conjunto "{0}". Substituir?', other.name));
}

// What an item of a prefab is, in one line
function itemText(it) {
  const kind = it.kind || 'objects';
  if (kind === 'objects' || kind === 'vehicles' || kind === 'pickups') return `${modelLabel(it.model)} (${it.model})`;
  if (kind === 'actors') return `${t('Skin')} ${it.skin ?? 0}`;
  if (kind === 'labels') return String(it.text || '').replace(/\{[0-9a-f]{6}\}/gi, '').slice(0, 60);
  if (kind === 'mapIcons') return `#${it.type ?? it.markertype ?? 0}`;
  if (kind === 'areas' || kind === 'bounds') return it.name || '';
  return '';
}

// The edit window: the name and the items, which can be taken out
export async function editPrefab(name) {
  const pf = (await listPrefabs(true)).find(p => p.name === name);
  if (!pf) return;
  const res = await editBox(pf);
  if (!res) return;
  if (res.name !== name && !(await canTake(name, res.name))) return;
  try { await storePrefab(name, res.name, res.items, pf.models); toast(t('Conjunto "{0}" salvo', res.name)); }
  catch { toast('Não foi possível salvar o conjunto', 'warn'); }
}

function editBox(pf) {
  return new Promise((resolve) => {
    let items = pf.items.slice();
    const shown = new Map(localItems(pf).map((it, i) => [pf.items[i], it]));          // what is shown of each item (ids of this project)
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog pf-dialog';
    dlg.innerHTML = `<form method="dialog" class="dialog-body">
      <header class="dialog-head"><h2>Editar conjunto</h2><button class="btn icon" type="button" data-r="0" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></header>
      <label class="pf-field"><span>Nome</span><input class="pf-name" type="text" maxlength="80" spellcheck="false"></label>
      <div class="pf-sub pf-count"></div>
      <div class="pf-items"></div>
      <footer class="dialog-foot"><button type="button" class="btn ghost" data-r="0">Cancelar</button><button type="button" class="btn primary" data-r="1">Salvar</button></footer></form>`;
    document.body.appendChild(dlg);
    const input = dlg.querySelector('.pf-name'), box = dlg.querySelector('.pf-items'), ok = dlg.querySelector('[data-r="1"]');
    input.value = pf.name;
    const render = () => {
      dlg.querySelector('.pf-count').textContent = items.length === pf.items.length ? plural(items.length, 'item', 'itens')
        : t('{0} itens (saem {1})', items.length, pf.items.length - items.length);
      box.innerHTML = items.map((it, i) => {
        const kind = it.kind || 'objects', id = thumbId(shown.get(it) || it), url = id !== null && id !== undefined ? app.thumbs.url(id) : null;
        const pic = id === null || id === undefined ? `<span class="pf-thumb"><svg><use href="#${KIND_ICON[kind] || 'i-cube'}"/></svg></span>`
          : `<img class="pf-thumb${url ? '' : ' empty'}" data-tid="${esc(id)}" alt="" ${url ? `src="${url}"` : ''} decoding="async">`;
        return `<div class="pf-item">${pic}
          <span class="pf-item-text"><b>${esc(t(KIND_LABEL[kind] || kind))}</b> ${esc(itemText(it))}</span>
          <small>${[it.x, it.y, it.z].map(v => (+v || 0).toFixed(1)).join(', ')}</small>
          <button type="button" class="btn-alias" data-rm="${i}" title="Tirar do conjunto" aria-label="Tirar do conjunto"><svg><use href="#i-trash"/></svg></button></div>`;
      }).join('');
      // Pictures not drawn yet are drawn now and swapped in
      box.querySelectorAll('img.pf-thumb.empty').forEach(img => app.thumbs.request(+img.dataset.tid, (u) => { if (u && img.isConnected) { img.src = u; img.classList.remove('empty'); } }));
      ok.disabled = !items.length || !input.value.trim();
    };
    const done = (go) => { dlg.close(); dlg.remove(); resolve(go ? { name: input.value.trim(), items } : null); };
    dlg.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { items = items.filter((_, i) => i !== +rm.dataset.rm); render(); return; }
      const b = e.target.closest('[data-r]');
      if (b && !b.disabled) done(b.dataset.r === '1');
    });
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); if (!ok.disabled) done(true); });
    input.addEventListener('input', () => { ok.disabled = !items.length || !input.value.trim(); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    render();
    dlg.showModal();
  });
}

// The model shown for a prefab in the list: its most used object (or vehicle), or null for a set without models
export function prefabThumbModel(pf) {
  // a removed own model has no picture
  const { items: local, lost } = localSet(pf), away = new Set(lost.map(m => m.id));
  for (const kind of ['objects', 'vehicles']) {
    const list = local.filter(i => (i.kind || 'objects') === kind && !away.has(i.model));
    if (!list.length) continue;
    const count = new Map();
    for (const o of list) count.set(o.model, (count.get(o.model) || 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return null;
}

// The items of a prefab that have a model (actors with their skin), where they stand in it: the turning picture of the catalog
export function prefabModels(pf) {
  const { items, lost } = localSet(pf), away = new Set(lost.map(m => m.id));
  return items.map(it => ({ ...it, model: thumbId(it) ?? NaN })).filter(it => it.model !== '' && Number.isFinite(+it.model) && !away.has(it.model)).map(it => ({ ...it, model: +it.model }));
}

// The icon of a prefab without models: the kind most of its items are
export function prefabIcon(pf) {
  const count = new Map();
  for (const it of pf.items || []) count.set(it.kind || 'objects', (count.get(it.kind || 'objects') || 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  return (top && KIND_ICON[top[0]]) || 'i-layers';
}
