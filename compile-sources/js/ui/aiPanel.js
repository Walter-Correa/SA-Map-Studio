// SPDX-License-Identifier: MPL-2.0
// The control by AI, for the user (AI, in the top bar): turns the link on, allows each program, says how far it may go, marks a place for it, shows
// what it is doing, and its proposal, to accept, to ask for a change or to refuse. What it asks is answered in js/ai; what it makes is drawn by aiPreview.js, as
// it makes it (aiLive.js); the AI programs are connected by aiConnect.js, and the user talks to them by the chat (aiChat.js).
import * as THREE from 'three';
import { app, $, $$, esc, plural, store, toast, copyText, postJSON, showConfirm } from './common.js';
import { t, translateText, uiLocale, onLanguageChange } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { stopMeasure } from './editTools.js';
import { closeBuilder } from './builder.js';
import { closeBrush } from './brush.js';
import { closeTraffic } from './trafficPanel.js';
import { closeWater } from './waterTool.js';
import { saveProject } from './projects.js';
import { showProposal, refreshProposal, proposalMarks, buildingsOf, comes, goes, looksSame } from './aiPreview.js';
import { endLive, following, giveLive, goToProposal, setFollow, stopLive } from './aiLive.js';
import { CLAUDE, GET_URL, button as rowButton, line, checkPrograms, connectProgram, copyGreeting, disconnectProgram, onPrograms, openApp, programOf, programs, startHtml, stepsHtml } from './aiConnect.js';
import { PAUSED, backAgain, beMorePatient, cancelTalk, cancelling, chatBox, goOn, lostTalk, renderChat, setupChat, shutTalk, silent, suggest, takeUp, talking, writeTo } from './aiChat.js';
import { aiGameHtml, whenHtml } from './aiWhen.js';
import { setAiGame, tellWays } from './gameTest.js';
import { drawNotice, reportButtons, reportHtml, seenReport, setupReport } from './gameReport.js';
import { clearReports } from '../ai/gameReport.js';
import { walking, walkNow } from './walkTest.js';
import { AppLogger } from './logger.js';
import { opSeq, settingLabel } from '../editor/project.js';
import { openScope, closeScope } from '../editor/undoScope.js';
import { itemLabel, modelName } from '../editor/diagnosis.js';
import { gtaFontsReady } from '../editor/tdrender.js';
import { gameScreen, isAnimated, paintTds } from './textdrawEditor.js';
import { groundAt } from '../editor/groundFollow.js';
import { link, onLink, startLink, stopLink } from '../ai/link.js';
import { acceptDraft, canChange, closeDraft, draftNow, dropLeft, isSetting, onDraft, putStep, screenWith, snapOf, takenOf } from '../ai/draft.js';
import { keepHeld } from './customModels.js';
import { namesIn } from '../ai/held.js';
import { mark, markPlace, onMark, setMark } from '../ai/mark.js';
import { forgetBoxes } from '../ai/land.js';
import { answered, connected, rowName, setupTools, talk, waits } from '../ai/tools.js';
import { CANCELLED, chat, clearChat, listens } from '../ai/chat.js';
import { besideGone, besideLeft, GONE, giveUpWait, onPause, paused, projectLeft, setPause, setWhen, tellAi, when } from '../ai/around.js';
import { calm } from '../ai/ask.js';
import { ownStep } from '../ai/moment.js';
import { bringBack, keepSoon, leaveDraft, setupKeep } from '../ai/keep.js';

const LOG = 100, ROWS = 300;                      // lines of the record kept; rows of the list shown at once
const THINKS = 60000;                             // ms: how long the bar over the map stays while the AI thinks, from one use of a tool to the next
let panel = null, bar = null, open = false;
let opts = null;                                  // { on, level: 'propose' | 'look', follow: does the camera go with the AI?, allowed: [names of the programs], with: the program the chat opens, met: [the ones that came to it before], when: what to do in each situation (ai/around.js) }
const denied = new Set();                         // the programs the user said no to, until the editor closes
const asking = new Map(), drops = new Map();      // program -> the question before the user; and what closes it
let log = [];                                     // [{ time, what, ms, bad }]
let off = new Set();                              // rows of the proposal the user unmarked
let session = null;                               // what was accepted since the AI began: { project: the open one, of: Map of each project changed -> { rows: uid -> { before, after }, kept: was a version kept before it? }, from }
let drawnOf = null, drawnAt = -1, usedAt = -THINKS, halted = false;       // usedAt: when the AI last did something; halted: the user stopped it

const load = () => { if (!opts) { opts = { on: false, level: 'propose', follow: true, allowed: [], met: [], ...store.get('ai', {}) }; talk.level = opts.level; setWhen(opts.when); } return opts; };
const keep = () => store.set('ai', { on: opts.on, level: opts.level, follow: opts.follow, allowed: opts.allowed, met: opts.met, with: opts.with, when });
const num = (v) => Number(v).toLocaleString(uiLocale(), { maximumFractionDigits: 1 });
const nameOf = (c) => c?.title || c?.name || '?';

// ---------------------------------------------------------------------------  what the AI may do

// May this program use the editor? The first time, the user is asked. null: the question left the screen without an answer
function allow(client) {
  load();
  const id = client?.name || '?';
  if (opts.allowed.includes(id)) return Promise.resolve(true);
  if (denied.has(id)) return Promise.resolve(false);
  if (!asking.has(id)) {
    let gone = false;
    const here = () => link.on && [...link.programs.values()].some(c => c.name === client?.name);
    drops.set(id, () => { gone = true; });
    asking.set(id, calm(() => gone || !here()).then(free => free && showConfirm(t('O programa "{0}" quer usar o editor: consultar o mapa, tirar fotos dele e propor mudanças. Nada entra no projeto sem você aceitar.', nameOf(client)), { title: t('Controle por IA'), confirmText: t('Permitir'), cancelText: t('Não permitir'), until: (shut) => { drops.set(id, () => { gone = true; shut(); }); } }))
      .then(yes => { asking.delete(id); drops.delete(id); if (gone || !here()) return null; if (yes) { opts.allowed.push(id); keep(); } else denied.add(id); render(); return !!yes; }));
  }
  return asking.get(id);
}

// The questions for programs that are no longer there leave the screen
function dropAsked() { for (const [id, drop] of [...drops]) if (!link.on || ![...link.programs.values()].some(c => (c?.name || '?') === id)) drop(); }

function show() {
  off = new Set();
  keepSoon();
  render(); draw();
  endLive();
  if (when.ready === 'open' && !open && !walking() && !app.editor.clickHook && !document.querySelector('.builder-panel:not([hidden])')) openAi();
}

