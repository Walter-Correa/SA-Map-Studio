// SPDX-License-Identifier: MPL-2.0
// Singleplayer doors (enex): each one has an outside marker and an inside marker, joined by the same name.
// Entering one puts the player at the other's "exit point", which is a little in front of that marker.
import * as THREE from 'three';
import { app, $, esc, toast, showConfirm } from './common.js';
import { makeDoor, makeDoorMp, newDoorName, doorSideSet, doorHeight, doorCpSize, opSeq } from '../editor/project.js';
import { INTERIOR_PLACES } from '../editor/places.js';
import { showDoorMarkers } from '../world/doors.js';
import { frontView, clearView, stickToSurface, INSIDE_VIEW } from '../world/spawn.js';
import { modelBoxes } from '../world/modelSizes.js';
import { iplQuaternion } from '../world/models.js';
import { matches } from './keymap.js';
import { addMapBar } from './mapBars.js';
import { openScope, closeScope } from '../editor/undoScope.js';

let current = null; // uid of the door being edited in the dialog
let adjust = null;  // { uid, side, bar }: the marker that has the gizmo; bar: just created, the bar with Done takes back to the window
let gizmoMode = 'translate';
// A door goes into the project as soon as it is made. A side not known yet is null (doorSideSet): the outside of a door made inside an
// interior, the inside of one made outside. It is set with Use the camera or Click on the map; until then the door is not exported.
let picking = null; // { uid, side, hook, prev }: Click on the map waiting for the click that puts that side

const doors = () => app.project.doors || (app.project.doors = []);
const find = (uid) => doors().find(d => d.uid === uid);
const findAny = find;
const heading = (dir) => ((Math.atan2(-dir.x, dir.y) * 180 / Math.PI) % 360 + 360) % 360;
const r1 = (v) => Math.round(v * 100) / 100;

export function refreshDoorMarkers() {
  if (!app.vp) return;
  // both modes; in Multiplayer with the pickup or the checkpoint of each side
  showDoorMarkers(app.vp.scene, doors(), { mp: app.project.mode !== 'sp', vp: app.vp, models: app.editor?.models });
  // The markers are new objects: the gizmo goes to the new one, or lets go when its door is gone (deleted in any way, undone...)
  if (adjust) setTimeout(followDoor, 0);
}
// (a door just created and undone: back to the window, or the next Ctrl+Z would take something older of the project)
function followDoor() {
  if (!adjust) return;
  if (find(adjust.uid)) attachGizmo();
  else endAdjust(adjust.project === app.project);
}

// gesture: a marker moved or turned on the map ('Mover' / 'Girar'), one undo step of its own
function changed(gesture = null) {
  app.project.touch('doors', gesture);
  refreshDoorMarkers();
}

function saved(d, gesture = null) { changed(gesture); }

// The ring of a marker is where the player's feet are: a side that ends near a surface sticks to it (stickToSurface)
function onSurface(at, skip = null) {
  const z = stickToSurface(app.editor, at.x, at.y, at.z, skip);
  if (z !== null) at.z = z;
  return at;
}

// The interiors of the game down in the map (in or under a building outside: the Abandoned AC Tower, the Atrium, the bank of
// Palomino Creek...) and not up where the game keeps the others (z over 900). The map outside goes on around them, so only the box
// of their own room is inside (roomOf); before, anywhere 150 m around one was, and a new entrance just outside got its inside side
const LOW_INTERIORS = INTERIOR_PLACES.filter(p => p.z < 900);
let pieceBoxes = null;
const rooms = new Map();
const volume = (b) => (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
// The boxes of the pieces are read once the map is open (the same reading as the sizes of the catalog), before any entrance is made
(function askBoxes() {
  if (!app.streamer?.gd) { setTimeout(askBoxes, 2000); return; }
  const read = () => modelBoxes(app.streamer.gd).then(b => { pieceBoxes = b; rooms.clear(); });
  read();
  app.on('game-data', read);
})();

// The box of the room of an interior down in the map, or null (the sizes of the pieces still being read, or no piece there): the
// pieces of its interior number around its point; in interior 0 (a room of the map itself), the smallest piece around its point
function roomOf(g) {
  const gd = app.streamer?.gd;
  if (!pieceBoxes || !gd) return null;
  const key = `${g.x},${g.y},${g.z},${g.interior}`;
  if (rooms.has(key)) return rooms.get(key);
  const feet = new THREE.Vector3(g.x, g.y, g.z - 1), q = new THREE.Quaternion(), v = new THREE.Vector3();
  let room = null;
  for (const inst of gd.instances) {
    if (inst.isLod || Math.abs(inst.x - g.x) > 60 || Math.abs(inst.y - g.y) > 60 || Math.abs(inst.z - feet.z) > 30) continue;
    if (g.interior > 0 ? inst.interior !== g.interior : inst.interior > 0 && inst.interior !== 13) continue;
    const b = pieceBoxes.get(inst.id);
    if (!b) continue;
    const box = new THREE.Box3();
    iplQuaternion(inst, q);
    for (let i = 0; i < 8; i++) box.expandByPoint(v.set(b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]).applyQuaternion(q).add({ x: inst.x, y: inst.y, z: inst.z }));
    if (g.interior > 0) room = room ? room.union(box) : box;
    else if (box.containsPoint(feet) && (!room || volume(box) < volume(room))) room = box;
  }
  room?.expandByScalar(0.5);
  rooms.set(key, room);
  return room;
}

