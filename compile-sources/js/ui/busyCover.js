// SPDX-License-Identifier: MPL-2.0
// The window over the whole editor while a photo of the map is made: the map is drawn from other places meanwhile, so nothing else can be
// clicked or typed; only its button (or Esc) stops the work. It blocks at once and is only seen when the work takes more than a moment.
import { esc } from './common.js';
import { t } from './i18n.js';

// While a panel makes something, only `keep` (its progress and its Cancel) answers in it: what is being made cannot change under it.
// Gives the function that lets it go
export function freezePanel(panel, keep) {
  const off = [];
  for (let el = keep; el && el !== panel; el = el.parentElement) for (const c of el.parentElement.children) if (c !== el && !c.inert) { c.inert = true; off.push(c); }
  return () => { for (const c of off) c.inert = false; };
}

// stop(): asked to cancel. Gives { set(frac, text), remove() }
export function busyCover(title, stop) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dialog busy-cover';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<svg class="bc-icon" aria-hidden="true"><use href="#i-camera"/></svg><b>${esc(title)}</b>
    <span class="bar"><span class="bar-fill"></span></span><span class="bc-text" role="status"></span>
    <span class="bc-note">${esc(t('O editor fica parado até terminar.'))}</span>
    <button type="button" class="btn primary" data-stop>${esc(t('Cancelar'))}</button>`;
  const button = dlg.querySelector('[data-stop]');
  const ask = () => { button.disabled = true; dlg.querySelector('.bc-text').textContent = t('Cancelando'); stop(); };
  button.addEventListener('click', ask);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); ask(); });
  // (no shortcut of the editor either)
  const keys = (e) => { if (e.key === 'Tab' || (e.target === button && (e.key === 'Enter' || e.key === ' '))) return; e.stopImmediatePropagation(); if (e.type === 'keydown') { e.preventDefault(); if (e.key === 'Escape' && !button.disabled) ask(); } };
  for (const k of ['keydown', 'keyup']) window.addEventListener(k, keys, true);
  document.body.appendChild(dlg);
  dlg.showModal();
  button.focus();
  return {
    set(frac, text) {
      dlg.querySelector('.bar-fill').style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
      if (!button.disabled) dlg.querySelector('.bc-text').textContent = text;
    },
    remove() {
      for (const k of ['keydown', 'keyup']) window.removeEventListener(k, keys, true);
      if (dlg.open) dlg.close();
      dlg.remove();
    },
  };
}
