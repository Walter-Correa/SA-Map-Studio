// SPDX-License-Identifier: MPL-2.0
// Races: a route of race checkpoints that chain by themselves (see world/checkpoints.js), the starting grid behind the start, the time
// the race lasts, the prizes, points made along the streets (the street nodes of the game, editor/npcRoute.js), a preview that runs
// the route with the camera or with a vehicle and, in Multiplayer, a ready filterscript or include (editor/gameScripts.js). In
// Singleplayer the mod runs the race with CLEO (formats/cleoRace.js).
import * as THREE from 'three';
import { app, $, esc, toast, showConfirm, store, copyText, postJSON } from './common.js';
import { t, getLanguage } from './i18n.js';
import { makeRace, makeCheckpoint, makeRacePrize, RACE_MAX_GRID, raceLevelLabel, raceLevelName, opSeq } from '../editor/project.js';
import { racePoints, raceGrid, pointAir, pointKind, AIR_HEIGHT } from '../world/checkpoints.js';
import { raceScript } from '../editor/gameScripts.js';
import { sanitizeIdent } from '../editor/pwn.js';
import { WEAPONS, AMMO_WEAPONS } from '../world/spWeapons.js';
import { raceVehicles, vehicleName, vehicleSize, RACE_DEFAULT_VEHICLE } from '../world/vehicleNames.js';
import { roadZ, streetAt, streetPoints, racePath, searchText, racePick, waterLevel, waterClick, radarReady, raceGround, pointBase, autoKind, WADE } from '../editor/raceAuto.js';
import { cameraPreview, vehiclePreview, stopPreview } from './racePreview.js';
import { openGotoMap, closeGotoMap, redrawGotoMap, setGotoMapNote } from './gotoMap.js';
import { openScope, closeScope } from '../editor/undoScope.js';

let current = null; // uid of the race shown in the window
let placing = null; // { uid, mode: 'add' | 'start' | 'end', start, hook, stop }: points being added by clicking the map
let busy = false; // a route through the streets is being worked out
let radarFor = null; // uid of the race whose points the radar map is picking
let creating = false; // the form of a new race shows (the category is picked only there: it never changes after)

const sp = () => app.project?.mode === 'sp';
const races = () => app.project?.races || [];
const find = (uid) => races().find(r => r.uid === uid);
// The name of a race without one: "Corrida 2" for the second of the list, or the first number no other race has (race: one that exists; none: a new one)
function defaultName(race) {
  const list = races(), at = list.indexOf(race), others = new Set(list.filter(r => r !== race).map(r => r.name.trim().toLowerCase()));
  const name = (n) => t('Corrida {0}', n), free = (n) => !others.has(name(n).toLowerCase());
  let n = (at < 0 ? list.length : at) + 1;
  if (!free(n)) for (n = 1; !free(n);) n++;
  return name(n);
}
const pointsOf = (race) => racePoints(app.project.checkpoints || [], race);
const r2 = (v) => Math.round(v * 100) / 100;
const loopOf = (race, pts) => race.mode === 'circuit' && pts.length > 2;
const streetsOn = (race) => race?.followStreets !== false; // (on by default: see makeRace)
const onLand = (race) => race.category !== 'air' && race.category !== 'sea';
const streetsFor = (race) => onLand(race) && streetsOn(race); // only a race on land follows the streets
const AIR_CLICK = 25; // in an air race, a point picked on the map goes this high above the ground

// The ground under a point (null when the map is not loaded there)
function groundUnder(x, y, z) {
  const g = app.editor?.getSurfaceZAt ? app.editor.getSurfaceZAt(x, y, z + 3) : null;
  return g === null || g === undefined ? null : g;
}

// What a point is: the start, a numbered point or the finish
function pointLabel(race, pts, i) {
  if (i === 0) return loopOf(race, pts) ? t('Largada e chegada') : t('Largada');
  if (!loopOf(race, pts) && i === pts.length - 1) return t('Chegada');
  return String(i);
}

// What a point stands over: the ground, or the water where the water is higher (the sea, a river, a lake; outside the interiors,
// which are high up, nothing is lower than the sea)
function surfaceUnder(x, y, z) {
  const g = groundUnder(x, y, z), w = waterLevel(x, y);
  return g === null ? w : Math.max(g, w ?? (z < 500 ? 0 : -Infinity));
}

// Where a point picked on the map goes in the race: up in the air in an air race (over the ground or the water), on the water (level 0)
// in a sea race
function placeZ(race, at) {
  if (race.category === 'air') {
    const g = surfaceUnder(at.x, at.y, at.z + 2);
    return { ...at, z: r2((g ?? at.z) + AIR_CLICK) };
  }
  if (race.category === 'sea') return { ...at, z: Math.max(at.z, 0) };
  const b = pointBase(at.x, at.y, at.z); // on land, over the water (not under a pier): on its surface, not on the bottom
  return b?.water && at.z < b.z ? { ...at, z: r2(b.z) } : at;
}

