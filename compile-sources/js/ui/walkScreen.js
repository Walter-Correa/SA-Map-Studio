// SPDX-License-Identifier: MPL-2.0
// The screen of the game during "Test in editor" (ui/walkTest.js): it covers the whole editor (the menus and the panels are out of the way), in the
// shape of the resolution chosen in the bar, with black at the sides or above when the window has another shape, so the map, the radar and the
// TextDraws have the proportions they have in the game. The camera sees what the one of the game sees: 70 degrees from side to side, and as much
// from top to bottom as the shape of the screen gives. What is drawn over the map is drawn at the real pixels of the screen.
import * as THREE from 'three';
import { app, $, esc, store } from './common.js';
import { t } from './i18n.js';
import { gameOnly, TEST_KINDS } from './gameOnly.js';
import { TD_SCREEN } from '../editor/tdrender.js';

export const FOV = 70;                  // degrees from side to side, standing still (world: CDraw)
const SIZES = ['640x480', '800x600', '1024x768', '1280x720', '1280x1024', '1366x768', '1600x900', '1920x1080', '2560x1080', '2560x1440', '3440x1440', '3840x2160'];
const OWN_MOST = 2.1e6;                 // pixels drawn when no resolution was chosen (1920 x 1080): a bigger monitor does not cost more
const MARKS_EVERY = 0.4;                // s between two looks for something new that only the editor draws

export class WalkScreen {
  // resized(): the canvases over the map changed their size
  constructor(layer, resized) {
    const vp = app.vp;
    this.layer = layer; this.resized = resized;
    this.canvases = [];                                    // { c, x, y, w, h: its place in the screen (parts of 1) }
    this.film = null;                                      // [width, height] of the video being recorded (ui/media.js)
    this.saved = { fov: vp.camera.fov };
    this.k = [1, 1];                                       // from the pixels of TD_SCREEN to the ones of the canvases
    this.fov = FOV;
    // (nothing of what is selected, nor the proposal of the AI, is in the test, with the marks of the editor or without them)
    app.editor.showSelected(false);
    app.editor.selHeld = true;
    this.marks = store.get('walkMarks', false) ? null : gameOnly(false, TEST_KINDS);
    this.marksAt = 0;
    document.body.classList.add('walk-full');
    this.onResize = () => this.fit();
    window.addEventListener('resize', this.onResize);
    document.addEventListener('fullscreenchange', this.onResize);
    // (in the next frame: a size changed while the browser is telling about the sizes is an error for it, "ResizeObserver loop")
    this.bars = new ResizeObserver(() => { cancelAnimationFrame(this.later); this.later = requestAnimationFrame(this.onResize); });
    this.bars.observe($('#mapBars'));
    this.fit();
  }

  // A canvas over the map: where it is in the screen, in parts of it
  canvas(cls, x = 0, y = 0, w = 1, h = 1) {
    const c = document.createElement('canvas');
    c.className = cls;
    Object.assign(c.style, { position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, pointerEvents: 'none' });
    this.canvases.push({ c, x, y, w, h });
    this.size(this.canvases.at(-1));
    this.layer.append(c);
    return c;
  }
  size({ c, w, h }) {
    const W = Math.max(1, Math.round(this.px[0] * w)), H = Math.max(1, Math.round(this.px[1] * h));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  }
  // The drawing of a canvas of the whole screen in the pixels of TD_SCREEN
  begin(ctx) { ctx.setTransform(this.k[0], 0, 0, this.k[1], 0, 0); }

  // ------------------------------------------------------------- a video of the test (ui/media.js)
  // The screen takes the shape of the video while it is recorded (null: its own again)
  record(size) {
    this.film = size;
    this.mix = null;
    if (!this.gone) this.fit();
  }
  // The frame of the video: the map just drawn, with the screen of the game over it
  frame(map) {
    const [w, h] = this.film;
    if (!this.mix) { this.mix = document.createElement('canvas'); this.mix.width = w; this.mix.height = h; }
    const ctx = this.mix.getContext('2d', { alpha: false });
    ctx.drawImage(map, 0, 0, w, h);
    this.over(ctx, w, h);
    return this.mix;
  }
  // The screen of the game over a picture of the map
  over(ctx, w, h) { for (const p of this.canvases) if (p.c.isConnected && !p.c.hidden) ctx.drawImage(p.c, p.x * w, p.y * h, p.w * w, p.h * h); }

