// SPDX-License-Identifier: MPL-2.0
// The preview of a race: the camera, or a vehicle of the game with a camera that follows it, runs the way of the race from the place of
// the first vehicle on the starting grid, through the middle of every point. The bar of the preview stops it and picks the camera and the
// speed.
import * as THREE from 'three';
import { app, $, esc, toast, store } from './common.js';
import { t, uiLocale } from './i18n.js';
import { pointAir, raceGrid } from '../world/checkpoints.js';
import { streetRoute } from '../editor/npcRoute.js';
import { measure, trimPath, surfaceZ as groundUnder, waterLevel } from '../editor/raceAuto.js';

// the vehicle of the preview when the race gives none: Infernus, Stuntplane, Squalo
const PREVIEW_CAR = { land: 411, air: 513, sea: 446 };
const loopOf = (race, pts) => race.mode === 'circuit' && pts.length > 2;
const onLand = (race) => race.category !== 'air' && race.category !== 'sea';
let previewing = null; // stop function of the preview
let ctx = null; // { busy(), setBusy(v), render(), reopen(uid) }: the race window

// ---------------------------------------------------------------------------  the way
// The way the preview goes, as a line of points (`raw`: the middle of the way, `line`: the smooth line the preview runs, 1 m between its
// points): from behind the start, in line with the way out of it (as far back as the first row of the starting grid, so the vehicle
// goes straight on from there), then through the middle of every point of the race (in a circuit, back
// to the start). On land, between two points, along the middle of the road (the street nodes; straight where a point is off the streets or
// the streets go a long way round); in the air and on the water, straight from one point to the next. The line turns only within a few
// meters of each corner and passes through the corner itself. The last one is kept: the same points give the same way.
let wayCache = null;
export async function previewWay(race, pts) {
  const loop = loopOf(race, pts);
  const grid = race.gridCount > 0 ? raceGrid(race, pts, groundUnder)[0] : null;
  const key = JSON.stringify([race.category, loop, grid && [grid.x, grid.y, grid.z], pts.map(p => [p.x, p.y, p.z, pointAir(p)])]);
  if (wayCache?.key === key) return { raw: wayCache.raw.map(q => q.clone()), line: wayCache.line.map(q => q.clone()) };
  const raw = [];
  const add = (q) => {
    const last = raw[raw.length - 1];
    if (!last || Math.hypot(q.x - last.x, q.y - last.y, q.z - last.z) > 0.5) raw.push(new THREE.Vector3(q.x, q.y, q.z));
  };
  const legs = (loop ? pts : pts.slice(0, -1)).map((p, i) => [p, pts[(i + 1) % pts.length]]);
  for (const [a, b] of legs) {
    let leg = null;
    const direct = Math.hypot(b.x - a.x, b.y - a.y);
    if (onLand(race) && !pointAir(a) && !pointAir(b) && direct > 3) {
      const path = await streetRoute(a, b, true).catch(() => null);
      const cut = path && trimPath(path.map(q => ({ x: q.x, y: q.y, z: q.z - 1 })), a, b);
      if (cut && cut.off.from < 12 && cut.off.to < 12 && measure(cut.pts).len < direct * 3 + 60) leg = [a, ...cut.pts.slice(1, -1), b];
    }
    for (const q of leg || [a, b]) add(q);
  }
  // the place it starts from: behind the start, on the line of the first 6 m of the way (on the ground or the water there), so the
  // vehicle goes straight into the way
  if (grid && raw.length > 1) {
    const s0 = raw[0];
    let ahead = raw[raw.length - 1], run = 0;
    for (let i = 1; i < raw.length; i++) {
      const l = Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y);
      if (run + l >= 6) { const f = (6 - run) / l; ahead = { x: raw[i - 1].x + (raw[i].x - raw[i - 1].x) * f, y: raw[i - 1].y + (raw[i].y - raw[i - 1].y) * f }; break; }
      run += l;
    }
    let fx = ahead.x - s0.x, fy = ahead.y - s0.y;
    const l = Math.hypot(fx, fy) || 1;
    fx /= l; fy /= l;
    const back = Math.max(4, -((grid.x - s0.x) * fx + (grid.y - s0.y) * fy));
    const from = { x: s0.x - fx * back, y: s0.y - fy * back, z: grid.z };
    if (race.category === 'sea') from.z = waterLevel(from.x, from.y) ?? s0.z;
    else { const g = groundUnder(from.x, from.y, Math.max(grid.z, s0.z) + 3); if (g !== null && Math.abs(g - grid.z) < 6) from.z = g; }
    raw.unshift(new THREE.Vector3(from.x, from.y, from.z));
  }
  const line = smoothLine(raw, race.category === 'air' ? 15 : race.category === 'sea' ? 8 : 3);
  if (race.category === 'sea') for (const q of line) q.z = Math.max(q.z, waterLevel(q.x, q.y) ?? 0);
  wayCache = { key, raw: raw.map(q => q.clone()), line: line.map(q => q.clone()) };
  return { raw, line };
}

