// SPDX-License-Identifier: MPL-2.0
// The right panel of the areas and the world bounds (editor/areas.js): the shape, the look, what it is attached to, the Multiplayer options and
// the triggers with their conditions and actions (one list of actions with the checkpoints and pickups: ui/spInspector.js). The list of the
// areas, when the Areas tool is open and nothing is selected, is here too. Every change is one step of the undo history.
import * as THREE from 'three';
import { app, $, $$, esc, toast, fmt, showConfirm, plural } from './common.js';
import { t, translateText } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { AREA_SHAPES, AREA_WHEN, AREA_COLORS, makeArea, makeBound, makeTrigger, makeAction } from '../editor/project.js';
import { heightless, round, boxy, quarterOf, areaCrosses, templatesFor, templateTriggers, localCorners, turn } from '../editor/areas.js';
import { actionTypes, areaActionHtml, bindAreaAction, actionName } from './spInspector.js';
import { GATE_MP_KEYS, SP_NAMES } from '../editor/gates.js';

export const SHAPE_NAMES = { circle: 'Círculo', cylinder: 'Cilindro', sphere: 'Esfera', rectangle: 'Retângulo', cuboid: 'Cuboide', polygon: 'Polígono' };
export const WHEN_NAMES = { enter: 'Ao entrar', leave: 'Ao sair', stay: 'Ao ficar dentro um tempo', key: 'Ao apertar uma tecla dentro', while: 'Enquanto estiver dentro (repete)' };
const isMp = () => app.project?.mode !== 'sp';
const ctx = () => ({ mode: isMp() ? 'mp' : 'sp' });
const r2 = (v) => Math.round(v * 100) / 100;
const openTrig = new Map(), openAct = new Map();          // what is open in the panel of each area: the trigger, and the action "k:j"

