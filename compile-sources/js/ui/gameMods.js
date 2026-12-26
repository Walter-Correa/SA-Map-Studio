// SPDX-License-Identifier: MPL-2.0
// The other mods of the game in the editor (Singleplayer): the Mods button of the top bar, with the mods of the Modloader folder that the map
// shows and the files the map is made of (hide one, keep only one, select its buildings). What each mod changes is worked out in
// world/gameMods.js; here are the choice of the user, the reading again when it changes and what the project keeps of the mods it uses.
import { skyCount } from '../editor/sky.js';
import { app, $, esc, plural, store, toast, postJSON, showConfirm } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import * as THREE from 'three';
import { GameData, GameFS } from '../world/gamedata.js';
import { ModLayer, scanGameMods, fileName, installOrder } from '../world/gameMods.js';
import { sharedGround } from '../world/groundCol.js';
import { modelSizes } from '../world/modelSizes.js';
import { registerCustomModels } from './customModels.js';
import { setupCatalog, showSource } from './catalog.js';
import { setupPopover } from './topbar.js';
import { addMapBar } from './mapBars.js';
import { loadGameLight } from '../world/gameLight.js';
import { zoneLabel } from '../editor/zones.js';
import { hasInstalled, isSampModel, readInstalledIds, sceneWinner } from './singleplayer.js';
import { zoneGameFiles } from './gameZoneMod.js';
import { inputsNow, tilesToMake } from './radarState.js';
import { tileOfName, tileName } from '../formats/radarTiles.js';

const EDITOR_NAME = 'SA Map Studio';
const isSp = () => app.project?.mode === 'sp';
const low = (s) => String(s).toLowerCase();
let scan = null, failed = '', tab = 'mods', busy = false, again = false, progress = 0, timer = 0;
let query = '', kind = 'all';                              // of the list of map files
const off = new Set(store.get('modsOff', []));             // folders (lower case) the user does not want to see

export const modScan = () => scan;
export const modIsShown = (folder) => !off.has(low(folder));

async function readMods() {
  failed = '';
  try { scan = await scanGameMods(); } catch (err) { scan = { mods: [], folder: false }; failed = String(err.message || err); }
  return scan;
}
// After an install: the files and the ids of the mods of the editor that are in the game
export async function readEditorMods() {
  try { const now = await scanGameMods(); if (scan?.group && now.group) scan.group = now.group; } catch { /* the ones of before stay */ }
  await readInstalledIds();
  app.emit('mods');
}
// The game data of the Singleplayer when the editor opens. A mod the reading stops at never keeps the editor from opening: the game is read
// without the mods, and the window of the mods says why
export async function loadWithMods(gd, onProgress) {
  const layer = new ModLayer(await readMods(), off);
  try { await gd.load(onProgress, { singleplayer: true, layer }); } catch (err) {
    if (layer.empty) throw err;
    console.warn('Mods', err);
    failed = err.message;
    Object.assign(gd, await new GameData(gd.fs).load(onProgress, { singleplayer: true }));
  }
}