// The interior of the game a point is in: its place (or true, up where the game keeps its interiors, when no place is known), or
// null. went: where the camera went by Go to or by a teleport with an interior number. Up there, 150 m around it is that interior;
// down in the map only its room is (roomOf)
export function interiorAt(pos, went = null) {
  const near = (g) => Math.hypot(pos.x - g.x, pos.y - g.y, pos.z - g.z) < 150;
  if (went) {
    const room = went.z < 900 && roomOf(went);
    if (room ? room.containsPoint(pos) : near(went)) return went;
  }
  if (pos.z > 900) return true;
  return LOW_INTERIORS.find(g => roomOf(g)?.containsPoint(pos)) || null;
}

// The interior of a side set from where the camera is (Go to an interior, or the nearest interior of the game up there)
function interiorHere() {
  const inside = app.interiorAtCamera?.();
  if (!inside) return null;
  if (inside.interior !== undefined) return inside;
  const c = app.vp.camera.position;
  let best = null, bd = 150;
  for (const p of INTERIOR_PLACES) { const dd = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z); if (dd < bd) { bd = dd; best = p; } }
  return best;
}

// Where a door's inside side goes in an interior of the game: on the game's own exit marker (p.exit, on the floor) or, in an
// interior without it, the point where the game puts the player coming in (its z is the height of SetPlayerPos, one metre above
// the feet); the player comes in facing the way the game makes him face
const placeSide = (p) => {
  const [x, y, z] = Array.isArray(p.exit) ? p.exit : [p.x, p.y, p.z - 1];
  return onSurface({ x: r1(x), y: r1(y), z: r1(z), rot: r1(+p.angle || 0) });
};

// The point on the surface in the middle of the screen (or 8 m ahead) and which way the camera looks
export function cameraSpot() {
  const cam = app.vp.camera;
  const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(0, 0), cam);
  rc.far = 400;
  const land = rc.intersectObjects(app.editor.pickTargets(), true).find(h => !h.object.userData.noPick);
  if (land) rc.far = land.distance;
  const hit = app.vp.water?.hit(rc) || land;                    // (the water is a surface too)
  const p = hit ? hit.point : cam.position.clone().addScaledVector(dir, 8);
  return { x: r1(p.x), y: r1(p.y), z: r1(p.z), rot: r1(heading(dir)) };
}

// The camera usually looks at the door from outside, but the player comes out of it facing the camera (the other way)
const awayFrom = (rot) => r1((rot + 180) % 360);

// The camera looks at a side from its front (where the arrow points, away from the door), so it is never behind the wall. The inside
// side is in an interior (small rooms): the camera stands lower and nearer (INSIDE_VIEW), and comes nearer still when a wall, the
// ceiling or furniture stands in the way (clearView). The interior may still be loading when the camera gets there: once its pieces
// come, the camera is checked again a few times, unless the user moved it meanwhile.
function lookAtSide(at, side = 'out') {
  const inside = side === 'in';
  const v = inside ? frontView(at.x, at.y, at.z, at.rot, INSIDE_VIEW.dist, INSIDE_VIEW.up) : frontView(at.x, at.y, at.z, at.rot);
  const cam = app.vp.camera;
  const place = () => { cam.position.copy(inside ? clearView(app.editor, v) : v.pos); app.vp.fly.lookAt(v.at); app.vp.requestRender?.(); };
  place();
  app.editor.streamer?.invalidate?.();
  if (!inside) return;
  const last = cam.position.clone();
  for (const ms of [300, 900, 2000, 4000]) {
    setTimeout(() => {
      if (cam.position.distanceToSquared(last) > 1e-6) return; // (the user moved the camera)
      place();
      last.copy(cam.position);
    }, ms);
  }
}

// Fields are named like "name" or "out.x" (a side and its coordinate)
const getField = (d, f) => f.split('.').reduce((o, k) => o[k], d);
function setField(d, f, v) {
  const path = f.split('.');
  const last = path.pop();
  path.reduce((o, k) => o[k], d)[last] = v;
}

// A number field with arrows that step it up and down (as the X/Y/Z of the right panel); typing works too. The arrows go to the
// next multiple of the step (stepOnce). A field of a side still to be set shows nothing and is locked (off), with its arrows
function arrowField(f, label, v, step, { min = null, max = null, off = false } = {}) {
  const lim = (min !== null ? ` min="${min}"` : '') + (max !== null ? ` max="${max}"` : ''), dis = off ? ' disabled' : '';
  return `<label class="door-num"><span>${label}</span><span class="num-step"><input type="number" step="${step}"${lim} data-f="${f}" value="${v}"${dis}>`
    + `<span class="vec-arrows"><button type="button" class="vec-arrow-btn up" data-door-step="1" title="Aumentar" aria-label="Aumentar"${dis}>▲</button>`
    + `<button type="button" class="vec-arrow-btn down" data-door-step="-1" title="Diminuir" aria-label="Diminuir"${dis}>▼</button></span></span></label>`;
}

function numInput(f, label, d, step = 0.1, off = false) {
  return arrowField(f, label, off ? '' : getField(d, f), step, { off });
}

