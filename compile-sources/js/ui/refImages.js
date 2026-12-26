// SPDX-License-Identifier: MPL-2.0
// Reference images (Map > View > Reference image, both modes): the list in the View menu, the window that sets each image up, the
// pictures lying on the map and the one fixed on the screen, the drag of an image that is not locked and the fit by two points.
// The data is editor/refImages.js. project.refImages is a state of the project: each change here is a touch('refImages'), a step of
// the undo history, saved with the project. Nothing of it goes into an export.
import * as THREE from 'three';
import { app, $, esc, fmt, toast, showConfirm, watchSize } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { putRefPic, refPicOf, makeRefImages, newRefImage, refSize, fitTwoPoints, picToWorld, MAX_IMAGES, MAX_SIDE } from '../editor/refImages.js';
import { openScope, closeScope } from '../editor/undoScope.js';

const DEFAULT_FOV = 65;
const imgs = () => app.project?.refImages || [];
const byId = (id) => imgs().find(r => r.id === id) || null;
const svg = (id) => `<svg><use href="#${id}"/></svg>`;
const r2 = (v) => Math.round(v * 100) / 100;

let chosen = null;            // the image the window shows
let panel = null, fitDlg = null, fit = null, editing = false;

// ---------------------------------------------------------------------------------------------- changes
// Changes one image (fn(image)) as one step of undo. render: the window and the list are drawn again (not while typing in them)
function change(id, fn, render = true) {
  const p = app.project, r = p?.refImages.find(x => x.id === id);
  if (!r) return;
  fn(r);
  p.refImages = makeRefImages(p.refImages);
  editing = !render;
  try { p.touch('refImages'); } finally { editing = false; }
  view.sync();
  if (render) renderAll(); else renderList();
}
function setAll(list) {
  const p = app.project;
  if (!p) return;
  p.refImages = makeRefImages(list);
  p.touch('refImages');
  view.sync();
  renderAll();
}

// An image is shown on the screen alone: the other camera images are hidden when one of them is shown
function showOnly(list, id) {
  for (const r of list) if (r.id !== id && r.mode === 'camera') r.hidden = true;
}

