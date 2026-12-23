// SPDX-License-Identifier: MPL-2.0
// Nothing of the editor answers while the test in the editor runs (ui/walkTest.js): no button, panel, shortcut, click on the map or file dropped on
// it, only the parts of the test itself (KEEP) and a window it opens. The rest is inert, and what the user does outside those parts stops here before
// any other part of the editor sees it: app.js imports this file first, so its listeners are the first ones of the page.
import { modalOpen } from '../editor/viewport.js';

// The layer over the map, its bar, the bar of the video being recorded, the notices and the screen that covers everything when the server is gone
const KEEP = '.walk-layer, .walk-bar, .media-bar, #overlay, #toasts';
const TYPED = '.walk-bar :is(input:not([type="checkbox"], [type="range"]), select, textarea)';       // what is typed in the panels of the test

let lock = null;                        // { key(e), refused(), off: the elements made inert }

// key(e): gets every key (down and up); refused(): something outside the test was clicked
export function lockEditor({ key, refused }) {
  unlockEditor();
  const off = [];
  const close = (box) => {
    for (const el of box.children) {
      if (el.matches(KEEP) || el.inert || (el.tagName === 'DIALOG' && !el.open)) continue;        // (a closed window may be opened by the test)
      if (el.querySelector(KEEP)) close(el);
      else { el.inert = true; off.push(el); }
    }
  };
  close(document.body);
  document.activeElement?.blur?.();
  document.body.classList.add('editor-locked');
  lock = { key, refused, off };
}

export function unlockEditor() {
  if (!lock) return;
  for (const el of lock.off) el.inert = false;
  document.body.classList.remove('editor-locked');
  lock = null;
}

// (what the editor itself sends, as the time an area changes in the View menu, goes on: only what comes from the user stops)
const stop = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
for (const type of ['keydown', 'keypress', 'keyup']) window.addEventListener(type, (e) => {
  if (!lock || !e.isTrusted || modalOpen()) return;
  // (the size of the page is the browser's; the numeric pad is the game's: Ctrl and Num+ are keys of the scripts)
  if (e.target.matches?.(TYPED)) { e.stopImmediatePropagation(); if (e.key === 'Escape' && type === 'keydown') e.target.blur(); return; }
  const zoom = (e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key) && !/^Numpad/.test(e.code);
  if (type !== 'keypress') lock.key(e);
  if (zoom) e.stopImmediatePropagation(); else stop(e);
}, true);
for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'auxclick', 'contextmenu']) window.addEventListener(type, (e) => {
  if (!lock || !e.isTrusted || modalOpen() || e.target.closest?.(KEEP)) return;
  stop(e);
  if (type === 'pointerdown') lock.refused?.();
}, true);
for (const type of ['dragenter', 'dragover', 'drop', 'paste', 'cut', 'copy']) window.addEventListener(type, (e) => {
  if (!lock || !e.isTrusted || modalOpen() || e.target.matches?.(TYPED)) return;
  if (type === 'dragover' && e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  stop(e);
}, true);
