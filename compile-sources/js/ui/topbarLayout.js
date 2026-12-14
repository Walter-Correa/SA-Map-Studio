// SPDX-License-Identifier: MPL-2.0
// The window that arranges the top bar of two rows (ui/topbar.js): the buttons in their order, with the row each one is in now, and which ones show. The same
// can be done by dragging a button in the bar; here it also works with the keyboard, and the hidden ones come back.
import { $, $$, esc } from './common.js';
import { t } from './i18n.js';
import { getOrder, setOrder, resetOrder, rowsNow, moveTool, toolName, toolIcon, toolHere, canHide } from './topbar.js';

const DRAG_TIP = 'Arraste para mudar a ordem';
let moving = null;                                  // the row being moved stays marked, so it is not lost from sight

export function openTopbarLayout() {
  let dlg = $('#dlgTopbar');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'dialog narrow';
    dlg.id = 'dlgTopbar';
    dlg.innerHTML = `<form method="dialog" class="dialog-body">
      <header class="dialog-head"><h2>Barra superior</h2><button type="button" class="btn icon" data-tb="close" aria-label="Fechar"><svg><use href="#i-x"/></svg></button></header>
      <p class="dialog-text tb-help">Desmarque o que você não usa. Para mudar a ordem, arraste um botão aqui ou na própria barra, ou use as setas. A primeira linha recebe os botões que couberem na janela, e os outros vão para a segunda.</p>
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
      else if (b.dataset.tb === 'reset') { moving = null; resetOrder(); render(); }
      else if (b.dataset.tb === 'up' || b.dataset.tb === 'down') step(b.dataset.id, b.dataset.tb === 'up' ? -1 : 1, b.dataset.tb);
    });
    installDrag(dlg);
    dlg.addEventListener('change', (e) => {
      const id = e.target.closest('input[data-id]')?.dataset.id;
      if (!id) return;
      const { order, hidden } = getOrder();
      setOrder({ order, hidden: e.target.checked ? hidden.filter(x => x !== id) : [...hidden, id] });
      render();
      $(`#tbList input[data-id="${CSS.escape(id)}"]`)?.focus();
    });
    window.addEventListener('resize', () => setTimeout(() => { if (dlg.open) render(); }, 250));       // (the bar has been fitted by then)
  }
  moving = null;
  render();
  dlg.showModal();
}

// Puts a button before another one (none: at the end), and marks its line
function put(id, before, focus = null) {
  const { order, hidden } = getOrder(), next = moveTool(order, id, before);
  moving = id;
  if (next.join() !== order.join()) setOrder({ order: next, hidden });
  render();
  const line = $(`#tbList .tb-row[data-row="${CSS.escape(id)}"]`);
  line?.scrollIntoView({ block: 'nearest' });
  // the arrow keeps the focus, so the next press of Enter or Space moves the same button again
  const btn = focus && line?.querySelector(`[data-tb="${focus}"]`);
  (btn && !btn.disabled ? btn : line?.querySelector('[data-tb]:not([disabled])'))?.focus();
}

// One place up or down, past the buttons of the other mode
function step(id, dir, focus) {
  const here = getOrder().order.filter(toolHere), i = here.indexOf(id) + dir;
  if (i >= 0 && i < here.length) put(id, dir < 0 ? here[i] : here[i + 1], focus);
}

// Click and drag a line to its new place (a mark shows where it goes)
function installDrag(dlg) {
  let drag = null;
  const clearMarks = () => $$('#tbList .drop-before, #tbList .drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
  // the line under the pointer or the nearest one, and the half of it
  const targetAt = (y) => {
    let best = null, bestD = Infinity;
    for (const r of $$('#tbList .tb-row')) {
      const b = r.getBoundingClientRect(), d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < bestD) { bestD = d; best = r; }
      if (!d) break;
    }
    if (!best) return null;
    const b = best.getBoundingClientRect();
    return { line: best, after: y > b.top + b.height / 2 };
  };
  // the button the dragged line goes before ('': at the end), or null when it stays where it is
  const destOf = (at, id) => {
    const over = at?.line.dataset.row;
    if (!over || over === id) return null;
    const { order } = getOrder(), rest = order.filter(x => x !== id), before = at.after ? rest[rest.indexOf(over) + 1] || '' : over;
    return moveTool(order, id, before).join() === order.join() ? null : before;
  };
  dlg.addEventListener('pointerdown', (e) => {
    const line = e.target.closest('.tb-row');
    if (!line || e.button !== 0 || (e.target.closest('input') || e.target.closest('button'))) return;
    drag = { id: line.dataset.row, line, y: e.clientY, started: false, pid: e.pointerId };
  });
  dlg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.started) {
      if (Math.abs(e.clientY - drag.y) < 4) return;
      drag.started = true;
      moving = drag.id;
      $$('#tbList .tb-row.moving').forEach(r => r.classList.remove('moving'));
      drag.line.classList.add('moving');
      try { drag.line.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      getSelection?.()?.removeAllRanges();
    }
    $('#tbList').classList.add('dragging');
    clearMarks();
    const at = targetAt(e.clientY);
    if (destOf(at, drag.id) !== null) at.line.classList.add(at.after ? 'drop-after' : 'drop-before');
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
    // (the click that ends the drag would tick the box of the line)
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
    const to = destOf(targetAt(e.clientY), d.id);
    if (to !== null) put(d.id, to);
  };
  dlg.addEventListener('pointerup', end);
  dlg.addEventListener('pointercancel', end);
}

function render() {
  const { order, hidden } = getOrder(), rows = rowsNow(), list = $('#tbList'), top = list.scrollTop;
  const here = order.filter(toolHere), first = here[0], last = here[here.length - 1];
  const line = (id) => `<div class="tb-row${id === moving ? ' moving' : ''}" data-row="${esc(id)}" title="${esc(DRAG_TIP)}">
      <span class="tb-grip" aria-hidden="true">⋮⋮</span><label class="check"><input type="checkbox" data-id="${esc(id)}" ${hidden.includes(id) ? '' : 'checked'} ${canHide(id) ? '' : 'disabled'} title="${canHide(id) ? '' : esc(t('Este botão sempre aparece'))}">
        <svg><use href="${esc(toolIcon(id))}"/></svg><span>${esc(toolName(id))}</span></label>
      <span class="tb-move">
        <button type="button" class="btn icon small" data-tb="up" data-id="${esc(id)}" ${id === first ? 'disabled' : ''} title="Mover para a esquerda" aria-label="Mover para a esquerda">▲</button>
        <button type="button" class="btn icon small" data-tb="down" data-id="${esc(id)}" ${id === last ? 'disabled' : ''} title="Mover para a direita" aria-label="Mover para a direita">▼</button>
      </span>
    </div>`;
  // (the tools of the other mode are not in this list: they keep their place in the bar of that mode)
  list.innerHTML = rows.map((row, r) => (row.some(toolHere) ? `<div class="pop-title">${esc(r ? t('Segunda linha') : t('Primeira linha'))}</div>${row.filter(toolHere).map(line).join('')}` : '')).join('');
  list.scrollTop = top;
}
