// SPDX-License-Identifier: MPL-2.0
import { uiLocale, t } from './i18n.js';
// Utilities shared by the interface and the "app" object with the main pieces.
export const $ = (s, r = document) => r.querySelector(s);
// Value of a CSS variable of the current theme (canvases cannot use var()), with a fallback
export const themeVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
// Calls fn after any of the elements changes its size, in the next frame: a size changed while the browser is telling about the sizes is an error for it
// ("ResizeObserver loop completed with undelivered notifications")
export function watchSize(fn, ...els) {
  let next = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(next); next = requestAnimationFrame(() => fn()); });
  for (const el of els) if (el) ro.observe(el);
  return ro;
}
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (v, d = 4) => { const s = (Number(v) || 0).toFixed(d); return s.includes('.') ? s.replace(/\.?0+$/, '') || '0' : s; };
export const plural = (n, um, varios) => `${n.toLocaleString(uiLocale())} ${n === 1 ? um : varios}`;

export const store = {
  get(k, def) { try { const v = localStorage.getItem('samap.' + k); return v === null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('samap.' + k, JSON.stringify(v)); return true; } catch { return false; /* no storage, or it is full */ } },
};

// Program pieces (filled in at initialization)
export const app = {
  gd: null, vp: null, models: null, streamer: null, editor: null, thumbs: null, texlib: null,
  project: null,
  leaving: new Set(),             // functions that end what is still being written, before the editor closes or the page is loaded again
  bus: new EventTarget(),
  emit(type, detail) { this.bus.dispatchEvent(new CustomEvent(type, { detail })); },
  on(type, fn) { this.bus.addEventListener(type, (e) => fn(e.detail)); },
};
if (typeof window !== 'undefined') window.app = app;

// Keyboard arrows in the edit windows: 1 unit per press (0.1 with Shift), limited repeat
// so fine adjustment does not run away. Returns { dx, dy, first } or null when the key is not an arrow.
let lastArrowAt = 0;
export function arrowStep(e) {
  const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const d = dirs[e.key];
  if (!d) return null;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return null;
  e.preventDefault();
  e.stopPropagation();
  const now = performance.now();
  if (e.repeat && now - lastArrowAt < 80) return { dx: 0, dy: 0, first: false };
  lastArrowAt = now;
  const step = e.shiftKey ? 0.1 : 1;
  return { dx: d[0] * step, dy: d[1] * step, first: !e.repeat };
}

// Undoing from a field being typed in: what was typed becomes a step first, and the field shows the value it gets back
export function withFieldDone(fn) {
  const el = document.activeElement, field = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName) ? el : null;
  field?.blur();
  fn();
  if (field?.isConnected && !field.disabled) field.focus();
}

// The weather typed in a field: 0 to 45 (10 when it is empty)
export const weatherOf = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(0, Math.min(45, n)) : 10; };

const TOASTS_MAX = 6;   // notices on screen at once: a new one takes the place of the oldest

export function toast(msg, kind = 'ok', ms = 2800) {
  app.emit('toast', { msg, kind });                                       // (the control by AI tells it to the AI that asked)
  // A modal dialog sits in the top layer above #toasts, so while one is open the notice goes inside it.
  const dlg = document.querySelector('dialog[open]');
  let box = $('#toasts');
  if (dlg) {
    box = [...dlg.children].find(c => c.classList.contains('toasts'));
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; dlg.appendChild(box); }
  }
  // The same notice while it is still on screen (undoing many steps of one kind, a warning repeated): a single notice that
  // says how many times it came ("Desfeito: Distribuir 7x"), moved to the end as the newest and shown for its whole time again
  const same = [...box.children].find(c => c.toastMsg === msg && c.toastKind === kind);
  if (same) {
    same.toastCount++;
    let n = same.querySelector('.toast-count');
    if (!n) { n = document.createElement('b'); n.className = 'toast-count'; same.append(' ', n); }
    n.textContent = same.toastCount + 'x';
    if (same !== box.lastElementChild) box.appendChild(same);
    clearTimeout(same.toastTimer);
    same.toastTimer = setTimeout(() => same.remove(), ms);
    return;
  }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  Object.assign(el, { toastMsg: msg, toastKind: kind, toastCount: 1 });
  box.appendChild(el);
  while (box.children.length > TOASTS_MAX) box.firstElementChild.remove();
  el.toastTimer = setTimeout(() => el.remove(), ms);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
}

