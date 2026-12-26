// SPDX-License-Identifier: MPL-2.0
// 3D viewport: renderer, scene, sky and editor-style free camera (the water is in world/water.js).
import * as THREE from 'three';
import { throughHoles } from './pickHoles.js';
import { pictureOf } from './stillPicture.js';
import '../world/twoSides.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
THREE.ColorManagement.enabled = false;

// The camera keys (key codes, the place of the key on the keyboard); the Shortcuts window changes them (ui/keymap.js)
const CAM_KEYS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  up: ['KeyE', 'Space'], down: ['KeyQ', 'KeyC'], fast: ['ShiftLeft', 'ShiftRight'], slow: ['AltLeft'],
};
let MOVE_KEYS, SPEED_KEYS;
// fast and slow only change the speed: held alone (Shift + click, Alt + click) they do not move the camera nor hide the pointer
function cameraSets() {
  SPEED_KEYS = new Set([...CAM_KEYS.fast, ...CAM_KEYS.slow]);
  MOVE_KEYS = new Set(Object.values(CAM_KEYS).flat());
}
cameraSets();
export function setCameraKeys(map) {
  for (const k of Object.keys(CAM_KEYS)) if (Array.isArray(map?.[k])) CAM_KEYS[k] = map[k];
  cameraSets();
}
const SKY_TOP = new THREE.Color(0x6f9fd0);
const SKY_HORIZON = new THREE.Color(0xd8c9a8);

// The camera flies in one of two ways. Straight: every key, turn of the mouse and step of the wheel is applied at once. Cinematic (smooth): it
// goes into what is still to be done (rest) and the camera takes a part of that on every frame, so it starts and stops softly, with no jerk;
// it gets to the same place and at the same speed as in the straight way. Whoever puts the camera somewhere (setPose, lookAt) cancels the rest.
const SOFT = 0.14;               // seconds the camera is behind, at 100%
const GLIDE_REACH = 80;          // m: farther than this it is sent there at once
const TRAVEL_REACH = 400;        // m: the same for a flight (travel)
const STILL_FOR = 1000;          // ms: at the most, how long the same picture of the map stays on the screen without being drawn again

