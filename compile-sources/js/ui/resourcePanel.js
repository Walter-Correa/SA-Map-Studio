// SPDX-License-Identifier: MPL-2.0
// The memory and the processor the editor uses, as it happens (Logs > Watch resource usage): a small panel over the map, with the last 5 minutes in two
// charts and what each part uses now. The numbers are the looks of ui/resourceUse.js. More of them are asked for only with the panel open and the window
// on the screen; closed, nothing of it stays. In Test in editor, where only the bar of the test answers, it is hidden and goes on reading: the charts then
// show what the test used.
import { $, esc, store, watchSize } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { walkNow } from './walkTest.js';
import { samples, look, processor, mostOf, number, copyUse, PARTS, KEPT } from './resourceUse.js';

const EVERY = 2000;                           // ms between two looks with the panel open
const LASTING = 30;                           // s above normal before the panel says so: opening a project or changing the mode goes high for a moment
const W = 300, H = 46;                        // the size of a chart, in the units of its drawing
const LEAST = { mb: 500, cpu: 10 };           // the smallest scale of each chart (MB, % of the processor): a use of almost nothing is not drawn as a mountain
const ROUND = [1, 1.5, 2, 3, 4, 5, 6, 8, 10]; // the numbers a scale ends in

let panel = null, timer = 0, sizes = null, hover = null, lost = false;

const svg = (id) => `<svg><use href="#${id}"/></svg>`;
const mb = (v) => t('{0} MB', number(v)), pct = (v) => (v === null ? '–' : t('{0}%', number(v, 1)));
const UNIT = { mb, cpu: pct };
const ago = (s) => (s < 60 ? t('há {0} s', Math.round(s)) : t('há {0} min {1} s', Math.floor(Math.round(s) / 60), Math.round(s) % 60));
const top = (v, least) => { if (v <= least) return least; const p = 10 ** Math.floor(Math.log10(v)); return p * (ROUND.find(r => r * p >= v) || 10); };

// All the parts together at one of the looks. null: not known
const total = {
  mb: (i) => Object.values(samples[i].parts).reduce((n, p) => n + p.mb, 0),
  cpu: (i) => { let n = 0; for (const part in samples[i].parts) { const c = processor(part, i); if (c === null) return null; n += c; } return n; },
};

// Above normal in every look of the last LASTING seconds, or more
function high(part) {
  const above = (s) => s.parts[part]?.mb > mostOf(part);
  let i = samples.length - 1;
  if (!above(samples[i])) return false;
  while (i > 0 && above(samples[i - 1])) i--;
  return samples[samples.length - 1].at - samples[i].at >= LASTING;
}

function html() {
  const chart = (id, name, tip = '') => `<div class="up-chart" data-chart="${id}"><div class="up-top"${tip && ` title="${esc(tip)}"`}><span>${esc(name)}</span><span class="up-when"></span><b></b></div>
    <div class="up-scale"><span class="up-max"></span><span>0</span></div>
    <div class="up-plot"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"><path class="up-area"/><path class="up-line"/><path class="up-cross"/></svg><i class="up-dot"></i></div></div>`;
  return `<header class="up-head">${svg('i-eye')}<b>${esc(t('Uso de recursos'))}</b>
      <button type="button" class="btn icon small" data-up="copy" aria-label="${esc(t('Copiar uso de recursos'))}" title="${esc(t('Copiar uso de recursos'))}">${svg('i-copy')}</button>
      <button type="button" class="btn icon small" data-up="close" aria-label="${esc(t('Fechar'))}" title="${esc(t('Fechar'))}">${svg('i-x')}</button></header>
    <div class="up-state" role="status"></div>
    ${chart('mb', t('Memória'))}${chart('cpu', t('Processador'), t('O processador sobe quando a câmera se move ou algo é arrastado e desce quando você para.'))}
    <div class="up-axis"><span>${esc(t('há {0} min', KEPT / 60))}</span><span>${esc(t('agora'))}</span></div>
    <table><thead><tr><td></td><th scope="col">${esc(t('Memória'))}</th><th scope="col">${esc(t('Processador'))}</th></tr></thead><tbody></tbody></table>
    <div class="up-ram"></div>`;
}

// The look under the mouse, or the last one
function pointed() {
  const now = samples.length - 1;
  if (hover === null) return now;
  const at = samples[now].at - (1 - hover) * KEPT;
  let best = now;
  for (let i = now; i >= 0; i--) if (Math.abs(samples[i].at - at) < Math.abs(samples[best].at - at)) best = i;
  return best;
}