// A line through the corners of `p` that turns only within `r` meters of each corner (a curve through the corner itself), with a point
// every meter
function smoothLine(p, r) {
  if (p.length < 3) {
    if (p.length < 2) return p;
    const n = Math.max(1, Math.ceil(p[0].distanceTo(p[1])));
    return Array.from({ length: n + 1 }, (_, i) => p[0].clone().lerp(p[1], i / n));
  }
  const dense = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], len = a.distanceTo(b), k = Math.min(r, len * 0.3);
    if (k > 0.2 && len > 2 * k + 0.5) dense.push(a.clone().lerp(b, k / len), a.clone().lerp(b, 1 - k / len));
    dense.push(b);
  }
  const curve = new THREE.CatmullRomCurve3(dense, false, 'centripetal', 0.5);
  curve.arcLengthDivisions = Math.max(200, dense.length * 24);
  return curve.getSpacedPoints(Math.max(16, Math.ceil(curve.getLength())));
}

// A line measured along its length: at(d) the point d meters along it, dir(d) the way it goes there
function track(line) {
  const m = measure(line), len = m.len;
  const at = (d) => { const q = m.at(d); return new THREE.Vector3(q.x, q.y, q.z); };
  const dir = (d) => {
    const v = at(Math.min(len, d + 2)).sub(at(Math.max(0, d - 2)));
    return v.lengthSq() < 1e-6 ? new THREE.Vector3(0, 1, 0) : v.normalize();
  };
  return { len, at, dir };
}

// Nothing of the map between a and b (the items of the project and the markers do not count)
const sight = new THREE.Raycaster();
function clearView(a, b) {
  const dir = b.clone().sub(a), dist = dir.length();
  if (dist < 2) return true;
  sight.set(a, dir.divideScalar(dist));
  sight.far = dist - 1.5;
  sight.camera = app.vp.camera;
  return !sight.intersectObjects(app.editor.pickTargets(), true).some(h => {
    const u = h.object.userData || {};
    return !h.object.isSprite && !u.noPick && !u.uid && !u.kind && !u.isLabel && !u.isPickup && !u.isCheckpoint && !u.isMapIcon;
  });
}

const angleTo = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// ---------------------------------------------------------------------------  the bar
// The cameras of the vehicle preview (the one in use is kept)
const CAMS = [['chase', 'Atrás'], ['hood', 'Capô'], ['side', 'Lateral'], ['top', 'De cima'], ['cinema', 'Cinema']];
let camMode = null;
const camNow = () => (camMode ??= CAMS.some(c => c[0] === store.get('raceCam')) ? store.get('raceCam') : 'chase');

// The speed of the preview: times the speed it picks by itself (the one in use is kept)
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
let speedIdx = null;
const speedNow = () => SPEEDS[speedIdx ??= Math.max(0, SPEEDS.indexOf(store.get('racePreviewSpeed', 1)))] ?? 1;
function changeSpeed(dir) {
  speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speedNow()) + dir));
  store.set('racePreviewSpeed', SPEEDS[speedIdx]);
}

