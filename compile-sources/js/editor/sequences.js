// SPDX-License-Identifier: MPL-2.0
// Sequences of objectives (Create > Game > Areas, the Sequences tab; both modes): a tutorial or a simple mission made of steps in order. The data is
// made in editor/project.js (makeSequence, makeSeqStep); the panel is ui/seqPanel.js, the marks on the map ui/seqView.js, the run in Test in
// editor ui/seqRun.js; the Multiplayer export editor/seqPawn.js (beside the areas' part, whose actions it runs) and the Singleplayer mod
// formats/cleoSeq.js; the checks editor/seqChecks.js. Here: what a step uses, where its marker goes and what is missing.
import { areaMiddle, actionInMode, AREA_ONLY } from './areas.js';

export const STEP_NAMES = {
  goto: 'Ir até um lugar', vehicle: 'Entrar num veículo', reach: 'Chegar a tempo', pickup: 'Pegar um pickup', stay: 'Ficar numa área', wait: 'Esperar ou mostrar uma cena',
};
// The objective a new step starts with (the game's color codes: ~y~ yellow, ~b~ blue, ~g~ green, ~s~ back to the normal color)
export const STEP_TEXTS = {
  goto: 'Vá até o ~y~local marcado~s~.', vehicle: 'Entre no ~b~veículo~s~.', reach: 'Chegue ao ~y~local marcado~s~ antes que o tempo acabe.',
  pickup: 'Pegue o ~g~item~s~.', stay: 'Fique na ~y~área~s~.', wait: '',
};
// The actions a sequence offers: those of the areas in the mode, without what lasts while inside an area and without saving the game (a game saved
// in the middle of a sequence would keep the mission on)
export const seqActionOk = (type, mode) => type !== 'none' && type !== 'save' && actionInMode(type, mode) && !AREA_ONLY.has(type);

export const usesPoint = (s) => (s.type === 'goto' && s.target === 'point') || s.type === 'reach';
export const usesArea = (s) => (s.type === 'goto' && s.target === 'area') || s.type === 'stay';
// The time a step may take (s; 0 = no limit): reach has its own
export const stepLimit = (s) => (s.type === 'reach' ? s.seconds : s.type === 'wait' ? 0 : s.failTime);
// A step that cannot fail by leaving a vehicle: the wait (a scene) and the one that is about getting into it
export const leaveOk = (s) => s.type !== 'wait' && s.type !== 'vehicle';

const kindIs = (p, uid, kind) => !!uid && p.kindOf?.(uid) === kind;
// Where a step leads (its marker on the map and the radar): { x, y, z } or null (a wait; something that is gone; any vehicle of some models)
export function stepPlace(p, s) {
  if (usesArea(s)) { const a = kindIs(p, s.area, 'areas') ? p.find(s.area) : null; return a ? areaMiddle(a) : null; }
  if (usesPoint(s)) return { x: s.x, y: s.y, z: s.z };
  if (s.type === 'vehicle') { const v = kindIs(p, s.vehicle, 'vehicles') ? p.find(s.vehicle) : null; return v ? { x: v.x, y: v.y, z: v.z } : null; }
  if (s.type === 'pickup') { const k = kindIs(p, s.pickup, 'pickups') ? p.find(s.pickup) : null; return k ? { x: k.x, y: k.y, z: k.z } : null; }
  return null;
}
// What a step needs and the project does not have: 'area', 'pickup' or '' (a vehicle step without a vehicle takes any vehicle)
export function stepMissing(p, s) {
  if (usesArea(s) && !kindIs(p, s.area, 'areas')) return 'area';
  if (s.type === 'pickup' && !kindIs(p, s.pickup, 'pickups')) return 'pickup';
  if (s.type === 'vehicle' && s.vehicle && !kindIs(p, s.vehicle, 'vehicles')) return 'vehicle';
  return '';
}

// The next free name ("Sequência 2") and a command no other sequence of the project uses
export function nextSeqName(list, base) {
  const used = new Set(list.map(s => s.name));
  for (let n = list.length + 1; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}
// The commands the scripts of the map and the test server already answer (Multiplayer): the races' script (racePawn.js), the export's filterscript
// (filterscript.js), the test's script beside the gamemode (areaPawn.js areaTestPart) and the test gamemode (samapstudio.pwn). A sequence with one
// of them would never start, or would take it from them
export const RESERVED_CMDS = new Set(['race', 'limite', 'fs', 'fsgo', 'fstd', 'fscp', 'fscam', 'fsgate', 'fsnpc', 'fslimite', 'help', 'ajuda', 'comandos',
  'anim', 'animar', 'arma', 'clima', 'cp', 'fly', 'god', 'gravar', 'hora', 'jetpack', 'map', 'pos', 'reanim', 'skin', 'som', 'sound', 'spawn', 't', 'tempo',
  'time', 'v', 'w', 'weapon', 'weather']);
export function freeCmd(list, base) {
  const used = new Set([...RESERVED_CMDS, ...list.flatMap(s => [s.cmd.toLowerCase(), s.cancelCmd.toLowerCase()])]);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`.toLowerCase())) return `${base}${n}`;
}
// The sequences whose start or cancel command is one the scripts already use (RESERVED_CMDS)
export const cmdReserved = (list) => new Set(list.filter(s => RESERVED_CMDS.has(s.cmd.toLowerCase()) || RESERVED_CMDS.has(s.cancelCmd.toLowerCase())).map(s => s.uid));
// The commands two sequences share to start (the second one would never start), a start that is also a cancel, or a command the scripts
// already use (cmdReserved)
export function cmdClash(list) {
  const out = cmdReserved(list), starts = new Map(), cancels = new Set(list.map(s => s.cancelCmd.toLowerCase()));
  for (const s of list) {
    const c = s.cmd.toLowerCase();
    if (starts.has(c) || cancels.has(c)) { out.add(s.uid); if (starts.has(c)) out.add(starts.get(c)); }
    else starts.set(c, s.uid);
  }
  return out;
}
