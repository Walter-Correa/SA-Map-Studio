// SPDX-License-Identifier: MPL-2.0
// Takes models of the game out to other programs, from the selection (objects, vehicles, actors, buildings of the map) or from the catalog: the
// original files (.dff, .txd, .col), a .glb with the textures for Blender (one model, or all the selected items where they are) and the pictures
// as .png. Everything goes to a folder of exported/extracted, which opens at the end. The files of the game are only read.
import * as THREE from 'three';
import { app, esc, store, toast } from './common.js';
import { t } from './i18n.js';
import { iplQuaternion } from '../world/models.js';
import { modelCol } from '../world/collision.js';
import { parseDff } from '../formats/dff.js';
import { parseTxd, decodeToRGBA } from '../formats/txd.js';
import { writePng, writeGlb } from '../formats/glbwrite.js';

const KINDS = ['objects', 'vehicles', 'actors', 'pickups'];
const isOwn = (def) => def.source === 'samsp-custom';
const niceName = (def) => (isOwn(def) ? String(def.name) : def.model);

// ---------------------------------------------------------------------------------------------- what is selected

// [{ def, node (as it is on the map) or null, inst, lod (the def of its far version, an own model: a piece of a sculpted terrain) }]
function selectedItems() {
  const ed = app.editor;
  if (ed.worldSelection.length) return ed.worldSelection.map(inst => ({ def: inst.def, inst, node: app.streamer.shown.get(inst.index) || null }));
  return itemsOf(ed.selection);
}
export function itemsOf(uids) {
  const ed = app.editor;
  return uids.map((uid) => {
    const item = ed.project.find(uid), kind = ed.project.kindOf(uid);
    const def = item && KINDS.includes(kind) && app.gd.models.get(kind === 'actors' ? item.skin : item.model);
    const lod = item?.lod && item.lod.of === item.model ? app.gd.models.get(item.lod.model) : null;
    return def && app.gd.entries.has(String(def.model).toLowerCase() + '.dff') ? { def, node: ed.nodes.get(uid) || null, kind, lod: lod && isOwn(lod) ? lod : null } : null;
  }).filter(Boolean);
}
export const extractButton = () => {
  const n = selectedItems().length;
  return n ? `<button type="button" class="btn block" data-extract="sel" title="${esc(t('Salva os arquivos do modelo (.dff, .txd, .col), um .glb para o Blender e as texturas em .png'))}"><svg><use href="#i-download"/></svg>${esc(n > 1 ? t('Exportar os {0} modelos', n) : t('Exportar o modelo'))}</button>` : '';
};

// ---------------------------------------------------------------------------------------------- pictures

// The pixels of a texture as the graphics card has it (the textures of the game stay packed there), row by row from the top
let copier = null;
function texturePixels(tex) {
  const { width, height } = tex.image || {};
  if (!width || !height) return null;
  if (!copier) {
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { map: { value: null } },
      vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: 'uniform sampler2D map; out vec4 px; void main() { px = texelFetch( map, ivec2( gl_FragCoord.xy ), 0 ); }' });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const quad = new THREE.Mesh(geo, mat);
    quad.frustumCulled = false;
    copier = { mat, quad, scene: new THREE.Scene().add(quad), camera: new THREE.Camera() };
  }
  const r = app.vp.renderer, target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }), was = r.getRenderTarget(), rgba = new Uint8Array(width * height * 4);
  copier.mat.uniforms.map.value = tex;
  try {
    r.setRenderTarget(target);
    r.render(copier.scene, copier.camera);
    r.readRenderTargetPixels(target, 0, 0, width, height, rgba);
  } finally { r.setRenderTarget(was); target.dispose(); copier.mat.uniforms.map.value = null; }
  return { width, height, rgba };
}

// How the see-through part of a picture is: none, cut (leaves, grids) or soft (glass, smoke)
function alphaOf({ rgba }) {
  let holes = 0, soft = 0;
  for (let i = 3; i < rgba.length; i += 4) { if (rgba[i] < 250) holes++; if (rgba[i] > 16 && rgba[i] < 240) soft++; }
  return !holes ? 'none' : soft * 4 > rgba.length * 0.3 ? 'soft' : 'cut';
}

// ---------------------------------------------------------------------------------------------- the .glb

const shown = (o, top) => { for (let x = o; x && x !== top; x = x.parent) if (!x.visible) return false; return true; };
const unique = (name, taken) => { let n = name, k = 2; while (taken.has(n.toLowerCase())) n = `${name}_${k++}`; taken.add(n.toLowerCase()); return n; };