// ---------------------------------------------------------------------------------------------- reading the map again
// The game data is read apart and takes the place of what the editor has only when it is complete: a mod that cannot be read leaves
// the map as it was. Everything made from the files of before (models, sizes, collisions, thumbnails, textures) is made again
async function reload(rescan = false) {
  if (busy) { again = again || rescan || 'same'; return; }
  busy = true; progress = 0;
  render(); bars();
  const gd = app.gd;
  try {
    if (rescan) { await readMods(); await readInstalledIds(); }
    const fresh = await new GameData(new GameFS(gd.fs.base)).load((_, p) => { progress = p; bars(); }, { singleplayer: true, layer: new ModLayer(scan, off) });
    const ed = app.editor, skyOf = (data) => JSON.stringify(data.fs.over.get('data/timecyc.dat') || ''), sky = skyOf(gd);
    ed.worldSelection = []; ed.vegSelection = [];
    gd.fs.over = fresh.fs.over;
    fresh.fs = gd.fs;
    Object.assign(gd, fresh);
    app.models.reset();
    app.streamer.readInstances();
    app.vegetation?.reset();
    sharedGround(gd, app.streamer)?.reset();
    app.thumbs.forgetGame();
    registerCustomModels();
    for (const node of ed.nodes.values()) node.userData.model = NaN;        // (each item takes its model again)
    ed.syncAll();
    setupCatalog();
    texturesAgain = app.texlib.reset() || texturesAgain;
    clearTimeout(texTimer);
    if (texturesAgain) texTimer = setTimeout(readTextures, 5000);            // (it takes a while: after the last choice in a row, and after the map)
    modelSizes(gd).catch(() => {});
    if (skyOf(gd) !== sky) {                                                  // (a mod with another timecyc.dat came in or went out)
      loadGameLight(app.vp, gd).then((l) => { app.vp.gameLight?.sky.removeFromParent(); app.vp.setGameLight(l); });
      app.vp.water?.load(app.models, gd);
    }
    app.emit('game-data');
    ed.emit('selection');
    noteModels();
    for (const w of gd.warnings) toast(w, 'warn', 6000);
  } catch (err) {
    console.warn('Mods', err);
    toast(t('Não deu para montar o mapa com os mods escolhidos: {0}. O mapa continua como estava.', err.message), 'err', 8000);
  }
  busy = false;
  render(); bars();
  if (again) { const how = again; again = false; reload(how === true); }
}
let texTimer = 0, texturesAgain = false;
async function readTextures() {
  texturesAgain = false;
  if (app.texlib.state === 'none' && !await app.texlib.tryCache()) app.texlib.startIndex();
}
// Several mods turned on or off in a row are one reading
function changed() {
  store.set('modsOff', [...off]);
  render();
  clearTimeout(timer);
  timer = setTimeout(() => { timer = 0; reload(); }, 700);
}
export function showMod(folder, on = true) { showMods([folder], on); }
export function showMods(folders, on = true) {
  for (const f of folders) if (on) off.delete(low(f)); else off.add(low(f));
  changed();
}
const canShow = () => (scan?.mods || []).filter(m => !m.off && m.files.length);
export const modsBusy = () => busy || !!timer;
export const readModsAgain = () => reload(true);

// ---------------------------------------------------------------------------------------------- what the project uses of the mods
// The project remembers the model and the mod of each id it uses from a mod (or from SA-MP), to tell when the mod is gone or when the id is of another model
function noteModels() {
  const p = app.project, gd = app.gd;
  if (!p || !isSp()) return;
  const used = new Set([...p.objects, ...p.vehicles, ...(p.pickups || [])].map(o => o.model).concat((p.actors || []).map(a => a.skin)));
  const next = {};
  for (const id of used) {
    const was = p.modModels[id], def = gd.models.get(id);
    if (was && def?.model !== was.model) next[id] = was;
    else if (def?.mod) next[id] = { model: def.model, mod: def.mod };
    else if (isSampModel(def)) next[id] = { model: def.model, mod: 'SA-MP' };             // (a mod may take its id)
  }
  p.modModels = next;
}

// The place of the editor's mods in the order of the Modloader, against another mod: true when the other one comes later and wins
const editorAt = (priority) => ({ folder: EDITOR_NAME, priority });
export function beatsEditor(mod) { return installOrder(editorAt(scan?.group?.priority ?? 50), mod) < 0; }

