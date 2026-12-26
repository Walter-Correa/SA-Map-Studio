// SPDX-License-Identifier: MPL-2.0
// The mouse of "Test in editor" (ui/walkTest.js). Held by the game, as in the game itself: it turns the camera without a button down and its buttons are
// the ones of the game. Esc gives it back for the bar and its panels; a click on the game takes it again. It is taken in the same instant, by hiding it and
// putting it back in the middle of the window, and the browser locks it as soon as it lets that be done (or never: it stays held the first way).
import { store } from './common.js';

const AGAIN = 1300;                     // ms: after Esc the browser refuses to lock the pointer again for this long
const JUMP = 180;                       // px: a move this long is the pointer put back in the middle, not the hand
const EDGE = 0.25;                      // of the window: how near its sides the hidden pointer gets before it goes back to the middle

export class WalkMouse {
  // changed(held): it was taken or given back
  constructor(layer, changed) {
    this.layer = layer; this.changed = changed;
    this.held = false; this.soft = false; this.freedAt = -1e9; this.fresh = false; this.quiet = false;       // (quiet: started by the AI, it waits for a click of the user)
    this.onLock = () => {
      // (given back before the browser answered: it does not keep it)
      if (document.pointerLockElement === layer) { if (this.held) { this.soft = false; this.fresh = true; } else document.exitPointerLock(); } else if (this.held && !this.soft) this.set(false);
    };
    document.addEventListener('pointerlockchange', this.onLock);
  }
  // Chosen in the options: false, the mouse is dragged
  get wanted() { return store.get('walkMouse', true); }
  // Just given back: the Esc that did it does nothing else (a panel stays open)
  get justFreed() { return performance.now() - this.freedAt < 350; }

  set(on) {
    clearTimeout(this.timer);
    if (this.held === on) return;
    this.held = on;
    if (on) this.fresh = true; else { this.soft = false; this.freedAt = performance.now(); }
    this.layer.classList.toggle('held', on);
    this.changed?.(on);
  }
  grab() {
    if (this.held || this.gone || this.quiet || !this.wanted || !this.layer.isConnected) return;
    const rest = this.freedAt + AGAIN - performance.now();
    this.soft = true;
    this.set(true);
    if (rest > 0) this.timer = setTimeout(() => this.lock(), rest); else this.lock();
  }
  lock() {
    if (!this.held || !this.soft || this.gone || !this.layer.isConnected) return;
    try { this.layer.requestPointerLock()?.catch?.(() => { }); } catch { /* it stays hidden and kept in the middle */ }
  }
  release() {
    clearTimeout(this.timer);
    if (document.pointerLockElement === this.layer) document.exitPointerLock();
    this.set(false);
  }
  // How far the hand went with this event of the layer ([dx, dy]), or null when the game does not have the mouse
  move(e) {
    if (!this.held) return null;
    const dx = e.movementX || 0, dy = e.movementY || 0;
    if (this.soft) {
      const u = e.clientX / window.innerWidth, v = e.clientY / window.innerHeight;
      if (u < EDGE || u > 1 - EDGE || v < EDGE || v > 1 - EDGE) this.middle();
    }
    if (this.fresh || Math.abs(dx) > JUMP || Math.abs(dy) > JUMP) { this.fresh = false; return [0, 0]; }
    return [dx, dy];
  }
  // The hidden pointer back to the middle of the window (serve.py moves it)
  middle() {
    if (this.asking || !document.hasFocus()) return;
    this.asking = true;
    const x = Math.round((window.screenX || 0) + (window.outerWidth || window.innerWidth) / 2), y = Math.round((window.screenY || 0) + (window.outerHeight || window.innerHeight) / 2);
    fetch('/api/center_mouse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x, y }) }).catch(() => { }).finally(() => { this.asking = false; });
  }
  dispose() {
    this.release();
    this.gone = true;
    document.removeEventListener('pointerlockchange', this.onLock);
  }
}