// ---------------------------------------------------------------------------------------------- the 3D map and the screen
const view = {
  group: null, meshes: new Map(), textures: new Map(), overlay: null, img: null, camId: null,
  ensure() {
    if (this.group || !app.vp) return !!this.group;
    this.group = new THREE.Group();
    this.group.name = 'refImages';
    app.vp.scene.add(this.group);
    this.overlay = document.createElement('div');
    this.overlay.className = 'ri-overlay';
    this.overlay.hidden = true;
    app.vp.container.prepend(this.overlay);
    watchSize(() => this.place(), app.vp.container);
    bindScreenDrag(this.overlay);
    return true;
  },
  texture(pic) {
    if (this.textures.has(pic)) return this.textures.get(pic);
    const p = refPicOf(pic);
    if (!p) return null;
    const tex = new THREE.Texture();
    tex.colorSpace = THREE.NoColorSpace;                  // (as the textures of the game: the colors of the picture as they are)
    tex.anisotropy = Math.min(8, app.vp.renderer.capabilities.getMaxAnisotropy?.() || 1);
    const im = new Image();
    im.onload = () => { tex.image = im; tex.needsUpdate = true; app.vp.requestRender(); };
    im.src = p.url;
    this.textures.set(pic, tex);
    return tex;
  },
  sync() {
    if (!this.ensure()) return;
    const list = imgs(), want = new Set();
    for (const r of list) {
      if (r.mode !== 'ground' || r.hidden) continue;
      want.add(r.id);
      let m = this.meshes.get(r.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        m.userData.noPick = true;
        this.group.add(m);
        this.meshes.set(r.id, m);
      }
      const mat = m.material, tex = this.texture(r.pic);
      if (mat.map !== tex || mat.depthTest === r.top) { mat.map = tex; mat.depthTest = !r.top; mat.needsUpdate = true; }
      mat.opacity = r.opacity;
      m.renderOrder = r.top ? 999 : 2;
      const [w, h] = refSize(r);
      m.scale.set(w, h, 1);
      m.position.set(r.x, r.y, r.z);
      m.rotation.set(0, 0, r.rz * Math.PI / 180);
      m.userData.refImage = r.id;
    }
    for (const [id, m] of this.meshes) if (!want.has(id)) { m.parent?.remove(m); m.geometry.dispose(); m.material.dispose(); this.meshes.delete(id); }
    this.camera(list.find(r => r.mode === 'camera' && !r.hidden) || null);
    const used = new Set(list.filter(r => want.has(r.id)).map(r => r.pic));             // (the ones on the map: a hidden one gets its texture again)
    for (const [pic, tex] of this.textures) if (!used.has(pic)) { tex.dispose(); this.textures.delete(pic); }
    app.vp.requestRender();
  },
  // The image on the screen (one at a time): fitted inside the map, then moved and sized as the image says
  camera(r) {
    const ov = this.overlay;
    this.camId = r?.id || null;
    if (!r) { ov.hidden = true; ov.replaceChildren(); this.img = null; fov(null); return; }
    ov.hidden = false;
    if (!this.img) { this.img = document.createElement('img'); this.img.alt = ''; this.img.draggable = false; ov.replaceChildren(this.img); }
    const p = refPicOf(r.pic);
    if (this.img.dataset.pic !== r.pic) { this.img.src = p.url; this.img.dataset.pic = r.pic; }
    this.img.style.opacity = r.opacity;
    ov.classList.toggle('locked', r.locked);
    this.img.title = r.locked ? '' : t('Arraste para mover a imagem. A roda do mouse muda o tamanho. Trave a imagem para mexer no mapa.');
    fov(r.fov);
    this.place();
  },
  place(r = byId(this.camId)) {
    if (!r || !this.img || this.overlay.hidden) return;
    const p = refPicOf(r.pic), W = this.overlay.clientWidth, H = this.overlay.clientHeight;
    if (!p || !W || !H) return;
    const k = Math.min(W / p.width, H / p.height) * r.scale / 100, w = p.width * k, h = p.height * k;
    Object.assign(this.img.style, { width: w + 'px', height: h + 'px', left: (W - w) / 2 + r.ox / 100 * W + 'px', top: (H - h) / 2 - r.oy / 100 * H + 'px' });
  },
};

// The field of view of the editor camera: the one of the image on the screen, or the editor's own
function fov(v) {
  const cam = app.vp?.camera;
  if (!cam) return;
  const f = v ?? DEFAULT_FOV;
  if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); app.vp.requestRender(); }
}

// ---------------------------------------------------------------------------------------------- dragging an image that is not locked
// On the map: the press on an image lying there (and nothing of the project in front of it) takes it; a click without moving opens it
function bindGroundDrag() {
  const host = app.vp.container, dom = app.vp.renderer.domElement;
  host.addEventListener('pointerdown', (e) => {
    const ed = app.editor;
    if (e.button !== 0 || e.target !== dom || !app.project || ed.clickHook || ed.placing || ed.tc?.dragging || ed.tc?.axis) return;
    const free = imgs().filter(r => r.mode === 'ground' && !r.hidden && !r.locked).map(r => view.meshes.get(r.id)).filter(Boolean);
    if (!free.length) return;
    const ndc = app.vp.ndc(e), rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, app.vp.camera);
    const hit = rc.intersectObjects(free, false)[0];
    const r = hit && byId(hit.object.userData.refImage);
    if (!r) return;
    if (!r.top) {
      const near = app.vp.raycast(ndc, ed.pickTargets(), undefined, ed.pickFilter);
      if (near && near.distance < hit.distance - 0.05) return;            // (something in front of the image: the click is its)
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    const m = hit.object, plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -r.z), off = { x: hit.point.x - r.x, y: hit.point.y - r.y };
    const start = { x: e.clientX, y: e.clientY }, at = new THREE.Vector3();
    let moved = false;
    try { host.setPointerCapture(e.pointerId); } catch { /* not captured: the moves still come while over the map */ }
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      moved = true;
      rc.setFromCamera(app.vp.ndc(ev), app.vp.camera);
      if (!rc.ray.intersectPlane(plane, at)) return;
      m.position.x = at.x - off.x;
      m.position.y = at.y - off.y;
      app.vp.requestRender();
    };
    const up = () => {
      host.removeEventListener('pointermove', move, true);
      host.removeEventListener('pointerup', up, true);
      host.removeEventListener('pointercancel', up, true);
      try { host.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      if (moved) change(r.id, (x) => { x.x = r2(m.position.x); x.y = r2(m.position.y); });
      else openRefImages(r.id);
    };
    host.addEventListener('pointermove', move, true);
    host.addEventListener('pointerup', up, true);
    host.addEventListener('pointercancel', up, true);
  }, true);
}

