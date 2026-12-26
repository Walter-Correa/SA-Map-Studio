// SPDX-License-Identifier: MPL-2.0
import { uiLocale, t, onLanguageChange } from './i18n.js';
// Projects: autosave, open (saving and closing the current one), create, rename and delete.
import * as THREE from 'three';
import { Project, newModId } from '../editor/project.js';
import { sampMissing } from '../editor/importers.js';
import { sweepPics } from '../editor/radar.js';
import { sweepRefPics } from '../editor/refImages.js';
import { app, $, esc, plural, store, toast, showConfirm, fileJson } from './common.js';
import { AppLogger } from './logger.js';
import { importExtras } from './dialogs.js';
import { adoptModels, readModels, syncModels, moveModels } from './customModels.js';

let currentName = null;
let unsub = null;
const saveTimers = new Map();   // the projects with a save waiting (each one leaves the list when it is saved)

// Under the name of the project: "Salvo"; "Salvando", from the edit until the file is written (about a second after the last
// edit); "Não salvo", only while the file was changed outside the editor and waits for an answer; "Erro ao salvar" (tip: the reason)
function setSaveState(text, cls = '', tip = text) {
  const el = $('#saveState');
  if (!el) return;
  el.textContent = text;
  el.title = tip;                                          // an error may be longer than the room under the name
  el.className = 'save-state ' + cls;
}
export const isDirty = () => $('#saveState')?.classList.contains('dirty');

export function scheduleSave(project = app.project) {
  if (project === app.project) setSaveState('Salvando', 'dirty');
  if (saveTimers.has(project)) clearTimeout(saveTimers.get(project));
  const t = setTimeout(() => saveProject(project), 1200);
  saveTimers.set(project, t);
}

let chain = Promise.resolve();

export function saveProject(project, options = {}) {
  if (!project) return Promise.resolve();
  if (saveTimers.has(project)) {
    clearTimeout(saveTimers.get(project));
    saveTimers.delete(project);
  }
  chain = chain.then(() => doSave(project, options)).catch(() => false);
  return chain;
}

// Edit windows (TextDraws, MapIcons, GangZones) work directly on the project: while open, their changes are saved like any other
// (see lookForChanges); on closing (X, Done or Esc), what is not saved yet is saved right away, and the rest of the editor hears of
// the change if the window changed its items
export function autosaveOnClose(dialogEl, kind) {
  if (!dialogEl) return;
  let before = null;
  const snap = () => JSON.stringify(app.project?.[kind] || []);
  // The "open" attribute changes with any way of opening or closing the <dialog>
  new MutationObserver(() => {
    if (dialogEl.open) {
      if (before === null) before = snap();
      return;
    }
    const changed = before !== null && app.project && snap() !== before;
    before = null;
    if (!app.project || !app.initialProjectLoaded) return;
    if (changed || saveTimers.has(app.project) || (app.project.fileRev && isChanged(app.project))) saveProject(app.project);
    if (!changed) return;
    app.project.modified = true;
    app.emit('project-change', { type: 'edit', kind });
  }).observe(dialogEl, { attributes: true, attributeFilter: ['open'] });
}

// Windows and fields that change the project without telling it (no undo step of the map) would leave the change waiting: a moment
// after each click, choice or key typed in a field (not on the 3D view: what is done there tells; nor the keys that fly the camera),
// a changed project with no save on the way gets one. (Compared after the handlers ran: in the capture phase a picked <select>
// option is not applied yet)
let lookTimer = 0;
function lookForChanges(e) {
  if (e.target === app.vp?.renderer?.domElement) return;
  if (e.type === 'keyup' && !e.target?.closest?.('input, textarea, select, [contenteditable], dialog[open]')) return;
  clearTimeout(lookTimer);
  lookTimer = setTimeout(() => {
    // (only the project the editor opened and knows the file of: while it starts, the project there is a stand-in that must never be
    // saved, or it takes the place of the file of the one that opens)
    const p = app.project;
    if (!app.initialProjectLoaded || !p || p.placeholder || p.held || !p.fileRev || saveTimers.has(p)) return;
    if (saves % 2) { lookForChanges(e); return; }         // a save is on the way: looks again after it
    if (isChanged(p)) scheduleSave(p);
  }, 1000);
}
for (const ev of ['input', 'change', 'click', 'pointerup', 'keyup']) document.addEventListener(ev, lookForChanges, true);

const openOnes = () => [app.project, ...(app.editor?.extraProjects ? [...app.editor.extraProjects.values()].map(e => e.project) : [])];
// Before the page is loaded again (another mode or GTA folder): false while a question about a file is open, so nothing is lost
export const saveToLeave = async () => { await saveNow({ ask: true }); await Promise.all([...app.leaving].map(fn => fn())); return !openOnes().some(p => p?.held && isChanged(p)); };
// options: see doSave
export function saveNow(options = {}) {
  return Promise.all(openOnes().map(p => saveProject(p, options)));
}

// Selection that counts for resuming the project: only the project's own items. A world object, an item of a
// coexisting project or nothing selected (for example after deleting) leave the project with no selection.
function resumableSelection(project) {
  const ed = app.editor;
  if (!ed || ed.worldSelection?.length || ed.vegSelection?.length) return [];
  const sel = ed.selection || [];
  if (!sel.length || sel.some(u => !project.kindOf(u))) return [];
  return [...sel];
}

