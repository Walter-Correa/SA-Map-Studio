// SPDX-License-Identifier: MPL-2.0
// The movement part of the panel of an object (editor/moveRoute.js): the list of stops (place, turn, the speed of the way to it, the wait),
// how it repeats and how it starts, the group that goes with it, the timeline (the stops and the time of each way; dragging the cursor puts the
// object at that moment, Play runs it) and the ready-made routes. The copies on the map (ui/routeView.js) move the stops with the manipulator.
import { app, $, $$, esc, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { clockNow } from '../world/clock.js';
import { isRoute, isOldMove, routeStops, routeMode, routeLegs, routeTimeline, poseAtTime, newRoute, toRoute, normalizeRoute, MAX_STOPS, MOVE_MIN, FAST, TURN_FAST } from '../editor/moveRoute.js';
import { ROUTE_TEMPLATES, routeTemplate } from '../editor/routeTemplates.js';
import { makeArea } from '../editor/project.js';
import { editStop, endEdit, editingStop, previewPose, endPreview, groupOffsets, routeToast } from './routeView.js';

const num = (v, d = 1) => (+v || 0).toLocaleString(uiLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const secs = (s) => t('{0} s', num(s, 1));
const f4 = (v) => String(Math.round((+v || 0) * 10000) / 10000);
// A position or rotation of a stop, as the inspector shows the object's (the axis in its color inside the field)
const AXIS_LABEL = { x: 'Posição X', y: 'Posição Y', z: 'Posição Z', rx: 'Rotação X', ry: 'Rotação Y', rz: 'Rotação Z' };
const axis = (a, step, k, v) => `<label data-axis="${a.slice(-1)}"><span>${a.toUpperCase()}</span>${numStep(`<input type="number" step="${step}" data-stop-f="${a}" data-stop="${k}" value="${f4(v)}" aria-label="${AXIS_LABEL[a]}">`)}</label>`;
// A number of a stop: f the field, k the stop, [min, max, step]
const stopField = (label, f, k, [min, max, step], value) => `<label>${label}${numStep(`<input type="number" step="${step}" min="${min}" max="${max}" data-stop-f="${f}" data-stop="${k}" value="${f4(value)}">`)}</label>`;
// A field with its name above (the name alone, so the page's translation finds it)
const named = (label, inner, cls = '') => `<label${cls ? ` class="${cls}"` : ''}>${label}${inner}</label>`;

// The timeline being looked at: { uid, time, playing, tl, members, raf }
let look = null;
function stopLook(back = true) {
  if (!look) return;
  cancelAnimationFrame(look.raf);
  const o = app.project?.find(look.uid);
  if (back && o) endPreview(o, look.members);
  look = null;
}

export function moveSection(o) {
  const sp = app.project?.mode === 'sp';
  const title = sp ? 'Movimento' : 'Movimento (MoveObject)';
  const box = (inner) => `<div class="insp-section route-panel"><div class="insp-label">${title}</div>
      <label class="check" style="margin: 4px 0 8px;"><input type="checkbox" id="chkMoveObj" ${o.move ? 'checked' : ''} ${o.attach ? 'disabled' : ''}> Ativar movimento</label>${inner}</div>`;
  if (o.attach) return box('<div class="insp-note" style="color: var(--sodium);">Objetos acoplados não podem se mover de forma independente. Somente o objeto ou veículo pai pode ter movimento.</div>');
  if (!o.move) return box('<div class="insp-note">Move o objeto sozinho por uma lista de paradas: em ciclo, indo e voltando ou uma vez a cada chamada.</div>');
  const md = app.project.mode, st = routeStops(o, md), how = routeMode(o, md), legs = routeLegs(o, md), tl = routeTimeline(o, md);
  const editing = editingStop(), group = o.group?.id && isRoute(o) ? (app.project.objects || []).filter(x => x !== o && x.group?.id === o.group.id).length : 0;
  // (short names, so the lists fit the panel in every language; the note below says how it goes)
  const repeat = [['cycle', 'Em ciclo'], ['pingpong', 'Vai e volta'], ['once', 'Uma vez a cada chamada']];
  const repeatNote = { cycle: 'Da última parada volta à primeira: A, B, C, A, B…', pingpong: 'Na última parada volta pelo mesmo caminho: A, B, C, B, A…',
    once: 'Vai até a última parada e fica; a próxima chamada o traz de volta: A até C, depois C até A.' }[how.repeat];
  const start = [['load', 'Sozinho, quando o mapa carrega'], ['trigger', 'Só quando uma ação chama']];
  const startNote = how.start !== 'trigger' ? '' : sp ? 'A ação Mover objeto por etapas de uma área, checkpoint ou pickup o chama.' : 'A ação Mover objeto por etapas de uma área o chama.';
  const sel = (attr, opts, v) => `<select ${attr}>${opts.map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  // The timeline: each way and each wait as long as its time; the number of the stop where it arrives
  const total = tl.total || 0;
  const bar = tl.items.map(it => {
    const leg = it.kind === 'move' ? legOf(legs, tl, it) : null;
    const tip = it.kind === 'wait' ? t('Espera na parada {0}: {1}', tl.pts[it.p].stop + 1, secs(it.dur)) : t('Caminho até a parada {0}: {1}', stopAhead(tl, it) + 1, secs(it.dur));
    return `<span class="route-seg ${it.kind}${leg && (leg.speed > FAST || leg.turn > TURN_FAST) ? ' fast' : ''}" style="flex-grow:${Math.max(it.dur, total * 0.006 || 0.01)}" title="${esc(tip)}"></span>`;
  }).join('');
  const marks = total ? tl.items.filter(it => it.kind === 'move' && tl.pts[it.b].stop >= 0).map(it => {
    const at = (it.t0 + it.dur) / total * 100;
    return `<span class="route-mark" style="left:${at.toFixed(2)}%">${tl.pts[it.b].stop + 1}</span>`;
  }).join('') + (tl.trigger > 0 ? `<span class="route-mark trigger" style="left:${(tl.trigger / total * 100).toFixed(2)}%" title="${esc(t('Nova chamada: volta'))}">↺</span>` : '') : '';
  const stopsHtml = st.map((s, k) => {
    const leg = k ? legs[k - 1] : how.repeat === 'cycle' ? legs[legs.length - 1] : null;
    const moving = leg ? leg.dist >= MOVE_MIN : true;
    const speed = leg ? (moving ? stopField('Velocidade até ela (m/s)', 'speed', k, [0, 200, 0.5], s.speed) : stopField('Giro até ela (°/s)', 'turn', k, [0, 3600, 5], s.turn)) : '';
    const info = leg ? `<div class="insp-note no-i18n${leg.speed > FAST || leg.turn > TURN_FAST ? ' warn' : ''}">${esc(legText(leg, k))}</div>` : '';
    const btn = (act, icon, tip, off = false) => `<button type="button" class="btn small icon" data-stop-act="${act}" data-stop="${k}" title="${tip}" ${off ? 'disabled' : ''}><svg><use href="#i-${icon}"/></svg></button>`;
    return `<div class="route-stop${editing?.k === k && k ? ' on' : ''}">
        <div class="route-stop-head"><b class="no-i18n">${esc(t('Parada {0}', k + 1))}</b>${k ? `<span class="route-stop-btns">${btn('edit', 'move', 'Mover no mapa')}${btn('up', 'up', 'Subir na lista', k < 2)}${btn('down', 'down', 'Descer na lista', k >= st.length - 1)}${btn('del', 'trash', 'Apagar parada', st.length <= 2)}</span>` : '<span class="insp-note">o lugar do objeto</span>'}</div>
        ${k ? `<div class="vec route-pos">${['x', 'y', 'z'].map(a => axis(a, 0.1, k, s[a])).join('')}</div>
        <div class="vec route-rot">${['rx', 'ry', 'rz'].map(a => axis(a, 5, k, s[a])).join('')}</div>` : ''}
        <div class="route-pair">${speed}${stopField('Espera nela (ms)', 'wait', k, [0, 600000, 500], s.wait)}</div>
        ${info}
      </div>`;
  }).join('');
  return box(`
      ${isOldMove(o) ? '<div class="insp-note">Movimento de dois pontos de uma versão anterior: continua igual até ser mudado aqui, e então vira uma lista de paradas.</div>' : ''}
      ${named('Repetição', sel('data-route-repeat', repeat, how.repeat), 'route-tpl')}
      <div class="insp-note">${repeatNote}</div>
      ${named('Começa', sel('data-route-start', start, how.start), 'route-tpl')}
      ${startNote ? `<div class="insp-note">${startNote}</div>` : ''}
      ${group ? `<label class="check" style="margin-top:6px;"><input type="checkbox" data-route-group ${o.move.group ? 'checked' : ''}> Levar o grupo junto</label>
      <div class="insp-note">Os outros objetos do grupo andam e giram com este, presos a ele no jogo.</div>` : ''}
      <div class="route-tl">
        <div class="route-bar">${bar || '<span class="route-seg"></span>'}</div>
        <div class="route-marks">${marks}</div>
        <input type="range" class="route-scrub" data-route-scrub min="0" max="1000" step="1" value="0" aria-label="Momento do movimento" title="Arraste para ver o objeto naquele momento">
        <div class="route-tl-row">
          <button type="button" class="btn primary small" data-route-act="play"><svg><use href="#i-play"/></svg><span>Tocar</span></button>
          <button type="button" class="btn small" data-route-act="reset" title="Para e põe o objeto de volta no lugar"><svg><use href="#i-stop"/></svg>Parar</button>
          <span class="route-time no-i18n" data-route-time>${esc(`${num(0)} / ${secs(total)}`)}</span>
        </div>
      </div>
      <div class="route-stops">${stopsHtml}</div>
      <button type="button" class="btn small block" data-route-act="add" ${st.length >= MAX_STOPS ? 'disabled' : ''}><svg><use href="#i-plus"/></svg>Adicionar parada</button>
      ${named('Modelo pronto', sel('data-route-tpl', [['', '—'], ...ROUTE_TEMPLATES], ''), 'route-tpl')}
      <div class="insp-note">Um clique numa cópia do objeto no mapa leva o gizmo para aquela parada.</div>`);
}
// The way an item of the timeline goes along, and the stop it goes to
function stopAhead(tl, it) {
  const step = it.b > it.a ? 1 : -1;
  for (let p = it.b; p >= 0 && p <= tl.M; p += step) if (tl.pts[p].stop >= 0) return tl.pts[p].stop;
  return 0;
}
function legOf(legs, tl, it) {
  const to = stopAhead(tl, it), from = it.b > it.a ? (to ? to - 1 : legs.length - 1) : to + 1;
  return legs.find(l => (l.from === from && l.to === to) || (l.from === to && l.to === from)) || null;
}
function legText(leg, k) {
  const time = secs(leg.time);
  if (leg.dist >= MOVE_MIN) return t('Caminho da parada {0}: {1} a {2} m/s', leg.from + 1, time, num(leg.speed));
  if (leg.angle >= 0.01) return t('Caminho da parada {0}: {1} girando {2}°/s', leg.from + 1, time, num(leg.turn));
  return t('A parada {0} é igual à anterior: o caminho não faz nada.', k + 1);
}

// ---------------------------------------------------------------------------  the bindings
export function bindMove(uid, rerender) {
  const project = app.project, md = project.mode, root = $('#inspector .route-panel');
  if (look && look.uid !== uid) stopLook();
  const chk = $('#chkMoveObj');
  if (chk) chk.onchange = () => {
    const cur = project.find(uid);
    if (cur?.attach) {
      chk.checked = false;
      toast('Objetos acoplados não podem se mover de forma independente. Somente o objeto ou veículo pai pode ter movimento.', 'warn');
      return;
    }
    stopLook();
    endEdit();
    project.updateItems(md === 'sp' ? 'Alterar movimento' : 'Alterar MoveObject', [uid], (o) => {
      if (chk.checked) { o.gate = null; o.move = newRoute(o); } else { app.editor.stopMoveObject(uid); o.move = null; }
    });
    rerender();
  };
  if (!root || !project.find(uid)?.move) return;
  bindNumSteps(root);
  // Every change goes into a route (the old movement becomes one), as one step of the undo history
  const change = (label, fn, redraw = true) => {
    project.updateItems(label, [uid], (o) => {
      if (!o.move) return;
      if (!isRoute(o)) o.move = toRoute(o, md);
      fn(o.move, o);
      o.move = normalizeRoute(o.move);
    });
    if (redraw) rerender();
  };
  $('[data-route-repeat]', root)?.addEventListener('change', (e) => change(t('Mudar a repetição do movimento'), (m) => { m.repeat = e.target.value; }));
  $('[data-route-start]', root)?.addEventListener('change', (e) => change(t('Mudar o começo do movimento'), (m) => { m.start = e.target.value; }));
  $('[data-route-group]', root)?.addEventListener('change', (e) => change(t('Levar o grupo junto'), (m) => { m.group = e.target.checked; }));
  $$('[data-stop-f]', root).forEach(inp => inp.addEventListener('change', () => {
    const v = parseFloat(String(inp.value).replace(',', '.'));
    if (!Number.isFinite(v)) return;
    const k = +inp.dataset.stop, f = inp.dataset.stopF;
    change(t('Editar parada'), (m) => { if (m.stops[k]) m.stops[k][f] = v; });
  }));
  $$('[data-stop-act]', root).forEach(b => b.onclick = () => {
    const k = +b.dataset.stop, act = b.dataset.stopAct;
    if (act === 'edit') { stopLook(); editStop(k); routeToast(k + 1); rerender(); return; }
    endEdit();
    if (act === 'del') change(t('Apagar parada'), (m) => { if (m.stops.length > 2) m.stops.splice(k, 1); });
    else if (act === 'up' && k > 1) change(t('Mudar a ordem das paradas'), (m) => { [m.stops[k - 1], m.stops[k]] = [m.stops[k], m.stops[k - 1]]; });
    else if (act === 'down') change(t('Mudar a ordem das paradas'), (m) => { if (m.stops[k + 1]) [m.stops[k + 1], m.stops[k]] = [m.stops[k], m.stops[k + 1]]; });
  });
  $$('[data-route-act]', root).forEach(b => b.onclick = () => {
    const act = b.dataset.routeAct;
    if (act === 'add') {
      endEdit();
      // The new stop goes on the way the last one came (5 m to the side when there is none)
      change(t('Adicionar parada'), (m, o) => {
        if (m.stops.length >= MAX_STOPS) return;
        const st = routeStops(o, md), a = st[st.length - 1], p = st[st.length - 2] || a;
        let d = { x: a.x - p.x, y: a.y - p.y, z: a.z - p.z };
        if (Math.hypot(d.x, d.y, d.z) < MOVE_MIN) d = { x: 5, y: 0, z: 0 };
        m.stops.push({ x: a.x + d.x, y: a.y + d.y, z: a.z + d.z, rx: a.rx, ry: a.ry, rz: a.rz, speed: a.speed, turn: a.turn, wait: a.wait });
      });
    } else if (act === 'play') togglePlay(uid);
    else if (act === 'reset') { stopLook(); showTime(); }
  });
  $('[data-route-tpl]', root)?.addEventListener('change', (e) => {
    const id = e.target.value;
    if (!id) return;
    applyTemplate(uid, id);
    rerender();
  });
  const scrub = $('[data-route-scrub]', root);
  scrub?.addEventListener('input', () => {
    const o = project.find(uid);
    if (!o) return;
    if (!look || look.uid !== uid) startLook(o);
    if (look.playing) pause();
    look.time = (+scrub.value / 1000) * look.tl.total;
    place();
  });
  // (the panel is drawn again at each change: the moment being looked at stays)
  if (look?.uid === uid) {
    const o = project.find(uid);
    look.tl = routeTimeline(o, md);
    look.time = Math.min(look.time, look.tl.total);
    place();
  }
  showTime();
}

function startLook(o) {
  stopLook();
  look = { uid: o.uid, time: 0, playing: false, tl: routeTimeline(o, app.project.mode), members: groupOffsets(app.project, o), raf: 0 };
  endEdit();
}
function place() {
  const o = app.project?.find(look?.uid);
  if (!o) return;
  previewPose(o, poseAtTime(look.tl, look.time), look.members);
  showTime();
}
function showTime() {
  const tl = look?.tl || (() => { const o = app.project?.find(app.editor?.selection[0]); return o?.move ? routeTimeline(o, app.project.mode) : null; })();
  const time = $('#inspector [data-route-time]'), scrub = $('#inspector [data-route-scrub]'), play = $('#inspector [data-route-act="play"] span');
  if (time && tl) time.textContent = `${num(look?.time || 0)} / ${secs(tl.total)}`;
  if (scrub && tl) scrub.value = String(tl.total > 0 ? Math.round((look?.time || 0) / tl.total * 1000) : 0);
  if (play) play.textContent = look?.playing ? t('Pausar') : t('Tocar');
}
function pause() {
  if (!look) return;
  look.playing = false;
  cancelAnimationFrame(look.raf);
  showTime();
}
// Play: the cycle and the trip there and back go round; once stops at the end
function togglePlay(uid) {
  const o = app.project.find(uid);
  if (!o?.move) return;
  if (look?.uid === uid && look.playing) return pause();
  if (!look || look.uid !== uid) startLook(o);
  if (look.tl.total <= 0) return;
  if (look.time >= look.tl.total) look.time = 0;
  look.playing = true;
  let last = clockNow();
  const tick = () => {
    if (!look?.playing) return;
    const now = clockNow();                    // (the clock of the video while one is recorded, as the gates and the NPCs)
    look.time += (now - last) / 1000;
    last = now;
    if (look.time >= look.tl.total) {
      if (look.tl.repeat === 'once') { look.time = look.tl.total; place(); return pause(); }
      look.time %= look.tl.total;
    }
    place();
    look.raf = requestAnimationFrame(tick);
  };
  look.raf = requestAnimationFrame(tick);
  showTime();
}

// The movement of an item played or stopped from outside the panel
export function playRoute(uid) { if (look?.uid !== uid || !look.playing) togglePlay(uid); return !!look?.playing; }
export const stopRoute = () => stopLook();

// A ready-made route (and the areas that call it), as one step of the undo history
function applyTemplate(uid, id) {
  const p = app.project, o = p.find(uid);
  if (!o) return;
  stopLook();
  endEdit();
  const made = routeTemplate(id, o, { mode: p.mode, text: (s, ...a) => t(s, ...a) });
  if (!made) return;
  const name = ROUTE_TEMPLATES.find(([k]) => k === id)?.[1] || '';
  p.transact(t('Modelo pronto: {0}', t(name)), [uid], () => {
    const cur = p.find(uid);
    cur.gate = null;
    cur.move = made.move;
    const areas = made.areas.map(a => makeArea(a));
    if (areas.length) p.areas.push(...areas);
    return areas.map(a => a.uid);
  });
  toast(made.areas.length ? t('{0}: as áreas que chamam o movimento foram criadas.', t(name)) : t(name));
}

// The selection changed or the panel closed: the object goes back where the project has it
export function setupRoutePanel() {
  app.editor.on('selection', () => { if (look && !(app.editor.selection.length === 1 && app.editor.selection[0] === look.uid)) stopLook(); });
  app.on('project', () => stopLook(false));
}