// items: [{ name, node, position, quaternion, scale, extras }]; light: with the light that the model has painted on its vertices
async function sceneGlb(items, { light, copyright }) {
  const scene = { images: [], materials: [], meshes: [], nodes: [] }, images = new Map(), mats = new Map(), meshes = new Map(), taken = new Set(), texNames = new Set();
  const image = async (tex) => {
    if (!images.has(tex.uuid)) {
      const px = texturePixels(tex);
      images.set(tex.uuid, px ? { at: scene.images.push({ name: unique(tex.name || 'texture', texNames), png: await writePng(px) }) - 1, alpha: alphaOf(px) } : null);
    }
    return images.get(tex.uuid);
  };
  const material = async (m) => {
    if (!mats.has(m.uuid)) {
      const im = m.map ? await image(m.map) : null, seen = m.transparent || m.alphaTest > 0 ? im?.alpha || 'none' : 'none', glass = m.opacity < 1 || m.blending === THREE.AdditiveBlending;
      const c = m.color || { r: 1, g: 1, b: 1 };
      mats.set(m.uuid, scene.materials.push({ name: unique(im ? scene.images[im.at].name : 'color', taken), color: [c.r, c.g, c.b, m.opacity ?? 1], image: im ? im.at : -1,
        alpha: glass || seen === 'soft' ? 'BLEND' : seen === 'cut' ? 'MASK' : 'OPAQUE', cutoff: 0.5, bothSides: m.side === THREE.DoubleSide }) - 1);
    }
    return mats.get(m.uuid);
  };
  const mesh = async (o, name) => {
    const list = [].concat(o.material), key = o.geometry.uuid + '|' + list.map(m => m.uuid).join('|');
    if (!meshes.has(key)) {
      const pos = o.geometry.getAttribute('position'), uv = o.geometry.getAttribute('uv'), col = light && o.geometry.getAttribute('color'), n = pos.count;
      let normal = o.geometry.getAttribute('normal');
      if (!normal) { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); if (o.geometry.index) g.setIndex(o.geometry.index); g.computeVertexNormals(); normal = g.getAttribute('normal'); }
      const flat = (a, size) => { const out = new Float32Array(n * size); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = k < a.itemSize ? a.getComponent(i, k) : 1; return out; };
      const index = o.geometry.index ? o.geometry.index.array : Uint32Array.from({ length: n }, (_, i) => i);
      const groups = Array.isArray(o.material) ? o.geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }], parts = [];
      for (const g of groups) {
        const m = list[g.materialIndex];
        if (!m || !g.count || m.visible === false) continue;
        parts.push({ indices: index.slice(g.start, g.start + g.count), material: await material(m) });
      }
      meshes.set(key, parts.length ? scene.meshes.push({ name, positions: flat(pos, 3), normals: flat(normal, 3), uvs: uv && flat(uv, 2), colors: col ? flat(col, 4) : null, parts }) - 1 : -1);
    }
    return meshes.get(key);
  };
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), rel = new THREE.Matrix4();
  for (const it of items) {
    const node = it.node;
    node.updateWorldMatrix(true, true);
    const back = node.matrixWorld.clone().invert(), children = [];
    const list = [];
    node.traverse((o) => { if (o.isMesh && !o.userData.noPick && !o.userData.isLabel && o.geometry?.getAttribute('position') && shown(o, node)) list.push(o); });
    for (const o of list) {
      const at = await mesh(o, it.name);
      if (at < 0) continue;
      rel.multiplyMatrices(back, o.matrixWorld).decompose(p, q, s);
      children.push({ name: o.name || it.name, mesh: at, position: p.toArray(), quaternion: q.toArray(), scale: s.toArray() });
    }
    if (!children.length) continue;
    const own = { name: it.name, position: it.position, quaternion: it.quaternion, scale: it.scale, extras: it.extras };
    const only = children.length === 1 && children[0], still = only && !only.position.some(v => Math.abs(v) > 1e-6) && Math.abs(only.quaternion[3]) > 0.999999 && only.scale.every(v => Math.abs(v - 1) < 1e-6);
    scene.nodes.push(still ? { ...own, mesh: only.mesh } : { ...own, children });
  }
  return scene.nodes.length ? writeGlb(scene, { copyright }) : null;
}

// ---------------------------------------------------------------------------------------------- the files

// Sends files to a folder of exported/extracted: [[path inside the folder, bytes]]
async function send(folder, files, open = false) {
  const head = new TextEncoder().encode(JSON.stringify({ folder, open, files: files.map(([path, b]) => [path, b.length]) })), size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, head.length, true);
  const r = await fetch('/api/export/files', { method: 'POST', body: new Blob([size, head, ...files.map(f => f[1])]) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'write');
  return j.path;
}