// Puts the mods of the editor after these ones (a line of modloader.ini, when the user agrees)
// asked: the user said yes already (to the AI)
export async function putEditorLast(mods, asked = false) {
  const need = Math.max(...mods.map(m => m.priority + (installOrder(editorAt(m.priority), m) < 0 ? 1 : 0)));
  const line = `${EDITOR_NAME} = ${need}`;
  if (need > (scan?.limit || 100)) {
    toast(t('O mod {0} já tem a maior prioridade do Modloader. Diminua a dele no arquivo modloader.ini.', mods.map(m => m.folder).join(', ')), 'warn', 9000);
    return false;
  }
  const ok = asked || await showConfirm(t('O editor vai escrever "{0}" na lista de prioridades do arquivo modloader.ini, na pasta modloader do jogo. Com isso os mods feitos aqui passam a ser lidos por último e valem mais que {1}. O resto do arquivo não muda.', line, mods.map(m => m.folder).join(', ')),
    { confirmText: t('Mudar a prioridade') });
  if (!ok) return false;
  const r = await postJSON('/api/sp/priority', { value: need }).catch((err) => ({ error: err.message }));
  if (!r.ok) { toast(r.error || t('Não deu para gravar o modloader.ini'), 'err', 7000); return false; }
  await readMods();
  app.emit('mods');
  toast(t('Pronto: no jogo, os mods do editor agora valem mais que {0}.', mods.map(m => m.folder).join(', ')), 'ok', 6000);
  return true;
}

// ---------------------------------------------------------------------------------------------- the list of the mods
const OFF_WHY = {
  all: () => t('Desligado no jogo: o Modloader está com todos os mods desligados.'),
  priority: () => t('Desligado no jogo: a prioridade dele no Modloader é 0.'),
  unlisted: () => t('Desligado no jogo: o perfil do Modloader só liga os mods da lista dele.'),
  ignored: () => t('Desligado no jogo: está na lista de ignorados do Modloader.'),
  profile: () => t('Desligado no jogo: só entra em outro perfil do Modloader.'),
};
const NOTE_WHY = {
  empty: (f) => t('{0}: o arquivo está vazio.', f),
  unlisted: (f) => t('{0}: o jogo não lê este arquivo, porque ele não está no gta.dat nem em um texto do mod.', f),
  unreadable: (f) => t('{0}: não deu para ler o arquivo.', f),
  loop: (f) => t('{0}: é um atalho para uma pasta de cima.', f),
};

// What a mod brings, in words. Of the mods that are on the map, the models are told apart: new ones and changed ones
function bringsOf(m) {
  const n = {}, gd = app.gd, on = !m.off && modIsShown(m.folder) && !busy;
  const add = (k, c = 1) => { n[k] = (n[k] || 0) + c; };
  for (const [rel, , , flag] of m.files) {
    const name = fileName(low(rel)), ext = name.slice(name.lastIndexOf('.') + 1);
    if (ext === 'dff') { if (!on) add('dff'); else if (gd.entries.get(name)?.mod === m.folder) { const d = gd.modelByName.get(name.slice(0, -4)); add(d?.mod ? 'fresh' : d ? 'changed' : 'loose'); } else add('loose'); }
    else if (ext === 'dat' || ext === 'cfg' || ext === 'zon') { if (!flag) add('data'); }
    else add(ext);
  }
  const words = [
    ['fresh', c => plural(c, 'modelo novo', 'modelos novos')], ['changed', c => plural(c, 'modelo trocado', 'modelos trocados')], ['dff', c => plural(c, 'modelo', 'modelos')],
    ['loose', c => plural(c, 'modelo sem uso no mapa', 'modelos sem uso no mapa')], ['txd', c => plural(c, 'arquivo de texturas', 'arquivos de texturas')], ['col', c => plural(c, 'arquivo de colisão', 'arquivos de colisão')],
    ['ipl', c => plural(c, 'arquivo de mapa', 'arquivos de mapa')], ['ide', c => plural(c, 'lista de modelos', 'listas de modelos')], ['img', c => plural(c, 'pacote IMG', 'pacotes IMG')],
    ['ifp', c => plural(c, 'arquivo de animação', 'arquivos de animação')], ['data', c => plural(c, 'arquivo de dados', 'arquivos de dados')],
  ].filter(([k]) => n[k]).map(([k, f]) => f(n[k]));
  const o = m.other || {};
  if (o.scripts) words.push(plural(o.scripts, 'script', 'scripts'));
  if (o.plugins) words.push(plural(o.plugins, 'plugin', 'plugins'));
  if (o.sounds) words.push(plural(o.sounds, 'som', 'sons'));
  if (!words.length && o.other) words.push(plural(o.other, 'outro arquivo', 'outros arquivos'));
  return { text: words.join(' · '), fresh: n.fresh || 0, onMap: m.files.length > 0 };
}