// A number shown with one decimal at least (0.0, 1.5, 1.25)
const oneDecimal = (v) => (Number.isInteger(v * 10) ? v.toFixed(1) : String(v));

// The heights of the pickup and of the 3D texts (0.0 is the default height, steps of 0.1) and the size of the checkpoint (1.0 at
// least, steps of 0.5)
function stepInput(f, label, d, { step, min, max }) {
  return arrowField(f, label, oneDecimal(+getField(d, f) || 0), step, { min, max });
}
const HEIGHT = { step: 0.1, min: -10, max: 10 }, CP_SIZE = { step: 0.5, min: 1, max: 20 };

function renderList() {
  const ul = $('#doorList');
  const all = doors();
  ul.innerHTML = all.length ? all.map(d => `<li><button type="button" class="door-item${d.uid === current ? ' active' : ''}" data-uid="${d.uid}">
      <b>${esc(d.name)}</b><small>${d.out ? `${r1(d.out.x)}, ${r1(d.out.y)}` : '<span class="error">Lado de fora por definir</span>'} → ${d.in ? d.interior : '<span class="error">Lado de dentro por definir</span>'}</small></button></li>`).join('')
    : '<li class="ol-empty">Nenhuma entrada criada ainda.</li>';
}

function renderForm() {
  const form = $('#doorForm');
  const d = findAny(current);
  if (!d) { form.innerHTML = '<p class="insp-note">Crie uma entrada ou escolha uma da lista.</p>'; return; }
  // A side not set yet can only be set (Use the camera, Click on the map, a game interior for the inside): its fields, Adjust on the map
  // and Go there wait for it, and a red line says so
  const unsetOut = !doorSideSet(d, 'out'), unsetIn = !doorSideSet(d, 'in');
  const sideButtons = (side, unset) => {
    const off = unset ? ' disabled' : '';
    return `<button type="button" class="btn small" data-adjust="${side}"${off}>Ajustar no mapa</button><button type="button" class="btn small" data-cam="${side}">Usar a câmera</button>`
      + `<button type="button" class="btn small" data-pick-map="${side}">Clicar no mapa</button><button type="button" class="btn small" data-go="${side}"${off}>Ir para lá</button>`;
  };
  form.innerHTML = `
    ${unsetOut || unsetIn ? (app.project.mode === 'sp' ? '<p class="insp-note error">Enquanto um lado estiver por definir, esta entrada fica no projeto mas fica de fora do mod.</p>'
      : '<p class="insp-note error">Enquanto um lado estiver por definir, esta entrada fica no projeto mas não vai para a exportação nem para o servidor de teste.</p>') : ''}
    <label class="field">Nome (até 8 letras ou números)<input type="text" data-f="name" maxlength="8" spellcheck="false" value="${esc(d.name)}"></label>
    <fieldset class="door-side"><legend>Lado de fora (marcador amarelo)</legend>
      ${unsetOut ? '<p class="insp-note error">Por definir: use a câmera ou clique no mapa.</p>' : ''}
      <div class="door-row">${numInput('out.x', 'X', d, 0.1, unsetOut)}${numInput('out.y', 'Y', d, 0.1, unsetOut)}${numInput('out.z', 'Z', d, 0.1, unsetOut)}${numInput('out.rot', 'Ângulo', d, 1, unsetOut)}</div>
      <div class="door-row">${sideButtons('out', unsetOut)}</div>
    </fieldset>
    <fieldset class="door-side"><legend>Lado de dentro (marcador azul)</legend>
      ${unsetIn ? '<p class="insp-note error">Por definir: use a câmera, clique no mapa ou copie de um interior do jogo.</p>' : ''}
      <div class="door-row">${numInput('in.x', 'X', d, 0.1, unsetIn)}${numInput('in.y', 'Y', d, 0.1, unsetIn)}${numInput('in.z', 'Z', d, 0.1, unsetIn)}${numInput('in.rot', 'Ângulo', d, 1, unsetIn)}${numInput('interior', 'Interior', d, 1, unsetIn)}</div>
      <div class="door-row">${sideButtons('in', unsetIn)}
        <select data-pick aria-label="Interior do jogo"><option value="">Copiar de um interior do jogo…</option>${INTERIOR_PLACES.map((p, i) => `<option value="${i}">${esc(p.name)} (${p.interior})</option>`).join('')}</select></div>
    </fieldset>
    <p class="insp-note">A seta mostra onde o jogador aparece e para onde olha ao passar por esta porta. Ela deve apontar para longe da porta, nunca para dentro da parede.</p>
    ${mpFields(d)}
    <details class="door-adv sp-only"><summary>Avançado</summary>
      <p class="insp-note">Estes valores já vêm com o que o jogo original mais usa. Só mude se souber o que quer.</p>
      <div class="door-row">${numInput('size', 'Tamanho do marcador', d, 0.1)}${numInput('peds', 'Pedestres', d, 1)}${numInput('timeOn', 'Abre às', d, 1)}${numInput('timeOff', 'Fecha às', d, 1)}</div>
      <div class="door-row">${numInput('flagsOut', 'Flags de fora', d, 1)}${numInput('flagsIn', 'Flags de dentro', d, 1)}${numInput('skyOut', 'Céu de fora', d, 1)}${numInput('skyIn', 'Céu de dentro', d, 1)}</div>
      <ul class="door-help">
        <li><b>Tamanho do marcador:</b> o raio da área, em metros, em que o jogador aciona a porta.</li>
        <li><b>Pedestres:</b> quantos pedestres o jogo tenta criar quando se passa por esta porta. O jogo original usa 0, 2, 4, 8 ou 12 e pode criar menos do que o pedido.</li>
        <li><b>Abre às / Fecha às:</b> as horas do jogo em que a porta funciona. De 0 a 24 ela funciona o dia todo.</li>
        <li><b>Flags:</b> um número que liga e desliga comportamentos da porta, somando valores. Fora vem com 4 e dentro com 0, o mais comum no jogo.</li>
        <li><b>Céu:</b> um número que o jogo usa para o ambiente do lugar. Fora vem com 0 e dentro com 4, como as portas de interiores do jogo.</li>
      </ul>
    </details>
    <button type="button" class="btn danger" data-del><svg><use href="#i-trash"/></svg>Apagar entrada</button>
    <p class="insp-note sp-only">O ângulo é para onde o jogador olha ao sair pela porta (0 = norte). Os dois lados são ligados pelo nome. Se o interior já existe no jogo, a saída original dele continua levando à porta original: para uma porta sua nos dois sentidos, monte o interior com objetos numa área própria.</p>`;
}

