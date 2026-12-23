// SPDX-License-Identifier: MPL-2.0
// The Game zones tab of the Areas tool (Singleplayer, Create > Game > Areas): the zones the game reads from its files on the map (names of the
// neighbourhoods and cities, effects, background sound, light), each kind shown or hidden in the bar, the zone under the mouse lit with its name
// and the name the game shows there; a click chooses a zone and the right panel edits it. New zones are drawn on the map. What the project
// changes goes to its mod (ui/gameZoneMod.js); the files of the game stay as they are.
import * as THREE from 'three';
import { app, $, esc, fmt, store, toast, showConfirm } from './common.js';
import { t } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { renderInspector } from './inspector.js';
import { zonesBase, zonesBaseNow, zonesNow, projectZones, changeZones, lightZones, lightZonesAgain } from './gameZoneState.js';
import { GameZoneOverlay, KIND_COLORS, POP_COLORS, outlineOf, middleOf, heightsOf } from '../editor/gameZoneView.js';
import { setZone, addZone, removeZone, restoreZone, nameOf, setText, navAt, freeLabel, popOf, gamePop, setPop, resetPop, zoneCounts, goneZones, zonesCount,
  knownEffects, otherBits } from '../editor/gameZones.js';
import { EFFECTS, POP_TYPES, GANGS, GAME_LANGS, LIMITS, TUNNEL_BITS, lightRow, inCull, boxOf } from '../formats/gameZones.js';
import { openSkyAt } from './skyPanel.js';
import { openWorldTab } from './worldDialog.js';
import { openPopCycle, closePopCycle } from './popCycleDialog.js';
import { modTag } from './singleplayer.js';
import { gameZoneImportHtml, bindGameZoneImport } from './gameZoneImport.js';

// ------------------------------------------------------------------------------------------------ words
export const KIND_NAMES = { zone: () => t('Nomes'), cull: () => t('Efeitos'), auzo: () => t('Som ambiente'), tcyc: () => t('Luz') };
const KIND_ONE = { zone: () => t('Zona de nome'), cull: () => t('Zona de efeito'), auzo: () => t('Zona de som'), tcyc: () => t('Zona de luz') };
export const EFFECT_NAMES = {
  closeCam: () => t('Câmera mais perto'), stairsCam: () => t('Câmera de escada'), firstPerson: () => t('Câmera em primeira pessoa'), noRain: () => t('Sem chuva'),
  noPolice: () => t('Sem polícia'), loadCollision: () => t('Carregar a colisão'), tunnelTransition: () => t('Passagem de túnel'), policeAbandon: () => t('A polícia larga os carros'),
  roomAudio: () => t('Som de cômodo'), fewerPeds: () => t('Menos pedestres'), tunnel: () => t('Túnel'), military: () => t('Zona militar (4 estrelas)'),
  airResistance: () => t('Resistência do ar maior'), fewerCars: () => t('Menos carros'),
};
export const POP_NAMES = [() => t('Comércio'), () => t('Deserto'), () => t('Diversão'), () => t('Campo'), () => t('Bairro rico'), () => t('Bairro médio'),
  () => t('Bairro pobre'), () => t('Área de gangue'), () => t('Praia'), () => t('Compras'), () => t('Parque'), () => t('Indústria'), () => t('Diversão movimentada'),
  () => t('Compras movimentadas'), () => t('Compras de luxo'), () => t('Bairro rico isolado'), () => t('Aeroporto'), () => t('Clube de golfe'),
  () => t('Fábrica fora da cidade'), () => t('Pista do aeroporto')];
const LANG_NAMES = { en: 'English', fr: 'Français', de: 'Deutsch', it: 'Italiano', es: 'Español' };
const LIMIT_NAMES = { nav: () => t('Zonas de nome'), info: () => t('Nomes de zona diferentes'), attr: () => t('Zonas de efeito'), tunnel: () => t('Zonas de túnel'),
  mirror: () => t('Zonas de espelho'), tcyc: () => t('Zonas de luz'), audioBox: () => t('Zonas de som (caixas)'), audioSphere: () => t('Zonas de som (esferas)') };

// ------------------------------------------------------------------------------------------------ state
let open = false, overlay = null, chosen = null, hover = null, drawKind = null, drag = null, ownHook = null, prevHook = null;
let search = '', lastBuild = '', heightTimer = 0, moveFrame = 0, lastMove = null;
const show = { zone: true, cull: false, auzo: false, tcyc: false, pop: false };
const heights = new Map();
const opts = { kind: 'zone' };
const r2 = (v) => Math.round(v * 100) / 100;
const sp = () => app.project?.mode === 'sp';

const shownKind = (e) => (e.kind === 'zone' ? (e.type === 0 || e.type === 1) && show.zone : e.kind === 'cull' ? !e.mirror && show.cull : show[e.kind]);
const visible = () => zonesNow().filter(shownKind);
const findZone = (id) => zonesNow().find(e => e.id === id) || null;