// What a point can be in each category (a race on the water has no ground points), the usual one first
const KIND_NAMES = { ground: () => t('Terra'), water: () => t('Água'), air: () => t('Ar') };
const AUTO_NAMES = { ground: () => t('Automático (terra)'), water: () => t('Automático (água)'), air: () => t('Automático (ar)') };
const kindsOf = (race) => (race.category === 'sea' ? ['water', 'air'] : race.category === 'air' ? ['air', 'ground', 'water'] : ['ground', 'water', 'air']);
export const pointKindName = (cp) => KIND_NAMES[pointKind(cp, find(cp.route))]();
function kindOptions(race, cp) {
  const mode = race.category === 'sea' && cp.airMode === 'ground' ? 'water' : cp.airMode;
  return [['auto', AUTO_NAMES[pointKind({ ...cp, airMode: 'auto' }, race)]()], ...kindsOf(race).map(k => [k, KIND_NAMES[k]()])]
    .map(([k, label]) => `<option value="${k}"${k === mode ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

// The height a point goes to when its kind is picked: on the water; on the ground there (the deck of a pier or a bridge, when the ground
// under the point is the bottom of the water); up in the air when it is too low for a ring; on automatic a low ring comes down.
// null when there is no water there, or only water
function kindHeight(race, cp, mode) {
  const { x, y, z } = cp, b = pointBase(x, y, z);
  if (mode === 'water') return waterLevel(x, y);
  if (!b) return z; // the map is not loaded there
  if (mode === 'ground') {
    if (!b.water) return groundUnder(x, y, z);
    const deck = groundUnder(x, y, Math.max(z, b.z) + 60);
    return deck !== null && deck > b.z - WADE ? deck : null;
  }
  if (mode === 'air') {
    const up = race.category === 'air' ? AIR_CLICK : cp.size / 2 + 0.5; // the whole ring over the ground
    return z - b.z < (race.category === 'air' ? AIR_HEIGHT : up) ? b.z + up : z;
  }
  return cp.airMode === 'air' && z - b.z <= AIR_HEIGHT ? b.z : z;
}
function setPointKind(project, cp, mode) {
  const race = find(cp.route), z = race ? kindHeight(race, cp, mode) : cp.z;
  if (z === null) {
    toast(mode === 'water' ? t('Não há água nesse lugar: o ponto continua como estava.') : t('Nesse lugar só há água, sem superfície firme para o ponto: ele continua como estava.'), 'warn', 5000);
    return;
  }
  project.updateItems('Tipo do ponto da corrida', [cp.uid], (o) => { o.airMode = mode; o.z = r2(z); });
}

// ---------------------------------------------------------------------------  changes (each one an undo step)
function editRace(label, fn) {
  const r = find(current);
  if (!r) return;
  app.project.transact(label, [r.uid], () => { fn(find(current)); });
}

// A new point of the race (not in the project yet), with the size of the new points of the race
// (ground, water or air by itself, by what is under it; where the map is not loaded it waits for it)
function newPoint(race, at, ref, routeIdx) {
  const kind = autoKind(at.x, at.y, at.z);
  return makeCheckpoint({
    isRace: true, cpKind: 'race', x: r2(at.x), y: r2(at.y), z: r2(at.z), size: race.pointSize || ref?.size || 8, route: race.uid, routeIdx,
    airMode: race.category === 'air' ? 'air' : 'auto', // the points of an air race are rings
    airAuto: Boolean(kind?.air), waterAuto: Boolean(kind?.water), world: -1,
  });
}

// Adds a point at the end of the race (or after the point `after`)
function addPoint(race, at, after = null) {
  return addPoints(race, [at], after, after ? 'Inserir ponto da corrida' : 'Adicionar ponto da corrida')[0];
}

// Adds points at the end (or after `after`), in one undo step
function addPoints(race, list, after = null, label = 'Adicionar ponto da corrida') {
  const pts = pointsOf(race);
  const ref = after || pts[pts.length - 1];
  const base = after ? pts.findIndex(p => p.uid === after.uid) : pts.length - 1;
  const made = list.map((at, k) => newPoint(race, at, ref, base + (k + 1) / (list.length + 1) * (after ? 1 : list.length + 1)));
  app.project.transact(label, pts.map(p => p.uid), () => {
    pts.forEach((p, i) => { p.routeIdx = i; });
    app.project.checkpoints.push(...made);
    // the places become 0, 1, 2... again
    [...pointsOf(race)].forEach((p, i) => { p.routeIdx = i; });
    return made.map(c => c.uid);
  });
  return made;
}

// The points of the race become `list` (the old ones go), in one undo step
function replacePoints(race, list, label) {
  const old = pointsOf(race);
  const ref = old[old.length - 1];
  const made = list.map((at, i) => newPoint(race, at, ref, i));
  const gone = new Set(old.map(p => p.uid));
  app.project.transact(label, old.map(p => p.uid), () => {
    const list = app.project.checkpoints;
    for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i].uid)) list.splice(i, 1);
    list.push(...made);
    return made.map(c => c.uid);
  });
  return made;
}

export function insertPointAfter(cp) {
  const race = find(cp.route) || races().find(r => r.uid === cp.route);
  if (!race) return null;
  const pts = pointsOf(race), i = pts.findIndex(p => p.uid === cp.uid), next = pts[i + 1] || (loopOf(race, pts) ? pts[0] : null); // (the last point of a circuit leads back to the first)
  const at = next ? { x: (cp.x + next.x) / 2, y: (cp.y + next.y) / 2, z: (cp.z + next.z) / 2 }
    : { x: cp.x + (cp.nextx - cp.x) * 0.8, y: cp.y + (cp.nexty - cp.y) * 0.8, z: cp.z };
  if (!pointAir(cp) && !(next && pointAir(next))) {
    // on what is there (the ground, the water), not halfway through a hill or over a valley
    const near = [at.z, at.z + 30].map(z => pointBase(at.x, at.y, z)).find(b => b && Math.abs(b.z - at.z) < 30);
    if (near) at.z = near.z;
  }
  return addPoint(race, at, cp);
}

function movePoint(race, i, dir) {
  const pts = pointsOf(race), a = pts[i], b = pts[i + dir];
  if (!a || !b) return;
  app.project.transact('Mudar a ordem da corrida', pts.map(p => p.uid), () => {
    pts.forEach((p, k) => { p.routeIdx = k; });
    a.routeIdx = i + dir; b.routeIdx = i;
  });
}

// ---------------------------------------------------------------------------  points made by themselves (editor/raceAuto.js)
async function withRoute(fn) {
  if (busy) return;
  busy = true;
  barText(searchText(placing && find(placing.uid)));
  if ($('#dlgRaces').open) renderForm(); // the window says it is working out the way, its buttons off meanwhile
  try { await fn(); } finally {
    busy = false;
    placingLabel();
    if ($('#dlgRaces').open) renderForm();
  }
}

// The start and the end of the way made from the points the race has: the first one and the last (in a circuit, the one farthest from
// the start, where the way turns back); null with fewer than 2 points
function routeEnds(race, pts) {
  if (pts.length < 2) return null;
  const a = pts[0], far = (p) => Math.hypot(p.x - a.x, p.y - a.y);
  const b = race.mode === 'circuit' ? pts.slice(1).reduce((m, p) => (far(p) > far(m) ? p : m)) : pts[pts.length - 1];
  return [{ x: a.x, y: a.y, z: a.z }, { x: b.x, y: b.y, z: b.z }];
}

// The whole race made between a and b (along the streets, through the air or over the water): from the start to the end (sprint), or
// from the start out to the turning point and back (circuit)
async function generate(race, a, b) {
  const project = app.project, uid = race.uid, res = await racePath(race, a, b);
  race = app.project === project ? find(uid) : null;
  if (!race) return false; // another project was opened, or the race was deleted, while the way was worked out
  if (!res.list) { toast(res.error, 'warn', 5000); return false; }
  replacePoints(race, res.list, res.label);
  toast(res.done, 'ok');
  if (res.note) toast(res.note, 'warn', 7000);
  return true;
}

// ---------------------------------------------------------------------------  window
function renderList() {
  const ul = $('#raceList');
  ul.innerHTML = races().length ? races().map(r => {
    const n = pointsOf(r).length;
    return `<li><button type="button" class="door-item${r.uid === current && !creating ? ' active' : ''}" data-uid="${r.uid}">
      <b>${esc(r.name)}</b><small>${esc(r.mode === 'circuit' ? t('Circuito') : t('Ponto a ponto'))} · ${esc(t('{0} pontos', n))}</small></button></li>`;
  }).join('') : `<li class="ol-empty">${esc(t('Nenhuma corrida criada ainda.'))}</li>`;
}

// A number field with the arrows that step it up and down (the click goes as a change of the field: one undo step each)
const stepper = (input) => `<span class="num-step">${input}<span class="vec-arrows">
  <button type="button" class="vec-arrow-btn up" data-nudge="1" title="${esc(t('Aumentar'))}" aria-label="${esc(t('Aumentar'))}" tabindex="-1">▲</button>
  <button type="button" class="vec-arrow-btn down" data-nudge="-1" title="${esc(t('Diminuir'))}" aria-label="${esc(t('Diminuir'))}" tabindex="-1">▼</button></span></span>`;

// minutes and seconds of a time in seconds
const mmss = (f, label, secs, cls = '') => `<label class="door-num race-mmss ${cls}"><span>${esc(label)}</span><span class="race-mmss-in">
  ${stepper(`<input type="number" data-rt="${f}" data-part="m" value="${Math.floor(secs / 60)}" min="0" max="99" step="1" aria-label="${esc(t('Minutos'))}">`)}<b>:</b>
  ${stepper(`<input type="number" data-rt="${f}" data-part="s" value="${secs % 60}" min="0" max="59" step="1" aria-label="${esc(t('Segundos'))}">`)}</span></label>`;

// The places that can have a prize: the ones of the grid (in Singleplayer, the player and the rivals)
const prizePlaces = (r) => Math.max(1, Math.min(r.gridCount, RACE_MAX_GRID, sp() ? (r.npcs | 0) + 1 : RACE_MAX_GRID));

function prizeCard(r, i, last, alone) {
  const p = r.prizes[i] || makeRacePrize({});
  const num = (f, label, max, cls = '', step = 1) => `<label class="door-num ${cls}"><span>${esc(label)}</span>${stepper(`<input type="number" data-pz="${i}" data-pf="${f}" value="${p[f]}" min="0" max="${max}" step="${step}">`)}</label>`;
  const weapons = `<option value="0">${esc(t('Nenhuma'))}</option>` + WEAPONS.map(w => `<option value="${w.id}"${w.id === p.weapon ? ' selected' : ''}>${esc(t(w.name))}</option>`).join('');
  const ammo = AMMO_WEAPONS.includes(p.weapon);
  return `<div class="race-prize">
    <div class="race-prize-head"><b>${esc(alone ? t('Ao terminar a corrida') : t('{0}º lugar', i + 1))}</b>
      ${last && !alone ? `<button type="button" class="btn icon small danger" data-pzdel="${i}" title="${esc(t('Tirar o prêmio deste lugar'))}"><svg><use href="#i-trash"/></svg></button>` : ''}</div>
    <div class="door-row">
      ${num('money', t('Dinheiro'), 99999999, '', 100)}
      ${num('score', t('Score'), 999999, 'mp-only')}
      ${num('health', t('Vida'), 100)}
      ${num('armour', t('Colete'), 100)}
      <label class="door-num race-weapon"><span>${esc(t('Arma'))}</span><select data-pz="${i}" data-pf="weapon">${weapons}</select></label>
      ${ammo ? num('ammo', t('Munição'), 9999) : ''}
    </div></div>`;
}

function renderForm() {
  const form = $('#raceForm');
  if (creating) {
    // a new race: its name and its category (which never changes after)
    form.innerHTML = `
    <div class="door-row">
      <label class="field">${esc(t('Nome'))}<input type="text" id="raceNewName" maxlength="40" value="${esc(defaultName())}" placeholder="${esc(defaultName())}"></label>
      <label class="field">${esc(t('Categoria'))}<select id="raceNewCat"><option value="land">${esc(t('Terrestre'))}</option><option value="air">${esc(t('Aérea'))}</option><option value="sea">${esc(t('Marítima'))}</option></select></label>
    </div>
    <p class="insp-note">${esc(t('A categoria não muda depois que a corrida é criada.'))}</p>
    <div class="door-row">
      <button type="button" class="btn primary" data-act="create"><svg><use href="#i-plus"/></svg>${esc(t('Criar corrida'))}</button>
      <button type="button" class="btn" data-act="cancelNew">${esc(t('Cancelar'))}</button>
    </div>`;
    return;
  }
  const r = find(current);
  if (!r) { form.innerHTML = `<p class="insp-note">${esc(t('Crie uma corrida ou escolha uma da lista.'))}</p>`; return; }
  const pts = pointsOf(r), loop = loopOf(r, pts);
  const kindOpt = (p) => `<select data-air="${p.uid}" aria-label="${esc(t('Tipo do ponto'))}">${kindOptions(r, p)}</select>`;
  const rows = pts.map((p, i) => `<tr>
      <td><b>${esc(pointLabel(r, pts, i))}</b><span class="race-xyz">${r2(p.x)}, ${r2(p.y)}, ${r2(p.z)}</span></td>
      <td>${kindOpt(p)}</td>
      <td class="race-size">${stepper(`<input type="number" data-psize="${p.uid}" value="${r2(p.size)}" min="1" max="100" step="0.5" aria-label="${esc(t('Tamanho do ponto'))}">`)}</td>
      <td class="race-acts">
        <button type="button" class="btn icon small" data-up="${i}" title="${esc(t('Subir'))}" ${i ? '' : 'disabled'}><svg><use href="#i-up"/></svg></button>
        <button type="button" class="btn icon small" data-down="${i}" title="${esc(t('Descer'))}" ${i < pts.length - 1 ? '' : 'disabled'}><svg><use href="#i-down"/></svg></button>
        <button type="button" class="btn icon small" data-insert="${p.uid}" title="${esc(t('Inserir um ponto depois deste'))}"><svg><use href="#i-plus"/></svg></button>
        <button type="button" class="btn icon small" data-goto="${p.uid}" title="${esc(t('Selecionar no mapa'))}"><svg><use href="#i-focus"/></svg></button>
        <button type="button" class="btn icon small danger" data-delpt="${p.uid}" title="${esc(t('Apagar ponto'))}"><svg><use href="#i-trash"/></svg></button>
      </td></tr>`).join('');
  const num = (f, label, v, min, max, step = 1, cls = '', off = false) => `<label class="door-num ${cls}"><span>${esc(label)}</span>${stepper(`<input type="number" data-rf="${f}" value="${v}" min="${min}" max="${max}" step="${step}"${off ? ' disabled' : ''}>`)}</label>`;
  // the vehicle: the ones of the category, by name (one of another category that is already there stays on the list)
  const cars = raceVehicles(r.category);
  if (r.gridModel && !cars.some(v => v.id === r.gridModel)) cars.unshift({ id: r.gridModel, name: vehicleName(r.gridModel) });
  const carOpts = `<option value="0">${esc(t('Nenhum'))}</option>` + cars.map(v => `<option value="${v.id}"${v.id === r.gridModel ? ' selected' : ''}>${esc(`${v.name} (${v.id})`)}</option>`).join('');
  const genLabel = loop || r.mode === 'circuit'
    ? (onLand(r) ? t('Gerar a volta pelas ruas') : t('Gerar a volta'))
    : (onLand(r) ? t('Gerar da largada à chegada pelas ruas') : t('Gerar da largada à chegada'));
  // Generate uses the start and the finish the race has; Pick on the map asks for new ones (the only way with fewer than 2 points)
  const pickLabel = r.mode === 'circuit' ? t('Marcar a largada e o ponto mais longe no mapa') : t('Marcar a largada e a chegada no mapa');
  const genHow = pts.length < 2
    ? (r.mode === 'circuit' ? t('Clique em Marcar e depois na largada e no ponto mais longe da volta, no mapa 3D ou no mapa do radar.')
      : t('Clique em Marcar e depois na largada e na chegada, no mapa 3D ou no mapa do radar.'))
    : (r.mode === 'circuit' ? t('Gerar troca os pontos por uma volta da largada até o ponto mais longe dela e de volta. Marcar pede uma largada e um ponto mais longe novos, clicados no mapa 3D ou no mapa do radar.')
      : t('Gerar troca os pontos pelo caminho entre a largada e a chegada de agora. Marcar pede uma largada e uma chegada novas, clicadas no mapa 3D ou no mapa do radar.'));
  const genWhere = r.category === 'air' ? t('Os pontos ficam no ar, longe da superfície, da água e das construções.')
    : r.category === 'sea' ? t('Os pontos ficam só na água, contornando as margens.')
    : t('Os pontos seguem o melhor caminho pelas ruas dos carros.');
  const catName = r.category === 'air' ? t('Aérea') : r.category === 'sea' ? t('Marítima') : t('Terrestre');
  const levels = [1, 2, 3, 4, 5].map(lv => `<option value="${lv}"${lv === r.npcLevel ? ' selected' : ''}>${esc(raceLevelLabel(lv))}</option>`).join('');
  const traffic = [['normal', t('Tráfego normal')], ['none', t('Sem tráfego')]]
    .map(([v, label]) => `<option value="${v}"${r.traffic === v ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const places = prizePlaces(r), alone = sp() && places === 1; // Singleplayer without rivals: one prize, for finishing the race
  const shown = alone ? 1 : Math.min(r.prizes.length, places);
  const cards = Array.from({ length: shown }, (_, i) => prizeCard(r, i, i === shown - 1, alone)).join('');
  const canPreview = pts.length >= 2 && !busy ? '' : 'disabled';
  const gridOpt = sp() && !r.npcs ? 'mp-only' : ''; // Singleplayer: the grid has places only with rivals
  form.innerHTML = `
    <div class="door-row">
      <label class="field">${esc(t('Nome'))}<input type="text" data-rf="name" maxlength="40" value="${esc(r.name)}" placeholder="${esc(defaultName(r))}"></label>
      <div class="field">${esc(t('Categoria'))}<span class="race-cat" title="${esc(t('A categoria não muda depois que a corrida é criada.'))}">${esc(catName)}</span></div>
    </div>
    <div class="door-row">
      <label class="field">${esc(t('Tipo'))}<select data-rf="mode"><option value="sprint"${r.mode === 'sprint' ? ' selected' : ''}>${esc(t('Ponto a ponto'))}</option><option value="circuit"${r.mode === 'circuit' ? ' selected' : ''}>${esc(t('Circuito (com voltas)'))}</option></select></label>
      ${r.mode === 'circuit' ? num('laps', t('Voltas'), r.laps, 1, 99) : ''}
    </div>
    ${r.mode === 'circuit' && pts.length < 3 ? `<p class="insp-note">${esc(t('Um circuito precisa de 3 pontos pelo menos: com menos, ele corre como ponto a ponto.'))}</p>` : ''}
    <fieldset class="door-side"><legend>${esc(t('Pontos ({0})', pts.length))}</legend>
      ${pts.length ? `<table class="race-points"><thead><tr><th>${esc(t('Ponto'))}</th><th>${esc(t('Tipo do ponto'))}</th><th>${esc(t('Tamanho'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="insp-note">${esc(t('Nenhum ponto ainda. O primeiro é a largada.'))}</p>`}
      <div class="door-row">
        <button type="button" class="btn small" data-act="place"><svg><use href="#i-pin"/></svg>${esc(t('Adicionar clicando no mapa'))}</button>
        <button type="button" class="btn small" data-act="radar"><svg><use href="#i-map"/></svg>${esc(t('Adicionar pelo mapa do radar'))}</button>
        <button type="button" class="btn small" data-act="cam"><svg><use href="#i-plus"/></svg>${esc(t('Adicionar na frente da câmera'))}</button>
      </div>
      <div class="door-row">
        ${num('pointSize', t('Tamanho dos pontos novos'), r.pointSize, 1, 100, 0.5)}
        <button type="button" class="btn small" data-act="sizeAll" ${pts.length ? '' : 'disabled'}><svg><use href="#i-check"/></svg>${esc(t('Usar em todos os pontos'))}</button>
      </div>
      <p class="insp-note">${esc(r.category === 'air' ? t('Numa corrida aérea os pontos são anéis no ar: um ponto marcado no mapa fica {0} m acima da superfície ou da água.', AIR_CLICK)
        : r.category === 'sea' ? t('Numa corrida marítima, um ponto marcado no mapa fica na superfície da água.')
        : t('Numa corrida terrestre, um ponto marcado no mapa fica na superfície, ou na da água quando o clique é nela.'))}</p>
      <p class="insp-note">${esc(r.category === 'sea' ? t('No automático, um ponto mais de {0} m acima da água é um anel no ar. Escolher Água ou Ar leva o ponto para a altura certa.', AIR_HEIGHT)
        : t('No automático, um ponto mais de {0} m acima da superfície ou da água é um anel no ar; abaixo disso, ele é de terra ou de água, conforme o que está embaixo dele. Escolher Terra, Água ou Ar leva o ponto para a altura certa.', AIR_HEIGHT))}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(onLand(r) ? t('Pelas ruas') : t('Gerar pontos'))}</legend>
      ${onLand(r) ? `<div class="door-row">
        <label class="check"><input type="checkbox" data-streets ${streetsOn(r) ? 'checked' : ''}> ${esc(t('Ao adicionar clicando no mapa, seguir as ruas desde o último ponto'))}</label>
      </div>` : ''}
      <div class="door-row">
        ${num('streetGap', t('Distância entre os pontos (m)'), r.streetGap, 20, 500, 5)}
        ${pts.length >= 2 ? `<button type="button" class="btn small" data-act="gen" ${busy ? 'disabled' : ''}><svg><use href="#i-race"/></svg>${esc(genLabel)}</button>` : ''}
        <button type="button" class="btn small" data-act="pick" ${busy ? 'disabled' : ''}><svg><use href="#i-pin"/></svg>${esc(pickLabel)}</button>
      </div>
      ${busy ? `<p class="insp-note race-busy">${esc(searchText(r))}</p>` : ''}
      <p class="insp-note">${esc(`${genHow} ${genWhere}`)}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(t('Grade de largada'))}</legend>
      <div class="door-row">
        ${num('gridCount', t('Posições'), r.gridCount, 1, RACE_MAX_GRID, 1, 'mp-only')}
        ${num('npcs', t('Adversários (NPCs)'), r.npcs, 0, RACE_MAX_GRID - 1, 1, 'sp-only')}
        ${r.npcs ? `<label class="door-num race-level sp-only"><span>${esc(t('Nível dos adversários'))}</span><select data-rf="npcLevel">${levels}</select></label>` : ''}
        ${num('gridCols', t('Lado a lado'), r.gridCols, 1, 4, 1, gridOpt)}
        ${num('gridGap', t('Distância entre filas (m)'), r.gridGap, 3, 30, 0.5, gridOpt)}
        <label class="door-num race-vehicle"><span>${esc(t('Veículo'))}</span><select data-rf="gridModel">${carOpts}</select></label>
        ${num('world', t('Mundo virtual'), r.world, 0, 2147483647, 1, 'mp-only')}
      </div>
      ${r.npcs ? `<p class="insp-note sp-only">${esc(t('{0}: os adversários mais fáceis. {1}: os mais difíceis, que antecipam as curvas e os cruzamentos e freiam antes deles.', raceLevelName(1), raceLevelName(5)))}</p>` : ''}
      <p class="insp-note mp-only">${esc(t('Com um veículo, cada corredor ganha um na sua vaga. Sem veículo: na terrestre cada um corre no que estiver dirigindo, ou a pé; na aérea ganha um Stuntplane e na marítima um Squalo.'))}</p>
      <p class="insp-note sp-only">${esc(t('A corrida começa no marcador da largada, atrás do primeiro ponto. Com um veículo, o jogador ganha um ali.'))}</p>
      <p class="insp-note sp-only">${esc(t('Adversários: 0 = o jogador corre sozinho. Com adversários, a grade ganha uma vaga para cada um, atrás da largada.'))}</p>
      ${onLand(r) ? `<div class="door-row"><label class="check"><input type="checkbox" data-rf="nitro" ${r.nitro ? 'checked' : ''}> ${esc(t('Veículos com nitro'))}</label></div>
      <p class="insp-note mp-only">${esc(t('Com nitro, o veículo de cada corredor ganha nitro.'))}</p>
      <p class="insp-note sp-only">${esc(t('Com nitro, o veículo do jogador ganha nitro, e os adversários usam o nitro conforme o nível deles.'))}</p>` : ''}
    </fieldset>
    <fieldset class="door-side mp-only"><legend>${esc(t('Colisão entre veículos'))}</legend>
      <div class="door-row">
        ${num('ghostStart', t('Sem colisão depois da largada (segundos)'), r.ghostStart, 0, 60, 1, '', r.ghostAll)}
        <label class="check"><input type="checkbox" data-rf="ghostAll" ${r.ghostAll ? 'checked' : ''}> ${esc(t('Sem colisão na corrida toda'))}</label>
      </div>
      <p class="insp-note">${esc(t('Sem colisão, os veículos de quem está na corrida passam uns pelos outros: só nos segundos depois da largada (0 = nunca) ou na corrida toda.'))}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(t('Duração'))}</legend>
      <div class="door-row">
        ${mmss('startWait', t('Espera antes da largada'), r.startWait, 'mp-only')}
        ${mmss('timeLimit', t('Duração da corrida (0 = sem limite)'), r.timeLimit)}
        ${num('stall', t('Tempo sem progresso (segundos, 0 = nunca cancela)'), r.stall, 0, 600, 5, 'sp-only')}
        ${num('endAfter', t('Chegadas que abrem o prazo final'), Math.min(r.endAfter, r.gridCount), 1, r.gridCount, 1, 'mp-only')}
        ${mmss('endTime', t('Prazo final para os outros'), r.endTime, 'mp-only')}
      </div>
      <p class="insp-note mp-only">${esc(t('Quando alguém aciona a corrida pelo /race, os jogadores têm a espera para entrar antes da largada.'))}</p>
      <p class="insp-note mp-only">${esc(t('Quando o tempo da corrida acaba, ela termina e quem não chegou fica sem resultado. Quando chegam os corredores contados acima, os outros têm o prazo final para terminar (0 = a corrida acaba ali).'))}</p>
      <p class="insp-note sp-only">${esc(t('Quando o tempo acaba, a corrida termina sem resultado e sem prêmio.'))}</p>
      <p class="insp-note sp-only">${esc(t('Tempo sem progresso: quando o jogador fica esse tempo sem passar por um ponto nem chegar mais perto do próximo, a corrida é cancelada, sem resultado e sem prêmio.'))}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(t('Na corrida'))}</legend>
      <div class="door-row">
        <label class="check"><input type="checkbox" data-rf="intro" ${r.intro ? 'checked' : ''}> ${esc(t('Apresentação com a câmera antes da contagem'))}</label>
        <label class="check"><input type="checkbox" data-rf="god" ${r.god ? 'checked' : ''}> ${esc(t('Modo deus (sem dano)'))}</label>
      </div>
      <div class="door-row sp-only">
        <label class="door-num race-level"><span>${esc(t('Tráfego na corrida'))}</span><select data-rf="traffic">${traffic}</select></label>
        ${num('wanted', t('Estrelas de procurado'), r.wanted, 0, 6, 1)}
      </div>
      <p class="insp-note">${esc(t('Apresentação: antes da contagem regressiva, 7 segundos de câmera passando pelos veículos da largada, até chegar por trás do veículo do jogador. Desligada, a corrida começa direto na contagem.'))}</p>
      <p class="insp-note mp-only">${esc(t('Modo deus: o jogador e o veículo dele não sofrem dano na corrida.'))}</p>
      <p class="insp-note sp-only">${esc(t('Modo deus: o jogador, os adversários e os veículos deles não sofrem dano na corrida.'))}</p>
      <p class="insp-note sp-only">${esc(t('Sem tráfego, as ruas ficam sem os carros do jogo. Com estrelas de procurado, a polícia persegue o jogador e, com 2 ou mais, também os adversários (em terra e na água). Tudo volta ao normal no fim da corrida.'))}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(t('Fim da corrida'))}</legend>
      <div class="door-row"><label class="check"><input type="checkbox" data-rf="backToStart" ${r.backToStart ? 'checked' : ''}> ${esc(t('Voltar para a largada ao terminar'))}</label></div>
      <p class="insp-note mp-only">${esc(t('Ao terminar a corrida, cada corredor volta para a largada.'))}</p>
      <p class="insp-note sp-only">${esc(t('Ao terminar a corrida, o jogador volta para perto da largada, fora do marcador que começa a corrida, para não começar de novo sem querer.'))}</p>
      <p class="insp-note sp-only">${esc(t('O jogo guarda as estatísticas de cada corrida: o melhor tempo e todas as vezes que o jogador correu. Mudar o trajeto, as voltas ou a categoria recomeça os recordes.'))}</p>
    </fieldset>
    <fieldset class="door-side"><legend>${esc(t('Prêmios'))}</legend>
      ${cards || `<p class="insp-note">${esc(t('Nenhum prêmio ainda.'))}</p>`}
      ${!alone && shown < places ? `<div class="door-row"><button type="button" class="btn small" data-act="prize"><svg><use href="#i-plus"/></svg>${esc(t('Prêmio para o {0}º lugar', shown + 1))}</button></div>` : ''}
      <p class="insp-note mp-only">${esc(t('Cada corredor ganha o prêmio do lugar em que chegou, na hora em que cruza a chegada. Vida e colete somam até 100.'))}</p>
      <p class="insp-note sp-only">${esc(t('O jogador ganha o prêmio quando cruza a chegada dentro do tempo. A vida soma até a vida máxima dele.'))}${alone ? '' : ' ' + esc(t('O prêmio é o do lugar em que ele chegou.'))}</p>
    </fieldset>
    <div class="door-row">
      <button type="button" class="btn" data-act="preview" ${canPreview}><svg><use href="#i-play"/></svg>${esc(t('Prévia com a câmera'))}</button>
      <button type="button" class="btn" data-act="previewCar" ${canPreview}><svg><use href="#i-car"/></svg>${esc(t('Prévia com um veículo'))}</button>
      <button type="button" class="btn" data-act="test"><svg><use href="#i-gamepad"/></svg>${esc(t('Testar'))}</button>
      <button type="button" class="btn" data-act="viewStart" ${pts.length ? '' : 'disabled'}><svg><use href="#i-focus"/></svg>${esc(loop ? t('Ir para a largada e chegada') : t('Ir para a largada'))}</button>
      ${loop ? '' : `<button type="button" class="btn" data-act="viewEnd" ${pts.length >= 2 ? '' : 'disabled'}><svg><use href="#i-focus"/></svg>${esc(t('Ir para a chegada'))}</button>`}
    </div>
    ${pts.length < 2 ? `<p class="insp-note">${esc(t('A prévia precisa de 2 pontos pelo menos.'))}</p>` : ''}
    <fieldset class="door-side mp-only"><legend>${esc(t('Exportar'))}</legend>
      <div class="door-row">
        <button type="button" class="btn small" data-exp="fs" data-how="save"><svg><use href="#i-download"/></svg>${esc(t('Salvar filterscript'))}</button>
        <button type="button" class="btn small" data-exp="inc" data-how="save"><svg><use href="#i-download"/></svg>${esc(t('Salvar include'))}</button>
        <button type="button" class="btn small" data-exp="fs" data-how="copy"><svg><use href="#i-copy"/></svg>${esc(t('Copiar filterscript'))}</button>
        <button type="button" class="btn small" data-exp="inc" data-how="copy"><svg><use href="#i-copy"/></svg>${esc(t('Copiar include'))}</button>
      </div>
      <p class="insp-note">${esc(t('Todas as corridas do projeto vão num script só, com o menu /race. No servidor de teste, ele já funciona.'))}</p>
    </fieldset>
    <div class="door-row race-end"><button type="button" class="btn danger" data-act="del" ${busy ? 'disabled' : ''}><svg><use href="#i-trash"/></svg>${esc(t('Apagar corrida'))}</button></div>`;
}

// The camera goes to the start (from behind it, looking along the race) or to the finish (as it is reached)
function viewPoint(race, end) {
  const pts = pointsOf(race);
  if (!pts.length) return;
  const i = end && !loopOf(race, pts) ? pts.length - 1 : 0;
  const p = pts[i], o = end ? pts[i - 1] : pts[1];
  let dx = 0, dy = 1;
  if (o) {
    dx = end ? p.x - o.x : o.x - p.x; dy = end ? p.y - o.y : o.y - p.y;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  }
  const back = end ? 24 : 30; // behind the start the grid shows too
  $('#dlgRaces').close();
  app.editor.goTo(p.x - dx * back, p.y - dy * back, p.z + 12);
  app.vp.fly.lookAt(new THREE.Vector3(p.x, p.y, p.z));
}

function render() { renderList(); renderForm(); refreshRaceOverlay(); }

// ---------------------------------------------------------------------------  points by clicking the map
// While the bar shows, a click on the map (not a drag, not the gizmo) puts the next point there (along the streets from the last
// one, when that is on), or picks the start and the end of a route along the streets. A click on an item of the project (a point
// already made, for one) selects it as usual, to move or edit it. The radar map of Go to picks a point too.
function placingLabel() {
  const r = placing && find(placing.uid);
  if (!r) return;
  if (placing.mode === 'start') barText(t('{0}: clique na largada', r.name));
  else if (placing.mode === 'end') barText(r.mode === 'circuit' ? t('{0}: clique no ponto mais longe da volta', r.name) : t('{0}: clique na chegada', r.name));
  else barText(t('{0}: clique no mapa para pôr o ponto {1}', r.name, pointsOf(r).length + 1));
  const box = $('#raceBarStreets');
  if (box) { box.hidden = placing.mode !== 'add' || !onLand(r); box.querySelector('input').checked = streetsOn(r); }
  redrawGotoMap();
}

// What the next click does, on the bar and at the foot of the radar map while it picks the points
function barText(text) {
  $('#raceBarLabel').textContent = text;
  if (radarFor && placing?.uid === radarFor) setGotoMapNote(`${text}. ${t('A roda do mouse aproxima e arrastar move o mapa. Esc fecha.')}`);
}

// The radar map picks the points too: it stays open, with the points of the race on it (the start and the finish marked), until it is
// closed (the bar stays, for clicks on the 3D map)
function openRadar() {
  if (!placing || busy) return;
  const uid = placing.uid;
  openGotoMap(async ({ x, y, z = null, m = 0 }) => {
    const r = find(uid);
    if (!r || placing?.uid !== uid || busy) return;
    let h = z;
    // a click on a street goes to the middle of it; anywhere else, the point is where it was clicked
    const st = h === null && r.category !== 'sea' ? await streetAt(x, y, null, m) : null;
    if (st) { x = st.x; y = st.y; }
    if (st && onLand(r)) h = st.z;
    if (h === null || h === undefined) {
      if (onLand(r)) {
        h = await roadZ(x, y);
        const g = groundUnder(x, y, h ?? 600);
        if (g !== null && (h === null || Math.abs(g - h) < 6)) h = g;
      } else {
        // an air race goes up from the ground (or from the nearest road, where the map is not loaded); a sea race stays on the water
        h = groundUnder(x, y, 600);
        if (h === null && r.category === 'air') h = await roadZ(x, y);
      }
    }
    await mapPoint({ x, y, z: h ?? 0, street: !!st, exact: true });
    if (placing?.uid === uid) redrawGotoMap(); else { radarFor = null; closeGotoMap(); }
  }, () => { radarFor = null; }, { pins: true, keep: true, overlay: (ctx, toScreen) => radarRoute(ctx, toScreen, uid) });
  radarFor = uid;
  placingLabel();
}

// The route on the radar map: the line through the points, the numbered points, the start and the finish with their names (and the
// start just picked, while the finish of a route along the streets is still to come: the old points are then shown faint)
function radarRoute(ctx, toScreen, uid) {
  const race = find(uid);
  if (!race) return;
  const pending = placing?.uid === uid && placing.mode === 'end' ? placing.start : null;
  const pts = pointsOf(race), loop = loopOf(race, pts), scr = pts.map(p => toScreen(p.x, p.y));
  ctx.globalAlpha = pending ? 0.35 : 1;
  ctx.lineJoin = 'round';
  if (scr.length > 1) {
    ctx.beginPath();
    scr.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (loop) ctx.closePath();
    ctx.strokeStyle = 'rgba(0, 0, 0, .75)'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#ffcc00'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  // the points between, numbered when there is room on the screen
  const mid = scr.slice(1, loop ? scr.length : -1);
  const gapTo = (k, j) => (scr[j] ? Math.hypot(scr[k].x - scr[j].x, scr[k].y - scr[j].y) : Infinity);
  ctx.font = '700 10px Barlow, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  mid.forEach((q, k) => {
    const room = gapTo(k + 1, k) > 18 && gapTo(k + 1, loop ? (k + 2) % scr.length : k + 2) > 18;
    ctx.beginPath();
    ctx.arc(q.x, q.y, room ? 7.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcc00'; ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, .85)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (room) { ctx.fillStyle = '#111111'; ctx.fillText(String(k + 1), q.x, q.y + 0.5); }
  });
  if (scr.length) radarMark(ctx, scr[0], loop ? t('Largada e chegada') : t('Largada'), loop ? 'both' : 'start');
  if (!loop && scr.length > 1) radarMark(ctx, scr[scr.length - 1], t('Chegada'), 'finish');
  ctx.globalAlpha = 1;
  if (pending) radarMark(ctx, toScreen(pending.x, pending.y), t('Largada'), 'start');
}

// The start (green), the finish (checkered) or both (checkered in a green ring), with the name in a box beside it
function radarMark(ctx, q, label, kind) {
  const r = 9;
  ctx.beginPath(); ctx.arc(q.x, q.y, r + 2.5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0, 0, 0, .85)'; ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.clip();
  if (kind === 'start') { ctx.fillStyle = '#2ecc71'; ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2); }
  else for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) { ctx.fillStyle = (i + j) & 1 ? '#111111' : '#ffffff'; ctx.fillRect(q.x + i * 4.5, q.y + j * 4.5, 4.5, 4.5); }
  ctx.restore();
  ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
  ctx.strokeStyle = kind === 'both' ? '#2ecc71' : '#ffffff'; ctx.lineWidth = kind === 'both' ? 3 : 2; ctx.stroke();
  ctx.font = '600 12px Barlow, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(label).width, lx = q.x + r + 8;
  ctx.beginPath(); ctx.roundRect?.(lx - 5, q.y - 10, w + 10, 20, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, .8)'; ctx.fill();
  ctx.strokeStyle = kind === 'start' ? '#2ecc71' : '#ffffff'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, lx, q.y);
}

// The controls of the bar that only the races use: along the streets, and the radar map
function barExtras() {
  if ($('#raceBarStreets')) return;
  const bar = $('#raceBar'), done = $('#raceBarDone');
  const box = document.createElement('label');
  box.id = 'raceBarStreets';
  box.className = 'check';
  box.innerHTML = `<input type="checkbox"> ${esc(t('Pelas ruas'))}`;
  box.querySelector('input').onchange = (e) => {
    const r = placing && find(placing.uid);
    if (r) app.project.transact('Alterar corrida', [r.uid], () => { find(r.uid).followStreets = e.target.checked; });
  };
  const radar = document.createElement('button');
  radar.type = 'button';
  radar.id = 'raceBarRadar';
  radar.classList.add('btn', 'small');
  radar.innerHTML = `<svg><use href="#i-map"/></svg>${esc(t('Mapa do radar'))}`;
  radar.onclick = openRadar;
  bar.insertBefore(box, done);
  bar.insertBefore(radar, done);
}

// A point picked on the map (3D or radar), one at a time
let picking = false;
async function mapPoint(pt) {
  if (picking) return;
  picking = true;
  try { await takePoint(pt); } finally { picking = false; }
}
async function takePoint(pt) {
  const r = placing && find(placing.uid);
  if (!r) { stopPlacing(); return; }
  pt = await racePick(r, pt); // in a race on the water, only the water takes points
  if (!pt || placing?.uid !== r.uid) return;
  // on the 3D map too, the start, the finish and the points along the streets go to the middle of the street clicked
  if (!pt.exact && r.category !== 'sea' && (placing.mode !== 'add' || streetsFor(r))) {
    pt = await streetAt(pt.x, pt.y, pt.z) || pt;
    if (placing?.uid !== r.uid) return;
  }
  if (placing.mode === 'start') { placing.start = pt; placing.mode = 'end'; placingLabel(); refreshRaceOverlay(); return; }
  if (placing.mode === 'end') {
    const start = placing.start;
    await withRoute(async () => { if (await generate(r, start, pt)) stopPlacing(true); });
    return;
  }
  const pts = pointsOf(r);
  if (streetsFor(r) && pts.length) {
    await withRoute(async () => {
      const last = pts[pts.length - 1];
      const res = await streetPoints({ x: last.x, y: last.y, z: last.z }, pt, r.streetGap);
      if (res) addPoints(r, res.pts, null, 'Adicionar pontos pelas ruas');
      else toast(t('Não achei um caminho pelas ruas até ali.'), 'warn', 4000);
    });
    return;
  }
  addPoint(r, placeZ(r, pt));
  placingLabel();
}

function startPlacing(race, mode = 'add') {
  stopPlacing();
  if (race.category === 'sea') radarReady(); // (what tells the water from the land, read once)
  const dlg = $('#dlgRaces');
  if (dlg.open) dlg.close();
  barExtras();
  const ed = app.editor;
  const prev = ed.clickHook;
  const hook = (pt, e) => {
    // left behind by another tool that took the clicks meanwhile and gave them back later: it gives the click back too
    if (!placing || placing.hook !== hook) { if (ed.clickHook === hook) ed.clickHook = null; return false; }
    if (!find(race.uid)) { stopPlacing(); return false; }
    const hit = app.vp.raycast(app.vp.ndc(e), ed.pickTargets(), undefined, ed.pickFilter);
    const uid = hit?.object?.userData?.uid;
    if (uid) {
      // picking the start or the end of a new way, a point of the race counts as its place (else the item is selected, as usual)
      const cp = placing.mode !== 'add' && pointsOf(find(race.uid)).find(p => p.uid === uid);
      if (!cp) return false;
      if (!busy) mapPoint({ x: cp.x, y: cp.y, z: cp.z, exact: true });
      return true;
    }
    // where the click meets the water, not the bottom under it
    // (on land and in the air too, but for the shallow edge of a beach, which is ground)
    const onWater = waterClick(app.vp.ndc(e)), at = ed.groundPointFromEvent(e) || pt;
    if (!busy) mapPoint(onWater && (race.category === 'sea' || !at || onWater.z - at.z > WADE) ? onWater : at);
    return true;
  };
  ed.clickHook = hook;
  const onKey = (e) => {
    if ((e.key === 'Escape' || e.key === 'Enter') && !document.querySelector('dialog[open]:not(.docked)') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
      e.stopPropagation(); stopPlacing(true);
    }
  };
  window.addEventListener('keydown', onKey, true);
  openScope('races', { from: openedAt });
  placing = { uid: race.uid, mode, start: null, hook, stop: () => {
    window.removeEventListener('keydown', onKey, true);
    if (ed.clickHook === hook) ed.clickHook = prev;
    $('#raceBar').hidden = true;
  } };
  $('#raceBar').hidden = false;
  placingLabel();
}

function stopPlacing(reopen = false) {
  if (!placing) return;
  const uid = placing.uid;
  placing.stop();
  placing = null;
  closeScope('races');
  refreshRaceOverlay(); // (the start just picked goes away)
  if (reopen) { reopening = true; openRaces(uid); }
}
let reopening = false;

// ---------------------------------------------------------------------------  preview (ui/racePreview.js)
const previewCtx = { busy: () => busy, setBusy: (v) => { busy = v; }, render, reopen: (uid) => { if (find(uid)) openRaces(uid); } };
const startPreview = (race) => cameraPreview(race, pointsOf(race), previewCtx);
const startVehiclePreview = (race) => vehiclePreview(race, pointsOf(race), previewCtx);
// From outside the window, which stays closed at the end (the AI shows a race so)
export function playRace(uid, vehicle) { const r = find(uid); return (vehicle ? vehiclePreview : cameraPreview)(r, pointsOf(r), { ...previewCtx, reopen: () => {} }); }
export const raceSize = (uid) => pointsOf(find(uid)).length;

// ---------------------------------------------------------------------------  export (Multiplayer)
const racesFile = () => sanitizeIdent(app.project.name).slice(0, 24) + '_races';
const racesAnsi = () => store.get('export', {})?.ansi !== false;   // the ANSI option of the Export window: a language that does not fit in it gives the file in English
export const racesCode = async (kind) => raceScript(app.project, { kind, fileName: racesFile(), groundZ: await raceGround(app.project), ansi: racesAnsi() }) || '';
export async function exportRaces(kind, how) {
  const base = racesFile(), ansi = racesAnsi(), code = await racesCode(kind);
  if (!code) { toast(t('Nenhuma corrida tem 2 pontos ainda.'), 'warn'); return; }
  if (how === 'copy') { await copyText(code); toast(t('Código copiado'), 'ok'); return; }
  const filename = `${base}.${kind === 'inc' ? 'inc' : 'pwn'}`;
  const res = await postJSON('/api/export', { filename, content: code, ansi, models: [] }).catch(() => null);
  if (res?.ok) toast(t('Salvo em {0}', res.path || filename), 'ok', 5000);
  else toast(t('Não deu para salvar: {0}', res?.error || '?'), 'error');
}

// What the map list calls a point of a race: the race, its place in it and what it stands on (null: not a point of a race)
let named = { project: null, version: -1, lang: '', map: null };
export function racePointName(cp) {
  const p = app.project;
  if (!cp.route || !p) return null;
  if (named.project !== p || named.version !== p.version || named.lang !== getLanguage()) {
    const map = new Map();
    for (const race of races()) {
      const pts = pointsOf(race);
      pts.forEach((c, i) => map.set(c.uid, `${race.name} · ${pointLabel(race, pts, i)}`));
    }
    named = { project: p, version: p.version, lang: getLanguage(), map };
  }
  const name = named.map.get(cp.uid);
  return name ? `${name} (${pointKindName(cp)})` : null;
}

// ---------------------------------------------------------------------------  route on the map (a line through the points and the grid places)
let overlayRaf = 0;
export function refreshRaceOverlay() {
  if (overlayRaf) return;
  overlayRaf = requestAnimationFrame(() => { overlayRaf = 0; drawOverlay(); });
}
function drawOverlay() {
  const scene = app.vp?.scene;
  if (!scene) return;
  let group = scene.getObjectByName('raceRoutes');
  if (group) {
    scene.remove(group);
    group.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }
  group = new THREE.Group();
  group.name = 'raceRoutes';
  for (const race of races()) {
    const pts = pointsOf(race);
    if (pts.length < 2) continue;
    const line = pts.map(p => new THREE.Vector3(p.x, p.y, p.z + 0.6));
    if (loopOf(race, pts)) line.push(line[0].clone());
    const mat = new THREE.LineDashedMaterial({ color: 0xffcc00, dashSize: 3, gapSize: 2, depthTest: false, transparent: true, opacity: 0.85 });
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), mat);
    l.computeLineDistances();
    l.renderOrder = 5;
    group.add(l);
    // Singleplayer: the player and the rivals (alone, the player in the middle)
    const slots = raceGrid(sp() ? { ...race, gridCount: race.npcs + 1, gridCols: race.npcs ? race.gridCols : 1 } : race, pts, groundUnder);
    // each slot drawn the size of the vehicle of the race (a car when it gives none on land)
    const size = vehicleSize(race.gridModel || RACE_DEFAULT_VEHICLE[race.category]);
    const hl = size ? size[1] / 2 : 2.4, hw = size ? size[0] / 2 : 1.1;
    for (const s of slots) {
      const a = s.angle * Math.PI / 180;
      const fx = -Math.sin(a), fy = Math.cos(a), rx = fy, ry = -fx; // forward and right
      const c = (f, r) => new THREE.Vector3(s.x + fx * f + rx * r, s.y + fy * f + ry * r, s.z + 0.15);
      const box = [c(hl, -hw), c(hl, hw), c(-hl, hw), c(-hl, -hw), c(hl, -hw), c(hl + 0.8, 0), c(hl, hw)];
      const m = new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 });
      const g = new THREE.Line(new THREE.BufferGeometry().setFromPoints(box), m);
      g.renderOrder = 5;
      group.add(g);
    }
  }
  // the start just picked, while the end of a new way is still to come: a green post on it
  const st = placing?.mode === 'end' && placing.start;
  if (st) {
    const mat = new THREE.LineBasicMaterial({ color: 0x2ecc71, depthTest: false, transparent: true, opacity: 0.95 });
    const ring = Array.from({ length: 33 }, (_, k) => new THREE.Vector3(st.x + Math.cos(k / 16 * Math.PI) * 4, st.y + Math.sin(k / 16 * Math.PI) * 4, st.z + 0.3));
    for (const pts of [ring, [new THREE.Vector3(st.x, st.y, st.z), new THREE.Vector3(st.x, st.y, st.z + 25)]]) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat.clone());
      l.renderOrder = 6;
      group.add(l);
    }
    mat.dispose();
  }
  group.traverse(o => { o.userData.noPick = true; });
  scene.add(group);
  app.vp.requestRender?.();
}