// Multiplayer: what marks the door, the interior and world of each side, and how the player goes through (the door runs as Pawn)
function mpFields(d) {
  const m = d.mp;
  const check = (f, label, title = '') => `<label class="check"${title ? ` title="${title}"` : ''}><input type="checkbox" data-f="mp.${f}" ${m[f] ? 'checked' : ''}> ${label}</label>`;
  return `<fieldset class="door-side mp-only"><legend>Multiplayer</legend>
      <div class="door-row">
        <label class="door-num"><span>Marcador</span><select data-f="mp.marker"><option value="pickup"${m.marker === 'pickup' ? ' selected' : ''}>Pickup</option><option value="checkpoint"${m.marker === 'checkpoint' ? ' selected' : ''}>Checkpoint</option></select></label>
        ${m.marker === 'pickup' ? numInput('mp.model', 'Modelo do pickup', d, 1) + stepInput('mp.pickupZ', 'Altura do pickup', d, HEIGHT) : stepInput('mp.cpSize', 'Tamanho do checkpoint', d, CP_SIZE)}
        ${numInput('mp.outInterior', 'Interior de fora', d, 1)}${numInput('mp.outWorld', 'Mundo de fora', d, 1)}${numInput('mp.inWorld', 'Mundo de dentro', d, 1)}
      </div>
      <div class="door-row">${check('onFoot', 'Só a pé', 'Desligado, quem dirige passa com o veículo e quem está nele')}${check('fade', 'Tela escura na troca')}${check('label', 'Texto 3D na porta')}</div>
      ${m.label ? `<div class="door-row"><label class="field">Texto de fora<input type="text" data-f="mp.labelOut" maxlength="64" value="${esc(m.labelOut)}"></label><label class="field">Texto de dentro<input type="text" data-f="mp.labelIn" maxlength="64" value="${esc(m.labelIn)}"></label>${stepInput('mp.labelZ', 'Altura do texto 3D', d, HEIGHT)}</div>` : ''}
      ${m.marker === 'pickup' || m.label ? '<p class="insp-note">As alturas somam à altura padrão (0.0): o pickup fica 0,5 m acima da base do marcador e o texto 3D 1,3 m acima dela. O mapa mostra os dois onde eles ficam no jogo.</p>' : ''}
      <p class="insp-note">O jogador vai para o outro lado com o interior, o mundo virtual e o ângulo dele. O código sai na exportação do mapa e já funciona no servidor de teste.</p>
      <p class="insp-note">O círculo pequeno à frente de cada marcador mostra onde o jogador chega ao passar pela porta, fora do alcance do marcador: ele não volta sozinho e pode entrar de novo na hora.</p>
      ${m.onFoot ? '' : '<p class="insp-note">O contorno de carro mostra onde chega quem passa dirigindo.</p>'}
    </fieldset>`;
}

function render() { renderList(); renderForm(); }

// ---------------------------------------------------------------------------  gizmo on the markers
// A marker is edited like the other items of the map: a click selects it (the editor's own manipulator is borrowed), it is dragged on the
// ground with the mouse, and a click on anything else lets it go. Only a door just created shows the bar with Done, which goes back to
// the window of the entrances.
const markerGroup = () => app.vp.scene.getObjectByName('doors')?.children.find(g => g.userData.doorUid === adjust?.uid && g.userData.side === adjust?.side);

function attachGizmo() {
  const g = markerGroup();
  const tc = app.editor.tc;
  if (!g || !adjust) return;
  tc.attach(g);
  tc.setMode(gizmoMode);
  tc.setSpace(app.editor.space || 'world'); // the World / Object button of the top bar
  tc.showX = tc.showY = gizmoMode === 'translate';
  if (app.editor.externalGizmo) app.editor.externalGizmo.object = g;
  tc.showZ = true;
  tc.enabled = true;
  app.editor.gizmo.visible = true;
  app.editor.applySnap?.();
}

