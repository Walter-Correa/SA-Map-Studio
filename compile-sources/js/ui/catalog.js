// SPDX-License-Identifier: MPL-2.0
// Objects tab: catalog with categories (Furniture, Beach, Buildings...), origin (SA-MP, Los Santos...),
// favorites, recents and thumbnails stored on disk.
import { attachHoverPreview } from './hoverPreview.js';
import { brushTakes } from './brush.js';
import { startSpin } from '../editor/spinPreview.js';
import { OBJECT_CATEGORIES, REGIONS } from '../world/categories.js';
import { getSkinLabel } from '../world/actors.js';
import { PREDEFINED_PICKUPS } from '../world/pickups.js';
import { app, $, $$, esc, plural, store, showPrompt, modelSizeText, wrapSelect } from './common.js';

import { uiLocale, onLanguageChange } from './i18n.js';
import { modelSizes, sizeClassOf } from '../world/modelSizes.js';
import { listPrefabs, insertPrefab, deletePrefab, renamePrefab, editPrefab, prefabFromPawn, prefabThumbModel, prefabModels, prefabIcon } from './prefabs.js';
let catalog = [];
let sizeFilter = '', sizes = null;                 // model id -> [dx, dy, dz] (read from the collisions when first needed)
// The big grid by default. Before, the list ('m') was saved on every start even without a choice, so a saved 'm' only
// counts once a size button has been clicked (catViewPicked); a saved 's' or 'l' was always a choice.
let view = (() => {
  const v = store.get('catView', '');
  if (v === 's' || v === 'l' || (v === 'm' && store.get('catViewPicked', false))) return v;
  return 'l';
})();
// Row height and columns of the list: compact list, list, or a grid of big thumbnails
function geom() {
  if (view === 's') return { rowH: 56, cols: 1 };
  if (view === 'm') return { rowH: 80, cols: 1 };
  const w = Math.max(120, ($('#catalogList')?.clientWidth || 260) - 8);
  const cols = Math.max(2, Math.floor(w / 124));
  const tileW = Math.floor(w / cols);
  return { rowH: tileW + 38, cols, tileW };   // (room for a name in two lines under the picture)
}
const sizeText = (sz) => sz ? `${sz.map(v => v.toLocaleString(uiLocale(), { maximumFractionDigits: 1 })).join(' × ')} m` : '';
let catalogReady = false; // the listeners are added only once; the data can be rebuilt (a model was imported)
let filtered = [];
let category = store.get('catCategory', ''), region = store.get('catRegion', ''), shortcut = 'Todos';

// Categories and origins with their counts (LOD goes last), in the number format of the language
function fillFilters() {
  const count = (key, v) => catalog.filter(c => c[key] === v).length;
  const cats = [...OBJECT_CATEGORIES];
  for (const c of new Set(catalog.map(c => c.category))) if (!cats.includes(c)) cats.push(c);
  cats.sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const catSel = $('#catalogCategory');
  catSel.innerHTML = `<option value="">Categorias</option>` +
    cats.map(c => [c, count('category', c)]).filter(([, n]) => n).map(([c, n]) => `<option value="${esc(c)}">${esc(c)} (${n.toLocaleString(uiLocale())})</option>`).join('');
  const regs = [...REGIONS];
  for (const r of new Set(catalog.map(c => c.region))) if (!regs.includes(r)) regs.push(r);
  const regSel = $('#catalogRegion');
  regSel.innerHTML = '<option value="">Origens</option>' +
    regs.map(r => [r, count('region', r)]).filter(([, n]) => n).map(([r, n]) => `<option value="${esc(r)}">${esc(r)} (${n.toLocaleString(uiLocale())})</option>`).join('');
  if (![...catSel.options].some(o => o.value === category)) category = '';
  if (![...regSel.options].some(o => o.value === region)) region = '';
  catSel.value = category; regSel.value = region;
  return { catSel, regSel };
}