const num = (id, label, value, attrs = {}) => `<label class="field">${label}${numStep(`<input type="number" id="${id}" value="${fmt(value, 3)}" ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>`)}</label>`;
const sel = (id, label, opts, v) => `<label class="field">${label}<select id="${id}">${opts.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
const listText = (a) => a.join(', ');
const readList = (s) => String(s || '').split(/[\s,;]+/).filter(Boolean).map(Number).filter(Number.isFinite);
const colorHex = (c) => '#' + (c & 0xFFFFFF).toString(16).padStart(6, '0');
const itemLabel = (p, uid) => {
  const o = p.find(uid);
  if (!o) return t('Apagado');
  const k = p.kindOf(uid);
  return p.list?.names?.get(uid) || o.name || o.comment || (k === 'vehicles' ? t('Veículo {0}', o.model) : t('Objeto {0}', o.model));
};

// ------------------------------------------------------------------------------------------------ one area
export function areaInspector(a) {
  const p = app.project, mp = isMp(), q = quarterOf(a.rz);
  const shapeOpts = AREA_SHAPES.map(s => [s, SHAPE_NAMES[s]]);
  const zLabel = a.shape === 'sphere' ? 'Centro Z' : heightless(a) ? 'Z (só no mapa)' : 'Base Z';
  let dims = '';
  if (round(a)) dims += num('arR', 'Raio (m)', a.r, { min: 0.5, step: 0.5 });
  if (boxy(a)) dims += `<div class="pair">${num('arSx', 'Largura X (m)', a.sx, { min: 0.5, step: 0.5 })}${num('arSy', 'Comprimento Y (m)', a.sy, { min: 0.5, step: 0.5 })}</div>`;
  if (a.shape === 'polygon') dims += `<label class="check"><input type="checkbox" id="arLimited" ${a.limited ? 'checked' : ''}> Limitar a altura</label>`;
  if (!heightless(a) && a.shape !== 'sphere') dims += num('arH', 'Altura (m)', a.h, { min: 0.1, step: 0.5 });
  if (!round(a)) dims += num('arRz', 'Giro (°)', a.rz, { step: 1 });
  const notes = [];
  if (boxy(a) && q < 0) notes.push(`<p class="insp-note">Girado fora de 90°: sai como polígono (o Streamer não gira retângulos).</p>`);
  if (a.shape === 'polygon') notes.push(`<p class="insp-note">${translateText(plural(a.points.length, 'ponto', 'pontos'))} · ${t('Arraste os pontos no mapa; o ponto no meio de um lado cria outro; botão direito num ponto apaga.')}</p>`);
  if (areaCrosses(a)) notes.push(`<p class="insp-note warn">Dois lados do polígono se cruzam: a área fica com um formato estranho no jogo.</p>`);
  if (heightless(a)) notes.push(`<p class="insp-note">Sem altura: vale do chão até o céu.</p>`);
  const att = a.attach ? p.find(a.attach.to) : null;
  const restricted = isMp() ? [...p.objects, ...p.pickups, ...p.checkpoints, ...p.mapIcons, ...p.labels, ...p.actors].filter(o => o.areas?.includes(a.uid)) : [];
  return `<div id="areaPanel">
    <div class="insp-title"><div class="area-swatch" style="background:${colorHex(a.color)}"></div><div>
      <div class="insp-name">${esc(a.name)}</div><div class="insp-sub">${esc(t(SHAPE_NAMES[a.shape]))}${a.triggers.length ? ` · ${translateText(plural(a.triggers.length, 'gatilho', 'gatilhos'))}` : ''}</div></div></div>
    <div class="btn-grid">
      <button type="button" class="btn" data-ar="focus"><svg><use href="#i-focus"/></svg>Focar</button>
      <button type="button" class="btn" data-ar="dup"><svg><use href="#i-copy"/></svg>Duplicar</button>
    </div>
    <button type="button" class="btn danger block" data-ar="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar área</button>

    <div class="insp-section"><div class="insp-label">Área</div>
      <label class="field">Nome<input type="text" id="arName" maxlength="60" value="${esc(a.name)}" spellcheck="false"></label>
      ${sel('arShape', 'Forma', shapeOpts, a.shape)}
      <div class="pair">${num('arX', 'X', a.x, { step: 0.5 })}${num('arY', 'Y', a.y, { step: 0.5 })}</div>
      ${num('arZ', zLabel, a.z, { step: 0.5 })}
      ${dims}${notes.join('')}
    </div>

    <div class="insp-section"><div class="insp-label">Aparência</div>
      <div class="area-colors">${AREA_COLORS.map(c => `<button type="button" class="area-color ${c === a.color ? 'on' : ''}" data-color="${c}" style="background:${colorHex(c)}" title="${colorHex(c)}" aria-label="${colorHex(c)}"></button>`).join('')}
        <label class="area-color-own" title="Outra cor"><input type="color" id="arColor" value="${colorHex(a.color)}"></label></div>
      ${num('arPrio', 'Prioridade (quando duas áreas se cobrem, a maior vem antes)', a.priority, { step: 1, min: -1000, max: 1000 })}
    </div>

    ${mp ? `<div class="insp-section"><div class="insp-label">Presa a um item</div>
      ${att ? `<p class="insp-note">${esc(t('Segue: {0}', itemLabel(p, a.attach.to)))}</p>` : `<p class="insp-note">Nenhum: a área fica parada.</p>`}
      <div class="door-row"><button type="button" class="btn small" id="arAttach">Escolher no mapa</button>${att ? '<button type="button" class="btn small" id="arDetach">Soltar</button>' : ''}</div>
      <p class="insp-note">Um objeto ou veículo do projeto: no jogo, a área anda junto, no lugar onde está agora em relação a ele.</p>
    </div>` : ''}

    ${mp ? `<div class="insp-section"><div class="insp-label">Multiplayer</div>
      <label class="field">Mundos virtuais (vazio = todos)<input type="text" id="arWorlds" value="${esc(listText(a.worlds))}" placeholder="0, 5" spellcheck="false"></label>
      <label class="field">Interiores (vazio = todos)<input type="text" id="arInts" value="${esc(listText(a.interiors))}" placeholder="0" spellcheck="false"></label>
      <label class="field">Só para estes jogadores (IDs, vazio = todos)<input type="text" id="arPlayers" value="${esc(listText(a.players))}" spellcheck="false"></label>
      <label class="check"><input type="checkbox" id="arSpec" ${a.spectate ? 'checked' : ''}> Vale para quem está espectando</label>
      <p class="insp-note">${t('Itens que só aparecem dentro desta área: {0}', restricted.length)}${restricted.length ? ` <button type="button" class="btn small" id="arShowOnly">Selecionar</button>` : ''}</p>
      <p class="insp-note">Escolha em cada objeto, pickup, checkpoint, MapIcon, texto 3D ou actor, em "Só aparece dentro de" (com o Streamer).</p>
    </div>` : ''}

    ${triggersHtml(a)}
  </div>`;
}

function keyOptions(tr) {
  if (isMp()) return sel('tgKey', 'Tecla', GATE_MP_KEYS.map(k => [k[0], `${k[0]} (${k[2] || k[3]})`]), tr.key);
  return sel('tgSpKey', 'Tecla', [...SP_NAMES].sort((a, b) => a[1].localeCompare(b[1])).map(([v, n]) => [v, n]), tr.spKey);
}

function triggersHtml(a) {
  const k = Math.min(openTrig.get(a.uid) ?? 0, a.triggers.length - 1);
  const tpl = templatesFor(ctx().mode);
  let h = `<div class="insp-section"><div class="insp-label">Gatilhos</div>
    ${sel('arTpl', 'Modelo pronto', [['', '—'], ...tpl.map(x => [x.id, t(x.name)])], '')}
    <ul class="menu-opts" id="tgList">${a.triggers.map((tr, i) => `<li class="menu-opt ${i === k ? 'sel' : ''}" data-tg="${i}"><span>${esc(t(WHEN_NAMES[tr.when]))} · ${translateText(plural(tr.actions.length, 'ação', 'ações'))}</span>`
      + `<button type="button" class="btn small icon" data-tgdel="${i}" title="Apagar gatilho"><svg><use href="#i-trash"/></svg></button></li>`).join('')}</ul>
    <button type="button" class="btn small" id="tgAdd" ${a.triggers.length >= 16 ? 'disabled' : ''}><svg><use href="#i-plus"/></svg>Adicionar gatilho</button>
    ${a.triggers.length ? '' : '<p class="insp-note">Sem gatilho a área ainda serve para limitar itens, dar nome a um lugar e o que mais vier.</p>'}`;
  const tr = a.triggers[k];
  if (tr) {
    const veh = tr.on !== 'foot';
    h += `<div class="menu-edit" id="tgEdit">
      ${sel('tgWhen', 'Quando', AREA_WHEN.map(w => [w, t(WHEN_NAMES[w])]), tr.when)}
      ${tr.when === 'stay' ? num('tgSec', 'Segundos dentro', tr.seconds, { min: 0.5, max: 3600, step: 0.5 }) : ''}
      ${tr.when === 'while' ? num('tgSec', 'A cada (segundos)', tr.seconds, { min: 0.5, max: 3600, step: 0.5 }) : ''}
      ${tr.when === 'key' ? keyOptions(tr) : ''}
      <details class="area-cond" ${openTrig.has(a.uid + ':cond') ? 'open' : ''}><summary>Condições</summary>
        ${sel('tgOn', 'Como', [['any', 'A pé ou em veículo'], ['foot', 'Só a pé'], ['vehicle', 'Só em veículo']], tr.on)}
        ${veh ? `${sel('tgSeat', 'No veículo', [['any', 'Motorista ou passageiro'], ['driver', 'Só motorista'], ['passenger', 'Só passageiro']], tr.seat)}
          <label class="field">Modelos de veículo (vazio = todos)<input type="text" id="tgModels" value="${esc(listText(tr.models))}" placeholder="411, 560" spellcheck="false"></label>
          ${num('tgSpeed', 'Acima de (km/h, 0 = qualquer)', tr.minSpeed, { min: 0, max: 400, step: 5 })}` : ''}
        <div class="pair">${sel('tgFrom', 'Das (hora)', [[-1, '—'], ...Array.from({ length: 24 }, (_, i) => [i, `${i}h`])], tr.hourFrom)}${sel('tgTo', 'Até (hora)', [[-1, '—'], ...Array.from({ length: 24 }, (_, i) => [i, `${i}h`])], tr.hourTo)}</div>
        <label class="field">Skins (vazio = todas)<input type="text" id="tgSkins" value="${esc(listText(tr.skins))}" placeholder="0, 294" spellcheck="false"></label>
        <label class="check"><input type="checkbox" id="tgOnce" ${tr.once ? 'checked' : ''}> Uma vez só</label>
        ${num('tgCool', 'Espera entre disparos (s)', tr.cooldown, { min: 0, max: 86400, step: 1 })}
      </details>
      <div class="insp-label">Ações, uma depois da outra</div>
      ${actionsHtml(a, k, tr)}
    </div>`;
  }
  return h + '</div>';
}

function actionsHtml(a, k, tr) {
  const [ok, oj] = String(openAct.get(a.uid) ?? '').split(':').map(Number);
  return actionListHtml(tr.actions, ok === k ? oj : -1, { ...ctx(), when: tr.when }, 'ac', 32);
}

// A list of actions one after the other (the triggers of the areas, the steps of the sequences: ui/seqPanel.js), with the one open below it. P: the
// start of the ids; open: the index of the action open (-1: none); c: { mode, seq }; max: the most actions
export function actionListHtml(actions, open, c, P = 'ac', max = 32) {
  const types = actionTypes(c);
  let h = `<ul class="menu-opts" id="${P}_list">${actions.map((ac, j) => `<li class="menu-opt ${open === j ? 'sel' : ''}" data-ac="${j}">`
    + `<span>${ac.wait ? `<span class="tag">+${fmt(ac.wait / 1000, 2)} s</span> ` : ''}${esc(t(actionName(ac.type)))}</span>`
    + `<button type="button" class="btn small icon" data-acmove="${j}" data-to="${j - 1}" title="Subir" ${j ? '' : 'disabled'}><svg><use href="#i-up"/></svg></button>`
    + `<button type="button" class="btn small icon" data-acmove="${j}" data-to="${j + 1}" title="Descer" ${j < actions.length - 1 ? '' : 'disabled'}><svg><use href="#i-down"/></svg></button>`
    + `<button type="button" class="btn small icon" data-acdel="${j}" title="Remover ação"><svg><use href="#i-trash"/></svg></button></li>`).join('')}</ul>`;
  // (the list on its own line: the names of the actions are long in some languages)
  h += `${sel(P + '_new', 'Nova ação', types.map(([v, n]) => [v, t(n)]), types[0]?.[0])}<button type="button" class="btn small block" id="${P}_add" style="margin: 4px 0;" ${actions.length >= max ? 'disabled' : ''}><svg><use href="#i-plus"/></svg>Adicionar</button>`;
  const ac = actions[open];
  if (ac) h += `<div class="menu-edit" id="${P}_edit">${sel(P + '_type', 'Ação', types.map(([v, n]) => [v, t(n)]), ac.type)}${areaActionHtml(ac, P, c)}</div>`;
  return h;
}
// change(fn, redraw): fn(list) changes the list in one step of the history (redraw: the panel is drawn again); setOpen(j): the action open
export function bindActionList(P, { actions, open, c, change, setOpen, rerender }) {
  const list = $('#' + P + '_list');
  if (!list) return;
  list.onclick = (e) => {
    const mv = e.target.closest('[data-acmove]');
    if (mv) {
      const from = +mv.dataset.acmove, to = +mv.dataset.to;
      change((l) => { if (to >= 0 && to < l.length) l.splice(to, 0, ...l.splice(from, 1)); });
      setOpen(to); rerender(); return;
    }
    const del = e.target.closest('[data-acdel]');
    if (del) { change((l) => { l.splice(+del.dataset.acdel, 1); }); setOpen(-1); rerender(); return; }
    const li = e.target.closest('[data-ac]');
    if (li) { setOpen(open === +li.dataset.ac ? -1 : +li.dataset.ac); rerender(); }
  };
  $('#' + P + '_add').onclick = () => {
    const type = $('#' + P + '_new').value;
    let j = 0;
    change((l) => { l.push(makeAction(defaultAction(type, {}, c))); j = l.length - 1; });
    setOpen(j); rerender();
  };
  if (!actions[open]) return;
  const saveAc = (fn, redraw = false) => change((l) => { const ac = l[open]; if (ac) l[open] = makeAction({ ...ac, ...fn(ac) }); }, redraw);
  const type = $('#' + P + '_type');
  if (type) type.onchange = () => saveAc((ac) => ({ ...defaultAction(type.value, ac, c), type: type.value }), true);
  bindAreaAction(P, (fn, redraw) => saveAc(fn, redraw));
  bindNumSteps($('#' + P + '_edit'));
}

// What a change of shape keeps: the size, the place and the heights as near as they can be
function reshape(a, to) {
  const o = { ...a, shape: to };
  const pts = localCorners(a), far = round(a) ? a.r : Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  if (to === 'circle' || to === 'cylinder' || to === 'sphere') o.r = round(a) ? a.r : r2(Math.max(0.5, far * 0.85));
  if (to === 'rectangle' || to === 'cuboid') {
    if (round(a)) { o.sx = o.sy = r2(a.r * 2); }
    else if (a.shape === 'polygon') {
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, [tx, ty] = turn(cx, cy, a.rz);
      o.sx = r2(Math.max(...xs) - Math.min(...xs)); o.sy = r2(Math.max(...ys) - Math.min(...ys)); o.x = r2(a.x + tx); o.y = r2(a.y + ty);
    }
  }
  if (to === 'polygon') { o.points = round(a) ? Array.from({ length: 12 }, (_, k) => [r2(a.r * Math.cos(k / 6 * Math.PI)), r2(a.r * Math.sin(k / 6 * Math.PI))]) : pts; o.limited = !heightless(a); }
  if (to === 'sphere' && a.shape !== 'sphere') o.z = heightless(a) ? a.z + 1 : r2(a.z + Math.min(a.h / 2, o.r));
  if (a.shape === 'sphere' && to !== 'sphere') { o.z = r2(a.z - a.r); o.h = r2(a.r * 2); }
  return o;
}

export function bindAreaInspector(a, rerender) {
  const p = app.project, uid = a.uid, root = $('#areaPanel');
  if (!root) return;
  bindNumSteps(root);
  const save = (label, fn, redraw = false) => {
    p.updateItems(label, [uid], (o) => { fn(o); Object.assign(o, makeArea(o)); });
    if (redraw) rerender();
  };
  const onNum = (id, key, label = 'Alterar área') => {
    const el = $('#' + id);
    if (el) el.onchange = () => { const v = parseFloat(String(el.value).replace(',', '.')); if (Number.isFinite(v)) save(label, (o) => { o[key] = v; }, true); };
  };
  $('#arName').onchange = () => save('Renomear área', (o) => { o.name = $('#arName').value; }, true);
  $('#arShape').onchange = () => save('Mudar a forma da área', (o) => Object.assign(o, reshape(o, $('#arShape').value)), true);
  // (attached: its place is kept by how far it is from the item)
  for (const [id, key] of [['arX', 'x'], ['arY', 'y'], ['arZ', 'z']]) {
    const el = $('#' + id);
    if (el) el.onchange = () => { const v = parseFloat(String(el.value).replace(',', '.')); if (Number.isFinite(v)) save('Mover área', (o) => { o[key] = v; if (o.attach) app.editor.attachFromItem(o); }, true); };
  }
  onNum('arR', 'r'); onNum('arSx', 'sx'); onNum('arSy', 'sy'); onNum('arH', 'h'); onNum('arRz', 'rz', 'Girar área'); onNum('arPrio', 'priority');
  const lim = $('#arLimited');
  if (lim) lim.onchange = () => save('Alterar área', (o) => { o.limited = lim.checked; }, true);
  root.querySelectorAll('[data-color]').forEach(b => { b.onclick = () => save('Mudar a cor da área', (o) => { o.color = +b.dataset.color; }, true); });
  $('#arColor').onchange = () => save('Mudar a cor da área', (o) => { o.color = parseInt($('#arColor').value.slice(1), 16); }, true);
  for (const [id, key] of [['arWorlds', 'worlds'], ['arInts', 'interiors'], ['arPlayers', 'players']]) {
    const el = $('#' + id);
    if (el) el.onchange = () => save('Alterar área', (o) => { o[key] = readList(el.value); }, true);
  }
  const spec = $('#arSpec');
  if (spec) spec.onchange = () => save('Alterar área', (o) => { o.spectate = spec.checked; });
  $('#arShowOnly')?.addEventListener('click', () => {
    const list = [...p.objects, ...p.pickups, ...p.checkpoints, ...p.mapIcons, ...p.labels, ...p.actors].filter(o => o.areas?.includes(uid)).map(o => o.uid);
    app.editor.select(list);
  });
  $('#arDetach')?.addEventListener('click', () => save('Soltar a área', (o) => { o.attach = null; }, true));
  const btnAttach = $('#arAttach');
  if (btnAttach) btnAttach.onclick = () => pickAttach(a, rerender);
  root.querySelectorAll('[data-ar]').forEach(b => {
    b.onclick = () => {
      const act = b.dataset.ar;
      if (act === 'focus') app.editor.focusSelection();
      else if (act === 'dup') app.editor.duplicateSelection();
      else if (act === 'del') app.editor.deleteSelection();
    };
  });
  bindTriggers(a, save, rerender);
}

// The next click on an object or a vehicle of the project attaches the area to it
function pickAttach(a, rerender) {
  const ed = app.editor, prev = ed.clickHook;
  toast('Clique no objeto ou veículo que a área vai seguir (Esc cancela)', 'ok', 5000);
  const done = () => { if (ed.clickHook === hook) ed.clickHook = prev; window.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
  const hook = (point, e) => {
    const hit = app.vp.raycast(app.vp.ndc(e), ed.pickTargets(), undefined, (h) => ['objects', 'vehicles'].includes(app.project.kindOf(h.object.userData.uid)));
    const u = hit?.object.userData.uid;
    done();
    if (!u) { toast('Nenhum objeto ou veículo do projeto nesse lugar', 'warn'); return true; }
    app.project.updateItems('Prender a área', [a.uid], (o) => {
      o.attach = { to: u, ox: 0, oy: 0, oz: 0 };
      ed.attachFromItem(o);
      Object.assign(o, makeArea(o));
    });
    ed.select([a.uid]);
    rerender();
    return true;
  };
  ed.clickHook = hook;
  window.addEventListener('keydown', esc, true);
}

function bindTriggers(a, save, rerender) {
  const uid = a.uid, k = Math.min(openTrig.get(uid) ?? 0, a.triggers.length - 1);
  const tpl = $('#arTpl');
  tpl.onchange = async () => {
    const x = templatesFor(ctx().mode).find(z => z.id === tpl.value);
    if (!x) return;
    if (a.triggers.length && !await showConfirm(t('Trocar os gatilhos desta área pelos do modelo "{0}"?', t(x.name)), { confirmText: 'Trocar' })) { tpl.value = ''; return; }
    const tr = templateTriggers(x, ctx().mode).map(z => ({ ...z, actions: z.actions.map(ac => ({ ...ac, text: ac.text ? t(ac.text) : ac.text })) }));
    save('Aplicar modelo de área', (o) => { o.triggers = tr; o.color = x.color; if (o.name.replace(/ \d+$/, '') === t('Área')) o.name = t(x.name); });
    openTrig.set(uid, 0); openAct.delete(uid);
    rerender();
  };
  const list = $('#tgList');
  list.onclick = (e) => {
    const del = e.target.closest('[data-tgdel]');
    if (del) { save('Apagar gatilho', (o) => { o.triggers.splice(+del.dataset.tgdel, 1); }); openTrig.set(uid, Math.max(0, +del.dataset.tgdel - 1)); openAct.delete(uid); rerender(); return; }
    const li = e.target.closest('[data-tg]');
    if (li) { openTrig.set(uid, +li.dataset.tg); openAct.delete(uid); rerender(); }
  };
  $('#tgAdd').onclick = () => {
    let n = 0;
    save('Adicionar gatilho', (o) => { o.triggers.push(makeTrigger({ when: 'enter' })); n = o.triggers.length - 1; });
    openTrig.set(uid, n); openAct.delete(uid); rerender();
  };
  if (k < 0) return;
  const saveTr = (fn, redraw = false) => save('Alterar gatilho', (o) => { const tr = o.triggers[k]; if (tr) { fn(tr); o.triggers[k] = makeTrigger(tr); } }, redraw);
  const on = (id, fn, redraw = false) => { const el = $('#' + id); if (el) el.onchange = () => saveTr((tr) => fn(tr, el), redraw); };
  on('tgWhen', (tr, el) => { tr.when = el.value; }, true);
  on('tgSec', (tr, el) => { tr.seconds = +el.value; });
  on('tgKey', (tr, el) => { tr.key = el.value; });
  on('tgSpKey', (tr, el) => { tr.spKey = +el.value; });
  on('tgOn', (tr, el) => { tr.on = el.value; }, true);
  on('tgSeat', (tr, el) => { tr.seat = el.value; });
  on('tgModels', (tr, el) => { tr.models = readList(el.value); }, true);
  on('tgSpeed', (tr, el) => { tr.minSpeed = +el.value; });
  on('tgFrom', (tr, el) => { tr.hourFrom = +el.value; });
  on('tgTo', (tr, el) => { tr.hourTo = +el.value; });
  on('tgSkins', (tr, el) => { tr.skins = readList(el.value); }, true);
  on('tgOnce', (tr, el) => { tr.once = el.checked; });
  on('tgCool', (tr, el) => { tr.cooldown = +el.value; });
  const det = $('#tgEdit details');
  if (det) det.ontoggle = () => { if (det.open) openTrig.set(uid + ':cond', 1); else openTrig.delete(uid + ':cond'); };
  // the actions
  const [ok, oj] = String(openAct.get(uid) ?? '').split(':').map(Number);
  bindActionList('ac', {
    actions: a.triggers[k]?.actions || [], open: ok === k ? oj : -1, c: { ...ctx(), when: a.triggers[k]?.when }, rerender,
    change: (fn, redraw) => saveTr((tr) => fn(tr.actions), redraw),
    setOpen: (j) => { if (j < 0) openAct.delete(uid); else openAct.set(uid, `${k}:${j}`); },
  });
}

// A new action starts with what makes sense for it: a teleport where the camera is, the bounds there are, a text (c.seq: of a sequence, where
// there is no area to name)
function defaultAction(type, was = {}, c = {}) {
  const cam = app.vp?.camera?.position;
  const d = { type, wait: was.wait || 0 };
  if (type === 'teleport' && cam) Object.assign(d, { x: Math.round(cam.x * 10) / 10, y: Math.round(cam.y * 10) / 10, z: Math.round(cam.z * 10) / 10 });
  if (type === 'boundsSet') d.bound = app.project?.bounds?.[0]?.uid || '';
  if (type === 'message' || type === 'chat') d.text = c.seq ? t('Muito bem!') : t('Bem-vindo a {area}').replace('{area}', '{area}');
  if (type === 'health') d.heal = 0;
  return d;
}

// ------------------------------------------------------------------------------------------------ world bounds
export function boundInspector(b) {
  const p = app.project, used = p.areas.filter(a => a.triggers.some(tr => tr.actions.some(ac => ac.type === 'boundsSet' && ac.bound === b.uid))).length;
  const minx = b.x - b.sx / 2, maxx = b.x + b.sx / 2, miny = b.y - b.sy / 2, maxy = b.y + b.sy / 2;
  return `<div id="boundPanel">
    <div class="insp-title"><div class="area-swatch bound"></div><div><div class="insp-name">${esc(b.name)}</div><div class="insp-sub">SetPlayerWorldBounds</div></div></div>
    <button type="button" class="btn danger block" data-bd="del" style="margin: 8px 0 10px;"><svg><use href="#i-trash"/></svg>Apagar limites</button>
    <div class="insp-section"><div class="insp-label">Limites do mundo</div>
      <label class="field">Nome<input type="text" id="bdName" maxlength="60" value="${esc(b.name)}" spellcheck="false"></label>
      <div class="pair">${num('bdMinX', 'X mínimo', minx, { step: 1 })}${num('bdMaxX', 'X máximo', maxx, { step: 1 })}</div>
      <div class="pair">${num('bdMinY', 'Y mínimo', miny, { step: 1 })}${num('bdMaxY', 'Y máximo', maxy, { step: 1 })}</div>
      <p class="insp-note">${t('{0} x {1} m', fmt(b.sx, 1), fmt(b.sy, 1))}. ${t('No código: SetPlayerWorldBounds(playerid, {0}, {1}, {2}, {3})', fmt(maxx, 2), fmt(minx, 2), fmt(maxy, 2), fmt(miny, 2))}</p>
      <label class="check"><input type="checkbox" id="bdSpawn" ${b.onSpawn ? 'checked' : ''}> Aplicar quando o jogador nascer</label>
      <p class="insp-note">${plural(used, 'área usa estes limites (ação "Aplicar limites do mundo").', 'áreas usam estes limites (ação "Aplicar limites do mundo").')}</p>
      <p class="insp-note warn">Não funciona dentro de interiores (a função não age neles).</p>
      <p class="insp-note">Para tirar os limites, o open.mp usa ClearPlayerWorldBounds e o SA-MP põe os valores padrão (20000, -20000, 20000, -20000).</p>
    </div></div>`;
}
export function bindBoundInspector(b, rerender) {
  const p = app.project, uid = b.uid, root = $('#boundPanel');
  if (!root) return;
  bindNumSteps(root);
  const save = (label, fn) => { p.updateItems(label, [uid], (o) => { fn(o); Object.assign(o, makeBound(o)); }); rerender(); };
  $('#bdName').onchange = () => save('Renomear limites', (o) => { o.name = $('#bdName').value; });
  const edge = (id, side) => {
    $('#' + id).onchange = () => save('Alterar limites', (o) => {
      const v = parseFloat($('#' + id).value);
      if (!Number.isFinite(v)) return;
      let x0 = o.x - o.sx / 2, x1 = o.x + o.sx / 2, y0 = o.y - o.sy / 2, y1 = o.y + o.sy / 2;
      if (side === 'x0') x0 = v; else if (side === 'x1') x1 = v; else if (side === 'y0') y0 = v; else y1 = v;
      [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]; [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)];
      Object.assign(o, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, sx: Math.max(1, x1 - x0), sy: Math.max(1, y1 - y0) });
    });
  };
  edge('bdMinX', 'x0'); edge('bdMaxX', 'x1'); edge('bdMinY', 'y0'); edge('bdMaxY', 'y1');
  $('#bdSpawn').onchange = () => save('Alterar limites', (o) => { o.onSpawn = $('#bdSpawn').checked; });
  root.querySelector('[data-bd="del"]').onclick = () => app.editor.deleteSelection();
}

// ------------------------------------------------------------------------------------------------ the list (the tool open, nothing selected)
export function areaListHtml(tab) {
  const p = app.project, bounds = tab === 'bounds' && isMp();
  const list = bounds ? p.bounds : p.areas;
  const rows = list.map(o => `<li class="area-row" data-pick="${o.uid}"><span class="area-swatch small ${bounds ? 'bound' : ''}" style="${bounds ? '' : `background:${colorHex(o.color)}`}"></span>`
    + `<span class="area-row-name">${esc(o.name)}</span><span class="area-row-sub">${bounds ? `${fmt(o.sx, 0)} x ${fmt(o.sy, 0)} m` : `${esc(t(SHAPE_NAMES[o.shape]))}${o.triggers.length ? ` · ${o.triggers.length}` : ''}`}</span></li>`).join('');
  const many = !bounds && isMp() && p.areas.length > 100;
  return `<div id="areaList"><div class="insp-section"><div class="insp-label">${bounds ? 'Limites do mundo' : 'Áreas'} <span class="tag">${list.length}</span></div>
    ${list.length ? `<ul class="area-rows">${rows}</ul>` : `<p class="insp-note">${bounds ? 'Nenhum limite. Use Desenhar na barra de cima e arraste um retângulo no mapa.' : 'Nenhuma área. Escolha uma forma na barra de cima e desenhe no mapa, ou use Envolver a seleção.'}</p>`}
    ${many ? `<p class="insp-note warn">${t('{0} áreas: exporte com o Streamer, que as confere sem pesar no servidor.', p.areas.length)}</p>` : ''}
    ${bounds ? '<p class="insp-note">Cada limite tem um nome e é aplicado ao nascer ou pela ação "Aplicar limites do mundo" de uma área. Não funciona dentro de interiores.</p>' : '<p class="insp-note">Clique no nome de uma área no mapa para selecioná-la. Com ela selecionada, arraste as alças para mudar o tamanho.</p>'}
  </div></div>`;
}
export function bindAreaList() {
  $('#areaList')?.addEventListener('click', (e) => {
    const li = e.target.closest('[data-pick]');
    if (!li) return;
    app.editor.select([li.dataset.pick]);
    app.editor.focusSelection();
  });
}

// The middle of a node, for focusing (an area is around its anchor)

// ---------------------------------------------------------------------------  "only inside": the areas an item is shown in (Multiplayer)
// With the Streamer the item exists only for a player inside one of them (the areaid / areas[] of its CreateDynamic* call); without it,
// it is everywhere (the export says so)
export const ONLY_INSIDE_KINDS = new Set(['objects', 'pickups', 'checkpoints', 'mapIcons', 'labels', 'actors']);
export function onlyInsideHtml(item) {
  const p = app.project, areas = p.areas || [];
  if (!isMp() || !areas.length || item.npc) return '';
  const mine = (item.areas || []).map(u => areas.find(a => a.uid === u)).filter(Boolean);
  const rest = areas.filter(a => !mine.includes(a));
  return `<div class="insp-section" id="onlyInside"><div class="insp-label">Só aparece dentro de</div>
    ${mine.length ? `<ul class="area-rows">${mine.map(a => `<li class="area-row"><span class="area-swatch small" style="background:${colorHex(a.color)}"></span><span class="area-row-name">${esc(a.name)}</span>`
      + `<button type="button" class="btn small icon" data-unarea="${a.uid}" title="${esc(t('Tirar desta área'))}" aria-label="${esc(t('Tirar desta área'))}"><svg><use href="#i-x"/></svg></button></li>`).join('')}</ul>` : ''}
    ${rest.length ? `<label class="field"><span>Adicionar área</span><select id="onlyInsideAdd"><option value="">${esc(t('Escolha'))}</option>${rest.map(a => `<option value="${a.uid}">${esc(a.name)}</option>`).join('')}</select></label>` : ''}
    <p class="insp-note">${mine.length ? 'Com o Streamer, só quem está dentro de uma dessas áreas vê este item. Sem o Streamer, ele aparece em todo lugar.' : 'Em todo lugar. Escolha áreas para que só quem está dentro delas veja este item (precisa do Streamer).'}</p>
  </div>`;
}
export function bindOnlyInside(item, rerender) {
  const p = app.project, uid = item.uid;
  const save = (label, fn) => { p.updateItems(label, [uid], (o) => { o.areas = fn([...(o.areas || [])]); }); rerender(); };
  $('#onlyInsideAdd')?.addEventListener('change', (e) => { const v = e.target.value; if (v) save('Mostrar só dentro de uma área', (l) => (l.includes(v) ? l : [...l, v])); });
  for (const b of $$('#onlyInside [data-unarea]')) b.onclick = () => save('Mostrar fora da área', (l) => l.filter(u => u !== b.dataset.unarea));
}
