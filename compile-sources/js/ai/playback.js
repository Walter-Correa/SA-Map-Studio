// SPDX-License-Identifier: MPL-2.0
// What moves, played in the editor for the user to watch, as the play buttons of the windows do: a race, a path of cameras, a NPC, an object that moves, a gate and
// the traffic of the streets. It shows what is in the project: a proposal is accepted first.
import { app } from '../ui/common.js';
import { playRace, raceSize } from '../ui/raceDialog.js';
import { CAMS, racePreviewAs, SPEEDS, stopPreview as stopRace } from '../ui/racePreview.js';
import { startPreview as startPath, stopPreview as stopPath } from '../ui/cameras.js';
import { playRoute, stopRoute } from '../ui/routePanel.js';
import { moveTraffic, trafficMoves } from '../ui/trafficPanel.js';
import { previewNpc, stopNpcPreview } from '../editor/npcOverlay.js';
import { isGate } from '../editor/gates.js';
import { ACTIONS } from './actions.js';
import { closeOpened } from './ask.js';
import { draftNow } from './draft.js';
import { isSp } from './fields.js';
import { AiError } from './link.js';

const KINDS = () => ['race', 'race_vehicle', 'movement', 'gate', ...(isSp() ? ['traffic'] : ['cameras', 'npc']), 'stop'];
let gate = '', cars = false;                     // the gate that was opened, and whether the traffic moves because of play
const stopAll = async () => {
  stopRace(); stopPath(); stopNpcPreview(); stopRoute();
  if (gate) { if (app.project.find(gate)) app.editor.resetMoveObject(gate); gate = ''; }
  if (cars) { cars = false; if (isSp() && trafficMoves()) await moveTraffic(false); }
};
// The one of the list the AI said: by its id or its name, or the only one there is
function one(list, v, what) {
  if (!list.length) throw new AiError(`play: the project has no ${what}.${draftNow()?.steps.length ? ' What is in the draft can be played after the user accepts it.' : ''}`);
  const say = (o) => JSON.stringify(o.name || o.uid || o.id), low = String(v ?? '').toLowerCase();
  const o = v === undefined || v === null ? (list.length === 1 ? list[0] : null) : list.find(x => x.uid === v || x.id === v) || list.find(x => String(x.name || '').toLowerCase() === low) || list.find(x => x.group && (x.group.id === v || String(x.group.name || '').toLowerCase() === low));
  if (!o) throw new AiError(`play: say which ${what}, in name: ${list.slice(0, 20).map(x => say(x) + (x.name ? ` (${x.uid || x.id})` : '')).join(', ')}.`);
  return o;
}
const show = (uid) => { app.editor.select([uid]); app.editor.focusSelection?.(); };

ACTIONS.play = {
  about: 'plays something of the project in the editor, for the user to watch it moving', look: true, screen: true,
  get args() {
    return { what: [KINDS().join('|') + '!', `race: the camera goes along it; race_vehicle: a vehicle drives it. movement: an object that moves in stages. gate: it opens and closes.${isSp() ? ' traffic: cars and people on the streets near the camera, until stop.' : ' cameras: a path of cameras. npc: walks or drives its way.'}`],
      name: ['text', 'the name or the id of the one to play (needed when there is more than one)'], camera: [CAMS.map(c => c[0]).join('|'), 'race_vehicle: from where it is seen (as the last time)'], speed: ['number', `race, race_vehicle: ${SPEEDS.join(', ')} times (as the last time)`] };
  },
  async run(a) {
    if (!KINDS().includes(a.what)) throw new AiError(`play: what is one of ${KINDS().join(', ')}.`);
    await stopAll();
    const p = app.project, end = ' It stops by itself, or with what "stop".';
    if (a.what === 'stop') return 'Stopped.';
    closeOpened();
    if (document.querySelector('dialog[open]:not(.docked)')) throw new AiError('play: the user has a window open in the editor. Ask them to close it.');
    if (a.what === 'traffic') { if (trafficMoves()) return 'The user made them move already.'; if (!await moveTraffic(true)) throw new AiError('play: the streets of the game could not be read.'); cars = true; return 'Cars and people move on the streets near the camera now. what "stop" ends it.'; }
    if (a.what === 'race' || a.what === 'race_vehicle') {
      const r = one(p.races, a.name, 'race');
      if (raceSize(r.uid) < 2) throw new AiError('play: this race has less than two points.');
      if (a.speed !== undefined && !SPEEDS.includes(a.speed)) throw new AiError(`play: speed is one of ${SPEEDS.join(', ')}.`);
      racePreviewAs({ camera: a.camera, speed: a.speed });
      await playRace(r.uid, a.what === 'race_vehicle');
      return 'The race is playing. Esc or a click ends it.';
    }
    if (a.what === 'cameras') {
      const k = one(p.cameras.paths, a.name, 'path of cameras');
      if (k.keys.length < 2) throw new AiError('play: this path has less than two views.');
      startPath(k);
      return 'The path is playing. Esc ends it.';
    }
    const o = one(a.what === 'npc' ? p.actors.filter(x => x.npc) : p.objects.filter(x => (a.what === 'gate' ? isGate(x) : x.move)), a.name, { npc: 'NPC', gate: 'gate', movement: 'object that moves' }[a.what]);
    show(o.uid);
    if (a.what === 'npc') { if (!previewNpc(o.uid)) throw new AiError('play: this NPC goes nowhere: it needs points in its way, or a recording.'); return 'The NPC is on its way.' + end; }
    if (a.what === 'gate') { gate = o.uid; app.editor.testGate(o.uid); return 'The gate opens, waits and closes.'; }
    if (!playRoute(o.uid)) throw new AiError('play: this movement has no time.');
    return 'It is moving.' + end;
  },
};