export function setupCatalog() {
  catalog = app.gd.catalog();
  const { catSel, regSel } = fillFilters();
  // long categories and origins wrap instead of being cut
  wrapSelect(catSel); wrapSelect(regSel); wrapSelect($('#catalogSize'));
  catSel.onchange = () => { category = catSel.value; store.set('catCategory', category); filterCatalog(); };
  regSel.onchange = () => { region = regSel.value; store.set('catRegion', region); filterCatalog(); };

  const box = $('#catalogChips');
  const chips = ['Todos', 'Favoritos', 'Recentes', 'Veículos', 'Actors', 'Pickups', 'Conjuntos'];
  box.innerHTML = chips.map(c => `<button type="button" class="chip${c === shortcut ? ' active' : ''}" data-cat="${c}">${c}</button>`).join('');
  box.onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    shortcut = b.dataset.cat;
    $$('.chip', box).forEach(x => x.classList.toggle('active', x === b));
    filterCatalog();
  };
  if (catalogReady) { filterCatalog(); return; }
  catalogReady = true;
  // the counts and the sizes in the titles follow the number format of the language
  onLanguageChange(() => { fillFilters(); catalogRowsKey = ''; renderCatalogRows(true); });
  const sizeSel = $('#catalogSize');
  if (sizeSel) sizeSel.onchange = () => { sizeFilter = sizeSel.value; ensureSizes(); filterCatalog(); };
  const viewBox = $('#catalogView');
  const setView = (v, picked = false) => {
    view = v;
    if (picked) { store.set('catView', v); store.set('catViewPicked', true); }
    viewBox.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    const list = $('#catalogList');
    list.classList.toggle('view-s', v === 's'); list.classList.toggle('view-l', v === 'l');
    filterCatalog(false);
  };
  if (viewBox) { viewBox.onclick = (e) => { const b = e.target.closest('button[data-view]'); if (b) setView(b.dataset.view, true); }; setView(view); }
  let t;
  $('#catalogSearch').addEventListener('input', () => { clearTimeout(t); t = setTimeout(filterCatalog, 120); });
  const list = $('#catalogList');
  // Scrolling and resizing: at most once per frame and only when the visible rows change
  let rowsRaf = 0;
  const scheduleRows = () => {
    if (rowsRaf) return;
    rowsRaf = requestAnimationFrame(() => { rowsRaf = 0; renderCatalogRows(false); });
  };
  list.addEventListener('scroll', scheduleRows);
  new ResizeObserver(scheduleRows).observe(list);
  setupHoverPreview(list);
  app.on('prefabs', () => { if (shortcut === 'Conjuntos') filterCatalog(false); });
  list.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act="pf-pawn"]')) { prefabFromPawn(); return; }
    const row = e.target.closest('.row');
    if (!row) return;
    if (row.dataset.prefab !== undefined) {
      if (e.target.closest('[data-act="pf-del"]')) deletePrefab(row.dataset.prefab);
      else if (e.target.closest('[data-act="pf-ren"]')) renamePrefab(row.dataset.prefab);
      else if (e.target.closest('[data-act="pf-edit"]')) editPrefab(row.dataset.prefab);
      else insertPrefab(row.dataset.prefab);
      return;
    }
    const id = +row.dataset.id;
    if (e.target.closest('[data-act="alias"]')) {
      const aliases = store.get('favAliases', {});
      const c = catalog.find(item => item.id === id);
      const cur = aliases[id] || '';
      const val = await showPrompt({
        title: 'Apelido do objeto',
        desc: `Defina um apelido para ${c ? c.name : 'o objeto'} (ID ${id}):`,
        value: cur,
        placeholder: 'Ex: Minha parede preferida'
      });
      if (val !== null) nameModel(id, val);
      return;
    }
    if (e.target.closest('[data-extract]')) return;                // (ui/modelExport.js)
    if (e.target.closest('.fav')) { toggleFav(id); return; }
    if (brushTakes(id)) return;
    if (app.editor.placing?.model === id) {
      app.editor.cancelPlacing();
    } else {
      const isPickup = shortcut === 'Pickups' || PREDEFINED_PICKUPS.some(p => p.model === id && (category === 'Pickups' || category === 'Placas e sinalização'));
      app.editor.startPlacing(id, isPickup ? { kind: 'pickups' } : {});
    }
  });
  app.editor.addEventListener('placing', renderCatalogRows);
  app.editor.addEventListener('placed', (e) => {
    const rec = store.get('recent', []).filter(id => id !== e.detail.model);
    rec.unshift(e.detail.model);
    store.set('recent', rec.slice(0, 60));
  });

  // Thumbnails: prepares all in the background
  const thumbs = app.thumbs;
  let inUse = null, inUseAt = 0;
  thumbs.releasable = (id) => {
    // Models the map or the project are using stay in memory
    if (!inUse || performance.now() - inUseAt > 1000) {
      inUse = new Set(app.project.objects.map(o => o.model));
      for (const idx of app.streamer.shown.keys()) inUse.add(app.gd.instances[idx]?.id);
      for (const id2 of app.streamer.queue) inUse.add(id2);
      // (people, vehicles, pickups, other projects and what a tool shows: freed while on the map, they would go back to the card with nothing to free them)
      for (const id2 of app.models.held) inUse.add(id2);
      for (const id2 of app.models.shownNow().ids) inUse.add(id2);
      inUseAt = performance.now();
    }
    return !inUse.has(id) && app.editor.placing?.model !== id;
  };
  filterCatalog();
}

