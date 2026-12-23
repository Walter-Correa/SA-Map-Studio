// SPDX-License-Identifier: MPL-2.0
// The right panel of the Sequences tab of the Areas tool (editor/sequences.js): the list of the sequences and, with one chosen, its commands or its
// start marker, the steps in order (each one with its objective, what it uses, how it fails and the actions when it starts and ends, from the list of
// the areas: ui/areaPanel.js actionListHtml), the prize and the messages. A place of a step is picked with a click on the map. Every change is one step
// of the undo history.
import { app, $, esc, fmt, showConfirm, modelLabel, plural } from './common.js';
import { t } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { renderInspector } from './inspector.js';
import { makeSequence, makeSeqStep, SEQ_STEPS, SEQ_MAX_STEPS, SEQ_MAX_ACTIONS } from '../editor/project.js';
import { STEP_NAMES, STEP_TEXTS, usesArea, usesPoint, leaveOk, stepMissing, nextSeqName, freeCmd, cmdClash, cmdReserved } from '../editor/sequences.js';
import { actionListHtml, bindActionList } from './areaPanel.js';
import { WEAPONS } from '../world/spWeapons.js';
import { MAP_ICONS } from '../world/mapicons.js';
import { SP_NAMES } from '../editor/gates.js';

let chosen = '', openStep = -1, openAct = { part: '', j: -1 }, picking = '', prevHook = null, ownHook = null;
const isMp = () => app.project?.mode !== 'sp';
const ctx = () => ({ mode: isMp() ? 'mp' : 'sp', seq: true });
const seqOf = () => app.project?.sequences?.find(s => s.uid === chosen) || null;
export const chosenSequence = () => seqOf();
export const chosenStep = () => openStep;