// On the screen: the image that is not locked is dragged and sized with the wheel
function bindScreenDrag(ov) {
  ov.addEventListener('pointerdown', (e) => {
    const r = byId(view.camId);
    if (e.button !== 0 || !r || r.locked) return;
    e.preventDefault();
    const W = ov.clientWidth, H = ov.clientHeight, start = { x: e.clientX, y: e.clientY, ox: r.ox, oy: r.oy };
    let moved = false;
    ov.setPointerCapture(e.pointerId);
    const move = (ev) => {
      moved = true;
      const shown = { ...r, ox: start.ox + (ev.clientX - start.x) / W * 100, oy: start.oy - (ev.clientY - start.y) / H * 100 };
      view.place(shown);
    };
    const up = (ev) => {
      ov.removeEventListener('pointermove', move);
      ov.removeEventListener('pointerup', up);
      if (moved) change(r.id, (x) => { x.ox = r2(start.ox + (ev.clientX - start.x) / W * 100); x.oy = r2(start.oy - (ev.clientY - start.y) / H * 100); });
      else openRefImages(r.id);
    };
    ov.addEventListener('pointermove', move);
    ov.addEventListener('pointerup', up);
  });
  ov.addEventListener('wheel', (e) => {
    const r = byId(view.camId);
    if (!r || r.locked) return;
    e.preventDefault();
    change(r.id, (x) => { x.scale = r2(x.scale * (e.deltaY < 0 ? 1.05 : 1 / 1.05)); });
  }, { passive: false });
}

// ---------------------------------------------------------------------------------------------- pictures
// A file of the user as a picture to keep: made smaller when bigger than MAX_SIDE, as a JPEG (a PNG when it has transparency)
export async function readPicture(file) {
  const url = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => no(fr.error); fr.readAsDataURL(file); });
  const im = new Image();
  im.src = url;
  await im.decode();
  const w0 = im.naturalWidth, h0 = im.naturalHeight;
  if (!w0 || !h0) throw new Error('empty');
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  let alpha = false;
  for (let i = 3; i < px.length && !alpha; i += 4 * 7) alpha = px[i] < 250;
  return { url: alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88), width: w, height: h };
}

function pickFile() {
  return new Promise((ok) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/png,image/jpeg,image/webp,image/bmp,image/gif';
    inp.onchange = () => ok(inp.files?.[0] || null);
    inp.click();
  });
}

// Where a new image goes: on the ground the camera looks at, about as wide as what is seen there
export function ahead() {
  const rect = app.vp.renderer.domElement.getBoundingClientRect(), cam = app.vp.camera.position;
  const hit = app.editor.surfacePoint({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 });
  const p = hit?.point || cam.clone().add(app.vp.fly.direction().multiplyScalar(60));
  return { x: r2(p.x), y: r2(p.y), z: r2(p.z + 0.15), w: Math.max(20, Math.min(1500, Math.round(cam.distanceTo(p) * 1.2))) };
}