// A failed save is written in the logs with its reason: once, until a save of the project works or the reason changes
const saveErrors = new Map();                              // project name -> the last reason written
function logSaveError(name, reason) {
  const text = t('Erro ao salvar o projeto "{0}": {1}', name, reason);
  if (saveErrors.get(name) !== reason) AppLogger.record({ level: 'ERROR', message: text, source: 'projects' });
  saveErrors.set(name, reason);
  return text;
}

// What a project has that counts as a change (the camera and the selection do not). Some windows change it without telling, so it is
// compared as a whole, and only when the file is not the one the editor knows
// (a picture has an id made of its content, so the ids in the project are enough: this text stays in memory)
const textOf = (p) => JSON.stringify({ ...p.toJSON(), savedAt: 0, camera: 0, lastSelection: 0, refPics: undefined, radarPics: undefined });
const isChanged = (p) => textOf(p) !== p.savedText;

// force: writes over a file changed outside the editor (which goes to the Recycle Bin), or makes again one that was deleted; closing:
// the program is closing, so there is nobody to ask; ask: the user asked to save (a question already put aside comes back)
async function doSave(project, { force = false, closing = false, ask = false } = {}) {
  if (!project || project.placeholder) return;            // the empty map left by deleting the open project is saved only if the Projects window closes on it
  if (project.held && !force) {
    if (!isChanged(project)) { if (app.project === project) setSaveState('Salvo'); return true; }   // nothing of the editor is waiting: the file stays as it is
    if (!closing) { hold(project, project.held, ask); return false; }
    force = true;
  }
  if (app.project === project) setSaveState('Salvando', 'dirty');
  if (app.project === project) {
    const p = app.vp.camera.position;
    project.camera = { x: p.x, y: p.y, z: p.z, yaw: app.vp.fly.yaw, pitch: app.vp.fly.pitch };
    project.lastSelection = resumableSelection(project);
  }
  saves++;
  try {
    const text = textOf(project), body = fileJson(project.toJSON());
    const res = await fetch(projUrl(project.name) + (project.fileRev ? `&rev=${project.fileRev}` : '') + (force ? '&force=1' : ''), { method: 'POST', body });
    const j = await res.json().catch(() => null);
    if (res.status === 409) {                              // the file is not the one the editor knows
      if (j.state === 'moved') { await followFile(project, j.name); return doSave(project, { closing, ask }); }
      if (!isChanged(project)) { if (app.project === project) setSaveState('Salvo'); return true; }
      if (closing) return doSave(project, { force: true });
      hold(project, j, ask);
      return false;
    }
    if (!res.ok) throw new Error(j?.error || 'HTTP ' + res.status);
    saveErrors.delete(project.name);
    project.fileRev = j?.rev || '';
    project.savedText = text;
    delete project.held;
    syncModels(project);
    // (a change made while the file was written has its save on the way)
    if (app.project === project) { currentName = project.name; store.set(lastKey(), project.name); setSaveState(saveTimers.has(project) ? 'Salvando' : 'Salvo', saveTimers.has(project) ? 'dirty' : ''); }
    setBackup(project.name, null);
    app.emit('project-saved', project);
    return true;
  } catch (err) {
    const why = logSaveError(project.name, String(err?.message || err));
    if (app.project === project) setSaveState('Erro ao salvar', 'error', why);
    // Kept in the browser: restored on the next start if the file is still older than it (see restoreBackup)
    setBackup(project.name, { v: 2, at: Date.now(), name: project.name, mode: Project.defaultMode, project: project.toJSON() });
    return false;
  } finally { saves++; }
}

// ---- the file of an open project changed outside the editor

// project.held: what happened to the file and waits for an answer of the user ({ state: 'changed' or 'gone', rev, asked }); until
// then the project is not saved. The question comes once by itself, again when the file changes or when the user asks to save
let saves = 0, asking = false;
function hold(project, what, ask = false) {
  if (project.held !== what && (project.held?.state !== what.state || project.held.rev !== what.rev)) project.held = what;
  if (ask) project.held.asked = false;
  if (project === app.project && isChanged(project)) {
    setSaveState('Não salvo', 'dirty', t(what.state === 'gone' ? 'O arquivo do projeto foi apagado fora do editor. Use Ctrl+S para decidir o que fazer.' : 'O arquivo do projeto foi mudado fora do editor. Use Ctrl+S para decidir o que fazer.'));
  }
  setTimeout(() => askAboutFile(project));
}