// The bar of a running preview: the cameras (vehicle preview), the speed and a button that stops it. Gives { hide(), show(m/s) }.
function previewBar(cams, stop) {
  let bar = $('#racePreviewBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'racePreviewBar';
    bar.className = 'door-bar race-preview-bar';
    $('#viewport').appendChild(bar);
  }
  let shown = -1;
  const num = (v, d) => v.toLocaleString(uiLocale(), { maximumFractionDigits: d });
  const speedText = (ms) => t('{0}× · {1} km/h', num(speedNow(), 2), num(Math.round(ms * 3.6), 0));
  const paint = () => {
    const cur = camNow(), sp = speedNow();
    bar.innerHTML = (cams ? `<span>${esc(t('Câmera'))}</span>` + CAMS.map(([k, label]) =>
      `<button type="button" class="btn small${k === cur ? ' active' : ''}" data-cam="${k}" aria-pressed="${k === cur}">${esc(t(label))}</button>`).join('') : '')
      + `<span class="race-preview-speed"><span>${esc(t('Velocidade'))}</span>`
      + `<button type="button" class="btn small" data-speed="-1" title="${esc(t('Mais devagar (tecla -)'))}" aria-label="${esc(t('Mais devagar (tecla -)'))}"${sp === SPEEDS[0] ? ' disabled' : ''}>−</button>`
      + `<output>${esc(speedText(Math.max(0, shown)))}</output>`
      + `<button type="button" class="btn small" data-speed="1" title="${esc(t('Mais rápido (tecla +)'))}" aria-label="${esc(t('Mais rápido (tecla +)'))}"${sp === SPEEDS[SPEEDS.length - 1] ? ' disabled' : ''}>+</button></span>`
      + `<button type="button" class="btn small" data-stop><svg><use href="#i-stop"/></svg>${esc(t('Parar a prévia'))}</button>`;
  };
  bar.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.cam) { camMode = b.dataset.cam; store.set('raceCam', camMode); paint(); }
    else if (b.dataset.speed) { changeSpeed(+b.dataset.speed); paint(); }
    else stop();
  };
  paint();
  bar.hidden = false;
  return {
    hide: () => { bar.hidden = true; bar.onclick = null; },
    repaint: paint,
    // the speed it goes now (m/s, the speed picked included), a few times a second
    show: (ms) => {
      const out = bar.querySelector('output');
      if (!out || Math.abs(ms - shown) < 0.5) return;
      shown = ms;
      out.textContent = speedText(ms);
    },
  };
}

// ---------------------------------------------------------------------------  running
// Runs a preview: each frame gets the distance along the way; Esc, a click on the map, the stop button or the end stops it, and the
// window opens again on the race. speed: meters per second, or a function of the distance (times the speed picked on the bar; + and -
// change it).
function runPreview(race, total, step, done = () => {}, { speed, cams = false } = {}) {
  const dlg = $('#dlgRaces');
  if (dlg.open) dlg.close();
  const cam = app.vp.camera, back = cam.position.clone(), look = new THREE.Vector3(0, 0, -10).applyQuaternion(cam.quaternion).add(cam.position);
  const speedAt = typeof speed === 'function' ? speed : () => speed;
  let dist = 0, last = performance.now(), raf = 0, live = true, bar = null, told = 0;
  const stop = (reopen = true) => {
    if (!live) return;
    live = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onClick, true);
    bar?.hide();
    previewing = null;
    done();
    cam.position.copy(back);
    app.vp.fly.lookAt(look);
    app.editor.streamer?.invalidate?.();
    app.vp.requestRender?.();
    if (reopen) ctx.reopen(race.uid);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); stop(); return; }
    const dir = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' ? 1 : e.key === '-' || e.code === 'NumpadSubtract' ? -1 : 0;
    if (dir && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
      e.stopPropagation(); e.preventDefault();
      changeSpeed(dir);
      bar?.repaint();
    }
  };
  const onClick = (e) => { if (!e.target.closest?.('#racePreviewBar')) stop(); };
  const frame = (now) => {
    if (!live) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    const v = speedAt(dist) * speedNow();
    dist += v * dt;
    last = now;
    step(Math.min(dist, total), dt);
    if (now - told > 250) { told = now; bar?.show(v); }
    app.editor.streamer?.invalidate?.();
    app.vp.requestRender?.();
    if (dist >= total) { stop(); toast(t('Fim da prévia'), 'info', 1500); return; }
    raf = requestAnimationFrame(frame);
  };
  window.addEventListener('keydown', onKey, true);
  setTimeout(() => { if (live) window.addEventListener('pointerdown', onClick, true); }, 300);
  previewing = stop;
  bar = previewBar(cams, () => stop());
  toast(t('Prévia da corrida: Esc ou um clique para parar'), 'info', 3000);
  raf = requestAnimationFrame(frame);
}