// bar: the door was just created (the bar with Done shows); focus: the camera goes to the front of the marker
function startAdjust(uid, side, { bar = false, focus = false } = {}) {
  const d = find(uid);
  if (!d) return;
  if (!doorSideSet(d, side)) side = side === 'out' ? 'in' : 'out'; // (a side still to be set has no marker)
  if (!doorSideSet(d, side)) { current = uid; openDoors(); return; }
  app.emit('map-tool', 'door');                                    // (the brush, the water and the traffic give way)
  adjust = { uid, side, bar: bar || (!!adjust?.bar && adjust.uid === uid), project: app.project };
  if (adjust.bar) openScope('doors', { from: openedAt });
  current = uid;
  gizmoMode = app.editor.mode === 'rotate' ? 'rotate' : 'translate'; // starts in the mode chosen in the top bar
  app.editor.mode = gizmoMode;
  app.editor.clearSelection();
  if ($('#dlgDoors').open) $('#dlgDoors').close();
  // The editor's floating Move/Rotate button (in the middle of the gizmo) works for this marker too
  app.editor.externalGizmo = { object: null, mode: () => gizmoMode, toggle: () => setGizmoMode(gizmoMode === 'translate' ? 'rotate' : 'translate') };
  $('#doorBar').hidden = !adjust.bar;
  gizmoBar();
  if (focus) lookAtSide(d[side], side);
  attachGizmo();
}

// reopen: a door just created goes back to the window (Done, Esc); a click on something else only lets the marker go
function endAdjust(reopen = true) {
  if (!adjust) return;
  const back = reopen && adjust.bar;
  adjust = null;
  closeScope('doors');
  app.editor.externalGizmo = null;
  app.editor.tc.detach();
  $('#doorBar').hidden = true;
  app.editor.attachGizmo?.();
  if (back) $('#btnDoors').click();
}

function setGizmoMode(m) {
  gizmoMode = m;
  app.editor.mode = m; // the top bar's Move / Rotate buttons show it
  app.editor.emit('mode');
  gizmoBar();
  attachGizmo();
}

function gizmoBar() {
  const d = find(adjust?.uid);
  if (!d) return;
  $('#doorBarLabel').textContent = adjust.side === 'out' ? `Ajustando ${d.name}: lado de fora` : `Ajustando ${d.name}: lado de dentro`;
  for (const b of document.querySelectorAll('#doorBar [data-door-mode]')) b.classList.toggle('active', b.dataset.doorMode === gizmoMode);
}

function onGizmoChange() {
  const g = app.editor.tc.object;
  const d = find(adjust?.uid);
  if (!adjust || !d || g?.userData?.doorUid !== adjust.uid) return;
  const at = { x: r1(g.position.x), y: r1(g.position.y), z: r1(g.position.z), rot: r1(((g.rotation.z * 180 / Math.PI) % 360 + 360) % 360) };
  if (gizmoMode === 'translate') { onSurface(at, g); g.position.z = at.z; g.updateMatrixWorld(true); }
  d[adjust.side] = at;
}

// Which marker (door and side) is under the mouse, if any; not one hidden behind an item or a building nearer to the camera
function markerAt(e) {
  const group = app.vp.scene.getObjectByName('doors');
  if (!group) return null;
  const ed = app.editor, ndc = app.vp.ndc(e);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, app.vp.camera);
  rc.far = 1500;
  for (const h of rc.intersectObjects(group.children, true)) {
    let o = h.object;
    while (o && !o.userData.doorUid) o = o.parent;
    if (!o) continue;
    const front = app.vp.raycast(ndc, ed.pickTargets(), undefined, ed.pickFilter);
    if (front && front.distance < h.distance - 0.5) return null;
    return { uid: o.userData.doorUid, side: o.userData.side };
  }
  return null;
}

// Clicking a marker on the map selects it and shows the gizmo; a click on anything else lets it go and does what it always does
function setupMapClicks() {
  const ed = app.editor;
  const pick = ed.pick.bind(ed), selectWorld = ed.selectWorld.bind(ed);
  ed.pick = (e) => {
    if (picking) return; // (a click on the sky while Click on the map waits)
    const m = ed.mode === 'texture' ? null : markerAt(e);
    if (m) { startAdjust(m.uid, m.side); return; }
    if (adjust) endAdjust(false);
    pick(e);
  };
  ed.selectWorld = (...a) => { if (adjust) endAdjust(false); selectWorld(...a); };
  // an item selected in any other way (the lists, the Go to...) takes the manipulator back
  ed.on('selection', () => { if (adjust && ed.selection.length) endAdjust(false); });
  app.on('map-tool', (who) => { if (who !== 'door') endAdjust(false); });
  // The top bar buttons (Move / Rotate and World / Object) steer this gizmo while a marker is being adjusted
  const setMode = ed.setMode.bind(ed), setSpace = ed.setSpace.bind(ed);
  ed.setMode = (m) => {
    if (!adjust) return setMode(m);
    if (m === 'translate' || m === 'rotate') setGizmoMode(m);
    else { endAdjust(false); setMode(m); }
  };
  ed.setSpace = (space) => {
    if (!adjust) return setSpace(space);
    ed.space = space;
    attachGizmo();
    ed.emit('mode');
  };
}