// ---------------------------------------------------------------------------  the race part of a checkpoint's right panel
export function routeSection(cp) {
  const race = cp.route && find(cp.route);
  if (!race) return '';
  const pts = pointsOf(race), i = pts.findIndex(p => p.uid === cp.uid);
  return `<div class="insp-section"><div class="insp-label">${esc(t('Corrida'))}</div>
    <div class="insp-sub" style="margin-bottom:6px;"><b>${esc(race.name)}</b> · ${esc(pointLabel(race, pts, i))} · ${esc(t('ponto {0} de {1}', i + 1, pts.length))}</div>
    <label style="display:block;margin-bottom:6px;">${esc(t('Tipo do ponto'))}
      <select id="cpRouteAir" style="width:100%;">${kindOptions(race, cp)}</select></label>
    <div class="mini-actions">
      <button type="button" class="btn small" id="btnCpRouteInsert"><svg><use href="#i-plus"/></svg>${esc(t('Inserir ponto depois'))}</button>
      <button type="button" class="btn small" id="btnCpRouteOpen"><svg><use href="#i-race"/></svg>${esc(t('Abrir corrida'))}</button>
    </div></div>`;
}

export function bindRouteSection(cp, rerender) {
  const sel = document.getElementById('cpRouteAir');
  if (!sel) return;
  const project = app.editor.findProjectOf(cp.uid) || app.project;
  sel.onchange = () => { setPointKind(project, project.find(cp.uid) || cp, sel.value); rerender?.(); };
  document.getElementById('btnCpRouteInsert').onclick = () => {
    const made = insertPointAfter(project.find(cp.uid) || cp);
    if (made) app.editor.select([made.uid]);
  };
  document.getElementById('btnCpRouteOpen').onclick = () => openRaces(cp.route);
}