export function modelLabel(id) {
  const d = app.gd?.models.get(id);
  if (!d) {
    const gone = app.project?.lostModels?.find(m => m.id === id);
    return gone ? t('{0} (modelo removido)', gone.label) : `modelo ${id}`;
  }
  if (d.source === 'samsp-custom') return d.name;
  return d.type === 'cars' && d.gameName ? d.gameName : d.model;
}

export async function postJSON(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return res.json();
}

// Reads coordinates from free text: "x, y, z", "x y z", SetPlayerPos(playerid, x, y, z), etc.
export function parseCoords(text) {
  const s = String(text || '');
  const call = /\(\s*(?:playerid\s*,\s*)?([^)]*)\)/i.exec(s);
  const src = call ? call[1] : s;
  const n = (src.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) || []).map(Number).filter(Number.isFinite);
  if (n.length < 2) return null;
  const interior = /interior\s*[(:=]?\s*(?:playerid\s*,\s*)?(\d+)/i.exec(s);
  return { x: n[0], y: n[1], z: n.length >= 3 ? n[2] : null, interior: interior ? +interior[1] : null };
}

// Drag the axis letter to adjust a number
export function bindScrub(el, { get, set, step = 0.02, done }) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    const startX = e.clientX, start = get();
    const move = (ev) => set(Math.round((start + (ev.clientX - startX) * step * (ev.shiftKey ? 0.1 : 1)) * 10000) / 10000);
    const up = () => {
      try { el.releasePointerCapture(e.pointerId); } catch (_) {}
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      done?.();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
}

// Modal dialog for text / nickname input
export function showPrompt({ title = 'Definir apelido', desc = '', value = '', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let dlg = $('#dlgPrompt');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlgPrompt';
      dlg.className = 'dialog narrow';
      dlg.innerHTML = `
        <form method="dialog" class="dialog-body" id="promptForm">
          <header class="dialog-head"><h2 id="promptTitle"></h2><button class="btn icon" type="button" id="promptCloseBtn" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></header>
          <div style="padding: 16px; display: grid; gap: 12px;">
            <p id="promptDesc" style="margin: 0; font-size: 13px; color: var(--paper-dim); line-height: 1.4;"></p>
            <input id="promptInput" class="input" type="text" style="width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: var(--radius-s); background: var(--asphalt-700); border: 1px solid var(--line); color: var(--paper);" autocomplete="off">
            <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px;">
              <button type="button" class="btn ghost" id="promptCancel">Cancelar</button>
              <button type="submit" class="btn primary" id="promptOk">Salvar</button>
            </div>
          </div>
        </form>
      `;
      document.body.appendChild(dlg);
    }
    const t = $('#promptTitle', dlg);
    const d = $('#promptDesc', dlg);
    const inp = $('#promptInput', dlg);
    const form = $('#promptForm', dlg);
    const closeBtn = $('#promptCloseBtn', dlg);
    const cancelBtn = $('#promptCancel', dlg);

    if (t) t.textContent = title;
    if (d) d.textContent = desc;
    if (inp) {
      inp.value = value;
      inp.placeholder = placeholder;
    }

    let closed = false;
    const finish = (val) => {
      if (closed) return;
      closed = true;
      try { dlg.close(); } catch {}
      resolve(val);
    };

    if (closeBtn) closeBtn.onclick = () => finish(null);
    if (cancelBtn) cancelBtn.onclick = () => finish(null);
    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        finish(inp.value.trim());
      };
    }
    dlg.oncancel = () => finish(null);

    dlg.showModal();
    setTimeout(() => { if (inp) { inp.focus(); inp.select(); } }, 60);
  });
}

