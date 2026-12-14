// SPDX-License-Identifier: MPL-2.0
// Interface of aligning, spreading and pushing the selection (editor/align.js). The target of an alignment can also be a
// reference point of the editor (ui/refPoints.js).
import * as THREE from 'three';
import { app, $, $$, esc, store, toast } from './common.js';
import { t } from './i18n.js';
import { alignSelection, distributeSelection, pushSelection } from '../editor/align.js';
import { refPoints, refPoint } from './refPoints.js';
import { repeatSettings } from '../editor/dupRepeat.js';

const svg = (id) => `<svg><use href="#${id}"/></svg>`;

// ------------------------------------------------------------------------------------------------ inspector block

export function alignSection() {
  const ed = app.editor;
  const refs = refPoints();
  const target = store.get('alignTarget', 'first');
  const opts = [['first', 'Ao primeiro selecionado'], ['box', 'À caixa da seleção'], ...refs.map(r => ['ref:' + r.id, null, r.name])];
  const sel = opts.some(o => o[0] === target) ? target : 'first';
  const option = ([v, label, own]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}${own ? ' translate="no"' : ''}>${own ? esc(own) : label}</option>`;
  const options = opts.slice(0, 2).map(option).join('') + (refs.length ? `<optgroup label="${esc(t('Pontos de referência'))}">${opts.slice(2).map(option).join('')}</optgroup>` : '');
  const mode = store.get('distMode', 'equal');
  const gap = store.get('distGap', 0);
  const row = (a) => `<span class="al-axis">${a.toUpperCase()}</span>
    <button type="button" class="btn small" data-align="${a}:min" title="Alinha o lado menor de cada item em ${a.toUpperCase()}">Mín.</button>
    <button type="button" class="btn small" data-align="${a}:mid" title="Alinha o centro de cada item em ${a.toUpperCase()}">Centro</button>
    <button type="button" class="btn small" data-align="${a}:max" title="Alinha o lado maior de cada item em ${a.toUpperCase()}">Máx.</button>`;
  const axisBtns = (attr, title) => ['x', 'y', 'z'].map(a => `<button type="button" class="btn small" ${attr}="${a}" title="${title} ${a.toUpperCase()}">${a.toUpperCase()}</button>`).join('');
  const push = ['x', 'y', 'z'].flatMap(a => [-1, 1].map(d => `<button type="button" class="btn small" data-push="${a}:${d}" title="Move até encostar no item do projeto mais próximo em ${d < 0 ? '−' : '+'}${a.toUpperCase()}">${d < 0 ? '−' : '+'}${a.toUpperCase()}</button>`)).join('');
  return `<div class="insp-label"><span>Alinhar e distribuir</span> <span class="tag" id="alignAxes">${ed.space === 'local' ? 'Eixos do objeto' : 'Eixos do mundo'}</span></div>
    <label class="field-row al-target">Alinhar <select id="alignTarget" aria-label="Alinhar a">${options}</select></label>
    <div class="al-grid">${row('x')}${row('y')}${row('z')}</div>
    <div class="al-line"><span class="al-name">Distribuir</span>${axisBtns('data-dist', 'Distribui os itens em')}</div>
    <div class="al-dist">
      <select id="distMode" aria-label="Como distribuir" title="Espaço igual: o primeiro e o último ficam onde estão. Espaço fixo: o primeiro fica, os outros vêm um depois do outro">
        <option value="equal" ${mode === 'equal' ? 'selected' : ''}>Espaço igual</option>
        <option value="fixed" ${mode === 'fixed' ? 'selected' : ''}>Espaço fixo</option>
      </select>
      <label class="al-gap" ${mode === 'fixed' ? '' : 'hidden'}><input type="number" id="distGap" step="0.05" value="${gap}" aria-label="Espaço entre os itens"> m</label>
    </div>
    <div class="al-line al-push"><span class="al-name">Encostar</span>${push}</div>
    <div class="pop-note plain al-note">Pelas bordas da caixa de cada item; os objetos de um grupo andam juntos. Encostar move até tocar o item do projeto mais próximo nesse sentido.</div>`;
}

function targetOf(v) {
  if (v === 'first' || v === 'box') return v;
  const r = refPoint(String(v).slice(4));
  return r ? new THREE.Vector3(r.x, r.y, r.z) : 'first';
}

function done(res, one, many) {
  if (typeof res === 'string') { toast(res, 'warn'); return; }
  if (!res) { toast('Nada mudou: já estava assim'); return; }
  toast(res === 1 ? one : t(many, res));
}

export function bindAlign(root) {
  const ed = app.editor;
  $('#alignTarget', root)?.addEventListener('change', (e) => store.set('alignTarget', e.target.value));
  $('#distMode', root)?.addEventListener('change', (e) => {
    store.set('distMode', e.target.value);
    const g = $('.al-gap', root);
    if (g) g.hidden = e.target.value !== 'fixed';
  });
  $('#distGap', root)?.addEventListener('change', (e) => store.set('distGap', +e.target.value || 0));
  $$('[data-align]', root).forEach(b => b.onclick = () => {
    const [axis, edge] = b.dataset.align.split(':');
    done(alignSelection(ed, axis, edge, targetOf($('#alignTarget', root)?.value || 'first')), 'Um item alinhado', '{0} itens alinhados');
  });
  $$('[data-dist]', root).forEach(b => b.onclick = () => {
    const fixed = $('#distMode', root)?.value === 'fixed';
    done(distributeSelection(ed, b.dataset.dist, fixed ? (+$('#distGap', root)?.value || 0) : null), 'Um item distribuído', '{0} itens distribuídos');
  });
  $$('[data-push]', root).forEach(b => b.onclick = () => {
    const [axis, dir] = b.dataset.push.split(':');
    done(pushSelection(ed, axis, +dir), 'Um item encostado', '{0} itens encostados');
  });
}

// The tag over the buttons follows the axes of the gizmo (World or Object)
export function setupAlign() {
  const ed = app.editor;
  const refreshAxes = () => { const tag = $('#alignAxes'); if (tag) tag.textContent = ed.space === 'local' ? t('Eixos do objeto') : t('Eixos do mundo'); };
  ed.addEventListener('mode', refreshAxes);
}

// ------------------------------------------------------------------------------------------------ Ctrl+D that repeats

const AX = ['x', 'y', 'z'];
export function loadRepeatSettings() {
  const d = store.get('dupRepeat', null);
  if (!d || typeof d !== 'object') return;
  repeatSettings.on = d.on !== false;
  repeatSettings.jitter = !!d.jitter;
  repeatSettings.seed = Number.isFinite(+d.seed) ? +d.seed | 0 : 1;
  for (const k of ['move', 'turn']) for (const a of AX) repeatSettings[k][a] = Math.max(0, +d[k]?.[a] || 0);
}
const saveRepeat = () => store.set('dupRepeat', JSON.parse(JSON.stringify(repeatSettings)));

export function repeatSection() {
  const r = repeatSettings;
  const range = (k, a, step) => `<label><span>${a.toUpperCase()}</span><input type="number" min="0" step="${step}" data-rep="${k}:${a}" value="${r[k][a]}" aria-label="±${a.toUpperCase()}"></label>`;
  return `<div class="insp-label"><span>Duplicar em série (Ctrl+D)</span></div>
    <label class="check" title="Depois de duplicar e mover ou girar a cópia, o próximo Ctrl+D faz a nova cópia com o mesmo deslocamento e o mesmo giro"><input type="checkbox" id="repOn" ${r.on ? 'checked' : ''}> Repetir o passo da última cópia</label>
    <label class="check" title="Cada cópia ganha um pouco de movimento e de giro ao acaso, dentro das faixas. A mesma semente dá a mesma série"><input type="checkbox" id="repJitter" ${r.jitter ? 'checked' : ''}> Variação aleatória</label>
    <div class="rep-ranges" ${r.jitter ? '' : 'hidden'}>
      <div class="rep-row"><span class="al-name">Mover ± (m)</span>${AX.map(a => range('move', a, 0.05)).join('')}</div>
      <div class="rep-row"><span class="al-name">Girar ± (°)</span>${AX.map(a => range('turn', a, 1)).join('')}</div>
      <div class="rep-row"><span class="al-name">Semente</span><input type="number" step="1" id="repSeed" value="${r.seed}" aria-label="Semente"><button type="button" class="btn small" id="repNewSeed" title="Sorteia outra semente">Sortear</button></div>
    </div>`;
}

export function bindRepeat(root) {
  const r = repeatSettings;
  $('#repOn', root)?.addEventListener('change', (e) => { r.on = e.target.checked; saveRepeat(); });
  $('#repJitter', root)?.addEventListener('change', (e) => { r.jitter = e.target.checked; saveRepeat(); const box = $('.rep-ranges', root); if (box) box.hidden = !r.jitter; });
  $$('[data-rep]', root).forEach(inp => inp.addEventListener('change', () => {
    const [k, a] = inp.dataset.rep.split(':');
    r[k][a] = Math.max(0, +inp.value || 0);
    inp.value = r[k][a];
    saveRepeat();
  }));
  $('#repSeed', root)?.addEventListener('change', (e) => { r.seed = +e.target.value | 0; saveRepeat(); });
  $('#repNewSeed', root)?.addEventListener('click', () => {
    r.seed = 1 + Math.floor(Math.random() * 99999);
    const s = $('#repSeed', root);
    if (s) s.value = r.seed;
    saveRepeat();
  });
}
