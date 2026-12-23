// SPDX-License-Identifier: MPL-2.0
// Number fields with arrows that step them up and down, as the X, Y and Z of the right panel: the field between its limits, by its own step
import { esc } from './common.js';
import { t } from './i18n.js';

export const numStep = (input) => `<span class="num-step">${input}<span class="vec-arrows">
  <button type="button" class="vec-arrow-btn up" data-num-step="1" title="${esc(t('Aumentar'))}" aria-label="${esc(t('Aumentar'))}" tabindex="-1">▲</button>
  <button type="button" class="vec-arrow-btn down" data-num-step="-1" title="${esc(t('Diminuir'))}" aria-label="${esc(t('Diminuir'))}" tabindex="-1">▼</button></span></span>`;

// The clicks on the arrows inside root. Each one goes as a change of the field
const bound = new WeakSet();
export function bindNumSteps(root) {
  if (!root || bound.has(root)) return;                  // (a panel that draws its fields again keeps its one listener: with two, a click stepped twice)
  bound.add(root);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-num-step]'), inp = b?.closest('.num-step')?.querySelector('input');
    if (!inp || inp.disabled) return;
    e.preventDefault();
    const step = +inp.step || 1, dec = (String(inp.step).split('.')[1] || '').length;
    let v = (parseFloat(String(inp.value).replace(',', '.')) || 0) + step * +b.dataset.numStep;
    if (inp.min !== '') v = Math.max(+inp.min, v);
    if (inp.max !== '') v = Math.min(+inp.max, v);
    inp.value = v.toFixed(dec);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