// The way of the preview, worked out before it starts (the streets take a moment): null when it cannot run
async function prepare(race, pts) {
  if (ctx.busy()) return null;
  stopPreview();
  if (pts.length < 2) return null;
  ctx.setBusy(true);
  ctx.render();
  const slow = onLand(race) ? setTimeout(() => toast(t('Procurando o caminho pelas ruas'), 'info', 2500), 400) : 0;
  try {
    const { line } = await previewWay(race, pts);
    const tr = track(line);
    return tr.len >= 1 ? tr : null;
  } finally { clearTimeout(slow); ctx.setBusy(false); if ($('#dlgRaces').open) ctx.render(); }
}

// The camera runs the way 5 m above it (2 m in an air race), looking ahead
export async function cameraPreview(race, pts, hooks) {
  ctx = hooks;
  const tr = await prepare(race, pts);
  if (!tr) return;
  const lift = new THREE.Vector3(0, 0, race.category === 'air' ? 2 : 5);
  runPreview(race, tr.len, (d) => {
    const pos = tr.at(d).add(lift), ahead = tr.at(Math.min(tr.len, d + 30)).add(lift);
    if (ahead.distanceToSquared(pos) < 0.01) ahead.add(tr.dir(d));
    app.vp.camera.position.copy(pos);
    app.vp.fly.lookAt(ahead);
  }, undefined, { speed: Math.max(25, Math.min(80, tr.len / 30)) });
}

// Where the four wheels of the model touch the ground, in its own place (x to the right, y ahead): from its wheels when it has them,
// else near the corners of its box
function wheelsOf(m, box) {
  m.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(m.matrixWorld).invert();
  const found = ['wheel_lf_dummy', 'wheel_rf_dummy', 'wheel_lb_dummy', 'wheel_rb_dummy'].map(n => m.getObjectByName(n))
    .map(o => o && new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv));
  const size = box.getSize(new THREE.Vector3());
  if (found.every(Boolean) && found[0].y - found[2].y > 0.5 && found[1].x - found[0].x > 0.3) return found.map(v => new THREE.Vector3(v.x, v.y, box.min.z));
  const x = size.x * 0.4, yf = box.max.y - size.y * 0.2, yr = box.min.y + size.y * 0.2;
  return [[-x, yf], [x, yf], [-x, yr], [x, yr]].map(([wx, wy]) => new THREE.Vector3(wx, wy, box.min.z));
}