// Click and drag a marker (Move mode) moves it on the ground at its own height, like the items of the editor; it is selected when the
// drag starts. The manipulator comes first where it is under the mouse.
function setupDrag() {
  const ed = app.editor, dom = app.vp.renderer.domElement;
  let drag = null;
  const planeHit = (e, plane) => {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
    return rc.ray.intersectPlane(plane, new THREE.Vector3());
  };
  dom.parentElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target !== dom || ed.placing || ed.clickHook || ed.mode !== 'translate' || ed.gizmoUnderPointer(e)) return;
    const m = markerAt(e), d = m && find(m.uid);
    if (!d) return;
    const at = d[m.side], plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -at.z);
    const hit = planeHit(e, plane);
    if (!hit) return;
    e.stopPropagation(); // the editor and the camera do not take this press
    drag = { ...m, x0: e.clientX, y0: e.clientY, plane, hit, start: { x: at.x, y: at.y }, z0: at.z, active: false };
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) <= 4) return;
      drag.active = true;
      if (adjust?.uid !== drag.uid || adjust?.side !== drag.side) startAdjust(drag.uid, drag.side);
      ed.tc.enabled = false;
      dom.style.cursor = 'move';
    }
    const p = planeHit(e, drag.plane), d = find(drag.uid);
    if (!p || !d) return;
    let dx = p.x - drag.hit.x, dy = p.y - drag.hit.y;
    if (ed.snap?.enabled && ed.snap.move > 0) { const s = ed.snap.move; dx = Math.round(dx / s) * s; dy = Math.round(dy / s) * s; }
    const at = d[drag.side], g = markerGroup();
    at.x = r1(drag.start.x + dx); at.y = r1(drag.start.y + dy); at.z = drag.z0;
    onSurface(at, g);
    if (g) { g.position.set(at.x, at.y, at.z); g.updateMatrixWorld(true); }
    app.vp.requestRender?.();
  });
  const up = () => {
    if (!drag) return;
    const was = drag;
    drag = null;
    dom.style.cursor = 'default';
    if (!was.active) { startAdjust(was.uid, was.side); return; } // a click: selected
    ed.tc.enabled = true;
    changed('Mover');
    setTimeout(attachGizmo, 0); // the markers were rebuilt
  };
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function setupGizmo() {
  setupMapClicks();
  setupDrag();
  const tc = app.editor.tc;
  tc.addEventListener('objectChange', onGizmoChange);
  tc.addEventListener('dragging-changed', (e) => {
    if (e.value || !adjust) return;
    changed(gizmoMode === 'rotate' ? 'Girar' : 'Mover');
    setTimeout(attachGizmo, 0); // the markers were rebuilt, and the editor drops the manipulator when a drag ends
  });
  // Undo and redo (Ctrl+Z / Ctrl+Y) bring the doors back as new objects and the markers are made again: the manipulator goes to the
  // new marker, or lets go when the door is gone
  const hookUndo = () => app.project.on((c) => {
    if (c.type !== 'extras' || !adjust) return;
    setTimeout(followDoor, 0);
  });
  hookUndo();
  app.on('project', hookUndo);
  $('#doorBar').addEventListener('click', (e) => {
    const m = e.target.closest('[data-door-mode]');
    if (m) setGizmoMode(m.dataset.doorMode);
    else if (e.target.closest('#doorBarDone')) endAdjust();
  });
  window.addEventListener('keydown', (e) => {
    if (picking && e.key === 'Escape' && !document.querySelector('dialog[open]:not(.docked)')) { e.stopPropagation(); e.preventDefault(); stopPick(true); return; }
    if (!adjust || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.querySelector('dialog[open]:not(.docked)')) return;
    const stop = () => { e.stopPropagation(); e.preventDefault(); };
    if (matches('sel.clear', e)) { stop(); endAdjust(); }
    else if (matches('mode.move', e)) { stop(); setGizmoMode('translate'); }
    else if (matches('mode.rotate', e)) { stop(); setGizmoMode('rotate'); }
    else if (matches('space.toggle', e)) { stop(); app.editor.setSpace(app.editor.space === 'world' ? 'local' : 'world'); }
    else if (matches('view.focus', e)) { stop(); const d = find(adjust.uid); if (d) lookAtSide(d[adjust.side], adjust.side); }
    else if (matches('sel.delete', e)) { stop(); app.emit('door-delete', adjust.uid); }
  }, true);
}

// ---------------------------------------------------------------------------  Click on the map
// The window closes and the next click on the map puts that side of the door there (in place of the one it had), with the gizmo on it:
// one undo step. Esc or Cancel give up and open the window again.
let pickBar = null;

function pickLabel(d, side) {
  return side === 'out' ? `Clique no mapa onde fica o lado de fora de ${d.name}` : `Clique no mapa onde fica o lado de dentro de ${d.name}`;
}

function startPick(uid, side) {
  const d = findAny(uid), ed = app.editor;
  if (!d) return;
  stopPick(false);
  endAdjust(false);
  ed.clearSelection();
  if ($('#dlgDoors').open) $('#dlgDoors').close();
  const hook = (pt) => {
    if (picking?.hook !== hook) { if (ed.clickHook === hook) ed.clickHook = null; return false; } // (left behind by another tool)
    placeAt(pt);
    return true;
  };
  picking = { uid, side, hook, prev: ed.clickHook };
  openScope('doors', { from: openedAt });
  ed.clickHook = hook;
  pickBar.querySelector('b').textContent = pickLabel(d, side);
  pickBar.hidden = false;
}