const opened = new Set();                                  // mods whose notes are all shown
// What the list says of a mod: { text, fresh, onMap, on, off: why it is off in the game, notes }
export function modFacts(m) {
  const { text, fresh, onMap } = bringsOf(m), on = !m.off && modIsShown(m.folder);
  const notes = [...m.errors.map(([f, why]) => (NOTE_WHY[why] || ((x) => `${x}: ${why}`))(f)), ...(on ? app.gd.layer?.notes.get(m.folder) || [] : []).map(x => NOTE_WHY[x.why](x.file))];
  if (m.full) notes.push(t('O mod tem arquivos demais: só uma parte foi lida.'));
  // a mod that changes the day cycle file too, when the project changes the sky and weather (Singleplayer)
  if (!m.off && app.project?.mode === 'sp' && skyCount(app.project.timecyc) && m.files.some(([rel]) => fileName(low(rel)) === 'timecyc.dat')) {
    notes.unshift(beatsEditor(m) ? t('Este mod também muda o timecyc.dat, e no jogo vale o dele: as mudanças de Céu e clima do projeto não aparecem.')
      : on && app.gd.fs.over.get('data/timecyc.dat')?.mod === m.folder ? t('Este mod também muda o timecyc.dat: o mod do projeto leva as cores dele com as suas mudanças, e vale no jogo.')
        : on ? t('Este mod também muda o timecyc.dat, mas o de outro mod vale antes dele: no jogo vale o do projeto, feito sem as cores dele.')
          : t('Este mod também muda o timecyc.dat e está escondido no editor: no jogo vale o do projeto, feito sem as cores dele.'));
  }
  // ... and one with the same files of the zones of the game the project changes (Singleplayer)
  const zoneFiles = !m.off && app.project?.mode === 'sp' ? zoneGameFiles(app.project) : null;
  const sameZones = zoneFiles?.size ? [...new Set(m.files.map(([rel]) => fileName(low(rel))).filter(f => zoneFiles.has(f)))] : [];
  if (sameZones.length) {
    // (the project puts its .ipl and .zon files where the game reads them last; popcycle.dat goes by the priority)
    const wins = (f) => (/\.(ipl|zon)$/.test(f) ? hasInstalled(scan, app.project, f) && sceneWinner(scan, app.project, f) === m.folder : beatsEditor(m));
    const lost = sameZones.filter(wins), list = (lost.length ? lost : sameZones).join(', ');
    notes.unshift(lost.length ? t('Este mod também muda {0}, e no jogo vale o dele: as mudanças de Zonas do jogo do projeto nesses arquivos não aparecem.', list)
      : on ? t('Este mod também muda {0}: o mod do projeto parte do arquivo que vale no editor e leva as suas mudanças de Zonas do jogo.', list)
        : t('Este mod também muda {0} e está escondido no editor: no jogo vale o do projeto, feito sem as mudanças dele.', list));
  }
  // ... and one with squares of the radar the project makes again (Singleplayer, the Radar and map tab)
  const inputs = !m.off && app.project?.mode === 'sp' ? inputsNow(app.project) : null;
  const making = inputs ? new Set(tilesToMake(app.project, inputs)) : null;
  const sameTiles = making?.size ? [...new Set(m.files.map(([rel]) => tileOfName(fileName(low(rel)))).filter(n => making.has(n)))].sort((a, b) => a - b) : [];
  if (sameTiles.length) {
    const list = sameTiles.map(tileName).join(', ');
    notes.unshift(beatsEditor(m) ? t('Este mod também troca quadrados do radar que o projeto refaz ({0}), e no jogo vale o dele: nesses quadrados o radar do projeto não aparece.', list)
      : t('Este mod também troca quadrados do radar que o projeto refaz ({0}): no jogo vale o do projeto. Na aba Radar e mapa da janela Mundo dá para desenhar as mudanças sobre o radar dele.', list));
  }
  return { text, fresh, onMap, on, off: m.off ? OFF_WHY[m.off]() : '', notes };
}
function modRow(m) {
  const { text, fresh, onMap, on, off: why, notes } = modFacts(m), all = opened.has(m.folder), few = all ? notes : notes.slice(0, 2);
  return `<li class="gm-mod${on ? '' : ' off'}">
    <label class="check"><input type="checkbox" data-mod="${esc(m.folder)}"${on && onMap ? ' checked' : ''}${m.off || !onMap || busy ? ' disabled' : ''}><b translate="no">${esc(m.folder)}</b></label>
    <div class="gm-info">${esc(text || t('Sem arquivos que o editor conheça.'))}</div>
    ${why ? `<div class="gm-why">${esc(why)}</div>` : !onMap ? `<div class="gm-why">${esc(t('Não muda o mapa: não há o que mostrar aqui.'))}</div>` : ''}
    ${m.priority !== 50 && m.priority ? `<div class="gm-why">${esc(t('Prioridade no Modloader: {0}', m.priority))}</div>` : ''}
    ${few.map(x => `<div class="gm-note">${esc(x)}</div>`).join('')}
    <div class="gm-acts">${fresh ? `<button type="button" class="link-btn" data-source="${esc(m.folder)}">${esc(t('Ver os modelos no catálogo'))}</button>` : ''}
    ${notes.length > 2 ? `<button type="button" class="link-btn" data-notes="${esc(m.folder)}" aria-expanded="${all}">${esc(all ? t('Mostrar menos avisos') : t('Ver todos os avisos: {0}', notes.length))}</button>` : ''}</div></li>`;
}