// A vehicle of the game (the one of the race, or one of its category) runs the way: on the ground with its wheels on it (tilting with the
// ground under them), a boat on the water and a plane in the air, banking into the turns. It slows down for the turns. It is not an item
// of the project: it cannot be selected and it is not saved. The camera can follow it from behind, from the hood, from the side, from
// above or from spots along the way (cinema).
export async function vehiclePreview(race, pts, hooks) {
  ctx = hooks;
  const model = race.gridModel || PREVIEW_CAR[race.category] || PREVIEW_CAR.land;
  const models = app.editor.models;
  const [tr] = await Promise.all([prepare(race, pts), models.getModel(model).catch(() => null)]);
  if (!tr) return;
  const m = models.instantiate(model);
  if (!m) { toast(t('Não deu para carregar o veículo: a prévia vai com a câmera.'), 'warn'); cameraPreview(race, pts, hooks); return; }
  app.editor.applyVehicleVisuals?.(m, { model, color1: 3, color2: 1 });
  const box = new THREE.Box3().setFromObject(m);
  const air = race.category === 'air', sea = race.category === 'sea';
  const size = box.getSize(new THREE.Vector3());
  const wheels = wheelsOf(m, box);
  const car = new THREE.Group();
  car.name = 'racePreviewCar';
  car.add(m);
  car.traverse(o => { o.userData.noPick = true; });
  app.vp.scene.add(car);
  const up = new THREE.Vector3(0, 0, 1);
  const base = Math.max(22, Math.min(45, tr.len / 40));
  // slower into a turn: by how much the way turns in the next 20 m
  const speed = (d) => {
    const a = tr.dir(d), b = tr.dir(Math.min(tr.len, d + 20));
    return base * Math.max(0.4, 1 - Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y))) / 1.6);
  };
  let yaw = null, pitch = 0, roll = 0, spot = null, side = 1, eye = null, aim = null, ground = null;
  const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'ZXY'), w = new THREE.Vector3();
  runPreview(race, tr.len, (d, dt) => {
    const pos = tr.at(d), dir = tr.dir(d);
    // the way it faces turns smoothly
    const yawWant = Math.atan2(-dir.x, dir.y);
    yaw = yaw === null ? yawWant : yaw + angleTo(yawWant, yaw) * Math.min(1, dt * 10);
    const fwd = new THREE.Vector3(-Math.sin(yaw), Math.cos(yaw), 0), right = new THREE.Vector3(Math.cos(yaw), Math.sin(yaw), 0);
    let z;
    if (air) {
      // in the air on the way, nose along it, banking into the turns
      const ahead = tr.dir(Math.min(tr.len, d + 25));
      pitch += (Math.atan2(dir.z, Math.hypot(dir.x, dir.y)) - pitch) * Math.min(1, dt * 6);
      roll += (Math.max(-0.9, Math.min(0.9, -angleTo(Math.atan2(-ahead.x, ahead.y), yawWant) * 1.4)) - roll) * Math.min(1, dt * 3);
      z = pos.z;
    } else if (sea) {
      // on the water, partly in it
      pitch = 0; roll = 0;
      z = (waterLevel(pos.x, pos.y) ?? Math.max(pos.z, 0)) - box.min.z * 0.55;
    } else {
      // on the ground: the ground under each wheel (one far off the others counts as the others), the vehicle tilted with it and
      // as high as puts its wheels on it
      const ref = ground ?? pos.z;
      // the ground under each wheel where the tilt `qq` puts it
      const under = (qq) => {
        const gs = wheels.map(wh => {
          w.copy(wh).applyQuaternion(qq);
          const g = groundUnder(pos.x + w.x, pos.y + w.y, ref + 2.5);
          return g !== null && Math.abs(g - ref) < 6 ? g : null;
        });
        const known = gs.filter(v => v !== null).sort((a, b) => a - b);
        const mid = known.length ? (known[(known.length - 1) >> 1] + known[known.length >> 1]) / 2 : pos.z;
        return { mid, g: gs.map(v => (v === null || Math.abs(v - mid) > 1.5 ? mid : v)) };
      };
      e.set(pitch, roll, yaw);
      q.setFromEuler(e);
      let { g, mid } = under(q);
      const yf = (wheels[0].y + wheels[1].y) / 2, yr = (wheels[2].y + wheels[3].y) / 2, xl = (wheels[0].x + wheels[2].x) / 2, xr = (wheels[1].x + wheels[3].x) / 2;
      const pitchWant = Math.atan2((g[0] + g[1]) / 2 - (g[2] + g[3]) / 2, yf - yr);
      const rollWant = -Math.atan2((g[1] + g[3]) / 2 - (g[0] + g[2]) / 2, xr - xl);
      pitch += (pitchWant - pitch) * Math.min(1, dt * 30);
      roll += (rollWant - roll) * Math.min(1, dt * 30);
      e.set(pitch, roll, yaw);
      q.setFromEuler(e);
      ({ g, mid } = under(q));
      // each wheel as high above the place of the vehicle as the tilt puts it: the place goes where the wheels sit on the ground on average,
      // never with a wheel in it
      const lifts = wheels.map((wh, i) => g[i] - w.copy(wh).applyQuaternion(q).z);
      z = Math.max(lifts.reduce((s, v) => s + v, 0) / 4, Math.max(...lifts) - 0.03);
      ground = mid;
    }
    car.position.set(pos.x, pos.y, z);
    car.rotation.set(pitch, roll, yaw, 'ZXY');
    car.updateMatrixWorld(true);
    // the camera
    const mode = camNow();
    let wantEye, wantAim, rigid = false;
    if (mode === 'hood') {
      wantEye = car.localToWorld(new THREE.Vector3(0, box.max.y * 0.2, box.max.z + 0.35));
      wantAim = car.localToWorld(new THREE.Vector3(0, 40, box.max.z * 0.6));
      rigid = true;
    } else if (mode === 'side') {
      wantEye = car.position.clone().addScaledVector(right, Math.max(7, size.y * 1.5)).addScaledVector(up, 1.5);
      wantAim = car.position.clone();
    } else if (mode === 'top') {
      wantEye = car.position.clone().addScaledVector(fwd, -4).addScaledVector(up, 45);
      wantAim = car.position.clone();
    } else if (mode === 'cinema') {
      // a spot beside the way ahead; once the vehicle has gone by and is far, the next one
      const gone = spot && spot.clone().sub(car.position).dot(fwd) < 0 && spot.distanceTo(car.position) > 35;
      if (!spot || gone || spot.distanceTo(car.position) > 90) {
        // beside the way (the other side from the last spot first), a little higher when something is in the way
        side = -side;
        const s = Math.min(tr.len, d + 45), at = tr.at(s), sd = tr.dir(s), aim2 = at.clone().addScaledVector(up, 1);
        const spots = [[9, 2.5, side], [9, 2.5, -side], [6, 2.5, side], [6, 2.5, -side], [9, 8, side], [9, 8, -side], [4, 14, side]].map(([off, high, sg]) => {
          const c = at.clone().add(new THREE.Vector3(sd.y, -sd.x, 0).multiplyScalar(off * sg));
          const gz = air ? null : groundUnder(c.x, c.y, c.z + 6);
          c.z = (gz !== null && Math.abs(gz - at.z) < 10 ? gz : at.z) + (air ? 6 : high);
          return c;
        });
        spot = spots.find(c => clearView(c, aim2) && clearView(c, car.position)) || spots[0];
        eye = null;
      }
      wantEye = spot.clone();
      wantAim = car.position.clone();
    } else {
      wantEye = car.position.clone().addScaledVector(fwd, -Math.max(10, size.y * 2.2)).addScaledVector(up, Math.max(3.5, size.z * 2));
      wantAim = car.position.clone().addScaledVector(fwd, 6).addScaledVector(up, 1);
    }
    if (rigid || !eye || mode === 'cinema') eye = wantEye; else eye.lerp(wantEye, Math.min(1, dt * 4));
    if (rigid || !aim) aim = wantAim; else aim.lerp(wantAim, Math.min(1, dt * 8));
    app.vp.camera.position.copy(eye);
    app.vp.fly.lookAt(aim);
  }, () => { app.vp.scene.remove(car); }, { speed, cams: true });
}

export function stopPreview(reopen = false) { previewing?.(reopen); }
