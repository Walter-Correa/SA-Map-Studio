// SPDX-License-Identifier: MPL-2.0
// The user's own top bar: which tool buttons show and in what order. Only the block of tools in the middle of the bar
// is arranged (from "Ir para" to "Importar"); Export, Test and the icons at the end always stay where they are. The
// turning point, the axes and the snapping of the left group can be hidden too. Saved per user (store), applied at start.
import { $, $$, store, esc } from './common.js';

const FIRST = 'btnGoto', LAST = 'btnImport';
const LEFT_OPTIONAL = ['btnSpace', 'btnPivot', 'btnSnap'];
const DRAG_TIP = 'Arraste para mudar a ordem';
const NEVER_HIDE = new Set(['btnView']);           // the arrangement is opened from there
let defaults = null;                                // default order of the middle block (button ids)
let moving = null;                                  // the row being moved stays marked, so it is not lost from sight

const keyOf = (el) => el.id || el.querySelector?.(':scope > button[id]')?.id || '';
const slotOf = (id) => { const b = document.getElementById(id); return b ? (b.parentElement?.classList.contains('pop-anchor') ? b.parentElement : b) : null; };

// The default middle block: from "Ir para" to "Importar" as the page comes (read once, before anything is moved)
function readDefaults() {
  if (defaults) return defaults;
  const bar = $('.topbar .actions');
  if (!bar) return [];
  const out = [];
  let inside = false;
  for (const el of bar.children) {
    const k = keyOf(el);
    if (k === FIRST) inside = true;
    if (inside && k) out.push(k);
    if (k === LAST) break;
  }
  return (defaults = out);
}

// The buttons of the middle block, in the order they are now (any of them may be first or last, also "Ir para" and "Importar")
function middle() {
  const bar = $('.topbar .actions');
  if (!bar) return [];
  const known = new Set(readDefaults());
  return [...bar.children].map(keyOf).filter(k => known.has(k));
}

const saved = () => {
  const v = store.get('topbarLayout', null);
  return v && typeof v === 'object' ? { order: Array.isArray(v.order) ? v.order : [], hidden: Array.isArray(v.hidden) ? v.hidden : [] } : { order: [], hidden: [] };
};

export function applyTopbarLayout() {
  readDefaults();
  const { order, hidden } = saved();
  const known = new Set(defaults);
  const wanted = [...order.filter(k => known.has(k)), ...defaults.filter(k => !order.includes(k))];
  const bar = $('.topbar .actions');
  // the first element after the middle block (whichever of its buttons is last now)
  const kids = bar ? [...bar.children] : [];
  let last = -1;
  kids.forEach((el, i) => { if (known.has(keyOf(el))) last = i; });
  const anchor = last >= 0 ? kids[last].nextElementSibling : null;
  if (bar && last >= 0) for (const k of wanted) { const el = slotOf(k); if (el) bar.insertBefore(el, anchor); }
  const off = new Set(hidden.filter(k => !NEVER_HIDE.has(k)));
  for (const k of [...defaults, ...LEFT_OPTIONAL]) slotOf(k)?.classList.toggle('tb-off', off.has(k));
}

function label(id) {
  const b = document.getElementById(id);
  const text = b?.querySelector('.lbl2, .lbl, .lbl-keep, .lbl-export')?.textContent?.trim();
  return text || b?.getAttribute('aria-label') || id;
}

function iconOf(id) { return document.getElementById(id)?.querySelector('use')?.getAttribute('href') || '#i-wrench'; }

export function openTopbarLayout() {
  let dlg = $('#dlgTopbar');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'dialog narrow';
    dlg.id = 'dlgTopbar';
    dlg.innerHTML = `<form method="dialog" class="dialog-body">
      <header class="dialog-head"><h2>Barra superior</h2><button type="button" class="btn icon" data-tb="close" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></header>
      <p class="dialog-text tb-help">Marque os botões que aparecem. Para mudar a ordem, arraste a linha ou use as setas. Exportar, Testar e os ícones do fim ficam sempre no lugar.</p>
      <div class="tb-list" id="tbList"></div>
      <footer class="dialog-foot">
        <button type="button" class="btn ghost" data-tb="reset">Restaurar o padrão</button>
        <button type="button" class="btn primary" data-tb="close">Pronto</button>
      </footer></form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tb]');
      if (!b) return;
      if (b.dataset.tb === 'close') dlg.close();
      else if (b.dataset.tb === 'reset') { store.set('topbarLayout', null); moving = null; applyTopbarLayout(); render(); }
      else if (b.dataset.tb === 'up' || b.dataset.tb === 'down') move(b.dataset.id, b.dataset.tb === 'up' ? -1 : 1, b.dataset.tb);
    });
    installDrag(dlg);
    dlg.addEventListener('change', (e) => {
      const c = e.target.closest('input[data-id]');
      if (!c) return;
      const st = saved();
      const hidden = new Set(st.hidden);
      c.checked ? hidden.delete(c.dataset.id) : hidden.add(c.dataset.id);
      store.set('topbarLayout', { order: st.order.length ? st.order : middle(), hidden: [...hidden] });
      applyTopbarLayout();
    });
  }
  moving = null;
  render();
  dlg.showModal();
}

// Puts a button of the middle block at position "to" of the order and marks its row
function moveTo(id, to, focus = null) {
  const st = saved();
  const order = middle();
  const i = order.indexOf(id);
  moving = id;
  if (i < 0) return;
  to = Math.max(0, Math.min(order.length - 1, to));
  if (to !== i) {
    order.splice(i, 1);
    order.splice(to, 0, id);
    store.set('topbarLayout', { order, hidden: st.hidden });
    applyTopbarLayout();
  }
  render();
  const row = $(`#tbList .tb-row[data-row="${CSS.escape(id)}"]`);
  row?.scrollIntoView({ block: 'nearest' });
  // the arrow keeps the focus, so the next press of Enter or Space moves the same button again
  const btn = focus && row?.querySelector(`[data-tb="${focus}"]`);
  (btn && !btn.disabled ? btn : row?.querySelector('[data-tb]:not([disabled])'))?.focus();
}