export class FlyCamera {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.yaw = 0; this.pitch = -0.2;
    this.speed = 25;           // units per second
    this.smooth = false; this.softness = 1;                // (the View menu: "Movimento cinematográfico" and how soft it is)
    this.rest = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 }; this.gliding = false;
    this.keys = new Set();
    this.looking = false;
    this.panning = false;
    this.enabled = true;
    this.trip = null;          // a flight to a place (travel)
    this.onHand = null;        // the user moved or turned the camera
    this.onMove = null;
    this.onActivity = null;
    this._movingState = false;
    this._stopTimer = null;

    const driving = () => [...this.keys].some(k => !SPEED_KEYS.has(k));      // a key that moves the camera is held
    this.updateCursorVisibility = () => {
      const shouldHide = this.looking || this.panning || (driving() && this._movingState);
      if (shouldHide) {
        document.body.classList.add('cursor-hidden');
        if (this.dom) this.dom.style.cursor = 'none';
      } else {
        document.body.classList.remove('cursor-hidden');
        if (this.dom) this.dom.style.cursor = '';
      }
    };

    const setMoving = (active) => {
      if (active) {
        if (this._stopTimer) { clearTimeout(this._stopTimer); this._stopTimer = null; }
        if (!this._movingState) {
          this._movingState = true;
          this.onActivity?.(true);
        }
        this.updateCursorVisibility();
      } else {
        if (this.looking || this.panning || driving()) return;
        if (this._stopTimer) clearTimeout(this._stopTimer);
        this._stopTimer = setTimeout(() => {
          this._stopTimer = null;
          if (!this.looking && !this.panning && !driving()) {
            this._movingState = false;
            this.onActivity?.(false);
            this.updateCursorVisibility();
          }
        }, 180);
      }
    };
    this.notifyActivity = setMoving;

    const kd = (e) => {
      if (!this.enabled || isTyping(e)) return;
      if (modalOpen()) return;
      if (e.ctrlKey || e.metaKey) return;
      const k = e.code;
      if (MOVE_KEYS.has(k)) {
        this.keys.add(k);
        if (driving()) setMoving(true);
        this.updateCursorVisibility();
        if (k === 'Space' || k.startsWith('Arrow') || k === 'AltLeft') e.preventDefault();
      }
    };
    const ku = (e) => {
      this.keys.delete(e.code);
      setMoving(false);
      this.updateCursorVisibility();
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.looking = false;
      this.panning = false;
      if (document.exitPointerLock && document.pointerLockElement === dom) {
        try { document.exitPointerLock(); } catch (_) {}
      }
      this.updateCursorVisibility();
      setMoving(false);
    });
    window.addEventListener('mouseup', (e) => {
      if ((e.button === 2 || e.button === undefined) && this.looking) {
        this.looking = false;
        this._edgeDir = 0;
        if (document.exitPointerLock && document.pointerLockElement === dom) {
          try { document.exitPointerLock(); } catch (_) {}
        }
        this.centerCursor();
        setMoving(false);
        this.updateCursorVisibility();
      }
      if ((e.button === 1 || e.button === undefined) && this.panning) {
        this.panning = false;
        try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
        this.centerCursor();
        setMoving(false);
        this.updateCursorVisibility();
      }
    });
    document.addEventListener('pointerlockchange', () => {
      // Does not cancel looking if the lock fails or changes
    });
    dom.addEventListener('contextmenu', e => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.button === 2) {
        this.looking = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this._lockedInitial = true;
        if (dom.requestPointerLock) {
          try {
            const p = dom.requestPointerLock();
            if (p && p.catch) p.catch(() => {
              try { dom.setPointerCapture(e.pointerId); } catch (_) {}
            });
          } catch (_) {
            try { dom.setPointerCapture(e.pointerId); } catch (_) {}
          }
        } else {
          try { dom.setPointerCapture(e.pointerId); } catch (_) {}
        }
        setMoving(true);
        this.updateCursorVisibility();
      }
      if (e.button === 1) {
        this.panning = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        try { dom.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
        setMoving(true);
        this.updateCursorVisibility();
      }
    });
    dom.addEventListener('pointerup', (e) => {
      if (e.button === 2) {
        this.looking = false;
        if (document.exitPointerLock && document.pointerLockElement === dom) {
          try { document.exitPointerLock(); } catch (_) {}
        }
        try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
        this.centerCursor();
        setMoving(false);
        this.updateCursorVisibility();
      }
      if (e.button === 1) {
        this.panning = false;
        try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
        this.centerCursor();
        setMoving(false);
        this.updateCursorVisibility();
      }
    });
    dom.addEventListener('pointercancel', (e) => {
      if (this.looking || this.panning) {
        this.looking = false;
        this.panning = false;
        if (document.exitPointerLock && document.pointerLockElement === dom) {
          try { document.exitPointerLock(); } catch (_) {}
        }
        try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
        this.centerCursor();
        setMoving(false);
        this.updateCursorVisibility();
      }
    });
    dom.addEventListener('pointermove', (e) => {
      let dx = 0;
      let dy = 0;
      const isLocked = document.pointerLockElement === dom;
      if (isLocked) {
        dx = e.movementX || 0;
        dy = e.movementY || 0;
        if (this._lockedInitial && (Math.abs(dx) > 200 || Math.abs(dy) > 200)) {
          dx = 0;
          dy = 0;
        }
        this._lockedInitial = false;
        this._edgeDir = 0;
      } else {
        const rawDx = (e.movementX !== undefined && e.movementX !== 0) ? e.movementX : (this.lastX !== undefined ? e.clientX - this.lastX : 0);
        const rawDy = (e.movementY !== undefined && e.movementY !== 0) ? e.movementY : (this.lastY !== undefined ? e.clientY - this.lastY : 0);
        if (this._recentering || Math.abs(rawDx) > 120 || Math.abs(rawDy) > 120) {
          dx = 0;
          dy = 0;
          this._recentering = false;
        } else {
          dx = rawDx;
          dy = rawDy;
        }
        if (this.looking) {
          const w = window.innerWidth;
          const h = window.innerHeight;
          const edgeMargin = 20;
          if (e.clientX <= edgeMargin) {
            this._edgeDir = -1;
            this._edgeSpeed = Math.max(3.5, Math.abs(rawDx) * 0.3 || 3.5);
            this.scheduleRecenter();
          } else if (e.clientX >= w - edgeMargin) {
            this._edgeDir = 1;
            this._edgeSpeed = Math.max(3.5, Math.abs(rawDx) * 0.3 || 3.5);
            this.scheduleRecenter();
          } else {
            this._edgeDir = 0;
            const cx = w / 2;
            const cy = h / 2;
            if (Math.hypot(e.clientX - cx, e.clientY - cy) > 260) {
              this.scheduleRecenter();
            }
          }
        }
      }
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.looking) {
        this.turn(-dx * 0.0035, -dy * 0.0035);
      } else if (this.panning) {
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        const s = this.speed * 0.01;
        this.move(right.multiplyScalar(-dx * s).addScaledVector(up, dy * s));
      }
    });
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      setMoving(true);
      this.wheel(e.deltaY, this.looking);
      setMoving(false);
    }, { passive: false });
    this.apply();
  }

  // The wheel: how fast the camera goes while it is being turned (looking), else a step ahead or back
  wheel(deltaY, looking) {
    if (looking) {
      this.speed = Math.max(2, Math.min(800, this.speed * (deltaY < 0 ? 1.2 : 1 / 1.2)));
      this.onSpeed?.(this.speed);
    } else this.move(this.aim().multiplyScalar((deltaY < 0 ? 1 : -1) * Math.max(2, this.speed * 0.25)));
  }
  // A key held or let go that someone else got (the free camera of Test in editor: ui/walkTools.js). true: it is one of the camera
  hold(code, down) {
    if (!MOVE_KEYS.has(code)) return false;
    if (down) this.keys.add(code); else this.keys.delete(code);
    return true;
  }

  scheduleRecenter() {
    if (this._recenterPending) return;
    this._recenterPending = true;
    setTimeout(() => {
      this._recenterPending = false;
      if (!this.looking && !this.panning) return;
      this._recentering = true;
      this.centerCursor();
    }, 16);
  }

  centerCursor() {
    const appLeft = window.screenX !== undefined ? window.screenX : (window.screenLeft || 0);
    const appTop = window.screenY !== undefined ? window.screenY : (window.screenTop || 0);
    const appW = window.outerWidth || window.innerWidth || 1200;
    const appH = window.outerHeight || window.innerHeight || 800;
    const sx = Math.round(appLeft + appW / 2);
    const sy = Math.round(appTop + appH / 2);
    // One request at a time and at most ~8 per second: each one is a round trip to the Python server
    const now = performance.now();
    if (this._centerBusy || now - (this._centerLast || 0) < 120) return;
    this._centerBusy = true;
    this._centerLast = now;
    try {
      fetch('/api/center_mouse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: sx, y: sy }),
      }).catch(() => {}).finally(() => { this._centerBusy = false; });
    } catch (_) { this._centerBusy = false; }
  }

  direction(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.pitch) * Math.cos(this.yaw), Math.cos(this.pitch) * Math.sin(this.yaw), Math.sin(this.pitch));
  }

  // Moves and turns by this much: now, or little by little in the cinematic way
  move(v) {
    this.trip = null; this.onHand?.();
    if (this.smooth) { this.rest.pos.add(v); this.gliding = true; return; }
    this.camera.position.add(v);
    this.camera.updateMatrixWorld();
    this.onMove?.();
  }
  turn(yaw, pitch) {
    this.trip = null; this.onHand?.();
    const r = this.smooth ? this.rest : null, up = Math.max(-1.55, Math.min(1.55, this.pitch + (r?.pitch || 0) + pitch));
    if (r) { r.yaw += yaw; r.pitch = up - this.pitch; this.gliding = true; return; }
    this.yaw += yaw; this.pitch = up;
    this.apply();
  }
  // Nothing left to do: the camera stops where it is
  still() { this.trip = null; if (!this.gliding) return; this.rest.pos.set(0, 0, 0); this.rest.yaw = this.rest.pitch = 0; this.gliding = false; }
  setSmooth(on, softness = 1) { this.softness = softness; if (this.smooth !== on) { this.still(); this.smooth = on; } }
  // Where it is going to be when it stops, and the way it will be looking
  goal() { if (this.trip) { const { to, yaw, turn, pitch, tilt } = this.trip; return { pos: to.clone(), yaw: yaw + turn, pitch: pitch + tilt }; } return { pos: this.camera.position.clone().add(this.rest.pos), yaw: this.yaw + this.rest.yaw, pitch: this.pitch + this.rest.pitch }; }
  aim() { const p = this.pitch + this.rest.pitch, y = this.yaw + this.rest.yaw; return new THREE.Vector3(Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), Math.sin(p)); }
  // Goes to a place, looking at a point of it: gliding when it is near and the cinematic way is on
  goTo(pos, at) {
    this.trip = null;
    if (!this.smooth || !this.enabled || document.hidden || this.camera.position.distanceTo(pos) > GLIDE_REACH) { this.camera.position.copy(pos); this.lookAt(at); return; }
    const d = new THREE.Vector3().subVectors(at, pos);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    const yaw = Math.atan2(d.y, d.x) - this.yaw;
    this.rest.pos.subVectors(pos, this.camera.position);
    this.rest.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.rest.pitch = Math.asin(Math.max(-1, Math.min(1, d.z))) - this.pitch;
    this.gliding = true;
  }
  // Flies to a place with a soft start and a soft end, looking at a point of it, in the straight way of moving too. From far away it is there at once
  travel(pos, at, seconds) {
    const d = new THREE.Vector3().subVectors(at, pos);
    if (d.lengthSq() < 1e-6) return;
    if (!this.enabled || document.hidden || this.camera.position.distanceTo(pos) > TRAVEL_REACH) { this.still(); this.camera.position.copy(pos); this.lookAt(at); return; }
    this.still();
    d.normalize();
    const turn = Math.atan2(d.y, d.x) - this.yaw;
    this.trip = { from: this.camera.position.clone(), to: pos.clone(), yaw: this.yaw, turn: Math.atan2(Math.sin(turn), Math.cos(turn)), pitch: this.pitch, tilt: Math.asin(Math.max(-1, Math.min(1, d.z))) - this.pitch, t: 0, seconds };
  }
  ride(dt) {
    const w = this.trip, u = Math.min(1, (w.t += dt) / w.seconds), k = u * u * (3 - 2 * u);
    this.camera.position.lerpVectors(w.from, w.to, k);
    this.yaw = w.yaw + w.turn * k; this.pitch = w.pitch + w.tilt * k;
    if (u === 1) this.trip = null;
    this.apply();
    this.onMove?.();
  }
  glide(dt) {
    const r = this.rest;
    let u = 1 - Math.exp(-dt / (SOFT * this.softness));
    if (r.pos.lengthSq() < 1e-6 && Math.abs(r.yaw) + Math.abs(r.pitch) < 4e-5) u = 1;
    this.camera.position.addScaledVector(r.pos, u);
    this.yaw += r.yaw * u; this.pitch += r.pitch * u;
    if (u === 1) this.still(); else { r.pos.multiplyScalar(1 - u); r.yaw *= 1 - u; r.pitch *= 1 - u; }
    this.apply();
    this.onMove?.();
  }

  apply() {
    const target = this.camera.position.clone().add(this.direction());
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }

  lookAt(point) {
    const d = new THREE.Vector3().subVectors(point, this.camera.position);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    this.still();
    this.yaw = Math.atan2(d.y, d.x);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.z)));
    this.apply();
  }

  setPose(pos, yaw, pitch) {
    this.still();
    this.camera.position.copy(pos);
    this.yaw = yaw; this.pitch = pitch;
    this.apply();
  }

  update(dt) {
    if (!this.enabled) { this.still(); return false; }
    const moved = this.drive(dt);
    if (this.trip) this.ride(dt);
    if (this.gliding) this.glide(dt);
    return moved || this.gliding || !!this.trip;
  }

  // What the keys and the mouse at the edge of the window ask for in this frame
  drive(dt) {
    let moved = false;
    if (this.looking && this._edgeDir) {
      this.turn(-this._edgeDir * (this._edgeSpeed || 2.5) * dt, 0);
      this.onMove?.();
      moved = true;
    }
    if (!this.keys.size) return moved;
    const k = this.keys;
    const held = (name) => CAM_KEYS[name].some(c => k.has(c));
    let mult = 1;
    if (held('fast')) mult = 4;
    if (held('slow')) mult = 0.25;
    const fwd = this.aim(), yaw = this.yaw + this.rest.yaw;
    const right = new THREE.Vector3(Math.sin(yaw), -Math.cos(yaw), 0);
    const v = new THREE.Vector3();
    if (held('forward')) v.add(fwd);
    if (held('back')) v.sub(fwd);
    if (held('right')) v.add(right);
    if (held('left')) v.sub(right);
    if (held('up')) v.z += 1;
    if (held('down')) v.z -= 1;
    if (v.lengthSq() === 0) return false;
    v.normalize().multiplyScalar(this.speed * mult * dt);
    this.move(v);
    return true;
  }
}

