// SPDX-License-Identifier: MPL-2.0
// What the bar of "Test in editor" (ui/walkTest.js) offers while the test runs, in one panel under it: the options (god mode, the vehicle that turns back
// on its wheels, the speedometer, the screen, the sound, the mouse), Go to (places, interiors, reference points, a coordinate, the map), the time and the
// weather, what the player has (his weapons one by one, endless ammunition, health, armour, the speed of the test), and the list of the problems found.
// Also the free camera and the vehicle of the test. Nothing of it changes the project.
import * as THREE from 'three';
import { app, esc, store, toast, copyText, parseCoords, fmt } from './common.js';
import { t, translateText } from './i18n.js';
import { WORLD_PLACES, INTERIOR_PLACES } from '../editor/places.js';
import { refPoints } from './refPoints.js';
import { openGotoMap } from './gotoMap.js';
import { weatherPlaces, weatherParts } from './weather.js';
import { zoneLabel } from '../editor/zones.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { vehicleName } from '../world/vehicleNames.js';
import { openVehiclePicker } from './vehiclePicker.js';
import { soundLevel, setSoundLevel } from './walkSound.js';
import { issueRow, issueSpot, issuesText, showMark, hideMark } from './walkIssues.js';
import { LIMITS } from '../world/walker.js';
import { SWIM } from '../world/swim.js';

const UPSIDE = { slow: 2, wait: 2 };    // m/s and s: a vehicle on its roof this slow for this long, with nobody trying to turn it, goes back on its wheels
const TURNING = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const LAND_MOST = 9;                    // s waiting for the map of a new place, at most
const RATES = [0.25, 0.5, 1, 2];        // speeds of the test
const NOT_HANDS = new Set([0, 19, 20, 21, 40, 44, 45, 46, 47, 48, 49]);        // (not weapons to hold)
const V = new THREE.Vector3();

// The options of the test, on unless the user turned them off (usual: how one starts)
export const walkOpt = (name, usual = true) => store.get(name, usual);

export class WalkTools {
  // host: { w (the test: ui/walkTest.js), landAt, leaveCar, enterCar, setEnvKeep, render (the bar again), log }
  constructor(host) {
    Object.assign(this, host);
    this.panel = ''; this.tab = store.get('walkGoTab', 'world'); this.query = '';
    this.free = false; this.trip = null; this.look = null; this.temp = null; this.rate = 1; this.over = 0;
  }

  // ------------------------------------------------------------- every frame
  // Before anything else moves: true while the person waits (a place is being read, or the camera is free)
  tick(dt) {
    if (this.trip) this.arrive();
    if (this.panel === 'gear') this.fillGuns();
    const { w } = this, c = w.cars?.on;
    if (c) {
      const wear = c.wear;
      if (walkOpt('walkGodCar') && wear && !wear.wreck && (wear.health < 999 || Object.keys(wear.parts).length || c.drv.wheels.some(q => q.flat))) w.live.carFx.repair(c);
      const d = c.drv, down = d.m[8] < 0 && d.speed <= UPSIDE.slow && c.seat === 0 && !TURNING.some(k => w.keys.has(k));
      this.over = down && walkOpt('walkFlip') ? this.over + dt : 0;
      if (this.over >= UPSIDE.wait) { this.over = 0; this.flip(c); }
    } else this.over = 0;
    return this.held;
  }
  get held() { return this.free || !!this.trip; }
  flip(c = this.w.cars?.on) { if (c) { const d = c.drv; d.place(d.x, d.y, d.z + 0.3, d.yaw); } }