function draw() {
  if (!panel || !samples.length) return;
  const now = samples.length - 1, last = samples[now], at = pointed(), parts = Object.keys(PARTS).filter(k => last.parts[k]);
  const x = (i) => W - (last.at - samples[i].at) / KEPT * W;
  for (const id of ['mb', 'cpu']) {
    const box = panel.querySelector(`[data-chart="${id}"]`), values = samples.map((_, i) => total[id](i));
    const max = top(Math.max(...values.filter(v => v !== null), 0), LEAST[id]), y = (v) => H - 1 - v / max * (H - 4);
    const line = values.map((v, i) => (v === null ? '' : `${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).filter(Boolean), first = values.findIndex(v => v !== null);
    box.querySelector('.up-line').setAttribute('d', line.length > 1 ? 'M' + line.join('L') : '');
    box.querySelector('.up-area').setAttribute('d', line.length > 1 ? `M${x(first).toFixed(1)} ${H}L${line.join('L')}L${W} ${H}Z` : '');
    box.querySelector('.up-cross').setAttribute('d', hover === null ? '' : `M${Math.max(0, x(at)).toFixed(1)} 0V${H}`);
    const dot = box.querySelector('.up-dot');
    dot.hidden = values[at] === null;
    if (values[at] !== null) Object.assign(dot.style, { left: `${Math.max(0, x(at)) / W * 100}%`, top: `${y(values[at]) / H * 100}%` });
    box.querySelector('.up-max').textContent = UNIT[id](max).replace(/[.,]0(?=\D*$)/, '');
    box.querySelector('b').textContent = UNIT[id](values[at]);
    box.querySelector('.up-when').textContent = at === now ? '' : ago(last.at - samples[at].at);
    box.querySelector('svg').setAttribute('aria-label', `${box.querySelector('.up-top span').textContent}: ${UNIT[id](values[now])}`);
  }
  const row = (name, m, c, bad) => `<tr${bad ? ' class="up-high"' : ''}><th scope="row">${esc(name)}</th><td>${esc(mb(m))}</td><td>${esc(pct(c))}</td></tr>`;
  const bad = parts.filter(high);
  panel.querySelector('tbody').innerHTML = parts.map(k => row(PARTS[k](), last.parts[k].mb, processor(k), bad.includes(k))).join('');
  const state = panel.querySelector('.up-state'), says = lost ? t('O servidor local não respondeu. Tentando de novo.')
    : bad.length ? t('Memória acima do normal: {0}. Se continuar assim com o editor parado, abra o editor de novo.', bad.map(k => PARTS[k]()).join(', ')) : t('Memória normal');
  state.classList.toggle('bad', lost || bad.length > 0);
  if (state.dataset.says !== says) { state.dataset.says = says; state.innerHTML = `${svg(lost || bad.length ? 'i-warn' : 'i-check')}<span>${esc(says)}</span>`; }      // (read aloud only when it changes)
  panel.querySelector('.up-ram').textContent = [last.ram ? t('Memória do computador: {0} GB, {1} GB livres', number(last.ram[0] / 1024, 1), number(last.ram[1] / 1024, 1)) : '',
    parts.length > 1 ? '' : t('Com o editor aberto num navegador, só o servidor local é medido.')].filter(Boolean).join('\n');
}

async function read() {
  const mine = panel;
  if (!document.hidden) {
    try { await look(); lost = false; } catch { lost = true; }
    if (panel !== mine) return;                                   // (closed, or closed and opened again, while the server answered)
    if (!walkNow()) draw();
  }
  timer = setTimeout(read, EVERY);
}

// Where the panel is: above the sign of the place, or where the user left it, always inside the map
function place(at = store.get('resourcePanel', null)) {
  if (!panel || !at) return;
  const map = panel.parentElement, fit = (v, most) => Math.max(8, Math.min(v, most - 8));
  if (!map.clientWidth || !panel.offsetWidth) return;             // (hidden by the test in the editor)
  const x = fit(at.x, map.clientWidth - panel.offsetWidth), y = fit(at.y, map.clientHeight - panel.offsetHeight);
  Object.assign(panel.style, { left: `${x}px`, top: `${y}px`, bottom: 'auto' });
  return { x, y };
}
function drag(e) {
  if (e.button || e.target.closest('button')) return;
  const head = e.currentTarget, from = { x: panel.offsetLeft - e.clientX, y: panel.offsetTop - e.clientY };
  let at = null;
  head.setPointerCapture(e.pointerId);
  head.onpointermove = (m) => { at = place({ x: m.clientX + from.x, y: m.clientY + from.y }); };
  head.onpointerup = head.onpointercancel = () => { head.onpointermove = head.onpointerup = head.onpointercancel = null; if (at) store.set('resourcePanel', at); };
}

function fill() {
  panel.innerHTML = html();
  panel.querySelector('.up-head').addEventListener('pointerdown', drag);
  for (const plot of panel.querySelectorAll('.up-plot')) {
    plot.addEventListener('pointermove', (e) => { const r = plot.getBoundingClientRect(); hover = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); draw(); });
    plot.addEventListener('pointerleave', () => { hover = null; draw(); });
  }
  draw();
}

export function openResourcePanel() {
  if (panel) return;
  panel = document.createElement('section');
  panel.className = 'use-panel';
  panel.id = 'resourcePanel';
  panel.setAttribute('translate', 'no');
  panel.setAttribute('aria-label', t('Uso de recursos'));
  panel.addEventListener('click', (e) => { const what = e.target.closest('[data-up]')?.dataset.up; if (what === 'close') closeResourcePanel(); else if (what === 'copy') copyUse(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeResourcePanel(); } });
  $('#viewport').append(panel);
  fill();
  place();
  sizes = watchSize(() => place(), $('#viewport'), panel);
  read();
}

export function closeResourcePanel() {
  if (!panel) return;
  clearTimeout(timer);
  sizes.disconnect();
  panel.remove();
  panel = sizes = hover = null; lost = false;
}

export function setupResourcePanel() {
  $('#btnWatchUse').onclick = () => { $('#dlgLogs').close(); openResourcePanel(); };
  onLanguageChange(() => { if (panel) { panel.setAttribute('aria-label', t('Uso de recursos')); fill(); } });
}