// Hover preview of an item of the list (see hoverPreview.js): the model turning (spinPreview.js), or every model of a prefab
function setupHoverPreview(list) {
  attachHoverPreview(list, '.row', (row) => {
    const small = row.querySelector('img.thumb');
    const info = {
      src: small && small.getAttribute('src') ? small.getAttribute('src') : '',
      title: row.querySelector('.row-name')?.textContent || '',
      sub: row.querySelector('.row-sub')?.textContent || '',
    };
    if (row.dataset.prefab !== undefined) {
      const pf = prefabRows?.find(p => p.name === row.dataset.prefab);
      if (pf) info.spin = (canvas, px) => startSpin(app, prefabModels(pf), canvas, px);
      return info;
    }
    if (row.dataset.id === undefined) return info;
    const id = +row.dataset.id;
    info.large = () => app.thumbs.renderLarge(id);
    info.spin = (canvas, px) => startSpin(app, id, canvas, px);
    info.size = () => app.models.getModel(id).then(() => { const s = app.models.sizeOf(id); return s ? modelSizeText(s) : ''; });
    return info;
  });
}

// The nickname of a model ('': none): one with a nickname is a favorite too
export function nameModel(id, name) {
  const aliases = store.get('favAliases', {});
  if (name) aliases[id] = name; else delete aliases[id];
  store.set('favAliases', aliases);
  if (name && !store.get('favs', []).includes(id)) toggleFav(id); else renderCatalogRows();
}
export function toggleFav(id) {
  const favs = new Set(store.get('favs', []));
  favs.has(id) ? favs.delete(id) : favs.add(id);
  store.set('favs', [...favs]);
  if (shortcut === 'Favoritos') filterCatalog(); else renderCatalogRows();
}

// Reads the sizes of the models the first time they are needed (filter or the size in the row title)
function ensureSizes() {
  if (sizes || ensureSizes.busy) return;
  ensureSizes.busy = true;
  $('#catalogMeta').textContent = 'Lendo o tamanho dos modelos';
  modelSizes(app.gd).then((m) => { sizes = m; filterCatalog(false); }).catch(() => { ensureSizes.busy = false; });
}

// The TXDs that hold a texture whose name has the text (for tex:name)
function txdsWithTexture(word) {
  const out = new Set();
  for (const i of app.texlib?.items || []) if (i.name.toLowerCase().includes(word)) out.add(i.txd.toLowerCase());
  return out;
}