export async function addRefImage() {
  const p = app.project;
  if (!p) return;
  if (p.refImages.length >= MAX_IMAGES) { toast(t('Um projeto tem no máximo {0} imagens de referência.', MAX_IMAGES), 'warn'); return; }
  const file = await pickFile();
  if (!file) return;
  let pic;
  try { pic = await readPicture(file); } catch { toast(t('Não deu para ler essa imagem. Use um arquivo PNG, JPG, WebP, BMP ou GIF.'), 'error', 5000); return; }
  const id = putRefPic(pic.url, pic.width, pic.height), at = ahead();
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || t('Imagem');
  const img = newRefImage(id, name, at, at.w);
  chosen = img.id;
  setAll([...p.refImages, img]);
  openRefImages(img.id);
}

async function replacePicture(id) {
  const file = await pickFile();
  if (!file) return;
  let pic;
  try { pic = await readPicture(file); } catch { toast(t('Não deu para ler essa imagem. Use um arquivo PNG, JPG, WebP, BMP ou GIF.'), 'error', 5000); return; }
  const pid = putRefPic(pic.url, pic.width, pic.height);
  change(id, (x) => { x.pic = pid; });
}

// ---------------------------------------------------------------------------------------------- the list (View menu and window)
function rowHtml(r, active) {
  return `<div class="ri-row${active ? ' active' : ''}${r.hidden ? ' is-hidden' : ''}" data-ri-id="${esc(r.id)}">
    <button type="button" class="ri-name" data-ri="open" title="${esc(t('Ajustar a imagem'))}"><span translate="no">${esc(r.name)}</span><small>${esc(r.mode === 'camera' ? t('Na câmera') : t('No chão'))}</small></button>
    <button type="button" class="btn icon small ml-eye${r.hidden ? ' on' : ''}" data-ri="eye" aria-pressed="${r.hidden}" title="${esc(r.hidden ? t('Mostrar a imagem') : t('Esconder a imagem'))}" aria-label="${esc(r.hidden ? t('Mostrar a imagem') : t('Esconder a imagem'))}">${svg(r.hidden ? 'i-eye-off' : 'i-eye')}</button>
    <button type="button" class="btn icon small ml-lock${r.locked ? ' on' : ''}" data-ri="lock" aria-pressed="${r.locked}" title="${esc(r.locked ? t('Destravar: a imagem pode ser arrastada e os cliques param nela') : t('Travar: a imagem não sai do lugar e os cliques passam para o mapa'))}" aria-label="${esc(r.locked ? t('Destravar') : t('Travar'))}">${svg(r.locked ? 'i-lock' : 'i-unlock')}</button>
  </div>`;
}

function renderList() {
  const box = $('#refImageList');
  if (box) box.innerHTML = imgs().length ? imgs().map(r => rowHtml(r, false)).join('') : '';
  const list = panel?.querySelector('#riList');
  if (list && panel.open) list.innerHTML = imgs().map(r => rowHtml(r, r.id === chosen)).join('');
}

function onListClick(e) {
  const b = e.target.closest('[data-ri]'), row = b?.closest('[data-ri-id]');
  if (!b || !row) return;
  const id = row.dataset.riId, act = b.dataset.ri;
  if (act === 'open') { openRefImages(id); return; }
  if (act === 'eye') {
    const p = app.project, r = byId(id);
    if (!r) return;
    const list = p.refImages.map(x => ({ ...x }));
    const me = list.find(x => x.id === id);
    me.hidden = !me.hidden;
    if (!me.hidden) showOnly(list, id);
    setAll(list);
  } else if (act === 'lock') change(id, (x) => { x.locked = !x.locked; });
}

// ---------------------------------------------------------------------------------------------- the window
function buildPanel() {
  panel = document.createElement('dialog');
  panel.className = 'dialog narrow docked-right ri-dock';
  panel.id = 'dlgRefImages';
  panel.innerHTML = `<div class="dialog-body"><header class="dialog-head"><h2>${esc(t('Imagens de referência'))}</h2>
    <button type="button" class="btn icon" data-ri="close" aria-label="${esc(t('Fechar'))}" title="${esc(t('Fechar'))}">${svg('i-x')}</button></header>
    <div class="ri-list" id="riList"></div>
    <button type="button" class="btn small block" data-ri="add">${svg('i-plus')}${esc(t('Adicionar imagem'))}</button>
    <div id="riEdit" class="ri-edit"></div></div>`;
  document.body.appendChild(panel);
  bindNumSteps(panel);
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('input', onPanelInput);
  panel.addEventListener('change', onPanelInput);
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); panel.close(); } });
  panel.addEventListener('close', () => closeScope('images'));
}

