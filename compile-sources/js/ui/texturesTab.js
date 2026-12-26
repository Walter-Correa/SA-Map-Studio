// SPDX-License-Identifier: MPL-2.0
import { t, uiLocale, onLanguageChange } from './i18n.js';
import { attachHoverPreview } from './hoverPreview.js';
// Textures tab: all the game's textures by category, with thumbnails on disk.
// Clicking a texture applies it (SetObjectMaterial) to the chosen indices of the selected objects.
import { TEXTURE_CATEGORIES } from '../world/categories.js';
import { isText, normalizeMaterial } from '../editor/materials.js';
import { app, $, $$, esc, plural, store, toast, modelLabel, showPrompt } from './common.js';
import { addRetex } from './dataDialog.js';
import { openScope, closeScope } from '../editor/undoScope.js';

let filtered = [];
let filter = 'Todas';
let category = store.get('texCategory', '');

export function setupTexturesTab() {
  const texlib = app.texlib;
  $('#btnLoadTextures').onclick = () => { texlib.startIndex(); renderStatus(); };
  $('#btnCancelTextures').onclick = () => texlib.cancelIndex();
  $('#btnTexReindex').onclick = () => { texlib.startIndex(); renderStatus(); };
  texlib.addEventListener('progress', renderStatus);
  let lastRows = 0;
  texlib.addEventListener('thumbs', () => {
    const bg = texlib.bg;
    const el = $('#texThumbs');
    el.hidden = !bg?.running;
    if (bg?.running) el.textContent = `miniaturas ${Math.round(100 * bg.done / Math.max(1, bg.total))}%`;
    if (performance.now() - lastRows > 2500) { lastRows = performance.now(); renderTexRows(); }
  });
  // the titles of the tiles (several texts in one) and the counts are made again in the new language
  onLanguageChange(() => {
    renderStatus();
    texRowsKey = ''; // a hidden list is made again when it shows up
    if (texlib.items.length) { fillCategories(); renderTexRows(true); }
  });
  texlib.addEventListener('state', () => {
    renderStatus();
    if (texlib.state === 'ready') {
      fillCategories();
      filterTextures();
    }
  });
  // only when the list was read from the game: 'state' also comes with each change of the project's own pictures
  texlib.addEventListener('indexed', () => toast(`${plural(texlib.items.length, 'textura pronta', 'texturas prontas')} para usar`));
  const chips = ['Todas', 'Favoritas', 'Recentes', 'No projeto', 'SA-MP', 'Minhas imagens'];
  const box = $('#texChips');
  box.innerHTML = chips.map(c => `<button type="button" class="chip${c === filter ? ' active' : ''}" data-f="${esc(c)}">${esc(c)}</button>`).join('');
  box.onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    filter = b.dataset.f;
    $$('.chip', box).forEach(x => x.classList.toggle('active', x === b));
    filterTextures();
  };
  // The TXD filter shown above the list: a click takes it out of the search
  $('#texMeta').addEventListener('click', (e) => {
    if (!e.target.closest('.tex-txd-pill')) return;
    $('#texSearch').value = $('#texSearch').value.replace(/\btxd:\s*\S*/gi, ' ').replace(/\s+/g, ' ').trim();
    filterTextures();
  });
  $('#texCategory').onchange = () => { category = $('#texCategory').value; store.set('texCategory', category); filterTextures(); };
  let t;
  $('#texSearch').addEventListener('input', () => { clearTimeout(t); t = setTimeout(filterTextures, 150); });
  const list = $('#texList');
  // Scrolling and resizing: at most once per frame and only when the visible rows change
  let rowsRaf = 0;
  const scheduleRows = () => {
    if (rowsRaf) return;
    rowsRaf = requestAnimationFrame(() => { rowsRaf = 0; renderTexRows(false); });
  };
  list.addEventListener('scroll', scheduleRows);
  new ResizeObserver(scheduleRows).observe(list);
  attachHoverPreview(list, '.tile', (tile) => {
    const item = texlib.byKey.get(tile.dataset.key);
    if (!item) return null;
    const img = tile.querySelector('img');
    return {
      src: img && img.getAttribute('src') ? img.getAttribute('src') : '',
      title: tile.querySelector('.tile-name')?.textContent || item.name,
      sub: tile.querySelector('.tile-sub')?.textContent || item.txd,
      large: () => texlib.large(item.txd, item.name),
    };
  });
  // Trying a texture: resting the mouse on a tile shows it on the chosen parts of the selected objects (nothing is saved)
  let trialTimer = 0, trialKey = '';
  list.addEventListener('pointerover', (e) => {
    const tile = e.target.closest('.tile');
    if (!tile || tile.dataset.key === trialKey) return;
    clearTimeout(trialTimer);
    trialTimer = setTimeout(() => { trialKey = tile.dataset.key; showTrial(texlib.byKey.get(tile.dataset.key)); }, 320);
  });
  list.addEventListener('pointerleave', () => { clearTimeout(trialTimer); trialKey = ''; endTrial(); });
  $('#texTrial').checked = store.get('texTrial', true);
  $('#texTrial').onchange = (e) => { store.set('texTrial', e.target.checked); if (!e.target.checked) endTrial(); };
  $('#btnTexBrush').onclick = () => setBrush(brushOn ? false : true);
  app.editor.slotHook = brushClick;
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && brushOn && !document.querySelector('dialog[open]:not(.docked)')) setBrush(false); });
  list.addEventListener('click', async (e) => {
    const tile = e.target.closest('.tile'); if (!tile) return;
    const item = texlib.byKey.get(tile.dataset.key); if (!item) return;
    if (e.target.closest('[data-act="sametxd"]')) { showTxd(item.txd); return; }
    if (e.target.closest('[data-act="alias"]')) {
      const aliases = store.get('texFavAliases', {});
      const cur = aliases[item.key] || '';
      const val = await showPrompt({
        title: 'Apelido da textura',
        desc: `Defina um apelido para a textura ${item.name} (${item.txd}):`,
        value: cur,
        placeholder: 'Ex: Concreto escuro calçada'
      });
      if (val !== null) nameTexture(item.key, val);
      return;
    }
    if (e.target.closest('.fav')) { toggleFav(item.key); return; }
    endTrial();
    // a tool waits for a texture (the finishes of the room builder): it takes this one
    if (app.texturePick) { app.texturePick({ model: item.model, txd: item.txd, texture: item.name }); return; }
    if (app.textureTarget?.({ model: item.model, txd: item.txd, texture: item.name })) return;       // (the terrain being changed in Montar)
    if (brushOn) { setBrushTexture({ model: item.model, txd: item.txd, texture: item.name }); return; }
    applyLibraryTexture(item);
  });
  app.editor.addEventListener('selection', updateTarget);
  app.editor.addEventListener('slot', updateTarget);
  app.on('project-change', () => { if (filter === 'No projeto') filterTextures(); else renderTexRows(); });
  // Opens the saved index, if it exists (no click needed). The first time, it starts on its own.
  texlib.tryCache().then(ok => {
    renderStatus();
    if (ok) { fillCategories(); filterTextures(); }
    else if (store.get('autoIndexTextures', true)) setTimeout(() => { if (texlib.state === 'none') texlib.startIndex(); }, 1500);
  });
  renderStatus();
}