// What each tool is called for the user
const WHAT = {
  editor_status: () => t('vendo o que está aberto'), find_commands: () => t('lendo os comandos'), find_models: () => t('procurando modelos'), find_textures: () => t('procurando texturas'), query_map: () => t('medindo o mapa'), look: () => t('tirando uma foto do mapa'),
  run_commands: (a) => t('montando "{0}"', String(a?.title || '').slice(0, 60)), editor_action: (a) => t('usando o editor: {0}', String(a?.name || '')), proposal: (a) => (a?.action === 'show' ? t('mostrando a proposta') : t('esperando a sua resposta')), undo: () => t('desfazendo o último passo'), chat: () => t('conversando com você'),
};

// Each use of a tool goes to the record (never what was asked for in full, nor any key)
function used(name, args, client, ms, bad) {
  const what = WHAT[name](args), chatting = name === 'chat', last = log.at(-1);
  if (chatting && last?.what === what) last.time = new Date();                   // (it waits for the user, again and again: one line is enough)
  else log.push({ time: new Date(), what, bad: chatting ? '' : bad.slice(0, 200) });
  if (log.length > LOG) log.shift();
  usedAt = performance.now();
  AppLogger.record({ level: 'INFO', source: 'IA', message: [client?.name, name, ...(name === 'run_commands' ? (args.commands || []).map(c => c.name) : []), Math.round(ms) + ' ms', bad.slice(0, 200)].filter(Boolean).join(' ') });
  if (open) renderLog();
}

// ---------------------------------------------------------------------------  on and off

async function turnOn(asked = true) {
  load();
  try { await startLink(when.close === 'stay'); } catch { if (asked) toast(t('Não consegui ligar o controle por IA.'), 'error'); return; }
  opts.on = true;
  keep();
  takeUp();
  comeBack();
}
// What the user did not answer the last time this project was open
async function comeBack(project = app.project) {
  const d = await bringBack(project);
  if (!d) return;
  toast(d.shown ? t('A proposta da IA que você não tinha respondido voltou.') : t('O que a IA estava montando neste projeto voltou.'), 'info', 7000);
  render(); draw();
}
// Turns it on and puts the editor in the list of an AI program: the click is also the permission for it, in the ones that say their name
const NAMES = { [CLAUDE]: CLAUDE, codex: 'codex-mcp-client' };
async function join(id) {
  if (!link.on) await turnOn();
  if (!link.on || !await connectProgram(id)) return;
  const name = NAMES[id], p = programOf(id);
  denied.delete(name);
  if (name && !opts.allowed.includes(name)) { opts.allowed.push(name); keep(); }
  toast(p?.again ? t('{0} conectado ao editor. Se ele estava aberto, feche-o e abra de novo para ele ver o editor.', p.title) : t('{0} conectado ao editor.', p?.title), 'info', p?.again ? 8000 : undefined);
  render();
}
async function turnOff() {
  opts.on = false;
  keep();
  denied.clear();
  talk.answer = null;
  goOn();
  stopMark();
  leaveDraft();
  shutTalk();
  chat.sessions.clear();
  await stopLink();
  clearChat();
  clearReports();
}

const commandLine = () => `claude mcp add --scope user sa-map-studio -- ${(link.command || []).map(p => (/[\s&()]/.test(p) ? `"${p}"` : p)).join(' ')}`;
const configJson = () => JSON.stringify({ mcpServers: { 'sa-map-studio': { command: link.command?.[0] || '', args: (link.command || []).slice(1) } } }, null, 2);

// ---------------------------------------------------------------------------  the proposal

// What is seen of a building from far away goes with it: its row is not in the list, and follows the one of the building. uid -> [uids of its buildings]
let farRows = null;
function farOf(d) {
  if (farRows?.d === d && farRows.count === d.count) return farRows.of;
  const of = new Map(), at = new Map(), owners = new Map();
  for (const r of d.rows().values()) if (r.kind === 'removed') {
    const inst = buildingsOf(r.after.data || r.before.data)[0];
    if (inst) at.set(r.uid, inst);
    if (inst?.lodRef) owners.set(inst.lodRef, [...(owners.get(inst.lodRef) || []), r.uid]);
  }
  for (const [uid, inst] of at) if (owners.has(inst)) of.set(uid, owners.get(inst));
  farRows = { d, count: d.count, of };
  return of;
}
const isOff = (uid, far) => (far.has(uid) ? far.get(uid).every(u => off.has(u)) : off.has(uid));

function draw() {
  const d = draftNow();
  if (d !== drawnOf) { drawnOf = d; drawnAt = -1; stopLive(); showProposal(null); }      // (another draft may begin before the end of the last one was drawn)
  if (!d) return;
  if (d.busy) return;
  d.follow();
  const sig = d.count + '|' + [...off].join();
  if (sig === drawnAt) return;
  drawnAt = sig;
  const far = farOf(d);
  showProposal([...d.rows().values()].filter(r => !isOff(r.uid, far)), d.shown || d.returned ? null : giveLive);      // (what the AI makes comes one thing after the other)
}

const labelOf = (r) => {
  const d = r.after.data || r.before.data;
  if (isSetting(r.uid)) return t(settingLabel(r.uid.slice(1)));
  if (r.kind === 'removed') return r.after.data ? t('Remover do mapa: {0}', modelName(app.gd, d.model)) : t('Trazer de volta: {0}', modelName(app.gd, d.model));
  if (looksSame(r)) return t('Planta de {0}', r.after.data.group?.name || '?');
  return itemLabel(r.after.data ? draftNow().p : draftNow().live, r.uid, app.gd);
};
const stateOf = (r) => (goes(r) ? 'gone' : comes(r) ? 'new' : 'moved');