  // ------------------------------------------------------------- another place
  // The person goes there. feet: the height is the one of his feet or a little off (a reference point, a place of the game); else the ground under that
  // height is looked for, once the map there has been read
  goTo({ x, y, z = null, heading = null, feet = false, interior = null, name = '' }) {
    const { w } = this, top = z ?? 900;
    if (this.free) this.endFree(false);
    this.endLook();
    if (w.cars?.on && w.cars.on.seat) this.leaveCar();
    w.moves?.cancel();
    w.doors?.moved(interior, 0);
    w.mouse.grab();
    this.trip = { x, y, z: top, feet: feet && z !== null, heading: heading ?? w.walker.heading, from: performance.now(), name };
    // (the camera, and so the map that is read, goes there at once; the screen stays dark until there is ground)
    this.landAt(x, y, z === null ? 60 : top, this.trip.heading);
    w.dark.style.opacity = 1;
  }
  arrive() {
    const { w } = this, s = this.trip, ed = app.editor, st = app.streamer, waited = (performance.now() - s.from) / 1000;
    const late = waited > LAND_MOST, busy = st.stats.pending > 0 || st.loading > 0;
    if (waited < 0.25 || (busy && !late && waited < 4)) return;
    let z = null;
    const col = w.col, read = (h) => { col.refresh(s.x, s.y, h); return col.near(s.x, s.y, h, 6) && !col.itemsWaiting; };
    const level = app.vp.water?.visible !== false ? app.vp.water?.levelUnder(s.x, s.y, s.z + 1) ?? null : null;
    if (s.feet) {
      if (!read(s.z) && !late) return;
      z = col.floor(s.x, s.y, s.z + 0.7, s.z - 3)?.z ?? s.z;
    } else {
      const seen = ed.getSurfaceZAt(s.x, s.y, s.z);
      if (seen === null && level === null && !late) return;
      if (seen !== null) { if (!read(seen) && !late) return; z = col.floor(s.x, s.y, seen + 1.5, seen - 3)?.z ?? seen; }
      if (z === null && level === null) z = 20;
    }
    if (level !== null && (z === null || level - z > LIMITS.wade)) z = w.cars?.on ? level : level - SWIM.feet.tread;
    this.trip = null;
    this.landAt(s.x, s.y, z, s.heading);
    w.dark.style.opacity = 0;
    w.hurtFree = w.t + 1;
    this.log(s.name ? t('Foi para: {0}', s.name) : t('Foi para {0}, {1}, {2}', fmt(s.x, 2), fmt(s.y, 2), fmt(z, 2)));
    if (this.panel === 'go') this.show('');
  }
  goPlace(kind, i) {
    if (kind === 'refs') { const r = refPoints()[i]; if (r) this.goTo({ x: r.x, y: r.y, z: r.z, feet: true, name: r.name }); return; }
    const p = (kind === 'interiors' ? INTERIOR_PLACES : WORLD_PLACES)[i];
    if (!p) return;
    if (kind === 'interiors') this.goTo({ x: p.x, y: p.y, z: p.z - 1, feet: true, heading: Number.isFinite(p.angle) ? p.angle * Math.PI / 180 : (p.yaw || 0) - Math.PI / 2, interior: p.interior | 0, name: translateText(p.name) });
    else this.goTo({ x: p.x, y: p.y, z: p.z, heading: (p.yaw || 0) - Math.PI / 2, name: translateText(p.name) });
  }
  goStart() { const s = this.w.opts.start; this.goTo({ x: s.x, y: s.y, z: s.z, feet: true, heading: (s.rz || 0) * Math.PI / 180, name: t('Começo do teste') }); }

  // ------------------------------------------------------------- the free camera: it flies as in the editor, and he comes to where it is left
  toggleFree() { if (this.free) this.endFree(true); else this.startFree(); }
  startFree() {
    const { w } = this, { fly, camera } = app.vp;
    if (this.free || this.trip || w.dead) return;
    this.endLook();
    camera.getWorldDirection(V);
    w.camShot = null; w.moves?.cancel(); w.keys.clear();
    this.free = true;
    fly.setPose(camera.position.clone(), Math.atan2(V.y, V.x), Math.asin(Math.max(-1, Math.min(1, V.z))));
    fly.keys.clear(); fly.enabled = true;
    w.scr.look(70);
    this.render();
  }
  // land: he comes to where the camera is (false: something else takes him somewhere)
  endFree(land) {
    const { w } = this, { fly, camera } = app.vp;
    if (!this.free) return;
    fly.still(); fly.keys.clear(); fly.enabled = false;
    this.free = false;
    if (land) {
      const p = camera.position, heading = fly.yaw - Math.PI / 2;
      if (w.cars?.on) this.leaveCar();
      this.goTo({ x: p.x, y: p.y, z: p.z, heading, name: t('onde a câmera estava') });
    }
    this.render();
  }
  // The mouse and the keys of the free camera (true: it took them)
  freeMove(dx, dy) { if (!this.free) return false; app.vp.fly.turn(-dx * 0.0035, -dy * 0.0035); return true; }
  freeWheel(deltaY, held) { if (!this.free) return false; app.vp.fly.wheel(deltaY, held); return true; }
  freeKey(e) { return this.free && app.vp.fly.hold(e.code, e.type === 'keydown'); }