async function askAboutFile(project) {
  const held = project.held;
  if (asking || !held || held.asked || !openOnes().includes(project) || document.querySelector('dialog[open]:not(#dlgProjects)')) return;
  asking = true;
  const note = (...list) => list.filter(Boolean).map(x => `<br><small>${esc(x)}</small>`).join('');
  try {
    const changed = isChanged(project);
    if (held.state === 'gone') {
      const again = await showConfirm(esc(t('O arquivo do projeto "{0}" foi apagado fora do editor.', project.name)) + note(t('Salvar de novo cria o arquivo outra vez. Fechar o projeto manda os modelos próprios dele para a Lixeira.')),
        { confirmText: 'Salvar de novo', cancelText: 'Fechar o projeto', html: true });
      if (again) await saveProject(project, { force: true });
      else if (again === null) held.asked = true;
      else await closeDeleted(project);
      return;
    }
    let wrong = '';
    try {
      const res = await fetch(projUrl(project.name));
      if (!res.ok) return;                                 // it went away meanwhile: the next look tells
      Project.fromJSON(await res.json());
    } catch (err) { wrong = String(err?.message || err); }
    const keepNote = t('Manter o do editor manda o arquivo mudado para a Lixeira.');
    const answer = wrong
      ? await showConfirm(esc(t('O arquivo do projeto "{0}" foi mudado fora do editor e não pode ser lido.', project.name)) + note(wrong, t('Corrija o arquivo e salve: o editor pergunta de novo.'), keepNote),
        { confirmText: 'Vou corrigir', cancelText: 'Manter o do editor', html: true })
      : await showConfirm(esc(t('O arquivo do projeto "{0}" foi mudado fora do editor.', project.name)) + note(t('Recarregar abre o que está no arquivo, e o desfazer começa de novo.'), changed && t('O que você mudou no editor e ainda não foi salvo vai para a Lixeira.'), keepNote),
        { confirmText: 'Recarregar do arquivo', cancelText: 'Manter o do editor', html: true });
    if (!openOnes().includes(project)) return;
    if (answer === false) await saveProject(project, { force: true });
    else if (answer === null || wrong) held.asked = true;
    else await reloadFile(project, changed);
  } catch (err) {
    held.asked = true;
    toast(t('Não deu certo: {0}', String(err?.message || err)), 'error', 6000);
  } finally { asking = false; }
}

async function reloadFile(project, changed) {
  if (changed) await fetch(projUrl(project.name) + '&bin=1', { method: 'POST', body: fileJson(project.toJSON()) });
  const next = await fetchProject(project.name);
  clearTimeout(saveTimers.get(project));
  saveTimers.delete(project);
  if (project === app.project) {
    const p = app.vp.camera.position;
    next.camera = { x: p.x, y: p.y, z: p.z, yaw: app.vp.fly.yaw, pitch: app.vp.fly.pitch };
    useProject(next, { keepCamera: true });
  } else {
    const entry = app.editor.extraProjects.get(project.name);
    app.editor.removeExtraProject(project.name);
    app.editor.addExtraProject(next, { readonly: !!entry?.readonly });
  }
  toast(t('Projeto "{0}" recarregado do arquivo', next.name));
}

// The user deleted the file and does not want it back: as when the project is deleted in the editor
async function closeDeleted(project) {
  clearTimeout(saveTimers.get(project));
  saveTimers.delete(project);
  if (project !== app.project) app.editor.removeExtraProject(project.name);
  await fetch(projUrl(project.name), { method: 'DELETE' });
  if (project !== app.project) return;
  const empty = new Project(await uniqueName(t('Meu mapa')));
  empty.placeholder = true;
  useProject(empty);
  openProjectsDialog();
}

// The name in the bar (the field is translate="no", so a name that is also an interface text, like "Meu mapa", is not
// translated there)
function showName(name) {
  const el = $('#projectName');
  if (!el) return;
  el.value = name;
  el.title = name;
  fitName();
}

// The card grows with the name, so the name is never cut; a name too long for the bar is shown in two smaller lines
// over the field (while it is edited, the field itself shows it)
const NAME_MAX_W = 220;
let nameCap = NAME_MAX_W;
const nameCtx = document.createElement('canvas').getContext('2d');
function fitName() {
  const el = $('#projectName'), card = el?.closest('.project-id'), view = $('#projectNameView');
  if (!card) return;
  const cs = getComputedStyle(el);
  nameCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const w = Math.ceil(nameCtx.measureText(el.value).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) + 2;
  const long = w > nameCap;
  card.style.setProperty('--name-w', Math.min(w, nameCap) + 'px');
  card.classList.toggle('long-name', long);
  if (!view) return;
  view.textContent = long ? el.value : '';
  // up to three lines fit the bar; a longer name gets smaller letters
  view.style.fontSize = view.style.lineHeight = '';
  if (long && view.scrollHeight > 33) { view.style.fontSize = '9px'; view.style.lineHeight = '9.5px'; }
}

// The top bar of the smallest windows asks for a narrower card (fitTopbar in topbar.js): the name then shows in two lines
// sooner. No width: the usual limit again.
export function capProjectName(px) {
  const cap = px ? Math.max(80, Math.min(NAME_MAX_W, Math.floor(px))) : NAME_MAX_W;
  if (cap === nameCap) return;
  nameCap = cap;
  fitName();
}

// The file has another name: so does the project
async function followFile(project, name) {
  const old = project.name, extra = app.editor?.extraProjects?.get(old);
  project.name = name;
  if (extra?.project === project) { app.editor.extraProjects.delete(old); app.editor.extraProjects.set(name, extra); }
  if (project === app.project) { showName(name); currentName = name; store.set(lastKey(), name); }
  setBackup(old, null);
  await moveModels(project.mode, old, name, true);
  app.emit('project-renamed', project);
  syncModels(project);
  toast(t('O arquivo do projeto "{0}" foi renomeado fora do editor. O projeto agora se chama "{1}".', old, name), 'ok', 8000);
}