// The height a zone is drawn at: the ground in its middle (read once the map has it), inside the heights of the zone
function zOf(e) {
  const [mx, my] = middleOf(e), [lo, hi] = heightsOf(e), k = `${Math.round(mx)},${Math.round(my)}`;
  const g = heights.get(k);
  const z = g ?? (e.kind === 'cull' ? e.cz : 0);
  return Math.max(lo, Math.min(hi, z)) + 0.6;
}
const noGround = new Set(), lookedAt = new THREE.Vector3(Infinity, 0, 0);
function sampleHeights(list) {
  const todo = list.map(e => { const [mx, my] = middleOf(e); return [`${Math.round(mx)},${Math.round(my)}`, mx, my]; }).filter(([k]) => !heights.has(k) && !noGround.has(k));
  const cam = app.vp.camera.position;
  // (over the sea, or where the map is not loaded, there is none: looked for again when the camera is somewhere else)
  if (cam.distanceTo(lookedAt) > 60) { lookedAt.copy(cam); if (noGround.size) { noGround.clear(); return false; } }
  if (!todo.length) return false;
  todo.sort((a, b) => Math.hypot(a[1] - cam.x, a[2] - cam.y) - Math.hypot(b[1] - cam.x, b[2] - cam.y));
  let found = 0;
  for (const [k, x, y] of todo.slice(0, 60)) { const z = app.editor.getSurfaceZAt(x, y); if (z != null) { heights.set(k, z); found++; } else noGround.add(k); }
  return found > 0;
}

// ------------------------------------------------------------------------------------------------ the map
const colorOf = (e) => {
  if (e.kind === 'zone' && show.pop) return POP_COLORS[popOf(zonesBaseNow(), projectZones(), e.name).type] ?? KIND_COLORS.zone;
  return KIND_COLORS[e.kind];
};
export function drawZones(force = false) {
  if (!overlay) return;
  overlay.show(open);
  if (!open) return;
  const list = visible(), key = `${JSON.stringify(show)}#${zonesNow().length}#${JSON.stringify(projectZones() || {})}#${heights.size}`;
  if (force || key !== lastBuild) {
    lastBuild = key;
    overlay.build(list, colorOf, zOf, { fill: show.pop ? 0.16 : 0.05 });
  }
  lightUp();
  app.vp.requestRender?.();
}
function lightUp() {
  if (!overlay) return;
  const b = zonesBaseNow(), z = projectZones(), list = [];
  const label = (e) => {
    if (e.kind === 'zone') return [nameOf(b, z, e.label) || e.label, `${e.name} · ${POP_NAMES[popOf(b, z, e.name).type]?.() || ''}`];
    if (e.kind === 'cull') return [effectsText(e.flags) || t('Sem efeito'), KIND_ONE.cull()];
    if (e.kind === 'auzo') return [e.name, `${KIND_ONE.auzo()} · ${t('som {0}', e.sound)}`];
    return [KIND_ONE.tcyc(), lightText(e.extra)];
  };
  const c = chosen && findZone(chosen);
  if (c) { const [n, s] = label(c); list.push({ zone: c, color: 0xffffff, z: zOf(c), name: n, sub: s, strong: true }); }
  const h = hover && hover.id !== chosen && findZone(hover.id);
  if (h) { const [n, s] = label(h); list.push({ zone: h, color: colorOf(h), z: zOf(h), name: n, sub: s }); }
  overlay.light(list);
  app.vp.requestRender?.();
}
const effectsText = (flags) => EFFECTS.filter(f => flags & f.bit).map(f => EFFECT_NAMES[f.key]()).join(', ');
const lightText = (extra) => { const { weather, hour } = lightRow(extra); return t('clima {0}, horário {1}', weather, hour + 1); };

// The zones at a place of the map, of the kinds shown, the smallest first
function zonesAt(x, y, z) {
  const out = [];
  for (const e of visible()) {
    const [lo, hi] = heightsOf(e);
    if (e.kind === 'cull') { if (!inCull(e, x, y)) continue; }
    else if (e.kind === 'auzo' && e.sphere) { if (Math.hypot(x - e.x, y - e.y) > e.r) continue; }
    else { const bx = boxOf(e); if (x < bx.x1 || x > bx.x2 || y < bx.y1 || y > bx.y2) continue; }
    const o = outlineOf(e);
    let area = 0;
    for (let i = 0; i < o.length; i++) { const [ax, ay] = o[i], [bx, by] = o[(i + 1) % o.length]; area += ax * by - bx * ay; }
    out.push({ e, area: Math.abs(area) / 2, inZ: z == null || (z >= lo - 2 && z <= hi + 2) });
  }
  return out.sort((a, b) => (b.inZ - a.inZ) || a.area - b.area).map(o => o.e);
}
function pointOf(e) {
  const s = app.editor.surfacePoint(e, null, true);
  if (s?.point) return s.point;
  const rc = new THREE.Raycaster(); rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const p = new THREE.Vector3();
  return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p) ? p : null;
}
// What the bar says of the place under the mouse: the zone lit, and the name the game shows there (the smallest navigation zone)
function sayPlace(p, list) {
  const el = $('#gzHint');
  if (!el) return;
  if (drawKind) { el.textContent = t('Arraste de um canto ao outro da nova zona no mapa (Esc cancela).'); return; }
  if (!p) { el.textContent = t('Passe o mouse sobre o mapa para ver as zonas; clique numa para editá-la.'); return; }
  const b = zonesBaseNow(), z = projectZones();
  const nav = navAt(zonesNow(), p.x, p.y, p.z);
  const name = nav ? nameOf(b, z, nav.label) || nav.label : t('San Andreas');
  const others = list.filter(e => e.kind === 'zone' && e !== nav).length;
  el.textContent = t('Aqui o jogo mostra: {0}', name) + (others ? ' · ' + t('outras zonas de nome aqui: {0} (vale a menor)', others) : '');
}

