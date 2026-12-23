// SPDX-License-Identifier: MPL-2.0
// The gallery of the vehicles that can be driven, by kind and with their pictures, as the one of the skins (ui/skinPicker.js): the vehicle of the test in
// the editor (ui/walkTools.js) is chosen here.
import { app, esc, plural } from './common.js';
import { t } from './i18n.js';
import { vehicleName } from '../world/vehicleNames.js';
import { handlingFor } from '../world/vehicleData.js';
import { canDrive } from './walkCars.js';

const KINDS = {
  all: () => t('Todos'), car: () => t('Carros'), bike: () => t('Motos e bicicletas'), boat: () => t('Barcos'), plane: () => t('Aviões'), heli: () => t('Helicópteros'),
};
const OF = { car: 'car', mtruck: 'car', quad: 'bike', bike: 'bike', bmx: 'bike', boat: 'boat', plane: 'plane', heli: 'heli' };       // vehicles.ide
let dlg = null, now = null;             // now: { id, kind, query, onSelect, onRemove }

const kindOf = (id) => OF[app.gd.models.get(id)?.vehicleType || 'car'] || 'car';
const list = () => {
  const q = now.query.trim().toLowerCase(), out = [];
  for (let id = 400; id <= 611; id++) {
    if (!canDrive(id) || (now.kind !== 'all' && kindOf(id) !== now.kind)) continue;
    const name = vehicleName(id), model = app.gd.models.get(id)?.model || '';
    if (!q || String(id).startsWith(q) || name.toLowerCase().includes(q) || model.toLowerCase().includes(q)) out.push({ id, name, model });
  }
  return out;
};
// The picture of the catalog, drawn from the model of the game when there is none yet
function picture(img, id) {
  const known = app.thumbs?.url(id), draw = () => { img.onerror = null; app.thumbs?.request(id, (url) => { if (url) img.src = url; }); };
  img.onerror = draw;
  if (known) img.src = known; else draw();
}

function grid() {
  const box = dlg.querySelector('[data-grid]'), all = list();
  dlg.querySelector('[data-count]').textContent = plural(all.length, 'veículo', 'veículos');
  box.innerHTML = all.length ? all.map(v => `<div class="skin-card${v.id === now.id ? ' selected' : ''}" data-id="${v.id}" title="${esc(v.name)} (ID ${v.id})"><div class="skin-card-thumb-wrap"><img alt="${esc(v.name)}" loading="lazy"></div>
    <div class="skin-card-badge">ID ${v.id}</div><div class="skin-card-name">${esc(v.name)}</div><div class="skin-card-model">${esc(v.model)}</div></div>`).join('')
    : `<div class="pop-note plain" style="grid-column: 1 / -1">${esc(t('Nenhum veículo encontrado'))}</div>`;
  // (only the pictures that are seen are asked for)
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); picture(e.target.querySelector('img'), +e.target.dataset.id); } }, { root: box, rootMargin: '200px' });
  box.querySelectorAll('.skin-card').forEach(c => seen.observe(c));
}
function preview() {
  const { id } = now, def = app.gd.models.get(id), q = (s) => dlg.querySelector(`[data-${s}]`);
  picture(q('pic'), id);
  q('name').textContent = vehicleName(id);
  q('badge').textContent = `ID ${id}`;
  q('info').textContent = `${KINDS[kindOf(id)]()} · ${def?.model || ''}`;
  q('speed').textContent = '';
  handlingFor(def?.handling, app.project?.handling).then((h) => { if (now?.id === id && h?.max) q('speed').textContent = t('Velocidade máxima: {0} km/h', Math.round(h.max)); }).catch(() => { });
}
function choose() { const { id, onSelect } = now; dlg.close(); onSelect?.(id); }

// current: the one selected when it opens; onSelect(id); canRemove: there is one now, that onRemove() takes away
export function openVehiclePicker({ current = 411, canRemove = false, onSelect = null, onRemove = null } = {}) {
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'dialog wide vehicle-picker';
    dlg.id = 'dlgVehiclePicker';
    document.body.append(dlg);
    dlg.addEventListener('click', (e) => {
      const kind = e.target.closest('[data-kind]')?.dataset.kind, card = e.target.closest('.skin-card'), act = e.target.closest('[data-act]')?.dataset.act;
      if (kind) { now.kind = kind; dlg.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('active', b.dataset.kind === kind)); grid(); }
      else if (card) { now.id = +card.dataset.id; dlg.querySelectorAll('.skin-card').forEach(c => c.classList.toggle('selected', c === card)); preview(); }
      else if (act === 'close') dlg.close();
      else if (act === 'use') choose();
      else if (act === 'remove') { const { onRemove: go } = now; dlg.close(); go?.(); }
    });
    dlg.addEventListener('dblclick', (e) => { if (e.target.closest('.skin-card')) choose(); });
    dlg.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { now.query = e.target.value; grid(); } });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); choose(); } });
  }
  now = { id: current, kind: now?.kind || 'all', query: '', onSelect, onRemove };
  dlg.innerHTML = `<div class="dialog-body vp-body"><header class="dialog-head"><div class="vp-title"><svg><use href="#i-car"/></svg><h2>${esc(t('Galeria de veículos'))}</h2><span class="vp-count" data-count></span></div>
      <button type="button" class="btn icon" data-act="close" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></header>
    <div class="vp-split"><div class="vp-list"><input type="search" class="input" data-find placeholder="${esc(t('Buscar veículo por nome ou ID (ex: 411, Infernus, NRG)'))}" autocomplete="off" spellcheck="false">
        <div class="vp-kinds">${Object.entries(KINDS).map(([k, name]) => `<button type="button" class="chip${k === now.kind ? ' active' : ''}" data-kind="${k}">${esc(name())}</button>`).join('')}</div>
        <div class="picker-grid-scroll vp-grid" data-grid></div></div>
      <div class="vp-side"><div class="vp-pic"><img data-pic alt=""><span class="vp-badge" data-badge translate="no"></span></div>
        <div><div class="vp-name" data-name translate="no"></div><div class="vp-info" data-info></div><div class="vp-info" data-speed></div></div>
        <p class="pop-note plain">${esc(t('O jogador já entra dirigindo. Um veículo por vez: o próximo toma o lugar deste, e ele some ao sair do teste.'))}</p>
        ${canRemove ? `<button type="button" class="btn block" data-act="remove"><svg><use href="#i-trash"/></svg>${esc(t('Remover o veículo temporário'))}</button>` : ''}
        <button type="button" class="btn primary block vp-use" data-act="use"><svg><use href="#i-check"/></svg>${esc(t('Dirigir este veículo'))}</button></div></div></div>`;
  dlg.showModal();
  grid(); preview();
  dlg.querySelector('.skin-card.selected')?.scrollIntoView({ block: 'center' });
  dlg.querySelector('[data-find]').focus();
}
export const closeVehiclePicker = () => { if (dlg?.open) dlg.close(); };