export function openRefImages(id = chosen) {
  if (!app.project) return;
  if (!panel) buildPanel();
  chosen = byId(id) ? id : imgs()[0]?.id || null;
  document.getElementById('dlgFindReplace')?.close();          // (the two windows sit at the same place)
  if (!panel.open) panel.show();
  openScope('images');
  renderAll();
}

function renderAll() {
  renderList();
  if (!panel?.open) return;
  panel.querySelector('h2').textContent = t('Imagens de referência');
  panel.querySelector('[data-ri="add"]').lastChild.textContent = t('Adicionar imagem');
  const box = panel.querySelector('#riEdit'), r = byId(chosen);
  if (!r) { box.innerHTML = imgs().length ? '' : `<div class="pop-note plain">${esc(t('Nenhuma imagem. Use uma foto, uma planta ou um desenho para construir por cima.'))}</div>`; return; }
  const focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.riIn : null;
  const num = (k, label, v, step, min, max) => `<label class="field">${esc(label)}${numStep(`<input type="number" data-ri-in="${k}" value="${fmt(v, 2)}" step="${step}" min="${min}" max="${max}">`)}</label>`;
  const ground = r.mode === 'ground';
  const p = refPicOf(r.pic);
  box.innerHTML = `<label class="field">${esc(t('Nome'))}<input type="text" data-ri-in="name" value="${esc(r.name)}" maxlength="40" spellcheck="false"></label>
    <div class="seg ri-mode" role="group" aria-label="${esc(t('Onde a imagem fica'))}">
      <button type="button" class="seg-btn${ground ? ' active' : ''}" data-ri="ground" aria-pressed="${ground}">${esc(t('No chão'))}</button>
      <button type="button" class="seg-btn${ground ? '' : ' active'}" data-ri="camera" aria-pressed="${!ground}">${esc(t('Na câmera'))}</button></div>
    <label class="field-row slider">${esc(t('Opacidade'))}<input type="range" data-ri-in="opacity" min="5" max="100" step="1" value="${Math.round(r.opacity * 100)}"><output>${Math.round(r.opacity * 100)}%</output></label>
    ${ground ? `<div class="ri-grid">${num('x', 'X', r.x, 1, -20000, 20000)}${num('y', 'Y', r.y, 1, -20000, 20000)}${num('z', t('Altura (Z)'), r.z, 0.1, -1000, 3000)}${num('rz', t('Giro (graus)'), r.rz, 1, -360, 360)}${num('w', t('Largura (m)'), r.w, 1, 0.1, 12000)}</div>
      <label class="check" title="${esc(t('A imagem aparece por cima do terreno e dos objetos, sem nada na frente dela'))}"><input type="checkbox" data-ri-in="top"${r.top ? ' checked' : ''}> ${esc(t('Por cima de tudo'))}</label>
      <div class="ri-acts"><button type="button" class="btn small" data-ri="here">${svg('i-pin')}${esc(t('Trazer para a frente da câmera'))}</button>
      <button type="button" class="btn small" data-ri="fit">${svg('i-ruler')}${esc(t('Acertar por dois pontos'))}</button></div>
      <div class="pop-note plain">${esc(t('Destravada, a imagem é arrastada no mapa com o mouse. Travada, os cliques passam para o mapa.'))}</div>`
    : `<div class="ri-grid">${num('scale', t('Tamanho (%)'), r.scale, 1, 10, 400)}${num('ox', t('Para o lado (%)'), r.ox, 0.5, -100, 100)}${num('oy', t('Para cima (%)'), r.oy, 0.5, -100, 100)}</div>
      <label class="field-row slider">${esc(t('Campo de visão'))}<input type="range" data-ri-in="fov" min="10" max="120" step="1" value="${Math.round(r.fov)}"><output>${Math.round(r.fov)}°</output></label>
      <div class="ri-acts"><button type="button" class="btn small" data-ri="saveCam">${svg('i-camera')}${esc(t('Guardar a câmera atual'))}</button>
      <button type="button" class="btn small" data-ri="goCam"${r.cam ? '' : ' disabled'}>${svg('i-eye')}${esc(t('Ir para a câmera guardada'))}</button></div>
      <div class="pop-note plain">${esc(t('Mova a câmera até as linhas do mapa baterem com as da foto. Destravada, a imagem é arrastada com o mouse e a roda muda o tamanho. Travada, o mouse mexe no mapa.'))}</div>`}
    <div class="pop-note plain" translate="no">${p ? `${p.width} × ${p.height} px` : ''}</div>
    <div class="ri-acts"><button type="button" class="btn small" data-ri="picture">${svg('i-image')}${esc(t('Trocar a imagem'))}</button>
    <button type="button" class="btn small danger" data-ri="delete">${svg('i-trash')}${esc(t('Apagar a imagem'))}</button></div>`;
  if (focus) box.querySelector(`[data-ri-in="${focus}"]`)?.focus({ preventScroll: true });
}

