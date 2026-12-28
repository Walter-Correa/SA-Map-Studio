// SPDX-License-Identifier: MPL-2.0
// What the AI does in the editor at once, with the tool editor_action: what is not a change of the project, as the camera, what is seen on the map, photos, versions,
// exporting and testing. What changes the project goes through run_commands and its proposal. An action that leaves something in the computer of the user, or takes
// the editor from them, asks them first (ask). The other files of this folder put theirs in ACTIONS too.
import { app } from '../ui/common.js';
import { walking } from '../ui/walkTest.js';
import { mediaBusy } from '../ui/media.js';
import { AiError } from './link.js';
import { TESTING, askAfterTest, askUser } from './ask.js';
import { ACTIONS, COMMANDS } from './list.js';
import { checkArgs } from './commands.js';

// name: { about, args: { name: [type, about] }, only: 'sp' | 'mp', look: may an AI that only looks use it? (or look(args)), screen: does it change what the user
// sees? (with this one, or without look, it waits for the end of a test in the editor), test: it works during the test, ask(a): the question to the user, or '' for none (it may throw: what cannot be done is not asked),
// run(a, job): text, or { text, images } }
export { ACTIONS };
export const actionHere = (name) => Object.hasOwn(ACTIONS, name) && (!ACTIONS[name].only || ACTIONS[name].only === (app.project?.mode === 'sp' ? 'sp' : 'mp'));

let mayAct = () => {};
export const setActionGate = (fn) => { mayAct = fn; };
// Throws when the user only lets the AI look (for an action that both tells and changes)
export const mayChange = () => mayAct();

export async function editorAction(a, job) {
  const def = ACTIONS[a.name];
  if (!actionHere(a.name)) throw new AiError(Object.hasOwn(ACTIONS, a.name) ? `${a.name}: it does not exist in this mode of the game.` : Object.hasOwn(COMMANDS, a.name) ? `${a.name} is a command, not an action: run_commands { "commands": [{ "name": ${JSON.stringify(a.name)}, "args": { ... } }] }.` : `${a.name}: there is no such action.${(await import('./guide.js')).nearText(a.name)} They are: ${Object.keys(ACTIONS).filter(actionHere).join(', ')}.`);
  const args = a.args || {}, look = typeof def.look === 'function' ? def.look(args) : def.look;
  if (!look) mayAct();
  if (walking() && (def.screen || !look) && !def.test) { askAfterTest(job.session); throw new AiError(`${a.name}: ${TESTING}`); }
  if (def.screen && mediaBusy()) throw new AiError(`${a.name}: a photo or a video of the map is being made, and what is on the screen goes into it. Do it after that.`);
  checkArgs(a.name, def.args, args);
  const ask = await def.ask?.(args);
  if (ask && !await askUser(a.name, ask, job)) throw new AiError('The user did not allow it. Do not ask for it again unless they want it.');
  const out = await def.run(args, job);
  return typeof out === 'object' && out ? out : out || 'Done.';
}