// ------------------------------------------------------------------------------------------------ the mouse
export function gzMove(e) {
  if (!open || e.target !== app.vp.renderer.domElement) return;
  if (drag) { dragTo(e); return; }
  if (e.buttons) return;
  lastMove = e;
  if (moveFrame) return;
  moveFrame = requestAnimationFrame(() => {
    moveFrame = 0;
    const p = pointOf(lastMove), list = p ? zonesAt(p.x, p.y, p.z) : [];
    const top = list[0] || null;
    if ((top?.id || null) !== (hover?.id || null)) { hover = top ? { id: top.id } : null; lightUp(); }
    app.vp.renderer.domElement.style.cursor = drawKind ? 'crosshair' : top ? 'pointer' : '';
    sayPlace(p, list);
  });
}
// Drawing a new zone: a drag from one corner to the other, at the height of the place clicked
export function gzDown(e) {
  if (!open || !drawKind || e.button !== 0) return false;
  const p = pointOf(e);
  if (!p) return true;
  drag = { kind: drawKind, x0: p.x, y0: p.y, z: p.z, x1: p.x, y1: p.y };
  return true;
}
function dragTo(e) {
  const rc = new THREE.Raycaster(); rc.setFromCamera(app.vp.ndc(e), app.vp.camera);
  const p = new THREE.Vector3();
  if (!rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -drag.z), p)) return;
  drag.x1 = p.x; drag.y1 = p.y;
  const d = draftOf(drag);
  overlay.light([{ zone: d, color: KIND_COLORS[d.kind], z: drag.z + 0.6, name: KIND_ONE[d.kind](), sub: `${fmt(Math.abs(drag.x1 - drag.x0), 0)} x ${fmt(Math.abs(drag.y1 - drag.y0), 0)} m` }]);
  app.vp.requestRender?.();
}
export function gzUp(e) {
  if (!drag) return false;
  const d = drag;
  drag = null;
  if (Math.abs(d.x1 - d.x0) < 2 || Math.abs(d.y1 - d.y0) < 2) { d.x1 = d.x0 + 40; d.y1 = d.y0 + 40; }
  createZone(draftOf(d), d.z);
  return true;
}
function draftOf(d) {
  const x1 = Math.round(Math.min(d.x0, d.x1)), x2 = Math.round(Math.max(d.x0, d.x1)), y1 = Math.round(Math.min(d.y0, d.y1)), y2 = Math.round(Math.max(d.y0, d.y1)), z = Math.round(d.z);
  if (d.kind === 'cull') return { kind: 'cull', cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, cz: z + 10, ax: (x2 - x1) / 2, ay: 0, bx: 0, by: (y2 - y1) / 2, z1: z - 5, z2: z + 30, flags: 0x0008 };
  if (d.kind === 'auzo') return { kind: 'auzo', name: 'zone', sound: 0, on: true, sphere: false, x1, y1, z1: z - 5, x2, y2, z2: z + 40 };
  if (d.kind === 'tcyc') return { kind: 'tcyc', x1, y1, z1: z - 10, x2, y2, z2: z + 60, farClip: 0, extra: 0, strength: 100, falloff: 100, lod: 1 };
  return { kind: 'zone', x1, y1, z1: Math.min(-50, z - 50), x2, y2, z2: Math.max(900, z + 200), type: 0, level: 0, name: '', label: '' };
}
export function gzKey(e) {
  if (!open || e.key !== 'Escape' || !(drawKind || drag)) return false;
  drag = null; setDraw(null); lightUp();
  return true;
}