export function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

// A window in front of the map (the Export window and the panels docked beside the map leave the map free)
export const MODAL = 'dialog[open]:not(.docked):not(.docked-right)';
// A window open over the map (MODAL), asked every frame: a selector looks through the whole page, which the lists of a big project make
// long (0.8 ms with 3000 objects); the windows of the page are a few
const DIALOGS = document.getElementsByTagName('dialog');
export function modalOpen() {
  for (let i = 0; i < DIALOGS.length; i++) { const d = DIALOGS[i]; if (d.open && !d.classList.contains('docked') && !d.classList.contains('docked-right')) return true; }
  return false;
}

// Is the object drawn: it and every node above it are visible (three.js picks parts of hidden nodes too)
export function isShown(o) {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export class Viewport {
  constructor(container) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false, stencil: true });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.3, 6000);
    this.camera.position.set(2495, -1700, 30);
    this.scene.add(this.camera);
    this.setupSky();
    this.hemiLight = new THREE.HemisphereLight(0xfff4e0, 0x8a8880, 2.0);
    this.hemiLight.position.set(0, 0, 1);
    this.scene.add(this.hemiLight);
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
    this.scene.add(this.ambientLight);
    this.sun = new THREE.DirectionalLight(0xffffff, 0.95);
    this.sun.position.set(40, -60, 100);
    this.scene.add(this.sun);
    this.fly = new FlyCamera(this.camera, renderer.domElement);
    // Initial view (empty project with no saved camera): Grove Street
    this.fly.setPose(new THREE.Vector3(2516.859, -1699.420, 26.124), 2.319, -0.098);
    this.frameCallbacks = [];
    this.timer = new THREE.Timer();
    this.timer.connect(document);
    this.fps = 0; this._fpsT = 0; this._fpsN = 0;
    this.renderRequested = true;
    let resizeRaf = 0;
    this._ro = new ResizeObserver(() => {
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        this.resize();
      });
    });
    this._ro.observe(container);
    this.resize(true);
    this.applySize();

    let lastRenderTime = 0;
    // The only place that asks the screen for a frame: never with one already asked for, or there would be two loops from then on
    let asked = false;
    this._frame = () => { clearTimeout(this._nap); this._nap = 0; if (!asked) { asked = true; requestAnimationFrame((t) => { asked = false; loop(t); }); } };
    // Still, the picture is compared here, by the clock alone: asking the screen for a frame costs more than the comparison, and the frame would be left
    // empty. Hidden, the screen gives no frames, and nothing runs until it does
    const nap = () => { this._nap = 0; if (this._still && !document.hidden) loop(performance.now(), true); else this._frame(); };
    const loop = (timestamp, quiet = false) => {
      // Dynamic frame rate (FPS) control for smart CPU saving:
      const isHidden = document.hidden;
      const isModalOpen = modalOpen() && !this.liveModal?.();   // liveModal: a window shows something moving in the map
      const isCameraActive = this.fly?._movingState || this.fly?.looking || this.fly?.panning || this.fly?.trip || (this.fly?.keys?.size > 0);
      const isInteracting = isCameraActive || this.renderRequested || this.isBusy?.();   // isBusy: an item is being dragged

      let targetFps = 60; // Default limit of 60 FPS (fluid and smooth, eliminating the waste of 144Hz/240Hz)
      if (isHidden || this.lowFps) {
        targetFps = 2; // Hidden tab or minimized, or the models of a photo of the radar loading (ui/radarPhoto.js): 2 FPS (almost 0% CPU)
      } else if (isModalOpen || !isInteracting) {
        // Idle (camera not moving) or a window open over the map: 30 FPS (perfect pickup animation with very low CPU).
        // A window used to drop it to 5 FPS: as no step of time goes past 0.1 s (dt below), everything moving in the map
        // (actors, animated objects, particles, a preview) went at half its speed, in jerks, until the window closed
        targetFps = 30;
      }

      const minInterval = 1000 / targetFps;
      const elapsed = timestamp - lastRenderTime;
      // Still, the screen is not asked for every one of its frames (144 a second in some) only to let most of them go: the loop sleeps until
      // shortly before the next picture, and anything the user does wakes it (wake() below)
      const due = elapsed >= minInterval - 1;                           // (the clock of the screen shakes a little: without the slack a frame was lost now and then)
      const late = due ? (elapsed + 1) % minInterval - 1 : elapsed;      // since the beat this picture belongs to (it may come up to 1 ms before it)
      const rest = minInterval - late - (quiet ? 0 : 9);
      if (rest > 8 && !isInteracting) this._nap = setTimeout(nap, rest); else this._frame();
      // (a new size empties the picture: it is given here and drawn at once, or the map would blink)
      const sized = this.applySize();
      if (this._fresh && !this.capture) { this._fresh = false; this.draw(); return; }      // (what the clock found new)
      if (!due && !sized) return;

      lastRenderTime = timestamp - late;

      this.timer.update();
      const dt = Math.min(0.1, this.timer.getDelta());
      this._still = false;
      if (this.capture) return;                              // (a video being made draws its own frames, one fixed step each: ui/media.js)
      this.step(dt);
      if (isInteracting || this.renderRequested || sized) this._picture = undefined; else this._still = this.samePicture(timestamp);
      if (!this._still) {
        this._fresh = quiet;
        if (quiet) { this._frame(); return; }                // (drawn in a frame of the screen, as any other)
        this.draw();
      }
      this._fpsT += dt; this._fpsN++;
      if (this._fpsT >= 0.5) { this.fps = Math.round(this._fpsN / this._fpsT); this._fpsT = 0; this._fpsN = 0; }
      this.renderRequested = false;
    };
    for (const name of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'focus']) window.addEventListener(name, () => this.wake(), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this.wake());
    this._frame();
  }

  requestRender() {
    this.renderRequested = true;
    this.wake();
  }

  // Ends the sleep of the loop above
  wake() {
    if (this._nap) this._frame();
  }

  // Nothing asked for a picture: is it the one already on the screen (editor/stillPicture.js)? Then it stays there, and is drawn once a second at the
  // least. While something moves in sight, it looks at 2 pictures in every 8, so that a map in motion pays almost nothing for the question
  samePicture(now) {
    if (this._blind > 0) { this._blind--; this._picture = undefined; return false; }
    this.gameLight?.update(this.camera);
    const was = this._picture, p = this._picture = pictureOf(this.scene, this.camera, this.gameLight);
    if (p !== null && p === was && now - this._drawnAt < STILL_FOR) return true;
    if (was !== undefined && p !== was || p === null) this._blind = 6;
    this._drawnAt = now;
    return false;
  }

  setupSky() {
    // Sky gradient as the background (horizon color is also the fog color)
    const c = document.createElement('canvas'); c.width = 2; c.height = 256;
    const g = c.getContext('2d');
    this.skyCanvas = c;
    this.skyContext = g;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#' + SKY_TOP.getHexString());
    grad.addColorStop(0.62, '#a9c2d9');
    grad.addColorStop(1, '#' + SKY_HORIZON.getHexString());
    g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
    this.skyTexture = new THREE.CanvasTexture(c);
    this.scene.background = this.skyTexture;
    this.scene.fog = new THREE.Fog(0xc7c6b8, 400, 2400);
    this._baseFogFar = 2400;
  }

  setFogDistance(far) {
    this._baseFogFar = Math.max(3000, far * 1.25);
    if (!this.gameLight) { this.scene.fog.near = far * 0.45; this.scene.fog.far = this._baseFogFar; }
    this.camera.far = Math.max(4000, far * 1.6);
    this.camera.updateProjectionMatrix();
  }

  // The sky and the light of the game's own timecyc.dat (world/gameLight.js), when the file could be read
  setGameLight(l) {
    this.gameLight = l;
    if (l) { l.override = this.skyTable || null; l.own = this.lightBoxes || null; }     // (the sky and the light zones of the project: ui/skyState.js, ui/gameZoneState.js)
    this.brightNight = this._brightNight ?? true;
    this.scene.background = l ? null : this.skyTexture;
    if (this._env) this.setEnvironment(...this._env);
  }

  // The night of the game is dark: with this on, the map is brighter by night than in the game, to see what is being edited
  set brightNight(on) {
    this._brightNight = on;
    if (this.gameLight && this.gameLight.readable !== on) { this.gameLight.readable = on; this.gameLight.key = ''; this.requestRender(); }
  }

  // The Sky and weather tab of the World window: the map as far as the game draws it (far clip and fog start of the hour: world/gameLight.js)
  set exactSky(on) {
    if (this._exactSky === !!on) return;
    this._exactSky = !!on;
    if (this.gameLight) this.gameLight.key = '';
    this.requestRender();
  }
  get exactSky() { return !!this._exactSky; }

  // The interiors of the game (high above the map) are seen with the same sky, weather and hour as the rest of the map.
  // Without the timecyc.dat of the game, the colors below (a plain sky and light for each kind of weather and part of the day)
  setEnvironment(weatherId = 10, hour = 10, minute = 0) {
    this._env = [weatherId, hour, minute];
    if (this.gameLight) { this.gameLight.set(weatherId, hour + minute / 60); this.requestRender(); return; }
    this.scene.background = this.skyTexture;
    const time = hour + minute / 60.0;
    const w = Math.max(0, Math.min(45, weatherId | 0));

    // Sun angle: 6h = East (+X), 12h = Zenith (+Z), 18h = West (-X)
    const rad = ((time - 6) / 12) * Math.PI;
    const isDay = time >= 5.5 && time <= 19.5;
    const isDawn = time >= 4.8 && time < 6.8;
    const isDusk = time >= 18.0 && time < 20.5;
    const isNight = time < 4.8 || time >= 21.0;

    let sunX = -Math.cos(rad);
    let sunY = 0.3 * Math.sin(rad * 2);
    let sunZ = Math.sin(rad);

    if (!isDay) {
      // Positions the soft moon at night
      sunZ = Math.max(0.3, -sunZ * 0.8);
      sunX = -sunX;
    }
    this.sun.position.set(sunX * 60, sunY * 60, Math.max(30, sunZ * 80));

    // SA-MP weather conditions (0 to 45)
    const isRain = w === 8 || w === 16 || w === 33;
    const isFog = w === 4 || w === 9 || w === 20 || w === 44;
    const isSand = w === 19;
    const isOvercast = w === 3 || w === 21;

    let topColor, midColor, horizColor, hemiSky, hemiGround, sunColor, hemiInt, sunInt, ambientInt;

    if (isNight) {
      topColor = '#080d1a';
      midColor = '#0f172a';
      horizColor = '#1e293b';
      hemiSky = 0x64748b;
      hemiGround = 0x334155;
      sunColor = 0xa5b4fc;
      hemiInt = 1.4;
      sunInt = 0.6;
      ambientInt = 0.75;
    } else if (isDawn) {
      topColor = '#2b3a67';
      midColor = '#8d5b4c';
      horizColor = '#e28743';
      hemiSky = 0xf4a261;
      hemiGround = 0x6b5b52;
      sunColor = 0xffb703;
      hemiInt = 1.8;
      sunInt = 0.95;
      ambientInt = 0.85;
    } else if (isDusk) {
      topColor = '#1f2041';
      midColor = '#69306d';
      horizColor = '#e0533c';
      hemiSky = 0xf26419;
      hemiGround = 0x5a485a;
      sunColor = 0xf3722c;
      hemiInt = 1.8;
      sunInt = 0.95;
      ambientInt = 0.85;
    } else if (isRain) {
      topColor = '#33373d';
      midColor = '#4a5059';
      horizColor = '#606770';
      hemiSky = 0x9ca3af;
      hemiGround = 0x6b7280;
      sunColor = 0xd1d5db;
      hemiInt = 1.7;
      sunInt = 0.7;
      ambientInt = 0.85;
    } else if (isFog) {
      if (w === 44) {
        topColor = '#3b4d3c'; midColor = '#506652'; horizColor = '#708a73';
        hemiSky = 0x86efac; hemiGround = 0x4d5a4e; sunColor = 0xbbf7d0;
      } else {
        topColor = '#5b6169'; midColor = '#787f88'; horizColor = '#9aa0a6';
        hemiSky = 0xd1d5db; hemiGround = 0x6b7280; sunColor = 0xe5e7eb;
      }
      hemiInt = 1.8;
      sunInt = 0.7;
      ambientInt = 0.85;
    } else if (isSand) {
      topColor = '#8c6239';
      midColor = '#b3824b';
      horizColor = '#cca066';
      hemiSky = 0xfde047;
      hemiGround = 0x78552b;
      sunColor = 0xfef08a;
      hemiInt = 1.8;
      sunInt = 0.8;
      ambientInt = 0.85;
    } else if (isOvercast) {
      topColor = '#5c6b77';
      midColor = '#7c8d99';
      horizColor = '#a8b6bf';
      hemiSky = 0xcbd5e1;
      hemiGround = 0x64748b;
      sunColor = 0xf1f5f9;
      hemiInt = 1.9;
      sunInt = 0.85;
      ambientInt = 0.85;
    } else {
      // Dia claro / ensolarado
      topColor = '#4a8fe7';
      midColor = '#8dc0f2';
      horizColor = '#d9e7f8';
      hemiSky = 0xfff4e0;
      hemiGround = 0x8a8880;
      sunColor = 0xffffff;
      hemiInt = 2.0;
      sunInt = 1.0;
      ambientInt = 0.95;
    }

    if (this.skyContext) {
      const g = this.skyContext;
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, topColor);
      grad.addColorStop(0.55, midColor);
      grad.addColorStop(1, horizColor);
      g.fillStyle = grad;
      g.fillRect(0, 0, 2, 256);
      this.skyTexture.needsUpdate = true;
    }

    const cHoriz = new THREE.Color(horizColor);
    this.scene.fog.color.copy(cHoriz);

    const baseFar = this._baseFogFar || 2400;
    if (isFog) {
      this.scene.fog.near = 10;
      this.scene.fog.far = Math.min(baseFar, 450);
    } else if (isRain || isSand) {
      this.scene.fog.near = 30;
      this.scene.fog.far = Math.min(baseFar, 800);
    } else {
      this.scene.fog.near = baseFar * 0.35;
      this.scene.fog.far = baseFar;
    }

    this.hemiLight.color.setHex(hemiSky);
    this.hemiLight.groundColor.setHex(hemiGround);
    this.hemiLight.intensity = hemiInt;
    this.hemiLight.position.set(0, 0, 1);

    this.sun.color.setHex(sunColor);
    this.sun.intensity = sunInt;

    if (this.ambientLight) {
      this.ambientLight.intensity = ambientInt;
    }
  }

  get dom() { return this.container; }

  // The size asked for by resize(), given right before the map is drawn. true when it changed
  applySize() {
    const size = this._size, c = this.renderer.domElement, d = this.renderer.getPixelRatio();
    if (!size || this.capture) return false;
    this._size = null;
    if (c.width === Math.floor(size[0] * d) && c.height === Math.floor(size[1] * d)) return false;
    this.renderer.setSize(...size, false);
    return true;
  }

  // drawAt: [width, height] in pixels when what is drawn has not the size it has on the page (the test in the editor: ui/walkScreen.js)
  resize(immediate = false) {
    if (this.capture) return;                                // (a video keeps its own size until it ends)
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    if (this._lastW === w && this._lastH === h) return;
    this._lastW = w;
    this._lastH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderRequested = true;

    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    if (immediate) {
      this._size = this.drawAt || [w, h];
    } else {
      this._resizeTimer = setTimeout(() => {
        this._resizeTimer = null;
        if (this.renderer && this.container && !this.capture) {
          const cw = this.container.clientWidth, ch = this.container.clientHeight;
          if (cw && ch) {
            this._size = this.drawAt || [cw, ch];
            this.camera.aspect = cw / ch;
            this.camera.updateProjectionMatrix();
            this.renderRequested = true;
          }
        }
      }, 60);
    }
  }

  onFrame(cb) { this.frameCallbacks.push(cb); }

  // One step of everything that moves in the map (dt: seconds)
  step(dt) {
    for (const cb of this.frameCallbacks) cb(dt);
    this.fly.update(dt);
  }

  // Draws the map: on the screen, or into target (a photo or a poster: ui/media.js) seen from another camera. lightAt: where the light of
  // the game is taken (a poster sees the map from far above, where the game has the light of its rooms); fog: false draws without it
  draw(camera = this.camera, target = null, lightAt = camera, { fog = true } = {}) {
    const r = this.renderer, f = this.scene.fog, light = this.gameLight;
    r.setRenderTarget(target);                               // (with no target, the map is drawn on the screen)
    light?.update(lightAt);
    const far = camera.far, clip = light && camera.isPerspectiveCamera ? light.clip : 0;   // (the Sky and weather tab: nothing past the far clip of the game)
    const fogWas = f && !fog ? [f.near, f.far] : null;
    if (clip) { camera.far = clip; camera.updateProjectionMatrix(); }
    // (the shadows need a stencil: world/castShadows.js; a poster sees far more than the places near the camera that have them and the light of the lamps)
    const off = [this.stencilled && (!fog || (target && !target.stencilBuffer)) ? this.stencilled : null, ...(fog ? [] : [this.lampPools, this.nightSky, ...(this.weatherLayers || [])])].filter(o => o?.visible);
    for (const o of off) o.visible = false;
    if (fogWas) { f.near = 1e7; f.far = 2e7; }               // (pushed away, not taken off: the shaders stay as they are)
    light?.begin();
    try { r.render(this.scene, camera); } finally {
      light?.end();
      for (const o of off) o.visible = true;
      if (fogWas) [f.near, f.far] = fogWas;
      if (clip) { camera.far = far; camera.updateProjectionMatrix(); }
      if (target) r.setRenderTarget(null);
    }
  }


  ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  // The nearest hit that is drawn (a part inside a hidden node does not count) and that accept() takes; an item of the project is also taken
  // through the gaps of what is in front of it
  raycast(ndc, objects, far = Math.max(4000, this.camera.far), accept = null) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    rc.far = far;
    const hits = rc.intersectObjects(objects, true);
    return throughHoles(hits.filter(h => isShown(h.object) && !h.object.userData.noPick && (!accept || accept(h))));
  }
}