function fillCategories() {
  const items = app.texlib.items;
  const sel = $('#texCategory');
  const cats = [...TEXTURE_CATEGORIES];
  for (const c of new Set(items.map(i => i.category))) if (!cats.includes(c)) cats.push(c);
  sel.innerHTML = `<option value="">Todas as categorias (${items.length.toLocaleString(uiLocale())})</option>` +
    cats.map(c => [c, items.filter(i => i.category === c).length]).filter(([, n]) => n)
      .map(([c, n]) => `<option value="${esc(c)}">${esc(c)} (${n.toLocaleString(uiLocale())})</option>`).join('');
  if (![...sel.options].some(o => o.value === category)) category = '';
  sel.value = category;
}

function renderStatus() {
  const texlib = app.texlib;
  const st = texlib.state;
  const loading = st === 'loading';
  // During an update the old list stays usable
  const usable = texlib.items.length > 0;
  $('#texBrowser').hidden = !usable;
  $('#texStatus').hidden = st === 'ready' || (usable && !loading);
  $('#texStatus').classList.toggle('compact', usable);
  $('#texBar').hidden = !loading;
  $('#btnLoadTextures').hidden = loading;
  $('#btnCancelTextures').hidden = !loading;
  const { done, total } = texlib.progress;
  const text = $('#texStatusText');
  if (loading) {
    $('#texBarFill').style.width = (100 * done / Math.max(1, total)) + '%';
    text.textContent = `Lendo as texturas do jogo e preparando as miniaturas: ${done.toLocaleString(uiLocale())} de ${total.toLocaleString(uiLocale())} arquivos. Pode continuar editando. Só acontece uma vez.`;
  } else if (st === 'error') text.textContent = 'Não consegui ler as texturas. Tente de novo.';
  else text.textContent = 'Para trocar texturas, o editor lista as texturas do jogo e guarda miniaturas no disco. Roda em segundo plano e só é preciso fazer uma vez.';
}