function onPanelClick(e) {
  if (e.target.closest('#riList')) { onListClick(e); return; }
  const b = e.target.closest('[data-ri]');
  if (!b) return;
  const act = b.dataset.ri, r = byId(chosen);
  if (act === 'close') { panel.close(); return; }
  if (act === 'add') { addRefImage(); return; }
  if (!r) return;
  if (act === 'ground' || act === 'camera') {
    if (r.mode === act) return;
    const list = app.project.refImages.map(x => ({ ...x })), me = list.find(x => x.id === r.id);
    me.mode = act;
    if (act === 'camera') { me.locked = true; if (!me.hidden) showOnly(list, me.id); }
    setAll(list);
  } else if (act === 'here') { const at = ahead(); change(r.id, (x) => { x.x = at.x; x.y = at.y; x.z = at.z; }); }
  else if (act === 'fit') openFit(r.id);
  else if (act === 'saveCam') {
    const c = app.vp.camera.position;
    change(r.id, (x) => { x.cam = { x: c.x, y: c.y, z: c.z, yaw: app.vp.fly.yaw, pitch: app.vp.fly.pitch }; });
    toast(t('Câmera guardada na imagem'));
  } else if (act === 'goCam' && r.cam) {
    app.vp.fly.onHand?.();
    app.vp.fly.setPose(new THREE.Vector3(r.cam.x, r.cam.y, r.cam.z), r.cam.yaw, r.cam.pitch);
    app.editor.streamer?.invalidate?.();
    if (r.hidden) { const list = app.project.refImages.map(x => ({ ...x })), me = list.find(x => x.id === r.id); me.hidden = false; showOnly(list, me.id); setAll(list); }
  } else if (act === 'picture') replacePicture(r.id);
  else if (act === 'delete') {
    showConfirm(t('Apagar a imagem "{0}"?', r.name), { confirmText: t('Apagar'), danger: true }).then((ok) => {
      if (!ok) return;
      setAll(app.project.refImages.filter(x => x.id !== r.id));
      chosen = imgs()[0]?.id || null;
      renderAll();
    });
  }
}

function onPanelInput(e) {
  const el = e.target.closest('[data-ri-in]'), r = byId(chosen);
  if (!el || !r) return;
  const k = el.dataset.riIn, typing = e.type === 'input';
  if (k === 'name') { if (!typing) return; change(r.id, (x) => { x.name = el.value.slice(0, 40) || x.name; }, false); return; }
  if (k === 'top') { change(r.id, (x) => { x.top = el.checked; }); return; }
  if (k === 'opacity' || k === 'fov') {
    const v = +el.value;
    const out = el.parentElement.querySelector('output');
    if (out) out.textContent = k === 'fov' ? `${v}°` : `${v}%`;
    change(r.id, (x) => { x[k] = k === 'fov' ? v : v / 100; }, false);
    return;
  }
  const v = parseFloat(String(el.value).replace(',', '.'));
  if (!Number.isFinite(v)) return;
  change(r.id, (x) => { x[k] = v; }, !typing);
}