  // ------------------------------------------------------------- the camera on a problem: it goes back when the list closes
  see(p, size = 2) {
    const { fly, camera } = app.vp;
    if (!this.look) this.look = { back: this.free ? { pos: camera.position.clone(), yaw: fly.yaw, pitch: fly.pitch } : null };
    camera.getWorldDirection(V);
    const flat = Math.hypot(V.x, V.y) || 1, far = Math.max(5, size * 1.6), at = new THREE.Vector3(p.x, p.y, p.z), pos = new THREE.Vector3(p.x - V.x / flat * far, p.y - V.y / flat * far, p.z + far * 0.5);
    // (not from behind a wall: nearer when there is one)
    const { col } = this.w, ray = pos.clone().sub(at), long = ray.length();
    ray.normalize();
    col.near(at.x, at.y, at.z, long + 1);
    const wall = col.ray(at.x + ray.x, at.y + ray.y, at.z + ray.z, ray.x, ray.y, ray.z, long - 1)?.t;
    if (wall !== undefined && wall !== null) pos.copy(at).addScaledVector(ray, Math.max(1.6, wall + 0.6));
    Object.assign(this.look, { at, pos });
    if (this.free) { fly.setPose(pos, 0, 0); fly.lookAt(at); }
    app.streamer.invalidate();
  }
  endLook() {
    const l = this.look;
    this.look = null;
    if (!l) return;
    hideMark();
    if (this.free && l.back) app.vp.fly.setPose(l.back.pos, l.back.yaw, l.back.pitch);
    app.streamer.invalidate();
  }
  // The camera of this frame, when it is one of these (true: ui/walkCamera.js has nothing to do)
  camera() {
    if (this.free) return true;
    const l = this.look, cam = app.vp.camera;
    if (!l) return false;
    cam.position.copy(l.pos); cam.up.set(0, 0, 1); cam.lookAt(l.at); cam.updateMatrixWorld();
    this.w.scr.look(70);
    return true;
  }
  issue(act, n) {
    const i = this.w.issues[n], item = /Item$/.test(act), spot = i && (item ? issueSpot(i) : { x: i.x, y: i.y, z: i.z + 1, low: i.z, size: 2 });
    if (!i) return;
    if (!spot) { toast(t('Este item não está mais no mapa'), 'warn'); return; }
    if (act.startsWith('see')) { this.see(spot, spot.size); showMark(spot.x, spot.y, item ? spot.low : i.z); return; }
    if (this.free) { this.look = null; this.see(spot, spot.size); this.look = null; showMark(spot.x, spot.y, item ? spot.low : i.z); return; }      // (the free camera stays there)
    const { walker } = this.w;
    // (beside the item, not inside it)
    const side = item ? Math.min(12, spot.size / 2 + 1.2) : 0, a = Math.atan2(walker.y - spot.y, walker.x - spot.x), x = spot.x + Math.cos(a) * side, y = spot.y + Math.sin(a) * side;
    this.goTo({ x, y, z: item ? spot.low + 0.5 : i.z, feet: !item, heading: item ? Math.atan2(-(spot.x - x), spot.y - y) : null, name: t(item ? 'o item' : 'o local do problema') });
    this.show('');
  }

