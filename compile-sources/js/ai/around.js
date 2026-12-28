// SPDX-License-Identifier: MPL-2.0
// What happens around the AI while it works: the user opens another project, tests the map, pauses it, closes the editor. The AI hears of it with the answer of
// the next tool it uses, and nothing it asked for hangs: a use of a tool that cannot go on is answered soon, with what to do. What the user chose for each case
// (when) is in the panel (ui/aiWhen.js).
import { app } from '../ui/common.js';
import { AiError, link } from './link.js';
import { wakeChat } from './chat.js';

// The choices of each case; the first one is how it comes
export const WHEN = {
  leave: ['keep', 'drop'],                        // the project or the editor closes with something of the AI the user did not answer: kept for the next time?
  close: ['shut', 'stay'],                        // the editor closes, or the AI is turned off, with a conversation it opened
  test: ['go', 'wait'],                           // a test in the editor, or the game open, while the AI works
  both: ['me', 'ai'],                             // the user and the AI changed the same item (ai/draft.js)
  ready: ['open', 'bar'],                         // a proposal is ready: does the panel open?
  quiet: ['warn', 'cancel'],                      // no sign of the AI for some minutes
  play: ['ask', 'end'],                           // the user opens the GTA while the AI tests in it: ask whether they take this game over, or end the test
  edit: ['old', 'new'],                           // the user changes the map during that test: it goes on with the map of when it began, or the changes go into the game
  full: ['wait', 'go'],                           // another game takes the whole screen of the user during that test
};
export const when = Object.fromEntries(Object.entries(WHEN).map(([k, v]) => [k, v[0]]));
export function setWhen(given) { for (const [k, v] of Object.entries(given || {})) if (WHEN[k]?.includes(v)) when[k] = v; }

// ---------------------------------------------------------------------------  which project is open
let era = 0, last = null;                         // era: goes up when the project changes; last: the one that closed, { name, draft: 'kept' | 'gone' | '' }
const known = new Map();                          // session -> the era it knows of
export const GONE = 'The user opened another project in the middle of this, and it was not done. Call editor_status.';
// A project shown beside the open one left the map
export const besideGone = (name) => `The user took the project ${JSON.stringify(name)} off the map in the middle of this, and it was not done. Call editor_status.`;
export const besideLeft = (name, kept) => `The user took the project ${JSON.stringify(name)} off the map. ${kept ? 'What you were making in it is kept, and comes back when that project is opened, or changed again.' : 'What you were making in it was thrown away.'}`;
export function projectLeft(name, draft) { era++; last = { name, draft }; }
export const knows = (session) => { known.set(session, era); };
// It used the editor before this page was opened
export const cameBack = (session) => { if (!known.has(session)) known.set(session, -1); };
const draftText = () => (last?.draft === 'kept' ? ` What you had made in ${JSON.stringify(last.name)} is kept, and comes back when the user opens that project again.` : last?.draft === 'gone' ? ` What you had made in ${JSON.stringify(last.name)} was thrown away.` : '');
// What a session does not know yet of the project that is open ('': nothing). reading: it is asking for editor_status
export function projectNews(session, reading = false) {
  if (!known.has(session) || known.get(session) === era) { knows(session); return ''; }
  const again = known.get(session) < 0, p = app.project;
  knows(session);
  const now = p ? `${JSON.stringify(p.name)} (${p.mode === 'sp' ? 'Singleplayer' : 'Multiplayer'}) is the open project now` : 'no project is open now';
  return again ? `The editor was closed, or its page loaded again, since you last used it: ${now}.${reading ? '' : ' Call editor_status before going on.'}`
    : `The user opened another project: ${now}.${draftText()}${reading ? '' : ' Call editor_status first.'} Do not build here unless the user wants it: ask them in the chat when you are not sure.`;
}

// ---------------------------------------------------------------------------  what the AI is told without asking
const left = new Map();                           // session -> [{ text, wake }]
export function tellAi(session, text, wake = false) {
  if (!left.has(session)) left.set(session, []);
  left.get(session).push({ text, wake });
  if (wake) wakeChat();
}
export const wakes = (session) => !!left.get(session)?.some(n => n.wake);
export function takeNews(session) {
  const l = left.get(session) || [];
  left.delete(session);
  return [projectNews(session), ...l.map(n => n.text)].filter(Boolean).join('\n');
}
export function forgetSession(session) { left.delete(session); known.delete(session); refused.delete(session); }

// ---------------------------------------------------------------------------  the pause
const HOLD = 40000;                               // ms a use of a tool waits for the pause to end before it is answered (many programs give a tool up after 60 s)
const WHY = {
  me: 'The user paused you in the editor.', test: 'The user is testing the map in the editor, and chose that you wait meanwhile.', game: 'The user has the game open to test the map, and chose that you wait meanwhile.',
  full: 'The user is playing another game on the whole screen, and your test in the game waits for it to end.',
};
const why = new Set(), refused = new Set(), gates = new Set();
let changed = () => {};
export function onPause(fn) { changed = fn; }
// '' or why the AI is waiting: 'me' (the user paused it), 'test', 'game' or 'full' (another game has the screen)
export const paused = () => ['me', 'test', 'game', 'full'].find(k => why.has(k)) || '';
export function setPause(what, on) {
  if (why.has(what) === on) return;
  if (on) why.add(what); else why.delete(what);
  if (!why.size) {
    for (const go of [...gates]) go();
    for (const s of refused) if (link.programs.has(s)) tellAi(s, 'You can go on now: the pause is over.', true);
    refused.clear();
  }
  changed();
}
// It was sent to wait by the pause, and is not told that it can go on: the user gave up what it was doing. Gives whether it was
export const giveUpWait = (session) => refused.delete(session);
// Before a tool is used: waits a while for the pause to end, and then the AI is sent to wait in the chat
export async function mayGo(job) {
  if (!why.size) return;
  await new Promise((done, fail) => {
    const end = (fn, v) => { clearTimeout(timer); gates.delete(go); leave(); fn(v); }, go = () => end(done);
    const timer = setTimeout(go, HOLD), leave = job.onStop(() => end(fail, new AiError(job.stopped)));
    gates.add(go);
  });
  if (!why.size) return;
  refused.add(job.session);
  throw new AiError(`${WHY[paused()]} This was not done. Call chat, without say, and wait there: it tells you when you can go on.`);
}
