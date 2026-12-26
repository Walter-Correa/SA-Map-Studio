// SPDX-License-Identifier: MPL-2.0
// The AI building before the eyes of the user: what each run of its commands makes comes to the map one thing after the other, in the order it was made, and
// the camera goes with it, from one thing to the next, as near as the Focus command (F) for its size. The camera is the user's as soon as they move it or click on the map. The AI never waits
// for any of this.
import * as THREE from 'three';
import { app } from './common.js';
import { proposalThings, refreshProposal, reveal } from './aiPreview.js';
import { walking } from './walkTest.js';
import { modalOpen } from '../editor/viewport.js';

const STEP = 160, RUN = 9000, HURRY = 1800;       // ms: from one thing to the next; for a whole run to appear, at most; for what is left when the AI ends
const NEAR = 2.2, SHOTS = 14;                     // things seen together: no wider than this many times the biggest of them; the most views of a run
const HOP = 0.6, FLIGHT = 1.2, STAY = 500;        // s: from one view to the next, near and far; ms: looking at what was made there
const ASLEEP = 1500;                              // ms without a picture of the map: the page was out of sight, and what came meanwhile appears at once

let queue = [], hurry = false, last = 0, next = 0, bound = false;
let follows = true, freed = false, asked = false, told = () => {}, seen = null;      // asked: the user goes to the proposal; seen: the middle of the last view
let latest = [], ended = false;                                       // the things made for the last request; ended: the next ones are for another

export const following = () => follows && !freed;
// Is the camera free to be moved? Not while the user holds something, or another tool or window has the map
const mayMove = () => {
  const ed = app.editor, fly = app.vp.fly;
  return following() && fly.enabled && !walking() && !ed.tc.dragging && !ed.placing && !ed.clickHook && !fly.looking && !fly.panning && !fly.keys.size && !modalOpen() && !app.vp.capture;
};
// What the camera is to show, for Editor.frameOn: these things, [{ box, nodes }]
function viewOf(list) {
  const things = list.filter(t => !t.box.isEmpty()), box = new THREE.Box3();
  for (const t of things) box.union(t.box);
  // (the walls of a house that is in the proposal too are walls for the camera)
  return things.length ? { box, things, walls: proposalThings(true).flatMap(t => t.nodes) } : null;
}
// Goes there as the Focus command does. Gives how long it takes, in seconds; 0: the camera stays
function fly(things) {
  const v = mayMove() && viewOf(things);
  if (!v) return 0;                                             // (a setting or a TextDraw is nowhere on the map)
  const to = v.box.getCenter(new THREE.Vector3()), far = seen ? to.distanceTo(seen) : Infinity, time = Math.min(FLIGHT, HOP + far / 50);
  seen = to;
  app.editor.frameOn(() => v, time);
  return time;
}
// What the AI made for the last request, as it is now: of a house already in the proposal whose kitchen changed, the kitchen
function lastThings() {
  const all = proposalThings(), now = new Set(all.map(t => t.nodes)), some = latest.filter(t => now.has(t.nodes));
  return some.length ? some : all;
}
// The user asks to see all of it
export function goToProposal() { const v = viewOf(proposalThings()); if (!v) return; asked = true; try { app.editor.frameOn(() => v); } finally { asked = false; } }

// on: the camera goes with the AI; changed(): tells the panel that the user took it
export function setFollow(on, changed = told) {
  follows = on; freed = false; told = changed;
  if (!on) app.editor.stayHere(); else if (queue.length) queue[0].went = false; else fly(proposalThings());
}
// The user moved the camera, or began to work on the map
function take() { if (!asked && following() && proposalThings().length) { freed = true; app.editor.stayHere(); told(); } }

// The new things of a run, [{ uid, box, nodes, gone }]: one view for each, or for some that are side by side. What goes to give its place to them leaves all at once, when
// the camera gets to the first one (a room gets empty, and then its new furniture)
export function giveLive(given) {
  if (!given.length) return;
  const out = given.filter(it => it.gone), list = out.length < given.length ? given.filter(it => !it.gone) : given;
  if (ended) { ended = false; latest = []; }
  latest.push(...list);
  let views = [];
  const size = (b) => { const s = b.getSize(new THREE.Vector3()); return Math.max(s.x, s.y, s.z); };
  for (let wide = NEAR; ; wide *= 1.4) {
    views = [];
    for (const it of list) {
      const v = views[views.length - 1], b = v && v.box.clone().union(it.box), one = Math.max(size(it.box), 0.5);
      if (v && size(b) <= wide * Math.max(one, v.big)) { v.box = b; v.big = Math.max(v.big, one); v.list.push(it.uid); }
      else views.push({ box: it.box.clone(), big: one, list: [it.uid], things: [], went: false });
      views[views.length - 1].things.push(it);
    }
    if (views.length <= SHOTS) break;
  }
  if (!bound) { bound = true; app.vp.onFrame(tick); app.vp.fly.onHand = take; app.vp.renderer.domElement.addEventListener('pointerdown', take, true); }
  if (!queue.length) last = next = performance.now();
  views[0].out = list === given ? [] : out.map(it => it.uid);
  for (const v of views) v.step = Math.min(STEP, RUN / list.length);      // (a run of 200 things takes no longer than the others)
  queue.push(...views);
  app.vp.requestRender();
}

function tick() {
  if (!queue.length) return;
  const now = performance.now();
  if (now - last > ASLEEP) { for (const v of queue.splice(0, queue.length - 1)) [...(v.out || []), ...v.list].forEach(u => reveal(u, false)); refreshProposal(); next = now; }
  last = now;
  app.vp.requestRender();
  if (now < next) return;
  const v = queue[0];
  if (!v.went) { v.went = true; const time = hurry ? 0 : fly(v.things); if (time) { next = now + time * 600; return; } }
  // (what goes out of sight is worked out once for all of them)
  const gone = (v.out || []).splice(0);
  for (const u of gone) reveal(u, false);
  if (gone.length) refreshProposal();
  if (v.list.length) {
    let again = false;
    for (; v.list.length && next <= now; next += v.step) again = reveal(v.list.shift(), false) || again;
    if (again) refreshProposal();
    if (v.list.length) return;
    if (!hurry && following() && queue.length <= SHOTS) { next = now + STAY; return; }      // (with a lot still to come, it does not stop to look)
  }
  queue.shift();
  if (!queue.length && hurry) { hurry = false; fly(lastThings()); }
}

// The AI ended: what is left comes at once, and then the whole of it is seen
export function endLive() {
  ended = true;
  if (!queue.length) { fly(lastThings()); return; }
  const step = HURRY / queue.reduce((n, v) => n + v.list.length, 1);
  hurry = true;
  for (const v of queue) v.step = Math.min(v.step, step);
}

// Another draft begins, or none is left: the camera goes with the next one again
export function stopLive() { queue = []; hurry = false; freed = false; seen = null; latest = []; ended = false; }