// ---------------------------------------------------------------------------------------------- fitting by two points
function buildFit() {
  fitDlg = document.createElement('dialog');
  fitDlg.className = 'dialog ri-fit-dlg';
  fitDlg.id = 'dlgRefFit';
  document.body.appendChild(fitDlg);
  bindNumSteps(fitDlg);
  fitDlg.addEventListener('click', onFitClick);
  fitDlg.addEventListener('input', onFitInput);
  fitDlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); fitDlg.close(); fit = null; } });
}

function openFit(id) {
  const r = byId(id);
  if (!r || !refPicOf(r.pic)) return;
  if (!fitDlg) buildFit();
  fit = { id, n: 0, zoom: 100, pts: [null, null], map: [null, null] };
  // (the points start where the image is now: a point marked on it shows where it lies on the map)
  renderFit();
  fitDlg.showModal();
}

function renderFit() {
  const r = byId(fit?.id), p = r && refPicOf(r.pic);
  if (!p) return;
  const row = (i) => {
    const pt = fit.pts[i], m = fit.map[i];
    return `<div class="ri-fit-row${fit.n === i ? ' active' : ''}">
      <label class="check"><input type="radio" name="riFitN" data-fit-n="${i}"${fit.n === i ? ' checked' : ''}> ${esc(t('Ponto {0}', i + 1))}</label>
      <span class="ri-fit-state">${esc(pt ? t('Marcado na imagem') : t('Clique na imagem'))}</span>
      <label class="field">X${numStep(`<input type="number" data-fit-x="${i}" step="0.5" value="${m ? fmt(m.x, 2) : ''}">`)}</label>
      <label class="field">Y${numStep(`<input type="number" data-fit-y="${i}" step="0.5" value="${m ? fmt(m.y, 2) : ''}">`)}</label>
      <button type="button" class="btn small" data-fit-pick="${i}">${svg('i-pin')}${esc(t('Pegar no mapa'))}</button></div>`;
  };
  const ready = fit.pts.every(Boolean) && fit.map.every(m => m && Number.isFinite(m.x) && Number.isFinite(m.y));
  fitDlg.innerHTML = `<div class="dialog-body"><header class="dialog-head"><h2>${esc(t('Acertar por dois pontos'))}</h2>
    <button type="button" class="btn icon" data-fit="close" aria-label="${esc(t('Fechar'))}" title="${esc(t('Fechar'))}">${svg('i-x')}</button></header>
    <div class="pop-note plain">${esc(t('Marque dois pontos na imagem, como duas esquinas que você conhece. Depois diga onde cada um fica no mapa: digite X e Y ou use Pegar no mapa.'))}</div>
    <div class="ri-fit-view"><div class="ri-fit-pic" style="width:${fit.zoom}%"><img src="${p.url}" alt="" draggable="false">
      ${fit.pts.map((pt, i) => (pt ? `<i class="ri-dot" style="left:${pt[0] / p.width * 100}%;top:${pt[1] / p.height * 100}%">${i + 1}</i>` : '')).join('')}</div></div>
    <label class="field-row slider">${esc(t('Zoom'))}<input type="range" data-fit-zoom min="100" max="800" step="10" value="${fit.zoom}"><output>${fit.zoom}%</output></label>
    ${row(0)}${row(1)}
    <div class="ri-acts end"><button type="button" class="btn" data-fit="close">${esc(t('Cancelar'))}</button><button type="button" class="btn primary" data-fit="apply"${ready ? '' : ' disabled'}>${esc(t('Aplicar'))}</button></div></div>`;
}