  // ------------------------------------------------------------- the vehicle of the test: one at a time, gone when the test ends
  pickCar() {
    const { w } = this;
    this.letMouse();
    openVehiclePicker({
      current: this.temp?.model || 411, canRemove: !!this.temp,
      onSelect: (model) => { if (!w.gone) this.makeCar(model); }, onRemove: () => { if (!w.gone) this.dropCar(); },
    });
  }
  async makeCar(model) {
    const { w } = this, turn = this.making = (this.making || 0) + 1;
    if (this.free) this.endFree(true);
    for (let i = 0; i < 200 && this.trip && !w.gone; i++) await new Promise(r => setTimeout(r, 50));
    if (w.gone || w.dead) return;
    this.endLook(); this.show('');
    w.moves?.cancel();
    if (w.cars.on && w.cars.on.uid !== this.temp?.uid) this.leaveCar();
    const k = w.walker, c = w.cars.on, at = { x: k.x, y: k.y, z: c ? c.drv.low : k.z, heading: k.heading };
    this.dropCar(false);
    const rec = await w.cars.give(model, at.x, at.y, at.z, at.heading, { color1: 1 + Math.floor(Math.random() * 126), color2: 1 });
    if (rec && turn !== this.making) { w.cars.remove(rec.uid); return; }                 // (another one was chosen while this one was read)
    if (!rec || w.gone) { if (!w.gone) toast(t('Não deu para carregar este veículo'), 'warn'); return; }
    this.temp = { uid: rec.uid, model };
    await this.enterCar(rec);
    if (w.gone) return;
    w.mouse.grab();
    this.log(t('Veículo temporário: {0}', vehicleName(model)));
    this.render();
  }
  dropCar(tell = true) {
    const { w } = this, had = this.temp;
    if (!had) return;
    if (w.cars.on?.uid === had.uid) this.leaveCar();
    w.cars.remove(had.uid);
    this.temp = null;
    if (tell) { this.log(t('Veículo temporário removido')); this.render(); }
  }
  // An action of the project took the vehicle of the test away
  gone(uid) { if (this.temp?.uid === uid) this.temp = null; }