// The catalog filtered to the models that share the TXD of a model (the same family of objects), in the Objects tab
export function showSimilarInCatalog(modelId) {
  const d = app.gd.models.get(+modelId);
  if (!d?.txd) return false;
  app.emit('show-tab', 'catalog');
  $('#catalogSearch').value = `txd:${String(d.txd).toLowerCase()}`;
  filterCatalog();
  return true;
}

// The catalog with only the models of one source (a mod of the game)
export function showSource(name) {
  app.emit('show-tab', 'catalog');
  region = name; category = ''; shortcut = 'Todos';
  store.set('catRegion', region); store.set('catCategory', '');
  $('#catalogSearch').value = '';
  setupCatalog();
}

let prefabRows = null;            // the prefabs shown (Prefabs shortcut), or null for the models
const PF_HEAD = 80;               // height of the help line above the prefabs

async function filterPrefabs(q) {
  const all = await listPrefabs(true);
  if (shortcut !== 'Conjuntos') return;
  prefabRows = all.filter(p => !q || p.name.toLowerCase().includes(q));
  filtered = [];
  $('#catalogMeta').textContent = plural(prefabRows.length, 'conjunto', 'conjuntos');
  const { rowH, cols } = geom();
  $('#catalogList .vlist-inner').style.height = PF_HEAD + Math.ceil(prefabRows.length / cols) * rowH + 'px';
  renderCatalogRows();
}

export function filterCatalog(resetScroll = true) {
  let q = $('#catalogSearch').value.trim().toLowerCase();
  if (shortcut === 'Conjuntos') { if (resetScroll) $('#catalogList').scrollTop = 0; filterPrefabs(q); return; }
  prefabRows = null;
  // txd:name and tex:name parts of the search
  let txdWord = null, texTxds = null;
  q = q.replace(/\b(txd|tex):(\S*)/g, (_, k, v) => { if (!v) return ' '; if (k === 'txd') txdWord = v; else texTxds = txdsWithTexture(v); return ' '; }).trim();
  const favs = new Set(store.get('favs', []));
  const aliases = store.get('favAliases', {});
  const recent = store.get('recent', []);
  let list = catalog;
  if (shortcut === 'Favoritos') list = list.filter(c => favs.has(c.id));
  else if (shortcut === 'Recentes') { const order = new Map(recent.map((id, i) => [id, i])); list = list.filter(c => order.has(c.id)).sort((a, b) => order.get(a.id) - order.get(b.id)); }
  else if (shortcut === 'Veículos') list = list.filter(c => c.def?.type === 'cars' || c.category === 'Veículos');
  else if (shortcut === 'Actors') list = list.filter(c => c.def?.type === 'peds' || c.category === 'Actors (Personagens)');
  else if (shortcut === 'Pickups') {
    const pSet = new Set(PREDEFINED_PICKUPS.map(p => p.model));
    list = list.filter(c => pSet.has(c.id));
  }
  if (category) list = list.filter(c => c.category === category);
  if (region) list = list.filter(c => c.region === region);
  if (txdWord) list = list.filter(c => String(c.def.txd || '').toLowerCase() === txdWord || (txdWord.length > 2 && String(c.def.txd || '').toLowerCase().includes(txdWord)));
  if (texTxds) list = list.filter(c => texTxds.has(String(c.def.txd || '').toLowerCase()));
  if (sizeFilter && sizes) list = list.filter(c => sizeClassOf(sizes.get(c.id)) === sizeFilter);
  if (q) {
    const asNum = /^\d+$/.test(q) ? q : null;
    const words = q.split(/\s+/);
    list = list.filter(c => {
      if (asNum && String(c.id).startsWith(asNum)) return true;
      const alias = (aliases[c.id] || '').toLowerCase();
      const gName = (c.def.gameName || '').toLowerCase();
      const cat = c.category.toLowerCase();
      const sLabel = (c.def.type === 'peds' ? getSkinLabel(c.id) : '').toLowerCase();
      const pk = PREDEFINED_PICKUPS.find(p => p.model === c.id);
      const pkName = pk ? pk.name.toLowerCase() : '';
      const txd = String(c.def.txd || '').toLowerCase();
      return words.every(w => alias.includes(w) || c.name.includes(w) || gName.includes(w) || cat.includes(w) || sLabel.includes(w) || pkName.includes(w) || txd.includes(w));
    });
    if (asNum) list = [...list].sort((a, b) => (String(b.id) === asNum) - (String(a.id) === asNum));
  } else if (!category && shortcut === 'Todos' && !txdWord && !texTxds) {
    list = list.filter(c => !c.isLod);
  }
  filtered = list;
  $('#catalogMeta').textContent = sizeFilter && !sizes ? 'Lendo o tamanho dos modelos' : plural(list.length, 'objeto', 'objetos');
  const { rowH, cols } = geom();
  $('#catalogList .vlist-inner').style.height = Math.ceil(list.length / cols) * rowH + 'px';
  if (resetScroll) $('#catalogList').scrollTop = 0;
  renderCatalogRows();
}