function createZone(d, z) {
  const b = zonesBaseNow(), all = zonesNow(), counts = zoneCounts(all);
  const full = d.kind === 'zone' ? counts.nav >= LIMITS.nav || counts.info >= LIMITS.info : d.kind === 'cull' ? counts.attr >= LIMITS.attr
    : d.kind === 'tcyc' ? counts.tcyc >= LIMITS.tcyc : counts.audioBox >= LIMITS.audioBox;
  if (full) { toast(t('O jogo não tem lugar para mais uma zona desse tipo. Apague uma zona do jogo que não use para abrir lugar.'), 'warn', 7000); setDraw(null); lightUp(); return; }
  if (d.kind === 'zone') {
    const label = freeLabel(all, projectZones(), modTag(app.project).str);
    if (!label) { toast(t('Não há mais nomes livres para zonas novas.'), 'warn'); return; }
    const near = navAt(all, (d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2, z);
    Object.assign(d, { name: label, label, level: near?.level ?? 0 });
  }
  let id = null;
  changeZones((cur) => {
    let r = addZone(cur, d);
    id = r.uid;
    if (d.kind === 'zone') r = { z: setText(r.z, d.label, 'en', t('Nova zona')) };
    return r.z;
  }, t('Criar zona do jogo'));
  chosen = id;
  setDraw(null);
  drawZones(true);
  renderInspector();
}

function setDraw(kind) {
  drawKind = kind;
  const ed = app.editor;
  if (kind && open && ed.clickHook !== ownHook) {
    prevHook = ed.clickHook;
    const hook = ownHook = ed.clickHook = () => { if (open && drawKind && ownHook === hook) return true; if (ed.clickHook === hook) ed.clickHook = null; return false; };
  } else if (!kind && ownHook) {
    if (ed.clickHook === ownHook) ed.clickHook = prevHook;
    ownHook = prevHook = null;
  }
  for (const btn of document.querySelectorAll('[data-gz-draw]')) btn.setAttribute('aria-pressed', String(btn.dataset.gzDraw === kind));
  app.vp.renderer.domElement.style.cursor = kind ? 'crosshair' : '';
  sayPlace(null, []);
}

// ------------------------------------------------------------------------------------------------ the bar
export function gameZoneBarHtml() {
  const legend = show.pop ? `<div class="water-bar-row gz-legend" aria-label="${esc(t('Cores da população'))}">${POP_TYPES.map((_, i) => `<span class="gz-chip"><i style="background:#${POP_COLORS[i].toString(16).padStart(6, '0')}"></i>${esc(POP_NAMES[i]())}</span>`).join('')}</div>` : '';
  return `<div class="water-bar-row">
      ${['zone', 'cull', 'auzo', 'tcyc'].map(k => `<label class="check"><input type="checkbox" data-gz-show="${k}" ${show[k] ? 'checked' : ''}><i class="gz-swatch" style="background:#${KIND_COLORS[k].toString(16).padStart(6, '0')}"></i>${esc(KIND_NAMES[k]())}</label>`).join('')}
      <label class="check" title="${esc(t('Pinta cada zona de nome com a cor do tipo de população dela'))}"><input type="checkbox" data-gz-show="pop" ${show.pop ? 'checked' : ''}> ${esc(t('Cores da população'))}</label>
    </div>
    <div class="water-bar-row">
      <label class="field inline">${esc(t('Nova zona'))}<select id="gzKind">${['zone', 'cull', 'auzo', 'tcyc'].map(k => `<option value="${k}" ${opts.kind === k ? 'selected' : ''}>${esc(KIND_ONE[k]())}</option>`).join('')}</select></label>
      <button type="button" class="btn small" data-gz-draw="${opts.kind}" aria-pressed="${drawKind === opts.kind}"><svg><use href="#i-area-rect"/></svg>${esc(t('Desenhar'))}</button>
      <button type="button" class="btn small" data-gz-act="cycle"><svg><use href="#i-clock"/></svg>${esc(t('Movimento por tipo de zona'))}</button>
    </div>${legend}
    <div class="water-hint" id="gzHint" aria-live="polite"></div>`;
}
export function bindGameZoneBar(bar) {
  bar.querySelector('#gzKind')?.addEventListener('change', (e) => { opts.kind = e.target.value; store.set('gameZoneTool', { show, kind: opts.kind }); if (drawKind) setDraw(opts.kind); refreshBar(); });
  for (const c of bar.querySelectorAll('[data-gz-show]')) c.addEventListener('change', () => {
    show[c.dataset.gzShow] = c.checked;
    if (c.dataset.gzShow === 'zone' && !c.checked) show.pop = false;
    if (c.dataset.gzShow === 'pop' && c.checked) show.zone = true;
    store.set('gameZoneTool', { show, kind: opts.kind });
    hover = null; refreshBar(); drawZones(true);
  });
  bar.querySelector('[data-gz-draw]')?.addEventListener('click', (e) => { const k = e.currentTarget.dataset.gzDraw; setDraw(drawKind === k ? null : k); if (!show[k]) { show[k] = true; drawZones(true); refreshBar(); } });
  bar.querySelector('[data-gz-act="cycle"]')?.addEventListener('click', () => openPopCycle());
  sayPlace(null, []);
}
let refreshBar = () => {};
export function setGameZoneBarRefresher(fn) { refreshBar = fn; }

// ------------------------------------------------------------------------------------------------ opening and closing (the tab of the Areas tool)
export function openGameZones() {
  if (!sp()) return;
  if (!overlay) overlay = new GameZoneOverlay(app.vp.scene);
  Object.assign(show, store.get('gameZoneTool', {})?.show || {});
  opts.kind = store.get('gameZoneTool', {})?.kind || opts.kind;
  open = true;
  app.editor.clickFollowers.add(zoneClick);
  zonesBase().then(() => { if (open) { drawZones(true); renderInspector(); } });
  drawZones(true);
  clearInterval(heightTimer);
  heightTimer = setInterval(() => { if (open && sampleHeights(visible())) drawZones(); }, 1500);
}
// A click with nothing being drawn: the zone of the place, except on an item of the project, which is selected as in the rest of the editor
function zoneClick(e, hit) {
  if (!open || drawKind) return false;
  if (hit?.object?.userData?.uid) { if (chosen) { chosen = null; lightUp(); } return false; }
  const point = app.editor.surfacePoint(e)?.point;
  if (!point) return false;
  const list = zonesAt(point.x, point.y, point.z), pick = list[0] || null;
  if (e.shiftKey && pick && list.length > 1 && chosen) {      // Shift: the next one under the click
    const i = list.findIndex(x => x.id === chosen);
    chosen = list[(i + 1) % list.length].id;
  } else chosen = pick?.id || null;
  app.editor.clearSelection();
  lightUp(); renderInspector();
  return true;
}
export function closeGameZones() {
  if (!open) return;
  setDraw(null);
  open = false; drag = null; hover = null;
  clearInterval(heightTimer);
  app.editor.clickFollowers.delete(zoneClick);
  overlay?.light([]);
  overlay?.show(false);
  app.vp.requestRender?.();
}
export function chooseGameZone(id, focus = true) {
  app.editor.clearSelection();
  chosen = id;
  const e = findZone(id);
  if (e && focus) {
    const o = outlineOf(e), zz = zOf(e), box = new THREE.Box3();
    for (const [x, y] of o) box.expandByPoint(new THREE.Vector3(x, y, zz));
    box.expandByScalar(5);
    app.editor.focusBox(box);
  }
  lightUp(); renderInspector();
}

// ------------------------------------------------------------------------------------------------ the right panel
const num = (key, label, value, attrs = {}) => `<label class="field">${esc(label)}${numStep(`<input type="number" data-gz="${key}" value="${fmt(value, 3)}" ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>`)}</label>`;
const zoneTitle = (b, z, e) => (e.kind === 'zone' ? nameOf(b, z, e.label) || e.label : e.kind === 'auzo' ? e.name : e.kind === 'cull' ? effectsText(e.flags) || t('Sem efeito') : lightText(e.extra));

function summaryHtml(b) {
  const z = projectZones(), all = zonesNow(), c = zoneCounts(all);
  const rows = Object.keys(LIMITS).map(k => `<li class="gz-limit${c[k] > LIMITS[k] ? ' over' : c[k] >= LIMITS[k] ? ' full' : ''}"><span>${esc(LIMIT_NAMES[k]())}</span><b translate="no">${c[k]} / ${LIMITS[k]}</b></li>`).join('');
  const changed = all.filter(e => e.edited || e.added), gone = goneZones(b, z);
  const q = search.trim().toLowerCase();
  const found = q ? all.filter(e => shownKind(e) && `${zoneTitle(b, z, e)} ${e.name || ''} ${e.label || ''}`.toLowerCase().includes(q)).slice(0, 40) : [];
  const row = (e, extra = '') => `<li class="area-row" data-gz-pick="${esc(e.id)}"><span class="area-swatch small" style="background:#${KIND_COLORS[e.kind].toString(16).padStart(6, '0')}"></span><span class="area-row-name">${esc(zoneTitle(b, z, e))}</span><span class="area-row-sub">${esc(KIND_ONE[e.kind]())}${extra}</span></li>`;
  return `<div class="insp-section"><div class="insp-label">${esc(t('Zonas do jogo'))}</div>
      <p class="insp-note">${esc(t('As zonas que o jogo lê dos arquivos dele. O que o projeto muda vai para o mod; os arquivos do jogo ficam como estão. Clique numa zona no mapa para editá-la.'))}</p>
      ${b.files.size ? '' : `<p class="insp-note warn">${esc(t('Os arquivos de zonas do jogo não foram achados.'))}</p>`}
      <label class="field">${esc(t('Procurar zona'))}<input type="search" id="gzSearch" value="${esc(search)}" spellcheck="false" placeholder="${esc(t('Nome ou rótulo'))}"></label>
      ${q ? (found.length ? `<ul class="area-rows">${found.map(e => row(e)).join('')}</ul>` : `<p class="insp-note">${esc(t('Nenhuma zona dos tipos mostrados com esse nome.'))}</p>`) : ''}
    </div>
    <div class="insp-section"><div class="insp-label">${esc(t('Limites do jogo'))}</div><ul class="gz-limits">${rows}</ul>
      <p class="insp-note">${esc(t('O jogo original já usa quase todas as zonas de nome: para criar outras, apague ou reaproveite zonas que não usa.'))}</p></div>
    <div class="insp-section"><div class="insp-label">${esc(t('Mudanças do projeto'))} <span class="tag">${zonesCount(z)}</span></div>
      ${changed.length ? `<ul class="area-rows">${changed.map(e => row(e, e.added ? ' · ' + t('nova') : ' · ' + t('mudada'))).join('')}</ul>` : ''}
      ${gone.length ? `<div class="insp-label sub">${esc(t('Zonas do jogo apagadas'))}</div><ul class="area-rows">${gone.map(e => `<li class="area-row"><span class="area-row-name">${esc(zoneTitle(b, z, e))}</span><span class="area-row-sub">${esc(KIND_ONE[e.kind]())}</span><button type="button" class="btn small" data-gz-back="${esc(`${e.kind}:${e.path}:${e.n}`)}">${esc(t('Trazer de volta'))}</button></li>`).join('')}</ul>` : ''}
      ${Object.keys(z?.texts || {}).length ? `<p class="insp-note">${esc(t('Nomes mudados: {0}', Object.keys(z.texts).length))}</p>` : ''}
      ${Object.keys(z?.pop || {}).length ? `<p class="insp-note">${esc(t('Zonas com população mudada: {0}', Object.keys(z.pop).length))}</p>` : ''}
      ${!zonesCount(z) ? `<p class="insp-note">${esc(t('Nada mudado ainda.'))}</p>` : ''}
    </div>
    ${gameZoneImportHtml()}`;
}

function zoneHtml(b, e) {
  const z = projectZones(), title = zoneTitle(b, z, e);
  const state = e.added ? t('Zona nova do projeto') : e.edited ? t('Zona do jogo mudada pelo projeto') : t('Zona do jogo');
  let h = `<div class="insp-section"><div class="insp-label"><span class="area-swatch small" style="background:#${KIND_COLORS[e.kind].toString(16).padStart(6, '0')}"></span> ${esc(KIND_ONE[e.kind]())}</div>
    <p class="gz-title">${esc(title)}</p>
    <p class="insp-note">${esc(state)}${e.orig ? ` · <span translate="no">${esc(e.path.split('/').pop())}</span>` : ''}</p>
    <div class="btn-row"><button type="button" class="btn small" data-gz-act="back-list"><svg><use href="#i-up"/></svg>${esc(t('Lista'))}</button>
      <button type="button" class="btn small" data-gz-act="focus"><svg><use href="#i-focus"/></svg>${esc(t('Ir até'))}</button>
      ${e.edited ? `<button type="button" class="btn small" data-gz-act="restore"><svg><use href="#i-restore"/></svg>${esc(t('Voltar ao original'))}</button>` : ''}
      ${e.kind === 'cull' && e.flags & TUNNEL_BITS ? '' : `<button type="button" class="btn small danger" data-gz-act="delete"><svg><use href="#i-trash"/></svg>${esc(t('Apagar'))}</button>`}</div></div>`;
  h += `<div class="insp-section"><div class="insp-label">${esc(t('Lugar'))}</div>${placeHtml(e)}</div>`;
  if (e.kind === 'zone') h += nameHtml(b, z, e) + popHtml(b, z, e);
  else if (e.kind === 'cull') h += effectHtml(e);
  else if (e.kind === 'auzo') h += soundHtml(b, e);
  else if (e.kind === 'tcyc') h += lightHtml(e);
  return h;
}
function placeHtml(e) {
  if (e.kind === 'cull') {
    const w = 2 * Math.hypot(e.ax, e.ay), l = 2 * Math.hypot(e.bx, e.by), rot = Math.atan2(e.ay, e.ax) * 180 / Math.PI;
    return `<div class="pair">${num('cx', t('Centro X'), e.cx, { step: 1 })}${num('cy', t('Centro Y'), e.cy, { step: 1 })}</div>
      <div class="pair">${num('w', t('Largura (m)'), w, { step: 1, min: 1 })}${num('l', t('Comprimento (m)'), l, { step: 1, min: 1 })}</div>
      <div class="pair">${num('rot', t('Giro (graus)'), r2(rot), { step: 5 })}${num('cz', t('Centro Z'), e.cz, { step: 1 })}</div>
      <div class="pair">${num('z1', t('Z de baixo'), e.z1, { step: 1 })}${num('z2', t('Z de cima'), e.z2, { step: 1 })}</div>`;
  }
  if (e.kind === 'auzo' && e.sphere) return `<div class="pair">${num('x', 'X', e.x, { step: 1 })}${num('y', 'Y', e.y, { step: 1 })}</div><div class="pair">${num('z', 'Z', e.z, { step: 1 })}${num('r', t('Raio (m)'), e.r, { step: 1, min: 1 })}</div>`;
  return `<div class="pair">${num('x1', t('X de um canto'), e.x1, { step: 1 })}${num('y1', t('Y de um canto'), e.y1, { step: 1 })}</div>
    <div class="pair">${num('x2', t('X do outro canto'), e.x2, { step: 1 })}${num('y2', t('Y do outro canto'), e.y2, { step: 1 })}</div>
    <div class="pair">${num('z1', t('Z de baixo'), e.z1, { step: 1 })}${num('z2', t('Z de cima'), e.z2, { step: 1 })}</div>`;
}
function nameHtml(b, z, e) {
  const key = String(e.label).toUpperCase(), shared = zonesNow().filter(x => x.kind === 'zone' && String(x.label).toUpperCase() === key).length;
  const game = b.names.get(key) || {};
  const fields = GAME_LANGS.map(({ key: l }) => `<label class="field">${LANG_NAMES[l]}<input type="text" data-gz-text="${l}" maxlength="60" value="${esc(z?.texts?.[key]?.[l] || '')}" placeholder="${esc((l !== 'en' && z?.texts?.[key]?.en) || game[l] || game.en || (l === 'en' ? '' : nameOf(b, z, key, 'en')))}" spellcheck="false" translate="no"></label>`).join('');
  return `<div class="insp-section"><div class="insp-label">${esc(t('Nome no canto da tela'))}</div>
    <p class="insp-note">${esc(t('O nome que o jogo mostra ao entrar na zona, em cada idioma do jogo. Vazio: o do jogo (ou o em inglês).'))}</p>
    ${fields}
    ${shared > 1 ? `<p class="insp-note">${esc(shared === 2 ? t('Outra zona usa o mesmo nome e muda junto.') : t('Outras {0} zonas usam o mesmo nome e mudam junto.', shared - 1))}</p><button type="button" class="btn small" data-gz-act="own-name">${esc(t('Nome só desta zona'))}</button>` : ''}
    <p class="insp-note" translate="no">${esc(t('Rótulo do texto: {0} · Zona: {1}', key, e.name))}</p></div>`;
}
function popHtml(b, z, e) {
  if (e.type !== 0 && e.type !== 1) return '';
  const p = popOf(b, z, e.name), g = gamePop(b, e.name), mission = b.missions.has(String(e.name).toUpperCase());
  const opt = (i, n) => `<option value="${i}" ${p.type === i ? 'selected' : ''}>${esc(n)}${g.type === i ? ' ' + esc(t('(original)')) : ''}</option>`;
  const gangs = GANGS.slice(0, 8).map((n, i) => `<label class="field">${esc(n)}${numStep(`<input type="number" data-gz-gang="${i}" min="0" max="255" step="5" value="${p.gangs[i]}" translate="no">`)}${p.gangs[i] !== g.gangs[i] ? `<span class="insp-note">${esc(t('Original: {0}', g.gangs[i]))}</span>` : ''}</label>`).join('');
  return `<div class="insp-section"><div class="insp-label">${esc(t('População'))}${p.own ? ' <i class="sky-dot"></i>' : ''}</div>
    ${mission ? `<p class="insp-note warn">${esc(t('As missões do jogo também mudam esta zona: o que o mod puser pode ser trocado por elas.'))}</p>` : ''}
    ${b.scriptKnown ? '' : `<p class="insp-note">${esc(t('O main.scm deste jogo não é o original: os valores do começo foram lidos dele.'))}</p>`}
    <label class="field">${esc(t('Tipo de população'))}<select data-gz-pop="type">${POP_NAMES.map((n, i) => opt(i, n())).join('')}</select></label>
    <label class="field">${esc(t('Traficantes'))}${numStep(`<input type="number" data-gz-pop="dealer" min="0" max="255" step="5" value="${p.dealer}" translate="no">`)}</label>
    <div class="insp-label sub">${esc(t('Força das gangues'))}</div><div class="gz-gangs">${gangs}</div>
    <p class="insp-note">${esc(t('A força de uma gangue numa zona é o território dela (as guerras de gangue mudam). O mod só muda a força onde ela ainda é a do começo do jogo: o que o jogador ganhou ou perdeu fica.'))}</p>
    ${p.own ? `<button type="button" class="btn small" data-gz-act="pop-reset"><svg><use href="#i-restore"/></svg>${esc(t('Voltar a população ao original'))}</button>` : ''}</div>`;
}
function effectHtml(e) {
  const tunnel = e.flags & TUNNEL_BITS, other = otherBits(e.flags);
  return `<div class="insp-section"><div class="insp-label">${esc(t('Efeitos'))}</div>
    ${tunnel ? `<p class="insp-note">${esc(t('Zona de túnel do jogo: fica como está.'))}</p>` : ''}
    ${knownEffects.map(f => `<label class="check"><input type="checkbox" data-gz-flag="${f.bit}" ${e.flags & f.bit ? 'checked' : ''} ${tunnel ? 'disabled' : ''}> ${esc(EFFECT_NAMES[f.key]())}</label>`).join('')}
    ${other ? `<p class="insp-note">${esc(t('Também tem (mantido como está): {0}', EFFECTS.filter(f => other & f.bit).map(f => EFFECT_NAMES[f.key]()).join(', ') || other))}</p>` : ''}
    ${e.flags & 0xFFFF ? '' : `<p class="insp-note warn">${esc(t('Sem nenhum efeito o jogo ignora a zona.'))}</p>`}</div>`;
}
function soundHtml(b, e) {
  const sounds = new Map();
  for (const x of b.entries) if (x.kind === 'auzo' && !sounds.has(x.sound)) sounds.set(x.sound, x.name);
  if (!sounds.has(e.sound)) sounds.set(e.sound, e.name);
  const list = [...sounds].sort((a, b2) => a[0] - b2[0]);
  return `<div class="insp-section"><div class="insp-label">${esc(t('Som ambiente'))}</div>
    <label class="field">${esc(t('Nome'))}<input type="text" data-gz="name" maxlength="7" value="${esc(e.name)}" spellcheck="false" translate="no"></label>
    <label class="field">${esc(t('Som'))}<select data-gz="sound">${list.map(([id, n]) => `<option value="${id}" ${id === e.sound ? 'selected' : ''} translate="no">${id} · ${esc(n)}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" data-gz="on" ${e.on ? 'checked' : ''}> ${esc(t('Tocando desde o começo'))}</label>
    <p class="insp-note">${esc(t('Os sons são os das zonas de som do jogo (o número e o nome de uma zona que usa cada um). Uma zona desligada só toca quando um script a liga.'))}</p></div>`;
}
function lightHtml(e) {
  const { weather, hour } = lightRow(e.extra);
  return `<div class="insp-section"><div class="insp-label">${esc(t('Luz'))}</div>
    <p class="insp-note">${esc(t('Dentro da caixa a luz e as cores do céu passam para as de um horário dos climas extras do ciclo do dia (21 e 22), na força escolhida.'))}</p>
    <label class="field">${esc(t('Cores de'))}<select data-gz="extra">${Array.from({ length: 16 }, (_, i) => { const r = lightRow(i); return `<option value="${i}" ${i === e.extra ? 'selected' : ''}>${esc(t('clima {0}, horário {1}', r.weather, r.hour + 1))}</option>`; }).join('')}</select></label>
    <button type="button" class="btn small" data-gz-act="sky" data-w="${weather}" data-h="${hour}"><svg><use href="#i-sun"/></svg>${esc(t('Abrir em Céu e clima'))}</button>
    <div class="pair">${num('strength', t('Força (%)'), e.strength, { step: 5, min: 0, max: 100 })}${num('falloff', t('Borda suave (m)'), e.falloff, { step: 5, min: 0 })}</div>
    <div class="pair">${num('farClip', t('Fim da visão (m, 0 = sem mudar)'), e.farClip, { step: 50, min: 0 })}${num('lod', t('Distância dos modelos (x)'), e.lod, { step: 0.1, min: 0, max: 4 })}</div></div>`;
}

export function renderGameZonePanel(el) {
  const b = zonesBaseNow();
  if (!b) { el.innerHTML = `<div class="insp-section"><p class="insp-note">${esc(t('Lendo as zonas do jogo…'))}</p></div>`; zonesBase().then(() => { if (open) renderInspector(); }); return; }
  const e = chosen && findZone(chosen);
  if (chosen && !e) chosen = null;
  el.innerHTML = `<div id="gzPanel">${e ? zoneHtml(b, e) : summaryHtml(b)}</div>`;
  const box = $('#gzPanel', el);
  bindNumSteps(box);
  box.addEventListener('click', (ev) => onClick(ev, b));
  box.addEventListener('change', (ev) => onChange(ev, b));
  box.addEventListener('input', (ev) => { if (ev.target.id === 'gzSearch') { search = ev.target.value; const at = ev.target.selectionStart; renderInspector(); const s = $('#gzSearch'); s?.focus(); s?.setSelectionRange(at, at); } });
  if (!e) bindGameZoneImport(box);
}

function onClick(ev, b) {
  const pick = ev.target.closest('[data-gz-pick]');
  if (pick) { chooseGameZone(pick.dataset.gzPick); return; }
  const back = ev.target.closest('[data-gz-back]');
  if (back) { changeZones(z => restoreZone(z, back.dataset.gzBack, b), t('Trazer zona do jogo de volta')); drawZones(true); renderInspector(); return; }
  const act = ev.target.closest('[data-gz-act]')?.dataset.gzAct;
  const e = chosen && findZone(chosen);
  if (act === 'back-list') { chosen = null; lightUp(); renderInspector(); }
  else if (act === 'focus' && e) chooseGameZone(e.id, true);
  else if (act === 'restore' && e) { changeZones(z => restoreZone(z, e.id, b), t('Voltar zona ao original')); drawZones(true); renderInspector(); }
  else if (act === 'delete' && e) {
    const nav = e.kind === 'zone';
    showConfirm(nav ? t('Apagar esta zona? O lugar dela passa a mostrar o nome da zona maior em volta.') : t('Apagar esta zona?'), { confirmText: t('Apagar'), danger: true }).then(ok => {
      if (!ok) return;
      changeZones(z => removeZone(z, e, b), t('Apagar zona do jogo'));
      chosen = null; drawZones(true); renderInspector();
    });
  } else if (act === 'own-name' && e) {
    const label = freeLabel(zonesNow(), projectZones(), modTag(app.project).str);
    if (!label) { toast(t('Não há mais nomes livres para zonas novas.'), 'warn'); return; }
    const texts = {};
    for (const { key: l } of GAME_LANGS) { const s = nameOf(b, projectZones(), e.label, l); if (s) texts[l] = s; }
    changeZones(z => { let out = setZone(z, e, { label }); for (const [l, s] of Object.entries(texts)) out = setText(out, label, l, s); return out; }, t('Nome só desta zona'));
    renderInspector();
  } else if (act === 'pop-reset' && e) { changeZones(z => resetPop(z, e.name), t('Voltar a população ao original')); drawZones(true); renderInspector(); }
  else if (act === 'sky') { const btn = ev.target.closest('[data-gz-act]'); closePopCycle(); openSkyAt(+btn.dataset.w, +btn.dataset.h); openWorldTab('sky'); }
}

function onChange(ev, b) {
  const el = ev.target, e = chosen && findZone(chosen);
  if (!e) return;
  const v = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? +el.value : el.type === 'number' ? parseFloat(String(el.value).replace(',', '.')) : el.value;
  if (el.dataset.gzText) {
    const key = String(e.label).toUpperCase(), game = b.names.get(key)?.[el.dataset.gzText] || '';
    changeZones(z => setText(z, key, el.dataset.gzText, el.value, game), t('Mudar nome de zona'));
  } else if (el.dataset.gzPop) {
    if (!Number.isFinite(v)) return;
    changeZones(z => setPop(b, z, e.name, el.dataset.gzPop, Math.max(0, Math.min(el.dataset.gzPop === 'type' ? POP_TYPES.length - 1 : 255, Math.round(v)))), t('Mudar população de zona'));
  } else if (el.dataset.gzGang) {
    if (!Number.isFinite(v)) return;
    changeZones(z => setPop(b, z, e.name, +el.dataset.gzGang, Math.max(0, Math.min(255, Math.round(v)))), t('Mudar gangues de zona'));
  } else if (el.dataset.gzFlag) {
    const bit = +el.dataset.gzFlag, flags = el.checked ? (e.flags | bit) : (e.flags & ~bit);
    changeZones(z => setZone(z, e, { flags: flags & 0xFFFF }), t('Mudar efeitos de zona'));
  } else if (el.dataset.gz) {
    const k = el.dataset.gz;
    if (typeof v === 'number' && !Number.isFinite(v)) return;
    let values = { [k]: k === 'name' ? String(v).replace(/[^\w]/g, '').slice(0, 7) || e.name : v };
    if (e.kind === 'cull' && ['w', 'l', 'rot', 'cx', 'cy'].includes(k)) values = cullFrom(e, k, v);
    if (k === 'strength') values.strength = Math.max(0, Math.min(100, v));
    changeZones(z => setZone(z, e, values), t('Mudar zona do jogo'));
  } else return;
  drawZones(true);
  renderInspector();
}
// The vectors of an attribute zone from its width, length and turn (a parallelogram that was not a rectangle becomes one)
function cullFrom(e, k, v) {
  const cur = { cx: e.cx, cy: e.cy, w: 2 * Math.hypot(e.ax, e.ay), l: 2 * Math.hypot(e.bx, e.by), rot: Math.atan2(e.ay, e.ax) * 180 / Math.PI };
  cur[k] = v;
  if (k === 'cx' || k === 'cy') return { [k]: v };
  const a = cur.rot * Math.PI / 180, w = Math.max(1, cur.w) / 2, l = Math.max(1, cur.l) / 2;
  return { ax: r2(w * Math.cos(a)), ay: r2(w * Math.sin(a)), bx: r2(-l * Math.sin(a)), by: r2(l * Math.cos(a)) };
}

export function setupGameZoneTool() {
  app.on('project-change', () => { lightZones(); if (open) { drawZones(); lightUp(); } });
  app.on('game-data', () => { noGround.clear(); lightZonesAgain(); });
  lightZones();
  app.on('project', () => { lightZones(); chosen = null; hover = null; if (open && !sp()) closeGameZones(); });
  app.on?.('gameZones', () => { if (open) drawZones(true); });
}