// Keeps a version of the project before the first thing of the AI goes in
async function keepVersion(project) {
  if (session?.project === app.project && session.of.get(project)?.kept) return true;
  const now = new Date(), note = t('Antes da IA, {0} às {1}', now.toLocaleDateString(uiLocale(), { day: '2-digit', month: '2-digit' }), now.toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' }));
  const ok = await saveProject(project) !== false && (await postJSON(`/api/versions/${encodeURIComponent(project.name)}?mode=${project.mode === 'sp' ? 'sp' : 'mp'}`, { action: 'keep', note }).catch(() => null))?.ok;
  return ok || showConfirm(t('Não consegui guardar uma versão do projeto antes de aceitar. Aceitar assim mesmo? O Ctrl+Z desfaz a proposta inteira.'), { title: t('Controle por IA'), confirmText: t('Aceitar'), cancelText: t('Cancelar') });
}

let busy = false;
async function accept(all) {
  const d = draftNow();
  if (!d?.shown || busy) return;
  if (!canChange(d.live)) { toast(t('O projeto "{0}" está como não editável. Torne-o editável em Projetos para aceitar.', d.live.name), 'warn', 7000); return; }
  busy = true; render();
  try {
    const project = d.live, open = app.project;
    const other = () => app.project !== open || !canChange(project) || draftNow() !== d || !d.shown, chosen = () => { const far = farOf(d.follow()); return [...d.rows().keys()].filter(u => all || !isOff(u, far)); };
    const changed = () => { if (!other()) return false; if (draftNow() === d && !d.shown) toast(t('A IA voltou a mudar a proposta. Confira de novo quando ela terminar.'), 'warn', 6000); return true; };
    if (!await keepVersion(project) || changed()) return;
    // (what it made as models of its own, a terrain or a building, was only in memory: now they are files of the project)
    try { while (await keepHeld([...takenOf(d, chosen())].flatMap(u => namesIn(d.rows().get(u).after)))) if (changed()) return; }
    catch (err) { console.warn('AI models:', err); toast(t('Não consegui gravar os modelos da proposta. Nada mudou no projeto: tente aceitar de novo.'), 'error', 8000); return; }
    if (changed()) return;
    const take = [...takenOf(d, chosen())], rows = d.rows();
    if (!take.length) { toast(t('Nenhum item está marcado.'), 'warn'); return; }
    if (session?.project !== open) session = { project: open, of: new Map(), from: opSeq() };
    if (!session.of.has(project)) session.of.set(project, { rows: new Map() });
    const mine = session.of.get(project);
    mine.kept = true;
    const refused = [...rows.values()].filter(r => !take.includes(r.uid)).map(rowName);
    const plain = app.editor.plainSelection?.(), title = rows.get(take[take.length - 1]).title, { done, gone, left } = acceptDraft(take, t('IA: {0}', title));
    ownStep(title, project.undoStack.slice(-1));
    for (const u of [...done, ...gone]) { const r = rows.get(u), was = mine.rows.get(u); mine.rows.set(u, { before: was ? was.before : r.before, after: snapOf(project, u) }); }
    talk.answer = { kind: refused.length ? 'part' : 'accepted', done: done.length, gone: gone.length, of: rows.size, refused, left: left.length };
    if (plain) app.editor.clearSelection();                                          // (what was selected for the request: the red would be over what the user just accepted)
    toast(t('Proposta aceita: {0}. Para desfazer, use Ctrl+Z.', translateText(plural(done.length + gone.length, 'item', 'itens'))));
  } finally { busy = false; draw(); render(); hint(); }
}
function refuse() { if (!draftNow()?.shown || busy) return; talk.answer = { kind: 'refused' }; closeDraft(); render(); hint(); }
// What the user wrote in the chat is a change of the proposal, for an AI that waits for the answer and does not hear the chat
function askChange(text) {
  if (!waits() || !talk.waiting) return false;
  draftNow().shown = false;
  talk.answer = { kind: 'change', text: text.slice(0, 8000) };
  render();
  return true;
}

// The AI only hears of the answer while it waits for it
function hint() { if (talk.answer && !talk.answer.told && !talk.waiting && !chat.hears) toast(t('A IA já não estava esperando. Diga a ela, na conversa, que você respondeu no editor.'), 'warn', 6000); }

// What was accepted since the AI began, in each project the user may change now: [[project, rows]]
const accepted = () => (session?.project === app.project ? [...session.of].filter(([p, s]) => s.rows.size && canChange(p)).map(([p, s]) => [p, s.rows]) : []);
// Selects what is in the project of everything accepted since the AI began
function selectSession() {
  const uids = accepted().flatMap(([p, rows]) => [...rows.keys()].filter(u => !isSetting(u) && p.find(u) && !['removed', 'vegRemoved'].includes(p.kindOf(u))));
  if (uids.length) app.editor.select(uids); else toast(t('Não há mais nada da IA no mapa para selecionar.'), 'warn');
}

// Takes back everything accepted since the AI began. What the user changed later stays
function undoSession() {
  const same = (a, b) => JSON.stringify(a.data) === JSON.stringify(b.data), all = accepted(), items = [], left = [];
  if (!all.length) return;
  for (const [p, rows] of all) {
    const back = [];
    for (const [uid, r] of rows) { const now = snapOf(p, uid); if (same(now, r.before)) continue; if (same(now, r.after)) back.push({ uid, kind: r.before.kind, data: r.before.data }); else left.push(uid); }
    session.of.delete(p);
    if (back.length) putStep(p, t('Desfazer a sessão da IA'), back);
    items.push(...back);
  }
  toast(left.length ? t('Desfeito: {0}. Ficaram {1} que você mudou depois.', translateText(plural(items.length, 'item', 'itens')), translateText(plural(left.length, 'item', 'itens'))) : t('Desfeito: {0}.', translateText(plural(items.length, 'item', 'itens'))));
  render();
}

// What the AI is doing now (listening and waiting for an answer are not it)
const working = () => [...link.jobs.values()].filter(j => j.tool !== 'proposal' && j.tool !== 'chat');
// The user gives up what they asked for: it stops at once, or at the next step of the AI. A change of a proposal takes the proposal back to how it was; what
// a first request had made stays in the draft, for the user to keep or not, until they ask for something else
async function cancel(why = '') {
  const told = new Set(), d = draftNow();
  halted = true;
  for (const j of link.jobs.values()) if (j.tool !== 'chat') { j.stop(CANCELLED); told.add(j.session); }
  // (one that listens already is not doing anything; one the pause had stopped in the middle is told that this is over)
  for (const s of new Set([...chat.sessions, talk.last])) if (link.programs.has(s) && !told.has(s)) { const waited = giveUpWait(s); if (!listens(s)) chat.cancelled.set(s, false); else if (waited) tellAi(s, CANCELLED, true); }
  for (const s of told) chat.cancelled.set(s, true);
  cancelTalk(why);
  render();
  for (let i = 0; d?.busy && i < 200; i++) await new Promise(done => setTimeout(done, 25));
  if (!d || d !== draftNow() || d.shown) return;
  if (d.good) { d.rewind(); d.show(); talk.answer = null; show(); } else { d.left = true; halted = true; render(); }
}

// The AI stopped before the end: what there is becomes its proposal
function showDraft() { const d = draftNow(); if (!d || d.shown || working().length || !d.follow().rows().size) return; d.show(); talk.answer = null; show(); }

function camera(on) { opts.follow = on; keep(); setFollow(on, render); render(); }

// Flies to the proposal: to what is on the map (a TextDraw is on the screen of the player, and a setting is nowhere)
const placesOf = (d) => [...(d?.rows().values() || [])].filter(r => r.kind !== 'textDraws').map(r => r.after.data || r.before.data).filter(o => Number.isFinite(o?.x));
const goThere = goToProposal;

// ---------------------------------------------------------------------------  the marked place

let marking = null, own = null, prevHook = null, corners = [], pointer = null, sign = null, signOn = true;
const signMat = new THREE.LineBasicMaterial({ color: 0x4fc3ff, depthTest: false, transparent: true });

function startMark(kind) {
  if (marking === kind) { stopMark(); return; }
  stopMark();
  stopMeasure();
  app.editor.cancelPlacing();
  marking = kind; corners = [];
  prevHook = app.editor.clickHook;
  const hook = own = app.editor.clickHook = () => { if (marking && own === hook) return true; if (app.editor.clickHook === hook) app.editor.clickHook = null; return false; };
  render(); drawMark();
}
function stopMark() {
  if (!marking) return;
  marking = null; corners = []; pointer = null;
  if (app.editor.clickHook === own) app.editor.clickHook = prevHook;
  own = prevHook = null;
  render(); drawMark();
}
function closeArea() { if (corners.length < 3) { toast(t('Marque pelo menos três cantos.'), 'warn'); return; } const area = corners; stopMark(); setMark(null, area); }

function bindMouse() {
  const dom = app.vp.renderer.domElement;
  let from = null;
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (!marking || e.button !== 0 || e.target !== dom) return;
    if (app.editor.clickHook !== own) { stopMark(); return; }                        // another tool took the clicks on the map
    e.stopPropagation(); e.preventDefault();
    from = [e.clientX, e.clientY];
  }, true);
  window.addEventListener('pointerup', (e) => {
    if (!marking || e.button !== 0 || !from) return;
    from = null;
    e.stopPropagation();
    const g = groundAt(app.editor, app.vp.ndc(e));
    if (!g) { toast(t('Não há chão nesse lugar.'), 'warn'); return; }
    if (marking === 'point') { stopMark(); setMark({ x: g.x, y: g.y, z: g.z }); return; }
    const first = corners[0], r = dom.getBoundingClientRect();
    if (corners.length >= 3) {                                                        // a click on the first corner closes the area
      const p = new THREE.Vector3(...first).project(app.vp.camera);
      if (Math.hypot((p.x + 1) / 2 * r.width - (e.clientX - r.left), (1 - p.y) / 2 * r.height - (e.clientY - r.top)) < 14) { closeArea(); return; }
    }
    const last = corners[corners.length - 1];
    if (last && Math.hypot(last[0] - g.x, last[1] - g.y) < 0.2) { if (e.detail > 1) closeArea(); return; }     // (a double click ends it)
    if (corners.length < 60) corners.push([g.x, g.y, g.z]);
    drawMark(); renderMark();
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (marking !== 'area' || !corners.length || e.target !== dom || e.buttons & 6) return;
    const first = !pointer;
    pointer = e;
    if (first) requestAnimationFrame(() => { const ev = pointer; pointer = null; if (marking !== 'area') return; const g = groundAt(app.editor, app.vp.ndc(ev)); drawMark(g && [g.x, g.y, g.z]); });
  });
  window.addEventListener('keydown', (e) => {
    if (!marking || /^(input|textarea|select)$/i.test(e.target.tagName || '')) return;
    if (e.key === 'Escape') stopMark();
    else if (marking === 'area' && e.key === 'Enter') closeArea();
    else if (marking === 'area' && (e.key === 'Backspace' || (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)))) { corners.pop(); drawMark(); renderMark(); } else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
}