let catalogRowsKey = '';

// force = false: does not recreate the rows if the visible slice of the list is still the same
export function renderCatalogRows(force = true) {
  const list = $('#catalogList');
  if (!list || list.offsetParent === null) return;
  const inner = list.firstElementChild;
  if (prefabRows) { renderPrefabRows(inner); return; }
  const { rowH, cols, tileW } = geom();
  const start = Math.max(0, Math.floor(list.scrollTop / rowH) - 3) * cols;
  const end = Math.min(filtered.length, (Math.ceil((list.scrollTop + list.clientHeight) / rowH) + 3) * cols);
  const key = `${start}:${end}:${filtered.length}:${view}:${cols}:${rowH}`;
  if (force === false && key === catalogRowsKey) return;
  catalogRowsKey = key;
  const favs = new Set(store.get('favs', []));
  const aliases = store.get('favAliases', {});
  const placingId = app.editor.placing?.model;
  const frag = document.createDocumentFragment();
  const visible = [];
  for (let i = start; i < end; i++) {
    const c = filtered[i];
    visible.push(c.id);
    const row = document.createElement('div');
    row.className = 'row' + (placingId === c.id ? ' active' : '');
    row.style.top = Math.floor(i / cols) * rowH + 'px';
    if (cols > 1) { row.style.left = (i % cols) * tileW + 4 + 'px'; row.style.width = tileW - 4 + 'px'; row.style.height = rowH - 4 + 'px'; }
    row.dataset.id = c.id;
    const pkDef = PREDEFINED_PICKUPS.find(p => p.model === c.id);
    const baseLabel = c.def.type === 'peds' ? getSkinLabel(c.id) : (c.def.type === 'cars' && c.def.gameName ? c.def.gameName : (pkDef ? pkDef.name : c.name));
    const alias = aliases[c.id];
    const displayTitle = alias || baseLabel;
    const catLabel = pkDef ? 'Pickups' : c.category;
    const displaySub = alias ? `${esc(baseLabel)} · ${c.id} · ${esc(catLabel)}` : `${c.id} · ${esc(catLabel)}`;
    const known = app.thumbs.url(c.id);
    row.innerHTML = `<img class="thumb${known ? '' : ' empty'}" alt="" width="72" height="72" ${known ? `src="${known}"` : ''} decoding="async">
      <div class="row-text">
        <div class="row-name" title="${esc(baseLabel)}${sizes?.has(c.id) ? '\n' + sizeText(sizes.get(c.id)) : ''}">${esc(displayTitle)}</div>
        <div class="row-sub">${displaySub}</div>
      </div>
      <div class="row-actions">
        <button type="button" class="btn-alias${alias ? ' has-alias' : ''}" data-act="alias" title="${alias ? 'Apelido: ' + esc(alias) : 'Definir apelido'}" aria-label="Definir apelido"><svg><use href="#i-edit"/></svg></button>
        ${c.id ? `<button type="button" class="btn-alias" data-extract="${c.id}" title="Exportar o modelo: arquivos do jogo, .glb para o Blender e texturas" aria-label="Exportar o modelo"><svg><use href="#i-download"/></svg></button>` : ''}
        <button type="button" class="fav${favs.has(c.id) ? ' on' : ''}" title="Favoritar" aria-label="Favoritar ${esc(c.name)}"><svg><use href="#i-star"/></svg></button>
      </div>`;
    // A picture that fails to load (on the very first run it may be asked for before it is drawn) is drawn and loaded again
    const thumbImg = row.firstElementChild;
    thumbImg.onerror = () => {
      thumbImg.onerror = null;
      app.thumbs.drop(c.id);
      app.thumbs.request(c.id, (url) => { if (url && thumbImg.isConnected) { thumbImg.src = url + (url.includes('?') ? '&' : '?') + 'r=1'; thumbImg.classList.remove('empty'); } });
    };
    if (!known || (app.thumbs.stale.has(c.id) && !app.thumbs.modKey(c.id))) {
      // No thumbnail yet, or only an old low resolution one: draws it (again) and swaps it in when ready
      const img = row.firstElementChild;
      const swap = (url) => { if (url && img.isConnected) { img.src = url; img.classList.remove('empty'); } };
      if (known) app.thumbs.upgrade(c.id, swap); else app.thumbs.request(c.id, swap);
    }
    frag.appendChild(row);
  }
  inner.replaceChildren(frag);
  app.thumbs.cancelExcept(visible);
}