function stopPick(reopen) {
  if (!picking) return;
  const ed = app.editor;
  if (ed.clickHook === picking.hook) ed.clickHook = picking.prev;
  picking = null;
  closeScope('doors');
  pickBar.hidden = true;
  if (reopen) openDoors();
}

function placeAt(pt) {
  const { uid, side } = picking, d = findAny(uid);
  stopPick(false);
  if (!d) return;
  // the player comes out of the outside marker facing the camera, and out of the inside one facing where the camera looks
  const h = r1(heading(new THREE.Vector3().subVectors(pt, app.vp.camera.position)));
  setSide(d, side, { x: r1(pt.x), y: r1(pt.y), z: r1(pt.z), rot: side === 'out' ? awayFrom(h) : h });
  current = d.uid;
  changed('Clicar no mapa');
  startAdjust(d.uid, side, { bar: true });
}

// A side put by the camera or a click: the inside one takes the interior the camera is in (Go to an interior), when it is known
function setSide(d, side, at) {
  d[side] = at;
  const here = side === 'in' ? interiorHere() : null;
  if (here) d.interior = Math.max(app.project.mode === 'sp' ? 1 : 0, here.interior | 0);
}

let openedAt = 0;             // the number of the last step when the window opened: what is undone while a marker is put on the map
function openDoors() {
  if (!$('#dlgDoors').open) openedAt = opSeq();
  if (!findAny(current)) current = doors()[0]?.uid || null;
  render();
  if (!$('#dlgDoors').open) $('#dlgDoors').showModal();
}
// The window on one entrance (Find and replace opens the one a row of its list names)
export function openDoor(uid) {
  stopPick(false);
  current = uid;
  openDoors();
}