// The marked place on the map while the control by AI is on: a ring and a post, or the outline of the area
function drawMark(next = null) {
  if (sign) { app.vp.scene.remove(sign); sign.traverse(o => o.geometry?.dispose()); sign = null; }
  const on = link.on && (open || marking || draftNow()), pts = marking === 'area' ? [...corners, ...(next ? [next] : [])] : mark.area, at = !marking && mark.at;
  if (on && (pts?.length || at)) {
    sign = new THREE.Group(); sign.name = 'aiMark'; sign.userData.noPick = true;
    const add = (list, closed) => { const g = new THREE.BufferGeometry().setFromPoints(list), l = closed ? new THREE.LineLoop(g, signMat) : new THREE.Line(g, signMat); l.renderOrder = 21; l.raycast = () => {}; sign.add(l); };
    const ring = ([x, y, z], r) => add(Array.from({ length: 24 }, (_, i) => new THREE.Vector3(x + r * Math.cos(i / 12 * Math.PI), y + r * Math.sin(i / 12 * Math.PI), z + 0.1)), true);
    if (at) { ring([at.x, at.y, at.z], 0.8); add([new THREE.Vector3(at.x, at.y, at.z), new THREE.Vector3(at.x, at.y, at.z + 3)], false); }
    if (pts?.length) { add(pts.map(p => new THREE.Vector3(p[0], p[1], p[2] + 0.1)), !marking); for (const p of pts) ring(p, 0.3); }
    sign.visible = signOn;
    app.vp.scene.add(sign);
  }
  app.vp.requestRender();
}

// ---------------------------------------------------------------------------  panel