const asFile = (name) => String(name).replace(/[^\w\-. ()]+/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60) || 'modelo';

async function originals(def, { files, png }) {
  const gd = app.gd, out = [], name = asFile(niceName(def)), dff = await gd.readEntry(def.model + '.dff');
  if (files && dff) out.push([name + '.dff', new Uint8Array(dff)]);
  const chain = app.models.chainNames(def.txd), txds = [];
  for (const n of chain) { const b = await gd.readEntry(n + '.txd'); if (b) txds.push([isOwn(def) && n === String(def.txd).toLowerCase() ? name : n, b]); }
  if (files) {
    for (const [n, b] of txds) out.push([asFile(n) + '.txd', new Uint8Array(b)]);
    const col = def.type === 'cars' ? null : await modelCol(gd, def).catch(() => null);           // (the collision of a vehicle is inside its .dff)
    if (col) out.push([name + '.col', new Uint8Array(col.buffer, col.block.pos, col.block.size).slice()]);
  }
  if (png && dff) {
    const used = new Set();
    for (const g of parseDff(dff).geometries) for (const m of g.materials || []) if (m.texture) used.add(String(m.texture.name || m.texture).toLowerCase());
    if (def.type === 'cars') { const b = await gd.fs.read('models/generic/vehicle.txd').catch(() => null); if (b) txds.push(['vehicle', b]); }
    for (const [n, b] of txds) for (const tex of parseTxd(b)) {
      if (!used.delete(String(tex.name).toLowerCase())) continue;
      const { width, height } = tex.mips[0];
      out.push([`textures/${asFile(n)}/${asFile(tex.name)}.png`, await writePng({ width, height, rgba: decodeToRGBA(tex) })]);
    }
  }
  return out;
}

// The node of a model that is not on the map (or of a person, who is there in a pose)
async function freshNode(def) {
  await app.models.getModel(def.id);
  return app.models.instantiate(def.id, true);
}

export async function run(items, opts, say) {
  // (the files of the far versions of the pieces go too)
  const defs = [...new Map([...items.map(i => [i.def.id, i.def]), ...items.filter(i => i.lod).map(i => [i.lod.id, i.lod])]).values()], many = items.length > 1;
  const folder = asFile(many ? t('{0} e mais {1}', niceName(items[0].def), items.length - 1) : niceName(items[0].def));
  let path = '', sent = 0;
  if (opts.files || opts.png) for (const [i, def] of defs.entries()) {
    say(t('Lendo os arquivos: {0} de {1}', i + 1, defs.length));
    const files = await originals(def, opts);
    if (files.length) { path = await send(folder, files); sent += files.length; }
  }
  if (opts.glb) {
    say(t('Montando o .glb'));
    const { glb } = await glbOf(items, opts);
    if (glb) { path = await send(folder, [[folder + '.glb', glb]]); sent++; }
  }
  if (!sent) throw new Error('empty');
  if (opts.open !== false) await send(folder, [], true);              // (the folder opens in the Explorer, but not over what the user does while an AI works)
  return { path, sent };
}

// The items in one .glb, where they are among themselves. Gives { glb (null: there is nothing in it), mid: the place of the map its middle has (opts.keep: 0, 0, 0) }
export async function glbOf(items, opts) {
  const many = items.length > 1;
  let mid = [0, 0, 0];
  const list = [], q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), places = [];
  for (const it of items) {
    const fresh = !it.node || it.kind === 'actors', node = fresh ? await freshNode(it.def) : it.node;
    if (!node) continue;
    const e = { name: niceName(it.def), node, extras: { model: it.def.id } };
    if (many) {
      if (it.inst && fresh) { p.set(it.inst.x, it.inst.y, it.inst.z); iplQuaternion(it.inst, q); s.set(1, 1, 1); } else (it.node || node).matrixWorld.decompose(p, q, s);
      if (fresh && it.kind === 'actors') q.multiply(node.quaternion);
      Object.assign(e, { position: p.toArray(), quaternion: q.toArray(), scale: s.toArray() });
      places.push(e.position);
      e.extras.position = e.position.map(v => +v.toFixed(4));
    } else if (fresh) e.quaternion = node.quaternion.toArray();
    list.push(e);
  }
  // the scene around the origin: far from it, the programs lose precision and the camera does not find the models
  if (places.length && !opts.keep) {
    mid = [0, 1].map(k => Math.round((Math.min(...places.map(v => v[k])) + Math.max(...places.map(v => v[k]))) / 2)).concat(Math.floor(Math.min(...places.map(v => v[2]))));
    for (const e of list) e.position = e.position.map((v, k) => v - mid[k]);
  }
  return { glb: await sceneGlb(list, { light: opts.light, copyright: items.every(i => isOwn(i.def)) ? '' : 'Rockstar Games (Grand Theft Auto: San Andreas)' }), mid };
}

