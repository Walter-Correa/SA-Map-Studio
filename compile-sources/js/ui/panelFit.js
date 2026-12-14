// SPDX-License-Identifier: MPL-2.0
// Side panels: a drop-down list never shows its chosen text cut. When the text does not fit its column of a row with two
// or more columns, the field takes the whole row; when it does not fit even there, its letters get a little smaller and,
// at last, the chosen text shows on as many lines as it needs (wrapSelect).
// Runs on the fields a panel adds, on every choice and when the panel or the language changes.
import { onLanguageChange } from './i18n.js';
import { wrapSelect } from './common.js';

const ctx = document.createElement('canvas').getContext('2d');
const PANELS = '#sidebarLeft, #sidebarRight';

// Width the chosen text needs inside the field (its spacing, border and the arrow included)
function need(sel) {
  const opt = sel.selectedOptions?.[0];
  if (!opt) return 0;
  const cs = getComputedStyle(sel);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return ctx.measureText(opt.textContent.trim()).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 22;
}
const fits = (sel) => need(sel) <= sel.offsetWidth + 0.5;

// The item of a grid with more than one column, or of a row that wraps, that holds the field (up to three levels above it)
function cellOf(sel) {
  let el = sel;
  for (let i = 0; i < 3 && el.parentElement; i++, el = el.parentElement) {
    const cs = getComputedStyle(el.parentElement);
    if (cs.display.includes('grid') && cs.gridTemplateColumns.trim().split(/\s+/).length > 1) return el;
    if (cs.display.includes('flex') && cs.flexDirection.startsWith('row') && cs.flexWrap !== 'nowrap' && el.parentElement.children.length > 1) return el;
  }
  return null;
}

function fitSelect(sel) {
  if (!sel.offsetWidth || sel.multiple || sel.size > 1 || sel.parentElement?.classList.contains('wrap-select')) return;
  sel.style.fontSize = '';
  const cell = cellOf(sel);
  if (cell) {
    cell.classList.remove('fit-wide');
    if (!fits(sel)) cell.classList.add('fit-wide');
  }
  const size = parseFloat(getComputedStyle(sel).fontSize);
  for (let px = size - 0.5; !fits(sel) && px >= size - 2; px -= 0.5) sel.style.fontSize = px + 'px';
  if (!fits(sel)) { sel.style.fontSize = ''; wrapSelect(sel); }
}

// Tabs of a panel: when a name does not fit, the tabs lose some inner spacing, then their letters get a little smaller and,
// at last, a name goes on two lines
function fitTabs(bar) {
  const tabs = [...bar.querySelectorAll('.tab')].filter(t => t.offsetWidth);
  if (!tabs.length) return;
  const over = () => tabs.some(t => t.scrollWidth > t.clientWidth + 0.5);
  for (const t of tabs) t.style.paddingInline = t.style.fontSize = t.style.whiteSpace = '';
  if (!over()) return;
  for (const t of tabs) t.style.paddingInline = '2px';
  const size = parseFloat(getComputedStyle(tabs[0]).fontSize);
  for (let px = size - 0.5; over() && px >= size - 2; px -= 0.5) for (const t of tabs) t.style.fontSize = px + 'px';
  if (over()) for (const t of tabs) t.style.whiteSpace = 'normal';
}

export function setupPanelFit() {
  const panels = [...document.querySelectorAll(PANELS)];
  let pending = new Set(), frame = 0;
  const flush = () => {
    frame = 0;
    const list = [...pending];
    pending = new Set();
    for (const el of list) if (el.isConnected) (el.tagName === 'SELECT' ? fitSelect : fitTabs)(el);
  };
  const later = (sel) => { pending.add(sel); if (!frame) frame = requestAnimationFrame(flush); };
  // Each field is watched for its size: it is fitted when it shows up (a section opened, a tab chosen) and when the panel
  // changes width, and it is let go when it leaves the page
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) e.target.isConnected ? later(e.target) : ro.unobserve(e.target);
  });
  const watch = (root) => (root.tagName === 'SELECT' ? [root] : root.querySelectorAll('select')).forEach(s => ro.observe(s));
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.addedNodes) if (n.nodeType === 1) watch(n);
      if (m.target.tagName === 'SELECT') later(m.target);     // options swapped inside a field
      const bar = m.target.parentElement?.closest('.tabs');   // a count on a tab changed
      if (bar) later(bar);
    }
  });
  for (const p of panels) {
    mo.observe(p, { childList: true, subtree: true, characterData: true });
    p.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') later(e.target); });
    watch(p);
    p.querySelectorAll('.tabs').forEach(b => ro.observe(b));
  }
  onLanguageChange(() => panels.forEach(p => {
    p.querySelectorAll('select').forEach(later);
    p.querySelectorAll('.tabs').forEach(later);
  }));
}