// The text of a file the user may open (projects, prefabs): JSON indented with tabs, with the brace or bracket that a name
// opens on a line of its own. Texts never have a real line break inside JSON, so each line is one value or one opening.
export const fileJson = (data) => JSON.stringify(data, null, '\t').replace(/^(\t*)("(?:[^"\\\n]|\\.)*"): ([{[])$/gm, '$1$2:\n$1$3');

// The size of a model ([width, length, height] in meters) as the inspector and the hover picture show it
// A select whose options are longer than the field (descriptions): the chosen option shows on as many lines as it
// needs. The select stays on top, transparent, so it is still the control that opens the list with the whole texts.
export function wrapSelect(sel) {
  if (!sel || sel.parentElement?.classList.contains('wrap-select')) return sel;
  const box = document.createElement('div');
  box.className = 'wrap-select';
  const face = document.createElement('div');
  face.className = 'wrap-select-face';
  face.setAttribute('aria-hidden', 'true');
  sel.replaceWith(box);
  box.append(face, sel);
  const show = () => {
    const o = sel.options[sel.selectedIndex];
    const s = o ? o.textContent.trim() : '';
    if (face.textContent !== s) face.textContent = s;
  };
  sel.addEventListener('change', show);
  // the options are translated in place when the language changes, and the code may pick another one
  new MutationObserver(show).observe(sel, { subtree: true, childList: true, characterData: true });
  for (const prop of ['value', 'selectedIndex']) {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    Object.defineProperty(sel, prop, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); show(); } });
  }
  show();
  return sel;
}

export const modelSizeText = (s) => t('Largura {0} · Altura {1} · Comprimento {2}', ...[s[0], s[2], s[1]].map(v => v.toLocaleString(uiLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m'));

// The questions and the notices are all the same window, so only one is open at a time: the next one waits for the answer of the one before (one opened over
// another took its place, and the first was never answered). open(finish) fills the window and shows it; until(gone): see showConfirm
const questions = [];
function inTurn(open, until) {
  return new Promise((resolve) => {
    let off = null, over = false;
    const q = { show: () => open(finish) };
    const finish = (value) => {
      if (over) return;
      over = true;
      const shown = questions[0] === q, i = questions.indexOf(q);
      if (i >= 0) questions.splice(i, 1);
      off?.();
      if (shown) { try { $('#dlgConfirm').close(); } catch {} }
      resolve(value);
      if (shown) questions[0]?.show();
    };
    questions.push(q);
    off = until?.(() => finish(null)) || null;
    if (questions[0] === q) q.show();
  });
}

// Confirmation dialog with the editor's standard design (centered, title "SA Map Studio")
// until(gone): for a question that may stop making sense before it is answered: gone() closes it, as if closed without an answer. It gives what undoes the wait
export function showConfirm(message, {
  title = 'SA Map Studio',
  confirmText = 'OK',
  cancelText = 'Cancelar',
  danger = false,
  html = false,
  until = null,
} = {}) {
  return inTurn((finish) => {
    let dlg = $('#dlgConfirm');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlgConfirm';
      dlg.className = 'dialog narrow';
      dlg.style.cssText = 'max-width: 440px; border-radius: 12px; background: #1a1e24; border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 24px 60px rgba(0,0,0,0.65); padding: 0; overflow: hidden;';
      dlg.innerHTML = `
        <form method="dialog" class="dialog-body" id="confirmForm" style="display: flex; flex-direction: column; margin: 0;">
          <header class="dialog-head" style="padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.08); background: #15181d; display: flex; align-items: center; justify-content: space-between;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <svg class="brand-mark" viewBox="0 0 120 120" style="width: 26px; height: 26px;" aria-hidden="true"><use href="#i-brand-logo"/></svg>
              <h2 id="confirmTitle" style="margin: 0; font-size: 14px; font-weight: 700; color: #fff; letter-spacing: 0.3px;">SA Map Studio</h2>
            </div>
            <button class="btn icon" type="button" id="confirmCloseBtn" aria-label="Fechar" style="width: 28px; height: 28px;"><svg><use href="#i-x"/></svg></button>
          </header>
          <div style="padding: 20px 22px; display: flex; flex-direction: column; gap: 16px;">
            <p id="confirmMsg" style="margin: 0; font-size: 13.5px; color: #e2e8f0; line-height: 1.5; white-space: pre-wrap; word-break: break-word;"></p>
            <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px;">
              <button type="button" class="btn ghost" id="confirmCancelBtn" style="padding: 7px 16px; font-weight: 600;">Cancelar</button>
              <button type="submit" class="btn primary" id="confirmOkBtn" style="padding: 7px 20px; font-weight: 600;">OK</button>
            </div>
          </div>
        </form>
      `;
      document.body.appendChild(dlg);
    }

    const t = $('#confirmTitle', dlg);
    const m = $('#confirmMsg', dlg);
    const form = $('#confirmForm', dlg);
    const closeBtn = $('#confirmCloseBtn', dlg);
    const cancelBtn = $('#confirmCancelBtn', dlg);
    const okBtn = $('#confirmOkBtn', dlg);

    if (t) t.textContent = title;
    if (m) { if (html) m.innerHTML = message; else m.textContent = message; m.style.whiteSpace = html ? 'normal' : ''; }
    if (cancelBtn) {
      cancelBtn.style.display = '';
      cancelBtn.textContent = cancelText;
    }
    if (okBtn) {
      okBtn.textContent = confirmText;
      okBtn.className = danger ? 'btn danger' : 'btn primary';
    }

    if (closeBtn) closeBtn.onclick = () => finish(null);              // closed without an answer (null, still false for an if)
    if (cancelBtn) cancelBtn.onclick = () => finish(false);
    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        finish(true);
      };
    }
    dlg.oncancel = () => finish(null);
    dlg.onclose = () => { if (!dlg.open) finish(null); };              // (closed by something else: the next question is not left waiting)

    dlg.showModal();
    setTimeout(() => { if (okBtn) okBtn.focus(); }, 60);
  }, until);
}

