// SPDX-License-Identifier: MPL-2.0
// What a model of the user says besides its files, in the window of the own models: what its collision is made of (both modes) and, in the
// Singleplayer, how the mod shows it (transparency, light, both sides, wind, glass) and the hours of the day when it is there. Each change is
// one step of the undo of that window and goes to the model.json of the model, so the copies of it keep the same.
import { app, esc, toast } from './common.js';
import { t } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { COLLISION_SURFACES } from '../data/surfaces.js';
import { DRAW_CHOICES, KIND_CHOICES, GLASS, ALPHA, kindOf, withKind, hasHours, suggestFlags, paneOf } from '../editor/ideFlags.js';
import { dffShape } from './modelBuild.js';

// m: the model; made: how the editor made its collision ('mesh', 'box', 'none' or '' for a .col of the user); files(): its [dff, txd];
// save(change) and setSurface(number) write the change
export function modelOptions(m, { made, surface, files, save, setSurface }) {
  const box = document.createElement('div'), sp = app.project.mode === 'sp', flags = m.flags | 0;
  box.className = 'cm-options'; box.setAttribute('translate', 'no');
  const option = (v, name, on, extra = '') => `<option value="${v}"${on ? ' selected' : ''}${extra}>${esc(t(name))}</option>`;
  const hours = hasHours(m) ? m : null;
  box.innerHTML = `${sp ? `<h4 class="cm-sec">${esc(t('Como o modelo aparece no jogo'))}</h4>
    <p class="insp-note cm-hint" hidden><span>${esc(t('Este modelo mostra uma textura com partes transparentes.'))}</span> <button type="button" class="btn small" data-suggest>${esc(t('Ligar a Transparência'))}</button></p>
    <div class="cm-checks">${DRAW_CHOICES.map(([bit, name, note]) => `<label class="check"><input type="checkbox" data-flag="${bit}"${flags & bit ? ' checked' : ''}><span>${esc(t(name))}<small>${esc(t(note))}</small></span></label>`).join('')}
      <label class="check"><input type="checkbox" data-hours${hours ? ' checked' : ''}><span>${esc(t('Só em algumas horas do dia'))}<small>${esc(t('No editor, os objetos do projeto aparecem sempre'))}</small></span></label></div>
    <div class="cm-hours"${hours ? '' : ' hidden'}><label>${esc(t('Aparece às (hora)'))}${numStep(`<input type="number" min="0" max="23" step="1" data-on value="${hours ? m.timeOn : 20}">`)}</label>
      <label>${esc(t('Some às (hora)'))}${numStep(`<input type="number" min="0" max="23" step="1" data-off value="${hours ? m.timeOff : 6}">`)}</label></div>` : ''}
    <div class="cm-selects">${sp ? `<label class="field">${esc(t('Comportamento'))}<select data-kind>${KIND_CHOICES.map(([v, name]) => option(v, name, kindOf(flags) === v)).join('')}</select></label>` : ''}
      ${['mesh', 'box'].includes(made) ? `<label class="field">${esc(t('A colisão é de'))}<select data-surface title="${esc(t('Muda o som dos passos e dos tiros, as marcas, a poeira e a aderência dos pneus'))}">${COLLISION_SURFACES.map(([v, name]) => option(v, name, v === surface)).join('')}</select></label>` : ''}</div>`;
  if (!box.querySelector('.cm-selects').children.length) { if (!sp) return ''; box.querySelector('.cm-selects').remove(); }
  bindNumSteps(box);
  const q = (s) => box.querySelector(s);
  // what the files themselves say: the hint of the transparency, and whether the model can be a glass that breaks
  if (sp) files().then(([dff, txd]) => {
    if (!(flags & ALPHA)) q('.cm-hint').hidden = !suggestFlags(dff, txd);
    let pane = null;
    try { pane = paneOf(dffShape(dff)); } catch { /* a .dff the editor does not read */ }
    const glass = q(`[data-kind] option[value="${GLASS}"]`);
    if (!pane && kindOf(flags) !== GLASS) { glass.disabled = true; glass.textContent = t('Vidro que quebra (só em uma placa lisa, de pé)'); }
  }).catch(() => {});
  const saveHours = () => {
    const at = (s) => Math.max(0, Math.min(23, parseInt(q(s).value, 10) || 0)), timeOn = at('[data-on]'), timeOff = at('[data-off]');
    if (timeOn === timeOff) { toast(t('As duas horas precisam ser diferentes'), 'warn'); return; }
    save({ timeOn, timeOff });
  };
  box.addEventListener('change', (e) => {
    const c = e.target;
    if (c.dataset.flag) save({ flags: c.checked ? (m.flags | 0) | +c.dataset.flag : (m.flags | 0) & ~+c.dataset.flag });
    else if (c.matches('[data-kind]')) save({ flags: withKind(m.flags | 0, +c.value) });
    else if (c.matches('[data-surface]')) setSurface(+c.value);
    else if (c.matches('[data-hours]')) { q('.cm-hours').hidden = !c.checked; if (c.checked) saveHours(); else save({ timeOn: -1, timeOff: -1 }); }
    else if (c.matches('[data-on], [data-off]')) saveHours();
  });
  box.addEventListener('click', (e) => { if (e.target.closest('[data-suggest]')) save({ flags: (m.flags | 0) | ALPHA }); });
  return box;
}