// Every few seconds, while the editor is on the screen
function watchFiles() {
  const missing = new WeakMap();                           // a program may delete a file and write it again when it saves: gone is gone at the second look
  const look = async () => {
    // while a save is on the way the file may already be the new one and the editor not know its version yet: looks next time
    if (saves % 2) return;
    const list = openOnes().filter(p => p?.fileRev && !p.placeholder), before = saves;
    const sent = list.map(p => [p.mode === 'sp' ? 'sp' : 'mp', p.name, p.fileRev]);
    if (!list.length) return;
    const j = await (await fetch('/api/project_files', { method: 'POST', body: JSON.stringify({ open: sent }) })).json();
    if (!j.ok || saves !== before) return;                 // a save went by meanwhile
    for (const [i, p] of list.entries()) {
      const f = j.files[i];
      if (p.name !== sent[i][1] || p.fileRev !== sent[i][2] || !openOnes().includes(p)) continue;
      if (f.state !== 'gone') missing.delete(p);
      if (f.state === 'writing') continue;
      if (f.state === 'moved') { delete p.held; await followFile(p, f.name); }
      else if (f.state === 'same') { if (p.held) { delete p.held; if (isChanged(p)) scheduleSave(p); else if (p === app.project) setSaveState('Salvo'); } }
      else if (f.state === 'changed' || missing.get(p)) hold(p, f);
      else missing.set(p, true);
    }
  };
  const again = async () => {
    if (!document.hidden && !sessionLost) await look().catch(() => { /* the server is busy or closing: tried again */ });
    setTimeout(again, 3000);
  };
  setTimeout(again, 3000);
}

// Copies of the saves that failed, kept in the browser: one per project (name and mode), so a failed save of one project never
// takes the place of another's. The old single copy ("backup") moves into the list the first time it is read
const backupKey = (name, mode = Project.defaultMode) => (mode || 'mp') + ':' + safeName(name).toLowerCase();
function getBackups() {
  const all = store.get('backups', null);
  const list = all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  const old = store.get('backup', null);
  if (old) {
    if (old.v === 2 && old.project && old.name != null) {
      const k = backupKey(old.name, old.mode);
      if (!list[k] || !(list[k].at >= old.at)) list[k] = old;
    }
    store.set('backups', list);
    try { localStorage.removeItem('samap.backup'); } catch { /* no storage */ }
  }
  return list;
}
function setBackup(name, value, mode = Project.defaultMode) {
  const list = getBackups(), k = backupKey(name, mode);
  if (value) list[k] = value;
  else if (k in list) delete list[k];
  else return;
  if (store.set('backups', list) || !(value?.project?.refPics || value?.project?.radarPics)) return;
  // The browser's storage is full: the map is kept without the pictures of its reference images and of its radar
  const { refImages, refPics, radar, radarPics, ...rest } = value.project;
  list[k] = { ...value, project: rest };
  store.set('backups', list);
}

// The name of the project file: the same cleaning as the server's safe_name (letters and digits of any language, _ - . space and
// parentheses; anything else becomes _; no spaces or dots at the ends; at most 80 characters). The project's name is always this one,
// so the open project is the one in the list, and two names that make the same file are the same name
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export function safeName(name) {
  let s = String(name ?? '').normalize('NFC').replace(/[^\p{L}\p{N}_\-. ()]+/gu, '_').replace(/^[ .]+|[ .]+$/g, '');
  s = Array.from(s).slice(0, 80).join('') || 'sem_nome';
  // CON, NUL, COM1... are devices on Windows, not files: the server puts a _ before them (and so does the name here)
  if (WINDOWS_RESERVED.test(s.split('.')[0].trim())) s = '_' + s;
  return s;
}
// Windows does not tell "Casa" from "casa": the same file
export const sameName = (a, b) => a != null && b != null && safeName(a).toLowerCase() === safeName(b).toLowerCase();

// Each mode keeps its projects in its own folder (projects/multiplayer, projects/singleplayer)
const projUrl = (name) => '/api/projects/' + encodeURIComponent(name) + '?mode=' + Project.defaultMode;
const lastKey = () => (Project.defaultMode === 'sp' ? 'lastProjectSp' : 'lastProject');

export async function listProjects() {
  try {
    const data = await (await fetch('/api/projects?mode=' + Project.defaultMode)).json();
    // Each mode only sees its own projects
    data.projects = (data.projects || []).filter(p => (p.mode || 'mp') === Project.defaultMode);
    return data;
  } catch { return { projects: [], folder: '' }; }
}

export async function uniqueName(base) {
  const { projects } = await listProjects();
  const names = new Set(projects.map(p => safeName(p.name).toLowerCase()));
  base = safeName(base);
  let n = base, i = 2;
  while (names.has(n.toLowerCase())) {
    const suffix = ` ${i++}`;
    n = safeName(Array.from(base).slice(0, 80 - suffix.length).join('') + suffix);
  }
  return n;
}

async function fetchProject(name) {
  const res = await fetch(projUrl(name));
  if (!res.ok) throw new Error('Projeto não encontrado');
  const rev = res.headers.get('X-Rev') || '', data = await res.json();
  // the models of the project are in its own folder (what its map does not use leaves it now, when there is nothing to undo)
  const open = [app.project, ...[...(app.editor?.extraProjects?.values() || [])].map(e => e.project)].some(p => p && sameName(p.name, name));
  const p = Project.fromJSON(data, await readModels([Project.defaultMode, safeName(name)], (data.customModels || []).map(m => String(m?.asset || '')), !open));
  // The name inside the file can be one the file name does not match (made before the cleaning, or a file renamed by hand): the file wins
  p.name = sameName(p.name, name) ? safeName(p.name) : safeName(name);
  p.fileRev = rev;
  p.savedText = textOf(p);
  return p;
}

// A project from the data of another file of it (a version), with the models of its folder
export async function projectFromData(data, name) {
  return Project.fromJSON(data, await readModels([Project.defaultMode, safeName(name)], (data.customModels || []).map(m => String(m?.asset || '')), false));
}