const num = (id, label, value, attrs = {}) => `<label class="field">${label}${numStep(`<input type="number" id="${id}" value="${fmt(value, 3)}" ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>`)}</label>`;
const sel = (id, label, opts, v) => `<label class="field">${label}<select id="${id}">${opts.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
const check = (id, label, on) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
const text = (id, label, v, max = 200) => `<label class="field">${label}<input type="text" id="${id}" maxlength="${max}" value="${esc(v)}" spellcheck="false"></label>`;
const pickBtn = (what) => `<button type="button" class="btn small block" data-sq-pick="${what}" aria-pressed="${picking === what}"><svg><use href="#i-pin"/></svg>${picking === what ? 'Clique no mapa (Esc cancela)' : 'Escolher no mapa'}</button>`;
const nameOf = (p, uid) => { const o = p.find(uid); return o ? (o.name || o.comment || (p.kindOf(uid) === 'vehicles' ? `${modelLabel(o.model)} (${o.model})` : t('Pickup {0}', o.model))) : t('Apagado'); };

// One change of the chosen sequence, as one step of the history
function save(label, fn, redraw = true) {
  const s = seqOf();
  if (!s) return;
  app.project.updateItems(label, [s.uid], (o) => { fn(o); Object.assign(o, makeSequence(o)); });
  if (redraw) renderInspector();
}
const saveStep = (label, fn, redraw = true) => save(label, (o) => { const st = o.steps[openStep]; if (st) fn(st); }, redraw);

// ------------------------------------------------------------------------------------------------ the list
function listHtml() {
  const p = app.project, list = p.sequences || [], mp = isMp(), clash = cmdClash(list);
  const rows = list.map(s => `<li class="area-row" data-sq-open="${s.uid}"><svg class="seq-icon"><use href="#i-flag"/></svg>`
    + `<span class="area-row-name">${esc(s.name)}</span><span class="area-row-sub ${clash.has(s.uid) ? 'warn' : ''}">${mp ? `/${esc(s.cmd)} · ` : ''}${esc(plural(s.steps.length, 'passo', 'passos'))}</span></li>`).join('');
  return `<div class="insp-section"><div class="insp-label">Sequências <span class="tag">${list.length}</span></div>
    ${list.length ? `<ul class="area-rows">${rows}</ul>` : '<p class="insp-note">Nenhuma sequência. Uma sequência é um tutorial ou uma missão simples: passos em ordem, cada um com um objetivo na tela e um marcador no mapa.</p>'}
    <button type="button" class="btn small block" data-sq="new"><svg><use href="#i-plus"/></svg>Nova sequência</button>
    <p class="insp-note">${mp ? 'O jogador começa com um comando e cancela com outro. Cada jogador fica no seu passo, ao mesmo tempo que os outros.' : 'Um marcador no mapa começa a sequência, como as missões paralelas do jogo. Ela não começa durante outra missão.'}</p>
  </div>`;
}

// ------------------------------------------------------------------------------------------------ a sequence
function stepRow(s, st, i) {
  const miss = stepMissing(app.project, st);
  return `<li class="menu-opt ${openStep === i ? 'sel' : ''}" data-st="${i}"><span><b>${i + 1}.</b> ${esc(t(STEP_NAMES[st.type]))}${miss ? ` <i class="warn">(${esc(miss === 'area' ? t('sem área') : miss === 'pickup' ? t('sem pickup') : t('sem veículo'))})</i>` : ''}</span>`
    + `<button type="button" class="btn small icon" data-stmove="${i}" data-to="${i - 1}" title="${esc(t('Subir'))}" ${i ? '' : 'disabled'}><svg><use href="#i-up"/></svg></button>`
    + `<button type="button" class="btn small icon" data-stmove="${i}" data-to="${i + 1}" title="${esc(t('Descer'))}" ${i < s.steps.length - 1 ? '' : 'disabled'}><svg><use href="#i-down"/></svg></button>`
    + `<button type="button" class="btn small icon" data-stdel="${i}" title="${esc(t('Apagar'))}" aria-label="${esc(t('Apagar'))}"><svg><use href="#i-trash"/></svg></button></li>`;
}

function stepHtml(st) {
  const p = app.project, mp = isMp();
  let h = sel('stType', 'Passo', SEQ_STEPS.map(k => [k, t(STEP_NAMES[k])]), st.type);
  h += text('stText', 'Objetivo na tela', st.text);
  if (st.text) h += num('stTextTime', 'Tempo na tela (s)', st.textTime / 1000, { step: 0.5, min: 0.5, max: 60 });
  if (st.type === 'goto') h += sel('stTarget', 'Ir até', [['point', t('Um checkpoint')], ['area', t('Uma área')]], st.target);
  if (usesArea(st)) h += sel('stArea', 'Área', [['', t('Escolha')], ...p.areas.map(a => [a.uid, a.name])], st.area);
  if (usesPoint(st)) {
    h += `<div class="pair">${num('stX', 'X', st.x, { step: 0.5 })}${num('stY', 'Y', st.y, { step: 0.5 })}</div><div class="pair">${num('stZ', 'Z', st.z, { step: 0.5 })}${num('stSize', 'Tamanho (m)', st.size, { step: 0.5, min: 1, max: 50 })}</div>`;
    h += pickBtn('step');
  }
  if (st.type === 'vehicle') {
    h += sel('stVeh', 'Veículo', [['', t('Qualquer veículo dos modelos abaixo')], ...p.vehicles.map(v => [v.uid, nameOf(p, v.uid)])], st.vehicle);
    if (!st.vehicle) h += `<label class="field">Modelos (vazio: qualquer um)<input type="text" id="stModels" value="${esc(st.models.join(', '))}" spellcheck="false" placeholder="411, 541"></label>`;
  }
  if (st.type === 'pickup') h += sel('stPickup', 'Pickup', [['', t('Escolha')], ...p.pickups.map(k => [k.uid, nameOf(p, k.uid)])], st.pickup);
  if (st.type === 'reach') h += num('stSec', 'Tempo para chegar (s)', st.seconds, { step: 1, min: 1, max: 3600 });
  if (st.type === 'stay') h += num('stSec', 'Tempo dentro (s)', st.seconds, { step: 1, min: 1, max: 3600 });
  if (st.type === 'wait') {
    const c = p.cameras || { shots: [], paths: [] };
    h += num('stSec', 'Duração (s)', st.seconds, { step: 0.5, min: 0.5, max: 3600 });
    h += sel('stCam', 'Câmera', [['', t('Nenhuma (só esperar)')], ...c.shots.map(x => [x.id, x.name]), ...c.paths.map(x => [x.id, t('Movimento: {0}', x.name)])], st.cam);
  }
  if (st.type !== 'wait') h += check('stMarker', 'Marcador no mapa e no radar', st.marker);
  // how it fails
  h += '<div class="insp-label sub">Falha</div>';
  if (st.type !== 'reach' && st.type !== 'wait') h += num('stFailTime', 'Por tempo (s; 0: sem limite)', st.failTime, { step: 1, min: 0, max: 3600 });
  h += check('stFailDeath', 'Se o jogador morrer', st.failDeath);
  if (leaveOk(st)) h += check('stFailVeh', 'Se sair do veículo', st.failVehicle);
  // the actions
  const open = (part) => (openAct.part === part ? openAct.j : -1);
  h += `<div class="insp-label sub">Ao começar o passo</div>${actionListHtml(st.onStart, open('s'), ctx(), 'sqs', SEQ_MAX_ACTIONS)}`;
  h += `<div class="insp-label sub">Ao terminar o passo</div>${actionListHtml(st.onEnd, open('e'), ctx(), 'sqe', SEQ_MAX_ACTIONS)}`;
  return `<div class="menu-edit" id="stEdit">${h}</div>`;
}

function seqHtml(s) {
  const mp = isMp(), pz = s.prize, clash = cmdClash(app.project.sequences).has(s.uid), reserved = cmdReserved([s]).has(s.uid);
  return `<div id="seqPanel">
    <div class="insp-title"><svg class="seq-icon big"><use href="#i-flag"/></svg><div><div class="insp-name">${esc(s.name)}</div><div class="insp-sub">${esc(plural(s.steps.length, 'passo', 'passos'))}</div></div></div>
    <div class="btn-row"><button type="button" class="btn small" data-sq="back"><svg><use href="#i-up"/></svg>Todas as sequências</button>
      <button type="button" class="btn small danger" data-sq="del"><svg><use href="#i-trash"/></svg>Apagar</button></div>
    <div class="insp-section"><div class="insp-label">Sequência</div>
      ${text('sqName', 'Nome', s.name, 60)}
      ${mp ? `<div class="pair">${text('sqCmd', 'Comando para começar', '/' + s.cmd, 25)}${text('sqCancel', 'Comando para cancelar', '/' + s.cancelCmd, 25)}</div>
        ${reserved ? '<p class="insp-note warn">Os scripts do mapa ou o servidor de teste já usam esse comando.</p>' : clash ? '<p class="insp-note warn">Outra sequência usa o mesmo comando.</p>' : ''}`
        : `<div class="pair">${num('sqSX', 'X', s.start.x, { step: 0.5 })}${num('sqSY', 'Y', s.start.y, { step: 0.5 })}</div>${num('sqSZ', 'Z', s.start.z, { step: 0.5 })}${pickBtn('start')}
        <p class="insp-note">O marcador vermelho que começa a sequência.</p>
        ${sel('sqIcon', 'Ícone no radar', MAP_ICONS.filter(ic => ic.id >= 5 && !ic.warn).map(ic => [ic.id, `${ic.id} - ${t(ic.name)}`]), s.start.icon)}
        ${sel('sqKey', 'Tecla para cancelar', [...SP_NAMES].sort((a, b) => a[1].localeCompare(b[1])), s.cancelKey)}`}
    </div>
    <div class="insp-section"><div class="insp-label">Passos <span class="tag">${s.steps.length}</span></div>
      ${s.steps.length ? `<ul class="menu-opts" id="stList">${s.steps.map((st, i) => stepRow(s, st, i)).join('')}</ul>` : '<p class="insp-note">Nenhum passo ainda.</p>'}
      ${sel('stNew', 'Novo passo', SEQ_STEPS.map(k => [k, t(STEP_NAMES[k])]), 'goto')}
      <button type="button" class="btn small block" data-sq="addStep" ${s.steps.length >= SEQ_MAX_STEPS ? 'disabled' : ''}><svg><use href="#i-plus"/></svg>Adicionar</button>
      ${s.steps[openStep] ? stepHtml(s.steps[openStep]) : ''}
    </div>
    <div class="insp-section"><div class="insp-label">No fim</div>
      ${text('sqEnd', 'Mensagem ao completar', s.endText)}
      ${text('sqFail', 'Mensagem ao falhar', s.failText)}
      ${num('pzMoney', 'Dinheiro', pz.money, { step: 100, min: 0, max: 99999999 })}
      <div class="pair">${sel('pzWeapon', 'Arma', [[0, t('Nenhuma')], ...WEAPONS.map(w => [w.id, w.name])], pz.weapon)}${pz.weapon ? num('pzAmmo', 'Munição', pz.ammo, { step: 10, min: 1, max: 9999 }) : ''}</div>
      ${check('pzTele', 'Levar o jogador para outro lugar', pz.teleport)}
      ${pz.teleport ? `<div class="pair">${num('pzX', 'X', pz.x, { step: 0.5 })}${num('pzY', 'Y', pz.y, { step: 0.5 })}</div><div class="pair">${num('pzZ', 'Z', pz.z, { step: 0.5 })}${num('pzRot', 'Ângulo', pz.rot, { step: 5 })}</div>
        ${mp ? `<div class="pair">${num('pzInt', 'Interior', pz.interior, { step: 1, min: 0, max: 255 })}${num('pzWorld', 'Mundo virtual', pz.world, { step: 1, min: 0 })}</div>` : ''}${pickBtn('prize')}` : ''}
    </div>
  </div>`;
}

export function renderSeqPanel(el) {
  const s = seqOf();
  if (chosen && !s) { chosen = ''; openStep = -1; }
  if (s && !s.steps[openStep]) openStep = -1;
  el.innerHTML = s ? seqHtml(s) : `<div id="seqPanel">${listHtml()}</div>`;
  const box = $('#seqPanel', el);
  bindNumSteps(box);
  box.addEventListener('click', onClick);
  box.addEventListener('change', onChange);
  if (s?.steps[openStep]) {
    const st = s.steps[openStep];
    for (const [P, part, key] of [['sqs', 's', 'onStart'], ['sqe', 'e', 'onEnd']]) {
      bindActionList(P, {
        actions: st[key], open: openAct.part === part ? openAct.j : -1, c: ctx(), rerender: renderInspector,
        change: (fn, redraw) => saveStep(t('Alterar as ações do passo'), (x) => fn(x[key]), redraw),
        setOpen: (j) => { openAct = j < 0 ? { part: '', j: -1 } : { part, j }; },
      });
    }
  }
}

// ------------------------------------------------------------------------------------------------ the clicks and the fields
function onClick(e) {
  if (e.target.closest('#sqs_list, #sqe_list, #sqs_edit, #sqe_edit')) return;     // (the actions: bindActionList)
  const p = app.project;
  const open = e.target.closest('[data-sq-open]');
  if (open) { chosen = open.dataset.sqOpen; openStep = -1; openAct = { part: '', j: -1 }; renderInspector(); app.emit('seq-view'); return; }
  const pick = e.target.closest('[data-sq-pick]');
  if (pick) { startPick(picking === pick.dataset.sqPick ? '' : pick.dataset.sqPick); return; }
  const act = e.target.closest('[data-sq]')?.dataset.sq;
  if (act === 'new') {
    const cam = app.vp?.camera?.position, list = p.sequences || [];
    const s = makeSequence({ name: nextSeqName(list, t('Sequência')), cmd: freeCmd(list, 'missao'), endText: t('Missão completa!'), failText: t('Missão falhou.'),
      start: cam ? { x: Math.round(cam.x), y: Math.round(cam.y), z: Math.round(app.editor.getSurfaceZAt?.(cam.x, cam.y) ?? cam.z) } : {} });
    p.addItems(t('Criar sequência'), 'sequences', [s]);
    chosen = s.uid; openStep = -1; renderInspector(); app.emit('seq-view'); return;
  }
  if (act === 'back') { chosen = ''; openStep = -1; startPick(''); renderInspector(); app.emit('seq-view'); return; }
  if (act === 'del') {
    const s = seqOf();
    if (!s) return;
    showConfirm(t('Apagar a sequência "{0}"?', s.name), { confirmText: 'Apagar', danger: true }).then((ok) => {
      if (!ok) return;
      p.deleteItems(t('Apagar sequência'), [s.uid]); chosen = ''; openStep = -1; renderInspector(); app.emit('seq-view');
    });
    return;
  }
  if (act === 'addStep') {
    const type = $('#stNew').value, cam = app.vp?.camera?.position;
    const z = cam ? app.editor.getSurfaceZAt?.(cam.x, cam.y) ?? cam.z : 0;
    let at = 0;
    save(t('Adicionar passo'), (o) => {
      o.steps.push(makeSeqStep({ type, text: t(STEP_TEXTS[type]), area: p.areas[0]?.uid || '', vehicle: p.vehicles[0]?.uid || '', pickup: p.pickups[0]?.uid || '',
        x: cam ? Math.round(cam.x) : 0, y: cam ? Math.round(cam.y) : 0, z: Math.round(z), seconds: type === 'reach' ? 60 : type === 'wait' ? 4 : 10 }));
      at = o.steps.length - 1;
    }, false);
    openStep = at; openAct = { part: '', j: -1 }; renderInspector(); app.emit('seq-view'); return;
  }
  const mv = e.target.closest('[data-stmove]');
  if (mv) {
    const from = +mv.dataset.stmove, to = +mv.dataset.to;
    save(t('Mover passo'), (o) => { if (to >= 0 && to < o.steps.length) o.steps.splice(to, 0, ...o.steps.splice(from, 1)); }, false);
    openStep = to; renderInspector(); app.emit('seq-view'); return;
  }
  const del = e.target.closest('[data-stdel]');
  if (del) { save(t('Apagar passo'), (o) => { o.steps.splice(+del.dataset.stdel, 1); }, false); openStep = -1; renderInspector(); app.emit('seq-view'); return; }
  const li = e.target.closest('[data-st]');
  if (li) { openStep = openStep === +li.dataset.st ? -1 : +li.dataset.st; openAct = { part: '', j: -1 }; renderInspector(); app.emit('seq-view'); }
}

const val = (id) => $('#' + id)?.value;
const nval = (id) => parseFloat(val(id));
function onChange(e) {
  const id = e.target.id;
  if (!id || e.target.closest('#sqs_list, #sqe_list, #sqs_edit, #sqe_edit')) return;
  const L = t('Alterar sequência');
  const F = {
    sqName: (o) => { o.name = val('sqName'); }, sqEnd: (o) => { o.endText = val('sqEnd'); }, sqFail: (o) => { o.failText = val('sqFail'); },
    sqCmd: (o) => { o.cmd = val('sqCmd'); }, sqCancel: (o) => { o.cancelCmd = val('sqCancel'); },
    sqSX: (o) => { o.start.x = nval('sqSX'); }, sqSY: (o) => { o.start.y = nval('sqSY'); }, sqSZ: (o) => { o.start.z = nval('sqSZ'); }, sqIcon: (o) => { o.start.icon = +val('sqIcon'); }, sqKey: (o) => { o.cancelKey = +val('sqKey'); },
    pzMoney: (o) => { o.prize.money = nval('pzMoney'); }, pzWeapon: (o) => { o.prize.weapon = +val('pzWeapon'); }, pzAmmo: (o) => { o.prize.ammo = nval('pzAmmo'); },
    pzTele: (o) => { o.prize.teleport = e.target.checked; }, pzX: (o) => { o.prize.x = nval('pzX'); }, pzY: (o) => { o.prize.y = nval('pzY'); }, pzZ: (o) => { o.prize.z = nval('pzZ'); },
    pzRot: (o) => { o.prize.rot = nval('pzRot'); }, pzInt: (o) => { o.prize.interior = nval('pzInt'); }, pzWorld: (o) => { o.prize.world = nval('pzWorld'); },
  };
  if (F[id]) { save(L, F[id], ['sqName', 'pzWeapon', 'pzTele', 'sqCmd', 'sqCancel'].includes(id)); if (/^(sqS|pz[XYZ])/.test(id)) app.emit('seq-view'); return; }
  const S = {
    stType: (st) => { const was = st.type; st.type = val('stType'); if (!st.text || st.text === t(STEP_TEXTS[was])) st.text = t(STEP_TEXTS[st.type]); },
    stText: (st) => { st.text = val('stText'); }, stTextTime: (st) => { st.textTime = nval('stTextTime') * 1000; },
    stTarget: (st) => { st.target = val('stTarget'); }, stArea: (st) => { st.area = val('stArea'); },
    stX: (st) => { st.x = nval('stX'); }, stY: (st) => { st.y = nval('stY'); }, stZ: (st) => { st.z = nval('stZ'); }, stSize: (st) => { st.size = nval('stSize'); },
    stVeh: (st) => { st.vehicle = val('stVeh'); }, stModels: (st) => { st.models = String(val('stModels')).split(/[\s,;]+/).filter(Boolean).map(Number); },
    stPickup: (st) => { st.pickup = val('stPickup'); }, stSec: (st) => { st.seconds = nval('stSec'); }, stCam: (st) => { st.cam = val('stCam'); },
    stMarker: (st) => { st.marker = e.target.checked; }, stFailTime: (st) => { st.failTime = nval('stFailTime'); },
    stFailDeath: (st) => { st.failDeath = e.target.checked; }, stFailVeh: (st) => { st.failVehicle = e.target.checked; },
  };
  if (S[id]) { saveStep(t('Alterar passo'), S[id], ['stType', 'stText', 'stTarget', 'stVeh', 'stArea', 'stPickup', 'stModels'].includes(id)); app.emit('seq-view'); }
}

// ------------------------------------------------------------------------------------------------ a place picked on the map
function startPick(what) {
  const ed = app.editor;
  picking = what;
  if (what && ed.clickHook !== ownHook) {
    prevHook = ed.clickHook;
    const hook = ownHook = ed.clickHook = (pt) => {
      if (ed.clickHook !== hook) return false;
      const w = picking;
      stopPick();
      const at = { x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10, z: Math.round(pt.z * 10) / 10 };
      if (w === 'start') save(t('Mudar o início da sequência'), (o) => { o.start = { ...at, icon: o.start.icon }; });
      else if (w === 'prize') save(t('Mudar o destino do prêmio'), (o) => { Object.assign(o.prize, at); });
      else if (w === 'step') saveStep(t('Mudar o lugar do passo'), (st) => { Object.assign(st, at); });
      app.emit('seq-view');
      return true;
    };
  } else if (!what) stopPick();
  app.vp.renderer.domElement.style.cursor = what ? 'crosshair' : '';
  renderInspector();
}
function stopPick() {
  const ed = app.editor;
  if (ownHook && ed.clickHook === ownHook) ed.clickHook = prevHook;
  ownHook = prevHook = null; picking = '';
  app.vp.renderer.domElement.style.cursor = '';
}
// Esc while picking a place
export function seqKey(e) {
  if (picking && e.key === 'Escape') { startPick(''); return true; }
  return false;
}
// The tab closes: nothing stays waiting for a click; a sequence to open (Find and replace, the diagnosis)
export function closeSeqPanel() { if (picking) stopPick(); }
export function openSequence(uid, step = -1) { app.editor.clearSelection(); chosen = uid; openStep = step; openAct = { part: '', j: -1 }; }