const icon = (id) => `<svg><use href="#i-${id}"/></svg>`;
const button = (b, label, title = '', cls = '') => `<button type="button" class="btn small${cls ? ' ' + cls : ''}" data-b="${b}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;

function build() {
  panel = document.createElement('div');
  panel.className = 'builder-panel ai-panel';
  panel.hidden = true;
  panel.translate = false;
  for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown']) panel.addEventListener(ev, (e) => { if (!(ev === 'keydown' && e.key === 'Escape')) e.stopPropagation(); });
  // (the chat stays as it is while the rest is drawn again: the user may be writing in it)
  panel.innerHTML = '<div class="ai-part" data-top></div><div class="ai-part" data-chat></div><div class="ai-part" data-rest></div>';
  $('[data-chat]', panel).appendChild(chatBox());
  app.vp.renderer.domElement.parentElement.appendChild(panel);
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-b], [data-level], [data-cam], [data-ask]');
    if (!b) return;
    if (b.dataset.ask) { suggest(b.dataset.ask); return; }
    if (b.dataset.cam) { camera(b.dataset.cam === 'ai'); return; }
    if (b.dataset.level) { talk.level = opts.level = b.dataset.level; keep(); render(); return; }
    ({
      close: closeAi, on: () => turnOn(), off: turnOff, join: () => join(b.dataset.id), leave: () => disconnectProgram(b.dataset.id), again: checkPrograms, app: openApp, phrase: copyGreeting, draft: showDraft, drop: () => { if (!working().length) { talk.answer = { kind: 'refused' }; closeDraft(); render(); } },
      get: () => postJSON('/api/open_url', { url: GET_URL }).catch(() => window.open(GET_URL, '_blank', 'noopener')), allow: () => { denied.clear(); for (const c of link.programs.values()) allow(c); render(); },
      forget: () => { opts.allowed = []; keep(); toast(t('Cada programa vai pedir permissão de novo.')); render(); },
      cmd: async () => { await copyText(commandLine()); toast(t('Comando copiado. Cole num terminal do Windows e abra o Claude Code de novo.')); },
      json: async () => { await copyText(configJson()); toast(t('Configuração copiada. Cole onde o seu programa de IA pede os servidores MCP.')); },
      point: () => startMark('point'), area: () => startMark('area'), done: closeArea, unmark: () => { stopMark(); setMark(null); },
      stop: () => cancel(), all: () => accept(true), some: () => accept(false), refuse, change: () => writeTo(t('O que deve ficar diferente?')), go: goThere, session: undoSession, pick: selectSession,
      ...reportButtons,
    })[b.dataset.b]?.(b);
  });
  panel.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.row !== undefined) { if (el.checked) off.delete(el.dataset.row); else off.add(el.dataset.row); }
    else if (el.dataset.step !== undefined) {
      // (a long group has more items than the list shows)
      for (const r of rowsOf(draftNow())) if (r.title === el.dataset.step) { if (el.checked) off.delete(r.uid); else off.add(r.uid); }
      for (const c of $$('[data-row]', el.closest('.ai-step'))) c.checked = el.checked;
    }
    else if (el.dataset.aiGame) { setAiGame({ [el.dataset.aiGame]: el.value }); return; }
    else if (el.dataset.when) {
      setWhen({ [el.dataset.when]: el.value }); keep();
      if (el.dataset.when === 'close') postJSON('/api/ai/programs', { do: 'stay', on: when.close === 'stay' });
      else if (el.dataset.when === 'leave') keepSoon();
      else if (['play', 'full'].includes(el.dataset.when)) tellWays();
      else if (el.dataset.when === 'test' && when.test === 'go') { setPause('test', false); setPause('game', false); }
      return;
    } else return;
    marksChanged(); draw();
  });
}

// (the boxes of each run and the button follow the marked rows, without drawing the list again)
function marksChanged() {
  const rows = rowsOf(draftNow()), marked = rows.filter(r => !off.has(r.uid)).length, of = new Map();
  for (const r of rows) { const c = of.get(r.title) || [0, 0]; c[0]++; if (!off.has(r.uid)) c[1]++; of.set(r.title, c); }
  for (const h of $$('.ai-step [data-step]', panel)) { const [all, n] = of.get(h.dataset.step) || [0, 0]; h.checked = n > 0; h.indeterminate = n > 0 && n < all; }
  const b = $('[data-b="some"]', panel);
  if (b) { b.disabled = busy || marked === rows.length || !marked; b.textContent = t('Aceitar os marcados'); }
  paintScreen();
}

// Is there a program here that may use the editor?
const talks = () => connected().some(c => opts.allowed.includes(c.name) && !denied.has(c.name));
function programsHtml() {
  const list = connected();
  return stepsHtml(false, talks()) + list.map(c => { const no = denied.has(c.name), yes = opts.allowed.includes(c.name); return line(yes ? 'yes' : 'no', yes ? t('Conversa aberta: {0}', nameOf(c)) : no ? t('{0} sem permissão', nameOf(c)) : t('{0} esperando a sua permissão', nameOf(c)), no ? rowButton('allow', t('Permitir')) : ''); }).join('');
}

function markHtml() {
  const m = markPlace(), xy = (p) => `${num(p.x)}, ${num(p.y)}`;
  const text = marking === 'point' ? t('Clique no mapa no lugar que a IA deve usar. Esc: desistir.') : marking === 'area' ? t('Clique em cada canto da área. Duplo clique, Enter ou um clique no primeiro canto: terminar. Backspace: tirar o último. Esc: desistir.')
    : mark.area ? t('Área marcada: {0} cantos, em volta de {1}', mark.area.length, xy(m)) : mark.at ? t('Ponto marcado: {0}', xy(m)) : t('Marque um lugar, ou selecione itens, para a IA saber o que é "aqui".');
  return `<div class="bp-actions"><button type="button" class="btn small" data-b="point" aria-pressed="${marking === 'point'}">${esc(t('Marcar ponto'))}</button><button type="button" class="btn small" data-b="area" aria-pressed="${marking === 'area'}">${esc(t('Marcar área'))}</button>
    ${marking === 'area' && corners.length > 2 ? button('done', t('Terminar a área'), '', 'primary') : ''}${!marking && m ? button('unmark', t('Limpar a marcação')) : ''}</div><p class="bp-note">${esc(text)}</p>`;
}
// Does the camera go with the AI, or is it left with the user? In the panel, and in the bar over the map while it builds
const cameraHtml = () => [['ai', t('Acompanhar a IA'), t('A câmera vai até cada coisa que a IA criar. Mexer na câmera ou clicar no mapa deixa a câmera com você.')], ['me', t('Câmera livre'), t('A câmera fica onde você deixar, e as coisas que a IA criar aparecem no mapa do mesmo jeito.')]]
  .map(([id, label, title]) => { const on = following() === (id === 'ai'); return `<button type="button" class="chip${on ? ' active' : ''}" data-cam="${id}" aria-pressed="${on}" title="${esc(title)}">${esc(label)}</button>`; }).join('');

const renderMark = () => { const el = panel && $('[data-mark]', panel); if (el) el.innerHTML = markHtml(); };

const countOf = (d) => d.rows().size - farOf(d).size;
// The rows of the proposal the user can choose
function rowsOf(d) { if (!d) return []; const far = farOf(d); return [...d.rows().values()].filter(r => !far.has(r.uid)); }

// The TextDraws of the AI are nowhere on the map: the screen of the player shows them in the panel, without the ones the user left out. The effects run while the
// panel is on the screen, as in the game: from when the picture comes
const screenHtml = (d) => ([...d.rows().values()].some(r => r.kind === 'textDraws') ? `<canvas class="ai-screen" data-screen role="img" aria-label="${esc(t('A tela do jogador com os TextDraws da proposta'))}"></canvas>` : '');
let screenAt = '', screenFrom = 0, screenTimer = 0, screenTries = 0;
function paintScreen() {
  clearTimeout(screenTimer);
  const el = panel && open && $('[data-screen]', panel), d = draftNow();
  if (!el || !d || d.busy) return;
  const w = el.clientWidth * 2, h = Math.round(w * 9 / 16), now = d.count + '|' + [...off].join();
  if (now !== screenAt) { screenAt = now; screenFrom = performance.now(); screenTries = 0; }
  if (!w) { screenTimer = setTimeout(paintScreen, 500); return; }
  if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
  const g = el.getContext('2d'), bg = gameScreen(), tds = screenWith(d, new Set([...d.rows().keys()].filter(u => !off.has(u))));
  g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';      // (painted at twice its size: the small letters stay clear)
  if (bg.complete && bg.naturalWidth) g.drawImage(bg, 0, 0, w, h); else g.clearRect(0, 0, w, h);
  const got = paintTds(g, tds, { since: screenFrom, scale: [w / 1920, h / 1080] });
  if (tds.some(isAnimated)) screenTimer = setTimeout(paintScreen, document.hidden ? 1000 : 50);
  else if ((got.waiting || !bg.complete || !gtaFontsReady()) && screenTries++ < 60) screenTimer = setTimeout(paintScreen, 250);
}

function proposalHtml() {
  const d = draftNow();
  if (!d) return '';
  const whose = d.live === app.project ? '' : `<p class="bp-note">${esc(t('No projeto "{0}", que coexiste com este no mapa.', d.live.name))}</p>`;
  if (!d.shown) {
    const n = countOf(d), idle = !working().length && (d.left || halted || !link.programs.size || chat.hears > 0 || performance.now() - usedAt >= THINKS || d.returned);
    return `<div class="ai-box"><b>${esc(t('Rascunho da IA'))}</b>${whose}<p class="bp-note">${esc(d.returned ? t('A IA estava montando isto da última vez. Fique com o que já está no mapa, ou peça no chat para ela continuar.') : talk.answer?.kind === 'change' ? t('A IA vai ler o que você pediu e corrigir a proposta.') : d.left ? t('Você cancelou o pedido. Isto é o que a IA já tinha montado, e some quando você pedir outra coisa.') : t('A IA está montando. Cada coisa aparece no mapa assim que ela cria.'))}</p>
      ${n ? `<div class="bp-info">${esc(translateText(plural(n, 'item', 'itens')))}</div>${screenHtml(d)}${idle ? `${d.left || d.returned ? '' : `<p class="bp-note">${esc(t('Se a IA parou antes de terminar, você pode ficar com o que já está no mapa.'))}</p>`}<div class="bp-actions">${button('draft', t('Ver como proposta'))}${button('drop', t('Descartar'))}</div>` : ''}` : ''}</div>`;
  }
  d.follow();
  const far = farOf(d), rows = [...d.rows().values()].filter(r => !far.has(r.uid)), n = { new: 0, moved: 0, gone: 0 };
  if (!rows.length) return `<div class="ai-box"><b>${esc(t('Proposta da IA'))}</b><p class="bp-note warn">${esc(t('Você mudou tudo o que a IA propôs, e não sobrou nada para aceitar.'))}</p><div class="bp-actions">${button('refuse', t('Recusar'))}</div></div>`;
  for (const r of rows) n[stateOf(r)]++;
  const count = [n.new && translateText(plural(n.new, 'novo', 'novos')), n.moved && translateText(plural(n.moved, 'mudado', 'mudados')), n.gone && translateText(plural(n.gone, 'tirado', 'tirados'))].filter(Boolean).join(' · ');
  const steps = new Map();
  for (const r of rows) { if (!steps.has(r.title)) steps.set(r.title, []); steps.get(r.title).push(r); }
  let left = ROWS;
  const list = [...steps].map(([title, l]) => {
    const part = l.slice(0, Math.max(0, left)); left -= part.length;
    const on = l.filter(r => !off.has(r.uid)).length;
    return `<details class="ai-step"${steps.size === 1 && l.length <= 12 ? ' open' : ''}><summary><input type="checkbox" data-step="${esc(title)}"${on ? ' checked' : ''} aria-label="${esc(title)}"><span>${esc(title)}</span><small>${num(l.length)}</small></summary>
      ${part.map(r => `<label class="ai-row" data-state="${stateOf(r)}"><input type="checkbox" data-row="${esc(r.uid)}"${off.has(r.uid) ? '' : ' checked'}><span>${esc(labelOf(r))}</span></label>`).join('')}${part.length < l.length ? `<p class="bp-note">${esc(t('E mais {0}, que seguem a caixa deste grupo.', num(l.length - part.length)))}</p>` : ''}</details>`;
  }).join('');
  return `<div class="ai-box"><div class="ai-title"><b>${esc(t('Proposta da IA'))}</b>${placesOf(d).length ? button('go', t('Ir até lá')) : ''}</div>
    ${whose}
    ${d.note ? `<p class="ai-note">${esc(d.note)}</p>` : ''}<div class="bp-info">${esc(count)}</div>
    ${d.lost.size ? `<p class="bp-note warn">${esc(d.lost.size === 1 ? t('Conflito: 1 item que você também mudou fica como você deixou.') : t('Conflito: {0} itens que você também mudou ficam como você deixou.', num(d.lost.size)))}</p>` : ''}
    ${d.over.size ? `<p class="bp-note warn">${esc(d.over.size === 1 ? t('Conflito: 1 item que você também mudou fica como a IA fez.') : t('Conflito: {0} itens que você também mudou ficam como a IA fez.', num(d.over.size)))}</p>` : ''}
    ${screenHtml(d)}
    <div class="ai-list">${list}</div>
    <div class="bp-actions ai-ask">${button('all', t('Aceitar tudo'), '', 'primary')}${button('some', t('Aceitar os marcados'))}${button('change', t('Pedir mudança'))}${button('refuse', t('Recusar'))}</div></div>`;
}

const logHtml = () => log.slice().reverse().map(l => `<div class="ai-log${l.bad ? ' bad' : ''}"${l.bad ? ` title="${esc(l.bad)}"` : ''}><time>${esc(l.time.toLocaleTimeString(uiLocale()))}</time><span>${esc(l.what)}${l.bad ? ' · ' + esc(t('não deu certo')) : ''}</span></div>`).join('') || `<p class="bp-note">${esc(t('Nada ainda.'))}</p>`;
const renderLog = () => { const el = panel && $('[data-log]', panel); if (el) el.innerHTML = logHtml(); };

function render() {
  answered();
  showBar();
  if (!panel || !open) return;
  load();
  const top = $('[data-top]', panel), rest = $('[data-rest]', panel), where = $('.ai-list', panel)?.scrollTop, opened = $$('details[data-keep]', panel).filter(d => d.open).map(d => d.dataset.keep);
  const steps = $$('.ai-step', panel).map(d => d.open);
  const more = (id, title, html) => `<details class="ai-more" data-keep="${id}"${opened.includes(id) ? ' open' : ''}><summary>${esc(title)}</summary><div class="ai-lines">${html}</div></details>`;
  const head = `<div class="bp-head">${icon('ai')}<b>${esc(t('Controle por IA'))}</b><button type="button" class="btn icon small" data-b="close" title="${esc(t('Fechar'))}" aria-label="${esc(t('Fechar'))}">${icon('x')}</button></div>`;
  $('[data-chat]', panel).hidden = !link.on;
  if (!link.on) {
    rest.innerHTML = '';
    top.innerHTML = `${head}<p class="ai-note">${esc(t('Uma IA do seu computador, como o Claude Code, monta no mapa o que você pedir no chat daqui. O resultado aparece como proposta, e nada entra no projeto sem você aceitar.'))}</p>
      <p class="bp-note warn">${esc(t('O que a IA consultar (nomes, posições e fotos do mapa) vai para a empresa que faz a IA. Enquanto estiver desligado, nenhum programa consegue usar o editor.'))}</p>${startHtml()}`;
    return;
  }
  const level = (id, label, title) => `<button type="button" class="chip${opts.level === id ? ' active' : ''}" data-level="${id}" aria-pressed="${opts.level === id}" title="${esc(title)}">${esc(label)}</button>`;
  top.innerHTML = `${head}<div class="ai-lines">${programsHtml()}</div>`;
  renderChat();
  const talked = chat.list.length > 0, egs = more('asks', t('Exemplos de pedidos'), asksHtml());                 // (at hand while nothing was asked for yet)
  rest.innerHTML = `${talked ? '' : egs}${proposalHtml()}${reportHtml([...opened, ...$$('.ai-report details[data-keep]', panel).filter(d => !d.open).map(d => d.dataset.keep + '!')])}
    <div data-mark>${markHtml()}</div>
    <div class="bp-tabs">${level('look', t('Só olhar'), t('A IA consulta o mapa, tira fotos e testa no jogo se você permitir, mas não monta nada'))}${level('propose', t('Propor'), t('A IA também monta propostas, que só entram no projeto quando você aceita'))}</div>
    ${opts.level === 'propose' ? `<div class="bp-tabs">${cameraHtml()}</div>` : ''}
    ${accepted().length ? `<div class="bp-actions">${button('pick', t('Selecionar o que a IA fez'), t('Seleciona no mapa tudo o que você aceitou da IA desde que ela começou.'))}${button('session', t('Desfazer a sessão da IA'), t('Tira do projeto tudo o que você aceitou da IA desde que ela começou. O que você mudou depois fica.'))}</div>` : ''}
    ${talked ? egs : ''}
    ${more('when', t('O que fazer quando…'), whenHtml())}
    ${more('game', t('Teste da IA no jogo'), aiGameHtml())}
    ${more('link', t('Programas de IA e permissões'), `${stepsHtml(true, talks())}
      <p class="bp-note">${esc(t('Para começar uma conversa num programa que o editor não abre sozinho, cole nele esta frase.'))}</p><div class="bp-actions">${button('phrase', t('Copiar a frase'))}${programs.list.some(p => p.app) ? button('app', t('Abrir o app Claude')) : ''}</div>
      <p class="bp-note">${esc(t('Qualquer outro programa que aceite servidores MCP usa esta configuração.'))}</p><div class="bp-actions">${button('json', t('Copiar configuração'))}${programOf(CLAUDE) ? button('cmd', t('Copiar comando do Claude Code')) : ''}${opts.allowed.length ? button('forget', t('Esquecer as permissões')) : ''}</div>`)}
    ${more('log', t('Registro'), `<div class="ai-logs" data-log>${logHtml()}</div>`)}
    <div class="bp-actions">${button('off', t('Desligar'))}</div>`;
  if (where) { const l = $('.ai-list', panel); if (l) l.scrollTop = where; }
  if (steps.length) $$('.ai-step', panel).forEach((d, i) => { if (steps.length === $$('.ai-step', panel).length) d.open = steps[i]; });
  marksChanged();
  for (const b of $$('[data-b="all"], [data-b="refuse"], [data-b="change"]', panel)) b.disabled = busy;
  for (const b of $$('[data-b="join"], [data-b="leave"]', panel)) b.disabled = !!programs.busy;
}

// What one may ask for, for who never did: a click takes it to the text box
const asks = () => [t('Faça uma pracinha com bancos e uma fonte aqui'), t('Coloque postes dos dois lados desta rua'), t('Monte uma casa mobiliada de dois andares neste terreno'), t('Feche esta rua com um portão que abre com a tecla H'),
  t('Faça um lago com pedras e árvores neste gramado'), t('Estacione 3 carros azuis na frente destas casas'), t('Crie uma corrida em volta deste quarteirão'), t('Crie uma missão: pegar um carro aqui e entregar na praia'),
  app.project?.mode === 'sp' ? t('Coloque a gangue dos Ballas neste bairro') : t('Escreva o nome do servidor no topo da tela'), t('Deixe chovendo e de noite só no editor'), t('Teste o portão para mim')];
const asksHtml = () => `<p class="bp-note">${esc(t('Clique em um para levá-lo à caixa de texto. Mude o que quiser antes de enviar.'))}</p>${asks().map(a => `<button type="button" class="ai-eg" data-ask="${esc(a)}">${esc(a)}</button>`).join('')}`;

// ---------------------------------------------------------------------------  the bar over the map

let quiet = 0;
function showBar() {
  if (!bar) return;
  if (open) for (const m of chat.list) m.read = true;                              // (kept with the message: it is still read after the page loads again)
  const jobs = cancelling() ? [] : working(), ready = waits() && !open, d = draftNow(), rest = THINKS - (performance.now() - usedAt), cam = opts.level === 'propose' ? cameraHtml() : '';
  clearTimeout(quiet);
  if (!link.on) { bar.hidden = true; return; }
  const lost = silent(), n = d && !d.shown ? countOf(d) : 0, say = (text, more) => { bar.innerHTML = `${icon('ai')}<span>${esc(text)}</span>${more}`; bar.hidden = false; }, items = () => translateText(plural(n, 'item', 'itens'));
  if (lost && when.quiet === 'cancel') { queueMicrotask(() => { if (silent()) cancel(t('A IA ficou 5 minutos sem dar sinal, e o pedido foi cancelado.')); }); bar.hidden = true; return; }
  if (paused() && !cancelling() && (jobs.length || chat.sessions.size)) say(PAUSED[paused()](), button('goon', t('Continuar')) + button('stop', t('Cancelar pedido')));
  else if (lost) { say(t('A IA está há {0} minutos sem dar sinal', lost), button('patient', t('Esperar')) + button('stop', t('Cancelar pedido'))); quiet = setTimeout(render, 20000); }
  else if (jobs.length) {
    const j = jobs[jobs.length - 1];
    bar.innerHTML = `${icon('ai')}<span>${esc(t('IA: {0}', WHAT[j.tool](j.args)))}</span>${cam}${button('stop', t('Cancelar pedido'))}`;
    bar.hidden = false;
  } else if (ready) {
    bar.innerHTML = `${icon('ai')}<span>${esc(t('A IA terminou uma proposta: {0}', translateText(plural(countOf(d), 'item', 'itens'))))}</span>${button('see', t('Ver proposta'), '', 'primary')}`;
    bar.hidden = false;
  } else if (!open && chat.list.at(-1)?.who === 'ai' && !chat.list.at(-1).read) {
    bar.innerHTML = `${icon('ai')}<span>${esc(t('A IA respondeu no chat'))}</span>${button('see', t('Ver'), '', 'primary')}`;
    bar.hidden = false;
  } else if (n && !open && !d.left && (d.returned || !link.programs.size)) say(d.returned ? t('A IA tinha deixado aqui: {0}', items()) : t('A IA saiu antes de terminar: {0}', items()), button('see', t('Ver'), '', 'primary'));
  else if (talking() || (d && !d.shown && !d.left && !d.returned && !chat.hears && link.programs.size && rest > 0 && n)) {              // (it thinks about what comes next)
    bar.innerHTML = `${icon('ai')}<span>${esc(n ? t('A IA está montando: {0}', items()) : talking() || t('A IA está trabalhando…'))}</span>${n ? cam : ''}${button('stop', t('Cancelar pedido'))}`;
    bar.hidden = false;
    quiet = setTimeout(render, talking() ? 20000 : rest + 50);
  } else if (cancelling()) bar.hidden = true;
  else quiet = setTimeout(() => { bar.hidden = true; }, 900);                       // (from one use of a tool to the next, the bar stays)
}

// From the notice of the end of a test in the game: the report, or what the AI corrected because of it (its proposal)
function showReport(what) {
  openAi();
  if (what === 'fixes') { showDraft(); goThere(); }
  $(what === 'fixes' ? '.ai-ask, .ai-box' : '.ai-report', panel)?.scrollIntoView({ block: 'nearest' });
}

export function openAi() {
  if (open) return;
  load();
  if (!panel) build();
  closeBuilder(); closeBrush(); closeTraffic(); closeWater(); app.emit('map-tool', 'ai');
  open = true;
  // (Ctrl+Z reaches what was accepted from the AI, also before the panel was closed and opened again, and nothing older)
  openScope('ai', { from: session?.project === app.project ? session.from : undefined });
  panel.hidden = false;
  render(); drawMark();
  if ($('.ai-report', panel)) seenReport();
  checkPrograms();
  $('#btnAi')?.setAttribute('aria-pressed', 'true');
}
let wasOpen = false;                              // was it open when a test in the editor began? It comes back at its end
export function closeAi() {
  if (!open) return;
  stopMark();
  open = false;
  closeScope('ai');
  panel.hidden = true;
  $('#btnAi')?.setAttribute('aria-pressed', 'false');
  drawMark(); showBar();
}

// The game was opened or closed (asked only when the AI waits for it): while it is open, the page looks if it was closed
let skipped = false, looking = 0;                 // skipped: the user told the AI to go on with this game open
function gameNow(on) {
  clearTimeout(looking);
  if (!on || when.test !== 'wait' || !link.on) { skipped = false; setPause('game', false); return; }
  if (paused() === 'game' || !skipped) { setPause('game', true); skipped = true; }
  looking = setTimeout(() => postJSON('/api/ai/game').then(r => gameNow(r.game), () => gameNow(false)), 3000);
}

export function setupAi() {
  load();
  bar = addMapBar(document.createElement('div'));
  bar.className = 'door-bar ai-bar'; bar.id = 'aiBar'; bar.hidden = true; bar.translate = false;
  bar.addEventListener('click', (e) => { const c = e.target.closest('[data-cam]')?.dataset.cam, b = e.target.closest('[data-b]')?.dataset.b; if (c) { camera(c === 'ai'); return; } if (b === 'stop') cancel(); else if (b === 'goon') goOn(); else if (b === 'patient') { beMorePatient(); showBar(); } else if (b === 'see') { const there = waits(); openAi(); if (there) goThere(); } });
  $('#btnAi')?.addEventListener('click', () => (open ? closeAi() : openAi()));
  bindMouse();
  setFollow(opts.follow, render);
  onPrograms(render);
  setupChat({ say: (text) => { dropLeft(); return askChange(text); }, cancel, changed: () => { if (open) render(); else showBar(); }, busy: () => working().length > 0 || performance.now() - usedAt < THINKS, options: load, keep });
  app.editor.moreMarks = (show) => { signOn = show; return [...proposalMarks(show), sign].filter(Boolean); };
  setupTools({ allow, show, used, hidden: () => { drawnAt = -1; draw(); render(); }, left: lostTalk });
  setupKeep();
  setupReport({ changed: () => { if (open) render(); }, open: showReport, fixes: () => { const d = draftNow(); return !!d && d.rows().size > 0; } });
  onPause(render);
  link.game = () => when.test === 'wait';
  // (a test the AI itself started does not stop it: it plays it)
  app.on('walk', (on) => { if (!on && wasOpen) { wasOpen = false; if (link.on) openAi(); } if (!on || (when.test === 'wait' && !walkNow()?.opts.by)) setPause('test', on); showBar(); });
  onLink((what, more) => {
    if (what === 'again') { backAgain(more); return; }
    if (what === 'game') { gameNow(more); return; }
    if (what === 'moved') { toast(t('O editor foi aberto em outra página, e o controle por IA parou nesta.'), 'warn', 9000); return; }
    if (what === 'dead') { toast(t('O controle por IA perdeu a ligação com o editor e foi desligado. Ligue de novo no painel.'), 'warn', 9000); return; }
    if (what === 'state' || what === 'bye') dropAsked(); if (what === 'state') { if (!link.on && opts.on && !link.programs.size) stopMark(); render(); drawMark(); } else { showBar(); if (halted && !working().length) render(); else if (open) renderChat(); } });
  onDraft(() => { halted = false; if (draftNow() && !draftNow().shown && talk.answer?.kind !== 'change') talk.answer = null; queueMicrotask(() => { draw(); drawMark(); render(); }); });
  onMark(() => { drawMark(); renderMark(); });
  onLanguageChange(() => { render(); drawNotice(); });
  app.on('map-tool', (who) => { if (who !== 'ai') { wasOpen = who === 'walk' && open; closeAi(); } });
  app.on('game-data', forgetBoxes);
  app.on('ai-camera', camera);                                 // (asked for in the chat: ai/desk.js)
  app.on('project-closing', () => {
    if (!app.project) return;
    // (what is being done now is for this project; the AI may be the one that opens the other)
    for (const j of link.jobs.values()) if (!['chat', 'proposal', 'editor_action'].includes(j.tool)) j.stop(GONE);
    const had = !!draftNow(), whose = draftNow()?.live.name || app.project.name, became = leaveDraft();
    projectLeft(whose, became);
    if (had) talk.answer = { kind: 'gone', told: true, kept: became === 'kept' };
    session = null; off = new Set(); stopMark(); setMark(null); });
  // (a project beside the open one leaves the map: what the AI was making in it goes along, as when the open one closes)
  app.editor.on('extra-closing', (project) => {
    session?.of.delete(project);
    const d = draftNow();
    if (d?.live !== project) return;
    for (const j of link.jobs.values()) if (['run_commands', 'undo'].includes(j.tool)) j.stop(besideGone(project.name));
    const by = d.by, seen = d.shown, answer = { kind: 'gone', away: project.name, kept: leaveDraft() === 'kept' };
    if (seen) talk.answer = answer;
    else if (by) tellAi(by, besideLeft(project.name, answer.kept));
    off = new Set(); render();
  });
  app.on('project', () => { render(); comeBack(); });
  app.editor.on('extra-opened', (project) => comeBack(project));       // (or it may be changed from now on)
  // (after the map has taken the change)
  app.on('project-change', () => queueMicrotask(() => { if (draftNow()) { draftNow().follow(); draw(); refreshProposal(); } if (open && session) render(); }));
  if (opts.on) turnOn(false);
}