  // ------------------------------------------------------------- its place and its size
  get choice() { const v = store.get('walkScreen', 'monitor'); return v === 'window' || SIZES.includes(v) ? v : 'monitor'; }
  get folded() { return !!store.get('walkFold', false); }
  // [width, height] of the screen of the game
  resolution(choice = this.choice) {
    if (this.film) return this.film;
    if (SIZES.includes(choice)) return choice.split('x').map(Number);
    const d = window.devicePixelRatio || 1;
    return choice === 'window' ? [window.innerWidth * d, (window.innerHeight - this.barHeight()) * d] : [window.screen.width * d, window.screen.height * d];
  }
  // (folded, the bar goes over what is left, or over the screen itself)
  barHeight() { return this.folded ? 0 : Math.ceil($('#mapBars').getBoundingClientRect().height) + 12; }
  fit() {
    const vp = app.vp, map = $('#viewport');
    if ((vp.capture && !this.film) || this.gone) return;
    const W = window.innerWidth, H = window.innerHeight, top = Math.min(this.barHeight(), H * 0.4), [rw, rh] = this.resolution(), shape = rw / rh;
    const w = Math.round(Math.min(W, (H - top) * shape)), h = Math.round(Math.min(H - top, W / shape)), x = Math.round((W - w) / 2);
    // (what is left goes above when the bar needs it there)
    const y = this.folded ? H - h : Math.round(top + (H - top - h) / 2);
    for (const [n, v] of [['x', x], ['y', y], ['w', w], ['h', h]]) map.style.setProperty(`--walk-${n}`, `${v}px`);
    const d = window.devicePixelRatio || 1, own = SIZES.includes(this.choice) ? Infinity : Math.sqrt(OWN_MOST / Math.max(1, w * h * d * d));
    const k = Math.min(1, rw / (w * d), own), px = [Math.max(1, Math.round(w * d * k)), Math.max(1, Math.round(h * d * k))], text = [Math.round(w * d), Math.round(h * d)];
    if (!this.film) {
      vp.drawAt = px;
      vp._lastW = 0;                                       // (the same place with another number of pixels is a new size too)
      vp.resize(true);
    }
    this.px = this.film || text;                           // (a video has the pixels of the video)
    this.k = [this.px[0] / TD_SCREEN.w, this.px[1] / TD_SCREEN.h];
    for (const c of this.canvases) this.size(c);
    this.look(this.fov, true);
    this.resized?.();
  }
  // How much the camera sees from side to side (degrees)
  look(fov, now = false) {
    const cam = app.vp.camera;
    if (!now && Math.abs(fov - this.fov) < 0.01) return;
    this.fov = fov;
    cam.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) / cam.aspect));
    cam.updateProjectionMatrix();
  }
  tick(now) {
    if (this.marks && now >= this.marksAt) { this.marksAt = now + MARKS_EVERY; this.marks.pass(); }
  }

  // ------------------------------------------------------------- what the bar has of it
  options() {
    const now = this.choice, d = window.devicePixelRatio || 1, own = `${Math.round(window.screen.width * d)} × ${Math.round(window.screen.height * d)}`;
    const opt = (v, text) => `<option value="${v}"${v === now ? ' selected' : ''}>${esc(text)}</option>`;
    return `<label class="walk-opt"><span>${esc(t('Resolução do jogo'))}</span><select data-walk-screen="size" title="${esc(t('A tela do teste fica com o formato desta resolução, como no jogo'))}">${opt('monitor', t('A do monitor ({0})', own))}${opt('window', t('Janela inteira'))}${SIZES.map(s => opt(s, s.replace('x', ' × '))).join('')}</select></label>`
      + `<label class="walk-opt check"><input type="checkbox" data-walk-screen="marks"${store.get('walkMarks', false) ? ' checked' : ''}><span>${esc(t('Mostrar as marcas do editor'))}</span></label>`;
  }
  // true when the change was of one of them
  input(e) {
    const what = e.target.dataset?.walkScreen;
    if (!what) return false;
    if (what === 'size') { store.set('walkScreen', e.target.value); this.fit(); } else if (what === 'marks') {
      store.set('walkMarks', e.target.checked);
      if (e.target.checked) { this.marks?.restore(); this.marks = null; } else this.marks = gameOnly(false, TEST_KINDS);
    }
    app.vp.requestRender();
    return true;
  }
  // The whole monitor: the window of the app takes it (serve.py); in a browser, the page does
  get full() { return !!this.window || !!document.fullscreenElement; }
  async toggleFull() {
    const on = !this.full;
    if (!document.fullscreenElement) {
      const r = await fetch('/api/window/full', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) }).then(x => x.json()).catch(() => null);
      if (r?.ok) { this.window = !!r.full; this.onResize(); return; }
    }
    try { if (on) { await document.documentElement.requestFullscreen(); this.ours = true; } else await document.exitFullscreen(); } catch { /* the browser does not allow it */ }
  }

  dispose() {
    const vp = app.vp;
    this.gone = true;
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('fullscreenchange', this.onResize);
    this.bars.disconnect(); cancelAnimationFrame(this.later);
    if (this.window) this.toggleFull(); else if (this.ours && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    app.editor.selHeld = false;
    this.marks?.restore();
    app.editor.showSelected(true);
    document.body.classList.remove('walk-full');
    for (const n of 'xywh') $('#viewport').style.removeProperty(`--walk-${n}`);
    vp.drawAt = null; vp._lastW = 0;
    vp.camera.fov = this.saved.fov;
    vp.resize(true);
    vp.camera.updateProjectionMatrix();
  }
}