function modsView() {
  const mods = [...(scan?.mods || [])].sort((a, b) => (a.folder.toLowerCase() < b.folder.toLowerCase() ? -1 : 1));
  const can = canShow(), shown = can.filter(m => modIsShown(m.folder)).length;
  const own = scan?.own ? `<div class="pop-note plain">${esc(t('Os mods feitos por este editor ficam fora da lista: para ver um deles, abra o projeto.'))}</div>` : '';
  if (failed) return `<div class="gm-empty">${esc(t('Não deu para ler os mods do jogo: {0}', failed))}</div>`;
  if (!scan?.folder) return `<div class="gm-empty">${esc(t('O jogo não tem a pasta modloader. Com o Modloader instalado, os mods dela aparecem aqui.'))}</div>`;
  if (!mods.length) return `<div class="gm-empty">${esc(t('Nenhum outro mod na pasta modloader do jogo.'))}</div>${own}`;
  return `<div class="pop-note plain">${esc(t('O mapa aparece como vai ficar no jogo, com todos os mods ligados no Modloader. Desmarque os que não quer ver aqui: no jogo nada muda.'))}</div>
    ${scan.plugin ? '' : `<div class="gm-note">${esc(t('O Modloader não está instalado no jogo: sem ele, o jogo não carrega estes mods.'))}</div>`}
    ${scan.loose ? `<div class="gm-note">${esc(t('Há arquivos soltos na pasta modloader, fora de uma pasta de mod: {0}. O Modloader não lê esses arquivos.', scan.loose))}</div>` : ''}
    ${can.length ? `<div class="gm-bar"><span>${esc(t('No mapa: {0} de {1}', shown, can.length))}</span><button type="button" class="btn small" data-all="1"${shown === can.length || busy ? ' disabled' : ''}>${esc(t('Mostrar todos'))}</button><button type="button" class="btn small" data-all="0"${!shown || busy ? ' disabled' : ''}>${esc(t('Esconder todos'))}</button></div>` : ''}
    <ul class="gm-list">${mods.map(modRow).join('')}</ul>${own}`;
}