function onFitClick(e) {
  if (!fit) return;
  const pic = e.target.closest('.ri-fit-pic');
  if (pic && e.target.tagName === 'IMG') {
    const r = byId(fit.id), p = refPicOf(r.pic), box = e.target.getBoundingClientRect();
    const px = (e.clientX - box.left) / box.width * p.width, py = (e.clientY - box.top) / box.height * p.height;
    fit.pts[fit.n] = [px, py];
    if (!fit.map[fit.n]) { const w = picToWorld(r, px, py); fit.map[fit.n] = { x: r2(w.x), y: r2(w.y) }; }
    if (fit.n === 0 && !fit.pts[1]) fit.n = 1;
    const view = fitDlg.querySelector('.ri-fit-view'), sx = view.scrollLeft, sy = view.scrollTop;
    renderFit();
    const v2 = fitDlg.querySelector('.ri-fit-view');
    v2.scrollLeft = sx; v2.scrollTop = sy;
    return;
  }
  const b = e.target.closest('[data-fit], [data-fit-pick]');
  if (!b) return;
  if (b.dataset.fitPick !== undefined) { pickOnMap(+b.dataset.fitPick); return; }
  if (b.dataset.fit === 'close') { fitDlg.close(); fit = null; return; }
  if (b.dataset.fit === 'apply') {
    const r = byId(fit.id), out = r && fitTwoPoints(r, fit.pts[0], fit.pts[1], fit.map[0], fit.map[1]);
    if (!out) { toast(t('Os dois pontos estão perto demais. Escolha pontos mais distantes, na imagem e no mapa.'), 'warn', 5000); return; }
    change(r.id, (x) => Object.assign(x, out));
    fitDlg.close();
    fit = null;
    toast(t('Imagem acertada pelos dois pontos'));
  }
}

function onFitInput(e) {
  if (!fit) return;
  const z = e.target.closest('[data-fit-zoom]');
  if (z) { fit.zoom = +z.value; fitDlg.querySelector('.ri-fit-pic').style.width = fit.zoom + '%'; z.parentElement.querySelector('output').textContent = fit.zoom + '%'; return; }
  const n = e.target.closest('[data-fit-n]');
  if (n) { fit.n = +n.dataset.fitN; fitDlg.querySelectorAll('.ri-fit-row').forEach((row, i) => row.classList.toggle('active', i === fit.n)); return; }
  const x = e.target.closest('[data-fit-x], [data-fit-y]');
  if (x) {
    const i = +(x.dataset.fitX ?? x.dataset.fitY), v = parseFloat(String(x.value).replace(',', '.'));
    fit.map[i] = { ...(fit.map[i] || { x: NaN, y: NaN }), [x.dataset.fitX !== undefined ? 'x' : 'y']: v };
    const ready = fit.pts.every(Boolean) && fit.map.every(m => m && Number.isFinite(m.x) && Number.isFinite(m.y));
    fitDlg.querySelector('[data-fit="apply"]').disabled = !ready;
  }
}

// The window steps aside while the point is clicked on the map (Esc gives it back as it was)
function pickOnMap(i) {
  const ed = app.editor, prev = ed.clickHook, keep = fit;
  fitDlg.close();
  toast(t('Clique no mapa onde fica o ponto {0} (Esc cancela)', i + 1), 'ok', 5000);
  const back = () => {
    if (ed.clickHook === hook) ed.clickHook = prev;
    window.removeEventListener('keydown', esc, true);
    if (!byId(keep.id)) { fit = null; return; }                       // (the image was deleted meanwhile, or another project was opened)
    fit = keep; renderFit(); fitDlg.showModal();
  };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); back(); } };
  const hook = (point) => { keep.map[i] = { x: r2(point.x), y: r2(point.y) }; back(); return true; };
  ed.clickHook = hook;
  window.addEventListener('keydown', esc, true);
}

// ---------------------------------------------------------------------------------------------- setup
export function setupRefImages() {
  $('#btnRefImageAdd')?.addEventListener('click', () => addRefImage());
  $('#refImageList')?.addEventListener('click', onListClick);
  bindGroundDrag();
  app.on('project', () => {
    if (panel?.open && !byId(chosen)) chosen = imgs()[0]?.id || null;
    view.sync();
    renderAll();
  });
  app.on('project-change', () => { view.sync(); if (!editing) renderAll(); });
  onLanguageChange(() => { renderAll(); view.sync(); });
  view.sync();
  renderList();
}