// The nickname of a texture ('': none): one with a nickname is a favorite too
export function nameTexture(key, name) {
  const aliases = store.get('texFavAliases', {});
  if (name) aliases[key] = name; else delete aliases[key];
  store.set('texFavAliases', aliases);
  if (name && !store.get('texFavs', []).includes(key)) toggleFav(key); else renderTexRows();
}
export function toggleFav(key) {
  const favs = new Set(store.get('texFavs', []));
  favs.has(key) ? favs.delete(key) : favs.add(key);
  store.set('texFavs', [...favs]);
  if (filter === 'Favoritas') filterTextures(); else renderTexRows();
}

// Every texture of a TXD: the search becomes txd:name, on the Todas filter
function showTxd(txd) {
  $('#texSearch').value = `txd:${String(txd).toLowerCase()}`;
  if (filter !== 'Todas') { filter = 'Todas'; $$('.chip', $('#texChips')).forEach(x => x.classList.toggle('active', x.dataset.f === filter)); }
  filterTextures();
}

export function filterTextures() {
  const texlib = app.texlib;
  if (!texlib.items.length) return;
  let q = $('#texSearch').value.trim().toLowerCase();
  let txdWord = null;
  // txd:name (also "txd: name"): that TXD, or the TXDs whose name has it; a TXD is looked for in every category
  q = q.replace(/\btxd:\s*(\S*)/g, (_, v) => { if (v) txdWord = v; return ' '; }).trim();
  const aliases = store.get('texFavAliases', {});
  let list = texlib.items;
  if (txdWord) {
    const exact = list.filter(i => i.txd.toLowerCase() === txdWord);
    list = exact.length ? exact : list.filter(i => i.txd.toLowerCase().includes(txdWord));
  }
  if (filter === 'Favoritas') { const f = new Set(store.get('texFavs', [])); list = list.filter(i => f.has(i.key)); }
  else if (filter === 'Recentes') { const r = store.get('texRecent', []); const order = new Map(r.map((k, i) => [k, i])); list = list.filter(i => order.has(i.key)).sort((a, b) => order.get(a.key) - order.get(b.key)); }
  else if (filter === 'No projeto') {
    const used = new Set();
    for (const o of app.project.objects) for (const m of o.materials || []) if (!isText(m) && m.texture) used.add(String(m.txd).toLowerCase() + '/' + String(m.texture).toLowerCase());
    list = list.filter(i => used.has(i.key));
  } else if (filter === 'SA-MP') list = list.filter(i => i.samp);
  else if (filter === 'Minhas imagens') list = list.filter(i => i.custom);
  if (category && !txdWord) list = list.filter(i => i.category === category);
  if (q) {
    const words = q.split(/\s+/);
    list = list.filter(i => {
      const alias = (aliases[i.key] || '').toLowerCase();
      const name = i.name.toLowerCase();
      const txd = i.txd.toLowerCase();
      return words.every(w => alias.includes(w) || name.includes(w) || txd.includes(w));
    });
  }
  filtered = list;
  $('#texMeta').innerHTML = esc(plural(list.length, 'textura', 'texturas')) + (txdWord
    ? ` <button type="button" class="tex-txd-pill" title="Tirar o filtro de TXD">TXD: ${esc(txdWord)}<svg><use href="#i-x"/></svg></button>` : '');
  $('#texList').scrollTop = 0;
  renderTexRows();
}