// Opens data as a new project. Returns the name it got
export async function openAsNew(data, name) {
  const p = await projectFromData(data, app.project.name);
  p.name = await uniqueName(name);
  p.modId = newModId();                                      // (the installed mod stays with the original)
  p.example = '';
  return (await switchTo(p)).name;
}

// A save that failed left a copy in the browser: when it is still newer than the file (or the file is gone), it is saved back
async function restoreBackup() {
  const mine = Object.values(getBackups()).filter(b => (b?.mode || 'mp') === Project.defaultMode);
  if (!mine.length) return;
  const { projects } = await listProjects();
  for (const b of mine) {
    const file = projects.find(p => sameName(p.name, b.name));
    if (file && file.modified * 1000 >= b.at) { setBackup(b.name, null); continue; }
    try {
      const res = await fetch(projUrl(b.name), { method: 'POST', body: JSON.stringify(b.project) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      setBackup(b.name, null);
      toast(t('As alterações de "{0}" que não tinham sido salvas foram recuperadas.', b.name), 'ok', 8000);
    } catch { /* stays for the next start */ }
  }
}

// Camera on open or import: computes the center of all the project's items and focuses on the item closest to it
const SPATIAL_KINDS = ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'checkpoints', 'mapIcons', 'spawns', 'areas', 'bounds'];

export function projectFocusItem(p) {
  const items = SPATIAL_KINDS.flatMap(k => p?.[k] || [])
    .filter(o => Number.isFinite(o?.x) && Number.isFinite(o?.y) && Number.isFinite(o?.z));
  if (!items.length) return null;
  const c = items.reduce((a, o) => ({ x: a.x + o.x, y: a.y + o.y, z: a.z + o.z }), { x: 0, y: 0, z: 0 });
  c.x /= items.length; c.y /= items.length; c.z /= items.length;
  let nearest = items[0], best = Infinity;
  for (const o of items) {
    const d = (o.x - c.x) ** 2 + (o.y - c.y) ** 2 + (o.z - c.z) ** 2;
    if (d < best) { best = d; nearest = o; }
  }
  return nearest;
}

export function positionCameraOverProject(p) {
  if (!p) return;
  const focus = projectFocusItem(p);
  if (!focus) {
    if (p.camera) {
      const c = p.camera;
      app.vp.fly.setPose(new THREE.Vector3(c.x, c.y, c.z), c.yaw, c.pitch);
    }
    return;
  }
  const target = new THREE.Vector3(focus.x, focus.y, focus.z);
  app.vp.camera.position.set(focus.x, focus.y - 14, focus.z + 8);
  app.vp.fly.lookAt(target);
  app.streamer.invalidate();
}

// The pictures (of the radar and of reference) of the projects that were closed leave memory
function sweepPictures() {
  const used = new Set();
  for (const p of openOnes()) {
    const steps = [...p.undoStack, ...p.redoStack].map(o => [o.extras, o.states, o.meta?.before?.refImages, o.meta?.after?.refImages]);
    for (const id of JSON.stringify([p.radar, p.refImages, p._states?.refImages, steps]).match(/\b[pq][0-9a-f]{16}\b/g) || []) used.add(id);
  }
  sweepPics(used); sweepRefPics(used);
}

// Puts the project in the editor (the previous one must already have been saved)
// keepCamera: uses the camera saved in the project instead of focusing on the items' center
export function useProject(p, { keepCamera = false } = {}) {
  unsub?.();
  app.emit('project-closing');
  app.editor.cancelPlacing();
  app.project = p;
  unsub = p.on((ch) => { scheduleSave(); app.emit('project-change', ch); });
  app.editor.setProject(p);
  showName(p.name);
  const resume = (p.lastSelection || []).filter(u => p.kindOf(u));
  if (keepCamera && p.camera) app.vp.fly.setPose(new THREE.Vector3(p.camera.x, p.camera.y, p.camera.z), p.camera.yaw, p.camera.pitch);
  else if (resume.length && resume.length === p.lastSelection.length && resume.length <= 60) {
    // Resumes where it left off: selects the last items, turns on the gizmo and takes the camera to it (a big selection, like the one that Auto Criar
    // leaves, is not restored: it made the project take too long to open)
    app.editor.select(resume);
    app.editor.focusGizmo();
  } else positionCameraOverProject(p);
  app.streamer.invalidate();
  currentName = p.name;
  store.set(lastKey(), p.name);
  setSaveState('Salvo');
  app.emit('project', p);
  sweepPictures();
  syncModels(p);
  // Objects of SA-MP in a project, and SA-MP is not installed: they are not loaded
  const lost = sampMissing(p.objects, app.gd);
  if (lost) toast(t('Objetos do SA-MP não carregados porque o SA-MP não está instalado: {0}.', lost), 'warn', 12000);
}

// Opens another project: saves and closes the one that was open
export async function switchTo(nameOrProject) {
  const old = app.project;
  const saved = await saveNow({ ask: true });
  if (old && saved[0] === false) throw new Error(t('Não consegui salvar "{0}". Ele continua aberto.', old.name));
  const next = typeof nameOrProject === 'string' ? await fetchProject(nameOrProject) : nameOrProject;
  useProject(next);
  if (typeof nameOrProject !== 'string') await saveNow();
  if (old && !old.placeholder && !sameName(old.name, next.name)) toast(`"${old.name}" foi salvo e fechado. "${next.name}" está aberto.`, 'ok', 4000);
  return next;
}

export async function openInitialProject() {
  try { await restoreBackup(); } catch { /* the server is not answering: nothing to restore now */ }
  const last = store.get(lastKey(), null);
  if (last) { try { useProject(await fetchProject(last)); app.initialProjectLoaded = true; return; } catch { /* abre outro */ } }
  // Another project: the example of this version when the last one was the example it took the place of; otherwise the newest of the
  // user's. With only the example (the first launch), it opens at the camera saved in it
  const list = await listProjects(), replaced = !!last && (list.example?.was || []).some(n => sameName(n, last));
  const order = [...list.projects].sort((a, b) => (replaced ? b.example - a.example : a.example - b.example));
  for (const p of order) { try { useProject(await fetchProject(p.name), { keepCamera: !!p.example }); app.initialProjectLoaded = true; return; } catch { /* next */ } }
  useProject(new Project(t('Meu mapa')));
  saveNow();
  app.initialProjectLoaded = true;
}

export async function renameProject(newName) {
  const project = app.project;
  newName = newName.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
  if (!newName || safeName(newName) === project.name) { showName(project.name); return; }
  const oldName = project.name, old = currentName;
  // Only the case changes ("casa" -> "Casa"): the same file, which must not be deleted afterwards
  const sameFile = sameName(newName, oldName);
  newName = sameFile ? safeName(newName) : await uniqueName(newName);
  project.name = newName;
  showName(newName);
  const rev = project.fileRev;
  if (!sameFile) project.fileRev = '';                           // (a new file)
  await moveModels(project.mode, oldName, newName);              // the folder of its own models takes the new name
  // The old file is only deleted once the new one was saved (it was deleted even when the save failed)
  if (!await saveProject(project)) {
    project.name = oldName;
    project.fileRev = rev;
    await moveModels(project.mode, newName, oldName);
    showName(oldName);
    // (the copy kept in the browser goes back to the name of its file too)
    const backup = sameFile ? null : getBackups()[backupKey(newName)];
    if (backup?.project) {
      setBackup(newName, null);
      setBackup(oldName, { ...backup, name: oldName, project: { ...backup.project, name: oldName } });
    }
    toast(t('Não consegui salvar "{0}". O nome continua "{1}".', newName, oldName), 'error', 6000);
    app.emit('project-renamed', project);
    return;
  }
  // A copy of the old name, kept from an earlier failed save, would bring the old project back on the next start
  if (!sameFile) setBackup(oldName, null);
  if (old && !sameName(old, newName)) await fetch(projUrl(old), { method: 'DELETE' });
  toast(`Projeto renomeado para "${newName}"`);
  app.emit('project-renamed', project);
}

// Another project open beside this one, on the map (null: none by this name)
export const besideEntry = (name) => app.editor.extraProjects?.get(name) || [...(app.editor.extraProjects?.values() || [])].find(e => sameName(e.project.name, name)) || null;
export async function openBeside(name, readonly) {
  try {
    app.editor.addExtraProject(await fetchProject(name), { readonly });
    toast(`Projeto "${name}" carregado e coexistindo no mundo (${readonly ? 'Não editável' : 'Editável'})!`, 'ok', 4000);
    return true;
  } catch (err) {
    toast(`Não consegui carregar para coexistir: ${err.message}`, 'error');
    return false;
  }
}
// Everything of another project, put in the open one
export async function mergeWith(name) {
  try {
    const other = await fetchProject(name);
    // the models of its own come along (the project read here is only for this, so its items can change)
    adoptModels(other.usedModels(), ['objects', 'pickups', 'textDraws'].flatMap(k => other[k] || []), other);
    const uids = app.project.mergeProject(other, (p) => importExtras(p, other));
    toast(`${plural(uids.length, 'item mesclado', 'itens mesclados')} de "${name}" para "${app.project.name}"!`, 'ok', 5000);
    return true;
  } catch (err) {
    toast(`Erro ao mesclar projeto: ${err.message}`, 'error');
    return false;
  }
}
export async function deleteProject(name) {
  const entry = besideEntry(name);
  if (entry) { entry.project.deleted = true; app.editor.removeExtraProject(entry.project.name); }
  await fetch(projUrl(name), { method: 'DELETE' });
  // the open project was deleted: an empty map stands in, and it is kept only if the window closes without opening another project
  if (sameName(name, app.project.name)) { app.project.deleted = true; const empty = new Project(await uniqueName(t('Meu mapa'))); empty.placeholder = true; useProject(empty); }
}

async function openProjectsDialog() {
  const dlg = $('#dlgProjects');
  const { projects, folder } = await listProjects();
  const ul = $('#projectList');
  ul.innerHTML = projects.length ? '' : '<li class="ol-empty">Nenhum projeto salvo ainda.</li>';
  for (const p of projects) {
    const li = document.createElement('li');
    const isCurrent = sameName(p.name, app.project.name);
    const extraEntry = besideEntry(p.name);
    const isCoexisting = !!extraEntry;
    const extraKey = extraEntry ? extraEntry.project.name : p.name;
    const isReadonly = !!extraEntry?.readonly;

    const counts = isCurrent ? {
      objects: app.project.objects?.length || 0,
      vehicles: app.project.vehicles?.length || 0,
      actors: app.project.actors?.length || 0,
      pickups: app.project.pickups?.length || 0,
      labels: app.project.labels?.length || 0,
      gangZones: app.project.gangZones?.length || 0,
      mapIcons: app.project.mapIcons?.length || 0,
      checkpoints: app.project.checkpoints?.length || 0,
      textDraws: app.project.textDraws?.length || 0,
      removed: app.project.removed?.length || 0,
      areas: app.project.areas?.length || 0,
    } : {
      objects: p.counts?.objects || 0,
      vehicles: p.counts?.vehicles || 0,
      actors: p.counts?.actors || 0,
      pickups: p.counts?.pickups || 0,
      labels: p.counts?.labels || 0,
      gangZones: p.counts?.gangZones || 0,
      mapIcons: p.counts?.mapIcons || 0,
      checkpoints: p.counts?.checkpoints || 0,
      textDraws: p.counts?.textDraws || 0,
      removed: p.counts?.removed || 0,
      areas: p.counts?.areas || 0,
    };
    const areas = counts.areas ? ` | ${t('Áreas: {0}', counts.areas)}` : '';
    const statsLine = Project.defaultMode === 'sp' ? `Objetos: ${counts.objects} | Veículos: ${counts.vehicles} | NPCs: ${counts.actors} | Pickups: ${counts.pickups} | Removidos: ${counts.removed}${areas}` : `Objetos: ${counts.objects} | Veículos: ${counts.vehicles} | Actors: ${counts.actors} | Pickups: ${counts.pickups} | 3D Texts: ${counts.labels} | GangZones: ${counts.gangZones} | Map Icons: ${counts.mapIcons} | Checkpoints: ${counts.checkpoints} | TextDraws: ${counts.textDraws} | Removidos: ${counts.removed}${areas}`;

    if (isCurrent) li.className = 'current';
    li.innerHTML = `
      <div style="flex:1; display:flex; flex-direction:column; gap:2px; min-width: 140px;">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="pl-name">${esc(p.name)}</span>
          ${isCurrent ? '<span class="tag" style="background:var(--accent); color:#fff; font-size:10px;">Ativo</span>' : ''}
          ${isCoexisting ? `<span class="tag" style="background:${isReadonly ? '#64748b' : '#3b82f6'}; color:#fff; font-size:10px;">${isReadonly ? 'Coexistindo (Não editável)' : 'Coexistindo (Editável)'}</span>` : ''}
        </div>
        <span class="pl-date">${new Date(p.modified * 1000).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short' })}</span>
        <span class="pl-stats" style="font-size:11px; color:var(--paper-dim); margin-top:2px; line-height:1.3;">${statsLine}</span>
      </div>
      <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
        ${isCurrent ? '<button type="button" class="btn small" disabled>Aberto</button>' : '<button type="button" class="btn small" data-open title="Salvar atual e abrir este projeto">Abrir</button>'}
        ${!isCurrent ? (isCoexisting ? `
          <button type="button" class="btn small ghost" data-toggle-coexist title="Alternar entre modo Editável e Não editável">${isReadonly ? 'Tornar editável' : 'Tornar não editável'}</button>
          <button type="button" class="btn small ghost danger" data-uncoexist title="Remover visualização deste projeto do mundo">Fechar</button>
        ` : `
          <button type="button" class="btn small ghost" data-coexist="editable" title="Coexistir permitindo selecionar e editar seus objetos (salva no próprio projeto)">Coexistir (Editável)</button>
          <button type="button" class="btn small ghost" data-coexist="readonly" title="Coexistir no mundo somente para visualização (bloqueia seleção)">Coexistir (Não editável)</button>
        `) : ''}
        ${!isCurrent ? '<button type="button" class="btn small ghost" data-merge title="Mesclar todos os elementos deste projeto no projeto ativo">Mesclar</button>' : ''}
        <button type="button" class="btn icon danger" data-del title="Apagar projeto"><svg><use href="#i-trash"/></svg></button>
      </div>`;

    const btnOpen = li.querySelector('[data-open]');
    if (btnOpen) {
      btnOpen.onclick = async () => {
        try { await switchTo(p.name); dlg.close(); }
        catch (err) { toast(`Não consegui abrir: ${err.message}`, 'error'); }
      };
    }

    li.querySelectorAll('[data-coexist]').forEach(btn => {
      btn.onclick = async () => {
        if (await openBeside(p.name, btn.dataset.coexist === 'readonly')) openProjectsDialog();
      };
    });

    const btnToggleCoexist = li.querySelector('[data-toggle-coexist]');
    if (btnToggleCoexist) {
      btnToggleCoexist.onclick = () => {
        const entry = app.editor.extraProjects?.get(extraKey);
        if (entry) {
          entry.readonly = !entry.readonly;
          app.editor.syncAll();
          app.editor.clearSelection();
          toast(`Projeto "${p.name}" agora é ${entry.readonly ? 'Não editável (somente leitura)' : 'Editável'}.`, 'ok');
          openProjectsDialog();
        }
      };
    }

    const btnUncoexist = li.querySelector('[data-uncoexist]');
    if (btnUncoexist) {
      btnUncoexist.onclick = () => {
        app.editor.removeExtraProject(extraKey);
        toast(`Projeto "${p.name}" removido da visualização do mundo.`);
        openProjectsDialog();
      };
    }

    const btnMerge = li.querySelector('[data-merge]');
    if (btnMerge) {
      btnMerge.onclick = async () => {
        if (!await showConfirm(`Deseja mesclar todos os objetos, veículos e elementos do projeto "${p.name}" no projeto ativo "${app.project.name}"?`, { confirmText: 'Mesclar' })) return;
        if (await mergeWith(p.name)) dlg.close();
      };
    }

    li.querySelector('[data-del]').onclick = async () => {
      if (!await showConfirm(`Apagar o projeto "${p.name}"? Essa ação não pode ser desfeita.`, { danger: true, confirmText: 'Apagar' })) return;
      await deleteProject(p.name);
      openProjectsDialog();
    };

    ul.appendChild(li);
  }
  $('#projectsFolder').textContent = folder ? `Os projetos ficam em ${folder}` : '';
  $('#newProjectName').value = '';
  if (!dlg.open) dlg.showModal();
}

// The program was closed and opened again while this page stayed open: the page still has the old session, so the server
// refuses every call to the API (403). Once, the changes not saved yet are kept in the browser (the save fails and leaves its
// copy, restored on the next start) and a notice asks to reload the page. Reloading is the user's choice: it never repeats by itself
let sessionLost = false, leaving = false;
function watchSession() {
  const fetch0 = window.fetch.bind(window);
  const isApi = (input) => {
    try {
      const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
      return u.origin === location.origin && u.pathname.startsWith('/api/');
    } catch { return false; }
  };
  window.fetch = async (input, init) => {
    const res = await fetch0(input, init);
    if (res.status === 403 && !sessionLost && isApi(input)) onSessionLost();
    return res;
  };
}
async function keepUnsaved() {
  const list = new Set(saveTimers.keys());
  if (isDirty() && app.project) list.add(app.project);
  await Promise.all([...list].map(p => saveProject(p).catch(() => false)));
}
async function onSessionLost() {
  sessionLost = true;
  await keepUnsaved();
  const reload = await showConfirm(t('O SA Map Studio foi reiniciado e esta página perdeu a conexão com ele. Recarregue a página para continuar: as alterações que não foram salvas ficaram guardadas no navegador e serão recuperadas.'),
    { confirmText: t('Recarregar a página'), cancelText: t('Agora não') });
  if (!reload) return;
  await keepUnsaved();
  await Promise.all([...app.leaving].map(fn => fn()));
  leaving = true;
  location.reload();
}

// A project in a .json file of the computer, opened as a copy among the projects of the editor
export async function openProjectFile(file) {
  const json = JSON.parse(await file.text());
  const nameFromFile = file.name.replace(/\.[^/.]+$/, '').trim();
  if (!json.name && nameFromFile) json.name = nameFromFile;
  const project = Project.fromJSON(json);
  const before = project.name;
  project.name = await uniqueName(project.name);
  // a copy of a project that is already here gets its own permanent id (the installed mod stays with the original)
  if (project.modId && ((await listProjects()).projects || []).some(p => p.modId === project.modId)) project.modId = newModId();
  if (!sameName(before, project.name)) toast(t('Já existe um projeto "{0}": o arquivo foi aberto como "{1}".', safeName(before), project.name), 'warn', 7000);
  await switchTo(project);
  return project;
}

export function setupProjects() {
  const nameInput = $('#projectName');
  // (the field is translate="no" because of its title, so its label is translated here)
  const label = () => nameInput.setAttribute('aria-label', t('Nome do projeto'));
  label();
  onLanguageChange(label);
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') nameInput.blur(); if (e.key === 'Escape') { nameInput.value = app.project.name; nameInput.blur(); } });
  nameInput.addEventListener('change', () => renameProject(nameInput.value));
  document.fonts?.ready?.then(fitName);   // (measured with the bar's own font)
  $('#btnProjects').onclick = openProjectsDialog;
  // closing the window on the empty map that replaced a deleted project keeps that map
  $('#dlgProjects').addEventListener('close', () => {
    if (!app.project?.placeholder) return;
    delete app.project.placeholder;
    saveNow();
  });
  // Enter in the name of the new project creates it (it closed the window before)
  $('#newProjectName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#newProjectBtn').click(); }
  });
  let creating = false;   // (a second Enter or click while it is being created does not make another project)
  $('#newProjectBtn').onclick = async () => {
    if (creating) return;
    creating = true;
    try {
      const name = await uniqueName(($('#newProjectName').value || 'Novo mapa').trim());
      try { await switchTo(new Project(name)); }
      catch (err) { toast(err.message, 'error', 6000); return; }
      $('#dlgProjects').close();
    } finally { creating = false; }
  };
  const btnOpenExt = $('#openExternalProjectBtn');
  const fileExt = $('#externalProjectFileInput');
  if (btnOpenExt && fileExt) {
    btnOpenExt.onclick = () => fileExt.click();
    fileExt.onchange = async () => {
      const file = fileExt.files?.[0];
      fileExt.value = '';
      if (!file) return;
      try {
        const project = await openProjectFile(file);
        $('#dlgProjects').close();
        toast(`Projeto "${project.name}" carregado com sucesso!`, 'ok');
      } catch (err) {
        toast(`Erro ao abrir arquivo .json: ${err.message}`, 'error', 5000);
      }
    };
  }
  // Called by the program window (serve.py) before closing: saves everything and only then the window closes
  window.__samapSaveAll = () => Promise.all([saveNow({ closing: true }), ...[...app.leaving].map(fn => fn())]).then(() => true, () => false);
  watchSession();
  watchFiles();
  window.addEventListener('beforeunload', (e) => {
    if (leaving) return;
    if (isDirty()) { saveNow(); e.preventDefault(); e.returnValue = ''; }
  });
}