// Simple alert dialog (OK button only)
export function showAlert(message, { title = 'SA Map Studio', okText = 'OK', html = false } = {}) {
  if (!$('#dlgConfirm')) return showConfirm(message, { title, confirmText: okText, html }).then(() => {});
  return inTurn((finish) => {
    const dlg = $('#dlgConfirm');
    const t = $('#confirmTitle', dlg);
    const m = $('#confirmMsg', dlg);
    const form = $('#confirmForm', dlg);
    const closeBtn = $('#confirmCloseBtn', dlg);
    const cancelBtn = $('#confirmCancelBtn', dlg);
    const okBtn = $('#confirmOkBtn', dlg);

    if (t) t.textContent = title;
    if (m) { if (html) m.innerHTML = message; else m.textContent = message; m.style.whiteSpace = html ? 'normal' : ''; }
    if (cancelBtn) cancelBtn.style.display = 'none';
    if (okBtn) {
      okBtn.textContent = okText;
      okBtn.className = 'btn primary';
    }

    if (closeBtn) closeBtn.onclick = () => finish();
    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        finish();
      };
    }
    dlg.oncancel = () => finish();
    dlg.onclose = () => { if (!dlg.open) finish(); };

    dlg.showModal();
    setTimeout(() => { if (okBtn) okBtn.focus(); }, 60);
  });
}

if (typeof window !== 'undefined') {
  window.showConfirm = showConfirm;
  window.showAlert = showAlert;
  // The X of a window (data-close) is a plain button, not the form's submit: Enter in a field of the window no longer closes it
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('button[data-close]');
    if (btn) btn.closest('dialog')?.close('close');
  });
}


// A number typed in a field that has limits (min and max) is held inside them as soon as the field is left, and the screen says so: nothing is cut silently
// (over the most goes to the most, under the least goes to the least). The fields without a number are left as they are.
export function installLimitClamp() {
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || el.type !== 'number' || el.value === '') return;
    const lo = el.min !== '' ? +el.min : -Infinity, hi = el.max !== '' ? +el.max : Infinity;
    const v = +el.value;
    if (!Number.isFinite(v) || (v >= lo && v <= hi)) return;
    const to = v > hi ? hi : lo;
    el.value = to;
    toast(t('Valor fora do limite: ajustado para {0}.', to), 'warn', 3500);
  }, true);
}