function layout() {
  const list = $('#texList');
  const tileW = Math.max(60, (list.clientWidth - 20 - 12) / 3);
  return { rowH: Math.round(tileW + 71), cols: 3 };   // (the name and the texture dictionary in up to two lines each)
}

// Current texture of the first chosen index (to mark in the list)
function activeKey() {
  const o = app.editor.selectedObjects()[0]?.item;
  const i = app.editor.matSel[0];
  if (!o || i === undefined) return null;
  const m = (o.materials || []).find(x => x.index === i);
  return m && !isText(m) && m.texture && m.texture !== 'none' ? String(m.txd).toLowerCase() + '/' + String(m.texture).toLowerCase() : null;
}

let texRowsKey = '';

// force = false: does not recreate the blocks if the visible slice and the number of columns stay the same
export function renderTexRows(force = true) {
  const texlib = app.texlib;
  const list = $('#texList');
  if (!list || list.offsetParent === null || !texlib.items.length) return;
  const { rowH, cols } = layout();
  const inner = list.firstElementChild;
  const rows = Math.ceil(filtered.length / cols);
  inner.style.height = rows * rowH + 'px';
  const start = Math.max(0, Math.floor(list.scrollTop / rowH) - 2);
  const end = Math.min(rows, Math.ceil((list.scrollTop + list.clientHeight) / rowH) + 2);
  const key = `${start}:${end}:${cols}:${rowH}:${filtered.length}`;
  if (force === false && key === texRowsKey) return;
  texRowsKey = key;
  const favs = new Set(store.get('texFavs', []));
  const aliases = store.get('texFavAliases', {});
  const active = activeKey();
  const frag = document.createDocumentFragment();
  const keys = [];
  for (let r = start; r < end; r++) {
    const row = document.createElement('div');
    row.className = 'tile-row';
    row.style.top = r * rowH + 'px';
    for (let c = 0; c < cols; c++) {
      const item = filtered[r * cols + c];
      if (!item) break;
      keys.push(item.key);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile' + (item.key === active ? ' active' : '');
      tile.dataset.key = item.key;
      const alias = aliases[item.key];
      const isFav = favs.has(item.key);
      // Multiple lines: each translated here (the whole title is not a key)
      tile.title = [alias ? `[${alias}]` : '', item.name, t('TXD: {0} (modelo {1})', item.txd, item.model),
        item.alpha ? t('{0}×{1}, com transparência', item.w, item.h) : `${item.w}×${item.h}`, t(item.category)].filter(Boolean).join('\n');
      const url = texlib.thumbUrl(item.txd, item.name);
      const displayName = alias || item.name;
      const displaySub = alias ? `${item.name} (${item.txd})` : item.txd;
      tile.innerHTML = `${url ? `<img src="${url}" alt="" decoding="async">` : '<span class="tile-ph"></span>'}
        <div class="tile-name" title="${esc(item.name)}">${esc(displayName)}</div>
        <div class="tile-sub" role="button" data-act="sametxd" title="Ver todas as texturas deste TXD">${esc(displaySub)}</div>
        <span class="tile-actions${isFav || alias ? ' show' : ''}">
          <span class="btn-alias" role="button" data-act="sametxd" title="Ver todas as texturas deste TXD"><svg><use href="#i-search"/></svg></span>
          <span class="btn-alias${alias ? ' has-alias' : ''}" role="button" data-act="alias" title="${alias ? 'Apelido: ' + esc(alias) : 'Definir apelido'}"><svg><use href="#i-edit"/></svg></span>
          <span class="fav${isFav ? ' on' : ''}" role="button" aria-label="Favoritar textura"><svg><use href="#i-star"/></svg></span>
        </span>`;
      if (!url) {
        const ph = tile.firstElementChild;
        texlib.thumb(item.txd, item.name, (u) => {
          if (!u || !ph.isConnected) return;
          const img = document.createElement('img'); img.src = u; img.alt = ''; ph.replaceWith(img);
        });
      }
      row.appendChild(tile);
    }
    frag.appendChild(row);
  }
  inner.replaceChildren(frag);
  texlib.keepThumbs(keys);
}

