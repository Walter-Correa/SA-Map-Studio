// SPDX-License-Identifier: MPL-2.0
// "Peek" of the bar of the test of the AI in the game (gameTest.js): what happens in that game, live, in a small panel over the map. The game stays behind the
// windows. It opens by itself when the game does (gameTest.js), in the middle of what is free of the map. The pictures come from the server (Game.picture, in game_window.py), one after the other, only while the panel is on the screen.
import { $, esc, store } from './common.js';
import { t, onLanguageChange } from './i18n.js';
import { mapPanel } from './mapPanel.js';

const REST = 120;                                 // ms between a picture and the next one: about 6 a second
const SMALL = 400, BIG = 720, PART = 0.55, LEAST = 240;        // px: its two sizes, the big one at least this part of a wide map, and the least width beside the panel of the AI
let panel = null, frame = null, timer = 0, game = { open: () => false, closed() {}, says: () => '' };

let seen = false, aside = 0;                      // did a picture of this game come? The width of the panel of the AI, when it is open
export const peeking = () => !!panel;
const svg = (id) => `<svg><use href="#${id}"/></svg>`;
const button = (act, icon, label, more = '') => `<button type="button" class="btn icon small" data-peek="${act}"${more} aria-label="${esc(label)}" title="${esc(label)}">${svg(icon)}</button>`;

function fill() {
  const big = store.get('peekBig', true);
  panel.setAttribute('aria-label', t('Jogo da IA'));
  panel.innerHTML = `<header class="up-head">${svg('i-eye')}<b>${esc(t('Jogo da IA'))}</b>${button('size', 'i-expand', t('Aumentar ou diminuir'), ` aria-pressed="${big}"`)}${button('close', 'i-x', t('Fechar'))}</header>`
    + '<div class="peek-view"><canvas width="16" height="9"></canvas><span></span></div>';
  frame?.held($('.up-head', panel));
}
// Its size, and the middle of what the bars over the map and the panel of the AI leave free
function home(map) {
  const box = map.getBoundingClientRect(), ai = $('.ai-panel')?.getBoundingClientRect(), bars = $('.map-bars')?.getBoundingClientRect(), rest = panel.offsetHeight - $('.peek-view', panel).offsetHeight;
  let left = 0, right = map.clientWidth;
  if (ai?.width) { if (ai.left - box.left > box.right - ai.right) right = ai.left - box.left; else left = ai.right - box.left; }
  if (right - left < LEAST + 32) { left = 0; right = map.clientWidth; }             // (no room at all beside the panel: over it, and the user moves it)
  const top = bars?.height ? Math.min(bars.bottom - box.top, map.clientHeight / 3) : 0, high = map.clientHeight - top - 32 - rest;
  const wide = Math.max(LEAST, Math.min(right - left - 32, high * 16 / 9, store.get('peekBig', true) ? Math.max(BIG, map.clientWidth * PART) : SMALL));
  panel.style.width = `${Math.round(wide)}px`;
  return { x: Math.round(left + (right - left - panel.offsetWidth) / 2), y: Math.round(top + (map.clientHeight - top - panel.offsetHeight) / 2) };
}

async function draw() {
  const mine = panel, open = game.open(), seenNow = open && !document.hidden && mine.offsetWidth > 0;       // (a test in the editor hides the panel)
  if (seenNow) {
    const cv = $('canvas', mine);
    try {
      const r = await fetch(`/api/game/peek?w=${Math.round(Math.min(1280, cv.clientWidth * devicePixelRatio))}`), pic = r.status === 200 ? await createImageBitmap(await r.blob()) : null;
      const now = panel === mine ? $('canvas', mine) : null;                     // (filled again meanwhile: another size, another language)
      if (pic && now) { if (now.width !== pic.width || now.height !== pic.height) { now.width = pic.width; now.height = pic.height; } now.getContext('2d', { alpha: false }).drawImage(pic, 0, 0); seen = true; }
      pic?.close();
    } catch { /* the game closed, or the server did not answer: again at the next turn */ }
  }
  if (panel !== mine) return;
  const ai = $('.ai-panel')?.offsetWidth || 0;
  if (ai !== aside) { aside = ai; frame.place(); }
  if (!open) seen = false;
  $('.peek-view span', mine).textContent = open && seen ? '' : game.says() || t('Jogo fechado');
  timer = setTimeout(draw, seenNow ? REST : 700);
}

export function openPeek() {
  if (panel) return;
  seen = false;
  panel = document.createElement('section');
  panel.className = 'use-panel peek-panel';
  panel.id = 'gamePeek';
  panel.setAttribute('translate', 'no');
  panel.addEventListener('click', (e) => {
    const what = e.target.closest('[data-peek]')?.dataset.peek;
    if (what === 'close') { closePeek(); game.closed(); } else if (what === 'size') { store.set('peekBig', !store.get('peekBig', true)); fill(); frame.place(); $('[data-peek="size"]', panel).focus(); }
  });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePeek(); game.closed(); } });
  fill();
  frame = mapPanel(panel, 'peekPanel', home);
  frame.held($('.up-head', panel));
  draw();
}

export function closePeek() {
  if (!panel) return;
  clearTimeout(timer);
  frame.close();
  panel = frame = null;
}

// open(): is the game of the AI open? closed(): the user closed the panel; says(): how the test goes, for while there is no picture
export function setupPeek(of) {
  game = of;
  onLanguageChange(() => { if (panel) fill(); });
}
