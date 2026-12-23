// SPDX-License-Identifier: MPL-2.0
// Undo and redo inside a tool that leaves the map free (Build in series, the brush, the areas, the water, the traffic...): while it is
// open, Ctrl+Z and the buttons of the top bar only reach what was done since it opened, so nothing older of the project is undone by accident.
// With the tool closed they act on the whole project again, starting with the last thing done, the changes of the tool included.
// Every step has a number that only grows (Project._seq); a tool keeps the number of the moment it opened. local: the steps of the tool
// itself that are not in the project yet (the plan of the rooms, the strokes of the terrain, the points of a path):
//   { undo(): number of its last step, 0 for none; redo(): the same for what was undone; step(redo): does it }
// win: a window in front of the map with things of the project in it (its <dialog>): the keys work in it too, while nothing is over it
import { opSeq } from './project.js';

const open = [];
let told = () => {};
export const onScope = (fn) => { told = fn; };
// (the local steps changed: the buttons of the top bar follow)
export const scopeChanged = () => told();

// from: the number to start at (a tool that begins in a window: what was done in the window counts too)
export function openScope(id, { local = null, from = opSeq(), win = null } = {}) {
  const was = open.findIndex(s => s.id === id), old = was >= 0 ? open.splice(was, 1)[0] : null;
  open.push({ id, from: old ? old.from : from, local: local || old?.local || null, win });
  told();
}
export function closeScope(id) {
  const i = open.findIndex(s => s.id === id);
  if (i < 0) return;
  open.splice(i, 1);
  told();
}
export const undoScope = () => open[open.length - 1] || null;
export const undoInWindow = () => { const win = undoScope()?.win; return !!win?.open && document.querySelectorAll('dialog:modal').length === 1; };
// A step of a draft (a line being drawn) is always the last thing done
export const DRAFT = Infinity;
export const nextStep = () => opSeq(true);