// ---------------------------------------------------------------------------------------------- the window

const CHOICES = [
  ['files', 'Arquivos originais (.dff, .txd e .col)', 'Os arquivos do jogo, sem mudança', true],
  ['glb', 'Modelo para o Blender (.glb)', 'Um arquivo só, com texturas, transparência e o tamanho real em metros', true],
  ['png', 'Texturas em .png', 'As imagens que o modelo usa, com a transparência', true],
  ['light', 'Levar ao .glb a luz pintada no modelo', 'As sombras e a luz que o jogo guarda nas cores dos vértices', false],
  ['keep', 'Manter no .glb as coordenadas do mapa', 'Desligada, o conjunto fica em volta do centro da cena, mais fácil de abrir', false],
];
let dlg = null;
function openExtract(items) {
  if (!items.length) return;
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'dialog narrow'; dlg.id = 'dlgExtract'; dlg.setAttribute('translate', 'no');
    document.body.append(dlg);
    dlg.addEventListener('cancel', (e) => { if (dlg.dataset.busy) e.preventDefault(); });
  }
  const many = items.length > 1, names = [...new Set(items.map(i => niceName(i.def)))], saved = store.get('extract', {});
  dlg.innerHTML = `<div class="dialog-body">
    <header class="dialog-head"><h2>${esc(many ? t('Exportar modelos') : t('Exportar o modelo'))}</h2><button type="button" class="btn icon" data-x aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></header>
    <p class="ex-names"><b>${esc(names.slice(0, names.length > 7 ? 6 : 7).join(', '))}</b>${names.length > 7 ? ' ' + esc(t('e mais {0} modelos', names.length - 6)) : ''}</p>
    ${CHOICES.filter(c => c[0] !== 'keep' || many).map(([id, name, note, first]) => `<label class="check ex-choice"><input type="checkbox" data-ex="${id}"${saved[id] ?? first ? ' checked' : ''}><span>${esc(t(name))}<small>${esc(t(note))}</small></span></label>`).join('')}
    <p class="insp-note">${esc(t('Os modelos e as texturas do jogo pertencem à Rockstar Games. Use para estudar e para os seus mods, sem vender nem distribuir os originais.'))}</p>
    <footer class="dialog-foot"><span class="ex-say" role="status"></span><button type="button" class="btn primary" data-go><svg><use href="#i-download"/></svg>${esc(t('Exportar'))}</button></footer>
  </div>`;
  const box = (id) => dlg.querySelector(`[data-ex="${id}"]`), go = dlg.querySelector('[data-go]'), say = (text) => { dlg.querySelector('.ex-say').textContent = text; };
  const sync = () => { go.disabled = !['files', 'glb', 'png'].some(id => box(id).checked); for (const id of ['light', 'keep']) if (box(id)) box(id).disabled = !box('glb').checked; };
  dlg.querySelector('[data-x]').onclick = () => { if (!dlg.dataset.busy) dlg.close(); };
  dlg.onchange = sync;
  sync();
  go.onclick = async () => {
    const opts = Object.fromEntries(CHOICES.map(([id]) => [id, !!box(id)?.checked]));
    store.set('extract', { ...saved, ...Object.fromEntries(CHOICES.filter(([id]) => box(id)).map(([id]) => [id, opts[id]])) });
    dlg.dataset.busy = '1'; go.disabled = true;
    try {
      const { path } = await run(items, opts, say);
      dlg.close();
      toast(t('Modelo salvo em {0}', path), 'ok', 7000);
    } catch (err) {
      console.warn('model export', err);
      say('');
      toast(err?.message === 'empty' ? t('Não consegui ler os arquivos deste modelo.') : t('Não foi possível salvar: {0}', err?.message || err), 'warn', 7000);
    }
    delete dlg.dataset.busy;
    sync();
  };
  dlg.showModal();
}

export function setupModelExport() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-extract]');
    if (!b) return;
    if (b.dataset.extract === 'sel') openExtract(selectedItems());
    else { const def = app.gd.models.get(+b.dataset.extract); if (def) openExtract([{ def, node: null }]); }
  });
}