export function initDoorDialog() {
  const dlg = $('#dlgDoors');
  pickBar = document.createElement('div');
  pickBar.className = 'door-bar';
  pickBar.id = 'doorPickBar';
  pickBar.hidden = true;
  pickBar.innerHTML = '<b></b><button type="button" class="btn small" data-pick-cancel>Cancelar</button>';
  pickBar.querySelector('[data-pick-cancel]').onclick = () => stopPick(true);
  addMapBar(pickBar);
  $('#btnDoors').onclick = () => { stopPick(false); openDoors(); };
  $('#doorClose').onclick = () => dlg.close();
  $('#doorAdd').onclick = () => {
    // Inside an interior the door gets its inside side there (the interior Go to went to, or where the camera looks) and the outside
    // waits to be set; outside, the door gets its outside side where the camera looks and the inside waits
    const inside = app.interiorAtCamera?.();
    if (inside) { createDoorFor(interiorHere() || { interior: 0, ...cameraSpot(), here: true }, null); return; }
    const spot = cameraSpot();
    const d = makeDoor({ name: newDoorName(doors()), out: onSurface({ x: spot.x, y: spot.y, z: spot.z, rot: awayFrom(spot.rot) }), in: null });
    doors().push(d);
    current = d.uid;
    changed('Criar entrada');
    // the new outside marker goes to the map with the bar: Done takes back to this window
    startAdjust(d.uid, 'out', { bar: true, focus: true });
  };
  $('#doorList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-uid]');
    if (!b) return;
    current = b.dataset.uid;
    render();
  });
  const form = $('#doorForm');
  form.addEventListener('change', (e) => {
    const d = findAny(current);
    const f = e.target.dataset?.f;
    if (!d) return;
    if (e.target.dataset.pick !== undefined) {
      const p = INTERIOR_PLACES[+e.target.value];
      if (p) Object.assign(d, { in: placeSide(p), interior: Math.max(app.project.mode === 'sp' ? 1 : 0, p.interior) });
      saved(d, 'Copiar de um interior do jogo'); render();
      return;
    }
    if (!f) return;
    if (f === 'name') d.name = newDoorName(doors().filter(x => x !== d), e.target.value);
    else if (f.startsWith('mp.')) {
      const k = f.slice(3);
      const dec = k === 'pickupZ' || k === 'labelZ' || k === 'cpSize';
      const v = e.target.type === 'checkbox' ? e.target.checked : k === 'cpSize' ? doorCpSize(e.target.value) : dec ? doorHeight(e.target.value)
        : e.target.type === 'number' ? (parseInt(e.target.value, 10) || 0) : e.target.value;
      d.mp = makeDoorMp({ ...d.mp, [k]: v });
      saved(d);
      // a number keeps its field (and the arrows under the mouse), with the value as kept; the rest shows or hides other fields
      if (e.target.type === 'number') e.target.value = dec ? oneDecimal(d.mp[k]) : d.mp[k];
      else render();
      return;
    } else setField(d, f, f === 'interior' || /^(flags|sky|peds|time)/.test(f) ? (parseInt(e.target.value, 10) || 0) : (parseFloat(e.target.value) || 0));
    if (f === 'size') d.size = Math.max(0.5, d.size);
    if (f === 'interior') d.interior = Math.max(app.project.mode === 'sp' ? 1 : 0, Math.min(255, d.interior));
    saved(d); renderList();
    if (f === 'name') e.target.value = d.name;
    else if (e.target.type === 'number') e.target.value = getField(d, f); // (as kept: within its limits)
  });
  // The arrows of a number field: one step a click, and on while held (the steps close together are one step of Undo)
  const stepOnce = (btn) => {
    const input = btn.closest('.num-step')?.querySelector('input');
    if (!input || input.disabled) return;
    const before = input.value;
    if (+btn.dataset.doorStep > 0) input.stepUp(); else input.stepDown(); // (to the next multiple of the step, within min and max)
    if (input.value !== before) input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  let hold = null;
  const stopHold = () => { if (hold) { clearTimeout(hold.wait); clearInterval(hold.every); hold = null; } };
  form.addEventListener('pointerdown', (e) => {
    const btn = e.button === 0 && e.target.closest('[data-door-step]');
    if (!btn) return;
    e.preventDefault(); // (the field keeps no focus: the keyboard goes on to the window)
    stopHold();
    stepOnce(btn);
    const h = hold = { btn, wait: setTimeout(() => { h.every = setInterval(() => stepOnce(btn), 90); }, 400) };
  });
  window.addEventListener('pointerup', stopHold);
  window.addEventListener('pointercancel', stopHold);
  form.addEventListener('pointerout', (e) => { if (hold && e.target === hold.btn) stopHold(); });
  form.addEventListener('click', async (e) => {
    const d = findAny(current);
    if (!d) return;
    const cam = e.target.closest('[data-cam]'), go = e.target.closest('[data-go]'), adj = e.target.closest('[data-adjust]'), map = e.target.closest('[data-pick-map]');
    if (adj) {
      startAdjust(d.uid, adj.dataset.adjust, { focus: true });
    } else if (map) {
      startPick(d.uid, map.dataset.pickMap);
    } else if (cam) {
      // in the place of the one it had (or where a side still to be set goes): one undo step
      const side = cam.dataset.cam, spot = cameraSpot();
      setSide(d, side, onSurface({ x: spot.x, y: spot.y, z: spot.z, rot: side === 'out' ? awayFrom(spot.rot) : spot.rot }));
      changed('Usar a câmera'); render();
    } else if (go) {
      const side = go.dataset.go;
      if (!doorSideSet(d, side)) return;
      lookAtSide(d[side], side);
      dlg.close();
    } else if (e.target.closest('[data-del]')) {
      if (!await showConfirm('Apagar esta entrada e os dois marcadores dela?', { confirmText: 'Apagar', danger: true })) return;
      if (adjust?.uid === d.uid) endAdjust(false); // its gizmo goes with it
      app.project.doors = doors().filter(x => x !== d);
      current = app.project.doors[0]?.uid || null;
      changed(); render();
      toast('Entrada apagada');
    }
  });
  setupGizmo();
  // From the project list (left side menu): go to a door with the gizmo on its outside marker, or delete it
  app.on('door-select', (uid) => startAdjust(uid, 'out', { focus: true }));
  app.on('door-delete', async (uid) => {
    if (!await showConfirm('Apagar esta entrada e os dois marcadores dela?', { confirmText: 'Apagar', danger: true })) return;
    if (adjust?.uid === uid) endAdjust(false);
    app.project.doors = doors().filter(x => x.uid !== uid);
    if (current === uid) current = app.project.doors[0]?.uid || null;
    changed();
    toast('Entrada apagada');
  });
  app.on('project', () => { stopPick(false); refreshDoorMarkers(); });
  // the whole project being moved takes the doors with it (Editor.carryFrame); the markers are made again a few times a second
  let carryTimer = 0;
  app.editor.on('carry', () => { if (!carryTimer) carryTimer = setTimeout(() => { carryTimer = 0; refreshDoorMarkers(); }, 100); });
  refreshDoorMarkers();
}

// ---------------------------------------------------------------------------  an interior of Go to
// A door whose inside side is that interior (on the game's exit marker there, placeSide). spot: where the outside marker goes
// (by default, where the camera is looking), then the window to adjust it; null (the camera is inside an interior): the outside side is
// left to be set, and the inside marker is on the map with its gizmo (Done takes to the window). place.here: the camera spot itself
export function createDoorFor(place, spot = cameraSpot()) {
  stopPick(false);
  endAdjust(false);
  const inside = place.here ? onSurface({ x: place.x, y: place.y, z: place.z, rot: r1(+place.rot || 0) }) : placeSide(place);
  const d = makeDoor({
    name: newDoorName(doors()),
    out: spot ? onSurface({ x: spot.x, y: spot.y, z: spot.z, rot: awayFrom(spot.rot) }) : null,
    in: inside, interior: Math.max(app.project.mode === 'sp' ? 1 : 0, place.interior | 0),
  });
  doors().push(d);
  current = d.uid;
  changed('Criar entrada');
  if (!spot) { startAdjust(d.uid, 'in', { bar: true }); return; }
  render();
  if (!$('#dlgDoors').open) $('#dlgDoors').showModal();
}

// The Pawn that takes a player to the interior (Multiplayer)
export const teleportPawn = (p) => [`SetPlayerInterior(playerid, ${p.interior});`, 'SetPlayerVirtualWorld(playerid, 0);',
  `SetPlayerPos(playerid, ${(+p.x).toFixed(4)}, ${(+p.y).toFixed(4)}, ${(+p.z).toFixed(4)});`, `SetPlayerFacingAngle(playerid, ${(+p.angle || 0).toFixed(1)});`].join('\n');