export function updateTarget() {
  const el = $('#texTarget');
  if (!el) return;
  if (brushOn) {
    const b = brush && app.texlib.byKey.get(`${String(brush.txd).toLowerCase()}/${String(brush.texture).toLowerCase()}`);
    el.className = 'tex-target ready brush';
    el.textContent = brush ? t('Pincel com {0}: clique nas partes dos objetos do projeto para pintar.', b?.name || brush.texture) : 'Pincel ligado: escolha uma textura na lista ou use Alt + clique numa parte para pegar a textura dela.';
    renderTexRows();
    return;
  }
  const objs = app.editor.selectedObjects();
  const idx = app.editor.matSel;
  if (objs.length && idx.length) {
    el.className = 'tex-target ready';
    el.innerHTML = `${idx.length > 1 ? 'Aplicar nos índices' : 'Aplicar no índice'} <b>${idx.join(', ')}</b> de ${objs.length > 1 ? plural(objs.length, 'objeto', 'objetos') : esc(modelLabel(objs[0].item.model))}.`;
  } else if (objs.length) {
    el.className = 'tex-target';
    el.innerHTML = 'Escolha os índices no inspetor (à direita) ou use a ferramenta Textura (T) e clique na parte do objeto.';
  } else {
    el.className = 'tex-target';
    el.innerHTML = 'Selecione um objeto do projeto para trocar a textura dele.';
  }
  renderTexRows();
}

// Singleplayer: the texture of the model's slot is replaced in the whole map (every object that uses it), not only in the selected one
async function applyGlobalTexture(item, objs, indices) {
  const slots = await app.models.slots(objs[0].item.model);
  let done = 0;
  for (const i of indices) {
    const slot = slots[i];
    if (!slot?.texture || !slot.txd) continue;
    addRetex(String(slot.txd).toLowerCase(), String(slot.texture).toLowerCase(), item.txd, item.name);
    done++;
  }
  toast(done ? `${item.name} vai trocar a textura em todo o mapa (veja em Dados)` : 'Esse índice não tem textura para trocar', done ? 'ok' : 'warn', 5000);
}

export function applyLibraryTexture(item) {
  const ed = app.editor;
  const objs = ed.selectedObjects();
  if (!objs.length) { toast('Selecione um objeto do projeto primeiro', 'warn'); return; }
  const global = app.project?.mode === 'sp' && $('#texGlobal')?.checked;
  let indices = ed.matSel;
  if (!indices.length) {
    const n = ed.slotInfo(objs[0].item.model).length;
    if (n <= 1) { indices = [0]; ed.setMatSel([0]); }
    else { toast(`Esse objeto tem ${n} índices de material. Marque quais vão receber a textura no inspetor, ou use a ferramenta Textura (T) e clique na parte.`, 'warn', 6000); return; }
  }
  if (global) { applyGlobalTexture(item, objs, indices); return; }
  let uids = objs.map(s => s.uid);
  if (app.project?.mode !== 'sp' && $('#texSameModel')?.checked) {
    // the same indices of every object of the project with the model of a selected one
    const models = new Set(objs.map(s => s.item.model));
    const proj = objs[0].project;
    uids = [...new Set([...uids, ...proj.objects.filter(o => models.has(o.model)).map(o => o.uid)])];
  }
  const n = ed.applyTexture(uids, indices, { model: item.model, txd: item.txd, texture: item.name });
  const rec = store.get('texRecent', []).filter(k => k !== item.key);
  rec.unshift(item.key);
  store.set('texRecent', rec.slice(0, 80));
  const where = indices.join(', ');
  if (indices.length > 1) toast(n > 1 ? `${item.name} aplicada nos índices ${where} de ${plural(n, 'objeto', 'objetos')}` : `${item.name} aplicada nos índices ${where}`);
  else toast(n > 1 ? `${item.name} aplicada no índice ${where} de ${plural(n, 'objeto', 'objetos')}` : `${item.name} aplicada no índice ${where}`);
}