let openedAt = 0;             // the number of the last step when the window opened: what is undone while the points are put on the map
export function openRaces(uid = null) {
  if (!placing && !reopening) openedAt = opSeq();
  reopening = false;
  creating = false;
  if (uid) current = uid;
  if (!find(current)) current = races()[0]?.uid || null;
  app.editor?.refreshCheckpointsChain(); // (the kind of the points on automatic, where the map has loaded since)
  render();
  $('#dlgRaces').showModal();
}

export function initRaceDialog() {
  const dlg = $('#dlgRaces');
  $('#btnRaces').onclick = () => openRaces();
  $('#raceClose').onclick = () => dlg.close();
  $('#raceBarDone').onclick = () => stopPlacing(true);
  $('#raceAdd').onclick = () => {
    creating = true; // the race is made by the form, once its category is picked
    render();
    $('#raceNewName')?.select();
  };
  $('#raceList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-uid]');
    if (!b) return;
    creating = false;
    current = b.dataset.uid;
    render();
  });
  const form = $('#raceForm');
  form.addEventListener('change', (e) => {
    const r = find(current);
    if (!r) return;
    const el = e.target;
    if (el.dataset.streets !== undefined) { editRace('Alterar corrida', (o) => { o.followStreets = el.checked; }); return; }
    const air = el.dataset.air;
    if (air) {
      const cp = app.project.find(air);
      if (cp) setPointKind(app.project, cp, el.value);
      render();
      return;
    }
    if (el.dataset.pz !== undefined) {
      const i = +el.dataset.pz, f = el.dataset.pf;
      editRace('Alterar prêmio da corrida', (o) => {
        const list = o.prizes.map(p => ({ ...p }));
        while (list.length <= i) list.push(makeRacePrize({}));
        list[i] = makeRacePrize({ ...list[i], [f]: el.value });
        o.prizes = list;
      });
      render();
      return;
    }
    if (el.dataset.rt) {
      const f = el.dataset.rt, box = el.closest('.race-mmss');
      const m = Math.max(0, +box.querySelector('[data-part="m"]').value || 0), s = Math.max(0, +box.querySelector('[data-part="s"]').value || 0);
      editRace('Alterar corrida', (o) => { Object.assign(o, makeRace({ ...o, [f]: Math.round(m * 60 + s) }), { uid: o.uid }); });
      render();
      return;
    }
    if (el.dataset.psize) {
      const size = Math.max(1, Math.min(100, Math.round((+el.value || 0) * 100) / 100));
      app.project.updateItems('Tamanho do ponto da corrida', [el.dataset.psize], (o) => { o.size = size; });
      app.editor.syncAll?.();
      render();
      return;
    }
    const f = el.dataset.rf;
    if (!f) return;
    const v = f === 'name' ? el.value.trim() || defaultName(r) : el.type === 'checkbox' ? el.checked : el.value;
    if (f === 'name' && v === r.name) { render(); return; }
    editRace('Alterar corrida', (o) => {
      // Singleplayer: each rival needs a place on the grid
      const more = f === 'npcs' ? { gridCount: Math.max(o.gridCount, Math.min(RACE_MAX_GRID, (+v | 0) + 1)) } : {};
      const fixed = makeRace({ ...o, ...more, [f]: v });
      Object.assign(o, fixed, { uid: o.uid });
    });
    render();
  });
  form.addEventListener('click', async (e) => {
    const nb = e.target.closest('[data-act="create"], [data-act="cancelNew"]');
    if (nb) {
      if (nb.dataset.act === 'create') {
        const made = makeRace({ name: $('#raceNewName').value.trim() || defaultName(), category: $('#raceNewCat').value, projectId: app.project.name });
        app.project.transact('Criar corrida', [], () => { app.project.races.push(made); return [made.uid]; });
        current = made.uid;
      }
      creating = false;
      render();
      return;
    }
    const r = find(current);
    if (!r) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.nudge) {
      // the arrows of a number field: one step up or down, kept between its limits
      const inp = b.closest('.num-step')?.querySelector('input');
      if (!inp || inp.disabled) return;
      e.preventDefault();
      const step = +inp.step || 1, dec = (String(inp.step).split('.')[1] || '').length;
      let v = (+inp.value || 0) + step * +b.dataset.nudge;
      if (inp.min !== '') v = Math.max(+inp.min, v);
      if (inp.max !== '') v = Math.min(+inp.max, v);
      inp.value = v.toFixed(dec);
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const pts = pointsOf(r);
    if (b.dataset.up !== undefined) { movePoint(r, +b.dataset.up, -1); render(); return; }
    if (b.dataset.down !== undefined) { movePoint(r, +b.dataset.down, 1); render(); return; }
    if (b.dataset.insert) { const cp = pts.find(p => p.uid === b.dataset.insert); if (cp) insertPointAfter(cp); render(); return; }
    if (b.dataset.goto) {
      const cp = pts.find(p => p.uid === b.dataset.goto);
      if (!cp) return;
      dlg.close();
      app.editor.goTo(cp.x, cp.y - 18, cp.z + 9);
      app.vp.fly.lookAt(new THREE.Vector3(cp.x, cp.y, cp.z));
      app.editor.select([cp.uid]);
      return;
    }
    if (b.dataset.delpt) { app.project.deleteItems('Apagar ponto da corrida', [b.dataset.delpt]); render(); return; }
    if (b.dataset.pzdel !== undefined) {
      const i = +b.dataset.pzdel;
      editRace('Tirar prêmio da corrida', (o) => { o.prizes = o.prizes.slice(0, i); });
      render();
      return;
    }
    if (b.dataset.exp) { await exportRaces(b.dataset.exp, b.dataset.how); return; }
    const act = b.dataset.act;
    if (act === 'place') startPlacing(r);
    else if (act === 'radar') { startPlacing(r); openRadar(); }
    else if (act === 'test') { dlg.close(); $(sp() ? '#btnSpTest' : '#btnTest').click(); } // the same as the Test button at the top
    else if (act === 'viewStart' || act === 'viewEnd') viewPoint(r, act === 'viewEnd');
    else if (act === 'sizeAll') {
      if (!pts.length) return;
      app.project.updateItems('Tamanho dos pontos da corrida', pts.map(p => p.uid), (o) => { o.size = r.pointSize; });
      app.editor.syncAll?.();
      render();
    }
    else if (act === 'gen' || act === 'pick') {
      // Generate: between the start and the finish the race has, with the window open; Pick: a new start and finish clicked on the map
      const ends = act === 'gen' ? routeEnds(r, pts) : null;
      if (pts.length && !await showConfirm(t('Os {0} pontos da corrida "{1}" vão ser trocados pelos pontos novos. Continuar?', pts.length, r.name), { confirmText: 'Continuar' })) return;
      if (ends) await withRoute(() => generate(find(r.uid) || r, ends[0], ends[1]));
      else startPlacing(r, 'start');
    } else if (act === 'prize') {
      editRace('Adicionar prêmio da corrida', (o) => { o.prizes = [...o.prizes.slice(0, prizePlaces(o)), makeRacePrize({})]; });
      render();
    } else if (act === 'cam') {
      // on the ground in front of the camera (on the water in a sea race); in an air race, where it is, in the air
      const pt = app.editor.pointInFront(14);
      if (r.category !== 'air') {
        const g = groundUnder(pt.x, pt.y, pt.z + 50);
        if (g !== null) pt.z = g;
      }
      const at = await racePick(r, pt); // in a race on the water, on the water only
      if (!at) return;
      addPoint(r, onLand(r) ? placeZ(r, at) : at);
      render();
    } else if (act === 'preview') startPreview(r);
    else if (act === 'previewCar') startVehiclePreview(r);
    else if (act === 'del') {
      if (!await showConfirm(t('Apagar a corrida "{0}" e os {1} pontos dela?', r.name, pts.length), { confirmText: 'Apagar', danger: true })) return;
      app.project.deleteItems('Apagar corrida', [r.uid, ...pts.map(p => p.uid)]);
      current = races()[0]?.uid || null;
      render();
    }
  });
  // The route on the map follows every change of the project (and the points being dragged)
  let unsub = null;
  const follow = () => {
    unsub?.();
    unsub = app.project?.on(() => { refreshRaceOverlay(); if (dlg.open) render(); if (placing) placingLabel(); }) || null;
    stopPlacing(); stopPreview(false);
    refreshRaceOverlay();
  };
  app.on('project', follow);
  app.editor?.on?.('live', refreshRaceOverlay);
  app.editor?.on?.('routes', refreshRaceOverlay);
  follow();
}