  // ------------------------------------------------------------- the panel under the bar
  show(name) {
    const was = this.panel;
    this.panel = name;
    if (was === 'issues' && name !== 'issues') this.endLook();
    this.w.optsBox.hidden = !name;
    this.fill();
    this.render();
  }
  toggle(name) { this.show(this.panel === name ? '' : name); }
  // Written only when it opens or when something in it was chosen: what is being typed there stays
  fill() {
    const { optsBox: box } = this.w, make = { options: 'optionsHtml', go: 'goHtml', world: 'worldHtml', gear: 'gearHtml', issues: 'issuesHtml' }[this.panel];
    box.className = `walk-opts-box${this.panel === 'options' || !this.panel ? '' : ` walk-panel-${this.panel}`}`;
    box.innerHTML = make ? this[make]() : '';
    if (this.panel === 'go') this.fillPlaces();
    this.place();
  }
  // The panel under its button, inside the bar
  place() {
    const { optsBox: box, bar } = this.w, b = this.panel && !box?.hidden && bar.querySelector(`[data-panel="${this.panel}"]`);
    if (!b) return;
    const r = b.getBoundingClientRect(), all = bar.getBoundingClientRect();
    box.style.right = 'auto';
    box.style.left = `${Math.max(0, Math.min(all.width - box.offsetWidth, r.left - all.left))}px`;
  }
  button(act, icon, text, title = '', cls = '', gun = 0) { return `<button type="button" class="btn small${cls}" data-tool="${act}"${gun ? ` data-gun="${gun}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${icon ? `<svg><use href="#${icon}"/></svg>` : ''}${esc(text)}</button>`; }
  check(name, text, title, on = walkOpt(name)) { return `<label class="walk-opt check" title="${esc(title)}"><input type="checkbox" data-walk-opt="${name}"${on ? ' checked' : ''}><span>${esc(text)}</span></label>`; }

  optionsHtml() {
    const { w } = this, level = soundLevel();
    return `<div class="pop-title">${esc(t('Veículos'))}</div>`
      + this.check('walkGodCar', t('Veículo não estraga (god mode)'), t('O veículo que o jogador dirige não amassa, não pega fogo e não explode'))
      + this.check('walkFlip', t('Desvirar o veículo sozinho'), t('Parado com as rodas para cima por dois segundos, o veículo volta a ficar em pé'))
      + this.check('walkSpeed', t('Mostrar o velocímetro'), t('A velocidade do veículo no canto da tela. O jogo não tem velocímetro: é uma ajuda do teste'))
      + `<div class="pop-title">${esc(t('Tela, som e mouse'))}</div>${w.scr.options()}`
      + `<label class="walk-opt" title="${esc(t('Sons do jogo no teste: motor, pneus, passos, batidas e chuva. No zero, o teste fica mudo'))}"><span>${esc(t('Volume dos sons'))}</span><input type="range" min="0" max="100" step="5" value="${level}" data-walk-opt="walkSound"><output>${level}%</output></label>`
      + this.check('walkMouse', t('Mouse preso, como no jogo'), t('O mouse gira a câmera e os botões são os do jogo. Esc solta o mouse para usar a barra; clicar no jogo prende de novo'))
      + this.check('walkFlipY', t('Inverter o mouse na vertical'), t('Ligado, mouse para baixo olha para cima'), walkOpt('walkFlipY', false));
  }

  goHtml() {
    const tab = (id, text) => `<button type="button" class="goto-tab${this.tab === id ? ' active' : ''}" data-tool="tab-${id}">${esc(text)}</button>`;
    return `<div class="goto-tabs">${tab('world', t('Locais no mundo'))}${tab('interiors', t('Interiores'))}${tab('refs', t('Pontos de referência'))}</div>
      <input type="search" class="walk-find" data-tool-find placeholder="${esc(t('Pesquisar'))}" value="${esc(this.query)}" spellcheck="false" autocomplete="off">
      <div class="walk-places" translate="no"></div>
      <form class="coords-form" data-tool-form="coords"><input data-tool-coords placeholder="2495.3, -1687.4, 13.5" aria-label="${esc(t('Coordenadas x, y, z'))}" value="${esc(store.get('lastGoto', ''))}" spellcheck="false" autocomplete="off"><button class="btn primary small" type="submit">${esc(t('Ir'))}</button></form>
      <div class="walk-tool-row">${this.button('map', 'i-map', t('Escolher no mapa'))}${this.button('start', 'i-undo', t('Voltar ao começo'), t('Leva o jogador para onde o teste começou'))}</div>`;
  }
  fillPlaces() {
    const box = this.w.optsBox.querySelector('.walk-places'), q = this.query.trim().toLowerCase();
    if (!box) return;
    const list = this.tab === 'refs' ? refPoints().map(r => ({ name: r.name, area: zoneLabel(r.x, r.y, r.z) }))
      : (this.tab === 'interiors' ? INTERIOR_PLACES : WORLD_PLACES).map(p => ({ name: translateText(p.name), area: translateText(p.area), more: p.name }));
    const rows = list.map((p, i) => ({ ...p, i })).filter(p => !q || `${p.name} ${p.area} ${p.more || ''}`.toLowerCase().includes(q));
    box.innerHTML = rows.length ? rows.map(p => `<button type="button" class="walk-place" data-tool="place" data-i="${p.i}"><span>${esc(p.name)}</span><small>${esc(p.area)}</small></button>`).join('')
      : `<div class="pop-note plain">${esc(this.tab === 'refs' && !q ? t('Nenhum ponto de referência ainda: eles são criados em Ir para, no editor') : t('Nenhum destino encontrado'))}</div>`;
  }

  worldHtml() {
    const time = document.getElementById('viewTime')?.value || '12:00', now = app.clock ? `${String(app.clock.hour).padStart(2, '0')}:${String(app.clock.minute).padStart(2, '0')}` : time;
    const weather = parseInt(document.getElementById('viewWeather')?.value, 10) || 0, opt = (id, text) => `<option value="${id}"${id === weather ? ' selected' : ''}>${esc(text)}</option>`;
    const groups = weatherPlaces().map(([place, ids]) => `<optgroup label="${esc(place)}">${ids.map(id => opt(id, `${id} · ${weatherParts(id)[1]}`)).join('')}</optgroup>`).join('');
    return `<label class="walk-opt"><span>${esc(t('Hora do jogo'))}</span><input type="time" data-tool-time value="${now}"></label>
      <div class="walk-tool-row">${[['06:00', 'Amanhecer'], ['12:00', 'Meio-dia'], ['19:30', 'Entardecer'], ['00:00', 'Meia-noite']].map(([h, n]) => `<button type="button" class="btn small" data-tool="time" data-time="${h}">${esc(t(n))}</button>`).join('')}</div>
      ${this.check('clock', t('O relógio anda'), t('Um minuto do jogo por segundo, como no jogo. Num servidor a hora fica parada, a não ser que um script a mude'), !!app.clock)}
      <label class="walk-opt"><span>${esc(t('Clima'))}</span><select data-tool-weather>${groups}<optgroup label="${esc(t('Sem nome no jogo (23 a 45)'))}">${Array.from({ length: 23 }, (_, i) => opt(23 + i, String(23 + i))).join('')}</optgroup></select></label>`;
  }

  gearHtml() {
    const { w } = this, now = w.hud.gun, car = w.cars.on;
    const guns = ALL_WEAPONS.filter(g => g.weaponId > 0 && !NOT_HANDS.has(g.weaponId)).filter((g, i, a) => a.findIndex(o => o.weaponId === g.weaponId) === i).sort((a, b) => a.weaponId - b.weaponId);
    return `<div class="pop-title">${esc(t('Armas'))}</div>
      <label class="walk-opt"><span>${esc(t('Arma'))}</span><select data-tool-gun title="${esc(t('A arma escolhida vai direto para a mão do jogador'))}"><option value="0">${esc(t('Nenhuma arma'))}</option>${guns.map(g => `<option value="${g.weaponId}"${g.weaponId === now ? ' selected' : ''}>${esc(t(g.name))}</option>`).join('')}</select></label>
      <label class="walk-opt"><span>${esc(t('Munição'))}</span><input type="number" min="1" max="9999" step="1" value="500" data-tool-ammo></label>
      <div class="walk-tool-row">${this.button('disarm', 'i-x', t('Ficar sem armas'))}</div>
      ${this.check('walkAmmo', t('Munição infinita'), t('Atirar não gasta a munição, mas a arma ainda recarrega'))}
      <div class="pop-title">${esc(t('Armas com o jogador'))}</div>
      <div class="walk-guns" data-tool-guns>${this.gunsHtml()}</div>
      <div class="pop-title">${esc(t('Jogador'))}</div>
      ${this.check('walkGod', t('Vida infinita (god mode)'), t('Nada tira a vida do jogador no teste: quedas, tiros, explosões e afogamento. Desligue para testar o dano'))}
      <div class="walk-tool-row">${this.button('heal', 'i-check', t('Vida cheia'))}${this.button('armour', 'i-check', t('Colete cheio'))}${this.button('stars', 'i-star', t('Tirar as estrelas'))}${this.button('start', 'i-undo', t('Voltar ao começo'), t('Leva o jogador para onde o teste começou'))}
        ${this.button('copy', 'i-copy', t('Copiar a posição'), t('x, y, z e ângulo de onde o jogador está, para usar num script'))}</div>
      ${car ? `<div class="pop-title">${esc(t('Veículo'))}</div><div class="walk-tool-row">${this.button('repair', 'i-wrench', t('Consertar'))}${this.button('flip', 'i-rotate', t('Desvirar'))}</div>` : ''}
      <div class="pop-title">${esc(t('Velocidade do teste'))}</div>
      <div class="walk-tool-row">${RATES.map(r => `<button type="button" class="btn small${r === this.rate ? ' on' : ''}" data-tool="rate" data-rate="${r}" aria-pressed="${r === this.rate}">${r * 100}%</button>`).join('')}</div>`;
  }

  // What he has on him, one by one: to hold it, or to take it away
  gunsHtml() {
    const { hud } = this.w, rows = [...hud.guns].sort((a, b) => a[0] - b[0]), nameOf = (id) => ALL_WEAPONS.find(g => g.weaponId === id)?.name || `#${id}`;
    this.gunsAre = this.gunsKey();
    if (!rows.length) return `<div class="pop-note plain">${esc(t('O jogador não tem armas'))}</div>`;
    return rows.map(([id, ammo]) => {
      const name = t(nameOf(id)), held = id === hud.gun;
      return `<div class="walk-gun${held ? ' on' : ''}"><button type="button" class="walk-gun-name" data-tool="hold" data-gun="${id}" aria-pressed="${held}" title="${esc(held ? t('Na mão do jogador') : t('Pôr na mão do jogador'))}"><span>${esc(name)}</span>${id > 15 && id < 44 && id !== 40 ? `<small>${ammo}</small>` : ''}</button>${this.button('drop', 'i-x', t('Remover'), t('Tira {0} do jogador', name), '', id)}</div>`;
    }).join('');
  }
  gunsKey() { const { hud } = this.w; return `${hud.gun}|${[...hud.guns].join(';')}`; }
  // (it follows what he shoots, picks up and loses)
  fillGuns() {
    const { w } = this, box = w.optsBox.querySelector('[data-tool-guns]');
    if (!box || this.gunsAre === this.gunsKey()) return;
    box.innerHTML = this.gunsHtml();
    const list = w.optsBox.querySelector('[data-tool-gun]');                    // (the list says which one is in his hands, however he took it)
    if (list && document.activeElement !== list) list.value = String(w.hud.guns.has(w.hud.gun) ? w.hud.gun : 0);
  }

  issuesHtml() {
    const { issues } = this.w;
    if (!issues.length) return `<div class="pop-note plain">${esc(t('Nenhum problema achado até agora'))}</div>`;
    return `<div class="pop-title">${esc(t('Problemas achados no teste'))}</div><ol class="walk-issues">${issues.map((i, n) => issueRow(i, n, true)).join('')}</ol>
      <div class="walk-tool-row">${this.button('copyIssues', 'i-copy', t('Copiar a lista'))}${this.button('clearIssues', 'i-trash', t('Limpar a lista'))}${this.button('close', 'i-x', t('Fechar'), t('A câmera volta para o jogador'))}</div>`;
  }

  // A click in the bar or in its panel (true: it was for this)
  click(e) {
    const { w } = this, b = e.target.closest('button');
    if (!b) return false;
    if (b.dataset.issue) { this.issue(b.dataset.issue, +b.dataset.n); return true; }
    const act = b.dataset.tool;
    if (!act) return false;
    if (act.startsWith('tab-')) { this.tab = act.slice(4); store.set('walkGoTab', this.tab); this.fill(); return true; }
    switch (act) {
      case 'place': this.goPlace(this.tab, +b.dataset.i); break;
      case 'start': this.goStart(); break;
      case 'map': openGotoMap(({ x, y, z = null }) => { if (!w.gone) this.goTo({ x, y, z, feet: z !== null }); }); break;
      case 'time': this.setTime(b.dataset.time); this.fill(); break;
      case 'disarm': w.hud.guns.clear(); w.hud.gun = 0; this.fillGuns(); break;
      case 'hold': if (w.hud.guns.has(+b.dataset.gun)) w.hud.gun = +b.dataset.gun; this.fillGuns(); break;
      case 'drop': w.hud.guns.delete(+b.dataset.gun); if (w.hud.gun === +b.dataset.gun) w.hud.gun = 0; this.fillGuns(); break;
      case 'heal': w.hud.heal(0); break;
      case 'armour': w.hud.setArmour(100); break;
      case 'stars': w.hud.wanted('set', 0); break;
      case 'repair': if (w.cars.on) w.live.carFx.repair(w.cars.on); break;
      case 'flip': this.flip(); break;
      case 'rate': this.rate = +b.dataset.rate; this.fill(); break;
      case 'copy': { const k = w.walker, deg = ((k.heading * 180 / Math.PI) % 360 + 360) % 360, s = `${fmt(k.x, 4)}, ${fmt(k.y, 4)}, ${fmt(k.z + 1, 4)}, ${fmt(deg, 2)}`; copyText(s).then(() => toast(t('Posição copiada: {0}', s), 'ok')); break; }
      case 'copyIssues': copyText(issuesText(w.issues)).then(() => toast(t('Lista copiada'), 'ok')); break;
      case 'clearIssues': w.issues.length = 0; w.ghosts.clear(); this.show(''); break;
      case 'close': this.show(''); break;
    }
    return true;
  }
  submit(e) {
    if (e.target.dataset.toolForm !== 'coords') return;
    e.preventDefault();
    const text = e.target.querySelector('input').value, c = parseCoords(text);
    if (!c) { toast(t('Digite pelo menos x e y, por exemplo 2495.3, -1687.4, 13.5'), 'warn'); return; }
    store.set('lastGoto', text);
    e.target.querySelector('input').blur();
    // (a coordinate of a script is the middle of the player)
    this.goTo({ x: c.x, y: c.y, z: c.z === null || c.z === undefined ? null : c.z - 1, feet: true, interior: c.interior > 0 ? c.interior : null });
  }
  input(e) { if ('toolFind' in e.target.dataset) { this.query = e.target.value; this.fillPlaces(); } }
  // true when what changed was of the panel
  change(e) {
    const { w } = this, el = e.target, d = el.dataset;
    if (!el.closest('.walk-opts-box')) return false;
    if ('toolFind' in d || 'toolCoords' in d) return true;
    if ('toolTime' in d) { if (el.value) this.setTime(el.value); return true; }
    if ('toolWeather' in d) this.setEnvKeep(null, +el.value);
    else if (d.walkOpt === 'clock') this.runClock(el.checked);
    else if (d.walkOpt === 'walkSound') { setSoundLevel(el.value); el.nextElementSibling.textContent = `${soundLevel()}%`; }
    else if (d.walkOpt) { store.set(d.walkOpt, el.checked); if (d.walkOpt === 'walkMouse' && !el.checked) w.mouse.release(); w.drawn = ''; }
    else if ('toolGun' in d) this.takeGun(+el.value);
    else if ('toolAmmo' in d) { if (w.hud.guns.has(w.hud.gun)) w.hud.guns.set(w.hud.gun, this.ammoAsked()); } else w.scr.input(e);
    el.blur();
    this.render();
    return true;
  }
  // The weapon chosen in the list goes to his hands at once, with the ammo of the box below it
  takeGun(id) { const { hud } = this.w; if (!id) hud.gun = 0; else if (hud.guns.has(id)) hud.gun = id; else hud.give(id, this.ammoAsked()); }
  ammoAsked() { return Math.max(1, Math.min(9999, +this.w.optsBox.querySelector('[data-tool-ammo]')?.value || 500)); }
  setTime(time) { this.setEnvKeep(time, null); }
  runClock(on) {
    const [h, m] = (document.getElementById('viewTime')?.value || '12:00').split(':').map(Number), c = app.clock;
    if (on === !!c) return;
    if (on) { this.setEnvKeep(null, null); app.clock = { hour: h | 0, minute: m | 0, part: 0 }; } else {
      const now = `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
      app.clock = null;
      this.setEnvKeep(now, null);
    }
    app.applyEnv();
  }
  letMouse() { this.w.mouse?.release(); }

  dispose() {
    this.endLook(); hideMark();
    if (this.free) { app.vp.fly.still(); app.vp.fly.keys.clear(); this.free = false; }
    this.trip = null;
  }
}