// ---------------------------------------------------------------------------------------------- the files of the map
// Where each file is: the place of the game in the middle of its objects
const middle = (list) => ['x', 'y', 'z'].map(k => list.map(i => i[k]).sort((a, b) => a - b)[list.length >> 1]);
function placeFiles() {
  const files = [...app.gd.iplFiles.values()].filter(f => f.count && f.place === undefined);
  if (!files.length) return;
  const by = new Map(files.map(f => [f.name, []]));
  for (const i of app.gd.instances) by.get(i.ipl)?.push(i);
  for (const f of files) f.place = zoneLabel(...middle(by.get(f.name)));
}
export const modsOfFile = (f) => [...new Set([f.mod, ...f.partMods].filter(Boolean))];
// q: part of the name, of the place or of the mod (lower case); of: 'all' | 'mods' | 'hidden'
export function mapFiles(q = query, of = kind) {
  const hidden = app.streamer.hiddenIpls;
  placeFiles();
  return [...app.gd.iplFiles.values()].filter(f => f.count && (!q || f.name.includes(q) || low(f.place).includes(q) || modsOfFile(f).some(m => low(m).includes(q)))
    && (of === 'all' || (of === 'mods' ? modsOfFile(f).length : hidden.has(f.name)))).sort((a, b) => a.name.localeCompare(b.name));
}
function fileRow(f) {
  const hidden = app.streamer.hiddenIpls.has(f.name), from = modsOfFile(f), n = esc(f.name), file = `${f.name}.ipl`;
  const btn = (act, icon, label) => `<button type="button" class="btn icon small" data-ipl-act="${act}" data-ipl="${n}" title="${esc(label)}" aria-label="${esc(label)}"><svg><use href="#${icon}"/></svg></button>`;
  return `<li class="${hidden ? 'off' : ''}"><div class="gm-file"><b translate="no">${esc(file)}</b><small>${esc([f.place, plural(f.count, 'objeto', 'objetos'), ...(from.length ? [t('Mod: {0}', from.join(', '))] : [])].join(' · '))}</small></div>
    ${btn('toggle', hidden ? 'i-eye-off' : 'i-eye', hidden ? t('Mostrar no mapa') : t('Esconder do mapa'))}${btn('only', 'i-isolate', t('Deixar só este no mapa'))}${btn('go', 'i-focus', t('Ir até os objetos dele'))}${btn('select', 'i-cursor', t('Selecionar os objetos dele'))}</li>`;
}
function filesList() {
  const list = mapFiles();
  return list.length ? `<ul class="gm-list gm-files">${list.map(fileRow).join('')}</ul>` : `<div class="gm-empty">${esc(t('Nenhum arquivo com essa busca.'))}</div>`;
}
function filesView() {
  const hidden = app.streamer.hiddenIpls.size;
  return `<div class="pop-note plain">${esc(t('Cada parte do mapa do jogo vem de um arquivo IPL. Esconder vale só para o editor, até ele ser fechado.'))}</div>
    <div class="gm-bar"><input type="search" id="gmSearch" placeholder="${esc(t('Buscar arquivo, lugar ou mod'))}" aria-label="${esc(t('Buscar arquivo, lugar ou mod'))}" value="${esc(query)}">
      <select id="gmKind" aria-label="${esc(t('Quais arquivos mostrar'))}">${[['all', t('Todos os arquivos')], ['mods', t('Só os de mods')], ['hidden', t('Só os escondidos')]].map(([v, l]) => `<option value="${v}"${v === kind ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    <div id="gmFiles">${filesList()}</div>
    ${hidden ? `<button type="button" class="btn small block" data-ipl-act="all">${esc(t('Mostrar todos os arquivos'))}</button>` : ''}`;
}

// The buildings of a file: the LODs go with them when they are removed (option of the View menu), so they are not taken here
const instancesOf = (name) => app.gd.instances.filter(i => i.ipl === name && !i.isLod);
function goToFile(list) {
  if (!list.length) return;
  // the middle of where most of it is: a file may have a piece far from the others
  const at = new THREE.Vector3(...middle(list));
  const near = list.filter(i => Math.hypot(i.x - at.x, i.y - at.y, i.z - at.z) < 250);
  app.editor.focusBox(new THREE.Box3().setFromPoints((near.length ? near : list).map(i => new THREE.Vector3(i.x, i.y, i.z))).expandByScalar(5));
}
export function setHidden(set) {
  app.streamer.hiddenIpls = set;
  app.streamer.invalidate();
  app.vegetation?.invalidate();
  const ed = app.editor, left = ed.worldSelection.filter(i => !set.has(i.ipl));
  if (left.length < ed.worldSelection.length) ed.selectWorld(left);
  render(); bars();
}
export function fileAction(act, name) {
  const st = app.streamer, all = [...app.gd.iplFiles.keys()], set = new Set(st.hiddenIpls);
  if (act === 'all') { setHidden(new Set()); return; }
  if (act === 'toggle') { if (!set.delete(name)) set.add(name); setHidden(set); return; }
  if (act === 'only') { const alone = !set.has(name) && set.size === all.length - 1; setHidden(new Set(alone ? [] : all.filter(x => x !== name))); if (!alone) goToFile(instancesOf(name)); return; }
  const list = instancesOf(name);
  if (act === 'select') {
    if (set.delete(name)) setHidden(set);
    app.editor.selectWorld(list);
    toast(t('Selecionados no mapa: {0} objetos de {1}', list.length, `${name}.ipl`));
  }
  goToFile(list);
}

// ---------------------------------------------------------------------------------------------- the window and the bar over the map
function render() {
  const box = $('#gmBody');
  if (!box || $('#popMods').hidden) return;
  for (const b of $('#gmTabs').children) { const on = b.dataset.gm === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
  const focus = document.activeElement?.id, at = document.activeElement?.selectionStart, list = box.querySelector('.gm-list'), top = list?.scrollTop;
  box.innerHTML = tab === 'mods' ? modsView() : filesView();
  if (focus === 'gmSearch') { $('#gmSearch')?.focus(); $('#gmSearch')?.setSelectionRange(at, at); }
  if (top) { const now = box.querySelector('.gm-list'); if (now) now.scrollTop = top; }
}
let bar = null;
function bars() {
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar'; bar.setAttribute('translate', 'no'); bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => { if (e.target.closest('button')) fileAction('all'); });
  }
  const n = app.streamer.hiddenIpls.size;
  bar.hidden = !busy && !n;
  bar.innerHTML = busy ? `<span>${esc(t('Montando o mapa com os mods escolhidos: {0}%', Math.round(progress * 100)))}</span>`
    : `<span>${esc(t('Arquivos do mapa escondidos: {0}', n))}</span><button type="button" class="btn small">${esc(t('Mostrar todos os arquivos'))}</button>`;
}

export function setupGameMods() {
  setupPopover('#btnMods', '#popMods', render);
  $('#gmTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-gm]'); if (b) { tab = b.dataset.gm; render(); } });
  $('#gmRefresh').addEventListener('click', () => reload(true));
  const box = $('#gmBody');
  box.addEventListener('change', (e) => {
    const c = e.target.closest('[data-mod]');
    if (c) showMod(c.dataset.mod, c.checked);
    else if (e.target.id === 'gmKind') { kind = e.target.value; render(); }
  });
  box.addEventListener('input', (e) => { if (e.target.id === 'gmSearch') { query = low(e.target.value.trim()).replace(/\.ipl$/, ''); $('#gmFiles').innerHTML = filesList(); } });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.all) showMods(canShow().map(m => m.folder), b.dataset.all === '1');
    else if (b.dataset.source) showSource(b.dataset.source);
    else if (b.dataset.notes) { opened.has(b.dataset.notes) ? opened.delete(b.dataset.notes) : opened.add(b.dataset.notes); render(); }
    else if (b.dataset.iplAct) fileAction(b.dataset.iplAct, b.dataset.ipl);
  });
  let noting = 0;
  const later = () => { clearTimeout(noting); noting = setTimeout(noteModels, 300); };
  app.on('project-change', later);
  app.editor.on('selection', later);                       // (another project opened only tells the selection)
  onLanguageChange(() => { render(); bars(); });
  readInstalledIds().then(() => app.emit('mods'));
}
