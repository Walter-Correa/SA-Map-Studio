// SPDX-License-Identifier: MPL-2.0
// Memory nothing uses any more goes back to the system. While a map is read and the camera travels the editor makes and forgets hundreds of MB, and the
// window would keep them until it runs short. Here they are picked up at a moment nobody notices (it takes about a fifth of a second): with nothing being
// read, the mouse and the keyboard still and, in the test in the editor, the player standing still.
// Only the window of the program can do it (serve.py asks for it); in a browser it takes care of itself.
import { walkNow } from './walkTest.js';
import { mediaBusy } from './media.js';

const MB = 1048576;
const EVERY = 3000, APART = 20000;                    // ms between two looks, and between two times it is done
const MAP = { still: 1500, grown: 50 * MB }, TEST = { still: 4000, grown: 150 * MB };        // how long everything has been still, and how much there is more than after the last time

export function setupMemory(app) {
  if (typeof window.gc !== 'function' || !performance.memory) return;
  let touched = 0, done = -APART, least = 0, at = false, tested = false;
  const touch = () => { touched = performance.now(); };
  for (const name of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup']) window.addEventListener(name, touch, { capture: true, passive: true });
  setInterval(async () => {
    const now = performance.now(), w = walkNow(), rule = w ? TEST : MAP, { models } = app.editor || {};
    const left = tested && !w;                                                              // (the test ended: what it had is not used any more)
    if (w) tested = true;
    if (at || !models || now - done < APART || now - touched < rule.still || models.pool.jobs.size || models.uploads.length || app.streamer?.loading || mediaBusy() || w?.keys.down.size) return;
    if (!left && performance.memory.usedJSHeapSize - least < rule.grown) return;
    at = true; tested = !!w;
    try { await window.gc({ type: 'major', execution: 'async', flavor: 'last-resort' }); } catch { /* it stays as it is */ }
    least = performance.memory.usedJSHeapSize; done = performance.now(); at = false;
  }, EVERY);
}