function move(id, dir, focus) { moveTo(id, middle().indexOf(id) + dir, focus); }

// Click and drag a row of the middle block to its new place (a line shows where it goes)
function installDrag(dlg) {
  let drag = null;
  const clearMarks = () => $$('#tbList .tb-row.drop-before, #tbList .tb-row.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
  const targetAt = (x, y) => {
    const rows = $$('#tbList .tb-row[data-row][data-movable]');
    if (!rows.length) return null;
    // the row under the pointer, or the nearest one (in the small gap between two rows it was taken as the last row,
    // and a line blinked before the last item)
    let best = null, bestD = Infinity;
    for (const r of rows) {
      const b = r.getBoundingClientRect();
      const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < bestD) { bestD = d; best = r; }
      if (!d) break;
    }
    const b = best.getBoundingClientRect();
    return { row: best, after: y > b.top + b.height / 2 };
  };
  // the place in the order where the dragged row goes, or -1 when it stays where it is
  const destOf = (t, id) => {
    if (!t || t.row.dataset.row === id) return -1;
    const order = middle();
    const from = order.indexOf(id);
    let to = order.indexOf(t.row.dataset.row) + (t.after ? 1 : 0);
    if (from < to) to--;
    return to === from ? -1 : to;
  };
  dlg.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.tb-row[data-movable]');
    if (!row || e.button !== 0 || (e.target.closest('input') || e.target.closest('button'))) return;
    drag = { id: row.dataset.row, row, y: e.clientY, started: false, pid: e.pointerId };
  });
  dlg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.started) {
      if (Math.abs(e.clientY - drag.y) < 4) return;
      drag.started = true;
      moving = drag.id;
      $$('#tbList .tb-row.moving').forEach(r => r.classList.remove('moving'));
      drag.row.classList.add('moving');
      try { drag.row.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      getSelection?.()?.removeAllRanges();
    }
    $('#tbList').classList.add('dragging');
    clearMarks();
    const t = targetAt(e.clientX, e.clientY);
    if (destOf(t, drag.id) >= 0) t.row.classList.add(t.after ? 'drop-after' : 'drop-before');
    // near the top or bottom edge of the list, it scrolls
    const list = $('#tbList').getBoundingClientRect();
    if (e.clientY < list.top + 24) $('#tbList').scrollTop -= 8;
    else if (e.clientY > list.bottom - 24) $('#tbList').scrollTop += 8;
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag;
    drag = null;
    $('#tbList').classList.remove('dragging');
    clearMarks();
    if (!d.started || e.type === 'pointercancel') return;
    const to = destOf(targetAt(e.clientX, e.clientY), d.id);
    if (to >= 0) moveTo(d.id, to);
  };
  dlg.addEventListener('pointerup', end);
  dlg.addEventListener('pointercancel', end);
}

function render() {
  const { hidden } = saved();
  const off = new Set(hidden);
  // a tool of the other mode (hidden by the mode, not by the user) is dimmed and says where it shows
  const onlyIn = $('.app')?.classList.contains('mode-sp') ? 'Só no Multiplayer' : 'Só no Singleplayer';
  const otherMode = (id) => !!slotOf(id) && getComputedStyle(slotOf(id).querySelector('button') || slotOf(id)).display === 'none' && !off.has(id);
  const row = (id, i, n, movable) => `<div class="tb-row${otherMode(id) ? ' other-mode' : ''}${movable && id === moving ? ' moving' : ''}" data-row="${esc(id)}"${movable ? ' data-movable' : ''} title="${movable ? esc(DRAG_TIP) : ''}">
      ${movable ? '<span class="tb-grip" aria-hidden="true">⋮⋮</span>' : ''}<label class="check"${otherMode(id) ? ` title="${onlyIn}"` : ''}><input type="checkbox" data-id="${esc(id)}" ${off.has(id) ? '' : 'checked'} ${NEVER_HIDE.has(id) ? 'disabled' : ''}>
        <svg><use href="${esc(iconOf(id))}"/></svg><span>${esc(label(id))}</span></label>
      ${movable ? `<span class="tb-move">
        <button type="button" class="btn icon small" data-tb="up" data-id="${esc(id)}" ${i === 0 ? 'disabled' : ''} title="Mover para a esquerda" aria-label="Mover para a esquerda">▲</button>
        <button type="button" class="btn icon small" data-tb="down" data-id="${esc(id)}" ${i === n - 1 ? 'disabled' : ''} title="Mover para a direita" aria-label="Mover para a direita">▼</button>
      </span>` : ''}
    </div>`;
  const mid = middle();
  $('#tbList').innerHTML = `<div class="pop-title">Ferramentas do meio da barra</div>${mid.map((id, i) => row(id, i, mid.length, true)).join('')}
    <div class="pop-title">Grupo da esquerda</div>${LEFT_OPTIONAL.map((id, i) => row(id, i, 0, false)).join('')}`;
}