// ------------------------------------------------------------------------------------------------ trying, brush, eyedropper

let trial = null;          // uids of the objects showing a texture that is only being tried
let trialHighlight = false;

function showTrial(item) {
  const ed = app.editor;
  if (!item || brushOn || !$('#texTrial')?.checked) return;
  const objs = ed.selectedObjects();
  const idx = ed.matSel;
  if (!objs.length || !idx.length || ed.dragging) return;
  endTrial();
  for (const s of objs) {
    const mats = (s.item.materials || []).filter(m => !idx.includes(m.index));
    for (const i of idx) {
      const prev = (s.item.materials || []).find(m => m.index === i);
      mats.push(normalizeMaterial({ index: i, model: item.model, txd: item.txd, texture: item.name, color: prev && !isText(prev) ? prev.color : '0' }));
    }
    ed.syncOne(s.project, 'objects', { ...s.item, materials: mats.sort((a, b) => a.index - b.index) });
  }
  trial = objs.map(s => s.uid);
  trialHighlight = !!ed.highlightOff;
  ed.highlightOff = true;                                   // the orange mark of the parts would hide the texture
  ed.updateSlotHighlight();
}

export function endTrial() {
  if (!trial) return;
  const ed = app.editor;
  for (const uid of trial) {
    const p = ed.findProjectOf(uid);
    const o = p?.find(uid);
    if (o) ed.syncOne(p, 'objects', o);
  }
  trial = null;
  ed.highlightOff = trialHighlight;
  ed.updateSlotHighlight();
  ed.refreshSelectionBoxes();
}

let brushOn = false;
let brush = null;          // { model, txd, texture } the brush paints with

function setBrush(on) {
  brushOn = !!on;
  if (brushOn) openScope('textures'); else closeScope('textures');
  $('#btnTexBrush')?.setAttribute('aria-pressed', String(brushOn));
  if (brushOn) { endTrial(); app.editor.setMode('texture'); toast('Pincel ligado: clique nas partes dos objetos para pintar. Esc desliga.', 'ok', 4000); }
  updateTarget();
}

function setBrushTexture(b) {
  brush = b;
  const rec = store.get('texRecent', []);
  const key = `${String(b.txd).toLowerCase()}/${String(b.texture).toLowerCase()}`;
  store.set('texRecent', [key, ...rec.filter(k => k !== key)].slice(0, 80));
  updateTarget();
}

// A click of the Texture tool while the brush is on: paints the part under the mouse, or (Alt) takes its texture
function brushClick(hit, e) {
  if (!brushOn) return false;
  const ed = app.editor;
  if (!hit) return true;
  const k = hit.face ? hit.face.materialIndex : 0;
  const slots = hit.object.userData.slots || [0];
  const index = slots[k] ?? slots[0] ?? 0;
  const uid = hit.object.userData.uid;
  const p = uid ? ed.findProjectOf(uid) : null;
  const item = p?.kindOf(uid) === 'objects' ? p.find(uid) : null;
  if (e.altKey) {
    // eyedropper: the swapped texture of that part, or the model's own one
    const own = item?.materials?.find(m => m.index === index && !isText(m) && m.texture && m.texture !== 'none');
    if (own) { setBrushTexture({ model: own.model, txd: own.txd, texture: own.texture }); toast(t('Pincel com {0}', own.texture)); return true; }
    const model = item ? item.model : hit.object.userData.instance?.id;
    const slot = model !== undefined ? ed.slotInfo(model)[index] : null;
    if (slot?.texture && slot.txd) { setBrushTexture({ model, txd: slot.txd, texture: slot.texture }); toast(t('Pincel com {0}', slot.texture)); }
    else toast('Essa parte não tem textura para pegar', 'warn');
    return true;
  }
  if (!item) { toast('O pincel pinta só objetos do projeto', 'warn'); return true; }
  if (ed.isProjectReadonly(p)) { toast('Esse projeto está como não editável', 'warn'); return true; }
  if (!brush) { toast('Escolha uma textura na lista para o pincel', 'warn'); return true; }
  ed.applyTexture([uid], [index], brush);
  return true;
}