// The Prefabs shortcut: one row per saved prefab (a click places it where the camera looks), and a row to make one from
// Pawn code. The rows follow the chosen size (compact list, list or grid), like the models.
function renderPrefabRows(inner) {
  const { rowH, cols, tileW } = geom();
  const rows = prefabRows.map((pf, i) => {
    const model = prefabThumbModel(pf);
    const url = model !== null ? app.thumbs.url(model) : '';
    const pos = `top:${PF_HEAD + Math.floor(i / cols) * rowH}px` + (cols > 1 ? `;left:${(i % cols) * tileW + 4}px;width:${tileW - 4}px;height:${rowH - 4}px` : '');
    const thumb = model === null ? `<span class="thumb pf-generic"><svg><use href="#${prefabIcon(pf)}"/></svg></span>`
      : `<img class="thumb${url ? '' : ' empty'}" alt="" width="72" height="72" ${url ? `src="${url}"` : ''} decoding="async">`;
    return `<div class="row prefab-row" data-prefab="${esc(pf.name)}" style="${pos}">
      ${thumb}
      <div class="row-text"><div class="row-name" title="${esc(pf.name)}">${esc(pf.name)}</div><div class="row-sub">${esc(plural(pf.items.length, 'item', 'itens'))}${pf.made ? ' · ' + esc(pf.made) : ''}</div></div>
      <div class="row-actions">
        <button type="button" class="btn-alias" data-act="pf-ren" title="Renomear conjunto" aria-label="Renomear conjunto"><svg><use href="#i-text"/></svg></button>
        <button type="button" class="btn-alias" data-act="pf-edit" title="Editar os itens do conjunto" aria-label="Editar os itens do conjunto"><svg><use href="#i-edit"/></svg></button>
        <button type="button" class="btn-alias" data-act="pf-del" title="Apagar conjunto" aria-label="Apagar conjunto"><svg><use href="#i-trash"/></svg></button>
      </div>
    </div>`;
  }).join('');
  inner.innerHTML = `<div class="prefab-head" style="top:0">
      <span>Selecione itens no mapa e use "Salvar como conjunto" no painel da direita.</span>
      <button type="button" class="btn small" data-act="pf-pawn"><svg><use href="#i-in"/></svg>Do código Pawn</button>
    </div>${rows}`;
  for (const pf of prefabRows) {
    const model = prefabThumbModel(pf);
    if (model === null || app.thumbs.url(model)) continue;
    app.thumbs.request(model, (url) => { const img = inner.querySelector(`[data-prefab="${CSS.escape(pf.name)}"] img`); if (url && img) { img.src = url; img.classList.remove('empty'); } });
  }
}
